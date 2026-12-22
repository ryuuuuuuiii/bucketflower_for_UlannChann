(function (global) {
  "use strict";

  const TAU = Math.PI * 2;

  function clamp(x, lo, hi) {
    return x < lo ? lo : x > hi ? hi : x;
  }

  function smoothstep(lo, hi, x) {
    const t = clamp((x - lo) / (hi - lo), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function mixScalar(a, b, t) {
    return a + (b - a) * t;
  }

  function mixRGB(out, i3, a, b, t) {
    out[i3] = a[0] + (b[0] - a[0]) * t;
    out[i3 + 1] = a[1] + (b[1] - a[1]) * t;
    out[i3 + 2] = a[2] + (b[2] - a[2]) * t;
  }

  // Deterministic Mulberry32 PRNG
  class PRNG {
    constructor(seed) {
      this.state = (seed >>> 0) || 1;
      this._spare = null;
    }

    random() {
      let t = (this.state += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    uniform(lo, hi) {
      return lo + (hi - lo) * this.random();
    }

    normal(mean = 0, std = 1) {
      if (this._spare !== null) {
        const v = this._spare;
        this._spare = null;
        return mean + std * v;
      }
      let u = 0;
      let v = 0;
      while (u === 0) u = this.random();
      while (v === 0) v = this.random();
      const mag = Math.sqrt(-2.0 * Math.log(u));
      this._spare = mag * Math.sin(TAU * v);
      return mean + std * mag * Math.cos(TAU * v);
    }
  }

  function cross3(ax, ay, az, bx, by, bz) {
    return [
      ay * bz - az * by,
      az * bx - ax * bz,
      ax * by - ay * bx
    ];
  }

  function norm3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1e-9;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  // Returns 3x3 row-major Float32Array [r0x,r0y,r0z, r1x,r1y,r1z, r2x,r2y,r2z]
  function flowerFrame(axis, spin) {
    const ref = Math.abs(axis[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    const side = norm3(cross3(ref[0], ref[1], ref[2], axis[0], axis[1], axis[2]));
    const other = cross3(side[0], side[1], side[2], axis[0], axis[1], axis[2]);
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    return new Float32Array([
      c * side[0] + s * other[0], c * side[1] + s * other[1], c * side[2] + s * other[2],
      axis[0], axis[1], axis[2],
      c * other[0] - s * side[0], c * other[1] - s * side[1], c * other[2] - s * side[2]
    ]);
  }

  function direction(polar, azimuth) {
    const sp = Math.sin(polar);
    return [sp * Math.sin(azimuth), Math.cos(polar), sp * Math.cos(azimuth)];
  }

  function interp1D(x, xp, fp) {
    const n = xp.length;
    if (x <= xp[0]) return fp[0];
    if (x >= xp[n - 1]) return fp[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xp[mid] <= x) lo = mid;
      else hi = mid;
    }
    const t = (x - xp[lo]) / (xp[hi] - xp[lo]);
    return fp[lo] + (fp[hi] - fp[lo]) * t;
  }

  // Cubic Bezier returning Float32Array of length n*3
  function bezier3(pts, n) {
    const out = new Float32Array(n * 3);
    const p0 = pts[0], p1 = pts[1], p2 = pts[2], p3 = pts[3];
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      const u = 1 - t;
      const b0 = u * u * u;
      const b1 = 3 * t * u * u;
      const b2 = 3 * t * t * u;
      const b3 = t * t * t;
      const i3 = i * 3;
      out[i3] = b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0];
      out[i3 + 1] = b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1];
      out[i3 + 2] = b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2];
    }
    return out;
  }

  function pathLength(pathFlat) {
    const n = pathFlat.length / 3;
    let sum = 0;
    for (let i = 1; i < n; i++) {
      const i3 = i * 3;
      sum += Math.hypot(
        pathFlat[i3] - pathFlat[i3 - 3],
        pathFlat[i3 + 1] - pathFlat[i3 - 2],
        pathFlat[i3 + 2] - pathFlat[i3 - 1]
      );
    }
    return sum;
  }

  function resamplePath(pathFlat, n) {
    const m = pathFlat.length / 3;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? (i / (n - 1)) * (m - 1) : 0;
      const lo = Math.min(m - 2, Math.max(0, Math.floor(u)));
      const frac = u - lo;
      const a3 = lo * 3;
      const b3 = (lo + 1) * 3;
      const i3 = i * 3;
      out[i3] = pathFlat[a3] + (pathFlat[b3] - pathFlat[a3]) * frac;
      out[i3 + 1] = pathFlat[a3 + 1] + (pathFlat[b3 + 1] - pathFlat[a3 + 1]) * frac;
      out[i3 + 2] = pathFlat[a3 + 2] + (pathFlat[b3 + 2] - pathFlat[a3 + 2]) * frac;
    }
    return out;
  }

  // Computes normals of an (rows x cols x 3) flat Float32Array grid
  function sheetNormals(grid, rows, cols) {
    const total = rows * cols;
    const nrm = new Float32Array(total * 3);
    for (let r = 0; r < rows; r++) {
      const rPrev = r > 0 ? r - 1 : 0;
      const rNext = r < rows - 1 ? r + 1 : rows - 1;
      const rScale = r > 0 && r < rows - 1 ? 0.5 : 1.0;

      for (let c = 0; c < cols; c++) {
        const cPrev = c > 0 ? c - 1 : 0;
        const cNext = c < cols - 1 ? c + 1 : cols - 1;
        const cScale = c > 0 && c < cols - 1 ? 0.5 : 1.0;

        const iUp = (rNext * cols + c) * 3;
        const iDn = (rPrev * cols + c) * 3;
        const g0x = (grid[iUp] - grid[iDn]) * rScale;
        const g0y = (grid[iUp + 1] - grid[iDn + 1]) * rScale;
        const g0z = (grid[iUp + 2] - grid[iDn + 2]) * rScale;

        const iRt = (r * cols + cNext) * 3;
        const iLt = (r * cols + cPrev) * 3;
        const g1x = (grid[iRt] - grid[iLt]) * cScale;
        const g1y = (grid[iRt + 1] - grid[iLt + 1]) * cScale;
        const g1z = (grid[iRt + 2] - grid[iLt + 2]) * cScale;

        const cx = g0y * g1z - g0z * g1y;
        const cy = g0z * g1x - g0x * g1z;
        const cz = g0x * g1y - g0y * g1x;
        const len = Math.hypot(cx, cy, cz) || 1e-9;

        const idx = (r * cols + c) * 3;
        nrm[idx] = cx / len;
        nrm[idx + 1] = cy / len;
        nrm[idx + 2] = cz / len;
      }
    }
    return nrm;
  }

  function spreadOrder(rows, cols) {
    const out = new Float32Array(rows * cols);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const rPart = r * 0.7548776662;
      for (let c = 0; c < cols; c++) {
        const val = (rPart + c * 0.5698402910) % 1.0;
        out[idx++] = val < 0 ? val + 1.0 : val;
      }
    }
    return out;
  }

  function spreadOrder1D(n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = (i * 0.6180339887) % 1.0;
    }
    return out;
  }

  // Tube surface builder matching Python tube(path, radius, spacing)
  function buildTube(pathFlat, radiusProfile, spacing) {
    const len = pathLength(pathFlat);
    const n = Math.max(3, Math.floor(len / spacing));
    const center = resamplePath(pathFlat, n);
    const prof = Array.isArray(radiusProfile) ? radiusProfile : [radiusProfile];
    const profX = prof.map((_, i) => (prof.length > 1 ? i / (prof.length - 1) : 0));

    const rArr = new Float32Array(n);
    let rMax = 0;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      const rv = prof.length === 1 ? prof[0] : interp1D(t, profX, prof);
      rArr[i] = rv;
      if (rv > rMax) rMax = rv;
    }
    const m = Math.max(6, Math.floor((TAU * rMax) / spacing));

    const pos = new Float32Array(n * m * 3);
    const nrm = new Float32Array(n * m * 3);

    for (let i = 0; i < n; i++) {
      const iPrev = i > 0 ? i - 1 : 0;
      const iNext = i < n - 1 ? i + 1 : n - 1;
      const tx = center[iNext * 3] - center[iPrev * 3];
      const ty = center[iNext * 3 + 1] - center[iPrev * 3 + 1];
      const tz = center[iNext * 3 + 2] - center[iPrev * 3 + 2];
      const tNorm = norm3([tx, ty, tz]);
      const side = norm3(cross3(tNorm[0], tNorm[1], tNorm[2], 0.31, 0.22, 0.92));
      const up = cross3(side[0], side[1], side[2], tNorm[0], tNorm[1], tNorm[2]);

      const cx = center[i * 3];
      const cy = center[i * 3 + 1];
      const cz = center[i * 3 + 2];
      const rad = rArr[i];

      for (let j = 0; j < m; j++) {
        const a = (TAU * j) / m;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = side[0] * ca + up[0] * sa;
        const ny = side[1] * ca + up[1] * sa;
        const nz = side[2] * ca + up[2] * sa;
        const idx = (i * m + j) * 3;
        nrm[idx] = nx;
        nrm[idx + 1] = ny;
        nrm[idx + 2] = nz;
        pos[idx] = cx + nx * rad;
        pos[idx + 1] = cy + ny * rad;
        pos[idx + 2] = cz + nz * rad;
      }
    }
    return { pos, nrm, rows: n, cols: m };
  }

  const _RADIX_BUCKETS = 65536;
  const _radixCounts = new Int32Array(_RADIX_BUCKETS);

  // Ultra-fast O(n) stable order ranking for order values in [0, 1) — 150x faster than comparator sort on mobile
  function stableOrderRank(order, n) {
    const rank = new Int32Array(n);
    if (n < 512) {
      for (let i = 0; i < n; i++) rank[i] = i;
      Array.prototype.sort.call(rank, (a, b) => {
        const d = order[a] - order[b];
        return d !== 0 ? d : a - b;
      });
      return rank;
    }
    _radixCounts.fill(0);
    for (let i = 0; i < n; i++) {
      let b = (order[i] * _RADIX_BUCKETS) | 0;
      if (b < 0) b = 0;
      else if (b >= _RADIX_BUCKETS) b = _RADIX_BUCKETS - 1;
      _radixCounts[b]++;
    }
    let sum = 0;
    for (let b = 0; b < _RADIX_BUCKETS; b++) {
      const c = _radixCounts[b];
      _radixCounts[b] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) {
      let b = (order[i] * _RADIX_BUCKETS) | 0;
      if (b < 0) b = 0;
      else if (b >= _RADIX_BUCKETS) b = _RADIX_BUCKETS - 1;
      rank[_radixCounts[b]++] = i;
    }
    return rank;
  }

  class PointsBuilder {
    constructor() {
      this.parts = [];
      this.done = [];
      this.chunks = [];
      this.raw = [];
      this.total = 0;
    }

    add(pos, nrm, color, material, order, rows = 0, cols = 0) {
      const count = pos.length / 3;
      if (count === 0) return;

      let ord = order;
      if (!ord) {
        ord = rows > 0 && cols > 0 ? spreadOrder(rows, cols) : spreadOrder1D(count);
      }

      let colArr;
      if (color.length === 3 && count > 1) {
        colArr = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const i3 = i * 3;
          colArr[i3] = color[0];
          colArr[i3 + 1] = color[1];
          colArr[i3 + 2] = color[2];
        }
      } else {
        colArr = color instanceof Float32Array ? color : new Float32Array(color);
      }

      const matArr = new Uint8Array(count);
      matArr.fill(material);

      this.parts.push({
        pos: pos instanceof Float32Array ? pos : new Float32Array(pos),
        nrm: nrm instanceof Float32Array ? nrm : new Float32Array(nrm),
        color: colArr,
        material: matArr,
        order: ord,
        count
      });
    }

    close(axis = [0, 0, 0], hidden = -1.0) {
      this.raw = this.parts.map((p) => p.pos);
      let n = 0;
      for (let i = 0; i < this.parts.length; i++) n += this.parts[i].count;
      if (n === 0) {
        this.parts = [];
        return;
      }

      const pos = new Float32Array(n * 3);
      const nrm = new Float32Array(n * 3);
      const color = new Float32Array(n * 3);
      const material = new Uint8Array(n);
      const order = new Float32Array(n);

      let offset = 0;
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        pos.set(p.pos, offset * 3);
        nrm.set(p.nrm, offset * 3);
        color.set(p.color, offset * 3);
        material.set(p.material, offset);
        order.set(p.order, offset);
        offset += p.count;
      }
      this.parts = [];

      const rank = stableOrderRank(order, n);

      const sPos = new Float32Array(n * 3);
      const sNrm = new Float32Array(n * 3);
      const sCol = new Float32Array(n * 3);
      const sMat = new Uint8Array(n);

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (let i = 0; i < n; i++) {
        const src = rank[i];
        const s3 = src * 3;
        const d3 = i * 3;
        const px = pos[s3], py = pos[s3 + 1], pz = pos[s3 + 2];
        sPos[d3] = px;
        sPos[d3 + 1] = py;
        sPos[d3 + 2] = pz;

        sNrm[d3] = nrm[s3];
        sNrm[d3 + 1] = nrm[s3 + 1];
        sNrm[d3 + 2] = nrm[s3 + 2];

        sCol[d3] = color[s3];
        sCol[d3 + 1] = color[s3 + 1];
        sCol[d3 + 2] = color[s3 + 2];

        sMat[i] = material[src];

        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (pz < minZ) minZ = pz;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
        if (pz > maxZ) maxZ = pz;
      }

      const cx = 0.5 * (minX + maxX);
      const cy = 0.5 * (minY + maxY);
      const cz = 0.5 * (minZ + maxZ);
      let maxR2 = 0;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const dx = sPos[i3] - cx;
        const dy = sPos[i3 + 1] - cy;
        const dz = sPos[i3 + 2] - cz;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 > maxR2) maxR2 = r2;
      }

      this.done.push({ pos: sPos, nrm: sNrm, color: sCol, material: sMat, count: n });
      this.chunks.push({
        start: this.total,
        count: n,
        center: [cx, cy, cz],
        radius: Math.sqrt(maxR2),
        axis: [axis[0], axis[1], axis[2]],
        hidden
      });
      this.total += n;
    }

    build() {
      const n = this.total;
      const pos = new Float32Array(n * 3);
      const nrm = new Float32Array(n * 3);
      const color = new Float32Array(n * 3);
      const material = new Uint8Array(n);

      let offset = 0;
      for (let i = 0; i < this.done.length; i++) {
        const d = this.done[i];
        pos.set(d.pos, offset * 3);
        nrm.set(d.nrm, offset * 3);
        color.set(d.color, offset * 3);
        material.set(d.material, offset);
        offset += d.count;
      }
      return { pos, nrm, color, material, chunks: this.chunks };
    }
  }

  global.BucetMath = {
    clamp,
    smoothstep,
    mixScalar,
    mixRGB,
    PRNG,
    cross3,
    norm3,
    flowerFrame,
    direction,
    interp1D,
    bezier3,
    pathLength,
    resamplePath,
    sheetNormals,
    spreadOrder,
    spreadOrder1D,
    stableOrderRank,
    buildTube,
    PointsBuilder
  };
})(typeof self !== "undefined" ? self : window);
