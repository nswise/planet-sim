// VOXEL (voxel specialist): the mesher. It turns a chunk's field (fullness:
// metres inside the ground, negative in the air) into triangles, with no cracks
// between chunks of different detail. VOXEL.md section 3 is the contract.
//
// Method: octree dual contouring with surface-nets vertices, on a restricted
// (2:1) octree. A chunk is 32 voxels across. Its dual cells are its voxels,
// except that a voxel whose closed box touches a finer chunk (by a face, an
// edge or a corner) is split into 8 half-voxels. A finer neighbour's cells
// are half-voxels too, so across a change of detail the cells on both sides
// of the boundary are the same size: the coarse side makes the transition, as
// in Transvoxel.
//
// Every minimal edge that crosses the surface gives one polygon joining the
// vertices of the leaf cells around it (a quad, or a triangle where one coarse
// cell fills two of the four places). Each edge is emitted by exactly one
// chunk: the one whose half-open box holds the edge's midpoint nudged by
// (+e, +e, +e). Every chunk works out the same cells, and the same field value
// for each lattice point (its "detail" is the size of the smallest cell it is a
// corner of), so the union of all chunks is one closed surface.
//
// Everything is counted in "fine units" of h = half a voxel, from the chunk's
// lowest corner: the chunk spans 0..64.

export const CH = 32;
const NF = 2 * CH;            // 64 fine units across
const PO = 2, PN = NF + 5;    // value lattice: fine points -2..66 (67 + 2 spare)
const CO = 2, CN = CH + 5;    // coarse cells -2..34
const FO = 2, FN = NF + 4;    // fine cubes -2..65

const val = new Float64Array(PN * PN * PN);
const stamp = new Int32Array(PN * PN * PN);
let gen = 0;
const split = new Uint8Array(CN * CN * CN);
const VC = new Int32Array(CN * CN * CN);
const VF = new Int32Array(FN * FN * FN);
const DC = new Int8Array(CN * CN * CN);   // dry cache: 0 unknown, 1 dry, 2 wet
const DF = new Int8Array(FN * FN * FN);

const pI = (x, y, z) => (x + PO) + PN * ((y + PO) + PN * (z + PO));
const cI = (x, y, z) => (x + CO) + CN * ((y + CO) + CN * (z + CO));
const fI = (x, y, z) => (x + FO) + FN * ((y + FO) + FN * (z + FO));
const fl2 = (x) => Math.floor(x / 2);

// The 26-character finer-neighbour mask (order dz, dy, dx from -1 to 1, centre
// skipped) as 27 flags indexed (dx+1) + 3(dy+1) + 9(dz+1).
export function parseMask(mask) {
  const f = new Uint8Array(27);
  if (!mask) return f;
  let c = 0;
  for (let k = 0; k < 27; k++) { if (k === 13) continue; f[k] = mask.charCodeAt(c++) === 49 ? 1 : 0; }
  return f;
}
export const NO_FINER = '0'.repeat(26);

// A growable vertex/index buffer. chan: { name: components } (positions and
// normals are always there as 'pos' and 'nrm').
export class MeshBuf {
  constructor(chan) {
    this.chan = Object.assign({ pos: 3, nrm: 3 }, chan);
    this.cap = 8192; this.icap = 8192 * 6; this.v = 0; this.i = 0;
    this.f = {};
    for (const k in this.chan) this.f[k] = new Float32Array(this.cap * this.chan[k]);
    this.idx = new Uint32Array(this.icap);
  }
  reset() { this.v = 0; this.i = 0; }
  vert() {
    if (this.v >= this.cap) {
      this.cap *= 2;
      for (const k in this.chan) { const a = new Float32Array(this.cap * this.chan[k]); a.set(this.f[k]); this.f[k] = a; }
    }
    return this.v++;
  }
  tri(a, b, c) {
    if (this.i + 3 > this.icap) { this.icap *= 2; const a2 = new Uint32Array(this.icap); a2.set(this.idx); this.idx = a2; }
    const I = this.idx; I[this.i++] = a; I[this.i++] = b; I[this.i++] = c;
  }
  result() {
    if (!this.i) return null;
    const out = { idx: this.idx.slice(0, this.i) };
    for (const k in this.chan) out[k] = this.f[k].slice(0, this.v * this.chan[k]);
    return out;
  }
}

const cv = new Float64Array(27);
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

// Mesh one field over one chunk.
//   o.ox, o.oy, o.oz: the chunk's lowest corner (m from the planet's centre)
//   o.s: voxel size (m); o.finer: parseMask() flags
//   o.value(px, py, pz, d): fullness at a point, at detail d (m)
//   o.buf: a MeshBuf; o.onVertex(buf, vi, wx, wy, wz, nx, ny, nz, d): fills the
//     other channels (it may also move buf.f.pos for vi)
//   o.dry(px, py, pz, d): optional; a polygon whose cells are all dry is dropped
// Returns buf.result() (or null when there are no triangles).
export function meshDual(o) {
  const { ox, oy, oz, s, finer, value, buf, onVertex, dry } = o;
  const h = s / 2;
  gen++;
  if (gen > 2e9) { gen = 1; stamp.fill(0); }
  buf.reset();
  VC.fill(-1);

  // 1. which cells are split
  const fdirs = [];
  for (let k = 0; k < 27; k++) if (finer[k]) fdirs.push([(k % 3) - 1, ((k / 3) | 0) % 3 - 1, ((k / 9) | 0) - 1]);
  const anySplit = fdirs.length > 0;
  if (anySplit) {
    split.fill(0); VF.fill(-1); DF.fill(0);
    const reg = (I) => (I < 0 ? -1 : I >= CH ? 1 : 0);
    for (let K = -2; K <= CH + 2; K++) for (let J = -2; J <= CH + 2; J++) for (let I = -2; I <= CH + 2; I++) {
      const dx = reg(I), dy = reg(J), dz = reg(K);
      let sp = finer[(dx + 1) + 3 * (dy + 1) + 9 * (dz + 1)];
      if (!sp && (I <= 0 || I >= CH - 1 || J <= 0 || J >= CH - 1 || K <= 0 || K >= CH - 1)) {
        for (const d of fdirs) {
          if (2 * I <= 64 * d[0] + 64 && 2 * I + 2 >= 64 * d[0] && 2 * J <= 64 * d[1] + 64 && 2 * J + 2 >= 64 * d[1] &&
              2 * K <= 64 * d[2] + 64 && 2 * K + 2 >= 64 * d[2]) { sp = 1; break; }
        }
      }
      split[cI(I, J, K)] = sp;
    }
  }
  DC.fill(0);
  const isSplit = (I, J, K) => anySplit && split[cI(I, J, K)] === 1;

  // 2. field values on the lattice, each at its own detail
  function V(x, y, z) {
    const k = pI(x, y, z);
    if (stamp[k] === gen) return val[k];
    let fine = false;
    if (anySplit) {
      const x0 = fl2(x - 1), x1 = fl2(x), y0 = fl2(y - 1), y1 = fl2(y), z0 = fl2(z - 1), z1 = fl2(z);
      for (let K = z0; K <= z1 && !fine; K++) for (let J = y0; J <= y1 && !fine; J++) for (let I = x0; I <= x1; I++) {
        if (split[cI(I, J, K)]) { fine = true; break; }
      }
    }
    const v = value(ox + x * h, oy + y * h, oz + z * h, fine ? h : s);
    val[k] = v; stamp[k] = gen;
    return v;
  }

  // 3. vertices
  function place(fx, fy, fz, n, gx, gy, gz, cell) {
    const lx = fx * h, ly = fy * h, lz = fz * h;
    const wx = ox + lx, wy = oy + ly, wz = oz + lz;
    let gl = Math.hypot(gx, gy, gz);
    if (gl < 1e-12) { const r = Math.hypot(wx, wy, wz) || 1; gx = -wx / r; gy = -wy / r; gz = -wz / r; gl = 1; }
    const vi = buf.vert(), P = buf.f.pos, N = buf.f.nrm;
    P[vi * 3] = lx; P[vi * 3 + 1] = ly; P[vi * 3 + 2] = lz;
    N[vi * 3] = -gx / gl; N[vi * 3 + 1] = -gy / gl; N[vi * 3 + 2] = -gz / gl;
    if (onVertex) onVertex(buf, vi, wx, wy, wz, -gx / gl, -gy / gl, -gz / gl, cell);
    return vi;
  }
  // surface-nets vertex of the cube with corner values cv[0..7] at spacing 1, origin (x, y, z) in units of `unit`
  function netsVertex(x, y, z, unit) {
    let fx = 0, fy = 0, fz = 0, n = 0;
    for (const [ea, eb] of EDGES) {
      const va = cv[ea], vb = cv[eb];
      if ((va > 0) === (vb > 0)) continue;
      const t = va / (va - vb);
      fx += (ea & 1) + ((eb & 1) - (ea & 1)) * t;
      fy += ((ea >> 1) & 1) + (((eb >> 1) & 1) - ((ea >> 1) & 1)) * t;
      fz += ((ea >> 2) & 1) + (((eb >> 2) & 1) - ((ea >> 2) & 1)) * t;
      n++;
    }
    if (!n) return null;
    return [x + (fx / n) * unit, y + (fy / n) * unit, z + (fz / n) * unit];
  }
  const grad = () => [
    cv[1] + cv[3] + cv[5] + cv[7] - cv[0] - cv[2] - cv[4] - cv[6],
    cv[2] + cv[3] + cv[6] + cv[7] - cv[0] - cv[1] - cv[4] - cv[5],
    cv[4] + cv[5] + cv[6] + cv[7] - cv[0] - cv[1] - cv[2] - cv[3],
  ];
  function coarseVertex(I, J, K) {
    const k = cI(I, J, K);
    if (VC[k] !== -1) return VC[k];
    const x = 2 * I, y = 2 * J, z = 2 * K;
    for (let c = 0; c < 8; c++) cv[c] = V(x + 2 * (c & 1), y + 2 * ((c >> 1) & 1), z + 2 * ((c >> 2) & 1));
    const g = grad();
    let p = netsVertex(x, y, z, 2);
    if (!p) {
      // no crossing on its own 12 edges: the surface only shows on its half-voxel
      // sub-edges (it borders split cells); average those crossings
      const F = new Float64Array(27);
      for (let c = 0; c < 27; c++) F[c] = V(x + (c % 3), y + (((c / 3) | 0) % 3), z + ((c / 9) | 0));
      let fx = 0, fy = 0, fz = 0, n = 0;
      for (let c = 0; c < 27; c++) {
        const i = c % 3, j = ((c / 3) | 0) % 3, kk = (c / 9) | 0;
        for (let a = 0; a < 3; a++) {
          const ni = i + (a === 0), nj = j + (a === 1), nk = kk + (a === 2);
          if (ni > 2 || nj > 2 || nk > 2) continue;
          const va = F[c], vb = F[ni + 3 * nj + 9 * nk];
          if ((va > 0) === (vb > 0)) continue;
          const t = va / (va - vb);
          fx += i + (a === 0) * t; fy += j + (a === 1) * t; fz += kk + (a === 2) * t; n++;
        }
      }
      p = n ? [x + fx / n, y + fy / n, z + fz / n] : [x + 1, y + 1, z + 1];
    }
    return (VC[k] = place(p[0], p[1], p[2], 0, g[0], g[1], g[2], s));
  }
  function fineVertex(x, y, z) {
    const k = fI(x, y, z);
    if (VF[k] !== -1) return VF[k];
    for (let c = 0; c < 8; c++) cv[c] = V(x + (c & 1), y + ((c >> 1) & 1), z + ((c >> 2) & 1));
    const g = grad();
    const p = netsVertex(x, y, z, 1) || [x + 0.5, y + 0.5, z + 0.5];
    return (VF[k] = place(p[0], p[1], p[2], 0, g[0], g[1], g[2], h));
  }

  // leaf cells: >= 0 a fine cube index, < 0 a coarse cell
  const leafOf = (x, y, z) => {
    const I = fl2(x), J = fl2(y), K = fl2(z);
    return isSplit(I, J, K) ? fI(x, y, z) : -1 - cI(I, J, K);
  };
  const leafVertex = (L) => {
    if (L >= 0) { const x = (L % FN) - FO, y = (((L / FN) | 0) % FN) - FO, z = ((L / (FN * FN)) | 0) - FO; return fineVertex(x, y, z); }
    const c = -1 - L, I = (c % CN) - CO, J = (((c / CN) | 0) % CN) - CO, K = ((c / (CN * CN)) | 0) - CO;
    return coarseVertex(I, J, K);
  };
  const leafDry = (L) => {
    let x, y, z, sz, arr, k;
    if (L >= 0) { k = L; arr = DF; x = (L % FN) - FO; y = (((L / FN) | 0) % FN) - FO; z = ((L / (FN * FN)) | 0) - FO; sz = 1; }
    else { k = -1 - L; arr = DC; x = 2 * ((k % CN) - CO); y = 2 * ((((k / CN) | 0) % CN) - CO); z = 2 * ((((k / (CN * CN)) | 0)) - CO); sz = 2; }
    if (arr[k]) return arr[k] === 1;
    const d = dry(ox + (x + sz / 2) * h, oy + (y + sz / 2) * h, oz + (z + sz / 2) * h, sz * h);
    arr[k] = d ? 1 : 2;
    return d;
  };

  const L4 = [0, 0, 0, 0];
  function poly(flip) {
    // drop repeated cells (a coarse cell filling two quadrants)
    const ids = [];
    for (let q = 0; q < 4; q++) { const L = L4[q]; if (L !== L4[(q + 3) & 3]) ids.push(L); }
    if (ids.length < 3) return;
    if (dry && ids.every(leafDry)) return;
    const vs = ids.map(leafVertex);
    if (vs.length === 4) {
      if (!flip) { buf.tri(vs[0], vs[1], vs[2]); buf.tri(vs[0], vs[2], vs[3]); }
      else { buf.tri(vs[0], vs[2], vs[1]); buf.tri(vs[0], vs[3], vs[2]); }
    } else if (!flip) buf.tri(vs[0], vs[1], vs[2]); else buf.tri(vs[0], vs[2], vs[1]);
  }

  const p = [0, 0, 0];
  // 4a. edges on the voxel lattice: whole voxel edges where all 4 cells are whole
  // voxels, else their two half-voxel halves
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3;
    const eu = [0, 0, 0], ev = [0, 0, 0], ea = [0, 0, 0]; eu[u] = 1; ev[v] = 1; ea[a] = 1;
    for (let K = 0; K < CH; K++) for (let J = 0; J < CH; J++) for (let I = 0; I < CH; I++) {
      let anyS = false;
      if (anySplit) {
        anyS = isSplit(I, J, K) || isSplit(I - eu[0], J - eu[1], K - eu[2]) ||
          isSplit(I - eu[0] - ev[0], J - eu[1] - ev[1], K - eu[2] - ev[2]) || isSplit(I - ev[0], J - ev[1], K - ev[2]);
      }
      const x = 2 * I, y = 2 * J, z = 2 * K;
      if (!anyS) {
        const v0 = V(x, y, z), v1 = V(x + 2 * ea[0], y + 2 * ea[1], z + 2 * ea[2]);
        if ((v0 > 0) === (v1 > 0)) continue;
        L4[0] = -1 - cI(I, J, K); L4[1] = -1 - cI(I - eu[0], J - eu[1], K - eu[2]);
        L4[2] = -1 - cI(I - eu[0] - ev[0], J - eu[1] - ev[1], K - eu[2] - ev[2]); L4[3] = -1 - cI(I - ev[0], J - ev[1], K - ev[2]);
        poly(!(v0 > 0));
        continue;
      }
      for (let half = 0; half < 2; half++) {
        p[0] = x + half * ea[0]; p[1] = y + half * ea[1]; p[2] = z + half * ea[2];
        fineEdge(p, ea, eu, ev);
      }
    }
  }
  function fineEdge(q, ea, eu, ev) {
    const v0 = V(q[0], q[1], q[2]), v1 = V(q[0] + ea[0], q[1] + ea[1], q[2] + ea[2]);
    if ((v0 > 0) === (v1 > 0)) return;
    L4[0] = leafOf(q[0], q[1], q[2]);
    L4[1] = leafOf(q[0] - eu[0], q[1] - eu[1], q[2] - eu[2]);
    L4[2] = leafOf(q[0] - eu[0] - ev[0], q[1] - eu[1] - ev[1], q[2] - eu[2] - ev[2]);
    L4[3] = leafOf(q[0] - ev[0], q[1] - ev[1], q[2] - ev[2]);
    poly(!(v0 > 0));
  }

  // 4b. half-voxel edges off the voxel lattice: only next to split cells
  if (anySplit) {
    for (let K = 0; K < CH; K++) for (let J = 0; J < CH; J++) for (let I = 0; I < CH; I++) {
      let near = false;
      for (let c = 0; c < 8 && !near; c++) if (isSplit(I - (c & 1), J - ((c >> 1) & 1), K - ((c >> 2) & 1))) near = true;
      if (!near) continue;
      for (let c = 0; c < 8; c++) {
        p[0] = 2 * I + (c & 1); p[1] = 2 * J + ((c >> 1) & 1); p[2] = 2 * K + ((c >> 2) & 1);
        for (let a = 0; a < 3; a++) {
          const u = (a + 1) % 3, v = (a + 2) % 3;
          if ((p[u] & 1) === 0 && (p[v] & 1) === 0) continue; // on the voxel lattice: done in 4a
          const eu = [0, 0, 0], ev = [0, 0, 0], ea = [0, 0, 0]; eu[u] = 1; ev[v] = 1; ea[a] = 1;
          // a real edge only if one of its 4 cubes lies in a split cell
          const q1 = [p[0] - eu[0], p[1] - eu[1], p[2] - eu[2]], q2 = [q1[0] - ev[0], q1[1] - ev[1], q1[2] - ev[2]], q3 = [p[0] - ev[0], p[1] - ev[1], p[2] - ev[2]];
          if (!(isSplit(fl2(p[0]), fl2(p[1]), fl2(p[2])) || isSplit(fl2(q1[0]), fl2(q1[1]), fl2(q1[2])) ||
                isSplit(fl2(q2[0]), fl2(q2[1]), fl2(q2[2])) || isSplit(fl2(q3[0]), fl2(q3[1]), fl2(q3[2])))) continue;
          fineEdge(p, ea, eu, ev);
        }
      }
    }
  }
  return buf.result();
}
