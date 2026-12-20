// GEAR: the item instances you carry, what you wear in each slot, and the items
// lying on the ground, saved per planet and per mode in localStorage
// ('planet-sim-items-<fp>-<mode>', versioned; RPG.md "Saves").
//
// Pure apart from the optional storage (tests pass their own). items.js keeps
// pack.js in step with it: the weapon ids of the weapons you carry stay in
// pack.gear (so key 1, key 4 and the recipes' "needs" keep working), and the
// pack's load counts the mass of every item here (pack.itemsKg).
//
// Old saves: a pack's weapon ids and the Hide Cloak (digrates.js EQUIPMENT)
// become plain items the first time (migrate()); a bad or newer save loads as
// empty and never throws.

import { SLOTS, slotFits, baseById, isWeaponBase } from './itemtables.js';
import { readItem, writeItem, makeItem, itemKg, sumMods } from './itemmath.js';

export const GEAR_VERSION = 1;
export const MAX_CARRIED = 60;
export const MAX_GROUND = 30;
// legacy pack gear ids that are items now
export const LEGACY_ITEM_IDS = (id) => isWeaponBase(id) || id === 'hide_cloak';

export class Gear {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage;
    this.fp = null; this.mode = 'creative';
    this.items = [];                 // carried (worn ones included)
    this.equipped = {};              // slot -> uid
    this.ground = [];                // [{ x, y, z, item, t }]
    this.migrated = false;
    this.dirty = false;
    this.version = 0;                // bumped on every change (views redraw on it)
  }
  static key(fp, mode) { return `planet-sim-items-${fp}-${mode === 'survival' ? 'survival' : 'creative'}`; }
  touch() { this.dirty = true; this.version++; }

  get(uid) { return this.items.find((it) => it.uid === uid) || null; }
  slotOf(uid) { for (const s of SLOTS) if (this.equipped[s] === uid) return s; return null; }
  inSlot(slot) { const u = this.equipped[slot]; return u ? this.get(u) : null; }
  worn() { const out = []; for (const s of SLOTS) { const it = this.inSlot(s); if (it) out.push(it); } return out; }
  get totalKg() { let s = 0; for (const it of this.items) s += itemKg(it); return s; }
  mods() { return sumMods(this.worn()); }
  // the weapon bases carried (each once)
  weaponIds() { const s = new Set(); for (const it of this.items) if (isWeaponBase(it.base)) s.add(it.base); return s; }
  owns(base) { return this.items.some((it) => it.base === base); }
  mainBase() { const it = this.inSlot('main'); return it ? it.base : null; }

  add(item) {
    if (!item || !baseById(item.base) || this.get(item.uid)) return false;
    if (this.items.length >= MAX_CARRIED) return false;
    this.items.push(item); this.touch();
    return true;
  }
  remove(uid) {
    const i = this.items.findIndex((it) => it.uid === uid);
    if (i < 0) return null;
    const s = this.slotOf(uid);
    if (s) delete this.equipped[s];
    const [it] = this.items.splice(i, 1);
    this.touch();
    return it;
  }
  // The slot item would go into (the free ring slot first). null if none fits.
  slotFor(item) {
    const b = baseById(item && item.base);
    if (!b) return null;
    if (b.slot === 'ring') return !this.equipped.ring1 ? 'ring1' : !this.equipped.ring2 ? 'ring2' : 'ring1';
    return SLOTS.includes(b.slot) ? b.slot : null;
  }
  // Wear a carried item (in `slot`, or where it fits). Returns { ok, slot, off (uid taken off) }.
  equip(uid, slot = null) {
    const it = this.get(uid);
    if (!it) return { ok: false };
    const b = baseById(it.base);
    const s = slot || this.slotFor(it);
    if (!s || !slotFits(b.slot, s)) return { ok: false };
    const was = this.slotOf(uid);
    if (was) delete this.equipped[was];
    const off = this.equipped[s] || null;
    this.equipped[s] = uid;
    this.touch();
    return { ok: true, slot: s, off };
  }
  unequip(slot) { if (!this.equipped[slot]) return false; delete this.equipped[slot]; this.touch(); return true; }
  // the best carried instance of a base (worn first, then the highest rarity)
  bestOf(base) {
    let best = null;
    const rank = { plain: 0, marked: 1, storied: 2, choir: 3, relic: 4 };
    for (const it of this.items) {
      if (it.base !== base) continue;
      if (this.slotOf(it.uid)) return it;
      if (!best || rank[it.rarity] > rank[best.rarity] || (rank[it.rarity] === rank[best.rarity] && it.ilvl > best.ilvl)) best = it;
    }
    return best;
  }

  // ---- the ground ----
  drop(item, p, t = Date.now()) {
    if (!item || !p) return null;
    const g = { x: p.x, y: p.y, z: p.z, item, t };
    this.ground.push(g);
    while (this.ground.length > MAX_GROUND) this.ground.shift();
    this.touch();
    return g;
  }
  nearestGround(p, range) {
    let best = null, bd = range * range;
    for (const g of this.ground) {
      const d = (g.x - p.x) ** 2 + (g.y - p.y) ** 2 + (g.z - p.z) ** 2;
      if (d <= bd) { bd = d; best = g; }
    }
    return best;
  }
  takeGround(g) {
    const i = this.ground.indexOf(g);
    if (i < 0) return null;
    if (this.items.length >= MAX_CARRIED) return null;
    this.ground.splice(i, 1);
    this.items.push(g.item); this.touch();
    return g.item;
  }

  // ---- old packs ----
  // Turn legacy gear ids (weapons, the Hide Cloak) into plain items, once per store.
  // Returns the items made. The hide cloak is worn at once (it was worn before).
  migrate(gearIds, rnd = Math.random) {
    if (this.migrated) return [];
    this.migrated = true;
    const made = [];
    for (const id of gearIds || []) {
      if (!LEGACY_ITEM_IDS(id) || this.owns(id)) continue;
      const b = baseById(id);
      const it = makeItem({ base: id, ilvl: b.ilvl, rarity: 'plain', rnd });
      if (it && this.add(it)) made.push(it);
    }
    const cloak = made.find((it) => it.base === 'hide_cloak');
    if (cloak && !this.equipped.cloak) this.equip(cloak.uid, 'cloak');
    this.touch();
    return made;
  }

  // ---- saving ----
  toJSON() {
    return {
      v: GEAR_VERSION, migrated: this.migrated,
      items: this.items.map(writeItem),
      equipped: { ...this.equipped },
      ground: this.ground.map((g) => ({ x: +g.x.toFixed(2), y: +g.y.toFixed(2), z: +g.z.toFixed(2), t: g.t || 0, item: writeItem(g.item) })),
    };
  }
  fromJSON(o) {
    this.items = []; this.equipped = {}; this.ground = []; this.migrated = false;
    if (!o || typeof o !== 'object' || o.v !== GEAR_VERSION) { this.touch(); return this; }
    this.migrated = !!o.migrated;
    if (Array.isArray(o.items)) for (const x of o.items.slice(0, MAX_CARRIED)) { const it = readItem(x); if (it && !this.get(it.uid)) this.items.push(it); }
    if (o.equipped && typeof o.equipped === 'object') {
      for (const s of SLOTS) {
        const u = o.equipped[s], it = typeof u === 'string' ? this.get(u) : null;
        if (it && slotFits(baseById(it.base).slot, s) && !this.slotOf(u)) this.equipped[s] = u;
      }
    }
    if (Array.isArray(o.ground)) for (const g of o.ground.slice(-MAX_GROUND)) {
      if (!g || ![g.x, g.y, g.z].every(Number.isFinite)) continue;
      const it = readItem(g.item);
      if (it) this.ground.push({ x: g.x, y: g.y, z: g.z, t: +g.t || 0, item: it });
    }
    this.touch();
    return this;
  }
  loadFor(fp, mode) {
    this.fp = fp; this.mode = mode === 'survival' ? 'survival' : 'creative';
    this.fromJSON(null);
    if (this.storage && fp) {
      try { this.fromJSON(JSON.parse(this.storage.getItem(Gear.key(fp, this.mode)) || 'null')); } catch { this.fromJSON(null); }
    }
    this.dirty = false;
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(Gear.key(this.fp, this.mode), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}
