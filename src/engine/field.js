// VOXEL (voxel specialist): the ground's height and water level, read from a
// lattice fixed to the planet (VOXEL.md section 2). Every chunk that asks for
// the same point at the same detail gets the same number, which is what makes
// the seams between chunks exact.
//
// The lattice: on each cube face (cubesphere.js numbering) the gnomonic
// coordinates (s, t) are cut into steps of D = 2^-k, with
// k = floor(log2(R / d)) + 1 for detail d (metres): about d/2 to d on the ground.
// Each node holds PlanetShape.heightWater(node direction, minWave = 2d).
// A point is read from the face that holds it, bilinear between 4 nodes.
//
// Nodes are kept in tiles of 32 x 32 nodes that outlive the chunk that asked
// for them (STREAM: fast flight, VOXEL.md "Fast flight"): the chunks stacked
// over one patch of steep ground, a chunk's neighbours and its finer
// neighbours' transition faces all read many of the same nodes, and a worker
// computes each node once while it stays in the cache (TILE_MAX tiles, oldest
// dropped first). A node's value depends on nothing but the node, so a cached
// value is exactly what a fresh call would give and the seams stay exact.
// Lattice.begin(box) only marks the start of a chunk (it resets `calls`).

import { R } from './planet.js';

const AX = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
const HW = [0, 0];
const TB = 5, TS = 1 << TB, TM = TS - 1;  // tile: 32 x 32 nodes
export const TILE_MAX = 640;              // tiles kept per lattice: 640 x 16 KB = 10 MB

// The lattice step exponent for a detail of d metres.
export const latticeK = (d) => Math.max(1, Math.floor(Math.log2(R / d)) + 1);

export class Lattice {
  constructor(shape) {
    this.shape = shape;
    this.map = shape.map;   // the world map the cached nodes were computed with
    this.tiles = new Map(); // tile key -> { d, v: Float64Array(TS * TS * 2) }, NaN = not yet computed
    this.lastKey = -1; this.lastTile = null;
    this.lastD = NaN; this.lastK = 0;  // latticeK(lastD)
    this.box = null;
    this.calls = 0;          // heightWater calls since begin()
  }

  // The region the next queries will fall in (metres from the planet's centre).
  // Kept for the callers; the cache does not depend on it.
  begin(x0, y0, z0, x1, y1, z1) {
    this.box = [x0, y0, z0, x1, y1, z1];
    if (this.map !== this.shape.map) this.clear(); // a new world map: every node changes
    this.calls = 0;
  }

  clear() { this.tiles.clear(); this.lastKey = -1; this.lastTile = null; this.map = this.shape.map; }

  // The node (face f, step exponent k, indices i, j): height into out[0], water level into out[1].
  node(f, k, i, j, d, out) {
    const ti = i >> TB, tj = j >> TB;  // (i, j fit in 32 bits: |i| <= 2^k + 1, k <= 30)
    const key = ((f * 64 + k) * 2097152 + (ti + 1048576)) * 2097152 + (tj + 1048576);
    let t = this.lastTile;
    if (key !== this.lastKey) {
      t = this.tiles.get(key);
      if (t === undefined) {
        if (this.tiles.size >= TILE_MAX) this.tiles.delete(this.tiles.keys().next().value); // the oldest
        t = { d, v: new Float64Array(TS * TS * 2).fill(NaN) };
        this.tiles.set(key, t);
      }
      this.lastKey = key; this.lastTile = t;
    }
    const o = ((i & TM) + TS * (j & TM)) * 2, v = t.d === d ? t.v : null; // (another d with the same k: not cached)
    if (v !== null) { const h = v[o]; if (h === h) { out[0] = h; out[1] = v[o + 1]; return; } }
    const a = f >> 1, sg = f & 1 ? -1 : 1, D = 2 ** -k;
    const x = XN;
    x[a] = sg; x[(a + 1) % 3] = i * D; x[(a + 2) % 3] = j * D;
    const l = Math.hypot(x[0], x[1], x[2]);
    this.shape.heightWater(x[0] / l, x[1] / l, x[2] / l, 2 * d, HW);
    this.calls++;
    out[0] = HW[0]; out[1] = HW[1];
    if (v !== null) { v[o] = HW[0]; v[o + 1] = HW[1]; }
  }

  // Ground height and water level (m above sea level) at the point (px, py, pz)
  // (any distance from the centre), at detail d metres: out[0], out[1].
  heightWater(px, py, pz, d, out) {
    const ax = Math.abs(px), ay = Math.abs(py), az = Math.abs(pz);
    let a, pa;
    if (ax >= ay && ax >= az) { a = 0; pa = px; } else if (ay >= az) { a = 1; pa = py; } else { a = 2; pa = pz; }
    if (pa === 0) { out[0] = 0; out[1] = 0; return out; }
    const f = a * 2 + (pa < 0 ? 1 : 0), apa = Math.abs(pa);
    if (d !== this.lastD) { this.lastD = d; this.lastK = latticeK(d); }
    const k = this.lastK, n = 2 ** k;
    const u = (a === 0 ? py : a === 1 ? pz : px) / apa, v = (a === 0 ? pz : a === 1 ? px : py) / apa;
    const fu = u * n, fv = v * n, i = Math.floor(fu), j = Math.floor(fv), tu = fu - i, tv = fv - j;
    this.node(f, k, i, j, d, Q0); this.node(f, k, i + 1, j, d, Q1);
    this.node(f, k, i, j + 1, d, Q2); this.node(f, k, i + 1, j + 1, d, Q3);
    out[0] = (Q0[0] * (1 - tu) + Q1[0] * tu) * (1 - tv) + (Q2[0] * (1 - tu) + Q3[0] * tu) * tv;
    out[1] = (Q0[1] * (1 - tu) + Q1[1] * tu) * (1 - tv) + (Q2[1] * (1 - tu) + Q3[1] * tu) * tv;
    return out;
  }
}
const Q0 = [0, 0], Q1 = [0, 0], Q2 = [0, 0], Q3 = [0, 0], XN = [0, 0, 0];
export { AX };
