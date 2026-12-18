// CANT COSTS: what a spoken Verse of the Cant of the Nail costs and who hears
// it (CANT.md "Costs and Discovery", BODY.md). Pure: no browser, no three.js
// (tests/cantcost.test.mjs). cantfx.js applies it at cast time, body.js pays the
// body's share in Survival, creatures.js asks verseAlarmBehavior() each frame.
//
// 1. The body (Survival only). A Verse takes warmth out of the speaker's core
//    and leaves them tired, scaled by its Gloam cost and how loud it is:
//      units = gloamCost x (1 + ln(1 + loud)),
//    where loud is the Verse's own Audibility before the place's exposure
//    (audibilityDelta / exposureMult: the same Verse is as loud on the Far Side
//    as under the Eye; the Eye only listens harder there). Each unit takes
//    0.25 kJ of heat from the core (260 kJ per kelvin, bodymath.js) and 1.1 kJ
//    of work above what a body keeps up all day (72 kJ per Fatigue point,
//    bodymath.js: pts/h = (M - 150 W) / 20). A starter verse is a breath (about
//    0.01 C and 0.2 Fatigue); Star-Call takes ~0.4 C (about nine minutes in
//    10 C water, Hayward et al. 1975: ~2.5 C/h) and ~6 Fatigue (some five
//    minutes of hard running). What the body cannot pay (the core never goes
//    below 35.0 C for it, Fatigue never past 100) weakens the Verse by that
//    share, down to a quarter: it still goes off, never fails outright.
// 2. The Gloam. A Verse draws local Gloam (gloam.js GloamWell's pool, which
//    holds 30 units x the local strength) and, where that is thin, stored Gloam
//    from Gloamstone carried in the pack. Local Gloam counts at ambient(s) =
//    s / 0.45 (capped at 1: typical Watched ground, s ~ 0.55, is full; the Far
//    Side, s ~ 0.12-0.2, gives 0.3-0.45); stored Gloam counts in full. Where
//    the local Gloam is thinner than full the store is spent first, else it
//    only tops up. Strength = what it got / what it needed, never under 0.2.
//    The store (GloamStore): raw gloamstone holds up to 60 units (60 x (1 -
//    e^-kg), a handful of crystal ~38) and the crafted Gloamstone Focus 30 more;
//    it charges from the local Gloam where it runs thick (0.25 units/s at
//    s >= 0.55, nothing below 0.3), quietly (the Choir does not hear it).
// 3. Who hears. Creatures hear the Verse's loudness: a voice at 50 dB(A) for
//    loud 1, +10 dB per tenfold (casual speech ~50-55 dB at 1 m, normal ~60,
//    raised ~70, a shout ~80-88: Pearsons, Bennett & Fidell 1977), falling off
//    as the inverse square to the ambient level (30 dB in still woods, 45 dB in
//    a gale): radius = 10 m x sqrt(loud) in still air, 4..220 m. The horrors
//    hear with the Choir's ear: 15 m x sqrt(audibilityDelta), 6..260 m.
//    Animals flee, people (and monsters) stop and turn to watch you (people
//    flee a loud Vulgar Verse close by), horrors walk to where the Verse was
//    spoken (CANT.md: "Choir Stalkers begin pathing toward your last loud
//    Verse's coordinates"). Reactions are set once at cast time; listeners
//    (cantfx onVerseHeard) may change them, for factions later.
// 4. Discovery. Survival starts with the 8 starter words. For now words are
//    found by: speaking any Verse beside the thing (EMBER by a fire, WIND in a
//    gale, WATER by water or snow, ANCHOR at a Ritual Altar); the Choir's
//    whispers (FLESH at A Murmur, DREAD at The Hum, HOLLOW at Heard, as CANT.md
//    says); carrying a mined mythical ore (VEIN). Hand-made sources come later
//    through cantfx discoverWord(word, source).

import { BODY } from './bodymath.js';
import { CREATURE_SPECS } from './creaturemath.js';
import { choirStage } from './cant.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const CANT_COST = {
  // the body
  HEAT_KJ_PER_UNIT: 0.25,        // heat out of the core per unit
  WORK_KJ_PER_UNIT: 1.1,         // work per unit
  KJ_PER_FATIGUE: (BODY.FATIGUE_W_PER_PT * 3600) / 1000,   // 72 kJ per Fatigue point (bodymath.js)
  CORE_FLOOR: BODY.T_LOW,        // the Cant never takes the core below 35.0 C
  MIN_BODY_FACTOR: 0.25,         // a spent body still speaks, weakly
  CRACK_BELOW: 0.6,              // the toast says the voice cracked below this
  // the Gloam
  S_FULL: 0.45,                  // local strength that counts in full
  MIN_POWER: 0.2,                // weak, never impossible
  DRAW_MUL: 0.6, DRAW_MUL_BATTERY: 0.35,   // cantfx.js's draw per Gloam cost (with a Gloamstone focus)
  // the store
  STORE_RAW_MAX: 60, STORE_RAW_KG: 1.0, STORE_FOCUS: 30,
  CHARGE_PER_S: 0.25, CHARGE_FROM: 0.3, CHARGE_FULL: 0.55,
  // who hears
  VOICE_DB_AT_LOUD1: 50, AMBIENT_DB: 30, AMBIENT_GALE_DB: 45,
  HEAR_MIN: 4, HEAR_MAX: 220, HORROR_M: 15, HORROR_MIN: 6, HORROR_MAX: 260,
  ALARM_MIN_S: 6, ALARM_MAX_S: 40, NPC_FLEE_SHARE: 0.35, DRAWN_ARRIVE_M: 4,
};
const C = CANT_COST;

// ---------- 1. the body ----------
// A compiled Verse's own loudness, before the place's exposure (cant.js compileVerse).
export function verseLoudness(comp) {
  if (!comp || !comp.valid) return 0;
  const ex = comp.exposureMult > 0 ? comp.exposureMult : 1;
  return Math.max(0, comp.audibilityDelta / Math.max(0.05, ex));
}
// What a Verse costs the body: { units, heatKJ, coreDropC, warmthPts, fatiguePts }.
export function verseBodyCost(comp) {
  if (!comp || !comp.valid) return { units: 0, heatKJ: 0, coreDropC: 0, warmthPts: 0, fatiguePts: 0 };
  const loud = verseLoudness(comp);
  const units = Math.max(0, comp.gloamCost || 0) * (1 + Math.log1p(loud));
  const heatKJ = C.HEAT_KJ_PER_UNIT * units;
  const coreDropC = (heatKJ * 1000) / (BODY.MASS * BODY.CP);
  const warmthPts = (coreDropC / (BODY.T_CORE - BODY.T_LOW)) * 100;
  const fatiguePts = (C.WORK_KJ_PER_UNIT * units) / C.KJ_PER_FATIGUE;
  return { units, heatKJ, coreDropC, warmthPts, fatiguePts };
}
// Pay a cost out of a body ({ core C, fatigue 0..100 }, e.g. bodymath BodyState;
// changed in place). Returns { factor, paidC, paidFatigue, cold, worn, note }.
export function payVerseCost(body, cost) {
  const out = { factor: 1, paidC: 0, paidFatigue: 0, cold: false, worn: false, note: '' };
  if (!body || !cost) return out;
  const roomC = Math.max(0, (body.core ?? BODY.T_CORE) - C.CORE_FLOOR);
  const roomF = Math.max(0, 100 - (body.fatigue || 0));
  out.paidC = Math.min(cost.coreDropC, roomC);
  out.paidFatigue = Math.min(cost.fatiguePts, roomF);
  body.core = (body.core ?? BODY.T_CORE) - out.paidC;
  body.fatigue = (body.fatigue || 0) + out.paidFatigue;
  const fC = cost.coreDropC > 1e-9 ? out.paidC / cost.coreDropC : 1;
  const fF = cost.fatiguePts > 1e-9 ? out.paidFatigue / cost.fatiguePts : 1;
  out.cold = fC < 0.999; out.worn = fF < 0.999;
  out.factor = clamp(Math.min(fC, fF), C.MIN_BODY_FACTOR, 1);
  if (out.factor < C.CRACK_BELOW) out.note = `your voice cracks: too ${out.cold && out.worn ? 'cold and worn' : out.cold ? 'cold' : 'worn'} to carry the Verse`;
  else if (out.factor < 0.999) out.note = `${out.cold ? 'cold' : 'tired'}: the Verse comes out thin`;
  return out;
}

// ---------- 2. the Gloam ----------
// How much a unit of local Gloam counts where the local strength is s (0..1).
export const ambientGloam = (s) => clamp((Number.isFinite(s) ? s : 1) / C.S_FULL, 0, 1);
// The Gloam a Verse needs (units), from its compiled cost and focus.
export const verseGloamNeed = (comp, battery = false) => Math.max(0, (comp && comp.gloamCost) || 0) * (battery ? C.DRAW_MUL_BATTERY : C.DRAW_MUL);
// Plan a Verse's draw: { fromLocal, fromStore, power, ambient }.
// need: units; pool: what the local well holds now; store: stored units; strength: local 0..1.
export function planGloamDraw({ need = 0, pool = Infinity, store = 0, strength = 1 } = {}) {
  const amb = ambientGloam(strength);
  const n = Math.max(0, need);
  if (!(n > 0)) return { fromLocal: 0, fromStore: 0, power: 1, ambient: amb };
  const P = Math.max(0, pool), S = Math.max(0, store);
  let fromLocal, fromStore;
  if (amb < 1) { fromStore = Math.min(S, n); fromLocal = Math.min(P, n - fromStore); }
  else { fromLocal = Math.min(P, n); fromStore = Math.min(S, n - fromLocal); }
  const power = clamp((fromStore + fromLocal * amb) / n, C.MIN_POWER, 1);
  return { fromLocal, fromStore, power, ambient: amb };
}
// The store's capacity (units) from raw gloamstone (kg) and the crafted focus (kg).
export const storeCapacity = (rawKg = 0, focusKg = 0) =>
  C.STORE_RAW_MAX * (1 - Math.exp(-Math.max(0, rawKg) / C.STORE_RAW_KG)) + (focusKg > 0 ? C.STORE_FOCUS : 0);

// Stored Gloam in the pack's Gloamstone, saved per planet ('planet-sim-gloamstore-<fp>').
export class GloamStore {
  constructor() { this.charge = 0; this.cap = 0; this.fp = null; this.dirty = false; }
  // dt real seconds; strength: local 0..1; rawKg, focusKg: what the pack holds.
  step(dt, strength, rawKg = 0, focusKg = 0) {
    this.cap = storeCapacity(rawKg, focusKg);
    const before = this.charge;
    const rate = C.CHARGE_PER_S * sstep(C.CHARGE_FROM, C.CHARGE_FULL, Number.isFinite(strength) ? strength : 0);
    this.charge = clamp(this.charge + rate * Math.max(0, dt || 0), 0, this.cap);
    if (Math.abs(this.charge - before) > 1e-3) this.dirty = true;
    return this.charge;
  }
  spend(units) {
    const got = clamp(+units || 0, 0, this.charge);
    this.charge -= got;
    if (got > 0) this.dirty = true;
    return got;
  }
  get fraction() { return this.cap > 0 ? this.charge / this.cap : 0; }
  static key(fp) { return 'planet-sim-gloamstore-' + fp; }
  load(fp, store = globalThis.localStorage) {
    this.fp = fp; this.charge = 0; this.dirty = false;
    try { const s = store && fp && store.getItem(GloamStore.key(fp)); if (s) this.charge = Math.max(0, +JSON.parse(s).charge || 0); } catch (e) { /* none */ }
    return this;
  }
  save(store = globalThis.localStorage) {
    if (!store || !this.fp) return false;
    try { store.setItem(GloamStore.key(this.fp), JSON.stringify({ charge: +this.charge.toFixed(2) })); this.dirty = false; return true; } catch (e) { return false; }
  }
}

// ---------- 3. who hears ----------
// Hearing radius (m) for a Verse of loudness `loud` over an ambient level (dB).
export function hearingRadius(loud, ambientDb = C.AMBIENT_DB) {
  const L = C.VOICE_DB_AT_LOUD1 + 10 * Math.log10(Math.max(1e-3, loud));
  return clamp(Math.pow(10, (L - ambientDb) / 20), C.HEAR_MIN, C.HEAR_MAX);
}
// The horrors hear with the Choir's ear: by the Verse's Audibility (exposure and all).
export const horrorRadius = (aud) => clamp(C.HORROR_M * Math.sqrt(Math.max(0, aud)), C.HORROR_MIN, C.HORROR_MAX);
// How long a creature stays alarmed (s).
export const alarmSeconds = (loud) => clamp(C.ALARM_MIN_S + 2 * Math.sqrt(Math.max(0, loud)), C.ALARM_MIN_S, C.ALARM_MAX_S);

// What a creature does on hearing a Verse at dist m: 'flee' | 'wary' | 'drawn' | null.
export function reactionFor(agentId, dist, { radius, horrorR, vulgar = false } = {}) {
  const spec = CREATURE_SPECS[agentId];
  if (!spec) return null;
  if (spec.kind === 'horror') return dist <= horrorR ? 'drawn' : null;
  if (dist > radius) return null;
  if (spec.kind === 'npc') return vulgar && dist <= radius * C.NPC_FLEE_SHARE ? 'flee' : 'wary';
  if (spec.kind === 'monster') return 'wary';
  return 'flee';   // wildlife: ravens, stags, wolves, trout
}

// Who hears a Verse cast at castPos (x, y, z in m from the moon's centre).
// agents: [{ id, pos: {x,y,z} }]; comp: compiled Verse; opts: { highWind }.
// Returns { loud, radius, horrorR, heard: [{ agent, reaction, dist }] }; sets nothing.
export function whoHears(agents, castPos, comp, opts = {}) {
  const loud = verseLoudness(comp);
  const radius = hearingRadius(loud, opts.highWind ? C.AMBIENT_GALE_DB : C.AMBIENT_DB);
  const horrorR = horrorRadius(comp && comp.valid ? comp.audibilityDelta : 0);
  const reach = Math.max(radius, horrorR), reach2 = reach * reach;
  const vulgar = !!(comp && comp.vulgarity === 'VULGAR');
  const heard = [];
  if (Array.isArray(agents) && castPos) for (const a of agents) {
    if (!a || !a.pos) continue;
    const dx = a.pos.x - castPos.x, dy = a.pos.y - castPos.y, dz = a.pos.z - castPos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > reach2) continue;
    const dist = Math.sqrt(d2);
    const reaction = reactionFor(a.id, dist, { radius, horrorR, vulgar });
    if (reaction) heard.push({ agent: a, reaction, dist });
  }
  return { loud, radius, horrorR, heard };
}
// Set each listener's alarm (after any onVerseHeard handlers had their say).
export function applyAlarms(ev, castPos) {
  const t = alarmSeconds(ev.loud);
  let n = 0;
  for (const h of ev.heard) {
    if (!h.reaction) continue;
    h.agent.verseAlarm = { reaction: h.reaction, t, target: { x: castPos.x, y: castPos.y, z: castPos.z } };
    n++;
  }
  return n;
}

// creatures.js asks this before its usual chooseBehavior: a behaviour while a
// Verse's alarm lasts, or null. ctx: { distToPlayer, playerLookingAt, dt }.
// Returned behaviours carry steer: true (and target for 'drawn').
export function verseAlarmBehavior(agent, ctx = {}) {
  const al = agent && agent.verseAlarm;
  if (!al) return null;
  al.t -= Math.max(0, ctx.dt || 0);
  if (al.t <= 0) { agent.verseAlarm = null; return null; }
  const spec = CREATURE_SPECS[agent.id];
  if (!spec) { agent.verseAlarm = null; return null; }
  if (al.reaction === 'flee') {
    const clip = spec.kind === 'air' ? 'Fly' : spec.kind === 'water' ? 'Swim' : 'Run';
    return { state: 'flee', speed: spec.runSpeed, turnBias: 0, clip, steer: true };
  }
  if (al.reaction === 'wary') return { state: 'wary', speed: 0, turnBias: 0, clip: 'Idle', steer: true };
  if (al.reaction === 'drawn') {
    // a Choir Stalker still freezes while watched (creaturemath.js)
    if (agent.id === 'choir_stalker' && ctx.playerLookingAt) return null;
    const p = agent.pos, q = al.target;
    if (p && q && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < C.DRAWN_ARRIVE_M) { agent.verseAlarm = null; return null; }
    return { state: 'drawn', speed: Math.min(spec.runSpeed, spec.walkSpeed * 1.4), turnBias: 0, clip: 'Walk', target: q, steer: true };
  }
  agent.verseAlarm = null;
  return null;
}

// ---------- 4. discovery (for now; step 2 places hand-made sources) ----------
// Words learned by speaking any Verse beside the matching thing (cant.js env flags).
export const CAST_WORD_SOURCES = [
  { word: 'EMBER', when: (env) => !!env.nearFire, source: 'speaking the Cant beside a fire' },
  { word: 'WIND', when: (env) => !!env.highWind, source: 'speaking the Cant into a gale' },
  { word: 'WATER', when: (env) => !!(env.nearWater || env.snowy), source: 'speaking the Cant by water' },
  { word: 'ANCHOR', when: (env) => !!env.nearAltar, source: 'speaking the Cant at a Ritual Altar' },
];
// Words found in the world: the Choir's whispers by Heard stage, mythical ore carried.
// ctx: { heard (meter total), packKg(id) }
const MYTHIC_ORES = ['star-iron', 'orichalcum', 'gloamstone', 'blood amber', 'drowned silver'];
export const WORLD_WORD_SOURCES = [
  { word: 'FLESH', when: (c) => choirStage(c.heard || 0).tier >= 1, source: 'a word whispered at A Murmur' },
  { word: 'DREAD', when: (c) => choirStage(c.heard || 0).tier >= 2, source: 'a word whispered at The Hum' },
  { word: 'HOLLOW', when: (c) => choirStage(c.heard || 0).tier >= 3, source: 'a word whispered when Heard' },
  { word: 'VEIN', when: (c) => typeof c.packKg === 'function' && MYTHIC_ORES.some((id) => c.packKg(id) > 0), source: 'the ring of a mythical ore in your pack' },
];
// The [{ word, source }] these sources teach that `known` (a Set) does not hold.
export function wordsFound(sources, ctx, known) {
  const out = [];
  for (const s of sources) if (!(known && known.has(s.word)) && s.when(ctx || {})) out.push({ word: s.word, source: s.source });
  return out;
}
