// Caranthir - small static file server plus growth API for local use and Railway. No runtime dependencies beyond @vercel/blob on Vercel.
// Start: node server.cjs   (uses PORT, default 3000)
// The app uses hash routes (#/p/...), so every page is index.html and no fallback route is needed.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const handlers = require('./api/_lib/handlers');
const security = require('./api/_lib/http');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf'
};

// Files that are for tests, tooling and docs only. Not part of the public site.
const PRIVATE = ['/.git', '/.local-tests', '/.local-data', '/.vercel', '/tests', '/qa', '/node_modules', '/package.json', '/package-lock.json', '/.gitignore', '/.env', '/README.md', '/AUDIT.md', '/server.cjs', '/nixpacks.toml', '/railway.json', '/vercel.json', '/.vercelignore', '/design', '/matchiq', '/lib'];

function send(res, code, body, extra) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extra || {}));
  res.end(body);
}

const server = http.createServer(function (req, res) {
  security.applySecurityHeaders(res);

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  } catch (e) {
    return send(res, 400, 'Bad request');
  }

  /* Growth API: leads, analytics events and admin endpoints. */
  if (pathname === '/api' || pathname.indexOf('/api/') === 0) {
    return handlers.route(req, res);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  if (pathname.indexOf('\0') !== -1 || pathname.split('/').indexOf('..') !== -1) return send(res, 400, 'Bad request');
  if (pathname.split('/').some(function (part) { return part.charAt(0) === '.'; })) return send(res, 404, 'Not found');
  if (PRIVATE.some(function (p) { return pathname === p || pathname.indexOf(p + '/') === 0; })) return send(res, 404, 'Not found');
  if (pathname === '/admin') pathname = '/admin.html';
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = path.join(ROOT, pathname);
  if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) return send(res, 404, 'Not found');
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', function () { res.destroy(); }).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('Caranthir server on port ' + PORT);
});
