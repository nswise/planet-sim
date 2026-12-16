// Where plants grow on the full-size moon. Runs in the background workers,
// right after a chunk of ground is built, so the page never pays for it.
//
// Every possible plant sits on a fixed lattice over the cube faces of the
// moon, worked out from the seed alone: the same tree is always at the same
// spot, whichever chunk (and level of detail) asks for it.
// - Trees and shrubs: one possible tree every 5 m. Chunks of the three finest
//   levels (up to about 400 m from you) get every one; coarser chunks keep
//   one in 4, 16, 64 ... and draw it a little wider, standing for its
//   neighbours, so a forest seen from far still looks closed.
// - Small plants (grass tufts, ferns, flowers, reeds, cattails, water lilies,
//   seagrass): one every 1.4 m, in the finest chunks only (within about 100 m).
// What grows is chosen from the climate (PlanetShape.temperature and
// .moisture), the ground's height and slope, and the water: sea, river or
// lake level from PlanetShape.heightWater.
// Each plant is stored as 9 numbers: type, position (x, y, z from the
// chunk's corner), width scale, height scale, turn, colour (0xRRGGBB), and
// its growth form, from -1 (grown in a crowded forest) to +1 (alone in the open).

import { R } from './planet.js';
import { FACES, nearRivers } from './tectonics.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { BASE_SPECIES, fitness } from '../floraData.js';
import { DIRT, SAND } from '../materials.js';

export const PLANT_MAX_LEVEL = 6;   // chunks up to 2 km across carry plants (seen to about 6 km)
export const PER = 9;               // numbers stored per plant
export const BLOCK = 2;             // tree models are grown in the old engine's blocks of 2 m
const G0 = 5;                       // m between possible trees
const GS = 1.4;                     // m between possible small plants
const Q4 = Math.PI / 4;
const NT = Math.round((R * Math.PI) / 2 / G0);   // tree cells along a cube face's edge
const NS = Math.round((R * Math.PI) / 2 / GS);   // small-plant cells along it

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- the plant types
// Crown shapes for far-away trees (see plants.js): cone, round, flat (umbrella),
// column, palm, bush, cactus.
const BLOB = {
  spruce: 'cone', fir: 'cone', larch: 'cone', redwood: 'cone', cypress: 'column', pine: 'flat', juniper: 'bush',
  broadleaf: 'round', beech: 'round', maple: 'round', birch: 'round', willow: 'round', olive: 'round',
  jungle: 'round', emergent: 'flat', acacia: 'flat', baobab: 'flat', mangrove: 'round',
  palm: 'palm', treefern: 'palm', cactus: 'cactus', shrub: 'bush', dwarf: 'bush',
};
export const TYPES = [
  ...BASE_SPECIES.map((s) => ({ name: s.name, kind: s.kind, H: s.H, bark: s.bark, leaf: s.leaf, tree: true, blob: BLOB[s.kind], sp: s })),
  // bank trees of the new engine (FRESHWATER.md): alders and poplars by rivers and lakes
  { name: 'Alder', kind: 'maple', H: 9, bark: 0x4a4440, leaf: 0x2e5a28, tree: true, blob: 'round', sp: { T: [-6, 18], M: [0.45, 1], density: 0.5 } },
  { name: 'Poplar', kind: 'birch', H: 14, bark: 0xa49c8c, leaf: 0x5c9440, tree: true, blob: 'column', sp: { T: [-4, 27], M: [0.3, 1], density: 0.5 } },
  // small plants
  { name: 'Grass' }, { name: 'Fern' }, { name: 'Flowers' }, { name: 'Reeds' }, { name: 'Cattails' },
  { name: 'Water lily' }, { name: 'Seagrass' }, { name: 'Cattail heads' }, { name: 'Lily flower' }, { name: 'Moss' }, { name: 'Bilberry' },
  { name: 'Log' },                     // a fallen trunk on the forest floor
  // kelp stands on the tree lattice: it grows up to the surface, up to 25 m
  { name: 'Kelp', water: true },
];
export const T_ID = Object.fromEntries(TYPES.map((t, i) => [t.name, i]));
const TREES = TYPES.map((t, i) => i).filter((i) => TYPES[i].tree && !['Mangrove', 'Palm', 'Cactus', 'Shrub', 'Dwarf willow'].includes(TYPES[i].name));
const BANK = ['Willow', 'Alder', 'Poplar', 'Birch'].map((n) => T_ID[n]);
const TROPIC_BANK = ['Jungle tree', 'Palm', 'Tree fern', 'Emergent'].map((n) => T_ID[n]);

// ---------------------------------------------------------------- hashing
function mix(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16; return h >>> 0;
}
const cellHash = (seed, f, i, j, k) => mix(seed ^ mix(Math.imul(f + 1, 0x9e3779b1) ^ mix(i ^ mix(j ^ mix(k + 0x51ed27)))));
const rnd = (h, n) => mix(h + Math.imul(n, 0x9e3779b9)) / 4294967296;

// per-seed noise for clearings and forest edges
const SEEDS = new WeakMap();
function seedData(shape) {
  let d = SEEDS.get(shape);
  if (!d) {
    const r = mulberry32(hashString(String(shape.seed) + '/plants'));
    d = { hash: hashString(String(shape.seed) + '/lattice'), nA: makeNoise3(r), nB: makeNoise3(r), nC: makeNoise3(r) };
    SEEDS.set(shape, d);
  }
  return d;
}

// Openness 0 (forest) .. 1 (clearing, meadow) at a direction.
function clearing(sd, x, y, z) {
  const a = R / 420, b = R / 1500, c = R / 90;
  const v = sd.nA(x * a, y * a, z * a) + 0.6 * sd.nB(x * b, y * b, z * b) + 0.25 * sd.nC(x * c, y * c, z * c);
  return smooth(0.3, 0.62, v);
}

// Share of the ground under tree crowns, from the climate alone (0..1).
function climateCover(T, M) {
  const wet = smooth(0.15, 0.62, M);
  return wet * wet * smooth(-17, -9, T);
}

// Pick among types by weight, with a random number r in 0..1.
function pickWeighted(ids, weights, n, r) {
  let total = 0;
  for (let k = 0; k < n; k++) total += weights[k];
  if (total <= 0) return -1;
  r *= total;
  for (let k = 0; k < n; k++) { r -= weights[k]; if (r <= 0) return ids[k]; }
  return ids[n - 1];
}
const W_IDS = new Int32Array(64), W_W = new Float64Array(64);

// The tree best fitting a spot, chosen at random by fitness and abundance.
function chooseTree(T, M, ground, bank, tropic, r) {
  let n = 0;
  const Mb = bank ? Math.max(M, 0.86) : M;
  for (const id of TREES) {
    const t = TYPES[id];
    if (!bank && (t.name === 'Alder' || t.name === 'Poplar')) continue;
    if (t.sp.ground && !t.sp.ground.includes(ground)) continue;
    const f = fitness(t.sp, T, Mb);
    if (f <= 0.6) continue;
    let w = f * t.sp.density;
    if (bank && BANK.includes(id)) w *= 3;
    W_IDS[n] = id; W_W[n++] = w;
  }
  if (bank && tropic) for (const id of TROPIC_BANK) { W_IDS[n] = id; W_W[n++] = 0.5; }
  return pickWeighted(W_IDS, W_W, n, r);
}

// ---------------------------------------------------------------- the chunk's ground mesh
// Triangles binned on a grid over the chunk, so a ray down a direction finds
// the ground the player actually sees (no tree floats or sinks).
const NB = 24;
function meshIndex(g, ox, oy, oz, size) {
  const cx = ox + size / 2, cy = oy + size / 2, cz = oz + size / 2, cl = Math.hypot(cx, cy, cz);
  const ux = cx / cl, uy = cy / cl, uz = cz / cl;
  // two directions along the ground
  let ax = Math.abs(uy) < 0.9 ? 0 : 1, ay = Math.abs(uy) < 0.9 ? 1 : 0, az = 0;
  let t1x = ay * uz - az * uy, t1y = az * ux - ax * uz, t1z = ax * uy - ay * ux;
  const tl = Math.hypot(t1x, t1y, t1z); t1x /= tl; t1y /= tl; t1z /= tl;
  const t2x = uy * t1z - uz * t1y, t2y = uz * t1x - ux * t1z, t2z = ux * t1y - uy * t1x;
  const P = g.pos, I = g.idx, nt = I.length / 3;
  const half = size * 0.75, cell = (2 * half) / NB;
  const lists = Array.from({ length: NB * NB }, () => []);
  const U = (k) => (P[k * 3] - size / 2) * t1x + (P[k * 3 + 1] - size / 2) * t1y + (P[k * 3 + 2] - size / 2) * t1z;
  const V = (k) => (P[k * 3] - size / 2) * t2x + (P[k * 3 + 1] - size / 2) * t2y + (P[k * 3 + 2] - size / 2) * t2z;
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    // skip walls: chunk skirts and cliffs (nothing grows there)
    const e1x = P[b * 3] - P[a * 3], e1y = P[b * 3 + 1] - P[a * 3 + 1], e1z = P[b * 3 + 2] - P[a * 3 + 2];
    const e2x = P[c * 3] - P[a * 3], e2y = P[c * 3 + 1] - P[a * 3 + 1], e2z = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-12 || Math.abs(nx * ux + ny * uy + nz * uz) < 0.3 * nl) continue;
    const ua = U(a), ub = U(b), uc = U(c), va = V(a), vb = V(b), vc = V(c);
    const i0 = clamp(Math.floor((Math.min(ua, ub, uc) + half) / cell), 0, NB - 1), i1 = clamp(Math.floor((Math.max(ua, ub, uc) + half) / cell), 0, NB - 1);
    const j0 = clamp(Math.floor((Math.min(va, vb, vc) + half) / cell), 0, NB - 1), j1 = clamp(Math.floor((Math.max(va, vb, vc) + half) / cell), 0, NB - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[i + NB * j].push(t);
  }
  return { g, ox, oy, oz, size, cl, ux, uy, uz, t1x, t1y, t1z, t2x, t2y, t2z, half, cell, lists };
}

// Where the ray from the planet's centre along (dx, dy, dz) meets this
// chunk's ground: fills hit = [x, y, z (chunk-local), u, v, w (weights of
// the triangle's corners), triangle] and returns true, or false if it misses.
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
    if (tt <= best) continue; // keep the highest ground (the top of an overhang)
    best = tt;
    HIT[3] = 1 - bu - bv; HIT[4] = bu; HIT[5] = bv; HIT[6] = t;
  }
  if (best < 0) return false;
  HIT[0] = Ox + dx * best; HIT[1] = Oy + dy * best; HIT[2] = Oz + dz * best;
  return true;
}
// A per-vertex attribute at the last hit, interpolated.
function atHit(m, arr, stride, k) {
  const I = m.g.idx, t = HIT[6];
  return arr[I[t * 3] * stride + k] * HIT[3] + arr[I[t * 3 + 1] * stride + k] * HIT[4] + arr[I[t * 3 + 2] * stride + k] * HIT[5];
}

// ---------------------------------------------------------------- lattices
// Calls fn(face, fi, fj, h, dx, dy, dz) for every lattice cell of the given
// spacing (n cells along a face's edge, taking one in k each way) whose
// direction can fall in the box; (fi, fj) are fine-cell coordinates.
const D = [0, 0, 0];
function forCells(ox, oy, oz, size, n, k, seed, fn) {
  for (let f = 0; f < 6; f++) {
    const F = FACES[f];
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity, ok = true;
    for (let c = 0; c < 8; c++) {
      const px = ox + (c & 1 ? size : 0), py = oy + (c & 2 ? size : 0), pz = oz + (c & 4 ? size : 0);
      const dn = px * F.n[0] + py * F.n[1] + pz * F.n[2];
      if (dn <= 0) { ok = false; break; }
      const a = Math.atan((px * F.u[0] + py * F.u[1] + pz * F.u[2]) / dn) / Q4;
      const b = Math.atan((px * F.v[0] + py * F.v[1] + pz * F.v[2]) / dn) / Q4;
      if (a < aMin) aMin = a; if (a > aMax) aMax = a; if (b < bMin) bMin = b; if (b > bMax) bMax = b;
    }
    if (!ok || aMin > 1 || aMax < -1 || bMin > 1 || bMax < -1) continue;
    const nb = Math.ceil(n / k);
    const I0 = clamp(Math.floor(((aMin + 1) / 2) * n / k), 0, nb - 1), I1 = clamp(Math.floor(((aMax + 1) / 2) * n / k), 0, nb - 1);
    const J0 = clamp(Math.floor(((bMin + 1) / 2) * n / k), 0, nb - 1), J1 = clamp(Math.floor(((bMax + 1) / 2) * n / k), 0, nb - 1);
    for (let J = J0; J <= J1; J++) for (let I = I0; I <= I1; I++) {
      const h = cellHash(seed, f, I, J, k);
      const fi = Math.min(n, (I + rnd(h, 1)) * k), fj = Math.min(n, (J + rnd(h, 2)) * k);
      const x = Math.tan(((fi / n) * 2 - 1) * Q4), y = Math.tan(((fj / n) * 2 - 1) * Q4);
      D[0] = F.n[0] + x * F.u[0] + y * F.v[0]; D[1] = F.n[1] + x * F.u[1] + y * F.v[1]; D[2] = F.n[2] + x * F.u[2] + y * F.v[2];
      const l = Math.hypot(D[0], D[1], D[2]);
      fn(h, D[0] / l, D[1] / l, D[2] / l);
    }
  }
}

// ---------------------------------------------------------------- output
class Out {
  constructor() { this.a = new Float32Array(1024); this.n = 0; }
  push(type, x, y, z, sw, sh, yaw, col, form = 0) {
    if (this.n + PER > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    const a = this.a, k = this.n;
    a[k] = type; a[k + 1] = x; a[k + 2] = y; a[k + 3] = z; a[k + 4] = sw; a[k + 5] = sh; a[k + 6] = yaw; a[k + 7] = col; a[k + 8] = form;
    this.n += PER;
  }
}
const rgb = (r, g, b) => (clamp(Math.round(r * 255), 0, 255) << 16) | (clamp(Math.round(g * 255), 0, 255) << 8) | clamp(Math.round(b * 255), 0, 255);
const tint = (hex, k) => rgb((((hex >> 16) & 255) / 255) * k, (((hex >> 8) & 255) / 255) * k, ((hex & 255) / 255) * k);

// Is the nearest water a lake (still water)? Asked of the world map's rivers.
function isLake(map, x, y, z) {
  let best = Infinity, lake = false;
  nearRivers(map, x, y, z, R, 25, (A, B, t, dist) => { if (dist < best) { best = dist; lake = map.lake[A] > -1e8; } });
  return lake;
}

// ---------------------------------------------------------------- the main entry
const HW = [0, 0];

// shape: PlanetShape with its map; res: buildChunk's result; (ox, oy, oz):
// the chunk's corner; s: voxel size (m). Returns a Float32Array or null.
export function placePlants(shape, res, ox, oy, oz, s) {
  if (!res || !res.ground || !shape.map) return null;
  const level = Math.round(Math.log2(s));
  if (level > PLANT_MAX_LEVEL) return null;
  const size = 32 * s;
  const sd = seedData(shape);
  const m = meshIndex(res.ground, ox, oy, oz, size);
  const out = new Out();
  const crowns = level === 0 ? [] : null;           // trees' crowns, for the shade under them
  const k = level <= 2 ? 1 : 2 ** (level - 2);      // coarse chunks: one tree in k x k
  const mw = level <= 2 ? 4 : 2 * s;                 // detail of the height formula for choosing trees
  const e = Math.max(6, s * 1.5) / R;               // step for the slope

  // ---- trees, shrubs, mangroves and kelp
  forCells(ox, oy, oz, size, NT, k, sd.hash, (h, dx, dy, dz) => {
    if (!castDown(m, dx, dy, dz)) return;
    const px = HIT[0], py = HIT[1], pz = HIT[2];
    if (px < 0 || py < 0 || pz < 0 || px >= size || py >= size || pz >= size) return;  // another chunk's
    // no trees where the ground is drawn snowy (the summits' snow, chunkgen.js)
    const gsnow = res.ground.bio ? atHit(m, res.ground.bio, 4, 1) : 0;
    if (gsnow > 0.2 && rnd(h, 7) < smooth(0.2, 0.45, gsnow)) return;
    shape.heightWater(dx, dy, dz, mw, HW);
    const H = HW[0], WL = HW[1];
    const T = shape.temperature(dy, H), M = shape.moisture(dx, dy, dz);
    const r1 = rnd(h, 3), r2 = rnd(h, 4), r3 = rnd(h, 5), yaw = rnd(h, 6) * 6.2832;
    const sea = WL === 0 && H < 0;

    // under water: kelp in cool seas, mangroves at tropical shores
    if (H < WL - 0.05) {
      if (!sea || level > 1) return;
      const depth = -H, Ts = shape.temperature(dy, 0);
      if (Ts > 21 && M > 0.45 && depth < 1.4 && r1 < 0.55) {
        out.push(T_ID.Mangrove, px, py, pz, 0.8 + r2 * 0.4, 0.8 + r2 * 0.4, yaw, tint(TYPES[T_ID.Mangrove].leaf, 0.85 + r3 * 0.3));
      } else if (Ts < 20 && Ts > -1 && depth > 4 && depth < 26 && r1 < 0.7 * smooth(4, 7, depth)) {
        out.push(T_ID.Kelp, px, py, pz, 0.8 + r2 * 0.5, depth * (0.75 + 0.25 * r3), yaw, tint(0x7a6a2a, 0.8 + r3 * 0.35));
      }
      return;
    }
    // the slope, from the same formula
    let ex = -dz, ez = dx;                                   // east-ish, along the ground
    const el = Math.hypot(ex, ez);
    if (el < 1e-6) { ex = 1; ez = 0; } else { ex /= el; ez /= el; }
    const ey = 0;
    const nx2 = dy * ez - dz * ey, ny2 = dz * ex - dx * ez, nz2 = dx * ey - dy * ex; // north-ish
    const h1 = shape.height(dx + ex * e, dy + ey * e, dz + ez * e, mw), h2 = shape.height(dx + nx2 * e, dy + ny2 * e, dz + nz2 * e, mw);
    const run = e * R, gx = (h1 - H) / run, gy = (h2 - H) / run;
    const up = 1 / Math.sqrt(1 + gx * gx + gy * gy);          // cosine of the slope
    if (up < 0.74) return;                                       // steep rock: nothing grows

    const alt = H;
    const bank = WL > 0 && H - WL < 3.5;                        // river flood plain, lake shore
    const coast = WL === 0 && alt < 6;
    const desert = (1 - smooth(0.18, 0.32, M)) * smooth(12, 20, T);
    const beachSand = coast && alt < 5;
    const ground = beachSand || desert > 0.5 ? SAND : DIRT;
    // snow all year only well below freezing on average (tundra still has a summer)
    const snow = (1 - smooth(-14, -9, T)) * smooth(0.35, 0.6, up);
    if (snow > 0.6 && r1 < snow) return;
    const scree = smooth(1800, 3200, alt) * 0.5 + (1 - smooth(0.75, 0.9, up));
    const tropic = T > 20;

    // palms on tropical beaches and at desert oases; mangroves at the tide line
    if (beachSand && !bank) {
      if (tropic && M > 0.45 && alt < 0.8 && up > 0.97 && r1 < 0.45) {
        out.push(T_ID.Mangrove, px, py, pz, 0.8 + r2 * 0.4, 0.8 + r2 * 0.4, yaw, tint(TYPES[T_ID.Mangrove].leaf, 0.85 + r3 * 0.3));
      } else if (tropic && alt > 0.6 && r1 < Math.min(1, 0.14 * k * k)) {
        pushTree(out, T_ID.Palm, px, py, pz, r2, r3, yaw, level, k, 0.14 * k * k, 0.2);
      }
      return;
    }

    let cover = climateCover(T, M);
    const open = clearing(sd, dx, dy, dz);
    cover *= 1 - open;
    cover *= 1 - 0.7 * smooth(0.3, 0.8, scree);
    let oasis = false;
    if (bank) {
      // the greenest strip in any climate: gallery forest even in dry lands
      cover = Math.max(cover, 0.78 * smooth(-12, -4, T));
      oasis = desert > 0.5 || M < 0.25;
    }
    let id = -1;
    if (oasis && tropic) id = r2 < 0.75 ? T_ID.Palm : T_ID.Acacia;
    else id = chooseTree(T, M, ground, bank, tropic, r2);
    let p = id >= 0 ? cover * (0.42 + 0.33 * Math.min(1, TYPES[id].sp.density * 1.6)) : 0;
    if (id === T_ID.Baobab) p *= 0.5;
    if (id >= 0 && (k === 1 ? r1 < p : r1 < Math.min(1, p * k * k))) {
      const exp = p * k * k;                                         // trees this one stands for
      const cr = pushTree(out, id, px, py, pz, r3, rnd(h, 7), yaw, level, k, exp, cover);
      if (crowns) crowns.push(px, py, pz, cr);
      return;
    }
    // a gap in a closed forest (a fallen giant): light reaches the ground and
    // pioneer shrubs and waiting saplings race up into a thicket
    const cc = climateCover(T, M);
    const gap = cc > 0.55 && !bank ? smooth(0.18, 0.4, open) * (1 - smooth(0.7, 0.9, open)) : 0;
    if (gap > 0 && r3 < Math.min(1, 0.7 * gap * k * k)) {
      const sap = r2 < 0.5 ? chooseTree(T, M, ground, false, tropic, rnd(h, 10)) : -1;
      const cr = sap >= 0
        ? pushTree(out, sap, px, py, pz, rnd(h, 8), rnd(h, 9), yaw, level, k, 0.7 * gap * k * k, 0.1, 0.12 + 0.22 * rnd(h, 11))
        : pushTree(out, tropic ? T_ID['Tree fern'] : T_ID.Shrub, px, py, pz, rnd(h, 8), rnd(h, 9), yaw, level, k, 0.7 * gap * k * k, 0.1);
      if (crowns) crowns.push(px, py, pz, cr);
      return;
    }
    // under a closed canopy: young trees waiting in the shade for a gap
    if (k === 1 && cc > 0.55 && !bank && rnd(h, 12) < 0.06 * smooth(0.45, 0.8, cover)) {
      const sap = chooseTree(T, M, ground, false, tropic, rnd(h, 10));
      if (sap >= 0) {
        const cr = pushTree(out, sap, px, py, pz, rnd(h, 8), rnd(h, 9), yaw, level, k, 1, 0.9, 0.05 + 0.1 * rnd(h, 11));
        if (crowns) crowns.push(px, py, pz, cr);
        return;
      }
    }
    // no tree: maybe a shrub (forest edges, dry scrub) or dwarf shrubs near the tree line
    let sid = -1, sp = 0;
    if (T < -3 && T > -22) { sid = T_ID['Dwarf willow']; sp = 0.5 * smooth(0.15, 0.4, M); }
    else if (desert > 0.5) { sid = r2 < 0.55 ? T_ID.Cactus : r2 < 0.8 ? T_ID.Shrub : T_ID.Juniper; sp = 0.12 * smooth(0.04, 0.2, M) + 0.03; }
    else if (T > -8) {
      sid = M < 0.42 && T > 0 && r2 < 0.3 ? T_ID.Juniper : T_ID.Shrub;
      const edge = open * (1 - open) * 4;                             // edges of clearings
      sp = 0.1 + 0.3 * edge * smooth(0.15, 0.5, M) + 0.25 * (1 - cover) * smooth(0.15, 0.4, M) * smooth(0.5, 0.95, 1 - cover);
    }
    if (sid >= 0 && r3 < (k === 1 ? sp : Math.min(1, sp * k * k))) {
      const cr = pushTree(out, sid, px, py, pz, rnd(h, 8), rnd(h, 9), yaw, level, k, sp * k * k, cover);
      if (crowns) crowns.push(px, py, pz, cr);
    }
  });

  // ---- small plants, in the finest chunks only
  if (level === 0) smallPlants(shape, sd, m, ox, oy, oz, size, out, crowns);

  return out.n ? out.a.slice(0, out.n) : null;
}

// One tree or shrub. In coarse chunks it stands for `exp` trees: its crown
// is widened to cover their share of ground. crowd: the share of ground under
// crowns around it (0..1). Crowded trees race upward for light: taller,
// narrower, slimmer, with their lower branches shed; a tree alone in the open
// stays shorter and spreads wide. Over-crowded stands end up a little stunted
// (they also compete for water and soil).
// young: size of a sapling (1 = grown). Returns the crown's radius (m).
function pushTree(out, id, px, py, pz, rA, rB, yaw, level, k, exp, crowd, young = 1) {
  const t = TYPES[id];
  const c = smooth(0.12, 0.62, crowd);
  const form = 1 - 2 * c;                                      // -1 forest .. +1 open
  let sh = young * (0.72 + 0.4 * rA) * (0.9 + 0.22 * c - 0.08 * smooth(0.9, 1, crowd));   // grown size
  let sw = sh * (0.9 + 0.2 * rB) * (1.22 - 0.42 * c);
  if (k > 1 && exp > 1) {
    const crown = t.H * BLOCK * 0.6;                           // rough crown width (m)
    const cap = (k * G0 * 1.05) / Math.max(crown, 0.5);
    sw *= Math.min(Math.sqrt(exp), 2, Math.max(1, cap));
  }
  const col = tint(t.leaf, 0.8 + 0.35 * rB);
  out.push(id, px, py, pz, sw, sh, yaw, col, t.H > 2 ? form : 0);
  return t.H * BLOCK * sw * (t.blob === 'bush' ? 0.45 : 0.2);
}

// Grass tufts, ferns, flowers, reeds and cattails at the water's edge,
// water lilies on still water, seagrass on shallow sea floors.
function smallPlants(shape, sd, m, ox, oy, oz, size, out, crowns) {
  // is a spot under a tree's crown (in its shade)?
  const shaded = (px, py, pz) => {
    for (let c = 0; c < crowns.length; c += 4) {
      const dx = px - crowns[c], dy = py - crowns[c + 1], dz = pz - crowns[c + 2], r = crowns[c + 3];
      if (dx * dx + dy * dy + dz * dz < r * r) return true;
    }
    return false;
  };
  // the ground and water levels on a coarse grid over the chunk (about every 4 m)
  const GN = 11, span = size + 8, step = span / (GN - 1);
  const Hg = new Float64Array(GN * GN), Wg = new Float64Array(GN * GN);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const u = -span / 2 + i * step, v = -span / 2 + j * step;
    const x = m.ux * m.cl + u * m.t1x + v * m.t2x, y = m.uy * m.cl + u * m.t1y + v * m.t2y, z = m.uz * m.cl + u * m.t1z + v * m.t2z;
    const l = Math.hypot(x, y, z);
    shape.heightWater(x / l, y / l, z / l, 2, HW);
    Hg[i + GN * j] = HW[0]; Wg[i + GN * j] = HW[1];
  }
  const wetAt = (i, j) => i >= 0 && j >= 0 && i < GN && j < GN && Hg[i + GN * j] < Wg[i + GN * j] - 0.05;
  const g = m.g;
  let lakeCache = null;

  forCells(ox, oy, oz, size, NS, 1, sd.hash ^ 0x5bd1e995, (h, dx, dy, dz) => {
    if (!castDown(m, dx, dy, dz)) return;
    const px = HIT[0], py = HIT[1], pz = HIT[2];
    if (px < 0 || py < 0 || pz < 0 || px >= size || py >= size || pz >= size) return;
    // the water here, from the grid
    const u = m.cl * (dx * m.t1x + dy * m.t1y + dz * m.t1z), v = m.cl * (dx * m.t2x + dy * m.t2y + dz * m.t2z);
    const fu = clamp((u + span / 2) / step, 0, GN - 1.001), fv = clamp((v + span / 2) / step, 0, GN - 1.001);
    const i = fu | 0, j = fv | 0, tu = fu - i, tv = fv - j, q = i + GN * j;
    const lerp = (A) => (A[q] * (1 - tu) + A[q + 1] * tu) * (1 - tv) + (A[q + GN] * (1 - tu) + A[q + GN + 1] * tu) * tv;
    const H = lerp(Hg), WL = lerp(Wg);
    const r1 = rnd(h, 3), r2 = rnd(h, 4), r3 = rnd(h, 5), yaw = rnd(h, 6) * 6.2832;
    const T = shape.temperature(dy, H), M = shape.moisture(dx, dy, dz);
    const sea = Wg[q] === 0 && H < 0;

    if (H < WL - 0.05) {
      const depth = WL - H;
      if (sea) {
        // seagrass meadows: shallow, sandy, not frozen
        const Ts = shape.temperature(dy, 0);
        const p = 0.6 * smooth(0.4, 1.5, depth) * (1 - smooth(10, 16, depth)) * smooth(4, 10, Ts);
        if (r1 < p) out.push(T_ID.Seagrass, px, py, pz, 0.8 + r2 * 0.6, 0.6 + r3 * 0.8, yaw, tint(0x4e7a32, 0.8 + 0.35 * r2));
        return;
      }
      if (T < -2) return;
      if (depth < 1.0) {
        // emergent plants: reeds, cattails in warmer still water
        if (r1 < 0.65 * (1 - smooth(0.7, 1.0, depth))) {
          const cat = T > 6 && r2 < 0.35, sh = (0.8 + 0.5 * r2) + depth / 1.8;
          out.push(cat ? T_ID.Cattails : T_ID.Reeds, px, py, pz, 0.8 + 0.5 * r3, sh, yaw, tint(cat ? 0x5a7a30 : 0x7a8a44, 0.85 + 0.3 * r3));
          if (cat) out.push(T_ID['Cattail heads'], px, py, pz, 0.8 + 0.5 * r3, sh, yaw, tint(0x5a3a22, 0.85 + 0.3 * r3));
        }
        return;
      }
      if (depth < 2.8 && T > 4) {
        if (lakeCache === null) lakeCache = isLake(shape.map, dx, dy, dz);
        if (lakeCache && r1 < 0.4) {
          // floating on the surface
          const lift = WL - H;
          const l = Math.hypot(px + ox, py + oy, pz + oz);
          const qx = px + (px + ox) / l * lift, qy = py + (py + oy) / l * lift, qz = pz + (pz + oz) / l * lift;
          out.push(T_ID['Water lily'], qx, qy, qz, 0.7 + 0.6 * r2, 1, yaw, tint(0x3f6a2a, 0.85 + 0.3 * r2));
          if (r3 < 0.3) out.push(T_ID['Lily flower'], qx, qy, qz, 0.7 + 0.6 * r2, 1, yaw, r3 < 0.12 ? 0xf0b8d0 : 0xf4f2ea);
        }
      }
      return;
    }
    if (sea) return;
    const up = atHit(m, g.nrm, 3, 0) * (px + ox) + atHit(m, g.nrm, 3, 1) * (py + oy) + atHit(m, g.nrm, 3, 2) * (pz + oz);
    const upc = up / Math.hypot(px + ox, py + oy, pz + oz);
    if (upc < 0.72) return;
    const snow = g.bio ? atHit(m, g.bio, 4, 1) : 0;
    if (snow > 0.45) return;

    // at the water's edge: reeds
    const fresh = WL > 0 && H - WL < 1.2;
    if (fresh && T > -2) {
      let near = false;
      for (let b = -1; b <= 2 && !near; b++) for (let a = -1; a <= 2; a++) if (wetAt(i + a, j + b)) { near = true; break; }
      if (near) {
        if (r1 < 0.5) { out.push(T_ID.Reeds, px, py, pz, 0.8 + 0.5 * r3, 0.8 + 0.5 * r2, yaw, tint(0x7a8a44, 0.85 + 0.3 * r3)); return; }
      }
    }
    const grass = g.bio ? atHit(m, g.bio, 4, 0) : 0;
    const sand = g.mat ? atHit(m, g.mat, 4, 1) : 0;
    // Light: the canopy is a filter. Closed canopy (70-100% cover) shades out
    // grass, leaving the floor to shade-lovers; an open one lets grass and
    // flowers fill the sunny gaps. The tree crowns right here add their shade.
    const cover = climateCover(T, M) * (1 - clearing(sd, dx, dy, dz));
    const under = shaded(px, py, pz);
    const shade = Math.max(smooth(0.3, 0.85, cover), under ? 0.8 : 0);
    const desert = (1 - smooth(0.18, 0.32, M)) * smooth(12, 20, T);
    const tropicWet = T > 20 && M > 0.65, boreal = T < 4, dryland = M < 0.42 && T > 8 && desert < 0.5;
    // dry to lush, and pale in the cold
    const lush = smooth(0.15, 0.65, M) * smooth(-4, 8, T), cold = 1 - smooth(-6, 4, T);
    let cr = 0.62 - 0.36 * lush, cg = 0.56 - 0.08 * lush, cb = 0.28 - 0.14 * lush;
    cr = cr * (1 - cold) + 0.5 * cold; cg = cg * (1 - cold) + 0.48 * cold; cb = cb * (1 - cold) + 0.34 * cold;
    const tone = 0.85 + 0.3 * r3;
    const tuft = (hMul) => out.push(T_ID.Grass, px, py, pz, 0.8 + 0.5 * r2, (0.6 + 0.7 * r3) * (0.6 + 0.6 * lush) * hMul, yaw, rgb(cr * tone, cg * tone, cb * tone));

    // deserts: the tree is a nurse plant; its shade cools the soil and keeps
    // water in, so small shrubs, young cacti and grass live only under it
    if (desert > 0.5) {
      if (under ? r1 < 0.45 : r1 < 0.015 + 0.08 * smooth(0.06, 0.2, M) * (sand > 0.5 ? 0.3 : 1)) {
        if (r2 < 0.3) out.push(T_ID.Cactus, px, py, pz, 0.8 + 0.4 * r3, 0.12 + 0.2 * r3, yaw, tint(TYPES[T_ID.Cactus].leaf, tone));
        else if (r2 < 0.6) out.push(T_ID.Bilberry, px, py, pz, 1 + 0.6 * r3, 1 + 0.5 * r3, yaw, tint(0x7a7a48, tone));
        else tuft(0.9);
      }
      return;
    }
    if (shade > 0.65) {
      // closed canopy; now and then a fallen trunk, grey with moss
      if (rnd(h, 7) < 0.01) { out.push(T_ID.Log, px, py, pz, 0.7 + 0.6 * r2, 0.8 + 0.5 * r3, yaw, tint(r3 < 0.5 ? 0x6a5e4a : 0x5a6440, tone)); return; }
      if (tropicWet) {
        // a dark floor of rotting leaf litter: life has moved up into the trees
        if (r1 < 0.05) out.push(T_ID.Fern, px, py, pz, 0.8 + 0.6 * r2, 0.8 + 0.6 * r2, yaw, tint(0x3f7a30, tone));
        else if (r1 < 0.08) out.push(T_ID.Bilberry, px, py, pz, 1.2 + 0.6 * r2, 1.3 + 0.8 * r3, yaw, tint(0x2f6a2a, tone));
        return;
      }
      if (boreal) {
        // taiga: feather mosses and lichens, low acid-loving shrubs (bilberry, heather)
        if (r1 < 0.3) out.push(T_ID.Moss, px, py, pz, 1.1 + 0.9 * r2, 0.7 + 0.6 * r3, yaw, r3 < 0.15 ? tint(0xb8b890, tone) : tint(0x5a7a2a, tone));
        else if (r1 < 0.45) out.push(T_ID.Bilberry, px, py, pz, 0.8 + 0.5 * r2, 0.8 + 0.5 * r3, yaw, r2 < 0.3 ? tint(0x6a4a5a, tone) : tint(0x3e6a2e, tone));
        else if (r1 < 0.49 && M > 0.5) out.push(T_ID.Fern, px, py, pz, 0.6 + 0.4 * r2, 0.6 + 0.4 * r2, yaw, tint(0x4f8a34, tone));
        return;
      }
      // temperate woods: ferns and shrubs in the shade, a carpet of woodland
      // flowers (the spring ones, out before the leaves close the roof), moss
      if (M > 0.4 && r1 < 0.24) { out.push(T_ID.Fern, px, py, pz, 0.7 + 0.6 * r2, 0.7 + 0.6 * r2, yaw, tint(0x4f8a34, tone)); return; }
      if (r1 > 0.93) { const pal = [0xf4f4ee, 0xf4f4ee, 0x8a9ae8, 0xe8d23a]; out.push(T_ID.Flowers, px, py, pz, 0.8 + 0.4 * r2, 0.6 + 0.3 * r3, yaw, pal[Math.floor(r2 * pal.length) % pal.length]); return; }
      if (r1 > 0.83) { out.push(T_ID.Moss, px, py, pz, 0.7 + 0.6 * r2, 0.6 + 0.5 * r3, yaw, tint(0x4e7a2a, tone)); return; }
      if (r1 > 0.78) { out.push(T_ID.Bilberry, px, py, pz, 0.9 + 0.5 * r2, 0.9 + 0.6 * r3, yaw, tint(0x3e6a2e, tone)); return; }
      if (r1 < 0.24 + 0.08 * (1 - shade) * 3) tuft(0.8);
      return;
    }
    // open canopy and meadows: grass, sedges and wildflowers fill the sun
    if (grass > 0.4 && T > 3 && M > 0.28 && r1 > 0.93 - 0.04 * (1 - shade) + (dryland ? 0.05 : 0)) {
      const pal = [0xe8d23a, 0xf4f4ee, 0xb04ac8, 0xd8402e, 0x5a6ae0];
      out.push(T_ID.Flowers, px, py, pz, 0.8 + 0.4 * r2, 0.8 + 0.4 * r3, yaw, pal[Math.floor(r2 * pal.length) % pal.length]); return;
    }
    if (boreal && T < 0 && r1 > 0.82) { out.push(T_ID.Bilberry, px, py, pz, 0.7 + 0.4 * r2, 0.6 + 0.4 * r3, yaw, r2 < 0.4 ? tint(0x7a5a6a, tone) : tint(0x5a6a38, tone)); return; }
    // grass tufts; tall drought grasses in savanna and dry woodland; sparse tufts on sand
    const pg = sand > 0.5 ? 0.12 * smooth(0.1, 0.3, M) : 0.95 * smooth(0.1, 0.45, grass) + 0.3 * smooth(0.08, 0.25, M) * (1 - smooth(0.1, 0.45, grass));
    if (r1 < pg * (1 - 0.6 * shade)) tuft(dryland ? 1.9 : 1);
  });
}
