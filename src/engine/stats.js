// STATS: one place that adds up the player's modifiers (RPG.md "Stats").
//
// Pure (no browser, no three.js; tests/stats.test.mjs). Sources register
// contributions under their own id (gear now: items.js registers 'gear';
// progression later: 'attr', 'skills', 'feats' ...); stats.get(key) is the
// sum over all sources. Totals are cached and rebuilt only when a source
// changes, so get() is a plain object read and safe in the frame loop.
//
// The places that use a stat read it through the small helpers at the bottom
// (statMul, blowMul, armourHp ...). Each such place has one marked line,
// "// RPG STATS hook (see stats.js)", listed in RPG.md.
//
// Units: '%' keys are percentage points added to a multiplier (+10 = x1.1,
// -10 = x0.9; a multiplier never falls below 0.1). Flat keys carry their unit.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// key -> { name, unit, desc }
export const STAT_DEFS = {
  melee_dmg_pct: { name: 'Melee blow', unit: '%', desc: 'energy of melee blows' },
  ranged_dmg_pct: { name: 'Ranged', unit: '%', desc: 'energy of arrows on impact' },
  fire_dmg_flat: { name: 'Fire', unit: 'J', desc: 'flame added to each melee blow that lands (a bane to horrors)' },
  horror_dmg_pct: { name: 'Against horrors', unit: '%', desc: 'blow energy against the horrors' },
  attack_speed_pct: { name: 'Attack speed', unit: '%', desc: 'wind-up, recovery and draw go faster' },
  crit_chance: { name: 'Clean blow', unit: '%', desc: 'chance a blow lands squarely: full landing and x1.5 energy' },
  armour: { name: 'Armour', unit: 'J', desc: 'protection against every kind of blow (see armourHp)' },
  armour_cut: { name: 'Armour vs cuts', unit: 'J', desc: 'protection against cuts and chops' },
  armour_pierce: { name: 'Armour vs points', unit: 'J', desc: 'protection against points, bites and arrows' },
  armour_blunt: { name: 'Armour vs blunt', unit: 'J', desc: 'protection against blunt blows' },
  horror_ward_pct: { name: 'Ward', unit: '%', desc: 'share of a horror\'s blow turned aside' },
  cold_clo: { name: 'Warmth', unit: 'clo', desc: 'clothing insulation added to what you wear' },
  max_health: { name: 'Health', unit: 'pts', desc: 'extra Health: hurts are scaled by 100 / (100 + this)' },
  health_regen: { name: 'Mending', unit: 'pts/h', desc: 'Health per game hour (negative drains)' },
  fatigue_pct: { name: 'Fatigue', unit: '%', desc: 'fatigue gained from effort (negative = less)' },
  carry_kg: { name: 'Carry', unit: 'kg', desc: 'load you do not feel when walking; raises the comfortable load' },
  move_speed_pct: { name: 'Pace', unit: '%', desc: 'walking and running speed' },
  dig_speed_pct: { name: 'Digging', unit: '%', desc: 'digging and chipping rate' },
  fell_speed_pct: { name: 'Felling', unit: '%', desc: 'felling rate' },
  cant_power_pct: { name: 'Cant power', unit: '%', desc: 'strength of every spoken Verse' },
  cant_power_pct_ITHRAX: { name: 'Voice of the Eye', unit: '%', desc: 'strength of Verses in Ithrax\'s voice' },
  cant_power_pct_OUMBRA: { name: 'Voice of the Hollow Mother', unit: '%', desc: 'strength of Verses in Oumbra\'s voice' },
  cant_power_pct_SAAL: { name: 'Voice of the Drowned Bell', unit: '%', desc: 'strength of Verses in Saal\'s voice' },
  cant_power_pct_UNNAMED: { name: 'The forbidden voice', unit: '%', desc: 'strength of Verses in the Unnamed voice' },
  gloam_draw_pct: { name: 'Gloam drawn', unit: '%', desc: 'Gloam a Verse draws (negative = less)' },
  audibility_pct: { name: 'Heard', unit: '%', desc: 'how loud a Verse is to the Choir (negative = quieter)' },
  heard_fade_pct: { name: 'Forgetting', unit: '%', desc: 'how fast the Heard meter fades' },
  heard_per_hour: { name: 'Choir\'s ear', unit: '/h', desc: 'Heard added per real hour while worn' },
  block_pct: { name: 'Block', unit: '%', desc: 'percentage points added to the share of a blow a block stops' },
  shield_block: { name: 'Shield', unit: '%', desc: 'share of a blow a block with your shield stops (one-handed weapons only)' },
  craft_ilvl: { name: 'Craft level', unit: 'lvl', desc: 'item levels added to what you craft' },
  // RPG PROGRESSION keys (see progmath.js, progression.js): applied where named
  craft_quality: { name: 'Craft quality', unit: '%', desc: 'quality points added to what you craft (itemcraft.js craftedItem, at most 20 %)' },
  craft_rarity_pct: { name: 'Craft luck', unit: '%', desc: 'shifts crafted rarity from plain towards marked and storied (itemcraft.js craftedItem)' },
  forage_pct: { name: 'Foraging', unit: '%', desc: 'more from foraging and butchering (progression.js)' },
  build_save_pct: { name: 'Building thrift', unit: '%', desc: 'share of a piece\'s materials saved when you build it in Survival (progression.js)' },
};
export const STAT_KEYS = Object.keys(STAT_DEFS);
export const VOICE_KEYS = ['ITHRAX', 'OUMBRA', 'SAAL', 'UNNAMED'];

export class Stats {
  constructor() {
    this.sources = new Map();     // id -> { key: value }
    this.totals = Object.create(null);
    this.fns = [];
    this.version = 0;
  }
  // Set (replace) a source's contributions: { key: number }. Unknown keys are kept
  // (part B may add its own), non-numbers are dropped.
  set(id, contribs) {
    const c = {};
    for (const [k, v] of Object.entries(contribs || {})) if (Number.isFinite(v) && v !== 0) c[k] = v;
    const old = this.sources.get(id);
    if (old && sameMap(old, c)) return false;
    if (Object.keys(c).length) this.sources.set(id, c); else this.sources.delete(id);
    this._rebuild();
    return true;
  }
  clear(id) { if (!this.sources.has(id)) return false; this.sources.delete(id); this._rebuild(); return true; }
  get(key) { return this.totals[key] || 0; }
  // 1 + pct/100 for a '%' key (never below 0.1)
  mul(key) { return Math.max(0.1, 1 + (this.totals[key] || 0) / 100); }
  // { key: total } for every non-zero key
  all() { return { ...this.totals }; }
  // what one source gives
  of(id) { return { ...(this.sources.get(id) || {}) }; }
  // fn(stats) after every change; returns an unsubscribe function
  onChange(fn) { if (typeof fn !== 'function') return () => {}; this.fns.push(fn); return () => { this.fns = this.fns.filter((f) => f !== fn); }; }
  _rebuild() {
    const t = Object.create(null);
    for (const c of this.sources.values()) for (const [k, v] of Object.entries(c)) t[k] = (t[k] || 0) + v;
    this.totals = t;
    this.version++;
    for (const fn of this.fns) { try { fn(this); } catch (e) { /* a listener failed */ } }
  }
}
function sameMap(a, b) {
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

// The one registry the running game shares.
export const stats = new Stats();
export const statGet = (key) => stats.get(key);
export const statMul = (key) => stats.mul(key);

// One line per stat for the UI: '+12 % Melee blow', '-0.3 clo' ...
export function fmtStat(key, v) {
  const d = STAT_DEFS[key] || { name: key, unit: '' };
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  const a = Math.abs(v);
  const num = d.unit === 'clo' ? a.toFixed(2) : a < 10 && a % 1 ? a.toFixed(1) : Math.round(a);
  const unit = d.unit === '%' ? ' %' : d.unit ? ` ${d.unit}` : '';
  return `${sign}${num}${unit} ${d.name}`;
}

// ---------- the helpers the hooks call (each reads the shared registry by default) ----------

// weapons.js landBlow: the blow spec s ({ J, edge, mat, land, ... }) adjusted for
// the player's stats. w: the weapon spec; target: the creature (for horror_dmg_pct).
// rnd: a 0..1 random source (tests pass their own). Returns s (changed in place).
export function blowMul(s, w, target, st = stats, rnd = Math.random) {
  const ranged = w && (w.blow === 'shoot' || w.blow === 'sling');
  let m = st.mul(ranged ? 'ranged_dmg_pct' : 'melee_dmg_pct');
  const horror = target && target.spec && target.spec.kind === 'horror';
  if (horror) m *= st.mul('horror_dmg_pct');
  const crit = st.get('crit_chance');
  if (crit > 0 && rnd() * 100 < crit) { m *= 1.5; s.land = 1; s.crit = true; }
  s.J = (s.J || 0) * m;
  return s;
}
// The extra flame of fire_dmg_flat after a blow lands (J; 0 = none).
export const fireJ = (st = stats) => Math.max(0, st.get('fire_dmg_flat'));
// weapons.js swings: how fast the wind-up and recovery run (a dt multiplier).
export const attackSpeedMul = (st = stats) => clamp(st.mul('attack_speed_pct'), 0.5, 2);
// weapons.js blocking: the share a block stops with weapon spec w: the better of
// the weapon and a shield in the off hand (a shield only serves a one-handed
// weapon), plus block_pct points (0..0.9).
export function blockShare(w, st = stats) {
  if (!w) return 0;
  let b = w.block || 0;
  if (w.hands !== 2) b = Math.max(b, st.get('shield_block') / 100);
  return b > 0 ? clamp(b + st.get('block_pct') / 100, 0, 0.9) : 0;
}

// ---------- armour ----------
// Armour A (J) of an edge is the blow energy it halves: a blow of energy E comes
// through as E x E / (E + A), so the Health it takes is scaled by E / (E + A).
// Light armour (A ~ 20-60 J) blunts a knife (33 J) but not a hammer; plate
// (A ~ 600-1,500 J against points and cuts) turns nearly every cut and arrow
// and still passes most of a troll's hammer (blunt A ~ 80 J). The blow energies
// of the creatures are itemtables.js ATTACK_BLOWS. armour adds to every edge.
export function armourA(edge, st = stats) {
  const k = edge === 'cut' || edge === 'chop' ? 'armour_cut' : edge === 'pierce' || edge === 'arrow' ? 'armour_pierce' : 'armour_blunt';
  return Math.max(0, st.get('armour') + st.get(k));
}
// hp of a blow of energy E (J) and edge, through the armour; horror: the
// attacker is a horror (horror_ward_pct turns that share aside first).
export function armourHp(hp, E, edge, horror = false, st = stats) {
  if (!(hp > 0)) return 0;
  let h = hp;
  if (horror) h *= 1 - clamp(st.get('horror_ward_pct'), 0, 80) / 100;
  const A = armourA(edge, st);
  const e = Math.max(1, E || 1);
  return h * e / (e + A);
}
// body.hurt: extra Health as a bigger pool shown on the same 0-100 bar.
export const healthScale = (st = stats) => 100 / (100 + Math.max(-50, st.get('max_health')));
// Cant (cantfx.js): power multiplier for a Verse of primary voice v.
export const cantPowerMul = (voice, st = stats) => st.mul('cant_power_pct') * (voice && STAT_DEFS[`cant_power_pct_${voice}`] ? st.mul(`cant_power_pct_${voice}`) : 1);
