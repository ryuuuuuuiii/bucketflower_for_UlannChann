(function (global) {
  "use strict";

  const CFG = global.BucetConfig;
  const M = global.BucetMath;

  class Butterfly {
    constructor(spacing) {
      const half = CFG.BUTTERFLY_SPAN / 2;
      const step = (spacing * 0.75) / half;
      const foreA = [-12, 2, 22, 42, 58, 72];
      const foreR = [0.40, 0.74, 0.96, 1.08, 0.80, 0.0];
      const hindA = [-84, -70, -48, -28, -8, 6];
      const hindR = [0.0, 0.55, 0.80, 0.80, 0.66, 0.0];

      const wx = [];
      const wz = [];
      const wCol = [];

      for (let gz = -1.1; gz < 1.1; gz += step) {
        for (let gx = step * 0.5; gx < 1.1; gx += step) {
          const r = Math.hypot(gx, gz);
          const a = (Math.atan2(gz, gx) * 180) / Math.PI;
          const fLim = a <= foreA[0] || a >= foreA[5] ? 0 : M.interp1D(a, foreA, foreR);
          const hLim = a <= hindA[0] || a >= hindA[5] ? 0 : M.interp1D(a, hindA, hindR);
          const limit = Math.max(fLim, hLim);
          if (limit <= 0 || r >= limit) continue;

          const q = r / limit;
          const t1 = M.smoothstep(0.10, 0.62, q);
          let cr = CFG.MORPHO_LIGHT[0] + (CFG.MORPHO_BLUE[0] - CFG.MORPHO_LIGHT[0]) * t1;
          let cg = CFG.MORPHO_LIGHT[1] + (CFG.MORPHO_BLUE[1] - CFG.MORPHO_LIGHT[1]) * t1;
          let cb = CFG.MORPHO_LIGHT[2] + (CFG.MORPHO_BLUE[2] - CFG.MORPHO_LIGHT[2]) * t1;

          const t2 = M.smoothstep(0.80, 0.88, q);
          cr += (CFG.MORPHO_EDGE[0] - cr) * t2;
          cg += (CFG.MORPHO_EDGE[1] - cg) * t2;
          cb += (CFG.MORPHO_EDGE[2] - cb) * t2;

          if (Math.sin(a * 0.42) > 0.75) {
            const t3 = M.smoothstep(0.90, 0.93, q);
            cr += (230 - cr) * t3;
            cg += (240 - cg) * t3;
            cb += (255 - cb) * t3;
          }

          wx.push(gx * half);
          wz.push(gz * half);
          wCol.push(cr, cg, cb);
        }
      }

      this.wingCount = wx.length;
      this.wingX = new Float32Array(wx);
      this.wingZ = new Float32Array(wz);

      // Body + two antennae
      const bodyParts = [];
      const bodyPath = new Float32Array([
        0, 0, -0.52 * half,
        0, 0.02 * half, 0,
        0, 0.02 * half, 0.46 * half
      ]);
      const bodyRadii = [0.02, 0.06, 0.07, 0.10, 0.07, 0.05].map((v) => v * half);
      bodyParts.push(M.buildTube(bodyPath, bodyRadii, spacing * 0.6));

      for (let s = -1; s <= 1; s += 2) {
        const antPath = new Float32Array([
          0, 0.03 * half, 0.42 * half,
          s * 0.12 * half, 0.12 * half, 0.62 * half,
          s * 0.24 * half, 0.16 * half, 0.80 * half
        ]);
        bodyParts.push(M.buildTube(antPath, 0.012, spacing * 0.6));
      }

      let bodyN = 0;
      for (let i = 0; i < bodyParts.length; i++) bodyN += bodyParts[i].pos.length / 3;
      this.bodyCount = bodyN;
      this.bodyPos = new Float32Array(bodyN * 3);
      this.bodyNrm = new Float32Array(bodyN * 3);
      let bOff = 0;
      for (let i = 0; i < bodyParts.length; i++) {
        this.bodyPos.set(bodyParts[i].pos, bOff);
        this.bodyNrm.set(bodyParts[i].nrm, bOff);
        bOff += bodyParts[i].pos.length;
      }

      this.totalCount = this.wingCount * 2 + this.bodyCount;
      this.color = new Float32Array(this.totalCount * 3);
      this.color.set(wCol, 0);
      this.color.set(wCol, this.wingCount * 3);
      for (let i = 0; i < this.bodyCount; i++) {
        const idx = (this.wingCount * 2 + i) * 3;
        this.color[idx] = 92;
        this.color[idx + 1] = 70;
        this.color[idx + 2] = 62;
      }
      this.material = new Uint8Array(this.totalCount);
      this.material.fill(CFG.WING_M);

      // Preallocated pose buffers (zero per-frame allocations)
      this._outPos = new Float32Array(this.totalCount * 3);
      this._outNrm = new Float32Array(this.totalCount * 3);
      this._poseOut = { pos: this._outPos, nrm: this._outNrm };
    }

    static path(seconds) {
      const phase = (CFG.TAU * seconds) / CFG.LOOP_SECONDS;
      const early = CFG.INTRO_SECONDS > 0 ? Math.max(0.0, -seconds / CFG.INTRO_SECONDS) : 0.0;
      const orbit = phase - CFG.TAU * CFG.INTRO_TURNS * Math.pow(early, 1.6);
      const height = 2.15 + 0.28 * Math.sin(2 * phase + 0.6) + 0.10 * Math.sin(5 * phase);
      return [
        2.30 * Math.sin(orbit) - 5.0 * Math.pow(early, 7),
        height - 6.6 * Math.pow(early, 1.4),
        (1.9 + 0.5 * early) * Math.cos(orbit)
      ];
    }

    pose(seconds) {
      const phase = (CFG.TAU * seconds) / CFG.LOOP_SECONDS;
      const beat = Math.sin(CFG.BUTTERFLY_FLAPS * phase);
      const flap = ((24 + 40 * beat) * Math.PI) / 180;
      const c = Math.cos(flap);
      const s = Math.sin(flap);

      const pNext = Butterfly.path(seconds + 0.04);
      const pPrev = Butterfly.path(seconds - 0.04);
      const ahead = M.norm3([
        (pNext[0] - pPrev[0]) * 1.0,
        (pNext[1] - pPrev[1]) * 0.6,
        (pNext[2] - pPrev[2]) * 1.0
      ]);
      const side = M.norm3(M.cross3(-0.15, 1.0, 0.75, ahead[0], ahead[1], ahead[2]));
      const up = M.cross3(ahead[0], ahead[1], ahead[2], side[0], side[1], side[2]);

      const now = Butterfly.path(seconds);
      const wx = now[0];
      const wy = now[1] - 0.05 * beat;
      const wz = now[2];

      const outPos = this._outPos;
      const outNrm = this._outNrm;
      const wc = this.wingCount;

      // Right wing + Left wing
      const rNx = -s * side[0] + c * up[0];
      const rNy = -s * side[1] + c * up[1];
      const rNz = -s * side[2] + c * up[2];

      const lNx = s * side[0] + c * up[0];
      const lNy = s * side[1] + c * up[1];
      const lNz = s * side[2] + c * up[2];

      for (let i = 0; i < wc; i++) {
        const x = this.wingX[i];
        const z = this.wingZ[i];
        const lx = x * c;
        const ly = x * s;

        const r3 = i * 3;
        outPos[r3] = wx + lx * side[0] + ly * up[0] + z * ahead[0];
        outPos[r3 + 1] = wy + lx * side[1] + ly * up[1] + z * ahead[1];
        outPos[r3 + 2] = wz + lx * side[2] + ly * up[2] + z * ahead[2];
        outNrm[r3] = rNx;
        outNrm[r3 + 1] = rNy;
        outNrm[r3 + 2] = rNz;

        const l3 = (wc + i) * 3;
        outPos[l3] = wx - lx * side[0] + ly * up[0] + z * ahead[0];
        outPos[l3 + 1] = wy - lx * side[1] + ly * up[1] + z * ahead[1];
        outPos[l3 + 2] = wz - lx * side[2] + ly * up[2] + z * ahead[2];
        outNrm[l3] = lNx;
        outNrm[l3 + 1] = lNy;
        outNrm[l3 + 2] = lNz;
      }

      // Body
      const bBase = wc * 2;
      for (let i = 0; i < this.bodyCount; i++) {
        const b3 = i * 3;
        const o3 = (bBase + i) * 3;
        const bx = this.bodyPos[b3], by = this.bodyPos[b3 + 1], bz = this.bodyPos[b3 + 2];
        outPos[o3] = wx + bx * side[0] + by * up[0] + bz * ahead[0];
        outPos[o3 + 1] = wy + bx * side[1] + by * up[1] + bz * ahead[1];
        outPos[o3 + 2] = wz + bx * side[2] + by * up[2] + bz * ahead[2];

        const nx = this.bodyNrm[b3], ny = this.bodyNrm[b3 + 1], nz = this.bodyNrm[b3 + 2];
        outNrm[o3] = nx * side[0] + ny * up[0] + nz * ahead[0];
        outNrm[o3 + 1] = nx * side[1] + ny * up[1] + nz * ahead[1];
        outNrm[o3 + 2] = nx * side[2] + ny * up[2] + nz * ahead[2];
      }

      return this._poseOut;
    }
  }

  class Intro {
    constructor(width, height, arrive, weight, trailX, trailY, maxDots) {
      const rng = new M.PRNG(505);
      this.width = width;
      this.height = height;
      const total = arrive.length;
      this.arrive = new Float32Array(total);

      const scaleSpan = 0.98 - CFG.INTRO_FLIGHT;
      for (let i = 0; i < total; i++) {
        const jit = rng.uniform(-0.03, 0.03);
        this.arrive[i] = CFG.INTRO_FLIGHT + M.clamp(arrive[i] + jit, 0.0, 1.0) * scaleSpan;
      }

      const dots = Math.min(total, Math.floor(maxDots * Math.min(1.0, (1.2 * width) / CFG.REF_WIDTH)));
      // Reservoir-style weighted subsample without sorting 500k elements
      const stride = Math.max(1, Math.floor(total / (dots * 2.2)));
      const candidates = [];
      for (let i = 0; i < total; i += stride) {
        candidates.push({ idx: i, score: rng.random() / weight[i] });
      }
      candidates.sort((a, b) => a.score - b.score);
      const pickedCount = Math.min(dots, candidates.length);
      this.pick = new Int32Array(pickedCount);
      for (let i = 0; i < pickedCount; i++) this.pick[i] = candidates[i].idx;
      // Sort pick ascending so _gather binary search works cleanly
      this.pick.sort();

      this.dotCount = pickedCount;
      this.startX = new Float32Array(pickedCount);
      this.startY = new Float32Array(pickedCount);
      this.driftX = new Float32Array(pickedCount);
      this.driftY = new Float32Array(pickedCount);

      const trailLen = trailX.length;
      const trailMoments = new Float32Array(trailLen);
      for (let i = 0; i < trailLen; i++) trailMoments[i] = i / (trailLen - 1);

      const spreadPx = 0.022 * width;
      for (let i = 0; i < pickedCount; i++) {
        const launch = M.clamp(this.arrive[this.pick[i]] - CFG.INTRO_FLIGHT, 0, 1);
        this.startX[i] = M.interp1D(launch, trailMoments, trailX) + rng.normal(0, spreadPx);
        this.startY[i] = M.interp1D(launch, trailMoments, trailY) + rng.normal(0, spreadPx);
        this.driftX[i] = rng.normal(0, 0.10) * width;
        this.driftY[i] = rng.uniform(0.02, 0.16) * width;
      }

      // Reusable flying particle buffers
      this._flySlots = new Int32Array(pickedCount);
      this._flyProg = new Float32Array(pickedCount);
    }

    drawParticles(buf32, bufW, bufH, t, projectPickFn) {
      const invFlight = 1.0 / CFG.INTRO_FLIGHT;
      const dot = Math.max(1, Math.round((CFG.INTRO_DOT_SIZE * Math.min(bufW, bufH)) / CFG.REF_WIDTH));
      const maxX = bufW - dot;
      const maxY = bufH - dot;

      const flyingSlots = this._flySlots;
      const progresses = this._flyProg;
      let flyCount = 0;
      for (let i = 0; i < this.dotCount; i++) {
        const p = 1.0 + (t - this.arrive[this.pick[i]]) * invFlight;
        if (p > 0.0 && p < 1.0) {
          flyingSlots[flyCount] = i;
          progresses[flyCount] = p;
          flyCount++;
        }
      }
      if (flyCount === 0) return;

      const targets = projectPickFn(flyingSlots, flyCount, this.pick);
      const dustR = CFG.DUST_COLOR[0];
      const dustG = CFG.DUST_COLOR[1];
      const dustB = CFG.DUST_COLOR[2];

      for (let k = 0; k < flyCount; k++) {
        const slot = flyingSlots[k];
        const p = progresses[k];
        const ease = M.smoothstep(0.0, 1.0, p);
        const arc = Math.sin(Math.PI * p);

        const tx = targets.x[k];
        const ty = targets.y[k];
        const x = Math.round(this.startX[slot] * (1 - ease) + tx * ease + this.driftX[slot] * arc);
        const y = Math.round(this.startY[slot] * (1 - ease) + ty * ease + this.driftY[slot] * arc);
        if (x < 0 || y < 0 || x >= maxX || y >= maxY) continue;

        const dMix = 0.85 * Math.pow(1.0 - p, 1.5);
        const cr = M.clamp(Math.round(targets.r[k] + (dustR - targets.r[k]) * dMix), 0, 255);
        const cg = M.clamp(Math.round(targets.g[k] + (dustG - targets.g[k]) * dMix), 0, 255);
        const cb = M.clamp(Math.round(targets.b[k] + (dustB - targets.b[k]) * dMix), 0, 255);
        const packed = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;

        for (let dy = 0; dy < dot; dy++) {
          const rowOff = (y + dy) * bufW + x;
          for (let dx = 0; dx < dot; dx++) {
            buf32[rowOff + dx] = packed;
          }
        }
      }
    }
  }

  global.BucetButterfly = {
    Butterfly,
    Intro
  };
})(typeof self !== "undefined" ? self : window);
