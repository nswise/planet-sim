// WEAPONS: the pure combat maths (weaponmath.js), the recipes and the gear (WEAPONS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARM_W, blowJ, woundHarm, HEALTH, killJOf, WEAPONS, IMPROVISED, weaponSpec, isWeapon, WEAPON_GEAR, WEAPON_KG, WEAPON_RECIPES,
  WEAPON_NAMES, arrowSpeed, drawOf, ARROW_KG, BOW, slingSpeed, SLING, blowFatigue, segSeg, bodyColumn, meleeTarget, sweepHit,
  hurtReaction, HOSTILE_S, ATTACKS, attackOf, blockedHp, lootOf, LOOT, HORRORS, isHorror, BANE, HORROR_ORDINARY,
} from '../src/engine/weaponmath.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { HUNT, WOLF } from '../src/engine/creaturemind.js';
import { RECIPES, recipeById, Crafter } from '../src/engine/crafting.js';
import { EQUIPMENT } from '../src/engine/digrates.js';
import { Pack } from '../src/engine/pack.js';
import { throwSpeed } from '../src/engine/bodies.js';
import { BODY } from '../src/engine/bodymath.js';

const R = 3390000;
const W = (id) => weaponSpec(id);
let uid = 1;
const agent = (id, x, z, y = R) => ({ uid: uid++, id, spec: CREATURE_SPECS[id], pos: { x, y, z }, scale: 1 });
// blows to kill on average (land 0.8)
const blows = (id, w, s = {}) => Math.ceil(1 / woundHarm(id, { J: blowJ(w), edge: w.edge, mat: w.mat, ...s }).harm);

test('the list: 12 weapons from stone to the lore metals, each with a recipe or an existing one', () => {
  assert.ok(WEAPONS.length >= 8 && WEAPONS.length <= 12);
  for (const w of WEAPONS) {
    assert.ok(w.kg > 0 && w.kg < 3, `${w.id} kg`);
    assert.ok(['swing', 'thrust', 'shoot', 'sling'].includes(w.blow));
    assert.ok(RECIPES.some((r) => r.out.gear === w.id), `${w.id} has a recipe`);
    assert.ok(EQUIPMENT.some((e) => e.id === w.id), `${w.id} is pack equipment`);
    assert.ok(WEAPON_NAMES[w.id]);
  }
  for (const r of WEAPON_RECIPES) assert.equal(recipeById(r.id), r, `${r.id} is in RECIPES`);
  // no clash with existing ids
  const ids = RECIPES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'recipe ids are unique');
  const eq = EQUIPMENT.map((e) => e.id);
  assert.equal(new Set(eq).size, eq.length, 'equipment ids are unique');
  // forged things need heat; stone and wood things need the knife
  for (const id of ['iron_spear', 'seax', 'steel_sword', 'stariron_sword', 'orichalcum_axe', 'dsilver_spear']) assert.ok(recipeById(id).heat, id);
  for (const id of ['club', 'sling', 'self_bow', 'fire_spear', 'arrows']) assert.ok((recipeById(id).needs || []).includes('stone_knife'), id);
  assert.ok(isWeapon('sling') && !isWeapon('pickaxe') && W('pickaxe') && W('hands'));
  assert.ok(IMPROVISED.every((w) => !isWeapon(w.id)));
});

test('crafting: a bow and arrows from timber, hide and stone; weapons weigh in the pack', () => {
  const pack = new Pack(null);
  pack.addTimber(10, 2);
  pack._add('hide', 'Hide', 'hide', 1);
  pack._add('granite stones', 'Granite stones', 'rubble', 2);
  const cr = new Crafter(pack, { storage: null });
  assert.match(cr.blocker(recipeById('self_bow')), /Stone Knife/);
  cr.start('stone_knife'); cr.tick(3600);
  const kg0 = pack.totalKg;
  for (const id of ['self_bow', 'arrows', 'club', 'sling']) {
    assert.equal(cr.blocker(recipeById(id)), '', id);
    assert.ok(cr.start(id).ok, id); cr.tick(3 * 3600);
    if (recipeById(id).out.gear) assert.ok(pack.owns(id), id);
  }
  assert.ok(Math.abs(pack.kgOf('arrows') - 0.18) < 1e-9, 'six 30 g arrows');
  assert.ok(Math.abs(pack.gearKg - (WEAPON_KG.self_bow + WEAPON_KG.club + WEAPON_KG.sling + WEAPON_KG.stone_knife)) < 1e-9);
  // the weapons' mass counts in the load (the timber, hide and stone spent leave it)
  const spent = 2 + 0.1 + 0.4 + 0.1 + 2.5 + 0.2;
  assert.ok(Math.abs(pack.totalKg - (kg0 - spent + 0.18 + 0.7 + 1.5 + 0.1)) < 1e-6, `${pack.totalKg}`);
  // a forged blade waits for a fire
  pack._add('iron', 'Wrought iron', 'metal', 1);
  pack._add('coal', 'Coal', 'coal', 2);
  cr.start('seax');
  assert.equal(cr.tick(3600, { heat: false }), null);
  cr.tick(3600, { heat: true });
  assert.ok(pack.owns('seax'));
  // saved and loaded
  const p2 = new Pack(null); p2.fromJSON?.(pack.toJSON());
  if (p2.fromJSON) assert.ok(p2.owns('seax') && p2.owns('self_bow'));
});

test('blows: work done by the arm, shared with the weapon by mass', () => {
  for (const w of [...WEAPONS, ...IMPROVISED]) {
    if (w.blow === 'shoot' || w.blow === 'sling') continue;
    const J = blowJ(w);
    assert.ok(J > 20 && J < 200, `${w.id} ${J.toFixed(0)} J`);
  }
  assert.ok(blowJ(W('club')) > blowJ(W('seax')), 'a heavy two-handed swing carries more than a light one-handed one');
  assert.ok(blowJ(W('steel_sword'), 100) < 0.75 * blowJ(W('steel_sword'), 0) + 1e-9, 'worn out, you hit weaker');
  assert.equal(blowJ(W('steel_sword'), 50), blowJ(W('steel_sword'), 0));
  // club: ~140 J, near a baseball bat's ~100-200 J swing
  assert.ok(blowJ(W('club')) > 100 && blowJ(W('club')) < 200);
  // a one-handed knife thrust: 24-43 J, the UK Home Office stab-armour test energies
  assert.ok(blowJ(W('stone_knife')) > 24 && blowJ(W('stone_knife')) < 43, `${blowJ(W('stone_knife'))}`);
  assert.ok(blowJ(W('iron_spear')) > blowJ(W('stone_knife')));
  assert.ok(ARM_W.swing2 > ARM_W.swing1 && ARM_W.thrust2 > ARM_W.thrust1);
});

test('wounds: how many blows things take', () => {
  // the hunting loop's figures stay
  for (const k of ['raven', 'trout', 'wolf', 'stag']) assert.equal(HEALTH[k], HUNT[k].killJ);
  // a spear is the best early weapon: two thrusts for a wolf or a person, three for a stag
  assert.ok(blows('wolf', W('fire_spear')) <= 2);
  assert.ok(blows('pilgrim', W('fire_spear')) <= 2);
  assert.ok(blows('stag', W('fire_spear')) <= 3);
  // a club bludgeons slowly; fists barely
  assert.ok(blows('pilgrim', W('club')) >= 5 && blows('pilgrim', W('club')) <= 9);
  assert.ok(blows('pilgrim', W('hands')) >= 15);
  // iron beats fire-hardened wood; mail turns cuts
  assert.ok(blows('pilgrim', W('iron_spear')) <= blows('pilgrim', W('fire_spear')));
  assert.ok(blows('warden', W('seax')) > blows('villager', W('seax')), 'mail turns a cut');
  // a bane point gets through more of the armour
  const plain = woundHarm('dwarf', { J: 60, edge: 'pierce', mat: 'iron' }).harm, star = woundHarm('dwarf', { J: 60, edge: 'pierce', mat: 'stariron' }).harm;
  assert.ok(star > plain);
  // a troll takes a long fight
  assert.ok(blows('troll', W('steel_sword')) >= 10);
  // a full-draw arrow kills a person or a wolf at once more often than not (land 1)
  const a = 0.5 * ARROW_KG.arrows * arrowSpeed(1) ** 2;
  assert.ok(woundHarm('wolf', { J: a, edge: 'arrow', mat: 'stone', land: 1 }).harm >= 1);
  assert.ok(woundHarm('stag', { J: a, edge: 'arrow', mat: 'stone', land: 1 }).harm > 0.5);
  // size: a bigger animal takes more (mass ~ scale^3)
  assert.ok(killJOf('wolf', 1.2) > 1.7 * killJOf('wolf'));
  // a stone thrown hard (as creaturehunt.js scores it) still hurts the same as the hunting loop says
  const stone = 0.5 * 0.72 * 20 * 20;
  assert.ok(Math.abs(woundHarm('wolf', { J: stone, land: 1 }).harm - stone / HUNT.wolf.killJ) < 1e-9);
});

test('the horror rule: only fire, star-iron, orichalcum, drowned silver (and the Cant) truly hurt them', () => {
  assert.deepEqual([...HORRORS].sort(), ['choir_stalker', 'mi_go', 'shoggoth', 'star_spawn']);
  for (const h of HORRORS) {
    assert.ok(isHorror(h));
    for (const w of WEAPONS) {
      if (w.blow === 'shoot' || w.blow === 'sling') continue;
      const r = woundHarm(h, { J: blowJ(w), edge: w.edge, mat: w.mat });
      assert.equal(r.ordinary, !BANE.has(w.mat), `${w.id} vs ${h}`);
    }
  }
  const steel = woundHarm('choir_stalker', { J: blowJ(W('steel_sword')), edge: 'cut', mat: 'steel' });
  const star = woundHarm('choir_stalker', { J: blowJ(W('stariron_sword')), edge: 'cut', mat: 'stariron' });
  assert.ok(steel.ordinary && !star.ordinary);
  assert.ok(star.harm > 15 * steel.harm, 'star-iron does far more');
  assert.ok(1 / steel.harm > 100, 'a steel sword alone would take a hundred blows');
  assert.ok(Math.ceil(1 / star.harm) <= 10, 'a star-iron sword brings a Stalker down in a hard fight');
  // fire: 150 J a quarter second of standing in flame (weapons.js fireBurn)
  const burn = woundHarm('choir_stalker', { J: 150, mat: 'fire', land: 1 });
  assert.ok(!burn.ordinary && burn.harm > 0.04);
  assert.ok(HORROR_ORDINARY < 0.1);
  assert.ok(woundHarm('shoggoth', { J: 1e6, mat: 'cant', land: 1 }).harm === 1);
});

test('the bow and the sling: real speeds', () => {
  const v = arrowSpeed(1);
  assert.ok(v > 45 && v < 55, `self bow ~50 m/s, got ${v.toFixed(1)}`);
  assert.ok(Math.abs(0.5 * ARROW_KG.arrows * v * v - BOW.EFF * BOW.STORED_J) < 1e-9, '75 % of 50 J');
  assert.ok(arrowSpeed(0.5) < 0.55 * v && arrowSpeed(0) === arrowSpeed(BOW.MIN_DRAW));
  assert.ok(arrowSpeed(1, ARROW_KG['iron arrows']) < v, 'a heavier arrow is slower');
  assert.equal(drawOf(BOW.FULL_S * 2), 1); assert.equal(drawOf(0), 0);
  // sling: 0.25 kg at ~42 m/s, well past the same stone thrown by hand
  const s = slingSpeed(SLING.M_REF, 1);
  assert.ok(Math.abs(s - 42) < 0.01);
  assert.ok(s > 1.25 * throwSpeed(SLING.M_REF, 1), `${s} vs ${throwSpeed(SLING.M_REF, 1)}`);
  assert.ok(slingSpeed(0.05, 1) <= 50 && slingSpeed(0.05, 1) > s, 'a light stone goes faster, within published trials');
  assert.ok(slingSpeed(0.25, 0) === SLING.V_MIN && slingSpeed(0.25, 0.5) < s);
  assert.ok(0.5 * 0.25 * s * s > 200, 'about 220 J');
});

test('effort: blows cost Fatigue at ~10 met; heavier weapons more', () => {
  const f = (id) => blowFatigue(W(id), BODY.MET, BODY.FATIGUE_SUSTAIN_W, BODY.FATIGUE_W_PER_PT);
  for (const w of WEAPONS) assert.ok(blowFatigue(w) > 0);
  assert.ok(f('orichalcum_axe') > f('stone_knife'));
  // ten minutes of hard fighting (~one blow a second): several points of 100, as hard work is in body.js
  const tenMin = 600 * f('steel_sword') / ((W('steel_sword').windS + W('steel_sword').recoverS));
  assert.ok(tenMin > 4 && tenMin < 15, `${tenMin.toFixed(1)} pts`);
});

test('geometry: segments, bodies, what a blow reaches, what an arrow meets', () => {
  const o = { x: 0, y: 0, z: 0 };
  let r = segSeg(o, { x: 10, y: 0, z: 0 }, { x: 5, y: -1, z: 2 }, { x: 5, y: 1, z: 2 });
  assert.ok(Math.abs(r.d - 2) < 1e-9 && Math.abs(r.s - 0.5) < 1e-9);
  r = segSeg(o, o, { x: 3, y: 4, z: 0 }, { x: 3, y: 4, z: 0 });
  assert.ok(Math.abs(r.d - 5) < 1e-9);
  // a person stands 2 m ahead (east) of an eye 1.7 m up
  const eye = { x: 0, y: R + 1.7, z: 0 }, F = { x: 1, y: 0, z: 0 };
  const p = agent('pilgrim', 2, 0), wolf = agent('wolf', 1.5, 0.2), far = agent('warden', 3.2, 0), side = agent('villager', 0, 3);
  const col = bodyColumn(p);
  assert.ok(Math.abs(col.q1.y - col.q0.y - 1.8) < 1e-6, 'a person is a 1.8 m column');
  assert.equal(meleeTarget([p, far, side], eye, F, W('steel_sword').reach).agent, p);
  assert.equal(meleeTarget([far, side], eye, F, W('steel_sword').reach), null, 'out of reach');
  assert.equal(meleeTarget([far], eye, F, W('iron_spear').reach).agent, far, 'a spear reaches further');
  // a wolf is low: looking level over it you miss with a short knife, looking down you hit
  const down = { x: Math.cos(0.7), y: -Math.sin(0.7), z: 0 };
  assert.equal(meleeTarget([wolf], eye, down, W('stone_knife').reach).agent, wolf);
  const near = agent('villager', 1.2, 0), behind = agent('scribe', 2.2, 0);
  assert.equal(meleeTarget([behind, near], eye, F, W('iron_spear').reach).agent, near, 'the nearer body takes the blow');
  // a raven's drawn body hangs 0.2 m below its position (COMBAT: the capsules follow the model)
  const raven = agent('raven', 20, 0, R + 1.7);
  assert.equal(sweepHit([raven], { x: 19, y: R + 1.5, z: 0 }, { x: 21, y: R + 1.5, z: 0 }).agent, raven);
  // an arrow's frame-long path finds the first body along it
  const a1 = agent('stag', 30, 0), a2 = agent('stag', 25, 0);
  const hit = sweepHit([a1, a2], { x: 20, y: R + 1.2, z: 0 }, { x: 35, y: R + 1.2, z: 0 });
  assert.equal(hit.agent, a2);
  assert.equal(sweepHit([a1, a2], { x: 20, y: R + 1.2, z: 0 }, { x: 35, y: R + 1.2, z: 0 }, 0.05, a2.uid).agent, a1, 'skip one');
  assert.equal(sweepHit([a1], { x: 20, y: R + 5, z: 0 }, { x: 35, y: R + 5, z: 0 }), null, 'over its back');
  assert.equal(sweepHit([{ ...a1, dead: true }], { x: 20, y: R + 1.2, z: 0 }, { x: 35, y: R + 1.2, z: 0 }), null);
});

test('reactions: people run and call for help or fight back; monsters, wolves, horrors', () => {
  assert.deepEqual(hurtReaction('villager', { kind: 'npc', hpLeft: 0.8, survival: true }), { mode: 'flee', stagger: 0, call: true });
  assert.equal(hurtReaction('warden', { kind: 'npc', hpLeft: 0.8, survival: true }).mode, 'attack');
  assert.equal(hurtReaction('warden', { kind: 'npc', hpLeft: 0.2, survival: true }).mode, 'flee', 'badly hurt, even a warden runs');
  assert.equal(hurtReaction('warden', { kind: 'npc', hpLeft: 0.8, survival: false }).mode, 'flee', 'Creative: no one fights you');
  assert.equal(hurtReaction('orc', { kind: 'monster', hpLeft: 0.9, survival: true }).mode, 'attack');
  assert.equal(hurtReaction('goblin', { kind: 'monster', hpLeft: 0.3, survival: true }).mode, 'flee');
  assert.notEqual(hurtReaction('troll', { kind: 'monster', hpLeft: 0.9, survival: false }).mode, 'attack');
  assert.equal(hurtReaction('wolf', { kind: 'land', hpLeft: 0.9, survival: true, bold: 0.8 }).mode, 'attack');
  assert.equal(hurtReaction('wolf', { kind: 'land', hpLeft: 0.9, survival: true, bold: 0.2 }).mode, 'flee', 'a lone wolf by day runs');
  assert.equal(hurtReaction('stag', { kind: 'land', hpLeft: 0.9, survival: true }).mode, 'flee');
  const ord = hurtReaction('mi_go', { kind: 'horror', hpLeft: 0.99, survival: true, ordinary: true });
  assert.ok(ord.stagger >= 1 && ord.mode === 'attack', 'a mundane blow staggers it, then it comes on');
  assert.equal(hurtReaction('mi_go', { kind: 'horror', hpLeft: 0.2, survival: true, ordinary: false }).mode, 'flee');
  assert.ok(HOSTILE_S.npc >= HOSTILE_S.monster);
});

test('their blows: health taken, blocking, the brace', () => {
  assert.deepEqual(ATTACKS.wolf.hp, WOLF.BITE_HP, 'wolves keep the bite of creaturemind.js');
  for (const k of ['orc', 'troll', 'goblin', 'wight', 'giant_spider', 'choir_stalker', 'star_spawn', 'mi_go', 'shoggoth', 'warden', 'scout', 'dwarf', 'elf']) {
    const a = attackOf(k);
    assert.ok(a.hp[0] > 0 && a.hp[1] >= a.hp[0] && a.hp[1] <= 40, k);
    assert.ok(a.text.length > 5);
  }
  assert.ok(attackOf('troll').hp[0] > attackOf('goblin').hp[1], 'a troll hits harder than a goblin');
  const sw = W('steel_sword');
  assert.deepEqual(blockedHp(20, sw, true, 0.9), { hp: 8, blocked: 12 });
  assert.equal(blockedHp(20, sw, true, 0).hp, 20, 'from the side or behind, a block does nothing');
  assert.equal(blockedHp(20, sw, false, 1).hp, 20);
  assert.equal(blockedHp(20, W('self_bow'), true, 1).hp, 20, 'you cannot block with a bow');
  assert.ok(W('fire_spear').brace && W('iron_spear').brace && W('dsilver_spear').brace && !W('club').brace);
});

test('loot: modest; people and monsters only; animals are butchered instead', () => {
  for (const [id, list] of Object.entries(LOOT)) {
    const kg = lootOf(id).reduce((s, it) => s + it.kg, 0);
    assert.ok(kg <= 1.2, `${id} carries little`);
    assert.ok(['npc', 'monster'].includes(CREATURE_SPECS[id].kind), id);
    for (const it of lootOf(id)) assert.ok(it.id && it.name && it.kind && it.kg > 0);
    assert.equal(lootOf(id).length, list.length);
  }
  for (const k of ['stag', 'wolf', 'raven', 'trout', ...HORRORS]) assert.deepEqual(lootOf(k), []);
});

test('performance: the per-frame combat work with 30 creatures and 16 arrows in flight (node)', () => {
  const ids = ['stag', 'stag', 'stag', 'wolf', 'wolf', 'wolf', 'raven', 'raven', 'raven', 'raven', 'trout', 'trout', 'trout', 'trout',
    'pilgrim', 'warden', 'traveller', 'villager', 'scribe', 'scout', 'elf', 'dwarf', 'orc', 'goblin', 'troll', 'wight', 'choir_stalker', 'mi_go', 'star_spawn', 'shoggoth'];
  const agents = ids.map((id, i) => {
    const a = agent(id, Math.cos(i) * (3 + i * 2), Math.sin(i) * (3 + i * 2));
    a.wpn = { hostileUntil: i % 3 ? 1e9 : 0, staggerUntil: 0, fleeUntil: i % 5 ? 0 : 1e9 };
    a.mind = { mode: 'wander', state: 'calm' };
    return a;
  });
  const eye = { x: 0, y: R + 1.7, z: 0 }, F = { x: 0.8, y: -0.1, z: 0.59 };
  const arrows = Array.from({ length: 16 }, (_, i) => ({ p: { x: i, y: R + 1.5, z: -i }, v: { x: 50 * Math.cos(i), y: 2, z: 50 * Math.sin(i) } }));
  const p1 = { x: 0, y: 0, z: 0 };
  const burning = Array.from({ length: 40 }, (_, i) => ({ x: 100 + i, y: R, z: 100 }));
  let sink = 0;
  // what weapons.js pre() does each frame: the arrows' sweeps, the forcing loop
  // (a distance and a look test per hostile creature), and at 4 Hz the escalation
  // and fire tests; plus, now and then, a blow's target and its wound.
  const frame = (f) => {
    const dt = 1 / 60;
    for (const ar of arrows) {
      p1.x = ar.p.x + ar.v.x * dt; p1.y = ar.p.y + ar.v.y * dt; p1.z = ar.p.z + ar.v.z * dt;
      const h = sweepHit(agents, ar.p, p1);
      if (h) sink += h.s;
    }
    const slow = f % 15 === 0;
    for (const a of agents) {
      const st = a.wpn;
      const d = Math.hypot(a.pos.x - eye.x, a.pos.y - eye.y, a.pos.z - eye.z);
      if (slow) {
        sink += d < 5 ? 1 : 0;
        if (HORRORS.has(a.id)) for (const c of burning) if (Math.abs(c.x - a.pos.x) <= 2.5 && Math.abs(c.z - a.pos.z) <= 2.5) sink++;
      }
      if (st.fleeUntil > 0) { a.mind.mode = 'flee'; continue; }
      if (st.hostileUntil > 0 && d < 90) {
        const look = ((a.pos.x - eye.x) * F.x + (a.pos.y - eye.y) * F.y + (a.pos.z - eye.z) * F.z) / d > 0.72;
        a.mind.mode = look && a.id === 'choir_stalker' ? 'freeze' : 'attack';
      }
    }
    if (f % 30 === 0) {
      const t = meleeTarget(agents, eye, F, 2.7);
      if (t) sink += woundHarm(t.agent.id, { J: 60, edge: 'pierce', mat: 'iron' }).harm + hurtReaction(t.agent.id, { kind: t.agent.spec.kind, hpLeft: 0.5, survival: true }).stagger;
    }
  };
  for (let f = 0; f < 600; f++) frame(f);   // warm up
  const N = 6000, t0 = performance.now();
  for (let f = 0; f < N; f++) frame(f);
  const ms = (performance.now() - t0) / N;
  console.log(`# weapons per-frame work, 30 creatures + 16 arrows: ${(ms * 1000).toFixed(1)} µs`);
  assert.ok(Number.isFinite(sink));
  assert.ok(ms < 0.3, `${ms.toFixed(4)} ms a frame`);
});
