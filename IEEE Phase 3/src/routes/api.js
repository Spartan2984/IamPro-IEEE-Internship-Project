/**
 * Phase 3 — Express REST API Routes
 * ===================================
 * Provides operational REST endpoints alongside the WebSocket real-time channel.
 *
 * Routes:
 *   GET  /api/health   — Backend health + Phase 2 inference API liveness probe
 *   GET  /api/alerts   — Return recent alert log as JSON
 *   GET  /api/status   — Current system state (frame counters, WS clients, etc.)
 *   GET  /api/radiomap — Return the WKNN radio map reference points
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const express         = require('express');
const { healthCheck, stats: inferenceStats } = require('../inferenceClient');
const alertSystem     = require('../alertSystem');
const localizer       = require('../localization');
const wsHub           = require('../websocketHub');
const config          = require('../config');

const router = express.Router();

// ── Shared state reference (injected by index.js) ─────────────────────────────
// The main orchestrator updates this object so routes can read current state.
let _systemState = {
  streaming:       false,
  totalFrames:     0,
  totalWindows:    0,
  totalPredictions: 0,
  lastPrediction:  null,
  startedAt:       null,
};

function setSystemState(state) {
  _systemState = state;
}

// ── GET /api/health ───────────────────────────────────────────────────────────

router.get('/health', async (req, res) => {
  const [inferenceHealth] = await Promise.all([healthCheck()]);

  const status = {
    backend: {
      status:    'healthy',
      version:   '3.0.0',
      env:       config.env,
      uptime_s:  process.uptime().toFixed(1),
      timestamp: new Date().toISOString(),
    },
    inference_api: {
      url:       config.inference.baseUrl,
      reachable: inferenceHealth.ok,
      data:      inferenceHealth.data,
    },
    websocket: {
      clients_connected: wsHub.clientCount,
      messages_sent:     wsHub.messagesSent,
    },
    streaming: {
      active:          _systemState.streaming,
      udp_host:        config.udp.host,
      udp_port:        config.udp.port,
      total_frames:    _systemState.totalFrames,
      total_windows:   _systemState.totalWindows,
    },
  };

  const httpStatus = inferenceHealth.ok ? 200 : 207;
  res.status(httpStatus).json(status);
});

// ── GET /api/alerts ───────────────────────────────────────────────────────────

router.get('/alerts', (req, res) => {
  const limit  = parseInt(req.query.limit, 10) || 20;
  const tier   = req.query.tier;               // optional filter: 'SOFT' | 'HARD'

  let alerts = alertSystem.getLog(limit * 2);  // over-fetch then filter

  if (tier && ['SOFT', 'HARD'].includes(tier.toUpperCase())) {
    alerts = alerts.filter(a => a.tier === tier.toUpperCase());
  }

  alerts = alerts.slice(0, limit);

  res.json({
    count:  alerts.length,
    stats:  alertSystem.stats(),
    alerts,
  });
});

// ── GET /api/status ───────────────────────────────────────────────────────────

router.get('/status', (req, res) => {
  res.json({
    system:         _systemState,
    inference:      inferenceStats(),
    alert_stats:    alertSystem.stats(),
    ws_clients:     wsHub.clientCount,
    config: {
      csi_window_size:   config.csi.windowSize,
      n_antennas:        config.csi.nAntennas,
      n_subcarriers:     config.csi.nSubcarriers,
      room_dimensions:   `${config.localization.roomWidth}m × ${config.localization.roomHeight}m`,
      wknn_k:            config.localization.k,
      class_names:       config.classNames,
    },
  });
});

// ── GET /api/radiomap ─────────────────────────────────────────────────────────

router.get('/radiomap', (req, res) => {
  res.json({
    room: {
      width:  config.localization.roomWidth,
      height: config.localization.roomHeight,
    },
    reference_points: localizer.getRadioMap(),
  });
});

module.exports = { router, setSystemState };
