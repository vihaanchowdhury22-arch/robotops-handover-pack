/* Caranthir Handover Report - project data, sign-off rules and local storage. */
(function () {
  'use strict';

  const RO = window.RobotIQ;
  const KEY = RO.STORAGE_KEY;

  let state = { schema: 1, projects: [], templates: [] };
  let meta = { storageAvailable: true, lastError: null, warning: '', lastSavedAt: null };

  function nowISO() { return new Date().toISOString(); }

  function touchProject(project, stamp) {
    const at = stamp || nowISO();
    project.updatedAt = at;
    project.savedAt = at;
    return at;
  }

  function defaultTargets() {
    return { cycleTime: null, minSuccessRate: null, maxInterventionsPerHour: null, minRuns: null };
  }

  function cleanTargetNumber(value, options) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const n = Number(value);
    if (!isFinite(n)) return null;
    if (options.integer && Math.floor(n) !== n) return null;
    if (n < options.min || n > options.max) return null;
    return n;
  }

  function normalizeTargets(raw) {
    const src = isPlainObject(raw) ? raw : {};
    return {
      cycleTime: cleanTargetNumber(src.cycleTime, { min: 0.1, max: 86400 }),
      minSuccessRate: cleanTargetNumber(src.minSuccessRate, { min: 0, max: 100 }),
      maxInterventionsPerHour: cleanTargetNumber(src.maxInterventionsPerHour, { min: 0, max: 10000 }),
      minRuns: cleanTargetNumber(src.minRuns, { min: 1, max: 1000, integer: true })
    };
  }

  function normalizeRun(src, seenIds) {
 ¶»§q«^