// CALLINGS (pure; tests/callings.test.mjs): what you were before you came down
// the river, chosen once when a Survival run starts. One calling per feat branch
// (progmath.js BRANCHES), each with one early weapon from the existing list
// (itemtables.js bases, weaponmath.js WEAPONS) and its ammunition if it shoots,
// so nobody starts unarmed; everything else in Survival is still earned.
// RPG.md "Callings" has the design; callingsui.js is the browser side.
//
// - The weapon is a plain-rarity item of its base's own item level, put in the
//   main hand; arrows or sling stones go into the pack as ordinary items.
// - The calling also gives a few ranks in the skill of its weapon (CALLING_GAME)
//   and nothing else: no attribute, no feat, no stat bonus beyond the weapon's.
// - Saved per planet and per mode ('planet-sim-calling-v1-<fp>-survival'):
//   { v, id, granted, t }. A missing, broken or newer save loads as "not chosen"
//   and never throws. A new Survival run (the body's run starting afresh) forgets
//   it, so the picker shows again; falls keep it (falls never touch gear).
// - Creative has no calling: it already has everything.
//
// Why these weapons: they are the five early bases (item level 1-4, stone and
// wood, crafted with no forge). The Stone Axe is left out on purpose: it is also
// the felling tool the first hour asks you to make, and owning one would tick
// that step for you.

import { baseById } from './itemtables.js';
import { makeItem } from './itemmath.js';
import { ARROW_KG, SLING } from './weaponmath.js';

const num = (x, d = 0) => (Number.isFinite(+x) ? +x : d);

// ===================== CALLING_GAME: game numbers, not measurements =====================
export const CALLING_GAME = {
  VERSION: 1,
  DEFAULT: 'warden',          // closing the picker without choosing
  EARLY_ILVL: 4,              // the highest item level a starting weapon may have
  SKILL_RANKS: 5,             // ranks in the weapon's own skill (progmath.js SKILLS)
  ARROWS: 12,                 // half a sheaf: medieval archers were issued arrows by the sheaf of 24
  SLING_STONES: 8,            // a pouch of river-rounded stones
};

// Ammunition masses (measurements, weaponmath.js): a flint-headed arrow ~30 g
// (ARROW_KG); a sling stone of radius SLING.STONE_R (2.8 cm) in granite
// (2,700 kg/m3, bodies.js DENSITY): 4/3 pi r^3 x 2,700 = ~0.25 kg, the stone the
// sling's figures are for (SLING.M_REF; sling trials use 50-250 g stones).
const GRANITE = 2700;
export const SLING_STONE_KG = Math.round(GRANITE * (4 / 3) * Math.PI * SLING.STONE_R ** 3 * 1000) / 1000;
// The pack items they go into: the ids weapons.js and harvest.js already read
// (arrows by 'arrows'; sling stones: any 'rubble' whose id ends in 'stones').
export const AMMO = {
  arrows: { id: 'arrows', name: 'Arrows (flint)', kind: 'ammo', each: ARROW_KG.arrows, n: CALLING_GAME.ARROWS, word: 'flint arrows' },
  sling_stones: { id: 'sling stones', name: 'Sling stones', kind: 'rubble', each: SLING_STONE_KG, n: CALLING_GAME.SLING_STONES, word: 'sling stones' },
};

// ===================== the six callings (ids match BRANCHES) =====================
export const CALLINGS = [
  { id: 'warden', name: 'Seal-sworn', weapon: 'fire_spear', ammo: null, skill: 'hafts',
    line: 'You swore at a waystation hearth and hardened your spear in its embers.' },
  { id: 'scribe', name: 'Margin-reader', weapon: 'stone_knife', ammo: null, skill: 'blades',
    line: 'Ink under your nails, and a knapped flake for cutting quills and worse.' },
  { id: 'hunter', name: 'Fell-tracker', weapon: 'self_bow', ammo: 'arrows', skill: 'bows',
    line: 'You followed stags across the high fells and learned to wait for the wind.' },
  { id: 'smith', name: 'Ash-hand', weapon: 'club', ammo: null, skill: 'hafts',
    line: 'A charcoal-burner\'s child. Root-wood in your fist until a forge is lit.' },
  { id: 'builder', name: 'Roadwright', weapon: 'sling', ammo: 'sling_stones', skill: 'bows',
    line: 'You walked the Founders\' broken roads with a sling and a pouch of river stones.' },
  { id: 'choir', name: 'Wink-born', weapon: 'stone_knife', ammo: null, skill: 'blades',
    line: 'Born while the Eye was shut. You still hear what sang over your cradle.' },
];
const CALLING_MAP = new Map(CALLINGS.map((c) => [c.id, c]));
export const callingById = (id) => CALLING_MAP.get(id) || null;
export const CALLING_IDS = CALLINGS.map((c) => c.id);

// what a calling starts with, for the picker and the Character section
export function callingKit(id) {
  const c = callingById(id);
  if (!c) return null;
  const b = baseById(c.weapon);
  const a = c.ammo ? AMMO[c.ammo] : null;
  return {
    weapon: c.weapon, weaponName: b ? b.name : c.weapon, weaponKg: b ? b.kg : 0,
    ammo: a ? { id: a.id, name: a.name, kind: a.kind, n: a.n, kg: Math.round(a.each * a.n * 1000) / 1000, word: a.word } : null,
    skill: c.skill, ranks: CALLING_GAME.SKILL_RANKS,
  };
}
// "Fire-hardened Spear" / "Self Bow, 12 flint arrows"
export function kitText(id) {
  const k = callingKit(id);
  if (!k) return '';
  return k.ammo ? `${k.weaponName}, ${k.ammo.n} ${k.ammo.word}` : k.weaponName;
}

// ===================== granting =====================
// Put the calling's kit in: the weapon as a plain item, worn in the main hand,
// and the ammunition in the pack. gear: a gear.js Gear; pack: anything with
// items {} (and _add, as pack.js has). Returns { item, ammo, worn } or null for
// an unknown calling. If the gear is full the item is returned unworn and not
// added (worn: false, added: false): the caller drops it at your feet.
export function grantCalling(gear, pack, id, rnd = Math.random) {
  const c = callingById(id);
  const b = c && baseById(c.weapon);
  if (!c || !b || !gear) return null;
  const item = makeItem({ base: c.weapon, ilvl: b.ilvl, rarity: 'plain', rnd });
  if (!item) return null;
  const added = gear.add(item);
  let worn = false;
  if (added) worn = !!gear.equip(item.uid, 'main').ok;
  let ammo = null;
  const a = c.ammo ? AMMO[c.ammo] : null;
  if (a && pack && pack.items) {
    const kg = a.each * a.n;
    if (typeof pack._add === 'function') pack._add(a.id, a.name, a.kind, kg);
    else { const it = pack.items[a.id] || (pack.items[a.id] = { name: a.name, kind: a.kind, kg: 0 }); it.kg += kg; }
    pack.dirty = true;
    ammo = { id: a.id, n: a.n, kg };
  }
  return { item, ammo, worn, added };
}

// ===================== saving: per planet and per mode =====================
export const callingKey = (fp, mode) => `planet-sim-calling-v${CALLING_GAME.VERSION}-${fp}-${mode === 'survival' ? 'survival' : 'creative'}`;
// The saved calling { id, granted, t } or null (not chosen; broken, unknown or newer saves too).
export function readCalling(o) {
  if (!o || typeof o !== 'object' || num(o.v) !== CALLING_GAME.VERSION) return null;
  if (typeof o.id !== 'string' || !callingById(o.id)) return null;
  return { id: o.id, granted: !!o.granted, t: Math.max(0, num(o.t)) };
}
export function loadCalling(storage, fp, mode) {
  if (!storage || !fp) return null;
  try { return readCalling(JSON.parse(storage.getItem(callingKey(fp, mode)) || 'null')); } catch { return null; }
}
export function saveCalling(storage, fp, mode, rec) {
  if (!storage || !fp || !rec || !callingById(rec.id)) return false;
  try { storage.setItem(callingKey(fp, mode), JSON.stringify({ v: CALLING_GAME.VERSION, id: rec.id, granted: !!rec.granted, t: Math.round(num(rec.t)) })); return true; } catch { return false; }
}
export function clearCalling(storage, fp, mode) {
  if (!storage || !fp) return false;
  try { if (storage.removeItem) storage.removeItem(callingKey(fp, mode)); else storage.setItem(callingKey(fp, mode), 'null'); return true; } catch { return false; }
}
// Should the picker show? Only in Survival, once the run has started, and only
// while nothing is saved for this planet (saves from before callings included).
export const needsPicker = (mode, runStarted, saved) => mode === 'survival' && !!runStarted && !saved;
