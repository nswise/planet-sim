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
// Lattice.begin(box) sets the region a chunk will ask about: nodes inside it
// are kept in dense arrays, any others in a small map.

import { R } from './planet.js';

const AX = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
const HW = [0, 0];

// The lattice step exponent for a detail of d metres.
export const latticeK = (d) => Math.max(1, Math.floor(Math.log2(R / d)) + 1);

export class Lattice {
  constructor(shape) {
    this.shape = shape;
    this.win = new Map();   // (face, k) -> dense window
    this.misc = new Map();  // nodes outside every window
    this.box = null;
    this.calls = 0;          // heightWater calls since begin()
  }

  // The region the next queries will fall in (metres from the planet's centre).
  begin(x0, y0, z0, x1, y1, z1) {
    this.box = [x0, y0, z0, x1, y1, z1];
    this.win.clear();
    if (this.misc.size > 200000) this.misc.clear();
    this.calls = 0;
  }

  window(f, k) {
    const key = f * 64 + k;
    let w = this.win.get(key);
    if (w !== undefined) return w;
    w = null;
    const B = this.box;
    if (B) {
      const a = f >> 1, sg = f & 1 ? -1 : 1, b = (a + 1) % 3, c = (a + 2) % 3;
      const n = 2 ** k, D = 1 / n;
      let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity, full = false;
      const p = [0, 0, 0];
      for (let q = 0; q < 8; q++) {
        p[0] = q & 1 ? B[3] : B[0]; p[1] = q & 2 ? B[4] : B[1]; p[2] = q & 4 ? B[5] : B[2];
        const pa = p[a] * sg;
        if (pa <= 1) { full = true; break; }
        const u = p[b] / pa, v = p[c] / pa;
        if (u < uMin) uMin = u; if (u > uMax) uMax = u;
        if (v < vMin) vMin = v; if (v > vMax) vMax = v;
      }
      if (full) { uMin = vMin = -1; uMax = vMax = 1; }
      const i0 = Math.max(-n - 1, Math.floor(Math.max(-1.01, uMin) / D) - 2);
      const i1 = Math.min(n + 1, Math.ceil(Math.min(1.01, uMax) / D) + 2);
      const j0 = Math.max(-n - 1, Math.floor(Math.max(-1.01, vMin) / D) - 2);
      const j1 = Math.min(n + 1, Math.ceil(Math.min(1.01, vMax) / D) + 2);
      const W = i1 - i0 + 1, H = j1 - j0 + 1;
      if (W > 0 && H > 0 && W * H <= 1 << 21) {
        w = { i0, j0, W, H, v: new Float64Array(W * H * 2).fill(NaN) };
      }
    }
    this.win.set(key, w);
    return w;
  }

  // The node (face f, step exponent k, indices i, j): height into out[0], water level into out[1].
  node(f, k, i, j, d, out) {
    const w = this.window(f, k);
    let o = -1;
    if (w) {
      const ii = i - w.i0, jj = j - w.j0;
      if (ii >= 0 && jj >= 0 && ii < w.W && jj < w.H) {
        o = (ii + w.W * jj) * 2;
        const h = w.v[o];
        if (h === h) { out[0] = h; out[1] = w.v[o + 1]; return; }
      }
    }
    let mk = 0;
    if (o < 0) {
      mk = ((f * 64 + k) * 4194304 + (i + 2097152)) * 4194304 + (j + 2097152);
      const m = this.misc.get(mk);
      if (m) { out[0] = m[0]; out[1] = m[1]; return; }
    }
    const a = f >> 1, sg = f & 1 ? -1 : 1, D = 2 ** -k;
    const x = [0, 0, 0];
    x[a] = sg; x[(a + 1) % 3] = i * D; x[(a + 2) % 3] = j * D;
    const l = Math.hypot(x[0], x[1], x[2]);
    this.shape.heightWater(x[0] / l, x[1] / l, x[2] / l, 2 * d, HW);
    this.calls++;
    out[0] = HW[0]; out[1] = HW[1];
    if (o >= 0) { w.v[o] = HW[0]; w.v[o + 1] = HW[1]; } else this.misc.set(mk, [HW[0], HW[1]]);
  }

  // Ground height and water level (m above sea level) at the point (px, py, pz)
  // (any distance from the centre), at detail d metres: out[0], out[1].
  heightWater(px, py, pz, d, out) {
    const ax = Math.abs(px), ay = Math.abs(py), az = Math.abs(pz);
    let a, pa;
    if (ax >= ay && ax >= az) { a = 0; pa = px; } else if (ay >= az) { a = 1; pa = py; } else { a = 2; pa = pz; }
    if (pa === 0) { out[0] = 0; out[1] = 0; return out; }
    const f = a * 2 + (pa < 0 ? 1 : 0), apa = Math.abs(pa);
    const k = latticeK(d), n = 2 ** k;
    const u = (a === 0 ? py : a === 1 ? pz : px) / apa, v = (a === 0 ? pz : a === 1 ? px : py) / apa;
    const fu = u * n, fv = v * n, i = Math.floor(fu), j = Math.floor(fv), tu = fu - i, tv = fv - j;
    this.node(f, k, i, j, d, Q0); this.node(f, k, i + 1, j, d, Q1);
    this.node(f, k, i, j + 1, d, Q2); this.node(f, k, i + 1, j + 1, d, Q3);
    out[0] = (Q0[0] * (1 - tu) + Q1[0] * tu) * (1 - tv) + (Q2[0] * (1 - tu) + Q3[0] * tu) * tv;
    out[1] = (Q0[1] * (1 - tu) + Q1[1] * tu) * (1 - tv) + (Q2[1] * (1 - tu) + Q3[1] * tu) * tv;
    return out;
  }
}
const Q0 = [0, 0], Q1 = [0, 0], Q2 = [0, 0], Q3 = [0, 0];
export { AX };
