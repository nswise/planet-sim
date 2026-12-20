// ITEMS: crafting armour, shields, cloaks, Cant foci, seal-rings and charms, the
// leather they need, and the crafting currencies (pure; tests/items.test.mjs).
// crafting.js appends these recipes; items.js turns a finished `make` into a
// rolled item (better at a better station) and shows the armoury list.
//
// Figures (compressed in time, as all crafting is):
//   - Vegetable tanning: oak and other tanbarks hold ~10-12 % tannin; tanners
//     used roughly a hide's own weight of ground bark over a tanning, which took
//     months in pits. A wet hide loses ~30 % of its mass becoming leather.
//     Here: 8 kg of logs give 1 kg of stripped, ground bark; 1.4 kg hide and
//     1 kg bark give 1 kg of leather, in a warm vat by a fire.
//   - Mail: drawing and riveting the rings wastes metal (we take 1.3 kg of iron
//     per kg of mail); a hauberk took a smith and apprentice weeks.
//   - Plate: forging sheet and raising it loses ~30-40 % to scale and trimming
//     (1.4 kg of steel per kg of plate).
//   - Gambesons are quilted linen, 15-30 layers; linen comes here only from
//     salvaging padded gear (flax is not grown yet).

import { BASES, ARMOUR_MATS, CURRENCIES, ESSENCES, GAME } from './itemtables.js';
import { makeItem, pickWeighted } from './itemmath.js';
import { statGet } from './stats.js';   // RPG PROGRESSION hook (see progmath.js): crafting skill and feats

const ids = (...want) => want.map((w) => (id) => id === w);
const r1 = (x) => (x >= 1 ? Math.round(x * 10) / 10 : Math.round(x * 100) / 100);

// materials the new recipes take (crafting.js CRAFT_SOURCES and MAT_LABEL get these)
export const ITEM_SOURCES = {
  leather: ids('leather'), linen: ids('linen'), bark: ids('bark tannin'), salt: ids('salt'),
  wardash: ids('ward-ash'), gall: ids('choir-gall'),
};
export const ITEM_LABELS = { leather: 'leather', linen: 'linen', bark: 'ground bark', salt: 'rock salt', wardash: 'ward-ash', gall: 'choir-gall' };

// how each armour material is made: inputs per kg of the piece, fuel per kg,
// minutes per kg, station and tools
const MAKE = {
  hide: { in: [['hide', 1.3]], min: 20, needs: ['stone_knife'] },
  leather: { in: [['leather', 1.15]], min: 25, needs: ['stone_knife'] },
  gambeson: { in: [['linen', 0.95]], min: 40, needs: ['stone_knife'] },
  mail: { in: [['iron', 1.3]], fuel: 0.5, min: 30, forge: true },
  lamellar: { in: [['iron', 1.15], ['leather', 0.1]], fuel: 0.5, min: 25, forge: true },
  plate: { in: [['steel', 1.4]], fuel: 0.8, min: 30, forge: true },
  stariron: { in: [['stariron', 1.4]], fuel: 0.8, min: 35, forge: true },
  orichalcum: { in: [['steel', 0.6], ['orichalcum', 0.3], ['leather', 0.15]], fuel: 0.6, min: 35, forge: true },
  dsilver: { in: [['iron', 0.8], ['dsilver', 0.5]], fuel: 0.5, min: 30, forge: true },
  amber: { in: [['leather', 0.9], ['amber', 0.15]], fuel: 0.1, min: 30, heat: true },
  gloamstone: { in: [['leather', 0.3], ['iron', 0.5], ['gloamstone', 0.3]], fuel: 0.5, min: 35, forge: true, needs: ['gauntlets'] },
};
// shields, cloaks, foci, rings and charms
const OTHER = {
  round_shield: { in: [['timber', 5], ['hide', 0.6]], min: 60, needs: ['stone_knife'] },
  buckler: { in: [['iron', 1.6], ['timber', 0.2]], fuel: 1, min: 50, forge: true },
  heater_shield: { in: [['timber', 3], ['leather', 0.4], ['iron', 0.5]], fuel: 0.5, min: 70, forge: true },
  bone_tally: { in: [['stone', 0.2], ['meat', 0.5]], min: 20, needs: ['stone_knife'] },
  tuning_bar: { in: [['iron', 0.7]], fuel: 0.5, min: 40, heat: true },
  lodestar: { in: [['gloamstone', 0.5], ['iron', 0.1]], min: 60, needs: ['gauntlets'] },
  hide_cloak: null,                // crafting.js already has it (out: { gear: 'hide_cloak' })
  leather_cape: { in: [['leather', 2.3], ['meat', 0.3]], fuel: 0.1, min: 50, heat: true, needs: ['stone_knife'] },
  quilted_mantle: { in: [['linen', 2.0], ['leather', 0.2]], min: 70, needs: ['stone_knife'] },
  iron_ring: { in: [['iron', 0.05]], fuel: 0.2, min: 20, heat: true },
  stariron_ring: { in: [['stariron', 0.05]], fuel: 0.3, min: 30, forge: true },
  orichalcum_ring: { in: [['orichalcum', 0.04]], fuel: 0.3, min: 30, heat: true },
  iron_charm: { in: [['iron', 0.08]], fuel: 0.2, min: 20, heat: true },
  amber_charm: { in: [['amber', 0.05], ['iron', 0.02]], fuel: 0.1, min: 25, heat: true },
  dsilver_charm: { in: [['dsilver', 0.06]], fuel: 0.3, min: 30, heat: true },
};

function armouryRecipes() {
  const out = [];
  for (const b of BASES) {
    let m = null;
    if (b.kind === 'armour') {
      const k = MAKE[b.mat];
      if (!k) continue;
      m = { in: k.in.map(([mat, per]) => [mat, r1(per * b.kg)]), fuel: k.fuel ? r1(k.fuel * b.kg) : 0, min: Math.max(10, Math.round(k.min * b.kg)), forge: k.forge, heat: k.heat, needs: k.needs };
    } else if (b.kind !== 'weapon') {
      const k = OTHER[b.id];
      if (!k) continue;
      m = { ...k };
    } else continue;
    const r = { id: `make_${b.id}`, name: b.name, out: { make: b.id }, in: m.in, min: m.min, group: 'armoury', slot: b.slot, mat: b.mat };
    if (m.fuel) r.fuel = m.fuel;
    if (m.forge || m.heat || m.fuel) r.heat = true;
    if (m.forge) r.station = 'forge';
    if (m.needs) r.needs = m.needs;
    out.push(r);
  }
  return out;
}
const cur = (k, n = 1) => ({ item: { id: CURRENCIES[k].id, name: CURRENCIES[k].name, kind: 'currency', kg: r1(CURRENCIES[k].unit * n) } });
// tanning, then the six currencies
export const ITEM_RECIPES = [
  { id: 'bark_tannin', name: 'Ground bark (tanbark)', out: { item: { id: 'bark tannin', name: 'Ground bark', kind: 'material', kg: 1 } }, in: [['timber', 8]], needs: ['stone_knife'], min: 30 },
  { id: 'tan_leather', name: 'Tan leather', out: { item: { id: 'leather', name: 'Tanned leather', kind: 'hide', kg: 1 } }, in: [['hide', 1.4], ['bark', 1]], fuel: 0.3, heat: true, min: 180 },
  { id: 'cur_binding', name: CURRENCIES.binding.name, out: cur('binding'), in: [['wardash', 0.03], ['iron', 0.02]], needs: ['stone_knife'], min: 10, currency: 'binding' },
  { id: 'cur_oil', name: CURRENCIES.oil.name, out: cur('oil'), in: [['wardash', 0.02], ['meat', 0.3]], fuel: 0.1, heat: true, min: 20, currency: 'oil' },
  { id: 'cur_salt', name: CURRENCIES.salt.name, out: cur('salt'), in: [['wardash', 0.06], ['salt', 0.2]], min: 15, currency: 'salt' },
  { id: 'cur_gall', name: CURRENCIES.gall.name, out: cur('gall'), in: [['gall', 0.02], ['gloamstone', 0.05]], needs: ['gauntlets'], min: 30, currency: 'gall' },
  { id: 'cur_dust', name: `${CURRENCIES.dust.name} x5`, out: cur('dust', 5), in: [['orichalcum', 0.1]], min: 30, currency: 'dust' },
  { id: 'cur_scour', name: CURRENCIES.scour.name, out: cur('scour'), in: [['dsilver', 0.05], ['wardash', 0.01]], fuel: 0.1, heat: true, min: 15, currency: 'scour' },
  ...armouryRecipes(),
];

// ---------- stations ----------
export const FORGE_PREFAB = /forge|furnace|smithy|anvil/i;
export const HEARTH_PREFAB = /hearth/i;
export const PIT_PREFAB = /fire_?pit/i;
// The best crafting station within range of p: 0 none, 1 a fire pit, 2 a hearth, 3 a forge or furnace.
export function stationTier(items, p, range = 6) {
  let best = 0;
  for (const it of items || []) {
    const id = it.prefab || '';
    const t = FORGE_PREFAB.test(id) ? 3 : HEARTH_PREFAB.test(id) && !/ash_ring/.test(id) ? 2 : PIT_PREFAB.test(id) ? 1 : 0;
    if (t <= best) continue;
    const dx = it.pos.x - p.x, dy = it.pos.y - p.y, dz = it.pos.z - p.z;
    if (dx * dx + dy * dy + dz * dz <= range * range) best = t;
  }
  return best;
}
// Does the build have any forge prefab at all? (Until one exists, forge work
// takes any fire: items.js says so on the workbench.)
export const hasForgePrefab = (prefabs) => Object.keys(prefabs || {}).some((id) => FORGE_PREFAB.test(id));

// A crafted item: its rarity and quality follow the station; its level, the
// base's own plus the station's and craft_ilvl (progression, part B).
// craft: { quality, rarityPct } from progression (part B: Smithing, feats); read
// from the stats registry unless given (RPG PROGRESSION hook, see progmath.js).
export function craftedItem(baseId, tier, rnd = Math.random, craftIlvl = 0, craft = { quality: statGet('craft_quality'), rarityPct: statGet('craft_rarity_pct') }) {
  const S = GAME.STATION[Math.max(0, Math.min(3, tier | 0))];
  const rarity = pickWeighted(Object.entries(craftShift(S.w, craft && craft.rarityPct)), rnd) || 'plain';   // RPG PROGRESSION hook: craft_rarity_pct
  const q = Math.max(0, Math.min(20, S.q[0] + Math.floor(rnd() * (S.q[1] - S.q[0] + 1)) + Math.round((craft && craft.quality) || 0)));   // RPG PROGRESSION hook: craft_quality
  const b = BASES.find((x) => x.id === baseId);
  if (!b) return null;
  return makeItem({ base: baseId, ilvl: b.ilvl + S.ilvl + Math.max(0, Math.round(craftIlvl || 0)), rarity, quality: q, rnd });
}
// A station's rarity weights shifted by p % of craft luck: plain x (1 - p/200),
// marked x (1 + p/100), storied x (1 + p/50) (p = 30: by hand 85/15 -> 72/20; at a
// forge 45/40/15 -> 38/52/24). Game numbers.
export function craftShift(w, p = 0) {
  const k = Math.max(-50, Math.min(100, +p || 0));
  if (!k) return w;
  return { ...w, plain: (w.plain || 0) * (1 - k / 200), marked: (w.marked || 0) * (1 + k / 100), storied: (w.storied || 0) * (1 + k / 50) };
}
export { ESSENCES };
