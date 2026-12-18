// FIRST HOUR: the pure parts of the handmade starting valley (no browser, no
// three.js; tests/firsthour.test.mjs). firsthour.js runs them in the world.
//
// What is here:
//   - the planet's own random numbers (a hash of the planet fingerprint), so
//     the Warden waystation lands in the same place on every visit;
//   - chooseSite: picks the waystation's spot 40-120 m from the default
//     Survival start (the river-bank spawn): dry ground only (never in a
//     river, lake or the sea), flat enough under the shelter, and turned so
//     its open side faces the start;
//   - the site's layout in its own frame (x to the right, z forwards towards
//     the start, metres) and the turn from that frame to directions on the moon;
//   - findTarget: which of the site's things (hearth, cache, seal, pages) the
//     player is close to and looking at, for E;
//   - the objectives' state machine (ObjectiveBook), the Wink watcher
//     (WinkWatch) and the saved state per planet (FirstHourSave).
//
// Directions follow main.js: U = up (unit position), N = north in the tangent
// plane, E = N x U. worldobjects.js tangentFrame(yaw): local +X = E cos - N sin,
// local +Z = -(N cos + E sin), so a part's local +Z faces the start when
// yaw = atan2(-t.e, -t.n), t being the unit way to the start.

export const FH_VERSION = 1;
export const SITE_MIN_M = 40;
export const SITE_MAX_M = 120;
export const SITE_BEST_M = 70;            // the walk we prefer: in sight of the start, not on top of it
export const SHELTER_SPREAD_MAX = 1.0;    // m of height change under the 4 m shelter (roof clearance)
export const SITE_SPREAD_MAX = 3.0;       // m over the whole ~20 m site
export const DRY_MARGIN = 0.6;            // m the ground must stand above any water surface
export const SEAL_SOURCE = 'founder-seal';   // cant.discoverWord(word, SEAL_SOURCE)
export const SEAL_WORD = 'SOFT';             // CANT.md lexicon: SOFT's discovery source is "Founder Seal"
export const REST_NIGHT_H = 6;               // a rest of at least 6 game hours counts as a night by the fire
export const HEARTH_FUEL_KG = 0.5;           // dry wood to relight the hearth (a fire pit's first armful)

// What the Warden's cache holds (pack items). A trail ration portion is 0.5 kg
// (bodymath.js FOODS); the stone axe takes 1.5 kg of stone and 0.8 kg of timber
// (crafting.js), the hearth 0.5 kg of wood: the cache covers both.
export const CACHE_ITEMS = [
  { id: 'trail ration', name: 'Trail ration', kind: 'food', kg: 0.5 },
  { id: 'timber', name: 'Timber', kind: 'timber', kg: 2.0 },
  { id: 'flint stones', name: 'Flint stones', kind: 'rubble', kg: 2.0 },
];

// ---------- the planet's random numbers ----------
export function hashStr(s) {
  let h = 2166136261 >>> 0;                       // FNV-1a
  const str = String(s == null ? '' : s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function rng(seed) {                         // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- directions ----------
const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
// The local frame at unit direction d: { U, N, E } (arrays).
export function localFrame(d) {
  const U = norm3(d[0], d[1], d[2]);
  let n = [-U[0] * U[1], 1 - U[1] * U[1], -U[2] * U[1]];
  if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] < 1e-12) n = [1 - U[0] * U[0], -U[1] * U[0], -U[2] * U[0]];
  const N = norm3(n[0], n[1], n[2]);
  const E = [N[1] * U[2] - N[2] * U[1], N[2] * U[0] - N[0] * U[2], N[0] * U[1] - N[1] * U[0]];
  return { U, N, E };
}
// The unit direction `east` m east and `north` m north of d (tangent offset; exact enough for < 1 km).
export function offsetDir(d, east, north, R) {
  const { U, N, E } = localFrame(d);
  return norm3(U[0] * R + E[0] * east + N[0] * north, U[1] * R + E[1] * east + N[1] * north, U[2] * R + E[2] * east + N[2] * north);
}
// (east, north) m of unit direction b as seen from unit direction a (tangent plane at a).
export function eastNorth(a, b, R) {
  const { U, N, E } = localFrame(a);
  const dx = (b[0] - a[0]) * R, dy = (b[1] - a[1]) * R, dz = (b[2] - a[2]) * R;
  const up = dx * U[0] + dy * U[1] + dz * U[2];
  const tx = dx - up * U[0], ty = dy - up * U[1], tz = dz - up * U[2];
  return { east: tx * E[0] + ty * E[1] + tz * E[2], north: tx * N[0] + ty * N[1] + tz * N[2] };
}
// The yaw that turns a part's local +Z towards (te, tn) (east, north components).
export const yawFacing = (te, tn) => Math.atan2(-te, -tn);
// Site-local (x right, z forward) to (east, north) for a site turned by yaw.
export function localToEN(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { east: x * c - z * s, north: -x * s - z * c };
}
export const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function bearingWord(east, north) {
  const a = Math.atan2(east, north);                     // 0 = north, + = east
  return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

// ---------- choosing the site ----------
// o: { spawn: [x,y,z] unit, seed (uint), sample(x,y,z) -> [groundH, waterH], R,
//      tries?, minD?, maxD? }. Returns { dir, east, north, dist, yaw, h, spreadShelter,
//      spreadSite, flat } or null when every try was wet. `flat` is false when no try met
//      the flatness limits (the flattest dry spot is returned then).
const SHELTER_RING = [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [2.2, 2.2], [-2.2, 2.2], [2.2, -2.2], [-2.2, -2.2]];
const SITE_RING = [[9, 0], [-9, 0], [0, 9], [0, -9], [7, -4], [-6, 6]];
export function chooseSite(o) {
  const R = o.R, rnd = rng(o.seed >>> 0), tries = o.tries || 48;
  const minD = o.minD || SITE_MIN_M, maxD = o.maxD || SITE_MAX_M;
  let best = null, bestScore = -Infinity, bestFlat = null, bestFlatScore = -Infinity;
  for (let i = 0; i < tries; i++) {
    const a = rnd() * Math.PI * 2, dist = minD + rnd() * (maxD - minD), jitter = rnd();
    const east = Math.sin(a) * dist, north = Math.cos(a) * dist;
    const dir = offsetDir(o.spawn, east, north, R);
    let wet = false, sMin = Infinity, sMax = -Infinity, aMin = Infinity, aMax = -Infinity, h0 = 0;
    for (let k = 0; k < SHELTER_RING.length + SITE_RING.length && !wet; k++) {
      const shelter = k < SHELTER_RING.length;
      const [e, n] = shelter ? SHELTER_RING[k] : SITE_RING[k - SHELTER_RING.length];
      const p = k === 0 ? dir : offsetDir(dir, e, n, R);
      const s = o.sample(p[0], p[1], p[2]);
      const h = s[0], w = s[1];
      if (!Number.isFinite(h) || (Number.isFinite(w) && w > h - DRY_MARGIN) || h < 0.5) { wet = true; break; }
      if (k === 0) h0 = h;
      if (shelter) { if (h < sMin) sMin = h; if (h > sMax) sMax = h; }
      if (h < aMin) aMin = h; if (h > aMax) aMax = h;
    }
    if (wet) continue;
    const spreadShelter = sMax - sMin, spreadSite = aMax - aMin;
    const score = -3 * spreadShelter - 0.6 * spreadSite - Math.abs(dist - SITE_BEST_M) / 60 + 0.2 * jitter;
    // face the start: the start is at (-east, -north) from the site
    const yaw = yawFacing(-east, -north);
    const cand = { dir, east, north, dist, yaw, h: h0, spreadShelter, spreadSite, flat: true };
    if (spreadShelter <= SHELTER_SPREAD_MAX && spreadSite <= SITE_SPREAD_MAX) {
      if (score > bestScore) { bestScore = score; best = cand; }
    } else if (score > bestFlatScore) { bestFlatScore = score; bestFlat = cand; }
  }
  if (best) return best;
  if (bestFlat) { bestFlat.flat = false; return bestFlat; }
  return null;
}

// ---------- the layout (site frame: x right, z forwards towards the start, m) ----------
// group 'shelter' parts share one base height (the lowest ground under them),
// so the roof sits on the wall and pillars; every other part is snapped to its own ground.
// y is metres above that base / ground.
export const SITE_PARTS = [
  { key: 'wall', prefab: 'stone_wall', x: 0, y: 0, z: -1.95, yaw: 0, group: 'shelter' },
  { key: 'pillarL', prefab: 'stone_pillar', x: -1.95, y: 0, z: 1.95, yaw: 0, group: 'shelter' },
  { key: 'pillarR', prefab: 'stone_pillar', x: 1.95, y: 0, z: 1.95, yaw: 0, group: 'shelter' },
  { key: 'roof', prefab: 'pitched_roof', x: 0, y: 3.0, z: 0, yaw: 0, group: 'shelter' },
  { key: 'hearth', prefab: 'warden_ash_ring', x: 0, y: 0, z: 0.45, yaw: 0.4, sink: 0.04 },
  { key: 'cache', prefab: 'wooden_crate', x: 1.35, y: 0, z: -1.2, yaw: 0.3, sink: 0.06 },
  { key: 'arch', prefab: 'ruin_arch', x: 6.8, y: 0, z: -4.6, yaw: 0, sink: 0.15 },
  { key: 'seal', prefab: 'founder_seal', x: 6.6, y: 0, z: -2.6, yaw: -0.2, sink: 0.12 },
];
export const SHELTER_SAMPLES = [[-2, -1.95], [2, -1.95], [-1.95, 1.95], [1.95, 1.95], [0, 0]];
// The things E works on. at: [x, y, z] in the site frame (y above that part's ground);
// host: the part whose ground (and mesh, for pages) it belongs to.
export const INTERACTABLES = [
  { id: 'hearth', kind: 'hearth', host: 'hearth', at: [0, 0.3, 0.45], reach: 2.6 },
  { id: 'cache', kind: 'cache', host: 'cache', at: [1.35, 0.8, -1.2], reach: 2.1 },
  { id: 'seal', kind: 'seal', host: 'seal', at: [6.6, 1.45, -2.45], reach: 2.8 },
  { id: 'cold', kind: 'note', host: 'wall', at: [-0.9, 1.55, -1.72], reach: 2.1 },
  { id: 'wink', kind: 'note', host: 'pillarL', at: [-1.95, 1.45, 2.23], reach: 2.1 },
  { id: 'soft', kind: 'note', host: 'arch', at: [4.95, 1.5, -4.17], reach: 2.2 },
];
// Where you wake after a fall once the hearth is lit: beside it (not in it), at eye height.
export const RESPAWN_AT = [1.15, 1.75, 1.45];
export const partByKey = (k) => SITE_PARTS.find((p) => p.key === k) || null;

// ---------- what E works on ----------
// list: [{ id, pos: {x,y,z}, reach, ... }]; eye, fwd: {x,y,z}. Returns the item the player
// is within reach of and looking towards (or right beside), or null.
export function findTarget(list, eye, fwd, opts = {}) {
  const minDot = opts.minDot ?? 0.45, beside = opts.beside ?? 1.3;
  let best = null, bestS = Infinity;
  for (const it of list || []) {
    if (it.off) continue;
    const dx = it.pos.x - eye.x, dy = it.pos.y - eye.y, dz = it.pos.z - eye.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(d <= it.reach)) continue;
    const dot = d > 1e-6 ? (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d : 1;
    if (dot < minDot && d > beside) continue;
    const s = d * (2 - dot);
    if (s < bestS) { bestS = s; best = it; }
  }
  return best;
}

// ---------- the objectives ----------
export const OBJECTIVE_IDS = ['hearth', 'eat', 'axe', 'seal', 'wink'];
// Game events and the objectives they tick.
export const EVENT_TICKS = {
  'hearth-lit': ['hearth'],
  ate: ['eat'],
  'crafted:stone_axe': ['axe'],
  'seal-read': ['seal'],
  'wink-sheltered': ['wink'],
  rested: ['wink'],
};
export class ObjectiveBook {
  constructor() { this.done = {}; this.dismissed = false; this.finished = false; this.how = {}; }
  isDone(id) { return !!this.done[id]; }
  count() { return OBJECTIVE_IDS.filter((id) => this.done[id]).length; }
  allDone() { return OBJECTIVE_IDS.every((id) => this.done[id]); }
  // Apply a game event; returns the ids it newly ticked (and remembers which event did it).
  apply(ev) {
    const out = [];
    for (const id of EVENT_TICKS[ev] || []) if (!this.done[id]) { this.done[id] = true; this.how[id] = ev; out.push(id); }
    return out;
  }
  // Returns true once, the first time every objective is done.
  takeFinish() { if (this.finished || !this.allDone()) return false; this.finished = true; return true; }
  dismiss() { this.dismissed = true; }
  // The checklist shows in Survival only, until it is done or dismissed.
  visible(mode) { return mode === 'survival' && !this.dismissed && !this.allDone(); }
  toJSON() { return { done: OBJECTIVE_IDS.filter((id) => this.done[id]), how: this.how, dismissed: this.dismissed, finished: this.finished }; }
  fromJSON(o) {
    this.done = {}; this.how = {}; this.dismissed = false; this.finished = false;
    if (!o || typeof o !== 'object') return this;
    if (Array.isArray(o.done)) for (const id of o.done) if (OBJECTIVE_IDS.includes(id)) this.done[id] = true;
    if (o.how && typeof o.how === 'object') for (const id of OBJECTIVE_IDS) if (this.done[id] && typeof o.how[id] === 'string') this.how[id] = o.how[id];
    this.dismissed = !!o.dismissed; this.finished = !!o.finished && this.allDone();
    return this;
  }
}

// ---------- the Wink watcher ----------
// The Wink (blood-eclipse, LORE.md) lasts ~3.2 h of game time. step(gameDt, eclRed, shelter)
// in game seconds, so it works at any time scale and while resting. Events:
//   'start'      the Wink has begun here (eclRed >= ON for WINK_ON_S),
//   'exposed'    you have stood WINK_EXPOSED_S under the open sky in it (once per Wink),
//   'sheltered'  under cover for WINK_COVER_S of it, or at its end >= 60 % of it (once per Wink),
//   'end'        it is over (eclRed < OFF for WINK_OFF_S).
export const WINK = { ON: 0.25, OFF: 0.08, ON_S: 120, OFF_S: 300, EXPOSED_S: 60, COVER_S: 20 * 60, COVER_FRAC: 0.6, MIN_S: 600 };
export class WinkWatch {
  constructor() { this.reset(); }
  reset() { this.on = false; this.up = 0; this.down = 0; this.total = 0; this.covered = 0; this.open = 0; this.warned = false; this.counted = false; this.winks = 0; return this; }
  step(gdt, eclRed, shelter) {
    const ev = [];
    if (!(gdt > 0)) return ev;
    const red = Number.isFinite(eclRed) ? eclRed : 0;
    if (!this.on) {
      this.up = red >= WINK.ON ? this.up + gdt : 0;
      if (this.up >= WINK.ON_S) { this.on = true; this.down = 0; this.total = 0; this.covered = 0; this.open = 0; this.warned = false; this.counted = false; this.winks++; ev.push('start'); }
      return ev;
    }
    this.total += gdt;
    const under = (shelter || 0) >= 0.5;
    if (under) { this.covered += gdt; this.open = 0; } else this.open += gdt;
    if (!this.warned && this.open >= WINK.EXPOSED_S) { this.warned = true; ev.push('exposed'); }
    if (!this.counted && this.covered >= WINK.COVER_S) { this.counted = true; ev.push('sheltered'); }
    this.down = red < WINK.OFF ? this.down + gdt : 0;
    if (this.down >= WINK.OFF_S) {
      this.on = false; this.up = 0;
      if (!this.counted && this.total >= WINK.MIN_S && this.covered / this.total >= WINK.COVER_FRAC) { this.counted = true; ev.push('sheltered'); }
      ev.push('end');
    }
    return ev;
  }
}

// ---------- the saved state, per planet ----------
// { v, site: { dir, yaw, h, dist, flat } | null, lit, cache, seal, notes: [], book }
export class FirstHourSave {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage; this.fp = null; this.book = new ObjectiveBook(); this.reset();
  }
  static key(fp) { return 'planet-sim-firsthour-' + fp; }
  reset() {
    this.site = null; this.lit = false; this.cache = false; this.seal = false; this.notes = new Set();
    this.book.fromJSON(null); this.dirty = false;
    return this;
  }
  toJSON() {
    const s = this.site;
    return {
      v: FH_VERSION,
      site: s ? { dir: s.dir.map((x) => +x.toFixed(9)), yaw: +s.yaw.toFixed(5), h: +s.h.toFixed(2), dist: +s.dist.toFixed(1), flat: !!s.flat } : null,
      lit: this.lit, cache: this.cache, seal: this.seal, notes: [...this.notes], book: this.book.toJSON(),
    };
  }
  fromJSON(o) {
    this.reset();
    if (!o || o.v !== FH_VERSION) return this;
    const s = o.site;
    if (s && Array.isArray(s.dir) && s.dir.length === 3 && s.dir.every(Number.isFinite) && Number.isFinite(s.yaw)) {
      const d = norm3(s.dir[0], s.dir[1], s.dir[2]);
      this.site = { dir: d, yaw: s.yaw, h: Number.isFinite(s.h) ? s.h : 0, dist: Number.isFinite(s.dist) ? s.dist : 0, flat: s.flat !== false };
    }
    this.lit = !!o.lit; this.cache = !!o.cache; this.seal = !!o.seal;
    if (Array.isArray(o.notes)) for (const n of o.notes) if (INTERACTABLES.some((i) => i.kind === 'note' && i.id === n)) this.notes.add(n);
    this.book.fromJSON(o.book);
    return this;
  }
  loadForPlanet(fp) {
    this.fp = fp; this.reset();
    if (!this.storage || !fp) return this;
    try { this.fromJSON(JSON.parse(this.storage.getItem(FirstHourSave.key(fp)) || 'null')); } catch { this.reset(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(FirstHourSave.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}
