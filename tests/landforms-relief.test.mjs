// Tests for the relief landforms (src/engine/landforms/relief.js): inselbergs,
// fault scarps and escarpments, horns and aretes, hanging valleys, ravines and
// gullies, hoodoos, scree and boulder fields. Pure math, no three.js: the map
// is a stand-in whose fields are the same everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  relief, RLAST, TAN_REPOSE, scarpProfile, scarpMask, escarpMask, inselMask, hornMask, hangMask,
  ravineMask, gullyMask, hoodooMask, screeMask, boulderMask,
} from '../src/engine/landforms/relief.js';
import { makeLandformCtx } from '../src/engine/landforms/index.js';
import { PlanetShape } from '../src/engine/planet.js';
import { MOON_RADIUS_KM } from '../src/environment.js';

const R = MOON_RADIUS_KM * 1000;
const GRAVEL = 3;
const shape = new PlanetShape('relief-test');

// a map whose fields are the same everywhere (every grid point is node 0)
function flatMap(f) {
  const N = 4, S = N + 1, m = { N, S, ids: new Int32Array(6 * S * S) };
  for (const k of ['height', 'mount', 'quake', 'volc', 'glac', 'layer', 'shift']) m[k] = Float32Array.of(f[k] ?? 0);
  return m;
}
// settings where each feature can be (base: map height; h: ground before relief)
const SET = {
  plain: { map: { quake: 0 }, base: 12, h: 12 },
  scarp: { map: { quake: 0.9 }, base: 500, h: 500 },
  escarp: { map: { quake: 0 }, base: 800, h: 800 },
  insel: { map: { quake: 0 }, base: 400, h: 400 },
  horn: { map: { quake: 0 }, base: 1200, h: 3600, mnt: 0.9, glac: 0.9 },
  hang: { map: { quake: 0 }, base: 900, h: 1500, mnt: 0.5, glac: 0.8, riv: { hw: 30, w: 900, depth: 4, edge: 160 } },
  hoodoo: { map: { quake: 0 }, base: 600, h: 650, layered: 0.9 },
  hills: { map: { quake: 0 }, base: 300, h: 420 },
};
const maps = Object.fromEntries(Object.entries(SET).map(([k, s]) => [k, flatMap(s.map)]));

// one column: direction u, setting name, minWave, extra fields
function column(u, name, minWave = 1, extra = {}) {
  const s = SET[name], c = makeLandformCtx();
  c.shape = shape; c.map = maps[name]; c.node = 0;
  [c.x, c.y, c.z] = u; c.minWave = minWave;
  c.base = s.base; c.h = s.h; c.wl = 0; c.mnt = s.mnt ?? 0; c.glac = s.glac ?? 0; c.layered = s.layered ?? 0;
  if (s.riv) { Object.assign(c.riv, s.riv); c.riv.bd = 3000; c.floorLev = s.riv.w; }
  Object.assign(c, extra);
  if (extra.riv) c.riv = { ...c.riv, ...extra.riv };
  relief(c);
  return { h: c.h, cover: c.cover, rock: c.rock, last: { ...RLAST } };
}
const unit = (p) => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };
// a tangent frame at direction u (east, north-ish)
function frame(u) {
  const a = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let e = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
  const l = Math.hypot(...e); e = e.map((v) => v / l);
  const n = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]];
  return [e, n];
}
// the direction a metres east and b metres north of direction u (on the sea-level sphere)
function move(u, a, b) { const [e, n] = frame(u); return unit([u[0] * R + a * e[0] + b * n[0], u[1] * R + a * e[1] + b * n[1], u[2] * R + a * e[2] + b * n[2]]); }
// deterministic directions, away from the poles
let seed = 99;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function randomDir(maxLat = 0.8) { const y = (rnd() * 2 - 1) * maxLat, a = rnd() * 2 * Math.PI, r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; }
// dry directions (moisture < 0.25), for the hoodoos
const dryDirs = [];
while (dryDirs.length < 40) { const u = randomDir(); if (shape.moisture(...u) < 0.22) dryDirs.push(u); }

test('each mask is 0 where its conditions fail, and > 0 where they hold', () => {
  assert.equal(scarpMask(0.2, 500, 0), 0); assert.equal(scarpMask(0.9, 10, 0), 0); assert.ok(scarpMask(0.9, 500, 0) > 0.9);
  assert.equal(escarpMask(200, 0, 0), 0); assert.equal(escarpMask(800, 0.6, 0), 0); assert.equal(escarpMask(800, 0, 0.7), 0); assert.ok(escarpMask(800, 0, 0) > 0.9);
  assert.equal(inselMask(10, 0, 0, 0, 0.3), 0); assert.equal(inselMask(400, 0.5, 0, 0, 0.3), 0); assert.equal(inselMask(400, 0, 0.6, 0, 0.3), 0);
  assert.equal(inselMask(400, 0, 0, 0.5, 0.3), 0); assert.equal(inselMask(400, 0, 0, 0, 0.9), 0); assert.equal(inselMask(2500, 0, 0, 0, 0.3), 0); assert.ok(inselMask(400, 0, 0, 0, 0.3) > 0.9);
  assert.equal(hornMask(0.1, 0.9), 0); assert.equal(hornMask(0.9, 0.1), 0); assert.ok(hornMask(0.9, 0.9) > 0.9);
  assert.equal(hangMask(0.1, 30, 500), 0); assert.equal(hangMask(0.9, 3, 500), 0); assert.equal(hangMask(0.9, 30, 50), 0); assert.ok(hangMask(0.9, 30, 500) > 0.9);
  assert.equal(ravineMask(10), 0); assert.ok(ravineMask(200) > 0.9); assert.equal(gullyMask(3), 0); assert.ok(gullyMask(60) > 0.9);
  assert.equal(hoodooMask(0.1, 0.1, 15), 0); assert.equal(hoodooMask(0.9, 0.6, 15), 0); assert.equal(hoodooMask(0.9, 0.1, -10), 0); assert.ok(hoodooMask(0.9, 0.1, 15) > 0.9);
  assert.equal(screeMask(0.2, 0.15), 0); assert.equal(screeMask(0.9, 0.5), 0); assert.equal(screeMask(0.9, 0.01), 0); assert.ok(screeMask(0.9, 0.15) > 0.9);
  assert.equal(boulderMask(10, 1000, 0), 0); assert.equal(boulderMask(-30, 1000, 0), 0); assert.equal(boulderMask(-6, 100, 0), 0); assert.equal(boulderMask(-6, 1000, 0.8), 0); assert.ok(boulderMask(-6, 1000, 0) > 0.9);
});

test('nothing changes on low plains, under water or on the sea floor', () => {
  for (let i = 0; i < 300; i++) {
    const u = randomDir();
    assert.equal(column(u, 'plain').h, 12);
    assert.equal(column(u, 'scarp', 1, { wl: 600 }).h, 500);          // under a lake
    assert.equal(column(u, 'scarp', 1, { base: -3000, h: -3000 }).h, -3000); // sea floor
  }
});

test('each feature shows up in its setting, results are finite and deterministic', () => {
  const want = { scarp: 'scarp', escarp: 'escarp', insel: 'insel', horn: 'horn', hang: 'hang', hills: 'ravine' };
  for (const [name, key] of Object.entries(want)) {
    let seen = 0, moved = 0;
    for (let i = 0; i < 1500; i++) {
      const u = randomDir(), a = column(u, name), b = column(u, name);
      assert.ok(Number.isFinite(a.h), `${name} finite`);
      assert.equal(a.h, b.h, `${name} deterministic`); assert.equal(a.cover, b.cover); assert.equal(a.rock, b.rock);
      if (a.last[key] > 0) seen++;
      if (Math.abs(a.h - SET[name].h) > 0.5) moved++;
    }
    assert.ok(seen > 0 && moved > 0, `${name}: ${seen} columns with ${key}, ${moved} changed`);
  }
  let hood = 0;
  for (const u of dryDirs) for (let k = 0; k < 40; k++) { const v = move(u, k * 37, k * 11), a = column(v, 'hoodoo'); assert.ok(Number.isFinite(a.h)); if (a.last.hoodoo > 0 && a.h < SET.hoodoo.h - 1) hood++; }
  assert.ok(hood > 0, 'hoodoos carve somewhere in dry layered rock');
});

test('continuous across chunk edges (no seams)', () => {
  // chunk edges every 32 m of world x: compare the two sides 1e-4 m apart
  const names = ['scarp', 'escarp', 'insel', 'horn', 'hang', 'hills'];
  let worst = 0;
  for (const name of names) for (let i = 0; i < 200; i++) {
    const u = randomDir(), X = Math.round(u[0] * R / 32) * 32;
    const yz = Math.sqrt((R * R - X * X) / (u[1] * u[1] + u[2] * u[2]));
    const p = [X, u[1] * yz, u[2] * yz];
    const a = column(unit([X - 5e-5, p[1], p[2]]), name), b = column(unit([X + 5e-5, p[1], p[2]]), name);
    worst = Math.max(worst, Math.abs(a.h - b.h));
  }
  // hoodoo pillars are the steepest thing here: still continuous
  for (const u0 of dryDirs) for (let k = 0; k < 20; k++) {
    const u = move(u0, k * 13.7, 0), X = Math.round(u[0] * R / 32) * 32;
    const yz = Math.sqrt((R * R - X * X) / (u[1] * u[1] + u[2] * u[2]));
    const a = column(unit([X - 5e-5, u[1] * yz, u[2] * yz]), 'hoodoo'), b = column(unit([X + 5e-5, u[1] * yz, u[2] * yz]), 'hoodoo');
    worst = Math.max(worst, Math.abs(a.h - b.h));
  }
  assert.ok(worst < 0.02, `largest step across an edge ${worst} m`);
  // and walks across the features: wherever the height changes fast between
  // two samples, halving the gap must shrink the change (a slope, not a step)
  const walk = (name, u0, n, dx, dy) => {
    const at = (t) => column(move(u0, t * dx, t * dy), name).h;
    let prev = at(0);
    for (let k = 1; k <= n; k++) {
      const h = at(k);
      if (Math.abs(h - prev) > 0.05) {
        let a = k - 1, b = k, ha = prev, hb = h;
        for (let it = 0; it < 14; it++) { const m = (a + b) / 2, hm = at(m); if (Math.abs(hm - ha) > Math.abs(hb - hm)) { b = m; hb = hm; } else { a = m; ha = hm; } }
        const gap = (b - a) * Math.hypot(dx, dy); // metres
        assert.ok(Math.abs(hb - ha) < 0.02 + 80 * gap, `${name}: step of ${(hb - ha).toFixed(3)} m over ${gap.toExponential(1)} m`);
      }
      prev = h;
    }
  };
  for (const name of ['scarp', 'escarp', 'insel', 'horn', 'hang', 'hills']) for (let i = 0; i < 8; i++) walk(name, randomDir(), 1500, 0.6, 0.25);
  for (const u0 of dryDirs.slice(0, 10)) walk('hoodoo', u0, 1500, 0.11, 0.04);
});

test('never raises ground in a river channel, nor lowers it below the river', () => {
  for (const name of ['scarp', 'escarp', 'insel', 'hills', 'horn']) for (let i = 0; i < 400; i++) {
    const u = randomDir(), s = SET[name];
    const inChan = column(u, name, 1, { chan: 0.7, floorLev: s.h - 1, riv: { bd: 3, hw: 10, w: s.h - 1, depth: 2, edge: 80 } });
    assert.ok(inChan.h <= s.h + 1e-9, `${name} raised a channel by ${inChan.h - s.h}`);
    assert.ok(inChan.h >= s.h - 1 + 0.5 - 1e-9 || inChan.h === s.h, `${name} cut below the river`);
    // on the flood plain beside a river, and on ground at the river's level: no raise either
    const plain = column(u, name, 1, { floorLev: s.h - 0.8, riv: { bd: 30, hw: 10, w: s.h - 0.8, depth: 2, edge: 80 } });
    assert.ok(plain.h <= s.h + 1e-9, `${name} raised a flood plain`);
    assert.ok(plain.h >= s.h - 0.3 - 1e-9 || plain.h === s.h, `${name} cut below the river beside it`);
  }
});

test('scree lies at the angle of repose (<= ~37 deg)', () => {
  // the scarp's own profile: wherever the talus shows, its slope is tan 34 deg
  for (const T of [20, 80, 240]) for (let d = -T; d < T; d += 0.05) {
    const a = scarpProfile(d, T, 1), sa = a[1], ha = a[0], hb = scarpProfile(d + 0.01, T, 1)[0];
    if (sa > 0.3) assert.ok((hb - ha) / 0.01 <= TAN_REPOSE + 1e-6, `profile slope ${(hb - ha) / 0.01} at d ${d}`);
  }
  // whole columns: walk across scarps and cirques; on scree, measure the slope
  const maxTan = Math.tan(37.5 * Math.PI / 180), step = 0.05;
  let checked = 0;
  for (const name of ['scarp', 'horn']) for (let i = 0; i < 40; i++) {
    const u0 = randomDir();
    for (let k = 0; k < 600; k++) {
      const u = move(u0, k * 7, k * 3), c = column(u, name, 20); // (minWave 20: no gullies)
      if (c.cover !== GRAVEL || c.last.ravine > 0 || c.last.boulder > 0) continue;
      const ex = column(move(u, step, 0), name, 20).h - column(move(u, -step, 0), name, 20).h;
      const ny = column(move(u, 0, step), name, 20).h - column(move(u, 0, -step), name, 20).h;
      const sl = Math.hypot(ex, ny) / (2 * step);
      checked++;
      assert.ok(sl <= maxTan, `${name} scree at ${(Math.atan(sl) * 180 / Math.PI).toFixed(1)} deg`);
    }
  }
  assert.ok(checked > 20, `scree columns checked: ${checked}`);
});
