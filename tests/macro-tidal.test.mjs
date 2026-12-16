// Tidal heating, quake statistics and the river cross-section (pure; no browser, no three.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tidalHeatAt, tidalField, nodeAreaWeights, weakBoundary, tidalActivity, tidalMaxMagnitude,
  sampleGR, rateAbove, poissonCount,
} from '../src/engine/tidal.js';
import { buildGrid, buildWorldMap, sampleMap } from '../src/engine/tectonics.js';
import { riverProfile, RiverNetwork, channelWidth, channelDepth, canyonHalfWidth } from '../src/engine/rivers.js';
import { TIDAL_HEAT_W_M2 } from '../src/environment.js';

const D2R = Math.PI / 180;
const dirOf = (la, lo) => [Math.cos(la * D2R) * Math.cos(lo * D2R), Math.sin(la * D2R), Math.cos(la * D2R) * Math.sin(lo * D2R)];
const heat = (la, lo) => tidalHeatAt(...dirOf(la, lo));
// a repeatable uniform sequence
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
// Fibonacci points: an even sampling of the sphere
function fib(n) {
  const out = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = g * i; out.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  return out;
}

test('tidal heat: area mean is 2.0 W/m2 within 1% (even sphere sampling)', () => {
  let s = 0; const pts = fib(200000);
  for (const p of pts) s += tidalHeatAt(p[0], p[1], p[2]);
  const mean = s / pts.length;
  assert.equal(TIDAL_HEAT_W_M2, 2.0);
  assert.ok(Math.abs(mean - 2.0) / 2.0 < 0.01, `mean ${mean}`);
});

test('tidal heat: peaks on the equator and at +X / -X, lowest at the poles', () => {
  const sub = heat(0, 0), anti = heat(0, 180), eq90 = heat(0, 90), pole = heat(90, 0), south = heat(-90, 0);
  assert.ok(Math.abs(sub - anti) < 1e-9, 'symmetric bulges');
  assert.ok(sub > eq90 && eq90 > heat(30, 90) && heat(30, 90) > pole, `${sub} ${eq90} ${pole}`);
  assert.ok(heat(0, 0) > heat(20, 0) && heat(20, 0) > heat(45, 0));
  assert.ok(Math.abs(pole - south) < 1e-9);
  assert.ok(pole < 0.5 * TIDAL_HEAT_W_M2 && sub > 2.5 * TIDAL_HEAT_W_M2);
  // the corridor: on the far meridians the equator is still hotter than mid-latitudes
  assert.ok(heat(0, 90) > 1.5 * heat(40, 90));
});

test('tidal field on a cube-sphere grid: area weights sum to 4 pi; mean 2.0 with boundary focus', () => {
  const G = buildGrid(48);
  const w = nodeAreaWeights(G.N, G.ids, G.n);
  let tot = 0; for (let i = 0; i < G.n; i++) tot += w[i];
  assert.ok(Math.abs(tot - 4 * Math.PI) < 1e-3 * 4 * Math.PI, `sum ${tot}`); // trapezoid rule
  // a fake weak boundary along the meridian plane z = 0
  const focus = (i) => weakBoundary(Math.abs(G.P[i * 3 + 2]) * 3390e3, -0.5);
  const q = tidalField(G.P, G.n, w, focus);
  let s = 0; for (let i = 0; i < G.n; i++) s += q[i] * w[i];
  assert.ok(Math.abs(s / tot - 2.0) < 1e-4, `grid mean ${s / tot}`);
  // sampled through the map lookup at even points, still within 1%
  const map = { N: G.N, S: G.S, ids: G.ids };
  let m = 0; const pts = fib(40000);
  for (const p of pts) m += sampleMap(map, q, p[0], p[1], p[2]);
  assert.ok(Math.abs(m / pts.length - 2.0) / 2.0 < 0.01, `sampled mean ${m / pts.length}`);
  assert.equal(weakBoundary(0, -1), 1);
  assert.equal(weakBoundary(0, 1), 0);
});

test('activity A and the tidal maximum magnitude', () => {
  const A = tidalActivity(2.0);
  assert.ok(Math.abs(A - 2.582) < 0.005, `A ${A}`);
  assert.ok(Math.abs(tidalMaxMagnitude(A) - 6.884) < 0.005, `M ${tidalMaxMagnitude(A)}`);
  assert.equal(tidalActivity(0), 0.25);
  assert.equal(tidalActivity(100), 4);
});

test('Gutenberg-Richter sampler: bounded by quakeMax, b-value about 1', () => {
  const r = lcg(12345), mMin = 3, mMax = 8;
  const ms = [];
  for (let k = 0; k < 200000; k++) {
    const m = sampleGR(r(), mMin, mMax);
    assert.ok(m >= mMin && m <= mMax);
    ms.push(m);
  }
  // b from the counts per magnitude unit, well below the truncation
  const n3 = ms.filter((m) => m >= 3).length, n4 = ms.filter((m) => m >= 4).length, n5 = ms.filter((m) => m >= 5).length;
  const b1 = Math.log10(n3 / n4), b2 = Math.log10(n4 / n5);
  assert.ok(Math.abs(b1 - 1) < 0.05 && Math.abs(b2 - 1) < 0.08, `b ${b1} ${b2}`);
  assert.equal(sampleGR(0.999999999999, 4.5, 6.88) <= 6.88, true);
  assert.equal(sampleGR(0.5, 5, 5), 5);
  // rates: ten times fewer per magnitude well below the cap
  assert.ok(Math.abs(rateAbove(1, 4, 9) / rateAbove(1, 5, 9) - 10) < 0.01);
  assert.equal(rateAbove(1, 7, 6.9), 0);
});

test('Poisson counts have the right mean', () => {
  const r = lcg(99); let s = 0; const N = 50000;
  for (let k = 0; k < N; k++) s += poissonCount(0.7, r());
  assert.ok(Math.abs(s / N - 0.7) < 0.02, `mean ${s / N}`);
  assert.equal(poissonCount(0, 0.9), 0);
});

test('river cross-section: continuous, non-decreasing, z(0) = bed, z(hw) = rim', () => {
  for (const Q of [25, 300, 5000]) for (const cd of [0, 120, 900]) {
    const widthM = channelWidth(Q), depthM = channelDepth(Q), bedAltM = 140;
    const a = { widthM, depthM, bedAltM, canyonDepthM: cd, canyonHalfWidthM: canyonHalfWidth(widthM, cd) };
    const hw = a.canyonHalfWidthM, rim = bedAltM + depthM + cd;
    assert.equal(riverProfile(a, 0), bedAltM);
    assert.ok(Math.abs(riverProfile(a, hw) - rim) < 1e-9);
    assert.ok(Math.abs(riverProfile(a, widthM / 2) - (bedAltM + depthM)) < 1e-9);
    assert.ok(Math.abs(riverProfile(a, hw + 100) - (rim + 200)) < 1e-9);
    assert.equal(riverProfile(a, -5), riverProfile(a, 5));
    let last = -Infinity; const step = (hw + 500) / 20000;
    for (let d = 0; d <= hw + 500; d += step) {
      const z = riverProfile(a, d);
      assert.ok(z >= last - 1e-9, `decreasing at d=${d}`);
      // continuity: no jump larger than the steepest slope allows
      if (last > -Infinity) assert.ok(z - last < 2.5 * step + 1e-9 + cd * Math.PI / (hw * 0.7) * step, `jump at d=${d}`);
      last = z;
    }
  }
  assert.ok(Math.abs(channelWidth(100) - 30) < 1e-9);
  assert.ok(Math.abs(channelDepth(100) - 0.35 * 100 ** 0.4) < 1e-9);
});

test('map layers and RiverNetwork on a small world map', () => {
  const map = buildWorldMap('macro-tidal-test', 3390e3, (x, y) => 0.3 + 0.5 * (1 - Math.abs(y)), 48);
  for (const k of ['tidal', 'vent', 'quakeRate', 'quakeMax']) assert.ok(map[k] instanceof Float32Array && map[k].length === map.n, k);
  assert.equal(map.tidalHeat, map.tidal);
  const w = nodeAreaWeights(map.N, map.ids, map.n);
  let s = 0, t = 0, ventBad = 0;
  for (let i = 0; i < map.n; i++) {
    s += map.tidal[i] * w[i]; t += w[i];
    if (map.vent[i] > 0 && (map.height[i] > -200 || !map.ocean[i])) ventBad++;
    assert.ok(map.vent[i] >= 0 && map.vent[i] <= 1);
    assert.ok(map.quakeRate[i] > 0 && map.quakeMax[i] >= 5.5 && map.quakeMax[i] <= 9.0001);
    assert.ok(map.volc[i] >= 0 && map.volc[i] <= 1);
  }
  assert.ok(Math.abs(s / t - 2.0) < 1e-3, `map mean ${s / t}`);
  assert.equal(ventBad, 0);
  // a river: the nearest() of a point on a big river's stretch finds it, and carving stays sane
  const rn = new RiverNetwork(map);
  let A = -1;
  for (let i = 0; i < map.n; i++) if (!map.ocean[i] && map.rec[i] >= 0 && map.flow[i] > 200 && (A < 0 || map.flow[i] > map.flow[A])) A = i;
  assert.ok(A >= 0, 'the test map has a river');
  const B = map.rec[A];
  const p = [0.6 * map.P[A * 3] + 0.4 * map.P[B * 3], 0.6 * map.P[A * 3 + 1] + 0.4 * map.P[B * 3 + 1], 0.6 * map.P[A * 3 + 2] + 0.4 * map.P[B * 3 + 2]];
  const r = rn.nearest(p);
  assert.ok(r && r.distanceM < 5000, JSON.stringify(r));
  assert.ok(r.widthM > 0 && r.depthM > 0 && r.canyonHalfWidthM > r.widthM / 2 && r.canyonDepthM >= 0);
  assert.ok(Math.abs(rn.carveAltitude(p) - riverProfile(r, r.distanceM)) < 1e-9);
  // far out at sea, no river carves
  let F = -1; for (let i = 0; i < map.n; i++) if (map.ocean[i] && (F < 0 || map.height[i] < map.height[F])) F = i;
  assert.equal(rn.carveAltitude([map.P[F * 3], map.P[F * 3 + 1], map.P[F * 3 + 2]]), Infinity);
});
