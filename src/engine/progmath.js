// PROGRESSION (pure; tests/progression.test.mjs): the character's level, the
// four attributes, the eleven skills that grow by use and the 36 feats. RPG.md
// "Progression" has the design; progression.js is the browser side.
//
// - Experience comes from acts that matter on Talveno (the XP table): slaying by
//   danger, the first time you learn a Cant word, craft a recipe, cut an ore,
//   find a Founder relic, survive a night on the Watched side, build a modular
//   room, and turning the Heard away. Repeating the same easy act pays less and
//   less (repeatMul: recent repeats of the same act, fading with a half-life of
//   play time; gapMul: a foe far below your level is no test).
// - Level from experience: xpToNext(L) = XP_BASE * L ^ XP_EXP up to LEVEL_CAP.
// - Attributes (Sinew, Poise, Grit, Voice): points per level, each point gives
//   stats through stats.js source 'attr'. Heavy gear asks for Sinew (a soft
//   requirement: what you lack costs attack speed and adds fatigue; nothing is
//   refused).
// - Skills (0-100) grow with use and challenge (skillGain: slower near the top,
//   little from easy foes); their bonuses go to stats.js source 'skills'
//   (weapon skills only while you hold that kind of weapon).
// - Feats: one pick every FEAT_EVERY levels from FEATS (six branches), gated by
//   level, attributes, skills and other feats; stats through source 'feats', a
//   few special effects named by `special` (progression.js applies them). A
//   trusted Scribe can unlearn one, once a game day, for goods.
//
// Everything that is a game number, not a measurement, is in the PROG table and
// the XP, ATTRS, SKILLS and FEATS tables below it.

import { LOOT_GAME } from './lootmath.js';
import { baseById } from './itemtables.js';
import { weaponSpec } from './weaponmath.js';
import { MineralId as M, MINERALS } from './minerals.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (x, d = 0) => (Number.isFinite(+x) ? +x : d);

// ===================== PROG: game numbers, not measurements =====================
export const PROG = {
  VERSION: 1,
  LEVEL_CAP: 40,
  XP_BASE: 40, XP_EXP: 1.8,            // xp from level L to L+1 = 40 L^1.8 (level 2: 40; 10 -> 11: 2,524; 39 -> 40: 29,000)
  ATTR_PER_LEVEL: 1, ATTR_BONUS_EVERY: 5, ATTR_MAX: 30,   // a point a level, one more every 5th level (47 by level 40)
  FEAT_EVERY: 3,                        // a feat at levels 3, 6, ... 39 (13 in all, from 36)
  SKILL_MAX: 100,
  SKILL_RATE: 1,                        // skill points per unit of use at rank 0 against a fair challenge
  SKILL_SOFT: 25,                       // gains fall as 1 / (1 + rank / 25)^2: 0 -> 100 takes ~1,030 fair units
  REPEAT_HALF_S: 2 * 3600,              // the memory of a repeated act halves every 2 h of play
  REPEAT_K: 3,                          // the n-th recent repeat pays 1 / (1 + n / 3)
  GAP_FREE: 5,                          // a foe up to 5 levels below you pays in full
  GAP_STEP: 0.12,                       // then 12 % less a level ...
  MUL_MIN: 0.05,                        // ... and never below 5 %
  CHALLENGE_SKILL_PER_LVL: 2.5,         // a foe of danger level d tests a weapon skill up to 2.5 d
  UNLEARN: { ORE_KG: 1, FOOD_KG: 1.5 }, // a Scribe's price to unlearn a feat (once a game day)
  ROOMS_KEEP: 200, KEYS_KEEP: 300,      // saved lists are kept this short
  HEAVY_PENALTY: { attack_speed_pct: -1.5, fatigue_pct: 2, CAP: 20 },   // per Sinew point heavy gear asks and you lack (at most 20 points)
};

// ===================== XP: what each act is worth =====================
export const XP = {
  // slaying, by the danger of what you killed (folk and Wardens give experience,
  // but the factions remember: factions.js)
  SLAY: {
    raven: 2, trout: 2, stag: 8, wolf: 25,
    pilgrim: 12, villager: 12, traveller: 15, scribe: 35, scout: 45, warden: 70, elf: 70, dwarf: 90, heard_cantor: 140,
    goblin: 30, orc: 110, giant_spider: 160, wight: 200, troll: 450,
    choir_stalker: 600, mi_go: 700, star_spawn: 1400, shoggoth: 2800,
  },
  SLAY_DEFAULT: 20,
  CANTOR_FIRST: 200,                    // the first Heard Cantor you bring down (once)
  OFFER_REFUSED: 250,                   // turning a Cantor's offer away (each Cantor once)
  WORD: 120, WORD_FORBIDDEN: 60,        // a new Cant word; a forbidden one teaches you less you would want
  CRAFT_MIN: 15, CRAFT_PER_MIN: 1.2, CRAFT_MAX: 300,   // the first craft of a recipe: 15 + 1.2 per minute it takes
  ORE_COMMON: 60, ORE_PRECIOUS: 140, ORE_MYTHIC: 350,  // the first of each ore
  NIGHT_BASE: 300, NIGHT_PER_LVL: 40,   // a whole night on the Watched side, alive
  NIGHT_MIN_S: 3600, NIGHT_WATCHED_SHARE: 0.6,         // at least an hour of it, 60 % of it on the Watched side
  BUILD_PIECE: 3,                       // a modular piece, x its tier
  ROOM: 150,                            // a new closed modular room under a roof, x its tier's weight
  RELIC_FIRST: 500, RELIC_AGAIN: 80,
  FELL: 6,                              // a tree felled
};
const ORE_RANK = {
  [M.IRON_ORE]: 'common', [M.COPPER_ORE]: 'common', [M.SULFIDES]: 'common', [M.SALT]: 'common', [M.COAL]: 'common', [M.SULPHUR]: 'common',
  [M.TIDAL_CRYSTAL]: 'precious', [M.GOLD]: 'precious', [M.PLACER_GOLD]: 'precious', [M.SILVER]: 'precious', [M.JET]: 'precious', [M.CINNABAR]: 'precious',
  [M.ORICHALCUM]: 'mythic', [M.STAR_IRON]: 'mythic', [M.GLOAMSTONE]: 'mythic', [M.BLOOD_AMBER]: 'mythic', [M.DROWNED_SILVER]: 'mythic',
};
export const isOre = (mn) => !!ORE_RANK[mn];
export const oreXp = (mn) => (ORE_RANK[mn] === 'mythic' ? XP.ORE_MYTHIC : ORE_RANK[mn] === 'precious' ? XP.ORE_PRECIOUS : ORE_RANK[mn] ? XP.ORE_COMMON : 0);
export const craftXp = (r) => Math.round(clamp(XP.CRAFT_MIN + XP.CRAFT_PER_MIN * num(r && r.min), XP.CRAFT_MIN, XP.CRAFT_MAX));
export const nightXp = (level) => XP.NIGHT_BASE + XP.NIGHT_PER_LVL * clamp(level | 0, 1, PROG.LEVEL_CAP);
// how dangerous a creature is (its loot level, lootmath.js)
export const dangerLvl = (id) => LOOT_GAME.ILVL[id] ?? 8;

// ===================== the level curve =====================
export const xpToNext = (L) => (L >= PROG.LEVEL_CAP ? Infinity : Math.round(PROG.XP_BASE * Math.pow(Math.max(1, L), PROG.XP_EXP)));
const CUM = [0, 0];   // CUM[L]: total xp to reach level L
for (let L = 1; L < PROG.LEVEL_CAP; L++) CUM[L + 1] = CUM[L] + xpToNext(L);
export const totalXpFor = (L) => CUM[clamp(L | 0, 1, PROG.LEVEL_CAP)];
export const XP_CAP = CUM[PROG.LEVEL_CAP];
// { level, into (xp past this level), need (xp to the next; Infinity at the cap) }
export function levelFromXp(xp) {
  const x = clamp(num(xp), 0, XP_CAP);
  let L = 1;
  while (L < PROG.LEVEL_CAP && CUM[L + 1] <= x) L++;
  return { level: L, into: x - CUM[L], need: xpToNext(L) };
}
export const attrPointsAt = (L) => PROG.ATTR_PER_LEVEL * (clamp(L | 0, 1, PROG.LEVEL_CAP) - 1) + Math.floor(clamp(L | 0, 1, PROG.LEVEL_CAP) / PROG.ATTR_BONUS_EVERY);
export const featPicksAt = (L) => Math.floor(clamp(L | 0, 1, PROG.LEVEL_CAP) / PROG.FEAT_EVERY);

// ===================== diminishing returns =====================
// rep: { key: [n, t] } recent repeats of an act (n fades with REPEAT_HALF_S of play time t)
export function repeatCount(rep, key, nowS) {
  const e = rep && rep[key];
  if (!e) return 0;
  return e[0] * Math.pow(0.5, Math.max(0, nowS - e[1]) / PROG.REPEAT_HALF_S);
}
export const repeatMul = (rep, key, nowS) => 1 / (1 + repeatCount(rep, key, nowS) / PROG.REPEAT_K);
export function recordRepeat(rep, key, nowS) {
  rep[key] = [repeatCount(rep, key, nowS) + 1, nowS];
  return rep[key][0];
}
// a foe of danger level d against a character of level L
export const gapMul = (L, d) => {
  const gap = (L | 0) - (d | 0) - PROG.GAP_FREE;
  return gap <= 0 ? 1 : Math.max(PROG.MUL_MIN, 1 - PROG.GAP_STEP * gap);
};

// ===================== attributes =====================
// per point; the figures are game numbers (training makes a body stronger, but
// these are not measurements)
export const ATTRS = {
  sinew: { name: 'Sinew', line: 'the strength of arm and back', per: { melee_dmg_pct: 1.5, carry_kg: 0.5 } },
  poise: { name: 'Poise', line: 'balance, a quick eye and a steady hand', per: { attack_speed_pct: 0.6, ranged_dmg_pct: 1.5, crit_chance: 0.3 } },
  grit: { name: 'Grit', line: 'what keeps you going in the cold and the dark', per: { max_health: 1.5, cold_clo: 0.01, fatigue_pct: -0.6 } },
  voice: { name: 'Voice', line: 'how surely the Cant comes out of you', per: { cant_power_pct: 1.2, gloam_draw_pct: -0.6 } },
};
export const ATTR_IDS = Object.keys(ATTRS);

// Heavy gear asks for Sinew: mail, scale and plate by their mass, big weapons
// (1.9 kg and up) by theirs. A soft requirement: what you lack costs attack
// speed and adds fatigue (HEAVY_PENALTY), nothing is refused.
// Masses: RPG.md (a mail hauberk 10.5 kg, a breastplate 7.5 kg ...).
const HEAVY_PER_KG = { plate: 1.2, scale: 1.0, mail: 0.9 };
export function sinewFor(baseOrId) {
  const b = typeof baseOrId === 'string' ? baseById(baseOrId) : baseOrId;
  if (!b) return 0;
  if (b.kind === 'armour' && HEAVY_PER_KG[b.cls]) return Math.round(b.kg * HEAVY_PER_KG[b.cls]);
  if (b.kind === 'weapon' && b.kg >= 1.9) return Math.round((b.kg - 1) * 5);
  return 0;
}
// worn: [item] (item.base); returns { lack, items: [{ name, need }] }
export function heavyLack(worn, sinew) {
  let lack = 0;
  const items = [];
  for (const it of worn || []) {
    const need = sinewFor(it && it.base);
    if (need > sinew) { lack += need - sinew; items.push({ name: (it && it.name) || it.base, need }); }
  }
  return { lack: Math.min(lack, PROG.HEAVY_PENALTY.CAP), items };
}
// stats.js source 'attr': the attributes, and what heavy gear you lack Sinew for costs
export function attrContribs(attrs, lack = 0) {
  const out = {};
  for (const id of ATTR_IDS) {
    const n = clamp(num(attrs && attrs[id]), 0, PROG.ATTR_MAX);
    for (const [k, v] of Object.entries(ATTRS[id].per)) out[k] = (out[k] || 0) + v * n;
  }
  if (lack > 0) {
    out.attack_speed_pct = (out.attack_speed_pct || 0) + PROG.HEAVY_PENALTY.attack_speed_pct * lack;
    out.fatigue_pct = (out.fatigue_pct || 0) + PROG.HEAVY_PENALTY.fatigue_pct * lack;
  }
  return round2(out);
}

// ===================== skills =====================
// `at100`: what the skill gives at rank 100 (linear in rank). `held`: a weapon
// skill, given only while you hold that kind of weapon.
// One Cant skill, not one per Voice: the Cant is one tongue whatever Voice a
// Verse is spoken in, and gear already favours single Voices (RPG.md affixes).
export const SKILLS = {
  blades: { name: 'Blades', held: true, at100: { melee_dmg_pct: 20, attack_speed_pct: 8, crit_chance: 5 } },
  hafts: { name: 'Hafts and spears', held: true, at100: { melee_dmg_pct: 20, block_pct: 8, attack_speed_pct: 4 } },
  bows: { name: 'Bows and slings', held: true, at100: { ranged_dmg_pct: 25, attack_speed_pct: 10 } },
  fists: { name: 'Fists', held: true, at100: { melee_dmg_pct: 40, attack_speed_pct: 10 } },
  cant: { name: 'The Cant', at100: { cant_power_pct: 15, gloam_draw_pct: -10 } },
  warding: { name: 'Warding', at100: { horror_ward_pct: 12, heard_fade_pct: 20, audibility_pct: -10 } },
  smithing: { name: 'Smithing and crafting', at100: { craft_ilvl: 6, craft_quality: 5, craft_rarity_pct: 30 } },
  mining: { name: 'Mining', at100: { dig_speed_pct: 25 } },
  woodcraft: { name: 'Woodcraft', at100: { fell_speed_pct: 25 } },
  foraging: { name: 'Foraging and hunting', at100: { forage_pct: 30 } },
  building: { name: 'Building', at100: { build_save_pct: 15 } },
};
export const SKILL_IDS = Object.keys(SKILLS);
// units of use per act (skillGain multiplies them by the challenge)
export const SKILL_UNITS = {
  HIT: 1, KILL: 3, CAST: 1, CAST_CLAUSE: 0.5, SOFT_CAST: 1.5, HORROR_HIT: 0.5,
  CRAFT_PER_MIN: 0.08, CRAFT_MIN: 0.5,
  DIG_BASE: 0.3, DIG_HARD: 1.2,         // a scoop or a chip: 0.3 + 1.2 x the rock's hardness (0..1)
  FELL: 3, FORAGE: 1, BUTCHER_PER_KG: 0.4, BUILD: 1,
};
// the skill a weapon (id or class) trains
const CLS_SKILL = { knife: 'blades', seax: 'blades', sword: 'blades', axe: 'hafts', spear: 'hafts', club: 'hafts', pick: 'hafts', shovel: 'hafts', bow: 'bows', sling: 'bows', fist: 'fists' };
export function weaponSkill(idOrCls) {
  if (!idOrCls) return 'fists';
  if (CLS_SKILL[idOrCls]) return CLS_SKILL[idOrCls];
  const w = weaponSpec(idOrCls);
  return w ? CLS_SKILL[w.cls] || null : null;
}
// how much a foe of danger d tests a weapon skill at `rank` (0.05..1.5)
export const combatChallenge = (d, rank) => clamp(0.25 + (num(d) * PROG.CHALLENGE_SKILL_PER_LVL - num(rank)) / 40, 0.05, 1.5);
// a skill at `rank` after `units` of use at `challenge` (1 = fair)
export function skillGain(rank, units, challenge = 1) {
  let s = clamp(num(rank), 0, PROG.SKILL_MAX);
  let u = Math.max(0, num(units)) * clamp(num(challenge, 1), 0, 2) * PROG.SKILL_RATE;
  // integrate in small steps so a big act near a soft knee is fair
  while (u > 1e-9 && s < PROG.SKILL_MAX) {
    const step = Math.min(u, 0.5);
    s = Math.min(PROG.SKILL_MAX, s + step / Math.pow(1 + s / PROG.SKILL_SOFT, 2));
    u -= step;
  }
  return s;
}
// stats.js source 'skills' (whole ranks); held: the skill of the weapon in your hand (or null)
export function skillContribs(skills, held) {
  const out = {};
  for (const id of SKILL_IDS) {
    const S = SKILLS[id];
    if (S.held && id !== held) continue;
    const r = Math.floor(clamp(num(skills && skills[id]), 0, PROG.SKILL_MAX)) / PROG.SKILL_MAX;   // whole ranks only (the stats change on a rank up)
    if (!r) continue;
    for (const [k, v] of Object.entries(S.at100)) out[k] = (out[k] || 0) + v * r;
  }
  return round2(out);
}

// ===================== feats =====================
// Six branches of six. req: { lvl, attr: { id: n }, skill: { id: n }, branch: n
// (feats already taken in the same branch) }; excl: feats that rule it out (both
// ways). stats go to source 'feats'. special: an effect progression.js applies
// (word / word2 / word_forbidden: learn a Cant word when chosen; bindbreak: a
// second chance to break a Warden's binding of your voice; currency: currency
// recipes give half again). notice: the factions event it sets off (the Heard
// notice the Choir-touched).
export const BRANCHES = {
  warden: 'Warden discipline', scribe: 'Scribe learning', hunter: 'The hunter',
  smith: 'The smith', builder: 'Hearth and road', choir: 'Choir-touched',
};
export const FEATS = [
  // ---- Warden discipline: quiet casting, seals, iron ----
  { id: 'low_voice', branch: 'warden', name: 'Low Voice', req: { attr: { voice: 3 } }, stats: { audibility_pct: -15, cant_power_pct: -5 }, line: 'Wardens learn to speak a Verse as if someone were asleep in the next room.' },
  { id: 'seal_hand', branch: 'warden', name: 'Seal-hand', req: { skill: { warding: 15 } }, stats: { horror_ward_pct: 10, armour: 20, attack_speed_pct: -3 }, line: 'The sign of the Seal, drawn in the air an instant before the blow lands.' },
  { id: 'unbound_tongue', branch: 'warden', name: 'Unbound Tongue', req: { attr: { voice: 6 }, skill: { warding: 20 } }, stats: { heard_fade_pct: -10 }, special: 'bindbreak', line: 'The Seal has closed on your throat before. It does not close so well now.' },
  { id: 'shield_wall', branch: 'warden', name: 'Shield-wall', req: { attr: { sinew: 5 }, skill: { hafts: 15 } }, stats: { block_pct: 10, attack_speed_pct: -4 }, line: 'Feet set, rim up, and let them come to you.' },
  { id: 'ash_and_iron', branch: 'warden', name: 'Ash and Iron', req: { lvl: 15, skill: { warding: 30 } }, stats: { horror_dmg_pct: 20, fire_dmg_flat: 15, cant_power_pct: -8 }, line: 'Iron and fire answer the horrors better than words. Words come harder for it.' },
  { id: 'long_forgetting', branch: 'warden', name: 'The Long Forgetting', req: { skill: { warding: 40 }, branch: 2 }, excl: ['answered'], stats: { heard_fade_pct: 35, cant_power_pct: -10 }, line: 'You learn to be forgotten. The Cant forgets you a little too.' },
  // ---- Scribe learning: more words, cheaper Verses ----
  { id: 'marginalia', branch: 'scribe', name: 'Marginalia', req: { attr: { voice: 2 }, skill: { cant: 10 } }, stats: { audibility_pct: 3 }, special: 'word', line: 'A word written small in the margin of someone else\'s page. Now it is yours.' },
  { id: 'thrifty_breath', branch: 'scribe', name: 'Thrifty Breath', req: { attr: { voice: 4 } }, stats: { gloam_draw_pct: -15, cant_power_pct: -5 }, line: 'Say only what the Verse needs, and the Gloam asks less of you.' },
  { id: 'cold_ink', branch: 'scribe', name: 'Cold Ink', req: { attr: { voice: 6 }, skill: { cant: 25 } }, stats: { cant_power_pct: 12, audibility_pct: 10 }, line: 'Every word given its full weight. The Choir hears the weight too.' },
  { id: 'second_reading', branch: 'scribe', name: 'Second Reading', req: { attr: { voice: 8 }, skill: { cant: 35 }, branch: 1 }, stats: { cant_power_pct: 4, melee_dmg_pct: -5 }, special: 'word2', line: 'Read it again, slower. There was another word hiding in it.' },
  { id: 'scribes_patience', branch: 'scribe', name: 'Scribe\'s Patience', req: { skill: { smithing: 20 } }, stats: { craft_quality: 3, craft_rarity_pct: 15, attack_speed_pct: -4 }, line: 'Measure twice; the work outlasts the hurry.' },
  { id: 'index_of_voices', branch: 'scribe', name: 'The Index of Voices', req: { attr: { voice: 12 }, skill: { cant: 50 } }, stats: { cant_power_pct_ITHRAX: 8, cant_power_pct_OUMBRA: 8, cant_power_pct_SAAL: 8, gloam_draw_pct: 5 }, line: 'Each Voice listed with what it answers to. Each answer costs a little more.' },
  // ---- The hunter ----
  { id: 'wind_reader', branch: 'hunter', name: 'Wind-Reader', req: { skill: { foraging: 10 } }, stats: { forage_pct: 15, ranged_dmg_pct: 5, melee_dmg_pct: -4 }, line: 'Face into it, and the wind tells you who is ahead.' },
  { id: 'steady_draw', branch: 'hunter', name: 'Steady Draw', req: { attr: { poise: 5 }, skill: { bows: 20 } }, excl: ['quick_loose'], stats: { ranged_dmg_pct: 15, attack_speed_pct: -5 }, line: 'Hold at full draw until the shaking stops. Then a breath longer.' },
  { id: 'quick_loose', branch: 'hunter', name: 'Quick Loose', req: { attr: { poise: 8 }, skill: { bows: 25 } }, excl: ['steady_draw'], stats: { attack_speed_pct: 10, ranged_dmg_pct: -5 }, line: 'Three arrows in the air before the first one lands.' },
  { id: 'butchers_eye', branch: 'hunter', name: 'Butcher\'s Eye', req: { skill: { foraging: 25 } }, stats: { forage_pct: 25, crit_chance: 3, fatigue_pct: 3 }, line: 'You know where the joint parts, on a stag and on anything else.' },
  { id: 'light_foot', branch: 'hunter', name: 'Light Foot', req: { attr: { poise: 6 } }, stats: { move_speed_pct: 6, carry_kg: -4 }, line: 'Travel light and travel fast. Leave the iron pots at home.' },
  { id: 'knife_work', branch: 'hunter', name: 'Knife-work', req: { attr: { poise: 4 }, skill: { blades: 20 } }, stats: { crit_chance: 5, melee_dmg_pct: 6, armour: -10 }, line: 'Close in, under the guard, where the long blades cannot follow.' },
  // ---- The smith (and the pick and the axe) ----
  { id: 'hammer_wise', branch: 'smith', name: 'Hammer-wise', req: { skill: { smithing: 15 } }, stats: { craft_ilvl: 3, craft_quality: 2, attack_speed_pct: -3 }, line: 'The hammer knows the metal. Your arm is learning to listen to the hammer.' },
  { id: 'bellows_lung', branch: 'smith', name: 'Bellows-lung', req: { attr: { grit: 5 }, skill: { smithing: 20 } }, stats: { fatigue_pct: -6, craft_quality: 2, cold_clo: -0.05 }, line: 'A day at the forge and breath to spare. Away from it, the cold bites harder.' },
  { id: 'thrifty_hand', branch: 'smith', name: 'Thrifty Hand', req: { skill: { smithing: 25 } }, stats: { craft_ilvl: -1 }, special: 'currency', line: 'Ash, oil and salt, measured to the grain: half as much again from the same.' },
  { id: 'temper_reader', branch: 'smith', name: 'Temper-reader', req: { skill: { smithing: 40 }, branch: 1 }, stats: { craft_rarity_pct: 40, craft_quality: -2 }, line: 'Straw, bronze, purple, blue: you read the colours and take the chance.' },
  { id: 'delvers_back', branch: 'smith', name: 'Delver\'s Back', req: { attr: { sinew: 5 }, skill: { mining: 20 } }, stats: { dig_speed_pct: 15, carry_kg: 5, move_speed_pct: -2 }, line: 'Bent double in a seam all day, and the sack still on your shoulder.' },
  { id: 'foresters_swing', branch: 'smith', name: 'Forester\'s Swing', req: { attr: { sinew: 4 }, skill: { woodcraft: 20 } }, stats: { fell_speed_pct: 20, melee_dmg_pct: 4, attack_speed_pct: -3 }, line: 'Let the axe fall; do not push it.' },
  // ---- Hearth and road: building, carrying, enduring ----
  { id: 'plumb_and_line', branch: 'builder', name: 'Plumb and Line', req: { skill: { building: 15 } }, stats: { build_save_pct: 12, attack_speed_pct: -2 }, line: 'True walls waste less stone than crooked ones.' },
  { id: 'strong_back', branch: 'builder', name: 'Strong Back', req: { attr: { sinew: 6 } }, stats: { carry_kg: 8, move_speed_pct: -2 }, line: 'You carry it. You carry it slowly, but you carry it.' },
  { id: 'hearth_keeper', branch: 'builder', name: 'Hearth-keeper', req: { attr: { grit: 4 }, skill: { building: 25 } }, stats: { cold_clo: 0.2, health_regen: 1.5, move_speed_pct: -2 }, line: 'A good fire well banked, and you sleep it off by morning.' },
  { id: 'masons_hands', branch: 'builder', name: 'Mason\'s Hands', req: { skill: { building: 35, mining: 15 } }, stats: { build_save_pct: 8, dig_speed_pct: 8, attack_speed_pct: -3 }, line: 'You split stone along its own grain and waste none of it.' },
  { id: 'night_watch', branch: 'builder', name: 'Night Watch', req: { attr: { grit: 6 } }, stats: { cold_clo: 0.15, fatigue_pct: -6, attack_speed_pct: -3 }, line: 'Awake through the long dark, wrapped up, slow but awake.' },
  { id: 'iron_constitution', branch: 'builder', name: 'Iron Constitution', req: { lvl: 12, attr: { grit: 10 } }, stats: { max_health: 12, move_speed_pct: -2 }, line: 'Hard to hurt and hard to hurry.' },
  // ---- Choir-touched: great power, paid in the Heard meter (the Heard notice) ----
  { id: 'voice_below', branch: 'choir', name: 'A Voice Below Yours', req: { attr: { voice: 5 } }, stats: { cant_power_pct: 20, heard_per_hour: 4 }, notice: 'stage_hum', line: 'When you speak a Verse, something speaks it with you, a little behind.' },
  { id: 'bruised_hearing', branch: 'choir', name: 'Bruised Hearing', req: { lvl: 6 }, stats: { crit_chance: 8, melee_dmg_pct: 10, heard_per_hour: 3, heard_fade_pct: -15 }, notice: 'stage_hum', line: 'You hear where they will step before they do. You hear the Choir too.' },
  { id: 'hum_in_bone', branch: 'choir', name: 'The Hum in the Bone', req: { attr: { grit: 4 } }, stats: { max_health: 15, health_regen: 2, heard_per_hour: 5, cold_clo: -0.1 }, notice: 'stage_hum', line: 'Wounds close to a tune you never learned. You are always a little cold.' },
  { id: 'tide_dark_tongue', branch: 'choir', name: 'Tide-dark Tongue', req: { skill: { cant: 30 }, branch: 1 }, stats: { cant_power_pct_UNNAMED: 30, audibility_pct: 20 }, special: 'word_forbidden', notice: 'stage_heard', line: 'A word comes to you in your sleep. You know you should not say it aloud.' },
  { id: 'gloam_drinker', branch: 'choir', name: 'Gloam-drinker', req: { attr: { voice: 10 } }, stats: { gloam_draw_pct: -25, heard_per_hour: 6 }, notice: 'stage_hum', line: 'The Gloam runs into you like water into sand. Something notices the dry patch.' },
  { id: 'answered', branch: 'choir', name: 'Answered', req: { lvl: 24, branch: 2 }, excl: ['long_forgetting'], stats: { cant_power_pct: 35, horror_dmg_pct: 25, heard_per_hour: 10, audibility_pct: 15 }, notice: 'stage_heard', line: 'You called, and it answered. It will keep answering now.' },
];
const FEAT_MAP = new Map(FEATS.map((f) => [f.id, f]));
export const featById = (id) => FEAT_MAP.get(id) || null;

// Why a feat cannot be taken now ('' when it can). sheet: { level, attrs, skills, feats }
export function featBlocker(sheet, id) {
  const f = featById(id);
  if (!f) return 'unknown feat';
  const have = sheet.feats || [];
  if (have.includes(id)) return 'already yours';
  for (const x of f.excl || []) if (have.includes(x)) return `not with ${featById(x).name}`;
  for (const g of have) { const o = featById(g); if (o && (o.excl || []).includes(id)) return `not with ${o.name}`; }
  const r = f.req || {};
  if (r.lvl && (sheet.level || 1) < r.lvl) return `level ${r.lvl}`;
  for (const [a, n] of Object.entries(r.attr || {})) if (num(sheet.attrs && sheet.attrs[a]) < n) return `${ATTRS[a].name} ${n}`;
  for (const [s, n] of Object.entries(r.skill || {})) if (num(sheet.skills && sheet.skills[s]) < n) return `${SKILLS[s].name} ${n}`;
  if (r.branch) { const k = have.filter((g) => featById(g) && featById(g).branch === f.branch).length; if (k < r.branch) return `${r.branch} other ${BRANCHES[f.branch]} feat${r.branch > 1 ? 's' : ''}`; }
  return '';
}
// stats.js source 'feats'
export function featContribs(feats) {
  const out = {};
  for (const id of feats || []) { const f = featById(id); if (f) for (const [k, v] of Object.entries(f.stats || {})) out[k] = (out[k] || 0) + v; }
  return round2(out);
}
// the requirement line of a feat for the UI ("Voice 6 · Warding 20")
export function featReqText(f) {
  const r = f.req || {}, p = [];
  if (r.lvl) p.push(`level ${r.lvl}`);
  for (const [a, n] of Object.entries(r.attr || {})) p.push(`${ATTRS[a].name} ${n}`);
  for (const [s, n] of Object.entries(r.skill || {})) p.push(`${SKILLS[s].name} ${n}`);
  if (r.branch) p.push(`${r.branch} ${BRANCHES[f.branch]}`);
  return p.join(' · ') || 'none';
}

// A Scribe's price to unlearn a feat: 1 kg of ore or worked metal, else 1.5 kg of
// food. items: the pack's { id: { kind, kg } }. Returns { id, kg } or null.
export function unlearnPayment(items) {
  let food = null;
  for (const [id, it] of Object.entries(items || {})) {
    if (!it || !(it.kg > 0)) continue;
    if ((it.kind === 'ore' || it.kind === 'metal') && it.kg >= PROG.UNLEARN.ORE_KG - 1e-9) return { id, kg: PROG.UNLEARN.ORE_KG };
    if (!food && it.kind === 'food' && it.kg >= PROG.UNLEARN.FOOD_KG - 1e-9) food = { id, kg: PROG.UNLEARN.FOOD_KG };
  }
  return food;
}

// ===================== the character sheet =====================
const emptyFirsts = () => ({ words: [], recipes: [], ores: [], relics: [], rooms: [], cantors: 0 });
export class Sheet {
  constructor() {
    this.xp = 0;
    this.attrs = { sinew: 0, poise: 0, grit: 0, voice: 0 };
    this.skills = {};
    for (const id of SKILL_IDS) this.skills[id] = 0;
    this.feats = [];
    this.firsts = emptyFirsts();
    this.rep = {};
    this.playS = 0;            // play seconds (the clock repeats fade by)
    this.unlearnDay = -1;      // the game day a feat was last unlearned
    this.nights = 0;
    this.version = 0;          // bumped on every change (the UI redraws on it)
  }
  get level() { return levelFromXp(this.xp).level; }
  touch() { this.version++; }
  attrFree() { return Math.max(0, attrPointsAt(this.level) - ATTR_IDS.reduce((s, a) => s + this.attrs[a], 0)); }
  featFree() { return Math.max(0, featPicksAt(this.level) - this.feats.length); }
  rank(id) { return Math.floor(num(this.skills[id])); }

  // Experience for an act. opts: { key (repeat key), danger (foe level), raw (no
  // diminishing) }. Returns { xp (gained), levels (levels gained), level }.
  addXp(amount, opts = {}) {
    let a = Math.max(0, num(amount));
    if (!a) return { xp: 0, levels: 0, level: this.level };
    if (!opts.raw) {
      if (opts.key) { a *= repeatMul(this.rep, opts.key, this.playS); recordRepeat(this.rep, opts.key, this.playS); this.trimRep(); }
      if (opts.danger !== undefined) a *= gapMul(this.level, opts.danger);
    }
    a = Math.max(0, Math.round(a));
    const L0 = this.level;
    this.xp = Math.min(XP_CAP, this.xp + a);
    const L1 = this.level;
    if (a) this.touch();
    return { xp: a, levels: L1 - L0, level: L1 };
  }
  // Use of a skill. Returns { from, to, rankUp } (rankUp: the new whole rank, or 0).
  gainSkill(id, units, challenge = 1, key = null) {
    if (!SKILLS[id]) return { from: 0, to: 0, rankUp: 0 };
    let u = units;
    if (key) { u *= repeatMul(this.rep, key, this.playS); recordRepeat(this.rep, key, this.playS); this.trimRep(); }
    const from = num(this.skills[id]);
    const to = skillGain(from, u, challenge);
    this.skills[id] = to;
    if (to !== from) this.touch();
    return { from, to, rankUp: Math.floor(to) > Math.floor(from) ? Math.floor(to) : 0 };
  }
  spendAttr(a) {
    if (!ATTRS[a] || this.attrFree() < 1 || this.attrs[a] >= PROG.ATTR_MAX) return false;
    this.attrs[a]++; this.touch();
    return true;
  }
  // Take a feat. Returns { ok, reason, feat }.
  chooseFeat(id) {
    if (this.featFree() < 1) return { ok: false, reason: 'no feat is due' };
    const why = featBlocker(this.sheetView(), id);
    if (why) return { ok: false, reason: why };
    this.feats.push(id); this.touch();
    return { ok: true, feat: featById(id) };
  }
  // Unlearn a feat (a trusted Scribe, once a game day). Returns { ok, reason }.
  // A feat others depend on (by branch count) is refused: unlearn those first.
  unlearnFeat(id, day) {
    if (!this.feats.includes(id)) return { ok: false, reason: 'not yours' };
    if (this.unlearnDay === day) return { ok: false, reason: 'once a day' };
    const rest = this.feats.filter((g) => g !== id);
    for (const g of rest) {
      const f = featById(g), need = f && f.req && f.req.branch;
      if (need && rest.filter((x) => x !== g && featById(x) && featById(x).branch === f.branch).length < need) return { ok: false, reason: `${f.name} rests on it` };
    }
    this.feats = rest; this.unlearnDay = day; this.touch();
    return { ok: true, feat: featById(id) };
  }
  sheetView() { return { level: this.level, attrs: this.attrs, skills: this.skills, feats: this.feats }; }
  // a first time (words, recipes, ores, relics, rooms): true when new (and records it)
  first(kind, key) {
    const list = this.firsts[kind];
    if (!Array.isArray(list)) return false;
    const k = String(key);
    if (list.includes(k)) return false;
    list.push(k);
    const keep = kind === 'rooms' ? PROG.ROOMS_KEEP : PROG.KEYS_KEEP;
    if (list.length > keep) list.splice(0, list.length - keep);
    this.touch();
    return true;
  }
  trimRep() {
    const ks = Object.keys(this.rep);
    if (ks.length <= PROG.KEYS_KEEP) return;
    ks.sort((a, b) => this.rep[a][1] - this.rep[b][1]);
    for (const k of ks.slice(0, ks.length - PROG.KEYS_KEEP)) delete this.rep[k];
  }

  toJSON() {
    const rep = {};
    for (const [k, [n, t]] of Object.entries(this.rep)) { const c = repeatCount(this.rep, k, this.playS); if (c > 0.02) rep[k] = [+n.toFixed(3), +t.toFixed(1)]; }
    const sk = {};
    for (const id of SKILL_IDS) sk[id] = +num(this.skills[id]).toFixed(3);
    return { v: PROG.VERSION, xp: Math.round(this.xp), attrs: { ...this.attrs }, skills: sk, feats: [...this.feats], firsts: this.firsts, rep, playS: Math.round(this.playS), unlearnDay: this.unlearnDay, nights: this.nights };
  }
  // A sheet from saved data; anything broken or unknown is dropped, never thrown.
  static fromJSON(o) {
    const s = new Sheet();
    if (!o || typeof o !== 'object' || num(o.v) > PROG.VERSION || num(o.v) < 1) return s;
    s.xp = clamp(Math.round(num(o.xp)), 0, XP_CAP);
    const L = s.level;
    if (o.attrs && typeof o.attrs === 'object') {
      let left = attrPointsAt(L);
      for (const a of ATTR_IDS) { const n = clamp(Math.floor(num(o.attrs[a])), 0, Math.min(PROG.ATTR_MAX, left)); s.attrs[a] = n; left -= n; }
    }
    if (o.skills && typeof o.skills === 'object') for (const id of SKILL_IDS) s.skills[id] = clamp(num(o.skills[id]), 0, PROG.SKILL_MAX);
    if (Array.isArray(o.feats)) {
      const picks = featPicksAt(L);
      for (const id of o.feats) {
        if (s.feats.length >= picks) break;
        if (typeof id === 'string' && featById(id) && !s.feats.includes(id) && !featBlocker({ level: L, attrs: s.attrs, skills: s.skills, feats: s.feats }, id)) s.feats.push(id);
      }
    }
    const f = o.firsts && typeof o.firsts === 'object' ? o.firsts : {};
    for (const k of ['words', 'recipes', 'ores', 'relics', 'rooms']) if (Array.isArray(f[k])) s.firsts[k] = f[k].filter((x) => typeof x === 'string' || Number.isFinite(x)).map(String).slice(-(k === 'rooms' ? PROG.ROOMS_KEEP : PROG.KEYS_KEEP));
    s.firsts.cantors = Math.max(0, Math.floor(num(f.cantors)));
    s.playS = Math.max(0, num(o.playS));
    if (o.rep && typeof o.rep === 'object') for (const [k, e] of Object.entries(o.rep)) if (Array.isArray(e) && Number.isFinite(+e[0]) && Number.isFinite(+e[1]) && +e[0] > 0) s.rep[k] = [+e[0], Math.min(+e[1], s.playS)];
    s.trimRep();
    s.unlearnDay = Number.isFinite(+o.unlearnDay) ? Math.floor(+o.unlearnDay) : -1;
    s.nights = Math.max(0, Math.floor(num(o.nights)));
    return s;
  }
}

// ---------- saving: per planet and per mode ----------
export const progKey = (fp, mode) => `planet-sim-prog-v${PROG.VERSION}-${fp}-${mode === 'survival' ? 'survival' : 'creative'}`;
export function loadSheet(storage, fp, mode) {
  if (!storage || !fp) return new Sheet();
  try { return Sheet.fromJSON(JSON.parse(storage.getItem(progKey(fp, mode)) || 'null')); } catch { return new Sheet(); }
}
export function saveSheet(storage, fp, mode, sheet) {
  if (!storage || !fp || !sheet) return false;
  try { storage.setItem(progKey(fp, mode), JSON.stringify(sheet.toJSON())); return true; } catch { return false; }
}

// the dig unit of a scoop or chip of mineral mn
export const digUnits = (mn) => SKILL_UNITS.DIG_BASE + SKILL_UNITS.DIG_HARD * clamp(num((MINERALS[mn] || {}).hardness, 0.1), 0, 1);

function round2(o) {
  for (const k of Object.keys(o)) { o[k] = Math.round(o[k] * 1000) / 1000; if (!o[k]) delete o[k]; }
  return o;
}
