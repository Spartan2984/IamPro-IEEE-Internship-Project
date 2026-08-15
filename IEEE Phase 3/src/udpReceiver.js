/**
 * Phase 3 — UDP Receiver (Telemetry Simulator Consumer)
 * =======================================================
 * Binds a UDP socket on the configured host/port and listens for
 * raw CSI frames broadcasted by Phase 1's telemetry_simulator.py.
 *
 * Frame format (from telemetry_simulator.py):
 *   {
 *     frame_index: number,
 *     shape: [n_tx, n_rx, n_subcarriers],
 *     real: [...],          // nested float arrays
 *     imag: [...],          // nested float arrays
 *     timestamp: number
 *   }
 *
 * This module accumulates frames in a sliding window of size `windowSize`
 * (50 frames) and emits a 'window_ready' event when the buffer is full,
 * delivering a [50, n_antennas, n_subcarriers] amplitude matrix ready
 * for the Phase 2 inference API.
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

const dgram      = require('dgram');
const { EventEmitter } = require('events');
const config     = require('./config');

// ── Logger ───────────────────────────────────────────────────────────────────

const log = {
  info:  (...a) => console.log(`[UDP]  [INFO]  ${new Date().toISOString()}`, ...a),
  warn:  (...a) => console.warn(`[UDP]  [WARN]  ${new Date().toISOString()}`, ...a),
  error: (...a) => console.error(`[UDP]  [ERROR] ${new Date().toISOString()}`, ...a),
};

// ── UDPReceiver class ─────────────────────────────────────────────────────────

class UDPReceiver extends EventEmitter {
  constructor() {
    super();

    const { windowSize, nAntennas, nSubcarriers } = config.csi;

    this._windowSize    = windowSize;
    this._nAntennas     = nAntennas;
    this._nSubcarriers  = nSubcarriers;

    // Sliding window buffer: stores amplitude frames as flat Float32Arrays
    this._buffer        = [];
    this._totalReceived = 0;
    this._totalWindows  = 0;
    this._parseErrors   = 0;

    this._socket = null;
    this._bound  = false;
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Start listening for UDP packets.
   * Emits:
   *   'window_ready'  → { csiWindow: number[][][], metadata: object }
   *   'frame'         → individual parsed frame (for diagnostics)
   *   'error'         → socket / parse errors
   */
  start() {
    if (this._bound) return;

    this._socket = dgram.createSocket('udp4');

    this._socket.on('message', (msg) => this._handleMessage(msg));

    this._socket.on('error', (err) => {
      log.error('Socket error:', err.message);
      this.emit('error', err);
    });

    this._socket.bind(config.udp.port, config.udp.host, () => {
      this._bound = true;
      log.info(`Listening on UDP ${config.udp.host}:${config.udp.port}`);
      log.info(`Window buffer: ${this._windowSize} frames × [${this._nAntennas}×${this._nSubcarriers}]`);
    });
  }

  /** Gracefully close the UDP socket. */
  stop() {
    if (this._socket && this._bound) {
      this._socket.close(() => {
        log.info('UDP socket closed.');
        this._bound = false;
      });
    }
  }

  /** Return diagnostic counters. */
  stats() {
    return {
      totalFramesReceived: this._totalReceived,
      totalWindowsEmitted: this._totalWindows,
      parseErrors:         this._parseErrors,
      bufferFill:          this._buffer.length,
      windowSize:          this._windowSize,
    };
  }

  // ── Private Methods ───────────────────────────────────────────────────────

  /**
   * Parse a raw UDP datagram from telemetry_simulator.py.
   * Returns a 2D amplitude array [n_antennas][n_subcarriers] or null on error.
   */
  _handleMessage(msg) {
    let payload;
    try {
      payload = JSON.parse(msg.toString('utf8'));
    } catch (e) {
      this._parseErrors++;
      log.warn(`JSON parse error (error #${this._parseErrors}):`, e.message);
      return;
    }

    // Extract amplitude from real/imag (magnitude = sqrt(re² + im²))
    const amplitudeFrame = this._extractAmplitude(payload);
    if (!amplitudeFrame) return;

    this._totalReceived++;
    this.emit('frame', { frameIndex: payload.frame_index, timestamp: payload.timestamp });

    // Push into sliding window
    this._buffer.push(amplitudeFrame);

    // Slide: drop oldest frame once window is full
    if (this._buffer.length > this._windowSize) {
      this._buffer.shift();
    }

    // Emit full window
    if (this._buffer.length === this._windowSize) {
      this._totalWindows++;
      // Deep-copy buffer so callers can't mutate the internal state
      const windowSnapshot = this._buffer.map(frame => frame.map(ant => [...ant]));
      this.emit('window_ready', {
        csiWindow: windowSnapshot,    // [windowSize][nAntennas][nSubcarriers]
        metadata: {
          lastFrameIndex: payload.frame_index,
          timestamp:      payload.timestamp,
          windowIndex:    this._totalWindows,
        },
      });
    }
  }

  /**
   * Convert the simulator's real/imag payload to a 2D amplitude array.
   * The simulator emits shape [n_tx, n_rx, n_sub].
   * We flatten tx×rx into a single "antenna" dimension and return [nAntennas][nSubcarriers].
   */
  _extractAmplitude(payload) {
    try {
      const { real, imag, shape } = payload;

      // shape may be [n_tx, n_rx, n_sub] or [n_antennas, n_sub]
      let amplitudeRows = [];

      if (shape.length === 3) {
        // [n_tx, n_rx, n_sub] — flatten tx×rx into antenna dimension
        const [n_tx, n_rx, n_sub] = shape;
        for (let tx = 0; tx < n_tx; tx++) {
          for (let rx = 0; rx < n_rx; rx++) {
            const row = [];
            for (let s = 0; s < n_sub; s++) {
              const re = real[tx][rx][s];
              const im = imag[tx][rx][s];
              row.push(Math.sqrt(re * re + im * im));
            }
            amplitudeRows.push(row);
          }
        }
      } else if (shape.length === 2) {
        // [n_antennas, n_sub] — already flat
        const [n_ant, n_sub] = shape;
        for (let a = 0; a < n_ant; a++) {
          const row = [];
          for (let s = 0; s < n_sub; s++) {
            const re = real[a][s];
            const im = imag[a][s];
            row.push(Math.sqrt(re * re + im * im));
          }
          amplitudeRows.push(row);
        }
      } else {
        log.warn(`Unexpected shape: ${JSON.stringify(shape)}. Skipping frame.`);
        return null;
      }

      // Ensure we always have exactly nAntennas rows by padding or trimming
      while (amplitudeRows.length < this._nAntennas) {
        amplitudeRows.push(new Array(this._nSubcarriers).fill(0));
      }
      amplitudeRows = amplitudeRows.slice(0, this._nAntennas);

      // Ensure each row has exactly nSubcarriers columns
      amplitudeRows = amplitudeRows.map(row => {
        while (row.length < this._nSubcarriers) row.push(0);
        return row.slice(0, this._nSubcarriers);
      });

      return amplitudeRows; // [nAntennas][nSubcarriers]
    } catch (e) {
      this._parseErrors++;
      log.warn('Amplitude extraction error:', e.message);
      return null;
    }
  }
}

module.exports = UDPReceiver;
