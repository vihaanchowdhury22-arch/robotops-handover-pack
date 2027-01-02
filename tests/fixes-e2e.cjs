/* Browser checks for the Caranthir fixes: name, tab numbers, PDF signature box,
   PDF/backup filenames, backup restore and old saved signed records.
   Run against a local server: BASE_URL=http://127.0.0.1:8000/ node tests/fixes-e2e.cjs */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const pdfParse = require('pdf-parse');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8000/';
const ROOT = path.join(__dirname, '..');
const OUT = process.env.FIXES_OUT || '/tmp/caranthir-pw/fixes';
const KEY = 'robotops.handover.v1';
const results = [];
let browser;

function ok(cond, message) { if (!cond) throw new Error(message); }
function includes(hay, needle, message) {
  ok(String(hay).includes(needle), message + ': missing "' + needle + '" in "' + String(hay).replace(/\s+/g, ' ').slice(0, 300) + '"');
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
async function downloadClick(page, locator, target) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), locator.click()]);
  await download.saveAs(target);
  return download.suggestedFilename();
}
async function openTab(page, tab) {
  await page.locator('.tabs a[href$="/' + tab + '"]').click();
  await page.waitForFunction((t) => {
    const a = document.querySelector('.tabs a[href$="/' + t + '"]');
    return a && a.getAttribute('aria-current') === 'page';
  }, tab);
  await page.waitForTimeout(120);
}
function coreCheckIds() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8'), ctx);
  return ctx.window.Caranthir.CHECKLIST.flatMap((g) => g.items.map((i) => i.id));
}
function oldSignedRecord() {
  const checklist = {};
  coreCheckIds().forEach((id) => {
    checklist[id] = { result: 'pass', notes: '', photo: null, updatedAt: '2025-01-15T10:00:00.000Z' };
  });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  return {
    schema: 1,
    templates: [],
    projects: [{
      id: 'prj_legacy_001',
      createdAt: '2025-01-15T10:00:00.000Z',
      updatedAt: '2025-01-15T11:00:00.000Z',
      savedAt: '2025-01-15T11:00:00.000Z',
      customer: 'Old Record Customer',
      site: 'Legacy Bay',
      robotModel: 'OldBot 1',
      serial: 'OLD-0001',
      date: '2025-01-15',
      engineer: 'Former Engineer',
      checklist: checklist,
      issues: [],
      settings: {},
      signoff: {
        customerName: 'Old Record Customer',
        typedName: 'Old Signer',
        signature: png,
        date: '2025-01-15',
        signedAt: '2025-01-15T11:00:00.000Z',
        acceptedIssueIds: [],
        note: 'Signed before this update.'
      }
    }]
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();

  /* ---------- Desktop demo flow: names, tabs, PDF, backup, restore ---------- */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  let demoBackupFile = '';
  await step('Visible name is Caranthir, not RobotIQ, on screen and in the manifest', async () => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    includes(await page.locator('.brand').innerText(), 'CARANTHIR', 'Landing brand');
    ok(await page.evaluate(() => window.Caranthir === window.RobotIQ), 'Canonical Caranthir API and legacy RobotIQ alias are identical');
    includes((await page.locator('.mkt-h1').innerText()).replace(/\s+/g, ' '), 'Robotics Deployment. Tested. Documented. Signed Off.', 'Landing headline');
    includes((await page.locator('.hero-lede').innerText()).replace(/\s+/g, ' '), 'Manage commissioning, acceptance testing, deployment performance and customer handover in one platform.', 'Hero supporting line');
    includes((await page.locator('.hero-actions').innerText()).replace(/\s+/g, ' '), 'Request a Demonstration', 'Hero primary CTA');
    includes((await page.locator('.hero-actions').innerText()).replace(/\s+/g, ' '), 'Explore the Platform', 'Hero secondary CTA');
    ok(!(await page.locator('body').innerText()).includes('RobotOps'), 'Landing still says RobotOps');

    /* Top nav with dropdowns, page sections and contact email */
    const nav = page.locator('#mkt-nav');
    includes(await nav.innerText(), 'Product', 'Nav: Product');
    includes(await nav.innerText(), 'Company', 'Nav: Company');
    await nav.locator('details.nav-dd summary').first().click();
    const dd = nav.locator('details.nav-dd').first();
    ok((await dd.getAttribute('open')) !== null, 'Product dropdown opens');
    const ddText = (await dd.locator('.dd-panel').innerText()).replace(/\s+/g, ' ');
    ok(ddText.includes('Platform overview') && ddText.includes('Interactive demo') && ddText.includes('Evidence and handover'), 'Product dropdown items: ' + ddText);
    await page.keyboard.press('Escape');
    ok((await dd.getAttribute('open')) === null, 'Escape closes the dropdown');
    for (const id of ['sec-problem', 'sec-how', 'sec-demo', 'sec-acceptance', 'sec-performance', 'sec-issues', 'sec-evidence', 'sec-audience', 'sec-name', 'sec-faq', 'sec-contact']) {
      ok((await page.locator('#' + id).count()) === 1, 'Home page is missing section #' + id);
    }
    includes((await page.locator('#sec-audience').innerText()).toLowerCase(), 'who it is for', 'Audience section');
    includes((await page.locator('#sec-name').innerText()).toLowerCase(), 'why the name', 'Name section');
    for (const name of ['name', 'email', 'company', 'jobTitle', 'website', 'deployments', 'challenge', 'consent']) {
      ok((await page.locator('#demo-request-form [name="' + name + '"]').count()) >= 1, 'Demo form is missing field ' + name);
    }
    ok((await page.locator('#demo-request-form input[name="robotTypes"]').count()) === 6, 'Demo form needs 6 robot type checkboxes');
    includes(await page.locator('.req-card').innerText(), 'Privacy notice', 'Privacy notice link');
    includes(await page.locator('#demo-request-form').innerText(), 'Main commissioning challenge', 'Challenge field label');
    includes(await page.locator('#demo-request-form').innerText(), 'Number of robotics deployments', 'Deployments field label');
    includes(await page.locator('#contact-email').innerText(), 'vihaan.chowdhury22@gmail.com', 'Contact email');
    includes(await page.locator('.site-footer').innerText(), 'Sign off with evidence.', 'Footer tagline');

    /* Six languages: the home page text changes and comes back */
    for (const code of ['ja', 'ko', 'zh', 'de', 'es']) {
      await page.selectOption('#lang-select', code);
      const h1 = await page.locator('.mkt-h1').innerText();
      ok(h1.length > 4 && h1 !== 'Robotics Deployment. Tested. Documented. Signed Off.', code + ' headline did not change: ' + h1);
    }
    await page.selectOption('#lang-select', 'en');
    includes((await page.locator('.mkt-h1').innerText()).replace(/\s+/g, ' '), 'Robotics Deployment. Tested. Documented. Signed Off.', 'Back to English');

    await page.getByRole('button', { name: 'Load demo project' }).first().click();
    await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
    await page.locator('.check-item').first().waitFor();
    includes(await page.title(), 'Caranthir Handover Report', 'Title');
    ok(!(await page.title()).includes('RobotIQ'), 'Title still says RobotIQ: ' + (await page.title()));
    includes(await page.locator('.brand').innerText(), 'CARANTHIR', 'Brand');
    includes(await page.locator('.site-footer').innerText(), 'Caranthir Handover Report', 'Footer');
    const body = await page.locator('body').innerText();
    ok(!body.includes('RobotIQ'), 'Visible page text still says RobotIQ');
    const manifest = await page.evaluate(() => fetch('manifest.webmanifest').then((r) => r.json()));
    ok(manifest.name === 'Caranthir Handover Report' && manifest.short_name === 'Caranthir', 'Manifest name: ' + manifest.name + ' / ' + manifest.short_name);
    ok(await page.evaluate(() => !!window.RobotIQ && !!window.RobotIQ.Store && !!window.RobotIQ.Rules), 'Internal window.RobotIQ API must stay for old records');
    return 'title, brand, footer and manifest use Caranthir';
  });

  await step('6. Every tab opens and its section number is 01-10 with no repeat', async () => {
    const tabs = ['checklist', 'runs', 'results', 'diagnostics', 'simulator', 'issues', 'settings', 'activity', 'signoff', 'export'];
    const expected = ['01 / FIELD CHECKS', '02 / MISSION TESTS', '03 / MEASURED RESULTS', '04 / DIAGNOSTICS', '05 / SIMULATOR', '06 / ISSUES LOG', '07 / SETTINGS RECORD', '08 / ACTIVITY', '09 / CUSTOMER ACCEPTANCE', '10 / EXPORT'];
    const seen = [];
    for (let i = 0; i < tabs.length; i += 1) {
      await openTab(page, tabs[i]);
      const label = (await page.locator('.panel-head .eyebrow').first().innerText()).replace(/\s+/g, ' ').trim();
      seen.push(label);
      ok(label === expected[i], 'Tab ' + tabs[i] + ' shows "' + label + '", expected "' + expected[i] + '"');
      ok(!(await page.locator('body').innerText()).includes('RobotIQ'), 'Tab ' + tabs[i] + ' shows RobotIQ');
    }
    const nums = seen.map((s) => s.split(' / ')[0]);
    ok(new Set(nums).size === 10, 'Section numbers repeat: ' + nums.join(','));
    return nums.join(' ');
  });

  await step('1-4. Rule engine in the browser: faults, battery, missing speed, whole codes', async () => {
    const outcome = await page.evaluate(async () => {
      await window.RobotIQ.Rules.ready;
      const R = window.RobotIQ.Rules;
      const base = { mission: 'm', mapZone: 'Aisle 4', speedSetting: 1.2, obstacleBufferCm: 12, wifiHandoffThresholdDbm: -72, handoffCount10Min: 0, batteryPct: 80, chargerState: 'idle', errorCodes: '' };
      const ev = (over) => R.evaluate(Object.assign({}, base, over));
      return {
        multi: ev({ errorCodes: 'FW-CRASH, OBS-BLOCKED' }),
        battery: ev({ batteryPct: 5, errorCodes: 'OVERSPEED' }),
        batteryMissingCharger: ev({ batteryPct: 5, errorCodes: 'OVERSPEED', chargerState: undefined }),
        missingSpeed: ev({ errorCodes: 'OVERSPEED', speedSetting: null }),
        noOverspeed: ev({ errorCodes: 'NO-OVERSPEED' }),
        overspeed: ev({ errorCodes: 'OVERSPEED' })
      };
    });
    ok(outcome.multi.fix === 'escalate_to_vendor' && outcome.multi.escalated === true && outcome.multi.ruleId === 'multiple_faults', 'Multi-fault result: ' + outcome.multi.ruleId + ' / ' + outcome.multi.fix);
    ok(outcome.battery.ruleId === 'low_battery_dock' && outcome.battery.fix === 'escalate_to_vendor', 'Battery result: ' + outcome.battery.ruleId);
    ok(outcome.batteryMissingCharger.ruleId === 'low_battery_dock', 'Missing charger state result: ' + outcome.batteryMissingCharger.ruleId);
    ok(outcome.missingSpeed.fix === 'escalate_to_vendor' && outcome.missingSpeed.escalated === true, 'Missing speed result: ' + outcome.missingSpeed.fix);
    ok(outcome.noOverspeed.fix !== 'lower_zone_speed' && outcome.noOverspeed.ruleId === 'fallback', 'NO-OVERSPEED result: ' + outcome.noOverspeed.ruleId);
    ok(outcome.overspeed.fix === 'lower_zone_speed' && outcome.overspeed.proposedValue === 80, 'OVERSPEED result: ' + outcome.overspeed.fix);
    return 'multi=' + outcome.multi.ruleId + ', battery=' + outcome.battery.ruleId + ', missingSpeed=' + outcome.missingSpeed.fix + ', noOverspeed=' + outcome.noOverspeed.ruleId;
  });

  await step('7. PDF signature box contains its label, name line and signatory text', async () => {
    const detail = await page.evaluate(async () => {
      const state = JSON.parse(localStorage.getItem('robotops.handover.v1'));
      const project = state.projects.find((p) => p.signoff);
      if (!project) throw new Error('No signed demo project found');
      function FakeDoc() {
        this.pages = [{ rects: [], texts: [], images: [] }];
        this.page = 0;
        this.fontSize = 9;
      }
      const P = FakeDoc.prototype;
      ['setFont', 'setTextColor', 'setFillColor', 'setDrawColor', 'setLineWidth', 'setProperties'].forEach((name) => { P[name] = function () { return this; }; });
      P.setFontSize = function (size) { this.fontSize = Number(size) || 9; };
      P.addPage = function () { this.pages.push({ rects: [], texts: [], images: [] }); this.page = this.pages.length - 1; };
      P.getNumberOfPages = function () { return this.pages.length; };
      P.setPage = function (n) { this.page = n - 1; };
      P.getTextWidth = function (value) { return String(value).length * this.fontSize * 0.5 * 0.3528; };
      P.splitTextToSize = function (value, maxWidth) {
        const words = String(value).split(/\s+/).filter(Boolean);
        const lines = [];
        let line = '';
        words.forEach((word) => {
          const test = line ? line + ' ' + word : word;
          if (line && this.getTextWidth(test) > maxWidth) { lines.push(line); line = word; } else { line = test; }
        });
        if (line) lines.push(line);
        return lines.length ? lines : [''];
      };
      P.text = function (value, x, y, options) {
        const o = options || {};
        this.pages[this.page].texts.push({ value: String(value), x: Number(x), y: Number(y), size: this.fontSize, align: o.align || 'left' });
      };
      P.roundedRect = function (x, y, w, h, rx, ry, style) { this.pages[this.page].rects.push({ x: Number(x), y: Number(y), w: Number(w), h: Number(h), style: String(style || '') }); };
      P.rect = function (x, y, w, h, style) { this.pages[this.page].rects.push({ x: Number(x), y: Number(y), w: Number(w), h: Number(h), style: String(style || '') }); };
      P.line = function () {};
      P.lines = function () {};
      P.circle = function () {};
      P.addImage = function (data, format, x, y, w, h) { this.pages[this.page].images.push({ x: Number(x), y: Number(y), w: Number(w), h: Number(h) }); };
      P.output = function () { return new Blob(['fake'], { type: 'application/pdf' }); };
      const priorJspdf = window.jspdf;
      window.jspdf = { jsPDF: FakeDoc };
      let doc;
      try {
        doc = await window.RobotIQ.Pdf.build(project);
      } finally {
        if (priorJspdf) window.jspdf = priorJspdf; else delete window.jspdf;
      }
      const pages = doc.pages;
      const pageIndex = pages.findIndex((pg) => pg.texts.some((t) => t.value === 'CUSTOMER SIGNATURE'));
      if (pageIndex === -1) throw new Error('Signature label not found');
      const pg = pages[pageIndex];
      const label = pg.texts.find((t) => t.value === 'CUSTOMER SIGNATURE');
      const boxes = pg.rects.filter((r) => r.x <= label.x && label.x <= r.x + r.w && r.y <= label.y && label.y <= r.y + r.h && r.h >= 40);
      if (!boxes.length) throw new Error('Signature box not found');
      const box = boxes.sort((a, b) => b.h - a.h)[0];
      const nameLine = pg.texts.find((t) => t.value.includes(project.signoff.typedName) && t.value.includes(project.signoff.customerName));
      const signatory = pg.texts.find((t) => t.value === 'Authorised signatory');
      if (!label || !nameLine || !signatory) throw new Error('Signature text line missing');
      function fits(t) {
        const h = t.size * 0.3528;
        const width = t.value.length * h * 0.52;
        const top = t.y - h * 0.8;
        const bottom = t.y + h * 0.3;
        return {
          value: t.value, top: top, bottom: bottom, left: t.x, right: t.x + width,
          inside: top >= box.y && bottom <= box.y + box.h && t.x >= box.x && t.x + width <= box.x + box.w
        };
      }
      const checked = [label, nameLine, signatory].map(fits);
      const image = pg.images[pg.images.length - 1];
      const imageInside = !!image && image.x >= box.x && image.y >= box.y && image.x + image.w <= box.x + box.w && image.y + image.h <= box.y + box.h;
      return { box: box, texts: checked, imageInside: imageInside };
    });
    ok(detail.box.h >= 52, 'Signature box height is only ' + detail.box.h + ' mm');
    detail.texts.forEach((t) => ok(t.inside, 'Text "' + t.value + '" spills out of the box: bottom ' + t.bottom.toFixed(2) + ' vs box bottom ' + (detail.box.y + detail.box.h).toFixed(2)));
    ok(detail.imageInside, 'Signature image is outside the box');
    const minGap = Math.min(...detail.texts.map((t) => (detail.box.y + detail.box.h) - t.bottom));
    return 'box ' + detail.box.w + 'x' + detail.box.h + ' mm, 3 text lines fit, smallest bottom gap ' + minGap.toFixed(1) + ' mm';
  });

  await step('PDF export uses Caranthir name and filename', async () => {
    await openTab(page, 'export');
    const file = path.join(OUT, 'caranthir-handover-demo.pdf');
    const name = await downloadClick(page, page.locator('#export-pdf-btn'), file);
    ok(name.startsWith('Caranthir-Handover-') && name.endsWith('.pdf'), 'PDF filename: ' + name);
    const pdf = await pdfParse(fs.readFileSync(file));
    const text = pdf.text.replace(/\s+/g, ' ');
    includes(text, 'Caranthir Handover Report', 'PDF cover title');
    includes(text, 'Sign off with evidence.', 'PDF tagline');
    includes(text, 'Northwind Furniture', 'PDF customer');
    includes(text, 'Daniel Whitmore', 'PDF signed by');
    includes(text, 'PASSED', 'PDF pass counts');
    ok(!text.includes('RobotOps'), 'PDF text still says RobotOps');
    ok(!text.includes('RobotIQ'), 'PDF text still says RobotIQ');
    includes(text, 'Customer sign-off', 'PDF sign-off section');
    includes(text, 'Authorised signatory', 'PDF signature label');
    return name + ', ' + pdf.numpages + ' pages';
  });

  await step('Backup download uses Caranthir filename and restores signed record on a fresh device', async () => {
    await openTab(page, 'export');
    demoBackupFile = path.join(OUT, 'caranthir-demo-backup.json');
    const name = await downloadClick(page, page.locator('[data-action="export-json"]'), demoBackupFile);
    ok(name.startsWith('Caranthir-backup-') && name.endsWith('.json'), 'Backup filename: ' + name);
    const backup = JSON.parse(fs.readFileSync(demoBackupFile, 'utf8'));
    ok(backup.format === 'robotops-handover-project' && backup.version === 1, 'Backup format changed: ' + backup.format);
    ok(backup.project && backup.project.signoff && backup.project.signoff.sha256, 'Backup lost the signature hash');
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page2 = await ctx2.newPage();
    await page2.goto(BASE, { waitUntil: 'networkidle' });
    await page2.locator('.empty-projects').waitFor();
    const [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.empty-projects [data-action="import-json"]').click()]);
    await chooser.setFiles(demoBackupFile);
    await page2.waitForURL(/#\/p\/[^/]+\/checklist$/);
    await page2.locator('.check-item').first().waitFor();
    const restored = await page2.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0];
      return {
        customer: p.customer,
        signed: window.RobotIQ.Store.isSignoffCurrent(p),
        verify: window.RobotIQ.Store.verifyProjectHash(p).state,
        title: document.title,
        hasOldName: document.body.innerText.includes('RobotIQ')
      };
    });
    ok(restored.customer === 'Northwind Furniture', 'Restored customer: ' + restored.customer);
    ok(restored.signed === true && restored.verify === 'valid', 'Restored signature/hash: ' + JSON.stringify(restored));
    ok(restored.hasOldName === false, 'Restored screen shows RobotIQ');
    await ctx2.close();
    return name + ', restored and hash valid';
  });

  await step('Phone and tablet widths show Caranthir with no horizontal overflow', async () => {
    for (const width of [390, 820]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(200);
      const info = await page.evaluate(() => ({
        title: document.title,
        brand: document.querySelector('.brand-name') ? document.querySelector('.brand-name').innerText : '',
        docW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        oldName: document.body.innerText.includes('RobotIQ')
      }));
      ok(info.title.includes('Caranthir Handover Report') && !info.title.includes('RobotIQ') && info.brand === 'CARANTHIR' && info.oldName === false, width + 'px name: ' + JSON.stringify(info));
      ok(info.docW <= info.innerW + 1, width + 'px overflow: ' + info.docW + ' > ' + info.innerW);
    }
    return '390 px and 820 px: Caranthir, no overflow';
  });

  ok(errors.length === 0, 'Browser errors during fixes flow: ' + errors.join(' | '));
  await ctx.close();

  /* ---------- Old saved and signed record ---------- */
  await step('Old saved and signed record loads, keeps its signature and exports', async () => {
    const oldCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const oldPayload = oldSignedRecord();
    await oldCtx.addInitScript((payload) => {
      try {
        if (!window.localStorage.getItem('robotops.handover.v1')) {
          window.localStorage.setItem('robotops.handover.v1', JSON.stringify(payload));
        }
      } catch (error) { /* storage is not ready on every frame */ }
    }, oldPayload);
    const oldPage = await oldCtx.newPage();
    await oldPage.goto(BASE, { waitUntil: 'networkidle' });
    await oldPage.locator('.project-card').first().waitFor();
    includes(await oldPage.locator('.project-card').first().innerText(), 'Old Record Customer', 'Old project card');
    await oldPage.locator('.project-card .project-link').first().click();
    await oldPage.waitForURL(/#\/p\/[^/]+\/checklist$/);
    await openTab(oldPage, 'signoff');
    await oldPage.locator('.signed-card').waitFor();
    const info = await oldPage.evaluate(() => {
      const p = window.RobotIQ.Store.getProject('prj_legacy_001');
      const v = window.RobotIQ.Store.verifyProjectHash(p);
      return {
        signed: window.RobotIQ.Store.isSignoffCurrent(p),
        hashState: v.state,
        typedName: p.signoff.typedName,
        sig: p.signoff.signature.slice(0, 22),
        signoffText: document.querySelector('.signed-card').innerText
      };
    });
    ok(info.signed === true, 'Old signed record is not current');
    ok(info.hashState === 'nohash', 'Old record hash state: ' + info.hashState);
    ok(info.typedName === 'Old Signer' && info.sig === 'data:image/png;base64,', 'Old signature was lost');
    includes(info.signoffText, 'Old Signer', 'Signed card');
    await openTab(oldPage, 'export');
    ok(await oldPage.locator('#export-pdf-btn').isEnabled(), 'Old signed record cannot export PDF');
    const oldPdf = path.join(OUT, 'old-signed-record.pdf');
    const oldName = await downloadClick(oldPage, oldPage.locator('#export-pdf-btn'), oldPdf);
    const parsed = await pdfParse(fs.readFileSync(oldPdf));
    includes(parsed.text.replace(/\s+/g, ' '), 'Old Signer', 'Old record PDF');
    ok(oldName.startsWith('Caranthir-Handover-'), 'Old record PDF filename: ' + oldName);
    await oldCtx.close();
    return 'signed=current, verify=nohash, signature kept, PDF ' + oldName;
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  process.exit(failed.length ? 1 : 0);
})().catch(async (error) => {
  console.error('\nFIXES TEST ABORTED: ' + error.message);
  try { if (browser) await browser.close(); } catch (e) { /* ignore */ }
  process.exit(1);
});
