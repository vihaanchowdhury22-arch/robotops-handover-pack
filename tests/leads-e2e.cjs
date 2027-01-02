/* Node checks for the Caranthir lead capture + analytics API.
   Starts server.cjs on port 3100 with a temp data folder and the local admin token.
   Run: node tests/leads-e2e.cjs */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = process.env.LEADS_TEST_PORT || '3100';
const BASE = 'http://127.0.0.1:' + PORT;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caranthir-leads-test-'));
const TOKEN_FILE = '/tmp/caranthir-admin-token';
const ADMIN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '';

const results = [];
let child = null;

function ok(cond, message) { if (!cond) throw new Error(message); }
async function step(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log('PASS  ' + name + (detail ? ' -> ' + detail : ''));
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log('FAIL  ' + name + ' -> ' + error.message);
  }
}

async function call(method, pathname, body, headers) {
  const options = { method, headers: Object.assign({}, headers || {}) };
  if (body !== undefined && body !== null) {
    if (typeof body === 'string') options.body = body;
    else {
      options.body = JSON.stringify(body);
      if (!options.headers['Content-Type']) options.headers['Content-Type'] = 'application/json';
    }
  }
  const response = await fetch(BASE + pathname, options);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch (error) { json = null; }
  return { status: response.status, json, text, headers: response.headers };
}
function auth(token) { return { Authorization: 'Bearer ' + (token === undefined ? ADMIN : token) }; }
function leadBody(over) {
  return Object.assign({
    name: 'Alex Rivera',
    email: 'alex@acme-robotics.com',
    company: 'Acme Robotics',
    jobTitle: 'Commissioning Manager',
    website: 'acme-robotics.com',
    deployments: '6-20',
    robotTypes: ['amr', 'asrs'],
    challenge: 'We need a repeatable acceptance record for every AMR site we deploy.',
    consent: true,
    companyFax: '',
    elapsedMs: 4000,
    attribution: { channel: 'organic', source: 'google', medium: 'organic', referrer: 'https://www.google.com/', campaign: 'q1-launch', landingPath: '/' },
    page: '/'
  }, over || {});
}
async function waitForHealth() {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    try {
      const res = await fetch(BASE + '/api/health');
      if (res.ok) return true;
    } catch (error) { /* not ready */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

(async () => {
  ok(ADMIN.length > 8, 'Admin token file is missing at ' + TOKEN_FILE);
  child = spawn(process.execPath, ['server.cjs'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT, CARANTHIR_DATA_DIR: DATA_DIR, CARANTHIR_ADMIN_TOKEN: ADMIN, VERCEL: '', BLOB_READ_WRITE_TOKEN: '' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', (d) => { serverLog += String(d); });
  child.stderr.on('data', (d) => { serverLog += String(d); });
  ok(await waitForHealth(), 'Server did not start on ' + BASE + ': ' + serverLog.slice(0, 300));

  let leadId = '';
  let leadRef = '';

  await step('GET /api/health reports file storage and email status', async () => {
    const res = await call('GET', '/api/health');
    ok(res.status === 200 && res.json.ok === true && res.json.storage === 'file' && res.json.email === 'not_configured', 'health: ' + res.status + ' ' + res.text.slice(0, 160));
    ok(res.headers.get('cache-control') === 'no-store', 'health cache-control: ' + res.headers.get('cache-control'));
    return 'storage=file, email=not_configured';
  });

  await step('Invalid lead returns field errors', async () => {
    const res = await call('POST', '/api/demo-request', {}, { 'x-forwarded-for': '198.51.100.1' });
    ok(res.status === 400 && res.json.error === 'validation_failed', 'status ' + res.status + ' ' + res.text.slice(0, 120));
    for (const field of ['name', 'email', 'company', 'jobTitle', 'deployments', 'robotTypes', 'challenge', 'consent', 'elapsedMs']) {
      ok(res.json.fields && res.json.fields[field], 'missing field error: ' + field);
    }
    return Object.keys(res.json.fields).length + ' field errors';
  });

  await step('Honeypot, fast submit, wrong content type, oversize and cross-origin are rejected', async () => {
    const honey = await call('POST', '/api/demo-request', leadBody({ companyFax: 'spam' }), { 'x-forwarded-for': '198.51.100.2' });
    ok(honey.status === 400 && honey.json.fields && honey.json.fields.companyFax, 'honeypot: ' + honey.status);
    const fast = await call('POST', '/api/demo-request', leadBody({ elapsedMs: 100 }), { 'x-forwarded-for': '198.51.100.3' });
    ok(fast.status === 400 && fast.json.fields && fast.json.fields.elapsedMs, 'elapsedMs: ' + fast.status);
    const wrongType = await call('POST', '/api/demo-request', 'hello', { 'Content-Type': 'text/plain', 'x-forwarded-for': '198.51.100.4' });
    ok(wrongType.status === 415, 'content type: ' + wrongType.status);
    const big = await call('POST', '/api/demo-request', '{"name":"' + 'x'.repeat(40000) + '"}', { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.5' });
    ok(big.status === 413, 'oversize: ' + big.status);
    const cross = await call('POST', '/api/demo-request', leadBody(), { Origin: 'https://evil.example', 'x-forwarded-for': '198.51.100.6' });
    ok(cross.status === 403 && cross.json.error === 'forbidden_origin', 'cross-origin: ' + cross.status);
    const badJson = await call('POST', '/api/demo-request', '{not json', { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.7' });
    ok(badJson.status === 400 && badJson.json.error === 'invalid_json', 'bad json: ' + badJson.status);
    return '400/400/415/413/403/400';
  });

  await step('Valid demo request is stored with a reference and no extra keys', async () => {
    const res = await call('POST', '/api/demo-request', leadBody({ admin: true, isAdmin: true }), { 'x-forwarded-for': '198.51.100.20', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) CaranthirTest/1.0' });
    ok(res.status === 201 && res.json.ok === true, 'status ' + res.status + ' ' + res.text.slice(0, 160));
    ok(/^lead_[a-z0-9_]+$/.test(res.json.id), 'id: ' + res.json.id);
    ok(/^CR-[A-Z2-9]{6}$/.test(res.json.reference), 'reference: ' + res.json.reference);
    leadId = res.json.id;
    leadRef = res.json.reference;
    return leadId + ' / ' + leadRef;
  });

  await step('Leads require the admin token and return the stored record', async () => {
    const none = await call('GET', '/api/leads');
    ok(none.status === 401 && none.json.error === 'unauthorized', 'no token: ' + none.status);
    const wrong = await call('GET', '/api/leads', null, auth('not-the-token'));
    ok(wrong.status === 401, 'wrong token: ' + wrong.status);
    const res = await call('GET', '/api/leads', null, auth());
    ok(res.status === 200 && res.json.ok === true && res.json.count === 1, 'leads: ' + res.status + ' ' + res.text.slice(0, 160));
    const lead = res.json.leads[0];
    ok(lead.id === leadId && lead.reference === leadRef && lead.status === 'new', 'lead basics');
    ok(lead.emailType === 'business', 'emailType: ' + lead.emailType);
    ok(Array.isArray(lead.robotTypes) && lead.robotTypes.join(',') === 'amr,asrs', 'robotTypes: ' + JSON.stringify(lead.robotTypes));
    ok(lead.website === 'https://acme-robotics.com', 'website: ' + lead.website);
    ok(lead.notify === 'skipped', 'notify: ' + lead.notify);
    ok(lead.admin === undefined && lead.isAdmin === undefined, 'unknown keys were stored');
    ok(/^[0-9a-f]{16}$/.test(lead.ipHash) && lead.ipHash.length === 16, 'ipHash format');
    ok(!('password' in lead) && !JSON.stringify(lead).includes('198.51.100.20'), 'raw IP must not be stored');
    return lead.emailType + ', notify=' + lead.notify + ', ipHash length ' + lead.ipHash.length;
  });

  await step('PATCH /api/leads updates status and note, rejects bad input', async () => {
    const bad = await call('PATCH', '/api/leads', { id: leadId, status: 'lost' }, auth());
    ok(bad.status === 400 && bad.json.fields && bad.json.fields.status, 'bad status: ' + bad.status);
    const missing = await call('PATCH', '/api/leads', { id: 'lead_does_not_exist', status: 'contacted' }, auth());
    ok(missing.status === 404, 'missing lead: ' + missing.status);
    const res = await call('PATCH', '/api/leads', { id: leadId, status: 'contacted', note: 'Called Alex, demo booked for Tuesday.' }, auth());
    ok(res.status === 200 && res.json.ok === true && res.json.lead.status === 'contacted', 'patch: ' + res.status + ' ' + res.text.slice(0, 160));
    ok(res.json.lead.note === 'Called Alex, demo booked for Tuesday.' && res.json.lead.updatedAt, 'note/updatedAt');
    ok(Array.isArray(res.json.lead.history) && res.json.lead.history.length === 1 && res.json.lead.history[0].status === 'contacted', 'history');
    const filtered = await call('GET', '/api/leads?status=contacted', null, auth());
    ok(filtered.status === 200 && filtered.json.count === 1, 'status filter: ' + filtered.text.slice(0, 120));
    const badToken = await call('PATCH', '/api/leads', { id: leadId, status: 'archived' });
    ok(badToken.status === 401, 'patch without token: ' + badToken.status);
    return 'contacted with note and history entry';
  });

  await step('Analytics batch is accepted; invalid events are rejected', async () => {
    const now = Date.now();
    const events = [
      { n: 'page_view', p: { path: '/', title: 'Caranthir' }, ts: now },
      { n: 'cta_click', p: { location: 'hero', text: 'Request a Demonstration' }, ts: now },
      { n: 'demo_request_click', p: { location: 'hero' }, ts: now },
      { n: 'section_view', p: { id: 'sec-how' }, ts: now },
      { n: 'interactive_demo_launch', p: { location: 'sec-demo' }, ts: now },
      { n: 'interactive_demo_tab', p: { tab: 'results' }, ts: now },
      { n: 'demo_request_open', p: {}, ts: now },
      { n: 'demo_request_submit', p: {}, ts: now },
      { n: 'demo_request_success', p: { reference: leadRef }, ts: now }
    ];
    const res = await call('POST', '/api/track', {
      sid: 'sess_test_0001',
      path: '/',
      attribution: { channel: 'organic', source: 'google', medium: 'organic', referrer: 'https://www.google.com/', campaign: 'q1-launch', landingPath: '/' },
      events
    }, { 'x-forwarded-for': '198.51.100.30' });
    ok(res.status === 202 && res.json.accepted === events.length, 'track: ' + res.status + ' ' + res.text.slice(0, 140));

    const invalid = await call('POST', '/api/track', { sid: 'sess_test_0001', path: '/', events: [{ n: 'Bad Name!', p: {}, ts: now }] }, { 'x-forwarded-for': '198.51.100.31' });
    ok(invalid.status === 400 && invalid.json.fields && invalid.json.fields.events, 'invalid event: ' + invalid.status);
    const old = await call('POST', '/api/track', { sid: 'sess_test_0001', path: '/', events: [{ n: 'page_view', p: {}, ts: now - 9 * 86400000 }] }, { 'x-forwarded-for': '198.51.100.32' });
    ok(old.status === 400, 'old event: ' + old.status);
    const cross = await call('POST', '/api/track', { sid: 'sess_test_0001', path: '/', events: [{ n: 'page_view', p: {}, ts: now }] }, { Origin: 'https://evil.example', 'x-forwarded-for': '198.51.100.33' });
    ok(cross.status === 403, 'cross-origin track: ' + cross.status);
    const crossCheck = await call('POST', '/api/track', { sid: 'sess_test_0002', path: '/', attribution: { channel: 'paid', source: 'linkedin', medium: 'cpc', campaign: 'q1-launch', referrer: 'https://www.linkedin.com/' }, events: [{ n: 'page_view', p: {}, ts: now }] }, { 'x-forwarded-for': '198.51.100.34' });
    ok(crossCheck.status === 202, 'second session: ' + crossCheck.status);
    return events.length + ' events stored';
  });

  await step('Analytics summary aggregates events, channels, funnel and leads', async () => {
    const none = await call('GET', '/api/analytics?days=7');
    ok(none.status === 401, 'no token: ' + none.status);
    const res = await call('GET', '/api/analytics?days=7', null, auth());
    ok(res.status === 200 && res.json.ok === true, 'analytics: ' + res.status + ' ' + res.text.slice(0, 200));
    const a = res.json;
    ok(a.range.days === 7 && a.daily.length === 7, 'range and daily rows');
    ok(a.totals.pageViews === 2 && a.totals.visitors === 2 && a.totals.leads === 1, 'totals: ' + JSON.stringify(a.totals));
    const organic = a.channels.find((c) => c.channel === 'organic');
    ok(organic && organic.pageViews === 1 && organic.leads === 1, 'organic channel: ' + JSON.stringify(a.channels));
    const paid = a.channels.find((c) => c.channel === 'paid');
    ok(paid && paid.pageViews === 1 && paid.leads === 0, 'paid channel: ' + JSON.stringify(a.channels));
    const campOrganic = a.campaigns.find((c) => c.campaign === 'q1-launch' && c.source === 'google' && c.medium === 'organic');
    const campPaid = a.campaigns.find((c) => c.campaign === 'q1-launch' && c.source === 'linkedin' && c.medium === 'cpc');
    ok(campOrganic && campOrganic.leads === 1 && campOrganic.pageViews === 1, 'organic campaign: ' + JSON.stringify(a.campaigns));
    ok(campPaid && campPaid.leads === 0 && campPaid.pageViews === 1, 'paid campaign: ' + JSON.stringify(a.campaigns));
    ok(a.referrers.some((r) => r.host === 'google.com') && a.referrers.some((r) => r.host === 'linkedin.com'), 'referrers: ' + JSON.stringify(a.referrers));
    ok(a.funnel.demoClicks === 1 && a.funnel.formOpens === 1 && a.funnel.submits === 1 && a.funnel.successes === 1 && a.funnel.launches === 1 && a.funnel.demoTabs === 1, 'funnel: ' + JSON.stringify(a.funnel));
    ok(a.demo.launches === 1 && a.demo.tabs.length === 1 && a.demo.tabs[0].tab === 'results', 'demo: ' + JSON.stringify(a.demo));
    ok(a.sections.some((s) => s.id === 'sec-how' && s.views === 1), 'sections: ' + JSON.stringify(a.sections));
    ok(a.cta.some((c) => c.location === 'hero' && c.count === 1), 'cta: ' + JSON.stringify(a.cta));
    ok(a.events.some((e) => e.name === 'page_view' && e.count === 2 && e.sessions === 2), 'events: ' + JSON.stringify(a.events));
    ok(a.truncated === false, 'truncated flag');
    return 'pageViews=' + a.totals.pageViews + ', leads=' + a.totals.leads + ', channels=' + a.channels.length;
  });

  await step('Lead rate limit returns 429 after 8 submissions from one IP per day', async () => {
    const codes = [];
    for (let i = 0; i < 9; i += 1) {
      const res = await call('POST', '/api/demo-request', leadBody({
        email: 'lead' + i + '@ratelimit-robotics.com',
        company: 'Rate Limit Robotics ' + i,
        elapsedMs: 3000,
        attribution: { channel: 'direct', landingPath: '/' }
      }), { 'x-forwarded-for': '203.0.113.9' });
      codes.push(res.status);
      if (i === 8) ok(res.json && res.json.error === 'rate_limited', 'last response: ' + res.text.slice(0, 100));
    }
    ok(codes.slice(0, 8).every((c) => c === 201) && codes[8] === 429, 'codes: ' + codes.join(','));
    return codes.join(',');
  });

  await step('Static server keeps security headers and hides private files', async () => {
    const home = await call('GET', '/');
    ok(home.status === 200, 'home: ' + home.status);
    const csp = home.headers.get('content-security-policy') || '';
    ok(csp.includes("default-src 'self'") && csp.includes("script-src 'self';") && csp.includes("frame-ancestors 'none'") && !csp.includes('cdnjs'), 'CSP: ' + csp.slice(0, 160));
    ok(home.headers.get('x-content-type-options') === 'nosniff' && home.headers.get('x-frame-options') === 'DENY', 'security headers');
    for (const hidden of ['/server.cjs', '/lib/store.js', '/api/_lib/store.js', '/package.json', '/vercel.json', '/.gitignore', '/tests/leads-e2e.cjs']) {
      const res = await call('GET', hidden);
      ok(res.status === 404, hidden + ' -> ' + res.status);
    }
    const unknownApi = await call('GET', '/api/does-not-exist');
    ok(unknownApi.status === 404 && unknownApi.json && unknownApi.json.ok === false, 'unknown api: ' + unknownApi.status);
    return 'CSP present, private files 404';
  });

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  cleanup();
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error('LEADS TEST ABORTED: ' + error.message);
  cleanup();
  process.exit(1);
});

function cleanup() {
  try { if (child && !child.killed) child.kill('SIGTERM'); } catch (error) { /* ignore */ }
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (error) { /* ignore */ }
}
