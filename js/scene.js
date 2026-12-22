(function (global) {
  "use strict";

  const CFG = global.BucetConfig;
  const M = global.BucetMath;
  const G = global.BucetGeometry;
  const Lilies = global.BucetLilies;
  const { Butterfly, Intro } = global.BucetButterfly;

  class Scene {
    constructor(width, height, cellW, cellH) {
      this.width = width;
      this.height = height;
      this.cellW = cellW;
      this.cellH = cellH;
      this.cols = Math.ceil(width / cellW);
      this.rows = Math.ceil(height / cellH);
      this.cx = width / 2;
      this.cy = height / 2;

      const unitScale = Math.min(width / CFG.VIEW_WIDTH, height / CFG.VIEW_HEIGHT);
      this.focal = unitScale * CFG.CAMERA_DISTANCE;

      const coarse = ((0.80 * cellW) / this.focal) * CFG.CAMERA_DISTANCE;
      const spacing = coarse / CFG.DETAIL_ZOOM_FACTOR;

      const arr = CFG.ARRANGEMENT;
      const points = new M.PointsBuilder();
      G.buildPaper(points, spacing * CFG.PAPER_GRAIN);
      G.buildRibbon(points, coarse / 1.5);
      G.buildLeaves(points, spacing, arr.roseDirs, arr.leaves);
      const kept = G.roseVisibility(spacing * 1.1);
      for (let i = 0; i < arr.roseDirs.length; i++) {
        const cream = arr.roseCreams[i];
        const light = cream ? CFG.ROSE_CREAM : CFG.ROSE_PINK;
        const dark = cream ? CFG.ROSE_CREAM_DARK : CFG.ROSE_PINK_DARK;
        G.buildRose(
          points,
          arr.roseDirs[i],
          light,
          dark,
          arr.roseSpins[i],
          spacing * 1.1,
          arr.lilyDirs,
          kept
        );
      }

      const built = points.build();
      this.pos = built.pos;
      this.nrm = built.nrm;
      this.fixed = this.pos.length / 3;

      this.lilies = new Lilies(arr.lilyDirs, arr.lilySpins, arr.lilySizes, arr.lilyOffsets, spacing);
      this.butterfly = CFG.BUTTERFLY ? new Butterfly(coarse / 2.0) : null;

      const lilyCountPts = this.lilies.color.length / 3;
      const flyCountPts = this.butterfly ? this.butterfly.totalCount : 0;
      const totalPts = this.fixed + lilyCountPts + flyCountPts;

      this.petalEnd = this.fixed + this.lilies.petals;
      this.bouquet = this.fixed + lilyCountPts;
      this.totalPoints = totalPts;

      this.color = new Float32Array(totalPts * 3);
      this.material = new Uint8Array(totalPts);

      this.color.set(built.color, 0);
      this.color.set(this.lilies.color, this.fixed * 3);
      if (this.butterfly) this.color.set(this.butterfly.color, this.bouquet * 3);

      this.material.set(built.material, 0);
      this.material.set(this.lilies.material, this.fixed);
      if (this.butterfly) this.material.set(this.butterfly.material, this.bouquet);

      const allChunks = built.chunks.slice();
      for (let i = 0; i < this.lilies.chunks.length; i++) {
        const c = this.lilies.chunks[i];
        allChunks.push({
          start: this.fixed + c.start,
          count: c.count,
          center: c.center,
          radius: c.radius,
          axis: c.axis,
          hidden: c.hidden,
          lily: c.lily
        });
      }

      this.numChunks = allChunks.length;
      this.chunkStart = new Int32Array(this.numChunks);
      this.chunkCount = new Int32Array(this.numChunks);
      this.chunkCenter = new Float32Array(this.numChunks * 3);
      this.chunkAxis = new Float32Array(this.numChunks * 3);
      this.chunkRadius = new Float32Array(this.numChunks);
      this.chunkHidden = new Float32Array(this.numChunks);
      this.chunkPaper = new Uint8Array(this.numChunks);
      this.chunkLily = new Int8Array(this.numChunks);

      for (let i = 0; i < this.numChunks; i++) {
        const c = allChunks[i];
        this.chunkStart[i] = c.start;
        this.chunkCount[i] = c.count;
        this.chunkCenter[i * 3] = c.center[0];
        this.chunkCenter[i * 3 + 1] = c.center[1];
        this.chunkCenter[i * 3 + 2] = c.center[2];
        this.chunkAxis[i * 3] = c.axis[0];
        this.chunkAxis[i * 3 + 1] = c.axis[1];
        this.chunkAxis[i * 3 + 2] = c.axis[2];
        this.chunkRadius[i] = c.radius;
        this.chunkHidden[i] = c.hidden;
        this.chunkPaper[i] = this.material[c.start] === CFG.PAPER_M ? 1 : 0;
        this.chunkLily[i] = c.lily !== undefined ? c.lily : -1;
      }

      this.detail = 1.0;
      const hl = CFG.CLOSEUP_LILY;
      this.hero = [
        this.lilies.origins[hl * 3] + this.lilies.frames[hl * 9 + 3] * 0.45,
        this.lilies.origins[hl * 3 + 1] + this.lilies.frames[hl * 9 + 4] * 0.45,
        this.lilies.origins[hl * 3 + 2] + this.lilies.frames[hl * 9 + 5] * 0.45
      ];

      // Build intro plan before releasing duplicate lily arrays
      const plan = this._introPlan();
      const trail = this._buildTrail();
      const refSpan = Math.min(width, height);
      this.intro = new Intro(refSpan, height, plan.arrive, plan.weight, trail.x, trail.y, CFG.INTRO_DOTS);

      // Free duplicate temporary arrays (~2.8 MB saved immediately)
      this.lilies.color = null;
      this.lilies.material = null;
      this.lilies.owner = null;
      if (this.butterfly) {
        this.butterfly.color = null;
        this.butterfly.material = null;
      }

      const totalCells = this.rows * this.cols;
      this.nearBuf = new Float32Array(totalCells);
      this.nearCopy = new Float32Array(totalCells);
      this.cellColBuf = new Float32Array(totalCells * 3);
      this.cellCntBuf = new Int32Array(totalCells);
      this.sparkleBuf = new Float32Array(totalCells);
      this.cellMatBuf = new Uint8Array(totalCells);

      // Right-sized visible-point buffers (~11 MB saved, auto-grows safely if ever needed)
      const initCap = Math.min(totalPts + 64, 240000);
      this.visCap = initCap;
      this.visIds = new Int32Array(initCap);
      this.projPos = new Float32Array(initCap * 3);
      this.projCell = new Int32Array(initCap);
      this.projDepth = new Float32Array(initCap);

      // Zero-allocation reusable per-frame scratch buffers
      this._turn = new Float32Array(9);
      this._bloomBuf = new Float32Array(this.lilies.count);
      this._tmpP = new Float32Array(3);
      this._flyPos = this.butterfly ? new Float32Array(this.butterfly.totalCount * 3) : null;
      this._flyNrm = this.butterfly ? new Float32Array(this.butterfly.totalCount * 3) : null;

      const dotCap = this.intro.dotCount;
      this._dotX = new Float32Array(dotCap);
      this._dotY = new Float32Array(dotCap);
      this._dotR = new Float32Array(dotCap);
      this._dotG = new Float32Array(dotCap);
      this._dotB = new Float32Array(dotCap);
      this._dotOut = { x: this._dotX, y: this._dotY, r: this._dotR, g: this._dotG, b: this._dotB };
      this._renderOut = {
        color: this.cellColBuf,
        material: this.cellMatBuf,
        angleDeg: 30,
        bloom: 0,
        zoom: 1,
        forming: true,
        t: 0,
        projectPickFn: null
      };
    }

    _growVisBuffers() {
      const nextCap = Math.min(this.totalPoints + 64, Math.round(this.visCap * 1.5) + 8192);
      if (nextCap <= this.visCap) return;
      const nIds = new Int32Array(nextCap);
      const nPos = new Float32Array(nextCap * 3);
      const nCell = new Int32Array(nextCap);
      const nDepth = new Float32Array(nextCap);
      nIds.set(this.visIds);
      nPos.set(this.projPos);
      nCell.set(this.projCell);
      nDepth.set(this.projDepth);
      this.visIds = nIds;
      this.projPos = nPos;
      this.projCell = nCell;
      this.projDepth = nDepth;
      this.visCap = nextCap;
    }

    _buildTrail() {
      const tilt = (CFG.CAMERA_TILT * Math.PI) / 180;
      const sinT = Math.sin(tilt);
      const cosT = Math.cos(tilt);
      const steps = 240;
      const tx = new Float32Array(steps);
      const ty = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const p = Butterfly.path((t - 1.0) * CFG.INTRO_SECONDS);
        const zoom = this.focal / (CFG.CAMERA_DISTANCE - p[1] * sinT - p[2] * cosT);
        const lifted = p[1] * cosT - p[2] * sinT + CFG.CENTER_HEIGHT;
        tx[i] = this.cx + zoom * p[0];
        ty[i] = this.cy - zoom * lifted;
      }
      return { x: tx, y: ty };
    }

    _introPlan() {
      const n = this.bouquet;
      const arrive = new Float32Array(n);
      const weight = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const y = i < this.fixed
          ? this.pos[i * 3 + 1]
          : this.lilies.origins[this.lilies.owner[i - this.fixed] * 3 + 1];
        const climb = M.clamp((y + 5.2) / 7.0, 0, 1);
        const mat = this.material[i];
        const isWrap = mat === CFG.PAPER_M || mat === CFG.RIBBON_M;
        const isLily = mat === CFG.LILY_M || mat === CFG.STAMEN_M || mat === CFG.DEW_M;
        arrive[i] = isWrap ? 0.70 * climb : isLily ? 0.02 + 0.80 * climb : 0.05 + 0.80 * climb;
        weight[i] = isLily ? 2.0 : 1.0;
      }
      return { arrive, weight };
    }

    bloom(phase, t) {
      const cnt = this.lilies.count;
      const out = this._bloomBuf;
      const span = CFG.BLOOM_END - CFG.BLOOM_START;
      for (let i = 0; i < cnt; i++) {
        const ord = 0.30 * (1 - i / (cnt - 1));
        const opened = M.smoothstep(0, 1, ((t - CFG.BLOOM_START) / span) * 1.30 - ord);
        const breath = 1.0 - CFG.BREATH * (0.5 + 0.5 * Math.sin(2 * phase + this.lilies.offset[i]));
        out[i] = opened * breath;
      }
      return out;
    }

    closeness(postSec) {
      if (postSec <= 0) return 0.0;
      const beginSec = CFG.CLOSEUP_TIMES[0] * CFG.LOOP_SECONDS;
      const fullSec = CFG.CLOSEUP_TIMES[1] * CFG.LOOP_SECONDS;
      return M.smoothstep(beginSec, fullSec, postSec);
    }

    adapt(elapsedSec) {
      const change = elapsedSec > 1.35 / CFG.FPS ? 0.94 : 1.03;
      this.detail = Math.min(1.0, Math.max(CFG.PREVIEW_DETAIL, this.detail * change));
    }

    // Used only for the ~26k flying intro particles during 0..4s
    _pointPositionSingle(id, out3, turn, prep, curves) {
      if (id < this.fixed) {
        const i3 = id * 3;
        const px = this.pos[i3], py = this.pos[i3 + 1], pz = this.pos[i3 + 2];
        out3[0] = px * turn[0] + py * turn[3] + pz * turn[6];
        out3[1] = px * turn[1] + py * turn[4] + pz * turn[7];
        out3[2] = px * turn[2] + py * turn[5] + pz * turn[8];
        return;
      }
      const lilies = this.lilies;
      if (id < this.petalEnd) {
        const pid = id - this.fixed;
        const lily = lilies.lily[pid];
        const key = lilies.curveKey[pid];
        const lift = lilies.lift[pid];
        const radial = curves.r[key] - lift * curves.cos[key];
        const height = curves.h[key] + lift * curves.sin[key];
        const across = lilies.across[pid] * (0.55 + 0.45 * curves.bloom[lily]);
        const c = lilies.cosPhi[pid];
        const s = lilies.sinPhi[pid];
        const sz = lilies.size[lily];
        const lx = (radial * c - across * s) * sz;
        const ly = height * sz;
        const lz = (radial * s + across * c) * sz;
        const rf = prep.rf, ro = prep.ro;
        const f9 = lily * 9, o3 = lily * 3;
        out3[0] = ro[o3] + lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
        out3[1] = ro[o3 + 1] + lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
        out3[2] = ro[o3 + 2] + lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        return;
      }
      const sid = id - this.petalEnd;
      const stCnt = lilies.stamenCount;
      const lily = (sid / stCnt) | 0;
      const pt = sid - lily * stCnt;
      const grow = 0.35 + 0.65 * curves.bloom[lily];
      const sz = lilies.size[lily];
      const grow2Sz = grow * grow * sz;
      const growSz = grow * sz;
      const p3 = pt * 3;
      const lx = lilies.stamenPos[p3] * grow2Sz;
      const ly = lilies.stamenPos[p3 + 1] * growSz;
      const lz = lilies.stamenPos[p3 + 2] * grow2Sz;
      const rf = prep.rf, ro = prep.ro;
      const f9 = lily * 9, o3 = lily * 3;
      out3[0] = ro[o3] + lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
      out3[1] = ro[o3 + 1] + lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
      out3[2] = ro[o3 + 2] + lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
    }

    // Fused chunk culling + specialized register-hoisted projection + Z-buffer pass
    _selectAndProject(turn, zoom, panX, panY, forming, t, prep, curves, flyPos) {
      const t0 = turn[0], t1 = turn[1], t2 = turn[2];
      const t3 = turn[3], t4 = turn[4], t5 = turn[5];
      const t6 = turn[6], t7 = turn[7], t8 = turn[8];

      const zoomRatio2 = Math.pow(zoom / CFG.CLOSEUP_ZOOM, 2);
      const paperGrain2 = CFG.PAPER_GRAIN * CFG.PAPER_GRAIN;
      const arrive = forming && this.intro ? this.intro.arrive : null;

      const camDist = CFG.CAMERA_DISTANCE;
      const focalZoom = this.focal * zoom;
      const slab = 0.040 / Math.sqrt(zoom);
      const cxScreen = this.cx;
      const cyScreen = this.cy;
      const invCW = 1.0 / this.cellW;
      const invCH = 1.0 / this.cellH;
      const cxCell = cxScreen * invCW;
      const cyCell = cyScreen * invCH;
      const fxCell = focalZoom * invCW;
      const fyCell = focalZoom * invCH;
      const cols = this.cols;
      const rows = this.rows;

      const near = this.nearBuf;
      const cellMat = this.cellMatBuf;
      const allMat = this.material;
      const posArr = this.pos;
      const fixedEnd = this.fixed;
      const petalEnd = this.petalEnd;
      const lilies = this.lilies;
      const curveR = curves.r;
      const curveH = curves.h;
      const curveSin = curves.sin;
      const curveCos = curves.cos;
      const curveKey = lilies.curveKey;
      const liftArr = lilies.lift;
      const acrossArr = lilies.across;
      const cosPhiArr = lilies.cosPhi;
      const sinPhiArr = lilies.sinPhi;
      const stamenPos = lilies.stamenPos;
      const stCnt = lilies.stamenCount;
      const rf = prep.rf;
      const ro = prep.ro;

      let visCount = 0;

      for (let i = 0; i < this.numChunks; i++) {
        const i3 = i * 3;
        const cx0 = this.chunkCenter[i3];
        const cy0 = this.chunkCenter[i3 + 1];
        const cz0 = this.chunkCenter[i3 + 2];

        const cx = cx0 * t0 + cy0 * t3 + cz0 * t6;
        const cy = cx0 * t1 + cy0 * t4 + cz0 * t7;
        const cz = cx0 * t2 + cy0 * t5 + cz0 * t8;

        const scaleChunk = focalZoom / (camDist - cz);
        const reach = this.chunkRadius[i] * scaleChunk * 1.15;
        if (Math.abs(scaleChunk * (cx - panX)) >= cxScreen + reach) continue;
        if (Math.abs(scaleChunk * (cy - panY)) >= cyScreen + reach) continue;

        const ax0 = this.chunkAxis[i3];
        const ay0 = this.chunkAxis[i3 + 1];
        const az0 = this.chunkAxis[i3 + 2];
        const azRot = ax0 * t2 + ay0 * t5 + az0 * t8;
        const isPaper = this.chunkPaper[i] === 1;
        if (azRot <= this.chunkHidden[i] && !(forming && isPaper)) continue;

        const grain = isPaper ? paperGrain2 : 1.0;
        const share = Math.min(1.0, 0.90 * this.detail * grain * zoomRatio2);
        const start = this.chunkStart[i];
        const count = Math.ceil(this.chunkCount[i] * share);
        const end = start + count;

        if (visCount + count + 64 >= this.visCap) {
          this._growVisBuffers();
        }
        const visIds = this.visIds;
        const projPos = this.projPos;
        const projCell = this.projCell;
        const projDepth = this.projDepth;

        if (start < fixedEnd) {
          // Specialized tight loop 1: Static bouquet geometry (t3 === 0 + early-Z slab culling)
          for (let id = start; id < end; id++) {
            if (forming && t < arrive[id]) continue;
            const p3 = id * 3;
            const px = posArr[p3], py = posArr[p3 + 1], pz = posArr[p3 + 2];
            const vz = px * t2 + py * t5 + pz * t8;
            const depth = camDist - vz;
            if (depth <= 0.2) continue;

            const invD = 1.0 / depth;
            const vx = px * t0 + pz * t6;
            const fCol = cxCell + (vx - panX) * fxCell * invD;
            if (fCol < 0 || fCol >= cols) continue;

            const vy = px * t1 + py * t4 + pz * t7;
            const fRow = cyCell - (vy - panY) * fyCell * invD;
            if (fRow < 0 || fRow >= rows) continue;

            const cell = ((fRow | 0) * cols) + (fCol | 0);
            const curNear = near[cell];
            if (depth > curNear + slab) continue;
            if (depth < curNear) {
              near[cell] = depth;
              cellMat[cell] = allMat[id];
            }
            const v3 = visCount * 3;
            visIds[visCount] = id;
            projPos[v3] = vx;
            projPos[v3 + 1] = vy;
            projPos[v3 + 2] = vz;
            projCell[visCount] = cell;
            projDepth[visCount] = depth;
            visCount++;
          }
        } else if (start < petalEnd) {
          // Specialized tight loop 2: Lily petals & dew drops (hoisted per-lily transform + early-Z culling)
          const lily = this.chunkLily[i];
          const sz = lilies.size[lily];
          const acrossScale = (0.55 + 0.45 * curves.bloom[lily]) * sz;
          const f9 = lily * 9, o3 = lily * 3;
          const rf0 = rf[f9], rf1 = rf[f9 + 1], rf2 = rf[f9 + 2];
          const rf3 = rf[f9 + 3], rf4 = rf[f9 + 4], rf5 = rf[f9 + 5];
          const rf6 = rf[f9 + 6], rf7 = rf[f9 + 7], rf8 = rf[f9 + 8];
          const rox = ro[o3], roy = ro[o3 + 1], roz = ro[o3 + 2];

          for (let id = start; id < end; id++) {
            if (forming && t < arrive[id]) continue;
            const pid = id - fixedEnd;
            const key = curveKey[pid];
            const lift = liftArr[pid];
            const radial = (curveR[key] - lift * curveCos[key]) * sz;
            const ly = (curveH[key] + lift * curveSin[key]) * sz;
            const across = acrossArr[pid] * acrossScale;
            const c = cosPhiArr[pid];
            const s = sinPhiArr[pid];
            const lx = radial * c - across * s;
            const lz = radial * s + across * c;

            const vz = roz + lx * rf2 + ly * rf5 + lz * rf8;
            const depth = camDist - vz;
            if (depth <= 0.2) continue;

            const invD = 1.0 / depth;
            const vx = rox + lx * rf0 + ly * rf3 + lz * rf6;
            const fCol = cxCell + (vx - panX) * fxCell * invD;
            if (fCol < 0 || fCol >= cols) continue;

            const vy = roy + lx * rf1 + ly * rf4 + lz * rf7;
            const fRow = cyCell - (vy - panY) * fyCell * invD;
            if (fRow < 0 || fRow >= rows) continue;

            const cell = ((fRow | 0) * cols) + (fCol | 0);
            const curNear = near[cell];
            if (depth > curNear + slab) continue;
            if (depth < curNear) {
              near[cell] = depth;
              cellMat[cell] = allMat[id];
            }
            const v3 = visCount * 3;
            visIds[visCount] = id;
            projPos[v3] = vx;
            projPos[v3 + 1] = vy;
            projPos[v3 + 2] = vz;
            projCell[visCount] = cell;
            projDepth[visCount] = depth;
            visCount++;
          }
        } else {
          // Specialized tight loop 3: Lily stamens (zero division + hoisted transform + early-Z culling)
          const lily = this.chunkLily[i];
          const grow = 0.35 + 0.65 * curves.bloom[lily];
          const sz = lilies.size[lily];
          const grow2Sz = grow * grow * sz;
          const growSz = grow * sz;
          const f9 = lily * 9, o3 = lily * 3;
          const rf0 = rf[f9], rf1 = rf[f9 + 1], rf2 = rf[f9 + 2];
          const rf3 = rf[f9 + 3], rf4 = rf[f9 + 4], rf5 = rf[f9 + 5];
          const rf6 = rf[f9 + 6], rf7 = rf[f9 + 7], rf8 = rf[f9 + 8];
          const rox = ro[o3], roy = ro[o3 + 1], roz = ro[o3 + 2];
          const lilyBase = petalEnd + lily * stCnt;

          for (let id = start; id < end; id++) {
            if (forming && t < arrive[id]) continue;
            const p3 = (id - lilyBase) * 3;
            const lx = stamenPos[p3] * grow2Sz;
            const ly = stamenPos[p3 + 1] * growSz;
            const lz = stamenPos[p3 + 2] * grow2Sz;

            const vz = roz + lx * rf2 + ly * rf5 + lz * rf8;
            const depth = camDist - vz;
            if (depth <= 0.2) continue;

            const invD = 1.0 / depth;
            const vx = rox + lx * rf0 + ly * rf3 + lz * rf6;
            const fCol = cxCell + (vx - panX) * fxCell * invD;
            if (fCol < 0 || fCol >= cols) continue;

            const vy = roy + lx * rf1 + ly * rf4 + lz * rf7;
            const fRow = cyCell - (vy - panY) * fyCell * invD;
            if (fRow < 0 || fRow >= rows) continue;

            const cell = ((fRow | 0) * cols) + (fCol | 0);
            const curNear = near[cell];
            if (depth > curNear + slab) continue;
            if (depth < curNear) {
              near[cell] = depth;
              cellMat[cell] = allMat[id];
            }
            const v3 = visCount * 3;
            visIds[visCount] = id;
            projPos[v3] = vx;
            projPos[v3 + 1] = vy;
            projPos[v3 + 2] = vz;
            projCell[visCount] = cell;
            projDepth[visCount] = depth;
            visCount++;
          }
        }
      }

      // Specialized tight loop 4: Morpho butterfly
      if (this.butterfly && flyPos) {
        const flyCount = this.butterfly.totalCount;
        if (visCount + flyCount + 16 >= this.visCap) {
          this._growVisBuffers();
        }
        const visIds = this.visIds;
        const projPos = this.projPos;
        const projCell = this.projCell;
        const projDepth = this.projDepth;
        const bStart = this.bouquet;

        for (let f = 0; f < flyCount; f++) {
          const f3 = f * 3;
          const vz = flyPos[f3 + 2];
          const depth = camDist - vz;
          if (depth <= 0.2) continue;

          const invD = 1.0 / depth;
          const vx = flyPos[f3];
          const fCol = cxCell + (vx - panX) * fxCell * invD;
          if (fCol < 0 || fCol >= cols) continue;

          const vy = flyPos[f3 + 1];
          const fRow = cyCell - (vy - panY) * fyCell * invD;
          if (fRow < 0 || fRow >= rows) continue;

          const cell = ((fRow | 0) * cols) + (fCol | 0);
          const curNear = near[cell];
          if (depth > curNear + slab) continue;
          const id = bStart + f;
          if (depth < curNear) {
            near[cell] = depth;
            cellMat[cell] = CFG.WING_M;
          }
          const v3 = visCount * 3;
          visIds[visCount] = id;
          projPos[v3] = vx;
          projPos[v3 + 1] = vy;
          projPos[v3 + 2] = vz;
          projCell[visCount] = cell;
          projDepth[visCount] = depth;
          visCount++;
        }
      }

      return visCount;
    }

    render(postSec, t, camState) {
      // Free ~4.5 MB of intro particle memory once the one-time 4s intro completes
      if (t >= 1.05 && this.intro !== null) {
        this.intro = null;
        this._dotX = this._dotY = this._dotR = this._dotG = this._dotB = this._dotOut = null;
      }

      const omega = CFG.TAU / CFG.LOOP_SECONDS;
      const p = omega * postSec;
      const pFull = CFG.CLOSEUP_TIMES[1] * CFG.TAU;
      const sSlow = CFG.CLOSEUP_SLOWDOWN;

      const yawCurve =
        p <= pFull
          ? p + sSlow * Math.sin(p)
          : pFull + sSlow * Math.sin(pFull) + (1.0 + sSlow * Math.cos(pFull)) * (p - pFull);

      const flySeconds = postSec < 0 ? postSec : postSec % CFG.LOOP_SECONDS;
      const userYaw = camState ? camState.yawOffset : 0;
      const userPitch = camState ? camState.pitchOffset : 0;
      const userZoom = camState ? camState.zoomMult : 1.0;

      const yaw = yawCurve + (CFG.START_ANGLE * Math.PI) / 180 + userYaw;
      const tilt = ((M.clamp(CFG.CAMERA_TILT + userPitch, -25, 82)) * Math.PI) / 180;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const cx = Math.cos(tilt), sx = Math.sin(tilt);

      const turn = this._turn;
      const t0 = cy, t1 = sx * sy, t2 = -cx * sy;
      const t3 = 0,  t4 = cx,      t5 = sx;
      const t6 = sy, t7 = -sx * cy, t8 = cx * cy;
      turn[0] = t0; turn[1] = t1; turn[2] = t2;
      turn[3] = t3; turn[4] = t4; turn[5] = t5;
      turn[6] = t6; turn[7] = t7; turn[8] = t8;

      const close = this.closeness(postSec);
      const baseZoom = Math.pow(CFG.CLOSEUP_ZOOM, close);
      const zoom = M.clamp(baseZoom * userZoom, 0.65, 3.8);
      const shift = baseZoom > 1.0001 ? (1.0 - 1.0 / baseZoom) / (1.0 - 1.0 / CFG.CLOSEUP_ZOOM) : 0;

      const hx = this.hero[0] * t0 + this.hero[1] * t3 + this.hero[2] * t6;
      const hy = this.hero[0] * t1 + this.hero[1] * t4 + this.hero[2] * t7;
      const fullSec = CFG.CLOSEUP_TIMES[1] * CFG.LOOP_SECONDS;
      const crownLock = M.smoothstep(fullSec, fullSec + 2.8, postSec);
      const targetX = hx * (1.0 - crownLock);
      const targetY = hy * (1.0 - crownLock) + 0.72 * crownLock;

      const panX = targetX * shift + (camState ? camState.panX : 0);
      const panY = -CFG.CENTER_HEIGHT * (1.0 - shift) + targetY * shift + (camState ? camState.panY : 0);

      const bloomArr = this.bloom(p, t);
      const curves = this.lilies.computeCurves(bloomArr);
      const prep = this.lilies.prepareFrames(turn);

      let flyPos = null;
      let flyNrm = null;
      if (this.butterfly) {
        const posed = this.butterfly.pose(flySeconds);
        const rawP = posed.pos;
        const rawN = posed.nrm;
        const fn = this.butterfly.totalCount;
        flyPos = this._flyPos;
        flyNrm = this._flyNrm;
        const cu = Math.cos(userYaw), su = Math.sin(userYaw);
        for (let i = 0; i < fn; i++) {
          const i3 = i * 3;
          let px = rawP[i3], py = rawP[i3 + 1], pz = rawP[i3 + 2];
          let nx = rawN[i3], ny = rawN[i3 + 1], nz = rawN[i3 + 2];
          if (userYaw !== 0) {
            const rpx = cu * px + su * pz;
            const rpz = -su * px + cu * pz;
            px = rpx; pz = rpz;
            const rnx = cu * nx + su * nz;
            const rnz = -su * nx + cu * nz;
            nx = rnx; nz = rnz;
          }
          flyPos[i3] = px;
          flyPos[i3 + 1] = cx * py - sx * pz;
          flyPos[i3 + 2] = sx * py + cx * pz;
          flyNrm[i3] = nx;
          flyNrm[i3 + 1] = cx * ny - sx * nz;
          flyNrm[i3 + 2] = sx * ny + cx * nz;
        }
      }

      const forming = t < 1.0 && this.intro !== null;

      const totalCells = this.rows * this.cols;
      const near = this.nearBuf;
      near.fill(Infinity);
      const cellCol = this.cellColBuf;
      cellCol.fill(0);
      const cellCnt = this.cellCntBuf;
      cellCnt.fill(0);
      const sparkle = this.sparkleBuf;
      sparkle.fill(0);
      const cellMat = this.cellMatBuf;
      cellMat.fill(0);

      // Pass 1: Fused chunk culling + projection + Z-buffer
      const visCount = this._selectAndProject(turn, zoom, panX, panY, forming, t, prep, curves, flyPos);

      // Pass 2: Inlined normal transform + Blinn-Phong lighting on front-slab points only
      const slab = 0.040 / Math.sqrt(zoom);
      const keyLx = CFG.KEY_LIGHT[0], keyLy = CFG.KEY_LIGHT[1], keyLz = CFG.KEY_LIGHT[2];
      const rimLx = CFG.RIM_LIGHT[0], rimLy = CFG.RIM_LIGHT[1], rimLz = CFG.RIM_LIGHT[2];
      const pShadowR = CFG.PETAL_SHADOW[0] / 255.0 - 1.0;
      const pShadowG = CFG.PETAL_SHADOW[1] / 255.0 - 1.0;
      const pShadowB = CFG.PETAL_SHADOW[2] / 255.0 - 1.0;
      const arrive = forming ? this.intro.arrive : null;

      const visIds = this.visIds;
      const projPos = this.projPos;
      const projCell = this.projCell;
      const projDepth = this.projDepth;
      const nrmArr = this.nrm;
      const colArr = this.color;
      const matArr = this.material;
      const ambArr = CFG.AMBIENT;
      const shineArr = CFG.SHINE;
      const camDist = CFG.CAMERA_DISTANCE;
      const fixedEnd = this.fixed;
      const petalEnd = this.petalEnd;
      const bouquetEnd = this.bouquet;

      const lilies = this.lilies;
      const lilyOwner = lilies.lily;
      const curveKey = lilies.curveKey;
      const curveSin = curves.sin;
      const curveCos = curves.cos;
      const tiltSArr = lilies.tiltS;
      const tiltVArr = lilies.tiltV;
      const cosPhiArr = lilies.cosPhi;
      const sinPhiArr = lilies.sinPhi;
      const stamenNrm = lilies.stamenNrm;
      const stCnt = lilies.stamenCount;
      const rf = prep.rf;

      for (let i = 0; i < visCount; i++) {
        const cell = projCell[i];
        if (projDepth[i] > near[cell] + slab) continue;

        const id = visIds[i];
        const i3 = i * 3;
        const px = projPos[i3], py = projPos[i3 + 1], pz = projPos[i3 + 2];

        let nx, ny, nz;
        if (id < fixedEnd) {
          const n3 = id * 3;
          const rnx = nrmArr[n3], rny = nrmArr[n3 + 1], rnz = nrmArr[n3 + 2];
          nx = rnx * t0 + rny * t3 + rnz * t6;
          ny = rnx * t1 + rny * t4 + rnz * t7;
          nz = rnx * t2 + rny * t5 + rnz * t8;
        } else if (id < petalEnd) {
          const pid = id - fixedEnd;
          const lily = lilyOwner[pid];
          const key = curveKey[pid];
          const sn = curveSin[key];
          const cs = curveCos[key];
          const along = tiltSArr[pid];
          const side = tiltVArr[pid];
          const radial = along * sn - cs;
          const ly = sn + along * cs;
          const c = cosPhiArr[pid];
          const s = sinPhiArr[pid];
          const lx = radial * c - side * s;
          const lz = radial * s + side * c;
          const f9 = lily * 9;
          const wx = lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
          const wy = lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
          const wz = lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
          const invL = 1.0 / (Math.sqrt(wx * wx + wy * wy + wz * wz) || 1e-9);
          nx = wx * invL;
          ny = wy * invL;
          nz = wz * invL;
        } else if (id < bouquetEnd) {
          const sid = id - petalEnd;
          const lily = (sid / stCnt) | 0;
          const pt3 = (sid - lily * stCnt) * 3;
          const lx = stamenNrm[pt3], ly = stamenNrm[pt3 + 1], lz = stamenNrm[pt3 + 2];
          const f9 = lily * 9;
          nx = lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
          ny = lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
          nz = lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        } else {
          const f3 = (id - bouquetEnd) * 3;
          nx = flyNrm[f3];
          ny = flyNrm[f3 + 1];
          nz = flyNrm[f3 + 2];
        }

        let vx = -px;
        let vy = -py;
        let vz = camDist - pz;
        const invV = 1.0 / (Math.sqrt(vx * vx + vy * vy + vz * vz) || 1e-9);
        vx *= invV; vy *= invV; vz *= invV;

        let facing = nx * vx + ny * vy + nz * vz;
        if (facing < 0) {
          nx = -nx; ny = -ny; nz = -nz;
          facing = -facing;
        }

        const key = nx * keyLx + ny * keyLy + nz * keyLz;
        const diffuse = key > -0.35 ? (key + 0.35) * 0.74074074 : 0.0;
        const rimDot = nx * rimLx + ny * rimLy + nz * rimLz;
        const oneMinusF = 1.0 - facing;
        const rim = rimDot > 0 ? rimDot * oneMinusF * oneMinusF : 0.0;

        const hx2 = keyLx + vx;
        const hy2 = keyLy + vy;
        const hz2 = keyLz + vz;
        const hLen = Math.sqrt(hx2 * hx2 + hy2 * hy2 + hz2 * hz2) || 1e-9;
        const mDot = (nx * hx2 + ny * hy2 + nz * hz2) / hLen;
        const mirror = mDot > 0 ? mDot : 0.0;

        const mat = matArr[id];
        const amb = ambArr[mat];
        const light = amb + (1.10 - amb) * diffuse + 0.30 * rim;

        const c3 = id * 3;
        let cr = colArr[c3] * light;
        let cg = colArr[c3 + 1] * light;
        let cb = colArr[c3 + 2] * light;

        if (mat === CFG.LILY_M || mat === CFG.DEW_M) {
          const sh = M.clamp(1.05 - light, 0.0, 0.5) * 2.0;
          cr *= 1.0 + sh * pShadowR;
          cg *= 1.0 + sh * pShadowG;
          cb *= 1.0 + sh * pShadowB;
        }

        if (mirror > 0.55) {
          const m2 = mirror * mirror;
          const m4 = m2 * m2;
          const m8 = m4 * m4;
          const m24 = m8 * m8 * m8;
          const spec = 255.0 * shineArr[mat] * m24;
          cr += spec;
          cg += spec;
          cb += spec;
        }

        if (forming && id < bouquetEnd) {
          const age = (t - arrive[id]) * CFG.INTRO_SECONDS;
          const fresh = 0.7 * Math.exp(-(age > 0 ? age : 0) / CFG.INTRO_GLOW);
          cr += (255 - cr) * fresh;
          cg += (244 - cg) * fresh;
          cb += (248 - cb) * fresh;
        }

        const cc3 = cell * 3;
        cellCol[cc3] += cr;
        cellCol[cc3 + 1] += cg;
        cellCol[cc3 + 2] += cb;
        cellCnt[cell]++;

        if (mat === CFG.DEW_M && mirror > 0.90) {
          const gl = M.smoothstep(0.90, 0.985, mirror);
          if (gl > 0.2 && gl > sparkle[cell]) sparkle[cell] = gl;
        }
      }

      const cols = this.cols;
      const rows = this.rows;
      const nearCopy = this.nearCopy;
      for (let i = 0; i < totalCells; i++) {
        const d = near[i];
        nearCopy[i] = d === Infinity ? 99.0 : d;
      }

      for (let r = 0; r < rows; r++) {
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const cell = rowOff + c;
          const cnt = cellCnt[cell];
          if (cnt === 0) continue;

          const dHere = nearCopy[cell];
          let closest = 99.0;
          if (r > 0 && nearCopy[cell - cols] < closest) closest = nearCopy[cell - cols];
          if (r < rows - 1 && nearCopy[cell + cols] < closest) closest = nearCopy[cell + cols];
          if (c > 0 && nearCopy[cell - 1] < closest) closest = nearCopy[cell - 1];
          if (c < cols - 1 && nearCopy[cell + 1] < closest) closest = nearCopy[cell + 1];

          const contact = (1.0 - CFG.OUTLINE * M.smoothstep(0.10, 0.50, dHere - closest)) * CFG.BRIGHTNESS;
          const invCnt = contact / cnt;
          const cc3 = cell * 3;
          let cr = cellCol[cc3] * invCnt;
          let cg = cellCol[cc3 + 1] * invCnt;
          let cb = cellCol[cc3 + 2] * invCnt;

          const sp = sparkle[cell] > 1.0 ? 1.0 : sparkle[cell];
          if (sp > 0) {
            cr += (255 - cr) * sp;
            cg += (255 - cg) * sp;
            cb += (255 - cb) * sp;
            if (sparkle[cell] > 0.45) cellMat[cell] = CFG.DEW_M;
          }

          cellCol[cc3] = cr;
          cellCol[cc3 + 1] = cg;
          cellCol[cc3 + 2] = cb;
        }
      }

      this._closeGaps(2);

      let bloomMean = 0;
      for (let i = 0; i < bloomArr.length; i++) bloomMean += bloomArr[i];
      bloomMean /= bloomArr.length;

      let projectPickFn = null;
      if (forming) {
        const focalZoom = this.focal * zoom;
        projectPickFn = (flyingSlots, flyCount, pickArr) => {
          const ox = this._dotX;
          const oy = this._dotY;
          const or = this._dotR;
          const og = this._dotG;
          const ob = this._dotB;
          const tp = this._tmpP;
          for (let k = 0; k < flyCount; k++) {
            const id = pickArr[flyingSlots[k]];
            this._pointPositionSingle(id, tp, turn, prep, curves);
            const d = Math.max(0.2, camDist - tp[2]);
            const sc = focalZoom / d;
            ox[k] = this.cx + sc * (tp[0] - panX);
            oy[k] = this.cy - sc * (tp[1] - panY);
            const c3 = id * 3;
            const tr = colArr[c3], tg = colArr[c3 + 1], tb = colArr[c3 + 2];
            const peak = Math.max(1.0, tr, tg, tb);
            const boost = Math.max(1.0, 185.0 / peak);
            or[k] = tr * boost;
            og[k] = tg * boost;
            ob[k] = tb * boost;
          }
          return this._dotOut;
        };
      }

      const out = this._renderOut;
      out.angleDeg = (yaw * 180) / Math.PI;
      out.bloom = bloomMean;
      out.zoom = zoom;
      out.forming = forming;
      out.t = t;
      out.projectPickFn = projectPickFn;
      return out;
    }

    _closeGaps(passes = 2) {
      const rows = this.rows;
      const cols = this.cols;
      const near = this.nearCopy;
      const col = this.cellColBuf;
      const mat = this.cellMatBuf;

      for (let pass = 0; pass < passes; pass++) {
        for (let r = 0; r < rows; r++) {
          const rOff = r * cols;
          for (let c = 1; c < cols - 1; c++) {
            const idx = rOff + c;
            const before = near[idx - 1];
            const after = near[idx + 1];
            const mx = before > after ? before : after;
            if (mx < 99.0 && near[idx] > mx + 0.09 && Math.abs(before - after) < 0.16) {
              const i3 = idx * 3;
              const b3 = (idx - 1) * 3;
              const a3 = (idx + 1) * 3;
              col[i3] = 0.5 * (col[b3] + col[a3]);
              col[i3 + 1] = 0.5 * (col[b3 + 1] + col[a3 + 1]);
              col[i3 + 2] = 0.5 * (col[b3 + 2] + col[a3 + 2]);
              mat[idx] = mat[idx - 1];
              near[idx] = mx;
            }
          }
        }
        for (let r = 1; r < rows - 1; r++) {
          const rOff = r * cols;
          for (let c = 0; c < cols; c++) {
            const idx = rOff + c;
            const before = near[idx - cols];
            const after = near[idx + cols];
            const mx = before > after ? before : after;
            if (mx < 99.0 && near[idx] > mx + 0.09 && Math.abs(before - after) < 0.16) {
              const i3 = idx * 3;
              const b3 = (idx - cols) * 3;
              const a3 = (idx + cols) * 3;
              col[i3] = 0.5 * (col[b3] + col[a3]);
              col[i3 + 1] = 0.5 * (col[b3 + 1] + col[a3 + 1]);
              col[i3 + 2] = 0.5 * (col[b3 + 2] + col[a3 + 2]);
              mat[idx] = mat[idx - cols];
              near[idx] = mx;
            }
          }
        }
      }
    }
  }

  class Painter {
    // Builds the tiny (~2 KB) glyph atlas on the main thread using loaded webfonts (transferable to Web Worker!)
    static buildAtlasData(fontSize = 9) {
      const fontSpec = `${CFG.BOLD ? "700" : "400"} ${fontSize}px "JetBrains Mono", Consolas, "Courier New", monospace`;
      const probe = typeof document !== "undefined"
        ? document.createElement("canvas")
        : new OffscreenCanvas(32, 32);
      const pCtx = probe.getContext("2d");
      pCtx.font = fontSpec;
      const cellW = Math.max(5, Math.round(pCtx.measureText("0").width));
      const cellH = Math.max(7, Math.round(fontSize * CFG.LINE_HEIGHT));
      const fillGray = Math.round(256 * CFG.CELL_FILL);

      const charSet = new Set();
      for (let g = 0; g < CFG.TOKENS.length; g++) {
        for (let t = 0; t < CFG.TOKENS[g].length; t++) {
          const str = CFG.TOKENS[g][t];
          for (let i = 0; i < str.length; i++) charSet.add(str[i]);
        }
      }
      const chars = Array.from(charSet).sort();
      const blank = chars.indexOf(" ");

      const cellPixels = cellW * cellH;
      const atlas = new Uint16Array(chars.length * cellPixels);

      const glyphCanvas = typeof document !== "undefined"
        ? document.createElement("canvas")
        : new OffscreenCanvas(cellW, cellH);
      glyphCanvas.width = cellW;
      glyphCanvas.height = cellH;
      const gCtx = glyphCanvas.getContext("2d", { willReadFrequently: true });

      for (let i = 0; i < chars.length; i++) {
        gCtx.fillStyle = "#000000";
        gCtx.fillRect(0, 0, cellW, cellH);
        gCtx.font = fontSpec;
        gCtx.textBaseline = "middle";
        gCtx.textAlign = "center";
        gCtx.fillStyle = "#ffffff";
        gCtx.fillText(chars[i], cellW * 0.5, cellH * 0.53);

        const img = gCtx.getImageData(0, 0, cellW, cellH).data;
        const base = i * cellPixels;
        for (let p = 0; p < cellPixels; p++) {
          const ink = img[p * 4] / 255.0;
          atlas[base + p] = Math.round(256 * (CFG.CELL_FILL + (1.0 - CFG.CELL_FILL) * ink));
        }
      }

      const flatTokens = [];
      for (let g = 0; g < CFG.TOKENS.length; g++) {
        for (let t = 0; t < CFG.TOKENS[g].length; t++) flatTokens.push(CFG.TOKENS[g][t]);
      }
      const tokenLen = new Uint8Array(flatTokens.length);
      let maxTokenLen = 0;
      for (let i = 0; i < flatTokens.length; i++) {
        tokenLen[i] = flatTokens[i].length;
        if (flatTokens[i].length > maxTokenLen) maxTokenLen = flatTokens[i].length;
      }
      const tokens = new Uint8Array(flatTokens.length * maxTokenLen);
      for (let i = 0; i < flatTokens.length; i++) {
        const s = flatTokens[i];
        for (let c = 0; c < s.length; c++) {
          tokens[i * maxTokenLen + c] = chars.indexOf(s[c]);
        }
      }

      return { cellW, cellH, fillGray, blank, atlas, tokenLen, maxTokenLen, tokens };
    }

    constructor(canvas, width, height, fontSize = 9, prebuiltAtlas = null) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: true });

      const ad = prebuiltAtlas || Painter.buildAtlasData(fontSize);
      this.cellW = ad.cellW;
      this.cellH = ad.cellH;
      this.fillGray = ad.fillGray;
      this.blank = ad.blank;
      this.atlas = ad.atlas;
      this.tokenLen = ad.tokenLen;
      this.maxTokenLen = ad.maxTokenLen;
      this.tokens = ad.tokens;

      this.scene = new Scene(width, height, this.cellW, this.cellH);
      this.gridW = this.scene.cols * this.cellW;
      this.gridH = this.scene.rows * this.cellH;
      this.canvas.width = this.gridW;
      this.canvas.height = this.gridH;

      this.imageData = this.ctx.createImageData(this.gridW, this.gridH);
      this.buf32 = new Uint32Array(this.imageData.data.buffer);
      this._statsOut = { angleDeg: 30, bloom: 0, zoom: 1 };
    }

    draw(seconds, camState) {
      const t0 = performance.now();
      const postSec = seconds - CFG.INTRO_SECONDS;
      const t = CFG.INTRO_SECONDS > 0 ? seconds / CFG.INTRO_SECONDS : 1.0;

      const res = this.scene.render(postSec, t, camState);
      const colBuf = res.color;
      const matBuf = res.material;
      const rows = this.scene.rows;
      const cols = this.scene.cols;
      const cw = this.cellW;
      const ch = this.cellH;
      const cellPixels = cw * ch;
      const gridW = this.gridW;
      const buf32 = this.buf32;

      buf32.fill(0x00000000);

      const maxTL = this.maxTokenLen;
      const atlas = this.atlas;
      const tokens = this.tokens;
      const tokenLen = this.tokenLen;
      const fillG = this.fillGray;

      for (let r = 0; r < rows; r++) {
        const rOff = r * cols;
        const pyBase = r * ch;
        const rShift = 5 * r;

        for (let c = 0; c < cols; c++) {
          const cell = rOff + c;
          const c3 = cell * 3;
          const crRaw = colBuf[c3];
          const cgRaw = colBuf[c3 + 1];
          const cbRaw = colBuf[c3 + 2];
          if (crRaw + cgRaw + cbRaw < 12) continue;

          const light = 0.30 * crRaw + 0.59 * cgRaw + 0.11 * cbRaw;
          if (light < 6.0) continue;

          const cr = crRaw > 255 ? 255 : crRaw < 0 ? 0 : crRaw | 0;
          const cg = cgRaw > 255 ? 255 : cgRaw < 0 ? 0 : cgRaw | 0;
          const cb = cbRaw > 255 ? 255 : cbRaw < 0 ? 0 : cbRaw | 0;

          const tier = (light > 52 ? 1 : 0) + (light > 118 ? 1 : 0);
          const tok = matBuf[cell] * 3 + tier;
          const tLen = tokenLen[tok];
          const chIdx = tokens[tok * maxTL + ((c + rShift) % tLen)];
          if (chIdx === this.blank) continue;

          const gBase = chIdx * cellPixels;
          const pxBase = c * cw;
          const fillPacked =
            (0xff000000 | (((cb * fillG) >> 8) << 16) | (((cg * fillG) >> 8) << 8) | ((cr * fillG) >> 8)) >>> 0;
          const inkPacked = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;

          for (let py = 0; py < ch; py++) {
            const dstRow = (pyBase + py) * gridW + pxBase;
            const gRow = gBase + py * cw;
            for (let px = 0; px < cw; px++) {
              const g = atlas[gRow + px];
              if (g === fillG) {
                buf32[dstRow + px] = fillPacked;
              } else if (g === 256) {
                buf32[dstRow + px] = inkPacked;
              } else {
                buf32[dstRow + px] =
                  (0xff000000 | (((cb * g) >> 8) << 16) | (((cg * g) >> 8) << 8) | ((cr * g) >> 8)) >>> 0;
              }
            }
          }
        }
      }

      if (res.forming && res.projectPickFn && this.scene.intro) {
        this.scene.intro.drawParticles(buf32, gridW, this.gridH, res.t, res.projectPickFn);
      }

      this.ctx.putImageData(this.imageData, 0, 0);
      this.scene.adapt((performance.now() - t0) / 1000.0);

      const st = this._statsOut;
      st.angleDeg = ((res.angleDeg % 360) + 360) % 360;
      st.bloom = res.bloom;
      st.zoom = res.zoom;
      return st;
    }
  }

  global.BucetPainter = Painter;
})(typeof self !== "undefined" ? self : window);
