(function (global) {
  "use strict";

  const TAU = Math.PI * 2;
  const GLYPH_WORDS = [
    "lily()",
    "bloom{}",
    "rose()",
    "morpho{}",
    "petal",
    "~",
    "*",
    "+",
    "·",
    "{}"
  ];

  class BackgroundRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = 1;
      this.height = 1;
      this.dpr = 1;

      this.stars = [];
      this.bokeh = [];
      this.glyphs = [];
      this.bursts = [];
      this.pointerX = 0;
      this.pointerY = 0;
      this.smoothPtrX = 0;
      this.smoothPtrY = 0;

      this.resize();
      this._seedEntities();
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(1, window.innerWidth);
      this.height = Math.max(1, window.innerHeight);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    _seedEntities() {
      // Twinkling deep-sky stars
      this.stars = [];
      const starCount = 145;
      for (let i = 0; i < starCount; i++) {
        const huePick = Math.random();
        const color =
          huePick < 0.45
            ? [255, 224, 240]
            : huePick < 0.8
              ? [175, 230, 255]
              : [255, 245, 218];
        this.stars.push({
          u: Math.random(),
          v: Math.random(),
          depth: 0.2 + Math.random() * 0.8,
          r: 0.55 + Math.random() * 1.45,
          twinkleSpeed: 0.8 + Math.random() * 2.2,
          phase: Math.random() * TAU,
          color
        });
      }

      // Soft bioluminescent bokeh orbs (rose-pink, cream-gold, morpho-blue)
      this.bokeh = [];
      const bokehPalette = [
        [250, 98, 168],
        [214, 42, 118],
        [90, 198, 255],
        [250, 216, 178],
        [156, 92, 235]
      ];
      for (let i = 0; i < 34; i++) {
        const col = bokehPalette[i % bokehPalette.length];
        this.bokeh.push({
          u: Math.random(),
          v: Math.random(),
          radius: 22 + Math.random() * 76,
          alpha: 0.025 + Math.random() * 0.06,
          speedY: 0.006 + Math.random() * 0.016,
          swayAmp: 12 + Math.random() * 34,
          swayFreq: 0.25 + Math.random() * 0.55,
          phase: Math.random() * TAU,
          color: col
        });
      }

      // Floating poetic ASCII micro-tokens & firefly spores
      this.glyphs = [];
      for (let i = 0; i < 56; i++) {
        const isCyan = Math.random() < 0.36;
        this.glyphs.push({
          u: Math.random(),
          v: Math.random(),
          text: GLYPH_WORDS[i % GLYPH_WORDS.length],
          size: 9 + Math.floor(Math.random() * 4),
          alpha: 0.06 + Math.random() * 0.16,
          speedY: 0.012 + Math.random() * 0.026,
          swayAmp: 10 + Math.random() * 26,
          swayFreq: 0.35 + Math.random() * 0.75,
          phase: Math.random() * TAU,
          depth: 0.35 + Math.random() * 0.85,
          color: isCyan ? "135, 224, 255" : "252, 152, 198"
        });
      }
    }

    setPointer(normX, normY) {
      this.pointerX = normX;
      this.pointerY = normY;
    }

    spawnClickBurst(clientX, clientY) {
      for (let i = 0; i < 42; i++) {
        const angle = (TAU * i) / 42 + (Math.random() - 0.5) * 0.18;
        const speed = 55 + Math.random() * 210;
        const isBlue = i % 3 === 0;
        this.bursts.push({
          x: clientX,
          y: clientY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          r: 1.4 + Math.random() * 2.6,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.65,
          color: isBlue ? [120, 222, 255] : [255, 138, 192]
        });
      }
      this.bursts.push({
        isRing: true,
        x: clientX,
        y: clientY,
        life: 0,
        maxLife: 1.15
      });
    }

    draw(timeSec, dt, sceneHint) {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const minDim = Math.min(w, h);
      const maxDim = Math.max(w, h);

      this.smoothPtrX += (this.pointerX - this.smoothPtrX) * Math.min(1, dt * 4);
      this.smoothPtrY += (this.pointerY - this.smoothPtrY) * Math.min(1, dt * 4);

      const bloomLevel = sceneHint ? sceneHint.bloom : 0.35;
      const rotRad = sceneHint ? (sceneHint.angleDeg * Math.PI) / 180 : timeSec * 0.15;
      const zoomLevel = sceneHint ? sceneHint.zoom : 1.0;

      // 1. Deep midnight-velvet sky base gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0.0, "#04040c");
      skyGrad.addColorStop(0.45, "#0a0615");
      skyGrad.addColorStop(0.82, "#080511");
      skyGrad.addColorStop(1.0, "#030208");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // 2. Soft diagonal moonlight wash from top-left (matching 3D KEY_LIGHT direction)
      ctx.save();
      ctx.globalCompositeOperation = "screen";

      const moonGrad = ctx.createRadialGradient(
        w * 0.22 + this.smoothPtrX * 24,
        h * 0.16 + this.smoothPtrY * 18,
        0,
        w * 0.22,
        h * 0.16,
        maxDim * 0.72
      );
      moonGrad.addColorStop(0.0, "rgba(74, 146, 235, 0.13)");
      moonGrad.addColorStop(0.45, "rgba(52, 84, 165, 0.055)");
      moonGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = moonGrad;
      ctx.fillRect(0, 0, w, h);

      // 3. Breathing Rose-Blossom Center Aura behind the bouquet
      const auraPulse = 0.88 + 0.12 * Math.sin(timeSec * 1.15);
      const auraR = minDim * (0.52 + 0.12 * bloomLevel) * Math.min(1.28, 0.9 + 0.18 * zoomLevel) * auraPulse;
      const roseAura = ctx.createRadialGradient(
        cx - this.smoothPtrX * 16,
        cy * 0.94 - this.smoothPtrY * 14,
        0,
        cx,
        cy * 0.94,
        auraR
      );
      const roseAlpha = 0.11 + 0.09 * bloomLevel;
      roseAura.addColorStop(0.0, `rgba(232, 64, 138, ${roseAlpha.toFixed(3)})`);
      roseAura.addColorStop(0.42, `rgba(148, 34, 96, ${(roseAlpha * 0.52).toFixed(3)})`);
      roseAura.addColorStop(0.78, "rgba(58, 18, 64, 0.03)");
      roseAura.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = roseAura;
      ctx.fillRect(0, 0, w, h);

      // 4. Orbiting Morpho-Blue Halo subtly tracking the butterfly's sky quadrant
      const morphoX = cx + Math.sin(timeSec * 0.57) * minDim * 0.24;
      const morphoY = cy * 0.56 + Math.cos(timeSec * 0.43) * minDim * 0.12;
      const morphoAura = ctx.createRadialGradient(morphoX, morphoY, 0, morphoX, morphoY, minDim * 0.44);
      morphoAura.addColorStop(0.0, "rgba(56, 176, 255, 0.11)");
      morphoAura.addColorStop(0.5, "rgba(28, 92, 210, 0.04)");
      morphoAura.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = morphoAura;
      ctx.fillRect(0, 0, w, h);

      // 5. Soft Ground Reflection Mist beneath bouquet stem
      const floorGrad = ctx.createRadialGradient(cx, h * 0.9, 0, cx, h * 0.9, minDim * 0.48);
      floorGrad.addColorStop(0.0, "rgba(210, 88, 142, 0.085)");
      floorGrad.addColorStop(0.6, "rgba(70, 36, 92, 0.03)");
      floorGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, 0, w, h);

      // 6. Delicate Geometric Botanical Halo Rings in deep background
      ctx.strokeStyle = "rgba(255, 188, 222, 0.045)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx - this.smoothPtrX * 10, cy * 0.95 - this.smoothPtrY * 10, minDim * 0.39, 0, TAU);
      ctx.stroke();

      ctx.save();
      ctx.translate(cx - this.smoothPtrX * 10, cy * 0.95 - this.smoothPtrY * 10);
      ctx.rotate(rotRad * 0.25);
      ctx.setLineDash([3, 11]);
      ctx.strokeStyle = "rgba(130, 214, 255, 0.055)";
      ctx.beginPath();
      ctx.arc(0, 0, minDim * 0.455, 0, TAU);
      ctx.stroke();
      ctx.restore();

      // 7. Twinkling Starfield with gentle parallax
      const starPositions = [];
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        const parX = (this.smoothPtrX * 22 + Math.sin(rotRad) * 14) * s.depth;
        const parY = this.smoothPtrY * 16 * s.depth;
        const x = ((s.u * w + parX) % w + w) % w;
        const y = ((s.v * h + parY) % h + h) % h;
        const tw = 0.32 + 0.68 * (0.5 + 0.5 * Math.sin(timeSec * s.twinkleSpeed + s.phase));
        const alpha = tw * (0.25 + 0.55 * s.depth);

        ctx.fillStyle = `rgba(${s.color[0]}, ${s.color[1]}, ${s.color[2]}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, TAU);
        ctx.fill();

        if (i < 34) starPositions.push(x, y);
      }

      // Ultra-faint constellation threads linking nearby bright stars
      ctx.strokeStyle = "rgba(180, 216, 255, 0.032)";
      ctx.lineWidth = 0.7;
      const maxDist2 = Math.pow(minDim * 0.16, 2);
      for (let i = 0; i < starPositions.length; i += 2) {
        const x1 = starPositions[i], y1 = starPositions[i + 1];
        for (let j = i + 2; j < starPositions.length; j += 2) {
          const dx = x1 - starPositions[j];
          const dy = y1 - starPositions[j + 1];
          if (dx * dx + dy * dy < maxDist2) {
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(starPositions[j], starPositions[j + 1]);
            ctx.stroke();
          }
        }
      }

      // 8. Soft Floating Bioluminescent Bokeh Orbs
      for (let i = 0; i < this.bokeh.length; i++) {
        const b = this.bokeh[i];
        b.v -= b.speedY * dt;
        if (b.v < -0.15) {
          b.v = 1.15;
          b.u = Math.random();
        }
        const x = b.u * w + Math.sin(timeSec * b.swayFreq + b.phase) * b.swayAmp - this.smoothPtrX * 18;
        const y = b.v * h;
        const pulse = 0.75 + 0.25 * Math.sin(timeSec * 0.9 + b.phase);
        const a = b.alpha * pulse;

        const g = ctx.createRadialGradient(x, y, 0, x, y, b.radius);
        g.addColorStop(0.0, `rgba(${b.color[0]}, ${b.color[1]}, ${b.color[2]}, ${a.toFixed(4)})`);
        g.addColorStop(0.55, `rgba(${b.color[0]}, ${b.color[1]}, ${b.color[2]}, ${(a * 0.32).toFixed(4)})`);
        g.addColorStop(1.0, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, b.radius, 0, TAU);
        ctx.fill();
      }

      // 9. Drifting Poetic ASCII Micro-Tokens in background depth planes
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < this.glyphs.length; i++) {
        const gl = this.glyphs[i];
        gl.v -= gl.speedY * dt;
        if (gl.v < -0.06) {
          gl.v = 1.06;
          gl.u = Math.random();
        }
        const x =
          gl.u * w +
          Math.sin(timeSec * gl.swayFreq + gl.phase) * gl.swayAmp -
          this.smoothPtrX * 26 * gl.depth;
        const y = gl.v * h;
        // Fade gently near center so background glyphs frame the bouquet without cluttering its core
        const distCenter = Math.hypot(x - cx, y - cy) / (minDim * 0.36);
        const edgeMask = Math.min(1.0, Math.max(0.18, (distCenter - 0.35) * 1.1));
        const shimmer = 0.65 + 0.35 * Math.sin(timeSec * 1.6 + gl.phase);
        const alpha = gl.alpha * edgeMask * shimmer;

        ctx.font = `400 ${gl.size}px "JetBrains Mono", Consolas, monospace`;
        ctx.fillStyle = `rgba(${gl.color}, ${alpha.toFixed(3)})`;
        ctx.fillText(gl.text, x, y);
      }

      // 10. Click-to-Start Luminous Burst Particles & Expanding Ripple
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        const p = this.bursts[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.bursts.splice(i, 1);
          continue;
        }
        const q = p.life / p.maxLife;
        if (p.isRing) {
          const rad = 18 + Math.pow(q, 0.55) * minDim * 0.46;
          ctx.strokeStyle = `rgba(252, 162, 208, ${((1 - q) * 0.45).toFixed(3)})`;
          ctx.lineWidth = 1.6 * (1 - q);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, TAU);
          ctx.stroke();
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.96;
          p.vy = p.vy * 0.96 - 14 * dt;
          const a = (1 - q) * 0.9;
          ctx.fillStyle = `rgba(${p.color[0]}, ${p.color[1]}, ${p.color[2]}, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (1 - 0.4 * q), 0, TAU);
          ctx.fill();
        }
      }

      ctx.restore();

      // 11. Subtle Cinematic Edge Vignette
      const vig = ctx.createRadialGradient(cx, cy, minDim * 0.34, cx, cy, maxDim * 0.78);
      vig.addColorStop(0.0, "rgba(0, 0, 0, 0)");
      vig.addColorStop(1.0, "rgba(2, 1, 7, 0.58)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }
  }

  global.BucetBackground = BackgroundRenderer;
})(window);
