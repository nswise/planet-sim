// The look of Ithrax (src/engine/giantlook.js): the Eye's bias towards the moon,
// the Wink's lids, the pupil, the cloud flow clocks, ringfall, the stars.
// Pure node tests: no three.js, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  giantFrame, eyeOffset, eyeCentre, eyeGaze, subMoonLongitude, EYE_LAT, winkLid, LID_HOURS, pupil, PUPIL_MIN, PUPIL_MAX,
  flowLayers, phaseAngle, deepShapeVisibility, winkPull, ringfallRate, meteorAt, meteorsBetween, meteorPath,
  RINGFALL_BASE, RINGFALL_GROUND, makeStars, starFlux, starVisibility,
} from '../src/engine/giantlook.js';
import { giantDir, ringState, nextEclipse } from '../src/engine/sky.js';
import { DAY_HOURS } from '../src/environment.js';

const D2R = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const POS = { x: 3390e3, y: 0, z: 0 };     // the sub-giant point on the moon's surface

test('giant frame is orthonormal and right-handed, z = ring normal', () => {
  for (let t = 0; t < 120; t += 7.3) {
    const n = ringState(t).n, { ex, ey, ez } = giantFrame(n);
    const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const v of [ex, ey, ez]) assert.ok(Math.abs(d(v, v) - 1) < 1e-9);
    assert.ok(Math.abs(d(ex, ey)) < 1e-9 && Math.abs(d(ex, ez)) < 1e-9 && Math.abs(d(ey, ez)) < 1e-9);
    const c = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
    assert.ok(d(c, ez) > 0.999999);
    assert.deepEqual(ez, n);
  }
});

test('the Eye faces the moon most of the time, wanders off now and then, comes back', () => {
  const YEAR = 145 * DAY_HOURS;
  let near = 0, far = 0, N = 0, max = 0, sumAbs = 0;
  for (let t = 0; t < 3 * YEAR; t += 1) {
    const o = Math.abs(eyeOffset(t));
    max = Math.max(max, o); sumAbs += o; N++;
    if (o < 25 * D2R) near++;
    if (o > 45 * D2R) far++;
  }
  assert.ok(near / N > 0.7, `within 25 deg ${(100 * near / N).toFixed(0)}% of the time`);
  assert.ok(far / N > 0.005 && far / N < 0.2, `beyond 45 deg ${(100 * far / N).toFixed(1)}% of the time`);
  assert.ok(max < 100 * D2R, `never further than ${(max / D2R).toFixed(0)} deg`);
  // a storm drifting at random would average 90 degrees away
  assert.ok(sumAbs / N < 20 * D2R, `mean ${(sumAbs / N / D2R).toFixed(1)} deg`);
});

test('the Eye drifts smoothly (no jumps), slowly', () => {
  let maxStep = 0;
  for (let t = 1000; t < 1000 + 30 * DAY_HOURS; t += 1 / 60) maxStep = Math.max(maxStep, Math.abs(eyeOffset(t + 1 / 60) - eyeOffset(t)));
  assert.ok(maxStep < 0.05 * D2R, `at most ${(maxStep / D2R).toFixed(4)} deg a game minute`);
});

test('eyeCentre: in the giant frame, at the Eye latitude, offset from the sub-moon meridian by eyeOffset', () => {
  for (let t = 0; t < 500; t += 13.7) {
    const g = giantDir(POS), n = ringState(t).n;
    const e = eyeCentre(t, g, n);
    assert.ok(Math.abs(Math.hypot(...e) - 1) < 1e-9);
    assert.ok(Math.abs(Math.asin(e[2]) - EYE_LAT) < 1e-9);
    const dl = wrap(Math.atan2(e[1], e[0]) - subMoonLongitude(g, n));
    assert.ok(Math.abs(dl - wrap(eyeOffset(t))) < 1e-9);
    const gz = eyeGaze(t);
    assert.ok(gz >= 0 && gz <= 1);
  }
});

test('the Wink: the lids close over the first minutes of the eclipse and open at its end', () => {
  // a central eclipse (about 3.1 h); grazing ones at the edge of an eclipse season are shorter
  let win = nextEclipse(30 * DAY_HOURS), grazing = null;
  for (let k = 0; k < 40 && win && win.end - win.start < 2.8; k++) { grazing = grazing || win; win = nextEclipse(win.end + 1); }
  assert.ok(win && win.end - win.start >= 2.8, 'a central eclipse within the year');
  if (grazing) {   // a short one still shuts and opens, with shorter ramps
    assert.ok(winkLid((grazing.start + grazing.end) / 2, grazing) > 0.999);
    assert.equal(winkLid(grazing.end + 0.01, grazing), 0);
  }
  assert.equal(winkLid(win.start - 0.01, win), 0);
  assert.equal(winkLid(win.end + 0.01, win), 0);
  assert.equal(winkLid(win.start - 1, null), 0);
  assert.ok(winkLid((win.start + win.end) / 2, win) > 0.999);
  assert.ok(winkLid(win.start + LID_HOURS, win) > 0.999, 'shut within 25 minutes');
  let prev = -1;
  for (let t = win.start; t <= win.start + LID_HOURS; t += 0.01) { const l = winkLid(t, win); assert.ok(l >= prev - 1e-12); prev = l; }
  prev = 2;
  for (let t = win.end - LID_HOURS; t <= win.end; t += 0.01) { const l = winkLid(t, win); assert.ok(l <= prev + 1e-12); prev = l; }
  // the eclipse lasts about 3.1 h: shut for most of it
  let shut = 0, n = 0;
  for (let t = win.start; t <= win.end; t += 0.01) { n++; if (winkLid(t, win) > 0.9) shut++; }
  assert.ok(shut / n > 0.6);
});

test('the pupil breathes within its bounds and opens wide before the Wink', () => {
  const win = { start: 2000, end: 2003.1 };
  let mn = 1, mx = 0;
  for (let r = 0; r < 20000; r += 0.7) { const p = pupil(r, 1000, win); mn = Math.min(mn, p); mx = Math.max(mx, p); }
  assert.ok(mn >= PUPIL_MIN && mx <= PUPIL_MAX);
  assert.ok(mx - mn > 0.1, 'it visibly changes');
  let before = 0, normal = 0;
  for (let r = 0; r < 3000; r += 1) { before += pupil(r, win.start - 0.3, win); normal += pupil(r, win.start - 10, win); }
  assert.ok(before / 3000 > normal / 3000 + 0.08);
});

test('flow layers: weights sum to one, and each layer restarts (new seed) only while faded out', () => {
  let prev = flowLayers(0);
  for (let t = 0; t < 50; t += 1 / 600) {
    const f = flowLayers(t);
    assert.ok(Math.abs(f.wA + f.wB - 1) < 1e-12);
    if (f.seedA !== prev.seedA) assert.ok(f.wA < 0.02 && prev.wA < 0.02, 'layer A restarted while visible');
    if (f.seedB !== prev.seedB) assert.ok(f.wB < 0.02 && prev.wB < 0.02, 'layer B restarted while visible');
    prev = f;
  }
  const p = phaseAngle(12.5, 6);
  assert.ok(p >= 0 && p < 2 * Math.PI && Math.abs(phaseAngle(18.5, 6) - p) < 1e-9);
});

test('the deep shapes are occasional', () => {
  let on = 0, N = 0;
  for (let t = 0; t < 145 * DAY_HOURS; t += 0.5) { N++; if (deepShapeVisibility(t) > 0.5) on++; }
  assert.ok(on / N > 0.03 && on / N < 0.5, `${(100 * on / N).toFixed(0)}% of the time`);
});

test('the Wink on the ground: nothing outside it, full pull in totality', () => {
  assert.equal(winkPull(0), 0);
  assert.equal(winkPull(1), 1);
  let prev = 0;
  for (let e = 0; e <= 1; e += 0.01) { const k = winkPull(e); assert.ok(k >= prev); prev = k; }
});

test('ringfall: rare by default, a shower in the Wink, more in aurora storms; Poisson rate as stated', () => {
  assert.equal(ringfallRate(0, 0), RINGFALL_BASE);
  assert.ok(ringfallRate(0, 1) > 30 * ringfallRate(0, 0));
  assert.ok(ringfallRate(1, 0) > ringfallRate(0.3, 0));
  const seed = 12345, rate = ringfallRate(0, 1);           // about 4 a minute
  const list = meteorsBetween(seed, 0, 200000, rate);
  const perMin = list.length / (200000 / 60);
  assert.ok(Math.abs(perMin - rate) / rate < 0.05, `${perMin.toFixed(2)} a minute for ${rate}`);
  // the same seed and second give the same meteor; splitting a window changes nothing
  assert.deepEqual(meteorsBetween(seed, 100, 5000, rate), [...meteorsBetween(seed, 100, 2500, rate), ...meteorsBetween(seed, 2500, 5000, rate)]);
  const g = list.filter((m) => m.reachesGround);
  assert.ok(Math.abs(g.length / list.length - RINGFALL_GROUND) < 0.015);
  for (const m of g) {
    assert.ok(m.massKg >= 0.05 && m.massKg <= 80);
    assert.ok(Math.abs(m.impact.lat) <= 35 && Math.abs(m.impact.lon) <= 80);
  }
  for (const m of list) assert.ok(m.t0 >= m.sec && m.t0 < m.sec + 1);
  // most are small (power law): the median under a fifth of a kilogram
  const ms = g.map((m) => m.massKg).sort((a, b) => a - b);
  assert.ok(ms[ms.length >> 1] < 0.2);
});

test('a meteor streaks away from its radiant and goes out', () => {
  const m = meteorAt(7, 0, 60);   // rate 60/min: one every second
  assert.ok(m);
  let prev = -1;
  for (let a = 0; a <= m.dur; a += m.dur / 20) { const p = meteorPath(m, a); assert.ok(p.alive && p.head >= prev && p.tail <= p.head); prev = p.head; }
  assert.equal(meteorPath(m, m.dur + 0.1).glow, 0);
  assert.equal(meteorPath(m, -0.1).alive, false);
});

test('the stars: a real-looking count by magnitude, spread over the whole sky', () => {
  const S = makeStars(5000);
  let bright = 0, sy = 0;
  for (let i = 0; i < S.n; i++) {
    const x = S.dir[i * 3], y = S.dir[i * 3 + 1], z = S.dir[i * 3 + 2];
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-5);
    assert.ok(S.mag[i] <= 6.0001);
    if (S.mag[i] < 1) bright++;
    sy += y;
  }
  assert.ok(bright >= 8 && bright <= 45, `${bright} brighter than magnitude 1 (the real sky: about 22)`);
  assert.ok(Math.abs(sy / S.n) < 0.03);
  assert.ok(Math.abs(starFlux(5) - 0.01) < 1e-9);
});

test('star visibility: not by day, out in the Wink and in space, dimmed by a full giant', () => {
  assert.equal(starVisibility(1, 1, 0, 0, false), 0);
  assert.equal(starVisibility(1, 1, 1, 1, false), 1);          // the Wink at noon
  assert.equal(starVisibility(0, 0, 1, 0, false), 1);          // in space
  assert.equal(starVisibility(0, 1, 0, 0, true), 0);           // under water
  const farSide = starVisibility(0, 1, 0, 0, false), watched = starVisibility(0, 1, 1, 0, false);
  assert.equal(farSide, 1);
  assert.ok(watched < farSide && watched > 0.2);
});
