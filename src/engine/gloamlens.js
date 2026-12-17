// ORES: the Gloam Lens, a diviner's glass (RESOURCES.md "Mining equipment").
//
// While it is on (pack drawer, I), points of light show the ore near you:
//   - ore lying under the ground within ~16 m (a grid of mineralAt samples
//     round you at 1.5, 4 and 8 m deep), coloured by ore, seen through the
//     ground;
//   - the ore outcrops within ~45 m (rocks.js keeps them), brighter.
// Cost: the underground grid is 11 x 11 x 3 = 363 samples, spread over frames
// at SAMPLES_PER_FRAME (~45 x ~5 us = ~0.2 ms a frame while a sweep runs); a
// new sweep starts when you have moved 3 m or after 2 s. Drawing is one Points
// object (one draw call, at most MAX points). Off, it costs nothing.

import * as THREE from 'three';
import { MineralId as M } from './minerals.js';
import { OUTCROP } from './outcrops.js';
import { NEAR_LEVEL } from './lod.js';
import { PER, R_MINERAL } from './rockplace.js';
import { R } from './planet.js';

const GRID = 11, STEP = 3, DEPTHS = [1.5, 4, 8];
const SAMPLES_PER_FRAME = 45;
const OUT_RANGE = 45;
const MAX = 512;
const RESWEEP_M = 3, RESWEEP_MS = 2000;

// the colour each ore shows in the lens (bright, linear)
const LENS_COL = {};
for (const [mn, o] of Object.entries(OUTCROP)) {
  const m = Math.max(...o.col, 0.05);
  LENS_COL[mn] = o.col.map((c) => 0.15 + 0.85 * c / m);
}
LENS_COL[M.ORICHALCUM] = [1.0, 0.55, 0.2];
LENS_COL[M.STAR_IRON] = [0.95, 0.45, 0.25];
LENS_COL[M.GLOAMSTONE] = [0.65, 0.35, 1.0];
export const lensOre = (mn) => !!LENS_COL[mn];

// a soft round spot (no canvas needed)
function spotTexture() {
  const N = 32, d = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N * 2 - 1, y = (j + 0.5) / N * 2 - 1, r = Math.hypot(x, y);
    const a = Math.max(0, 1 - r) ** 1.5;
    const k = (j * N + i) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(d, N, N);
  t.needsUpdate = true;
  return t;
}

export class GloamLens {
  constructor(scene) {
    this.on = false;
    this.anchor = new THREE.Vector3();
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mat = new THREE.PointsMaterial({ size: 0.9, sizeAttenuation: true, vertexColors: true, map: spotTexture(), transparent: true,
      depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.visible = false;
    if (scene) scene.add(this.points);
    // the sweep under the ground: found[] collects, shown[] is drawn
    this.sweep = null;
    this.found = [];
    this.under = [];
    this.lastSweep = { x: 1e12, y: 0, z: 0, t: -1e9 };
    this.stats = { under: 0, outcrops: 0 };
  }

  setOn(on) {
    this.on = !!on;
    this.points.visible = this.on;
    if (!this.on) { this.sweep = null; this.under = []; this.lastSweep.t = -1e9; }
  }

  // Every frame (cheap when off). pos: the camera's position (planet frame).
  update(pos, terrain, now = performance.now()) {
    if (!this.on || !terrain || !terrain.ready) return;
    const shape = terrain.shape;
    // a new sweep when moved or stale
    const L = this.lastSweep;
    if (!this.sweep && (Math.hypot(pos.x - L.x, pos.y - L.y, pos.z - L.z) > RESWEEP_M || now - L.t > RESWEEP_MS)) {
      const r = Math.hypot(pos.x, pos.y, pos.z);
      const U = [pos.x / r, pos.y / r, pos.z / r];
      let e = [-U[2], 0, U[0]]; const el = Math.hypot(e[0], e[2]) || 1; e = [e[0] / el, 0, e[2] / el];
      const n = [U[1] * e[2], U[2] * e[0] - U[0] * e[2], -U[1] * e[0]];
      this.sweep = { i: 0, U, e, n, c: [pos.x, pos.y, pos.z] };
      this.found = [];
      L.x = pos.x; L.y = pos.y; L.z = pos.z; L.t = now;
    }
    const S = this.sweep;
    if (S && shape && shape.mineralAt) {
      const total = GRID * GRID * DEPTHS.length, h = (GRID - 1) / 2;
      const HW = [0, 0];
      for (let k = 0; k < SAMPLES_PER_FRAME && S.i < total; k++, S.i++) {
        const di = S.i % DEPTHS.length, cell = (S.i - di) / DEPTHS.length;
        const gi = cell % GRID, gj = (cell - gi) / GRID;
        const du = (gi - h) * STEP, dv = (gj - h) * STEP;
        let x = S.c[0] + S.e[0] * du + S.n[0] * dv, y = S.c[1] + S.e[1] * du + S.n[1] * dv, z = S.c[2] + S.e[2] * du + S.n[2] * dv;
        const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
        if (di === 0 || !S.g || S.gc !== cell) { shape.heightWater(x, y, z, 2, HW); S.g = R + HW[0]; S.gc = cell; }
        const rr = S.g - DEPTHS[di];
        const mn = shape.mineralAt(x * rr, y * rr, z * rr);
        if (LENS_COL[mn]) this.found.push(x * rr, y * rr, z * rr, mn);
      }
      if (S.i >= total) { this.under = this.found; this.sweep = null; }
    }
    this.draw(pos, terrain);
  }

  draw(pos, terrain) {
    const P = this.pos, C = this.col;
    this.anchor.set(pos.x, pos.y, pos.z);
    let n = 0;
    const put = (x, y, z, c, b) => {
      if (n >= MAX) return;
      P[n * 3] = x - pos.x; P[n * 3 + 1] = y - pos.y; P[n * 3 + 2] = z - pos.z;
      C[n * 3] = c[0] * b; C[n * 3 + 1] = c[1] * b; C[n * 3 + 2] = c[2] * b;
      n++;
    };
    // the outcrops nearby (bright)
    let outs = 0;
    for (const node of terrain.shown || []) {
      const d = node.rocks;
      if (!d || !d.outs || node.l > NEAR_LEVEL) continue;
      for (let q = 0; q < d.outs.length; q++) {
        const i = d.outs[q];
        if (d.size[i] <= 0) continue;
        const o = i * 16, x = node.ox + d.mat[o + 12], y = node.oy + d.mat[o + 13], z = node.oz + d.mat[o + 14];
        if (Math.hypot(x - pos.x, y - pos.y, z - pos.z) > OUT_RANGE) continue;
        put(x, y, z, LENS_COL[d.rec[i * PER + R_MINERAL]] || [1, 1, 1], 1.0);
        outs++;
      }
    }
    // the veins under the ground (dimmer, deeper ones dimmer still)
    const U = this.under, cr = Math.hypot(pos.x, pos.y, pos.z);
    for (let k = 0; k < U.length; k += 4) {
      const depth = Math.max(0, cr - Math.hypot(U[k], U[k + 1], U[k + 2]) - 1.7);
      put(U[k], U[k + 1], U[k + 2], LENS_COL[U[k + 3]], 0.75 / (1 + depth * 0.12));
    }
    this.stats.outcrops = outs; this.stats.under = U.length / 4;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    // the camera is at the origin: the points are already relative to it
    this.points.position.set(0, 0, 0);
  }
}
