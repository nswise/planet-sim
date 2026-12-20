// LOOT: what the dead and the deep give (pure; tests/items.test.mjs). It extends
// weaponmath.js LOOT (materials: rations, wrought iron, hides), which stays as it
// is: most kills give materials, a piece of gear is an event, a relic is rare.
// items.js adds the gear to the body's loot, searched with E as before.
//
// Item level (ilvl) comes from the creature (a wolf is low, trolls and horrors
// high), raised by how far you are from the Warden waystation (the wild gets
// worse away from the road) and by the local Gloam strength (where the Choir's
// breath runs thick, what walks there is older).

import { GAME, baseById } from './itemtables.js';
import { makeItem, pickBase, rollRarity, pickWeighted } from './itemmath.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ===================== GAME (loot): game numbers, not measurements =====================
export const LOOT_GAME = {
  // the creature's own item level
  ILVL: {
    wolf: 4, stag: 2, raven: 1, trout: 1,
    pilgrim: 3, traveller: 6, villager: 3, scribe: 8, scout: 10, warden: 14, elf: 14, dwarf: 16, heard_cantor: 20,
    goblin: 6, orc: 18, wight: 24, giant_spider: 22, troll: 32,
    choir_stalker: 36, mi_go: 38, star_spawn: 46, shoggoth: 50,
  },
  KM_PER_LVL: 2, KM_MAX_LVL: 8,     // +1 ilvl per 2 km from the waystation, up to +8
  GLOAM_FROM: 0.4, GLOAM_LVL: 8,    // up to +8 ilvl as the local Gloam goes from 0.4 to 1
  // chance a kill gives one piece of gear (animals carry none: a wolf only
  // sometimes has something in its gut)
  DROP: {
    wolf: 0.02, pilgrim: 0.05, traveller: 0.06, villager: 0.04, scribe: 0.08, scout: 0.1, warden: 0.12, elf: 0.1, dwarf: 0.14,
    heard_cantor: 0.14, goblin: 0.08, orc: 0.12, wight: 0.15, giant_spider: 0.06, troll: 0.25,
    choir_stalker: 0.2, mi_go: 0.22, star_spawn: 0.35, shoggoth: 0.4,
  },
  CHOIR_SOURCES: new Set(['choir_stalker', 'mi_go', 'star_spawn', 'shoggoth', 'heard_cantor']),
  // what each kind tends to carry (base kinds, weights)
  KINDS: {
    wolf: [['jewel', 1]],
    warden: [['armour', 5], ['weapon', 3], ['shield', 2], ['jewel', 1]],
    scout: [['armour', 4], ['weapon', 3], ['cloak', 1], ['jewel', 1]],
    dwarf: [['armour', 5], ['weapon', 2], ['shield', 2], ['jewel', 1]],
    elf: [['armour', 3], ['weapon', 3], ['cloak', 2], ['jewel', 2]],
    scribe: [['focus', 3], ['jewel', 3], ['cloak', 1]],
    heard_cantor: [['focus', 3], ['jewel', 3], ['cloak', 1]],
    horror: [['jewel', 3], ['focus', 1], ['armour', 1], ['weapon', 1]],
    default: [['armour', 4], ['weapon', 3], ['shield', 1], ['cloak', 1], ['jewel', 1]],
  },
  // the buried cache (digging deep in Founder ground)
  CACHE_DEPTH_M: 3, CACHE_P: 0.004, CACHE_ORICHALCUM_MUL: 3, CACHE_GLOAM: 0.6,
};
const LG = LOOT_GAME;

// The item level of a kill. ctx: { kmFromWaystation, gloam (0..1) }
export function lootIlvl(creatureId, ctx = {}) {
  const base = LG.ILVL[creatureId] ?? 8;
  const km = Math.max(0, +ctx.kmFromWaystation || 0);
  const fromKm = Math.min(LG.KM_MAX_LVL, Math.floor(km / LG.KM_PER_LVL));
  const g = clamp(((+ctx.gloam || 0) - LG.GLOAM_FROM) / (1 - LG.GLOAM_FROM), 0, 1);
  return clamp(Math.round(base + fromKm + g * LG.GLOAM_LVL), 1, GAME.ILVL_MAX);
}
const kindOf = (id, horror) => LG.KINDS[id] || (horror ? LG.KINDS.horror : LG.KINDS.default);
// The rarity weights for a source (Choir-touched x5 from horrors and the Heard).
export function rarityWeights(creatureId) {
  const w = { ...GAME.RARITY_W };
  if (LG.CHOIR_SOURCES.has(creatureId)) w.choir *= GAME.CHOIR_SOURCE_MUL;
  return w;
}
// One roll for a kill: an item or null. ctx: { kmFromWaystation, gloam, horror }
export function rollKillDrop(creatureId, ctx, rnd = Math.random) {
  const p = LG.DROP[creatureId] || 0;
  if (!(rnd() < p)) return null;
  return rollGear(creatureId, lootIlvl(creatureId, ctx), rnd, ctx && ctx.horror);
}
// A piece of gear a source would carry, at ilvl.
export function rollGear(creatureId, ilvl, rnd = Math.random, horror = false) {
  const rarity = rollRarity(rarityWeights(creatureId), ilvl, rnd);
  const kind = pickWeighted(kindOf(creatureId, horror), rnd) || 'armour';
  if (rarity === 'relic') {
    const it = makeItem({ rarity: 'relic', ilvl, rnd });
    if (it) return it;
  }
  const base = pickBase(ilvl, rnd, (b) => b.kind === kind) || pickBase(ilvl, rnd);
  if (!base) return null;
  return makeItem({ base: base.id, ilvl, rarity: rarity === 'relic' ? 'storied' : rarity, rnd });
}

// ---------- the buried cache ----------
// Founder ground: where the Gloam runs thick (>= CACHE_GLOAM) or orichalcum (the
// Founders' blood) comes up with the spoil. One chance per scoop dug deeper
// than CACHE_DEPTH_M. ctx: { depth (m), gloam, orichalcum (bool) }
export function cacheChance(ctx = {}) {
  if (!((+ctx.depth || 0) >= LG.CACHE_DEPTH_M)) return 0;
  const founder = (+ctx.gloam || 0) >= LG.CACHE_GLOAM || !!ctx.orichalcum;
  if (!founder) return 0;
  return LG.CACHE_P * (ctx.orichalcum ? LG.CACHE_ORICHALCUM_MUL : 1);
}
// What a cache holds: one or two old pieces, better than a kill (storied or a relic).
export function rollCache(ilvl, rnd = Math.random) {
  const out = [];
  const lvl = clamp(Math.round(ilvl), GAME.RELIC_MIN, GAME.ILVL_MAX);
  const relic = rnd() < 0.2 ? makeItem({ rarity: 'relic', ilvl: lvl, rnd }) : null;
  if (relic) out.push(relic);
  const n = relic ? 1 : 1 + (rnd() < 0.4 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const kind = pickWeighted([['jewel', 3], ['armour', 2], ['focus', 2], ['weapon', 1]], rnd);
    const b = pickBase(lvl, rnd, (x) => x.kind === kind) || pickBase(lvl, rnd);
    if (b) out.push(makeItem({ base: b.id, ilvl: lvl, rarity: rnd() < 0.6 ? 'storied' : 'marked', rnd }));
  }
  return out;
}
export const knownBase = (id) => !!baseById(id);
