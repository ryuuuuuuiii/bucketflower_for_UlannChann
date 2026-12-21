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

      // Fit full bouquet + butterfly comfortably on any aspect ratio (widescreen desktop or portrait mobile)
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
          hidden: c.hidden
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
      }

      this.detail = 1.0;
      const hl = CFG.CLOSEUP_LILY;
      this.hero = [
        this.lilies.origins[hl * 3] + this.lilies.frames[hl * 9 + 3] * 0.45,
        this.lilies.origins[hl * 3 + 1] + this.lilies.frames[hl * 9 + 4] * 0.45,
        this.lilies.origins[hl * 3 + 2] + this.lilies.frames[hl * 9 + 5] * 0.45
      ];

      const totalCells = this.rows * this.cols;
      this.nearBuf = new Float32Array(totalCells);
      this.nearCopy = new Float32Array(totalCells);
      this.cellColBuf = new Float32Array(totalCells * 3);
      this.cellCntBuf = new Int32Array(totalCells);
      this.sparkleBuf = new Float32Array(totalCells);
      this.cellMatBuf = new Uint8Array(totalCells);

      const maxCap = totalPts + 64;
      this.selIds = new Int32Array(maxCap);
      this.projPos = new Float32Array(maxCap * 3);
      this.projCell = new Int32Array(maxCap);
      this.projDepth = new Float32Array(maxCap);

      const plan = this._introPlan();
      const trail = this._buildTrail();
      const refSpan = Math.min(width, height);
      this.intro = new Intro(refSpan, height, plan.arrive, plan.weight, trail.x, trail.y, CFG.INTRO_DOTS);

      // Zero-allocation reusable per-frame scratch buffers
      this._turn = new Float32Array(9);
      this._bloomBuf = new Float32Array(this.lilies.count);
      this._tmpP = new Float32Array(3);
      this._tmpN = new Float32Array(3);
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
      // Zooms in smoothly once and holds 1.0 permanently without ever zooming back out
      return M.smoothstep(beginSec, fullSec, postSec);
    }

    adapt(elapsedSec) {
      const change = elapsedSec > 1.35 / CFG.FPS ? 0.94 : 1.03;
      this.detail = Math.min(1.0, Math.max(CFG.PREVIEW_DETAIL, this.detail * change));
    }

    _select(turn, zoom, panX, panY, forming) {
      let ptr = 0;
      const maxLen = this.selIds.length - (this.butterfly ? this.butterfly.totalCount + 16 : 16);
      const zoomRatio2 = Math.pow(zoom / CFG.CLOSEUP_ZOOM, 2);
      const paperGrain2 = CFG.PAPER_GRAIN * CFG.PAPER_GRAIN;
      const arrive = this.intro.arrive;

      for (let i = 0; i < this.numChunks; i++) {
        const i3 = i * 3;
        const cx0 = this.chunkCenter[i3];
        const cy0 = this.chunkCenter[i3 + 1];
        const cz0 = this.chunkCenter[i3 + 2];

        const cx = cx0 * turn[0] + cy0 * turn[3] + cz0 * turn[6];
        const cy = cx0 * turn[1] + cy0 * turn[4] + cz0 * turn[7];
        const cz = cx0 * turn[2] + cy0 * turn[5] + cz0 * turn[8];

        const scale = (this.focal * zoom) / (CFG.CAMERA_DISTANCE - cz);
        const reach = this.chunkRadius[i] * scale * 1.15;
        if (Math.abs(scale * (cx - panX)) >= this.cx + reach) continue;
        if (Math.abs(scale * (cy - panY)) >= this.cy + reach) continue;

        const ax0 = this.chunkAxis[i3];
        const ay0 = this.chunkAxis[i3 + 1];
        const az0 = this.chunkAxis[i3 + 2];
        const azRot = ax0 * turn[2] + ay0 * turn[5] + az0 * turn[8];
        const isPaper = this.chunkPaper[i] === 1;
        if (azRot <= this.chunkHidden[i] && !(forming && isPaper)) continue;

        const grain = isPaper ? paperGrain2 : 1.0;
        const share = Math.min(1.0, 0.90 * this.detail * grain * zoomRatio2);
        const start = this.chunkStart[i];
        const end = start + Math.ceil(this.chunkCount[i] * share);

        if (forming) {
          for (let id = start; id < end && ptr < maxLen; id++) {
            if (this._currentT >= arrive[id]) {
              this.selIds[ptr++] = id;
            }
          }
        } else {
          for (let id = start; id < end && ptr < maxLen; id++) {
            this.selIds[ptr++] = id;
          }
        }
      }

      if (this.butterfly) {
        const bEnd = this.totalPoints;
        for (let id = this.bouquet; id < bEnd && ptr < this.selIds.length; id++) {
          this.selIds[ptr++] = id;
        }
      }
      return ptr;
    }

    _pointPosition(id, out3, off, turn, prep, curves, flyPos) {
      if (id < this.fixed) {
        const i3 = id * 3;
        const px = this.pos[i3], py = this.pos[i3 + 1], pz = this.pos[i3 + 2];
        out3[off] = px * turn[0] + py * turn[3] + pz * turn[6];
        out3[off + 1] = px * turn[1] + py * turn[4] + pz * turn[7];
        out3[off + 2] = px * turn[2] + py * turn[5] + pz * turn[8];
        return;
      }
      const lilies = this.lilies;
      if (id < this.petalEnd) {
        const pid = id - this.fixed;
        const lily = lilies.lily[pid];
        const key = lilies.row[pid] * (lilies.STEPS + 1) + lilies.step[pid];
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

        const rf = prep.rf;
        const ro = prep.ro;
        const f9 = lily * 9;
        const o3 = lily * 3;
        out3[off] = ro[o3] + lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
        out3[off + 1] = ro[o3 + 1] + lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
        out3[off + 2] = ro[o3 + 2] + lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        return;
      }
      if (id < this.bouquet) {
        const sid = id - this.petalEnd;
        const stCnt = lilies.stamenCount;
        const lily = (sid / stCnt) | 0;
        const pt = sid - lily * stCnt;
        const grow = 0.35 + 0.65 * curves.bloom[lily];
        const grow2 = grow * grow;
        const sz = lilies.size[lily];
        const p3 = pt * 3;
        const lx = lilies.stamenPos[p3] * grow2 * sz;
        const ly = lilies.stamenPos[p3 + 1] * grow * sz;
        const lz = lilies.stamenPos[p3 + 2] * grow2 * sz;

        const rf = prep.rf;
        const ro = prep.ro;
        const f9 = lily * 9;
        const o3 = lily * 3;
        out3[off] = ro[o3] + lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
        out3[off + 1] = ro[o3 + 1] + lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
        out3[off + 2] = ro[o3 + 2] + lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        return;
      }
      const fid = (id - this.bouquet) * 3;
      out3[off] = flyPos[fid];
      out3[off + 1] = flyPos[fid + 1];
      out3[off + 2] = flyPos[fid + 2];
    }

    _pointNormal(id, out3, turn, prep, curves, flyNrm) {
      if (id < this.fixed) {
        const i3 = id * 3;
        const nx = this.nrm[i3], ny = this.nrm[i3 + 1], nz = this.nrm[i3 + 2];
        out3[0] = nx * turn[0] + ny * turn[3] + nz * turn[6];
        out3[1] = nx * turn[1] + ny * turn[4] + nz * turn[7];
        out3[2] = nx * turn[2] + ny * turn[5] + nz * turn[8];
        return;
      }
      const lilies = this.lilies;
      if (id < this.petalEnd) {
        const pid = id - this.fixed;
        const lily = lilies.lily[pid];
        const key = lilies.row[pid] * (lilies.STEPS + 1) + lilies.step[pid];
        const sn = curves.sin[key];
        const cs = curves.cos[key];
        const along = lilies.tiltS[pid];
        const side = lilies.tiltV[pid];
        const radial = along * sn - cs;
        const height = sn + along * cs;
        const c = lilies.cosPhi[pid];
        const s = lilies.sinPhi[pid];
        const lx = radial * c - side * s;
        const ly = height;
        const lz = radial * s + side * c;

        const rf = prep.rf;
        const f9 = lily * 9;
        const wx = lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
        const wy = lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
        const wz = lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        const l = Math.hypot(wx, wy, wz) || 1e-9;
        out3[0] = wx / l;
        out3[1] = wy / l;
        out3[2] = wz / l;
        return;
      }
      if (id < this.bouquet) {
        const sid = id - this.petalEnd;
        const stCnt = lilies.stamenCount;
        const lily = (sid / stCnt) | 0;
        const pt = (sid - lily * stCnt) * 3;
        const lx = lilies.stamenNrm[pt];
        const ly = lilies.stamenNrm[pt + 1];
        const lz = lilies.stamenNrm[pt + 2];

        const rf = prep.rf;
        const f9 = lily * 9;
        out3[0] = lx * rf[f9] + ly * rf[f9 + 3] + lz * rf[f9 + 6];
        out3[1] = lx * rf[f9 + 1] + ly * rf[f9 + 4] + lz * rf[f9 + 7];
        out3[2] = lx * rf[f9 + 2] + ly * rf[f9 + 5] + lz * rf[f9 + 8];
        return;
      }
      const fid = (id - this.bouquet) * 3;
      out3[0] = flyNrm[fid];
      out3[1] = flyNrm[fid + 1];
      out3[2] = flyNrm[fid + 2];
    }

    render(postSec, t, camState) {
      this._currentT = t;
      const omega = CFG.TAU / CFG.LOOP_SECONDS;
      const p = omega * postSec;
      const pFull = CFG.CLOSEUP_TIMES[1] * CFG.TAU;
      const sSlow = CFG.CLOSEUP_SLOWDOWN;

      // C1-continuous rotation: matches original curve through zoom-in, then holds calm closeup rotation speed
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
      turn[0] = cy; turn[1] = sx * sy; turn[2] = -cx * sy;
      turn[3] = 0;  turn[4] = cx;      turn[5] = sx;
      turn[6] = sy; turn[7] = -sx * cy; turn[8] = cx * cy;

      const close = this.closeness(postSec);
      const baseZoom = Math.pow(CFG.CLOSEUP_ZOOM, close);
      const zoom = M.clamp(baseZoom * userZoom, 0.65, 3.8);
      const shift = baseZoom > 1.0001 ? (1.0 - 1.0 / baseZoom) / (1.0 - 1.0 / CFG.CLOSEUP_ZOOM) : 0;

      const hx = this.hero[0] * turn[0] + this.hero[1] * turn[3] + this.hero[2] * turn[6];
      const hy = this.hero[0] * turn[1] + this.hero[1] * turn[4] + this.hero[2] * turn[7];
      // Blend smoothly from hero lily onto the axisymmetric flower crown center once zoomed in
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

      const forming = t < 1.0;
      const selCount = this._select(turn, zoom, panX, panY, forming);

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

      let visCount = 0;
      const tmpP = this._tmpP;
      const focalZoom = this.focal * zoom;
      const invCW = 1.0 / this.cellW;
      const invCH = 1.0 / this.cellH;
      const cols = this.cols;
      const rows = this.rows;

      for (let i = 0; i < selCount; i++) {
        const id = this.selIds[i];
        this._pointPosition(id, tmpP, 0, turn, prep, curves, flyPos);
        const depth = CFG.CAMERA_DISTANCE - tmpP[2];
        if (depth <= 0.2) continue;
        const scale = focalZoom / depth;
        const sxPx = this.cx + scale * (tmpP[0] - panX);
        const syPx = this.cy - scale * (tmpP[1] - panY);
        const col = Math.floor(sxPx * invCW);
        const row = Math.floor(syPx * invCH);
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

        const cell = row * cols + col;
        if (depth < near[cell]) {
          near[cell] = depth;
          cellMat[cell] = this.material[id];
        }

        const v3 = visCount * 3;
        this.selIds[visCount] = id;
        this.projPos[v3] = tmpP[0];
        this.projPos[v3 + 1] = tmpP[1];
        this.projPos[v3 + 2] = tmpP[2];
        this.projCell[visCount] = cell;
        this.projDepth[visCount] = depth;
        visCount++;
      }

      const slab = 0.040 / Math.sqrt(zoom);
      const tmpN = this._tmpN;
      const keyL = CFG.KEY_LIGHT;
      const rimL = CFG.RIM_LIGHT;
      const pShadowR = CFG.PETAL_SHADOW[0] / 255.0 - 1.0;
      const pShadowG = CFG.PETAL_SHADOW[1] / 255.0 - 1.0;
      const pShadowB = CFG.PETAL_SHADOW[2] / 255.0 - 1.0;
      const arrive = this.intro.arrive;

      for (let i = 0; i < visCount; i++) {
        const cell = this.projCell[i];
        if (this.projDepth[i] > near[cell] + slab) continue;

        const id = this.selIds[i];
        const i3 = i * 3;
        const px = this.projPos[i3], py = this.projPos[i3 + 1], pz = this.projPos[i3 + 2];
        this._pointNormal(id, tmpN, turn, prep, curves, flyNrm);

        let vx = -px;
        let vy = -py;
        let vz = CFG.CAMERA_DISTANCE - pz;
        const vLen = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1e-9;
        const invV = 1.0 / vLen;
        vx *= invV; vy *= invV; vz *= invV;

        let nx = tmpN[0], ny = tmpN[1], nz = tmpN[2];
        let facing = nx * vx + ny * vy + nz * vz;
        if (facing < 0) {
          nx = -nx; ny = -ny; nz = -nz;
          facing = -facing;
        }

        const key = nx * keyL[0] + ny * keyL[1] + nz * keyL[2];
        const diffuse = key > -0.35 ? (key + 0.35) * 0.74074074 : 0.0;
        const rimDot = nx * rimL[0] + ny * rimL[1] + nz * rimL[2];
        const oneMinusF = 1.0 - facing;
        const rim = rimDot > 0 ? rimDot * oneMinusF * oneMinusF : 0.0;

        const hx2 = keyL[0] + vx;
        const hy2 = keyL[1] + vy;
        const hz2 = keyL[2] + vz;
        const hLen = Math.sqrt(hx2 * hx2 + hy2 * hy2 + hz2 * hz2) || 1e-9;
        const mDot = (nx * hx2 + ny * hy2 + nz * hz2) / hLen;
        const mirror = mDot > 0 ? mDot : 0.0;

        const mat = this.material[id];
        const amb = CFG.AMBIENT[mat];
        const light = amb + (1.10 - amb) * diffuse + 0.30 * rim;

        const c3 = id * 3;
        let cr = this.color[c3] * light;
        let cg = this.color[c3 + 1] * light;
        let cb = this.color[c3 + 2] * light;

        if (mat === CFG.LILY_M || mat === CFG.DEW_M) {
          const sh = M.clamp(1.05 - light, 0.0, 0.5) * 2.0;
          cr *= 1.0 + sh * pShadowR;
          cg *= 1.0 + sh * pShadowG;
          cb *= 1.0 + sh * pShadowB;
        }

        const m2 = mirror * mirror;
        const m4 = m2 * m2;
        const m8 = m4 * m4;
        const m24 = m8 * m8 * m8;
        const spec = 255.0 * CFG.SHINE[mat] * m24;
        cr += spec;
        cg += spec;
        cb += spec;

        if (forming && id < this.bouquet) {
          const age = (t - arrive[id]) * CFG.INTRO_SECONDS;
          const fresh = 0.7 * Math.exp(-Math.max(0, age) / CFG.INTRO_GLOW);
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

      this.nearCopy.set(near);
      for (let i = 0; i < totalCells; i++) {
        if (!Number.isFinite(this.nearCopy[i])) this.nearCopy[i] = 99.0;
      }

      for (let r = 0; r < rows; r++) {
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const cell = rowOff + c;
          const cnt = cellCnt[cell];
          if (cnt === 0) continue;

          const dHere = this.nearCopy[cell];
          let closest = 99.0;
          if (r > 0 && this.nearCopy[cell - cols] < closest) closest = this.nearCopy[cell - cols];
          if (r < rows - 1 && this.nearCopy[cell + cols] < closest) closest = this.nearCopy[cell + cols];
          if (c > 0 && this.nearCopy[cell - 1] < closest) closest = this.nearCopy[cell - 1];
          if (c < cols - 1 && this.nearCopy[cell + 1] < closest) closest = this.nearCopy[cell + 1];

          const contact = (1.0 - CFG.OUTLINE * M.smoothstep(0.10, 0.50, dHere - closest)) * CFG.BRIGHTNESS;
          const invCnt = contact / cnt;
          const cc3 = cell * 3;
          let cr = cellCol[cc3] * invCnt;
          let cg = cellCol[cc3 + 1] * invCnt;
          let cb = cellCol[cc3 + 2] * invCnt;

          const sp = Math.min(sparkle[cell], 1.0);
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
        projectPickFn = (flyingSlots, flyCount, pickArr) => {
          const ox = this._dotX;
          const oy = this._dotY;
          const or = this._dotR;
          const og = this._dotG;
          const ob = this._dotB;
          const tp = this._tmpP;
          for (let k = 0; k < flyCount; k++) {
            const id = pickArr[flyingSlots[k]];
            this._pointPosition(id, tp, 0, turn, prep, curves, null);
            const d = Math.max(0.2, CFG.CAMERA_DISTANCE - tp[2]);
            const sc = focalZoom / d;
            ox[k] = this.cx + sc * (tp[0] - panX);
            oy[k] = this.cy - sc * (tp[1] - panY);
            const c3 = id * 3;
            const tr = this.color[c3], tg = this.color[c3 + 1], tb = this.color[c3 + 2];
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
    constructor(canvas, width, height, fontSize = 9) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: true });
      this.fontSpec = `${CFG.BOLD ? "700" : "400"} ${fontSize}px "JetBrains Mono", Consolas, "Courier New", monospace`;

      const probe = document.createElement("canvas");
      const pCtx = probe.getContext("2d");
      pCtx.font = this.fontSpec;
      this.cellW = Math.max(5, Math.round(pCtx.measureText("0").width));
      this.cellH = Math.max(7, Math.round(fontSize * CFG.LINE_HEIGHT));
      this.fillGray = Math.round(256 * CFG.CELL_FILL);

      this.scene = new Scene(width, height, this.cellW, this.cellH);
      this.gridW = this.scene.cols * this.cellW;
      this.gridH = this.scene.rows * this.cellH;
      this.canvas.width = this.gridW;
      this.canvas.height = this.gridH;

      this.imageData = this.ctx.createImageData(this.gridW, this.gridH);
      this.buf32 = new Uint32Array(this.imageData.data.buffer);
      this._buildAtlas();
    }

    _buildAtlas() {
      const charSet = new Set();
      for (let g = 0; g < CFG.TOKENS.length; g++) {
        for (let t = 0; t < CFG.TOKENS[g].length; t++) {
          const str = CFG.TOKENS[g][t];
          for (let i = 0; i < str.length; i++) charSet.add(str[i]);
        }
      }
      const chars = Array.from(charSet).sort();
      this.blank = chars.indexOf(" ");

      const cw = this.cellW;
      const ch = this.cellH;
      const cellPixels = cw * ch;
      this.atlas = new Uint16Array(chars.length * cellPixels);

      const glyphCanvas = document.createElement("canvas");
      glyphCanvas.width = cw;
      glyphCanvas.height = ch;
      const gCtx = glyphCanvas.getContext("2d", { willReadFrequently: true });

      for (let i = 0; i < chars.length; i++) {
        gCtx.fillStyle = "#000000";
        gCtx.fillRect(0, 0, cw, ch);
        gCtx.font = this.fontSpec;
        gCtx.textBaseline = "middle";
        gCtx.textAlign = "center";
        gCtx.fillStyle = "#ffffff";
        gCtx.fillText(chars[i], cw * 0.5, ch * 0.53);

        const img = gCtx.getImageData(0, 0, cw, ch).data;
        const base = i * cellPixels;
        for (let p = 0; p < cellPixels; p++) {
          const ink = img[p * 4] / 255.0;
          this.atlas[base + p] = Math.round(256 * (CFG.CELL_FILL + (1.0 - CFG.CELL_FILL) * ink));
        }
      }

      const flatTokens = [];
      for (let g = 0; g < CFG.TOKENS.length; g++) {
        for (let t = 0; t < CFG.TOKENS[g].length; t++) flatTokens.push(CFG.TOKENS[g][t]);
      }
      this.tokenLen = new Uint8Array(flatTokens.length);
      let maxLen = 0;
      for (let i = 0; i < flatTokens.length; i++) {
        this.tokenLen[i] = flatTokens[i].length;
        if (flatTokens[i].length > maxLen) maxLen = flatTokens[i].length;
      }
      this.maxTokenLen = maxLen;
      this.tokens = new Uint8Array(flatTokens.length * maxLen);
      for (let i = 0; i < flatTokens.length; i++) {
        const s = flatTokens[i];
        for (let c = 0; c < s.length; c++) {
          this.tokens[i * maxLen + c] = chars.indexOf(s[c]);
        }
      }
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

      // Clear empty space to full transparency so the living night-garden background shines behind
      buf32.fill(0x00000000);

      const maxTL = this.maxTokenLen;
      const atlas = this.atlas;
      const tokens = this.tokens;
      const tokenLen = this.tokenLen;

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
          const fillG = this.fillGray;
          // Bit-exact fast path: ~80% of glyph pixels are either un-inked cell fill or full ink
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

      if (res.forming && res.projectPickFn) {
        this.scene.intro.drawParticles(buf32, gridW, this.gridH, res.t, res.projectPickFn);
      }

      this.ctx.putImageData(this.imageData, 0, 0);
      this.scene.adapt((performance.now() - t0) / 1000.0);

      return {
        angleDeg: ((res.angleDeg % 360) + 360) % 360,
        bloom: res.bloom,
        zoom: res.zoom
      };
    }
  }

  global.BucetPainter = Painter;
})(window);
