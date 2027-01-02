/* Caranthir - first-party marketing analytics and demonstration-request form.
   No cookies, no third-party trackers. Events go to the same-origin /api/track endpoint.
   The demo-request form posts to /api/demo-request; stored server-side (private Vercel Blob). */
(function () {
  'use strict';

  var TRACK_URL = '/api/track';
  var LEAD_URL = '/api/demo-request';
  var ATTR_KEY = 'caranthir.attribution.v1';
  var SID_KEY = 'caranthir.sid.v1';
  var VA_SCRIPT = '/_vercel/insights/script.js';
  var MAX_QUEUE = 12;
  var FUNNEL = ['page_view', 'section_view', 'cta_click', 'demo_request_click', 'demo_request_open', 'demo_request_submit', 'demo_request_success', 'demo_request_error', 'interactive_demo_launch', 'interactive_demo_tab', 'faq_toggle', 'pilot_kit_click'];

  var queue = [];
  var flushTimer = null;
  var lastPageKey = '';
  var viewSince = Date.now();
  var sectionObserver = null;
  var seenSections = {};
  var formOpened = false;
  var bound = false;
  var sentPage = false;

  function T(key) {
    try { return window.CaranthirI18n ? window.CaranthirI18n.t(key) : key; } catch (error) { return key; }
  }
  function isHttp() { return location.protocol === 'http:' || location.protocol === 'https:'; }
  function sget(store, key) { try { return store.getItem(key); } catch (error) { return null; } }
  function sset(store, key, value) { try { store.setItem(key, value); } catch (error) { /* storage blocked */ } }
  function clean(value, max) { return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
  function randomId(prefix) {
    var body = '';
    try {
      var buf = new Uint8Array(12);
      (window.crypto || window.msCrypto).getRandomValues(buf);
      for (var i = 0; i < buf.length; i += 1) body += ('0' + buf[i].toString(16)).slice(-2);
    } catch (error) {
      body = Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
    return prefix + body;
  }
  function sessionId() {
    var sid = sget(window.sessionStorage, SID_KEY);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(sid || '')) {
      sid = randomId('s');
      sset(window.sessionStorage, SID_KEY, sid);
    }
    return sid;
  }

  /* ---------- Traffic source and campaign attribution ---------- */

  var SEARCH_ENGINES = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|ask|aol|startpage|search)\.[a-z.]+$/i;

  function safeHost(value) {
    if (!value) return '';
    try { return new URL(value).hostname.replace(/^www\./i, '').toLowerCase().slice(0, 100); } catch (error) { return ''; }
  }
  function classifyTouch(params, refUrl, selfHost) {
    var q = function (name) { return clean(params.get(name) || '', 120); };
    var source = q('utm_source');
    var medium = q('utm_medium').toLowerCase();
    var campaign = q('utm_campaign');
    var content = q('utm_content');
    var term = q('utm_term');
    var clickId = q('gclid') || q('gbraid') || q('wbraid') || q('msclkid') || q('li_fat_id');
    var refHost = safeHost(refUrl);
    if (refHost === selfHost) refHost = '';
    if (refHost === 'vercel.app' || refHost === selfHost) refHost = '';
    var channel = '';
    if (clickId || /^(cpc|ppc|paid|paidsearch|paid-search|display|programmatic|retargeting|pmax)$/.test(medium)) channel = 'paid';
    else if (medium === 'email' || medium === 'newsletter') channel = 'email';
    else if (/^(social|social-media|socialmedia|organic-social)$/.test(medium)) channel = 'social';
    else if (source || medium || campaign) channel = 'campaign';
    else if (refHost) channel = SEARCH_ENGINES.test(refHost) ? 'organic' : 'referral';
    else channel = 'direct';
    return {
      channel: channel,
      source: source || (channel === 'organic' ? refHost : (channel === 'referral' ? refHost : '')),
      medium: medium || (channel === 'organic' ? 'organic' : (channel === 'referral' ? 'referral' : (channel === 'direct' ? 'none' : ''))),
      campaign: campaign,
      content: content,
      term: term,
      referrer: refHost,
      landingPath: '',
      at: Date.now()
    };
  }
  function loadAttribution() {
    var saved = null;
    try { saved = JSON.parse(sget(window.localStorage, ATTR_KEY) || 'null'); } catch (error) { saved = null; }
    var params = new URLSearchParams(location.search || '');
    var touch = classifyTouch(params, document.referrer || '', location.hostname);
    var now = Date.now();
    var fresh = !saved || !saved.last || (now - (saved.last.at || 0)) > 30 * 86400000;
    var explicit = touch.channel !== 'direct';
    if (!saved) saved = { first: null, last: null };
    if (!saved.first && explicit) { touch.landingPath = location.pathname || '/'; saved.first = touch; }
    if (fresh && explicit) { touch.landingPath = location.pathname || '/'; saved.last = touch; }
    else if (!saved.last) { saved.last = saved.first || { channel: 'direct', source: '', medium: 'none', campaign: '', content: '', term: '', referrer: '', landingPath: location.pathname || '/', at: now }; }
    if (!saved.first) saved.first = saved.last;
    sset(window.localStorage, ATTR_KEY, JSON.stringify(saved));
    return saved;
  }
  var attribution = { first: { channel: 'direct', source: '', medium: 'none', campaign: '', content: '', term: '', referrer: '', landingPath: '/' }, last: null };
  function attributionPayload() {
    var last = attribution.last || attribution.first || {};
    var first = attribution.first || last;
    return {
      channel: last.channel || 'direct',
      source: clean(last.source, 120),
      medium: clean(last.medium, 120),
      campaign: clean(last.campaign, 120),
      content: clean(last.content, 120),
      term: clean(last.term, 120),
      referrer: clean(last.referrer, 160),
      landingPath: clean(first.landingPath || last.landingPath || '/', 160)
    };
  }

  /* ---------- Event queue ---------- */

  function currentRoute() {
    var hash = location.hash || '#/projects';
    var m = hash.match(/^#\/p\/[a-z0-9_-]+\/([a-z]+)/i);
    if (m) return { view: 'workspace', tab: m[1].toLowerCase(), path: '/workspace/' + m[1].toLowerCase() };
    return { view: 'projects', tab: 'home', path: '/' };
  }
  function cleanProps(props) {
    var out = {};
    if (!props) return out;
    Object.keys(props).slice(0, 12).forEach(function (key) {
      if (!/^[a-zA-Z0-9_.-]{1,40}$/.test(key)) return;
      var value = props[key];
      if (typeof value === 'string') out[key] = clean(value, 180);
      else if (typeof value === 'number' && isFinite(value)) out[key] = value;
      else if (typeof value === 'boolean' || value === null) out[key] = value;
    });
    return out;
  }
  function track(name, props) {
    if (!isHttp()) return;
    if (FUNNEL.indexOf(name) === -1) return;
    var p = cleanProps(props);
    queue.push({ n: name, p: p, ts: Date.now() });
    if (window.va) {
      try { window.va('event', { name: name, data: p }); } catch (error) { /* Vercel Analytics is optional */ }
    }
    if (queue.length >= MAX_QUEUE) flush(false);
    else if (!flushTimer) flushTimer = setTimeout(function () { flushTimer = null; flush(false); }, 1800);
  }
  function flush(useBeacon) {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    if (!queue.length || !isHttp()) return;
    if (navigator.onLine === false) { queue = []; return; }
    var batch = queue.splice(0, 25);
    var body = JSON.stringify({ sid: sessionId(), path: currentRoute().path, attribution: attributionPayload(), events: batch });
    if (useBeacon && navigator.sendBeacon) {
      try {
        if (navigator.sendBeacon(TRACK_URL, new Blob([body], { type: 'application/json' }))) return;
      } catch (error) { /* fall through to fetch */ }
    }
    try {
      fetch(TRACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () { /* analytics must never break the page */ });
    } catch (error) { /* ignore */ }
  }

  /* ---------- Section engagement ---------- */

  var TRACKED_SECTIONS = ['sec-problem', 'sec-how', 'sec-demo', 'sec-acceptance', 'sec-performance', 'sec-issues', 'sec-evidence', 'sec-audience', 'sec-faq', 'sec-contact'];
  function observeSections() {
    if (sectionObserver) { sectionObserver.disconnect(); sectionObserver = null; }
    if (typeof IntersectionObserver === 'undefined') return;
    sectionObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.id;
        if (!id || seenSections[id]) return;
        seenSections[id] = true;
        track('section_view', { id: id });
        if (sectionObserver) sectionObserver.unobserve(entry.target);
      });
    }, { threshold: 0.3 });
    TRACKED_SECTIONS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) sectionObserver.observe(el);
    });
  }

  /* ---------- Vercel Web Analytics (production only, same-origin script) ---------- */

  function loadVercelAnalytics() {
    if (!/(^|\.)vercel\.app$/i.test(location.hostname)) return;
    if (window.va) return;
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    if (document.querySelector('script[data-va]')) return;
    var s = document.createElement('script');
    s.defer = true;
    s.src = VA_SCRIPT;
    s.setAttribute('data-va', '1');
    document.head.appendChild(s);
  }

  /* ---------- Demo-request form ---------- */

  var FIELDS = ['name', 'email', 'company', 'jobTitle', 'website', 'deployments', 'robotTypes', 'challenge', 'consent'];
  function translate(key) { return T('form.' + key); }
  function fieldError(id, message) {
    var box = document.querySelector('#demo-request-form [data-err-for="' + id + '"]');
    if (box) { box.textContent = message; box.hidden = false; }
  }
  function markField(form, name, invalid) {
    var controls = form.querySelectorAll('[name="' + name + '"]');
    controls.forEach(function (control) {
      if (invalid) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid');
      if (invalid) control.setAttribute('aria-describedby', 'err-' + name); else control.removeAttribute('aria-describedby');
    });
  }
  function clearErrors(form) {
    form.querySelectorAll('[data-err-for]').forEach(function (box) { box.hidden = true; box.textContent = ''; });
    form.querySelectorAll('[aria-invalid="true"]').forEach(function (el) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
    var alert = form.querySelector('#demo-form-alert');
    if (alert) { alert.hidden = true; alert.textContent = ''; }
  }
  function showAlert(form, message) {
    var alert = form.querySelector('#demo-form-alert');
    if (!alert) return;
    alert.textContent = message;
    alert.hidden = false;
  }
  function showFieldErrors(form, errors) {
    var first = null;
    Object.keys(errors).forEach(function (field) {
      fieldError(field, errors[field]);
      markField(form, field, true);
      if (!first) first = form.querySelector('[name="' + field + '"]');
    });
    showAlert(form, T('form.err.summary'));
    if (first && first.focus) {
      try { first.focus({ preventScroll: false }); } catch (error) { first.focus(); }
    }
  }
  function validateLead(data) {
    var errors = {};
    if (data.name.length < 2 || data.name.length > 120) errors.name = T('form.err.name');
    if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(data.email) || data.email.length > 254) errors.email = T('form.err.email');
    if (data.company.length < 2 || data.company.length > 160) errors.company = T('form.err.company');
    if (data.jobTitle.length < 2 || data.jobTitle.length > 120) errors.jobTitle = T('form.err.jobtitle');
    if (data.website) {
      var raw = /^https?:\/\//i.test(data.website) ? data.website : 'https://' + data.website;
      var hostOk = false;
      try { var u = new URL(raw); hostOk = (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.indexOf('.') !== -1 && !/\s/.test(u.hostname); } catch (error) { hostOk = false; }
      if (!hostOk || data.website.length > 200) errors.website = T('form.err.website');
    }
    if (['0', '1-5', '6-20', '21-100', '100+'].indexOf(data.deployments) === -1) errors.deployments = T('form.err.deployments');
    if (!data.robotTypes.length) errors.robotTypes = T('form.err.robots');
    if (data.challenge.length < 10 || data.challenge.length > 2000) errors.challenge = T('form.err.challenge');
    if (!data.consent) errors.consent = T('form.err.consent');
    return errors;
  }
  function collectForm(form) {
    var fd = new FormData(form);
    var robotTypes = [];
    form.querySelectorAll('input[name="robotTypes"]:checked').forEach(function (input) { robotTypes.push(input.value); });
    return {
      name: clean(fd.get('name'), 140),
      email: clean(fd.get('email'), 280).toLowerCase(),
      company: clean(fd.get('company'), 180),
      jobTitle: clean(fd.get('jobTitle'), 140),
      website: clean(fd.get('website'), 200),
      deployments: clean(fd.get('deployments'), 12),
      robotTypes: robotTypes,
      challenge: clean(fd.get('challenge'), 2100),
      consent: fd.get('consent') === 'on',
      companyFax: clean(fd.get('companyFax'), 100),
      elapsedMs: Math.max(0, Date.now() - viewSince)
    };
  }
  function setBusy(form, busy) {
    var button = form.querySelector('#demo-submit');
    if (!button) return;
    button.disabled = busy;
    button.classList.toggle('is-busy', busy);
    var label = button.querySelector('.btn-label');
    var old = button.getAttribute('data-label-idle');
    if (!old) { old = label ? label.textContent : button.textContent; button.setAttribute('data-label-idle', old); }
    if (label) label.textContent = busy ? T('form.sending') : old;
  }
  function showSuccess(form, reference, email) {
    var panel = document.getElementById('demo-form-success');
    if (!panel) return;
    var emailEl = panel.querySelector('[data-success-email]');
    var refEl = panel.querySelector('[data-success-ref]');
    if (emailEl) emailEl.textContent = email;
    if (refEl) refEl.textContent = reference;
    form.hidden = true;
    panel.hidden = false;
    var focusEl = panel.querySelector('[data-success-focus]');
    if (focusEl) { try { focusEl.focus(); } catch (error) { /* ignore */ } }
  }
  function handleSubmit(event) {
    var form = event.target;
    if (!form || form.id !== 'demo-request-form') return;
    event.preventDefault();
    clearErrors(form);
    var data = collectForm(form);
    var errors = validateLead(data);
    if (Object.keys(errors).length) {
      showFieldErrors(form, errors);
      track('demo_request_error', { reason: 'validation', fields: Object.keys(errors).join(',') });
      return;
    }
    track('demo_request_submit', {});
    setBusy(form, true);
    fetch(LEAD_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: data.name, email: data.email, company: data.company, jobTitle: data.jobTitle, website: data.website,
        deployments: data.deployments, robotTypes: data.robotTypes, challenge: data.challenge, consent: data.consent,
        companyFax: data.companyFax, elapsedMs: data.elapsedMs, attribution: attributionPayload(), page: currentRoute().path
      })
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) { return { status: response.status, body: body }; });
    }).then(function (result) {
      setBusy(form, false);
      if (result.status === 201 && result.body && result.body.ok) {
        track('demo_request_success', { reference: result.body.reference });
        showSuccess(form, result.body.reference, data.email);
        return;
      }
      if (result.status === 400 && result.body && result.body.fields) {
        var mapped = {};
        Object.keys(result.body.fields).forEach(function (field) {
          if (FIELDS.indexOf(field) === -1) return;
          var suffix = field === 'jobTitle' ? 'jobtitle' : (field === 'robotTypes' ? 'robots' : field);
          mapped[field] = T('form.err.' + suffix);
        });
        if (Object.keys(mapped).length) showFieldErrors(form, mapped);
        else showAlert(form, T('form.err.server'));
        track('demo_request_error', { reason: 'rejected' });
        return;
      }
      showAlert(form, result.status === 429 ? T('form.err.rate') : T('form.err.server'));
      track('demo_request_error', { reason: result.status === 429 ? 'rate_limited' : 'server' });
    }).catch(function () {
      setBusy(form, false);
      showAlert(form, T('form.err.network'));
      track('demo_request_error', { reason: 'network' });
    });
  }

  /* ---------- Click, focus and FAQ listeners ---------- */

  function closestSectionId(el) {
    var section = el && el.closest ? el.closest('section[id], div[id^="sec-"]') : null;
    return section && section.id ? section.id : 'page';
  }
  function onClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;

    var loadBtn = target.closest('[data-action="load-demo"]');
    if (loadBtn) track('interactive_demo_launch', { location: closestSectionId(loadBtn) });

    var tracked = target.closest('[data-track]');
    if (tracked) {
      var kind = clean(tracked.getAttribute('data-track-kind') || '', 40);
      var location = clean(tracked.getAttribute('data-track-location') || closestSectionId(tracked), 60);
      track('cta_click', { location: location, kind: kind, text: clean(tracked.textContent, 80) });
      if (kind === 'demo_request') track('demo_request_click', { location: location });
    }

    var kit = target.closest('a[href*="Caranthir-Pilot-Kit"]');
    if (kit) track('pilot_kit_click', { location: closestSectionId(kit) });

    var summary = target.closest('details.mkt-faq-item > summary');
    if (summary) {
      var details = summary.parentNode;
      setTimeout(function () {
        if (details && details.open) {
          var list = details.parentNode ? Array.prototype.indexOf.call(details.parentNode.children, details) + 1 : 0;
          track('faq_toggle', { index: list });
        }
      }, 60);
    }

    var again = target.closest('[data-form-again]');
    if (again) {
      var form = document.getElementById('demo-request-form');
      var panel = document.getElementById('demo-form-success');
      if (form && panel) {
        if (panel) panel.hidden = true;
        form.hidden = false;
        form.reset();
        clearErrors(form);
        viewSince = Date.now();
        var firstInput = form.querySelector('input[name="name"]');
        if (firstInput) { try { firstInput.focus(); } catch (error) { /* ignore */ } }
      }
    }
  }
  function onFocusIn(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('#demo-request-form') && !formOpened) {
      formOpened = true;
      track('demo_request_open', {});
    }
  }

  /* ---------- Route lifecycle hook (called by js/app.js after each paint) ---------- */

  function routeChanged(route) {
    var current = currentRoute();
    var key = (route ? route.view + ':' + (route.projectId || '') + ':' + (route.tab || '') : current.view + ':' + current.tab) + '|' + location.pathname;
    var isWorkspace = route ? route.view === 'workspace' : current.view === 'workspace';
    if (isWorkspace) {
      track('interactive_demo_tab', { tab: (route && route.tab) || current.tab });
      if (sectionObserver) { sectionObserver.disconnect(); sectionObserver = null; }
    } else {
      formOpened = false;
      observeSections();
    }
    if (key === lastPageKey) return;
    lastPageKey = key;
    viewSince = Date.now();
    if (isWorkspace) track('page_view', { path: current.path, view: 'workspace' });
    else track('page_view', { path: '/', view: 'projects' });
  }

  function init() {
    if (bound) return;
    bound = true;
    attribution = loadAttribution();
    loadVercelAnalytics();
    document.addEventListener('click', onClick, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('submit', handleSubmit, true);
    window.addEventListener('pagehide', function () { flush(true); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(true); });
    window.addEventListener('online', function () { /* events resume on the next action */ });
    var route = currentRoute();
    lastPageKey = '';
    routeChanged({ view: route.view, projectId: null, tab: route.view === 'workspace' ? route.tab : null });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.CaranthirGrowth = {
    track: track,
    routeChanged: routeChanged,
    attribution: attributionPayload,
    _internal: { classifyTouch: classifyTouch, validateLead: validateLead, clean: clean }
  };
})();
