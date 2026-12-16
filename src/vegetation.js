// Trees, bushes and grass, grown from rules rather than modelled by hand, and
// moved by the wind on the graphics card.
//
// The approach is the one used by professional vegetation tools:
// - A tree is grown: a trunk spine with a little random bend ("gnarl"),
//   branches that split off at set angles, spiralling round the trunk by the
//   golden angle like real buds, getting shorter and thinner as they go, and
//   curving up toward the light or down under their own weight.
// - Leaves are "cards": small flat squares carrying a painted cluster of
//   leaves with see-through gaps, so a few hundred cards read as thousands of
//   leaves. Their light is taken from the shape of the whole crown, so the
//   crown shades like one soft mass.
// - Each kind of tree comes in several variants and two levels of detail: a
//   full one for trees near you, a light one for trees far away.
// - Wind has three layers, each stored in the model as weights: the trunk
//   bends slowly, the branches sway faster and out of step, the leaves
//   flutter quickly. Gusts roll across the land as waves.
// All the painting (leaves, bark) is done here in code; no image files.

import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { photo } from './textures.js';

// ---------------------------------------------------------------- textures

function makeTexture(w, h, paint) {
  const data = new Uint8Array(w * h * 4);
  paint(data, w, h);
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

// Leaf atlas, 2 x 2 tiles: 0 broad-leaf cluster, 1 needle spray,
// 2 palm frond (long axis = u), 3 unused. Painted pale so the plant's own
// colour (set per tree, changing with the seasons) tints it.
let LEAF_TEX = null;
function leafTexture() {
  if (LEAF_TEX) return LEAF_TEX;
  const ph = photo('leaves'); // photographed leaves when available
  if (ph) return (LEAF_TEX = ph);
  const S = 512, T = 256;
  LEAF_TEX = makeTexture(S, S, (d) => {
    const rnd = mulberry32(7);
    const put = (x, y, v, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      d[i] = Math.min(255, v * 0.9); d[i + 1] = Math.min(255, v); d[i + 2] = Math.min(255, v * 0.78); d[i + 3] = a;
    };
    // one leaf: pointed oval from (x0,y0) along angle a
    const leaf = (ox, oy, x0, y0, a, len, wid, tone) => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const R = Math.ceil(len + wid);
      for (let py = -R; py <= R; py++) for (let px = -R; px <= R; px++) {
        const u = px * ca + py * sa, v = -px * sa + py * ca;
        if (u < 0 || u > len) continue;
        const half = wid * Math.pow(Math.sin((Math.PI * u) / len), 0.8);
        if (Math.abs(v) > half) continue;
        const vein = Math.abs(v) < 0.8 ? 0.78 : 1;
        const shade = (0.72 + 0.28 * (1 - Math.abs(v) / half) * 0.6 + 0.15 * (u / len)) * tone * vein;
        const x = ox + x0 + px, y = oy + y0 + py;
        if (x < ox || y < oy || x >= ox + T || y >= oy + T) continue;
        put(x, y, 255 * shade);
      }
    };
    const line = (ox, oy, x0, y0, x1, y1, w, v) => {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
        for (let a = -w; a <= w; a++) for (let b = -w; b <= w; b++) {
          const X = ox + x + a, Y = oy + y + b;
          if (X >= ox && Y >= oy && X < ox + T && Y < oy + T) put(X, Y, v);
        }
      }
    };
    // tile 0: broad leaves around a few twigs
    for (let k = 0; k < 34; k++) {
      const a = rnd() * Math.PI * 2, r = 18 + rnd() * 78;
      const cx = 128 + Math.cos(a) * r * 0.6, cy = 128 + Math.sin(a) * r * 0.6;
      leaf(0, 0, cx, cy, a + (rnd() - 0.5) * 1.2, 34 + rnd() * 20, 12 + rnd() * 6, 0.75 + rnd() * 0.3);
    }
    // tile 1: needle sprays on a twig
    for (let s = 0; s < 3; s++) {
      const y0 = 60 + s * 65, x0 = 20, x1 = 236;
      line(T, 0, x0, y0, x1, y0 + 10, 1, 150);
      for (let x = x0; x < x1; x += 4) {
        const y = y0 + ((x - x0) / (x1 - x0)) * 10, L = 22 + rnd() * 10;
        line(T, 0, x, y, x + L * 0.5, y - L, 0.5, 200 + rnd() * 50);
        line(T, 0, x, y, x + L * 0.5, y + L, 0.5, 190 + rnd() * 50);
      }
    }
    // tile 2: palm frond: midrib along u, leaflets angled toward the tip
    line(0, T, 0, 128, 255, 128, 1, 170);
    for (let x = 4; x < 250; x += 5) {
      const L = 118 * Math.pow(1 - x / 256, 0.45) * (0.85 + rnd() * 0.3);
      leaf(0, T, x, 128, -0.55 - rnd() * 0.15, L, 3.2, 0.85 + rnd() * 0.2);
      leaf(0, T, x, 128, 0.55 + rnd() * 0.15, L, 3.2, 0.85 + rnd() * 0.2);
    }
  });
  return LEAF_TEX;
}

let BARK_TEX = null;
function barkTexture() {
  if (BARK_TEX) return BARK_TEX;
  const ph = photo('bark');
  if (ph) return (BARK_TEX = ph);
  BARK_TEX = makeTexture(128, 256, (d, w, h) => {
    const rnd = mulberry32(11);
    const col = Array.from({ length: w }, () => rnd());
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const wob = Math.sin(y * 0.09 + col[(x * 3) % w] * 6) * 3;
      const xx = Math.floor(x + wob + w) % w;
      const ridge = 0.5 + 0.5 * Math.sin((xx / w) * Math.PI * 2 * 9 + col[xx] * 2);
      const v = (0.62 + 0.3 * ridge * ridge + 0.12 * (col[(xx + y) % w] - 0.5)) * 255;
      const i = (y * w + x) * 4;
      d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.92; d[i + 3] = 255;
    }
  });
  return BARK_TEX;
}

// ---------------------------------------------------------------- geometry

class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.w = []; this.c = []; this.i = []; }
  v(p, n, u, v, w, c = 1) {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.w.push(w[0], w[1], w[2], w[3]);
    this.c.push(c, c, c);
    return this.p.length / 3 - 1;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.w, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

function anyPerp(t, out) {
  out.set(Math.abs(t.y) < 0.9 ? 0 : 1, Math.abs(t.y) < 0.9 ? 1 : 0, 0).cross(t).normalize();
  return out;
}

// What each kind of plant looks like, as growth rules.
// trunk: share of height that is bare trunk; kids: branches per level;
// start: where on the parent they begin (0 base, 1 tip); angle from the parent
// (degrees); len: length relative to the parent; rise: bend toward the sky
// per step (negative droops); gnarl: random bending; leaves: cards per
// branch at the last levels, size in blocks, tile in the atlas.
const KINDS = {
  // temperate broadleaf
  broadleaf: { trunk: 0.48, radius: 0.055, kids: [6, 4, 3], start: [0.5, 0.25, 0.3], angle: [52, 42, 38], len: [0.62, 0.62, 0.55], rise: [0.02, 0.05, 0.06, 0.04], gnarl: [0.08, 0.22, 0.24, 0.25], leaf: { per: 4, size: 0.7, tile: 0, from: 2 } },
  beech: { trunk: 0.42, radius: 0.05, kids: [7, 4, 3], start: [0.45, 0.25, 0.3], angle: [42, 40, 36], len: [0.66, 0.6, 0.5], rise: [0.02, 0.06, 0.05, 0.03], gnarl: [0.03, 0.12, 0.16, 0.2], leaf: { per: 5, size: 0.65, tile: 0, from: 2 } },
  maple: { trunk: 0.4, radius: 0.05, kids: [6, 4, 3], start: [0.45, 0.25, 0.3], angle: [38, 40, 35], len: [0.66, 0.6, 0.5], rise: [0.04, 0.06, 0.05, 0.03], gnarl: [0.04, 0.16, 0.2, 0.2], leaf: { per: 4, size: 0.65, tile: 0, from: 2 } },
  birch: { trunk: 0.62, radius: 0.03, kids: [8, 3], start: [0.35, 0.3], angle: [34, 48], len: [0.42, 0.55], rise: [0.03, 0.02, -0.03], gnarl: [0.04, 0.14, 0.2], leaf: { per: 3, size: 0.45, tile: 0, from: 1 } },
  willow: { trunk: 0.36, radius: 0.06, kids: [6, 5], start: [0.6, 0.3], angle: [55, 75], len: [0.6, 0.75], rise: [0.04, -0.12, -0.22], gnarl: [0.12, 0.12, 0.08], leaf: { per: 6, size: 0.55, tile: 1, from: 1 } },
  // conifers
  spruce: { trunk: 1.0, radius: 0.045, kids: [20, 4], start: [0.1, 0.2], angle: [100, 55], len: [0.27, 0.42], rise: [0.0, -0.06, -0.02], gnarl: [0.02, 0.05, 0.1], leaf: { per: 5, size: 0.5, tile: 1, from: 1, flat: true }, cone: true },
  fir: { trunk: 1.0, radius: 0.045, kids: [17, 4], start: [0.15, 0.2], angle: [90, 55], len: [0.32, 0.42], rise: [0.0, -0.01, 0.0], gnarl: [0.02, 0.05, 0.08], leaf: { per: 5, size: 0.55, tile: 1, from: 1, flat: true }, cone: true },
  pine: { trunk: 1.0, radius: 0.045, kids: [9, 4], start: [0.55, 0.25], angle: [68, 50], len: [0.3, 0.5], rise: [0.0, 0.05, 0.05], gnarl: [0.06, 0.2, 0.2], leaf: { per: 5, size: 0.6, tile: 1, from: 1, flat: true } },
  larch: { trunk: 1.0, radius: 0.04, kids: [15, 3], start: [0.2, 0.25], angle: [82, 50], len: [0.3, 0.4], rise: [0.0, -0.03, -0.04], gnarl: [0.03, 0.08, 0.12], leaf: { per: 3, size: 0.5, tile: 1, from: 1, flat: true }, cone: true },
  redwood: { trunk: 1.0, radius: 0.05, kids: [24, 3], start: [0.38, 0.25], angle: [95, 55], len: [0.14, 0.45], rise: [0.0, -0.02, 0.0], gnarl: [0.01, 0.06, 0.1], leaf: { per: 4, size: 0.6, tile: 1, from: 1, flat: true }, cone: true, buttress: 0.6 },
  cypress: { trunk: 1.0, radius: 0.04, kids: [24, 3], start: [0.06, 0.2], angle: [22, 25], len: [0.22, 0.4], rise: [0.0, 0.03, 0.03], gnarl: [0.01, 0.05, 0.08], leaf: { per: 4, size: 0.45, tile: 1, from: 1 }, cone: true },
  juniper: { trunk: 0.0, radius: 0.03, stems: 3, kids: [4, 3], start: [0.25, 0.3], angle: [45, 40], len: [0.6, 0.5], rise: [0.03, 0.03, 0.03], gnarl: [0.35, 0.3, 0.3], leaf: { per: 5, size: 0.4, tile: 1, from: 1 } },
  // dry evergreen and dry tropics
  olive: { trunk: 0.3, radius: 0.07, kids: [4, 4, 3], start: [0.7, 0.25, 0.3], angle: [50, 45, 40], len: [0.75, 0.6, 0.5], rise: [0.02, 0.03, 0.02, 0.0], gnarl: [0.35, 0.3, 0.25, 0.2], leaf: { per: 4, size: 0.45, tile: 0, from: 2 } },
  acacia: { trunk: 0.38, radius: 0.05, kids: [3, 5, 3], start: [0.85, 0.35, 0.3], angle: [38, 62, 50], len: [0.85, 0.55, 0.5], rise: [0.03, 0.05, 0.0, 0.0], gnarl: [0.1, 0.18, 0.2, 0.2], leaf: { per: 4, size: 0.7, tile: 0, from: 2, flat: true } },
  baobab: { trunk: 0.62, radius: 0.12, kids: [6, 3], start: [0.92, 0.3], angle: [62, 48], len: [0.3, 0.55], rise: [0.03, 0.02, 0.0], gnarl: [0.02, 0.25, 0.25], leaf: { per: 2, size: 0.5, tile: 0, from: 1 }, swell: true },
  // tropical rainforest
  jungle: { trunk: 0.74, radius: 0.06, kids: [6, 3, 3], start: [0.82, 0.3, 0.3], angle: [68, 45, 40], len: [0.38, 0.6, 0.55], rise: [0.03, 0.04, 0.05, 0.03], gnarl: [0.04, 0.16, 0.2, 0.2], leaf: { per: 4, size: 0.85, tile: 0, from: 2 } },
  emergent: { trunk: 0.8, radius: 0.05, kids: [6, 4, 3], start: [0.88, 0.25, 0.3], angle: [75, 45, 40], len: [0.32, 0.6, 0.5], rise: [0.02, 0.03, 0.04, 0.03], gnarl: [0.02, 0.14, 0.2, 0.2], leaf: { per: 4, size: 0.9, tile: 0, from: 2, flat: true }, buttress: 1.0 },
  mangrove: { trunk: 0.45, radius: 0.045, kids: [6, 4], start: [0.4, 0.3], angle: [55, 45], len: [0.6, 0.5], rise: [0.02, 0.03, 0.02], gnarl: [0.15, 0.2, 0.2], leaf: { per: 5, size: 0.55, tile: 0, from: 1 }, roots: 9 },
  palm: { palm: true, radius: 0.06, lean: 0.3, fronds: 15, frondLen: 0.47, droop: 0.32 },
  treefern: { palm: true, radius: 0.08, lean: 0.06, fronds: 20, frondLen: 0.5, droop: 0.18, pitch0: 0.55 },
  cactus: { cactus: true, radius: 0.13 },
  // low plants
  shrub: { trunk: 0.0, radius: 0.025, stems: 4, kids: [3, 2], start: [0.3, 0.3], angle: [40, 40], len: [0.6, 0.55], rise: [0.05, 0.05, 0.05], gnarl: [0.15, 0.25, 0.25], leaf: { per: 5, size: 0.32, tile: 0, from: 1 } },
  dwarf: { trunk: 0.0, radius: 0.015, stems: 5, kids: [3], start: [0.2], angle: [60], len: [0.6], rise: [-0.02, 0.0], gnarl: [0.3, 0.3], leaf: { per: 5, size: 0.22, tile: 0, from: 1 } },
};

// Build one plant. Returns { bark, leaf } geometries, in blocks, base at 0.
// thick: trunk and branch thickness factor (the full-size moon uses slimmer
// trunks for its full-height trees; 1 keeps the old look).
// form: how the tree grew, from -1 (in a dense forest: shaded neighbours make
// it race upward, so a tall bare trunk that shed its lower branches, a small
// crown high up and a slim trunk) to +1 (alone in the open: branches kept low
// to catch light from the side, a broad crown, a stout trunk against the
// wind). 0 keeps the old look. leafMul: size of the leaf clusters (bigger
// for full-height trees, so their crowns stay as full).
export function growPlant(kind, H, seed, far = false, thick = 1, form = 0, leafMul = 1) {
  let K = KINDS[kind];
  // full-height trees (leafMul > 1, the new engine): see below
  const full = leafMul > 1;
  // crowded conifers shed their shaded lower branches: the live crown starts high
  const shed = full && K.trunk >= 1 && form < 0 ? 0.35 : 0.15;
  if (form && K.kids && !K.stems) {
    const f = form, cone = K.trunk >= 1, cl = (x, a, b) => Math.min(b, Math.max(a, x));
    const tr = cone ? 1 : cl(K.trunk - (f > 0 ? 0.12 : 0.15) * f, 0.05, 0.9);
    K = { ...K, trunk: tr,
      start: K.start.map((v, i) => (i ? v : cl(v - (f > 0 ? 0.12 : shed) * f, 0.02, Math.max(v, shed > 0.15 ? 0.75 : 0.72)))),
      len: K.len.map((v, i) => (i ? v : v * (1 + 0.22 * f) * (cone ? 1 : K.trunk / tr))),
      angle: K.angle.map((v, i) => (i ? v : v + 8 * f)) };
    thick *= 1 + 0.2 * f;
  }
  const rnd = mulberry32(seed);
  const bark = new Geo(), leaf = new Geo();
  const bendW = (y) => 0.05 * H * Math.pow(Math.max(y, 0) / H, 2);
  const crown = new THREE.Vector3(0, H * 0.68, 0);
  const sidesFor = (level, r) => (far ? 3 : r > 0.05 ? 7 : r > 0.025 ? 5 : 3);

  // a tube along a spine of { p, r, sway }
  const tube = (pts, sides, phase) => {
    const base = bark.p.length / 3;
    const t = new THREE.Vector3(), n = new THREE.Vector3(), bn = new THREE.Vector3(), dir = new THREE.Vector3();
    t.subVectors(pts[1].p, pts[0].p).normalize();
    anyPerp(t, n);
    let vAcc = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p;
      t.subVectors(b, a).normalize();
      n.addScaledVector(t, -n.dot(t)).normalize();
      bn.crossVectors(t, n);
      if (i > 0) vAcc += pts[i].p.distanceTo(pts[i - 1].p) / Math.max(0.15, pts[i].r * 6.28);
      for (let s = 0; s <= sides; s++) {
        const ang = (s / sides) * Math.PI * 2;
        dir.copy(n).multiplyScalar(Math.cos(ang)).addScaledVector(bn, Math.sin(ang));
        _a.copy(pts[i].p).addScaledVector(dir, pts[i].r);
        bark.v(_a, dir, s / sides, vAcc, [bendW(_a.y), pts[i].sway, phase, 0]);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sides; s++) {
      const a = base + i * (sides + 1) + s, b = a + sides + 1;
      bark.i.push(a, a + 1, b, b, a + 1, b + 1);
    }
  };

  // a leaf card, both faces, lit as part of the crown
  const card = (c, ax, ay, size, tile, sway, phase, flat) => {
    const u0 = (tile % 2) * 0.5, v0 = Math.floor(tile / 2) * 0.5;
    const nrm = _c.subVectors(c, crown).add(_b.set(0, flat ? 1.6 : 0.5, 0)).normalize().clone();
    const flutter = far ? 0.015 : 0.03;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const ids = corners.map(([x, y]) => {
      _a.copy(c).addScaledVector(ax, x * size * 0.5).addScaledVector(ay, y * size * 0.5);
      return leaf.v(_a, nrm, u0 + (x + 1) * 0.25, v0 + (y + 1) * 0.25, [bendW(_a.y), sway, phase, flutter]);
    });
    leaf.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    leaf.i.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]); // back face
  };

  // far away: only trunk and main limbs, with fewer, bigger leaf cards
  const levels = K.kids ? (far ? 1 : K.kids.length) : 0;
  // full-height trees: slimmer limbs, conifers with more needle sprays,
  // tilted every way so they show from any side
  // needle sprays (tile 1) are not blown up past 1.7x, or their needles show
  // as coarse stripes: more of them instead
  const needles = full && K.leaf && K.leaf.tile === 1, sizeMul = needles ? Math.min(leafMul, 1.7) : leafMul;
  const leafPer = K.leaf ? (far ? (K.cone ? 2 : 3) : Math.round(K.leaf.per * (needles ? 1.6 * leafMul / sizeMul : full && K.trunk >= 1 ? 1.6 : 1))) : 0;
  const leafSize = K.leaf ? K.leaf.size * sizeMul * (far ? (K.cone ? 1.7 : 2.3) : 1) : 0;

  const branch = (origin, dir, len, rad, level, sway0, phase) => {
    const segs = level === 0 ? (far ? 3 : 7) : far ? 2 : level >= 2 ? 2 : 4;
    const pts = [];
    const p = origin.clone(), d = dir.clone();
    for (let k = 0; k <= segs; k++) {
      const f = k / segs;
      let rr = Math.max(rad * (1 - f * 0.75), 0.006);
      if (level === 0 && K.buttress) rr *= 1 + K.buttress * 2.2 * Math.max(0, 1 - f / 0.14) ** 2; // flared base
      if (level === 0 && K.swell) rr *= 1 + 0.5 * Math.sin(Math.PI * Math.min(1, f * 1.1)); // bottle trunk
      pts.push({ p: p.clone(), r: rr, sway: sway0 + (level === 0 ? 0 : 0.035 * f * len * level) });
      if (k < segs) {
        const g = K.gnarl[Math.min(level, K.gnarl.length - 1)];
        d.x += (rnd() - 0.5) * g; d.y += (rnd() - 0.5) * g; d.z += (rnd() - 0.5) * g;
        d.y += K.rise[Math.min(level, K.rise.length - 1)];
        d.normalize();
        p.addScaledVector(d, len / segs);
      }
    }
    // twigs thinner than about 2 cm are hidden by their leaves: no wood for them
    if (rad >= 0.011 || level < 2) tube(pts, sidesFor(level, rad), phase);
    const at = (f) => {
      const x = f * segs, k = Math.min(segs - 1, Math.floor(x)), t = x - k;
      return { p: pts[k].p.clone().lerp(pts[k + 1].p, t), r: pts[k].r + (pts[k + 1].r - pts[k].r) * t, sway: pts[k].sway + (pts[k + 1].sway - pts[k].sway) * t, t: pts[k + 1].p.clone().sub(pts[k].p).normalize() };
    };
    if (level < levels) {
      const n = Math.max(2, Math.round(K.kids[level] * (far ? 0.6 : 1)));
      const st = K.start[level];
      let az = rnd() * 6.28;
      for (let j = 0; j < n; j++) {
        const f = st + (1 - st) * Math.min(0.98, (j + 0.2 + rnd() * 0.6) / n);
        const pt = at(f);
        az += 2.39996 + (rnd() - 0.5) * 0.4; // golden angle
        const perp = anyPerp(pt.t, new THREE.Vector3()).applyAxisAngle(pt.t, az);
        const ang = ((K.angle[level] + (rnd() - 0.5) * 16) * Math.PI) / 180;
        const cd = pt.t.clone().multiplyScalar(Math.cos(ang)).addScaledVector(perp, Math.sin(ang)).normalize();
        let cl = len * K.len[level] * (0.8 + rnd() * 0.4);
        if (K.cone && level === 0) cl = H * K.len[0] * (1.08 - f) + 0.1;
        branch(pt.p, cd, cl, Math.max(pt.r * (full ? (K.cone ? 0.3 : 0.5) : 0.6), 0.006), level + 1, pt.sway, phase + rnd() * 6);
      }
    }
    if (K.leaf && level >= Math.min(K.leaf.from, levels)) {
      for (let j = 0; j < leafPer; j++) {
        // (needles clothe a conifer's shoots right back to the trunk)
        const pt = at(needles && level === 1 ? 0.08 + 0.92 * rnd() : 0.3 + 0.7 * rnd());
        const c = pt.p.add(_b.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(leafSize * 0.4));
        let ax, ay;
        if (K.leaf.flat) {
          ax = pt.t.clone(); ax.y *= 0.3; ax.normalize();
          ay = new THREE.Vector3().crossVectors(ax, UP).normalize();
          ay.y += (rnd() - 0.5) * (full ? 1.6 : 0.5); ay.normalize();
        } else {
          ax = new THREE.Vector3().randomDirection();
          ay = new THREE.Vector3().randomDirection().cross(ax).normalize();
        }
        card(c, ax, ay, leafSize * (0.8 + rnd() * 0.4), K.leaf.tile, pt.sway + 0.02, phase + rnd() * 6, K.leaf.flat);
      }
    }
  };

  if (K.palm) {
    // a leaning, curving trunk with fronds at the top
    const lean = K.lean * (0.6 + rnd() * 0.7), az = rnd() * 6.28;
    const d = new THREE.Vector3(Math.cos(az) * lean, 1, Math.sin(az) * lean).normalize();
    const pts = [];
    const p = new THREE.Vector3();
    const segs = far ? 4 : 9, step = H / segs;
    for (let k = 0; k <= segs; k++) {
      pts.push({ p: p.clone(), r: K.radius * (1 - (k / segs) * 0.35) * (k === 0 ? 1.4 : 1), sway: 0 });
      d.y += 0.045; d.normalize();
      p.addScaledVector(d, step);
    }
    tube(pts, far ? 4 : 7, 0);
    const top = pts[pts.length - 1].p;
    const nf = far ? 8 : K.fronds;
    for (let f = 0; f < nf; f++) {
      const a = (f / nf) * 6.28 + rnd() * 0.3;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const side = new THREE.Vector3().crossVectors(out, UP).normalize();
      let pitch = (K.pitch0 || 0.5) + rnd() * 0.6;
      const L = H * (K.frondLen - 0.05 + rnd() * 0.12), segsF = far ? 3 : 6, wid = 0.42;
      let q = top.clone(), prev = null;
      const ph = rnd() * 6;
      for (let k = 0; k <= segsF; k++) {
        const u = k / segsF;
        const w2 = wid * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.12)) * 0.5;
        const nrm = new THREE.Vector3(0, 1, 0).addScaledVector(out, 0.4).normalize();
        const sway = 0.03 + 0.1 * u;
        const ids = [
          leaf.v(_a.copy(q).addScaledVector(side, -w2), nrm, u * 0.5, 0.5 + 0.0, [bendW(q.y), sway, ph, 0.04]),
          leaf.v(_a.copy(q).addScaledVector(side, w2), nrm, u * 0.5, 0.5 + 0.5, [bendW(q.y), sway, ph, 0.04]),
        ];
        if (prev) {
          leaf.i.push(prev[0], ids[0], prev[1], prev[1], ids[0], ids[1]);
          leaf.i.push(prev[0], prev[1], ids[0], prev[1], ids[1], ids[0]);
        }
        prev = ids;
        pitch -= K.droop; // fronds arch over and droop
        q = q.clone().addScaledVector(out, (Math.cos(pitch) * L) / segsF).addScaledVector(UP, (Math.sin(pitch) * L) / segsF);
      }
    }
  } else if (K.cactus) {
    // a thick ribbed column with a few arms that turn upward
    const segs = far ? 3 : 6;
    const col = (o, d0, len, r, rise) => {
      const pts = [], p = o.clone(), d = d0.clone();
      for (let k = 0; k <= segs; k++) {
        pts.push({ p: p.clone(), r: r * (k === segs ? 0.75 : 1), sway: 0 });
        d.y += rise; d.normalize();
        p.addScaledVector(d, len / segs);
      }
      tube(pts, far ? 5 : 10, 0);
      return pts;
    };
    col(new THREE.Vector3(), UP, H, K.radius, 0);
    const arms = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < arms; k++) {
      const a = rnd() * 6.28, y = H * (0.3 + rnd() * 0.3);
      col(new THREE.Vector3(Math.cos(a) * K.radius * 0.6, y, Math.sin(a) * K.radius * 0.6), new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)), H * (0.35 + rnd() * 0.2), K.radius * 0.7, 0.45);
    }
  } else if (K.stems) {
    for (let s = 0; s < K.stems; s++) {
      const a = rnd() * 6.28, tilt = 0.25 + rnd() * 0.45;
      const d = new THREE.Vector3(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
      branch(new THREE.Vector3(), d, H * (0.7 + rnd() * 0.3), K.radius, 0, 0.02, rnd() * 6);
    }
  } else {
    if (K.roots) {
      // stilt roots arching from the trunk down into the mud
      for (let k = 0; k < (far ? 4 : K.roots); k++) {
        const a = (k / K.roots) * 6.28 + rnd() * 0.5, h0 = H * (0.18 + rnd() * 0.14), reach = H * (0.22 + rnd() * 0.12);
        const pts = [];
        for (let j = 0; j <= 5; j++) {
          const u = j / 5;
          pts.push({ p: new THREE.Vector3(Math.cos(a) * reach * u, h0 * (1 - u * u) - 0.1 * u, Math.sin(a) * reach * u), r: K.radius * H * thick * 0.35 * (1 - u * 0.4), sway: 0 });
        }
        tube(pts, far ? 3 : 4, 0);
      }
    }
    branch(new THREE.Vector3(), UP.clone(), H * K.trunk, K.radius * H * thick, 0, 0, rnd() * 6);
    // full-height conifers: the stubs of shed branches up the bare trunk
    // (their own random numbers, so the living tree is unchanged)
    if (full && K.trunk >= 1 && !far) {
      const sr = mulberry32(seed ^ 0x51ab), top = H * K.start[0], R0 = K.radius * H * thick;
      let az = sr() * 6.28;
      for (let y = H * 0.06; y < top - 0.2; y += 0.22 + sr() * 0.25) {
        az += 2.4 + (sr() - 0.5) * 0.8;
        const r = R0 * (1 - 0.75 * (y / H)), len = 0.15 + sr() * 0.35 * (0.4 + y / top);
        const d = new THREE.Vector3(Math.cos(az), -0.15 - sr() * 0.25, Math.sin(az)).normalize();
        const p0 = new THREE.Vector3(Math.cos(az) * r * 0.7, y, Math.sin(az) * r * 0.7);
        tube([{ p: p0, r: 0.025 + 0.02 * sr(), sway: 0 }, { p: p0.clone().addScaledVector(d, r * 0.3 + len), r: 0.008, sway: 0 }], 3, 0);
      }
    }
  }
  return { bark: bark.build(), leaf: leaf.i.length ? leaf.build() : null };
}

// ---------------------------------------------------------------- wind

// Shared by every plant material. uWindW: wind at the viewer as a world
// vector (direction and strength); uGust: 0 calm .. 1 gusty.
export function createWind() {
  return { uTime: { value: 0 }, uWindW: { value: new THREE.Vector3(0.3, 0, 0) }, uGust: { value: 0.3 } };
}

const WIND_DECL = 'attribute vec4 aWind;\nuniform float uTime;\nuniform vec3 uWindW;\nuniform float uGust;';
const WIND_BODY = /* glsl */ `
{
  vec3 ip = vec3(0.0);
  vec3 wl = uWindW;
  #ifdef USE_INSTANCING
    ip = instanceMatrix[3].xyz;
    mat3 im = mat3(instanceMatrix);
    float sc = max(length(im[0]), 1e-4);
    wl = vec3(dot(im[0], uWindW), dot(im[1], uWindW), dot(im[2], uWindW)) / sc;
  #endif
  // wind blows along the ground, not into it
  float str0 = length(wl);
  wl.y = 0.0;
  wl = length(wl) > 1e-4 ? normalize(wl) * str0 : vec3(0.0);
  float str = str0;
  float ph = dot(ip, vec3(0.13, 0.17, 0.11)) + aWind.z;
  // gusts travel across the land as waves along the wind
  float wave = 0.5 + 0.5 * sin(dot(ip, uWindW) * 0.45 - uTime * 1.7);
  float gust = uGust * wave;
  // 1. the trunk bends slowly away from the wind
  transformed += wl * aWind.x * (0.75 + 0.25 * sin(uTime * 0.9 + ph)) * (1.0 + gust * 1.5);
  // 2. branches sway faster, out of step with the trunk
  transformed += (wl * 0.6 + vec3(0.0, 0.4 * str, 0.0)) * aWind.y * sin(uTime * 2.3 + ph * 3.0) * (0.5 + gust);
  // 3. leaves flutter
  transformed += objectNormal * aWind.w * (0.25 + str) * sin(uTime * 10.0 + ph * 5.0 + position.x * 5.0 + position.z * 3.0);
}
`;

export function addWind(mat, wind, key) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_DECL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND_BODY);
  };
  mat.customProgramCacheKey = () => 'wind-' + key;
  return mat;
}

export function barkMaterial(wind) {
  return addWind(new THREE.MeshLambertMaterial({ map: barkTexture() }), wind, 'bark');
}
export function leafMaterial(wind) {
  return addWind(new THREE.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.42 }), wind, 'leaf');
}
// shadows of leaf cards follow the painted leaves, not the square cards
export function leafDepthMaterial() {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTexture(), alphaTest: 0.42 });
}

// An instanced batch that grows as needed.
export class Batch {
  constructor(geo, mat, group, depthMat = null, shadows = true) {
    this.geo = geo; this.mat = mat; this.group = group; this.depth = depthMat; this.shadows = shadows;
    this.mesh = null; this.cap = 0; this.n = 0;
    this.grow(64);
  }
  grow(cap) {
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.castShadow = this.shadows; m.receiveShadow = true; m.frustumCulled = false;
    if (this.depth) m.customDepthMaterial = this.depth;
    if (this.mesh) {
      m.instanceMatrix.array.set(this.mesh.instanceMatrix.array.subarray(0, this.n * 16));
      m.instanceColor.array.set(this.mesh.instanceColor.array.subarray(0, this.n * 3));
      this.group.remove(this.mesh);
      this.mesh.dispose();
    }
    m.count = 0;
    this.group.add(m);
    this.mesh = m; this.cap = cap;
  }
  begin() { this.n = 0; }
  push(M4, col) {
    if (this.n >= this.cap) this.grow(this.cap * 2);
    this.mesh.setMatrixAt(this.n, M4);
    this.mesh.setColorAt(this.n, col);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- grass

// A clump of blades, about 0.5 m across. Base dark, tips light; the clump's
// own colour (from the climate and season) tints it.
function grassClump(seed) {
  const rnd = mulberry32(seed);
  const g = new Geo();
  const up = new THREE.Vector3(0, 1, 0);
  for (let b = 0; b < 11; b++) {
    const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 0.13;
    const base = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    const face = rnd() * 6.28;
    const side = new THREE.Vector3(Math.cos(face), 0, Math.sin(face));
    const lean = new THREE.Vector3(-Math.sin(face), 0, Math.cos(face)).multiplyScalar((rnd() - 0.3) * 0.5);
    const h = 0.14 + rnd() * 0.14, w = 0.011 + rnd() * 0.006, ph = rnd() * 6;
    const rows = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const c = base.clone().addScaledVector(up, h * t).addScaledVector(lean, h * t * t);
      const half = w * (1 - t * 0.9);
      const tone = 0.42 + 0.58 * t;
      const wnd = [0.55 * t * t * h, 0, ph, 0];
      rows.push([
        g.v(_a.copy(c).addScaledVector(side, -half), up, 0, t, wnd, tone),
        g.v(_a.copy(c).addScaledVector(side, half), up, 1, t, wnd, tone),
      ]);
    }
    for (let k = 0; k < 3; k++) {
      const [a0, a1] = rows[k], [b0, b1] = rows[k + 1];
      g.i.push(a0, a1, b0, b0, a1, b1, a0, b0, a1, b0, b1, a1);
    }
  }
  return g.build();
}

export class Grass {
  constructor(group, wind) {
    this.mat = addWind(new THREE.MeshLambertMaterial({ vertexColors: true }), wind, 'grass');
    this.batch = new Batch(grassClump(5), this.mat, group, null, false);
    this.batch.mesh.visible = false;
    this.center = new THREE.Vector3(1e9, 0, 0);
    this.timer = 0;
    this.visible = false;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
    this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._n = new THREE.Vector3();
    this._c = new THREE.Color();
    this.xyz = [0, 0, 0];
  }

  setVisible(v) { this.visible = v; this.batch.mesh.visible = v; }

  // pos: viewer position. colourAt(lat, elev, moist) -> { col: Color, height } or null
  update(dt, pos, world, colourAt) {
    if (!this.visible) return;
    this.timer += dt;
    if (this.center.distanceTo(pos) < 2.5 && this.timer < 4) return;
    this.timer = 0;
    this.center.copy(pos);
    this.rebuild(world, colourAt);
  }

  rebuild(w, colourAt) {
    const RAD = 13, N = w.N, c = w.c, vox = w.vox;
    const cx = Math.floor(this.center.x + c), cy = Math.floor(this.center.y + c), cz = Math.floor(this.center.z + c);
    const rnd = mulberry32((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791));
    const B = this.batch, M4 = this._m, q = this._q, q2 = this._q2, S = this._s, P = this._p, n = this._n;
    const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    B.begin();
    for (let dz = -RAD; dz <= RAD; dz++) for (let dy = -RAD; dy <= RAD; dy++) for (let dx = -RAD; dx <= RAD; dx++) {
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > RAD * RAD) continue;
      const X = cx + dx, Yc = cy + dy, Z = cz + dz;
      if (!w.inb(X, Yc, Z)) continue;
      const i = X + N * (Yc + N * Z);
      if (vox[i] !== 2) continue; // soil only (materials.js DIRT)
      const air = i - w.downDeltaI(i);
      if (vox[air] !== 0) continue; // open sky above
      if (w.radiusI(air) < w.seaR + 0.5) continue; // not under the sea
      const pl = w.place(X, Yc, Z);
      const look = colourAt(pl.lat, pl.elev, pl.moist);
      if (!look) continue;
      n.set(pl.nx, pl.ny, pl.nz);
      anyPerp(n, T1); T2.crossVectors(n, T1);
      w.surfacePoint(i, air, P);
      const base = P.clone();
      const count = Math.round(7 * look.density);
      for (let k = 0; k < count; k++) {
        // jitter over the block's ground, then find the ground along "up"
        const jx = rnd() - 0.5, jy = rnd() - 0.5;
        const q0 = base.clone().addScaledVector(T1, jx * 1.6).addScaledVector(T2, jy * 1.6);
        let lo = -1.2, hi = 1.2;
        if (w.fieldAt(q0.x + n.x * lo, q0.y + n.y * lo, q0.z + n.z * lo) < 127.5) continue;
        if (w.fieldAt(q0.x + n.x * hi, q0.y + n.y * hi, q0.z + n.z * hi) >= 127.5) continue;
        for (let it = 0; it < 7; it++) {
          const mid = (lo + hi) / 2;
          if (w.fieldAt(q0.x + n.x * mid, q0.y + n.y * mid, q0.z + n.z * mid) >= 127.5) lo = mid; else hi = mid;
        }
        q0.addScaledVector(n, lo - 0.02);
        const dist = q0.distanceTo(this.center);
        const fade = Math.min(1, Math.max(0, (RAD - 1 - dist) / 3));
        if (fade <= 0.05) continue;
        q.setFromUnitVectors(Y, n);
        q2.setFromAxisAngle(Y, rnd() * 6.28);
        q.multiply(q2);
        const s = look.height * (0.7 + rnd() * 0.6) * fade;
        S.set(0.8 + rnd() * 0.5, s, 0.8 + rnd() * 0.5);
        M4.compose(q0, q, S);
        this._c.copy(look.col).multiplyScalar(0.85 + rnd() * 0.3);
        B.push(M4, this._c);
      }
    }
    B.end();
  }
}
