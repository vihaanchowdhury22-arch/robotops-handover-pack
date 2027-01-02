/* End-to-end checks for Caranthir Handover Report. Runs local Chromium through Playwright. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8000/';
const KEY = 'robotops.handover.v1';
const OUT = '/tmp/caranthir-pw/out';
const PHOTO = path.join(OUT, 'page-4.png');
const results = [];
let currentSuite = '';
let stepNo = 0;
let browser;

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function includes(hay, needle, msg) {
  ok(String(hay).includes(needle), (msg || 'Text check failed') + ': missing "' + needle + '" in "' + String(hay).replace(/\s+/g, ' ').slice(0, 420) + '"');
}
function matches(hay, re, msg) {
  ok(re.test(String(hay)), (msg || 'Pattern check failed') + ': /' + re + '/ not in "' + String(hay).replace(/\s+/g, ' ').slice(0, 420) + '"');
}
async function step(suite, name, fn) {
  if (suite !== currentSuite) { currentSuite = suite; console.log('\n=== ' + suite + ' ==='); }
  stepNo += 1;
  try {
    await fn();
    results.push({ suite, name, ok: true });
    console.log('PASS  ' + name);
  } catch (error) {
    results.push({ suite, name, ok: false, error: error.message });
    console.log('FAIL  ' + name + '\n      ' + String(error.message).split('\n').slice(0, 6).join('\n      '));
    if (global.__page) await global.__page.screenshot({ path: path.join(OUT, 'fail-' + stepNo + '.png') }).catch(() => {});
    throw error;
  }
}
async function txt(locator) {
  return (await locator.innerText()).replace(/\s+/g, ' ').trim();
}
async function waitUntil(fn, desc, timeout) {
  const end = Date.now() + (timeout || 5000);
  let lastErr = null;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (error) { lastErr = error; }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('Timed out waiting for: ' + desc + (lastErr ? ' (' + lastErr.message + ')' : ''));
}
async function stored(page) {
  return page.evaluate((k) => { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : { schema: 1, projects: [] }; }, KEY);
}
async function storedProject(page) {
  const state = await stored(page);
  return state.projects[0];
}
function watch(page, errors) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', async (d) => { errors.push('native dialog: ' + d.type() + ' ' + d.message()); await d.dismiss(); });
}
async function gotoProjects(page) {
  await page.locator('.brand').click();
  await page.waitForURL(/#\/projects$/);
  await page.locator('.landing').waitFor();
}
async function openTab(page, tab) {
  await page.locator('.tabs a[href$="/' + tab + '"]').click();
  await waitUntil(async () => (await page.locator('.tabs a[href$="/' + tab + '"]').getAttribute('aria-current')) === 'page', 'tab ' + tab);
  await page.waitForTimeout(140);
}
async function drawSignature(page) {
  const canvas = page.locator('#signature-canvas');
  await canvas.waitFor({ state: 'visible' });
  await page.evaluate(() => document.getElementById('signature-canvas').scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(180);
  const box = await canvas.boundingBox();
  ok(box && box.width > 150 && box.height > 100, 'Signature pad has a usable size');
  await page.mouse.move(box.x + box.width * 0.14, box.y + box.height * 0.64);
  await page.mouse.down();
  const pts = [[0.22, 0.32], [0.28, 0.68], [0.35, 0.30], [0.42, 0.64], [0.50, 0.34], [0.56, 0.66], [0.64, 0.40], [0.71, 0.60], [0.80, 0.40], [0.86, 0.52]];
  for (const [px, py] of pts) await page.mouse.move(box.x + box.width * px, box.y + box.height * py, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const inked = await page.evaluate(() => {
    const c = document.getElementById('signature-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let count = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) count += 1;
    return count;
  });
  ok(inked > 60, 'Signature pad captured ink (painted pixels: ' + inked + ')');
}
async function downloadClick(page, locator, targetPath) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), locator.click()]);
  await download.saveAs(targetPath);
  return download.suggestedFilename();
}
async function readPdf(file) {
  const data = await pdfParse(fs.readFileSync(file));
  return { pages: data.numpages, text: data.text.replace(/\s+/g, ' '), info: data.info };
}
function forbidden(text) {
  return text.match(/\b(AI|machine learning|smart|intelligent|GPT)\b/gi) || [];
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();
  if (!fs.existsSync(PHOTO)) {
    const fixture = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await fixture.setContent('<html><body style="margin:0;background:#d8d2c4"><div style="width:100%;height:100%;background:repeating-linear-gradient(90deg,#c9c2b0 0 40px,#e6e0d2 40px 80px)"></div></body></html>');
    await fixture.screenshot({ path: PHOTO });
    await fixture.close();
  }

  /* ============================================================
     SUITE 1: Full field flow on a phone-sized viewport (390x844)
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    let projectId = '';
    let autoIssueId = '';
    let fingerprintBefore = '';
    const screenshot = async (name) => page.screenshot({ path: path.join(OUT, 'e2e-' + name + '.png') });

    await step('Mobile field flow', 'Fresh load shows empty projects with no errors and localStorage available', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.locator('.landing').waitFor();
      includes(await txt(page.locator('.empty-projects')), 'No site projects yet');
      ok((await page.locator('.project-card').count()) === 0, 'No project cards yet');
      includes(await txt(page.locator('#save-state')), 'On this device');
      ok((await page.locator('.hero-import-row [data-action="import-json"]').count()) === 1, 'Landing has an Import a JSON backup control');
      const storage = await page.evaluate(() => { try { localStorage.setItem('__probe', '1'); localStorage.removeItem('__probe'); return true; } catch (e) { return false; } });
      ok(storage, 'localStorage is writable');
      await screenshot('01-landing');
    });

    await step('Mobile field flow', 'New project form blocks empty fields and stays open', async () => {
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#project-form').waitFor();
      await page.locator('#project-form button[type="submit"]').click();
      await page.locator('#project-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#project-error')), 'Fill in every field');
      ok((await page.locator('#pf-customer').getAttribute('aria-invalid')) === 'true', 'First invalid field is marked');
      await page.locator('#pf-customer').fill('Only a customer');
      await page.locator('#project-form button[type="submit"]').click();
      ok((await page.locator('#project-form').count()) === 1, 'Form stays open when fields are missing');
      ok((await stored(page)).projects.length === 0, 'No project was written');
      await page.locator('#project-form .modal-actions button', { hasText: 'Cancel' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
    });

    await step('Mobile field flow', 'Create a site project and open its checklist', async () => {
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#pf-customer').waitFor();
      await page.locator('#pf-customer').fill('Acme Cold Storage');
      await page.locator('#pf-site').fill('Bay 4, Coventry');
      await page.locator('#pf-robotModel').fill('Haulix H200');
      await page.locator('#pf-serial').fill('HX-200-0042');
      await page.locator('#pf-date').fill('2026-12-20');
      await page.locator('#pf-engineer').fill('Priya Nair');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      projectId = page.url().match(/#\/p\/([^/]+)\//)[1];
      includes(await txt(page.locator('.band-title h1')), 'Acme Cold Storage');
      includes(await txt(page.locator('.band-meta')), 'HX-200-0042');
      includes(await txt(page.locator('.band-progress')), '0% of checklist complete');
      includes(await txt(page.locator('.band-progress')), '0 of 40 answered');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'In commissioning');
      ok((await page.locator('.check-item').count()) === 40, 'Checklist has 40 items');
      ok((await page.locator('.check-group').count()) === 7, 'Checklist has 7 groups');
      const state = await stored(page);
      ok(state.projects.length === 1, 'Project saved to localStorage');
      const groupTitles = await page.locator('.check-groups').innerText();
      for (const g of ['Site survey', 'Network and Wi-Fi', 'Map and zones', 'Safety', 'Docking and charging', 'Mission tests', 'Handover training']) includes(groupTitles, g);
      await screenshot('02-new-project');
    });

    await step('Mobile field flow', 'Reload keeps the project, route and data', async () => {
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.check-item').first().waitFor();
      includes(page.url(), '#/p/' + projectId + '/checklist');
      includes(await txt(page.locator('.band-title h1')), 'Acme Cold Storage');
      ok((await page.locator('.check-item').count()) === 40, 'All 40 checks remain after reload');
      includes(await txt(page.locator('.band-progress')), '0 of 40 answered');
    });

    await step('Mobile field flow', 'Pass a check, type a note and reload immediately (flush before unload)', async () => {
      await page.locator('.check-item[data-check-id="s1_floor"] [data-result="pass"]').click();
      await waitUntil(async () => (await txt(page.locator('.bp-label strong'))) === '3%', 'progress 3%');
      includes(await txt(page.locator('.overview-stats')), '1 PASSED');
      includes(await txt(page.locator('.overview-stats')), '39 NOT CHECKED');
      const note = 'Floor level checked at three points. No cracks on the route.';
      await page.locator('textarea[data-notes-for="s1_floor"]').fill(note);
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.check-item').first().waitFor();
      const rec = await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k)).projects[0].checklist[id], [KEY, 's1_floor']);
      ok(rec.result === 'pass', 'Pass result persisted through reload');
      ok(rec.notes === note, 'Note persisted through immediate reload (got: ' + rec.notes + ')');
      ok((await page.locator('textarea[data-notes-for="s1_floor"]').inputValue()) === note, 'Note is back in the textarea after reload');
      ok((await page.locator('.check-item[data-check-id="s1_floor"] [data-result="pass"]').getAttribute('aria-pressed')) === 'true', 'Pass button is still selected');
    });

    await step('Mobile field flow', 'Attach a photo from file picker, mark Fail and auto-create an issue', async () => {
      await page.locator('.check-item[data-check-id="s1_width"] [data-result="pass"]').click();
      await waitUntil(async () => (await page.locator('.check-item[data-check-id="s1_width"]').getAttribute('data-result')) === 'pass', 's1_width pass');
      const item = page.locator('.check-item[data-check-id="s1_ramps"]');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), item.locator('[data-action="pick-photo"]').click()]);
      await chooser.setFiles(PHOTO);
      await page.locator('.check-item[data-check-id="s1_ramps"] .photo-replace img').waitFor({ state: 'visible' });
      const failNote = 'Ramp at bay 3 measures 9 degrees. Robot limit is 6.';
      await page.locator('textarea[data-notes-for="s1_ramps"]').fill(failNote);
      await page.locator('.check-item[data-check-id="s1_ramps"] [data-result="fail"]').click();
      await waitUntil(async () => (await page.locator('.check-item[data-check-id="s1_ramps"]').getAttribute('data-result')) === 'fail', 's1_ramps failed');
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('opened a new issue'), 'auto-issue toast');
      const project = await storedProject(page);
      ok(project.issues.length === 1, 'One issue auto-created');
      const issue = project.issues[0];
      autoIssueId = issue.id;
      ok(issue.auto === true && issue.fromChecklist === 's1_ramps', 'Issue is linked to the failed check');
      includes(issue.title, 'Failed check: Ramps and slopes are within the robot gradient limit.');
      ok(issue.severity === 'major' && issue.status === 'open' && issue.owner === 'Unassigned', 'Auto issue defaults are sensible');
      ok(issue.description === failNote, 'Auto issue copied the checklist note');
      ok(!!issue.photo && issue.photo.data.startsWith('data:image/jpeg;base64,') && Math.max(issue.photo.w, issue.photo.h) === 640, 'Auto issue copied the processed photo (got ' + JSON.stringify(issue.photo && { w: issue.photo.w, h: issue.photo.h }) + ')');
      includes(await txt(page.locator('.bp-label')), '3 of 40 answered');
      includes(await txt(page.locator('.bp-label')), '2 pass');
      includes(await txt(page.locator('.bp-label')), '1 fail');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'In commissioning');
      await page.locator('.check-item[data-check-id="s1_ramps"]').scrollIntoViewIfNeeded();
      await screenshot('03-failed-check');
    });

    await step('Mobile field flow', 'Issues tab shows the auto-filled issue with photo and link', async () => {
      await openTab(page, 'issues');
      await page.locator('.issue-card').first().waitFor();
      ok((await page.locator('.issue-card').count()) === 1, 'One issue card');
      const card = await txt(page.locator('.issue-card').first());
      includes(card, 'Failed check: Ramps and slopes are within the robot gradient limit.');
      includes(card, 'Major');
      includes(card, 'Open');
      includes(card, 'Unassigned');
      includes(card, 'Check S1.3');
      includes(card, 'Ramp at bay 3 measures 9 degrees');
      ok((await page.locator('.issue-card .issue-photo img').count()) === 1, 'Issue photo is shown');
      includes(await txt(page.locator('.tabs a[href$="/issues"] .tab-badge')), '1');
      await screenshot('04-auto-issue');
    });

    await step('Mobile field flow', 'Changing Fail to Pass auto-resolves the issue; failing again reopens it without a duplicate', async () => {
      await openTab(page, 'checklist');
      await page.locator('.check-item[data-check-id="s1_ramps"] [data-result="pass"]').click();
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('Linked issue marked resolved'), 'auto-resolve toast');
      let project = await storedProject(page);
      ok(project.issues.length === 1 && project.issues[0].status === 'resolved', 'Issue is resolved automatically');
      includes(project.issues[0].resolutionNote, 'S1.3 changed to Pass');
      await openTab(page, 'issues');
      includes(await txt(page.locator('.issue-card').first()), 'Resolved');
      includes(await txt(page.locator('.issue-card').first()), 'Resolved automatically: checklist item S1.3 changed to Pass.');
      await openTab(page, 'checklist');
      await page.locator('.check-item[data-check-id="s1_ramps"] [data-result="fail"]').click();
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('reopened the linked issue'), 'auto-reopen toast');
      project = await storedProject(page);
      ok(project.issues.length === 1, 'No duplicate issue was created on re-fail');
      ok(project.issues[0].status === 'open' && project.issues[0].resolvedAt === null, 'Issue is open again');
      ok(project.issues[0].resolutionNote === '', 'Auto-generated resolution note is cleared after reopening');
      await openTab(page, 'issues');
      includes(await txt(page.locator('.issue-card').first()), 'Open');
    });

    await step('Mobile field flow', 'Edit the auto-created issue (title, owner, status)', async () => {
      await page.locator('.issue-card [data-action="edit-issue"]').click();
      await page.locator('#issue-form').waitFor();
      includes(await txt(page.locator('#issue-form .modal-body')), 'Raised from check S1.3');
      await page.locator('#issue-title').fill('Ramp at Bay 3 exceeds gradient limit');
      await page.locator('#issue-owner').fill('Priya Nair');
      await page.locator('#issue-status').selectOption('in_progress');
      await page.locator('#issue-description').fill('Ramp at bay 3 measures 9 degrees. Robot limit is 6. Temporary route via Goods In agreed.');
      await page.locator('#issue-resolution').fill('Temporary route in use. Site to grind ramp before handover review.');
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.issue-card').first())).includes('Ramp at Bay 3 exceeds gradient limit'), 'edited issue title');
      const card = await txt(page.locator('.issue-card').first());
      includes(card, 'In progress');
      includes(card, 'Priya Nair');
      includes(card, 'Temporary route in use');
      const issue = (await storedProject(page)).issues[0];
      ok(issue.id === autoIssueId && issue.auto === true && issue.fromChecklist === 's1_ramps', 'Editing kept id, link and auto flag');
      includes(await txt(page.locator('.tabs a[href$="/issues"] .tab-badge')), '1');
    });

    await step('Mobile field flow', 'Add an issue: validation, photo, filters, resolve, reopen and delete', async () => {
      await page.locator('.panel-action [data-action="add-issue"]').click();
      await page.locator('#issue-form').waitFor();
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('#issue-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#issue-error')), 'Enter an issue title.');
      await page.locator('#issue-title').fill('Access point cable unclipped');
      await page.locator('#issue-severity').selectOption('minor');
      await page.locator('#issue-owner').fill('Site IT');
      await page.locator('#issue-description').fill('Cable to AP-2 is loose above the walkway. Link drops when the door opens.');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#issue-photo-field [data-issue-photo="add"]').click()]);
      await chooser.setFiles(PHOTO);
      await page.locator('.modal-photo img').waitFor({ state: 'visible' });
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 2, 'two issue cards');
      let project = await storedProject(page);
      ok(project.issues.length === 2, 'Two issues saved');
      const manual = project.issues.find((i) => i.title === 'Access point cable unclipped');
      ok(manual && manual.severity === 'minor' && manual.owner === 'Site IT' && manual.status === 'open' && !!manual.photo, 'Manual issue fields saved with photo');
      await page.locator('[data-action="set-issue-filter"][data-filter="resolved"]').click();
      await page.locator('.empty-panel').waitFor();
      includes(await txt(page.locator('.empty-panel')), 'No resolved issues yet');
      await page.locator('[data-action="set-issue-filter"][data-filter="open"]').click();
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 2, 'open filter shows 2');
      const manualCard = page.locator('.issue-card', { hasText: 'Access point cable unclipped' });
      await manualCard.locator('[data-action="resolve-issue"]').click();
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 1, 'open filter hides the resolved issue');
      project = await storedProject(page);
      ok(project.issues.find((i) => i.title === 'Access point cable unclipped').status === 'resolved', 'Manual issue is resolved in storage');
      await page.locator('[data-action="set-issue-filter"][data-filter="resolved"]').click();
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 1, 'resolved filter shows 1');
      includes(await txt(page.locator('.issue-card').first()), 'Access point cable unclipped');
      includes(await txt(page.locator('.issue-card').first().locator('.status-pill')), 'Resolved');
      await page.locator('[data-action="set-issue-filter"][data-filter="all"]').click();
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 2, 'all filter shows 2');
      await page.locator('.issue-card', { hasText: 'Access point cable unclipped' }).locator('[data-action="reopen-issue"]').click();
      await waitUntil(async () => (await txt(page.locator('.issue-card', { hasText: 'Access point cable unclipped' }).locator('.status-pill'))) === 'Open', 'manual issue reopened');
      await page.locator('.issue-card', { hasText: 'Access point cable unclipped' }).locator('[data-action="delete-issue"]').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'Delete this issue?');
      await page.locator('.modal-actions button', { hasText: 'Keep issue' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await page.locator('.issue-card').count()) === 2, 'Cancel kept the issue');
      await page.locator('.issue-card', { hasText: 'Access point cable unclipped' }).locator('[data-action="delete-issue"]').click();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 1, 'delete leaves one card');
      project = await storedProject(page);
      ok(project.issues.length === 1 && project.issues[0].id === autoIssueId, 'Manual issue removed, auto issue remains');
    });

    await step('Mobile field flow', 'Settings: validate, record value, log a change with history, reload', async () => {
      await openTab(page, 'settings');
      ok((await page.locator('.setting-card').count()) === 8, 'Eight setting cards');
      includes(await txt(page.locator('.recorded-chip')), '0 of 8 recorded');
      await page.locator('.setting-card[data-setting-id="max_speed"] [data-action="edit-setting"]').click();
      await page.locator('#setting-form').waitFor();
      includes(await txt(page.locator('.current-value')), 'Not recorded');
      await page.locator('#setting-form button[type="submit"]').click();
      await page.locator('#setting-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#setting-error')), 'Enter a value for Max speed.');
      await page.locator('#setting-value').fill('0.8');
      await page.locator('#setting-date').fill('2026-12-20');
      await page.locator('#setting-note').fill('Initial conservative limit.');
      await page.locator('#setting-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.setting-card[data-setting-id="max_speed"] .sc-value'))).includes('0.8'), 'max speed saved');
      let card = page.locator('.setting-card[data-setting-id="max_speed"]');
      includes(await txt(card.locator('.sc-value')), 'm/s');
      includes(await txt(card.locator('.sc-meta')), 'Priya Nair');
      includes(await txt(card.locator('.sc-meta')), '20 Dec 2026');
      includes(await txt(card.locator('.sc-note')), 'Initial conservative limit.');
      ok((await card.locator('.sc-history').count()) === 0, 'First record has no change history');
      await card.locator('[data-action="edit-setting"]').click();
      await page.locator('#setting-form').waitFor();
      includes(await txt(page.locator('.current-value')), '0.8 m/s');
      await page.locator('#setting-value').fill('1.1');
      await page.locator('#setting-note').fill('Raised after clear-aisle trial.');
      await page.locator('#setting-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.setting-card[data-setting-id="max_speed"] .sc-value'))).includes('1.1'), 'max speed updated');
      card = page.locator('.setting-card[data-setting-id="max_speed"]');
      ok((await card.locator('.sc-history').count()) === 1, 'History block appears');
      await card.locator('.sc-history summary').click();
      const history = await txt(card.locator('.sc-history'));
      includes(history, '0.8 → 1.1 m/s');
      includes(history, 'Raised after clear-aisle trial.');
      includes(history, 'Priya Nair');
      includes(history, 'Change history (1)');
      const project = await storedProject(page);
      ok(project.settings.max_speed.history.length === 1 && project.settings.max_speed.history[0].from === '0.8' && project.settings.max_speed.history[0].to === '1.1', 'History stored with from/to');
      includes(await txt(page.locator('.recorded-chip')), '1 of 8 recorded');
      await screenshot('05-settings-history');
    });

    await step('Mobile field flow', 'Record the other seven settings; data survives reload', async () => {
      const remaining = [
        ['safety_front', '1.8', 'Stop field measured with test target.'],
        ['safety_side', '0.5', ''],
        ['safety_rear', '1.0', ''],
        ['map_version', 'BAY4-v1.0', 'Includes Crossing B update.'],
        ['firmware_version', '2.6.0', 'Factory release.'],
        ['wifi_ssid', 'ACME-AMR', 'Dedicated robot network.'],
        ['wifi_channel', '36 (5 GHz)', '']
      ];
      for (const [id, value, note] of remaining) {
        await page.locator('.setting-card[data-setting-id="' + id + '"] [data-action="edit-setting"]').click();
        await page.locator('#setting-form').waitFor();
        await page.locator('#setting-value').fill(value);
        await page.locator('#setting-note').fill(note);
        await page.locator('#setting-form button[type="submit"]').click();
        await page.locator('.modal').waitFor({ state: 'detached' });
        await waitUntil(async () => (await txt(page.locator('.setting-card[data-setting-id="' + id + '"] .sc-value'))).includes(value.split(' ')[0]), 'setting ' + id + ' saved');
      }
      includes(await txt(page.locator('.recorded-chip')), '8 of 8 recorded');
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.setting-card').first().waitFor();
      includes(await txt(page.locator('.recorded-chip')), '8 of 8 recorded');
      includes(await txt(page.locator('.setting-card[data-setting-id="wifi_ssid"] .sc-value')), 'ACME-AMR');
      includes(await txt(page.locator('.setting-card[data-setting-id="max_speed"]')), '1.1');
    });

    await step('Mobile field flow', 'Checklist filter: To do shows only unanswered checks, All restores every check', async () => {
      await openTab(page, 'checklist');
      const todoBadge = parseInt((await txt(page.locator('.filter-btn[data-filter="todo"] span'))).trim(), 10);
      ok(todoBadge > 0 && todoBadge < 40, 'To do count is between 1 and 39 (got ' + todoBadge + ')');
      includes(await txt(page.locator('.filter-btn[data-filter="all"]')), 'All 40');
      await page.locator('.filter-btn[data-filter="todo"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === todoBadge, 'todo filter shows ' + todoBadge + ' checks');
      const visibleResults = await page.locator('.check-item').evaluateAll((els) => els.map((el) => el.dataset.result));
      ok(visibleResults.every((v) => v === ''), 'To do filter hides every answered check');
      includes(await txt(page.locator('.check-filter-note')), 'Showing checks with no result yet.');
      ok((await page.locator('.filter-btn[data-filter="todo"]').getAttribute('aria-pressed')) === 'true', 'To do filter is pressed');
      ok((await page.locator('.check-group').count()) > 1, 'Groups with unanswered checks stay visible');
      await page.locator('.filter-btn[data-filter="all"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 40, 'All filter shows 40 checks');
      includes(await txt(page.locator('.check-filter-note')), 'Showing all 40 checks.');
    });

    await step('Mobile field flow', 'Complete the remaining checklist items (Pass, with one N/A)', async () => {
      await openTab(page, 'checklist');
      const ids = await page.evaluate(() => window.Caranthir.CHECKLIST.flatMap((g) => g.items.map((i) => i.id)));
      for (const id of ids) {
        const current = await page.locator('.check-item[data-check-id="' + id + '"]').getAttribute('data-result');
        if (current) continue;
        const result = id === 's6_queue' ? 'na' : 'pass';
        await page.locator('.check-item[data-check-id="' + id + '"] [data-result="' + result + '"]').click();
        await page.waitForFunction(([itemId, wanted]) => {
          const el = document.querySelector('.check-item[data-check-id="' + itemId + '"]');
          return el && el.dataset.result === wanted;
        }, [id, result]);
      }
      await waitUntil(async () => (await txt(page.locator('.bp-label strong'))) === '100%', 'checklist 100%');
      const stats = await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0];
        return window.Caranthir.Store.getStats(p);
      });
      ok(stats.answered === 40 && stats.pass === 38 && stats.fail === 1 && stats.na === 1, 'Stats should be 38 pass, 1 fail, 1 na (got ' + JSON.stringify(stats) + ')');
      includes(await txt(page.locator('.overview-stats')), '38 PASSED');
      includes(await txt(page.locator('.overview-stats')), '1 FAILED');
      includes(await txt(page.locator('.overview-stats')), '1 N/A');
      includes(await txt(page.locator('.overview-stats')), '0 NOT CHECKED');
      ok((await page.locator('.jump-chip[data-tone="fail"]').count()) === 1, 'One failing group is flagged in jump chips');
    });

    await step('Mobile field flow', 'Sign-off blocks on unaccepted open issues, then on critical open issues', async () => {
      await openTab(page, 'signoff');
      includes(await txt(page.locator('.notice-warn')), 'Measured results are NOT READY.');
      ok((await page.locator('.accept-check').count()) === 1, 'One open major issue can be accepted');
      ok((await page.locator('#signoff-result-ack').count()) === 1, 'NOT READY result confirmation is shown');
      ok((await page.locator('.accept-check').isChecked()) === false, 'Acceptance box starts unchecked');
      await page.locator('#signoff-typed').fill('Jordan Ellis');
      await page.locator('#signoff-customer').fill('Acme Cold Storage');
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('#signoff-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#signoff-error')), 'Accept or resolve every open issue before signing');
      includes(await txt(page.locator('#signoff-error')), '1 open issue is not accepted');
      ok((await storedProject(page)).signoff === null, 'No sign-off stored on a failed attempt');
      await screenshot('06-signoff-blocked');
    });

    await step('Mobile field flow', 'Add a critical issue and confirm sign-off is blocked until it is resolved', async () => {
      await openTab(page, 'issues');
      await page.locator('.panel-action [data-action="add-issue"]').click();
      await page.locator('#issue-form').waitFor();
      await page.locator('#issue-title').fill('Emergency stop button loose');
      await page.locator('#issue-severity').selectOption('critical');
      await page.locator('#issue-owner').fill('Priya Nair');
      await page.locator('#issue-description').fill('Rear E-stop button turns in its housing. Stop still triggers, but the button is not secure.');
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 2, 'critical issue added');
      await openTab(page, 'signoff');
      includes(await txt(page.locator('.notice-bad')), 'critical issue is still open');
      includes(await txt(page.locator('.notice-bad')), 'cannot be accepted');
      ok((await page.locator('.accept-check').count()) === 1, 'Only non-critical issue has an acceptance checkbox');
      ok((await page.locator('.accept-row.is-blocked').count()) === 1, 'Critical issue is listed as blocked');
      await page.locator('#signoff-typed').fill('Jordan Ellis');
      await page.locator('.accept-check').check();
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('#signoff-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#signoff-error')), 'Resolve every critical issue before sign-off');
      ok((await storedProject(page)).signoff === null, 'Critical issue prevents sign-off');
      await screenshot('07-critical-block');
      await openTab(page, 'issues');
      const critical = page.locator('.issue-card', { hasText: 'Emergency stop button loose' });
      await critical.locator('[data-action="resolve-issue"]').click();
      await waitUntil(async () => (await txt(page.locator('.issue-card', { hasText: 'Emergency stop button loose' }).locator('.status-pill'))) === 'Resolved', 'critical issue resolved');
    });

    await step('Mobile field flow', 'Sign-off requires a drawn signature, then records acceptance and persists', async () => {
      await openTab(page, 'signoff');
      includes(await txt(page.locator('.notice-warn')), 'Measured results are NOT READY.');
      await page.locator('#signoff-typed').fill('Jordan Ellis');
      await page.locator('#signoff-customer').fill('Acme Cold Storage');
      await page.locator('.accept-check').check();
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('#signoff-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#signoff-error')), 'Draw your signature in the box.');
      ok((await page.locator('.signature-pad').getAttribute('class')).includes('is-error'), 'Signature pad is marked as missing');
      await drawSignature(page);
      ok((await page.locator('#signoff-result-ack').count()) === 1, 'NOT READY result confirmation is shown before signing');
      await page.locator('#signoff-result-ack').check();
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor({ state: 'visible' });
      includes(await txt(page.locator('.signed-head-copy h3')), 'Signed with measured results not ready');
      includes(await txt(page.locator('.signed-head-copy')), 'Jordan Ellis');
      const todayLabel = await page.evaluate(() => window.Caranthir.fmtDate(window.Caranthir.todayISO()));
      includes(await txt(page.locator('.signed-facts')), todayLabel);
      ok((await page.locator('.signature-image img').getAttribute('src')).startsWith('data:image/png;base64,'), 'Signature image is stored and shown');
      includes(await txt(page.locator('.accepted-box')), 'Ramp at Bay 3 exceeds gradient limit');
      includes(await txt(page.locator('.accepted-box')), 'Major');
      ok(!(await txt(page.locator('.accepted-box'))).includes('Emergency stop button loose'), 'Resolved critical issue is not in accepted list');
      ok((await page.locator('.tabs a[href$="/signoff"] .tab-dot').count()) === 1, 'Signed dot is shown on the Sign-off tab');
      const project = await storedProject(page);
      ok(project.signoff && project.signoff.typedName === 'Jordan Ellis' && project.signoff.acceptedIssueIds.length === 1 && project.signoff.acceptedIssueIds[0] === autoIssueId, 'Sign-off data saved with accepted issue');
      ok(await page.evaluate(() => window.Caranthir.Store.isSignoffCurrent(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0])), 'Fingerprint matches current data');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'Signed - results not ready');
      await screenshot('08-signed');
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.signed-card').waitFor({ state: 'visible' });
      includes(await txt(page.locator('.signed-facts')), 'Jordan Ellis');
      ok((await page.locator('.signature-image img').getAttribute('src')).startsWith('data:image/png;base64,'), 'Signature persists after reload');
    });

    await step('Mobile field flow', 'Edit after signing marks the signature out of date; re-signing makes it current again', async () => {
      fingerprintBefore = (await storedProject(page)).signoff.fingerprint;
      await openTab(page, 'settings');
      await page.locator('.setting-card[data-setting-id="max_speed"] [data-action="edit-setting"]').click();
      await page.locator('#setting-form').waitFor();
      await page.locator('#setting-value').fill('1.2');
      await page.locator('#setting-note').fill('Raised to 1.2 m/s after the final walkthrough.');
      await page.locator('#setting-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.band-eyebrow .status-chip'))).includes('Signature out of date'), 'stale status');
      ok((await page.locator('.tabs a[href$="/signoff"] .tab-dot.is-warn').count()) === 1, 'Warning dot is shown on the Sign-off tab');
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isDisabled(), 'PDF export is disabled while the signature is stale');
      includes(await txt(page.locator('.ready-list')), 'Signature is out of date');
      await openTab(page, 'signoff');
      const staleNotice = page.locator('.notice-warn', { hasText: 'Signature out of date.' });
      includes(await txt(staleNotice), 'Signature out of date.');
      includes(await txt(staleNotice), 'sign again');
      includes(await txt(page.locator('.notice-warn', { hasText: 'Measured results are NOT READY.' })), 'Measured results are NOT READY.');
      ok((await page.locator('#signoff-typed').inputValue()) === 'Jordan Ellis', 'Typed name is prefilled for re-signing');
      ok((await page.locator('.accept-check').isChecked()) === true, 'Previous acceptance is preserved for re-signing');
      ok((await page.locator('#signoff-result-ack').count()) === 1, 'NOT READY result confirmation is required again for re-signing');
      await page.locator('#signoff-result-ack').check();
      await drawSignature(page);
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor({ state: 'visible' });
      const project = await storedProject(page);
      ok(project.signoff.fingerprint !== fingerprintBefore, 'Re-signing creates a new fingerprint');
      ok(await page.evaluate(() => window.Caranthir.Store.isSignoffCurrent(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0])), 'New signature matches current data');
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'PDF export is enabled again');
      const rows = await page.locator('.ready-row').evaluateAll((els) => els.map((el) => el.dataset.state));
      ok(rows.length === 4 && rows.every((r) => r === 'ok'), 'All four export readiness rows are ok (got ' + JSON.stringify(rows) + ')');
      await screenshot('09-export-ready');
    });

    await step('Mobile field flow', 'Export PDF: download, pages, content, signature and forbidden-word check', async () => {
      const file = path.join(OUT, 'new-project-final.pdf');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), file);
      includes(name, 'Caranthir-Handover-acme-cold-storage-hx-200-0042-');
      ok(name.endsWith('.pdf'), 'PDF filename ends with .pdf');
      const pdf = await readPdf(file);
      console.log('      PDF: ' + name + ', ' + pdf.pages + ' pages, ' + fs.statSync(file).size + ' bytes');
      ok(pdf.pages >= 7, 'PDF has at least 7 pages; got ' + pdf.pages);
      for (const term of ['Caranthir Handover Report', 'Acme Cold Storage', 'Bay 4, Coventry', 'HX-200-0042', 'Haulix H200', 'Priya Nair', 'Commissioning checklist', 'Issues log', 'Settings record', 'Customer sign-off', 'Jordan Ellis', 'Ramp at Bay 3 exceeds gradient limit', 'Emergency stop button loose', 'Resolved', '1.2 m/s', 'Raised to 1.2 m/s after the final walkthrough.', 'Change history', 'Record fingerprint']) {
        includes(pdf.text, term, 'PDF text');
      }
      matches(pdf.text, /accepted at sign-off/i, 'PDF accepted-at-sign-off marker');
      for (const term of ['40 of 40 checks answered', '38 passed', '1 failed', '1 not applicable', 'ACME-AMR', 'Emergency stop button loose']) includes(pdf.text, term, 'PDF text');
      ok(forbidden(pdf.text).length === 0, 'PDF text has no forbidden words: ' + forbidden(pdf.text).join(', '));
      ok(fs.statSync(file).size > 50000, 'PDF is a real non-trivial file');
      ok(!/not signed/i.test(pdf.text), 'PDF is not marked unsigned');
    });

    await step('Mobile field flow', 'Export JSON backup and verify it contains the whole project', async () => {
      const file = path.join(OUT, 'new-project-final.json');
      const name = await downloadClick(page, page.locator('[data-action="export-json"]'), file);
      includes(name, 'Caranthir-backup-acme-cold-storage-hx-200-0042-');
      ok(name.endsWith('.json'), 'JSON filename ends with .json');
      const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
      ok(backup.format === 'robotops-handover-project' && backup.version === 1, 'Backup has format and version');
      ok(!!backup.exportedAt && !!backup.project, 'Backup has timestamp and project');
      const p = backup.project;
      ok(p.id === projectId && p.customer === 'Acme Cold Storage' && p.serial === 'HX-200-0042', 'Backup project fields');
      ok(Object.keys(p.checklist).length === 40, 'Backup has all 40 checks');
      ok(p.issues.length === 2, 'Backup has both issues');
      ok(p.settings.max_speed.value === '1.2' && p.settings.max_speed.history.length === 2, 'Backup has settings and history');
      ok(!!p.signoff && p.signoff.typedName === 'Jordan Ellis' && p.signoff.acceptedIssueIds.length === 1, 'Backup has signature and acceptance');
      ok(p.signoff.signature.startsWith('data:image/png;base64,'), 'Backup has signature image');
      ok(p.checklist.s1_ramps.photo.data.startsWith('data:image/jpeg;base64,'), 'Backup has checklist photo');
      ok(p.issues[0].photo || p.issues[1].photo, 'Backup has issue photo');
      console.log('      JSON: ' + name + ', ' + fs.statSync(file).size + ' bytes');
    });

    await step('Mobile field flow', 'No unexpected browser dialogs, console errors or page errors in the whole flow', async () => {
      ok(errors.length === 0, 'Browser errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 2: Demo project, PDF, desktop layout, delete
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);

    await step('Demo and desktop', 'Load demo project: complete, signed, with 3 issues and 8 settings', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      includes(await txt(page.locator('.bp-label')), '100% of checklist complete');
      includes(await txt(page.locator('.bp-label')), '40 of 40 answered');
      includes(await txt(page.locator('.bp-label')), '38 pass');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'Signed - ready to export');
      includes(await txt(page.locator('.band-title h1')), 'Northwind Furniture');
      includes(await txt(page.locator('.band-meta')), 'FF5-02417');
      ok((await page.locator('.check-item[data-result="fail"]').count()) === 1, 'Demo has one failed check');
      ok((await page.locator('.check-item[data-result="na"]').count()) === 1, 'Demo has one N/A check');
      ok((await page.locator('.check-item .photo-replace img').count()) === 2, 'Demo has two checklist photos');
      const p = await storedProject(page);
      ok(p.issues.length === 3 && p.issues.filter((i) => i.status !== 'resolved').length === 2, 'Demo has 3 issues, 2 open');
      ok(p.settings.max_speed.value === '1.2' && p.settings.max_speed.history.length === 1, 'Demo has max speed history');
      ok(p.signoff && p.signoff.typedName === 'Daniel Whitmore' && p.signoff.acceptedIssueIds.length === 2, 'Demo has signature accepting 2 issues');
      ok(await page.evaluate(() => window.Caranthir.Store.isSignoffCurrent(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0])), 'Demo signature is current');
      await page.screenshot({ path: path.join(OUT, 'e2e-demo-desktop.png') });
    });

    await step('Demo and desktop', 'Demo PDF download and content (cover, checklist, issues, settings, signature)', async () => {
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'Demo PDF export is enabled');
      const file = path.join(OUT, 'demo-final.pdf');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), file);
      includes(name, 'Caranthir-Handover-northwind-furniture-ff5-02417-');
      const pdf = await readPdf(file);
      fs.writeFileSync(path.join(OUT, 'demo-final-pdf.txt'), pdf.text);
      console.log('      PDF: ' + name + ', ' + pdf.pages + ' pages, ' + fs.statSync(file).size + ' bytes');
      ok(pdf.pages >= 7, 'Demo PDF has at least 7 pages, got ' + pdf.pages);
      for (const term of ['Caranthir Handover Report', 'Northwind Furniture', 'Despatch Hall B, Leeds', 'Fetch Freight 500', 'FF5-02417', 'Maya Okafor', 'Daniel Whitmore', 'Commissioning checklist', 'Issues log', 'Settings record', 'Customer sign-off', 'Charging dock contacts misaligned by 12 mm', 'AP-3 link drops for 4 s near the dock', 'Crossing B floor tape lifting at corner', 'NW-DESPATCH-ROBOT', 'Dock shroud refit booked for 22 Dec', 'Manual docking procedure stays in place', 'Change history', 'Record fingerprint']) {
        includes(pdf.text, term, 'Demo PDF text');
      }
      matches(pdf.text, /accepted at sign-off/i, 'Accepted-at-sign-off badge');
      ok(forbidden(pdf.text).length === 0, 'Demo PDF has no forbidden words');
      ok((pdf.text.match(/Page \d+ of \d+/g) || []).length >= pdf.pages, 'Every page has a Page X of Y footer');
      includes(pdf.text, 'Page 1 of ' + pdf.pages);
    });

    await step('Demo and desktop', 'Reload keeps the demo project and all screens', async () => {
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.tabs').waitFor();
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'Export stays enabled after reload');
      await openTab(page, 'issues');
      ok((await page.locator('.issue-card').count()) === 3, '3 issues after reload');
      await openTab(page, 'settings');
      ok((await page.locator('.setting-card').count()) === 8, '8 setting cards after reload');
      await openTab(page, 'signoff');
      await page.locator('.signed-card').waitFor();
      includes(await txt(page.locator('.signed-card')), 'Daniel Whitmore');
    });

    await step('Demo and desktop', 'Project details can be edited, and that marks the demo signature out of date', async () => {
      await page.locator('.band-edit').click();
      await page.locator('#project-form').waitFor();
      includes(await txt(page.locator('#project-form .modal-body')), 'already has a signature');
      await page.locator('#pf-site').fill('Despatch Hall B, Leeds (Unit 2)');
      await page.locator('#project-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.band-site'))).includes('Unit 2'), 'site updated');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'Signature out of date');
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isDisabled(), 'Export disabled after project edit');
      await openTab(page, 'signoff');
      includes(await txt(page.locator('.notice-warn')), 'Signature out of date.');
      ok((await page.locator('#signoff-form').count()) === 1, 'Re-sign form is shown');
    });

    await step('Demo and desktop', 'Delete project: cancel keeps it, confirm removes it from the projects list', async () => {
      await gotoProjects(page);
      await page.locator('.project-card').first().waitFor();
      includes(await txt(page.locator('.project-card').first()), 'Northwind Furniture');
      includes(await txt(page.locator('.project-card').first()), '100% of checks complete');
      await page.locator('.project-card .pc-delete').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'Delete this project?');
      await page.locator('.modal-actions button', { hasText: 'Keep project' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await page.locator('.project-card').count()) === 1, 'Cancel kept the project');
      await page.locator('.project-card .pc-delete').click();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await page.locator('.empty-projects').waitFor();
      ok((await page.locator('.project-card').count()) === 0, 'Project removed');
      ok((await stored(page)).projects.length === 0, 'localStorage is empty');
      includes(await txt(page.locator('.empty-projects')), 'No site projects yet');
    });

    await step('Demo and desktop', 'No unexpected browser dialogs, console errors or page errors', async () => {
      ok(errors.length === 0, 'Browser errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 3: Backup import on a fresh device, conflict handling, offline
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const backupFile = path.join(OUT, 'new-project-final.json');
    const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    const importedId = backup.project.id;

    await step('Backup, import and offline', 'Fresh browser context starts empty and imports the JSON backup from the Projects screen', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.locator('.empty-projects').waitFor();
      ok((await stored(page)).projects.length === 0, 'Fresh context has no projects');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(backupFile);
      await page.waitForURL(new RegExp('#\\/p\\/' + importedId + '\\/checklist$'));
      await page.locator('.check-item').first().waitFor();
      includes(await txt(page.locator('.band-title h1')), 'Acme Cold Storage');
      includes(await txt(page.locator('.band-site')), 'Bay 4, Coventry');
      includes(await txt(page.locator('.bp-label')), '100% of checklist complete');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'Signed - results not ready');
      ok((await page.locator('.check-item[data-result="fail"]').count()) === 1, 'Imported failed check present');
      ok((await page.locator('.check-item .photo-replace img').count()) === 1, 'Imported checklist photo present');
      const project = await storedProject(page);
      ok(project.id === importedId && project.signoff.typedName === 'Jordan Ellis' && project.signoff.fingerprint === backup.project.signoff.fingerprint, 'Imported project and signature match backup');
      ok(project.issues.length === 2 && project.settings.max_speed.value === '1.2', 'Imported issues and settings present');
      includes(await txt(page.locator('.toast-root')), 'Backup imported');
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.check-item').first().waitFor();
      includes(await txt(page.locator('.band-title h1')), 'Acme Cold Storage');
      const after = await storedProject(page);
      ok(after.signoff && after.signoff.signature === backup.project.signoff.signature, 'Imported signature survives reload');
      ok(await page.evaluate(() => window.Caranthir.Store.isSignoffCurrent(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0])), 'Imported signature is current');
    });

    await step('Backup, import and offline', 'Importing the same backup again asks before replacing; both cancel and replace work', async () => {
      await openTab(page, 'export');
      let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import-json"]').click()]);
      await chooser.setFiles(backupFile);
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'Replace the existing project?');
      includes(await txt(page.locator('.modal')), 'Acme Cold Storage');
      const countBefore = (await stored(page)).projects.length;
      await page.locator('.modal-actions button', { hasText: 'Keep existing' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await stored(page)).projects.length === countBefore && countBefore === 1, 'Cancel kept one project');
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import-json"]').click()]);
      await chooser.setFiles(backupFile);
      await page.locator('.modal [data-confirm-ok]').waitFor();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('Backup imported'), 'replace import toast');
      await page.waitForURL(new RegExp('#\\/p\\/' + importedId + '\\/checklist$'));
      const state = await stored(page);
      ok(state.projects.length === 1, 'Replace keeps exactly one project');
      ok(state.projects[0].signoff.fingerprint === backup.project.signoff.fingerprint, 'Replaced project matches backup');
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'Imported project can export PDF');
    });

    await step('Backup, import and offline', 'Invalid JSON and wrong-format files show clear errors without changing data', async () => {
      await openTab(page, 'export');
      const badJson = path.join(OUT, 'bad.json');
      const wrongJson = path.join(OUT, 'wrong.json');
      fs.writeFileSync(badJson, '{ this is not json');
      fs.writeFileSync(wrongJson, JSON.stringify({ hello: 'world' }));
      let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import-json"]').click()]);
      await chooser.setFiles(badJson);
      await page.locator('.modal').waitFor();
      includes(await txt(page.locator('.modal')), 'Import failed');
      includes(await txt(page.locator('.modal')), 'This file is not valid JSON.');
      await page.locator('.modal [data-action="close-modal"]').last().click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import-json"]').click()]);
      await chooser.setFiles(wrongJson);
      await page.locator('.modal').waitFor();
      includes(await txt(page.locator('.modal')), 'Import failed');
      includes(await txt(page.locator('.modal')), 'The backup is missing:');
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await stored(page)).projects.length === 1, 'Data unchanged after bad imports');
    });

    await step('Backup, import and offline', 'Service worker caches the full app and jsPDF; app reloads and exports PDF while offline', async () => {
      const swVersion = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
      const cacheKeys = await page.evaluate(async (version) => {
        await navigator.serviceWorker.ready;
        for (let i = 0; i < 60; i += 1) {
          const cache = await caches.open(version);
          const keys = (await cache.keys()).map((r) => r.url);
          if (keys.length >= 14 && keys.some((u) => u.includes('jspdf.umd.min.js'))) return keys;
          await new Promise((r) => setTimeout(r, 250));
        }
        return [];
      }, swVersion);
      ok(cacheKeys.length >= 14, 'Offline cache has the app shell and jsPDF (keys: ' + cacheKeys.length + ')');
      ok(cacheKeys.some((u) => u.includes('jspdf.umd.min.js')), 'jsPDF is in the offline cache');
      for (const asset of ['index.html', 'styles.css', 'js/app.js', 'js/store.js', 'js/pdf.js', 'js/core.js', 'js/demo-assets.js', 'manifest.webmanifest']) {
        ok(cacheKeys.some((u) => u.endsWith(asset)), 'Cache contains ' + asset);
      }
      await page.evaluate(() => navigator.serviceWorker.ready);
      const controlled = await waitUntil(async () => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page', 8000);
      ok(controlled, 'Service worker is controlling');
      await page.waitForFunction(() => !!(window.jspdf && window.jspdf.jsPDF), null, { timeout: 20000 });
      await ctx.setOffline(true);
      try {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.locator('.tabs').waitFor({ state: 'visible', timeout: 10000 });
        includes(await txt(page.locator('.band-title h1')), 'Acme Cold Storage');
        includes(await txt(page.locator('.bp-label')), '100% of checklist complete');
        ok(await page.locator('#export-pdf-btn').isEnabled(), 'Export is enabled offline');
        const file = path.join(OUT, 'imported-offline.pdf');
        const name = await downloadClick(page, page.locator('#export-pdf-btn'), file);
        ok(name.endsWith('.pdf'), 'Offline PDF download name');
        const pdf = await readPdf(file);
        ok(pdf.pages >= 7, 'Offline PDF has at least 7 pages, got ' + pdf.pages);
        includes(pdf.text, 'Acme Cold Storage', 'Offline PDF text');
        includes(pdf.text, 'Jordan Ellis', 'Offline PDF signature name');
        console.log('      offline PDF: ' + pdf.pages + ' pages, ' + fs.statSync(file).size + ' bytes');
      } finally {
        await ctx.setOffline(false);
      }
    });

    await step('Backup, import and offline', 'Only offline-related network notices, no page errors or native dialogs', async () => {
      const pageErrors = errors.filter((e) => !e.startsWith('console:'));
      ok(pageErrors.length === 0, 'Page/dialog errors: ' + pageErrors.join(' | '));
      const unexpectedConsole = errors.filter((e) => e.startsWith('console:') && !/ERR_INTERNET_DISCONNECTED|Failed to load resource|net::ERR/i.test(e));
      ok(unexpectedConsole.length === 0, 'Unexpected console errors: ' + unexpectedConsole.join(' | '));
      if (errors.length) console.log('      (offline-related console notices: ' + errors.length + ')');
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 4: Storage blocked and storage full
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);

    await step('Storage limits', 'Blocked localStorage: clear warning, app still usable in memory, data not promised', async () => {
      await page.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new DOMException('Storage blocked for test', 'SecurityError'); };
      });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.locator('.landing').waitFor();
      await page.locator('#storage-banner').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#storage-banner')), 'Local storage is blocked in this browser');
      includes(await txt(page.locator('#storage-banner')), 'lost on reload');
      includes(await txt(page.locator('#save-state')), 'Not saved');
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      includes(await txt(page.locator('.band-title h1')), 'Northwind Furniture');
      includes(await txt(page.locator('.bp-label')), '100% of checklist complete');
      includes(await txt(page.locator('#storage-banner')), 'Local storage is blocked');
      await page.locator('.tabs a[href$="/export"]').click();
      await page.locator('#export-pdf-btn').waitFor();
      await page.waitForTimeout(200);
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'In-memory project can still be exported in this tab');
      const file = path.join(OUT, 'blocked-storage.pdf');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), file);
      ok(name.endsWith('.pdf'), 'PDF export works in memory even when localStorage is blocked');
      const pdf = await readPdf(file);
      ok(pdf.pages >= 7, 'In-memory PDF has pages');
      includes(pdf.text, 'Northwind Furniture');
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('#storage-banner').waitFor({ state: 'visible' });
      await page.locator('.empty-projects').waitFor();
      ok((await page.locator('.project-card').count()) === 0, 'With storage blocked, reload loses in-memory data as warned');
      const pageErrors = errors.filter((e) => !e.startsWith('console:'));
      ok(pageErrors.length === 0, 'No page errors when storage is blocked: ' + pageErrors.join(' | '));
    });
    await ctx.close();
  }
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);

    await step('Storage limits', 'Storage full during photo add: photo is rolled back, error shown, previous data intact', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#pf-customer').waitFor();
      await page.locator('#pf-customer').fill('Quota Test Ltd');
      await page.locator('#pf-site').fill('Test Bay');
      await page.locator('#pf-robotModel').fill('Tug 10');
      await page.locator('#pf-serial').fill('TUG-10-01');
      await page.locator('#pf-date').fill('2026-12-20');
      await page.locator('#pf-engineer').fill('Test Engineer');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await page.locator('.check-item[data-check-id="s1_floor"] [data-result="pass"]').click();
      await waitUntil(async () => (await page.locator('.bp-label strong').innerText()) === '3%', 'progress before quota test');
      const baseline = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('robotops.handover.v1'))).length);
      await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        window.__restoreSetItem = function () { Storage.prototype.setItem = original; };
        Storage.prototype.setItem = function (key, value) {
          if (key === 'robotops.handover.v1' && String(value).length > window.__quotaLimit) {
            throw new DOMException('Storage full for test', 'QuotaExceededError');
          }
          return original.call(this, key, value);
        };
      });
      await page.evaluate((limit) => { window.__quotaLimit = limit; }, baseline + 5000);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.check-item[data-check-id="s1_floor"] [data-action="pick-photo"]').click()]);
      await chooser.setFiles(PHOTO);
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('Photo not saved'), 'photo quota toast', 7000);
      const card = page.locator('.check-item[data-check-id="s1_floor"]');
      ok((await card.locator('.photo-replace').count()) === 0, 'Photo was rolled back in the UI');
      ok((await card.locator('[data-action="pick-photo"]').count()) === 1, 'Add photo control is back');
      const project = await storedProject(page);
      ok(project.checklist.s1_floor.photo === null, 'Photo was rolled back in storage');
      ok(project.checklist.s1_floor.result === 'pass', 'Existing check result intact after failed photo add');
      includes(await txt(page.locator('#save-state')), 'Saved');
      await page.evaluate(() => { if (window.__restoreSetItem) window.__restoreSetItem(); });
      const pageErrors = errors.filter((e) => !e.startsWith('console:'));
      ok(pageErrors.length === 0, 'No page errors on quota failure: ' + pageErrors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 5: Checklist filter on demo, backup all, guards
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const allFile = path.join(OUT, 'all-projects.json');
    let demoId = '';
    let newId = '';
    const storedById = async (pid) => (await stored(page)).projects.find((p) => p.id === pid);

    await step('Filter, full backup and guards', 'Checklist filter on the signed demo: Failed, jump chip, To do empty state and Show all', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      demoId = (await storedProject(page)).id;
      includes(await txt(page.locator('.filter-btn[data-filter="all"]')), 'All 40');
      includes(await txt(page.locator('.filter-btn[data-filter="todo"]')), 'To do 0');
      includes(await txt(page.locator('.filter-btn[data-filter="failed"]')), 'Failed 1');
      ok((await page.locator('.check-item').count()) === 40, 'All filter shows all 40 checks');
      await page.locator('.filter-btn[data-filter="failed"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 1, 'Failed filter shows one check');
      ok((await page.locator('.check-item').first().getAttribute('data-check-id')) === 's5_contacts', 'Failed filter shows check S5.3');
      ok((await page.locator('.check-group').count()) === 1, 'Failed filter hides the other six groups');
      includes(await txt(page.locator('.check-filter-note')), 'Showing failed checks only.');
      await page.locator('.jump-chip[data-group="site"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 40, 'jump chip restores all checks');
      ok((await page.locator('.filter-btn[data-filter="all"]').getAttribute('aria-pressed')) === 'true', 'All filter is pressed after jump');
      includes(await txt(page.locator('.check-filter-note')), 'Showing all 40 checks.');
      await page.locator('.filter-btn[data-filter="todo"]').click();
      await page.locator('.check-empty').waitFor();
      includes(await txt(page.locator('.check-empty')), 'Nothing left to check');
      ok((await page.locator('.check-item').count()) === 0, 'To do filter hides answered checks');
      includes(await txt(page.locator('.overview-stats')), '38 PASSED');
      await page.locator('.check-empty [data-action="set-check-filter"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 40, 'Show all checks restores 40 checks');
    });

    await step('Filter, full backup and guards', 'New project shows no backup yet; a single JSON backup records the last backup date', async () => {
      await gotoProjects(page);
      ok((await page.locator('.project-card').count()) === 1, 'One project before adding another');
      await page.locator('.section-actions [data-action="new-project"]').click();
      await page.locator('#project-form').waitFor();
      await page.locator('#pf-customer').fill('Bramble Logistics');
      await page.locator('#pf-site').fill('Dock 3, Hull');
      await page.locator('#pf-robotModel').fill('Fetch Freight 500');
      await page.locator('#pf-serial').fill('FF5-03111');
      await page.locator('#pf-engineer').fill('Maya Okafor');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      newId = (await storedProject(page)).id;
      ok(newId !== demoId, 'New project has its own ID');
      await openTab(page, 'export');
      await page.locator('.backup-status').waitFor();
      includes(await txt(page.locator('.backup-status')), 'No JSON backup downloaded yet for this project.');
      const singleFile = path.join(OUT, 'bramble-single.json');
      const singleName = await downloadClick(page, page.locator('[data-action="export-json"]'), singleFile);
      includes(singleName, 'Caranthir-backup-bramble-logistics-ff5-03111-');
      await waitUntil(async () => (await txt(page.locator('.backup-status'))).includes('Last JSON backup:'), 'last backup line after single export');
      const single = JSON.parse(fs.readFileSync(singleFile, 'utf8'));
      ok(single.format === 'robotops-handover-project' && single.version === 1, 'Single backup format is unchanged');
      ok(typeof single.project.lastBackupAt === 'string' && single.project.lastBackupAt.length > 10, 'Single backup file records lastBackupAt');
      const state = await stored(page);
      ok(state.projects.find((p) => p.id === newId).lastBackupAt === single.project.lastBackupAt, 'Stored project keeps the backup date');
      ok(state.projects.find((p) => p.id === demoId).lastBackupAt === null, 'Demo project is not marked as backed up by another project backup');
    });

    await step('Filter, full backup and guards', 'Back up all downloads one file with both projects and marks both as backed up', async () => {
      await gotoProjects(page);
      await page.locator('.project-card').first().waitFor();
      ok((await page.locator('.project-card').count()) === 2, 'Two projects on the device');
      const name = await downloadClick(page, page.locator('[data-action="export-all-json"]'), allFile);
      includes(name, 'Caranthir-all-projects-');
      ok(name.endsWith('.json'), 'All-project backup is a JSON file');
      const payload = JSON.parse(fs.readFileSync(allFile, 'utf8'));
      ok(payload.format === 'robotops-handover-backup' && payload.version === 1, 'All-project backup format and version');
      ok(Array.isArray(payload.projects) && payload.projects.length === 2, 'All-project backup has two projects');
      ok(!!payload.exportedAt && !!payload.appVersion, 'All-project backup has timestamp and app version');
      const demo = payload.projects.find((p) => p.id === demoId);
      const fresh = payload.projects.find((p) => p.id === newId);
      ok(demo && demo.customer === 'Northwind Furniture' && demo.signoff.typedName === 'Daniel Whitmore', 'Demo project is complete in the file');
      ok(demo.signoff.signature.startsWith('data:image/png;base64,'), 'Demo signature is in the file');
      ok(fresh && fresh.customer === 'Bramble Logistics' && fresh.checklist.s1_floor.result === null, 'New project is in the file');
      ok(typeof demo.lastBackupAt === 'string' && typeof fresh.lastBackupAt === 'string' && demo.lastBackupAt === fresh.lastBackupAt, 'Both projects share the backup date');
      includes(await txt(page.locator('.toast-root')), 'Backup of 2 projects downloaded.');
      const state = await stored(page);
      ok(state.projects.every((p) => typeof p.lastBackupAt === 'string'), 'Both stored projects are marked as backed up');
      await page.locator('.project-card[data-project-id="' + demoId + '"] .project-link').click();
      await page.waitForURL(new RegExp('#\\/p\\/' + demoId + '\\/checklist$'));
      await openTab(page, 'export');
      includes(await txt(page.locator('.backup-status')), 'Last JSON backup:');
    });

    await step('Filter, full backup and guards', 'Fresh device: all-project backup restores both projects, conflict prompt protects current data, bad bulk files are rejected', async () => {
      const errors2 = [];
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      const page2 = await ctx2.newPage();
      global.__page = page2;
      watch(page2, errors2);
      await page2.goto(BASE, { waitUntil: 'networkidle' });
      await page2.locator('.empty-projects').waitFor();
      let [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.empty-projects [data-action="import-json"]').click()]);
      await chooser.setFiles(allFile);
      await page2.locator('.project-card').first().waitFor();
      await waitUntil(async () => (await page2.locator('.project-card').count()) === 2, 'two projects restored');
      includes(await txt(page2.locator('.toast-root')), 'Backup imported. 2 projects restored.');
      let state = await stored(page2);
      ok(state.projects.length === 2, 'Fresh device stores both projects');
      const restoredDemo = state.projects.find((p) => p.id === demoId);
      const restoredNew = state.projects.find((p) => p.id === newId);
      ok(restoredDemo && restoredDemo.signoff.typedName === 'Daniel Whitmore', 'Demo restored with signature');
      ok(restoredNew && restoredNew.customer === 'Bramble Logistics', 'New project restored');
      ok(restoredDemo.signoff.signature.startsWith('data:image/png;base64,'), 'Restored demo keeps the signature image');
      ok(await page2.evaluate(() => window.Caranthir.Store.isSignoffCurrent(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects.find((p) => p.signoff))), 'Restored demo signature is current');
      includes(await txt(page2.locator('.project-grid')), 'Northwind Furniture');
      includes(await txt(page2.locator('.project-grid')), 'Bramble Logistics');
      await page2.reload({ waitUntil: 'networkidle' });
      await page2.locator('.project-card').first().waitFor();
      ok((await page2.locator('.project-card').count()) === 2, 'Both projects survive reload');
      const before = JSON.stringify((await stored(page2)).projects);
      [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(allFile);
      await page2.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page2.locator('.modal')), 'Replace existing projects?');
      includes(await txt(page2.locator('.modal')), 'Northwind Furniture');
      includes(await txt(page2.locator('.modal')), 'Bramble Logistics');
      includes(await txt(page2.locator('.modal')), 'Other projects on this device are kept.');
      await page2.locator('.modal-actions button', { hasText: 'Keep existing' }).click();
      await page2.locator('.modal').waitFor({ state: 'detached' });
      ok(JSON.stringify((await stored(page2)).projects) === before, 'Keep existing leaves both projects untouched');
      [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(allFile);
      await page2.locator('.modal [data-confirm-ok]').waitFor();
      await page2.locator('.modal [data-confirm-ok]').click();
      await page2.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page2.locator('.toast-root'))).includes('Backup imported. 2 projects restored.'), 'replace all toast');
      state = await stored(page2);
      ok(state.projects.length === 2 && state.projects.some((p) => p.id === demoId) && state.projects.some((p) => p.id === newId), 'Replace keeps exactly the two projects from the file');
      const emptyBulk = path.join(OUT, 'bulk-empty.json');
      const badBulk = path.join(OUT, 'bulk-bad-project.json');
      const newerBulk = path.join(OUT, 'bulk-newer.json');
      fs.writeFileSync(emptyBulk, JSON.stringify({ format: 'robotops-handover-backup', version: 1, projects: [] }));
      const validDemo = JSON.parse(fs.readFileSync(allFile, 'utf8')).projects.find((p) => p.id === demoId);
      fs.writeFileSync(badBulk, JSON.stringify({ format: 'robotops-handover-backup', version: 1, projects: [validDemo, { customer: 'Broken' }] }));
      fs.writeFileSync(newerBulk, JSON.stringify({ format: 'robotops-handover-backup', version: 2, projects: [validDemo] }));
      [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(emptyBulk);
      await page2.locator('.modal').waitFor();
      includes(await txt(page2.locator('.modal')), 'Import failed');
      includes(await txt(page2.locator('.modal')), 'This backup does not contain any projects.');
      await page2.locator('.modal-actions [data-action="close-modal"]').click();
      await page2.locator('.modal').waitFor({ state: 'detached' });
      [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(badBulk);
      await page2.locator('.modal').waitFor();
      includes(await txt(page2.locator('.modal')), 'Import failed');
      includes(await txt(page2.locator('.modal')), 'Project 2 in this backup: The backup is missing:');
      await page2.locator('.modal-actions [data-action="close-modal"]').click();
      await page2.locator('.modal').waitFor({ state: 'detached' });
      [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.hero-import-row [data-action="import-json"]').click()]);
      await chooser.setFiles(newerBulk);
      await page2.locator('.modal').waitFor();
      includes(await txt(page2.locator('.modal')), 'made with a newer version');
      await page2.locator('.modal-actions [data-action="close-modal"]').click();
      await page2.locator('.modal').waitFor({ state: 'detached' });
      ok((await stored(page2)).projects.length === 2, 'Bad bulk files do not change stored projects');
      ok(errors2.length === 0, 'Fresh-device errors: ' + errors2.join(' | '));
      await ctx2.close();
    });

    await step('Filter, full backup and guards', 'Issue linked to a failed check cannot be deleted until the check changes', async () => {
      await openTab(page, 'issues');
      let dockCard = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      await dockCard.waitFor();
      includes(await txt(dockCard.locator('.issue-link')), 'S5.3');
      ok((await page.locator('.issue-card').count()) === 3, 'Demo has three issues');
      await dockCard.locator('[data-action="delete-issue"]').click();
      await page.locator('.modal').waitFor();
      includes(await txt(page.locator('.modal')), 'This issue stays linked to a failed check');
      includes(await txt(page.locator('.modal')), 'S5.3');
      ok((await page.locator('.modal [data-confirm-ok]').count()) === 0, 'No delete confirmation is offered for a linked issue');
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await storedById(demoId)).issues.length === 3, 'Linked issue was not deleted');
      await openTab(page, 'checklist');
      await page.locator('.check-item[data-check-id="s5_contacts"] [data-result="pass"]').click();
      await waitUntil(async () => {
        const p = await storedById(demoId);
        const dock = p.issues.find((i) => i.title.indexOf('Charging dock contacts') === 0);
        return p.checklist.s5_contacts.result === 'pass' && dock.status === 'resolved';
      }, 'S5.3 pass resolves the linked issue');
      includes(await txt(page.locator('.band-eyebrow .status-chip')), 'Signature out of date');
      await openTab(page, 'issues');
      dockCard = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      await dockCard.locator('[data-action="delete-issue"]').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'Delete this issue?');
      await page.locator('.modal-actions button', { hasText: 'Keep issue' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await storedById(demoId)).issues.length === 3, 'Issue is still there after Keep issue');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 7: Checklist search, sign-off history, storage meter, backup due
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const storedProj = async () => (await stored(page)).projects[0];

    await step('Search and history', 'Checklist search finds checks by title and note text, works with the filter and clears', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await page.locator('#check-search').fill('dock');
      await waitUntil(async () => (await page.locator('.check-item').count()) === 3, 'three checks match dock');
      includes(await txt(page.locator('.check-filter-note')), '3 of 40 checks match "dock".');
      ok((await page.locator('.check-item[data-check-id="s5_dock"]').count()) === 1, 'Title match: S5.1 dock');
      ok((await page.locator('.check-item[data-check-id="s5_contacts"]').count()) === 1, 'Note match: S5.3 dock shroud');
      ok((await page.locator('.check-item[data-check-id="s2_survey"]').count()) === 1, 'Note match: S2.1 dock access point');
      ok((await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'check-search', 'Search keeps focus while typing');
      await page.locator('.filter-btn[data-filter="failed"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 1, 'failed filter + dock query shows one check');
      includes(await txt(page.locator('.check-filter-note')), '1 of 40 checks match "dock".');
      await page.locator('#check-search').fill('zzzz');
      await page.locator('.check-empty').waitFor();
      includes(await txt(page.locator('.check-empty')), 'No checks match');
      includes(await txt(page.locator('.check-empty')), 'zzzz');
      ok((await page.locator('.check-item').count()) === 0, 'No checks shown for zzzz');
      await page.locator('.check-empty [data-action="clear-check-search"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 1, 'clear search keeps the failed filter');
      ok((await page.locator('#check-search').inputValue()) === '', 'Search box is empty after clear');
      await page.locator('.filter-btn[data-filter="all"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 40, 'all checks back');
      await page.locator('#check-search').fill('dock');
      await waitUntil(async () => (await page.locator('.check-item').count()) === 3, 'search works again');
      await openTab(page, 'export');
      await openTab(page, 'checklist');
      ok((await page.locator('#check-search').inputValue()) === '', 'Search resets after leaving the checklist');
      ok((await page.locator('.check-item').count()) === 40, 'All checks shown after returning');
    });

    await step('Search and history', 'Backup due pill shows until a JSON backup is downloaded, then returns after a change', async () => {
      await gotoProjects(page);
      await page.locator('.project-card').first().waitFor();
      ok((await page.locator('.project-card .backup-pill').count()) === 1, 'Demo card shows Backup due');
      includes(await txt(page.locator('.project-card .backup-pill')), 'Backup due');
      await page.locator('.project-card .project-link').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await openTab(page, 'export');
      includes(await txt(page.locator('.backup-status')), 'No JSON backup downloaded yet for this project.');
      ok((await page.locator('.backup-status.is-due').count()) === 1, 'Backup status is marked due');
      const usage = await page.evaluate(() => window.Caranthir.Store.storageUsage());
      ok(usage.bytes > 5000 && usage.projects.length === 1 && usage.limit === 5242880, 'Storage usage is measured');
      includes(await txt(page.locator('.storage-card')), 'of about 5 MB');
      includes(await txt(page.locator('.storage-card')), 'This project uses');
      ok((await page.locator('.storage-card [role="progressbar"]').count()) === 1, 'Storage meter is shown');
      const barNow = Number(await page.locator('.storage-card [role="progressbar"]').getAttribute('aria-valuenow'));
      ok(barNow > 0 && barNow < 100, 'Storage meter value is sensible: ' + barNow);
      const jsonFile = path.join(OUT, 'history-backup.json');
      await downloadClick(page, page.locator('[data-action="export-json"]'), jsonFile);
      await waitUntil(async () => (await txt(page.locator('.backup-status'))).startsWith('Last JSON backup:'), 'backup line updated');
      ok(!(await txt(page.locator('.backup-status'))).includes('changed after that backup'), 'Fresh backup is not due');
      await gotoProjects(page);
      ok((await page.locator('.project-card .backup-pill').count()) === 0, 'No Backup due pill after a backup');
      await page.locator('.project-card .project-link').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await page.locator('.check-item[data-check-id="s1_floor"] [data-result="fail"]').click();
      await waitUntil(async () => (await storedProj()).checklist.s1_floor.result === 'fail', 'S1.1 failed');
      await openTab(page, 'export');
      includes(await txt(page.locator('.backup-status')), 'This project changed after that backup.');
      ok((await page.locator('.backup-status.is-due').count()) === 1, 'Status is due again after a change');
      await gotoProjects(page);
      includes(await txt(page.locator('.project-card .backup-pill')), 'Backup due');
    });

    await step('Search and history', 'Re-signing and clearing keep earlier sign-offs in the history', async () => {
      await page.locator('.project-card .project-link').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      let p = await storedProj();
      ok(Array.isArray(p.signoffHistory) && p.signoffHistory.length === 0, 'Fresh demo has no history');
      await openTab(page, 'signoff');
      await page.locator('#signoff-form').waitFor();
      includes(await txt(page.locator('.notice-warn')), 'Signature out of date.');
      ok((await page.locator('.signoff-history').count()) === 0, 'No history before the first re-sign');
      await page.locator('#signoff-typed').fill('Priya Shah');
      for (const cb of await page.locator('.accept-check').all()) { if (!(await cb.isChecked())) await cb.check(); }
      await drawSignature(page);
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor();
      p = await storedProj();
      ok(p.signoff.typedName === 'Priya Shah', 'New signature is current');
      ok(p.signoffHistory.length === 1 && p.signoffHistory[0].typedName === 'Daniel Whitmore', 'Previous sign-off is kept');
      ok(p.signoffHistory[0].reason === 'replaced' && p.signoffHistory[0].accepted.length === 2, 'History entry has reason and accepted issues');
      ok(typeof p.signoffHistory[0].signature === 'string' && p.signoffHistory[0].signature.startsWith('data:image/png;base64,'), 'History entry keeps the signature image');
      includes(await txt(page.locator('.signed-card .signoff-history summary')), 'Earlier sign-offs (1)');
      await page.locator('.signed-card .signoff-history summary').click();
      ok((await page.locator('.signed-card .signoff-history .history-sign img').count()) === 1, 'History shows the earlier signature image');
      includes(await txt(page.locator('.signed-card .signoff-history')), 'Daniel Whitmore');
      includes(await txt(page.locator('.signed-card .signoff-history')), 'Replaced by a newer sign-off');
      includes(await txt(page.locator('.signed-card .signoff-history')), 'Charging dock contacts misaligned');
      await page.locator('.signed-card [data-action="clear-signoff"]').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'earlier-sign-off record is kept');
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('#signoff-form').waitFor();
      p = await storedProj();
      ok(p.signoff === null && p.signoffHistory.length === 2, 'Clearing keeps the sign-off in history');
      ok(p.signoffHistory[1].typedName === 'Priya Shah' && p.signoffHistory[1].reason === 'cleared', 'Cleared sign-off is recorded');
      includes(await txt(page.locator('.signoff-history summary')), 'Earlier sign-offs (2)');
      await page.locator('.signoff-history summary').click();
      includes(await txt(page.locator('.signoff-history')), 'Cleared');
    });

    await step('Search and history', 'The exported PDF lists earlier sign-offs after a re-sign and a clear', async () => {
      await page.locator('#signoff-typed').fill('Priya Shah');
      for (const cb of await page.locator('.accept-check').all()) { if (!(await cb.isChecked())) await cb.check(); }
      await drawSignature(page);
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor();
      const p = await storedProj();
      ok(p.signoffHistory.length === 2, 'Two earlier sign-offs kept');
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'Export enabled after re-signing');
      const pdfFile = path.join(OUT, 'history.pdf');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), pdfFile);
      ok(name.endsWith('.pdf'), 'PDF name');
      const pdf = await readPdf(pdfFile);
      includes(pdf.text, 'Earlier sign-offs', 'PDF history heading');
      includes(pdf.text, 'Daniel Whitmore', 'PDF lists the first signer');
      includes(pdf.text, 'Replaced by a newer sign-off', 'PDF history reason');
      includes(pdf.text, 'Cleared', 'PDF history cleared entry');
      includes(pdf.text, 'Priya Shah', 'PDF current signer');
      ok(pdf.pages >= 7, 'PDF still has at least 7 pages: ' + pdf.pages);
      console.log('      history PDF: ' + pdf.pages + ' pages, ' + fs.statSync(pdfFile).size + ' bytes');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 8: Next unchecked check, undo for issues, import as a copy
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const storedProj = async () => (await stored(page)).projects[0];

    await step('Next check, undo and copy import', 'Next unchecked finds the first open check, clears filters and hides when all are answered', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#pf-customer').fill('Next Check Ltd');
      await page.locator('#pf-site').fill('Unit 9, Derby');
      await page.locator('#pf-robotModel').fill('Tug T300');
      await page.locator('#pf-serial').fill('TT-300-0009');
      await page.locator('#pf-date').fill('2026-12-21');
      await page.locator('#pf-engineer').fill('Sam Reed');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      includes(await txt(page.locator('.next-check-btn')), 'Next unchecked check');
      includes(await txt(page.locator('.next-check-ref')), 'S1.1');
      await page.locator('.filter-btn[data-filter="failed"]').click();
      await waitUntil(async () => (await page.locator('.check-item').count()) === 0, 'failed filter hides all checks');
      await page.locator('.next-check-btn').click();
      await waitUntil(async () => (await page.locator('.check-item[data-check-id="s1_floor"]').count()) === 1, 'next check resets the filter');
      ok((await page.locator('.check-item[data-check-id="s1_floor"].is-next').count()) === 1, 'Next check is highlighted');
      ok((await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-result'))) === 'pass', 'Pass button of the next check has focus');
      ok((await page.locator('.filter-btn[data-filter="all"].is-active').count()) === 1, 'Filter is back on All');
      await page.locator('.check-item[data-check-id="s1_floor"] [data-result="pass"]').click();
      await waitUntil(async () => (await storedProj()).checklist.s1_floor.result === 'pass', 'S1.1 answered');
      includes(await txt(page.locator('.next-check-ref')), 'S1.2');
      await page.locator('#check-search').fill('zzzz');
      await page.locator('.check-empty').waitFor();
      await page.locator('.next-check-btn').click();
      await waitUntil(async () => (await page.locator('.check-item[data-check-id="s1_width"]').count()) === 1, 'next check clears the search');
      ok((await page.locator('#check-search').inputValue()) === '', 'Search box is empty after next check');
      await page.evaluate(() => {
        const R = window.Caranthir;
        const p = R.Store.state.projects[0];
        R.CHECKLIST.forEach((g) => g.items.forEach((i) => { if (!p.checklist[i.id].result) R.Store.setCheckResult(p, i.id, 'pass'); }));
        R.Store.save();
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.check-item').first().waitFor();
      ok((await page.locator('.next-check-btn').count()) === 0, 'Next check button hides when every check is answered');
      includes(await txt(page.locator('.check-next-row')), 'All checks have a result.');
      await openTab(page, 'issues');
      await page.locator('[data-action="add-issue"]').first().click();
      await page.locator('#issue-title').fill('Door sensor loose');
      await page.locator('#issue-owner').fill('Site IT');
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 1, 'issue added');
      const card = page.locator('.issue-card', { hasText: 'Door sensor loose' });
      await card.locator('[data-action="resolve-issue"]').click();
      await waitUntil(async () => (await storedProj()).issues[0].status === 'resolved', 'issue resolved');
      includes(await txt(page.locator('.toast-action').last()), 'Undo');
      await page.locator('.toast-action').last().click();
      await waitUntil(async () => (await storedProj()).issues[0].status === 'open', 'resolve undone');
      ok((await storedProj()).issues[0].resolvedAt === null, 'resolvedAt is cleared by undo');
      await card.locator('[data-action="resolve-issue"]').click();
      await waitUntil(async () => (await storedProj()).issues[0].status === 'resolved', 'issue resolved again');
      await page.locator('.issue-card [data-action="reopen-issue"]').click();
      await waitUntil(async () => (await storedProj()).issues[0].status === 'open', 'issue reopened');
      await page.locator('.toast-action').last().click();
      await waitUntil(async () => (await storedProj()).issues[0].status === 'resolved', 'reopen undone');
      const oldResolvedAt = (await storedProj()).issues[0].resolvedAt;
      ok(!!oldResolvedAt, 'Reopen undo restores the resolution date');
      await page.locator('.issue-card [data-action="delete-issue"]').click();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await storedProj()).issues.length === 0, 'issue deleted');
      await page.locator('.toast-action').last().click();
      await waitUntil(async () => (await storedProj()).issues.length === 1, 'delete undone');
      const restored = (await storedProj()).issues[0];
      ok(restored.title === 'Door sensor loose' && restored.status === 'resolved' && restored.owner === 'Site IT', 'Restored issue keeps its fields');
      ok(restored.resolvedAt === oldResolvedAt, 'Restored issue keeps the resolution date');
      await waitUntil(async () => (await page.locator('.issue-card').count()) === 1, 'Issue card is back');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });

    await step('Next check, undo and copy import', 'A single-project import that matches an existing project can be kept as a separate copy', async () => {
      await openTab(page, 'export');
      const backup = path.join(OUT, 'copy-import.json');
      await downloadClick(page, page.locator('[data-action="export-json"]'), backup);
      await waitUntil(async () => !!(await storedProj()).lastBackupAt, 'backup date is saved');
      const before = await storedProj();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.export-card [data-action="import-json"]').click()]);
      await chooser.setFiles(backup);
      await page.locator('.modal').waitFor();
      includes(await txt(page.locator('.modal')), 'Replace the existing project?');
      includes(await txt(page.locator('.modal')), '"Next Check Ltd" is already on this device.');
      ok((await page.locator('[data-confirm-alt]').count()) === 1, 'Copy option is offered');
      includes(await txt(page.locator('.modal [data-confirm-alt]')), 'Import as a copy');
      await page.locator('[data-confirm-alt]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await stored(page)).projects.length === 2, 'copy is stored');
      let state = await stored(page);
      ok(state.projects[0].id !== state.projects[1].id, 'Copy has a new ID');
      ok(state.projects[1].id === before.id, 'Existing project keeps its ID');
      const copyId = state.projects[0].id;
      ok(state.projects[0].customer === before.customer && state.projects[0].serial === before.serial, 'Copy keeps the project details');
      ok(state.projects[0].checklist.s1_floor.result === 'pass' && state.projects[0].issues.length === 1, 'Copy keeps checks and issues');
      includes(await txt(page.locator('.toast').last()), 'separate copy');
      await waitUntil(async () => /#\/p\/[^/]+\/checklist$/.test(page.url()), 'copy opens on its checklist');
      const openedId = page.url().match(/#\/p\/([^/]+)\//)[1];
      ok(openedId === state.projects[0].id, 'App opens the imported copy');
      await gotoProjects(page);
      ok((await page.locator('.project-card').count()) === 2, 'Both projects are listed');
      // Replace still works and keeps one project
      await page.locator('.project-card .project-link').first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await openTab(page, 'export');
      const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.export-card [data-action="import-json"]').click()]);
      await chooser2.setFiles(backup);
      await page.locator('.modal').waitFor();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await stored(page)).projects.length === 2, 'replace keeps the project count');
      state = await stored(page);
      ok(state.projects.some((p) => p.id === before.id) && state.projects.some((p) => p.id === copyId), 'Replace overwrites the matching project only');
      await waitUntil(async () => /#\/p\/[^/]+\/checklist$/.test(page.url()) && page.url().includes(before.id), 'app opens the replaced project');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 9: Issue target dates, overdue flag and copy summary
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); } catch (e) { /* optional */ }
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const storedProj = async () => (await stored(page)).projects[0];
    const isoDaysAgo = async (days) => page.evaluate((d) => {
      const t = new Date();
      t.setDate(t.getDate() - d);
      return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    }, days);

    await step('Target dates and summary', 'Demo issues show target dates and the PDF issues log includes them', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      await openTab(page, 'issues');
      const dock = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      includes(await txt(dock), 'Target ');
      ok((await dock.locator('.overdue-pill').count()) === 0, 'Future target is not overdue');
      const wifi = page.locator('.issue-card', { hasText: 'AP-3 link drops' });
      includes(await txt(wifi), 'Target ');
      ok(!/overdue/i.test(await txt(page.locator('.issue-tally'))), 'Demo tally shows no overdue issues');
      const p = await storedProj();
      ok(p.issues.every((i) => /^\d{4}-\d{2}-\d{2}$/.test(i.dueDate)), 'Demo issues have ISO target dates');
      await openTab(page, 'export');
      const pdfFile = path.join(OUT, 'target-dates.pdf');
      await downloadClick(page, page.locator('#export-pdf-btn'), pdfFile);
      const pdf = await readPdf(pdfFile);
      includes(pdf.text, 'Target:', 'PDF issues log shows the target date');
      includes(pdf.text, 'Charging dock contacts misaligned', 'PDF has the demo issue');
      await openTab(page, 'issues');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });

    await step('Target dates and summary', 'An open issue past its target date is marked overdue, and the flag clears on resolve or an empty target', async () => {
      const past = await isoDaysAgo(3);
      const dock = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      await dock.locator('[data-action="edit-issue"]').click();
      await page.locator('#issue-form').waitFor();
      await page.locator('#issue-due').fill(past);
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => { const p = await storedProj(); return p.issues.some((i) => i.title.indexOf('Charging dock') === 0 && i.dueDate === past); }, 'target date is saved');
      const dock2 = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      ok((await dock2.locator('.overdue-pill').count()) === 1, 'Overdue pill shows on the past-due issue');
      includes(await txt(dock2.locator('.issue-due')), 'Overdue, target was');
      includes(await txt(page.locator('.issue-tally')), '1 overdue');
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.issue-card').first().waitFor();
      const dock3 = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      ok((await dock3.locator('.overdue-pill').count()) === 1, 'Overdue pill survives reload');
      await dock3.locator('[data-action="resolve-issue"]').click();
      await waitUntil(async () => (await storedProj()).issues.some((i) => i.title.indexOf('Charging dock') === 0 && i.status === 'resolved'), 'issue resolved');
      const dock4 = page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' });
      ok((await dock4.locator('.overdue-pill').count()) === 0, 'Resolved issue is not overdue');
      ok(!/overdue/i.test(await txt(page.locator('.issue-tally'))), 'Tally clears the overdue count');
      await dock4.locator('[data-action="reopen-issue"]').click();
      await waitUntil(async () => (await storedProj()).issues.some((i) => i.title.indexOf('Charging dock') === 0 && i.status === 'open'), 'issue reopened');
      ok((await page.locator('.issue-card', { hasText: 'Charging dock contacts misaligned' }).locator('.overdue-pill').count()) === 1, 'Overdue pill returns when the issue reopens');
      const wifi = page.locator('.issue-card', { hasText: 'AP-3 link drops' });
      await wifi.locator('[data-action="edit-issue"]').click();
      await page.locator('#issue-form').waitFor();
      await page.locator('#issue-due').fill('');
      await page.locator('#issue-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => { const p = await storedProj(); return p.issues.some((i) => i.title.indexOf('AP-3') === 0 && i.dueDate === ''); }, 'empty target date is saved');
      const wifiCard = page.locator('.issue-card', { hasText: 'AP-3 link drops' });
      ok((await wifiCard.locator('.issue-due').count()) === 0, 'No target text when the target date is empty');
      const p = await storedProj();
      ok(p.signoff && p.signoff.fingerprint !== undefined, 'Signature object still present');
      includes(await txt(page.locator('.status-chip').first()), 'Signature out of date');
      ok(errors.length === 0, 'Suite errors: ' + errors.join(' | '));
    });

    await step('Target dates and summary', 'Copy summary text copies the status summary and falls back to a text box when copying is blocked', async () => {
      await openTab(page, 'export');
      await page.locator('[data-action="copy-summary"]').click();
      await waitUntil(async () => /Summary copied/.test(await txt(page.locator('.toast').last())), 'copy toast');
      let clip = '';
      try { clip = await page.evaluate(() => navigator.clipboard.readText()); } catch (e) { clip = ''; }
      if (clip) {
        includes(clip, 'Caranthir Handover Report: Northwind Furniture', 'Clipboard has the title');
        includes(clip, 'Site: Despatch Hall B, Leeds', 'Clipboard has the site');
        includes(clip, 'Checklist: 40 of 40 answered (38 pass, 1 fail, 1 N/A)', 'Clipboard has checklist counts');
        includes(clip, '1 overdue', 'Clipboard has the overdue count');
        includes(clip, 'Charging dock contacts misaligned', 'Clipboard lists the open issue');
        includes(clip, 'OVERDUE', 'Clipboard marks the overdue issue');
        includes(clip, 'Settings recorded: 8 of 8', 'Clipboard has the settings count');
        includes(clip, 'Sign-off: signature out of date', 'Clipboard has the sign-off state');
      } else {
        console.log('      clipboard read was blocked; skipped clipboard text checks');
      }
      await page.evaluate(() => {
        try { navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); } catch (e) { /* ignore */ }
        document.execCommand = () => false;
      });
      await page.locator('[data-action="copy-summary"]').click();
      await page.locator('.summary-text').waitFor({ state: 'visible' });
      const fallbackText = await page.locator('.summary-text').inputValue();
      includes(fallbackText, 'Caranthir Handover Report: Northwind Furniture', 'Fallback box has the summary');
      includes(fallbackText, 'Checklist: 40 of 40 answered', 'Fallback box has the counts');
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok(errors.filter((e) => !e.startsWith('console:')).length === 0, 'Page errors: ' + errors.filter((e) => !e.startsWith('console:')).join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 10: Acceptance targets, measured test runs, results,
     SHA-256 record hash, verify file, standards mapping
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const storedProj = async () => (await stored(page)).projects[0];
    let projectId = '';
    const pdfFile = path.join(OUT, 'measured-handover.pdf');
    const backupFile = path.join(OUT, 'measured-backup.json');
    let recordId = '';
    let recordHash = '';

    await step('Measured acceptance', 'New project shows clear target errors on Run tests and Results', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.locator('.empty-projects').waitFor();
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#pf-customer').fill('Helix Components');
      await page.locator('#pf-site').fill('Hall C, Sheffield');
      await page.locator('#pf-robotModel').fill('Haulix H200');
      await page.locator('#pf-serial').fill('HX-200-0077');
      await page.locator('#pf-date').fill('2026-12-22');
      await page.locator('#pf-engineer').fill('Priya Nair');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      projectId = page.url().match(/#\/p\/([^/]+)\//)[1];
      const tabs = await page.locator('.tabs a').allInnerTexts();
      ok(tabs.some((t) => t.includes('Run tests')) && tabs.some((t) => t.includes('Results')), 'Run tests and Results tabs exist: ' + JSON.stringify(tabs));
      await openTab(page, 'runs');
      await page.locator('.targets-card').waitFor();
      includes(await txt(page.locator('.notice-bad')), 'Acceptance targets are missing');
      includes(await txt(page.locator('.targets-card')), 'Not set');
      ok((await page.locator('.target-item.is-missing').count()) === 4, 'All four targets start not set');
      await openTab(page, 'results');
      await page.locator('.result-badge').waitFor();
      ok((await page.locator('.result-badge').getAttribute('data-outcome')) === 'incomplete', 'Overall badge is incomplete while targets are missing');
      includes(await txt(page.locator('.result-badge')), 'NOT READY');
      includes(await txt(page.locator('.result-checks')), 'Set a target cycle time in seconds.');
      ok((await page.locator('.result-check[data-state="missing"]').count()) === 4, 'Four target checks are marked missing');
      includes(await txt(page.locator('.notice-bad')), 'Target cycle time in seconds');
      await openTab(page, 'runs');
      await page.locator('.panel-action [data-action="open-targets"]').click();
      await page.locator('#targets-form').waitFor();
      await page.locator('#targets-form button[type="submit"]').click();
      await page.locator('#target-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#target-error')), 'Enter the target cycle time in seconds.');
      await page.locator('#target-cycle').fill('60');
      await page.locator('#target-success').fill('150');
      await page.locator('#target-interventions').fill('70');
      await page.locator('#target-runs').fill('3');
      await page.locator('#targets-form button[type="submit"]').click();
      await page.locator('#target-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#target-error')), 'Minimum success rate must be a number between 0 and 100.');
      // 3 passing runs have a 43.8% Wilson lower bound, so 40% is the highest round target that clears the small-sample gate.
      await page.locator('#target-success').fill('40');
      await page.locator('#targets-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await waitUntil(async () => (await txt(page.locator('.targets-card'))).includes('60.0 s per mission'), 'targets saved');
      const targets = (await storedProj()).targets;
      ok(targets.cycleTime === 60 && targets.minSuccessRate === 40 && targets.maxInterventionsPerHour === 70 && targets.minRuns === 3, 'Targets stored: ' + JSON.stringify(targets));
      includes(await txt(page.locator('.targets-card')), '70.0 per hour');
      ok((await page.locator('.notice-bad').count()) === 0, 'Missing-target notice clears after setting all targets');
    });

    await step('Measured acceptance', 'Timer run with +1 interventions, photo and note saves with a timestamp', async () => {
      await page.locator('#run-mission').fill('Aisle A pickup to Despatch 1');
      ok((await page.locator('#run-timer-toggle').getAttribute('data-running')) === '0', 'Timer starts stopped');
      const timerBox = await page.locator('#run-timer-toggle').boundingBox();
      ok(timerBox && timerBox.height >= 60, 'Timer start button is large (height ' + (timerBox && timerBox.height) + ')');
      await page.locator('#run-timer-toggle').click();
      await page.waitForTimeout(280);
      const t1 = await txt(page.locator('#run-timer-value'));
      await page.waitForTimeout(320);
      const t2 = await txt(page.locator('#run-timer-value'));
      ok(t1 !== t2 && t2 !== '00:00.0', 'Timer display runs: ' + t1 + ' -> ' + t2);
      await page.locator('#run-timer-toggle').click();
      const timerValue = parseFloat(await page.locator('#run-actual').inputValue());
      ok(timerValue > 0.2 && timerValue < 10, 'Stop writes the elapsed seconds to actual time (got ' + timerValue + ')');
      await page.locator('#run-actual').fill('52.4');
      ok((await page.locator('#run-result-seg [data-run-result="pass"]').getAttribute('aria-pressed')) === 'true', 'Actual within target selects Pass automatically');
      includes(await txt(page.locator('#run-target-hint')), 'Within target: 52.4 s against 60.0 s.');
      await page.locator('[data-action="run-intervention"][data-delta="1"]').click();
      await page.locator('[data-action="run-intervention"][data-delta="1"]').click();
      ok((await txt(page.locator('#run-interventions'))) === '2', 'Intervention counter shows 2');
      await page.locator('[data-action="run-intervention"][data-delta="-1"]').click();
      ok((await txt(page.locator('#run-interventions'))) === '1', 'Intervention counter goes down by one');
      await page.locator('[data-action="run-intervention"][data-delta="1"]').click();
      await page.locator('#run-note').fill('Clear aisle. Docked on first approach.');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="pick-run-photo"]').click()]);
      await chooser.setFiles(PHOTO);
      await page.locator('#run-photo-field img').waitFor({ state: 'visible' });
      await page.locator('[data-action="save-run"]').click();
      await waitUntil(async () => (await page.locator('.run-item').count()) === 1, 'first run saved');
      await waitUntil(async () => (await txt(page.locator('.toast-root'))).includes('Test run saved'), 'run saved toast');
      const project = await storedProj();
      ok(project.runs.length === 1, 'One run stored');
      const run = project.runs[0];
      ok(run.mission === 'Aisle A pickup to Despatch 1' && run.targetSeconds === 60 && run.actualSeconds === 52.4, 'Run stores mission, target and actual seconds');
      ok(run.result === 'pass' && run.interventions === 2, 'Run stores result and interventions');
      ok(run.note === 'Clear aisle. Docked on first approach.', 'Run stores the note');
      ok(run.photo && run.photo.data.startsWith('data:image/jpeg;base64,'), 'Run stores the photo');
      ok(/^\d{4}-\d{2}-\d{2}T/.test(run.savedAt) && /^\d{4}-\d{2}-\d{2}T/.test(project.savedAt), 'Run and project saves carry ISO timestamps');
      includes(await txt(page.locator('.run-item').first()), 'Pass');
      includes(await txt(page.locator('.run-item').first()), '52.4 s');
      includes(await txt(page.locator('.run-item').first()), '2 interventions');
      ok((await page.locator('#run-actual').inputValue()) === '', 'Form clears after save');
    });

    await step('Measured acceptance', 'Add two more runs by manual entry, edit a run and test delete cancel', async () => {
      await page.locator('#run-mission').fill('Aisle A pickup to Despatch 1');
      await page.locator('#run-actual').fill('58.1');
      await page.locator('[data-action="run-intervention"][data-delta="1"]').click();
      await page.locator('[data-action="save-run"]').click();
      await waitUntil(async () => (await page.locator('.run-item').count()) === 2, 'second run saved');
      await page.waitForTimeout(120);
      await page.locator('#run-mission').fill('Returns bay to charger');
      await page.locator('#run-actual').fill('55');
      await page.locator('#run-note').fill('Return route and dock.');
      await page.locator('[data-action="save-run"]').click();
      await waitUntil(async () => (await page.locator('.run-item').count()) === 3, 'third run saved');
      let project = await storedProj();
      ok(project.runs.length === 3, 'Three runs stored');
      ok(project.runs.map((r) => r.actualSeconds).join(',') === '52.4,58.1,55', 'Actual seconds stored in order: ' + project.runs.map((r) => r.actualSeconds).join(','));
      ok(project.runs.every((r) => r.result === 'pass'), 'All three runs pass');
      const third = page.locator('.run-item', { hasText: 'Returns bay to charger' });
      const oldSavedAt = project.runs[2].savedAt;
      await page.waitForTimeout(30);
      await third.locator('[data-action="edit-run"]').click();
      await waitUntil(async () => (await page.locator('#run-mission').inputValue()) === 'Returns bay to charger', 'edit form loads run');
      ok((await page.locator('#run-actual').inputValue()) === '55', 'Edit form shows the saved actual time');
      await page.locator('#run-note').fill('Return route and dock. No manual correction.');
      await page.locator('[data-action="save-run"]').click();
      await waitUntil(async () => (await txt(page.locator('.run-item', { hasText: 'Returns bay to charger' }))).includes('No manual correction'), 'edited note shown');
      project = await storedProj();
      ok(project.runs[2].note === 'Return route and dock. No manual correction.', 'Edited note stored');
      ok(project.runs[2].savedAt >= oldSavedAt, 'Edit refreshes the saved timestamp');
      const first = page.locator('.run-item', { hasText: 'Aisle A pickup to Despatch 1' }).first();
      await first.locator('[data-action="delete-run"]').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      includes(await txt(page.locator('.modal')), 'Delete this test run?');
      await page.locator('.modal-actions button', { hasText: 'Keep run' }).click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await storedProj()).runs.length === 3, 'Keep run keeps all three runs');
    });

    await step('Measured acceptance', 'Results compute mean, median, success rate and interventions per hour; PASS turns to FAIL', async () => {
      await openTab(page, 'results');
      await page.locator('.result-badge').waitFor();
      ok((await page.locator('.result-badge').getAttribute('data-outcome')) === 'pass', 'Overall badge is PASS for the passing runs');
      includes(await txt(page.locator('.result-badge')), 'PASS');
      const stored = await storedProj();
      const res = await page.evaluate((p) => window.Caranthir.Store.computeResults(JSON.parse(JSON.stringify(p))), stored);
      ok(res.runCount === 3, '3 runs');
      ok(res.mean === 55.17, 'Mean is 55.17 s (got ' + res.mean + ')');
      ok(res.median === 55, 'Median is 55 s (got ' + res.median + ')');
      ok(res.successRate === 100, 'Success rate is 100% (got ' + res.successRate + ')');
      ok(res.totalSeconds === 165.5, 'Total run time is 165.5 s (got ' + res.totalSeconds + ')');
      ok(res.totalInterventions === 3, 'Total interventions is 3');
      ok(res.interventionsPerHour === 65.26, 'Interventions per hour is 65.26 (got ' + res.interventionsPerHour + ')');
      ok(res.overall === 'pass', 'All targets met');
      for (const key of ['cycle', 'success', 'interventions', 'runs']) {
        ok((await page.locator('.result-check[data-check="' + key + '"]').getAttribute('data-state')) === 'pass', key + ' check is pass');
      }
      const statsText = await txt(page.locator('.result-stats'));
      includes(statsText, '55.17 s', 'Mean metric');
      includes(statsText, '55.00 s', 'Median metric');
      includes(statsText, '100.0%', 'Success rate metric');
      includes(statsText, '65.26 / h', 'Interventions per hour metric');
      includes(statsText, '165.5 s', 'Total run time metric');
      includes(await txt(page.locator('.result-check[data-check="cycle"]')), 'Mean 55.17 s, median 55 s');
      includes(await txt(page.locator('.result-check[data-check="cycle"]')), 'Mean and median at or below 60 s');
      includes(await txt(page.locator('.result-check[data-check="interventions"]')), '65.26 per hour (3 in 165.5 s)');
      includes(await txt(page.locator('.result-check[data-check="success"]')), '100% (3 of 3 runs pass)');
      includes(await txt(page.locator('.result-check[data-check="runs"]')), '3 runs');
      includes(await txt(page.locator('.results-table')), 'Returns bay to charger');

      // Unit checks for the calculations on crafted input (even count median, failure rate, zero time).
      const unit = await page.evaluate(() => {
        const R = window.Caranthir.Store;
        const base = (runs, targets) => ({ customer: 'x', targets: targets, runs: runs });
        const a = R.computeResults(base([
          { actualSeconds: 10, result: 'pass', interventions: 0 },
          { actualSeconds: 30, result: 'pass', interventions: 1 },
          { actualSeconds: 20, result: 'fail', interventions: 1 }
        ], { cycleTime: 25, minSuccessRate: 60, maxInterventionsPerHour: 120, minRuns: 3 }));
        const b = R.computeResults(base([
          { actualSeconds: 10, result: 'pass', interventions: 1 },
          { actualSeconds: 20, result: 'pass', interventions: 0 },
          { actualSeconds: 30, result: 'pass', interventions: 0 },
          { actualSeconds: 40, result: 'fail', interventions: 1 }
        ], { cycleTime: 20, minSuccessRate: 80, maxInterventionsPerHour: 72, minRuns: 4 }));
        const c = R.computeResults(base([
          { actualSeconds: 0, result: 'pass', interventions: 2 }
        ], { cycleTime: 10, minSuccessRate: 50, maxInterventionsPerHour: 5, minRuns: 1 }));
        const noTime = R.computeResults(base([
          { actualSeconds: 0, result: 'pass', interventions: 0 }
        ], { cycleTime: 10, minSuccessRate: 50, maxInterventionsPerHour: 5, minRuns: 1 }));
        const partial = R.computeResults(base([{ actualSeconds: 10, result: 'pass', interventions: 0 }], { cycleTime: 20 }));
        return { a: a, b: b, c: c, noTime: noTime, partial: partial };
      });
      ok(unit.a.mean === 20 && unit.a.median === 20 && unit.a.successRate === 66.7, '3 runs: mean 20, median 20, success 66.7 (got ' + JSON.stringify({ m: unit.a.mean, md: unit.a.median, s: unit.a.successRate }) + ')');
      ok(unit.a.interventionsPerHour === 120, '2 interventions in 60 s is 120 per hour (got ' + unit.a.interventionsPerHour + ')');
      ok(unit.a.overall === 'pass', 'a: mean/median 20 <= 25, success 66.7 >= 60, 120 <= 120 -> pass (got ' + unit.a.overall + ')');
      ok(unit.b.mean === 25 && unit.b.median === 25 && unit.b.successRate === 75, '4 runs: mean 25, median 25, success 75');
      ok(unit.b.interventionsPerHour === 72, '2 interventions in 100 s is 72 per hour (got ' + unit.b.interventionsPerHour + ')');
      ok(unit.b.checks.find((x) => x.key === 'cycle').pass === false && unit.b.checks.find((x) => x.key === 'success').pass === false && unit.b.checks.find((x) => x.key === 'interventions').pass === true, 'b: cycle and success fail, interventions pass');
      ok(unit.b.overall === 'fail', 'b overall fail');
      ok(unit.c.runCount === 0 && unit.c.interventionsPerHour === null && unit.c.overall === 'incomplete', 'Zero-time runs are ignored and do not count toward results');
      ok(unit.noTime.runCount === 0 && unit.noTime.interventionsPerHour === null && unit.noTime.overall === 'incomplete', 'Zero time with zero interventions is still NOT READY');
      ok(unit.partial.overall === 'incomplete' && unit.partial.missing.length === 3, 'Partial targets are incomplete and list 3 missing targets');

      // Change a target so the measured runs fail, then restore.
      await openTab(page, 'runs');
      await page.locator('.panel-action [data-action="open-targets"]').click();
      await page.locator('#targets-form').waitFor();
      await page.locator('#target-cycle').fill('50');
      await page.locator('#targets-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await openTab(page, 'results');
      await waitUntil(async () => (await page.locator('.result-badge').getAttribute('data-outcome')) === 'fail', 'badge turns FAIL');
      includes(await txt(page.locator('.result-badge')), 'FAIL');
      ok((await page.locator('.result-check[data-check="cycle"]').getAttribute('data-state')) === 'fail', 'Cycle time check fails at target 50 s');
      ok((await page.locator('.result-check[data-check="success"]').getAttribute('data-state')) === 'pass', 'Success rate still passes');
      await openTab(page, 'runs');
      await page.locator('.panel-action [data-action="open-targets"]').click();
      await page.locator('#targets-form').waitFor();
      await page.locator('#target-cycle').fill('60');
      await page.locator('#targets-form button[type="submit"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await openTab(page, 'results');
      await waitUntil(async () => (await page.locator('.result-badge').getAttribute('data-outcome')) === 'pass', 'badge back to PASS');
    });

    await step('Measured acceptance', 'Run tests and Results tabs stay usable on a 390 px and 320 px screen', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openTab(page, 'runs');
      await page.waitForTimeout(200);
      let m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
      ok(m.doc <= m.inner + 1, 'No overflow on Run tests at 390 (doc ' + m.doc + ' inner ' + m.inner + ')');
      const heights = await page.evaluate(() => {
        const h = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().height) : 0; };
        return { timer: h('#run-timer-toggle'), plus: h('.run-plus-btn'), seg: h('#run-result-seg .seg-btn'), save: h('[data-action="save-run"]') };
      });
      ok(heights.timer >= 60 && heights.plus >= 44 && heights.seg >= 44 && heights.save >= 44, 'Thumb-friendly run controls: ' + JSON.stringify(heights));
      await page.setViewportSize({ width: 320, height: 700 });
      await page.waitForTimeout(200);
      m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
      ok(m.doc <= m.inner + 1, 'No overflow on Run tests at 320 (doc ' + m.doc + ' inner ' + m.inner + ')');
      const small = await page.evaluate(() => Array.from(document.querySelectorAll('.panel button, .panel a.btn')).filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return r.height < 33.5 || r.width < 20;
      }).map((el) => ({ text: (el.innerText || '').slice(0, 20), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) })));
      ok(small.length === 0, 'No undersized controls on Run tests at 320: ' + JSON.stringify(small));
      await openTab(page, 'results');
      await page.waitForTimeout(200);
      m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
      ok(m.doc <= m.inner + 1, 'No overflow on Results at 320 (doc ' + m.doc + ' inner ' + m.inner + ')');
      const badge = await page.locator('.result-badge').boundingBox();
      ok(badge && badge.height >= 70 && badge.width >= 90, 'PASS/FAIL badge is large: ' + JSON.stringify(badge));
      await page.setViewportSize({ width: 1280, height: 900 });
    });

    await step('Measured acceptance', 'Safety checks show standard tags in the UI; checklist completes and the record is signed, frozen and hashed', async () => {
      await openTab(page, 'checklist');
      ok((await txt(page.locator('.check-item[data-check-id="s4_estop"] .std-tag'))) === 'ISO 3691-4', 'E-stop check is tagged ISO 3691-4');
      ok((await page.locator('.check-item[data-check-id="s4_estop"] .std-tag').count()) === 1, 'E-stop has one tag');
      const reducedTags = await page.locator('.check-item[data-check-id="s4_reduced"] .std-tag').allInnerTexts();
      ok(reducedTags.includes('ISO 3691-4') && reducedTags.includes('ANSI R15.08'), 'Reduced speed check has both tags: ' + JSON.stringify(reducedTags));
      ok((await page.locator('.check-item[data-check-id="s4_lights"] .std-tag').count()) === 1, 'Warning lights check is tagged');
      includes(await txt(page.locator('.check-item[data-check-id="s4_lights"] .std-tag')), 'ANSI R15.08');
      ok((await page.locator('.check-item[data-check-id="s1_floor"] .std-tag').count()) === 0, 'Non-safety check has no standard tag');
      await page.locator('[data-action="bulk-set"][data-result="pass"]').click();
      await waitUntil(async () => (await txt(page.locator('.bp-label strong'))) === '100%', 'checklist complete');
      await openTab(page, 'signoff');
      await page.locator('#signoff-form').waitFor();
      await page.locator('#signoff-typed').fill('Jordan Ellis');
      await page.locator('#signoff-customer').fill('Helix Components');
      await drawSignature(page);
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor();
      const project = await storedProj();
      ok(!!project.signoff && /^[0-9a-f]{64}$/.test(project.signoff.sha256), 'Sign-off stores a 64 hex SHA-256 hash');
      ok(/^RCP-\d{8}-[0-9A-F]{6}$/.test(project.signoff.recordId), 'Sign-off stores a record ID: ' + project.signoff.recordId);
      ok(project.savedAt === project.updatedAt && project.savedAt === project.signoff.signedAt, 'Save timestamp matches the sign-off time');
      recordId = project.signoff.recordId;
      recordHash = project.signoff.sha256;
      const proof = await txt(page.locator('.signed-proof'));
      includes(proof, recordId, 'Signed card shows the record ID');
      includes(proof, recordHash, 'Signed card shows the SHA-256 hash');
      const verifyCode = await page.evaluate(() => window.Caranthir.Store.verificationCode(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0].signoff.sha256));
      ok(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(verifyCode), 'Verification code format: ' + verifyCode);
      includes(proof, verifyCode, 'Signed card shows the verification code');
      const verified = await page.evaluate(() => window.Caranthir.Store.verifyProjectHash(JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0]));
      ok(verified.state === 'valid' && verified.hashValid && verified.signatureCurrent, 'Recomputed hash matches the stored hash: ' + JSON.stringify(verified));
      const sameHash = await page.evaluate(() => {
        const R = window.Caranthir;
        const p = JSON.parse(JSON.stringify(R.Store.state.projects[0]));
        const stored = p.signoff.sha256;
        delete p.signoff.sha256;
        delete p.lastBackupAt;
        return { stored: stored, computed: R.sha256(R.canonicalJSON(p)), canonicalStable: R.canonicalJSON({ b: 1, a: { d: 2, c: 3 } }) === '{"a":{"c":3,"d":2},"b":1}' };
      });
      ok(sameHash.stored === sameHash.computed && sameHash.canonicalStable, 'SHA-256 is over canonical JSON of the full record');
      // Freeze: the signed record locks test runs and targets until the sign-off is cleared.
      await openTab(page, 'runs');
      includes(await txt(page.locator('.notice-info')), 'This project is signed.');
      includes(await txt(page.locator('.notice-info')), 'frozen');
      ok((await page.locator('#run-form').count()) === 0, 'Run entry form is frozen after sign-off');
      ok((await page.locator('[data-action="edit-run"]').count()) === 0, 'Run edit actions are hidden after sign-off');
      ok((await page.locator('[data-action="open-targets"]').count()) === 0, 'Target editing is hidden after sign-off');
      await openTab(page, 'results');
      ok((await page.locator('.result-badge').getAttribute('data-outcome')) === 'pass', 'Signed record still shows PASS results');
    });

    await step('Measured acceptance', 'Print-ready PDF shows measured results, standard tags, record ID and SHA-256 hash', async () => {
      await openTab(page, 'export');
      ok(await page.locator('#export-pdf-btn').isEnabled(), 'PDF export is enabled after sign-off');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), pdfFile);
      includes(name, 'Caranthir-Handover-helix-components-hx-200-0077-');
      const pdf = await readPdf(pdfFile);
      console.log('      measured PDF: ' + pdf.pages + ' pages, ' + fs.statSync(pdfFile).size + ' bytes');
      ok(pdf.pages >= 8, 'Measured PDF has at least 8 pages, got ' + pdf.pages);
      for (const term of ['Measured acceptance results', 'All acceptance targets are met', 'RUNS RECORDED', 'MEAN CYCLE TIME', 'MEDIAN CYCLE TIME', 'SUCCESS RATE', 'INTERVENTIONS / HOUR', 'Recorded test runs', 'Aisle A pickup to Despatch 1', 'Returns bay to charger', 'Mean 55.17 s, median 55 s', 'At least 40% of runs pass', 'At most 70 per hour', 'At least 3 runs', 'ISO 3691-4', 'ANSI R15.08', 'Record ID: ' + recordId, 'SHA-256 RECORD HASH', recordHash, 'Record fingerprint', 'TARGET CYCLE TIME', '55.17 s', '65.26 / h']) {
        includes(pdf.text, term, 'Measured PDF text');
      }
      ok(pdf.text.includes('55.17 s') && pdf.text.includes('65.26 / h'), 'PDF shows the measured numbers');
      ok(forbidden(pdf.text).length === 0, 'Measured PDF has no forbidden words: ' + forbidden(pdf.text).join(', '));
      ok((pdf.text.match(/Page \d+ of \d+/g) || []).length >= pdf.pages, 'Every page has a Page X of Y footer');
    });

    await step('Measured acceptance', 'CSV and JSON exports include targets and measured runs; verify file checks the hash', async () => {
      await openTab(page, 'export');
      const csvFile = path.join(OUT, 'measured.csv');
      const csvName = await downloadClick(page, page.locator('[data-action="export-csv"]'), csvFile);
      ok(csvName.endsWith('.csv'), 'CSV file name');
      const csv = fs.readFileSync(csvFile, 'utf8');
      for (const term of ['Acceptance targets and measured results', 'Target cycle time (s),60', 'Minimum success rate (%),40', 'Maximum interventions per hour,70', 'Minimum runs,3', 'Runs recorded,3', 'Mean cycle time (s),55.17', 'Median cycle time (s),55', 'Success rate (%),100', 'Interventions per hour,65.26', 'Overall result,PASS', 'Test runs', 'Mission,Target seconds,Actual seconds,Result,Interventions,Note,Saved at', 'Aisle A pickup to Despatch 1,60,52.4,Pass,2', 'Returns bay to charger,60,55,Pass,0']) {
        includes(csv, term, 'CSV content');
      }

      await openTab(page, 'export');
      const name = await downloadClick(page, page.locator('[data-action="export-json"]'), backupFile);
      includes(name, 'Caranthir-backup-helix-components-hx-200-0077-');
      const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      const p = backup.project;
      ok(p.targets.cycleTime === 60 && p.targets.minSuccessRate === 40 && p.targets.maxInterventionsPerHour === 70 && p.targets.minRuns === 3, 'JSON backup has targets');
      ok(Array.isArray(p.runs) && p.runs.length === 3 && p.runs[0].actualSeconds === 52.4 && p.runs[0].interventions === 2 && p.runs[0].note === 'Clear aisle. Docked on first approach.', 'JSON backup has measured runs');
      ok(p.runs[0].photo && p.runs[0].photo.data.startsWith('data:image/jpeg;base64,'), 'JSON backup has the run photo');
      ok(p.signoff.sha256 === recordHash && p.signoff.recordId === recordId, 'JSON backup has the record ID and hash');

      // Signed digest: download it, then verify the good and a tampered copy through the UI.
      const digestFile = path.join(OUT, 'measured-digest.json');
      const digestName = await downloadClick(page, page.locator('[data-action="export-digest"]'), digestFile);
      ok(digestName.endsWith('.json') && digestName.includes(recordId), 'Digest file name: ' + digestName);
      const digest = JSON.parse(fs.readFileSync(digestFile, 'utf8'));
      ok(digest.format === 'caranthir-signed-digest' && digest.recordId === recordId && digest.sha256 === recordHash, 'Digest has the record ID and hash');
      ok(digest.verificationCode === recordHash.slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-'), 'Digest has the verification code: ' + digest.verificationCode);
      let chooser;
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="verify-digest"]').click()]);
      await chooser.setFiles(digestFile);
      await page.locator('.verify-item[data-digest-state]').waitFor();
      ok((await page.locator('.verify-item[data-digest-state]').getAttribute('data-digest-state')) === 'valid', 'Good digest verifies as valid');
      includes(await txt(page.locator('.verify-item[data-digest-state]')), 'DIGEST MATCH');
      includes(await txt(page.locator('.verify-item[data-digest-state]')), digest.verificationCode);
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      const legacyDigestFile = path.join(OUT, 'measured-digest-legacy.json');
      fs.writeFileSync(legacyDigestFile, JSON.stringify(Object.assign({}, digest, { format: 'attest-signed-digest' })));
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="verify-digest"]').click()]);
      await chooser.setFiles(legacyDigestFile);
      await page.locator('.verify-item[data-digest-state="valid"]').waitFor();
      includes(await txt(page.locator('.verify-item[data-digest-state="valid"]')), 'DIGEST MATCH');
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      const badDigestFile = path.join(OUT, 'measured-digest-tampered.json');
      fs.writeFileSync(badDigestFile, JSON.stringify(Object.assign({}, digest, { verificationCode: '0000-0000-0000-0000' })));
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="verify-digest"]').click()]);
      await chooser.setFiles(badDigestFile);
      await page.locator('.verify-item[data-digest-state="badcode"]').waitFor();
      const badDigestText = await txt(page.locator('.verify-item[data-digest-state="badcode"]'));
      includes(badDigestText, 'CODE DOES NOT MATCH');
      includes(badDigestText, '0000-0000-0000-0000');
      includes(badDigestText, digest.verificationCode);
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });

      // Verify the clean file through the UI.
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="verify-file"]').click()]);
      await chooser.setFiles(backupFile);
      await page.locator('.verify-item').waitFor();
      ok((await page.locator('.verify-item').first().getAttribute('data-state')) === 'valid', 'Good backup verifies as VALID');
      const goodText = await txt(page.locator('.verify-item').first());
      includes(goodText, 'VALID');
      includes(goodText, 'The record matches the signed SHA-256 hash.');
      includes(goodText, recordId);
      includes(goodText, recordHash);
      includes(goodText, 'PASS (3 runs)');
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });

      // Tamper with a run in a copy of the backup: the hash must not match.
      const tamperedFile = path.join(OUT, 'measured-tampered.json');
      const tampered = JSON.parse(JSON.stringify(backup));
      tampered.project.runs[2].actualSeconds = 12.5;
      fs.writeFileSync(tamperedFile, JSON.stringify(tampered));
      [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="verify-file"]').click()]);
      await chooser.setFiles(tamperedFile);
      await page.locator('.verify-item').waitFor();
      ok((await page.locator('.verify-item').first().getAttribute('data-state')) === 'changed', 'Tampered backup verifies as CHANGED');
      const badText = await txt(page.locator('.verify-item').first());
      includes(badText, 'CHANGED');
      includes(badText, 'This file was changed after sign-off.');
      includes(badText, recordHash);
      const hashes = await page.locator('.verify-item .verify-hash').allInnerTexts();
      ok(hashes.length === 2 && hashes[0].trim() === recordHash && hashes[1].trim() !== recordHash && /^[0-9a-f]{64}$/.test(hashes[1].trim()), 'Tampered file computes a different 64 hex hash: ' + JSON.stringify(hashes));
      await page.locator('.modal-actions [data-action="close-modal"]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      ok((await storedProj()).runs[2].actualSeconds === 55, 'Verify file does not change the stored project');
    });

    await step('Measured acceptance', 'Reimport the backup on a fresh device and verify the hash again', async () => {
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      const page2 = await ctx2.newPage();
      global.__page = page2;
      const errors2 = [];
      watch(page2, errors2);
      await page2.goto(BASE, { waitUntil: 'networkidle' });
      await page2.locator('.empty-projects').waitFor();
      const [chooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.empty-projects [data-action="import-json"]').click()]);
      await chooser.setFiles(backupFile);
      await page2.waitForURL(new RegExp('#\\/p\\/' + projectId + '\\/checklist$'));
      await page2.locator('.check-item').first().waitFor();
      const restored = await page2.evaluate(() => {
        const p = JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0];
        return { verify: window.Caranthir.Store.verifyProjectHash(p), res: window.Caranthir.Store.computeResults(p), runs: p.runs.length, targets: p.targets, strong: p.signoff.sha256 };
      });
      ok(restored.runs === 3 && restored.targets.cycleTime === 60, 'Restored project keeps runs and targets');
      ok(restored.res.overall === 'pass' && restored.res.mean === 55.17 && restored.res.interventionsPerHour === 65.26, 'Restored project recomputes the same results');
      ok(restored.verify.state === 'valid' && restored.verify.hashValid && restored.verify.signatureCurrent, 'Restored project hash verifies against the imported backup');
      ok(restored.strong === recordHash, 'Restored project keeps the SHA-256 hash');
      await openTab(page2, 'results');
      ok((await page2.locator('.result-badge').getAttribute('data-outcome')) === 'pass', 'Restored project shows PASS');
      includes(await txt(page2.locator('.result-stats')), '65.26 / h');
      await openTab(page2, 'signoff');
      await page2.locator('.signed-proof').waitFor();
      includes(await txt(page2.locator('.signed-proof')), recordId);
      includes(await txt(page2.locator('.signed-proof')), recordHash);
      await openTab(page2, 'export');
      const [chooser2] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('[data-action="verify-file"]').click()]);
      await chooser2.setFiles(backupFile);
      await page2.locator('.verify-item').waitFor();
      ok((await page2.locator('.verify-item').first().getAttribute('data-state')) === 'valid', 'Verify file on the restored device shows VALID');
      includes(await txt(page2.locator('.verify-item').first()), 'VALID');
      ok(errors2.length === 0, 'Fresh-device errors: ' + errors2.join(' | '));
      await ctx2.close();
    });

    await step('Measured acceptance', 'No browser errors during the measured acceptance flow', async () => {
      ok(errors.length === 0, 'Browser errors: ' + errors.join(' | '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 11: Diagnostics, rules, simulator, audit chain and PDF
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);
    const reqs = [];
    page.on('request', (r) => reqs.push(r.url()));
    let projectId = '';
    let recordId = '';
    let recordHash = '';

    async function newProject(name, serial) {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'New site project' }).first().click();
      await page.locator('#pf-customer').fill(name);
      await page.locator('#pf-site').fill('Diagnostics Bay, Coventry');
      await page.locator('#pf-robotModel').fill('Haulix H200');
      await page.locator('#pf-serial').fill(serial);
      await page.locator('#pf-engineer').fill('Priya Nair');
      await page.locator('#project-form button[type="submit"]').click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      const pid = page.url().match(/#\/p\/([^/]+)\//)[1];
      await openTab(page, 'runs');
      await page.locator('[data-action="open-targets"]').first().click();
      await page.locator('#target-cycle').fill('60');
      await page.locator('#target-success').fill('90');
      await page.locator('#target-interventions').fill('8');
      await page.locator('#target-runs').fill('3');
      await page.locator('#targets-form button[type="submit"]').click();
      await page.waitForTimeout(400);
      return pid;
    }
    async function storedProj(pid) {
      return page.evaluate(([k, id]) => {
        const state = JSON.parse(localStorage.getItem(k));
        return state.projects.find((p) => p.id === id);
      }, [KEY, pid]);
    }

    await step('Diagnostics and simulator', 'Rules file and rule engine: every rule, allowlist, ranges, out-of-range values and no-match escalation', async () => {
      projectId = await newProject('Diag Customer', 'DGN-001');
      const outcome = await page.evaluate(async () => {
        await RobotIQ.Rules.ready;
        const file = RobotIQ.Rules.getRules();
        const fetched = await (await fetch('rules.json', { cache: 'no-cache' })).json();
        const R = RobotIQ.Rules;
        const base = { mission: 'm', mapZone: 'Aisle 4', speedSetting: 1.2, obstacleBufferCm: 12, wifiHandoffThresholdDbm: -72, handoffCount10Min: 0, batteryPct: 80, chargerState: 'idle', errorCodes: '' };
        const ev = (over, rules) => R.evaluate(Object.assign({}, base, over), rules);
        const cases = [
          ['wifi_deep_fade_out_of_range', { errorCodes: 'WIFI-DEAD-ZONE', wifiHandoffThresholdDbm: -78, handoffCount10Min: 6 }, 'escalate_to_vendor', -52, true],
          ['wifi_dead_zone_handoff', { errorCodes: 'WIFI-DEAD-ZONE, LOW-WIFI', wifiHandoffThresholdDbm: -72, handoffCount10Min: 4 }, 'raise_wifi_handoff', -62, false],
          ['wifi_roam_drops', { handoffCount10Min: 5, wifiHandoffThresholdDbm: -69, errorCodes: '' }, 'raise_wifi_handoff', -64, false],
          ['obstacle_deep_block_out_of_range', { errorCodes: 'OBS-BLOCKED', obstacleBufferCm: 45 }, 'escalate_to_vendor', 80, true],
          ['obstacle_blocked_aisle', { errorCodes: 'OBS-BLOCKED', obstacleBufferCm: 12 }, 'widen_obstacle_buffer', 25, false],
          ['zone_speed_limit_out_of_range', { errorCodes: 'OVERSPEED', speedSetting: 0.4 }, 'escalate_to_vendor', 40, true],
          ['zone_speed_too_high', { errorCodes: 'OVERSPEED', speedSetting: 1.2 }, 'lower_zone_speed', 80, false],
          ['map_wall_mismatch', { errorCodes: 'MAP-MISMATCH', mapZone: 'Aisle 3' }, 'trim_map_zone', 'Aisle 3', false],
          ['charger_stuck', { chargerState: 'fault' }, 'pause_and_resume_mission', null, false, true],
          ['firmware_build_fault', { errorCodes: 'FW-CRASH' }, 'rollback_to_last_verified_build', null, false, true],
          ['low_battery_dock', { batteryPct: 12, chargerState: 'idle' }, 'escalate_to_vendor', null, true]
        ];
        const results = [];
        for (const [ruleId, snap, fix, value, escalated, explicit] of cases) {
          const p = ev(snap);
          results.push({ ruleId, ok: p.ruleId === ruleId && p.fix === fix && p.proposedValue === value && p.escalated === escalated && !!p.reason && !!p.fixLabel && ['low', 'medium', 'high'].indexOf(p.confidence) !== -1, got: p.ruleId + ':' + p.fix + ':' + p.proposedValue + ':' + p.escalated + ':' + p.confidence, refused: p.refused, reason: p.reason });
        }
        const noMatch = ev({ errorCodes: 'SOMETHING-ELSE', chargerState: 'docked' });
        const refusedReasons = results.filter((r) => r.refused).map((r) => r.reason);
        const rangeCopy = JSON.parse(JSON.stringify(file));
        rangeCopy.rules = [
          { id: 'bad_wifi', description: 'bad', when: [{ field: 'errorCodes', op: 'contains', value: 'BAD-WIFI' }], fix: 'raise_wifi_handoff', value: -50, confidence: 'low', reason: 'bad wifi value' },
          { id: 'bad_speed', description: 'bad', when: [{ field: 'errorCodes', op: 'contains', value: 'BAD-SPEED' }], fix: 'lower_zone_speed', value: 20, confidence: 'low', reason: 'bad speed value' },
          { id: 'bad_buffer', description: 'bad', when: [{ field: 'errorCodes', op: 'contains', value: 'BAD-BUFFER' }], fix: 'widen_obstacle_buffer', value: 100, confidence: 'low', reason: 'bad buffer value' },
          { id: 'good_wifi', description: 'good', when: [{ field: 'errorCodes', op: 'contains', value: 'GOOD' }], fix: 'raise_wifi_handoff', value: -80, confidence: 'high', reason: 'edge of range is allowed' }
        ];
        const custom = {
          wifi: ev({ errorCodes: 'BAD-WIFI' }, rangeCopy),
          speed: ev({ errorCodes: 'BAD-SPEED' }, rangeCopy),
          buffer: ev({ errorCodes: 'BAD-BUFFER' }, rangeCopy),
          edge: ev({ errorCodes: 'GOOD', wifiHandoffThresholdDbm: -90 }, rangeCopy),
          noMatch,
          baseCount: file.rules.length,
          sameRules: JSON.stringify(file) === JSON.stringify(fetched),
          hasAllKeys: file.rules.every((r) => typeof r.id === 'string' && Array.isArray(r.when) && r.when.length > 0 && typeof r.fix === 'string' && typeof r.reason === 'string' && r.reason.length > 5 && ['low', 'medium', 'high'].indexOf(r.confidence) !== -1 && ('value' in r || 'valueFrom' in r)),
          allow: file.allowlist,
          fixesCovered: Object.keys(file.allowlist).every((key) => key === 'escalate_to_vendor' || file.rules.some((r) => r.fix === key)),
          allowLabels: Object.keys(file.allowlist).map((k) => k + '=' + file.allowlist[k].label).join('|'),
          defaultFixLabels: Object.keys(file.allowlist).map((k) => k + '=' + R.fixLabel(k)).join('|'),
          fallback: file.fallback
        };
        return { results, refusedReasons, custom, unknownFix: R.validate(Object.assign({}, file, { rules: [{ id: 'x', when: [{ field: 'a', op: 'eq', value: 1 }], fix: 'nope', confidence: 'low', reason: 'r' }] })) };
      });
      for (const r of outcome.results) ok(r.ok, 'Rule case ' + r.ruleId + ' failed: ' + r.got);
      ok(outcome.custom.sameRules, 'rules.json served to the page matches the embedded fallback copy');
      ok(outcome.custom.baseCount === 11, 'rules.json has 11 rules, got ' + outcome.custom.baseCount);
      ok(outcome.custom.hasAllKeys, 'Every rule has condition, fix, proposed value, confidence and reason');
      ok(outcome.custom.fixesCovered, 'Every allowlist fix is covered by at least one rule');
      ok(outcome.custom.allow.raise_wifi_handoff.min === -80 && outcome.custom.allow.raise_wifi_handoff.max === -60, 'raise_wifi_handoff range is -80 to -60 dBm');
      ok(outcome.custom.allow.lower_zone_speed.min === 50 && outcome.custom.allow.lower_zone_speed.max === 98, 'lower_zone_speed range is 50 to 98 percent');
      ok(outcome.custom.allow.widen_obstacle_buffer.min === 5 && outcome.custom.allow.widen_obstacle_buffer.max === 50, 'widen_obstacle_buffer range is 5 to 50 cm');
      for (const key of ['raise_wifi_handoff', 'lower_zone_speed', 'widen_obstacle_buffer', 'trim_map_zone', 'pause_and_resume_mission', 'rollback_to_last_verified_build', 'escalate_to_vendor']) includes(outcome.custom.allowLabels, key + '=');
      ok(outcome.custom.defaultFixLabels === outcome.custom.allowLabels, 'RO.Rules.fixLabel matches the rules file allowlist');
      for (const [name, p, raw] of [['wifi', outcome.custom.wifi, -50], ['speed', outcome.custom.speed, 20], ['buffer', outcome.custom.buffer, 100]]) {
        ok(p.fix === 'escalate_to_vendor' && p.escalated === true && p.refused === true, 'Out-of-range ' + name + ' fix escalates and is marked refused: ' + JSON.stringify({ fix: p.fix, escalated: p.escalated, refused: p.refused }));
        ok(p.proposedValue === raw && p.originalValue === raw, 'Out-of-range ' + name + ' value is reported unchanged, not clamped (got ' + p.proposedValue + ')');
        includes(p.reason, 'outside the allowed range');
        includes(p.reason, 'without clamping');
      }
      ok(outcome.custom.edge.fix === 'raise_wifi_handoff' && outcome.custom.edge.proposedValue === -80 && outcome.custom.edge.escalated === false, 'A value on the range edge (-80 dBm) is accepted');
      ok(outcome.custom.noMatch.ruleId === 'fallback' && outcome.custom.noMatch.fix === 'escalate_to_vendor' && outcome.custom.noMatch.escalated === true && outcome.custom.noMatch.refused === false, 'No-match snapshot returns escalate_to_vendor fallback');
      includes(outcome.custom.noMatch.reason, 'No rule matches this snapshot');
      ok(outcome.custom.fallback.fix === 'escalate_to_vendor', 'Rules file fallback fix is escalate_to_vendor');
      ok(outcome.unknownFix === false, 'Rules validation rejects a fix that is not in the allowlist');
      ok(outcome.refusedReasons.length >= 3, 'Out-of-range rules in the real rules file are refused (' + outcome.refusedReasons.length + ')');
    });

    await step('Diagnostics and simulator', 'Snapshot form validation, manual snapshot, approval, rejection, out-of-range and no-match snapshots', async () => {
      await openTab(page, 'diagnostics');
      await page.locator('#snapshot-form').waitFor();
      ok((await page.locator('.diag-stack .rule-item').count()) === 11, 'Diagnostics lists all 11 rules');
      const rulesText = await txt(page.locator('.rules-card'));
      for (const term of ['rules.json', 'range -80 to -60 dBm', 'range 50 to 98', 'range 5 to 50 cm', 'escalate_to_vendor']) includes(rulesText, term, 'Rules card');

      // Empty form is blocked with an inline error.
      await page.locator('#snapshot-form button[type="submit"]').click();
      await page.locator('#snapshot-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#snapshot-error')), 'Enter a mission name');
      let p = await storedProj(projectId);
      ok(!p.snapshots || p.snapshots.length === 0, 'Invalid form does not create a snapshot');
      // Out-of-range field validation.
      await page.locator('#snap-mission').fill('Bad buffer');
      await page.locator('#snap-buffer').fill('9999');
      await page.locator('#snapshot-form button[type="submit"]').click();
      await page.locator('#snapshot-error').waitFor({ state: 'visible' });
      includes(await txt(page.locator('#snapshot-error')), 'must be between 0 and 500');

      // Manual Wi-Fi snapshot: proposed fix inside range.
      await page.locator('#snap-mission').fill('Manual Wi-Fi snapshot');
      await page.locator('#snap-zone').selectOption('Aisle 4');
      await page.locator('#snap-buffer').fill('12');
      await page.locator('#snap-wifi').fill('-72');
      await page.locator('#snap-handoffs').fill('4');
      await page.locator('#snap-errors').fill('WIFI-DEAD-ZONE, LOW-WIFI');
      await page.locator('#snap-note').fill('Link drops near the end of Aisle 4.');
      // Attach a snapshot photo.
      const [snapChooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="pick-snapshot-photo"]').click()]);
      await snapChooser.setFiles(PHOTO);
      await page.locator('#snap-photo-field img').waitFor({ state: 'visible' });
      await page.locator('#snapshot-form button[type="submit"]').click();
      await page.locator('#snapshot-list .snapshot-card').first().waitFor();
      p = await storedProj(projectId);
      ok(p.snapshots.length === 1, 'One snapshot recorded');
      const snap = p.snapshots[0];
      ok(snap.proposal.ruleId === 'wifi_dead_zone_handoff' && snap.proposal.fix === 'raise_wifi_handoff' && snap.proposal.proposedValue === -62 && snap.proposal.confidence === 'high' && snap.proposal.escalated === false, 'Manual snapshot gets rule wifi_dead_zone_handoff with -62 dBm and high confidence');
      includes(snap.proposal.reason, 'Raise the Wi-Fi handoff threshold to -62 dBm');
      ok(!!snap.photo && snap.photo.data.startsWith('data:image/jpeg'), 'Snapshot photo saved');
      ok(snap.timestamp && snap.createdAt && snap.linkedRunId === '', 'Snapshot has a timestamp and empty linked run');
      let card = page.locator('#snapshot-list .snapshot-card').first();
      ok((await card.getAttribute('data-fix')) === 'raise_wifi_handoff' && (await card.getAttribute('data-escalated')) === '0' && (await card.getAttribute('data-decision')) === 'pending', 'Snapshot card data attributes are set');
      const cardText = await txt(card);
      for (const term of ['Cause:', 'WIFI-DEAD-ZONE', 'Rule wifi_dead_zone_handoff', 'PROPOSED FIX', 'Raise Wi-Fi handoff threshold to -62 dBm', 'CURRENT VALUE', '-72 dBm', 'PROPOSED VALUE', '-62 dBm', 'CONFIDENCE', 'Reason:', 'Approver name', 'Approve', 'Reject']) includes(cardText, term, 'Snapshot card');
      ok((await card.locator('.snap-confidence').getAttribute('data-confidence')) === 'high' && /high/i.test(await txt(card.locator('.snap-confidence'))), 'Snapshot card shows high confidence');
      ok((await page.locator('.diag-stack [data-action="sim-apply"]').count()) === 0, 'SIMULATED APPLY is not shown in Diagnostics');

      // Approver name is required.
      await card.locator('.snap-approver').fill('');
      await card.locator('[data-action="snapshot-approve"]').click();
      await waitUntil(async () => (await txt(page.locator('#toast-root')).catch(() => '')).includes('Enter the approver name'), 'approver required toast');
      p = await storedProj(projectId);
      ok(p.snapshots[0].decision.status === 'pending', 'Approval without a name is blocked');
      await card.locator('.snap-approver').fill('Priya Nair');
      await card.locator('[data-action="snapshot-approve"]').click();
      await waitUntil(async () => (await page.locator('#snapshot-list .snapshot-card').first().getAttribute('data-decision')) === 'approved', 'snapshot approved');
      p = await storedProj(projectId);
      ok(p.snapshots[0].decision.status === 'approved' && p.snapshots[0].decision.by === 'Priya Nair' && !!p.snapshots[0].decision.at, 'Approval records approver name and time');
      includes(await txt(page.locator('#snapshot-list .snapshot-card').first()), 'Approved by Priya Nair');
      ok((await page.locator('.diag-stack [data-action="sim-apply"]').count()) === 0, 'Still no SIMULATED APPLY in Diagnostics after approval');

      // Out-of-range value (real rules file).
      await page.locator('#snap-mission').fill('Deep fade check');
      await page.locator('#snap-zone').selectOption('Aisle 4');
      await page.locator('#snap-buffer').fill('12');
      await page.locator('#snap-wifi').fill('-78');
      await page.locator('#snap-handoffs').fill('6');
      await page.locator('#snap-errors').fill('WIFI-DEAD-ZONE');
      await page.locator('#snap-note').fill('Boundary check.');
      await page.locator('#snapshot-form button[type="submit"]').click();
      await waitUntil(async () => (await page.locator('#snapshot-list .snapshot-card').count()) === 2, 'out-of-range snapshot appears');
      p = await storedProj(projectId);
      const refused = p.snapshots[1];
      ok(refused.proposal.ruleId === 'wifi_deep_fade_out_of_range' && refused.proposal.fix === 'escalate_to_vendor' && refused.proposal.escalated === true && refused.proposal.refused === true, 'Out-of-range rule records escalate_to_vendor');
      ok(refused.proposal.proposedValue === -52 && refused.proposal.originalValue === -52, 'Refused proposal keeps the original -52 dBm value (not clamped)');
      includes(refused.proposal.reason, 'outside the allowed range -80 to -60');
      includes(refused.proposal.reason, 'without clamping');
      card = page.locator('#snapshot-list .snapshot-card').first();
      ok((await card.getAttribute('data-escalated')) === '1' && (await card.getAttribute('data-fix')) === 'escalate_to_vendor', 'Refused snapshot card is marked escalated');
      const refusedText = await txt(card);
      for (const term of ['REFUSED', 'OUT OF RANGE', 'wifi_deep_fade_out_of_range', '-52 dBm', 'outside its allowed range', 'did not clamp', 'PROPOSED FIX', 'Escalate to vendor']) includes(refusedText, term, 'Refused snapshot card');
      await card.locator('.snap-approver').fill('Priya Nair');
      await card.locator('[data-action="snapshot-reject"]').click();
      await waitUntil(async () => (await page.locator('#snapshot-list .snapshot-card').first().getAttribute('data-decision')) === 'rejected', 'snapshot rejected');
      p = await storedProj(projectId);
      ok(p.snapshots[1].decision.status === 'rejected' && p.snapshots[1].decision.by === 'Priya Nair', 'Rejection records the actor and time');

      // No-match snapshot via form.
      await page.locator('#snap-mission').fill('No matching rule');
      await page.locator('#snap-zone').selectOption('Aisle 1');
      await page.locator('#snap-buffer').fill('12');
      await page.locator('#snap-wifi').fill('-60');
      await page.locator('#snap-handoffs').fill('0');
      await page.locator('#snap-errors').fill('SOMETHING-ELSE');
      await page.locator('#snapshot-form button[type="submit"]').click();
      await waitUntil(async () => (await page.locator('#snapshot-list .snapshot-card').count()) === 3, 'no-match snapshot appears');
      p = await storedProj(projectId);
      ok(p.snapshots[2].proposal.ruleId === 'fallback' && p.snapshots[2].proposal.fix === 'escalate_to_vendor' && p.snapshots[2].proposal.escalated === true && p.snapshots[2].proposal.refused === false, 'No-match snapshot escalates to vendor');
      includes(await txt(page.locator('#snapshot-list .snapshot-card').first()), 'No rule matches this snapshot');
      includes(await txt(page.locator('#snapshot-list .snapshot-card').first()), 'Escalate to vendor');

      // Audit trail entries for snapshot, approval, rejection.
      p = await storedProj(projectId);
      ok(p.audit.length === 5, 'Audit has 5 entries, got ' + p.audit.length);
      ok(p.audit.map((e) => e.action).join(',') === 'snapshot,approval,snapshot,rejection,snapshot', 'Audit actions in order: ' + p.audit.map((e) => e.action).join(','));
      ok(p.audit[1].actor === 'Priya Nair' && !!p.audit[1].at, 'Approval audit entry has actor and time');
      ok(p.audit.every((e) => /^[0-9a-f]{64}$/.test(e.hash) && /^[0-9a-f]{64}$/.test(e.prevHash)), 'Every audit entry has 64 hex hash and prev hash');
      ok(p.audit[0].prevHash === '0'.repeat(64), 'First audit entry links to the genesis value');
      ok(p.audit[1].prevHash === p.audit[0].hash && p.audit[2].prevHash === p.audit[1].hash, 'Audit hashes are chained to the previous entry');
      const verifyResult = await page.evaluate(() => {
        const R = RobotIQ.Store; const R2 = window.Caranthir;
        const proj = JSON.parse(localStorage.getItem('robotops.handover.v1')).projects[0];
        const valid = R.verifyAudit(proj);
        const altered = JSON.parse(JSON.stringify(proj));
        altered.audit[2].detail = 'changed by hand';
        const brokenDetail = R.verifyAudit(altered);
        const rehashed = JSON.parse(JSON.stringify(altered));
        rehashed.audit[2].hash = R.auditEntryHash(rehashed.audit[2]);
        const brokenLink = R.verifyAudit(rehashed);
        const removed = JSON.parse(JSON.stringify(proj));
        removed.audit.splice(1, 1);
        const brokenSeq = R.verifyAudit(removed);
        return { valid, brokenDetail, brokenLink, brokenSeq, hashMatches: R2.canonicalJSON({ b: 1, a: 2 }) === '{"a":2,"b":1}' };
      });
      ok(verifyResult.valid.ok === true && verifyResult.valid.count === 5, 'verifyAudit accepts the untouched chain');
      ok(verifyResult.brokenDetail.ok === false && verifyResult.brokenDetail.brokenAt === 3, 'A changed audit detail breaks the chain at entry #3: ' + verifyResult.brokenDetail.message);
      includes(verifyResult.brokenDetail.message, 'entry #3');
      ok(verifyResult.brokenLink.ok === false && verifyResult.brokenLink.brokenAt === 4, 'A rehashed entry breaks the link at the next entry: ' + verifyResult.brokenLink.message);
      ok(verifyResult.brokenSeq.ok === false && verifyResult.brokenSeq.brokenAt === 2, 'A removed audit entry breaks the chain: ' + verifyResult.brokenSeq.message);
      includes(await txt(page.locator('#audit-message')), 'Audit chain is valid. 5 entries');
      ok((await page.locator('#audit-status').getAttribute('data-audit-state')) === 'valid', 'Audit status shows valid on screen');
      ok((await page.locator('.audit-entry').count()) === 5, 'Audit entries are listed on screen');
      await page.locator('[data-action="verify-audit"]').click();
      await waitUntil(async () => (await txt(page.locator('#toast-root')).catch(() => '')).includes('Audit chain is valid'), 'verify audit toast');
    });

    await step('Diagnostics and simulator', 'Tampering with an audit entry is detected on screen after reload; restoring it returns the chain to valid', async () => {
      const raw = await page.evaluate((k) => localStorage.getItem(k), KEY);
      await page.evaluate((k) => {
        const state = JSON.parse(localStorage.getItem(k));
        state.projects[0].audit[1].detail = 'TAMPERED DETAIL';
        localStorage.setItem(k, JSON.stringify(state));
      }, KEY);
      await page.reload({ waitUntil: 'networkidle' });
      await openTab(page, 'diagnostics');
      await page.waitForTimeout(400);
      ok((await page.locator('#audit-status').getAttribute('data-audit-state')) === 'broken', 'Audit status shows broken after tamper');
      includes(await txt(page.locator('#audit-status')), 'CHAIN BROKEN');
      includes(await txt(page.locator('.diag-stack')), 'Audit trail broken.');
      includes(await txt(page.locator('#audit-message')), 'entry #2');
      await page.locator('[data-action="verify-audit"]').click();
      await waitUntil(async () => (await txt(page.locator('#toast-root')).catch(() => '')).includes('Audit chain broken'), 'broken audit toast');
      await page.evaluate(([k, value]) => localStorage.setItem(k, value), [KEY, raw]);
      await page.reload({ waitUntil: 'networkidle' });
      await openTab(page, 'diagnostics');
      await page.waitForTimeout(400);
      ok((await page.locator('#audit-status').getAttribute('data-audit-state')) === 'valid', 'Audit chain is valid again after restoring the record');
    });

    await step('Diagnostics and simulator', 'Import snapshot JSON: valid file is evaluated by rules, invalid JSON and bad values show clear errors', async () => {
      async function importSnapshot(file) {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.diag-stack [data-action="import-snapshot"]').first().click()]);
        await chooser.setFiles(file);
      }
      const goodFile = path.join(OUT, 'snapshot-import.json');
      fs.writeFileSync(goodFile, JSON.stringify({
        project: 'Diag Customer / Diagnostics Bay, Coventry', robotModel: 'Haulix H200', serial: 'DGN-001',
        mission: 'Imported blocked aisle', timestamp: '2026-12-24T10:15:00.000Z', mapZone: 'Aisle 2', speedSetting: 1.2,
        obstacleBufferCm: 12, wifiHandoffThresholdDbm: -66, handoffCount10Min: 1, batteryPct: 76, chargerState: 'idle',
        errorCodes: 'OBS-BLOCKED', engineerNote: 'Imported from the site PC.', photo: null, linkedRunId: ''
      }, null, 2));
      await importSnapshot(goodFile);
      await waitUntil(async () => {
        const p = await storedProj(projectId);
        return p.snapshots && p.snapshots.length === 4;
      }, 'imported snapshot saved');
      let p = await storedProj(projectId);
      const imported = p.snapshots[3];
      ok(imported.source === 'import' && imported.mission === 'Imported blocked aisle' && imported.mapZone === 'Aisle 2' && imported.serial === 'DGN-001', 'Imported snapshot keeps its fields and marks source import');
      ok(imported.proposal.ruleId === 'obstacle_blocked_aisle' && imported.proposal.fix === 'widen_obstacle_buffer' && imported.proposal.proposedValue === 25, 'Imported snapshot is evaluated by the rule engine: ' + imported.proposal.ruleId + ' -> ' + imported.proposal.fix + ' ' + imported.proposal.proposedValue);
      ok(imported.decision.status === 'pending', 'Imported snapshot waits for approval');
      includes(await txt(page.locator('#snapshot-list .snapshot-card').first()), 'Imported blocked aisle');
      ok(p.audit.length === 6 && p.audit[5].action === 'snapshot' && p.audit[5].actor === 'Snapshot import', 'Import adds a snapshot audit entry');
      // Import via wrapper object too.
      const wrapFile = path.join(OUT, 'snapshot-import-wrap.json');
      fs.writeFileSync(wrapFile, JSON.stringify({ snapshot: { mission: 'Wrapped import', mapZone: 'Aisle 3', speedSetting: 0.9, obstacleBufferCm: 20, wifiHandoffThresholdDbm: -70, handoffCount10Min: 2, batteryPct: 60, chargerState: 'idle', errorCodes: 'MAP-MISMATCH', engineerNote: 'wrapped' } }));
      await importSnapshot(wrapFile);
      await waitUntil(async () => {
        const q = await storedProj(projectId);
        return q.snapshots.length === 5;
      }, 'wrapped import saved');
      p = await storedProj(projectId);
      ok(p.snapshots[4].proposal.fix === 'trim_map_zone' && p.snapshots[4].proposal.proposedValue === 'Aisle 3', 'Wrapped snapshot import resolves trim_map_zone to the snapshot zone');
      // Bad JSON shows a dialog, not a native alert.
      const badFile = path.join(OUT, 'snapshot-bad.json');
      fs.writeFileSync(badFile, '{ not json');
      await importSnapshot(badFile);
      await page.locator('#modal-root .modal').waitFor();
      includes(await txt(page.locator('#modal-root .modal')), 'Snapshot import failed');
      includes(await txt(page.locator('#modal-root .modal')), 'not valid JSON');
      await page.locator('#modal-root [data-action="close-modal"]').first().click();
      await page.locator('#modal-root .modal').waitFor({ state: 'detached' });
      const badValues = path.join(OUT, 'snapshot-bad-values.json');
      fs.writeFileSync(badValues, JSON.stringify({ mission: 'Bad values', mapZone: 'Aisle 1', speedSetting: 99, obstacleBufferCm: 10, wifiHandoffThresholdDbm: -70, handoffCount10Min: 0, batteryPct: 50, chargerState: 'idle', errorCodes: '' }));
      await importSnapshot(badValues);
      await page.locator('#modal-root .modal').waitFor();
      includes(await txt(page.locator('#modal-root .modal')), 'between 0.1 and 20');
      await page.locator('#modal-root [data-action="close-modal"]').first().click();
      await page.locator('#modal-root .modal').waitFor({ state: 'detached' });
      p = await storedProj(projectId);
      ok(p.snapshots.length === 5, 'Rejected snapshot imports do not change the project');
    });

    await step('Diagnostics and simulator', 'Simulator engine: clean run, each injected fault, diagnostic reasons, fixes and all event types', async () => {
      const simResult = await page.evaluate(() => {
        const RO = window.Caranthir;
        const allEvents = new Set();
        function make(faults) {
          let diag = null;
          const engine = RO.Sim.create({ onStall: (d) => { diag = d; return { id: 'snap_test' }; }, onRunEnd: () => {} });
          (faults || []).forEach((f) => engine.setFault(f, true));
          return { engine, getDiag: () => diag, clearDiag: () => { diag = null; } };
        }
        function soak(engine, until) {
          for (let i = 0; i < 3000; i += 1) {
            engine.tick(0.5);
            engine.getState().events.forEach((e) => allEvents.add(e.type));
            if (until(engine.getState())) break;
          }
          engine.getState().events.forEach((e) => allEvents.add(e.type));
        }
        const cases = {};
        // Clean run.
        {
          const t = make([]);
          t.engine.startMission({ mission: 'Clean', targetSeconds: 60 });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          const s = t.engine.getState();
          cases.clean = { result: s.lastRun && s.lastRun.result, actual: s.lastRun && s.lastRun.actualSeconds, events: s.events.map((e) => e.type) };
        }
        // Wi-Fi dead zone: stalls, proposes -62, apply resumes and passes.
        {
          const t = make(['wifi_dead_zone']);
          t.engine.startMission({ mission: 'Wifi', targetSeconds: 60 });
          soak(t.engine, (s) => s.state === 'faulted');
          const diag = t.getDiag();
          const p = RO.Rules.evaluate(diag);
          const applied = t.engine.applyFix(p.fix, p.proposedValue, { snapshotId: 'snap_test' });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          const s = t.engine.getState();
          cases.wifi = { diag, p, applied, result: s.lastRun.result, actual: s.lastRun.actualSeconds, threshold: s.wifiThreshold };
        }
        // Blocked aisle: widen buffer and resume.
        {
          const t = make(['blocked_aisle']);
          t.engine.startMission({ mission: 'Blocked', targetSeconds: 60 });
          soak(t.engine, (s) => s.state === 'faulted');
          const diag = t.getDiag();
          const p = RO.Rules.evaluate(diag);
          const applied = t.engine.applyFix(p.fix, p.proposedValue, { snapshotId: 's2' });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          cases.blocked = { diag, p, applied, result: t.engine.getState().lastRun.result, buffer: t.engine.getState().obstacleBufferCm };
        }
        // Slow zone: takes longer than the clean run.
        {
          const t = make(['slow_zone']);
          t.engine.startMission({ mission: 'Slow', targetSeconds: 60 });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          cases.slow = { actual: t.engine.getState().lastRun.actualSeconds, result: t.engine.getState().lastRun.result };
        }
        // Stuck charging: pause and resume completes charging and the mission.
        {
          const t = make(['stuck_charging']);
          t.engine.startMission({ mission: 'Charger', targetSeconds: 60 });
          soak(t.engine, (s) => s.state === 'faulted');
          const diag = t.getDiag();
          const p = RO.Rules.evaluate(diag);
          const applied = t.engine.applyFix(p.fix, p.proposedValue, { snapshotId: 's3' });
          const s = t.engine.getState();
          cases.charger = { diag, p, applied, lastRun: s.lastRun && s.lastRun.result, chargerState: s.chargerState };
        }
        // Map mismatch: trim zone and resume.
        {
          const t = make(['map_mismatch']);
          t.engine.startMission({ mission: 'Map', targetSeconds: 60 });
          soak(t.engine, (s) => s.state === 'faulted');
          const diag = t.getDiag();
          const p = RO.Rules.evaluate(diag);
          const applied = t.engine.applyFix(p.fix, p.proposedValue, { snapshotId: 's4' });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          cases.map = { diag, p, applied, result: t.engine.getState().lastRun.result };
        }
        // Low battery: fails the mission and escalates.
        {
          const t = make(['low_battery']);
          t.engine.startMission({ mission: 'Battery', targetSeconds: 60 });
          soak(t.engine, (s) => !s.active && !!s.lastRun);
          const diag = t.getDiag();
          const p = RO.Rules.evaluate(diag);
          cases.battery = { diag, p, result: t.engine.getState().lastRun && t.engine.getState().lastRun.result };
        }
        // Intervention counter and abort.
        {
          const t = make([]);
          t.engine.startMission({ mission: 'Abort', targetSeconds: 60 });
          t.engine.tick(1);
          t.engine.logIntervention();
          const run = t.engine.abortMission();
          t.engine.getState().events.forEach((e) => allEvents.add(e.type));
          t.engine.reset();
          const s = t.engine.getState();
          cases.abort = { run, interventions: run && run.interventions, state: s.state, zone: s.zone, elapsed: s.elapsedSeconds };
        }
        return { cases, eventTypes: Array.from(allEvents).sort() };
      });
      const c = simResult.cases;
      ok(c.clean.result === 'pass' && c.clean.actual > 0 && c.clean.actual <= 60, 'Clean simulated run passes within target: ' + c.clean.result + ' ' + c.clean.actual);
      for (const type of ['mission_started', 'zone_entered', 'wifi_handoff', 'docked', 'mission_completed']) ok(c.clean.events.includes(type), 'Clean run emits ' + type + ' (got ' + c.clean.events.join(',') + ')');
      ok(c.wifi.p.ruleId === 'wifi_dead_zone_handoff' && c.wifi.p.fix === 'raise_wifi_handoff' && c.wifi.p.proposedValue === -62, 'Wi-Fi stall proposes raising the threshold to -62 dBm');
      ok(c.wifi.diag.mapZone === 'Aisle 4' && /WIFI-DEAD-ZONE/.test(c.wifi.diag.errorCodes) && c.wifi.diag.batteryPct > 0 && c.wifi.diag.chargerState === 'idle', 'Wi-Fi stall snapshot has the snapshot fields');
      includes(c.wifi.p.reason, 'Raise the Wi-Fi handoff threshold to -62 dBm');
      ok(c.wifi.applied.resumed === true && c.wifi.result === 'pass' && c.wifi.threshold === -62, 'Simulated raise_wifi_handoff resumes the mission and it passes: ' + JSON.stringify({ resumed: c.wifi.applied.resumed, result: c.wifi.result, actual: c.wifi.actual, threshold: c.wifi.threshold }));
      ok(c.blocked.p.fix === 'widen_obstacle_buffer' && c.blocked.p.proposedValue === 25 && c.blocked.applied.resumed === true && c.blocked.result === 'pass' && c.blocked.buffer === 25, 'Blocked aisle proposes widening the buffer to 25 cm, resumes and passes');
      includes(c.blocked.diag.errorCodes, 'OBS-BLOCKED');
      ok(c.slow.actual > c.clean.actual, 'Slow zone mission takes longer than the clean run (' + c.slow.actual + ' s vs ' + c.clean.actual + ' s)');
      ok(c.charger.diag.chargerState === 'fault' && c.charger.p.fix === 'pause_and_resume_mission' && c.charger.applied.completed === true && c.charger.lastRun === 'pass' && c.charger.chargerState === 'charging', 'Stuck charging proposes pause_and_resume_mission and completes charging: ' + JSON.stringify(c.charger.p.fix) + ' ' + JSON.stringify(c.charger.lastRun));
      ok(c.map.diag.mapZone === 'Aisle 3' && c.map.p.fix === 'trim_map_zone' && c.map.p.proposedValue === 'Aisle 3' && c.map.applied.resumed === true && c.map.result === 'pass', 'Map mismatch proposes trimming Aisle 3 and resumes');
      ok(c.battery.diag.errorCodes === 'LOW-BATTERY' && c.battery.p.ruleId === 'low_battery_dock' && c.battery.p.fix === 'escalate_to_vendor' && c.battery.p.escalated === true && c.battery.result === 'fail', 'Low battery fails the mission and escalates to vendor');
      ok(c.abort.interventions === 1 && c.abort.state === 'idle' && c.abort.zone === 'Dock 1' && c.abort.elapsed === 0, 'Abort records the intervention; reset clears the simulator state');
      for (const type of ['mission_started', 'zone_entered', 'wifi_handoff', 'low_wifi', 'obstacle_detected', 'intervention_needed', 'intervention_logged', 'docked', 'battery_low', 'mission_completed', 'mission_failed']) ok(simResult.eventTypes.includes(type), 'Simulator emits ' + type + ' (got ' + simResult.eventTypes.join(',') + ')');
    });

    await step('Diagnostics and simulator', 'Simulator manual flow: draw the warehouse, inject blocked aisle, stall, diagnose, approve, SIMULATED APPLY, resume and record the run; Reset clears state', async () => {
      await openTab(page, 'simulator');
      await page.locator('#sim-canvas').waitFor();
      await page.waitForTimeout(500);
      const canvasInfo = await page.evaluate(() => {
        const c = document.getElementById('sim-canvas');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const colors = new Set();
        for (let i = 0; i < d.length; i += 4 * 997) colors.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
        return { w: c.width, h: c.height, colors: colors.size, cssW: c.getBoundingClientRect().width };
      });
      ok(canvasInfo.w === 900 && canvasInfo.h === 540 && canvasInfo.colors >= 6, 'Canvas holds the drawn warehouse: ' + JSON.stringify(canvasInfo));
      ok(canvasInfo.cssW > 400, 'Canvas fills the tablet panel width');
      ok((await page.locator('.sim-fault-btn').count()) === 6, 'Six fault injection buttons are shown');
      const faultText = await txt(page.locator('.sim-faults'));
      for (const term of ['Wi-Fi dead zone', 'Blocked aisle', 'Slow zone', 'Stuck charging', 'Map mismatch', 'Low battery', 'Aisle 4', 'Aisle 2', 'Aisle 3', 'Dock 2']) includes(faultText, term, 'Fault buttons');
      ok((await page.locator('#sim-state').innerText()) === 'Idle', 'Simulator starts idle');
      await page.locator('#sim-multiplier').selectOption('20');
      await page.locator('#sim-mission').fill('Blocked aisle run');
      await page.locator('[data-action="sim-fault"][data-fault="blocked_aisle"]').click();
      await waitUntil(async () => (await page.locator('[data-action="sim-fault"][data-fault="blocked_aisle"]').getAttribute('aria-pressed')) === 'true', 'blocked aisle fault active');
      await page.locator('[data-action="sim-start"]').click();
      const simCard = page.locator('#sim-snapshot-list .snapshot-card[data-decision="pending"][data-fix="widen_obstacle_buffer"]').first();
      await simCard.waitFor({ timeout: 15000 });
      await waitUntil(async () => (await page.locator('#sim-state').innerText()) === 'Faulted', 'faulted simulator state', 4000);
      ok((await page.locator('#sim-state').innerText()) === 'Faulted', 'A stalled simulator shows Faulted state');
      let p = await storedProj(projectId);
      let snap = p.snapshots[p.snapshots.length - 1];
      ok(snap.source === 'simulator' && snap.mission === 'Blocked aisle run' && snap.proposal.ruleId === 'obstacle_blocked_aisle' && snap.proposal.fix === 'widen_obstacle_buffer' && snap.proposal.proposedValue === 25, 'Simulator stall creates a snapshot with rule obstacle_blocked_aisle -> widen 25 cm: ' + snap.proposal.ruleId);
      includes(snap.errorCodes, 'OBS-BLOCKED');
      const scoped = page.locator('#sim-snapshot-list .snapshot-card[data-snapshot-id="' + snap.id + '"]');
      ok((await scoped.count()) === 1 && (await scoped.getAttribute('data-decision')) === 'pending', 'New simulator snapshot waits for approval');
      ok((await scoped.locator('[data-action="sim-apply"]').count()) === 0, 'SIMULATED APPLY is hidden on a pending snapshot');
      const eventTypes = await page.locator('.sim-event').evaluateAll((els) => [...new Set(els.map((e) => e.dataset.eventType))]);
      for (const type of ['mission_started', 'zone_entered', 'obstacle_detected', 'intervention_needed']) ok(eventTypes.includes(type), 'Simulator event log includes ' + type + ' (got ' + eventTypes.join(',') + ')');
      includes(await txt(page.locator('#sim-events')), 'obstacle_detected');
      await page.locator('[data-action="sim-intervention"]').click();
      await waitUntil(async () => (await page.locator('#sim-interventions').innerText()) === '1', 'intervention logged');
      includes(await txt(page.locator('#sim-events')), 'intervention_logged');
      // Approve inside the simulator card (approver defaults to the project engineer).
      await scoped.locator('.snap-approver').fill('Priya Nair');
      await scoped.locator('[data-action="snapshot-approve"]').click();
      await waitUntil(async () => (await page.locator('#sim-snapshot-list .snapshot-card[data-snapshot-id="' + snap.id + '"]').getAttribute('data-decision')) === 'approved', 'simulator snapshot approved');
      const applyBtn = scoped.locator('[data-action="sim-apply"]').first();
      await applyBtn.waitFor({ timeout: 4000 });
      ok((await applyBtn.innerText()).trim().toUpperCase() === 'SIMULATED APPLY', 'Apply button is labelled SIMULATED APPLY, got: ' + (await applyBtn.innerText()).trim());
      ok((await applyBtn.evaluate((el) => el.classList.contains('btn-simulated-apply'))), 'Apply button has the distinct simulator style');
      const applyStyle = await applyBtn.evaluate((el) => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, color: cs.color, border: cs.borderStyle }; });
      ok(applyStyle.color !== 'rgb(255, 253, 248)', 'SIMULATED APPLY does not use the normal primary button colours: ' + JSON.stringify(applyStyle));
      const applyNote = await txt(scoped.locator('.sim-apply-note'));
      includes(applyNote, 'Simulator only');
      includes(applyNote, 'No command is sent to a robot');
      await applyBtn.click();
      await waitUntil(async () => {
        const q = await storedProj(projectId);
        const s2 = q.snapshots.find((s) => s.id === snap.id);
        return s2 && s2.applied && s2.applied.simulated === true;
      }, 'simulated apply recorded');
      p = await storedProj(projectId);
      snap = p.snapshots.find((s) => s.id === snap.id);
      ok(snap.applied.simulated === true && snap.applied.fix === 'widen_obstacle_buffer' && snap.applied.value === 25 && snap.applied.by === 'Priya Nair', 'Simulated apply stores the fix, value, actor and simulated flag');
      const lastAudit = p.audit[p.audit.length - 1];
      ok(lastAudit.action === 'simulated_apply' && lastAudit.actor === 'Priya Nair', 'Audit gets a simulated_apply entry with the actor');
      includes(lastAudit.detail, 'SIMULATED APPLY');
      includes(lastAudit.detail.toLowerCase(), 'simulator only');
      includes(lastAudit.detail.toLowerCase(), 'no robot contacted');
      includes(await txt(page.locator('#sim-caption')), 'SIMULATED APPLY');
      // Mission resumes and the run is recorded as a measured test run.
      await waitUntil(async () => {
        const q = await storedProj(projectId);
        return q.runs && q.runs.length === 1;
      }, 'simulated run recorded', 15000);
      p = await storedProj(projectId);
      const simRun = p.runs[0];
      ok(simRun.mission === 'Blocked aisle run' && simRun.targetSeconds === 60 && simRun.actualSeconds > 0, 'Simulator records mission, target and actual cycle time: ' + JSON.stringify(simRun));
      ok(simRun.interventions === 1, 'Simulator run stores logged human interventions (got ' + simRun.interventions + ')');
      ok(simRun.result === (simRun.actualSeconds <= 60 ? 'pass' : 'fail'), 'Simulated run result follows target vs actual (' + simRun.result + ' at ' + simRun.actualSeconds + ' s)');
      includes(simRun.note, 'Simulator run');
      ok(!!simRun.savedAt, 'Simulated run has a saved timestamp');
      const evNow = await page.locator('.sim-event').evaluateAll((els) => [...new Set(els.map((e) => e.dataset.eventType))]);
      ok(evNow.includes('docked'), 'Resumed mission docks (events: ' + evNow.join(',') + ')');
      ok(evNow.includes('mission_completed') || evNow.includes('mission_failed'), 'Resumed mission ends with mission_completed or mission_failed');
      // Reset clears simulator state but keeps the record.
      await page.locator('[data-action="sim-reset"]').click();
      await page.waitForTimeout(300);
      ok((await page.locator('#sim-state').innerText()) === 'Idle' && (await page.locator('#sim-zone').innerText()) === 'Dock 1' && (await page.locator('#sim-elapsed').innerText()) === '0.0 s', 'Reset returns the robot to idle at Dock 1 with zero elapsed time');
      ok((await page.locator('#sim-battery').innerText()) === '100%' && (await page.locator('[data-action="sim-fault"][data-fault="blocked_aisle"]').getAttribute('aria-pressed')) === 'false', 'Reset restores battery and clears faults');
      ok((await page.locator('.sim-event').count()) === 0 && (await txt(page.locator('#sim-events'))).includes('No events yet'), 'Reset clears the event log');
      p = await storedProj(projectId);
      ok(p.runs.length === 1 && p.snapshots.length === 6 && p.audit.length === 10, 'Reset keeps recorded runs, snapshots and audit entries (' + p.runs.length + '/' + p.snapshots.length + '/' + p.audit.length + ')');
      await openTab(page, 'diagnostics');
      ok((await page.locator('.diag-stack [data-action="sim-apply"]').count()) === 0, 'SIMULATED APPLY never appears in Diagnostics');
    });

    await step('Diagnostics and simulator', 'Run demo scenario: clean run passes, Wi-Fi dead zone fails, snapshot and rule propose -62 dBm, out-of-range -52 dBm escalates, approve, SIMULATED APPLY, rerun passes', async () => {
      projectId = await newProject('Demo Flow Customer', 'DMO-002');
      await openTab(page, 'simulator');
      await page.locator('#sim-canvas').waitFor();
      await page.locator('#sim-caption').waitFor();
      includes(await txt(page.locator('#sim-caption')), 'No mission is running');
      await page.locator('#sim-multiplier').selectOption('20');
      await page.locator('[data-action="sim-demo"]').click();
      const caps = [];
      const started = Date.now();
      while (Date.now() - started < 75000) {
        const cap = await page.locator('#sim-caption').innerText().catch(() => '');
        if (cap && caps[caps.length - 1] !== cap) caps.push(cap);
        const disabled = await page.locator('[data-action="sim-demo"]').isDisabled().catch(() => true);
        if (!disabled && /Rerun (passed|finished)/.test(cap)) break;
        await page.waitForTimeout(150);
      }
      const joined = caps.join(' | ');
      for (const term of ['Step 1 of 6', 'Clean run', 'Step 2 of 6', 'Wi-Fi dead zone', 'Step 3 of 6', 'Boundary check', '-52 dBm', '-80 to -60 dBm', 'Step 4 of 6', 'Approve', 'Step 5 of 6', 'SIMULATED APPLY', 'Step 6 of 6', 'Rerun passed', '-62 dBm']) includes(joined, term, 'Demo scenario caption sequence');
      const lastCap = caps[caps.length - 1] || '';
      ok(/Rerun passed in \d+(\.\d+)? s against the 60 s target with the dead zone still injected/.test(lastCap), 'Final demo caption reports the passing rerun: ' + lastCap.slice(0, 180));
      includes(joined, 'No command is sent to a robot');
      const p = await storedProj(projectId);
      ok(p.runs.length === 3, 'Demo scenario records 3 measured test runs, got ' + p.runs.length);
      ok(p.runs[0].result === 'pass' && p.runs[1].result === 'fail' && p.runs[2].result === 'pass', 'Demo runs are pass, fail, pass: ' + p.runs.map((r) => r.result).join(','));
      for (const run of p.runs) {
        ok(run.targetSeconds === 60 && run.actualSeconds > 0 && run.actualSeconds <= 60, 'Demo run stores target 60 and actual within the target: ' + run.actualSeconds);
        includes(run.note, 'Simulator run');
        ok(run.mission === p.runs[0].mission && run.mission.length > 3, 'Every demo run keeps the mission name: ' + run.mission);
      }
      includes(p.runs[0].note, 'mission completed');
      includes(p.runs[1].note, 'stalled in Aisle 4');
      includes(p.runs[2].note, 'raise_wifi_handoff');
      ok(p.runs[0].interventions === 0 && p.runs[1].interventions === 0 && p.runs[2].interventions === 0, 'Demo scenario logs no human interventions');
      ok(p.snapshots.length === 2, 'Demo scenario creates 2 snapshots: ' + p.snapshots.length);
      const wifiSnap = p.snapshots.find((s) => s.source === 'simulator');
      ok(wifiSnap && wifiSnap.proposal.ruleId === 'wifi_dead_zone_handoff' && wifiSnap.proposal.fix === 'raise_wifi_handoff', 'Wi-Fi snapshot uses rule wifi_dead_zone_handoff');
      ok(wifiSnap.proposal.proposedValue === -62 && wifiSnap.proposal.proposedValue >= -80 && wifiSnap.proposal.proposedValue <= -60, 'Proposed Wi-Fi threshold -62 dBm is inside the -80 to -60 dBm range');
      includes(wifiSnap.proposal.reason, 'Raise the Wi-Fi handoff threshold to -62 dBm');
      includes(wifiSnap.proposal.currentText, '-72 dBm');
      ok(wifiSnap.decision.status === 'approved' && wifiSnap.decision.by === 'Demo scenario' && !!wifiSnap.decision.at, 'Wi-Fi snapshot was approved with the approver and time recorded');
      ok(wifiSnap.applied && wifiSnap.applied.simulated === true && wifiSnap.applied.fix === 'raise_wifi_handoff' && wifiSnap.applied.value === -62 && wifiSnap.applied.by === 'Demo scenario', 'Wi-Fi fix has a simulated apply record');
      const boundary = p.snapshots.find((s) => s.source === 'demo');
      ok(boundary && boundary.proposal.ruleId === 'wifi_deep_fade_out_of_range' && boundary.proposal.fix === 'escalate_to_vendor' && boundary.proposal.escalated === true && boundary.proposal.refused === true, 'Boundary snapshot escalates after the out-of-range rule');
      ok(boundary.proposal.proposedValue === -52 && boundary.proposal.originalValue === -52, 'Boundary snapshot keeps the refused -52 dBm value unclamped');
      includes(boundary.proposal.reason, 'outside the allowed range -80 to -60');
      ok(boundary.decision.status === 'pending' && !boundary.applied, 'Escalated boundary snapshot has no approval or apply');
      ok(p.audit.length === 4, 'Demo scenario adds 4 audit entries, got ' + p.audit.length);
      ok(p.audit.map((e) => e.action).join(',') === 'snapshot,snapshot,approval,simulated_apply', 'Audit order: ' + p.audit.map((e) => e.action).join(','));
      ok(p.audit.every((e) => e.actor === 'Demo scenario'), 'All demo audit entries name the actor');
      includes(p.audit[3].detail, 'SIMULATED APPLY');
      includes(p.audit[3].detail.toLowerCase(), 'simulator only');
      includes(p.audit[3].detail.toLowerCase(), 'no robot contacted');
      includes(p.audit[3].detail, 'Raise Wi-Fi handoff threshold');
      ok(p.audit[1].prevHash === p.audit[0].hash && p.audit[2].prevHash === p.audit[1].hash && p.audit[3].prevHash === p.audit[2].hash, 'Demo audit entries are hash-chained');
      const auditCheck = await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('robotops.handover.v1'));
        const proj = state.projects.find((x) => x.serial === 'DMO-002');
        return { audit: RobotIQ.Store.verifyAudit(proj), results: RobotIQ.Store.computeResults(proj) };
      });
      ok(auditCheck.audit.ok === true && auditCheck.audit.count === 4, 'Audit chain verifies after the demo: ' + auditCheck.audit.message);
      ok(auditCheck.results.runCount === 3 && auditCheck.results.passed === 2 && auditCheck.results.mean > 0 && auditCheck.results.median > 0, 'Results compute from the 3 demo runs: mean ' + auditCheck.results.mean + ', median ' + auditCheck.results.median + ', passed ' + auditCheck.results.passed);
      ok(Math.abs(auditCheck.results.mean - (p.runs.reduce((s, r) => s + r.actualSeconds, 0) / 3)) < 0.02, 'Mean cycle time equals the average of the 3 simulated runs');
      ok((await page.locator('#sim-snapshot-list [data-action="sim-apply"]').count()) === 0, 'No SIMULATED APPLY button remains after the demo');
      const demoEvents = await page.locator('.sim-event').evaluateAll((els) => [...new Set(els.map((e) => e.dataset.eventType))]);
      for (const type of ['mission_started', 'zone_entered', 'low_wifi', 'wifi_handoff', 'intervention_needed', 'docked', 'mission_completed', 'mission_failed']) ok(demoEvents.includes(type), 'Demo event log includes ' + type + ' (got ' + demoEvents.join(',') + ')');
      includes(await txt(page.locator('#sim-events')), 'mission_completed');
    });

    await step('Diagnostics and simulator', 'Sign the project, check the freeze, export the PDF with diagnostics, audit trail, results, fix and record hash', async () => {
      await openTab(page, 'checklist');
      await page.locator('[data-action="bulk-set"][data-result="pass"]').click();
      await waitUntil(async () => (await txt(page.locator('.bp-label strong'))) === '100%', 'checklist complete');
      await openTab(page, 'signoff');
      await page.locator('#signoff-typed').fill('Jordan Ellis');
      await page.locator('#signoff-customer').fill('Demo Flow Customer');
      ok((await page.locator('#signoff-result-ack').count()) === 1, 'FAIL result confirmation is shown before signing');
      await page.locator('#signoff-result-ack').check();
      await drawSignature(page);
      await page.locator('#signoff-form button[type="submit"]').click();
      await page.locator('.signed-card').waitFor();
      let p = await storedProj(projectId);
      ok(!!p.signoff && /^RCP-\d{8}-[0-9A-F]{6}$/.test(p.signoff.recordId) && /^[0-9a-f]{64}$/.test(p.signoff.sha256), 'Sign-off records a record ID and SHA-256 hash');
      recordId = p.signoff.recordId;
      recordHash = p.signoff.sha256;
      const signedText = await txt(page.locator('.signed-card'));
      includes(signedText, recordId);
      includes(signedText, recordHash);
      const afterSign = await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('robotops.handover.v1'));
        const proj = state.projects.find((x) => x.serial === 'DMO-002');
        return { hash: RobotIQ.Store.verifyProjectHash(proj), audit: RobotIQ.Store.verifyAudit(proj), signoffCurrent: RobotIQ.Store.isSignoffCurrent(proj) };
      });
      ok(afterSign.hash.state === 'valid' && afterSign.hash.computed === recordHash, 'Record hash recomputes from the full record including diagnostics and audit trail');
      ok(afterSign.signoffCurrent === true && afterSign.audit.ok === true && afterSign.audit.count === 4, 'Signature is current and the audit chain is valid at sign-off');
      // Freeze: diagnostics and simulator are locked while signed.
      await openTab(page, 'diagnostics');
      includes(await txt(page.locator('.diag-stack .notice')), 'This project is signed');
      ok((await page.locator('#snapshot-form').count()) === 0, 'Snapshot form is hidden for a signed project');
      ok((await page.locator('.diag-stack [data-action="snapshot-approve"]').count()) === 0, 'Approve and reject are hidden for a signed project');
      ok((await page.locator('.diag-stack [data-action="sim-apply"]').count()) === 0, 'No apply is offered in Diagnostics');
      ok((await page.locator('#snapshot-list .snapshot-card').count()) === 2, 'Signed record still shows its snapshots');
      await openTab(page, 'simulator');
      includes(await txt(page.locator('.sim-stack .notice')), 'This project is signed');
      ok(await page.locator('[data-action="sim-start"]').isDisabled(), 'Simulator start is disabled for a signed project');
      ok(await page.locator('[data-action="sim-demo"]').isDisabled(), 'Demo scenario button is disabled for a signed project');
      ok((await page.locator('.sim-fault-btn:disabled').count()) === 6, 'All fault buttons are disabled for a signed project');
      ok((await page.locator('[data-action="sim-apply"]').count()) === 0, 'No SIMULATED APPLY button for a signed project');
      // PDF.
      await openTab(page, 'export');
      const pdfFile = path.join(OUT, 'diagnostics-final.pdf');
      const name = await downloadClick(page, page.locator('#export-pdf-btn'), pdfFile);
      const pdf = await readPdf(pdfFile);
      fs.writeFileSync(path.join(OUT, 'diagnostics-final-pdf.txt'), pdf.text);
      console.log('      diagnostics PDF: ' + name + ', ' + pdf.pages + ' pages, ' + fs.statSync(pdfFile).size + ' bytes');
      ok(pdf.pages >= 9, 'PDF has at least 9 pages with diagnostics and audit, got ' + pdf.pages);
      for (const term of ['SECTION 02', 'Measured acceptance results', 'SECTION 03', 'Diagnostics and approved fixes', 'SECTION 04', 'Audit trail', 'CHAIN VALID', 'SECTION 05', 'ISSUES LOG', 'SECTION 06', 'SETTINGS RECORD', 'SECTION 07', 'ACCEPTANCE', 'RUNS RECORDED', 'MEAN CYCLE TIME', 'MEDIAN CYCLE TIME', 'SUCCESS RATE', 'INTERVENTIONS / HOUR', 'TARGET CYCLE TIME', 'Recorded test runs', 'Simulator run', 'wifi_dead_zone_handoff', 'wifi_deep_fade_out_of_range', 'Raise Wi-Fi handoff threshold to -62 dBm', 'Escalate to vendor', 'REFUSED', 'outside the allowed range', 'Approved by Demo scenario', 'SIMULATED APPLY', 'simulator only, no robot contacted', 'SNAPSHOT', 'APPROVAL', 'Record ID: ' + recordId, 'SHA-256 RECORD HASH', recordHash, 'Record fingerprint', 'PASS', 'FAIL']) {
        includes(pdf.text, term, 'Diagnostics PDF text');
      }
      includes(pdf.text.toLowerCase(), 'demo scenario');
      includes(pdf.text.toLowerCase(), 'stalled in aisle 4');
      includes(pdf.text, 'Page 1 of ' + pdf.pages);
      ok(forbidden(pdf.text).length === 0, 'Diagnostics PDF has no forbidden words: ' + forbidden(pdf.text).join(', '));
      ok((pdf.text.match(/Page \d+ of \d+/g) || []).length >= pdf.pages, 'Every PDF page has a Page X of Y footer');
    });

    await step('Diagnostics and simulator', 'Verify file checks the SHA-256 hash and the audit chain of a backup; tampering is reported; a fresh device reimports and verifies', async () => {
      await openTab(page, 'export');
      const backupFile = path.join(OUT, 'diagnostics-backup.json');
      const backupName = await downloadClick(page, page.locator('[data-action="export-json"]'), backupFile);
      ok(backupName.endsWith('.json'), 'JSON backup filename ends with .json');
      const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      ok(backup.project.runs.length === 3 && backup.project.snapshots.length === 2 && backup.project.audit.length === 4, 'JSON backup includes runs, snapshots and audit trail: ' + backup.project.runs.length + '/' + backup.project.snapshots.length + '/' + backup.project.audit.length);
      ok(backup.project.snapshots.every((s) => s.proposal && s.decision && s.applied !== undefined), 'Backup snapshots keep proposal, decision and simulated apply fields');
      ok(backup.project.audit.every((e) => /^[0-9a-f]{64}$/.test(e.hash) && /^[0-9a-f]{64}$/.test(e.prevHash)), 'Backup audit entries keep hash links');

      async function verifyFile(file, scope) {
        const pg = scope || page;
        const [chooser] = await Promise.all([pg.waitForEvent('filechooser'), pg.locator('[data-action="verify-file"]').first().click()]);
        await chooser.setFiles(file);
        await pg.locator('.verify-item').first().waitFor();
        return pg.locator('.verify-item').first();
      }
      async function closeVerify() {
        await page.locator('.modal-actions [data-action="close-modal"]').click();
        await page.locator('.modal').waitFor({ state: 'detached' });
      }

      let item = await verifyFile(backupFile);
      ok((await item.getAttribute('data-state')) === 'valid', 'Original signed backup verifies as valid');
      includes(await txt(item), 'The record matches the signed SHA-256 hash');
      includes(await txt(item), recordHash);
      includes(await txt(item), recordId);
      includes(await txt(item), 'FAIL (3 runs)');
      let auditRow = item.locator('.verify-audit');
      ok((await auditRow.getAttribute('data-audit-state')) === 'valid', 'Verify file shows the audit chain as valid');
      includes(await txt(auditRow), 'VALID (4 entries)');
      await closeVerify();

      const tampered = JSON.parse(JSON.stringify(backup));
      tampered.project.audit[0].detail = 'TAMPERED AFTER SIGN-OFF';
      tampered.project.runs[0].note = 'Changed note';
      const tamperedFile = path.join(OUT, 'diagnostics-backup-tampered.json');
      fs.writeFileSync(tamperedFile, JSON.stringify(tampered));
      item = await verifyFile(tamperedFile);
      ok((await item.getAttribute('data-state')) === 'changed', 'Tampered backup is reported as changed');
      includes(await txt(item), 'does not match the signed hash');
      auditRow = item.locator('.verify-audit');
      ok((await auditRow.getAttribute('data-audit-state')) === 'broken', 'Verify file shows the audit chain as broken');
      includes(await txt(auditRow), 'Audit chain broken at entry #1');
      const hashes = await page.locator('.verify-item .verify-hash').allInnerTexts();
      ok(hashes.length === 2 && hashes[0].trim() === recordHash && hashes[1].trim() !== recordHash && /^[0-9a-f]{64}$/.test(hashes[1].trim()), 'Tampered backup recomputes a different 64-character hash');
      await closeVerify();

      // Fresh device reimport.
      const ctx2 = await browser.newContext({ viewport: { width: 1024, height: 800 } });
      const page2 = await ctx2.newPage();
      const errors2 = [];
      watch(page2, errors2);
      await page2.goto(BASE, { waitUntil: 'networkidle' });
      await page2.locator('.empty-projects').waitFor();
      const [impChooser] = await Promise.all([page2.waitForEvent('filechooser'), page2.locator('.empty-projects [data-action="import-json"]').click()]);
      await impChooser.setFiles(backupFile);
      await page2.locator('.check-item').first().waitFor({ timeout: 15000 });
      const freshCheck = await page2.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('robotops.handover.v1'));
        const proj = state.projects[0];
        return { hash: RobotIQ.Store.verifyProjectHash(proj), audit: RobotIQ.Store.verifyAudit(proj), snapshots: proj.snapshots.length, runs: proj.runs.length, signoff: proj.signoff && proj.signoff.recordId, auditEntries: proj.audit.length, simApply: proj.audit.filter((e) => e.action === 'simulated_apply').length };
      });
      ok(freshCheck.hash.state === 'valid' && freshCheck.hash.computed === recordHash && freshCheck.signoff === recordId, 'Reimported backup hash verifies on a fresh device');
      ok(freshCheck.audit.ok === true && freshCheck.auditEntries === 4 && freshCheck.simApply === 1, 'Reimported audit chain verifies with its simulated apply entry');
      ok(freshCheck.snapshots === 2 && freshCheck.runs === 3, 'Reimported backup keeps snapshots and measured runs');
      await page2.locator('.tabs a[href$="/diagnostics"]').click();
      await page2.locator('#audit-section').waitFor();
      ok((await page2.locator('#audit-status').getAttribute('data-audit-state')) === 'valid', 'Fresh device Diagnostics shows the audit chain as valid');
      includes(await txt(page2.locator('#audit-section')), 'SIMULATED APPLY');
      ok((await page2.locator('#snapshot-list .snapshot-card').count()) === 2, 'Fresh device shows the 2 recorded snapshots');
      await openTab(page2, 'export');
      await verifyFile(backupFile, page2);
      ok((await page2.locator('.verify-item').first().getAttribute('data-state')) === 'valid', 'Fresh device verify-file reports valid');
      ok((await page2.locator('.verify-audit').first().getAttribute('data-audit-state')) === 'valid', 'Fresh device verify-file audit row is valid');
      ok(errors2.length === 0, 'Fresh device browser errors: ' + errors2.join(' | '));
      await ctx2.close();
    });

    await step('Diagnostics and simulator', 'Diagnostics and Simulator stay usable on 390 px and 320 px screens with no overflow or undersized controls', async () => {
      const issuesFound = [];
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const tab of ['diagnostics', 'simulator']) {
          await openTab(page, tab);
          await page.waitForTimeout(400);
          const m = await page.evaluate(() => {
            const tabs = document.querySelector('.tabs-inner');
            const active = document.querySelector('.tabs .tab.is-active');
            const rects = active && tabs ? { tab: active.getBoundingClientRect(), nav: tabs.getBoundingClientRect() } : null;
            const small = Array.from(document.querySelectorAll('.panel button, .panel a.btn, .panel select, .panel input'))
              .filter((el) => {
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) return false;
                return r.height < 33.5 || r.width < 20;
              })
              .map((el) => ({ tag: el.tagName, cls: String(el.className).slice(0, 30), text: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 24), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) }));
            return { docW: document.documentElement.scrollWidth, bodyW: document.body.scrollWidth, innerW: window.innerWidth, tabVisible: rects ? (rects.tab.left >= rects.nav.left - 1 && rects.tab.right <= rects.nav.right + 1) : true, small };
          });
          if (m.docW > m.innerW + 1 || m.bodyW > m.innerW + 1) issuesFound.push(width + ' ' + tab + ': horizontal overflow doc=' + m.docW + ' body=' + m.bodyW + ' inner=' + m.innerW);
          if (!m.tabVisible) issuesFound.push(width + ' ' + tab + ': active tab not scrolled into view');
          if (m.small.length) issuesFound.push(width + ' ' + tab + ': controls under 34px high -> ' + JSON.stringify(m.small.slice(0, 4)));
        }
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      ok(issuesFound.length === 0, 'Diagnostics/Simulator responsive issues:\n      ' + issuesFound.join('\n      '));
    });

    await step('Diagnostics and simulator', 'No browser errors and no network requests to any robot or third party except the PDF library', async () => {
      ok(errors.length === 0, 'Browser errors: ' + errors.join(' | '));
      const external = reqs.filter((u) => !u.startsWith(BASE) && !u.startsWith('blob:') && !u.startsWith('data:') && !u.includes('cdnjs.cloudflare.com/ajax/libs/jspdf/'));
      ok(external.length === 0, 'Unexpected network requests: ' + external.slice(0, 5).join(', '));
    });
    await ctx.close();
  }

  /* ============================================================
     SUITE 6: Responsive overflow and target sizes
     ============================================================ */
  {
    const errors = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    global.__page = page;
    watch(page, errors);

    await step('Responsive', 'No horizontal page overflow or undersized controls at 320 to 1440 px', async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Load demo project' }).first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.locator('.check-item').first().waitFor();
      const widths = [320, 360, 375, 390, 414, 540, 768, 820, 1024, 1280, 1440];
      const states = ['projects', 'checklist', 'issues', 'settings', 'signoff', 'export'];
      const issuesFound = [];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        for (const state of states) {
          if (state === 'projects') {
            await gotoProjects(page);
          } else {
            if ((await page.locator('.tabs').count()) === 0) {
              await page.locator('.project-card .project-link').first().click();
              await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
              await page.locator('.check-item').first().waitFor();
            }
            await openTab(page, state);
          }
          await page.waitForTimeout(320);
          const metrics = await page.evaluate(() => {
            const tabs = document.querySelector('.tabs-inner');
            const active = document.querySelector('.tabs .tab.is-active');
            const rects = active && tabs ? { tab: active.getBoundingClientRect(), nav: tabs.getBoundingClientRect() } : null;
            const smallTargets = Array.from(document.querySelectorAll('button, a.tab, a.btn, .jump-chip'))
              .filter((el) => {
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) return false;
                if (el.classList.contains('link-btn') || el.closest('.sc-history')) return false;
                if (el.tagName === 'A' && !el.classList.contains('tab') && !el.classList.contains('btn') && !el.classList.contains('jump-chip')) return false;
                return r.height < 33.5 || r.width < 20;
              })
              .map((el) => ({ tag: el.tagName, cls: el.className, text: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 28), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) }));
            return {
              docW: document.documentElement.scrollWidth,
              bodyW: document.body.scrollWidth,
              innerW: window.innerWidth,
              tabVisible: rects ? (rects.tab.left >= rects.nav.left - 1 && rects.tab.right <= rects.nav.right + 1) : true,
              smallTargets
            };
          });
          if (metrics.docW > metrics.innerW + 1 || metrics.bodyW > metrics.innerW + 1) issuesFound.push(width + ' ' + state + ': horizontal overflow doc=' + metrics.docW + ' body=' + metrics.bodyW + ' inner=' + metrics.innerW);
          if (!metrics.tabVisible) issuesFound.push(width + ' ' + state + ': active tab not scrolled into view');
          if (metrics.smallTargets.length) issuesFound.push(width + ' ' + state + ': controls under 34px high -> ' + JSON.stringify(metrics.smallTargets.slice(0, 5)));
        }
      }
      ok(issuesFound.length === 0, 'Responsive issues:\n      ' + issuesFound.join('\n      '));
    });

    await step('Responsive', 'Key tap targets are at least 44 px high on a 390 px phone', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => { location.hash = '#/projects'; });
      await page.locator('.landing').waitFor();
      await page.waitForTimeout(120);
      const heroHeights = await page.locator('.hero-actions .btn, .hero-import-row .link-btn').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
      ok(heroHeights.every((h) => h >= 44), 'Hero actions min height: ' + JSON.stringify(heroHeights));
      await page.locator('.project-card .project-link').first().click();
      await page.waitForURL(/#\/p\/[^/]+\/checklist$/);
      await page.waitForTimeout(180);
      const checkHeights = await page.evaluate(() => {
        const seg = document.querySelector('.seg-btn');
        const photo = document.querySelector('.btn-photo');
        const jump = document.querySelector('.jump-chip');
        const note = document.querySelector('.notes-input');
        return { seg: Math.round(seg.getBoundingClientRect().height), photo: Math.round(photo.getBoundingClientRect().height), jump: Math.round(jump.getBoundingClientRect().height), note: Math.round(note.getBoundingClientRect().height) };
      });
      ok(Object.values(checkHeights).every((h) => h >= 44), 'Checklist controls min height: ' + JSON.stringify(checkHeights));
      await openTab(page, 'issues');
      const filterH = await page.locator('.filter-btn').first().evaluate((el) => Math.round(el.getBoundingClientRect().height));
      ok(filterH >= 44, 'Filter button height ' + filterH);
      await openTab(page, 'signoff');
      await page.locator('.signed-card').waitFor();
      await page.locator('[data-action="clear-signoff"]').click();
      await page.locator('.modal [data-confirm-ok]').waitFor();
      await page.locator('.modal [data-confirm-ok]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
      await page.locator('#signoff-form').waitFor();
      const sig = await page.locator('#signature-canvas').boundingBox();
      ok(sig && sig.height >= 160 && sig.width >= 280, 'Signature pad is large enough on phone: ' + JSON.stringify(sig));
    });

    await step('Responsive', 'No page errors during responsive checks', async () => {
      ok(errors.filter((e) => !e.startsWith('console:')).length === 0, 'Page errors: ' + errors.filter((e) => !e.startsWith('console:')).join(' | '));
    });
    await ctx.close();
  }

  await browser.close();
  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log('\n==================================================');
  console.log('SUMMARY: ' + passed + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
  if (failed.length) {
    for (const f of failed) console.log('FAILED: [' + f.suite + '] ' + f.name + ' -> ' + f.error);
    process.exit(1);
  }
})().catch(async (error) => {
  console.error('\nSUITE ABORTED: ' + error.message);
  console.log('Completed before abort: ' + results.filter((r) => r.ok).length + ' passed, ' + results.filter((r) => !r.ok).length + ' failed');
  try { if (browser) await browser.close(); } catch (e) { /* ignore */ }
  process.exit(1);
});
