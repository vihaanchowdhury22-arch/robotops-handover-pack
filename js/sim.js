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
¶»§q«^