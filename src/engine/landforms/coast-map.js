// LANDFORMS: coasts (coast.js), part 1: what the map says about this column.
// Fills a fields object (makeCoastFields) from ctx: how far the column is from
// the map's coast and how steep the coast is there, the storms and tsunamis it
// faces, rivers, deltas and volcanoes nearby. The shaping itself (coast.js,
// coast-reef.js) only reads these fields, so the tests can set them by hand.
//
// Distance to the coast: the map's height (ctx.base) is smooth (bicubic on a
// grid ~20 km apart), so near the coast it is close to a plane. Its slope g
// (m per m) and its value give the signed distance to where the drawn shore
// lies on average (base = B0): s = (base - B0) / g, positive inland.
import { sampleMapCubic, LAST, VS, DS } from '../tectonics.js';

export const RC = 3390000;  // sea-level radius (m) (planet.js R; not imported: planet.js imports this module's parent)
export const B0 = -15;      // the map height where the drawn shore lies on average (hills and detail lift it)
export const LIN = 4000;    // the coast reshapes the ground up to this far inland (m)...
export const LOUT = 11000;  // ...and this far out to sea (barrier islands lie a few km out)
const DSTEP = 1500;         // finite-difference step for the map's slope (m)
const Q4 = Math.PI / 4;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The fields of one column. All distances in metres.
//   near: the map is near sea level here (-1500 < base < 800): g and the storm fields are set
//   coastal: s is near enough to the map's coast to place barrier islands and spits by
//   s: signed distance to the map's coast (+ inland); g: the map's slope there
//   lx, ly, lz: unit vector along the ground pointing inland (up the map's slope)
//   alat: |latitude| (degrees); cyc: tropical cyclones 0..1; tsu: tsunami-facing 0..1
//   volc: volcanism 0..1; mnt, glac, layered: from ctx (0..1)
//   fade: 1 away from river mouths and deltas, 0 on them (they belong to the rivers);
//   clear: 1 where no river muddies the sea (for reefs)
//   face, fa, fb: the cube face and metres across it (for cells that never cross a chunk)
export function makeCoastFields() {
  return { near: false, coastal: false, s: 1e9, g: 0, lx: 0, ly: 0, lz: 0, alat: 0, cyc: 0, tsu: 0, volc: 0,
    mnt: 0, glac: 0, layered: 0, fade: 1, clear: 1, face: 0, fa: 0, fb: 0 };
}

// Cube face and the two angles across it (in units of Q4: -1..1), as tectonics.js facePos.
const FP = [0, 0, 0];
function faceAngles(x, y, z, out) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let f, n, u, v;
  if (ax >= ay && ax >= az) { f = x > 0 ? 0 : 1; n = ax; u = x > 0 ? -z : z; v = y; }
  else if (ay >= az) { f = y > 0 ? 2 : 3; n = ay; u = x; v = y > 0 ? -z : z; }
  else { f = z > 0 ? 4 : 5; n = az; u = z > 0 ? x : -x; v = y; }
  out[0] = f; out[1] = Math.atan(u / n) / Q4; out[2] = Math.atan(v / n) / Q4;
  return out;
}
// bilinear lookup of several fields at once (same cell maths as tectonics.js sampleMap)
const CELL = { o00: 0, o10: 0, o01: 0, o11: 0, w00: 0, w10: 0, w01: 0, w11: 0 };
function cellAt(map, f, a, b) {
  const N = map.N, S = map.S, ids = map.ids;
  const fi = clamp((a + 1) * 0.5 * N, 0, N - 1e-6), fj = clamp((b + 1) * 0.5 * N, 0, N - 1e-6);
  const i = fi | 0, j = fj | 0, ti = fi - i, tj = fj - j, base = f * S * S;
  CELL.o00 = ids[base + j * S + i]; CELL.o10 = ids[base + j * S + i + 1];
  CELL.o01 = ids[base + (j + 1) * S + i]; CELL.o11 = ids[base + (j + 1) * S + i + 1];
  CELL.w00 = (1 - ti) * (1 - tj); CELL.w10 = ti * (1 - tj); CELL.w01 = (1 - ti) * tj; CELL.w11 = ti * tj;
}
const bil = (fld) => (fld ? fld[CELL.o00] * CELL.w00 + fld[CELL.o10] * CELL.w10 + fld[CELL.o01] * CELL.w01 + fld[CELL.o11] * CELL.w11 : 0);

// Fill F for ctx's column. Returns F.coastal.
export function sampleCoastFields(ctx, F) {
  const map = ctx.map, x = ctx.x, y = ctx.y, z = ctx.z, base = ctx.base;
  F.alat = Math.asin(clamp(Math.abs(y), 0, 1)) * 57.29578;
  F.mnt = ctx.mnt; F.glac = ctx.glac; F.layered = ctx.layered;
  F.coastal = false; F.near = false; F.s = base > B0 ? 1e9 : -1e9;
  // rivers: their mouths, estuaries and deltas are the rivers' own (planet.js)
  const rv = ctx.riv;
  F.fade = rv.bd < 1e8 ? smooth(rv.edge + 200, rv.edge + 2500, rv.bd) : 1;
  F.clear = rv.bd < 1e8 ? smooth(rv.edge + 1500, rv.edge + 12000, rv.bd) : 1;
  if (map.dnear && map.deltas) for (let q = 0; q < 2; q++) {
    const k = map.dnear[ctx.node * 2 + q];
    if (k < 0) break;
    const D = map.deltas, o = k * DS, Rd = D[o + 6];
    const d = Math.hypot(x - D[o], y - D[o + 1], z - D[o + 2]) * RC;
    F.fade *= smooth(1.0 * Rd, 1.5 * Rd, d);
    F.clear *= smooth(1.2 * Rd, 2.5 * Rd, d);
  }
  if (!(base > -1500 && base < 800) || !map.height) return false;
  // the coast only reshapes ground from 60 m under the sea to 175 m above it
  if (ctx.h > 175 || ctx.h < -60) return false;
  faceAngles(x, y, z, FP);
  F.face = FP[0]; F.fa = FP[1] * Q4 * RC; F.fb = FP[2] * Q4 * RC;
  // volcano cones keep their own shores (lava fans and the cone's flanks)
  if (map.vnear && map.vol) for (let q = 0; q < 3; q++) {
    const k = map.vnear[ctx.node * 3 + q];
    if (k < 0) break;
    const V = map.vol, o = k * VS;
    const d = Math.hypot(x - V[o], y - V[o + 1], z - V[o + 2]) * RC;
    F.fade *= 0.1 + 0.9 * smooth(0.6 * V[o + 5], 1.05 * V[o + 5], d);
  }
  // the map's slope: forward differences along the three axes (no tangent basis,
  // so no seam anywhere); moving along the radius changes nothing, so this is
  // already the slope along the ground
  const L0 = LAST.node, L1 = LAST.base, L2 = LAST.i, L3 = LAST.j, L4 = LAST.ti, L5 = LAST.tj;
  const e = DSTEP / RC, H = map.height;
  const gx = (sampleMapCubic(map, H, x + e, y, z) - base) / DSTEP;
  const gy = (sampleMapCubic(map, H, x, y + e, z) - base) / DSTEP;
  const gz = (sampleMapCubic(map, H, x, y, z + e) - base) / DSTEP;
  LAST.node = L0; LAST.base = L1; LAST.i = L2; LAST.j = L3; LAST.ti = L4; LAST.tj = L5;
  // remove what is left along the radius (the steps leave the sphere a little)
  const gr = gx * x + gy * y + gz * z;
  const tx = gx - gr * x, ty = gy - gr * y, tz = gz - gr * z;
  const g = Math.hypot(tx, ty, tz);
  F.g = g;
  const gi = 1 / Math.max(g, 1e-9);
  F.lx = tx * gi; F.ly = ty * gi; F.lz = tz * gi;
  F.s = clamp((base - B0) / Math.max(g, 3e-4), -1e6, 1e6);
  cellAt(map, FP[0], FP[1], FP[2]);
  F.cyc = clamp(bil(map.cyclone), 0, 1); F.tsu = clamp(bil(map.tsunami), 0, 1); F.volc = clamp(bil(map.volc), 0, 1);
  F.near = true;
  F.coastal = F.s < LIN + 5000 && F.s > -LOUT - 5000;
  return F.coastal;
}

// The volcanoes listed near ctx's node (up to 3), for reefs and atolls:
// calls fn(o) with the offset of each in map.vol (VS numbers each).
export function nearVolcanoes(ctx, fn) {
  const map = ctx.map;
  if (!map.vnear || !map.vol) return;
  for (let s = 0; s < 3; s++) {
    const k = map.vnear[ctx.node * 3 + s];
    if (k < 0) break;
    fn(k * VS, k);
  }
}
