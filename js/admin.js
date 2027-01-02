/* Caranthir - private lead inbox and marketing analytics admin page.
   Auth: Bearer token kept only in sessionStorage ('caranthir.admin.token').
   All text from the API is inserted with textContent (no innerHTML for data). */
(function () {
  'use strict';

  var TOKEN_KEY = 'caranthir.admin.token';
  var STATUSES = ['new', 'contacted', 'qualified', 'archived'];
  var STATUS_LABEL = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', archived: 'Archived' };
  var ROBOT_LABEL = {
    amr: 'AMR',
    agv: 'AGV',
    arm: 'Robot arms',
    asrs: 'Warehouse automation (AS/RS)',
    mobile_manipulation: 'Mobile manipulation',
    other: 'Other'
  };
  var SECTION_LABEL = {
    top: 'Hero',
    hero: 'Hero',
    'sec-problem': 'The problem',
    'sec-how': 'How Caranthir works',
    'sec-demo': 'Interactive demo',
    'sec-acceptance': 'Acceptance testing',
    'sec-performance': 'Performance tracking',
    'sec-issues': 'Issues and configuration',
    'sec-evidence': 'Evidence and handover',
    'sec-audience': 'Who it is for',
    'sec-faq': 'FAQ',
    'sec-contact': 'Request a demonstration'
  };

  var state = {
    token: '',
    tab: 'leads',
    leads: [],
    leadsLoaded: false,
    leadsLoading: false,
    leadsError: '',
    filter: 'all',
    query: '',
    analyticsDays: 30,
    analytics: null,
    analyticsLoaded: false,
    analyticsLoading: false,
    analyticsError: ''
  };
  var els = {};

  function byId(id) { return document.getElementById(id); }

  /* ---------- Tiny DOM helpers ---------- */
  function append(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(parent, c); }); return; }
    if (child instanceof Node) { parent.appendChild(child); return; }
    parent.appendChild(document.createTextNode(String(child)));
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    });
    for (var i = 2; i < arguments.length; i += 1) append(el, arguments[i]);
    return el;
  }

  /* ---------- Token storage (sessionStorage only) ---------- */
  function readToken() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function writeToken(t) { try { sessionStorage.setItem(TOKEN_KEY, t); } catch (e) { /* storage blocked */ } }
  function dropToken() { try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } }

  /* ---------- API ---------- */
  function request(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    var token = opts.token !== undefined ? opts.token : state.token;
    if (token) headers.Authorization = 'Bearer ' + token;
    var init = { method: opts.method || 'GET', headers: headers, cache: 'no-store', credentials: 'same-origin' };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { ok: res.ok, status: res.status, data: data };
      });
    });
  }

  /* ---------- Formatting ---------- */
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-GB'); }

  function fmtDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function titleCase(s) {
    s = String(s || '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  function safeWebsite(url) {
    var s = String(url || '').trim();
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : 'https://' + s.replace(/^\/+/, '');
  }

  function websiteLabel(url) {
    return String(url || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }

  function stamp() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  /* ---------- Toast ---------- */
  function toast(message, tone) {
    if (!els.toastRoot) return;
    var el = h('div', { class: 'toast', text: message });
    if (tone === 'error') el.dataset.tone = 'error';
    els.toastRoot.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3200);
  }

  /* ---------- Gate / session ---------- */
  function showGateError(message) {
    if (message) {
      els.gateError.textContent = message;
      els.gateError.hidden = false;
    } else {
      els.gateError.textContent = '';
      els.gateError.hidden = true;
    }
  }

  function showGate(message) {
    state.token = '';
    els.topActions.hidden = true;
    els.appView.hidden = true;
    els.gateView.hidden = false;
    els.gateSubmit.disabled = false;
    els.gateSubmit.textContent = 'Unlock';
    showGateError(message || '');
    setTimeout(function () { try { els.gateToken.focus(); } catch (e) { /* ignore */ } }, 0);
  }

  function onUnlock(ev) {
    ev.preventDefault();
    var token = els.gateToken.value.trim();
    if (!token) {
      showGateError('Enter the admin access token.');
      els.gateToken.focus();
      return;
    }
    showGateError('');
    els.gateSubmit.disabled = true;
    els.gateSubmit.textContent = 'Checking…';
    request('/api/leads', { token: token }).then(function (res) {
      els.gateSubmit.disabled = false;
      els.gateSubmit.textContent = 'Unlock';
      if (res.ok && res.data && res.data.ok) {
        state.token = token;
        writeToken(token);
        els.gateToken.value = '';
        enterApp(res.data.leads || []);
        return;
      }
      if (res.status === 401) {
        showGateError('Token not accepted.');
        try { els.gateToken.select(); } catch (e) { /* ignore */ }
        return;
      }
      showGateError('The server returned an error (' + res.status + '). Try again shortly.');
    }).catch(function () {
      els.gateSubmit.disabled = false;
      els.gateSubmit.textContent = 'Unlock';
      showGateError('Could not reach the server. Check your connection and try again.');
    });
  }

  function resumeSession() {
    var token = readToken();
    if (!token) { showGate(''); return; }
    state.token = token;
    els.gateSubmit.disabled = true;
    els.gateSubmit.textContent = 'Checking…';
    request('/api/leads').then(function (res) {
      els.gateSubmit.disabled = false;
      els.gateSubmit.textContent = 'Unlock';
      if (res.ok && res.data && res.data.ok) { enterApp(res.data.leads || []); return; }
      dropToken();
      if (res.status === 401) { showGate('Token not accepted.'); return; }
      showGate('The server returned an error (' + res.status + '). Enter the token to try again.');
    }).catch(function () {
      els.gateSubmit.disabled = false;
      els.gateSubmit.textContent = 'Unlock';
      dropToken();
      showGate('Could not reach the server. Enter the token to try again.');
    });
  }

  function signOut(message) {
    dropToken();
    state.leads = [];
    state.leadsLoaded = false;
    state.leadsLoading = false;
    state.leadsError = '';
    state.filter = 'all';
    state.query = '';
    state.analytics = null;
    state.analyticsLoaded = false;
    state.analyticsLoading = false;
    state.analyticsError = '';
    state.tab = 'leads';
    if (els.leadSearch) els.leadSearch.value = '';
    showGate(message || '');
  }

  function handleUnauthorized() { signOut('Your session expired. Enter the token again.'); }

  function enterApp(leads) {
    els.gateView.hidden = true;
    els.gateError.hidden = true;
    els.topActions.hidden = false;
    els.appView.hidden = false;
    state.leads = Array.isArray(leads) ? leads : [];
    state.leadsLoaded = true;
    state.leadsLoading = false;
    state.leadsError = '';
    state.filter = 'all';
    state.query = '';
    state.analytics = null;
    state.analyticsLoaded = false;
    state.analyticsLoading = false;
    state.analyticsError = '';
    state.analyticsDays = 30;
    if (els.leadSearch) els.leadSearch.value = '';
    els.analyticsContent.replaceChildren();
    els.analyticsMeta.textContent = '';
    els.analyticsEmpty.hidden = true;
    els.analyticsStatus.textContent = '';
    renderAnalyticsError('');
    setTab('leads', false);
    renderLeadKpis();
    renderLeadFilters();
    renderLeadsArea();
  }

  /* ---------- Tabs ---------- */
  function setTab(tab, focus) {
    state.tab = tab;
    var isLeads = tab === 'leads';
    els.tabLeads.setAttribute('aria-selected', isLeads ? 'true' : 'false');
    els.tabAnalytics.setAttribute('aria-selected', isLeads ? 'false' : 'true');
    els.tabLeads.tabIndex = isLeads ? 0 : -1;
    els.tabAnalytics.tabIndex = isLeads ? -1 : 0;
    els.panelLeads.hidden = !isLeads;
    els.panelAnalytics.hidden = isLeads;
    if (focus) (isLeads ? els.tabLeads : els.tabAnalytics).focus();
    if (!isLeads && !state.analyticsLoaded && !state.analyticsLoading) loadAnalytics(state.analyticsDays);
  }

  function onTabKey(ev) {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Home' && ev.key !== 'End') return;
    ev.preventDefault();
    var tab = state.tab === 'leads' ? 'analytics' : 'leads';
    if (ev.key === 'Home') tab = 'leads';
    if (ev.key === 'End') tab = 'analytics';
    setTab(tab, true);
  }

  /* ---------- Leads ---------- */
  function loadLeads() {
    state.leadsLoading = true;
    state.leadsError = '';
    renderLeadsArea();
    return request('/api/leads').then(function (res) {
      state.leadsLoading = false;
      if (res.status === 401) { handleUnauthorized(); return; }
      if (res.ok && res.data && res.data.ok) {
        state.leads = Array.isArray(res.data.leads) ? res.data.leads : [];
        state.leadsLoaded = true;
        state.leadsError = '';
        renderLeadKpis();
        renderLeadFilters();
        renderLeadsArea();
        return;
      }
      state.leadsError = 'Could not load leads (server returned ' + res.status + ').';
      renderLeadsArea();
    }).catch(function () {
      state.leadsLoading = false;
      state.leadsError = 'Could not reach the server. Check your connection and try again.';
      renderLeadsArea();
    });
  }

  function onRefresh() {
    var btn = els.refreshBtn;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Refreshing…';
    var jobs = [loadLeads()];
    if (state.tab === 'analytics' || state.analyticsLoaded) jobs.push(loadAnalytics(state.analyticsDays));
    Promise.all(jobs).then(function () {
      btn.disabled = false;
      btn.textContent = 'Refresh';
      if (state.token && !state.leadsError) toast('Inbox refreshed.');
    });
  }

  function filteredLeads() {
    var f = state.filter;
    var q = state.query.trim().toLowerCase();
    return state.leads.filter(function (l) {
      if (f !== 'all' && l.status !== f) return false;
      if (!q) return true;
      var hay = [l.name, l.company, l.email, l.challenge, l.jobTitle];
      return hay.some(function (v) { return String(v || '').toLowerCase().indexOf(q) !== -1; });
    });
  }

  function statusBadge(status) {
    var s = STATUSES.indexOf(status) !== -1 ? status : 'new';
    return h('span', { class: 'status-badge', dataset: { status: s }, text: STATUS_LABEL[s] });
  }

  function renderLeadKpis() {
    var leads = state.leads;
    var counts = { total: leads.length, new: 0, contacted: 0, qualified: 0, archived: 0 };
    leads.forEach(function (l) { if (counts[l.status] !== undefined) counts[l.status] += 1; });
    var tiles = [
      ['Total leads', counts.total, 'All demo requests', ''],
      ['New', counts.new, 'Not yet contacted', 'amber'],
      ['Contacted', counts.contacted, 'Follow-up in progress', ''],
      ['Qualified', counts.qualified, 'Active opportunities', 'green'],
      ['Archived', counts.archived, 'Closed or not a fit', '']
    ];
    els.leadKpis.replaceChildren.apply(els.leadKpis, tiles.map(function (t) {
      return h('div', { class: 'kpi', dataset: { tone: t[3] } },
        h('span', { class: 'kpi-label', text: t[0] }),
        h('span', { class: 'kpi-value', text: fmtNum(t[1]) }),
        h('span', { class: 'kpi-sub', text: t[2] })
      );
    }));
  }

  function renderLeadFilters() {
    var leads = state.leads;
    var counts = { all: leads.length, new: 0, contacted: 0, qualified: 0, archived: 0 };
    leads.forEach(function (l) { if (counts[l.status] !== undefined) counts[l.status] += 1; });
    var defs = [['all', 'All'], ['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['archived', 'Archived']];
    var frag = document.createDocumentFragment();
    defs.forEach(function (d) {
      frag.appendChild(h('button', {
        type: 'button',
        class: 'chip',
        'aria-pressed': state.filter === d[0] ? 'true' : 'false',
        onclick: function () {
          state.filter = d[0];
          renderLeadFilters();
          renderLeadsArea();
        }
      }, d[1], h('span', { class: 'chip-count', text: fmtNum(counts[d[0]]) })));
    });
    els.leadFilters.replaceChildren(frag);
  }

  function renderLeadsError(message) {
    var box = els.leadsError;
    if (!message) { box.hidden = true; box.replaceChildren(); return; }
    box.replaceChildren(
      h('span', { text: message }),
      h('button', { type: 'button', class: 'btn btn-sm', text: 'Retry', onclick: function () { loadLeads(); } })
    );
    box.hidden = false;
  }

  function renderLeadsArea() {
    var loading = state.leadsLoading;
    var err = state.leadsError;
    var loaded = state.leadsLoaded;
    els.csvBtn.disabled = !(loaded && state.leads.length > 0);
    els.jsonBtn.disabled = !(loaded && state.leads.length > 0);
    els.leadsStatus.textContent = loading ? 'Loading leads…' : '';
    renderLeadsError(err);
    els.leadsList.replaceChildren();
    if (err) { els.leadsEmpty.hidden = true; return; }
    if (loading && !loaded) { els.leadsEmpty.hidden = true; return; }
    if (!state.leads.length) {
      els.leadsEmpty.textContent = 'No demo requests yet.';
      els.leadsEmpty.hidden = false;
      return;
    }
    var filtered = filteredLeads();
    if (!filtered.length) {
      els.leadsEmpty.textContent = 'No leads match this filter or search.';
      els.leadsEmpty.hidden = false;
      return;
    }
    els.leadsEmpty.hidden = true;
    var frag = document.createDocumentFragment();
    filtered.forEach(function (lead) { frag.appendChild(leadCard(lead)); });
    els.leadsList.appendChild(frag);
  }

  function leadCard(lead) {
    var attribution = lead.attribution || {};
    var sourceParts = [attribution.channel, attribution.source, attribution.campaign, attribution.referrer].filter(function (v) {
      return v !== null && v !== undefined && String(v).trim() !== '';
    });
    var robotLabels = (Array.isArray(lead.robotTypes) ? lead.robotTypes : []).map(function (r) { return ROBOT_LABEL[r] || r; });
    var website = safeWebsite(lead.website);
    var email = String(lead.email || '');
    var name = lead.name || 'Unnamed contact';

    var card = h('article', { class: 'lead-card', 'aria-label': 'Demo request from ' + name });

    card.appendChild(h('header', { class: 'lead-head' },
      h('div', { class: 'lead-id' },
        h('span', { class: 'lead-ref', text: lead.reference || lead.id || '—' }),
        h('span', { class: 'lead-date', text: fmtDateTime(lead.receivedAt) })
      ),
      statusBadge(lead.status)
    ));

    card.appendChild(h('h3', { class: 'lead-name', text: name }));
    card.appendChild(h('p', { class: 'lead-role', text: [lead.jobTitle, lead.company].filter(Boolean).join(' · ') || '—' }));

    var emailRow = h('p', { class: 'lead-email' });
    if (email) emailRow.appendChild(h('a', { href: 'mailto:' + email, text: email }));
    else emailRow.appendChild(h('span', { class: 'cell-muted', text: 'No email' }));
    emailRow.appendChild(h('span', {
      class: lead.emailType === 'business' ? 'tag tag-business' : 'tag tag-personal',
      text: lead.emailType === 'business' ? 'Business email' : 'Personal email'
    }));
    card.appendChild(emailRow);

    var meta = h('dl', { class: 'lead-meta' });
    meta.appendChild(h('div', {}, h('dt', { text: 'Deployments' }), h('dd', { text: lead.deployments || '—' })));
    meta.appendChild(h('div', {}, h('dt', { text: 'Robot systems' }), h('dd', { text: robotLabels.length ? robotLabels.join(', ') : '—' })));
    var webDd = h('dd');
    if (website) webDd.appendChild(h('a', { href: website, target: '_blank', rel: 'noopener noreferrer', text: websiteLabel(lead.website) }));
    else webDd.textContent = '—';
    meta.appendChild(h('div', {}, h('dt', { text: 'Website' }), webDd));
    card.appendChild(meta);

    card.appendChild(h('div', { class: 'lead-challenge' },
      h('h4', { text: 'Commissioning challenge' }),
      h('p', { text: lead.challenge || '—' })
    ));

    var sourceLine = h('p', { class: 'lead-source' },
      h('strong', { text: 'Attribution: ' }),
      sourceParts.length ? sourceParts.join(' · ') : 'direct'
    );
    if (attribution.landingPath) sourceLine.appendChild(document.createTextNode(' · landing ' + attribution.landingPath));
    card.appendChild(sourceLine);

    var select = h('select');
    STATUSES.forEach(function (s) { select.appendChild(h('option', { value: s, text: STATUS_LABEL[s] })); });
    select.value = STATUSES.indexOf(lead.status) !== -1 ? lead.status : 'new';
    var note = h('textarea', { rows: '2', maxlength: '1000', placeholder: 'Internal note (not visible to the lead)' });
    note.value = lead.note || '';
    var saveState = h('span', { class: 'save-state', role: 'status', 'aria-live': 'polite' });
    var saveBtn = h('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'Save' });
    var form = h('form', { class: 'lead-manage' },
      h('label', { class: 'field' }, h('span', { text: 'Status' }), select),
      h('label', { class: 'field' }, h('span', { text: 'Note' }), note),
      h('div', { class: 'lead-manage-actions' }, saveBtn, saveState)
    );
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      saveLead(lead.id, select.value, note.value, saveBtn, saveState);
    });
    card.appendChild(form);
    return card;
  }

  function saveLead(id, status, note, button, stateEl) {
    if (STATUSES.indexOf(status) === -1) {
      stateEl.textContent = 'Choose a valid status.';
      stateEl.className = 'save-state is-error';
      return;
    }
    var label = button.textContent;
    button.disabled = true;
    button.textContent = 'Saving…';
    stateEl.className = 'save-state';
    stateEl.textContent = '';
    request('/api/leads', { method: 'PATCH', body: { id: id, status: status, note: String(note || '').slice(0, 1000) } }).then(function (res) {
      button.disabled = false;
      button.textContent = label;
      if (res.status === 401) { handleUnauthorized(); return; }
      if (res.ok && res.data && res.data.ok && res.data.lead) {
        for (var i = 0; i < state.leads.length; i += 1) {
          if (state.leads[i].id === id) { state.leads[i] = res.data.lead; break; }
        }
        renderLeadKpis();
        renderLeadFilters();
        renderLeadsArea();
        toast('Lead saved.');
        return;
      }
      stateEl.textContent = 'Could not save. Try again.';
      stateEl.className = 'save-state is-error';
    }).catch(function () {
      button.disabled = false;
      button.textContent = label;
      stateEl.textContent = 'Could not reach the server. Try again.';
      stateEl.className = 'save-state is-error';
    });
  }

  /* ---------- Downloads ---------- */
  function csvCell(value) {
    var s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function downloadFile(filename, mime, text) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function downloadCsv() {
    if (!state.leads.length) return;
    var cols = ['reference', 'receivedAt', 'status', 'name', 'email', 'emailType', 'company', 'jobTitle', 'website', 'deployments', 'robotTypes', 'challenge', 'channel', 'source', 'medium', 'campaign', 'referrer', 'landingPath', 'note'];
    var rows = [cols.map(csvCell).join(',')];
    state.leads.forEach(function (l) {
      var a = l.attribution || {};
      var flat = {
        reference: l.reference, receivedAt: l.receivedAt, status: l.status, name: l.name, email: l.email, emailType: l.emailType,
        company: l.company, jobTitle: l.jobTitle, website: l.website, deployments: l.deployments,
        robotTypes: Array.isArray(l.robotTypes) ? l.robotTypes.join('; ') : '', challenge: l.challenge,
        channel: a.channel, source: a.source, medium: a.medium, campaign: a.campaign,
        referrer: a.referrer, landingPath: a.landingPath, note: l.note
      };
      rows.push(cols.map(function (c) { return csvCell(flat[c]); }).join(','));
    });
    downloadFile('caranthir-leads-' + stamp() + '.csv', 'text/csv;charset=utf-8', '\uFEFF' + rows.join('\r\n') + '\r\n');
    toast('CSV downloaded.');
  }

  function downloadJson() {
    if (!state.leads.length) return;
    downloadFile('caranthir-leads-' + stamp() + '.json', 'application/json', JSON.stringify({ exportedAt: new Date().toISOString(), count: state.leads.length, leads: state.leads }, null, 2));
    toast('JSON downloaded.');
  }

  /* ---------- Analytics ---------- */
  function syncRangeButtons() {
    Array.prototype.forEach.call(els.rangePicker.querySelectorAll('button[data-days]'), function (btn) {
      btn.setAttribute('aria-pressed', Number(btn.dataset.days) === state.analyticsDays ? 'true' : 'false');
    });
  }

  function renderAnalyticsError(message) {
    var box = els.analyticsError;
    if (!message) { box.hidden = true; box.replaceChildren(); return; }
    box.replaceChildren(
      h('span', { text: message }),
      h('button', { type: 'button', class: 'btn btn-sm', text: 'Retry', onclick: function () { loadAnalytics(state.analyticsDays); } })
    );
    box.hidden = false;
  }

  function loadAnalytics(days) {
    state.analyticsDays = days;
    state.analyticsLoading = true;
    state.analyticsError = '';
    renderAnalyticsArea();
    return request('/api/analytics?days=' + encodeURIComponent(String(days))).then(function (res) {
      state.analyticsLoading = false;
      if (res.status === 401) { handleUnauthorized(); return; }
      if (res.ok && res.data && res.data.ok) {
        state.analytics = res.data;
        state.analyticsLoaded = true;
        state.analyticsError = '';
        renderAnalyticsArea();
        return;
      }
      state.analyticsError = 'Could not load analytics (server returned ' + res.status + ').';
      renderAnalyticsArea();
    }).catch(function () {
      state.analyticsLoading = false;
      state.analyticsError = 'Could not reach the server. Check your connection and try again.';
      renderAnalyticsArea();
    });
  }

  function hasAnalyticsData(data) {
    var t = data.totals || {};
    return Number(t.pageViews || 0) > 0 || Number(t.events || 0) > 0 || Number(t.leads || 0) > 0 ||
      (Array.isArray(data.channels) && data.channels.length > 0) ||
      (Array.isArray(data.cta) && data.cta.length > 0) ||
      (Array.isArray(data.sections) && data.sections.length > 0) ||
      (Array.isArray(data.referrers) && data.referrers.length > 0) ||
      (Array.isArray(data.campaigns) && data.campaigns.length > 0) ||
      (Array.isArray(data.daily) && data.daily.length > 0);
  }

  function renderAnalyticsArea() {
    syncRangeButtons();
    renderAnalyticsError(state.analyticsError);
    var data = state.analytics;
    els.analyticsStatus.textContent = state.analyticsLoading ? 'Loading analytics…' : '';
    if (state.analyticsError) {
      els.analyticsEmpty.hidden = true;
      els.analyticsContent.replaceChildren();
      els.analyticsMeta.textContent = '';
      return;
    }
    if (state.analyticsLoading && !data) {
      els.analyticsEmpty.hidden = true;
      els.analyticsContent.replaceChildren();
      return;
    }
    if (!data) {
      els.analyticsEmpty.hidden = true;
      els.analyticsContent.replaceChildren();
      return;
    }
    var range = data.range || {};
    els.analyticsMeta.textContent = 'Range ' + (range.from || '—') + ' to ' + (range.to || '—') + ' · updated ' + fmtDateTime(data.generatedAt);
    if (!hasAnalyticsData(data)) {
      els.analyticsContent.replaceChildren();
      els.analyticsEmpty.textContent = 'No analytics data yet for this range.';
      els.analyticsEmpty.hidden = false;
      return;
    }
    els.analyticsEmpty.hidden = true;
    els.analyticsContent.replaceChildren(renderAnalyticsContent(data));
  }

  function kpiTile(label, value, sub, tone) {
    return h('div', { class: 'kpi', dataset: { tone: tone || '' } },
      h('span', { class: 'kpi-label', text: label }),
      h('span', { class: 'kpi-value', text: value }),
      sub ? h('span', { class: 'kpi-sub', text: sub }) : null
    );
  }

  function tableSection(title, sub, columns, rows, opts) {
    opts = opts || {};
    var section = h('section', { class: 'a-section' });
    section.appendChild(h('h3', { text: title }));
    if (sub) section.appendChild(h('p', { class: 'a-sub', text: sub }));
    if (!rows.length) {
      section.appendChild(h('p', { class: 'a-empty', text: 'No data in this range.' }));
      return section;
    }
    var table = h('table');
    var thead = h('thead');
    var headRow = h('tr');
    columns.forEach(function (col) {
      headRow.appendChild(h('th', { scope: 'col', class: col.num ? 'num' : null, text: col.label }));
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = h('tbody');
    rows.forEach(function (cells) {
      var tr = h('tr');
      cells.forEach(function (cell, i) {
        var col = columns[i] || {};
        var td = h('td', { class: (col.num ? 'num ' : '') + (col.strong ? 'cell-strong' : '') });
        append(td, cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    section.appendChild(h('div', { class: 'table-wrap' + (opts.scroll ? ' is-scroll' : '') }, table));
    return section;
  }

  function renderAnalyticsContent(data) {
    var root = document.createDocumentFragment();
    var totals = data.totals || {};
    var funnel = data.funnel || {};
    var demo = data.demo || {};
    var numColumns = {};

    if (data.truncated) {
      root.appendChild(h('p', { class: 'notice', text: 'Some older events in this range were not loaded, so totals are truncated.' }));
    }

    root.appendChild(h('div', { class: 'kpis' },
      kpiTile('Page views', fmtNum(totals.pageViews), 'All tracked page views in range', ''),
      kpiTile('Unique visitors', fmtNum(totals.visitors), 'Distinct session identifiers', ''),
      kpiTile('Demo requests', fmtNum(totals.leads), 'Stored in the private lead inbox', 'green'),
      kpiTile('Demo-request clicks', fmtNum(funnel.demoClicks), 'CTA clicks on Request a Demonstration', 'amber')
    ));

    var steps = [['Form opens', funnel.formOpens], ['Submissions', funnel.submits], ['Accepted', funnel.successes]];
    var conv = h('div', { class: 'funnel-line' });
    steps.forEach(function (s, i) {
      if (i > 0) conv.appendChild(h('span', { class: 'funnel-arrow', text: '→', 'aria-hidden': 'true' }));
      conv.appendChild(h('span', {}, s[0] + ' ', h('strong', { text: fmtNum(s[1]) })));
    });
    if (Number(funnel.errors || 0) > 0) conv.appendChild(h('span', { class: 'cell-muted', text: '· ' + fmtNum(funnel.errors) + ' form errors' }));
    root.appendChild(conv);

    var channels = Array.isArray(data.channels) ? data.channels : [];
    var maxChannelViews = channels.reduce(function (m, c) { return Math.max(m, Number(c.pageViews || 0)); }, 0);
    var channelRows = channels.map(function (c) {
      var pct = maxChannelViews > 0 ? Math.max(2, Math.round((Number(c.pageViews || 0) / maxChannelViews) * 100)) : 0;
      var fill = h('div', { class: 'bar-fill' });
      fill.style.width = pct + '%';
      var nameCell = h('td', {},
        h('span', { class: 'cell-strong', text: titleCase(c.channel || 'unknown') }),
        h('div', { class: 'bar-track', 'aria-hidden': 'true' }, fill)
      );
      return [nameCell, fmtNum(c.pageViews), fmtNum(c.visitors), fmtNum(c.leads)];
    });
    root.appendChild(tableSection('Traffic by channel', 'Where visitors came from. Direct, organic search, referral, paid and campaign traffic are classified from the first touch.', [{ label: 'Channel' }, { label: 'Page views', num: true }, { label: 'Visitors', num: true }, { label: 'Leads', num: true }], channelRows));

    var campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
    root.appendChild(tableSection('Campaigns', 'UTM and click-id campaigns attributed to page views and leads.', [{ label: 'Campaign' }, { label: 'Source' }, { label: 'Medium' }, { label: 'Page views', num: true }, { label: 'Visitors', num: true }, { label: 'Leads', num: true }], campaigns.map(function (c) {
      return [h('span', { class: 'cell-strong', text: c.campaign || '(not set)' }), c.source || '—', c.medium || '—', fmtNum(c.pageViews), fmtNum(c.visitors), fmtNum(c.leads)];
    })));

    var referrers = Array.isArray(data.referrers) ? data.referrers : [];
    var referrerSection = tableSection('Referrers', 'External sites that sent visitors.', [{ label: 'Host' }, { label: 'Page views', num: true }, { label: 'Visitors', num: true }], referrers.map(function (r) {
      return [h('span', { class: 'cell-strong', text: r.host || 'unknown' }), fmtNum(r.pageViews), fmtNum(r.visitors)];
    }));

    var daily = (Array.isArray(data.daily) ? data.daily : []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var dailySection = tableSection('Daily', 'Page views, visitors and leads per day.', [{ label: 'Date' }, { label: 'Page views', num: true }, { label: 'Visitors', num: true }, { label: 'Leads', num: true }], daily.map(function (d) {
      return [d.date, fmtNum(d.pageViews), fmtNum(d.visitors), fmtNum(d.leads)];
    }), { scroll: true });
    root.appendChild(h('div', { class: 'two-col' }, referrerSection, dailySection));

    var funnelRows = [
      ['CTA clicks (Request a Demonstration)', fmtNum(funnel.demoClicks)],
      ['Form opens', fmtNum(funnel.formOpens)],
      ['Submissions attempted', fmtNum(funnel.submits)],
      ['Submissions accepted', fmtNum(funnel.successes)],
      ['Form errors', fmtNum(funnel.errors)],
      ['Interactive demo launches', fmtNum(funnel.launches)],
      ['Demo tab views', fmtNum(funnel.demoTabs)]
    ];
    root.appendChild(tableSection('Conversion funnel', 'From call-to-action click to an accepted demo request.', [{ label: 'Step' }, { label: 'Count', num: true }], funnelRows.map(function (r) {
      return [h('span', { class: 'cell-strong', text: r[0] }), r[1]];
    })));

    var cta = Array.isArray(data.cta) ? data.cta : [];
    var ctaSection = tableSection('CTA clicks by location', 'Which Request a Demonstration buttons visitors use.', [{ label: 'Location' }, { label: 'Clicks', num: true }, { label: 'Sessions', num: true }], cta.map(function (c) {
      return [h('span', { class: 'cell-strong', text: c.location || 'unknown' }), fmtNum(c.count), fmtNum(c.sessions)];
    }));

    var tabs = Array.isArray(demo.tabs) ? demo.tabs : [];
    var tabSection = tableSection('Interactive demo tabs', 'Workspace tabs opened after the demo project is loaded.', [{ label: 'Tab' }, { label: 'Views', num: true }], tabs.map(function (t) {
      return [h('span', { class: 'cell-strong', text: t.tab || 'unknown' }), fmtNum(t.count)];
    }));
    root.appendChild(h('div', { class: 'two-col' }, ctaSection, tabSection));

    var sections = Array.isArray(data.sections) ? data.sections : [];
    root.appendChild(tableSection('Section engagement', 'Sections that entered the viewport during a visit.', [{ label: 'Section' }, { label: 'Views', num: true }, { label: 'Visitors', num: true }], sections.map(function (s) {
      var id = s.id || 'unknown';
      return [h('span', { class: 'cell-strong', text: SECTION_LABEL[id] || id }), fmtNum(s.views), fmtNum(s.visitors)];
    })));

    var events = (Array.isArray(data.events) ? data.events : []).slice().sort(function (a, b) { return Number(b.count || 0) - Number(a.count || 0); });
    root.appendChild(tableSection('Tracked events', 'Raw event counts in this range.', [{ label: 'Event' }, { label: 'Count', num: true }, { label: 'Sessions', num: true }], events.map(function (e) {
      return [h('span', { class: 'cell-strong mono', text: e.name || 'unknown' }), fmtNum(e.count), fmtNum(e.sessions)];
    })));

    return root;
  }

  /* ---------- Init ---------- */
  function init() {
    els = {
      gateView: byId('gate-view'),
      gateForm: byId('gate-form'),
      gateToken: byId('gate-token'),
      gateError: byId('gate-error'),
      gateSubmit: byId('gate-submit'),
      appView: byId('app-view'),
      topActions: byId('top-actions'),
      refreshBtn: byId('refresh-btn'),
      signoutBtn: byId('signout-btn'),
      tabLeads: byId('tab-leads'),
      tabAnalytics: byId('tab-analytics'),
      panelLeads: byId('panel-leads'),
      panelAnalytics: byId('panel-analytics'),
      leadKpis: byId('lead-kpis'),
      leadFilters: byId('lead-filters'),
      leadSearch: byId('lead-search'),
      csvBtn: byId('csv-btn'),
      jsonBtn: byId('json-btn'),
      leadsStatus: byId('leads-status'),
      leadsError: byId('leads-error'),
      leadsList: byId('leads-list'),
      leadsEmpty: byId('leads-empty'),
      rangePicker: byId('range-picker'),
      analyticsMeta: byId('analytics-meta'),
      analyticsStatus: byId('analytics-status'),
      analyticsError: byId('analytics-error'),
      analyticsContent: byId('analytics-content'),
      analyticsEmpty: byId('analytics-empty'),
      toastRoot: byId('toast-root')
    };
    if (!els.gateForm) return;

    els.gateForm.addEventListener('submit', onUnlock);
    els.signoutBtn.addEventListener('click', function () { signOut(''); });
    els.refreshBtn.addEventListener('click', onRefresh);
    els.tabLeads.addEventListener('click', function () { setTab('leads', false); });
    els.tabAnalytics.addEventListener('click', function () { setTab('analytics', false); });
    var tablist = els.tabLeads.parentNode;
    if (tablist) tablist.addEventListener('keydown', onTabKey);
    els.leadSearch.addEventListener('input', function () {
      state.query = els.leadSearch.value;
      renderLeadsArea();
    });
    els.csvBtn.addEventListener('click', downloadCsv);
    els.jsonBtn.addEventListener('click', downloadJson);
    els.rangePicker.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-days]');
      if (!btn) return;
      var days = Number(btn.dataset.days);
      if (days !== 7 && days !== 30 && days !== 90) return;
      state.analyticsDays = days;
      syncRangeButtons();
      loadAnalytics(days);
    });

    resumeSession();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
