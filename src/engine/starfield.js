// The stars: about 5,000 points round the camera, the naked-eye sky of a
// world with no star charts of its own (giantlook.js makeStars). They turn
// with the moon, once a sidereal rotation (ORBIT_HOURS, 59.9 h), not once a
// solar day. They show on dark nights, best on the Far Side; giantshine
// washes out the faint ones on Watched nights; they come out in the Wink and
// in space; never by day or under water. Low down they dim (more air) and
// twinkle. Drawn between the sky dome (-1000) and the giant (-999), so the
// giant's disc and rings hide them and the ground covers them.
// Cost: one draw of 5,000 points; on the main thread only a few uniforms a frame.

import * as THREE from 'three';
import { atmosphere } from './materials.js';
import { ORBIT_HOURS } from '../environment.js';
import { makeStars, starVisibility } from './giantlook.js';

const vert = /* glsl */`
attribute float aMag;
attribute float aTint;
uniform vec3 uUp;
uniform float uVis, uAir, uReal, uPx;
uniform vec4 apD;
varying vec3 vCol;
void main() {
  vec3 dW = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  float el = dot(dW, uUp);
  float flux = pow(10.0, -0.4 * aMag);
  float ext = mix(1.0, exp(-0.25 / max(el + 0.03, 0.02)), uAir);          // air mass near the horizon
  float tw = 1.0 + 0.35 * uAir * (1.0 - smoothstep(0.0, 0.5, el)) * sin(uReal * (9.0 + 7.0 * fract(aTint * 13.7 + aMag)) + aMag * 41.0);
  float bri = flux * ext * tw * uVis * sqrt(max(apD.x, 1e-3)) * 0.5;
  vec3 white = vec3(1.0), blue = vec3(0.72, 0.82, 1.0), orange = vec3(1.0, 0.78, 0.55);
  vCol = (aTint < 0.0 ? mix(white, blue, -aTint) : mix(white, orange, aTint)) * min(bri, 3.0);
  gl_PointSize = uPx * clamp(1.3 + 1.4 * sqrt(flux), 1.3, 4.5);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.9999;
  if (bri < 0.0008 || el < -0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);  // too faint, or below the horizon
}`;
const frag = /* glsl */`
varying vec3 vCol;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = exp(-dot(p, p) * 14.0);
  gl_FragColor = vec4(vCol, a);
  #include <colorspace_fragment>
}`;

export class Starfield {
  constructor(scene, seed = 'Talveno', n = 5000) {
    const S = makeStars(n, seed);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) pos[i] = S.dir[i] * 9e4;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aMag', new THREE.BufferAttribute(S.mag, 1));
    g.setAttribute('aTint', new THREE.BufferAttribute(S.tint, 1));
    this.u = {
      uUp: { value: new THREE.Vector3(0, 1, 0) }, uVis: { value: 0 }, uAir: { value: 1 }, uReal: { value: 0 },
      uPx: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
      apD: { value: atmosphere.d || new Float32Array([1, 0, 0, 0]) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: vert, fragmentShader: frag,
      transparent: false, depthWrite: false, depthTest: false, fog: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = -999.5;
    scene.add(this.points);
    this.vis = 0;
  }
  // s: the sky state (weatherhook.js skyState)
  update(s) {
    const under = atmosphere.b && atmosphere.b[3] === 0 && atmosphere.a && atmosphere.a[3] < 0;
    const giantSky = s.phase * s.phase * s.watched;
    this.vis = starVisibility(s.day, s.air, giantSky, s.eclipse * s.watched, under);
    const u = this.u;
    u.uVis.value = this.vis; u.uAir.value = s.air; u.uUp.value.copy(s.up); u.uReal.value = s.realT % 1000;
    // the sky turns once per sidereal rotation, in the same sense as the sun (sky.js sunDir)
    this.points.rotation.y = 2 * Math.PI * ((s.t / ORBIT_HOURS) % 1);
    this.points.visible = this.vis > 0.003;
  }
}
