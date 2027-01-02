'use strict';

require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { promisify } = require('node:util');
const express = require('express');
const { clerkMiddleware } = require('@clerk/express');
const berbagiApi = require('./berbagi-api');

const scrypt = promisify(crypto.scrypt);
const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
const publicDirectory = path.join(__dirname, 'public');
const dataDirectory = path.join(__dirname, 'data');
const databasePath = path.join(dataDirectory, 'qaf-blog.json');
const publicFiles = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/login', 'login.html'],
  ['/login.html', 'login.html'],
  ['/profil-qaf', 'profil-qaf.html'],
  ['/profil-qaf.html', 'profil-qaf.html'],
  ['/audio/profil-qaf-01.mp3', 'audio/profil-qaf-01.mp3'],
  ['/audio/profil-qaf-02.mp3', 'audio/profil-qaf-02.mp3'],
  ['/audio/profil-qaf-03.mp3', 'audio/profil-qaf-03.mp3'],
  ['/audio/profil-qaf-04.mp3', 'audio/profil-qaf-04.mp3'],
  ['/audio/profil-qaf-05.mp3', 'audio/profil-qaf-05.mp3'],
  ['/audio/profil-qaf-06.mp3', 'audio/profil-qaf-06.mp3'],
  ['/audio/profil-qaf-07.mp3', 'audio/profil-qaf-07.mp3'],
  ['/audio/profil-qaf-08.mp3', 'audio/profil-qaf-08.mp3'],
  ['/audio/profil-qaf-09.mp3', 'audio/profil-qaf-09.mp3'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/sw.js', 'sw.js'],
  ['/icons/qaf-192.png', 'icons/qaf-192.png'],
  ['/icons/qaf-512.png', 'icons/qaf-512.png'],
  ['/styles.css', 'styles.css'],
  ['/app.js', 'app.js'],
  ['/mind-map-qaf.png', 'mind-map-qaf.png'],
  ['/berbagi', 'berbagi/index.html'],
  ['/berbagi/', 'berbagi/index.html'],
  ['/berbagi/index.html', 'berbagi/index.html'],
  ['/berbagi/campaign.html', 'berbagi/campaign.html'],
  ['/berbagi/admin.html', 'berbagi/admin.html'],
  ['/berbagi/app.js', 'berbagi/app.js'],
  ['/berbagi/style.css', 'berbagi/style.css'],
  ['/berbagi/logo.png', 'berbagi/logo.png'],
  ['/berbagi/qris-qaf.jpg', 'berbagi/qris-qaf.jpg'],
  ['/qaf-dokumentasi/LAPORAN-QAF.pdf', 'qaf-dokumentasi/LAPORAN-QAF.pdf'],
  ['/qaf-dokumentasi/poster-talkshow.jpg', 'qaf-dokumentasi/poster-talkshow.jpg'],
  ['/qaf-dokumentasi/foto-talkshow.jpg', 'qaf-dokumentasi/foto-talkshow.jpg'],
  ['/qaf-dokumentasi/poster-journey.jpg', 'qaf-dokumentasi/poster-journey.jpg'],
  ['/qaf-dokumentasi/foto-journey.jpg', 'qaf-dokumentasi/foto-journey.jpg'],
  ['/qaf-dokumentasi/poster-ruang-pulang.jpg', 'qaf-dokumentasi/poster-ruang-pulang.jpg']
]);
const sessionCookie = 'qaf_session';
const sessionDuration = 24 * 60 * 60 * 1000;
const sessions = new Map();
const loginAttempts = new Map();
const errorRecords = [];
let storeQueue = Promise.resolve();

const allowedRoles = new Set(['participant', 'pengurus_umum', 'ketua_divisi', 'admin']);

function accountRole(user) {
  const adminEmails = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => normalizeEmail(email))
    .filter(Boolean);
  if (adminEmails.includes(normalizeEmail(user.email))) return 'admin';
  return allowedRoles.has(user.role) ? user.role : 'participant';
}

function accountStatus(user) {
  return user.status === 'blocked' ? 'blocked' : 'active';
}

function isPrivilegedRole(role) {
  return role === 'admin' || role === 'ketua_divisi';
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(JSON.stringify(value));
}

function readCookie(request, name) {
  const cookies = request.headers.cookie || '';
  for (const part of cookies.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return '';
}

function cookieHeader(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${sessionCookie}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

async function readBody(request, maxBytes = 32 * 1024) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    const error = new Error('Gunakan Content-Type application/json.');
    error.status = 415;
    throw error;
  }

  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (Buffer.byteLength(raw) > maxBytes) {
      const error = new Error('Ukuran permintaan terlalu besar.');
      error.status = 413;
      throw error;
    }
  }

  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error('Format JSON tidak valid.');
    error.status = 400;
    throw error;
  }
}

async function readDatabase() {
  try {
    const database = JSON.parse(await fs.readFile(databasePath, 'utf8'));
    if (!Array.isArray(database.users) || !Array.isArray(database.posts)) {
      throw new Error('Database QAF tidak memiliki format yang benar.');
    }
    if (!Array.isArray(database.programs)) database.programs = [];
    if (!Array.isArray(database.evaluations)) database.evaluations = [];
    if (!Array.isArray(database.ibadah)) database.ibadah = [];
    return database;
  } catch (error) {
    if (error.code === 'ENOENT') return { users: [], posts: [], programs: [], evaluations: [], ibadah: [] };
    throw error;
  }
}

async function updateDatabase(update) {
  let release;
  const previous = storeQueue;
  storeQueue = new Promise((resolve) => {
    release = resolve;
  });
  await previous;

  try {
    const database = await readDatabase();
    const result = await update(database);
    await fs.mkdir(dataDirectory, { recursive: true });
    const temporaryPath = `${databasePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify(database, null, 2), { mode: 0o600 });
    await fs.rename(temporaryPath, databasePath);
    return result;
  } finally {
    release();
  }
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function safeEqual(first, second) {
  const firstBuffer = Buffer.from(typeof first === 'string' ? first : '');
  const secondBuffer = Buffer.from(typeof second === 'string' ? second : '');
  return firstBuffer.length === secondBuffer.length && crypto.timingSafeEqual(firstBuffer, secondBuffer);
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName || user.email.split('@')[0],
    bio: user.bio || '',
    avatar: user.avatar || null,
    role: accountRole(user),
    status: accountStatus(user)
  };
}

function validProfileAvatar(avatar) {
  if (avatar === null) return true;
  if (typeof avatar !== 'string') return false;

  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(avatar);
  if (!match) return false;

  const data = Buffer.from(match[2], 'base64');
  if (data.length === 0 || data.length > 2 * 1024 * 1024 || data.toString('base64') !== match[2]) return false;
  if (match[1] === 'image/png') {
    return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (match[1] === 'image/jpeg') {
    return data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255;
  }
  return data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP';
}

function sessionUser(request) {
  const token = readCookie(request, sessionCookie);
  if (!token) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const session = sessions.get(key);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(key);
    return null;
  }
  return session.user;
}

function issueSession(response, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const key = crypto.createHash('sha256').update(token).digest('hex');
  sessions.set(key, { user: userId, expiresAt: Date.now() + sessionDuration });
  response.setHeader('Set-Cookie', cookieHeader(token, sessionDuration / 1000));
}

function invalidateUserSessions(userId) {
  for (const [key, session] of sessions) {
    if (session.user === userId) sessions.delete(key);
  }
}

function takeLoginAttempt(request) {
  const ip = request.socket.remoteAddress || 'unknown';
  const current = loginAttempts.get(ip);
  const now = Date.now();
  if (!current || current.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  current.count += 1;
  return current.count <= 10;
}

async function api(request, response, pathname) {
  if (request.method === 'POST' && pathname === '/api/register') {
    const body = await readBody(request);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const requestedRole = typeof body.role === 'string' ? body.role : 'participant';
    let role = 'participant';
    if (requestedRole === 'admin') {
      const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(normalizeEmail).filter(Boolean);
      const configuredCode = process.env.ADMIN_SIGNUP_CODE || '';
      const submittedCode = typeof body.adminCode === 'string' ? body.adminCode : '';
      if (!adminEmails.includes(email)) {
        return sendJson(response, 403, { error: 'Pendaftaran Admin membutuhkan email yang terdaftar pada ADMIN_EMAILS.' });
      }
      if (!configuredCode || !safeEqual(submittedCode, configuredCode)) {
        return sendJson(response, 403, { error: 'Kode pendaftaran Admin salah.' });
      }
      role = 'admin';
    }
    if (!validEmail(email)) return sendJson(response, 400, { error: 'Masukkan alamat email yang valid.' });
    if (Buffer.byteLength(password, 'utf8') < 10 || Buffer.byteLength(password, 'utf8') > 128) {
      return sendJson(response, 400, { error: 'Kata sandi harus sepanjang 10–128 byte.' });
    }

    const user = await updateDatabase(async (database) => {
      if (database.users.some((item) => item.email === email)) return null;
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = await scrypt(password, salt, 64);
      const created = {
        id: crypto.randomUUID(),
        email,
        salt,
        passwordHash: passwordHash.toString('hex'),
        displayName: email.split('@')[0],
        bio: '',
        role,
        status: 'active'
      };
      database.users.push(created);
      return publicUser(created);
    });
    if (!user) return sendJson(response, 409, { error: 'Email ini sudah terdaftar. Silakan masuk.' });
    issueSession(response, user.id);
    return sendJson(response, 201, { user });
  }

  if (request.method === 'POST' && pathname === '/api/login') {
    if (!takeLoginAttempt(request)) {
      return sendJson(response, 429, { error: 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.' });
    }
    const body = await readBody(request);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const database = await readDatabase();
    const user = database.users.find((item) => item.email === email);
    if (user && accountStatus(user) === 'blocked') {
      return sendJson(response, 403, { error: 'Akun ini diblokir oleh administrator.' });
    }
    const salt = user?.salt || 'qaf-invalid-user-salt';
    const expectedHash = user?.passwordHash || '0'.repeat(128);
    const actualHash = await scrypt(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    const valid = user && expected.length === actualHash.length && crypto.timingSafeEqual(actualHash, expected);
    if (!valid) return sendJson(response, 401, { error: 'Email atau kata sandi salah.' });
    issueSession(response, user.id);
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (request.method === 'POST' && pathname === '/api/logout') {
    const token = readCookie(request, sessionCookie);
    if (token) sessions.delete(crypto.createHash('sha256').update(token).digest('hex'));
    response.setHeader('Set-Cookie', cookieHeader('', 0));
    return sendJson(response, 200, { ok: true });
  }

  if (request.method === 'GET' && pathname === '/api/me') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 200, { user: null });
    const database = await readDatabase();
    const user = database.users.find((item) => item.id === userId);
    if (!user) return sendJson(response, 200, { user: null });
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (request.method === 'PATCH' && pathname === '/api/profile') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });

    const body = await readBody(request, 3 * 1024 * 1024);
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
    const avatar = Object.hasOwn(body, 'avatar') ? body.avatar : undefined;
    if (!displayName || displayName.length > 80) {
      return sendJson(response, 400, { error: 'Nama tampilan wajib diisi (maksimal 80 karakter).' });
    }
    if (bio.length > 300) {
      return sendJson(response, 400, { error: 'Bio maksimal 300 karakter.' });
    }
    if (avatar !== undefined && !validProfileAvatar(avatar)) {
      return sendJson(response, 400, { error: 'Foto profil harus berupa PNG, JPEG, atau WebP maksimal 2 MB.' });
    }

    const user = await updateDatabase((database) => {
      const account = database.users.find((item) => item.id === userId);
      if (!account) return null;
      account.displayName = displayName;
      account.bio = bio;
      if (avatar !== undefined) account.avatar = avatar;
      return publicUser(account);
    });
    if (!user) return sendJson(response, 401, { error: 'Akun tidak ditemukan. Silakan masuk kembali.' });
    return sendJson(response, 200, { user });
  }

  if ((request.method === 'GET' || request.method === 'PUT') && pathname === '/api/ibadah') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    if (request.method === 'GET') {
      const date = typeof new URL(request.url, `http://${host}`).searchParams.get('date') === 'string'
        ? new URL(request.url, `http://${host}`).searchParams.get('date')
        : '';
      const records = (database.ibadah || []).filter((item) => item.userId === userId && (!date || item.date === date));
      return sendJson(response, 200, { records });
    }
    const body = await readBody(request);
    const date = typeof body.date === 'string' ? body.date : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(response, 400, { error: 'Tanggal ibadah tidak valid.' });
    const items = body.items && typeof body.items === 'object' ? body.items : {};
    const safeItems = {};
    for (const [key, value] of Object.entries(items)) {
      if (/^[a-z0-9_-]{1,40}$/i.test(key) && typeof value === 'boolean') safeItems[key] = value;
    }
    await updateDatabase((store) => {
      store.ibadah ||= [];
      store.ibadah = store.ibadah.filter((item) => !(item.userId === userId && item.date === date));
      store.ibadah.push({ userId, date, items: safeItems, updatedAt: new Date().toISOString() });
    });
    return sendJson(response, 200, { date, items: safeItems });
  }

  if (request.method === 'GET' && pathname === '/api/workspace') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    const currentUser = database.users.find((item) => item.id === userId);
    if (!currentUser) return sendJson(response, 401, { error: 'Akun tidak ditemukan.' });
    const role = accountRole(currentUser);
    const users = role === 'admin' || role === 'ketua_divisi'
      ? database.users.map((item) => ({ id: item.id, email: item.email, displayName: item.displayName || item.email, role: accountRole(item), status: accountStatus(item) }))
      : [];
    return sendJson(response, 200, {
      user: publicUser(currentUser),
      users,
      programs: database.programs || [],
      evaluations: database.evaluations || [],
      errors: role === 'admin' ? errorRecords : []
    });
  }

  if (request.method === 'POST' && pathname === '/api/programs') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    const currentUser = database.users.find((item) => item.id === userId);
    const role = accountRole(currentUser);
    if (!['pengurus_umum', 'ketua_divisi', 'admin'].includes(role)) {
      return sendJson(response, 403, { error: 'Peran Anda tidak dapat membuat usulan program.' });
    }
    const body = await readBody(request);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const division = typeof body.division === 'string' ? body.division.trim() : '';
    const plan = typeof body.plan === 'string' ? body.plan.trim() : '';
    const diagram = typeof body.diagram === 'string' ? body.diagram.trim() : '';
    if (!title || title.length > 160 || !description || description.length > 5000 || !division || division.length > 80) {
      return sendJson(response, 400, { error: 'Judul, divisi, dan penjelasan program wajib diisi dengan benar.' });
    }
    if (role === 'ketua_divisi' || role === 'admin') {
      if (!plan && !diagram) return sendJson(response, 400, { error: 'Rancangan ketua divisi memerlukan penjelasan atau diagram.' });
    }
    const program = {
      id: crypto.randomUUID(),
      authorId: userId,
      authorName: currentUser.displayName || currentUser.email,
      title,
      description,
      division,
      plan,
      diagram,
      status: role === 'ketua_divisi' || role === 'admin' ? 'approved' : 'submitted',
      createdAt: new Date().toISOString()
    };
    await updateDatabase((store) => {
      store.programs ||= [];
      store.programs.push(program);
    });
    return sendJson(response, 201, { program });
  }

  if (request.method === 'PATCH' && /^\/api\/programs\/[^/]+\/approve$/.test(pathname)) {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    const currentUser = database.users.find((item) => item.id === userId);
    const role = accountRole(currentUser);
    if (!isPrivilegedRole(role)) return sendJson(response, 403, { error: 'Hanya ketua divisi atau admin yang dapat menyetujui program.' });
    const programId = pathname.split('/')[3];
    const program = (database.programs || []).find((item) => item.id === programId);
    if (!program) return sendJson(response, 404, { error: 'Program tidak ditemukan.' });
    await updateDatabase((store) => {
      const target = store.programs.find((item) => item.id === programId);
      if (target) target.status = 'approved';
    });
    program.status = 'approved';
    return sendJson(response, 200, { program });
  }

  if (request.method === 'POST' && pathname === '/api/evaluations') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    const currentUser = database.users.find((item) => item.id === userId);
    const role = accountRole(currentUser);
    if (!isPrivilegedRole(role)) return sendJson(response, 403, { error: 'Hanya ketua divisi atau admin yang dapat menilai anggota.' });
    const body = await readBody(request);
    const memberId = typeof body.memberId === 'string' ? body.memberId : '';
    const score = Number(body.score);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!database.users.some((item) => item.id === memberId) || !Number.isFinite(score) || score < 0 || score > 100) {
      return sendJson(response, 400, { error: 'Anggota atau nilai penilaian tidak valid.' });
    }
    const evaluation = {
      id: crypto.randomUUID(),
      evaluatorId: userId,
      memberId,
      score,
      note,
      createdAt: new Date().toISOString()
    };
    await updateDatabase((store) => {
      store.evaluations ||= [];
      store.evaluations.push(evaluation);
    });
    return sendJson(response, 201, { evaluation });
  }

  if (request.method === 'PATCH' && /^\/api\/admin\/users\/[^/]+$/.test(pathname)) {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });
    const database = await readDatabase();
    const currentUser = database.users.find((item) => item.id === userId);
    if (accountRole(currentUser) !== 'admin') return sendJson(response, 403, { error: 'Hanya admin yang dapat mengelola pengguna.' });
    const targetId = pathname.split('/')[4];
    const body = await readBody(request);
    if (body.role && !allowedRoles.has(body.role)) return sendJson(response, 400, { error: 'Peran tidak valid.' });
    if (body.status && !['active', 'blocked'].includes(body.status)) return sendJson(response, 400, { error: 'Status tidak valid.' });
    let updated;
    await updateDatabase((store) => {
      const target = store.users.find((item) => item.id === targetId);
      if (!target) return;
      if (body.role) target.role = body.role;
      if (body.status) target.status = body.status;
      updated = publicUser(target);
    });
    if (!updated) return sendJson(response, 404, { error: 'Pengguna tidak ditemukan.' });
    if (body.status === 'blocked') invalidateUserSessions(targetId);
    return sendJson(response, 200, { user: updated });
  }

  if (pathname === '/api/posts') {
    const userId = sessionUser(request);
    if (!userId) return sendJson(response, 401, { error: 'Silakan masuk terlebih dahulu.' });

    if (request.method === 'GET') {
      const database = await readDatabase();
      const posts = database.posts
        .filter((post) => post.userId === userId)
        .sort((first, second) => second.createdAt.localeCompare(first.createdAt))
        .map(({ id, title, category, content, createdAt }) => ({ id, title, category, content, createdAt }));
      return sendJson(response, 200, { posts });
    }

    if (request.method === 'POST') {
      const body = await readBody(request);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const content = typeof body.content === 'string' ? body.content.trim() : '';
      const category = body.category;
      if (!title || title.length > 120) {
        return sendJson(response, 400, { error: 'Judul wajib diisi (maksimal 120 karakter).' });
      }
      if (!content || content.length > 10000) {
        return sendJson(response, 400, { error: 'Isi wajib diisi (maksimal 10.000 karakter).' });
      }
      if (!['Kajian', 'Aksi', 'Tentang QAF'].includes(category)) {
        return sendJson(response, 400, { error: 'Kategori tulisan tidak valid.' });
      }
      const post = {
        id: crypto.randomUUID(),
        userId,
        title,
        category,
        content,
        createdAt: new Date().toISOString()
      };
      await updateDatabase((database) => {
        database.posts.push(post);
      });
      const { userId: ownerId, ...publicPost } = post;
      return sendJson(response, 201, { post: publicPost });
    }
  }

  return sendJson(response, 404, { error: 'Endpoint tidak ditemukan.' });
}

const app = express();
app.disable('x-powered-by');
app.use((request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'same-origin');
  next();
});
if (process.env.CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY) {
  app.use(clerkMiddleware());
}
app.use(berbagiApi);
app.use((request, response) => {
  handleRequest(request, response);
});

async function handleRequest(request, response) {
  try {
    const url = new URL(request.url, `http://${host}`);
    if (url.pathname.startsWith('/api/')) {
      await api(request, response, url.pathname);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end();
      return;
    }
    const fileName = publicFiles.get(url.pathname);
    if (!fileName) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Halaman tidak ditemukan.');
      return;
    }
    const filePath = path.join(publicDirectory, fileName);
    const contentTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mp3': 'audio/mpeg',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.webmanifest': 'application/manifest+json',
      '.json': 'application/json'
    };
    const content = await fs.readFile(filePath);
    response.writeHead(200, {
      'Content-Type': contentTypes[path.extname(fileName)] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error(error);
    errorRecords.push({
      at: new Date().toISOString(),
      message: error.message || 'Kesalahan tidak diketahui',
      status: error.status || 500
    });
    if (errorRecords.length > 100) errorRecords.shift();
    if (!response.headersSent) {
      sendJson(response, error.status || 500, {
        error: error.status ? error.message : 'Terjadi kesalahan pada server.'
      });
    } else {
      response.destroy();
    }
  }
}

const server = http.createServer(app);

server.listen(port, host, () => {
  console.log(`QAF Blog berjalan di http://${host}:${port}`);
});
