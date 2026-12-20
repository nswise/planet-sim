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
import { castGrid } from './perfmath.js';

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
