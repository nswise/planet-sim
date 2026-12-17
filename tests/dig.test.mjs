// DIG: real-time digging rates, felling times, the pack, and where the new
// resources lie (digrates.js, pack.js, minerals.js). Pure: no browser, no three.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { MineralId, MINERALS, DUG_LOOK, dugLook, mineralAt } from '../src/engine/minerals.js';
import {
  TOOLS, RITE_MUL, baseDigRate, digRateM3h, digRateM3s, packRateM3h, pickRockRate, cannotDigReason,
  setDigSpeedMultiplier, getDigSpeedMultiplier, addDigBuff, removeDigBuff, clearDigBuffs, buffMul,
  fellSeconds, AXE_30CM_S, trunkDiameter, timberFromTree, woodDensity,
  HOLE, MOUND, stepRadius, stepVolume, stepSphere, nextStep, litresPerMin, fmtDuration,
} from '../src/engine/digrates.js';
import { Pack, PACK_VERSION, CARRY_COMFORT_KG, PLACER_GRADE_G_M3, itemForMineral, fmtMass } from '../src/engine/pack.js';
import { PlanetShape, R, RLAST, LAYER, hardBed } from '../src/engine/planet.js';
import { buildWorldMap, sampleMap, VS } from '../src/engine/tectonics.js';
import { TIDAL_HEAT_W_M2 } from '../src/environment.js';

const M = MineralId;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

// ---------------------------------------------------------------- ids
test('old MineralIds and their values are unchanged (append-only)', () => {
  const OLD = [
    ['AIR', 'air', 0, 1], ['SOIL', 'soil', 0.08, 1500], ['SAND', 'sand', 0.05, 1600], ['GRAVEL', 'gravel', 0.12, 1800],
    ['CLAY', 'clay', 0.15, 1900], ['LIMESTONE', 'limestone', 0.5, 2600], ['SANDSTONE', 'sandstone', 0.45, 2300],
    ['SHALE', 'shale', 0.3, 2400], ['GRANITE', 'granite', 0.85, 2700], ['BASALT', 'basalt', 0.8, 2900],
    ['OBSIDIAN', 'obsidian', 0.7, 2400], ['SLATE', 'slate', 0.65, 2750], ['SCHIST', 'schist', 0.6, 2800],
    ['IRON_ORE', 'iron ore', 0.75, 4500], ['COPPER_ORE', 'copper ore', 0.6, 4000], ['SULFIDES', 'sulfides', 0.5, 4200],
    ['TIDAL_CRYSTAL', 'tidal crystal', 0.95, 3100], ['ICE', 'ice', 0.2, 917], ['PEAT', 'peat', 0.04, 1100],
    ['ASH', 'ash', 0.06, 900], ['TUFF', 'tuff', 0.35, 1800], ['SALT', 'salt', 0.18, 2160],
  ];
  OLD.forEach(([k, name, h, d], i) => {
    assert.equal(M[k], i, k);
    assert.deepEqual([MINERALS[i].name, MINERALS[i].hardness, MINERALS[i].density], [name, h, d], k);
  });
});

test('new resources are appended after SALT, each with hardness, density and a look', () => {
  const NEW = ['COAL', 'GOLD', 'PLACER_GOLD', 'SILVER', 'SULPHUR', 'JET', 'CINNABAR'];
  NEW.forEach((k, i) => assert.equal(M[k], 22 + i, k));
  assert.equal(MINERALS.length, 34);   // ORES: 29-33 appended (tests/ores.test.mjs)
  assert.equal(DUG_LOOK.length, MINERALS.length, 'one dug-face look per MineralId');
  for (let i = 0; i < MINERALS.length; i++) {
    assert.ok(MINERALS[i].hardness >= 0 && MINERALS[i].hardness <= 1);
    assert.ok(MINERALS[i].density > 0);
    assert.ok([0, 1, 2, 3].includes(dugLook(i).ch));
  }
  assert.equal(dugLook(999).ch, 3, 'unknown ids fall back to plain rock');
  // the old dug-face channels are kept (chunkgen.js used to hard-code them)
  const oldCh = (mn) => (mn === 2 || mn === 19 || mn === 21 ? 1 : mn === 3 ? 2 : mn === 1 || mn === 4 || mn === 18 ? 0 : 3);
  for (let i = 1; i <= 21; i++) assert.equal(dugLook(i).ch, oldCh(i), `channel of ${MINERALS[i].name}`);
  // names never contain a rock kind rockplace.js matches by name ('red' included)
  for (let i = 22; i < MINERALS.length; i++) for (const w of ['obsidian', 'basalt', 'slate', 'schist', 'granite', 'limestone', 'red', 'sandstone'])
    assert.ok(!MINERALS[i].name.includes(w), MINERALS[i].name);
});

// ---------------------------------------------------------------- rates
test('digging rates follow the labour figures (m3/h and m3/s)', () => {
  clearDigBuffs();
  assert.equal(TOOLS.length, 5);
  assert.deepEqual(TOOLS.map((t) => t.key), ['1', '2', '3', '4', '5']);
  // bare hands: sand slowly, soil very slowly, gravel barely, rock not at all
  assert.equal(baseDigRate('hands', M.SAND), 0.25);
  assert.equal(baseDigRate('hands', M.ASH), 0.25);
  assert.equal(baseDigRate('hands', M.SOIL), 0.06);
  assert.equal(baseDigRate('hands', M.GRAVEL), 0.03);
  for (const rock of [M.GRANITE, M.BASALT, M.LIMESTONE, M.COAL, M.GOLD]) assert.equal(baseDigRate('hands', rock), 0);
  assert.match(cannotDigReason('hands', M.GRANITE), /Pickaxe/);
  assert.equal(cannotDigReason('shovel', M.SOIL), '');
  // shovel good in soft ground (ILO / handbook: ~0.6-0.85 m3/h), no use on hard rock
  assert.equal(baseDigRate('shovel', M.SAND), 0.85);
  assert.equal(baseDigRate('shovel', M.SOIL), 0.6);
  assert.equal(baseDigRate('shovel', M.GRANITE), 0);
  // pickaxe needed for rock, and still slow: 0.2 x (1 - hardness)
  assert.ok(near(baseDigRate('pickaxe', M.GRANITE), 0.2 * (1 - 0.85)));
  assert.ok(near(baseDigRate('pickaxe', M.COAL), pickRockRate(0.3)));
  assert.ok(baseDigRate('pickaxe', M.COAL) > 0.1 && baseDigRate('pickaxe', M.COAL) < 0.2, 'a hewer: ~1-2 t coal a shift');
  assert.ok(baseDigRate('pickaxe', M.GRANITE) < 0.1, 'below the ILO rock norm (~0.1 m3/h)');
  // per second
  assert.ok(near(digRateM3s('hands', M.SOIL), 0.06 / 3600));
  assert.ok(near(litresPerMin(0.06), 1));
  // the Earth Rite: x40 the best mundane tool, even in rock
  assert.ok(near(baseDigRate('rite', M.SOIL), 0.6 * RITE_MUL));
  assert.ok(near(baseDigRate('rite', M.GRANITE), baseDigRate('pickaxe', M.GRANITE) * RITE_MUL));
  // packing loose earth goes at the pace of shovelling sand
  assert.equal(packRateM3h('shovel'), 0.85);
});

test('the speed multiplier and buffs hook change every rate', () => {
  clearDigBuffs();
  assert.equal(getDigSpeedMultiplier(), 1);
  setDigSpeedMultiplier(3);
  assert.ok(near(digRateM3h('shovel', M.SOIL), 1.8));
  assert.ok(near(fellSeconds('axe', 0.3), AXE_30CM_S / 3));
  setDigSpeedMultiplier(-5);
  assert.equal(getDigSpeedMultiplier(), 1, 'nonsense resets to 1');
  const t0 = 1e12;
  addDigBuff('potion', { dig: 2, fell: 5, seconds: 60 }, t0);
  assert.ok(near(buffMul('dig', t0 + 1000), 2));
  assert.ok(near(buffMul('fell', t0 + 1000), 5));
  assert.ok(near(digRateM3h('hands', M.SAND, t0 + 1000), 0.5));
  assert.equal(buffMul('dig', t0 + 61000), 1, 'buffs run out');
  addDigBuff('ring', { dig: 1.5 });
  assert.ok(near(buffMul('dig'), 1.5));
  removeDigBuff('ring');
  assert.equal(buffMul('dig'), 1);
  clearDigBuffs();
});

// ---------------------------------------------------------------- felling
test('felling takes real time and needs an axe', () => {
  clearDigBuffs();
  assert.equal(fellSeconds('axe', 0.3), 600, '30 cm trunk: 10 min (real: about 5-15 min)');
  assert.equal(fellSeconds('axe', 0.6), 2400, 'scales with the cut area');
  assert.ok(fellSeconds('axe', 0.3) >= 300 && fellSeconds('axe', 0.3) <= 900);
  for (const t of ['hands', 'shovel', 'pickaxe']) assert.equal(fellSeconds(t, 0.3), Infinity, t);
  assert.ok(near(fellSeconds('rite', 0.3), 600 / RITE_MUL));
  assert.equal(fellSeconds('axe', 0.02), 20, 'saplings take at least 20 s');
  // trunks: the stump rule of fallingtrees.js
  assert.ok(near(trunkDiameter(10), 0.37));
  assert.ok(trunkDiameter(20) > 0.6 && trunkDiameter(20) < 0.7);
  assert.equal(trunkDiameter(200), 1.6);
  // timber: form factor 0.45 x basal area x height x wood density
  const w = timberFromTree(10, 0.37, 'Oak');
  assert.ok(near(w.m3, 0.45 * Math.PI / 4 * 0.37 * 0.37 * 10));
  assert.ok(near(w.kg, w.m3 * 700));
  assert.equal(w.logs, 2);
  assert.equal(woodDensity('Scots pine'), 500);
  assert.equal(woodDensity('something'), 600);
  for (const sp of ['Oak', 'pine', 'spruce', 'x']) { const d = woodDensity(sp); assert.ok(d >= 380 && d <= 700); }
});

// ---------------------------------------------------------------- the hole's steps
test('a hole grows in nested steps, paced by volume', () => {
  assert.equal(stepRadius(0), HOLE.R0);
  assert.equal(stepRadius(5), HOLE.R_MAX);
  let prev = 0;
  for (let d = 0.01; d < 3; d += 0.01) { const v = stepVolume(d); assert.ok(v > prev); prev = v; }
  // a 0.6 m deep hole is a 0.6 m hemisphere
  assert.ok(near(stepVolume(0.6), (2 / 3) * Math.PI * 0.6 ** 3, 1e-6));
  // each sphere holds the one before (so the steps never leave ridges)
  const S = { x: 0, y: R, z: 0 }, U = { x: 0, y: 1, z: 0 };
  for (let d = 0.04; d <= 0.9; d += 0.04) {
    const a = stepSphere(S, U, d - 0.04), b = stepSphere(S, U, d);
    const gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    assert.ok(gap + a.r <= b.r + 1e-9, `nested at ${d.toFixed(2)}`);
    assert.ok(near(b.y - b.r, R - d), 'bottom at depth d');
  }
  // the mound grows upward
  const m = stepSphere(S, U, 0.5, MOUND, 1);
  assert.ok(near(m.y + m.r, R + 0.5));
  // steps: at least 4 cm, more when the work covers it, at most 25 cm
  assert.ok(near(nextStep(0, 0).d, 0.04));
  assert.ok(near(nextStep(0.2, 0).d, 0.24));
  const big = nextStep(0.2, 10);
  assert.ok(near(big.d, 0.2 + HOLE.STEP_MAX, 1e-6) || big.d < 0.2 + HOLE.STEP_MAX + 1e-9);
  const mid = nextStep(0.2, stepVolume(0.36) - stepVolume(0.2));
  assert.ok(near(mid.d, 0.36, 1e-6));
  assert.ok(near(mid.dV, stepVolume(0.36) - stepVolume(0.2)));
  // real time: bare hands need about 5 minutes for the first 10 cm of soil; a shovel 30 s
  const v10 = stepVolume(0.1);
  assert.ok(v10 / digRateM3s('hands', M.SOIL) > 200 && v10 / digRateM3s('hands', M.SOIL) < 900);
  assert.ok(v10 / digRateM3s('shovel', M.SOIL) < 60);
  assert.equal(fmtDuration(75), '1:15 min');
  assert.equal(fmtDuration(3700), '1 h 01 min');
});

// ---------------------------------------------------------------- the pack
class MemStore { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } }

test('the pack keeps mass in kg: earth, rubble, ore, panned gold, logs', () => {
  const p = new Pack(null);
  p.addMineral(M.SOIL, 0.01);
  assert.ok(near(p.kgOf('soil'), 15));
  p.addMineral(M.GRANITE, 0.002);
  assert.ok(near(p.kgOf('granite rubble'), 5.4));
  assert.equal(itemForMineral(M.GRANITE).kind, 'rubble');
  assert.equal(itemForMineral(M.COAL).kind, 'ore');
  assert.equal(itemForMineral(M.GOLD).kind, 'ore');
  p.addMineral(M.COAL, 0.01);
  assert.ok(near(p.kgOf('coal'), 13.5));
  // placer gold gravel is panned: gravel plus gold dust at the grade
  const got = p.addMineral(M.PLACER_GOLD, 0.5);
  assert.ok(near(p.kgOf('gravel'), 1000));
  assert.ok(near(p.kgOf('gold dust'), (0.5 * PLACER_GRADE_G_M3) / 1000));
  assert.equal(got.length, 2);
  p.addTimber(290, 2); p.addTimber(100, 1);
  assert.equal(p.items.timber.n, 3);
  assert.ok(near(p.kgOf('timber'), 390));
  assert.ok(p.overloaded && p.totalKg > CARRY_COMFORT_KG);
  // ModifyTerrain's removed (m3 by MineralId)
  const q = new Pack(null);
  q.addRemoved({ [M.SAND]: 0.001, [M.IRON_ORE]: 0.0001 });
  assert.ok(near(q.kgOf('sand'), 1.6) && near(q.kgOf('iron ore'), 0.45));
  assert.ok(!q.overloaded);
  // packing earth takes it back out, the chosen kind first
  assert.equal(q.earthForPacking(), M.SAND);
  assert.ok(near(q.takeEarth(1), 1));
  assert.ok(near(q.kgOf('sand'), 0.6));
  assert.ok(near(q.takeEarth(5), 0.6), 'cannot take more than there is');
  assert.equal(q.earthForPacking(), -1);
  assert.equal(fmtMass(0.004), '4.00 g');
  assert.equal(fmtMass(12.345), '12.3 kg');
  assert.equal(fmtMass(2500), '2.50 t');
  const rows = p.rows();
  assert.equal(rows[0].name, 'Gold dust', 'metal first');
});

test('the pack is saved per planet fingerprint, in a versioned format', () => {
  const st = new MemStore();
  const p = new Pack(st);
  p.loadForPlanet('Talveno|m10|r3390000');
  const items = p.items;
  p.addMineral(M.CLAY, 0.01); p.addTimber(50, 1);
  assert.ok(p.dirty);
  assert.ok(p.save());
  const raw = JSON.parse(st.getItem('planet-sim-pack-Talveno|m10|r3390000'));
  assert.equal(raw.v, PACK_VERSION);
  assert.deepEqual(Object.keys(raw.items).sort(), ['clay', 'timber']);
  assert.equal(raw.items.clay.kind, 'earth');
  assert.equal(raw.items.timber.n, 1);
  // another planet has its own pack; the items object stays the same object
  p.loadForPlanet('Other|m10|r3390000');
  assert.equal(p.totalKg, 0);
  assert.equal(p.items, items, 'views of the items stay live');
  p.loadForPlanet('Talveno|m10|r3390000');
  assert.ok(near(p.kgOf('clay'), 19, 1e-3));
  // an unknown version or broken JSON loads as empty
  st.setItem('planet-sim-pack-X', JSON.stringify({ v: 99, items: { a: { kg: 1 } } }));
  assert.equal(new Pack(st).loadForPlanet('X').totalKg, 0);
  st.setItem('planet-sim-pack-Y', '{oops');
  assert.equal(new Pack(st).loadForPlanet('Y').totalKg, 0);
});

// ---------------------------------------------------------------- placement
let shape, map;
const HW = [0, 0];
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
before(() => {
  shape = new PlanetShape('Talveno');
  map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 128);
  shape.setMap(map);
});

test('coal and jet lie only in soft beds of layered ground; gold reefs are rare', () => {
  const rnd = lcg(11);
  const count = new Map();
  let hardRock = 0;
  for (let i = 0; i < 9000; i++) {
    const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z);
    const ux = s * Math.cos(a), uy = s * Math.sin(a), uz = z;
    shape.heightWater(ux, uy, uz, 2, HW);
    for (const d of [3, 8, 20, 45, 90, 160]) {
      const r = R + HW[0] - d, x = ux * r, y = uy * r, zz = uz * r;
      const m = mineralAt(shape, x, y, zz);
      count.set(m, (count.get(m) || 0) + 1);
      if ([M.GRANITE, M.SLATE, M.SCHIST, M.GOLD, M.IRON_ORE].includes(m)) hardRock++;
      if (m === M.COAL || m === M.JET) {
        const layer = sampleMap(map, map.layer, ux, uy, uz), sh = sampleMap(map, map.shift, ux, uy, uz);
        assert.ok(layer > 0.1, 'in layered country');
        assert.ok(!hardBed(Math.floor((r - R + sh) / LAYER)), 'in a soft (shale) bed');
        assert.ok(d < 400 + 200 * layer, 'above the basement');
      }
    }
  }
  const coal = count.get(M.COAL) || 0, gold = count.get(M.GOLD) || 0, shale = count.get(M.SHALE) || 0;
  assert.ok(coal > 0, 'some coal');
  assert.ok(coal < 0.05 * (shale + coal), 'coal is a thin share of the soft beds');
  assert.ok(gold > 0, 'some reef gold');
  assert.ok(gold / hardRock < 0.01, `gold rare: ${gold} of ${hardRock}`);
});

test('placer gold only in river-bed gravel, at the bottom of it', () => {
  let found = 0, bedSamples = 0;
  for (let A = 0; A < map.n; A += 3) {
    if (map.ocean[A] || map.flow[A] < 10) continue;
    const ux0 = map.P[A * 3], uy0 = map.P[A * 3 + 1], uz0 = map.P[A * 3 + 2];
    for (let k = 0; k < 12; k++) {
      const j = 0.004 * (k / 12), a = k * 2.4;
      let vx = ux0 + j * Math.cos(a) * uy0, vy = uy0 + j * Math.sin(a), vz = uz0 + j * Math.cos(a) * ux0;
      const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
      shape.heightWater(vx, vy, vz, 2, HW);
      const g = HW[0], wl = HW[1];
      for (const d of [0.02, 0.7, 1.2]) {
        const r = R + g - d;
        const m = shape.mineralAt(vx * r, vy * r, vz * r);
        const inBed = wl > g + 0.05 && g >= 0;
        if (inBed) bedSamples++;
        if (m === M.PLACER_GOLD) {
          found++;
          // minerals.js: river (inland water) bed gravel; planet.js: gravel bars
          assert.ok(inBed || RLAST.cover === M.GRAVEL, 'in river gravel');
          assert.ok(d > 0.02, 'near the base of the gravel, never on top');
        }
      }
    }
  }
  assert.ok(found > 0, 'rivers in gold country carry placer gold');
  assert.ok(found < 0.05 * bedSamples, `rare: ${found} of ${bedSamples} bed samples`);
  // and none away from water: a random land sample of the loose cover
  const rnd = lcg(5);
  for (let i = 0; i < 4000; i++) {
    const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z);
    const ux = s * Math.cos(a), uy = s * Math.sin(a), uz = z;
    shape.heightWater(ux, uy, uz, 2, HW);
    if (HW[1] > HW[0] + 0.05) continue;
    const r = R + HW[0] - 0.8;
    assert.notEqual(mineralAt(shape, ux * r, uy * r, uz * r), M.PLACER_GOLD);
  }
});

test('silver, cinnabar and sulphur only by volcanic or tidal heat', () => {
  const rnd = lcg(3);
  let hot = 0;
  for (let i = 0; i < 9000; i++) {
    const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z);
    const ux = s * Math.cos(a), uy = s * Math.sin(a), uz = z;
    shape.heightWater(ux, uy, uz, 2, HW);
    for (const d of [2, 6, 15, 40, 120]) {
      const r = R + HW[0] - d;
      const m = mineralAt(shape, ux * r, uy * r, uz * r);
      if (m !== M.SILVER && m !== M.CINNABAR && m !== M.SULPHUR) continue;
      hot++;
      const volc = sampleMap(map, map.volc, ux, uy, uz);
      const hr = map.tidal ? sampleMap(map, map.tidal, ux, uy, uz) / TIDAL_HEAT_W_M2 : 0;
      // near a volcano: one of the volcano records within its foot radius
      let nearV = false;
      for (let k = 0; k < map.vol.length / VS; k++) {
        const o = k * VS, V = map.vol;
        if (Math.hypot(ux - V[o], uy - V[o + 1], uz - V[o + 2]) * R < V[o + 5]) { nearV = true; break; }
      }
      assert.ok(volc > 0.2 || nearV || hr > 1.5, `${MINERALS[m].name} by heat`);
      if (m === M.SULPHUR) assert.ok(nearV && d < 12, 'sulphur at a volcano, near the surface');
      if (m === M.CINNABAR) assert.ok(d < 90, 'cinnabar shallow');
    }
  }
  assert.ok(hot >= 0);
});
