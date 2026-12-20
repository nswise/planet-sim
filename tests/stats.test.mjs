// RPG STATS: the one registry of the player's modifiers and the helpers its hooks call (stats.js, RPG.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Stats, stats, STAT_KEYS, blowMul, armourHp, armourA, healthScale, blockShare, cantPowerMul, attackSpeedMul, fireJ, fmtStat } from '../src/engine/stats.js';
import { carryComfortKg, CARRY_COMFORT_KG, Pack } from '../src/engine/pack.js';
import { Gear } from '../src/engine/gear.js';
import { makeItem, rng } from '../src/engine/itemmath.js';
import { attackBlow } from '../src/engine/itemtables.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('sources add up; set replaces a source, clear removes it, onChange fires', () => {
  const s = new Stats();
  let calls = 0;
  const off = s.onChange(() => calls++);
  s.set('gear', { armour: 40, melee_dmg_pct: 10 });
  s.set('skills', { melee_dmg_pct: 5, carry_kg: 3 });
  assert.equal(s.get('armour'), 40);
  assert.equal(s.get('melee_dmg_pct'), 15);
  assert.ok(near(s.mul('melee_dmg_pct'), 1.15));
  s.set('gear', { armour: 10 });
  assert.equal(s.get('melee_dmg_pct'), 5);
  assert.equal(s.get('armour'), 10);
  assert.equal(s.set('gear', { armour: 10 }), false, 'the same contributions change nothing');
  s.clear('skills');
  assert.equal(s.get('carry_kg'), 0);
  assert.equal(calls, 4);
  off();
  s.set('x', { armour: 1 });
  assert.equal(calls, 4);
  assert.equal(s.get('unknown_key'), 0);
  s.set('x', { move_speed_pct: -500 });
  assert.equal(s.mul('move_speed_pct'), 0.1, 'a multiplier never falls below 0.1');
  assert.ok(STAT_KEYS.length >= 30);
});

test('blowMul: melee and ranged percentages, horrors, a clean blow', () => {
  const s = new Stats();
  s.set('gear', { melee_dmg_pct: 20, ranged_dmg_pct: 50, horror_dmg_pct: 100, crit_chance: 100 });
  const sword = { blow: 'swing' }, bow = { blow: 'shoot' };
  const a = blowMul({ J: 100, land: 0.7 }, sword, null, s, () => 0.5);
  assert.ok(near(a.J, 100 * 1.2 * 1.5) && a.land === 1 && a.crit, 'a clean blow lands fully at x1.5');
  s.set('gear', { melee_dmg_pct: 20, ranged_dmg_pct: 50, horror_dmg_pct: 100 });
  assert.ok(near(blowMul({ J: 100 }, bow, null, s).J, 150));
  assert.ok(near(blowMul({ J: 100 }, sword, { spec: { kind: 'horror' } }, s).J, 240));
  assert.ok(near(blowMul({ J: 100 }, sword, { spec: { kind: 'npc' } }, s).J, 120));
  s.set('gear', { fire_dmg_flat: 30, attack_speed_pct: 500 });
  assert.equal(fireJ(s), 30);
  assert.equal(attackSpeedMul(s), 2, 'attack speed is capped at x2');
});

test('armour: a blow of energy E comes through scaled by E / (E + A)', () => {
  const s = new Stats();
  assert.equal(armourHp(10, 140, 'cut', false, s), 10, 'no armour: all of it');
  s.set('gear', { armour_cut: 140 });
  assert.ok(near(armourHp(10, 140, 'cut', false, s), 5), 'A equal to the blow halves it');
  assert.equal(armourA('chop', s), 140);
  assert.equal(armourA('blunt', s), 0);
  s.set('gear', { armour: 20, armour_blunt: 60, horror_ward_pct: 50 });
  assert.ok(near(armourHp(10, 80, 'blunt', false, s), 10 * 80 / 160));
  assert.ok(near(armourHp(10, 80, 'blunt', true, s), 5 * 80 / 160), 'a ward turns a horror\'s share aside first');
  s.set('gear', { horror_ward_pct: 500 });
  assert.ok(armourHp(10, 80, 'blunt', true, s) >= 2 - 1e-9, 'a ward never stops more than 80 %');
});

test('worn plate against real blows: cuts mostly stopped, a troll hammer mostly not', () => {
  const g = new Gear(null), s = new Stats();
  const r = rng(3);
  for (const b of ['plate_body', 'plate_head', 'plate_legs', 'plate_hands', 'plate_feet']) { const it = makeItem({ base: b, rarity: 'plain', rnd: r }); g.add(it); g.equip(it.uid); }
  s.set('gear', g.mods());
  const orc = attackBlow('orc'), troll = attackBlow('troll'), wolf = attackBlow('wolf');
  const cut = armourHp(16, orc.J, orc.edge, false, s) / 16;
  const ham = armourHp(27, troll.J, troll.edge, false, s) / 27;
  const bite = armourHp(12, wolf.J, wolf.edge, false, s) / 12;
  assert.ok(cut < 0.15, `an orc's cut through full plate: ${(cut * 100).toFixed(0)} %`);
  assert.ok(ham > 0.85, `a troll's hammer through full plate: ${(ham * 100).toFixed(0)} %`);
  assert.ok(bite < 0.15, `a wolf's bite: ${(bite * 100).toFixed(0)} %`);
  assert.ok(g.totalKg > 15 && g.totalKg < 25, `a full plate harness weighs ${g.totalKg.toFixed(1)} kg (15-25 kg)`);
});

test('health, block, Cant power and carry', () => {
  const s = new Stats();
  s.set('gear', { max_health: 25 });
  assert.ok(near(healthScale(s), 0.8), '+25 Health: hurts are scaled by 100/125');
  s.set('gear', { shield_block: 50, block_pct: 10 });
  assert.ok(near(blockShare({ block: 0.25, hands: 1 }, s), 0.6), 'a knife with a shield blocks with the shield');
  assert.ok(near(blockShare({ block: 0.45, hands: 2 }, s), 0.55), 'a two-handed weapon cannot use the shield');
  assert.equal(blockShare({ block: 0, hands: 2 }, s), 0, 'a bow does not block');
  s.set('gear', { cant_power_pct: 10, cant_power_pct_SAAL: 20 });
  assert.ok(near(cantPowerMul('SAAL', s), 1.1 * 1.2));
  assert.ok(near(cantPowerMul('OUMBRA', s), 1.1));
  assert.ok(near(cantPowerMul('NEUTRAL', s), 1.1));
  // the shared registry feeds pack.js
  stats.set('test', { carry_kg: 6 });
  assert.equal(carryComfortKg(), CARRY_COMFORT_KG + 6);
  stats.clear('test');
  assert.equal(carryComfortKg(), CARRY_COMFORT_KG);
  assert.equal(fmtStat('melee_dmg_pct', 12), '+12 % Melee blow');
  assert.equal(fmtStat('cold_clo', -0.2), '−0.20 clo Warmth');
});

test('the pack counts items through itemsKg; without it the old weapon masses', () => {
  const p = new Pack(null);
  p.gear.add('steel_sword');
  assert.ok(near(p.gearKg, 1.2), 'old packs: the weapon ids still weigh');
  const g = new Gear(null);
  g.add(makeItem({ base: 'mail_body', rarity: 'plain', rnd: rng(1) }));
  p.itemsKg = () => g.totalKg;
  assert.ok(near(p.gearKg, 10.5) && near(p.totalKg, 10.5), 'a mail hauberk counts 10.5 kg in the load');
});
