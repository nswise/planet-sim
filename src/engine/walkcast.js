// PERF (PERF.md, fix 3): fast raycasts against the ground chunks near the
// player, for walking (floor under the feet, cave ceiling, cliff walls) and
// for aiming the dig at the ground.
//
// three.js's Raycaster tests every triangle of every mesh it is given, through
// several Vector3 calls per triangle. The walk did 4 to 6 rays a frame against
// the near ground chunks (a few thousand triangles each): about 5 ms a frame of
// JavaScript in node (tools/perf/bench.mjs). Here each chunk's triangles are
// bucketed once into a coarse grid (meshcontact.js TriGrid, the one the thrown
// stones already use), and a ray only tests the triangles in the buckets along
// its path, piece by piece, nearest first.
//
// WalkRay keeps the part of the Raycaster's interface main.js uses
// (set, near, far, intersectObjects -> [{ distance, point, face: { normal } }]),
// with the same rules: only front faces are hit (the ground material is
// FrontSide), distances in metres from the ray's origin, nearest first. It
// returns at most one hit (the nearest), in an array that is reused.

import * as THREE from 'three';
import { TriGrid } from './meshcontact.js';

const grids = new WeakMap();   // geometry -> TriGrid (a remeshed chunk gets a new geometry)

export function gridFor(geometry) {
  let g = grids.get(geometry);
  if (g === undefined) {
    const p = geometry.attributes.position, ix = geometry.index, nr = geometry.attributes.normal;
    g = p ? new TriGrid(p.array, ix ? ix.array : null, nr ? nr.array : null) : null;
    grids.set(geometry, g);
  }
  return g;
}

// Moller-Trumbore on triangle t of grid g, ray o + s d (d unit): s, or -1.
// Front faces only (the ray must go into the face: d . n < 0).
function rayTri(g, t, ox, oy, oz, dx, dy, dz) {
  const fn = g.fn;
  if (dx * fn[t * 3] + dy * fn[t * 3 + 1] + dz * fn[t * 3 + 2] >= 0) return -1;
  const tv = g.tv, o = t * 9;
  const ax = tv[o], ay = tv[o + 1], az = tv[o + 2];
  const e1x = tv[o + 3] - ax, e1y = tv[o + 4] - ay, e1z = tv[o + 5] - az;
  const e2x = tv[o + 6] - ax, e2y = tv[o + 7] - ay, e2z = tv[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-12 && det < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

// Nearest front-face hit of the ray o + s d (local coords of grid g, d unit) with
// near <= s <= far. Writes res.s and res.t (triangle). Returns true on a hit.
export function castGrid(g, ox, oy, oz, dx, dy, dz, near, far, res) {
  const B = g.box, pad = 1e-4;
  // clip the segment to the grid's box (slab test)
  let s0 = near, s1 = far;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz;
    const lo = B[a] - pad, hi = B[a + 3] + pad;
    if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) return false; continue; }
    let ta = (lo - o) / d, tb = (hi - o) / d;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > s0) s0 = ta;
    if (tb < s1) s1 = tb;
    if (s0 > s1) return false;
  }
  // march in pieces about two buckets long; the first piece with a hit has the nearest
  const step = g.cs * 2;
  const C = CUR;
  C.g = g; C.ox = ox; C.oy = oy; C.oz = oz; C.dx = dx; C.dy = dy; C.dz = dz; C.near = near; C.far = far; C.best = Infinity; C.bt = -1;
  for (let a = s0; a <= s1; a += step) {
    const b = Math.min(s1, a + step);
    const x0 = ox + dx * a, y0 = oy + dy * a, z0 = oz + dz * a, x1 = ox + dx * b, y1 = oy + dy * b, z1 = oz + dz * b;
    g._each(Math.min(x0, x1) - pad, Math.min(y0, y1) - pad, Math.min(z0, z1) - pad, Math.max(x0, x1) + pad, Math.max(y0, y1) + pad, Math.max(z0, z1) + pad, visit);
    if (C.bt >= 0 && C.best <= b + pad) break;
    if (b >= s1) break;
  }
  if (C.bt < 0) return false;
  res.s = C.best; res.t = C.bt;
  return true;
}

// the ray being cast (one at a time; no closure made per ray)
const CUR = { g: null, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0, near: 0, far: 0, best: Infinity, bt: -1 };
function visit(t) {
  const C = CUR;
  const s = rayTri(C.g, t, C.ox, C.oy, C.oz, C.dx, C.dy, C.dz);
  if (s >= C.near && s <= C.far && s < C.best) { C.best = s; C.bt = t; }
}

const RES = { s: 0, t: 0 };

export class WalkRay {
  constructor() {
    this.origin = new THREE.Vector3();
    this.direction = new THREE.Vector3(0, -1, 0);
    this.near = 0; this.far = Infinity;
    this.hit = { distance: 0, point: new THREE.Vector3(), face: { normal: new THREE.Vector3() }, object: null };
    this.out = [];
  }

  set(origin, direction) { this.origin.copy(origin); this.direction.copy(direction).normalize(); return this; }

  // meshes: ground chunk meshes (no rotation or scale of their own or their group's,
  // as lod.js makes them). Returns [] or [nearest hit] (the same array each call).
  intersectObjects(meshes) {
    const out = this.out;
    out.length = 0;
    const o = this.origin, d = this.direction;
    let best = Infinity, bg = null, bt = -1, bm = null;
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      const g = gridFor(m.geometry);
      if (!g) continue;
      const e = m.matrixWorld.elements;          // translation only (lod.js chunks)
      if (castGrid(g, o.x - e[12], o.y - e[13], o.z - e[14], d.x, d.y, d.z, this.near, Math.min(this.far, best), RES) && RES.s < best) {
        best = RES.s; bg = g; bt = RES.t; bm = m;
      }
    }
    if (!bg) return out;
    const h = this.hit;
    h.distance = best; h.object = bm;
    h.point.copy(d).multiplyScalar(best).add(o);
    h.face.normal.set(bg.fn[bt * 3], bg.fn[bt * 3 + 1], bg.fn[bt * 3 + 2]);
    out.push(h);
    return out;
  }
}
