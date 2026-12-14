// Sun, light, stars, the glow of the atmosphere, and the cloud layer.

import * as THREE from 'three';
import { makeGlowTexture } from './physics.js';

const NOISE_GLSL = /* glsl */ `
float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return s;
}
`;

export class Sky {
  constructor(group, world, weather) {
    const R = world.R;
    this.world = world;

    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    const ext = R + world.maxH + 2;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.near = 1; sc.far = R * 8;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.35;
    group.add(this.sun, this.sun.target);
    this.ambient = new THREE.AmbientLight(0x6878a8, 0.32);
    group.add(this.ambient);

    // stars
    const n = 3000, sp = new Float32Array(n * 3), scol = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2200);
      sp.set([v.x, v.y, v.z], i * 3);
      const b = 0.4 + Math.random() * 0.6, warm = Math.random();
      scol.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1 - warm * 0.2)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(scol, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, fog: false }));
    group.add(this.stars);

    // sun disc
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0xfff0c8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
    }));
    this.sunSprite.scale.setScalar(364); // at 2100 units: behind the giant, before the stars
    group.add(this.sunSprite);

    this.uniforms = {
      uSun: { value: new THREE.Vector3(1, 0, 0) },
      uWeather: { value: weather.tex },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uOpacity: { value: 1 },
      uSunPower: { value: 1 },
    };

    // clouds
    const cloudR = weather.cloudR;
    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(cloudR, 160, 96),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide, // seen from below when walking
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uWeather; uniform vec3 uSun; uniform float uTime; uniform float uFlash; uniform float uOpacity; uniform float uSunPower;
          varying vec3 vDir;
          ${NOISE_GLSL}
          void main() {
            vec3 n = normalize(vDir);
            vec2 uv = vec2(atan(n.z, n.x) * 0.15915494 + 0.5, asin(clamp(n.y, -1.0, 1.0)) * 0.31830989 + 0.5);
            vec4 w = texture2D(uWeather, uv);
            float d = fbm3(n * 7.0 + vec3(uTime * 0.03, 0.0, uTime * 0.02));
            float d2 = fbm3(n * 21.0 - vec3(0.0, uTime * 0.05, 0.0));
            float dens = w.r * 1.25 - (1.0 - d) * 0.75 + (d2 - 0.5) * 0.3;
            float a = smoothstep(0.0, 0.35, dens);
            if (a < 0.01) discard;
            float sd = dot(n, uSun);
            float light = smoothstep(-0.2, 0.25, sd) * uSunPower;
            vec3 day = mix(vec3(1.0), vec3(0.42, 0.44, 0.5), clamp(w.g * 2.5, 0.0, 0.75));
            vec3 col = mix(vec3(0.03, 0.035, 0.06), day, light);
            float tw = (1.0 - smoothstep(0.0, 0.3, abs(sd - 0.05))) * uSunPower;
            col = mix(col, col * vec3(1.0, 0.62, 0.42), tw * 0.75);
            col += uFlash * vec3(0.7, 0.75, 0.9) * w.g * 2.0;
            gl_FragColor = vec4(col, a * 0.92 * uOpacity);
          }`,
      }),
    );
    this.clouds.renderOrder = 2;
    group.add(this.clouds);

    // atmosphere: glow around the edge of the planet
    const atmoMat = (side, strength, power) => new THREE.ShaderMaterial({
      uniforms: { uSun: this.uniforms.uSun, uSunPower: this.uniforms.uSunPower },
      side, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vNV; varying vec3 vNW;
        void main() {
          vNV = normalize(normalMatrix * normal);
          vNW = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform float uSunPower; varying vec3 vNV; varying vec3 vNW;
        void main() {
          float facing = ${side === THREE.BackSide ? '-vNV.z' : '1.0 - vNV.z'};
          float i = pow(clamp(facing, 0.0, 1.0), ${power.toFixed(1)}) * ${strength.toFixed(2)};
          float s = dot(vNW, uSun);
          float day = smoothstep(-0.35, 0.25, s) * uSunPower;
          vec3 blue = vec3(0.32, 0.58, 1.0);
          vec3 dusk = vec3(1.0, 0.5, 0.25);
          vec3 col = mix(blue, dusk, (1.0 - smoothstep(0.0, 0.35, abs(s - 0.02))) * 0.8);
          gl_FragColor = vec4(col * i * day, 1.0);
        }`,
    });
    const atmoR = (R + world.maxH) * 1.16;
    this.atmoOuter = new THREE.Mesh(new THREE.SphereGeometry(atmoR, 96, 64), atmoMat(THREE.BackSide, 1.6, 2.2));
    this.atmoInner = new THREE.Mesh(new THREE.SphereGeometry(cloudR + 0.6, 96, 64), atmoMat(THREE.FrontSide, 0.55, 3.0));
    this.atmoOuter.renderOrder = 3; this.atmoInner.renderOrder = 3;
    group.add(this.atmoOuter, this.atmoInner);

    this.sunDir = new THREE.Vector3(1, 0, 0);
  }

  update(sunDir, time, flash, showClouds, sunPower = 1) {
    const R = this.world.R;
    this.sunDir.copy(sunDir);
    this.uniforms.uSun.value.copy(sunDir);
    this.uniforms.uTime.value = time;
    this.uniforms.uFlash.value = flash;
    this.uniforms.uSunPower.value = sunPower;
    this.sun.intensity = 3.0 * sunPower;
    this.sun.position.copy(sunDir).multiplyScalar(R * 3);
    this.sunSprite.position.copy(sunDir).multiplyScalar(2100);
    this.ambient.intensity = 0.32 + flash * 0.9;
    this.clouds.visible = showClouds;
  }
}
