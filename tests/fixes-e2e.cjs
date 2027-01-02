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
async¶»§q«^