// BODY: the player's body in Survival (bodymath.js pure rules; body.js run
// with stand-ins for the browser): heat balance and wind chill, wetness,
// fatigue, hunger, falls, collapse and the dropped pile, the starting kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  BODY, BodyState, BodyRun, heatBalance, windChillC, convectiveH, clothingR, wetRate, dryRate, fireFlux,
  metabolicW, pandolfW, fallDamage, foodPoints, FOODS, SURVIVAL_KIT, gearFor, dropShare, takePile, pileKg,
  checkWarnings, forage, forageKey, forageLeft, FORAGE, REST_SCALE, airTempFallback,
} from '../src/engine/bodymath.js';
import { Pack } from '../src/engine/pack.js';
import { STARTER_KIT, BASIC_TOOLS, fellSeconds, baseDigRate, toolById } from '../src/engine/digrates.js';
import { buckSeconds } from '../src/engine/harvestmath.js';
import { RECIPES, recipeById, planCraft, Crafter } from '../src/engine/crafting.js';
import { MineralId as M } from '../src/engine/minerals.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const hours = (st, h, env, act = { kind: 'stand' }) => { st.step(h * 3600, env, act); return st; };
const fresh = (o = {}) => Object.assign(new BodyState(), o);

// ---------- heat ----------
test('wind chill: the 2001 index, colder with wind, the air temperature in calm or warmth', () => {
  // published table values: -10 C at 30 km/h feels -20 (rounded), -20 C at 50 km/h feels -35
  assert.ok(Math.abs(windChillC(-10, 30) - -19.5) < 0.6);
  assert.ok(Math.abs(windChillC(-20, 50) - -35.3) < 0.6);
  assert.ok(windChillC(-5, 40) < windChillC(-5, 10));
  assert.equal(windChillC(15, 40), 15);
  assert.equal(windChillC(-5, 3), -5);
  assert.ok(convectiveH(8) > convectiveH(1));
  assert.ok(clothingR(1.8, 1) < clothingR(1.8, 0) * 0.5, 'wet clothing loses most of its insulation');
});

test('heat balance: wind, wet clothes and cold water take heat faster; a fire gives it back', () => {
  const M0 = metabolicW({ kind: 'stand' });
  const calm = heatBalance({ T: 0, wind: 0.5 }, { core: 37, wet: 0 }, M0);
  const windy = heatBalance({ T: 0, wind: 8 }, { core: 37, wet: 0 }, M0);
  const wet = heatBalance({ T: 0, wind: 8 }, { core: 37, wet: 1 }, M0);
  assert.ok(windy.dry > calm.dry, 'wind chill');
  assert.ok(wet.dry + wet.evap > windy.dry + windy.evap, 'wet clothing');
  assert.ok(wet.net < windy.net && windy.net < calm.net);
  const water = heatBalance({ T: 10, inWater: true, waterT: 10 }, { core: 37, wet: 1 }, M0);
  assert.ok(water.water > wet.dry, 'water takes heat far faster than air');
  const byFire = heatBalance({ T: 0, wind: 0.5, fireQ: fireFlux(1.5) }, { core: 37, wet: 0 }, M0);
  assert.ok(byFire.net > calm.net + 80);
  // a mild day costs nothing
  const st = hours(fresh(), 8, { T: 18, wind: 1 });
  assert.equal(st.warmth, 100);
  // standing in a windy frost cools you, wet faster, and the core never goes up in the cold
  const dry = hours(fresh(), 3, { T: 0, wind: 8 });
  const soaked = hours(fresh({ wet: 1 }), 3, { T: 0, wind: 8 });
  assert.ok(dry.warmth < 75, `dry: ${dry.warmth}`);
  assert.ok(soaked.warmth < dry.warmth, `soaked: ${soaked.warmth}`);
  // in 10 C water, holding still, the core falls ~2-3 C an hour (Hayward 1975)
  const sw = hours(fresh({ wet: 1 }), 1, { T: 10, inWater: true, waterT: 10, still: true });
  assert.ok(sw.core < 35.8 && sw.core > 33, `core after an hour in 10 C water: ${sw.core}`);
  // hypothermia hurts
  const cold = hours(fresh({ core: 34 }), 0.5, { T: -10, wind: 8 });
  assert.ok(cold.health < 100);
});

test('wetness: rain soaks you under the open sky, shelter keeps it off, a fire dries you', () => {
  assert.equal(wetRate({ rain: 5, shelter: 1 }), 0);
  assert.ok(wetRate({ rain: 5 }) > wetRate({ rain: 1 }));
  assert.ok(wetRate({ rain: 5, snow: 1 }) < wetRate({ rain: 5 }), 'snow wets less than rain');
  const soaked = hours(fresh(), 2, { T: 12, rain: 5, wind: 2 }, { kind: 'walk' });
  assert.ok(soaked.wet > 0.9);
  const under = hours(fresh(), 2, { T: 12, rain: 5, wind: 2, shelter: 1 }, { kind: 'walk' });
  assert.equal(under.wet, 0);
  // drying: slowly in the air, fast by a fire
  const air = hours(fresh({ wet: 1 }), 1, { T: 10, wind: 1 });
  const fire = hours(fresh({ wet: 1 }), 1, { T: 10, wind: 1, fireQ: fireFlux(1.5) });
  assert.ok(air.wet > 0.6, `air-dried an hour: ${air.wet}`);
  assert.ok(fire.wet < 0.2, `fire-dried an hour: ${fire.wet}`);
  assert.ok(dryRate({ T: 25, wind: 4 }, 1) > dryRate({ T: 0, wind: 0 }, 1));
  // swimming soaks at once
  const sw = new BodyState(); sw.step(5, { T: 20, inWater: true, waterT: 20 }, { kind: 'swim' });
  assert.equal(sw.wet, 1);
});

// ---------- work ----------
test('fatigue: running, digging and a heavy pack tire you; rest by a hearth restores it', () => {
  assert.ok(pandolfW(30) > pandolfW(0), 'a load costs more (Pandolf)');
  assert.ok(metabolicW({ kind: 'run' }) > metabolicW({ kind: 'walk' }));
  assert.ok(metabolicW({ kind: 'dig' }) > metabolicW({ kind: 'walk' }));
  const walk = hours(fresh(), 4, { T: 15 }, { kind: 'walk', load: 0 });
  const heavy = hours(fresh(), 4, { T: 15 }, { kind: 'walk', load: 35 });
  const run = hours(fresh(), 1, { T: 15 }, { kind: 'run' });
  assert.ok(heavy.fatigue > walk.fatigue * 1.4, `${heavy.fatigue} vs ${walk.fatigue}`);
  assert.ok(run.fatigue > 30);
  const still = hours(fresh({ fatigue: 50 }), 2, { T: 15 }, { kind: 'stand' });
  assert.ok(still.fatigue < 50, 'standing still lets you get your breath back');
  // 8 h of rest by a fire restores all; restless sleep (the Hum) far less
  const rest = hours(fresh({ fatigue: 100 }), 8, { T: 10, fireQ: fireFlux(1.5) }, { kind: 'sit', resting: true, restMul: 1 });
  const restless = hours(fresh({ fatigue: 100 }), 8, { T: 10, fireQ: fireFlux(1.5) }, { kind: 'sit', resting: true, restMul: 0.35 });
  assert.ok(rest.fatigue < 1e-6);
  assert.ok(restless.fatigue > 50);
  // the rest passes 8 game hours in about 20 s
  assert.ok(Math.abs(BODY.REST_HOURS * 3600 / REST_SCALE - BODY.REST_REAL_S) < 1e-9);
});

test('hunger: slow (days, not minutes) and answered by food', () => {
  const day = hours(fresh({ food: 100 }), 24, { T: 18 }, { kind: 'stand' });
  const lost = 100 - day.food;
  assert.ok(lost > 20 && lost < 45, `a day at rest takes ${lost} points`);
  const hour = hours(fresh({ food: 100 }), 1, { T: 18 }, { kind: 'walk' });
  assert.ok(100 - hour.food < 3, 'an hour of walking takes only a little');
  // foods by their energy: a trail ration (0.5 kg, 1800 kcal) gives ~22 points; raw mushrooms half
  assert.ok(Math.abs(foodPoints('trail ration', 0.5) - 1800 / BODY.FULL_KCAL * 100) < 1e-9);
  assert.ok(foodPoints('mushrooms', 0.3) < foodPoints('roast mushrooms', 0.3));
  const s = fresh({ food: 10 }); s.eat('trail ration', 0.5);
  assert.ok(s.food > 30);
  // severe hunger hurts, slowly
  const starving = hours(fresh({ food: 0 }), 10, { T: 18 }, { kind: 'stand' });
  assert.ok(starving.health < 100 && starving.health > 80);
});

test('falls: landing faster than ~12 m/s hurts, ~22 m/s kills, water breaks the fall', () => {
  assert.equal(fallDamage(8), 0);
  assert.equal(fallDamage(12), 0);
  assert.ok(fallDamage(14) > 0 && fallDamage(14) < 20);
  assert.ok(fallDamage(17) > fallDamage(14));
  assert.equal(fallDamage(22), 100);
  assert.equal(fallDamage(30, true), 0);
  // a jump (4 m/s) and a 3 m drop on the moon (sqrt(2 * 7.8 * 3) = 6.8 m/s) are safe; a 9 m drop is the edge
  assert.equal(fallDamage(Math.sqrt(2 * 7.8 * 3)), 0);
  assert.ok(fallDamage(Math.sqrt(2 * 7.8 * 15)) > 0);
  const s = fresh(); s.fall(17);
  assert.ok(s.health < 80);
});

test('burning and The Eye Turns hurt; health comes back slowly when warm, fed and rested', () => {
  const b = new BodyState(); b.step(3, { T: 15, burning: true }, { kind: 'stand' });
  assert.ok(b.health < 70);
  const e = hours(fresh(), 2, { T: 20, eyeTurns: { warmth: 8, health: 4 } }, { kind: 'stand' });
  assert.ok(e.health < 95 && e.warmth < 100);
  const heal = hours(fresh({ health: 50 }), 5, { T: 20 }, { kind: 'stand' });
  assert.ok(heal.health > 55 && heal.health < 70);
  const notWhenCold = hours(fresh({ health: 50, core: 36 }), 1, { T: -10, wind: 8 }, { kind: 'stand' });
  assert.ok(notWhenCold.health <= 50);
});

test('warnings come once, with some hysteresis', () => {
  const flags = {};
  const s = fresh({ wet: 0.9 });
  assert.deepEqual(checkWarnings(s, { feelsLike: 10 }, flags).map((w) => w.id), ['soaked']);
  assert.deepEqual(checkWarnings(s, { feelsLike: 10 }, flags), []);
  s.wet = 0.7; assert.deepEqual(checkWarnings(s, { feelsLike: 10 }, flags), []);
  s.wet = 0.4; checkWarnings(s, { feelsLike: 10 }, flags); s.wet = 0.9;
  assert.equal(checkWarnings(s, { feelsLike: 10 }, flags)[0].text, 'You are soaked');
  const n = fresh({ core: 36.2 });
  assert.ok(checkWarnings(n, { feelsLike: -20 }, {}).some((w) => w.text === 'Your hands are numb'));
  assert.ok(Number.isFinite(airTempFallback(45, 1000, 0, 0)));
});

// ---------- collapse and the pile ----------
test('collapse: wake at the last hearth (or the start), half the materials in a saved pile you can recover', () => {
  const S = memStore();
  const run = new BodyRun(S).loadForPlanet('fpA');
  const pack = new Pack(null);
  pack._add('granite stones', 'Granite stones', 'rubble', 10);
  pack.addTimber(4, 2);
  pack._add('trail ration', 'Trail ration', 'food', 1);
  pack._add('focus orichalcum', 'Orichalcum focus', 'focus', 0.45);
  run.setStart({ x: 1, y: 2, z: 3 });
  assert.deepEqual(run.respawnPoint(), { x: 1, y: 2, z: 3 });
  run.setHearth({ x: 10, y: 20, z: 30 });
  run.setStart({ x: 9, y: 9, z: 9 });                 // the start is kept from the first time
  const r = run.collapse(pack.items, { x: 100, y: 0, z: 0 });
  assert.deepEqual(r.to, { x: 10, y: 20, z: 30 });
  assert.ok(Math.abs(pack.kgOf('granite stones') - 5) < 1e-9);
  assert.ok(Math.abs(pack.kgOf('timber') - 2) < 1e-9);
  assert.equal(pack.items.timber.n, 1);
  assert.equal(pack.kgOf('focus orichalcum'), 0.45, 'a focus is not dropped');
  assert.ok(Math.abs(pileKg(r.pile) - (5 + 2 + 0.5)) < 1e-9);
  assert.equal(run.state.health, 35, 'no permadeath: you wake hurt');
  run.save();
  // the pile is saved per planet
  const run2 = new BodyRun(S).loadForPlanet('fpA');
  assert.equal(run2.piles.length, 1);
  assert.deepEqual(run2.hearth, { x: 10, y: 20, z: 30 });
  assert.equal(run2.recover(pack.items, { x: 50, y: 0, z: 0 }), 0, 'too far away');
  const kg = run2.recover(pack.items, { x: 101, y: 0.5, z: 0 });
  assert.ok(Math.abs(kg - 7.5) < 1e-9);
  assert.ok(Math.abs(pack.kgOf('granite stones') - 10) < 1e-9);
  assert.equal(pack.items.timber.n, 2);
  assert.equal(run2.piles.length, 0);
  // takePile / dropShare round trip
  const items = { a: { name: 'A', kind: 'ore', kg: 3 } };
  const p = dropShare(items, 0.5); takePile(items, p);
  assert.ok(Math.abs(items.a.kg - 3) < 1e-9);
  // a dead body is never loaded
  assert.equal(new BodyState().fromJSON({ health: 0 }).health, 25);
});

// ---------- the kit ----------
test('Survival starts with bare hands and a stone pick (and two rations); Creative keeps the full kit', () => {
  const S = memStore();
  const run = new BodyRun(S).loadForPlanet('fpK');
  const pack = new Pack(null);
  assert.deepEqual([...pack.gear].sort(), [...STARTER_KIT].sort());
  const r = run.applyKit(pack, 'survival', STARTER_KIT);
  assert.ok(r.gaveFood);
  assert.deepEqual([...pack.gear].sort(), [...SURVIVAL_KIT].sort());
  assert.deepEqual(SURVIVAL_KIT.sort(), ['hands', 'pickaxe']);
  assert.ok(Math.abs(pack.kgOf('trail ration') - 1) < 1e-9);
  // crafted in Survival, kept in Survival
  pack.gear.add('stone_axe'); run.rememberKit(pack, 'survival', STARTER_KIT);
  // to Creative: the full kit back, nothing taken away
  run.applyKit(pack, 'creative', STARTER_KIT, 'survival');
  for (const id of STARTER_KIT) assert.ok(pack.owns(id));
  // back to Survival: the stone axe, but no iron tools, and no second rations
  const r2 = run.applyKit(pack, 'survival', STARTER_KIT, 'creative');
  assert.ok(!r2.gaveFood);
  assert.ok(pack.owns('stone_axe') && !pack.owns('axe') && !pack.owns('shovel') && !pack.owns('iron_pick'));
  run.save();
  const again = new BodyRun(S).loadForPlanet('fpK');
  assert.ok(again.started);
  assert.deepEqual(gearFor('survival', again.kit, STARTER_KIT), new Set(['hands', 'pickaxe', 'stone_axe']));
  // Creative never loses the starter set, and keeps what was granted beyond it
  assert.deepEqual(gearFor('creative', { creative: ['lens'] }, STARTER_KIT), new Set([...STARTER_KIT, 'lens']));
});

test('crafting covers the axe and the spade from basic materials (and they work, slower)', () => {
  const axe = recipeById('stone_axe'), spade = recipeById('wood_spade');
  assert.ok(axe && spade && recipeById('roast_mushrooms') && recipeById('rite'));
  assert.ok(!axe.heat, 'the stone axe is cold work: no fire needed');
  const pack = new Pack(null);
  pack._add('granite stones', 'Granite stones', 'rubble', 3);
  pack.addTimber(4, 0);
  assert.ok(planCraft(pack.items, axe).ok);
  assert.ok(planCraft(pack.items, spade).ok);
  for (const b of BASIC_TOOLS) assert.ok(toolById(b.id), b.id);
  // a stone axe fells and bucks some 3x slower than the iron one; the wooden spade digs soil, not rock
  assert.ok(fellSeconds('stone_axe', 0.3) > 2.5 * fellSeconds('axe', 0.3));
  assert.ok(buckSeconds('stone_axe', 0.3, 12) > 2.5 * buckSeconds('axe', 0.3, 12));
  assert.ok(baseDigRate('wood_spade', M.SOIL) > 0 && baseDigRate('wood_spade', M.SOIL) < baseDigRate('shovel', M.SOIL));
  assert.ok(!(baseDigRate('wood_spade', M.GRANITE) > 0));
  // the crafter hands the gear over
  const got = [];
  const c = new Crafter(pack, { grant: (id) => got.push(id) });
  assert.ok(c.start('stone_axe'));
  for (let i = 0; i < 2000 && c.job; i++) c.tick(1, { heat: false });
  assert.deepEqual(got, ['stone_axe']);
});

test('foraging: dead wood under trees, berries in the warm season, a spot picked clean grows back', () => {
  const ledger = {};
  const key = forageKey(1000, 2000, 3000);
  const ctx = { key, tH: 100, trees: 4, broadleaf: true, season: 0.5, T: 14, wet: 0.6, lat: 45 };
  const a = forage(ledger, ctx);
  assert.ok(a.finds.some((f) => f.id === 'timber' && f.kg >= 0.8));
  let n = 1;
  while (!forage(ledger, ctx).spent) n++;
  assert.equal(n, FORAGE.PER_CELL);
  assert.equal(forageLeft(ledger, key, 100), 0);
  assert.equal(forageLeft(ledger, key, 101 + FORAGE.REGROW_H), 1);
  // no trees, deep winter: nothing
  assert.deepEqual(forage({}, { key: 'x', tH: 0, trees: 0, season: -0.8, T: -10, lat: 60 }).finds, []);
  // over many spots in late summer under broadleaf trees all the foods turn up
  const seen = new Set();
  for (let i = 0; i < 200; i++) for (const f of forage({}, { ...ctx, key: 'k' + i }).finds) seen.add(f.id);
  for (const id of ['timber', 'wild berries', 'mushrooms', 'hazelnuts']) assert.ok(seen.has(id), id);
  for (const id of ['wild berries', 'mushrooms', 'hazelnuts']) assert.ok(FOODS[id]);
});

// ---------- body.js, run with stand-ins for the browser ----------
let BJS = null;
async function bodyjs() {
  if (BJS) return BJS;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'body-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs'), shim = join(dir, 'shim.mjs');
  writeFileSync(shim, `globalThis.window = globalThis.window || globalThis;
globalThis.location = globalThis.location || { hash: '', search: '', href: '' };
globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }) };`);
  writeFileSync(entry, `import ${JSON.stringify(shim)};
export { installBody } from ${JSON.stringify(join(root, 'src', 'engine', 'body.js'))};
export { heardMeter } from ${JSON.stringify(join(root, 'src', 'engine', 'heard.js'))};
export { getGazeBias } from ${JSON.stringify(join(root, 'src', 'engine', 'giantlook.js'))};
export { Pack } from ${JSON.stringify(join(root, 'src', 'engine', 'pack.js'))};
export * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  BJS = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return BJS;
}
function rig(B, mode = 'survival') {
  const { installBody, Pack, THREE } = B;
  const R0 = 3390000;
  const pack = new Pack(null);
  const toasts = [];
  const dig = {
    pack, pickId: 'iron_pick', tool: { id: 'axe' }, active: false,
    bestPick() { return { id: pack.owns('iron_pick') ? 'iron_pick' : 'pickaxe' }; },
    grantFromHash() {}, renderDrawer() {}, toast: (m) => toasts.push(m),
  };
  const survival = { mode, isSurvival: () => survival.mode === 'survival', pickup: () => false, harvest: { findPickable: () => null } };
  const terrain = { fp: 'fpT' };
  pack.loadForPlanet('fpT');
  const worldObjects = { items: [] };
  const scene = new THREE.Scene();
  const body = installBody({ scene, $: () => null, survival, dig, worldObjects, fire: { burning: [] }, gloamFx: { here: { surge: 0 } }, cant: { buffs: {} }, soundscape: null, terrain, fallingTrees: { findTreesNear: () => [] } });
  const pos = new THREE.Vector3(0, R0 + 1.7, 0);   // the north pole
  const U = new THREE.Vector3(0, 1, 0), F = new THREE.Vector3(1, 0, 0);
  const io = (o = {}) => ({ pos, U, F, dt: 0.05, timeScale: 1, walking: true, onGround: true, vUp: 0, swim: false, shelter: 0, cave: 0, eclRed: 0, keys: {}, digHeld: 0, ...o });
  return { body, pack, dig, survival, worldObjects, pos, U, F, io, toasts, THREE, R0, scene };
}

test('body.js: Survival kit on entering, Creative unaffected (no bars, no cost)', async () => {
  const B = await bodyjs();
  globalThis.localStorage = memStore();
  const c = rig(B, 'creative');
  c.body.update(c.io());
  for (const id of STARTER_KIT) assert.ok(c.pack.owns(id), id);
  for (let i = 0; i < 200; i++) c.body.update(c.io({ dt: 0.1, timeScale: 1000 }));
  assert.equal(c.body.state.food, 85, 'Creative costs nothing');
  assert.equal(c.body.state.health, 100);
  // switch to Survival: bare hands and the stone pick, two rations
  c.survival.mode = 'survival';
  c.body.update(c.io());
  assert.deepEqual([...c.pack.gear].sort(), ['hands', 'pickaxe']);
  assert.equal(c.dig.pickId, 'pickaxe');
  assert.ok(c.pack.kgOf('trail ration') > 0.99);
  // time passes: hunger falls (gently)
  for (let i = 0; i < 100; i++) c.body.update(c.io({ dt: 0.1, timeScale: 360 }));   // one game hour
  assert.ok(c.body.state.food < 85 && c.body.state.food > 80);
  // back to Creative: the full kit again
  c.survival.mode = 'creative'; c.body.update(c.io());
  for (const id of STARTER_KIT) assert.ok(c.pack.owns(id), id);
});

test('body.js: E rests at a fire pit (8 h in ~20 s, sets where you wake); a hard fall and collapse leave a pile', async () => {
  const B = await bodyjs();
  globalThis.localStorage = memStore();
  const c = rig(B, 'survival');
  c.body.update(c.io());
  c.pack._add('granite stones', 'Granite stones', 'rubble', 8);
  // no fire: E does nothing of the body's
  assert.equal(c.survival.pickup(c.pos, c.F), false);
  // a fire pit 1.5 m away
  const foot = c.pos.clone().addScaledVector(c.U, -1.7);
  c.worldObjects.items.push({ prefab: 'stone_fire_pit', pos: foot.clone().add(new c.THREE.Vector3(1.5, 0, 0)) });
  c.body.update(c.io({ dt: 0.3 }));                     // lets the 4 Hz scan see it
  c.body.state.fatigue = 90;
  assert.equal(c.survival.pickup(c.pos, c.F), true);
  assert.ok(c.body.isResting());
  assert.ok(c.body.timeSkip(0.05, 1) > 60, 'resting skips time');
  let real = 0;
  while (c.body.isResting() && real < 60) { c.body.update(c.io({ dt: 0.05 })); real += 0.05; }
  assert.ok(real > 18 && real < 22, `8 h of rest took ${real.toFixed(1)} s`);
  assert.ok(c.body.state.fatigue < 10);
  assert.deepEqual(c.body.run.hearth, { x: c.pos.x, y: c.pos.y, z: c.pos.z });
  assert.equal(c.body.timeSkip(0.05, 1), 0);
  // moving ends a rest
  c.survival.pickup(c.pos, c.F); assert.ok(c.body.isResting());
  c.body.update(c.io({ keys: { KeyW: true } }));
  assert.ok(!c.body.isResting());
  // walk 200 m away and fall hard: a 22 m/s landing
  c.worldObjects.items.length = 0;
  const away = c.pos.clone().add(new c.THREE.Vector3(200, 0, 0)).setLength(c.R0 + 1.7);
  c.pos.copy(away);
  for (let i = 0; i < 100; i++) c.body.update(c.io({ dt: 0.05 }));      // past the teleport grace
  c.body.update(c.io({ onGround: false, vUp: -23 }));
  c.body.update(c.io({ onGround: true, vUp: 0 }));
  assert.ok(c.body.down > 0, 'collapsed (the screen fades)');
  // collapse: a pile here, then you wake by the fire you rested at
  assert.equal(c.body.run.piles.length, 1);
  assert.ok(Math.abs(c.pack.kgOf('granite stones') - 4) < 1e-9);
  for (let i = 0; i < 80; i++) c.body.update(c.io({ dt: 0.05 }));
  assert.ok(c.pos.distanceTo(new c.THREE.Vector3(c.body.run.hearth.x, c.body.run.hearth.y, c.body.run.hearth.z)) < 1e-6, 'woke at the hearth');
  assert.ok(c.body.state.health > 30);
  // walk back to the pile and gather it with E
  c.pos.copy(away);
  for (let i = 0; i < 100; i++) c.body.update(c.io({ dt: 0.05 }));
  assert.equal(c.survival.pickup(c.pos, c.F), true);
  assert.ok(Math.abs(c.pack.kgOf('granite stones') - 8) < 1e-9);
  assert.equal(c.body.run.piles.length, 0);
  // it was all saved per planet
  assert.ok(globalThis.localStorage.getItem('planet-sim-body-fpT'));
});

test('body.js: Heard decays, the Eye turns to track you when Heard, The Eye Turns drains in Survival only', async () => {
  const B = await bodyjs();
  globalThis.localStorage = memStore();
  const c = rig(B, 'survival');
  B.heardMeter.total = 1000;   // The Eye Turns
  const w0 = c.body.state.warmth, h0 = c.body.state.health;
  for (let i = 0; i < 600; i++) c.body.update(c.io({ dt: 0.1, timeScale: 60 }));     // 1 game hour, 1 real minute
  assert.ok(B.getGazeBias() > 0.85, `gaze ${B.getGazeBias()}`);
  assert.ok(c.body.state.health < h0, 'The Eye Turns drains health');
  assert.ok(B.heardMeter.total < 1000 && B.heardMeter.total > 990, 'a slow fade (real hours)');
  // in Creative: no drain
  const hC = c.body.state.health;
  c.survival.mode = 'creative';
  for (let i = 0; i < 300; i++) c.body.update(c.io({ dt: 0.1, timeScale: 60 }));
  assert.equal(c.body.state.health, hC);
  // Unheard: the Eye goes back to its own wandering
  B.heardMeter.total = 0;
  for (let i = 0; i < 1200; i++) c.body.update(c.io({ dt: 0.1 }));
  assert.ok(B.getGazeBias() < 0.01);
  void w0;
});

test('body.js: the per-frame cost is small', async () => {
  const B = await bodyjs();
  globalThis.localStorage = memStore();
  const c = rig(B, 'survival');
  for (let i = 0; i < 30; i++) c.worldObjects.items.push({ prefab: i % 3 ? 'timber_wall' : 'stone_fire_pit', pos: c.pos.clone().add(new c.THREE.Vector3(i * 3, 0, 0)) });
  for (let i = 0; i < 200; i++) c.body.update(c.io());
  const n = 5000, t0 = performance.now();
  for (let i = 0; i < n; i++) c.body.update(c.io({ dt: 1 / 60 }));
  const ms = (performance.now() - t0) / n;
  assert.ok(ms < 0.2, `body.update: ${ms.toFixed(4)} ms a frame`);
  console.log(`# body.update ${ms.toFixed(4)} ms a frame (node, 30 placed objects, includes the 4 Hz scan)`);
});

test('body.js: no fall damage coming down from flight, nor in Creative', async () => {
  const B = await bodyjs();
  globalThis.localStorage = memStore();
  const c = rig(B, 'survival');
  for (let i = 0; i < 100; i++) c.body.update(c.io({ dt: 0.05 }));
  c.body.update(c.io({ walking: false, onGround: false }));
  c.body.update(c.io({ onGround: false, vUp: -40 }));
  c.body.update(c.io({ onGround: true, vUp: 0 }));
  assert.equal(c.body.state.health, 100);
  // but the next hard landing counts
  c.body.update(c.io({ onGround: false, vUp: -15 }));
  c.body.update(c.io({ onGround: true, vUp: 0 }));
  assert.ok(c.body.state.health < 100);
  const h = c.body.state.health;
  c.survival.mode = 'creative'; c.body.update(c.io());
  for (let i = 0; i < 100; i++) c.body.update(c.io({ dt: 0.05 }));
  c.body.update(c.io({ onGround: false, vUp: -30 }));
  c.body.update(c.io({ onGround: true, vUp: 0 }));
  assert.equal(c.body.state.health, h);
});
