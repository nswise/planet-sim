// SURVIVAL: simple crafting in the pack drawer (I). Pack materials become the
// tools and gear of digrates.js (picks by tier, the axe, the shovel, the
// Warded Gauntlets, the Gloam Lens), worked metal and glass, and the five
// mythical Ore Focuses of the Cant (CANT.md "Metallurgical Focuses").
//
// Pure (no browser, no three.js; tests/survival.test.mjs). survival.js shows it.
//
// How it works:
//   - A recipe takes kg of materials from the pack (matched as buildcost.js
//     matches building materials) when it starts, and gives its product when
//     it is done; cancelling gives everything back.
//   - Hot work (smelting, forging, glass) burns fuel and only goes on while a
//     placed fire pit or hearth (World Builder) is within HEAT_RANGE: you tend
//     the fire. Cold work (knapping, lashing, carving, polishing) goes on anywhere.
//   - Work runs in real time (1 s per s; setCraftSpeedMultiplier for spells,
//     better workshops or testing), shown with a progress bar; the job in hand
//     is saved per planet, so it carries on after a reload.
//   - Creative mode: everything is free and immediate (and #kit=all still grants all).
//   - Focuses are pack items ("Orichalcum focus", kind 'focus'): cant.js reads a
//     Verse's focus; in Survival a focus only counts while the pack holds it
//     (survival.js wraps the cast: hasFocus()).
//
// Real-ish figures (sources in brief):
//   - Bloomery iron: experimental smelts recover roughly 1 kg of iron bloom from
//     4-6 kg of good ore, burning about as much charcoal as ore or more (1:1 to
//     1.5:1 by mass), over several hours: 5 kg ore + 6 kg charcoal, 2 h, 1 kg iron.
//   - Steel by carburising and folding wrought iron loses 10-20 % to scale.
//   - A pick head is 2-3 kg of metal; an axe head 1.2-1.8 kg; a spade blade
//     with its socket ~2 kg; a hardwood haft 0.7-1 kg (we take the wood for it
//     with waste: 1-1.5 kg of timber).
//   - Forest glass (medieval): about 1 part sand to 2 parts plant ash; wood
//     ash is ~1 % of the wood burnt, so 1 kg of glass wants ~60 kg of timber
//     burnt to ash plus 0.6 kg of sand, melted at ~1,100-1,200 °C.
//   - Fuel is counted as charcoal: coal ~1:1 (similar heat, ~25-30 MJ/kg),
//     air-dry peat 0.45 (~15 MJ/kg), timber 0.2 (traditional earth kilns turn
//     ~15-25 % of the wood's mass into charcoal).

import { SOURCES } from './buildcost.js';
import { WEAPON_RECIPES, WEAPON_NAMES } from './weaponmath.js';   // WEAPONS: the weapon recipes (WEAPONS.md)
import { ITEM_RECIPES, ITEM_SOURCES, ITEM_LABELS } from './itemcraft.js';   // RPG ITEMS hook (see itemcraft.js, RPG.md): armour, leather, currencies

export const HEAT_RANGE = 6;          // m from a fire pit or hearth
export const HEAT_PREFAB = /fire_?pit|hearth|forge|furnace/i;
export const CRAFT_VERSION = 1;

const ids = (...want) => want.map((w) => (id) => id === w);
// what pays for each crafting material (in order of preference)
export const CRAFT_SOURCES = {
  ...SOURCES,
  iron: ids('iron', 'steel'),
  steel: ids('steel'),
  ironore: ids('iron ore'),
  stariron: ids('star-iron'),
  orichalcum: ids('orichalcum'),
  gloamstone: ids('gloamstone'),
  amber: ids('blood amber'),
  dsilver: ids('drowned silver'),
  sand: ids('sand'),
  tidal: ids('tidal crystal'),
  glass: ids('glass'),
  mushrooms: ids('mushrooms'),        // BODY: food (bodymath.js FOODS)
  hide: ids('hide'),                  // CREATURES: from a butchered stag or wolf (creaturehunt.js)
  meat: ids('raw meat'),
  ...ITEM_SOURCES,                    // RPG ITEMS hook (itemcraft.js): leather, linen, bark, salt, ward-ash, choir-gall
};
// fuel, as kg of charcoal per kg of each
export const FUEL = [['coal', 1], ['peat', 0.45], ['timber', 0.2]];
export const MAT_LABEL = {
  timber: 'timber', stone: 'stone', iron: 'iron', steel: 'steel', ironore: 'iron ore', stariron: 'star-iron',
  orichalcum: 'orichalcum', gloamstone: 'gloamstone', amber: 'blood amber', dsilver: 'drowned silver',
  sand: 'sand', tidal: 'tidal crystal', glass: 'glass', mushrooms: 'mushrooms',
  hide: 'hide', meat: 'raw meat',
  ...ITEM_LABELS,                     // RPG ITEMS hook (itemcraft.js)
};

// out: { gear: id } | { item: { id, name, kind, kg } } | { focus: id, kg }
export const RECIPES = [
  // ---- materials ----
  { id: 'smelt_iron', name: 'Smelt iron (bloomery)', out: { item: { id: 'iron', name: 'Wrought iron', kind: 'metal', kg: 1 } }, in: [['ironore', 5]], fuel: 6, heat: true, min: 120 },
  { id: 'steel', name: 'Steel (carburise and fold)', out: { item: { id: 'steel', name: 'Steel', kind: 'metal', kg: 1 } }, in: [['iron', 1.2]], fuel: 3, heat: true, min: 60 },
  { id: 'glass', name: 'Forest glass', out: { item: { id: 'glass', name: 'Glass', kind: 'metal', kg: 1 } }, in: [['sand', 0.6], ['timber', 60]], fuel: 4, heat: true, min: 90 },
  // ---- tools and gear (digrates.js ids) ----
  { id: 'pickaxe', name: 'Stone Pickaxe', out: { gear: 'pickaxe' }, in: [['stone', 3], ['timber', 1.5]], min: 20 },
  { id: 'iron_pick', name: 'Iron Pickaxe', out: { gear: 'iron_pick' }, in: [['iron', 2.5], ['timber', 1.5]], fuel: 2, heat: true, min: 60 },
  { id: 'steel_pick', name: 'Steel Pick', out: { gear: 'steel_pick' }, in: [['steel', 2.5], ['timber', 1.5]], fuel: 2, heat: true, min: 75 },
  { id: 'stariron_pick', name: 'Star-iron Pick', out: { gear: 'stariron_pick' }, in: [['stariron', 3], ['timber', 1.5]], fuel: 3, heat: true, min: 90 },
  { id: 'orichalcum_pick', name: 'Orichalcum-edged Pick', out: { gear: 'orichalcum_pick' }, in: [['steel', 2.2], ['orichalcum', 0.6], ['timber', 1.5]], fuel: 3, heat: true, min: 120 },
  // BODY: the Survival start is bare hands and a stone pick, so the first axe
  // and spade come from stone and wood (digrates.js BASIC_TOOLS). A hafted
  // stone axe is a ~1 kg ground head lashed into a ~0.6 kg haft; a fire-
  // hardened digging spade is carved from ~2 kg of a split log.
  { id: 'stone_axe', name: 'Stone Axe (lashed)', out: { gear: 'stone_axe' }, in: [['stone', 1.5], ['timber', 0.8]], min: 15 },
  { id: 'wood_spade', name: 'Wooden Spade (fire-hardened)', out: { gear: 'wood_spade' }, in: [['timber', 2.5]], fuel: 0.3, heat: true, min: 20 },
  // The Earth Rite (the Gloam's placeholder spell, key 5) is not in the Survival start:
  // chalked sigils on a struck stone, sealed with a bead of blood amber.
  { id: 'rite', name: 'Earth Rite (sigil stone)', out: { gear: 'rite' }, in: [['stone', 0.5], ['amber', 0.05]], min: 30 },
  { id: 'roast_mushrooms', name: 'Roast mushrooms', out: { item: { id: 'roast mushrooms', name: 'Roast mushrooms', kind: 'food', kg: 0.25 } }, in: [['mushrooms', 0.3]], fuel: 0.1, heat: true, min: 5 },
  // CREATURES (CREATURES.md): the hunting loop. A usable flake is struck from a
  // flint or chert core in minutes (knapping experiments); a few hundred grams
  // of stone are spent with the waste. A rawhide cloak: a fresh hide scraped,
  // dried and worked soft (real hide-working takes days of drying; compressed
  // here, as all crafting is). Roasting meat: ~30 % of its mass is water lost
  // (USDA: 120 -> 158 kcal/100 g), so 0.35 kg raw gives 0.27 kg roast.
  { id: 'stone_knife', name: 'Stone Knife (knapped)', out: { gear: 'stone_knife' }, in: [['stone', 0.4]], min: 6 },
  { id: 'hide_cloak', name: 'Hide Cloak', out: { gear: 'hide_cloak' }, in: [['hide', 3]], needs: ['stone_knife'], min: 40 },
  { id: 'roast_meat', name: 'Roast meat', out: { item: { id: 'roast meat', name: 'Roast meat', kind: 'food', kg: 0.27 } }, in: [['meat', 0.35]], fuel: 0.15, heat: true, min: 6 },
  { id: 'axe', name: 'Woodcutter Axe', out: { gear: 'axe' }, in: [['iron', 1.5], ['timber', 1]], fuel: 1.5, heat: true, min: 45 },
  { id: 'shovel', name: 'Iron Shovel', out: { gear: 'shovel' }, in: [['iron', 2], ['timber', 1.2]], fuel: 1.5, heat: true, min: 40 },
  { id: 'gauntlets', name: 'Warded Gauntlets', out: { gear: 'gauntlets' }, in: [['iron', 1.5], ['dsilver', 0.2]], fuel: 1, heat: true, min: 90 },
  { id: 'lens', name: 'Gloam Lens', out: { gear: 'lens' }, in: [['glass', 0.3], ['tidal', 0.2], ['iron', 0.2]], fuel: 1, heat: true, min: 60 },
  // ---- the five Ore Focuses (CANT.md; cant.js FOCUSES ids) ----
  { id: 'focus_orichalcum', name: 'Orichalcum Focus', out: { focus: 'orichalcum', kg: 0.45 }, in: [['orichalcum', 0.5], ['timber', 0.2]], fuel: 1, heat: true, min: 40 },
  { id: 'focus_star_iron', name: 'Star-Iron Focus', out: { focus: 'star_iron', kg: 0.5 }, in: [['stariron', 0.6]], fuel: 1.5, heat: true, min: 45 },
  { id: 'focus_gloamstone', name: 'Gloamstone Focus', out: { focus: 'gloamstone', kg: 0.4 }, in: [['gloamstone', 0.5]], needs: ['gauntlets'], min: 60 },
  { id: 'focus_blood_amber', name: 'Blood Amber Focus', out: { focus: 'blood_amber', kg: 0.25 }, in: [['amber', 0.3]], min: 25 },
  { id: 'focus_drowned_silver', name: 'Drowned Silver Focus', out: { focus: 'drowned_silver', kg: 0.35 }, in: [['dsilver', 0.8]], fuel: 1, heat: true, min: 40 },
  // ---- WEAPONS (weaponmath.js WEAPON_RECIPES, WEAPONS.md) ----
  ...WEAPON_RECIPES,
  // ---- RPG ITEMS (itemcraft.js ITEM_RECIPES, RPG.md): tanning, currencies; the armoury ('group') is listed by items.js ----
  ...ITEM_RECIPES,
];
export const recipeById = (id) => RECIPES.find((r) => r.id === id) || null;
export const FOCUS_NAMES = { orichalcum: 'Orichalcum', star_iron: 'Star-Iron', gloamstone: 'Gloamstone', blood_amber: 'Blood Amber', drowned_silver: 'Drowned Silver' };
export const focusItemId = (f) => `focus ${f}`;

// ---------- the craft speed hook ----------
let craftMul = 1;
export function setCraftSpeedMultiplier(x) { craftMul = Number.isFinite(x) && x > 0 ? x : 1; return craftMul; }
export const getCraftSpeedMultiplier = () => craftMul;

// ---------- planning ----------
// The needs of a recipe as [{ mat, kg }] (fuel as mat 'fuel', kg of charcoal).
export function needsOf(r) {
  const out = r.in.map(([mat, kg]) => ({ mat, kg }));
  if (r.fuel) out.push({ mat: 'fuel', kg: r.fuel });
  return out;
}
// What the pack would give: { ok, take: [{ id, kg }], short: { mat: kg } } (takes nothing).
export function planCraft(items, r) {
  const left = {};
  for (const [id, it] of Object.entries(items || {})) left[id] = it.kg;
  const take = [], short = {};
  for (const { mat, kg } of needsOf(r)) {
    let need = kg;
    if (mat === 'fuel') {
      for (const [fid, per] of FUEL) {
        if (need <= 1e-9) break;
        for (const [id, it] of Object.entries(items || {})) {
          if (need <= 1e-9) break;
          const match = fid === 'timber' ? it.kind === 'timber' : id === fid;
          if (!match || !(left[id] > 1e-9)) continue;
          const t = Math.min(left[id], need / per);
          left[id] -= t; need -= t * per;
          take.push({ id, kg: t });
        }
      }
    } else {
      for (const test of CRAFT_SOURCES[mat] || []) {
        for (const [id, it] of Object.entries(items || {})) {
          if (need <= 1e-9) break;
          if (!(left[id] > 1e-9) || !test(id, it)) continue;
          const t = Math.min(left[id], need);
          left[id] -= t; need -= t;
          take.push({ id, kg: t });
        }
        if (need <= 1e-9) break;
      }
    }
    if (need > 1e-6) short[mat] = (short[mat] || 0) + need;
  }
  return { ok: !Object.keys(short).length, take, short };
}

// ---------- the crafter ----------
export class Crafter {
  // pack: pack.js Pack; opts: { grant(id) (gear), storage }
  constructor(pack, opts = {}) {
    this.pack = pack;
    this.grant = opts.grant || ((id) => pack.grant(id));
    this.storage = opts.storage !== undefined ? opts.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this.fp = null;
    this.job = null;          // { id, done (s), total (s), receipt, paused }
    this.dirty = false;
  }
  static key(fp) { return 'planet-sim-craft-' + fp; }

  hasFocus(f) { return !!f && f !== 'none' && this.pack.kgOf(focusItemId(f)) > 0; }
  // Why a recipe cannot start now ('' when it can). ctx: { creative, heat }
  blocker(r, ctx = {}) {
    if (!r) return 'unknown recipe';
    if (ctx.creative) return '';
    if (this.job) return 'busy with another job';
    for (const g of r.needs || []) if (!this.pack.owns(g)) return `needs ${g === 'gauntlets' ? 'Warded Gauntlets' : g === 'stone_knife' ? 'a Stone Knife' : WEAPON_NAMES[g] || g}`;
    const plan = planCraft(this.pack.items, r);
    if (!plan.ok) return 'short ' + Object.entries(plan.short).map(([m, kg]) => `${kg < 1 ? Math.round(kg * 1000) + ' g' : kg.toFixed(1) + ' kg'} ${m === 'fuel' ? 'fuel (charcoal)' : MAT_LABEL[m] || m}`).join(', ');
    return '';
  }
  // Start a recipe. Creative: free, done at once. Returns { ok, reason, done? }.
  start(id, ctx = {}) {
    const r = recipeById(id);
    const why = this.blocker(r, ctx);
    if (why) return { ok: false, reason: why };
    if (ctx.creative) { this.produce(r); return { ok: true, done: true }; }
    const plan = planCraft(this.pack.items, r);
    const receipt = [];
    for (const t of plan.take) {
      const it = this.pack.items[t.id];
      if (!it) continue;
      const kg = Math.min(it.kg, t.kg);
      it.kg -= kg;
      const rc = { id: t.id, kg, name: it.name, kind: it.kind };
      if (it.mineral !== undefined) rc.mineral = it.mineral;
      receipt.push(rc);
      if (it.kg <= 1e-6) delete this.pack.items[t.id];
    }
    this.pack.dirty = true;
    this.job = { id, done: 0, total: r.min * 60, receipt, paused: false };
    this.dirty = true;
    return { ok: true };
  }
  // Give the product of recipe r.
  produce(r) {
    const o = r.out;
    if (o.gear) this.grant(o.gear);
    if (o.item) this.pack._add(o.item.id, o.item.name, o.item.kind, o.item.kg);
    if (o.focus) this.pack._add(focusItemId(o.focus), `${FOCUS_NAMES[o.focus] || o.focus} focus`, 'focus', o.kg || 0.3);
  }
  // Advance the job by dt seconds; ctx: { heat }. Returns the recipe when it finishes.
  tick(dt, ctx = {}) {
    const j = this.job;
    if (!j) return null;
    const r = recipeById(j.id);
    if (!r) { this.job = null; return null; }
    j.paused = !!r.heat && !ctx.heat;
    if (j.paused) return null;
    j.done += dt * craftMul;
    this.dirty = true;
    if (j.done < j.total) return null;
    this.job = null;
    this.produce(r);
    return r;
  }
  cancel() {
    const j = this.job;
    if (!j) return false;
    for (const rc of j.receipt) {
      const it = this.pack.items[rc.id] || (this.pack.items[rc.id] = { name: rc.name, kind: rc.kind, kg: 0 });
      it.kg += rc.kg;
      if (rc.mineral !== undefined && it.mineral === undefined) it.mineral = rc.mineral;
    }
    this.pack.dirty = true;
    this.job = null; this.dirty = true;
    return true;
  }
  progress() { return this.job ? Math.min(1, this.job.done / this.job.total) : 0; }

  // ---- saving (the job in hand; the products live in the pack) ----
  loadForPlanet(fp) {
    this.fp = fp; this.job = null; this.dirty = false;
    if (!this.storage || !fp) return this;
    try {
      const o = JSON.parse(this.storage.getItem(Crafter.key(fp)) || 'null');
      if (o && o.v === CRAFT_VERSION && o.job && recipeById(o.job.id)) {
        const r = recipeById(o.job.id);
        this.job = { id: o.job.id, done: Math.max(0, +o.job.done || 0), total: r.min * 60, receipt: Array.isArray(o.job.receipt) ? o.job.receipt : [], paused: false };
      }
    } catch { this.job = null; }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try {
      const job = this.job ? { id: this.job.id, done: +this.job.done.toFixed(1), receipt: this.job.receipt } : null;
      this.storage.setItem(Crafter.key(this.fp), JSON.stringify({ v: CRAFT_VERSION, job }));
      this.dirty = false; return true;
    } catch { return false; }
  }
}

// Is there a placed fire pit or hearth within HEAT_RANGE of p? items: worldObjects.items.
export function heatNear(items, p, range = HEAT_RANGE) {
  for (const it of items || []) {
    if (!HEAT_PREFAB.test(it.prefab || '')) continue;
    const dx = it.pos.x - p.x, dy = it.pos.y - p.y, dz = it.pos.z - p.z;
    if (dx * dx + dy * dy + dz * dz <= range * range) return true;
  }
  return false;
}
