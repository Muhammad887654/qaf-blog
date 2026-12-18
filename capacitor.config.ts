import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.QAF_SERVER_URL?.trim();

if (serverUrl) {
  const parsedUrl = new URL(serverUrl);
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error('QAF_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment.');
  }
}

const config: CapacitorConfig = {
  appId: 'id.umbandung.qafblog',
  appName: 'QAF Blog',
  webDir: 'public',
  ...(serverUrl ? { server: { url: serverUrl } } : {})
};

export default config;
