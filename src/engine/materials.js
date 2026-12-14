// Ground and sea materials for the full-size moon, and the air between the
// eye and the ground (aerial perspective).
//
// The ground blends photo textures (soil, sand, gravel, rock, grass, snow),
// each projected from three sides so steep slopes don't stretch them. Each
// photo is read at two sizes, one of them turned at an angle, and the mix
// between them wanders with a noise, so the repeat doesn't show.
//
// Texture coordinates (aTex) wrap every 4096 m, so every repeat length and
// every noise cell used with them divides 4096 m: otherwise seams appear.
// Larger patterns (hundreds of metres to kilometres) use the true position.

import * as THREE from 'three';
import { photo } from '../textures.js';
import { R } from './planet.js';

// Values shared by every material that has fog (ground, sea, and anything
// other parts of the game add later). Typed arrays are shared by reference
// when three.js copies uniforms, so one update each frame reaches them all.
export const atmosphere = {
  a: new Float32Array(4),  // camera: local up (xyz), height above sea level (m)
  b: new Float32Array(4),  // sun direction (xyz), haze per metre at sea level
  c: new Float32Array(4),  // haze colour (rgb, linear), glow towards the sun
  cam: new Float32Array(4), // camera position from the moon's centre (xyz, m)
};

const AP_PARS = /* glsl */`
uniform vec4 apA;
uniform vec4 apB;
uniform vec4 apC;
// Light scattered by the air between the eye and this point: clear air,
// which thins with height over 8 km and scatters blue most, and low dust
// and moisture haze, which thins over 1.2 km. Each one's thickness along the
// path is worked out for a straight line from the eye's height to the point's.
float apDepth(float d, float h0, float h1, float H) {
  float e0 = exp(-h0 / H), e1 = exp(-h1 / H), dh = h1 - h0;
  return abs(dh) < 20.0 ? d * 0.5 * (e0 + e1) : d * (e0 - e1) * H / dh;
}
vec3 apHaze(vec3 col, vec3 rel) {
  if (apB.w <= 0.0) return col;
  float d = length(rel);
  vec3 dir = rel / max(d, 1e-3);
  float h0 = max(apA.w, 0.0);
  vec3 pAbs = apA.xyz * (${R.toFixed(1)} + apA.w) + rel;
  float h1 = max(length(pAbs) - ${R.toFixed(1)}, 0.0);
  // the air over this point is lit by its own sun (night side stays dark), reddened at dusk
  float sl = dot(normalize(pAbs), apB.xyz);
  float dayL = smoothstep(-0.12, 0.15, sl);
  float duskL = (1.0 - smoothstep(0.0, 0.35, sl)) * dayL;
  // blue light is scattered most by clear air: far hills turn blue-grey first
  vec3 T = exp(-apB.w * (apDepth(d, h0, h1, 8000.0) * vec3(0.22, 0.34, 0.58) + apDepth(d, h0, h1, 1200.0)));
  float glow = pow(max(dot(dir, apB.xyz), 0.0), 6.0) * apC.w;
  vec3 hz = apC.rgb * dayL;
  hz = mix(hz, hz * vec3(1.5, 0.8, 0.5), duskL) + vec3(0.003, 0.004, 0.008);   // same as main.js
  hz *= 1.0 + glow * dayL * vec3(1.0, 0.85, 0.6);
  return col * T + hz * (1.0 - T);
}
`;

let installed = false;
// Replace three.js's fog with aerial perspective for every material that
// uses fog. Call once before the first frame is drawn.
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogRel;\n#endif';
  // the camera sits at the scene's centre, so the view matrix is a pure turn
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogRel = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor;\n varying float vFogDepth;\n varying vec3 vFogRel;\n' +
    ' #ifdef FOG_EXP2\n  uniform float fogDensity;\n #else\n  uniform float fogNear;\n  uniform float fogFar;\n #endif\n' + AP_PARS + '#endif';
  // the haze is worked out in linear light; the screen colour is sRGB by now
  C.fog_fragment = `#ifdef USE_FOG
  gl_FragColor.rgb = sRGBTransferOETF( vec4( apHaze( sRGBTransferEOTF( vec4( gl_FragColor.rgb, 1.0 ) ).rgb, vFogRel ), 1.0 ) ).rgb;
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
  const add = (u) => { if (u && 'fogColor' in u) { u.apA = { value: atmosphere.a }; u.apB = { value: atmosphere.b }; u.apC = { value: atmosphere.c }; } };
  add(THREE.UniformsLib.fog);
  for (const k in THREE.ShaderLib) add(THREE.ShaderLib[k].uniforms);
}

const HEAD = /* glsl */`
uniform sampler2D tSoil, tSand, tGravel, tRock, tGrass, tSnow;
varying vec4 vMat;
varying vec4 vBio;
varying vec3 vTex;
varying vec3 vNrmW;
varying vec3 vAbs;
varying float vDist;

float gHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
// value noise on a lattice that repeats every 'per' cells
float gNoise(vec3 x, float per) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  vec3 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(mix(gHash(a), gHash(vec3(b.x, a.y, a.z)), f.x),
                 mix(gHash(vec3(a.x, b.y, a.z)), gHash(vec3(b.x, b.y, a.z)), f.x), f.y),
             mix(mix(gHash(vec3(a.x, a.y, b.z)), gHash(vec3(b.x, a.y, b.z)), f.x),
                 mix(gHash(vec3(a.x, b.y, b.z)), gHash(b), f.x), f.y), f.z);
}
// same, without a repeat (for the true position, large patterns only)
float gNoiseAbs(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  i = mod(i, 4093.0);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1, 0, 0)), f.x), mix(gHash(i + vec3(0, 1, 0)), gHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0, 0, 1)), gHash(i + vec3(1, 0, 1)), f.x), mix(gHash(i + vec3(0, 1, 1)), gHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float gLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 tri(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
// turned by 53 degrees (3-4-5 triangle) and shrunk by 5: whole numbers keep
// the 4096 m wrap seamless
vec2 gTurn(vec2 v) { return vec2(3.0 * v.x - 4.0 * v.y, 4.0 * v.x + 3.0 * v.y); }
vec3 triT(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, gTurn(p.zy)).rgb * w.x + texture2D(t, gTurn(p.xz)).rgb * w.y + texture2D(t, gTurn(p.xy)).rgb * w.z;
}
// near: 4 m and 12.8 m (turned) mixed by a wandering amount;
// further: 12.8 m (turned) and 32 m; far: 102 m (turned) and 32 m
vec3 tex2(sampler2D t, vec3 P, vec3 w, float k, vec3 avg) {
  // beyond a few km the photo is far smaller than a pixel: use its average colour
  if (vDist > 12000.0) return avg;
  float far = smoothstep(50.0, 400.0, vDist);
  vec3 mid = triT(t, P * (1.0 / 64.0), w);
  vec3 big = tri(t, P * (1.0 / 32.0), w);
  vec3 farC = mix(big, triT(t, P * (1.0 / 512.0), w), 0.45);
  if (far >= 1.0) return mix(mix(mix(mid, big, 0.5), farC, smoothstep(400.0, 3000.0, vDist)), avg, smoothstep(5000.0, 12000.0, vDist));
  vec3 nearC = mix(tri(t, P * 0.25, w), mid, 0.25 + 0.4 * k);
  return mix(nearC, mix(mid, big, 0.5), far);
}
`;

const BODY = /* glsl */`
  vec3 nW = normalize(vNrmW);
  vec3 bw = pow(abs(nW), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  vec3 P = vTex;
  vec3 upW = normalize(vAbs);
  float slope = dot(nW, upW);               // 1 flat, 0 a cliff
  // noises: small ones from the wrapping texture position, large ones from the true position
  // each pattern fades to its middle value where it would be smaller than a pixel (it would only sparkle)
  float n16 = mix(gNoise(P * (1.0 / 16.0), 256.0), 0.5, smoothstep(400.0, 1500.0, vDist));
  float n64 = mix(gNoise(P * (1.0 / 64.0), 64.0), 0.5, smoothstep(1500.0, 6000.0, vDist));
  float n256 = mix(gNoise(P * (1.0 / 256.0), 16.0), 0.5, smoothstep(6000.0, 25000.0, vDist));
  float nKm = mix(gNoiseAbs(vAbs * (1.0 / 900.0)), 0.5, smoothstep(20000.0, 80000.0, vDist)) * 0.6
            + mix(gNoiseAbs(vAbs * (1.0 / 3700.0)), 0.5, smoothstep(80000.0, 300000.0, vDist)) * 0.4;
  float nMix = n64 * 0.6 + n16 * 0.4;

  // Each photo keeps its detail (light and dark) but takes its colour from
  // here; the numbers dividing are the photos' average brightness (linear).
  // bare rock: grey-brown (the photo itself is mossy green and pink)
  vec3 rockT = tex2(tRock, P, bw, n16, vec3(0.172, 0.121, 0.051));
  float rl = gLum(rockT) / 0.127;
  vec3 rockTint = mix(vec3(0.19, 0.17, 0.145), vec3(0.15, 0.148, 0.142), nKm);   // warm brown-grey to cool grey
  rockTint *= 0.8 + 0.4 * n256;
  vec3 rock = rockTint * mix(rl, 1.0, 0.15);

  // how much rock shows: the climate's weight, broken up by noise and by the rock's own light parts
  float wr = vMat.w;
  float rk = smoothstep(0.15, 0.85, wr + (nMix - 0.5) * 0.55 + (rl - 1.0) * 0.18 * wr * (1.0 - wr) * 4.0);
  rk = max(rk, smoothstep(0.42, 0.25, slope) * step(0.02, wr));          // true cliffs stay rock
  vec3 others = vMat.xyz;
  float os = others.x + others.y + others.z;
  vec3 base = vec3(0.0);
  if (os > 0.001) {
    others /= os;
    if (others.x > 0.01) base += tex2(tSoil, P, bw, n16, vec3(0.15, 0.106, 0.062)) * others.x * mix(0.85, 1.1, n256);
    if (others.y > 0.01) base += tex2(tSand, P, bw, n16, vec3(0.227, 0.172, 0.109)) * others.y;
    if (others.z > 0.01) {
      // scree and gravel: grey-brown like the rock it comes from (the photo is orange)
      vec3 gv = tex2(tGravel, P, bw, n16, vec3(0.378, 0.252, 0.144));
      base += mix(rockTint * 1.1, vec3(0.17, 0.15, 0.12), 0.4) * (gLum(gv) / 0.271) * others.z;
    }
  } else rk = 1.0;
  base = mix(base, rock, rk);

  // grass: colour from moisture (vBio.z) and temperature (vBio.w), varied in patches
  float gw = vBio.x * (1.0 - rk * 0.9);
  if (gw > 0.01) {
    float M = vBio.z, Tc = vBio.w;
    float wet = clamp(smoothstep(0.15, 0.8, M) + (nKm - 0.5) * 0.8 + (n256 - 0.5) * 0.4, 0.0, 1.0);
    float warm = smoothstep(4.0, 22.0, Tc);
    float cold = 1.0 - smoothstep(-4.0, 6.0, Tc);
    vec3 dryG = vec3(0.32, 0.27, 0.10);     // straw, yellow-green
    vec3 midG = vec3(0.14, 0.19, 0.05);
    vec3 lushG = vec3(0.05, 0.12, 0.03);    // dark, rich green
    vec3 tint = wet < 0.5 ? mix(dryG, midG, wet * 2.0) : mix(midG, lushG, wet * 2.0 - 1.0);
    tint = mix(tint, tint * vec3(1.15, 1.0, 0.8), warm * (1.0 - wet));   // sun-burnt in warm dry land
    tint = mix(tint, vec3(0.14, 0.13, 0.08), cold * 0.6);                // tundra, brownish
    // meadow-sized patches: some yellower and paler, some darker
    tint = mix(tint, tint * vec3(1.35, 1.15, 0.7), smoothstep(0.5, 0.8, nKm) * 0.8);
    tint *= 0.75 + 0.5 * n256;
    tint *= 0.8 + 0.4 * n64;
    tint *= vec3(1.0 + 0.3 * (n16 - 0.5), 1.0, 1.0 - 0.3 * (n16 - 0.5));   // tufts a little yellower or bluer
    vec3 gt = tex2(tGrass, P, bw, n16, vec3(0.319, 0.234, 0.105));
    vec3 grass = tint * (gLum(gt) / 0.243);
    // bare patches where the grass thins out (drier places have more), with soft ragged edges
    float cover = smoothstep(0.0, 0.75, gw + (n64 - 0.5) * 0.45 + (n16 - 0.5) * 0.25 - (1.0 - wet) * 0.12);
    base = mix(base, grass, cover);
  }
  if (vBio.y > 0.01) {
    float sn = smoothstep(0.1, 0.6, vBio.y + (nMix - 0.5) * 0.4) * smoothstep(0.3, 0.55, slope);
    base = mix(base, tex2(tSnow, P, bw, n16, vec3(0.379, 0.379, 0.391)) * 1.08, sn);
  }
  diffuseColor.rgb = base;
`;

// Steep ground sees less of the sky, and folds in the ground see less still.
const SKYVIS = /* glsl */`
  {
    float sv = mix(0.38, 1.0, smoothstep(0.15, 0.97, dot(normalize(vNrmW), normalize(vAbs))));
    reflectedLight.indirectDiffuse *= sv;
  }
`;

export function groundMaterial() {
  installAtmosphere();
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = {
    tSoil: { value: photo('soil') }, tSand: { value: photo('sand') }, tGravel: { value: photo('gravel') },
    tRock: { value: photo('rock') }, tGrass: { value: photo('grass') }, tSnow: { value: photo('snow') },
    uCam: { value: atmosphere.cam },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMat;\nattribute vec4 aBio;\nattribute vec3 aTex;\nuniform vec4 uCam;\nvarying vec4 vMat;\nvarying vec4 vBio;\nvarying vec3 vTex;\nvarying vec3 vNrmW;\nvarying vec3 vAbs;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vBio = aBio; vTex = aTex;\nvNrmW = normal;\n{ vec3 wRel = (modelMatrix * vec4(transformed, 1.0)).xyz; vDist = length(wRel); vAbs = uCam.xyz + wRel; }');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + BODY)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SKYVIS);
  };
  m.customProgramCacheKey = () => 'moon-ground-2';
  return m;
}

export function waterMaterial() {
  installAtmosphere();
  return new THREE.MeshPhongMaterial({
    color: 0x1d4f73, specular: 0x556677, shininess: 120, transparent: true, opacity: 0.82, depthWrite: true,
  });
}

// The sky: deep blue overhead, pale at the horizon, a glow round the sun,
// fading to black space as the air thins below the eye.
export function skyDome() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
      uGlow: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uUp, uSun, uZenith, uHorizon, uSunCol; uniform float uGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float e = dot(d, uUp);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(e, 0.0, 1.0), 0.45));
        if (e < 0.0) c = uHorizon * mix(1.0, 0.8, clamp(-e * 6.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 0.6) * uGlow;
        c += uSunCol * smoothstep(0.99985, 0.99993, s) * 20.0;   // the sun's disc
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1e5, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}
