/* Caranthir Handover Report - project data, sign-off rules and local storage. */
(function () {
  'use strict';

  const RO = window.Caranthir;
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
    if (!isPlainObject(src)) return null;
    let id = typeof src.id === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.id) ? src.id : RO.uid('run');
    if (seenIds.has(id)) id = RO.uid('run');
    seenIds.add(id);
    const mission = RO.asString(src.mission, 160).trim().slice(0, 160) || 'Mission';
    const targetSeconds = cleanTargetNumber(src.targetSeconds, { min: 0.1, max: 86400 });
    const actualSeconds = cleanTargetNumber(src.actualSeconds, { min: 0, max: 86400 });
    if (actualSeconds === null || actualSeconds <= 0) return null;
    let result = src.result === 'fail' ? 'fail' : (src.result === 'pass' ? 'pass' : '');
    if (!result) result = targetSeconds !== null && actualSeconds !== null && actualSeconds > targetSeconds ? 'fail' : 'pass';
    let interventions = Number(src.interventions);
    if (!isFinite(interventions) || interventions < 0) interventions = 0;
    interventions = Math.min(9999, Math.round(interventions));
    const savedAt = isDateish(src.savedAt) ? src.savedAt : (isDateish(src.updatedAt) ? src.updatedAt : nowISO());
    return {
      id: id,
      mission: mission,
      targetSeconds: targetSeconds,
      actualSeconds: actualSeconds,
      result: result,
      interventions: interventions,
      note: RO.asString(src.note, 2000),
      photo: RO.cleanPhoto(src.photo),
      startedAt: isDateish(src.startedAt) ? src.startedAt : savedAt,
      savedAt: savedAt,
      updatedAt: isDateish(src.updatedAt) ? src.updatedAt : savedAt
    };
  }

  function isDateish(value) {
    return typeof value === 'string' && value.length <= 40 && RO.parseDate(value) !== null;
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function buildChecklist(raw) {
    const out = {};
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const src = raw && isPlainObject(raw[item.id]) ? raw[item.id] : {};
        const result = src.result === 'pass' || src.result === 'fail' || src.result === 'na' ? src.result : null;
        out[item.id] = {
          result: result,
          notes: RO.asString(src.notes, 3000),
          photo: RO.cleanPhoto(src.photo),
          updatedAt: RO.asString(src.updatedAt, 40)
        };
      });
    });
    return out;
  }

  function buildSettings(raw) {
    const out = {};
    RO.SETTINGS.forEach(function (def) {
      const src = raw && isPlainObject(raw[def.id]) ? raw[def.id] : {};
      const history = Array.isArray(src.history) ? src.history.slice(-40).map(function (entry) {
        if (!isPlainObject(entry)) return null;
        return {
          from: RO.asString(entry.from, 80),
          to: RO.asString(entry.to, 80),
          changedBy: RO.asString(entry.changedBy, 120),
          changedAt: RO.isISODate(entry.changedAt) ? entry.changedAt : '',
          note: RO.asString(entry.note, 400)
        };
      }).filter(Boolean) : [];
      out[def.id] = {
        value: RO.asString(src.value, 120),
        changedBy: RO.asString(src.changedBy, 120),
        changedAt: RO.isISODate(src.changedAt) ? src.changedAt : '',
        note: RO.asString(src.note, 400),
        history: history
      };
    });
    return out;
  }

  function normalizeIssue(src, seenIds, customIds) {
    if (!isPlainObject(src)) return null;
    const title = RO.asString(src.title, 160).trim();
    if (!title) return null;
    let id = typeof src.id === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.id) ? src.id : RO.uid('iss');
    if (seenIds.has(id)) id = RO.uid('iss');
    seenIds.add(id);
    const severity = RO.SEVERITY_MAP[src.severity] ? src.severity : 'major';
    const status = RO.STATUS_MAP[src.status] ? src.status : 'open';
    const fromChecklist = typeof src.fromChecklist === 'string' && (RO.CHECK_INDEX[src.fromChecklist] || (customIds && customIds.has(src.fromChecklist))) ? src.fromChecklist : null;
    const createdAt = isDateish(src.createdAt) ? src.createdAt : nowISO();
    const updatedAt = isDateish(src.updatedAt) ? src.updatedAt : createdAt;
    return {
      id: id,
      title: title,
      severity: severity,
      owner: RO.asString(src.owner, 120).trim() || 'Unassigned',
      status: status,
      description: RO.asString(src.description, 1500),
      photo: RO.cleanPhoto(src.photo),
      fromChecklist: fromChecklist,
      auto: Boolean(src.auto) && Boolean(fromChecklist),
      createdAt: createdAt,
      updatedAt: updatedAt,
      dueDate: RO.isISODate(src.dueDate) ? src.dueDate : '',
      resolvedAt: status === 'resolved' ? (isDateish(src.resolvedAt) ? src.resolvedAt : updatedAt) : null,
      resolutionNote: RO.asString(src.resolutionNote, 1200)
    };
  }

  function normalizeHistoryEntry(raw) {
    if (!isPlainObject(raw)) return null;
    const typedName = RO.asString(raw.typedName, 160).trim();
    const customerName = RO.asString(raw.customerName, 160).trim();
    if (!typedName || !customerName) return null;
    const accepted = Array.isArray(raw.accepted) ? raw.accepted.slice(0, 50).map(function (item) {
      if (!isPlainObject(item)) return null;
      const title = RO.asString(item.title, 200).trim();
      if (!title) return null;
      return {
        ref: RO.asString(item.ref, 24),
        severity: RO.SEVERITY_MAP[item.severity] ? item.severity : 'major',
        title: title,
        owner: RO.asString(item.owner, 120)
      };
    }).filter(Boolean) : [];
    const signature = RO.cleanSignature(raw.signature);
    const entry = {
      customerName: customerName,
      typedName: typedName,
      date: RO.isISODate(raw.date) ? raw.date : '',
      signedAt: isDateish(raw.signedAt) ? raw.signedAt : '',
      endedAt: isDateish(raw.endedAt) ? raw.endedAt : '',
      reason: raw.reason === 'cleared' ? 'cleared' : 'replaced',
      note: RO.asString(raw.note, 1000),
      signature: signature && signature.length <= 160000 ? signature : '',
      accepted: accepted,
      recordId: typeof raw.recordId === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(raw.recordId) ? raw.recordId : '',
      sha256: typeof raw.sha256 === 'string' && /^[0-9a-f]{64}$/.test(raw.sha256) ? raw.sha256 : ''
    };
    if (raw.resultAtSignoff === 'pass' || raw.resultAtSignoff === 'fail' || raw.resultAtSignoff === 'incomplete') entry.resultAtSignoff = raw.resultAtSignoff;
    if (raw.resultAcknowledged === true) entry.resultAcknowledged = true;
    return entry;
  }

  function buildSignoffHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-20).map(normalizeHistoryEntry).filter(Boolean);
  }

  function snapshotSignoff(project, signoff, reason, endedAt) {
    const accepted = (signoff.acceptedIssueIds || []).map(function (id) {
      return project.issues.find(function (issue) { return issue.id === id; });
    }).filter(Boolean).map(function (issue) {
      return { ref: RO.shortIssueRef(issue), severity: issue.severity, title: issue.title, owner: issue.owner };
    });
    const entry = {
      customerName: signoff.customerName,
      typedName: signoff.typedName,
      date: signoff.date,
      signedAt: signoff.signedAt,
      endedAt: endedAt,
      reason: reason,
      note: signoff.note || '',
      signature: typeof signoff.signature === 'string' && signoff.signature.length <= 160000 ? signoff.signature : '',
      accepted: accepted,
      recordId: signoff.recordId || '',
      sha256: signoff.sha256 || ''
    };
    if (signoff.resultAtSignoff) entry.resultAtSignoff = signoff.resultAtSignoff;
    if (signoff.resultAcknowledged === true) entry.resultAcknowledged = true;
    return entry;
  }

  function pushSignoffHistory(project, entry) {
    if (!Array.isArray(project.signoffHistory)) project.signoffHistory = [];
    project.signoffHistory.push(entry);
    if (project.signoffHistory.length > 20) project.signoffHistory = project.signoffHistory.slice(-20);
  }

  function normalizeSignoff(raw, project) {
    if (!isPlainObject(raw)) return null;
    const signature = RO.cleanSignature(raw.signature);
    if (!signature) return null;
    const customerName = RO.asString(raw.customerName, 160).trim();
    const typedName = RO.asString(raw.typedName, 160).trim();
    if (!customerName || !typedName) return null;
    const issueIds = new Set(project.issues.map(function (issue) { return issue.id; }));
    const accepted = Array.isArray(raw.acceptedIssueIds) ? raw.acceptedIssueIds.filter(function (id, index, list) {
      return typeof id === 'string' && issueIds.has(id) && list.indexOf(id) === index;
    }) : [];
    const signoff = {
      customerName: customerName,
      typedName: typedName,
      signature: signature,
      date: RO.isISODate(raw.date) ? raw.date : RO.todayISO(),
      acceptedIssueIds: accepted,
      note: RO.asString(raw.note, 1000),
      signedAt: isDateish(raw.signedAt) ? raw.signedAt : nowISO(),
      fingerprint: '',
      recordId: typeof raw.recordId === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(raw.recordId) ? raw.recordId : '',
      sha256: typeof raw.sha256 === 'string' && /^[0-9a-f]{64}$/.test(raw.sha256) ? raw.sha256 : ''
    };
    // Only add result fields when they exist, so older signed records keep the same hash.
    if (raw.resultAtSignoff === 'pass' || raw.resultAtSignoff === 'fail' || raw.resultAtSignoff === 'incomplete') signoff.resultAtSignoff = raw.resultAtSignoff;
    if (raw.resultAcknowledged === true) signoff.resultAcknowledged = true;
    project.signoff = signoff;
    if (typeof raw.fingerprint === 'string' && /^[0-9a-f]{8,32}$/.test(raw.fingerprint)) {
      signoff.fingerprint = raw.fingerprint;
    } else {
      signoff.fingerprint = computeFingerprint(project);
    }
    return signoff;
  }

  function cleanProposal(src) {
    if (!isPlainObject(src)) return null;
    const fix = RO.asString(src.fix, 60);
    if (!fix) return null;
    return {
      ruleId: RO.asString(src.ruleId, 80) || 'fallback',
      description: RO.asString(src.description, 400),
      fix: fix,
      fixLabel: RO.asString(src.fixLabel, 120) || fix,
      currentField: RO.asString(src.currentField, 60),
      currentValue: (typeof src.currentValue === 'number' && isFinite(src.currentValue)) || typeof src.currentValue === 'string' ? src.currentValue : null,
      currentText: RO.asString(src.currentText, 120),
      proposedValue: typeof src.proposedValue === 'number' && isFinite(src.proposedValue) ? src.proposedValue : (typeof src.proposedValue === 'string' ? RO.asString(src.proposedValue, 120) : null),
      valueText: RO.asString(src.valueText, 160),
      unit: RO.asString(src.unit, 40),
      confidence: ['low', 'medium', 'high'].indexOf(src.confidence) !== -1 ? src.confidence : 'low',
      reason: RO.asString(src.reason, 600),
      escalated: Boolean(src.escalated),
      refused: Boolean(src.refused),
      refusedReason: RO.asString(src.refusedReason, 600),
      originalRuleId: RO.asString(src.originalRuleId, 80),
      originalFix: RO.asString(src.originalFix, 60),
      originalFixLabel: RO.asString(src.originalFixLabel, 120),
      originalValue: typeof src.originalValue === 'number' && isFinite(src.originalValue) ? src.originalValue : null,
      originalValueText: RO.asString(src.originalValueText, 160),
      actionText: RO.asString(src.actionText, 200)
    };
  }

  function normalizeSnapshot(src, seenIds) {
    if (!isPlainObject(src)) return null;
    let id = typeof src.id === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.id) ? src.id : RO.uid('snap');
    if (seenIds.has(id)) id = RO.uid('snap');
    seenIds.add(id);
    const timestamp = isDateish(src.timestamp) ? src.timestamp : nowISO();
    const out = {
      id: id,
      createdAt: isDateish(src.createdAt) ? src.createdAt : timestamp,
      timestamp: timestamp,
      source: ['manual', 'import', 'simulator', 'demo'].indexOf(src.source) !== -1 ? src.source : 'manual',
      project: RO.asString(src.project, 160).trim(),
      robotModel: RO.asString(src.robotModel, 120).trim(),
      serial: RO.asString(src.serial, 120).trim(),
      mission: RO.asString(src.mission, 160).trim() || 'Diagnostic snapshot',
      mapZone: RO.asString(src.mapZone, 60).trim(),
      speedSetting: cleanTargetNumber(src.speedSetting, { min: 0, max: 20 }),
      obstacleBufferCm: cleanTargetNumber(src.obstacleBufferCm, { min: 0, max: 500 }),
      wifiHandoffThresholdDbm: cleanTargetNumber(src.wifiHandoffThresholdDbm, { min: -120, max: 0 }),
      handoffCount10Min: cleanTargetNumber(src.handoffCount10Min, { min: 0, max: 10000, integer: true }),
      batteryPct: cleanTargetNumber(src.batteryPct, { min: 0, max: 100 }),
      chargerState: ['idle', 'docked', 'charging', 'fault', 'unknown'].indexOf(src.chargerState) !== -1 ? src.chargerState : 'unknown',
      errorCodes: RO.asString(src.errorCodes, 300),
      engineerNote: RO.asString(src.engineerNote, 1500),
      photo: RO.cleanPhoto(src.photo),
      linkedRunId: typeof src.linkedRunId === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.linkedRunId) ? src.linkedRunId : '',
      proposal: null,
      decision: { status: 'pending', by: '', at: '' },
      applied: null
    };
    if (isPlainObject(src.decision) && (src.decision.status === 'approved' || src.decision.status === 'rejected')) {
      out.decision = { status: src.decision.status, by: RO.asString(src.decision.by, 120).trim(), at: isDateish(src.decision.at) ? src.decision.at : '' };
    }
    if (isPlainObject(src.applied) && isDateish(src.applied.at)) {
      out.applied = {
        at: src.applied.at,
        by: RO.asString(src.applied.by, 120).trim() || 'Unknown',
        simulated: true,
        fix: RO.asString(src.applied.fix, 60),
        value: typeof src.applied.value === 'number' && isFinite(src.applied.value) ? src.applied.value : (typeof src.applied.value === 'string' ? RO.asString(src.applied.value, 120) : null)
      };
    }
    out.proposal = cleanProposal(src.proposal) || (RO.Rules && RO.Rules.evaluate ? RO.Rules.evaluate(out) : null);
    return out;
  }

  function normalizeAuditEntries(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 2000).map(function (entry) {
      if (!isPlainObject(entry)) return null;
      const seqNum = Number(entry.seq);
      return {
        seq: isFinite(seqNum) ? Math.max(0, Math.floor(seqNum)) : 0,
        at: isDateish(entry.at) ? entry.at : '',
        actor: RO.asString(entry.actor, 120).trim() || 'Unknown',
        action: RO.asString(entry.action, 40).trim() || 'unknown',
        detail: RO.asString(entry.detail, 1200),
        prevHash: RO.asString(entry.prevHash, 64),
        hash: RO.asString(entry.hash, 64)
      };
    }).filter(Boolean);
  }

  function normalizeTemplate(src, seenIds) {
    if (!isPlainObject(src)) return null;
    const name = RO.asString(src.name, 120).trim();
    if (!name) return null;
    let id = typeof src.id === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.id) ? src.id : RO.uid('tpl');
    const seen = seenIds || new Set();
    if (seen.has(id)) id = RO.uid('tpl');
    seen.add(id);
    const checks = [];
    if (Array.isArray(src.checks)) {
      src.checks.slice(0, 200).forEach(function (entry) {
        const title = typeof entry === 'string' ? entry.trim().slice(0, 200) : (isPlainObject(entry) ? RO.asString(entry.title, 200).trim() : '');
        if (title && checks.indexOf(title) === -1) checks.push(title);
      });
    }
    if (!checks.length) return null;
    return { id: id, name: name, checks: checks, createdAt: isDateish(src.createdAt) ? src.createdAt : nowISO() };
  }

  function normalizeCustomCheck(src, seenIds) {
    if (!isPlainObject(src)) return null;
    const title = RO.asString(src.title, 200).trim();
    if (!title) return null;
    let id = typeof src.id === 'string' && /^[a-z0-9_]{4,40}$/i.test(src.id) ? src.id : RO.uid('chk');
    if (seenIds.has(id)) id = RO.uid('chk');
    seenIds.add(id);
    const result = src.result === 'pass' || src.result === 'fail' || src.result === 'na' ? src.result : null;
    return {
      id: id,
      title: title,
      result: result,
      notes: RO.asString(src.notes, 3000),
      photo: RO.cleanPhoto(src.photo),
      updatedAt: isDateish(src.updatedAt) ? src.updatedAt : nowISO()
    };
  }

  function normalizeProject(raw) {
    if (!isPlainObject(raw)) throw new Error('The backup does not contain a project.');
    const fields = {
      customer: RO.asString(raw.customer, 160).trim(),
      site: RO.asString(raw.site, 200).trim(),
      robotModel: RO.asString(raw.robotModel, 120).trim(),
      serial: RO.asString(raw.serial, 120).trim(),
      engineer: RO.asString(raw.engineer, 160).trim()
    };
    const labels = { customer: 'customer name', site: 'site', robotModel: 'robot model', serial: 'serial number', engineer: 'engineer' };
    const missing = Object.keys(labels).filter(function (key) { return !fields[key]; }).map(function (key) { return labels[key]; });
    if (missing.length) throw new Error('The backup is missing: ' + missing.join(', ') + '.');
    const id = typeof raw.id === 'string' && /^[a-z0-9_-]{4,48}$/i.test(raw.id) ? raw.id : RO.uid('prj');
    const createdAt = isDateish(raw.createdAt) ? raw.createdAt : nowISO();
    const project = {
      id: id,
      createdAt: createdAt,
      updatedAt: isDateish(raw.updatedAt) ? raw.updatedAt : createdAt,
      savedAt: isDateish(raw.savedAt) ? raw.savedAt : (isDateish(raw.updatedAt) ? raw.updatedAt : createdAt),
      lastBackupAt: isDateish(raw.lastBackupAt) ? raw.lastBackupAt : null,
      customer: fields.customer,
      site: fields.site,
      robotModel: fields.robotModel,
      serial: fields.serial,
      date: RO.isISODate(raw.date) ? raw.date : RO.todayISO(),
      engineer: fields.engineer,
      checklist: buildChecklist(raw.checklist),
      issues: [],
      settings: buildSettings(raw.settings),
      customChecks: [],
      targets: normalizeTargets(raw.targets),
      runs: [],
      signoff: null,
      signoffHistory: buildSignoffHistory(raw.signoffHistory)
    };
    const seen = new Set();
    const customSeen = new Set();
    const runSeen = new Set();
    if (Array.isArray(raw.customChecks)) {
      raw.customChecks.slice(0, 200).forEach(function (item) {
        const clean = normalizeCustomCheck(item, customSeen);
        if (clean) project.customChecks.push(clean);
      });
    }
    if (Array.isArray(raw.runs) && raw.runs.length > 500) {
      throw new Error('This project has ' + raw.runs.length + ' test runs. Caranthir supports up to 500 test runs in one project.');
    }
    if (Array.isArray(raw.runs)) {
      raw.runs.forEach(function (item) {
        const clean = normalizeRun(item, runSeen);
        if (clean) project.runs.push(clean);
      });
    }
    if (Array.isArray(raw.issues)) {
      raw.issues.slice(0, 200).forEach(function (issue) {
        const clean = normalizeIssue(issue, seen, customSeen);
        if (clean) project.issues.push(clean);
      });
    }
    if (Array.isArray(raw.snapshots) && raw.snapshots.length) {
      project.snapshots = [];
      const snapSeen = new Set();
      raw.snapshots.slice(0, 500).forEach(function (item) {
        const clean = normalizeSnapshot(item, snapSeen);
        if (clean) project.snapshots.push(clean);
      });
    }
    if (Array.isArray(raw.audit) && raw.audit.length) {
      project.audit = normalizeAuditEntries(raw.audit);
    }
    normalizeSignoff(raw.signoff, project);
    return project;
  }

  function freshProject(fields) {
    const stamp = nowISO();
    return {
      id: RO.uid('prj'),
      createdAt: stamp,
      updatedAt: stamp,
      savedAt: stamp,
      lastBackupAt: null,
      customer: fields.customer,
      site: fields.site,
      robotModel: fields.robotModel,
      serial: fields.serial,
      date: fields.date,
      engineer: fields.engineer,
      checklist: buildChecklist({}),
      issues: [],
      settings: buildSettings({}),
      customChecks: [],
      targets: defaultTargets(),
      runs: [],
      signoff: null,
      signoffHistory: []
    };
  }

  /* ---------- Fingerprint and statistics ---------- */

  function computeFingerprint(project, includeEmptyCustomChecks) {
    const data = {
      customer: project.customer,
      site: project.site,
      robotModel: project.robotModel,
      serial: project.serial,
      date: project.date,
      engineer: project.engineer,
      checklist: [],
      customChecks: [],
      issues: [],
      settings: [],
      signoff: null
    };
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const rec = project.checklist[item.id] || {};
        data.checklist.push([item.id, rec.result || null, rec.notes || '', rec.photo ? RO.hashString(rec.photo.data) : null]);
      });
    });
    (project.customChecks || []).slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }).forEach(function (item) {
      data.customChecks.push([item.id, item.title, item.result || null, item.notes || '', item.photo ? RO.hashString(item.photo.data) : null]);
    });
    // Leave the key out when there are none, so records signed before custom checks keep the same fingerprint.
    if (!data.customChecks.length && !includeEmptyCustomChecks) delete data.customChecks;
    project.issues.slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }).forEach(function (issue) {
      const entry = [
        issue.id, issue.title, issue.severity, issue.owner, issue.status, issue.description || '',
        issue.resolutionNote || '', issue.fromChecklist || null, issue.photo ? RO.hashString(issue.photo.data) : null
      ];
      // Only add a target date when it is set, so older signed records keep the same fingerprint.
      if (issue.dueDate) entry.push(issue.dueDate);
      data.issues.push(entry);
    });
    RO.SETTINGS.forEach(function (def) {
      const rec = project.settings[def.id] || {};
      data.settings.push([
        def.id, rec.value || '', rec.unit || def.unit, rec.changedBy || '', rec.changedAt || '', rec.note || '',
        (rec.history || []).map(function (h) { return [h.from, h.to, h.changedBy, h.changedAt, h.note || '']; })
      ]);
    });
    if (project.targets) {
      const t = project.targets;
      if (t.cycleTime !== null && t.cycleTime !== undefined || t.minSuccessRate !== null && t.minSuccessRate !== undefined || t.maxInterventionsPerHour !== null && t.maxInterventionsPerHour !== undefined || t.minRuns !== null && t.minRuns !== undefined) {
        data.targets = [
          t.cycleTime === undefined ? null : t.cycleTime,
          t.minSuccessRate === undefined ? null : t.minSuccessRate,
          t.maxInterventionsPerHour === undefined ? null : t.maxInterventionsPerHour,
          t.minRuns === undefined ? null : t.minRuns
        ];
      }
    }
    if (Array.isArray(project.runs) && project.runs.length) {
      data.runs = project.runs.map(function (run) {
        return [
          run.id, run.mission, run.targetSeconds, run.actualSeconds, run.result, run.interventions,
          run.note || '', run.photo ? RO.hashString(run.photo.data) : null, run.savedAt || ''
        ];
      });
    }
    if (Array.isArray(project.snapshots) && project.snapshots.length) {
      data.snapshots = project.snapshots.map(function (snap) {
        const p = snap.proposal || {};
        return [
          snap.id, p.ruleId || '', p.fix || '', p.proposedValue === null || p.proposedValue === undefined ? '' : String(p.proposedValue), Boolean(p.escalated),
          snap.decision ? snap.decision.status : '', snap.decision ? snap.decision.by : '', snap.decision ? snap.decision.at : '', snap.applied ? snap.applied.at : ''
        ];
      });
    }
    if (Array.isArray(project.audit) && project.audit.length) {
      data.audit = project.audit.map(function (entry) { return [entry.seq, entry.at, entry.actor, entry.action, entry.detail, entry.hash]; });
    }
    if (project.signoff) {
      data.signoff = [
        project.signoff.customerName, project.signoff.typedName, project.signoff.date,
        project.signoff.note || '', (project.signoff.acceptedIssueIds || []).slice().sort()
      ];
      if (project.signoff.resultAtSignoff) data.signoff.push(project.signoff.resultAtSignoff);
      if (project.signoff.resultAcknowledged === true) data.signoff.push(true);
    }
    return RO.hashString(JSON.stringify(data));
  }

  /* ---------- Record hash (SHA-256 over canonical JSON) ---------- */

  function signableRecord(project) {
    const copy = JSON.parse(JSON.stringify(project));
    delete copy.lastBackupAt;
    if (copy.signoff && typeof copy.signoff === 'object') delete copy.signoff.sha256;
    return copy;
  }

  function computeRecordHash(project) {
    return RO.sha256(RO.canonicalJSON(signableRecord(project)));
  }

  function makeRecordId(stamp) {
    const d = RO.parseDate(stamp) || new Date();
    const datePart = d.getFullYear() + RO.pad2(d.getMonth() + 1) + RO.pad2(d.getDate());
    const chars = '0123456789ABCDEF';
    let rand = '';
    for (let i = 0; i < 6; i += 1) rand += chars.charAt(Math.floor(Math.random() * 16));
    return 'RCP-' + datePart + '-' + rand;
  }

  function verifyProjectHash(project) {
    if (!project || !project.signoff) {
      return { state: 'unsigned', message: 'This project is not signed, so it has no record hash.' };
    }
    if (!project.signoff.sha256) {
      return { state: 'nohash', message: 'This signature was recorded before SHA-256 hashing. Sign again to create a record hash.' };
    }
    const computed = computeRecordHash(project);
    const stored = project.signoff.sha256;
    const hashValid = computed === stored;
    return {
      state: hashValid ? 'valid' : 'changed',
      recordId: project.signoff.recordId || '',
      stored: stored,
      computed: computed,
      hashValid: hashValid,
      signatureCurrent: isSignoffCurrent(project),
      signedAt: project.signoff.signedAt,
      customer: project.customer
    };
  }

  /* ---------- Signed digest (short verification code kept outside the app) ---------- */

  function verificationCode(sha256) {
    const text = String(sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(text)) return '';
    const raw = text.slice(0, 16).toUpperCase();
    return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12) + '-' + raw.slice(12, 16);
  }

  function signedDigest(project) {
    if (!project || !project.signoff || !project.signoff.sha256 || !project.signoff.recordId) return null;
    const results = computeResults(project);
    return {
      format: 'caranthir-signed-digest',
      version: 1,
      projectId: project.id,
      recordId: project.signoff.recordId,
      sha256: project.signoff.sha256,
      verificationCode: verificationCode(project.signoff.sha256),
      signedAt: project.signoff.signedAt || '',
      customer: project.customer || '',
      site: project.site || '',
      robotModel: project.robotModel || '',
      serial: project.serial || '',
      signer: project.signoff.typedName || '',
      measuredResult: results.overall,
      resultAtSignoff: project.signoff.resultAtSignoff || results.overall
    };
  }

  function verifyDigest(project, raw) {
    const digest = isPlainObject(raw) ? raw : null;
    const sha = digest && typeof digest.sha256 === 'string' ? digest.sha256 : '';
    const recordId = digest && typeof digest.recordId === 'string' ? digest.recordId : '';
    const code = verificationCode(sha);
    const fileCode = digest && typeof digest.verificationCode === 'string' ? digest.verificationCode.trim().slice(0, 80) : '';
    const safeRecordId = recordId.slice(0, 80);
    const formatOk = !!digest && (digest.format === 'caranthir-signed-digest' || digest.format === 'attest-signed-digest');
    if (!digest || !formatOk || !code || !/^[A-Za-z0-9_-]{4,40}$/.test(recordId)) {
      return {
        state: 'invalid', label: 'NOT A DIGEST',
        message: 'This file is not a valid Caranthir signed digest. It needs the Caranthir digest format, a record ID, a 64-character SHA-256 hash and a verification code.',
        recordId: safeRecordId, verificationCode: code, fileVerificationCode: fileCode, stored: sha, computed: ''
      };
    }
    if (fileCode !== code) {
      return {
        state: 'badcode', label: 'CODE DOES NOT MATCH',
        message: 'The verification code in this file does not match its record hash. The hash gives ' + code + ', but the file has ' + (fileCode || 'no verification code') + '. The file was edited, or the code was copied wrong.',
        recordId: recordId, verificationCode: code, fileVerificationCode: fileCode, stored: sha, computed: ''
      };
    }
    const base = { recordId: recordId, verificationCode: code, fileVerificationCode: fileCode, stored: sha, computed: '' };
    if (!project || !project.signoff) {
      return Object.assign(base, {
        state: 'missing', label: 'NOT ON THIS DEVICE',
        message: 'No signed project with this record is saved on this device. Import the project JSON backup first, then verify the digest again.'
      });
    }
    const stored = project.signoff.sha256 || '';
    if (project.signoff.recordId !== recordId || stored !== sha) {
      return Object.assign(base, {
        state: 'different', label: 'DIFFERENT RECORD', computed: stored,
        message: 'This digest belongs to record ' + recordId + '. The project on this device is ' + (project.signoff.recordId || 'not signed') + '.'
      });
    }
    const verified = verifyProjectHash(project);
    const out = Object.assign(base, { computed: verified.computed || stored });
    if (verified.state === 'valid' && verified.signatureCurrent) {
      // The hash binds the record, not the digest metadata. Check every printed
      // detail against the signed project so edited customer, signer or result
      // fields cannot pass as a match.
      const expected = signedDigest(project);
      const fields = ['projectId', 'signedAt', 'customer', 'site', 'robotModel', 'serial', 'signer', 'measuredResult', 'resultAtSignoff'];
      const altered = fields.filter(function (name) {
        return String(expected[name] === null || expected[name] === undefined ? '' : expected[name]) !== String(digest[name] === null || digest[name] === undefined ? '' : digest[name]);
      });
      if (altered.length) {
        return Object.assign(out, {
          state: 'altered', label: 'DIGEST ALTERED', alteredFields: altered,
          message: 'The hash and verification code match, but the digest details do not match the signed record on this device (' + altered.join(', ') + ').'
        });
      }
      return Object.assign(out, {
        state: 'valid', label: 'DIGEST MATCH',
        message: 'The digest matches the signed record on this device. The verification code is the first 16 characters of the record hash. It checks consistency with the record hash, not who created or signed the record.'
      });
    }
    return Object.assign(out, {
      state: 'changed', label: 'CHANGED',
      message: 'This digest matches the signed hash, but the record on this device was changed after sign-off.'
    });
  }

  /* ---------- Measured results ---------- */

  function roundTo(value, places) {
    const f = Math.pow(10, places === undefined ? 2 : places);
    return Math.round(value * f) / f;
  }

  function fmtNum(value) {
    if (value === null || value === undefined) return '-';
    return String(roundTo(Number(value), 2));
  }

  // Exact decimal comparison helpers. Using binary floats for an "exact" check
  // can flip a boundary, for example 0.1 + 0.2 > 0.3 or 57 / 100 * 100 < 57.
  function pow10Big(exp) {
    let value = 1n;
    for (let i = 0; i < exp; i += 1) value *= 10n;
    return value;
  }

  function decimalParts(value) {
    let text = String(Number(value)).toLowerCase();
    let exp = 0;
    const ePos = text.indexOf('e');
    if (ePos !== -1) {
      exp = Number(text.slice(ePos + 1));
      text = text.slice(0, ePos);
    }
    let sign = 1n;
    if (text.charAt(0) === '-') { sign = -1n; text = text.slice(1); }
    else if (text.charAt(0) === '+') text = text.slice(1);
    const dot = text.indexOf('.');
    const intPart = dot === -1 ? text : text.slice(0, dot);
    const fracPart = dot === -1 ? '' : text.slice(dot + 1);
    const scale = fracPart.length - exp;
    let digits = BigInt((intPart || '0') + fracPart);
    if (scale < 0) return { value: digits * sign * pow10Big(-scale), scale: 0 };
    return { value: digits * sign, scale: scale };
  }

  function decimalSumLE(leftParts, rightParts) {
    let scale = 0;
    leftParts.concat(rightParts).forEach(function (part) { if (part.scale > scale) scale = part.scale; });
    function sum(parts) {
      return parts.reduce(function (total, part) {
        return total + part.value * pow10Big(scale - part.scale);
      }, 0n);
    }
    return sum(leftParts) <= sum(rightParts);
  }

  function computeResults(project) {
    const targets = normalizeTargets(project && project.targets);
    const runs = (Array.isArray(project && project.runs) ? project.runs : []).filter(function (run) {
      if (!run || run.actualSeconds === null || run.actualSeconds === undefined) return false;
      const value = Number(run.actualSeconds);
      return isFinite(value) && value > 0 && value <= 86400;
    });
    const count = runs.length;
    const seconds = runs.map(function (run) { return Number(run.actualSeconds); });
    const secondParts = seconds.map(decimalParts);
    const secondScale = secondParts.reduce(function (max, part) { return Math.max(max, part.scale); }, 0);
    const totalScaled = secondParts.reduce(function (sum, part) {
      return sum + part.value * pow10Big(secondScale - part.scale);
    }, 0n);
    const totalRaw = seconds.reduce(function (sum, n) { return sum + n; }, 0);
    const totalSeconds = roundTo(totalRaw, 2);
    const meanRaw = count ? totalRaw / count : null;
    const mean = meanRaw === null ? null : roundTo(meanRaw, 2);
    const sortedSeconds = count ? seconds.slice().sort(function (a, b) { return a - b; }) : [];
    let medianRaw = null;
    if (count) {
      const mid = Math.floor(sortedSeconds.length / 2);
      medianRaw = sortedSeconds.length % 2 === 1 ? sortedSeconds[mid] : (sortedSeconds[mid - 1] + sortedSeconds[mid]) / 2;
    }
    const median = medianRaw === null ? null : roundTo(medianRaw, 2);
    const passed = runs.filter(function (run) { return run.result === 'pass'; }).length;
    const successRateRaw = count ? (passed / count) * 100 : null;
    const successRate = successRateRaw === null ? null : roundTo(successRateRaw, 1);
    // 95% Wilson score interval for the success rate. The lower bound does not
    // change the PASS/FAIL result, but a PASS whose lower bound is below the
    // success target cannot be signed off until more runs support the target.
    let successLowerExact = null;
    let successLower95 = null;
    let successUpper95 = null;
    if (count) {
      const z = 1.96;
      const p = passed / count;
      const denom = 1 + (z * z) / count;
      const center = p + (z * z) / (2 * count);
      const half = z * Math.sqrt((p * (1 - p)) / count + (z * z) / (4 * count * count));
      successLowerExact = ((center - half) / denom) * 100;
      successLower95 = roundTo(successLowerExact, 1);
      successUpper95 = roundTo(((center + half) / denom) * 100, 1);
    }
    const totalInterventions = runs.reduce(function (sum, run) {
      const n = Math.round(Number(run.interventions));
      return sum + (isFinite(n) && n > 0 ? n : 0);
    }, 0);
    const interventionsPerHour = count ? roundTo((totalInterventions * 3600) / totalRaw, 2) : null;

    const cycleTarget = targets.cycleTime === null ? null : decimalParts(targets.cycleTime);
    const successTarget = targets.minSuccessRate === null ? null : decimalParts(targets.minSuccessRate);
    const interventionsTarget = targets.maxInterventionsPerHour === null ? null : decimalParts(targets.maxInterventionsPerHour);
    let cyclePass = null;
    if (cycleTarget && count) {
      const sortedParts = sortedSeconds.map(decimalParts);
      const mid = Math.floor(sortedParts.length / 2);
      const meanOk = decimalSumLE(secondParts, [{ value: cycleTarget.value * BigInt(count), scale: cycleTarget.scale }]);
      const medianOk = sortedParts.length % 2 === 1
        ? decimalSumLE([sortedParts[mid]], [cycleTarget])
        : decimalSumLE([sortedParts[mid - 1], sortedParts[mid]], [{ value: cycleTarget.value * 2n, scale: cycleTarget.scale }]);
      cyclePass = meanOk && medianOk;
    }
    const successPass = successTarget && count
      ? BigInt(passed) * 100n * pow10Big(successTarget.scale) >= successTarget.value * BigInt(count)
      : null;
    const successCaution = successPass === true && successLowerExact < targets.minSuccessRate;
    const interventionsPass = interventionsTarget && count
      ? BigInt(totalInterventions) * 3600n * pow10Big(secondScale) * pow10Big(interventionsTarget.scale) <= interventionsTarget.value * totalScaled
      : null;

    const missing = [];
    if (targets.cycleTime === null) missing.push('Target cycle time in seconds');
    if (targets.minSuccessRate === null) missing.push('Minimum success rate in percent');
    if (targets.maxInterventionsPerHour === null) missing.push('Maximum interventions per hour');
    if (targets.minRuns === null) missing.push('Minimum number of runs');

    const checks = [
      {
        key: 'cycle',
        label: 'Cycle time',
        target: targets.cycleTime,
        missing: targets.cycleTime === null,
        missingText: 'Set a target cycle time in seconds.',
        targetText: targets.cycleTime === null ? 'Not set' : 'Mean and median at or below ' + fmtNum(targets.cycleTime) + ' s',
        actualText: count ? 'Mean ' + fmtNum(mean) + ' s, median ' + fmtNum(median) + ' s' : 'No runs yet',
        pass: cyclePass
      },
      {
        key: 'success',
        label: 'Success rate',
        target: targets.minSuccessRate,
        missing: targets.minSuccessRate === null,
        missingText: 'Set a minimum success rate between 0 and 100 percent.',
        targetText: targets.minSuccessRate === null ? 'Not set' : 'At least ' + fmtNum(targets.minSuccessRate) + '% of runs pass',
        actualText: count ? fmtNum(successRate) + '% (' + passed + ' of ' + count + ' ' + (count === 1 ? 'run' : 'runs') + ' pass)' : 'No runs yet',
        pass: successPass
      },
      {
        key: 'interventions',
        label: 'Interventions per hour',
        target: targets.maxInterventionsPerHour,
        missing: targets.maxInterventionsPerHour === null,
        missingText: 'Set a maximum number of human interventions per hour.',
        targetText: targets.maxInterventionsPerHour === null ? 'Not set' : 'At most ' + fmtNum(targets.maxInterventionsPerHour) + ' per hour',
        actualText: count ? fmtNum(interventionsPerHour) + ' per hour (' + totalInterventions + ' in ' + fmtNum(totalSeconds) + ' s)' : 'No runs yet',
        pass: interventionsPass
      },
      {
        key: 'runs',
        label: 'Number of runs',
        target: targets.minRuns,
        missing: targets.minRuns === null,
        missingText: 'Set the minimum number of mission runs.',
        targetText: targets.minRuns === null ? 'Not set' : 'At least ' + fmtNum(targets.minRuns) + ' ' + (targets.minRuns === 1 ? 'run' : 'runs'),
        actualText: count + ' ' + (count === 1 ? 'run' : 'runs'),
        pass: targets.minRuns === null ? null : (count >= targets.minRuns ? true : null)
      }
    ];

    let overall = 'pass';
    if (missing.length || !count) overall = 'incomplete';
    else if (targets.minRuns !== null && count < targets.minRuns) overall = 'incomplete';
    else if (checks.some(function (check) { return check.pass === false; })) overall = 'fail';

    return {
      targets: targets,
      runCount: count,
      passed: passed,
      mean: mean,
      median: median,
      successRate: successRate,
      successLower95: successLower95,
      successUpper95: successUpper95,
      successCaution: successCaution,
      totalSeconds: totalSeconds,
      totalInterventions: totalInterventions,
      interventionsPerHour: interventionsPerHour,
      missing: missing,
      checks: checks,
      overall: overall
    };
  }

  function isOpenIssue(issue) {
    return RO.OPEN_STATUSES.indexOf(issue.status) !== -1;
  }

  function isIssueOverdue(issue) {
    if (!issue || !isOpenIssue(issue) || !RO.isISODate(issue.dueDate)) return false;
    return issue.dueDate < RO.todayISO();
  }

  function isSignoffCurrent(project) {
    if (!project.signoff) return false;
    const signed = project.signoff.fingerprint;
    if (signed === computeFingerprint(project)) return true;
    // Version 1.8.0 signed with an empty custom check list included.
    return !(project.customChecks || []).length && signed === computeFingerprint(project, true);
  }

  function getStats(project) {
    const stats = { total: RO.TOTAL_CHECKS, answered: 0, pass: 0, fail: 0, na: 0, unanswered: 0 };
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const rec = project.checklist[item.id];
        if (!rec || !rec.result) {
          stats.unanswered += 1;
        } else {
          stats.answered += 1;
          stats[rec.result] += 1;
        }
      });
    });
    (Array.isArray(project.customChecks) ? project.customChecks : []).forEach(function (item) {
      if (!item || !item.result) {
        stats.unanswered += 1;
      } else {
        stats.answered += 1;
        stats[item.result] += 1;
      }
    });
    stats.total = RO.TOTAL_CHECKS + (Array.isArray(project.customChecks) ? project.customChecks.length : 0);
    stats.percent = stats.total ? Math.round((stats.answered / stats.total) * 100) : 0;
    const open = project.issues.filter(isOpenIssue);
    stats.openBy = { critical: 0, major: 0, minor: 0 };
    open.forEach(function (issue) { stats.openBy[issue.severity] = (stats.openBy[issue.severity] || 0) + 1; });
    stats.open = open.length;
    stats.openCritical = stats.openBy.critical;
    stats.overdue = open.filter(isIssueOverdue).length;
    stats.resolved = project.issues.filter(function (issue) { return issue.status === 'resolved'; }).length;
    stats.settingsRecorded = RO.SETTINGS.filter(function (def) {
      const rec = project.settings[def.id];
      return !!(rec && rec.value && rec.value.trim());
    }).length;
    stats.signoffState = !project.signoff ? 'none' : (isSignoffCurrent(project) ? 'current' : 'stale');
    stats.signed = stats.signoffState === 'current';
    stats.status = statusFor(project, stats);
    return stats;
  }

  function statusFor(project, stats) {
    if (stats.signoffState === 'current') {
      const signedResult = project.signoff && project.signoff.resultAtSignoff ? project.signoff.resultAtSignoff : computeResults(project).overall;
      if (signedResult === 'fail') return { key: 'signed', label: 'Signed - targets not met', short: 'Signed - FAIL', tone: 'bad' };
      if (signedResult === 'incomplete') return { key: 'signed', label: 'Signed - results not ready', short: 'Signed - NOT READY', tone: 'warn' };
      return { key: 'signed', label: 'Signed - ready to export', short: 'Signed', tone: 'ok' };
    }
    if (stats.signoffState === 'stale') {
      return { key: 'stale', label: 'Signature out of date', short: 'Re-sign', tone: 'warn' };
    }
    if (stats.unanswered > 0) {
      return { key: 'commissioning', label: 'In commissioning', short: 'In progress', tone: 'neutral' };
    }
    if (stats.openCritical > 0) {
      return { key: 'blocked', label: 'Critical issue open', short: 'Blocked', tone: 'bad' };
    }
    const measured = computeResults(project);
    if (measured.overall === 'fail') {
      return { key: 'results-fail', label: 'Measured targets not met', short: 'Not met', tone: 'bad' };
    }
    if (measured.overall === 'incomplete') {
      return { key: 'results-incomplete', label: 'Measured results not ready', short: 'Not ready', tone: 'warn' };
    }
    if (measured.overall === 'pass' && measured.successCaution) {
      return { key: 'results-caution', label: 'Not enough runs to confirm PASS', short: 'Need runs', tone: 'warn' };
    }
    return { key: 'ready', label: 'Ready for sign-off', short: 'Ready', tone: 'ready' };
  }

  function signoffBlockers(project) {
    const stats = getStats(project);
    const openIssues = project.issues.filter(isOpenIssue);
    const results = computeResults(project);
    return {
      unanswered: stats.unanswered,
      criticalOpen: openIssues.filter(function (issue) { return issue.severity === 'critical'; }),
      openIssues: openIssues,
      settingsMissing: RO.SETTINGS.length - stats.settingsRecorded,
      cautionBlock: results.overall === 'pass' && results.successCaution,
      results: results,
      stats: stats
    };
  }

  /* ---------- Storage ---------- */

  function probeStorage() {
    try {
      const testKey = KEY + '.probe';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return true;
    } catch (error) {
      return false;
    }
  }

  function load() {
    state = { schema: 1, projects: [], templates: [] };
    meta = { storageAvailable: true, lastError: null, warning: '', lastSavedAt: null };
    let raw = null;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch (error) {
      meta.storageAvailable = false;
      meta.lastError = 'unavailable';
      return;
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.projects)) {
          parsed.projects.forEach(function (item) {
            try {
              state.projects.push(normalizeProject(item));
            } catch (error) {
              meta.warning = 'One saved project could not be read and was skipped.';
            }
          });
          if (Array.isArray(parsed.templates)) {
            const seenTemplates = new Set();
            parsed.templates.slice(0, 100).forEach(function (entry) {
              const clean = normalizeTemplate(entry, seenTemplates);
              if (clean) state.templates.push(clean);
            });
          }
        }
      } catch (error) {
        try {
          window.localStorage.setItem(KEY + '.corrupt', raw);
        } catch (ignored) { /* keep the original value in place if there is no room for a copy */ }
        meta.warning = 'Saved data on this device could not be read. A copy was kept, and the app started with an empty list.';
      }
    }
    meta.storageAvailable = probeStorage();
    if (!meta.storageAvailable) meta.lastError = 'unavailable';
  }

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
      meta.storageAvailable = true;
      meta.lastError = null;
      meta.lastSavedAt = new Date();
      return true;
    } catch (error) {
      const quota = !!error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22 || error.code === 1014);
      meta.lastError = quota ? 'quota' : 'unavailable';
      meta.storageAvailable = false;
      return false;
    }
  }

  /* ---------- Project operations ---------- */

  function getProject(id) {
    return state.projects.find(function (project) { return project.id === id; }) || null;
  }

  function createProject(fields) {
    const project = freshProject({
      customer: String(fields.customer || '').trim().slice(0, 160),
      site: String(fields.site || '').trim().slice(0, 200),
      robotModel: String(fields.robotModel || '').trim().slice(0, 120),
      serial: String(fields.serial || '').trim().slice(0, 120),
      date: RO.isISODate(fields.date) ? fields.date : RO.todayISO(),
      engineer: String(fields.engineer || '').trim().slice(0, 160)
    });
    state.projects.unshift(project);
    return project;
  }

  function updateProjectFields(project, fields) {
    project.customer = String(fields.customer || '').trim().slice(0, 160);
    project.site = String(fields.site || '').trim().slice(0, 200);
    project.robotModel = String(fields.robotModel || '').trim().slice(0, 120);
    project.serial = String(fields.serial || '').trim().slice(0, 120);
    project.date = RO.isISODate(fields.date) ? fields.date : project.date;
    project.engineer = String(fields.engineer || '').trim().slice(0, 160);
    touchProject(project);
    return project;
  }

  function deleteProject(id) {
    const index = state.projects.findIndex(function (project) { return project.id === id; });
    if (index !== -1) state.projects.splice(index, 1);
  }

  function duplicateProject(id) {
    const source = getProject(id);
    if (!source) return null;
    const copy = JSON.parse(JSON.stringify(source));
    copy.id = RO.uid('prj');
    copy.customer = (copy.customer || '') + ' (copy)';
    copy.createdAt = nowISO();
    copy.updatedAt = copy.createdAt;
    copy.savedAt = copy.createdAt;
    copy.lastBackupAt = null;
    copy.signoff = null;
    copy.signoffHistory = [];
    state.projects.unshift(copy);
    return copy;
  }

  function exportPayload(project) {
    return {
      format: 'robotops-handover-project',
      version: 1,
      appVersion: RO.VERSION,
      exportedAt: nowISO(),
      project: JSON.parse(JSON.stringify(project))
    };
  }

  function exportAllPayload() {
    return {
      format: 'robotops-handover-backup',
      version: 1,
      appVersion: RO.VERSION,
      exportedAt: nowISO(),
      projects: state.projects.map(function (project) { return JSON.parse(JSON.stringify(project)); }),
      templates: JSON.parse(JSON.stringify(getTemplates()))
    };
  }

  // Adds templates from a backup without replacing ones already on this device.
  function importTemplates(entries) {
    if (!Array.isArray(entries)) return 0;
    const list = getTemplates();
    const ids = new Set(list.map(function (tpl) { return tpl.id; }));
    let added = 0;
    entries.slice(0, 100).forEach(function (entry) {
      if (list.length >= 100 || !isPlainObject(entry) || ids.has(entry.id)) return;
      const clean = normalizeTemplate(entry, ids);
      if (clean) { list.push(clean); added += 1; }
    });
    return added;
  }

  function markBackedUp(project) {
    if (!project) return null;
    project.lastBackupAt = nowISO();
    return project.lastBackupAt;
  }

  function normalizeBackup(data) {
    if (!isPlainObject(data)) throw new Error('This file does not contain a project backup.');
    if (data.format === 'robotops-handover-backup') {
      if (data.version !== undefined && Number(data.version) > 1) {
        throw new Error('This backup was made with a newer version of the app and cannot be opened here.');
      }
      if (!Array.isArray(data.projects) || !data.projects.length) {
        throw new Error('This backup does not contain any projects.');
      }
      const seen = new Set();
      return data.projects.map(function (raw, index) {
        let project;
        try {
          project = normalizeProject(raw);
        } catch (error) {
          throw new Error('Project ' + (index + 1) + ' in this backup: ' + (error && error.message ? error.message : 'it could not be read.'));
        }
        if (seen.has(project.id)) {
          throw new Error('Project ' + (index + 1) + ' in this backup has the same ID as another project in the file. The file cannot be imported.');
        }
        seen.add(project.id);
        return project;
      });
    }
    return [normalizeImport(data)];
  }

  function normalizeImport(data) {
    if (!isPlainObject(data)) throw new Error('This file does not contain a project backup.');
    if (data.format !== undefined && data.format !== 'robotops-handover-project') {
      throw new Error('This file is not a Caranthir project backup.');
    }
    if (data.format === 'robotops-handover-project' && data.version !== undefined && Number(data.version) > 1) {
      throw new Error('This backup was made with a newer version of the app and cannot be opened here.');
    }
    const rawProject = data.format === 'robotops-handover-project' ? data.project : (data.project && !data.checklist ? data.project : data);
    return normalizeProject(rawProject);
  }

  function putImportedProject(project) {
    const index = state.projects.findIndex(function (item) { return item.id === project.id; });
    if (index === -1) state.projects.unshift(project);
    else state.projects.splice(index, 1, project);
    return project;
  }

  /* ---------- Checklist operations ---------- */

  function checkRef(project, id) {
    const standard = RO.CHECK_INDEX[id];
    if (standard) return { code: standard.item.code, title: standard.item.title, standards: Array.isArray(standard.item.standards) ? standard.item.standards.slice() : [], rec: project.checklist[id], custom: false };
    const list = project.customChecks || [];
    const index = list.findIndex(function (entry) { return entry.id === id; });
    if (index === -1) return null;
    return { code: 'C' + (index + 1), title: list[index].title, rec: list[index], custom: true };
  }

  function linkedAutoIssue(project, id) {
    return project.issues.find(function (issue) { return issue.fromChecklist === id && issue.auto; }) || null;
  }

  function applyCheckResult(project, itemId, result) {
    const ref = checkRef(project, itemId);
    const rec = ref.rec;
    const previous = rec.result;
    const stamp = nowISO();
    rec.result = result;
    rec.updatedAt = stamp;
    const linked = linkedAutoIssue(project, itemId);
    let event = null;
    let issue = linked;
    if (result === 'fail') {
      if (!linked) {
        issue = {
          id: RO.uid('iss'),
          title: ('Failed check: ' + ref.title).slice(0, 160),
          severity: 'major',
          owner: 'Unassigned',
          status: 'open',
          description: (rec.notes || '').slice(0, 1500),
          photo: rec.photo ? { data: rec.photo.data, w: rec.photo.w, h: rec.photo.h } : null,
          fromChecklist: itemId,
          auto: true,
          createdAt: stamp,
          updatedAt: stamp,
          dueDate: '',
          resolvedAt: null,
          resolutionNote: ''
        };
        project.issues.unshift(issue);
        event = 'created';
      } else if (linked.status === 'resolved') {
        linked.status = 'open';
        linked.resolvedAt = null;
        if (linked.resolutionNote && linked.resolutionNote.indexOf('Resolved automatically:') === 0) linked.resolutionNote = '';
        linked.updatedAt = stamp;
        event = 'reopened';
      }
    } else if (previous === 'fail' && linked && linked.status !== 'resolved') {
      linked.status = 'resolved';
      linked.resolvedAt = stamp;
      linked.updatedAt = stamp;
      if (!linked.resolutionNote) {
        linked.resolutionNote = 'Resolved automatically: checklist item ' + ref.code + ' changed to ' + (result ? RO.RESULTS[result].label : 'no result') + '.';
      }
      event = 'resolved';
    }
    touchProject(project, stamp);
    return { event: event, issue: issue };
  }

  function setCheckResult(project, itemId, result) {
    if (!RO.CHECK_INDEX[itemId] || ['pass', 'fail', 'na', null].indexOf(result) === -1) return { event: null, issue: null };
    return applyCheckResult(project, itemId, result);
  }

  function setCheckNotes(project, itemId, notes) {
    const rec = project.checklist[itemId];
    if (!rec) return;
    rec.notes = String(notes || '').slice(0, 3000);
    rec.updatedAt = nowISO();
    touchProject(project);
  }

  function setCheckPhoto(project, itemId, photo) {
    const rec = project.checklist[itemId];
    if (!rec) return;
    rec.photo = RO.cleanPhoto(photo);
    rec.updatedAt = nowISO();
    touchProject(project);
  }

  /* ---------- Custom check operations ---------- */

  function ensureCustomChecks(project) {
    if (!Array.isArray(project.customChecks)) project.customChecks = [];
    return project.customChecks;
  }

  function addCustomCheck(project, title) {
    const t = String(title || '').trim().slice(0, 200);
    if (!t) throw new Error('Custom check title is required.');
    const list = ensureCustomChecks(project);
    if (list.length >= 200) throw new Error('This project already has the maximum number of custom checks.');
    const item = { id: RO.uid('chk'), title: t, result: null, notes: '', photo: null, updatedAt: nowISO() };
    list.push(item);
    touchProject(project);
    return item;
  }

  function updateCustomCheck(project, id, data) {
    const list = ensureCustomChecks(project);
    const item = list.find(function (entry) { return entry.id === id; });
    if (!item) throw new Error('This check no longer exists. Reload the page.');
    const title = String((data || {}).title || '').trim().slice(0, 200);
    if (!title) throw new Error('Custom check title is required.');
    const linked = linkedAutoIssue(project, id);
    if (linked && linked.title === ('Failed check: ' + item.title).slice(0, 160)) {
      linked.title = ('Failed check: ' + title).slice(0, 160);
      linked.updatedAt = nowISO();
    }
    item.title = title;
    item.updatedAt = nowISO();
    touchProject(project);
    return item;
  }

  function setCustomCheckResult(project, id, result) {
    const exists = ensureCustomChecks(project).some(function (entry) { return entry.id === id; });
    if (!exists || ['pass', 'fail', 'na', null].indexOf(result) === -1) return { event: null, issue: null };
    return applyCheckResult(project, id, result);
  }

  function setCustomCheckNotes(project, id, notes) {
    const list = ensureCustomChecks(project);
    const item = list.find(function (entry) { return entry.id === id; });
    if (!item) return;
    item.notes = String(notes || '').slice(0, 3000);
    item.updatedAt = nowISO();
    touchProject(project);
  }

  function setCustomCheckPhoto(project, id, photo) {
    const list = ensureCustomChecks(project);
    const item = list.find(function (entry) { return entry.id === id; });
    if (!item) return;
    item.photo = RO.cleanPhoto(photo);
    item.updatedAt = nowISO();
    touchProject(project);
  }

  function deleteCustomCheck(project, id) {
    const list = ensureCustomChecks(project);
    const index = list.findIndex(function (entry) { return entry.id === id; });
    if (index !== -1) {
      project.issues.forEach(function (issue) {
        if (issue.fromChecklist !== id) return;
        issue.fromChecklist = null;
        issue.auto = false;
        issue.updatedAt = nowISO();
      });
      list.splice(index, 1);
      touchProject(project);
    }
  }

  /* ---------- Template operations ---------- */

  function getTemplates() {
    if (!Array.isArray(state.templates)) state.templates = [];
    return state.templates;
  }

  function saveTemplate(name, checks, existingId) {
    const cleanName = String(name || '').trim().slice(0, 120);
    if (!cleanName) throw new Error('Enter a template name.');
    const titles = [];
    (Array.isArray(checks) ? checks : []).forEach(function (entry) {
      const title = typeof entry === 'string' ? entry.trim().slice(0, 200) : (entry && typeof entry.title === 'string' ? entry.title.trim().slice(0, 200) : '');
      if (title && titles.indexOf(title) === -1) titles.push(title);
    });
    if (!titles.length) throw new Error('This project has no custom checks to save. Add a custom check first.');
    const list = getTemplates();
    if (existingId) {
      const existing = list.find(function (tpl) { return tpl.id === existingId; });
      if (!existing) throw new Error('This template no longer exists.');
      existing.name = cleanName;
      existing.checks = titles;
      return existing;
    }
    if (list.length >= 100) throw new Error('You have reached the maximum number of templates.');
    const template = { id: RO.uid('tpl'), name: cleanName, checks: titles, createdAt: nowISO() };
    list.unshift(template);
    return template;
  }

  function deleteTemplate(id) {
    const list = getTemplates();
    const index = list.findIndex(function (tpl) { return tpl.id === id; });
    if (index !== -1) list.splice(index, 1);
  }

  function applyTemplate(project, templateId) {
    const template = getTemplates().find(function (tpl) { return tpl.id === templateId; });
    if (!template) throw new Error('This template no longer exists.');
    const list = ensureCustomChecks(project);
    const existing = new Set(list.map(function (item) { return String(item.title || '').trim().toLowerCase(); }));
    let added = 0;
    template.checks.forEach(function (title) {
      const key = String(title || '').trim().toLowerCase();
      if (!key || existing.has(key) || list.length >= 200) return;
      list.push({ id: RO.uid('chk'), title: title.slice(0, 200), result: null, notes: '', photo: null, updatedAt: nowISO() });
      existing.add(key);
      added += 1;
    });
    if (added) touchProject(project);
    return added;
  }

  /* ---------- Bulk checklist operations ---------- */

  function bulkSetRemaining(project, result) {
    if (result !== 'pass' && result !== 'na') throw new Error('Choose Pass or N/A.');
    const changes = [];
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const rec = project.checklist[item.id];
        if (rec && !rec.result) {
          setCheckResult(project, item.id, result);
          changes.push({ kind: 'check', id: item.id, previous: null, result: result });
        }
      });
    });
    ensureCustomChecks(project).forEach(function (item) {
      if (item && !item.result) {
        item.result = result;
        item.updatedAt = nowISO();
        changes.push({ kind: 'custom', id: item.id, previous: null, result: result });
      }
    });
    if (changes.length) touchProject(project);
    return changes;
  }

  function undoBulkSetRemaining(project, changes) {
    if (!Array.isArray(changes)) return 0;
    let restored = 0;
    changes.slice().reverse().forEach(function (change) {
      if (!change) return;
      if (change.kind === 'check') {
        const rec = project.checklist[change.id];
        if (rec && rec.result === change.result) {
          rec.result = change.previous === undefined ? null : change.previous;
          rec.updatedAt = nowISO();
          restored += 1;
        }
      } else if (change.kind === 'custom') {
        const item = ensureCustomChecks(project).find(function (entry) { return entry.id === change.id; });
        if (item && item.result === change.result) {
          item.result = change.previous === undefined ? null : change.previous;
          item.updatedAt = nowISO();
          restored += 1;
        }
      }
    });
    if (restored) touchProject(project);
    return restored;
  }

  /* ---------- Issue operations ---------- */

  function sanitizeIssueInput(existing, data) {
    const title = String(data.title || '').trim().slice(0, 160);
    if (!title) throw new Error('Issue title is required.');
    const status = RO.STATUS_MAP[data.status] ? data.status : (existing ? existing.status : 'open');
    const owner = String(data.owner || '').trim().slice(0, 120) || 'Unassigned';
    const stamp = nowISO();
    let resolvedAt = null;
    if (status === 'resolved') resolvedAt = existing && existing.status === 'resolved' && existing.resolvedAt ? existing.resolvedAt : stamp;
    return {
      title: title,
      severity: RO.SEVERITY_MAP[data.severity] ? data.severity : (existing ? existing.severity : 'major'),
      owner: owner,
      status: status,
      description: String(data.description || '').slice(0, 1500),
      photo: RO.cleanPhoto(data.photo),
      dueDate: RO.isISODate(data.dueDate) ? data.dueDate : '',
      resolutionNote: String(data.resolutionNote || '').slice(0, 1200),
      resolvedAt: resolvedAt,
      updatedAt: stamp
    };
  }

  function addIssue(project, data) {
    const clean = sanitizeIssueInput(null, data);
    const stamp = nowISO();
    const issue = Object.assign({
      id: RO.uid('iss'),
      fromChecklist: null,
      auto: false,
      createdAt: stamp
    }, clean);
    project.issues.unshift(issue);
    touchProject(project, stamp);
    return issue;
  }

  function updateIssue(project, issueId, data) {
    const issue = project.issues.find(function (item) { return item.id === issueId; });
    if (!issue) throw new Error('This issue no longer exists. Reload the page.');
    const clean = sanitizeIssueInput(issue, data);
    Object.assign(issue, clean);
    touchProject(project);
    return issue;
  }

  function setIssueStatus(project, issueId, status) {
    const issue = project.issues.find(function (item) { return item.id === issueId; });
    if (!issue || !RO.STATUS_MAP[status]) return null;
    const stamp = nowISO();
    issue.status = status;
    if (status === 'resolved') {
      if (!issue.resolvedAt) issue.resolvedAt = stamp;
    } else {
      issue.resolvedAt = null;
    }
    issue.updatedAt = stamp;
    touchProject(project, stamp);
    return issue;
  }

  function deleteIssue(project, issueId) {
    const index = project.issues.findIndex(function (item) { return item.id === issueId; });
    if (index !== -1) {
      project.issues.splice(index, 1);
      touchProject(project);
    }
  }

  /* ---------- Setting operations ---------- */

  function updateSetting(project, settingId, data) {
    const def = RO.SETTING_INDEX[settingId];
    const rec = project.settings[settingId];
    if (!def || !rec) throw new Error('Unknown setting.');
    const value = String(data.value || '').trim().slice(0, 120);
    const changedBy = String(data.changedBy || '').trim().slice(0, 120);
    const changedAt = RO.isISODate(data.changedAt) ? data.changedAt : RO.todayISO();
    const note = String(data.note || '').trim().slice(0, 400);
    if (!value) throw new Error('Enter a value for ' + def.label + '.');
    if (!changedBy) throw new Error('Enter who changed this setting.');
    if (rec.changedAt || rec.value || rec.changedBy) {
      rec.history.push({ from: rec.value, to: value, changedBy: changedBy, changedAt: changedAt, note: note });
      if (rec.history.length > 40) rec.history = rec.history.slice(-40);
    }
    rec.value = value;
    rec.changedBy = changedBy;
    rec.changedAt = changedAt;
    rec.note = note;
    touchProject(project);
    return rec;
  }

  /* ---------- Acceptance targets and measured runs ---------- */

  function setTargets(project, data) {
    const src = isPlainObject(data) ? data : {};
    const next = normalizeTargets({
      cycleTime: src.cycleTime,
      minSuccessRate: src.minSuccessRate,
      maxInterventionsPerHour: src.maxInterventionsPerHour,
      minRuns: src.minRuns
    });
    const rawValues = { cycleTime: src.cycleTime, minSuccessRate: src.minSuccessRate, maxInterventionsPerHour: src.maxInterventionsPerHour, minRuns: src.minRuns };
    Object.keys(rawValues).forEach(function (key) {
      const raw = rawValues[key];
      if (raw === null || raw === undefined || String(raw).trim() === '') return;
      if (next[key] !== null) return;
      if (key === 'cycleTime') throw new Error('Target cycle time must be a number of 0.1 seconds or more.');
      if (key === 'minSuccessRate') throw new Error('Minimum success rate must be a number between 0 and 100.');
      if (key === 'maxInterventionsPerHour') throw new Error('Maximum interventions per hour must be a number of 0 or more.');
      throw new Error('Minimum number of runs must be a whole number of 1 or more.');
    });
    project.targets = next;
    touchProject(project);
    return next;
  }

  function ensureRuns(project) {
    if (!Array.isArray(project.runs)) project.runs = [];
    return project.runs;
  }

  function sanitizeRunInput(data) {
    const d = data || {};
    const mission = String(d.mission || '').trim().slice(0, 160);
    if (!mission) throw new Error('Enter a mission name.');
    const targetSeconds = cleanTargetNumber(d.targetSeconds, { min: 0.1, max: 86400 });
    const actualSeconds = cleanTargetNumber(d.actualSeconds, { min: 0, max: 86400 });
    if (actualSeconds === null) throw new Error('Enter the actual time in seconds, or use the timer.');
    if (actualSeconds <= 0) throw new Error('Actual time must be more than 0 seconds.');
    let interventions = Math.round(Number(d.interventions));
    if (!isFinite(interventions) || interventions < 0) interventions = 0;
    interventions = Math.min(9999, interventions);
    let result = d.result === 'fail' ? 'fail' : (d.result === 'pass' ? 'pass' : '');
    if (!result) result = targetSeconds !== null && actualSeconds > targetSeconds ? 'fail' : 'pass';
    return {
      mission: mission,
      targetSeconds: targetSeconds,
      actualSeconds: actualSeconds,
      result: result,
      interventions: interventions,
      note: String(d.note || '').slice(0, 2000),
      photo: RO.cleanPhoto(d.photo),
      startedAt: isDateish(d.startedAt) ? d.startedAt : nowISO()
    };
  }

  function addRun(project, data) {
    const clean = sanitizeRunInput(data);
    const list = ensureRuns(project);
    if (list.length >= 500) throw new Error('This project already has the maximum number of test runs.');
    const stamp = nowISO();
    const run = Object.assign({ id: RO.uid('run') }, clean, { savedAt: stamp, updatedAt: stamp });
    list.push(run);
    touchProject(project, stamp);
    return run;
  }

  function updateRun(project, runId, data) {
    const list = ensureRuns(project);
    const run = list.find(function (entry) { return entry.id === runId; });
    if (!run) throw new Error('This test run no longer exists. Reload the page.');
    const clean = sanitizeRunInput(data);
    const stamp = nowISO();
    Object.assign(run, clean, { savedAt: stamp, updatedAt: stamp });
    touchProject(project, stamp);
    return run;
  }

  function deleteRun(project, runId) {
    const list = ensureRuns(project);
    const index = list.findIndex(function (entry) { return entry.id === runId; });
    if (index !== -1) {
      list.splice(index, 1);
      touchProject(project);
    }
  }

  /* ---------- Diagnostic snapshots and audit trail ---------- */

  const AUDIT_GENESIS = '0000000000000000000000000000000000000000000000000000000000000000';

  function ensureAudit(project) {
    if (!Array.isArray(project.audit)) project.audit = [];
    return project.audit;
  }

  function ensureSnapshots(project) {
    if (!Array.isArray(project.snapshots)) project.snapshots = [];
    return project.snapshots;
  }

  function auditEntryHash(entry) {
    return RO.sha256(RO.canonicalJSON({
      seq: entry.seq, at: entry.at, actor: entry.actor, action: entry.action, detail: entry.detail, prevHash: entry.prevHash
    }));
  }

  function appendAudit(project, actor, action, detail, stamp) {
    const list = ensureAudit(project);
    const last = list.length ? list[list.length - 1] : null;
    const entry = {
      seq: list.length + 1,
      at: stamp || nowISO(),
      actor: String(actor || '').trim().slice(0, 120) || 'Unknown',
      action: String(action || 'unknown').trim().slice(0, 40) || 'unknown',
      detail: String(detail || '').slice(0, 1200),
      prevHash: last && typeof last.hash === 'string' && last.hash ? last.hash : AUDIT_GENESIS
    };
    entry.hash = auditEntryHash(entry);
    list.push(entry);
    return entry;
  }

  function verifyAudit(project) {
    const list = project && Array.isArray(project.audit) ? project.audit : [];
    let prev = AUDIT_GENESIS;
    for (let i = 0; i < list.length; i += 1) {
      const entry = list[i];
      const at = i + 1;
      if (!entry || entry.seq !== at) {
        return { ok: false, count: list.length, brokenAt: at, message: 'Audit chain broken at entry #' + at + ': the entry number is not ' + at + '.' };
      }
      if (entry.prevHash !== prev) {
        return { ok: false, count: list.length, brokenAt: at, message: 'Audit chain broken at entry #' + at + ': the link to the previous entry does not match.' };
      }
      if (auditEntryHash(entry) !== entry.hash) {
        return { ok: false, count: list.length, brokenAt: at, message: 'Audit chain broken at entry #' + at + ': the entry contents do not match its hash.' };
      }
      prev = entry.hash;
    }
    return {
      ok: true,
      count: list.length,
      brokenAt: null,
      message: list.length ? 'Audit chain is valid. ' + list.length + (list.length === 1 ? ' entry.' : ' entries, each hash linked to the one before.') : 'No audit entries yet.'
    };
  }

  function snapshotRef(snapshot) {
    const raw = String(snapshot && snapshot.id ? snapshot.id : '').replace(/[^a-z0-9]/gi, '').toUpperCase();
    return 'SNAP-' + (raw.slice(-4) || '0000');
  }

  function sanitizeSnapshotInput(data, project) {
    const d = data || {};
    const mission = String(d.mission || '').trim().slice(0, 160);
    if (!mission) throw new Error('Enter a mission name for the snapshot.');
    const mapZone = String(d.mapZone || '').trim().slice(0, 60);
    if (!mapZone) throw new Error('Select or enter the map zone.');
    function num(raw, label, min, max, integer) {
      if (raw === null || raw === undefined || String(raw).trim() === '') throw new Error('Enter ' + label + '.');
      const n = Number(raw);
      const upper = label.charAt(0).toUpperCase() + label.slice(1);
      if (!isFinite(n)) throw new Error(upper + ' must be a number.');
      if (integer && Math.floor(n) !== n) throw new Error(upper + ' must be a whole number.');
      if (n < min || n > max) throw new Error(upper + ' must be between ' + min + ' and ' + max + '.');
      return n;
    }
    const chargerState = String(d.chargerState || 'idle');
    if (['idle', 'docked', 'charging', 'fault', 'unknown'].indexOf(chargerState) === -1) throw new Error('Select a valid charger state.');
    return {
      timestamp: isDateish(d.timestamp) ? d.timestamp : nowISO(),
      project: String(d.project || '').trim().slice(0, 160) || (project ? project.customer + ' / ' + project.site : ''),
      robotModel: String(d.robotModel || '').trim().slice(0, 120) || (project ? project.robotModel : ''),
      serial: String(d.serial || '').trim().slice(0, 120) || (project ? project.serial : ''),
      mission: mission,
      mapZone: mapZone,
      speedSetting: num(d.speedSetting, 'the speed setting in m/s', 0.1, 20),
      obstacleBufferCm: num(d.obstacleBufferCm, 'the obstacle buffer in cm', 0, 500),
      wifiHandoffThresholdDbm: num(d.wifiHandoffThresholdDbm, 'the Wi-Fi handoff threshold in dBm', -120, 0),
      handoffCount10Min: num(d.handoffCount10Min, 'the handoff count in the last 10 minutes', 0, 10000, true),
      batteryPct: num(d.batteryPct, 'the battery level in percent', 0, 100),
      chargerState: chargerState,
      errorCodes: String(d.errorCodes || '').slice(0, 300),
      engineerNote: String(d.engineerNote || '').slice(0, 1500),
      photo: RO.cleanPhoto(d.photo),
      linkedRunId: typeof d.linkedRunId === 'string' && /^[a-z0-9_]{4,40}$/i.test(d.linkedRunId) ? d.linkedRunId : ''
    };
  }

  function addSnapshot(project, data, options) {
    const opts = options || {};
    const clean = sanitizeSnapshotInput(data, project);
    const list = ensureSnapshots(project);
    if (list.length >= 500) throw new Error('This project already has the maximum number of diagnostic snapshots.');
    const stamp = nowISO();
    const snapshot = Object.assign({
      id: RO.uid('snap'),
      createdAt: stamp,
      source: ['manual', 'import', 'simulator', 'demo'].indexOf(opts.source) !== -1 ? opts.source : 'manual'
    }, clean);
    snapshot.proposal = RO.Rules.evaluate(snapshot);
    snapshot.decision = { status: 'pending', by: '', at: '' };
    snapshot.applied = null;
    list.push(snapshot);
    touchProject(project, stamp);
    const p = snapshot.proposal;
    appendAudit(
      project,
      opts.actor || project.engineer || 'Engineer',
      'snapshot',
      'Snapshot ' + snapshotRef(snapshot) + ' recorded (' + snapshot.mission + ', ' + snapshot.mapZone + '). Rule: ' + p.ruleId + '. Proposed fix: ' + p.fixLabel + (p.escalated ? ' (escalated to vendor)' : (p.valueText ? ' to ' + p.valueText : '')) + '.',
      stamp
    );
    touchProject(project, stamp);
    return snapshot;
  }

  function findSnapshot(project, snapshotId) {
    const snapshot = ensureSnapshots(project).find(function (item) { return item.id === snapshotId; });
    if (!snapshot) throw new Error('This snapshot no longer exists. Reload the page.');
    return snapshot;
  }

  function approveSnapshot(project, snapshotId, options) {
    const snapshot = findSnapshot(project, snapshotId);
    if (snapshot.decision && snapshot.decision.status !== 'pending') throw new Error('This snapshot already has a decision.');
    const by = String(options && options.by || '').trim().slice(0, 120);
    if (!by) throw new Error('Enter the approver name before you approve.');
    const stamp = nowISO();
    snapshot.decision = { status: 'approved', by: by, at: stamp };
    const p = snapshot.proposal;
    appendAudit(project, by, 'approval', 'Snapshot ' + snapshotRef(snapshot) + ' approved. Fix: ' + p.fixLabel + (p.escalated ? ' (escalated to vendor, no simulator fix).' : (p.valueText ? ' to ' + p.valueText + '.' : '.')), stamp);
    touchProject(project, stamp);
    return snapshot;
  }

  function rejectSnapshot(project, snapshotId, options) {
    const snapshot = findSnapshot(project, snapshotId);
    if (snapshot.decision && snapshot.decision.status !== 'pending') throw new Error('This snapshot already has a decision.');
    const by = String(options && options.by || '').trim().slice(0, 120);
    if (!by) throw new Error('Enter your name before you reject.');
    const stamp = nowISO();
    snapshot.decision = { status: 'rejected', by: by, at: stamp };
    appendAudit(project, by, 'rejection', 'Snapshot ' + snapshotRef(snapshot) + ' rejected. Fix proposed by rule ' + snapshot.proposal.ruleId + ' was not approved. No change made.', stamp);
    touchProject(project, stamp);
    return snapshot;
  }

  function recordSimulatedApply(project, snapshotId, options) {
    const snapshot = findSnapshot(project, snapshotId);
    if (!snapshot.decision || snapshot.decision.status !== 'approved') throw new Error('Approve the snapshot before a simulated apply.');
    if (snapshot.proposal.escalated) throw new Error('This snapshot was escalated to the vendor. There is no simulator fix to apply.');
    if (snapshot.applied) throw new Error('This fix was already applied in the simulator.');
    const by = String(options && options.by || snapshot.decision.by || 'Engineer').trim().slice(0, 120) || 'Engineer';
    const stamp = nowISO();
    const p = snapshot.proposal;
    snapshot.applied = { at: stamp, by: by, simulated: true, fix: p.fix, value: p.proposedValue === null || p.proposedValue === undefined ? null : p.proposedValue };
    appendAudit(project, by, 'simulated_apply', 'SIMULATED APPLY (simulator only, no robot contacted, no command sent): snapshot ' + snapshotRef(snapshot) + ', ' + p.fixLabel + (p.valueText ? ' set to ' + p.valueText : '') + '.', stamp);
    touchProject(project, stamp);
    return snapshot;
  }

  /* ---------- Sign-off ---------- */

  function signProject(project, draft) {
    const blockers = signoffBlockers(project);
    if (blockers.unanswered > 0) {
      throw new Error('Finish the checklist first. ' + RO.fmtCount(blockers.unanswered, 'check still has', 'checks still have') + ' no result.');
    }
    if (blockers.criticalOpen.length > 0) {
      throw new Error('Resolve every critical issue before sign-off. ' + RO.fmtCount(blockers.criticalOpen.length, 'critical issue is', 'critical issues are') + ' still open.');
    }
    const customerName = String(draft.customerName || '').trim().slice(0, 160);
    const typedName = String(draft.typedName || '').trim().slice(0, 160);
    const date = RO.isISODate(draft.date) ? draft.date : '';
    const signature = RO.cleanSignature(draft.signature);
    const note = String(draft.note || '').slice(0, 1000);
    if (!customerName) throw new Error('Enter the customer name.');
    if (!typedName) throw new Error('Enter the name of the person signing.');
    if (!date) throw new Error('Enter the sign-off date.');
    const acceptedInput = Array.isArray(draft.acceptedIssueIds) ? draft.acceptedIssueIds : [];
    const openAcceptable = blockers.openIssues.filter(function (issue) { return issue.severity !== 'critical'; });
    const accepted = openAcceptable.filter(function (issue) { return acceptedInput.indexOf(issue.id) !== -1; }).map(function (issue) { return issue.id; });
    if (accepted.length !== openAcceptable.length) {
      const missing = openAcceptable.length - accepted.length;
      throw new Error('Accept or resolve every open issue before signing. ' + RO.fmtCount(missing, 'open issue is', 'open issues are') + ' not accepted.');
    }
    if (!signature) throw new Error('Draw your signature in the box.');
    const results = computeResults(project);
    const resultOutcome = results.overall;
    if (resultOutcome === 'pass' && results.successCaution) {
      throw new Error('Not enough runs to confirm PASS. The success rate passes on the point estimate, but its 95% lower confidence bound (' + results.successLower95 + '%) is below the ' + results.targets.minSuccessRate + '% target. Add more runs before signing a PASS result.');
    }
    if (resultOutcome !== 'pass' && draft.acceptResults !== true) {
      const label = resultOutcome === 'fail' ? 'FAIL' : 'NOT READY';
      throw new Error('The measured acceptance result is ' + label + '. Confirm that the customer accepts this result before signing.');
    }
    const stamp = nowISO();
    const previous = project.signoff;
    const candidate = {
      customerName: customerName,
      typedName: typedName,
      signature: signature,
      date: date,
      acceptedIssueIds: accepted,
      note: note,
      resultAtSignoff: resultOutcome,
      signedAt: stamp,
      fingerprint: '',
      recordId: '',
      sha256: ''
    };
    if (resultOutcome !== 'pass') candidate.resultAcknowledged = true;
    project.signoff = candidate;
    candidate.fingerprint = computeFingerprint(project);
    if (!candidate.fingerprint) {
      project.signoff = previous;
      throw new Error('Could not record the sign-off. Try again.');
    }
    candidate.recordId = makeRecordId(stamp);
    touchProject(project, stamp);
    // The history is part of the hashed record, so it must be added before hashing.
    const history = project.signoffHistory;
    if (previous) {
      project.signoffHistory = Array.isArray(history) ? history.slice() : [];
      pushSignoffHistory(project, snapshotSignoff(project, previous, 'replaced', stamp));
    }
    candidate.sha256 = computeRecordHash(project);
    if (!candidate.sha256) {
      project.signoff = previous;
      project.signoffHistory = history;
      throw new Error('Could not record the sign-off. Try again.');
    }
    return candidate;
  }

  function clearSignoff(project) {
    if (project.signoff) pushSignoffHistory(project, snapshotSignoff(project, project.signoff, 'cleared', nowISO()));
    project.signoff = null;
    touchProject(project);
  }

  function signoffHistory(project) {
    return Array.isArray(project.signoffHistory) ? project.signoffHistory : [];
  }

  /* ---------- Backup status and storage use ---------- */

  function projectHasData(project) {
    if (project.signoff) return true;
    if (project.issues.length) return true;
    if (Array.isArray(project.runs) && project.runs.length) return true;
    if (Array.isArray(project.snapshots) && project.snapshots.length) return true;
    if (Array.isArray(project.audit) && project.audit.length) return true;
    if (Array.isArray(project.customChecks) && project.customChecks.length) return true;
    if (project.updatedAt !== project.createdAt) return true;
    return RO.CHECKLIST.some(function (group) {
      return group.items.some(function (item) {
        const rec = project.checklist[item.id];
        return !!(rec && (rec.result || (rec.notes && rec.notes.trim()) || rec.photo));
      });
    });
  }

  function needsBackup(project) {
    if (!project || !projectHasData(project)) return false;
    if (!project.lastBackupAt) return true;
    const last = RO.parseDate(project.lastBackupAt);
    const changed = RO.parseDate(project.updatedAt);
    if (!last) return true;
    if (!changed) return false;
    return changed.getTime() > last.getTime();
  }

  function byteSize(value) {
    const text = String(value || '');
    try {
      return new Blob([text]).size;
    } catch (error) {
      return text.length;
    }
  }

  function storageUsage() {
    const total = byteSize(JSON.stringify(state));
    const limit = 5 * 1024 * 1024;
    const projects = state.projects.map(function (project) {
      return { id: project.id, customer: project.customer, bytes: byteSize(JSON.stringify(project)) };
    }).sort(function (a, b) { return b.bytes - a.bytes; });
    return {
      bytes: total,
      limit: limit,
      percent: Math.min(100, Math.round((total / limit) * 1000) / 10),
      projects: projects
    };
  }

  /* ---------- Demo project ---------- */

  function toLocalISO(daysAgo, hour, minute) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, minute || 0, 0, 0);
    return d.toISOString();
  }

  function makeDemoSignature() {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 640, 220);
    ctx.strokeStyle = '#17211f';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(70, 145);
    ctx.bezierCurveTo(58, 112, 80, 64, 106, 68);
    ctx.bezierCurveTo(152, 74, 124, 156, 78, 160);
    ctx.bezierCurveTo(52, 162, 62, 132, 92, 128);
    ctx.bezierCurveTo(130, 123, 154, 144, 174, 118);
    ctx.bezierCurveTo(190, 96, 170, 86, 162, 104);
    ctx.bezierCurveTo(154, 126, 190, 132, 214, 110);
    ctx.bezierCurveTo(236, 90, 228, 78, 218, 92);
    ctx.bezierCurveTo(206, 110, 234, 128, 262, 112);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(272, 114);
    ctx.bezierCurveTo(286, 80, 300, 58, 298, 108);
    ctx.bezierCurveTo(296, 140, 320, 84, 340, 90);
    ctx.bezierCurveTo(352, 94, 348, 126, 372, 116);
    ctx.bezierCurveTo(398, 106, 410, 76, 404, 66);
    ctx.bezierCurveTo(396, 60, 392, 92, 410, 112);
    ctx.bezierCurveTo(428, 130, 456, 104, 476, 92);
    ctx.bezierCurveTo(494, 80, 488, 116, 512, 112);
    ctx.bezierCurveTo(540, 106, 558, 92, 586, 100);
    ctx.stroke();
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(84, 180);
    ctx.bezierCurveTo(190, 164, 300, 188, 420, 170);
    ctx.bezierCurveTo(470, 163, 520, 168, 570, 156);
    ctx.stroke();
    return canvas.toDataURL('image/png');
  }

  function buildDemoProject() {
    const start = RO.daysAgoISO(2);
    const yesterday = RO.daysAgoISO(1);
    const today = RO.todayISO();
    const project = freshProject({
      customer: 'Northwind Furniture',
      site: 'Despatch Hall B, Leeds',
      robotModel: 'Fetch Freight 500',
      serial: 'FF5-02417',
      date: start,
      engineer: 'Maya Okafor'
    });
    project.createdAt = toLocalISO(2, 8, 30);
    touchProject(project);

    const images = window.ROBOPS_DEMO_IMAGES || {};
    function demoPhoto(key) {
      return images[key] ? RO.cleanPhoto({ data: images[key].data, w: images[key].w, h: images[key].h }) : null;
    }
    const dockPhoto = demoPhoto('dock');
    const crossingPhoto = demoPhoto('crossing');

    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        project.checklist[item.id] = { result: 'pass', notes: '', photo: null, updatedAt: nowISO() };
      });
    });

    function detail(itemId, result, notes, photo) {
      project.checklist[itemId] = { result: result, notes: notes || '', photo: photo || null, updatedAt: nowISO() };
    }
    detail('s1_width', 'pass', 'Measured 2.4 m clear at the tightest point. Required minimum is 2.0 m.');
    detail('s1_crossings', 'pass', 'Crossing B re-marked by the site team on day 1. Tape sealed at the corner.', crossingPhoto);
    detail('s2_survey', 'pass', 'Survey file WIFI-DHB-04. Signal above -67 dBm on the full route. Dock access point added on day 1.');
    detail('s3_map', 'pass', 'Map DHB-v4.2 loaded. Alignment checked against four fixed columns.');
    detail('s4_estop', 'pass', 'Front and rear E-stops stopped the robot in 0.42 m from 1.0 m/s. Limit is 0.60 m.');
    detail('s5_contacts', 'fail', 'Contacts touch, but the dock shroud sits 12 mm low. Robot needs two correction passes on final approach.', dockPhoto);
    detail('s6_queue', 'na', 'Single robot deployment. Re-check when the second unit arrives.');
    detail('s7_trained', 'pass', 'Six operators trained over two shifts. Attendance sheet handed to the shift supervisor.');

    const stampOpen = toLocalISO(1, 15, 10);
    const stampResolved = toLocalISO(1, 17, 5);
    const stampEarlier = toLocalISO(2, 11, 20);
    const issueDock = {
      id: RO.uid('iss'),
      title: 'Charging dock contacts misaligned by 12 mm',
      severity: 'major',
      owner: 'L. Chen (Robotics)',
      status: 'open',
      description: 'Contacts touch, but the dock shroud sits 12 mm low. Robot needs two correction passes on final approach. Dock shroud refit booked for 22 Dec. Manual dock briefing given to shift leads.',
      photo: dockPhoto,
      fromChecklist: 's5_contacts',
      auto: true,
      createdAt: stampOpen,
      updatedAt: stampOpen,
      dueDate: RO.daysAgoISO(-4),
      resolvedAt: null,
      resolutionNote: ''
    };
    const issueTape = {
      id: RO.uid('iss'),
      title: 'Crossing B floor tape lifting at corner',
      severity: 'minor',
      owner: 'Site FM team',
      status: 'resolved',
      description: 'Yellow tape lifted at the corner of Crossing B during the first route run.',
      photo: null,
      fromChecklist: null,
      auto: false,
      createdAt: stampEarlier,
      updatedAt: stampResolved,
      dueDate: RO.daysAgoISO(1),
      resolvedAt: stampResolved,
      resolutionNote: 'Re-marked and sealed by the site team on day 1. Re-checked during the final test run.'
    };
    const issueWifi = {
      id: RO.uid('iss'),
      title: 'AP-3 link drops for 4 s near the dock',
      severity: 'minor',
      owner: 'Sam Patel (Site IT)',
      status: 'open',
      description: 'Robot loses AP-3 for about 4 s while docked. Missions are not affected, but live status freezes in the fleet view.',
      photo: null,
      fromChecklist: null,
      auto: false,
      createdAt: stampOpen,
      updatedAt: stampOpen,
      dueDate: RO.daysAgoISO(-1),
      resolvedAt: null,
      resolutionNote: ''
    };
    project.issues = [issueDock, issueWifi, issueTape];

    function setInitial(id, value, changedBy, changedAt, note) {
      project.settings[id] = { value: value, changedBy: changedBy, changedAt: changedAt, note: note || '', history: [] };
    }
    setInitial('max_speed', '1.2', 'Maya Okafor', yesterday, 'Raised after clear-aisle trial. Approved by site safety lead.');
    project.settings.max_speed.history = [{
      from: '1.0', to: '1.2', changedBy: 'Maya Okafor', changedAt: yesterday,
      note: 'Raised after clear-aisle trial. Approved by site safety lead.'
    }];
    setInitial('safety_front', '2.0', 'Maya Okafor', start, 'Risk assessment rev. 3. Stop field measured with test target.');
    setInitial('safety_side', '0.6', 'Maya Okafor', start, '');
    setInitial('safety_rear', '1.2', 'Maya Okafor', start, '');
    setInitial('map_version', 'DHB-v4.2', 'Maya Okafor', start, 'Includes Crossing B update and new dock approach.');
    setInitial('firmware_version', '4.8.1-lts', 'Maya Okafor', start, '');
    setInitial('wifi_ssid', 'NW-DESPATCH-ROBOT', 'Sam Patel (Site IT)', start, '5 GHz network for robots only.');
    setInitial('wifi_channel', '44 (5 GHz)', 'Sam Patel (Site IT)', start, '');

    // 3 of 3 passing runs have a 95% Wilson lower bound of 43.8%, so the demo
    // success target is 40% and the demo stays signable under the small-sample gate.
    project.targets = { cycleTime: 60, minSuccessRate: 40, maxInterventionsPerHour: 8, minRuns: 3 };
    const runStart = toLocalISO(1, 13, 0);
    project.runs = [
      {
        id: RO.uid('run'), mission: 'Aisle A pickup to Despatch 1', targetSeconds: 60, actualSeconds: 52.4,
        result: 'pass', interventions: 0, note: 'Clear aisle. Docked on first approach.', photo: null,
        startedAt: runStart, savedAt: runStart, updatedAt: runStart
      },
      {
        id: RO.uid('run'), mission: 'Aisle A pickup to Despatch 1', targetSeconds: 60, actualSeconds: 58.1,
        result: 'pass', interventions: 0, note: 'Two short stops at Crossing B for pedestrians.', photo: null,
        startedAt: runStart, savedAt: runStart, updatedAt: runStart
      },
      {
        id: RO.uid('run'), mission: 'Returns bay to charger', targetSeconds: 60, actualSeconds: 55,
        result: 'pass', interventions: 0, note: 'Return route and dock. No manual correction.', photo: null,
        startedAt: runStart, savedAt: runStart, updatedAt: runStart
      }
    ];

    const signoff = {
      customerName: 'Northwind Furniture',
      typedName: 'Daniel Whitmore',
      signature: makeDemoSignature(),
      date: today,
      acceptedIssueIds: [issueDock.id, issueWifi.id],
      note: 'Accepted with the open items listed. Manual docking procedure stays in place until the dock shroud is refitted on 22 Dec.',
      resultAtSignoff: 'pass',
      signedAt: nowISO(),
      fingerprint: '',
      recordId: '',
      sha256: ''
    };
    project.signoff = signoff;
    signoff.fingerprint = computeFingerprint(project);
    signoff.recordId = makeRecordId(signoff.signedAt);
    project.updatedAt = signoff.signedAt;
    project.savedAt = signoff.signedAt;
    signoff.sha256 = computeRecordHash(project);
    return project;
  }

  function loadDemo() {
    const project = buildDemoProject();
    state.projects.unshift(project);
    return project;
  }

  RO.Store = {
    get state() { return state; },
    get meta() { return meta; },
    init: load,
    save: save,
    getProject: getProject,
    createProject: createProject,
    updateProjectFields: updateProjectFields,
    deleteProject: deleteProject,
    duplicateProject: duplicateProject,
    exportPayload: exportPayload,
    exportAllPayload: exportAllPayload,
    markBackedUp: markBackedUp,
    normalizeImport: normalizeImport,
    normalizeBackup: normalizeBackup,
    importTemplates: importTemplates,
    putImportedProject: putImportedProject,
    checkRef: checkRef,
    setCheckResult: setCheckResult,
    setCheckNotes: setCheckNotes,
    setCheckPhoto: setCheckPhoto,
    addCustomCheck: addCustomCheck,
    updateCustomCheck: updateCustomCheck,
    setCustomCheckResult: setCustomCheckResult,
    setCustomCheckNotes: setCustomCheckNotes,
    setCustomCheckPhoto: setCustomCheckPhoto,
    deleteCustomCheck: deleteCustomCheck,
    getTemplates: getTemplates,
    saveTemplate: saveTemplate,
    deleteTemplate: deleteTemplate,
    applyTemplate: applyTemplate,
    bulkSetRemaining: bulkSetRemaining,
    undoBulkSetRemaining: undoBulkSetRemaining,
    addIssue: addIssue,
    updateIssue: updateIssue,
    setIssueStatus: setIssueStatus,
    deleteIssue: deleteIssue,
    updateSetting: updateSetting,
    setTargets: setTargets,
    addRun: addRun,
    updateRun: updateRun,
    deleteRun: deleteRun,
    computeResults: computeResults,
    computeRecordHash: computeRecordHash,
    verifyProjectHash: verifyProjectHash,
    verificationCode: verificationCode,
    signedDigest: signedDigest,
    verifyDigest: verifyDigest,
    auditEntryHash: auditEntryHash,
    appendAudit: appendAudit,
    verifyAudit: verifyAudit,
    snapshotRef: snapshotRef,
    addSnapshot: addSnapshot,
    approveSnapshot: approveSnapshot,
    rejectSnapshot: rejectSnapshot,
    recordSimulatedApply: recordSimulatedApply,
    touchProject: touchProject,
    signProject: signProject,
    clearSignoff: clearSignoff,
    signoffHistory: signoffHistory,
    needsBackup: needsBackup,
    storageUsage: storageUsage,
    loadDemo: loadDemo,
    computeFingerprint: computeFingerprint,
    isSignoffCurrent: isSignoffCurrent,
    isOpenIssue: isOpenIssue,
    isIssueOverdue: isIssueOverdue,
    getStats: getStats,
    signoffBlockers: signoffBlockers
  };
})();
