// The ground of the full-size moon: 17 kinds of ground photographed by
// Poly Haven (CC0, see CREDITS.md), each with its colour, relief (normal map)
// and roughness, chosen per pixel from the climate, slope, height, the kind
// of rock below, wetness and shade. Up close the photos give the ground
// relief under the light; further away each kind fades to the colour this
// place gives it, so deserts, steppe, tundra and forests show from orbit.
//
// Texture positions (aTex) wrap every 4096 m: every repeat length and noise
// cell used with them divides 4096 m. Larger patterns use the true position.

import * as THREE from 'three';
import { R } from './planet.js';
// GROUND OVERLAY hook (burnt ground from fire.js, puddles from puddles.js)
import { groundOverlay } from './groundoverlay.js';
import { detailNoise } from './lookmath.js'; // LOOK hook (look.js): frost, cold tint, generated micro-relief
import grass_c from '../../assets/textures/ground/grass_c.jpg';
import grass_n from '../../assets/textures/ground/grass_n.jpg';
import grass_r from '../../assets/textures/ground/grass_r.jpg';
import drygrass_c from '../../assets/textures/ground/drygrass_c.jpg';
import drygrass_n from '../../assets/textures/ground/drygrass_n.jpg';
import drygrass_r from '../../assets/textures/ground/drygrass_r.jpg';
import humus_c from '../../assets/textures/ground/humus_c.jpg';
import humus_n from '../../assets/textures/ground/humus_n.jpg';
import humus_r from '../../assets/textures/ground/humus_r.jpg';
import laterite_c from '../../assets/textures/ground/laterite_c.jpg';
import laterite_n from '../../assets/textures/ground/laterite_n.jpg';
import laterite_r from '../../assets/textures/ground/laterite_r.jpg';
import dirt_c from '../../assets/textures/ground/dirt_c.jpg';
import dirt_n from '../../assets/textures/ground/dirt_n.jpg';
import dirt_r from '../../assets/textures/ground/dirt_r.jpg';
import cracked_c from '../../assets/textures/ground/cracked_c.jpg';
import cracked_n from '../../assets/textures/ground/cracked_n.jpg';
import cracked_r from '../../assets/textures/ground/cracked_r.jpg';
import litter_c from '../../assets/textures/ground/litter_c.jpg';
import litter_n from '../../assets/textures/ground/litter_n.jpg';
import litter_r from '../../assets/textures/ground/litter_r.jpg';
import moss_c from '../../assets/textures/ground/moss_c.jpg';
import moss_n from '../../assets/textures/ground/moss_n.jpg';
import moss_r from '../../assets/textures/ground/moss_r.jpg';
import mud_c from '../../assets/textures/ground/mud_c.jpg';
import mud_n from '../../assets/textures/ground/mud_n.jpg';
import mud_r from '../../assets/textures/ground/mud_r.jpg';
import scree_c from '../../assets/textures/ground/scree_c.jpg';
import scree_n from '../../assets/textures/ground/scree_n.jpg';
import scree_r from '../../assets/textures/ground/scree_r.jpg';
import sand_c from '../../assets/textures/ground/sand_c.jpg';
import sand_n from '../../assets/textures/ground/sand_n.jpg';
import sand_r from '../../assets/textures/ground/sand_r.jpg';
import snow_c from '../../assets/textures/ground/snow_c.jpg';
import snow_n from '../../assets/textures/ground/snow_n.jpg';
import snow_r from '../../assets/textures/ground/snow_r.jpg';
import granite_c from '../../assets/textures/ground/granite_c.jpg';
import granite_n from '../../assets/textures/ground/granite_n.jpg';
import granite_r from '../../assets/textures/ground/granite_r.jpg';
import basalt_c from '../../assets/textures/ground/basalt_c.jpg';
import basalt_n from '../../assets/textures/ground/basalt_n.jpg';
import basalt_r from '../../assets/textures/ground/basalt_r.jpg';
import sandstone_c from '../../assets/textures/ground/sandstone_c.jpg';
import sandstone_n from '../../assets/textures/ground/sandstone_n.jpg';
import sandstone_r from '../../assets/textures/ground/sandstone_r.jpg';
import limestone_c from '../../assets/textures/ground/limestone_c.jpg';
import limestone_n from '../../assets/textures/ground/limestone_n.jpg';
import limestone_r from '../../assets/textures/ground/limestone_r.jpg';
import lichen_c from '../../assets/textures/ground/lichen_c.jpg';
import lichen_n from '../../assets/textures/ground/lichen_n.jpg';
import lichen_r from '../../assets/textures/ground/lichen_r.jpg';
const URLS = {
  grass: { c: grass_c, n: grass_n, r: grass_r },
  drygrass: { c: drygrass_c, n: drygrass_n, r: drygrass_r },
  humus: { c: humus_c, n: humus_n, r: humus_r },
  laterite: { c: laterite_c, n: laterite_n, r: laterite_r },
  dirt: { c: dirt_c, n: dirt_n, r: dirt_r },
  cracked: { c: cracked_c, n: cracked_n, r: cracked_r },
  litter: { c: litter_c, n: litter_n, r: litter_r },
  moss: { c: moss_c, n: moss_n, r: moss_r },
  mud: { c: mud_c, n: mud_n, r: mud_r },
  scree: { c: scree_c, n: scree_n, r: scree_r },
  sand: { c: sand_c, n: sand_n, r: sand_r },
  snow: { c: snow_c, n: snow_n, r: snow_r },
  granite: { c: granite_c, n: granite_n, r: granite_r },
  basalt: { c: basalt_c, n: basalt_n, r: basalt_r },
  sandstone: { c: sandstone_c, n: sandstone_n, r: sandstone_r },
  limestone: { c: limestone_c, n: limestone_n, r: limestone_r },
  lichen: { c: lichen_c, n: lichen_n, r: lichen_r },
};

// The ground's photo layers, in the order of the texture arrays. avg: the
// photo's average colour (linear), so the shader can give each one the colour
// it wants and keep the photo's light and dark detail. nrm: relief strength.
export const LAYERS = [
  ['grass', 0.6], ['drygrass', 0.6], ['humus', 0.8], ['laterite', 0.8], ['dirt', 0.7], ['cracked', 1.0],
  ['litter', 0.8], ['moss', 0.7], ['mud', 0.6], ['scree', 1.0], ['sand', 0.6], ['snow', 0.5],
  ['granite', 1.0], ['basalt', 1.0], ['sandstone', 1.0], ['limestone', 1.0], ['lichen', 1.0],
];
const AVG = {
  grass: [0.317, 0.232, 0.104], drygrass: [0.419, 0.298, 0.197], humus: [0.149, 0.105, 0.061], laterite: [0.131, 0.049, 0.027],
  dirt: [0.125, 0.085, 0.048], cracked: [0.234, 0.198, 0.143], litter: [0.234, 0.124, 0.052], moss: [0.289, 0.173, 0.053],
  mud: [0.041, 0.021, 0.007], scree: [0.298, 0.243, 0.182], sand: [0.224, 0.171, 0.108], snow: [0.377, 0.377, 0.386],
  granite: [0.179, 0.147, 0.109], basalt: [0.015, 0.012, 0.009], sandstone: [0.51, 0.305, 0.167], limestone: [0.297, 0.268, 0.232],
  lichen: [0.066, 0.052, 0.036],
};
const SIZE = 512;

// Two texture arrays, built once the photos have loaded: colour with
// roughness in its alpha, and relief (normal maps). Until then, plain grey.
function placeholder(colour) {
  const n = LAYERS.length, d = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) d.set(colour ? [128, 128, 128, 200] : [128, 128, 255, 255], i * 4);
  const t = new THREE.DataArrayTexture(d, 1, 1, n);
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
const groundTex = { alb: { value: placeholder(true) }, nrm: { value: placeholder(false) } };
let loading = false;
function loadGround() {
  if (loading || typeof Image === 'undefined') return;
  loading = true;
  const n = LAYERS.length, A = new Uint8Array(SIZE * SIZE * 4 * n), Nn = new Uint8Array(SIZE * SIZE * 4 * n);
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const pix = (url) => new Promise((res, rej) => { const im = new Image(); im.onload = () => { cx.drawImage(im, 0, 0, SIZE, SIZE); res(cx.getImageData(0, 0, SIZE, SIZE).data); }; im.onerror = rej; im.src = url; });
  (async () => {
    for (let i = 0; i < n; i++) {
      const name = LAYERS[i][0], u = URLS[name];
      const [c, nm, r] = await Promise.all([pix(u.c), pix(u.n), pix(u.r)]);
      const o = i * SIZE * SIZE * 4;
      for (let k = 0; k < SIZE * SIZE * 4; k += 4) {
        A[o + k] = c[k]; A[o + k + 1] = c[k + 1]; A[o + k + 2] = c[k + 2]; A[o + k + 3] = r[k];
        Nn[o + k] = nm[k]; Nn[o + k + 1] = nm[k + 1]; Nn[o + k + 2] = nm[k + 2]; Nn[o + k + 3] = 255;
      }
    }
    const make = (data, srgb) => {
      const t = new THREE.DataArrayTexture(data, SIZE, SIZE, n);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    groundTex.alb.value = make(A, true);
    groundTex.nrm.value = make(Nn, false);
  })().catch((e) => console.warn('ground textures failed to load', e));
}

// LOOK (look.js, LOOK.md): the ground's own switches. x: micro-relief on (1) or
// off (0, the Low preset); y: the night's frost (0..1); z, w spare. The detail
// picture (lookmath.js detailNoise) is made once, 128 px for 2 m of ground.
export const groundLook = { uLookGround: { value: new Float32Array([1, 0, 0, 0]) }, tLookDetail: { value: null } };
function lookDetailTexture() {
  if (groundLook.tLookDetail.value) return groundLook.tLookDetail.value;
  const t = new THREE.DataTexture(detailNoise(128), 128, 128, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  groundLook.tLookDetail.value = t;
  return t;
}
// end LOOK
const v3 = (a) => `vec3(${a.map((x) => x.toFixed(3)).join(', ')})`;
const HEAD = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tAlb;   // colour (rgb), roughness (a)
uniform sampler2DArray tNrm;   // relief: normal maps, OpenGL style
uniform vec4 uCam;             // camera position (xyz, m), clock (w, s): main.js
uniform vec4 uWeather;         // wetness (x), puddle fill (y), snow pile-up (z), rain ripples (w)
varying vec4 vMat;   // soil, sand, gravel, rock (chunkgen.js)
varying vec4 vBio;   // grass, snow, moisture, temperature (°C)
varying vec4 vGeo;   // volcanic, layered rock (1 hard bed, 0.45 soft), wet, 1 - hollow
varying vec3 vTex;
varying vec3 vNrmW;
varying vec3 vAbs;
varying float vDist;
vec3 gNrm;           // the ground's normal with the photos' relief (world space)
float gRough;
#define GROUND_MIST
float gMist;         // mist lying here, 0..1, drawn in the fog stage (materials.js)
// GROUND OVERLAY (groundoverlay.js): burnt ground (fire.js) and puddle depth (puddles.js)
uniform sampler2D tBurn; uniform vec4 uBurnC; uniform vec3 uBurnE; uniform vec3 uBurnN;
uniform sampler2D tPud;  uniform vec4 uPudC;  uniform vec3 uPudE;  uniform vec3 uPudN;
uniform sampler2D tRoad; uniform vec4 uRoadC; uniform vec3 uRoadE; uniform vec3 uRoadN;   // ROADS hook (roads.js): the worn track
varying vec3 vRelG;  // position from the camera (precise, unlike vAbs)
uniform vec4 uLookGround;      // LOOK (look.js): micro-relief on, the night's frost
uniform sampler2D tLookDetail; // LOOK: generated micro-relief (lookmath.js detailNoise)

const int NL = ${LAYERS.length};
const vec3 AVG[NL] = vec3[NL](${LAYERS.map(([n]) => v3(AVG[n])).join(', ')});
const float NST[NL] = float[NL](${LAYERS.map(([, s]) => s.toFixed(2)).join(', ')});
${LAYERS.map(([n], i) => `#define L_${n.toUpperCase()} ${i}`).join('\n')}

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
// same, for the true position (large patterns only)
float gNoiseAbs(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  i = mod(i, 4093.0);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1, 0, 0)), f.x), mix(gHash(i + vec3(0, 1, 0)), gHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0, 0, 1)), gHash(i + vec3(1, 0, 1)), f.x), mix(gHash(i + vec3(0, 1, 1)), gHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float gLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// turned by 53 degrees (3-4-5 triangle) and shrunk by 5: whole numbers keep
// the 4096 m wrap of the texture position seamless
vec2 gTurn(vec2 v) { return vec2(3.0 * v.x - 4.0 * v.y, 4.0 * v.x + 3.0 * v.y); }
vec2 gTurnBack(vec2 t) { return vec2(3.0 * t.x + 4.0 * t.y, -4.0 * t.x + 3.0 * t.y) * 0.2; }

vec3 gdx, gdy;   // how fast the texture position changes across the screen

// One photo layer projected from three sides at one size: colour and
// roughness (A), and the ground normal tilted by the photo's relief (N,
// unnormalised; "whiteout" blend). turned: the 53-degree turned variant.
void triLayer(float L, float sc, bool turned, vec3 bw, vec3 nW, float nst, out vec4 A, out vec3 N) {
  A = vec4(0.0); N = vec3(0.0);
  if (bw.x > 0.02) {
    vec2 uv = vTex.zy * sc, dx = gdx.zy * sc, dy = gdy.zy * sc;
    if (turned) { uv = gTurn(uv); dx = gTurn(dx); dy = gTurn(dy); }
    A += textureGrad(tAlb, vec3(uv, L), dx, dy) * bw.x;
    vec3 t = textureGrad(tNrm, vec3(uv, L), dx, dy).xyz * 2.0 - 1.0;
    if (turned) t.xy = gTurnBack(t.xy);
    t = vec3(t.xy * nst + nW.zy, abs(t.z) * nW.x);
    N += t.zyx * bw.x;
  }
  if (bw.y > 0.02) {
    vec2 uv = vTex.xz * sc, dx = gdx.xz * sc, dy = gdy.xz * sc;
    if (turned) { uv = gTurn(uv); dx = gTurn(dx); dy = gTurn(dy); }
    A += textureGrad(tAlb, vec3(uv, L), dx, dy) * bw.y;
    vec3 t = textureGrad(tNrm, vec3(uv, L), dx, dy).xyz * 2.0 - 1.0;
    if (turned) t.xy = gTurnBack(t.xy);
    t = vec3(t.xy * nst + nW.xz, abs(t.z) * nW.y);
    N += t.xzy * bw.y;
  }
  if (bw.z > 0.02) {
    vec2 uv = vTex.xy * sc, dx = gdx.xy * sc, dy = gdy.xy * sc;
    if (turned) { uv = gTurn(uv); dx = gTurn(dx); dy = gTurn(dy); }
    A += textureGrad(tAlb, vec3(uv, L), dx, dy) * bw.z;
    vec3 t = textureGrad(tNrm, vec3(uv, L), dx, dy).xyz * 2.0 - 1.0;
    if (turned) t.xy = gTurnBack(t.xy);
    t = vec3(t.xy * nst + nW.xy, abs(t.z) * nW.z);
    N += t.xyz * bw.z;
  }
  A /= max(dot(bw, step(vec3(0.02), bw)), 1e-3);
}
`;

const BODY = /* glsl */`
  vec3 nW = normalize(vNrmW);
  vec3 bw = pow(abs(nW), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  vec3 P = vTex;
  gdx = dFdx(P); gdy = dFdy(P);
  vec3 upW = normalize(vAbs);
  float slope = dot(nW, upW);                       // 1 flat, 0 a cliff
  float hgt = length(vAbs) - ${R.toFixed(1)};       // height above sea level
  float M = vBio.z, Tc = vBio.w;
  float volc = vGeo.x, sed = vGeo.y, wetG = vGeo.z, hollow = 1.0 - vGeo.w;
  // facing the nearer pole (+1) or the equator (-1): pole-facing slopes get the least sun
  vec3 poleT = vec3(0.0, 1.0, 0.0) - upW * upW.y;
  float pf = dot(nW, poleT / max(length(poleT), 1e-4)) * sign(upW.y);
  float shade = clamp(pf * 2.5, -1.0, 1.0);

  // noises; each fades to its middle value where it would be smaller than a pixel
  float n4 = mix(gNoise(P * 0.25, 1024.0), 0.5, smoothstep(60.0, 250.0, vDist));
  float n16 = mix(gNoise(P * (1.0 / 16.0), 256.0), 0.5, smoothstep(400.0, 1500.0, vDist));
  float n64 = mix(gNoise(P * (1.0 / 64.0), 64.0), 0.5, smoothstep(1500.0, 6000.0, vDist));
  float n256 = mix(gNoise(P * (1.0 / 256.0), 16.0), 0.5, smoothstep(6000.0, 25000.0, vDist));
  float nKm = mix(gNoiseAbs(vAbs * (1.0 / 900.0)), 0.5, smoothstep(20000.0, 80000.0, vDist)) * 0.6
            + mix(gNoiseAbs(vAbs * (1.0 / 3700.0)), 0.5, smoothstep(80000.0, 300000.0, vDist)) * 0.4;
  float nReg = gNoiseAbs(vAbs * (1.0 / 60000.0));   // regions tens of km across
  float nMix = n64 * 0.6 + n16 * 0.4;

  float W[NL];
  vec3 TGT[NL];
  for (int i = 0; i < NL; i++) { W[i] = 0.0; TGT[i] = AVG[i]; }

  // ---------- bare rock ----------
  float wr = vMat.w;
  float rk = smoothstep(0.15, 0.85, wr + (nMix - 0.5) * 0.55 + (n4 - 0.5) * 0.12 * wr * (1.0 - wr) * 4.0);
  rk = max(rk, smoothstep(0.42, 0.25, slope) * step(0.02, wr));   // true cliffs stay rock
  float vk = smoothstep(0.3, 0.6, volc);                          // volcanic cones: dark grey to black (belts reach 0.25 at most)
  float sk = smoothstep(0.08, 0.3, sed) * (1.0 - vk);             // layered: sandstone or limestone
  float arid = 1.0 - smoothstep(0.28, 0.55, M + (nReg - 0.5) * 0.25);
  float sandK = sk * mix(0.25, 1.0, arid), limeK = sk - sandK;
  float granK = max(0.0, 1.0 - vk - sk);
  float lichen = smoothstep(0.35, 0.7, M) * (1.0 - smoothstep(16.0, 26.0, Tc)) * smoothstep(0.25, 0.75, slope + (n16 - 0.5) * 0.4);
  W[L_GRANITE] = rk * granK * (1.0 - lichen);
  W[L_LICHEN] = rk * (granK + limeK * 0.6) * lichen;
  W[L_LIMESTONE] = rk * limeK * (1.0 - lichen * 0.6);
  W[L_SANDSTONE] = rk * sandK;
  W[L_BASALT] = rk * vk;
  // rock colours: beds of the layered rock each have their own shade
  float bed = floor(hgt / 25.0), hb = gHash(vec3(bed, bed * 0.37, 1.7)), soft = 1.0 - smoothstep(0.55, 0.85, sed);
  vec3 granC = mix(vec3(0.25, 0.235, 0.22), vec3(0.20, 0.20, 0.205), nKm) * (0.85 + 0.3 * n256);
  vec3 sandC = hb < 0.33 ? vec3(0.36, 0.13, 0.055) : hb < 0.7 ? vec3(0.45, 0.28, 0.11) : vec3(0.52, 0.42, 0.28);
  sandC = mix(sandC, sandC * vec3(0.75, 0.6, 0.55), soft * 0.6);           // soft beds: darker, redder shale
  vec3 limeC = mix(vec3(0.50, 0.48, 0.43), vec3(0.40, 0.385, 0.35), hb) * mix(1.0, 0.8, soft);
  vec3 basC = mix(vec3(0.05, 0.048, 0.047), vec3(0.11, 0.10, 0.095), n256 * 0.6 + hb * 0.2);
  // high mountain rock: dark slate and schist, blue-grey, split in thin layers
  float slateK = smoothstep(700.0, 1800.0, hgt + (nKm - 0.5) * 800.0) * (1.0 - sk) * (1.0 - vk);
  vec3 slateC = mix(vec3(0.085, 0.09, 0.10), vec3(0.13, 0.13, 0.135), n256 * 0.6 + hb * 0.4);
  granC = mix(granC, slateC, slateK);
  // obsidian: glassy black where the cones' lava is youngest, in tongues
  float obsK = vk * smoothstep(0.8, 0.97, volc) * smoothstep(0.45, 0.65, n64 * 0.7 + n16 * 0.3);
  basC = mix(basC, vec3(0.012, 0.011, 0.014), obsK);
  TGT[L_GRANITE] = granC; TGT[L_SANDSTONE] = sandC; TGT[L_LIMESTONE] = limeC; TGT[L_BASALT] = basC;
  TGT[L_LICHEN] = mix(granC, limeC, limeK / max(granK + limeK, 1e-3)) * vec3(0.95, 1.0, 0.9);
  vec3 rockC = (granC * granK + sandC * sandK + limeC * limeK + basC * vk) / max(granK + sandK + limeK + vk, 1e-3);

  // ---------- loose ground: sand, scree, soils ----------
  vec3 oth = vMat.xyz;
  float os = oth.x + oth.y + oth.z;
  if (os < 0.001) { oth = vec3(1.0, 0.0, 0.0); os = 1.0; }
  oth /= os;
  float loose = 1.0 - rk;
  // scree: the gravel weight, plus fans at the foot of steep rock (concave, moderately steep)
  float fan = smoothstep(0.55, 0.72, slope) * (1.0 - smoothstep(0.82, 0.93, slope)) * smoothstep(0.02, 0.25, hollow)
            * smoothstep(0.1, 0.5, wr + sed + volc * 0.5 + smoothstep(600.0, 1600.0, hgt));
  float scree = clamp(oth.z + fan * 0.8 + (n16 - 0.5) * 0.3 * oth.z, 0.0, 1.0);
  float sandW = oth.y * (1.0 - scree);
  float soilW = max(0.0, 1.0 - scree - sandW);
  W[L_SCREE] = loose * scree;
  TGT[L_SCREE] = rockC * 1.1 + 0.02;
  W[L_SAND] = loose * sandW;
  float desertSand = smoothstep(8.0, 20.0, Tc) * arid;
  TGT[L_SAND] = mix(vec3(0.36, 0.31, 0.22), mix(vec3(0.46, 0.24, 0.11), vec3(0.50, 0.36, 0.19), nKm), desertSand) * (0.9 + 0.2 * n256);

  // soil kinds, by climate, shade and water
  float forest = smoothstep(0.42, 0.65, M + (nKm - 0.5) * 0.3) * smoothstep(-3.0, 5.0, Tc) * (1.0 - smoothstep(28.0, 34.0, Tc))
               * smoothstep(0.7, 0.85, slope) * smoothstep(0.2, 0.5, nKm + 0.2);
  float sLat = smoothstep(19.0, 25.0, Tc) * smoothstep(0.4, 0.65, M);
  float sDry = 1.0 - smoothstep(0.2, 0.42, M + (n256 - 0.5) * 0.15);
  float sCrack = smoothstep(0.24, 0.1, M) * smoothstep(10.0, 18.0, Tc) * smoothstep(0.9, 0.97, slope) * smoothstep(0.35, 0.65, n64 + nKm * 0.3);
  float sMud = smoothstep(0.35, 0.85, wetG + (n16 - 0.5) * 0.3);
  float sMoss = smoothstep(0.45, 0.78, M + wetG * 0.35) * (1.0 - smoothstep(14.0, 27.0, Tc) * (1.0 - forest * 0.5)) * smoothstep(-0.1, 0.55, shade + hollow * 0.45 + forest * 0.3 + (n16 - 0.5) * 0.55 + (n4 - 0.5) * 0.3);
  float sLit = forest * smoothstep(0.18, 0.58, n64 * 0.55 + n16 * 0.3 + n4 * 0.15) * 1.4;
  // peat bogs: cool, wet, flat or hollow ground; dark peat under green-ochre sphagnum
  float bog = smoothstep(0.5, 0.75, M + wetG * 0.25 + hollow * 0.2) * smoothstep(-6.0, 0.0, Tc) * (1.0 - smoothstep(9.0, 16.0, Tc))
            * smoothstep(0.94, 0.985, slope) * smoothstep(0.35, 0.6, nKm + n256 * 0.3) * (1.0 - forest * 0.6);
  sMoss += bog * 1.5; sMud += bog * 0.5;
  float sHum = 0.35 + 0.4 * (1.0 - sDry);
  float ssum = sLat + sDry + sCrack + sMud + sMoss + sLit + sHum;
  float sw = loose * soilW / ssum;
  // grass on the soil, patchy, thinning in forests and on dry or steep ground
  // (volcanic cones: young ash and cinders, little grass)
  float gw = vBio.x * (1.0 - rk * 0.9) * (1.0 - 0.5 * forest) * (1.0 - 0.65 * vk) * (1.0 - 0.6 * bog);
  float wetP = clamp(smoothstep(0.15, 0.8, M) + wetG * 0.6 + (nKm - 0.5) * 0.8 + (n256 - 0.5) * 0.4, 0.0, 1.0);
  float cover = smoothstep(0.0, 0.75, gw + (n64 - 0.5) * 0.45 + (n16 - 0.5) * 0.25 + (n4 - 0.5) * 0.08 - (1.0 - wetP) * 0.12);
  // footpaths: thin winding lines of bare earth on gentle grassy ground, near the eye
  // (worked out everywhere: screen-space slopes need every pixel to take part)
  float pn = gNoiseAbs(vAbs * (1.0 / 140.0)), pw = fwidth(pn);
  float pth = (1.0 - smoothstep(0.004, 0.004 + pw * 1.5, abs(pn - 0.5))) * smoothstep(0.93, 0.98, slope)
            * smoothstep(0.55, 0.7, gNoiseAbs(vAbs * (1.0 / 1500.0) + 7.0)) * (1.0 - smoothstep(250.0, 400.0, vDist));
  cover *= 1.0 - pth;
  float soilShare = sw * (1.0 - cover);
  W[L_LATERITE] = soilShare * sLat; W[L_DIRT] = soilShare * sDry + sw * pth * 3.0; W[L_CRACKED] = soilShare * sCrack;
  W[L_MUD] = soilShare * sMud; W[L_MOSS] = soilShare * sMoss; W[L_LITTER] = soilShare * sLit; W[L_HUMUS] = soilShare * sHum;
  TGT[L_HUMUS] = vec3(0.085, 0.06, 0.04) * (0.85 + 0.3 * n64);
  TGT[L_LATERITE] = vec3(0.30, 0.10, 0.045) * (0.85 + 0.3 * n64);
  TGT[L_DIRT] = mix(vec3(0.30, 0.23, 0.15), vec3(0.22, 0.16, 0.10), M) * (0.9 + 0.2 * n64);
  TGT[L_CRACKED] = mix(vec3(0.40, 0.31, 0.20), vec3(0.42, 0.25, 0.14), desertSand) * (0.9 + 0.2 * n256);
  TGT[L_LITTER] = mix(vec3(0.16, 0.085, 0.035), vec3(0.20, 0.13, 0.05), n256);
  TGT[L_MOSS] = mix(vec3(0.07, 0.12, 0.03), mix(vec3(0.13, 0.15, 0.04), vec3(0.16, 0.09, 0.04), n16), bog) * (0.8 + 0.4 * n64);
  TGT[L_MUD] = mix(vec3(0.06, 0.045, 0.032), vec3(0.035, 0.024, 0.016), bog);
  TGT[L_HUMUS] = mix(TGT[L_HUMUS], vec3(0.045, 0.03, 0.02), bog);
  // grass colour: moisture, temperature and patches of several sizes
  float dryness = 1.0 - wetP;
  float warm = smoothstep(4.0, 22.0, Tc), cold = 1.0 - smoothstep(-4.0, 6.0, Tc);
  vec3 dryG = vec3(0.32, 0.27, 0.10), midG = vec3(0.14, 0.19, 0.05), lushG = vec3(0.05, 0.12, 0.03);
  vec3 gT = wetP < 0.5 ? mix(dryG, midG, wetP * 2.0) : mix(midG, lushG, wetP * 2.0 - 1.0);
  gT = mix(gT, gT * vec3(1.15, 1.0, 0.8), warm * dryness);
  gT = mix(gT, vec3(0.15, 0.14, 0.07), cold * 0.6);                        // tundra: brown-olive
  gT = mix(gT, gT * vec3(1.35, 1.15, 0.7), smoothstep(0.5, 0.8, nKm) * 0.8);
  gT *= (0.75 + 0.5 * n256) * (0.8 + 0.4 * n64);
  gT *= vec3(1.0 + 0.3 * (n16 - 0.5), 1.0, 1.0 - 0.3 * (n16 - 0.5));
  float dg = smoothstep(0.45, 0.8, dryness + (n64 - 0.5) * 0.3);           // steppe and savanna: dry gold grass
  W[L_GRASS] = sw * cover * (1.0 - dg); W[L_DRYGRASS] = sw * cover * dg;
  TGT[L_GRASS] = gT;
  TGT[L_DRYGRASS] = mix(vec3(0.40, 0.32, 0.14), vec3(0.33, 0.30, 0.15), n256) * mix(1.0, 0.8, cold);

  // volcanic ground: loose sand, soil and scree are dark ash and cinders (the
  // dry-land sand colour used to show here as pink-brown streaks between the rock)
  // ash steppes: dry ground across volcanic belts is grey-ochre
  float ashK = smoothstep(0.02, 0.12, volc) * (1.0 - vk) * smoothstep(0.35, 0.75, dryness);
  vec3 ashC = mix(vec3(0.30, 0.27, 0.20), vec3(0.24, 0.23, 0.20), n64);
  TGT[L_DRYGRASS] = mix(TGT[L_DRYGRASS], ashC * 1.05, ashK * 0.7);
  TGT[L_DIRT] = mix(TGT[L_DIRT], ashC * 0.9, ashK);
  TGT[L_SAND] = mix(TGT[L_SAND], ashC, ashK * 0.8);
  vec3 ash = mix(vec3(0.055, 0.05, 0.048), vec3(0.11, 0.085, 0.07), n64 * 0.7 + hb * 0.3);
  TGT[L_SAND] = mix(TGT[L_SAND], ash, vk);
  TGT[L_DIRT] = mix(TGT[L_DIRT], ash * 1.3, vk);
  TGT[L_CRACKED] = mix(TGT[L_CRACKED], ash * 1.5, vk);
  TGT[L_HUMUS] = mix(TGT[L_HUMUS], ash * 0.9, vk * 0.7);
  TGT[L_LATERITE] = mix(TGT[L_LATERITE], ash * 1.2, vk * 0.7);

  // ---------- snow: climate snow + live fallen snow accumulation (hollows & flat ground first) ----------
  float snowT = Tc - 3.0 * max(shade, 0.0) + 1.5 * max(-shade, 0.0) - 5.0 * hollow + (nMix - 0.5) * 3.0;
  float sn = (1.0 - smoothstep(-5.0, 0.0, snowT)) * smoothstep(0.3, 0.55, slope + hollow * 0.3);
  sn *= 1.0 - 0.7 * forest * (1.0 - smoothstep(-12.0, -6.0, snowT));   // the canopy catches most snow: thin under trees, unless deep winter
  if (uWeather.z > 0.002) {
    float drift = smoothstep(0.28, 0.72, slope + hollow * 0.35 + (n4 - 0.5) * 0.22);
    float pile = smoothstep(1.0 - uWeather.z * 1.18, 1.0 - uWeather.z * 0.52, drift + 0.12 * n16);
    float fallSn = pile * uWeather.z * (1.0 - 0.24 * forest * (1.0 - uWeather.z)) * smoothstep(-1.5, 0.2, hgt);
    sn = max(sn, clamp(fallSn, 0.0, 1.0));
  }
  for (int i = 0; i < NL; i++) W[i] *= 1.0 - sn;
  W[L_SNOW] = sn;
  TGT[L_SNOW] = vec3(0.80, 0.82, 0.86);

  // ---------- read the photos ----------
  float wsum = 0.0;
  for (int i = 0; i < NL; i++) { if (W[i] < 0.03) W[i] = 0.0; wsum += W[i]; }
  vec3 col = vec3(0.0);
  vec3 nAcc = vec3(0.0);
  float rough = 0.0, topW = 0.0; int top = 0;
  float nearF = 1.0 - smoothstep(400.0, 700.0, vDist);     // near: 4 m and 12.8 m sizes, with relief
  float farF = smoothstep(400.0, 700.0, vDist) * (1.0 - smoothstep(6000.0, 14000.0, vDist));
  float nrmF = 1.0 - smoothstep(150.0, 600.0, vDist);
  for (int i = 0; i < NL; i++) {
    if (W[i] <= 0.0) continue;
    float w = W[i] / wsum, L = float(i);
    if (w > topW) { topW = w; top = i; }
    vec4 A = vec4(AVG[i], 0.85);
    vec3 Nn = nW;
    if (nearF > 0.0) {
      vec4 a1, a2; vec3 m1, m2;
      triLayer(L, 0.25, false, bw, nW, NST[i], a1, m1);
      triLayer(L, 1.0 / 64.0, true, bw, nW, NST[i], a2, m2);
      float k = 0.25 + 0.4 * n16;
      A = mix(A, mix(a1, a2, k), nearF);
      Nn = normalize(mix(m1, m2, k));
    }
    if (farF > 0.0) {
      vec4 b1, b2; vec3 q1, q2;
      triLayer(L, 1.0 / 32.0, false, bw, nW, 0.0, b1, q1);
      triLayer(L, 1.0 / 512.0, true, bw, nW, 0.0, b2, q2);
      A = mix(A, mix(b1, b2, 0.45), farF);
    }
    // the photo's detail, in the colour this place wants
    vec3 c = A.rgb * (TGT[i] / AVG[i]);
    col += c * w;
    nAcc += mix(nW, Nn, nrmF) * w;
    rough += A.a * w;
  }
  // fine detail of the main layer close to the eye (1 m and 0.5 m micro-scale)
  float detF = 1.0 - smoothstep(18.0, 55.0, vDist);
  if (detF > 0.0 && topW > 0.0) {
    vec4 a3; vec3 m3;
    triLayer(float(top), 1.0, false, bw, nW, NST[top] * 1.25, a3, m3);
    col *= mix(1.0, clamp(gLum(a3.rgb) / max(gLum(AVG[top]), 1e-3), 0.35, 1.85), 0.55 * detF);
    nAcc = mix(nAcc, normalize(m3), 0.52 * detF);
    float microF = 1.0 - smoothstep(5.0, 18.0, vDist);
    if (microF > 0.0) {
      vec4 a4; vec3 m4;
      triLayer(float(top), 2.0, true, bw, nW, NST[top] * 1.15, a4, m4);
      col *= mix(1.0, clamp(gLum(a4.rgb) / max(gLum(AVG[top]), 1e-3), 0.45, 1.65), 0.35 * microF);
      nAcc = mix(nAcc, normalize(m4), 0.32 * microF);
    }
  }
  // far away the trees are no longer drawn: forested ground takes the canopy's
  // dark green (rainforest deepest, dry woods and cold taiga duller), so
  // forests still show from the air and from orbit
  float canopyF = forest * (1.0 - rk) * (1.0 - sn) * smoothstep(1500.0, 6000.0, vDist);
  vec3 canopy = mix(vec3(0.030, 0.050, 0.022), vec3(0.016, 0.040, 0.014), smoothstep(18.0, 26.0, Tc) * smoothstep(0.5, 0.8, M));
  canopy = mix(canopy, vec3(0.028, 0.040, 0.030), cold) * (0.8 + 0.4 * nKm);
  col = mix(col, canopy, canopyF * 0.85);
  // GROUND OVERLAY: burnt ground near the player (fire.js) - char, with grey ash in patches
  if (uBurnC.w > 0.0 && vDist < uBurnC.w * 0.5) {
    vec3 bq = vRelG - uBurnC.xyz;
    vec2 bt = vec2(dot(bq, uBurnE), dot(bq, uBurnN)) / uBurnC.w + 0.5;
    float burnV = texture(tBurn, bt).r;
    float bEdge = 1.0 - smoothstep(0.42, 0.5, max(abs(bt.x - 0.5), abs(bt.y - 0.5)));
    float burnK = smoothstep(0.25, 0.7, burnV + (n4 - 0.5) * 0.35) * bEdge * (1.0 - sn);
    if (burnK > 0.003) {
      float ashK = smoothstep(0.62, 0.8, n4 * 0.7 + n16 * 0.3) * smoothstep(0.85, 1.0, burnV);
      vec3 charC = mix(vec3(0.018, 0.016, 0.014), vec3(0.16, 0.155, 0.15), ashK);
      col = mix(col, charC, burnK * 0.92);
      rough = mix(rough, 0.95, burnK);
    }
  }
  // ROADS hook (roads.js): the Founder Roads' worn track near the player - bare, packed earth, faint
  if (uRoadC.w > 0.0 && vDist < uRoadC.w * 0.5) {
    vec3 rq = vRelG - uRoadC.xyz;
    vec2 rt = vec2(dot(rq, uRoadE), dot(rq, uRoadN)) / uRoadC.w + 0.5;
    float roadV = texture(tRoad, rt).r;
    float rEdge = 1.0 - smoothstep(0.42, 0.5, max(abs(rt.x - 0.5), abs(rt.y - 0.5)));
    float roadK = smoothstep(0.12, 0.8, roadV + (n4 - 0.5) * 0.3) * rEdge * (1.0 - sn * 0.8) * (1.0 - rk * 0.6);
    if (roadK > 0.003) {
      vec3 trackC = mix(vec3(0.13, 0.105, 0.08), vec3(0.19, 0.16, 0.12), n16) * (0.85 + 0.3 * n4);
      col = mix(col, trackC, roadK * 0.55);
      rough = mix(rough, 0.92, roadK * 0.5);
    }
  }
  // LOOK (look.js): hoarfrost on cold nights (uLookGround.y: the night's frost, gone
  // once the sun is well up): a pale rime on flat and gently sloping ground where the
  // night takes it below freezing; and cold ground loses its colour (cool, greyer)
  {
    float frostK = uLookGround.y * (1.0 - smoothstep(-3.0, 2.5, Tc - 6.0 * uLookGround.y + (n16 - 0.5) * 3.0))
                 * smoothstep(0.55, 0.9, slope) * (1.0 - sn) * (1.0 - wetG * 0.7) * (1.0 - uWeather.x);
    if (frostK > 0.003) {
      col = mix(col, vec3(0.55, 0.60, 0.66) * (0.85 + 0.3 * n4), frostK * 0.6);
      rough = mix(rough, 0.5, frostK * 0.6);
    }
    float coldK = (1.0 - smoothstep(-8.0, 6.0, Tc)) * (1.0 - sn) * (1.0 - rk) * 0.25;
    col = mix(col, vec3(gLum(col)) * vec3(0.95, 0.98, 1.05), coldK);
  }
  // wet ground: water-edge wetness + live rain wetness (darker and smoother)
  float rainWet = uWeather.x * (1.0 - sn);
  float wetD = max(wetG * (1.0 - rk) * (1.0 - sn), rainWet * (1.0 - rk * 0.35));
  col *= mix(1.0, 0.60, wetD);
  rough = mix(rough, max(0.18, rough * 0.42), wetD);
  // rainwater pools gathering in flat hollows & micro-depressions, with live raindrop ripples
  float puddleK = 0.0;
  // GROUND OVERLAY: water standing in the real hollows round the player (puddles.js), m deep
  float pudD = 0.0, pudIn = 0.0;
  if (uPudC.w > 0.0) {
    vec3 pq = vRelG - uPudC.xyz;
    vec2 pt = vec2(dot(pq, uPudE), dot(pq, uPudN)) / uPudC.w + 0.5;
    pudIn = 1.0 - smoothstep(0.4, 0.5, max(abs(pt.x - 0.5), abs(pt.y - 0.5)));
    pudD = texture(tPud, pt).r * 0.25 * step(0.001, pudIn);
  }
  if ((uWeather.y > 0.02 || pudD > 0.0) && vDist < 130.0) {
    float flatG = smoothstep(0.90, 0.98, slope);
    float aboveSea = smoothstep(-0.5, 0.5, hgt);
    float pDistF = 1.0 - smoothstep(75.0, 130.0, vDist);
    float microH = 0.55 * (1.0 - n4) + 0.30 * (1.0 - n16) + 0.35 * hollow;
    float thresh = mix(0.76, 0.44, uWeather.y);
    puddleK = smoothstep(thresh - 0.045, thresh + 0.045, microH) * flatG * aboveSea * (1.0 - sn) * pDistF;
    // GROUND OVERLAY: where the real hollows are known, the water stands there instead
    puddleK = mix(puddleK, smoothstep(0.002, 0.012, pudD + (n4 - 0.5) * 0.006) * aboveSea * (1.0 - sn), pudIn);
    if (puddleK > 0.005) {
      // Flat pool surface reflects the sky & darkens the submerged mud/stone underneath
      nAcc = mix(nAcc, upW, puddleK * 0.97);
      rough = mix(rough, 0.035, puddleK);
      vec3 vDirW = normalize(uCam.xyz - vAbs);
      float fres = pow(1.0 - max(dot(upW, vDirW), 0.0), 3.4);
      float slP = smoothstep(-0.12, 0.18, dot(upW, apB.xyz));
      vec3 skyRefl = mix(vec3(0.015, 0.025, 0.04), apC.rgb * 0.42, slP);
      col = mix(col, mix(col * 0.30, skyRefl, 0.16 + 0.58 * fres), puddleK);
      // Concentric expanding raindrop ripples while actively raining
      if (uWeather.w > 0.01 && vDist < 42.0) {
        vec3 tX = normalize(abs(upW.y) < 0.9 ? cross(vec3(0.0, 1.0, 0.0), upW) : cross(vec3(1.0, 0.0, 0.0), upW));
        vec3 tZ = cross(upW, tX);
        vec2 rp = vec2(dot(P, tX), dot(P, tZ)) * 1.45;
        vec2 ripGrad = vec2(0.0);
        float rt = uCam.w * 2.1;
        for (int ri = 0; ri < 2; ri++) {
          vec2 cell = floor(rp + float(ri) * 0.53);
          vec2 f = fract(rp + float(ri) * 0.53);
          float h1 = gHash(vec3(cell, float(ri) * 19.3 + 3.1));
          float h2 = gHash(vec3(cell.yx, float(ri) * 31.7 + 7.4));
          vec2 ctr = vec2(0.2 + 0.6 * h1, 0.2 + 0.6 * h2);
          float ph = fract(rt * (0.75 + 0.5 * h2) + h1 * 6.283);
          vec2 d = f - ctr;
          float dist = length(d);
          float ringR = ph * 0.48;
          float env = exp(-abs(dist - ringR) * 24.0) * (1.0 - ph) * smoothstep(0.01, 0.06, dist);
          float wave = cos((dist - ringR) * 56.0) * env;
          ripGrad += (d / max(dist, 1e-3)) * wave;
        }
        float rAmp = uWeather.w * puddleK * (1.0 - smoothstep(18.0, 42.0, vDist)) * 0.36;
        nAcc = normalize(nAcc + (tX * ripGrad.x + tZ * ripGrad.y) * rAmp);
      }
    }
  }
  // LOOK (look.js): generated micro-relief near the eye (a tiling noise picture 2 m
  // across, from three sides): fine bumps in the light, small hollows a shade darker,
  // and a roughness that varies, so no patch of ground has one flat sheen
  {
    float lookDetF = uLookGround.x * (1.0 - smoothstep(10.0, 28.0, vDist)) * (1.0 - puddleK);
    if (lookDetF > 0.003) {
      vec4 tx = textureGrad(tLookDetail, P.zy * 0.5, gdx.zy * 0.5, gdy.zy * 0.5);
      vec4 ty = textureGrad(tLookDetail, P.xz * 0.5, gdx.xz * 0.5, gdy.xz * 0.5);
      vec4 tz = textureGrad(tLookDetail, P.xy * 0.5, gdx.xy * 0.5, gdy.xy * 0.5);
      vec3 pert = vec3(0.0, tx.y - 0.5, tx.x - 0.5) * bw.x + vec3(ty.x - 0.5, 0.0, ty.y - 0.5) * bw.y + vec3(tz.x - 0.5, tz.y - 0.5, 0.0) * bw.z;
      nAcc = normalize(normalize(nAcc) - pert * 0.45 * lookDetF);
      float rv = tx.z * bw.x + ty.z * bw.y + tz.z * bw.z;
      float hv = tx.w * bw.x + ty.w * bw.y + tz.w * bw.z;
      rough += (rv - 0.5) * 0.3 * lookDetF;
      col *= 1.0 + (hv - 0.5) * 0.22 * lookDetF;
    }
  }
  // obsidian is glass: smooth and shiny
  rough = mix(rough, 0.12, obsK * W[L_BASALT] / max(wsum, 1e-3));
  // under water: sunlight focused by the waves into moving bright nets (caustics),
  // fading with depth
  if (wetG > 0.98 && hgt < 0.5) {
    float depth = max(-hgt, 0.5), t = uCam.w;
    vec2 cp = vec2(dot(vAbs, vec3(0.83, 0.0, 0.56)), dot(vAbs, vec3(-0.31, 0.95, 0.0))) * 0.45;
    float c1 = gNoise(vec3(cp, t * 0.35), 4096.0), c2 = gNoise(vec3(cp * 1.37 + 5.1, -t * 0.29), 4096.0);
    float caus = pow(1.0 - abs(c1 - c2), 7.0);
    float sunUp = max(dot(upW, apB.xyz), 0.0);
    col *= 1.0 + 2.2 * caus * exp(-depth / 9.0) * sunUp * (1.0 - smoothstep(30.0, 80.0, vDist));
  }
  // mist in hollows and valleys and over wet ground, seen from a little way off
  gMist = clamp(smoothstep(0.05, 0.6, hollow) * 0.6 + wetG * 0.25 + bog * 0.3, 0.0, 1.0)
        * smoothstep(0.45, 0.85, M) * smoothstep(120.0, 900.0, vDist) * (1.0 - smoothstep(20000.0, 60000.0, vDist))
        * apD.w * (0.6 + 0.4 * n256);
  gNrm = normalize(nAcc);
  gRough = clamp(rough, puddleK > 0.05 ? 0.04 : 0.3, 1.0);
  // DIG hook (see minerals.js DUG_LOOK): ore showing on dug faces (yellow: gold, sulphur;
  // grey: galena, jet's sheen; red: cinnabar), kept to the photo's detail by its brightness
  if (vOre.x + vOre.y + vOre.z > 0.004) {
    float oL = clamp(dot(col, vec3(0.3, 0.59, 0.11)) * 3.0, 0.45, 1.6);
    col = mix(col, vec3(0.62, 0.50, 0.14) * oL, clamp(vOre.x, 0.0, 1.0));
    col = mix(col, vec3(0.30, 0.31, 0.33) * oL, clamp(vOre.y, 0.0, 1.0));
    col = mix(col, vec3(0.52, 0.08, 0.06) * oL, clamp(vOre.z, 0.0, 1.0));
    gRough = mix(gRough, 0.35, clamp(vOre.y + vOre.x * 0.5, 0.0, 1.0));
  }
  // ORES (see minerals.js DUG_LOOK glo): gloamstone, a violet glassy crystal shading
  // into sickly green where it runs thick (LORE.md 6), glossy; it glows faintly (below)
  if (vGlo > 0.004) {
    float oL = clamp(dot(col, vec3(0.3, 0.59, 0.11)) * 3.0, 0.5, 1.5);
    vec3 gc = mix(vec3(0.30, 0.16, 0.42), vec3(0.30, 0.42, 0.16), smoothstep(0.55, 0.8, n4));
    col = mix(col, gc * oL, clamp(vGlo, 0.0, 1.0));
    gRough = mix(gRough, 0.2, clamp(vGlo, 0.0, 1.0));
  }
  diffuseColor.rgb = min(col, vec3(0.95));
`;

// Steep ground sees less of the sky, and hollows see less still.
const SKYVIS = /* glsl */`
  {
    float sv = mix(0.38, 1.0, smoothstep(0.15, 0.97, dot(normalize(vNrmW), normalize(vAbs))));
    sv *= 1.0 - 0.25 * clamp(1.0 - vGeo.w, 0.0, 1.0);
    reflectedLight.indirectDiffuse *= sv;
  }
`;

export function groundMaterial(uCam, uWeather) {
  loadGround();
  lookDetailTexture(); // LOOK
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const uniforms = { tAlb: groundTex.alb, tNrm: groundTex.nrm, uCam: { value: uCam }, uWeather: { value: uWeather || new Float32Array(4) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMat;\nattribute vec4 aBio;\nattribute vec4 aGeo;\nattribute vec3 aTex;\nuniform vec4 uCam;\nvarying vec4 vMat;\nvarying vec4 vBio;\nvarying vec4 vGeo;\nvarying vec3 vTex;\nvarying vec3 vNrmW;\nvarying vec3 vAbs;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vBio = aBio; vGeo = aGeo; vTex = aTex;\nvNrmW = normal;\n{ vec3 wRel = (modelMatrix * vec4(transformed, 1.0)).xyz; vDist = length(wRel); vAbs = uCam.xyz + wRel; }');
    // DIG hook (see minerals.js DUG_LOOK): the ore tint rides in the vertex colour as 1 + weight
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#ifndef USE_COLOR\nattribute vec3 color;\n#endif\nvarying vec3 vOre;\nvarying float vGlo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOre = max(color - 1.0, vec3(0.0));\nvGlo = max(-color.x, 0.0);'); // ORES: vGlo
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD + '\nvarying vec3 vOre;\nvarying float vGlo;') // DIG: vOre, ORES: vGlo
      // ORES: gloamstone faces glow faintly (seen at night and in caves)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.020, 0.010, 0.032) * clamp(vGlo, 0.0, 1.0);')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + BODY)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(gNrm, 0.0)).xyz);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SKYVIS);
    // GROUND OVERLAY hook (see groundoverlay.js)
    Object.assign(sh.uniforms, groundOverlay);
    Object.assign(sh.uniforms, groundLook); // LOOK hook
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRelG;')
      .replace('#include <project_vertex>', 'vRelG = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
  };
  m.customProgramCacheKey = () => 'moon-ground-7';   // LOOK: 7
  return m;
}
