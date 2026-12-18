// FIRST HOUR: the Warden waystation (firsthourmath.js pure parts; firsthour.js run
// in node with the real WorldObjects, body.js, the Survival builder wrapper and
// the crafter, stand-ins for the browser): site choice, layout, E, objectives,
// the Wink watcher, saving per planet, and the builder's protections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  hashStr, rng, localFrame, offsetDir, eastNorth, localToEN, yawFacing, bearingWord, chooseSite, findTarget,
  SITE_PARTS, INTERACTABLES, OBJECTIVE_IDS, EVENT_TICKS, ObjectiveBook, WinkWatch, WINK, FirstHourSave,
  CACHE_ITEMS, SEAL_WORD, SEAL_SOURCE, HEARTH_FUEL_KG, SITE_MIN_M, SITE_MAX_M, DRY_MARGIN, partByKey,
} from '../src/engine/firsthourmath.js';
import * as TXT from '../src/engine/firsthour.text.js';
import { LEXICON } from '../src/engine/cant.js';
import { HEAT_PREFAB, planCraft, recipeById } from '../src/engine/crafting.js';
import { Pack } from '../src/engine/pack.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const R0 = 3390000;
const dirLL = (la, lo) => { const a = la * Math.PI / 180, b = lo * Math.PI / 180; return [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)]; };
const close = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------- directions and numbers ----------
test('the planet\'s random numbers are fixed by the fingerprint', () => {
  assert.equal(hashStr('fpA'), hashStr('fpA'));
  assert.notEqual(hashStr('fpA'), hashStr('fpB'));
  const a = rng(42), b = rng(42), xs = [];
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); xs.push(x); }
  assert.ok(new Set(xs).size > 95);
});

test('offsets on the sphere: east/north round trip, the site faces the start (tangentFrame convention)', () => {
  const d = dirLL(28, -16);
  const { U, N, E } = localFrame(d);
  assert.ok(close(N[0] * U[0] + N[1] * U[1] + N[2] * U[2], 0, 1e-12) && close(N[1] > 0 ? 1 : 0, 1, 0), 'north is level and points up the y axis');
  const p = offsetDir(d, 60, -35, R0);
  const en = eastNorth(d, p, R0);
  assert.ok(close(en.east, 60, 0.01) && close(en.north, -35, 0.01), JSON.stringify(en));
  // worldobjects.js tangentFrame(yaw): local +Z = -(N cos + E sin); yawFacing turns it towards (te, tn)
  for (const [te, tn] of [[1, 0], [0, 1], [-0.6, 0.8], [0.3, -0.95]]) {
    const yaw = yawFacing(te, tn);
    const Ze = -Math.sin(yaw), Zn = -Math.cos(yaw);
    const l = Math.hypot(te, tn);
    assert.ok(close(Ze, te / l, 1e-9) && close(Zn, tn / l, 1e-9));
    // and localToEN maps local +Z the same way, local +X to the right of it
    const fz = localToEN(0, 1, yaw), fx = localToEN(1, 0, yaw);
    assert.ok(close(fz.east, Ze, 1e-9) && close(fz.north, Zn, 1e-9));
    assert.ok(close(fx.east * fz.north - fx.north * fz.east, -1, 1e-9), 'x is to the right of z (seen from above)');
  }
  assert.equal(bearingWord(0, 10), 'north');
  assert.equal(bearingWord(10, 10), 'north-east');
  assert.equal(bearingWord(-10, 0), 'west');
  assert.equal(bearingWord(-3, -10), 'south');
});

// ---------- the site ----------
// A test valley: a river runs north-south 25-40 m east of the start (water at 9 m, banks
// at 10 m and up); the ground rises steeply far to the west.
function valley(spawn) {
  return (x, y, z) => {
    const { east, north } = eastNorth(spawn, [x, y, z], R0);
    if (east > 25 && east < 40) return [8, 9];                                // the river
    const h = 12 + (east < -100 ? (-100 - east) * 0.8 : 0) + 0.004 * north;   // a cliff far west
    return [h, east > 40 ? 9 : -1e9];
  };
}
test('chooseSite: 40-120 m from the start, dry, flat, facing the start, the same every time', () => {
  const spawn = dirLL(28, -16);
  const sample = valley(spawn);
  const s = chooseSite({ spawn, seed: hashStr('fpA'), sample, R: R0 });
  assert.ok(s && s.flat, 'found a flat spot');
  assert.ok(s.dist >= SITE_MIN_M && s.dist <= SITE_MAX_M, `dist ${s.dist}`);
  const en = eastNorth(spawn, s.dir, R0);
  assert.ok(close(en.east, s.east, 0.05) && close(en.north, s.north, 0.05));
  assert.ok(!(en.east > 15 && en.east < 50), 'not in or at the river');
  assert.ok(en.east > -100, 'not on the cliff');
  assert.ok(s.spreadShelter <= 1.0 && s.spreadSite <= 3.0);
  // every part of the layout stands on dry ground
  for (const p of SITE_PARTS) {
    const o = localToEN(p.x, p.z, s.yaw), d = offsetDir(s.dir, o.east, o.north, R0);
    const [h, w] = sample(...d);
    assert.ok(w < h - DRY_MARGIN, `${p.key} is dry`);
  }
  // the open side (local +Z) faces the start
  const fz = localToEN(0, 1, s.yaw), back = eastNorth(s.dir, spawn, R0), l = Math.hypot(back.east, back.north);
  assert.ok(fz.east * back.east / l + fz.north * back.north / l > 0.999);
  // deterministic per planet; another planet picks its own
  assert.deepEqual(chooseSite({ spawn, seed: hashStr('fpA'), sample, R: R0 }), s);
  const s2 = chooseSite({ spawn, seed: hashStr('fpB'), sample, R: R0 });
  assert.ok(s2 && (Math.abs(s2.east - s.east) > 1e-6 || Math.abs(s2.north - s.north) > 1e-6));
});
test('chooseSite: never in water; only steep ground gives the flattest dry spot (flat false); all water gives null', () => {
  const spawn = dirLL(-12, 77);
  assert.equal(chooseSite({ spawn, seed: 7, sample: () => [5, 6], R: R0 }), null, 'all under water');
  assert.equal(chooseSite({ spawn, seed: 7, sample: () => [-20, 0], R: R0 }), null, 'below the sea');
  const steep = (x, y, z) => { const { east } = eastNorth(spawn, [x, y, z], R0); return [200 + east * 0.6, -1e9]; };
  const s = chooseSite({ spawn, seed: 7, sample: steep, R: R0 });
  assert.ok(s && s.flat === false);
  // water everywhere east of the start: the site is west
  const westOnly = (x, y, z) => { const { east } = eastNorth(spawn, [x, y, z], R0); return east > -12 ? [3, 4] : [20, -1e9]; };
  const w = chooseSite({ spawn, seed: 99, sample: westOnly, R: R0 });
  assert.ok(w && w.east < -12 - 9, `west: ${w && w.east}`);
});

// ---------- the layout and the text ----------
test('layout: hosts exist, text for every page and objective, the cold hearth gives no heat and the lit one does', () => {
  for (const it of INTERACTABLES) assert.ok(partByKey(it.host), it.id);
  for (const it of INTERACTABLES.filter((i) => i.kind === 'note')) assert.ok(TXT.NOTES[it.id] && TXT.NOTES[it.id].text.length > 40, it.id);
  for (const id of OBJECTIVE_IDS) assert.ok(TXT.OBJECTIVES[id] && TXT.OBJECTIVES[id].label && TXT.OBJECTIVES[id].done, id);
  for (const [ev, ids] of Object.entries(EVENT_TICKS)) for (const id of ids) assert.ok(OBJECTIVE_IDS.includes(id), ev);
  // pages: 2-4 sentences each
  for (const n of Object.values(TXT.NOTES)) { const k = n.text.split(/[.!?](\s|$)/).filter((x) => x && x.trim().length > 2).length; assert.ok(k >= 2 && k <= 4, n.title + ': ' + k); }
  assert.ok(!HEAT_PREFAB.test('warden_ash_ring'), 'the cold hearth is cold');
  assert.ok(HEAT_PREFAB.test('warden_fire_pit') && HEAT_PREFAB.test('stone_fire_pit'), 'the relit hearth is a fire pit');
  assert.ok(!HEAT_PREFAB.test('founder_seal'));
  assert.ok(LEXICON[SEAL_WORD] && !LEXICON[SEAL_WORD].starter, 'the seal teaches a word you do not start with');
  assert.equal(SEAL_SOURCE, 'founder-seal');
  // the cache covers the hearth's wood and a stone axe
  const p = new Pack(null);
  for (const c of CACHE_ITEMS) if (c.kind === 'timber') p.addTimber(c.kg, 0); else p._add(c.id, c.name, c.kind, c.kg);
  p.items.timber.kg -= HEARTH_FUEL_KG;
  assert.ok(planCraft(p.items, recipeById('stone_axe')).ok, 'stone axe from the cache after lighting the hearth');
  assert.ok(p.kgOf('trail ration') >= 0.5);
});

test('findTarget: within reach and looked at, or right beside; off things are skipped', () => {
  const list = [
    { id: 'a', pos: { x: 2, y: 0, z: 0 }, reach: 2.5 },
    { id: 'b', pos: { x: 0, y: 0, z: 2 }, reach: 2.5 },
    { id: 'c', pos: { x: 0, y: 0, z: -1 }, reach: 2.5 },
  ];
  const eye = { x: 0, y: 0, z: 0 };
  assert.equal(findTarget(list, eye, { x: 0, y: 1, z: 0 }).id, 'c', 'right beside counts even when not looked at');
  assert.equal(findTarget(list, eye, { x: 1, y: 0, z: 0 }).id, 'a', 'what you look at wins over what is beside you');
  list[2].off = true;
  assert.equal(findTarget(list, eye, { x: 1, y: 0, z: 0 }).id, 'a');
  assert.equal(findTarget(list, eye, { x: 0, y: 0, z: 1 }).id, 'b');
  assert.equal(findTarget(list, eye, { x: 0, y: 0, z: -1 }), null, 'looking away');
  assert.equal(findTarget(list, { x: 10, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }), null, 'too far');
});

// ---------- the objectives ----------
test('ObjectiveBook: events tick once, a night by the fire or the Wink, finish once, visible in Survival only', () => {
  const b = new ObjectiveBook();
  assert.ok(b.visible('survival') && !b.visible('creative'));
  assert.deepEqual(b.apply('hearth-lit'), ['hearth']);
  assert.deepEqual(b.apply('hearth-lit'), []);
  assert.deepEqual(b.apply('nonsense'), []);
  b.apply('ate'); b.apply('crafted:stone_axe'); b.apply('seal-read');
  assert.equal(b.count(), 4);
  assert.equal(b.takeFinish(), false);
  assert.deepEqual(b.apply('rested'), ['wink']);
  assert.deepEqual(b.apply('wink-sheltered'), []);
  assert.equal(b.how.wink, 'rested');
  assert.ok(b.allDone() && !b.visible('survival'));
  assert.equal(b.takeFinish(), true);
  assert.equal(b.takeFinish(), false);
  const b2 = new ObjectiveBook().fromJSON(JSON.parse(JSON.stringify(b)));
  assert.ok(b2.allDone() && b2.finished && b2.how.wink === 'rested');
  const b3 = new ObjectiveBook().fromJSON({ done: ['eat', 'bogus', 7], dismissed: 1, finished: true });
  assert.deepEqual(b3.toJSON().done, ['eat']);
  assert.ok(b3.dismissed && !b3.finished && !b3.visible('survival'));
  assert.equal(new ObjectiveBook().fromJSON('junk').count(), 0);
});

test('WinkWatch: the Wink under a roof counts; out in the open warns; flickers and other times do not', () => {
  const run = (w, s, red, shelter, dt = 60) => { const ev = []; for (let t = 0; t < s; t += dt) ev.push(...w.step(dt, typeof red === 'function' ? red(t) : red, shelter)); return ev; };
  // a 3.2 h Wink spent under the shelter (1 game minute steps)
  let w = new WinkWatch();
  let ev = [...run(w, 3600, 0, 0), ...run(w, 3.2 * 3600, 0.8, 1), ...run(w, 900, 0, 1)];
  assert.deepEqual(ev, ['start', 'sheltered', 'end']);
  // out in the open the whole time: a warning, no tick
  w = new WinkWatch();
  ev = [...run(w, 3.2 * 3600, 0.8, 0), ...run(w, 900, 0, 0)];
  assert.deepEqual(ev, ['start', 'exposed', 'end']);
  // a red flicker shorter than ON_S is not a Wink
  w = new WinkWatch();
  assert.deepEqual(run(w, WINK.ON_S - 60, 0.9, 1), []);
  assert.deepEqual(run(w, 3600, 0.02, 1), []);
  // at 1 h of game time per second (dt 0.016 s x 3600) it still sees the Wink
  w = new WinkWatch();
  ev = [...run(w, 3.2 * 3600, 0.8, 1, 57.6), ...run(w, 1200, 0, 1, 57.6)];
  assert.deepEqual(ev, ['start', 'sheltered', 'end']);
  // mostly under cover but in and out: counted at the end (>= 60 %)
  w = new WinkWatch();
  ev = [];
  for (let t = 0; t < 3 * 3600; t += 60) ev.push(...w.step(60, 0.8, (t / 60) % 10 < 7 ? 1 : 0));
  ev.push(...run(w, 900, 0, 0));
  assert.ok(ev.includes('sheltered') && ev[ev.length - 1] === 'end');
});

test('FirstHourSave: per planet, round trip, bad data ignored', () => {
  const st = memStore();
  const a = new FirstHourSave(st).loadForPlanet('fpA');
  assert.equal(a.site, null);
  a.site = { dir: dirLL(10, 20), yaw: 1.25, h: 33.3, dist: 71.2, flat: true };
  a.lit = true; a.seal = true; a.notes.add('cold'); a.book.apply('hearth-lit'); a.save();
  const b = new FirstHourSave(st).loadForPlanet('fpA');
  assert.ok(b.lit && b.seal && !b.cache && b.notes.has('cold') && b.book.isDone('hearth'));
  assert.ok(close(b.site.yaw, 1.25, 1e-5) && close(b.site.dir[1], dirLL(10, 20)[1], 1e-8));
  assert.equal(new FirstHourSave(st).loadForPlanet('fpB').site, null);
  st.setItem(FirstHourSave.key('fpC'), JSON.stringify({ v: 99, lit: true }));
  assert.equal(new FirstHourSave(st).loadForPlanet('fpC').lit, false);
  st.setItem(FirstHourSave.key('fpD'), '{not json');
  assert.equal(new FirstHourSave(st).loadForPlanet('fpD').lit, false);
  st.setItem(FirstHourSave.key('fpE'), JSON.stringify({ v: 1, site: { dir: [1, 'x', 0], yaw: 0 }, notes: ['cold', 'evil'] }));
  const e = new FirstHourSave(st).loadForPlanet('fpE');
  assert.equal(e.site, null);
  assert.deepEqual([...e.notes], ['cold']);
});

// ---------- firsthour.js in node: the real WorldObjects, body.js, the Survival builder wrapper ----------
let FJS = null;
async function fhjs() {
  if (FJS) return FJS;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'firsthour-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs'), shim = join(dir, 'shim.mjs');
  writeFileSync(shim, `globalThis.window = globalThis.window || globalThis;
globalThis.location = globalThis.location || { hash: '', search: '', href: '' };
globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }),
  head: { appendChild: (s) => setTimeout(() => s.onerror && s.onerror(), 0) } };`);
  const src = (f) => JSON.stringify(join(root, 'src', 'engine', f));
  writeFileSync(entry, `import ${JSON.stringify(shim)};
export { installFirstHour } from ${src('firsthour.js')};
export { installBody } from ${src('body.js')};
export { WorldObjects, PREFABS } from ${src('worldobjects.js')};
export { wrapBuilder, BuildLedger } from ${src('survival.js')};
export { Crafter } from ${src('crafting.js')};
export { Pack } from ${src('pack.js')};
export * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  FJS = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return FJS;
}
function rig(M, mode = 'survival') {
  const { installFirstHour, installBody, WorldObjects, PREFABS, wrapBuilder, BuildLedger, Crafter, Pack: P, THREE } = M;
  const pack = new P(null);
  pack.loadForPlanet('fpT');
  const toasts = [];
  const dig = {
    pack, pickId: 'pickaxe', tool: { id: 'hands' }, active: false,
    bestPick() { return { id: 'pickaxe' }; }, grantFromHash() {}, renderDrawer() {}, toast: (m) => toasts.push(m),
  };
  const terrain = {
    fp: 'fpT', ready: true, shape: {}, map: null,
    groundHeight: () => 100,
    groundWater: (x, y, z, out) => { out[0] = 100; out[1] = -1e9; return out; },
  };
  const scene = new THREE.Scene();
  const worldObjects = new WorldObjects(scene, terrain);
  worldObjects.fp = 'fpT';
  const survival = {
    mode, isSurvival: () => survival.mode === 'survival', pickup: () => false,
    harvest: { findPickable: () => null }, crafter: new Crafter(pack, { grant: (id) => pack.grant(id), storage: null }),
  };
  const ledger = new BuildLedger(null);
  wrapBuilder(worldObjects, { pack, prefabs: PREFABS, ledger, isSurvival: survival.isSurvival });
  const discovered = [];
  const cant = {
    buffs: {}, onWordDiscovered: null, known: new Set(),
    discoverWord(w, s) { if (this.known.has(w)) return false; this.known.add(w); discovered.push([w, s]); if (this.onWordDiscovered) this.onWordDiscovered(w, s); return true; },
  };
  const body = installBody({ scene, $: () => null, survival, dig, worldObjects, fire: { burning: [] }, gloamFx: { here: { surge: 0 } }, cant, soundscape: null, terrain, fallingTrees: { findTreesNear: () => [] } });
  const fh = installFirstHour({ $: () => null, terrain, worldObjects, PREFABS, survival, body, cant, dig });
  const pos = new THREE.Vector3(0.3, R0 + 101.7, 0.2);
  const U = new THREE.Vector3(0, 1, 0), F = new THREE.Vector3(1, 0, 0);
  const io = (o = {}) => ({ pos, U: U.copy(pos).normalize(), F, dt: 0.05, timeScale: 1, walking: true, onGround: true, vUp: 0, swim: false, shelter: 0, cave: 0, eclRed: 0, keys: {}, digHeld: 0, ...o });
  const frames = (n, o) => { for (let i = 0; i < n; i++) body.update(io(o)); };
  // stand 1.2 m from an interactable, at eye height, looking at it
  const goTo = (id) => {
    const it = fh.items.find((x) => x.id === id);
    const up = it.pos.clone().normalize();
    const side = new THREE.Vector3(1, 0, 0).addScaledVector(up, -up.x).normalize();
    const ground = it.pos.clone().addScaledVector(up, -it.at[1]);
    pos.copy(ground).addScaledVector(side, 1.2).addScaledVector(up, 1.7);
    F.copy(it.pos).sub(pos).normalize();
    frames(6);
    return it;
  };
  const pressE = () => survival.pickup(pos, F);
  return { M, fh, body, pack, dig, survival, worldObjects, ledger, cant, discovered, toasts, pos, F, io, frames, goTo, pressE, THREE, terrain };
}

test('firsthour.js: the waystation is placed once, free, and the builder cannot take it', async () => {
  const M = await fhjs();
  globalThis.localStorage = memStore();
  const c = rig(M, 'survival');
  c.frames(3);
  const wo = c.worldObjects;
  const authored = wo.items.filter((it) => it.authored);
  assert.equal(authored.length, SITE_PARTS.length, 'every part placed');
  assert.equal(c.ledger.map.size, 0, 'nothing charged in Survival');
  assert.deepEqual(Object.keys(c.pack.items).filter((k) => c.pack.items[k].kg > 0).sort(), ['trail ration'], 'the pack only holds the start\'s rations');
  const site = c.fh.save.site;
  assert.ok(site && site.dist >= 40 && site.dist <= 120);
  const sitePos = new c.THREE.Vector3(...site.dir).multiplyScalar(R0 + 100);
  const spawnPos = new c.THREE.Vector3(0.3, R0 + 100, 0.2);
  assert.ok(Math.abs(sitePos.distanceTo(spawnPos) - site.dist) < 1.5, 'distance from the start');
  for (const it of authored) assert.ok(Math.abs(it.pos.length() - (R0 + 100)) < 3.2, `${it.prefab} snapped to the ground`);
  // the builder: no delete, no undo, clear keeps it, export leaves it out
  assert.equal(wo.remove('fh:wall'), false);
  assert.equal(wo.undo(), false, 'nothing of the player\'s to undo');
  assert.equal(wo.items.filter((it) => it.authored).length, SITE_PARTS.length);
  c.survival.mode = 'creative';
  const mine = wo.place('wooden_crate', spawnPos.clone(), 0);
  assert.ok(mine && !mine.authored);
  assert.ok(!wo.exportScene().objects.some((o) => String(o.id).startsWith('fh:')));
  assert.equal(wo.exportScene().objects.length, 1);
  assert.equal(wo.undo(), true);
  assert.ok(!wo.items.includes(mine), 'undo took the player\'s crate');
  wo.place('stone_pillar', spawnPos.clone(), 0);
  wo.clearAll();
  assert.equal(wo.items.length, SITE_PARTS.length, 'clear all keeps the waystation');
  assert.ok(wo.items.every((it) => it.authored));
  // the planet loads again (worldObjects.loadForPlanet clears without saving): no duplicates
  await wo.loadForPlanet('fpT');
  c.frames(3);
  assert.equal(wo.items.length, SITE_PARTS.length);
  assert.equal(new Set(wo.items.map((it) => it.id)).size, wo.items.length);
});

test('firsthour.js: the first hour in Survival, from the cache to a night by the fire; saved per planet', async () => {
  const M = await fhjs();
  const store = memStore();
  globalThis.localStorage = store;
  const c = rig(M, 'survival');
  c.frames(3);
  const book = c.fh.save.book;
  // the hearth needs wood first
  c.goTo('hearth');
  assert.equal(c.pressE(), true);
  assert.equal(c.fh.save.lit, false, 'no wood, no fire');
  // the cache, once
  c.goTo('cache');
  assert.equal(c.pressE(), true);
  assert.ok(c.pack.kgOf('flint stones') >= 2 && c.pack.kgOf('timber') >= 2 && c.pack.kgOf('trail ration') >= 1.49);
  const before = c.pack.totalKg;
  c.frames(6);
  c.pressE();
  assert.equal(c.pack.totalKg, before, 'the cache gives once');
  // the hearth: 0.5 kg of wood, a fire pit, where you wake
  c.goTo('hearth');
  assert.equal(c.pressE(), true);
  assert.ok(c.fh.save.lit);
  assert.ok(Math.abs(c.pack.kgOf('timber') - 1.5) < 1e-6);
  const hearth = c.worldObjects.items.find((it) => it.id === 'fh:hearth');
  assert.equal(hearth.prefab, 'warden_fire_pit');
  assert.ok(hearth.authored);
  assert.ok(c.body.run.hearth, 'the respawn point is set');
  const rp = c.body.run.hearth, hp = hearth.pos;
  const dd = Math.hypot(rp.x - hp.x, rp.y - hp.y, rp.z - hp.z);
  assert.ok(dd > 1.5 && dd < 3, `wake beside the hearth, not in it (${dd.toFixed(2)} m)`);
  assert.ok(book.isDone('hearth'));
  // eat, craft the stone axe from the cache's flint and wood
  c.body.eat('trail ration');
  assert.ok(book.isDone('eat'));
  const r = c.survival.crafter.start('stone_axe', {});
  assert.ok(r.ok, r.reason);
  c.survival.crafter.tick(15 * 60 + 1, {});
  assert.ok(c.pack.owns('stone_axe') && book.isDone('axe'));
  // the Founder Seal teaches SOFT with its source
  c.goTo('seal');
  assert.equal(c.pressE(), true);
  assert.deepEqual(c.discovered, [[SEAL_WORD, SEAL_SOURCE]]);
  assert.ok(book.isDone('seal'));
  c.pressE();
  assert.equal(c.discovered.length, 1, 'once');
  // a page
  c.goTo('wink');
  assert.equal(c.pressE(), true);
  assert.ok(c.fh.save.notes.has('wink'));
  // the Wink, out in the open: a warning (no tick)
  c.frames(40, { dt: 1, timeScale: 60, eclRed: 0.8, shelter: 0 });
  assert.ok(!book.isDone('wink'));
  c.frames(20, { dt: 1, timeScale: 60, eclRed: 0, shelter: 0 });
  // a night by the fire: E at the lit hearth now rests (body.js), 8 h in ~20 s
  c.goTo('hearth');
  assert.equal(c.pressE(), true);
  assert.ok(c.body.isResting(), 'resting by the relit hearth');
  for (let i = 0; i < 500 && c.body.isResting(); i++) c.body.update(c.io({ dt: 0.1, F: c.F }));
  c.frames(3);
  assert.ok(!c.body.isResting());
  assert.ok(book.isDone('wink') && book.how.wink === 'rested');
  assert.ok(book.allDone() && book.finished);
  // the toasts came one at a time, the last says the first hour is over
  c.frames(400, { dt: 0.05 });
  assert.ok(c.toasts.includes(TXT.OBJECTIVES.hearth.done));
  assert.ok(c.toasts.includes(TXT.OBJECTIVES.wink.doneRest));
  assert.ok(c.toasts.includes(TXT.FINISHED));
  assert.ok(c.toasts.some((t) => t.startsWith('You are out under the Wink')));
  c.frames(60, { dt: 0.05 });   // save
  // a new session on the same planet: the same site, the hearth still lit, nothing to repeat
  const site0 = JSON.stringify(c.fh.save.toJSON().site);
  const c2 = rig(M, 'survival');
  c2.frames(3);
  assert.equal(JSON.stringify(c2.fh.save.toJSON().site), site0);
  assert.ok(c2.fh.save.lit && c2.fh.save.cache && c2.fh.save.seal && c2.fh.save.book.finished);
  assert.equal(c2.worldObjects.items.find((it) => it.id === 'fh:hearth').prefab, 'warden_fire_pit');
  assert.equal(c2.worldObjects.items.length, SITE_PARTS.length);
  c2.goTo('cache');
  const kg0 = c2.pack.totalKg;
  c2.pressE();
  assert.equal(c2.pack.totalKg, kg0, 'the cache stays empty');
});

test('firsthour.js: Creative has the site but no objectives, no cache; the Wink under the roof counts in Survival', async () => {
  const M = await fhjs();
  globalThis.localStorage = memStore();
  const c = rig(M, 'creative');
  c.frames(3);
  assert.equal(c.worldObjects.items.filter((it) => it.authored).length, SITE_PARTS.length);
  c.goTo('cache');
  c.pressE();
  assert.equal(c.pack.kgOf('flint stones'), 0, 'the cache opens in Survival');
  assert.equal(c.fh.save.cache, false);
  c.goTo('hearth');
  c.pressE();
  assert.ok(c.fh.save.lit, 'Creative relights for free');
  assert.equal(c.fh.save.book.count(), 0, 'no objectives tick in Creative');
  // into Survival: what already holds (the lit hearth) ticks, the cache now opens
  c.survival.mode = 'survival';
  c.frames(3);
  assert.ok(c.fh.save.book.isDone('hearth'));
  assert.ok(c.body.run.hearth, 'and it is where you wake');
  c.goTo('cache');
  c.pressE();
  assert.ok(c.pack.kgOf('flint stones') >= 2);
  // a Wink spent under cover
  c.frames(40, { dt: 1, timeScale: 60, eclRed: 0.8, shelter: 1 });
  assert.ok(c.fh.save.book.isDone('wink') && c.fh.save.book.how.wink === 'wink-sheltered');
});

test('firsthour.js: per-frame cost', async () => {
  const M = await fhjs();
  globalThis.localStorage = memStore();
  const c = rig(M, 'survival');
  c.frames(3);
  c.goTo('seal');
  const io = c.io();
  const n = 20000;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) c.fh.frame(io);
  const ms = (performance.now() - t0) / n;
  console.log(`  firsthour frame: ${(ms * 1000).toFixed(2)} us per frame (beside the site, node)`);
  assert.ok(ms < 0.1, `${ms} ms`);
});
