// GOTHIC: "gothic profiles", the dark-fantasy landforms (ROCKS.md, "Gothic
// profiles"). Small local changes to the ground's height, on top of the
// terrain that planet.js works out:
//   1. basalt columns: hexagonal prisms 0.6-2 m wide, tops at different heights
//   2. obsidian ridges: sharp-crested glassy ridges with scalloped faces
//   3. slate and schist terraces: thin dark benches on big mountain walls
//   4. ash steppes: flat, smooth plains of ash round the volcanic belts
//   5. peat bogs: flat waterlogged lowland with hummocks and pools
//
// Each profile is pure: it reads only the world position, the map fields of
// its column (a fields object, see makeFields) and the height so far, and
// writes out = { dh: height change (m; the ground's density changes by the
// same, as it is R + h - r), mat: MineralId or -1, w: mask 0..1, wl: water
// level for a pool or -1e9 }. Same seed and position, same answer, whichever
// chunk or worker asks, so there are no seams. Fine parts fade out by
// fields.minWave (the smallest wave the caller wants), so far chunks only
// pay for the broad ones. Every profile returns at once where its mask is 0.

import { MineralId } from './minerals.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { MOON_RADIUS_KM } from '../environment.js';

const GR = MOON_RADIUS_KM * 1000; // metres per unit of the cube faces' coordinates (at a face's centre)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// A context per seed: its own noises and hash seed.
export function makeGothic(seed) {
  const h = hashString(String(seed) + '/gothic');
  const r = mulberry32(h);
  return { seed: h, nA: makeNoise3(r), nB: makeNoise3(r), nC: makeNoise3(r) };
}

// The map fields of one column. planet.js fills these; the tests set them by hand.
//   volc: volcanism 0..1 (the map's volc, raised to 1 on volcano cones)
//   basalt, obsidian, slate: how much the rock here is basalt, young obsidian
//     lava, or slate/schist (0..1, soft at the edges)
//   relief: the mountains' possible relief nearby (m)
//   mw: mountain weight 0..1; moist: 0..1; temp: mean temperature (°C)
//   base: the map's valley-floor height (m); land: 0 at sea, 1 on land
//   minWave: smallest wave wanted (m); baseAt(ux, uy, uz): the map height at
//     another direction (optional; makes bog pools dead flat)
export function makeFields() {
  return { volc: 0, basalt: 0, obsidian: 0, slate: 0, relief: 0, mw: 0, moist: 0, temp: 15, base: 0, land: 1, minWave: 1, baseAt: null };
}
export function makeOut() { return { dh: 0, mat: -1, w: 0, wl: -1e9 }; }
function clear(out) { out.dh = 0; out.mat = -1; out.w = 0; out.wl = -1e9; return 0; }

// ---- masks (0 outside their conditions, smooth at the edges) ----

export function columnsMask(f) {
  if (f.basalt <= 0 || f.volc <= 0.3 || f.land <= 0) return 0;
  return f.basalt * smooth(0.3, 0.42, f.volc) * f.land * (1 - smooth(2, 6, f.minWave));
}
export function obsidianMask(f) {
  if (f.obsidian <= 0 || f.volc <= 0.6 || f.land <= 0) return 0;
  return f.obsidian * smooth(0.6, 0.72, f.volc) * f.land;
}
export function terraceMask(f, h) {
  if (f.slate <= 0 || f.relief <= 1200 || f.land <= 0) return 0;
  return f.slate * smooth(1200, 1800, f.relief) * smooth(40, 250, h - f.base) * f.land;
}
export function ashMask(f) {
  if (f.volc <= 0.05 || f.volc >= 0.3 || f.land <= 0) return 0;
  return smooth(0.05, 0.12, f.volc) * (1 - smooth(0.22, 0.3, f.volc)) * f.land
    * (1 - smooth(0.15, 0.4, f.mw)) * (1 - Math.max(f.basalt, f.obsidian));
}
export function bogMask(f, h) {
  if (f.moist <= 0.62 || f.temp <= -4 || f.temp >= 9 || f.base >= 800 || f.land <= 0 || f.volc >= 0.08) return 0;
  return smooth(0.62, 0.72, f.moist) * smooth(-4, -1, f.temp) * (1 - smooth(6, 9, f.temp))
    * (1 - smooth(500, 800, f.base)) * (1 - smooth(30, 120, h - f.base)) * (1 - smooth(0.2, 0.4, f.mw))
    * (1 - smooth(0.04, 0.08, f.volc)) * f.land;
}

// ---- cells on the cube faces ----

// 32-bit hash of the seed and three integers, as 0..1.
function hash(seed, a, b, c) {
  let h = seed ^ Math.imul(a | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// The face a direction falls on, and its coordinates there in "face metres"
// (gnomonic coordinate x GR): FC = [face, X, Y, s, t].
const FC = [0, 0, 0, 0, 0];
function faceCoords(ux, uy, uz) {
  const ax = Math.abs(ux), ay = Math.abs(uy), az = Math.abs(uz);
  let f, s, t;
  if (ax >= ay && ax >= az) { f = ux > 0 ? 0 : 1; s = uy / ax; t = uz / ax; }
  else if (ay >= az) { f = uy > 0 ? 2 : 3; s = uz / ay; t = ux / ay; }
  else { f = uz > 0 ? 4 : 5; s = ux / az; t = uy / az; }
  FC[0] = f; FC[1] = s * GR; FC[2] = t * GR; FC[3] = s; FC[4] = t;
  return FC;
}
// The direction of a point given in face metres on face f.
export function faceDir(f, X, Y, out) {
  const s = X / GR, t = Y / GR, a = f >> 1, sg = f & 1 ? -1 : 1, l = Math.hypot(1, s, t);
  const p = [0, 0, 0];
  p[a] = sg / l; p[(a + 1) % 3] = s / l; p[(a + 2) % 3] = t / l;
  out[0] = p[0]; out[1] = p[1]; out[2] = p[2];
  return out;
}
// True metres per face metre near (s, t): the geometric mean of the two axes,
// so a lattice of spacing w / faceScale is about w metres on the ground.
const faceScale = (s, t) => { const l2 = 1 + s * s + t * t; return Math.sqrt(Math.sqrt((1 + s * s) * (1 + t * t))) / l2; };

// The nearest site of a jittered hexagonal lattice (spacing c, centred on
// (0, 0)) to (x, y), and the second nearest. HX = [d1, d2, i, j, sx, sy].
const HX = [0, 0, 0, 0, 0, 0];
function hexNearest(seed, key, x, y, c, jit) {
  const rh = c * 0.8660254037844386, j0 = Math.round(y / rh);
  let d1 = Infinity, d2 = Infinity;
  for (let j = j0 - 1; j <= j0 + 1; j++) {
    const off = (j & 1) * 0.5, i0 = Math.round(x / c - off);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const sx = (i + off + jit * (2 * hash(seed, key, i, j * 2) - 1)) * c;
      const sy = (j + jit * (2 * hash(seed, key, i, j * 2 + 1) - 1)) * rh;
      const d = Math.hypot(x - sx, y - sy);
      if (d < d1) { d2 = d1; d1 = d; HX[2] = i; HX[3] = j; HX[4] = sx; HX[5] = sy; }
      else if (d < d2) d2 = d;
    }
  }
  HX[0] = d1; HX[1] = d2;
  return HX;
}

// ---- 1. basalt columns ----

export const COL_TILE = 40; // face metres: each tile is one lava flow, with its own column size and step
export const COL_W_MIN = 0.9, COL_W_MAX = 1.45; // column width (m) at a tile's centre, before the faces' stretch
const COL_JIT = 0.07;
// The column under a direction: CELL = { face, key, i, j, width (m), amp (m), level 0..1, d1, d2, c (face metres), sx, sy, ox, oy }.
export const CELL = { face: 0, key: 0, i: 0, j: 0, width: 1, amp: 0, level: 0, d1: 0, d2: 0, c: 1, sx: 0, sy: 0, ox: 0, oy: 0 };
export function columnCell(G, ux, uy, uz, px, py, pz) {
  const F = faceCoords(ux, uy, uz), f = F[0], X = F[1], Y = F[2];
  // tiles have wavy edges (the boundaries between flows), but the columns inside are a clean lattice
  const wx = X + 7 * G.nA(px / 23, py / 23 + 5.1, pz / 23), wy = Y + 7 * G.nA(px / 23 + 9.7, py / 23, pz / 23);
  const tx = Math.floor(wx / COL_TILE), ty = Math.floor(wy / COL_TILE);
  const key = Math.floor(hash(G.seed, f, tx, ty) * 2147483647);
  const sc = faceScale((tx + 0.5) * COL_TILE / GR, (ty + 0.5) * COL_TILE / GR);
  const width = COL_W_MIN + (COL_W_MAX - COL_W_MIN) * hash(G.seed, key, 1, 7);
  const c = width / sc;
  const ox = tx * COL_TILE, oy = ty * COL_TILE;
  const H = hexNearest(G.seed, key, X - ox, Y - oy, c, COL_JIT);
  CELL.face = f; CELL.key = key; CELL.i = H[2]; CELL.j = H[3]; CELL.width = width; CELL.c = c;
  CELL.amp = 0.2 + 1.3 * hash(G.seed, key, 2, 9);                 // the step between tops, 0.2-1.5 m
  CELL.level = Math.floor(hash(G.seed, key, H[2], H[3] * 7 + 3) * 4) / 3; // 4 levels: neighbours differ by a clear step
  CELL.d1 = H[0]; CELL.d2 = H[1]; CELL.sx = H[4] + ox; CELL.sy = H[5] + oy; CELL.ox = ox; CELL.oy = oy;
  return CELL;
}
export function basaltColumns(G, px, py, pz, ux, uy, uz, f, h, out) {
  const w = columnsMask(f);
  if (w <= 0) return clear(out);
  const C = columnCell(G, ux, uy, uz, px, py, pz);
  // flat tops a step apart; the step changes from one column to the next, so the faces stand vertical
  out.dh = w * C.amp * (C.level - 0.5);
  out.mat = MineralId.BASALT; out.w = w; out.wl = -1e9;
  return w;
}

// ---- 2. obsidian ridges ----

export const OBS_SPACING = 45, OBS_HEIGHT = 9, SCALLOP = 2.4;
export function obsidianRidges(G, px, py, pz, ux, uy, uz, f, h, out) {
  const w = obsidianMask(f);
  if (w <= 0) return clear(out);
  let dh = 0, ridge = 0;
  const kr = 1 - smooth(OBS_SPACING * 0.5, OBS_SPACING * 1.4, f.minWave);
  if (kr > 0) {
    // pressure ridges: where a noise crosses zero, with a sharp (V) crest and hollow flanks
    const q = 1 / OBS_SPACING;
    const n = G.nB(px * q, py * q, pz * q) + 0.3 * G.nB(px * q * 2.7 + 3.3, py * q * 2.7, pz * q * 2.7);
    ridge = Math.pow(clamp(1 - Math.abs(n), 0, 1), 2.5);
    const ht = OBS_HEIGHT * (0.6 + 0.4 * G.nC(px / 400, py / 400, pz / 400));
    dh += ht * ridge * kr;
  }
  const ks = 1 - smooth(SCALLOP, SCALLOP * 3, f.minWave);
  if (ks > 0) {
    // conchoidal fracture: shallow dishes with sharp rims between them, mostly on the flanks
    const F = faceCoords(ux, uy, uz);
    const c = SCALLOP / faceScale(F[3], F[4]);
    const H = hexNearest(G.seed, F[0] + 101, F[1], F[2], c, 0.3);
    const r = 0.62 * c;
    dh -= ks * (1 - 0.6 * ridge) * 0.35 * (1 - Math.min(1, (H[0] / r) ** 2));
  }
  out.dh = w * dh; out.mat = MineralId.OBSIDIAN; out.w = w; out.wl = -1e9;
  return w;
}

// ---- 3. slate and schist terraces ----

const TER_K = 0.12, TER_E = 0.18;
// One bed of the terraces: u 0..1 up through it -> 0..1 of its height. Flat for
// most of it (the bench), then a steep riser; tprof(0) = 0, tprof(1) = 1, so
// the beds join without a gap and the ground stays in order.
export const tprof = (u) => (u < 1 - TER_E ? TER_K * (u / (1 - TER_E)) ** 4 : TER_K + (1 - TER_K) * (u - 1 + TER_E) / TER_E);
export function slateTerraces(G, px, py, pz, ux, uy, uz, f, h, out) {
  const w0 = terraceMask(f, h);
  if (w0 <= 0) return clear(out);
  // bed thickness 5-12 m, changing slowly from range to range
  const T = 8.5 + 3.5 * G.nC(px / 2500 + 1.7, py / 2500, pz / 2500);
  const w = w0 * (1 - smooth(T, 3 * T, f.minWave));
  if (w <= 0) return clear(out);
  // the foliation dips and folds, so the benches are not contour lines
  const sh = 70 * G.nC(px / 1100, py / 1100 + 4.2, pz / 1100) + 14 * G.nA(px / 260, py / 260, pz / 260 + 8.8);
  const q = (h + sh) / T, j = Math.floor(q);
  const ht = (j + tprof(q - j)) * T - sh;
  out.dh = (ht - h) * w; out.mat = -1; out.w = w; out.wl = -1e9;
  return w;
}

// ---- 4. ash steppes ----

export const ASH_FLATTEN = 0.8;
export function ashSteppe(G, px, py, pz, ux, uy, uz, f, h, out) {
  const w = ashMask(f);
  if (w <= 0) return clear(out);
  // the hills are buried: most of the relief above the valley floor goes
  let dh = -ASH_FLATTEN * (h - f.base);
  // low wind ripples in the ash
  const kr = 1 - smooth(3, 10, f.minWave);
  if (kr > 0) { const n = 1 - Math.abs(G.nA(px / 9, py / 9 + 2.2, pz / 9)); dh += 0.22 * n * n * kr; }
  out.dh = w * dh; out.mat = MineralId.ASH; out.w = w; out.wl = -1e9;
  return w;
}

// ---- 5. peat bogs ----

export const POOL_SPACING = 8;
const DIR = [0, 0, 0];
export function peatBog(G, px, py, pz, ux, uy, uz, f, h, out) {
  const w = bogMask(f, h);
  if (w <= 0) return clear(out);
  // a sheet of peat just above the valley floor, with hummocks of moss
  let target = f.base + 0.45;
  const kh = 1 - smooth(2, 6, f.minWave);
  if (kh > 0) { const n = G.nA(px / 1.7, py / 1.7, pz / 1.7 + 3.1); target += 0.35 * Math.max(0, n) * kh; }
  let wl = -1e9;
  const kp = 1 - smooth(POOL_SPACING * 0.75, POOL_SPACING * 2, f.minWave);
  if (kp > 0) {
    // pools: about one cell in four holds a round pool of dark water
    const F = faceCoords(ux, uy, uz), fc = F[0];
    const c = POOL_SPACING / faceScale(F[3], F[4]);
    const H = hexNearest(G.seed, fc + 211, F[1], F[2], c, 0.35);
    const ci = H[2], cj = H[3];
    if (hash(G.seed, fc + 307, ci, cj) < 0.28) {
      const r = 0.45 * c * (0.6 + 0.4 * hash(G.seed, fc + 401, ci, cj));
      if (H[0] < r) {
        const depth = 0.4 + 0.5 * hash(G.seed, fc + 503, ci, cj);
        target -= depth * (1 - (H[0] / r) ** 2) * kp;
        if (w > 0.85 && kp > 0.5) {
          // the pool's level is the floor's height at its centre, so its surface is flat
          let b = f.base;
          if (f.baseAt) { faceDir(fc, H[4], H[5], DIR); b = f.baseAt(DIR[0], DIR[1], DIR[2]); }
          wl = b + 0.37;
        }
      }
    }
  }
  out.dh = (target - h) * w; out.mat = MineralId.PEAT; out.w = w; out.wl = wl;
  return w;
}
