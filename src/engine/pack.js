// DIG: the pack. Everything gathered, by mass in kg (volume x density), saved
// per planet fingerprint in localStorage (as fallingtrees.js saves felled trees).
//
// Pure apart from the optional storage (tests/dig.test.mjs passes its own).
//   - loose ground (soil, sand, gravel, clay, peat, ash, ice) as earth: packing
//     earth (R in dig mode) takes it back out;
//   - dug bedrock as rubble ("granite rubble"); the mass is the solid rock's
//     (broken rock takes up ~1.5 x the room, but weighs the same);
//   - ore as ore (coal, iron ore, gold-bearing quartz...);
//   - placer gold gravel is panned as it is dug: gravel, plus gold dust at the
//     grade below;
//   - timber as logs (count and kg; digrates.js timberFromTree).
//   - ORES: the equipment it holds (gear: tool and kit ids, digrates.js
//     EQUIPMENT), starting with STARTER_KIT; crafting is not built yet, so the
//     rest is granted (debug: #kit=all in the URL, or __moon.dig.grant(id)).
// Carry limit: a person carries about 25-40 kg comfortably on the back (hiking
// and military load guidance: about a third of body weight); more is allowed
// here but flagged. Leaving piles on the ground is not modelled yet.

import { MINERALS, MineralId } from './minerals.js';
import { STARTER_KIT, EQUIPMENT } from './digrates.js';
import { WEAPON_KG } from './weaponmath.js';   // WEAPONS: weapons carried count in the load
import { statGet } from './stats.js';   // RPG STATS hook (see stats.js): carry_kg raises the comfortable load

const M = MineralId;
export const PACK_VERSION = 1;
export const CARRY_COMFORT_KG = 35;
export const carryComfortKg = () => CARRY_COMFORT_KG + Math.max(0, statGet('carry_kg'));   // RPG STATS hook (see stats.js)
// Gold in a rich placer pay streak: ~8 g per m3 of gravel. (Ordinary workable
// alluvial gravels run ~0.2-1 g/m3; bonanza pay streaks of the classic gold
// rushes ran tens of g/m3.)
export const PLACER_GRADE_G_M3 = 8;

const EARTH = new Set([M.SOIL, M.SAND, M.GRAVEL, M.CLAY, M.PEAT, M.ASH, M.ICE]);
const ORE = new Set([M.IRON_ORE, M.COPPER_ORE, M.SULFIDES, M.TIDAL_CRYSTAL, M.SALT, M.COAL, M.GOLD,
  M.SILVER, M.SULPHUR, M.JET, M.CINNABAR,
  M.ORICHALCUM, M.STAR_IRON, M.GLOAMSTONE, M.BLOOD_AMBER, M.DROWNED_SILVER]);   // ORES
// earth that can be packed back into a mound, in the order it is used
export const PACKABLE = [M.SOIL, M.SAND, M.GRAVEL, M.CLAY, M.PEAT, M.ASH];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// The pack item a mineral becomes: { id, name, kind }.
export function itemForMineral(mn) {
  const info = MINERALS[mn] || MINERALS[M.SOIL];
  if (mn === M.PLACER_GOLD) return { id: 'gravel', name: 'Gravel', kind: 'earth', mineral: M.GRAVEL };
  if (EARTH.has(mn)) return { id: info.name, name: mn === M.ASH ? 'Volcanic ash' : cap(info.name), kind: 'earth', mineral: mn };
  // ORES: star-iron is meteoric (nickel-)iron and is listed as such
  if (mn === M.STAR_IRON) return { id: info.name, name: 'Star-iron (meteoric iron)', kind: 'ore', mineral: mn, meteoric: true };
  if (ORE.has(mn)) return { id: info.name, name: mn === M.SALT ? 'Rock salt' : cap(info.name), kind: 'ore', mineral: mn };
  return { id: `${info.name} rubble`, name: `${cap(info.name)} rubble`, kind: 'rubble', mineral: mn };
}

export class Pack {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage;
    this.fp = null;
    this.items = {};          // id -> { name, kind, kg, n?, mineral? }
    this.gear = new Set(STARTER_KIT);   // ORES: equipment owned (digrates.js EQUIPMENT ids)
    this.dirty = false;
  }
  // ---- ORES: equipment ----
  owns(id) { return this.gear.has(id); }
  // Add equipment (an EQUIPMENT id, or 'all'); returns the ids added.
  grant(id) {
    const ids = id === 'all' ? EQUIPMENT.map((e) => e.id) : [id];
    const added = [];
    for (const k of ids) if (EQUIPMENT.some((e) => e.id === k) && !this.gear.has(k)) { this.gear.add(k); added.push(k); }
    if (added.length) this.dirty = true;
    return added;
  }
  static key(fp) { return 'planet-sim-pack-' + fp; }

  // ---- totals ----
  get totalKg() { let s = this.gearKg; for (const it of Object.values(this.items)) s += it.kg; return s; }
  // WEAPONS (weaponmath.js): the mass of the weapons owned (tools are not counted)
  get gearKg() { if (this.itemsKg) return this.itemsKg(); let s = 0; for (const k of this.gear) s += WEAPON_KG[k] || 0; return s; }   // RPG ITEMS hook (see gear.js): items.js sets itemsKg, the mass of every item carried
  get overloaded() { return this.totalKg > carryComfortKg(); }
  kgOf(id) { return this.items[id] ? this.items[id].kg : 0; }

  _add(id, name, kind, kg, extra) {
    if (!(kg > 0)) return 0;
    const it = this.items[id] || (this.items[id] = { name, kind, kg: 0 });
    it.kg += kg;
    if (extra) Object.assign(it, extra(it));
    this.dirty = true;
    return kg;
  }
  // Volume (m3) of mineral mn dug out: adds its mass. Returns what was added
  // as [{ name, kg }] (for the toast).
  addMineral(mn, m3) {
    if (!(m3 > 0) || mn === M.AIR) return [];
    const info = MINERALS[mn] || MINERALS[M.SOIL];
    const kg = m3 * info.density, it = itemForMineral(mn), out = [];
    this._add(it.id, it.name, it.kind, kg, () => ({ mineral: it.mineral }));
    out.push({ name: it.name, kg });
    if (mn === M.PLACER_GOLD) {
      const g = m3 * PLACER_GRADE_G_M3;
      this._add('gold dust', 'Gold dust', 'metal', g / 1000);
      out.push({ name: 'Gold dust', kg: g / 1000 });
    }
    return out;
  }
  // { [MineralId]: m3 } as ModifyTerrain's removed -> list added
  addRemoved(removed) {
    const out = [];
    for (const [k, v] of Object.entries(removed || {})) out.push(...this.addMineral(Number(k), v));
    return out;
  }
  addTimber(kg, logs) {
    return this._add('timber', 'Timber', 'timber', kg, (it) => ({ n: (it.n || 0) + (logs || 0) }));
  }
  // The earth to pack with next (MineralId), or -1 if the pack has none.
  earthForPacking(minKg = 0.01) {
    for (const mn of PACKABLE) if (this.kgOf(itemForMineral(mn).id) >= minKg) return mn;
    return -1;
  }
  earthKg() { let s = 0; for (const mn of PACKABLE) s += this.kgOf(itemForMineral(mn).id); return s; }
  // Take kg of earth out (the given mineral first, then the others); returns kg taken.
  takeEarth(kg, first = M.SOIL) {
    let left = kg;
    for (const mn of [first, ...PACKABLE.filter((x) => x !== first)]) {
      const id = itemForMineral(mn).id, it = this.items[id];
      if (!it || left <= 0) continue;
      const t = Math.min(it.kg, left);
      it.kg -= t; left -= t;
      if (it.kg <= 1e-6) delete this.items[id];
    }
    if (left < kg) this.dirty = true;
    return kg - left;
  }
  // (the items object is kept, emptied in place, so views of it stay live)
  _empty() { for (const k of Object.keys(this.items)) delete this.items[k]; }
  clear() { this._empty(); this.dirty = true; }

  // ---- saving ----
  toJSON() {
    const items = {};
    for (const [id, it] of Object.entries(this.items)) {
      if (!(it.kg > 0)) continue;
      items[id] = { name: it.name, kind: it.kind, kg: +it.kg.toFixed(4) };
      if (it.n) items[id].n = it.n;
      if (it.mineral !== undefined) items[id].mineral = it.mineral;
    }
    return { v: PACK_VERSION, items, gear: [...this.gear] };
  }
  fromJSON(o) {
    this._empty();
    this.gear = new Set(STARTER_KIT);
    if (!o || o.v !== PACK_VERSION || !o.items) return this;
    // ORES: owned equipment (older saves have none: the starter set)
    if (Array.isArray(o.gear)) for (const k of o.gear) if (EQUIPMENT.some((e) => e.id === k)) this.gear.add(k);
    for (const [id, it] of Object.entries(o.items)) {
      if (!it || !(Number(it.kg) > 0)) continue;
      this.items[id] = { name: String(it.name || id), kind: String(it.kind || 'ore'), kg: Number(it.kg) };
      if (Number(it.n) > 0) this.items[id].n = Math.round(Number(it.n));
      if (Number.isInteger(it.mineral)) this.items[id].mineral = it.mineral;
    }
    return this;
  }
  loadForPlanet(fp) {
    this.fp = fp; this._empty(); this.dirty = false; this.gear = new Set(STARTER_KIT);
    if (!this.storage || !fp) return this;
    try { this.fromJSON(JSON.parse(this.storage.getItem(Pack.key(fp)) || 'null')); } catch { this._empty(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(Pack.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }

  // ---- display ----
  // Sorted rows for the drawer: { name, kind, text }.
  rows() {
    const order = { metal: 0, ore: 1, timber: 2, rubble: 3, earth: 4 };
    return Object.values(this.items)
      .filter((it) => it.kg > 1e-6)
      .sort((a, b) => (order[a.kind] ?? 5) - (order[b.kind] ?? 5) || b.kg - a.kg)
      .map((it) => ({ name: it.name, kind: it.kind, text: fmtMass(it.kg) + (it.n ? ` · ${it.n} log${it.n === 1 ? '' : 's'}` : '') }));
  }
}

// 0.4 g, 12 g, 3.2 kg, 1.25 t
export function fmtMass(kg) {
  if (kg < 1) return `${(kg * 1000).toFixed(kg < 0.01 ? 2 : kg < 0.1 ? 1 : 0)} g`;
  if (kg < 1000) return `${kg < 10 ? kg.toFixed(2) : kg < 100 ? kg.toFixed(1) : Math.round(kg)} kg`;
  return `${(kg / 1000).toFixed(2)} t`;
}
