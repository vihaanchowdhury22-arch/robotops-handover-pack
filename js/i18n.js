/* Caranthir - small translation layer for the public site.
   Language packs call window.CaranthirI18n.register(code, { key: text }). */
(function () {
  'use strict';

  var STORAGE_KEY = 'caranthir.lang';
  var LEGACY_STORAGE_KEY = 'attest.lang';
  var LANGS = [
    { code: 'en', label: 'English', htmlLang: 'en' },
    { code: 'zh', label: '简体中文', htmlLang: 'zh-Hans' },
    { code: 'ja', label: '日本語', htmlLang: 'ja' },
    { code: 'ko', label: '한국어', htmlLang: 'ko' },
    { code: 'de', label: 'Deutsch', htmlLang: 'de' },
    { code: 'es', label: 'Español', htmlLang: 'es' }
  ];
  var dict = {};
  var current = 'en';

  function register(code, table) {
    if (code && table && typeof table === 'object') dict[code] = table;
  }

  function info(code) {
    for (var i = 0; i < LANGS.length; i += 1) if (LANGS[i].code === code) return LANGS[i];
    return LANGS[0];
  }

  function t(key) {
    var own = dict[current] && dict[current][key];
    if (typeof own === 'string' && own) return own;
    var en = dict.en && dict.en[key];
    return typeof en === 'string' ? en : key;
  }

  function detect() {
    var saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY); } catch (error) { /* storage can be blocked */ }
    if (saved && dict[saved]) return saved;
    var nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').toLowerCase();
    if (nav.indexOf('zh') === 0) return 'zh';
    if (nav.indexOf('ja') === 0) return 'ja';
    if (nav.indexOf('ko') === 0) return 'ko';
    if (nav.indexOf('de') === 0) return 'de';
    if (nav.indexOf('es') === 0) return 'es';
    return 'en';
  }

  function apply(root) {
    var scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    scope.querySelectorAll('[data-i18n-alt]').forEach(function (el) {
      el.setAttribute('alt', t(el.getAttribute('data-i18n-alt')));
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
    });
  }

  function syncSelect() {
    var select = document.getElementById('lang-select');
    if (select && select.value !== current) select.value = current;
  }

  function setLang(code, options) {
    var opts = options || {};
    current = dict[code] ? code : 'en';
    if (opts.persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, current); localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (error) { /* storage can be blocked */ }
    }
    document.documentElement.lang = info(current).htmlLang;
    apply(document);
    syncSelect();
    return current;
  }

  function init() {
    current = detect();
    document.documentElement.lang = info(current).htmlLang;
    syncSelect();
    apply(document);
    return current;
  }

  window.CaranthirI18n = {
    langs: LANGS,
    register: register,
    t: t,
    current: function () { return current; },
    setLang: setLang,
    apply: apply,
    init: init,
    detect: detect
  };
  window.AttestI18n = window.CaranthirI18n; // Legacy alias for cached language packs.
})();
