(function () {
  "use strict";

  const CFG = window.BucetConfig;
  const Painter = window.BucetPainter;
  const BackgroundRenderer = window.BucetBackground;

  const bgCanvas = document.getElementById("bg-canvas");
  const bouquetCanvas = document.getElementById("bouquet-canvas");
  const startGate = document.getElementById("start-gate");
  const gatePrompt = document.getElementById("gate-prompt");

  const bg = new BackgroundRenderer(bgCanvas);

  let painter = null;
  let isReady = false;
  let hasStarted = false;
  let pendingStartClick = null;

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

  function buildBouquetEngine() {
    const { w, h, fontSize } = computeRenderDimensions();
    painter = new Painter(bouquetCanvas, w, h, fontSize);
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
    timelineSec = 0.0;
    lastRenderTime = 0;
    bg.spawnClickBurst(clientX, clientY);
    startGate.classList.add("started");
    bouquetCanvas.classList.remove("waiting");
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
  let dragging = false;
  let lastPtrX = 0;
  let lastPtrY = 0;

  bouquetCanvas.addEventListener("pointerdown", (e) => {
    if (!hasStarted) return;
    dragging = true;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    bouquetCanvas.setPointerCapture(e.pointerId);
  });

  bouquetCanvas.addEventListener("pointermove", (e) => {
    if (!dragging || !hasStarted) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    camState.yawOffset -= dx * 0.0065;
    camState.pitchOffset = Math.max(-45, Math.min(48, camState.pitchOffset + dy * 0.22));
  });

  function endDrag() {
    dragging = false;
  }
  bouquetCanvas.addEventListener("pointerup", endDrag);
  bouquetCanvas.addEventListener("pointercancel", endDrag);

  bouquetCanvas.addEventListener("dblclick", () => {
    if (!hasStarted) return;
    camState.yawOffset = 0;
    camState.pitchOffset = 0;
    camState.targetZoomMult = 1.0;
  });

  bouquetCanvas.addEventListener(
    "wheel",
    (e) => {
      if (!hasStarted) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camState.targetZoomMult = Math.max(0.75, Math.min(2.8, camState.targetZoomMult * factor));
    },
    { passive: false }
  );

  // Pause rendering when tab is in background to save mobile battery & heat
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      lastFrameTime = performance.now();
    }
  });

  // Responsive resize without restarting intro
  let resizeTimer = null;
  let lastVW = window.innerWidth;
  let lastVH = window.innerHeight;
  window.addEventListener("resize", () => {
    bg.resize();
    if (Math.abs(window.innerWidth - lastVW) < 28 && Math.abs(window.innerHeight - lastVH) < 28) {
      return;
    }
    lastVW = window.innerWidth;
    lastVH = window.innerHeight;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (isReady) {
        const { w, h, fontSize } = computeRenderDimensions();
        painter = new Painter(bouquetCanvas, w, h, fontSize);
      }
    }, 280);
  });

  // Native 30 FPS cinema pacing (matches original generative film & halves mobile CPU/battery load without changing visuals)
  const FRAME_INTERVAL_MS = 1000 / CFG.FPS;

  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) return;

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

    bg.draw(ambientSec, dt, lastStats);
  }

  requestAnimationFrame(tick);

  if (document.fonts && document.fonts.ready) {
    Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 450))
    ]).then(() => {
      setTimeout(buildBouquetEngine, 20);
    });
  } else {
    setTimeout(buildBouquetEngine, 20);
  }
})();
