// Ringfall (LORE.md section 5): Ossuar's bones falling on Talveno. Meteors
// streak across the sky away from a point on the rings, now and then on any
// dark night, often in aurora storms, and in a shower during the Wink
// (giantlook.js ringfallRate, meteorAt). Each one is a thin tapering streak
// of light, at most 16 at once, drawn after the aurora and depth-tested
// against the ground (hills hide them).
//
// THE HOOK for later code (real impacts, craters, star-iron finds):
//   onRingfall(fn)  -> fn(event) for every meteor as it starts; returns an unsubscribe function
//   ringfallRecent  -> the last 30 events, newest last (also window.__ringfall())
// event = { type: 'ringfall', t (game hours), realT (s), radiant: [x, y, z] (moon frame,
//   unit, from the observer), reachesGround, impact: { lat, lon } | null, massKg, odd }
// About 6% "reach the ground"; nothing acts on that yet.
// Cost: a handful of hashes a frame and at most 64 vertices rewritten.

import * as THREE from 'three';
import { atmosphere } from './materials.js';
import { hashString } from '../noise.js';
import { GIANT_R, RING_IN, RING_OUT } from './sky.js';
import { giantFrame, ringfallRate, meteorAt, meteorPath } from './giantlook.js';

const MAX = 16;
const listeners = new Set();
export const ringfallRecent = [];
export function onRingfall(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(ev) {
  ringfallRecent.push(ev); if (ringfallRecent.length > 30) ringfallRecent.shift();
  for (const fn of listeners) { try { fn(ev); } catch (e) { console.error(e); } }
}

const vert = /* glsl */`
attribute vec2 aTS;          // along (0 tail .. 1 head), across (-1 .. 1)
attribute vec4 aCol;         // colour, brightness
varying vec2 vTS;
varying vec4 vCol;
void main() {
  vTS = aTS; vCol = aCol;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // PERF hook (renderpipe.js): at the far plane, which is z = 0 in the reversed depth buffer
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = 0.0;
#else
  gl_Position.z = gl_Position.w * 0.9999;
#endif
}`;
const frag = /* glsl */`
uniform vec4 apD;
varying vec2 vTS;
varying vec4 vCol;
void main() {
  float a = exp(-vTS.y * vTS.y * 3.0) * pow(vTS.x, 1.6) * vCol.a;
  vec3 c = vCol.rgb * a * pow(max(apD.x, 1e-3), 0.4);
  vec3 k = max(c - 0.75, 0.0);
  c = min(c, 0.75) + k / (1.0 + k * 1.6);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const IRON = [1.0, 0.82, 0.58], ODD = [0.62, 0.42, 0.55];
const D = 5e4;   // the streaks are drawn this far out (m); the camera is at the origin

export class Ringfall {
  constructor(scene, seed = 'Talveno') {
    this.seedN = hashString(seed + ':ringfall') % 1000003;
    this.active = [];
    this.lastSec = null;
    this.pos = new Float32Array(MAX * 4 * 3);
    this.ts = new Float32Array(MAX * 4 * 2);
    this.col = new Float32Array(MAX * 4 * 4);
    const idx = [];
    for (let i = 0; i < MAX; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTS', new THREE.BufferAttribute(this.ts, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      uniforms: { apD: { value: atmosphere.d || new Float32Array([1, 0, 0, 0]) } }, vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, depthTest: true, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.visible = false;
    scene.add(this.mesh);
    if (typeof window !== 'undefined') window.__ringfall = () => ringfallRecent.slice();
  }
  // where on the sky a point of the rings is (moon frame unit vector, from the observer)
  radiant(s, m) {
    const { ex, ey } = giantFrame(s.ring.n);
    const k = s.giantDist / GIANT_R, rr = (RING_IN + m.ringX * (RING_OUT - RING_IN)) / GIANT_R;
    const c = Math.cos(m.ringPhi), sn = Math.sin(m.ringPhi);
    const x = s.giant[0] * k + rr * (c * ex[0] + sn * ey[0]);
    const y = s.giant[1] * k + rr * (c * ex[1] + sn * ey[1]);
    const z = s.giant[2] * k + rr * (c * ex[2] + sn * ey[2]);
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  }
  // s: the sky state; vis: how dark the sky is (Starfield.vis)
  update(s, vis) {
    const now = s.realT, sec = Math.floor(now);
    if (this.lastSec === null || sec - this.lastSec > 5) this.lastSec = sec - 1;   // first frame, or a long pause
    const rate = ringfallRate(s.aurora || 0, s.eclipse * s.watched);
    for (let k = this.lastSec + 1; k <= sec; k++) {
      const m = meteorAt(this.seedN, k, rate);
      if (!m) continue;
      m.R = this.radiant(s, m);
      if (this.active.length < MAX) this.active.push(m);
      emit({ type: 'ringfall', t: s.t, realT: m.t0, radiant: m.R, reachesGround: m.reachesGround, impact: m.impact, massKg: m.massKg, odd: m.odd });
    }
    this.lastSec = sec;
    this.active = this.active.filter((m) => now - m.t0 <= m.dur);
    const pos = this.pos, ts = this.ts, col = this.col;
    let n = 0;
    for (const m of this.active) {
      const p = meteorPath(m, now - m.t0);
      if (!p.alive) continue;
      // a great circle from the radiant R along direction u (psi round R)
      const R = m.R;
      let t1 = [R[1] * 0 - R[2] * 1, R[2] * 0 - R[0] * 0, R[0] * 1 - R[1] * 0];      // R x (0,0,1)
      let l = Math.hypot(t1[0], t1[1], t1[2]);
      if (l < 1e-3) { t1 = [0, -R[2], R[1]]; l = Math.hypot(t1[0], t1[1], t1[2]); }
      t1 = [t1[0] / l, t1[1] / l, t1[2] / l];
      const t2 = [R[1] * t1[2] - R[2] * t1[1], R[2] * t1[0] - R[0] * t1[2], R[0] * t1[1] - R[1] * t1[0]];
      const cu = Math.cos(m.psi), su = Math.sin(m.psi);
      const u = [cu * t1[0] + su * t2[0], cu * t1[1] + su * t2[1], cu * t1[2] + su * t2[2]];
      const w = [R[1] * u[2] - R[2] * u[1], R[2] * u[0] - R[0] * u[2], R[0] * u[1] - R[1] * u[0]];
      const ends = [[p.tail, 0.0004], [p.head, 0.0013]];
      const c = m.odd ? ODD : IRON, b = p.glow * (0.15 + 0.85 * vis);
      for (let e = 0; e < 2; e++) {
        const [a, hw] = ends[e], ca = Math.cos(a), sa = Math.sin(a);
        const dx = R[0] * ca + u[0] * sa, dy = R[1] * ca + u[1] * sa, dz = R[2] * ca + u[2] * sa;
        for (let side = 0; side < 2; side++) {
          const sg = side ? 1 : -1, v = n * 4 + e * 2 + side;
          pos[v * 3] = (dx + w[0] * hw * sg) * D; pos[v * 3 + 1] = (dy + w[1] * hw * sg) * D; pos[v * 3 + 2] = (dz + w[2] * hw * sg) * D;
          ts[v * 2] = e; ts[v * 2 + 1] = sg;
          col[v * 4] = c[0]; col[v * 4 + 1] = c[1]; col[v * 4 + 2] = c[2]; col[v * 4 + 3] = b * 1.4;
        }
      }
      n++;
    }
    this.geo.setDrawRange(0, n * 6);
    if (n) {
      this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aTS.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true;
    }
    this.mesh.visible = n > 0 && !(atmosphere.b && atmosphere.b[3] === 0 && atmosphere.a && atmosphere.a[3] < 0);
  }
}
