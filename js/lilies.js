(function (global) {
  "use strict";

  const CFG = global.BucetConfig;
  const M = global.BucetMath;

  class Lilies {
    constructor(axes, spins, sizes, offsets, spacing) {
      this.STEPS = 320;
      this.count = axes.length;
      const rng = new M.PRNG(602);

      this.frames = new Float32Array(this.count * 9);
      this.origins = new Float32Array(this.count * 3);
      this.size = new Float32Array(sizes);
      this.offset = new Float32Array(offsets);

      const dc = CFG.DOME_CENTER;
      for (let i = 0; i < this.count; i++) {
        const a = axes[i];
        this.frames.set(M.flowerFrame(a, spins[i]), i * 9);
        this.origins[i * 3] = dc[0] + a[0] * 1.80;
        this.origins[i * 3 + 1] = dc[1] + a[1] * 1.80;
        this.origins[i * 3 + 2] = dc[2] + a[2] * 1.80;
      }

      const lilyBlocks = [];
      this.chunks = [];
      let start = 0;

      for (let lily = 0; lily < this.count; lily++) {
        const axis = axes[lily];
        const subParts = [];
        for (let k = 0; k < 6; k++) {
          const wavePhase = rng.uniform(0, CFG.TAU);
          subParts.push(this._petal(lily, k, rng, spacing, wavePhase));
          subParts.push(this._dew(lily, k, rng, spacing, wavePhase));
        }

        let n = 0;
        for (let p = 0; p < subParts.length; p++) n += subParts[p].count;

        const bLily = new Uint8Array(n);
        const bRow = new Uint8Array(n);
        const bStep = new Int16Array(n);
        const bPhi = new Float32Array(n);
        const bAcross = new Float32Array(n);
        const bLift = new Float32Array(n);
        const bTiltV = new Float32Array(n);
        const bTiltS = new Float32Array(n);
        const bCol = new Float32Array(n * 3);
        const bMat = new Uint8Array(n);
        const bOrd = new Float32Array(n);

        let off = 0;
        for (let p = 0; p < subParts.length; p++) {
          const sp = subParts[p];
          bLily.set(sp.lily, off);
          bRow.set(sp.row, off);
          bStep.set(sp.step, off);
          bPhi.set(sp.phi, off);
          bAcross.set(sp.across, off);
          bLift.set(sp.lift, off);
          bTiltV.set(sp.tiltV, off);
          bTiltS.set(sp.tiltS, off);
          bCol.set(sp.color, off * 3);
          bMat.set(sp.material, off);
          bOrd.set(sp.order, off);
          off += sp.count;
        }

        const rank = M.stableOrderRank(bOrd, n);

        const sBlock = {
          count: n,
          lily: new Uint8Array(n),
          row: new Uint8Array(n),
          step: new Int16Array(n),
          phi: new Float32Array(n),
          across: new Float32Array(n),
          lift: new Float32Array(n),
          tiltV: new Float32Array(n),
          tiltS: new Float32Array(n),
          color: new Float32Array(n * 3),
          material: new Uint8Array(n)
        };

        for (let i = 0; i < n; i++) {
          const r = rank[i];
          sBlock.lily[i] = bLily[r];
          sBlock.row[i] = bRow[r];
          sBlock.step[i] = bStep[r];
          sBlock.phi[i] = bPhi[r];
          sBlock.across[i] = bAcross[r];
          sBlock.lift[i] = bLift[r];
          sBlock.tiltV[i] = bTiltV[r];
          sBlock.tiltS[i] = bTiltS[r];
          sBlock.color[i * 3] = bCol[r * 3];
          sBlock.color[i * 3 + 1] = bCol[r * 3 + 1];
          sBlock.color[i * 3 + 2] = bCol[r * 3 + 2];
          sBlock.material[i] = bMat[r];
        }

        lilyBlocks.push(sBlock);
        const ox = this.origins[lily * 3];
        const oy = this.origins[lily * 3 + 1];
        const oz = this.origins[lily * 3 + 2];
        this.chunks.push({
          start,
          count: n,
          center: [ox + axis[0] * 0.45, oy + axis[1] * 0.45, oz + axis[2] * 0.45],
          radius: 1.30,
          axis: [axis[0], axis[1], axis[2]],
          hidden: -0.75,
          lily
        });
        start += n;
      }

      this.petals = start;
      this.lily = new Uint8Array(this.petals);
      this.curveKey = new Uint16Array(this.petals);
      this.cosPhi = new Float32Array(this.petals);
      this.sinPhi = new Float32Array(this.petals);
      this.across = new Float32Array(this.petals);
      this.lift = new Float32Array(this.petals);
      this.tiltV = new Float32Array(this.petals);
      this.tiltS = new Float32Array(this.petals);

      const petalCol = new Float32Array(this.petals * 3);
      const petalMat = new Uint8Array(this.petals);
      const curveStride = this.STEPS + 1;

      let pOff = 0;
      for (let b = 0; b < lilyBlocks.length; b++) {
        const blk = lilyBlocks[b];
        this.lily.set(blk.lily, pOff);
        for (let i = 0; i < blk.count; i++) {
          this.curveKey[pOff + i] = blk.row[i] * curveStride + blk.step[i];
          this.cosPhi[pOff + i] = Math.cos(blk.phi[i]);
          this.sinPhi[pOff + i] = Math.sin(blk.phi[i]);
        }
        this.across.set(blk.across, pOff);
        this.lift.set(blk.lift, pOff);
        this.tiltV.set(blk.tiltV, pOff);
        this.tiltS.set(blk.tiltS, pOff);
        petalCol.set(blk.color, pOff * 3);
        petalMat.set(blk.material, pOff);
        pOff += blk.count;
      }

      // Build shared stamen template
      const st = this._buildStamens(spacing * 1.35);
      this.stamenPos = st.pos;
      this.stamenNrm = st.nrm;
      this.stamenCount = st.pos.length / 3;

      for (let lily = 0; lily < this.count; lily++) {
        const axis = axes[lily];
        const ox = this.origins[lily * 3];
        const oy = this.origins[lily * 3 + 1];
        const oz = this.origins[lily * 3 + 2];
        this.chunks.push({
          start,
          count: this.stamenCount,
          center: [ox + axis[0] * 0.45, oy + axis[1] * 0.45, oz + axis[2] * 0.45],
          radius: 0.70,
          axis: [axis[0], axis[1], axis[2]],
          hidden: -0.75,
          lily
        });
        start += this.stamenCount;
      }

      const total = this.petals + this.count * this.stamenCount;
      this.color = new Float32Array(total * 3);
      this.material = new Uint8Array(total);
      this.owner = new Uint8Array(total);

      this.color.set(petalCol, 0);
      this.material.set(petalMat, 0);
      this.owner.set(this.lily, 0);

      for (let lily = 0; lily < this.count; lily++) {
        const base = this.petals + lily * this.stamenCount;
        this.color.set(st.color, base * 3);
        this.material.set(st.material, base);
        this.owner.fill(lily, base, base + this.stamenCount);
      }

      // Precompute closed & opened curve angle tables
      const knots = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
      const closedDeg = [24, 14, 4, -4, -10, -15];
      const open0Deg = [22, 38, 56, 76, 108, 158];
      const open1Deg = [26, 43, 64, 88, 124, 176];
      this.closedTable = new Float32Array(this.STEPS + 1);
      this.open0Table = new Float32Array(this.STEPS + 1);
      this.open1Table = new Float32Array(this.STEPS + 1);
      for (let i = 0; i <= this.STEPS; i++) {
        const s = i / this.STEPS;
        this.closedTable[i] = M.interp1D(s, knots, closedDeg);
        this.open0Table[i] = M.interp1D(s, knots, open0Deg);
        this.open1Table[i] = M.interp1D(s, knots, open1Deg);
      }

      // Reusable per-frame buffers (zero per-frame allocations)
      const curveSize = this.count * 2 * (this.STEPS + 1);
      this._sinT = new Float32Array(curveSize);
      this._cosT = new Float32Array(curveSize);
      this._rArr = new Float32Array(curveSize);
      this._hArr = new Float32Array(curveSize);
      this._curvesOut = { sin: this._sinT, cos: this._cosT, r: this._rArr, h: this._hArr, bloom: null };
      this._rf = new Float32Array(this.count * 9);
      this._ro = new Float32Array(this.count * 3);
      this._prepOut = { rf: this._rf, ro: this._ro };
    }

    _surface(s, v, width, wavePhase) {
      const base = Math.sin(Math.PI * Math.pow(0.07 + 0.93 * s, 0.95));
      const shape = Math.pow(Math.max(base, 0.0), 0.80);
      const signV = v > 0 ? 1 : v < 0 ? -1 : 0;
      const absV = Math.abs(v);
      const wave = 17 * s + wavePhase + 1.2 * signV;
      let lift = ((0.17 * v * v - 0.055 * Math.exp(-Math.pow(v / 0.16, 2))) * shape * width) / 0.29;
      lift += 0.050 * Math.sin(wave) * Math.pow(absV, 2.5) * shape;
      const tiltV = -(
        0.80 * v +
        0.55 * signV * Math.exp(-Math.pow((absV - 0.12) / 0.14, 2)) +
        0.10 * Math.sin(v * 30.0) * (1 - v * v)
      );
      const tiltS = -0.48 * Math.cos(wave) * Math.pow(absV, 2.5);
      return [shape, lift, tiltV, tiltS];
    }

    _petalColor(s, v) {
      const signV = v > 0 ? 1 : v < 0 ? -1 : 0;
      const absV = Math.abs(v);
      const edge = 0.80 + 0.06 * Math.sin(23 * s + 2.0 * signV) - 0.22 * M.smoothstep(0.55, 1.0, s);
      const blush = M.smoothstep(edge + 0.14, edge - 0.40, absV) * (0.25 + 0.75 * M.smoothstep(1.04, 0.62, s));

      let r = CFG.LILY_WHITE[0] + (CFG.LILY_PINK[0] - CFG.LILY_WHITE[0]) * blush;
      let g = CFG.LILY_WHITE[1] + (CFG.LILY_PINK[1] - CFG.LILY_WHITE[1]) * blush;
      let b = CFG.LILY_WHITE[2] + (CFG.LILY_PINK[2] - CFG.LILY_WHITE[2]) * blush;

      const heart = 0.80 * Math.exp(-Math.pow(v / (0.46 - 0.22 * s), 2)) * M.smoothstep(1.02, 0.50, s);
      r += (CFG.LILY_DEEP[0] - r) * heart;
      g += (CFG.LILY_DEEP[1] - g) * heart;
      b += (CFG.LILY_DEEP[2] - b) * heart;

      const vein = 0.5 + 0.5 * Math.cos(v * 30.0 * (1.0 - 0.15 * s));
      const vMix = 0.20 * vein * vein * vein * blush;
      r += (CFG.LILY_DEEP[0] - r) * vMix;
      g += (CFG.LILY_DEEP[1] - g) * vMix;
      b += (CFG.LILY_DEEP[2] - b) * vMix;

      const rib = 0.28 * Math.exp(-Math.pow(v / 0.055, 2)) * M.smoothstep(0.95, 0.60, s);
      r += (CFG.LILY_WHITE[0] - r) * rib;
      g += (CFG.LILY_WHITE[1] - g) * rib;
      b += (CFG.LILY_WHITE[2] - b) * rib;

      const wThroat = 0.55 * M.smoothstep(0.26, 0.10, s);
      r += (CFG.LILY_WHITE[0] - r) * wThroat;
      g += (CFG.LILY_WHITE[1] - g) * wThroat;
      b += (CFG.LILY_WHITE[2] - b) * wThroat;

      const nectar = M.smoothstep(0.30, 0.12, s) * Math.exp(-Math.pow(v / 0.30, 2));
      r += (CFG.LILY_THROAT[0] - r) * nectar;
      g += (CFG.LILY_THROAT[1] - g) * nectar;
      b += (CFG.LILY_THROAT[2] - b) * nectar;

      const baseShade = 0.60 + 0.40 * M.smoothstep(0.0, 0.20, s);
      return [r * baseShade, g * baseShade, b * baseShade];
    }

    _petal(lily, k, rng, spacing, wavePhase) {
      const kind = k % 2;
      const width = kind ? CFG.SEPAL_WIDTH : CFG.PETAL_WIDTH;
      const ns = Math.floor(CFG.LILY_LENGTH / spacing);
      const nv = Math.max(7, Math.floor((2 * width) / spacing));
      const n = ns * nv;
      const order = M.spreadOrder(ns, nv);

      const freckles = kind ? 30 : 46;
      const fs = new Float32Array(freckles);
      const fv = new Float32Array(freckles);
      const fSize = new Float32Array(freckles);
      for (let f = 0; f < freckles; f++) {
        fs[f] = 0.16 + 0.48 * Math.pow(rng.random(), 0.9);
        fv[f] = rng.uniform(-0.70, 0.70);
        fSize[f] = rng.uniform(0.010, 0.018);
      }

      const step = new Int16Array(n);
      const across = new Float32Array(n);
      const liftArr = new Float32Array(n);
      const tiltVArr = new Float32Array(n);
      const tiltSArr = new Float32Array(n);
      const color = new Float32Array(n * 3);

      let idx = 0;
      for (let is = 0; is < ns; is++) {
        const s = is / (ns - 1);
        const stp = Math.round(s * this.STEPS);
        for (let iv = 0; iv < nv; iv++) {
          const v = -1 + (2 * iv) / (nv - 1);
          const surf = this._surface(s, v, width, wavePhase);
          const shape = surf[0];
          let lift = surf[1];
          let tv = surf[2];
          let ts = surf[3];
          const col = this._petalColor(s, v);

          let peak = 0;
          let bestF = 0;
          let bestDs = 0;
          let bestDv = 0;
          for (let f = 0; f < freckles; f++) {
            const ds = ((s - fs[f]) * CFG.LILY_LENGTH) / 1.5;
            const dv = (v - fv[f]) * width;
            const sz = fSize[f];
            const d2 = (ds * ds + dv * dv) / (sz * sz);
            if (d2 < 9.0) {
              const bump = Math.exp(-d2);
              if (bump > peak) {
                peak = bump;
                bestF = f;
                bestDs = ds;
                bestDv = dv;
              }
            }
          }

          if (peak > 0.005) {
            const sz = fSize[bestF];
            lift += 0.014 * peak;
            tv += (0.9 * peak * bestDv) / sz;
            ts += (0.9 * peak * bestDs) / sz;
            const spotMix = 0.92 * Math.min(1.25 * peak, 1.0);
            col[0] += (CFG.LILY_SPOT[0] - col[0]) * spotMix;
            col[1] += (CFG.LILY_SPOT[1] - col[1]) * spotMix;
            col[2] += (CFG.LILY_SPOT[2] - col[2]) * spotMix;
          }

          step[idx] = stp;
          across[idx] = v * shape * width;
          liftArr[idx] = lift;
          tiltVArr[idx] = tv;
          tiltSArr[idx] = ts;
          color[idx * 3] = col[0];
          color[idx * 3 + 1] = col[1];
          color[idx * 3 + 2] = col[2];
          idx++;
        }
      }

      return this._packFields(lily, k, n, step, across, liftArr, tiltVArr, tiltSArr, color, CFG.LILY_M, order);
    }

    _dew(lily, k, rng, spacing, wavePhase) {
      const width = k % 2 ? CFG.SEPAL_WIDTH : CFG.PETAL_WIDTH;
      const gn = Math.max(5, Math.floor((2 * 0.034) / (spacing * 0.8)));
      const discA = [];
      const discB = [];
      for (let ia = 0; ia < gn; ia++) {
        const a = -1 + (2 * ia) / (gn - 1);
        for (let ib = 0; ib < gn; ib++) {
          const b = -1 + (2 * ib) / (gn - 1);
          if (a * a + b * b <= 1.0) {
            discA.push(a);
            discB.push(b);
          }
        }
      }

      const perDrop = discA.length;
      const n = CFG.DEW_PER_PETAL * perDrop;
      const step = new Int16Array(n);
      const across = new Float32Array(n);
      const liftArr = new Float32Array(n);
      const tiltVArr = new Float32Array(n);
      const tiltSArr = new Float32Array(n);
      const color = new Float32Array(n * 3);
      const order = new Float32Array(n);

      let idx = 0;
      for (let d = 0; d < CFG.DEW_PER_PETAL; d++) {
        const atS = rng.uniform(0.34, 0.90);
        const atV = rng.uniform(-0.75, 0.75);
        const rad = rng.uniform(0.016, 0.034);
        const surf = this._surface(atS, atV, width, wavePhase);
        const baseCol = this._petalColor(atS, atV);

        for (let p = 0; p < perDrop; p++) {
          const a = discA[p];
          const b = discB[p];
          const s = M.clamp(atS + (a * rad) / CFG.LILY_LENGTH, 0, 1);
          const dome = Math.sqrt(Math.max(1.0 - a * a - b * b, 0.0));
          const hl = 0.12 + 0.50 * M.smoothstep(0.2, 1.0, -a);
          const mult = 0.74 + 0.26 * dome;

          step[idx] = Math.round(s * this.STEPS);
          across[idx] = atV * surf[0] * width + b * rad;
          liftArr[idx] = surf[1] + 0.008 + 0.75 * rad * dome;
          tiltVArr[idx] = 1.1 * b;
          tiltSArr[idx] = 1.1 * a;
          color[idx * 3] = (baseCol[0] + (255 - baseCol[0]) * hl) * mult;
          color[idx * 3 + 1] = (baseCol[1] + (250 - baseCol[1]) * hl) * mult;
          color[idx * 3 + 2] = (baseCol[2] + (255 - baseCol[2]) * hl) * mult;
          order[idx] = idx / n;
          idx++;
        }
      }

      return this._packFields(lily, k, n, step, across, liftArr, tiltVArr, tiltSArr, color, CFG.DEW_M, order);
    }

    _packFields(lily, k, n, step, across, lift, tiltV, tiltS, color, material, order) {
      const lilyArr = new Uint8Array(n);
      lilyArr.fill(lily);
      const rowArr = new Uint8Array(n);
      rowArr.fill(lily * 2 + (k % 2));
      const phiArr = new Float32Array(n);
      phiArr.fill((CFG.TAU * k) / 6);
      const matArr = new Uint8Array(n);
      matArr.fill(material);
      return {
        count: n,
        lily: lilyArr,
        row: rowArr,
        step,
        phi: phiArr,
        across,
        lift,
        tiltV,
        tiltS,
        color,
        material: matArr,
        order
      };
    }

    _buildStamens(spacing) {
      const points = new M.PointsBuilder();
      for (let k = 0; k < 7; k++) {
        const angle = (CFG.TAU * (k + 0.5)) / 6;
        const isPistil = k === 6;
        const ox = Math.cos(angle);
        const oz = Math.sin(angle);
        const reach = isPistil ? 0.90 : 0.72;
        const spread = isPistil ? 0.14 : 0.46;

        const path = M.bezier3(
          [
            [0, 0.05, 0],
            [ox * 0.17 * spread, reach * 0.4, oz * 0.17 * spread],
            [ox * 0.38 * spread, reach * 0.8, oz * 0.38 * spread],
            [ox * spread, reach, oz * spread]
          ],
          24
        );
        const radius = isPistil ? [0.022, 0.018, 0.020] : [0.018, 0.013, 0.009];
        const tb = M.buildTube(path, radius, spacing * 0.8);
        points.add(tb.pos, tb.nrm, CFG.FILAMENT_COLOR, CFG.STAMEN_M, null, tb.rows, tb.cols);

        const tipX = path[23 * 3];
        const tipY = path[23 * 3 + 1];
        const tipZ = path[23 * 3 + 2];

        if (isPistil) {
          const rng = new M.PRNG(202);
          const nBall = 650;
          const bPos = new Float32Array(nBall * 3);
          const bNrm = new Float32Array(nBall * 3);
          for (let i = 0; i < nBall; i++) {
            const b = M.norm3([rng.normal(), rng.normal(), rng.normal()]);
            const lobes = 1.0 + 0.22 * Math.cos(3 * Math.atan2(b[2], b[0]));
            const i3 = i * 3;
            bNrm[i3] = b[0]; bNrm[i3 + 1] = b[1]; bNrm[i3 + 2] = b[2];
            bPos[i3] = tipX + b[0] * 0.058 * lobes;
            bPos[i3 + 1] = tipY + b[1] * 0.035 * lobes;
            bPos[i3 + 2] = tipZ + b[2] * 0.058 * lobes;
          }
          points.add(bPos, bNrm, CFG.STIGMA_COLOR, CFG.STAMEN_M);
        } else {
          // tangent = cross(up, out) = [oz, 0, -ox]
          const tx = oz, tz = -ox;
          const bar = new Float32Array(14 * 3);
          for (let i = 0; i < 14; i++) {
            const along = -1 + (2 * i) / 13;
            bar[i * 3] = tipX + 0.100 * along * tx;
            bar[i * 3 + 1] = tipY - 0.030 * along * along;
            bar[i * 3 + 2] = tipZ + 0.100 * along * tz;
          }
          const anther = M.buildTube(bar, [0.016, 0.036, 0.040, 0.036, 0.016], spacing * 0.7);
          points.add(anther.pos, anther.nrm, CFG.ANTHER_COLOR, CFG.STAMEN_M, null, anther.rows, anther.cols);
        }
      }
      points.close();
      return points.build();
    }

    computeCurves(bloom) {
      const cols = this.STEPS + 1;
      const sinT = this._sinT;
      const cosT = this._cosT;
      const rArr = this._rArr;
      const hArr = this._hArr;
      const stepLen = CFG.LILY_LENGTH / this.STEPS;
      const degToRad = Math.PI / 180;

      for (let lily = 0; lily < this.count; lily++) {
        const bl = bloom[lily];
        for (let kind = 0; kind < 2; kind++) {
          const openTbl = kind === 0 ? this.open0Table : this.open1Table;
          const rowOff = (lily * 2 + kind) * cols;
          let cumSin = 0;
          let cumCos = 0;
          for (let i = 0; i < cols; i++) {
            const cl = this.closedTable[i];
            const theta = (cl + (openTbl[i] - cl) * bl) * degToRad;
            const sn = Math.sin(theta);
            const cs = Math.cos(theta);
            cumSin += sn;
            cumCos += cs;
            const idx = rowOff + i;
            sinT[idx] = sn;
            cosT[idx] = cs;
            rArr[idx] = Math.max(0.05 + cumSin * stepLen, 0.01);
            hArr[idx] = cumCos * stepLen;
          }
        }
      }
      this._curvesOut.bloom = bloom;
      return this._curvesOut;
    }

    // Pre-rotates lily frames & origins by camera turn matrix for O(1) lookup per point
    prepareFrames(turn) {
      const rf = this._rf;
      const ro = this._ro;
      for (let l = 0; l < this.count; l++) {
        const fOff = l * 9;
        for (let row = 0; row < 3; row++) {
          const r3 = fOff + row * 3;
          const fx = this.frames[r3], fy = this.frames[r3 + 1], fz = this.frames[r3 + 2];
          rf[r3] = fx * turn[0] + fy * turn[3] + fz * turn[6];
          rf[r3 + 1] = fx * turn[1] + fy * turn[4] + fz * turn[7];
          rf[r3 + 2] = fx * turn[2] + fy * turn[5] + fz * turn[8];
        }
        const o3 = l * 3;
        const ox = this.origins[o3], oy = this.origins[o3 + 1], oz = this.origins[o3 + 2];
        ro[o3] = ox * turn[0] + oy * turn[3] + oz * turn[6];
        ro[o3 + 1] = ox * turn[1] + oy * turn[4] + oz * turn[7];
        ro[o3 + 2] = ox * turn[2] + oy * turn[5] + oz * turn[8];
      }
      return this._prepOut;
    }
  }

  global.BucetLilies = Lilies;
})(typeof self !== "undefined" ? self : window);
