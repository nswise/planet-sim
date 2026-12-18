// SURVIVAL: the numbers behind harvesting fallen logs and loose stones.
// Pure (no browser, no three.js; tests/survival.test.mjs). harvest.js drives it.
//
// Bucking (cutting a fallen trunk into logs, dig mode V, axe or Earth Rite):
//   - one crosscut through a 30 cm trunk with an axe takes about 90 s. A log on
//     the ground can be chopped from both sides with the kerf opening under its
//     own weight; woodchopping competitions (underhand chop) go through 30 cm
//     of soft pine in well under a minute, a working woodsman takes a few
//     minutes; a one-man crosscut saw cuts ~30 cm in 1-2 minutes. We take 90 s
//     and scale with the area of the cut (diameter squared), as felling does
//     (digrates.js AXE_30CM_S: 10 minutes for the felling cut of the same trunk);
//   - the crosscuts are made at the mean bole diameter, ~0.8 x the butt
//     diameter (stems taper; the cut log averages about this);
//   - one cut per 3 m log of the bole plus the cut taking off the crown
//     (digrates.js timberFromTree makes the same logs), limbing included.
//   So a 10 m tree (37 cm) takes ~4 min to buck after ~15 min to fell; a 20 m
//   tree (65 cm) ~28 min after ~47 min.
// Timber from a bucked log:
//   - a log nobody has taken timber from yet (dug out, brought down by a spell
//     or the wind): its stem timber (timberFromTree) plus its branch wood;
//   - a log felled with the axe already gave its stem logs when it fell
//     (digging2.js): bucking it gives the branch wood only.
//   Branch wood is commonly 10-20 % of stem volume in conifers and 20-40 % in
//   broadleaves (forest biomass expansion factors): we take 15 % and 30 %.
//
// Stones (E, aiming, when no door is near):
//   - a person picks up and carries a stone up to ~23 kg (the NIOSH lifting
//     equation's load constant, the recommended limit for a good lift);
//     heavier boulders stay put;
//   - a stone's mass is that of the rough rock shape rocks.js draws: an
//     ellipsoid size x 0.75 size x size, 90 % full (outcrops.js uses the same);
//   - a pebble patch (rockplace.js: 20, 12 or 7 pebbles of 1-2, 1.8-3.4 or
//     3.2-6 cm radius) gives the mass of its pebbles.
// Rock densities, kg/m3 (rockplace.js kinds): granite 2,700, basalt 2,900,
// sandstone 2,300, limestone 2,600, slate 2,750, obsidian 2,400, schist 2,800.

import { trunkDiameter, timberFromTree, toolById, getRiteMultiplier, buffMul } from './digrates.js';

// ---------- bucking ----------
export const AXE_BUCK_30CM_S = 90;
export const BOLE_TAPER = 0.8;
// Seconds for `toolId` to buck a fallen trunk of butt diameter d (m) and height H (m).
export function buckCuts(H) { return Math.max(1, Math.round((0.6 * H) / 3)) + 1; }
export function buckSeconds(toolId, d, H, now) {
  const t = toolById(toolId);
  if (!t || !t.fells) return Infinity;
  const per = Math.max(10, AXE_BUCK_30CM_S * ((Math.max(0.05, d) * BOLE_TAPER) / 0.3) ** 2);
  const mul = (toolId === 'rite' ? getRiteMultiplier() : 1) * (t.rate || 1) * buffMul('fell', now);   // BODY: a stone axe is slower
  return (per * buckCuts(H)) / mul;
}
const CONIFER = /pine|spruce|fir|cedar|redwood|larch|yew|juniper|cypress|hemlock/i;
export const branchShare = (species = '') => (CONIFER.test(String(species)) ? 0.15 : 0.3);
// { kg, logs, m3, branchKg } from bucking a fallen trunk; `paid` = its stem logs were taken at felling.
export function logTimber(H, d, species, paid = false) {
  const stem = timberFromTree(H, d, species);
  const branchKg = stem.kg * branchShare(species);
  return paid
    ? { kg: branchKg, logs: 0, m3: stem.m3 * branchShare(species), branchKg }
    : { kg: stem.kg + branchKg, logs: stem.logs, m3: stem.m3 * (1 + branchShare(species)), branchKg };
}
// Butt diameter of a fallen tree from its kind's height and its instance matrix (as digging2.js).
export function fallenDiameter(TH, mat) {
  const sxz = mat ? Math.max(Math.hypot(mat[0], mat[1], mat[2]), Math.hypot(mat[8], mat[9], mat[10])) : 1;
  return trunkDiameter(TH || 10, sxz);
}

// The axis of a settled fallen trunk (as collision.js): { ax, ay, az, dx, dy, dz, len, r0 }.
export function logAxis(ft) {
  const len = Math.max(2.5, (ft.height || 10) * 0.72);
  const o = ft.dropOffset || 0;
  const sA = Math.sin(ft.angle), cA = Math.cos(ft.angle);
  return {
    ax: ft.basePos.x + ft.U.x * o, ay: ft.basePos.y + ft.U.y * o, az: ft.basePos.z + ft.U.z * o,
    dx: ft.fallDir.x * sA + ft.U.x * cA, dy: ft.fallDir.y * sA + ft.U.y * cA, dz: ft.fallDir.z * sA + ft.U.z * cA,
    len, r0: Math.max(0.14, ft.stumpRadius || (ft.trunkD ? ft.trunkD / 2 : 0.26)),
  };
}
// Distance along the ray (origin o, unit dir f) to a capsule (segment a + t d, t in [0, len],
// radius r), or Infinity. Sampled: closest approach of the ray to the segment.
export function rayCapsule(o, f, ax, ay, az, dx, dy, dz, len, r) {
  // closest points between ray P(s) = o + s f and segment Q(t) = a + t d
  const wx = o.x - ax, wy = o.y - ay, wz = o.z - az;
  const b = f.x * dx + f.y * dy + f.z * dz;
  const dd = f.x * wx + f.y * wy + f.z * wz, e = dx * wx + dy * wy + dz * wz;
  const den = 1 - b * b;
  let s, t;
  if (den < 1e-8) { t = 0; s = -dd; } else { s = (b * e - dd) / den; t = (e - b * dd) / den; }
  t = Math.max(0, Math.min(len, t));
  // re-solve s for the clamped t, then clamp s to the ray
  s = Math.max(0, (ax + dx * t - o.x) * f.x + (ay + dy * t - o.y) * f.y + (az + dz * t - o.z) * f.z);
  const px = o.x + f.x * s - (ax + dx * t), py = o.y + f.y * s - (ay + dy * t), pz = o.z + f.z * s - (az + dz * t);
  const d2 = px * px + py * py + pz * pz;
  if (d2 > r * r) return Infinity;
  return Math.max(0, s - Math.sqrt(r * r - d2));
}
// Ray (origin o, unit f) against a sphere at c of radius r: distance or Infinity.
export function raySphere(o, f, cx, cy, cz, r) {
  const x = cx - o.x, y = cy - o.y, z = cz - o.z;
  const t = x * f.x + y * f.y + z * f.z;
  if (t < -r) return Infinity;
  const d2 = x * x + y * y + z * z - t * t;
  if (d2 > r * r) return Infinity;
  return Math.max(0, t - Math.sqrt(r * r - d2));
}

// ---------- stones ----------
export const LIFT_LIMIT_KG = 23;
export const PICK_REACH = 2.8;   // m from the eye: an arm's reach, bending down
export const KIND_DENSITY = [2700, 2900, 2300, 2600, 2300, 2750, 2600, 2400, 2800];
export const KIND_STONE = ['granite', 'basalt', 'sandstone', 'limestone', 'red sandstone', 'slate', 'desert', 'obsidian', 'schist'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// The pack item loose stones of rock kind k go into (building stone: buildcost.js SOURCES).
export function stoneItem(kind) {
  const k = KIND_STONE[kind] || 'granite';
  return { id: `${k} stones`, name: `${cap(k)} stones`, kind: 'rubble' };
}
export const stoneVolume = (size) => (Math.PI / 6) * size * (0.75 * size) * size * 0.9;
export const stoneMassKg = (size, density = 2700) => stoneVolume(size) * density;
// Mass of a pebble patch: grade 0 fine, 1 medium, 2 coarse; size is its scale (0.8-1.25).
const PATCH = { count: [20, 12, 7], rMin: [0.01, 0.018, 0.032], rMax: [0.02, 0.034, 0.06] };
export function patchMassKg(grade, size = 1, density = 2700) {
  const g = Math.max(0, Math.min(2, grade | 0));
  const a = PATCH.rMin[g], b = PATCH.rMax[g] - a;
  // r = a + b u^1.5 (u uniform): E[r^3] by a midpoint sum
  let e3 = 0;
  const N = 64;
  for (let i = 0; i < N; i++) { const r = a + b * ((i + 0.5) / N) ** 1.5; e3 += r * r * r; }
  e3 /= N;
  return PATCH.count[g] * (4 / 3) * Math.PI * e3 * size ** 3 * density;
}
export const canLift = (kg) => kg <= LIFT_LIMIT_KG;

// ---------- picked-up rocks, saved per planet ----------
// Each rock picked up off the ground: its lattice id and where it lay, so it
// stays gone when its chunk is built again (like felled trees and outcrops).
export const PICK_VERSION = 1;
export class PickLedger {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage; this.fp = null;
    this.list = [];            // { id, x, y, z }, oldest first
    this.ids = new Map();      // id -> its entries (ids repeat only between far-apart chunks)
    this.version = 0; this.dirty = false;
    this.epoch = 0;            // bumped when a planet's list is loaded (chunks are checked again then)
  }
  static key(fp) { return 'planet-sim-picked-' + fp; }
  get size() { return this.list.length; }
  _index(p) { const a = this.ids.get(p.id); if (a) a.push(p); else this.ids.set(p.id, [p]); }
  add(id, x, y, z) {
    if (this.has(id, x, y, z)) return false;
    const p = { id: id >>> 0, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) };
    this.list.push(p); this._index(p);
    if (this.list.length > 4000) {
      const old = this.list.shift(), a = this.ids.get(old.id);
      if (a) { a.splice(a.indexOf(old), 1); if (!a.length) this.ids.delete(old.id); }
    }
    this.version++; this.dirty = true;
    return true;
  }
  has(id, x, y, z) {
    const a = this.ids.get(id >>> 0);
    if (!a) return false;
    for (const p of a) if ((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < 0.25) return true;
    return false;
  }
  loadForPlanet(fp) {
    this.fp = fp; this.list = []; this.ids = new Map(); this.version++; this.epoch++; this.dirty = false;
    if (!this.storage || !fp) return this;
    try {
      const o = JSON.parse(this.storage.getItem(PickLedger.key(fp)) || 'null');
      if (o && o.v === PICK_VERSION && Array.isArray(o.list)) {
        for (const q of o.list) if (q && Number.isFinite(q.x)) { const p = { id: q.id >>> 0, x: q.x, y: q.y, z: q.z }; this.list.push(p); this._index(p); }
      }
    } catch { this.list = []; this.ids = new Map(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(PickLedger.key(this.fp), JSON.stringify({ v: PICK_VERSION, list: this.list })); this.dirty = false; return true; } catch { return false; }
  }
}
