// CREATURES step 3: senses, awareness, species reactions, the hunting loop (CREATURES.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { SENSES, NOISE_DB, senseProfile, hearRadius, ambientDb, impactDb, sightRange, inFov, scentRange, perceive } from '../src/engine/creaturesense.js';
import {
  CreatureMinds, AWARE, newMind, stepAwareness, wolfBoldness, impactHarm, carcassYield, butcherJob, butcherTool,
  spoilHours, freshShare, CarcassLedger, HUNT, WOLF,
} from '../src/engine/creaturemind.js';
import { RECIPES, planCraft, recipeById, Crafter } from '../src/engine/crafting.js';
import { Pack } from '../src/engine/pack.js';
import { heatBalance, wornClo, BODY, foodPoints, HIDE_CLOAK_CLO } from '../src/engine/bodymath.js';
import { EQUIPMENT, HUNT_GEAR } from '../src/engine/digrates.js';

const R = 3390000;
const U = { x: 0, y: 1, z: 0 };
const P = { x: 0, y: R + 1.7, z: 0 };
// an agent on the ground at (east x, north z) metres from the player, facing heading (hx, hz)
let uid = 1;
function agent(id, x, z, hx = 1, hz = 0) {
  return { uid: uid++, id, spec: CREATURE_SPECS[id], pos: { x, y: R, z }, H: { x: hx, y: 0, z: hz }, scale: 1, state: 'wander', phase: 1, circleDir: 1, wanderTurn: 0, stateTimer: 3 };
}
function ctx(over = {}) {
  return {
    now: 0, dt: 0.05, player: { ...P }, U, agents: [], light: 1, vis: 60000, moving: false, running: false,
    vel: { x: 0, y: 0, z: 0 }, noiseDb: NOISE_DB.still, ambient: 30, wind: { x: 0, y: 0, z: 0 }, windSpeed: 0, rain: 0,
    lit: false, litRange: 140, fires: [], night: false, wink: false, sunDot: 0.5, choirTier: 0, survival: true,
    weak: false, sheltered: false, threwAt: -1e9, attractors: [], impacts: [], ...over,
  };
}
const dist = (a, p) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y, a.pos.z - p.z);
// run the minds for t seconds; returns the last behaviour of each agent
function run(minds, c, t, look = false) {
  const out = new Map();
  const steps = Math.round(t / c.dt);
  for (let i = 0; i < steps; i++) {
    c.now += c.dt;
    minds.beginFrame(c);
    c.impacts = [];
    for (const a of c.agents) out.set(a, minds.behavior(a, { dist: dist(a, c.player), lookingAt: look, nearFireDist: 999, expired: false }));
  }
  return out;
}

test('senses: noise ranks walking < running < digging < felling; wind and rain mask it', () => {
  const r = (L) => hearRadius(L, 0, 30);
  assert.ok(r(NOISE_DB.walk) < r(NOISE_DB.run) && r(NOISE_DB.run) < r(NOISE_DB.dig) && r(NOISE_DB.dig) <= r(NOISE_DB.fell));
  assert.ok(r(NOISE_DB.walk) > 3 && r(NOISE_DB.walk) < 10, 'a walker is heard a few metres off by a person');
  assert.ok(hearRadius(NOISE_DB.walk, SENSES.wolf.ear) > 2.5 * r(NOISE_DB.walk), 'a wolf hears far better');
  assert.ok(ambientDb(12) > ambientDb(0) + 10 && ambientDb(0, 10) > ambientDb(0), 'wind and rain raise the background');
  assert.ok(hearRadius(NOISE_DB.run, 6, ambientDb(14)) < hearRadius(NOISE_DB.run, 6, 30) / 4, 'a gale hides your footfalls');
  assert.ok(impactDb(144) > 80 && impactDb(144) < 84, 'a fist stone at 20 m/s on rock ~82 dB');
  assert.ok(impactDb(144, true) < impactDb(144));
});

test('senses: sight by light, fog, movement and a carried light; field of view', () => {
  const st = senseProfile('stag');
  const dayMoving = sightRange(st, { light: 1, moving: true });
  const dayStill = sightRange(st, { light: 1, moving: false });
  assert.ok(dayMoving > 3 * dayStill, 'deer see movement far better than a still shape');
  assert.ok(sightRange(st, { light: 0.1, moving: true }) < dayMoving, 'worse at night');
  assert.ok(sightRange(senseProfile('pilgrim'), { light: 0.1, moving: true }) < 0.45 * sightRange(senseProfile('pilgrim'), { light: 1, moving: true }), 'people see poorly at night');
  assert.ok(sightRange(st, { light: 0.1, moving: false, lit: true }) > 60, 'a lantern at night shows from afar');
  assert.ok(sightRange(st, { light: 1, moving: true, vis: 50 }) <= 35, 'fog caps sight');
  assert.ok(inFov({ x: 1, y: 0, z: 0 }, U, 10, 0, 1, 250));
  assert.ok(!inFov({ x: 1, y: 0, z: 0 }, U, -10, 0, 0, 250), 'a wolf does not see straight behind');
  assert.ok(inFov({ x: 1, y: 0, z: 0 }, U, -10, 0, 0, 360), 'horrors see all round');
  assert.equal(senseProfile('elf'), SENSES.npc);
  assert.equal(senseProfile('troll'), SENSES.monster);
});

test('senses: scent carries far downwind, hardly upwind', () => {
  const st = senseProfile('stag');
  const down = scentRange(st, 1, 4), cross = scentRange(st, 0, 4), up = scentRange(st, -1, 4), calm = scentRange(st, 0, 0);
  assert.ok(down > 200 && up <= 6 && cross < 60 && calm >= 30, `${down} ${cross} ${up} ${calm}`);
  assert.equal(scentRange(senseProfile('raven'), 1, 4), 0, 'ravens hunt by eye');
  const p = perceive(st, { dist: 150, fovOk: false, light: 1, moving: false, noiseDb: NOISE_DB.still, ambient: 30, windCos: 1, windSpeed: 4 });
  assert.equal(p.cause, 'scent');
  assert.ok(p.smell > 0.3);
});

test('awareness: unaware -> curious -> alert -> react, then fades back with hysteresis', () => {
  const m = newMind(0);
  const seen = [];
  for (let i = 0; i < 40; i++) { stepAwareness(m, 0.5, 0.25); if (seen[seen.length - 1] !== m.state) seen.push(m.state); }
  assert.deepEqual(seen, ['unaware', 'curious', 'alert', 'react']);
  // fades: react -> ... -> unaware within ~25 s
  let t = 0;
  while (m.state !== 'unaware' && t < 60) { stepAwareness(m, 0, 0.25); t += 0.25; }
  assert.equal(m.state, 'unaware');
  assert.ok(t > 12 && t < 30, `faded in ${t} s`);
  // just under a threshold does not drop the state at once
  const h = newMind(0); h.aw = AWARE.ALERT + 0.01; stepAwareness(h, 0, 0.01);
  h.aw = AWARE.ALERT - 0.02; stepAwareness(h, 0, 0.01);
  assert.equal(h.state, 'alert');
});

test('stag: winds you from downwind and bolts, the herd with it; upwind you get close', () => {
  const minds = new CreatureMinds();
  // the wind blows from the player towards +x: a stag at +x 140 m is downwind
  const s1 = agent('stag', 140, 0, 1, 0), s2 = agent('stag', 160, 25, 1, 0);
  const c = ctx({ agents: [s1, s2], wind: { x: 4, y: 0, z: 0 }, windSpeed: 4 });
  const b = run(minds, c, 1.5);
  assert.equal(s1.mind.mode, 'flee');
  assert.equal(b.get(s1).state, 'flee');
  assert.equal(b.get(s1).clip, 'Run');
  assert.equal(s2.mind.mode, 'flee', 'the herd runs too');
  // upwind (stag at -x), standing still, 20 m off, facing away: it does not know you are there
  const m2 = new CreatureMinds();
  const s3 = agent('stag', -20, 0, -1, 0);
  const c2 = ctx({ agents: [s3], wind: { x: 4, y: 0, z: 0 }, windSpeed: 4 });
  const b2 = run(m2, c2, 3);
  assert.notEqual(s3.mind.mode, 'flee');
  assert.ok(['wander', 'idle'].includes(b2.get(s3).state), 'it keeps grazing (no by-distance spook)');
  // walking up on it: it hears you, stops and stares, then slips away or bolts
  c2.moving = true; c2.noiseDb = NOISE_DB.walk; c2.player.x = -12;
  run(m2, c2, 2);
  assert.ok(['stare', 'slip', 'flee'].includes(s3.mind.mode), s3.mind.mode);
});

test('wolf: shy by day, bold at night in a pack, attacks the weak, fears fire and stones', () => {
  assert.ok(wolfBoldness({ night: false }) < 0.3);
  assert.ok(wolfBoldness({ night: true, packN: 3 }) >= 0.55);
  assert.ok(wolfBoldness({ night: true, packN: 3, weak: true }) >= 0.85);
  assert.ok(wolfBoldness({ night: true, packN: 3, lit: true, sheltered: true }) < wolfBoldness({ night: true, packN: 3 }));
  // day, alone: it keeps away
  const md = new CreatureMinds();
  const wd = agent('wolf', -30, 0, 1, 0);
  run(md, ctx({ agents: [wd], moving: true, running: true, noiseDb: NOISE_DB.run }), 3);
  assert.ok(['stare', 'slip'].includes(wd.mind.mode), wd.mind.mode);
  // night, a pack of 3, you weak in Survival: they attack, and bites land
  const mn = new CreatureMinds();
  const bites = [];
  mn.onBite = (a, hp) => bites.push(hp);
  const pack = [agent('wolf', -25, 0, 1, 0), agent('wolf', -28, 5, 1, 0), agent('wolf', -27, -5, 1, 0)];
  const cn = ctx({ agents: pack, night: true, light: 0.15, weak: true, moving: true, running: true, noiseDb: NOISE_DB.run, sunDot: -0.3 });
  run(mn, cn, 3);
  assert.equal(pack[0].mind.mode, 'attack');
  // bring one to the player: it bites (Survival), then backs off
  pack[0].pos.x = -1;
  run(mn, cn, 0.2);
  assert.ok(bites.length >= 1 && bites[0] >= WOLF.BITE_HP[0] && bites[0] <= WOLF.BITE_HP[1]);
  assert.equal(pack[0].mind.mode, 'retreat');
  // Creative: no attack (they test you instead), no bites
  const mc = new CreatureMinds(); const bc = []; mc.onBite = (a, hp) => bc.push(hp);
  const wc = [agent('wolf', -25, 0), agent('wolf', -26, 4), agent('wolf', -26, -4)];
  run(mc, ctx({ agents: wc, night: true, light: 0.15, weak: true, survival: false, moving: true, running: true, noiseDb: NOISE_DB.run }), 3);
  assert.notEqual(wc[0].mind.mode, 'attack');
  wc[0].pos.x = -1; run(mc, ctx({ agents: wc, night: true, survival: false }), 0.3);
  assert.equal(bc.length, 0);
  // a fire pit beside it: it runs from the fire
  const mf = new CreatureMinds();
  const wf = agent('wolf', -20, 0);
  const cf = ctx({ agents: [wf], night: true, light: 0.15, fires: [{ x: -22, y: R, z: 0, r: WOLF.FIRE_R }] });
  const bf = run(mf, cf, 1);
  assert.equal(wf.mind.mode, 'fire');
  assert.equal(bf.get(wf).state, 'flee');
  // struck by a stone: it flees and the pack breaks off
  const ms = new CreatureMinds();
  const ps = [agent('wolf', -10, 0), agent('wolf', -12, 4)];
  const cs = ctx({ agents: ps, night: true, light: 0.15, weak: true, moving: true, running: true, noiseDb: NOISE_DB.run });
  run(ms, cs, 2);
  ms.hit(ps[0], { m: 0.72, v: 20, from: cs.player });
  assert.ok(!ps[0].dead, 'one stone does not kill a wolf');
  run(ms, cs, 0.5);
  assert.equal(ps[0].mind.mode, 'flee');
  assert.equal(ps[1].mind.mode, 'flee');
});

test('raven: a sentinel that caws on seeing you and wakes the woods; it gathers over a carcass', () => {
  const minds = new CreatureMinds();
  const calls = [];
  minds.onCall = (id, d) => calls.push(id);
  const rv = agent('raven', 30, 0, -1, 0); rv.pos.y = R + 25;
  const st = agent('stag', 60, 40, 1, 0);
  const c = ctx({ agents: [rv, st], moving: true, noiseDb: NOISE_DB.still });
  run(minds, c, 2);
  assert.ok(calls.includes('raven'), 'it caws');
  assert.ok(st.mind.aw >= 0.5, 'the stag nearby takes note');
  assert.equal(rv.mind.mode, 'over', 'it circles over you for a while');
  // a carcass 150 m away draws it once you are out of sight
  const m2 = new CreatureMinds();
  const r2 = agent('raven', 200, 0); r2.pos.y = R + 30;
  const c2 = ctx({ agents: [r2], light: 0.15, attractors: [{ x: 300, y: R, z: 0, kind: 'carcass' }] });
  const b2 = run(m2, c2, 1);
  assert.equal(r2.mind.mode, 'over');
  assert.ok(b2.get(r2).steer && b2.get(r2).target.x === 300);
});

test('trout scatter from footfalls on the bank; people greet or back away; horrors follow the Choir', () => {
  const mt = new CreatureMinds();
  const tr = agent('trout', 8, 0); tr.pos.y = R - 0.5;
  const bt = run(mt, ctx({ agents: [tr], moving: true, running: true, noiseDb: NOISE_DB.run }), 0.6);
  assert.equal(bt.get(tr).state, 'flee');
  const mt2 = new CreatureMinds();
  const tr2 = agent('trout', 8, 0);
  const bt2 = run(mt2, ctx({ agents: [tr2] }), 0.6);
  assert.equal(bt2.get(tr2).state, 'swim', 'a still figure 8 m off does not scare them');

  const mp = new CreatureMinds();
  const pg = agent('pilgrim', 15, 0, -1, 0);
  const cp = ctx({ agents: [pg], moving: true, noiseDb: NOISE_DB.walk });
  const bp = run(mp, cp, 3);
  assert.equal(bp.get(pg).state, 'greet');
  cp.threwAt = cp.now;
  const bp2 = run(mp, cp, 0.6);
  assert.equal(pg.mind.mode, 'backoff');
  assert.equal(bp2.get(pg).state, 'flee');

  const mh = new CreatureMinds();
  const cs = agent('choir_stalker', 30, 0, -1, 0);
  const ch = ctx({ agents: [cs], night: true, light: 0.12, sunDot: -0.3, choirTier: 2, lit: true });
  const bh = run(mh, ch, 1);
  assert.equal(bh.get(cs).state, 'drawn');
  const bw = run(mh, ch, 0.5, true);
  assert.equal(bw.get(cs).state, 'freeze', 'it still freezes when watched');
  const m0 = new CreatureMinds();
  const cs0 = agent('choir_stalker', 30, 0, -1, 0);
  run(m0, ctx({ agents: [cs0], night: true, light: 0.12, choirTier: 0, lit: true }), 1);
  assert.equal(cs0.mind.mode, '', 'unheard: the old stalking rules');

  const mm = new CreatureMinds();
  const orc = agent('orc', 10, 0, -1, 0);
  const co = ctx({ agents: [orc], moving: true, noiseDb: NOISE_DB.walk });
  const bo = run(mm, co, 3);
  assert.equal(orc.mind.mode, 'threaten');
  assert.ok(['stalk', 'circle'].includes(bo.get(orc).state));
});

test('onCreatureAlert: called on alerts, may change the reaction', () => {
  const minds = new CreatureMinds();
  const evs = [];
  const off = minds.onCreatureAlert((ev) => { evs.push(ev); if (ev.agent.id === 'pilgrim') ev.reaction = 'backoff'; });
  const pg = agent('pilgrim', 12, 0, -1, 0);
  run(minds, ctx({ agents: [pg], moving: true, noiseDb: NOISE_DB.walk }), 3);
  assert.ok(evs.length >= 1);
  assert.ok(['alert', 'react'].includes(evs[0].to));
  assert.equal(pg.mind.mode, 'backoff');
  off();
  assert.equal(minds.alertFns.length, 0);
});

test('hunting: stones kill small game, a stag needs a boulder; carcass, butchering, spoilage', () => {
  assert.equal(impactHarm('raven', 0.72, 20), 1, 'one good stone kills a raven');
  assert.ok(impactHarm('stag', 0.72, 20) < 0.15, 'a stone only hurts a stag');
  assert.equal(impactHarm('stag', 724, 3), 1, 'a rolling boulder kills it');
  assert.equal(impactHarm('pilgrim', 0.72, 20), 0, 'people are not game');
  const minds = new CreatureMinds();
  const kills = [];
  minds.onKill = (a) => kills.push(a.id);
  const st = agent('stag', 20, 0);
  minds.beginFrame(ctx({ agents: [st] }));
  for (let i = 0; i < 5; i++) minds.hit(st, { m: 0.72, v: 22 });
  assert.ok(!st.dead && st.hp < 0.5, 'wounded');
  const b = minds.behavior(st, { dist: 20, nearFireDist: 999 });
  assert.ok(b.speed < CREATURE_SPECS.stag.runSpeed * 0.7, 'a wounded stag limps');
  minds.hit(st, { m: 724, v: 3 });
  assert.ok(st.dead);
  assert.deepEqual(kills, ['stag']);
  assert.equal(minds.behavior(st, { dist: 20 }), null);

  const y = carcassYield('stag', 1);
  assert.ok(y.meatKg > 35 && y.meatKg < 50 && y.hideKg > 5, JSON.stringify(y));
  assert.ok(carcassYield('stag', 1.1).meatKg > y.meatKg * 1.3, 'mass goes as scale cubed');
  const c = { meat: y.meatKg, hide: y.hideKg };
  const knife = butcherJob(c, 'knife'), hands = butcherJob(c, 'hands');
  assert.ok(knife.hideKg > 0 && hands.hideKg === 0 && hands.noHide);
  assert.ok(hands.seconds > 3 * knife.seconds && hands.meatKg < knife.meatKg);
  assert.ok(knife.takesMeat <= 8.001);
  assert.ok(butcherJob({ meat: 0.4, hide: 0, small: true }, 'knife').seconds < 10, 'small game is quick');
  assert.equal(butcherTool((id) => id === 'stone_knife'), 'knife');
  assert.equal(butcherTool((id) => id === 'stone_axe'), 'axe');
  assert.equal(butcherTool(() => false), 'hands');
  // spoilage: a day fresh at 15 C, faster when warm, none frozen
  assert.equal(freshShare(spoilHours(20, 15)), 1);
  assert.ok(freshShare(spoilHours(48, 15)) < 0.6);
  assert.ok(spoilHours(10, 25) > 1.9 * spoilHours(10, 15));
  assert.equal(spoilHours(100, -5), 0);
  // the ledger: saved per planet, ages and drops the spoilt
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  const L = new CarcassLedger(storage).loadForPlanet('fp1');
  const rec = L.add({ id: 'wolf', pos: { x: 1, y: R, z: 2 }, scale: 1 }, 10);
  assert.ok(rec.meat > 10 && rec.hide > 2);
  L.save();
  const L2 = new CarcassLedger(storage).loadForPlanet('fp1');
  assert.equal(L2.list.length, 1);
  assert.equal(L2.list[0].id, 'wolf');
  assert.equal(new CarcassLedger(storage).loadForPlanet('fp2').list.length, 0, 'per planet');
  assert.equal(L2.age(10 + 24 * 4, 15).length, 1, 'gone after four warm days');
  assert.equal(L2.list.length, 0);
  assert.ok(HUNT.trout.small && HUNT.raven.small && !HUNT.stag.small);
});

test('crafting and the body: stone knife, hide cloak (+clo), roast meat by a fire', () => {
  assert.ok(HUNT_GEAR.every((g) => EQUIPMENT.some((e) => e.id === g.id)));
  const pack = new Pack(null);
  pack._add('granite stones', 'Granite stones', 'rubble', 1);
  pack._add('hide', 'Hide', 'hide', 7);
  pack._add('raw meat', 'Raw meat', 'food', 2);
  pack.addTimber(2, 1);
  const cr = new Crafter(pack, { storage: null });
  assert.match(cr.blocker(recipeById('hide_cloak')), /Stone Knife/);
  assert.equal(cr.blocker(recipeById('stone_knife')), '');
  cr.start('stone_knife');
  cr.tick(3600);
  assert.ok(pack.owns('stone_knife'));
  assert.equal(cr.blocker(recipeById('hide_cloak')), '');
  cr.start('hide_cloak'); cr.tick(3600);
  assert.ok(pack.owns('hide_cloak'));
  assert.ok(pack.kgOf('hide') < 4.01);
  // roasting needs a fire
  cr.start('roast_meat');
  assert.equal(cr.tick(3600, { heat: false }), null);
  cr.tick(3600, { heat: true });
  assert.ok(pack.kgOf('roast meat') > 0.2);
  assert.ok(planCraft(pack.items, recipeById('roast_meat')).ok);
  assert.ok(RECIPES.some((r) => r.id === 'roast_meat' && r.heat));
  // the cloak keeps you warmer
  assert.equal(wornClo(new Set()), BODY.CLO);
  assert.equal(wornClo(pack.gear), BODY.CLO + HIDE_CLOAK_CLO);
  const M = 120, s = { core: 37, wet: 0 };
  const bare = heatBalance({ T: -5, wind: 3 }, s, M), cloak = heatBalance({ T: -5, wind: 3, clo: wornClo(pack.gear) }, s, M);
  assert.ok(cloak.dry < bare.dry * 0.85, `${cloak.dry} < ${bare.dry}`);
  // meat: roasting gives more of its energy; raw counts less
  assert.ok(foodPoints('roast meat', 0.27) > foodPoints('raw meat', 0.35), 'the roast portion beats the raw meat it came from');
});

test('performance: 30 creatures, all minds, under 0.5 ms a frame (node)', () => {
  const minds = new CreatureMinds();
  const ids = ['stag', 'stag', 'stag', 'wolf', 'wolf', 'wolf', 'raven', 'raven', 'raven', 'raven', 'trout', 'trout', 'trout', 'trout',
    'pilgrim', 'warden', 'traveller', 'villager', 'scribe', 'scout', 'elf', 'dwarf', 'orc', 'goblin', 'troll', 'wight', 'choir_stalker', 'mi_go', 'star_spawn', 'shoggoth'];
  const agents = ids.map((id, i) => { const a = agent(id, Math.cos(i) * (20 + i * 3), Math.sin(i) * (20 + i * 3)); if (id === 'raven') a.pos.y = R + 25; return a; });
  const c = ctx({ agents, night: true, light: 0.2, moving: true, running: true, noiseDb: NOISE_DB.run, wind: { x: 3, y: 0, z: 1 }, windSpeed: 3.2, choirTier: 2,
    fires: [{ x: 40, y: R, z: 0, r: 12 }], attractors: [{ x: 60, y: R, z: 30, kind: 'carcass' }], weak: true });
  run(minds, c, 2);   // warm up
  const frames = 2000;
  const t0 = performance.now();
  run(minds, c, frames * c.dt);
  const ms = (performance.now() - t0) / frames;
  console.log(`creature minds: ${ms.toFixed(4)} ms/frame for 30 creatures (node)`);
  assert.ok(ms < 0.5, `${ms} ms`);
});
