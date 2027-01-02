/* Caranthir Handover Report - browser UI. */
(function () {
  'use strict';

  const RO = window.Caranthir;
  const S = RO.Store;
  const esc = RO.esc;
  const icon = RO.icon;
  const I18n = window.CaranthirI18n;
  function T(key) { return I18n.t(key); }

  function sealMark(size) {
    const s = size || 32;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="15" fill="#1f5c48"/><circle cx="16" cy="16" r="12.2" fill="none" stroke="#f6f2e7" stroke-width="1" stroke-dasharray="1.4 1.3" opacity="0.9"/><path d="M10.8 22.4L16 9.6l5.2 12.8M12.7 18.2h6.6" fill="none" stroke="#f6f2e7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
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
  const snapshotInpu¶»§q«^