// ITEMS: the pure maths of items (no browser; tests/items.test.mjs). An item is
//   { uid, base, ilvl, rarity, affixes: [{ id, t (tier index), v, strong? }],
//     drawback?: { id, v }, quality (0..20 %), name, relic? }
// Bases, affixes, rarities and relics are in itemtables.js; RPG.md has the model.
//
// Rolls take a random source rnd() (0..1); tests pass a seeded one (rng(seed)),
// so every roll is repeatable. Affix tiers are gated by item level: a tier can
// roll only when ilvl >= its minimum; among the allowed tiers the choice is even.

import { BASES, baseById, groupsOf, AFFIXES, affixById, RARITIES, GAME, DRAWBACKS, CHOIR_WORDS, NAME_A, NAME_B, RELICS, relicById, CURRENCIES, ESSENCES, SLOT_NAMES, ARMOUR_MATS } from './itemtables.js';
import { weaponSpec, blowJ } from './weaponmath.js';
import { fmtStat, STAT_DEFS } from './stats.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- randomness ----------
// mulberry32: a small, fast seeded generator (public domain).
export function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];
export function pickWeighted(entries, rnd) {           // entries: [[value, weight]]
  let tot = 0;
  for (const [, w] of entries) tot += Math.max(0, w);
  if (!(tot > 0)) return null;
  let x = rnd() * tot;
  for (const [v, w] of entries) { x -= Math.max(0, w); if (x < 0) return v; }
  return entries[entries.length - 1][0];
}
export const newUid = (rnd = Math.random) => Math.floor(rnd() * 2 ** 32).toString(36) + Math.floor(rnd() * 2 ** 20).toString(36);

// ---------- affixes ----------
const affixFits = (a, base) => { const g = groupsOf(base); return a.groups.some((x) => g.includes(x) || (x === 'slot:ring' && base.slot === 'ring')); };
export const tiersFor = (a, ilvl) => a.tiers.map((t, i) => i).filter((i) => a.tiers[i][0] <= ilvl);
export function rollValue(tier, rnd) {
  const [, lo, hi] = tier;
  const v = lo + (hi - lo) * rnd();
  return Number.isInteger(lo) && Number.isInteger(hi) ? Math.round(v) : Math.round(v * 100) / 100;
}
// The affixes base could still roll at ilvl, of type ('pre' | 'suf' | null for either),
// given those already on item (no repeat of an affix or of a stat).
export function affixPool(base, ilvl, item, type = null) {
  const have = new Set((item && item.affixes || []).map((x) => x.id));
  const stats = new Set((item && item.affixes || []).map((x) => (affixById(x.id) || {}).stat));
  if (item && item.drawback) { const d = DRAWBACKS.find((x) => x.id === item.drawback.id); if (d) stats.add(d.stat); }
  return AFFIXES.filter((a) => (!type || a.type === type) && !have.has(a.id) && !stats.has(a.stat) && affixFits(a, base) && tiersFor(a, ilvl).length);
}
const countType = (item, type) => (item.affixes || []).filter((x) => { const a = affixById(x.id); return a && a.type === type; }).length;
// Add one rolled affix to item (in place); returns it or null when none can roll.
export function addAffix(item, rnd, maxPre = GAME.MAX_PRE, maxSuf = GAME.MAX_SUF) {
  const base = baseById(item.base);
  if (!base) return null;
  const types = [];
  if (countType(item, 'pre') < maxPre) types.push('pre');
  if (countType(item, 'suf') < maxSuf) types.push('suf');
  let pool = [];
  while (types.length && !pool.length) {
    const ty = types.splice(Math.floor(rnd() * types.length), 1)[0];
    pool = affixPool(base, item.ilvl, item, ty);
  }
  if (!pool.length) return null;
  const a = pickWeighted(pool.map((x) => [x, x.w]), rnd);
  const ts = tiersFor(a, item.ilvl);
  const t = ts[Math.floor(rnd() * ts.length) % ts.length];
  const af = { id: a.id, t, v: rollValue(a.tiers[t], rnd) };
  item.affixes.push(af);
  return af;
}
const capsOf = (rarity) => (rarity === 'marked' || rarity === 'plain' ? [1, 1] : [GAME.MAX_PRE, GAME.MAX_SUF]);
// Fill item with n rolled affixes for its rarity (replaces what it had).
export function rollAffixes(item, rnd, n = null) {
  item.affixes = [];
  const range = GAME.AFFIXES[item.rarity === 'choir' ? 'marked' : item.rarity];
  if (!range) return item;
  const want = n === null ? range[0] + Math.floor(rnd() * (range[1] - range[0] + 1)) : n;
  const [mp, ms] = capsOf(item.rarity === 'choir' ? 'marked' : item.rarity);
  for (let i = 0; i < want; i++) if (!addAffix(item, rnd, mp, ms)) break;
  return item;
}

// ---------- the Choir's touch ----------
// One strong affix (x1.5 its top tier's best, whatever the item level) and one
// drawback, on top of what the item had. It cannot be changed after (but dust
// still raises its quality).
export function choirTouch(item, rnd) {
  const base = baseById(item.base);
  if (!base) return false;
  const pool = affixPool(base, 999, item);
  if (pool.length) {
    const a = pickWeighted(pool.map((x) => [x, x.w]), rnd);
    const top = a.tiers[a.tiers.length - 1];
    const best = Math.abs(top[2]) >= Math.abs(top[1]) ? top[2] : top[1];
    const v = best * GAME.CHOIR_STRONG;
    item.affixes.push({ id: a.id, t: a.tiers.length - 1, v: Number.isInteger(top[1]) && Number.isInteger(top[2]) ? Math.round(v) : Math.round(v * 100) / 100, strong: true });
  }
  const statsHave = new Set(item.affixes.map((x) => (affixById(x.id) || {}).stat));
  const dpool = DRAWBACKS.filter((d) => !statsHave.has(d.stat));
  const d = pick(dpool.length ? dpool : DRAWBACKS, rnd);
  const v = d.lo + (d.hi - d.lo) * rnd();
  item.drawback = { id: d.id, v: Number.isInteger(d.lo) && Number.isInteger(d.hi) ? Math.round(v) : Math.round(v * 100) / 100 };
  item.rarity = 'choir';
  item.name = `${pick(CHOIR_WORDS, rnd)} ${base.name}`;
  return true;
}

// ---------- making items ----------
export function rollRarity(weights, ilvl, rnd) {
  const w = { ...weights };
  if (ilvl < GAME.RELIC_MIN) w.relic = 0;
  return pickWeighted(Object.entries(w), rnd) || 'plain';
}
// opts: { base (id), ilvl, rarity, quality, relic (id), rnd }
export function makeItem(opts = {}) {
  const rnd = opts.rnd || Math.random;
  if (opts.relic || opts.rarity === 'relic') {
    const R = opts.relic ? relicById(opts.relic) : pickRelic(opts.ilvl || GAME.RELIC_MIN, rnd, opts.slot);
    if (R) return makeRelic(R, opts.ilvl, rnd);
  }
  const base = baseById(opts.base);
  if (!base) return null;
  const ilvl = clamp(Math.round(opts.ilvl || base.ilvl), 1, GAME.ILVL_MAX);
  const rarity = opts.rarity && opts.rarity !== 'relic' ? opts.rarity : 'plain';
  const item = { uid: newUid(rnd), base: base.id, ilvl, rarity: rarity === 'choir' ? 'marked' : rarity, affixes: [], quality: clamp(Math.round(opts.quality || 0), 0, GAME.QUALITY_MAX), name: '' };
  rollAffixes(item, rnd);
  if (item.rarity === 'marked' && !item.affixes.length) item.rarity = 'plain';
  nameItem(item, rnd);
  if (rarity === 'choir') choirTouch(item, rnd);
  return item;
}
export function makeRelic(R, ilvl, rnd = Math.random) {
  const base = baseById(R.base);
  return { uid: newUid(rnd), base: R.base, ilvl: clamp(Math.round(ilvl || Math.max(GAME.RELIC_MIN, base ? base.ilvl : 1)), 1, GAME.ILVL_MAX), rarity: 'relic', relic: R.id, affixes: [], quality: 0, name: R.name };
}
export function pickRelic(ilvl, rnd, slot = null) {
  const ok = RELICS.filter((r) => { const b = baseById(r.base); return b && (b.ilvl <= ilvl + 6) && (!slot || b.slot === slot); });
  return ok.length ? pick(ok, rnd) : null;
}
// A random base that can drop at ilvl (weighted towards the newest bases it allows).
export function pickBase(ilvl, rnd, filter = null) {
  const ok = BASES.filter((b) => b.ilvl <= ilvl && (!filter || filter(b)));
  if (!ok.length) return null;
  return pickWeighted(ok.map((b) => [b, 1 + b.ilvl / Math.max(1, ilvl) * 2]), rnd);
}

// ---------- names ----------
export function nameItem(item, rnd = Math.random) {
  const base = baseById(item.base);
  if (!base) return item;
  if (item.rarity === 'relic') { const R = relicById(item.relic); item.name = R ? R.name : base.name; return item; }
  if (item.rarity === 'choir') return item;           // keeps its whispered name
  const pre = item.affixes.find((x) => (affixById(x.id) || {}).type === 'pre');
  const suf = item.affixes.find((x) => (affixById(x.id) || {}).type === 'suf');
  const tn = (x) => (x ? affixById(x.id).tiers[x.t][3] : '');
  if (item.rarity === 'storied') {
    if (!item.name || item.name === base.name || item.nameFrom !== 'storied') {
      const a = pick(NAME_A, rnd), b = pick(NAME_B, rnd);
      item.name = `${a}${b} ${nounOf(base)}`;
      item.nameFrom = 'storied';
    }
    return item;
  }
  item.nameFrom = undefined;
  item.name = [tn(pre), base.name, tn(suf)].filter(Boolean).join(' ');
  return item;
}
// the last word(s) of a base's name, for storied names ("Tidewatch Hauberk")
const nounOf = (base) => { const w = base.name.split(' '); return w.length > 1 && /^(Rawhide|Leather|Linen|Iron|Steel|Star-iron|Orichalcum|Drowned-silver|Amber-lacquered|Gloamstone|Stone|Wooden|Fire-hardened|Self|Oiled|Quilted|Round|Heater|Bone|Blood-amber|Drowned-silver)$/.test(w[0]) ? w.slice(1).join(' ') : base.name; };

// ---------- what an item gives ----------
// { stat: value } for item: its base's own figures (scaled by quality), its
// affixes, a relic's fixed mods and a drawback. A weapon's quality adds to its
// blow (melee_dmg_pct, or ranged_dmg_pct for bows and slings).
export function itemMods(item) {
  const out = {};
  const add = (k, v) => { if (Number.isFinite(v) && v) out[k] = Math.round(((out[k] || 0) + v) * 1000) / 1000; };
  const base = baseById(item && item.base);
  if (!base) return out;
  const q = 1 + clamp(item.quality || 0, 0, GAME.QUALITY_MAX) / 100;
  for (const [k, v] of Object.entries(base.implicit || {})) add(k, /^armour|shield_block/.test(k) ? Math.round(v * q) : v);
  if (base.kind === 'weapon' && item.quality) add(base.ranged ? 'ranged_dmg_pct' : 'melee_dmg_pct', item.quality);
  for (const af of item.affixes || []) { const a = affixById(af.id); if (a) add(a.stat, af.v); }
  if (item.rarity === 'relic') { const R = relicById(item.relic); if (R) for (const [k, v] of Object.entries(R.mods)) add(k, v); }
  if (item.drawback) { const d = DRAWBACKS.find((x) => x.id === item.drawback.id); if (d) add(d.stat, item.drawback.v); }
  return out;
}
export const itemKg = (item) => { const b = baseById(item && item.base); return b ? b.kg : 0; };
// Sum of mods over items (an iterable)
export function sumMods(items) {
  const out = {};
  for (const it of items) for (const [k, v] of Object.entries(itemMods(it))) out[k] = Math.round(((out[k] || 0) + v) * 1000) / 1000;
  return out;
}

// ---------- salvage ----------
// What breaking item down gives back: [{ id, name, kind, kg }]: part of the base's
// material, and residues: ward-ash for each affix (the marks burnt off), Founder
// dust from relics and the mythical metals, choir-gall from Choir-touched things.
export function salvageOf(item) {
  const base = baseById(item && item.base);
  if (!base) return [];
  const out = [];
  const add = (id, name, kind, kg) => { if (kg > 1e-6) { const e = out.find((x) => x.id === id); if (e) e.kg += kg; else out.push({ id, name, kind, kg }); } };
  const m = base.kind === 'armour' ? ARMOUR_MATS[base.mat].salvage : base.salvageMat;
  if (m) add(m[0], m[1], m[2], Math.round(base.kg * m[3] * 1000) / 1000);
  const n = (item.affixes || []).length;
  const ashPer = item.rarity === 'storied' ? 0.015 : 0.01;
  add(ESSENCES.ash.id, ESSENCES.ash.name, ESSENCES.ash.kind, n * ashPer + (item.rarity === 'relic' ? 0.04 : 0));
  const dust = (base.kind === 'armour' ? ARMOUR_MATS[base.mat].dust || 0 : base.dust || 0) + (item.rarity === 'relic' ? 0.03 : 0);
  add(ESSENCES.dust.id, ESSENCES.dust.name, ESSENCES.dust.kind, dust);
  if (item.rarity === 'choir') add(ESSENCES.gall.id, ESSENCES.gall.name, ESSENCES.gall.kind, 0.02);
  return out;
}

// ---------- crafting currencies ----------
// Apply currency key (itemtables.js CURRENCIES) to item, in place.
// Returns { ok, reason, heard (to add to the Heard meter) }.
export function applyCurrency(item, key, rnd = Math.random) {
  const base = baseById(item && item.base);
  if (!base || !CURRENCIES[key]) return { ok: false, reason: 'nothing happens' };
  if (key === 'dust') {
    if ((item.quality || 0) >= GAME.QUALITY_MAX) return { ok: false, reason: 'it cannot be made finer' };
    item.quality = Math.min(GAME.QUALITY_MAX, (item.quality || 0) + 1 + Math.floor(rnd() * 4));
    return { ok: true };
  }
  if (item.rarity === 'relic') return { ok: false, reason: 'a Founder relic will not take it' };
  if (item.rarity === 'choir') return { ok: false, reason: 'the Choir\'s mark will not take it' };
  if (key === 'binding') {
    if (item.rarity === 'plain') item.rarity = 'marked';
    else if (item.rarity === 'marked' && item.affixes.length >= 2) item.rarity = 'storied';
    const [mp, ms] = capsOf(item.rarity);
    if (item.rarity === 'storied' && item.affixes.length >= GAME.AFFIXES.storied[1]) return { ok: false, reason: 'it holds all the marks it can' };
    if (!addAffix(item, rnd, mp, ms)) { if (!item.affixes.length) item.rarity = 'plain'; return { ok: false, reason: 'no mark will take on it' }; }
    nameItem(item, rnd);
    return { ok: true };
  }
  if (key === 'oil') {
    if (!item.affixes.length) return { ok: false, reason: 'it has no marks to temper' };
    for (const af of item.affixes) { const a = affixById(af.id); if (a) af.v = rollValue(a.tiers[af.t], rnd); }
    return { ok: true };
  }
  if (key === 'salt') {
    if (item.rarity === 'plain') return { ok: false, reason: 'it has no marks to unmake' };
    rollAffixes(item, rnd);
    if (!item.affixes.length) item.rarity = 'plain';
    nameItem(item, rnd);
    return { ok: true };
  }
  if (key === 'scour') {
    if (!item.affixes.length) return { ok: false, reason: 'it has no marks to scour' };
    item.affixes.splice(Math.floor(rnd() * item.affixes.length), 1);
    if (!item.affixes.length) item.rarity = 'plain';
    else if (item.rarity === 'storied' && item.affixes.length < GAME.AFFIXES.storied[0]) item.rarity = 'marked';
    if (item.rarity === 'marked' && (countType(item, 'pre') > 1 || countType(item, 'suf') > 1)) item.rarity = 'storied';
    nameItem(item, rnd);
    return { ok: true };
  }
  if (key === 'gall') {
    choirTouch(item, rnd);
    return { ok: true, heard: GAME.CHOIR_SEAL_HEARD };
  }
  return { ok: false, reason: 'nothing happens' };
}

// ---------- the tooltip ----------
// { name, color, rarity, slot, lines: [{ text, cls }], lore, kg, ilvl }
export function describe(item) {
  const base = baseById(item && item.base);
  if (!base) return { name: '?', color: '#999', lines: [] };
  const R = RARITIES[item.rarity] || RARITIES.plain;
  const lines = [];
  const q = 1 + clamp(item.quality || 0, 0, GAME.QUALITY_MAX) / 100;
  if (base.kind === 'weapon') {
    const w = weaponSpec(base.weapon);
    if (w) {
      if (w.blow === 'shoot') lines.push({ text: 'Bow: draw and loose (about 38 J an arrow at full draw)', cls: 'base' });
      else if (w.blow === 'sling') lines.push({ text: 'Sling: whirl and loose (up to ~220 J a stone)', cls: 'base' });
      else lines.push({ text: `${Math.round(blowJ(w) * q)} J ${w.edge === 'pierce' ? 'thrust' : w.edge} · ${w.reach} m · ${w.hands}-handed · ${(w.windS + w.recoverS).toFixed(2)} s a blow`, cls: 'base' });
      if (w.block) lines.push({ text: `Blocks ${Math.round(w.block * 100)} % of a blow`, cls: 'base' });
    }
  }
  const imp = base.implicit || {};
  if (imp.armour_cut !== undefined) lines.push({ text: `Armour ${Math.round(imp.armour_cut * q)} cut · ${Math.round(imp.armour_pierce * q)} point · ${Math.round(imp.armour_blunt * q)} blunt (J)`, cls: 'base' });
  for (const [k, v] of Object.entries(imp)) if (!/^armour_(cut|pierce|blunt)$/.test(k) || imp.armour_cut === undefined) {
    if (k === 'shield_block') lines.push({ text: `Blocks ${Math.round(v * q)} % of a blow (with a one-handed weapon)`, cls: 'base' });
    else lines.push({ text: fmtStat(k, /^armour/.test(k) ? Math.round(v * q) : v), cls: 'base' });
  }
  if (item.quality) lines.push({ text: `Quality +${item.quality} %`, cls: 'base' });
  for (const af of item.affixes || []) {
    const a = affixById(af.id);
    if (a) lines.push({ text: fmtStat(a.stat, af.v), cls: af.strong ? 'strong' : 'affix' });
  }
  if (item.rarity === 'relic') { const Rl = relicById(item.relic); if (Rl) for (const [k, v] of Object.entries(Rl.mods)) lines.push({ text: fmtStat(k, v), cls: 'relic' }); }
  if (item.drawback) {
    const d = DRAWBACKS.find((x) => x.id === item.drawback.id);
    if (d) lines.push({ text: `${fmtStat(d.stat, item.drawback.v)}: ${d.text}`, cls: 'drawback' });
  }
  const Rl = item.rarity === 'relic' ? relicById(item.relic) : null;
  return {
    name: item.name || base.name, color: R.color, rarity: R.name, slot: SLOT_NAMES[base.slot === 'ring' ? 'ring1' : base.slot] || base.slot,
    baseName: base.name, lines, lore: Rl ? Rl.lore : '', kg: base.kg, ilvl: item.ilvl,
  };
}
// What changes if item replaces worn (null = an empty slot): [{ key, d, text }], bigger first.
export function compareMods(item, worn) {
  const a = itemMods(item), b = worn ? itemMods(worn) : {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = [];
  for (const k of keys) {
    const d = Math.round(((a[k] || 0) - (b[k] || 0)) * 100) / 100;
    if (Math.abs(d) < 1e-9) continue;
    const better = goodWhenHigher(k) ? d > 0 : d < 0;
    out.push({ key: k, d, better, text: fmtStat(k, d) });
  }
  const dkg = itemKg(item) - (worn ? itemKg(worn) : 0);
  if (Math.abs(dkg) > 1e-6) out.push({ key: 'kg', d: dkg, better: dkg < 0, text: `${dkg > 0 ? '+' : '−'}${Math.abs(dkg) < 1 ? Math.round(Math.abs(dkg) * 1000) + ' g' : Math.abs(dkg).toFixed(1) + ' kg'} carried` });
  return out;
}
// lower is better for these
const LOWER_BETTER = new Set(['fatigue_pct', 'gloam_draw_pct', 'audibility_pct', 'heard_per_hour']);
export const goodWhenHigher = (k) => !LOWER_BETTER.has(k);

// ---------- saving ----------
// A checked copy of a saved item, or null when it cannot be read (an unknown
// base or relic, a bad shape). Unknown affixes are dropped.
export function readItem(o) {
  if (!o || typeof o !== 'object') return null;
  const base = baseById(o.base);
  if (!base) return null;
  const rarity = RARITIES[o.rarity] ? o.rarity : 'plain';
  const item = {
    uid: typeof o.uid === 'string' && o.uid ? o.uid.slice(0, 24) : newUid(),
    base: base.id, ilvl: clamp(Math.round(+o.ilvl || base.ilvl), 1, GAME.ILVL_MAX), rarity,
    affixes: [], quality: clamp(Math.round(+o.quality || 0), 0, GAME.QUALITY_MAX), name: typeof o.name === 'string' ? o.name.slice(0, 60) : base.name,
  };
  if (rarity === 'relic') { if (!relicById(o.relic)) return null; item.relic = o.relic; item.name = relicById(o.relic).name; }
  if (Array.isArray(o.affixes)) for (const af of o.affixes.slice(0, 8)) {
    const a = af && affixById(af.id);
    if (!a || !Number.isFinite(+af.v)) continue;
    const t = clamp(Math.round(+af.t || 0), 0, a.tiers.length - 1);
    const x = { id: a.id, t, v: +af.v };
    if (af.strong) x.strong = true;
    item.affixes.push(x);
  }
  if (o.drawback && DRAWBACKS.some((d) => d.id === o.drawback.id) && Number.isFinite(+o.drawback.v)) item.drawback = { id: o.drawback.id, v: +o.drawback.v };
  if (o.nameFrom === 'storied') item.nameFrom = 'storied';
  if (!item.name) item.name = base.name;
  return item;
}
export function writeItem(it) {
  const o = { uid: it.uid, base: it.base, ilvl: it.ilvl, rarity: it.rarity, affixes: it.affixes.map((a) => (a.strong ? { id: a.id, t: a.t, v: a.v, strong: true } : { id: a.id, t: a.t, v: a.v })), quality: it.quality || 0, name: it.name };
  if (it.relic) o.relic = it.relic;
  if (it.drawback) o.drawback = { id: it.drawback.id, v: it.drawback.v };
  if (it.nameFrom) o.nameFrom = it.nameFrom;
  return o;
}
export { STAT_DEFS };
