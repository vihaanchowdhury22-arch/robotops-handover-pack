/* Generates real product screenshots for the public site, page-check shots and the OG cover. */
const { chromium } = require('/workspace/chats/5151603f2540ee49a3cc4776/node_modules/playwright');
const fs = require('fs');
const path = require('path');
const ROOT = '/workspace/chats/5151603f2540ee49a3cc4776';
const BASE = 'http://127.0.0.1:3000/';
const OUT = path.join(ROOT, '.local-tests/out');
const SCREENS = path.join(ROOT, 'assets/img/screens');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SCREENS, { recursive: true });

const CLEAN = '#update-banner,#storage-banner,.toast-root,.toast{display:none !important}';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: CLEAN });

  // Load the sample project so every screen shows real records.
  await page.getByRole('button', { name: 'Load demo project' }).first().click();
  await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
  await page.locator('.check-item').first().waitFor();
  await page.waitForTimeout(500);

  const pid = await page.evaluate(() => location.hash.split('/')[2]);
  async function openTab(tab) {
    await page.locator('.tabs a[href$="/' + tab + '"]').click();
    await page.waitForFunction((t) => {
      const a = document.querySelector('.tabs a[href$="/' + t + '"]');
      return a && a.getAttribute('aria-current') === 'page';
    }, tab);
    await page.waitForTimeout(400);
  }
  async function shotTab(tab, file) {
    await openTab(tab);
    await page.addStyleTag({ content: '.topbar,.site-footer{display:none !important}' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  }

  await shotTab('checklist', path.join(SCREENS, 'checklist.jpg'));
  await shotTab('results', path.join(SCREENS, 'results.jpg'));
  await shotTab('diagnostics', path.join(SCREENS, 'diagnostics.jpg'));
  await shotTab('issues', path.join(SCREENS, 'issues.jpg'));
  await shotTab('signoff', path.join(SCREENS, 'signoff.jpg'));

  // Dashboard: show only the live demo stage so the capture is the product itself.
  await page.goto(BASE + '#/projects', { waitUntil: 'networkidle' });
  await page.waitForSelector('.dash-side', { state: 'attached' });
  await page.waitForTimeout(500);
  await page.addStyleTag({ content: CLEAN + '.topbar,.site-footer{display:none !important} .landing > section:not(#sec-demo){display:none !important} #sec-demo{background:#070d18 !important;padding:0 !important} #sec-demo .wrap{max-width:none !important;padding:0 !important} #sec-demo .sec-head,#sec-demo .demo-notes,#sec-demo .demo-foot,#sec-demo .demo-bar{display:none !important} #sec-demo .demo-stage{border:0 !important;border-radius:0 !important;box-shadow:none !important}' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SCREENS, 'dashboard.jpg'), type: 'jpeg', quality: 82 });
  await page.screenshot({ path: path.join(OUT, 'dashboard-1440.png') });
  await page.screenshot({ path: path.join(OUT, 'dashboard-full-1440.png'), fullPage: true });
  console.log('pid', pid, 'errors', JSON.stringify(errors));
  await ctx.close();

  // Public home at 1440: viewport shots per section.
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p2 = await ctx2.newPage();
  const errors2 = [];
  p2.on('pageerror', (e) => errors2.push('pageerror: ' + e.message));
  p2.on('console', (m) => { if (m.type() === 'error') errors2.push('console: ' + m.text()); });
  p2.on('requestfailed', (r) => errors2.push('reqfail: ' + r.url()));
  await p2.goto(BASE + '#/projects', { waitUntil: 'networkidle' });
  await p2.addStyleTag({ content: CLEAN + 'html{scroll-behavior:auto !important}' });
  await p2.waitForTimeout(500);
  await p2.screenshot({ path: path.join(OUT, 'home-top-1440.png') });
  for (const id of ['sec-problem', 'sec-how', 'sec-demo', 'sec-acceptance', 'sec-performance', 'sec-issues', 'sec-evidence', 'sec-audience', 'sec-name', 'sec-faq', 'sec-contact']) {
    await p2.evaluate((sid) => { const el = document.getElementById(sid); const y = el.getBoundingClientRect().top + window.scrollY - 68; window.scrollTo(0, y); }, id);
    await p2.waitForTimeout(700);
    await p2.screenshot({ path: path.join(OUT, 'home-' + id + '.png') });
  }
  await p2.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p2.waitForTimeout(600);
  await p2.screenshot({ path: path.join(OUT, 'home-footer.png') });
  const over = await p2.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, h: document.documentElement.scrollHeight }));
  console.log('home-1440', JSON.stringify(over), 'errors', JSON.stringify(errors2));
  await ctx2.close();

  // Responsive check.
  for (const w of [390, 820]) {
    const c = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.addStyleTag({ content: CLEAN + 'html{scroll-behavior:auto !important}' });
    await p.waitForTimeout(500);
    const info = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    await p.screenshot({ path: path.join(OUT, 'home-' + w + '.png') });
    for (const id of ['sec-demo', 'sec-acceptance', 'sec-contact', 'sec-name']) {
      await p.evaluate((sid) => { const el = document.getElementById(sid); const y = el.getBoundingClientRect().top + window.scrollY - 60; window.scrollTo(0, y); }, id);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(OUT, 'home-' + id + '-' + w + '.png') });
    }
    // Dashboard with the sample project loaded, phone width.
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.getByRole('button', { name: 'Load demo project' }).first().click();
    await p.waitForURL(/#\/p\/[^/]+\/checklist$/);
    await p.locator('.check-item').first().waitFor();
    await p.goto(BASE + '#/projects', { waitUntil: 'networkidle' });
    await p.waitForTimeout(500);
    const info2 = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    await p.evaluate(() => { const el = document.querySelector('#projects'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60); });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(OUT, 'dash-' + w + '.png') });
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(OUT, 'footer-' + w + '.png') });
    console.log('w' + w, 'home', JSON.stringify(info), 'dash', JSON.stringify(info2), 'errs', JSON.stringify(errs));
    await c.close();
  }
  await ctx.close();

  // Open Graph cover, 1200x630, composed from the real dashboard screenshot and brand text.
  const ogCtx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const og = await ogCtx.newPage();
  const shotB64 = fs.readFileSync(path.join(SCREENS, 'dashboard.jpg')).toString('base64');
  const logo = fs.readFileSync(path.join(ROOT, 'assets/favicon.svg'), 'utf8');
  const html = '<!doctype html><html><head><style>'
    + '@font-face{font-family:Inter;font-weight:100 900;src:url("file://' + ROOT + '/assets/fonts/inter-latin.woff2") format("woff2")}'
    + '*{box-sizing:border-box;margin:0;padding:0}body{width:1200px;height:630px;overflow:hidden;font-family:Inter,Arial,sans-serif;color:#fff;'
    + 'background:radial-gradient(90% 90% at 85% 0%,#172b4d 0%,#0b1628 48%,#070d18 100%);position:relative}'
    + '.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(247,248,250,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(247,248,250,.05) 1px,transparent 1px);background-size:52px 52px;'
    + '-webkit-mask-image:radial-gradient(70% 70% at 30% 30%,#000 10%,transparent 80%)}'
    + '.left{position:absolute;left:64px;top:58px;width:560px}'
    + '.brand{display:flex;align-items:center;gap:14px;margin-bottom:42px}'
    + '.brand span{font-size:27px;font-weight:800;letter-spacing:.08em}'
    + '.eyebrow{display:inline-block;padding:7px 14px;border-radius:999px;border:1px solid rgba(240,165,69,.35);background:rgba(240,165,69,.1);color:#f4b665;font-size:15px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;margin-bottom:24px}'
    + 'h1{font-size:66px;line-height:1.02;letter-spacing:-.038em;font-weight:800}'
    + 'h1 em{font-style:normal;color:#f0a545}'
    + 'p{margin-top:22px;font-size:24px;line-height:1.42;color:#b9c6d8;max-width:520px}'
    + '.shot{position:absolute;right:-40px;top:118px;width:720px;border-radius:18px;overflow:hidden;border:1px solid rgba(247,248,250,.16);box-shadow:0 40px 90px rgba(0,0,0,.6);transform:rotate(-1.5deg);background:#0a1220}'
    + '.bar{height:34px;background:#0c1626;border-bottom:1px solid rgba(247,248,250,.09);display:flex;align-items:center;gap:7px;padding:0 14px}'
    + '.bar i{width:9px;height:9px;border-radius:50%;background:#e87a6e}.bar i:nth-child(2){background:#f0a545}.bar i:nth-child(3){background:#45b98d}'
    + '.shot img{display:block;width:100%}'
    + '.tag{position:absolute;left:64px;bottom:44px;font-family:monospace;font-size:15px;letter-spacing:.12em;text-transform:uppercase;color:#8294ab}'
    + '</style></head><body><div class="grid"></div>'
    + '<div class="left"><div class="brand">' + logo + '<span>CARANTHIR</span></div>'
    + '<div class="eyebrow">Robotics commissioning and acceptance</div>'
    + '<h1>Robotics Deployment.<br><em>Tested. Documented.<br>Signed Off.</em></h1>'
    + '<p>Manage commissioning, acceptance testing, deployment performance and customer handover in one platform.</p></div>'
    + '<div class="shot"><div class="bar"><i></i><i></i><i></i></div><img src="data:image/jpeg;base64,' + shotB64 + '"></div>'
    + '<div class="tag">Commissioning · acceptance · handover evidence</div>'
    + '</body></html>';
  await og.setContent(html, { waitUntil: 'load' });
  await og.evaluate(() => document.fonts.ready);
  await og.waitForTimeout(400);
  await og.screenshot({ path: path.join(ROOT, 'assets/img/og-cover.jpg'), type: 'jpeg', quality: 88 });
  await og.screenshot({ path: path.join(OUT, 'og-cover.png') });
  console.log('og written', fs.statSync(path.join(ROOT, 'assets/img/og-cover.jpg')).size);
  await ogCtx.close();

  await browser.close();
})().catch((e) => { console.error('SHOTS FAILED', e); process.exit(1); });
