// ATLAS (slice 3): provinces, places, names, tiers, spacing, the story places'
// clearance, waystation spacing, discovery saving, the new dungeon kinds and the
// settlement plans. A small macro map (N = 48) stands in for the game's (N = 256).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorldMap } from '../src/engine/tectonics.js';
import { PlanetShape } from '../src/engine/planet.js';
import {
  generateAtlas, makeSampler, kmBetween, AtlasSave, ATLAS, SETTLEMENT_KINDS, START_DIR, seenFrom, viewKm, capPoint, R_KM, SphereGrid,
} from '../src/engine/atlasmath.js';
import { STORY_PLACES, dirOf } from '../src/engine/storyplaces.js';
import * as DM from '../src/engine/dungeonmath.js';
import { layoutOf, folkOf, chooseSpot, groupSamples, FOOTPRINT } from '../src/engine/settlemath.js';
import { PLACE_PATTERNS, UI, LAND, ADJ, provinceName } from '../src/engine/atlas.text.js';

const SEEDS = ['Talveno', 'atlas-b'];
const worlds = new Map();
function world(seed) {
  if (worlds.has(seed)) return worlds.get(seed);
  const shape = new PlanetShape(seed);
  const map = buildWorldMap(seed, R_KM * 1000, (x, y, z) => shape.moisture(x, y, z), 48);
  const S = makeSampler({ map, shape });
  const t0 = performance.now();
  const A = generateAtlas(seed, S);
  const ms = performance.now() - t0;
  const w = { S, A, ms };
  worlds.set(seed, w);
  return w;
}
const strip = (A) => JSON.stringify({ p: A.provinces, q: A.places });

test('atlas: deterministic per seed, different between seeds', () => {
  const { S, A } = world('Talveno');
  const B = generateAtlas('Talveno', S);
  assert.equal(strip(A), strip(B));
  const C = generateAtlas('Talveno-other', S);
  assert.notEqual(strip(A), strip(C));
});

test('atlas: generates in under 200 ms (node)', () => {
  for (const s of SEEDS) {
    const { S, ms } = world(s);
    // the best of a few runs: npm test runs the test files side by side, and a busy
    // machine stretches the wall clock (the atlas itself is made once per planet)
    let ms2 = Infinity;
    for (let k = 0; k < 4 && ms2 >= 120; k++) { const t0 = performance.now(); generateAtlas(s, S); ms2 = Math.min(ms2, performance.now() - t0); }
    console.log(`  atlas ${s}: ${ms.toFixed(1)} ms first, ${ms2.toFixed(1)} ms at best again`);
    assert.ok(Math.min(ms, ms2) < 200, `took ${ms.toFixed(0)} / ${ms2.toFixed(0)} ms`);
  }
});

test('atlas: about 60 provinces, covering the moon', () => {
  for (const s of SEEDS) {
    const { A } = world(s);
    assert.ok(A.provinces.length >= 55 && A.provinces.length <= 60, `${A.provinces.length}`);
    assert.ok(A.provinces.filter((p) => p.land).length >= 25);
    const hits = new Map();
    let k = 0;
    for (let i = 0; i < 6000; i++) {
      const y = 1 - (2 * (i + 0.5)) / 6000, r = Math.sqrt(1 - y * y), ph = i * 2.399963;
      const p = A.provinceAt([r * Math.cos(ph), y, r * Math.sin(ph)]);
      assert.ok(p && typeof p.id === 'string');
      hits.set(p.id, (hits.get(p.id) || 0) + 1); k++;
    }
    assert.ok(hits.size >= A.provinces.length * 0.95, `${hits.size} of ${A.provinces.length} provinces hit`);
    // no province takes more than a tenth of the moon
    for (const [id, n] of hits) assert.ok(n / k < 0.1, `${id} ${n}`);
    // the start lies in the start province, tier 1
    assert.equal(A.provinceAt(START_DIR).id, A.startProvince.id);
    assert.equal(A.startProvince.tier, 1);
    for (const p of A.provinces) {
      assert.ok(p.tier >= 1 && p.tier <= 10);
      assert.ok(['ice', 'tundra', 'steppe', 'desert', 'forest', 'wetland', 'highland', 'volcanic', 'downs', 'sea'].includes(p.biome));
      assert.ok(['watched', 'corridor', 'pole', 'far'].includes(p.region));
      assert.ok(p.desc.en.length > 20 && p.desc.fr.length > 20);
      assert.ok(p.watched >= 0 && p.watched <= 1);
    }
  }
});

test('atlas: names unique, in English and French', () => {
  for (const s of SEEDS) {
    const { A } = world(s);
    const en = new Set(), fr = new Set();
    for (const p of [...A.provinces, ...A.places]) {
      assert.ok(p.names && p.names.en && p.names.fr, p.id);
      assert.ok(!en.has(p.names.en.toLowerCase()), `duplicate ${p.names.en}`);
      en.add(p.names.en.toLowerCase()); fr.add(p.names.fr.toLowerCase());
      assert.ok(!/undefined|null|NaN/.test(p.names.en + p.names.fr), p.names.en);
    }
    assert.ok(fr.size >= en.size * 0.95);
  }
  // the French forms agree
  assert.equal(provinceName('adj', LAND.steppe[0], ADJ[0], null).fr, 'les Steppes Saumâtres');
  assert.equal(provinceName('root', LAND.highland[2], null, 'Ostrel').fr, "les Monts d'Ostrel");
  assert.equal(provinceName('root', LAND.forest[0], null, 'Harrow').fr, 'la Sylve de Harrow');
  assert.equal(provinceName('adj', LAND.steppe[0], ADJ[0], null).en, 'the Brine Steppes');
  for (const k of Object.keys(PLACE_PATTERNS)) for (const p of PLACE_PATTERNS[k]) { assert.ok(p.en('Ab', 'Cd')); assert.ok(p.fr('Ab', 'Cd')); }
  assert.equal(UI.en.entering('the Brine Steppes', 4), 'Entering the Brine Steppes · danger 4');
  assert.ok(UI.fr.entering('les Steppes Saumâtres', 4).startsWith('Vous entrez dans les Steppes'));
});

test('atlas: danger tiers rise with the distance from the start', () => {
  for (const s of SEEDS) {
    const { A } = world(s);
    const bands = [[], [], [], [], []];
    for (const p of A.provinces) bands[Math.min(4, Math.floor(kmBetween(p.dir, A.start) / (Math.PI * R_KM / 5)))].push(p.tier);
    const means = bands.map((b) => (b.length ? b.reduce((a, c) => a + c, 0) / b.length : null)).filter((x) => x !== null);
    for (let i = 1; i < means.length; i++) assert.ok(means[i] >= means[i - 1] - 0.01, `band means ${means.map((m) => m.toFixed(1))}`);
    // rank correlation
    const xs = A.provinces.map((p) => kmBetween(p.dir, A.start)), ys = A.provinces.map((p) => p.tier);
    const rank = (v) => { const o = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(v.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
    const rx = rank(xs), ry = rank(ys), n = xs.length, mx = (n - 1) / 2;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - mx); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - mx) ** 2; }
    assert.ok(sxy / Math.sqrt(sxx * syy) > 0.85, `rank correlation ${(sxy / Math.sqrt(sxx * syy)).toFixed(2)}`);
    assert.ok(Math.max(...ys) >= 9, 'the far side reaches tier 9-10');
  }
});

test('atlas: places on land, in their province, with the right fields', () => {
  for (const s of SEEDS) {
    const { A, S } = world(s);
    const kinds = new Set();
    for (const p of A.places) {
      kinds.add(p.kind);
      assert.ok(['waystation', 'village', 'archive', 'shrine', 'camp', 'landmark', 'dungeon'].includes(p.kind), p.kind);
      assert.ok(A.province(p.provinceId), p.id);
      assert.ok(Array.isArray(p.dir) && p.dir.length === 3 && Math.abs(Math.hypot(...p.dir) - 1) < 1e-9);
      if (p.fixed) continue;
      assert.ok(S.height(p.dir) > 0, `${p.id} in the sea`);
      if (!p.host) assert.equal(A.provinceAt(p.dir).id, p.provinceId, p.id);
      if (p.kind === 'dungeon') { assert.ok(DM.KINDS[p.dungeonKind], p.dungeonKind); assert.ok(p.dIdx >= ATLAS.DUNGEON_IDX0); }
      if (p.kind === 'landmark') assert.ok(p.sub && p.view > 3);
      if (SETTLEMENT_KINDS.has(p.kind) || p.kind === 'waystation') assert.ok(['wardens', 'scribes', 'heard', 'folk'].includes(p.faction));
    }
    for (const k of ['waystation', 'village', 'camp', 'landmark', 'dungeon']) assert.ok(kinds.has(k), k);
    assert.ok(A.place('waystation_start') && A.place('stillwater'));
    const dIdx = A.places.filter((p) => p.kind === 'dungeon').map((p) => p.dIdx);
    assert.equal(new Set(dIdx).size, dIdx.length);
    assert.ok(Math.max(...dIdx) < 9000, 'op indices stay under 1 (dungeonmath opId)');
    // 2-5 dungeons in every province that has places
    const per = new Map();
    for (const p of A.places) if (p.kind === 'dungeon') per.set(p.provinceId, (per.get(p.provinceId) || 0) + 1);
    for (const [id, n] of per) assert.ok(n <= 5, `${id}: ${n}`);
    const landish = A.provinces.filter((p) => A.places.some((q) => q.provinceId === p.id && !q.fixed));
    assert.ok(landish.filter((p) => (per.get(p.id) || 0) >= 2).length >= landish.length * 0.85);
    // shrines lean to the Watched side and the Nailhead
    const sh = A.filter({ kind: 'shrine' });
    assert.ok(sh.length >= 3);
    assert.ok(A.filter({ kind: 'dungeon', dungeonKind: 'barrow' }).length >= 10);
  }
});

test('atlas: spacing rules and the story places kept clear', () => {
  for (const s of SEEDS) {
    const { A } = world(s);
    const free = A.places.filter((p) => !p.host && !p.fixed);
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      const d = kmBetween(free[i].dir, free[j].dir);
      assert.ok(d >= ATLAS.PLACE_MIN_KM - 1e-6, `${free[i].id} ${free[j].id} ${d.toFixed(2)} km`);
    }
    const settle = A.places.filter((p) => (SETTLEMENT_KINDS.has(p.kind) || p.kind === 'waystation') && !p.fixed);
    for (let i = 0; i < settle.length; i++) for (let j = i + 1; j < settle.length; j++) assert.ok(kmBetween(settle[i].dir, settle[j].dir) >= ATLAS.SETTLE_MIN_KM - 1e-6);
    for (const p of A.places.filter((q) => q.host)) {
      const h = A.place(p.host);
      assert.ok(h, p.host);
      const d = kmBetween(p.dir, h.dir);
      assert.ok(d >= 0.2 && d <= 3, `${p.id} ${d}`);
    }
    for (const p of A.places) {
      if (p.fixed) continue;
      assert.ok(kmBetween(p.dir, A.start) >= ATLAS.START_CLEAR_KM, `${p.id} near the start`);
      for (const sp of STORY_PLACES) assert.ok(kmBetween(p.dir, dirOf(sp.lat, sp.lon)) >= sp.clearKm, `${p.id} within ${sp.clearKm} km of ${sp.id}`);
    }
  }
});

test('atlas: waystations 150 km apart at least, a neighbour within 400 km, in every land province', () => {
  for (const s of SEEDS) {
    const { A } = world(s);
    const ws = A.filter({ kind: 'waystation' });
    assert.ok(ws.length >= 40, `${ws.length}`);
    let near = 0;
    for (let i = 0; i < ws.length; i++) {
      let m = Infinity;
      for (let j = 0; j < ws.length; j++) {
        if (i === j) continue;
        const d = kmBetween(ws[i].dir, ws[j].dir);
        if (j > i) assert.ok(d >= ATLAS.WS_MIN_KM - 1e-6, `${ws[i].id} ${ws[j].id} ${d.toFixed(0)} km`);
        m = Math.min(m, d);
      }
      if (m <= 400) near++;
    }
    assert.ok(near >= ws.length * 0.9, `${near} of ${ws.length} have a neighbour within 400 km`);
    const per = new Map();
    for (const w of ws) per.set(w.provinceId, (per.get(w.provinceId) || 0) + 1);
    for (const [, n] of per) assert.ok(n >= 1 && n <= ATLAS.WS_MAX);
    const land = A.provinces.filter((p) => p.land && p.landShare > 0.3);
    assert.ok(land.filter((p) => per.has(p.id)).length >= land.length * 0.9, 'most land provinces have a waystation');
  }
});

test('atlas: discovery saved per planet, defensive load', () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const a = new AtlasSave(storage).loadForPlanet('fpA');
  assert.ok(a.know('p00_village_1')); assert.ok(!a.know('p00_village_1'));
  assert.ok(a.enter('p00')); assert.ok(a.light('p01_waystation_1'));
  assert.ok(a.save());
  const b = new AtlasSave(storage).loadForPlanet('fpA');
  assert.ok(b.known.has('p00_village_1') && b.entered.has('p00') && b.lit.has('p01_waystation_1'));
  assert.equal(new AtlasSave(storage).loadForPlanet('fpB').known.size, 0);
  for (const bad of ['{', '[]', '{"v":99,"known":["x"]}', '{"v":1,"known":"x","entered":[1,2,{}]}', 'null']) {
    mem.set(AtlasSave.key('fpC'), bad);
    const c = new AtlasSave(storage).loadForPlanet('fpC');
    assert.equal(c.known.size, 0); assert.equal(c.entered.size, 0);
  }
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } };
  const d = new AtlasSave(broken).loadForPlanet('x');
  d.know('a'); assert.equal(d.save(), false);
});

test('atlas: what is seen from where (line of sight over the curve)', () => {
  assert.ok(Math.abs(viewKm(0, 1.8) - 3.49) < 0.05);
  assert.ok(Math.abs(viewKm(60, 1.8) - 23.7) < 0.2);
  const spire = { kind: 'landmark', sub: 'spire' }, village = { kind: 'village' }, dg = { kind: 'dungeon' };
  assert.ok(seenFrom(spire, 20)); assert.ok(!seenFrom(spire, 30)); assert.ok(seenFrom(spire, 30, 100));
  assert.ok(seenFrom(village, 1.5)); assert.ok(!seenFrom(village, 2.5)); assert.ok(!seenFrom(dg, 0.5));
  // near() finds what is close
  const { A } = world('Talveno');
  const p = A.places.find((q) => !q.fixed);
  const got = [];
  A.near(capPoint(p.dir, 3 / R_KM, 1), 10, (q, km) => got.push([q.id, km]));
  assert.ok(got.some(([id, km]) => id === p.id && Math.abs(km - 3) < 0.05));
  const g = new SphereGrid(0.01); g.add([1, 0, 0], 'a'); let n = 0; g.each([1, 0, 0], 0.005, () => { n++; }); assert.equal(n, 1);
});

test('atlas: the new dungeon kinds lay out, solvable, and keep barrows and the Keystone as they were', () => {
  for (const kind of ['founder_vault', 'heard_catacomb', 'ringfall_pit', 'lava_tube', 'tidal_rift']) {
    for (let s = 1; s <= 25; s++) {
      const L = DM.generateLayout(kind, s * 104729);
      assert.ok(DM.solvable(L).ok && DM.keysBeforeLocks(L), `${kind} ${s}`);
      assert.ok(L.rooms.some((r) => DM.TEMPLATES[r.tpl].role === 'boss'));
      assert.ok(DM.BOSSES[kind]);
      L.tier = 9; L.region = 'far';
      const sp = DM.rollSpawns(L);
      assert.ok(sp.some((x) => x.boss));
      for (const x of sp) assert.ok(typeof x.creature === 'string');
      const boxes = DM.carveBoxes(L, -20, () => 0, new Set(), DM.rollTraps(L));
      assert.ok(boxes.length > L.rooms.length);
    }
  }
  for (const t of ['nave', 'cave_mouth', 'cave_passage', 'cave_gallery', 'cave_hall', 'cave_den']) assert.ok(DM.templateFits(t), t);
  // the tier raises the chests' item level; no tier, no change
  assert.equal(DM.chestIlvl('barrow', 0, 0, 0), 10);
  assert.equal(DM.chestIlvl('barrow', 0, 0, 0, 10), 28);
  // the old kinds roll exactly as before (no tier on their layouts)
  const L = DM.generateLayout('barrow', 4242);
  const a = JSON.stringify(DM.rollSpawns(L));
  assert.equal(JSON.stringify(DM.rollSpawns(DM.generateLayout('barrow', 4242))), a);
  assert.equal(DM.spawnTable(L), DM.SPAWNS.barrow);
  // atlas dungeon sites are valid for the dungeon system
  const { A } = world('Talveno');
  for (const p of A.filter({ kind: 'dungeon' }).slice(0, 40)) { const Lp = DM.generateLayout(p.dungeonKind, p.seed); assert.ok(Lp.rooms.length >= 3); }
});

test('atlas: settlement plans (layouts, folk, spots)', () => {
  for (const kind of ['village', 'archive', 'shrine', 'camp', 'waystation']) {
    const plan = layoutOf(kind, 7);
    assert.ok(plan.items.length >= 5, kind);
    for (const it of plan.items) assert.ok(Math.hypot(it.x, it.z) <= FOOTPRINT[kind] + 0.5, `${kind} ${it.prefab} ${it.x},${it.z}`);
    if (kind !== 'waystation') {
      assert.ok(plan.items.some((it) => it.key === 'fire'));
      assert.ok(plan.spots.board && plan.spots.trader);
      const folk = folkOf(`x_${kind}`, kind, 'watched', 7);
      assert.ok(folk.length >= 2 && folk.some((f) => f.role === 'trader'));
      assert.equal(new Set(folk.map((f) => f.name)).size, folk.length);
      assert.deepEqual(folkOf(`x_${kind}`, kind, 'watched', 7), folk);
    } else {
      assert.ok(plan.items.some((it) => it.prefab === 'HEARTH'));
      assert.ok(groupSamples(plan).shelter.length >= 4);
    }
  }
  const flat = chooseSpot({ dir: [1, 0, 0], seed: 3, R: R_KM * 1000, sample: () => [40, -Infinity], rad: 12 });
  assert.ok(flat && flat.spread === 0);
  assert.equal(chooseSpot({ dir: [1, 0, 0], seed: 3, R: R_KM * 1000, sample: () => [-5, 0] }), null);
});

test('atlas: landmarks in 3D (every kind builds, as tall as its line of sight says, solid, seeded)', async () => {
  const { build } = await import('esbuild');
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { join, resolve, dirname } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = mkdtempSync(join(tmpdir(), 'atlas-lm-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs');
  writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'src', 'engine', 'atlaslandmarks.js'))};\nexport * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { three: join(root, 'vendor', 'three.module.js') } });
  const M = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  const { buildLandmark, disposeLandmark, LANDMARK_HEIGHT, LANDMARK_RADIUS, THREE } = M;
  const { LANDMARK_KINDS, LANDMARK_H } = await import('../src/engine/atlasmath.js');
  assert.deepEqual(LANDMARK_HEIGHT, LANDMARK_H);
  for (const sub of LANDMARK_KINDS) {
    const a = buildLandmark(sub, 1234), b = buildLandmark(sub, 1234);
    let tris = 0;
    a.group.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    assert.ok(tris > 20 && tris < 4000, `${sub}: ${tris} triangles`);
    a.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(a.group);
    const h = LANDMARK_H[sub];
    assert.ok(box.max.y > h * 0.8 && box.max.y < h * 1.35, `${sub}: ${box.max.y.toFixed(1)} m tall, line of sight counts ${h} m`);
    assert.ok(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) < (LANDMARK_RADIUS[sub] || 6) + 15, `${sub}: footprint`);
    assert.ok(a.colliders.length >= 1, sub);
    for (const c of a.colliders) assert.ok(c.type === 'box' ? c.max[1] > c.min[1] : c.r > 0 && c.h > 0, sub);
    assert.equal(JSON.stringify(a.colliders), JSON.stringify(b.colliders), `${sub}: seeded`);
    const c = buildLandmark(sub, 99);
    const sig = (g) => { const v = []; g.traverse((o) => { if (o.isMesh) v.push(o.position.x.toFixed(2), o.rotation.y.toFixed(2), o.scale.y.toFixed(2)); }); return v.join(','); };
    assert.equal(sig(a.group), sig(b.group), `${sub}: seeded`);
    assert.notEqual(sig(c.group), sig(a.group), `${sub}: another seed, another shape`);
    disposeLandmark(a.group); disposeLandmark(b.group); disposeLandmark(c.group);
  }
});
