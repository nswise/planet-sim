// Draws the plants on the full-size moon. Where they grow is worked out in
// the background workers (placement.js), chunk by chunk; this keeps each
// shown chunk's plants and draws them all as instanced meshes:
// - near you (under 50 m): the full tree models of the old engine
//   (vegetation.js), grown at their real height;
// - farther, up to about 6 km: pictures of the same full models (taken once
//   when the page opens, for each species and growth form) on three crossed
//   cards, as big games draw far forests; beyond about 400 m fewer and a little
//   wider the farther they are;
// - grass, ferns, flowers, reeds, water lilies and seagrass: within about 80 m.
// The instance lists are only rebuilt when the shown chunks change or you
// move a few metres, never every frame, and only from the shown chunks, so
// the cost does not grow with the size of the world.

import * as THREE from 'three';
import { Flora, FORM_NAMES } from './floraAssets.js';
import { growPlant, barkMaterial, leafMaterial, leafDepthMaterial, createWind, addWind } from '../vegetation.js';
import { mulberry32 } from '../noise.js';
import { TYPES, T_ID, PER, BLOCK, habitatAt } from './placement.js';
import { R } from './planet.js';
import { needleTexture, needleShadowTexture, foliageLight, barkNormal, addDistanceFade } from './foliage.js';
import { ChunkChanges, rebuildDue } from './perfmath.js'; // PERF hook

// conifers wear the dense needle fronds of foliage.js
const NEEDLE_KINDS = new Set(['spruce', 'fir', 'larch', 'pine', 'redwood', 'cypress', 'juniper']);

const NEAR_FADE_IN = 50;  // m: 3D trees and far cards crossfade smoothly from here to NEAR
const NEAR = 72;          // m: full 3D tree models fade out by here (zero pop, locked 60 FPS!)
const NEAR0 = 22;         // m: the Blender trees' full detail closer than this, their lighter model beyond
const SMALL_FAR = 52;     // m: grass and small plants fade out by here
const VARIANTS = 3;
const MOVE = 4.5;         // m moved before the lists are rebuilt

const TILE = 256, COLS = 16, ROWS = 6;  // the far trees' picture atlas: species x 3 growth forms
// trunks and leaf clusters for full-height trees (see model())
const thickOf = (t) => Math.min(1, Math.max(0.42, 1.25 - t.H / 16));
// (the old engine drew trees at 0.4 of this height with the same number of
// leaf clusters: bigger trees need clusters up to 1/0.4 as big to look as full)
// PACK types with no model of their own yet (TYPES[].grow, e.g. the gnarled
// giants) borrow the model of the kind they grow like, drawn bigger
const growOf = (t) => t.grow || t.kind;
const GROW_SCALE = TYPES.map((t) => {
  if (!t.grow) return 1;
  const base = TYPES.find((x) => x.kind === t.grow && !x.special);
  return base ? t.H / base.H : 1;
});
const leafMulOf = (t) => 1 + 1.5 * Math.min(1, Math.max(0, (t.H - 2) / 6));

// sRGB byte to linear, for instance colours
const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

// ---------------------------------------------------------------- geometry helpers
class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.w = []; this.c = []; this.i = []; }
  v(x, y, z, nx, ny, nz, u, v, w, c) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.w.push(w[0], w[1], w[2], w[3]); this.c.push(c[0], c[1], c[2]);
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
const NOWIND = [0, 0, 0, 0];
const WHITE = [1, 1, 1];
const CHAR = [0.09, 0.08, 0.07];   // FIRE hook (see fire.js): the bark tint of a charred tree
const gray = (t) => [t, t, t];

// Blades: a bent strip from the base (x, z) up to height h, `segs` rows.
function blade(g, rnd, x, z, h, w, lean, segs, toneLo, toneHi, sway = 0.5, flutter = 0) {
  const face = rnd() * 6.283, sx = Math.cos(face), sz = Math.sin(face);
  const lx = -sz * lean, lz = sx * lean, ph = rnd() * 6;
  const rows = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, half = w * (1 - 0.85 * t);
    const cx = x + lx * t * t * h, cz = z + lz * t * t * h, cy = h * t;
    const tone = gray(toneLo + (toneHi - toneLo) * t);
    const wnd = [sway * t * t * h, 0, ph, flutter * t];
    rows.push([g.v(cx - sx * half, cy, cz - sz * half, 0, 1, 0, 0, t, wnd, tone), g.v(cx + sx * half, cy, cz + sz * half, 0, 1, 0, 1, t, wnd, tone)]);
  }
  // both faces, each lit from above
  for (let k = 0; k < segs; k++) { const [a0, a1] = rows[k], [b0, b1] = rows[k + 1]; g.i.push(a0, a1, b0, b0, a1, b1, a0, b0, a1, b0, b1, a1); }
}

function grassTuft(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let b = 0; b < 7; b++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.2;
    blade(g, rnd, Math.cos(a) * r, Math.sin(a) * r, 0.28 + rnd() * 0.22, 0.022 + rnd() * 0.01, (rnd() - 0.3) * 0.6, 2, 0.45, 1.0, 0.4);
  }
  return g.build();
}
function reedClump(seed, heads) {
  const rnd = mulberry32(seed), g = new Geo();
  if (!heads) {
    for (let b = 0; b < 12; b++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.3;
      blade(g, rnd, Math.cos(a) * r, Math.sin(a) * r, 1.3 + rnd() * 0.5, 0.025, (rnd() - 0.5) * 0.25, 3, 0.55, 1.0, 0.25);
    }
  } else {
    // brown cattail heads on the tallest stalks: little 4-sided columns
    for (let b = 0; b < 4; b++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.22, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y0 = 1.35 + rnd() * 0.3, y1 = y0 + 0.22, rr = 0.03;
      const w0 = [0.25 * 1.6, 0, rnd() * 6, 0];
      const base = g.p.length / 3;
      for (let s = 0; s <= 4; s++) {
        const ang = (s / 4) * 6.283, nx = Math.cos(ang), nz = Math.sin(ang);
        g.v(x + nx * rr, y0, z + nz * rr, nx, 0, nz, 0, 0, w0, gray(1));
        g.v(x + nx * rr, y1, z + nz * rr, nx, 0, nz, 0, 1, w0, gray(1));
      }
      for (let s = 0; s < 4; s++) { const a0 = base + s * 2; g.i.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3); }
      // stalk tip above the head
      const t0 = g.v(x - 0.006, y1, z, 0, 1, 0, 0, 0, w0, gray(0.5)), t1 = g.v(x + 0.006, y1, z, 0, 1, 0, 1, 0, w0, gray(0.5)), t2 = g.v(x, y1 + 0.18, z, 0, 1, 0, 0.5, 1, w0, gray(0.5));
      g.i.push(t0, t1, t2);
    }
  }
  return g.build();
}
// A lacy 3D pinnate woodland fern: arching fronds with pairs of tapered leaflets
// (replaces the solid-paddle plants-v0 card so ferns look delicate up close).
function fern(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  const n = 7;
  for (let f = 0; f < n; f++) {
    const a = (f / n) * 6.283 + (rnd() - 0.5) * 0.45, ca = Math.cos(a), sa = Math.sin(a);
    const rx = -sa, rz = ca;
    const L = 0.48 + rnd() * 0.30, lift = 0.22 + rnd() * 0.16, ph = rnd() * 6;
    const pt = (t) => [ca * L * t, 0.03 + lift * Math.sin(t * 2.15) - 0.06 * t * t, sa * L * t];
    // thin dark central rachis stem
    const stW = 0.006, segs = 4;
    const srows = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, [x, y, z] = pt(t), w = stW * (1 - 0.7 * t);
      const wnd = [0.08 * t * t, 0.04 * t, ph, 0.015 * t];
      const tn = gray(0.32 + 0.35 * t);
      srows.push([g.v(x - rx * w, y, z - rz * w, 0, 1, 0, 0, t, wnd, tn), g.v(x + rx * w, y, z + rz * w, 0, 1, 0, 1, t, wnd, tn)]);
    }
    for (let k = 0; k < segs; k++) {
      const [a0, a1] = srows[k], [b0, b1] = srows[k + 1];
      g.i.push(a0, a1, b0, b0, a1, b1, a0, b0, a1, b0, b1, a1);
    }
    // pairs of angled tapered pinnae (leaflets) with air between each pair
    const pairs = 7;
    for (let k = 0; k < pairs; k++) {
      const t = 0.16 + 0.78 * (k / (pairs - 1));
      const [cx, cy, cz] = pt(t);
      const prof = Math.sin(Math.PI * (0.12 + 0.84 * (k / (pairs - 1)))) ** 0.75;
      const pLen = L * 0.23 * prof * (0.85 + 0.3 * rnd());
      const pWid = Math.min(0.034, pLen * 0.34);
      const wnd = [0.09 * t * t, 0.045 * t, ph + k * 0.4, 0.025 * t];
      const cBase = gray(0.42 + 0.38 * t), cTip = gray(0.68 + 0.38 * t);
      for (const sd of [-1, 1]) {
        const dx = rx * sd * 0.86 + ca * 0.50, dz = rz * sd * 0.86 + sa * 0.50;
        const bx = -dz * sd, bz = dx * sd;
        const dy = 0.02 * (1 - t);
        const v0 = g.v(cx, cy, cz, 0, 1, 0, 0, 0, wnd, cBase);
        const v1 = g.v(cx + dx * pLen * 0.45 + bx * pWid, cy + dy * 0.5, cz + dz * pLen * 0.45 + bz * pWid, bx * 0.2, 0.96, bz * 0.2, 0.5, 0, wnd, cTip);
        const v2 = g.v(cx + dx * pLen, cy + dy - 0.012, cz + dz * pLen, 0, 1, 0, 1, 0.5, wnd, cTip);
        const v3 = g.v(cx + dx * pLen * 0.45 - bx * pWid, cy + dy * 0.5, cz + dz * pLen * 0.45 - bz * pWid, -bx * 0.2, 0.96, -bz * 0.2, 0.5, 1, wnd, cTip);
        g.i.push(v0, v1, v2, v0, v2, v3, v0, v2, v1, v0, v3, v2);
      }
    }
  }
  return g.build();
}
function flowers(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let b = 0; b < 6; b++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.2, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.2 + rnd() * 0.2;
    const w = [0.2 * h, 0, rnd() * 6, 0.02];
    const s0 = g.v(x - 0.004, 0, z, 0, 1, 0, 0, 0, NOWIND, gray(0.35)), s1 = g.v(x + 0.004, 0, z, 0, 1, 0, 1, 0, NOWIND, gray(0.35)), s2 = g.v(x, h, z, 0, 1, 0, 0.5, 1, w, gray(0.35));
    g.i.push(s0, s1, s2, s0, s2, s1);
    // a little star of petals
    const c = g.v(x, h + 0.01, z, 0, 1, 0, 0.5, 0.5, w, gray(1.1));
    const rim = [];
    for (let p = 0; p < 6; p++) { const q = (p / 6) * 6.283, rr = p % 2 ? 0.025 : 0.05; rim.push(g.v(x + Math.cos(q) * rr, h, z + Math.sin(q) * rr, 0, 1, 0, 0, 0, w, gray(1))); }
    for (let p = 0; p < 6; p++) g.i.push(c, rim[(p + 1) % 6], rim[p], c, rim[p], rim[(p + 1) % 6]);
  }
  return g.build();
}
function lilyPads(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let b = 0; b < 4; b++) {
    const a = rnd() * 6.283, r = 0.1 + rnd() * 0.35, x = Math.cos(a) * r, z = Math.sin(a) * r, pr = 0.12 + rnd() * 0.1, notch = rnd() * 6.283;
    const c = g.v(x, 0.02, z, 0, 1, 0, 0.5, 0.5, NOWIND, gray(0.9));
    const rim = [];
    for (let p = 0; p <= 10; p++) { const q = notch + 0.35 + (p / 10) * (6.283 - 0.7); rim.push(g.v(x + Math.cos(q) * pr, 0.02, z + Math.sin(q) * pr, 0, 1, 0, 0, 0, NOWIND, gray(0.8 + 0.2 * rnd()))); }
    for (let p = 0; p < 10; p++) g.i.push(c, rim[p + 1], rim[p]);
  }
  return g.build();
}
function lilyFlower() {
  const g = new Geo();
  for (let p = 0; p < 8; p++) {
    const q = (p / 8) * 6.283, q1 = q + 0.25, q2 = q - 0.25;
    const a = g.v(Math.cos(q2) * 0.03, 0.04, Math.sin(q2) * 0.03, 0, 1, 0, 0, 0, NOWIND, gray(1));
    const b = g.v(Math.cos(q) * 0.1, 0.1, Math.sin(q) * 0.1, 0, 1, 0, 0, 1, NOWIND, gray(1));
    const d = g.v(Math.cos(q1) * 0.03, 0.04, Math.sin(q1) * 0.03, 0, 1, 0, 1, 0, NOWIND, gray(1));
    g.i.push(a, b, d, a, d, b);
  }
  return g.build();
}
function seagrass(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let b = 0; b < 12; b++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.25;
    blade(g, rnd, Math.cos(a) * r, Math.sin(a) * r, 0.35 + rnd() * 0.3, 0.012, (rnd() - 0.5) * 0.4, 3, 0.5, 1.0, 0.8);
  }
  return g.build();
}
// Glowcaps: a cluster of small toadstools, 5-15 cm (PACK: glowing life of the dark).
function mushrooms(seed) {
  const rnd = mulberry32(seed), g = new Geo(), S = 6;
  const n = 3 + Math.floor(rnd() * 4);
  for (let m = 0; m < n; m++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.14, x0 = Math.cos(a) * r, z0 = Math.sin(a) * r;
    const h = 0.04 + rnd() * 0.09, cr = 0.022 + rnd() * 0.035, sr = 0.006 + cr * 0.15;
    const lx = (rnd() - 0.5) * 0.3 * h, lz = (rnd() - 0.5) * 0.3 * h;          // leaning a little
    const ring = (y, rad, ox, oz, ny, tone) => {
      const ids = [];
      for (let k = 0; k < S; k++) {
        const q = (k / S) * 6.283, cx = Math.cos(q), cz = Math.sin(q);
        ids.push(g.v(x0 + ox + cx * rad, y, z0 + oz + cz * rad, cx, ny, cz, k / S, y, NOWIND, gray(tone)));
      }
      return ids;
    };
    const strip = (A, B) => { for (let k = 0; k < S; k++) { const k1 = (k + 1) % S; g.i.push(A[k], B[k], B[k1], A[k], B[k1], A[k1]); } };
    const s0 = ring(0, sr * 1.3, 0, 0, 0, 0.75), s1 = ring(h, sr, lx, lz, 0, 0.85);
    strip(s0, s1);
    const c0 = ring(h - 0.1 * cr, cr * 0.35, lx, lz, -1, 0.6);                  // the gills' shadow
    const c1 = ring(h, cr, lx, lz, -0.2, 0.95), c2 = ring(h + 0.4 * cr, cr * 0.75, lx, lz, 0.6, 1);
    strip(c0, c1); strip(c1, c2);
    const top = g.v(x0 + lx, h + 0.6 * cr, z0 + lz, 0, 1, 0, 0.5, 1, NOWIND, gray(1));
    for (let k = 0; k < S; k++) g.i.push(c2[k], top, c2[(k + 1) % S]);
  }
  return g.build();
}

// Kelp: one metre tall here, stretched to the water's depth.
function kelp(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let s = 0; s < 3; s++) {
    const a = rnd() * 6.283, r = rnd() * 0.3;
    blade(g, rnd, Math.cos(a) * r, Math.sin(a) * r, 0.95 + rnd() * 0.08, 0.025, (rnd() - 0.5) * 0.3, 6, 0.6, 0.95, 0.35);
    // leafy blades along the stalk
    for (let k = 0; k < 6; k++) {
      const y = 0.15 + k * 0.14 + rnd() * 0.05, q = rnd() * 6.283, L = 0.12, w = 0.06;
      const x0 = Math.cos(a) * r, z0 = Math.sin(a) * r, cx = Math.cos(q), cz = Math.sin(q);
      const wnd = [0.3 * y, 0.1, rnd() * 6, 0.05];
      const p0 = g.v(x0, y, z0, 0, 1, 0, 0, 0, wnd, gray(0.8));
      const p1 = g.v(x0 + cx * L - cz * w, y + 0.05, z0 + cz * L + cx * w, 0, 1, 0, 1, 0, wnd, gray(1));
      const p2 = g.v(x0 + cx * L * 1.8, y + 0.12, z0 + cz * L * 1.8, 0, 1, 0, 1, 1, wnd, gray(1));
      const p3 = g.v(x0 + cx * L + cz * w, y + 0.05, z0 + cz * L - cx * w, 0, 1, 0, 0, 1, wnd, gray(1));
      g.i.push(p0, p1, p2, p0, p2, p3, p0, p2, p1, p0, p3, p2);
    }
  }
  return g.build();
}

// A cushion of moss (or lichen): low organic overlapping patches hugging the floor.
function moss(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let b = 0; b < 4; b++) {
    const ico = new THREE.IcosahedronGeometry(1, 1), pos = ico.attributes.position, base = g.p.length / 3;
    const cx = (rnd() - 0.5) * 0.42, cz = (rnd() - 0.5) * 0.42, r = 0.12 + rnd() * 0.12, h = 0.025 + rnd() * 0.032;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), y0 = pos.getY(k), z = pos.getZ(k);
      const y = Math.max(-0.25, y0);
      const bump = 0.85 + 0.3 * Math.sin(x * 5.3 + b) * Math.cos(z * 4.7 - b);
      const ao = 0.45 + 0.55 * Math.max(0, y);
      g.v(cx + x * r * bump, y * h, cz + z * r * bump, x * 0.35, 0.9, z * 0.35, 0, 0, NOWIND, gray(ao * (0.78 + 0.3 * rnd())));
    }
    for (let k = 0; k < pos.count; k += 3) g.i.push(base + k, base + k + 1, base + k + 2);
    ico.dispose();
  }
  return g.build();
}
// A dwarf shrub (bilberry, heather, crowberry): a low dome of small leafy
// cards from the leaf atlas, about 0.35 m tall.
function dwarfShrub(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  for (let c = 0; c < 9; c++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.22, y = 0.06 + rnd() * 0.22 * (1 - r / 0.3);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, sz = 0.13 + rnd() * 0.06, q = rnd() * 6.283;
    const ax = [Math.cos(q), 0.3 * (rnd() - 0.5), Math.sin(q)], ay = [-Math.sin(q) * 0.5, 0.85, Math.cos(q) * 0.5];
    const wnd = [0.02, 0.02, rnd() * 6, 0.01], ids = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ids.push(g.v(x + (ax[0] * u + ay[0] * v) * sz / 2, y + (ax[1] * u + ay[1] * v) * sz / 2, z + (ax[2] * u + ay[2] * v) * sz / 2,
        x / 0.3, 0.8, z / 0.3, (u + 1) * 0.25, (v + 1) * 0.25, wnd, gray(1)));
    }
    g.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3], ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
  }
  // a few twiggy stems
  for (let b = 0; b < 4; b++) blade(g, rnd, (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.2, 0.2 + rnd() * 0.1, 0.006, 0.2, 1, 0.3, 0.4, 0.05);
  return g.build();
}

// A fallen trunk: a bark cylinder lying along x (4 m long, 0.22 m thick),
// broken ends, half sunk in the litter.
function fallenLog(seed) {
  const rnd = mulberry32(seed), g = new Geo();
  const L = 4, R0 = 0.22, sides = 9, segs = 6;
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, x = (t - 0.5) * L, r = R0 * (1 - 0.25 * t), bow = 0.06 * Math.sin(t * Math.PI);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * 6.283, ny = Math.cos(a), nz = Math.sin(a);
      g.v(x, 0.12 + ny * r + bow, nz * r, 0, ny, nz, s / sides, t * 2.5, NOWIND, gray(1));
    }
  }
  for (let k = 0; k < segs; k++) for (let s = 0; s < sides; s++) {
    const a = k * (sides + 1) + s, b = a + sides + 1;
    g.i.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // the broken ends: jagged caps
  for (const [x, r] of [[-L / 2, R0], [L / 2, R0 * 0.75]]) {
    const c = g.v(x + (x < 0 ? -0.05 : 0.05), 0.12, 0, x < 0 ? -1 : 1, 0, 0, 0.5, 0.5, NOWIND, gray(0.8));
    const ring = [];
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * 6.283, j = 0.04 * (rnd() - 0.5);
      ring.push(g.v(x + j, 0.12 + Math.cos(a) * r, Math.sin(a) * r, x < 0 ? -1 : 1, 0, 0, 0.5 + 0.4 * Math.cos(a), 0.5 + 0.4 * Math.sin(a), NOWIND, gray(0.8)));
    }
    for (let s = 0; s < sides; s++) g.i.push(c, ring[s], ring[s + 1], c, ring[s + 1], ring[s]);
  }
  return g.build();
}

// Three crossed cards for a far tree's picture.
// (x0..x1, y0..y1): the picture's frame around the tree; (u0, v0): its tile.
function cardGeometry(x0, x1, y0, y1, u0, v0, rows = ROWS) {  // in blocks
  const g = new Geo(), du = 1 / COLS, dv = 1 / rows;
  for (let k = 0; k < 3; k++) {
    const q = (k * Math.PI) / 3, cx = Math.cos(q), cz = Math.sin(q);
    const ids = [];
    for (const [x, y, u, v] of [[x0, y0, 0, 0], [x1, y0, 1, 0], [x1, y1, 1, 1], [x0, y1, 0, 1]]) {
      // lit mostly from above, like a crown
      ids.push(g.v(cx * x, y, cz * x, -cz * 0.35, 0.94, cx * 0.35, u0 + u * du, v0 + v * dv, NOWIND, gray(1)));
    }
    g.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3], ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
  }
  return g.build();
}

// ---------------------------------------------------------------- an instanced batch
class Batch {
  // shadow: this batch casts sun shadows (depth: a material for leaf-shaped shadows)
  constructor(geo, mat, group, shadow = false, depth = null) {
    this.geo = geo; this.mat = mat; this.group = group; this.n = 0; this.cap = 0; this.mesh = null;
    this.shadow = shadow; this.depth = depth;
    this.tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    this.alloc(64);
  }
  alloc(cap) {
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    m.receiveShadow = true; m.castShadow = this.shadow;
    if (this.depth) m.customDepthMaterial = this.depth;
    if (this.mesh) {
      m.instanceMatrix.array.set(this.M.subarray(0, this.n * 16));
      m.instanceColor.array.set(this.C.subarray(0, this.n * 3));
      this.group.remove(this.mesh); this.mesh.dispose();
    }
    this.group.add(m);
    this.mesh = m; this.cap = cap; this.M = m.instanceMatrix.array; this.C = m.instanceColor.array;
  }
  // src[o..o+15]: a matrix relative to a chunk's corner; (tx, ty, tz): that
  // corner from the anchor; s: extra size (fading); colour r, g, b.
  push(src, o, tx, ty, tz, s, r, g, b) {
    if (this.n >= this.cap) this.alloc(this.cap * 2);
    const M = this.M, k = this.n * 16;
    M[k] = src[o] * s; M[k + 1] = src[o + 1] * s; M[k + 2] = src[o + 2] * s; M[k + 3] = 0;
    M[k + 4] = src[o + 4] * s; M[k + 5] = src[o + 5] * s; M[k + 6] = src[o + 6] * s; M[k + 7] = 0;
    M[k + 8] = src[o + 8] * s; M[k + 9] = src[o + 9] * s; M[k + 10] = src[o + 10] * s; M[k + 11] = 0;
    M[k + 12] = src[o + 12] + tx; M[k + 13] = src[o + 13] + ty; M[k + 14] = src[o + 14] + tz; M[k + 15] = 1;
    const C = this.C, c = this.n * 3;
    C[c] = r; C[c + 1] = g; C[c + 2] = b;
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the plants
const _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);

// PACK: HabitatQuery(pos) for the fauna. pos: metres from the moon's centre
// ({x, y, z}). Read-only; null until the world map is built. Fields: see
// habitatAt in placement.js and ASSETS.md. Also window.__habitat(pos).
export function HabitatQuery(pos) {
  const shape = globalThis.__moon && globalThis.__moon.terrain && globalThis.__moon.terrain.shape;
  if (!shape || !shape.map) return null;
  const l = Math.hypot(pos.x, pos.y, pos.z) || 1;
  return habitatAt(shape, pos.x / l, pos.y / l, pos.z / l);
}
globalThis.__habitat = HabitatQuery;

export class Plants {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'plants';
    scene.add(this.group);
    this.wind = createWind();
    this.barkMat = barkMaterial(this.wind);
    const bn = barkNormal();
    if (bn) { this.barkMat.normalMap = bn; this.barkMat.normalScale.set(1.4, 1.4); }
    // trunks also catch light scattered down through the canopy and bounced off the floor
    foliageLight(this.barkMat, 0.18);
    this.barkMat.customProgramCacheKey = () => 'wind-bark-full';
    addDistanceFade(this.barkMat, NEAR_FADE_IN, NEAR, false);
    // leaves let light through: a forest's inside is shaded, never black
    this.leafMat = foliageLight(leafMaterial(this.wind));
    this.leafMat.customProgramCacheKey = () => 'wind-leaf-lit';
    addDistanceFade(this.leafMat, NEAR_FADE_IN, NEAR, false);
    this.needleMat = foliageLight(addWind(new THREE.MeshLambertMaterial({ map: needleTexture(), alphaTest: 0.38 }), this.wind, 'needle'));
    this.needleMat.customProgramCacheKey = () => 'wind-needle-lit';
    addDistanceFade(this.needleMat, NEAR_FADE_IN, NEAR, false);
    // shadows from the frond's filled outline, never from single needles
    this.needleDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: needleShadowTexture(), alphaTest: 0.5 });
    this.smallMat = addWind(new THREE.MeshLambertMaterial({ vertexColors: true }), this.wind, 'small-plants');
    // PACK: bioluminescence. A pale ghostly light of its own on glowcaps, glow
    // moss and glow kelp, up at night and in a blood-eclipse; its strength per
    // plant (the Far Side glows most) is the plant's colour, set in placement.js
    this.glowU = { uGlow: { value: 0 }, uGlowCol: { value: new THREE.Color(0.55, 0.95, 0.85) } };
    this.glowMat = this.glowMatFor(this.smallMat);
    // PACK: the weather's wind and tide here (sampleLocalEnvironment, WEATHER.md)
    this.env = null; this.envT = -1e9; this.tide = 0; this.tideBuilt = 0;

    this.leafDepth = leafDepthMaterial();
    this.models = new Map();          // 'type/tier/variant' -> { bark, leaf } batches
    this.cards = null;                // far-tree pictures, made once the renderer is known
    this.leafLin = TYPES.map((t) => (t.leaf !== undefined ? LIN[(t.leaf >> 8) & 255] : 1));
    // a no-op object that hands us the renderer on the first frame it is drawn
    const probe = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    probe.frustumCulled = false;
    probe.onBeforeRender = (r) => { this.renderer = r; };
    this.group.add(probe);
    this.small = new Map();           // type -> batch
    // the bark photo is already brown: the species' bark colour only tints it
    // (square root: half way to white in light terms)
    this.barkCol = TYPES.map((t) => (t.bark !== undefined ? [LIN[(t.bark >> 16) & 255], LIN[(t.bark >> 8) & 255], LIN[t.bark & 255]].map((v) => Math.sqrt(v) * 1.5) : [1, 1, 1]));
    this.anchor = new THREE.Vector3(1e12, 0, 0);
    this.sig = -1; this.lastBuild = 0; this.t0 = performance.now(); this.last = this.t0;
    this.shown = [];
    this.stats = { trees: 0, near: 0, far: 0, small: 0, tris: 0, draws: 0, nodes: 0 };
    this.uid = 0;
    this.clearZones = [];             // world-object footprints where plants are suppressed
    this.felledZones = [];            // felled or undermined trees detached into fallingtrees.js
    this.burntHook = null;            // FIRE hook (see fire.js): { nodeHit(node), isBurnt(x, y, z) }, set by fire.js
    // the plant models made in Blender (floraAssets.js, assets/flora/registry.json),
    // loaded when a kind is first seen; until then, and for kinds without one,
    // the trees grown in code are shown
    this.leafLin3 = TYPES.map((t) => (t.leaf !== undefined ? [LIN[(t.leaf >> 16) & 255], LIN[(t.leaf >> 8) & 255], LIN[t.leaf & 255]] : [1, 1, 1]));
    this.glbCards = new Map(); this.bakeQueue = []; this.glbTile = 0;
    this.flora = new Flora(this.wind, BLOCK, (what, kind) => this.floraArrived(what, kind));
  }

  // A kind's Blender models arrived: drop the ones grown in code, take its picture.
  floraArrived(what, kind) {
    const drop = (b) => { if (b) { this.group.remove(b.mesh); b.mesh.dispose(); } };
    if (what === 'small') {
      for (const b of this.small.values()) drop(b);
      this.small.clear();
    } else {
      for (const [key, m] of this.models) {
        if (this.meshKind(TYPES[+key.split('/')[0]]) !== kind) continue;
        for (const b of [m.bark, m.leaf, m.bark1, m.leaf1]) drop(b);
        this.models.delete(key);
      }
      this.bakeQueue.push(kind);
    }
    this.sig = -1;
  }

  // A glowing copy of a plant material (bioluminescence, see glowU).
  glowMatFor(base) {
    this.glowMats = this.glowMats || new Map();
    let m = this.glowMats.get(base);
    if (m) return m;
    m = base.clone();
    const prev = base.onBeforeCompile, key = base.customProgramCacheKey ? base.customProgramCacheKey() : 'x';
    m.onBeforeCompile = (sh, r) => {
      if (prev) prev(sh, r);
      Object.assign(sh.uniforms, this.glowU);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGlow;\nuniform vec3 uGlowCol;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  #ifdef USE_COLOR
    { float k = dot(vColor.rgb, vec3(0.3, 0.5, 0.2)); totalEmissiveRadiance += mix(vColor.rgb / max(k, 1e-3), uGlowCol, 0.75) * k * uGlow; }
  #else
    totalEmissiveRadiance += uGlowCol * uGlow * 0.4;
  #endif`);
    };
    m.customProgramCacheKey = () => key + '-glow';
    this.glowMats.set(base, m);
    return m;
  }

  // The weather where the camera is, a few times a second: the plants' wind,
  // the glow of the dark (night, blood-eclipse), the tide on the shore.
  weatherHere(cam, now) {
    if (now - this.envT < 400) return;
    this.envT = now;
    const q = globalThis.__env;
    let e = null;
    try { e = q ? q(cam) : null; } catch (err) { e = null; }
    this.env = e;
    // wind: u east, v north (m/s), as a world vector along the ground
    const ul = Math.hypot(cam.x, cam.y, cam.z) || 1, ux = cam.x / ul, uy = cam.y / ul, uz = cam.z / ul;
    const el = Math.hypot(uz, ux) || 1;
    const ex = -uz / el, ez = ux / el;                                 // east
    const nx = -uy * ux / el, ny = el, nz = -uy * uz / el;            // north
    let u = 4, v = 0, speed = 4, gust = 6;                             // until the weather is known: a breeze from the west
    if (e && e.wind && e.temperature !== null) { u = e.wind.u; v = e.wind.v; speed = e.wind.speed; gust = e.wind.gust; }
    // a light air barely stirs the leaves; a gale bends whole trees dramatically (capped so trunks don't snap flat)
    const amp = 0.38 * Math.min(4.8, Math.pow(Math.max(speed, 0.3) / 5, 0.9));
    const sl = Math.hypot(u, v) || 1;
    this.windTarget = [(ex * u + nx * v) / sl * amp, ny * v / sl * amp, (ez * u + nz * v) / sl * amp];
    this.gustTarget = Math.min(1.6, Math.max(0.12, (gust / Math.max(speed, 0.5) - 1) * 1.45 + Math.max(0, speed - 12) / 28));
    // glow: from dusk on, and in the red dark of a blood-eclipse
    const lux = e ? e.sunLux : 50000, ecl = e ? e.eclipse : 0;
    const dark = 1 - Math.min(1, Math.max(0, (Math.log10(Math.max(lux, 1)) - 1) / 2.2));   // 10 lux .. 1,600 lux
    this.glowTarget = Math.max(dark, Math.min(1, ecl * 1.4));
    // tide: the seaweed on the shore floats when covered, lies flat when the water goes
    const tl = e ? e.tideLevel || 0 : 0;
    if (Math.abs(tl - this.tideBuilt) > 0.2) { this.tide = tl; this.tideBuilt = tl; this.sig = -1; }
  }

  // The registry kind whose model a type uses: its own, or the one it grows like.
  meshKind(T) { return T.grow && !this.flora.has(T.kind) ? T.grow : T.kind; }
  // how much bigger than its model a type is drawn
  meshScale(type) { const T = TYPES[type]; return T.grow && !this.flora.has(T.kind) ? GROW_SCALE[type] : 1; }

  // Batches for a Blender tree: its full model (lod 0) and its lighter one (lod 1).
  glbModel(T, form, v) {
    const list = T.forms[FORM_NAMES[form + 1]] || T.forms.open;
    const F = list[v % list.length];
    if (!F || !F.lod0) return null;
    const B = (g, mat, depth) => (g ? new Batch(g, mat, this.group, true, depth) : null);
    return {
      glb: T,
      bark: B(F.lod0.bark, T.barkMat), leaf: B(F.lod0.leaf, T.leafMat, T.leafDepth),
      bark1: F.lod1 ? B(F.lod1.bark, T.barkMat) : null, leaf1: F.lod1 ? B(F.lod1.leaf, T.leafMat, T.leafDepth) : null,
    };
  }

  // Full tree models, grown on first use, in blocks.
  // form: -1 forest-grown, 0 between, +1 open-grown (see growPlant).
  model(type, v, form) {
    const glb = this.flora.tree(this.meshKind(TYPES[type]));
    const key = glb ? `${type}/g${v}/${form}` : `${type}/${v}/${form}`;
    let m = this.models.get(key);
    if (!m && glb) { m = this.glbModel(glb, form, v); if (m) this.models.set(key, m); }
    if (!m) {
      const t = TYPES[type];
      // full-height trees get slimmer trunks than the old scale models
      const thick = thickOf(t);
      // and bigger leaf clusters, so their crowns stay as full
      const leafMul = leafMulOf(t);
      const g = growPlant(growOf(t), t.H, 1000 + type * 97 + v * 13 + form * 7, false, thick, form, leafMul);
      // the full models (within 50 m) cast shadows; the pictures and grass do not
      const nd = NEEDLE_KINDS.has(growOf(t));
      m = { bark: new Batch(g.bark, this.barkMat, this.group, true), leaf: g.leaf ? new Batch(g.leaf, nd ? this.needleMat : this.leafMat, this.group, true, nd ? this.needleDepth : this.leafDepth) : null };
      this.models.set(key, m);
    }
    return m;
  }

  // Wrack left by the tide: the same seaweed, lying flat and spread on the shore.
  wrackFlat() {
    let b = this.small.get('wrack-flat');
    if (!b) {
      const g = seagrass(21);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setXYZ(k, p.getX(k) * 1.5 + y * 0.9, y * 0.1 + 0.01, p.getZ(k) * 1.5); }
      g.computeVertexNormals();
      if (g.attributes.aWind) g.attributes.aWind.array.fill(0);
      b = new Batch(g, this.smallMat, this.group);
      this.small.set('wrack-flat', b);
    }
    return b;
  }

  smallBatch(type) {
    let b = this.small.get(type);
    if (!b) {
      const name = TYPES[type].name;
      const geo = name === 'Glowcap' ? mushrooms(17) : name === 'Sphagnum' || name === 'Glow moss' ? moss(name === 'Sphagnum' ? 18 : 19)
        : name === 'Cotton grass' ? grassTuft(20) : name === 'Wrack' ? seagrass(21) : name === 'Grass' ? grassTuft(5) : name === 'Fern' ? fern(9) : name === 'Flowers' ? flowers(3)
        : name === 'Reeds' || name === 'Cattails' ? reedClump(11, false) : name === 'Cattail heads' ? reedClump(11, true)
          : name === 'Water lily' ? lilyPads(4) : name === 'Lily flower' ? lilyFlower() : name === 'Seagrass' ? seagrass(8) : name === 'Moss' ? moss(12) : name === 'Bilberry' ? dwarfShrub(13)
            : name === 'Log' ? fallenLog(14) : kelp(6);
      // the Blender plant where there is one, at the size of the one above
      // (Fern uses our lacy 3D pinnate fern above instead of the solid-paddle v0 card)
      const SMALL = { 'Cotton grass': 'grass', Wrack: 'seagrass', 'Glow kelp': 'kelp', Grass: 'grass', Reeds: 'reeds', Cattails: 'reeds', 'Water lily': 'lily', Kelp: 'kelp', Seagrass: 'seagrass', Bilberry: 'bilberry' };
      const glb = SMALL[name] && this.flora.smallGeometry(SMALL[name], geo, !!TYPES[type].water, ['grass', 'reeds', 'kelp', 'seagrass'].includes(SMALL[name]));
      const glow = !!TYPES[type].glow;
      if (glb) { b = new Batch(glb, glow ? this.glowMatFor(this.flora.small.mat) : this.flora.small.mat, this.group); this.small.set(type, b); return b; }
      b = new Batch(geo, glow ? this.glowMat : name === 'Bilberry' ? this.leafMat : name === 'Log' ? this.barkMat : this.smallMat, this.group, name === 'Log');
      this.small.set(type, b);
    }
    return b;
  }

  // A chunk arrived with its plants (placement.js): work out each one's matrix once.
  add(node, arr) {
    const n = arr.length / PER;
    const type = new Uint8Array(n), form = new Int8Array(n), mat = new Float32Array(n * 16), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * PER, t = arr[o], T = TYPES[t];
      type[i] = t;
      form[i] = arr[o + 8] < -0.33 ? -1 : arr[o + 8] > 0.33 ? 1 : 0;
      const lx = arr[o + 1], ly = arr[o + 2], lz = arr[o + 3], sw = arr[o + 4], sh = arr[o + 5];
      _up.set(node.ox + lx, node.oy + ly, node.oz + lz).normalize();
      _q.setFromUnitVectors(_Y, _up);
      _qy.setFromAxisAngle(_Y, arr[o + 6]);
      _q.multiply(_qy);
      let sink = 0;
      if (T.tree) {
        const Hm = T.H * BLOCK;
        const gs = this.meshScale(t);
        _s.set(BLOCK * sw * gs, BLOCK * sh * gs, BLOCK * sw * gs);
        sink = Math.min(0.6, 0.03 * Hm * sh);
      } else _s.set(sw, sh, sw);
      _p.set(lx - _up.x * sink, ly - _up.y * sink, lz - _up.z * sink);
      _m.compose(_p, _q, _s);
      mat.set(_m.elements, i * 16);
      const c = arr[o + 7];
      col[i * 3] = LIN[(c >> 16) & 255]; col[i * 3 + 1] = LIN[(c >> 8) & 255]; col[i * 3 + 2] = LIN[c & 255];
    }
    node.plants = { n, type, form, mat, col, id: ++this.uid };
  }

  drop(node) { node.plants = null; }

  // Every frame: keep the plants where the shown chunks are.
  update(show, cam) {
    this.shown = show;
    const now = performance.now();
    this.wind.uTime.value = (now - this.t0) / 1000;
    // the wind blows along the ground with the weather's local wind, gusting
    this.weatherHere(cam, now);
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    const ease = 1 - Math.exp(-dt / 3);                                // the wind turns and rises over seconds
    const W = this.wind.uWindW.value, wt = this.windTarget || [0.35, 0, 0];
    W.set(W.x + (wt[0] - W.x) * ease, W.y + (wt[1] - W.y) * ease, W.z + (wt[2] - W.z) * ease);
    const gPulse = 0.55 + 0.45 * Math.sin(now * 0.00072 + Math.sin(now * 0.00029) * 1.6);
    this.wind.uGust.value = (this.gustTarget ?? 0.35) * gPulse;
    const gl = this.glowU.uGlow.value;
    this.glowU.uGlow.value = gl + ((this.glowTarget || 0) - gl) * ease;

    if (!this.cards && this.renderer && this.texturesReady()) { this.bakeCards(this.renderer); this.sig = -1; }
    if (this.renderer && this.bakeQueue.length) { this.bakeGlb(this.renderer, this.bakeQueue.shift()); this.sig = -1; }
    let sig = 0, cnt = 0;
    for (const n of show) if (n.plants) { sig = (sig * 31 + n.plants.id) % 2147483647; cnt++; }
    sig = sig * 4096 + cnt;
    const moved = this.anchor.distanceTo(cam);
    // PERF hook (perfmath.js rebuildDue): chunks changing far away wait up to 450 ms (one rebuild for many); near ones, moves and asked-for rebuilds (sig = -1) as before
    const ch = this.chunkCh || (this.chunkCh = new ChunkChanges('plants'));
    const nearCh = sig !== this.sig && this.sig !== -1 && ch.nearChange(show, cam, 120);
    if (rebuildDue({ allChanged: sig !== this.sig, nearChanged: nearCh || this.sig === -1, moved: moved > MOVE, sinceMs: now - this.lastBuild, minMs: 60, farMs: 450 })) {
      this.sig = sig; ch.commit(show); this.lastBuild = now;
      this.rebuild(show, cam);
    }
    this.group.position.set(this.anchor.x - cam.x, this.anchor.y - cam.y, this.anchor.z - cam.z);
  }

  rebuild(show, cam) {
    this.anchor.copy(cam);
    for (const m of this.models.values()) for (const b of [m.bark, m.leaf, m.bark1, m.leaf1]) if (b) b.n = 0;
    if (this.cards) for (const b of this.cards) if (b) b.n = 0;
    for (const b of this.glbCards.values()) if (b) b.n = 0;
    for (const b of this.small.values()) b.n = 0;
    let near = 0, far = 0, small = 0, nodes = 0;
    const N2 = NEAR * NEAR, NF2 = NEAR_FADE_IN * NEAR_FADE_IN, N02 = NEAR0 * NEAR0, S2 = SMALL_FAR * SMALL_FAR, F0 = (SMALL_FAR - 25) ** 2;
    const cz = this.clearZones, fz = this.felledZones;
    for (const node of show) {
      const d = node.plants;
      if (!d) continue;
      nodes++;
      const tx = node.ox - cam.x, ty = node.oy - cam.y, tz = node.oz - cam.z;
      const M = d.mat, C = d.col;
      const fh = this.burntHook, bh = fh && fh.nodeHit(node);   // FIRE hook (see fire.js)
      for (let i = 0; i < d.n; i++) {
        const t = d.type[i], T = TYPES[t], o = i * 16, c = i * 3;
        const px = M[o + 12] + tx, py = M[o + 13] + ty, pz = M[o + 14] + tz;
        if (cz.length || (T.tree && fz.length)) {
          const wx = node.ox + M[o + 12], wy = node.oy + M[o + 13], wz = node.oz + M[o + 14];
          let cleared = false;
          for (let z = 0; z < cz.length; z++) {
            const dx = wx - cz[z].x, dy = wy - cz[z].y, dz = wz - cz[z].z;
            if (dx * dx + dy * dy + dz * dz < cz[z].r2) { cleared = true; break; }
          }
          if (!cleared && T.tree && fz.length) {
            for (let z = 0; z < fz.length; z++) {
              // Column (horizontal tangent) match so digging a deep hole under a felled/undermined
              // tree never respawns it upright at the bottom of the pit!
              const dx = wx - fz[z].x, dy = wy - fz[z].y, dz = wz - fz[z].z;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > 340) continue;
              const fl = Math.hypot(fz[z].x, fz[z].y, fz[z].z) || 1;
              const rad = (dx * fz[z].x + dy * fz[z].y + dz * fz[z].z) / fl;
              if (Math.abs(rad) < 18 && d2 - rad * rad < fz[z].r2) { cleared = true; break; }
            }
          }
          if (cleared) continue;
        }
        const d2 = px * px + py * py + pz * pz;
        // FIRE hook (see fire.js): burnt small plants are gone; a burnt tree stands as a
        // charred snag (its bark only, charcoal black, no leaves and no far card)
        if (bh && !T.water && fh.isBurnt(node.ox + M[o + 12], node.oy + M[o + 13], node.oz + M[o + 14])) {
          if (!T.tree || d2 >= N2) continue;
          const m = this.model(t, i % VARIANTS, d.form[i]), bk = m.bark1 && d2 > N02 ? m.bark1 : m.bark;
          if (bk) { bk.push(M, o, tx, ty, tz, 1, CHAR[0], CHAR[1], CHAR[2]); near++; }
          continue;
        }
        if (T.tree) {
          // Crossfade band [NEAR_FADE_IN, NEAR]: draw BOTH 3D model and far card
          // with complementary Bayer screen-door dithering so there is zero pop-in.
          if (d2 >= NF2) {
            const mk = this.meshKind(T);
            if (!this.flora.trees.has(mk)) this.flora.tree(mk);   // start loading what is in sight
            const b = this.glbCards.get(t * 3 + d.form[i] + 1) || (this.cards && this.cards[t * 3 + d.form[i] + 1]);
            if (b) { const k = C[c + 1] / this.leafLin[t]; b.push(M, o, tx, ty, tz, 1, k, k, k); far++; }
            if (d2 >= N2) continue;
          }
          const m = this.model(t, i % VARIANTS, d.form[i]);
          // Blender trees: the lighter model beyond NEAR0; their photos are
          // already coloured unless the model says otherwise (plants-v0 is tinted)
          const lo = m.bark1 && d2 > N02, own = m.glb && !m.glb.tinted;
          const bc = own ? WHITE : this.barkCol[t];
          const bk = lo ? m.bark1 : m.bark;
          if (bk) bk.push(M, o, tx, ty, tz, 1, bc[0], bc[1], bc[2]);
          const lf = lo ? (m.leaf1 || m.leaf) : m.leaf;
          if (lf) {
            if (own) { const L = this.leafLin3[t]; lf.push(M, o, tx, ty, tz, 1, C[c] / L[0], C[c + 1] / L[1], C[c + 2] / L[2]); }
            else lf.push(M, o, tx, ty, tz, 1, C[c], C[c + 1], C[c + 2]);
          }
          near++;
        } else {
          if (d2 > S2 && !T.water) continue;
          // small plants shrink away near the edge of their range
          const s = d2 < F0 || T.water ? 1 : Math.max(0.05, (SMALL_FAR - Math.sqrt(d2)) / 25);
          let b = this.smallBatch(t);
          if (T.tidal) {
            // the tide's edge: under water the wrack floats up; left by the tide it lies flat on the shore
            const wx = node.ox + M[o + 12], wy = node.oy + M[o + 13], wz = node.oz + M[o + 14];
            if (Math.hypot(wx, wy, wz) - R > this.tide - 0.15) b = this.wrackFlat();
          }
          b.push(M, o, tx, ty, tz, s, C[c], C[c + 1], C[c + 2]);
          small++;
        }
      }
    }
    let tris = 0, draws = 0;
    const fin = (b) => { b.end(); if (b.n) { tris += b.n * b.tris; draws++; } };
    for (const m of this.models.values()) for (const b of [m.bark, m.leaf, m.bark1, m.leaf1]) if (b) fin(b);
    if (this.cards) for (const b of this.cards) if (b) fin(b);
    for (const b of this.glbCards.values()) if (b) fin(b);
    for (const b of this.small.values()) fin(b);
    this.stats = { trees: near + far, near, far, small, tris, draws, nodes };
  }

  texturesReady() {
    const ok = (t) => t && t.image && (t.image.data || (t.image.complete && t.image.naturalWidth > 0));
    return ok(this.barkMat.map) && ok(this.leafMat.map) && (!this.barkMat.normalMap || ok(this.barkMat.normalMap));
  }

  // Take a picture of every tree species (its full model, side on) into one
  // texture, and make the crossed cards that show it far away.
  bakeCards(renderer) {
    const t0 = performance.now();
    const rt = new THREE.WebGLRenderTarget(TILE * COLS, TILE * ROWS, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dl = new THREE.DirectionalLight(0xffffff, 0.6); dl.position.set(0.3, 1, 0.6); scene.add(dl);
    // seen a little from above, as far trees mostly are: flat needle sprays
    // would vanish edge-on in a picture taken exactly from the side
    const EL = 0.3, cosE = Math.cos(EL), sinE = Math.sin(EL);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -400, 400);
    cam.position.set(0, 100 * sinE, 100 * cosE); cam.lookAt(0, 0, 0);
    const prev = { target: renderer.getRenderTarget(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
    renderer.autoClear = false;
    this.cardMat = foliageLight(new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.3 }), 0.25);
    this.cardMat.customProgramCacheKey = () => 'tree-cards-lit';
    addDistanceFade(this.cardMat, NEAR_FADE_IN, NEAR, true);
    this.cards = [];
    let tile = 0;
    TYPES.forEach((t, id) => [-1, 0, 1].forEach((form) => {
      if (!t.tree || tile >= COLS * ROWS) return;
      // a little more foliage than the near model: a picture's thin leaf edges
      // fade when it is drawn small
      const g = growPlant(growOf(t), t.H, 1000 + id * 97 + form * 7, false, thickOf(t), form, leafMulOf(t) * 1.35);
      const bark = new THREE.Mesh(g.bark, new THREE.MeshLambertMaterial({ map: this.barkMat.map, color: t.bark }));
      const nd = NEEDLE_KINDS.has(growOf(t));
      const leaf = g.leaf ? new THREE.Mesh(g.leaf, new THREE.MeshLambertMaterial({ map: nd ? this.needleMat.map : this.leafMat.map, alphaTest: nd ? 0.38 : 0.42, color: t.leaf })) : null;
      scene.add(bark); if (leaf) scene.add(leaf);
      const box = new THREE.Box3().setFromObject(bark);
      if (leaf) box.union(new THREE.Box3().setFromObject(leaf));
      const W = 2 * Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), Ht = box.max.y;
      // the frame in the picture: the tree's height shows shortened by cos(EL),
      // plus its crown's depth by sin(EL); the card is stretched back to size
      const vis = Ht * cosE + W * sinE, S = Math.max(W, vis) * 1.04;
      cam.left = -S / 2; cam.right = S / 2; cam.bottom = -W * 0.5 * sinE - 0.02 * S; cam.top = cam.bottom + S; cam.updateProjectionMatrix();
      const yb = cam.bottom / cosE, yt = cam.top / cosE;
      const col = tile % COLS, row = Math.floor(tile / COLS);
      rt.viewport.set(col * TILE, row * TILE, TILE, TILE);
      rt.scissor.set(col * TILE, row * TILE, TILE, TILE);
      rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.setClearColor(new THREE.Color(t.leaf), 0);  // the leaves' own colour, so blurred edges far away do not darken
      renderer.clear();
      renderer.render(scene, cam);
      scene.remove(bark); if (leaf) scene.remove(leaf);
      bark.material.dispose(); g.bark.dispose(); if (leaf) { leaf.material.dispose(); g.leaf.dispose(); }
      // the card, in blocks like the tree models
      this.cards[id * 3 + form + 1] = new Batch(cardGeometry(-S / 2, S / 2, yb, yt, col / COLS, row / ROWS), this.cardMat, this.group);
      tile++;
    }));
    rt.scissorTest = false;
    this.cardRT = rt;
    this.bakeMs = Math.round(performance.now() - t0);
    renderer.setRenderTarget(prev.target);
    renderer.setClearColor(prev.clear, prev.alpha);
    renderer.autoClear = prev.auto;
  }

  // Pictures of a Blender tree kind (each species of that kind, 3 growth forms),
  // taken from its full model with the game's own lights, for far away.
  bakeGlb(renderer, kind) {
    const T = this.flora.tree(kind);
    if (!T) return;
    const GROWS = 8, cap = COLS * GROWS;
    if (!this.glbRT) {
      this.glbRT = new THREE.WebGLRenderTarget(TILE * COLS, TILE * GROWS, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      this.glbCardMat = foliageLight(new THREE.MeshLambertMaterial({ map: this.glbRT.texture, alphaTest: 0.3 }), 0.25);
      this.glbCardMat.customProgramCacheKey = () => 'tree-cards-lit';
      addDistanceFade(this.glbCardMat, NEAR_FADE_IN, NEAR, true);
    }
    const rt = this.glbRT;
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dl = new THREE.DirectionalLight(0xffffff, 0.6); dl.position.set(0.3, 1, 0.6); scene.add(dl);
    const EL = 0.3, cosE = Math.cos(EL), sinE = Math.sin(EL);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -400, 400);
    cam.position.set(0, 100 * sinE, 100 * cosE); cam.lookAt(0, 0, 0);
    const prev = { target: renderer.getRenderTarget(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
    renderer.autoClear = false;
    TYPES.forEach((t, id) => {
      if (!t.tree || this.meshKind(t) !== kind) return;
      [-1, 0, 1].forEach((form) => {
        if (this.glbTile >= cap) return;
        const list = T.forms[FORM_NAMES[form + 1]] || T.forms.open, F = list && list[0];
        if (!F || !F.lod0) return;
        const tint = (hex) => (T.tinted ? hex : 0xffffff);
        const objs = [];
        if (F.lod0.bark) objs.push(new THREE.Mesh(F.lod0.bark, new THREE.MeshLambertMaterial({ map: T.barkMat.map, vertexColors: true, color: tint(t.bark) })));
        if (F.lod0.leaf) objs.push(new THREE.Mesh(F.lod0.leaf, new THREE.MeshLambertMaterial({ map: T.leafMap, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, color: tint(t.leaf) })));
        const box = new THREE.Box3();
        for (const o of objs) { scene.add(o); box.union(new THREE.Box3().setFromObject(o)); }
        const W = 2 * Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), Ht = box.max.y;
        const vis = Ht * cosE + W * sinE, S = Math.max(W, vis) * 1.04;
        cam.left = -S / 2; cam.right = S / 2; cam.bottom = -W * 0.5 * sinE - 0.02 * S; cam.top = cam.bottom + S; cam.updateProjectionMatrix();
        const yb = cam.bottom / cosE, yt = cam.top / cosE;
        const col = this.glbTile % COLS, row = Math.floor(this.glbTile / COLS);
        rt.viewport.set(col * TILE, row * TILE, TILE, TILE);
        rt.scissor.set(col * TILE, row * TILE, TILE, TILE);
        rt.scissorTest = true;
        renderer.setRenderTarget(rt);
        renderer.setClearColor(new THREE.Color(t.leaf), 0);
        renderer.clear();
        renderer.render(scene, cam);
        for (const o of objs) { scene.remove(o); o.material.dispose(); }
        const key = id * 3 + form + 1, old = this.glbCards.get(key);
        if (old) { this.group.remove(old.mesh); old.mesh.dispose(); }
        this.glbCards.set(key, new Batch(cardGeometry(-S / 2, S / 2, yb, yt, col / COLS, row / GROWS, GROWS), this.glbCardMat, this.group));
        this.glbTile++;
      });
    });
    rt.scissorTest = false;
    renderer.setRenderTarget(prev.target);
    renderer.setClearColor(prev.clear, prev.alpha);
    renderer.autoClear = prev.auto;
  }

  // One line for the HUD.
  hudLine() {
    const s = this.stats, k = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v));
    return `plants: ${k(s.trees)} trees and shrubs (${k(s.near)} full models, ${k(s.far)} pictures) · ${k(s.small)} small · ${k(s.tris)} triangles · ${s.draws} draws`;
  }
}
