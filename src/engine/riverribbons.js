// RIVERS: where the rivers really run, and far-field ribbons for drawing them.
// No three.js here (riverribbonmesh.js draws them), so node tests can use it.
//
// planet.js draws a river where the warped copy of a point (PlanetShape
// riverWarp: the meanders) lies near the map's straight stretch A -> B. The
// warp can fold, so it cannot simply be undone; instead the river's real
// centreline is traced as the curve where the warped point's sideways offset
// from the stretch is zero (a level set), step by step:
//   traceRiver(shape, map, A, step) -> { pts: Float64Array of x, y, z, t per
//     point (unit directions; t = 0..1 along the map stretch), n }
//   riverPointAt(shape, map, A, t, out) -> a point on the real centreline
// Ribbons: a strip along each traced river at its water level, the true
// channel width (riverribbonmesh.js widens it to at least a pixel or so and
// fades it where the ground's own voxel water takes over):
//   ribbonGeometry(shape, map, rivers, step, origin) -> typed arrays
//   deltaRibbons(shape, map, k, step) -> the channels of delta k, same form
//   segmentsByTile(map, cells, qMin) -> Map of tile key -> map points A

import { R } from './planet.js';
import { sampleMap, sampleMapCubic, DS, FACES, RIVER_MIN } from './tectonics.js';
import { channelWidth } from './rivers.js';
import { iceSheetAt } from './landforms/ice-glacier.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (v) => v - Math.floor(v);
const W = [0, 0, 0];

// The frame of the map stretch A -> B: unit vectors e1 (A), e2 (along, at A),
// n (left of the stretch), and its length (m).
function frameOf(map, A, B, F) {
  const P = map.P;
  const ax = P[A * 3], ay = P[A * 3 + 1], az = P[A * 3 + 2];
  const bx = P[B * 3], by = P[B * 3 + 1], bz = P[B * 3 + 2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const al = Math.hypot(ax, ay, az);
  F.e1x = ax / al; F.e1y = ay / al; F.e1z = az / al;
  F.e2x = ny * F.e1z - nz * F.e1y; F.e2y = nz * F.e1x - nx * F.e1z; F.e2z = nx * F.e1y - ny * F.e1x;
  F.nx = nx; F.ny = ny; F.nz = nz;
  F.L = R * Math.atan2(nl, ax * bx + ay * by + az * bz);
  return F;
}
const FR = { e1x: 0, e1y: 0, e1z: 0, e2x: 0, e2y: 0, e2z: 0, nx: 0, ny: 0, nz: 0, L: 1 };
// The warped point of direction (x, y, z) in the frame: FV[0] = sideways (m, + left), FV[1] = along (m).
const FV = [0, 0];
function warpUV(shape, map, F, x, y, z) {
  const g = map.glac ? sampleMap(map, map.glac, x, y, z) : 0;
  shape.riverWarp(x, y, z, g, W);
  FV[0] = (W[0] * F.nx + W[1] * F.ny + W[2] * F.nz) * R;
  FV[1] = R * Math.atan2(W[0] * F.e2x + W[1] * F.e2y + W[2] * F.e2z, W[0] * F.e1x + W[1] * F.e1y + W[2] * F.e1z);
  return FV;
}
// the direction at fraction t along the stretch, moved o metres to its left
function onStretch(F, t, o, out) {
  const a = t * F.L / R, ca = Math.cos(a), sa = Math.sin(a), b = o / R;
  let x = F.e1x * ca + F.e2x * sa + F.nx * b, y = F.e1y * ca + F.e2y * sa + F.ny * b, z = F.e1z * ca + F.e2z * sa + F.nz * b;
  const l = Math.hypot(x, y, z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}

// A point of the real centreline across the stretch at fraction t: the
// sideways offset of the warped point changes sign somewhere within the
// meanders' reach (the warp moves points at most ~2.6 km), and the crossing
// nearest the stretch is refined by bisection. Returns its t (or NaN).
const SP = [0, 0, 0];
function acquire(shape, map, F, t, out) {
  let prev = NaN, prevO = 0, bestO = NaN, bestLo = 0, bestHi = 0;
  for (let o = -3200; o <= 3200; o += 100) {
    onStretch(F, t, o, SP);
    const f = warpUV(shape, map, F, SP[0], SP[1], SP[2])[0];
    if (prev === prev && (prev <= 0) !== (f <= 0)) {
      const mid = 0.5 * (prevO + o);
      if (!(Math.abs(mid) >= Math.abs(bestO))) { bestO = mid; bestLo = prevO; bestHi = o; }
    }
    prev = f; prevO = o;
  }
  if (bestO !== bestO) return NaN;
  onStretch(F, t, bestLo, SP);
  let flo = warpUV(shape, map, F, SP[0], SP[1], SP[2])[0];
  let lo = bestLo, hi = bestHi;
  for (let k = 0; k < 14; k++) {
    const m = 0.5 * (lo + hi);
    onStretch(F, t, m, SP);
    const f = warpUV(shape, map, F, SP[0], SP[1], SP[2])[0];
    if ((f <= 0) === (flo <= 0)) { lo = m; flo = f; } else hi = m;
  }
  onStretch(F, t, 0.5 * (lo + hi), out);
  return warpUV(shape, map, F, out[0], out[1], out[2])[1] / F.L;
}

// A point on the real centreline of the river from map point A at fraction t
// along its stretch. out <- unit direction; returns out (NaNs if not found).
export function riverPointAt(shape, map, A, t, out = [0, 0, 0]) {
  frameOf(map, A, map.rec[A], FR);
  const tt = acquire(shape, map, FR, t, out);
  if (tt !== tt) out[0] = out[1] = out[2] = NaN;
  return out;
}

// Trace the real centreline of the river from map point A to its receiver,
// in steps of about `step` metres, from t0 (where a spring starts it) to the
// end of the stretch. pts holds x, y, z, t for each point.
const T1 = [0, 0, 0], T2 = [0, 0, 0], PQ = [0, 0, 0];
export function traceRiver(shape, map, A, step, t0 = 0) {
  const B = map.rec[A];
  const F = frameOf(map, A, B, { ...FR });
  const L = F.L, maxN = Math.ceil(3 * L * (1 - t0) / step) + 8;
  const pts = new Float64Array(maxN * 4);
  let n = 0;
  const p = [0, 0, 0];
  let t = acquire(shape, map, F, t0, p), tmax = Math.max(t, t0), tAcq = t0;
  if (t !== t) return { pts, n: 0 };
  const push = (x, y, z, tt) => { pts[n * 4] = x; pts[n * 4 + 1] = y; pts[n * 4 + 2] = z; pts[n * 4 + 3] = tt; n++; };
  if (t >= 0) push(p[0], p[1], p[2], Math.min(1, t));
  let dx = 0, dy = 0, dz = 0, have = false, lost = 0, why = '';
  const h = Math.min(20, step * 0.25) / R;
  let iters = 0, stall = 0;
  while (n < maxN && tmax < 1) {
    if (++iters > 2 * maxN) { why = 'iters'; break; } // a closed loop behind the stretch's start
    // the gradient of the sideways offset, in the ground's tangent plane at p
    let ux = -p[2], uz = p[0], uy = 0; // east-ish
    let ul = Math.hypot(ux, uy, uz);
    if (ul < 1e-6) { ux = 1; uy = 0; uz = 0; ul = 1; }
    ux /= ul; uy /= ul; uz /= ul;
    const vx = p[1] * uz - p[2] * uy, vy = p[2] * ux - p[0] * uz, vz = p[0] * uy - p[1] * ux;
    const f0 = warpUV(shape, map, F, p[0], p[1], p[2])[0];
    const fa = warpUV(shape, map, F, p[0] + ux * h, p[1] + uy * h, p[2] + uz * h)[0];
    const fb = warpUV(shape, map, F, p[0] + vx * h, p[1] + vy * h, p[2] + vz * h)[0];
    const ga = (fa - f0) / (h * R), gb = (fb - f0) / (h * R);
    let gx = ga * ux + gb * vx, gy = ga * uy + gb * vy, gz = ga * uz + gb * vz;
    const gl = Math.hypot(gx, gy, gz);
    if (!(gl > 1e-4)) { why = 'grad'; break; }
    gx /= gl; gy /= gl; gz /= gl;
    // the curve runs across the gradient: up x gradient, either way
    let tx = p[1] * gz - p[2] * gy, ty = p[2] * gx - p[0] * gz, tz = p[0] * gy - p[1] * gx;
    if (have) { if (tx * dx + ty * dy + tz * dz < 0) { tx = -tx; ty = -ty; tz = -tz; } }
    else {
      // at the start: the way that goes down the stretch (t grows)
      T1[0] = p[0] + tx * h * 20; T1[1] = p[1] + ty * h * 20; T1[2] = p[2] + tz * h * 20;
      const tf = warpUV(shape, map, F, T1[0], T1[1], T1[2])[1];
      if (tf < t * L) { tx = -tx; ty = -ty; tz = -tz; }
    }
    // predictor: a step along the curve; corrector: back onto it along the gradient
    let qx = p[0] + tx * step / R, qy = p[1] + ty * step / R, qz = p[2] + tz * step / R;
    let ql = Math.hypot(qx, qy, qz); qx /= ql; qy /= ql; qz /= ql;
    let f = 0, tq = 0;
    for (let k = 0; k < 3; k++) {
      warpUV(shape, map, F, qx, qy, qz);
      f = FV[0]; tq = FV[1] / L;
      if (Math.abs(f) < 0.5) break;
      const s = f / gl / R; // metres off, along the gradient
      qx -= gx * s; qy -= gy * s; qz -= gz * s;
      ql = Math.hypot(qx, qy, qz); qx /= ql; qy /= ql; qz /= ql;
    }
    stall = tq > tmax ? 0 : stall + 1;
    if (Math.abs(f) > 25 || !(Math.abs(tq - t) * L < 3 * step) || tq * L < -3000 || stall > 80) {
      stall = 0;
      // lost the curve (a fold), or it wandered off behind the stretch's
      // start: pick it up again a little further down the stretch
      if (++lost > 20) { why = 'lost'; break; }
      const tn = Math.max(tmax, tAcq) + Math.max(step, 300) / L;
      tAcq = tn;
      if (tn >= 1) { why = 'tn'; break; }
      const tt = acquire(shape, map, F, tn, PQ);
      if (tt !== tt) { why = 'acq'; break; }
      p[0] = PQ[0]; p[1] = PQ[1]; p[2] = PQ[2]; t = tt; tmax = Math.max(tmax, tt); have = false;
      if (tt >= 0) push(p[0], p[1], p[2], Math.min(1, tt));
      continue;
    }
    dx = qx - p[0]; dy = qy - p[1]; dz = qz - p[2]; have = true;
    if (tq >= 1) {
      // the end of the stretch: stop exactly there
      const a = (1 - t) / Math.max(1e-9, tq - t);
      let ex = p[0] + (qx - p[0]) * a, ey = p[1] + (qy - p[1]) * a, ez = p[2] + (qz - p[2]) * a;
      const el = Math.hypot(ex, ey, ez);
      push(ex / el, ey / el, ez / el, 1);
      break;
    }
    p[0] = qx; p[1] = qy; p[2] = qz;
    t = tq; tmax = Math.max(tmax, tq);
    // (behind the stretch's start the water is the stretch above's: not kept)
    if (tq >= 0) push(qx, qy, qz, tq);
  }
  if (!why && n >= maxN) why = 'maxN';
  return { pts, n, why };
}

// The river's flow at fraction t of map point A's stretch, as planet.js
// takes it (springs start small and widen), and its channel's half width.
export function flowAt(map, A, t) {
  const B = map.rec[A];
  let q = map.flow[A] + (map.flow[B] - map.flow[A]) * t * 0.5;
  if (map.spring[A]) { const ts = 0.1 + 0.3 * frac(A * 0.6180339); q *= 0.03 + 0.97 * smooth(ts, ts + 0.35, t); }
  return q;
}
export const springT = (map, A) => (map.spring[A] ? 0.1 + 0.3 * frac(A * 0.6180339) : 0);

// Ribbon strips for the rivers starting at the map points in `rivers` (an
// array or typed array of A), traced every `step` metres, positions relative
// to origin (metres from the moon's centre). Per vertex: position (the
// centreline, at the water's level), aSide (unit vector across), aRiv (half
// width m, flow m³/s, -1 or +1 for the side, 0) and normal (up).
export function ribbonGeometry(shape, map, rivers, step, origin, out = null) {
  const pos = [], side = [], riv = [], nrm = [], idx = [];
  for (const A of rivers) addRiver(shape, map, A, step, origin, pos, side, riv, nrm, idx);
  return finish(pos, side, riv, nrm, idx, out);
}
function finish(pos, side, riv, nrm, idx, out) {
  const o = out || {};
  o.pos = Float32Array.from(pos); o.side = Float32Array.from(side); o.riv = Float32Array.from(riv);
  o.nrm = Float32Array.from(nrm); o.idx = Uint32Array.from(idx);
  return o;
}

// Lift above the water level (m): the strip rides just over the water, and
// the drawing pulls it towards the eye a little (riverribbonmesh.js) instead
// of floating it, so it never z-fights the ground's own water or floor.
const LIFT = 0.3;
// stride: keep every stride-th traced point (the far tiles keep fewer).
export function addRiver(shape, map, A, step, origin, pos, side, riv, nrm, idx, stride = 1) {
  const B = map.rec[A];
  if (B < 0 || map.ocean[A] || map.lake[A] > -1e8) return 0;
  const tr = traceRiver(shape, map, A, step, Math.max(0, springT(map, A) - 0.02));
  const n = tr.n, P = tr.pts;
  if (n < 2) return 0;
  let first = -1, prevOk = false;
  let count = 0, last = -1;
  for (let k = 0; k < n; k++) {
    if (k % stride && k !== n - 1) continue;
    const x = P[k * 4], y = P[k * 4 + 1], z = P[k * 4 + 2], t = P[k * 4 + 3];
    // into the sea: stop where the coast is passed
    const base = sampleMapCubic(map, map.height, x, y, z);
    if (map.ocean[B] && base < -4) { if (count) break; else continue; }
    // under an ice sheet the stream is buried (landforms/ice-glacier.js): no strip
    if (iceSheetAt(shape, x, y, z, base) > 0) { prevOk = false; continue; }
    const q = flowAt(map, A, t);
    // dry desert wadis (landforms/dry-desert.js): small rivers in arid land have no water
    const mAt = shape.moisture(x, y, z), tAt = shape.temperature(y, Math.max(0, base));
    if (mAt < 0.28 && tAt > 2 && q < 450) {
      const arid = smooth(0.32, 0.14, mAt) * smooth(-2, 10, tAt);
      const we = smooth(0.35, 0.75, arid) * smooth(-1, 5, tAt) * (1 - smooth(250, 900, q));
      if (we > 0.5) { prevOk = false; continue; }
    }
    let hw = 0.5 * channelWidth(q);
    if (map.estu) hw = Math.max(hw, shape.estuaryWidth(map, A, B, t, hw));
    const wl = Math.max(map.ocean[B] ? 0 : -1e9, shape.riverSurface(map, A, B, t));
    // across: up x along (from the neighbouring points)
    const k0 = Math.max(0, k - stride), k1 = Math.min(n - 1, k + stride);
    let ax = P[k1 * 4] - P[k0 * 4], ay = P[k1 * 4 + 1] - P[k0 * 4 + 1], az = P[k1 * 4 + 2] - P[k0 * 4 + 2];
    let sx = y * az - z * ay, sy = z * ax - x * az, sz = x * ay - y * ax;
    const sl = Math.hypot(sx, sy, sz);
    if (!(sl > 0)) continue;
    sx /= sl; sy /= sl; sz /= sl;
    const r = R + wl + LIFT;
    const vi = pos.length / 3;
    // a gap in the trace (where it lost the curve): the strip starts again
    if (last >= 0 && Math.hypot(x - P[last * 4], y - P[last * 4 + 1], z - P[last * 4 + 2]) * R > 3 * step * stride) prevOk = false;
    last = k;
    for (const sg of [-1, 1]) {
      pos.push(x * r - origin[0], y * r - origin[1], z * r - origin[2]);
      side.push(sx, sy, sz); riv.push(hw, q, sg, 0); nrm.push(x, y, z);
    }
    if (prevOk) idx.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
    prevOk = true; count++;
    if (first < 0) first = vi;
  }
  return count;
}

// The channels of delta k, as planet.js carves them, at the sea's level.
export function deltaRibbons(shape, map, k, step, origin, pos, side, riv, nrm, idx) {
  const D = map.deltas, o = k * DS;
  const ax = D[o], ay = D[o + 1], az = D[o + 2], dx = D[o + 3], dy = D[o + 4], dz = D[o + 5];
  const sx2 = ay * dz - az * dy, sy2 = az * dx - ax * dz, sz2 = ax * dy - ay * dx;
  const Rd = D[o + 6], half = D[o + 7] / 2, nch = D[o + 8], sd = D[o + 9], flow = D[o + 10];
  for (let c = 0; c < nch; c++) {
    let prevOk = false;
    const npt = Math.ceil(Rd * 1.05 / step);
    for (let s = 1; s <= npt; s++) {
      const dist = s * step;
      const th = ((c + 0.5) / nch - 0.5) * 2 * half * 0.8 * smooth(0, 0.45 * Rd, dist)
        + 0.25 * half * shape.nX(dist / 9000 + c * 3.7 + sd, sd + c, 0.5) * smooth(0, 0.2 * Rd, dist);
      const RdE = Rd * (1 + 0.18 * shape.nX(th * 1.7 + sd, sd, 3.3) + 0.08 * shape.nX(th * 6 + sd, sd + 2, 1.1));
      if (dist > RdE * 1.02) break;
      const along = dist * Math.cos(th) / R, across = dist * Math.sin(th) / R;
      let x = ax + dx * along + sx2 * across, y = ay + dy * along + sy2 * across, z = az + dz * along + sz2 * across;
      const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
      const hwc = 0.5 * channelWidth(flow / nch) * (1 - 0.5 * dist / Rd) * (1 + 0.3 * shape.nX(dist / 3000, c + sd, 2.2));
      // across: perpendicular to the channel's direction (th), along the ground
      const cx = -Math.sin(th), cz = Math.cos(th);
      let px = dx * cx + sx2 * cz, py = dy * cx + sy2 * cz, pz = dz * cx + sz2 * cz;
      const pl = Math.hypot(px, py, pz); px /= pl; py /= pl; pz /= pl;
      const r = R + LIFT;
      const vi = pos.length / 3;
      for (const sg of [-1, 1]) {
        pos.push(x * r - origin[0], y * r - origin[1], z * r - origin[2]);
        side.push(px, py, pz); riv.push(hwc, flow / nch, sg, 1); nrm.push(x, y, z);
      }
      if (prevOk) idx.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
      prevOk = true;
    }
  }
}

// The map points that start a river stretch (flow >= qMin, on land, not in a
// lake), grouped by tiles of cells x cells map cells: key `${face}:${i}:${j}`.
export function segmentsByTile(map, cells, qMin = RIVER_MIN) {
  const S = map.S, N = map.N, ids = map.ids, tiles = new Map(), seen = new Uint8Array(map.n);
  for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const A = ids[f * S * S + j * S + i];
    if (seen[A]) continue; seen[A] = 1;
    if (map.ocean[A] || map.rec[A] < 0 || map.flow[A] < qMin || map.lake[A] > -1e8) continue;
    const key = `${f}:${Math.min(Math.floor(i / cells), Math.floor((N - 1) / cells))}:${Math.min(Math.floor(j / cells), Math.floor((N - 1) / cells))}`;
    let a = tiles.get(key);
    if (!a) tiles.set(key, a = []);
    a.push(A);
  }
  return tiles;
}

// The centre of a tile (unit direction) and its rough radius (m).
export function tileCentre(map, key, cells) {
  const [f, ti, tj] = key.split(':').map(Number);
  const F = FACES[f], N = map.N;
  const ca = ((ti + 0.5) * cells / N) * 2 - 1, cb = ((tj + 0.5) * cells / N) * 2 - 1;
  const a = Math.tan(ca * Math.PI / 4), b = Math.tan(cb * Math.PI / 4);
  let x = F.n[0] + a * F.u[0] + b * F.v[0], y = F.n[1] + a * F.u[1] + b * F.v[1], z = F.n[2] + a * F.u[2] + b * F.v[2];
  const l = Math.hypot(x, y, z);
  return { dir: [x / l, y / l, z / l], radius: R * (Math.PI / 2) * cells / N * 0.75 + 5000 };
}

// RIVERS: the default start. A dry, scenic spot on the bank of a river near
// (lat, lon) degrees: a few river stretches nearest that place are tried, a
// standing point is put 40-200 m beyond the water's edge on either bank, and
// the one with the most relief around it (hills or a valley side, and a
// bigger river) wins. Returns { lat, lon, yaw } (yaw: degrees from north,
// + east, facing the water) or null when there is no river within ~1500 km.
const SPW = [0, 0], SA = [0, 0, 0], SB = [0, 0, 0], SC = [0, 0, 0];
export function riverSpawn(shape, map, latD, lonD, maxTry = 40) {
  if (!map || !map.P) return null;
  const deg = Math.PI / 180;
  const ux = Math.cos(latD * deg) * Math.cos(lonD * deg), uy = Math.sin(latD * deg), uz = Math.cos(latD * deg) * Math.sin(lonD * deg);
  const P = map.P, cand = [];
  for (let A = 0; A < map.n; A++) {
    const B = map.rec[A];
    if (B < 0 || map.ocean[A] || map.ocean[B] || map.lake[A] > -1e8 || map.lake[B] > -1e8 || map.spring[A]) continue;
    if (map.flow[A] < 60 || map.height[A] < 40 || map.height[A] > 1100) continue;
    if (map.glac && map.glac[A] > 0.2) continue;
    if (Math.abs(P[A * 3 + 1]) > 0.75) continue;  // |lat| < ~49°
    const d = Math.hypot(P[A * 3] - ux, P[A * 3 + 1] - uy, P[A * 3 + 2] - uz);
    if (d * R < 1.5e6) cand.push([d, A]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  let best = null, bestScore = -Infinity;
  const hAt = (x, y, z) => { shape.heightWater(x, y, z, 1, SPW); return SPW; };
  for (const [d, A] of cand.slice(0, maxTry)) {
    riverPointAt(shape, map, A, 0.46, SA); riverPointAt(shape, map, A, 0.54, SB); riverPointAt(shape, map, A, 0.5, SC);
    if (SA[0] !== SA[0] || SB[0] !== SB[0] || SC[0] !== SC[0]) continue;
    // across: up x along
    const ax = SB[0] - SA[0], ay = SB[1] - SA[1], az = SB[2] - SA[2];
    let cx = SC[1] * az - SC[2] * ay, cy = SC[2] * ax - SC[0] * az, cz = SC[0] * ay - SC[1] * ax;
    const cl = Math.hypot(cx, cy, cz); if (!(cl > 0)) continue;
    cx /= cl; cy /= cl; cz /= cl;
    const q = flowAt(map, A, 0.5), hw = 0.5 * channelWidth(q);
    const wl = shape.riverSurface(map, A, map.rec[A], 0.5);
    for (const sg of [-1, 1]) for (const off of [40, 90, 200]) {
      const o = sg * (hw + off) / R;
      let x = SC[0] + cx * o, y = SC[1] + cy * o, z = SC[2] + cz * o;
      const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
      const [h, w] = hAt(x, y, z);
      if (!(w < h - 0.5) || h < wl - 1 || h > wl + 60) continue;  // dry, on the bank, not on a cliff top far above
      // relief: the ground 900 m away, four ways
      let relief = 0;
      for (const [ex, ey, ez] of [[cx, cy, cz], [ax, ay, az]]) {
        const el = Math.hypot(ex, ey, ez);
        for (const s of [-1, 1]) {
          const k = s * 900 / R / el;
          let px = x + ex * k, py = y + ey * k, pz = z + ez * k;
          const pl = Math.hypot(px, py, pz);
          relief += Math.min(120, Math.abs(hAt(px / pl, py / pl, pz / pl)[0] - h));
        }
      }
      const score = relief + 25 * Math.log10(q) - off / 20 - d * R / 20000;
      if (score > bestScore) {
        bestScore = score;
        // facing the water: towards -sg across, in compass terms
        const nx = -x * y, ny = 1 - y * y, nz = -z * y, nl = Math.hypot(nx, ny, nz) || 1; // north
        const exx = ny * z - nz * y, exy = nz * x - nx * z, exz = nx * y - ny * x;      // east = N x U
        const fx = -sg * cx, fy = -sg * cy, fz = -sg * cz;
        const yaw = Math.atan2(fx * exx + fy * exy + fz * exz, (fx * nx + fy * ny + fz * nz)) / deg;
        best = { lat: Math.asin(Math.max(-1, Math.min(1, y))) / deg, lon: Math.atan2(z, x) / deg, yaw, A, q, dist: off };
      }
    }
  }
  return best;
}
