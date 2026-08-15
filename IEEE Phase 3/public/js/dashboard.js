/**
 * Phase 3 — Dashboard WebSocket Controller
 * ==========================================
 * Vanilla JS client that connects to the Node.js WebSocket hub and
 * drives the entire real-time monitoring dashboard UI.
 *
 * Responsibilities:
 *   • WebSocket lifecycle management (connect / reconnect)
 *   • Real-time posture class + confidence ring updates
 *   • 2D room map rendering via Canvas API (WKNN location dot + radio map)
 *   • Live sparkline charts (Chart.js) for confidence and reconstruction error
 *   • Alert banner + alert history feed
 *   • System stats sidebar
 *   • Clock, uptime, connection badge
 *
 * Owner: Sudhanshu Suman
 */

'use strict';

// ── Configuration ─────────────────────────────────────────────────────────────

const WS_URL          = `ws://${location.host}`;
const RECONNECT_DELAY = 3000;       // ms between reconnection attempts
const CHART_MAX_PTS   = 60;         // max data points in sparkline charts
const CIRCUMFERENCE   = 2 * Math.PI * 46;  // confidence ring (r=46)

// ── Posture colour map ────────────────────────────────────────────────────────

const POSTURE_COLORS = {
  sitting:    { hsl: 'hsl(200,65%,52%)',  emoji: '🪑' },
  standing:   { hsl: 'hsl(142,60%,48%)',  emoji: '🧍' },
  walking:    { hsl: 'hsl(270,55%,62%)',  emoji: '🚶' },
  lying_down: { hsl: 'hsl(172,60%,45%)',  emoji: '🛌' },
  bending:    { hsl: 'hsl(38,85%,58%)',   emoji: '🧎' },
  falling:    { hsl: 'hsl(5,80%,58%)',    emoji: '🆘' },
  unknown:    { hsl: 'hsl(220,12%,50%)',  emoji: '❓' },
};

// ── Alert tier config ─────────────────────────────────────────────────────────

const ALERT_CONFIG = {
  NONE: { icon: '✅', label: 'NORMAL — All Clear',  message: 'System is operating normally. No anomalies detected.' },
  SOFT: { icon: '⚠️',  label: 'SOFT ALERT',         message: 'Irregular mobility trend detected. Monitoring closely.' },
  HARD: { icon: '🚨', label: 'HARD ALERT — FALL DETECTED', message: 'Immediate fall or critical anomaly detected!' },
};

// ── DOM References ────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const dom = {
  waitingOverlay:  $('waiting-overlay'),
  wsBadge:         $('ws-badge'),
  wsLabel:         $('ws-label'),
  clock:           $('clock'),

  // Alert banner
  alertBanner:     $('alert-banner'),
  alertIcon:       $('alert-icon'),
  alertTier:       $('alert-tier'),
  alertReasons:    $('alert-reasons'),
  alertMeta:       $('alert-meta'),

  // Posture
  confRingFg:      $('conf-ring-fg'),
  confPct:         $('conf-pct'),
  postureBadge:    $('posture-badge'),
  postureBadgeDot: $('posture-badge-dot'),
  postureBadgeText:$('posture-badge-text'),
  postureName:     $('posture-name'),
  postureSub:      $('posture-sub'),
  reconError:      $('recon-error'),
  anomalyFlag:     $('anomaly-flag'),
  apiStatus:       $('api-status'),
  inferenceMs:     $('inference-ms'),

  // Room map
  roomCanvas:      $('room-canvas'),
  locationBadge:   $('location-badge'),

  // Charts
  confChart:       $('conf-chart'),
  reconChart:      $('recon-chart'),
  frameCount:      $('frame-count'),

  // Alert list
  alertList:       $('alert-list'),
  alertCountBadge: $('alert-count-badge'),

  // Stats
  statFrames:      $('stat-frames'),
  statWindows:     $('stat-windows'),
  statPredictions: $('stat-predictions'),
  statClients:     $('stat-clients'),
  statSoft:        $('stat-soft'),
  statHard:        $('stat-hard'),
  statApiErrors:   $('stat-api-errors'),
  statLocation:    $('stat-location'),
  uptimeDisplay:   $('uptime-display'),
};

// ── State ─────────────────────────────────────────────────────────────────────

let ws               = null;
let reconnectTimer   = null;
let roomConfig       = { width: 10, height: 8 };
let radioMapPoints   = [];
let totalAlerts      = 0;
let firstDataAt      = null;
let windowCount      = 0;

// ── Clock ─────────────────────────────────────────────────────────────────────

function tickClock() {
  dom.clock.textContent = new Date().toLocaleTimeString('en-IN', { hour12: false });
}
tickClock();
setInterval(tickClock, 1000);

// Uptime
setInterval(() => {
  if (!firstDataAt) return;
  const secs = Math.floor((Date.now() - firstDataAt) / 1000);
  const h    = Math.floor(secs / 3600).toString().padStart(2, '0');
  const m    = Math.floor((secs % 3600) / 60).toString().padStart(2, '0');
  const s    = (secs % 60).toString().padStart(2, '0');
  dom.uptimeDisplay.textContent = `Stream uptime: ${h}:${m}:${s}`;
}, 1000);

// ── Chart.js Sparklines ───────────────────────────────────────────────────────

const chartDefaults = {
  type: 'line',
  options: {
    responsive:          true,
    maintainAspectRatio: false,
    animation:           { duration: 200 },
    plugins:             { legend: { display: false }, tooltip: { enabled: false } },
    scales: {
      x: { display: false },
      y: {
        display: true,
        grid:    { color: 'hsla(220,14%,22%,0.6)', drawBorder: false },
        ticks:   { color: 'hsl(220,10%,42%)', font: { family: 'JetBrains Mono', size: 9 }, maxTicksLimit: 3 },
        border:  { display: false },
      },
    },
    elements: {
      point: { radius: 0 },
      line:  { tension: 0.35, borderWidth: 2, fill: true },
    },
  },
};

function makeDataset(label, borderColor, bgColor) {
  return { label, data: [], borderColor, backgroundColor: bgColor, pointRadius: 0 };
}

Chart.defaults.color = 'hsl(220,10%,42%)';

const confChart = new Chart(dom.confChart, {
  ...chartDefaults,
  data: {
    labels:   [],
    datasets: [makeDataset(
      'Confidence',
      'hsl(172,70%,45%)',
      'hsla(172,70%,45%,0.08)'
    )],
  },
  options: {
    ...chartDefaults.options,
    scales: { ...chartDefaults.options.scales, y: { ...chartDefaults.options.scales.y, min: 0, max: 1 } },
  },
});

const reconChart = new Chart(dom.reconChart, {
  ...chartDefaults,
  data: {
    labels:   [],
    datasets: [makeDataset(
      'Recon Error',
      'hsl(38,92%,60%)',
      'hsla(38,92%,60%,0.08)'
    )],
  },
});

function pushChartPoint(chart, value) {
  const d = chart.data;
  d.labels.push('');
  d.datasets[0].data.push(value);
  if (d.labels.length > CHART_MAX_PTS) {
    d.labels.shift();
    d.datasets[0].data.shift();
  }
  chart.update('none');
}

// ── Room Canvas ───────────────────────────────────────────────────────────────

const ctx = dom.roomCanvas.getContext('2d');
let subjectPos = null;
let animReq    = null;

function resizeCanvas() {
  const wrap = dom.roomCanvas.parentElement;
  dom.roomCanvas.width  = wrap.clientWidth  - 32;  // 1rem padding each side
  dom.roomCanvas.height = wrap.clientHeight - 32;
  drawRoom();
}

function drawRoom() {
  const W = dom.roomCanvas.width;
  const H = dom.roomCanvas.height;
  if (!W || !H) return;

  ctx.clearRect(0, 0, W, H);

  // Background
  ctx.fillStyle = 'hsl(220,18%,12%)';
  ctx.fillRect(0, 0, W, H);

  // Grid lines (subtle)
  ctx.strokeStyle = 'hsla(220,14%,22%,0.6)';
  ctx.lineWidth   = 0.5;
  const cols = 10, rows = 8;
  for (let c = 0; c <= cols; c++) {
    const x = (c / cols) * W;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    const y = (r / rows) * H;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // Room border
  ctx.strokeStyle = 'hsl(220,14%,30%)';
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  // Reference points (radio map)
  radioMapPoints.forEach(rp => {
    const px = (rp.x / roomConfig.width)  * W;
    const py = (rp.y / roomConfig.height) * H;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fillStyle   = 'hsla(172,50%,40%,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'hsla(172,70%,45%,0.6)';
    ctx.lineWidth   = 1;
    ctx.stroke();
  });

  // Axes labels
  ctx.fillStyle = 'hsl(220,10%,38%)';
  ctx.font      = '9px JetBrains Mono, monospace';
  ctx.fillText(`0m`, 4, H - 4);
  ctx.fillText(`${roomConfig.width}m`, W - 22, H - 4);
  ctx.fillText(`${roomConfig.height}m`, 4, 12);

  // Subject dot with halo
  if (subjectPos) {
    const px = (subjectPos.x / roomConfig.width)  * W;
    const py = (subjectPos.y / roomConfig.height) * H;

    // Halo
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, 24);
    gradient.addColorStop(0, 'hsla(172,70%,45%,0.25)');
    gradient.addColorStop(1, 'hsla(172,70%,45%,0)');
    ctx.beginPath();
    ctx.arc(px, py, 24, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();

    // Dot
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fillStyle = 'hsl(172,70%,45%)';
    ctx.fill();
    ctx.strokeStyle = 'hsl(220,18%,96%)';
    ctx.lineWidth   = 1.5;
    ctx.stroke();

    // Coordinates label
    ctx.fillStyle = 'hsl(220,20%,84%)';
    ctx.font      = '10px JetBrains Mono, monospace';
    ctx.fillText(`(${subjectPos.x.toFixed(1)}, ${subjectPos.y.toFixed(1)})`, px + 10, py - 8);
  }
}

window.addEventListener('resize', () => { resizeCanvas(); });
setTimeout(resizeCanvas, 50);

// ── Fetch radio map from REST API ─────────────────────────────────────────────

async function loadRadioMap() {
  try {
    const res  = await fetch('/api/radiomap');
    const data = await res.json();
    radioMapPoints = data.reference_points || [];
    roomConfig     = data.room || roomConfig;
    drawRoom();
  } catch {
    // Radio map not available yet — draw an empty room
    drawRoom();
  }
}
loadRadioMap();

// ── Connection Badge ──────────────────────────────────────────────────────────

function setConnState(state, label) {
  dom.wsBadge.className = `conn-badge ${state}`;
  dom.wsLabel.textContent = label;
}

// ── Alert Banner ──────────────────────────────────────────────────────────────

function updateAlertBanner(tier, reasons, postureClass, location) {
  const cfg = ALERT_CONFIG[tier] || ALERT_CONFIG.NONE;
  dom.alertBanner.className = `alert-banner ${tier}`;
  dom.alertIcon.textContent = cfg.icon;
  dom.alertTier.textContent = cfg.label;
  dom.alertReasons.textContent =
    reasons && reasons.length > 0
      ? reasons.join(' · ')
      : cfg.message;
  dom.alertMeta.innerHTML =
    `${postureClass || '—'} &nbsp;|&nbsp; ` +
    `(${location?.x ?? '—'}, ${location?.y ?? '—'})m`;
}

// ── Posture Card ──────────────────────────────────────────────────────────────

function updatePostureCard(data) {
  const { posture_class, confidence_score, reconstruction_error,
          anomaly_flag, alert_level, inference_time_ms, degraded } = data;

  const info  = POSTURE_COLORS[posture_class] || POSTURE_COLORS.unknown;
  const pct   = Math.round((confidence_score || 0) * 100);
  const offset = CIRCUMFERENCE - (CIRCUMFERENCE * (confidence_score || 0));

  // Confidence ring
  dom.confRingFg.style.strokeDashoffset = offset;
  dom.confRingFg.style.stroke           = info.hsl;
  animateValue(dom.confPct, `${pct}%`);

  // Badge
  dom.postureBadgeDot.style.color    = info.hsl;
  dom.postureBadgeText.textContent   = posture_class || 'unknown';
  dom.postureBadge.style.background  = `${info.hsl}18`;
  dom.postureBadge.style.color       = info.hsl;
  dom.postureBadge.style.border      = `1px solid ${info.hsl}40`;

  // Name
  dom.postureName.textContent = `${info.emoji}  ${(posture_class || 'unknown').replace('_', ' ')}`;
  dom.postureName.style.color = info.hsl;

  dom.postureSub.textContent = `Confidence: ${pct}% · Alert: ${alert_level || 'NORMAL'}`;

  // Metrics
  animateValue(dom.reconError,  (reconstruction_error ?? 0).toFixed(5));
  dom.anomalyFlag.textContent  = anomaly_flag ? '🚨 YES' : '✅ NO';
  dom.anomalyFlag.style.color  = anomaly_flag ? 'hsl(5,80%,58%)' : 'hsl(172,70%,45%)';
  dom.apiStatus.textContent    = degraded ? '⚡ DEGRADED' : '✅ LIVE';
  dom.apiStatus.style.color    = degraded ? 'hsl(38,92%,60%)' : 'hsl(172,70%,45%)';
  animateValue(dom.inferenceMs, `${(inference_time_ms || 0).toFixed(1)} ms`);
}

function animateValue(el, val) {
  if (el.textContent === val) return;
  el.textContent = val;
  el.classList.remove('num-anim');
  void el.offsetWidth; // reflow
  el.classList.add('num-anim');
}

// ── Alert Feed ────────────────────────────────────────────────────────────────

function renderAlertFeed(alerts) {
  if (!alerts || alerts.length === 0) return;

  totalAlerts = alerts.length;
  dom.alertCountBadge.textContent = `${totalAlerts} alert${totalAlerts !== 1 ? 's' : ''}`;

  dom.alertList.innerHTML = '';

  alerts.forEach(alert => {
    const li  = document.createElement('li');
    li.className = `alert-item ${alert.tier}`;
    li.setAttribute('role', 'listitem');

    const icon = alert.tier === 'HARD' ? '🚨' : '⚠️';
    const time = new Date(alert.timestamp).toLocaleTimeString('en-IN', { hour12: false });
    const loc  = alert.location
      ? `(${alert.location.x}, ${alert.location.y})m`
      : '—';

    li.innerHTML = `
      <span class="alert-item__icon" aria-hidden="true">${icon}</span>
      <div class="alert-item__body">
        <div class="alert-item__header">
          <span class="alert-item__tier">${alert.tier}</span>
          <span class="alert-item__posture">${(alert.postureClass || '').replace('_', ' ')}</span>
        </div>
        <div class="alert-item__reasons">${(alert.reasons || []).join(' · ') || 'No details'}</div>
      </div>
      <div class="alert-item__meta">${time}<br>${loc}</div>
    `;
    dom.alertList.appendChild(li);
  });
}

// ── Stats Sidebar ─────────────────────────────────────────────────────────────

function updateStats(data) {
  const udp     = data.udp_stats    || {};
  const system  = data.system       || {};

  animateValue(dom.statFrames,      (udp.totalFramesReceived ?? system.totalFrames ?? 0).toLocaleString());
  animateValue(dom.statWindows,     (udp.totalWindowsEmitted ?? system.totalWindows ?? 0).toLocaleString());
  animateValue(dom.statPredictions, (system.totalPredictions ?? 0).toLocaleString());
  animateValue(dom.frameCount,      `${(udp.totalWindowsEmitted ?? windowCount)} windows`);
}

function updateStatsFromHeartbeat(data) {
  const sys = data.system || {};
  const inf = data.inference || {};
  const alt = data.alert_stats || {};

  animateValue(dom.statFrames,      (sys.totalFrames ?? 0).toLocaleString());
  animateValue(dom.statWindows,     (sys.totalWindows ?? 0).toLocaleString());
  animateValue(dom.statPredictions, (sys.totalPredictions ?? 0).toLocaleString());
  animateValue(dom.statApiErrors,   (inf.errorCount ?? 0).toString());
  animateValue(dom.statSoft,        (alt.counts?.SOFT ?? 0).toString());
  animateValue(dom.statHard,        (alt.counts?.HARD ?? 0).toString());
}

// ── WebSocket Handler ─────────────────────────────────────────────────────────

function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }

  switch (msg.type) {

    case 'welcome': {
      if (msg.config) {
        roomConfig = { width: msg.config.roomWidth, height: msg.config.roomHeight };
      }
      loadRadioMap(); // re-fetch with correct config
      break;
    }

    case 'telemetry': {
      if (!firstDataAt) {
        firstDataAt = Date.now();
        dom.waitingOverlay.classList.add('hidden');
      }
      windowCount++;

      // Posture card
      updatePostureCard(msg);

      // Location
      if (msg.location) {
        subjectPos = msg.location;
        drawRoom();
        dom.locationBadge.textContent = `(${msg.location.x}, ${msg.location.y}) m`;
        animateValue(dom.statLocation, `${msg.location.x}, ${msg.location.y}`);
      }

      // Alert banner
      updateAlertBanner(
        msg.alert_tier || 'NONE',
        msg.alert_reasons,
        msg.posture_class,
        msg.location
      );

      // Charts
      pushChartPoint(confChart, msg.confidence_score || 0);
      pushChartPoint(reconChart, msg.reconstruction_error || 0);

      // Alert feed
      if (msg.recent_alerts && msg.recent_alerts.length > 0) {
        renderAlertFeed(msg.recent_alerts);
      }

      // Stats
      updateStats(msg);
      break;
    }

    case 'alert': {
      // A dedicated alert event — refresh feed via REST API
      fetch('/api/alerts?limit=20')
        .then(r => r.json())
        .then(d => renderAlertFeed(d.alerts))
        .catch(() => {});
      break;
    }

    case 'heartbeat': {
      animateValue(dom.statClients, msg.system?.wsClients ?? '—');
      updateStatsFromHeartbeat(msg);
      break;
    }

    case 'status': {
      if (msg.event === 'stream_started') {
        dom.waitingOverlay.classList.add('hidden');
        firstDataAt = firstDataAt || Date.now();
      }
      break;
    }
  }
}

// ── WebSocket Lifecycle ───────────────────────────────────────────────────────

function connect() {
  if (ws && ws.readyState === WebSocket.OPEN) return;

  setConnState('', 'Connecting…');
  ws = new WebSocket(WS_URL);

  ws.addEventListener('open', () => {
    setConnState('connected', 'Connected');
    clearTimeout(reconnectTimer);
  });

  ws.addEventListener('message', (ev) => handleMessage(ev.data));

  ws.addEventListener('close', () => {
    setConnState('disconnected', 'Disconnected');
    reconnectTimer = setTimeout(connect, RECONNECT_DELAY);
  });

  ws.addEventListener('error', () => {
    setConnState('disconnected', 'Error');
  });
}

// Heartbeat ping every 20s to keep the connection alive
setInterval(() => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'ping' }));
  }
}, 20_000);

// ── Boot ──────────────────────────────────────────────────────────────────────

connect();
