'use strict';

/* Caranthir growth API: demo requests (leads), analytics events and the admin summary.
   Shared by the Vercel functions in api/ and by server.cjs for local use. */

const http = require('./http');
const store = require('./store');
const auth = require('./auth');
const validate = require('./validate');
const notify = require('./notify');

const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LEAD_RATE_LIMIT = 8;      // per IP hash per UTC day
const TRACK_RATE_LIMIT = 120;   // batches per IP hash per UTC hour
const ANALYTICS_EVENT_CAP = 5000;
const ANALYTICS_DAY_CAP = 1000;
const LEADS_CAP = 5000;

function nowIso(ms) {
  return new Date(ms).toISOString();
}

function makeReference() {
  let out = '';
  for (let i = 0; i < 6; i += 1) out += REF_ALPHABET[cryptoRandomInt(REF_ALPHABET.length)];
  return 'CR-' + out;
}

function cryptoRandomInt(max) {
  const crypto = require('crypto');
  return crypto.randomInt(max);
}

function uaClass(req) {
  const ua = String(req.headers['user-agent'] || '').toLowerCase();
  if (!ua) return 'unknown';
  if (/bot|crawler|spider|slurp|bingpreview|curl|wget|python-requests|go-http-client|axios|postman/.test(ua)) return 'automation';
  if (/mobi|android|iphone|ipad|tablet/.test(ua)) return 'mobile';
  return 'desktop';
}

/* Lists every item under a prefix up to a cap. */
async function listRange(prefix, cap, pageSize) {
  const size = Math.min(Math.max(pageSize || 1000, 1), 1000);
  const max = cap || 5000;
  let items = [];
  let cursor = null;
  let truncated = false;
  for (let guard = 0; guard < 50; guard += 1) {
    const result = await store.listJson(prefix, { limit: size, cursor: cursor || undefined });
    const room = max - items.length;
    if (result.items.length > room) {
      items = items.concat(result.items.slice(0, room));
      truncated = true;
      break;
    }
    items = items.concat(result.items);
    cursor = result.cursor;
    if (!result.hasMore) break;
    if (!cursor) { truncated = true; break; }
    if (items.length >= max) { truncated = true; break; }
  }
  return { items: items, truncated: truncated };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      out[current] = await fn(items[current], current);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  return out;
}

function eachDate(from, to) {
  const dates = [];
  let cursor = Date.parse(from + 'T00:00:00Z');
  const end = Date.parse(to + 'T00:00:00Z');
  for (let guard = 0; guard < 100 && cursor <= end; guard += 1) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += 86400000;
  }
  return dates;
}

function hostOf(referrer) {
  if (!referrer) return 'direct';
  const raw = String(referrer).trim();
  if (!raw || raw.toLowerCase() === 'direct') return 'direct';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw);
    const host = (url.hostname || '').toLowerCase().replace(/^www\./, '');
    return host || 'direct';
  } catch (error) {
    return 'direct';
  }
}

/* ================= POST /api/demo-request ================= */

async function demoRequest(req, res) {
  if (req.method !== 'POST') return http.sendError(res, 405, 'method_not_allowed', null, { Allow: 'POST' });
  if (!http.sameOriginOk(req)) return http.sendError(res, 403, 'forbidden_origin');
  const parsed = await http.readJsonBody(req, res);
  if (!parsed.ok) return undefined;

  const now = Date.now();
  const today = http.utcDate(now);
  const ipHash = http.hashIp(http.getClientIp(req), today);

  try {
    const bucket = await store.listJson('rl/' + today + '/' + ipHash + '/', { limit: LEAD_RATE_LIMIT + 1 });
    if (bucket.items.length >= LEAD_RATE_LIMIT) {
      return http.sendError(res, 429, 'rate_limited', null, { 'Retry-After': '3600' });
    }
    await store.putJson('rl/' + today + '/' + ipHash + '/' + now + '-' + http.randomId(4) + '.json', { t: now }, { allowOverwrite: true });
  } catch (error) {
    return http.sendError(res, 500, 'storage_unavailable');
  }

  const result = validate.validateLead(parsed.value);
  if (!result.ok) return http.sendError(res, 400, 'validation_failed', result.fields);

  const id = 'lead_' + now.toString(36) + '_' + http.randomId(3);
  const lead = Object.assign({
    id: id,
    reference: makeReference(),
    receivedAt: nowIso(now),
    status: 'new'
  }, result.lead, {
    userAgentClass: uaClass(req),
    ipHash: ipHash
  });

  try {
    lead.notify = await notify.sendLeadNotification(lead);
  } catch (error) {
    lead.notify = 'failed';
  }

  try {
    await store.putJson('leads/' + today.slice(0, 7) + '/' + now + '-' + id + '.json', lead);
  } catch (error) {
    return http.sendError(res, 500, 'storage_unavailable');
  }

  return http.sendJson(res, 201, { ok: true, id: lead.id, reference: lead.reference, receivedAt: lead.receivedAt });
}

/* ================= GET / PATCH /api/leads (admin) ================= */

function adminGate(req, res) {
  const check = auth.isAdmin(req);
  if (check === 'unconfigured') {
    http.sendError(res, 503, 'admin_not_configured');
    return false;
  }
  if (!check) {
    http.sendError(res, 401, 'unauthorized');
    return false;
  }
  return true;
}

async function loadAllLeads() {
  const listing = await listRange('leads/', LEADS_CAP, 1000);
  const docs = await mapLimit(listing.items, 8, async function (item) {
    try {
      return await store.getJson(item);
    } catch (error) {
      return null;
    }
  });
  return { items: listing.items, leads: docs.filter(Boolean), truncated: listing.truncated };
}

async function getLeads(req, res, url) {
  const status = url.searchParams.get('status');
  if (status && validate.LEAD_STATUSES.indexOf(status) === -1) {
    return http.sendError(res, 400, 'validation_failed', { status: 'Unknown status filter.' });
  }
  const loaded = await loadAllLeads();
  let leads = loaded.leads;
  if (status) leads = leads.filter(function (lead) { return lead.status === status; });
  leads.sort(function (a, b) {
    const ta = Date.parse(a.receivedAt) || 0;
    const tb = Date.parse(b.receivedAt) || 0;
    return tb - ta;
  });
  if (loaded.truncated) res.setHeader('X-Result-Truncated', 'true');
  return http.sendJson(res, 200, { ok: true, count: leads.length, leads: leads, truncated: loaded.truncated });
}

async function patchLead(req, res) {
  const parsed = await http.readJsonBody(req, res);
  if (!parsed.ok) return undefined;
  const body = parsed.value;
  const fields = {};
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!/^lead_[a-z0-9_]{3,64}$/.test(id)) fields.id = 'Invalid lead id.';
  const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  if (validate.LEAD_STATUSES.indexOf(status) === -1) fields.status = 'Choose new, contacted, qualified or archived.';
  let note;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') fields.note = 'The note must be text.';
    else {
      note = body.note.replace(/\u0000/g, '').trim();
      if (note.length > 1000) fields.note = 'Keep the note under 1000 characters.';
    }
  }
  if (Object.keys(fields).length) return http.sendError(res, 400, 'validation_failed', fields);

  const listing = await listRange('leads/', LEADS_CAP, 1000);
  const suffix = '-' + id + '.json';
  const item = listing.items.find(function (entry) { return entry.pathname.slice(-suffix.length) === suffix; });
  if (!item) return http.sendError(res, 404, 'not_found');
  const lead = await store.getJson(item);
  if (!lead) return http.sendError(res, 404, 'not_found');

  const at = new Date().toISOString();
  lead.status = status;
  lead.updatedAt = at;
  if (note !== undefined) {
    if (note) lead.note = note;
    else delete lead.note;
  }
  if (!Array.isArray(lead.history)) lead.history = [];
  const entry = { at: at, status: status };
  if (note) entry.note = note;
  lead.history.push(entry);
  if (lead.history.length > 50) lead.history = lead.history.slice(-50);

  await store.putJson(item.pathname, lead, { allowOverwrite: true });
  return http.sendJson(res, 200, { ok: true, lead: lead });
}

async function leads(req, res) {
  if (!adminGate(req, res)) return undefined;
  const url = new URL(req.url || '/api/leads', 'http://local');
  if (req.method === 'GET') return getLeads(req, res, url);
  if (req.method === 'PATCH') return patchLead(req, res);
  return http.sendError(res, 405, 'method_not_allowed', null, { Allow: 'GET, PATCH' });
}

/* ================= POST /api/track ================= */

async function track(req, res) {
  if (req.method !== 'POST') return http.sendError(res, 405, 'method_not_allowed', null, { Allow: 'POST' });
  if (!http.sameOriginOk(req)) return http.sendError(res, 403, 'forbidden_origin');
  const parsed = await http.readJsonBody(req, res);
  if (!parsed.ok) return undefined;

  const now = Date.now();
  const today = http.utcDate(now);
  const hour = http.utcHour(now);
  const ipHash = http.hashIp(http.getClientIp(req), today + '-' + hour);

  try {
    const bucket = await store.listJson('rl-track/' + hour + '/' + ipHash + '/', { limit: TRACK_RATE_LIMIT + 1 });
    if (bucket.items.length >= TRACK_RATE_LIMIT) {
      return http.sendError(res, 429, 'rate_limited', null, { 'Retry-After': '600' });
    }
    await store.putJson('rl-track/' + hour + '/' + ipHash + '/' + now + '-' + http.randomId(4) + '.json', { t: now }, { allowOverwrite: true });
  } catch (error) {
    return http.sendError(res, 500, 'storage_unavailable');
  }

  const result = validate.validateTrack(parsed.value);
  if (!result.ok) return http.sendError(res, 400, 'validation_failed', result.fields);

  const doc = {
    receivedAt: nowIso(now),
    sid: result.batch.sid,
    path: result.batch.path,
    attribution: result.batch.attribution,
    events: result.batch.events,
    uaClass: uaClass(req)
  };

  try {
    await store.putJson('events/' + today + '/' + now + '-' + http.randomId(5) + '.json', doc);
  } catch (error) {
    return http.sendError(res, 500, 'storage_unavailable');
  }
  return http.sendJson(res, 202, { ok: true, accepted: result.batch.events.length });
}

/* ================= GET /api/analytics (admin) ================= */

async function analytics(req, res) {
  if (req.method !== 'GET') return http.sendError(res, 405, 'method_not_allowed', null, { Allow: 'GET' });
  if (!adminGate(req, res)) return undefined;

  const url = new URL(req.url || '/api/analytics', 'http://local');
  const requested = parseInt(url.searchParams.get('days') || '30', 10);
  const days = Math.min(Math.max(Number.isFinite(requested) ? requested : 30, 1), 90);
  const now = Date.now();
  const to = http.utcDate(now);
  const from = http.utcDate(now - (days - 1) * 86400000);
  const dates = eachDate(from, to);

  let truncated = false;

  /* Leads in range */
  const loadedLeads = await loadAllLeads();
  if (loadedLeads.truncated) truncated = true;
  const rangeLeads = loadedLeads.leads.filter(function (lead) {
    const t = Date.parse(lead.receivedAt);
    if (!Number.isFinite(t)) return false;
    const date = http.utcDate(t);
    return date >= from && date <= to;
  });

  /* Events in range */
  const eventItems = [];
  for (const date of dates) {
    if (eventItems.length >= ANALYTICS_EVENT_CAP) { truncated = true; break; }
    const room = Math.min(ANALYTICS_DAY_CAP, ANALYTICS_EVENT_CAP - eventItems.length);
    const listing = await listRange('events/' + date + '/', room, 1000);
    if (listing.truncated) truncated = true;
    listing.items.forEach(function (item) { eventItems.push(item); });
  }
  const eventDocs = (await mapLimit(eventItems, 8, async function (item) {
    try {
      return await store.getJson(item);
    } catch (error) {
      return null;
    }
  })).filter(Boolean);

  /* Aggregates */
  const totals = { pageViews: 0, visitors: 0, sessions: 0, events: 0, leads: rangeLeads.length };
  const allVisitors = new Set();
  const allSessions = new Set();
  const channelMap = new Map();
  const campaignMap = new Map();
  const referrerMap = new Map();
  const dailyMap = new Map();
  dates.forEach(function (date) {
    dailyMap.set(date, { date: date, pageViews: 0, visitors: new Set(), leads: 0 });
  });
  const eventMap = new Map();
  const ctaMap = new Map();
  const sectionMap = new Map();
  const tabMap = new Map();
  let namedDemoClicks = 0;
  let taggedDemoClicks = 0;

  function channelRow(channel) {
    if (!channelMap.has(channel)) channelMap.set(channel, { channel: channel, pageViews: 0, visitors: new Set(), leads: 0 });
    return channelMap.get(channel);
  }
  function campaignRow(campaign, source, medium) {
    const key = campaign + '\u0000' + source + '\u0000' + medium;
    if (!campaignMap.has(key)) campaignMap.set(key, { campaign: campaign, source: source, medium: medium, pageViews: 0, visitors: new Set(), leads: 0 });
    return campaignMap.get(key);
  }
  function referrerRow(host) {
    if (!referrerMap.has(host)) referrerMap.set(host, { host: host, pageViews: 0, visitors: new Set() });
    return referrerMap.get(host);
  }

  const DEMO_FUNNEL_NAMES = ['demo_request_click', 'demo_request_open', 'demo_request_submit', 'demo_request_success', 'demo_request_error', 'interactive_demo_launch', 'interactive_demo_tab'];

  eventDocs.forEach(function (doc) {
    const attribution = validate.cleanAttribution(doc.attribution);
    const sid = typeof doc.sid === 'string' && doc.sid ? doc.sid : 'unknown';
    const list = Array.isArray(doc.events) ? doc.events : [];
    list.forEach(function (event) {
      if (!event || typeof event.n !== 'string') return;
      const name = event.n;
      const p = validate.isPlainObject(event.p) ? event.p : {};
      const ts = Number.isFinite(event.ts) ? event.ts : Date.parse(doc.receivedAt);
      const date = http.utcDate(Number.isFinite(ts) ? ts : now);
      totals.events += 1;
      allVisitors.add(sid);
      allSessions.add(sid + '|' + date);

      if (!eventMap.has(name)) eventMap.set(name, { name: name, count: 0, sessions: new Set() });
      const evRow = eventMap.get(name);
      evRow.count += 1;
      evRow.sessions.add(sid);

      if (name === 'page_view') {
        totals.pageViews += 1;
        const channel = attribution.channel || 'direct';
        const ch = channelRow(channel);
        ch.pageViews += 1;
        ch.visitors.add(sid);
        const source = attribution.source || '';
        const medium = attribution.medium || '';
        if (attribution.campaign) {
          const camp = campaignRow(attribution.campaign, source, medium);
          camp.pageViews += 1;
          camp.visitors.add(sid);
        }
        const host = hostOf(attribution.referrer);
        const ref = referrerRow(host);
        ref.pageViews += 1;
        ref.visitors.add(sid);
        const day = dailyMap.get(date);
        if (day) {
          day.pageViews += 1;
          day.visitors.add(sid);
        }
      } else if (name === 'cta_click') {
        const location = typeof p.location === 'string' && p.location ? p.location : 'unknown';
        if (!ctaMap.has(location)) ctaMap.set(location, { location: location, count: 0, sessions: new Set() });
        const row = ctaMap.get(location);
        row.count += 1;
        row.sessions.add(sid);
        if (p.kind === 'demo_request' || p.target === 'demo_request' || location === 'demo_request') taggedDemoClicks += 1;
      } else if (name === 'demo_request_click') {
        namedDemoClicks += 1;
      } else if (name === 'section_view') {
        const id = typeof p.id === 'string' && p.id ? p.id : 'unknown';
        if (!sectionMap.has(id)) sectionMap.set(id, { id: id, views: 0, visitors: new Set() });
        const row = sectionMap.get(id);
        row.views += 1;
        row.visitors.add(sid);
      } else if (name === 'interactive_demo_tab') {
        const tab = typeof p.tab === 'string' && p.tab ? p.tab : 'unknown';
        tabMap.set(tab, (tabMap.get(tab) || 0) + 1);
      }
    });
  });

  rangeLeads.forEach(function (lead) {
    const t = Date.parse(lead.receivedAt);
    const date = Number.isFinite(t) ? http.utcDate(t) : '';
    const attribution = validate.cleanAttribution(lead.attribution);
    const channel = attribution.channel || 'direct';
    channelRow(channel).leads += 1;
    if (attribution.campaign) campaignRow(attribution.campaign, attribution.source || '', attribution.medium || '').leads += 1;
    const day = dailyMap.get(date);
    if (day) day.leads += 1;
  });

  function countOf(name) {
    return eventMap.has(name) ? eventMap.get(name).count : 0;
  }
  function byDesc(field, secondary) {
    return function (a, b) {
      const diff = (b[field] || 0) - (a[field] || 0);
      if (diff) return diff;
      return secondary ? secondary(a, b) : 0;
    };
  }

  totals.visitors = allVisitors.size;
  totals.sessions = allSessions.size;

  const channels = Array.from(channelMap.values()).map(function (row) {
    return { channel: row.channel, pageViews: row.pageViews, visitors: row.visitors.size, leads: row.leads };
  }).sort(function (a, b) { return (b.pageViews - a.pageViews) || (b.leads - a.leads) || a.channel.localeCompare(b.channel); });

  const campaigns = Array.from(campaignMap.values()).map(function (row) {
    return { campaign: row.campaign, source: row.source, medium: row.medium, pageViews: row.pageViews, visitors: row.visitors.size, leads: row.leads };
  }).sort(function (a, b) { return (b.pageViews - a.pageViews) || (b.leads - a.leads) || a.campaign.localeCompare(b.campaign); });

  const referrers = Array.from(referrerMap.values()).map(function (row) {
    return { host: row.host, pageViews: row.pageViews, visitors: row.visitors.size };
  }).sort(byDesc('pageViews', function (a, b) { return a.host.localeCompare(b.host); }));

  const daily = dates.map(function (date) {
    const row = dailyMap.get(date);
    return { date: date, pageViews: row.pageViews, visitors: row.visitors.size, leads: row.leads };
  });

  const events = Array.from(eventMap.values()).map(function (row) {
    return { name: row.name, count: row.count, sessions: row.sessions.size };
  }).sort(byDesc('count', function (a, b) { return a.name.localeCompare(b.name); }));

  const cta = Array.from(ctaMap.values()).map(function (row) {
    return { location: row.location, count: row.count, sessions: row.sessions.size };
  }).sort(byDesc('count', function (a, b) { return a.location.localeCompare(b.location); }));

  const sections = Array.from(sectionMap.values()).map(function (row) {
    return { id: row.id, views: row.views, visitors: row.visitors.size };
  }).sort(byDesc('views', function (a, b) { return a.id.localeCompare(b.id); }));

  const funnel = {
    demoClicks: Math.max(namedDemoClicks, taggedDemoClicks),
    formOpens: DEMO_FUNNEL_NAMES.indexOf('demo_request_open') !== -1 ? countOf('demo_request_open') : 0,
    submits: countOf('demo_request_submit'),
    successes: countOf('demo_request_success'),
    errors: countOf('demo_request_error'),
    launches: countOf('interactive_demo_launch'),
    demoTabs: countOf('interactive_demo_tab')
  };

  const demo = {
    launches: funnel.launches,
    tabs: Array.from(tabMap.entries()).map(function (entry) { return { tab: entry[0], count: entry[1] }; })
      .sort(byDesc('count', function (a, b) { return a.tab.localeCompare(b.tab); }))
  };

  return http.sendJson(res, 200, {
    ok: true,
    range: { days: days, from: from, to: to },
    generatedAt: new Date().toISOString(),
    truncated: truncated,
    totals: totals,
    channels: channels,
    campaigns: campaigns,
    referrers: referrers,
    daily: daily,
    events: events,
    cta: cta,
    sections: sections,
    funnel: funnel,
    demo: demo
  });
}

/* ================= GET /api/health ================= */

async function health(req, res) {
  if (req.method !== 'GET') return http.sendError(res, 405, 'method_not_allowed', null, { Allow: 'GET' });
  return http.sendJson(res, 200, {
    ok: true,
    service: 'caranthir-growth',
    storage: store.storageKind(),
    email: notify.emailConfigured() ? 'configured' : 'not_configured'
  });
}

/* ================= Router used by server.cjs and the Vercel functions ================= */

const ROUTES = {
  '/api/demo-request': demoRequest,
  '/api/leads': leads,
  '/api/track': track,
  '/api/analytics': analytics,
  '/api/health': health
};

async function route(req, res) {
  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://local').pathname;
  } catch (error) {
    return http.sendError(res, 400, 'bad_request');
  }
  if (pathname.length > 1 && pathname.slice(-1) === '/') pathname = pathname.slice(0, -1);
  const handler = ROUTES[pathname];
  if (!handler) return http.sendError(res, 404, 'not_found');
  try {
    return await handler(req, res);
  } catch (error) {
    if (res.headersSent) return undefined;
    return http.sendError(res, 500, 'server_error');
  }
}

module.exports = {
  route: route,
  demoRequest: demoRequest,
  leads: leads,
  track: track,
  analytics: analytics,
  health: health
};
