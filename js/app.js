/* Caranthir Handover Report - browser UI. */
(function () {
  'use strict';

  const RO = window.Caranthir;
  const S = RO.Store;
  const esc = RO.esc;
  const icon = RO.icon;
  const I18n = window.CaranthirI18n;
  function T(key) { return I18n.t(key); }
  function Tf(key, vars) {
    let text = T(key);
    if (vars) Object.keys(vars).forEach(function (name) { text = text.split('{' + name + '}').join(String(vars[name])); });
    return text;
  }
  function Tp(key, n, vars) {
    return Tf(key + (Number(n) === 1 ? '.one' : '.other'), Object.assign({}, vars || {}, { n: n }));
  }
  function statusLabel(label) {
    const map = {
      'Signed - ready to export': 'status.signed',
      'Signed - targets not met': 'status.signedFail',
      'Signed - results not ready': 'status.signedIncomplete',
      'Signature out of date': 'status.stale',
      'In commissioning': 'status.commissioning',
      'Critical issue open': 'status.blocked',
      'Measured targets not met': 'status.resultsFail',
      'Measured results not ready': 'status.resultsIncomplete',
      'Not enough runs to confirm PASS': 'status.resultsCaution',
      'Ready for sign-off': 'status.ready'
    };
    return map[label] ? T(map[label]) : label;
  }
  function statusShort(label) {
    const map = {
      'Signed': 'dshort.signed',
      'Signed - FAIL': 'dshort.signedFail',
      'Signed - NOT READY': 'dshort.signedIncomplete',
      'Re-sign': 'dshort.stale',
      'In progress': 'dshort.commissioning',
      'Blocked': 'dshort.blocked',
      'Not met': 'dshort.resultsFail',
      'Not ready': 'dshort.resultsIncomplete',
      'Need runs': 'dshort.resultsCaution',
      'Ready': 'dshort.ready'
    };
    return map[label] ? T(map[label]) : label;
  }

  // Caranthir keystone mark in ink, for paper backgrounds.
  function sealMark(size) {
    const s = size || 32;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g transform="translate(6 8.47) scale(0.3291)" fill="#17222b"><path d="M54 0h50L88 143H70Z"/><path d="M0 32h45v88L0 87Z"/><path d="M113 32h45v55l-45 33Z"/></g></svg>';
  }

  const appEl = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');
  const saveStateEl = document.getElementById('save-state');
  const saveTextEl = document.getElementById('save-text');
  const storageBannerEl = document.getElementById('storage-banner');
  const updateBannerEl = document.getElementById('update-banner');
  const netStateEl = document.getElementById('net-state');
  const photoInput = document.getElementById('photo-input');
  const importInput = document.getElementById('import-input');
  const verifyInput = document.getElementById('verify-input');
  const digestInput = document.getElementById('digest-input');
  const snapshotInput = document.getElementById('snapshot-input');

  const TABS = [
    { id: 'checklist', label: 'Checklist', icon: 'clipboard' },
    { id: 'runs', label: 'Run tests', icon: 'play' },
    { id: 'results', label: 'Results', icon: 'check-circle' },
    { id: 'diagnostics', label: 'Diagnostics', icon: 'pulse' },
    { id: 'simulator', label: 'Simulator', icon: 'robot' },
    { id: 'issues', label: 'Issues', icon: 'alert' },
    { id: 'settings', label: 'Settings', icon: 'sliders' },
    { id: 'activity', label: 'Activity', icon: 'clock' },
    { id: 'signoff', label: 'Sign-off', icon: 'pen' },
    { id: 'export', label: 'Export', icon: 'download' }
  ];

  const ui = {
    route: { view: 'projects', projectId: null, tab: null },
    issueFilter: 'all',
    issueQuery: '',
    issueSeverity: 'all',
    focusIssueSearch: false,
    checkFilter: 'all',
    checkQuery: '',
    projectQuery: '',
    projectSort: 'recent',
    focusSearch: false,
    focusProjectSearch: false,
    photoTarget: null,
    signoffDraft: null,
    runDraft: null,
    snapDraft: null,
    sim: null,
    activeModal: null,
    lastFocus: null,
    pdfBusy: false
  };

  let saveTimer = null;
  let runTimerHandle = null;
  let simTimerHandle = null;
  let revealObserver = null;

  /* ================= Saving ================= */

  function updateSaveIndicator(state, detail) {
    saveStateEl.dataset.state = state;
    if (state === 'saved') {
      saveTextEl.textContent = detail || T('top.onDevice');
    } else if (state === 'saving') {
      saveTextEl.textContent = 'Saving...';
    } else if (state === 'error') {
      saveTextEl.textContent = S.meta.lastError === 'quota' ? 'Storage full' : 'Not saved';
    } else {
      saveTextEl.textContent = T('top.onDevice');
    }
  }

  function updateStorageBanner() {
    if (S.meta.lastError === 'quota') {
      storageBannerEl.hidden = false;
      storageBannerEl.innerHTML = '<div class="storage-banner-inner">' + icon('alert', 18) + '<span><strong>Browser storage is full.</strong> Recent changes could not be saved. Remove a photo or download a JSON backup before closing this page.</span></div>';
    } else if (S.meta.lastError === 'unavailable') {
      storageBannerEl.hidden = false;
      storageBannerEl.innerHTML = '<div class="storage-banner-inner">' + icon('alert', 18) + '<span><strong>Local storage is blocked in this browser.</strong> Changes stay in memory only and are lost on reload. Export a JSON backup before closing.</span></div>';
    } else {
      storageBannerEl.hidden = true;
      storageBannerEl.innerHTML = '';
    }
  }

  function updateNetState() {
    if (!netStateEl) return;
    if (navigator.onLine === false) {
      netStateEl.hidden = false;
      netStateEl.textContent = 'Offline';
    } else {
      netStateEl.hidden = true;
    }
  }

  function showUpdateBanner() {
    if (!updateBannerEl) return;
    updateBannerEl.hidden = false;
    updateBannerEl.innerHTML = '<div class="update-banner-inner">' + icon('refresh', 18) + '<span><strong>' + esc(T('top.updateTitle')) + '</strong> ' + esc(T('top.updateRest')) + '</span><button type="button" class="btn btn-outline btn-sm" data-action="reload-app">' + esc(T('top.reload')) + '</button></div>';
  }

  function commit() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const ok = S.save();
    if (ok) {
      updateSaveIndicator('saved', Tf('top.saved', { time: RO.fmtTime(S.meta.lastSavedAt) }));
    } else {
      updateSaveIndicator('error');
    }
    updateStorageBanner();
    return ok;
  }

  function scheduleSave() {
    updateSaveIndicator('saving');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      commit();
    }, 260);
  }

  function flushSave() {
    if (saveTimer) commit();
  }

  /* ================= Toasts and modals ================= */

  function toast(message, tone, duration, action) {
    const el = document.createElement('div');
    el.className = 'toast' + (tone ? ' toast-' + tone : '');
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    el.appendChild(text);
    if (action && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label || 'Undo';
      btn.addEventListener('click', function () {
        action.onClick();
        el.classList.remove('is-visible');
        setTimeout(function () { el.remove(); }, 260);
      });
      el.appendChild(btn);
    }
    while (toastRoot.children.length >= 3) toastRoot.firstChild.remove();
    toastRoot.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    const timer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () { el.remove(); }, 260);
    }, duration || 3600);
    el._timer = timer;
  }

  function openModal(innerHtml, options) {
    const opts = options || {};
    if (ui.activeModal && ui.activeModal.onClose) {
      const oldClose = ui.activeModal.onClose;
      ui.activeModal = null;
      oldClose(false);
    }
    ui.lastFocus = document.activeElement;
    modalRoot.innerHTML = '<div class="modal-backdrop" data-modal-backdrop><div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">' + innerHtml + '</div></div>';
    document.body.classList.add('modal-open');
    ui.activeModal = { onClose: opts.onClose || null };
    requestAnimationFrame(function () {
      const modal = modalRoot.querySelector('.modal');
      if (!modal) return;
      const focusEl = modal.querySelector('[data-autofocus]') || modal.querySelector('.modal-body input:not([type="hidden"]):not([disabled]), .modal-body select, .modal-body textarea, .modal-actions button, button');
      (focusEl || modal).focus();
    });
  }

  function closeModal(result) {
    if (!modalRoot.firstChild) return;
    modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
    const active = ui.activeModal;
    ui.activeModal = null;
    if (active && active.onClose) active.onClose(result === undefined ? false : result);
    if (ui.lastFocus && document.contains(ui.lastFocus)) {
      try { ui.lastFocus.focus({ preventScroll: true }); } catch (error) { /* focus is optional */ }
    }
    ui.lastFocus = null;
  }

  function confirmDialog(options) {
    return new Promise(function (resolve) {
      let settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        if (ui.activeModal) ui.activeModal.onClose = null;
        closeModal();
        resolve(value);
      }
      openModal(
        '<div class="modal-head">' +
          '<div><p class="eyebrow">' + esc(options.kicker || 'PLEASE CONFIRM') + '</p><h2 id="modal-title">' + esc(options.title) + '</h2></div>' +
          '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
        '</div>' +
        '<div class="modal-body"><p class="confirm-text">' + esc(options.message) + '</p></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">' + esc(options.cancelLabel || 'Cancel') + '</button>' +
          (options.altLabel ? '<button type="button" class="btn btn-outline" data-confirm-alt>' + esc(options.altLabel) + '</button>' : '') +
          '<button type="button" class="btn ' + (options.danger === false ? 'btn-primary' : 'btn-danger') + '" data-confirm-ok>' + esc(options.confirmLabel || 'Confirm') + '</button>' +
        '</div>',
        { onClose: function () { if (!settled) { settled = true; resolve(false); } } }
      );
      modalRoot.querySelector('[data-confirm-ok]').addEventListener('click', function () { finish(true); });
      const altButton = modalRoot.querySelector('[data-confirm-alt]');
      if (altButton) altButton.addEventListener('click', function () { finish('alt'); });
    });
  }

  function messageDialog(title, message) {
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">CARANTHIR HANDOVER REPORT</p><h2 id="modal-title">' + esc(title) + '</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<div class="modal-body"><p class="confirm-text">' + esc(message) + '</p></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal" data-autofocus>OK</button></div>'
    );
  }

  function setFormError(el, message, focusEl) {
    if (!el) { toast(message, 'error', 5000); return; }
    el.textContent = message;
    el.hidden = false;
    el.scrollIntoView({ block: 'nearest' });
    if (focusEl && typeof focusEl.focus === 'function') {
      focusEl.setAttribute('aria-invalid', 'true');
      focusEl.focus();
    }
  }

  function clearFormError(el) {
    if (!el) return;
    el.hidden = true;
    el.textContent = '';
  }

  /* ================= Routing ================= */

  function parseRoute() {
    const hash = location.hash || '#/projects';
    if (hash === '#/projects' || hash === '#/' || hash === '#') return { view: 'projects', projectId: null, tab: null };
    const match = hash.match(/^#\/p\/([a-z0-9_-]+)(?:\/(checklist|runs|results|diagnostics|simulator|issues|settings|activity|signoff|export))?\/?$/i);
    if (match) {
      const project = S.getProject(match[1]);
      if (project) {
        const tab = (match[2] || 'checklist').toLowerCase();
        if (TABS.some(function (item) { return item.id === tab; })) return { view: 'workspace', projectId: project.id, tab: tab };
      }
    }
    return null;
  }

  function getCurrentProject() {
    return ui.route.projectId ? S.getProject(ui.route.projectId) : null;
  }

  function paint(route, scrollY) {
    const previous = ui.route;
    const stayingOnRuns = route.view === 'workspace' && route.tab === 'runs' && previous.view === 'workspace' && previous.projectId === route.projectId && previous.tab === 'runs';
    if (!stayingOnRuns) {
      stopRunTimer();
      ui.runDraft = null;
    }
    if (ui.signoffDraft && document.getElementById('signoff-form')) captureSignoffDraft();
    if (!(route.view === 'workspace' && previous.view === 'workspace' && previous.projectId === route.projectId)) {
      ui.signoffDraft = null;
    }
    if (!(route.view === 'workspace' && route.tab === 'checklist' && previous.view === 'workspace' && previous.projectId === route.projectId && previous.tab === 'checklist')) {
      ui.checkFilter = 'all';
      ui.checkQuery = '';
    }
    if (!(route.view === 'workspace' && route.tab === 'issues' && previous.view === 'workspace' && previous.projectId === route.projectId && previous.tab === 'issues')) {
      ui.issueFilter = 'all';
      ui.issueQuery = '';
      ui.issueSeverity = 'all';
    }
    const stayingOnSim = route.view === 'workspace' && route.tab === 'simulator' && previous.view === 'workspace' && previous.projectId === route.projectId && previous.tab === 'simulator';
    if (!stayingOnSim) {
      stopSimLoop();
      if (ui.sim) {
        if (route.projectId !== ui.sim.projectId) {
          ui.sim = null;
        } else {
          ui.sim.token += 1;
          ui.sim.demoRunning = false;
        }
      }
    }
    if (!(route.view === 'workspace' && route.tab === 'diagnostics' && previous.view === 'workspace' && previous.projectId === route.projectId && previous.tab === 'diagnostics')) {
      ui.snapDraft = null;
    }
    ui.route = route;
    document.body.classList.toggle('home-mode', route.view === 'projects');
    if (route.view === 'projects') {
      document.title = 'Caranthir | Robotics Commissioning & Acceptance Testing Software';
      appEl.innerHTML = renderProjectsView();
      initReveal();
    } else {
      closeMarketingMenu();
      if (revealObserver) { revealObserver.disconnect(); revealObserver = null; }
      const project = S.getProject(route.projectId);
      if (!project) {
        location.replace('#/projects');
        return;
      }
      document.title = project.customer + ' | Caranthir Handover Report';
      appEl.innerHTML = renderWorkspace(project, route.tab);
    }
    afterRender();
    if (window.CaranthirGrowth && typeof window.CaranthirGrowth.routeChanged === 'function') {
      try { window.CaranthirGrowth.routeChanged(route); } catch (error) { /* analytics must never break rendering */ }
    }
    window.scrollTo(0, scrollY || 0);
  }

  function handleRouteChange() {
    if (ui.activeModal) closeModal(false);
    let route = parseRoute();
    if (!route) {
      history.replaceState(null, '', '#/projects');
      route = { view: 'projects', projectId: null, tab: null };
    }
    paint(route, 0);
  }

  function rerender(scrollY) {
    const y = scrollY === undefined ? window.scrollY : scrollY;
    paint(ui.route, y);
  }

  function afterRender() {
    appEl.querySelectorAll('textarea[data-notes-for], textarea[data-custom-notes-for]').forEach(autoGrow);

    const nav = appEl.querySelector('.tabs-inner');
    const activeTab = appEl.querySelector('.tabs .tab.is-active');
    if (nav && activeTab && nav.scrollWidth > nav.clientWidth) {
      const navRect = nav.getBoundingClientRect();
      const tabRect = activeTab.getBoundingClientRect();
      nav.scrollLeft += (tabRect.left - navRect.left) - (nav.clientWidth - tabRect.width) / 2;
    }

    if (document.getElementById('signoff-form')) initSignaturePad();

    if (document.getElementById('sim-canvas')) {
      updateSimDom();
      drawSimCanvas();
      startSimLoop();
    }

    if (document.getElementById('run-timer-value') && ui.runDraft) {
      if (ui.runDraft.running && !runTimerHandle) {
        runTimerHandle = setInterval(function () {
          const el = document.getElementById('run-timer-value');
          if (el && ui.runDraft) el.textContent = fmtStopwatch(currentRunElapsedMs());
        }, 100);
      }
      syncRunFormDom();
    }

    if (ui.focusSearch) {
      ui.focusSearch = false;
      const searchInput = document.getElementById('check-search');
      if (searchInput) {
        searchInput.focus({ preventScroll: true });
        const len = searchInput.value.length;
        try { searchInput.setSelectionRange(len, len); } catch (error) { /* not fatal */ }
      }
    }
    if (ui.focusIssueSearch) {
      ui.focusIssueSearch = false;
      const searchInput = document.getElementById('issue-search');
      if (searchInput) {
        searchInput.focus({ preventScroll: true });
        const len = searchInput.value.length;
        try { searchInput.setSelectionRange(len, len); } catch (error) { /* not fatal */ }
      }
    }
    if (ui.focusProjectSearch) {
      ui.focusProjectSearch = false;
      const searchInput = document.getElementById('project-search');
      if (searchInput) {
        searchInput.focus({ preventScroll: true });
        const len = searchInput.value.length;
        try { searchInput.setSelectionRange(len, len); } catch (error) { /* not fatal */ }
      }
    }
  }

  /* ================= Rendering: projects ================= */

  function projectUpdatedMs(project) {
    const date = RO.parseDate(project.updatedAt || project.createdAt);
    return date ? date.getTime() : 0;
  }

  function measuredOutcome(project, stats) {
    if (stats.signed && project.signoff && project.signoff.resultAtSignoff) {
      const signedResult = String(project.signoff.resultAtSignoff);
      if (signedResult === 'pass') return { text: T('dash.res.pass'), tone: 'ok' };
      if (signedResult === 'fail') return { text: T('dash.res.fail'), tone: 'bad' };
      if (signedResult === 'incomplete') return { text: T('dash.res.notReady'), tone: 'warn' };
      return { text: signedResult.toUpperCase(), tone: '' };
    }
    let results = null;
    try { results = S.computeResults(project); } catch (error) { results = null; }
    if (!results) return { text: '—', tone: '' };
    if (results.overall === 'pass') return { text: results.successCaution ? T('dash.res.passCaution') : T('dash.res.pass'), tone: results.successCaution ? 'warn' : 'ok' };
    if (results.overall === 'fail') return { text: T('dash.res.fail'), tone: 'bad' };
    if (results.overall === 'incomplete') return { text: results.runCount ? T('dash.res.notReady') : T('dash.res.noRuns'), tone: results.runCount ? 'warn' : '' };
    return { text: '—', tone: '' };
  }

  function nextStepFor(latest) {
    if (!latest) {
      return { icon: 'folder', title: T('dash.step.emptyT'), body: T('dash.step.emptyB'), action: 'new-project', label: T('dash.step.newLabel') };
    }
    const project = latest.project;
    const stats = latest.stats;
    const id = project.id;
    if (stats.signoffState === 'stale') {
      return { icon: 'pen', title: T('dash.step.staleT'), body: T('dash.step.staleB'), href: '#/p/' + id + '/signoff', label: T('dash.step.signoffLabel') };
    }
    if (stats.signed) {
      return { icon: 'download', title: T('dash.step.exportT'), body: T('dash.step.exportB'), href: '#/p/' + id + '/export', label: T('dash.step.exportLabel') };
    }
    if (stats.unanswered > 0) {
      const next = firstUncheckedItem(project);
      return {
        icon: 'clipboard', title: T('dash.step.checksT'),
        body: next ? Tf('dash.step.checksNext', { code: next.code, title: next.title }) : Tp('dash.step.checksLeft', stats.unanswered),
        href: '#/p/' + id + '/checklist', label: T('dash.step.checklistLabel')
      };
    }
    if (stats.openCritical > 0) {
      return {
        icon: 'alert', title: T('dash.step.critT'),
        body: Tp('dash.step.critB', stats.openCritical),
        href: '#/p/' + id + '/issues', label: T('dash.step.issuesLabel')
      };
    }
    if (stats.signoffState === 'none') {
      const ready = measuredOutcome(project, stats);
      return { icon: 'pen', title: T('dash.step.recordT'), body: Tf('dash.step.recordB', { result: ready.text }), href: '#/p/' + id + '/signoff', label: T('dash.step.signoffLabel') };
    }
    return { icon: 'file', title: T('dash.step.reviewT'), body: T('dash.step.reviewB'), href: '#/p/' + id + '/checklist', label: T('dash.step.projectLabel') };
  }

  function kpiCard(label, value, sub, iconName, bad) {
    return (
      '<div class="dkpi">' +
        '<div class="dkpi-top"><span>' + esc(label) + '</span><span class="dkpi-ico">' + icon(iconName, 17) + '</span></div>' +
        '<strong class="dkpi-num">' + esc(String(value)) + '</strong>' +
        '<span class="dkpi-sub' + (bad ? ' is-bad' : '') + '">' + esc(sub) + '</span>' +
      '</div>'
    );
  }

  function renderDashSide(count) {
    return (
      '<aside class="dash-side" aria-label="' + esc(T('dash.navAria')) + '">' +
        '<a class="dash-brand" href="#top" data-scroll="top" aria-label="Caranthir">' +
          '<span class="dash-brand-mark" aria-hidden="true"><svg viewBox="0 0 158 143" width="30" height="27" focusable="false"><path fill="currentColor" d="M54 0h50L88 143H70Z"/><path fill="currentColor" d="M0 32h45v88L0 87Z"/><path fill="currentColor" d="M113 32h45v55l-45 33Z"/></svg></span>' +
          '<span><span class="dash-brand-name">CARANTHIR</span><span class="dash-brand-sub">' + esc(T('dash.brandSub')) + '</span></span>' +
        '</a>' +
        '<p class="dash-side-label">' + esc(T('dash.projects')) + '</p>' +
        '<div class="dash-ws"><span class="dash-ws-ico">' + icon('globe', 15) + '</span><span><strong>' + esc(T('dash.local')) + '</strong><small>' + esc(T('top.onDevice')) + '</small></span></div>' +
        '<nav class="dash-nav" aria-label="' + esc(T('dash.navAria')) + '">' +
          '<a class="is-active" href="#dash-top" data-scroll="dash-top">' + icon('grid', 17) + esc(T('dash.dashboard')) + '</a>' +
          '<a href="#all-projects" data-scroll="all-projects">' + icon('folder', 17) + esc(T('dash.projects')) + (count ? '<span class="dash-count">' + count + '</span>' : '') + '</a>' +
          '<button type="button" data-action="new-project">' + icon('plus', 17) + esc(T('dash.new')) + '</button>' +
          '<button type="button" data-action="load-demo">' + icon('play', 16) + esc(T('dash.loadDemo')) + '</button>' +
          '<button type="button" data-action="import-json">' + icon('upload', 16) + esc(T('dash.import')) + '</button>' +
          '<button type="button" data-action="export-all">' + icon('download', 16) + esc(T('app.backupall')) + '</button>' +
        '</nav>' +
        '<p class="dash-side-label">' + esc(T('dash.platform')) + '</p>' +
        '<nav class="dash-nav" aria-label="' + esc(T('dash.platformAria')) + '">' +
          '<a href="#sec-acceptance" data-scroll="sec-acceptance">' + icon('check-circle', 17) + esc(T('dash.navAcc')) + '</a>' +
          '<a href="#sec-performance" data-scroll="sec-performance">' + icon('pulse', 17) + esc(T('dash.navPerf')) + '</a>' +
          '<a href="#sec-issues" data-scroll="sec-issues">' + icon('alert', 17) + esc(T('dash.navIssues')) + '</a>' +
          '<a href="#sec-evidence" data-scroll="sec-evidence">' + icon('shield', 17) + esc(T('dash.navEvidence')) + '</a>' +
          '<a href="#sec-contact" data-scroll="sec-contact">' + icon('mail', 17) + esc(T('dash.navDemo')) + '</a>' +
        '</nav>' +
        '<div class="dash-side-foot"><strong>Caranthir Handover Report v' + esc(RO.VERSION || '3.3.0') + '</strong>' + esc(T('dash.offline')) + '</div>' +
      '</aside>'
    );
  }

  function renderReadyRow(label, value, tone) {
    return '<div class="dready-row"><span class="dready-k"><i class="dready-dot" data-tone="' + (tone || '') + '"></i>' + esc(label) + '</span><span class="dready-v">' + esc(value) + '</span></div>';
  }

  function renderReadiness(latest) {
    if (!latest) {
      return (
        '<aside class="dcard" aria-label="' + esc(T('dash.ready.aria')) + '">' +
          '<div class="dcard-head"><div><h3>' + esc(T('dash.ready.title')) + '</h3><p>' + esc(T('dash.ready.sub')) + '</p></div></div>' +
          '<div class="dready-list">' + renderReadyRow(T('dash.ready.checks'), '—', '') + renderReadyRow(T('dash.ready.measured'), '—', '') + renderReadyRow(T('dash.kpi.open'), '—', '') + renderReadyRow(T('dash.ready.signoff'), '—', '') + '</div>' +
          '<p class="dready-foot">' + esc(T('dash.ready.empty')) + '</p>' +
        '</aside>'
      );
    }
    const p = latest.project;
    const s = latest.stats;
    const measured = measuredOutcome(p, s);
    const signLabel = s.signed ? T('dash.ready.signed') : (s.signoffState === 'stale' ? T('dash.ready.due') : T('dash.ready.pending'));
    const signTone = s.signed ? 'ok' : (s.signoffState === 'stale' ? 'warn' : '');
    const openTone = s.open === 0 ? 'ok' : (s.openCritical > 0 ? 'bad' : 'warn');
    return (
      '<aside class="dcard" aria-label="' + esc(T('dash.ready.aria')) + '">' +
        '<div class="dcard-head"><div><h3>' + esc(T('dash.ready.title')) + '</h3><p>' + esc(T('dash.ready.sub')) + '</p></div><span class="dchip" data-tone="' + esc(s.status.tone) + '">' + esc(statusShort(s.status.short)) + '</span></div>' +
        '<div class="dready-list">' +
          renderReadyRow(T('dash.ready.checks'), s.answered + ' / ' + s.total, s.answered === s.total ? 'ok' : '') +
          renderReadyRow(T('dash.ready.measured'), measured.text, measured.tone) +
          renderReadyRow(T('dash.kpi.open'), String(s.open), openTone) +
          renderReadyRow(T('dash.ready.signoff'), signLabel, signTone) +
        '</div>' +
        '<div class="dready-foot"><span>' + esc(T('dash.ready.latest')) + ' <strong>' + esc(p.customer) + '</strong></span><a class="dcard-link" href="#/p/' + esc(p.id) + '/checklist">' + esc(T('dash.ready.open')) + ' ' + icon('arrow-right', 13) + '</a></div>' +
      '</aside>'
    );
  }

  function renderNextStep(latest) {
    const step = nextStepFor(latest);
    return (
      '<section class="dcard" aria-label="' + esc(T('dash.next.aria')) + '">' +
        '<div class="dcard-head"><div><h3>' + esc(T('dash.next.title')) + '</h3><p>' + esc(T('dash.next.sub')) + '</p></div></div>' +
        '<div class="dnext-body"><span class="dnext-ico">' + icon(step.icon, 18) + '</span><div><strong>' + esc(step.title) + '</strong><p>' + esc(step.body) + '</p></div></div>' +
        '<div class="dcard-actions">' + (step.href
          ? '<a class="dash-btn" href="' + step.href + '">' + esc(step.label) + ' ' + icon('arrow-right', 15) + '</a>'
          : '<button type="button" class="dash-btn" data-action="' + step.action + '">' + icon('plus', 15) + ' ' + esc(step.label) + '</button>') +
        '</div>' +
      '</section>'
    );
  }

  function renderSignoffQueue(allItems, pending) {
    const target = pending.slice().sort(function (a, b) { return projectUpdatedMs(b.project) - projectUpdatedMs(a.project); })[0] || null;
    const count = pending.length;
    const title = count ? Tp('dash.queue.wait', count) : T('dash.queue.clearT');
    const body = count
      ? T('dash.queue.bodyOpen')
      : (allItems.length ? T('dash.queue.bodySigned') : T('dash.queue.bodyNone'));
    return (
      '<section class="dcard" aria-label="' + esc(T('dash.queue.aria')) + '">' +
        '<div class="dcard-head"><div><h3>' + esc(T('dash.queue.title')) + '</h3><p>' + esc(T('dash.queue.sub')) + '</p></div>' +
          (target ? '<a class="dcard-link" href="#/p/' + esc(target.project.id) + '/signoff">' + esc(T('dash.queue.review')) + ' ' + icon('arrow-right', 13) + '</a>' : '') +
        '</div>' +
        '<div class="dqueue-body"><span class="dqueue-ico">' + icon('pen', 18) + '</span><div><strong>' + esc(title) + '</strong><p>' + esc(body) + '</p></div></div>' +
        (target ? '<div class="dcard-actions"><a class="dash-btn dash-btn-ghost" href="#/p/' + esc(target.project.id) + '/signoff">' + esc(T('dash.step.signoffLabel')) + '</a></div>' : '') +
      '</section>'
    );
  }

  function renderProjectsView() {
    const allItems = S.state.projects.map(function (project) {
      return { project: project, stats: S.getStats(project) };
    });
    const recent = allItems.slice().sort(function (a, b) { return projectUpdatedMs(b.project) - projectUpdatedMs(a.project); });
    const latest = recent.length ? recent[0] : null;
    const query = String(ui.projectQuery || '').trim().toLowerCase();
    const items = query
      ? allItems.filter(function (entry) {
          const p = entry.project;
          const hay = (p.customer + ' ' + p.site + ' ' + p.robotModel + ' ' + p.serial + ' ' + p.engineer).toLowerCase();
          return hay.indexOf(query) !== -1;
        })
      : allItems;
    const sort = ['recent', 'name', 'status'].indexOf(ui.projectSort) !== -1 ? ui.projectSort : 'recent';
    items.sort(function (a, b) {
      if (sort === 'name') return String(a.project.customer).toLowerCase().localeCompare(String(b.project.customer).toLowerCase());
      if (sort === 'status') {
        const rank = { signed: 0, ready: 1, stale: 2, commissioning: 3, blocked: 4, 'results-fail': 5, 'results-incomplete': 6 };
        const ra = rank[a.stats.status.key] !== undefined ? rank[a.stats.status.key] : 9;
        const rb = rank[b.stats.status.key] !== undefined ? rank[b.stats.status.key] : 9;
        if (ra !== rb) return ra - rb;
      }
      return projectUpdatedMs(b.project) - projectUpdatedMs(a.project);
    });
    const cards = items.map(function (entry) { return renderProjectCard(entry.project, entry.stats); }).join('');
    const totals = allItems.reduce(function (acc, entry) {
      const s = entry.stats;
      acc.open += s.open;
      acc.overdue += s.overdue;
      acc.signed += s.signed ? 1 : 0;
      acc.answered += s.answered;
      acc.total += s.total;
      acc.pass += s.pass;
      acc.fail += s.fail;
      return acc;
    }, { open: 0, overdue: 0, signed: 0, answered: 0, total: 0, pass: 0, fail: 0 });
    const pending = allItems.filter(function (entry) { return !entry.stats.signed; });
    const recentRows = recent.slice(0, 4).map(function (entry) {
      const p = entry.project;
      const s = entry.stats;
      return (
        '<a class="drow" href="#/p/' + esc(p.id) + '/checklist" aria-label="' + esc(Tf('dash.openAria', { customer: p.customer })) + '">' +
          '<span class="drow-main"><strong>' + esc(p.customer) + '</strong><small>' + esc(p.site) + '</small></span>' +
          '<span class="drow-cell dcol-site">' + esc(p.robotModel) + '</span>' +
          '<span class="drow-cell dcol-eng">' + esc(p.engineer) + '</span>' +
          '<span class="drow-cell"><span class="dchip" data-tone="' + esc(s.status.tone) + '">' + esc(statusShort(s.status.short)) + '</span></span>' +
          '<span class="drow-cell"><span class="drow-open' + (s.open ? '' : ' is-clear') + '">' + esc(s.open ? Tp('dash.row.open', s.open) : T('dash.row.none')) + '</span></span>' +
        '</a>'
      );
    }).join('');
    const recentCard = (
      '<section class="dcard" aria-label="' + esc(T('dash.recent.aria')) + '">' +
        '<div class="dcard-head"><div><h3>' + esc(T('dash.recent.title')) + '</h3><p>' + esc(T('dash.recent.sub')) + '</p></div><button type="button" class="dcard-link" data-scroll="all-projects">' + esc(T('dash.recent.viewAll')) + ' ' + icon('arrow-right', 13) + '</button></div>' +
        (recent.length
          ? '<div class="dtable" role="table" aria-label="' + esc(T('dash.recent.aria')) + '">' +
              '<div class="dtable-head" role="row"><span role="columnheader">' + esc(T('dash.col.project')) + '</span><span class="dcol-site" role="columnheader">' + esc(T('dash.col.robot')) + '</span><span class="dcol-eng" role="columnheader">' + esc(T('dash.col.engineer')) + '</span><span role="columnheader">' + esc(T('dash.col.status')) + '</span><span role="columnheader">' + esc(T('dash.col.open')) + '</span></div>' +
              recentRows +
            '</div>'
          : '<div class="dempty"><strong>' + esc(T('dash.recent.emptyT')) + '</strong>' + esc(T('dash.recent.emptyB')) + '</div>') +
      '</section>'
    );
    const kpis = (
      '<div class="dash-kpis" aria-label="' + esc(T('dash.summaryAria')) + '">' +
        kpiCard(T('dash.kpi.projects'), allItems.length, allItems.length ? T('dash.kpi.projectsSub') : T('dash.kpi.projectsEmpty'), 'folder') +
        kpiCard(T('dash.kpi.passed'), totals.pass, totals.total ? Tf('dash.kpi.passedSub', { answered: totals.answered, total: totals.total }) : T('dash.kpi.passedEmpty'), 'check-circle') +
        kpiCard(T('dash.kpi.open'), totals.open, totals.overdue ? Tp('dash.kpi.overdue', totals.overdue) : (totals.open ? T('dash.kpi.openWithin') : T('dash.kpi.openNone')), 'alert', totals.overdue > 0) +
        kpiCard(T('dash.kpi.signed'), totals.signed, allItems.length ? T('dash.kpi.signedSub') : T('dash.kpi.signedEmpty'), 'shield') +
      '</div>'
    );
    const allProjects = (
      '<section class="dash-projects" id="all-projects" aria-label="' + esc(T('dash.allAria')) + '">' +
        '<div class="section-head">' +
          '<div><p class="eyebrow">' + T('app.eyebrow') + '</p><h2 id="projects-title">' + T('app.title') + (allItems.length ? ' <span class="count-badge">' + allItems.length + '</span>' : '') + '</h2></div>' +
          (allItems.length
            ? '<div class="section-actions"><button type="button" class="btn btn-outline" data-action="new-project">' + icon('plus', 17) + ' ' + T('app.new') + '</button><button type="button" class="btn btn-quiet" data-action="load-demo">' + icon('play', 15) + ' ' + T('app.demo') + '</button><button type="button" class="btn btn-quiet" data-action="export-all-json" title="' + esc(T('dash.backupTitle')) + '">' + icon('download', 15) + ' ' + T('app.backupall') + '</button></div>'
            : '') +
        '</div>' +
        (allItems.length
          ? '<div class="project-search-row">' +
              '<div class="project-search">' +
                '<span class="check-search-icon" aria-hidden="true">' + icon('search', 17) + '</span>' +
                '<input type="search" id="project-search" class="check-search-input" placeholder="' + esc(T('dash.searchPlaceholder')) + '" aria-label="' + esc(T('dash.searchAria')) + '" autocomplete="off" maxlength="80" value="' + RO.esc(ui.projectQuery) + '">' +
                (query ? '<button type="button" class="check-search-clear" data-action="clear-project-search" aria-label="' + esc(T('dash.clearSearch')) + '">' + icon('x', 15) + '</button>' : '') +
              '</div>' +
              '<label class="project-sort"><span class="sr-only">' + esc(T('dash.sortLabel')) + '</span><select id="project-sort" class="project-sort-select" aria-label="' + esc(T('dash.sortLabel')) + '">' +
                '<option value="recent"' + (ui.projectSort === 'recent' ? ' selected' : '') + '>' + esc(T('dash.sortRecent')) + '</option>' +
                '<option value="name"' + (ui.projectSort === 'name' ? ' selected' : '') + '>' + esc(T('dash.sortName')) + '</option>' +
                '<option value="status"' + (ui.projectSort === 'status' ? ' selected' : '') + '>' + esc(T('dash.sortStatus')) + '</option>' +
              '</select></label>' +
            '</div>' +
            (items.length ? '<div class="project-grid">' + cards + '</div>' : '<div class="empty-panel"><div class="empty-icon">' + icon('search', 28) + '</div><h3>' + esc(T('dash.matchT')) + '</h3><p>' + esc(T('dash.matchB')) + '</p><button type="button" class="btn btn-outline" data-action="clear-project-search">' + esc(T('dash.clearSearch')) + '</button></div>')
          : renderEmptyProjects()) +
      '</section>'
    );
    const dash = (
      '<div class="projects-wrap dash" id="projects">' +
        renderDashSide(allItems.length) +
        '<div class="dash-main" id="dash-top">' +
          '<header class="dash-top">' +
            '<div class="dash-top-title"><strong>' + esc(T('dash.dashboard')) + '</strong><span>' + esc(T('dash.topSub')) + '</span></div>' +
            '<div class="dash-top-right">' +
              '<button type="button" class="dash-icon-btn" data-action="new-project" aria-label="' + esc(T('dash.newAria')) + '" title="' + esc(T('dash.newAria')) + '">' + icon('plus', 18) + '</button>' +
              '<span class="dash-user"><span class="dash-avatar" aria-hidden="true">C</span><span><strong>' + esc(T('top.onDevice')) + '</strong><small>' + esc(T('dash.local')) + '</small></span></span>' +
            '</div>' +
          '</header>' +
          '<div class="dash-body">' +
            '<div class="dash-heading"><div><h1>' + esc(T('dash.overviewTitle')) + '</h1><p>' + esc(T('dash.overviewSub')) + '</p></div>' +
              '<button type="button" class="dash-cta" data-action="new-project">' + icon('plus', 17) + ' ' + esc(T('dash.new')) + '</button></div>' +
            kpis +
            '<div class="dash-cols">' + recentCard + renderReadiness(latest) + '</div>' +
            '<div class="dash-cols dash-cols-even">' + renderNextStep(latest) + renderSignoffQueue(allItems, pending) + '</div>' +
            allProjects +
          '</div>' +
        '</div>' +
      '</div>'
    );
    return (
      '<section class="landing" id="top">' +
        renderHomeTop() +
        renderHomeSections(dash) +
      '</section>'
    );
  }

  function renderHomeTop() {
    function fact(iconName, key) {
      return '<li>' + icon(iconName, 16) + '<span>' + T(key) + '</span></li>';
    }
    const hero = (
      '<section class="hero" aria-labelledby="hero-title">' +
        '<div class="hero-bg" aria-hidden="true"></div>' +
        '<div class="wrap hero-inner">' +
          '<div class="hero-copy">' +
            '<p class="hero-eyebrow reveal"><span class="pulse-dot" aria-hidden="true"></span>' + T('hero.eyebrow') + '</p>' +
            '<h1 class="mkt-h1 hero-title reveal" id="hero-title">' + T('hero.title') + '</h1>' +
            '<p class="hero-lede reveal">' + T('hero.lede') + '</p>' +
            '<div class="hero-actions reveal">' +
              '<button type="button" class="btn btn-primary btn-lg" data-scroll="sec-contact" data-track="cta_click" data-track-location="hero" data-track-kind="demo_request">' + T('hero.cta1') + icon('arrow-right', 17) + '</button>' +
              '<button type="button" class="btn btn-hero-ghost btn-lg" data-scroll="sec-how" data-track="cta_click" data-track-location="hero" data-track-kind="explore">' + T('hero.cta2') + '</button>' +
            '</div>' +
            '<div class="hero-import-row reveal">' +
              '<button type="button" class="link-btn" data-action="import-json">' + icon('upload', 16) + ' ' + T('hero.import') + '</button>' +
              '<span class="hero-import-note">' + T('hero.importnote') + '</span>' +
            '</div>' +
            '<p class="hero-note reveal">' + icon('lock', 15) + '<span>' + T('hero.note') + '</span></p>' +
          '</div>' +
          '<div class="hero-visual reveal">' +
            '<figure class="hero-frame">' +
              '<div class="frame-bar"><span class="frame-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="frame-title">Caranthir · Handover overview</span><span class="frame-tag">Sample data</span></div>' +
              '<img src="assets/img/screens/dashboard.jpg" width="1440" height="900" alt="' + esc(T('hero.shotalt')) + '">' +
              '<figcaption>' + T('hero.caption') + '</figcaption>' +
            '</figure>' +
            '<ul class="hero-facts" aria-label="Product facts">' +
              fact('wifi', 'hero.f1') + fact('shield', 'hero.f2') + fact('file', 'hero.f3') + fact('lock', 'hero.f4') +
            '</ul>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
    const problemPoints = [
      ['01', 'problem.p1.t', 'problem.p1.b'],
      ['02', 'problem.p2.t', 'problem.p2.b'],
      ['03', 'problem.p3.t', 'problem.p3.b'],
      ['04', 'problem.p4.t', 'problem.p4.b']
    ];
    const problem = (
      '<section class="mkt-section mkt-problem" id="sec-problem">' +
        '<div class="wrap">' +
          '<div class="sec-head reveal">' +
            '<p class="eyebrow">' + T('problem.eyebrow') + '</p>' +
            '<h2>' + T('problem.title') + '</h2>' +
            '<p class="sec-sub">' + T('problem.sub') + '</p>' +
          '</div>' +
          '<div class="prob-grid">' +
            problemPoints.map(function (p) {
              return '<article class="prob-card reveal"><span class="prob-num mono">' + p[0] + '</span><h3>' + T(p[1]) + '</h3><p>' + T(p[2]) + '</p></article>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</section>'
    );
    const howSteps = [
      ['01', 'how.s1.t', 'how.s1.b'],
      ['02', 'how.s2.t', 'how.s2.b'],
      ['03', 'how.s3.t', 'how.s3.b'],
      ['04', 'how.s4.t', 'how.s4.b'],
      ['05', 'how.s5.t', 'how.s5.b']
    ];
    const how = (
      '<section class="mkt-section mkt-how" id="sec-how">' +
        '<div class="wrap">' +
          '<div class="sec-head reveal">' +
            '<p class="eyebrow">' + T('how.eyebrow') + '</p>' +
            '<h2>' + T('how.title') + '</h2>' +
            '<p class="sec-sub">' + T('how.sub') + '</p>' +
          '</div>' +
          '<ol class="how-steps">' +
            howSteps.map(function (s) {
              return '<li class="how-step reveal"><span class="how-num mono">' + s[0] + '</span><div class="how-body"><h3>' + T(s[1]) + '</h3><p>' + T(s[2]) + '</p></div></li>';
            }).join('') +
          '</ol>' +
          '<div class="how-cta reveal">' +
            '<button type="button" class="btn btn-dark btn-lg" data-scroll="sec-demo" data-track="cta_click" data-track-location="how" data-track-kind="interactive_demo">' + icon('play', 16) + ' ' + T('how.cta1') + '</button>' +
            '<button type="button" class="btn btn-outline btn-lg" data-scroll="sec-contact" data-track="cta_click" data-track-location="how" data-track-kind="demo_request">' + T('how.cta2') + '</button>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
    return hero + problem + how;
  }

  function featureSplit(cfg) {
    const bullets = cfg.bullets.map(function (b) {
      return '<li class="feat-item reveal"><span class="feat-ico" aria-hidden="true">' + icon(b.icon, 18) + '</span><div><h3>' + T(b.t) + '</h3><p>' + T(b.b) + '</p></div></li>';
    }).join('');
    return (
      '<section class="mkt-section ' + cfg.cls + '" id="' + cfg.id + '">' +
        '<div class="wrap split' + (cfg.flip ? ' split-flip' : '') + '">' +
          '<div class="split-copy">' +
            '<p class="eyebrow reveal">' + T(cfg.eyebrow) + '</p>' +
            '<h2 class="reveal">' + T(cfg.title) + '</h2>' +
            '<p class="sec-sub reveal">' + T(cfg.sub) + '</p>' +
            '<ul class="feat-list">' + bullets + '</ul>' +
            '<div class="split-cta reveal">' +
              '<button type="button" class="btn btn-primary" data-scroll="sec-contact" data-track="cta_click" data-track-location="' + cfg.id + '" data-track-kind="demo_request">' + T('nav.try') + icon('arrow-right', 16) + '</button>' +
              (cfg.kit ? '<a class="kit-link" href="pilot/Caranthir-Pilot-Kit-2027-01-04.pdf" target="_blank" rel="noopener" data-track="cta_click" data-track-location="' + cfg.id + '" data-track-kind="pilot_kit">' + icon('download', 16) + ' ' + T('ev.kit') + '</a>' : '') +
            '</div>' +
          '</div>' +
          '<figure class="shot-card reveal">' +
            '<div class="shot-bar"><span class="frame-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="shot-bar-title">Caranthir · ' + esc(cfg.bar) + '</span><span class="frame-tag">Sample data</span></div>' +
            '<img src="' + cfg.img + '" width="1440" height="900" loading="lazy" alt="' + esc(T(cfg.alt)) + '">' +
            '<figcaption>' + T(cfg.cap) + '</figcaption>' +
          '</figure>' +
        '</div>' +
      '</section>'
    );
  }

  function renderDemoForm() {
    function err(id) {
      return '<p class="field-err" id="err-' + id + '" data-err-for="' + id + '" role="alert" hidden></p>';
    }
    function label(forId, key, suffix) {
      return '<label for="' + forId + '">' + T(key) + (suffix ? ' <span class="req-opt">' + T(suffix) + '</span>' : ' <span class="req-star" aria-hidden="true">*</span>') + '</label>';
    }
    function textField(id, name, key, type, autocomplete, maxlength, extra) {
      return (
        '<div class="field">' +
          label(id, key, extra && extra.optional ? 'form.optional' : '') +
          '<input id="' + id + '" name="' + name + '" type="' + type + '" autocomplete="' + autocomplete + '" maxlength="' + maxlength + '"' + (extra && extra.placeholder ? ' placeholder="' + esc(T(extra.placeholder)) + '"' : '') + (extra && extra.optional ? '' : ' required aria-required="true"') + ' aria-describedby="err-' + name + '">' +
          err(name) +
        '</div>'
      );
    }
    const deployOptions = ['0', '1-5', '6-20', '21-100', '100+'].map(function (value) {
      return '<option value="' + value + '">' + T('form.deploy.' + value) + '</option>';
    }).join('');
    const robotOptions = ['amr', 'agv', 'arm', 'asrs', 'mobile_manipulation', 'other'].map(function (value) {
      return '<label class="chk"><input type="checkbox" name="robotTypes" value="' + value + '"><span class="chk-box" aria-hidden="true">' + icon('check', 13) + '</span><span class="chk-text">' + T('form.robot.' + value) + '</span></label>';
    }).join('');
    const form = (
      '<form id="demo-request-form" class="req-form" novalidate>' +
        '<div id="demo-form-alert" class="form-alert" role="alert" hidden></div>' +
        '<div class="form-grid">' +
          textField('f-name', 'name', 'form.name', 'text', 'name', 120, { placeholder: '' }) +
          textField('f-email', 'email', 'form.email', 'email', 'email', 254, { placeholder: '' }) +
          textField('f-company', 'company', 'form.company', 'text', 'organization', 160, { placeholder: '' }) +
          textField('f-jobtitle', 'jobTitle', 'form.jobtitle', 'text', 'organization-title', 120, { placeholder: '' }) +
          textField('f-website', 'website', 'form.website', 'text', 'url', 200, { optional: true, placeholder: 'form.website.ph' }) +
          '<div class="field">' +
            label('f-deployments', 'form.deployments', '') +
            '<select id="f-deployments" name="deployments" required aria-required="true" aria-describedby="err-deployments">' +
              '<option value="" selected disabled>' + T('form.deployments.ph') + '</option>' +
              deployOptions +
            '</select>' +
            err('deployments') +
          '</div>' +
        '</div>' +
        '<fieldset class="field field-checks" aria-describedby="err-robotTypes robots-hint">' +
          '<legend>' + T('form.robots') + ' <span class="req-star" aria-hidden="true">*</span> <span class="req-hint" id="robots-hint">' + T('form.robots.hint') + '</span></legend>' +
          '<div class="chk-grid">' + robotOptions + '</div>' +
          err('robotTypes') +
        '</fieldset>' +
        '<div class="field">' +
          label('f-challenge', 'form.challenge', '') +
          '<textarea id="f-challenge" name="challenge" rows="4" maxlength="2000" required aria-required="true" aria-describedby="err-challenge" placeholder="' + esc(T('form.challenge.ph')) + '"></textarea>' +
          err('challenge') +
        '</div>' +
        '<div class="field field-consent">' +
          '<label class="chk chk-consent"><input type="checkbox" name="consent" id="f-consent" required aria-required="true" aria-describedby="err-consent"><span class="chk-box" aria-hidden="true">' + icon('check', 13) + '</span><span class="chk-text">' + T('form.consent') + '</span></label>' +
          err('consent') +
          '<p class="consent-privacy"><a href="privacy.html" target="_blank" rel="noopener">' + T('form.privacy') + icon('arrow-right', 13) + '</a></p>' +
        '</div>' +
        '<div class="hp-field" aria-hidden="true">' +
          '<label for="f-fax">' + T('form.honeypot') + '</label>' +
          '<input id="f-fax" type="text" name="companyFax" tabindex="-1" autocomplete="off">' +
        '</div>' +
        '<button type="submit" id="demo-submit" class="btn btn-primary btn-lg btn-block">' +
          '<span class="btn-label">' + T('form.submit') + '</span>' +
          '<span class="btn-spinner" aria-hidden="true"></span>' +
          icon('arrow-right', 17) +
        '</button>' +
      '</form>' +
      '<div id="demo-form-success" class="req-success" hidden>' +
        '<span class="success-ico" aria-hidden="true">' + icon('check-circle', 34) + '</span>' +
        '<h3 tabindex="-1" data-success-focus>' + T('form.success.title') + '</h3>' +
        '<p>' + T('form.success.body1') + ' <strong data-success-email></strong> ' + T('form.success.body2') + '</p>' +
        '<p class="success-ref"><span>' + T('form.success.ref') + '</span> <code data-success-ref></code></p>' +
        '<button type="button" class="btn btn-outline" data-form-again>' + icon('refresh', 15) + ' ' + T('form.success.again') + '</button>' +
      '</div>'
    );
    return form;
  }

  function renderHomeSections(dash) {
    const demo = (
      '<section class="mkt-section mkt-demo" id="sec-demo">' +
        '<div class="wrap">' +
          '<div class="sec-head sec-head-invert reveal">' +
            '<p class="eyebrow">' + T('demo.eyebrow') + '</p>' +
            '<h2>' + T('demo.title') + '</h2>' +
            '<p class="sec-sub">' + T('demo.sub') + '</p>' +
          '</div>' +
          '<div class="demo-notes">' +
            '<div class="demo-note reveal"><span class="demo-note-ico" aria-hidden="true">' + icon('info', 18) + '</span><div><strong>' + T('demo.sample.t') + '</strong><p>' + T('demo.sample.b') + '</p></div></div>' +
            '<div class="demo-try reveal"><strong>' + T('demo.steps.t') + '</strong><ol class="demo-try-list">' +
              '<li>' + T('demo.steps.1') + '</li><li>' + T('demo.steps.2') + '</li><li>' + T('demo.steps.3') + '</li><li>' + T('demo.steps.4') + '</li>' +
            '</ol></div>' +
          '</div>' +
          '<div class="demo-stage reveal">' +
            '<div class="demo-bar">' +
              '<span class="demo-live"><i aria-hidden="true"></i>' + T('demo.bar.live') + '</span>' +
              '<span class="demo-sample">' + T('demo.bar.sample') + '</span>' +
            '</div>' +
            dash +
          '</div>' +
          '<div class="demo-foot reveal">' +
            '<div><strong>' + T('demo.side.t') + '</strong><p>' + T('demo.side.b') + '</p></div>' +
            '<button type="button" class="btn btn-primary btn-lg" data-action="load-demo" data-track="cta_click" data-track-location="demo_foot" data-track-kind="interactive_demo">' + icon('play', 16) + ' ' + T('demo.cta') + '</button>' +
          '</div>' +
        '</div>' +
      '</section>'
    );

    const acceptance = featureSplit({
      id: 'sec-acceptance', cls: 'mkt-acceptance', flip: false, bar: 'Field checks',
      eyebrow: 'acc.eyebrow', title: 'acc.title', sub: 'acc.sub', img: 'assets/img/screens/checklist.jpg', alt: 'acc.alt', cap: 'acc.cap',
      bullets: [
        { icon: 'pulse', t: 'acc.b1.t', b: 'acc.b1.b' },
        { icon: 'list', t: 'acc.b2.t', b: 'acc.b2.b' },
        { icon: 'clock', t: 'acc.b3.t', b: 'acc.b3.b' },
        { icon: 'shield', t: 'acc.b4.t', b: 'acc.b4.b' }
      ]
    });
    const performance = featureSplit({
      id: 'sec-performance', cls: 'mkt-performance', flip: true, bar: 'Measured results',
      eyebrow: 'perf.eyebrow', title: 'perf.title', sub: 'perf.sub', img: 'assets/img/screens/results.jpg', alt: 'perf.alt', cap: 'perf.cap',
      bullets: [
        { icon: 'clock', t: 'perf.b1.t', b: 'perf.b1.b' },
        { icon: 'check-circle', t: 'perf.b2.t', b: 'perf.b2.b' },
        { icon: 'pulse', t: 'perf.b3.t', b: 'perf.b3.b' },
        { icon: 'shield', t: 'perf.b4.t', b: 'perf.b4.b' }
      ]
    });
    const issues = featureSplit({
      id: 'sec-issues', cls: 'mkt-issues', flip: false, bar: 'Issues log',
      eyebrow: 'iss.eyebrow', title: 'iss.title', sub: 'iss.sub', img: 'assets/img/screens/issues.jpg', alt: 'iss.alt', cap: 'iss.cap',
      bullets: [
        { icon: 'alert', t: 'iss.b1.t', b: 'iss.b1.b' },
        { icon: 'pen', t: 'iss.b2.t', b: 'iss.b2.b' },
        { icon: 'sliders', t: 'iss.b3.t', b: 'iss.b3.b' },
        { icon: 'shield', t: 'iss.b4.t', b: 'iss.b4.b' }
      ]
    });
    const evidence = featureSplit({
      id: 'sec-evidence', cls: 'mkt-evidence', flip: true, bar: 'Customer acceptance', kit: true,
      eyebrow: 'ev.eyebrow', title: 'ev.title', sub: 'ev.sub', img: 'assets/img/screens/signoff.jpg', alt: 'ev.alt', cap: 'ev.cap',
      bullets: [
        { icon: 'pen', t: 'ev.b1.t', b: 'ev.b1.b' },
        { icon: 'lock', t: 'ev.b2.t', b: 'ev.b2.b' },
        { icon: 'download', t: 'ev.b3.t', b: 'ev.b3.b' },
        { icon: 'shield', t: 'ev.b4.t', b: 'ev.b4.b' }
      ]
    });

    const audienceItems = [
      ['sliders', 'aud.1.t', 'aud.1.b'],
      ['robot', 'aud.2.t', 'aud.2.b'],
      ['grid', 'aud.3.t', 'aud.3.b'],
      ['pulse', 'aud.4.t', 'aud.4.b'],
      ['clipboard', 'aud.5.t', 'aud.5.b']
    ];
    const audience = (
      '<section class="mkt-section mkt-audience" id="sec-audience">' +
        '<div class="wrap">' +
          '<div class="sec-head reveal">' +
            '<p class="eyebrow">' + T('aud.eyebrow') + '</p>' +
            '<h2>' + T('aud.title') + '</h2>' +
            '<p class="sec-sub">' + T('aud.sub') + '</p>' +
          '</div>' +
          '<div class="aud-grid">' +
            audienceItems.map(function (a) {
              return '<article class="aud-card reveal"><span class="aud-ico" aria-hidden="true">' + icon(a[0], 20) + '</span><h3>' + T(a[1]) + '</h3><p>' + T(a[2]) + '</p></article>';
            }).join('') +
          '</div>' +
          '<div class="not-callout reveal"><span class="not-ico" aria-hidden="true">' + icon('shield', 18) + '</span><div><strong>' + T('aud.note.t') + '</strong><p>' + T('aud.note.b') + '</p></div></div>' +
        '</div>' +
      '</section>'
    );

    const nameSection = (
      '<section class="mkt-section mkt-name" id="sec-name">' +
        '<div class="wrap name-wrap">' +
          '<div class="name-mark reveal" aria-hidden="true">' +
            '<svg viewBox="0 0 158 143" width="150" height="136" focusable="false"><path fill="currentColor" d="M54 0h50L88 143H70Z"/><path fill="currentColor" d="M0 32h45v88L0 87Z"/><path fill="currentColor" d="M113 32h45v55l-45 33Z"/></svg>' +
          '</div>' +
          '<div class="name-copy">' +
            '<p class="eyebrow reveal">' + T('name.eyebrow') + '</p>' +
            '<h2 class="reveal">' + T('name.title') + '</h2>' +
            '<p class="reveal">' + T('name.p1') + '</p>' +
            '<p class="reveal">' + T('name.p2') + '</p>' +
          '</div>' +
        '</div>' +
      '</section>'
    );

    const faq = (
      '<section class="mkt-section mkt-faq" id="sec-faq">' +
        '<div class="wrap wrap-narrow">' +
          '<div class="sec-head sec-head-center reveal">' +
            '<p class="eyebrow">' + T('faq.eyebrow') + '</p>' +
            '<h2>' + T('faq.title') + '</h2>' +
            '<p class="sec-sub">' + T('faq.sub') + '</p>' +
          '</div>' +
          '<div class="faq-list">' +
            [1, 2, 3, 4, 5, 6].map(function (n) {
              return '<details class="mkt-faq-item reveal"><summary><span class="faq-q">' + T('faq' + n + '.q') + '</span><span class="faq-ico" aria-hidden="true">' + icon('plus', 18) + '</span></summary><div class="mkt-faq-a"><p>' + T('faq' + n + '.a') + '</p></div></details>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</section>'
    );

    const contact = (
      '<section class="mkt-section mkt-contact" id="sec-contact">' +
        '<div class="wrap req-grid">' +
          '<div class="req-aside">' +
            '<p class="eyebrow reveal">' + T('req.eyebrow') + '</p>' +
            '<h2 class="reveal">' + T('req.title') + '</h2>' +
            '<p class="sec-sub reveal">' + T('req.sub') + '</p>' +
            '<div class="req-next reveal">' +
              '<h3>' + T('req.next.t') + '</h3>' +
              '<ol class="req-steps">' +
                '<li><span class="req-step-n mono">1</span><span>' + T('req.next.1') + '</span></li>' +
                '<li><span class="req-step-n mono">2</span><span>' + T('req.next.2') + '</span></li>' +
                '<li><span class="req-step-n mono">3</span><span>' + T('req.next.3') + '</span></li>' +
              '</ol>' +
            '</div>' +
            '<div class="req-kit reveal">' +
              '<h3>' + T('req.kit.t') + '</h3>' +
              '<p>' + T('req.kit.b') + '</p>' +
              '<a class="kit-link" href="pilot/Caranthir-Pilot-Kit-2027-01-04.pdf" target="_blank" rel="noopener" data-track="cta_click" data-track-location="contact_aside" data-track-kind="pilot_kit">' + icon('download', 16) + ' ' + T('req.kit.link') + '</a>' +
            '</div>' +
            '<div class="req-email reveal">' +
              '<h3>' + T('req.email.t') + '</h3>' +
              '<p>' + T('req.email.b') + ' <a id="contact-email" href="mailto:vihaan.chowdhury22@gmail.com">vihaan.chowdhury22@gmail.com</a></p>' +
            '</div>' +
          '</div>' +
          '<div class="req-card reveal">' +
            renderDemoForm() +
          '</div>' +
        '</div>' +
      '</section>'
    );

    return demo + acceptance + performance + issues + evidence + audience + nameSection + faq + contact;
  }

  function renderEmptyProjects() {
    return (
      '<div class="empty-projects">' +
        '<div class="empty-icon">' + icon('clipboard', 28) + '</div>' +
        '<h3>' + T('app.empty.title') + '</h3>' +
        '<p>' + T('app.empty.body') + '</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn btn-primary" data-action="new-project">' + icon('plus', 18) + ' ' + T('app.empty.new') + '</button>' +
          '<button type="button" class="btn btn-outline" data-action="load-demo">' + icon('play', 15) + ' ' + T('app.empty.demo') + '</button>' +
          '<button type="button" class="btn btn-quiet" data-action="import-json">' + icon('upload', 16) + ' ' + T('app.empty.import') + '</button>' +
        '</div>' +
        '<p class="empty-note">' + T('app.empty.note') + '</p>' +
      '</div>'
    );
  }

  /* ================= Home page behaviour ================= */

  function initReveal() {
    if (revealObserver) { revealObserver.disconnect(); revealObserver = null; }
    const els = appEl.querySelectorAll('.reveal');
    if (!els.length) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver === 'undefined') {
      els.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        if (revealObserver) revealObserver.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    els.forEach(function (el) { revealObserver.observe(el); });
  }

  function closeMarketingMenu() {
    const nav = document.getElementById('mkt-nav');
    const burger = document.getElementById('mkt-burger');
    if (nav) {
      nav.classList.remove('is-open');
      nav.querySelectorAll('details.nav-dd[open]').forEach(function (dd) { dd.open = false; });
    }
    if (burger) burger.setAttribute('aria-expanded', 'false');
  }

  function setSiteLanguage(code) {
    const applied = I18n.setLang(code);
    ['lang-select', 'lang-select-m'].forEach(function (id) {
      const sel = document.getElementById(id);
      if (sel && sel.value !== applied) sel.value = applied;
    });
    rerender();
    if (saveStateEl && saveStateEl.dataset.state !== 'saving' && saveStateEl.dataset.state !== 'error') {
      if (S.meta.lastSavedAt) updateSaveIndicator('saved', Tf('top.saved', { time: RO.fmtTime(S.meta.lastSavedAt) }));
      else updateSaveIndicator('idle');
    }
    if (updateBannerEl && !updateBannerEl.hidden) showUpdateBanner();
  }

  function initMarketingNav() {
    const nav = document.getElementById('mkt-nav');
    const burger = document.getElementById('mkt-burger');
    const cur = I18n.current();
    ['lang-select', 'lang-select-m'].forEach(function (id) {
      const sel = document.getElementById(id);
      if (!sel) return;
      sel.value = cur;
      sel.addEventListener('change', function () { setSiteLanguage(sel.value); });
    });
    document.querySelectorAll('.js-demo').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeMarketingMenu();
        if (ACTIONS['load-demo']) ACTIONS['load-demo'](btn);
      });
    });
    if (burger && nav) {
      burger.addEventListener('click', function () {
        const open = nav.classList.toggle('is-open');
        burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    if (nav) {
      nav.querySelectorAll('details.nav-dd').forEach(function (dd) {
        dd.addEventListener('toggle', function () {
          if (!dd.open) return;
          nav.querySelectorAll('details.nav-dd').forEach(function (other) { if (other !== dd) other.open = false; });
        });
      });
    }
    document.addEventListener('click', function (event) {
      if (!event.target.closest) return;
      const scrollLink = event.target.closest('[data-scroll]');
      if (scrollLink) {
        event.preventDefault();
        const id = scrollLink.getAttribute('data-scroll');
        closeMarketingMenu();
        if (ui.route.view !== 'projects') {
          history.replaceState(null, '', '#/projects');
          paint({ view: 'projects', projectId: null, tab: null }, 0);
        }
        const target = document.getElementById(id);
        if (target) {
          const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
        return;
      }
      const insideNav = event.target.closest('.mkt-nav') || event.target.closest('#mkt-burger');
      if (nav && !insideNav && (nav.classList.contains('is-open') || nav.querySelector('details[open]'))) closeMarketingMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeMarketingMenu();
    });
  }

  function renderProjectCard(project, stats) {
    const st = stats.status;
    return (
      '<article class="project-card" data-project-id="' + esc(project.id) + '">' +
        '<a class="project-link" href="#/p/' + esc(project.id) + '/checklist" aria-label="' + esc(Tf('card.openAria', { customer: project.customer })) + '">' +
          '<div class="pc-top"><span class="status-chip" data-tone="' + st.tone + '"><span class="status-dot"></span>' + esc(statusLabel(st.label)) + '</span>' + (stats.overdue ? '<span class="pill overdue-pill">' + esc(Tp('card.overdue', stats.overdue)) + '</span>' : '') + (S.needsBackup(project) ? '<span class="backup-pill">' + icon('clock', 13) + esc(T('card.backupDue')) + '</span>' : '') + '</div>' +
          '<h3 class="pc-title">' + esc(project.customer) + '</h3>' +
          '<p class="pc-site">' + esc(project.site) + '</p>' +
          '<div class="pc-robot"><span>' + esc(project.robotModel) + '</span><span class="mono">S/N ' + esc(project.serial) + '</span></div>' +
          '<div class="pc-progress">' +
            '<div class="pc-progress-label"><span>' + stats.percent + '% ' + esc(T('card.checks')) + '</span><span class="mono">' + stats.answered + ' / ' + stats.total + '</span></div>' +
            '<div class="bar"><span style="width:' + stats.percent + '%"></span></div>' +
          '</div>' +
          '<div class="pc-foot">' +
            '<div class="pc-meta"><span>' + icon('pen', 14) + esc(project.engineer) + '</span><span>' + icon('file', 14) + esc(RO.fmtDate(project.date)) + '</span></div>' +
            '<span class="pc-open">' + (stats.open ? '<span class="open-pill">' + esc(Tp('card.open', stats.open)) + '</span>' : '<span class="clear-pill">' + esc(T('card.noOpen')) + '</span>') + icon('arrow-right', 17) + '</span>' +
          '</div>' +
        '</a>' +
        '<button type="button" class="icon-btn pc-delete" data-action="delete-project" data-id="' + esc(project.id) + '" aria-label="' + esc(Tf('card.deleteAria', { customer: project.customer })) + '" title="Delete project">' + icon('trash', 17) + '</button>' +
      '</article>'
    );
  }

  /* ================= Rendering: workspace ================= */

  function renderWorkspace(project, tab) {
    const stats = S.getStats(project);
    const st = stats.status;
    const pid = esc(project.id);

    const band = (
      '<section class="project-band" aria-label="' + esc(T('band.aria')) + '">' +
        '<div class="band-inner">' +
          '<div class="band-top">' +
            '<a href="#/projects" class="back-link">' + icon('arrow-left', 16) + ' ' + esc(T('band.all')) + '</a>' +
            '<button type="button" class="band-edit" data-action="edit-project">' + icon('pencil', 14) + ' ' + esc(T('band.edit')) + '</button>' +
            '<button type="button" class="band-duplicate" data-action="duplicate-project">' + icon('plus', 14) + ' ' + esc(T('band.duplicate')) + '</button>' +
          '</div>' +
          '<div class="band-main">' +
            '<div class="band-title">' +
              '<div class="band-eyebrow"><span class="status-chip on-dark" data-tone="' + st.tone + '"><span class="status-dot"></span>' + esc(statusLabel(st.label)) + '</span></div>' +
              '<h1>' + esc(project.customer) + '</h1>' +
              '<p class="band-site">' + esc(project.site) + '</p>' +
            '</div>' +
            '<dl class="band-meta">' +
              '<div><dt>' + esc(T('band.robot')) + '</dt><dd>' + esc(project.robotModel) + '</dd></div>' +
              '<div><dt>' + esc(T('band.serial')) + '</dt><dd class="mono">' + esc(project.serial) + '</dd></div>' +
              '<div><dt>' + esc(T('band.date')) + '</dt><dd>' + esc(RO.fmtDate(project.date)) + '</dd></div>' +
              '<div><dt>' + esc(T('band.engineer')) + '</dt><dd>' + esc(project.engineer) + '</dd></div>' +
            '</dl>' +
          '</div>' +
          '<div class="band-progress">' +
            '<div class="bp-label">' +
              '<span><strong>' + stats.percent + '%</strong> ' + esc(T('band.complete')) + '</span>' +
              '<span class="bp-counts">' + esc(Tf('band.counts', { answered: stats.answered, total: stats.total, pass: stats.pass, fail: stats.fail, na: stats.na })) + '</span>' +
            '</div>' +
            '<div class="progress-track" role="progressbar" aria-label="' + esc(T('band.progressAria')) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + stats.percent + '"><span style="width:' + stats.percent + '%"></span></div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );

    const tabs = (
      '<nav class="tabs" aria-label="' + esc(T('tabs.label')) + '">' +
        '<div class="tabs-inner">' +
          TABS.map(function (item) {
            let extra = '';
            if (item.id === 'issues' && stats.open > 0) extra = '<span class="tab-badge">' + stats.open + '</span>';
            if (item.id === 'signoff' && stats.signoffState === 'current') extra = '<span class="tab-dot" aria-label="' + esc(T('tab.signed')) + '"></span>';
            if (item.id === 'signoff' && stats.signoffState === 'stale') extra = '<span class="tab-dot is-warn" aria-label="' + esc(T('tab.stale')) + '"></span>';
            return '<a class="tab' + (tab === item.id ? ' is-active' : '') + '" href="#/p/' + pid + '/' + item.id + '"' + (tab === item.id ? ' aria-current="page"' : '') + '>' + icon(item.icon, 17) + '<span>' + esc(T('tab.' + item.id)) + '</span>' + extra + '</a>';
          }).join('') +
        '</div>' +
      '</nav>'
    );

    let panel = '';
    if (tab === 'runs') panel = renderRunsPanel(project, stats);
    else if (tab === 'results') panel = renderResultsPanel(project, stats);
    else if (tab === 'diagnostics') panel = renderDiagnosticsPanel(project, stats);
    else if (tab === 'simulator') panel = renderSimulatorPanel(project, stats);
    else if (tab === 'issues') panel = renderIssuesPanel(project, stats);
    else if (tab === 'settings') panel = renderSettingsPanel(project, stats);
    else if (tab === 'activity') panel = renderActivityPanel(project, stats);
    else if (tab === 'signoff') panel = renderSignoffPanel(project, stats);
    else if (tab === 'export') panel = renderExportPanel(project, stats);
    else panel = renderChecklistPanel(project, stats);

    return band + tabs + '<div class="panel">' + panel + '</div>';
  }

  function panelHead(kicker, title, sub, action) {
    return (
      '<header class="panel-head">' +
        '<div><p class="eyebrow">' + kicker + '</p><h2>' + title + '</h2>' + (sub ? '<p class="panel-sub">' + sub + '</p>' : '') + '</div>' +
        (action ? '<div class="panel-action">' + action + '</div>' : '') +
      '</header>'
    );
  }

  /* ================= Checklist ================= */

  function firstUncheckedItem(project) {
    for (let g = 0; g < RO.CHECKLIST.length; g += 1) {
      const items = RO.CHECKLIST[g].items;
      for (let i = 0; i < items.length; i += 1) {
        const rec = project.checklist[items[i].id];
        if (!rec || !rec.result) return items[i];
      }
    }
    const custom = Array.isArray(project.customChecks) ? project.customChecks : [];
    for (let i = 0; i < custom.length; i += 1) {
      if (!custom[i].result) return { id: custom[i].id, code: 'C' + (i + 1), title: custom[i].title, custom: true };
    }
    return null;
  }

  function renderChecklistPanel(project, stats) {
    const nextItem = firstUncheckedItem(project);
    const filter = ['all', 'todo', 'failed'].indexOf(ui.checkFilter) !== -1 ? ui.checkFilter : 'all';
    const query = String(ui.checkQuery || '').trim().slice(0, 80);
    const needle = query.toLowerCase();
    function checkMatches(item) {
      const rec = project.checklist[item.id];
      if (filter === 'todo' && rec && rec.result) return false;
      if (filter === 'failed' && (!rec || rec.result !== 'fail')) return false;
      if (needle) {
        const hay = (item.code + ' ' + item.title + ' ' + ((rec && rec.notes) || '')).toLowerCase();
        if (hay.indexOf(needle) === -1) return false;
      }
      return true;
    }
    function customCheckMatches(item, index) {
      const rec = item || {};
      if (filter === 'todo' && rec.result) return false;
      if (filter === 'failed' && rec.result !== 'fail') return false;
      if (needle) {
        const hay = ('C' + (index + 1) + ' custom ' + (rec.title || '') + ' ' + (rec.notes || '')).toLowerCase();
        if (hay.indexOf(needle) === -1) return false;
      }
      return true;
    }
    let matchCount = 0;
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) { if (checkMatches(item)) matchCount += 1; });
    });
    const customChecks = Array.isArray(project.customChecks) ? project.customChecks : [];
    const customVisible = customChecks.filter(function (item, index) { return customCheckMatches(item, index); });
    const narrowed = filter !== 'all' || !!needle;
    matchCount += customVisible.length;
    let filterNote;
    if (query) filterNote = Tf('chk.showingMatch', { shown: matchCount, total: stats.total, query: query });
    else if (filter === 'all') filterNote = Tf('chk.showingAll', { total: stats.total });
    else if (filter === 'todo') filterNote = T('chk.showingTodo');
    else filterNote = T('chk.showingFailed');
    const overview = (
      '<div class="check-overview">' +
        '<div class="overview-stats">' +
          '<div class="ov-stat ov-pass"><span class="ov-num">' + stats.pass + '</span><span class="ov-label">' + esc(T('chk.passed')) + '</span></div>' +
          '<div class="ov-stat ov-fail"><span class="ov-num">' + stats.fail + '</span><span class="ov-label">' + esc(T('chk.failed')) + '</span></div>' +
          '<div class="ov-stat ov-na"><span class="ov-num">' + stats.na + '</span><span class="ov-label">' + esc(T('chk.na')) + '</span></div>' +
          '<div class="ov-stat ov-open"><span class="ov-num">' + stats.unanswered + '</span><span class="ov-label">' + esc(T('chk.notChecked')) + '</span></div>' +
        '</div>' +
        '<div class="group-jump" role="group" aria-label="' + esc(T('chk.jumpAria')) + '">' +
          RO.CHECKLIST.map(function (group) {
            const recs = group.items.map(function (item) { return project.checklist[item.id]; });
            const answered = recs.filter(function (r) { return r && r.result; }).length;
            const failed = recs.some(function (r) { return r && r.result === 'fail'; });
            const tone = failed ? 'fail' : (answered === group.items.length ? 'ok' : 'todo');
            return '<button type="button" class="jump-chip" data-tone="' + tone + '" data-action="jump-group" data-group="' + group.id + '"><span class="jump-dot"></span><span class="jump-num mono">' + group.num + '</span><span>' + esc(group.title) + '</span><span class="jump-count mono">' + answered + '/' + group.items.length + '</span></button>';
          }).join('') +
        '</div>' +
        '<div class="check-filter">' +
          '<div class="filter-seg" role="group" aria-label="' + esc(T('chk.filterAria')) + '">' +
            '<button type="button" class="filter-btn' + (filter === 'all' ? ' is-active' : '') + '" data-action="set-check-filter" data-filter="all" aria-pressed="' + (filter === 'all') + '">' + esc(T('chk.all')) + ' <span>' + stats.total + '</span></button>' +
            '<button type="button" class="filter-btn' + (filter === 'todo' ? ' is-active' : '') + '" data-action="set-check-filter" data-filter="todo" aria-pressed="' + (filter === 'todo') + '">' + esc(T('chk.todo')) + ' <span>' + stats.unanswered + '</span></button>' +
            '<button type="button" class="filter-btn' + (filter === 'failed' ? ' is-active' : '') + '" data-action="set-check-filter" data-filter="failed" aria-pressed="' + (filter === 'failed') + '">' + esc(T('chk.failed')) + ' <span>' + stats.fail + '</span></button>' +
          '</div>' +
          '<p class="check-filter-note">' + esc(filterNote) + '</p>' +
        '</div>' +
        '<div class="check-next-row">' +
          (nextItem
            ? '<button type="button" class="next-check-btn" data-action="goto-next-check"><span class="next-check-label">' + icon('arrow-right', 15) + ' ' + esc(T('chk.next')) + '</span><span class="next-check-ref mono">' + nextItem.code + '</span></button>'
            : '<span class="next-check-done">' + icon('check-circle', 16) + ' ' + esc(T('chk.allDone')) + '</span>') +
          (stats.unanswered > 0
            ? '<div class="bulk-checks" role="group" aria-label="' + esc(T('chk.bulkAria')) + '">' +
                '<button type="button" class="btn btn-outline btn-sm" data-action="bulk-set" data-result="pass">' + icon('check', 14) + ' ' + esc(Tf('chk.passRemaining', { n: stats.unanswered })) + '</button>' +
                '<button type="button" class="btn btn-outline btn-sm" data-action="bulk-set" data-result="na">' + icon('minus', 14) + ' ' + esc(Tf('chk.naRemaining', { n: stats.unanswered })) + '</button>' +
              '</div>'
            : '') +
        '</div>' +
        '<div class="check-search">' +
          '<span class="check-search-icon" aria-hidden="true">' + icon('search', 17) + '</span>' +
          '<input type="search" id="check-search" class="check-search-input" placeholder="' + esc(T('chk.searchPh')) + '" aria-label="' + esc(T('chk.searchPh')) + '" autocomplete="off" maxlength="80" value="' + esc(query) + '">' +
          (query ? '<button type="button" class="check-search-clear" data-action="clear-check-search" aria-label="' + esc(T('chk.clearSearch')) + '">' + icon('x', 15) + '</button>' : '') +
        '</div>' +
      '</div>'
    );

    const groups = RO.CHECKLIST.map(function (group) {
      const visible = group.items.filter(checkMatches);
      if (!visible.length) return '';
      const answered = group.items.filter(function (item) {
        const rec = project.checklist[item.id];
        return rec && rec.result;
      }).length;
      const failed = group.items.some(function (item) {
        const rec = project.checklist[item.id];
        return rec && rec.result === 'fail';
      });
      const complete = answered === group.items.length;
      const items = visible.map(function (item) {
        return renderCheckItem(item, project.checklist[item.id]);
      }).join('');
      return (
        '<section class="check-group" id="group-' + group.id + '" aria-labelledby="group-title-' + group.id + '">' +
          '<header class="group-head">' +
            '<span class="group-index mono">' + group.num + '</span>' +
            '<div class="group-title"><p class="group-code mono">' + group.code + '</p><h3 id="group-title-' + group.id + '">' + esc(group.title) + '</h3></div>' +
            '<div class="group-progress">' +
              '<span class="group-count">' + esc(Tf('chk.answeredCount', { answered: answered, total: group.items.length })) + '</span>' +
              '<div class="mini-bar" data-tone="' + (failed ? 'fail' : (complete ? 'ok' : 'todo')) + '"><span style="width:' + Math.round((answered / group.items.length) * 100) + '%"></span></div>' +
            '</div>' +
          '</header>' +
          '<div class="group-items">' + items + '</div>' +
        '</section>'
      );
    }).join('');

    const customHtml = narrowed && !customVisible.length ? '' : (
      '<section class="custom-checks-section" id="group-custom" aria-labelledby="group-title-custom">' +
        '<header class="group-head">' +
          '<span class="group-index mono">C</span>' +
          '<div class="group-title"><p class="group-code mono">CUSTOM</p><h3 id="group-title-custom">' + esc(T('chk.custom')) + '</h3></div>' +
          '<div class="group-progress">' +
            '<span class="group-count">' + esc(Tf('chk.answeredCount', { answered: customChecks.filter(function (c) { return c && c.result; }).length, total: customChecks.length })) + '</span>' +
            '<div class="custom-head-actions">' +
              '<button type="button" class="btn btn-outline btn-sm" data-action="open-templates">' + icon('list', 15) + ' ' + esc(T('chk.templates')) + '</button>' +
              '<button type="button" class="btn btn-outline btn-sm" data-action="add-custom-check">' + icon('plus', 15) + ' ' + esc(T('chk.addCustom')) + '</button>' +
            '</div>' +
          '</div>' +
        '</header>' +
        (customChecks.length
          ? '<div class="group-items">' + customVisible.map(function (item) { return renderCustomCheckItem(item, customChecks.indexOf(item)); }).join('') + '</div>'
          : '<div class="empty-panel custom-empty"><div class="empty-icon">' + icon('clipboard', 28) + '</div><h3>' + esc(T('chk.noCustomTitle')) + '</h3><p>' + esc(T('chk.noCustomBody')) + '</p><button type="button" class="btn btn-primary" data-action="add-custom-check">' + icon('plus', 18) + ' ' + esc(T('chk.addCustom')) + '</button></div>') +
      '</section>'
    );

    const defaultBlock = (groups
      ? '<div class="check-groups">' + groups + '</div>'
      : customVisible.length && narrowed ? '' : '<div class="empty-panel check-empty"><div class="empty-icon">' + icon(query ? 'search' : (filter === 'failed' ? 'check-circle' : 'clipboard'), 28) + '</div><h3>' + esc(query ? T('chk.emptyMatch') : (filter === 'failed' ? T('chk.emptyFailed') : T('chk.emptyDone'))) + '</h3><p>' + esc(query ? Tf('chk.emptyMatchBody', { query: query }) : (filter === 'failed' ? T('chk.emptyFailedBody') : T('chk.emptyDoneBody'))) + '</p><button type="button" class="btn btn-outline" data-action="' + (query ? 'clear-check-search' : 'set-check-filter') + '"' + (query ? '' : ' data-filter="all"') + '>' + esc(query ? T('chk.clearSearch') : T('chk.showAll')) + '</button></div>');

    return (
      panelHead(T('panel.checklist.kicker'), esc(T('panel.checklist.title')), esc(T('panel.checklist.sub')), '<button type="button" class="btn btn-outline btn-sm" data-action="jump-issues">' + icon('alert', 16) + ' ' + esc(T('panel.checklist.action')) + (stats.open ? ' <span class="btn-count">' + stats.open + '</span>' : '') + '</button>') +
      overview +
      defaultBlock +
      customHtml
    );
  }

  function standardTags(item) {
    const list = Array.isArray(item.standards) ? item.standards : [];
    return list.map(function (std) { return '<span class="std-tag">' + esc(std) + '</span>'; }).join('');
  }

  function renderCheckItem(item, rec) {
    const result = rec.result;
    function seg(value, label, iconName, cls) {
      const active = result === value;
      return '<button type="button" class="seg-btn ' + cls + (active ? ' is-active' : '') + '" data-action="set-result" data-item="' + item.id + '" data-result="' + value + '" aria-pressed="' + (active ? 'true' : 'false') + '" aria-label="' + label + ' for ' + item.code + '">' + icon(iconName, 16) + '<span>' + label + '</span></button>';
    }
    let photoControl = '';
    if (rec.photo) {
      photoControl = (
        '<div class="photo-holder">' +
          '<button type="button" class="photo-replace" data-action="pick-photo" data-item="' + item.id + '" aria-label="Replace photo for ' + item.code + '" title="Replace photo"><img src="' + esc(rec.photo.data) + '" alt=""></button>' +
          '<button type="button" class="photo-remove" data-action="remove-photo" data-item="' + item.id + '" aria-label="Remove photo for ' + item.code + '" title="Remove photo">' + icon('x', 13) + '</button>' +
        '</div>' +
        '<button type="button" class="icon-btn photo-view-btn" data-action="view-photo" data-photo-kind="check" data-photo-id="' + item.id + '" aria-label="View full photo for ' + item.code + '" title="View photo">' + icon('search', 16) + '</button>'
      );
    } else {
      photoControl = '<button type="button" class="btn btn-outline btn-photo" data-action="pick-photo" data-item="' + item.id + '" aria-label="Add photo for ' + item.code + '">' + icon('camera', 17) + '<span>' + esc(T('photo.label')) + '</span></button>';
    }
    return (
      '<article class="check-item" data-check-id="' + item.id + '" data-result="' + (result || '') + '">' +
        '<div class="ci-head"><span class="ci-code mono">' + item.code + '</span>' + standardTags(item) + '<h4>' + esc(item.title) + '</h4></div>' +
        '<div class="ci-row">' +
          '<div class="result-seg" role="group" aria-label="Result for ' + item.code + '">' +
            seg('pass', esc(T('runs.pass')), 'check', 'seg-pass') +
            seg('fail', esc(T('runs.fail')), 'x', 'seg-fail') +
            seg('na', esc(T('chk.na')), 'minus', 'seg-na') +
          '</div>' +
          '<div class="ci-photo">' + photoControl + '</div>' +
        '</div>' +
        '<textarea class="notes-input" data-notes-for="' + item.id + '" rows="1" maxlength="3000" placeholder="' + esc(T('chk.notePlaceholder')) + '" aria-label="Notes for ' + item.code + '">' + esc(rec.notes) + '</textarea>' +
      '</article>'
    );
  }

  function renderCustomCheckItem(item, index) {
    const result = item.result;
    function seg(value, label, iconName, cls) {
      const active = result === value;
      return '<button type="button" class="seg-btn ' + cls + (active ? ' is-active' : '') + '" data-action="set-custom-result" data-id="' + item.id + '" data-result="' + value + '" aria-pressed="' + (active ? 'true' : 'false') + '" aria-label="' + label + ' for custom check">' + icon(iconName, 16) + '<span>' + label + '</span></button>';
    }
    let photoControl = '';
    if (item.photo) {
      photoControl = (
        '<div class="photo-holder">' +
          '<button type="button" class="photo-replace" data-action="pick-custom-photo" data-id="' + item.id + '" aria-label="Replace photo" title="Replace photo"><img src="' + esc(item.photo.data) + '" alt=""></button>' +
          '<button type="button" class="photo-remove" data-action="remove-custom-photo" data-id="' + item.id + '" aria-label="Remove photo" title="Remove photo">' + icon('x', 13) + '</button>' +
        '</div>' +
        '<button type="button" class="icon-btn photo-view-btn" data-action="view-photo" data-photo-kind="custom" data-photo-id="' + item.id + '" aria-label="View full photo" title="View photo">' + icon('search', 16) + '</button>'
      );
    } else {
      photoControl = '<button type="button" class="btn btn-outline btn-photo" data-action="pick-custom-photo" data-id="' + item.id + '" aria-label="' + esc(T('photo.addAria')) + '">' + icon('camera', 17) + '<span>' + esc(T('photo.label')) + '</span></button>';
    }
    const code = 'C' + (index + 1);
    return (
      '<article class="check-item custom-check-item" data-check-id="' + item.id + '" data-custom-id="' + item.id + '" data-result="' + (result || '') + '">' +
        '<div class="ci-head"><span class="ci-code mono">' + code + '</span><h4>' + esc(item.title) + '</h4><div class="custom-check-actions"><button type="button" class="icon-btn" data-action="edit-custom-check" data-id="' + item.id + '" aria-label="Edit custom check title">' + icon('pencil', 16) + '</button><button type="button" class="icon-btn" data-action="delete-custom-check" data-id="' + item.id + '" aria-label="Delete custom check">' + icon('trash', 16) + '</button></div></div>' +
        '<div class="ci-row">' +
          '<div class="result-seg" role="group" aria-label="Result for custom check">' +
            seg('pass', esc(T('runs.pass')), 'check', 'seg-pass') +
            seg('fail', esc(T('runs.fail')), 'x', 'seg-fail') +
            seg('na', esc(T('chk.na')), 'minus', 'seg-na') +
          '</div>' +
          '<div class="ci-photo">' + photoControl + '</div>' +
        '</div>' +
        '<textarea class="notes-input" data-custom-notes-for="' + item.id + '" rows="1" maxlength="3000" placeholder="' + esc(T('chk.notePlaceholder')) + '" aria-label="Notes for custom check">' + esc(item.notes) + '</textarea>' +
      '</article>'
    );
  }

  /* ================= Run tests ================= */

  function isProjectLocked(project) {
    return !!(project && project.signoff);
  }

  function stopRunTimer() {
    if (runTimerHandle) {
      clearInterval(runTimerHandle);
      runTimerHandle = null;
    }
  }

  function fmtSeconds(value, digits) {
    const n = Number(value);
    if (!isFinite(n)) return '-';
    return n.toFixed(digits === undefined ? 1 : digits);
  }

  function fmtStopwatch(ms) {
    const total = Math.max(0, ms) / 1000;
    const m = Math.floor(total / 60);
    const s = total - m * 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function targetSecondsFor(project) {
    return project && project.targets && project.targets.cycleTime !== null && project.targets.cycleTime !== undefined ? project.targets.cycleTime : null;
  }

  function resetRunDraft(project) {
    stopRunTimer();
    ui.runDraft = {
      projectId: project ? project.id : null,
      editingId: null,
      mission: '',
      running: false,
      startedPerf: 0,
      startedAt: null,
      elapsedMs: 0,
      interventions: 0,
      note: '',
      photo: null,
      actual: '',
      result: 'pass',
      resultTouched: false,
      targetSeconds: targetSecondsFor(project)
    };
    return ui.runDraft;
  }

  function ensureRunDraft(project) {
    if (!ui.runDraft || ui.runDraft.projectId !== project.id) resetRunDraft(project);
    return ui.runDraft;
  }

  function currentRunElapsedMs() {
    const draft = ui.runDraft;
    if (!draft) return 0;
    if (draft.running) return draft.elapsedMs + (performance.now() - draft.startedPerf);
    return draft.elapsedMs;
  }

  function runCompareHint(draft) {
    const actual = parseFloat(draft.actual);
    if (!isFinite(actual) || actual <= 0) return T('runs.hintStart');
    if (draft.targetSeconds === null || draft.targetSeconds === undefined) return T('runs.hintNoTarget');
    if (actual <= draft.targetSeconds) return Tf('runs.hintWithin', { actual: fmtSeconds(actual, 1), target: fmtSeconds(draft.targetSeconds, 1) });
    return Tf('runs.hintOver', { actual: fmtSeconds(actual, 1), target: fmtSeconds(draft.targetSeconds, 1) });
  }

  function runPhotoMarkup(photo) {
    if (!photo) return '<button type="button" class="btn btn-outline" data-action="pick-run-photo">' + icon('camera', 18) + ' ' + esc(T('runs.addPhoto')) + '</button>';
    return (
      '<div class="modal-photo">' +
        '<img src="' + esc(photo.data) + '" alt="Test run photo preview">' +
        '<div class="modal-photo-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-action="pick-run-photo">' + esc(T('photo.replace')) + '</button>' +
          '<button type="button" class="btn btn-quiet btn-sm btn-danger-quiet" data-action="remove-run-photo">' + esc(T('photo.remove')) + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function paintRunPhotoField() {
    const el = document.getElementById('run-photo-field');
    if (el && ui.runDraft) el.innerHTML = runPhotoMarkup(ui.runDraft.photo);
  }

  function syncRunFormDom() {
    const draft = ui.runDraft;
    if (!draft) return;
    const timerEl = document.getElementById('run-timer-value');
    if (timerEl) timerEl.textContent = fmtStopwatch(currentRunElapsedMs());
    const toggle = document.getElementById('run-timer-toggle');
    if (toggle) {
      toggle.dataset.running = draft.running ? '1' : '0';
      toggle.setAttribute('aria-pressed', draft.running ? 'true' : 'false');
      toggle.innerHTML = draft.running ? icon('stop', 24) + ' ' + esc(T('runs.stopTimer')) : icon('play', 24) + ' ' + esc(T('runs.startTimer'));
    }
    const actualInput = document.getElementById('run-actual');
    if (actualInput && document.activeElement !== actualInput) actualInput.value = draft.actual;
    const countEl = document.getElementById('run-interventions');
    if (countEl) countEl.textContent = String(draft.interventions);
    const hint = document.getElementById('run-target-hint');
    if (hint) hint.textContent = runCompareHint(draft);
    const resultWrap = document.getElementById('run-result-seg');
    if (resultWrap) {
      Array.prototype.forEach.call(resultWrap.querySelectorAll('[data-run-result]'), function (btn) {
        const active = btn.dataset.runResult === draft.result;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
  }

  function finalizeTimerValue() {
    const draft = ui.runDraft;
    if (!draft) return;
    const seconds = Math.round((draft.elapsedMs / 1000) * 10) / 10;
    if (seconds > 0) {
      draft.actual = String(seconds);
      if (!draft.resultTouched && draft.targetSeconds !== null) draft.result = seconds > draft.targetSeconds ? 'fail' : 'pass';
    }
    syncRunFormDom();
  }

  function targetRows(targets) {
    const rows = [
      { key: 'cycleTime', label: 'Target cycle time', value: targets.cycleTime, text: targets.cycleTime === null ? T('runs.valueNotSet') : Tf('runs.textCycle', { v: fmtSeconds(targets.cycleTime, 1) }), hint: 'Mean and median actual time must be at or below this.' },
      { key: 'minSuccessRate', label: 'Minimum success rate', value: targets.minSuccessRate, text: targets.minSuccessRate === null ? T('runs.valueNotSet') : Tf('runs.textSuccess', { v: fmtSeconds(targets.minSuccessRate, 1) }), hint: 'Share of runs that must pass.' },
      { key: 'maxInterventionsPerHour', label: 'Maximum interventions', value: targets.maxInterventionsPerHour, text: targets.maxInterventionsPerHour === null ? T('runs.valueNotSet') : Tf('runs.textInterventions', { v: fmtSeconds(targets.maxInterventionsPerHour, 1) }), hint: 'Human interventions divided by total run time.' },
      { key: 'minRuns', label: 'Minimum runs', value: targets.minRuns, text: targets.minRuns === null ? T('runs.valueNotSet') : Tp('runs.textRuns', targets.minRuns), hint: 'Number of mission runs to record before acceptance.' }
    ];
    return rows;
  }

  function renderRunsPanel(project, stats) {
    const targets = project.targets || {};
    const missing = [];
    if (targets.cycleTime === null || targets.cycleTime === undefined) missing.push(T('runs.missing.cycle'));
    if (targets.minSuccessRate === null || targets.minSuccessRate === undefined) missing.push(T('runs.missing.success'));
    if (targets.maxInterventionsPerHour === null || targets.maxInterventionsPerHour === undefined) missing.push(T('runs.missing.interventions'));
    if (targets.minRuns === null || targets.minRuns === undefined) missing.push(T('runs.missing.runs'));
    const locked = isProjectLocked(project);
    const runs = Array.isArray(project.runs) ? project.runs : [];
    const draft = ensureRunDraft(project);

    const targetLabelKeys = { cycleTime: 'runs.tCycle', minSuccessRate: 'runs.tSuccess', maxInterventionsPerHour: 'runs.tInterventions', minRuns: 'runs.tRuns' };
    const targetCards = targetRows(targets).map(function (row) {
      const isEmpty = row.value === null || row.value === undefined;
      return (
        '<div class="target-item' + (isEmpty ? ' is-missing' : '') + '">' +
          '<span class="target-label">' + esc(T(targetLabelKeys[row.key])) + '</span>' +
          '<span class="target-value">' + esc(row.text) + '</span>' +
        '</div>'
      );
    }).join('');

    let notices = '';
    if (missing.length) {
      notices += '<div class="notice notice-bad">' + icon('alert', 18) + '<div>' + Tf('runs.noticeMissing', { list: esc(missing.join(', ')) }) + '</div></div>';
    }
    if (locked && stats.signoffState === 'current') {
      notices += '<div class="notice notice-info">' + icon('lock', 18) + '<div>' + Tf('notice.signedRuns', { link: '<a href="#/p/' + esc(project.id) + '/signoff">' + esc(T('signoff.linkSignoff')) + '</a>' }) + '</div></div>';
    }

    let timerBlock;
    if (locked) {
      timerBlock = '';
    } else {
      const resultBtn = function (value, label, iconName, cls) {
        const active = draft.result === value;
        return '<button type="button" class="seg-btn ' + cls + (active ? ' is-active' : '') + '" data-action="run-set-result" data-run-result="' + value + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + icon(iconName, 18) + '<span>' + label + '</span></button>';
      };
      timerBlock = (
        '<form id="run-form" class="run-form" novalidate>' +
          '<div class="run-card">' +
            '<div class="field"><label for="run-mission">' + esc(T('runs.mission')) + ' <span class="req">*</span></label>' +
              '<input id="run-mission" type="text" maxlength="160" autocomplete="off" placeholder="e.g. Aisle A pickup to Despatch 1" value="' + esc(draft.mission) + '">' +
            '</div>' +
            '<div class="run-timer" role="timer" aria-label="' + esc(T('runs.elapsed')) + '">' +
              '<span class="run-timer-label">' + esc(T('runs.elapsed')) + '</span>' +
              '<span id="run-timer-value" class="run-timer-value mono">' + fmtStopwatch(currentRunElapsedMs()) + '</span>' +
            '</div>' +
            '<div class="run-timer-actions">' +
              '<button type="button" id="run-timer-toggle" class="btn btn-primary run-timer-btn" data-action="run-timer-toggle" data-running="' + (draft.running ? '1' : '0') + '" aria-pressed="' + (draft.running ? 'true' : 'false') + '">' + (draft.running ? icon('stop', 24) + ' ' + esc(T('runs.stopTimer')) : icon('play', 24) + ' ' + esc(T('runs.startTimer'))) + '</button>' +
              '<button type="button" class="btn btn-outline run-timer-reset" data-action="run-timer-reset">' + esc(T('runs.reset')) + '</button>' +
            '</div>' +
            '<div class="run-grid">' +
              '<div class="field"><label for="run-actual">' + esc(T('runs.actual')) + ' <span class="req">*</span></label>' +
                '<input id="run-actual" type="number" inputmode="decimal" min="0" step="0.1" value="' + esc(draft.actual) + '" placeholder="e.g. 54.2">' +
                '<p class="hint" id="run-target-hint">' + esc(runCompareHint(draft)) + '</p>' +
              '</div>' +
              '<div class="field">' +
                '<span class="run-field-label" id="run-interventions-label">' + esc(T('runs.interventions')) + '</span>' +
                '<div class="run-counter" role="group" aria-labelledby="run-interventions-label">' +
                  '<button type="button" class="btn btn-outline run-count-btn" data-action="run-intervention" data-delta="-1" aria-label="Remove one intervention">' + icon('minus', 18) + '</button>' +
                  '<span id="run-interventions" class="run-count-value mono">' + draft.interventions + '</span>' +
                  '<button type="button" class="btn run-plus-btn" data-action="run-intervention" data-delta="1" aria-label="Add one human intervention">' + icon('plus', 20) + ' +1</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="run-result-row">' +
              '<span class="run-field-label">' + esc(T('runs.result')) + '</span>' +
              '<div class="result-seg run-result-seg" id="run-result-seg" role="group" aria-label="' + esc(T('runs.result')) + '">' +
                resultBtn('pass', esc(T('runs.pass')), 'check', 'seg-pass') +
                resultBtn('fail', esc(T('runs.fail')), 'x', 'seg-fail') +
              '</div>' +
            '</div>' +
            '<div class="field"><label for="run-note">' + esc(T('runs.note')) + '</label>' +
              '<textarea id="run-note" rows="2" maxlength="2000" placeholder="e.g. Waited at Crossing B. Docked on first approach.">' + esc(draft.note) + '</textarea>' +
            '</div>' +
            '<div class="field"><span class="run-field-label">' + esc(T('runs.photo')) + '</span><div id="run-photo-field" class="issue-photo-field">' + runPhotoMarkup(draft.photo) + '</div></div>' +
            '<div id="run-error" class="form-error" role="alert" hidden></div>' +
            '<div class="run-save-row">' +
              (draft.editingId ? '<button type="button" class="btn btn-primary btn-lg" data-action="save-run">' + icon('check', 19) + ' ' + esc(T('runs.saveChanges')) + '</button><button type="button" class="btn btn-outline btn-lg" data-action="cancel-edit-run">' + esc(T('runs.cancelEdit')) + '</button>' : '<button type="button" class="btn btn-primary btn-lg" data-action="save-run">' + icon('check', 19) + ' ' + esc(T('runs.save')) + '</button>') +
            '</div>' +
          '</div>' +
        '</form>'
      );
    }

    const runsHtml = runs.length
      ? '<ol class="run-list">' + runs.slice().reverse().map(function (run) {
          const passed = run.result === 'pass';
          const target = run.targetSeconds === null || run.targetSeconds === undefined ? null : run.targetSeconds;
          return (
            '<li class="run-item" data-run-id="' + esc(run.id) + '">' +
              '<div class="run-item-top">' +
                '<div class="run-item-title"><span class="pill ' + (passed ? 'run-pass-pill' : 'run-fail-pill') + '">' + esc(passed ? T('runs.pass') : T('runs.fail')) + '</span><strong>' + esc(run.mission) + '</strong></div>' +
                '<div class="run-item-actions">' +
                  (!locked ? '<button type="button" class="icon-btn" data-action="edit-run" data-id="' + esc(run.id) + '" aria-label="Edit test run" title="Edit run">' + icon('pencil', 16) + '</button><button type="button" class="icon-btn" data-action="delete-run" data-id="' + esc(run.id) + '" aria-label="Delete test run" title="Delete run">' + icon('trash', 16) + '</button>' : '') +
                '</div>' +
              '</div>' +
              '<p class="run-item-meta"><span class="mono">' + fmtSeconds(run.actualSeconds, 1) + ' s</span>' + (target === null ? '<span class="dot-sep">/</span>' + esc(T('runs.noTarget')) : '<span class="dot-sep">/</span>' + esc(Tf('runs.runTarget', { v: fmtSeconds(target, 1) }))) + '<span class="dot-sep">/</span>' + esc(Tp('runs.inv', run.interventions)) + '<span class="dot-sep">/</span>' + esc(Tf('runs.runSaved', { when: RO.fmtDateTime(run.savedAt) })) + '</p>' +
              (run.note ? '<p class="run-item-note">' + esc(run.note) + '</p>' : '') +
              (run.photo ? '<div class="run-item-photo"><button type="button" class="issue-photo-btn" data-action="view-photo" data-photo-kind="run" data-photo-id="' + esc(run.id) + '" aria-label="View full photo for this test run"><img src="' + esc(run.photo.data) + '" alt="Photo attached to test run"></button></div>' : '') +
            '</li>'
          );
        }).join('') + '</ol>'
      : '<div class="empty-panel run-empty"><div class="empty-icon">' + icon('play', 28) + '</div><h3>' + esc(T('runs.noRunsTitle')) + '</h3><p>' + esc(T('runs.noRunsBody')) + '</p></div>';

    const action = locked ? '' : '<button type="button" class="btn btn-outline btn-sm" data-action="open-targets">' + icon('sliders', 16) + ' ' + esc(T('panel.runs.action')) + '</button>';

    return (
      panelHead(T('panel.runs.kicker'), esc(T('panel.runs.title')), esc(T('panel.runs.sub')), action) +
      '<div class="runs-stack">' +
        notices +
        '<section class="targets-card" aria-label="' + esc(T('runs.targets')) + '">' +
          '<div class="targets-head"><h3>' + esc(T('runs.targets')) + '</h3>' + (locked ? '<span class="recorded-chip">' + icon('lock', 14) + ' ' + esc(T('runs.frozen')) + '</span>' : '<span class="recorded-chip">' + esc(missing.length ? Tf('runs.notSetCount', { n: missing.length }) : T('runs.allSet')) + '</span>') + '</div>' +
          '<div class="targets-grid">' + targetCards + '</div>' +
        '</section>' +
        '<section class="runs-recorded" aria-label="' + esc(T('runs.recordedAria')) + '">' +
          '<div class="runs-recorded-head"><h3>' + esc(T('runs.recorded')) + ' <span class="count-badge">' + runs.length + '</span></h3><a class="ready-link" href="#/p/' + esc(project.id) + '/results">' + esc(T('runs.viewResults')) + icon('arrow-right', 14) + '</a></div>' +
          runsHtml +
        '</section>' +
        timerBlock +
      '</div>'
    );
  }

  /* ================= Results ================= */

  function renderResultsPanel(project) {
    const res = S.computeResults(project);
    const outcome = res.overall;
    let badge = 'NOT READY';
    let badgeSub = T('res.badgeNotReady');
    if (outcome === 'pass') { badge = 'PASS'; badgeSub = T('res.badgePass'); }
    else if (outcome === 'fail') { badge = 'FAIL'; badgeSub = T('res.badgeFail'); }
    else if (!res.runCount) { badgeSub = T('res.badgeNoRuns'); }
    else if (res.missing.length) { badgeSub = T('res.badgeNotReady'); }
    else if (res.targets.minRuns !== null && res.runCount < res.targets.minRuns) { badgeSub = Tf('res.badgeMinRuns', { n: res.targets.minRuns }); }

    const metric = function (label, value, sub) {
      return '<div class="result-metric"><span class="rm-label">' + esc(label) + '</span><span class="rm-value">' + esc(value) + '</span>' + (sub ? '<span class="rm-sub">' + esc(sub) + '</span>' : '') + '</div>';
    };
    const target = res.targets.cycleTime;
    const metrics = (
      '<div class="result-stats">' +
        metric(T('res.runs'), String(res.runCount), res.targets.minRuns === null ? T('res.minNotSet') : Tf('res.minValue', { v: res.targets.minRuns })) +
        metric(T('res.mean'), res.mean === null ? '-' : fmtSeconds(res.mean, 2) + ' s', target === null ? T('res.targetNotSet') : Tf('res.targetValue', { v: fmtSeconds(target, 1) })) +
        metric(T('res.median'), res.median === null ? '-' : fmtSeconds(res.median, 2) + ' s', target === null ? T('res.targetNotSet') : Tf('res.targetValue', { v: fmtSeconds(target, 1) })) +
        metric(T('res.success'), res.successRate === null ? '-' : fmtSeconds(res.successRate, 1) + '%', res.targets.minSuccessRate === null ? T('res.minNotSet') : Tf('res.minValue', { v: fmtSeconds(res.targets.minSuccessRate, 1) + '%' })) +
        metric(T('res.interventions'), res.interventionsPerHour === null ? '-' : fmtSeconds(res.interventionsPerHour, 2) + ' / h', res.targets.maxInterventionsPerHour === null ? T('res.maxNotSet') : Tf('res.maxValue', { v: fmtSeconds(res.targets.maxInterventionsPerHour, 1) })) +
        metric(T('res.totalTime'), res.runCount ? fmtSeconds(res.totalSeconds, 1) + ' s' : '-', res.runCount ? esc(Tf('res.inTotal', { n: Tp('runs.inv', res.totalInterventions) })) : T('res.noRunsYet')) +
      '</div>'
    );

    function fmtShort(value) {
      if (value === null || value === undefined) return '-';
      return String(Math.round(Number(value) * 100) / 100);
    }
    function checkLabel(check) {
      const key = { cycle: 'res.labCycle', success: 'res.success', interventions: 'res.interventions', runs: 'res.labRuns' }[check.key];
      return key ? T(key) : check.label;
    }
    function checkTargetText(check) {
      if (check.target === null) return T('runs.valueNotSet');
      const v = fmtShort(check.target);
      if (check.key === 'cycle') return Tf('res.tgtCycle', { v: v });
      if (check.key === 'success') return Tf('res.tgtSuccess', { v: v });
      if (check.key === 'interventions') return Tf('res.tgtInterventions', { v: v });
      if (check.key === 'runs') return Tp('res.tgtRuns', check.target, {});
      return check.targetText;
    }
    function checkActualText(check) {
      if (!res.runCount) return T('res.noRunsYet');
      if (check.key === 'cycle') return Tf('res.actCycle', { m: fmtShort(res.mean), med: fmtShort(res.median) });
      if (check.key === 'success') return Tp('res.actSuccess', res.runCount, { rate: fmtShort(res.successRate), passed: res.passed, count: res.runCount });
      if (check.key === 'interventions') return Tf('res.actInterventions', { v: fmtShort(res.interventionsPerHour), total: res.totalInterventions, secs: fmtShort(res.totalSeconds) });
      if (check.key === 'runs') return Tp('runs.textRuns', res.runCount);
      return check.actualText;
    }
    function checkMissingText(check) {
      const key = { cycle: 'res.missCycle', success: 'res.missSuccess', interventions: 'res.missInterventions', runs: 'res.missRuns' }[check.key];
      return key ? T(key) : check.missingText;
    }
    const checks = res.checks.map(function (check) {
      const state = check.missing ? 'missing' : (check.pass === null ? 'pending' : (check.pass ? 'pass' : 'fail'));
      const stateLabel = state === 'missing' ? esc(T('res.stateMissing')) : (state === 'pending' ? esc(T('res.statePending')) : (state === 'pass' ? 'PASS' : 'FAIL'));
      return (
        '<li class="result-check" data-check="' + check.key + '" data-state="' + state + '">' +
          '<div class="rc-main"><strong>' + esc(checkLabel(check)) + '</strong><span class="rc-target">' + esc(checkTargetText(check)) + '</span><span class="rc-actual">' + esc(checkActualText(check)) + '</span></div>' +
          '<span class="rc-pill">' + stateLabel + '</span>' +
          (state === 'missing' ? '<p class="rc-error">' + esc(checkMissingText(check)) + ' <a href="#/p/' + esc(project.id) + '/runs">' + esc(T('res.linkSetTargets')) + '</a></p>' : '') +
        '</li>'
      );
    }).join('');

    let notices = '';
    const runsHref = '#/p/' + esc(project.id) + '/runs';
    const linkSetTargets = '<a href="' + runsHref + '">' + esc(T('res.linkSetTargets')) + '</a>';
    const linkGoRuns = '<a href="' + runsHref + '">' + esc(T('res.linkGoRuns')) + '</a>';
    const missingKey = {
      'Target cycle time in seconds': 'signoff.missing.cycle',
      'Minimum success rate in percent': 'signoff.missing.success',
      'Maximum interventions per hour': 'signoff.missing.interventions',
      'Minimum number of runs': 'signoff.missing.runs'
    };
    if (res.missing.length) {
      notices += '<div class="notice notice-bad">' + icon('alert', 18) + '<div>' + Tf('res.noticeMissing', { list: esc(res.missing.map(function (m) { return missingKey[m] ? T(missingKey[m]) : m; }).join(', ')), link: linkSetTargets }) + '</div></div>';
    }
    if (!res.runCount) {
      notices += '<div class="notice notice-info">' + icon('info', 18) + '<div>' + Tf('res.noticeNoRuns', { link: linkGoRuns }) + '</div></div>';
    } else if (res.targets.minRuns !== null && res.runCount < res.targets.minRuns) {
      notices += '<div class="notice notice-info">' + icon('info', 18) + '<div>' + Tf('res.noticeMinRuns', { have: res.runCount, need: res.targets.minRuns, link: linkGoRuns }) + '</div></div>';
    }
    if (res.successCaution) {
      const cautionBlocked = res.overall === 'pass';
      const cautionVars = { passed: res.passed, count: res.runCount, rate: fmtSeconds(res.successRate, 1), lower: fmtSeconds(res.successLower95, 1), target: fmtSeconds(res.targets.minSuccessRate, 1) };
      notices += '<div class="notice ' + (cautionBlocked ? 'notice-warn' : 'notice-info') + ' confidence-caution" data-role="confidence-caution">' + icon(cautionBlocked ? 'alert' : 'info', 18) + '<div>' + Tf(cautionBlocked ? 'res.cautionBlock' : 'res.cautionSmall', cautionVars) + '</div></div>';
    }

    const runRows = res.runCount
      ? '<div class="results-runs"><h3>' + esc(T('res.recordedRuns')) + '</h3><div class="results-table-wrap"><table class="results-table">' +
          '<thead><tr><th>' + esc(T('res.col.mission')) + '</th><th>' + esc(T('res.col.target')) + '</th><th>' + esc(T('res.col.actual')) + '</th><th>' + esc(T('res.col.result')) + '</th><th>' + esc(T('res.col.interventions')) + '</th></tr></thead><tbody>' +
          project.runs.map(function (run) {
            return '<tr><td>' + esc(run.mission) + '</td><td class="mono">' + (run.targetSeconds === null || run.targetSeconds === undefined ? '-' : fmtSeconds(run.targetSeconds, 1)) + '</td><td class="mono">' + fmtSeconds(run.actualSeconds, 1) + '</td><td><span class="pill ' + (run.result === 'pass' ? 'run-pass-pill' : 'run-fail-pill') + '">' + esc(run.result === 'pass' ? T('runs.pass') : T('runs.fail')) + '</span></td><td class="mono">' + run.interventions + '</td></tr>';
          }).join('') +
          '</tbody></table></div></div>'
      : '';

    return (
      panelHead(T('panel.results.kicker'), esc(T('panel.results.title')), esc(T('panel.results.sub')), '<a class="btn btn-outline btn-sm" href="#/p/' + esc(project.id) + '/runs">' + icon('play', 15) + ' ' + esc(T('tab.runs')) + '</a>') +
      '<div class="results-stack">' +
        notices +
        '<section class="result-banner" data-outcome="' + outcome + '">' +
          '<div class="result-badge" data-outcome="' + outcome + '" role="status">' + badge + '</div>' +
          '<div class="result-banner-copy"><p class="eyebrow">' + esc(T('res.overall')) + '</p><h3>' + esc(badgeSub) + '</h3><p>' + (res.runCount ? esc(Tp('res.recordedCount', res.runCount, { n: res.runCount })) + ' ' : '') + esc(T('res.footnote')) + '</p></div>' +
        '</section>' +
        metrics +
        '<section class="result-checks-card" aria-label="' + esc(T('res.checksAria')) + '"><h3>' + esc(T('res.against')) + '</h3><ul class="result-checks">' + checks + '</ul></section>' +
        runRows +
      '</div>'
    );
  }

  /* ================= Diagnostics ================= */

  function snapshotPhotoMarkup(photo) {
    if (!photo) return '<button type="button" class="btn btn-outline" data-action="pick-snapshot-photo">' + icon('camera', 18) + ' ' + esc(T('runs.addPhoto')) + '</button>';
    return (
      '<div class="modal-photo">' +
        '<img src="' + esc(photo.data) + '" alt="Snapshot photo preview">' +
        '<div class="modal-photo-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-action="pick-snapshot-photo">' + esc(T('photo.replace')) + '</button>' +
          '<button type="button" class="btn btn-quiet btn-sm btn-danger-quiet" data-action="remove-snapshot-photo">' + esc(T('photo.remove')) + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function paintSnapPhotoField() {
    const el = document.getElementById('snap-photo-field');
    if (el) el.innerHTML = snapshotPhotoMarkup(ui.snapDraft ? ui.snapDraft.photo : null);
  }

  function snapshotFormHtml(project) {
    const zones = RO.Sim ? RO.Sim.ZONE_NAMES : ['Aisle 1', 'Aisle 2', 'Aisle 3', 'Aisle 4', 'Dock 1', 'Dock 2', 'Drop zone'];
    const zoneOptions = zones.map(function (zone) { return '<option value="' + esc(zone) + '">' + esc(zone) + '</option>'; }).join('');
    const runOptions = '<option value="">None</option>' + (project.runs || []).slice().reverse().map(function (run) {
      return '<option value="' + esc(run.id) + '">' + esc(run.mission) + ' (' + fmtSeconds(run.actualSeconds, 1) + ' s, ' + (run.result === 'pass' ? 'pass' : 'fail') + ')</option>';
    }).join('');
    const chargerOptions = [['idle', 'Idle, not on charger'], ['docked', 'Docked'], ['charging', 'Charging'], ['fault', 'Charger fault'], ['unknown', 'Unknown']].map(function (pair) {
      return '<option value="' + pair[0] + '">' + pair[1] + '</option>';
    }).join('');
    const numField = function (id, label, unit, value, hint, step) {
      return '<div class="field"><label for="' + id + '">' + label + '</label><div class="input-with-unit"><input id="' + id + '" name="' + id + '" type="number" inputmode="decimal" step="' + (step || '0.1') + '" value="' + esc(value) + '">' + (unit ? '<span class="unit-addon">' + unit + '</span>' : '') + '</div><p class="hint">' + hint + '</p></div>';
    };
    const photo = ui.snapDraft ? ui.snapDraft.photo : null;
    return (
      '<form id="snapshot-form" class="snap-form-card" novalidate>' +
        '<div class="snap-form-head"><div><p class="eyebrow">' + esc(T('diag.newSnap')) + '</p><h3>' + esc(T('diag.recordSnap')) + '</h3></div><span class="recorded-chip">' + icon('robot', 14) + ' ' + esc(T('diag.recoOnly')) + '</span></div>' +
        '<p class="modal-intro">Project, robot model and serial come from this project: <strong>' + esc(project.customer) + '</strong> / ' + esc(project.robotModel) + ' / ' + esc(project.serial) + '.</p>' +
        '<div class="form-grid2">' +
          '<div class="field"><label for="snap-mission">Mission <span class="req">*</span></label><input id="snap-mission" name="snap-mission" type="text" maxlength="160" autocomplete="off" placeholder="e.g. Aisle A pickup to Despatch 1"></div>' +
          '<div class="field"><label for="snap-zone">Map zone <span class="req">*</span></label><select id="snap-zone" name="snap-zone">' + zoneOptions + '</select></div>' +
        '</div>' +
        '<div class="form-grid3">' +
          numField('snap-speed', 'Speed setting', 'm/s', '1.2', 'Current robot speed setting.', '0.1') +
          numField('snap-buffer', 'Obstacle buffer', 'cm', '12', 'Distance kept around obstacles.', '1') +
          numField('snap-wifi', 'Wi-Fi handoff threshold', 'dBm', '-72', 'Signal level where the robot roams to the next access point.', '1') +
        '</div>' +
        '<div class="form-grid3">' +
          numField('snap-handoffs', 'Handoffs last 10 minutes', '', '0', 'Count of Wi-Fi handoffs.', '1') +
          numField('snap-battery', 'Battery', '%', '85', 'Battery level at the snapshot.', '1') +
          '<div class="field"><label for="snap-charger">Charger state</label><select id="snap-charger" name="snap-charger">' + chargerOptions + '</select></div>' +
        '</div>' +
        '<div class="form-grid2">' +
          '<div class="field"><label for="snap-errors">Error codes (free text)</label><input id="snap-errors" name="snap-errors" type="text" maxlength="300" autocomplete="off" placeholder="e.g. WIFI-DEAD-ZONE, LOW-WIFI"></div>' +
          '<div class="field"><label for="snap-run">Linked test run (optional)</label><select id="snap-run" name="snap-run">' + runOptions + '</select></div>' +
        '</div>' +
        '<div class="field"><label for="snap-note">Engineer note (optional)</label><textarea id="snap-note" name="snap-note" rows="2" maxlength="1500" placeholder="What did you see, and where?"></textarea></div>' +
        '<div class="field"><span class="run-field-label">Photo (optional)</span><div id="snap-photo-field" class="issue-photo-field">' + snapshotPhotoMarkup(photo) + '</div></div>' +
        '<div id="snapshot-error" class="form-error" role="alert" hidden></div>' +
        '<div class="snap-form-actions"><button type="submit" class="btn btn-primary btn-lg">' + icon('pulse', 18) + ' ' + esc(T('diag.saveSnap')) + '</button><button type="button" class="btn btn-outline" data-action="import-snapshot">' + icon('upload', 17) + ' ' + esc(T('panel.diag.action')) + '</button></div>' +
      '</form>'
    );
  }

  function renderSnapshotCard(snap, options) {
    const opts = options || {};
    const project = getCurrentProject();
    const locked = isProjectLocked(project);
    const p = snap.proposal || {};
    const decision = snap.decision || { status: 'pending', by: '', at: '' };
    const ref = S.snapshotRef(snap);
    const facts = [
      [T('snap.fact.mission'), snap.mission],
      [T('snap.fact.zone'), snap.mapZone],
      [T('snap.fact.wifi'), snap.wifiHandoffThresholdDbm === null || snap.wifiHandoffThresholdDbm === undefined ? '-' : snap.wifiHandoffThresholdDbm + ' dBm'],
      [T('snap.fact.handoffs'), snap.handoffCount10Min === null || snap.handoffCount10Min === undefined ? '-' : String(snap.handoffCount10Min)],
      [T('snap.fact.speed'), snap.speedSetting === null || snap.speedSetting === undefined ? '-' : snap.speedSetting + ' m/s'],
      [T('snap.fact.buffer'), snap.obstacleBufferCm === null || snap.obstacleBufferCm === undefined ? '-' : snap.obstacleBufferCm + ' cm'],
      [T('snap.fact.battery'), snap.batteryPct === null || snap.batteryPct === undefined ? '-' : snap.batteryPct + '%'],
      [T('snap.fact.charger'), snap.chargerState || 'unknown'],
      [T('snap.fact.source'), snap.source || 'manual'],
      [T('snap.fact.recorded'), RO.fmtDateTime(snap.timestamp)]
    ].map(function (pair) { return '<div><dt>' + esc(pair[0]) + '</dt><dd>' + esc(pair[1]) + '</dd></div>'; }).join('');

    let proposalHtml;
    if (p.refused) {
      proposalHtml = (
        '<div class="snap-refused"><span class="snap-refused-pill">' + esc(T('snap.refused')) + '</span>' +
        '<p>' + esc(Tf('snap.ruleText', { rule: p.ruleId, fix: p.originalFixLabel || p.originalFix || T('snap.aFix'), value: p.originalValueText || '' })) + '</p></div>' +
        '<div class="snap-proposal-grid">' +
          '<div><span class="mini-label">' + esc(T('snap.proposedFix')) + '</span><strong class="snap-fix-escalated">' + esc(T('snap.escalate')) + '</strong></div>' +
          '<div><span class="mini-label">' + esc(T('snap.currentValue')) + '</span><span>' + esc(p.currentText || '-') + '</span></div>' +
          '<div><span class="mini-label">' + esc(T('snap.proposedValue')) + '</span><span class="mono">' + esc(p.originalValueText || '-') + ' ' + esc(T('snap.refusedTag')) + '</span></div>' +
        '</div>' +
        '<p class="snap-reason"><strong>' + esc(T('snap.reason')) + '</strong> ' + esc(p.reason) + '</p>'
      );
    } else {
      proposalHtml = (
        '<div class="snap-proposal-grid">' +
          '<div><span class="mini-label">' + esc(T('snap.proposedFix')) + '</span><strong class="snap-fix">' + esc(p.valueText ? Tf('snap.fixTo', { fix: p.fixLabel || p.fix || '-', value: p.valueText }) : (p.fixLabel || p.fix || '-')) + '</strong>' + (p.escalated ? '<span class="pill snap-escalate-pill">' + esc(T('snap.escalated')) + '</span>' : '') + '</div>' +
          '<div><span class="mini-label">' + esc(T('snap.currentValue')) + '</span><span>' + esc(p.currentText || '-') + '</span></div>' +
          '<div><span class="mini-label">' + esc(T('snap.proposedValue')) + '</span><span class="mono">' + esc(p.valueText || '-') + '</span></div>' +
          '<div><span class="mini-label">' + esc(T('snap.confidence')) + '</span><span class="snap-confidence" data-confidence="' + esc(p.confidence || 'low') + '">' + esc(RO.Rules.confidenceLabel(p.confidence)) + '</span></div>' +
        '</div>' +
        '<p class="snap-reason"><strong>' + esc(T('snap.reason')) + '</strong> ' + esc(p.reason) + '</p>'
      );
    }

    let decisionHtml;
    if (decision.status === 'pending') {
      decisionHtml = locked
        ? '<p class="snap-decision">' + esc(T('snap.frozen')) + '</p>'
        : '<div class="snap-decision-row">' +
            '<div class="field"><label for="snap-approver-' + esc(snap.id) + '">' + esc(T('snap.approver')) + '</label><input id="snap-approver-' + esc(snap.id) + '" class="snap-approver" type="text" maxlength="120" autocomplete="off" placeholder="' + esc(T('snap.approverPh')) + '" value="' + esc(project.engineer || '') + '"></div>' +
            '<div class="snap-decision-actions">' +
              '<button type="button" class="btn btn-primary" data-action="snapshot-approve" data-id="' + esc(snap.id) + '">' + icon('check', 17) + ' ' + esc(T('snap.approve')) + '</button>' +
              '<button type="button" class="btn btn-outline" data-action="snapshot-reject" data-id="' + esc(snap.id) + '">' + icon('x', 17) + ' ' + esc(T('snap.reject')) + '</button>' +
            '</div>' +
          '</div>';
    } else if (decision.status === 'approved') {
      decisionHtml = '<p class="snap-decision is-approved">' + esc(Tf('snap.approvedText', { by: decision.by || '-', at: RO.fmtDateTime(decision.at) })) + '</p>';
    } else {
      decisionHtml = '<p class="snap-decision is-rejected">' + esc(Tf('snap.rejectedText', { by: decision.by || '-', at: RO.fmtDateTime(decision.at) })) + '</p>';
    }

    let applyHtml = '';
    if (snap.applied) {
      applyHtml = '<p class="snap-applied">' + esc(Tf('snap.appliedText', { by: snap.applied.by || '-', at: RO.fmtDateTime(snap.applied.at) })) + '</p>';
    } else if (opts.inSimulator && decision.status === 'approved' && !p.escalated && !locked) {
      applyHtml = '<div class="sim-apply-box"><button type="button" class="btn btn-simulated-apply" data-action="sim-apply" data-id="' + esc(snap.id) + '">' + icon('play', 20) + ' ' + esc(T('snap.simApply')) + '</button><p class="sim-apply-note"><strong>' + esc(T('snap.simOnlyT')) + '</strong> ' + esc(T('snap.simOnlyB')) + '</p></div>';
    } else if (decision.status === 'approved' && p.escalated) {
      applyHtml = '<p class="snap-decision is-escalated">' + esc(T('snap.escalatedNote')) + '</p>';
    }

    return (
      '<article class="snapshot-card' + (p.escalated ? ' is-escalated' : '') + (p.refused ? ' is-refused' : '') + '" data-snapshot-id="' + esc(snap.id) + '" data-fix="' + esc(p.fix || '') + '" data-escalated="' + (p.escalated ? '1' : '0') + '" data-decision="' + esc(decision.status) + '" data-applied="' + (snap.applied ? '1' : '0') + '">' +
        '<div class="snap-head"><div><span class="snap-ref mono">' + esc(ref) + '</span><h3>' + esc(snap.mission) + '</h3></div><span class="snap-source-pill">' + esc(snap.source || 'manual') + '</span></div>' +
        '<p class="snap-cause"><strong>' + esc(T('snap.cause')) + '</strong> ' + esc(snap.errorCodes ? Tf('snap.errorCodes', { codes: snap.errorCodes }) : T('snap.noErrorCodes')) + ' ' + esc(Tf('snap.inZone', { zone: snap.mapZone || T('snap.unknownZone') })) + ' Rule <span class="mono">' + esc(p.ruleId || '-') + '</span>: ' + esc(p.description || '') + '</p>' +
        '<dl class="snap-facts">' + facts + '</dl>' +
        proposalHtml +
        (snap.engineerNote ? '<p class="snap-note"><strong>' + esc(T('snap.engineerNote')) + '</strong> ' + esc(snap.engineerNote) + '</p>' : '') +
        (snap.photo ? '<div class="run-item-photo"><button type="button" class="issue-photo-btn" data-action="view-photo" data-photo-kind="snapshot" data-photo-id="' + esc(snap.id) + '" aria-label="' + esc(T('snap.viewPhotoAria')) + '"><img src="' + esc(snap.photo.data) + '" alt="' + esc(T('snap.photoAlt')) + '"></button></div>' : '') +
        decisionHtml + applyHtml +
      '</article>'
    );
  }

  function renderAuditSection(project) {
    const audit = S.verifyAudit(project);
    const entries = Array.isArray(project.audit) ? project.audit.slice().reverse() : [];
    const items = entries.length
      ? entries.map(function (entry) {
          return (
            '<li class="audit-entry" data-seq="' + esc(entry.seq) + '" data-action-name="' + esc(entry.action) + '">' +
              '<div class="audit-top"><span class="audit-seq mono">#' + esc(entry.seq) + '</span><span class="audit-action" data-action-name="' + esc(entry.action) + '">' + esc(entry.action === 'simulated_apply' ? 'SIMULATED APPLY' : entry.action.toUpperCase()) + '</span><span class="audit-actor">' + esc(entry.actor) + '</span><span class="audit-time">' + esc(RO.fmtDateTime(entry.at)) + '</span></div>' +
              '<p class="audit-detail">' + esc(entry.detail) + '</p>' +
              '<p class="audit-hashes"><span class="mini-label">HASH</span><span class="mono audit-hash">' + esc(entry.hash) + '</span><span class="mini-label">PREV</span><span class="mono audit-prev">' + esc(entry.prevHash) + '</span></p>' +
            '</li>'
          );
        }).join('')
      : '<li class="audit-empty">' + esc(T('diag.auditEmpty')) + '</li>';
    return (
      '<section id="audit-section" class="audit-card" aria-labelledby="audit-title">' +
        '<div class="audit-head"><div><p class="eyebrow">' + esc(T('diag.auditEyebrow')) + '</p><h3 id="audit-title">' + esc(T('diag.auditTitle')) + '</h3></div>' +
          '<div class="audit-head-actions"><span id="audit-status" class="audit-status" data-audit-state="' + (audit.ok ? 'valid' : 'broken') + '">' + esc(audit.ok ? T('diag.chainValid') : T('diag.chainBroken')) + '</span><button type="button" class="btn btn-outline btn-sm" data-action="verify-audit">' + icon('shield', 16) + ' ' + esc(T('diag.verifyAudit')) + '</button></div>' +
        '</div>' +
        '<p class="audit-message" id="audit-message" data-audit-state="' + (audit.ok ? 'valid' : 'broken') + '">' + esc(audit.message) + '</p>' +
        '<ol class="audit-list">' + items + '</ol>' +
      '</section>'
    );
  }

  function renderDiagnosticsPanel(project) {
    const locked = isProjectLocked(project);
    const snapshots = Array.isArray(project.snapshots) ? project.snapshots : [];
    const audit = S.verifyAudit(project);
    const rules = RO.Rules.getRules();
    const ruleItems = rules.rules.map(function (rule) {
      const allow = rules.allowlist[rule.fix] || {};
      const value = rule.valueFrom ? 'from ' + rule.valueFrom : (rule.value !== null && rule.value !== undefined ? String(rule.value) + (allow.unit ? ' ' + allow.unit : '') : 'action');
      const range = allow.kind === 'number' ? ' <span class="rule-range">range ' + allow.min + ' to ' + allow.max + ' ' + allow.unit + '</span>' : '';
      return '<li class="rule-item"><div class="rule-line"><span class="mono rule-id">' + esc(rule.id) + '</span><span class="rule-fix">' + esc(allow.label || rule.fix) + ' <span class="mono">' + esc(value) + '</span>' + range + '</span><span class="snap-confidence" data-confidence="' + esc(rule.confidence) + '">' + esc(RO.Rules.confidenceLabel(rule.confidence)) + '</span></div><p class="rule-desc">' + esc(rule.description) + '</p><p class="rule-reason">' + esc(rule.reason) + '</p></li>';
    }).join('');
    const allowItems = Object.keys(rules.allowlist).map(function (key) {
      const def = rules.allowlist[key];
      const range = def.kind === 'number' ? def.min + ' to ' + def.max + ' ' + def.unit : (def.kind === 'zone' ? 'a map zone name' : 'no value');
      return '<li><span class="mono">' + esc(key) + '</span> - ' + esc(def.label) + ' (' + esc(range) + ')</li>';
    }).join('');

    const action = locked ? '' : '<button type="button" class="btn btn-outline btn-sm" data-action="import-snapshot">' + icon('upload', 16) + ' ' + esc(T('panel.diag.action')) + '</button>';
    let notices = '';
    if (locked) notices += '<div class="notice notice-info">' + icon('lock', 18) + '<div>' + Tf('notice.signedDiag', { link: '<a href="#/p/' + esc(project.id) + '/signoff">' + esc(T('signoff.linkSignoff')) + '</a>' }) + '</div></div>';
    if (!audit.ok) notices += '<div class="notice notice-bad" role="alert">' + icon('alert', 18) + '<div>' + Tf('diag.auditBroken', { msg: esc(audit.message) }) + '</div></div>';

    const snapshotHtml = snapshots.length
      ? '<div class="snapshot-list" id="snapshot-list">' + snapshots.slice().reverse().map(function (snap) { return renderSnapshotCard(snap, { inSimulator: false }); }).join('') + '</div>'
      : '<div class="empty-panel snap-empty"><div class="empty-icon">' + icon('pulse', 28) + '</div><h3>' + esc(T('diag.noSnapsTitle')) + '</h3><p>' + esc(T('diag.noSnapsBody')) + '</p></div>';

    return (
      panelHead(T('panel.diag.kicker'), esc(T('panel.diag.title')), esc(T('panel.diag.sub')), action) +
      '<div class="diag-stack">' +
        notices +
        '<div class="diag-grid">' +
          (locked ? '' : snapshotFormHtml(project)) +
          '<section class="rules-card" aria-labelledby="rules-title">' +
            '<details open><summary><span><p class="eyebrow">' + esc(T('diag.rulesFile')) + '</p><h3 id="rules-title">rules.json <span class="count-badge">' + esc(Tp('diag.rulesCount', rules.rules.length)) + '</span></h3></span><span class="rules-toggle">' + esc(T('diag.showHide')) + '</span></summary>' +
              '<p class="hint">Readable JSON file at <span class="mono">rules.json</span>. One matching rule per snapshot. An out-of-range value or no match returns <span class="mono">escalate_to_vendor</span>; values are never clamped.</p>' +
              '<div class="allowlist"><span class="mini-label">' + esc(T('diag.allowlist')) + '</span><ul>' + allowItems + '</ul></div>' +
              '<ol class="rule-list">' + ruleItems + '</ol>' +
            '</details>' +
          '</section>' +
        '</div>' +
        '<section class="snapshots-section" aria-labelledby="snapshots-title"><div class="runs-recorded-head"><h3 id="snapshots-title">' + esc(T('diag.snapshots')) + ' <span class="count-badge">' + snapshots.length + '</span></h3>' + (locked ? '' : '<button type="button" class="btn btn-outline btn-sm" data-action="import-snapshot">' + icon('upload', 16) + ' ' + esc(T('panel.diag.action')) + '</button>') + '</div>' + snapshotHtml + '</section>' +
        renderAuditSection(project) +
      '</div>'
    );
  }

  /* ================= Simulator ================= */

  function stopSimLoop() {
    if (simTimerHandle) {
      clearInterval(simTimerHandle);
      simTimerHandle = null;
    }
  }

  function createSimEngine() {
    return RO.Sim.create({
      onRunEnd: function (run) { handleSimRunEnd(run); },
      onStall: function (diag) { return handleSimStall(diag); }
    });
  }

  function ensureSim(project) {
    if (!ui.sim || ui.sim.projectId !== project.id) {
      stopSimLoop();
      ui.sim = {
        projectId: project.id,
        engine: null,
        multiplier: 10,
        token: 0,
        demoRunning: false,
        missionInput: '',
        caption: null
      };
      ui.sim.engine = createSimEngine();
    }
    if (!ui.sim.engine) ui.sim.engine = createSimEngine();
    return ui.sim;
  }

  function setSimCaption(text) {
    if (!ui.sim) return;
    ui.sim.caption = text;
    const el = document.getElementById('sim-caption');
    if (el) el.textContent = text;
  }

  function handleSimRunEnd(run) {
    const project = getCurrentProject();
    const sim = ui.sim;
    if (!project || !sim || sim.projectId !== project.id) return;
    if (isProjectLocked(project)) return;
    try {
      S.addRun(project, {
        mission: run.mission,
        targetSeconds: run.targetSeconds,
        actualSeconds: run.actualSeconds,
        result: run.result,
        interventions: run.interventions,
        note: run.note,
        startedAt: run.startedAt
      });
      commit();
    } catch (error) {
      toast(error.message || 'The simulated run could not be recorded.', 'error', 5000);
    }
    rerender();
  }

  function handleSimStall(diag) {
    const project = getCurrentProject();
    const sim = ui.sim;
    if (!project || !sim || sim.projectId !== project.id) return null;
    if (isProjectLocked(project)) return null;
    try {
      const snapshot = S.addSnapshot(project, Object.assign({}, diag, {
        robotModel: project.robotModel,
        serial: project.serial,
        project: project.customer + ' / ' + project.site
      }), { actor: sim.demoRunning ? 'Demo scenario' : (project.engineer || 'Simulator'), source: 'simulator' });
      commit();
      rerender();
      return snapshot;
    } catch (error) {
      toast(error.message || 'The diagnostic snapshot could not be saved.', 'error', 5000);
      return null;
    }
  }

  function renderSimulatorPanel(project) {
    const locked = isProjectLocked(project);
    const sim = ensureSim(project);
    const target = targetSecondsFor(project);
    const missionValue = sim.missionInput || ((project.runs || []).length ? project.runs[project.runs.length - 1].mission : T('sim.defaultMission'));
    const infeasible = !target;
    const demoDisabled = locked || infeasible || sim.demoRunning;
    const multipliers = [1, 2, 4, 8, 10, 20].map(function (value) {
      return '<option value="' + value + '"' + (sim.multiplier === value ? ' selected' : '') + '>' + value + 'x</option>';
    }).join('');
    const faultButtons = RO.Sim.FAULTS.map(function (fault) {
      return '<button type="button" class="sim-fault-btn" data-action="sim-fault" data-fault="' + esc(fault.id) + '" aria-pressed="false"' + (locked || sim.demoRunning ? ' disabled' : '') + '><span class="sim-fault-name">' + esc(fault.label) + '</span><span class="sim-fault-hint">' + esc(fault.hint) + '</span></button>';
    }).join('');
    const stat = function (id, label) {
      return '<div class="sim-stat"><span class="sim-stat-label">' + esc(label) + '</span><span class="sim-stat-value mono" id="' + id + '">-</span></div>';
    };
    let notices = '';
    if (locked) notices += '<div class="notice notice-info">' + icon('lock', 18) + '<div>' + Tf('notice.signedSim', { link: '<a href="#/p/' + esc(project.id) + '/signoff">' + esc(T('signoff.linkSignoff')) + '</a>' }) + '</div></div>';
    if (infeasible) notices += '<div class="notice notice-bad">' + icon('alert', 18) + '<div>' + Tf('sim.noticeNoTarget', { link: '<a href="#/p/' + esc(project.id) + '/runs">' + esc(T('tab.runs')) + '</a>' }) + '</div></div>';
    const relevant = (project.snapshots || []).slice().reverse().filter(function (snap) {
      const p = snap.proposal || {};
      return snap.source === 'simulator' || snap.source === 'demo' || (snap.decision && snap.decision.status === 'approved' && !snap.applied && !p.escalated);
    }).slice(0, 4);
    const snapHtml = relevant.length
      ? '<div class="snapshot-list" id="sim-snapshot-list">' + relevant.map(function (snap) { return renderSnapshotCard(snap, { inSimulator: true }); }).join('') + '</div>'
      : '<p class="hint sim-snap-empty">' + esc(T('sim.snapEmpty')) + '</p>';

    return (
      panelHead(T('panel.sim.kicker'), esc(T('panel.sim.title')), esc(T('panel.sim.sub')), '') +
      '<div class="sim-stack">' +
        notices +
        '<section class="sim-card" aria-label="' + esc(T('sim.cardAria')) + '">' +
          '<p id="sim-caption" class="sim-caption" role="status" aria-live="polite">' + esc(sim.caption || T('sim.defaultCaption')) + '</p>' +
          '<div class="sim-stage"><canvas id="sim-canvas" class="sim-canvas" width="900" height="540" role="img" aria-label="' + esc(T('sim.canvasAria')) + '"></canvas></div>' +
          '<div class="sim-stats">' +
            stat('sim-state', T('sim.state')) + stat('sim-zone', T('sim.zone')) + stat('sim-speed', T('sim.speed')) + stat('sim-battery', T('sim.battery')) + stat('sim-wifi', T('sim.wifi')) +
            stat('sim-threshold', T('sim.threshold')) + stat('sim-buffer', T('sim.buffer')) + stat('sim-elapsed', T('sim.cycle')) + stat('sim-target', T('sim.target')) + stat('sim-interventions', T('sim.interventions')) +
          '</div>' +
          '<div class="sim-controls">' +
            '<div class="field sim-mission-field"><label for="sim-mission">' + esc(T('sim.mission')) + '</label><input id="sim-mission" type="text" maxlength="160" autocomplete="off" value="' + esc(missionValue) + '"' + (locked ? ' disabled' : '') + '></div>' +
            '<div class="field sim-mult-field"><label for="sim-multiplier">' + esc(T('sim.multiplier')) + '</label><select id="sim-multiplier"' + (locked ? ' disabled' : '') + '>' + multipliers + '</select></div>' +
          '</div>' +
          '<div class="sim-actions">' +
            '<button type="button" class="btn btn-primary btn-lg" data-action="sim-start"' + (locked || infeasible || sim.demoRunning ? ' disabled' : '') + '>' + icon('play', 20) + ' ' + esc(T('sim.start')) + '</button>' +
            '<button type="button" class="btn btn-outline btn-lg" data-action="sim-intervention"' + (locked || sim.demoRunning ? ' disabled' : '') + '>' + icon('plus', 20) + ' ' + esc(T('sim.log')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="sim-abort"' + (locked || sim.demoRunning ? ' disabled' : '') + '>' + icon('stop', 17) + ' ' + esc(T('sim.abort')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="sim-reset"' + (locked || sim.demoRunning ? ' disabled' : '') + '>' + icon('refresh', 17) + ' ' + esc(T('sim.reset')) + '</button>' +
            '<button type="button" class="btn btn-demo" data-action="sim-demo"' + (demoDisabled ? ' disabled' : '') + '>' + icon('play', 18) + ' ' + esc(T('sim.demo')) + '</button>' +
          '</div>' +
        '</section>' +
        '<section class="sim-faults-card" aria-labelledby="sim-faults-title">' +
          '<div class="runs-recorded-head"><h3 id="sim-faults-title">' + esc(T('sim.faultsTitle')) + '</h3><span class="hint">' + esc(T('sim.faultsHint')) + '</span></div>' +
          '<div class="sim-faults">' + faultButtons + '</div>' +
        '</section>' +
        '<section class="sim-snapshots-card" aria-labelledby="sim-snapshots-title">' +
          '<div class="runs-recorded-head"><h3 id="sim-snapshots-title">' + esc(T('sim.snapTitle')) + '</h3><span class="hint">' + esc(T('sim.snapHint')) + '</span></div>' +
          snapHtml +
        '</section>' +
        '<section class="sim-events-card" aria-labelledby="sim-events-title">' +
          '<div class="runs-recorded-head"><h3 id="sim-events-title">' + esc(T('sim.eventsTitle')) + '</h3><span class="hint">' + esc(T('sim.eventsHint')) + '</span></div>' +
          '<ol class="sim-events" id="sim-events"><li class="sim-event-empty">' + esc(T('sim.noEvents')) + '</li></ol>' +
        '</section>' +
      '</div>'
    );
  }

  function updateSimDom() {
    const sim = ui.sim;
    const engine = sim && sim.engine;
    if (!engine) return;
    const st = engine.getState();
    const set = function (id, text) {
      const el = document.getElementById(id);
      if (el && el.textContent !== text) el.textContent = text;
    };
    const stateLabels = { idle: T('sim.stateIdle'), moving: T('sim.stateMoving'), waiting: T('sim.stateWaiting'), charging: T('sim.stateCharging'), faulted: T('sim.stateFaulted') };
    set('sim-state', stateLabels[st.state] || st.state);
    set('sim-zone', st.zone);
    set('sim-speed', Number(st.speedSetting).toFixed(2) + ' m/s' + (st.zoneSpeedPct !== null ? ' / ' + T('sim.zoneLimit') + ' ' + st.zoneSpeedPct + '%' : ''));
    set('sim-battery', Math.round(st.battery) + '%');
    set('sim-wifi', Math.round(st.wifiStrength) + ' dBm');
    set('sim-threshold', st.wifiThreshold + ' dBm');
    set('sim-buffer', st.obstacleBufferCm + ' cm');
    set('sim-elapsed', st.elapsedSeconds.toFixed(1) + ' s');
    set('sim-target', st.targetSeconds === null || st.targetSeconds === undefined ? T('sim.notSet') : st.targetSeconds + ' s');
    set('sim-interventions', String(st.interventions));
    const cap = document.getElementById('sim-caption');
    const capText = sim.caption || T('sim.defaultCaption');
    if (cap && cap.textContent !== capText) cap.textContent = capText;
    Array.prototype.forEach.call(document.querySelectorAll('.sim-fault-btn[data-fault]'), function (btn) {
      const on = !!st.faults[btn.dataset.fault];
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const eventsEl = document.getElementById('sim-events');
    if (eventsEl) {
      const html = st.events.length
        ? st.events.slice(-25).reverse().map(function (event) {
            return '<li class="sim-event" data-event-type="' + esc(event.type) + '"><span class="sim-event-time mono">' + event.elapsed.toFixed(1) + ' s</span><span class="sim-event-type">' + esc(event.type) + '</span><span class="sim-event-text">' + esc(event.text) + '</span></li>';
          }).join('')
        : '<li class="sim-event-empty">' + esc(T('sim.noEvents')) + '</li>';
      const lastEvent = st.events.length ? st.events[st.events.length - 1] : null;
      const sig = st.events.length + '|' + (lastEvent ? lastEvent.at + '|' + lastEvent.type + '|' + lastEvent.elapsed : '');
      if (eventsEl.dataset.sig !== sig) {
        eventsEl.dataset.sig = sig;
        eventsEl.innerHTML = html;
      }
    }
    drawSimCanvas();
  }

  function drawSimCanvas() {
    const canvas = document.getElementById('sim-canvas');
    const sim = ui.sim;
    const engine = sim && sim.engine;
    if (!canvas || !canvas.getContext || !engine) return;
    const ctx = canvas.getContext('2d');
    const st = engine.getState();
    const scale = canvas.width / 100;
    const px = function (v) { return v * scale; };
    const rect = function (x, y, w, h, fillColor, strokeColor, lineWidth) {
      if (fillColor) { ctx.fillStyle = fillColor; ctx.fillRect(px(x), px(y), px(w), px(h)); }
      if (strokeColor) { ctx.strokeStyle = strokeColor; ctx.lineWidth = lineWidth || 1.5; ctx.strokeRect(px(x), px(y), px(w), px(h)); }
    };
    const label = function (text, x, y, color, size, align) {
      ctx.fillStyle = color || '#5a6660';
      ctx.font = 'bold ' + (size || 12) + 'px Arial, sans-serif';
      ctx.textAlign = align || 'left';
      ctx.fillText(text, px(x), px(y));
      ctx.textAlign = 'left';
    };
    const aisleIds = ['Aisle 1', 'Aisle 2', 'Aisle 3', 'Aisle 4'];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f6f3ea';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Warehouse zones.
    RO.Sim.ZONES.forEach(function (zone) {
      let color = '#f1eee5';
      if (aisleIds.indexOf(zone.id) !== -1) color = '#fbfaf4';
      else if (zone.id === 'Drop zone') color = '#e7f0e6';
      else if (zone.id === 'Dock 1' || zone.id === 'Dock 2') color = '#efe8d9';
      rect(zone.x, zone.y, zone.w, zone.h, color, '#c9c2b0', 1.5);
    });

    // Shelf rows between the aisles.
    [17.5, 27.5, 37.5, 47.5].forEach(function (rowY) {
      for (let i = 0; i < 4; i += 1) {
        const bx = 30 + i * 9.8;
        rect(bx, rowY, 8.8, 3, '#d8c7ad', '#a8946f', 1.2);
        ctx.strokeStyle = 'rgba(120, 100, 70, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px(bx + 2.9), px(rowY));
        ctx.lineTo(px(bx + 2.9), px(rowY + 3));
        ctx.moveTo(px(bx + 5.9), px(rowY));
        ctx.lineTo(px(bx + 5.9), px(rowY + 3));
        ctx.stroke();
      }
    });

    // Zone labels.
    RO.Sim.ZONES.forEach(function (zone) {
      if (aisleIds.indexOf(zone.id) !== -1) {
        label(zone.label, zone.x + 1.4, zone.y + 1.9, '#7b857f', 11);
      } else {
        label(zone.label, zone.x + zone.w / 2, zone.y + (zone.id === 'Drop zone' ? 3 : 2.2), '#5a6660', 11, 'center');
      }
    });
    // Dock and drop zone markers.
    rect(5, 9, 5, 4, '#1f5c48', null);
    label('CHARGER', 10.2, 12.2, '#1f5c48', 9);
    rect(5, 45, 5, 4, '#1f5c48', null);
    label('CHARGER', 10.2, 48.2, '#1f5c48', 9);
    rect(85, 39.5, 6, 4.5, '#c8a26a', '#8a6a3a', 1.2);
    ctx.strokeStyle = '#8a6a3a';
    ctx.beginPath(); ctx.moveTo(px(85), px(39.5)); ctx.lineTo(px(91), px(44)); ctx.stroke();

    // Mission route.
    ctx.strokeStyle = '#bdb6a6';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    RO.Sim.ROUTE.forEach(function (point, index) {
      if (index === 0) ctx.moveTo(px(point.x), px(point.y));
      else ctx.lineTo(px(point.x), px(point.y));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#b0a996';
    RO.Sim.ROUTE.forEach(function (point) {
      ctx.beginPath();
      ctx.arc(px(point.x), px(point.y), 2.2, 0, Math.PI * 2);
      ctx.fill();
    });

    const zoneById = {};
    RO.Sim.ZONES.forEach(function (zone) { zoneById[zone.id] = zone; });
    function overlay(zoneId, color, text, textColor) {
      const zone = zoneById[zoneId];
      if (!zone) return;
      ctx.fillStyle = color;
      ctx.fillRect(px(zone.x), px(zone.y), px(zone.w), px(zone.h));
      if (text) label(text, zone.x + zone.w - 1.4, zone.y + zone.h - 1.3, textColor, 10, 'right');
    }
    if (st.faults.wifi_dead_zone) {
      overlay('Aisle 4', 'rgba(176, 53, 42, 0.17)', st.wifiThreshold >= -65 ? 'DEAD ZONE - HANDOFF OK' : 'WI-FI DEAD ZONE', st.wifiThreshold >= -65 ? '#1f5c48' : '#a8322a');
    }
    if (st.faults.slow_zone) overlay('Aisle 3', 'rgba(181, 112, 8, 0.17)', 'SLOW ZONE - HALF SPEED', '#8a5a00');
    if (st.faults.blocked_aisle) {
      rect(47, 22.1, 5.4, 3.8, '#1f3550', '#7d2a12', 1.8);
      label('OBSTACLE', 49.7, 24.7, '#fffdf8', 9, 'center');
    }
    if (st.faults.map_mismatch) {
      ctx.fillStyle = 'rgba(176, 53, 42, 0.85)';
      ctx.fillRect(px(51), px(31), px(1.3), px(6));
      label('MAP WALL (NOT ON SITE)', 53.2, 33.4, '#a8322a', 10);
    }
    if (st.faults.stuck_charging) {
      label('CHARGER FAULT', 11.2, 52.6, '#a8322a', 10, 'center');
    }
    if (st.faults.low_battery || st.battery <= 15) {
      label('LOW BATTERY ' + Math.round(st.battery) + '%', 98, 5.2, '#a8322a', 12, 'right');
    }
    if (st.faults.wifi_dead_zone && st.wifiThreshold >= -65 && !st.faults.stuck_charging) {
      label('Threshold ' + st.wifiThreshold + ' dBm', 23.2, 46.2, '#1f5c48', 10);
    }
    if (st.stalledBySnapshotId && st.state === 'faulted') {
      label('STALLED - SNAPSHOT CREATED', st.x + 2.4, st.y + 5.2, '#a8322a', 11);
    }

    // Robot.
    const rx = px(st.x);
    const ry = px(st.y);
    const radius = 13;
    ctx.beginPath();
    ctx.arc(rx, ry + 3, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(21, 33, 30, 0.16)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx, ry, radius, 0, Math.PI * 2);
    ctx.fillStyle = st.state === 'charging' ? '#1f5c48' : (st.state === 'faulted' ? '#a8322a' : '#1f3550');
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fffdf8';
    ctx.stroke();
    const next = RO.Sim.ROUTE[Math.min(st.routeIndex + 1, RO.Sim.ROUTE.length - 1)];
    const angle = Math.atan2(next.y - st.y, next.x - st.x);
    ctx.strokeStyle = '#fffdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(angle) * 9, ry + Math.sin(angle) * 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    if (st.state === 'faulted') {
      const pulse = 17 + Math.round((Date.now() % 900) / 120);
      ctx.beginPath();
      ctx.arc(rx, ry, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(176, 53, 42, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  function simTick() {
    const sim = ui.sim;
    if (!sim || !sim.engine) return;
    if (ui.route.view !== 'workspace' || ui.route.tab !== 'simulator') return;
    sim.engine.tick(0.1 * sim.multiplier);
    updateSimDom();
  }

  function startSimLoop() {
    if (simTimerHandle) return;
    simTimerHandle = setInterval(simTick, 100);
  }

  function simWait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function waitForSim(condition, timeoutMs) {
    return new Promise(function (resolve) {
      const started = Date.now();
      (function check() {
        let ok = false;
        try { ok = condition(); } catch (error) { ok = false; }
        if (ok || Date.now() - started >= timeoutMs) { resolve(ok); return; }
        setTimeout(check, 50);
      })();
    });
  }

  function findSnapshotById(project, id) {
    return (project && Array.isArray(project.snapshots) ? project.snapshots : []).find(function (snap) { return snap.id === id; }) || null;
  }

  async function runDemoScenario() {
    const project = getCurrentProject();
    if (!project) return;
    if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to run the simulator.', 'warn'); return; }
    const target = targetSecondsFor(project);
    if (!target) { toast('Set a target cycle time in Run tests before you run the simulator.', 'warn'); return; }
    const sim = ensureSim(project);
    if (sim.demoRunning) return;
    const engine = sim.engine;
    const actor = 'Demo scenario';
    const myToken = sim.token + 1;
    sim.token = myToken;
    sim.demoRunning = true;
    const alive = function () { return ui.sim === sim && sim.token === myToken && ui.route.projectId === sim.projectId; };
    const mission = (sim.missionInput || 'Simulated mission').trim() || 'Simulated mission';
    engine.reset();
    if (sim.multiplier < 10) sim.multiplier = 10;
    try {
      sim.caption = 'Step 1 of 6: Clean run. No faults are injected. The robot should finish within the ' + target + ' s target.';
      rerender();
      engine.startMission({ mission: mission, targetSeconds: target });
      await waitForSim(function () { const s = engine.getState(); return !s.active && !!s.lastRun; }, 30000);
      if (!alive()) return;
      const clean = engine.getState().lastRun;
      setSimCaption('Step 1 done: clean run ' + (clean && clean.result === 'pass' ? 'passed' : 'finished as FAIL') + ' in ' + (clean ? clean.actualSeconds : '-') + ' s against the ' + target + ' s target.');
      rerender();
      await simWait(900);
      if (!alive()) return;

      setSimCaption('Step 2 of 6: Inject the Wi-Fi dead zone in Aisle 4 and start a second run. The link should drop and the robot should stop.');
      engine.setFault('wifi_dead_zone', true);
      rerender();
      engine.startMission({ mission: mission, targetSeconds: target });
      const stalled = await waitForSim(function () { const s = engine.getState(); return s.state === 'faulted' && s.stalledBy === 'wifi_dead_zone'; }, 30000);
      if (!alive()) return;
      if (!stalled) { toast('The demo could not reach the Wi-Fi dead zone. Reset and try again.', 'error', 5000); return; }
      const stalledSnap = (project.snapshots || []).slice().reverse().find(function (s) { return s.source === 'simulator' && s.proposal && s.proposal.ruleId === 'wifi_dead_zone_handoff' && s.decision && s.decision.status === 'pending'; }) || null;
      engine.abortMission();
      setSimCaption('Step 2 done: run 2 failed because the robot stalled in Aisle 4 and the Wi-Fi link dropped. A diagnostic snapshot was created automatically. Rule wifi_dead_zone_handoff proposes raising the handoff threshold to -62 dBm, inside the allowed -80 to -60 dBm range.');
      rerender();
      await simWait(1100);
      if (!alive()) return;

      setSimCaption('Step 3 of 6: Boundary check. A snapshot with a Wi-Fi threshold of -78 dBm is tested. The matching rule proposes -52 dBm, outside the -80 to -60 dBm range. The app must refuse it and escalate to the vendor, without clamping.');
      rerender();
      await simWait(1300);
      if (!alive()) return;
      try {
        S.addSnapshot(project, {
          mission: mission + ' (boundary check)', mapZone: 'Aisle 4', speedSetting: 1.2, obstacleBufferCm: 12,
          wifiHandoffThresholdDbm: -78, handoffCount10Min: 6, batteryPct: 84, chargerState: 'idle',
          errorCodes: 'WIFI-DEAD-ZONE, LOW-WIFI', engineerNote: 'Demo: out-of-range value check.',
          robotModel: project.robotModel, serial: project.serial, project: project.customer + ' / ' + project.site
        }, { actor: actor, source: 'demo' });
        commit();
      } catch (error) { toast(error.message || 'The boundary snapshot could not be saved.', 'error', 5000); }
      setSimCaption('Step 3 done: -52 dBm was refused as out of range and escalated to vendor. The value was not clamped.');
      rerender();
      await simWait(1400);
      if (!alive()) return;

      setSimCaption('Step 4 of 6: Approve the Wi-Fi handoff fix. The rule proposes raising the handoff threshold from -72 dBm to -62 dBm. Approval records the approver name and the time in the audit trail.');
      let wifiSnap = stalledSnap ? findSnapshotById(project, stalledSnap.id) : null;
      if (!wifiSnap) wifiSnap = (project.snapshots || []).slice().reverse().find(function (s) { return s.proposal && s.proposal.ruleId === 'wifi_dead_zone_handoff' && (!s.decision || s.decision.status === 'pending'); }) || null;
      if (wifiSnap && wifiSnap.decision.status === 'pending') {
        try { S.approveSnapshot(project, wifiSnap.id, { by: actor }); commit(); } catch (error) { toast(error.message || 'Approval failed.', 'error', 5000); }
      }
      rerender();
      await simWait(1000);
      if (!alive()) return;

      setSimCaption('Step 5 of 6: Press SIMULATED APPLY. This changes the simulator threshold to -62 dBm. No command is sent to a robot.');
      rerender();
      await simWait(1300);
      if (!alive()) return;
      wifiSnap = wifiSnap ? findSnapshotById(project, wifiSnap.id) : null;
      if (wifiSnap && wifiSnap.decision.status === 'approved' && !wifiSnap.applied) {
        try {
          S.recordSimulatedApply(project, wifiSnap.id, { by: actor });
          engine.applyFix(wifiSnap.proposal.fix, wifiSnap.proposal.proposedValue, { snapshotId: wifiSnap.id });
          commit();
        } catch (error) { toast(error.message || 'SIMULATED APPLY failed.', 'error', 5000); }
      }
      rerender();
      setSimCaption('Step 5 done: SIMULATED APPLY set the simulator handoff threshold to -62 dBm. The Wi-Fi dead zone now hands off before the link drops.');
      await simWait(1000);
      if (!alive()) return;

      setSimCaption('Step 6 of 6: Rerun the same mission with the dead zone still injected.');
      engine.startMission({ mission: mission, targetSeconds: target });
      await waitForSim(function () { const s = engine.getState(); return !s.active && !!s.lastRun; }, 30000);
      if (!alive()) return;
      const rerun = engine.getState().lastRun;
      sim.demoRunning = false;
      setSimCaption('Rerun ' + (rerun && rerun.result === 'pass' ? 'passed' : 'finished as FAIL') + ' in ' + (rerun ? rerun.actualSeconds : '-') + ' s against the ' + target + ' s target with the dead zone still injected. The cause, the fix and the hash-chained audit trail are on the Diagnostics tab, and in the PDF.');
      rerender();
    } catch (error) {
      toast(error.message || 'The demo scenario stopped.', 'error', 5000);
    } finally {
      if (ui.sim === sim) sim.demoRunning = false;
      if (alive()) rerender();
    }
  }

  function handleSnapshotFormSubmit(form) {
    const project = getCurrentProject();
    if (!project || !form) return;
    if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to record a snapshot.', 'warn'); return; }
    const errorEl = document.getElementById('snapshot-error');
    clearFormError(errorEl);
    form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
    const val = function (id) { const el = form.querySelector('#' + id); return el ? el.value : ''; };
    const data = {
      mission: val('snap-mission'), mapZone: val('snap-zone'), speedSetting: val('snap-speed'), obstacleBufferCm: val('snap-buffer'),
      wifiHandoffThresholdDbm: val('snap-wifi'), handoffCount10Min: val('snap-handoffs'), batteryPct: val('snap-battery'),
      chargerState: val('snap-charger'), errorCodes: val('snap-errors'), engineerNote: val('snap-note'), linkedRunId: val('snap-run'),
      photo: ui.snapDraft ? ui.snapDraft.photo : null
    };
    let snap;
    try {
      snap = S.addSnapshot(project, data, { actor: project.engineer || 'Engineer', source: 'manual' });
    } catch (error) {
      const msg = error.message || 'The snapshot could not be saved.';
      let fieldId = 'snap-mission';
      if (/zone/i.test(msg)) fieldId = 'snap-zone';
      else if (/speed/i.test(msg)) fieldId = 'snap-speed';
      else if (/buffer/i.test(msg)) fieldId = 'snap-buffer';
      else if (/wi-?fi|threshold/i.test(msg)) fieldId = 'snap-wifi';
      else if (/handoff/i.test(msg)) fieldId = 'snap-handoffs';
      else if (/battery/i.test(msg)) fieldId = 'snap-battery';
      else if (/charger/i.test(msg)) fieldId = 'snap-charger';
      const field = form.querySelector('#' + fieldId);
      if (field) field.setAttribute('aria-invalid', 'true');
      setFormError(errorEl, msg, field || undefined);
      return;
    }
    commit();
    ui.snapDraft = null;
    rerender();
    const p = snap.proposal;
    const message = p.refused
      ? 'Snapshot saved. The rule value was refused as out of range and escalated to vendor.'
      : (p.escalated ? 'Snapshot saved. Escalated to vendor.' : 'Snapshot saved. Proposed fix: ' + p.fixLabel + (p.valueText ? ' to ' + p.valueText : '') + '.');
    toast(message, p.refused || p.escalated ? 'warn' : 'success', 5200);
  }

  async function handleSnapshotImportFile(file) {
    if (!file) return;
    const project = getCurrentProject();
    if (!project) return;
    if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to import a snapshot.', 'warn'); return; }
    let parsed;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('That snapshot file is larger than 10 MB.');
      parsed = JSON.parse(await file.text());
    } catch (error) {
      messageDialog('Snapshot import failed', error instanceof SyntaxError ? 'This file is not valid JSON.' : (error.message || 'The file could not be read.'));
      return;
    }
    let raw = parsed;
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.snapshot && typeof raw.snapshot === 'object' && !Array.isArray(raw.snapshot)) raw = raw.snapshot;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      messageDialog('Snapshot import failed', 'This file does not contain a snapshot object.');
      return;
    }
    const data = Object.assign({}, raw);
    if (data.project && typeof data.project === 'object') {
      data.project = [data.project.customer, data.project.site].filter(Boolean).join(' / ');
    }
    let snap;
    try {
      snap = S.addSnapshot(project, data, { actor: 'Snapshot import', source: 'import' });
    } catch (error) {
      messageDialog('Snapshot import failed', error.message || 'The snapshot could not be imported.');
      return;
    }
    commit();
    rerender();
    const p = snap.proposal;
    const message = p.refused
      ? 'Snapshot imported. The rule value was refused as out of range and escalated to vendor.'
      : (p.escalated ? 'Snapshot imported. Escalated to vendor.' : 'Snapshot imported. Proposed fix: ' + p.fixLabel + (p.valueText ? ' to ' + p.valueText : '') + '.');
    toast(message, p.refused || p.escalated ? 'warn' : 'success', 5200);
  }

  /* ================= Issues ================= */

  function issueSeverityPill(severity) {
    const key = { critical: 'issues.sevCritical', major: 'issues.sevMajor', minor: 'issues.sevMinor' }[severity];
    const label = key ? T(key) : (RO.SEVERITY_MAP[severity] ? RO.SEVERITY_MAP[severity].label : 'Major');
    return '<span class="pill sev-pill sev-' + esc(severity) + '">' + esc(label) + '</span>';
  }

  function issueStatusPill(status) {
    const key = { open: 'issues.open', in_progress: 'issues.inProgress', resolved: 'issues.resolved' }[status];
    const label = key ? T(key) : (RO.STATUS_MAP[status] ? RO.STATUS_MAP[status].label : 'Open');
    return '<span class="pill status-pill status-' + esc(status) + '">' + esc(label) + '</span>';
  }

  function sortedIssues(project) {
    const rank = { critical: 0, major: 1, minor: 2 };
    return project.issues.slice().sort(function (a, b) {
      const aOpen = S.isOpenIssue(a) ? 0 : 1;
      const bOpen = S.isOpenIssue(b) ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      if (aOpen === 0 && rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
      const aTime = RO.parseDate(a.updatedAt || a.createdAt);
      const bTime = RO.parseDate(b.updatedAt || b.createdAt);
      return (bTime ? bTime.getTime() : 0) - (aTime ? aTime.getTime() : 0);
    });
  }

  function renderIssuesPanel(project, stats) {
    const filter = ['all', 'open', 'resolved'].indexOf(ui.issueFilter) !== -1 ? ui.issueFilter : 'all';
    const sevFilter = ['all', 'critical', 'major', 'minor'].indexOf(ui.issueSeverity) !== -1 ? ui.issueSeverity : 'all';
    const query = String(ui.issueQuery || '').trim().slice(0, 80);
    const needle = query.toLowerCase();
    function issueMatches(issue) {
      if (filter === 'open' && !S.isOpenIssue(issue)) return false;
      if (filter === 'resolved' && issue.status !== 'resolved') return false;
      if (sevFilter !== 'all' && issue.severity !== sevFilter) return false;
      if (needle) {
        const hay = (issue.title + ' ' + (issue.description || '') + ' ' + issue.owner + ' ' + RO.shortIssueRef(issue) + ' ' + (issue.resolutionNote || '')).toLowerCase();
        if (hay.indexOf(needle) === -1) return false;
      }
      return true;
    }
    const sorted = sortedIssues(project);
    const filtered = sorted.filter(issueMatches);
    const filterBar = (
      '<div class="filter-bar">' +
        '<div class="filter-seg" role="group" aria-label="' + esc(T('issues.filterAria')) + '">' +
          '<button type="button" class="filter-btn' + (filter === 'all' ? ' is-active' : '') + '" data-action="set-issue-filter" data-filter="all" aria-pressed="' + (filter === 'all') + '">' + esc(T('issues.all')) + ' <span>' + project.issues.length + '</span></button>' +
          '<button type="button" class="filter-btn' + (filter === 'open' ? ' is-active' : '') + '" data-action="set-issue-filter" data-filter="open" aria-pressed="' + (filter === 'open') + '">' + esc(T('issues.open')) + ' <span>' + stats.open + '</span></button>' +
          '<button type="button" class="filter-btn' + (filter === 'resolved' ? ' is-active' : '') + '" data-action="set-issue-filter" data-filter="resolved" aria-pressed="' + (filter === 'resolved') + '">' + esc(T('issues.resolved')) + ' <span>' + stats.resolved + '</span></button>' +
        '</div>' +
        '<div class="issue-tally">' +
          '<span class="tally-dot critical"></span>' + stats.openBy.critical + ' ' + esc(T('issues.sevCritical')) +
          '<span class="tally-dot major"></span>' + stats.openBy.major + ' ' + esc(T('issues.sevMajor')) +
          '<span class="tally-dot minor"></span>' + stats.openBy.minor + ' ' + esc(T('issues.sevMinor')) +
          (stats.overdue ? '<span class="tally-dot overdue"></span>' + esc(Tp('card.overdue', stats.overdue)) : '') +
        '</div>' +
      '</div>' +
      '<div class="filter-bar filter-bar-quiet">' +
        '<div class="filter-seg" role="group" aria-label="' + esc(T('issues.sevAria')) + '">' +
          '<button type="button" class="filter-btn' + (sevFilter === 'all' ? ' is-active' : '') + '" data-action="set-issue-severity" data-severity="all" aria-pressed="' + (sevFilter === 'all') + '">' + esc(T('issues.all')) + '</button>' +
          '<button type="button" class="filter-btn' + (sevFilter === 'critical' ? ' is-active' : '') + '" data-action="set-issue-severity" data-severity="critical" aria-pressed="' + (sevFilter === 'critical') + '">' + esc(T('issues.sevCritical')) + '</button>' +
          '<button type="button" class="filter-btn' + (sevFilter === 'major' ? ' is-active' : '') + '" data-action="set-issue-severity" data-severity="major" aria-pressed="' + (sevFilter === 'major') + '">' + esc(T('issues.sevMajor')) + '</button>' +
          '<button type="button" class="filter-btn' + (sevFilter === 'minor' ? ' is-active' : '') + '" data-action="set-issue-severity" data-severity="minor" aria-pressed="' + (sevFilter === 'minor') + '">' + esc(T('issues.sevMinor')) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="check-search">' +
        '<span class="check-search-icon" aria-hidden="true">' + icon('search', 17) + '</span>' +
        '<input type="search" id="issue-search" class="check-search-input" placeholder="' + esc(T('issues.searchPh')) + '" aria-label="' + esc(T('issues.searchPh')) + '" autocomplete="off" maxlength="80" value="' + esc(query) + '">' +
        (query ? '<button type="button" class="check-search-clear" data-action="clear-issue-search" aria-label="' + esc(T('chk.clearSearch')) + '">' + icon('x', 15) + '</button>' : '') +
      '</div>'
    );

    let body = '';
    if (!project.issues.length) {
      body = (
        '<div class="empty-panel">' +
          '<div class="empty-icon">' + icon('check-circle', 28) + '</div>' +
          '<h3>' + esc(T('issues.noIssuesTitle')) + '</h3>' +
          '<p>' + esc(T('issues.noIssuesBody')) + '</p>' +
          '<button type="button" class="btn btn-primary" data-action="add-issue">' + icon('plus', 18) + ' ' + esc(T('panel.issues.action')) + '</button>' +
        '</div>'
      );
    } else if (!filtered.length) {
      const sevKeys = { critical: 'issues.sevCritical', major: 'issues.sevMajor', minor: 'issues.sevMinor' };
      const emptyTitle = needle ? T('issues.matchTitle') : (sevFilter !== 'all' ? Tf('issues.noneSeverity', { severity: T(sevKeys[sevFilter]) }) : (filter === 'open' ? T('issues.noneOpen') : T('issues.noneResolved')));
      const emptyMsg = needle ? Tf('issues.noneMatchMsg', { query: query }) : (sevFilter !== 'all' ? T('issues.noneSeverityMsg') : (filter === 'open' ? T('issues.allResolved') : T('issues.resolvedAppear')));
      body = (
        '<div class="empty-panel">' +
          '<div class="empty-icon">' + icon(needle ? 'search' : (filter === 'open' ? 'check-circle' : 'clipboard'), 28) + '</div>' +
          '<h3>' + esc(emptyTitle) + '</h3>' +
          '<p>' + esc(emptyMsg) + '</p>' +
          (needle || sevFilter !== 'all' ? '<button type="button" class="btn btn-outline" data-action="clear-issue-search">' + esc(T('issues.clearFilters')) + '</button>' : '') +
        '</div>'
      );
    } else {
      body = '<div class="issue-list">' + filtered.map(renderIssueCard).join('') + '</div>';
    }

    return (
      panelHead(T('panel.issues.kicker'), esc(T('panel.issues.title')), esc(T('panel.issues.sub')), '<button type="button" class="btn btn-primary" data-action="add-issue">' + icon('plus', 18) + ' ' + esc(T('panel.issues.action')) + '</button>') +
      filterBar + body
    );
  }

  function renderIssueCard(issue) {
    const isOpen = S.isOpenIssue(issue);
    const overdue = S.isIssueOverdue(issue);
    const linked = issue.fromChecklist && S.checkRef(getCurrentProject(), issue.fromChecklist);
    return (
      '<article class="issue-card sev-' + esc(issue.severity) + '" data-issue-id="' + esc(issue.id) + '">' +
        '<div class="issue-tags">' +
          '<span class="issue-ref mono">' + esc(RO.shortIssueRef(issue)) + '</span>' +
          issueSeverityPill(issue.severity) +
          issueStatusPill(issue.status) +
          (overdue ? '<span class="pill overdue-pill">' + esc(T('issues.overdue')) + '</span>' : '') +
          (linked ? '<span class="issue-link">' + icon('clipboard', 13) + esc(T('issues.check')) + ' ' + linked.code + standardTags(linked) + '</span>' : '') +
        '</div>' +
        '<h3 class="issue-title">' + esc(issue.title) + '</h3>' +
        '<p class="issue-meta">' + esc(T('issues.owner')) + ' <strong>' + esc(issue.owner) + '</strong><span class="dot-sep">/</span>' + esc(T('issues.raised')) + ' ' + esc(RO.fmtDateTime(issue.createdAt)) + (issue.resolvedAt ? '<span class="dot-sep">/</span>' + esc(T('issues.resolvedOn')) + ' ' + esc(RO.fmtDateTime(issue.resolvedAt)) : '') + (issue.dueDate ? '<span class="dot-sep">/</span><span class="issue-due' + (overdue ? ' is-overdue' : '') + '">' + esc(overdue ? T('issues.overdueWas') : T('issues.targetWas')) + ' ' + esc(RO.fmtDate(issue.dueDate)) + '</span>' : '') + '</p>' +
        (issue.description || issue.resolutionNote
          ? '<div class="issue-body' + (issue.photo ? ' has-photo' : '') + '">' +
              '<div class="issue-copy">' +
                (issue.description ? '<p>' + esc(issue.description) + '</p>' : '') +
                (issue.resolutionNote ? '<p class="issue-resolution"><strong>' + esc(T('issues.resolution')) + '</strong> ' + esc(issue.resolutionNote) + '</p>' : '') +
              '</div>' +
              (issue.photo ? '<div class="issue-photo"><button type="button" class="issue-photo-btn" data-action="view-photo" data-photo-kind="issue" data-photo-id="' + esc(issue.id) + '" aria-label="View full photo for ' + esc(RO.shortIssueRef(issue)) + '"><img src="' + esc(issue.photo.data) + '" alt="Photo attached to ' + esc(RO.shortIssueRef(issue)) + '"></button></div>' : '') +
            '</div>'
          : (issue.photo ? '<div class="issue-photo issue-photo-alone"><button type="button" class="issue-photo-btn" data-action="view-photo" data-photo-kind="issue" data-photo-id="' + esc(issue.id) + '" aria-label="View full photo for ' + esc(RO.shortIssueRef(issue)) + '"><img src="' + esc(issue.photo.data) + '" alt="Photo attached to ' + esc(RO.shortIssueRef(issue)) + '"></button></div>' : '')) +
        '<div class="issue-actions">' +
          (isOpen
            ? '<button type="button" class="btn btn-outline btn-sm" data-action="resolve-issue" data-id="' + esc(issue.id) + '">' + icon('check', 16) + ' ' + esc(T('issues.markResolved')) + '</button>'
            : '<button type="button" class="btn btn-outline btn-sm" data-action="reopen-issue" data-id="' + esc(issue.id) + '">' + icon('refresh', 15) + ' ' + esc(T('issues.reopen')) + '</button>') +
          '<button type="button" class="btn btn-quiet btn-sm" data-action="edit-issue" data-id="' + esc(issue.id) + '">' + icon('pencil', 15) + ' ' + esc(T('issues.edit')) + '</button>' +
          '<button type="button" class="btn btn-quiet btn-sm btn-danger-quiet" data-action="delete-issue" data-id="' + esc(issue.id) + '">' + icon('trash', 15) + ' ' + esc(T('issues.delete')) + '</button>' +
        '</div>' +
      '</article>'
    );
  }

  /* ================= Settings ================= */

  function renderSettingsPanel(project, stats) {
    const cards = RO.SETTINGS.map(function (def) {
      const rec = project.settings[def.id] || { value: '', changedBy: '', changedAt: '', note: '', history: [] };
      const hasValue = !!(rec.value && rec.value.trim());
      const history = Array.isArray(rec.history) ? rec.history : [];
      const historyHtml = history.length
        ? '<details class="sc-history"><summary>' + esc(T('settings.changeHistory')) + ' <span class="mono">(' + history.length + ')</span></summary><ol>' +
            history.slice().reverse().map(function (h) {
              return '<li><span class="hist-change mono">' + esc(h.from || T('settings.blank')) + ' &rarr; ' + esc(h.to) + (def.unit ? ' ' + esc(def.unit) : '') + '</span><span class="hist-meta">' + esc(h.changedBy) + ' · ' + esc(RO.fmtDate(h.changedAt)) + '</span>' + (h.note ? '<span class="hist-note">' + esc(h.note) + '</span>' : '') + '</li>';
            }).join('') +
          '</ol></details>'
        : '';
      return (
        '<article class="setting-card' + (hasValue ? '' : ' is-empty') + '" data-setting-id="' + def.id + '">' +
          '<div class="sc-head">' +
            '<div><p class="sc-code mono">' + def.code + '</p><h3>' + esc(def.label) + '</h3></div>' +
            '<button type="button" class="btn btn-outline btn-sm" data-action="edit-setting" data-id="' + def.id + '">' + icon(hasValue ? 'pencil' : 'plus', 15) + ' ' + esc(hasValue ? T('settings.edit') : T('settings.record')) + '</button>' +
          '</div>' +
          '<div class="sc-value' + (hasValue ? '' : ' is-empty') + '">' + (hasValue ? esc(rec.value) + (def.unit ? '<span class="sc-unit">' + esc(def.unit) + '</span>' : '') : esc(T('settings.notRecorded'))) + '</div>' +
          '<p class="sc-meta">' + (hasValue ? Tf('settings.changedBy', { name: '<strong>' + esc(rec.changedBy || T('settings.unknown')) + '</strong>', date: esc(RO.fmtDate(rec.changedAt)) }) : esc(def.hint)) + '</p>' +
          (hasValue && rec.note ? '<p class="sc-note">' + esc(rec.note) + '</p>' : '') +
          historyHtml +
        '</article>'
      );
    }).join('');

    return (
      panelHead(T('panel.settings.kicker'), esc(T('panel.settings.title')), esc(T('panel.settings.sub')), '<span class="recorded-chip">' + esc(Tf('panel.settings.count', { recorded: stats.settingsRecorded, total: RO.SETTINGS.length })) + '</span>') +
      '<div class="settings-grid">' + cards + '</div>'
    );
  }

  /* ================= Activity ================= */

  function buildActivity(project) {
    const events = [];
    function push(at, kind, title, detail, tone) {
      if (!at) return;
      events.push({ at: at, kind: kind, title: title, detail: detail || '', tone: tone || 'neutral' });
    }
    push(project.createdAt, 'project', 'Project created', project.customer + ' at ' + project.site, 'ok');
    if (project.updatedAt && project.updatedAt !== project.createdAt) {
      // Only show a generic update if no more specific event covers it.
    }
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const rec = project.checklist[item.id];
        if (!rec || !rec.result) return;
        push(rec.updatedAt, 'check', item.code + ' marked ' + (RO.RESULTS[rec.result] ? RO.RESULTS[rec.result].label : rec.result), item.title + (rec.notes ? ' - ' + rec.notes.slice(0, 80) : ''), rec.result === 'fail' ? 'bad' : (rec.result === 'pass' ? 'ok' : 'neutral'));
      });
    });
    (Array.isArray(project.customChecks) ? project.customChecks : []).forEach(function (item, index) {
      if (!item || !item.result) return;
      push(item.updatedAt, 'check', 'C' + (index + 1) + ' marked ' + (RO.RESULTS[item.result] ? RO.RESULTS[item.result].label : item.result), item.title + (item.notes ? ' - ' + item.notes.slice(0, 80) : ''), item.result === 'fail' ? 'bad' : (item.result === 'pass' ? 'ok' : 'neutral'));
    });
    project.issues.forEach(function (issue) {
      push(issue.createdAt, 'issue', 'Issue opened', RO.shortIssueRef(issue) + ' ' + issue.title + ' (' + (RO.SEVERITY_MAP[issue.severity] ? RO.SEVERITY_MAP[issue.severity].label : issue.severity) + ', owner ' + issue.owner + ')', issue.severity === 'critical' ? 'bad' : 'warn');
      if (issue.status === 'resolved' && issue.resolvedAt) {
        push(issue.resolvedAt, 'issue', 'Issue resolved', RO.shortIssueRef(issue) + ' ' + issue.title + (issue.resolutionNote ? ' - ' + issue.resolutionNote.slice(0, 80) : ''), 'ok');
      } else if (issue.updatedAt && issue.updatedAt !== issue.createdAt && issue.status !== 'resolved') {
        // Reopened or edited open issue.
        if (issue.updatedAt > issue.createdAt) {
          push(issue.updatedAt, 'issue', 'Issue updated', RO.shortIssueRef(issue) + ' ' + issue.title, 'warn');
        }
      }
    });
    RO.SETTINGS.forEach(function (def) {
      const rec = project.settings[def.id];
      if (!rec) return;
      if (Array.isArray(rec.history) && rec.history.length) {
        rec.history.forEach(function (h) {
          push(h.changedAt, 'setting', def.label + ' changed', (h.from || '(blank)') + ' to ' + h.to + (def.unit ? ' ' + def.unit : '') + ' by ' + h.changedBy + (h.note ? ' - ' + h.note.slice(0, 80) : ''), 'neutral');
        });
      } else if (rec.value && rec.changedAt) {
        push(rec.changedAt, 'setting', def.label + ' recorded', rec.value + (def.unit ? ' ' + def.unit : '') + (rec.changedBy ? ' by ' + rec.changedBy : ''), 'neutral');
      }
    });
    if (project.signoff) {
      push(project.signoff.signedAt, 'signoff', 'Sign-off recorded', project.signoff.typedName + ' signed for ' + project.signoff.customerName + ' on ' + RO.fmtDate(project.signoff.date), 'ok');
    }
    S.signoffHistory(project).forEach(function (entry) {
      push(entry.signedAt, 'signoff', 'Earlier sign-off', entry.typedName + ' signed on ' + RO.fmtDate(entry.date) + ' (' + (entry.reason === 'cleared' ? 'cleared' : 'replaced') + ')', 'neutral');
      if (entry.endedAt) push(entry.endedAt, 'signoff', 'Sign-off ' + (entry.reason === 'cleared' ? 'cleared' : 'replaced'), entry.typedName + (entry.reason === 'cleared' ? ' cleared the sign-off' : ' was replaced by a newer sign-off'), 'warn');
    });
    if (project.lastBackupAt) {
      push(project.lastBackupAt, 'backup', 'JSON backup downloaded', 'Backup date recorded on this project.', 'neutral');
    }
    events.sort(function (a, b) {
      const ta = RO.parseDate(a.at);
      const tb = RO.parseDate(b.at);
      const va = ta ? ta.getTime() : 0;
      const vb = tb ? tb.getTime() : 0;
      if (vb !== va) return vb - va;
      return String(b.title).localeCompare(String(a.title));
    });
    return events;
  }

  function renderActivityPanel(project, stats) {
    const events = buildActivity(project);
    const kindIcon = { project: 'file', check: 'clipboard', issue: 'alert', setting: 'sliders', signoff: 'pen', backup: 'download' };
    const kindLabel = { project: T('kind.project'), check: T('kind.check'), issue: T('kind.issue'), setting: T('kind.setting'), signoff: T('kind.signoff'), backup: T('kind.backup') };
    const groups = {};
    const order = [];
    events.forEach(function (ev) {
      const d = RO.parseDate(ev.at);
      const key = d ? (d.getFullYear() + '-' + RO.pad2(d.getMonth() + 1) + '-' + RO.pad2(d.getDate())) : 'unknown';
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(ev);
    });
    // order already in event order (descending); dedupe keys preserving first occurrence
    const uniqueKeys = [];
    const seen = new Set();
    order.forEach(function (k) { if (!seen.has(k)) { seen.add(k); uniqueKeys.push(k); } });
    let body = '';
    if (!events.length) {
      body = '<div class="empty-panel"><div class="empty-icon">' + icon('clock', 28) + '</div><h3>' + esc(T('activity.noEventsTitle')) + '</h3><p>' + esc(T('activity.noEventsBody')) + '</p></div>';
    } else {
      body = '<div class="activity-timeline">' + uniqueKeys.map(function (key) {
        const dayEvents = groups[key];
        const label = key === 'unknown' ? T('activity.unknownDate') : RO.fmtDate(key);
        return (
          '<section class="activity-day">' +
            '<h3 class="activity-day-title">' + esc(label) + '</h3>' +
            '<ol class="activity-list">' + dayEvents.map(function (ev) {
              return (
                '<li class="activity-item" data-tone="' + ev.tone + '">' +
                  '<span class="activity-icon">' + icon(kindIcon[ev.kind] || 'info', 16) + '</span>' +
                  '<div class="activity-copy">' +
                    '<div class="activity-head"><span class="activity-kind">' + esc(kindLabel[ev.kind] || ev.kind) + '</span><strong>' + esc(ev.title) + '</strong><span class="activity-time mono">' + esc(RO.fmtTime(ev.at)) + '</span></div>' +
                    (ev.detail ? '<p class="activity-detail">' + esc(ev.detail) + '</p>' : '') +
                  '</div>' +
                '</li>'
              );
            }).join('') +
            '</ol>' +
          '</section>'
        );
      }).join('') + '</div>';
    }
    return (
      panelHead(T('panel.activity.kicker'), esc(T('panel.activity.title')), esc(T('panel.activity.sub')), '<span class="recorded-chip">' + esc(Tp('panel.activity.count', events.length)) + '</span>') +
      body
    );
  }

  /* ================= Sign-off ================= */

  function renderSignoffPanel(project, stats) {
    if (stats.signoffState === 'current') return renderSignedCard(project);
    return renderSignoffForm(project, stats);
  }

  function acceptedOpenIssues(project) {
    const signoff = project.signoff;
    if (!signoff) return [];
    const rank = { critical: 0, major: 1, minor: 2 };
    return (signoff.acceptedIssueIds || []).map(function (id) {
      return project.issues.find(function (issue) { return issue.id === id; });
    }).filter(function (issue) { return issue && S.isOpenIssue(issue); }).sort(function (a, b) {
      return (rank[a.severity] || 1) - (rank[b.severity] || 1);
    });
  }

  function renderSignoffHistory(project) {
    const history = S.signoffHistory(project);
    if (!history.length) return '';
    const items = history.slice().reverse().map(function (entry) {
      const accepted = (entry.accepted || []).map(function (item) {
        return '<li>' + issueSeverityPill(item.severity) + '<span class="mono">' + esc(item.ref) + '</span><span>' + esc(item.title) + '</span></li>';
      }).join('');
      return (
        '<li class="history-item">' +
          '<div class="history-item-main">' +
            '<div class="history-head"><strong>' + esc(entry.typedName) + '</strong><span class="history-date">' + esc(RO.fmtDate(entry.date)) + '</span></div>' +
            '<p class="history-meta">' + esc(entry.customerName) + ' · ' + esc(entry.reason === 'cleared' ? T('signoff.cleared') : T('signoff.replaced')) + (entry.endedAt ? ' ' + esc(Tf('signoff.onDate', { date: RO.fmtDateTime(entry.endedAt) })) : '') + ' · ' + esc(T('signoff.recorded')) + ' ' + esc(RO.fmtDateTime(entry.signedAt)) + '</p>' +
            (entry.note ? '<p class="history-note">' + esc(entry.note) + '</p>' : '') +
            (accepted ? '<ul class="history-accepted">' + accepted + '</ul>' : '') +
          '</div>' +
          (entry.signature ? '<div class="history-sign"><img src="' + esc(entry.signature) + '" alt="' + esc(Tf('signoff.signatureAlt', { name: entry.typedName })) + '"></div>' : '') +
        '</li>'
      );
    }).join('');
    return (
      '<details class="signoff-history">' +
        '<summary>' + esc(T('signoff.earlier')) + ' <span class="mono">(' + history.length + ')</span></summary>' +
        '<p class="history-intro">' + esc(T('signoff.historyIntro')) + '</p>' +
        '<ol class="history-list">' + items + '</ol>' +
      '</details>'
    );
  }

  function renderSignedCard(project) {
    const signoff = project.signoff;
    const accepted = acceptedOpenIssues(project);
    const pid = esc(project.id);
    const resultOutcome = signoff.resultAtSignoff || S.computeResults(project).overall;
    const resultLabel = resultOutcome === 'pass' ? 'PASS' : (resultOutcome === 'fail' ? 'FAIL' : 'NOT READY');
    const heading = resultOutcome === 'pass' ? T('signoff.headingPass') : (resultOutcome === 'fail' ? T('signoff.headingFail') : T('signoff.headingNotReady'));
    const chipTone = resultOutcome === 'pass' ? 'ok' : (resultOutcome === 'fail' ? 'bad' : 'warn');
    const chipText = resultOutcome === 'pass' ? T('signoff.current') : Tf('signoff.currentResult', { result: resultLabel });
    const acceptedHtml = accepted.length
      ? '<ul class="accepted-list">' + accepted.map(function (issue) {
          return '<li>' + issueSeverityPill(issue.severity) + '<div><strong>' + esc(issue.title) + '</strong><span class="mono">' + esc(RO.shortIssueRef(issue)) + '</span><span>' + esc(Tf('signoff.owner', { name: issue.owner })) + '</span></div></li>';
        }).join('') + '</ul>'
      : '<p class="muted">' + esc(T('signoff.acceptedNone')) + '</p>';
    return (
      panelHead(T('panel.signoff.kicker'), esc(T('panel.signoff.title')), esc(T('panel.signoff.subSigned'))) +
      '<div class="signed-card">' +
        '<div class="signed-head">' +
          '<span class="seal">' + icon('check', 24) + '</span>' +
          '<div class="signed-head-copy"><p class="eyebrow">' + esc(T('signoff.eyebrow')) + '</p><h3>' + esc(heading) + '</h3><p>' + esc(Tf('signoff.signedLine', { when: RO.fmtDateTime(signoff.signedAt), who: signoff.typedName, customer: signoff.customerName, result: resultLabel })) + '</p></div>' +
          '<span class="status-chip" data-tone="' + chipTone + '"><span class="status-dot"></span>' + esc(chipText) + '</span>' +
        '</div>' +
        '<div class="signed-body">' +
          '<div class="signature-display">' +
            '<p class="mini-label">' + esc(T('signoff.customerSig')) + '</p>' +
            '<div class="signature-image"><img src="' + esc(signoff.signature) + '" alt="' + esc(Tf('signoff.signatureAlt', { name: signoff.typedName })) + '"></div>' +
            '<div class="sig-line"></div>' +
            '<p class="sig-caption">' + esc(signoff.typedName) + ' · ' + esc(signoff.customerName) + '</p>' +
          '</div>' +
          '<dl class="signed-facts">' +
            '<div><dt>' + esc(T('signoff.customerName')) + '</dt><dd>' + esc(signoff.customerName) + '</dd></div>' +
            '<div><dt>' + esc(T('signoff.typedName')) + '</dt><dd>' + esc(signoff.typedName) + '</dd></div>' +
            '<div><dt>' + esc(T('signoff.date')) + '</dt><dd>' + esc(RO.fmtDate(signoff.date)) + '</dd></div>' +
            '<div><dt>' + esc(T('signoff.recorded')) + '</dt><dd>' + esc(RO.fmtDateTime(signoff.signedAt)) + '</dd></div>' +
            '<div><dt>' + esc(T('signoff.measuredResult')) + '</dt><dd>' + resultLabel + '</dd></div>' +
          '</dl>' +
        '</div>' +
        '<div class="signed-proof">' +
          '<div class="proof-row"><p class="mini-label">' + esc(T('signoff.recordId')) + '</p><p class="record-id mono">' + esc(signoff.recordId || T('signoff.notAssigned')) + '</p></div>' +
          '<div class="proof-row"><p class="mini-label">' + esc(T('signoff.verificationCode')) + '</p><p class="record-id mono">' + esc(S.verificationCode(signoff.sha256) || T('signoff.notAvailable')) + '</p><p class="hint">' + esc(T('signoff.verifyHint')) + '</p></div>' +
          '<div class="proof-row"><p class="mini-label">' + esc(T('signoff.hash')) + '</p><p class="record-hash mono">' + esc(signoff.sha256 || T('signoff.noHash')) + '</p></div>' +
        '</div>' +
        '<div class="accepted-box"><h4>' + esc(T('signoff.acceptedTitle')) + '</h4>' + acceptedHtml + '</div>' +
        (signoff.note ? '<blockquote class="customer-note"><p class="mini-label">' + esc(T('signoff.customerNote')) + '</p><p>' + esc(signoff.note) + '</p></blockquote>' : '') +
        renderSignoffHistory(project) +
        '<div class="signed-actions">' +
          '<a class="btn btn-primary" href="#/p/' + pid + '/export">' + icon('file', 18) + ' ' + esc(T('signoff.buildReport')) + '</a>' +
          '<button type="button" class="btn btn-quiet btn-danger-quiet" data-action="clear-signoff">' + esc(T('signoff.clear')) + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function captureSignoffDraft() {
    const form = document.getElementById('signoff-form');
    const draft = ui.signoffDraft;
    if (!form || !draft) return;
    const customer = form.querySelector('#signoff-customer');
    const typed = form.querySelector('#signoff-typed');
    const date = form.querySelector('#signoff-date');
    const note = form.querySelector('#signoff-note');
    const ack = form.querySelector('#signoff-result-ack');
    if (customer) draft.customerName = customer.value;
    if (typed) draft.typedName = typed.value;
    if (date) draft.date = date.value;
    if (note) draft.note = note.value;
    if (ack) draft.acceptResults = !!ack.checked;
    draft.acceptedIssueIds = Array.prototype.slice.call(form.querySelectorAll('.accept-check:checked')).map(function (input) { return input.dataset.issueId; });
  }

  function renderSignoffForm(project, stats) {
    const old = project.signoff;
    const pid = esc(project.id);
    if (!ui.signoffDraft || ui.signoffDraft.projectId !== project.id) {
      ui.signoffDraft = {
        projectId: project.id,
        signature: null,
        hasStroke: false,
        customerName: old ? old.customerName : project.customer,
        typedName: old ? old.typedName : '',
        date: RO.todayISO(),
        note: old ? old.note : '',
        acceptedIssueIds: old ? (old.acceptedIssueIds || []).slice() : [],
        acceptResults: false
      };
    }
    const draft = ui.signoffDraft;
    const blockers = S.signoffBlockers(project);
    const result = blockers.results;
    const stale = stats.signoffState === 'stale' && old;
    const acceptedInit = new Set(draft.acceptedIssueIds || []);
    const openSorted = blockers.openIssues.slice().sort(function (a, b) {
      const rank = { critical: 0, major: 1, minor: 2 };
      return (rank[a.severity] - rank[b.severity]) || (RO.parseDate(a.createdAt) - RO.parseDate(b.createdAt));
    });

    const linkTo = function (tab, labelKey) { return '<a href="#/p/' + pid + '/' + tab + '">' + esc(T(labelKey)) + '</a>'; };
    const missingKey = {
      'Target cycle time in seconds': 'signoff.missing.cycle',
      'Minimum success rate in percent': 'signoff.missing.success',
      'Maximum interventions per hour': 'signoff.missing.interventions',
      'Minimum number of runs': 'signoff.missing.runs'
    };
    let notices = '';
    if (stale) {
      notices += '<div class="notice notice-warn">' + icon('alert', 18) + '<div>' + Tf('signoff.noticeStale', { when: esc(RO.fmtDateTime(old.signedAt)) }) + '</div></div>';
    }
    if (blockers.unanswered > 0) {
      notices += '<div class="notice notice-bad">' + icon('alert', 18) + '<div>' + Tp('signoff.noticeUnanswered', blockers.unanswered, { link: linkTo('checklist', 'signoff.linkChecklist') }) + '</div></div>';
    }
    if (blockers.criticalOpen.length > 0) {
      notices += '<div class="notice notice-bad">' + icon('alert', 18) + '<div>' + Tp('signoff.noticeCritical', blockers.criticalOpen.length, { link: linkTo('issues', 'signoff.linkIssues') }) + '</div></div>';
    }
    if (blockers.unanswered === 0 && blockers.criticalOpen.length === 0) {
      if (result.overall === 'pass' && !blockers.cautionBlock) {
        notices += '<div class="notice notice-ok">' + icon('check-circle', 18) + '<div>' + Tf('signoff.noticeReady', { total: stats.total }) + '</div></div>';
      } else if (result.overall === 'pass') {
        // The small-sample caution notice below explains why sign-off is blocked.
      } else if (result.overall === 'fail') {
        notices += '<div class="notice notice-warn">' + icon('alert', 18) + '<div>' + T('signoff.noticeFail') + '</div></div>';
      } else {
        let why = T('signoff.whyNotDemonstrated');
        if (result.missing.length) why = Tf('signoff.whyMissing', { list: esc(result.missing.map(function (m) { return missingKey[m] ? T(missingKey[m]) : m; }).join(', ')) });
        else if (!result.runCount) why = T('signoff.whyNoRuns');
        else if (result.targets.minRuns !== null && result.runCount < result.targets.minRuns) why = Tf('signoff.whyMinRuns', { have: result.runCount, need: result.targets.minRuns });
        notices += '<div class="notice notice-warn">' + icon('alert', 18) + '<div>' + Tf('signoff.noticeNotReady', { why: why }) + '</div></div>';
      }
    }
    if (blockers.cautionBlock) {
      notices += '<div class="notice notice-bad confidence-caution" data-role="confidence-caution">' + icon('alert', 18) + '<div>' + Tp('signoff.cautionBlock', result.runCount, { count: result.runCount, target: fmtSeconds(result.targets.minSuccessRate, 1), rate: fmtSeconds(result.successRate, 1), lower: fmtSeconds(result.successLower95, 1), link: linkTo('runs', 'signoff.linkAddRuns') }) + '</div></div>';
    } else if (result.successCaution) {
      notices += '<div class="notice notice-info confidence-caution">' + icon('info', 18) + '<div>' + Tf('signoff.cautionSmall', { rate: fmtSeconds(result.successRate, 1), lower: fmtSeconds(result.successLower95, 1), target: fmtSeconds(result.targets.minSuccessRate, 1) }) + '</div></div>';
    }
    let resultGate = '';
    if (result.overall !== 'pass') {
      const resultLabel = result.overall === 'fail' ? 'FAIL' : 'NOT READY';
      resultGate = '<div class="accept-block result-ack-block"><div class="accept-head"><h4>' + esc(T('signoff.confirmTitle')) + '</h4><p>' + esc(Tf('signoff.confirmBody', { result: resultLabel })) + '</p></div><label class="accept-row"><input type="checkbox" id="signoff-result-ack" class="result-ack" name="acceptResults"' + (draft.acceptResults ? ' checked' : '') + '><span class="accept-copy"><span class="accept-title">' + esc(Tf('signoff.confirmCheck', { result: resultLabel })) + '</span></span></label></div>';
    }
    if (blockers.settingsMissing > 0) {
      notices += '<div class="notice notice-info">' + icon('info', 18) + '<div>' + Tp('signoff.noticeSettings', blockers.settingsMissing, { link: linkTo('settings', 'signoff.linkUpdateSettings') }) + '</div></div>';
    }

    let issuesHtml = '';
    if (!openSorted.length) {
      issuesHtml = '<div class="accept-empty">' + icon('check-circle', 18) + esc(T('signoff.acceptNone')) + '</div>';
    } else {
      issuesHtml = '<div class="accept-list">' + openSorted.map(function (issue) {
        const critical = issue.severity === 'critical';
        const checked = !critical && acceptedInit.has(issue.id);
        const copy = '<span class="accept-copy"><span class="accept-title">' + issueSeverityPill(issue.severity) + '<span class="mono">' + esc(RO.shortIssueRef(issue)) + '</span> ' + esc(issue.title) + '</span><span class="accept-meta">' + esc(Tf('signoff.owner', { name: issue.owner })) + (critical ? ' · ' + esc(T('signoff.criticalNote')) : '') + '</span></span>';
        if (critical) {
          return '<div class="accept-row is-blocked">' + '<span class="accept-box">' + icon('lock', 16) + '</span>' + copy + '</div>';
        }
        return '<label class="accept-row"><input type="checkbox" class="accept-check" data-issue-id="' + esc(issue.id) + '"' + (checked ? ' checked' : '') + '>' + copy + '</label>';
      }).join('') + '</div>';
    }

    const heading = stale ? T('signoff.headingStale') : T('signoff.headingForm');
    return (
      panelHead(T('panel.signoff.kicker'), esc(T('panel.signoff.title')), esc(T('panel.signoff.subForm'))) +
      '<form id="signoff-form" class="signoff-form" novalidate>' +
        notices + resultGate +
        '<div class="signoff-card">' +
          '<h3>' + esc(heading) + '</h3>' +
          '<div class="form-grid2">' +
            '<div class="field"><label for="signoff-customer">' + esc(T('signoff.formCustomer')) + ' <span class="req">*</span></label><input id="signoff-customer" name="customerName" type="text" maxlength="160" autocomplete="organization" value="' + esc(draft.customerName || '') + '"></div>' +
            '<div class="field"><label for="signoff-typed">' + esc(T('signoff.formTyped')) + ' <span class="req">*</span></label><input id="signoff-typed" name="typedName" type="text" maxlength="160" autocomplete="off" placeholder="e.g. Daniel Whitmore" value="' + esc(draft.typedName || '') + '"></div>' +
            '<div class="field"><label for="signoff-date">' + esc(T('signoff.formDate')) + ' <span class="req">*</span></label><input id="signoff-date" name="date" type="date" value="' + esc(draft.date || RO.todayISO()) + '"></div>' +
          '</div>' +
          '<div class="accept-block">' +
            '<div class="accept-head"><h4>' + esc(T('signoff.acceptTitle')) + '</h4><p>' + esc(T('signoff.acceptSub')) + '</p></div>' +
            issuesHtml +
          '</div>' +
          '<div class="signature-field">' +
            '<div class="signature-head"><div><h4>' + esc(T('signoff.signatureTitle')) + ' <span class="req">*</span></h4><p>' + esc(T('signoff.signatureSub')) + '</p></div><button type="button" class="btn btn-quiet btn-sm" data-action="clear-signature">' + icon('refresh', 15) + ' ' + esc(T('signoff.clearSig')) + '</button></div>' +
            '<div class="signature-pad"><canvas id="signature-canvas" aria-label="' + esc(T('signoff.padAria')) + '"></canvas><span class="signature-hint">' + esc(T('signoff.signHere')) + '</span><span class="signature-baseline"></span></div>' +
          '</div>' +
          '<div class="field"><label for="signoff-note">' + esc(T('signoff.formNote')) + '</label><textarea id="signoff-note" name="note" rows="3" maxlength="1000" placeholder="e.g. Accepted with the open items listed. Follow-up visit booked.">' + esc(draft.note || '') + '</textarea></div>' +
          '<div id="signoff-error" class="form-error" role="alert" hidden></div>' +
          '<div class="signoff-submit">' +
            '<button type="submit" class="btn btn-primary btn-lg"' + (blockers.cautionBlock ? ' disabled' : '') + '>' + icon('pen', 18) + ' ' + esc(stale ? T('signoff.resignBtn') : T('signoff.recordBtn')) + '</button>' +
            '<p class="hint">' + esc(blockers.cautionBlock ? T('signoff.hintBlocked') : T('signoff.hintSaved')) + '</p>' +
          '</div>' +
        '</div>' +
      '</form>' +
      renderSignoffHistory(project)
    );
  }

  let signaturePadState = null;

  function initSignaturePad() {
    const canvas = document.getElementById('signature-canvas');
    const draft = ui.signoffDraft;
    if (!canvas || !draft) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1b2430';

    if (draft.signature) {
      const pad = canvas.closest('.signature-pad');
      if (pad) pad.classList.add('has-ink');
      const savedImage = new Image();
      savedImage.onload = function () {
        try { ctx.drawImage(savedImage, 0, 0, rect.width, rect.height); } catch (error) { /* not fatal */ }
      };
      savedImage.src = draft.signature;
    }

    let drawing = false;
    let moved = false;
    let last = null;
    let snapshot = null;

    function pos(event) {
      const r = canvas.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    }

    canvas.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      drawing = true;
      moved = false;
      last = pos(event);
      try { snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height); } catch (error) { snapshot = null; }
      try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* not fatal */ }
      const pad = canvas.closest('.signature-pad');
      if (pad) pad.classList.remove('is-error');
      const err = document.getElementById('signoff-error');
      if (err) clearFormError(err);
    });

    canvas.addEventListener('pointermove', function (event) {
      if (!drawing) return;
      event.preventDefault();
      const point = pos(event);
      const dx = point.x - last.x;
      const dy = point.y - last.y;
      if (Math.abs(dx) + Math.abs(dy) < 0.4) return;
      moved = true;
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      last = point;
    });

    function endStroke(event) {
      if (!drawing) return;
      drawing = false;
      try { if (event && event.pointerId !== undefined) canvas.releasePointerCapture(event.pointerId); } catch (error) { /* not fatal */ }
      const pad = canvas.closest('.signature-pad');
      if (moved) {
        draft.signature = canvas.toDataURL('image/png');
        draft.hasStroke = true;
        if (pad) pad.classList.add('has-ink');
      } else if (snapshot) {
        ctx.putImageData(snapshot, 0, 0);
      }
      snapshot = null;
    }

    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    signaturePadState = { canvas: canvas, ctx: ctx, draft: draft };
  }

  function clearSignaturePad() {
    const state = signaturePadState;
    if (!state) return;
    const canvas = state.canvas;
    const ctx = state.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    const pad = canvas.closest('.signature-pad');
    if (pad) { pad.classList.remove('has-ink'); pad.classList.remove('is-error'); }
    if (ui.signoffDraft) { ui.signoffDraft.signature = null; ui.signoffDraft.hasStroke = false; }
    const err = document.getElementById('signoff-error');
    if (err) clearFormError(err);
  }

  async function handleSignoffSubmit(form) {
    const project = getCurrentProject();
    if (!project) return;
    const errorEl = document.getElementById('signoff-error');
    clearFormError(errorEl);
    const elements = form.elements;
    const accepted = Array.prototype.slice.call(form.querySelectorAll('.accept-check:checked')).map(function (input) { return input.dataset.issueId; });
    const ackBox = form.querySelector('#signoff-result-ack');
    try {
      S.signProject(project, {
        customerName: elements.customerName.value,
        typedName: elements.typedName.value,
        date: elements.date.value,
        note: elements.note.value,
        acceptedIssueIds: accepted,
        acceptResults: !!(ackBox && ackBox.checked),
        signature: ui.signoffDraft ? ui.signoffDraft.signature : null
      });
    } catch (error) {
      const pad = form.querySelector('.signature-pad');
      if (pad && /signature/i.test(error.message)) pad.classList.add('is-error');
      setFormError(errorEl, error.message);
      return;
    }
    const saved = commit();
    ui.signoffDraft = null;
    rerender();
    const record = project.signoff ? ' Record ' + project.signoff.recordId + ' is frozen and hashed.' : '';
    toast(saved ? 'Sign-off recorded.' + record + ' The report is ready to export.' : 'Sign-off recorded in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4600);
  }

  /* ================= Export ================= */

  function renderExportPanel(project, stats) {
    const pid = esc(project.id);
    const blockers = S.signoffBlockers(project);
    const checklistOk = blockers.unanswered === 0;
    const criticalOk = blockers.criticalOpen.length === 0;
    const signed = stats.signoffState === 'current';
    const stale = stats.signoffState === 'stale';
    const settingsOk = blockers.settingsMissing === 0;
    const openCount = blockers.openIssues.length;
    const openDone = openCount === 0 || signed;

    const rows = [];
    rows.push({
      state: checklistOk ? 'ok' : 'bad',
      icon: checklistOk ? 'check-circle' : 'alert',
      title: T('export.row.checklist'),
      detail: checklistOk ? Tf('export.row.allAnswered', { total: stats.total }) : Tp('export.row.checksLeft', blockers.unanswered, {}),
      link: checklistOk ? '' : { href: '#/p/' + pid + '/checklist', label: T('export.row.finishChecklist') }
    });
    if (criticalOk && openDone) {
      rows.push({
        state: 'ok', icon: 'check-circle', title: T('export.row.issues'),
        detail: openCount === 0 ? T('export.row.noOpen') : Tp('export.row.openAccepted', openCount, {}),
        link: openCount ? { href: '#/p/' + pid + '/issues', label: T('export.row.viewIssues') } : ''
      });
    } else if (criticalOk) {
      rows.push({
        state: 'bad', icon: 'alert', title: T('export.row.issues'),
        detail: Tp('export.row.openMustAccept', openCount, {}),
        link: { href: '#/p/' + pid + '/issues', label: T('export.row.reviewIssues') }
      });
    } else {
      rows.push({
        state: 'bad', icon: 'alert', title: T('export.row.issues'),
        detail: Tp('export.row.criticalOpen', blockers.criticalOpen.length, {}),
        link: { href: '#/p/' + pid + '/issues', label: T('export.row.resolveIssues') }
      });
    }
    rows.push({
      state: settingsOk ? 'ok' : 'warn',
      icon: settingsOk ? 'check-circle' : 'info',
      title: T('export.row.settings'),
      detail: settingsOk ? Tf('export.row.allSettings', { total: RO.SETTINGS.length }) : Tp('export.row.settingsBlank', blockers.settingsMissing, {}),
      link: settingsOk ? '' : { href: '#/p/' + pid + '/settings', label: T('export.row.updateSettings') }
    });
    rows.push({
      state: signed ? 'ok' : 'bad',
      icon: signed ? 'check-circle' : 'alert',
      title: T('export.row.signoff'),
      detail: signed ? Tf('export.row.signedBy', { who: project.signoff.typedName, date: RO.fmtDate(project.signoff.date) }) : (stale ? T('export.row.signoffStale') : T('export.row.notSigned')),
      link: signed ? '' : { href: '#/p/' + pid + '/signoff', label: stale ? T('export.row.signAgain') : T('signoff.linkSignoff') }
    });

    const canExport = checklistOk && criticalOk && signed;
    const signoffCode = signed && project.signoff && project.signoff.sha256 ? S.verificationCode(project.signoff.sha256) : '';
    const backupDue = S.needsBackup(project);
    let backupText;
    if (!project.lastBackupAt) backupText = T('export.backupNone');
    else if (backupDue) backupText = Tf('export.backupDueMsg', { when: RO.fmtDateTime(project.lastBackupAt) });
    else backupText = Tf('export.backupLast', { when: RO.fmtDateTime(project.lastBackupAt) });
    const usage = S.storageUsage();
    const usageTone = usage.percent >= 90 ? 'bad' : (usage.percent >= 70 ? 'warn' : 'ok');
    const thisProjectBytes = usage.projects.reduce(function (found, item) { return item.id === project.id ? item.bytes : found; }, 0);
    const usageKey = { ok: 'export.usageOk', warn: 'export.usageWarn', bad: 'export.usageBad' }[usageTone];
    const usageNote = Tf(usageKey, { size: RO.fmtBytes(thisProjectBytes) });
    const readyRows = rows.map(function (row) {
      const iconName = row.icon;
      return (
        '<li class="ready-row" data-state="' + row.state + '">' +
          '<span class="ready-icon">' + icon(iconName, 20) + '</span>' +
          '<div class="ready-copy"><strong>' + esc(row.title) + '</strong><span>' + esc(row.detail) + '</span></div>' +
          (row.link ? '<a class="ready-link" href="' + row.link.href + '">' + esc(row.link.label) + icon('arrow-right', 14) + '</a>' : '<span class="ready-ok">' + icon('check', 16) + '<span class="sr-only">' + esc(T('export.ready')) + '</span></span>') +
        '</li>'
      );
    }).join('');

    return (
      panelHead(T('panel.export.kicker'), esc(T('panel.export.title')), esc(T('panel.export.sub'))) +
      '<div class="export-grid">' +
        '<section class="export-card export-primary">' +
          '<div class="export-card-head">' +
            '<div class="export-icon">' + icon('file', 25) + '</div>' +
            '<div><h3>' + esc(T('export.pdfTitle')) + '</h3><p>' + esc(T('export.pdfBody')) + '</p></div>' +
          '</div>' +
          '<ul class="ready-list">' + readyRows + '</ul>' +
          '<div class="export-cta">' +
            '<button type="button" id="export-pdf-btn" class="btn btn-primary btn-lg" data-action="export-pdf"' + (canExport ? '' : ' disabled') + '>' + icon('download', 19) + ' ' + esc(T('export.pdfButton')) + '</button>' +
            '<p class="hint">' + esc(canExport ? T('export.pdfHint') : T('export.pdfHintBlocked')) + '</p>' +
          '</div>' +
        '</section>' +
        '<section class="export-card">' +
          '<div class="export-card-head">' +
            '<div class="export-icon export-icon-alt">' + icon('download', 24) + '</div>' +
            '<div><h3>' + esc(T('export.backupTitle')) + '</h3><p>' + esc(T('export.backupBody')) + '</p></div>' +
          '</div>' +
          '<div class="backup-actions">' +
            '<button type="button" class="btn btn-dark" data-action="export-json">' + icon('download', 18) + ' ' + esc(T('export.downloadJson')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="export-csv">' + icon('download', 18) + ' ' + esc(T('export.checklistCsv')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="copy-summary">' + icon('clipboard', 18) + ' ' + esc(T('export.copySummary')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="import-json">' + icon('upload', 18) + ' ' + esc(T('export.importJson')) + '</button>' +
            '<button type="button" class="btn btn-outline" data-action="verify-file">' + icon('shield', 18) + ' ' + esc(T('export.verifyFile')) + '</button>' +
          '</div>' +
          '<div class="digest-block">' +
            '<p class="mini-label">' + esc(T('export.digestLabel')) + '</p>' +
            '<div class="backup-actions digest-actions">' +
              '<button type="button" class="btn btn-outline" data-action="export-digest"' + (signed ? '' : ' disabled') + '>' + icon('file', 18) + ' ' + esc(T('export.downloadDigest')) + '</button>' +
              '<button type="button" class="btn btn-outline" data-action="verify-digest">' + icon('shield', 18) + ' ' + esc(T('export.verifyDigest')) + '</button>' +
            '</div>' +
            '<p class="hint">' + (signoffCode ? esc(T('export.verifyCodePrefix')) + ' <strong class="mono">' + esc(signoffCode) + '</strong>. ' : '') + esc(T('export.digestHint')) + '</p>' +
            '<p class="hint">' + esc(T('export.digestNote')) + '</p>' +
          '</div>' +
          '<p class="backup-status' + (!project.lastBackupAt || backupDue ? ' is-due' : '') + '">' + icon(backupDue || !project.lastBackupAt ? 'info' : 'check-circle', 15) + '<span>' + esc(backupText) + '</span></p>' +
        '<p class="hint">' + esc(T('export.backupHint')) + '</p>' +
        '</section>' +
      '</div>' +
      '<section class="storage-card" aria-labelledby="storage-title">' +
        '<div class="storage-head">' +
          '<div><p class="eyebrow">' + esc(T('export.storageEyebrow')) + '</p><h3 id="storage-title">' + esc(T('export.storageTitle')) + '</h3></div>' +
          '<span class="storage-amount">' + esc(Tf('export.storageAmount', { used: RO.fmtBytes(usage.bytes) })) + '</span>' +
        '</div>' +
        '<div class="storage-track" role="progressbar" aria-label="' + esc(T('export.storageAria')) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(usage.percent) + '"><span data-tone="' + usageTone + '" style="width:' + Math.max(2, usage.percent) + '%"></span></div>' +
        '<p class="storage-note">' + esc(usageNote) + '</p>' +
      '</section>'
    );
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  async function handleExportPdf(button) {
    if (ui.pdfBusy) return;
    const project = getCurrentProject();
    if (!project) return;
    const stats = S.getStats(project);
    const blockers = S.signoffBlockers(project);
    if (blockers.unanswered > 0 || blockers.criticalOpen.length > 0 || stats.signoffState !== 'current') {
      toast('Finish the checklist and sign off before export.', 'error');
      return;
    }
    ui.pdfBusy = true;
    const original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = 'Building PDF...';
    try {
      const result = await RO.Pdf.exportFile(project);
      downloadBlob(result.blob, result.filename);
      toast('Handover Report PDF downloaded.', 'success');
    } catch (error) {
      messageDialog('Could not build the PDF', error && error.message ? error.message : 'The PDF could not be created. Reload the page and try again.');
    } finally {
      ui.pdfBusy = false;
      if (document.body.contains(button)) {
        button.disabled = false;
        button.innerHTML = original;
      }
    }
  }

  function handleExportJson() {
    const project = getCurrentProject();
    if (!project) return;
    S.markBackedUp(project);
    const payload = S.exportPayload(project);
    const saved = commit();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const filename = 'Caranthir-backup-' + RO.slugify(project.customer) + '-' + RO.slugify(project.serial) + '-' + RO.todayISO() + '.json';
    downloadBlob(blob, filename);
    rerender();
    toast(saved ? 'JSON backup downloaded.' : 'JSON backup downloaded, but the backup date could not be saved because browser storage is full.', saved ? 'success' : 'warn', 4600);
  }

  function handleExportDigest() {
    const project = getCurrentProject();
    if (!project) return;
    if (S.getStats(project).signoffState !== 'current') {
      toast('Sign off the project before downloading its signed digest.', 'error');
      return;
    }
    const digest = S.signedDigest(project);
    if (!digest) {
      toast('This project has no signed record hash yet. Sign again to create one.', 'error');
      return;
    }
    const blob = new Blob([JSON.stringify(digest, null, 2)], { type: 'application/json' });
    const filename = 'Caranthir-digest-' + RO.slugify(project.customer) + '-' + RO.slugify(project.serial) + '-' + digest.recordId + '.json';
    downloadBlob(blob, filename);
    toast('Signed digest downloaded. Verification code ' + digest.verificationCode + ' is the first 16 characters of the record hash. It checks consistency with the record hash, not who created or signed the record.', 'success', 5200);
  }

  async function handleVerifyDigest(file) {
    if (!file) return;
    let parsed;
    try {
      if (file.size > 1024 * 1024) throw new Error('That digest file is larger than 1 MB.');
      parsed = JSON.parse(await file.text());
    } catch (error) {
      messageDialog('Verify failed', error instanceof SyntaxError ? 'This file is not valid JSON.' : (error.message || 'The digest file could not be read.'));
      return;
    }
    let project = null;
    if (parsed && (parsed.format === 'caranthir-signed-digest' || parsed.format === 'attest-signed-digest')) {
      project = S.state.projects.find(function (p) { return p.signoff && p.signoff.recordId === parsed.recordId; }) || S.state.projects.find(function (p) { return p.id === parsed.projectId; }) || null;
    }
    const r = S.verifyDigest(project, parsed);
    const itemState = r.state === 'valid' ? 'valid' : ((r.state === 'changed' || r.state === 'altered' || r.state === 'badcode') ? 'changed' : 'none');
    const local = project && project.signoff ? '<p class="verify-line"><span class="mini-label">PROJECT ON THIS DEVICE</span><span>' + esc(project.customer) + ' (' + esc(project.serial) + ')</span></p>' : '';
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">VERIFY SIGNED DIGEST</p><h2 id="modal-title">Signed digest check</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<p class="modal-intro">The digest is checked against its own verification code and against the signed project on this device. A matching verification code checks consistency with the record hash, not who created or signed the record. Import the project JSON backup first if the record is not on this device.</p>' +
        '<ul class="verify-list"><li class="verify-item" data-state="' + itemState + '" data-digest-state="' + r.state + '">' +
          '<div class="verify-head"><strong>' + esc(r.label) + '</strong><span class="verify-state">' + esc(r.label) + '</span></div>' +
          '<p class="verify-detail">' + esc(r.message) + '</p>' +
          (r.recordId ? '<p class="verify-line"><span class="mini-label">RECORD ID</span><span class="mono">' + esc(r.recordId) + '</span></p>' : '') +
          (r.state === 'badcode' ? '<p class="verify-line"><span class="mini-label">CODE IN FILE</span><span class="mono">' + esc(r.fileVerificationCode || 'Not found') + '</span></p>' : '') +
          (r.verificationCode ? '<p class="verify-line"><span class="mini-label">' + (r.state === 'badcode' ? 'CODE FROM HASH' : 'VERIFICATION CODE') + '</span><span class="mono">' + esc(r.verificationCode) + '</span></p>' : '') +
          (r.stored ? '<p class="verify-line"><span class="mini-label">HASH IN DIGEST</span><span class="mono verify-hash">' + esc(r.stored) + '</span></p>' : '') +
          (r.computed ? '<p class="verify-line"><span class="mini-label">HASH ON THIS DEVICE</span><span class="mono verify-hash">' + esc(r.computed) + '</span></p>' : '') +
          local +
        '</li></ul>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal">Close</button></div>'
    );
  }

  function csvCell(value) {
    const text = String(value === null || value === undefined ? '' : value).replace(/"/g, '""');
    if (/[",\n\r]/.test(text)) return '"' + text + '"';
    return text;
  }

  function handleExportCsv() {
    const project = getCurrentProject();
    if (!project) return;
    const lines = [];
    lines.push('Caranthir Handover Report - ' + project.customer);
    lines.push('');
    lines.push('Project');
    lines.push(['Field', 'Value'].map(csvCell).join(','));
    [
      ['Customer', project.customer],
      ['Site', project.site],
      ['Robot model', project.robotModel],
      ['Serial number', project.serial],
      ['Commissioning date', RO.fmtDate(project.date)],
      ['Engineer', project.engineer],
      ['Status', S.getStats(project).status.label]
    ].forEach(function (pair) { lines.push(pair.map(csvCell).join(',')); });
    lines.push('');
    lines.push('Checklist');
    lines.push(['Code', 'Title', 'Result', 'Notes'].map(csvCell).join(','));
    RO.CHECKLIST.forEach(function (group) {
      group.items.forEach(function (item) {
        const rec = project.checklist[item.id] || {};
        const result = rec.result ? RO.RESULTS[rec.result].label : 'Not checked';
        lines.push([item.code, item.title, result, rec.notes || ''].map(csvCell).join(','));
      });
    });
    const customChecks = Array.isArray(project.customChecks) ? project.customChecks : [];
    if (customChecks.length) {
      lines.push('');
      lines.push('Custom checks');
      lines.push(['Code', 'Title', 'Result', 'Notes'].map(csvCell).join(','));
      customChecks.forEach(function (item, index) {
        const result = item.result ? RO.RESULTS[item.result].label : 'Not checked';
        lines.push(['C' + (index + 1), item.title, result, item.notes || ''].map(csvCell).join(','));
      });
    }
    const res = S.computeResults(project);
    lines.push('');
    lines.push('Acceptance targets and measured results');
    lines.push(['Item', 'Value'].map(csvCell).join(','));
    lines.push(['Target cycle time (s)', project.targets && project.targets.cycleTime !== null ? project.targets.cycleTime : 'Not set'].map(csvCell).join(','));
    lines.push(['Minimum success rate (%)', project.targets && project.targets.minSuccessRate !== null ? project.targets.minSuccessRate : 'Not set'].map(csvCell).join(','));
    lines.push(['Maximum interventions per hour', project.targets && project.targets.maxInterventionsPerHour !== null ? project.targets.maxInterventionsPerHour : 'Not set'].map(csvCell).join(','));
    lines.push(['Minimum runs', project.targets && project.targets.minRuns !== null ? project.targets.minRuns : 'Not set'].map(csvCell).join(','));
    lines.push(['Runs recorded', res.runCount].map(csvCell).join(','));
    lines.push(['Mean cycle time (s)', res.mean === null ? '' : res.mean].map(csvCell).join(','));
    lines.push(['Median cycle time (s)', res.median === null ? '' : res.median].map(csvCell).join(','));
    lines.push(['Success rate (%)', res.successRate === null ? '' : res.successRate].map(csvCell).join(','));
    lines.push(['Interventions per hour', res.interventionsPerHour === null ? '' : res.interventionsPerHour].map(csvCell).join(','));
    lines.push(['Overall result', res.overall === 'pass' ? 'PASS' : (res.overall === 'fail' ? 'FAIL' : 'NOT READY')].map(csvCell).join(','));
    lines.push('');
    lines.push('Test runs');
    lines.push(['Run', 'Mission', 'Target seconds', 'Actual seconds', 'Result', 'Interventions', 'Note', 'Saved at'].map(csvCell).join(','));
    (project.runs || []).forEach(function (run, index) {
      lines.push(['R' + (index + 1), run.mission, run.targetSeconds === null ? '' : run.targetSeconds, run.actualSeconds, run.result === 'pass' ? 'Pass' : 'Fail', run.interventions, run.note || '', run.savedAt || ''].map(csvCell).join(','));
    });
    lines.push('');
    lines.push('Issues');
    lines.push(['Ref', 'Severity', 'Status', 'Owner', 'Title', 'Description', 'Resolution note', 'Target date', 'Overdue'].map(csvCell).join(','));
    project.issues.forEach(function (issue) {
      lines.push([RO.shortIssueRef(issue), issue.severity, issue.status, issue.owner, issue.title, issue.description || '', issue.resolutionNote || '', issue.dueDate ? RO.fmtDate(issue.dueDate) : '', S.isIssueOverdue(issue) ? 'Yes' : 'No'].map(csvCell).join(','));
    });
    lines.push('');
    lines.push('Settings');
    lines.push(['Code', 'Label', 'Value', 'Changed by', 'Changed at', 'Note'].map(csvCell).join(','));
    RO.SETTINGS.forEach(function (def) {
      const rec = project.settings[def.id] || {};
      lines.push([def.code, def.label, rec.value || '', rec.changedBy || '', rec.changedAt ? RO.fmtDate(rec.changedAt) : '', rec.note || ''].map(csvCell).join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const filename = 'Caranthir-checklist-' + RO.slugify(project.customer) + '-' + RO.slugify(project.serial) + '-' + RO.todayISO() + '.csv';
    downloadBlob(blob, filename);
    toast('Checklist CSV downloaded.', 'success');
  }

  function buildSummaryText(project) {
    const stats = S.getStats(project);
    const lines = [];
    lines.push('Caranthir Handover Report: ' + project.customer);
    lines.push('Site: ' + project.site);
    lines.push('Robot: ' + project.robotModel + ' (S/N ' + project.serial + ')');
    lines.push('Commissioning date: ' + RO.fmtDate(project.date));
    lines.push('Engineer: ' + project.engineer);
    lines.push('Status: ' + stats.status.label);
    lines.push('Checklist: ' + stats.answered + ' of ' + stats.total + ' answered (' + stats.pass + ' pass, ' + stats.fail + ' fail, ' + stats.na + ' N/A)');
    lines.push('Issues: ' + stats.open + ' open (' + stats.openBy.critical + ' critical, ' + stats.openBy.major + ' major, ' + stats.openBy.minor + ' minor), ' + stats.resolved + ' resolved' + (stats.overdue ? ', ' + stats.overdue + ' overdue' : ''));
    if (stats.open) {
      project.issues.filter(S.isOpenIssue).forEach(function (issue) {
        lines.push('  - ' + RO.shortIssueRef(issue) + ' [' + RO.SEVERITY_MAP[issue.severity].label + '] ' + issue.title + ' (owner: ' + issue.owner + (issue.dueDate ? ', target ' + RO.fmtDate(issue.dueDate) + (S.isIssueOverdue(issue) ? ', OVERDUE' : '') : '') + ')');
      });
    }
    const results = S.computeResults(project);
    lines.push('Test runs: ' + results.runCount + ' recorded' + (results.mean === null ? '' : ', mean ' + results.mean + ' s, median ' + results.median + ' s') + (results.successRate === null ? '' : ', success rate ' + results.successRate + '%') + (results.interventionsPerHour === null ? '' : ', ' + results.interventionsPerHour + ' interventions per hour'));
    lines.push('Acceptance result: ' + (results.overall === 'pass' ? 'PASS' : (results.overall === 'fail' ? 'FAIL' : 'NOT READY')));
    lines.push('Settings recorded: ' + stats.settingsRecorded + ' of ' + RO.SETTINGS.length);
    if (stats.signoffState === 'current') {
      lines.push('Sign-off: signed by ' + project.signoff.typedName + ' on ' + RO.fmtDate(project.signoff.date));
      if (project.signoff.recordId) lines.push('Record ID: ' + project.signoff.recordId);
      if (project.signoff.sha256) lines.push('SHA-256: ' + project.signoff.sha256);
      if (project.signoff.sha256) lines.push('Verification code: ' + S.verificationCode(project.signoff.sha256) + ' (first 16 characters of the record hash; checks consistency, not who created or signed the record)');
    }
    else if (stats.signoffState === 'stale') lines.push('Sign-off: signature out of date. Sign again.');
    else lines.push('Sign-off: not signed.');
    return lines.join('\n');
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) { /* use the fallback below */ }
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (error) { copied = false; }
      area.remove();
      return copied;
    } catch (error) {
      return false;
    }
  }

  async function handleCopySummary() {
    const project = getCurrentProject();
    if (!project) return;
    const text = buildSummaryText(project);
    const copied = await copyText(text);
    if (copied) {
      toast('Summary copied. Paste it into an email, chat or ticket.', 'success', 3600);
      return;
    }
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">SUMMARY TEXT</p><h2 id="modal-title">Copy the summary</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<div class="modal-body"><p class="modal-intro">This browser did not let the app copy the text. Select it below and copy it with your keyboard.</p><textarea class="summary-text" rows="12" readonly aria-label="Project summary text" data-autofocus>' + esc(text) + '</textarea></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal">Close</button></div>'
    );
    const area = modalRoot.querySelector('.summary-text');
    if (area) {
      area.focus();
      try { area.select(); } catch (error) { /* selection is optional */ }
    }
  }

  function handleExportAll() {
    if (!S.state.projects.length) return;
    const stamp = new Date().toISOString();
    S.state.projects.forEach(function (project) { project.lastBackupAt = stamp; });
    const payload = S.exportAllPayload();
    const saved = commit();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const filename = 'Caranthir-all-projects-' + RO.todayISO() + '.json';
    downloadBlob(blob, filename);
    rerender();
    toast(saved ? 'Backup of ' + RO.fmtCount(payload.projects.length, 'project', 'projects') + ' downloaded.' : 'Backup downloaded, but the backup date could not be saved because browser storage is full.', saved ? 'success' : 'warn', 4600);
  }

  async function handleImportFile(file) {
    if (!file) return;
    let parsed;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('That backup file is larger than 20 MB.');
      parsed = JSON.parse(await file.text());
    } catch (error) {
      messageDialog('Import failed', error instanceof SyntaxError ? 'This file is not valid JSON.' : (error.message || 'The file could not be read.'));
      return;
    }
    let list;
    try {
      list = S.normalizeBackup(parsed);
    } catch (error) {
      messageDialog('Import failed', error.message || 'This file is not a Caranthir project backup.');
      return;
    }
    const conflicts = list.filter(function (project) {
      return S.state.projects.some(function (item) { return item.id === project.id; });
    });
    let importedAsCopy = false;
    if (list.length === 1) {
      const existing = conflicts[0] || null;
      if (existing) {
        const choice = await confirmDialog({
          kicker: 'IMPORT BACKUP',
          title: 'Replace the existing project?',
          message: '"' + existing.customer + '" is already on this device. Replace it with the backup, or import the backup as a separate copy and keep both. Replacing changes the existing project, including its photos and signature.',
          confirmLabel: 'Replace project',
          altLabel: 'Import as a copy',
          cancelLabel: 'Keep existing'
        });
        if (!choice) return;
        if (choice === 'alt') {
          list[0].id = RO.uid('prj');
          importedAsCopy = true;
        }
      }
    } else if (conflicts.length) {
      const replace = await confirmDialog({
        kicker: 'IMPORT BACKUP',
        title: 'Replace existing projects?',
        message: RO.fmtCount(conflicts.length, 'project', 'projects') + ' in this backup are already on this device: ' + conflicts.map(function (project) { return '"' + project.customer + '"'; }).join(', ') + '. Importing replaces ' + (conflicts.length === 1 ? 'that project' : 'those projects') + ' with the versions in the file. Other projects on this device are kept.',
        confirmLabel: 'Replace projects',
        cancelLabel: 'Keep existing'
      });
      if (!replace) return;
    }
    list.forEach(function (project) { S.putImportedProject(project); });
    S.importTemplates(parsed.templates);
    const saved = commit();
    ui.signoffDraft = null;
    ui.issueFilter = 'all';
    ui.checkFilter = 'all';
    if (list.length === 1) {
      const target = '#/p/' + list[0].id + '/checklist';
      if (location.hash === target) rerender(0);
      else location.hash = target;
      const done = importedAsCopy ? 'Backup imported as a separate copy. The existing project is unchanged.' : 'Backup imported. Project restored.';
      toast(saved ? done : 'Backup imported in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4600);
    } else {
      if (location.hash === '#/projects' || location.hash === '#/' || location.hash === '') rerender(0);
      else location.hash = '#/projects';
      toast(saved ? 'Backup imported. ' + RO.fmtCount(list.length, 'project', 'projects') + ' restored.' : 'Backup imported in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4600);
    }
  }

  async function handleVerifyFile(file) {
    if (!file) return;
    let parsed;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('That backup file is larger than 20 MB.');
      parsed = JSON.parse(await file.text());
    } catch (error) {
      messageDialog('Verify failed', error instanceof SyntaxError ? 'This file is not valid JSON.' : (error.message || 'The file could not be read.'));
      return;
    }
    let list;
    try {
      list = S.normalizeBackup(parsed);
    } catch (error) {
      messageDialog('Verify failed', error.message || 'This file is not a Caranthir project backup.');
      return;
    }
    const results = list.map(function (project) { return { project: project, result: S.verifyProjectHash(project), computed: S.computeResults(project), audit: S.verifyAudit(project) }; });
    const rows = results.map(function (entry) {
      const r = entry.result;
      const project = entry.project;
      let state = 'none';
      let label = 'NO HASH';
      let detail = r.message || '';
      if (r.state === 'valid') {
        state = 'valid';
        label = 'VALID';
        detail = 'The record matches the signed SHA-256 hash.';
      } else if (r.state === 'changed') {
        state = 'changed';
        label = 'CHANGED';
        detail = 'The record does not match the signed hash. This file was changed after sign-off.';
      } else if (r.state === 'unsigned') {
        label = 'NOT SIGNED';
      }
      return (
        '<li class="verify-item" data-state="' + state + '">' +
          '<div class="verify-head"><strong>' + esc(project.customer) + '</strong><span class="verify-state">' + label + '</span></div>' +
          '<p class="verify-detail">' + esc(detail) + '</p>' +
          (r.recordId ? '<p class="verify-line"><span class="mini-label">RECORD ID</span><span class="mono">' + esc(r.recordId) + '</span></p>' : '') +
          (r.stored ? '<p class="verify-line"><span class="mini-label">HASH IN FILE</span><span class="mono verify-hash">' + esc(r.stored) + '</span></p>' : '') +
          (r.computed ? '<p class="verify-line"><span class="mini-label">HASH COMPUTED NOW</span><span class="mono verify-hash">' + esc(r.computed) + '</span></p>' : '') +
          '<p class="verify-line"><span class="mini-label">MEASURED RESULT</span><span>' + (entry.computed.overall === 'pass' ? 'PASS' : (entry.computed.overall === 'fail' ? 'FAIL' : 'NOT READY')) + ' (' + RO.fmtCount(entry.computed.runCount, 'run', 'runs') + ')</span></p>' +
          '<p class="verify-line verify-audit" data-audit-state="' + (entry.audit.ok ? 'valid' : 'broken') + '"><span class="mini-label">AUDIT CHAIN</span><span>' + esc(entry.audit.ok ? 'VALID (' + entry.audit.count + ' ' + (entry.audit.count === 1 ? 'entry' : 'entries') + ')' : entry.audit.message) + '</span></p>' +
        '</li>'
      );
    }).join('');
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">VERIFY BACKUP FILE</p><h2 id="modal-title">Record hash check</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<p class="modal-intro">Each signed project in the file has its SHA-256 hash recomputed from the record, and its audit trail is checked link by link. A changed record does not match the hash, and a broken audit chain is shown.</p>' +
        '<ul class="verify-list">' + rows + '</ul>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal">Close</button></div>'
    );
  }

  /* ================= Project and issue forms ================= */

  function openProjectModal(project) {
    const editing = !!project;
    const values = project || { customer: '', site: '', robotModel: '', serial: '', date: RO.todayISO(), engineer: '' };
    const fields = RO.PROJECT_FIELDS.map(function (field) {
      const type = field.type || 'text';
      return (
        '<div class="field' + (field.wide ? ' field-wide' : '') + '">' +
          '<label for="pf-' + field.id + '">' + esc(field.label) + ' <span class="req">*</span></label>' +
          '<input id="pf-' + field.id + '" name="' + field.id + '" type="' + type + '" maxlength="' + (type === 'date' ? '10' : '200') + '"' + (type === 'text' ? ' autocomplete="' + (field.autocomplete || 'off') + '"' : '') + ' value="' + esc(values[field.id] || '') + '" placeholder="' + esc(field.placeholder || '') + '"' + (field.mono ? ' class="mono-input"' : '') + '>' +
        '</div>'
      );
    }).join('');
    const warning = editing && project.signoff
      ? '<div class="notice notice-warn">' + icon('alert', 18) + '<div>This project already has a signature. Changing project details marks the sign-off out of date until it is signed again.</div></div>'
      : '';

    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">' + (editing ? 'PROJECT DETAILS' : 'NEW SITE PROJECT') + '</p><h2 id="modal-title">' + (editing ? 'Edit project details' : 'Set up the site record') + '</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<form id="project-form" class="modal-form" novalidate>' +
        '<div class="modal-body">' +
          '<p class="modal-intro">' + (editing ? 'Update the site or robot details for this project.' : 'These details appear on the cover of the handover report. You can edit them later.') + '</p>' +
          warning +
          '<div class="form-grid2">' + fields + '</div>' +
          '<div id="project-error" class="form-error" role="alert" hidden></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Save changes' : 'Create project') + '</button>' +
        '</div>' +
      '</form>'
    );

    const form = modalRoot.querySelector('#project-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#project-error');
      clearFormError(errorEl);
      const data = {};
      let firstInvalid = null;
      RO.PROJECT_FIELDS.forEach(function (field) {
        const input = form.elements[field.id];
        input.removeAttribute('aria-invalid');
        const value = input.value.trim();
        data[field.id] = value;
        if (!value && !firstInvalid) firstInvalid = input;
        if (field.type === 'date' && value && !RO.isISODate(value) && !firstInvalid) firstInvalid = input;
      });
      if (firstInvalid) {
        firstInvalid.setAttribute('aria-invalid', 'true');
        setFormError(errorEl, 'Fill in every field. All fields are required.', firstInvalid);
        return;
      }
      let savedProject;
      if (editing) {
        savedProject = S.updateProjectFields(project, data);
      } else {
        savedProject = S.createProject(data);
      }
      const saved = commit();
      closeModal();
      if (editing) {
        rerender();
        toast(saved ? 'Project details updated.' : 'Project updated in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
      } else {
        location.hash = '#/p/' + savedProject.id + '/checklist';
        toast(saved ? 'Project created.' : 'Project created in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4200);
      }
    });
  }

  function photoButtonMarkup(photo, actionPrefix) {
    if (!photo) return '<button type="button" class="btn btn-outline" data-' + actionPrefix + '="add">' + icon('camera', 18) + ' Add photo</button>';
    return (
      '<div class="modal-photo">' +
        '<img src="' + esc(photo.data) + '" alt="Issue photo preview">' +
        '<div class="modal-photo-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-' + actionPrefix + '="replace">Replace photo</button>' +
          '<button type="button" class="btn btn-quiet btn-sm btn-danger-quiet" data-' + actionPrefix + '="remove">' + esc(T('photo.remove')) + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function openIssueModal(issue) {
    const editing = !!issue;
    const linked = editing && issue.fromChecklist && S.checkRef(getCurrentProject(), issue.fromChecklist);
    let modalPhoto = editing && issue.photo ? issue.photo : null;
    const severityOptions = RO.SEVERITIES.map(function (s) {
      return '<option value="' + s.id + '"' + ((issue ? issue.severity : 'major') === s.id ? ' selected' : '') + '>' + s.label + '</option>';
    }).join('');
    const statusOptions = RO.STATUSES.map(function (s) {
      return '<option value="' + s.id + '"' + ((issue ? issue.status : 'open') === s.id ? ' selected' : '') + '>' + s.label + '</option>';
    }).join('');

    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">' + (editing ? 'EDIT ISSUE' : 'NEW ISSUE') + '</p><h2 id="modal-title">' + (editing ? 'Update issue' : 'Add an issue') + '</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<form id="issue-form" class="modal-form" novalidate>' +
        '<div class="modal-body">' +
          (linked ? '<div class="notice notice-info">' + icon('clipboard', 18) + '<div>Raised from check <strong>' + linked.code + '</strong>: ' + esc(linked.title) + '. Setting that check to Pass or N/A resolves this issue automatically.</div></div>' : '') +
          '<div class="field"><label for="issue-title">Issue title <span class="req">*</span></label><input id="issue-title" name="title" type="text" maxlength="160" autocomplete="off" placeholder="What is wrong, and where?" value="' + esc(editing ? issue.title : '') + '"></div>' +
          '<div class="form-grid2">' +
            '<div class="field"><label for="issue-severity">Severity</label><select id="issue-severity" name="severity">' + severityOptions + '</select></div>' +
            '<div class="field"><label for="issue-status">Status</label><select id="issue-status" name="status">' + statusOptions + '</select></div>' +
          '</div>' +
          '<div class="form-grid2">' +
            '<div class="field"><label for="issue-owner">Owner <span class="req">*</span></label><input id="issue-owner" name="owner" type="text" maxlength="120" autocomplete="off" placeholder="Person or team responsible" value="' + esc(editing ? issue.owner : 'Unassigned') + '"></div>' +
            '<div class="field"><label for="issue-due">Target date (optional)</label><input id="issue-due" name="dueDate" type="date" value="' + esc(editing ? (issue.dueDate || '') : '') + '"><p class="hint">An open issue past this date shows as overdue.</p></div>' +
          '</div>' +
          '<div class="field"><label for="issue-description">Description (optional)</label><textarea id="issue-description" name="description" rows="3" maxlength="1500" placeholder="Symptoms, measurements, effect on the site">' + esc(editing ? issue.description : '') + '</textarea></div>' +
          '<div class="field"><label for="issue-resolution">Resolution note (optional)</label><textarea id="issue-resolution" name="resolutionNote" rows="2" maxlength="1200" placeholder="What fixed it, or the agreed workaround">' + esc(editing ? issue.resolutionNote : '') + '</textarea></div>' +
          '<div class="field"><label>Photo (optional)</label><div id="issue-photo-field" class="issue-photo-field"></div></div>' +
          '<div id="issue-error" class="form-error" role="alert" hidden></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Save changes' : 'Add issue') + '</button>' +
        '</div>' +
      '</form>'
    );

    const photoField = modalRoot.querySelector('#issue-photo-field');
    function paintPhotoField() {
      photoField.innerHTML = photoButtonMarkup(modalPhoto, 'issue-photo') + '<input type="file" id="issue-photo-input" accept="image/*" hidden>';
    }
    paintPhotoField();
    photoField.addEventListener('click', function (event) {
      const button = event.target.closest('[data-issue-photo]');
      if (!button) return;
      const action = button.dataset.issuePhoto;
      if (action === 'remove') {
        modalPhoto = null;
        paintPhotoField();
        return;
      }
      const input = photoField.querySelector('input[type="file"]');
      if (input) {
        input.value = '';
        input.click();
      }
    });
    photoField.addEventListener('change', async function (event) {
      const input = event.target.closest('input[type="file"]');
      if (!input || !input.files || !input.files[0]) return;
      try {
        modalPhoto = await fileToPhoto(input.files[0]);
        paintPhotoField();
      } catch (error) {
        toast(error.message || 'Could not add the photo.', 'error', 5000);
        input.value = '';
      }
    });

    const form = modalRoot.querySelector('#issue-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#issue-error');
      clearFormError(errorEl);
      form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
      const titleInput = form.elements.title;
      const ownerInput = form.elements.owner;
      const title = titleInput.value.trim();
      const owner = ownerInput.value.trim();
      if (!title) { setFormError(errorEl, 'Enter an issue title.', titleInput); return; }
      if (!owner) { setFormError(errorEl, 'Enter an owner, or use "Unassigned".', ownerInput); return; }
      const dueInput = form.elements.dueDate;
      const dueValue = dueInput ? dueInput.value.trim() : '';
      if (dueValue && !RO.isISODate(dueValue)) { setFormError(errorEl, 'Enter a valid target date.', dueInput); return; }
      const data = {
        title: title,
        severity: form.elements.severity.value,
        status: form.elements.status.value,
        owner: owner,
        dueDate: dueValue,
        description: form.elements.description.value,
        resolutionNote: form.elements.resolutionNote.value,
        photo: modalPhoto
      };
      try {
        if (editing) S.updateIssue(getCurrentProject(), issue.id, data);
        else S.addIssue(getCurrentProject(), data);
      } catch (error) {
        setFormError(errorEl, error.message, titleInput);
        return;
      }
      const saved = commit();
      closeModal();
      ui.issueFilter = 'all';
      rerender();
      toast(saved ? (editing ? 'Issue updated.' : 'Issue added.') : 'Issue saved in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4200);
    });
  }

  function openSettingModal(settingId) {
    const project = getCurrentProject();
    if (!project) return;
    const def = RO.SETTING_INDEX[settingId];
    const rec = project.settings[settingId];
    if (!def || !rec) return;
    const existing = !!(rec.value && rec.value.trim());

    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">' + esc(def.code) + ' / SETTINGS RECORD</p><h2 id="modal-title">' + (existing ? 'Update ' : 'Record ') + esc(def.label.toLowerCase()) + '</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<form id="setting-form" class="modal-form" novalidate>' +
        '<div class="modal-body">' +
          '<div class="current-value"><span>Current value</span><strong>' + (existing ? esc(rec.value) + (def.unit ? ' ' + esc(def.unit) : '') : 'Not recorded') + '</strong></div>' +
          '<div class="field"><label for="setting-value">New value <span class="req">*</span></label>' +
            '<div class="input-with-unit"><input id="setting-value" name="value" type="text" maxlength="120" autocomplete="off" inputmode="' + (def.unit ? 'decimal' : 'text') + '" placeholder="' + esc(def.placeholder) + '" value="' + esc(rec.value) + '">' + (def.unit ? '<span class="unit-addon">' + esc(def.unit) + '</span>' : '') + '</div>' +
            '<p class="hint">' + esc(def.hint) + '</p>' +
          '</div>' +
          '<div class="form-grid2">' +
            '<div class="field"><label for="setting-by">Changed by <span class="req">*</span></label><input id="setting-by" name="changedBy" type="text" maxlength="120" autocomplete="off" value="' + esc(project.engineer) + '" placeholder="Name or role"></div>' +
            '<div class="field"><label for="setting-date">Date <span class="req">*</span></label><input id="setting-date" name="changedAt" type="date" value="' + RO.todayISO() + '"></div>' +
          '</div>' +
          '<div class="field"><label for="setting-note">Reason or source (optional)</label><textarea id="setting-note" name="note" rows="2" maxlength="400" placeholder="e.g. Raised after clear-aisle trial. Approved by site safety lead.">' + esc(existing ? '' : rec.note) + '</textarea></div>' +
          (existing ? '<p class="hint">' + icon('info', 14) + 'This change is added to the history with the old value (' + esc(rec.value) + '), the new value, who changed it and the date.</p>' : '') +
          '<div id="setting-error" class="form-error" role="alert" hidden></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (existing ? 'Save change' : 'Record setting') + '</button>' +
        '</div>' +
      '</form>'
    );

    const form = modalRoot.querySelector('#setting-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#setting-error');
      clearFormError(errorEl);
      form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
      const valueInput = form.elements.value;
      const byInput = form.elements.changedBy;
      const dateInput = form.elements.changedAt;
      if (!valueInput.value.trim()) { setFormError(errorEl, 'Enter a value for ' + def.label + '.', valueInput); return; }
      if (!byInput.value.trim()) { setFormError(errorEl, 'Enter who changed this setting.', byInput); return; }
      if (!RO.isISODate(dateInput.value)) { setFormError(errorEl, 'Enter a valid date.', dateInput); return; }
      let updated;
      try {
        updated = S.updateSetting(project, settingId, {
          value: valueInput.value,
          changedBy: byInput.value,
          changedAt: dateInput.value,
          note: form.elements.note.value
        });
      } catch (error) {
        setFormError(errorEl, error.message, valueInput);
        return;
      }
      const saved = commit();
      closeModal();
      rerender();
      toast(saved ? def.label + ' saved.' : def.label + ' saved in this tab, but browser storage failed. Export a JSON backup now.', saved ? 'success' : 'error', 4200);
    });
  }

  function openCustomCheckModal(item) {
    const editing = !!item;
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">' + (editing ? 'EDIT CUSTOM CHECK' : 'NEW CUSTOM CHECK') + '</p><h2 id="modal-title">' + (editing ? 'Edit custom check' : 'Add a custom check') + '</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<form id="custom-check-form" class="modal-form" novalidate>' +
        '<div class="modal-body">' +
          '<div class="field"><label for="cc-title">Check title <span class="req">*</span></label><input id="cc-title" name="title" type="text" maxlength="200" autocomplete="off" placeholder="What should be checked?" value="' + esc(editing ? item.title : '') + '"></div>' +
          '<div id="custom-check-error" class="form-error" role="alert" hidden></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Save changes' : 'Add check') + '</button>' +
        '</div>' +
      '</form>'
    );
    const form = modalRoot.querySelector('#custom-check-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#custom-check-error');
      clearFormError(errorEl);
      const title = form.elements.title.value.trim();
      if (!title) { setFormError(errorEl, 'Enter a check title.', form.elements.title); return; }
      const project = getCurrentProject();
      if (!project) return;
      try {
        if (editing) S.updateCustomCheck(project, item.id, { title: title });
        else S.addCustomCheck(project, title);
      } catch (error) {
        setFormError(errorEl, error.message, form.elements.title);
        return;
      }
      const saved = commit();
      closeModal();
      rerender();
      toast(saved ? (editing ? 'Custom check updated.' : 'Custom check added.') : 'Custom check saved in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
    });
  }

  function openTemplatesModal() {
    const project = getCurrentProject();
    if (!project) return;
    const templates = S.getTemplates();
    const customChecks = Array.isArray(project.customChecks) ? project.customChecks : [];
    const listHtml = templates.length
      ? '<ul class="template-list">' + templates.map(function (tpl) {
          return '<li class="template-item">' +
            '<div class="template-copy"><strong>' + esc(tpl.name) + '</strong><span>' + RO.fmtCount(tpl.checks.length, 'check', 'checks') + '</span></div>' +
            '<div class="template-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-template-action="apply" data-id="' + esc(tpl.id) + '">Apply</button>' +
              '<button type="button" class="btn btn-quiet btn-sm btn-danger-quiet" data-template-action="delete" data-id="' + esc(tpl.id) + '">Delete</button>' +
            '</div>' +
          '</li>';
        }).join('') + '</ul>'
      : '<div class="template-empty"><p>No templates saved yet. Save this project\'s custom checks as a template to reuse them on other sites.</p></div>';
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">CUSTOM CHECK TEMPLATES</p><h2 id="modal-title">Checklist templates</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<p class="modal-intro">Templates hold a list of custom checks. Apply one to add its checks to this project. Checks already on the project are skipped.</p>' +
        listHtml +
        '<form id="template-form" class="template-form" novalidate>' +
          '<div class="field"><label for="template-name">Save this project\'s custom checks as a template</label>' +
            '<input id="template-name" name="name" type="text" maxlength="120" autocomplete="off" placeholder="e.g. Cold storage site checks" value="' + esc(project.customer) + '">' +
            '<p class="hint">' + (customChecks.length ? RO.fmtCount(customChecks.length, 'custom check', 'custom checks') + ' on this project will be saved.' : 'This project has no custom checks yet. Add a custom check first.') + '</p>' +
          '</div>' +
          '<div id="template-error" class="form-error" role="alert" hidden></div>' +
          '<div class="template-form-actions"><button type="submit" class="btn btn-outline">' + icon('plus', 15) + ' Save as template</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Close</button></div>'
    );
    const modal = modalRoot.querySelector('.modal');
    if (modal) {
      modal.addEventListener('click', async function (event) {
        const btn = event.target.closest('[data-template-action]');
        if (!btn) return;
        const current = getCurrentProject();
        if (!current) return;
        if (btn.dataset.templateAction === 'apply') {
          let added = 0;
          try { added = S.applyTemplate(current, btn.dataset.id); } catch (error) { toast(error.message || 'This template could not be applied.', 'error', 4200); return; }
          const saved = commit();
          closeModal();
          rerender();
          toast(added ? 'Template applied. ' + RO.fmtCount(added, 'check', 'checks') + ' added.' : 'Every check in this template is already on this project.', added ? 'success' : 'default', 3600);
          if (!saved) toast('Changes could not be saved. Browser storage is full.', 'error', 4600);
          return;
        }
        if (btn.dataset.templateAction === 'delete') {
          const template = S.getTemplates().find(function (tpl) { return tpl.id === btn.dataset.id; });
          if (!template) return;
          const ok = await confirmDialog({
            kicker: 'DELETE TEMPLATE',
            title: 'Delete this template?',
            message: 'This removes "' + template.name + '" from the template list. Custom checks already on projects are not changed.',
            confirmLabel: 'Delete template',
            cancelLabel: 'Keep template'
          });
          if (!ok) return;
          S.deleteTemplate(template.id);
          const saved = commit();
          openTemplatesModal();
          toast(saved ? 'Template deleted.' : 'Template removed in this tab, but browser storage failed.', saved ? 'success' : 'error', 3600);
        }
      });
    }
    const form = modalRoot.querySelector('#template-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#template-error');
      clearFormError(errorEl);
      const nameInput = form.elements.name;
      const current = getCurrentProject();
      if (!current) return;
      const titles = (current.customChecks || []).map(function (c) { return c.title; });
      try {
        S.saveTemplate(nameInput.value, titles);
      } catch (error) {
        setFormError(errorEl, error.message, nameInput);
        return;
      }
      const saved = commit();
      closeModal();
      openTemplatesModal();
      toast(saved ? 'Template saved.' : 'Template saved in this tab, but browser storage failed.', saved ? 'success' : 'error', 3600);
    });
  }

  function openTargetsModal() {
    const project = getCurrentProject();
    if (!project) return;
    if (isProjectLocked(project)) {
      toast('This project is signed. Clear the sign-off to edit acceptance targets.', 'warn');
      return;
    }
    const t = project.targets || {};
    const val = function (key) { return t[key] === null || t[key] === undefined ? '' : String(t[key]); };
    const field = function (id, label, unit, hint, value, placeholder, step) {
      return (
        '<div class="field"><label for="' + id + '">' + label + '</label>' +
          '<div class="input-with-unit"><input id="' + id + '" name="' + id + '" type="number" inputmode="decimal" min="0" step="' + (step || '0.1') + '" placeholder="' + placeholder + '" value="' + esc(value) + '">' + (unit ? '<span class="unit-addon">' + unit + '</span>' : '') + '</div>' +
          '<p class="hint">' + hint + '</p>' +
        '</div>'
      );
    };
    openModal(
      '<div class="modal-head">' +
        '<div><p class="eyebrow">ACCEPTANCE TARGETS</p><h2 id="modal-title">Set acceptance targets</h2></div>' +
        '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
      '</div>' +
      '<form id="targets-form" class="modal-form" novalidate>' +
        '<div class="modal-body">' +
          '<p class="modal-intro">Set the targets before you run the mission tests. The results tab compares the measured runs against these targets.</p>' +
          '<div class="form-grid2">' +
            field('target-cycle', 'Target cycle time <span class="req">*</span>', 's', 'Seconds per mission. Mean and median actual time must be at or below this.', val('cycleTime'), 'e.g. 60', '0.1') +
            field('target-success', 'Minimum success rate <span class="req">*</span>', '%', 'Share of runs that must pass, from 0 to 100.', val('minSuccessRate'), 'e.g. 90', '0.1') +
            field('target-interventions', 'Maximum interventions per hour <span class="req">*</span>', '/ h', 'Human interventions divided by total run time, per hour.', val('maxInterventionsPerHour'), 'e.g. 4', '0.1') +
            field('target-runs', 'Minimum number of runs <span class="req">*</span>', '', 'Number of mission runs to record before acceptance.', val('minRuns'), 'e.g. 3', '1') +
          '</div>' +
          '<div id="target-error" class="form-error" role="alert" hidden></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Save targets</button>' +
        '</div>' +
      '</form>'
    );
    const form = modalRoot.querySelector('#targets-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const errorEl = modalRoot.querySelector('#target-error');
      clearFormError(errorEl);
      form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
      const current = getCurrentProject();
      if (!current) return;
      const inputs = {
        cycleTime: form.elements['target-cycle'],
        minSuccessRate: form.elements['target-success'],
        maxInterventionsPerHour: form.elements['target-interventions'],
        minRuns: form.elements['target-runs']
      };
      const labels = { cycleTime: 'Enter the target cycle time in seconds.', minSuccessRate: 'Enter the minimum success rate.', maxInterventionsPerHour: 'Enter the maximum interventions per hour.', minRuns: 'Enter the minimum number of runs.' };
      let invalidKey = null;
      Object.keys(inputs).forEach(function (key) {
        if (!invalidKey && !String(inputs[key].value || '').trim()) invalidKey = key;
      });
      if (invalidKey) {
        inputs[invalidKey].setAttribute('aria-invalid', 'true');
        setFormError(errorEl, labels[invalidKey], inputs[invalidKey]);
        return;
      }
      try {
        S.setTargets(current, {
          cycleTime: inputs.cycleTime.value,
          minSuccessRate: inputs.minSuccessRate.value,
          maxInterventionsPerHour: inputs.maxInterventionsPerHour.value,
          minRuns: inputs.minRuns.value
        });
      } catch (error) {
        const msg = error.message || 'Check the target values.';
        let key = 'cycleTime';
        if (/success/i.test(msg)) key = 'minSuccessRate';
        else if (/interventions/i.test(msg)) key = 'maxInterventionsPerHour';
        else if (/runs/i.test(msg)) key = 'minRuns';
        inputs[key].setAttribute('aria-invalid', 'true');
        setFormError(errorEl, msg, inputs[key]);
        return;
      }
      stopRunTimer();
      ui.runDraft = null;
      const saved = commit();
      closeModal();
      rerender();
      toast(saved ? 'Acceptance targets saved.' : 'Targets saved in this tab, but browser storage failed.', saved ? 'success' : 'error', 3600);
    });
  }

  /* ================= Photos ================= */

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('The photo could not be read.')); };
      reader.readAsDataURL(file);
    });
  }

  function loadImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('decode')); };
      img.src = dataUrl;
    });
  }

  async function fileToPhoto(file) {
    if (!file) throw new Error('No photo selected.');
    if (file.type && file.type.indexOf('image/') !== 0) throw new Error('Choose an image file, such as a JPEG or PNG photo.');
    if (file.size > 25 * 1024 * 1024) throw new Error('That photo is larger than 25 MB. Choose a smaller photo.');
    const dataUrl = await readFileAsDataUrl(file);
    let img;
    try {
      img = await loadImage(dataUrl);
    } catch (error) {
      throw new Error('This image could not be read. Use a JPEG or PNG photo.');
    }
    const sourceW = img.naturalWidth || img.width;
    const sourceH = img.naturalHeight || img.height;
    if (!sourceW || !sourceH) throw new Error('This image could not be read. Use a JPEG or PNG photo.');
    const maxEdge = 640;
    const scale = Math.min(1, maxEdge / Math.max(sourceW, sourceH));
    const w = Math.max(1, Math.round(sourceW * scale));
    const h = Math.max(1, Math.round(sourceH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f5f2ea';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const data = canvas.toDataURL('image/jpeg', 0.62);
    if (data.length > 1800000) throw new Error('The processed photo is too large to store. Choose a smaller photo.');
    return { data: data, w: w, h: h };
  }

  photoInput.addEventListener('change', async function (event) {
    const file = event.target.files && event.target.files[0];
    const target = ui.photoTarget;
    event.target.value = '';
    ui.photoTarget = null;
    if (!file || !target) return;
    const project = getCurrentProject();
    if (!project) return;
    if (target.snapshotDraft) {
      const button = document.getElementById('snap-photo-field') ? document.querySelector('[data-action="pick-snapshot-photo"]') : null;
      if (button) { button.disabled = true; button.classList.add('is-busy'); }
      try {
        const photo = await fileToPhoto(file);
        if (!ui.snapDraft) ui.snapDraft = { photo: null };
        ui.snapDraft.photo = photo;
        paintSnapPhotoField();
        toast('Photo attached to the snapshot.', 'success');
      } catch (error) {
        toast(error.message || 'Could not add the photo.', 'error', 5000);
        if (button) { button.disabled = false; button.classList.remove('is-busy'); }
      }
      return;
    }
    if (target.runDraft) {
      const button = appEl.querySelector('[data-action="pick-run-photo"]');
      if (button) { button.disabled = true; button.classList.add('is-busy'); }
      try {
        const photo = await fileToPhoto(file);
        if (ui.runDraft) {
          ui.runDraft.photo = photo;
          paintRunPhotoField();
        }
        toast('Photo attached to the test run.', 'success');
      } catch (error) {
        toast(error.message || 'Could not add the photo.', 'error', 5000);
        if (button) { button.disabled = false; button.classList.remove('is-busy'); }
      }
      return;
    }
    if (target.customId) {
      const list = project.customChecks || [];
      const item = list.find(function (c) { return c.id === target.customId; });
      if (!item) return;
      const button = appEl.querySelector('[data-action="pick-custom-photo"][data-id="' + target.customId + '"]');
      if (button) { button.disabled = true; button.classList.add('is-busy'); }
      try {
        const photo = await fileToPhoto(file);
        const previous = item.photo;
        S.setCustomCheckPhoto(project, target.customId, photo);
        if (!commit()) {
          S.setCustomCheckPhoto(project, target.customId, previous);
          commit();
          toast('Photo not saved. Browser storage is full. Remove a photo or download a backup first.', 'error', 5200);
          rerender();
          return;
        }
        rerender();
        toast('Photo attached.', 'success');
      } catch (error) {
        toast(error.message || 'Could not add the photo.', 'error', 5000);
        if (button) { button.disabled = false; button.classList.remove('is-busy'); }
      }
      return;
    }
    const rec = project.checklist[target.itemId];
    if (!rec) return;
    const button = appEl.querySelector('[data-action="pick-photo"][data-item="' + target.itemId + '"]');
    if (button) { button.disabled = true; button.classList.add('is-busy'); }
    try {
      const photo = await fileToPhoto(file);
      const previous = rec.photo;
      S.setCheckPhoto(project, target.itemId, photo);
      if (!commit()) {
        S.setCheckPhoto(project, target.itemId, previous);
        commit();
        toast('Photo not saved. Browser storage is full. Remove a photo or download a backup first.', 'error', 5200);
        rerender();
        return;
      }
      rerender();
      toast('Photo attached to ' + RO.CHECK_INDEX[target.itemId].item.code + '.', 'success');
    } catch (error) {
      toast(error.message || 'Could not add the photo.', 'error', 5000);
      if (button) { button.disabled = false; button.classList.remove('is-busy'); }
    }
  });

  importInput.addEventListener('change', function (event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) handleImportFile(file);
  });

  if (verifyInput) {
    verifyInput.addEventListener('change', function (event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) handleVerifyFile(file);
    });
  }

  if (digestInput) {
    digestInput.addEventListener('change', function (event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) handleVerifyDigest(file);
    });
  }

  if (snapshotInput) {
    snapshotInput.addEventListener('change', function (event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) handleSnapshotImportFile(file);
    });
  }

  /* ================= Textarea auto-grow ================= */

  function autoGrow(textarea) {
    textarea.style.height = 'auto';
    const next = Math.min(Math.max(textarea.scrollHeight, 44), 190);
    textarea.style.height = next + 'px';
  }

  /* ================= App events ================= */

  function restoreIssueStatus(issueId, previous) {
    const project = getCurrentProject();
    if (!project) return;
    const issue = project.issues.find(function (item) { return item.id === issueId; });
    if (!issue) return;
    const stamp = new Date().toISOString();
    issue.status = previous.status;
    issue.resolvedAt = previous.resolvedAt || null;
    issue.updatedAt = stamp;
    S.touchProject(project, stamp);
    commit();
    rerender();
    toast('Issue status restored.', 'default', 2600);
  }

  function activeFaultLabels(st) {
    const names = RO.Sim.FAULTS.filter(function (fault) { return st.faults[fault.id]; }).map(function (fault) { return fault.label; });
    return names.length ? names.join(', ') : 'none';
  }

  function snapshotDecision(target, kind) {
    const project = getCurrentProject();
    if (!project) return;
    if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off first.', 'warn'); return; }
    const card = target.closest ? target.closest('.snapshot-card') : null;
    const input = card ? card.querySelector('.snap-approver') : null;
    const by = input ? input.value.trim() : '';
    if (!by) {
      if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
      toast(kind === 'approve' ? 'Enter the approver name before you approve.' : 'Enter your name before you reject.', 'warn', 3600);
      return;
    }
    try {
      if (kind === 'approve') S.approveSnapshot(project, target.dataset.id, { by: by });
      else S.rejectSnapshot(project, target.dataset.id, { by: by });
      commit();
      rerender();
      toast(kind === 'approve' ? 'Snapshot approved by ' + by + '. Use SIMULATED APPLY inside the simulator.' : 'Snapshot rejected by ' + by + '. No change was made.', kind === 'approve' ? 'success' : 'default', 4200);
    } catch (error) {
      toast(error.message || 'The decision could not be saved.', 'error', 4600);
    }
  }

  const ACTIONS = {
    'new-project': function () { openProjectModal(null); },
    'edit-project': function () { const project = getCurrentProject(); if (project) openProjectModal(project); },
    'load-demo': function () {
      const project = S.loadDemo();
      const saved = commit();
      location.hash = '#/p/' + project.id + '/checklist';
      toast(saved ? 'Demo project loaded. Explore the checklist, issues, settings and signed report.' : 'Demo project loaded in this tab, but browser storage failed.', saved ? 'success' : 'error', 4600);
    },
    'delete-project': async function (target) {
      const project = S.getProject(target.dataset.id);
      if (!project) return;
      const stats = S.getStats(project);
      const ok = await confirmDialog({
        kicker: 'DELETE PROJECT',
        title: 'Delete this project?',
        message: 'This removes "' + project.customer + '" from this browser, including its checklist, photos, issues, settings and signature. Download a JSON backup first if you need a copy.' + (stats.signed ? ' The project is signed.' : ''),
        confirmLabel: 'Delete project',
        cancelLabel: 'Keep project'
      });
      if (!ok) return;
      const index = S.state.projects.findIndex(function (item) { return item.id === project.id; });
      const snapshot = JSON.parse(JSON.stringify(project));
      S.deleteProject(project.id);
      const saved = commit();
      ui.signoffDraft = null;
      rerender();
      let undone = false;
      toast(saved ? 'Project deleted.' : 'Project removed from this tab, but browser storage failed.', saved ? 'success' : 'error', 7000, {
        label: 'Undo',
        onClick: function () {
          if (undone) return;
          undone = true;
          const restored = JSON.parse(JSON.stringify(snapshot));
          S.putImportedProject(restored);
          if (index > 0 && index <= S.state.projects.length) {
            // move restored to original position
            const i = S.state.projects.findIndex(function (item) { return item.id === restored.id; });
            if (i !== -1 && i !== index) {
              const [moved] = S.state.projects.splice(i, 1);
              S.state.projects.splice(Math.min(index, S.state.projects.length), 0, moved);
            }
          }
          commit();
          rerender();
          toast('Project restored.', 'success', 3000);
        }
      });
    },
    'set-result': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const itemId = target.dataset.item;
      const result = target.dataset.result;
      const outcome = S.setCheckResult(project, itemId, result);
      const saved = commit();
      rerender();
      if (outcome.event === 'created') toast('Failed check opened a new issue in the issues log.', 'warn', 4200);
      else if (outcome.event === 'reopened') toast('Failed check reopened the linked issue.', 'warn', 4200);
      else if (outcome.event === 'resolved') toast('Linked issue marked resolved.', 'success', 3600);
      else if (!saved) toast('Change could not be saved. Browser storage is full.', 'error', 4600);
    },
    'jump-group': function (target) {
      let section = document.getElementById('group-' + target.dataset.group);
      if (!section && (ui.checkFilter !== 'all' || ui.checkQuery)) {
        ui.checkFilter = 'all';
        ui.checkQuery = '';
        rerender();
        section = document.getElementById('group-' + target.dataset.group);
      }
      if (!section) return;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      section.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    },
    'set-check-filter': function (target) {
      const value = target.dataset.filter;
      ui.checkFilter = ['all', 'todo', 'failed'].indexOf(value) !== -1 ? value : 'all';
      rerender();
    },
    'clear-check-search': function () {
      ui.checkQuery = '';
      ui.focusSearch = true;
      rerender();
    },
    'clear-issue-search': function () {
      ui.issueQuery = '';
      ui.issueSeverity = 'all';
      ui.focusIssueSearch = true;
      rerender();
    },
    'set-issue-severity': function (target) {
      const value = target.dataset.severity;
      ui.issueSeverity = ['all', 'critical', 'major', 'minor'].indexOf(value) !== -1 ? value : 'all';
      rerender();
    },
    'clear-project-search': function () {
      ui.projectQuery = '';
      ui.focusProjectSearch = true;
      rerender();
    },
    'duplicate-project': function () {
      const src = getCurrentProject();
      if (!src) return;
      const copy = S.duplicateProject(src.id);
      if (!copy) return;
      commit();
      toast('Project duplicated.', 'success', 3000);
      location.hash = '#/p/' + copy.id + '/checklist';
    },
    'export-csv': function () { handleExportCsv(); },
    'reload-app': function () { location.reload(); },
    'jump-issues': function () { location.hash = '#/p/' + ui.route.projectId + '/issues'; },
    'goto-next-check': function () {
      const project = getCurrentProject();
      if (!project) return;
      const next = firstUncheckedItem(project);
      if (!next) return;
      let el = appEl.querySelector('.check-item[data-check-id="' + next.id + '"]');
      if (!el && (ui.checkFilter !== 'all' || ui.checkQuery)) {
        ui.checkFilter = 'all';
        ui.checkQuery = '';
        rerender();
        el = appEl.querySelector('.check-item[data-check-id="' + next.id + '"]');
      }
      if (!el) return;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      el.classList.add('is-next');
      setTimeout(function () { el.classList.remove('is-next'); }, 2600);
      const passButton = el.querySelector('[data-result="pass"]');
      if (passButton) {
        try { passButton.focus({ preventScroll: true }); } catch (error) { /* focus is optional */ }
      }
    },
    'pick-photo': function (target) {
      ui.photoTarget = { itemId: target.dataset.item };
      photoInput.value = '';
      photoInput.click();
    },
    'remove-photo': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const rec = project.checklist[target.dataset.item];
      if (!rec) return;
      S.setCheckPhoto(project, target.dataset.item, null);
      if (!commit()) { toast('Could not save that change. Browser storage is full.', 'error', 4600); }
      rerender();
      toast('Photo removed.', 'default', 2600);
    },
    'add-issue': function () { openIssueModal(null); },
    'add-custom-check': function () { openCustomCheckModal(null); },
    'edit-custom-check': function (target) {
      const project = getCurrentProject();
      const item = project && (project.customChecks || []).find(function (c) { return c.id === target.dataset.id; });
      if (item) openCustomCheckModal(item);
    },
    'delete-custom-check': async function (target) {
      const project = getCurrentProject();
      const item = project && (project.customChecks || []).find(function (c) { return c.id === target.dataset.id; });
      if (!item) return;
      const ok = await confirmDialog({
        kicker: 'DELETE CUSTOM CHECK',
        title: 'Delete this custom check?',
        message: 'This removes "' + item.title + '" from this project. Any issue it opened stays in the issues log. This cannot be undone.',
        confirmLabel: 'Delete check',
        cancelLabel: 'Keep check'
      });
      if (!ok) return;
      S.deleteCustomCheck(project, item.id);
      const saved = commit();
      rerender();
      toast(saved ? 'Custom check deleted.' : 'Custom check removed in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
    },
    'set-custom-result': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const outcome = S.setCustomCheckResult(project, target.dataset.id, target.dataset.result);
      const saved = commit();
      rerender();
      if (outcome.event === 'created') toast('Failed check opened a new issue in the issues log.', 'warn', 4200);
      else if (outcome.event === 'reopened') toast('Failed check reopened the linked issue.', 'warn', 4200);
      else if (outcome.event === 'resolved') toast('Linked issue marked resolved.', 'success', 3600);
      else if (!saved) toast('Change could not be saved. Browser storage is full.', 'error', 4600);
    },
    'pick-custom-photo': function (target) {
      ui.photoTarget = { customId: target.dataset.id };
      photoInput.value = '';
      photoInput.click();
    },
    'remove-custom-photo': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      S.setCustomCheckPhoto(project, target.dataset.id, null);
      if (!commit()) { toast('Could not save that change. Browser storage is full.', 'error', 4600); }
      rerender();
      toast('Photo removed.', 'default', 2600);
    },
    'open-templates': function () { openTemplatesModal(); },
    'open-targets': function () { openTargetsModal(); },
    'verify-file': function () { if (verifyInput) { verifyInput.value = ''; verifyInput.click(); } },
    'run-timer-toggle': function () {
      const project = getCurrentProject();
      const draft = ui.runDraft;
      if (!project || !draft) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to edit test runs.', 'warn'); return; }
      if (draft.running) {
        draft.elapsedMs = currentRunElapsedMs();
        draft.running = false;
        stopRunTimer();
        if (draft.elapsedMs < 50) draft.elapsedMs = 0;
        finalizeTimerValue();
      } else {
        draft.running = true;
        draft.startedPerf = performance.now();
        if (!draft.startedAt) draft.startedAt = new Date().toISOString();
        stopRunTimer();
        runTimerHandle = setInterval(function () {
          const el = document.getElementById('run-timer-value');
          if (el && ui.runDraft) el.textContent = fmtStopwatch(currentRunElapsedMs());
        }, 100);
        syncRunFormDom();
      }
    },
    'run-timer-reset': function () {
      const draft = ui.runDraft;
      if (!draft) return;
      stopRunTimer();
      draft.running = false;
      draft.elapsedMs = 0;
      draft.actual = '';
      draft.startedAt = null;
      if (!draft.resultTouched) draft.result = 'pass';
      syncRunFormDom();
    },
    'run-intervention': function (target) {
      const draft = ui.runDraft;
      if (!draft) return;
      const delta = target.dataset.delta === '-1' ? -1 : 1;
      draft.interventions = Math.max(0, Math.min(9999, draft.interventions + delta));
      syncRunFormDom();
    },
    'run-set-result': function (target) {
      const draft = ui.runDraft;
      if (!draft) return;
      draft.result = target.dataset.result === 'fail' ? 'fail' : 'pass';
      draft.resultTouched = true;
      syncRunFormDom();
    },
    'pick-run-photo': function () {
      ui.photoTarget = { runDraft: true };
      photoInput.value = '';
      photoInput.click();
    },
    'remove-run-photo': function () {
      if (!ui.runDraft) return;
      ui.runDraft.photo = null;
      paintRunPhotoField();
    },
    'save-run': function () {
      const project = getCurrentProject();
      const draft = ui.runDraft;
      if (!project || !draft) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to edit test runs.', 'warn'); return; }
      const errorEl = document.getElementById('run-error');
      clearFormError(errorEl);
      if (draft.running) {
        setFormError(errorEl, 'Stop the timer before you save this run.', document.getElementById('run-timer-toggle'));
        return;
      }
      const missionInput = document.getElementById('run-mission');
      const actualInput = document.getElementById('run-actual');
      const data = {
        mission: draft.mission,
        targetSeconds: draft.targetSeconds,
        actualSeconds: draft.actual,
        result: draft.result,
        interventions: draft.interventions,
        note: draft.note,
        photo: draft.photo,
        startedAt: draft.startedAt
      };
      if (missionInput) missionInput.removeAttribute('aria-invalid');
      if (actualInput) actualInput.removeAttribute('aria-invalid');
      try {
        if (draft.editingId) S.updateRun(project, draft.editingId, data);
        else S.addRun(project, data);
      } catch (error) {
        const msg = error.message || 'The run could not be saved.';
        if (/mission name/i.test(msg) && missionInput) {
          missionInput.setAttribute('aria-invalid', 'true');
          setFormError(errorEl, msg, missionInput);
        } else if (actualInput) {
          actualInput.setAttribute('aria-invalid', 'true');
          setFormError(errorEl, msg, actualInput);
        } else {
          setFormError(errorEl, msg);
        }
        return;
      }
      const saved = commit();
      const wasEditing = !!draft.editingId;
      const target = draft.targetSeconds;
      resetRunDraft(project);
      rerender();
      toast(saved ? (wasEditing ? 'Test run updated.' : 'Test run saved.' + (target === null ? ' Set a target cycle time for the results.' : '')) : 'Test run saved in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
    },
    'cancel-edit-run': function () {
      const project = getCurrentProject();
      if (!project) return;
      resetRunDraft(project);
      rerender();
    },
    'edit-run': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to edit test runs.', 'warn'); return; }
      const run = (project.runs || []).find(function (item) { return item.id === target.dataset.id; });
      if (!run) return;
      stopRunTimer();
      ui.runDraft = {
        projectId: project.id,
        editingId: run.id,
        mission: run.mission,
        running: false,
        startedPerf: 0,
        startedAt: run.startedAt,
        elapsedMs: Math.round((run.actualSeconds || 0) * 1000),
        interventions: run.interventions || 0,
        note: run.note || '',
        photo: run.photo || null,
        actual: run.actualSeconds === null || run.actualSeconds === undefined ? '' : String(run.actualSeconds),
        result: run.result === 'fail' ? 'fail' : 'pass',
        resultTouched: true,
        targetSeconds: run.targetSeconds !== null && run.targetSeconds !== undefined ? run.targetSeconds : targetSecondsFor(project)
      };
      rerender(0);
      const form = document.getElementById('run-form');
      if (form) {
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        form.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }
      toast('Editing test run. Change the fields and save.', 'default', 2600);
    },
    'delete-run': async function (target) {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to edit test runs.', 'warn'); return; }
      const run = (project.runs || []).find(function (item) { return item.id === target.dataset.id; });
      if (!run) return;
      const ok = await confirmDialog({
        kicker: 'DELETE TEST RUN',
        title: 'Delete this test run?',
        message: 'This removes "' + run.mission + '" (' + fmtSeconds(run.actualSeconds, 1) + ' s) from the measured results. This cannot be undone.',
        confirmLabel: 'Delete run',
        cancelLabel: 'Keep run'
      });
      if (!ok) return;
      S.deleteRun(project, run.id);
      if (ui.runDraft && ui.runDraft.editingId === run.id) resetRunDraft(project);
      const saved = commit();
      rerender();
      toast(saved ? 'Test run deleted.' : 'Test run removed in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
    },
    'bulk-set': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const result = target.dataset.result === 'na' ? 'na' : 'pass';
      const changes = S.bulkSetRemaining(project, result);
      const saved = commit();
      rerender();
      if (!changes.length) return;
      const label = result === 'na' ? 'N/A' : 'Pass';
      toast(saved ? RO.fmtCount(changes.length, 'remaining check', 'remaining checks') + ' marked ' + label + '.' : 'Checks marked in this tab, but browser storage failed.', saved ? 'success' : 'error', 7000, {
        label: 'Undo',
        onClick: function () {
          const current = getCurrentProject();
          if (!current) return;
          const restored = S.undoBulkSetRemaining(current, changes);
          commit();
          rerender();
          toast(RO.fmtCount(restored, 'check', 'checks') + ' restored.', 'default', 2800);
        }
      });
    },
    'view-photo': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const kind = target.dataset.photoKind;
      const id = target.dataset.photoId;
      let photo = null;
      let title = 'Photo';
      let caption = '';
      if (kind === 'check') {
        const rec = project.checklist[id];
        const meta = RO.CHECK_INDEX[id];
        photo = rec && rec.photo;
        title = 'Check photo';
        caption = meta ? meta.item.code + ' - ' + meta.item.title : '';
      } else if (kind === 'custom') {
        const item = (project.customChecks || []).find(function (c) { return c.id === id; });
        photo = item && item.photo;
        title = 'Custom check photo';
        caption = item ? item.title : '';
      } else if (kind === 'issue') {
        const issue = project.issues.find(function (i) { return i.id === id; });
        photo = issue && issue.photo;
        title = 'Issue photo';
        caption = issue ? RO.shortIssueRef(issue) + ' - ' + issue.title : '';
      } else if (kind === 'run') {
        const run = (project.runs || []).find(function (r) { return r.id === id; });
        photo = run && run.photo;
        title = 'Test run photo';
        caption = run ? run.mission + ' - ' + fmtSeconds(run.actualSeconds, 1) + ' s' : '';
      } else if (kind === 'snapshot') {
        const snap = findSnapshotById(project, id);
        photo = snap && snap.photo;
        title = 'Snapshot photo';
        caption = snap ? S.snapshotRef(snap) + ' - ' + snap.mission : '';
      }
      if (!photo) return;
      openModal(
        '<div class="modal-head">' +
          '<div><p class="eyebrow">EVIDENCE PHOTO</p><h2 id="modal-title">' + esc(title) + '</h2></div>' +
          '<button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">' + icon('x', 20) + '</button>' +
        '</div>' +
        '<div class="modal-body photo-modal-body">' +
          (caption ? '<p class="photo-modal-caption">' + esc(caption) + '</p>' : '') +
          '<img class="photo-modal-img" src="' + esc(photo.data) + '" alt="' + esc(caption || title) + '">' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="close-modal">Close</button></div>'
      );
    },
    'edit-issue': function (target) {
      const project = getCurrentProject();
      const issue = project && project.issues.find(function (item) { return item.id === target.dataset.id; });
      if (issue) openIssueModal(issue);
    },
    'resolve-issue': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const issue = project.issues.find(function (item) { return item.id === target.dataset.id; });
      if (!issue) return;
      const previous = { status: issue.status, resolvedAt: issue.resolvedAt };
      S.setIssueStatus(project, issue.id, 'resolved');
      const saved = commit();
      rerender();
      toast(saved ? 'Issue marked resolved.' : 'Issue marked resolved in this tab, but browser storage failed.', saved ? 'success' : 'error', 6500, {
        label: 'Undo',
        onClick: function () { restoreIssueStatus(issue.id, previous); }
      });
    },
    'reopen-issue': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      const issue = project.issues.find(function (item) { return item.id === target.dataset.id; });
      if (!issue) return;
      const previous = { status: issue.status, resolvedAt: issue.resolvedAt };
      S.setIssueStatus(project, issue.id, 'open');
      const saved = commit();
      rerender();
      toast(saved ? 'Issue reopened.' : 'Issue reopened in this tab, but browser storage failed.', saved ? 'success' : 'error', 6500, {
        label: 'Undo',
        onClick: function () { restoreIssueStatus(issue.id, previous); }
      });
    },
    'delete-issue': async function (target) {
      const project = getCurrentProject();
      const issue = project && project.issues.find(function (item) { return item.id === target.dataset.id; });
      if (!issue) return;
      const source = issue.auto && issue.fromChecklist ? S.checkRef(project, issue.fromChecklist) : null;
      const linkedRec = source && source.rec;
      if (linkedRec && linkedRec.result === 'fail') {
        messageDialog('This issue stays linked to a failed check', 'The issue comes from check ' + source.code + '. Change that check to Pass or N/A first. That closes the issue, and you can delete it afterwards if you still need to.');
        return;
      }
      const ok = await confirmDialog({
        kicker: 'DELETE ISSUE',
        title: 'Delete this issue?',
        message: 'This removes "' + issue.title + '" from the issues log. ' + (issue.fromChecklist ? 'The linked checklist result is not changed.' : 'This cannot be undone.'),
        confirmLabel: 'Delete issue',
        cancelLabel: 'Keep issue'
      });
      if (!ok) return;
      const index = project.issues.findIndex(function (item) { return item.id === issue.id; });
      const snapshot = JSON.parse(JSON.stringify(issue));
      S.deleteIssue(project, issue.id);
      const saved = commit();
      rerender();
      toast(saved ? 'Issue deleted.' : 'Issue removed from this tab, but browser storage failed.', saved ? 'success' : 'error', 7000, {
        label: 'Undo',
        onClick: function () {
          const p = getCurrentProject();
          if (!p || p.issues.some(function (item) { return item.id === snapshot.id; })) return;
          const at = Math.max(0, Math.min(index, p.issues.length));
          p.issues.splice(at, 0, JSON.parse(JSON.stringify(snapshot)));
          S.touchProject(p);
          commit();
          rerender();
          toast('Issue restored.', 'success', 2600);
        }
      });
    },
    'set-issue-filter': function (target) {
      ui.issueFilter = target.dataset.filter;
      rerender();
    },
    'edit-setting': function (target) { openSettingModal(target.dataset.id); },
    'clear-signature': function () { clearSignaturePad(); },
    'clear-signoff': async function () {
      const project = getCurrentProject();
      if (!project || !project.signoff) return;
      const ok = await confirmDialog({
        kicker: 'CLEAR SIGN-OFF',
        title: 'Clear the customer sign-off?',
        message: 'This removes the signature, the typed name and the accepted-issues list. An earlier-sign-off record is kept for the history. You can sign again, but the PDF export stays off until a new signature is recorded.',
        confirmLabel: 'Clear sign-off',
        cancelLabel: 'Keep sign-off'
      });
      if (!ok) return;
      S.clearSignoff(project);
      const saved = commit();
      ui.signoffDraft = null;
      rerender();
      toast(saved ? 'Sign-off cleared. You can sign again.' : 'Sign-off cleared in this tab, but browser storage failed.', saved ? 'success' : 'error', 4200);
    },
    'verify-audit': function () {
      const project = getCurrentProject();
      if (!project) return;
      const audit = S.verifyAudit(project);
      const statusEl = document.getElementById('audit-status');
      const msgEl = document.getElementById('audit-message');
      if (statusEl) { statusEl.dataset.auditState = audit.ok ? 'valid' : 'broken'; statusEl.textContent = audit.ok ? 'CHAIN VALID' : 'CHAIN BROKEN'; }
      if (msgEl) { msgEl.dataset.auditState = audit.ok ? 'valid' : 'broken'; msgEl.textContent = audit.message; }
      toast(audit.message, audit.ok ? 'success' : 'error', 4200);
    },
    'snapshot-approve': function (target) { snapshotDecision(target, 'approve'); },
    'snapshot-reject': function (target) { snapshotDecision(target, 'reject'); },
    'pick-snapshot-photo': function () {
      ui.photoTarget = { snapshotDraft: true };
      photoInput.value = '';
      photoInput.click();
    },
    'remove-snapshot-photo': function () {
      if (ui.snapDraft) ui.snapDraft.photo = null;
      paintSnapPhotoField();
    },
    'import-snapshot': function () {
      if (!snapshotInput) return;
      const project = getCurrentProject();
      if (project && isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to import a snapshot.', 'warn'); return; }
      snapshotInput.value = '';
      snapshotInput.click();
    },
    'sim-fault': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      sim.engine.toggleFault(target.dataset.fault);
      rerender();
    },
    'sim-start': function () {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const targetSeconds = targetSecondsFor(project);
      if (!targetSeconds) { toast('Set a target cycle time in Run tests before you start the simulator.', 'warn', 4200); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      const input = document.getElementById('sim-mission');
      if (input) sim.missionInput = input.value.trim();
      const mission = sim.missionInput || 'Simulated mission';
      sim.engine.startMission({ mission: mission, targetSeconds: targetSeconds });
      setSimCaption('Mission started: ' + mission + '. Target ' + targetSeconds + ' s. Faults active: ' + activeFaultLabels(sim.engine.getState()) + '.');
      rerender();
    },
    'sim-intervention': function () {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      sim.engine.logIntervention();
      updateSimDom();
    },
    'sim-abort': function () {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      const run = sim.engine.abortMission();
      if (run) setSimCaption('Mission aborted and recorded as FAIL: ' + run.actualSeconds + ' s against the ' + (run.targetSeconds === null ? 'set' : run.targetSeconds + ' s') + ' target.');
      rerender();
    },
    'sim-reset': function () {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      sim.engine.reset();
      setSimCaption('Simulator reset. Robot at Dock 1, faults cleared, battery 100%. Recorded runs, snapshots and audit entries are kept.');
      rerender();
    },
    'sim-demo': function () { runDemoScenario(); },
    'sim-apply': function (target) {
      const project = getCurrentProject();
      if (!project) return;
      if (isProjectLocked(project)) { toast('This project is signed. Clear the sign-off to use the simulator.', 'warn'); return; }
      const sim = ensureSim(project);
      if (sim.demoRunning) return;
      const snap = findSnapshotById(project, target.dataset.id);
      if (!snap) return;
      let result;
      try {
        S.recordSimulatedApply(project, snap.id, { by: (snap.decision && snap.decision.by) || project.engineer || 'Engineer' });
        result = sim.engine.applyFix(snap.proposal.fix, snap.proposal.proposedValue, { snapshotId: snap.id });
        commit();
      } catch (error) {
        toast(error.message || 'SIMULATED APPLY failed.', 'error', 5000);
        return;
      }
      setSimCaption('SIMULATED APPLY: ' + snap.proposal.fixLabel + (snap.proposal.valueText ? ' to ' + snap.proposal.valueText : '') + '. ' + (result && result.message ? result.message : '') + ' No robot was contacted.');
      rerender();
      toast((result && result.message) ? result.message : 'Simulated fix applied.', 'success', 4600);
    },
    'export-pdf': function (target) { handleExportPdf(target); },
    'export-json': function () { handleExportJson(); },
    'export-digest': function () { handleExportDigest(); },
    'verify-digest': function () { if (digestInput) { digestInput.value = ''; digestInput.click(); } },
    'copy-summary': function () { handleCopySummary(); },
    'export-all-json': function () { handleExportAll(); },
    'export-all': function () { handleExportAll(); },
    'import-json': function () { importInput.value = ''; importInput.click(); }
  };

  appEl.addEventListener('click', function (event) {
    const target = event.target.closest('[data-action]');
    if (!target || !appEl.contains(target) || target.disabled) return;
    const handler = ACTIONS[target.dataset.action];
    if (handler) {
      event.preventDefault();
      handler(target);
    }
  });

  appEl.addEventListener('change', function (event) {
    if (event.target && event.target.closest && event.target.closest('#signoff-form')) {
      captureSignoffDraft();
      return;
    }
    const sortSelect = event.target && event.target.closest ? event.target.closest('#project-sort') : null;
    if (sortSelect) {
      ui.projectSort = sortSelect.value;
      rerender();
      return;
    }
    const multSelect = event.target && event.target.closest ? event.target.closest('#sim-multiplier') : null;
    if (multSelect && ui.sim) {
      const value = Number(multSelect.value);
      if (isFinite(value) && value >= 1 && value <= 20) ui.sim.multiplier = value;
      return;
    }
  });

  appEl.addEventListener('input', function (event) {
    if (event.target && event.target.closest && event.target.closest('#signoff-form')) {
      captureSignoffDraft();
      return;
    }
    const simMission = event.target.closest ? event.target.closest('#sim-mission') : null;
    if (simMission) {
      if (ui.sim) ui.sim.missionInput = simMission.value;
      return;
    }
    const runMission = event.target.closest ? event.target.closest('#run-mission') : null;
    if (runMission) {
      if (ui.runDraft) ui.runDraft.mission = runMission.value;
      return;
    }
    const runActual = event.target.closest ? event.target.closest('#run-actual') : null;
    if (runActual) {
      const draft = ui.runDraft;
      if (draft) {
        draft.actual = runActual.value;
        const n = parseFloat(runActual.value);
        if (!draft.resultTouched && draft.targetSeconds !== null && isFinite(n) && n > 0) draft.result = n > draft.targetSeconds ? 'fail' : 'pass';
        syncRunFormDom();
      }
      return;
    }
    const runNote = event.target.closest ? event.target.closest('#run-note') : null;
    if (runNote) {
      if (ui.runDraft) ui.runDraft.note = runNote.value;
      return;
    }
    const searchInput = event.target.closest ? event.target.closest('#check-search') : null;
    if (searchInput) {
      ui.checkQuery = searchInput.value.slice(0, 80);
      ui.focusSearch = true;
      rerender();
      return;
    }
    const issueSearch = event.target.closest ? event.target.closest('#issue-search') : null;
    if (issueSearch) {
      ui.issueQuery = issueSearch.value.slice(0, 80);
      ui.focusIssueSearch = true;
      rerender();
      return;
    }
    const projectSearch = event.target.closest ? event.target.closest('#project-search') : null;
    if (projectSearch) {
      ui.projectQuery = projectSearch.value.slice(0, 80);
      ui.focusProjectSearch = true;
      rerender();
      return;
    }
    const textarea = event.target.closest ? event.target.closest('textarea[data-notes-for], textarea[data-custom-notes-for]') : null;
    if (!textarea) return;
    const project = getCurrentProject();
    if (!project) return;
    if (textarea.dataset.customNotesFor) {
      S.setCustomCheckNotes(project, textarea.dataset.customNotesFor, textarea.value);
    } else {
      S.setCheckNotes(project, textarea.dataset.notesFor, textarea.value);
    }
    autoGrow(textarea);
    scheduleSave();
  });

  appEl.addEventListener('focusout', function (event) {
    if (event.target && event.target.matches && event.target.matches('textarea[data-notes-for]')) flushSave();
  });

  appEl.addEventListener('submit', function (event) {
    if (event.target && event.target.id === 'signoff-form') {
      event.preventDefault();
      handleSignoffSubmit(event.target);
    }
    if (event.target && event.target.id === 'run-form') event.preventDefault();
    if (event.target && event.target.id === 'snapshot-form') {
      event.preventDefault();
      handleSnapshotFormSubmit(event.target);
    }
  });

  modalRoot.addEventListener('click', function (event) {
    const backdrop = modalRoot.querySelector('.modal-backdrop');
    if (!backdrop) return;
    if (event.target === backdrop) {
      closeModal(false);
      return;
    }
    const closer = event.target.closest('[data-action="close-modal"]');
    if (closer) closeModal(false);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === '/' && !ui.activeModal) {
      const target = event.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        const searchId = document.getElementById('check-search') ? 'check-search'
          : (document.getElementById('issue-search') ? 'issue-search'
          : (document.getElementById('project-search') ? 'project-search' : null));
        if (searchId) {
          event.preventDefault();
          const el = document.getElementById(searchId);
          if (el) { el.focus(); const len = el.value.length; try { el.setSelectionRange(len, len); } catch (e) { /* not fatal */ } }
          return;
        }
      }
    }
    if (!ui.activeModal) return;
    const modal = modalRoot.querySelector('.modal');
    if (!modal) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.prototype.slice.call(modal.querySelectorAll('button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])')).filter(function (el) { return el.offsetParent !== null; });
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener('hashchange', handleRouteChange);
  window.addEventListener('pagehide', flushSave);
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushSave();
  });

  /* ================= Start ================= */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('./sw.js').then(function (registration) {
      function handleUpdate() {
        if (registration.waiting) showUpdateBanner();
      }
      handleUpdate();
      registration.addEventListener('updatefound', function () {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', function () {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner();
        });
      });
    }).catch(function () { /* the app still works online without the offline cache */ });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      // A new service worker took control; offer a reload rather than forcing one.
      showUpdateBanner();
    });
  }

  function init() {
    S.init();
    updateNetState();
    window.addEventListener('online', updateNetState);
    window.addEventListener('offline', updateNetState);
    if (updateBannerEl) {
      updateBannerEl.addEventListener('click', function (event) {
        const target = event.target.closest('[data-action]');
        if (target && target.dataset.action === 'reload-app') location.reload();
      });
    }
    if (!S.meta.storageAvailable) {
      updateSaveIndicator('error');
    } else {
      updateSaveIndicator('initial');
    }
    updateStorageBanner();

    let route = parseRoute();
    if (!route) {
      history.replaceState(null, '', '#/projects');
      route = { view: 'projects', projectId: null, tab: null };
    }
    I18n.init();
    initMarketingNav();
    paint(route, 0);

    if (S.meta.warning) toast(S.meta.warning, 'warn', 6000);

    window.addEventListener('load', registerServiceWorker);
    if (document.readyState === 'complete') registerServiceWorker();

    setTimeout(function () { RO.Pdf.preload(); }, 300);
  }

  init();
})();
