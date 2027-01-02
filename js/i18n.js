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
    if (nav.indexOf('zh') === 0) retu���q�^