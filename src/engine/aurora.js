// Auroras over the Watched Hemisphere. The moon ploughs through the ringed
// giant's magnetic field and plasma; charged particles rain into its upper air
// on the giant-facing side, often, in pulsing, fizzing curtains:
// sodium-amber low down (about 100-130 km), sickly crimson-violet above
// (150-300 km).
//
// Drawn as a dome round the camera: each pixel marches through the glowing
// shell (90-320 km up), so the curtains stand upright, lean in perspective,
// and are seen from below, from the side and from orbit. Near the ground the
// dome is depth-tested against the terrain (mountains hide it); from above
// the shell it is drawn over the moon and stops at the moon's sphere.
//
// activity(t) and intensityAt(dir, t) are plain functions, also used by the
// HUD and sampleLocalEnvironment(), so the drawing and the queries agree.

import * as THREE from 'three';
import { atmosphere } from './materials.js';
import { hashString } from '../noise.js';

const fr = (x) => x - Math.floor(x);
function h1(n, s) { return fr(Math.sin(n * 127.1 + s * 311.7) * 43758.5453); }
function noise1(x, s) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return h1(i, s) * (1 - u) + h1(i + 1, s) * u; }
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// How stormy the giant's magnetosphere is at game time t (hours), 0..1:
// quiet spells, long active nights, sudden sub-storms. Frequent by design.
export function activity(t, seed = 'Talveno') {
  const s = ((hashString(seed + ':aurora') >>> 0) % 1000) / 7.3;
  const slow = noise1(t / 7, s), mid = noise1(t / 1.6, s + 3), sub = noise1(t / 0.35, s + 7);
  return clamp(0.25 + (slow - 0.35) * 1.3 + (mid - 0.5) * 0.5 + Math.max(0, sub - 0.6) * 1.6, 0, 1);
}
// How much aurora glows over a direction from the moon's centre (unit x, y, z):
// strongest under the giant, fading toward the Far Side; only seen by night
// or in an eclipse (sunUp: the sine of the sun's height there).
export function intensityAt(x, y, z, t, sunUp, eclipse, seed) {
  const watched = sstep(-0.2, 0.35, x);
  const dark = Math.max(sstep(0.1, -0.15, sunUp), eclipse);
  return activity(t, seed) * watched * dark;
}

const vert = /* glsl */`
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // PERF hook (renderpipe.js): at the far plane, which is z = 0 in the reversed depth buffer
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = 0.0;
#else
  gl_Position.z = gl_Position.w * 0.9999;
#endif
}`;
const frag = /* glsl */`
uniform vec3 uCam, uSun;
uniform float uR, uAct, uReal, uGame, uEcl, uSeed;
uniform vec4 apD;
varying vec3 vDir;
float h13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), u.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), u.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
vec2 sph(vec3 C, vec3 d, float r) { float b = dot(C, d), c = dot(C, C) - r * r, D = b * b - c; if (D < 0.0) return vec2(1e9, -1e9); D = sqrt(D); return vec2(-b - D, -b + D); }
void main() {
  vec3 d = normalize(vDir);
  float lo = uR + 90.0, hi = uR + 320.0;
  vec2 sh = sph(uCam, d, hi);
  if (sh.y <= 0.0) discard;
  float t0 = max(sh.x, 0.0), t1 = sh.y;
  vec2 sl = sph(uCam, d, lo);
  float camH = length(uCam);
  if (camH < lo) { t0 = max(sl.y, 0.0); }                 // from below: start where the ray enters the shell
  else if (sl.x > 0.0 && sl.x < 1e8) { t1 = min(t1, sl.x); }   // from above: stop at the shell's floor
  vec2 sg = sph(uCam, d, uR);
  if (sg.x > 0.0 && sg.x < 1e8) t1 = min(t1, sg.x);      // the moon itself is in the way
  t1 = min(t1, t0 + 2400.0);
  if (t1 <= t0) discard;
  const int NS = 14;
  float dt = (t1 - t0) / float(NS);
  float j = h13(vec3(gl_FragCoord.xy, uReal));
  vec3 acc = vec3(0.0);
  for (int k = 0; k < NS; k++) {
    float tt = t0 + (float(k) + j) * dt;
    vec3 P = uCam + d * tt;
    float r = length(P), a = r - uR;
    vec3 q = P / r;
    float watched = smoothstep(-0.2, 0.35, q.x);
    float dark = max(smoothstep(0.1, -0.15, dot(q, uSun)), uEcl);
    float w = watched * dark;
    if (w < 0.01) continue;
    // curtains: folded sheets that follow the contours of a slowly turning field
    vec3 qq = q * 2.6 + vec3(0.0, 0.0, uGame * 0.08 + uSeed);
    float f = vn(qq) + 0.5 * vn(qq * 2.3 + 5.1) + 0.15 * vn(q * 21.0 + uReal * 0.05);
    float sheet = fract(f * 5.0 + uGame * 0.02);
    float cur = exp(-pow((sheet - 0.5) / 0.07, 2.0));
    // rays: fine vertical striations, and the fizz of flickering patches
    float rays = 0.45 + 0.55 * vn(vec3(q * 900.0) + vec3(0.0, 0.0, uReal * 0.6));
    float fizz = 0.6 + 0.8 * vn(vec3(q * 140.0) + vec3(uReal * 3.0, 0.0, 0.0));
    float pulse = 0.55 + 0.45 * sin(uReal * (1.3 + 0.9 * vn(q * 7.0)) + 6.2831 * vn(q * 4.0 + 3.0));
    float low = exp(-pow((a - 112.0) / 16.0, 2.0)) * smoothstep(92.0, 100.0, a);
    float high = exp(-pow((a - 200.0) / 55.0, 2.0)) * smoothstep(110.0, 160.0, a);
    vec3 amber = vec3(1.0, 0.52, 0.1), crimson = vec3(0.6, 0.05, 0.3), violet = vec3(0.38, 0.08, 0.62);
    vec3 col = amber * low * 1.4 + mix(crimson, violet, smoothstep(170.0, 280.0, a)) * high;
    acc += col * cur * rays * fizz * pulse * w;
  }
  vec3 c = acc * dt * uAct * 0.00008;
  c *= apD.x;
  vec3 k = max(c - 0.75, 0.0);
  c = min(c, 0.75) + k / (1.0 + k * 1.6);
  gl_FragColor = vec4(c, 0.0);
  #include <colorspace_fragment>
}`;

export class Aurora {
  constructor(scene, seed) {
    this.seed = seed;
    this.u = {
      uCam: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(1, 0, 0) },
      uR: { value: 3390 }, uAct: { value: 0 }, uReal: { value: 0 }, uGame: { value: 0 }, uEcl: { value: 0 },
      uSeed: { value: ((hashString(seed + ':aur') >>> 0) % 997) / 13.0 },
      apD: { value: atmosphere.d || new Float32Array([1, 0, 0, 0]) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide,
      transparent: true, depthWrite: false, depthTest: true, fog: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1e5, 48, 24), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
  }
  // s: the sky state; camR: metres from the moon's centre; R: the moon's radius (m)
  update(s, R) {
    const u = this.u;
    u.uCam.value.set(s.pos.x / 1000, s.pos.y / 1000, s.pos.z / 1000);
    u.uR.value = R / 1000;
    u.uSun.value.fromArray(s.sun);
    u.uAct.value = activity(s.t, this.seed);
    u.uReal.value = s.realT % 1000;
    u.uGame.value = s.t % 1000;
    u.uEcl.value = s.eclipse;
    const camH = Math.hypot(s.pos.x, s.pos.y, s.pos.z) - R;
    this.mesh.material.depthTest = camH < 60e3;      // above the glow, draw it over the moon
    // nothing to draw: no activity, or a Watched day / the Far Side with no aurora in view
    this.mesh.visible = u.uAct.value > 0.02 && (s.watched > 0.01 || camH > 60e3) && (s.day < 0.9 || s.eclipse > 0.1 || camH > 60e3);
  }
}
