/**
 * Phase 3 — Main Application Entry Point
 * =========================================
 * Orchestrates all Phase 3 subsystems:
 *
 *   1. Express HTTP server (serves dashboard + REST API)
 *   2. WebSocket hub (real-time telemetry to dashboard clients)
 *   3. UDP Receiver (consumes Phase 1 telemetry simulator stream)
 *   4. Inference Client (forwards CSI windows to Phase 2 FastAPI)
 *   5. WKNN Localizer (computes 2D position from subcarrier variance)
 *   6. Alert System (classifies SOFT / HARD alerts)
 *
 * Data Flow:
 *   Phase 1 UDP → window buffer → Phase 2 /predict
 *       → WKNN locate → alert classify → WebSocket broadcast → Dashboard
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

// ── Bootstrap ─────────────────────────────────────────────────────────────────

const path    = require('path');
const http    = require('http');
const express = require('express');

const config          = require('./config');
const UDPReceiver     = require('./udpReceiver');
const inferenceClient = require('./inferenceClient');
const localizer       = require('./localization');
const alertSystem     = require('./alertSystem');
const wsHub           = require('./websocketHub');
const { router: apiRouter, setSystemState } = require('./routes/api');

// ── Logger ───────────────────────────────────────────────────────────────────

const log = {
  info:  (...a) => console.log(`[MAIN] [INFO]  ${new Date().toISOString()}`, ...a),
  warn:  (...a) => console.warn(`[MAIN] [WARN]  ${new Date().toISOString()}`, ...a),
  error: (...a) => console.error(`[MAIN] [ERROR] ${new Date().toISOString()}`, ...a),
  sep:   ()     => console.log('─'.repeat(70)),
};

// ── System State ──────────────────────────────────────────────────────────────

const systemState = {
  streaming:        false,
  totalFrames:      0,
  totalWindows:     0,
  totalPredictions: 0,
  lastPrediction:   null,
  startedAt:        null,
};

// Keep the routes module in sync
function syncState() {
  setSystemState({ ...systemState });
}

// ── Express App ───────────────────────────────────────────────────────────────

const app = express();

// Parse JSON request bodies
app.use(express.json({ limit: '10mb' }));

// Serve the frontend dashboard from /public
app.use(express.static(path.join(__dirname, '..', 'public')));

// REST API routes under /api
app.use('/api', apiRouter);

// Fallback: serve index.html for any unmatched GET (SPA-style)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ── HTTP + WebSocket Server ───────────────────────────────────────────────────

const httpServer = http.createServer(app);
wsHub.attach(httpServer);

// ── UDP Receiver & Inference Pipeline ────────────────────────────────────────

const udpReceiver = new UDPReceiver();

/**
 * Core pipeline: called each time the UDP receiver assembles a full
 * 50-frame window. Runs inference → localization → alert → broadcast.
 */
udpReceiver.on('window_ready', async ({ csiWindow, metadata }) => {
  systemState.totalWindows++;
  syncState();

  // ── Step 1: Forward to Phase 2 inference API ──────────────────────────
  const inferenceResult = await inferenceClient.predict(csiWindow);

  systemState.totalPredictions++;
  systemState.lastPrediction = {
    postureClass:    inferenceResult.postureClass,
    confidenceScore: inferenceResult.confidenceScore,
    alertLevel:      inferenceResult.alertLevel,
    timestamp:       Date.now(),
    degraded:        inferenceResult.degraded ?? false,
  };
  syncState();

  // ── Step 2: WKNN Localization ─────────────────────────────────────────
  const location = localizer.locate(csiWindow);

  // ── Step 3: Alert Classification ──────────────────────────────────────
  const alertEvent = alertSystem.evaluate(inferenceResult, location);

  // ── Step 4: Broadcast over WebSocket ──────────────────────────────────
  wsHub.broadcastTelemetry({
    inferenceResult,
    location,
    alertEvent,
    udpStats:     udpReceiver.stats(),
    recentAlerts: alertSystem.getLog(10),
  });
});

// Track individual frames for stats
udpReceiver.on('frame', () => {
  if (!systemState.streaming) {
    systemState.streaming = true;
    systemState.startedAt = new Date().toISOString();
    log.info('First CSI frame received — stream is live.');
    syncState();

    // Notify all connected clients that the stream started
    wsHub.broadcastStatus({
      event:   'stream_started',
      message: 'Telemetry stream is now live',
      startedAt: systemState.startedAt,
    });
  }
  systemState.totalFrames++;
});

udpReceiver.on('error', (err) => {
  log.error('UDP receiver error:', err.message);
});

// ── Periodic Status Broadcast ─────────────────────────────────────────────────

setInterval(() => {
  if (wsHub.clientCount > 0) {
    wsHub.broadcastStatus({
      event:     'heartbeat',
      timestamp: Date.now(),
      system:    { ...systemState },
      inference: inferenceClient.stats(),
      alerts:    alertSystem.stats(),
    });
  }
}, 5000);  // every 5 seconds

// ── Startup ───────────────────────────────────────────────────────────────────

async function start() {
  log.sep();
  log.info('WiFi-CSI Elderly Monitoring — Phase 3 Backend');
  log.info('Owner: Sudhanshu Suman');
  log.sep();

  // Start HTTP + WebSocket server
  httpServer.listen(config.port, () => {
    log.info(`HTTP server listening on http://localhost:${config.port}`);
    log.info(`Dashboard: http://localhost:${config.port}/`);
    log.info(`API docs:  http://localhost:${config.port}/api/health`);
  });

  // Probe the Phase 2 inference API
  log.info(`Probing Phase 2 inference API at ${config.inference.baseUrl} ...`);
  const health = await inferenceClient.healthCheck();
  if (health.ok) {
    log.info('Phase 2 inference API is ONLINE ✓');
    if (health.data?.class_names) {
      log.info(`  Classes: ${health.data.class_names.join(', ')}`);
    }
  } else {
    log.warn('Phase 2 inference API is OFFLINE — running in degraded mode.');
    log.warn(`  Expected at: ${config.inference.baseUrl}`);
    log.warn('  Start with: uvicorn api.inference_api:app --host 0.0.0.0 --port 8000');
  }

  // Start UDP listener for Phase 1 telemetry
  udpReceiver.start();
  log.info(`UDP receiver bound to ${config.udp.host}:${config.udp.port}`);
  log.info(`  Waiting for Phase 1 telemetry_simulator.py to broadcast frames...`);

  log.sep();
}

// ── Graceful Shutdown ─────────────────────────────────────────────────────────

function shutdown(signal) {
  log.warn(`Received ${signal} — shutting down gracefully...`);
  udpReceiver.stop();
  httpServer.close(() => {
    log.info('HTTP server closed. Goodbye.');
    process.exit(0);
  });
  // Force exit after 5 seconds
  setTimeout(() => process.exit(1), 5000);
}

process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// ── Boot ──────────────────────────────────────────────────────────────────────

start().catch((err) => {
  log.error('Fatal startup error:', err);
  process.exit(1);
});
