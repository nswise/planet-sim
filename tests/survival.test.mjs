// SURVIVAL: building costs, place/delete/undo bookkeeping, the mode gate,
// bucking, picking up stones, gated throws, crafting and smelting by a fire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { Pack } from '../src/engine/pack.js';
import { prefabCost, propCost, pay, refund, planPayment, costLine, DENSITY } from '../src/engine/buildcost.js';
import { wrapBuilder, BuildLedger, installSurvival, loadMode, saveMode } from '../src/engine/survival.js';
import { Crafter, RECIPES, recipeById, planCraft, heatNear, focusItemId } from '../src/engine/crafting.js';
import { Harvest, takeStoneId } from '../src/engine/harvest.js';
import { buckSeconds, logTimber, stoneMassKg, patchMassKg, PickLedger, LIFT_LIMIT_KG } from '../src/engine/harvestmath.js';
import { fellSeconds, timberFromTree } from '../src/engine/digrates.js';
import { PER, R_ID, R_KIND, PATCH_ROUND } from '../src/engine/rockplace.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);

// the real PREFABS, bundled for node as tools/measure-prefabs.mjs does
let PREFABS = null;
async function prefabs() {
  if (PREFABS) return PREFABS;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'surv-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs');
  writeFileSync(entry, `globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }) };
export { PREFABS } from ${JSON.stringify(join(root, 'src', 'engine', 'worldobjects.js'))};`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty' } });
  ({ PREFABS } = await import(pathToFileURL(out).href));
  rmSync(dir, { recursive: true, force: true });
  return PREFABS;
}

// a pack with plenty of everything a building takes
function richPack() {
  const p = new Pack(null);
  p._add('granite stones', 'Granite stones', 'rubble', 400000);
  p._add('obsidian rubble', 'Obsidian rubble', 'rubble', 50000);
  p._add('slate rubble', 'Slate rubble', 'rubble', 20000);
  p._add('clay', 'Clay', 'earth', 100000);
  p.addTimber(20000, 40);
  p._add('iron', 'Wrought iron', 'metal', 2000);
  p._add('glass', 'Glass', 'metal', 500);
  p._add('gloamstone', 'Gloamstone', 'ore', 2000);
  return p;
}

// ---------- costs ----------
test('every built-in prefab, composite and registry prop has a cost', async () => {
  const P = await prefabs();
  const ids = Object.keys(P);
  assert.ok(ids.length >= 16);
  for (const id of ids) {
    const c = prefabCost(id, P);
    assert.ok(total(c) > 0, `${id} has no cost`);
    for (const [m, kg] of Object.entries(c)) assert.ok(DENSITY[m] && Number.isFinite(kg) && kg >= 0, `${id}: ${m}`);
  }
  // composites are the sum of their parts
  const cot = P.cottage_small;
  assert.ok(cot && cot.parts);
  const sum = cot.parts.reduce((s, p) => s + total(prefabCost(p.prefab, P)) * (p.scale || 1) ** 3, 0);
  assert.ok(Math.abs(total(prefabCost('cottage_small', P)) - sum) < 1e-6 * sum);
  // a cottage is tens of tonnes of stone, a crate a couple of hundred kg of timber
  assert.ok(prefabCost('cottage_small', P).stone > 20000);
  assert.ok(prefabCost('wooden_crate', P).timber > 50 && prefabCost('wooden_crate', P).timber < 1000);
  // the GLB props of assets/props/registry.json (registered at runtime)
  const reg = JSON.parse(readFileSync(join(root, 'assets', 'props', 'registry.json'), 'utf8'));
  for (const rec of reg.props) assert.ok(total(propCost(rec)) > 0, `${rec.id} has no cost`);
  assert.ok(propCost({ id: 'stone_fire_pit', colliders: reg.props.find((r) => r.id === 'stone_fire_pit').colliders }).stone > 100);
});

test('the measured volume table is up to date with worldobjects.js', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools', 'measure-prefabs.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('paying takes the right items and refunds give them back', () => {
  const p = new Pack(null);
  p._add('granite stones', 'Granite stones', 'rubble', 100);
  p.addTimber(50, 1);
  const cost = { stone: 60, timber: 20 };
  const rc = pay(p, cost);
  assert.ok(rc);
  assert.ok(Math.abs(p.kgOf('granite stones') - 40) < 1e-9 && Math.abs(p.kgOf('timber') - 30) < 1e-9);
  assert.equal(pay(p, { stone: 1000 }), null);                 // short: nothing taken
  assert.ok(Math.abs(p.kgOf('granite stones') - 40) < 1e-9);
  refund(p, rc, 0.8);
  assert.ok(Math.abs(p.kgOf('granite stones') - 88) < 1e-9 && Math.abs(p.kgOf('timber') - 46) < 1e-9);
  assert.equal(planPayment({}, { iron: 1 }).short.iron, 1);
  assert.match(costLine({ stone: 4300, timber: 715 }), /4\.3 t stone · 715 kg timber/);
});

// ---------- place / delete / undo ----------
class FakeWorld {
  constructor() { this.items = []; this.nextId = 1; }
  place(prefab, pos, yaw = 0, opts = {}) { const id = opts.id || this.nextId++; if (id >= this.nextId) this.nextId = id + 1; const it = { id, prefab, pos, scale: opts.scale || 1 }; this.items.push(it); return it; }
  remove(id) { const i = this.items.findIndex((x) => x.id === id); if (i < 0) return false; this.items.splice(i, 1); return true; }
  undo() { return this.items.length ? this.remove(this.items[this.items.length - 1].id) : false; }
  clearAll() { this.items.length = 0; this.nextId = 1; }
}
const pos0 = { x: 0, y: 0, z: 0 };

test('Survival: place takes the cost, delete gives 80 %, undo 100 %, Creative is free', async () => {
  const P = await prefabs();
  const pack = richPack();
  let survival = false, blocked = 0;
  const wo = wrapBuilder(new FakeWorld(), { pack, prefabs: P, ledger: new BuildLedger(null), isSurvival: () => survival, onBlocked: () => blocked++ });
  const stone0 = pack.kgOf('granite stones');
  // Creative: free
  assert.ok(wo.place('stone_wall', pos0, 0));
  assert.equal(pack.kgOf('granite stones'), stone0);
  // Survival: the wall's stone is taken
  survival = true;
  const cost = prefabCost('stone_wall', P);
  const w = wo.place('stone_wall', pos0, 0);
  assert.ok(w);
  assert.ok(Math.abs(stone0 - pack.kgOf('granite stones') - cost.stone) < 1e-6);
  // delete (X): 80 % back
  const before = pack.kgOf('granite stones');
  assert.ok(wo.remove(w.id));
  assert.ok(Math.abs(pack.kgOf('granite stones') - before - 0.8 * cost.stone) < 1e-6);
  // undo: 100 % back
  const s1 = pack.kgOf('granite stones'), t1 = pack.kgOf('timber');
  assert.ok(wo.place('timber_wall', pos0, 0));
  assert.ok(pack.kgOf('timber') < t1);
  assert.ok(wo.undo());
  assert.ok(Math.abs(pack.kgOf('granite stones') - s1) < 1e-6 && Math.abs(pack.kgOf('timber') - t1) < 1e-6);
  // deleting a piece placed in Creative gives nothing back (nothing was paid)
  const s2 = pack.kgOf('granite stones');
  wo.remove(wo.items[0].id);
  assert.equal(pack.kgOf('granite stones'), s2);
  // an empty pack cannot build
  const poor = new Pack(null);
  const wo2 = wrapBuilder(new FakeWorld(), { pack: poor, prefabs: P, ledger: new BuildLedger(null), isSurvival: () => true, onBlocked: () => blocked++ });
  assert.equal(wo2.place('stone_wall', pos0, 0), null);
  assert.equal(wo2.items.length, 0);
  assert.equal(blocked, 1);
  // a blueprint (composite) costs the sum of its parts
  const s3 = pack.kgOf('granite stones');
  assert.ok(wo.place('cottage_small', pos0, 0));
  assert.ok(Math.abs(s3 - pack.kgOf('granite stones') - prefabCost('cottage_small', P).stone) < 1e-3);
  // clear all: 80 % back for paid pieces
  const s4 = pack.kgOf('granite stones');
  wo.clearAll(true);
  assert.ok(Math.abs(pack.kgOf('granite stones') - s4 - 0.8 * prefabCost('cottage_small', P).stone) < 1e-3);
});

test('receipts and the mode are saved per planet; loading keeps receipts, imports drop them', async () => {
  const P = await prefabs();
  const st = memStore();
  const pack = richPack();
  const ledger = new BuildLedger(st).loadForPlanet('fpA');
  const wo = wrapBuilder(new FakeWorld(), { pack, prefabs: P, ledger, isSurvival: () => true });
  const it = wo.place('stone_pillar', pos0, 0);
  ledger.save();
  const l2 = new BuildLedger(st).loadForPlanet('fpA');
  assert.ok(l2.map.get(it.id) && l2.map.get(it.id).length > 0);
  assert.equal(new BuildLedger(st).loadForPlanet('fpB').map.size, 0);
  // a load (save:false with its id) keeps the receipt; an import (no id) drops it
  wo.place('stone_pillar', pos0, 0, { save: false, id: it.id });
  assert.ok(ledger.map.has(it.id));
  const imp = wo.place('stone_pillar', pos0, 0, { save: false });
  assert.ok(!ledger.map.has(imp.id));
  saveMode('fpA', 'survival', st);
  assert.equal(loadMode('fpA', st), 'survival');
  assert.equal(loadMode('fpB', st), 'creative');
});

// ---------- bucking ----------
test('bucking a fallen trunk is quicker than felling it, with the axe only', () => {
  for (const [d, H] of [[0.3, 15], [0.5, 24], [0.2, 9]]) {
    const b = buckSeconds('axe', d, H, 0), f = fellSeconds('axe', d);
    assert.ok(b < f, `d ${d}: buck ${b} s vs fell ${f} s`);
    assert.ok(b > 30);
  }
  assert.equal(buckSeconds('hands', 0.3, 15, 0), Infinity);
  assert.equal(buckSeconds('pickaxe', 0.3, 15, 0), Infinity);
  // timber: the whole tree when the felling paid nothing out, the limb wood when it did
  const stem = timberFromTree(15, 0.3, 'Oak');
  assert.ok(logTimber(15, 0.3, 'Oak', false).kg > stem.kg);
  assert.ok(logTimber(15, 0.3, 'Oak', true).kg < stem.kg * 0.5 && logTimber(15, 0.3, 'Oak', true).logs === 0);
});

function fakeDig(pack) {
  return {
    pack, tool: { id: 'axe', name: 'Woodcutter Axe' }, active: true, toasts: [], label: '', fill: 0,
    toast(s) { this.toasts.push(s); }, setText(id, s) { this.label = s; }, setFill(f) { this.fill = f; }, renderDrawer() {}, overTxt: () => '',
    stepFell() {},
  };
}
function fakeTree(over = {}) {
  return {
    settled: true, basePos: { x: 0, y: 0, z: 0 }, U: { x: 0, y: 1, z: 0 }, fallDir: { x: 1, y: 0, z: 0 },
    angle: Math.PI / 2, dropOffset: 0.3, height: 15, stumpRadius: 0.15, trunkD: 0.3, species: 'Oak',
    pivot: { tag: 'log' }, stump: { tag: 'stump', position: { set() {} } }, stumpPos: { x: 0, y: 0, z: 0 }, ...over,
  };
}

test('bucking removes the log, keeps the stump, and fills the pack with timber', () => {
  const pack = new Pack(null);
  const dig = fakeDig(pack);
  const tree = fakeTree();
  const removed = [];
  const fallingTrees = { active: [tree], root: { remove: (o) => removed.push(o.tag) }, fellTree: (i) => i, clear() {} };
  const h = new Harvest({ terrain: {}, fallingTrees, props: null, dig, isSurvival: () => true, $: null });
  // looking along the trunk's side from 1.5 m away
  const io = { pos: { x: 3, y: 0.3, z: -1.5 }, F: { x: 0, y: 0, z: 1 }, held: 1, keys: {} };
  assert.ok(h.logAimed(io, 1000));
  const T = buckSeconds('axe', 0.3, 15, 0);
  let t = 0;
  while (fallingTrees.active.length && t < T + 5) { h.stepBuck(0.5, io, 1000); t += 0.5; }
  assert.equal(fallingTrees.active.length, 0);
  assert.ok(Math.abs(t - T) <= 0.5 + 1e-9, `took ${t} s, expected ${T}`);
  assert.deepEqual(removed, ['log']);
  assert.equal(h.stumps.length, 1);
  assert.ok(Math.abs(pack.kgOf('timber') - logTimber(15, 0.3, 'Oak', false).kg) < 1e-6);
  // with the pickaxe nothing happens
  const tree2 = fakeTree();
  fallingTrees.active.push(tree2);
  dig.tool = { id: 'pickaxe', name: 'Stone Pickaxe' };
  h.log.t = -1e9;
  assert.ok(h.logAimed(io, 2000));
  for (let i = 0; i < 100; i++) h.stepBuck(10, io, 2000);
  assert.equal(fallingTrees.active.length, 1);
  assert.match(dig.label, /cannot buck/);
});

// ---------- stones ----------
function rockNode(list) {
  // list: [{ cls, shape, size, kind, id, x }]
  const n = list.length, rec = new Float32Array(n * PER), mat = new Float32Array(n * 16);
  const d = { n, shape: new Uint8Array(n), cls: new Uint8Array(n), size: new Float32Array(n), mat, rec };
  list.forEach((r, i) => {
    d.shape[i] = r.shape; d.cls[i] = r.cls; d.size[i] = r.size;
    rec[i * PER + R_KIND] = r.kind; rec[i * PER + R_ID] = r.id;
    mat[i * 16 + 12] = r.x; mat[i * 16 + 13] = 0; mat[i * 16 + 14] = 0;
  });
  return { ox: 0, oy: 0, oz: 0, size: 16, l: 0, rocks: d };
}

test('E picks up a stone or a pebble patch by its real mass, and it stays gone', () => {
  const pack = new Pack(null);
  const dig = fakeDig(pack);
  const node = rockNode([
    { cls: 1, shape: 3, size: 0.2, kind: 0, id: 101, x: 2 },              // a 20 cm granite stone
    { cls: 1, shape: 3, size: 0.42, kind: 1, id: 102, x: 2.6 },           // a 42 cm basalt stone: too heavy
    { cls: 0, shape: PATCH_ROUND + 1, size: 1, kind: 5, id: 103, x: 1.5 }, // a patch of slate pebbles
  ]);
  const rocks = { live: new Set([node]), sig: 7 };
  const terrain = { shown: [node], rocks };
  const h = new Harvest({ terrain, fallingTrees: null, props: { world: { bodies: [] } }, dig, isSurvival: () => true, $: null });
  const eye = { x: 0, y: 0, z: 0 };
  // looking at the pebble patch (nearest along +x)
  assert.ok(h.pickup(eye, { x: 1, y: 0, z: 0 }));
  assert.ok(Math.abs(pack.kgOf('slate stones') - patchMassKg(1, 1, 2750)) < 1e-9);
  assert.equal(node.rocks.size[2], 0);
  assert.equal(rocks.sig, -1);
  // next the 20 cm stone
  assert.ok(h.pickup(eye, { x: 1, y: 0, z: 0 }));
  const kg = stoneMassKg(0.2, 2700);
  assert.ok(kg > 5 && kg < 10, `${kg} kg`);   // a 20 x 15 x 20 cm granite stone: ~7.6 kg
  assert.ok(Math.abs(pack.kgOf('granite stones') - kg) < 1e-4);   // sizes are float32
  // the basalt stone is too heavy to lift
  assert.ok(stoneMassKg(0.42, 2900) > LIFT_LIMIT_KG);
  assert.equal(h.pickup(eye, { x: 1, y: 0, z: 0 }), false);
  assert.ok(node.rocks.size[1] > 0.4);
  // the chunk is built again: the picked rocks stay gone
  const again = rockNode([
    { cls: 1, shape: 3, size: 0.2, kind: 0, id: 101, x: 2 },
    { cls: 1, shape: 3, size: 0.42, kind: 1, id: 102, x: 2.6 },
    { cls: 0, shape: PATCH_ROUND + 1, size: 1, kind: 5, id: 103, x: 1.5 },
  ]);
  rocks.live = new Set([again]);
  assert.equal(h.applyPicks(), 2);
  assert.deepEqual([...again.rocks.size].map((x) => +x.toFixed(2)), [0, 0.42, 0]);
  // and across a reload (saved per planet)
  const st = memStore();
  h.picks.storage = st; h.picks.fp = 'fpA'; h.picks.save();
  const l2 = new PickLedger(st).loadForPlanet('fpA');
  assert.ok(l2.has(101, 2, 0, 0) && l2.has(103, 1.5, 0, 0) && !l2.has(102, 2.6, 0, 0));
});

test('Survival throws need a stone from the pack; picking it up gives it back; Creative is unlimited', () => {
  const pack = new Pack(null);
  const dig = fakeDig(pack);
  let survival = true;
  const world = { bodies: [], remove(b) { this.bodies.splice(this.bodies.indexOf(b), 1); b.dead = true; } };
  const props = {
    world, toasts: [], toast(s) { this.toasts.push(s); },
    throwStone(charge, kind = 'stone') { const m = 2700 * (4 / 3) * Math.PI * 0.04 ** 3; const b = { x: 1.5, y: 0, z: 0, r: 0.04, m, kind, look: 'granite', data: null }; world.bodies.push(b); return b; },
  };
  const h = new Harvest({ terrain: { shown: [] }, fallingTrees: null, props, dig, isSurvival: () => survival, $: null });
  assert.equal(props.throwStone(0), null);                 // empty pack: no throw
  assert.match(props.toasts[0], /No stone/);
  pack._add('basalt stones', 'Basalt stones', 'rubble', 2);
  const b = props.throwStone(0);
  assert.ok(b && b.data.packItem.id === 'basalt stones');
  assert.ok(Math.abs(pack.kgOf('basalt stones') - (2 - b.m)) < 1e-9);
  // pick it up again: back into the same item
  assert.ok(h.pickup({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }));
  assert.ok(Math.abs(pack.kgOf('basalt stones') - 2) < 1e-9);
  assert.equal(world.bodies.length, 0);
  // Creative: throws with an empty pack
  survival = false;
  pack.clear();
  assert.ok(props.throwStone(0));
  assert.equal(takeStoneId({ 'x rubble': { kind: 'rubble', kg: 5 }, 'granite stones': { kind: 'rubble', kg: 5 } }, 1), 'granite stones');
});

// ---------- crafting ----------
test('recipes take their inputs and give their products; cancel gives all back', () => {
  const pack = new Pack(null);
  pack.gear = new Set(['hands']);
  pack._add('granite stones', 'Granite stones', 'rubble', 10);
  pack.addTimber(5, 1);
  const c = new Crafter(pack, { storage: null });
  assert.ok(c.start('pickaxe').ok);
  assert.ok(Math.abs(pack.kgOf('granite stones') - 7) < 1e-9 && Math.abs(pack.kgOf('timber') - 3.5) < 1e-9);
  assert.equal(c.tick(60, { heat: false }), null);          // cold work: no fire needed
  assert.ok(c.progress() > 0);
  const r = c.tick(20 * 60, { heat: false });
  assert.equal(r && r.id, 'pickaxe');
  assert.ok(pack.owns('pickaxe'));
  // cancel: everything back
  pack._add('blood amber', 'Blood amber', 'ore', 1);
  assert.ok(c.start('focus_blood_amber').ok);
  assert.ok(Math.abs(pack.kgOf('blood amber') - 0.7) < 1e-9);
  c.cancel();
  assert.ok(Math.abs(pack.kgOf('blood amber') - 1) < 1e-9);
  // a focus is a pack item
  c.start('focus_blood_amber'); c.tick(25 * 60, {});
  assert.ok(pack.kgOf(focusItemId('blood_amber')) > 0 && c.hasFocus('blood_amber'));
  // short of materials: refused, nothing taken
  const t0 = pack.kgOf('timber');
  const res = c.start('iron_pick');
  assert.equal(res.ok, false);
  assert.match(res.reason, /short/);
  assert.equal(pack.kgOf('timber'), t0);
  // the gloamstone focus needs the Warded Gauntlets
  pack._add('gloamstone', 'Gloamstone', 'ore', 1);
  assert.match(c.blocker(recipeById('focus_gloamstone')), /Gauntlets/);
});

test('smelting needs a fire pit or hearth and takes real time; fuel is counted as charcoal', () => {
  const pack = new Pack(null);
  pack._add('iron ore', 'Iron ore', 'ore', 6);
  pack._add('coal', 'Coal', 'ore', 2);
  pack.addTimber(30, 1);
  const r = recipeById('smelt_iron');
  const plan = planCraft(pack.items, r);
  assert.ok(plan.ok);
  // 6 kg of charcoal: 2 kg of coal, then 20 kg of timber (x 0.2)
  const tk = {};
  for (const t of plan.take) tk[t.id] = (tk[t.id] || 0) + t.kg;
  assert.ok(Math.abs(tk.coal - 2) < 1e-9 && Math.abs(tk.timber - 20) < 1e-9 && Math.abs(tk['iron ore'] - 5) < 1e-9);
  const c = new Crafter(pack, { storage: null });
  assert.ok(c.start('smelt_iron').ok);
  // no fire: no progress
  for (let i = 0; i < 100; i++) c.tick(60, { heat: false });
  assert.equal(c.progress(), 0);
  assert.ok(c.job.paused);
  // by a fire: 2 hours
  let out = null, t = 0;
  while (!out && t < 3 * 3600) { out = c.tick(60, { heat: true }); t += 60; }
  assert.equal(out && out.id, 'smelt_iron');
  assert.equal(t, 120 * 60);
  assert.ok(Math.abs(pack.kgOf('iron') - 1) < 1e-9);
  // heat: a placed fire pit within 6 m
  const items = [{ prefab: 'stone_fire_pit', pos: { x: 4, y: 0, z: 0 } }, { prefab: 'stone_wall', pos: { x: 0, y: 0, z: 0 } }];
  assert.ok(heatNear(items, { x: 0, y: 0, z: 0 }));
  assert.ok(!heatNear(items, { x: 20, y: 0, z: 0 }));
  // every recipe's inputs are real-ish: a pick head 2-3 kg of metal
  for (const id of ['iron_pick', 'steel_pick', 'stariron_pick']) {
    const m = recipeById(id).in.filter(([mat]) => mat !== 'timber').reduce((s, [, kg]) => s + kg, 0);
    assert.ok(m >= 2 && m <= 3.2, `${id}: ${m} kg`);
  }
  assert.equal(RECIPES.filter((x) => x.out.focus).length, 5);
});

test('Creative crafting is free and immediate; the job in hand is saved per planet', () => {
  const pack = new Pack(null);
  pack.gear = new Set(['hands']);
  const c = new Crafter(pack, { storage: null });
  const res = c.start('steel_pick', { creative: true });
  assert.ok(res.ok && res.done && pack.owns('steel_pick'));
  const st = memStore();
  const p2 = new Pack(null);
  p2._add('blood amber', 'Blood amber', 'ore', 1);
  const c2 = new Crafter(p2, { storage: st }).loadForPlanet('fpA');
  c2.start('focus_blood_amber'); c2.tick(300, {}); c2.save();
  const c3 = new Crafter(new Pack(null), { storage: st }).loadForPlanet('fpA');
  assert.equal(c3.job.id, 'focus_blood_amber');
  assert.equal(c3.job.done, 300);
  assert.equal(new Crafter(new Pack(null), { storage: st }).loadForPlanet('fpB').job, null);
});

test('the Cant: in Survival a Verse focus counts only when crafted', async () => {
  const P = await prefabs();
  const pack = new Pack(null);
  const dig = { pack, step() {}, renderDrawer() {}, toast() {}, grant: (id) => pack.grant(id), active: false };
  const verse = { focus: 'orichalcum' };
  const seen = [];
  const cant = { getActiveVerse: () => verse, castActive() { seen.push(verse.focus); return { valid: true }; }, onToast() {} };
  const wo = new FakeWorld();
  const S = installSurvival({ $: () => null, worldObjects: wo, PREFABS: P, dig, fallingTrees: null, props: null, terrain: { fp: 'fpT', ready: true }, cant });
  dig.step(0.016, { pos: pos0, F: { x: 1, y: 0, z: 0 }, H: pos0, keys: {}, held: 0 });
  assert.equal(S.mode, 'creative');
  cant.castActive({});
  S.setMode('survival');
  cant.castActive({});
  pack._add(focusItemId('orichalcum'), 'Orichalcum focus', 'focus', 0.45);
  cant.castActive({});
  assert.deepEqual(seen, ['orichalcum', 'none', 'orichalcum']);
  assert.equal(verse.focus, 'orichalcum');
  // the builder is gated through the same object
  assert.equal(wo.place('stone_wall', pos0, 0), null);
});
