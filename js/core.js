/* Caranthir Handover Report - shared definitions and small helpers. */
(function () {
  'use strict';

  const RO = (window.Caranthir = window.Caranthir || window.RobotIQ || {});
  window.RobotIQ = RO; // Backwards-compatible alias for existing integrations.

  RO.VERSION = '3.4.0';
  RO.STORAGE_KEY = 'robotops.handover.v1';

  RO.STANDARDS = {
    ISO3691: 'ISO 3691-4',
    ANSI: 'ANSI R15.08'
  };
  RO.JSPDF_URL = 'js/vendor/jspdf.umd.min.js'; // jsPDF 2.5.1, bundled locally (MIT)
  RO.JSPDF_CDN = RO.JSPDF_URL; // older name kept for compatibility

  const rawGroups = [
    {
      id: 'site',
      code: 'SITE',
      title: 'Site survey',
      items: [
        { id: 's1_floor', title: 'Floor surface is level, dry and clear of loose debris along the route.' },
        { id: 's1_width', title: 'Aisles and doorways meet the minimum clear width for the robot and its load.' },
        { id: 's1_ramps', title: 'Ramps and slopes are within the robot gradient limit.' },
        { id: 's1_light', title: 'Lighting is sufficient for navigation sensors at every operating hour.' },
        { id: 's1_crossings', title: 'Blind corners and pedestrian crossings are identified and marked.', standards: ['ANSI R15.08'] },
        { id: 's1_bay', title: 'The charging bay is marked, reserved and clear of stored goods.' }
      ]
    },
    {
      id: 'network',
      code: 'NET',
      title: 'Network and Wi-Fi',
      items: [
        { id: 's2_survey', title: 'Wi-Fi survey shows usable coverage on the full route and at the dock.' },
        { id: 's2_connect', title: 'Robot connects to the site SSID and receives a valid IP address.' },
        { id: 's2_roam', title: 'Roaming between access points keeps the robot link up.' },
        { id: 's2_fleet', title: 'Robot and fleet manager can reach each other on the site network.' },
        { id: 's2_ports', title: 'Required outbound ports are open for updates and remote support.' },
        { id: 's2_time', title: 'Date and time are correct on the robot and the fleet manager.' }
      ]
    },
    {
      id: 'map',
      code: 'MAP',
      title: 'Map and zones',
      items: [
        { id: 's3_map', title: 'Site map is built, uploaded and its version is recorded.' },
        { id: 's3_align', title: 'Map aligns with fixed site features within accepted tolerance.' },
        { id: 's3_speed', title: 'Speed zones are set for aisles, crossings and narrow areas.' },
        { id: 's3_keepout', title: 'Keep-out zones are set for stairs, fragile stock and restricted rooms.' },
        { id: 's3_points', title: 'Pickup, drop-off and waiting positions are saved for every station.' },
        { id: 's3_mission', title: 'A full test mission runs the planned route without manual recovery.' }
      ]
    },
    {
      id: 'safety',
      code: 'SAFE',
      title: 'Safety',
      items: [
        { id: 's4_estop', title: 'Emergency stop buttons stop the robot within the required distance.', standards: ['ISO 3691-4'] },
        { id: 's4_reset', title: 'E-stop reset procedure is tested and explained to site staff.', standards: ['ISO 3691-4'] },
        { id: 's4_bumpers', title: 'Front and rear bumpers stop the robot on contact.', standards: ['ISO 3691-4'] },
        { id: 's4_fields', title: 'Safety field sizes match the site risk assessment.', standards: ['ISO 3691-4'] },
        { id: 's4_reduced', title: 'Reduced speed is active in all shared and pedestrian zones.', standards: ['ISO 3691-4', 'ANSI R15.08'] },
        { id: 's4_lights', title: 'Warning sounds and indicator lights work during motion and reversing.', standards: ['ANSI R15.08'] }
      ]
    },
    {
      id: 'docking',
      code: 'DOCK',
      title: 'Docking and charging',
      items: [
        { id: 's5_dock', title: 'Robot docks at the charger without manual correction.' },
        { id: 's5_charge', title: 'Charging starts and battery level rises during the test period.' },
        { id: 's5_contacts', title: 'Charging contacts are clean and align within tolerance.' },
        { id: 's5_fixed', title: 'Charger is fixed securely and its cable is protected.' },
        { id: 's5_lowbat', title: 'Low-battery behaviour returns the robot to the charger as planned.' }
      ]
    },
    {
      id: 'mission',
      code: 'TEST',
      title: 'Mission tests',
      items: [
        { id: 's6_cycle', title: 'Pickup and drop-off missions complete for every load type.' },
        { id: 's6_payload', title: 'Load handling is stable at the rated payload.' },
        { id: 's6_integrations', title: 'Door, lift and handshake integrations work at this site.' },
        { id: 's6_blocked', title: 'Robot clears a blocked route and continues the mission.', standards: ['ANSI R15.08'] },
        { id: 's6_queue', title: 'Queueing and traffic rules hold with two or more robots.' },
        { id: 's6_logs', title: 'Mission logs show no unresolved errors after the test run.' }
      ]
    },
    {
      id: 'training',
      code: 'TRAIN',
      title: 'Handover training',
      items: [
        { id: 's7_trained', title: 'Operator training is complete and attendance is recorded.' },
        { id: 's7_daily', title: 'Daily checks and cleaning steps are demonstrated.' },
        { id: 's7_faults', title: 'Fault reporting and escalation route are explained.' },
        { id: 's7_shutdown', title: 'Charger isolation and robot shutdown are demonstrated.' },
        { id: 's7_guide', title: 'Operator quick guide and support contacts are handed over.' }
      ]
    }
  ];

  RO.CHECKLIST = rawGroups.map(function (group, groupIndex) {
    return {
      id: group.id,
      num: String(groupIndex + 1).padStart(2, '0'),
      code: group.code,
      title: group.title,
      items: group.items.map(function (item, itemIndex) {
        const entry = { id: item.id, code: 'S' + (groupIndex + 1) + '.' + (itemIndex + 1), title: item.title };
        if (Array.isArray(item.standards) && item.standards.length) entry.standards = item.standards.slice();
        return entry;
      })
    };
  });

  RO.CHECK_INDEX = {};
  RO.GROUP_INDEX = {};
  RO.TOTAL_CHECKS = 0;
  RO.CHECKLIST.forEach(function (group) {
    RO.GROUP_INDEX[group.id] = group;
    group.items.forEach(function (item) {
      RO.CHECK_INDEX[item.id] = { item: item, group: group };
      RO.TOTAL_CHECKS += 1;
    });
  });

  RO.RESULTS = {
    pass: { label: 'Pass' },
    fail: { label: 'Fail' },
    na: { label: 'N/A' }
  };

  RO.SEVERITIES = [
    { id: 'critical', label: 'Critical', rank: 0 },
    { id: 'major', label: 'Major', rank: 1 },
    { id: 'minor', label: 'Minor', rank: 2 }
  ];
  RO.SEVERITY_MAP = {};
  RO.SEVERITIES.forEach(function (s) { RO.SEVERITY_MAP[s.id] = s; });

  RO.STATUSES = [
    { id: 'open', label: 'Open' },
    { id: 'in_progress', label: 'In progress' },
    { id: 'resolved', label: 'Resolved' }
  ];
  RO.STATUS_MAP = {};
  RO.STATUSES.forEach(function (s) { RO.STATUS_MAP[s.id] = s; });
  RO.OPEN_STATUSES = ['open', 'in_progress'];

  RO.SETTINGS = [
    { id: 'max_speed', label: 'Max speed', unit: 'm/s', hint: 'Top linear speed in clear aisles', placeholder: '1.2' },
    { id: 'safety_front', label: 'Front safety field', unit: 'm', hint: 'Stop field in front of the robot', placeholder: '2.0' },
    { id: 'safety_side', label: 'Side safety field', unit: 'm', hint: 'Lateral field on each side', placeholder: '0.6' },
    { id: 'safety_rear', label: 'Rear safety field', unit: 'm', hint: 'Stop field behind the robot', placeholder: '1.2' },
    { id: 'map_version', label: 'Map version', unit: '', hint: 'As loaded on the robot', placeholder: 'DHB-v4.2' },
    { id: 'firmware_version', label: 'Firmware version', unit: '', hint: 'Robot software release', placeholder: '4.8.1-lts' },
    { id: 'wifi_ssid', label: 'Wi-Fi SSID', unit: '', hint: 'Site network the robot joins', placeholder: 'SITE-ROBOT-5G' },
    { id: 'wifi_channel', label: 'Wi-Fi channel', unit: '', hint: 'Channel or band used at the site', placeholder: '44 (5 GHz)' }
  ].map(function (s, index) {
    return Object.assign({}, s, { code: 'SET-' + String(index + 1).padStart(2, '0') });
  });
  RO.SETTING_INDEX = {};
  RO.SETTINGS.forEach(function (s) { RO.SETTING_INDEX[s.id] = s; });

  RO.PROJECT_FIELDS = [
    { id: 'customer', label: 'Customer name', placeholder: 'Northwind Furniture', autocomplete: 'organization', wide: true },
    { id: 'site', label: 'Site / location', placeholder: 'Despatch Hall B, Leeds', autocomplete: 'off', wide: true },
    { id: 'robotModel', label: 'Robot model', placeholder: 'Fetch Freight 500', autocomplete: 'off' },
    { id: 'serial', label: 'Serial number', placeholder: 'FF5-02417', autocomplete: 'off', mono: true },
    { id: 'date', label: 'Commissioning date', type: 'date', autocomplete: 'off' },
    { id: 'engineer', label: 'Commissioning engineer', placeholder: 'Maya Okafor', autocomplete: 'name' }
  ];

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  RO.uid = function (prefix) {
    const rand = Math.random().toString(36).slice(2, 7);
    return (prefix || 'id') + '_' + Date.now().toString(36) + rand;
  };

  RO.esc = function (value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };

  RO.pad2 = function (value) { return String(value).padStart(2, '0'); };

  RO.todayISO = function (date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + RO.pad2(d.getMonth() + 1) + '-' + RO.pad2(d.getDate());
  };

  RO.daysAgoISO = function (days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return RO.todayISO(d);
  };

  RO.isISODate = function (value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parts = value.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.getFullYear() === parts[0] && d.getMonth() === parts[1] - 1 && d.getDate() === parts[2];
  };

  RO.parseDate = function (value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const parts = value.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  };

  RO.fmtDate = function (value, fallback) {
    const d = RO.parseDate(value);
    if (!d) return fallback === undefined ? 'Not set' : fallback;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  };

  RO.fmtTime = function (value) {
    const d = RO.parseDate(value);
    if (!d) return '';
    return RO.pad2(d.getHours()) + ':' + RO.pad2(d.getMinutes());
  };

  RO.fmtDateTime = function (value, fallback) {
    const d = RO.parseDate(value);
    if (!d) return fallback === undefined ? 'Not set' : fallback;
    return RO.fmtDate(value) + ', ' + RO.fmtTime(value);
  };

  RO.fmtCount = function (count, one, many) {
    return count + ' ' + (count === 1 ? one : (many || one + 's'));
  };

  RO.fmtBytes = function (bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  };

  RO.slugify = function (value) {
    const clean = String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return clean || 'project';
  };

  RO.hashString = function (input) {
    const str = String(input);
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };

  RO.sha256 = function (input) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const bytes = [];
    const text = String(input);
    for (let i = 0; i < text.length; i += 1) {
      let code = text.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          i += 1;
        }
      }
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    bytes.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;
    const w = new Array(64);
    for (let offset = 0; offset < bytes.length; offset += 64) {
      for (let i = 0; i < 16; i += 1) {
        w[i] = ((bytes[offset + i * 4] << 24) | (bytes[offset + i * 4 + 1] << 16) | (bytes[offset + i * 4 + 2] << 8) | bytes[offset + i * 4 + 3]) >>> 0;
      }
      for (let i = 16; i < 64; i += 1) {
        const x = w[i - 15];
        const y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;
      let f = h5;
      let g = h6;
      let h = h7;
      for (let i = 0; i < 64; i += 1) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(function (v) { return (v >>> 0).toString(16).padStart(8, '0'); }).join('');
  };

  RO.canonicalJSON = function (value) {
    if (value === null) return 'null';
    const type = typeof value;
    if (type === 'number') return isFinite(value) ? JSON.stringify(value) : 'null';
    if (type === 'boolean' || type === 'string') return JSON.stringify(value);
    if (Array.isArray(value)) {
      return '[' + value.map(function (item) { return RO.canonicalJSON(item === undefined ? null : item); }).join(',') + ']';
    }
    if (type === 'object') {
      const keys = Object.keys(value).filter(function (key) {
        return value[key] !== undefined && typeof value[key] !== 'function';
      }).sort();
      return '{' + keys.map(function (key) { return JSON.stringify(key) + ':' + RO.canonicalJSON(value[key]); }).join(',') + '}';
    }
    return 'null';
  };

  RO.asString = function (value, max) {
    return typeof value === 'string' ? value.slice(0, max || 500) : '';
  };

  RO.cleanPhoto = function (photo) {
    if (!photo || typeof photo !== 'object') return null;
    const data = typeof photo.data === 'string' ? photo.data : '';
    if (data.length > 2000000) return null;
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(data)) return null;
    let w = Number(photo.w);
    let h = Number(photo.h);
    if (!isFinite(w) || w <= 0) w = 4;
    if (!isFinite(h) || h <= 0) h = 3;
    return { data: data, w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  };

  RO.cleanSignature = function (dataUrl) {
    if (typeof dataUrl !== 'string' || dataUrl.length > 1500000) return null;
    return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl) ? dataUrl : null;
  };

  RO.shortIssueRef = function (issue) {
    const raw = String(issue && issue.id ? issue.id : '').replace(/[^a-z0-9]/gi, '').toUpperCase();
    return 'ISS-' + (raw.slice(-4) || '0000');
  };

  RO.icon = function (name, size) {
    const paths = {
      plus: '<path d="M12 5v14M5 12h14"/>',
      play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
      stop: '<rect x="6" y="6" width="12" height="12" rx="1.6" fill="currentColor" stroke="none"/>',
      'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
      'arrow-left': '<path d="M19 12H5M11 18l-6-6 6-6"/>',
      check: '<path d="M4.5 12.5l5 5 10-11"/>',
      x: '<path d="M6 6l12 12M18 6L6 18"/>',
      minus: '<path d="M5 12h14"/>',
      camera: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>',
      trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
      pencil: '<path d="M4 20h4L18.5 9.5l-4-4L4 16v4zM13.5 6.5l4 4"/>',
      download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
      upload: '<path d="M12 16V5M7 9l5-5 5 5M4 20h16"/>',
      list: '<path d="M8.5 6H20M8.5 12H20M8.5 18H20"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="2.6"/>',
      sliders: '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.3"/><circle cx="8.5" cy="17" r="2.3"/>',
      pen: '<path d="M4 20l4-1L19 8l-3-3L5 16l-1 4zM14.5 6.5l3 3"/>',
      file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>',
      alert: '<path d="M12 3l10 18H2zM12 9v5M12 17.5h.01"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
      shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
      clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4"/>',
      'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
      refresh: '<path d="M20 11a8 8 0 10-2.3 6.3M20 4.5V11h-6.5"/>',
      image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-5 4 4 2.5-2.5L20 17"/>',
      lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
      wifi: '<path d="M4 9a12 12 0 0116 0M7 12.5a7.5 7.5 0 0110 0M10 16a3.3 3.3 0 014 0M12 19h.01"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
      pulse: '<path d="M3 12h4l2.5-7 4.5 14 3-7h4"/>',
      robot: '<rect x="5" y="8" width="14" height="10" rx="2.5"/><path d="M12 4v4M9 12.5h.01M15 12.5h.01M9 15.5h6"/>',
      mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.6 7l8.4 6 8.4-6"/>',
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
      chevron: '<path d="M6 9l6 6 6-6"/>',
      grid: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
      folder: '<path d="M3.5 6.5a2 2 0 012-2h4l2 2.5h7a2 2 0 012 2v8.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
      bell: '<path d="M6 9a6 6 0 1112 0c0 5 2 6 2 6H4s2-1 2-6zM10 19a2 2 0 004 0"/>'
    };
    const s = size || 18;
    return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  };

  // Caranthir is the canonical API; keep RobotIQ available for older integrations.
  window.Caranthir = RO;
  window.RobotIQ = RO;
})();
