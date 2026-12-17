// ORES: the mythical ores (minerals.js), the ore outcrops (rockplace.js,
// outcrops.js) and the mining equipment tiers (digrates.js, pack.js).
// Pure: no browser, no three.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  MineralId, MINERALS, DUG_LOOK, dugLook, mineralAt, RINGFALL, craterOfCell, craterSeed, ringfallAt,
  gloamStrength, gloamStrengthAt,
} from '../src/engine/minerals.js';
import {
  TOOLS, PICKS, GEAR, EQUIPMENT, STARTER_KIT, toolById, pickById, toolTier, minTier, tierNeed, needsGauntlets,
  baseDigRate, cannotDigReason, chipRateM3h, FREE_FACE_MUL, clearDigBuffs,
} from '../src/engine/digrates.js';
import { Pack, itemForMineral } from '../src/engine/pack.js';
import { GROUND } from '../src/engine/bodies.js';
import {
  OUTCROP, SEAM_ORES, isOutcropOre, outcropVolume, chipVolume, outcropKey, OutcropLedger, GONE,
} from '../src/engine/outcrops.js';
import { placeRocks, PER, R_KIND, R_MINERAL, R_LAYER, R_SHAPE, R_X, R_Y, R_Z, R_SIZE, R_CLASS, OUTCROP_KIND, SH,
  OUT_VEINED, OUT_CRYSTAL, OUT_SOLID, PATCH_ROUND, SHAPE_COUNT } from '../src/engine/rockplace.js';
import { PlanetShape, R } from '../src/engine/planet.js';
import { buildWorldMap, sampleMap } from '../src/engine/tectonics.js';
import { buildChunk } from '../src/engine/chunkgen.js';
import { TIDAL_HEAT_W_M2 } from '../src/environment.js';

const M = MineralId;
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const unitRnd = (rnd) => { const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z); return [s * Math.cos(a), z, s * Math.sin(a)]; };
class MemStore { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } }

// ---------------------------------------------------------------- ids
test('mythical ores are appended after CINNABAR; old ids keep their values', () => {
  const OLD = ['AIR', 'SOIL', 'SAND', 'GRAVEL', 'CLAY', 'LIMESTONE', 'SANDSTONE', 'SHALE', 'GRANITE', 'BASALT', 'OBSIDIAN',
    'SLATE', 'SCHIST', 'IRON_ORE', 'COPPER_ORE', 'SULFIDES', 'TIDAL_CRYSTAL', 'ICE', 'PEAT', 'ASH', 'TUFF', 'SALT',
    'COAL', 'GOLD', 'PLACER_GOLD', 'SILVER', 'SULPHUR', 'JET', 'CINNABAR'];
  OLD.forEach((k, i) => assert.equal(M[k], i, k));
  const NEW = ['ORICHALCUM', 'STAR_IRON', 'GLOAMSTONE', 'BLOOD_AMBER', 'DROWNED_SILVER'];
  NEW.forEach((k, i) => assert.equal(M[k], 29 + i, k));
  assert.equal(MINERALS.length, 34);
  assert.equal(DUG_LOOK.length, MINERALS.length);
  assert.equal(GROUND.length, MINERALS.length, 'a ground row (bounce, friction) per mineral');
  for (let i = 29; i < 34; i++) {
    const m = MINERALS[i];
    assert.ok(m.hardness > 0 && m.hardness <= 1 && m.density > 500, m.name);
    assert.equal(dugLook(i).ch, 3, `${m.name} is rock`);
    assert.ok(dugLook(i).ore || dugLook(i).glo, `${m.name} has an ore tint or the gloam glow`);
    assert.ok(itemForMineral(i).kind === 'ore', `${m.name} goes in the pack as ore`);
  }
  // star-iron is meteoric iron, heavier than iron ore; orichalcum heavier than copper ore
  assert.ok(MINERALS[M.STAR_IRON].density > MINERALS[M.IRON_ORE].density);
  assert.ok(MINERALS[M.ORICHALCUM].density > MINERALS[M.COPPER_ORE].density);
  assert.match(itemForMineral(M.STAR_IRON).name, /meteoric iron/);
  assert.ok(itemForMineral(M.STAR_IRON).meteoric);
});

// ---------------------------------------------------------------- tiers
test('pick tiers: each ore needs its tier; better picks cut faster', () => {
  clearDigBuffs();
  assert.equal(TOOLS.length, 5, 'still five hotkey tools');
  assert.deepEqual(PICKS.map((p) => p.tier), [1, 2, 3, 4, 5]);
  for (let k = 1; k < PICKS.length; k++) assert.ok(PICKS[k].mul > PICKS[k - 1].mul);
  assert.equal(toolTier('hands'), 0);
  assert.equal(toolTier('steel_pick'), 3);
  assert.equal(minTier(M.GRANITE), 1);
  assert.equal(minTier(M.SOIL), 0);
  assert.equal(minTier(M.GLOAMSTONE), 2);
  assert.equal(minTier(M.STAR_IRON), 3, 'star-iron needs a steel pick');
  assert.equal(minTier(M.ORICHALCUM), 4, 'orichalcum needs a star-iron pick');
  const can = (t, mn) => baseDigRate(t, mn) > 0;
  assert.ok(can('pickaxe', M.GRANITE) && !can('pickaxe', M.STAR_IRON) && !can('iron_pick', M.STAR_IRON));
  assert.ok(can('steel_pick', M.STAR_IRON) && !can('steel_pick', M.ORICHALCUM));
  assert.ok(can('stariron_pick', M.ORICHALCUM) && can('orichalcum_pick', M.ORICHALCUM));
  assert.ok(!can('pickaxe', M.GLOAMSTONE) && can('iron_pick', M.GLOAMSTONE));
  assert.ok(can('rite', M.ORICHALCUM), 'the rite breaks any tier');
  assert.ok(!can('shovel', M.STAR_IRON) && !can('hands', M.ORICHALCUM));
  // the stone pickaxe keeps the old rate; better picks are faster in the same rock
  assert.ok(Math.abs(baseDigRate('pickaxe', M.GRANITE) - 0.2 * (1 - 0.85)) < 1e-12);
  assert.ok(baseDigRate('steel_pick', M.GRANITE) > baseDigRate('iron_pick', M.GRANITE));
  assert.ok(baseDigRate('iron_pick', M.GRANITE) > baseDigRate('pickaxe', M.GRANITE));
  // loose ground is the same for every pick
  assert.equal(baseDigRate('orichalcum_pick', M.SOIL), baseDigRate('pickaxe', M.SOIL));
  // the HUD says what is needed
  assert.match(cannotDigReason('steel_pick', M.ORICHALCUM), /Needs a star-iron pick/);
  assert.match(cannotDigReason('iron_pick', M.STAR_IRON), /Needs a steel pick/);
  assert.match(cannotDigReason('hands', M.STAR_IRON), /steel pick/);
  assert.equal(tierNeed(4), 'a star-iron pick');
  assert.ok(needsGauntlets(M.GLOAMSTONE) && !needsGauntlets(M.STAR_IRON));
  // outcrops: only picks and the rite break them up, faster than rock in place
  assert.equal(chipRateM3h('shovel', M.COAL), 0);
  assert.equal(chipRateM3h('axe', M.IRON_ORE), 0);
  assert.equal(chipRateM3h('steel_pick', M.ORICHALCUM), 0);
  assert.ok(Math.abs(chipRateM3h('iron_pick', M.GOLD) - FREE_FACE_MUL * baseDigRate('iron_pick', M.GOLD)) < 1e-12);
});

test('equipment: the starter set, grants, and saving per planet', () => {
  assert.deepEqual(STARTER_KIT, ['hands', 'shovel', 'pickaxe', 'iron_pick', 'axe', 'rite']);
  for (const id of STARTER_KIT) assert.ok(toolById(id), id);
  assert.ok(EQUIPMENT.some((e) => e.id === 'gauntlets') && EQUIPMENT.some((e) => e.id === 'lens'));
  assert.equal(GEAR.length, 2);
  assert.equal(pickById('stariron_pick').name, 'Star-iron Pick');
  const st = new MemStore();
  const p = new Pack(st).loadForPlanet('P1');
  assert.ok(p.owns('iron_pick') && !p.owns('steel_pick') && !p.owns('gauntlets'));
  assert.deepEqual(p.grant('steel_pick'), ['steel_pick']);
  assert.deepEqual(p.grant('steel_pick'), [], 'granted once');
  assert.deepEqual(p.grant('no_such_tool'), []);
  p.addMineral(M.STAR_IRON, 0.001);
  p.save();
  const q = new Pack(st).loadForPlanet('P1');
  assert.ok(q.owns('steel_pick'), 'owned equipment is saved');
  assert.ok(Math.abs(q.kgOf('star-iron') - 7) < 1e-9);
  assert.ok(!new Pack(st).loadForPlanet('P2').owns('steel_pick'), 'per planet');
  const all = new Pack(st).loadForPlanet('P3');
  all.grant('all');
  for (const e of EQUIPMENT) assert.ok(all.owns(e.id), e.id);
  // an old save (no gear list) gets the starter set
  st.setItem('planet-sim-pack-OLD', JSON.stringify({ v: 1, items: { soil: { name: 'Soil', kind: 'earth', kg: 3 } } }));
  const old = new Pack(st).loadForPlanet('OLD');
  assert.equal(old.kgOf('soil'), 3);
  assert.deepEqual([...old.gear].sort(), [...STARTER_KIT].sort());
});

// ---------------------------------------------------------------- outcrops (pure)
test('outcrop table, volumes, chips and the ledger', () => {
  assert.ok(!isOutcropOre(M.ORICHALCUM), 'orichalcum lies too deep to crop out');
  for (const mn of [M.STAR_IRON, M.GLOAMSTONE, M.GOLD, M.COAL, M.IRON_ORE]) assert.ok(isOutcropOre(mn), MINERALS[mn].name);
  for (const [mn, o] of Object.entries(OUTCROP)) {
    assert.ok(['veined', 'crystal', 'solid'].includes(o.mode), o.name);
    assert.ok(o.frac > 0 && o.frac <= 1 && o.size[0] > 0 && o.size[1] > o.size[0], o.name);
    assert.ok(SEAM_ORES[mn], `${o.name} also colours a cliff`);
  }
  assert.ok(OUTCROP[M.GLOAMSTONE].glow > OUTCROP[M.TIDAL_CRYSTAL].glow, 'gloamstone glows brightest');
  assert.equal(OUTCROP[M.GLOAMSTONE].mode, 'crystal');
  const v = outcropVolume(1);
  assert.ok(v > 0.3 && v < 0.4, `a 1 m boulder is ~0.35 m3, got ${v}`);
  assert.ok(outcropVolume(1, 'crystal') < v);
  assert.equal(chipVolume(0.001), 0.001, 'at least a litre');
  assert.ok(Math.abs(chipVolume(v) - 0.04 * v) < 1e-12);
  // keys: the same outcrop at any radius (level of detail) has one key
  const k1 = outcropKey(77, 1000, 3390000, 2000), k2 = outcropKey(77, 1000 * 1.000001, 3390000 * 1.000001, 2000 * 1.000001);
  assert.equal(k1, k2);
  assert.notEqual(outcropKey(78, 1000, 3390000, 2000), k1);
  const st = new MemStore();
  const L = new OutcropLedger(st).loadForPlanet('A');
  assert.equal(L.get('x'), 1);
  const v0 = L.version;
  assert.equal(L.set('x', 0.6), 0.6);
  assert.ok(L.version > v0 && L.dirty);
  assert.equal(L.set('x', 0.9), 0.6, 'never grows back');
  assert.equal(L.set('x', GONE / 2), 0, 'below GONE it is gone');
  L.set('y', 0.5);
  L.save();
  const L2 = new OutcropLedger(st).loadForPlanet('A');
  assert.equal(L2.get('x'), 0); assert.equal(L2.get('y'), 0.5); assert.equal(L2.size, 2);
  assert.equal(new OutcropLedger(st).loadForPlanet('B').size, 0, 'per planet');
  st.setItem('planet-sim-outcrops-C', '{bad json');
  assert.equal(new OutcropLedger(st).loadForPlanet('C').size, 0);
});

test('shape ids: the crystal shape is not a pebble patch', () => {
  assert.ok(SH.CRYSTAL < PATCH_ROUND);
  assert.equal(SHAPE_COUNT, PATCH_ROUND + 6);
  assert.equal(Object.keys(SH).length, PATCH_ROUND, 'one SH key per formula shape (rocks.js useModels maps keys to ids)');
  assert.ok(OUT_VEINED % 20 === 0 && OUT_CRYSTAL % 20 === 0 && OUT_SOLID % 20 === 0);
});

// ---------------------------------------------------------------- placement
let shape, map;
const HW = [0, 0];
before(() => {
  shape = new PlanetShape('Talveno');
  map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 128);
  shape.setMap(map);
});
const hrAt = (u) => (map.tidal ? sampleMap(map, map.tidal, ...u) / TIDAL_HEAT_W_M2 : 0);

test('orichalcum lies only deep, where the tidal heat is high, and is very rare', () => {
  const rnd = lcg(5);
  let n = 0, found = 0, hot = 0;
  for (let i = 0; i < 25000; i++) {
    const u = unitRnd(rnd);
    const hr = hrAt(u);
    shape.heightWater(...u, 2, HW);
    for (const d of hr > 2.6 ? [35, 60, 90, 120, 150, 180, 210, 240] : [10 + 30 * (i % 5)]) {
      const r = R + HW[0] - d;
      const m = mineralAt(shape, u[0] * r, u[1] * r, u[2] * r);
      n++;
      if (hr > 2.6) hot++;
      if (m === M.ORICHALCUM) {
        found++;
        assert.ok(d > 30, `orichalcum at ${d} m`);
        assert.ok(hr > 2.2, `orichalcum at tidal heat x${hr.toFixed(2)}`);
      }
    }
  }
  assert.ok(hot > 5000, 'enough hot ground sampled');
  assert.ok(found >= 1, 'some orichalcum in the hot deep ground');
  assert.ok(found / n < 0.01, `rare: ${found}/${n}`);
});

test('star-iron: small ringfall craters, shallow and patchy, more on the Watched Hemisphere', () => {
  const ring = craterSeed('Talveno'), C = RINGFALL.CELL;
  // craters per cell searched, near the sub-giant point and at the Far Side centre
  const count = (cx) => {
    const rnd = lcg(cx > 0 ? 3 : 4);
    let n = 0;
    const seen = new Set();
    for (let s = 0; s < 400; s++) {
      const u = [cx + 0.35 * (rnd() - 0.5), 0.7 * (rnd() - 0.5), 0.7 * (rnd() - 0.5)];
      const l = Math.hypot(...u); u.forEach((x, k) => { u[k] = x / l; });
      const i = Math.floor(u[0] * R / C), j = Math.floor(u[1] * R / C), k = Math.floor(u[2] * R / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const key = `${i + a},${j + b},${k + c}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (craterOfCell(ring, i + a, j + b, k + c, {})) n++;
      }
    }
    return n;
  };
  const watched = count(1), far = count(-1);
  assert.ok(watched > 2 * far && far > 0, `craters: Watched ${watched}, Far Side ${far}`);
  // a crater on land: star-iron in its floor, only in the top few metres
  const rnd = lcg(9), c = {};
  let crater = null;
  for (let s = 0; s < 4000 && !crater; s++) {
    const u = unitRnd(rnd);
    if (u[0] < 0) continue;
    const i = Math.floor(u[0] * R / C), j = Math.floor(u[1] * R / C), k = Math.floor(u[2] * R / C);
    if (!craterOfCell(ring, i, j, k, c)) continue;
    shape.heightWater(c.x, c.y, c.z, 2, HW);
    if (HW[0] > 3 && HW[1] < HW[0]) crater = { ...c };
  }
  assert.ok(crater, 'a ringfall crater on land');
  assert.ok(crater.r >= RINGFALL.R_MIN && crater.r <= RINGFALL.R_MAX);
  assert.ok(ringfallAt(ring, crater.x, crater.y, crater.z), 'ringfallAt finds it from its centre');
  let iron = 0, deep = 0, tries = 0;
  const e = [-crater.z, 0, crater.x], el = Math.hypot(e[0], e[2]);
  for (let q = 0; q < 60; q++) {
    const ang = q * 2.4, rr = (0.15 + 0.6 * (q % 7) / 7) * crater.r / R;
    const n = [crater.y * e[2] / el, (crater.z * e[0] - crater.x * e[2]) / el, -crater.y * e[0] / el];
    const u = [crater.x + (Math.cos(ang) * e[0] / el + Math.sin(ang) * n[0]) * rr, crater.y + Math.sin(ang) * n[1] * rr, crater.z + (Math.cos(ang) * e[2] / el + Math.sin(ang) * n[2]) * rr];
    const l = Math.hypot(...u); u.forEach((x, k) => { u[k] = x / l; });
    shape.heightWater(...u, 2, HW);
    for (const d of [0.3, 0.8, 1.5]) {
      tries++;
      const r = R + HW[0] - d;
      if (mineralAt(shape, u[0] * r, u[1] * r, u[2] * r) === M.STAR_IRON) iron++;
    }
    const r = R + HW[0] - (RINGFALL.DEPTH + 1);
    if (mineralAt(shape, u[0] * r, u[1] * r, u[2] * r) === M.STAR_IRON) deep++;
  }
  assert.ok(iron > 0, 'star-iron nodules in the crater floor');
  assert.ok(iron < tries, 'patchy, not a solid floor');
  assert.equal(deep, 0, `no star-iron below ${RINGFALL.DEPTH} m`);
});

test('gloamstone only where Gloam pools; all the new ores are rare', () => {
  assert.equal(gloamStrength(1, 0, 0, 0), 0, 'nothing at the Watched equator away from vents and tides');
  assert.ok(gloamStrength(0.4, 0.92, 0, 0) > gloamStrength(-0.4, 0.92, 0, 0), 'more on the Watched side');
  assert.ok(gloamStrength(0, 0.95, 0, 0) > 0.3, 'the high latitudes');
  assert.ok(gloamStrength(0, 0, 1, 0) > 0.4, 'the vents');
  const rnd = lcg(21);
  const cnt = new Map();
  let n = 0;
  for (let i = 0; i < 7000; i++) {
    const u = unitRnd(rnd);
    shape.heightWater(...u, 2, HW);
    for (const d of [3, 8, 20, 45, 90]) {
      const r = R + HW[0] - d;
      const m = mineralAt(shape, u[0] * r, u[1] * r, u[2] * r);
      n++;
      cnt.set(m, (cnt.get(m) || 0) + 1);
      if (m === M.GLOAMSTONE) assert.ok(gloamStrengthAt(shape, ...u) > 0.05, 'gloamstone where Gloam pools');
      if (m === M.STAR_IRON) assert.ok(d < RINGFALL.DEPTH);
      if (m === M.DROWNED_SILVER) assert.ok(d < 50);
      if (m === M.BLOOD_AMBER) assert.ok(d < 120);
    }
  }
  const share = (mn) => (cnt.get(mn) || 0) / n;
  for (const mn of [M.ORICHALCUM, M.STAR_IRON, M.GLOAMSTONE, M.BLOOD_AMBER, M.DROWNED_SILVER])
    assert.ok(share(mn) < 0.004, `${MINERALS[mn].name}: ${(share(mn) * 100).toFixed(3)} %`);
  assert.ok(share(M.GLOAMSTONE) > 0, 'gloamstone does occur');
  assert.ok(share(M.GLOAMSTONE) < share(M.IRON_ORE), 'rarer than iron ore');
});

// ---------------------------------------------------------------- outcrops on chunks
function landChunk(rnd, s) {
  const u = unitRnd(rnd);
  shape.heightWater(...u, 1, HW);
  if (HW[1] > HW[0] + 0.5 || HW[0] < 2) return null;
  const r = R + HW[0];
  const o = [u[0] * r - 16 * s, u[1] * r - 16 * s, u[2] * r - 16 * s];
  const res = buildChunk(shape, o[0], o[1], o[2], s, { mask: '' });
  return res ? { res, o } : null;
}
const outcropsOf = (a) => {
  const out = [];
  if (a) for (let k = 0; k < a.length; k += PER) if (a[k + R_KIND] === OUTCROP_KIND) out.push(k);
  return out;
};

test('outcrops: placed deterministically on fine chunks, over their own ore', () => {
  const rnd = lcg(77);
  let chunk = null, recs = null;
  for (let t = 0; t < 80 && !chunk; t++) {
    const c = landChunk(rnd, 1);
    if (!c) continue;
    const a = placeRocks(shape, c.res, ...c.o, 1);
    if (outcropsOf(a).length >= 2) { chunk = c; recs = a; }
  }
  assert.ok(chunk, 'a 32 m chunk with outcrops');
  // the same records again from a fresh build (and a fresh shape: no caches)
  const shape2 = new PlanetShape('Talveno'); shape2.setMap(map);
  const res2 = buildChunk(shape2, ...chunk.o, 1, { mask: '' });
  const again = placeRocks(shape2, res2, ...chunk.o, 1);
  assert.deepEqual(Array.from(again), Array.from(recs), 'deterministic');
  let probed = 0, matched = 0;
  for (const k of outcropsOf(recs)) {
    const mn = recs[k + R_MINERAL], O = OUTCROP[mn];
    assert.ok(O, `an outcrop ore (${mn})`);
    const lay = recs[k + R_LAYER];
    const mode = Math.floor(lay / 20);
    assert.equal(mode, O.mode === 'veined' ? 1 : O.mode === 'crystal' ? 2 : 3, O.name);
    if (O.mode === 'crystal') assert.equal(recs[k + R_SHAPE], SH.CRYSTAL);
    assert.ok(recs[k + R_SIZE] >= O.size[0] - 1e-6 && recs[k + R_SIZE] <= O.size[1] + 1e-6);
    assert.ok(recs[k + R_CLASS] === 1 || recs[k + R_CLASS] === 2);
    const x = chunk.o[0] + recs[k + R_X], y = chunk.o[1] + recs[k + R_Y], z = chunk.o[2] + recs[k + R_Z];
    const l = Math.hypot(x, y, z), u = [x / l, y / l, z / l];
    if (mn === M.STAR_IRON && ringfallAt(craterSeed('Talveno'), ...u)) continue;   // a crater's lump
    probed++;
    if ([0.9, 2.5, 6, 14, 1.2, 3.5, 8, 18, 30].some((d) => mineralAt(shape, u[0] * (l - d), u[1] * (l - d), u[2] * (l - d)) === mn)) matched++;
  }
  assert.ok(matched >= Math.ceil(probed * 0.8), `its ore lies under it (${matched}/${probed})`);
  // none on coarse chunks (far away)
  for (let t = 0; t < 10; t++) {
    const c = landChunk(rnd, 8);
    if (c) assert.equal(outcropsOf(placeRocks(shape, c.res, ...c.o, 8)).length, 0);
  }
});
