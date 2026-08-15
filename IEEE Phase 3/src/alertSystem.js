/**
 * Phase 3 — Two-Tier Alert Classification System
 * =================================================
 * Ingests raw inference results from Phase 2's API and classifies them
 * into two alert tiers:
 *
 *   NONE    — Normal activity, no alert triggered.
 *
 *   SOFT    — WARNING-level alert. Triggered by:
 *             • Phase 2 alert_level == 'WARNING'
 *             • Confidence < threshold on a sensitive posture class
 *             Represents: irregular mobility trends, low-certainty detection.
 *
 *   HARD    — CRITICAL-level alert. Triggered by:
 *             • Phase 2 alert_level == 'CRITICAL'
 *             • posture_class == 'falling'
 *             Represents: immediate fall detection — requires urgent response.
 *
 * Maintains a rolling in-memory alert log (last N entries) available
 * for the REST API and WebSocket broadcasts.
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const config = require('./config');

// ── Constants ─────────────────────────────────────────────────────────────────

const ALERT_NONE = 'NONE';
const ALERT_SOFT = 'SOFT';
const ALERT_HARD = 'HARD';

// Posture classes considered high-risk for soft confidence alerting
const SENSITIVE_CLASSES = new Set(['bending', 'falling', 'lying_down']);

// ── Alert System ──────────────────────────────────────────────────────────────

class AlertSystem {
  constructor() {
    this._log     = [];               // rolling alert log
    this._maxSize = config.alerts.logSize;
    this._softThreshold = config.alerts.softConfidenceThreshold;

    // Running counters
    this._counts = { [ALERT_NONE]: 0, [ALERT_SOFT]: 0, [ALERT_HARD]: 0 };

    // Consecutive hard-alert counter for escalation logic
    this._consecutiveHardAlerts = 0;
    this._ESCALATION_LIMIT      = 3;  // 3 consecutive hard alerts → escalate
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Evaluate an inference result and classify the alert tier.
   *
   * @param {object} inferenceResult - Output from inferenceClient.predict()
   * @param {object} location        - { x, y } from WKNN localizer
   * @returns {AlertEvent}
   */
  evaluate(inferenceResult, location) {
    const {
      postureClass,
      confidenceScore,
      reconstructionError,
      anomalyFlag,
      alertLevel,
      degraded = false,
    } = inferenceResult;

    let tier    = ALERT_NONE;
    let reasons = [];

    // ── HARD Alert detection ───────────────────────────────────────────────
    if (!degraded) {
      if (postureClass === 'falling') {
        tier = ALERT_HARD;
        reasons.push('Posture classifier detected FALLING');
      }

      if (alertLevel === 'CRITICAL') {
        tier = ALERT_HARD;
        reasons.push(`Autoencoder reconstruction error critically elevated (alert_level=CRITICAL)`);
      }

      // ── SOFT Alert detection ─────────────────────────────────────────────
      if (tier === ALERT_NONE) {
        if (alertLevel === 'WARNING') {
          tier = ALERT_SOFT;
          reasons.push('Autoencoder anomaly flag raised (alert_level=WARNING)');
        }

        if (SENSITIVE_CLASSES.has(postureClass) && confidenceScore < this._softThreshold) {
          tier = ALERT_SOFT;
          reasons.push(
            `Low confidence (${(confidenceScore * 100).toFixed(1)}%) on sensitive class "${postureClass}"`
          );
        }
      }
    }

    // ── Escalation logic ───────────────────────────────────────────────────
    if (tier === ALERT_HARD) {
      this._consecutiveHardAlerts++;
    } else {
      this._consecutiveHardAlerts = 0;
    }

    const escalated = this._consecutiveHardAlerts >= this._ESCALATION_LIMIT;

    // ── Build event ────────────────────────────────────────────────────────
    const event = {
      id:                    _uuid(),
      timestamp:             Date.now(),
      tier,
      escalated,
      reasons,
      postureClass,
      confidenceScore:       parseFloat((confidenceScore * 100).toFixed(1)),
      reconstructionError,
      anomalyFlag,
      location,
      degraded,
    };

    // Only log SOFT and HARD events
    if (tier !== ALERT_NONE) {
      this._appendLog(event);
      _logAlert(event);
    }

    this._counts[tier]++;

    return event;
  }

  /**
   * Return the rolling alert log (newest first).
   * @param {number} [limit] - Max entries to return (default: all)
   */
  getLog(limit) {
    const sorted = [...this._log].reverse();
    return limit ? sorted.slice(0, limit) : sorted;
  }

  /** Return alert counters. */
  stats() {
    return {
      counts: { ...this._counts },
      logSize: this._log.length,
      consecutiveHardAlerts: this._consecutiveHardAlerts,
    };
  }

  /** Clear the alert log. */
  clearLog() {
    this._log = [];
  }

  // ── Private ───────────────────────────────────────────────────────────────

  _appendLog(event) {
    this._log.push(event);
    if (this._log.length > this._maxSize) {
      this._log.shift();
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _uuid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function _logAlert(event) {
  const icon  = event.tier === ALERT_HARD ? '🚨' : '⚠️ ';
  const esc   = event.escalated ? ' [ESCALATED]' : '';
  const loc   = `(${event.location?.x ?? '?'}, ${event.location?.y ?? '?'})m`;
  console.warn(
    `[ALERT][${event.tier}]${esc} ${new Date(event.timestamp).toISOString()} ` +
    `| ${event.postureClass} @ ${loc} ` +
    `| Reasons: ${event.reasons.join('; ')} ${icon}`
  );
}

// ── Singleton export ──────────────────────────────────────────────────────────

const alertSystem = new AlertSystem();
module.exports    = alertSystem;
