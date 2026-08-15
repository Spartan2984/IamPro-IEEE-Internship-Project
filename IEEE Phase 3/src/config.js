/**
 * Phase 3 — Centralized Configuration
 * =====================================
 * Loads and validates all environment variables from .env.
 * Single source of truth — mirrors the philosophy of Phase 2's config.py.
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

require('dotenv').config();

// ── Helper ────────────────────────────────────────────────────────────────────

/**
 * Read an environment variable, returning a default if not set.
 * @param {string} key      - ENV variable name
 * @param {*}      fallback - Default value if key is absent
 * @param {'string'|'number'|'boolean'} type - Desired JS type
 */
function env(key, fallback, type = 'string') {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  switch (type) {
    case 'number':  return Number(raw);
    case 'boolean': return raw.toLowerCase() === 'true';
    default:        return raw;
  }
}

// ── Configuration Object ──────────────────────────────────────────────────────

const config = Object.freeze({
  // ── Server ──────────────────────────────────────────────────────────────
  env:  env('NODE_ENV', 'development'),
  port: env('PORT', 3000, 'number'),

  // ── Phase 1 Telemetry Simulator (UDP) ───────────────────────────────────
  udp: {
    host: env('UDP_HOST', '127.0.0.1'),
    port: env('UDP_PORT', 5005, 'number'),
  },

  // ── Phase 2 FastAPI Inference API ────────────────────────────────────────
  inference: {
    baseUrl:   env('INFERENCE_API_URL', 'http://127.0.0.1:8000'),
    timeoutMs: env('INFERENCE_TIMEOUT_MS', 5000, 'number'),
    endpoints: {
      predict: '/predict',
      health:  '/health',
    },
  },

  // ── CSI Window Configuration ─────────────────────────────────────────────
  // Must match Phase 2's config.py: window_size=50, n_antennas=3, n_subcarriers=30
  csi: {
    windowSize:   env('CSI_WINDOW_SIZE', 50, 'number'),
    nAntennas:    env('CSI_N_ANTENNAS', 3, 'number'),
    nSubcarriers: env('CSI_N_SUBCARRIERS', 30, 'number'),
  },

  // ── WKNN Localization Engine ─────────────────────────────────────────────
  localization: {
    roomWidth:  env('ROOM_WIDTH_M', 10, 'number'),   // metres
    roomHeight: env('ROOM_HEIGHT_M', 8, 'number'),   // metres
    k:          env('WKNN_K', 3, 'number'),
  },

  // ── Alert System ─────────────────────────────────────────────────────────
  alerts: {
    softConfidenceThreshold: env('SOFT_ALERT_CONFIDENCE_THRESHOLD', 0.60, 'number'),
    logSize:                 env('ALERT_LOG_SIZE', 100, 'number'),
  },

  // ── Class names (must match Phase 2 config.py) ───────────────────────────
  classNames: ['sitting', 'standing', 'walking', 'lying_down', 'bending', 'falling'],

  // ── Logging ──────────────────────────────────────────────────────────────
  logLevel: env('LOG_LEVEL', 'info'),
});

module.exports = config;
