// CREATURES step 3: creatures that react to you. Each creature keeps a small
// mind: how aware it is of you (unaware -> curious -> alert -> react, fading
// back over time), where it last noticed you, what it fears, and what it is
// doing about it (stare, slip away, bolt, shadow you, test you, attack,
// greet, back off, guard its ground, be drawn to your noise...). Senses come
// from creaturesense.js. Pure: no three.js, no browser (tests/creatures3.test.mjs);
// creatures.js asks it for a behaviour each frame, creaturehunt.js feeds it the
// world and applies bites, kills and carcasses. CREATURES.md has the design.
//
// Cost: each creature "thinks" (senses, awareness, choice) about 4 times a
// second, staggered; between thinks it only turns its cached choice into a
// steering behaviour. Kinds and ids are those of creaturemath.js.

import { CREATURE_SPECS, chooseBehavior } from './creaturemath.js';
import { senseProfile, perceive, inFov, hearRadius, ambientDb } from './creaturesense.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const copy = (p) => ({ x: p.x, y: p.y, z: p.z });

// ---------- awareness ----------
// Thresholds on the awareness level (0..1). It rises by what the senses report
// (x the kind's gain, per second) and falls by DECAY per second when nothing is
// noticed (from full to nothing in ~20 s); a state is left HYST below its threshold.
export const AWARE = { CURIOUS: 0.15, ALERT: 0.45, REACT: 0.8, DECAY: 0.05, HYST: 0.08, MEMORY_S: 30, THINK_S: 0.25 };
export const STATES = ['unaware', 'curious', 'alert', 'react'];
const LEVEL = { unaware: 0, curious: AWARE.CURIOUS, alert: AWARE.ALERT, react: AWARE.REACT };

export function newMind(now = 0) {
  return { aw: 0, state: 'unaware', mode: '', lastKnown: null, lastT: -1e9, threat: null, fearUntil: 0,
    modeUntil: 0, next: now + Math.random() * AWARE.THINK_S, t: now, home: null, callAt: 0, biteAt: 0,
    tests: 0, phase: '', hit: 0, packN: 1, target: null, forced: '', forcedUntil: 0 };
}
// Step the awareness by stimulus s (already x gain) over dt s. Returns the new state.
export function stepAwareness(m, s, dt) {
  if (s > 0.05) m.aw = clamp(m.aw + s * dt, 0, 1);
  else m.aw = clamp(m.aw - AWARE.DECAY * dt, 0, 1);
  const up = m.aw >= AWARE.REACT ? 'react' : m.aw >= AWARE.ALERT ? 'alert' : m.aw >= AWARE.CURIOUS ? 'curious' : 'unaware';
  if (STATES.indexOf(up) >= STATES.indexOf(m.state)) m.state = up;
  else if (m.aw < LEVEL[m.state] - AWARE.HYST) m.state = up;   // fall back with a little hysteresis
  return m.state;
}

// ---------- hunting ----------
// Who can be hurt by a thrown stone or a boulder, and what a carcass gives.
// liveKg: adult live weight (a red deer stag 90-190 kg, Scottish hill stags
// ~100-120; grey wolves 30-50 kg; common raven ~1.2 kg; a river trout ~1 kg).
// killJ: impact energy (J) that kills outright: blunt impacts, our game figure
// (a fist stone at 20 m/s carries ~140 J; a rolling 0.8 m granite boulder at
// 3 m/s ~3 kJ). Small game falls to one good stone; a stag takes a boulder or
// many stones (a wounded animal limps and slows). meat: edible share of live
// weight (venison yields ~35-40 % of live weight as boned meat; fish ~50 %).
// hideKg: a fresh hide, ~6 % of live weight for deer.
export const HUNT = {
  stag:  { liveKg: 120, killJ: 1400, meat: 0.35, hideKg: 7, small: false },
  wolf:  { liveKg: 40, killJ: 700, meat: 0.33, hideKg: 2.5, small: false },
  raven: { liveKg: 1.2, killJ: 25, meat: 0.35, hideKg: 0, small: true },
  trout: { liveKg: 1.0, killJ: 15, meat: 0.55, hideKg: 0, small: true },
};
export const huntable = (id) => !!HUNT[id];
// Fraction of a creature's life taken by an impact of a body of m kg at v m/s.
export function impactHarm(id, m, v) {
  const h = HUNT[id];
  if (!h) return 0;
  return clamp((0.5 * m * v * v) / h.killJ, 0, 1);
}
// What the carcass of a creature at this scale holds: { meatKg, hideKg }.
export function carcassYield(id, scale = 1) {
  const h = HUNT[id];
  if (!h) return { meatKg: 0, hideKg: 0 };
  const m = h.liveKg * scale * scale * scale;
  return { meatKg: +(m * h.meat).toFixed(2), hideKg: +(h.hideKg * scale * scale).toFixed(2) };
}
// Butchering, one job per E: a knife cuts fast and takes the hide; a stone axe
// works, slower; bare hands tear a little meat off slowly and cannot skin.
// Real field dressing, skinning and quartering of a deer takes an experienced
// hunter ~45-90 min with a good knife: compressed here (as crafting is).
export const BUTCHER = {
  knife: { s: 30, yield: 1, hide: true, label: 'stone knife' },
  axe:   { s: 45, yield: 0.9, hide: true, label: 'stone axe' },
  hands: { s: 120, yield: 0.6, hide: false, label: 'bare hands' },
  JOB_KG: 8,          // meat taken per job (a deer's haunch is ~10-15 kg)
  REACH: 2.8,         // m from your feet
};
export const butcherTool = (owns) => (owns('stone_knife') ? 'knife' : (owns('stone_axe') || owns('axe')) ? 'axe' : 'hands');
// One job on carcass c ({ meat, hide, small }): what it takes and how long.
export function butcherJob(c, toolKey) {
  const t = BUTCHER[toolKey] || BUTCHER.hands;
  const small = !!c.small;
  const meatKg = Math.min(c.meat, small ? c.meat : BUTCHER.JOB_KG);
  const hideKg = t.hide && c.hide > 0 ? c.hide : 0;
  return { seconds: small ? t.s * 0.25 : t.s, meatKg: +(meatKg * t.yield).toFixed(3), takesMeat: meatKg, hideKg, noHide: !t.hide && c.hide > 0 };
}
// Meat keeps fresh ~1 day at 15 C, then spoils over ~2 more; the rate doubles
// for every 10 C warmer (Q10 ~2 for spoilage bacteria) and stops below freezing.
export const SPOIL = { FRESH_H: 24, GONE_H: 48, Q10: 2, REF_C: 15 };
// Spoilage "hours at 15 C" for gameHours spent at tempC.
export const spoilHours = (gameHours, tempC) => (tempC <= -2 ? 0 : Math.max(0, gameHours) * Math.pow(SPOIL.Q10, (tempC - SPOIL.REF_C) / 10));
// The share of the meat still good after `age` spoil-hours.
export const freshShare = (age) => (age <= SPOIL.FRESH_H ? 1 : clamp(1 - (age - SPOIL.FRESH_H) / SPOIL.GONE_H, 0, 1));
// Raw meat: 8 % of portions upset the gut (wild game carries E. coli,
// Salmonella, Toxoplasma; our figure): -5 Health and +12 Fatigue.
export const RAW_MEAT = { CHANCE: 0.08, HEALTH: 5, FATIGUE: 12 };

// ---------- wolves ----------
// Wolf attacks on people are rare; most recorded ones involved rabies, wolves
// used to people, or provocation (Linnell et al. 2002, "The fear of wolves",
// NINA). Ours are the dark-fantasy wolves of a hostile moon: shy by day, bolder
// at night and under the Wink, in packs, and against a weak person alone; they
// fear fire and break off when struck.
export const WOLF = {
  FIRE_R: 12,          // m: they will not come this close to a lit fire pit
  WILDFIRE_R: 20,      // m from a burning cell
  LIGHT_R: 8,          // m: nor this close to a carried light at night
  BITE_M: 2.2,         // m from your eye (1.7 m up): a wolf at your legs
  BITE_CD: 2.5, BITE_HP: [9, 15], RETREAT_S: 4,
  FOLLOW: [22, 38],    // m: the distance they shadow you at
  TEST_IN: 7,          // m: a bluff charge stops this close
  FEAR_HIT_S: 20,      // s: struck by a stone, it runs
  HOWL_CD: 90,
};
// How bold a wolf is now (0..~1.3): > 0.3 shadows you, > 0.55 tests you,
// > 0.85 with you weak (and in Survival) attacks.
export function wolfBoldness(c) {
  let b = c.night ? 0.55 : 0.2;
  if (c.wink) b += 0.3;
  b += 0.1 * Math.max(0, (c.packN || 1) - 1);
  if (c.weak) b += 0.3;
  if (c.sheltered) b -= 0.15; else b += 0.05;
  if (c.lit) b -= 0.2;
  if (c.company) b -= 0.2;                 // you are not alone: people beside you
  b += 0.05 * Math.min(4, c.tests || 0);
  return clamp(b, 0, 1.4);
}

// ---------- the behaviours ----------
const clipOf = (spec, kind) => (spec.kind === 'air' ? (kind === 'run' ? 'Fly' : 'Glide') : spec.kind === 'water' ? 'Swim' : kind === 'run' ? 'Run' : kind === 'walk' ? 'Walk' : 'Idle');
const B = {
  face: (spec, t) => ({ state: 'stare', speed: 0, turnBias: 0, clip: clipOf(spec, 'idle'), steer: true, target: t }),
  go: (spec, t, sp, kind, state = 'approach') => ({ state, speed: sp, turnBias: 0, clip: clipOf(spec, kind), steer: true, target: t }),
  away: (spec, t, sp, kind) => ({ state: 'flee', speed: sp, turnBias: 0, clip: clipOf(spec, kind), steer: true, target: t }),
  circle: (spec, t, sp) => ({ state: 'circle', speed: sp, turnBias: 0, clip: clipOf(spec, 'walk'), steer: true, target: t }),
  still: (spec, state) => ({ state, speed: 0, turnBias: 0, clip: clipOf(spec, 'idle') }),
};

// ---------- the minds ----------
export class CreatureMinds {
  constructor() {
    this.ctx = null;
    this.alertFns = [];        // onCreatureAlert(fn)
    this.onCall = null;        // (id, distM) => void: an alarm call, a howl
    this.onBite = null;        // (agent, hp) => void
    this.onKill = null;        // (agent, info) => void
    this.lastAlert = null;
    this.stats = { thinks: 0, ms: 0 };
    this._ravenCallAt = -1e9;
  }
  // fn(ev): ev = { agent, from, to, cause, dist, player, reaction }; it may change
  // ev.reaction (a mode name, or null for the default behaviour). Returns an unsubscribe.
  onCreatureAlert(fn) {
    if (typeof fn !== 'function') return () => {};
    this.alertFns.push(fn);
    return () => { this.alertFns = this.alertFns.filter((f) => f !== fn); };
  }
  mind(a) { return a.mind || (a.mind = newMind(this.ctx ? this.ctx.now : 0)); }

  // ctx (each frame): { now, dt, player {x,y,z}, U, agents, light, vis, moving, running,
  //   vel {x,y,z} (player m/s), noiseDb, ambient, wind {x,y,z}, windSpeed, rain, lit, litRange,
  //   fires [{x,y,z,r}], night, wink, sunDot, choirTier, survival, weak, sheltered, company,
  //   threwAt (s, last throw), attractors [{x,y,z,kind}], impacts [{x,y,z,db}] }
  beginFrame(ctx) {
    this.ctx = ctx;
    if (ctx.impacts && ctx.impacts.length) this._impacts(ctx);
  }

  // A behaviour for agent a this frame, or null (creatures.js then uses chooseBehavior).
  // f: { dist, lookingAt, nearFireDist, dt }
  behavior(a, f) {
    const c = this.ctx;
    if (!c || a.dead) return null;
    const m = this.mind(a);
    if (c.now >= m.next) {
      const t0 = c.perf ? c.perf() : 0;
      this._think(a, m, f, c.now - m.t);
      m.t = c.now; m.next = c.now + AWARE.THINK_S * (0.85 + 0.3 * Math.random());
      this.stats.thinks++;
      if (c.perf) this.stats.ms += c.perf() - t0;
    }
    return this._act(a, m, f);
  }

  // ---------- think: sense, update awareness, choose a mode ----------
  _think(a, m, f, dtThink) {
    const c = this.ctx, spec = a.spec || CREATURE_SPECS[a.id];
    if (!spec) return;
    if (!m.home) m.home = copy(a.pos);
    const dt = clamp(dtThink || AWARE.THINK_S, 0, 1);
    const prof = senseProfile(a.id);
    const P = c.player, dist = f.dist;
    const dx = P.x - a.pos.x, dy = P.y - a.pos.y, dz = P.z - a.pos.z;
    const U = c.U || { x: a.pos.x / (Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1), y: 0, z: 0 };
    // the Choir's ear: horrors hear (and see light) better the more the Choir listens
    const tier = c.choirTier || 0;
    const horror = spec.kind === 'horror';
    // scent: the cosine between "player -> creature" and the wind's travel
    const ws = c.windSpeed || 0;
    const windCos = ws > 0.01 && dist > 0.1 ? -(dx * c.wind.x + dy * c.wind.y + dz * c.wind.z) / (dist * ws) : 0;
    const per = perceive(prof, {
      dist, fovOk: a.H ? inFov(a.H, U, dx, dy, dz, prof.fov) : true,
      light: c.light, vis: c.vis, moving: c.moving, lit: c.lit, litRange: (c.litRange || 140) * (horror ? 1 + 0.5 * tier : 1),
      noiseDb: c.noiseDb, ambient: c.ambient, earBonus: horror ? 6 * tier : 0,
      windCos, windSpeed: ws, rain: c.rain,
    });
    m.per = per;
    const prev = m.state;
    stepAwareness(m, per.total * prof.gain, dt);
    if (per.total > 0.05) { m.lastKnown = copy(P); m.lastT = c.now; }
    if (m.lastKnown && c.now - m.lastT > AWARE.MEMORY_S) m.lastKnown = null;
    const mode0 = m.mode;
    const fn = this[`_k_${spec.kind}`];
    // a reaction chosen by an onCreatureAlert handler holds for a while
    if (m.forcedUntil > c.now) m.mode = m.forced;
    else m.mode = fn ? fn.call(this, a, m, f, per, spec) : '';
    if (a.id === 'stag') this._stagHerd(a, m);
    // the hook: a creature becoming alert, or reacting
    const rose = STATES.indexOf(m.state) > STATES.indexOf(prev) && STATES.indexOf(m.state) >= 2;
    if (rose || (m.mode !== mode0 && m.mode && (m.mode === 'flee' || m.mode === 'attack' || m.mode === 'backoff' || m.mode === 'threaten'))) {
      this._alert(a, m, prev, per.cause || 'sense', dist);
    }
  }

  _alert(a, m, from, cause, dist) {
    const ev = { agent: a, from, to: m.state, cause, dist, player: copy(this.ctx.player), reaction: m.mode };
    for (const fn of this.alertFns) { try { fn(ev); } catch (e) { /* a handler failed */ } }
    if (ev.reaction !== m.mode) { m.mode = ev.reaction || ''; m.forced = m.mode; m.forcedUntil = this.ctx.now + 8; }
    this.lastAlert = ev;
  }

  _fearOf(m, from, s) {
    const c = this.ctx;
    m.threat = copy(from); m.fearUntil = Math.max(m.fearUntil, c.now + s);
  }

  // wildlife on land: the stag (and any other land animal but the wolf)
  _k_land(a, m, f, per, spec) {
    if (a.id === 'wolf') return this._wolf(a, m, f, per, spec);
    const c = this.ctx;
    if (c.now < m.fearUntil) return 'flee';
    // deer bolt at a whiff of a person (they trust their nose above all)
    if (per.smell > 0.3 || m.state === 'react') { this._fearOf(m, m.lastKnown || c.player, 10 + 6 * Math.random()); return 'flee'; }
    if (m.state === 'alert') return f.dist < 45 ? 'slip' : 'stare';
    if (m.state === 'curious') return 'stare';
    return '';
  }
  _stagHerd(a, m) {
    if (m.mode !== 'flee' || m._herded === m.fearUntil) return;
    m._herded = m.fearUntil;
    // the alarm (a bark, the white tail flagged) sends the herd after it
    for (const o of this.ctx.agents || []) {
      if (o === a || o.dead || o.id !== a.id || d3(o.pos, a.pos) > 60) continue;
      const om = this.mind(o);
      if (this.ctx.now < om.fearUntil) continue;
      om.aw = 1; om.state = 'react'; om.mode = 'flee'; om._herded = 0;
      this._fearOf(om, m.threat || this.ctx.player, 8 + 6 * Math.random());
      om._herded = om.fearUntil;
    }
  }

  _wolf(a, m, f, per, spec) {
    const c = this.ctx;
    // fire: they will not come near a fire (or a carried light at night)
    const fire = this._fireNear(a.pos);
    if (fire) { m.threat = copy(fire); return 'fire'; }
    if (c.now < m.fearUntil) return 'flee';
    let packN = 1;
    for (const o of c.agents || []) if (o !== a && !o.dead && o.id === 'wolf' && d3(o.pos, a.pos) < 70) packN++;
    m.packN = packN;
    const bold = wolfBoldness({ night: c.night, wink: c.wink, packN, weak: c.weak && c.survival, sheltered: c.sheltered, lit: c.lit && c.night, tests: m.tests, company: c.company });
    m.bold = bold;
    const playerInFire = this._fireNear(c.player, 2);
    if (m.state === 'react' || m.state === 'alert') {
      // a howl when the pack takes up the trail at night
      if (c.night && packN >= 2 && c.now - (this._howlAt || -1e9) > WOLF.HOWL_CD && m.mode !== 'follow' && m.mode !== 'test' && m.mode !== 'attack') {
        this._howlAt = c.now; if (this.onCall) this.onCall('wolf', f.dist);
      }
      if (m.mode === 'retreat' && c.now < m.modeUntil) return 'retreat';
      if (bold >= 0.85 && c.weak && c.survival && !playerInFire && !(c.lit && c.night && f.dist > WOLF.LIGHT_R)) return 'attack';
      if (bold >= 0.55 && !playerInFire) return 'test';
      if (bold >= 0.3) return 'follow';
      return f.dist < 40 ? 'slip' : 'stare';
    }
    if (m.state === 'curious') return 'stare';
    // at night they find carcasses
    if (c.night) { const at = this._attractor(a.pos, 140, 'carcass'); if (at) { m.target = at; return 'feed'; } }
    return '';
  }

  _k_air(a, m, f, per, spec) {
    const c = this.ctx;
    if (c.now < m.fearUntil) return 'flee';
    // a sentinel: it caws when it sees you, and the woods take note
    if (per.see > 0.25 && m.state !== 'unaware' && c.now >= m.callAt) {
      m.callAt = c.now + 25 + 15 * Math.random();
      if (c.now - this._ravenCallAt > 8) {
        this._ravenCallAt = c.now;
        if (this.onCall) this.onCall('raven', f.dist);
        this._warn(a, 90, 0.5);
      }
      m.target = c.player; m.modeUntil = c.now + 15;
      return 'over';
    }
    if (m.mode === 'over' && m.target === c.player && c.now < m.modeUntil) return 'over';
    // ravens gather over a carcass or a collapse pile
    const at = this._attractor(a.pos, 260);
    if (at) { m.target = at; return 'over'; }
    return '';
  }
  // Raise the awareness of nearby wildlife and people (a raven's alarm call).
  _warn(src, r, amt) {
    for (const o of this.ctx.agents || []) {
      if (o === src || o.dead || d3(o.pos, src.pos) > r) continue;
      const k = (o.spec || CREATURE_SPECS[o.id] || {}).kind;
      if (k === 'horror') continue;
      const om = this.mind(o);
      om.aw = Math.max(om.aw, amt); om.lastKnown = copy(this.ctx.player); om.lastT = this.ctx.now;
      om.next = Math.min(om.next, this.ctx.now + 0.1);
    }
  }

  _k_water(a, m, f, per, spec) {
    const c = this.ctx;
    if (c.now < m.fearUntil) return 'flee';
    // footfalls carry through the bank; a shadow over the water sends them darting
    const near = c.running ? 11 : c.moving ? 6 : (c.light > 0.4 ? 3.5 : 1.5);
    if (f.dist < near) { this._fearOf(m, c.player, 4 + 3 * Math.random()); return 'flee'; }
    return '';
  }

  _k_npc(a, m, f, per, spec) {
    const c = this.ctx;
    if (c.now < m.fearUntil) return 'backoff';
    // an aggressive posture: sprinting at them, stones thrown near them lately
    const toward = f.dist > 0.1 && c.vel ? ((a.pos.x - c.player.x) * c.vel.x + (a.pos.y - c.player.y) * c.vel.y + (a.pos.z - c.player.z) * c.vel.z) / f.dist : 0;
    const charging = c.running && toward > 3 && f.dist < 25;
    const stones = c.threwAt !== undefined && c.now - c.threwAt < 10 && f.dist < 35;
    if ((charging || stones) && m.state !== 'unaware') { this._fearOf(m, c.player, 10); return 'backoff'; }
    if (m.state === 'alert' || m.state === 'react') return f.dist < 22 ? 'greet' : 'stare';
    if (m.state === 'curious' && f.dist < 40) return 'stare';
    return '';
  }

  _k_monster(a, m, f, per, spec) {
    const c = this.ctx;
    const shy = a.id === 'goblin' || a.id === 'giant_spider';
    if (c.now < m.fearUntil) return shy ? 'flee' : 'threaten';
    if (shy && f.nearFireDist < 11) return '';                    // creaturemath: they shy from fire
    const inTerritory = m.home && d3(c.player, m.home) < 30;
    if ((m.state === 'alert' || m.state === 'react') && inTerritory) return 'threaten';
    if (m.state !== 'unaware') return 'stare';
    if (m.home && d3(a.pos, m.home) > 45) return 'home';
    return '';
  }

  _k_horror(a, m, f, per, spec) {
    const c = this.ctx;
    if (a.id === 'choir_stalker') {
      if ((c.sunDot || 0) > 0.22) return '';                       // creaturemath: it flees the sun
      if (f.lookingAt && f.dist < 45) return 'freeze';             // the rule stays: it freezes when watched
    }
    const tier = c.choirTier || 0;
    if (tier <= 0) return '';
    if (c.lit && f.dist < 40 * tier) { m.lastKnown = copy(c.player); m.lastT = c.now; return 'drawn'; }
    if (m.state !== 'unaware' && m.lastKnown) return 'drawn';
    return '';
  }

  // ---------- other stimuli: being struck, impacts nearby ----------
  // A creature struck by a body: harm (huntable kinds), fear, the hook. Returns the harm dealt.
  hit(a, info = {}) {
    if (!a || a.dead) return 0;
    const c = this.ctx || { now: 0, player: info.from || a.pos };
    const m = this.mind(a);
    const spec = a.spec || CREATURE_SPECS[a.id] || {};
    const harm = impactHarm(a.id, info.m || 0.7, info.v || 0);
    if (a.hp === undefined) a.hp = 1;
    a.hp = Math.max(0, a.hp - harm);
    const prevState = m.state;
    m.hit++; m.aw = 1; m.state = 'react';
    const from = info.from || c.player;
    m.lastKnown = copy(from); m.lastT = c.now;
    if (huntable(a.id) && a.hp <= 0) {
      a.dead = true; m.mode = 'dead';
      if (this.onKill) this.onKill(a, info);
      return harm;
    }
    if (spec.kind === 'npc') { this._fearOf(m, from, 12); m.mode = 'backoff'; }
    else if (spec.kind === 'monster') { this._fearOf(m, from, 10); m.mode = (a.id === 'goblin' || a.id === 'giant_spider') ? 'flee' : 'threaten'; }
    else if (spec.kind === 'horror') { m.mode = 'drawn'; }
    else {
      this._fearOf(m, from, a.id === 'wolf' ? WOLF.FEAR_HIT_S : 14);
      m.mode = 'flee'; m.tests = 0;
      if (a.id === 'wolf') {
        // the pack breaks off too
        for (const o of (this.ctx && this.ctx.agents) || []) if (o !== a && !o.dead && o.id === 'wolf' && d3(o.pos, a.pos) < 40) this._fearOf(this.mind(o), from, 8);
      }
    }
    if (this.ctx) this._alert(a, m, prevState, 'struck', d3(a.pos, from));
    return harm;
  }
  // Impacts (a thrown stone landing, a boulder rolling): startle what hears them.
  _impacts(c) {
    for (const a of c.agents || []) {
      if (a.dead) continue;
      const spec = a.spec || CREATURE_SPECS[a.id];
      if (!spec || spec.kind === 'horror') continue;
      const prof = senseProfile(a.id);
      for (const im of c.impacts) {
        const d = d3(a.pos, im);
        const r = hearRadius(im.db, prof.ear, c.ambient || ambientDb());
        if (d > r) continue;
        const s = 1 - d / r;
        const m = this.mind(a);
        m.aw = clamp(m.aw + 0.6 * s, 0, 1);
        m.next = Math.min(m.next, c.now + 0.05);
        if (spec.kind === 'npc') { if (d < 12) this._fearOf(m, c.player, 8); continue; }
        if (spec.kind === 'monster') continue;
        // wildlife bolt away from where it landed (a stone thrown past a deer moves it on)
        if (s > 0.4 || d < 5) this._fearOf(m, im, a.id === 'wolf' ? 6 : 8);
      }
    }
  }

  _fireNear(p, pad = 0) {
    const c = this.ctx;
    for (const fz of c.fires || []) {
      const r = fz.r + pad;
      if (Math.abs(fz.x - p.x) > r || Math.abs(fz.y - p.y) > r || Math.abs(fz.z - p.z) > r) continue;
      if (d3(fz, p) < r) return fz;
    }
    // a light carried at night keeps them off
    if (pad === 0 && c.lit && c.night && d3(c.player, p) < WOLF.LIGHT_R) return c.player;
    return null;
  }
  _attractor(p, r, kind) {
    let best = null, bd = r;
    for (const at of this.ctx.attractors || []) {
      if (kind && at.kind !== kind) continue;
      const d = d3(at, p);
      if (d < bd) { bd = d; best = at; }
    }
    return best;
  }

  // ---------- act: the cached mode as a steering behaviour (every frame, cheap) ----------
  _act(a, m, f) {
    const c = this.ctx, spec = a.spec || CREATURE_SPECS[a.id];
    const P = c.player, dist = f.dist;
    const limp = a.hp !== undefined && a.hp < 0.5 ? 0.6 : 1;
    switch (m.mode) {
      case 'stare': return B.face(spec, P);
      case 'slip': return B.away(spec, m.lastKnown || P, spec.walkSpeed * 1.2 * limp, 'walk');
      case 'flee': return B.away(spec, m.threat || m.lastKnown || P, spec.runSpeed * limp, 'run');
      case 'fire': return B.away(spec, m.threat || P, spec.runSpeed * 0.72, 'run');
      case 'follow': {
        if (dist > WOLF.FOLLOW[1]) return B.go(spec, P, spec.walkSpeed * 1.3, 'walk', 'stalk');
        if (dist < WOLF.FOLLOW[0]) return B.circle(spec, P, spec.walkSpeed * 1.15);
        return B.face(spec, P);
      }
      case 'test': {
        // a bluff charge to a few metres, a turn away, a wait, again
        if (m.phase !== 'out' && dist < WOLF.TEST_IN) { m.phase = 'out'; m.phaseUntil = c.now + 4 + 3 * Math.random(); m.tests++; }
        if (m.phase === 'out') {
          if (c.now < m.phaseUntil) return dist < 18 ? B.away(spec, P, spec.walkSpeed * 1.4, 'walk') : B.circle(spec, P, spec.walkSpeed);
          m.phase = 'in';
        }
        return B.go(spec, P, spec.runSpeed * 0.8, 'run', 'charge');
      }
      case 'attack': {
        if (dist < WOLF.BITE_M && c.now >= m.biteAt) {
          m.biteAt = c.now + WOLF.BITE_CD;
          const hp = WOLF.BITE_HP[0] + Math.random() * (WOLF.BITE_HP[1] - WOLF.BITE_HP[0]);
          if (this.onBite && c.survival) this.onBite(a, hp);
          m.mode = 'retreat'; m.modeUntil = c.now + WOLF.RETREAT_S;   // hit and run, as wolves worry large prey
          return B.away(spec, P, spec.runSpeed * 0.8, 'run');
        }
        return B.go(spec, P, spec.runSpeed, 'run', 'attack');
      }
      case 'retreat':
        if (c.now >= m.modeUntil) { m.mode = 'attack'; return B.go(spec, P, spec.runSpeed, 'run', 'attack'); }
        return B.away(spec, P, spec.walkSpeed * 1.5, 'walk');
      case 'feed': {
        const t = m.target;
        if (!t) return null;
        return d3(a.pos, t) > 2.2 ? B.go(spec, t, spec.walkSpeed, 'walk', 'feed') : B.still(spec, 'feed');
      }
      case 'over': {
        const t = m.target;
        if (!t) return null;
        // over it in the air: circle when overhead, else fly to it
        const hx = a.pos.x - t.x, hy = a.pos.y - t.y, hz = a.pos.z - t.z;
        const r = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
        const rad = (hx * a.pos.x + hy * a.pos.y + hz * a.pos.z) / r;
        const hor = Math.sqrt(Math.max(0, hx * hx + hy * hy + hz * hz - rad * rad));
        return hor > 28 ? B.go(spec, t, spec.walkSpeed, 'walk', 'glide') : { ...B.circle(spec, t, spec.walkSpeed * 0.9), clip: 'Glide' };
      }
      case 'greet': return { ...B.face(spec, P), state: 'greet' };
      case 'backoff': return B.away(spec, m.threat || P, Math.min(spec.runSpeed, spec.walkSpeed * 1.6), dist < 12 ? 'run' : 'walk');
      case 'threaten': {
        if (dist > 9) return B.go(spec, P, spec.walkSpeed * 1.1, 'walk', 'stalk');
        return B.circle(spec, P, spec.walkSpeed);
      }
      case 'home': return m.home ? B.go(spec, m.home, spec.walkSpeed, 'walk', 'wander') : null;
      case 'drawn': {
        const t = m.lastKnown;
        if (!t || d3(a.pos, t) < 4) { m.mode = ''; return null; }
        return B.go(spec, t, Math.min(spec.runSpeed, spec.walkSpeed * 1.3), 'walk', 'drawn');
      }
      case 'freeze': return B.still(spec, 'freeze');
      default: break;
    }
    // unaware wildlife: its old wander/idle, without the old by-distance spook
    // (the senses decide now: you can stalk close to a stag from downwind of it)
    if (spec.kind === 'land' || spec.kind === 'water') {
      return chooseBehavior(a, { distToPlayer: 999, playerLookingAt: false, playerRunning: false, sunDot: c.sunDot, nearFireDist: f.nearFireDist, timerExpired: f.expired, rand: Math.random() });
    }
    return null;
  }
}

// ---------- carcasses, saved per planet ----------
// A record: { k, id, x, y, z, scale, meat (kg), hide (kg), small, age (spoil-hours), lastH (game h) }.
export const MAX_CARCASSES = 12;
export class CarcassLedger {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage; this.fp = null; this.list = []; this.dirty = false; this.n = 0;
  }
  static key(fp) { return 'planet-sim-carcass-' + fp; }
  // A new carcass from a kill (agent-like: { id, pos, scale }) at game hour tH.
  add(a, tH = 0) {
    const y = carcassYield(a.id, a.scale || 1);
    const rec = { k: `c${Date.now().toString(36)}${(this.n++).toString(36)}`, id: a.id, x: a.pos.x, y: a.pos.y, z: a.pos.z,
      scale: +(a.scale || 1).toFixed(3), meat: y.meatKg, hide: y.hideKg, small: !!(HUNT[a.id] && HUNT[a.id].small), age: 0, lastH: tH };
    this.list.push(rec);
    while (this.list.length > MAX_CARCASSES) this.list.shift();
    this.dirty = true;
    return rec;
  }
  remove(rec) { const i = this.list.indexOf(rec); if (i >= 0) { this.list.splice(i, 1); this.dirty = true; } }
  // Age every carcass to game hour tH at tempC; drop the spoilt and the empty. Returns the removed.
  age(tH, tempC = 15) {
    const gone = [];
    for (const r of this.list) {
      const dh = tH - r.lastH;
      r.lastH = tH;
      if (dh > 0 && dh < 24 * 30) r.age += spoilHours(dh, tempC);
      if (freshShare(r.age) <= 0 || (r.meat <= 0.05 && r.hide <= 0)) gone.push(r);
    }
    for (const r of gone) this.remove(r);
    if (gone.length) this.dirty = true;
    return gone;
  }
  loadForPlanet(fp) {
    this.fp = fp; this.list = []; this.dirty = false;
    if (!this.storage || !fp) return this;
    try {
      const o = JSON.parse(this.storage.getItem(CarcassLedger.key(fp)) || 'null');
      if (o && o.v === 1 && Array.isArray(o.list)) {
        for (const r of o.list) if (r && HUNT[r.id] && [r.x, r.y, r.z, r.meat].every(Number.isFinite)) {
          this.list.push({ k: String(r.k), id: r.id, x: r.x, y: r.y, z: r.z, scale: +r.scale || 1, meat: Math.max(0, r.meat), hide: Math.max(0, +r.hide || 0), small: !!r.small, age: Math.max(0, +r.age || 0), lastH: +r.lastH || 0 });
        }
      }
    } catch { this.list = []; }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try {
      const list = this.list.map((r) => ({ ...r, meat: +r.meat.toFixed(3), hide: +r.hide.toFixed(3), age: +r.age.toFixed(3) }));
      this.storage.setItem(CarcassLedger.key(this.fp), JSON.stringify({ v: 1, list }));
      this.dirty = false; return true;
    } catch { return false; }
  }
}
