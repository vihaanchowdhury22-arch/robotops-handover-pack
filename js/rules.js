/* Caranthir Handover Report - diagnostic rule engine (recommendation only).
   The readable rules file is rules.json. A copy is embedded below so the app also
   works from file:// where fetch() is blocked. No robot commands and no robot network code. */
(function () {
  'use strict';

  const RO = (window.RobotIQ = window.RobotIQ || {});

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
      escalate_to_vendor: { label: 'Escalate to vendor',¶»§q«^