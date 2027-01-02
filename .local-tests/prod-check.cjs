'use strict';
/* Production verification against the live Vercel deployment. Read-only checks plus one internal verification lead. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const PROD = 'https://caranthir-handover-pack.vercel.app';
const ADMIN = fs.readFileSync('/tmp/caranthir-admin-token', 'utf8').trim();
const OUT = '/tmp/caranthir-pw/prod';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function ok(cond, label) { results.push({ ok: !!cond, label }); console.log((cond ? 'PASS  ' : 'FAIL  ') + label); }
function includes(hay, needle, label) { ok(String(hay).indexOf(needle) !== -1, label + (String(hay).indexOf(needle) !== -1 ? '' : ' -> missing "' + needle + '" in ' + String(hay).slice(0, 200))); }

async function api(method, url, body, token) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(PROD + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch (e) {}
  return { status: res.status, json };
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const bad = [];
  const external = [];
  const vaReqs = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400) bad.push(r.status() + ' ' + u);
    if (/_vercel\/insights|vercel-scripts|\/view$/.test(u)) vaReqs.push(r.request().method() + ' ' + u + ' -> ' + r.status());
  });
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== PROD && u.protocol !== 'data:') external.push(r.url()); });
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url() + ' ' + (r.failure() || {}).errorText));

  await page.goto(PROD + '/', { waitUntil: 'load' });
  await page.waitForTimeout(3500);

  const head = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const meta = (p) => { const el = document.querySelector('meta[property="' + p + '"], meta[name="' + p + '"]'); return el ? el.getAttribute('content') : ''; };
    const imgs = Array.from(document.images).map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 }));
    return {
      title: document.title,
      desc: meta('description'),
      canonical: (q('link[rel="canonical"]') || {}).href || '',
      ogImage: meta('og:image'),
      h1: (q('h1') || {}).textContent || '',
      lede: (q('.hero-lede, .hero-sub, .hero p') || {}).textContent || '',
      ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).length,
      ldTypes: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => { try { const j = JSON.parse(s.textContent); return ((j['@graph'] || [j]).map((n) => n['@type']).join('+')); } catch (e) { return 'parse-error'; } }).join(' | '),
      sections: document.querySelectorAll('main section[id^="sec-"], section[id^="sec-"]').length,
      imgSrcs: Array.from(new Set(Array.from(document.images).map((i) => i.getAttribute('src')))),
      fontOk: document.fonts.check('600 16px Inter'),
      va: typeof window.va,
      vaq: window.vaq ? window.vaq.length : null,
      hasVaScript: !!document.querySelector('script[src*="/_vercel/insights/script.js"]'),
      formFields: document.querySelectorAll('#demo-request-form [name]').length,
      sw: 'serviceWorker' in navigator,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  ok(/Caranthir/.test(head.title) && /commissioning/i.test(head.title) && head.title.length <= 75, 'title: ' + head.title);
  ok(head.desc.length > 80 && head.desc.length <= 185, 'description length ' + head.desc.length);
  ok(head.canonical === PROD + '/', 'canonical: ' + head.canonical);
  ok(head.ogImage === PROD + '/assets/img/og-cover.jpg', 'og:image: ' + head.ogImage);
  ok(head.h1.replace(/\s+/g, ' ').trim() === 'Robotics Deployment. Tested. Documented. Signed Off.', 'H1: ' + head.h1.replace(/\s+/g, ' ').trim());
  includes(head.ldTypes, 'Organization', 'JSON-LD types: ' + head.ldTypes);
  includes(head.ldTypes, 'FAQPage', 'JSON-LD FAQ');
  includes(head.ldTypes, 'SoftwareApplication', 'JSON-LD SoftwareApplication');
  ok(head.ld >= 1 && !/parse-error/.test(head.ldTypes), 'JSON-LD blocks: ' + head.ld);
  ok(head.sections >= 11, 'sections found: ' + head.sections);
  const imgStatus = [];
  for (const src of head.imgSrcs) {
    const res = await fetch(new URL(src, PROD + '/'));
    if (res.status !== 200) imgStatus.push(src + ' -> ' + res.status);
  }
  ok(head.imgSrcs.length >= 4 && imgStatus.length === 0, 'image files HTTP 200 (' + head.imgSrcs.length + ' checked)' + (imgStatus.length ? ': ' + imgStatus.join(', ') : ''));
  ok(head.fontOk, 'Inter webfont loaded');
  ok(head.va === 'function' || head.va === 'object', 'window.va present: ' + head.va);
  ok(head.hasVaScript, 'Vercel analytics script tag injected');
  ok(head.formFields >= 10, 'form controls: ' + head.formFields);
  ok(!head.overflowX, 'no horizontal overflow at 1440');

  // Hero CTA to form
  await page.locator('.hero-actions .btn-primary').click();
  await page.waitForTimeout(1300);
  const top = await page.evaluate(() => Math.round(document.getElementById('sec-contact').getBoundingClientRect().top));
  ok(top >= -8 && top <= 240, 'contact section top after hero CTA: ' + top);
  await page.waitForTimeout(2500);

  // Fill the real form (internal verification lead)
  await page.fill('#f-name', 'Caranthir Launch Verification');
  await page.fill('#f-email', 'verification@caranthir-check.com');
  await page.fill('#f-company', 'Caranthir internal verification');
  await page.fill('#f-jobtitle', 'Release check');
  await page.fill('#f-website', PROD);
  await page.selectOption('#f-deployments', '1-5');
  await page.locator('#demo-request-form label.chk').filter({ has: page.locator('input[name="robotTypes"][value="amr"]') }).click();
  await page.fill('#f-challenge', 'Automated production verification lead. Safe to archive or delete. No action needed.');
  await page.locator('#demo-request-form label.chk-consent').click();
  const postWait = page.waitForResponse((r) => r.url().endsWith('/api/demo-request') && r.request().method() === 'POST', { timeout: 20000 });
  await page.locator('#demo-submit').click();
  const postRes = await postWait;
  const postJson = await postRes.json().catch(() => ({}));
  ok(postRes.status() === 201 && postJson.ok === true && /^CR-[A-Z2-9]{6}$/.test(postJson.reference || ''), 'POST /api/demo-request -> ' + postRes.status() + ' ref ' + postJson.reference);
  await page.locator('#demo-form-success').waitFor({ state: 'visible', timeout: 20000 });
  const ui = await page.evaluate(() => ({
    ref: (document.querySelector('[data-success-ref]') || {}).textContent || '',
    formHidden: document.getElementById('demo-request-form').hidden,
    formDisplay: getComputedStyle(document.getElementById('demo-request-form')).display,
    stored: Object.keys(localStorage).filter((k) => /verification|Caranthir Launch/i.test(k + JSON.stringify(localStorage.getItem(k) || '').slice(0, 300)))
  }));
  ok(ui.ref === postJson.reference && /^CR-[A-Z2-9]{6}$/.test(ui.ref), 'success panel reference: ' + ui.ref);
  ok(ui.formHidden === true && ui.formDisplay === 'none', 'form hidden after success (display=' + ui.formDisplay + ')');
  ok(ui.stored.length === 0, 'no lead data in localStorage: ' + ui.stored.join(','));
  await page.screenshot({ path: path.join(OUT, 'prod-success.png'), fullPage: false });
  await page.waitForTimeout(2500);

  // Stored server-side and admin read
  const leads = await api('GET', '/api/leads', undefined, ADMIN);
  const lead = (leads.json.leads || []).find((l) => l.reference === postJson.reference);
  ok(leads.status === 200 && !!lead && lead.email === 'verification@caranthir-check.com' && lead.company === 'Caranthir internal verification', 'lead stored in production blob store: ' + (lead ? lead.id + ' status=' + lead.status + ' notify=' + lead.notify : 'NOT FOUND'));
  if (lead) {
    ok(lead.notify === 'skipped', 'email notify state: ' + lead.notify);
    ok(lead.attribution && lead.attribution.channel === 'direct' && lead.attribution.landingPath === '/', 'lead attribution: ' + JSON.stringify(lead.attribution));
  }
  const analytics = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
  ok(analytics.status === 200 && analytics.json.totals && analytics.json.totals.pageViews >= 1, 'analytics totals: ' + JSON.stringify(analytics.json.totals || analytics.json).slice(0, 200));
  ok(analytics.json.funnel && analytics.json.funnel.demoClicks >= 1 && analytics.json.funnel.submits >= 1 && analytics.json.funnel.successes >= 1, 'analytics funnel: ' + JSON.stringify(analytics.json.funnel));
  const evNames = (analytics.json.events || []).map((e) => e.name);
  for (const need of ['page_view', 'section_view', 'demo_request_click', 'demo_request_submit', 'demo_request_success']) {
    ok(evNames.includes(need), 'event recorded: ' + need + ' (all: ' + evNames.join(',') + ')');
  }
  ok(Array.isArray(analytics.json.cta) && analytics.json.cta.some((c) => c.location === 'hero'), 'CTA click rows: ' + JSON.stringify(analytics.json.cta || []).slice(0, 160));

  // Interactive demo + exports on production (bundled jsPDF under CSP)
  await page.locator('.demo-stage .empty-projects [data-action="load-demo"]').first().click();
  await page.waitForURL(/#\/p\/[^/]+\/checklist$/, { timeout: 15000 });
  await page.locator('.check-item').first().waitFor();
  for (const tab of ['results', 'issues', 'signoff', 'export']) {
    await page.locator('.tabs a[href$="/' + tab + '"]').click();
    await page.waitForTimeout(150);
  }
  const csvTarget = path.join(OUT, 'prod-checklist.csv');
  const [csvDownload] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-action="export-csv"]').click()]);
  await csvDownload.saveAs(csvTarget);
  const csvText = fs.readFileSync(csvTarget, 'utf8');
  ok(csvText.length > 2000 && csvText.includes('Northwind Furniture'), 'CSV export on production: ' + csvText.length + ' chars');
  const pdfTarget = path.join(OUT, 'prod-handover.pdf');
  const [pdfDownload] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), page.locator('#export-pdf-btn').click()]);
  await pdfDownload.saveAs(pdfTarget);
  const pdfBuf = fs.readFileSync(pdfTarget);
  ok(pdfBuf.slice(0, 5).toString() === '%PDF-' && pdfBuf.length > 20000, 'PDF export on production: ' + pdfBuf.length + ' bytes');
  await page.waitForTimeout(2500);

  const analytics2 = await api('GET', '/api/analytics?days=7', undefined, ADMIN);
  const tabs = ((analytics2.json.demo || {}).tabs || []).map((t) => t.tab);
  ok((analytics2.json.funnel || {}).launches >= 1 && ['checklist', 'results', 'issues', 'signoff', 'export'].every((t) => tabs.includes(t)), 'demo launches/tabs recorded: ' + JSON.stringify(analytics2.json.funnel && analytics2.json.funnel.launches) + ' tabs=' + tabs.join('/'));

  // Admin page on production
  const admin = await ctx.newPage();
  const adminErrors = [];
  admin.on('pageerror', (e) => adminErrors.push('pageerror: ' + e.message));
  admin.on('console', (m) => { if (m.type() === 'error') adminErrors.push('console: ' + m.text()); });
  await admin.goto(PROD + '/admin', { waitUntil: 'networkidle' });
  await admin.locator('#gate-view').waitFor();
  await admin.fill('#gate-token', ADMIN);
  await admin.locator('#gate-submit').click();
  await admin.locator('#app-view').waitFor({ state: 'visible', timeout: 15000 });
  await admin.locator('.lead-card').first().waitFor({ timeout: 15000 });
  const listText = await admin.locator('#leads-list').innerText();
  includes(listText, 'Caranthir Launch Verification', 'admin list shows the production lead');
  includes(listText, postJson.reference, 'admin list shows the reference');
  await admin.locator('#tab-analytics').click();
  await admin.locator('#analytics-content .kpis').waitFor({ timeout: 10000 });
  const aText = await admin.locator('#analytics-content').innerText();
  for (const label of ['Traffic by channel', 'Conversion funnel', 'Interactive demo tabs', 'Section engagement', 'Tracked events']) includes(aText, label, 'admin analytics on production');
  ok(adminErrors.length === 0, 'admin console errors: ' + adminErrors.join(' | '));
  await admin.screenshot({ path: path.join(OUT, 'prod-admin-analytics.png'), fullPage: false });

  // Archive the internal verification lead with a clear note
  if (lead) {
    const patched = await api('PATCH', '/api/leads', { id: lead.id, status: 'archived', note: 'Automated production verification lead (site launch check). Safe to delete.' }, ADMIN);
    ok(patched.status === 200 && patched.json.lead && patched.json.lead.status === 'archived', 'verification lead archived: ' + patched.status);
  }

  // Vercel Web Analytics and network hygiene
  ok(vaReqs.some((r) => /script\.js/.test(r) && / 200$/.test(r)), 'Vercel analytics script response: ' + vaReqs.filter((r) => /script\.js/.test(r)).join(' ; '));
  const vaText = await (await fetch(PROD + '/_vercel/insights/script.js')).text();
  ok(vaText.includes('/_vercel/insights') && /webdriver/.test(vaText), 'Vercel analytics script content served (' + vaText.length + ' bytes, endpoint /_vercel/insights)');
  if (vaReqs.some((r) => /\/view/.test(r) && / 200$/.test(r))) console.log('INFO  Vercel view beacon observed: ' + vaReqs.filter((r) => /\/view/.test(r)).join(' ; '));
  else console.log('INFO  No Vercel view beacon from this run: the Vercel script ignores headless browsers by design (navigator.webdriver / Headless check).');
  ok(bad.length === 0, 'HTTP >= 400 responses during flow: ' + bad.join(' | '));
  ok(external.length === 0, 'third-party requests: ' + Array.from(new Set(external)).join(' | '));
  ok(errors.length === 0, 'browser errors: ' + errors.join(' | '));
  await page.screenshot({ path: path.join(OUT, 'prod-workspace.png'), fullPage: false });

  // Mobile check
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message));
  mp.on('console', (m) => { if (m.type() === 'error') merr.push(m.text()); });
  await mp.goto(PROD + '/', { waitUntil: 'load' });
  await mp.waitForTimeout(2500);
  const mob = await mp.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    h1: (document.querySelector('h1') || {}).textContent || '',
    ctaH: Math.round((document.querySelector('.hero-actions .btn-primary') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
    burgerVisible: (() => { const b = document.getElementById('mkt-burger'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()
  }));
  ok(mob.overflow <= 1, 'mobile 390 horizontal overflow: ' + mob.overflow + 'px');
  ok(/Signed Off\./.test(mob.h1), 'mobile H1 present');
  ok(mob.ctaH >= 44, 'mobile primary CTA height: ' + mob.ctaH);
  ok(mob.burgerVisible, 'mobile menu button visible');
  await mp.screenshot({ path: path.join(OUT, 'prod-mobile.png'), fullPage: false });
  await mp.locator('#mkt-burger').click();
  await mp.waitForTimeout(300);
  const mobMenu = await mp.evaluate(() => { const n = document.getElementById('mkt-nav'); const r = n.getBoundingClientRect(); const links = Array.from(n.querySelectorAll('a')).filter((a) => { const b = a.getBoundingClientRect(); return b.width > 0 && b.height > 0; }).length; return { open: n.classList.contains('open') || getComputedStyle(n).display !== 'none', links }; });
  ok(mobMenu.links >= 5, 'mobile menu opens with links: ' + JSON.stringify(mobMenu));
  ok(merr.length === 0, 'mobile console errors: ' + merr.join(' | '));

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log('\nPROD SUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('PROD TEST ABORTED: ' + e.message); process.exit(1); });
