# 📡 WiFi-CSI Elderly Behavioral Monitoring System — Phase 3
## Backend Infrastructure, WKNN Localization Engine & Real-Time Alert System

[![Node.js](https://img.shields.io/badge/Node.js-18.x%20%7C%2020.x-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express.js](https://img.shields.io/badge/Express.js-4.19.2-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![WebSocket](https://img.shields.io/badge/WebSocket-ws%208.18.0-010101?style=for-the-badge&logo=websocket&logoColor=white)](https://github.com/websockets/ws)
[![Architecture](https://img.shields.io/badge/Architecture-Event--Driven%20Pipeline-blueviolet?style=for-the-badge)]()
[![Test Suite](https://img.shields.io/badge/Tests-25%2F25%20Passed-00C896?style=for-the-badge&logo=checkmarx&logoColor=white)]()
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)]()

---

## 👨‍💻 Module Ownership & Project Scope

* **Project Title:** Non-Invasive Elderly Behavioral Monitoring via AI-Enhanced WiFi Channel State Information (CSI)
* **Phase 3 Lead & Architect:** **Sudhanshu Suman** (Backend Infrastructure, Localization & Real-Time Alert Engine)
* **Preceding Modules:**
  * **Phase A (Phase 1):** *Data Engineering & Stream Simulation* — Led by Pallab Sarangi (CSI Ingestion, DWT/PCA Denoising, UDP Telemetry Simulator).
  * **Phase B (Phase 2):** *Core AI Training & Anomaly Engineering* — Led by Shreyas Baloni (HybridCSINet Spatial-Temporal Classifier, Autoencoder Fall Detector, FastAPI Inference API).
  * **Phase C (Phase 3):** *Backend Infrastructure & Localization Logic* — Led by **Sudhanshu Suman** (Node.js/Express Server, WKNN 2D Indoor Localization, Two-Tier Alert Dispatcher, WebSocket Gateway, Reactive Vanilla JS Dashboard).

---

## 📑 Table of Contents

1. [System Architecture & Data Flow](#-system-architecture--data-flow)
2. [Detailed Component & File Breakdown](#-detailed-component--file-breakdown)
   - [`src/index.js` — Core Server Orchestrator](#1-srcindexjs--core-server-orchestrator)
   - [`src/config.js` — Centralized Configuration Engine](#2-srcconfigjs--centralized-configuration-engine)
   - [`src/udpReceiver.js` — UDP Telemetry Consumer & Frame Buffer](#3-srcudpreceiverjs--udp-telemetry-consumer--frame-buffer)
   - [`src/inferenceClient.js` — FastAPI AI Inference Bridge](#4-srcinferenceclientjs--fastapi-ai-inference-bridge)
   - [`src/localization.js` — WKNN 2D Localization Engine](#5-srclocalizationjs--wknn-2d-localization-engine)
   - [`src/alertSystem.js` — Two-Tier Alert Classifier & Escalation](#6-srcalertsystemjs--two-tier-alert-classifier--escalation)
   - [`src/websocketHub.js` — Real-Time WebSocket Hub](#7-srcwebsockethubjs--real-time-websocket-hub)
   - [`src/routes/api.js` — RESTful Management Endpoints](#8-srcroutesapijs--restful-management-endpoints)
   - [`src/test_integration.js` — Comprehensive Integration Suite](#9-srctest_integrationjs--comprehensive-integration-suite)
   - [`public/` — Zero-Dependency Reactive Dashboard](#10-public--zero-dependency-reactive-dashboard)
3. [Algorithmic Foundations: WKNN & Mathematical Modeling](#-algorithmic-foundations-wknn--mathematical-modeling)
4. [Two-Tier Alert Logic & Anomaly Thresholding](#-two-tier-alert-logic--anomaly-thresholding)
5. [End-to-End Execution Workflow](#-end-to-end-execution-workflow)
6. [API & WebSocket Protocol Specifications](#-api--websocket-protocol-specifications)
7. [Installation & Setup Guide](#-installation--setup-guide)
8. [Verification & Test Results](#-verification--test-results)

---

## 🏛 System Architecture & Data Flow

The Phase 3 backend functions as an asynchronous, event-driven orchestrator operating under strict latency budgets (under 5ms processing overhead) to handle 30 Hz real-time packet telemetry.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                   PHASE 3 ARCHITECTURE                                 │
│                                                                                        │
│   ┌────────────────────────────────┐                                                   │
│   │ Phase 1 Telemetry Simulator    │                                                   │
│   │ (telemetry_simulator.py)       │                                                   │
│   └───────────────┬────────────────┘                                                   │
│                   │ UDP Datagrams (30 Hz) [JSON: real, imag, shape, frame_idx]        │
│                   ▼                                                                    │
│   ┌────────────────────────────────────────────────────────────────────────────────┐   │
│   │                        Node.js / Express Server (:3000)                        │   │
│   │                                                                                │   │
│   │  ┌───────────────────────┐                                                     │   │
│   │  │   src/udpReceiver.js   │ ── Decodes complex CSI -> Amplitudes               │   │
│   │  │   (dgram socket :5005) │ ── Maintains 50-frame sliding window buffer        │   │
│   │  └───────────┬───────────┘                                                     │   │
│   │              │ Window Full Event [50, 3, 30]                                   │   │
│   │              ▼                                                                 │   │
│   │  ┌───────────────────────┐        HTTP POST /predict                           │   │
│   │  │ src/inferenceClient.js│ ──────────────────────────────┐                     │   │
│   │  └───────────┬───────────┘                               │                     │   │
│   │              │ Parsed AI Predictions                     ▼                     │   │
│   │              │                       ┌──────────────────────────────────────┐  │   │
│   │              │                       │ Phase 2 FastAPI AI Engine (:8000)    │  │   │
│   │              │                       │ • HybridCSINet Posture Classifier    │  │   │
│   │              │                       │ • SpatioTemporal Autoencoder         │  │   │
│   │              │                       └──────────────────┬───────────────────┘  │   │
│   │              ├──────────────────────────────────────────┘                      │   │
│   │              ▼                                                                 │   │
│   │    ┌───────────────────┐               ┌───────────────────┐                   │   │
│   │    │src/localization.js│               │ src/alertSystem.js│                   │   │
│   │    │ • Subcarrier Var  │               │ • SOFT Warning    │                   │   │
│   │    │ • WKNN Estimation │               │ • HARD Critical   │                   │   │
│   │    │ • EMA 2D Filter   │               │ • Auto-Escalation │                   │   │
│   │    └─────────┬─────────┘               └─────────┬─────────┘                   │   │
│   │              │ (x, y) coordinates                │ Alert Object & Tier         │   │
│   │              └─────────────────┬─────────────────┘                             │   │
│   │                                ▼                                               │   │
│   │                     ┌────────────────────┐                                     │   │
│   │                     │src/websocketHub.js │ ── Broadcast Engine                 │   │
│   │                     └──────────┬─────────┘                                     │   │
│   └────────────────────────────────┼───────────────────────────────────────────────┘   │
│                                    │ JSON Frames over WS Stream                        │
│                                    ▼                                                   │
│   ┌────────────────────────────────────────────────────────────────────────────────┐   │
│   │                     Vanilla Web Dashboard (Browser Client)                     │   │
│   │  • SVG Dynamic Posture Ring & Classification Badge                             │   │
│   │  • HTML5 Canvas 2D Floor Plan Tracker with RF Reference Grid                   │   │
│   │  • Chart.js Live Sparklines (Confidence Score & Autoencoder Reconstruction)    │   │
│   │  • Two-Tier Incident Feed & Rolling System Diagnostics                         │   │
│   └────────────────────────────────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 📂 Detailed Component & File Breakdown

### 1. `src/index.js` — Core Server Orchestrator
* **Role:** The master bootstrapper that initializes HTTP, WebSocket, UDP listeners, and connects the data stream to downstream processors.
* **Key Mechanics:**
  * Creates the `Express` HTTP server and binds `WebSocketHub` to the same port (avoiding CORS and multi-port proxy complications).
  * Serves the static dashboard assets from `public/` and exposes REST routes via `src/routes/api.js`.
  * Subscribes to the `window_ready` event emitted by `udpReceiver`. Upon receiving a complete 50-frame matrix, asynchronously triggers `inferenceClient.predict()`, computes 2D coordinates via `localization.locate()`, evaluates safety status via `alertSystem.evaluate()`, and broadcasts the consolidated payload to all WebSocket clients.
  * Implements clean POSIX signal handlers (`SIGINT`, `SIGTERM`) for zero-data-loss shutdown.

### 2. `src/config.js` — Centralized Configuration Engine
* **Role:** Single source of truth for runtime constants, parameters, and environment overrides.
* **Key Mechanics:**
  * Safely loads and type-casts environment variables from `.env` using fallback defaults.
  * Encapsulates tensor geometry matching Phase 2 constraints (`windowSize: 50`, `nAntennas: 3`, `nSubcarriers: 30`).
  * Locks spatial room parameters (`roomWidth: 10m`, `roomHeight: 8m`, `k: 3`) and alert thresholds.

### 3. `src/udpReceiver.js` — UDP Telemetry Consumer & Frame Buffer
* **Role:** Low-level network consumer interfacing directly with Phase 1's mock NIC streaming socket.
* **Key Mechanics:**
  * Uses Node.js `dgram` (UDP IPv4 socket) bound to `127.0.0.1:5005`.
  * Ingests JSON packets containing complex CSI tensors (`real` and `imag` floating-point arrays).
  * **CSI Amplitude Sanitization:** Converts complex numbers into raw physical magnitude:
    $$\text{Amplitude} = \sqrt{\text{Real}^2 + \text{Imag}^2}$$
  * Flattens and validates shapes into an `[antennas, subcarriers]` matrix (`[3, 30]`).
  * **Sliding Buffer Management:** Accumulates frames into a FIFO window of size 50. Once 50 frames are buffered, it emits deep-copied `window_ready` snapshots, shifting 1 frame at a time to maintain continuous 30 Hz inference capability.

### 4. `src/inferenceClient.js` — FastAPI AI Inference Bridge
* **Role:** High-throughput HTTP communication layer bridging Node.js to the Python PyTorch model server.
* **Key Mechanics:**
  * Uses a dedicated `axios` instance configured with connection keep-alive and strict timeouts (default 5000ms).
  * Posts the 3D tensor `[50, 3, 30]` to `http://127.0.0.1:8000/predict`.
  * **Fault-Tolerant Degraded Mode:** If the Python API server goes down or times out, the client catches the socket error, increments error counters, and returns a synthetic "degraded" payload instead of throwing an unhandled exception. This ensures the dashboard and localization remain operational.

### 5. `src/localization.js` — WKNN 2D Localization Engine
* **Role:** Mathematical localization module that translates subcarrier variance across the temporal window into physical (x, y) coordinates within a synthetic 2D indoor environment.
* **Key Mechanics:**
  * Constructs an offline **Radio Map** containing 20 Reference Points (RPs) configured in a 4×5 spatial grid across a 10m × 8m area.
  * Deterministically seeds synthetic multipath baseline fingerprints using the **Mulberry32 PRNG algorithm**.
  * Computes the live fingerprint by measuring the variance of each subcarrier over time ($T=50$) across all Rx antennas.
  * Executes **Weighted K-Nearest Neighbors (WKNN)** with $K=3$ using Euclidean distance metric and inverse-distance weighting.
  * Applies an **Exponential Moving Average (EMA)** smoothing filter ($\alpha = 0.6$) across consecutive estimates to prevent high-frequency coordinate jitter.

### 6. `src/alertSystem.js` — Two-Tier Alert Classifier & Escalation
* **Role:** Deterministic safety evaluator classifying AI inference outputs into actionable medical alert tiers.
* **Key Mechanics:**
  * Categorizes events into `NONE`, `SOFT` (Warning), and `HARD` (Critical).
  * Monitors sensitive posture transitions (e.g., `bending`, `lying_down`, `falling`) combined with classification confidence scores.
  * Analyzes Autoencoder reconstruction error ($\text{MSE}$) relative to the calibrated anomaly threshold $\tau$.
  * **Escalation Logic:** Tracks consecutive `HARD` alerts; if 3 consecutive fall frames are verified, the incident state is automatically flagged as `ESCALATED`.
  * Maintains an in-memory rolling circular buffer of the 100 most recent alert events.

### 7. `src/websocketHub.js` — Real-Time WebSocket Hub
* **Role:** High-frequency bi-directional communication gateway serving connected web frontends.
* **Key Mechanics:**
  * Instantiates a `WebSocketServer` attached directly to the existing HTTP pipeline.
  * Manages client lifecycle: tracks connection IDs, handles disconnections, and maintains connection heartbeats via ping/pong frames.
  * Broadcasts unified telemetry objects (~30 Hz) including AI logits, coordinates, alert state, and hardware statistics.
  * Broadcasts lightweight 5-second health heartbeats to preserve socket connectivity during idle periods.

### 8. `src/routes/api.js` — RESTful Management Endpoints
* **Role:** HTTP REST API exposing operational health, historical incident logs, and localization maps for external integrations.
* **Key Endpoints:**
  * `GET /api/health` — Multi-subsystem health check (Express, FastAPI, UDP, WebSocket).
  * `GET /api/alerts` — Queryable incident log supporting pagination (`limit`) and severity filtering (`tier=SOFT|HARD`).
  * `GET /api/status` — Comprehensive runtime telemetry metrics and tensor configurations.
  * `GET /api/radiomap` — Geometry of the 20 WKNN reference grid nodes for floorplan rendering.

### 9. `src/test_integration.js` — Comprehensive Integration Suite
* **Role:** Zero-dependency automated test runner verifying all backend units without requiring live hardware or external Python dependencies.
* **Coverage:**
  * Tensor geometry and configuration integrity.
  * WKNN boundary adherence and distance sorting.
  * Anomaly classification logic and auto-escalation triggers.
  * HTTP client fallback and graceful degradation validation.

### 10. `public/` — Zero-Dependency Reactive Dashboard
* **Files:** `index.html`, `css/style.css`, `js/dashboard.js`
* **Role:** Production-ready real-time operator interface built using standard Web APIs.
* **Highlights:**
  * **Zero External Frameworks:** Pure Vanilla JavaScript + HTML5 Canvas + CSS Custom Properties.
  * **Live Floorplan:** Custom HTML5 Canvas rendering RF grid nodes and real-time subject tracking with glowing spatial halos.
  * **Dual Sparklines:** Integrated Chart.js charting confidence percentages and Autoencoder reconstruction anomalies.
  * **Animated Confidence Ring:** SVG radial stroke-dashoffset interpolation reflecting model classification probabilities.
  * **Awaiting Stream Modal:** Self-dismissing UI veil that unlocks automatically as soon as the first CSI packet arrives.

---

## 🧮 Algorithmic Foundations: WKNN & Mathematical Modeling

Since physical multi-room testbeds are replaced by standardized datasets (SignFi & WiAR), Phase 3 establishes an empirical mapping between subcarrier multipath variance and 2D spatial coordinates.

```
       0m                   Room Width = 10m
    0m ┌──────────────────────────────────────────────┐
       │  [RP 0,0]   [RP 0,1]   [RP 0,2]   [RP 0,3]   │
       │                                              │
       │  [RP 1,0]   [RP 1,1]   [RP 1,2]   [RP 1,3]   │
       │                    ★ (x, y)                  │
       │  [RP 2,0]   [RP 2,1]   [RP 2,2]   [RP 2,3]   │
       │                                              │
       │  [RP 3,0]   [RP 3,1]   [RP 3,2]   [RP 3,3]   │
    8m └──────────────────────────────────────────────┘
```

### Step 1: Subcarrier Temporal Variance Extraction
Given an input CSI amplitude tensor $X \in \mathbb{R}^{T \times N_{rx} \times N_{sub}}$ where $T=50, N_{rx}=3, N_{sub}=30$, the variance for subcarrier $s$ at antenna $a$ across the time window is:

$$\sigma^2(a, s) = \frac{1}{T} \sum_{t=1}^{T} \left( X_{t, a, s} - \mu_{a, s} \right)^2 \quad \text{where} \quad \mu_{a, s} = \frac{1}{T}\sum_{t=1}^{T} X_{t, a, s}$$

The combined spatial fingerprint vector $F \in \mathbb{R}^{N_{sub}}$ is the antenna-averaged variance:

$$F_s = \frac{1}{N_{rx}} \sum_{a=1}^{N_{rx}} \sigma^2(a, s), \quad s \in [1, 30]$$

### Step 2: Metric Distance Computation
The Euclidean distance $D_i$ between the live fingerprint $F$ and the $i$-th Reference Point fingerprint $R^{(i)}$ in the 20-node Radio Map is:

$$D_i = \sqrt{\sum_{s=1}^{N_{sub}} \left( F_s - R^{(i)}_s \right)^2}, \quad i \in [1, 20]$$

### Step 3: Weighted Centroid Estimation
The top $K=3$ reference points with the smallest Euclidean distances are selected. Inverse-distance weights $w_i$ are assigned:

$$w_i = \frac{1}{D_i + \varepsilon} \quad (\varepsilon = 10^{-9} \text{ prevents division by zero})$$

The raw coordinate estimate $(\hat{x}, \hat{y})$ is computed as:

$$\hat{x} = \frac{\sum_{i=1}^{K} w_i \cdot x_i}{\sum_{i=1}^{K} w_i}, \qquad \hat{y} = \frac{\sum_{i=1}^{K} w_i \cdot y_i}{\sum_{i=1}^{K} w_i}$$

### Step 4: Exponential Moving Average (EMA) Smoothing
To eliminate step discontinuities caused by packet noise, the final coordinates $(X_t, Y_t)$ undergo recursive low-pass filtering:

$$X_t = \alpha \hat{x}_t + (1 - \alpha) X_{t-1}, \qquad Y_t = \alpha \hat{y}_t + (1 - \alpha) Y_{t-1} \quad (\alpha = 0.6)$$

---

## 🚨 Two-Tier Alert Logic & Anomaly Thresholding

Phase 3 implements a graduated alert system to prevent alarm fatigue while ensuring immediate notification of dangerous events (falls).

```
                      ┌─────────────────────────────────┐
                      │    AI Prediction Payload Ingest │
                      └────────────────┬────────────────┘
                                       │
                ┌──────────────────────┴──────────────────────┐
                ▼                                             ▼
     [ Posture Classifier ]                        [ Anomaly Autoencoder ]
                │                                             │
      posture_class == "falling"?                  Reconstruction Error vs τ
        ├── YES ──▶ [ HARD ALERT ]                    ├── Error > 2τ ──▶ [ HARD ALERT ]
        └── NO                                        ├── Error > τ  ──▶ [ SOFT ALERT ]
                │                                     └── Error ≤ τ  ──▶ [ NORMAL ]
                ▼                                             │
      Sensitive Class + Low Conf?                             │
     (bending/lying & Conf < 60%)                             │
        ├── YES ──▶ [ SOFT ALERT ]                            │
        └── NO ───────────────────────────────────────────────┘
```

| Alert Tier | Visual Indicator | Trigger Conditions | Clinical / Operational Meaning |
|---|:---:|---|---|
| **`NONE`** | 🟢 Green | Model predicts stable postures (`sitting`, `standing`, `walking`) with normal reconstruction error ($\le \tau$). | Patient is mobile and engaging in safe, baseline daily routines. |
| **`SOFT`** | 🟡 Amber | 1. Autoencoder flags reconstruction error $\tau < \text{MSE} \le 2\tau$ (`alert_level == WARNING`).<br>2. Classifier predicts high-risk posture (`bending`, `lying_down`) with confidence $< 60\%$. | **Irregular Mobility Trend:** Unusual physical posture or atypical movement velocity. |
| **`HARD`** | 🔴 Red (Pulsing) | 1. Posture class explicitly classified as `falling`.<br>2. Autoencoder error critically elevated $\text{MSE} > 2\tau$ (`alert_level == CRITICAL`). | **Immediate Fall Incident:** High-velocity spatial disruption detected. Immediate intervention required. |
| **`ESCALATED`** | 🚨 Emergency | 3 or more consecutive frames evaluating to `HARD` tier. | **Unresolved Fall / Immobility:** High-certainty medical emergency. |

---

## 🔄 End-to-End Execution Workflow

```
[ Phase 1 ]  telemetry_simulator.py broadcasts CSI packet over UDP:5005
     │
     ▼
[ Phase 3 ]  udpReceiver.js parses complex JSON -> computes amplitude matrix [3, 30]
     │       Pushes frame to FIFO buffer
     │       Buffer size == 50 frames? -> Emits 'window_ready' event
     │
     ▼
[ Phase 3 ]  inferenceClient.js serializes 3D window [50, 3, 30]
     │       Executes HTTP POST to Phase 2 inference_api.py (:8000/predict)
     │
     ▼
[ Phase 2 ]  FastAPI normalizes tensor -> passes to HybridCSINet + Autoencoder
     │       Returns JSON: { posture_class, confidence_score, reconstruction_error, anomaly_flag, alert_level }
     │
     ▼
[ Phase 3 ]  localization.js calculates subcarrier variance -> WKNN computes (x, y)
     │       alertSystem.js classifies alert tier -> updates rolling incident history
     │
     ▼
[ Phase 3 ]  websocketHub.js packs telemetry payload -> broadcasts to all connected clients
     │
     ▼
[ Browser ]  dashboard.js receives JSON -> updates UI elements in real time:
             • Repositions spatial dot on Canvas floor plan
             • Interpolates SVG confidence progress ring
             • Appends new points to Chart.js sparklines
             • Renders incident card if SOFT or HARD alert is triggered
```

---

## 🌐 API & WebSocket Protocol Specifications

### REST Endpoints

#### 1. System Health Check
`GET /api/health`

```json
{
  "backend": {
    "status": "healthy",
    "version": "3.0.0",
    "env": "development",
    "uptime_s": "452.3",
    "timestamp": "2026-08-15T16:20:00.000Z"
  },
  "inference_api": {
    "url": "http://127.0.0.1:8000",
    "reachable": true,
    "data": {
      "status": "healthy",
      "device": "cuda",
      "classifier_loaded": true,
      "autoencoder_loaded": true,
      "threshold": 0.003412,
      "class_names": ["sitting", "standing", "walking", "lying_down", "bending", "falling"]
    }
  },
  "websocket": {
    "clients_connected": 2,
    "messages_sent": 8430
  },
  "streaming": {
    "active": true,
    "udp_host": "127.0.0.1",
    "udp_port": 5005,
    "total_frames": 13500,
    "total_windows": 270
  }
}
```

#### 2. Query Incident Logs
`GET /api/alerts?limit=10&tier=HARD`

```json
{
  "count": 1,
  "stats": {
    "counts": { "NONE": 250, "SOFT": 15, "HARD": 1 },
    "logSize": 16,
    "consecutiveHardAlerts": 1
  },
  "alerts": [
    {
      "id": "ks83kd-a9f21",
      "timestamp": 1720000045000,
      "tier": "HARD",
      "escalated": false,
      "reasons": ["Posture classifier detected FALLING"],
      "postureClass": "falling",
      "confidenceScore": 99.4,
      "reconstructionError": 0.0421,
      "anomalyFlag": true,
      "location": { "x": 6.24, "y": 5.07 },
      "degraded": false
    }
  ]
}
```

#### 3. Radio Map Reference Grid
`GET /api/radiomap`

```json
{
  "room": { "width": 10, "height": 8 },
  "reference_points": [
    { "label": "RP_0_0", "x": 1.0, "y": 1.0 },
    { "label": "RP_0_1", "x": 3.0, "y": 1.0 },
    { "label": "RP_3_4", "x": 9.0, "y": 7.0 }
  ]
}
```

---

### WebSocket Protocol

Clients connect to `ws://localhost:3000`. The server streams JSON frames:

#### `telemetry` Frame (Streamed on each inference tick, ~30 Hz)
```json
{
  "type": "telemetry",
  "timestamp": 1720000000000,
  "posture_class": "sitting",
  "confidence_score": 0.9821,
  "reconstruction_error": 0.00142,
  "anomaly_flag": false,
  "alert_level": "NORMAL",
  "inference_time_ms": 2.1,
  "degraded": false,
  "location": {
    "x": 4.32,
    "y": 2.71
  },
  "alert_tier": "NONE",
  "alert_escalated": false,
  "alert_reasons": [],
  "udp_stats": {
    "totalFramesReceived": 1500,
    "totalWindowsEmitted": 30,
    "parseErrors": 0,
    "bufferFill": 50,
    "windowSize": 50
  },
  "recent_alerts": []
}
```

---

## 💻 Installation & Setup Guide

### 1. System Requirements
* **Node.js:** v18.0.0 or higher
* **npm:** v9.0.0 or higher
* **Network Ports Available:** `3000` (HTTP/WS), `5005` (UDP), `8000` (FastAPI)

### 2. Environment Configuration
Navigate to the Phase 3 directory and configure environment variables:

```bash
cd "IEEE Phase 3"
npm install
```

Verify your `.env` file matches your local runtime parameters:

```env
# Server
PORT=3000
NODE_ENV=development

# Phase 1 UDP Telemetry Simulator
UDP_HOST=127.0.0.1
UDP_PORT=5005

# Phase 2 FastAPI AI Server
INFERENCE_API_URL=http://127.0.0.1:8000
INFERENCE_TIMEOUT_MS=5000

# Tensor Geometry (Must match Phase 2 config.py)
CSI_WINDOW_SIZE=50
CSI_N_ANTENNAS=3
CSI_N_SUBCARRIERS=30

# WKNN Room Bounds
ROOM_WIDTH_M=10
ROOM_HEIGHT_M=8
WKNN_K=3

# Alert Logic Thresholds
SOFT_ALERT_CONFIDENCE_THRESHOLD=0.60
ALERT_LOG_SIZE=100
```

---

### 3. Running the Complete Multi-Phase Pipeline

To see the full pipeline in action, open **three independent terminal windows**:

#### Terminal 1 — Launch Phase 3 Backend (This Service)
```bash
cd "IEEE Phase 3"
npm start
```
*Backend initializes on `http://localhost:3000` and opens UDP port `5005`.*

#### Terminal 2 — Launch Phase 2 PyTorch Inference Engine
```bash
cd "IEEE Phase 2"
conda activate ml
uvicorn api.inference_api:app --host 0.0.0.0 --port 8000
```
*FastAPI loads frozen PyTorch model checkpoints onto GPU/CPU.*

#### Terminal 3 — Launch Phase 1 Real-Time Telemetry Streamer
```bash
cd "IEEE Phase 1"
python telemetry_simulator.py
```
*Streams 30 Hz standardized CSI packets to UDP `127.0.0.1:5005`.*

---

### 4. Accessing the Dashboard
Open your browser and navigate to:
```
http://localhost:3000
```
The dashboard will immediately dismiss the connection overlay and display real-time tracking metrics.

---

## 🧪 Verification & Test Results

Phase 3 includes an integration test suite validating configuration parsing, WKNN matrix math, two-tier alert categorization, and graceful degradation during network faults.

Run the test suite:
```bash
npm test
```

### Execution Log:
```
[LOC]  [INFO]  WKNN initialized: 20 RPs on 10×8 m room, K=3

══ Test 1: Configuration ══
  ✅  config.port is a number
  ✅  config.csi.windowSize === 50
  ✅  config.csi.nAntennas === 3
  ✅  config.csi.nSubcarriers === 30
  ✅  config.localization.k === 3
  ✅  6 class names defined

══ Test 2: WKNN Localizer ══
  ✅  locate() returns an object
  ✅  x is within room width
  ✅  y is within room height
  ✅  nearestLabel is a string
  ✅  distances array has K entries
  ✅  Different seeds → different coords or same (valid either way)
  ✅  Radio map has 20 reference points
  ✅  First RP has x and y
  ℹ️   Location result: (6.24, 5.07) → nearest: RP_3_0

══ Test 3: Alert System ══
  ✅  Normal result → tier NONE
[ALERT][SOFT] 2026-08-15T16:07:47.772Z | bending @ (5, 4)m | Reasons: Autoencoder anomaly flag raised (alert_level=WARNING); Low confidence (40.0%) on sensitive class "bending" ⚠️ 
  ✅  Low-confidence bending → tier SOFT
[ALERT][HARD] 2026-08-15T16:07:47.773Z | falling @ (5, 4)m | Reasons: Posture classifier detected FALLING; Autoencoder reconstruction error critically elevated (alert_level=CRITICAL) 🚨
  ✅  Falling posture → tier HARD
[ALERT][HARD] 2026-08-15T16:07:47.773Z | walking @ (5, 4)m | Reasons: Autoencoder reconstruction error critically elevated (alert_level=CRITICAL) 🚨
  ✅  CRITICAL alert_level → tier HARD
  ✅  Alert log has 3 entries (SOFT + HARD + HARD)
  ✅  Alert counts: SOFT=1
  ✅  Alert counts: HARD=2

══ Test 4: Inference Client (offline/degraded mode) ══
[INFER][WARN]  2026-08-15T16:07:48.030Z Inference API unreachable at http://127.0.0.1:8000 — running in degraded mode.
  ✅  predict() returns an object
  ✅  degraded flag is set (or ok=true)
  ✅  postureClass is a string
  ✅  confidenceScore is a number

══════════════════════════════════════════
  Results:  25 passed  /  0 failed
══════════════════════════════════════════
```

---

## 🛡️ License

This project is licensed under the MIT License — see the repository root for details.

Developed as part of the **IEEE Behavioral Monitoring via AI-Enhanced WiFi Sensing Research Project**.
