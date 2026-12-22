(function (global) {
  "use strict";

  const CFG = global.BucetConfig;
  const M = global.BucetMath;

  function visibleFromOutside(posFlat, size) {
    const n = posFlat.length / 3;
    const seen = new Uint8Array(n);
    const views = [[0.0, 0.0]];
    const polars = [0.45, 0.90, 1.35];
    for (let p = 0; p < polars.length; p++) {
      for (let k = 0; k < 10; k++) {
        views.push([polars[p], (CFG.TAU * k) / 10]);
      }
    }

    const xs = new Float32Array(n);
    const depths = new Float32Array(n);
    const ys = new Float32Array(n);
    const cells = new Int32Array(n);

    for (let v = 0; v < views.length; v++) {
      const axis = M.direction(views[v][0], views[v][1]);
      const frame = M.flowerFrame(axis, 0.0);
      let minX = Infinity;
      let minY = Infinity;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const px = posFlat[i3], py = posFlat[i3 + 1], pz = posFlat[i3 + 2];
        const x = px * frame[0] + py * frame[1] + pz * frame[2];
        const depth = px * frame[3] + py * frame[4] + pz * frame[5];
        const y = px * frame[6] + py * frame[7] + pz * frame[8];
        xs[i] = x;
        depths[i] = depth;
        ys[i] = y;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
      }

      let maxCol = 0;
      let maxRow = 0;
      for (let i = 0; i < n; i++) {
        const col = Math.floor((xs[i] - minX) / size);
        const row = Math.floor((ys[i] - minY) / size);
        if (col > maxCol) maxCol = col;
        if (row > maxRow) maxRow = row;
      }
      const stride = maxCol + 1;
      const numCells = (maxRow + 1) * stride;
      const top = new Float32Array(numCells);
      top.fill(-Infinity);

      for (let i = 0; i < n; i++) {
        const col = Math.floor((xs[i] - minX) / size);
        const row = Math.floor((ys[i] - minY) / size);
        const c = row * stride + col;
        cells[i] = c;
        if (depths[i] > top[c]) top[c] = depths[i];
      }
      for (let i = 0; i < n; i++) {
        if (depths[i] >= top[cells[i]] - 0.04) seen[i] = 1;
      }
    }
    return seen;
  }

  function buildRose(points, axis, light, dark, spin, spacing, lilyDirs, kept) {
    const frame = M.flowerFrame(axis, spin);
    const dc = CFG.DOME_CENTER;
    const ox = dc[0] + axis[0] * 1.60;
    const oy = dc[1] + axis[1] * 1.60;
    const oz = dc[2] + axis[2] * 1.60;
    const petals = 17;
    const cos050 = Math.cos(0.50);
    const cos018 = Math.cos(0.18);

    for (let k = 0; k < petals; k++) {
      const q = k / (petals - 1);
      const reach = CFG.ROSE_SIZE * (0.95 + 0.22 * q);
      const span = 1.35 - 0.50 * q;
      const ns = Math.max(6, Math.floor((0.75 * reach) / spacing));
      const nu = Math.max(6, Math.floor((2 * span * CFG.ROSE_SIZE * (0.25 + 0.75 * q)) / spacing));

      const total = ns * nu;
      const pos = new Float32Array(total * 3);
      const color = new Float32Array(total * 3);
      const lean = ((3 + 62 * Math.pow(q, 1.15)) * Math.PI) / 180;
      const sinLean = Math.sin(lean);
      const cosLean = Math.cos(lean);
      const sinK = 0.08 * Math.sin(k * 2.1);

      let idx = 0;
      for (let is = 0; is < ns; is++) {
        const s = 0.25 + (0.75 * is) / (ns - 1);
        const sm62 = M.smoothstep(0.62, 1.0, s);
        const curl = 0.55 * q * sm62;
        const tone = M.clamp(sm62 * (0.85 + 0.15 * q) + sinK, 0, 1);

        for (let iu = 0; iu < nu; iu++) {
          const u = -1 + (2 * iu) / (nu - 1);
          const edge = 1.0 - 0.20 * Math.pow(Math.abs(u), 2.6);
          const radius =
            0.035 + 0.11 * q + reach * s * edge * sinLean * 0.80 + 0.11 * curl + 0.03 * u * (1 - 0.4 * q);
          const height =
            reach * s * edge * cosLean * (1.0 - 0.12 * q) - 0.09 * curl + 0.06 * (1 - q);
          const angle = CFG.GOLDEN * k + u * span;
          const lx = radius * Math.cos(angle);
          const ly = height;
          const lz = radius * Math.sin(angle);

          const px = ox + lx * frame[0] + ly * frame[3] + lz * frame[6];
          const py = oy + lx * frame[1] + ly * frame[4] + lz * frame[7];
          const pz = oz + lx * frame[2] + ly * frame[5] + lz * frame[8];

          const i3 = idx * 3;
          pos[i3] = px;
          pos[i3 + 1] = py;
          pos[i3 + 2] = pz;

          const dx = px - dc[0], dy = py - dc[1], dz = pz - dc[2];
          const dl = Math.hypot(dx, dy, dz) || 1e-9;
          const ndx = dx / dl, ndy = dy / dl, ndz = dz / dl;
          let maxCover = -1;
          for (let l = 0; l < lilyDirs.length; l++) {
            const ld = lilyDirs[l];
            const dot = ndx * ld[0] + ndy * ld[1] + ndz * ld[2];
            if (dot > maxCover) maxCover = dot;
          }

          const occ1 = 1.0 - 0.28 * M.smoothstep(cos050, cos018, maxCover);
          const occ2 = 1.0 - 0.45 * M.smoothstep(0.70, 1.22, radius / CFG.ROSE_SIZE);
          const mult = occ1 * occ2;

          color[i3] = (dark[0] + (light[0] - dark[0]) * tone) * mult;
          color[i3 + 1] = (dark[1] + (light[1] - dark[1]) * tone) * mult;
          color[i3 + 2] = (dark[2] + (light[2] - dark[2]) * tone) * mult;
          idx++;
        }
      }

      const nrm = M.sheetNormals(pos, ns, nu);
      const ord = M.spreadOrder(ns, nu);

      if (kept && kept[k]) {
        const mask = kept[k];
        let keepCount = 0;
        for (let i = 0; i < total; i++) if (mask[i]) keepCount++;
        if (keepCount > 0) {
          const fPos = new Float32Array(keepCount * 3);
          const fNrm = new Float32Array(keepCount * 3);
          const fCol = new Float32Array(keepCount * 3);
          const fOrd = new Float32Array(keepCount);
          let j = 0;
          for (let i = 0; i < total; i++) {
            if (!mask[i]) continue;
            const i3 = i * 3;
            const j3 = j * 3;
            fPos[j3] = pos[i3]; fPos[j3 + 1] = pos[i3 + 1]; fPos[j3 + 2] = pos[i3 + 2];
            fNrm[j3] = nrm[i3]; fNrm[j3 + 1] = nrm[i3 + 1]; fNrm[j3 + 2] = nrm[i3 + 2];
            fCol[j3] = color[i3]; fCol[j3 + 1] = color[i3 + 1]; fCol[j3 + 2] = color[i3 + 2];
            fOrd[j] = ord[i];
            j++;
          }
          points.add(fPos, fNrm, fCol, CFG.ROSE_M, fOrd);
        }
      } else {
        points.add(pos, nrm, color, CFG.ROSE_M, ord);
      }
    }
    points.close(axis, -0.60);
  }

  function roseVisibility(spacing) {
    const sample = new M.PointsBuilder();
    const up = [0, 1, 0];
    buildRose(sample, up, CFG.ROSE_PINK, CFG.ROSE_PINK_DARK, 0.0, spacing, [up], null);

    let total = 0;
    for (let i = 0; i < sample.raw.length; i++) total += sample.raw[i].length / 3;
    const allPos = new Float32Array(total * 3);
    let offset = 0;
    for (let i = 0; i < sample.raw.length; i++) {
      allPos.set(sample.raw[i], offset);
      offset += sample.raw[i].length;
    }
    const seen = visibleFromOutside(allPos, spacing * 2.0);
    const splits = [];
    let pOff = 0;
    for (let i = 0; i < sample.raw.length; i++) {
      const cnt = sample.raw[i].length / 3;
      splits.push(seen.subarray(pOff, pOff + cnt));
      pOff += cnt;
    }
    return splits;
  }

  function buildLeaves(points, spacing, roseDirs, leavesSpec) {
    const dc = CFG.DOME_CENTER;
    const count = Math.floor((CFG.TAU * 2 * 1.56 * 1.56) / Math.pow(1.3 * spacing, 2));
    const dList = [];
    const colList = [];
    const nearestList = [];
    const cos020 = Math.cos(0.20);

    for (let i = 0; i < count; i++) {
      const h = 1.0 - (2.0 * (i + 0.5)) / count;
      if (h <= -0.37) continue;
      const turnAngle = CFG.GOLDEN * i;
      const ring = Math.sqrt(Math.max(0, 1.0 - h * h));
      const dx = ring * Math.sin(turnAngle);
      const dy = h;
      const dz = ring * Math.cos(turnAngle);

      const az = Math.atan2(dx, dz);
      const polar = Math.acos(M.clamp(dy, -1, 1));
      const tone = 0.28 + 0.22 * Math.sin(9 * az + 14 * polar) * Math.sin(17 * polar - 4 * az);
      const cr = (CFG.LEAF_DARK[0] + (CFG.LEAF_LIGHT[0] - CFG.LEAF_DARK[0]) * tone) * 0.6;
      const cg = (CFG.LEAF_DARK[1] + (CFG.LEAF_LIGHT[1] - CFG.LEAF_DARK[1]) * tone) * 0.6;
      const cb = (CFG.LEAF_DARK[2] + (CFG.LEAF_LIGHT[2] - CFG.LEAF_DARK[2]) * tone) * 0.6;

      let bestK = 0;
      let bestDot = -Infinity;
      for (let k = 0; k < roseDirs.length; k++) {
        const rd = roseDirs[k];
        const dot = dx * rd[0] + dy * rd[1] + dz * rd[2];
        if (dot > bestDot) {
          bestDot = dot;
          bestK = k;
        }
      }
      dList.push(dx, dy, dz);
      colList.push(cr, cg, cb);
      nearestList.push(bestK, bestDot);
    }

    const mCount = nearestList.length / 2;
    for (let k = 0; k < roseDirs.length; k++) {
      let mineCount = 0;
      for (let i = 0; i < mCount; i++) {
        if (nearestList[i * 2] === k && nearestList[i * 2 + 1] < cos020) mineCount++;
      }
      if (mineCount === 0) continue;
      const fPos = new Float32Array(mineCount * 3);
      const fNrm = new Float32Array(mineCount * 3);
      const fCol = new Float32Array(mineCount * 3);
      let j = 0;
      for (let i = 0; i < mCount; i++) {
        if (nearestList[i * 2] !== k || nearestList[i * 2 + 1] >= cos020) continue;
        const i3 = i * 3;
        const j3 = j * 3;
        const dx = dList[i3], dy = dList[i3 + 1], dz = dList[i3 + 2];
        fPos[j3] = dc[0] + dx * 1.56;
        fPos[j3 + 1] = dc[1] + dy * 1.56;
        fPos[j3 + 2] = dc[2] + dz * 1.56;
        fNrm[j3] = dx; fNrm[j3 + 1] = dy; fNrm[j3 + 2] = dz;
        fCol[j3] = colList[i3]; fCol[j3 + 1] = colList[i3 + 1]; fCol[j3 + 2] = colList[i3 + 2];
        j++;
      }
      points.add(fPos, fNrm, fCol, CFG.LEAF_M);
      points.close(roseDirs[k], -0.45);
    }

    // Outer leaves
    for (let l = 0; l < leavesSpec.length; l++) {
      const spec = leavesSpec[l];
      const axis = [spec[0], spec[1], spec[2]];
      const rSide = spec[3];
      const length = spec[4];
      const width = spec[5];
      const toneJit = spec[6];

      let side = M.norm3(M.cross3(axis[0], axis[1], axis[2], 0, 1, 0));
      const c2 = M.cross3(axis[0], axis[1], axis[2], side[0], side[1], side[2]);
      side = M.norm3([side[0] + rSide * c2[0], side[1] + rSide * c2[1], side[2] + rSide * c2[2]]);
      const back = M.cross3(side[0], side[1], side[2], axis[0], axis[1], axis[2]);

      const ns = Math.max(8, Math.floor(length / spacing));
      const nv = Math.max(5, Math.floor((2 * width) / spacing));
      const grid = new Float32Array(ns * nv * 3);
      const color = new Float32Array(ns * nv * 3);

      let idx = 0;
      for (let is = 0; is < ns; is++) {
        const s = is / (ns - 1);
        const w = width * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.8);
        const dist = 1.45 + length * s;

        for (let iv = 0; iv < nv; iv++) {
          const v = -1 + (2 * iv) / (nv - 1);
          const wv = w * v;
          const bk = 0.22 * s * s + 0.05 * Math.abs(v);
          const i3 = idx * 3;
          grid[i3] = dc[0] + axis[0] * dist + side[0] * wv + back[0] * bk;
          grid[i3 + 1] = dc[1] + axis[1] * dist + side[1] * wv + back[1] * bk;
          grid[i3 + 2] = dc[2] + axis[2] * dist + side[2] * wv + back[2] * bk;

          const tone = M.clamp(0.35 + 0.45 * s - 0.35 * Math.exp(-Math.pow(v / 0.22, 2)) + toneJit, 0, 1);
          M.mixRGB(color, i3, CFG.LEAF_DARK, CFG.LEAF_LIGHT, tone);
          idx++;
        }
      }
      points.add(grid, M.sheetNormals(grid, ns, nv), color, CFG.LEAF_M, null, ns, nv);
      points.close();
    }
  }

  function buildPaper(points, spacing) {
    const stops = [0.0, 0.10, 0.16, 0.50, 0.78, 1.0, 1.2];
    const radii = [0.95, 0.42, 0.36, 1.34, 2.16, 2.76, 3.18];
    const heights = [-5.15, -4.42, -4.10, -2.10, -0.80, 0.02, 0.52];
    const layers = [
      [5, 0.2, 0.0],
      [6, 0.75, 0.09]
    ];
    const edgeTint = [255, 226, 232];

    for (let layer = 0; layer < 2; layer++) {
      const corners = layers[layer][0];
      const turn = layers[layer][1];
      const gap = layers[layer][2];

      const na = Math.floor((CFG.TAU * 2.5) / spacing);
      const ns = Math.floor(6.4 / spacing);
      const total = ns * na;

      const grid = new Float32Array(total * 3);
      const color = new Float32Array(total * 3);
      const qGrid = new Float32Array(total);
      const rGrid = new Float32Array(total);
      const aArr = new Float32Array(na);
      const wedgeArr = new Float32Array(na);
      const foldArr = new Float32Array(na);

      for (let ia = 0; ia < na; ia++) {
        const a = (CFG.TAU * ia) / na;
        aArr[ia] = a;
        const frac = ((a / CFG.TAU) * corners + turn) % 1.0;
        wedgeArr[ia] = Math.pow(Math.abs((frac < 0 ? frac + 1 : frac) * 2 - 1), 1.2);
        foldArr[ia] = Math.sin(a * corners * 3 + 1.4 * layer) + 0.5 * Math.sin(a * corners * 5 + 2.0);
      }

      let idx = 0;
      for (let is = 0; is < ns; is++) {
        const s = is / (ns - 1);
        const smS = M.smoothstep(0.35, 1.0, s);
        const edgeMix = 0.75 * M.smoothstep(0.975, 0.99, s);

        for (let ia = 0; ia < na; ia++) {
          const a = aArr[ia];
          const fold = foldArr[ia];
          const q = s * (0.84 + (0.25 - 0.05 * layer) * wedgeArr[ia]);
          qGrid[idx] = q;

          let r = M.interp1D(q, stops, radii) + gap * M.smoothstep(0.2, 0.8, q);
          r *=
            1 +
            0.040 * fold * M.smoothstep(0.02, 0.35, q) * (1 - 0.45 * q) +
            0.05 * fold * M.smoothstep(0.12, 0.0, q);
          rGrid[idx] = r;

          const y = M.interp1D(q, stops, heights) - 0.10 * layer * M.smoothstep(0.3, 0.9, q);
          const i3 = idx * 3;
          grid[i3] = r * Math.sin(a);
          grid[i3 + 1] = y;
          grid[i3 + 2] = r * Math.cos(a);

          const tone = M.clamp(
            0.62 + 0.10 * fold + 0.22 * smS - 0.45 * Math.exp(-Math.pow((q - 0.14) / 0.06, 2)),
            0,
            1
          );
          M.mixRGB(color, i3, CFG.PAPER_DARK, CFG.PAPER_LIGHT, tone);
          if (edgeMix > 0) {
            color[i3] += (edgeTint[0] - color[i3]) * edgeMix;
            color[i3 + 1] += (edgeTint[1] - color[i3 + 1]) * edgeMix;
            color[i3 + 2] += (edgeTint[2] - color[i3 + 2]) * edgeMix;
          }
          idx++;
        }
      }

      const nrm = M.sheetNormals(grid, ns, na);
      const order = M.spreadOrder(ns, na);
      const keep = new Uint8Array(total);
      for (let i = 0; i < total; i++) {
        keep[i] = ((order[i] * 7.0) % 1.0) < (1.15 * rGrid[i]) / 2.9 ? 1 : 0;
      }

      const rSplits = 14;
      const cSplits = 24;
      for (let rs = 0; rs < rSplits; rs++) {
        const r0 = Math.floor((rs * ns) / rSplits);
        const r1 = Math.floor(((rs + 1) * ns) / rSplits);
        for (let cs = 0; cs < cSplits; cs++) {
          const c0 = Math.floor((cs * na) / cSplits);
          const c1 = Math.floor(((cs + 1) * na) / cSplits);

          let cnt = 0;
          let qSum = 0;
          const totalSub = (r1 - r0) * (c1 - c0);
          for (let r = r0; r < r1; r++) {
            const rowOff = r * na;
            for (let c = c0; c < c1; c++) {
              const gIdx = rowOff + c;
              qSum += qGrid[gIdx];
              if (keep[gIdx]) cnt++;
            }
          }
          if (cnt === 0) continue;

          const fPos = new Float32Array(cnt * 3);
          const fNrm = new Float32Array(cnt * 3);
          const fCol = new Float32Array(cnt * 3);
          const fOrd = new Float32Array(cnt);
          let j = 0;
          for (let r = r0; r < r1; r++) {
            const rowOff = r * na;
            for (let c = c0; c < c1; c++) {
              const gIdx = rowOff + c;
              if (!keep[gIdx]) continue;
              const g3 = gIdx * 3;
              const j3 = j * 3;
              fPos[j3] = grid[g3]; fPos[j3 + 1] = grid[g3 + 1]; fPos[j3 + 2] = grid[g3 + 2];
              fNrm[j3] = nrm[g3]; fNrm[j3 + 1] = nrm[g3 + 1]; fNrm[j3 + 2] = nrm[g3 + 2];
              fCol[j3] = color[g3]; fCol[j3 + 1] = color[g3 + 1]; fCol[j3 + 2] = color[g3 + 2];
              fOrd[j] = order[gIdx];
              j++;
            }
          }

          let aSum = 0;
          for (let c = c0; c < c1; c++) aSum += aArr[c];
          const middle = aSum / Math.max(1, c1 - c0);
          const inner = qSum / Math.max(1, totalSub) < 0.70;
          points.add(fPos, fNrm, fCol, CFG.PAPER_M, fOrd);
          points.close(inner ? [Math.sin(middle), 0.0, Math.cos(middle)] : [0.0, 0.0, 0.0], -0.15);
        }
      }
    }
  }

  function buildRibbon(points, spacing) {
    const na = Math.floor((CFG.TAU * 0.5) / spacing);
    const nh = Math.max(6, Math.floor(0.34 / spacing));
    const band = new Float32Array(nh * na * 3);
    const bCol = new Float32Array(nh * na * 3);

    let idx = 0;
    for (let ih = 0; ih < nh; ih++) {
      const h = -1 + (2 * ih) / (nh - 1);
      const r = 0.44 + 0.03 * Math.cos(h * 2.5);
      const y = -4.22 + 0.17 * h;
      const tone = M.clamp(0.80 + 0.2 * Math.sin(h * 9), 0, 1);

      for (let ia = 0; ia < na; ia++) {
        const a = (CFG.TAU * ia) / na;
        const i3 = idx * 3;
        band[i3] = r * Math.sin(a);
        band[i3 + 1] = y;
        band[i3 + 2] = r * Math.cos(a);
        M.mixRGB(bCol, i3, CFG.RIBBON_DARK, CFG.RIBBON_LIGHT, tone);
        idx++;
      }
    }
    points.add(band, M.sheetNormals(band, nh, na), bCol, CFG.RIBBON_M, null, nh, na);

    const fx = 0.0, fy = -4.20, fz = 0.52;
    const signs = [-1, 1];
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const sign = signs[sIdx];
      const loop = M.bezier3(
        [[0, 0, 0], [sign * 0.85, 0.80, 0.16], [sign * 1.45, -0.25, 0.20], [0, 0, 0.10]],
        60
      );
      const tail = M.bezier3(
        [[0, 0, 0.05], [sign * 0.20, -0.35, 0.22], [sign * 0.28, -0.75, 0.20], [sign * 0.62, -1.22, 0.30]],
        40
      );
      const specs = [
        [loop, 0.17, true],
        [tail, 0.13, false]
      ];
      for (let p = 0; p < 2; p++) {
        const path = specs[p][0];
        const width = specs[p][1];
        const isLoop = specs[p][2];
        const n = Math.max(4, Math.floor(M.pathLength(path) / spacing));
        const center = M.resamplePath(path, n);
        const nv = Math.max(6, Math.floor((2 * width) / spacing));

        const grid = new Float32Array(n * nv * 3);
        const col = new Float32Array(n * nv * 3);
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1);
          const iPrev = i > 0 ? i - 1 : 0;
          const iNext = i < n - 1 ? i + 1 : n - 1;
          const gx = center[iNext * 3] - center[iPrev * 3];
          const gy = center[iNext * 3 + 1] - center[iPrev * 3 + 1];
          const gz = center[iNext * 3 + 2] - center[iPrev * 3 + 2];
          const flat = M.norm3(M.cross3(gx, gy, gz, 0, 0, 1));
          const across = M.norm3([0.75 * flat[0], 0.75 * flat[1], 0.75 * flat[2] + 0.66]);

          const pinch = isLoop ? M.smoothstep(1.0, 0.7, t) : 1.0;
          const w = width * (0.35 + 0.65 * M.smoothstep(0, 0.3, t) * pinch);
          const cx = fx + center[i * 3];
          const cy = fy + center[i * 3 + 1];
          const cz = fz + center[i * 3 + 2];

          for (let iv = 0; iv < nv; iv++) {
            const v = -1 + (2 * iv) / (nv - 1);
            const wv = w * v;
            const g3 = (i * nv + iv) * 3;
            grid[g3] = cx + across[0] * wv;
            grid[g3 + 1] = cy + across[1] * wv;
            grid[g3 + 2] = cz + across[2] * wv;
            const tone = M.clamp(0.55 + 0.45 * Math.abs(v) + 0.2 * Math.sin(5 * t), 0, 1);
            M.mixRGB(col, g3, CFG.RIBBON_DARK, CFG.RIBBON_LIGHT, tone);
          }
        }
        points.add(grid, M.sheetNormals(grid, n, nv), col, CFG.RIBBON_M, null, n, nv);
      }
    }

    // Center knot sphere
    const rng = new M.PRNG(101);
    const knotN = 700;
    const kPos = new Float32Array(knotN * 3);
    const kNrm = new Float32Array(knotN * 3);
    for (let i = 0; i < knotN; i++) {
      const b = M.norm3([rng.normal(), rng.normal(), rng.normal()]);
      const i3 = i * 3;
      kNrm[i3] = b[0]; kNrm[i3 + 1] = b[1]; kNrm[i3 + 2] = b[2];
      kPos[i3] = fx + b[0] * 0.13;
      kPos[i3 + 1] = fy + b[1] * 0.15;
      kPos[i3 + 2] = fz + 0.08 + b[2] * 0.11;
    }
    points.add(kPos, kNrm, CFG.RIBBON_LIGHT, CFG.RIBBON_M);
    points.close();
  }

  global.BucetGeometry = {
    roseVisibility,
    buildRose,
    buildLeaves,
    buildPaper,
    buildRibbon
  };
})(typeof self !== "undefined" ? self : window);
