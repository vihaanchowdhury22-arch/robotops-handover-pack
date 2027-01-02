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
    if (global.__page) await global.__page.screenshot({ path: path.join(OUT, 'fail-' + stepNo + '.png') }).catch(() => {});¶»§q«^