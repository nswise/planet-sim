// Clouds as real layers round the whole moon (weather, milestone 4).
//
// Three thin shells of cloud, seen from the ground and from orbit:
//   low  (about 1.3 km above the ground): stratus sheets and cumulus heaps,
//        darkening to thunderheads in storms
//   middle (about 5 km): altostratus and altocumulus
//   high (about 9.5 km): cirrus, drawn out in streaks along the jet stream
// How much of each layer covers each place comes from the weather model
// (weather.js), sent to the graphics card as two small textures (the hour
// before and the hour after, blended). The card adds the cloud shapes with
// layered noise that drifts with each layer's wind. Typhoons are drawn as
// spirals with a clear eye; ordinary lows as broad commas.
//
// The same noise is also worked out here in JavaScript, so the game knows
// whether there is a cloud right above you: rain falls from the clouds you
// see, and their shadows dim the sun.

import * as THREE from 'three';
import { NX, NY, NC } from './weather.js';

export const SHELLS = [
  { name: 'low', h: 1300, f0: 12, oct: 9, op: 0.93 },
  { name: 'mid', h: 5000, f0: 10, oct: 7, op: 0.8 },
  { name: 'high', h: 9500, f0: 8, oct: 7, op: 0.55 },
];
export const FLOW_PERIOD = 3 * 3600; // seconds of game time per noise-drift cycle
const MAX_STORMS = 16;

// ---------- noise, identical in GLSL and JavaScript ----------
const GLSL_NOISE = /* glsl */ `
float h13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1.0, 0.0, 0.0)), u.x), mix(h13(i + vec3(0.0, 1.0, 0.0)), h13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
             mix(mix(h13(i + vec3(0.0, 0.0, 1.0)), h13(i + vec3(1.0, 0.0, 1.0)), u.x), mix(h13(i + vec3(0.0, 1.0, 1.0)), h13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
// two parts: broad shapes (first 4 octaves) and fine detail (the rest);
// fw: the size of a pixel in p units, to fade octaves too fine to see
vec2 fbm2(vec3 p, float fw, int oct) {
  float lo = 0.0, hi = 0.0, a = 0.5, f = 1.0, wl = 0.0, wh = 0.0;
  for (int k = 0; k < 9; k++) {
    if (k >= oct) break;
    float fade = 1.0 - smoothstep(0.25, 0.6, fw * f);
    float n = fade > 0.0 ? mix(0.5, vn(p * f + float(k) * 17.13), fade) : 0.5;
    if (k < 4) { lo += a * n; wl += a; } else { hi += a * n; wh += a; }
    a *= 0.5; f *= 2.03;
  }
  // stretched so clouds have clear gaps and solid middles
  return clamp(0.5 + (vec2(lo / wl, wh > 0.0 ? hi / wh : 0.5) - 0.5) * 2.5, 0.0, 1.0);
}
`;
const fract = (x) => x - Math.floor(x);
function h13(x, y, z) {
  x = fract(x * 0.1031); y = fract(y * 0.1031); z = fract(z * 0.1031);
  const d = x * (z + 31.32) + y * (y + 31.32) + z * (x + 31.32);
  x += d; y += d; z += d;
  return fract((x + y) * z);
}
function vn(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h13(ix, iy, iz), h13(ix + 1, iy, iz), ux), L(h13(ix, iy + 1, iz), h13(ix + 1, iy + 1, iz), ux), uy),
    L(L(h13(ix, iy, iz + 1), h13(ix + 1, iy, iz + 1), ux), L(h13(ix, iy + 1, iz + 1), h13(ix + 1, iy + 1, iz + 1), ux), uy), uz);
}
function fbm2(x, y, z, oct) {
  let lo = 0, hi = 0, a = 0.5, f = 1, wl = 0, wh = 0;
  for (let k = 0; k < oct; k++) {
    const n = vn(x * f + k * 17.13, y * f + k * 17.13, z * f + k * 17.13);
    if (k < 4) { lo += a * n; wl += a; } else { hi += a * n; wh += a; }
    a *= 0.5; f *= 2.03;
  }
  const st = (v) => Math.max(0, Math.min(1, 0.5 + (v - 0.5) * 2.5));
  return [st(lo / wl), st(wh > 0 ? hi / wh : 0.5)];
}

// ---------- the shader ----------
const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
varying vec3 vDir;
varying float vR;
void main() {
  vDir = normalize(position);
  vR = length(position);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
uniform sampler2D tA, tB, tW;
uniform float blend, layer, f0, opacity, flowT, Rm, camR, shellR, gameH, realT, flash, pixAng;
uniform int oct;
uniform vec3 sunDir;
uniform vec4 sPos[${MAX_STORMS}];
uniform vec4 sPar[${MAX_STORMS}];
uniform int nS;
varying vec3 vDir;
varying float vR;
${GLSL_NOISE}
// a storm's clouds: typhoon spiral with an eye, or a mid-latitude comma
vec3 storms(vec3 d) {
  vec3 add = vec3(0.0);
  for (int k = 0; k < ${MAX_STORMS}; k++) {
    if (k >= nS) break;
    vec3 c = sPos[k].xyz; float r = sPos[k].w;
    float cd = dot(d, c);
    if (cd < cos(r * 1.3)) continue;
    float rho = acos(clamp(cd, -1.0, 1.0)) / r;
    vec3 t1 = normalize(cross(c, abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(c, t1);
    float th = atan(dot(d, t2), dot(d, t1));
    float sg = sPar[k].y, str = sPar[k].x, spin = sPar[k].w;
    float lr = log(max(rho, 0.02));
    if (sPar[k].z > 0.5) {
      // typhoon: eye, eyewall, dense centre, spiral rain bands; cirrus canopy on top
      float arms = smoothstep(0.35, 0.8, 0.5 + 0.5 * cos(2.0 * (th + sg * 2.4 * lr) - spin));
      float core = smoothstep(0.03, 0.06, rho) * (1.0 - smoothstep(0.16, 0.27, rho));
      float bands = arms * smoothstep(0.12, 0.24, rho) * (1.0 - smoothstep(0.65, 1.0, rho));
      float low = max(core, bands) * str;
      float canopy = smoothstep(0.03, 0.07, rho) * (1.0 - smoothstep(0.25, 0.5, rho)) * (0.6 + 0.4 * arms);
      add = max(add, vec3(low, low * 0.9, canopy * str));
    } else {
      // ordinary low: one broad comma of cloud wound round the centre
      float arm = 0.5 + 0.5 * cos(th + sg * 1.6 * lr - spin * 0.3);
      float comma = pow(arm, 2.0) * smoothstep(0.05, 0.2, rho) * (1.0 - smoothstep(0.55, 1.0, rho));
      add = max(add, vec3(comma * 0.8, comma, comma * 0.6) * str);
    }
  }
  return add;
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  float lon = atan(d.z, d.x), lat = asin(clamp(d.y, -1.0, 1.0));
  vec2 uv = vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5);
  vec4 c = mix(texture2D(tA, uv), texture2D(tB, uv), blend);
  vec4 w = texture2D(tW, uv);
  vec2 wl = (w.xy - 0.5) * 80.0, wh = (w.zw - 0.5) * 160.0;
  vec2 wv = layer < 0.5 ? wl : layer < 1.5 ? mix(wl, wh, 0.4) : wh;
  vec3 east = vec3(-sin(lon), 0.0, cos(lon));
  vec3 north = vec3(-sin(lat) * cos(lon), cos(lat), -sin(lat) * sin(lon));
  vec3 drift = (wv.x * east + wv.y * north) / Rm * f0;   // p units per second
  float P = ${FLOW_PERIOD.toFixed(1)};
  float t1 = fract(flowT / P), t2 = fract(flowT / P + 0.5);
  float w1 = 1.0 - abs(2.0 * t1 - 1.0);
  vec3 p = d * f0;
  if (layer > 1.5 && dot(drift, drift) > 1e-20) { vec3 wd = normalize(drift); p -= wd * dot(p, wd) * 0.8; } // cirrus: streaks along the wind
  // pixel footprint: from far away the finest octaves fade out
  float fw = length(fwidth(p));
  vec2 nA = fbm2(p - drift * (t1 * P), fw, oct);
  vec2 nB = fbm2(p - drift * (t2 * P) + 31.7, fw, oct);
  vec2 n = nA * w1 + nB * (1.0 - w1);
  // Ground-scale vs orbit-scale cloud detail:
  // From orbit (alt > 60 km) use the macro planetary storm/band scale (f0 = 8..12).
  // From the ground and flight (alt < 60 km) blend in real sky-scale cloud puffs,
  // cumulus billows, altostratus waves, and high wind-streaked cirrus (2..20 km wide)
  // so clouds are vividly visible overhead in every weather state.
  float altCam = max(0.0, camR - Rm);
  float groundF = 1.0 - smoothstep(18000.0, 90000.0, altCam);
  float fLocal = layer < 0.5 ? 240.0 : layer < 1.5 ? 140.0 : 95.0;
  vec3 pLoc = d * fLocal;
  vec3 driftLoc = (wv.x * east + wv.y * north) / Rm * fLocal;
  if (layer > 1.5 && dot(driftLoc, driftLoc) > 1e-20) {
    vec3 wd2 = normalize(driftLoc);
    pLoc -= wd2 * dot(pLoc, wd2) * 0.72;
  }
  vec2 nLoc = vec2(0.5);
  if (groundF > 0.005) {
    float fwL = length(fwidth(pLoc));
    float tL1 = fract(flowT / 1800.0), tL2 = fract(flowT / 1800.0 + 0.5);
    float wL1 = 1.0 - abs(2.0 * tL1 - 1.0);
    vec2 lA = fbm2(pLoc - driftLoc * (tL1 * 1800.0) + 19.4, fwL, 7);
    vec2 lB = fbm2(pLoc - driftLoc * (tL2 * 1800.0) + 57.1, fwL, 7);
    nLoc = lA * wL1 + lB * (1.0 - wL1);
  }
  vec2 nMix = mix(n, n * 0.35 + nLoc * 0.65, groundF);

  vec3 st = storms(d);
  float cover, nn, dark, puff = nMix.y;
  if (layer < 0.5) {
    float sCov = max(c.r, st.x), cuCov = c.g;
    float sEff = mix(sCov, pow(clamp(sCov, 0.0, 1.0), 0.78), groundF);
    float cEff = mix(cuCov, pow(clamp(cuCov, 0.0, 1.0), 0.72), groundF);
    float nSt = nMix.x * 0.70 + nMix.y * 0.30;
    float nCu = nMix.y * 0.62 + nMix.x * 0.38;
    float tS = mix(0.92, 0.08, sEff), tC = mix(0.90, 0.22, cEff);
    float dS = smoothstep(tS - 0.07, tS + 0.16, nSt), dC = smoothstep(tC - 0.06, tC + 0.14, nCu);
    nn = max(dS, dC);
    cover = max(sCov, cuCov);
    dark = clamp(sCov * 0.72 + cuCov * 0.85 + st.x * 0.45, 0.0, 1.0);
  } else if (layer < 1.5) {
    float m = max(c.b, st.y);
    float mEff = mix(m, pow(clamp(m, 0.0, 1.0), 0.74), groundF);
    float t = mix(0.88, 0.10, mEff);
    nn = smoothstep(t - 0.08, t + 0.18, nMix.x * 0.58 + nMix.y * 0.42);
    cover = m; dark = m * 0.55;
  } else {
    float h = max(c.a, st.z);
    float hEff = mix(h, pow(clamp(h, 0.0, 1.0), 0.75), groundF);
    float t = mix(0.88, 0.14, hEff);
    nn = smoothstep(t - 0.09, t + 0.20, nMix.x * 0.48 + nMix.y * 0.52);
    cover = h; dark = 0.08;
  }
  if (nn < 0.004) discard;
  // Soft horizon fade when seen from below so distant clouds melt naturally into sky haze
  bool below = camR < vR;
  float viewEl = below ? max(0.0, dot(normalize(vFogRel), normalize(apA.xyz))) : 1.0;
  float horizFade = below ? smoothstep(0.015, 0.16, viewEl) : 1.0;
  if (horizFade < 0.004) discard;

  // Sun, giant-moonlight, sunset, and blood-eclipse cloud lighting
  float sh = dot(d, sunDir);
  float lit = smoothstep(-0.08, 0.12, sh);
  float fwdSun = pow(max(dot(normalize(vFogRel), sunDir), 0.0), 5.0) * lit;
  vec3 sunCol = mix(vec3(1.15, 0.52, 0.26), vec3(1.18, 1.16, 1.12), smoothstep(0.0, 0.26, sh));
  // From below: crisp sunlit silver-white edges, shadowed puffy undersides; from above: bright cloud tops
  float shade = clamp(dark * nn * (0.45 + 0.75 * nMix.x), 0.0, 0.85);
  vec3 baseC = below
    ? mix(vec3(0.98, 0.99, 1.02), vec3(0.32, 0.36, 0.43), shade) * (0.88 + 0.24 * puff)
    : vec3(0.86 + 0.16 * nn);
  vec3 col = baseC * (sunCol * lit * (1.0 - apD.z * 0.85))
           + baseC * (vec3(0.04, 0.048, 0.07) + vec3(0.10, 0.11, 0.15) * apD.y)
           + baseC * vec3(0.45, 0.06, 0.03) * apD.z;
  // Silver lining glow toward the sun
  if (below) col += sunCol * fwdSun * (1.0 - shade * 0.7) * 0.42 * (1.0 - apD.z);
  // lightning: from below the whole cloud lights up; from above, flickers in thunderheads
  if (layer < 0.5) {
    col += flash * vec3(0.8, 0.85, 1.0) * nn;
    float storm = smoothstep(0.55, 0.85, max(c.g, st.x * 0.9));
    float fl = step(0.992, h13(floor(d * 700.0) + floor(realT * 7.0))) * storm;
    col += fl * vec3(1.6, 1.7, 2.0);
  }
  // Tone-map clouds with apGrade (light aerial haze only so high clouds stay crisp against blue sky)
  vec3 lin = below ? mix(col, apHaze(col, vFogRel), 0.35 * (1.0 - smoothstep(0.05, 0.35, viewEl))) : col;
  vec3 outCol = sRGBTransferOETF(vec4(apGrade(lin), 1.0)).rgb;
  gl_FragColor = vec4(outCol, nn * opacity * horizFade);
}`;

export class Clouds {
  constructor(scene, R, heightAt) {
    this.R = R;
    this.heightAt = heightAt;
    this.dataA = new Uint8Array(NC * 4); this.dataB = new Uint8Array(NC * 4); this.dataW = new Uint8Array(NC * 4);
    const tex = (data) => {
      const t = new THREE.DataTexture(data, NX, NY, THREE.RGBAFormat);
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      return t;
    };
    this.texA = tex(this.dataA); this.texB = tex(this.dataB); this.texW = tex(this.dataW);
    this.meshes = SHELLS.map((s, k) => {
      // the low layer follows the land's broad shape, so it sits above high plateaus too
      // (and the middle one above the highest ranges); see shellHeight below
      const geo = new THREE.SphereGeometry(1, 384, 192);
      const P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const r = R + this.shellHeight(k, x, y, z);
        P.setXYZ(i, x * r, y * r, z * r);
      }
      geo.computeBoundingSphere();
      const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        tA: { value: null }, tB: { value: null }, tW: { value: null }, blend: { value: 0 }, layer: { value: k }, f0: { value: s.f0 },
        opacity: { value: s.op }, flowT: { value: 0 }, Rm: { value: R }, camR: { value: 0 }, shellR: { value: R + s.h }, gameH: { value: 0 },
        realT: { value: 0 }, flash: { value: 0 }, pixAng: { value: 0.001 }, oct: { value: s.oct }, sunDir: { value: new THREE.Vector3(1, 0, 0) },
        sPos: { value: Array.from({ length: MAX_STORMS }, () => new THREE.Vector4()) },
        sPar: { value: Array.from({ length: MAX_STORMS }, () => new THREE.Vector4()) }, nS: { value: 0 },
      }]);
      const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
      uniforms.tA.value = this.texA; uniforms.tB.value = this.texB; uniforms.tW.value = this.texW;
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.userData.shell = s;
      scene.add(m);
      return m;
    });
    this.blend = 1;
  }

  // height of a cloud layer above sea level, over a direction from the centre
  shellHeight(k, x, y, z) {
    const h = this.heightAt(x, y, z);
    return SHELLS[k].h + (k === 0 ? Math.max(0, h) : k === 1 ? Math.max(0, h - 2500) : 0);
  }

  // a new hour of weather: the old "after" becomes "before"
  push(model) {
    this.dataA.set(this.dataB);
    model.fill(this.dataB, this.dataW);
    this.texA.needsUpdate = this.texB.needsUpdate = this.texW.needsUpdate = true;
  }
  first(model) { model.fill(this.dataB, this.dataW); this.dataA.set(this.dataB); this.texA.needsUpdate = this.texB.needsUpdate = this.texW.needsUpdate = true; }

  // each frame: where the moon's centre is (relative to the camera), the sun,
  // game time (hours), real time (s), the blend between hours, storms
  update(centre, camR, sunDir, gameH, realT, blend, storms, flash, camera, renderer) {
    this.blend = blend;
    this.gameH = gameH;
    const flowT = (gameH * 3600) % (FLOW_PERIOD * 64);
    this.flowT = flowT;
    const pixAng = (camera.fov * Math.PI / 180) / Math.max(1, renderer.domElement.height);
    const ux = -centre.x / camR, uy = -centre.y / camR, uz = -centre.z / camR;
    const order = this.meshes.map((m, k) => Math.abs(camR - this.R - this.shellHeight(k, ux, uy, uz)));
    const ranks = order.map((d, i) => [d, i]).sort((a, b) => b[0] - a[0]);
    ranks.forEach(([, i], r) => { this.meshes[i].renderOrder = 20 + r; });
    for (const m of this.meshes) {
      m.position.copy(centre);
      const u = m.material.uniforms;
      u.blend.value = blend; u.flowT.value = flowT; u.camR.value = camR; u.gameH.value = gameH; u.realT.value = realT % 1000;
      u.sunDir.value.copy(sunDir); u.flash.value = flash; u.pixAng.value = pixAng;
      u.nS.value = Math.min(MAX_STORMS, storms.length);
      for (let k = 0; k < u.nS.value; k++) { u.sPos.value[k].copy(storms[k].pos); u.sPar.value[k].copy(storms[k].par); }
    }
  }

  // The cover (0..1) and noise-made density of one layer at a direction,
  // as the graphics card draws it, for rain and cloud shadows.
  density(k, x, y, z) {
    const s = SHELLS[k];
    const lon = Math.atan2(z, x), lat = Math.asin(Math.max(-1, Math.min(1, y)));
    const c = this.texel(lat, lon);
    const wl = [(c.w[0] - 0.5) * 80, (c.w[1] - 0.5) * 80], wh = [(c.w[2] - 0.5) * 160, (c.w[3] - 0.5) * 160];
    const wv = k === 0 ? wl : k === 1 ? [wl[0] * 0.6 + wh[0] * 0.4, wl[1] * 0.6 + wh[1] * 0.4] : wh;
    const ex = -Math.sin(lon), ez = Math.cos(lon);
    const nx = -Math.sin(lat) * Math.cos(lon), ny = Math.cos(lat), nz = -Math.sin(lat) * Math.sin(lon);
    const k0 = s.f0 / this.R;
    const dx = (wv[0] * ex + wv[1] * nx) * k0, dy = (wv[1] * ny) * k0, dz = (wv[0] * ez + wv[1] * nz) * k0;
    const P = FLOW_PERIOD, t1 = fract(this.flowT / P), t2 = fract(this.flowT / P + 0.5), w1 = 1 - Math.abs(2 * t1 - 1);
    let px = x * s.f0, py = y * s.f0, pz = z * s.f0;
    if (k === 2) { const l = Math.hypot(dx, dy, dz) || 1, ux = dx / l, uy = dy / l, uz = dz / l, dd = (px * ux + py * uy + pz * uz) * 0.8; px -= ux * dd; py -= uy * dd; pz -= uz * dd; }
    const oct = Math.min(s.oct, 7);
    const a = fbm2(px - dx * t1 * P, py - dy * t1 * P, pz - dz * t1 * P, oct);
    const b = fbm2(px - dx * t2 * P + 31.7, py - dy * t2 * P + 31.7, pz - dz * t2 * P + 31.7, oct);
    const n0 = a[0] * w1 + b[0] * (1 - w1), n1 = a[1] * w1 + b[1] * (1 - w1);
    const ss = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    if (k === 0) {
      const tS = 0.97 + (0.05 - 0.97) * c.c[0], tC = 0.98 + (0.25 - 0.98) * c.c[1];
      const dS = ss(tS - 0.06, tS + 0.18, n0 * 0.75 + n1 * 0.25), dC = ss(tC - 0.04, tC + 0.12, n1 * 0.65 + n0 * 0.35);
      return { cover: Math.max(c.c[0], c.c[1]), dens: Math.max(dS, dC), cu: dC, st: dS };
    }
    const m = k === 1 ? c.c[2] : c.c[3], t = k === 1 ? 0.97 + (0.05 - 0.97) * m : 0.97 + (0.1 - 0.97) * m;
    return { cover: m, dens: k === 1 ? ss(t - 0.06, t + 0.18, n0 * 0.6 + n1 * 0.4) : ss(t - 0.08, t + 0.2, n0 * 0.5 + n1 * 0.5) };
  }
  texel(lat, lon) {
    let x = (lon / (2 * Math.PI) + 0.5) * NX - 0.5, y = (lat / Math.PI + 0.5) * NY - 0.5;
    y = Math.max(0, Math.min(NY - 1.0001, y)); x = ((x % NX) + NX) % NX;
    const i0 = x | 0, i1 = (i0 + 1) % NX, tx = x - i0, j0 = y | 0, j1 = Math.min(NY - 1, j0 + 1), ty = y - j0;
    const S = (d, ch) => ((d[(j0 * NX + i0) * 4 + ch] * (1 - tx) + d[(j0 * NX + i1) * 4 + ch] * tx) * (1 - ty) + (d[(j1 * NX + i0) * 4 + ch] * (1 - tx) + d[(j1 * NX + i1) * 4 + ch] * tx) * ty) / 255;
    const c = [0, 1, 2, 3].map((ch) => S(this.dataA, ch) * (1 - this.blend) + S(this.dataB, ch) * this.blend);
    return { c, w: [0, 1, 2, 3].map((ch) => S(this.dataW, ch)) };
  }
}
