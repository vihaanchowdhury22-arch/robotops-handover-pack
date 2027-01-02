/* Focused rule-engine checks for Caranthir Handover Report.
   Run with: node tests/rules.test.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'rules.js'), 'utf8'), ctx);
const R = ctx.window.RobotIQ.Rules;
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

check('¶»§q«^