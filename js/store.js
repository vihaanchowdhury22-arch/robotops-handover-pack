/* RobotIQ Handover Pack - project data, sign-off rules and local storage. */
(function () {
  'use strict';

  const RO = window.RobotIQ;
  const KEY = RO.STORAGE_KEY;

  let state = { schema: 1, projects: [], templates: [] };
  let meta = { storageAvailable: true, lastError: null, warning: '', lastSavedAt: null };

  function nowISO() { return new Date().toISOString(); }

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
    return {
      customerName: customerName,
      typedName: typedName,
      date: RO.isISODate(raw.date) ? raw.date : '',
      signedAt: isDateish(raw.signedAt) ? raw.signedAt : '',
      endedAt: isDateish(raw.endedAt) ? raw.endedAt : '',
      reason: raw.reason === 'cleared' ? 'cleared' : 'replaced',
      note: RO.asString(raw.note, 1000),
      signature: signature && signature.length <= 160000 ? signature : '',
      accepted: accepted
    };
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
    return {
      customerName: signoff.customerName,
      typedName: signoff.typedName,
      date: signoff.date,
      signedAt: signoff.signedAt,
      endedAt: endedAt,
      reason: reason,
      note: signoff.note || '',
      signature: typeof signoff.signature === 'string' && signoff.signature.length <= 160000 ? signoff.signature : '',
      accepted: accepted
    };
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
      fingerprint: ''
    };
    project.signoff = signoff;
    if (typeof raw.fingerprint === 'string' && /^[0-9a-f]{8,32}$/.test(raw.fingerprint)) {
      signoff.fingerprint = raw.fingerprint;
    } else {
      signoff.fingerprint = computeFingerprint(project);
    }
    return signoff;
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
      signoff: null,
      signoffHistory: buildSignoffHistory(raw.signoffHistory)
    };
    const seen = new Set();
    const customSeen = new Set();
    if (Array.isArray(raw.customChecks)) {
      raw.customChecks.slice(0, 200).forEach(function (item) {
        const clean = normalizeCustomCheck(item, customSeen);
        if (clean) project.customChecks.push(clean);
      });
    }
    if (Array.isArray(raw.issues)) {
      raw.issues.slice(0, 200).forEach(function (issue) {
        const clean = normalizeIssue(issue, seen, customSeen);
        if (clean) project.issues.push(clean);
      });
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
    if (project.signoff) {
      data.signoff = [
        project.signoff.customerName, project.signoff.typedName, project.signoff.date,
        project.signoff.note || '', (project.signoff.acceptedIssueIds || []).slice().sort()
      ];
    }
    return RO.hashString(JSON.stringify(data));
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
    return { key: 'ready', label: 'Ready for sign-off', short: 'Ready', tone: 'ready' };
  }

  function signoffBlockers(project) {
    const stats = getStats(project);
    const openIssues = project.issues.filter(isOpenIssue);
    return {
      unanswered: stats.unanswered,
      criticalOpen: openIssues.filter(function (issue) { return issue.severity === 'critical'; }),
      openIssues: openIssues,
      settingsMissing: RO.SETTINGS.length - stats.settingsRecorded,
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
    project.updatedAt = nowISO();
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
    copy.updatedAt = nowISO();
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
      throw new Error('This file is not a RobotIQ project backup.');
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
    if (standard) return { code: standard.item.code, title: standard.item.title, rec: project.checklist[id], custom: false };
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
    project.updatedAt = stamp;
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
    project.updatedAt = nowISO();
  }

  function setCheckPhoto(project, itemId, photo) {
    const rec = project.checklist[itemId];
    if (!rec) return;
    rec.photo = RO.cleanPhoto(photo);
    rec.updatedAt = nowISO();
    project.updatedAt = nowISO();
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
    project.updatedAt = nowISO();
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
    project.updatedAt = nowISO();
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
    project.updatedAt = nowISO();
  }

  function setCustomCheckPhoto(project, id, photo) {
    const list = ensureCustomChecks(project);
    const item = list.find(function (entry) { return entry.id === id; });
    if (!item) return;
    item.photo = RO.cleanPhoto(photo);
    item.updatedAt = nowISO();
    project.updatedAt = nowISO();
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
      project.updatedAt = nowISO();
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
    if (added) project.updatedAt = nowISO();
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
    if (changes.length) project.updatedAt = nowISO();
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
    if (restored) project.updatedAt = nowISO();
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
    project.updatedAt = stamp;
    return issue;
  }

  function updateIssue(project, issueId, data) {
    const issue = project.issues.find(function (item) { return item.id === issueId; });
    if (!issue) throw new Error('This issue no longer exists. Reload the page.');
    const clean = sanitizeIssueInput(issue, data);
    Object.assign(issue, clean);
    project.updatedAt = nowISO();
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
    project.updatedAt = stamp;
    return issue;
  }

  function deleteIssue(project, issueId) {
    const index = project.issues.findIndex(function (item) { return item.id === issueId; });
    if (index !== -1) {
      project.issues.splice(index, 1);
      project.updatedAt = nowISO();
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
    project.updatedAt = nowISO();
    return rec;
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
    const stamp = nowISO();
    const previous = project.signoff;
    const candidate = {
      customerName: customerName,
      typedName: typedName,
      signature: signature,
      date: date,
      acceptedIssueIds: accepted,
      note: note,
      signedAt: stamp,
      fingerprint: ''
    };
    project.signoff = candidate;
    candidate.fingerprint = computeFingerprint(project);
    if (!candidate.fingerprint) {
      project.signoff = previous;
      throw new Error('Could not record the sign-off. Try again.');
    }
    if (previous) pushSignoffHistory(project, snapshotSignoff(project, previous, 'replaced', stamp));
    project.updatedAt = stamp;
    return candidate;
  }

  function clearSignoff(project) {
    if (project.signoff) pushSignoffHistory(project, snapshotSignoff(project, project.signoff, 'cleared', nowISO()));
    project.signoff = null;
    project.updatedAt = nowISO();
  }

  function signoffHistory(project) {
    return Array.isArray(project.signoffHistory) ? project.signoffHistory : [];
  }

  /* ---------- Backup status and storage use ---------- */

  function projectHasData(project) {
    if (project.signoff) return true;
    if (project.issues.length) return true;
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
    project.updatedAt = nowISO();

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

    const signoff = {
      customerName: 'Northwind Furniture',
      typedName: 'Daniel Whitmore',
      signature: makeDemoSignature(),
      date: today,
      acceptedIssueIds: [issueDock.id, issueWifi.id],
      note: 'Accepted with the open items listed. Manual docking procedure stays in place until the dock shroud is refitted on 22 Dec.',
      signedAt: nowISO(),
      fingerprint: ''
    };
    project.signoff = signoff;
    signoff.fingerprint = computeFingerprint(project);
    project.updatedAt = signoff.signedAt;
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
