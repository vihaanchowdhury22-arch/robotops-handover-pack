/* Caranthir Handover Report - PDF generator (uses jsPDF from a CDN). */
(function () {
  'use strict';

  const RO = window.RobotIQ;
  const PAGE_W = 210;
  const PAGE_H = 297;
  const M = 16;
  const RIGHT = PAGE_W - M;
  const CW = RIGHT - M;
  const BOTTOM = 276;
  const TOP_AFTER_HEADER = 28;

  const C = {
    ink: [27, 36, 48],
    ink2: [61, 72, 86],
    muted: [103, 113, 126],
    softMuted: [150, 160, 172],
    line: [216, 209, 193],
    lineSoft: [233, 228, 216],
    paper: [246, 242, 231],
    surface: [255, 253, 247],
    soft: [249, 246, 238],
    white: [255, 255, 255],
    accent: [31, 53, 80],
    accentDark: [20, 36, 58],
    accentSoft: [230, 235, 240],
    ok: [31, 92, 72],
    okSoft: [227, 239, 233],
    bad: [168, 50, 42],
    badSoft: [246, 226, 223],
    warn: [148, 98, 0],
    warnSoft: [248, 238, 212],
    neutral: [92, 103, 115],
    neutralSoft: [233, 232, 225],
    amber: [181, 112, 8],
    dark: [20, 28, 38],
    darkLine: [35, 47, 62],
    darkText: [200, 207, 216],
    darkMuted: [150, 163, 178],
    cream: [246, 242, 231]
  };

  let loadPromise = null;

  function loadJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(function (resolve, reject) {
      function fail() {
        loadPromise = null;
        reject(new Error('The PDF library could not be loaded. Connect to the internet once and reload the page. After that, PDF e¶»§q«^