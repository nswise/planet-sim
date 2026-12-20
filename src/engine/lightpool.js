// PERF (PERF.md, fix 5): a fixed number of point lights for the whole scene.
//
// Every point light in the scene is computed for every lit pixel, whether it
// is near or not, and its intensity zero or not: the lantern (off), the two
// wildfire lights (out), each lantern, fire pit and brazier you build, each
// Cant witchlight. Worse, three.js builds a new version of every lit shader
// (the big ground shader, rocks, plants, creatures, buildings) for each new
// number of lights in the scene, so placing a lantern or casting a witchlight
// for the first time at a new count froze the game while the GPU driver
// compiled them (slow on Windows, where Chrome turns them into Direct3D shaders).
//
// Here the lights that the game's modules make are only markers (kept hidden),
// and a pool of POOL point lights, always present, takes the place of the
// nearest lit markers each frame: same colour, intensity, range and decay, at
// the marker's place. The number of lights never changes, so nothing is ever
// recompiled, and the per-pixel cost is bounded. When a marker enters or leaves
// the nearest POOL, its light fades over a fraction of a second (no pop).
// #lights=N sets the pool's size (0 to 8; default 4).
//
// Markers are found by watching Object3D.add (any PointLight added anywhere
// is registered), so other modules need no change. A marker's own .visible is
// set false at once, before three.js can count it.

import * as THREE from 'three';
import { pickLights, poolSizeFrom } from './perfmath.js';
export { poolSizeFrom };


const markers = new Set();
let watching = false;

function register(o) {
  if (o.isPointLight && !o.userData.lightPool) { markers.add(o); o.visible = false; }
}

// Start watching for point lights. Call once, before the game makes any light.
export function watchPointLights() {
  if (watching) return;
  watching = true;
  const add = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function (...objs) {
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      if (!o || o === this) continue;
      if (o.isPointLight) register(o);
      else if (o.children && o.children.length) o.traverse(register);
    }
    return add.apply(this, objs);
  };
}

const _p = new THREE.Vector3();
const FADE_S = 0.35;

export class LightPool {
  constructor(scene, size = 4) {
    this.scene = scene;
    this.size = size;
    this.slots = [];
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.userData.lightPool = true;
      l.position.set(0, -1e7, 0);
      scene.add(l);
      this.slots.push({ light: l, marker: null, w: 0, leaving: false });
    }
    this.cand = [];        // [marker, score] scratch, reused
    this.want = new Set();
    this.lastT = 0;
    this.active = 0;       // markers lit by the pool this frame (for the profiler)
    this.markers = markers;
  }

  // Is the marker (and every parent up to this scene) shown?
  shown(m) {
    let o = m.parent;
    while (o) { if (o === this.scene) return true; if (!o.visible) return false; o = o.parent; }
    return false;
  }

  // Each frame, after every module has placed its lights and before the draw.
  update(now = performance.now()) {
    const dt = this.lastT ? Math.min(0.1, (now - this.lastT) / 1000) : 0;
    this.lastT = now;
    if (!this.size) return;
    // candidates: shown markers that give light; the score is how far outside its range we are
    const C = this.cand;
    let n = 0;
    for (const m of markers) {
      if (!m.parent) { markers.delete(m); continue; }        // taken out of the scene graph
      if (m.visible) m.visible = false;                        // someone showed it again
      if (!(m.intensity > 0) || !this.shown(m)) continue;
      const e = m.matrixWorld.elements;                         // last frame's place: good enough to rank
      const d = Math.hypot(e[12], e[13], e[14]);
      const range = m.distance > 0 ? m.distance : 60;
      if (C.length <= n) C.push([null, 0]);
      C[n][0] = m; C[n][1] = d - range; n++;
    }
    const want = pickLights(C, n, this.size, this.want);
    const k = Math.min(1, dt / FADE_S);
    // slots whose marker is no longer wanted fade out, then come free
    for (const s of this.slots) {
      if (s.marker && !want.has(s.marker)) s.leaving = true;
      if (s.marker && want.has(s.marker)) s.leaving = false;
    }
    // wanted markers that have no slot take a free one
    for (const m of want) {
      let has = false;
      for (const s of this.slots) if (s.marker === m) { has = true; break; }
      if (has) continue;
      for (const s of this.slots) if (!s.marker) { s.marker = m; s.w = 0; s.leaving = false; break; }
    }
    let act = 0;
    for (const s of this.slots) {
      const l = s.light, m = s.marker;
      if (!m) { l.intensity = 0; continue; }
      s.w = s.leaving ? s.w - k : Math.min(1, s.w + k);
      if (s.w <= 0 || !m.parent) { s.marker = null; s.w = 0; l.intensity = 0; continue; }
      m.updateWorldMatrix(true, false);                          // this frame's place
      _p.setFromMatrixPosition(m.matrixWorld);
      l.position.copy(_p);
      l.color.copy(m.color);
      l.intensity = m.intensity * s.w;
      l.distance = m.distance;
      l.decay = m.decay;
      act++;
    }
    this.active = act;
  }
}
