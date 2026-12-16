// Foliage for the full-size moon's trees (plants.js): conifer needles, light
// through leaves, and bark relief.
// - Needles: the shared leaf sheet draws a needle spray as a few hair-thin
//   lines, which reads as black scribbles on full-height trees. Here a dense
//   frond is painted instead: a twig with side shoots, every shoot thickly set
//   with short needles, so a crown made of these cards reads as a solid,
//   ragged green mass, the way spruce and fir branches look.
// - Shadows: the sun's shadow map has texels of about 0.4 m, far too coarse
//   for needles: thin needles in it give striped shadows. Shadows are cast by
//   a filled outline of the frond instead, so a crown casts a soft blob.
// - Light: real leaves let light through (they glow green against the sun),
//   so a forest's inside is shaded but never black. The leaf materials get a
//   share of the sun that reaches them whichever way they face.
// - Bark relief: a normal map (Poly Haven "bark_brown_02", CC0; CREDITS.md).

import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import barkNormalUrl from '../../assets/textures/bark_n.jpg';

// The needle frond occupies tile 1 (top right) of the leaf sheet's 2 x 2
// layout, so the tree models' texture coordinates are mapped onto the whole
// frond picture.
function toTile1(t) {
  t.repeat.set(2, 2); t.offset.set(-1, 0);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function dataTexture(S, data, srgb) {
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// The frond's shape: a main twig along u, side shoots that shorten to the tip.
function frondAxes(S, rnd) {
  const ax = [];
  const y0 = S * 0.5, x0 = S * 0.02, x1 = S * 0.97;
  const main = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; main.push([x0 + (x1 - x0) * t, y0 + S * 0.03 * Math.sin(t * 3)]); }
  ax.push({ pts: main, nl: S * 0.045, w: S * 0.0045 });
  let side = 1;
  for (let x = S * 0.06; x < S * 0.9; x += S * (0.055 + rnd() * 0.02)) {
    const t = (x - x0) / (x1 - x0);
    const L = S * (0.36 * (1 - t) + 0.08) * (0.85 + rnd() * 0.3);
    const a = (0.75 + rnd() * 0.25) * side;            // forward and out
    const by = y0 + S * 0.03 * Math.sin(t * 3);
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const s = k / 6, bend = a * (1 - 0.35 * s);
      pts.push([x + Math.cos(bend) * L * s, by + Math.sin(bend) * L * s]);
    }
    ax.push({ pts, nl: S * 0.035, w: S * 0.003 });
    side = -side;
  }
  return ax;
}

// The painted frond (pale; the tree's own colour tints it), and its outline.
let NEEDLE = null, NEEDLE_SHADOW = null;
export function needleTexture() {
  if (NEEDLE) return NEEDLE;
  const S = 512, d = new Float32Array(S * S * 4);
  const rnd = mulberry32(31);
  // soft-edged stroke from (x0,y0) to (x1,y1), width w, tone v (0..1)
  const stroke = (x0, y0, x1, y1, w, v0, v1) => {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    const minx = Math.max(0, Math.floor(Math.min(x0, x1) - w - 1)), maxx = Math.min(S - 1, Math.ceil(Math.max(x0, x1) + w + 1));
    const miny = Math.max(0, Math.floor(Math.min(y0, y1) - w - 1)), maxy = Math.min(S - 1, Math.ceil(Math.max(y0, y1) + w + 1));
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
      const ex = x0 + dx * t - x, ey = y0 + dy * t - y;
      const ww = w * (1 - 0.6 * t);                      // needles taper to the tip
      const a = Math.max(0, Math.min(1, ww + 0.5 - Math.hypot(ex, ey)));
      if (a <= 0) continue;
      const v = v0 + (v1 - v0) * t, i = (y * S + x) * 4;
      d[i] = d[i] * (1 - a) + v * 0.86 * a; d[i + 1] = d[i + 1] * (1 - a) + v * a; d[i + 2] = d[i + 2] * (1 - a) + v * 0.72 * a;
      d[i + 3] = d[i + 3] + a * (1 - d[i + 3]);
    }
  };
  const axes = frondAxes(S, rnd);
  for (const { pts, nl, w } of axes) {
    // needles all round the shoot, pointing forward, the far ones darker
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax0, ay0] = pts[k], [ax1, ay1] = pts[k + 1];
      const len = Math.hypot(ax1 - ax0, ay1 - ay0), tx = (ax1 - ax0) / len, ty = (ay1 - ay0) / len;
      const n = Math.ceil(len / 1.3);
      for (let j = 0; j < n; j++) {
        const s = (j + rnd()) / n, px = ax0 + (ax1 - ax0) * s, py = ay0 + (ay1 - ay0) * s;
        for (const sd of [-1, 1]) {
          const ang = (0.75 + rnd() * 0.55) * sd, ca = Math.cos(ang), sa = Math.sin(ang);
          const L = nl * (0.7 + rnd() * 0.45);
          const nx = tx * ca - ty * sa, ny = tx * sa + ty * ca;
          const deep = rnd();                              // under the shoot: in its shade
          stroke(px, py, px + nx * L, py + ny * L, S * 0.0042, 0.42 + 0.3 * deep, 0.62 + 0.42 * deep);
        }
      }
    }
    for (let k = 0; k < pts.length - 1; k++) stroke(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], w, 0.42, 0.42);
  }
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const a = d[i * 4 + 3];
    // colour stored un-premultiplied, so soft edges keep the needles' green
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(255, a > 0.004 ? (d[i * 4 + c] / Math.max(a, 1e-3)) * 255 : 150);
    out[i * 4 + 3] = Math.round(a * 255);
  }
  NEEDLE = toTile1(dataTexture(S, out, true));
  return NEEDLE;
}
export function needleShadowTexture() {
  if (NEEDLE_SHADOW) return NEEDLE_SHADOW;
  const S = 128, out = new Uint8Array(S * S * 4);
  const axes = frondAxes(S, mulberry32(31));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let best = 1e9, reach = 0;
    for (const { pts, nl } of axes) for (let k = 0; k < pts.length - 1; k++) {
      const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], dx = x1 - x0, dy = y1 - y0;
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
      const dd = Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
      if (dd - nl * 0.8 < best) { best = dd - nl * 0.8; reach = nl; }
    }
    const a = Math.max(0, Math.min(1, 0.5 - best / Math.max(1, reach * 0.3)));
    const i = (y * S + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = 255; out[i + 3] = Math.round(a * 255);
  }
  NEEDLE_SHADOW = toTile1(dataTexture(S, out, false));
  return NEEDLE_SHADOW;
}

// Light through the leaves: a share of the sun, whichever way a leaf faces
// (not blocked by shadows: inside a forest that is the light the canopy lets
// through), plus a little of the sky's light from all round.
const LIT_DECL = 'uniform float uLeafTrans;\n';
const LIT_BODY = `
#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += BRDF_Lambert( diffuseColor.rgb ) * directionalLights[ 0 ].color * uLeafTrans;
#endif
#if NUM_HEMI_LIGHTS > 0
  reflectedLight.indirectDiffuse += BRDF_Lambert( diffuseColor.rgb ) * hemisphereLights[ 0 ].skyColor * ( 1.2 * uLeafTrans );
#endif
`;
export function foliageLight(mat, trans = 0.35) {
  const prev = mat.onBeforeCompile;
  const u = { uLeafTrans: { value: trans } };
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + LIT_DECL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + LIT_BODY);
  };
  mat.userData.leafTrans = u.uLeafTrans;
  return mat;
}

// Smooth GPU screen-door (Bayer 4x4) distance crossfade so 3D trees and far
// 2D billboard cards dissolve into each other continuously as you walk — no pop-in.
const BAYER_GLSL = /* glsl */`
varying float vFadeDist;
float bayer4(vec2 p) {
  vec2 f0 = floor(mod(p, 2.0));
  vec2 f1 = floor(mod(floor(p * 0.5), 2.0));
  float m0 = f0.x * 2.0 + mod(f0.x + f0.y, 2.0);
  float m1 = f1.x * 2.0 + mod(f1.x + f1.y, 2.0);
  return (m0 * 4.0 + m1 + 0.5) / 16.0;
}
`;
export function addDistanceFade(mat, d0, d1, fadeIn = false) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  const body = fadeIn
    ? `{ float _k = smoothstep(${d0.toFixed(1)}, ${d1.toFixed(1)}, vFadeDist); if (_k < 0.999 && _k <= (1.0 - bayer4(gl_FragCoord.xy))) discard; }`
    : `{ float _k = 1.0 - smoothstep(${d0.toFixed(1)}, ${d1.toFixed(1)}, vFadeDist); if (_k < 0.999 && _k <= bayer4(gl_FragCoord.xy)) discard; }`;
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vFadeDist;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vFadeDist = length(mvPosition.xyz);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + BAYER_GLSL)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  ' + body);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|df_${d0}_${d1}_${fadeIn ? 1 : 0}`;
  return mat;
}

// The bark's relief, or null where images can't load.
let BARK_N = null;
export function barkNormal() {
  if (typeof Image === 'undefined') return null;
  if (BARK_N) return BARK_N;
  BARK_N = new THREE.TextureLoader().load(barkNormalUrl);
  BARK_N.flipY = false;
  BARK_N.wrapS = BARK_N.wrapT = THREE.RepeatWrapping;
  BARK_N.anisotropy = 4;
  return BARK_N;
}
