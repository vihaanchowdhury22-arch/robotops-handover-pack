/* Caranthir Handover Report - offline shell.
   Refresh this file when any cached file changes so installed copies pick up the new files. */
const VERSION = 'caranthir-shell-v38';
const CDN_JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './diagnostics.css',
  './marketing.css',
  './manifest.webmanifest',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/fonts/ibm-plex-sans-latin-400.woff2',
  './assets/fonts/ibm-plex-sans-latin-500.woff2',
  './assets/fonts/ibm-plex-sans-latin-600.woff2',
  './assets/fonts/ibm-plex-sans-latin-700.woff2',
  './assets/fonts/oswald-latin-600.woff2',
  './assets/fonts/oswald-latin-700.woff2',
  './assets/img/hero-warehouse.jpg',
  './assets/img/amr-warehouse.jpg',
  './rules.json',
  './js/i18n.js',
  './js/i18n/en.js',
  './js/i18n/zh.js',
  './js/i18n/ja.js',
  './js/i18n/ko.js',
  './js/i18n/de.js',
  './js/i18n/es.js',
  './js/demo-assets.js',
  './js/core.js',
  './js/rules.js',
  './js/store.js',
  './js/pdf.js',
  './js/sim.js',
  './js/app.js'
];

const scopeUrl = function (path) {
  return new URL(path, self.registration.scope).href;
};

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(VERSION);
    const jobs = ASSETS.map(function (asset) {
      return cache.add(new Request(scopeUrl(asset), { cache: 'reload' })).catch(function () {});
    });
    jobs.push(cache.add(new Request(CDN_JSPDF, { mode: 'cors', cache: 'reload' })).catch(function () {}));
    await Promise.all(jobs);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (key) { return key !== VERSION; }).map(function (key) {
      return caches.delete(key);
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith((async function () {
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          const cache = await caches.open(VERSION);
          cache.put(scopeUrl('./index.html'), fresh.clone()).catch(function () {});
        }
        return fresh;
      } catch (error) {
        const cached = (await caches.match(scopeUrl('./index.html'))) || (await caches.match(scopeUrl('./')));
        if (cached) return cached;
        return new Response('Offline and no cached copy is available. Reconnect and reload the page.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith((async function () {
      const cache = await caches.open(VERSION);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok) cache.put(request, response.clone()).catch(function () {});
      return response;
    })());
    return;
  }

  if (request.url === CDN_JSPDF) {
    event.respondWith((async function () {
      const cache = await caches.open(VERSION);
      const cached = await cache.match(CDN_JSPDF);
      if (cached) return cached;
      const response = await fetch(request);
      if (response && (response.ok || response.type === 'opaque')) cache.put(CDN_JSPDF, response.clone()).catch(function () {});
      return response;
    })());
  }
});
