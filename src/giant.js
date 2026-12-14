// The gas giant our world circles, with its rings.
//
// The world is a moon of the giant and, like most large moons, it is tidally
// locked: one face always looks at the giant, so from there the giant hangs
// still in the sky while the sun goes round once a day. From the far face it
// is never seen. Because the moon's orbit runs close to the giant's equator,
// the rings are seen almost edge-on, as a narrow bright ellipse.
//
// What follows from that:
// - Phases: the giant is full at midnight on the near face and new at noon.
// - Eclipses: around the equinoxes the sun passes behind the giant at noon
//   and the whole moon goes dark for a while. The rest of the year the sun
//   passes above or below it.
// - Giantshine: at night the lit giant throws a soft warm light on the near
//   face, the way a full moon lights the Earth, only far brighter.

import * as THREE from 'three';
import { ORBIT_GIANT_RADII } from './environment.js';

const DIST = 1800;        // scene units from the moon's centre
const RADIUS = DIST / ORBIT_GIANT_RADII; // 10.4 degrees wide in the sky
const RING_IN = 1.3, RING_OUT = 2.35;
const RING_TILT = 0.12;   // the moon's orbit is tipped 7 degrees to the rings

const NOISE = /* glsl */ `
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
}
float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n1(p); p *= 2.07; a *= 0.5; } return s; }
`;

export class GasGiant {
  constructor(group) {
    // Fixed in the moon's frame: on the equator at longitude 0.
    this.dir = new THREE.Vector3(1, 0, 0);
    this.angR = Math.asin(RADIUS / DIST);
    this.root = new THREE.Group();
    this.root.position.copy(this.dir).multiplyScalar(DIST);
    // pole of the giant (and of its rings), leaned a little toward us
    this.pole = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), RING_TILT);
    this.root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.pole);
    group.add(this.root);

    this.uniforms = {
      uSun: { value: new THREE.Vector3(1, 0, 0) },
      uSkyCol: { value: new THREE.Color(0, 0, 0) },
      uHaze: { value: 0 },
      uCenter: { value: this.root.position.clone() },
      uRadius: { value: RADIUS },
      uPole: { value: this.pole.clone() },
    };

    // the banded body
    this.body = new THREE.Mesh(
      new THREE.SphereGeometry(RADIUS, 96, 64),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        fog: false,
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vL; varying vec3 vW;
          void main() {
            vL = normalize(position);
            vN = normalize(mat3(modelMatrix) * normal);
            vW = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uSun; uniform vec3 uSkyCol; uniform float uHaze;
          uniform vec3 uCenter; uniform float uRadius; uniform vec3 uPole;
          varying vec3 vN; varying vec3 vL; varying vec3 vW;
          ${NOISE}
          void main() {
            float lat = asin(clamp(vL.y, -1.0, 1.0));
            float lon = atan(vL.z, vL.x);
            // bands, stirred by turbulence that grows near band edges
            float warp = fb(vec2(lon * 3.0, lat * 18.0)) - 0.5;
            float b = lat * 9.0 + warp * 0.9 + sin(lon * 2.0 + lat * 30.0) * 0.05;
            float band = 0.5 + 0.5 * sin(b * 3.1);
            float fine = fb(vec2(lon * 1.5, b * 4.0));
            vec3 cream = vec3(0.93, 0.85, 0.66), tan = vec3(0.78, 0.6, 0.38), dusk = vec3(0.6, 0.46, 0.33);
            vec3 col = mix(tan, cream, band);
            col = mix(col, dusk, smoothstep(0.55, 0.8, fine) * 0.5);
            col *= mix(0.85, 1.0, smoothstep(1.3, 0.6, abs(lat))); // greyer, darker poles
            col = mix(col, vec3(0.55, 0.6, 0.66), smoothstep(1.05, 1.45, abs(lat)) * 0.5);
            // sunlight, with a soft edge to the night side
            float l = dot(normalize(vN), uSun);
            float lit = smoothstep(-0.05, 0.25, l) * (0.35 + 0.65 * max(l, 0.0));
            // shadow of the rings on the body
            float t = -dot(vW - uCenter, uPole) / dot(uSun, uPole);
            if (t > 0.0) {
              float rr = length(vW + uSun * t - uCenter) / uRadius;
              if (rr > ${RING_IN.toFixed(2)} && rr < ${RING_OUT.toFixed(2)}) lit *= 0.45;
            }
            vec3 c = col * lit * 1.05;
            // seen through our own daytime sky, the giant is washed with blue
            c = mix(c, uSkyCol, uHaze);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.root.add(this.body);

    // the rings
    const rg = new THREE.RingGeometry(RADIUS * RING_IN, RADIUS * RING_OUT, 256, 1);
    rg.rotateX(-Math.PI / 2); // lie in the giant's equator
    this.rings = new THREE.Mesh(
      rg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        vertexShader: /* glsl */ `
          varying vec3 vW;
          void main() {
            vW = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uSun; uniform vec3 uSkyCol; uniform float uHaze;
          uniform vec3 uCenter; uniform float uRadius;
          varying vec3 vW;
          ${NOISE}
          void main() {
            vec3 d = vW - uCenter;
            float r = length(d) / uRadius;
            float x = (r - ${RING_IN.toFixed(2)}) / ${(RING_OUT - RING_IN).toFixed(2)};
            float a = 0.35 + 0.55 * fb(vec2(x * 60.0, 0.5)) ;
            a *= smoothstep(0.0, 0.06, x) * smoothstep(1.0, 0.9, x);
            a *= 1.0 - 0.92 * smoothstep(0.012, 0.0, abs(x - 0.62)); // a wide gap
            a *= mix(0.55, 1.0, smoothstep(0.1, 0.45, x));           // faint inner ring
            // the giant's shadow falls across the rings
            float tc = dot(-d, uSun);
            vec3 closest = d + uSun * tc;
            float shadow = (tc > 0.0 && length(closest) < uRadius) ? 0.08 : 1.0;
            vec3 col = mix(vec3(0.72, 0.66, 0.56), vec3(0.9, 0.86, 0.78), fb(vec2(x * 23.0, 3.0)));
            vec3 c = col * shadow * 0.95;
            c = mix(c, uSkyCol, uHaze);
            gl_FragColor = vec4(c, clamp(a, 0.0, 0.9));
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.rings.renderOrder = 1;
    this.root.add(this.rings);

    // light reflected from the giant onto the near face of the moon
    this.shine = new THREE.DirectionalLight(0xffdcae, 0);
    this.shine.position.copy(this.dir).multiplyScalar(200);
    group.add(this.shine, this.shine.target);

    this.eclipse = 0;
    this.phase = 0;
  }

  // sunDir: unit vector toward the sun. haze, skyCol: how much our own sky
  // shows in front of the giant (walking by day).
  update(sunDir, haze = 0, skyCol = null) {
    const U = this.uniforms;
    U.uSun.value.copy(sunDir);
    U.uHaze.value = haze;
    if (skyCol) U.uSkyCol.value.copy(skyCol);
    // eclipse: how much of the sun's disc is behind the giant
    const sep = Math.acos(THREE.MathUtils.clamp(sunDir.dot(this.dir), -1, 1));
    const sunR = 0.012;
    this.eclipse = THREE.MathUtils.smoothstep(this.angR + sunR - sep, 0, 2 * sunR);
    // lit fraction of the giant seen from here: full when the sun is behind us
    this.phase = (1 - sunDir.dot(this.dir)) / 2;
    this.shine.intensity = 0.18 * this.phase * this.phase;
  }
}
