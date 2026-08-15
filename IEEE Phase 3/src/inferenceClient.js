/**
 * Phase 3 — Inference API Client
 * ================================
 * HTTP client that forwards assembled CSI windows to the Phase 2
 * FastAPI inference server and returns typed prediction results.
 *
 * POST /predict  →  { posture_class, confidence_score, reconstruction_error,
 *                     anomaly_flag, alert_level }
 * GET  /health   →  liveness probe
 *
 * Graceful degradation: if the inference server is unreachable, returns
 * a clearly marked degraded response so the rest of the pipeline
 * continues to function (localization, dashboard, alert history).
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const axios  = require('axios');
const config = require('./config');

// ── Logger ───────────────────────────────────────────────────────────────────

const log = {
  info:  (...a) => console.log(`[INFER][INFO]  ${new Date().toISOString()}`, ...a),
  warn:  (...a) => console.warn(`[INFER][WARN]  ${new Date().toISOString()}`, ...a),
  error: (...a) => console.error(`[INFER][ERROR] ${new Date().toISOString()}`, ...a),
};

// ── Axios instance ────────────────────────────────────────────────────────────

const httpClient = axios.create({
  baseURL: config.inference.baseUrl,
  timeout: config.inference.timeoutMs,
  headers: { 'Content-Type': 'application/json' },
});

// ── Counters ──────────────────────────────────────────────────────────────────

let _successCount = 0;
let _errorCount   = 0;
let _lastLatencyMs = 0;

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Send a CSI window to the Phase 2 inference API and return the prediction.
 *
 * @param {number[][][]} csiWindow - Shape [windowSize, nAntennas, nSubcarriers]
 * @returns {Promise<InferenceResult>}
 */
async function predict(csiWindow) {
  const t0 = Date.now();

  try {
    const response = await httpClient.post(
      config.inference.endpoints.predict,
      { csi_frame: csiWindow }
    );

    _lastLatencyMs = Date.now() - t0;
    _successCount++;

    const { predictions, timestamp, inference_time_ms } = response.data;

    return {
      ok: true,
      postureClass:        predictions.posture_class,
      confidenceScore:     predictions.confidence_score,
      reconstructionError: predictions.reconstruction_error,
      anomalyFlag:         predictions.anomaly_flag,
      alertLevel:          predictions.alert_level,   // 'NORMAL' | 'WARNING' | 'CRITICAL'
      inferenceTimeMs:     inference_time_ms,
      networkLatencyMs:    _lastLatencyMs - inference_time_ms,
      apiTimestamp:        timestamp,
    };
  } catch (err) {
    _errorCount++;
    _lastLatencyMs = Date.now() - t0;

    if (err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET') {
      log.warn(`Inference API unreachable at ${config.inference.baseUrl} — running in degraded mode.`);
    } else if (err.response) {
      log.error(`Inference API HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`);
    } else {
      log.error('Inference request failed:', err.message);
    }

    // Return a degraded (mock) result so downstream components don't crash
    return _degradedResult();
  }
}

/**
 * Poll the Phase 2 /health endpoint.
 * @returns {Promise<{ok: boolean, data: object|null}>}
 */
async function healthCheck() {
  try {
    const resp = await httpClient.get(config.inference.endpoints.health, { timeout: 2000 });
    return { ok: true, data: resp.data };
  } catch {
    return { ok: false, data: null };
  }
}

/**
 * Return current client statistics.
 */
function stats() {
  return {
    successCount:   _successCount,
    errorCount:     _errorCount,
    lastLatencyMs:  _lastLatencyMs,
  };
}

// ── Private ───────────────────────────────────────────────────────────────────

/**
 * Degraded result returned when the inference API is offline.
 * Clearly flagged with ok=false so alert logic can handle it.
 */
function _degradedResult() {
  return {
    ok:                  false,
    postureClass:        'unknown',
    confidenceScore:     0.0,
    reconstructionError: 0.0,
    anomalyFlag:         false,
    alertLevel:          'NORMAL',
    inferenceTimeMs:     0,
    networkLatencyMs:    0,
    apiTimestamp:        Date.now() / 1000,
    degraded:            true,
  };
}

module.exports = { predict, healthCheck, stats };
