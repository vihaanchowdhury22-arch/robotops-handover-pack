/* Caranthir Handover Report - built-in robot simulator (no hardware, no network).
   A small 2D warehouse model with a tick loop. The simulator only changes its own
   internal parameters. It never sends a command to a robot and makes no network calls. */
(function () {
  'use strict';

  const RO = (window.RobotIQ = window.RobotIQ || {});

  const METERS_PER_UNIT = 0.16;
  const DEFAULT_WIFI_THRESHOLD = -72;

  const ZONES = [
    { id: 'Dock 1', label: 'DOCK 1', x: 2, y: 6, w: 18, h: 16 },
    { id: 'Aisle 1', label: 'AISLE 1', x: 22, y: 11, w: 56, h: 6 },
    { id: 'Aisle 2', label: 'AISLE 2', x: 22, y: 21, w: 56, h: 6 },
    { id: 'Aisle 3', label: 'AISLE 3', x: 22, y: 31, w: 56, h: 6 },
    { id: 'Aisle 4', label: 'AISLE 4', x: 22, y: 41, w: 56, h: 6 },
    { id: 'Drop zone', label: 'DROP ZONE', x: 80, y: 36, w: 16, h: 16 },
    { id: 'Dock 2', label: 'DOCK 2', x: 2, y: 42, w: 18, h: 14 },
    { id: 'Transit', label: 'TRANSIT', x: 16, y: 51, w: 68, h: 6 }
  ];

  const ZONE_NAMES = ZONES.map(function (zone) { return zone.id; });

  const ROUTE = [
    { x: 10, y: 14, zone: 'Dock 1' },
    { x: 24, y: 14, zone: 'Aisle 1' },
    { x: 72, y: 14, zone: 'Aisle 1' },
    { x: 72, y: 24, zone: 'Aisle 2' },
    { x: 24, y: 24, zone: 'Aisle 2' },
    { x: 24, y: 34, zone: 'Aisle 3' },
    { x: 72, y: 34, zone: 'Aisle 3' },
    { x: 72, y: 44, zone: 'Aisle 4' },
    { x: 36, y: 44, zone: 'Aisle 4' },
    { x: 86, y: 44, zone: 'Drop zone' },
    { x: 86, y: 54, zone: 'Transit' },
    { x: 10, y: 54, zone: 'Transit' },
    { x: 10, y: 49, zone: 'Dock 2' }
  ];

  const FAULTS = [
    { id: 'wifi_dead_zone', label: 'Wi-Fi dead zone', zone: 'Aisle 4', hint: 'Signal drops in Aisle 4.' },
    { id: 'blocked_aisle', label: 'Blocked aisle', zone: 'Aisle 2', hint: 'Obstacle placed in Aisle 2.' },
    { id: 'slow_zone', label: 'Slow zone', zone: 'Aisle 3', hint: 'Speed halved in Aisle 3.' },
    { id: 'stuck_charging', label: 'Stuck charging', zone: 'Dock 2', hint: 'Charging fails at Dock 2.' },
    { id: 'map_mismatch', label: 'Map mismatch', zone: 'Aisle 3', hint: 'Robot sees a wall in Aisle 3 that is not on site.' },
    { id: 'low_battery', label: 'Low battery', zone: '', hint: 'Battery drops to 12% during the mission.' }
  ];
  const FAULT_IDS = FAULTS.map(function (fault) { return fault.id; });

  function roundTo(value, places) {
    const f = Math.pow(10, places === undefined ? 2 : places);
    return Math.round(value * f) / f;
  }

  function create(options) {
    const opts = options || {};
    const state = {
      missionName: 'Simulated mission',
      targetSeconds: 60,
      active: false,
      completed: false,
      result: null,
      elapsedSeconds: 0,
      startedAt: null,
      interventions: 0,
      routeIndex: 0,
      x: ROUTE[0].x,
      y: ROUTE[0].y,
      zone: ROUTE[0].zone,
      state: 'idle',
      battery: 100,
      wifiStrength: -60,
      wifiThreshold: DEFAULT_WIFI_THRESHOLD,
      obstacleBufferCm: 12,
      speedSetting: 1.2,
      zoneSpeedPct: null,
      build: '4.8.1-lts',
      chargerState: 'idle',
      errorCodes: '',
      faults: {},
      appliedFixes: [],
      stalledBy: null,
      stalledBySnapshotId: null,
      lowBatteryNotified: false,
      events: [],
      lastRun: null
    };
    FAULT_IDS.forEach(function (id) { state.faults[id] = false; });

    function nowISO() { return new Date().toISOString(); }

    function emit(type, text) {
      const event = { type: type, text: text, at: nowISO(), elapsed: roundTo(state.elapsedSeconds, 1) };
      state.events.push(event);
      if (state.events.length > 120) state.events.splice(0, state.events.length - 120);
      if (opts.onEvent) opts.onEvent(event);
      return event;
    }

    function drain(dt) {
      state.battery = Math.max(0, state.battery - dt * 0.05);
    }

    function buildDiagnostic(fault, codes, note) {
      const charger = state.chargerState && state.chargerState !== 'unknown' ? state.chargerState : 'idle';
      return {
        mission: state.missionName,
        mapZone: state.zone,
        speedSetting: state.speedSetting,
        obstacleBufferCm: state.obstacleBufferCm,
        wifiHandoffThresholdDbm: state.wifiThreshold,
        handoffCount10Min: fault === 'wifi_dead_zone' ? 4 : 0,
        batteryPct: Math.max(0, Math.min(100, Math.round(state.battery))),
        chargerState: charger,
        errorCodes: codes,
        engineerNote: 'Simulator auto snapshot: ' + (note || 'the mission stopped') + ' (fault: ' + fault + ').',
        photo: null,
        linkedRunId: ''
      };
    }

    function finalizeRun(result, reason) {
      const target = state.targetSeconds;
      const actual = Math.max(0.1, roundTo(state.elapsedSeconds, 1));
      const run = {
        mission: state.missionName,
        targetSeconds: target,
        actualSeconds: actual,
        result: result,
        interventions: state.interventions,
        note: 'Simulator run: ' + reason + (state.appliedFixes.length ? ' Simulated fixes applied: ' + state.appliedFixes.map(function (fix) { return fix.fix; }).join(', ') + '.' : ''),
        startedAt: state.startedAt || nowISO()
      };
      state.lastRun = run;
      if (opts.onRunEnd) opts.onRunEnd(run);
      return run;
    }

    function completeMission(success) {
      state.active = false;
      state.completed = !!success;
      const target = state.targetSeconds;
      const actual = roundTo(state.elapsedSeconds, 1);
      if (!success) {
        state.result = 'fail';
        state.state = 'idle';
        emit('mission_failed', 'Mission failed.');
        finalizeRun('fail', 'mission failed');
        return state.lastRun;
      }
      state.state = 'charging';
      state.chargerState = 'charging';
      if (target !== null && target !== undefined && actual > target) {
        state.result = 'fail';
        emit('mission_failed', 'Mission finished in ' + actual + ' s, over the ' + target + ' s target.');
        finalizeRun('fail', 'finished over target (' + actual + ' s against ' + target + ' s)');
      } else {
        state.result = 'pass';
        emit('mission_completed', 'Mission completed in ' + actual + ' s within the ' + (target === null || target === undefined ? 'set' : target + ' s') + ' target.');
        finalizeRun('pass', 'mission completed');
      }
      return state.lastRun;
    }

    function failMission(reason, codes, withSnapshot) {
      if (!state.active) return null;
      state.active = false;
      state.completed = false;
      state.result = 'fail';
      state.state = 'idle';
      state.stalledBy = null;
      if (codes) state.errorCodes = codes;
      emit('mission_failed', reason);
      if (withSnapshot && opts.onStall) {
        const snap = opts.onStall(buildDiagnostic(withSnapshot, codes || '', reason));
        if (snap && snap.id) state.stalledBySnapshotId = snap.id;
      }
      return finalizeRun('fail', reason);
    }

    function stall(fault, codes, text) {
      state.state = 'faulted';
      state.stalledBy = fault;
      state.stalledBySnapshotId = null;
      state.errorCodes = codes;
      if (fault === 'stuck_charging') state.chargerState = 'fault';
      emit('intervention_needed', text);
      if (opts.onStall) {
        const snap = opts.onStall(buildDiagnostic(fault, codes, text));
        if (snap && snap.id) state.stalledBySnapshotId = snap.id;
      }
    }

    function handleZoneEntry(zone, waypointIndex) {
      // Wi-Fi handoff at the entry to Aisle 2 when no dead zone is present.
      if (zone === 'Aisle 2' && waypointIndex === 3) {
        if (!state.faults.blocked_aisle) {
          state.wifiStrength = -66;
          emit('wifi_handoff', 'Wi-Fi handoff at ' + state.wifiThreshold + ' dBm. Link kept in Aisle 2.');
        }
        if (state.faults.blocked_aisle) {
          emit('obstacle_detected', 'Obstacle detected in Aisle 2.');
          if (state.obstacleBufferCm >= 20) {
            // Buffer is wide enough to see the obstacle early and plan around it.
            state.obstacleBufferCm = state.obstacleBufferCm;
          } else {
            stall('blocked_aisle', 'OBS-BLOCKED', 'Route blocked in Aisle 2. Obstacle buffer is ' + state.obstacleBufferCm + ' cm.');
            return true;
          }
        }
      }
      if (zone === 'Aisle 3' && waypointIndex === 5) {
        if (state.faults.map_mismatch) {
          emit('obstacle_detected', 'Unexpected wall seen in Aisle 3.');
          stall('map_mismatch', 'MAP-MISMATCH', 'Map and site do not match in Aisle 3.');
          return true;
        }
      }
      if (zone === 'Aisle 4' && waypointIndex === 7) {
        state.wifiStrength = -86;
        emit('low_wifi', 'Wi-Fi signal dropped to -86 dBm in Aisle 4.');
        if (state.faults.wifi_dead_zone) {
          if (state.wifiThreshold >= -65) {
            state.wifiStrength = -68;
            emit('wifi_handoff', 'Wi-Fi handoff at ' + state.wifiThreshold + ' dBm kept the link up in Aisle 4.');
          } else {
            stall('wifi_dead_zone', 'WIFI-DEAD-ZONE, LOW-WIFI', 'Wi-Fi link dropped in Aisle 4. Handoff threshold is ' + state.wifiThreshold + ' dBm.');
            return true;
          }
        }
      }
      return false;
    }

    function arriveAtDock() {
      state.x = ROUTE[ROUTE.length - 1].x;
      state.y = ROUTE[ROUTE.length - 1].y;
      state.zone = 'Dock 2';
      emit('zone_entered', 'Entered Dock 2.');
      emit('docked', 'Docked at Dock 2.');
      if (state.faults.stuck_charging) {
        state.chargerState = 'fault';
        emit('intervention_needed', 'Charging did not start at Dock 2.');
        stall('stuck_charging', 'CHARGE-FAULT', 'Charging did not start at Dock 2.');
        return;
      }
      state.chargerState = 'charging';
      completeMission(true);
    }

    function startMission(input) {
      const data = input || {};
      state.missionName = String(data.mission || state.missionName || 'Simulated mission').slice(0, 160);
      if (data.targetSeconds !== undefined) {
        state.targetSeconds = data.targetSeconds === null || data.targetSeconds === undefined ? null : Number(data.targetSeconds);
      }
      state.active = true;
      state.completed = false;
      state.result = null;
      state.elapsedSeconds = 0;
      state.startedAt = nowISO();
      state.interventions = 0;
      state.routeIndex = 0;
      state.x = ROUTE[0].x;
      state.y = ROUTE[0].y;
      state.zone = ROUTE[0].zone;
      state.state = 'moving';
      state.chargerState = 'idle';
      state.errorCodes = '';
      state.stalledBy = null;
      state.stalledBySnapshotId = null;
      state.lowBatteryNotified = false;
      state.battery = state.faults.low_battery ? 12 : 100;
      state.wifiStrength = -60;
      state.lastRun = null;
      emit('mission_started', 'Mission started at Dock 1. Target ' + (state.targetSeconds === null ? 'not set' : state.targetSeconds + ' s') + '.');
      emit('zone_entered', 'Entered Dock 1.');
      return state;
    }

    function currentSpeedUnitsPerSec() {
      let factor = 1;
      if (state.zone === 'Aisle 3' && state.faults.slow_zone) factor *= 0.5;
      if (state.zone === 'Aisle 3' && state.zoneSpeedPct !== null) factor *= Math.max(0.3, Math.min(1, state.zoneSpeedPct / 100));
      const speed = Math.max(0.05, Number(state.speedSetting) || 1);
      return (speed / METERS_PER_UNIT) * factor;
    }

    function tick(dtSeconds) {
      const dt = Math.max(0, Math.min(5, Number(dtSeconds) || 0));
      if (!dt) return state;
      if (!state.active) {
        if (state.state === 'charging') state.battery = Math.min(100, state.battery + dt * 2);
        return state;
      }
      if (state.state === 'faulted' || state.state === 'waiting') {
        // Stall time still counts as cycle time until the run is aborted or resumes.
        state.elapsedSeconds += dt;
        drain(dt);
        return state;
      }
      if (state.state !== 'moving') return state;

      state.elapsedSeconds += dt;
      drain(dt);

      if (state.battery <= 15 && !state.lowBatteryNotified) {
        state.lowBatteryNotified = true;
        emit('battery_low', 'Battery at ' + Math.round(state.battery) + '%.');
        if (state.faults.low_battery) {
          failMission('Mission stopped: battery low.', 'LOW-BATTERY', 'low_battery');
          return state;
        }
      }

      let remaining = currentSpeedUnitsPerSec() * dt;
      let guard = 0;
      while (remaining > 0 && state.active && state.state === 'moving' && guard < 40) {
        guard += 1;
        const target = ROUTE[state.routeIndex + 1];
        if (!target) {
          arriveAtDock();
          break;
        }
        const dx = target.x - state.x;
        const dy = target.y - state.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= remaining) {
          state.x = target.x;
          state.y = target.y;
          remaining -= dist;
          state.routeIndex += 1;
          const wp = ROUTE[state.routeIndex];
          if (wp.zone !== state.zone) {
            state.zone = wp.zone;
            emit('zone_entered', 'Entered ' + wp.zone + '.');
          }
          if (handleZoneEntry(wp.zone, state.routeIndex)) break;
          if (state.routeIndex >= ROUTE.length - 1) {
            arriveAtDock();
            break;
          }
        } else {
          state.x += (dx / dist) * remaining;
          state.y += (dy / dist) * remaining;
          remaining = 0;
        }
      }
      return state;
    }

    function setFault(name, on) {
      if (FAULT_IDS.indexOf(name) === -1) return false;
      state.faults[name] = !!on;
      if (name === 'low_battery') {
        if (on) {
          state.battery = 12;
          state.lowBatteryNotified = true;
        } else if (state.battery <= 15) {
          state.battery = 80;
        }
      }
      if (name === 'wifi_dead_zone' && on && state.wifiThreshold < -65) state.wifiStrength = -72;
      return true;
    }

    function logIntervention() {
      state.interventions += 1;
      emit('intervention_logged', 'Human intervention #' + state.interventions + ' logged.');
      return state.interventions;
    }

    function applyFix(fix, value, meta) {
      const n = Number(value);
      if (fix === 'raise_wifi_handoff') {
        if (!isFinite(n)) return { ok: false, resumed: false, message: 'The proposed Wi-Fi threshold is not a number.' };
        state.wifiThreshold = n;
      } else if (fix === 'lower_zone_speed') {
        if (!isFinite(n)) return { ok: false, resumed: false, message: 'The proposed speed percentage is not a number.' };
        state.zoneSpeedPct = n;
        state.faults.slow_zone = false;
      } else if (fix === 'widen_obstacle_buffer') {
        if (!isFinite(n)) return { ok: false, resumed: false, message: 'The proposed buffer is not a number.' };
        state.obstacleBufferCm = n;
      } else if (fix === 'trim_map_zone') {
        state.faults.map_mismatch = false;
      } else if (fix === 'pause_and_resume_mission') {
        state.faults.stuck_charging = false;
        if (state.chargerState === 'fault') state.chargerState = 'charging';
      } else if (fix === 'rollback_to_last_verified_build') {
        state.faults.map_mismatch = false;
      } else {
        return { ok: false, resumed: false, message: 'Escalated to the vendor. No simulator fix was applied.' };
      }
      state.appliedFixes.push({ fix: fix, value: value === undefined ? null : value, at: nowISO(), snapshotId: meta && meta.snapshotId ? meta.snapshotId : '' });

      const stalledBy = state.stalledBy;
      if (state.state === 'faulted' && stalledBy) {
        let clears = false;
        if (stalledBy === 'wifi_dead_zone' && fix === 'raise_wifi_handoff') clears = state.wifiThreshold >= -65;
        else if (stalledBy === 'blocked_aisle' && fix === 'widen_obstacle_buffer') clears = state.obstacleBufferCm >= 20;
        else if (stalledBy === 'map_mismatch' && (fix === 'trim_map_zone' || fix === 'pause_and_resume_mission')) clears = true;
        else if (stalledBy === 'stuck_charging' && fix === 'pause_and_resume_mission') clears = true;
        else if (stalledBy === 'firmware_build' && (fix === 'rollback_to_last_verified_build' || fix === 'pause_and_resume_mission')) clears = true;

        if (clears) {
          state.stalledBy = null;
          state.stalledBySnapshotId = null;
          state.errorCodes = '';
          if (stalledBy === 'stuck_charging') {
            state.active = true;
            state.state = 'moving';
            state.chargerState = 'charging';
            state.x = ROUTE[ROUTE.length - 1].x;
            state.y = ROUTE[ROUTE.length - 1].y;
            const run = completeMission(true);
            return { ok: true, resumed: true, completed: true, run: run, message: 'Simulator fix applied. Charging started and the mission completed.' };
          }
          state.state = 'moving';
          return { ok: true, resumed: true, completed: false, message: 'Simulator fix applied. The mission resumed from ' + state.zone + '.' };
        }
        return { ok: true, resumed: false, completed: false, message: 'Simulator parameter changed, but the robot is still stalled. This fix does not clear the cause in ' + state.zone + '.' };
      }
      return { ok: true, resumed: false, completed: false, message: 'Simulator parameter changed. No mission is waiting.' };
    }

    function abortMission() {
      if (!state.active && state.state !== 'faulted') return null;
      const actualReason = state.state === 'faulted'
        ? 'Mission failed: the robot stayed stalled in ' + state.zone + (state.stalledBy ? ' (' + state.stalledBy + ')' : '') + '.'
        : 'Mission aborted by the operator.';
      state.active = false;
      state.completed = false;
      state.result = 'fail';
      state.state = 'idle';
      state.stalledBy = null;
      emit('mission_failed', actualReason);
      return finalizeRun('fail', actualReason);
    }

    function reset() {
      state.active = false;
      state.completed = false;
      state.result = null;
      state.elapsedSeconds = 0;
      state.startedAt = null;
      state.interventions = 0;
      state.routeIndex = 0;
      state.x = ROUTE[0].x;
      state.y = ROUTE[0].y;
      state.zone = ROUTE[0].zone;
      state.state = 'idle';
      state.battery = 100;
      state.wifiStrength = -60;
      state.wifiThreshold = DEFAULT_WIFI_THRESHOLD;
      state.obstacleBufferCm = 12;
      state.zoneSpeedPct = null;
      state.build = '4.8.1-lts';
      state.chargerState = 'idle';
      state.errorCodes = '';
      FAULT_IDS.forEach(function (id) { state.faults[id] = false; });
      state.appliedFixes = [];
      state.stalledBy = null;
      state.stalledBySnapshotId = null;
      state.lowBatteryNotified = false;
      state.events = [];
      state.lastRun = null;
    }

    return {
      getState: function () { return state; },
      startMission: startMission,
      tick: tick,
      setFault: setFault,
      toggleFault: function (name) { return setFault(name, !state.faults[name]); },
      logIntervention: logIntervention,
      applyFix: applyFix,
      abortMission: abortMission,
      reset: reset
    };
  }

  RO.Sim = {
    METERS_PER_UNIT: METERS_PER_UNIT,
    ZONES: ZONES,
    ZONE_NAMES: ZONE_NAMES,
    ROUTE: ROUTE,
    FAULTS: FAULTS,
    DEFAULT_WIFI_THRESHOLD: DEFAULT_WIFI_THRESHOLD,
    create: create
  };
})();
