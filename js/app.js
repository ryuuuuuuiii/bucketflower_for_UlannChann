(function () {
  "use strict";

  const CFG = window.BucetConfig;
  const Painter = window.BucetPainter;
  const BackgroundRenderer = window.BucetBackground;

  const bgCanvas = document.getElementById("bg-canvas");
  const bouquetCanvas = document.getElementById("bouquet-canvas");
  const startGate = document.getElementById("start-gate");
  const gatePrompt = document.getElementById("gate-prompt");

  let isReady = false;
  let hasStarted = false;
  let pendingStartClick = null;

  // Worker mode vs automatic main-thread fallback (e.g. file:// or legacy browsers)
  let worker = null;
  let useWorker = false;

  // Main-thread fallback state (unused when OffscreenCanvas Worker is active)
  let bgFallback = null;
  let painterFallback = null;
  let ambientSec = 0.0;
  let timelineSec = 0.0;
  let lastFrameTime = performance.now();
  let lastRenderTime = 0;
  let lastStats = { angleDeg: 30, bloom: 0.35, zoom: 1.0 };

  const camState = {
    yawOffset: 0,
    pitchOffset: 0,
    zoomMult: 1.0,
    targetZoomMult: 1.0,
    panX: 0,
    panY: 0
  };

  let dragging = false;
  let lastPtrX = 0;
  let lastPtrY = 0;

  // Preserves 100% full bouquet resolution & visual appearance across desktop and mobile
  function computeRenderDimensions() {
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(320, window.innerHeight);
    const aspect = vw / vh;
    const refAspect = CFG.VIEW_WIDTH / CFG.VIEW_HEIGHT;

    let w, h;
    if (aspect >= refAspect) {
      h = CFG.BASE_FRAMING_PX;
      w = Math.round(h * aspect);
    } else {
      w = Math.round(CFG.BASE_FRAMING_PX * refAspect);
      h = Math.round(w / aspect);
    }

    const fontSize = 9;
    const estCellArea = 6 * 9;
    const estCells = (w * h) / estCellArea;
    if (estCells > CFG.MAX_RENDER_CELLS) {
      const scale = Math.sqrt(CFG.MAX_RENDER_CELLS / estCells);
      w = Math.max(320, Math.round(w * scale));
      h = Math.max(320, Math.round(h * scale));
    }
    return { w, h, fontSize };
  }

  function markReady() {
    isReady = true;
    gatePrompt.textContent = "Klik layar untuk memulai";
    gatePrompt.classList.remove("loading");
    if (pendingStartClick) {
      const clickPos = pendingStartClick;
      pendingStartClick = null;
      beginExperience(clickPos.x, clickPos.y);
    }
  }

  function beginExperience(clientX, clientY) {
    if (hasStarted) return;
    if (!isReady) {
      pendingStartClick = { x: clientX, y: clientY };
      gatePrompt.textContent = "Membuka kelopak bunga...";
      return;
    }
    hasStarted = true;
    startGate.classList.add("started");
    bouquetCanvas.classList.remove("waiting");

    if (useWorker && worker) {
      worker.postMessage({ type: "start", clientX, clientY });
    } else {
      timelineSec = 0.0;
      lastRenderTime = 0;
      if (bgFallback) bgFallback.spawnClickBurst(clientX, clientY);
    }
  }

  function syncCameraToWorker() {
    if (useWorker && worker) {
      worker.postMessage({
        type: "cam",
        yawOffset: camState.yawOffset,
        pitchOffset: camState.pitchOffset,
        targetZoomMult: camState.targetZoomMult,
        dragging
      });
    }
  }

  // Click-anywhere-to-start handlers
  startGate.addEventListener("click", (e) => {
    beginExperience(e.clientX || window.innerWidth * 0.5, e.clientY || window.innerHeight * 0.5);
  });

  startGate.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.code === "Space") {
      e.preventDefault();
      beginExperience(window.innerWidth * 0.5, window.innerHeight * 0.5);
    }
  });

  // Gentle interactive 3D orbit & zoom after starting
  bouquetCanvas.addEventListener("pointerdown", (e) => {
    if (!hasStarted) return;
    dragging = true;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    bouquetCanvas.setPointerCapture(e.pointerId);
    syncCameraToWorker();
  });

  bouquetCanvas.addEventListener("pointermove", (e) => {
    if (!dragging || !hasStarted) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    camState.yawOffset -= dx * 0.0065;
    camState.pitchOffset = Math.max(-45, Math.min(48, camState.pitchOffset + dy * 0.22));
    syncCameraToWorker();
  });

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    syncCameraToWorker();
  }
  bouquetCanvas.addEventListener("pointerup", endDrag);
  bouquetCanvas.addEventListener("pointercancel", endDrag);

  bouquetCanvas.addEventListener("dblclick", () => {
    if (!hasStarted) return;
    camState.yawOffset = 0;
    camState.pitchOffset = 0;
    camState.targetZoomMult = 1.0;
    syncCameraToWorker();
  });

  bouquetCanvas.addEventListener(
    "wheel",
    (e) => {
      if (!hasStarted) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camState.targetZoomMult = Math.max(0.75, Math.min(2.8, camState.targetZoomMult * factor));
      syncCameraToWorker();
    },
    { passive: false }
  );

  // Pause rendering when browser tab is backgrounded to save mobile battery & heat
  document.addEventListener("visibilitychange", () => {
    if (useWorker && worker) {
      worker.postMessage({ type: "visibility", hidden: document.hidden });
    } else if (!document.hidden) {
      lastFrameTime = performance.now();
    }
  });

  // Responsive resize without restarting intro
  let resizeTimer = null;
  let lastVW = window.innerWidth;
  let lastVH = window.innerHeight;
  window.addEventListener("resize", () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (useWorker && worker) {
      worker.postMessage({ type: "resizeBg", viewW: vw, viewH: vh });
    } else if (bgFallback) {
      bgFallback.resize(vw, vh);
    }

    if (Math.abs(vw - lastVW) < 28 && Math.abs(vh - lastVH) < 28) {
      return;
    }
    lastVW = vw;
    lastVH = vh;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!isReady) return;
      const { w, h, fontSize } = computeRenderDimensions();
      if (useWorker && worker) {
        worker.postMessage({ type: "resizeBouquet", w, h, fontSize });
      } else {
        painterFallback = new Painter(bouquetCanvas, w, h, fontSize);
      }
    }, 280);
  });

  function waitForFonts() {
    if (document.fonts && document.fonts.ready) {
      return Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 450))
      ]);
    }
    return Promise.resolve();
  }

  // Fallback main-thread loop (only runs if Worker/OffscreenCanvas is unavailable)
  const FRAME_INTERVAL_MS = 1000 / CFG.FPS;
  function tickFallback(now) {
    requestAnimationFrame(tickFallback);
    if (document.hidden) return;
    const elapsed = now - lastRenderTime;
    if (!dragging && elapsed < FRAME_INTERVAL_MS - 1.2) return;

    const dt = Math.min((now - lastFrameTime) / 1000.0, 0.08);
    lastFrameTime = now;
    lastRenderTime = now;
    ambientSec += dt;

    if (hasStarted && painterFallback) {
      timelineSec += dt;
      camState.zoomMult += (camState.targetZoomMult - camState.zoomMult) * Math.min(1, dt * 10);
      lastStats = painterFallback.draw(timelineSec, camState);
    }
    if (bgFallback) {
      bgFallback.draw(ambientSec, dt, lastStats);
    }
  }

  function startMainThreadFallback() {
    if (useWorker || bgFallback) return;
    bgFallback = new BackgroundRenderer(bgCanvas, window.innerWidth, window.innerHeight);
    lastFrameTime = performance.now();
    requestAnimationFrame(tickFallback);
    waitForFonts().then(() => {
      setTimeout(() => {
        const { w, h, fontSize } = computeRenderDimensions();
        painterFallback = new Painter(bouquetCanvas, w, h, fontSize);
        markReady();
      }, 20);
    });
  }

  // Primary path: OffscreenCanvas Web Worker keeps the UI main thread 100% idle & buttery smooth!
  const canTryWorker =
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function" &&
    window.location.protocol !== "file:";

  if (canTryWorker) {
    let workerBooted = false;
    const fallbackTimer = setTimeout(() => {
      if (!workerBooted) {
        if (worker) {
          worker.terminate();
          worker = null;
        }
        startMainThreadFallback();
      }
    }, 1200);

    try {
      worker = new Worker("js/render-worker.js");
      worker.onerror = () => {
        if (!workerBooted) {
          clearTimeout(fallbackTimer);
          worker.terminate();
          worker = null;
          startMainThreadFallback();
        }
      };
      worker.onmessage = (e) => {
        const msg = e.data;
        if (!msg || !msg.type) return;

        if (msg.type === "alive" && !workerBooted) {
          workerBooted = true;
          clearTimeout(fallbackTimer);
          useWorker = true;

          const offBg = bgCanvas.transferControlToOffscreen();
          const offBouquet = bouquetCanvas.transferControlToOffscreen();
          worker.postMessage(
            { type: "initBg", canvas: offBg, viewW: window.innerWidth, viewH: window.innerHeight },
            [offBg]
          );

          waitForFonts().then(() => {
            const { w, h, fontSize } = computeRenderDimensions();
            // Build tiny glyph bitmap atlas with loaded webfont on main thread (<2ms), then transfer to Worker
            const atlasData = Painter.buildAtlasData(fontSize);
            worker.postMessage(
              { type: "initBouquet", canvas: offBouquet, w, h, fontSize, atlasData },
              [offBouquet, atlasData.atlas.buffer, atlasData.tokenLen.buffer, atlasData.tokens.buffer]
            );
          });
        } else if (msg.type === "ready") {
          markReady();
        }
      };
    } catch (_) {
      clearTimeout(fallbackTimer);
      startMainThreadFallback();
    }
  } else {
    startMainThreadFallback();
  }
})();
