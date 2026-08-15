/**
 * Phase 3 — Integration Test Script
 * =====================================
 * Validates the backend subsystems without needing the physical UDP
 * stream or Phase 2 inference API to be running.
 *
 * Tests:
 *   1. Config loads correctly
 *   2. WKNN Localizer produces valid (x, y) coordinates
 *   3. Alert System classifies tiers correctly
 *   4. Inference Client returns graceful degraded result when API is offline
 *
 * Run:
 *   node src/test_integration.js
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const config      = require('./config');
const localizer   = require('./localization');
const alertSystem = require('./alertSystem');
const { predict } = require('./inferenceClient');

let passed = 0;
let failed = 0;

function assert(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅  ${label}`);
    passed++;
  } else {
    console.error(`  ❌  ${label}${detail ? ': ' + detail : ''}`);
    failed++;
  }
}

// ── Test 1: Configuration ─────────────────────────────────────────────────────

console.log('\n══ Test 1: Configuration ══');
assert('config.port is a number',         typeof config.port === 'number');
assert('config.csi.windowSize === 50',    config.csi.windowSize === 50);
assert('config.csi.nAntennas === 3',      config.csi.nAntennas  === 3);
assert('config.csi.nSubcarriers === 30',  config.csi.nSubcarriers === 30);
assert('config.localization.k === 3',     config.localization.k === 3);
assert('6 class names defined',           config.classNames.length === 6);

// ── Test 2: WKNN Localizer ────────────────────────────────────────────────────

console.log('\n══ Test 2: WKNN Localizer ══');

// Build a mock CSI window [50, 3, 30]
const WINDOW_SIZE   = config.csi.windowSize;
const N_ANTENNAS    = config.csi.nAntennas;
const N_SUBCARRIERS = config.csi.nSubcarriers;

function makeMockWindow(seed = 1.0) {
  const window = [];
  for (let t = 0; t < WINDOW_SIZE; t++) {
    const frame = [];
    for (let a = 0; a < N_ANTENNAS; a++) {
      const row = [];
      for (let s = 0; s < N_SUBCARRIERS; s++) {
        row.push(seed * Math.sin(t * 0.1 + a * 0.5 + s * 0.2));
      }
      frame.push(row);
    }
    window.push(frame);
  }
  return window;
}

const loc1 = localizer.locate(makeMockWindow(1.0));
assert('locate() returns an object',      typeof loc1 === 'object');
assert('x is within room width',          loc1.x >= 0 && loc1.x <= config.localization.roomWidth,
       `x=${loc1.x}`);
assert('y is within room height',         loc1.y >= 0 && loc1.y <= config.localization.roomHeight,
       `y=${loc1.y}`);
assert('nearestLabel is a string',        typeof loc1.nearestLabel === 'string');
assert('distances array has K entries',   loc1.distances.length === config.localization.k);

const loc2 = localizer.locate(makeMockWindow(5.0));
assert('Different seeds → different coords or same (valid either way)',
       typeof loc2.x === 'number' && typeof loc2.y === 'number');

const radioMap = localizer.getRadioMap();
assert('Radio map has 20 reference points',  radioMap.length === 20);
assert('First RP has x and y',               typeof radioMap[0].x === 'number');

console.log(`  ℹ️   Location result: (${loc1.x}, ${loc1.y}) → nearest: ${loc1.nearestLabel}`);

// ── Test 3: Alert System ──────────────────────────────────────────────────────

console.log('\n══ Test 3: Alert System ══');

const normalResult = {
  postureClass: 'sitting', confidenceScore: 0.95,
  reconstructionError: 0.001, anomalyFlag: false, alertLevel: 'NORMAL',
};
const softResult = {
  postureClass: 'bending', confidenceScore: 0.40,
  reconstructionError: 0.05, anomalyFlag: true, alertLevel: 'WARNING',
};
const hardResult_fall = {
  postureClass: 'falling', confidenceScore: 0.88,
  reconstructionError: 0.2, anomalyFlag: true, alertLevel: 'CRITICAL',
};
const hardResult_critical = {
  postureClass: 'walking', confidenceScore: 0.75,
  reconstructionError: 0.9, anomalyFlag: true, alertLevel: 'CRITICAL',
};

const loc = { x: 5.0, y: 4.0 };

const ev1 = alertSystem.evaluate(normalResult, loc);
assert('Normal result → tier NONE',    ev1.tier === 'NONE');

const ev2 = alertSystem.evaluate(softResult, loc);
assert('Low-confidence bending → tier SOFT', ev2.tier === 'SOFT');

const ev3 = alertSystem.evaluate(hardResult_fall, loc);
assert('Falling posture → tier HARD',  ev3.tier === 'HARD');

const ev4 = alertSystem.evaluate(hardResult_critical, loc);
assert('CRITICAL alert_level → tier HARD', ev4.tier === 'HARD');

const log = alertSystem.getLog();
assert('Alert log has 3 entries (SOFT + HARD + HARD)', log.length === 3);

const stats = alertSystem.stats();
assert('Alert counts: SOFT=1', stats.counts.SOFT === 1);
assert('Alert counts: HARD=2', stats.counts.HARD === 2);

// ── Test 4: Inference Client (offline graceful degradation) ───────────────────

console.log('\n══ Test 4: Inference Client (offline/degraded mode) ══');

(async () => {
  const result = await predict(makeMockWindow());
  // When the inference API is offline, we expect a degraded response
  assert('predict() returns an object',           typeof result === 'object');
  assert('degraded flag is set (or ok=true)',      result.degraded === true || result.ok === true);
  assert('postureClass is a string',               typeof result.postureClass === 'string');
  assert('confidenceScore is a number',            typeof result.confidenceScore === 'number');

  // ── Summary ──────────────────────────────────────────────────────────────

  console.log('\n══════════════════════════════════════════');
  console.log(`  Results:  ${passed} passed  /  ${failed} failed`);
  console.log('══════════════════════════════════════════\n');

  if (failed > 0) {
    process.exit(1);
  }
})();
