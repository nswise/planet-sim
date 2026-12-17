// Fast sphere-against-terrain-mesh contacts for the physical props (bodies.js).
// A ground chunk's triangles are sorted once into a coarse 3D grid of buckets,
// so a stone asks only the few triangles around it instead of all of them
// (three.js raycasts walk every triangle of a mesh, far too slow for 20 rolling
// bodies). Pure: works on the chunk's position/index/normal arrays, in the
// chunk's own local coordinates (metres from its corner), so node can test it.
//
// - sphereContacts: the closest point of every triangle within the sphere,
//   with the normal pointing out of the ground (into the air);
// - sweep: the first front-facing triangle a moving centre crossed during a
//   step, so a fast thrown stone cannot pass through the thin ground surface.

export const GRID_CELLS = 16;   // buckets per side (0.5 m chunks: 1 m buckets)

export class TriGrid {
  /** pos: Float32Array xyz; idx: index array or null; nrm: vertex normals or null (to orient faces). */
  constructor(pos, idx, nrm, cells = GRID_CELLS) {
    const nT = idx ? Math.floor(idx.length / 3) : Math.floor(pos.length / 9);
    this.pos = pos; this.idx = idx; this.nT = nT;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const ext = Math.max(x1 - x0, y1 - y0, z1 - z0, 1e-3);
    this.cs = Math.max(0.25, ext / cells);
    this.x0 = x0; this.y0 = y0; this.z0 = z0;
    this.nx = Math.max(1, Math.ceil((x1 - x0) / this.cs + 1e-9));
    this.ny = Math.max(1, Math.ceil((y1 - y0) / this.cs + 1e-9));
    this.nz = Math.max(1, Math.ceil((z1 - z0) / this.cs + 1e-9));
    this.box = [x0, y0, z0, x1, y1, z1];
    // triangle corners (flat) and outward face normals
    const tv = new Float32Array(nT * 9), fn = new Float32Array(nT * 3);
    for (let t = 0; t < nT; t++) {
      for (let k = 0; k < 3; k++) {
        const v = idx ? idx[t * 3 + k] : t * 3 + k;
        tv[t * 9 + k * 3] = pos[v * 3]; tv[t * 9 + k * 3 + 1] = pos[v * 3 + 1]; tv[t * 9 + k * 3 + 2] = pos[v * 3 + 2];
      }
      const o = t * 9;
      const ex = tv[o + 3] - tv[o], ey = tv[o + 4] - tv[o + 1], ez = tv[o + 5] - tv[o + 2];
      const fx = tv[o + 6] - tv[o], fy = tv[o + 7] - tv[o + 1], fz = tv[o + 8] - tv[o + 2];
      let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      if (nrm) {   // agree with the mesh's own (lighting) normals, which face the air
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < 3; k++) {
          const v = idx ? idx[t * 3 + k] : t * 3 + k;
          sx += nrm[v * 3]; sy += nrm[v * 3 + 1]; sz += nrm[v * 3 + 2];
        }
        if (sx * nx + sy * ny + sz * nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      }
      fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
    }
    this.tv = tv; this.fn = fn;
    // buckets (compressed rows): count, prefix sums, fill
    const nC = this.nx * this.ny * this.nz;
    const start = new Uint32Array(nC + 1);
    // each triangle's bucket range, once (no closures: this runs when a body first
    // touches a chunk and must stay around a millisecond)
    const nX = this.nx, nY = this.ny, nZ = this.nz, inv = 1 / this.cs;
    const rng = new Uint16Array(nT * 6);
    const ci = (v, o, n) => { const i = Math.floor((v - o) * inv); return i < 0 ? 0 : i >= n ? n - 1 : i; };
    for (let t = 0; t < nT; t++) {
      const o = t * 9, q = t * 6;
      const a0 = tv[o], a1 = tv[o + 3], a2 = tv[o + 6], b0 = tv[o + 1], b1 = tv[o + 4], b2 = tv[o + 7], c0 = tv[o + 2], c1 = tv[o + 5], c2 = tv[o + 8];
      rng[q] = ci(a0 < a1 ? (a0 < a2 ? a0 : a2) : (a1 < a2 ? a1 : a2), x0, nX);
      rng[q + 1] = ci(a0 > a1 ? (a0 > a2 ? a0 : a2) : (a1 > a2 ? a1 : a2), x0, nX);
      rng[q + 2] = ci(b0 < b1 ? (b0 < b2 ? b0 : b2) : (b1 < b2 ? b1 : b2), y0, nY);
      rng[q + 3] = ci(b0 > b1 ? (b0 > b2 ? b0 : b2) : (b1 > b2 ? b1 : b2), y0, nY);
      rng[q + 4] = ci(c0 < c1 ? (c0 < c2 ? c0 : c2) : (c1 < c2 ? c1 : c2), z0, nZ);
      rng[q + 5] = ci(c0 > c1 ? (c0 > c2 ? c0 : c2) : (c1 > c2 ? c1 : c2), z0, nZ);
      for (let k = rng[q + 4]; k <= rng[q + 5]; k++) for (let j = rng[q + 2]; j <= rng[q + 3]; j++) for (let i = rng[q]; i <= rng[q + 1]; i++) start[(k * nY + j) * nX + i + 1]++;
    }
    for (let c = 0; c < nC; c++) start[c + 1] += start[c];
    const fill = start.slice(0, nC), list = new Uint32Array(start[nC]);
    for (let t = 0; t < nT; t++) {
      const q = t * 6;
      for (let k = rng[q + 4]; k <= rng[q + 5]; k++) for (let j = rng[q + 2]; j <= rng[q + 3]; j++) for (let i = rng[q]; i <= rng[q + 1]; i++) list[fill[(k * nY + j) * nX + i]++] = t;
    }
    this.start = start; this.list = list;
    this.stamp = new Uint32Array(nT); this.qid = 0;
  }

  _ci(v, o, n) { const i = Math.floor((v - o) / this.cs); return i < 0 ? 0 : i >= n ? n - 1 : i; }

  // calls fn(t) once for each triangle in the buckets overlapping the box
  _each(ax, ay, az, bx, by, bz, fn) {
    const B = this.box;
    if (bx < B[0] || ax > B[3] || by < B[1] || ay > B[4] || bz < B[2] || az > B[5]) return;
    if (++this.qid === 0xffffffff) { this.stamp.fill(0); this.qid = 1; }
    const q = this.qid, st = this.stamp, S = this.start, L = this.list;
    const i0 = this._ci(ax, this.x0, this.nx), i1 = this._ci(bx, this.x0, this.nx);
    const j0 = this._ci(ay, this.y0, this.ny), j1 = this._ci(by, this.y0, this.ny);
    const k0 = this._ci(az, this.z0, this.nz), k1 = this._ci(bz, this.z0, this.nz);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = (k * this.ny + j) * this.nx + i;
      for (let s = S[c], e = S[c + 1]; s < e; s++) {
        const t = L[s];
        if (st[t] === q) continue;
        st[t] = q;
        fn(t);
      }
    }
  }

  /**
   * Contacts of a sphere (centre x y z, radius r, local coords) with the mesh.
   * Writes up to out.length entries {cx, cy, cz, nx, ny, nz, pen}, deepest first.
   * Returns the count.
   */
  sphereContacts(x, y, z, r, out) {
    let n = 0;
    const tv = this.tv, fn = this.fn, P = CP;
    this._each(x - r, y - r, z - r, x + r, y + r, z + r, (t) => {
      closestOnTri(tv, t * 9, x, y, z, P);
      const dx = x - P[0], dy = y - P[1], dz = z - P[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) return;
      const fx = fn[t * 3], fy = fn[t * 3 + 1], fz = fn[t * 3 + 2];
      const d = Math.sqrt(d2);
      const s = (x - tv[t * 9]) * fx + (y - tv[t * 9 + 1]) * fy + (z - tv[t * 9 + 2]) * fz;   // signed height over the face's plane
      let nx, ny, nz, pen;
      if (d - Math.abs(s) < 1e-5) {
        // the closest point is inside the face: push along the face normal (also when the
        // centre has sunk behind it), unless it is far behind (another face is the right one)
        if (s < -r) return;
        nx = fx; ny = fy; nz = fz; pen = r - s;
      } else {
        // an edge or corner: push away from it
        nx = dx / d; ny = dy / d; nz = dz / d; pen = r - d;
      }
      // keep the deepest few
      let slot = n;
      if (n < out.length) n++;
      else { slot = -1; for (let i = 0; i < n; i++) if (out[i].pen < pen && (slot < 0 || out[i].pen < out[slot].pen)) slot = i; if (slot < 0) return; }
      const o = out[slot];
      o.cx = P[0]; o.cy = P[1]; o.cz = P[2]; o.nx = nx; o.ny = ny; o.nz = nz; o.pen = pen;
    });
    // deepest first
    for (let i = 1; i < n; i++) for (let j = i; j > 0 && out[j].pen > out[j - 1].pen; j--) { const t = out[j]; out[j] = out[j - 1]; out[j - 1] = t; }
    return n;
  }

  /**
   * The first front-facing triangle crossed by the segment a -> b (local coords).
   * Fills hit {t (0..1), x, y, z, nx, ny, nz} and returns true when there is one.
   */
  sweep(ax, ay, az, bx, by, bz, hit) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    let best = 2, bt = -1;
    const tv = this.tv, fn = this.fn;
    this._each(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), (t) => {
      if (dx * fn[t * 3] + dy * fn[t * 3 + 1] + dz * fn[t * 3 + 2] >= 0) return;   // moving out of the ground: no hit
      const s = rayTri(tv, t * 9, ax, ay, az, dx, dy, dz);
      if (s >= 0 && s <= 1 && s < best) { best = s; bt = t; }
    });
    if (bt < 0) return false;
    hit.t = best; hit.x = ax + dx * best; hit.y = ay + dy * best; hit.z = az + dz * best;
    hit.nx = fn[bt * 3]; hit.ny = fn[bt * 3 + 1]; hit.nz = fn[bt * 3 + 2];
    return true;
  }
}

const CP = [0, 0, 0];
// closest point on triangle tv[o..o+8] to p (Ericson, Real-Time Collision Detection 5.1.5)
export function closestOnTri(tv, o, px, py, pz, out) {
  const ax = tv[o], ay = tv[o + 1], az = tv[o + 2];
  const bx = tv[o + 3], by = tv[o + 4], bz = tv[o + 5];
  const cx = tv[o + 6], cy = tv[o + 7], cz = tv[o + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out[0] = ax; out[1] = ay; out[2] = az; return; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out[0] = bx; out[1] = by; out[2] = bz; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); out[0] = ax + abx * v; out[1] = ay + aby * v; out[2] = az + abz * v; return; }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out[0] = cx; out[1] = cy; out[2] = cz; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); out[0] = ax + acx * w; out[1] = ay + acy * w; out[2] = az + acz * w; return; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    out[0] = bx + (cx - bx) * w; out[1] = by + (cy - by) * w; out[2] = bz + (cz - bz) * w; return;
  }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  out[0] = ax + abx * v + acx * w; out[1] = ay + aby * v + acy * w; out[2] = az + abz * v + acz * w;
}

// Moller-Trumbore: segment parameter of the hit (in units of d), or -1
function rayTri(tv, o, ox, oy, oz, dx, dy, dz) {
  const ax = tv[o], ay = tv[o + 1], az = tv[o + 2];
  const e1x = tv[o + 3] - ax, e1y = tv[o + 4] - ay, e1z = tv[o + 5] - az;
  const e2x = tv[o + 6] - ax, e2y = tv[o + 7] - ay, e2z = tv[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}
