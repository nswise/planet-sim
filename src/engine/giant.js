// The ringed giant in the Watched sky: a dome round the camera, drawn just
// after the look specialist's sky dome and before the ground (which hides it
// wherever land or sea is in front). Everything is worked out per pixel from
// directions, so nothing large sits in float32.
//
// What it shows:
// - the giant's disc (18.9 degrees across) in banded cloud: bruised charcoal,
//   deep ochre and abyssal indigo, drifting with zonal jets;
// - slow cyclonic storm eyes, wound into spirals;
// - faint lightning flickering under the clouds of the night side;
// - its phase, lit by the real sun direction, with the rings' shadow on it and
//   the moon's own small shadow when it falls there;
// - the rings (about 42 degrees across), tilted 12 degrees and rocking, in the
//   giant's shadow where it falls on them, in front of or behind the disc;
// - in a blood-eclipse: the giant's air, lit from behind, as a thin
//   red-amber ring round its black disc.
// Its light on the ground is the look specialist's giantLight (main.js).

import * as THREE from 'three';
import { atmosphere } from './materials.js';
import { GIANT_R, RING_IN, RING_OUT } from './sky.js';
import { MOON_RADIUS_KM } from '../environment.js';

const vert = /* glsl */`
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`;

const frag = /* glsl */`
uniform vec3 uG, uSun, uRingN, uMoonC, uUp;
uniform float uDg, uRin, uRout, uMoonR, uRot, uReal, uDay, uAir, uEcl, uView;
uniform vec4 apD;
varying vec3 vDir;
float h13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), u.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), u.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { s += a * vn(p); p = p * 2.07 + 11.3; a *= 0.5; } return s; }
vec3 rotAbout(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
// the giant's cloud colour at a point n of its unit sphere (giant frame: z = spin axis)
vec3 cloudTops(vec3 n, out float eye) {
  eye = 0.0;
  // storm eyes: wind the cloud round each one
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float la = (fk - 2.0) * 0.38 + 0.11 * sin(fk * 3.7), lo = fk * 1.9 + uRot * (0.12 + 0.05 * fk);
    vec3 c = vec3(cos(la) * cos(lo), cos(la) * sin(lo), sin(la));
    float r = 0.09 + 0.05 * fract(fk * 0.618);
    float d = acos(clamp(dot(n, c), -1.0, 1.0)) / r;
    if (d < 1.0) {
      float w = (1.0 - d) * (1.0 - d);
      n = rotAbout(n, c, sign(la + 0.001) * (5.0 * w + uRot * 0.6 * w));
      eye = max(eye, smoothstep(0.35, 0.0, d));
    }
  }
  float lat = asin(clamp(n.z, -1.0, 1.0));
  float lon = atan(n.y, n.x);
  // zonal jets: each band drifts at its own speed
  float jet = sin(lat * 9.0) * 0.5 + sin(lat * 23.0) * 0.2;
  float lo2 = lon + uRot * jet * 0.08;
  vec3 q = vec3(cos(lo2) * 3.0, sin(lo2) * 3.0, lat * 14.0);
  float warp = fbm(q * vec3(1.0, 1.0, 0.6)) - 0.5;
  float b = lat * 7.0 + warp * 1.3 + 0.35 * sin(lat * 31.0 + warp * 4.0);
  float band = 0.5 + 0.5 * sin(b * 3.14159);
  float band2 = 0.5 + 0.5 * sin(b * 1.7 + 1.3);
  vec3 charcoal = vec3(0.075, 0.068, 0.075), ochre = vec3(0.40, 0.25, 0.085), indigo = vec3(0.055, 0.065, 0.18), pale = vec3(0.47, 0.41, 0.31);
  vec3 col = mix(charcoal, ochre, smoothstep(0.35, 0.85, band));
  col = mix(col, indigo, smoothstep(0.55, 0.95, band2) * 0.8);
  col = mix(col, pale, smoothstep(0.82, 1.0, band) * 0.35 * (0.5 + warp));
  col *= 0.85 + 0.3 * fbm(q * 4.0);
  // eyes: dark indigo cores with an ochre rim
  col = mix(col, mix(ochre * 1.2, indigo * 0.6, smoothstep(0.2, 0.7, eye)), eye * 0.85);
  return col;
}
float ringDensity(float r) {
  float x = (r - uRin) / (uRout - uRin);
  if (x < 0.0 || x > 1.0) return 0.0;
  float d = 0.35 + 0.55 * smoothstep(0.18, 0.3, x) - 0.25 * smoothstep(0.85, 1.0, x);
  d *= 1.0 - 0.85 * (smoothstep(0.60, 0.615, x) - smoothstep(0.655, 0.67, x));   // the great gap
  d *= 0.75 + 0.25 * sin(r * 61.0) * sin(r * 17.0 + 1.0);
  d *= smoothstep(0.0, 0.03, x) * smoothstep(1.0, 0.98, x);
  return clamp(d, 0.0, 1.0);
}
void main() {
  vec3 d = normalize(vDir);
  float cosLim = cos(atan(uRout / uDg) + 0.02);
  float cg = dot(d, uG);
  float rg = asin(1.0 / uDg);
  // the eclipse's red ring of light reaches a little beyond the disc
  if (cg < min(cosLim, cos(rg * 1.15))) discard;
  vec3 Gc = uG * uDg;                          // the giant's centre, in giant radii, from the eye
  vec3 sum = vec3(0.0); float alpha = 0.0;
  // giant frame: z = spin axis (the rings' normal)
  vec3 ez = uRingN, ex = normalize(cross(ez, vec3(0.0, 1.0, 0.0) + vec3(0.3, 0.0, 0.0))), ey = cross(ez, ex);
  // ---- the disc ----
  float b = dot(d, Gc), c = dot(Gc, Gc) - 1.0, disc = b * b - c;
  float tG = 1e9;
  vec3 giantCol = vec3(0.0); float giantA = 0.0;
  if (disc > 0.0) {
    tG = b - sqrt(disc);
    vec3 P = d * tG - Gc, n = normalize(P);
    vec3 ng = vec3(dot(n, ex), dot(n, ey), dot(n, ez));
    float eye;
    vec3 alb = cloudTops(ng, eye);
    float ndl = dot(n, uSun);
    float lit = smoothstep(-0.04, 0.12, ndl) * pow(max(ndl, 0.0) + 0.02, 0.85);
    // shadows on the giant: the rings', the moon's
    float tt = -dot(P, uRingN) / dot(uSun, uRingN);
    if (tt > 0.0) lit *= 1.0 - 0.8 * ringDensity(length(P + uSun * tt));
    vec3 m = uMoonC - Gc - P; float along = dot(m, uSun);
    if (along > 0.0 && length(m - uSun * along) < uMoonR) lit *= 0.04;
    float mu = max(dot(n, -d), 0.0);
    vec3 col = alb * lit * (0.55 + 0.45 * mu) * 3.0;
    // faint lightning under the cloud tops of the night side
    if (ndl < 0.05) {
      vec2 g = vec2(atan(ng.y, ng.x), asin(ng.z)) * vec2(14.0, 18.0);
      vec2 cell = floor(g), f = fract(g) - 0.5;
      float on = step(0.985, h13(vec3(cell, floor(uReal * 5.0 + h13(vec3(cell, 7.0)) * 9.0))));
      col += on * vec3(0.55, 0.65, 1.0) * exp(-dot(f, f) * 9.0) * 0.12 * (1.0 - smoothstep(0.85, 1.0, abs(ng.z)));
    }
    giantCol = col; giantA = 1.0;
  }
  // ---- the rings ----
  vec3 ringCol = vec3(0.0); float ringA = 0.0; float tR = 1e9;
  float dn = dot(d, uRingN);
  if (abs(dn) > 1e-5) {
    tR = dot(Gc, uRingN) / dn;
    if (tR > 0.0) {
      vec3 Q = d * tR - Gc; float rq = length(Q);
      float den = ringDensity(rq);
      if (den > 0.0) {
        // in the giant's shadow?
        float bb = dot(Q, uSun), cc = dot(Q, Q) - 1.0;
        float shade = (bb < 0.0 && bb * bb - cc > 0.0) ? 0.03 : 1.0;
        float sunOn = pow(abs(dot(uSun, uRingN)), 0.4);
        ringCol = vec3(0.50, 0.45, 0.37) * (0.9 + 0.2 * sin(rq * 40.0)) * 3.0 * 0.55 * sunOn * shade;
        ringA = den * 0.88;
      } else tR = 1e9;
    }
  }
  // put them together, nearer one in front
  if (tR < tG) { sum = ringCol * ringA + giantCol * (1.0 - ringA); alpha = ringA + giantA * (1.0 - ringA); }
  else { sum = giantCol + ringCol * ringA * (1.0 - giantA); alpha = giantA + ringA * (1.0 - giantA); }
  // blood-eclipse: sunlight bent through the giant's air, a red-amber ring at its edge
  if (uEcl > 0.0) {
    float rho = acos(clamp(cg, -1.0, 1.0)) / rg;
    float halo = exp(-pow((rho - 1.0) / 0.025, 2.0)) + 0.35 * exp(-max(rho - 1.0, 0.0) / 0.06) * step(1.0, rho);
    sum += vec3(1.0, 0.32, 0.07) * halo * uEcl * 1.6;
    alpha = max(alpha, min(1.0, halo * uEcl));
  }
  // through our own air: dimmed and veiled by the daylit sky in front
  float el = dot(d, uUp);
  float T = mix(1.0, exp(-0.18 / max(el + 0.03, 0.02)), uAir);
  sum *= T;
  alpha *= 1.0 - 0.8 * uDay * uAir;
  // the camera: the eye adapts less to this bright, small thing than to the whole night
  sum *= pow(max(apD.x, 1e-3), 0.3) * uView;
  float l = dot(sum, vec3(0.2126, 0.7152, 0.0722));
  sum = mix(vec3(l), sum, 0.85);
  vec3 k = max(sum - 0.75, 0.0);
  sum = min(sum, 0.75) + k / (1.0 + k * 1.6);
  gl_FragColor = vec4(sum, alpha);
  #include <colorspace_fragment>
}`;

export class Giant {
  constructor(scene) {
    this.u = {
      uG: { value: new THREE.Vector3(1, 0, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uRingN: { value: new THREE.Vector3(0, 1, 0) },
      uMoonC: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) },
      uDg: { value: 6.1 }, uRin: { value: RING_IN / GIANT_R }, uRout: { value: RING_OUT / GIANT_R }, uMoonR: { value: (MOON_RADIUS_KM * 1000) / GIANT_R },
      uRot: { value: 0 }, uReal: { value: 0 }, uDay: { value: 0 }, uAir: { value: 1 }, uEcl: { value: 0 }, uView: { value: 1 },
      apD: { value: atmosphere.d || new Float32Array([1, 0, 0, 0]) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide,
      transparent: false, depthWrite: false, depthTest: false, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1e5, 64, 32), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -999;
    scene.add(this.mesh);
  }
  // s: the sky state from the hook (directions in the moon frame, which is the scene's frame)
  update(s) {
    const u = this.u;
    u.uG.value.fromArray(s.giant); u.uSun.value.fromArray(s.sun); u.uRingN.value.fromArray(s.ring.n);
    u.uDg.value = s.giantDist / GIANT_R;
    u.uMoonC.value.set(-s.pos.x, -s.pos.y, -s.pos.z).multiplyScalar(1 / GIANT_R);
    u.uUp.value.copy(s.up);
    u.uRot.value = s.t * 0.6;          // the giant turns in about 10 h; its bands and storms drift
    u.uReal.value = s.realT % 1000;
    u.uDay.value = s.day; u.uAir.value = s.air; u.uEcl.value = s.eclipse * s.watched;
    this.mesh.visible = s.giantVisible;
  }
}
