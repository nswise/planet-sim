// Draws the rocks on the full-size moon: pebbles, stones, boulders, great
// boulders and sea stacks. Where they lie is worked out in the background
// workers (rockplace.js), chunk by chunk; this keeps each shown chunk's rocks
// and draws them all as instanced meshes. See ROCKS.md.
//
// - 18 rock shapes made from the seed-free formulas below: angular blocks,
//   wedges, weathered corestones, river cobbles, rounded and lumpy boulders,
//   thin and thick slabs, boulders split in two by frost, faceted shards,
//   rough lava (scoria), volcanic bombs, sea stacks, flat-topped blocks, and
//   six-sided basalt column pieces (lying) and stubs (upright). The BLENDER
//   session's models replace them shape by shape when they exist (readGlb).
//   Each is cut from a ball by flat fracture planes, rounded off at the edges
//   by weathering, and roughened by noise.
// - ORES: ore outcrops (rockplace.js OUTCROP_KIND, outcrops.js): veined
//   boulders streaked with their ore, solid lumps (star-iron with a rust rind,
//   coal), and a 19th shape, a cluster of six-sided crystals, that glows
//   faintly (gloamstone, tidal crystal). Mined ones shrink as they are chipped
//   and are gone when worked out (outcropLedger, saved per planet).
// - 6 pebble patches (4-10 pebbles each, rounded or angular, fine to coarse),
//   so a gravel bar or a desert pavement looks dense without millions of objects.
// - Each shape at 4 levels of detail (1280, 320, 80 and 20 triangles), picked
//   by how big the rock looks from where you stand.
// - One material for all of them: photo textures of real rock (CC0, Poly
//   Haven, see CREDITS.md) wrapped round each rock from three sides, with their
//   bumps (normal maps); tinted per rock kind (granite, basalt, sandstone, red
//   sandstone, limestone, slate, schist, varnished desert stone, and glassy
//   black obsidian with a glint); grey-ochre ash coats on the ash steppes; moss on the tops in
//   wet mild lands, lichen crusts in cold or dry ones, snow on the tops in
//   cold ones, and a darker soil line where the rock sits in the ground.
// - Pebbles are drawn within ~32 m, stones within ~170 m, boulders within
//   ~900 m, great boulders and sea stacks as far as they are placed (~6 km).
// The instance lists are only rebuilt when the shown chunks change or you
// move a few metres, never every frame.

import * as THREE from 'three';
import { makeNoise3, mulberry32 } from '../noise.js';
import { PER, R_SHAPE, R_X, R_Y, R_Z, R_SIZE, R_KIND, R_LAYER, R_YAW, R_NX, R_NY, R_NZ, R_MOSS, R_SNOW, R_SINK, R_CLASS, R_ID, R_MINERAL,
  SH, SHAPE_COUNT, PATCH_ROUND, PATCH_ANGULAR, KIND_NAMES, OUTCROP_KIND } from './rockplace.js';
import { OUTCROP, outcropKey, outcropLedger } from './outcrops.js';   // ORES
import graniteC from '../../assets/textures/rocks/granite_c.jpg';
import graniteN from '../../assets/textures/rocks/granite_n.jpg';
import basaltC from '../../assets/textures/rocks/basalt_c.jpg';
import basaltN from '../../assets/textures/rocks/basalt_n.jpg';
import sandstoneC from '../../assets/textures/rocks/sandstone_c.jpg';
import sandstoneN from '../../assets/textures/rocks/sandstone_n.jpg';
import limestoneC from '../../assets/textures/rocks/limestone_c.jpg';
import limestoneN from '../../assets/textures/rocks/limestone_n.jpg';
import smoothC from '../../assets/textures/rocks/smooth_c.jpg';
import smoothN from '../../assets/textures/rocks/smooth_n.jpg';
import mossC from '../../assets/textures/rocks/moss_c.jpg';
import mossN from '../../assets/textures/rocks/moss_n.jpg';
import { ChunkChanges, rebuildDue } from './perfmath.js'; // PERF hook

const ALB = [graniteC, basaltC, sandstoneC, limestoneC, smoothC, mossC];
const NRM = [graniteN, basaltN, sandstoneN, limestoneN, smoothN, mossN];
const TEXN = 512;

const RANGE = [24, 125, 640, 1e9];      // m: how far each class (pebbles, stones, boulders, great) is drawn
const FADE = [6, 25, 95, 0];            // m: shrink away over this distance at the edge of the range
const MOVE = 6;                         // m moved before the lists are rebuilt
const LODS = 4;

// rock colours (sRGB) per kind: granite, basalt, sandstone, limestone, red sandstone, slate, varnished
// granite, basalt, sandstone, limestone, red sandstone, slate, varnished, obsidian, schist
const KIND_COL = [0x8e8a84, 0x47443f, 0xb39468, 0xc2bcae, 0xa8623f, 0x5e6266, 0x5a4537, 0x1c1a1f, 0x7a766c];
const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const KIND_LIN = KIND_COL.map((c) => [LIN[(c >> 16) & 255], LIN[(c >> 8) & 255], LIN[c & 255]]);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- shapes
// An icosahedron cut into 20 * 4^sub triangles: unit directions and triangles.
function icosphere(sub) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map((v) => { const l = Math.hypot(...v); return v.map((c) => c / l); });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), F2 = [];
    const mid = (a, b) => {
      const k = a < b ? a * 65536 + b : b * 65536 + a;
      let i = cache.get(k);
      if (i === undefined) {
        const v = [V[a][0] + V[b][0], V[a][1] + V[b][1], V[a][2] + V[b][2]], l = Math.hypot(...v);
        i = V.length; V.push(v.map((c) => c / l)); cache.set(k, i);
      }
      return i;
    };
    for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = F2;
  }
  return { V, F };
}
const SPHERES = [0, 1, 2, 3].map(icosphere);
// does the icosphere's own winding face outward?
const OUTWARD = (() => {
  const { V, F } = SPHERES[0], [a, b, c] = F[0].map((i) => V[i]);
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) > 0;
})();

// A rock shape as a formula over directions: fracture planes (a polyhedron,
// rounded at the edges by k), a stretch, noise, and extra touches.
function randomUnit(rnd) {
  const z = rnd() * 2 - 1, a = rnd() * 6.2832, r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), z, r * Math.sin(a)];
}
function rotY(v, a) { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }
function rotX(v, a) { const c = Math.cos(a), s = Math.sin(a); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; }

function shapeSpec(id) {
  const rnd = mulberry32(7919 * (id + 1));
  const noise = makeNoise3(mulberry32(104729 * (id + 3)));
  const spec = { planes: [], k: 0.04, scale: [1, 1, 1], amp: 0.04, freq: 2.2, amp2: 0.012, freq2: 7, noise, split: null, notches: null, spindle: false, flatBase: 0.55 };
  const box = (jit, hMin, hMax) => {
    const tilt = (rnd() - 0.5) * jit, turn = rnd() * 6.28;
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      let m = rotY(rotX(n, tilt + (rnd() - 0.5) * jit), turn + (rnd() - 0.5) * jit);
      spec.planes.push({ n: m, h: hMin + (hMax - hMin) * rnd() });
    }
  };
  const corners = (count, hMin, hMax) => { for (let i = 0; i < count; i++) spec.planes.push({ n: randomUnit(rnd), h: hMin + (hMax - hMin) * rnd() }); };
  switch (id) {
    case SH.BLOCK: box(0.35, 0.62, 0.85); corners(5, 0.8, 1.0); spec.k = 0.03; break;
    case SH.BLOCK_LONG: box(0.3, 0.6, 0.8); corners(4, 0.75, 0.95); spec.k = 0.03; spec.scale = [1.6, 0.75, 0.85]; break;
    case SH.WEDGE: box(0.3, 0.6, 0.85); spec.planes.push({ n: [0.55, 0.83, 0], h: 0.45 }); corners(3, 0.8, 1); spec.k = 0.03; spec.scale = [1.2, 1, 0.9]; break;
    case SH.CORESTONE: box(0.4, 0.62, 0.8); corners(4, 0.75, 0.95); spec.k = 0.16; spec.amp = 0.06; spec.scale = [1.15, 0.85, 1]; break;
    case SH.COBBLE: spec.scale = [1, 0.5, 0.78]; spec.amp = 0.03; spec.freq = 1.6; spec.amp2 = 0.004; break;
    case SH.ROUND: corners(3, 0.75, 0.9); spec.k = 0.22; spec.scale = [1, 0.78, 0.9]; spec.amp = 0.08; spec.freq = 1.8; break;
    case SH.LUMPY: spec.scale = [1, 0.8, 0.95]; spec.amp = 0.18; spec.freq = 1.5; spec.amp2 = 0.03; break;
    case SH.SLAB: box(0.15, 0.6, 0.9); corners(5, 0.75, 0.95); spec.k = 0.02; spec.scale = [1.15, 0.26, 1]; spec.amp = 0.03; spec.amp2 = 0.008; break;
    case SH.SLAB_THICK: box(0.2, 0.6, 0.85); corners(5, 0.75, 0.95); spec.k = 0.025; spec.scale = [1.1, 0.5, 0.95]; break;
    case SH.SPLIT: box(0.4, 0.65, 0.8); corners(3, 0.8, 0.95); spec.k = 0.14; spec.scale = [1.1, 0.85, 1]; spec.amp = 0.06; spec.split = { n: [0.95, 0.1, 0.3], w: 0.05, d: 0.45, gap: 0.05 }; break;
    case SH.SPLIT_TALL: box(0.3, 0.65, 0.8); corners(3, 0.8, 0.95); spec.k = 0.1; spec.scale = [0.85, 1.35, 0.8]; spec.amp = 0.05; spec.split = { n: [0.9, -0.05, 0.42], w: 0.04, d: 0.5, gap: 0.04 }; break;
    case SH.SHARD: corners(13, 0.55, 0.9); spec.k = 0.015; spec.scale = [1.1, 0.8, 0.9]; spec.amp = 0.025; break;
    case SH.SCORIA: corners(10, 0.6, 0.9); spec.k = 0.05; spec.scale = [1, 0.75, 0.9]; spec.amp = 0.1; spec.freq = 3; spec.amp2 = 0.06; spec.freq2 = 11; break;
    case SH.BOMB: spec.spindle = true; spec.scale = [1, 0.5, 0.55]; spec.amp = 0.04; spec.amp2 = 0.03; spec.freq2 = 9; break;
    case SH.STACK: {
      // a pillar: vertical cliff faces, a flat top, wave-cut notches
      const sides = 6, turn = rnd() * 6.28;
      for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * 6.2832 + (rnd() - 0.5) * 0.5;
        spec.planes.push({ n: [Math.cos(a), (rnd() - 0.5) * 0.12, Math.sin(a)], h: 0.75 + 0.25 * rnd() });
      }
      spec.planes.push({ n: rotX([0, 1, 0], 0.12), h: 0.9 }, { n: [0, -1, 0], h: 0.95 });
      spec.k = 0.03; spec.scale = [1, 3.2, 0.95]; spec.amp = 0.05; spec.freq = 1.4; spec.amp2 = 0.02;
      spec.notches = [{ y: -0.82, w: 0.05, d: 0.18 }, { y: 0.1 + 0.3 * rnd(), w: 0.025, d: 0.07 }, { y: -0.35, w: 0.02, d: 0.06 }];
      spec.flatBase = 0;
      break;
    }
    case SH.TABLE: box(0.12, 0.65, 0.9); spec.planes.push({ n: [0, 1, 0], h: 0.42 }); corners(3, 0.8, 1); spec.k = 0.03; spec.scale = [1.25, 0.7, 1.05]; break;
    case SH.COLUMN: {
      // a toppled piece of a basalt column: six flat sides (one lying on the ground), broken ends
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i / 6) * 6.2832 + (rnd() - 0.5) * 0.1;
        spec.planes.push({ n: [(rnd() - 0.5) * 0.04, Math.cos(a), Math.sin(a)], h: 0.4 + 0.05 * rnd() });
      }
      for (const sx of [1, -1]) spec.planes.push({ n: unit([sx, (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6]), h: 0.9 + 0.12 * rnd() });
      corners(3, 0.88, 1.0);
      spec.k = 0.012; spec.amp = 0.012; spec.amp2 = 0.006; spec.flatBase = 0;
      break;
    }
    case SH.COLUMN_STUB: {
      // a short upright stub of a column: six sides, a tilted broken top
      const turn = rnd() * 6.28;
      for (let i = 0; i < 6; i++) {
        const a = turn + (i / 6) * 6.2832 + (rnd() - 0.5) * 0.1;
        spec.planes.push({ n: [Math.cos(a), (rnd() - 0.5) * 0.04, Math.sin(a)], h: 0.62 + 0.06 * rnd() });
      }
      spec.planes.push({ n: unit([(rnd() - 0.5) * 0.5, 1, (rnd() - 0.5) * 0.5]), h: 0.55 + 0.2 * rnd() }, { n: [0, -1, 0], h: 0.75 });
      corners(2, 0.85, 1.0);
      spec.k = 0.012; spec.amp = 0.012; spec.amp2 = 0.006; spec.flatBase = 0;
      break;
    }
  }
  return spec;
}

const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

// The rock's surface point along direction d (before the stretch).
function radius(spec, d) {
  let r = 1;
  if (spec.planes.length) {
    // the polyhedron, its edges rounded off (a soft minimum over the planes)
    let rmin = 1e9;
    const rs = [];
    for (const p of spec.planes) {
      const c = d[0] * p.n[0] + d[1] * p.n[1] + d[2] * p.n[2];
      const ri = c > 1e-3 ? p.h / c : 1e9;
      rs.push(ri); if (ri < rmin) rmin = ri;
    }
    let sum = 0;
    for (const ri of rs) sum += Math.exp(-(ri - rmin) / spec.k);
    r = rmin - spec.k * Math.log(sum);
    r = Math.min(r, 1.6);
  }
  return r;
}

// Builds a rock shape at one level of detail: { pos, nrm, hgt (0 at the
// bottom, 1 at the top), idx } in units where the rock is about 2 across.
function rockGeometry(id, sub) {
  const spec = shapeSpec(id);
  const { V, F } = SPHERES[sub];
  const n = V.length, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const d = V[i];
    let r = radius(spec, d);
    let x = d[0] * r, y = d[1] * r, z = d[2] * r;
    if (spec.spindle) {
      // a volcanic bomb: a twisted spindle, tapering to tails at both ends
      const t = Math.abs(d[0]);
      r = 1;
      x = d[0] * (1 + 0.5 * t * t); const taper = 1 - 0.55 * t * t;
      y = d[1] * taper; z = d[2] * taper;
      const tw = d[0] * 0.9, c = Math.cos(tw), s = Math.sin(tw); const y2 = y * c - z * s; z = y * s + z * c; y = y2;
    }
    x *= spec.scale[0]; y *= spec.scale[1]; z *= spec.scale[2];
    // weathering: broad dents and bumps, and fine roughness
    const nz = spec.noise;
    const bump = spec.amp * nz(x * spec.freq, y * spec.freq, z * spec.freq) + spec.amp2 * nz(x * spec.freq2 + 31, y * spec.freq2, z * spec.freq2);
    const rl = Math.hypot(x, y, z) || 1;
    x += (x / rl) * bump; y += (y / rl) * bump; z += (z / rl) * bump;
    if (spec.split) {
      // a frost crack right through: a groove, and the two halves pushed apart
      const S = spec.split, sl = Math.hypot(...S.n);
      const sd = (x * S.n[0] + y * S.n[1] + z * S.n[2]) / sl;
      const g = Math.exp(-((sd / S.w) ** 2)) * S.d;
      const rr = Math.hypot(x, y, z) || 1, k = Math.max(0.3, 1 - g / rr);
      x *= k; y *= k; z *= k;
      const push = Math.sign(sd) * S.gap;
      x += (S.n[0] / sl) * push; y += (S.n[1] / sl) * push; z += (S.n[2] / sl) * push;
    }
    if (spec.notches) {
      for (const N of spec.notches) {
        const ny = y / spec.scale[1];
        const g = 1 - N.d * Math.exp(-(((ny - N.y) / N.w) ** 2));
        x *= g; z *= g;
      }
    }
    // the underside: flattened a little (it settled into the ground)
    if (spec.flatBase > 0 && y < 0) y *= 1 - 0.35 * spec.flatBase * Math.min(1, -y);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  }
  return finish(pos, F);
}

// Normals, height-in-rock, index; recentre and scale so the rock is 2 across.
// (ORES: frame, if given, is { x0, x1, z0, z1 }: the extent to fit instead of this
// geometry's own, so every level of detail of a crystal cluster has one size.)
function finish(pos, F, colors = null, frame = null) {
  const n = pos.length / 3;
  let xm = 0, zm = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, pos[i * 3]); x1 = Math.max(x1, pos[i * 3]); z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]); y0 = Math.min(y0, pos[i * 3 + 1]); y1 = Math.max(y1, pos[i * 3 + 1]); }
  if (frame) ({ x0, x1, z0, z1 } = frame);
  xm = (x0 + x1) / 2; zm = (z0 + z1) / 2;
  const sc = 2 / Math.max(x1 - x0, z1 - z0);
  for (let i = 0; i < n; i++) { pos[i * 3] = (pos[i * 3] - xm) * sc; pos[i * 3 + 1] *= sc; pos[i * 3 + 2] = (pos[i * 3 + 2] - zm) * sc; }
  y0 *= sc; y1 *= sc;
  const idx = [];
  for (const f of F) idx.push(f[0], f[2], f[1]);  // outward-facing
  const nrm = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  // make sure triangles face outward (the icosphere's winding)
  let out = 0;
  for (let i = 0; i < n; i++) out += nrm[i * 3] * pos[i * 3] + nrm[i * 3 + 1] * pos[i * 3 + 1] + nrm[i * 3 + 2] * pos[i * 3 + 2];
  if (out < 0) { for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; } for (let i = 0; i < nrm.length; i++) nrm[i] = -nrm[i]; }
  for (let i = 0; i < n; i++) { const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
  const hgt = new Float32Array(n);
  for (let i = 0; i < n; i++) hgt[i] = (pos[i * 3 + 1] - y0) / Math.max(1e-6, y1 - y0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aH', new THREE.BufferAttribute(hgt, 1));
  g.setAttribute('color', new THREE.BufferAttribute(colors || new Float32Array(n * 3).fill(1), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { geo: g, minY: y0, maxY: y1, tris: idx.length / 3 };
}

// ORES: a cluster of six-sided crystals with pointed tips (quartz-like
// habit), one tall one and smaller ones leaning out round it; fewer at the far
// levels of detail. Flat-faced (each face its own vertices), darker at the foot.
function crystalGeometry(lod) {
  const rnd = mulberry32(90917);
  const count = [7, 5, 3, 2][lod];
  const pos = [], col = [], F = [];
  const frame = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
  let keepV = 0, keepF = 0;
  const tri = (a, b, c, ax, b0, shade) => {
    // wind each triangle outward from its crystal's axis
    const cx = (a[0] + b[0] + c[0]) / 3 - b0[0], cy = (a[1] + b[1] + c[1]) / 3 - b0[1], cz = (a[2] + b[2] + c[2]) / 3 - b0[2];
    const t = cx * ax[0] + cy * ax[1] + cz * ax[2];
    const ox = cx - ax[0] * t, oy = cy - ax[1] * t, oz = cz - ax[2] * t;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c);
    for (const sh of shade) col.push(sh, sh, sh);
    // finish() reverses the order it is given, then makes the whole outward
    if (nx * ox + ny * oy + nz * oz >= 0) F.push([base, base + 1, base + 2]); else F.push([base, base + 2, base + 1]);
  };
  for (let q = 0; q < 7; q++) {
    if (q === count) { keepV = pos.length; keepF = F.length; }
    const lean = q === 0 ? 0.08 : 0.35 + 0.5 * rnd(), az = q * 0.9 + rnd() * 0.8;
    const ax = [Math.sin(lean) * Math.cos(az), Math.cos(lean), Math.sin(lean) * Math.sin(az)];
    const L = q === 0 ? 1.05 : 0.4 + 0.45 * rnd(), r = q === 0 ? 0.22 : 0.09 + 0.09 * rnd();
    const off = q === 0 ? 0 : 0.15 + 0.2 * rnd();
    const b0 = [Math.cos(az) * off, -0.3, Math.sin(az) * off];
    // two axes across the crystal
    let u = [ax[1], -ax[0], 0];
    if (Math.hypot(u[0], u[1]) < 1e-3) u = [1, 0, 0];
    const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const v = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
    const rot = rnd() * 1.05;
    const ring = (h, rr) => [0, 1, 2, 3, 4, 5].map((k) => {
      const a = rot + k * Math.PI / 3, c = Math.cos(a) * rr, s = Math.sin(a) * rr;
      return [b0[0] + ax[0] * h + u[0] * c + v[0] * s, b0[1] + ax[1] * h + u[1] * c + v[1] * s, b0[2] + ax[2] * h + u[2] * c + v[2] * s];
    });
    const lo = ring(0, r), hi = ring(L, r * 0.92);
    const tip = [b0[0] + ax[0] * (L + r * 1.3), b0[1] + ax[1] * (L + r * 1.3), b0[2] + ax[2] * (L + r * 1.3)];
    for (let k = 0; k < 6; k++) {
      const k2 = (k + 1) % 6;
      tri(lo[k], lo[k2], hi[k2], ax, b0, [0.55, 0.55, 1]);
      tri(lo[k], hi[k2], hi[k], ax, b0, [0.55, 1, 1]);
      tri(hi[k], hi[k2], tip, ax, b0, [1, 1, 1.15]);
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    frame.x0 = Math.min(frame.x0, pos[i]); frame.x1 = Math.max(frame.x1, pos[i]);
    frame.z0 = Math.min(frame.z0, pos[i + 2]); frame.z1 = Math.max(frame.z1, pos[i + 2]);
  }
  if (count < 7) { pos.length = keepV; col.length = keepV; F.length = keepF; }
  return finish(new Float32Array(pos), F, new Float32Array(col), frame);
}

// A patch of pebbles (rounded or angular, fine/medium/coarse), in metres,
// lying on the plane y = 0 with each pebble a third sunk in.
function pebblePatch(id, lod) {
  const round = id < PATCH_ANGULAR, grade = id - (round ? PATCH_ROUND : PATCH_ANGULAR);
  const rnd = mulberry32(31337 * (id - PATCH_ROUND + 18 + 1));   // ORES: the seed of its id before CRYSTAL came in
  const count = [20, 12, 7][grade], rMin = [0.01, 0.018, 0.032][grade], rMax = [0.02, 0.034, 0.06][grade];
  const keep = lod >= 2 ? Math.ceil(count * 0.4) : count;
  const sub = lod === 0 ? 1 : 0;
  const { V, F } = SPHERES[sub];
  const pos = [], col = [], idx = [];
  const placed = [];
  const pebbles = [];
  for (let p = 0; p < count; p++) {
    const r = rMin + (rMax - rMin) * rnd() ** 1.5;
    let cx = 0, cz = 0;
    for (let tries = 0; tries < 12; tries++) {
      const a = rnd() * 6.2832, d = Math.sqrt(rnd()) * 0.2;
      cx = Math.cos(a) * d; cz = Math.sin(a) * d;
      if (placed.every(([x, z, rr]) => Math.hypot(x - cx, z - cz) > (rr + r) * 0.95)) break;
    }
    placed.push([cx, cz, r]);
    pebbles.push({ r, cx, cz, seed: rnd(), turn: rnd() * 6.28, tone: 0.6 + 0.75 * rnd(), warm: (rnd() - 0.5) * 0.18 });
  }
  // the biggest ones stay when fewer are drawn
  pebbles.sort((a, b) => b.r - a.r);
  for (const pb of pebbles.slice(0, keep)) {
    const prn = mulberry32(Math.floor(pb.seed * 1e9));
    const planes = [];
    if (!round) for (let i = 0; i < 7; i++) planes.push({ n: randomUnit(prn), h: 0.6 + 0.35 * prn() });
    const spec = { planes, k: 0.05 };
    const flat = round ? 0.45 + 0.3 * prn() : 0.55 + 0.4 * prn(), elong = 0.75 + 0.25 * prn();
    const base = pos.length / 3;
    for (const d of V) {
      const r = planes.length ? radius(spec, d) : 1;
      let x = d[0] * r * pb.r, y = d[1] * r * pb.r * flat, z = d[2] * r * pb.r * elong;
      const c = Math.cos(pb.turn), s = Math.sin(pb.turn);
      const xr = x * c + z * s; z = -x * s + z * c; x = xr;
      pos.push(x + pb.cx, y - pb.r * flat * 0.3, z + pb.cz);
      col.push(pb.tone * (1 + pb.warm), pb.tone, pb.tone * (1 - pb.warm));
    }
    for (const f of F) if (OUTWARD) idx.push(base + f[0], base + f[1], base + f[2]); else idx.push(base + f[0], base + f[2], base + f[1]);
  }
  const P = new Float32Array(pos), n = P.length / 3;
  // normals per pebble (smooth)
  const nrm = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { geo: g, minY: 0, maxY: 0, tris: idx.length / 3, patch: true };
}

// ---------------------------------------------------------------- material
// Triplanar photo texture + bumps, rock tint, moss / lichen / snow, soil line.
function rockMaterial(tAlb, tNrm, mean, ready, time = { value: 0 }) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = { tRockAlb: { value: tAlb }, tRockNrm: { value: tNrm }, uRockMean: { value: mean }, uRockReady: ready, uRockTime: time };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aRock;
attribute float aH;
varying vec4 vRock;
varying vec3 vOP;
varying vec3 vON;
varying vec3 vIX;
varying vec3 vIY;
varying vec3 vIZ;
varying float vH;
varying vec2 vROff;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  mat3 im = mat3(1.0);
  vec3 ic = vec3(0.5);
  #ifdef USE_INSTANCING
    im = mat3(instanceMatrix);
  #endif
  #ifdef USE_INSTANCING_COLOR
    ic = instanceColor;
  #endif
  float sc = length(im[0]);
  vOP = position * sc; vON = normal; vRock = aRock; vH = aH;
  vROff = fract(ic.rg * 37.13 + ic.b * 11.7) * 7.0;
  vIX = normalMatrix * (im * vec3(1.0, 0.0, 0.0));
  vIY = normalMatrix * (im * vec3(0.0, 1.0, 0.0));
  vIZ = normalMatrix * (im * vec3(0.0, 0.0, 1.0));
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2DArray tRockAlb;
uniform sampler2DArray tRockNrm;
uniform vec3 uRockMean[6];
uniform float uRockReady;
uniform float uRockTime;
varying vec4 vRock;
varying vec3 vOP;
varying vec3 vON;
varying vec3 vIX;
varying vec3 vIY;
varying vec3 vIZ;
varying float vH;
varying vec2 vROff;
vec3 rockTri(sampler2DArray t, vec3 p, vec3 w, float L) {
  return texture(t, vec3(p.zy, L)).rgb * w.x + texture(t, vec3(p.xz, L)).rgb * w.y + texture(t, vec3(p.xy, L)).rgb * w.z;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 rN = normalize(vON);
vec3 rW = pow(abs(rN), vec3(4.0)); rW /= (rW.x + rW.y + rW.z);
float rL = mod(floor(vRock.x + 0.5), 10.0);
float rGlass = step(9.5, mod(floor(vRock.x + 0.5), 20.0));   // obsidian (and glinting ores): glassy
// ORES: an ore outcrop (rockplace.js OUT_*): 1 veined, 2 crystal, 3 solid; 0 a plain rock
float rOut = floor(floor(vRock.x + 0.5) / 20.0 + 0.01);
// texture placement differs per rock (from instance colour only, not vertex AO), the photo tiles every 1.6 m
vec2 rOff = vROff;
vec3 rP = vOP / 1.6 + vec3(rOff, rOff.x * 1.7);
vec3 rMeanL = uRockMean[0];
if (rL > 0.5) rMeanL = uRockMean[1];
if (rL > 1.5) rMeanL = uRockMean[2];
if (rL > 2.5) rMeanL = uRockMean[3];
if (rL > 3.5) rMeanL = uRockMean[4];
vec3 rAlb = mix(vec3(1.0), rockTri(tRockAlb, rP, rW, rL) / rMeanL, uRockReady);
rAlb = mix(vec3(dot(rAlb, vec3(0.33))), rAlb, 0.55);              // the tint sets the colour, the photo the pattern
diffuseColor.rgb *= rAlb;
float rUp = rN.y;
float rPat = dot(rockTri(tRockAlb, rP * 1.9 + 3.1, rW, 5.0), vec3(0.33)) * uRockReady + (1.0 - uRockReady) * 0.25;
if (rOut > 0.5) {
  // ORES: the instance colour is the ore's
  float rLum = dot(rAlb, vec3(0.33));
  if (rOut < 1.5) {
    // veined: grey host rock crossed by bands of ore, a weathering stain round them
    float rB = abs(fract(dot(vOP, vec3(0.8, 1.9, 0.45)) * 1.1 + rPat * 2.2) - 0.5);
    float rVein = 1.0 - smoothstep(0.05, 0.11, rB);
    float rStain = (1.0 - smoothstep(0.1, 0.24, rB)) * 0.35;
    vec3 rHost = vec3(0.21, 0.205, 0.195) * rLum;
    diffuseColor.rgb = mix(rHost, diffuseColor.rgb * 1.2, max(rVein, rStain));
  } else if (rOut > 2.5 && vRock.y < 0.0) {
    // solid with a rust rind (star-iron): rust in the hollows and on the tops
    float rR = smoothstep(0.4, 0.75, rPat * 1.6 + rUp * 0.25 + (1.0 - vH) * 0.2) * -vRock.y;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.10, 0.03) * (0.7 + 0.6 * rPat), rR);
  }
}
// moss on the tops (positive), pale lichen crusts (negative)
if (rOut > 0.5) {
} else if (vRock.y > 0.0) {
  vec3 moss = rockTri(tRockAlb, rP * 1.3, rW, 5.0) * uRockReady + (1.0 - uRockReady) * vec3(0.12, 0.16, 0.05);
  float mm = smoothstep(0.35, 0.65, rUp * 0.55 + vRock.y * 0.75 - 0.25 + (rPat - 0.25) * 1.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, moss * vec3(0.85, 1.0, 0.75), mm);
} else if (vRock.y < 0.0) {
  float lm = smoothstep(0.62, 0.72, rPat * 1.7 + (-vRock.y) * 0.35 + rUp * 0.1);
  vec3 lich = mix(vec3(0.42, 0.44, 0.36), vec3(0.55, 0.42, 0.18), step(0.8, fract(rPat * 23.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, lich, lm * 0.85);
}
// snow on the tops
float rSn = smoothstep(0.55, 0.8, rUp + vRock.z * 0.55 - 0.35 + (rPat - 0.25) * 0.5) * step(0.01, vRock.z);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.92), rSn);
// an ash coat (negative): grey-ochre volcanic ash lying on the tops and sides
float rAsh = smoothstep(0.3, 0.7, rUp * 0.6 - vRock.z * 0.7 - 0.05 + (rPat - 0.25) * 0.8) * step(0.01, -vRock.z);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.27, 0.20) * (0.8 + 0.5 * rPat), rAsh);
// the soil line: darker and earthier just above where the rock meets the ground
float rSoil = 1.0 - smoothstep(vRock.w, vRock.w + 0.18, vH);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.45), rSoil * 0.8);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 tx = texture(tRockNrm, vec3(rP.zy, rL)).xyz * 2.0 - 1.0;
  vec3 ty = texture(tRockNrm, vec3(rP.xz, rL)).xyz * 2.0 - 1.0;
  vec3 tz = texture(tRockNrm, vec3(rP.xy, rL)).xyz * 2.0 - 1.0;
  // whiteout blend of the three projections, in the rock's own frame
  vec3 nX = vec3(tx.xy + rN.zy, abs(rN.x) * tx.z);
  vec3 nY = vec3(ty.xy + rN.xz, abs(rN.y) * ty.z);
  vec3 nZ = vec3(tz.xy + rN.xy, abs(rN.z) * tz.z);
  nX.z *= sign(rN.x); nY.z *= sign(rN.y); nZ.z *= sign(rN.z);
  vec3 on = normalize(nX.zyx * rW.x + nY.xzy * rW.y + nZ.xyz * rW.z);
  on = normalize(mix(rN, on, 0.9 * uRockReady));
  normal = normalize(mat3(vIX, vIY, vIZ) * on);
}
if (rOut > 1.5 && rOut < 2.5 && vRock.y > 0.0) {
  // ORES: a glowing crystal (gloamstone: violet at the foot to green at the tips,
  // the colours of the auroras it is said to drink; tidal crystal: its own teal),
  // brightest at the tips, slowly pulsing; it only shows in the dark
  vec3 rGc = vRock.y > 0.6 ? mix(vec3(0.30, 0.10, 0.55), vec3(0.12, 0.60, 0.30), smoothstep(0.2, 1.0, vH)) : vColor.rgb * 2.0;
  float rPulse = 0.8 + 0.2 * sin(uRockTime * 0.9 + vROff.x * 3.0);
  totalEmissiveRadiance += rGc * vRock.y * (0.02 + 0.10 * vH * vH) * rPulse;
}
if (rGlass > 0.5) {
  // glass: a sharp glint of the sun and a sheen of sky at grazing angles (on a nearly black body)
  vec3 rV = normalize(vViewPosition);
  float rFr = pow(1.0 - abs(dot(normal, rV)), 4.0);
  totalEmissiveRadiance += ambientLightColor * (0.04 + 0.5 * rFr);
  #if NUM_DIR_LIGHTS > 0
    vec3 rHv = normalize(directionalLights[0].direction + rV);
    totalEmissiveRadiance += directionalLights[0].color * pow(max(dot(normal, rHv), 0.0), 90.0) * 0.8;
  #endif
}`);
  };
  m.customProgramCacheKey = () => 'moon-rock-3';
  return m;
}

// Loads the photos into two texture arrays (colour and bumps); fills mean
// with each photo's average colour so they can be evened out.
function loadTextures(onDone) {
  const n = ALB.length;
  const alb = new THREE.DataArrayTexture(new Uint8Array(TEXN * TEXN * 4 * n), TEXN, TEXN, n);
  const nrm = new THREE.DataArrayTexture(new Uint8Array(TEXN * TEXN * 4 * n), TEXN, TEXN, n);
  for (const t of [alb, nrm]) {
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4;
  }
  alb.colorSpace = THREE.SRGBColorSpace;
  const mean = Array.from({ length: n }, () => new THREE.Vector3(0.2, 0.2, 0.2));
  if (typeof Image === 'undefined' || typeof document === 'undefined') return { alb, nrm, mean };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXN;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const load = (url) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
  Promise.all([...ALB, ...NRM].map(load)).then((ims) => {
    ims.forEach((im, k) => {
      ctx.drawImage(im, 0, 0, TEXN, TEXN);
      const px = ctx.getImageData(0, 0, TEXN, TEXN).data;
      const layer = k % n, tex = k < n ? alb : nrm;
      tex.image.data.set(px, layer * TEXN * TEXN * 4);
      if (k < n) {
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < px.length; i += 64) { r += LIN[px[i]]; g += LIN[px[i + 1]]; b += LIN[px[i + 2]]; }
        const c = px.length / 64;
        mean[layer].set(Math.max(0.01, r / c), Math.max(0.01, g / c), Math.max(0.01, b / c));
      }
    });
    alb.needsUpdate = true; nrm.needsUpdate = true;
    onDone();
  }).catch((e) => console.warn('Rock textures failed to load', e));
  return { alb, nrm, mean };
}

// ---------------------------------------------------------------- rock models from Blender
// The BLENDER session's sculpted rocks replace the formula shapes above, shape
// by shape, when they exist (contract: ROCKS.md, "Rock models"). They come as
// build/rocks/rocks.js, made by tools/pack-rocks.mjs from assets/rocks/
// registry.json and its GLB files: a script, not fetch(), so the page also
// works when opened as a plain file. Without it, the formula shapes stay.
const SHAPE_KEYS = Object.keys(SH).map((k) => k.toLowerCase());   // 'block', 'block_long', ... 'column_stub'
const B64 = (u) => Uint8Array.from(atob(u.slice(u.indexOf(',') + 1)), (c) => c.charCodeAt(0));
// A small GLB reader: meshes named lod0..lod3 (or 'lod0' anywhere in the
// name), float positions, 16- or 32-bit indices, optional COLOR_0 (shading
// baked by Blender, ambient occlusion). Node transforms are not applied:
// Blender applies them before export.
function readGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) return null;             // 'glTF'
  let off = 12, json = null, bin = null;
  while (off < bytes.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const body = bytes.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body)); else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json || !bin) return null;
  const read = (ai, Kind, comps) => {
    const a = json.accessors[ai], v = json.bufferViews[a.bufferView];
    const start = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || 0;
    const el = Kind.BYTES_PER_ELEMENT * comps, outA = new Kind(a.count * comps);
    const src = bin.slice(start, start + (stride || el) * (a.count - 1) + el);
    const sdv = new DataView(src.buffer);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < comps; c++) {
      const o = i * (stride || el) + c * Kind.BYTES_PER_ELEMENT;
      outA[i * comps + c] = Kind === Float32Array ? sdv.getFloat32(o, true) : Kind === Uint32Array ? sdv.getUint32(o, true) : Kind === Uint16Array ? sdv.getUint16(o, true) : sdv.getUint8(o);
    }
    return outA;
  };
  const lods = [];
  for (const mesh of json.meshes || []) {
    const m = /lod(\d)/i.exec(mesh.name || ''); const l = m ? +m[1] : 0;
    const pr = mesh.primitives[0];
    if (!pr || pr.attributes.POSITION === undefined || pr.indices === undefined) continue;
    const it = json.accessors[pr.indices].componentType;
    const pos = read(pr.attributes.POSITION, Float32Array, 3);
    const idx = read(pr.indices, it === 5125 ? Uint32Array : it === 5123 ? Uint16Array : Uint8Array, 1);
    let col = null;
    if (pr.attributes.COLOR_0 !== undefined) {
      const ca = json.accessors[pr.attributes.COLOR_0], n = ca.type === 'VEC4' ? 4 : 3;
      const Kind = ca.componentType === 5126 ? Float32Array : ca.componentType === 5123 ? Uint16Array : ca.componentType === 5121 ? Uint8Array : null;
      if (Kind) {
        const div = ca.componentType === 5126 ? 1 : ca.componentType === 5123 ? 65535 : 255;
        const c = read(pr.attributes.COLOR_0, Kind, n);
        col = new Float32Array(pos.length);
        for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) col[i * 3 + k] = c[i * n + k] / div;
      }
    }
    const F = [];
    for (let t = 0; t < idx.length; t += 3) F.push([idx[t], idx[t + 2], idx[t + 1]]);   // finish() flips them back
    lods[l] = { pos, F, col };
  }
  return lods.length ? lods : null;
}

// ---------------------------------------------------------------- instanced batches
class Batch {
  constructor(geo, mat, group, tris, shadow) {
    this.geo = geo; this.mat = mat; this.group = group; this.tris = tris; this.shadow = shadow;
    this.n = 0; this.cap = 0; this.mesh = null;
    this.alloc(64);
  }
  alloc(cap) {
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    const ext = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    m.receiveShadow = true; m.castShadow = this.shadow;
    if (this.mesh) {
      m.instanceMatrix.array.set(this.M.subarray(0, this.n * 16));
      m.instanceColor.array.set(this.C.subarray(0, this.n * 3));
      ext.array.set(this.E.subarray(0, this.n * 4));
      this.group.remove(this.mesh); this.mesh.dispose();
    }
    this.ext = ext;
    this.geo.setAttribute('aRock', ext);
    this.group.add(m);
    this.mesh = m; this.cap = cap; this.M = m.instanceMatrix.array; this.C = m.instanceColor.array; this.E = ext.array;
  }
  push(src, o, tx, ty, tz, s, col, c, ext, e) {
    if (this.n >= this.cap) this.alloc(this.cap * 2);
    const M = this.M, k = this.n * 16;
    for (let q = 0; q < 12; q++) M[k + q] = src[o + q] * s;
    M[k + 3] = 0; M[k + 7] = 0; M[k + 11] = 0;
    M[k + 12] = src[o + 12] + tx; M[k + 13] = src[o + 13] + ty; M[k + 14] = src[o + 14] + tz; M[k + 15] = 1;
    const C = this.C, cc = this.n * 3;
    C[cc] = col[c]; C[cc + 1] = col[c + 1]; C[cc + 2] = col[c + 2];
    const E = this.E, ee = this.n * 4;
    E[ee] = ext[e]; E[ee + 1] = ext[e + 1]; E[ee + 2] = ext[e + 2]; E[ee + 3] = ext[e + 3];
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.ext.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the rocks
const _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);

export class Rocks {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'rocks';
    scene.add(this.group);
    this.ready = { value: 0 };
    const tx = loadTextures(() => { this.ready.value = 1; });
    this.time = { value: 0 };        // ORES: seconds, for the gloamstone's slow pulse
    this.mat = rockMaterial(tx.alb, tx.nrm, tx.mean, this.ready, this.time);
    // every shape at every level of detail
    this.shapes = [];
    for (let id = 0; id < SHAPE_COUNT; id++) {
      const lods = [];
      for (let l = 0; l < LODS; l++) {
        const g = id >= PATCH_ROUND ? pebblePatch(id, l) : id === SH.CRYSTAL ? crystalGeometry(l) : rockGeometry(id, 3 - l);
        lods.push(g);
      }
      this.shapes.push(lods);
    }
    this.batches = new Map();        // shape * LODS + lod -> Batch
    this.anchor = new THREE.Vector3(1e12, 0, 0);
    this.sig = -1; this.lastBuild = 0; this.uid = 0;
    this.stats = { rocks: 0, byClass: [0, 0, 0, 0], tris: 0, draws: 0, nodes: 0 };
    this.makeHud();
    this.live = new Set();           // nodes holding rocks (to redo them when models arrive)
    this.models = 0;
    this.clearZones = [];            // world-object footprints where rocks are suppressed
    this.loadModels();
  }

  // The BLENDER session's rock models, if built (see readGlb above).
  loadModels() {
    if (typeof document === 'undefined') return;
    globalThis.__rockPack = (p) => this.useModels(p);
    const s = document.createElement('script');
    s.src = (globalThis.ROCKS_BASE ?? 'build/rocks/') + 'rocks.js';
    s.onerror = () => {};             // none yet: the formula shapes stay
    document.head.appendChild(s);
  }

  useModels(pack) {
    const reg = (pack && pack.registry && pack.registry.shapes) || {};
    let swapped = 0;
    for (const key in reg) {
      const id = SHAPE_KEYS.indexOf(key.toLowerCase());
      const file = Array.isArray(reg[key]) ? reg[key][0] : reg[key];
      const data = pack.files && pack.files[file];
      if (id < 0 || id >= PATCH_ROUND || !data) continue;
      let lods = null;
      try { lods = readGlb(B64(data)); } catch (e) { console.warn('rocks: cannot read', file, e); }
      if (!lods) continue;
      for (let l = 0; l < LODS; l++) {
        const src = lods[Math.min(l, lods.length - 1)] || lods.find(Boolean);
        const n = src.pos.length / 3, tone = new Float32Array(n * 3).fill(1);
        if (src.col) tone.set(src.col);
        this.shapes[id][l] = finish(Float32Array.from(src.pos), src.F.map((f) => f.slice()), tone);
      }
      for (let l = 0; l < LODS; l++) {
        const b = this.batches.get(id * LODS + l);
        if (b) { this.group.remove(b.mesh); b.mesh.dispose(); this.batches.delete(id * LODS + l); }
      }
      swapped++;
    }
    this.models = swapped;
    // the rocks already placed sit by the old shapes' heights: work them out again
    if (swapped) for (const node of this.live) if (node.rocks) this.add(node, node.rocks.rec);
    this.sig = -1;
  }

  batch(shape, lod) {
    const k = shape * LODS + lod;
    let b = this.batches.get(k);
    if (!b) {
      const g = this.shapes[shape][lod];
      // big near rocks cast sun shadows; pebbles do not
      b = new Batch(g.geo.clone(), this.mat, this.group, g.tris, shape < PATCH_ROUND && lod <= 1);
      this.batches.set(k, b);
    }
    return b;
  }

  // A chunk arrived with its rocks (rockplace.js): work out each one's matrix once.
  add(node, arr) {
    const n = arr.length / PER;
    const shape = new Uint8Array(n), cls = new Uint8Array(n), size = new Float32Array(n);
    const mat = new Float32Array(n * 16), col = new Float32Array(n * 3), ext = new Float32Array(n * 4);
    let outs = null;
    for (let i = 0; i < n; i++) {
      const o = i * PER, sh = arr[o + R_SHAPE], g = this.shapes[sh][0];
      shape[i] = sh; cls[i] = arr[o + R_CLASS]; size[i] = arr[o + R_SIZE];
      this.place(arr, o, g, arr[o + R_SIZE], mat, i * 16);
      // colour: the rock kind's, a little lighter or darker, warmer or cooler, per rock
      const ore = arr[o + R_KIND] === OUTCROP_KIND ? OUTCROP[arr[o + R_MINERAL]] : null;   // ORES
      const kc = ore ? ore.col : KIND_LIN[arr[o + R_KIND]] || KIND_LIN[0];
      const h = (arr[o + R_ID] * 0.6180339887) % 1, h2 = (arr[o + R_ID] * 0.7548776662) % 1;
      const tone = 0.78 + 0.4 * h, warm = (h2 - 0.5) * 0.16;
      col[i * 3] = kc[0] * tone * (1 + warm); col[i * 3 + 1] = kc[1] * tone; col[i * 3 + 2] = kc[2] * tone * (1 - warm);
      ext[i * 4] = arr[o + R_LAYER]; ext[i * 4 + 1] = arr[o + R_MOSS] * (g.patch ? 0.3 : 1); ext[i * 4 + 2] = arr[o + R_SNOW]; ext[i * 4 + 3] = g.patch ? 0 : arr[o + R_SINK];
      if (ore) {
        // ORES: no moss on an outcrop; its slot carries the glow (+) or a rust rind (-)
        ext[i * 4 + 1] = ore.glow ? ore.glow : -(ore.rust || 0);
        (outs || (outs = [])).push(i);
      }
    }
    // the raw records are kept, so a rock can be found, picked up or moved later
    node.rocks = { n, shape, cls, size, mat, col, ext, rec: arr, id: ++this.uid };
    if (outs) {
      // ORES: each outcrop's key and full size, and how much of it is left
      const d = node.rocks;
      d.outs = Int32Array.from(outs);
      d.keys = outs.map((i) => outcropKey(arr[i * PER + R_ID], node.ox + arr[i * PER + R_X], node.oy + arr[i * PER + R_Y], node.oz + arr[i * PER + R_Z]));
      d.size0 = Float32Array.from(outs, (i) => arr[i * PER + R_SIZE]);
      d.keep = outs.map(() => 1);
      d.ledger = -1;
      this.sizeOutcrops(node);
    }
    this.live.add(node);
  }

  // The matrix of the rock record at arr[o] (shape geometry g) at `size` m, into M[m].
  place(arr, o, g, size, M, m) {
    _up.set(arr[o + R_NX], arr[o + R_NY], arr[o + R_NZ]);
    _q.setFromUnitVectors(_Y, _up);
    _qy.setFromAxisAngle(_Y, arr[o + R_YAW]);
    _q.multiply(_qy);
    const sc = g.patch ? size : size / 2;
    _s.set(sc, sc, sc);
    // the bottom sunk into the ground by a share of the rock's height
    const lift = g.patch ? 0 : (-g.minY - arr[o + R_SINK] * (g.maxY - g.minY)) * sc;
    _p.set(arr[o + R_X] + _up.x * lift, arr[o + R_Y] + _up.y * lift, arr[o + R_Z] + _up.z * lift);
    _m.compose(_p, _q, _s);
    M.set(_m.elements, m);
  }

  // ORES: shrink this node's outcrops to what the ledger says is left (a chipped
  // outcrop keeps its shape, smaller by the cube root of the share left; a
  // worked-out one has size 0: not drawn, not collided with).
  sizeOutcrops(node) {
    const d = node.rocks;
    if (!d || !d.outs || d.ledger === outcropLedger.version) return false;
    d.ledger = outcropLedger.version;
    let changed = false;
    for (let q = 0; q < d.outs.length; q++) {
      const keep = outcropLedger.get(d.keys[q]);
      if (keep === d.keep[q]) continue;
      d.keep[q] = keep;
      const i = d.outs[q], s = keep > 0 ? d.size0[q] * Math.cbrt(keep) : 0;
      d.size[i] = s;
      if (s > 0) this.place(d.rec, i * PER, this.shapes[d.shape[i]][0], s, d.mat, i * 16);
      changed = true;
    }
    return changed;
  }

  drop(node) { node.rocks = null; this.live.delete(node); }

  // Every frame: keep the rocks where the shown chunks are.
  update(show, cam) {
    const now = performance.now();
    let sig = 0, cnt = 0;
    for (const n of show) if (n.rocks) { sig = (sig * 31 + n.rocks.id) % 2147483647; cnt++; }
    sig = sig * 4096 + cnt;
    // ORES: an outcrop was chipped or worked out (digging2.js): resize, redraw
    if (this.ledgerV !== outcropLedger.version) {
      this.ledgerV = outcropLedger.version;
      let ch = false;
      for (const n of this.live) if (n.rocks && n.rocks.outs && this.sizeOutcrops(n)) ch = true;
      if (ch) { this.sig = -1; this.lastBuild = 0; }
    }
    this.time.value = (now / 1000) % 3600;
    const moved = this.anchor.distanceTo(cam);
    // PERF hook (perfmath.js rebuildDue): chunks changing far away wait up to 500 ms (one rebuild for many); near ones, moves and asked-for rebuilds (sig = -1) as before
    const ch = this.chunkCh || (this.chunkCh = new ChunkChanges('rocks'));
    const nearCh = sig !== this.sig && this.sig !== -1 && ch.nearChange(show, cam, 160);
    if (rebuildDue({ allChanged: sig !== this.sig, nearChanged: nearCh || this.sig === -1, moved: moved > MOVE, sinceMs: now - this.lastBuild, minMs: 120, farMs: 500 })) {
      this.sig = sig; ch.commit(show); this.lastBuild = now;
      this.rebuild(show, cam);
    }
    this.group.position.set(this.anchor.x - cam.x, this.anchor.y - cam.y, this.anchor.z - cam.z);
    if (this.hud && now - (this.hudT || 0) > 500) { this.hudT = now; this.hud.textContent = this.hudLine(); }
  }

  rebuild(show, cam) {
    this.anchor.copy(cam);
    for (const b of this.batches.values()) b.n = 0;
    const by = [0, 0, 0, 0];
    let nodes = 0;
    for (const node of show) {
      const d = node.rocks;
      if (!d) continue;
      nodes++;
      const tx = node.ox - cam.x, ty = node.oy - cam.y, tz = node.oz - cam.z;
      const M = d.mat, cz = this.clearZones;
      for (let i = 0; i < d.n; i++) {
        const o = i * 16, c = d.cls[i];
        if (d.size[i] <= 0) continue;          // ORES: a worked-out outcrop
        if (cz.length) {
          const wx = node.ox + M[o + 12], wy = node.oy + M[o + 13], wz = node.oz + M[o + 14];
          let cleared = false;
          for (let z = 0; z < cz.length; z++) {
            const dx = wx - cz[z].x, dy = wy - cz[z].y, dz = wz - cz[z].z;
            if (dx * dx + dy * dy + dz * dz < cz[z].r2) { cleared = true; break; }
          }
          if (cleared) continue;
        }
        const px = M[o + 12] + tx, py = M[o + 13] + ty, pz = M[o + 14] + tz;
        const dist = Math.sqrt(px * px + py * py + pz * pz);
        const range = RANGE[c];
        if (dist > range) continue;
        // shrink away near the edge of the range
        const s = FADE[c] > 0 && dist > range - FADE[c] ? Math.max(0.05, (range - dist) / FADE[c]) : 1;
        const sh = d.shape[i];
        let lod;
        if (sh >= PATCH_ROUND) lod = dist < 6 ? 0 : dist < 14 ? 1 : 2;
        else { const a = d.size[i] / Math.max(dist, 0.1); lod = a > 0.12 ? 0 : a > 0.03 ? 1 : a > 0.008 ? 2 : 3; }
        this.batch(sh, lod).push(M, o, tx, ty, tz, s, d.col, i * 3, d.ext, i * 4);
        by[c]++;
      }
    }
    let tris = 0, draws = 0;
    for (const b of this.batches.values()) { b.end(); if (b.n) { tris += b.n * b.tris; draws++; } }
    this.stats = { rocks: by[0] + by[1] + by[2] + by[3], byClass: by, tris, draws, nodes };
  }

  // The rocks within r metres of a point (metres from the planet's centre),
  // nearest first: for picking up, moving or breaking them later.
  // Each: { node, index, id, shape, kind, size, x, y, z (centre, planet frame) }.
  near(show, p, r) {
    const found = [];
    for (const node of show) {
      const d = node.rocks;
      if (!d) continue;
      for (let i = 0; i < d.n; i++) {
        const o = i * 16, x = node.ox + d.mat[o + 12], y = node.oy + d.mat[o + 13], z = node.oz + d.mat[o + 14];
        const dd = Math.hypot(x - p.x, y - p.y, z - p.z);
        if (dd > r || d.size[i] <= 0) continue;
        const ro = i * PER;
        found.push({ node, index: i, id: d.rec[ro + R_ID], shape: d.shape[i], kind: KIND_NAMES[d.rec[ro + R_KIND]], mineral: d.rec[ro + R_MINERAL], size: d.size[i], x, y, z, dist: dd });
      }
    }
    return found.sort((a, b) => a.dist - b.dist);
  }

  // Its own line under the HUD (the page's HUD is rewritten every few frames).
  makeHud() {
    if (typeof document === 'undefined') return;
    const hud = document.getElementById('hud');
    if (!hud || !hud.parentNode) return;
    const el = document.createElement('div');
    el.id = 'rockhud'; el.className = 'dim';
    el.style.fontVariantNumeric = 'tabular-nums';
    hud.parentNode.insertBefore(el, hud.nextSibling);
    this.hud = el;
  }

  // One line for the HUD.
  hudLine() {
    const s = this.stats, k = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v));
    const b = s.byClass;
    return `rocks: ${k(s.rocks)} (${k(b[0])} pebble patches, ${k(b[1])} stones, ${k(b[2])} boulders, ${k(b[3])} great) · ${k(s.tris)} triangles · ${s.draws} draws${this.models ? ` · ${this.models} Blender shapes` : ''}`;
  }
}
