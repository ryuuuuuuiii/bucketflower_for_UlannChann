(function (global) {
  "use strict";

  const TAU = Math.PI * 2;

  // Classic 4x4 Bayer ordered dithering matrix (normalized 0..15 / 16)
  const BAYER4 = [
     0 / 16,  8 / 16,  2 / 16, 10 / 16,
    12 / 16,  4 / 16, 14 / 16,  6 / 16,
     3 / 16, 11 / 16,  1 / 16,  9 / 16,
    15 / 16,  7 / 16, 13 / 16,  5 / 16
  ];

  function packRGB(r, g, b) {
    return (0xff000000 | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
  }

  function hexToRGB(hex) {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  const SKY_STOPS = [
    [0.00, hexToRGB("#050816")],
    [0.20, hexToRGB("#091128")],
    [0.42, hexToRGB("#101b3b")],
    [0.60, hexToRGB("#1a2349")],
    [0.74, hexToRGB("#272752")],
    [0.83, hexToRGB("#332c58")],
    [1.00, hexToRGB("#1b213d")]
  ];

  const COL = {
    moonCore: packRGB(255, 253, 240),
    moonLit: packRGB(232, 242, 255),
    moonMid: packRGB(196, 218, 248),
    moonShade: packRGB(158, 186, 228),
    moonCrater: packRGB(142, 168, 212),
    moonHalo1: [164, 198, 248],
    moonHalo2: [102, 140, 214],

    mtnFarLit: packRGB(32, 47, 88),
    mtnFarBody: packRGB(20, 31, 62),
    mtnFarDark: packRGB(14, 22, 46),

    mtnMidLit: packRGB(23, 41, 68),
    mtnMidBody: packRGB(14, 27, 46),
    mtnMidDark: packRGB(10, 20, 35),

    pineLit: packRGB(20, 44, 64),
    pineDark: packRGB(9, 22, 35),

    cloudTop: packRGB(78, 102, 156),
    cloudMid: packRGB(45, 61, 106),
    cloudBot: packRGB(27, 38, 73),

    waterTop: hexToRGB("#101d36"),
    waterMid: hexToRGB("#0d182d"),
    waterBot: hexToRGB("#070f1d"),
    waterSpark1: packRGB(214, 234, 255),
    waterSpark2: packRGB(132, 174, 230),
    waterRipple: packRGB(92, 134, 192),

    bankTop: packRGB(11, 25, 33),
    bankBot: packRGB(5, 11, 17),
    grassBack: packRGB(11, 28, 36),
    grassFront: packRGB(7, 18, 25),
    grassTipLit: packRGB(26, 58, 68),

    flowerPinkCore: packRGB(255, 224, 240),
    flowerPinkPetal: packRGB(242, 102, 166),
    flowerCyanCore: packRGB(232, 252, 255),
    flowerCyanPetal: packRGB(98, 208, 252),
    flowerGoldCore: packRGB(255, 250, 220),
    flowerGoldPetal: packRGB(250, 204, 104),

    flyGoldCore: packRGB(255, 252, 214),
    flyGoldMid: packRGB(255, 206, 86),
    flyGoldOuter: [230, 156, 44],

    flyCyanCore: packRGB(234, 253, 255),
    flyCyanMid: packRGB(94, 210, 255),
    flyCyanOuter: [40, 142, 238],

    petalLight: packRGB(255, 196, 224),
    petalMid: packRGB(244, 128, 182),

    starBright: packRGB(245, 250, 255),
    starMid: packRGB(178, 204, 246),
    starWarm: packRGB(255, 232, 196),
    starDim: packRGB(98, 122, 174)
  };

  class BackgroundRenderer {
    constructor(canvas, viewW, viewH) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.ctx.imageSmoothingEnabled = false;

      this.viewW = viewW || (typeof window !== "undefined" ? window.innerWidth : 1280);
      this.viewH = viewH || (typeof window !== "undefined" ? window.innerHeight : 800);
      this.pw = 320;
      this.ph = 180;
      this.imageData = null;
      this.buf32 = null;
      this.staticBuf = null;

      this.moonX = 56;
      this.moonY = 30;
      this.moonR = 13;
      this.lakeTop = 145;
      this.lakeBot = 162;

      this.stars = [];
      this.clouds = [];
      this.mistPuffs = [];
      this.ripples = [];
      this.grass = [];
      this.fireflies = [];
      this.petals = [];
      this.bursts = [];
      this.meteor = null;
      this.nextMeteor = 4.0 + Math.random() * 5.0;

      // Cached dithered rose aura pixel indices for O(litPixels) steady-state blitting
      this._cachedAuraR = -1;
      this._cachedAuraIdx = null;

      this.resize(this.viewW, this.viewH);
    }

    resize(viewW, viewH) {
      if (viewW && viewH) {
        this.viewW = viewW;
        this.viewH = viewH;
      } else if (typeof window !== "undefined") {
        this.viewW = window.innerWidth;
        this.viewH = window.innerHeight;
      }
      const vw = Math.max(240, this.viewW);
      const vh = Math.max(240, this.viewH);
      const aspect = vw / vh;
      const baseShort = 196;
      if (aspect >= 1.0) {
        this.ph = baseShort;
        this.pw = Math.max(196, Math.round(baseShort * aspect));
      } else {
        this.pw = baseShort;
        this.ph = Math.max(196, Math.round(baseShort / aspect));
      }

      this.canvas.width = this.pw;
      this.canvas.height = this.ph;
      this.ctx.imageSmoothingEnabled = false;

      this.imageData = this.ctx.createImageData(this.pw, this.ph);
      this.buf32 = new Uint32Array(this.imageData.data.buffer);
      this.staticBuf = new Uint32Array(this.pw * this.ph);
      this._cachedAuraR = -1;
      this._cachedAuraIdx = null;

      this._bakeStaticPixelLandscape();
      this._seedLivingPixelEntities();
    }

    _setPx(buf, x, y, col) {
      if (x >= 0 && x < this.pw && y >= 0 && y < this.ph) {
        buf[y * this.pw + x] = col;
      }
    }

    _blendPx(buf, x, y, r, g, b, alpha) {
      if (x < 0 || x >= this.pw || y < 0 || y >= this.ph) return;
      const idx = y * this.pw + x;
      const dst = buf[idx];
      const dr = dst & 255;
      const dg = (dst >> 8) & 255;
      const db = (dst >> 16) & 255;
      const nr = (dr + (r - dr) * alpha) | 0;
      const ng = (dg + (g - dg) * alpha) | 0;
      const nb = (db + (b - db) * alpha) | 0;
      buf[idx] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
    }

    _bakeStaticPixelLandscape() {
      const pw = this.pw;
      const ph = this.ph;
      const buf = this.staticBuf;

      this.lakeTop = Math.round(ph * 0.815);
      this.lakeBot = Math.round(ph * 0.905);

      // 1. Ordered-Bayer 4x4 Dithered Nocturnal Sky
      const skyLimit = this.lakeTop;
      for (let y = 0; y < ph; y++) {
        const v = Math.min(1.0, y / Math.max(1, skyLimit));
        let sIdx = 0;
        while (sIdx < SKY_STOPS.length - 2 && v > SKY_STOPS[sIdx + 1][0]) {
          sIdx++;
        }
        const [v0, c0] = SKY_STOPS[sIdx];
        const [v1, c1] = SKY_STOPS[sIdx + 1];
        const t = Math.max(0, Math.min(1, (v - v0) / Math.max(0.0001, v1 - v0)));
        const steps = 6;
        const scaled = t * steps;
        const band = Math.floor(scaled);
        const frac = scaled - band;
        const bayerRow = (y & 3) * 4;

        for (let x = 0; x < pw; x++) {
          const threshold = BAYER4[bayerRow + (x & 3)];
          const q = Math.min(1.0, (band + (frac > threshold ? 1 : 0)) / steps);
          const r = (c0[0] + (c1[0] - c0[0]) * q) | 0;
          const g = (c0[1] + (c1[1] - c0[1]) * q) | 0;
          const b = (c0[2] + (c1[2] - c0[2]) * q) | 0;
          buf[y * pw + x] = packRGB(r, g, b);
        }
      }

      // 2. Pixel-Art Full Moon + Bayer-Dithered Moonlight Halo Rings
      this.moonX = Math.round(pw * (pw >= ph ? 0.17 : 0.22));
      this.moonY = Math.round(ph * 0.165);
      this.moonR = Math.max(10, Math.round(Math.min(pw, ph) * 0.068));
      const mx = this.moonX;
      const my = this.moonY;
      const mr = this.moonR;
      const haloR = mr * 4.4;

      const x0 = Math.max(0, Math.floor(mx - haloR));
      const x1 = Math.min(pw - 1, Math.ceil(mx + haloR));
      const y0 = Math.max(0, Math.floor(my - haloR));
      const y1 = Math.min(ph - 1, Math.ceil(my + haloR));

      for (let y = y0; y <= y1; y++) {
        const bayerRow = (y & 3) * 4;
        for (let x = x0; x <= x1; x++) {
          const dx = x - mx;
          const dy = y - my;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= mr + 0.35) {
            const shadeVal = (dx * 0.65 + dy * 0.75) / mr;
            let col = COL.moonLit;
            if (shadeVal < -0.25) col = COL.moonCore;
            else if (shadeVal > 0.55) col = COL.moonShade;
            else if (shadeVal > 0.20) col = COL.moonMid;

            const c1 = Math.hypot(dx - mr * 0.24, dy + mr * 0.14) < mr * 0.27;
            const c2 = Math.hypot(dx + mr * 0.20, dy - mr * 0.22) < mr * 0.21;
            const c3 = Math.hypot(dx - mr * 0.05, dy - mr * 0.12) < mr * 0.15;
            if ((c1 || c2 || c3) && dist < mr - 1.2) {
              col = shadeVal > 0.3 ? COL.moonShade : COL.moonCrater;
            }
            buf[y * pw + x] = col;
          } else if (dist < haloR) {
            const norm = 1.0 - (dist - mr) / (haloR - mr);
            const strength = norm * norm;
            const bayer = BAYER4[bayerRow + (x & 3)];
            if (strength * 1.35 > bayer) {
              const hc = strength > 0.45 ? COL.moonHalo1 : COL.moonHalo2;
              this._blendPx(buf, x, y, hc[0], hc[1], hc[2], strength > 0.45 ? 0.22 : 0.11);
            }
          }
        }
      }

      // 3. Far Pixel Mountain Range
      const farH = new Int16Array(pw);
      for (let x = 0; x < pw; x++) {
        const u = x / pw;
        const hVal =
          Math.sin(u * Math.PI * 2.3 + 0.35) * 0.52 +
          Math.sin(u * Math.PI * 5.7 + 1.1) * 0.28 +
          Math.cos(u * Math.PI * 11.3 + 0.6) * 0.13 +
          Math.sin(u * Math.PI * 23.0) * 0.05;
        farH[x] = Math.round(ph * 0.755 - hVal * (ph * 0.085));
      }
      for (let x = 0; x < pw; x++) {
        const topY = farH[x];
        const slope = farH[Math.min(pw - 1, x + 2)] - farH[Math.max(0, x - 2)];
        const isLitSlope = slope < 0;
        for (let y = Math.max(0, topY); y < this.lakeTop; y++) {
          const depthFromRidge = y - topY;
          let col = COL.mtnFarBody;
          if (isLitSlope && depthFromRidge < 4 + ((x * 7) % 4)) {
            col = COL.mtnFarLit;
          } else if (!isLitSlope && depthFromRidge < 6) {
            col = COL.mtnFarDark;
          }
          buf[y * pw + x] = col;
        }
      }

      for (let y = Math.round(ph * 0.73); y < this.lakeTop; y++) {
        const mistT = (y - ph * 0.73) / Math.max(1, this.lakeTop - ph * 0.73);
        const bayerRow = (y & 3) * 4;
        for (let x = 0; x < pw; x++) {
          if (mistT * 0.75 > BAYER4[bayerRow + (x & 3)]) {
            this._blendPx(buf, x, y, 126, 162, 218, 0.12);
          }
        }
      }

      // 4. Mid Rolling Hills + Pixel-Art Evergreen Pine Forest Ridge
      const midH = new Int16Array(pw);
      for (let x = 0; x < pw; x++) {
        const u = x / pw;
        const valleyOpen = 0.35 * Math.exp(-Math.pow((u - 0.5) / 0.23, 2));
        const hVal =
          Math.sin(u * Math.PI * 2.8 + 2.0) * 0.55 +
          Math.sin(u * Math.PI * 6.9 + 3.4) * 0.30 +
          Math.cos(u * Math.PI * 13.0) * 0.10 -
          valleyOpen;
        midH[x] = Math.round(ph * 0.805 - hVal * (ph * 0.048));
      }
      for (let x = 0; x < pw; x++) {
        const topY = midH[x];
        const slope = midH[Math.min(pw - 1, x + 2)] - midH[Math.max(0, x - 2)];
        for (let y = Math.max(0, topY); y < this.lakeTop; y++) {
          const dy = y - topY;
          buf[y * pw + x] = slope < 0 && dy < 3 ? COL.mtnMidLit : dy < 4 ? COL.mtnMidDark : COL.mtnMidBody;
        }
      }

      const treeStep = 5;
      for (let tx = 3; tx < pw - 3; tx += treeStep) {
        const u = tx / pw;
        const centerClear = 1.0 - 0.62 * Math.exp(-Math.pow((u - 0.5) / 0.21, 2));
        const jitterX = tx + (((tx * 13) % 3) - 1);
        const baseY = midH[Math.min(pw - 1, Math.max(0, jitterX))] + 2;
        const treeH = Math.max(4, Math.round((6 + ((tx * 17) % 7)) * centerClear));

        for (let ty = 0; ty < treeH; ty++) {
          const py = baseY - treeH + ty;
          const tier = (ty + (ty > 3 ? 1 : 0)) >> 1;
          const halfW = Math.min(4, Math.floor((ty * 0.48) + ((ty % 3 === 2) ? 0 : 0.4)));
          for (let dx = -halfW; dx <= halfW; dx++) {
            const col = dx < 0 || (dx === 0 && tier % 2 === 0) ? COL.pineLit : COL.pineDark;
            this._setPx(buf, jitterX + dx, py, col);
          }
        }
      }

      // 5. Pixel-Art Moonlit Valley Lake
      const lakeSpan = Math.max(1, this.lakeBot - this.lakeTop);
      for (let y = this.lakeTop; y < this.lakeBot; y++) {
        const t = (y - this.lakeTop) / lakeSpan;
        const cA = t < 0.5 ? COL.waterTop : COL.waterMid;
        const cB = t < 0.5 ? COL.waterMid : COL.waterBot;
        const lt = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        const bayerRow = (y & 3) * 4;
        for (let x = 0; x < pw; x++) {
          const q = lt > BAYER4[bayerRow + (x & 3)] ? 1 : 0;
          buf[y * pw + x] = packRGB(q ? cB[0] : cA[0], q ? cB[1] : cA[1], q ? cB[2] : cA[2]);
        }
        if (y === this.lakeTop) {
          for (let x = 0; x < pw; x += 2) {
            this._blendPx(buf, x, y, 120, 162, 218, 0.22);
          }
        }
      }

      // 6. Pixel-Art Foreground Meadow Earth Bank
      for (let x = 0; x < pw; x++) {
        const u = x / pw;
        const bankTopY =
          this.lakeBot -
          Math.round(
            Math.sin(u * Math.PI * 2.1 + 0.7) * 2.2 +
            Math.cos(u * Math.PI * 5.5) * 1.2 +
            2.5 * Math.pow(Math.abs(u * 2 - 1), 1.5)
          );
        for (let y = bankTopY; y < ph; y++) {
          const dy = y - bankTopY;
          const dither = BAYER4[((y & 3) * 4) + (x & 3)];
          buf[y * pw + x] = dy < 3 || (dy < 6 && dither > 0.45) ? COL.bankTop : COL.bankBot;
        }
      }
    }

    // Pre-bakes a cloud's exact pixel offsets & colors once so per-frame drawing does zero circle math!
    _bakeCloudSprite(w, puffs) {
      const dxList = [];
      const dyList = [];
      const colList = [];
      const ditherBottomList = [];
      const flatRelY = 3;

      for (let ry = -14; ry <= flatRelY; ry++) {
        for (let rx = -w; rx <= w; rx++) {
          let inside = false;
          let nearTop = false;
          for (let p = 0; p < puffs.length; p++) {
            const pf = puffs[p];
            const dx = rx - pf[0];
            const dy = (ry - pf[1]) * 1.25;
            const r = pf[2];
            const d2 = dx * dx + dy * dy;
            if (d2 <= r * r) {
              inside = true;
              if (dy < -r * 0.45 && d2 >= (r - 1.4) * (r - 1.4)) {
                nearTop = true;
              }
            }
          }
          if (!inside) continue;
          let col = COL.cloudMid;
          if (nearTop) col = COL.cloudTop;
          else if (ry >= flatRelY - 1) col = COL.cloudBot;
          dxList.push(rx);
          dyList.push(ry);
          colList.push(col);
          ditherBottomList.push(ry === flatRelY ? 1 : 0);
        }
      }
      return {
        count: dxList.length,
        dx: new Int16Array(dxList),
        dy: new Int16Array(dyList),
        col: new Uint32Array(colList),
        isBottom: new Uint8Array(ditherBottomList)
      };
    }

    _seedLivingPixelEntities() {
      const pw = this.pw;
      const ph = this.ph;

      this.stars = [];
      const starCount = Math.round((pw * ph) / 950);
      for (let i = 0; i < starCount; i++) {
        const sx = Math.floor(Math.random() * pw);
        const sy = Math.floor(Math.random() * (ph * 0.64));
        const mdx = sx - this.moonX;
        const mdy = sy - this.moonY;
        if (mdx * mdx + mdy * mdy < (this.moonR + 3) * (this.moonR + 3)) continue;
        this.stars.push({
          x: sx,
          y: sy,
          speed: 1.0 + Math.random() * 2.4,
          phase: Math.random() * TAU,
          cross: i % 6 === 0,
          warm: i % 5 === 0
        });
      }

      // Pre-baked pixel cloud sprites
      this.clouds = [];
      const cloudCount = 5;
      for (let i = 0; i < cloudCount; i++) {
        const w = 26 + ((i * 11) % 22);
        const puffs = [
          [-w * 0.28, 1, Math.round(w * 0.20)],
          [-w * 0.08, -1, Math.round(w * 0.25)],
          [w * 0.14, 0, Math.round(w * 0.22)],
          [w * 0.31, 2, Math.round(w * 0.16)]
        ];
        this.clouds.push({
          x: (pw * i) / cloudCount + Math.random() * 25,
          y: Math.round(ph * (0.10 + (i % 3) * 0.085) + Math.random() * 8),
          w,
          speed: 1.3 + (i % 3) * 0.65,
          sprite: this._bakeCloudSprite(w, puffs)
        });
      }

      // Precompute mist puff falloff masks
      this.mistPuffs = [];
      for (let i = 0; i < 6; i++) {
        const rx = Math.round(pw * (0.13 + (i % 3) * 0.04));
        const ry = 4 + (i % 2) * 2;
        const mDx = [];
        const mDy = [];
        const mVal = [];
        for (let dy = -ry; dy <= ry; dy++) {
          const ny = dy / ry;
          for (let dx = -rx; dx <= rx; dx++) {
            const nx = dx / rx;
            const f = (1.0 - (nx * nx + ny * ny)) * 0.65;
            if (f > 0) {
              mDx.push(dx);
              mDy.push(dy);
              mVal.push(f);
            }
          }
        }
        this.mistPuffs.push({
          x: (pw * i) / 6,
          y: this.lakeTop - 2 + (i % 3) * 2,
          rx,
          ry,
          speed: (i % 2 === 0 ? 1 : -0.8) * (1.6 + (i % 3) * 0.5),
          count: mDx.length,
          dx: new Int16Array(mDx),
          dy: new Int16Array(mDy),
          val: new Float32Array(mVal)
        });
      }

      this.ripples = [];
      for (let i = 0; i < 4; i++) {
        this.ripples.push({
          x: Math.floor(Math.random() * pw),
          y: this.lakeTop + 3 + Math.floor(Math.random() * Math.max(3, this.lakeBot - this.lakeTop - 5)),
          age: Math.random() * 3.2,
          period: 2.8 + Math.random() * 2.0
        });
      }

      this.grass = [];
      const spacing = 2;
      for (let x = 1; x < pw - 1; x += spacing) {
        const u = x / pw;
        const edgeFrame = 0.55 + 1.05 * Math.pow(Math.abs(u * 2 - 1), 1.45);
        const baseH = Math.max(4, Math.round((5 + ((x * 19) % 9)) * edgeFrame * (ph / 196)));
        const baseY = ph - 1 - ((x * 7) % 4);
        const flowerRoll = (x * 31) % 29;
        let flowerType = 0;
        if (flowerRoll === 0) flowerType = 1;
        else if (flowerRoll === 9) flowerType = 2;
        else if (flowerRoll === 18) flowerType = 3;

        this.grass.push({
          x,
          baseY,
          h: baseH,
          invH2: 1.0 / (baseH * baseH),
          lean: (((x * 11) % 5) - 2) * 0.35,
          phase: u * 8.0 + ((x * 3) % 5) * 0.35,
          front: (x / spacing) % 2 === 0,
          flowerType
        });
      }

      this.fireflies = [];
      const flyCount = 26;
      for (let i = 0; i < flyCount; i++) {
        this.fireflies.push({
          u: Math.random(),
          v: 0.25 + Math.random() * 0.70,
          vx: (Math.random() - 0.5) * 0.022,
          vy: -0.005 - Math.random() * 0.012,
          ampX: 0.022 + Math.random() * 0.04,
          ampY: 0.014 + Math.random() * 0.03,
          freq: 0.4 + Math.random() * 0.7,
          blink: 1.3 + Math.random() * 2.0,
          phase: Math.random() * TAU,
          cyan: i % 3 === 0
        });
      }

      this.petals = [];
      for (let i = 0; i < 16; i++) {
        this.petals.push({
          u: Math.random(),
          v: Math.random(),
          vx: 0.022 + Math.random() * 0.028,
          vy: 0.014 + Math.random() * 0.022,
          freq: 1.4 + Math.random() * 1.6,
          phase: Math.random() * TAU
        });
      }
    }

    setPointer() {}

    spawnClickBurst(clientX, clientY) {
      const px = Math.round((clientX / Math.max(1, this.viewW)) * this.pw);
      const py = Math.round((clientY / Math.max(1, this.viewH)) * this.ph);
      for (let i = 0; i < 24; i++) {
        const a = (TAU * i) / 24 + (Math.random() - 0.5) * 0.2;
        const sp = 16 + Math.random() * 48;
        this.bursts.push({
          x: px,
          y: py,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 6,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.5,
          cyan: i % 3 === 0
        });
      }
      this.bursts.push({
        isRing: true,
        x: px,
        y: py,
        life: 0,
        maxLife: 0.9
      });
    }

    _getAuraMask(auraR) {
      if (this._cachedAuraR === auraR && this._cachedAuraIdx) {
        return this._cachedAuraIdx;
      }
      const pw = this.pw;
      const ph = this.ph;
      const acx = pw >> 1;
      const acy = Math.round(ph * 0.48);
      const ax0 = Math.max(0, acx - auraR);
      const ax1 = Math.min(pw - 1, acx + auraR);
      const ay0 = Math.max(0, acy - auraR);
      const ay1 = Math.min(ph - 1, acy + auraR);
      const indices = [];
      for (let y = ay0; y <= ay1; y++) {
        const bayerRow = (y & 3) * 4;
        const dy = (y - acy) / auraR;
        const dy2 = dy * dy;
        const rowOff = y * pw;
        for (let x = ax0; x <= ax1; x++) {
          const dx = (x - acx) / auraR;
          const f = 1.0 - (dx * dx + dy2);
          if (f > 0 && f * f * 0.72 > BAYER4[bayerRow + (x & 3)]) {
            indices.push(rowOff + x);
          }
        }
      }
      this._cachedAuraR = auraR;
      this._cachedAuraIdx = new Int32Array(indices);
      return this._cachedAuraIdx;
    }

    draw(timeSec, dt, sceneHint) {
      const pw = this.pw;
      const ph = this.ph;
      const buf = this.buf32;

      // 1. Blit pre-baked pixel sky, moon, mountains, pines & lake
      buf.set(this.staticBuf);

      // 2. Twinkling Pixel Stars
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        const tw = 0.5 + 0.5 * Math.sin(timeSec * s.speed + s.phase);
        if (tw < 0.22) {
          buf[s.y * pw + s.x] = COL.starDim;
        } else if (tw < 0.78 || !s.cross) {
          buf[s.y * pw + s.x] = s.warm ? COL.starWarm : COL.starMid;
        } else {
          buf[s.y * pw + s.x] = COL.starBright;
          this._setPx(buf, s.x - 1, s.y, COL.starMid);
          this._setPx(buf, s.x + 1, s.y, COL.starMid);
          this._setPx(buf, s.x, s.y - 1, COL.starMid);
          this._setPx(buf, s.x, s.y + 1, COL.starMid);
        }
      }

      // 3. Stepped Pixel Shooting Star
      if (!this.meteor && timeSec >= this.nextMeteor) {
        this.meteor = {
          x: Math.round(pw * (0.42 + Math.random() * 0.48)),
          y: Math.round(ph * (0.07 + Math.random() * 0.18)),
          vx: -(85 + Math.random() * 45),
          vy: 28 + Math.random() * 20,
          life: 0,
          maxLife: 0.65
        };
        this.nextMeteor = timeSec + 8.0 + Math.random() * 7.0;
      }
      if (this.meteor) {
        const m = this.meteor;
        m.life += dt;
        if (m.life >= m.maxLife) {
          this.meteor = null;
        } else {
          const hx = Math.round(m.x + m.vx * m.life);
          const hy = Math.round(m.y + m.vy * m.life);
          for (let step = 0; step < 6; step++) {
            const sx = Math.round(hx - m.vx * step * 0.018);
            const sy = Math.round(hy - m.vy * step * 0.018);
            this._setPx(buf, sx, sy, step === 0 ? COL.starBright : step < 3 ? COL.starMid : COL.starDim);
          }
        }
      }

      // 4. Drifting Pre-Baked Pixel Clouds
      for (let i = 0; i < this.clouds.length; i++) {
        const c = this.clouds[i];
        c.x += c.speed * dt;
        if (c.x - c.w > pw + 10) c.x = -c.w - 10;
        const cx = Math.round(c.x);
        const cy = c.y;
        const sp = c.sprite;
        for (let k = 0; k < sp.count; k++) {
          const px = cx + sp.dx[k];
          if (px < 0 || px >= pw) continue;
          const py = cy + sp.dy[k];
          if (py < 0 || py >= ph) continue;
          if (sp.isBottom[k] && ((px + py) & 1) === 1) continue;
          buf[py * pw + px] = sp.col[k];
        }
      }

      // 5. Rolling Pre-Masked Dithered Valley Mist
      for (let i = 0; i < this.mistPuffs.length; i++) {
        const mp = this.mistPuffs[i];
        mp.x += mp.speed * dt;
        if (mp.x - mp.rx > pw) mp.x = -mp.rx;
        if (mp.x + mp.rx < 0) mp.x = pw + mp.rx;
        const cx = Math.round(mp.x);
        const cy = mp.y;
        for (let k = 0; k < mp.count; k++) {
          const px = cx + mp.dx[k];
          if (px < 0 || px >= pw) continue;
          const py = cy + mp.dy[k];
          if (py < 0 || py >= ph) continue;
          if (mp.val[k] > BAYER4[((py & 3) * 4) + (px & 3)]) {
            const idx = py * pw + px;
            const dst = buf[idx];
            const nr = ((dst & 255) * 0.84 + 142 * 0.16) | 0;
            const ng = (((dst >> 8) & 255) * 0.84 + 178 * 0.16) | 0;
            const nb = (((dst >> 16) & 255) * 0.84 + 230 * 0.16) | 0;
            buf[idx] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
          }
        }
      }

      // 6. Cached Dithered Rose-Blossom Ambient Pixel Aura
      const bloomLevel = sceneHint ? sceneHint.bloom : 0.35;
      const auraR = Math.round(Math.min(pw, ph) * (0.34 + 0.06 * bloomLevel));
      const auraIdx = this._getAuraMask(auraR);
      for (let i = 0; i < auraIdx.length; i++) {
        const idx = auraIdx[i];
        const dst = buf[idx];
        const nr = ((dst & 255) * 0.87 + 224 * 0.13) | 0;
        const ng = (((dst >> 8) & 255) * 0.87 + 66 * 0.13) | 0;
        const nb = (((dst >> 16) & 255) * 0.87 + 138 * 0.13) | 0;
        buf[idx] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
      }

      // 7. Animated Pixel Moon Shimmer Bars & Water Drop Ripples
      const lakeRows = Math.max(2, this.lakeBot - this.lakeTop - 2);
      for (let r = 0; r < lakeRows; r += 2) {
        const y = this.lakeTop + 1 + r;
        const t = r / lakeRows;
        const barHalf = Math.max(
          1,
          Math.round(this.moonR * 1.15 * (1.0 - 0.55 * t) * (0.75 + 0.25 * Math.sin(timeSec * 2.4 + r * 1.3)))
        );
        const shift = Math.round(Math.sin(timeSec * 1.7 + r * 1.9) * 2.4);
        const bx = this.moonX + shift;
        for (let dx = -barHalf; dx <= barHalf; dx++) {
          if (((dx + r) & 3) === 2) continue;
          this._setPx(buf, bx + dx, y, Math.abs(dx) < barHalf * 0.45 ? COL.waterSpark1 : COL.waterSpark2);
        }
      }

      for (let i = 0; i < this.ripples.length; i++) {
        const rp = this.ripples[i];
        rp.age += dt;
        if (rp.age >= rp.period) {
          rp.age = 0;
          rp.x = Math.floor(Math.random() * pw);
          rp.y = this.lakeTop + 3 + Math.floor(Math.random() * Math.max(2, this.lakeBot - this.lakeTop - 5));
        }
        if (rp.age < 1.3) {
          const rx = Math.max(1, Math.round(rp.age * 7));
          const ry = Math.max(1, Math.round(rp.age * 2));
          for (let a = 0; a < 12; a++) {
            const ang = (TAU * a) / 12;
            const px = rp.x + Math.round(Math.cos(ang) * rx);
            const py = rp.y + Math.round(Math.sin(ang) * ry);
            if (py > this.lakeTop && py < this.lakeBot - 1) {
              this._setPx(buf, px, py, COL.waterRipple);
            }
          }
        }
      }

      // 8. Living Wind-Animated Pixel Meadow Grass & Pixel Wildflowers
      const globalGust = Math.sin(timeSec * 1.25) * 1.8 + Math.sin(timeSec * 2.4) * 0.8;
      for (let i = 0; i < this.grass.length; i++) {
        const g = this.grass[i];
        const wind = globalGust + Math.sin(timeSec * 1.65 + g.phase) * 1.2 + g.lean;
        const baseCol = g.front ? COL.grassFront : COL.grassBack;
        const invH2 = g.invH2;
        let tipX = g.x;
        let tipY = g.baseY;

        for (let s = 0; s <= g.h; s++) {
          const px = g.x + Math.round(wind * s * s * invH2);
          const py = g.baseY - s;
          tipX = px;
          tipY = py;
          if (px >= 0 && px < pw && py >= 0 && py < ph) {
            buf[py * pw + px] = s >= g.h - 1 && !g.front ? COL.grassTipLit : baseCol;
          }
        }

        if (g.flowerType > 0) {
          const petalCol =
            g.flowerType === 1
              ? COL.flowerPinkPetal
              : g.flowerType === 2
                ? COL.flowerCyanPetal
                : COL.flowerGoldPetal;
          const coreCol =
            g.flowerType === 1
              ? COL.flowerPinkCore
              : g.flowerType === 2
                ? COL.flowerCyanCore
                : COL.flowerGoldCore;
          this._setPx(buf, tipX, tipY - 1, coreCol);
          this._setPx(buf, tipX - 1, tipY - 1, petalCol);
          this._setPx(buf, tipX + 1, tipY - 1, petalCol);
          this._setPx(buf, tipX, tipY - 2, petalCol);
          this._setPx(buf, tipX, tipY, petalCol);
        }
      }

      // 9. Wind-Blown Tumbling Pixel Petals
      for (let i = 0; i < this.petals.length; i++) {
        const p = this.petals[i];
        p.u += p.vx * dt;
        p.v += p.vy * dt;
        if (p.u > 1.04) p.u = -0.04;
        if (p.v > 1.04) {
          p.v = -0.04;
          p.u = Math.random();
        }
        const x = Math.round(p.u * pw + Math.sin(timeSec * p.freq + p.phase) * 4);
        const y = Math.round(p.v * ph + Math.cos(timeSec * p.freq * 0.8 + p.phase) * 2);
        const frame = ((timeSec * 4 + i) | 0) % 3;
        this._setPx(buf, x, y, COL.petalLight);
        if (frame === 0) this._setPx(buf, x + 1, y, COL.petalMid);
        else if (frame === 1) this._setPx(buf, x, y + 1, COL.petalMid);
        else this._setPx(buf, x + 1, y + 1, COL.petalMid);
      }

      // 10. Blinking Pixel Fireflies
      for (let i = 0; i < this.fireflies.length; i++) {
        const f = this.fireflies[i];
        f.u += f.vx * dt;
        f.v += f.vy * dt;
        if (f.u < -0.04) f.u = 1.04;
        if (f.u > 1.04) f.u = -0.04;
        if (f.v < 0.14) {
          f.v = 0.97;
          f.u = Math.random();
        }

        const x = Math.round((f.u + Math.sin(timeSec * f.freq + f.phase) * f.ampX) * pw);
        const y = Math.round((f.v + Math.cos(timeSec * f.freq * 0.85 + f.phase) * f.ampY) * ph);
        const pulse = 0.5 + 0.5 * Math.sin(timeSec * f.blink + f.phase);

        const core = f.cyan ? COL.flyCyanCore : COL.flyGoldCore;
        const mid = f.cyan ? COL.flyCyanMid : COL.flyGoldMid;
        const outer = f.cyan ? COL.flyCyanOuter : COL.flyGoldOuter;

        if (pulse > 0.25) {
          this._setPx(buf, x, y, pulse > 0.55 ? core : mid);
        }
        if (pulse > 0.58) {
          this._setPx(buf, x - 1, y, mid);
          this._setPx(buf, x + 1, y, mid);
          this._setPx(buf, x, y - 1, mid);
          this._setPx(buf, x, y + 1, mid);
        }
        if (pulse > 0.82) {
          this._blendPx(buf, x - 1, y - 1, outer[0], outer[1], outer[2], 0.42);
          this._blendPx(buf, x + 1, y - 1, outer[0], outer[1], outer[2], 0.42);
          this._blendPx(buf, x - 1, y + 1, outer[0], outer[1], outer[2], 0.42);
          this._blendPx(buf, x + 1, y + 1, outer[0], outer[1], outer[2], 0.42);
          this._blendPx(buf, x - 2, y, outer[0], outer[1], outer[2], 0.35);
          this._blendPx(buf, x + 2, y, outer[0], outer[1], outer[2], 0.35);
          this._blendPx(buf, x, y - 2, outer[0], outer[1], outer[2], 0.35);
          this._blendPx(buf, x, y + 2, outer[0], outer[1], outer[2], 0.35);
        }
      }

      // 11. Click-to-Start Pixel Burst
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        const b = this.bursts[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          this.bursts.splice(i, 1);
          continue;
        }
        const q = b.life / b.maxLife;
        if (b.isRing) {
          const rad = Math.round(4 + Math.pow(q, 0.6) * Math.min(pw, ph) * 0.38);
          const steps = Math.max(16, rad * 3);
          const stepStride = q > 0.6 ? 2 : 1;
          for (let s = 0; s < steps; s += stepStride) {
            const ang = (TAU * s) / steps;
            this._setPx(
              buf,
              b.x + Math.round(Math.cos(ang) * rad),
              b.y + Math.round(Math.sin(ang) * rad),
              s % 2 === 0 ? COL.flowerPinkPetal : COL.flyGoldMid
            );
          }
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.vx *= 0.94;
          b.vy = b.vy * 0.94 - 5 * dt;
          const px = Math.round(b.x);
          const py = Math.round(b.y);
          const cCore = b.cyan ? COL.flyCyanCore : COL.flyGoldCore;
          const cMid = b.cyan ? COL.flyCyanMid : COL.flowerPinkPetal;
          this._setPx(buf, px, py, q < 0.5 ? cCore : cMid);
          if (q < 0.6) {
            this._setPx(buf, px + 1, py, cMid);
            this._setPx(buf, px, py + 1, cMid);
          }
        }
      }

      this.ctx.putImageData(this.imageData, 0, 0);
    }
  }

  global.BucetBackground = BackgroundRenderer;
})(typeof self !== "undefined" ? self : window);
