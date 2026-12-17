// ORES: ore outcrops, the ore you can find above ground (RESOURCES.md "Outcrops").
//
// Where ore reaches the surface it shows: a veined boulder of quartz with gold
// in it, a rusty lump of star-iron in a ringfall crater, a cluster of glowing
// gloamstone crystals, a slab of coal fallen from a seam. rockplace.js places
// them in the workers (deterministically, on their own lattice, where
// mineralAt finds that ore just under the ground) as rock records of kind
// OUTCROP; rocks.js draws them (tinted, veined, crystal, glowing); digging2.js
// chips them away in dig mode (V) and puts the ore in the pack.
//
// This module is pure (no browser, no three.js; tests/ores.test.mjs):
//   - OUTCROP: which minerals make outcrops, how each looks and what it yields;
//   - SEAM_ORES: which ores colour a natural cliff face where they crop out
//     (chunkgen.js);
//   - outcrop volume, chip size, keys;
//   - OutcropLedger: how much of each outcrop is left, saved per planet in
//     localStorage ('planet-sim-outcrops-<fingerprint>'), like felled trees.

import { MineralId as M } from './minerals.js';

// mode: 'veined' (host rock with ore streaks), 'crystal' (a cluster of
// crystals: the CRYSTAL shape), 'solid' (a lump of the ore itself).
// col: the ore's colour (linear RGB); glow: emissive strength (0 none);
// glint: a metal or glass glint; rust: a rind of rust (0..1); frac: the share of an outcrop's mass that is
// ore (the rest is waste rock, knocked off and left: hand-sorting, "cobbing");
// size: [min, max] across, m.
// Gold reefs are ~70-95 % quartz (gold is grams per tonne): the "ore" taken
// here is the gold-bearing quartz itself, as with the dug ore.
export const OUTCROP = {
  [M.IRON_ORE]:       { mode: 'veined',  col: [0.30, 0.10, 0.05], frac: 0.5, size: [0.6, 1.8], name: 'banded iron outcrop' },
  [M.COPPER_ORE]:     { mode: 'veined',  col: [0.10, 0.36, 0.25], frac: 0.35, size: [0.6, 1.6], name: 'copper-stained outcrop' },   // malachite green weathering
  [M.SULFIDES]:       { mode: 'veined',  col: [0.45, 0.25, 0.05], frac: 0.4, size: [0.6, 1.6], name: 'rusty gossan' },             // weathered sulfide cap
  [M.TIDAL_CRYSTAL]:  { mode: 'crystal', col: [0.10, 0.45, 0.55], frac: 0.6, size: [0.5, 1.3], glow: 0.25, glint: 1, name: 'tidal crystal cluster' },
  [M.COAL]:           { mode: 'solid',   col: [0.018, 0.017, 0.016], frac: 0.9, size: [0.5, 1.4], name: 'coal from a seam' },
  [M.JET]:            { mode: 'solid',   col: [0.012, 0.011, 0.012], frac: 0.9, size: [0.3, 0.7], glint: 1, name: 'jet' },
  [M.GOLD]:           { mode: 'veined',  col: [0.62, 0.42, 0.08], frac: 0.6, size: [0.6, 1.6], glint: 1, name: 'gold-bearing quartz reef' },
  [M.SILVER]:         { mode: 'veined',  col: [0.32, 0.33, 0.36], frac: 0.4, size: [0.6, 1.4], glint: 1, name: 'galena vein' },
  [M.SULPHUR]:        { mode: 'solid',   col: [0.75, 0.62, 0.08], frac: 0.8, size: [0.4, 1.1], name: 'sulphur crust' },
  [M.CINNABAR]:       { mode: 'veined',  col: [0.55, 0.04, 0.03], frac: 0.4, size: [0.5, 1.3], name: 'cinnabar pod' },
  // mythical ores
  [M.STAR_IRON]:      { mode: 'solid',   col: [0.20, 0.09, 0.045], frac: 1, size: [0.25, 0.7], glint: 1, rust: 0.8, name: 'star-iron lump' },
  [M.GLOAMSTONE]:     { mode: 'crystal', col: [0.30, 0.12, 0.50], frac: 0.7, size: [0.5, 1.5], glow: 1, glint: 1, name: 'gloamstone cluster' },
  [M.BLOOD_AMBER]:    { mode: 'solid',   col: [0.45, 0.07, 0.02], frac: 0.9, size: [0.25, 0.6], glint: 1, glow: 0.12, name: 'blood amber nodule' },
  [M.DROWNED_SILVER]: { mode: 'veined',  col: [0.62, 0.64, 0.68], frac: 0.3, size: [0.5, 1.2], glint: 1, name: 'drowned silver pod' },
  // orichalcum lies too deep to crop out (LORE.md: only along the deep tidal corridors)
};
export const isOutcropOre = (mn) => !!OUTCROP[mn];

// Ores whose seams colour a natural cliff where they crop out (chunkgen.js).
export const SEAM_ORES = Object.fromEntries(
  [M.COAL, M.JET, M.IRON_ORE, M.COPPER_ORE, M.SULFIDES, M.TIDAL_CRYSTAL, M.GOLD, M.SILVER, M.CINNABAR, M.SULPHUR,
    M.GLOAMSTONE, M.BLOOD_AMBER, M.DROWNED_SILVER, M.ORICHALCUM, M.STAR_IRON].map((m) => [m, 1]));

// Volume (m3) of an outcrop `size` m across: a rough rock about 0.75 x as high
// as it is wide, an ellipsoid of (pi / 6) x 1 x 0.75 x 1 x 0.9 (rocks.js shapes
// are about this full). Crystal clusters are mostly gaps between crystals.
export function outcropVolume(size, mode = 'veined') {
  const v = (Math.PI / 6) * size * (0.75 * size) * size * 0.9;
  return mode === 'crystal' ? v * 0.45 : v;
}
// One chip: 4 % of the outcrop, at least 1 litre (a fist-sized piece, ~3 kg of rock).
export const chipVolume = (v0) => Math.max(0.001, 0.04 * v0);
// Below this share left, an outcrop is gone.
export const GONE = 0.02;

// The key an outcrop is saved under. Its direction from the centre is the same
// at every level of detail (rockplace.js casts each rock straight down), so a
// coarse cell of the direction plus its lattice id names it.
export function outcropKey(id, x, y, z) {
  const r = Math.hypot(x, y, z) || 1, k = 3390000 / 50 / r;
  return `${id >>> 0}:${Math.floor(x * k)},${Math.floor(y * k)},${Math.floor(z * k)}`;
}

export const LEDGER_VERSION = 1;
// How much is left of each outcrop that has been worked (1 = untouched, 0 = gone).
export class OutcropLedger {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage;
    this.fp = null;
    this.left = new Map();   // key -> share left (0..1)
    this.version = 0;        // bumped on every change (rocks.js redraws)
    this.dirty = false;
  }
  static key(fp) { return 'planet-sim-outcrops-' + fp; }
  get(key) { const v = this.left.get(key); return v === undefined ? 1 : v; }
  // Work an outcrop down to share `f` left (never back up).
  set(key, f) {
    f = Math.max(0, Math.min(1, f));
    if (f < GONE) f = 0;
    if (f >= this.get(key)) return this.get(key);
    this.left.set(key, f);
    this.version++; this.dirty = true;
    return f;
  }
  get size() { return this.left.size; }
  toJSON() {
    const m = {};
    for (const [k, v] of this.left) m[k] = +v.toFixed(4);
    return { v: LEDGER_VERSION, m };
  }
  fromJSON(o) {
    this.left.clear();
    if (o && o.v === LEDGER_VERSION && o.m) for (const [k, v] of Object.entries(o.m)) if (Number.isFinite(+v) && +v < 1) this.left.set(k, Math.max(0, +v));
    this.version++;
    return this;
  }
  loadForPlanet(fp) {
    this.fp = fp; this.left.clear(); this.dirty = false; this.version++;
    if (!this.storage || !fp) return this;
    try { this.fromJSON(JSON.parse(this.storage.getItem(OutcropLedger.key(fp)) || 'null')); } catch { this.left.clear(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(OutcropLedger.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}
// The one ledger the page uses (rocks.js reads it, digging2.js writes it).
export const outcropLedger = new OutcropLedger();
