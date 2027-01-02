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
const RO = ctx.window.RobotIQ;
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
function ok(cond, message) { if (!cond) thr¶»§q«^