'use strict';

/* JSON storage for leads and analytics.
   - On Vercel (or when BLOB_READ_WRITE_TOKEN is present) uses the private Vercel Blob store
     through the official SDK.
   - Locally and in tests uses plain JSON files under CARANTHIR_DATA_DIR or ./.local-data. */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

let blobSdk = null;
if (process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN) {
  try {
    blobSdk = require('@vercel/blob');
  } catch (error) {
    blobSdk = null;
  }
}
const useBlob = !!blobSdk;

function dataBase() {
  return process.env.CARANTHIR_DATA_DIR || path.join(ROOT, '.local-data');
}

function cleanPath(pathname) {
  const value = String(pathname || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!value || value.indexOf('..') !== -1 || value.indexOf('\0') !== -1 || !/^[A-Za-z0-9._/-]+$/.test(value)) {
    throw new Error('bad_path');
  }
  return value;
}

function fileFor(pathname) {
  const base = path.resolve(dataBase());
  const full = path.resolve(base, cleanPath(pathname));
  if (full !== base && full.indexOf(base + path.sep) !== 0) throw new Error('bad_path');
  return full;
}

async function putJson(pathname, obj, opts) {
  const p = cleanPath(pathname);
  const body = JSON.stringify(obj);
  if (useBlob) {
    const allowOverwrite = !(opts && opts.allowOverwrite === false);
    const result = await blobSdk.put(p, body, {
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: allowOverwrite
    });
    return { pathname: result.pathname || p, url: result.url || null };
  }
  const full = fileFor(p);
  await fsp.mkdir(path.dirname(full), { recursive: true });
  const tmp = full + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, body, 'utf8');
  await fsp.rename(tmp, full);
  return { pathname: p, url: null };
}

/* Lists JSON blobs under a prefix. Returns {items:[{pathname,url}], hasMore, cursor}. */
async function listJson(prefix, opts) {
  const want = Math.min(Math.max(parseInt((opts && opts.limit) || 1000, 10) || 1000, 1), 1000);
  const cursor = opts && opts.cursor ? String(opts.cursor) : undefined;
  const p = String(prefix || '').replace(/^\/+/, '');
  if (useBlob) {
    const options = { prefix: p, limit: want };
    if (cursor) options.cursor = cursor;
    const result = await blobSdk.list(options);
    return {
      items: (result.blobs || []).map(function (b) { return { pathname: b.pathname, url: b.url || null, uploadedAt: b.uploadedAt || null }; }),
      hasMore: !!result.hasMore,
      cursor: result.cursor || null
    };
  }
  const base = path.resolve(dataBase());
  const all = [];
  async function walk(dir, rel) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      return;
    }
    for (const entry of entries) {
      const child = path.join(dir, entry.name);
      const childRel = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isDirectory()) await walk(child, childRel);
      else if (entry.isFile() && entry.name.endsWith('.json')) all.push(childRel);
    }
  }
  await walk(base, '');
  const matched = all.filter(function (rel) { return rel.indexOf(p) === 0; }).sort();
  const offset = cursor ? Math.max(0, parseInt(cursor, 10) || 0) : 0;
  const slice = matched.slice(offset, offset + want);
  const hasMore = offset + want < matched.length;
  return {
    items: slice.map(function (rel) { return { pathname: rel, url: null, uploadedAt: null }; }),
    hasMore: hasMore,
    cursor: hasMore ? String(offset + want) : null
  };
}

async function getJson(item) {
  const target = item && (item.url || item.pathname);
  if (!target) return null;
  if (useBlob) {
    try {
      /* @vercel/blob v3 returns the body as a web ReadableStream in `stream` (the `blob` field is metadata only).
         useCache: false avoids reading a stale copy after a lead is updated. */
      const result = await blobSdk.get(target, { access: 'private', useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const text = await new Response(result.stream).text();
      return JSON.parse(text);
    } catch (error) {
      const name = error && error.name ? String(error.name) : '';
      if (name.indexOf('NotFound') !== -1 || (error && error.status === 404)) return null;
      throw error;
    }
  }
  try {
    const text = await fsp.readFile(fileFor(item.pathname), 'utf8');
    return JSON.parse(text);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function deleteJson(item) {
  const target = item && (item.url || item.pathname);
  if (!target) return;
  if (useBlob) {
    await blobSdk.del(target);
    return;
  }
  try {
    await fsp.unlink(fileFor(item.pathname));
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
}

function storageKind() {
  return useBlob ? 'blob' : 'file';
}

module.exports = {
  putJson: putJson,
  listJson: listJson,
  getJson: getJson,
  deleteJson: deleteJson,
  storageKind: storageKind
};
