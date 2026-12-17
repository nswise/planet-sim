// LANDFORMS (drylands.js): shared helpers for the dry-land, ice and hot-ground
// features: maths, a per-shape noise set, a hash, one-cell scatter of point
// features, a bilinear map sampler that keeps no state across calls (unlike
// sampleLast, which other code moves), the local wind and the stripe patterns
// for dunes that keep their spacing on the whole sphere.
import { hashString, mulberry32, makeNoise3 } from '../../noise.js';
import { MOON_RADIUS_KM } from '../../environment.js';
import { FACES } from '../tectonics.js';

export const RM = MOON_RADIUS_KM * 1000; // sea-level radius (m), as planet.js R
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// fade for a shape of size w when nothing finer than minWave is wanted (planet.js keep)
export const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);
// the larger of a and b, rounded over k (planet.js smax)
export const smax = (a, b, k) => { const d = Math.abs(a - b); return d >= k ? Math.max(a, b) : Math.max(a, b) + (k - d) * (k - d) / (4 * k); };

// MineralId numbers (minerals.js imports planet.js, which imports this: plain numbers here)
export const MID = { SOIL: 1, SAND: 2, GRAVEL: 3, CLAY: 4, SHALE: 7, GRANITE: 8, SULFIDES: 15, ICE: 17, TUFF: 20, SALT: 21 };

// The noises and hash seed of a shape (made once per shape).
let lastShape = null, lastSet = null;
export function drySet(shape) {
  if (shape === lastShape && lastSet) return lastSet;
  const seed = hashString(String(shape && shape.seed !== undefined ? shape.seed : 'planet') + '/drylands');
  const r = mulberry32(seed);
  lastSet = { seed, nA: makeNoise3(r), nB: makeNoise3(r), nC: makeNoise3(r), nD: makeNoise3(r) };
  lastShape = shape;
  return lastSet;
}

// 32-bit hash of a seed and three integers, as 0..1 (salt picks one of several numbers per cell).
export function hash3(seed, a, b, c, salt) {
  let h = (seed ^ Math.imul(salt | 0, 0x2c1b3c6d)) ^ Math.imul(a | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// One point feature per cube cell of size C (m), kept at least `margin` from
// the cell's walls, so a feature no wider than margin only ever touches its
// own cell: one hash per lookup, no seams. The point is in 3D, so on the
// ground (a sphere through the cells) features come and go with their
// distance from it: FEAT.dr is the feature's height above the sea-level
// sphere, FEAT.s = sqrt(1 - (dr / reach)^2) its size there (0 when too far).
// FEAT: { fx, fy, fz (m), dr, s, r1, r2, r3 (0..1 per feature), i, j, k }.
export const FEAT = { fx: 0, fy: 0, fz: 0, dr: 0, s: 0, r0: 0, r1: 0, r2: 0, r3: 0, i: 0, j: 0, k: 0 };
export function cellFeature(seed, px, py, pz, C, margin, reach, salt) {
  const i = Math.floor(px / C), j = Math.floor(py / C), k = Math.floor(pz / C);
  const span = C - 2 * margin;
  const fx = i * C + margin + span * hash3(seed, i, j, k, salt);
  const fy = j * C + margin + span * hash3(seed, i, j, k, salt + 1);
  const fz = k * C + margin + span * hash3(seed, i, j, k, salt + 2);
  const r = Math.hypot(fx, fy, fz), dr = r - RM;
  FEAT.fx = fx; FEAT.fy = fy; FEAT.fz = fz; FEAT.dr = dr; FEAT.i = i; FEAT.j = j; FEAT.k = k;
  FEAT.s = Math.abs(dr) < reach ? Math.sqrt(1 - (dr / reach) ** 2) : 0;
  FEAT.r0 = hash3(seed, i, j, k, salt + 3);
  if (FEAT.s > 0) {
    FEAT.r1 = hash3(seed, i, j, k, salt + 4); FEAT.r2 = hash3(seed, i, j, k, salt + 5); FEAT.r3 = hash3(seed, i, j, k, salt + 6);
  }
  return FEAT;
}

// Distance (m) along the ground from p (on the sea-level sphere, unit direction
// x, y, z) to the last cellFeature's point: its 3D offset without the part
// straight up or down (the feature's height off the sphere shows in FEAT.s).
export function featDist(px, py, pz, x, y, z) {
  const vx = px - FEAT.fx, vy = py - FEAT.fy, vz = pz - FEAT.fz, up = vx * x + vy * y + vz * z;
  return Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - up * up));
}

// Bilinear map lookups at one place: mapAt(map, x, y, z) once, then mget(field).
// The same maths as tectonics.js sampleMap, but it remembers only its own place.
const Q4 = Math.PI / 4;
let I0 = 0, I1 = 0, I2 = 0, I3 = 0, W0 = 0, W1 = 0, W2 = 0, W3 = 0;
export function mapAt(map, x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const f = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  const F = FACES[f];
  const dn = x * F.n[0] + y * F.n[1] + z * F.n[2];
  const a = Math.atan((x * F.u[0] + y * F.u[1] + z * F.u[2]) / dn) / Q4;
  const b = Math.atan((x * F.v[0] + y * F.v[1] + z * F.v[2]) / dn) / Q4;
  const N = map.N, S = map.S;
  const fi = clamp((a + 1) * 0.5 * N, 0, N - 1e-6), fj = clamp((b + 1) * 0.5 * N, 0, N - 1e-6);
  const i = fi | 0, j = fj | 0, ti = fi - i, tj = fj - j;
  const base = f * S * S, ids = map.ids;
  I0 = ids[base + j * S + i]; I1 = ids[base + j * S + i + 1];
  I2 = ids[base + (j + 1) * S + i]; I3 = ids[base + (j + 1) * S + i + 1];
  W0 = (1 - ti) * (1 - tj); W1 = ti * (1 - tj); W2 = (1 - ti) * tj; W3 = ti * tj;
}
export const mget = (field) => (field ? field[I0] * W0 + field[I1] * W1 + field[I2] * W2 + field[I3] * W3 : 0);
// the largest of the four nodes (for fields like lake levels that are -1e9 where unset)
export const mmax = (field) => (field ? Math.max(field[I0], field[I1], field[I2], field[I3]) : -1e9);

// The local frame at a unit direction: east and north (unit, tangent), in E and N.
export const E = [0, 0, 0], Nn = [0, 0, 0];
export function frame(x, y, z) {
  let l = Math.hypot(x, z);
  if (l < 1e-9) { E[0] = 1; E[1] = 0; E[2] = 0; l = 1; } else { E[0] = -z / l; E[1] = 0; E[2] = x / l; }
  // north = east x up
  Nn[0] = E[1] * z - E[2] * y; Nn[1] = E[2] * x - E[0] * z; Nn[2] = E[0] * y - E[1] * x;
}

// The prevailing low wind (where it blows to), as a unit tangent vector in
// WIND[0..2], and how steady it is: WIND[3] = variability 0 (one direction
// all year) .. 1 (from everywhere). Trade winds toward the west and the
// equator inside the tropics (42 deg here, environment.js TROPIC_EDGE_DEG),
// westerlies toward the east and the pole up to the storm belt (64 deg),
// polar easterlies beyond. Where the belts meet the wind is weak and
// changeable; a slow noise turns it and adds local variability (mountains,
// seasons; the axial tilt moves the belts about 27 degrees a year).
export const WIND = [0, 0, 0, 0];
export function windAt(D, x, y, z) {
  frame(x, y, z);
  const lat = Math.asin(clamp(y, -1, 1)) * 180 / Math.PI, al = Math.abs(lat), sg = lat < 0 ? -1 : 1;
  const tW = smooth(36, 48, al), pW = smooth(58, 70, al);
  // (east, north) of each belt, blended
  let we = -1 + 2 * tW - 2 * pW;
  let wn = sg * (-0.35 * (1 - tW) + 0.3 * tW * (1 - pW) - 0.2 * pW);
  const steady = Math.hypot(we, wn);
  const turn = 0.7 * D.nA(x * 9 + 1.7, y * 9, z * 9) + 0.25 * D.nA(x * 31, y * 31 + 2.3, z * 31);
  const c = Math.cos(turn), s = Math.sin(turn);
  const e2 = (we * c - wn * s) / (steady + 1e-9), n2 = (we * s + wn * c) / (steady + 1e-9);
  WIND[0] = e2 * E[0] + n2 * Nn[0]; WIND[1] = e2 * E[1] + n2 * Nn[1]; WIND[2] = e2 * E[2] + n2 * Nn[2];
  const l = Math.hypot(WIND[0], WIND[1], WIND[2]) || 1;
  WIND[0] /= l; WIND[1] /= l; WIND[2] /= l;
  WIND[3] = clamp(1.1 - steady + 0.55 * D.nB(x * 6 + 3.1, y * 6, z * 6), 0, 1);
  return WIND;
}

// Stripes with a fixed spacing everywhere on the sphere. A coordinate like
// p . d (p in metres from the centre) only has a steady spacing when d is a
// fixed vector, so the stripes are laid along 13 fixed directions and each
// place uses the ones whose own direction on the ground is closest to the
// one wanted (g, a unit tangent vector). STRIPE_N directions; stripeDirs
// fills SD_W[k] (weight 0..1, the best ones near 1) and SD_S[k] (+1 or -1:
// whether p . d grows along g or against it).
const DIRS = [];
for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1],
  [1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]]) { const l = Math.hypot(...v); DIRS.push([v[0] / l, v[1] / l, v[2] / l]); }
export const STRIPE_DIRS = DIRS;
export const STRIPE_N = DIRS.length;
export const SD_W = new Float64Array(STRIPE_N), SD_S = new Float64Array(STRIPE_N);
export function stripeDirs(x, y, z, gx, gy, gz, spread = 0.07) {
  let best = 0;
  for (let k = 0; k < STRIPE_N; k++) {
    const d = DIRS[k], du = d[0] * x + d[1] * y + d[2] * z;
    const tl = Math.sqrt(Math.max(0, 1 - du * du)); // length of its shadow on the ground
    const dg = d[0] * gx + d[1] * gy + d[2] * gz;   // = shadow . g (g is tangent)
    // cosine of the angle to g, worth less for steep directions (their stripes stretch)
    const c = tl > 0.45 ? (Math.abs(dg) / tl) * smooth(0.45, 0.6, tl) : 0;
    SD_W[k] = c; SD_S[k] = dg < 0 ? -1 : 1;
    if (c > best) best = c;
  }
  for (let k = 0; k < STRIPE_N; k++) SD_W[k] = best > 0 ? smooth(best - spread, best, SD_W[k]) : 0;
  return best;
}

// Per map node, which features its neighbourhood might hold (bits), so most
// columns skip the map lookups: a bilinear lookup only mixes the corners of
// its grid cell, and the nearest node (ctx.node) is one of them, so a flag
// that covers each node's 8 grid neighbours is safe (no seams). Made once per map.
export const NF_COLD = 1, NF_HOT = 2, NF_MONSOON = 4;
const FLAGS = new WeakMap();
export function nodeFlags(map) {
  let fl = FLAGS.get(map);
  if (fl) return fl;
  const n = map.n, own = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let b = 0;
    if ((map.glacier && map.glacier[i] > 0) || (map.glac && map.glac[i] > 0)) b |= NF_COLD;
    if ((map.volc && map.volc[i] > 0.3) || (map.tidal && map.tidal[i] > 3.5)) b |= NF_HOT;
    if (map.monsoon && map.monsoon[i] > 0) b |= NF_MONSOON;
    own[i] = b;
  }
  fl = new Uint8Array(n);
  const N = map.N, S = map.S, ids = map.ids;
  for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const a = ids[f * S * S + j * S + i];
    let b = own[a];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
      b |= own[ids[f * S * S + jj * S + ii]];
    }
    fl[a] |= b;
  }
  FLAGS.set(map, fl);
  return fl;
}
