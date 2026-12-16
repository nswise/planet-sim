// LANDFORMS (relief.js): the noises and small helpers the relief landforms use.
// Everything here is a pure function of the seed and of world position in
// metres (unit direction x R), so every chunk and worker gets the same answer.
import { hashString, mulberry32 } from '../../noise.js';
import { MOON_RADIUS_KM } from '../../environment.js';

export const RR = MOON_RADIUS_KM * 1000; // sea-level radius (m)
const NOISE_SCALE_05 = 83.5; // so the noise spreads like noise.js's (same std, about -1..1)
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// fade factor for a feature of size w when nothing finer than minWave is wanted (as planet.js)
export const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);

// The relief noises of one seed (cached: a shape keeps its seed).
let cSeed = null, cNoise = null;
export function reliefNoises(seed) {
  if (cNoise && cSeed === seed) return cNoise;
  const r = mulberry32(hashString(String(seed) + '/relief'));
  cNoise = { seed: hashString(String(seed) + '/relief-hash'), n: [] };
  for (let i = 0; i < 8; i++) cNoise.n.push(makeNoiseC(r));
  cNoise.d = [makeNoiseD(r), makeNoiseD(r), makeNoiseD(r), makeNoiseD(r)]; // with gradients
  cSeed = seed;
  return cNoise;
}

// 32-bit hash of the seed and three integers, as 0..1.
export function hash3(seed, a, b, c) {
  let h = seed ^ Math.imul(a | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// 3D simplex noise, about -1..1, with an optional gradient. Like noise.js's,
// but each corner's reach is cut at r^2 = 0.5 (not 0.6), so the noise has no
// tiny steps where the simplices meet: the scarps and cirques turn the noise
// into metres (dividing by its gradient), which would magnify such steps into
// seams. makeNoiseD's function leaves its gradient in ND.
export const ND = [0, 0, 0];
const GRAD3 = new Float32Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);
const SCALE = NOISE_SCALE_05;
function perms(rand) {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), pm12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm12[i] = perm[i] % 12; }
  return [perm, pm12];
}
export function makeNoiseC(rand) {
  const [perm, pm12] = perms(rand);
  const F3 = 1 / 3, G3 = 1 / 6;
  return function noiseC(xin, yin, zin) {
    const s = (xin + yin + zin) * F3;
    const i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s);
    const t = (i + j + k) * G3;
    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0; // each corner adds t^4 (g.d)
    for (let c = 0; c < 4; c++) {
      let dx, dy, dz, gi;
      if (c === 0) { dx = x0; dy = y0; dz = z0; gi = pm12[ii + perm[jj + perm[kk]]]; }
      else if (c === 1) { dx = x0 - i1 + G3; dy = y0 - j1 + G3; dz = z0 - k1 + G3; gi = pm12[ii + i1 + perm[jj + j1 + perm[kk + k1]]]; }
      else if (c === 2) { dx = x0 - i2 + 2 * G3; dy = y0 - j2 + 2 * G3; dz = z0 - k2 + 2 * G3; gi = pm12[ii + i2 + perm[jj + j2 + perm[kk + k2]]]; }
      else { dx = x0 - 1 + 3 * G3; dy = y0 - 1 + 3 * G3; dz = z0 - 1 + 3 * G3; gi = pm12[ii + 1 + perm[jj + 1 + perm[kk + 1]]]; }
      const tt = 0.5 - dx * dx - dy * dy - dz * dz;
      if (tt <= 0) continue;
      const g = gi * 3, ax = GRAD3[g], ay = GRAD3[g + 1], az = GRAD3[g + 2];
      const t2 = tt * tt;
      n += t2 * t2 * (ax * dx + ay * dy + az * dz);
    }
    return SCALE * n;
  };
}
export function makeNoiseD(rand) {
  const [perm, pm12] = perms(rand);
  const F3 = 1 / 3, G3 = 1 / 6;
  return function noiseD(xin, yin, zin) {
    const s = (xin + yin + zin) * F3;
    const i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s);
    const t = (i + j + k) * G3;
    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0, gx = 0, gy = 0, gz = 0;
    // each corner adds t^4 (g.d), whose gradient is t^4 g - 8 t^3 (g.d) d
    for (let c = 0; c < 4; c++) {
      let dx, dy, dz, gi;
      if (c === 0) { dx = x0; dy = y0; dz = z0; gi = pm12[ii + perm[jj + perm[kk]]]; }
      else if (c === 1) { dx = x0 - i1 + G3; dy = y0 - j1 + G3; dz = z0 - k1 + G3; gi = pm12[ii + i1 + perm[jj + j1 + perm[kk + k1]]]; }
      else if (c === 2) { dx = x0 - i2 + 2 * G3; dy = y0 - j2 + 2 * G3; dz = z0 - k2 + 2 * G3; gi = pm12[ii + i2 + perm[jj + j2 + perm[kk + k2]]]; }
      else { dx = x0 - 1 + 3 * G3; dy = y0 - 1 + 3 * G3; dz = z0 - 1 + 3 * G3; gi = pm12[ii + 1 + perm[jj + 1 + perm[kk + 1]]]; }
      const tt = 0.5 - dx * dx - dy * dy - dz * dz;
      if (tt <= 0) continue;
      const g = gi * 3, ax = GRAD3[g], ay = GRAD3[g + 1], az = GRAD3[g + 2];
      const gd = ax * dx + ay * dy + az * dz, t2 = tt * tt, t4 = t2 * t2;
      n += t4 * gd;
      const q = 8 * t2 * tt * gd; gx += t4 * ax - q * dx; gy += t4 * ay - q * dy; gz += t4 * az - q * dz;
    }
    ND[0] = SCALE * gx; ND[1] = SCALE * gy; ND[2] = SCALE * gz;
    return SCALE * n;
  };
}

// The map's quake level, smallest and largest over the grid points round each
// node (all that a bilinear lookup near that node can mix), for early-outs.
const QB = new WeakMap();
let qMap = null, qB = null;
export function quakeBounds(map) {
  if (map === qMap) return qB;
  let b = QB.get(map);
  if (b) { qMap = map; qB = b; return b; }
  const n = map.quake.length, lo = new Float32Array(n).fill(Infinity), hi = new Float32Array(n).fill(-Infinity);
  const N = map.N, S = map.S, ids = map.ids, q = map.quake;
  for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const id = ids[f * S * S + j * S + i];
    for (let b2 = Math.max(0, j - 1); b2 <= Math.min(N, j + 1); b2++) for (let a = Math.max(0, i - 1); a <= Math.min(N, i + 1); a++) {
      const v = q[ids[f * S * S + b2 * S + a]];
      if (v < lo[id]) lo[id] = v;
      if (v > hi[id]) hi[id] = v;
    }
  }
  b = { lo, hi };
  QB.set(map, b); qMap = map; qB = b;
  return b;
}

// Rock pillars: a jittered point per cell of size c (3D cells, kept to points
// within c/2 of the sea-level sphere, so which points count does not depend on
// where you ask from). PIL = [highest pillar weight 0..1, its core weight,
// its hash]. Pillars are r = (0.18..0.32) c across, a core with straight sides
// and a flared foot of fallen rock.
export const PIL = [0, 0, 0];
export function pillars(seed, px, py, pz, ux, uy, uz, c) {
  const ix = Math.floor(px / c), iy = Math.floor(py / c), iz = Math.floor(pz / c);
  let best = 0, core = 0, bh = 0;
  for (let a = ix - 1; a <= ix + 1; a++) for (let b = iy - 1; b <= iy + 1; b++) for (let k = iz - 1; k <= iz + 1; k++) {
    const h0 = hash3(seed, a, b, k);
    if (h0 < 0.3) continue; // some cells hold no pillar
    const fx = (a + hash3(seed ^ 0x51ed, a, b, k)) * c, fy = (b + hash3(seed ^ 0x2c1b, a, b, k)) * c, fz = (k + hash3(seed ^ 0x7f4a, a, b, k)) * c;
    if (Math.abs(Math.hypot(fx, fy, fz) - RR) > 0.5 * c) continue;
    const dx = fx - px, dy = fy - py, dz = fz - pz, up = dx * ux + dy * uy + dz * uz;
    const d = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - up * up)); // across the ground
    const r = c * (0.18 + 0.14 * h0);
    if (d > 1.8 * r) continue;
    const cw = 1 - smooth(0.8 * r, r, d);
    const w = Math.max(cw, 0.4 * (1 - smooth(r, 1.8 * r, d)));
    if (w > best) { best = w; core = cw; bh = h0; }
  }
  PIL[0] = best; PIL[1] = core; PIL[2] = bh;
  return PIL;
}
