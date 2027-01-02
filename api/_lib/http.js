'use strict';

/* Small HTTP helpers for the Caranthir lead + analytics API. No dependencies. */

const crypto = require('crypto');

const MAX_BODY = 32 * 1024;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; immutable',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
};

const API_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store'
};

function applySecurityHeaders(res) {
  Object.keys(SECURITY_HEADERS).forEach(function (key) {
    if (!res.getHeader(key)) res.setHeader(key, SECURITY_HEADERS[key]);
  });
}

function sendJson(res, status, payload, extra) {
  let body;
  try {
    body = JSON.stringify(payload);
  } catch (error) {
    body = '{"ok":false,"error":"server_error"}';
    status = 500;
  }
  res.statusCode = status;
  Object.keys(API_HEADERS).forEach(function (key) { res.setHeader(key, API_HEADERS[key]); });
  if (extra) Object.keys(extra).forEach(function (key) { res.setHeader(key, extra[key]); });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function sendError(res, status, error, fields, extra) {
  const payload = { ok: false, error: error };
  if (fields) payload.fields = fields;
  sendJson(res, status, payload, extra);
}

/* Read the request body up to `limit` bytes. Handles raw streams, Vercel
   pre-parsed bodies and string/buffer bodies. */
function readRaw(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    let done = false;
    const chunks = [];
    req.on('data', function (chunk) {
      if (done) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > limit) {
        done = true;
        const err = new Error('too_large');
        err.code = 'too_large';
        reject(err);
        return;
      }
      chunks.push(buf);
    });
    req.on('end', function () {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', function (err) {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

/* Returns {ok:true, value} or sends the error response and returns {ok:false}. */
async function readJsonBody(req, res, limit) {
  const max = limit || MAX_BODY;
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    sendError(res, 415, 'unsupported_media_type');
    return { ok: false };
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > max) {
    sendError(res, 413, 'payload_too_large');
    return { ok: false };
  }
  let raw;
  if (req.body !== undefined && req.body !== null && (typeof req.body === 'object' || typeof req.body === 'string') && !Buffer.isBuffer(req.body)) {
    try {
      raw = Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body), 'utf8');
    } catch (error) {
      sendError(res, 400, 'invalid_json');
      return { ok: false };
    }
    if (raw.length > max) {
      sendError(res, 413, 'payload_too_large');
      return { ok: false };
    }
  } else if (Buffer.isBuffer(req.body)) {
    raw = req.body;
    if (raw.length > max) {
      sendError(res, 413, 'payload_too_large');
      return { ok: false };
    }
  } else {
    try {
      raw = await readRaw(req, max);
    } catch (error) {
      if (error && error.code === 'too_large') sendError(res, 413, 'payload_too_large');
      else sendError(res, 400, 'invalid_body');
      return { ok: false };
    }
  }
  if (!raw.length) {
    sendError(res, 400, 'invalid_json');
    return { ok: false };
  }
  let value;
  try {
    value = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    sendError(res, 400, 'invalid_json');
    return { ok: false };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    sendError(res, 400, 'invalid_json');
    return { ok: false };
  }
  return { ok: true, value: value };
}

/* Same-origin check for POST routes. Requests without an Origin header
   (server-to-server, tests) are allowed unless Sec-Fetch-Site says cross-site. */
function sameOriginOk(req) {
  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(String(origin));
      const host = String(req.headers.host || '').toLowerCase();
      if (parsed.host.toLowerCase() !== host) return false;
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (error) {
      return false;
    }
  }
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site === 'cross-site') return false;
  return true;
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  const socket = req.socket || req.connection;
  return (socket && socket.remoteAddress) || 'unknown';
}

/* One-way hash of the client IP for rate limiting only. A new day gives a new hash. */
function hashIp(ip, bucket) {
  return crypto.createHash('sha256').update('caranthir-ip:' + bucket + ':' + String(ip || 'unknown')).digest('hex').slice(0, 16);
}

function randomId(bytes) {
  return crypto.randomBytes(bytes || 6).toString('hex');
}

function utcDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function utcHour(ms) {
  return new Date(ms).toISOString().slice(0, 13);
}

module.exports = {
  MAX_BODY: MAX_BODY,
  SECURITY_HEADERS: SECURITY_HEADERS,
  applySecurityHeaders: applySecurityHeaders,
  sendJson: sendJson,
  sendError: sendError,
  readJsonBody: readJsonBody,
  sameOriginOk: sameOriginOk,
  getClientIp: getClientIp,
  hashIp: hashIp,
  randomId: randomId,
  utcDate: utcDate,
  utcHour: utcHour
};
