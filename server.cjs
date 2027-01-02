// Caranthir - small static file server for Railway (and local use). No dependencies.
// Start: node server.cjs   (uses PORT, default 3000)
// The app uses hash routes (#/p/...), so every page is index.html and no fallback route is needed.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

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
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf'
};

// Files that are for tests, tooling and docs only. Not part of the public site.
const PRIVATE = ['/.git', '/.local-tests', '/tests', '/qa', '/node_modules', '/package.json', '/package-lock.json', '/.gitignore', '/.env', '/README.md', '/server.cjs', '/nixpacks.toml', '/railway.json'];

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

const server = http.createServer(function (req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res,¶»§q«^