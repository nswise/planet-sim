// RPG ITEMS: item rolls, rarities, relics, loot, salvage, crafting currencies, saves (RPG.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASES, baseById, AFFIXES, RELICS, RARITIES, GAME, CURRENCIES, ARMOUR_MATS, slotFits } from '../src/engine/itemtables.js';
import { rng, makeItem, rollRarity, itemMods, salvageOf, applyCurrency, describe, compareMods, readItem, writeItem, affixPool, tiersFor, choirTouch } from '../src/engine/itemmath.js';
import { lootIlvl, rollKillDrop, rollGear, cacheChance, rollCache, rarityWeights, LOOT_GAME } from '../src/engine/lootmath.js';
import { ITEM_RECIPES, craftedItem, stationTier } from '../src/engine/itemcraft.js';
import { RECIPES, planCraft, Crafter } from '../src/engine/crafting.js';
import { Gear, GEAR_VERSION } from '../src/engine/gear.js';
import { Pack } from '../src/engine/pack.js';
import { WEAPONS } from '../src/engine/weaponmath.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('bases: every weapon keeps its id; armour by slot and material with real masses', () => {
  for (const w of WEAPONS) assert.ok(baseById(w.id) && baseById(w.id).kind === 'weapon', w.id);
  assert.equal(baseById('mail_body').kg, 10.5, 'a mail hauberk 9-12 kg');
  assert.equal(baseById('gambeson_body').kg, 3.5, 'a gambeson 2.5-4 kg');
  assert.equal(baseById('plate_body').kg, 7.5, 'a steel breastplate 6-8 kg');
  assert.ok(baseById('plate_head').kg >= 2 && baseById('plate_head').kg <= 3.5);
  for (const slot of ['head', 'body', 'hands', 'legs', 'feet', 'cloak', 'off', 'ring', 'amulet', 'main']) assert.ok(BASES.some((b) => b.slot === slot), slot);
  for (const m of Object.keys(ARMOUR_MATS)) assert.ok(BASES.some((b) => b.mat === m && b.kind === 'armour'), m);
  assert.ok(slotFits('ring', 'ring2') && !slotFits('ring', 'amulet'));
  const names = new Set(BASES.map((b) => b.name));
  assert.equal(names.size, BASES.length, 'base names are unique');
});

test('rolls are deterministic with a seed', () => {
  const a = makeItem({ base: 'mail_body', ilvl: 30, rarity: 'storied', rnd: rng(1234) });
  const b = makeItem({ base: 'mail_body', ilvl: 30, rarity: 'storied', rnd: rng(1234) });
  assert.deepEqual(a, b);
  const c = makeItem({ base: 'mail_body', ilvl: 30, rarity: 'storied', rnd: rng(99) });
  assert.notDeepEqual(a.affixes, c.affixes);
  assert.ok(a.affixes.length >= 3 && a.affixes.length <= 5, 'storied: 3-5 affixes');
  const m = makeItem({ base: 'seax', ilvl: 10, rarity: 'marked', rnd: rng(7) });
  assert.ok(m.affixes.length >= 1 && m.affixes.length <= 2, 'marked: 1-2 affixes');
  assert.equal(makeItem({ base: 'seax', rarity: 'plain', rnd: rng(7) }).affixes.length, 0);
  assert.equal(makeItem({ base: 'nope' }), null);
});

test('affix tiers are gated by item level', () => {
  const r = rng(5);
  for (let i = 0; i < 300; i++) {
    const it = makeItem({ base: 'steel_sword', ilvl: 1, rarity: 'storied', rnd: r });
    for (const af of it.affixes) { const a = AFFIXES.find((x) => x.id === af.id); assert.ok(a.tiers[af.t][0] <= 1, `${af.id} tier ${af.t} at ilvl 1`); }
  }
  let top = 0;
  for (let i = 0; i < 300; i++) {
    const it = makeItem({ base: 'steel_sword', ilvl: 60, rarity: 'storied', rnd: r });
    for (const af of it.affixes) { const a = AFFIXES.find((x) => x.id === af.id); if (af.t === a.tiers.length - 1) top++; }
  }
  assert.ok(top > 100, `high tiers roll at ilvl 60 (${top})`);
  const sword = baseById('steel_sword');
  assert.ok(!affixPool(sword, 60, null).some((a) => a.stat === 'cold_clo'), 'no armour affixes on a sword');
  assert.ok(!affixPool(baseById('fire_spear'), 2, null).some((a) => a.id === 'kindled'), 'fire needs ilvl 6');
  assert.deepEqual(tiersFor(AFFIXES.find((a) => a.id === 'keen'), 20), [0, 1, 2]);
  // values stay inside their tier
  for (let i = 0; i < 200; i++) {
    const it = makeItem({ base: 'plate_body', ilvl: 40, rarity: 'storied', rnd: r });
    for (const af of it.affixes) { const t = AFFIXES.find((x) => x.id === af.id).tiers[af.t]; assert.ok(af.v >= Math.min(t[1], t[2]) - 1e-9 && af.v <= Math.max(t[1], t[2]) + 1e-9); }
    const stats = it.affixes.map((af) => AFFIXES.find((x) => x.id === af.id).stat);
    assert.equal(new Set(stats).size, stats.length, 'no stat twice');
  }
});

test('rarity odds over many rolls follow the weights; relics need a level', () => {
  const r = rng(11), n = 20000, c = {};
  for (let i = 0; i < n; i++) { const k = rollRarity(GAME.RARITY_W, 40, r); c[k] = (c[k] || 0) + 1; }
  const tot = Object.values(GAME.RARITY_W).reduce((s, v) => s + v, 0);
  for (const [k, w] of Object.entries(GAME.RARITY_W)) assert.ok(Math.abs(c[k] / n - w / tot) < 0.012, `${k}: ${(c[k] / n * 100).toFixed(1)} % against ${(w / tot * 100).toFixed(1)} %`);
  for (let i = 0; i < 2000; i++) assert.notEqual(rollRarity(GAME.RARITY_W, 5, r), 'relic');
  assert.equal(rarityWeights('choir_stalker').choir, GAME.RARITY_W.choir * GAME.CHOIR_SOURCE_MUL);
  assert.equal(rarityWeights('wolf').choir, GAME.RARITY_W.choir);
});

test('Founder relics: fixed mods, a name and a line of lore', () => {
  assert.ok(RELICS.length >= 10 && RELICS.length <= 15);
  for (const R of RELICS) {
    assert.ok(baseById(R.base), R.id);
    const it = makeItem({ relic: R.id, rnd: rng(1) });
    assert.equal(it.rarity, 'relic');
    assert.equal(it.name, R.name);
    const m = itemMods(it);
    for (const [k, v] of Object.entries(R.mods)) assert.ok(Math.abs(m[k] - (v + (baseById(R.base).implicit[k] || 0))) < 1e-6, `${R.id} ${k}`);
    assert.ok(describe(it).lore.length > 10);
    assert.equal(applyCurrency(it, 'binding', rng(2)).ok, false, 'a relic takes no currency but dust');
  }
  assert.equal(new Set(RELICS.map((r) => r.name)).size, RELICS.length);
});

test('Choir-touched: one strong affix and a drawback; nothing changes it after', () => {
  const r = rng(21);
  const it = makeItem({ base: 'hide_cloak', ilvl: 10, rarity: 'choir', rnd: r });
  assert.equal(it.rarity, 'choir');
  const strong = it.affixes.find((a) => a.strong);
  assert.ok(strong, 'a strong affix');
  const a = AFFIXES.find((x) => x.id === strong.id), top = a.tiers[a.tiers.length - 1];
  assert.ok(Math.abs(strong.v) >= Math.max(Math.abs(top[1]), Math.abs(top[2])) * 1.4, 'beyond its top tier');
  assert.ok(it.drawback, 'a drawback');
  assert.ok(describe(it).lines.some((l) => l.cls === 'drawback'));
  assert.equal(applyCurrency(it, 'salt', r).ok, false);
  assert.equal(applyCurrency(it, 'dust', r).ok, true, 'dust still raises its quality');
});

test('loot: item level by creature, distance and Gloam; modest drop rates; Choir-touched from horrors', () => {
  assert.ok(lootIlvl('wolf') < lootIlvl('troll') && lootIlvl('troll') < lootIlvl('shoggoth'));
  assert.equal(lootIlvl('wolf', { kmFromWaystation: 8 }), lootIlvl('wolf') + 4);
  assert.equal(lootIlvl('wolf', { kmFromWaystation: 500 }), lootIlvl('wolf') + LOOT_GAME.KM_MAX_LVL);
  assert.equal(lootIlvl('orc', { gloam: 1 }), lootIlvl('orc') + LOOT_GAME.GLOAM_LVL);
  assert.equal(lootIlvl('orc', { gloam: 0.3 }), lootIlvl('orc'));
  const r = rng(31);
  let drops = 0, relics = 0;
  for (let i = 0; i < 5000; i++) { const it = rollKillDrop('warden', {}, r); if (it) { drops++; if (it.rarity === 'relic') relics++; } }
  assert.ok(drops / 5000 > 0.08 && drops / 5000 < 0.16, `a warden drops gear ${(drops / 50).toFixed(1)} % of the time`);
  assert.equal(relics, 0, 'no relics below their level');
  let ch = 0, chW = 0;
  for (let i = 0; i < 4000; i++) { if (rollGear('mi_go', 40, r, true).rarity === 'choir') ch++; if (rollGear('warden', 40, r).rarity === 'choir') chW++; }
  assert.ok(ch > chW * 2.5, `horrors drop Choir-touched far more often (${ch} vs ${chW})`);
  assert.equal(rollKillDrop('stag', {}, r), null, 'deer carry nothing');
});

test('the buried cache: deep, in Founder ground, and rare', () => {
  assert.equal(cacheChance({ depth: 1, gloam: 1 }), 0);
  assert.equal(cacheChance({ depth: 5, gloam: 0.3 }), 0, 'not Founder ground');
  const p = cacheChance({ depth: 4, gloam: 0.7 });
  assert.ok(p > 0 && p < 0.01);
  assert.equal(cacheChance({ depth: 4, gloam: 0.1, orichalcum: true }), p * LOOT_GAME.CACHE_ORICHALCUM_MUL);
  const items = rollCache(30, rng(4));
  assert.ok(items.length >= 1 && items.every((it) => it.rarity === 'storied' || it.rarity === 'marked' || it.rarity === 'relic'));
});

test('salvage gives material and residues', () => {
  const mail = makeItem({ base: 'mail_body', ilvl: 20, rarity: 'storied', rnd: rng(1) });
  const out = salvageOf(mail);
  const iron = out.find((x) => x.id === 'iron');
  assert.ok(iron && Math.abs(iron.kg - 10.5 * 0.6) < 1e-6, 'iron back from mail');
  assert.ok(out.find((x) => x.id === 'ward-ash').kg > 0.04, 'ward-ash for each mark');
  const plain = salvageOf(makeItem({ base: 'leather_body', rarity: 'plain', rnd: rng(2) }));
  assert.ok(plain.find((x) => x.id === 'leather') && !plain.find((x) => x.id === 'ward-ash'));
  const relic = salvageOf(makeItem({ relic: 'ossuar_splinter', rnd: rng(3) }));
  assert.ok(relic.find((x) => x.id === 'founder dust').kg >= 0.03);
  const choir = salvageOf(makeItem({ base: 'iron_ring', ilvl: 20, rarity: 'choir', rnd: rng(4) }));
  assert.ok(choir.find((x) => x.id === 'choir-gall'));
});

test('crafting currencies do what they say', () => {
  const r = rng(77);
  const it = makeItem({ base: 'leather_body', ilvl: 30, rarity: 'plain', rnd: r });
  assert.equal(applyCurrency(it, 'oil', r).ok, false, 'nothing to temper on a plain item');
  assert.ok(applyCurrency(it, 'binding', r).ok);
  assert.equal(it.rarity, 'marked'); assert.equal(it.affixes.length, 1);
  assert.ok(applyCurrency(it, 'binding', r).ok);
  assert.equal(it.affixes.length, 2);
  assert.ok(applyCurrency(it, 'binding', r).ok);
  assert.equal(it.rarity, 'storied', 'a third mark makes it storied'); assert.equal(it.affixes.length, 3);
  const ids = it.affixes.map((a) => a.id), vals = it.affixes.map((a) => a.v);
  let changed = false;
  for (let i = 0; i < 5 && !changed; i++) { applyCurrency(it, 'oil', r); changed = it.affixes.some((a, j) => a.v !== vals[j]); }
  assert.deepEqual(it.affixes.map((a) => a.id), ids, 'oil keeps the affixes');
  assert.ok(changed, 'oil rerolls their values');
  applyCurrency(it, 'salt', r);
  assert.equal(it.rarity, 'storied');
  assert.ok(it.affixes.length >= 3);
  const n = it.affixes.length;
  applyCurrency(it, 'scour', r);
  assert.equal(it.affixes.length, n - 1);
  it.quality = 18;
  applyCurrency(it, 'dust', r);
  assert.equal(it.quality, 20);
  assert.equal(applyCurrency(it, 'dust', r).ok, false, 'quality stops at 20 %');
  const res = applyCurrency(it, 'gall', r);
  assert.ok(res.ok && res.heard === GAME.CHOIR_SEAL_HEARD && it.rarity === 'choir', 'a Gall Seal: Choir-touched, and the Heard meter rises');
  assert.equal(Object.keys(CURRENCIES).length, 6);
});

test('quality raises a base\'s own figures; compare shows what changes', () => {
  const a = makeItem({ base: 'plate_body', rarity: 'plain', rnd: rng(1) });
  const b = { ...a, quality: 20 };
  assert.ok(itemMods(b).armour_cut > itemMods(a).armour_cut * 1.19);
  const sw = makeItem({ base: 'steel_sword', rarity: 'plain', quality: 10, rnd: rng(1) });
  assert.equal(itemMods(sw).melee_dmg_pct, 10);
  const cmp = compareMods(b, a);
  assert.ok(cmp.find((c) => c.key === 'armour_cut' && c.better));
  const empty = compareMods(a, null);
  assert.ok(empty.find((c) => c.key === 'kg' && !c.better), 'heavier than nothing');
});

test('crafting: recipes appended, armour from leather and iron, better stations make better pieces', () => {
  for (const r of ITEM_RECIPES) assert.ok(RECIPES.includes(r), r.id);
  const mail = RECIPES.find((r) => r.id === 'make_mail_body');
  assert.ok(mail.station === 'forge' && mail.heat);
  assert.ok(mail.in.find(([m, kg]) => m === 'iron' && kg > 10.5), 'more iron than the mail weighs');
  const items = { leather: { name: 'Tanned leather', kind: 'hide', kg: 5 } };
  assert.ok(planCraft(items, RECIPES.find((r) => r.id === 'make_leather_body')).ok);
  assert.ok(!planCraft(items, mail).ok);
  const tan = RECIPES.find((r) => r.id === 'tan_leather');
  assert.ok(tan.heat && tan.in.find(([m]) => m === 'bark') && tan.in.find(([m]) => m === 'hide'));
  const rank = (tier, seed) => { const r = rng(seed); let s = 0; for (let i = 0; i < 2000; i++) s += RARITIES[craftedItem('leather_body', tier, r).rarity].rank; return s / 2000; };
  assert.ok(rank(3, 1) > rank(0, 1) + 0.3, 'a forge beats bare hands');
  const f = craftedItem('leather_body', 3, rng(9), 5);
  assert.equal(f.ilvl, baseById('leather_body').ilvl + GAME.STATION[3].ilvl + 5, 'craft_ilvl adds levels');
  assert.equal(stationTier([{ prefab: 'stone_fire_pit', pos: { x: 0, y: 0, z: 2 } }], { x: 0, y: 0, z: 0 }), 1);
  assert.equal(stationTier([{ prefab: 'warden_fire_pit', pos: { x: 0, y: 0, z: 2 } }, { prefab: 'stone_forge', pos: { x: 3, y: 0, z: 0 } }], { x: 0, y: 0, z: 0 }), 3);
  assert.equal(stationTier([{ prefab: 'stone_forge', pos: { x: 30, y: 0, z: 0 } }], { x: 0, y: 0, z: 0 }), 0);
  // a Crafter run of a currency gives the pack item
  const p = new Pack(null);
  p.gear.add('stone_knife');
  p._add('ward-ash', 'Ward-ash', 'essence', 0.05); p._add('iron', 'Wrought iron', 'metal', 0.1);
  const c = new Crafter(p, { storage: null });
  assert.ok(c.start('cur_binding').ok);
  c.tick(1e6, {});
  assert.ok(Math.abs(p.kgOf('mark of binding') - CURRENCIES.binding.unit) < 1e-9);
});

test('gear: wear, rings in two slots, the ground, saving and loading', () => {
  const st = memStore();
  const g = new Gear(st);
  g.loadFor('fp1', 'survival');
  const r = rng(5);
  const ring1 = makeItem({ base: 'iron_ring', rarity: 'marked', ilvl: 10, rnd: r });
  const ring2 = makeItem({ base: 'iron_ring', rarity: 'plain', rnd: r });
  const sword = makeItem({ base: 'steel_sword', rarity: 'storied', ilvl: 25, rnd: r });
  for (const it of [ring1, ring2, sword]) g.add(it);
  assert.equal(g.equip(ring1.uid).slot, 'ring1');
  assert.equal(g.equip(ring2.uid).slot, 'ring2');
  assert.equal(g.equip(sword.uid).slot, 'main');
  assert.equal(g.equip(sword.uid, 'head').ok, false, 'a sword is not a hat');
  assert.equal(g.mainBase(), 'steel_sword');
  assert.ok(g.weaponIds().has('steel_sword'));
  g.drop(makeItem({ base: 'buckler', rarity: 'plain', rnd: r }), { x: 1, y: 2, z: 3 });
  assert.ok(g.save());
  const h = new Gear(st).loadFor('fp1', 'survival');
  assert.equal(h.items.length, 3);
  assert.equal(h.inSlot('ring2').uid, ring2.uid);
  assert.equal(h.inSlot('main').name, sword.name);
  assert.deepEqual(h.inSlot('main').affixes, sword.affixes);
  assert.equal(h.ground.length, 1);
  const gnd = h.nearestGround({ x: 1, y: 2, z: 3.5 }, 1);
  assert.ok(gnd && h.takeGround(gnd) && h.items.length === 4 && !h.ground.length);
  assert.equal(new Gear(st).loadFor('fp1', 'creative').items.length, 0, 'Creative keeps its own gear');
  const u = g.remove(sword.uid);
  assert.ok(u && !g.inSlot('main'));
});

test('bad and old saves never break the game', () => {
  const st = memStore();
  st.setItem(Gear.key('fp', 'survival'), '{not json');
  assert.equal(new Gear(st).loadFor('fp', 'survival').items.length, 0);
  st.setItem(Gear.key('fp', 'survival'), JSON.stringify({ v: GEAR_VERSION + 5, items: [{ base: 'mail_body' }] }));
  assert.equal(new Gear(st).loadFor('fp', 'survival').items.length, 0, 'a newer version loads as empty');
  st.setItem(Gear.key('fp', 'survival'), JSON.stringify({
    v: GEAR_VERSION,
    items: [{ uid: 'a', base: 'no_such_base' }, { uid: 'b', base: 'mail_body', rarity: 'weird', ilvl: 'x', affixes: [{ id: 'nope', v: 3 }, { id: 'thick', t: 99, v: 12 }] }, null, 7, { uid: 'c', base: 'iron_ring', rarity: 'relic', relic: 'gone' }],
    equipped: { body: 'b', head: 'b', ring1: 'zzz', nonsense: 'b' },
    ground: [{ x: 'a' }, { x: 1, y: 1, z: 1, item: { base: 'buckler' } }],
  }));
  const g = new Gear(st).loadFor('fp', 'survival');
  assert.equal(g.items.length, 1);
  const it = g.get('b');
  assert.equal(it.rarity, 'plain'); assert.equal(it.affixes.length, 1); assert.equal(it.affixes[0].t, AFFIXES.find((a) => a.id === 'thick').tiers.length - 1);
  assert.equal(g.inSlot('body').uid, 'b'); assert.equal(g.inSlot('head'), null);
  assert.equal(g.ground.length, 1);
  assert.equal(readItem(null), null);
  const round = readItem(writeItem(makeItem({ base: 'lodestar', ilvl: 40, rarity: 'choir', rnd: rng(8) })));
  assert.equal(round.rarity, 'choir'); assert.ok(round.drawback && round.affixes.some((a) => a.strong));
});

test('old packs: weapon ids and the Hide Cloak become plain items once', () => {
  const st = memStore();
  st.setItem(Pack.key('fp'), JSON.stringify({ v: 1, items: { timber: { name: 'Timber', kind: 'timber', kg: 3 } }, gear: ['hands', 'pickaxe', 'steel_sword', 'self_bow', 'hide_cloak'] }));
  const p = new Pack(st).loadForPlanet('fp');
  assert.ok(p.owns('steel_sword') && p.owns('hide_cloak'), 'the old pack still loads its gear');
  const g = new Gear(st).loadFor('fp', 'survival');
  const made = g.migrate([...p.gear], rng(1));
  assert.equal(made.length, 3);
  assert.ok(made.every((it) => it.rarity === 'plain'));
  assert.equal(g.inSlot('cloak').base, 'hide_cloak', 'the cloak stays worn');
  assert.equal(g.migrate([...p.gear], rng(1)).length, 0, 'once only');
  p.itemsKg = () => g.totalKg;
  assert.ok(Math.abs(p.totalKg - (3 + 1.2 + 0.7 + 2.5)) < 1e-6, 'timber, sword, bow and cloak in the load');
});
