// FACTIONS (step 4): the pure rules of people and the three factions. No browser,
// no three.js (tests/factions.test.mjs); factions.js drives it. FACTIONS.md has
// the design.
//
//   - Who belongs where: the Wardens (species warden), the Scribes (scribe), the
//     Heard (heard_cantor, the cult), and everyone else with a voice (pilgrims,
//     travellers, villagers, scouts, elves, dwarves) as one shared "folk".
//   - Standing per faction, -100..100, saved per planet (planet-sim-factions-<fp>),
//     in named tiers; it drifts slowly back towards 0 over in-game days, except at
//     hunted and below: murder is remembered.
//   - One event table (EVENTS): every act that moves a standing, with its reason.
//     These are game numbers, not measurements.
//   - Witnesses: an act counts only if someone saw or heard it. A witness killed
//     within WITNESS.REPORT_S (before reaching safety) takes the news with them; one
//     who lives carries it, and the act lands when that time has passed, on the
//     factions that witness talks to (TELLS).
//   - Hostility: which tiers make a faction's members attack on sight, warn first,
//     refuse service, or greet you.
//   - Recruitment: one exchange with a Heard Cantor, as a small state machine.
//   - Spawning the cult, choosing a talk line, the Scribes' word trade.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const FACTIONS_VERSION = 1;

// ---------- who belongs where ----------
export const FACTIONS = {
  wardens: { id: 'wardens', name: 'the Wardens', short: 'Wardens', species: ['warden'] },
  scribes: { id: 'scribes', name: 'the Scribes', short: 'Scribes', species: ['scribe'] },
  heard:   { id: 'heard',   name: 'the Heard',   short: 'The Heard', species: ['heard_cantor'] },
  folk:    { id: 'folk',    name: 'ordinary folk', short: 'Folk', species: ['pilgrim', 'traveller', 'villager', 'scout', 'elf', 'dwarf'] },
};
export const FACTION_IDS = Object.keys(FACTIONS);
const BY_SPECIES = {};
for (const f of Object.values(FACTIONS)) for (const s of f.species) BY_SPECIES[s] = f.id;
// The faction a species belongs to, or null (animals, monsters, horrors).
export const factionOf = (speciesId) => BY_SPECIES[speciesId] || null;

// ---------- tiers ----------
// Ordered from worst to best; a standing is in the first tier whose test it passes.
export const TIERS = [
  { id: 'hunted',  label: 'hunted',  max: -60 },     // <= -60
  { id: 'hostile', label: 'hostile', max: -25 },     // <= -25
  { id: 'wary',    label: 'wary',    max: -1e-9 },   // < 0
  { id: 'neutral', label: 'neutral', max: 25 - 1e-9 },
  { id: 'trusted', label: 'trusted', max: 60 - 1e-9 },
  { id: 'sworn',   label: 'sworn',   max: Infinity }, // >= 60
];
export const TIER_RANK = { hunted: 0, hostile: 1, wary: 2, neutral: 3, trusted: 4, sworn: 5 };
export function tierOf(v) {
  const x = Number.isFinite(v) ? v : 0;
  for (const t of TIERS) if (x <= t.max) return t.id;
  return 'sworn';
}
export const atLeast = (tier, min) => TIER_RANK[tier] >= TIER_RANK[min];

// ---------- the event table ----------
// deltas: standing change per faction. reason: plain words (FACTIONS.md lists them).
// Game numbers. Killing is the big one; the Heard are glad of anything that hurts
// the Wardens and the reverse.
export const EVENTS = {
  kill_warden:  { reason: 'you killed a Warden',            deltas: { wardens: -45, scribes: -12, folk: -15, heard: 6 } },
  kill_scribe:  { reason: 'you killed a Scribe',            deltas: { scribes: -45, wardens: -15, folk: -15, heard: 4 } },
  kill_folk:    { reason: 'you killed one of the folk',     deltas: { folk: -35, wardens: -15, scribes: -10 } },
  kill_heard:   { reason: 'you killed a Heard Cantor',      deltas: { heard: -30, wardens: 12, scribes: 8, folk: 3 } },
  hurt_warden:  { reason: 'you struck a Warden',            deltas: { wardens: -12, folk: -3 } },
  hurt_scribe:  { reason: 'you struck a Scribe',            deltas: { scribes: -12, folk: -3, wardens: -4 } },
  hurt_folk:    { reason: 'you struck one of the folk',     deltas: { folk: -10, wardens: -5 } },
  hurt_heard:   { reason: 'you struck a Heard Cantor',      deltas: { heard: -8, wardens: 2 } },
  verse_loud:   { reason: 'a Warden heard you speak a loud Verse',      deltas: { wardens: -6, heard: 2 } },
  verse_loud_scribe: { reason: 'a Scribe heard you speak a loud Verse', deltas: { scribes: -2 } },
  verse_seal:   { reason: 'a Warden saw you speak softly, with a Founder Seal', deltas: { wardens: 2 } },
  stage_hum:    { reason: 'the Choir hums with you: the cult notices',   deltas: { heard: 4 } },
  stage_heard:  { reason: 'the Choir has heard you: the cult wants you', deltas: { heard: 8, wardens: -3 } },
  gift:         { reason: 'you shared food',                deltas: {} },   // to the receiver's faction: GIFT_DELTA
  trade:        { reason: 'you traded fairly with a Scribe', deltas: { scribes: 4 } },
  recruit_accept: { reason: 'you took the Heard\'s word',   deltas: { heard: 25, wardens: -20, scribes: -10 } },
  recruit_refuse: { reason: 'you turned the Heard away',    deltas: { heard: -10, wardens: 1 } },
};
export const GIFT_DELTA = { own: 6, folk: 2 };
// The event for a kill or a wound of a member of faction f (or null).
const ONE = { wardens: 'warden', scribes: 'scribe', heard: 'heard', folk: 'folk' };
export const killEvent = (f) => (ONE[f] ? `kill_${ONE[f]}` : null);
export const hurtEvent = (f) => (ONE[f] ? `hurt_${ONE[f]}` : null);
// The deltas an event carries; for 'gift', to faction `to`.
export function eventDeltas(id, to = null) {
  if (id === 'gift') {
    if (!to || to === 'heard') return {};
    return to === 'folk' ? { folk: GIFT_DELTA.own } : { [to]: GIFT_DELTA.own, folk: GIFT_DELTA.folk };
  }
  const e = EVENTS[id];
  return e ? { ...e.deltas } : {};
}

// ---------- witnesses ----------
// Who a witness tells: a Warden tells the Wardens and the folk, a Scribe the
// Scribes and the folk, the folk tell everyone but the cult, a Cantor only the cult.
export const TELLS = {
  wardens: ['wardens', 'folk'],
  scribes: ['scribes', 'folk'],
  folk: ['folk', 'wardens', 'scribes'],
  heard: ['heard'],
};
export const WITNESS = {
  SIGHT_M: 60,        // seen in the open, by day
  NIGHT_MUL: 0.6,     // at night
  WINK_MUL: 0.5,      // under the Wink's red dark
  FOREST_MUL: 0.6,    // among trees (an approximation: no line of sight yet)
  HEAR_M: 25,         // a fight is heard this far whatever the light
  REPORT_S: 60,       // a witness needs this long to reach safety and tell
};
// How far an act is seen (m). env: { night, wink, forest }
export function sightRadius(env = {}) {
  let r = WITNESS.SIGHT_M;
  if (env.night) r *= WITNESS.NIGHT_MUL;
  if (env.wink) r *= WITNESS.WINK_MUL;
  if (env.forest) r *= WITNESS.FOREST_MUL;
  return Math.max(WITNESS.HEAR_M, r);
}
// The people who see an act at pos: agents [{ uid, id, pos, dead }]; skip: a uid
// (the victim of a kill) or null. Returns [{ uid, faction }].
export function witnessesOf(agents, pos, env = {}, skip = null) {
  const r = env.radius || sightRadius(env), r2 = r * r;
  const out = [];
  if (!Array.isArray(agents) || !pos) return out;
  for (const a of agents) {
    if (!a || a.dead || a.uid === skip || !a.pos) continue;
    const f = factionOf(a.id);
    if (!f) continue;
    const dx = a.pos.x - pos.x, dy = a.pos.y - pos.y, dz = a.pos.z - pos.z;
    if (dx * dx + dy * dy + dz * dz > r2) continue;
    out.push({ uid: a.uid, faction: f });
  }
  return out;
}
// Which factions hear of an act told by these witnesses (a Set).
export function toldBy(witnesses) {
  const s = new Set();
  for (const w of witnesses || []) for (const f of TELLS[w.faction] || []) s.add(f);
  return s;
}
// The deltas that land when the surviving witnesses tell: those of `deltas` whose
// faction is told.
export function landedDeltas(deltas, witnesses) {
  const told = toldBy(witnesses), out = {};
  for (const [f, d] of Object.entries(deltas || {})) if (told.has(f) && d) out[f] = d;
  return out;
}

// The news on its way: acts waiting for their witnesses to reach safety.
// entry: { event, to, witnesses: [{ uid, faction }], left (s) }
export class WitnessQueue {
  constructor() { this.list = []; }
  // Record an act seen by `witnesses`; with none it does not count (returns null).
  add(event, witnesses, opts = {}) {
    if (!witnesses || !witnesses.length || !(EVENTS[event])) return null;
    const e = { event, to: opts.to || null, witnesses: witnesses.map((w) => ({ uid: w.uid, faction: w.faction })), left: opts.delay ?? WITNESS.REPORT_S };
    this.list.push(e);
    return e;
  }
  // Step by dt s. killed(uid) is true for a witness who has been killed (a
  // witness who is no longer in the world got away: still alive). Returns
  // { delivered: [{ event, to, deltas, witnesses }], dropped: [entry] }.
  step(dt, killed = () => false) {
    const delivered = [], dropped = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      e.witnesses = e.witnesses.filter((w) => !killed(w.uid));
      if (!e.witnesses.length) { this.list.splice(i, 1); dropped.push(e); continue; }
      e.left -= Math.max(0, dt || 0);
      if (e.left > 0) continue;
      this.list.splice(i, 1);
      delivered.push({ event: e.event, to: e.to, witnesses: e.witnesses, deltas: landedDeltas(eventDeltas(e.event, e.to), e.witnesses) });
    }
    delivered.reverse();
    return { delivered, dropped };
  }
  toJSON() { return this.list.map((e) => ({ event: e.event, to: e.to, left: +e.left.toFixed(2), witnesses: e.witnesses })); }
  fromJSON(a) {
    this.list = [];
    if (!Array.isArray(a)) return this;
    for (const e of a) {
      if (!e || !EVENTS[e.event] || !Array.isArray(e.witnesses)) continue;
      const ws = e.witnesses.filter((w) => w && TELLS[w.faction]).map((w) => ({ uid: Number.isFinite(+w.uid) ? +w.uid : -1, faction: w.faction }));
      if (!ws.length) continue;
      this.list.push({ event: e.event, to: FACTIONS[e.to] ? e.to : null, witnesses: ws, left: clamp(+e.left || 0, 0, WITNESS.REPORT_S) });
    }
    return this;
  }
}

// ---------- standing ----------
export const DRIFT = {
  PER_DAY: 5,         // points per in-game day back towards 0 (a day is environment.js DAY_HOURS)
  DAY_H: 60.35,       // hours in one of Talveno's solar days (environment.js DAY_HOURS)
  FLOOR: -60,         // at or below this (hunted) it does not drift: murder is remembered
};
export class Standing {
  constructor() { this.reset(); }
  reset() {
    this.v = { wardens: 0, scribes: 0, heard: 0, folk: 0 };
    this.stageSeen = 0;          // the highest Choir stage the cult has noticed (see stageEvents)
    this.wardenGiftDay = -1;     // the in-game day the Wardens last gave you something
    this.joined = false;         // you took the Heard's word
    this.queue = new WitnessQueue();
    this.fp = null;
    this.dirty = false;
    return this;
  }
  get(f) { return this.v[f] || 0; }
  tier(f) { return tierOf(this.get(f)); }
  // Add d to faction f (clamped). Returns the change { faction, from, to, d, tierFrom, tierTo } or null.
  add(f, d) {
    if (!FACTIONS[f] || !Number.isFinite(d) || !d) return null;
    const from = this.get(f), to = clamp(from + d, -100, 100);
    if (to === from) return null;
    this.v[f] = to; this.dirty = true;
    return { faction: f, from, to, d: to - from, tierFrom: tierOf(from), tierTo: tierOf(to) };
  }
  // Apply a deltas object; returns the list of changes.
  applyDeltas(deltas) {
    const out = [];
    for (const f of FACTION_IDS) { const c = this.add(f, deltas && deltas[f]); if (c) out.push(c); }
    return out;
  }
  // Apply an event at once (no witnesses needed: what the faction itself saw or heard).
  apply(event, to = null) { return this.applyDeltas(eventDeltas(event, to)); }
  // Drift back towards 0 over gameHours (in-game hours), except at hunted and below.
  drift(gameHours) {
    const h = Math.max(0, +gameHours || 0);
    if (!h) return;
    const step = (DRIFT.PER_DAY * h) / DRIFT.DAY_H;
    for (const f of FACTION_IDS) {
      const v = this.v[f];
      if (v <= DRIFT.FLOOR || v === 0) continue;
      const nv = v > 0 ? Math.max(0, v - step) : Math.min(0, v + step);
      if (nv !== v) { this.v[f] = nv; this.dirty = true; }
    }
  }
  toJSON() {
    const v = {};
    for (const f of FACTION_IDS) v[f] = +this.v[f].toFixed(3);
    return { v: FACTIONS_VERSION, s: v, stageSeen: this.stageSeen, wardenGiftDay: this.wardenGiftDay, joined: this.joined, queue: this.queue.toJSON() };
  }
  // Defensive: anything missing or bad falls back to the defaults.
  fromJSON(o) {
    const fp = this.fp;
    this.reset(); this.fp = fp;
    if (!o || typeof o !== 'object' || o.v !== FACTIONS_VERSION) return this;
    const s = o.s && typeof o.s === 'object' ? o.s : {};
    for (const f of FACTION_IDS) { const x = +s[f]; this.v[f] = Number.isFinite(x) ? clamp(x, -100, 100) : 0; }
    const st = Math.floor(+o.stageSeen);
    this.stageSeen = Number.isFinite(st) ? clamp(st, 0, 4) : 0;
    const gd = Math.floor(+o.wardenGiftDay);
    this.wardenGiftDay = Number.isFinite(gd) ? gd : -1;
    this.joined = o.joined === true;
    this.queue.fromJSON(o.queue);
    return this;
  }
  static key(fp) { return 'planet-sim-factions-' + fp; }
  load(fp, store = globalThis.localStorage) {
    this.reset(); this.fp = fp;
    if (!store || !fp) return this;
    try { this.fromJSON(JSON.parse(store.getItem(Standing.key(fp)) || 'null')); } catch (e) { this.reset(); this.fp = fp; }
    return this;
  }
  save(store = globalThis.localStorage) {
    if (!store || !this.fp) return false;
    try { store.setItem(Standing.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch (e) { return false; }
  }
}

// The Choir stage events: the cult notices you at The Hum (tier 2) and wants you
// at Heard (tier 3). stageSeen resets when you fall back to Unheard, so a later
// rise counts again. Returns { events, stageSeen }.
export function stageEvents(stageSeen, tier) {
  const events = [];
  let seen = stageSeen | 0;
  if (tier <= 0) return { events, stageSeen: 0 };
  if (tier >= 2 && seen < 2) events.push('stage_hum');
  if (tier >= 3 && seen < 3) events.push('stage_heard');
  return { events, stageSeen: Math.max(seen, Math.min(tier, 3)) };
}

// ---------- Verses ----------
export const LOUD_AUD = 30;    // a Verse this audible (cant.js audibilityDelta) is loud, whatever its kind
// 'loud' (Vulgar, or very audible), 'seal' (a quiet Verse with a Founder Seal:
// SOFT, ANCHOR or WHEN, not Vulgar) or 'plain'.
export function verseClass(comp) {
  if (!comp || !comp.valid) return 'plain';
  if (comp.vulgarity === 'VULGAR' || (comp.audibilityDelta || 0) >= LOUD_AUD) return 'loud';
  const seal = comp.hasSoft || (comp.clauses || []).some((c) => c && (c.vector === 'ANCHOR' || c.link === 'WHEN'));
  return seal ? 'seal' : 'plain';
}
// A Warden who hears a loud Verse within a third of its hearing radius turns on
// you, if armed (all Wardens are) and in Survival; otherwise it keeps its alarm.
export const wardenTurns = ({ cls, dist, radius, armed = true, survival = true }) =>
  cls === 'loud' && armed && survival && dist <= radius / 3;

// ---------- hostility ----------
// What a member of faction f does when it meets you, from your standing tier.
// ctx: { survival, armed (you hold a weapon), loud (a loud Verse lately),
//        armedMember (this member carries a weapon: weaponmath ARMED),
//        joined (you took the Heard's word), choirTier (0..4), refused (you turned
//        this Cantor away) }
// Returns 'attack' | 'warn' | 'flee' | 'refuse' | 'wary' | 'neutral' | 'friendly' | 'recruit'.
// Creative: nobody attacks ('attack' becomes 'warn').
export function hostility(f, tier, ctx = {}) {
  const surv = ctx.survival !== false;
  const r = decide(f, tier, ctx);
  return r === 'attack' && !surv ? 'warn' : r;
}
function decide(f, tier, ctx) {
  const rank = TIER_RANK[tier] ?? 3;
  if (f === 'wardens') {
    if (rank <= 0) return 'attack';
    // they turn on those who have sworn to the cult (and are out of favour)
    if (ctx.joined && rank <= 2) return 'attack';
    if (rank === 1) return 'warn';
    if (rank === 2) return ctx.loud ? 'warn' : 'refuse';
    // neutral or better: never against an unarmed, quiet, non-Heard player; a
    // loud Gloam user is warned off (wardenTurns decides the fight itself)
    if (ctx.loud && rank === 3) return 'warn';
    return rank >= 4 ? 'friendly' : 'neutral';
  }
  if (f === 'scribes') {
    if (rank <= 0) return 'flee';            // scholars: they run and tell
    if (rank <= 2) return 'refuse';
    return rank >= 4 ? 'friendly' : 'neutral';
  }
  if (f === 'folk') {
    if (rank <= 0) return ctx.armedMember ? 'attack' : 'flee';
    if (rank === 1) return 'refuse';
    if (rank === 2) return 'wary';
    return rank >= 4 ? 'friendly' : 'neutral';
  }
  if (f === 'heard') {
    if (rank <= 1 || ctx.refused) return 'attack';
    if (ctx.joined || rank >= 4) return 'friendly';
    if ((ctx.choirTier || 0) >= 2) return 'recruit';
    return 'neutral';
  }
  return 'neutral';
}

// ---------- recruitment: one exchange with a Cantor ----------
export const RECRUIT = {
  NOTICE_M: 70,       // a Cantor within this, at The Hum or above, comes to you
  OFFER_M: 4.5,       // it stops and speaks its offer this close (creaturemind 'drawn' stops at 4 m)
  WALK_AWAY_M: 12,    // further than this from where it spoke: a refusal
  WAIT_S: 30,         // or this long without an answer
  TURN_S: 6,          // a refusal turns to hostility after this
  MIN_TIER: 2,        // The Hum
};
export const newRecruit = () => ({ phase: 'idle', t: 0 });
// Step one Cantor's recruitment. io: { dt, dist (m to you), tier (Choir stage),
// attacked (you struck it), accept (you pressed E on its offer), joined (you
// already took the word), hostileTier (your standing with the cult is hostile or worse) }
// Returns { phase, event } with event 'approach' | 'offer' | 'accept' | 'refuse' | 'hostile' | null.
export function stepRecruit(r, io = {}) {
  const dt = Math.max(0, io.dt || 0);
  r.t += dt;
  const go = (phase, event) => { r.phase = phase; r.t = 0; return { phase, event }; };
  if (r.phase === 'hostile' || r.phase === 'done') return { phase: r.phase, event: null };
  if (io.attacked) return go('hostile', 'hostile');
  switch (r.phase) {
    case 'idle':
      if (io.hostileTier) return go('hostile', 'hostile');
      if (io.joined) return go('done', null);
      if ((io.tier || 0) >= RECRUIT.MIN_TIER && io.dist <= RECRUIT.NOTICE_M) return go('approach', 'approach');
      return { phase: 'idle', event: null };
    case 'approach':
      if ((io.tier || 0) < RECRUIT.MIN_TIER && io.dist > RECRUIT.OFFER_M * 3) return go('idle', null);
      if (io.dist <= RECRUIT.OFFER_M) { r.at = io.dist; return go('offer', 'offer'); }
      return { phase: 'approach', event: null };
    case 'offer':
      if (io.accept) return go('done', 'accept');
      if (io.dist > RECRUIT.WALK_AWAY_M || r.t > RECRUIT.WAIT_S) return go('refused', 'refuse');
      return { phase: 'offer', event: null };
    case 'refused':
      if (r.t >= RECRUIT.TURN_S) return go('hostile', 'hostile');
      return { phase: 'refused', event: null };
    default:
      return { phase: r.phase, event: null };
  }
}

// ---------- the cult's numbers ----------
// How often a Cantor comes (chance per check, one check every CULT.CHECK_S) and
// how many at most stay near you. None while Unheard or off the Watched side.
export const CULT = {
  CHECK_S: 20,
  CHANCE: [0, 0.02, 0.06, 0.12, 0.2],   // by Choir stage tier, at night
  DAY_MUL: 0.25, WINK_MUL: 3,
  CAP: [0, 1, 2, 3, 3],
  WATCHED_MIN: 0.5,                      // heard.js watchedShare: the Watched side
  CAST_M: 24, CAST_CD: [6, 10],         // a hostile Cantor's Verse: range (m), cooldown (s)
  KEEP_M: [7, 20],                       // the distance it keeps when fighting
  HEARD_NEAR_M: 30, HEARD_SHOVE: 3, HEARD_KINDLE: 4,   // what its Verse adds to your Heard meter when you are near
  HORROR_DRAW_M: 70,                     // horrors within this walk to its Verse
  SHOVE_MS: 6, SHOVE_HP: [3, 6],         // the shove: m/s and Health
};
export function cantorChance({ tier = 0, night = false, wink = false, watched = 1 } = {}) {
  if (tier <= 0 || watched < CULT.WATCHED_MIN) return 0;
  let p = CULT.CHANCE[clamp(tier, 0, 4)] * (night ? 1 : CULT.DAY_MUL);
  if (wink) p *= CULT.WINK_MUL;
  return clamp(p, 0, 0.9);
}
export const cantorCap = (tier) => CULT.CAP[clamp(tier | 0, 0, 4)];

// ---------- talking ----------
// The line key for a person: by faction, tier, time of day and your Choir stage.
// mood: hostility() result. Returns a key of the text table (factions.text.js LINES[f]).
export function lineKey({ faction, tier, mood, night = false, stage = 0, seed = 0 }) {
  if (mood === 'attack' || tier === 'hunted') return 'hunted';
  if (mood === 'warn' || tier === 'hostile') return 'warn';
  if (mood === 'refuse' || mood === 'flee') return 'refuse';
  if (faction === 'heard') return mood === 'friendly' ? 'sworn' : stage >= 2 ? 'heard' : 'day';
  if (tier === 'wary') return 'wary';
  if (stage >= 2 && (seed & 1)) return 'heard';
  if (tier === 'sworn') return 'sworn';
  if (tier === 'trusted') return 'trusted';
  return night ? 'night' : 'day';
}
// One line from table[faction][key] (falls back to 'day'), chosen by seed.
export function pickLine(table, faction, key, seed = 0) {
  const t = table && table[faction];
  if (!t) return '';
  const list = (t[key] && t[key].length ? t[key] : t.day) || [];
  if (!list.length) return '';
  return list[Math.abs(seed | 0) % list.length];
}
// The in-game day for a game clock in hours (weatherhook weatherState().clock).
export const dayIndex = (clockH, dayH = DRIFT.DAY_H) => (Number.isFinite(clockH) ? Math.floor(clockH / dayH) : 0);

// ---------- the words people give ----------
// The forbidden words of the Unnamed (cant.js LEXICON, voice UNNAMED): what a
// Cantor offers and what a scrap on one's body teaches.
export const FORBIDDEN = ['FLESH', 'DREAD', 'BEAST', 'HOLLOW'];
// The first forbidden word you lack (has(word) -> bool), or null.
export const forbiddenWord = (has) => FORBIDDEN.find((w) => !has(w)) || null;
// Scribes teach the Cant's ordinary words, never the forbidden ones. words: the
// lexicon's words in order; has: what you know; seed picks among the lacking.
export function scribeWord(words, has, forbidden = FORBIDDEN, seed = 0) {
  const lack = (words || []).filter((w) => !forbidden.includes(w) && !has(w));
  if (!lack.length) return null;
  return lack[Math.abs(seed | 0) % lack.length];
}
export const TRADE = { FOOD_KG: 0.5, ORE_KG: 0.5, OFFER_S: 12 };
// What you could pay a Scribe with from the pack items { id: { kind, kg } }:
// ore or worked metal first, else food. Returns { id, kg } or null.
export function tradePayment(items) {
  let food = null;
  for (const [id, it] of Object.entries(items || {})) {
    if (!it || !(it.kg > 0)) continue;
    if ((it.kind === 'ore' || it.kind === 'metal') && it.kg >= TRADE.ORE_KG - 1e-9) return { id, kg: TRADE.ORE_KG };
    if (!food && it.kind === 'food' && it.kg >= TRADE.FOOD_KG - 1e-9) food = { id, kg: TRADE.FOOD_KG };
  }
  return food;
}
export const foodToGive = (items) => {
  for (const [id, it] of Object.entries(items || {})) if (it && it.kind === 'food' && it.kg >= TRADE.FOOD_KG - 1e-9) return { id, kg: TRADE.FOOD_KG };
  return null;
};


// ---------- who comes to whose aid (weapons.js callForHelp: W.sidesWith) ----------
// A person struck cries out; those who hear it come only if they side with them:
// their own faction, and the Wardens for the folk and the Scribes. Nobody but the
// cult comes for a Cantor; the cult comes for no one else.
export function sidesWith(helperFaction, victimFaction) {
  if (!helperFaction || !victimFaction) return false;
  if (helperFaction === victimFaction) return true;
  if (helperFaction === 'heard' || victimFaction === 'heard') return false;
  if (helperFaction === 'wardens') return true;
  return helperFaction === 'folk' && victimFaction === 'scribes';
}

// ---------- the Wardens' Founder Seal on your voice ----------
export const BIND = {
  S: 25,              // s your voice stays bound
  RANGE_M: 14,        // a Warden binds you from this close
  CD_S: 70,           // and not again (that Warden) for this long
  MIN_FIGHT_S: 3,     // after this long in the fight
};
// Should this Warden speak the Seal now? w: { fighting (s it has been hostile), dist, lastBind (s ago, Infinity if never) }
export const shouldBind = ({ fighting = 0, dist = Infinity, lastBind = Infinity, boundLeft = 0 }) =>
  boundLeft <= 0 && fighting >= BIND.MIN_FIGHT_S && dist <= BIND.RANGE_M && lastBind >= BIND.CD_S;

// ---------- what a Cantor speaks at you ----------
// 'kindle' when you stand on something that burns and are not too near it to
// catch it itself, else 'shove'. Returns { verse, ok } with ok false while it
// cools down or you are out of range.
export function cantorVerse({ dist = Infinity, cooldown = 0, fuelUnderYou = false, seed = 0 }) {
  if (cooldown > 0 || dist > CULT.CAST_M || dist < 2) return { verse: null, ok: false };
  const kindle = fuelUnderYou && dist > 5 && (Math.abs(seed | 0) % 3) === 0;
  return { verse: kindle ? 'kindle' : 'shove', ok: true };
}
export const cantorCooldown = (u = 0.5) => CULT.CAST_CD[0] + clamp(u, 0, 1) * (CULT.CAST_CD[1] - CULT.CAST_CD[0]);

// ---------- what the Wardens give, once a day ----------
// Arrows if you carry a bow, else a trail ration (pack items, as the cache gives).
export function wardenGift(ownsBow) {
  return ownsBow
    ? { id: 'arrows', name: 'Arrows (flint)', kind: 'ammo', kg: 0.18, words: 'six flint arrows' }
    : { id: 'trail ration', name: 'Trail ration', kind: 'food', kg: 0.5, words: 'a trail ration' };
}
// One trade per Scribe per in-game day: days is a Map uid -> day.
export const canTradeToday = (days, uid, day) => !(days && days.get(uid) === day);
