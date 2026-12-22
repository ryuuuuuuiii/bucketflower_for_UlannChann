"use strict";

importScripts(
  "config.js",
  "math.js",
  "geometry.js",
  "lilies.js",
  "butterfly.js",
  "scene.js",
  "background.js"
);

const CFG = self.BucetConfig;
const Painter = self.BucetPainter;
const BackgroundRenderer = self.BucetBackground;

let bg = null;
let painter = null;
let bouquetCanvas = null;
let savedAtlas = null;

let hasStarted = false;
let hidden = false;
let dragging = false;
let ambientSec = 0.0;
let timelineSec = 0.0;
let lastFrameTime = performance.now();
let lastRenderTime = 0;
let loopRunning = false;
let lastStats = { angleDeg: 30, bloom: 0.35, zoom: 1.0 };

const camState = {
  yawOffset: 0,
  pitchOffset: 0,
  zoomMult: 1.0,
  targetZoomMult: 1.0,
  panX: 0,
  panY: 0
};

const FRAME_INTERVAL_MS = 1000 / CFG.FPS;
const scheduleFrame =
  typeof self.requestAnimationFrame === "function"
    ? (fn) => self.requestAnimationFrame(fn)
    : (fn) => setTimeout(() => fn(performance.now()), 33);

function tick(now) {
  scheduleFrame(tick);
  if (hidden) return;

  const elapsed = now - lastRenderTime;
  if (!dragging && elapsed < FRAME_INTERVAL_MS - 1.2) {
    return;
  }

  const dt = Math.min((now - lastFrameTime) / 1000.0, 0.08);
  lastFrameTime = now;
  lastRenderTime = now;
  ambientSec += dt;

  if (hasStarted && painter) {
    timelineSec += dt;
    camState.zoomMult += (camState.targetZoomMult - camState.zoomMult) * Math.min(1, dt * 10);
    lastStats = painter.draw(timelineSec, camState);
  }

  if (bg) {
    bg.draw(ambientSec, dt, lastStats);
  }
}

function startLoop() {
  if (loopRunning) return;
  loopRunning = true;
  lastFrameTime = performance.now();
  scheduleFrame(tick);
}

self.onmessage = function (e) {
  const msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case "initBg": {
      bg = new BackgroundRenderer(msg.canvas, msg.viewW, msg.viewH);
      startLoop();
      break;
    }
    case "initBouquet": {
      bouquetCanvas = msg.canvas;
      savedAtlas = msg.atlasData;
      painter = new Painter(bouquetCanvas, msg.w, msg.h, msg.fontSize, savedAtlas);
      self.postMessage({ type: "ready", gridW: painter.gridW, gridH: painter.gridH });
      break;
    }
    case "start": {
      if (!hasStarted) {
        hasStarted = true;
        timelineSec = 0.0;
        lastRenderTime = 0;
        if (bg) bg.spawnClickBurst(msg.clientX, msg.clientY);
      }
      break;
    }
    case "cam": {
      camState.yawOffset = msg.yawOffset;
      camState.pitchOffset = msg.pitchOffset;
      camState.targetZoomMult = msg.targetZoomMult;
      dragging = Boolean(msg.dragging);
      break;
    }
    case "resizeBg": {
      if (bg) bg.resize(msg.viewW, msg.viewH);
      break;
    }
    case "resizeBouquet": {
      if (bouquetCanvas && savedAtlas) {
        painter = new Painter(bouquetCanvas, msg.w, msg.h, msg.fontSize, savedAtlas);
        self.postMessage({ type: "resized", gridW: painter.gridW, gridH: painter.gridH });
      }
      break;
    }
    case "visibility": {
      hidden = Boolean(msg.hidden);
      if (!hidden) {
        lastFrameTime = performance.now();
      }
      break;
    }
  }
};

self.postMessage({ type: "alive" });
