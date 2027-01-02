'use strict';

/* Admin bearer-token check for the lead inbox and analytics summary. */

const crypto = require('crypto');

function digest(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

/* Returns true, false, or the string 'unconfigured' when no admin token is set. */
function isAdmin(req) {
  const expected = process.env.CARANTHIR_ADMIN_TOKEN;
  if (!expected) return 'unconfigured';
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const given = digest(match[1].trim());
  const want = digest(expected);
  try {
    return crypto.timingSafeEqual(given, want);
  } catch (error) {
    return false;
  }
}

module.exports = { isAdmin: isAdmin };
