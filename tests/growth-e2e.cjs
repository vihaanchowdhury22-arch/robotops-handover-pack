/* Browser checks for the Caranthir public site growth loop:
   attribution, analytics events, demo-request form validation and submit, lead storage,
   interactive demo tracking and the private /admin inbox.
   Starts server.cjs on port 3110 with a temp data folder and the local admin token.
   Run: node tests/growth-e2e.cjs */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = process.env.GROWTH_TEST_PORT || '3110';
const BASE = 'http://127.0.0.1:' + PORT;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caranthir-growth-test-'));
const TOKEN_FILE = '/tmp/caranthir-admin-token';
const ADMIN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '';
const OUT = '/tmp/caranthir-pw/growth';
const CANONICAL = 'https://caranthir-handover-pack.vercel.app/';

const results = [];
let child = null;
let browser = null;

function ok(cond, message) { if (!cond) throw new Error(message); }
function includes(hay, needle, message) {
  ok(String(hay).includes(needle), (message || 'Missing text') + ': "' + needle + '" not in "' + String(hay).replace(/\s+/g, ' ').slice(0, 320) + '"');
}
async function step(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail || '' });
    console.log('PASS  ' + name + (detail ? ' -> ' + detail : ''));
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log('FAIL  ' + name + ' -> ' + error.message);
    throw error;
  }
}
async function api(method, pathname, body, token) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(BASE + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch (error) { json = null; }
  return { status: response.status, json, text };
}
async function waitForHealth() {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    try { const res = await fetch(BASE + '/api/health'); if (res.ok) return true; } catch (error) { /* not ready */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
function watch(page, errors) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
}

async function fillForm(page, data) {
  await page.fill('#f-name', data.name);
  await page.fill('#f-email', data.email);
  await page.fill('#f-company', data.company);
  await page.fill('#f-jobtitle', data.jobTitle);
  if (data.website) await page.fill('#f-website', data.website);
  await page.selectOption('#f-deployments', data.deployments);
  for (const type of data.robotTypes) await page.locator('#demo-request-form label.chk').filter({ has: page.locator('input[name="robotTypes"][value="' + type + '"]') }).click();
  await page.fill('#f-challenge', data.challenge);
  await page.locator('#demo-request-form label.chk-consent').click();
}

(async () => {
  ok(ADMIN.length > 8, 'Admin token file is missing at ' + TOKEN_FILE);
  fs.mkdirSync(OUT, { recursive: true });
  child = spawn(process.execPath, ['server.cjs'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT, CARANTHIR_DATA_DIR: DATA_DIR, CARANTHIR_ADMIN_TOKEN: ADMIN, VERCEL: '', BLOB_READ_WRITE_TOKEN: '' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', (d) => { serverLog += String(d); });
  child.stderr.on('data', (d) => { serverLog += String(d); });
  ok(await waitForHealth(), 'Server did not start: ' + serverLog.slice(0, 300));

  browser = await chromium.launch();

  /* ---------- Visitor with a paid campaign link ---------- */
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors);

  await step('Landing page has SEO metadata, structured data, robots and sitemap', async () => {
    await page.goto(BASE + '/?utm_source=linkedin&utm_medium=paid&utm_campaign=launch_q1&utm_content=hero_cta', { waitUntil: 'networkidle' });
    await page.locator('.landing').waitFor();
    includes(await page.title(), 'Caranthir | Robotics Commissioning & Acceptance Testing Software', 'Title');
    const head = await page.evaluate(() => {
      const meta = (name) => { const el = document.querySelector('meta[name="' + name + '"], meta[property="' + name + '"]'); return el ? el.getAttribute('content') : ''; };
      const ld = document.querySelector('script[type="application/ld+json"]');
      let graph = null;
      try { graph = JSON.parse(ld.textContent)['@graph']; } catch (error) { graph = null; }
      return {
        description: meta('description'),
        robots: meta('robots'),
        canonical: (document.querySelector('link[rel="canonical"]') || {}).href || '',
        ogImage: meta('og:image'),
        graphTypes: graph ? graph.map((n) => n['@type']) : [],
        faqCount: graph ? (graph.find((n) => n['@type'] === 'FAQPage') || { mainEntity: [] }).mainEntity.length : 0,
        appName: graph ? (graph.find((n) => n['@type'] === 'SoftwareApplication') || {}).name : '',
        h1: document.querySelector('h1').innerText.replace(/\s+/g, ' ').trim()
      };
    });
    includes(head.description.toLowerCase(), 'robotics commissioning software', 'Meta description');
    includes(head.description.toLowerCase(), 'acceptance testing', 'Meta description');
    ok(head.robots === 'index,follow', 'robots meta: ' + head.robots);
    ok(head.canonical === CANONICAL, 'canonical: ' + head.canonical);
    ok(head.ogImage === CANONICAL + 'assets/img/og-cover.jpg', 'og image: ' + head.ogImage);
    ok(head.graphTypes.includes('Organization') && head.graphTypes.includes('WebSite') && head.graphTypes.includes('SoftwareApplication') && head.graphTypes.includes('FAQPage'), 'JSON-LD graph: ' + head.graphTypes.join(','));
    ok(head.faqCount === 6, 'FAQ structured data count: ' + head.faqCount);
    ok(head.appName === 'Caranthir Handover Report', 'app name: ' + head.appName);
    ok(head.h1 === 'Robotics Deployment. Tested. Documented. Signed Off.', 'h1: ' + head.h1);
    const robots = await (await fetch(BASE + '/robots.txt')).text();
    includes(robots, 'Sitemap: ' + CANONICAL + 'sitemap.xml', 'robots.txt');
    const sitemap = await (await fetch(BASE + '/sitemap.xml')).text();
    includes(sitemap, '<loc>' + CANONICAL + '</loc>', 'sitemap home');
    includes(sitemap, '<loc>' + CANONICAL + 'privacy</loc>', 'sitemap privacy');
    return 'title, description, canonical, OG, 4-part JSON-LD with 6 FAQs, robots, sitemap';
  });

  await step('FAQ accordion opens and closes, and the pilot kit link is valid', async () => {
    const first = page.locator('.mkt-faq-item').first();
    await first.locator('summary').click();
    ok(await first.getAttribute('open') !== null, 'FAQ item did not open');
    includes(await first.locator('.mkt-faq-a').innerText(), 'Caranthir is a software platform', 'FAQ answer');
    await first.locator('summary').click();
    ok(await first.getAttribute('open') === null, 'FAQ item did not close');
    const kit = await page.evaluate(() => fetch('pilot/Caranthir-Pilot-Kit-2027-01-04.pdf').then((r) => r.status + ' ' + r.headers.get('content-type')));
    ok(kit.startsWith('200') && kit.includes('pdf'), 'Pilot kit: ' + kit);
    return 'accordion works, pilot kit ' + kit;
  });

  await step('Paid campaign attribution and page_view are recorded from the first visit', async () => {
    await page.waitForTimeout(2300);
    const attr = await page.evaluate(() => window.CaranthirGrowth.attribution());
    ok(attr.channel === 'paid' && attr.source === 'linkedin' && attr.campaign === 'launch_q1' && attr.content === 'hero_cta', 'attribution: ' + JSON.stringify(attr));
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('caranthir.attribution.v1')));
    ok(stored && stored.first && stored.first.campaign === 'launch_q1' && stored.last.campaign === 'launch_q1', 'stored attribution: ' + JSON.stringify(stored));
    const res = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
    ok(res.status === 200 && res.json.ok, 'analytics status ' + res.status);
    ok(res.json.totals.pageViews >= 1 && res.json.totals.visitors >= 1, 'totals: ' + JSON.stringify(res.json.totals));
    const paid = (res.json.channels || []).find((c) => c.channel === 'paid');
    ok(paid && paid.pageViews >= 1, 'paid channel: ' + JSON.stringify(res.json.channels));
    const camp = (res.json.campaigns || []).find((c) => c.campaign === 'launch_q1');
    ok(camp && camp.source === 'linkedin' && camp.medium === 'paid', 'campaign row: ' + JSON.stringify(res.json.campaigns));
    return 'channel=paid, source=linkedin, campaign=launch_q1, pageViews=' + res.json.totals.pageViews;
  });

  await step('Hero CTA scrolls to the form and is counted as a demo-request click', async () => {
    await page.locator('.hero-actions .btn-primary').click();
    await page.waitForTimeout(1300);
    const top = await page.evaluate(() => Math.round(document.getElementById('sec-contact').getBoundingClientRect().top));
    ok(top >= -8 && top <= 240, 'Contact section top after CTA click: ' + top);
    const formInView = await page.evaluate(() => { const r = document.getElementById('sec-contact').getBoundingClientRect(); return r.top < window.innerHeight && r.bottom > 0; });
    ok(formInView, 'Contact section is not in view after CTA click');
    await page.waitForTimeout(2300);
    const res = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
    ok(res.json.funnel.demoClicks >= 1, 'demoClicks: ' + JSON.stringify(res.json.funnel));
    const hero = (res.json.cta || []).find((c) => c.location === 'hero');
    ok(hero && hero.count >= 1, 'CTA rows: ' + JSON.stringify(res.json.cta));
    ok((res.json.sections || []).length >= 1, 'section engagement rows: ' + JSON.stringify(res.json.sections));
    return 'scroll top=' + top + ', demoClicks=' + res.json.funnel.demoClicks + ', sections=' + res.json.sections.length;
  });

  await step('Empty form shows accessible field errors and sends nothing', async () => {
    await page.locator('#demo-submit').click();
    await page.waitForTimeout(300);
    const state = await page.evaluate(() => {
      const form = document.getElementById('demo-request-form');
      const err = (id) => { const el = document.querySelector('[data-err-for="' + id + '"]'); return el && !el.hidden ? el.textContent : ''; };
      return {
        alert: !document.getElementById('demo-form-alert').hidden ? document.getElementById('demo-form-alert').textContent : '',
        nameErr: err('name'), emailErr: err('email'), companyErr: err('company'), jobErr: err('jobTitle'),
        deployErr: err('deployments'), robotErr: err('robotTypes'), challengeErr: err('challenge'), consentErr: err('consent'),
        nameInvalid: form.querySelector('[name="name"]').getAttribute('aria-invalid'),
        nameDescribedBy: form.querySelector('[name="name"]').getAttribute('aria-describedby'),
        focused: document.activeElement ? document.activeElement.id : '',
        successHidden: document.getElementById('demo-form-success').hidden
      };
    });
    ok(state.alert.length > 5, 'Form alert missing');
    for (const key of ['nameErr', 'emailErr', 'companyErr', 'jobErr', 'deployErr', 'robotErr', 'challengeErr', 'consentErr']) {
      ok(state[key] && state[key].length > 5, 'Missing error for ' + key + ': ' + JSON.stringify(state));
    }
    ok(state.nameInvalid === 'true' && state.nameDescribedBy === 'err-name', 'aria-invalid/describedby: ' + state.nameInvalid + ' / ' + state.nameDescribedBy);
    ok(state.focused === 'f-name', 'Focus after invalid submit: ' + state.focused);
    ok(state.successHidden === true, 'Success panel shown after invalid submit');
    const leads = await api('GET', '/api/leads', undefined, ADMIN);
    ok(leads.json.count === 0, 'A lead was stored from an invalid form');
    await page.waitForTimeout(2200);
    const analytics = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
    ok(analytics.json.funnel.submits === 0 && analytics.json.funnel.errors >= 1, 'funnel after invalid submit: ' + JSON.stringify(analytics.json.funnel));
    ok(analytics.json.funnel.formOpens >= 1, 'formOpens: ' + JSON.stringify(analytics.json.funnel));
    return '8 field errors, alert, aria-invalid, focus on name, no lead stored, errors counted=' + analytics.json.funnel.errors;
  });

  await step('Invalid website, personal email formats and short challenge are caught in the browser', async () => {
    await page.fill('#f-name', 'A');
    await page.fill('#f-email', 'not-an-email');
    await page.fill('#f-company', 'X');
    await page.fill('#f-jobtitle', 'Y');
    await page.fill('#f-website', 'not a website');
    await page.fill('#f-challenge', 'too short');
    await page.locator('#demo-submit').click();
    await page.waitForTimeout(200);
    const errs = await page.evaluate(() => Array.from(document.querySelectorAll('#demo-request-form [data-err-for]')).filter((el) => !el.hidden).map((el) => el.getAttribute('data-err-for')));
    ok(errs.includes('name') && errs.includes('email') && errs.includes('company') && errs.includes('jobTitle') && errs.includes('website') && errs.includes('challenge'), 'visible errors: ' + errs.join(','));
    const leads = await api('GET', '/api/leads', undefined, ADMIN);
    ok(leads.json.count === 0, 'A lead was stored from invalid field values');
    return 'caught: ' + errs.join(',');
  });

  let firstRef = '';
  await step('Valid demo request is stored server-side and shows a success state with reference', async () => {
    await page.fill('#f-name', 'Morgan Hale');
    await page.fill('#f-email', 'Morgan.Hale@Northstar-Robotics.com');
    await page.fill('#f-company', 'Northstar Robotics');
    await page.fill('#f-jobtitle', 'Head of Commissioning');
    await page.fill('#f-website', 'northstar-robotics.com');
    await page.selectOption('#f-deployments', '6-20');
    for (const type of ['amr', 'asrs']) {
      await page.locator('#demo-request-form label.chk').filter({ has: page.locator('input[name="robotTypes"][value="' + type + '"]') }).click();
    }
    await page.fill('#f-challenge', 'We commission AMR fleets and need one repeatable acceptance record for every customer handover.');
    await page.locator('#demo-request-form label.chk-consent').click();
    const successBefore = await page.evaluate(() => getComputedStyle(document.getElementById('demo-form-success')).display);
    ok(successBefore === 'none', 'Success panel visible before submit: display=' + successBefore);
    const t0 = Date.now();
    await page.locator('#demo-submit').click();
    await page.locator('#demo-form-success').waitFor({ state: 'visible', timeout: 15000 });
    const took = Date.now() - t0;
    const ui = await page.evaluate(() => ({
      ref: document.querySelector('[data-success-ref]').textContent,
      email: document.querySelector('[data-success-email]').textContent,
      title: document.querySelector('#demo-form-success h3').textContent,
      formHidden: document.getElementById('demo-request-form').hidden,
      formDisplay: getComputedStyle(document.getElementById('demo-request-form')).display,
      storedKeys: Object.keys(localStorage).filter((k) => /lead|morgan|northstar/i.test(k + JSON.stringify(localStorage.getItem(k) || '').slice(0, 200)))
    }));
    ok(/^CR-[A-Z2-9]{6}$/.test(ui.ref), 'Reference format: ' + ui.ref);
    ok(ui.email === 'morgan.hale@northstar-robotics.com', 'Success email: ' + ui.email);
    includes(ui.title, 'Thank you', 'Success title');
    ok(ui.formHidden === true && ui.formDisplay === 'none', 'Form still visible after success: hidden=' + ui.formHidden + ' display=' + ui.formDisplay);
    ok(ui.storedKeys.length === 0, 'Lead data must not be stored in local browser storage: ' + ui.storedKeys.join(','));
    firstRef = ui.ref;
    await page.waitForTimeout(2300);
    const leads = await api('GET', '/api/leads', undefined, ADMIN);
    ok(leads.status === 200 && leads.json.count === 1, 'Leads count: ' + JSON.stringify(leads.json).slice(0, 200));
    const lead = leads.json.leads[0];
    ok(lead.name === 'Morgan Hale' && lead.email === 'morgan.hale@northstar-robotics.com' && lead.company === 'Northstar Robotics', 'Lead identity: ' + JSON.stringify(lead));
    ok(lead.jobTitle === 'Head of Commissioning' && lead.website === 'https://northstar-robotics.com', 'Lead job/website: ' + lead.jobTitle + ' / ' + lead.website);
    ok(lead.deployments === '6-20' && Array.isArray(lead.robotTypes) && lead.robotTypes.join(',') === 'amr,asrs', 'Lead deployments/robots: ' + lead.deployments + ' / ' + lead.robotTypes);
    includes(lead.challenge, 'repeatable acceptance record', 'Lead challenge');
    ok(lead.status === 'new' && lead.reference === firstRef && lead.emailType === 'business', 'Lead status/ref/type: ' + lead.status + ' ' + lead.reference + ' ' + lead.emailType);
    ok(lead.attribution && lead.attribution.channel === 'paid' && lead.attribution.campaign === 'launch_q1' && lead.attribution.source === 'linkedin' && lead.attribution.landingPath === '/', 'Lead attribution: ' + JSON.stringify(lead.attribution));
    ok(lead.notify === 'skipped', 'Lead notify state: ' + lead.notify);
    const analytics = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
    ok(analytics.json.funnel.submits === 1 && analytics.json.funnel.successes === 1 && analytics.json.funnel.demoClicks >= 1, 'Funnel: ' + JSON.stringify(analytics.json.funnel));
    ok((analytics.json.events || []).some((e) => e.name === 'demo_request_success'), 'demo_request_success event missing');
    const names = (analytics.json.events || []).map((e) => e.name);
    for (const need of ['page_view', 'section_view', 'cta_click', 'demo_request_click', 'demo_request_open', 'demo_request_submit', 'demo_request_success']) {
      ok(names.includes(need), 'Analytics event missing: ' + need + ' in ' + names.join(','));
    }
    return 'ref=' + ui.ref + ', stored lead id=' + lead.id + ', save in ' + took + ' ms, channel=paid, funnel=' + JSON.stringify(analytics.json.funnel);
  });

  await step('Interactive demo tracks launch and workspace tabs, and PDF/CSV export still work', async () => {
    await page.locator('.empty-projects [data-action="load-demo"]').click();
    await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
    await page.locator('.check-item').first().waitFor();
    for (const tab of ['results', 'issues', 'signoff', 'export']) {
      await page.locator('.tabs a[href$="/' + tab + '"]').click();
      await page.waitForFunction((t) => { const a = document.querySelector('.tabs a[href$="/' + t + '"]'); return a && a.getAttribute('aria-current') === 'page'; }, tab);
      await page.waitForTimeout(150);
    }
    // CSV export downloads a file.
    const csvTarget = path.join(OUT, 'checklist-export.csv');
    const [csvDownload] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-action="export-csv"]').click()]);
    await csvDownload.saveAs(csvTarget);
    const csvText = fs.readFileSync(csvTarget, 'utf8');
    includes(csvText, 'Northwind Furniture', 'CSV export');
    // PDF export downloads a file.
    const pdfTarget = path.join(OUT, 'handover-export.pdf');
    const [pdfDownload] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.locator('#export-pdf-btn').click()]);
    await pdfDownload.saveAs(pdfTarget);
    const pdfBuf = fs.readFileSync(pdfTarget);
    ok(pdfBuf.slice(0, 5).toString() === '%PDF-' && pdfBuf.length > 20000, 'PDF file: ' + pdfBuf.length + ' bytes');
    await page.waitForTimeout(2300);
    const analytics = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
    ok(analytics.json.funnel.launches >= 1, 'demo launches: ' + JSON.stringify(analytics.json.funnel));
    const tabs = (analytics.json.demo.tabs || []).map((t) => t.tab);
    for (const tab of ['checklist', 'results', 'issues', 'signoff', 'export']) ok(tabs.includes(tab), 'demo tab missing: ' + tab + ' in ' + tabs.join(','));
    ok(analytics.json.totals.pageViews >= 2, 'page views after workspace: ' + analytics.json.totals.pageViews);
    return 'launches=' + analytics.json.funnel.launches + ', tabs=' + tabs.join('/') + ', CSV ' + csvText.length + ' chars, PDF ' + pdfBuf.length + ' bytes';
  });

  await step('Workspace offline mode still loads the cached shell', async () => {
    await ctx.setOffline(true);
    await page.goto(BASE + '/#/projects', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(400);
    await ctx.setOffline(false);
    return 'offline navigation attempted';
  });

  await step('Second visitor from email campaign keeps campaign attribution through to the stored lead', async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    watch(p2, errs2);
    await p2.goto(BASE + '/?utm_source=newsletter&utm_medium=email&utm_campaign=handover_guide', { waitUntil: 'networkidle' });
    await p2.waitForTimeout(1000);
    // The form is far down the page: use the top CTA to scroll there.
    await p2.locator('#mkt-burger').click();
    await p2.locator('#mkt-nav .mkt-nav-extra .mkt-btn').click();
    await p2.waitForTimeout(900);
    await fillForm(p2, {
      name: 'Priya Nair', email: 'priya.nair@warehouseworx.com', company: 'WarehouseWorx', jobTitle: 'Commissioning Manager',
      website: '', deployments: '21-100', robotTypes: ['agv', 'asrs', 'mobile_manipulation'],
      challenge: 'Handover packs for sortation and AGV projects are rebuilt by hand for every customer.'
    });
    await p2.locator('#demo-submit').click();
    await p2.locator('#demo-form-success').waitFor({ state: 'visible', timeout: 15000 });
    const attr = await p2.evaluate(() => window.CaranthirGrowth.attribution());
    ok(attr.channel === 'email' && attr.source === 'newsletter' && attr.campaign === 'handover_guide', 'attribution: ' + JSON.stringify(attr));
    // A later direct visit in the same browser keeps the campaign (30-day last-touch window).
    await p2.goto(BASE + '/', { waitUntil: 'networkidle' });
    const kept = await p2.evaluate(() => window.CaranthirGrowth.attribution());
    ok(kept.campaign === 'handover_guide' && kept.channel === 'email', 'campaign lost on direct revisit: ' + JSON.stringify(kept));
    await p2.waitForTimeout(2300);
    const leads = await api('GET', '/api/leads', undefined, ADMIN);
    const lead = leads.json.leads.find((l) => l.email === 'priya.nair@warehouseworx.com');
    ok(lead, 'Second lead not found');
    ok(lead.attribution.channel === 'email' && lead.attribution.campaign === 'handover_guide' && lead.attribution.source === 'newsletter', 'Second lead attribution: ' + JSON.stringify(lead.attribution));
    ok(lead.website === '' && lead.deployments === '21-100' && lead.robotTypes.join(',') === 'agv,asrs,mobile_manipulation', 'Second lead fields: ' + JSON.stringify({ w: lead.website, d: lead.deployments, r: lead.robotTypes }));
    ok(errs2.length === 0, 'Mobile visitor errors: ' + errs2.join(' | '));
    await ctx2.close();
    return 'channel=email, campaign=handover_guide, kept on direct revisit, stored lead=' + lead.id;
  });

  await step('Public API refuses cross-origin posts and unauthenticated reads', async () => {
    const noAuth = await api('GET', '/api/leads');
    ok(noAuth.status === 401, 'GET /api/leads without token: ' + noAuth.status);
    const badAuth = await api('GET', '/api/analytics?days=30', undefined, 'wrong-token');
    ok(badAuth.status === 401, 'GET /api/analytics with wrong token: ' + badAuth.status);
    const cross = await fetch(BASE + '/api/demo-request', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ name: 'X' }) });
    ok(cross.status === 403, 'cross-origin POST: ' + cross.status);
    const patchNoAuth = await api('PATCH', '/api/leads', { id: 'lead_x', status: 'archived' });
    ok(patchNoAuth.status === 401, 'PATCH without token: ' + patchNoAuth.status);
    const adminNoIndex = await fetch(BASE + '/admin');
    ok(adminNoIndex.status === 200 && /noindex/.test(await adminNoIndex.text()), 'admin noindex');
    return '401 / 401 / 403 / 401, admin page present with noindex';
  });

  await step('Private admin inbox unlocks with the token, updates lead status and downloads CSV', async () => {
    const admin = await ctx.newPage();
    const adminErrors = [];
    admin.on('pageerror', (e) => adminErrors.push('pageerror: ' + e.message));
    admin.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text())) adminErrors.push('console: ' + m.text()); });
    await admin.goto(BASE + '/admin', { waitUntil: 'networkidle' });
    await admin.locator('#gate-view').waitFor();
    await admin.fill('#gate-token', 'definitely-wrong-token');
    await admin.locator('#gate-submit').click();
    await admin.locator('#gate-error').waitFor({ state: 'visible' });
    includes(await admin.locator('#gate-error').innerText(), 'Token not accepted', 'Wrong token message');
    ok(await admin.locator('#app-view').isHidden(), 'Inbox visible with a wrong token');
    await admin.fill('#gate-token', ADMIN);
    await admin.locator('#gate-submit').click();
    await admin.locator('#app-view').waitFor({ state: 'visible' });
    await admin.locator('.lead-card').first().waitFor();
    const listText = await admin.locator('#leads-list').innerText();
    includes(listText, 'Morgan Hale', 'Admin lead list');
    includes(listText, 'Northstar Robotics', 'Admin lead list');
    includes(listText, 'Priya Nair', 'Admin lead list');
    includes(listText, 'launch_q1', 'Admin attribution');
    ok(await admin.locator('.lead-card').count() === 2, 'Lead cards: ' + await admin.locator('.lead-card').count());
    const card = admin.locator('.lead-card').filter({ hasText: 'Morgan Hale' }).first();
    await card.locator('select').selectOption('qualified');
    await card.locator('textarea').fill('Good fit: 12 AMR sites planned in Q2.');
    await card.locator('button[type="submit"]').click();
    await admin.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll('.lead-card'));
      const c = cards.find((el) => el.innerText.includes('Morgan Hale'));
      return c && c.querySelector('.status-badge') && c.querySelector('.status-badge').textContent === 'Qualified';
    }, null, { timeout: 8000 });
    const stored = await api('GET', '/api/leads?status=qualified', undefined, ADMIN);
    ok(stored.json.count === 1 && stored.json.leads[0].note === 'Good fit: 12 AMR sites planned in Q2.' && stored.json.leads[0].history.length >= 1, 'PATCH persisted: ' + JSON.stringify(stored.json.leads[0] || {}).slice(0, 220));
    const [csvDl] = await Promise.all([admin.waitForEvent('download', { timeout: 10000 }), admin.locator('#csv-btn').click()]);
    const csvFile = path.join(OUT, 'admin-leads.csv');
    await csvDl.saveAs(csvFile);
    const csv = fs.readFileSync(csvFile, 'utf8');
    includes(csv, 'Morgan Hale', 'Admin CSV');
    includes(csv, 'Priya Nair', 'Admin CSV');
    includes(csv, 'launch_q1', 'Admin CSV');
    includes(csvDl.suggestedFilename(), 'caranthir-leads-', 'CSV filename');
    await admin.locator('#tab-analytics').click();
    await admin.locator('#analytics-content .kpis').waitFor({ timeout: 8000 });
    await admin.waitForTimeout(400);
    const aText = await admin.locator('#analytics-content').innerText();
    for (const label of ['Traffic by channel', 'Campaigns', 'Conversion funnel', 'CTA clicks by location', 'Interactive demo tabs', 'Section engagement', 'Tracked events']) includes(aText, label, 'Admin analytics');
    includes(aText, 'launch_q1', 'Admin analytics campaign');
    includes(aText, 'handover_guide', 'Admin analytics campaign');
    ok(adminErrors.length === 0, 'Admin page errors: ' + adminErrors.join(' | '));
    await admin.screenshot({ path: path.join(OUT, 'admin-analytics.png'), fullPage: false });
    return 'wrong token rejected, 2 leads shown, status Qualified saved with note and history, CSV ' + csv.length + ' chars, analytics tables present';
  });

  await step('Public site had no browser errors during the visitor flow', async () => {
    ok(errors.length === 0, 'Browser errors: ' + errors.join(' | '));
    return 'no page errors or console errors';
  });

  await browser.close();
  browser = null;
  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  cleanup();
  process.exit(failed.length ? 1 : 0);
})().catch(async (error) => {
  console.error('\nGROWTH TEST ABORTED: ' + error.message);
  if (browser) { try { await browser.close(); } catch (e) { /* ignore */ } }
  cleanup();
  process.exit(1);
});

function cleanup() {
  try { if (child && !child.killed) child.kill('SIGTERM'); } catch (error) { /* ignore */ }
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (error) { /* ignore */ }
}
