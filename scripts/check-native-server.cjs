'use strict';

const serverUrl = process.env.QAF_SERVER_URL?.trim();

if (!serverUrl) {
  console.error('Set QAF_SERVER_URL to the deployed HTTPS QAF Blog URL before syncing a native app.');
  process.exit(1);
}

let parsedUrl;
try {
  parsedUrl = new URL(serverUrl);
} catch {
  console.error('QAF_SERVER_URL must be a valid HTTPS URL.');
  process.exit(1);
}

if (
  parsedUrl.protocol !== 'https:' ||
  parsedUrl.username ||
  parsedUrl.password ||
  parsedUrl.pathname !== '/' ||
  parsedUrl.search ||
  parsedUrl.hash
) {
  console.error('QAF_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment.');
  process.exit(1);
}
