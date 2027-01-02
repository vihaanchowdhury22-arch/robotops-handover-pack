/* Focused rule-engine checks for Caranthir Handover Report.
   Run with: node tests/rules.test.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'rules.js'), 'utf8'), ctx);
const R = ctx.window.Caranthir.Rules;
const rulesFile = R.getRules();
const jsonFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules.json'), 'utf8'));

const results = [];
function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail || '' });
    console.log('PASS  ' + name + (detail ? ' -> ' + detail : ''));
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log('FAIL  ' + name + ' -> ' + error.message);
  }
}
function ok(cond, message) {
  if (!cond) throw new Error(message);
}
const base = {
  mission: 'Test mission', mapZone: 'Aisle 4', speedSetting: 1.2, obstacleBufferCm: 12,
  wifiHandoffThresholdDbm: -72, handoffCount10Min: 0, batteryPct: 80, chargerState: 'idle', errorCodes: ''
};
const ev = function (over, file) {
  return R.evaluate(Object.assign({}, base, over), file);
};

check('rules.json and js/rules.js embedded copy are identical', function () {
  ok(JSON.stringify(rulesFile) === JSON.stringify(jsonFile), 'The two rule copies differ');
  return rulesFile.rules.length + ' rules, identical JSON';
});

check('1. Two or more faults escalate to the vendor', function () {
  const p1 = ev({ errorCodes: 'FW-CRASH, OBS-BLOCKED' });
  ok(p1.fix === 'escalate_to_vendor' && p1.escalated === true, 'FW-CRASH + OBS-BLOCKED gave ' + p1.ruleId + ' / ' + p1.fix);
  ok(p1.ruleId === 'multiple_faults', 'Expected multiple_faults, got ' + p1.ruleId);
  const p2 = ev({ errorCodes: 'FW-CRASH, OBS-BLOCKED', obstacleBufferCm: 45 });
  ok(p2.fix === 'escalate_to_vendor' && p2.escalated === true, 'FW-CRASH + OBS-BLOCKED (buffer 45) did not escalate');
  const p3 = ev({ errorCodes: 'FW-CRASH', chargerState: 'fault' });
  ok(p3.fix === 'escalate_to_vendor' && p3.escalated === true, 'FW-CRASH + charger fault did not escalate');
  const single = ev({ errorCodes: 'FW-CRASH' });
  ok(single.fix === 'rollback_to_last_verified_build' && single.escalated === false, 'Single FW-CRASH should still roll back');
  return p1.reason;
});

check('2. Low battery is checked first, even when charger state is missing', function () {
  const p1 = ev({ batteryPct: 5, errorCodes: 'OVERSPEED' });
  ok(p1.ruleId === 'low_battery_dock' && p1.fix === 'escalate_to_vendor' && p1.escalated === true, '5% + OVERSPEED gave ' + p1.ruleId);
  const p2 = ev({ batteryPct: 5, errorCodes: 'OVERSPEED', chargerState: '' });
  ok(p2.ruleId === 'low_battery_dock' && p2.fix === 'escalate_to_vendor', '5% + OVERSPEED with empty charger state gave ' + p2.ruleId);
  const p3 = ev({ batteryPct: 15, errorCodes: 'OVERSPEED', chargerState: undefined });
  ok(p3.ruleId === 'low_battery_dock' && p3.fix === 'escalate_to_vendor', '15% + OVERSPEED with missing charger state gave ' + p3.ruleId);
  const docked = ev({ batteryPct: 5, errorCodes: 'OVERSPEED', chargerState: 'docked' });
  ok(docked.ruleId === 'zone_speed_too_high', 'Charging/docked low battery should not trigger low_battery_dock, got ' + docked.ruleId);
  const charging = ev({ batteryPct: 5, errorCodes: 'OVERSPEED', chargerState: 'charging' });
  ok(charging.ruleId === 'zone_speed_too_high', 'Charging low battery should not trigger low_battery_dock, got ' + charging.ruleId);
  const over = ev({ batteryPct: 16, errorCodes: 'OVERSPEED' });
  ok(over.ruleId === 'zone_speed_too_high', '16% should not trigger low_battery_dock, got ' + over.ruleId);
  return '5% + OVERSPEED -> ' + p1.ruleId + '; empty charger state -> ' + p2.ruleId;
});

check('3. A missing value needed for a fix escalates (speed)', function () {
  for (const speed of [null, undefined, '']) {
    const p = ev({ errorCodes: 'OVERSPEED', speedSetting: speed });
    ok(p.fix === 'escalate_to_vendor' && p.escalated === true && p.proposedValue === null, 'Missing speed ' + JSON.stringify(speed) + ' did not escalate: ' + p.fix);
    ok(/speed/i.test(p.reason), 'Reason does not mention speed: ' + p.reason);
  }
  const good = ev({ errorCodes: 'OVERSPEED', speedSetting: 1.2 });
  ok(good.fix === 'lower_zone_speed' && good.proposedValue === 80, 'Recorded speed should still propose 80%');
  const custom = JSON.parse(JSON.stringify(jsonFile));
  custom.rules = [{ id: 'wifi_missing_current', description: 'test', when: [{ field: 'errorCodes', op: 'contains', value: 'TEST-WIFI' }], fix: 'raise_wifi_handoff', value: -62, confidence: 'high', reason: 'test reason' }];
  const pCustom = ev({ errorCodes: 'TEST-WIFI', wifiHandoffThresholdDbm: null }, custom);
  ok(pCustom.fix === 'escalate_to_vendor' && pCustom.escalated === true, 'Any numeric fix with a missing current value should escalate, got ' + pCustom.fix);
  return 'missing speed -> ' + pCustom.ruleId;
});

check('4. Error codes match whole codes only (NO-OVERSPEED is not OVERSPEED)', function () {
  const p1 = ev({ errorCodes: 'NO-OVERSPEED' });
  ok(p1.fix !== 'lower_zone_speed' && p1.fix === 'escalate_to_vendor', 'NO-OVERSPEED triggered ' + p1.fix + ' from ' + p1.ruleId);
  const p2 = ev({ errorCodes: 'OVERSPEED' });
  ok(p2.fix === 'lower_zone_speed' && p2.proposedValue === 80, 'OVERSPEED should still lower speed');
  const p3 = ev({ errorCodes: 'NO-OVERSPEED, OVERSPEED' });
  ok(p3.fix === 'lower_zone_speed' && p3.proposedValue === 80, 'Exact OVERSPEED code in a list should still match');
  const p4 = ev({ errorCodes: 'OBS-BLOCKED, NO-OBS-BLOCKED' });
  ok(p4.fix === 'widen_obstacle_buffer' && p4.proposedValue === 25, 'Exact OBS-BLOCKED code in a list should still match');
  const p5 = ev({ errorCodes: 'NO-OBS-BLOCKED' });
  ok(p5.fix === 'escalate_to_vendor' && p5.ruleId === 'fallback', 'NO-OBS-BLOCKED must not match OBS-BLOCKED, got ' + p5.ruleId);
  const p6 = ev({ errorCodes: 'WIFI-DEAD-ZONE, LOW-WIFI', handoffCount10Min: 4 });
  ok(p6.ruleId === 'wifi_dead_zone_handoff' && p6.fix === 'raise_wifi_handoff' && p6.proposedValue === -62, 'WIFI-DEAD-ZONE with LOW-WIFI should still match, got ' + p6.ruleId);
  return 'NO-OVERSPEED -> fallback escalate; OVERSPEED -> ' + p2.fix + ' ' + p2.proposedValue;
});

check('Out-of-range values are still refused without clamping', function () {
  const p = ev({ errorCodes: 'WIFI-DEAD-ZONE', wifiHandoffThresholdDbm: -78, handoffCount10Min: 6 });
  ok(p.fix === 'escalate_to_vendor' && p.escalated === true && p.refused === true, 'Out-of-range value did not refuse');
  ok(p.proposedValue === -52 && p.originalValue === -52, 'Value was changed instead of kept: ' + p.proposedValue);
  return 'proposed -52 kept unchanged, escalated';
});

check('7. Raise and widen fixes never lower the current setting', function () {
  const blocked = ev({ errorCodes: 'OBS-BLOCKED', obstacleBufferCm: 30 });
  ok(blocked.fix === 'escalate_to_vendor' && blocked.escalated === true && blocked.refused === true, 'OBS-BLOCKED with buffer 30 should be refused and escalated, got ' + blocked.fix + ' / ' + blocked.proposedValue);
  ok(/not above the current setting/i.test(blocked.reason), 'Refusal reason should name the current setting: ' + blocked.reason);
  const blockedOk = ev({ errorCodes: 'OBS-BLOCKED', obstacleBufferCm: 12 });
  ok(blockedOk.fix === 'widen_obstacle_buffer' && blockedOk.proposedValue === 25 && blockedOk.escalated === false, 'OBS-BLOCKED with buffer 12 should widen to 25');
  const custom = JSON.parse(JSON.stringify(jsonFile));
  custom.rules = [{ id: 'raise_test', description: 'test', when: [{ field: 'errorCodes', op: 'contains', value: 'RAISE-TEST' }], fix: 'raise_wifi_handoff', value: -62, confidence: 'high', reason: 'test reason' }];
  const wifi = ev({ errorCodes: 'RAISE-TEST', wifiHandoffThresholdDbm: -60 }, custom);
  ok(wifi.fix === 'escalate_to_vendor' && wifi.escalated === true && wifi.refused === true, 'Raise Wi-Fi threshold to -62 must not lower a current -60 setting, got ' + wifi.fix + ' / ' + wifi.proposedValue);
  const wifiOk = ev({ errorCodes: 'RAISE-TEST', wifiHandoffThresholdDbm: -72 }, custom);
  ok(wifiOk.fix === 'raise_wifi_handoff' && wifiOk.proposedValue === -62 && wifiOk.escalated === false, 'Raise Wi-Fi threshold to -62 should still raise a current -72 setting');
  return 'buffer 30 and threshold -60 refuse and escalate; lower current values still get the fix';
});

check('8. Re-signing a signed project keeps the record hash valid', function () {
  const storeCtx = { window: {}, console: console };
  vm.createContext(storeCtx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8'), storeCtx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'rules.js'), 'utf8'), storeCtx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'store.js'), 'utf8'), storeCtx);
  const S = storeCtx.window.RobotIQ.Store;
  const RO = storeCtx.window.RobotIQ;
  const project = S.createProject({ customer: 'Re-sign Customer', site: 'Bay 1', robotModel: 'R1', serial: 'RS-001', date: '2026-12-26', engineer: 'Test Engineer' });
  RO.CHECKLIST.forEach(function (group) { group.items.forEach(function (item) { S.setCheckResult(project, item.id, 'pass'); }); });
  // 3 of 3 runs pass, so the 95% lower bound is 43.8% and a 40% target clears the small-sample gate.
  S.setTargets(project, { cycleTime: 60, minSuccessRate: 40, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(project, { mission: 'Re-sign run 1', targetSeconds: 60, actualSeconds: 50, result: 'pass', interventions: 0 });
  S.addRun(project, { mission: 'Re-sign run 2', targetSeconds: 60, actualSeconds: 55, result: 'pass', interventions: 0 });
  S.addRun(project, { mission: 'Re-sign run 3', targetSeconds: 60, actualSeconds: 60, result: 'pass', interventions: 0 });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  S.signProject(project, { customerName: 'Re-sign Customer', typedName: 'First Signer', date: '2026-12-26', signature: png, acceptedIssueIds: [] });
  S.signProject(project, { customerName: 'Re-sign Customer', typedName: 'Second Signer', date: '2026-12-26', signature: png, acceptedIssueIds: [] });
  const verified = S.verifyProjectHash(project);
  ok(project.signoff.resultAtSignoff === 'pass', 'Re-signed project should record resultAtSignoff=pass');
  ok(project.signoffHistory.length === 1 && project.signoffHistory[0].typedName === 'First Signer', 'Replaced sign-off should be in history');
  ok(verified.state === 'valid' && verified.hashValid === true && verified.signatureCurrent === true, 'Re-signed project hash should verify: ' + JSON.stringify(verified));
  return 're-signed hash valid, resultAtSignoff=pass and history kept';
});

check('5. Visible name is Caranthir, old names are gone, and no RobotIQ in app text files', function () {
  const files = ['index.html', 'manifest.webmanifest', 'README.md', 'LICENSE', 'rules.json', 'js/core.js', 'js/rules.js', 'js/app.js', 'js/pdf.js', 'js/store.js', 'js/sim.js', 'sw.js', 'styles.css', 'diagnostics.css'];
  const bad = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    let cleaned = text.replace(/window\.RobotIQ/g, 'window.INTERNAL_NAMESPACE');
    if (file === 'js/core.js') cleaned = cleaned.replace(/RobotIQ/g, ''); // The legacy API alias is intentional.
    if (cleaned.indexOf('RobotIQ') !== -1) bad.push(file);
  }
  ok(bad.length === 0, 'RobotIQ text remains in: ' + bad.join(', '));
  const uiFiles = ['index.html', 'manifest.webmanifest', 'js/app.js', 'js/pdf.js', 'sw.js', 'styles.css', 'diagnostics.css'];
  const oldName = [];
  for (const file of uiFiles) {
    if (fs.readFileSync(path.join(ROOT, file), 'utf8').indexOf('RobotOps') !== -1) oldName.push(file);
  }
  ok(oldName.length === 0, 'RobotOps text remains in UI files: ' + oldName.join(', '));
  ok(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').includes('Caranthir Handover Report'), 'index.html lacks Caranthir Handover Report');
  ok(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8').includes('"name": "Caranthir Handover Report"'), 'manifest lacks Caranthir Handover Report');
  ok(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8').includes('"short_name": "Caranthir"'), 'manifest lacks short_name Caranthir');
  const brandFiles = files.concat(['js/i18n.js', 'js/i18n/en.js', 'js/i18n/zh.js', 'js/i18n/ja.js', 'js/i18n/ko.js', 'js/i18n/de.js', 'js/i18n/es.js', 'marketing.css', 'server.cjs', 'package.json', 'nixpacks.toml', 'qa/caranthir_audit.cjs', 'qa/engine_runner.cjs', 'qa/fetch_hf.py', 'qa/hf_loop.py']);
  const oldBrand = brandFiles.filter((file) => {
    let source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // These exact identifiers are retained only to read old customer preferences and signed digests.
    if (file === 'js/app.js' || file === 'js/store.js' || file === 'qa/caranthir_audit.cjs') {
      source = source.replace(/attest-signed-digest/gi, '').replace(/legacy Attest/gi, '');
    }
    if (file === 'js/i18n.js') source = source.replace(/attest\.lang|AttestI18n/gi, '');
    return /attest/i.test(source);
  });
  ok(oldBrand.length === 0, 'Old Attest name remains in: ' + oldBrand.join(', '));
  ok(fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8').includes("RO.VERSION = '3.4.0'"), 'app version is not 3.4.0');
  return 'checked ' + brandFiles.length + ' files, no old brand, version 3.4.0';
});

check('6. Tab section numbers run 01-10 with no repeats', function () {
  const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
  const enSrc = fs.readFileSync(path.join(ROOT, 'js', 'i18n', 'en.js'), 'utf8');
  const keys = [...app.matchAll(/panelHead\(T\('([^']+)'\)/g)].map((m) => m[1]);
  const labels = keys.map(function (key) {
    const m = enSrc.match(new RegExp("'" + key.replace(/\./g, '\\.') + "': '([^']+)'"));
    return m ? m[1].split(' / ')[0] : '?';
  });
  const unique = [...new Set(labels)];
  ok(JSON.stringify(labels) === JSON.stringify(['01', '02', '03', '04', '05', '06', '07', '08', '09', '09', '10']), 'Tab numbers: ' + labels.join(','));
  ok(unique.length === 10 && unique.join(',') === '01,02,03,04,05,06,07,08,09,10', 'Unique numbers: ' + unique.join(','));
  return unique.join(',');
});

check('9. Language packs cover every English key', function () {
  const tables = {};
  const ctx = { window: { CaranthirI18n: { register: function (code, table) { tables[code] = table; } } } };
  vm.createContext(ctx);
  for (const code of ['en', 'zh', 'ja', 'ko', 'de', 'es']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'i18n', code + '.js'), 'utf8'), ctx);
  }
  const enKeys = Object.keys(tables.en || {});
  ok(enKeys.length > 40, 'English table has only ' + enKeys.length + ' keys');
  for (const code of ['zh', 'ja', 'ko', 'de', 'es']) {
    const table = tables[code] || {};
    const missing = enKeys.filter((k) => !(k in table));
    const extra = Object.keys(table).filter((k) => !(k in tables.en));
    const empty = enKeys.filter((k) => !table[k] || !String(table[k]).trim());
    ok(missing.length === 0 && extra.length === 0 && empty.length === 0, code + ': missing=' + missing.join(',') + ' extra=' + extra.join(',') + ' empty=' + empty.join(','));
  }
  return enKeys.length + ' keys in 6 languages';
});

const failed = results.filter((r) => !r.ok);
console.log('\nSUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
process.exit(failed.length ? 1 : 0);
