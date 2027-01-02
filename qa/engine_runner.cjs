/* Batch runner for Caranthir core decisions.
   Usage: node qa/engine_runner.cjs <input.json>
   Input:  { "mode": "results", "cases": [{ "id", "targets", "runs" }] }
       or  { "mode": "rules", "snapshots": [{ "id", "errorCodes", ... }] }
   Output: JSON array with one result for each input item. No browser needed. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ctx = { window: {}, console };
vm.createContext(ctx);
['core.js', 'rules.js', 'store.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), ctx);
});
const RO = ctx.window.RobotIQ;

const payload = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let out = [];
if (payload.mode === 'results') {
  out = payload.cases.map(function (c) {
    const res = RO.Store.computeResults({ targets: c.targets, runs: c.runs });
    const runsCheck = res.checks.find(function (x) { return x.key === 'runs'; });
    const cycle = res.checks.find(function (x) { return x.key === 'cycle'; });
    const success = res.checks.find(function (x) { return x.key === 'success'; });
    const interventions = res.checks.find(function (x) { return x.key === 'interventions'; });
    return {
      id: c.id,
      overall: res.overall,
      runCount: res.runCount,
      mean: res.mean,
      median: res.median,
      successRate: res.successRate,
      successLower95: res.successLower95,
      successUpper95: res.successUpper95,
      successCaution: res.successCaution,
      interventionsPerHour: res.interventionsPerHour,
      missing: res.missing,
      checks: {
        cycle: cycle ? cycle.pass : null,
        success: success ? success.pass : null,
        interventions: interventions ? interventions.pass : null,
        runs: runsCheck ? runsCheck.pass : null
      }
    };
  });
} else if (payload.mode === 'rules') {
  const base = {
    mission: 'QA dataset case', mapZone: 'Zone A', speedSetting: 1.0, obstacleBufferCm: 12,
    wifiHandoffThresholdDbm: -72, handoffCount10Min: 0, batteryPct: 80, chargerState: 'idle', errorCodes: ''
  };
  out = payload.snapshots.map(function (s) {
    const p = RO.Rules.evaluate(Object.assign({}, base, s));
    return { id: s.id, ruleId: p.ruleId, fix: p.fix, escalated: p.escalated, proposedValue: p.proposedValue };
  });
} else {
  throw new Error('Unknown mode: ' + payload.mode);
}
process.stdout.write(JSON.stringify(out));
