// CALLINGS: a starting weapon for every calling (callings.js, RPG.md "Callings").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALLINGS, CALLING_GAME, CALLING_IDS, AMMO, SLING_STONE_KG, callingById, callingKit, kitText, grantCalling,
  callingKey, readCalling, loadCalling, saveCalling, clearCalling, needsPicker,
} from '../src/engine/callings.js';
import { BRANCHES, SKILLS } from '../src/engine/progmath.js';
import { baseById } from '../src/engine/itemtables.js';
import { rng } from '../src/engine/itemmath.js';
import { ARROW_KG, weaponSpec } from '../src/engine/weaponmath.js';
import { Gear } from '../src/engine/gear.js';
import { Pack } from '../src/engine/pack.js';
import { takeStoneId } from '../src/engine/harvest.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('table: one calling per feat branch, original names, early weapons only', () => {
  assert.deepEqual([...CALLING_IDS].sort(), Object.keys(BRANCHES).sort());
  const names = new Set();
  for (const c of CALLINGS) {
    assert.ok(c.name && !names.has(c.name), `unique name ${c.name}`); names.add(c.name);
    assert.ok(c.line && c.line.length < 110, `${c.id}: one short line`);
    const b = baseById(c.weapon);
    assert.ok(b && b.kind === 'weapon' && b.slot === 'main', `${c.id}: ${c.weapon} is a weapon base`);
    assert.ok(b.ilvl <= CALLING_GAME.EARLY_ILVL, `${c.id}: early (item level ${b.ilvl})`);
    assert.ok(b.mat === 'stone' || b.mat === 'wood', `${c.id}: stone or wood, no forge`);
    assert.ok(SKILLS[c.skill] && SKILLS[c.skill].held, `${c.id}: a weapon skill`);
    if (b.ranged) assert.ok(c.ammo && AMMO[c.ammo], `${c.id}: a shooting weapon comes with ammunition`);
    else assert.equal(c.ammo, null);
    assert.ok(kitText(c.id).startsWith(b.name));
  }
  assert.ok(!CALLINGS.some((c) => c.weapon === 'stone_axe'), 'the stone axe stays a first-hour craft');
  assert.equal(callingById(CALLING_GAME.DEFAULT).id, 'warden');
  assert.equal(callingById('nope'), null);
  assert.equal(callingKit('nope'), null);
});

test('ammunition: real masses and the pack ids the weapons read', () => {
  assert.ok(SLING_STONE_KG > 0.22 && SLING_STONE_KG < 0.28, `a sling stone ~0.25 kg (${SLING_STONE_KG})`);
  assert.equal(AMMO.arrows.id, 'arrows');
  assert.equal(AMMO.arrows.each, ARROW_KG.arrows);
  const k = callingKit('builder');
  assert.ok(k.ammo.kg > 1.5 && k.ammo.kg < 2.5, 'a pouch of sling stones, ~2 kg');
  // harvest.js finds sling stones as stones to throw (the sling takes them through it)
  assert.equal(takeStoneId({ 'sling stones': { kind: 'rubble', kg: k.ammo.kg } }, SLING_STONE_KG), 'sling stones');
  // the bow's ammunition count, as weapons.js counts it
  const h = callingKit('hunter');
  assert.equal(Math.floor(h.ammo.kg / ARROW_KG.arrows + 1e-6), CALLING_GAME.ARROWS);
});

test('grant: a plain weapon worn in the main hand, ammunition in the pack', () => {
  for (const c of CALLINGS) {
    const gear = new Gear(null), pack = new Pack();
    const before = pack.totalKg;
    const r = grantCalling(gear, pack, c.id, rng(7));
    assert.ok(r && r.added && r.worn, c.id);
    assert.equal(r.item.base, c.weapon);
    assert.equal(r.item.rarity, 'plain');
    assert.equal(r.item.affixes.length, 0, 'no bonus beyond the weapon');
    assert.equal(gear.mainBase(), c.weapon);
    assert.equal(gear.inSlot('main').uid, r.item.uid);
    assert.ok(weaponSpec(gear.mainBase()), 'key 1 can take it up');
    if (c.ammo) {
      const a = AMMO[c.ammo];
      assert.ok(Math.abs(pack.kgOf(a.id) - a.each * a.n) < 1e-9, `${c.id}: ammunition in the pack`);
      assert.equal(pack.items[a.id].kind, a.kind);
    } else assert.equal(r.ammo, null);
    assert.ok(pack.totalKg >= before - 1e-9);
  }
});

test('grant: a full gear store returns the item unadded (the browser drops it at your feet)', () => {
  const gear = new Gear(null), pack = new Pack();
  for (let i = 0; i < 60; i++) assert.ok(grantCalling(gear, null, 'scribe', rng(i + 1)).added);
  const r = grantCalling(gear, pack, 'hunter', rng(99));
  assert.equal(r.added, false); assert.equal(r.worn, false);
  assert.ok(pack.kgOf('arrows') > 0, 'the ammunition still goes into the pack');
  assert.equal(grantCalling(gear, pack, 'nope'), null);
});

test('grant on an old save: replaces what is in the main hand, keeps it carried', () => {
  const gear = new Gear(null), pack = new Pack();
  const old = grantCalling(gear, pack, 'smith', rng(3)).item;
  const r = grantCalling(gear, pack, 'warden', rng(4));
  assert.equal(gear.mainBase(), 'fire_spear');
  assert.ok(gear.get(old.uid), 'the old club is still carried');
  assert.ok(r.worn);
});

test('saves: per planet and mode, defensive, old saves have none', () => {
  const st = memStore();
  assert.equal(loadCalling(st, 'fpA', 'survival'), null, 'a save from before callings: none, so the picker shows');
  assert.ok(saveCalling(st, 'fpA', 'survival', { id: 'hunter', granted: true, t: 5 }));
  assert.deepEqual(loadCalling(st, 'fpA', 'survival'), { id: 'hunter', granted: true, t: 5 });
  assert.equal(loadCalling(st, 'fpA', 'creative'), null, 'per mode');
  assert.equal(loadCalling(st, 'fpB', 'survival'), null, 'per planet');
  assert.ok(callingKey('fpA', 'survival').includes(`v${CALLING_GAME.VERSION}`));
  // broken, unknown and newer saves load as not chosen, never throw
  st.setItem(callingKey('fpC', 'survival'), '{not json');
  assert.equal(loadCalling(st, 'fpC', 'survival'), null);
  for (const bad of [null, 7, 'x', [], { v: 1 }, { v: 1, id: 'paladin' }, { v: 99, id: 'warden' }, { v: 0, id: 'warden' }, { v: 1, id: 3 }]) assert.equal(readCalling(bad), null, JSON.stringify(bad));
  assert.equal(saveCalling(st, 'fpA', 'survival', { id: 'paladin' }), false);
  assert.equal(loadCalling(null, 'fpA', 'survival'), null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.equal(loadCalling(throwing, 'fpA', 'survival'), null);
  assert.equal(saveCalling(throwing, 'fpA', 'survival', { id: 'warden' }), false);
  // a new Survival run forgets it
  assert.ok(clearCalling(st, 'fpA', 'survival'));
  assert.equal(loadCalling(st, 'fpA', 'survival'), null);
});

test('picker: Survival only, once the run has started, never again once chosen', () => {
  assert.equal(needsPicker('creative', true, null), false, 'Creative has everything already');
  assert.equal(needsPicker('survival', false, null), false, 'not before the run starts');
  assert.equal(needsPicker('survival', true, null), true);
  assert.equal(needsPicker('survival', true, { id: 'warden', granted: true }), false);
});

test('no regrant on reload: the weapon and the calling come back from their saves, once', () => {
  const st = memStore();
  const gear = new Gear(st), pack = new Pack();
  gear.loadFor('fpR', 'survival');
  assert.equal(needsPicker('survival', true, loadCalling(st, 'fpR', 'survival')), true);
  grantCalling(gear, pack, 'builder', rng(11));
  gear.save();
  saveCalling(st, 'fpR', 'survival', { id: 'builder', granted: true, t: 1 });
  // reload
  const gear2 = new Gear(st).loadFor('fpR', 'survival');
  const saved = loadCalling(st, 'fpR', 'survival');
  assert.equal(needsPicker('survival', true, saved), false, 'no picker, so no second sling');
  assert.equal(gear2.items.filter((it) => it.base === 'sling').length, 1);
  assert.equal(gear2.mainBase(), 'sling');
  // losing the weapon does not bring it back: the calling is still saved
  gear2.remove(gear2.inSlot('main').uid);
  assert.equal(needsPicker('survival', true, loadCalling(st, 'fpR', 'survival')), false);
});
