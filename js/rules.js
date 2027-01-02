/* Caranthir Handover Report - diagnostic rule engine (recommendation only).
   The readable rules file is rules.json. A copy is embedded below so the app also
   works from file:// where fetch() is blocked. No robot commands and no robot network code. */
(function () {
  'use strict';

  const RO = (window.Caranthir = window.Caranthir || {});

  const FALLBACK_RULES = {
    version: '1.0',
    description: 'Recommendation-only rules for Caranthir diagnostic snapshots. The app never sends a command to a robot and never changes a robot setting by itself. Each snapshot matches at most one rule. A proposed value outside its allowed range, or a snapshot with no matching rule, returns escalate_to_vendor. Values are never clamped.',
    allowlist: {
      raise_wifi_handoff: { label: 'Raise Wi-Fi handoff threshold', field: 'wifiHandoffThresholdDbm', unit: 'dBm', kind: 'number', min: -80, max: -60 },
      lower_zone_speed: { label: 'Lower zone speed', field: 'speedSetting', unit: '% of current', kind: 'number', min: 50, max: 98 },
      widen_obstacle_buffer: { label: 'Widen obstacle buffer', field: 'obstacleBufferCm', unit: 'cm', kind: 'number', min: 5, max: 50 },
      trim_map_zone: { label: 'Trim map zone', field: 'mapZone', kind: 'zone' },
      pause_and_resume_mission: { label: 'Pause and resume mission', kind: 'action' },
      rollback_to_last_verified_build: { label: 'Roll back to last verified build', kind: 'action' },
      escalate_to_vendor: { label: 'Escalate to vendor', kind: 'escalate' }
    },
    fallback: {
      fix: 'escalate_to_vendor',
      value: null,
      confidence: 'low',
      reason: 'No rule matches this snapshot. Escalate to the vendor with the snapshot details.'
    },
    rules: [
      {
        id: 'low_battery_dock',
        description: 'Battery is 15% or lower and the robot is not on the charger.',
        when: [
          { field: 'batteryPct', op: 'lte', value: 15 },
          { field: 'chargerState', op: 'neq', value: 'charging' },
          { field: 'chargerState', op: 'neq', value: 'docked' }
        ],
        fix: 'escalate_to_vendor',
        value: null,
        confidence: 'low',
        reason: 'Battery is too low for a reliable rerun. Escalate to the vendor to check the battery and the charger.'
      },
      {
        id: 'wifi_deep_fade_out_of_range',
        description: 'Error codes include WIFI-DEAD-ZONE and the Wi-Fi handoff threshold is -78 dBm or lower. This rule proposes a value above the allowed limit, so the engine refuses it.',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'WIFI-DEAD-ZONE' },
          { field: 'wifiHandoffThresholdDbm', op: 'lte', value: -78 }
        ],
        fix: 'raise_wifi_handoff',
        value: -52,
        confidence: 'medium',
        reason: 'A deep fade at this signal level needs a handoff threshold above the -60 dBm limit, so the value is refused and the case goes to the vendor.'
      },
      {
        id: 'wifi_dead_zone_handoff',
        description: 'Error codes include WIFI-DEAD-ZONE and the Wi-Fi handoff threshold is -70 dBm or lower.',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'WIFI-DEAD-ZONE' },
          { field: 'wifiHandoffThresholdDbm', op: 'lte', value: -70 }
        ],
        fix: 'raise_wifi_handoff',
        value: -62,
        confidence: 'high',
        reason: 'Raise the Wi-Fi handoff threshold to -62 dBm so the robot roams to the next access point before the link drops in the dead zone.'
      },
      {
        id: 'wifi_roam_drops',
        description: 'At least 4 handoffs were logged in the last 10 minutes and the Wi-Fi handoff threshold is -68 dBm or lower.',
        when: [
          { field: 'handoffCount10Min', op: 'gte', value: 4 },
          { field: 'wifiHandoffThresholdDbm', op: 'lte', value: -68 }
        ],
        fix: 'raise_wifi_handoff',
        value: -64,
        confidence: 'medium',
        reason: 'Raise the Wi-Fi handoff threshold to -64 dBm to reduce repeated roaming drops between access points.'
      },
      {
        id: 'obstacle_deep_block_out_of_range',
        description: 'Error codes include OBS-BLOCKED and the obstacle buffer is already 40 cm or more. This rule proposes a value above the allowed limit, so the engine refuses it.',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'OBS-BLOCKED' },
          { field: 'obstacleBufferCm', op: 'gte', value: 40 }
        ],
        fix: 'widen_obstacle_buffer',
        value: 80,
        confidence: 'low',
        reason: 'A blocked aisle with a buffer of 40 cm or more needs a value above the 50 cm limit, so the value is refused and the case goes to the vendor.'
      },
      {
        id: 'obstacle_blocked_aisle',
        description: 'Error codes include OBS-BLOCKED (the route is blocked and the robot stops).',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'OBS-BLOCKED' }
        ],
        fix: 'widen_obstacle_buffer',
        value: 25,
        confidence: 'high',
        reason: 'Widen the obstacle buffer to 25 cm so the robot sees the blocked aisle earlier and can plan around it.'
      },
      {
        id: 'zone_speed_limit_out_of_range',
        description: 'Error codes include OVERSPEED and the speed setting is 0.5 m/s or lower. This rule proposes a value below the allowed limit, so the engine refuses it.',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'OVERSPEED' },
          { field: 'speedSetting', op: 'lte', value: 0.5 }
        ],
        fix: 'lower_zone_speed',
        value: 40,
        confidence: 'low',
        reason: 'A zone speed at 40% of the current setting is below the 50% limit, so the value is refused and the case goes to the vendor.'
      },
      {
        id: 'zone_speed_too_high',
        description: 'Error codes include OVERSPEED (measured zone speed is above the site limit).',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'OVERSPEED' }
        ],
        fix: 'lower_zone_speed',
        value: 80,
        confidence: 'medium',
        reason: 'Lower the zone speed to 80% of the current setting to bring the robot back under the site speed limit.'
      },
      {
        id: 'map_wall_mismatch',
        description: 'Error codes include MAP-MISMATCH and a map zone is recorded (the robot sees a wall that is not on site).',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'MAP-MISMATCH' },
          { field: 'mapZone', op: 'neq', value: '' }
        ],
        fix: 'trim_map_zone',
        valueFrom: 'mapZone',
        confidence: 'medium',
        reason: 'Trim the recorded map zone to remove the wall that is not on site, then run the mission again.'
      },
      {
        id: 'charger_stuck',
        description: 'Charger state is fault (charging does not start at the dock).',
        when: [
          { field: 'chargerState', op: 'eq', value: 'fault' }
        ],
        fix: 'pause_and_resume_mission',
        value: null,
        confidence: 'medium',
        reason: 'Pause the mission and resume it so the dock handshake runs again without a manual restart.'
      },
      {
        id: 'firmware_build_fault',
        description: 'Error codes include FW-CRASH (the robot software faulted during the mission).',
        when: [
          { field: 'errorCodes', op: 'contains', value: 'FW-CRASH' }
        ],
        fix: 'rollback_to_last_verified_build',
        value: null,
        confidence: 'high',
        reason: 'Roll the robot back to the last verified build before the mission is run again.'
      }
    ]
  };

  const CONFIDENCE = ['low', 'medium', 'high'];
  const OPS = ['lt', 'lte', 'gt', 'gte', 'eq', 'neq', 'contains', 'not_contains', 'in', 'exists'];

  let rulesFile = FALLBACK_RULES;

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function validate(json) {
    if (!isPlainObject(json) || !isPlainObject(json.allowlist) || !Array.isArray(json.rules)) return false;
    if (!json.rules.length) return false;
    const fallback = json.fallback;
    if (!isPlainObject(fallback) || !json.allowlist[fallback.fix]) return false;
    for (let i = 0; i < json.rules.length; i += 1) {
      const rule = json.rules[i];
      if (!isPlainObject(rule) || typeof rule.id !== 'string' || !rule.id) return false;
      if (!Array.isArray(rule.when) || !rule.when.length) return false;
      if (!json.allowlist[rule.fix]) return false;
      if (CONFIDENCE.indexOf(rule.confidence) === -1) return false;
      if (typeof rule.reason !== 'string' || !rule.reason) return false;
      for (let j = 0; j < rule.when.length; j += 1) {
        const cond = rule.when[j];
        if (!isPlainObject(cond) || typeof cond.field !== 'string' || OPS.indexOf(cond.op) === -1) return false;
      }
    }
    return true;
  }

  function roundTo(value, places) {
    const f = Math.pow(10, places === undefined ? 2 : places);
    return Math.round(value * f) / f;
  }

  function codeListIncludes(actual, expected) {
    const tokens = String(actual).split(/[\s,;]+/).filter(Boolean);
    const needle = String(expected).trim().toUpperCase();
    if (!needle) return false;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].toUpperCase() === needle) return true;
    }
    return false;
  }

  function conditionMatches(conditions, snapshot) {
    for (let i = 0; i < conditions.length; i += 1) {
      const cond = conditions[i];
      const raw = snapshot ? snapshot[cond.field] : undefined;
      const actual = raw === null || raw === undefined ? '' : raw;
      const expected = cond.value;
      switch (cond.op) {
        case 'contains':
          if (cond.field === 'errorCodes') {
            if (!codeListIncludes(actual, expected)) return false;
          } else if (String(actual).toLowerCase().indexOf(String(expected).toLowerCase()) === -1) return false;
          break;
        case 'not_contains':
          if (cond.field === 'errorCodes') {
            if (codeListIncludes(actual, expected)) return false;
          } else if (String(actual).toLowerCase().indexOf(String(expected).toLowerCase()) !== -1) return false;
          break;
        case 'eq':
          if (actual === '' || String(actual) !== String(expected)) return false;
          break;
        case 'neq':
          // A missing value is not equal to a non-empty value, so low battery still matches
          // when the charger state is missing. Map zone still requires a value to be recorded.
          if (String(actual) === String(expected)) return false;
          break;
        case 'in':
          if (!Array.isArray(expected) || expected.map(String).indexOf(String(actual)) === -1) return false;
          break;
        case 'exists':
          if (expected ? actual === '' : actual !== '') return false;
          break;
        default: {
          if (actual === '' || !isFinite(Number(actual))) return false;
          const a = Number(actual);
          const e = Number(expected);
          if (!isFinite(e)) return false;
          if (cond.op === 'lt' && !(a < e)) return false;
          if (cond.op === 'lte' && !(a <= e)) return false;
          if (cond.op === 'gt' && !(a > e)) return false;
          if (cond.op === 'gte' && !(a >= e)) return false;
        }
      }
    }
    return true;
  }

  function currentTextFor(fix, snapshot, allow) {
    if (!snapshot) return '';
    if (fix === 'raise_wifi_handoff') {
      const v = snapshot.wifiHandoffThresholdDbm;
      return v === null || v === undefined ? '' : v + ' dBm';
    }
    if (fix === 'lower_zone_speed') {
      const v = snapshot.speedSetting;
      return v === null || v === undefined ? '' : v + ' m/s';
    }
    if (fix === 'widen_obstacle_buffer') {
      const v = snapshot.obstacleBufferCm;
      return v === null || v === undefined ? '' : v + ' cm';
    }
    if (fix === 'trim_map_zone') return snapshot.mapZone || '';
    return '';
  }

  function valueTextFor(fix, value, snapshot, allow) {
    if (fix === 'raise_wifi_handoff') return value + ' dBm';
    if (fix === 'lower_zone_speed') {
      const speed = Number(snapshot && snapshot.speedSetting);
      const suffix = isFinite(speed) && speed > 0 ? ' (about ' + roundTo(speed * Number(value) / 100, 2) + ' m/s)' : '';
      return value + '% of current' + suffix;
    }
    if (fix === 'widen_obstacle_buffer') return value + ' cm';
    if (fix === 'trim_map_zone') return String(value);
    return '';
  }

  function escalateProposal(base, reason, extra) {
    const e = extra || {};
    return Object.assign({
      ruleId: e.ruleId || 'fallback',
      description: e.description || 'No rule matched this snapshot.',
      fix: 'escalate_to_vendor',
      fixLabel: rulesFile.allowlist.escalate_to_vendor.label,
      currentField: e.currentField || '',
      currentValue: e.currentValue === undefined ? null : e.currentValue,
      currentText: e.currentText || '',
      proposedValue: e.proposedValue === undefined ? null : e.proposedValue,
      valueText: e.valueText || '',
      unit: e.unit || '',
      confidence: 'low',
      reason: reason,
      escalated: true,
      refused: !!e.refused,
      refusedReason: e.refused ? reason : '',
      originalRuleId: e.originalRuleId || '',
      originalFix: e.originalFix || '',
      originalFixLabel: e.originalFixLabel || '',
      originalValue: e.originalValue === undefined ? null : e.originalValue,
      originalValueText: e.originalValueText || '',
      actionText: 'Escalate to vendor'
    }, base || {});
  }

  function buildProposal(rule, snapshot, file) {
    const allow = file.allowlist;
    const def = allow[rule.fix];
    const label = def ? def.label : rule.fix;
    const currentValue = def && def.field && snapshot ? (snapshot[def.field] === undefined ? null : snapshot[def.field]) : null;
    const currentText = def ? currentTextFor(rule.fix, snapshot, allow) : '';
    const rawValue = rule.valueFrom ? (snapshot ? snapshot[rule.valueFrom] : undefined) : rule.value;

    if (rule.fix === 'escalate_to_vendor') {
      return escalateProposal(null, rule.reason, {
        ruleId: rule.id, description: rule.description, currentField: def && def.field || '', currentValue: currentValue, currentText: currentText
      });
    }

    if (def && def.kind === 'number') {
      const currentMissing = currentValue === null || currentValue === undefined || currentValue === '' || !isFinite(Number(currentValue));
      const speedInvalid = rule.fix === 'lower_zone_speed' && !currentMissing && Number(currentValue) <= 0;
      if (currentMissing || speedInvalid) {
        const reason = rule.fix === 'lower_zone_speed'
          ? 'No speed setting is recorded in this snapshot, so the lower zone speed fix cannot be calculated or proposed. Escalate to the vendor with the snapshot details.'
          : 'No current value for ' + label + ' is recorded in this snapshot, so the fix cannot be proposed. Escalate to the vendor with the snapshot details.';
        return escalateProposal(null, reason, {
          ruleId: rule.id,
          description: rule.description,
          currentField: def.field || '',
          currentValue: currentValue,
          currentText: currentText
        });
      }
      const num = Number(rawValue);
      const validNumber = rawValue !== null && rawValue !== undefined && rawValue !== '' && isFinite(num);
      const outOfRange = !validNumber || num < def.min || num > def.max;
      // "Raise" and "widen" fixes must never lower the value the robot already has.
      const increases = rule.fix === 'raise_wifi_handoff' || rule.fix === 'widen_obstacle_buffer';
      const notHigher = increases && currentValue !== null && currentValue !== '' && num <= Number(currentValue);
      if (outOfRange || notHigher) {
        const shown = rawValue === null || rawValue === undefined || rawValue === '' ? 'missing' : String(rawValue);
        const why = outOfRange
          ? 'it is outside the allowed range ' + def.min + ' to ' + def.max + ' ' + def.unit
          : 'it is not above the current setting of ' + currentValue + ' ' + def.unit;
        const reason = 'Refused ' + label + ' value ' + shown + (validNumber ? ' ' + def.unit : '') + ': ' + why + '. Escalated to vendor without clamping.';
        return escalateProposal(null, reason, {
          ruleId: rule.id,
          description: rule.description,
          currentField: def.field || '',
          currentValue: currentValue,
          currentText: currentText,
          proposedValue: validNumber ? num : rawValue === undefined ? null : rawValue,
          valueText: validNumber ? valueTextFor(rule.fix, num, snapshot, allow) : '',
          unit: def.unit,
          refused: true,
          originalRuleId: rule.id,
          originalFix: rule.fix,
          originalFixLabel: label,
          originalValue: validNumber ? num : (rawValue === undefined ? null : rawValue),
          originalValueText: validNumber ? valueTextFor(rule.fix, num, snapshot, allow) : ''
        });
      }
      return {
        ruleId: rule.id,
        description: rule.description,
        fix: rule.fix,
        fixLabel: label,
        currentField: def.field || '',
        currentValue: currentValue,
        currentText: currentText,
        proposedValue: num,
        valueText: valueTextFor(rule.fix, num, snapshot, allow),
        unit: def.unit,
        confidence: rule.confidence,
        reason: rule.reason,
        escalated: false,
        refused: false,
        refusedReason: '',
        originalRuleId: '',
        originalFix: '',
        originalFixLabel: '',
        originalValue: null,
        originalValueText: '',
        actionText: label + ': ' + valueTextFor(rule.fix, num, snapshot, allow)
      };
    }

    if (def && def.kind === 'zone') {
      const zone = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
      if (!zone) {
        const reason = 'Refused ' + label + ': the snapshot has no map zone name. Escalated to vendor without clamping.';
        return escalateProposal(null, reason, {
          ruleId: rule.id, description: rule.description, currentField: 'mapZone', currentValue: currentValue, currentText: currentText,
          refused: true, originalRuleId: rule.id, originalFix: rule.fix, originalFixLabel: label
        });
      }
      return {
        ruleId: rule.id,
        description: rule.description,
        fix: rule.fix,
        fixLabel: label,
        currentField: 'mapZone',
        currentValue: currentValue,
        currentText: currentText,
        proposedValue: zone,
        valueText: zone,
        unit: '',
        confidence: rule.confidence,
        reason: rule.reason,
        escalated: false,
        refused: false,
        refusedReason: '',
        originalRuleId: '',
        originalFix: '',
        originalFixLabel: '',
        originalValue: null,
        originalValueText: '',
        actionText: label + ': ' + zone
      };
    }

    return {
      ruleId: rule.id,
      description: rule.description,
      fix: rule.fix,
      fixLabel: label,
      currentField: '',
      currentValue: null,
      currentText: '',
      proposedValue: null,
      valueText: '',
      unit: '',
      confidence: rule.confidence,
      reason: rule.reason,
      escalated: false,
      refused: false,
      refusedReason: '',
      originalRuleId: '',
      originalFix: '',
      originalFixLabel: '',
      originalValue: null,
      originalValueText: '',
      actionText: label
    };
  }

  function evaluate(snapshot, file) {
    const rules = validate(file) ? file : rulesFile;
    const list = rules.rules || [];
    const matched = [];
    for (let i = 0; i < list.length; i += 1) {
      if (conditionMatches(list[i].when, snapshot)) matched.push(list[i]);
    }
    if (matched.length) {
      const first = matched[0];
      // Low battery and other direct escalations take priority over other rules.
      if (first.fix !== 'escalate_to_vendor') {
        const fixes = [];
        for (let i = 0; i < matched.length; i += 1) {
          if (fixes.indexOf(matched[i].fix) === -1) fixes.push(matched[i].fix);
        }
        // Two different fixes mean more than one fault is present. Never pick one over the other.
        if (fixes.length > 1) {
          const labels = fixes.map(function (fix) {
            const def = rules.allowlist && rules.allowlist[fix];
            return def ? def.label : fix;
          });
          return escalateProposal(null, 'More than one fault is present in this snapshot (' + labels.join('; ') + '). A single proposed fix is not safe. Escalate to the vendor with the snapshot details.', {
            ruleId: 'multiple_faults',
            description: 'More than one fault is present in this snapshot. Escalate instead of proposing one fix for two faults.'
          });
        }
      }
      return buildProposal(first, snapshot, rules);
    }
    const fallback = rules.fallback || FALLBACK_RULES.fallback;
    return escalateProposal(null, fallback.reason, {
      ruleId: 'fallback',
      description: 'No rule matches this snapshot.'
    });
  }

  let resolveReady;
  const ready = new Promise(function (resolve) { resolveReady = resolve; });

  function load() {
    if (typeof fetch !== 'function') {
      resolveReady(rulesFile);
      return ready;
    }
    return fetch('rules.json', { cache: 'no-cache' }).then(function (response) {
      if (!response.ok) throw new Error('rules file not available');
      return response.json();
    }).then(function (json) {
      if (!validate(json)) throw new Error('rules file is not valid');
      rulesFile = json;
      resolveReady(rulesFile);
      return rulesFile;
    }).catch(function () {
      resolveReady(rulesFile);
      return rulesFile;
    });
  }

  RO.Rules = {
    ready: ready,
    load: load,
    getRules: function () { return rulesFile; },
    fallback: FALLBACK_RULES,
    validate: validate,
    evaluate: evaluate,
    matches: conditionMatches,
    fixLabel: function (fix) {
      const def = rulesFile.allowlist && rulesFile.allowlist[fix];
      return def ? def.label : fix;
    },
    allowlist: function () { return rulesFile.allowlist || {}; },
    confidenceLabel: function (value) {
      return value === 'high' ? 'High' : (value === 'medium' ? 'Medium' : 'Low');
    }
  };

  load();
})();
