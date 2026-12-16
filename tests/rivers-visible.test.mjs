// RIVERS: rivers show at every distance, and the new river landforms (deltas,
// estuaries, alluvial fans, oxbow lakes, braided reaches) appear on the real
// map. Builds the default world map (~15 s; pure, no browser, no three.js).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { PlanetShape, R, RLAST, RIVER_KIND } from '../src/engine/planet.js';
import { buildWorldMap, DS, FS, sampleMapCubic } from '../src/engine/tectonics.js';
import { iceSheetAt } from '../src/engine/landforms/ice-glacier.js';
import { channelWidth } from '../src/engine/rivers.js';
import { traceRiver, flowAt, ribbonGeometry, deltaRibbons, segmentsByTile, riverSpawn } from '../src/engine/riverribbons.js';

const SEED = 'Talveno';
let map, shape;
const out = [0, 0];
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

// river stretches on land that end on land (not in the sea or a lake)
let stretches;
before(() => {
  shape = new PlanetShape(SEED);
  map = buildWorldMap(SEED, R, (x, y, z) => shape.moisture(x, y, z), 256);
  shape.setMap(map);
  stretches = [];
  for (let A = 0; A < map.n; A++) {
    const B = map.rec[A];
    if (B < 0 || map.ocean[A] || map.ocean[B] || map.flow[A] < 25 || map.lake[A] > -1e8 || map.lake[B] > -1e8 || map.spring[A]) continue;
    stretches.push(A);
  }
});

// points on the real (meandering) centrelines, with the across direction
function centrePoints(nRivers, step, seed) {
  const rnd = lcg(seed), pts = [];
  for (let k = 0; k < nRivers; k++) {
    const A = stretches[Math.floor(rnd() * stretches.length)];
    const tr = traceRiver(shape, map, A, step);
    for (let j = 2; j < tr.n - 2; j += 7) {
      const P = tr.pts, x = P[j * 4], y = P[j * 4 + 1], z = P[j * 4 + 2], t = P[j * 4 + 3];
      // the ice sheets bury the map's streams (landforms/ice-glacier.js); the ribbons skip them too
      if (iceSheetAt(shape, x, y, z, sampleMapCubic(map, map.height, x, y, z)) > 0) continue;
      const ax = P[j * 4 + 4] - P[j * 4 - 4], ay = P[j * 4 + 5] - P[j * 4 - 3], az = P[j * 4 + 6] - P[j * 4 - 2];
      const c = unit(y * az - z * ay, z * ax - x * az, x * ay - y * ax);
      pts.push({ A, t, x, y, z, c, hw: 0.5 * channelWidth(flowAt(map, A, t)) });
    }
  }
  return pts;
}
const offset = (p, m) => unit(p.x + p.c[0] * m / R, p.y + p.c[1] * m / R, p.z + p.c[2] * m / R);

test('rivers: the centreline holds water at coarse chunk detail (minWave 64 and 256)', () => {
  const pts = centrePoints(100, 60, 1);
  for (const mw of [1, 64, 256]) {
    let tot = 0, wet = 0;
    for (const p of pts) {
      if (p.hw / mw < 0.2) continue;   // a river this narrow is drawn by the ribbons at that distance
      shape.heightWater(p.x, p.y, p.z, mw, out);
      assert.ok(Number.isFinite(out[0]) && Number.isFinite(out[1]));
      tot++; if (out[1] > out[0] + 0.05) wet++;
    }
    assert.ok(tot > (mw === 256 ? 100 : 1000), `minWave ${mw}: only ${tot} samples`);
    assert.ok(wet / tot > 0.98, `minWave ${mw}: ${wet}/${tot} centreline points wet`);
  }
});

test('rivers: banks stay dry and river water is held by its banks', () => {
  const pts = centrePoints(80, 100, 2);
  let spread = 0, n = 0, spill = 0, nw = 0;
  for (const p of pts) {
    for (const fac of [0, 3, 10, 30]) for (const sg of [-1, 1]) {
      const [x, y, z] = offset(p, sg * (p.hw * fac + (fac ? 100 : 0)));
      shape.heightWater(x, y, z, 1, out);
      const fineWet = out[1] > out[0] + 0.05;
      if (fineWet && (RLAST.kind === RIVER_KIND.CHANNEL || RLAST.kind === RIVER_KIND.BRAID)) {
        // walking on outwards, the first dry ground stands at least as high as the water
        const w = out[1];
        nw++;
        for (let m = 5; m < 1500; m += 5) {
          shape.heightWater(...offset(p, sg * (p.hw * fac + (fac ? 100 : 0) + m)), 1, out);
          if (out[1] > out[0] + 0.05) continue;
          if (out[0] < w - 0.5) spill++;
          break;
        }
      }
      if (!fac) continue;
      for (const mw of [64, 256]) {
        shape.heightWater(x, y, z, mw, out);
        n++;
        if (!fineWet && out[1] > out[0] + 0.05 && RLAST.kind === RIVER_KIND.CHANNEL) spread++;
      }
    }
  }
  assert.ok(n > 5000 && nw > 500, `${n} bank points, ${nw} wet points`);
  assert.ok(spread / n < 0.005, `coarse detail spills the river onto dry banks at ${spread}/${n} points`);
  assert.ok(spill / nw < 0.01, `water above its bank at ${spill}/${nw} points`);
});

test('rivers: more deltas than before (26), estuaries, alluvial fans', () => {
  const nd = map.deltas.length / DS, ne = map.estu.reduce((s, v) => s + (v > 0 ? 1 : 0), 0), nf = map.fans.length / FS;
  assert.ok(nd >= 60, `deltas ${nd}`);
  assert.ok(ne >= 100, `estuaries ${ne}`);
  assert.ok(nf >= 10, `alluvial fans ${nf}`);
  for (const v of map.deltas) assert.ok(Number.isFinite(v));
  for (const v of map.fans) assert.ok(Number.isFinite(v));
});

test('rivers: fans, oxbow lakes, braided reaches and delta channels appear, with finite heights', () => {
  const seen = new Map();
  const note = (x, y, z, mw) => {
    shape.heightWater(x, y, z, mw, out);
    assert.ok(Number.isFinite(out[0]) && Number.isFinite(out[1]));
    if (!seen.has(RLAST.kind)) seen.set(RLAST.kind, [out[0], out[1]]);
  };
  // around the rivers
  const rnd = lcg(3);
  for (const p of centrePoints(150, 100, 3)) {
    const [x, y, z] = offset(p, (rnd() * 2 - 1) * (p.hw * 12 + 400));
    note(x, y, z, 1);
  }
  // down the fans and the deltas
  for (let k = 0; k < map.fans.length / FS; k++) {
    const o = k * FS, F = map.fans;
    for (const f of [0.2, 0.4, 0.6]) note(...unit(F[o] + F[o + 3] * F[o + 6] * f / R, F[o + 1] + F[o + 4] * F[o + 6] * f / R, F[o + 2] + F[o + 5] * F[o + 6] * f / R), 1);
  }
  for (let k = 0; k < map.deltas.length / DS; k++) {
    const o = k * DS, D = map.deltas;
    for (let s = 0; s < 40; s++) {
      const f = 0.1 + 0.8 * rnd(), a = (rnd() * 2 - 1) * D[o + 7] / 2;
      const along = D[o + 6] * f * Math.cos(a) / R, across = D[o + 6] * f * Math.sin(a) / R;
      const sx = D[o + 1] * D[o + 5] - D[o + 2] * D[o + 4], sy = D[o + 2] * D[o + 3] - D[o] * D[o + 5], sz = D[o] * D[o + 4] - D[o + 1] * D[o + 3];
      note(...unit(D[o] + D[o + 3] * along + sx * across, D[o + 1] + D[o + 4] * along + sy * across, D[o + 2] + D[o + 5] * along + sz * across), 1);
    }
  }
  for (const k of ['FAN', 'OXBOW', 'BRAID', 'DELTA', 'CHANNEL']) assert.ok(seen.has(RIVER_KIND[k]), `no ${k} found`);
});

test('rivers: deterministic (a second shape gives the same ground, water and traces)', () => {
  const s2 = new PlanetShape(SEED); s2.setMap(map);
  const rnd = lcg(4), o2 = [0, 0];
  for (const p of centrePoints(20, 100, 5)) {
    const [x, y, z] = offset(p, (rnd() * 2 - 1) * 800);
    for (const mw of [1, 256]) {
      shape.heightWater(x, y, z, mw, out); s2.heightWater(x, y, z, mw, o2);
      assert.equal(out[0], o2[0]); assert.equal(out[1], o2[1]);
    }
  }
  const A = stretches[123];
  const a = traceRiver(shape, map, A, 80), b = traceRiver(s2, map, A, 80);
  assert.equal(a.n, b.n);
  assert.deepEqual(Array.from(a.pts.subarray(0, a.n * 4)), Array.from(b.pts.subarray(0, b.n * 4)));
});

test('rivers: far-field ribbons are finite and sit at the water level', () => {
  const tiles = segmentsByTile(map, 32, 300);
  let total = 0;
  for (const segs of [...tiles.values()].slice(0, 6)) {
    const g = ribbonGeometry(shape, map, segs, 150, [0, 0, 0]);
    for (const v of g.pos) assert.ok(Number.isFinite(v));
    for (const v of g.riv) assert.ok(Number.isFinite(v));
    for (const i of g.idx) assert.ok(i < g.pos.length / 3);
    for (let k = 0; k < g.pos.length; k += 3) {
      const r = Math.hypot(g.pos[k], g.pos[k + 1], g.pos[k + 2]) - R;
      assert.ok(r > -2000 && r < 12000, `ribbon at ${r} m`);
    }
    total += g.idx.length / 3;
  }
  assert.ok(total > 1000, `${total} triangles`);
  const pos = [], side = [], riv = [], nrm = [], idx = [];
  deltaRibbons(shape, map, 0, 300, [0, 0, 0], pos, side, riv, nrm, idx);
  assert.ok(idx.length > 0 && pos.every(Number.isFinite));
});

test('rivers: the default start is on a dry river bank', () => {
  const s = riverSpawn(shape, map, 28, -16);
  assert.ok(s, 'no river near the default start');
  const d = Math.PI / 180, x = Math.cos(s.lat * d) * Math.cos(s.lon * d), y = Math.sin(s.lat * d), z = Math.cos(s.lat * d) * Math.sin(s.lon * d);
  shape.heightWater(x, y, z, 1, out);
  assert.ok(out[0] > out[1] + 0.5, 'standing in water');
  assert.ok(s.dist <= 200 && Number.isFinite(s.yaw));
  // water within a few hundred metres, the way it faces
  let wet = false;
  const N = unit(-x * y, 1 - y * y, -z * y), E = unit(N[1] * z - N[2] * y, N[2] * x - N[0] * z, N[0] * y - N[1] * x);
  const fx = N[0] * Math.cos(s.yaw * d) + E[0] * Math.sin(s.yaw * d), fy = N[1] * Math.cos(s.yaw * d) + E[1] * Math.sin(s.yaw * d), fz = N[2] * Math.cos(s.yaw * d) + E[2] * Math.sin(s.yaw * d);
  for (let m = 10; m < 400 && !wet; m += 5) {
    shape.heightWater(...unit(x + fx * m / R, y + fy * m / R, z + fz * m / R), 1, out);
    if (out[1] > out[0]) wet = true;
  }
  assert.ok(wet, 'no water in front of the start');
});
