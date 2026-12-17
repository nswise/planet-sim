// Live geothermal steam plumes, erupting geysers, and hot-spring / fumarole mist.
// Uses the exact same deterministic HOT_C = 2400 m cellFeature grid as
// landforms/dry-thermal.js so steam rises from the real sinter cones, travertine
// pools, and sulphur fumarole pits anywhere on the full sphere.

import * as THREE from 'three';
import { RM, clamp, smooth } from './landforms/dry-util.js';
import { findThermalVents, geyserEruption } from './geysermath.js';
export { findThermalVents, geyserEruption };

const MAX_P = 320;

export class GeothermalPlumes {
  constructor(scene) {
    this.scene = scene;
    this.emitters = [];
    this.lastScan = new THREE.Vector3(1e12, 0, 0);
    this.lastMap = null;
    this.activeCount = 0;

    // Particle pool (world planet-centred positions stored in Float64 so floating-origin is exact)
    this.px = new Float64Array(MAX_P);
    this.py = new Float64Array(MAX_P);
    this.pz = new Float64Array(MAX_P);
    this.vx = new Float32Array(MAX_P);
    this.vy = new Float32Array(MAX_P);
    this.vz = new Float32Array(MAX_P);
    this.age = new Float32Array(MAX_P);
    this.life = new Float32Array(MAX_P);
    this.baseSize = new Float32Array(MAX_P);
    this.grow = new Float32Array(MAX_P);
    this.kind = new Uint8Array(MAX_P); // 0 spring, 1 geyser jet, 2 fumarole sulphur

    this.posArr = new Float32Array(MAX_P * 3);
    this.sizeArr = new Float32Array(MAX_P);
    this.alphaArr = new Float32Array(MAX_P);
    this.tintArr = new Float32Array(MAX_P);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArr, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(this.tintArr, 1));

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uLight: { value: new THREE.Color(0xdce6f2) },
        uScale: { value: 600 },
      },
      vertexShader: /* glsl */`
        attribute float aSize;
        attribute float aAlpha;
        attribute float aTint;
        uniform float uScale;
        varying float vAlpha;
        varying float vTint;
        void main() {
          vAlpha = aAlpha;
          vTint = aTint;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = max(1.0, -mv.z);
          gl_PointSize = clamp(aSize * uScale / d, 0.0, 220.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uLight;
        varying float vAlpha;
        varying float vTint;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 c = gl_PointCoord - 0.5;
          float r2 = dot(c, c);
          if (r2 > 0.25) discard;
          float soft = pow(1.0 - r2 * 4.0, 1.8);
          vec3 steam = mix(vec3(0.92, 0.96, 1.0), vec3(0.95, 0.93, 0.72), vTint);
          gl_FragColor = vec4(steam * uLight, soft * vAlpha);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Points(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    this.cursor = 0;
    this.spawnAcc = 0;
  }

  spawn(x, y, z, vx, vy, vz, life, size0, grow, kind) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_P;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0.001; this.life[i] = life;
    this.baseSize[i] = size0; this.grow[i] = grow;
    this.kind[i] = kind;
  }

  update(ctx) {
    const { map, seed, pos, U, N, E, dt, realT, alt, windU, windV, sunCol, lightF, geothermalC, vent, heightFn, viewportH } = ctx;
    if (!map || alt > 3500) { this.mesh.visible = false; this.activeCount = 0; return; }

    // Rescan nearby deterministic thermal vents whenever the camera moves > 120 m or map changes
    if (this.lastMap !== map || this.lastScan.distanceTo(pos) > 120) {
      this.lastMap = map;
      this.lastScan.copy(pos);
      this.emitters = findThermalVents(map, seed, pos, 950, heightFn);
    }

    const warmAmbient = (geothermalC > 1.0 || vent > 0.08) && alt < 350;
    if (!this.emitters.length && !warmAmbient && this.activeCount === 0) {
      this.mesh.visible = false;
      return;
    }

    const stepDt = clamp(dt, 0.001, 0.1);
    const wx = (windU || 0) * E.x + (windV || 0) * N.x;
    const wy = (windU || 0) * E.y + (windV || 0) * N.y;
    const wz = (windU || 0) * E.z + (windV || 0) * N.z;

    // Emit particles from nearby deterministic vents
    this.spawnAcc += stepDt * 60;
    const steps = Math.min(4, Math.floor(this.spawnAcc));
    this.spawnAcc -= steps;

    for (let s = 0; s < steps; s++) {
      for (let e = 0; e < this.emitters.length; e++) {
        const em = this.emitters[e];
        const dx = em.x - pos.x, dy = em.y - pos.y, dz = em.z - pos.z;
        if (dx * dx + dy * dy + dz * dz > 750 * 750) continue;

        // Tangent scatter around vent opening
        const a = Math.random() * 6.283;
        const rad = Math.sqrt(Math.random()) * em.spread;
        const sx = em.x + (Math.cos(a) * E.x + Math.sin(a) * N.x) * rad + em.ux * 0.4;
        const sy = em.y + (Math.cos(a) * E.y + Math.sin(a) * N.y) * rad + em.uy * 0.4;
        const sz = em.z + (Math.cos(a) * E.z + Math.sin(a) * N.z) * rad + em.uz * 0.4;

        if (em.kind === 1) {
          // Geyser: periodic powerful jet + gentle simmer between eruptions
          const er = geyserEruption(realT, em.period, em.phase);
          if (er > 0.05) {
            const spd = 6.5 + 11.5 * er + Math.random() * 3.0;
            this.spawn(
              sx, sy, sz,
              em.ux * spd + wx * 0.18 + (Math.random() - 0.5) * 1.4,
              em.uy * spd + wy * 0.18 + (Math.random() - 0.5) * 1.4,
              em.uz * spd + wz * 0.18 + (Math.random() - 0.5) * 1.4,
              2.6 + Math.random() * 1.8, 1.4, 5.2, 1
            );
          } else if (Math.random() < 0.32) {
            const spd = 1.4 + Math.random() * 1.2;
            this.spawn(sx, sy, sz, em.ux * spd + wx * 0.3, em.uy * spd + wy * 0.3, em.uz * spd + wz * 0.3, 3.8 + Math.random() * 2.0, 1.8, 3.6, 0);
          }
        } else if (em.kind === 0 && Math.random() < 0.45) {
          // Hot spring: wide lazy mist rising off travertine terrace pools
          const spd = 0.8 + Math.random() * 1.1;
          this.spawn(sx, sy, sz, em.ux * spd + wx * 0.35, em.uy * spd + wy * 0.35, em.uz * spd + wz * 0.35, 5.0 + Math.random() * 3.0, 2.8, 4.8, 0);
        } else if (em.kind === 2 && Math.random() < 0.55) {
          // Fumarole field: pale yellowish sulphur steam wisps from scattered vents
          const spd = 1.6 + Math.random() * 1.8;
          this.spawn(sx, sy, sz, em.ux * spd + wx * 0.3, em.uy * spd + wy * 0.3, em.uz * spd + wz * 0.3, 4.2 + Math.random() * 2.4, 1.6, 3.8, 2);
        }
      }
      // Subtle ambient steam wisps when walking on hot geothermal ground even outside major cones
      if (warmAmbient && Math.random() < 0.28) {
        const a = Math.random() * 6.283, d = 6 + Math.random() * 48;
        const px0 = pos.x + (Math.cos(a) * E.x + Math.sin(a) * N.x) * d;
        const py0 = pos.y + (Math.cos(a) * E.y + Math.sin(a) * N.y) * d;
        const pz0 = pos.z + (Math.cos(a) * E.z + Math.sin(a) * N.z) * d;
        const l = Math.hypot(px0, py0, pz0) || 1;
        const h0 = heightFn ? heightFn(px0 / l, py0 / l, pz0 / l) : pos.length() - RM - alt;
        const r0 = RM + h0 + 0.3;
        const spd = 1.0 + Math.random() * 1.2;
        this.spawn(
          (px0 / l) * r0, (py0 / l) * r0, (pz0 / l) * r0,
          U.x * spd + wx * 0.32, U.y * spd + wy * 0.32, U.z * spd + wz * 0.32,
          4.5 + Math.random() * 2.5, 2.2, 4.5, vent > 0.25 ? 2 : 0
        );
      }
    }

    // Advance & pack particle attributes relative to camera floating-origin
    let alive = 0;
    const damp = Math.exp(-stepDt * 0.45);
    for (let i = 0; i < MAX_P; i++) {
      if (this.age[i] <= 0) { this.alphaArr[i] = 0; this.sizeArr[i] = 0; continue; }
      this.age[i] += stepDt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) { this.age[i] = 0; this.alphaArr[i] = 0; this.sizeArr[i] = 0; continue; }
      alive++;
      // Gentle buoyancy + wind entrainment
      this.vx[i] = this.vx[i] * damp + (wx * 0.45 + U.x * 0.7) * (1 - damp);
      this.vy[i] = this.vy[i] * damp + (wy * 0.45 + U.y * 0.7) * (1 - damp);
      this.vz[i] = this.vz[i] * damp + (wz * 0.45 + U.z * 0.7) * (1 - damp);
      this.px[i] += this.vx[i] * stepDt;
      this.py[i] += this.vy[i] * stepDt;
      this.pz[i] += this.vz[i] * stepDt;

      this.posArr[i * 3] = this.px[i] - pos.x;
      this.posArr[i * 3 + 1] = this.py[i] - pos.y;
      this.posArr[i * 3 + 2] = this.pz[i] - pos.z;
      this.sizeArr[i] = this.baseSize[i] + this.grow[i] * t;
      const fadeIn = smooth(0, 0.14, t), fadeOut = 1 - smooth(0.35, 1.0, t);
      const peakA = this.kind[i] === 1 ? 0.46 : 0.26;
      this.alphaArr[i] = fadeIn * fadeOut * peakA;
      this.tintArr[i] = this.kind[i] === 2 ? 0.7 : 0.0;
    }

    this.activeCount = alive;
    this.mesh.visible = alive > 0;
    if (alive > 0) {
      const lum = clamp(0.14 + 0.86 * (lightF || 0), 0.12, 1.0);
      if (sunCol) this.mat.uniforms.uLight.value.copy(sunCol).multiplyScalar(lum);
      else this.mat.uniforms.uLight.value.setScalar(lum);
      this.mat.uniforms.uScale.value = (viewportH || 800) * 0.72;
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.geometry.attributes.aSize.needsUpdate = true;
      this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
      this.mesh.geometry.attributes.aTint.needsUpdate = true;
    }
  }
}
