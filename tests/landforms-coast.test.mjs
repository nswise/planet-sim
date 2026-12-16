// Coastal landforms (landforms/coast.js): sea cliffs, stacks, bays and headlands,
// beaches, spits, barrier islands and lagoons, reefs and atolls, mudflats.
// Pure: no browser, no three.js. Runs coast() on a small (N = 48) world map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorldMap, sampleMapCubic, LAST } from '../src/engine/tectonics.js';
import { PlanetShape, R } from '../src/engine/planet.js';
import { makeLandformCtx } from '../src/engine/landforms/index.js';
import { coast, COAST_LAST, makeCoastFields, sampleCoastFields, atollOf, tropics } from '../src/engine/landforms/coast.js';

const SAND = 2;
const shape = new PlanetShape('Talveno');
const map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 48);
shape.setMap(map);

const MASKS = ['zone', 'cliff', 'beach', 'island', 'lagoon', 'spit', 'mud', 'stack', 'reef', 'atoll', 'bay', 'head'];
const c = makeLandformCtx();
// a column as planet.js hands it over: the drawn shore lies at map height -15
// (hills lift it), so the ground before the coast is the map height + 15
function setCtx(x, y, z, mw) {
  c.shape = shape; c.map = map; c.x = x; c.y = y; c.z = z; c.minWave = mw;
  const b = sampleMapCubic(map, map.height, x, y, z);
  c.node = LAST.node; c.base = b; c.h = b + 15; c.wl = 0; c.chan = 0;
  c.riv.bd = 1e9; c.riv.hw = 0; c.riv.w = -1e9; c.riv.depth = 0; c.riv.edge = 0;
  c.mnt = 0; c.glac = 0; c.layered = 0; c.floorLev = -1e9; c.cover = -1; c.rock = -1; c.rockDepth = 0;
  return c;
}
function run(x, y, z, mw, edit) {
  setCtx(x, y, z, mw);
  if (edit) edit(c);
  const h0 = c.h;
  coast(c);
  return { b: c.base, h0, h: c.h, wl: c.wl, cover: c.cover, rock: c.rock, L: { ...COAST_LAST } };
}
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function randDir(rnd) { const y = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; }
const lat = (p) => Math.asin(Math.abs(p[1])) * 57.29578;
const move = (p, t, d) => { const q = [p[0] + t[0] * d / R, p[1] + t[1] * d / R, p[2] + t[2] * d / R], n = Math.hypot(q[0], q[1], q[2]); return [q[0] / n, q[1] / n, q[2] / n]; };
function tangent(p, rnd) { // a random unit direction along the ground at p
  const a = randDir(rnd), d = a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
  const t = [a[0] - d * p[0], a[1] - d * p[1], a[2] - d * p[2]], n = Math.hypot(t[0], t[1], t[2]);
  return [t[0] / n, t[1] / n, t[2] / n];
}

// one scan of the sphere, shared by the tests
const SCAN = [];
{
  const rnd = lcg(99);
  for (let i = 0; i < 150000; i++) {
    const p = randDir(rnd), o = run(p[0], p[1], p[2], 8);
    o.p = p; SCAN.push(o);
  }
}
const any = (o) => MASKS.some((k) => o.L[k] > 0);

test('coast: masks are 0 and the ground untouched inland far from the sea and in the deep ocean', () => {
  let inland = 0, deep = 0, deepTrop = 0;
  for (const o of SCAN) {
    if (o.b > 900) {
      inland++;
      assert.ok(!any(o), `inland mask at base ${o.b}`);
      assert.equal(o.h, o.h0); assert.equal(o.cover, -1); assert.equal(o.rock, -1);
    } else if (o.b < -1600) {
      if (lat(o.p) > 31) {
        deep++;
        assert.ok(!any(o), `deep-ocean mask at base ${o.b}`);
        assert.equal(o.h, o.h0); assert.equal(o.cover, -1);
      } else {
        deepTrop++;
        for (const k of MASKS) if (k !== 'atoll' && k !== 'reef') assert.equal(o.L[k], 0, `${k} in the deep tropical ocean`);
        if (o.L.atoll === 0 && o.L.reef === 0) assert.equal(o.h, o.h0);
      }
    }
  }
  assert.ok(inland > 1000 && deep > 1000 && deepTrop > 1000, `${inland} ${deep} ${deepTrop}`);
});

test('coast: the features all turn up somewhere on the map', () => {
  const n = {};
  for (const o of SCAN) for (const k of MASKS) if (o.L[k] > 0.5) n[k] = (n[k] || 0) + 1;
  for (const k of ['cliff', 'beach', 'island', 'lagoon', 'mud', 'reef', 'atoll', 'bay', 'head']) assert.ok(n[k] > 0, `no ${k}: ${JSON.stringify(n)}`);
});

test('coast: atolls only in the tropics, on sunken volcanoes', () => {
  let n = 0;
  for (const o of SCAN) if (o.L.atoll > 0) { n++; assert.ok(lat(o.p) < 30, `atoll at ${lat(o.p).toFixed(1)} deg`); }
  assert.ok(n > 0, 'no atolls found');
  assert.equal(tropics(10), 1); assert.equal(tropics(31), 0);
  // a seamount (summit 400 m under the sea) at 10 deg and at 45 deg
  const V = new Float32Array(16 * 6), A = { r: 0, w: 0, lag: 0, sd: 0 };
  const put = (k, la, base, H) => { const o = k * 16, r = la / 57.29578; V[o] = Math.cos(r); V[o + 1] = Math.sin(r); V[o + 3] = base; V[o + 4] = H; V[o + 5] = 20000; };
  let warm = 0;
  for (let k = 0; k < 6; k++) {
    put(k, 10, -1200, 800); warm += atollOf(V, k * 16, k, 4, A) > 0 ? 1 : 0;
    if (atollOf(V, k * 16, k, 4, A) > 0) assert.ok(A.r >= 3000 && A.w > 0 && A.lag < 0);
    put(k, 45, -1200, 800); assert.equal(atollOf(V, k * 16, k, 4, A), 0, 'atoll at 45 deg');
    put(k, -38, -1200, 800); assert.equal(atollOf(V, k * 16, k, 4, A), 0, 'atoll at -38 deg');
    put(k, 10, -4000, 800); assert.equal(atollOf(V, k * 16, k, 4, A), 0, 'atoll on a deep seamount');
    put(k, 10, 0, 1500); assert.equal(atollOf(V, k * 16, k, 4, A), 0, 'atoll on a high island');
  }
  assert.ok(warm >= 3, `only ${warm} of 6 warm seamounts made atolls`);
});

test('coast: barrier islands rise above the sea and the lagoon behind them is below it', () => {
  const F = makeCoastFields();
  let islands = 0, sections = 0;
  for (const o of SCAN) {
    if (o.L.island > 0.5) { islands++; assert.ok(o.h > 0, `island at ${o.h}`); }
    if (o.L.lagoon > 0.5) assert.ok(o.h < 0, `lagoon at ${o.h}`);
    if (o.L.island <= 0.5) continue;
    // walk inland (up the map's slope): island, then lagoon water, then the mainland
    setCtx(o.p[0], o.p[1], o.p[2], 8); sampleCoastFields(c, F);
    const up = [F.lx, F.ly, F.lz];
    let state = 0;
    for (let d = 0; d <= 9000 && state < 2; d += 100) {
      const q = move(o.p, up, d), r = run(q[0], q[1], q[2], 8);
      if (state === 0 && r.h < 0 && r.L.lagoon > 0.5) state = 1;
      else if (state === 1 && r.h > 0 && r.L.island === 0) state = 2;
    }
    assert.ok(state >= 1, 'no lagoon behind the barrier island');
    sections++;
  }
  assert.ok(islands > 0 && sections > 0, 'no barrier islands found');
});

test('coast: beaches are sand', () => {
  let n = 0;
  for (const o of SCAN) {
    const L = o.L;
    if (L.beach > 0.5 && L.zone > 0.5 && o.h > -1 && o.h < 2.5 && L.mud < 0.3 && L.reef === 0 && L.lagoon === 0 && L.atoll === 0) {
      n++; assert.equal(o.cover, SAND, `beach cover ${o.cover} at h ${o.h}`);
    }
  }
  assert.ok(n > 20, `only ${n} beach samples`);
});

test('coast: finite, deterministic, continuous (32 m apart)', () => {
  const rnd = lcg(7);
  const pts = SCAN.filter((o) => o.L.zone > 0.05 || o.L.reef > 0 || o.L.atoll > 0).slice(0, 1500);
  assert.ok(pts.length > 500);
  let big = 0;
  for (const o of pts) {
    for (const mw of [1, 30, 1500]) {
      const a = run(o.p[0], o.p[1], o.p[2], mw);
      assert.ok(Number.isFinite(a.h), 'non-finite height');
      run(o.p[0] * 0.6, o.p[1], o.p[2] * 1.2, mw); // something else in between
      const b = run(o.p[0], o.p[1], o.p[2], mw);
      assert.equal(a.h, b.h); assert.equal(a.cover, b.cover); assert.equal(a.rock, b.rock);
      // a neighbour 32 m away: where the height differs, halve the step
      // until it is 2 mm; a real jump stays, a steep face shrinks away
      const t = tangent(o.p, rnd);
      let lo = 0, hi = 32, ha = a.h, hb = run(...move(o.p, t, 32), mw).h;
      assert.ok(Number.isFinite(hb));
      if (Math.abs(hb - ha) < 0.3) continue;
      big++;
      while (hi - lo > 0.002) {
        const m = 0.5 * (lo + hi), hm = run(...move(o.p, t, m), mw).h;
        if (Math.abs(hm - ha) > Math.abs(hb - hm)) { hi = m; hb = hm; } else { lo = m; ha = hm; }
      }
      assert.ok(Math.abs(hb - ha) < 0.15, `jump of ${(hb - ha).toFixed(2)} m at minWave ${mw}`);
    }
  }
  assert.ok(big > 50, `only ${big} steep places probed`);
});

test('coast: river mouths and water above the sea are left alone', () => {
  let n = 0;
  for (const o of SCAN) {
    if (!(o.L.zone > 0.3 && Math.abs(o.h - o.h0) > 0.5)) continue;
    n++;
    const p = o.p;
    const ch = run(p[0], p[1], p[2], 8, (k) => { k.chan = 1; });
    assert.equal(ch.h, ch.h0); assert.equal(ch.cover, -1); assert.equal(ch.rock, -1);
    const mouth = run(p[0], p[1], p[2], 8, (k) => { k.riv.bd = 60; k.riv.hw = 40; k.riv.edge = 40; });
    assert.equal(mouth.h, mouth.h0); assert.equal(mouth.cover, -1);
    const lake = run(p[0], p[1], p[2], 8, (k) => { k.h = Math.max(k.h, 2); k.wl = k.h + 5; }); // a lake or river above the sea
    assert.equal(lake.h, lake.h0);
    if (n > 400) break;
  }
  assert.ok(n > 100, `only ${n} reshaped columns`);
});

test('coast: through heightWater the planet stays finite and repeatable', () => {
  const out = [0, 0];
  let n = 0;
  for (const o of SCAN) {
    if (!(o.L.zone > 0.3)) continue;
    shape.heightWater(o.p[0], o.p[1], o.p[2], 8, out);
    const h = out[0], w = out[1];
    assert.ok(Number.isFinite(h) && Number.isFinite(w));
    shape.heightWater(o.p[0], o.p[1], o.p[2], 8, out);
    assert.equal(out[0], h); assert.equal(out[1], w);
    if (++n > 500) break;
  }
  assert.ok(n > 100);
});
