// Caves, arches and overhangs: the places where the ground is not a simple
// height field. Called by chunkgen.js for every voxel of a chunk that may hold
// one of them (decided once per chunk, cheaply, from the map); everywhere else
// the ground stays a pure height field.
//
// The result is a "fullness" (metres inside the rock, negative in the air),
// the same as the height field's, but never more than it: these features only
// take rock away, so they stay diggable voxels like the rest of the ground.
//
//   - Overhangs: in layered rock the soft bed right under a hard one wears back
//     a few metres, so the hard bed juts out as a ledge. Here and there it
//     wears far back: through a thin fin of rock that makes an arch.
//   - Notches: where a steep bank or cliff meets water (sea, lake or river),
//     the water undercuts it just above its level; on sea cliffs some notches
//     go on as sea caves, and through a thin headland they become sea arches.
//   - Karst caves: in limestone country (map.karst: bedded rock and enough
//     rain) tunnels run nearly level along the beds, a few metres wide, with
//     chambers; they open at the surface where they meet a hillside.
//   - Lava tubes: under the flanks of volcanoes, running down from near the
//     summit, a few metres under the surface, with skylights where the roof
//     fell in and a mouth near their lower end.
//
// Everything comes from the seed and the position, so it is the same each time.

import { R, LAYER, hardBed } from './planet.js';
import { sampleMap, sampleMapCubic, LAST, VS } from './tectonics.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const hash1 = (k) => frac(Math.sin(k * 12.9898 + 78.233) * 43758.5453);

export const CAVE_DEPTH = 160; // caves reach this far below the surface (m)

let NZ = null, NZseed = null;
function noises(seed) {
  if (NZseed !== seed) {
    const r = mulberry32(hashString(String(seed) + '/caves'));
    NZ = { t1: makeNoise3(r), t2: makeNoise3(r), ch: makeNoise3(r), en: makeNoise3(r), ms: makeNoise3(r), fc: makeNoise3(r), lv: makeNoise3(r) };
    NZseed = seed;
  }
  return NZ;
}

// How much the rock is cave-forming limestone (0..1) at a direction and height:
// bedded rock, enough rain, not frozen, and only in patches (not all bedded
// rock is limestone).
export function karstAt(shape, ux, uy, uz, alt, layer) {
  const map = shape.map;
  if (layer === undefined) layer = map && map.layer ? sampleMap(map, map.layer, ux, uy, uz) : 0;
  if (layer <= 0.1) return 0;
  const patch = noises(shape.seed).ms(ux * 9 + 3.3, uy * 9, uz * 9 - 1.7);
  return smooth(0.1, 0.35, layer) * smooth(0.3, 0.55, shape.moisture(ux, uy, uz)) * smooth(-2, 6, shape.temperature(uy, alt)) * smooth(0, 0.3, patch);
}

// Everything below is a pure function of position: neighbouring chunks (and
// chunks of the same voxel size anywhere) get the same answer at the same
// point, so their meshes meet without seams. To keep it cheap, values are taken
// on lattices fixed to the planet and blended between their points:
//   - a 3D lattice, 32 m apart, for values that change slowly (bedded rock, the
//     beds' shift, limestone, the karst's big noises);
//   - a lattice on the ground, 8 m apart (cached, shared by all chunks), that
//     says where there are steep faces and water at all;
//   - a fine lattice on the ground (2 voxels apart), built only for chunks
//     near steep faces, on which the distance to a face or to water is measured.
// The ground lattices are even in the coordinates of a face of the cube, so
// a lattice point's spacing in metres depends on where it is; that is measured
// point by point. (Chunks that straddle an edge of the cube use the face of
// their centre, so a small mismatch can remain along those 12 lines.)

const LS = 32; // the slow 3D lattice's spacing (m)

// the slow values at a 3D lattice point: [bedded rock, bed shift, karst, shaft noise, entrance noise]
function slowNode(shape, map, ix, iy, iz, karst, out, o) {
  const px = ix * LS, py = iy * LS, pz = iz * LS, r = Math.hypot(px, py, pz);
  const x = px / r, y = py / r, z = pz / r, N = noises(shape.seed);
  const lay = map.layer ? sampleMap(map, map.layer, x, y, z) : 0;
  out[o] = lay;
  out[o + 1] = map.shift ? sampleMap(map, map.shift, x, y, z) : 0;
  let kw = 0, kh = 0, ke = 0;
  if (karst) {
    const kk = karstAt(shape, x, y, z, r - R, lay);
    if (kk > 0.02) {
      // whole areas without caves, where this noise is low
      kw = kk * smooth(-0.15, 0.15, N.ms(x * R / 350, y * R / 350 + 11, z * R / 350));
      kh = N.en(x * R / 200 + 5, y * R / 200, z * R / 200 - 9);
      ke = N.en(x * R / 260, y * R / 260, z * R / 260 + 13);
    }
  }
  out[o + 2] = kw; out[o + 3] = kh; out[o + 4] = ke;
}

// the ground lattice's frame for a chunk: which cube face, and the point's
// face coordinates
function faceFrame(cx, cy, cz) {
  const ac = [Math.abs(cx), Math.abs(cy), Math.abs(cz)];
  const A = ac[0] >= ac[1] && ac[0] >= ac[2] ? 0 : ac[1] >= ac[2] ? 1 : 2;
  return { A, B: (A + 1) % 3, Cc: (A + 2) % 3, sa: [cx, cy, cz][A] >= 0 ? 1 : -1 };
}
// the size in metres of a lattice step of du (in face coordinates) at (u, v), along u and along v
const stepU = (u, v, du) => du * R * Math.sqrt(1 + v * v) / (1 + u * u + v * v);
const stepV = (u, v, du) => du * R * Math.sqrt(1 + u * u) / (1 + u * u + v * v);

// The 8 m ground lattice, cached across chunks: ground and water height per point.
const CG = 8, CACHE = new Map(), FINE = new Map();
function coarseNode(shape, Fr, i, j, out) {
  const key = ((Fr.A * 2 + (Fr.sa > 0 ? 1 : 0)) * 1048576 + (i + 524288)) * 1048576 + (j + 524288);
  let e = CACHE.get(key);
  if (!e) {
    if (CACHE.size > 300000) CACHE.clear();
    const du = CG / R, d = [0, 0, 0];
    d[Fr.A] = Fr.sa; d[Fr.B] = i * du; d[Fr.Cc] = j * du;
    const l = Math.hypot(d[0], d[1], d[2]), o = [0, 0];
    shape.heightWater(d[0] / l, d[1] / l, d[2] / l, 16, o);
    e = [o[0], o[1]];
    CACHE.set(key, e);
  }
  out[0] = e[0]; out[1] = e[1];
}

// The chunk's span in face coordinates, plus a margin of M metres.
function faceSpan(Fr, ox, oy, oz, size, du, M) {
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (let k = 0; k < 8; k++) {
    const p = [ox + ((k & 1) ? size : 0), oy + ((k & 2) ? size : 0), oz + ((k & 4) ? size : 0)];
    const u = p[Fr.B] / Math.abs(p[Fr.A]), v = p[Fr.Cc] / Math.abs(p[Fr.A]);
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
  }
  // metres to face units: never less than the smallest step anywhere near
  const sMin = Math.min(stepU(uMax, vMax, du), stepV(uMax, vMax, du), stepU(uMin, vMin, du), stepV(uMin, vMin, du),
    stepU(uMin, vMax, du), stepU(uMax, vMin, du), stepV(uMin, vMax, du), stepV(uMax, vMin, du));
  const m = Math.ceil(M / sMin) + 1;
  const i0 = Math.floor(uMin / du) - m, j0 = Math.floor(vMin / du) - m;
  return { i0, j0, W: Math.ceil(uMax / du) + m - i0 + 1, H: Math.ceil(vMax / du) + m - j0 + 1 };
}

// a bilinear sampler of grid GR (W x H, from lattice point (i0, j0), step du) at a point
function faceSampler(Fr, du, i0, j0, W, H, GR) {
  return (px, py, pz) => {
    const p = [px, py, pz], pa = Math.abs(p[Fr.A]);
    const fu = clamp(p[Fr.B] / pa / du - i0, 0, W - 1.0001), fv = clamp(p[Fr.Cc] / pa / du - j0, 0, H - 1.0001);
    const i = fu | 0, j = fv | 0, tu = fu - i, tv = fv - j, k = i + W * j;
    return (GR[k] * (1 - tu) + GR[k + 1] * tu) * (1 - tv) + (GR[k + W] * (1 - tu) + GR[k + W + 1] * tu) * tv;
  };
}

const MARGIN = 28;
const LEDGE_DEPTH = 60; // ledges are cut this far under the ground above them, at most (m) // how far (m) a face or water can reach into the rock: deeper than any carving

// Where there are steep faces at all, and water by steep banks: two gates
// (0..1) on the 8 m lattice. Each lattice point looks at its neighbours
// within 16 m (steep) and 32 m (water). Returns null if both are 0 everywhere
// near the chunk.
function gates(shape, Fr, ox, oy, oz, size) {
  const du = CG / R, sp = faceSpan(Fr, ox, oy, oz, size, du, MARGIN + 8);
  const ring = 4, i0 = sp.i0 - ring, j0 = sp.j0 - ring, W = sp.W + 2 * ring, H = sp.H + 2 * ring;
  const FH = new Float32Array(W * H), WT = new Uint8Array(W * H), o = [0, 0];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    coarseNode(shape, Fr, i0 + i, j0 + j, o);
    FH[i + W * j] = o[0]; WT[i + W * j] = o[1] > o[0] + 0.05 ? 1 : 0;
  }
  const SLP = new Float32Array(W * H);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const u = (i0 + i) * du, v = (j0 + j) * du, k = i + W * j;
    SLP[k] = Math.hypot((FH[k + 1] - FH[k - 1]) / stepU(u, v, du), (FH[k + W] - FH[k - W]) / stepV(u, v, du)) / 2;
  }
  const GS = new Float32Array(sp.W * sp.H), GW = new Float32Array(sp.W * sp.H);
  let any = false;
  for (let j = 0; j < sp.H; j++) for (let i = 0; i < sp.W; i++) {
    let st = 0, wt = 0;
    for (let b = -ring; b <= ring; b++) for (let a = -ring; a <= ring; a++) {
      const k = i + ring + a + W * (j + ring + b);
      if (Math.abs(a) <= 2 && Math.abs(b) <= 2) st = Math.max(st, SLP[k]);
      wt |= WT[k];
    }
    const g = smooth(0.3, 0.45, st);
    GS[i + sp.W * j] = g; GW[i + sp.W * j] = g * wt;
    if (g > 0) any = true;
  }
  if (!any) return null;
  let anyW = false;
  for (let k = 0; k < GW.length; k++) if (GW[k] > 0) { anyW = true; break; }
  return { steep: faceSampler(Fr, du, sp.i0, sp.j0, sp.W, sp.H, GS), wet: anyW ? faceSampler(Fr, du, sp.i0, sp.j0, sp.W, sp.H, GW) : null };
}

// Distances along the ground to the nearest "seed" cell of a grid (chamfer
// distance, in metres), carrying the seed's labels along. dist, l1, l2: the
// grid's arrays (seeds already set: dist 0 and their labels; others Infinity).
// CU, CV: each cell's size along the grid's two directions.
function chamfer(dist, l1, l2, W, H, CU, CV) {
  const step = (k, q, c) => { const d = dist[q] + c; if (d < dist[k]) { dist[k] = d; l1[k] = l1[q]; l2[k] = l2[q]; } };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = i + W * j, cu = CU[k], cv = CV[k], c2 = Math.hypot(cu, cv);
    if (i > 0) step(k, k - 1, cu);
    if (j > 0) { step(k, k - W, cv); if (i > 0) step(k, k - W - 1, c2); if (i < W - 1) step(k, k - W + 1, c2); }
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = i + W * j, cu = CU[k], cv = CV[k], c2 = Math.hypot(cu, cv);
    if (i < W - 1) step(k, k + 1, cu);
    if (j < H - 1) { step(k, k + W, cv); if (i < W - 1) step(k, k + W + 1, c2); if (i > 0) step(k, k + W - 1, c2); }
  }
}

// The fine ground lattice around a chunk (2 voxels apart, reaching MARGIN past
// it): ground and water heights, the beds' shift, the slope, and the steepest
// slope within about 4 m.
function faceGrid(shape, map, Fr, ox, oy, oz, size, s) {
  const cf = 2 * s, du = cf / R, sp = faceSpan(Fr, ox, oy, oz, size, du, MARGIN);
  const { i0, j0, W, H } = sp, n = W * H;
  const FH = new Float32Array(n), FW = new Float32Array(n), FSh = new Float32Array(n);
  const CU = new Float32Array(n), CV = new Float32Array(n), d = [0, 0, 0], o = [0, 0];
  const fk = (Fr.A * 2 + (Fr.sa > 0 ? 1 : 0)) * 8 + Math.round(Math.log2(s)) + 3;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (i0 + i) * du, v = (j0 + j) * du, k = i + W * j;
    // the lattice is fixed to the planet, so neighbouring chunks share points: keep them
    const key = (fk * 4194304 + (i0 + i + 2097152)) * 4194304 + (j0 + j + 2097152);
    let e = FINE.get(key);
    if (!e) {
      if (FINE.size > 400000) FINE.clear();
      d[Fr.A] = Fr.sa; d[Fr.B] = u; d[Fr.Cc] = v;
      const l = Math.hypot(d[0], d[1], d[2]), x = d[0] / l, y = d[1] / l, z = d[2] / l;
      shape.heightWater(x, y, z, 2 * cf, o);
      e = [o[0], o[1], map.shift ? sampleMap(map, map.shift, x, y, z) : 0];
      FINE.set(key, e);
    }
    FH[k] = e[0]; FW[k] = e[1]; FSh[k] = e[2];
    CU[k] = stepU(u, v, du); CV[k] = stepV(u, v, du);
  }
  const FS = new Float32Array(n);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const at = (ii, jj) => FH[clamp(ii, 0, W - 1) + W * clamp(jj, 0, H - 1)], k = i + W * j;
    FS[k] = Math.hypot((at(i + 1, j) - at(i - 1, j)) / CU[k], (at(i, j + 1) - at(i, j - 1)) / CV[k]) / 2;
  }
  const FSD = Float32Array.from(FS), T = new Float32Array(n);
  for (let p = Math.ceil(4 / cf); p > 0; p--) {
    T.set(FSD);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = i + W * j; let m = T[k];
      if (i > 0) m = Math.max(m, T[k - 1]); if (i < W - 1) m = Math.max(m, T[k + 1]);
      if (j > 0) m = Math.max(m, T[k - W]); if (j < H - 1) m = Math.max(m, T[k + W]);
      FSD[k] = m;
    }
  }
  return { W, H, n, CU, CV, FH, FW, FSh, FS, FSD, sampler: (GR) => faceSampler(Fr, du, i0, j0, W, H, GR) };
}

// Decide whether a chunk can hold any of these, and get ready for it. Returns
// null (the usual case) or a context for caveFull().
//   shape: the PlanetShape; (ox, oy, oz) the chunk's corner; s the voxel size;
//   size the chunk's size. (HG, WG, G, grid, hMin, hMax: the chunk's own
//   height grid, kept for the call's shape; only hMin and hMax are used.)
export function prepareCaves(shape, ox, oy, oz, s, size, HG, WG, G, grid, hMin, hMax) {
  const map = shape.map;
  if (!map || s > 4) return null; // big far chunks ignore them
  const cx = ox + size / 2, cy = oy + size / 2, cz = oz + size / 2, cl = Math.hypot(cx, cy, cz);
  // the chunk's lowest and highest altitudes
  const aLo = cl - size * 0.87 - R, aHi = cl + size * 0.87 - R;
  if (aLo > hMax + 2 * s + 2) return null; // all air

  // the slow 3D lattice over the chunk (and its edge voxels)
  const e = 2 * s;
  const ix0 = Math.floor((ox - e) / LS), iy0 = Math.floor((oy - e) / LS), iz0 = Math.floor((oz - e) / LS);
  const nx = Math.floor((ox + size + e) / LS) - ix0 + 2, ny = Math.floor((oy + size + e) / LS) - iy0 + 2, nz = Math.floor((oz + size + e) / LS) - iz0 + 2;
  const SN = new Float64Array(nx * ny * nz * 5);
  let lMax = 0, kMax = 0, shLo = Infinity, shHi = -Infinity;
  for (let c = 0, k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, c += 5) {
    slowNode(shape, map, ix0 + i, iy0 + j, iz0 + k, s <= 2, SN, c);
    lMax = Math.max(lMax, SN[c]); kMax = Math.max(kMax, SN[c + 2]);
    shLo = Math.min(shLo, SN[c + 1]); shHi = Math.max(shHi, SN[c + 1]);
  }

  // volcanoes whose flanks reach here (those listed at any corner's map point)
  const vols = [];
  if (map.vnear) for (let c = 0; c < 9; c++) {
    const px = c === 8 ? cx : ox + ((c & 1) ? size : 0), py = c === 8 ? cy : oy + ((c & 2) ? size : 0), pz = c === 8 ? cz : oz + ((c & 4) ? size : 0);
    const r = Math.hypot(px, py, pz), x = px / r, y = py / r, z = pz / r;
    sampleMapCubic(map, map.height, x, y, z);
    for (let q = 0; q < 3; q++) {
      const k = map.vnear[LAST.node * 3 + q];
      if (k < 0) break;
      const o = k * VS, V = map.vol;
      if (vols.includes(k)) continue;
      if (Math.hypot(x - V[o], y - V[o + 1], z - V[o + 2]) * R < V[o + 5] + size) vols.push(k);
    }
  }

  // steep faces and water: only near the surface
  let doLayer = false, doNotch = false, beds = [], notch = null, gate = null, Fr = null;
  const nearTop = aHi > hMin - LEDGE_DEPTH - 14;
  if (nearTop && (lMax > 0.05 || s <= 2)) {
    Fr = faceFrame(cx, cy, cz);
    gate = gates(shape, Fr, ox, oy, oz, size);
    if (gate) {
      doLayer = lMax > 0.05;
      doNotch = s <= 2 && !!gate.wet;
    }
  }
  if (doLayer || doNotch) {
    const F = faceGrid(shape, map, Fr, ox, oy, oz, size, s), n = F.n;
    if (doLayer) {
      // every hard bed with a soft one under it, at heights where it can carve
      // this chunk: signed distance from its face (+ under the hard bed, - out
      // in front) and how steep the face is
      const jLo = Math.floor((aLo - 0.5 + shLo) / LAYER) - 1, jHi = Math.ceil((aHi + 15 + shHi) / LAYER);
      for (let j = jLo; j <= jHi; j++) {
        if (hardBed(j + 1) || !hardBed(j + 2)) continue;
        const L = (j + 1) * LAYER; // the bed's top, before its shift
        const dIn = new Float32Array(n).fill(Infinity), dOut = new Float32Array(n).fill(Infinity);
        const sIn = new Float32Array(n), sOut = new Float32Array(n), z = new Float32Array(n);
        let ins = 0;
        for (let k = 0; k < n; k++) {
          if (F.FH[k] >= L - F.FSh[k]) { ins++; dIn[k] = 0; sIn[k] = F.FS[k]; } else { dOut[k] = 0; sOut[k] = F.FS[k]; }
        }
        if (!ins || ins === n) continue;
        chamfer(dOut, sOut, z, F.W, F.H, F.CU, F.CV); // under the bed: distance to the open air in front
        chamfer(dIn, sIn, z, F.W, F.H, F.CU, F.CV);   // in front: distance back to the face
        const SD = new Float32Array(n), SS = new Float32Array(n);
        for (let k = 0; k < n; k++) { if (F.FH[k] >= L - F.FSh[k]) { SD[k] = dOut[k]; SS[k] = sOut[k]; } else { SD[k] = -dIn[k]; SS[k] = F.FS[k]; } }
        beds.push({ L, sd: F.sampler(SD), face: F.sampler(SS) });
      }
      doLayer = beds.length > 0;
    }
    if (doNotch) {
      // distance from the water (sea, lake or river), and its level there
      const dist = new Float32Array(n).fill(Infinity), lev = new Float32Array(n), z = new Float32Array(n);
      let wetN = 0;
      for (let k = 0; k < n; k++) if (F.FW[k] > F.FH[k] + 0.05) { wetN++; dist[k] = 0; lev[k] = F.FW[k]; }
      if (wetN && wetN < n) { chamfer(dist, lev, z, F.W, F.H, F.CU, F.CV); notch = { sd: F.sampler(dist), lev: F.sampler(lev), bank: F.sampler(F.FSD) }; } else doNotch = false;
    }
  }
  const doKarst = kMax > 0.02;
  if (!doLayer && !doKarst && !doNotch && !vols.length) return null;
  return {
    s, map, nz: noises(shape.seed), vols, doLayer, doKarst, doNotch, beds, notch, gate,
    SN, ix0, iy0, iz0, lnx: nx, lny: ny, lnz: nz,
    // how deep under the ground any of them can reach here (each also keeps to its own depth)
    reach: Math.max(doKarst ? CAVE_DEPTH : 0, vols.length ? 40 : 0, doLayer ? LEDGE_DEPTH : 0, doNotch ? 60 : 0),
  };
}

// the slow lattice's value number f (0 bedded rock, 1 bed shift, 2 karst,
// 3 shaft noise, 4 entrance noise) at a point, blended between lattice points
function slow(C, f, px, py, pz) {
  let fx = px / LS - C.ix0, fy = py / LS - C.iy0, fz = pz / LS - C.iz0;
  const i = clamp(Math.floor(fx), 0, C.lnx - 2), j = clamp(Math.floor(fy), 0, C.lny - 2), k = clamp(Math.floor(fz), 0, C.lnz - 2);
  fx -= i; fy -= j; fz -= k;
  const S = C.SN, sx = 5, sy = 5 * C.lnx, sz = 5 * C.lnx * C.lny, b = (i + j * C.lnx + k * C.lnx * C.lny) * 5 + f;
  const a00 = S[b] + (S[b + sx] - S[b]) * fx, a10 = S[b + sy] + (S[b + sy + sx] - S[b + sy]) * fx;
  const a01 = S[b + sz] + (S[b + sz + sx] - S[b + sz]) * fx, a11 = S[b + sz + sy] + (S[b + sz + sy + sx] - S[b + sz + sy]) * fx;
  const a0 = a00 + (a10 - a00) * fy, a1 = a01 + (a11 - a01) * fy;
  return a0 + (a1 - a0) * fz;
}

// The fullness at (px, py, pz) (metres from the planet's centre), given the
// height field's own fullness v there (metres below the ground surface).
export function caveFull(C, px, py, pz, v) {
  if (v < -1.5 * C.s || v > C.reach) return v;
  const r = Math.hypot(px, py, pz), ux = px / r, uy = py / r, uz = pz / r, a = r - R;
  const N = C.nz;
  let f = v;

  // overhangs: a soft bed right under a hard one wears back under it, so the
  // hard bed juts out as a ledge; here and there it wears right back, and
  // through a thin fin of rock that makes an arch
  if (C.doLayer && v < LEDGE_DEPTH) {
    const lay = slow(C, 0, px, py, pz) * smooth(80, 400, a);
    if (lay > 0.05) {
      const shP = slow(C, 1, px, py, pz), gs = C.gate.steep(px, py, pz);
      for (let q = 0; q < C.beds.length; q++) {
        const bd = C.beds[q], Ab = bd.L - shP;
        if (a > Ab + 0.3 || a < Ab - 14) continue;
        const w = smooth(0.6, 1.1, bd.face(px, py, pz)) * Math.min(1, lay * 3) * gs;
        if (w <= 0) continue;
        const n = N.fc(ux * R / 40, uy * R / 40 + a / 60, uz * R / 40) * 0.5 + 0.5;
        let hR = 3 + 3 * n, D = 2 + 3 * n;
        const wn = N.fc(ux * R / 90 + 17, uy * R / 90, uz * R / 90 + 5);
        if (wn > 0.45) { const k = smooth(0.45, 0.6, wn); hR += 8 * k; D += 19 * k; } // a window: an arch through a fin
        const t = (Ab - a) / hR;
        if (t > 1) continue;
        const prof = Math.sqrt(Math.max(0, 1 - t * t)) * w;
        const sd = bd.sd(px, py, pz);
        f = Math.min(f, Math.max(sd - D * prof, -(sd + 6 * prof)));
      }
    }
  }

  // notches: where a steep bank or cliff meets water the water undercuts it
  // just above its level; on sea cliffs some go on as sea caves, and through
  // a thin headland they make a sea arch
  if (C.doNotch && v < 60) {
    const nt = C.notch, wb = smooth(0.8, 1.3, nt.bank(px, py, pz)) * C.gate.wet(px, py, pz);
    if (wb > 0) {
      const wl = nt.lev(px, py, pz), rel = a - wl;
      const n = N.fc(ux * R / 25 + 3, uy * R / 25, uz * R / 25 + 9) * 0.5 + 0.5;
      let H = 1.5 + 2 * n, D = 1 + 2.5 * n;
      if (wl < 1 && wl > -1) {
        const c = N.en(ux * R / 150 + 31, uy * R / 150, uz * R / 150);
        if (c > 0.35) { const k = smooth(0.35, 0.55, c); H += 7 * k; D += 22 * k; }
      }
      if (rel > -0.7 && rel < H) {
        const t = (rel + 0.7) / (H + 0.7);
        f = Math.min(f, nt.sd(px, py, pz) - D * wb * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)));
      }
    }
  }

  // karst: water dissolves the limestone along its bedding planes (nearly
  // level) where they cross the joints (upright cracks), so the passages run
  // level, a few metres high and wide; they widen into chambers, and upright
  // shafts join the levels to each other and to the surface
  if (C.doKarst && v > -1) {
    const kw = slow(C, 2, px, py, pz);
    if (kw > 0.02) {
      const sq = Math.sqrt(kw);
      // bedding planes about 35 m apart, gently warped; joints about 80 m apart
      const b = N.t1(ux * R / 400, uy * R / 400 + a / 35, uz * R / 400);
      const db = Math.abs(b) * 35 / 2.2; // metres off the bedding plane
      let tube = 1e9, j = 2;
      const sm = slow(C, 3, px, py, pz);
      if (db < 4.6 * sq + 2 || sm > 0.25) j = N.t2(ux * R / 80 + 7.7, uy * R / 80 + a / 500, uz * R / 80);
      if (db < 4.6 * sq + 2) {
        const dj = Math.abs(j) * 80 / 2.2;
        if (dj < 11.8 * sq + 2) {
          const ch = N.ch(ux * R / 120, uy * R / 120 + a / 50, uz * R / 120);
          const big = smooth(0.4, 0.75, ch);
          const hv = (2.1 + 2.5 * big) * sq, hh = (2.8 + 9 * big) * sq;
          tube = (Math.hypot(db / hv, dj / hh) - 1) * Math.min(hv, hh);
        }
      }
      // upright shafts where two joints cross
      if (sm > 0.25 && Math.abs(j) * 80 / 2.2 < 4.4) {
        const j2 = N.fc(ux * R / 90 - 3.3, uy * R / 90 + a / 600, uz * R / 90 + 2.2);
        tube = Math.min(tube, Math.hypot(Math.abs(j) * 80 / 2.2, Math.abs(j2) * 90 / 2.2) - 2.2 * smooth(0.25, 0.45, sm));
      }
      if (tube < 1e8) {
        // they stay under the surface, except where an entrance opens
        const e = slow(C, 4, px, py, pz);
        const top = e > 0.2 ? 5 - 10 * smooth(0.2, 0.4, e) : 5;
        f = Math.min(f, Math.max(tube, top - v, v - CAVE_DEPTH + 10));
      }
    }
  }

  // lava tubes
  for (let q = 0; q < C.vols.length; q++) {
    const kv = C.vols[q], V = C.map.vol, o = kv * VS;
    const type = V[o + 8], Rb = V[o + 5];
    const dx = ux - V[o], dy = uy - V[o + 1], dz = uz - V[o + 2];
    const d = Math.hypot(dx, dy, dz) * R;
    if (d < 0.12 * Rb || d > 0.9 * Rb) continue;
    // the volcano's own frame: e (sideways, stored), f2 = up x e
    const ex = V[o + 12], ey = V[o + 13], ez = V[o + 14];
    const fx = V[o + 1] * ez - V[o + 2] * ey, fy = V[o + 2] * ex - V[o] * ez, fz = V[o] * ey - V[o + 1] * ex;
    const phi = Math.atan2(dx * fx + dy * fy + dz * fz, dx * ex + dy * ey + dz * ez);
    const nt = type === 0 ? 1 + Math.floor(hash1(kv) * 2) : 3 + Math.floor(hash1(kv + 0.5) * 4);
    for (let j = 0; j < nt; j++) {
      const th = 2 * Math.PI * hash1(kv * 7.3 + j * 1.7) + 0.35 * C.nz.lv(d / 2500, j * 3.1, kv * 0.13);
      let dp = phi - th; dp -= 2 * Math.PI * Math.round(dp / (2 * Math.PI));
      const off = dp * d;
      if (Math.abs(off) > 25) continue;
      const rho = 3 + 2.5 * (C.nz.lv(d / 600, j + 0.5, kv * 0.07) * 0.5 + 0.5);
      const end = 0.85 * Rb * (0.75 + 0.25 * hash1(kv + j * 3.3));
      if (d > end) continue;
      // a few metres under the surface, rising to a mouth at the lower end
      let depth = (5 + 5 * hash1(kv * 3.1 + j)) * smooth(end, end - 400, d);
      const tube = Math.hypot(off, (v - depth) * 1.3) - rho;
      f = Math.min(f, tube);
      // skylights where the roof fell in
      const sk = C.nz.lv(d / 300 + 50, j * 2.3 + 7, kv * 0.3);
      if (sk > 0.55 && v < depth) f = Math.min(f, Math.abs(off) - rho * 0.8 * smooth(0.55, 0.7, sk));
    }
  }
  return f;
}
