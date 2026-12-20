// PERF (PERF.md, fix 2): redraw the sun's shadow map less often, without the
// shadows sliding.
//
// The world moves around the camera (main.js), so every frame each object's
// scene position changes by the camera's step. three.js only recomputes the
// shadow matrix when it redraws the shadow map, so on frames without a redraw
// the old matrix was used with the new positions and every shadow slid by one
// frame's step (8 cm at a walk, metres in flight). That is why the map was
// redrawn every frame in flight, which re-draws every shadow caster again.
//
// Here, on frames without a redraw, the old matrix is moved by the camera's
// step since the last redraw: shadow(p) = M_last * (p + (cam_now - cam_last)),
// which is exactly right for everything that stands still. The map is then
// redrawn at a steady rate (30 a second by default) for things that move
// (creatures, falling trees, thrown stones), and at once when the camera has
// gone far enough that the box around it no longer covers the view ahead, or
// when the sun has moved enough to move a shadow by part of a texel.

import * as THREE from 'three';
import { translateAfter, shadowDue } from './perfmath.js';

const _d = new THREE.Vector3();

export class ShadowCache {
  constructor(light, renderer, every = 2) {
    this.light = light; this.renderer = renderer;
    this.every = Math.max(1, every | 0);
    this.base = new THREE.Matrix4();
    this.basePos = new THREE.Vector3();
    this.baseSun = new THREE.Vector3(0, 1, 0);
    this.baseHalf = 0;
    this.valid = false;
    this.since = 0;
    this.pending = false;
    this.redrawn = false;   // did the last frame redraw the map (for the profiler)
    this.redraws = 0;
  }

  // Before drawing: decide, and either ask three.js to redraw the map or move
  // the old matrix along with the camera. pos: the camera (m from the centre);
  // half: the shadow box's half-width; sunDir: unit vector to the sun.
  beforeRender(pos, half, sunDir, castShadow, forceNow = false) {
    this.redrawn = false;
    if (!castShadow) { this.valid = false; this.pending = false; return false; }
    this.since++;
    const moved = this.valid ? _d.subVectors(pos, this.basePos).length() : 0;
    const sunTurn = this.valid ? Math.acos(Math.min(1, Math.max(-1, sunDir.dot(this.baseSun)))) : 0;
    const due = shadowDue({ since: this.since, every: this.every, moved, half, sunTurn, fresh: forceNow || !this.valid || half !== this.baseHalf });
    if (due) {
      this.renderer.shadowMap.needsUpdate = true;
      this.pending = true;
      this.basePos.copy(pos); this.baseSun.copy(sunDir); this.baseHalf = half;
      return true;
    }
    if (this.renderer.shadowMap.needsUpdate) return true;   // a redraw is still waiting (a skipped draw)
    // no redraw: shift the last matrix by the camera's step since then
    _d.subVectors(pos, this.basePos);
    translateAfter(this.base.elements, _d.x, _d.y, _d.z, this.light.shadow.matrix.elements);
    return false;
  }

  // After drawing: keep the matrix three.js made with the new map.
  afterRender() {
    if (!this.pending) return;
    this.pending = false;
    if (this.renderer.shadowMap.needsUpdate) return;   // the draw was skipped (lazy mode): try again
    this.base.copy(this.light.shadow.matrix);
    this.valid = true;
    this.since = 0;
    this.redrawn = true;
    this.redraws++;
  }
}
