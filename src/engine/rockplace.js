// Where rocks lie on the full-size moon. Runs in the background workers right
// after a chunk of ground is built (like the plants, placement.js), so the
// page never pays for it. See ROCKS.md.
//
// Rocks come in four size classes, each on its own fixed lattice over the
// cube faces of the moon, worked out from the seed alone: the same rock is
// always at the same spot, whichever chunk (and level of detail) asks for it.
//   P  pebbles and gravel, 1.5-8 cm, in patches of 4-10 pebbles, a possible patch every 0.45 m
//      (finest chunks, seen within ~35 m)
//   S  stones and cobbles, 8-45 cm, every 1 m (chunks to ~190 m)
//   B  boulders, 0.5-3 m, every 4 m (chunks to ~770 m)
//   G  great boulders, erratics and sea stacks, 3-14 m, every 24 m (chunks to ~6 km)
// Whether a possible rock is there is decided by what put rocks there on a
// real planet: frost and gravity (scree and talus below cliffs, boulder fields
// on cold heights), ice (moraines and erratics where the ice-age glaciers
// were), running water (cobbles in riverbeds, gravel bars), waves (pebble
// beaches, rocky shores, sea stacks), wind (stony desert pavement),
// volcanoes (lava blocks, bombs, cinders), and thin soil (lone rocks in
// meadows and forests; almost none on deep-soil plains).
// What kind of rock it is follows the geology: basalt round volcanoes,
// sandstone or limestone where the rock lies in beds (one bed or the other,
// as the cliff above), granite in the mountains, and a regional mix elsewhere.
//
// Each rock is stored as PER numbers (see the R_ constants below), so that it
// can later be picked up, moved or broken: its place, size and rock kind are
// all kept, plus a lattice id.
//
// ORES: ore outcrops (outcrops.js) are rocks too, of kind OUTCROP with the ore
// in R_MINERAL: on their own lattice (a possible outcrop every OUT_G m), where
// mineralAt finds an ore that crops out just under the ground (deeper at the
// foot of cliffs and in river cuts, whose blocks come from lower beds); and
// star-iron lumps with a ring of ejecta stones in the small ringfall craters
// (minerals.js ringfallAt). Placed on the chunks of levels 0-3 (boulder range).

import { R, LAYER, hardBed } from './planet.js';
import { FACES, nearRivers, sampleMapCubic, sampleLast, sampleMap, LAST, VS } from './tectonics.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { MineralId, craterOfCell, craterSeed, RINGFALL } from './minerals.js';   // ORES
import { OUTCROP } from './outcrops.js';                                        // ORES

export const ROCK_MAX_LEVEL = 6;
export const PER = 17;
// record layout. R_SNOW: snow on the top (+), or an ash coat (-). R_LAYER: the
// texture layer, +10 for glassy rock (obsidian). R_MINERAL: the landforms
// MineralId of the rock under the spot (shape.mineralAt), -1 until landforms has it.
export const R_SHAPE = 0, R_X = 1, R_Y = 2, R_Z = 3, R_SIZE = 4, R_KIND = 5, R_LAYER = 6, R_YAW = 7,
  R_NX = 8, R_NY = 9, R_NZ = 10, R_MOSS = 11, R_SNOW = 12, R_SINK = 13, R_CLASS = 14, R_ID = 15, R_MINERAL = 16;
export const GLASS = 10;

// rock kinds (colour) and surface textures (texture layers in rocks.js)
export const GRANITE = 0, BASALT = 1, SANDSTONE = 2, LIMESTONE = 3, REDSTONE = 4, SLATE = 5, VARNISHED = 6, OBSIDIAN = 7, SCHIST = 8;
// ORES: an ore outcrop (its ore in R_MINERAL; outcrops.js says how it looks)
export const OUTCROP_KIND = 9;
// (varnished: desert stones darkened by a thin brown-black skin of clay and manganese)
export const KIND_NAMES = ['granite', 'basalt', 'sandstone', 'limestone', 'red sandstone', 'slate', 'varnished desert stone', 'obsidian', 'schist', 'ore outcrop'];
export const TX_GRANITE = 0, TX_BASALT = 1, TX_SANDSTONE = 2, TX_LIMESTONE = 3, TX_SMOOTH = 4;
const KIND_TEX = [TX_GRANITE, TX_BASALT, TX_SANDSTONE, TX_LIMESTONE, TX_SANDSTONE, TX_BASALT, TX_GRANITE, TX_SMOOTH + GLASS, TX_GRANITE, TX_GRANITE];
// ORES: R_LAYER for an outcrop is its texture layer plus one of these (rocks.js):
// veined host rock, a glowing crystal cluster, a lump of the ore itself
export const OUT_VEINED = 20, OUT_CRYSTAL = 40, OUT_SOLID = 60;

// rock shapes (made in rocks.js)
export const SH = {
  BLOCK: 0, BLOCK_LONG: 1, WEDGE: 2, CORESTONE: 3, COBBLE: 4, ROUND: 5, LUMPY: 6, SLAB: 7, SLAB_THICK: 8,
  SPLIT: 9, SPLIT_TALL: 10, SHARD: 11, SCORIA: 12, BOMB: 13, STACK: 14, TABLE: 15,
  COLUMN: 16, COLUMN_STUB: 17,   // basalt columns: a toppled six-sided piece, and a short upright stub
  CRYSTAL: 18,                   // ORES: a cluster of six-sided crystals (gloamstone, tidal crystal)
};
// pebble patches: rounded (river, beach, moraine) and angular (scree, desert, cinders),
// each as fine gravel, pebbles, and coarse pebbles (ORES: moved up by one for CRYSTAL;
// shape ids are never saved, every chunk works them out again)
export const PATCH_ROUND = 19, PATCH_ANGULAR = 22;
export const SHAPE_COUNT = 25;

const CLASSES = [
  // spacing (m), sizes (m), highest chunk level
  // (a pebble 'rock' is a patch of 4-10 pebbles about 45 cm across: shapes PATCH0..)
  { name: 'P', G: 0.45, min: 0.8, max: 1.25, maxLevel: 0, pow: 1 },
  { name: 'S', G: 1.0, min: 0.08, max: 0.45, maxLevel: 1, pow: 2.0 },
  { name: 'B', G: 4.0, min: 0.5, max: 3.0, maxLevel: 3, pow: 2.2 },
  { name: 'G', G: 24, min: 3.0, max: 14, maxLevel: 6, pow: 2.4 },
];
const Q4 = Math.PI / 4;
for (const c of CLASSES) c.n = Math.round((R * Math.PI) / 2 / c.G);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- hashing (as placement.js)
function mix(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16; return h >>> 0;
}
const cellHash = (seed, f, i, j, k) => mix(seed ^ mix(Math.imul(f + 1, 0x9e3779b1) ^ mix(i ^ mix(j ^ mix(k + 0x51ed27)))));
const rnd = (h, n) => mix(h + Math.imul(n, 0x9e3779b9)) / 4294967296;

const SEEDS = new WeakMap();
function seedData(shape) {
  let d = SEEDS.get(shape);
  if (!d) {
    const r = mulberry32(hashString(String(shape.seed) + '/rocks'));
    d = { hash: hashString(String(shape.seed) + '/rocklattice'), nProv: makeNoise3(r), nPatch: makeNoise3(r), nBar: makeNoise3(r), nKind: makeNoise3(r) };
    SEEDS.set(shape, d);
  }
  return d;
}

// ---------------------------------------------------------------- the chunk's ground mesh
// (the same ray cast as placement.js: rocks sit on the ground the player sees)
const NB = 24;
function meshIndex(g, ox, oy, oz, size) {
  const cx = ox + size / 2, cy = oy + size / 2, cz = oz + size / 2, cl = Math.hypot(cx, cy, cz);
  const ux = cx / cl, uy = cy / cl, uz = cz / cl;
  let ax = Math.abs(uy) < 0.9 ? 0 : 1, ay = Math.abs(uy) < 0.9 ? 1 : 0, az = 0;
  let t1x = ay * uz - az * uy, t1y = az * ux - ax * uz, t1z = ax * uy - ay * ux;
  const tl = Math.hypot(t1x, t1y, t1z); t1x /= tl; t1y /= tl; t1z /= tl;
  const t2x = uy * t1z - uz * t1y, t2y = uz * t1x - ux * t1z, t2z = ux * t1y - uy * t1x;
  const P = g.pos, I = g.idx, nt = I.length / 3;
  const half = size * 0.75, cell = (2 * half) / NB;
  const lists = Array.from({ length: NB * NB }, () => []);
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  const U = (k) => (P[k * 3] - size / 2) * t1x + (P[k * 3 + 1] - size / 2) * t1y + (P[k * 3 + 2] - size / 2) * t1z;
  const V = (k) => (P[k * 3] - size / 2) * t2x + (P[k * 3 + 1] - size / 2) * t2y + (P[k * 3 + 2] - size / 2) * t2z;
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    const e1x = P[b * 3] - P[a * 3], e1y = P[b * 3 + 1] - P[a * 3 + 1], e1z = P[b * 3 + 2] - P[a * 3 + 2];
    const e2x = P[c * 3] - P[a * 3], e2y = P[c * 3 + 1] - P[a * 3 + 1], e2z = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz);
    // skip walls (chunk skirts, sheer cliffs): no rock rests there
    if (nl < 1e-12 || Math.abs(nx * ux + ny * uy + nz * uz) < 0.3 * nl) continue;
    const ua = U(a), ub = U(b), uc = U(c), va = V(a), vb = V(b), vc = V(c);
    uMin = Math.min(uMin, ua, ub, uc); uMax = Math.max(uMax, ua, ub, uc); vMin = Math.min(vMin, va, vb, vc); vMax = Math.max(vMax, va, vb, vc);
    const i0 = clamp(Math.floor((Math.min(ua, ub, uc) + half) / cell), 0, NB - 1), i1 = clamp(Math.floor((Math.max(ua, ub, uc) + half) / cell), 0, NB - 1);
    const j0 = clamp(Math.floor((Math.min(va, vb, vc) + half) / cell), 0, NB - 1), j1 = clamp(Math.floor((Math.max(va, vb, vc) + half) / cell), 0, NB - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[i + NB * j].push(t);
  }
  // the lattice cells to look at: those whose direction falls within the ground's extent
  const fb = [];
  for (let f = 0; f < 6; f++) {
    const F = FACES[f];
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity, ok = false;
    for (let k = 0; k < P.length; k += 3) {
      const px = P[k] + ox, py = P[k + 1] + oy, pz = P[k + 2] + oz;
      const dn = px * F.n[0] + py * F.n[1] + pz * F.n[2];
      if (dn <= 0) continue;
      const pa = (px * F.u[0] + py * F.u[1] + pz * F.u[2]) / dn, pb = (px * F.v[0] + py * F.v[1] + pz * F.v[2]) / dn;
      if (pa < -1.01 || pa > 1.01 || pb < -1.01 || pb > 1.01) continue;
      ok = true;
      if (pa < aMin) aMin = pa; if (pa > aMax) aMax = pa; if (pb < bMin) bMin = pb; if (pb > bMax) bMax = pb;
    }
    if (ok) fb.push([f, Math.atan(aMin) / Q4, Math.atan(aMax) / Q4, Math.atan(bMin) / Q4, Math.atan(bMax) / Q4]);
  }
  if (uMin > uMax) { uMin = uMax = vMin = vMax = 0; }
  return { g, ox, oy, oz, size, cl, ux, uy, uz, t1x, t1y, t1z, t2x, t2y, t2z, half, cell, lists, uMin, uMax, vMin, vMax, fb };
}

const HIT = new Float64Array(7);
function castDown(m, dx, dy, dz) {
  const u = m.cl * (dx * m.t1x + dy * m.t1y + dz * m.t1z), v = m.cl * (dx * m.t2x + dy * m.t2y + dz * m.t2z);
  const i = Math.floor((u + m.half) / m.cell), j = Math.floor((v + m.half) / m.cell);
  if (i < 0 || j < 0 || i >= NB || j >= NB) return false;
  const P = m.g.pos, I = m.g.idx;
  const Ox = -m.ox, Oy = -m.oy, Oz = -m.oz;
  let best = -1;
  for (const t of m.lists[i + NB * j]) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const e1x = P[b * 3] - ax, e1y = P[b * 3 + 1] - ay, e1z = P[b * 3 + 2] - az;
    const e2x = P[c * 3] - ax, e2y = P[c * 3 + 1] - ay, e2z = P[c * 3 + 2] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const sx = Ox - ax, sy = Oy - ay, sz = Oz - az;
    const bu = (sx * px + sy * py + sz * pz) * inv;
    if (bu < -1e-7 || bu > 1 + 1e-7) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const bv = (dx * qx + dy * qy + dz * qz) * inv;
    if (bv < -1e-7 || bu + bv > 1 + 1e-7) continue;
    const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (tt <= best) continue;
    best = tt;
    HIT[3] = 1 - bu - bv; HIT[4] = bu; HIT[5] = bv; HIT[6] = t;
  }
  if (best < 0) return false;
  HIT[0] = Ox + dx * best; HIT[1] = Oy + dy * best; HIT[2] = Oz + dz * best;
  return true;
}
function atHit(m, arr, stride, k) {
  const I = m.g.idx, t = HIT[6];
  return arr[I[t * 3] * stride + k] * HIT[3] + arr[I[t * 3 + 1] * stride + k] * HIT[4] + arr[I[t * 3 + 2] * stride + k] * HIT[5];
}

// Calls fn(h, dx, dy, dz) for every lattice cell (n along a face's edge) whose
// direction can fall on the chunk's ground (m.fb: its extent on each cube face).
function forCells(m, n, seed, fn) {
  for (const [f, aMin, aMax, bMin, bMax] of m.fb) {
    const F = FACES[f];
    const I0 = clamp(Math.floor(((aMin + 1) / 2) * n) - 1, 0, n - 1), I1 = clamp(Math.floor(((aMax + 1) / 2) * n), 0, n - 1);
    const J0 = clamp(Math.floor(((bMin + 1) / 2) * n) - 1, 0, n - 1), J1 = clamp(Math.floor(((bMax + 1) / 2) * n), 0, n - 1);
    for (let J = J0; J <= J1; J++) for (let I = I0; I <= I1; I++) {
      const h = cellHash(seed, f, I, J, n & 0xffff);
      const fi = I + rnd(h, 1), fj = J + rnd(h, 2);
      const x = Math.tan(((fi / n) * 2 - 1) * Q4), y = Math.tan(((fj / n) * 2 - 1) * Q4);
      const Dx = F.n[0] + x * F.u[0] + y * F.v[0], Dy = F.n[1] + x * F.u[1] + y * F.v[1], Dz = F.n[2] + x * F.u[2] + y * F.v[2];
      const l = Math.hypot(Dx, Dy, Dz);
      fn(h, Dx / l, Dy / l, Dz / l);
    }
  }
}

// ---------------------------------------------------------------- what the ground is like
// A grid of samples over the chunk (and a margin round it), each with every
// number the rock rules need. Rocks read it with a bilinear lookup.
// Fields (one Float32Array each):
const F_H = 0, F_WL = 1, F_UP = 2, F_CLIFF = 3, F_T = 4, F_M = 5, F_GLAC = 6, F_GLACIER = 7, F_VOLC = 8, F_CONE = 9,
  F_LAYER = 10, F_MOUNT = 11, F_SHORECLIFF = 12, F_LAKE = 13;
const NF = 14;
const HW = [0, 0];

// How strongly a volcano shapes this spot: 1 on the cone, fading out over its
// lava plain; and how near the crater (1 at the rim). Returns [plain, cone].
const VOUT = [0, 0];
function volcanoAt(map, x, y, z) {
  VOUT[0] = 0; VOUT[1] = 0;
  if (!map.vnear) return VOUT;
  sampleMapCubic(map, map.height, x, y, z);
  const node = LAST.node, V = map.vol;
  for (let s = 0; s < 3; s++) {
    const k = map.vnear[node * 3 + s];
    if (k < 0) break;
    const o = k * VS, dx = x - V[o], dy = y - V[o + 1], dz = z - V[o + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * R;
    const Rb = V[o + 5], Rs = V[o + 15];
    VOUT[0] = Math.max(VOUT[0], 1 - smooth(0.7 * Rs, 1.15 * Rs, d));
    VOUT[1] = Math.max(VOUT[1], 1 - smooth(0.45 * Rb, 1.0 * Rb, d));
  }
  return VOUT;
}

function groundGrid(shape, m, size, s) {
  const gs = Math.max(4, 3 * s);                 // grid spacing (m)
  const reach = Math.max(24, 3 * gs);            // how far uphill a cliff is looked for
  // the ground mesh's extent along the ground, and a margin for the cliff search
  const mg = Math.max(2 * gs, 0.6 * reach);
  const u0 = m.uMin - mg, v0 = m.vMin - mg;
  const GU = Math.max(2, Math.ceil((m.uMax - m.uMin + 2 * mg) / gs) + 1), GV = Math.max(2, Math.ceil((m.vMax - m.vMin + 2 * mg) / gs) + 1);
  const NN = GU * GV;
  const F = Array.from({ length: NF }, () => new Float32Array(NN));
  const map = shape.map;
  const dir = (u, v, out) => {
    const x = m.ux * m.cl + u * m.t1x + v * m.t2x, y = m.uy * m.cl + u * m.t1y + v * m.t2y, z = m.uz * m.cl + u * m.t1z + v * m.t2z;
    const l = Math.hypot(x, y, z);
    out[0] = x / l; out[1] = y / l; out[2] = z / l;
  };
  const d = [0, 0, 0];
  // map fields: smooth on the scale of the map's ~30 km grid, so a 3 x 3 look
  // over the chunk is enough
  const MF = [F_GLAC, F_GLACIER, F_LAYER, F_MOUNT, F_VOLC, F_CONE];
  const mv = new Float64Array(9 * MF.length);
  for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) {
    dir(u0 + (a / 2) * (GU - 1) * gs, v0 + (b / 2) * (GV - 1) * gs, d);
    sampleMapCubic(map, map.height, d[0], d[1], d[2]);
    const o = (a + 3 * b) * MF.length;
    mv[o] = map.glac ? sampleLast(map, map.glac) : 0;
    mv[o + 1] = map.glacier ? sampleLast(map, map.glacier) : 0;
    mv[o + 2] = map.layer ? sampleLast(map, map.layer) : 0;
    mv[o + 3] = sampleLast(map, map.mount);
    const vo = volcanoAt(map, d[0], d[1], d[2]);
    mv[o + 4] = vo[0]; mv[o + 5] = vo[1];
  }
  for (let j = 0; j < GV; j++) for (let i = 0; i < GU; i++) {
    const q = i + GU * j;
    dir(u0 + i * gs, v0 + j * gs, d);
    shape.heightWater(d[0], d[1], d[2], gs, HW);
    F[F_H][q] = HW[0]; F[F_WL][q] = HW[1];
    F[F_T][q] = shape.temperature(d[1], HW[0]);
    F[F_M][q] = shape.moisture(d[0], d[1], d[2]);
    const fa = (2 * i) / (GU - 1), fb = (2 * j) / (GV - 1);
    const a = Math.min(1, fa | 0), b = Math.min(1, fb | 0), ta = fa - a, tb = fb - b;
    for (let k = 0; k < MF.length; k++) {
      const o00 = (a + 3 * b) * MF.length + k, L = MF.length;
      F[MF[k]][q] = (mv[o00] * (1 - ta) + mv[o00 + L] * ta) * (1 - tb) + (mv[o00 + 3 * L] * (1 - ta) + mv[o00 + 4 * L] * ta) * tb;
    }
  }
  const H = F[F_H];
  const at = (A, u, v) => {
    const fu = clamp((u - u0) / gs, 0, GU - 1.001), fv = clamp((v - v0) / gs, 0, GV - 1.001);
    const i = fu | 0, j = fv | 0, tu = fu - i, tv = fv - j, q = i + GU * j;
    return (A[q] * (1 - tu) + A[q + 1] * tu) * (1 - tv) + (A[q + GU] * (1 - tu) + A[q + GU + 1] * tu) * tv;
  };
  // slope, and the steepest climb within reach uphill (a cliff above), and
  // for the sea's edge: high ground close by (a cliffed coast)
  const steps = Math.max(2, Math.round(reach / gs));
  for (let j = 0; j < GV; j++) for (let i = 0; i < GU; i++) {
    const q = i + GU * j;
    const i0 = Math.max(0, i - 1), i1 = Math.min(GU - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(GV - 1, j + 1);
    const gx = (H[i1 + GU * j] - H[i0 + GU * j]) / ((i1 - i0) * gs), gy = (H[i + GU * j1] - H[i + GU * j0]) / ((j1 - j0) * gs);
    const g = Math.hypot(gx, gy);
    F[F_UP][q] = 1 / Math.sqrt(1 + g * g);
    const u = u0 + i * gs, v = v0 + j * gs;
    let cliff = g;
    if (g > 1e-4) {
      const ex = gx / g, ey = gy / g;
      for (let k = 1; k <= steps; k++) {
        const L = k * gs;
        cliff = Math.max(cliff, (at(H, u + ex * L, v + ey * L) - H[q]) / L);
      }
    }
    F[F_CLIFF][q] = cliff;
    if (F[F_WL][q] < 0.01 && H[q] < 8) {
      let hi = -1e9;
      const L = Math.max(60, 2 * gs);
      for (let a = 0; a < 8; a++) { const c = Math.cos(a * Q4), sn = Math.sin(a * Q4); hi = Math.max(hi, at(H, u + c * L, v + sn * L)); }
      F[F_SHORECLIFF][q] = hi;
    } else F[F_SHORECLIFF][q] = -1e9;
  }
  return { F, GU, GV, NN, gs, u0, v0, at };
}

// How high the land rises within 60 m of a spot at the sea's edge (exact, for sea stacks).
function shoreHigh(shape, dx, dy, dz) {
  let ex = -dz, ez = dx;
  const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
  const nx = dy * ez, ny = dz * ex - dx * ez, nz = -dy * ex;
  const e = 60 / R;
  let hi = -1e9;
  for (let a = 0; a < 8; a++) {
    const c = Math.cos(a * Q4) * e, sn = Math.sin(a * Q4) * e;
    const x = dx + ex * c + nx * sn, y = dy + ny * sn, z = dz + ez * c + nz * sn;
    const l = Math.hypot(x, y, z);
    shape.heightWater(x / l, y / l, z / l, 8, HW);
    hi = Math.max(hi, HW[0]);
  }
  return hi;
}

// ---------------------------------------------------------------- output
class Out {
  constructor() { this.a = new Float32Array(PER * 256); this.n = 0; }
  push() {
    if (this.n + PER > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    const k = this.n; this.n += PER; return k;
  }
}

// ---------------------------------------------------------------- rock kinds
// The rock under a spot: volcano -> basalt; layered regions -> the bed at this
// height (sandstone in dry warm lands, limestone otherwise, a few red beds);
// mountains -> granite (some slate and limestone); else a regional mix.
function kindAt(shape, sd, x, y, z, H, T, M, layer, mount, volc, r) {
  if (volc > 0.35 + 0.3 * r) return BASALT;
  if (layer > 0.3) {
    const j = Math.floor((H + shape.layerShift(x, y, z)) / LAYER);
    let jj = j; for (let k = 0; k < 8 && !hardBed(jj + 1); k++) jj++;     // the hard bed above (the cliff the blocks fell from)
    const b = mix(jj * 7919 + 13) / 4294967296;
    const dry = smooth(0.55, 0.3, M) * smooth(4, 14, T);
    if (b < 0.25 + 0.55 * dry) return b < 0.12 + 0.3 * dry ? REDSTONE : SANDSTONE;
    return b > 0.93 ? SLATE : LIMESTONE;
  }
  // high mountain rock: dark slate and schist split in thin layers (as the ground, ground.js)
  const slateK = smooth(700, 1800, H + 800 * sd.nKind(x * 400, y * 400, z * 400));
  if (r < 0.9 * slateK) return sd.nKind(x * 150 + 5, y * 150, z * 150) > 0 ? SCHIST : SLATE;
  if (mount > 0.25) return r < 0.7 ? GRANITE : r < 0.85 ? SLATE : LIMESTONE;
  // regional geology, provinces a few hundred km across
  const p = sd.nKind(x * 18, y * 18, z * 18) + 0.4 * sd.nKind(x * 70 + 9, y * 70, z * 70);
  if (p < -0.25) return GRANITE;
  if (p < 0.05) return r < 0.6 ? LIMESTONE : GRANITE;
  if (p < 0.35) return r < 0.7 ? SANDSTONE : LIMESTONE;
  return r < 0.15 ? BASALT : r < 0.6 ? GRANITE : SANDSTONE;
}

// ---------------------------------------------------------------- the causes
// Everything that puts rocks somewhere, each 0..1, from the ground numbers f
// (see the F_ fields) at a direction. Written into CA (see the C_ indices),
// with the chance of a rock of each class (before the clumping) in CA[C_P0..].
const C_TALUS = 0, C_ALPINE = 1, C_ICE = 2, C_RIVER = 3, C_SHORE = 4, C_ROCKY = 5, C_DESERT = 6, C_VOLC = 7, C_LONE = 8, C_STACK = 9;
const C_P0 = 10, C_STEEP = 14, C_SNOW = 15, C_CONE = 16;
const CA = new Float64Array(17);
function causes(sd, f, dx, dy, dz, lake) {
  const H = f[F_H], WL = f[F_WL], up = f[F_UP], cliff = f[F_CLIFF], T = f[F_T], M = f[F_M];
  const glac = f[F_GLAC], glacier = f[F_GLACIER], volc = f[F_VOLC], cone = f[F_CONE], layer = f[F_LAYER], mount = f[F_MOUNT];
  const depth = WL - H;
  CA.fill(0);
  if (depth > 6) return CA;                                    // deep water: nothing seen
  // the water level is a river's or lake's own level near inland water,
  // and sea level (0) everywhere else
  const inland = WL > 0.01, sea = !inland;
  const steepRock = 1 - smooth(0.5, 0.62, up);                 // sheer: rocks do not stay
  // talus and scree: below cliffs and on steep broken slopes
  const talus = Math.max(smooth(0.55, 1.15, cliff) * smooth(0.45, 0.7, up), 0.6 * smooth(0.62, 0.72, up) * (1 - smooth(0.8, 0.9, up)) * smooth(0.25, 0.6, cliff));
  // frost-shattered ground: high and cold, above the trees (boulder fields, felsenmeer)
  const frost = smooth(-1, -9, T) * smooth(0.55, 0.75, up) * smooth(200, 900, H);
  const alpine = Math.max(frost, smooth(0.2, 0.55, mount) * smooth(4, -4, T) * smooth(0.6, 0.8, up));
  // glaciers of the ice ages: moraines in the troughs, erratics where the ice reached
  const moraine = glac * smooth(0.6, 0.8, up);
  const erratic = Math.max(glacier * 0.6, glac) * smooth(0.7, 0.9, up);
  // running water
  let riverbed = 0, bar = 0, lakeShore = 0;
  if (inland && depth > -2.5) {
    if (lake) lakeShore = (depth > -0.8 && depth < 0.9) ? 1 - smooth(0.3, 0.9, Math.abs(depth - 0.05)) : 0;
    else {
      riverbed = depth > 0 ? 1 - smooth(2.5, 4, depth) : 0;
      // gravel bars just above the water, in patches along the banks (the inside of bends)
      const b = sd.nBar(dx * R / 40, dy * R / 40, dz * R / 40);
      bar = depth <= 0 ? (1 - smooth(0.4, 1.6, -depth)) * smooth(-0.25, 0.3, b) : 0;
    }
  }
  // the sea's edge
  let beach = 0, rockyShore = 0, stack = 0;
  if (sea && H > -6 && H < 12) {
    const shoreHi = f[F_SHORECLIFF];
    const hard = Math.max(smooth(8, 30, shoreHi), 1 - smooth(0.82, 0.95, up), smooth(0.4, 0.9, cliff));
    const band = smooth(-2.5, -0.5, H) * (1 - smooth(2.5, 5, H));
    // pebble beaches: on cool coasts and wherever the coast is hard rock
    const prov = sd.nProv(dx * 300, dy * 300, dz * 300);
    const pebbly = Math.max(smooth(14, 6, T), hard, smooth(0.15, 0.45, prov));
    beach = band * pebbly;
    rockyShore = smooth(-3, -0.5, H) * (1 - smooth(3, 10, H)) * hard;
    if (H < -1.5 && H > -12 && shoreHi > 25) stack = smooth(25, 60, shoreHi);
  }
  // stony desert (reg): wind blew the sand away and left a pavement of pebbles
  const desert = (1 - smooth(0.18, 0.32, M)) * smooth(12, 20, T);
  const reg = desert * smooth(-0.1, 0.25, sd.nProv(dx * 900 + 3, dy * 900, dz * 900)) * smooth(0.85, 0.95, up) * (H > 4 ? 1 : 0);
  const desertStones = desert * (H > 3 ? 1 : 0);
  // volcanoes: lava blocks and bombs on the cone, cinders on the plain
  const lava = cone * smooth(0.55, 0.75, up);
  const cinder = Math.max(volc * 0.5, cone);
  // thin soil: lone rocks in meadows and woods; almost none on deep-soil plains
  const thin = Math.max(1 - smooth(0.88, 0.985, up), smooth(250, 1500, H) * 0.6, smooth(0.1, 0.4, mount) * 0.7, layer * 0.3 * (1 - smooth(0.93, 0.99, up)));
  const lone = (0.06 + 0.94 * thin) * smooth(0.5, 3, H - WL);

  CA[C_TALUS] = talus; CA[C_ALPINE] = alpine; CA[C_ICE] = Math.max(moraine, erratic); CA[C_RIVER] = riverbed + bar;
  CA[C_SHORE] = Math.max(beach, lakeShore); CA[C_ROCKY] = rockyShore; CA[C_DESERT] = Math.max(reg, desertStones * 0.5);
  CA[C_VOLC] = Math.max(lava, cinder * 0.6); CA[C_LONE] = lone * 0.3; CA[C_STACK] = stack; CA[C_CONE] = cone;
  // deep snow buries the small ones
  const snowCover = (1 - smooth(-6, -1, T)) * smooth(0.35, 0.6, up);
  CA[C_SNOW] = snowCover; CA[C_STEEP] = steepRock;
  const keep = 1 - steepRock, buried = 1 - 0.85 * snowCover;
  // pebbles and gravel
  CA[C_P0] = keep * buried * Math.max(0.95 * bar, 0.6 * riverbed, 0.75 * beach, 0.45 * lakeShore, 0.85 * reg, 0.55 * talus, 0.4 * alpine, 0.5 * moraine,
    0.45 * cinder, 0.35 * rockyShore, 0.06 * desertStones, 0.05 * lone);
  // stones and cobbles
  CA[C_P0 + 1] = keep * buried * Math.max(0.55 * riverbed, 0.45 * bar, 0.4 * beach, 0.35 * lakeShore, 0.55 * rockyShore, 0.5 * talus, 0.3 * alpine, 0.35 * moraine,
    0.12 * reg, 0.1 * desertStones, 0.35 * lava, 0.1 * cinder, 0.04 * lone);
  // boulders
  CA[C_P0 + 2] = keep * Math.max(0.55 * talus, 0.18 * alpine, 0.3 * moraine, 0.1 * erratic, 0.45 * rockyShore, 0.06 * beach, 0.12 * riverbed * smooth(0.98, 0.9, up),
    0.06 * lakeShore, 0.04 * desertStones * (1 - smooth(0.9, 0.98, up)) + 0.01 * desertStones, 0.3 * lava, 0.08 * lone * (1 + 2 * smooth(0.95, 0.85, up)));
  // great boulders, erratics, sea stacks
  CA[C_P0 + 3] = keep * Math.max(0.25 * talus * smooth(0.8, 1.4, cliff), 0.012 * alpine, 0.035 * moraine, 0.04 * erratic, 0.1 * rockyShore, 0.3 * stack,
    0.05 * lava, 0.012 * lone, 0.01 * desertStones);
  return CA;
}

// Landforms' minerals (PACK.md): shape.mineralAt(x, y, z) -> MineralId at a
// world point (metres from the centre), and shape.mineralNames[id]. Until
// they exist, rocks keep the kind worked out here and R_MINERAL = -1.
const NAME_KIND = [['obsidian', OBSIDIAN], ['basalt', BASALT], ['slate', SLATE], ['schist', SCHIST], ['granite', GRANITE],
  ['limestone', LIMESTONE], ['red', REDSTONE], ['sandstone', SANDSTONE]];
const mineralKinds = new WeakMap();
function kindOfMineral(shape, id) {
  let t = mineralKinds.get(shape);
  if (!t) { t = []; mineralKinds.set(shape, t); }
  if (t[id] === undefined) {
    const name = String((shape.mineralNames && shape.mineralNames[id]) || '').toLowerCase();
    t[id] = -1;   // ores and crystals: the rock stays the host rock, with the ore's id kept
    for (const [w, k] of NAME_KIND) if (name.includes(w)) { t[id] = k; break; }
  }
  return t[id];
}

const hasSea = (F, NN) => { for (let q = 0; q < NN; q++) if (F[F_WL][q] < 0.01 && F[F_H][q] < -1.5 && F[F_H][q] > -12) return true; return false; };

// ---------------------------------------------------------------- the main entry
// shape: PlanetShape with its map; res: buildChunk's result; (ox, oy, oz):
// the chunk's corner; s: voxel size (m). Returns a Float32Array or null.
const FV = new Float64Array(NF);
export function placeRocks(shape, res, ox, oy, oz, s) {
  if (!res || !res.ground || !shape.map) return null;
  const level = Math.round(Math.log2(s));
  if (level > ROCK_MAX_LEVEL) return null;
  const size = 32 * s;
  const sd = seedData(shape);
  const map = shape.map;
  const m = meshIndex(res.ground, ox, oy, oz, size);
  const grid = groundGrid(shape, m, size, s);
  const { F, NN, GU, gs, u0, v0, at } = grid;
  // a lake or a river here? (asked once per chunk, of the map's rivers)
  let lake = false, anyInland = false;
  for (let q = 0; q < NN && !anyInland; q++) if (F[F_WL][q] > 0.01) anyInland = true;
  if (anyInland) {
    let best = Infinity;
    nearRivers(map, m.ux, m.uy, m.uz, R, 25, (Ai, B, t, dist) => { if (dist < best) { best = dist; lake = map.lake[Ai] > -1e8; } });
  }
  // the chance of each class of rock at every grid point
  const PC = [0, 1, 2, 3].map(() => new Float32Array(NN));
  let any = false;
  const d = [0, 0, 0];
  for (let q = 0; q < NN; q++) {
    const i = q % GU, j = (q - i) / GU;
    for (let k = 0; k < NF; k++) FV[k] = F[k][q];
    const u = u0 + i * gs, v = v0 + j * gs;
    const x = m.ux * m.cl + u * m.t1x + v * m.t2x, y = m.uy * m.cl + u * m.t1y + v * m.t2y, z = m.uz * m.cl + u * m.t1z + v * m.t2z;
    const l = Math.hypot(x, y, z); d[0] = x / l; d[1] = y / l; d[2] = z / l;
    const c = causes(sd, FV, d[0], d[1], d[2], lake);
    for (let k = 0; k < 4; k++) { PC[k][q] = c[C_P0 + k]; if (c[C_P0 + k] > 0.001) any = true; }
  }
  const noRocks = !any && !(level <= 6 && hasSea(F, NN));   // ORES: outcrops are still looked for
  if (noRocks && level > OUT_MAX_LEVEL) return null;
  const out = new Out();
  const g = res.ground;
  let stackHere = 0;
  for (let ci = 0; ci < CLASSES.length; ci++) {
    const C = CLASSES[ci];
    if (level > C.maxLevel || noRocks) continue;
    const PCc = PC[ci];
    const pScale = ci === 0 ? 2.5 : ci === 1 ? 6 : ci === 2 ? 30 : 120;
    forCells(m, C.n, sd.hash ^ Math.imul(ci + 1, 0x632be5ab), (h, dx, dy, dz) => {
      // a quick look first: most cells hold no rock
      const r0 = rnd(h, 3);
      const u = m.cl * (dx * m.t1x + dy * m.t1y + dz * m.t1z), v = m.cl * (dx * m.t2x + dy * m.t2y + dz * m.t2z);
      let p = at(PCc, u, v);
      if (ci === 3) {
        // sea stacks: off cliffed coasts (asked exactly, the grid is too small to see the cliff)
        const H = at(F[F_H], u, v);
        if (H < -1.5 && H > -12 && at(F[F_WL], u, v) < 0.01 && r0 < 0.3 * 1.4) {
          const hi = shoreHigh(shape, dx, dy, dz);
          if (hi > 25) { stackHere = smooth(25, 60, hi); p = Math.max(p, 0.3 * stackHere); }
        } else stackHere = 0;
      }
      if (r0 >= p * 1.4) return;
      // clumps: rocks lie in fields and drifts, not evenly
      const patch = 0.12 + 1.28 * smooth(-0.45, 0.5, sd.nPatch(dx * R / pScale, dy * R / pScale, dz * R / pScale));
      if (r0 >= p * patch) return;

      // ---- the rock is there: find the ground the player sees
      if (!castDown(m, dx, dy, dz)) return;
      const px = HIT[0], py = HIT[1], pz = HIT[2];
      if (px < 0 || py < 0 || pz < 0 || px >= size || py >= size || pz >= size) return;  // another chunk's
      for (let k = 0; k < NF; k++) FV[k] = at(F[k], u, v);
      const H = FV[F_H], WL = FV[F_WL], up = FV[F_UP], cliff = FV[F_CLIFF], T = FV[F_T], M = FV[F_M];
      FV[F_SHORECLIFF] = ci === 3 && stackHere > 0 ? 25 + 35 * stackHere : FV[F_SHORECLIFF];
      // lying snow on the ground (chunkgen's bio.y) buries gravel and most stones
      const snowG = g.bio ? atHit(m, g.bio, 4, 1) : 0;
      if (ci <= 1 && rnd(h, 14) < smooth(0.3, 0.8, snowG) * (ci === 0 ? 0.95 : 0.7)) return;
      const c = causes(sd, FV, dx, dy, dz, lake);
      const r1 = rnd(h, 4), r2 = rnd(h, 5), r3 = rnd(h, 6), r4 = rnd(h, 7), r5 = rnd(h, 8);

      // what put it here (the strongest cause, picked by weight)
      let cause = C_LONE, best = -1;
      for (let k = 0; k <= C_STACK; k++) { const w = c[k] * (0.6 + 0.8 * rnd(h, 20 + k)); if (w > best) { best = w; cause = k; } }
      if (ci === 3 && c[C_STACK] > 0.2 && r2 < c[C_STACK]) cause = C_STACK;

      let kind = kindAt(shape, sd, dx, dy, dz, H, T, M, FV[F_LAYER], FV[F_MOUNT], FV[F_VOLC], r1);
      // the rock under the spot, from landforms' minerals when it has them
      let mineral = -1;
      if (typeof shape.mineralAt === 'function') {
        const l = Math.hypot(ox + px, oy + py, oz + pz), dd = 1.5 / l;       // 1.5 m down, in the rock itself
        mineral = shape.mineralAt((ox + px) * (1 - dd), (oy + py) * (1 - dd), (oz + pz) * (1 - dd));
        const mk = mineral >= 0 ? kindOfMineral(shape, mineral) : -1;
        if (mk >= 0 && cause !== C_RIVER && cause !== C_ICE && cause !== C_SHORE) kind = mk;   // carried rocks are foreign
      }
      // volcanic ground as the ground colours see it (chunkgen's aGeo.x: belts 0.02-0.12,
      // cones 0.3-0.6, the youngest lava near the crater 0.8-1); else from the map
      const volcG = g.geo ? atHit(m, g.geo, 4, 0) : Math.max(0.1 * FV[F_VOLC], 0.6 * FV[F_CONE]);
      const vk = smooth(0.3, 0.6, volcG);
      // obsidian ridges: glassy black where the cones' lava is youngest, in tongues
      const obs = vk * smooth(0.8, 0.97, volcG) * smooth(0.6, 0.75, 0.5 + 0.6 * sd.nPatch(dx * R / 90 + 7, dy * R / 35, dz * R / 90));
      // only on bare young lava: rock or scree showing, no soil or plants grown over it yet
      const bare = g.mat ? atHit(m, g.mat, 4, 3) + 0.6 * atHit(m, g.mat, 4, 2) : 1 - smooth(0.88, 0.97, up);
      if (mineral < 0 && bare > 0.45 && (cause === C_VOLC || cause === C_TALUS || cause === C_ALPINE || cause === C_LONE) && rnd(h, 13) < 0.9 * obs) kind = OBSIDIAN;
      // ash steppes: dry ground across volcanic belts, its stones half buried in grey-ochre ash
      const ash = smooth(0.02, 0.12, volcG) * (1 - vk) * smooth(0.35, 0.75, 1 - M);
      let tex = KIND_TEX[kind];
      const columnar = kind === BASALT && r5 < 0.7;          // basalt breaks into six-sided columns
      const layered = kind === SANDSTONE || kind === LIMESTONE || kind === REDSTONE || kind === SLATE || kind === SCHIST;
      // size: many small, few big
      let sz = C.min * (C.max / C.min) ** (r3 ** C.pow);
      let shp = SH.BLOCK, sink = 0.2 + 0.2 * r4;
      const pick = (arr) => arr[Math.floor(r2 * arr.length) % arr.length];
      switch (cause) {
        case C_TALUS: // talus: fresh angular blocks; layered rock breaks into slabs
          shp = layered && r5 < 0.55
            ? pick([SH.SLAB, SH.SLAB_THICK, SH.TABLE, SH.BLOCK]) : pick([SH.BLOCK, SH.BLOCK_LONG, SH.WEDGE, SH.SHARD, SH.SHARD, SH.SLAB_THICK]);
          if (columnar) { shp = pick([SH.COLUMN, SH.COLUMN, SH.COLUMN_STUB, SH.COLUMN]); sz = Math.min(sz, 3.5); }   // toppled columns below a basalt cliff
          if (kind === OBSIDIAN) shp = pick([SH.SHARD, SH.SHARD, SH.WEDGE]);
          sz *= 1 + 0.6 * (1 - smooth(0.6, 1.2, cliff));   // the big blocks roll farthest, to the foot of the fan
          sink = 0.12 + 0.15 * r4;
          break;
        case C_ALPINE: // frost-shattered boulder fields, split rocks, old weathered tors
          shp = pick([SH.BLOCK, SH.SHARD, SH.SPLIT, SH.CORESTONE, SH.BLOCK_LONG, SH.WEDGE, SH.SLAB_THICK]);
          if ((kind === SLATE || kind === SCHIST) && r5 < 0.75) shp = pick([SH.SLAB, SH.SLAB, SH.SLAB_THICK, SH.SHARD, SH.WEDGE]);   // thin split plates
          if (kind === OBSIDIAN) shp = SH.SHARD;
          sink = 0.15 + 0.2 * r4;
          break;
        case C_ICE: // carried by the ice: rounded, some cracked in two by frost; any rock from up-valley
          shp = pick([SH.ROUND, SH.LUMPY, SH.CORESTONE, SH.SPLIT, SH.ROUND, SH.SPLIT_TALL, SH.BLOCK]);
          if (r5 < 0.35) { kind = r5 < 0.2 ? GRANITE : LIMESTONE; tex = KIND_TEX[kind]; }
          sink = 0.15 + 0.25 * r4;
          break;
        case C_RIVER: // rolled by the river: rounded cobbles of every rock from upstream
          shp = ci === 0 ? pick([SH.COBBLE, SH.ROUND, SH.COBBLE, SH.LUMPY]) : pick([SH.COBBLE, SH.COBBLE, SH.ROUND, SH.LUMPY, SH.CORESTONE]);
          kind = [GRANITE, GRANITE, BASALT, SANDSTONE, LIMESTONE, kind, kind, kind][Math.floor(r5 * 8)];
          tex = TX_SMOOTH;
          sink = 0.25 + 0.2 * r4;
          if (ci === 2) sz = Math.min(sz, 1.6);
          break;
        case C_SHORE: // beach and lake shore: wave-rounded pebbles and cobbles
          shp = pick([SH.COBBLE, SH.COBBLE, SH.ROUND, SH.SLAB]);
          tex = TX_SMOOTH;
          sink = 0.25 + 0.2 * r4;
          break;
        case C_ROCKY: // rocky shore: blocks fallen from the cliff, worn round at the waterline
          shp = H < 1 ? pick([SH.ROUND, SH.CORESTONE, SH.LUMPY, SH.BLOCK]) : pick([SH.BLOCK, SH.BLOCK_LONG, SH.SHARD, SH.SLAB_THICK, SH.CORESTONE]);
          if (columnar && H >= 1) { shp = pick([SH.COLUMN, SH.COLUMN_STUB]); sz = Math.min(sz, 3.5); }
          sink = 0.15 + 0.2 * r4;
          break;
        case C_DESERT: // desert: a pavement of wind-polished pebbles; scattered stones
          shp = ci === 0 ? pick([SH.SLAB, SH.COBBLE, SH.SHARD, SH.BLOCK]) : pick([SH.BLOCK, SH.SHARD, SH.SLAB_THICK, SH.CORESTONE, SH.TABLE]);
          sink = ci === 0 ? 0.35 : 0.2 + 0.15 * r4;
          if (ci <= 1 && r5 < 0.65) kind = VARNISHED;      // long-exposed desert stones go dark
          break;
        case C_VOLC: // volcano: rough lava blocks, spindle bombs near the crater, cinders
          if (kind !== OBSIDIAN) { kind = BASALT; tex = TX_BASALT; }
          shp = ci >= 2 && c[C_CONE] > 0.6 && r5 < 0.35 ? SH.BOMB : pick([SH.SCORIA, SH.SCORIA, SH.SHARD, SH.BLOCK]);
          if (ci >= 1 && cliff > 0.6 && r5 < 0.6 && kind === BASALT) { shp = pick([SH.COLUMN, SH.COLUMN_STUB]); sz = Math.min(sz, 3.5); }   // below a lava cliff
          if (kind === OBSIDIAN) shp = pick([SH.SHARD, SH.SHARD, SH.WEDGE, SH.SLAB_THICK]);
          sink = 0.15 + 0.2 * r4;
          break;
        case C_STACK: // a sea stack: a pillar of the cliff left standing by the waves
          shp = SH.STACK; sz = 6 + 14 * r3; sink = 0.06 + 0.04 * r4;
          if (kind === BASALT && r5 < 0.5) { kind = GRANITE; tex = KIND_TEX[kind]; }
          break;
        default: // lone rocks in meadows and woods, half buried
          shp = pick([SH.ROUND, SH.CORESTONE, SH.LUMPY, SH.BLOCK, SH.SPLIT, SH.SLAB_THICK, SH.TABLE]);
          sink = 0.3 + 0.25 * r4;
      }

      if (ci === 0) {
        // a patch of pebbles: rounded where water or ice rolled them, sharp where they broke off
        const round = cause === C_RIVER || cause === C_SHORE || cause === C_ICE || cause === C_LONE;
        shp = (round ? PATCH_ROUND : PATCH_ANGULAR) + (r3 < 0.4 ? 0 : r3 < 0.8 ? 1 : 2);
        sink = 0.35;
        if (round && cause !== C_LONE) tex = TX_SMOOTH;
      }
      // lying on the slope: the rock's up mostly follows the ground, a little tipped
      const nx = atHit(m, g.nrm, 3, 0), ny = atHit(m, g.nrm, 3, 1), nz = atHit(m, g.nrm, 3, 2);
      const lu = Math.hypot(nx, ny, nz) || 1;
      let ax = 0.3 * dx + 0.7 * nx / lu, ay = 0.3 * dy + 0.7 * ny / lu, az = 0.3 * dz + 0.7 * nz / lu;
      const tip = shp === SH.STACK ? 0.03 : ci === 0 ? 0.05 : 0.18;
      ax += (rnd(h, 10) - 0.5) * tip; ay += (rnd(h, 11) - 0.5) * tip; az += (rnd(h, 12) - 0.5) * tip;
      if (shp === SH.STACK) { ax = dx * 0.9 + ax * 0.1; ay = dy * 0.9 + ay * 0.1; az = dz * 0.9 + az * 0.1; }
      const al = Math.hypot(ax, ay, az);
      // on a slope, rocks dig in more (the uphill side)
      sink += 0.2 * (1 - smooth(0.7, 0.98, up));

      // moss on wet, mild ground (more in woods); lichen on cold or dry rock
      const wetMild = smooth(0.45, 0.8, M) * smooth(-2, 6, T) * (1 - smooth(22, 28, T));
      let moss = wetMild * (cause === C_RIVER || cause === C_SHORE || cause === C_TALUS ? 0.25 : 1) * (0.55 + 0.45 * r5);
      if (WL - H > -0.3 && (cause === C_RIVER || cause === C_SHORE || cause === C_ROCKY)) moss = 0;     // washed by water
      if (moss < 0.12) moss = -(smooth(0.2, 0.5, M) * (0.3 + 0.7 * smooth(4, -8, T))) * (0.4 + 0.6 * r5) * (cause === C_VOLC ? 0.3 : 1);   // lichen: a negative number
      let snow = Math.max(1 - smooth(-7, -1, T), 0.8 * smooth(0.2, 0.7, snowG)) * (0.6 + 0.4 * r4);
      if (ash > 0.05 && snow < 0.05) {
        snow = -ash * (0.6 + 0.4 * r4);               // an ash coat: a negative number
        moss *= 1 - ash;
        sink += 0.15 * ash;
      }
      if (kind === OBSIDIAN) { tex = TX_SMOOTH + GLASS; if (moss < 0) moss *= 0.3; }

      const k = out.push(), a = out.a;
      a[k + R_SHAPE] = shp; a[k + R_X] = px; a[k + R_Y] = py; a[k + R_Z] = pz; a[k + R_SIZE] = sz;
      a[k + R_KIND] = kind; a[k + R_LAYER] = tex; a[k + R_YAW] = (r2 * 6.2832 * 7) % 6.2832;
      a[k + R_NX] = ax / al; a[k + R_NY] = ay / al; a[k + R_NZ] = az / al;
      a[k + R_MOSS] = moss; a[k + R_SNOW] = snow; a[k + R_SINK] = Math.min(0.6, sink); a[k + R_CLASS] = ci; a[k + R_ID] = h >>> 8;
      a[k + R_MINERAL] = mineral;
    });
  }
  if (level <= OUT_MAX_LEVEL) placeOutcrops(shape, sd, m, grid, out, size, ox, oy, oz);   // ORES
  return out.n ? out.a.slice(0, out.n) : null;
}

// ---------------------------------------------------------------- ORES: outcrops
// A possible outcrop every OUT_G metres (its own lattice); a share OUT_LOOK of
// the cells is looked at (up to five mineralAt calls each), so the cost stays
// ~0.1-0.5 ms a chunk in the workers. Outcrops are drawn and collide as boulders.
export const OUT_G = 11, OUT_LOOK = 1, OUT_MAX_LEVEL = 1;   // only in chunks of 0.5-2 m voxels (the nearest ~150 m)
const OUT_N = Math.round((R * Math.PI) / 2 / OUT_G);
// the depths probed for an ore body whose weathered top shows here (m)
const SHALLOW = [0.9, 2.5, 6, 14], DEEP = [1.2, 3.5, 8, 18, 30];
const CRATERS = new WeakMap();
function pushRock(out, shp, px, py, pz, sz, kind, tex, yaw, ax, ay, az, moss, snow, sink, cls, id, mineral) {
  const k = out.push(), a = out.a;
  a[k + R_SHAPE] = shp; a[k + R_X] = px; a[k + R_Y] = py; a[k + R_Z] = pz; a[k + R_SIZE] = sz;
  a[k + R_KIND] = kind; a[k + R_LAYER] = tex; a[k + R_YAW] = yaw;
  const al = Math.hypot(ax, ay, az) || 1;
  a[k + R_NX] = ax / al; a[k + R_NY] = ay / al; a[k + R_NZ] = az / al;
  a[k + R_MOSS] = moss; a[k + R_SNOW] = snow; a[k + R_SINK] = sink; a[k + R_CLASS] = cls; a[k + R_ID] = id; a[k + R_MINERAL] = mineral;
}
// The outcrop look of ore `mn`: shape and R_LAYER.
function outcropLook(mn, r) {
  const o = OUTCROP[mn], gl = o.glint ? GLASS : 0;   // a glint of metal or glass
  if (o.mode === 'crystal') return [SH.CRYSTAL, TX_SMOOTH + gl + OUT_CRYSTAL];
  if (o.mode === 'solid') {
    const shp = mn === MineralId.STAR_IRON ? [SH.LUMPY, SH.ROUND, SH.BOMB, SH.LUMPY][Math.floor(r * 4)]
      : mn === MineralId.COAL ? [SH.SLAB_THICK, SH.BLOCK, SH.SLAB, SH.WEDGE][Math.floor(r * 4)]
        : [SH.LUMPY, SH.SHARD, SH.SCORIA, SH.ROUND][Math.floor(r * 4)];
    return [shp, TX_SMOOTH + gl + OUT_SOLID];
  }
  return [[SH.CORESTONE, SH.BLOCK, SH.SPLIT, SH.LUMPY, SH.BLOCK_LONG][Math.floor(r * 5)], TX_GRANITE + gl + OUT_VEINED];
}

export function placeOutcrops(shape, sd, m, grid, out, size, ox, oy, oz) {
  if (typeof shape.mineralAt !== 'function') return;
  const { F, at } = grid, g = m.g;
  const P = [0, 0, 0];
  const probe = (dx, dy, dz, depth) => {
    const l = Math.hypot(ox + HIT[0], oy + HIT[1], oz + HIT[2]) - depth;
    return shape.mineralAt(dx * l, dy * l, dz * l);
  };
  forCells(m, OUT_N, sd.hash ^ 0x5bd1e995, (h, dx, dy, dz) => {
    if (rnd(h, 3) > OUT_LOOK) return;
    const u = m.cl * (dx * m.t1x + dy * m.t1y + dz * m.t1z), v = m.cl * (dx * m.t2x + dy * m.t2y + dz * m.t2z);
    const H = at(F[F_H], u, v), WL = at(F[F_WL], u, v), up = at(F[F_UP], u, v), cliff = at(F[F_CLIFF], u, v);
    if (WL - H > 0.4 || up < 0.55) return;                 // not under water, not on a sheer face
    if (!castDown(m, dx, dy, dz)) return;
    const px = HIT[0], py = HIT[1], pz = HIT[2];
    if (px < 0 || py < 0 || pz < 0 || px >= size || py >= size || pz >= size) return;
    // where the bedrock lies close under thin cover; at the foot of a cliff or a
    // river cut, blocks come down from the beds higher up (deeper probes)
    const depths = cliff > 0.6 || (WL > 0.01 && WL - H > -3) ? DEEP : SHALLOW;
    let mn = -1;
    for (const d of depths) {
      const q = probe(dx, dy, dz, d);
      if (OUTCROP[q]) { mn = q; break; }
    }
    if (mn < 0) return;
    const o = OUTCROP[mn];
    const r1 = rnd(h, 4), r2 = rnd(h, 5), r3 = rnd(h, 6);
    const [shp, tex] = outcropLook(mn, r1);
    const sz = o.size[0] + (o.size[1] - o.size[0]) * r2 * r2;
    const nx = atHit(m, g.nrm, 3, 0), ny = atHit(m, g.nrm, 3, 1), nz = atHit(m, g.nrm, 3, 2), nl = Math.hypot(nx, ny, nz) || 1;
    const tilt = shp === SH.CRYSTAL ? 0.5 : 0.7;
    P[0] = (1 - tilt) * dx + tilt * nx / nl; P[1] = (1 - tilt) * dy + tilt * ny / nl; P[2] = (1 - tilt) * dz + tilt * nz / nl;
    const snowG = g.bio ? atHit(m, g.bio, 4, 1) : 0;
    pushRock(out, shp, px, py, pz, sz, OUTCROP_KIND, tex, r3 * 6.2832, P[0], P[1], P[2], 0, 0.6 * smooth(0.3, 0.8, snowG),
      shp === SH.CRYSTAL ? 0.12 : 0.25 + 0.15 * r1, sz < 0.45 ? 1 : 2, h >>> 8, mn);
  });
  placeCraters(shape, sd, m, out, size, ox, oy, oz);
}

// ORES: star-iron lumps in the floor of each small ringfall crater whose centre
// falls on this chunk, and a ring of ejecta stones round its rim.
function placeCraters(shape, sd, m, out, size, ox, oy, oz) {
  let seed = CRATERS.get(shape);
  if (seed === undefined) { seed = craterSeed(shape.seed); CRATERS.set(shape, seed); }
  const C = RINGFALL.CELL, k = R / m.cl, half = size * 0.9 * k + C * 0.01;
  const cx = (ox + size / 2) * k, cy = (oy + size / 2) * k, cz = (oz + size / 2) * k;
  const i0 = Math.floor((cx - half) / C), i1 = Math.floor((cx + half) / C);
  const j0 = Math.floor((cy - half) / C), j1 = Math.floor((cy + half) / C);
  const k0 = Math.floor((cz - half) / C), k1 = Math.floor((cz + half) / C);
  const c = { x: 0, y: 0, z: 0, r: 0, h: 0 };
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let kk = k0; kk <= k1; kk++) {
    if (!craterOfCell(seed, i, j, kk, c)) continue;
    // tangent axes at the crater's centre
    let ex = -c.z, ez = c.x;
    const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
    const nx = c.y * ez, ny = c.z * ex - c.x * ez, nz = -c.y * ex;
    const count = 3 + (c.h % 5), rim = 5 + ((c.h >>> 4) % 6);
    for (let q = 0; q < count + rim; q++) {
      const hq = mix(c.h + Math.imul(q + 1, 0x9e3779b9));
      const isRim = q >= count;
      const ang = rnd(hq, 1) * 6.2832, rr = (isRim ? 0.95 + 0.35 * rnd(hq, 2) : 0.75 * Math.sqrt(rnd(hq, 2))) * c.r / R;
      let dx = c.x + (Math.cos(ang) * ex + Math.sin(ang) * nx) * rr, dy = c.y + Math.sin(ang) * ny * rr, dz = c.z + (Math.cos(ang) * ez + Math.sin(ang) * nz) * rr;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      if (!castDown(m, dx, dy, dz)) continue;
      const px = HIT[0], py = HIT[1], pz = HIT[2];
      if (px < 0 || py < 0 || pz < 0 || px >= size || py >= size || pz >= size) continue;
      const wl = Math.hypot(ox + px, oy + py, oz + pz);
      if (wl < R) continue;                                       // dry land only (minerals.js: g > 0)
      if (isRim) {
        // ejecta: angular blocks of the rock the crater broke
        const under = shape.mineralAt ? shape.mineralAt(dx * (wl - 1.5), dy * (wl - 1.5), dz * (wl - 1.5)) : -1;
        let kind = under >= 0 ? kindOfMineral(shape, under) : -1;
        if (kind < 0) kind = GRANITE;
        const sz = 0.25 + 0.6 * rnd(hq, 3) ** 2;
        pushRock(out, [SH.SHARD, SH.BLOCK, SH.WEDGE, SH.SCORIA][Math.floor(rnd(hq, 4) * 4)], px, py, pz, sz, kind, KIND_TEX[kind],
          rnd(hq, 5) * 6.2832, dx, dy, dz, 0, 0, 0.3, sz < 0.45 ? 1 : 2, hq >>> 8, under);
      } else {
        const [shp, tex] = outcropLook(MineralId.STAR_IRON, rnd(hq, 4));
        const o = OUTCROP[MineralId.STAR_IRON];
        const sz = o.size[0] + (o.size[1] - o.size[0]) * rnd(hq, 3) ** 2;
        pushRock(out, shp, px, py, pz, sz, OUTCROP_KIND, tex, rnd(hq, 5) * 6.2832, dx, dy, dz, 0, 0, 0.35, 1, hq >>> 8, MineralId.STAR_IRON);
      }
    }
  }
}
