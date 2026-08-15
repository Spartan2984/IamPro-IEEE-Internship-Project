/**
 * Phase 3 — WebSocket Hub
 * =========================
 * Mounts a WebSocket server on the same HTTP server as Express.
 * Broadcasts structured real-time telemetry events to all connected
 * dashboard clients on every inference cycle.
 *
 * Message Types (server → client):
 *   'telemetry'   — Full inference result + location + alert tier
 *   'alert'       — SOFT or HARD alert event
 *   'status'      — Backend system status / stats
 *   'welcome'     — Sent once to a new client on connection
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const { WebSocketServer, OPEN } = require('ws');
const config = require('./config');

// ── Logger ───────────────────────────────────────────────────────────────────

const log = {
  info:  (...a) => console.log(`[WS]   [INFO]  ${new Date().toISOString()}`, ...a),
  warn:  (...a) => console.warn(`[WS]   [WARN]  ${new Date().toISOString()}`, ...a),
  error: (...a) => console.error(`[WS]   [ERROR] ${new Date().toISOString()}`, ...a),
};

// ── WebSocket Hub ─────────────────────────────────────────────────────────────

class WebSocketHub {
  constructor() {
    this._wss         = null;
    this._clientCount = 0;
    this._msgsSent    = 0;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * Attach the WebSocket server to an existing Node.js http.Server.
   * @param {http.Server} httpServer
   */
  attach(httpServer) {
    this._wss = new WebSocketServer({ server: httpServer });

    this._wss.on('connection', (ws, req) => {
      this._clientCount++;
      const clientId = `client-${Date.now().toString(36)}`;
      log.info(`Client connected: ${clientId} (${req.socket.remoteAddress}) — total: ${this._clientCount}`);

      // Send a welcome payload immediately
      this._send(ws, {
        type:    'welcome',
        message: 'Connected to WiFi-CSI Elderly Monitoring Backend',
        version: '3.0.0',
        config: {
          windowSize:   config.csi.windowSize,
          nAntennas:    config.csi.nAntennas,
          nSubcarriers: config.csi.nSubcarriers,
          roomWidth:    config.localization.roomWidth,
          roomHeight:   config.localization.roomHeight,
        },
      });

      ws.on('message', (raw) => this._handleClientMessage(ws, clientId, raw));

      ws.on('close', () => {
        this._clientCount--;
        log.info(`Client disconnected: ${clientId} — remaining: ${this._clientCount}`);
      });

      ws.on('error', (err) => {
        log.error(`Socket error for ${clientId}:`, err.message);
      });
    });

    this._wss.on('error', (err) => {
      log.error('WebSocket server error:', err.message);
    });

    log.info('WebSocket hub attached to HTTP server.');
  }

  // ── Broadcast methods ─────────────────────────────────────────────────────

  /**
   * Broadcast the main telemetry payload to all connected clients.
   *
   * @param {object} opts
   * @param {object} opts.inferenceResult  - from inferenceClient.predict()
   * @param {object} opts.location         - { x, y } from WKNN localizer
   * @param {object} opts.alertEvent       - from alertSystem.evaluate()
   * @param {object} opts.udpStats         - from udpReceiver.stats()
   * @param {object} opts.recentAlerts     - last N alerts from alertSystem.getLog()
   */
  broadcastTelemetry({ inferenceResult, location, alertEvent, udpStats, recentAlerts }) {
    const payload = {
      type:      'telemetry',
      timestamp: Date.now(),

      // AI inference results
      posture_class:        inferenceResult.postureClass,
      confidence_score:     inferenceResult.confidenceScore,
      reconstruction_error: inferenceResult.reconstructionError,
      anomaly_flag:         inferenceResult.anomalyFlag,
      alert_level:          inferenceResult.alertLevel,
      inference_time_ms:    inferenceResult.inferenceTimeMs,
      degraded:             inferenceResult.degraded ?? false,

      // Localization
      location,

      // Alert classification (Phase 3 tier)
      alert_tier:           alertEvent.tier,
      alert_escalated:      alertEvent.escalated,
      alert_reasons:        alertEvent.reasons,

      // System health / telemetry stats
      udp_stats:            udpStats,

      // Recent alert log for dashboard feed
      recent_alerts:        recentAlerts,
    };

    this._broadcast(payload);

    // If a SOFT or HARD alert occurred, also send a dedicated alert message
    if (alertEvent.tier !== 'NONE') {
      this._broadcast({
        type:  'alert',
        event: alertEvent,
      });
    }
  }

  /**
   * Broadcast a plain status message to all clients.
   * @param {object} status
   */
  broadcastStatus(status) {
    this._broadcast({ type: 'status', ...status });
  }

  /** Current number of connected clients. */
  get clientCount() {
    return this._clientCount;
  }

  /** Total messages broadcast. */
  get messagesSent() {
    return this._msgsSent;
  }

  // ── Private ───────────────────────────────────────────────────────────────

  _broadcast(payload) {
    if (!this._wss) return;

    const data = JSON.stringify(payload);
    let sent   = 0;

    this._wss.clients.forEach((ws) => {
      if (ws.readyState === OPEN) {
        ws.send(data, (err) => {
          if (err) log.warn('Send error:', err.message);
        });
        sent++;
      }
    });

    this._msgsSent += sent;
  }

  _send(ws, payload) {
    if (ws.readyState === OPEN) {
      ws.send(JSON.stringify(payload), (err) => {
        if (err) log.warn('Direct send error:', err.message);
      });
    }
  }

  _handleClientMessage(ws, clientId, raw) {
    try {
      const msg = JSON.parse(raw.toString());
      // Currently supports ping/pong for liveness probing
      if (msg.type === 'ping') {
        this._send(ws, { type: 'pong', timestamp: Date.now() });
      }
    } catch {
      // Ignore malformed messages from client
    }
  }
}

// ── Singleton export ──────────────────────────────────────────────────────────

const hub = new WebSocketHub();
module.exports = hub;
