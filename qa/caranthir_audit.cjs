/* Independent Caranthir audit checks. Run with: node qa/caranthir_audit.cjs
   These checks cover measured acceptance decisions, sign-off gating, import
   normalization, exact comparisons and the local hash/audit chain. They do not
   need a browser and do not use the app's existing e2e files. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const store = {};
const ctx = {
  window: {
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    }
  },
  console: console
};
vm.createContext(ctx);
['core.js', 'rules.js', 'store.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), ctx);
});
const RO = ctx.window.Caranthir;
const S = RO.Store;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const results = [];
function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name: name, ok: true, detail: detail || '' });
    console.log('PASS  ' + name + (detail ? ' -> ' + detail : ''));
  } catch (error) {
    results.push({ name: name, ok: false, detail: error.message });
    console.log('FAIL  ' + name + ' -> ' + error.message);
  }
}
function ok(cond, message) { if (!cond) throw new Error(message); }
function expectThrow(fn, pattern, message) {
  let threw = null;
  try { fn(); } catch (error) { threw = error; }
  ok(threw, message + ' (no error was thrown)');
  ok(pattern.test(threw.message), message + ' (error said: ' + threw.message + ')');
}
function newProject(customer) {
  const project = S.createProject({
    customer: customer || 'QA Customer', site: 'QA Bay', robotModel: 'QA Bot', serial: 'QA-001',
    date: '2026-12-31', engineer: 'QA Engineer'
  });
  RO.CHECKLIST.forEach(function (group) {
    group.items.forEach(function (item) { S.setCheckResult(project, item.id, 'pass'); });
  });
  return project;
}
function run(actualSeconds, result, interventions) {
  return {
    mission: 'QA mission', targetSeconds: 60, actualSeconds: actualSeconds,
    result: result || 'pass', interventions: interventions || 0, note: '', photo: null
  };
}
function draft(extra) {
  return Object.assign({
    customerName: 'QA Customer', typedName: 'QA Signer', date: '2026-12-31',
    signature: PNG, acceptedIssueIds: []
  }, extra || {});
}

check('PASS: three measured runs pass and sign without an extra acknowledgement', function () {
  const p = newProject('Pass Customer');
  // 3 of 3 pass has a 43.8% Wilson lower bound, so a 40% success target passes the small-sample gate.
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 40, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p, run(50, 'pass')); S.addRun(p, run(55, 'pass')); S.addRun(p, run(60, 'pass'));
  const res = S.computeResults(p);
  ok(res.overall === 'pass', 'overall should be pass, got ' + res.overall);
  S.signProject(p, draft({ customerName: 'Pass Customer' }));
  ok(p.signoff.resultAtSignoff === 'pass', 'sign-off should record resultAtSignoff=pass, got ' + p.signoff.resultAtSignoff);
  ok(!p.signoff.resultAcknowledged, 'PASS should not store resultAcknowledged=true');
  const verified = S.verifyProjectHash(p);
  ok(verified.state === 'valid' && verified.signatureCurrent === true, 'PASS hash should verify');
  return 'overall ' + res.overall + ', signoff ' + p.signoff.resultAtSignoff + ', hash ' + verified.state;
});

check('FAIL: sign-off is refused until the signer confirms the measured FAIL result', function () {
  const p = newProject('Fail Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p, run(70, 'pass')); S.addRun(p, run(75, 'pass')); S.addRun(p, run(80, 'pass'));
  const res = S.computeResults(p);
  ok(res.overall === 'fail', 'slow runs should fail cycle target, got ' + res.overall);
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Fail Customer' })); }, /measured acceptance result is FAIL/i, 'FAIL sign-off without confirmation must fail');
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Fail Customer', acceptResults: 'true' })); }, /measured acceptance result is FAIL/i, 'FAIL sign-off needs a real true value, not a string');
  ok(p.signoff === null, 'no sign-off should be stored after a refused attempt');
  S.signProject(p, draft({ customerName: 'Fail Customer', acceptResults: true }));
  ok(p.signoff.resultAtSignoff === 'fail' && p.signoff.resultAcknowledged === true, 'FAIL sign-off should store resultAtSignoff=fail and resultAcknowledged=true');
  const failStatus = S.getStats(p).status;
  ok(failStatus.label === 'Signed - targets not met' && failStatus.short === 'Signed - FAIL' && failStatus.tone === 'bad', 'signed FAIL status should name the outcome, got ' + JSON.stringify(failStatus));
  const verified = S.verifyProjectHash(p);
  ok(verified.state === 'valid' && verified.signatureCurrent === true, 'FAIL sign-off hash should verify');
  const roundtrip = S.normalizeImport(JSON.parse(JSON.stringify(S.exportPayload(p))));
  ok(roundtrip.signoff.resultAtSignoff === 'fail' && roundtrip.signoff.resultAcknowledged === true, 'backup roundtrip should keep the FAIL acknowledgement');
  ok(S.verifyProjectHash(roundtrip).state === 'valid', 'backup roundtrip hash should still verify');
  return 'refused without confirmation; signed with acknowledgement; backup ' + S.verifyProjectHash(roundtrip).state;
});

check('NOT READY (missing targets): sign-off needs confirmation and records incomplete', function () {
  const p = newProject('Missing Target Customer');
  S.setTargets(p, { cycleTime: 60 });
  S.addRun(p, run(50, 'pass')); S.addRun(p, run(55, 'pass')); S.addRun(p, run(58, 'pass'));
  const res = S.computeResults(p);
  ok(res.overall === 'incomplete' && res.missing.length === 3, 'partial targets should be incomplete with 3 missing, got ' + res.overall + '/' + res.missing.length);
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Missing Target Customer' })); }, /measured acceptance result is NOT READY/i, 'NOT READY sign-off without confirmation must fail');
  S.signProject(p, draft({ customerName: 'Missing Target Customer', acceptResults: true }));
  ok(p.signoff.resultAtSignoff === 'incomplete' && p.signoff.resultAcknowledged === true, 'NOT READY sign-off should store incomplete + acknowledgement');
  const nrStatus = S.getStats(p).status;
  ok(nrStatus.label === 'Signed - results not ready' && nrStatus.tone === 'warn', 'signed NOT READY status should name the outcome, got ' + JSON.stringify(nrStatus));
  return 'overall ' + res.overall + ', missing ' + res.missing.length + ', recorded ' + p.signoff.resultAtSignoff;
});

check('NOT READY (too few runs): minRuns gate returns incomplete, not fail', function () {
  const p = newProject('Too Few Runs Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p, run(50, 'pass'));
  const res = S.computeResults(p);
  ok(res.overall === 'incomplete', '1 run against minRuns 3 should be incomplete, got ' + res.overall);
  ok(res.missing.length === 0, 'no target should be reported missing');
  const runsCheck = res.checks.find(function (c) { return c.key === 'runs'; });
  ok(runsCheck && runsCheck.pass === null, 'runs check should be pending (null), got ' + (runsCheck && runsCheck.pass));
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Too Few Runs Customer' })); }, /measured acceptance result is NOT READY/i, 'too-few-runs sign-off without confirmation must fail');
  return 'overall ' + res.overall + ', runs check ' + runsCheck.pass;
});

check('NOT READY (too few runs) stays incomplete even when a target is already missed', function () {
  const p = newProject('Too Few Failing Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p, run(90, 'fail'));
  const res = S.computeResults(p);
  ok(res.overall === 'incomplete', '1 failing run against minRuns 3 should be incomplete, got ' + res.overall);
  return 'overall ' + res.overall;
});

check('Import drops runs with zero, missing, negative or out-of-range times', function () {
  const p = newProject('Zero Run Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 3 });
  const raw = JSON.parse(JSON.stringify(S.exportPayload(p)));
  raw.project.runs = [
    { id: 'runzero01', mission: 'Zero', targetSeconds: 60, actualSeconds: 0, result: 'pass', interventions: 0 },
    { id: 'runneg0001', mission: 'Negative', targetSeconds: 60, actualSeconds: -5, result: 'pass', interventions: 0 },
    { id: 'runmiss001', mission: 'Missing', targetSeconds: 60, result: 'pass', interventions: 0 },
    { id: 'runbig0001', mission: 'Too big', targetSeconds: 60, actualSeconds: 90000, result: 'pass', interventions: 0 },
    { id: 'runtext001', mission: 'Not a number', targetSeconds: 60, actualSeconds: 'slow', result: 'pass', interventions: 0 },
    { id: 'runok0001', mission: 'Real one', targetSeconds: 60, actualSeconds: 50, result: 'pass', interventions: 0 },
    { id: 'runok0002', mission: 'Real two', targetSeconds: 60, actualSeconds: 60, result: 'pass', interventions: 0 }
  ];
  const imported = S.normalizeImport(raw);
  ok(imported.runs.length === 2, 'expected 2 valid runs after import, got ' + imported.runs.length);
  ok(imported.runs.every(function (r) { return r.actualSeconds > 0 && r.actualSeconds <= 86400; }), 'all imported runs must have a valid actual time');
  const res = S.computeResults(imported);
  ok(res.runCount === 2 && res.overall === 'incomplete', '2 runs against minRuns 3 should be incomplete, got ' + res.runCount + '/' + res.overall);
  const direct = S.computeResults({ targets: { cycleTime: 10, minSuccessRate: 0, maxInterventionsPerHour: 5, minRuns: 1 }, runs: [{ actualSeconds: 0, result: 'pass', interventions: 2 }, { actualSeconds: -1, result: 'pass', interventions: 0 }] });
  ok(direct.runCount === 0 && direct.overall === 'incomplete', 'computeResults must ignore invalid-time runs');
  return 'kept ' + imported.runs.length + ' of 7 entries, overall ' + res.overall;
});

check('Exact cycle-time comparison: 10.004 s cannot pass a 10 s target through rounding', function () {
  const res = S.computeResults({
    targets: { cycleTime: 10, minSuccessRate: 0, maxInterventionsPerHour: 100, minRuns: 1 },
    runs: [{ actualSeconds: 10.004, result: 'pass', interventions: 0 }]
  });
  ok(res.mean === 10, 'displayed mean should round to 10, got ' + res.mean);
  ok(res.overall === 'fail' && res.checks.find(function (c) { return c.key === 'cycle'; }).pass === false, 'overall should fail, got ' + res.overall);
  return 'displayed mean ' + res.mean + ', overall ' + res.overall;
});

check('Exact success-rate comparison: 2 of 3 cannot pass 66.7% through rounding', function () {
  const res = S.computeResults({
    targets: { cycleTime: 20, minSuccessRate: 66.7, maxInterventionsPerHour: 100, minRuns: 3 },
    runs: [
      { actualSeconds: 10, result: 'pass', interventions: 0 },
      { actualSeconds: 10, result: 'pass', interventions: 0 },
      { actualSeconds: 10, result: 'fail', interventions: 0 }
    ]
  });
  ok(res.successRate === 66.7, 'displayed success rate should round to 66.7, got ' + res.successRate);
  ok(res.overall === 'fail' && res.checks.find(function (c) { return c.key === 'success'; }).pass === false, 'overall should fail, got ' + res.overall);
  return 'displayed success ' + res.successRate + '%, overall ' + res.overall;
});

check('Exact interventions/hour comparison: 36.0036/h cannot pass a 36/h limit through rounding', function () {
  const res = S.computeResults({
    targets: { cycleTime: 100, minSuccessRate: 100, maxInterventionsPerHour: 36, minRuns: 1 },
    runs: [{ actualSeconds: 99.99, result: 'pass', interventions: 1 }]
  });
  ok(res.interventionsPerHour === 36, 'displayed interventions/hour should round to 36, got ' + res.interventionsPerHour);
  ok(res.overall === 'fail' && res.checks.find(function (c) { return c.key === 'interventions'; }).pass === false, 'overall should fail, got ' + res.overall);
  return 'displayed ' + res.interventionsPerHour + '/h, overall ' + res.overall;
});

check('Success confidence: 19 of 20 passes 90% but shows a 76.4% lower bound caution', function () {
  const runs = [];
  for (let i = 0; i < 19; i += 1) runs.push({ actualSeconds: 60, result: 'pass', interventions: 0 });
  runs.push({ actualSeconds: 60, result: 'fail', interventions: 0 });
  const targets = { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 20 };
  const res = S.computeResults({ targets: targets, runs: runs });
  ok(res.overall === 'pass', '19/20 against 90% should PASS on the point estimate, got ' + res.overall);
  ok(res.successRate === 95, 'displayed success rate should be 95, got ' + res.successRate);
  ok(res.successLower95 === 76.4 && res.successUpper95 === 99.1, 'Wilson bounds should be 76.4 to 99.1, got ' + res.successLower95 + ' to ' + res.successUpper95);
  ok(res.successCaution === true, '76.4% lower bound below 90% target must set successCaution');
  const relaxed = S.computeResults({ targets: Object.assign({}, targets, { minSuccessRate: 70 }), runs: runs });
  ok(relaxed.successCaution === false, '76.4% lower bound above a 70% target must not set successCaution');
  const p = newProject('Confidence Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 20 });
  for (let i = 0; i < 19; i += 1) S.addRun(p, run(60, 'pass')); S.addRun(p, run(60, 'fail'));
  ok(S.signoffBlockers(p).cautionBlock === true, '19/20 at 90% must block PASS sign-off');
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Confidence Customer' })); }, /Not enough runs to confirm PASS/i, '19/20 at 90% must not be signable as PASS');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 70, maxInterventionsPerHour: 8, minRuns: 20 });
  ok(S.signoffBlockers(p).cautionBlock === false, '19/20 at 70% must clear the gate');
  S.signProject(p, draft({ customerName: 'Confidence Customer' }));
  ok(p.signoff.resultAtSignoff === 'pass' && S.verifyProjectHash(p).state === 'valid', '19/20 at 70% should sign cleanly');
  return '19/20 = 95% point, 95% CI ' + res.successLower95 + '-' + res.successUpper95 + '%, blocked at 90%, signed at 70%';
});

check('Boundary equality still passes (mean 10 s against a 10 s target)', function () {
  const res = S.computeResults({
    targets: { cycleTime: 10, minSuccessRate: 100, maxInterventionsPerHour: 0, minRuns: 1 },
    runs: [{ actualSeconds: 10, result: 'pass', interventions: 0 }]
  });
  ok(res.overall === 'pass', 'exact equality should pass, got ' + res.overall);
  return 'overall ' + res.overall;
});

check('Exact decimal boundaries do not drift with binary floats', function () {
  const runs57 = [];
  for (let i = 0; i < 100; i += 1) runs57.push({ actualSeconds: 60, result: i < 57 ? 'pass' : 'fail', interventions: 0 });
  const success = S.computeResults({ targets: { cycleTime: 86400, minSuccessRate: 57, maxInterventionsPerHour: 100, minRuns: 100 }, runs: runs57 });
  ok(success.successRate === 57, 'displayed success should be 57%, got ' + success.successRate);
  ok(success.overall === 'pass' && success.checks.find(function (c) { return c.key === 'success'; }).pass === true, '57 of 100 must pass a 57% target');
  const mean = S.computeResults({ targets: { cycleTime: 0.15, minSuccessRate: 100, maxInterventionsPerHour: 100, minRuns: 2 }, runs: [{ actualSeconds: 0.1, result: 'pass', interventions: 0 }, { actualSeconds: 0.2, result: 'pass', interventions: 0 }] });
  ok(mean.mean === 0.15 && mean.overall === 'pass', '0.1 s + 0.2 s over 2 runs must pass a 0.15 s target, got ' + mean.mean + '/' + mean.overall);
  const rate = S.computeResults({ targets: { cycleTime: 1, minSuccessRate: 100, maxInterventionsPerHour: 10000, minRuns: 3 }, runs: [{ actualSeconds: 0.6, result: 'pass', interventions: 2 }, { actualSeconds: 0.6, result: 'pass', interventions: 2 }, { actualSeconds: 0.6, result: 'pass', interventions: 1 }] });
  ok(rate.interventionsPerHour === 10000 && rate.overall === 'pass', '5 interventions in 1.8 s must pass a 10000/h limit, got ' + rate.interventionsPerHour + '/' + rate.overall);
  return '57/100 at 57% PASS, 0.3 s / 2 at 0.15 s PASS, 10000/h at 10000/h PASS';
});

check('Imports with more than 500 runs are refused, not silently truncated', function () {
  const p = newProject('Big Project Customer');
  const raw = JSON.parse(JSON.stringify(S.exportPayload(p)));
  raw.project.runs = [];
  for (let i = 0; i < 501; i += 1) {
    raw.project.runs.push({ id: 'run' + String(i).padStart(5, '0'), mission: 'Run ' + i, targetSeconds: 60, actualSeconds: 50, result: 'pass', interventions: 0 });
  }
  expectThrow(function () { S.normalizeImport(raw); }, /501|500|maximum/i, 'an import with 501 runs must be refused');
  return '501 runs refused';
});

check('Local hash and audit chain detect edits, but can be recomputed by someone with the code (known limit)', function () {
  const p = newProject('Hash Limit Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 30, maxInterventionsPerHour: 8, minRuns: 1 });
  S.addRun(p, run(50, 'pass'));
  S.addRun(p, run(55, 'pass'));
  S.signProject(p, draft({ customerName: 'Hash Limit Customer' }));
  p.runs[0].note = 'Changed after sign-off';
  ok(S.verifyProjectHash(p).state === 'changed', 'a direct edit must change the hash state');
  p.signoff.sha256 = S.computeRecordHash(p);
  ok(S.verifyProjectHash(p).state === 'valid', 'recomputing the hash with app code makes the record valid again');
  S.appendAudit(p, 'QA', 'note', 'first entry');
  S.appendAudit(p, 'QA', 'note', 'second entry');
  ok(S.verifyAudit(p).ok === true, 'fresh audit chain should verify');
  p.audit[0].detail = 'TAMPERED';
  ok(S.verifyAudit(p).ok === false, 'direct audit edit must break the chain');
  for (let i = 0; i < p.audit.length; i += 1) {
    if (i === 0) p.audit[i].prevHash = '0'.repeat(64);
    else p.audit[i].prevHash = p.audit[i - 1].hash;
    p.audit[i].hash = S.auditEntryHash(p.audit[i]);
  }
  ok(S.verifyAudit(p).ok === true, 'recomputing every audit hash makes the chain valid again');
  return 'hash: changed -> recomputed valid; audit: broken -> recomputed valid';
});

check('Re-signing keeps the earlier result outcome and acknowledgement in sign-off history', function () {
  const p = newProject('Re-sign Outcome Customer');
  // 1 of 1 pass has a 20.7% Wilson lower bound, so a 20% target clears the small-sample gate.
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 20, maxInterventionsPerHour: 8, minRuns: 1 });
  S.addRun(p, run(90, 'pass'));
  S.signProject(p, draft({ customerName: 'Re-sign Outcome Customer', acceptResults: true }));
  const first = p.signoff;
  ok(first.resultAtSignoff === 'fail' && first.resultAcknowledged === true, 'first sign-off should record FAIL + acknowledgement');
  ok(S.verifyProjectHash(p).state === 'valid', 'first FAIL sign-off hash should verify');
  p.runs[0].actualSeconds = 50;
  S.signProject(p, draft({ customerName: 'Re-sign Outcome Customer' }));
  ok(p.signoff.resultAtSignoff === 'pass' && !p.signoff.resultAcknowledged, 'new sign-off should record PASS without an acknowledgement');
  ok(S.getStats(p).status.label === 'Signed - ready to export' && S.getStats(p).status.tone === 'ok', 'signed PASS status should stay ready to export');
  const old = p.signoffHistory[0];
  ok(p.signoffHistory.length === 1 && old.resultAtSignoff === 'fail' && old.resultAcknowledged === true, 'history should keep the FAIL outcome and acknowledgement');
  ok(old.sha256 === first.sha256, 'history should keep the earlier record hash');
  const verified = S.verifyProjectHash(p);
  ok(verified.state === 'valid' && verified.signatureCurrent === true, 're-signed project hash should verify');
  return 'history ' + old.resultAtSignoff + '/' + old.resultAcknowledged + ', current ' + p.signoff.resultAtSignoff;
});

check('Small-sample gate: 3 of 3 at 90% cannot be signed as PASS; 35 of 35 can', function () {
  const p = newProject('Small Sample Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 90, maxInterventionsPerHour: 8, minRuns: 3 });
  for (let i = 0; i < 3; i += 1) S.addRun(p, run(55, 'pass'));
  let res = S.computeResults(p);
  ok(res.overall === 'pass' && res.successCaution === true, '3/3 at 90% should show PASS with caution, got ' + res.overall + '/' + res.successCaution);
  ok(S.signoffBlockers(p).cautionBlock === true, 'cautionBlock should be true for 3/3 at 90%');
  const status = S.getStats(p).status;
  ok(status.label === 'Not enough runs to confirm PASS' && status.short === 'Need runs' && status.tone === 'warn', 'unsigned caution status should ask for runs, got ' + JSON.stringify(status));
  expectThrow(function () { S.signProject(p, draft({ customerName: 'Small Sample Customer', acceptResults: true })); }, /Not enough runs to confirm PASS/i, 'PASS sign-off with a small sample must fail even with acceptResults');
  ok(p.signoff === null, 'no sign-off should be stored after the blocked attempt');
  for (let i = 0; i < 32; i += 1) S.addRun(p, run(55, 'pass'));
  res = S.computeResults(p);
  ok(res.runCount === 35 && res.overall === 'pass' && res.successCaution === false, '35/35 at 90% should clear the caution, got ' + res.runCount + '/' + res.successCaution + ' lower=' + res.successLower95);
  ok(S.signoffBlockers(p).cautionBlock === false, 'cautionBlock should clear at 35/35');
  S.signProject(p, draft({ customerName: 'Small Sample Customer' }));
  ok(p.signoff.resultAtSignoff === 'pass' && S.verifyProjectHash(p).state === 'valid', '35/35 should sign cleanly with a valid hash');
  return '3/3 blocked at 90%, 35/35 signed with lower bound ' + res.successLower95 + '%';
});

check('Signed digest: verification code, digest checks and tamper detection', function () {
  const p = newProject('Digest Customer');
  S.setTargets(p, { cycleTime: 60, minSuccessRate: 40, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p, run(50, 'pass')); S.addRun(p, run(55, 'pass')); S.addRun(p, run(58, 'pass'));
  ok(S.signedDigest(p) === null, 'unsigned project must not create a digest');
  S.signProject(p, draft({ customerName: 'Digest Customer' }));
  const digest = S.signedDigest(p);
  ok(digest && digest.format === 'caranthir-signed-digest' && digest.sha256 === p.signoff.sha256 && digest.recordId === p.signoff.recordId, 'digest must carry the record ID and hash');
  ok(S.verifyDigest(p, Object.assign({}, digest, { format: 'attest-signed-digest' })).state === 'valid', 'legacy Attest digest format must remain verifiable');
  const code = S.verificationCode(p.signoff.sha256);
  ok(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(code) && digest.verificationCode === code, 'verification code must be 16 hex digits in 4 groups, got ' + code);
  ok(code === p.signoff.sha256.slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-'), 'code must come from the first 16 hex digits of the hash');
  let v = S.verifyDigest(p, JSON.parse(JSON.stringify(digest)));
  ok(v.state === 'valid' && v.label === 'DIGEST MATCH', 'matching digest should verify, got ' + JSON.stringify(v));
  ok(/first 16 characters of the record hash[.] It checks consistency with the record hash, not who created or signed the record[.]/.test(v.message), 'matching digest message must use the standard consistency wording');
  ok(S.verifyDigest(null, digest).state === 'missing', 'digest with no local project should be reported as missing');
  const other = newProject('Other Customer');
  ok(S.verifyDigest(other, digest).state === 'missing', 'an unsigned local project is not a signed match');
  const badCode = S.verifyDigest(p, Object.assign({}, digest, { verificationCode: '0000-0000-0000-0000' }));
  ok(badCode.state === 'badcode' && badCode.label === 'CODE DOES NOT MATCH', 'changed verification code must be reported as a code mismatch, got ' + JSON.stringify(badCode));
  ok(badCode.fileVerificationCode === '0000-0000-0000-0000' && badCode.verificationCode === code, 'code mismatch must show the code in the file beside the code from the hash');
  const badHash = S.verifyDigest(p, Object.assign({}, digest, { sha256: 'f'.repeat(64) }));
  ok(badHash.state === 'badcode' && badHash.verificationCode === 'FFFF-FFFF-FFFF-FFFF', 'changed hash without a matching code must be reported as a code mismatch');
  ok(S.verifyDigest(p, Object.assign({}, digest, { format: 'other' })).state === 'invalid', 'a file that is not a signed digest must be reported as invalid');
  ok(S.verifyDigest(p, Object.assign({}, digest, { customer: 'Tampered Customer' })).state === 'altered', 'changed customer in the digest must be refused');
  ok(S.verifyDigest(p, Object.assign({}, digest, { signer: 'Mallory' })).state === 'altered', 'changed signer in the digest must be refused');
  ok(S.verifyDigest(p, Object.assign({}, digest, { resultAtSignoff: 'fail' })).state === 'altered', 'changed sign-off result in the digest must be refused');
  ok(S.verifyDigest(p, Object.assign({}, digest, { projectId: 'prj_other' })).state === 'altered', 'changed project ID in the digest must be refused');
  const p2 = newProject('Second Digest Customer');
  S.setTargets(p2, { cycleTime: 60, minSuccessRate: 40, maxInterventionsPerHour: 8, minRuns: 3 });
  S.addRun(p2, run(50, 'pass')); S.addRun(p2, run(55, 'pass')); S.addRun(p2, run(58, 'pass'));
  S.signProject(p2, draft({ customerName: 'Second Digest Customer' }));
  ok(S.verifyDigest(p2, digest).state === 'different', 'digest from another signed record must be reported as different');
  p.runs[0].note = 'Edited after sign-off';
  v = S.verifyDigest(p, digest);
  ok(v.state === 'changed' && v.label === 'CHANGED', 'edited project must be reported as changed, got ' + JSON.stringify(v));
  ok(S.verifyDigest(p, S.exportPayload(p)).state === 'invalid', 'a backup file is not a signed digest');
  return 'code ' + code + '; valid, missing, invalid, badcode, altered, different and changed all detected';
});

check('Legacy signed records without result fields keep the same hash after normalization', function () {
  const p = newProject('Legacy Customer');
  p.signoff = {
    customerName: 'Legacy Customer', typedName: 'Legacy Signer', signature: PNG, date: '2026-12-31',
    acceptedIssueIds: [], note: '', signedAt: '2026-12-31T12:00:00.000Z', fingerprint: '', recordId: 'RCP-20261231-ABCDEF', sha256: ''
  };
  p.signoff.fingerprint = S.computeFingerprint(p);
  p.signoff.sha256 = S.computeRecordHash(p);
  const imported = S.normalizeImport(JSON.parse(JSON.stringify({ format: 'robotops-handover-project', version: 1, project: p })));
  const verified = S.verifyProjectHash(imported);
  ok(verified.state === 'valid' && verified.signatureCurrent === true, 'legacy signed record should stay valid: ' + JSON.stringify(verified));
  ok(imported.signoff.resultAtSignoff === undefined && imported.signoff.resultAcknowledged === undefined, 'legacy sign-off must not gain new keys');
  const legacyStatus = S.getStats(imported).status;
  ok(legacyStatus.label === 'Signed - results not ready' && legacyStatus.tone === 'warn', 'legacy signed record without runs should show its measured outcome, got ' + JSON.stringify(legacyStatus));
  return 'hash ' + verified.state + ', legacy keys preserved';
});

const failed = results.filter(function (r) { return !r.ok; });
console.log('\nSUMMARY: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed, ' + results.length + ' total');
process.exit(failed.length ? 1 : 0);
