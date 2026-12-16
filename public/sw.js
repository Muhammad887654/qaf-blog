'use strict';

const CACHE_NAME = 'qaf-blog-v1';
const APP_SHELL = [
  '/',
  '/login',
  '/profil-qaf',
  '/styles.css?v=5',
  '/styles.css?v=6',
  '/app.js?v=4',
  '/app.js?v=6',
  '/manifest.webmanifest',
  '/berbagi/logo.png',
  '/icons/qaf-192.png',
  '/icons/qaf-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/berbagi/api/')) return;

  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
  );
});
