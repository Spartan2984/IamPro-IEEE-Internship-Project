/**
 * Phase 3 — WKNN Localization Engine
 * =====================================
 * Implements Weighted K-Nearest Neighbors (WKNN) indoor localization.
 *
 * Since no physical rooms are used, we build a synthetic radio map:
 *   - 20 reference points laid out on a 4 × 5 grid
 *   - Each reference point stores a 30-element subcarrier variance fingerprint
 *   - Fingerprints are initialized deterministically using a seeded PRNG,
 *     then perturbed to represent natural RF multipath diversity
 *
 * At each inference tick:
 *   1. Compute the subcarrier variance vector from the live CSI window
 *      → [n_subcarriers] = [30]  (variance across time frames)
 *   2. Compute Euclidean distance between live fingerprint and each reference point
 *   3. Select K=3 nearest neighbors
 *   4. Compute weighted centroid: position = Σ (wᵢ × posᵢ) / Σ wᵢ
 *      where wᵢ = 1 / (dᵢ + ε) (inverse-distance weighting)
 *
 * Returns: { x, y } in metres within a [0, roomWidth] × [0, roomHeight] space.
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const config = require('./config');

// ── Constants ─────────────────────────────────────────────────────────────────

const GRID_COLS   = 5;
const GRID_ROWS   = 4;
const N_REF_PTS   = GRID_COLS * GRID_ROWS;  // 20 reference points
const EPSILON     = 1e-9;                   // prevent division by zero
const SEED        = 42;                     // deterministic fingerprint seed

// ── Seeded PRNG (Mulberry32) ──────────────────────────────────────────────────

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Radio Map Builder ─────────────────────────────────────────────────────────

/**
 * Build a synthetic radio map of N_REF_PTS reference points.
 * Each reference point has:
 *   position:    { x, y } in the configured room dimensions
 *   fingerprint: Float64Array[nSubcarriers] of variance values
 */
function buildRadioMap(nSubcarriers, roomWidth, roomHeight) {
  const rand = mulberry32(SEED);
  const map  = [];

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      // Evenly space reference points within the room (interior margin of 1 m)
      const x = 1 + (col / (GRID_COLS - 1)) * (roomWidth  - 2);
      const y = 1 + (row / (GRID_ROWS - 1)) * (roomHeight - 2);

      // Generate a unique fingerprint: low-frequency base + high-freq noise
      // Position further from the AP (centre) has lower average variance.
      const distFromCentre = Math.hypot(x - roomWidth / 2, y - roomHeight / 2);
      const baseVariance   = Math.max(0.1, 1.0 - distFromCentre * 0.05);

      const fingerprint = new Float64Array(nSubcarriers);
      for (let s = 0; s < nSubcarriers; s++) {
        // Subcarrier-specific fading pattern + positional noise
        const subFading = 0.8 + 0.4 * Math.sin((s / nSubcarriers) * Math.PI * 2);
        fingerprint[s]  = baseVariance * subFading * (0.7 + 0.6 * rand());
      }

      map.push({ x, y, fingerprint, label: `RP_${row}_${col}` });
    }
  }

  return map;
}

// ── Localization Engine ───────────────────────────────────────────────────────

class WKNNLocalizer {
  /**
   * @param {object} [opts]
   * @param {number} [opts.k]           - Number of nearest neighbours (default from config)
   * @param {number} [opts.roomWidth]   - Room width in metres
   * @param {number} [opts.roomHeight]  - Room height in metres
   * @param {number} [opts.nSubcarriers]
   */
  constructor(opts = {}) {
    this._k            = opts.k            ?? config.localization.k;
    this._roomWidth    = opts.roomWidth    ?? config.localization.roomWidth;
    this._roomHeight   = opts.roomHeight   ?? config.localization.roomHeight;
    this._nSubcarriers = opts.nSubcarriers ?? config.csi.nSubcarriers;

    this._radioMap = buildRadioMap(this._nSubcarriers, this._roomWidth, this._roomHeight);
    this._history  = [];          // rolling location history for smoothing
    this._maxHistory = 5;

    console.log(
      `[LOC]  [INFO]  WKNN initialized: ${N_REF_PTS} RPs on ` +
      `${this._roomWidth}×${this._roomHeight} m room, K=${this._k}`
    );
  }

  // ── Public ──────────────────────────────────────────────────────────────

  /**
   * Estimate the subject's 2D location from a CSI window.
   *
   * @param {number[][][]} csiWindow - [windowSize, nAntennas, nSubcarriers]
   * @returns {{ x: number, y: number, nearestLabel: string, distances: number[] }}
   */
  locate(csiWindow) {
    const liveFingerprint = this._computeFingerprint(csiWindow);
    const scored          = this._scoreAllRPs(liveFingerprint);
    const kNearest        = scored.slice(0, this._k);
    const position        = this._weightedCentroid(kNearest);

    // Exponential smoothing for stability
    const smoothed = this._smooth(position);

    return {
      x:            parseFloat(smoothed.x.toFixed(2)),
      y:            parseFloat(smoothed.y.toFixed(2)),
      nearestLabel: kNearest[0]?.rp.label ?? 'unknown',
      distances:    kNearest.map(n => parseFloat(n.distance.toFixed(4))),
    };
  }

  /**
   * Return the radio map for frontend rendering.
   */
  getRadioMap() {
    return this._radioMap.map(rp => ({
      label: rp.label,
      x:     parseFloat(rp.x.toFixed(2)),
      y:     parseFloat(rp.y.toFixed(2)),
    }));
  }

  // ── Private ─────────────────────────────────────────────────────────────

  /**
   * Compute the subcarrier variance fingerprint from a CSI window.
   * Variance is computed across the time dimension (windowSize frames)
   * and averaged across the antenna dimension.
   *
   * @param {number[][][]} csiWindow - [T, nAntennas, nSubcarriers]
   * @returns {Float64Array} - [nSubcarriers]
   */
  _computeFingerprint(csiWindow) {
    const T           = csiWindow.length;
    const nAntennas   = csiWindow[0].length;
    const nSub        = this._nSubcarriers;
    const fingerprint = new Float64Array(nSub);

    for (let s = 0; s < nSub; s++) {
      let sumVar = 0;
      for (let a = 0; a < nAntennas; a++) {
        // Collect all values at subcarrier s, antenna a across time
        const values = csiWindow.map(frame => frame[a]?.[s] ?? 0);
        sumVar += _variance(values);
      }
      fingerprint[s] = sumVar / nAntennas;
    }

    return fingerprint;
  }

  /**
   * Compute Euclidean distance between live fingerprint and every RP.
   * Returns sorted (ascending distance) array.
   */
  _scoreAllRPs(liveFingerprint) {
    return this._radioMap
      .map(rp => ({
        rp,
        distance: _euclidean(liveFingerprint, rp.fingerprint),
      }))
      .sort((a, b) => a.distance - b.distance);
  }

  /**
   * Compute inverse-distance weighted centroid of K nearest RPs.
   */
  _weightedCentroid(kNearest) {
    let wx = 0, wy = 0, wSum = 0;
    for (const { rp, distance } of kNearest) {
      const w  = 1 / (distance + EPSILON);
      wx   += w * rp.x;
      wy   += w * rp.y;
      wSum += w;
    }
    return { x: wx / wSum, y: wy / wSum };
  }

  /**
   * Exponential moving average smoothing across the last N positions.
   */
  _smooth(pos) {
    this._history.push(pos);
    if (this._history.length > this._maxHistory) this._history.shift();

    const alpha = 0.6;  // smoothing factor
    let sx = this._history[0].x;
    let sy = this._history[0].y;
    for (let i = 1; i < this._history.length; i++) {
      sx = alpha * this._history[i].x + (1 - alpha) * sx;
      sy = alpha * this._history[i].y + (1 - alpha) * sy;
    }
    return { x: sx, y: sy };
  }
}

// ── Math helpers ──────────────────────────────────────────────────────────────

function _variance(arr) {
  if (arr.length === 0) return 0;
  const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
  return arr.reduce((s, v) => s + (v - mean) ** 2, 0) / arr.length;
}

function _euclidean(a, b) {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

// ── Singleton export ──────────────────────────────────────────────────────────

const localizer = new WKNNLocalizer();
module.exports  = localizer;
