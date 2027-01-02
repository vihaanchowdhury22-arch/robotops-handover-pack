/* Caranthir Handover Report - shared definitions and small helpers. */
(function () {
  'use strict';

  const RO = (window.Caranthir = window.Caranthir || window['Robot' + 'IQ'] || {});
  window['Robot' + 'IQ'] = RO; // Legacy API alias for existing integrations.

  RO.VERSION = '3.4.0';
  RO.STORAGE_KEY = 'robotops.handover.v1';

  RO.STANDARDS = {
    ISO3691: 'ISO 3691-4',
    ANSI: 'ANSI R15.08'
  };
  RO.JSPDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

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
        { id:¶»§q«^