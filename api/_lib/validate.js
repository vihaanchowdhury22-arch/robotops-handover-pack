'use strict';

/* Input validation and sanitising for the lead form and analytics batches. */

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PERSONAL_DOMAINS = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'proton.me', 'protonmail.com', 'live.com', 'msn.com'];
const DEPLOYMENTS = ['0', '1-5', '6-20', '21-100', '100+'];
const ROBOT_TYPES = ['amr', 'agv', 'arm', 'asrs', 'mobile_manipulation', 'other'];
const CHANNELS = ['direct', 'organic', 'referral', 'paid', 'campaign', 'email', 'social', 'internal'];
const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'archived'];
const TRACK_EVENT_RE = /^[a-z][a-z0-9_]{2,40}$/;
const ATTRIBUTION_KEYS = ['source', 'medium', 'campaign', 'content', 'term', 'referrer', 'landingPath', 'channel'];

function stripControl(value) {
  // Keep tab and newline out: stored values are single-line except notes.
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanString(value, max) {
  if (typeof value !== 'string') return '';
  return stripControl(value).slice(0, max);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanAttribution(input) {
  const out = {};
  if (!isPlainObject(input)) return out;
  ATTRIBUTION_KEYS.forEach(function (key) {
    const value = input[key];
    if (typeof value !== 'string') return;
    let clean = stripControl(value).slice(0, 160);
    if (key === 'channel') {
      clean = clean.toLowerCase();
      if (CHANNELS.indexOf(clean) === -1) clean = '';
    }
    if (clean) out[key] = clean;
  });
  if (!out.channel) out.channel = 'direct';
  return out;
}

function normalizeWebsite(value) {
  const raw = cleanString(value, 200);
  if (!raw) return '';
  const withScheme = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch (error) {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!parsed.hostname || parsed.hostname.indexOf('.') === -1 || /\s/.test(parsed.hostname)) return null;
  return parsed.toString().replace(/\/$/, '').slice(0, 200);
}

function emailType(email) {
  const domain = String(email || '').split('@')[1] || '';
  return PERSONAL_DOMAINS.indexOf(domain.toLowerCase()) !== -1 ? 'personal' : 'business';
}

/* Returns {ok:true, lead} or {ok:false, fields:{field:message}}. */
function validateLead(input) {
  const fields = {};
  const body = isPlainObject(input) ? input : {};

  const name = cleanString(body.name, 140);
  if (name.length < 2 || name.length > 120) fields.name = 'Enter your name (2 to 120 characters).';

  const email = cleanString(body.email, 280).toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) fields.email = 'Enter a valid work email address.';

  const company = cleanString(body.company, 180);
  if (company.length < 2 || company.length > 160) fields.company = 'Enter your company name (2 to 160 characters).';

  const jobTitle = cleanString(body.jobTitle, 140);
  if (jobTitle.length < 2 || jobTitle.length > 120) fields.jobTitle = 'Enter your job title (2 to 120 characters).';

  let website = '';
  if (body.website !== undefined && body.website !== null && String(body.website).trim() !== '') {
    const normalized = normalizeWebsite(body.website);
    if (normalized === null) fields.website = 'Enter a valid website such as https://company.com.';
    else website = normalized;
  }

  const deployments = cleanString(body.deployments, 12);
  if (DEPLOYMENTS.indexOf(deployments) === -1) fields.deployments = 'Choose the number of robotics deployments.';

  const robotTypes = [];
  if (Array.isArray(body.robotTypes)) {
    body.robotTypes.forEach(function (item) {
      if (typeof item !== 'string') return;
      const clean = item.trim().toLowerCase();
      if (ROBOT_TYPES.indexOf(clean) !== -1 && robotTypes.indexOf(clean) === -1) robotTypes.push(clean);
    });
  }
  if (!robotTypes.length) fields.robotTypes = 'Choose at least one type of robotics system.';
  else if (robotTypes.length > 6) fields.robotTypes = 'Choose up to six types of robotics system.';

  const challenge = cleanString(body.challenge, 2100);
  if (challenge.length < 10 || challenge.length > 2000) fields.challenge = 'Describe your main commissioning challenge (10 to 2000 characters).';

  if (body.consent !== true) fields.consent = 'Confirm that Caranthir may use these details to contact you about a demonstration.';

  const honeypot = typeof body.companyFax === 'string' ? body.companyFax.trim() : '';
  if (honeypot) fields.companyFax = 'This field must stay empty.';

  const elapsed = body.elapsedMs;
  if (typeof elapsed !== 'number' || !Number.isFinite(elapsed) || elapsed < 800 || elapsed > 86400000) {
    fields.elapsedMs = 'Reload the page and submit the form again.';
  }

  if (Object.keys(fields).length) return { ok: false, fields: fields };

  return {
    ok: true,
    lead: {
      name: name,
      email: email,
      emailType: emailType(email),
      company: company,
      jobTitle: jobTitle,
      website: website,
      deployments: deployments,
      robotTypes: robotTypes,
      challenge: challenge,
      attribution: cleanAttribution(body.attribution),
      page: cleanString(body.page, 160)
    }
  };
}

function cleanProps(input) {
  const out = {};
  if (!isPlainObject(input)) return out;
  const keys = Object.keys(input).slice(0, 12);
  keys.forEach(function (key) {
    if (!/^[a-zA-Z0-9_.-]{1,40}$/.test(key)) return;
    const value = input[key];
    if (typeof value === 'string') out[key] = stripControl(value).slice(0, 200);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean' || value === null) out[key] = value;
  });
  return out;
}

/* Returns {ok:true, batch} or {ok:false, fields}. Invalid individual events are dropped. */
function validateTrack(input) {
  const body = isPlainObject(input) ? input : {};
  const fields = {};
  const sid = typeof body.sid === 'string' ? body.sid.trim() : '';
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sid)) fields.sid = 'Invalid session id.';
  const list = Array.isArray(body.events) ? body.events.slice(0, 25) : [];
  if (!list.length) fields.events = 'No events in the batch.';
  if (Object.keys(fields).length) return { ok: false, fields: fields };

  const now = Date.now();
  const oldest = now - 7 * 86400000;
  const newest = now + 5 * 60 * 1000;
  const events = [];
  list.forEach(function (raw) {
    if (!isPlainObject(raw)) return;
    const name = typeof raw.n === 'string' ? raw.n : '';
    if (!TRACK_EVENT_RE.test(name)) return;
    const ts = typeof raw.ts === 'number' && Number.isFinite(raw.ts) ? Math.round(raw.ts) : null;
    if (ts === null || ts < oldest || ts > newest) return;
    events.push({ n: name, p: cleanProps(raw.p), ts: ts });
  });
  if (!events.length) {
    return { ok: false, fields: { events: 'No valid events in the batch.' } };
  }
  return {
    ok: true,
    batch: {
      sid: sid,
      path: cleanString(body.path, 160),
      attribution: cleanAttribution(body.attribution),
      events: events
    }
  };
}

module.exports = {
  DEPLOYMENTS: DEPLOYMENTS,
  ROBOT_TYPES: ROBOT_TYPES,
  CHANNELS: CHANNELS,
  LEAD_STATUSES: LEAD_STATUSES,
  cleanString: cleanString,
  cleanAttribution: cleanAttribution,
  cleanProps: cleanProps,
  validateLead: validateLead,
  validateTrack: validateTrack,
  emailType: emailType,
  isPlainObject: isPlainObject
};
