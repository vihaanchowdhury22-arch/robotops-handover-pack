/* Caranthir Handover Report - offline shell.
   Refresh this file when any cached file changes so installed copies pick up the new files. */
const VERSION = 'caranthir-shell-v1';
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
      return cache.add(new Request(scopeUrl(asset¶»§q«^