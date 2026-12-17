// Tests for the dry-land, ice and hot-ground landforms (src/engine/landforms/drylands.js
// and its dry-*.js / ice-*.js helpers). Pure math on a small synthetic map: no three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid } from '../src/engine/tectonics.js';
import {
  drylandsAndIce, CL, DRY_OUT, ICE_OUT, HOT_OUT,
  aridity, desertMask, duneZone, duneKinds, badlandMask, barchan,
  sheetMask, valleyMask, capMask, permafrostMask, heatMask,
} from '../src/engine/landforms/drylands.js';

const R = 3390000;
const SAND = 2, GRAVEL = 3, CLAY = 4, ICE = 17, SOIL = 1, SALT = 21;
const GRID = buildGrid(8);

// a map with every field the same everywhere
function makeMap(f = {}) {
  const n = GRID.n, fill = (v) => new Float32Array(n).fill(v);
  return {
    ...GRID, height: fill(f.height ?? 300), mount: fill(f.mount ?? 0), glacier: fill(f.glacier ?? 0), glac: fill(f.glac ?? 0),
    monsoon: fill(f.monsoon ?? 0), volc: fill(f.volc ?? 0), tidal: fill(f.tidal ?? 1), quake: fill(f.quake ?? 0),
    ocean: new Uint8Array(n), lake: fill(-1e9),
  };
}
// a climate: mean T at sea level tSea (C) and moisture m everywhere
const makeShape = (tSea, m, seed = 'dry-test') => ({ seed, temperature: (y, h) => tSea - 0.0051 * Math.max(0, h), moisture: () => m });
function makeCtx(shape, map, dir, o = {}) {
  return {
    shape, map, node: 0, x: dir[0], y: dir[1], z: dir[2], minWave: o.minWave ?? 2, base: o.base ?? 300, mnt: o.mnt ?? 0,
    glac: 0, layered: o.layered ?? 0, chan: o.chan ?? 0, floorLev: o.floorLev ?? -1e9,
    riv: { bd: 1e9, hw: 0, w: -1e9, depth: 0, edge: 0, ...(o.riv || {}) },
    h: o.h ?? 300, wl: o.wl ?? 0, cover: -1, rock: -1, rockDepth: 0,
  };
}
const dirAt = (lat, lon) => {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
  return [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)];
};
// a point d metres east and n metres north of dir
function offset(dir, de, dn) {
  const [x, y, z] = dir; const l = Math.hypot(x, z);
  const e = [-z / l, 0, x / l], nn = [e[1] * z - e[2] * y, e[2] * x - e[0] * z, e[0] * y - e[1] * x];
  const p = [x + (de * e[0] + dn * nn[0]) / R, y + (de * e[1] + dn * nn[1]) / R, z + (de * e[2] + dn * nn[2]) / R];
  const pl = Math.hypot(...p); return [p[0] / pl, p[1] / pl, p[2] / pl];
}
// many directions spread over a region (deterministic)
function region(lat0, lat1, count, seed = 1) {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const out = [];
  for (let i = 0; i < count; i++) out.push(dirAt(lat0 + (lat1 - lat0) * rnd(), 360 * rnd() - 180));
  return out;
}
function run(shape, map, dir, o) { const c = makeCtx(shape, map, dir, o); drylandsAndIce(c); return c; }

const HOT_DRY = makeShape(30, 0.08), WET = makeShape(26, 0.85), COLD = makeShape(-26, 0.5), TEMPERATE = makeShape(14, 0.6);
const PLAIN = makeMap();

test('masks are 0 outside their conditions', () => {
  assert.equal(aridity(0.6), 0);
  assert.equal(aridity(0.1, 1) > 0.05, true);
  assert.ok(aridity(0.1, 1) < aridity(0.1, 0)); // monsoons wet the land
  assert.equal(desertMask(1, -5), 0);            // cold is no hot desert
  assert.equal(desertMask(0, 30), 0);            // wet is no desert
  assert.equal(duneZone(1, 0.6, 300, 0), 0);     // mountains
  assert.equal(duneZone(1, 0, 5, 0), 0);         // the shore (coast.js has its own dunes)
  assert.equal(duneZone(0.2, 0, 300, 0), 0);     // not dry enough
  assert.ok(duneZone(1, 0, 300, 0) > 0.99);
  const W = duneKinds(1, 0.05, 0.1);
  assert.equal(W.erg, 0); assert.equal(W.lin, 0); assert.equal(W.star, 0); // little sand: no sand sea
  assert.equal(duneKinds(1, 0.9, 0.1).star, 0);  // one steady wind: no star dunes
  assert.ok(duneKinds(1, 0.9, 0.95).star > 0.99);
  assert.equal(badlandMask(0.8, 20, 1, 0, 1), 0); // wet
  assert.equal(badlandMask(0.2, 20, 0, 0, 1), 0); // no soft layered rock
  assert.equal(sheetMask(10, 0.5, 300), 0);       // hot lowland
  assert.equal(sheetMask(-30, 0.05, 300), 0);     // too dry to build ice
  assert.equal(sheetMask(-30, 0.5, -500), 0);     // the sea floor
  assert.ok(sheetMask(-30, 0.5, 300) > 0.99);
  assert.equal(valleyMask(1, 20, 10, 0.5), 0);    // a warm valley under warm peaks
  assert.equal(valleyMask(0, -10, -20, 0.5), 0);  // no glacial valley
  assert.equal(capMask(5, 0.5, 1000), 0);
  assert.equal(capMask(-20, 0.5, 50), 0);         // flat ground: not a summit
  assert.equal(permafrostMask(5, 0, 0), 0);
  assert.equal(permafrostMask(-10, 1, 0), 0);     // under the ice: no polygons
  assert.equal(heatMask(0, 1), 0);
  assert.ok(heatMask(0.9, 1) > 0.99 && heatMask(0, 9) > 0.99);
  // a barchan has a gentle stoss side and a steep slip face, and nothing beyond its horns
  assert.equal(barchan(0, 120, 100), 0);
  assert.ok(barchan(-20, 0, 100) > barchan(-60, 0, 100));
  assert.equal(barchan(60, 0, 100), 0); // well below the slip face
});

test('hot dry plains grow sand dunes, covered in SAND; wet and cold places grow none', () => {
  let dunes = 0, tall = 0;
  for (const d of region(-30, 30, 3000, 7)) {
    const c = run(HOT_DRY, PLAIN, d);
    assert.ok(Number.isFinite(c.h) && Number.isFinite(c.wl));
    if (DRY_OUT.dune > 1) { dunes++; assert.equal(c.cover, SAND, 'dunes are sand'); }
    if (DRY_OUT.dune > 20) tall++;
    if (DRY_OUT.erg > 0.35) assert.equal(c.cover, SAND, 'sand seas are sand');
    if (DRY_OUT.pave > 0.4 && DRY_OUT.dune < 0.8 && DRY_OUT.erg <= 0.35) assert.equal(c.cover, GRAVEL, 'desert pavement is gravel');
    assert.ok(DRY_OUT.dune <= 160, `dunes stay under 160 m (${DRY_OUT.dune})`);
  }
  assert.ok(dunes > 100, `dunes found (${dunes})`);
  assert.ok(tall > 10, `some big dunes (${tall})`);
  for (const [shape, name] of [[WET, 'wet'], [COLD, 'cold'], [TEMPERATE, 'temperate']]) {
    for (const d of region(-50, 50, 800, 3)) {
      const c = run(shape, PLAIN, d);
      assert.equal(DRY_OUT.dune, 0, `no dunes where ${name}`);
      assert.equal(DRY_OUT.erg, 0);
      assert.notEqual(c.cover, SAND);
    }
  }
});

test('cold land grows glacier ICE; hot lowlands never do', () => {
  let ice = 0;
  for (const d of region(60, 85, 400, 5)) {
    const c = run(COLD, PLAIN, d, { minWave: 8 });
    if (ICE_OUT.thick > 0.7) {
      ice++;
      assert.equal(c.cover, ICE);
      assert.ok(c.h >= 300 + 0.7 && c.h <= 300 + 1300, `ice thickness ${c.h - 300}`);
      if (ICE_OUT.thick > 1.5) { assert.equal(c.rock, ICE); assert.ok(c.rockDepth > 1); }
    }
  }
  assert.ok(ice > 300, `ice sheet (${ice} of 400)`);
  // a valley glacier: a cold glacial valley under high peaks, in a mild-latitude climate
  const ALPS = makeMap({ glacier: 1, glac: 1 }), c = run(makeShape(2, 0.5), ALPS, dirAt(45, 10), { base: 600, h: 600, mnt: 0.8 });
  assert.ok(ICE_OUT.valley > 0.5 && ICE_OUT.thick > 20, `valley glacier ${ICE_OUT.valley} ${ICE_OUT.thick}`);
  assert.equal(c.cover, ICE);
  for (const d of region(-30, 30, 500, 9)) {
    const h = run(makeShape(28, 0.5), makeMap({ glacier: 0 }), d, { base: 100, h: 120 });
    assert.equal(ICE_OUT.thick, 0, 'no glaciers in hot lowlands');
    assert.notEqual(h.cover, ICE);
  }
});

test('wadis: small rivers in dry land keep their channel but lose their water; big rivers keep running', () => {
  const d = dirAt(20, 30);
  // a small river (half width 6 m: ~21 m3/s); the point is in the channel, 1.5 m below the water
  const o = { chan: 0.9, floorLev: 300, h: 298.5, wl: 300, base: 300, riv: { bd: 2, hw: 6, w: 300, depth: 2, edge: 60 } };
  const c = run(HOT_DRY, PLAIN, d, o);
  assert.ok(DRY_OUT.wadi > 0.9);
  assert.ok(c.wl < c.h, `dry bed: water ${c.wl} under ground ${c.h}`);
  assert.equal(c.h, 298.5, 'the channel is kept');
  assert.equal(c.cover, GRAVEL);
  // a big river (half width 60 m: ~2100 m3/s) runs on through the desert
  const big = run(HOT_DRY, PLAIN, d, { ...o, riv: { bd: 20, hw: 60, w: 300, depth: 6, edge: 250 } });
  assert.equal(big.wl, 300);
  // in a wet climate the small river keeps its water
  const wet = run(WET, PLAIN, d, o);
  assert.equal(wet.wl, 300);
});

test('salt flats: a lake in a dry basin dries to a dead-flat salt crust', () => {
  const o = { floorLev: 200, wl: 200, base: 180, h: 180 };
  const pts = region(15, 25, 40, 11);
  const hs = [];
  for (const d of pts) {
    const c = run(HOT_DRY, PLAIN, d, o);
    assert.ok(DRY_OUT.playa > 0.9);
    assert.ok(c.wl < c.h, 'no standing water');
    assert.equal(c.cover, SALT);
    hs.push(c.h);
  }
  assert.ok(Math.max(...hs) - Math.min(...hs) < 1e-9, 'dead flat');
  const wet = run(WET, PLAIN, pts[0], o);
  assert.equal(wet.wl, 200, 'a lake in a wet place stays');
  assert.equal(DRY_OUT.playa, 0);
});

test('hot ground: hot springs, geysers and fumaroles appear where the map is hot, never where it is not', () => {
  const HOTMAP = makeMap({ volc: 0.9, tidal: 6 }), COOLMAP = makeMap({ volc: 0, tidal: 1 });
  const kinds = [0, 0, 0];
  for (const d of region(-40, 40, 40000, 13)) {
    const c = run(TEMPERATE, HOTMAP, d, { minWave: 2 });
    if (HOT_OUT.kind >= 0) {
      kinds[HOT_OUT.kind]++;
      assert.ok(Number.isFinite(c.h) && Number.isFinite(c.wl));
    }
    run(TEMPERATE, COOLMAP, d, { minWave: 2 });
    assert.equal(HOT_OUT.kind, -1);
  }
  assert.ok(kinds[0] > 0 && kinds[1] > 0 && kinds[2] > 0, `hot springs, geysers, fumaroles found: ${kinds}`);
});

test('oases: pools and soil in deserts on fault lines', () => {
  const FAULT = makeMap({ quake: 0.6 });
  let pool = 0, soil = 0;
  for (const d of region(-25, 25, 20000, 17)) {
    const c = run(HOT_DRY, FAULT, d, { minWave: 4 });
    if (DRY_OUT.oasis > 0.4) { if (c.cover === SOIL) soil++; if (c.wl > c.h) pool++; }
  }
  for (const d of region(-25, 25, 3000, 18)) { run(HOT_DRY, PLAIN, d, { minWave: 4 }); assert.equal(DRY_OUT.oasis, 0, 'no fault, no basin: no oasis'); }
  assert.ok(soil > 0 && pool > 0, `oases found (soil ${soil}, water ${pool})`);
});

test('never raises the ground in a river channel or under a lake (outside glaciers)', () => {
  const shapes = [HOT_DRY, WET, TEMPERATE, makeShape(8, 0.3), makeShape(-4, 0.4)];
  const maps = [PLAIN, makeMap({ volc: 0.9, tidal: 6 }), makeMap({ glacier: 0.12, glac: 0.4 }), makeMap({ quake: 0.6 })];
  for (const shape of shapes) for (const map of maps) for (const d of region(-70, 70, 150, 19)) {
    const inChan = run(shape, map, d, { chan: 0.8, h: 297, wl: 300, floorLev: 300, layered: 0.6, riv: { bd: 3, hw: 8, w: 300, depth: 3, edge: 70 } });
    if (ICE_OUT.thick <= 0.7) assert.ok(inChan.h <= 297, `raised in a channel: ${inChan.h}`);
    const lake = run(shape, map, d, { h: 280, wl: 300, floorLev: 300, base: 280 });
    if (ICE_OUT.thick <= 0.7 && !(DRY_OUT.playa > 0)) assert.ok(lake.h <= 280, `raised under a lake: ${lake.h}`);
  }
});

test('finite, deterministic, and continuous along 32 m steps', () => {
  const cases = [
    [HOT_DRY, PLAIN, { layered: 0 }], [makeShape(22, 0.3), PLAIN, { layered: 0.8 }], // dunes; badlands
    [COLD, PLAIN, {}], [makeShape(-6, 0.5), makeMap({ glacier: 0.3, glac: 0.5 }), {}], // ice sheet; tundra, moraines, erratics
    [TEMPERATE, makeMap({ volc: 0.9, tidal: 6 }), {}], [HOT_DRY, makeMap({ quake: 0.6 }), {}], // hot ground; oases
  ];
  for (const [shape, map, o] of cases) for (const d0 of region(-75, 75, 25, 23)) {
    let prev = null;
    // 32 m apart, and 64 sub-steps of 0.5 m between each pair: no jumps
    for (let s = 0; s < 4 * 64; s++) {
      const d = offset(d0, s * 0.5, s * 0.13);
      const a = run(shape, map, d, { ...o, minWave: 8 });
      const ha = a.h, wa = a.wl, ca = a.cover;
      const b = run(shape, map, d, { ...o, minWave: 8 });
      assert.ok(Number.isFinite(ha) && Number.isFinite(wa));
      assert.equal(b.h, ha); assert.equal(b.wl, wa); assert.equal(b.cover, ca); // deterministic
      if (prev !== null) assert.ok(Math.abs(ha - prev) < 3, `jump of ${ha - prev} m in 0.5 m`);
      prev = ha;
    }
  }
});
