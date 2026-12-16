// RIVERS: draws the far-field river ribbons (riverribbons.js) with the water's
// look, so rivers show at every distance: from a hilltop many km away and from
// orbit, where the ground's own voxel water is far too coarse to hold them.
//
// Two tiers of tiles, built a little each frame (about 1.5 ms) on the page:
//  - far tiles (32 x 32 map cells, ~660 km): rivers of at least FAR_Q m³/s
//    and the deltas' channels, traced every 150 m and drawn every 300 m; the whole moon, nearest first.
//  - near tiles (8 x 8 cells, ~170 km): every river, traced every 60 m, only
//    within NEAR_R of the eye; they take over from the far tiles there.
// The shader draws each ribbon at its true width but never thinner than about
// a pixel and a half, with its opacity standing for the part of the pixel the
// river covers (big rivers count extra, so they read from orbit like real
// big rivers do with their flood plains). It fades out where the river is wide
// enough for the ground's own water to show it (planet.js draws a river once
// its half width reaches ~0.12-0.2 of a chunk's minWave), and is pulled a few
// metres (0.4% of the distance) towards the eye instead of floating, so it
// sits on the coarse ground without z-fighting.

import * as THREE from 'three';
import { RIVER_MIN, DS, cellOf } from './tectonics.js';
import { segmentsByTile, tileCentre, addRiver, deltaRibbons } from './riverribbons.js';
import { R } from './planet.js';

const FAR_CELLS = 32, NEAR_CELLS = 8;
const FAR_Q = 300;                     // m³/s: rivers in the far tiles (52 m wide and more)
const FAR_STEP = 150, NEAR_STEP = 60;  // tracing steps (m)
const NEAR_R = 60000, NEAR_FADE = 40000; // near tiles cover this far; far ribbons fade in from NEAR_FADE
const BUDGET_MS = 1.5;                 // building per frame
const NEAR_MAX = 12;                   // near tiles kept

function ribbonMaterial(uni, near) {
  const m = new THREE.MeshPhongMaterial({
    color: 0x1d4f73, specular: 0x556677, shininess: 120, transparent: true, opacity: 0.82, depthWrite: false,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPx = uni.uPx; sh.uniforms.uNear = uni.uNear;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSide;\nattribute vec4 aRiv;\nuniform float uPx;\nuniform vec2 uNear;\nvarying float vRibA;\nvarying float vAcross;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float D = max(length((modelViewMatrix * vec4(position, 1.0)).xyz), 1.0);
    float hwPx = max(1e-3, D * uPx * 0.75);  // half of a 1.5 px line
    float hw = aRiv.x;
    transformed = position + aSide * aRiv.z * max(hw, hwPx);
    float boost = 1.0 + 10.0 * clamp((log(max(aRiv.y, 1.0)) / log(10.0) - 2.5) / 1.5, 0.0, 1.0);
    float a = clamp(hw / hwPx * boost, 0.0, 1.0);
    a *= 1.0 - smoothstep(1.0 / 300.0, 1.0 / 140.0, hw / D); // the ground's own water takes over
    ${near ? 'a *= 1.0 - smoothstep(uNear.x, uNear.y, D);' : 'if (aRiv.w < 0.5) a *= smoothstep(uNear.x, uNear.y, D);'}
    vRibA = a; vAcross = aRiv.z;
  }`)
      .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  { float Dm = max(length(mvPosition.xyz), 1.0); mvPosition.xyz *= max(0.5, 1.0 - (3.0 + 0.004 * Dm) / Dm); }
  gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRibA;\nvarying float vAcross;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  gl_FragColor.a = mix(gl_FragColor.a, 1.0, smoothstep(600.0, 2500.0, length(vViewPosition)));
  gl_FragColor.a *= vRibA * (1.0 - smoothstep(0.7, 1.0, abs(vAcross)));
  if (gl_FragColor.a < 0.004) discard;`);
  };
  m.customProgramCacheKey = () => `moon-river-ribbon-${near ? 1 : 0}`;
  return m;
}

const V2 = new THREE.Vector2();

export class RiverRibbons {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'river-ribbons';
    scene.add(this.group);
    this.uni = { uPx: { value: 1e-3 }, uNear: { value: new THREE.Vector2(NEAR_FADE, NEAR_R) } };
    this.farMat = ribbonMaterial(this.uni, false);
    this.nearMat = ribbonMaterial(this.uni, true);
    this.far = new Map(); this.near = new Map();
    this.map = null; this.job = null;
    this.stats = { far: 0, farDone: 0, near: 0 };
    this.setPx = (renderer, scene2, camera) => {
      renderer.getDrawingBufferSize(V2);
      if (camera.isPerspectiveCamera && V2.y > 0) this.uni.uPx.value = 2 * Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1) / V2.y;
    };
  }

  clear() {
    for (const t of this.far.values()) this.drop(t);
    for (const t of this.near.values()) this.drop(t);
    this.far.clear(); this.near.clear();
    this.map = null; this.shape = null; this.job = null; this.nearIndex = null;
  }
  drop(t) {
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; }
  }

  setMap(shape, map) {
    this.clear();
    if (!map || !map.P) return;
    this.shape = shape; this.map = map;
    const tiles = segmentsByTile(map, FAR_CELLS, FAR_Q);
    const mk = (key, segs) => {
      const c = tileCentre(map, key, FAR_CELLS);
      return { key, segs, deltas: [], c, o: [c.dir[0] * R, c.dir[1] * R, c.dir[2] * R], mesh: null, done: false };
    };
    for (const [key, segs] of tiles) this.far.set(key, mk(key, segs));
    // the deltas go with the tile of their apex
    if (map.deltas) for (let k = 0; k < map.deltas.length / DS; k++) {
      const o = k * DS, [f, i, j] = cellOf(map, map.deltas[o], map.deltas[o + 1], map.deltas[o + 2]);
      const key = `${f}:${Math.min(Math.floor(i / FAR_CELLS), Math.floor((map.N - 1) / FAR_CELLS))}:${Math.min(Math.floor(j / FAR_CELLS), Math.floor((map.N - 1) / FAR_CELLS))}`;
      if (!this.far.has(key)) this.far.set(key, mk(key, []));
      this.far.get(key).deltas.push(k);
    }
    this.nearIndex = [...segmentsByTile(map, NEAR_CELLS, RIVER_MIN)].map(([key, segs]) => ({ key, segs, c: tileCentre(map, key, NEAR_CELLS) }));
    this.stats.far = this.far.size;
  }

  // Each frame, with the camera's position (metres from the moon's centre).
  update(cam) {
    if (!this.map) return;
    const t0 = performance.now();
    const dist = (t) => Math.max(0, Math.hypot(t.o[0] - cam.x, t.o[1] - cam.y, t.o[2] - cam.z) - t.c.radius);
    // the near tiles wanted now
    const camR = Math.hypot(cam.x, cam.y, cam.z), alt = camR - R;
    if (alt < NEAR_R) {
      const ux = cam.x / camR, uy = cam.y / camR, uz = cam.z / camR;
      const reach = NEAR_R + 2 * R * (Math.PI / 2) * NEAR_CELLS / this.map.N;
      for (const { key, segs, c } of this.nearIndex) {
        if (this.near.has(key) || Math.hypot(c.dir[0] - ux, c.dir[1] - uy, c.dir[2] - uz) * R > reach) continue;
        this.near.set(key, { key, segs, deltas: [], c, o: [c.dir[0] * R, c.dir[1] * R, c.dir[2] * R], mesh: null, done: false, near: true });
      }
    }
    for (const t of this.near.values()) t.want = dist(t) < NEAR_R;
    if (this.near.size > NEAR_MAX) {
      const drop = [...this.near.values()].filter((t) => !t.want && t !== (this.job && this.job.tile)).sort((a, b) => dist(b) - dist(a));
      for (const t of drop.slice(0, this.near.size - NEAR_MAX)) { this.drop(t); this.near.delete(t.key); }
    }
    // build, nearest first: near tiles, then far ones
    while (performance.now() - t0 < BUDGET_MS) {
      if (!this.job) {
        let best = null, bd = Infinity;
        for (const t of this.near.values()) if (t.want && !t.done) { const d = dist(t); if (d < bd) { bd = d; best = t; } }
        if (!best) for (const t of this.far.values()) if (!t.done) { const d = dist(t); if (d < bd) { bd = d; best = t; } }
        if (!best) break;
        this.job = { tile: best, i: 0, k: 0, pos: [], side: [], riv: [], nrm: [], idx: [] };
      }
      const J = this.job, t = J.tile, step = t.near ? NEAR_STEP : FAR_STEP;
      if (J.i < t.segs.length) addRiver(this.shape, this.map, t.segs[J.i++], step, t.o, J.pos, J.side, J.riv, J.nrm, J.idx, t.near ? 1 : 2);
      else if (J.k < t.deltas.length) deltaRibbons(this.shape, this.map, t.deltas[J.k++], FAR_STEP * 2, t.o, J.pos, J.side, J.riv, J.nrm, J.idx);
      else { this.finish(J); this.job = null; }
    }
    for (const t of this.far.values()) if (t.mesh) t.mesh.position.set(t.o[0] - cam.x, t.o[1] - cam.y, t.o[2] - cam.z);
    for (const t of this.near.values()) if (t.mesh) { t.mesh.visible = t.want; t.mesh.position.set(t.o[0] - cam.x, t.o[1] - cam.y, t.o[2] - cam.z); }
    let fd = 0; for (const t of this.far.values()) if (t.done) fd++;
    this.stats.farDone = fd; this.stats.near = this.near.size;
  }

  finish(J) {
    const t = J.tile;
    t.done = true;
    if (!J.idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(J.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(J.nrm, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(J.side, 3));
    g.setAttribute('aRiv', new THREE.Float32BufferAttribute(J.riv, 4));
    g.setIndex(J.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(J.idx, 1) : new THREE.Uint16BufferAttribute(J.idx, 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 10000; // the shader widens far ribbons to a pixel or so
    const m = new THREE.Mesh(g, t.near ? this.nearMat : this.farMat);
    m.renderOrder = 3;           // after the ground's water (2)
    m.castShadow = false; m.receiveShadow = false;
    m.onBeforeRender = this.setPx;
    t.mesh = m;
    this.group.add(m);
  }
}
