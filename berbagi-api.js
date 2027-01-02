'use strict';

const crypto = require('node:crypto');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { Pool } = require('@neondatabase/serverless');

const router = express.Router();
const uploadDirectory = path.join(__dirname, 'uploads');
fsSync.mkdirSync(uploadDirectory, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename(request, file, callback) {
      const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
      callback(null, `${crypto.randomUUID()}${extensions[file.mimetype]}`);
    }
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(request, file, callback) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.mimetype)) {
      const error = new Error('Bukti transfer harus berupa JPG, PNG, atau WebP.');
      error.status = 400;
      callback(error);
      return;
    }
    callback(null, true);
  }
});

const databaseUrl = process.env.DATABASE_URL;
const neonConfigured = Boolean(databaseUrl);
const neonPool = neonConfigured ? new Pool({ connectionString: databaseUrl }) : null;

function eqValue(value) {
  return typeof value === 'string' && value.startsWith('eq.') ? value.slice(3) : value;
}

async function neonRequest(table, query = {}, options = {}) {
  if (!neonPool) throw new Error('DATABASE_URL belum dikonfigurasi.');

  if (options.method === 'POST') {
    const rows = Array.isArray(options.body) ? options.body : [options.body];
    if (!rows.length) return [];
    const columns = Object.keys(rows[0]);
    const values = [];
    const placeholders = rows.map((row, rowIndex) => {
      const offset = rowIndex * columns.length;
      columns.forEach((column) => values.push(row[column]));
      return `(${columns.map((_, index) => `$${offset + index + 1}`).join(', ')})`;
    });
    await neonPool.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${placeholders.join(', ')}`,
      values
    );
    return [];
  }

  if (options.method === 'PATCH') {
    const id = eqValue(query.id);
    const columns = Object.keys(options.body);
    const values = Object.values(options.body);
    const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
    await neonPool.query(`UPDATE ${table} SET ${assignments.join(', ')} WHERE id = $${columns.length + 1}`, [...values, id]);
    return [];
  }

  const conditions = [];
  const values = [];
  for (const [column, rawValue] of Object.entries(query)) {
    if (['select', 'order', 'limit'].includes(column)) continue;
    values.push(eqValue(rawValue));
    conditions.push(`${column} = $${values.length}`);
  }
  let sql;
  if (table === 'donations' && query.select && query.select.includes('campaigns(title)')) {
    sql = 'SELECT donations.*, campaigns.title FROM donations LEFT JOIN campaigns ON campaigns.id = donations.campaign_id';
  } else {
    sql = `SELECT * FROM ${table}`;
  }
  if (conditions.length) sql += ` WHERE ${conditions.join(' AND ')}`;
  if (query.order) {
    const [column, direction = 'asc'] = query.order.split('.');
    const qualifiedColumn = table === 'donations' && query.select && query.select.includes('campaigns(title)')
      ? `donations.${column}`
      : column;
    sql += ` ORDER BY ${qualifiedColumn} ${direction.toLowerCase() === 'desc' ? 'DESC' : 'ASC'}`;
  }
  if (query.limit) sql += ` LIMIT ${Number.parseInt(query.limit, 10)}`;
  return (await neonPool.query(sql, values)).rows;
}

router.use('/api/admin', express.json({ limit: '32kb' }));

function requireNeon(request, response, next) {
  if (!neonConfigured) {
    response.status(503).json({
      error: 'API QAF Berbagi belum dikonfigurasi. Isi DATABASE_URL Neon di file .env.local.'
    });
    return;
  }
  next();
}

function safeEqual(first, second) {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  return firstBuffer.length === secondBuffer.length && crypto.timingSafeEqual(firstBuffer, secondBuffer);
}

async function validImageSignature(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const result = await handle.read(buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, result.bytesRead);
    const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const webp = bytes.length >= 12 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP';
    return png || jpeg || webp;
  } finally {
    await handle.close();
  }
}

function requireAdmin(request, response, next) {
  const configuredKey = process.env.ADMIN_KEY;
  if (!configuredKey) {
    response.status(503).json({ error: 'Panel bendahara belum dikonfigurasi. Isi ADMIN_KEY di file .env.' });
    return;
  }

  const submittedKey = request.get('x-admin-key') || '';
  if (!safeEqual(submittedKey, configuredKey)) {
    response.status(401).json({ error: 'Admin key salah.' });
    return;
  }
  next();
}

async function getCampaignStatsMap() {
  const donations = await neonRequest('donations', {
    select: 'campaign_id, amount',
    status: 'eq.verified'
  });

  const stats = new Map();
  for (const donation of donations || []) {
    const campaignId = Number(donation.campaign_id);
    const current = stats.get(campaignId) || { collected: 0, donors: 0 };
    current.collected += Number(donation.amount || 0);
    current.donors += 1;
    stats.set(campaignId, current);
  }
  return stats;
}

async function getCampaigns() {
  const campaigns = await neonRequest('campaigns', {
    select: '*',
    active: 'eq.true',
    order: 'id.desc'
  });

  const stats = await getCampaignStatsMap();
  return campaigns.map((campaign) => ({
    ...campaign,
    ...(stats.get(Number(campaign.id)) || { collected: 0, donors: 0 })
  }));
}

function reportError(response, error) {
  console.error('QAF Berbagi API error:', error);
  if (!response.headersSent) response.status(500).json({ error: 'Terjadi kesalahan saat menghubungi layanan QAF Berbagi.' });
}

router.get('/api/config', (request, response) => {
  response.json({
    bank: process.env.BANK_INFO || '',
    donationEnabled: neonConfigured
  });
});

router.get('/api/campaigns', requireNeon, async (request, response) => {
  try {
    response.json(await getCampaigns());
  } catch (error) {
    reportError(response, error);
  }
});

router.get('/api/campaigns/:slug', requireNeon, async (request, response) => {
  try {
    const campaigns = await neonRequest('campaigns', {
      select: '*',
      slug: `eq.${request.params.slug}`,
      active: 'eq.true',
      limit: '1'
    });
    const campaign = campaigns[0];
    if (!campaign) {
      response.status(404).json({ error: 'Kampanye tidak ditemukan.' });
      return;
    }

    const donations = await neonRequest('donations', {
      select: 'name, anonymous, amount, message, created_at',
      campaign_id: `eq.${campaign.id}`,
      status: 'eq.verified',
      order: 'created_at.desc'
    });

    const verifiedDonations = donations;
    response.json({
      ...campaign,
      collected: verifiedDonations.reduce((sum, donation) => sum + Number(donation.amount || 0), 0),
      donors: verifiedDonations.length,
      recent: verifiedDonations.slice(0, 10).map((donation) => ({
        ...donation,
        name: donation.anonymous ? 'Hamba Allah' : donation.name
      }))
    });
  } catch (error) {
    reportError(response, error);
  }
});

router.post('/api/campaigns/:slug/donations', requireNeon, (request, response, next) => {
  upload.single('proof')(request, response, (error) => {
    if (error) {
      response.status(error.status || (error.code === 'LIMIT_FILE_SIZE' ? 413 : 400))
        .json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Ukuran bukti transfer maksimal 2 MB.' : error.message });
      return;
    }
    next();
  });
}, async (request, response) => {
  let uploadedFile;
  let donationSaved = false;
  try {
    uploadedFile = request.file;
    if (!uploadedFile || !await validImageSignature(uploadedFile.path)) {
      response.status(400).json({ error: 'Bukti transfer harus berupa gambar JPG, PNG, atau WebP yang valid.' });
      return;
    }
    const campaigns = await neonRequest('campaigns', {
      select: 'id',
      slug: `eq.${request.params.slug}`,
      active: 'eq.true',
      limit: '1'
    });
    const campaign = campaigns[0];
    if (!campaign) {
      response.status(404).json({ error: 'Kampanye tidak ditemukan.' });
      return;
    }

    const amount = Number.parseInt(request.body.amount, 10);
    const name = typeof request.body.name === 'string' ? request.body.name.trim().slice(0, 80) : '';
    if (!Number.isSafeInteger(amount) || amount < 10000 || !name || !uploadedFile) {
      response.status(400).json({
        error: 'Nama, nominal minimal Rp10.000, dan bukti transfer (JPG/PNG/WebP, maks 2 MB) wajib diisi.'
      });
      return;
    }
    await neonRequest('donations', {}, {
      method: 'POST',
      prefer: 'return=minimal',
      body: [{
        campaign_id: campaign.id,
        name,
        anonymous: request.body.anonymous === 'on' || request.body.anonymous === 'true',
        amount,
        message: typeof request.body.message === 'string' ? request.body.message.slice(0, 300) : '',
        proof: uploadedFile.filename,
        status: 'pending'
      }]
    });

    donationSaved = true;
    response.json({ ok: true });
  } catch (error) {
    reportError(response, error);
  } finally {
    if (uploadedFile && !donationSaved) {
      try {
        await fs.unlink(uploadedFile.path);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('QAF Berbagi upload cleanup error:', error);
      }
    }
  }
});

router.get('/api/admin/donations', requireAdmin, requireNeon, async (request, response) => {
  try {
    const data = await neonRequest('donations', {
      select: '*, campaigns(title)',
      order: 'id.desc'
    });
    response.json(data.map((donation) => ({
      ...donation,
      title: donation.campaigns?.title || ''
    })));
  } catch (error) {
    reportError(response, error);
  }
});

router.patch('/api/admin/donations/:id', requireAdmin, requireNeon, async (request, response) => {
  try {
    if (!['verified', 'rejected'].includes(request.body.status)) {
      response.status(400).json({ error: 'Status donasi tidak valid.' });
      return;
    }
    await neonRequest('donations', { id: `eq.${request.params.id}` }, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { status: request.body.status }
    });
    response.json({ ok: true });
  } catch (error) {
    reportError(response, error);
  }
});

router.post('/api/admin/campaigns', requireAdmin, requireNeon, async (request, response) => {
  const body = request.body;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  const target = Number.parseInt(body.target, 10);
  if (!title || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      !Number.isSafeInteger(target) || target <= 0) {
    response.status(400).json({ error: 'Judul, slug, dan target kampanye harus valid.' });
    return;
  }

  try {
    await neonRequest('campaigns', {}, {
      method: 'POST',
      prefer: 'return=minimal',
      body: [{
        slug,
        title,
        category: typeof body.category === 'string' ? body.category.slice(0, 80) : '',
        summary: typeof body.summary === 'string' ? body.summary.slice(0, 300) : '',
        description: typeof body.description === 'string' ? body.description.slice(0, 5000) : '',
        target,
        deadline: typeof body.deadline === 'string' && body.deadline ? body.deadline : null,
        active: true
      }]
    });
    response.json({ ok: true });
  } catch (error) {
    console.error('QAF Berbagi campaign create error:', error);
    response.status(400).json({ error: 'Gagal menyimpan kampanye (slug mungkin sudah ada).' });
  }
});

router.get('/api/admin/proof/:file', requireAdmin, (request, response) => {
  const filename = path.basename(request.params.file);
  if (filename !== request.params.file) {
    response.sendStatus(404);
    return;
  }
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Disposition', 'inline');
  response.sendFile(path.join(uploadDirectory, filename), (error) => {
    if (error && !response.headersSent) response.sendStatus(error.statusCode || 404);
  });
});

router.use((error, request, response, next) => {
  console.error('QAF Berbagi API request error:', error);
  if (response.headersSent) {
    next(error);
    return;
  }
  response.status(error.status || 500).json({
    error: error.status ? error.message : 'Terjadi kesalahan saat menghubungi layanan QAF Berbagi.'
  });
});

module.exports = router;
