// ITEMS: the data tables of the item layer (RPG.md). Pure data and small
// builders; no browser. itemmath.js rolls and names items from them,
// lootmath.js drops them, itemcraft.js makes them.
//
// Real figures (masses, protection) are cited beside them. Game numbers that
// are not measurements are all in GAME, the one marked table below.
//
// Sources for masses and protection (approximate, rounded):
//   - Mail shirts (hauberks) of the 13th-14th c. weigh ~9-12 kg; a mail coif
//     ~1.5-2.5 kg; a pair of mail chausses ~4 kg. A padded gambeson or aketon
//     ~2.5-4 kg. A steel breastplate ~6-8 kg; a full plate harness 15-25 kg;
//     a bascinet helm 2-3.5 kg; plate gauntlets ~1-1.5 kg a pair (Royal
//     Armouries collection notes; A. Williams, The Knight and the Blast
//     Furnace, 2003).
//   - Protection: arrow tests (Williams 2003, and later replications) find a
//     bodkin arrow needs ~80-120 J to get through mail over padding, and far
//     more (> 150-200 J) for 1.5-2 mm of hardened steel plate; mail and plate
//     both pass blunt trauma much more readily than cuts. Thick linen gambesons
//     (20+ layers) stop most arrows below ~40-50 J and soften blunt blows.
//     Rawhide and vegetable-tanned leather 3-5 mm stop slashes from light
//     blades but little else. We turn these into one number per edge:
//     the blow energy A (J) the armour halves (stats.js armourHp).
//   - Round shields of the Viking age (reconstructions from Gokstad and
//     Trelleborg finds): 80-90 cm of planks with a hide facing, 3.5-5.5 kg.
//     Bucklers ~1-1.5 kg; heater shields ~2.5-4 kg.
//   - Clothing insulation: ASHRAE 55 garment tables put a heavy quilted jacket
//     at ~0.4-0.5 clo, a leather jacket ~0.3-0.35, trousers ~0.2-0.25, gloves
//     and caps ~0.05-0.1; metal armour adds almost nothing. BODY.CLO (1.8)
//     already counts ordinary outdoor clothes, so armour adds only part of it.

import { WEAPONS } from './weaponmath.js';

// ===================== GAME: game numbers (not measurements) =====================
export const GAME = {
  // share of blows that land on each slot's region (the rest: face, neck, gaps)
  COVER: { head: 0.12, body: 0.38, hands: 0.07, legs: 0.3, feet: 0.05 },
  // clothing insulation a piece adds, as a share of its material's body figure
  CLO_SHARE: { head: 0.3, body: 1, hands: 0.2, legs: 0.5, feet: 0.3 },
  // rarity weights of a gear drop (lootmath.js); relics need ilvl >= RELIC_MIN
  RARITY_W: { plain: 58, marked: 28, storied: 9, relic: 1, choir: 4 },
  RELIC_MIN: 18,
  CHOIR_SOURCE_MUL: 5,            // horrors and Heard Cantors: Choir-touched x5
  AFFIXES: { marked: [1, 2], storied: [3, 5] },
  MAX_PRE: 3, MAX_SUF: 3,
  CHOIR_STRONG: 1.5,              // a Choir-touched affix: x1.5 the top tier's best
  QUALITY_MAX: 20,                // % added to a base's own figures
  ILVL_MAX: 60,
  // crafting stations: rarity weights and quality of a crafted item
  STATION: {
    0: { name: 'by hand', w: { plain: 85, marked: 15, storied: 0 }, q: [0, 0], ilvl: 0 },
    1: { name: 'at a fire', w: { plain: 70, marked: 27, storied: 3 }, q: [0, 3], ilvl: 2 },
    2: { name: 'at a hearth', w: { plain: 60, marked: 33, storied: 7 }, q: [2, 6], ilvl: 4 },
    3: { name: 'at a forge', w: { plain: 45, marked: 40, storied: 15 }, q: [5, 10], ilvl: 8 },
  },
  CHOIR_SEAL_HEARD: 60,           // what applying a Gall Seal adds to the Heard meter
};

// ===================== slots =====================
export const SLOTS = ['main', 'off', 'head', 'body', 'hands', 'legs', 'feet', 'cloak', 'ring1', 'ring2', 'amulet'];
export const SLOT_NAMES = { main: 'Main hand', off: 'Off hand', head: 'Head', body: 'Body', hands: 'Hands', legs: 'Legs', feet: 'Feet', cloak: 'Cloak', ring1: 'Ring', ring2: 'Ring', amulet: 'Charm' };
// the slot an item of a base's kind goes into ('ring' fits ring1 or ring2)
export const slotFits = (baseSlot, slot) => baseSlot === slot || (baseSlot === 'ring' && (slot === 'ring1' || slot === 'ring2'));

// ===================== armour materials =====================
// A: blow energy halved (J) by edge where the piece covers; clo: insulation of
// a body piece of it; kgMul: mass against the class's table; ilvl: the item
// level from which it drops; salvage: [pack id, name, kind, share of mass back].
export const ARMOUR_MATS = {
  hide: { adj: 'Rawhide', cls: 'soft', A: { cut: 25, pierce: 15, blunt: 12 }, clo: 0.15, kgMul: 1, ilvl: 1, salvage: ['hide', 'Hide', 'hide', 0.5] },
  leather: { adj: 'Leather', cls: 'soft', A: { cut: 35, pierce: 20, blunt: 15 }, clo: 0.15, kgMul: 0.95, ilvl: 3, salvage: ['leather', 'Tanned leather', 'hide', 0.5] },
  gambeson: { adj: 'Linen', cls: 'padded', A: { cut: 60, pierce: 45, blunt: 70 }, clo: 0.3, kgMul: 1, ilvl: 5, salvage: ['linen', 'Linen', 'cloth', 0.5] },
  mail: { adj: 'Iron', cls: 'mail', A: { cut: 500, pierce: 90, blunt: 20 }, clo: 0, kgMul: 1, ilvl: 12, salvage: ['iron', 'Wrought iron', 'metal', 0.6] },
  lamellar: { adj: 'Iron', cls: 'scale', A: { cut: 400, pierce: 160, blunt: 45 }, clo: 0.02, kgMul: 1, ilvl: 16, salvage: ['iron', 'Wrought iron', 'metal', 0.6] },
  plate: { adj: 'Steel', cls: 'plate', A: { cut: 1500, pierce: 600, blunt: 80 }, clo: 0, kgMul: 1, ilvl: 24, salvage: ['steel', 'Steel', 'metal', 0.6] },
  // the mythical tiers (LORE.md): their own ores, the pick tiers that mine them
  stariron: { adj: 'Star-iron', cls: 'plate', A: { cut: 1600, pierce: 700, blunt: 90 }, clo: 0, kgMul: 1.05, ilvl: 34, salvage: ['star-iron', 'Star-iron (meteoric iron)', 'ore', 0.4], implicit: { horror_ward_pct: 8 }, dust: 0.01 },
  orichalcum: { adj: 'Orichalcum', cls: 'scale', nouns: { body: 'Scale Coat', head: 'Scale Helm', hands: 'Scale Gauntlets', legs: 'Scale Leggings' }, A: { cut: 700, pierce: 300, blunt: 60 }, clo: 0.02, kgMul: 0.8, ilvl: 38, salvage: ['orichalcum', 'Orichalcum', 'ore', 0.25], implicit: { cant_power_pct: 6, horror_ward_pct: 6 }, dust: 0.02 },
  dsilver: { adj: 'Drowned-silver', cls: 'mail', A: { cut: 500, pierce: 120, blunt: 25 }, clo: 0, kgMul: 1.05, ilvl: 36, salvage: ['drowned silver', 'Drowned silver', 'ore', 0.3], implicit: { horror_ward_pct: 14 }, dust: 0.01 },
  amber: { adj: 'Amber-lacquered', cls: 'soft', A: { cut: 120, pierce: 80, blunt: 40 }, clo: 0.15, kgMul: 1.1, ilvl: 34, salvage: ['blood amber', 'Blood amber', 'ore', 0.1], implicit: { health_regen: 1 }, dust: 0.01 },
  gloamstone: { adj: 'Gloamstone', cls: 'scale', nouns: { body: 'Brigandine', head: 'Studded Helm', hands: 'Studded Gauntlets', legs: 'Studded Leggings' }, A: { cut: 450, pierce: 200, blunt: 50 }, clo: -0.05, kgMul: 1, ilvl: 40, salvage: ['gloamstone', 'Gloamstone', 'ore', 0.2], implicit: { cant_power_pct: 8, gloam_draw_pct: -6 }, dust: 0.01 },
};
// kg of a piece by class and slot (see the sources above)
const CLASS_KG = {
  soft: { head: 0.4, body: 3.0, hands: 0.3, legs: 1.2, feet: 1.0 },
  padded: { head: 0.4, body: 3.5, hands: 0.25, legs: 1.5 },
  mail: { head: 2.0, body: 10.5, hands: 0.6, legs: 4.0 },
  scale: { head: 2.2, body: 11, hands: 0.9, legs: 3.5 },
  plate: { head: 2.8, body: 7.5, hands: 1.3, legs: 5.0, feet: 1.6 },
};
const CLASS_NOUN = {
  soft: { head: 'Cap', body: 'Jerkin', hands: 'Gloves', legs: 'Leggings', feet: 'Boots' },
  padded: { head: 'Coif', body: 'Gambeson', hands: 'Mitts', legs: 'Chausses' },
  mail: { head: 'Mail Coif', body: 'Hauberk', hands: 'Mail Mittens', legs: 'Mail Chausses' },
  scale: { head: 'Lamellar Helm', body: 'Lamellar Coat', hands: 'Splinted Gauntlets', legs: 'Splinted Leggings' },
  plate: { head: 'Helm', body: 'Breastplate', hands: 'Gauntlets', legs: 'Leg Harness', feet: 'Sabatons' },
};
const r2 = (x) => Math.round(x * 100) / 100;
function armourBases() {
  const out = [];
  for (const [mk, m] of Object.entries(ARMOUR_MATS)) {
    const kgs = CLASS_KG[m.cls];
    for (const slot of ['head', 'body', 'hands', 'legs', 'feet']) {
      if (!(slot in kgs)) continue;
      const cov = GAME.COVER[slot];
      const noun = (m.nouns && m.nouns[slot]) || CLASS_NOUN[m.cls][slot];
      const imp = {
        armour_cut: Math.round(m.A.cut * cov), armour_pierce: Math.round(m.A.pierce * cov), armour_blunt: Math.round(m.A.blunt * cov),
      };
      const clo = r2(m.clo * GAME.CLO_SHARE[slot]);
      if (clo) imp.cold_clo = clo;
      // the mythical metals' own virtue, shared out by how much of you the piece covers
      for (const [k, v] of Object.entries(m.implicit || {})) imp[k] = r2(v * cov / 0.38);
      const name = mk === 'hide' && slot === 'feet' ? 'Rawhide Turnshoes' : `${m.adj} ${noun}`;
      out.push({ id: `${mk}_${slot}`, name, slot, kind: 'armour', mat: mk, cls: m.cls, kg: r2(kgs[slot] * m.kgMul), ilvl: m.ilvl + (slot === 'body' ? 1 : 0), implicit: imp });
    }
  }
  return out;
}

// ===================== weapons (weaponmath.js WEAPONS keep their ids) =====================
const WEAPON_ILVL = { stone_knife: 1, stone_axe: 1, fire_spear: 1, club: 1, sling: 2, self_bow: 4, iron_spear: 10, seax: 10, steel_sword: 20, stariron_sword: 34, orichalcum_axe: 38, dsilver_spear: 36 };
const WEAPON_SALVAGE = {
  stone: ['stone', 'Stone', 'rubble', 0.6], wood: ['timber', 'Timber', 'timber', 0.6], iron: ['iron', 'Wrought iron', 'metal', 0.4],
  steel: ['steel', 'Steel', 'metal', 0.4], stariron: ['star-iron', 'Star-iron (meteoric iron)', 'ore', 0.3],
  orichalcum: ['orichalcum', 'Orichalcum', 'ore', 0.08], dsilver: ['drowned silver', 'Drowned silver', 'ore', 0.08],
};
function weaponBases() {
  return WEAPONS.map((w) => ({
    id: w.id, name: w.name, slot: 'main', kind: 'weapon', weapon: w.id, ranged: w.blow === 'shoot' || w.blow === 'sling',
    mat: w.mat, kg: w.kg, ilvl: WEAPON_ILVL[w.id] || 1, implicit: {}, salvageMat: WEAPON_SALVAGE[w.mat] || null,
    dust: w.mat === 'stariron' || w.mat === 'orichalcum' || w.mat === 'dsilver' ? 0.01 : 0,
  }));
}

// ===================== off hand, cloaks, rings and charms =====================
// shield_block: share of a blow a block with it stops (with a one-handed weapon)
const OTHER_BASES = [
  { id: 'round_shield', name: 'Round Shield', slot: 'off', kind: 'shield', mat: 'wood', kg: 4.5, ilvl: 1, implicit: { shield_block: 50 }, salvageMat: ['timber', 'Timber', 'timber', 0.5] },
  { id: 'buckler', name: 'Iron Buckler', slot: 'off', kind: 'shield', mat: 'iron', kg: 1.2, ilvl: 6, implicit: { shield_block: 32 }, salvageMat: ['iron', 'Wrought iron', 'metal', 0.5] },
  { id: 'heater_shield', name: 'Heater Shield', slot: 'off', kind: 'shield', mat: 'iron', kg: 3.0, ilvl: 12, implicit: { shield_block: 48, armour_pierce: 15 }, salvageMat: ['iron', 'Wrought iron', 'metal', 0.2] },
  { id: 'bone_tally', name: 'Bone Tally', slot: 'off', kind: 'focus', mat: 'bone', kg: 0.15, ilvl: 1, implicit: { cant_power_pct: 4 } },
  { id: 'tuning_bar', name: 'Iron Tuning Bar', slot: 'off', kind: 'focus', mat: 'iron', kg: 0.5, ilvl: 12, implicit: { cant_power_pct: 8 }, salvageMat: ['iron', 'Wrought iron', 'metal', 0.6] },
  { id: 'lodestar', name: 'Gloamstone Lodestar', slot: 'off', kind: 'focus', mat: 'gloamstone', kg: 0.4, ilvl: 30, implicit: { cant_power_pct: 14, gloam_draw_pct: -8 }, salvageMat: ['gloamstone', 'Gloamstone', 'ore', 0.4] },
  // the existing Hide Cloak keeps its id: +0.8 clo (bodymath.js HIDE_CLOAK_CLO, ASHRAE: a heavy cloak)
  { id: 'hide_cloak', name: 'Hide Cloak', slot: 'cloak', kind: 'cloak', mat: 'hide', kg: 2.5, ilvl: 1, implicit: { cold_clo: 0.8 }, salvageMat: ['hide', 'Hide', 'hide', 0.5] },
  { id: 'leather_cape', name: 'Oiled Leather Cape', slot: 'cloak', kind: 'cloak', mat: 'leather', kg: 2.0, ilvl: 5, implicit: { cold_clo: 0.5, armour_pierce: 4 }, salvageMat: ['leather', 'Tanned leather', 'hide', 0.5] },
  { id: 'quilted_mantle', name: 'Quilted Mantle', slot: 'cloak', kind: 'cloak', mat: 'gambeson', kg: 2.2, ilvl: 12, implicit: { cold_clo: 0.7, armour_blunt: 6 }, salvageMat: ['linen', 'Linen', 'cloth', 0.5] },
  // Founder seal-rings (a ring is 5-15 g) and Nail charms
  { id: 'iron_ring', name: 'Iron Seal-ring', slot: 'ring', kind: 'jewel', mat: 'iron', kg: 0.008, ilvl: 1, implicit: {} },
  { id: 'stariron_ring', name: 'Star-iron Seal-ring', slot: 'ring', kind: 'jewel', mat: 'stariron', kg: 0.01, ilvl: 24, implicit: { horror_ward_pct: 3 } },
  { id: 'orichalcum_ring', name: 'Orichalcum Seal-ring', slot: 'ring', kind: 'jewel', mat: 'orichalcum', kg: 0.012, ilvl: 30, implicit: { cant_power_pct: 3 }, dust: 0.005 },
  { id: 'iron_charm', name: 'Iron Nail Charm', slot: 'amulet', kind: 'jewel', mat: 'iron', kg: 0.03, ilvl: 1, implicit: {} },
  { id: 'amber_charm', name: 'Blood-amber Nail Charm', slot: 'amulet', kind: 'jewel', mat: 'amber', kg: 0.02, ilvl: 15, implicit: { health_regen: 0.5 } },
  { id: 'dsilver_charm', name: 'Drowned-silver Nail Charm', slot: 'amulet', kind: 'jewel', mat: 'dsilver', kg: 0.03, ilvl: 30, implicit: { heard_fade_pct: 8 }, dust: 0.005 },
];

export const BASES = [...weaponBases(), ...armourBases(), ...OTHER_BASES];
const BASE_MAP = new Map(BASES.map((b) => [b.id, b]));
export const baseById = (id) => BASE_MAP.get(id) || null;
export const isItemBase = (id) => BASE_MAP.has(id);
export const isWeaponBase = (id) => { const b = BASE_MAP.get(id); return !!b && b.kind === 'weapon'; };
// the affix group(s) of a base
export function groupsOf(b) {
  if (!b) return [];
  if (b.kind === 'weapon') return [b.ranged ? 'ranged' : 'melee', 'weapon', `slot:${b.slot}`];
  if (b.kind === 'armour') return ['armour', `slot:${b.slot}`];
  if (b.kind === 'shield') return ['shield', `slot:off`];
  if (b.kind === 'focus') return ['focus', `slot:off`];
  if (b.kind === 'cloak') return ['cloak', `slot:cloak`];
  return ['jewel', `slot:${b.slot}`];
}

// ===================== rarities (original names) =====================
// colours chosen to read on the drawers' dark blue-grey (#12161e)
export const RARITIES = {
  plain: { name: 'Plain', color: '#cfc8b8', rank: 0 },
  marked: { name: 'Marked', color: '#8fd3a0', rank: 1 },
  storied: { name: 'Storied', color: '#7fb4f2', rank: 2 },
  relic: { name: 'Founder Relic', color: '#eda65a', rank: 3 },
  choir: { name: 'Choir-touched', color: '#cf9fff', rank: 3 },
};
export const RARITY_ORDER = ['plain', 'marked', 'storied', 'relic', 'choir'];

// ===================== affixes =====================
// type: 'pre' | 'suf'; groups: which bases may roll it (groupsOf); w: weight;
// tiers: [minIlvl, lo, hi, name]. Names are adjectives (prefixes) or "of ..." (suffixes).
const T = (...t) => t;
export const AFFIXES = [
  // weapons
  { id: 'keen', type: 'pre', stat: 'melee_dmg_pct', groups: ['melee'], w: 100, tiers: [T(1, 5, 10, 'Keen'), T(10, 11, 18, 'Whetted'), T(20, 19, 28, 'Ward-tempered'), T(32, 29, 40, 'Founder-forged')] },
  { id: 'taut', type: 'pre', stat: 'ranged_dmg_pct', groups: ['ranged'], w: 100, tiers: [T(1, 5, 10, 'Taut'), T(10, 11, 18, 'True-strung'), T(22, 19, 30, 'Far-singing')] },
  { id: 'kindled', type: 'pre', stat: 'fire_dmg_flat', groups: ['melee'], w: 60, tiers: [T(6, 10, 25, 'Smouldering'), T(16, 26, 50, 'Kindled'), T(30, 51, 90, 'Forge-hearted')] },
  { id: 'quick', type: 'suf', stat: 'attack_speed_pct', groups: ['weapon'], w: 80, tiers: [T(1, 3, 6, 'of the Quick Hand'), T(12, 7, 11, 'of the Flicker'), T(26, 12, 16, 'of Deep Lightning')] },
  { id: 'seam', type: 'suf', stat: 'crit_chance', groups: ['weapon', 'jewel'], w: 70, tiers: [T(4, 2, 4, 'of the Seam'), T(14, 5, 8, 'of the Found Gap'), T(28, 9, 12, "of the Eye's Blind Spot")] },
  { id: 'warding', type: 'suf', stat: 'horror_dmg_pct', groups: ['weapon'], w: 60, tiers: [T(8, 10, 20, 'of Warding'), T(20, 21, 35, 'of the Nail'), T(34, 36, 55, "of Ossuar's Grief")] },
  // armour and shields
  { id: 'thick', type: 'pre', stat: 'armour', groups: ['armour', 'shield'], w: 100, tiers: [T(1, 8, 20, 'Thick'), T(10, 21, 45, 'Riveted'), T(22, 46, 80, 'Bulwark'), T(36, 81, 120, 'Seal-bound')] },
  { id: 'wadded', type: 'pre', stat: 'armour_blunt', groups: ['armour'], w: 70, tiers: [T(4, 10, 25, 'Wadded'), T(16, 26, 50, 'Deep-wadded'), T(30, 51, 80, 'Cushioned')] },
  { id: 'lined', type: 'pre', stat: 'cold_clo', groups: ['armour', 'cloak'], w: 70, tiers: [T(1, 0.05, 0.12, 'Lined'), T(10, 0.13, 0.25, 'Fur-lined'), T(24, 0.26, 0.4, 'Hearth-woven')] },
  { id: 'strapped', type: 'pre', stat: 'carry_kg', groups: ['slot:body', 'cloak'], w: 50, tiers: [T(4, 2, 4, 'Strapped'), T(18, 5, 8, 'Laden-wise')] },
  { id: 'hale', type: 'suf', stat: 'max_health', groups: ['armour', 'jewel', 'cloak'], w: 90, tiers: [T(1, 3, 6, 'of Hale Blood'), T(12, 7, 12, 'of the Long Watch'), T(26, 13, 20, 'of Iron Bones')] },
  { id: 'mending', type: 'suf', stat: 'health_regen', groups: ['armour', 'jewel'], w: 60, tiers: [T(6, 0.5, 1.5, 'of Mending'), T(18, 1.6, 3, 'of the Warm Hearth'), T(32, 3.1, 5, "of Founder's Blood")] },
  { id: 'ease', type: 'suf', stat: 'fatigue_pct', groups: ['armour', 'cloak', 'jewel'], w: 70, tiers: [T(4, -6, -3, 'of Ease'), T(16, -11, -7, 'of the Road'), T(30, -17, -12, 'of the Untiring')] },
  { id: 'wayfarer', type: 'suf', stat: 'move_speed_pct', groups: ['slot:feet', 'slot:legs'], w: 60, tiers: [T(8, 2, 4, 'of the Wayfarer'), T(22, 5, 7, 'of the Pathfinder')] },
  { id: 'boss', type: 'suf', stat: 'block_pct', groups: ['shield'], w: 90, tiers: [T(1, 3, 6, 'of the Boss'), T(14, 7, 12, 'of the Iron Rim')] },
  { id: 'seal', type: 'suf', stat: 'horror_ward_pct', groups: ['armour', 'shield', 'slot:amulet'], w: 40, tiers: [T(14, 3, 6, 'of the Seal'), T(30, 7, 12, 'of the Unbroken Ward')] },
  // the Choir's ear, the Cant
  { id: 'hushed', type: 'pre', stat: 'audibility_pct', groups: ['cloak', 'slot:feet', 'slot:amulet', 'focus'], w: 70, tiers: [T(6, -10, -5, 'Hushed'), T(18, -18, -11, 'Muffled'), T(32, -28, -19, 'Unheard')] },
  { id: 'forgetting', type: 'suf', stat: 'heard_fade_pct', groups: ['slot:head', 'jewel', 'focus'], w: 50, tiers: [T(8, 10, 20, 'of Forgetting'), T(24, 21, 35, 'of the Far Side')] },
  { id: 'voiced', type: 'pre', stat: 'cant_power_pct', groups: ['focus', 'jewel', 'slot:head'], w: 80, tiers: [T(1, 4, 8, 'Voiced'), T(12, 9, 15, 'Resonant'), T(28, 16, 24, 'Nail-tongued')] },
  { id: 'bell', type: 'suf', stat: 'cant_power_pct_SAAL', groups: ['focus', 'jewel'], w: 30, tiers: [T(10, 8, 15, 'of the Drowned Bell'), T(30, 16, 25, 'of the Bell Below')] },
  { id: 'mother', type: 'suf', stat: 'cant_power_pct_OUMBRA', groups: ['focus', 'jewel'], w: 30, tiers: [T(10, 8, 15, 'of the Hollow Mother'), T(30, 16, 25, "of Oumbra's Storm")] },
  { id: 'eye', type: 'suf', stat: 'cant_power_pct_ITHRAX', groups: ['focus', 'jewel'], w: 30, tiers: [T(10, 8, 15, 'of the Eye'), T(30, 16, 25, 'of the Unblinking')] },
  { id: 'thrift', type: 'suf', stat: 'gloam_draw_pct', groups: ['focus', 'jewel'], w: 50, tiers: [T(8, -10, -5, 'of Thrift'), T(24, -18, -11, 'of the Thin Wind')] },
  // work
  { id: 'delver', type: 'pre', stat: 'dig_speed_pct', groups: ['slot:hands', 'slot:ring'], w: 50, tiers: [T(1, 5, 10, "Delver's"), T(14, 11, 18, "Deep-delver's")] },
  { id: 'woodwise', type: 'pre', stat: 'fell_speed_pct', groups: ['slot:hands', 'slot:ring'], w: 50, tiers: [T(1, 5, 10, 'Woodwise'), T(14, 11, 18, "Forester's")] },
];
export const affixById = (id) => AFFIXES.find((a) => a.id === id) || null;

// Choir-touched drawbacks: [id, stat, lo, hi, text]
export const DRAWBACKS = [
  { id: 'ear', stat: 'heard_per_hour', lo: 4, hi: 10, text: 'the Choir hears you through it' },
  { id: 'loud', stat: 'audibility_pct', lo: 15, hi: 30, text: 'your Verses ring louder below' },
  { id: 'drink', stat: 'health_regen', lo: -1.5, hi: -0.5, text: 'it drinks a little of you' },
  { id: 'cold', stat: 'cold_clo', lo: -0.25, hi: -0.1, text: 'it is always cold' },
  { id: 'weary', stat: 'fatigue_pct', lo: 6, hi: 12, text: 'it weighs on more than the body' },
];
export const CHOIR_WORDS = ['Whispering', 'Humming', 'Listening', 'Bruised', 'Tide-dark'];
// a storied item's name: two parts from these, then the base's noun
export const NAME_A = ['Ash', 'Bell', 'Brine', 'Cinder', 'Dusk', 'Grave', 'Hollow', 'Rime', 'Seal', 'Tide', 'Ward', 'Wink', 'Gall', 'Ring', 'Ossuar', 'Gloam', 'Nail', 'Hearth'];
export const NAME_B = ['bane', 'bite', 'call', 'fall', 'hold', 'keep', 'mark', 'song', 'thorn', 'wake', 'watch', 'wane', 'veil', 'grip'];

// ===================== Founder relics: fixed affixes, a name, one line of lore =====================
export const RELICS = [
  { id: 'hollowgate_ring', base: 'iron_ring', name: 'Last Seal of Hollowgate', mods: { heard_fade_pct: 40, cant_power_pct: 10 }, lore: 'Worn by the last keeper of a ward that failed. It still remembers how to close.' },
  { id: 'ossuar_splinter', base: 'stariron_sword', name: "Ossuar's Splinter", mods: { horror_dmg_pct: 60, crit_chance: 6 }, lore: 'Ringfall from the First Moon, beaten into an edge. It is cold, and it is angry.' },
  { id: 'bell_clapper', base: 'club', name: 'The Drowned Clapper', mods: { melee_dmg_pct: 45, cant_power_pct_SAAL: 20 }, lore: 'Hauled from a flooded chapel. When it strikes, something far below answers.' },
  { id: 'founder_torc', base: 'amber_charm', name: 'Torc of Founder-Blood', mods: { max_health: 20, health_regen: 5 }, lore: 'Red-gold, warm against the throat, warmer when you bleed.' },
  { id: 'quiet_mantle', base: 'quilted_mantle', name: 'The Quiet Mantle', mods: { audibility_pct: -35, cold_clo: 0.3 }, lore: 'Quilted by Scribes who learned that the Choir listens to footsteps too.' },
  { id: 'eyeshut_visor', base: 'plate_head', name: 'Eye-shut Visor', mods: { heard_fade_pct: 30, armour: 40 }, lore: 'Its slit was cut to face away from the giant. It always does.' },
  { id: 'long_road', base: 'leather_feet', name: 'Boots of the Long Road', mods: { move_speed_pct: 8, fatigue_pct: -15 }, lore: 'A Warden walked these from the Nail to the Far Side and back, twice.' },
  { id: 'lantern_focus', base: 'lodestar', name: 'Lodestar of the First Lamp', mods: { cant_power_pct: 25, gloam_draw_pct: -20 }, lore: 'The Founders lit their roads with these. Most went dark when they died.' },
  { id: 'nail_shield', base: 'heater_shield', name: 'The Nail-kept Shield', mods: { block_pct: 15, armour: 60, horror_ward_pct: 15 }, lore: 'Its boss is a shard of the Nail. It has turned worse things than blades.' },
  { id: 'seventh_watch', base: 'gambeson_body', name: 'Gambeson of the Seventh Watch', mods: { armour: 30, cold_clo: 0.4, max_health: 10 }, lore: 'Seven Wardens died in it. The eighth lived, and kept the stitching.' },
  { id: 'ringfall_bracers', base: 'stariron_hands', name: 'Ringfall Gauntlets', mods: { armour: 40, melee_dmg_pct: 12, dig_speed_pct: 20 }, lore: 'Hammered from a single fallen stone, still pitted from the sky.' },
  { id: 'last_word', base: 'dsilver_charm', name: "The Founders' Last Word", mods: { cant_power_pct: 20, audibility_pct: -15 }, lore: 'A Nail charm with one word cut into it. Nobody living can read it aloud.' },
  { id: 'mother_ring', base: 'orichalcum_ring', name: 'Ring of the Hollow Daughter', mods: { cant_power_pct_OUMBRA: 30, fire_dmg_flat: 30 }, lore: 'Taken from a woman who came down the aurora and did not say from where.' },
];
export const relicById = (id) => RELICS.find((r) => r.id === id) || null;

// ===================== the creatures' blows on you =====================
// edge and energy (J) of each creature's blow, for armour (stats.js armourHp).
// Game figures set against the weapon model (weaponmath.js ARM_W): a one-handed
// blade cut ~140 J, a knife stab ~33-43 J (HOSDB 2007), a hammer two-handed
// ~250 J; a troll's or a Star-Spawn's blow far beyond any human's.
export const ATTACK_BLOWS = {
  wolf: { edge: 'pierce', J: 50 }, orc: { edge: 'cut', J: 160 }, goblin: { edge: 'pierce', J: 33 }, troll: { edge: 'blunt', J: 600 },
  wight: { edge: 'cut', J: 120 }, giant_spider: { edge: 'pierce', J: 45 }, warden: { edge: 'cut', J: 140 }, scout: { edge: 'pierce', J: 43 },
  dwarf: { edge: 'blunt', J: 250 }, elf: { edge: 'cut', J: 120 }, pilgrim: { edge: 'blunt', J: 60 }, traveller: { edge: 'blunt', J: 100 },
  villager: { edge: 'blunt', J: 60 }, scribe: { edge: 'blunt', J: 30 }, heard_cantor: { edge: 'blunt', J: 80 },
  choir_stalker: { edge: 'cut', J: 300 }, star_spawn: { edge: 'blunt', J: 800 }, mi_go: { edge: 'cut', J: 220 }, shoggoth: { edge: 'blunt', J: 1500 },
};
export const attackBlow = (id) => ATTACK_BLOWS[id] || { edge: 'blunt', J: 80 };

// ===================== crafting currencies (pack items, kind 'currency') =====================
// unit: kg of one; made at the workbench (itemcraft.js CURRENCY_RECIPES).
export const CURRENCIES = {
  binding: { id: 'mark of binding', name: 'Mark of Binding', unit: 0.02, does: 'adds one affix (a plain item becomes Marked)' },
  oil: { id: 'tempering oil', name: 'Tempering Oil', unit: 0.05, does: 'rerolls the values of its affixes' },
  salt: { id: 'unmaking salt', name: 'Unmaking Salt', unit: 0.1, does: 'rerolls all its affixes, keeping its rarity' },
  gall: { id: 'gall seal', name: 'Gall Seal', unit: 0.03, does: 'makes it Choir-touched: one strong affix and a drawback; the Choir hears it' },
  dust: { id: 'founder dust', name: 'Founder Dust', unit: 0.01, does: 'raises its quality (up to +20 %)' },
  scour: { id: 'drowned scour', name: 'Drowned Scour', unit: 0.03, does: 'scours one affix away' },
};
export const CURRENCY_LIST = Object.keys(CURRENCIES);
// salvage residues (pack items, kind 'essence')
export const ESSENCES = {
  ash: { id: 'ward-ash', name: 'Ward-ash', kind: 'essence' },
  dust: { id: 'founder dust', name: 'Founder Dust', kind: 'currency' },
  gall: { id: 'choir-gall', name: 'Choir-gall', kind: 'essence' },
};
