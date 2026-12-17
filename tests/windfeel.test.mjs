import test from 'node:test';
import assert from 'node:assert/strict';
import { liveWindGust, computeWindFeel } from '../src/engine/windfeel.js';

test('liveWindGust: modulates smoothly between lull and peak gust ratio', () => {
  let minS = Infinity, maxS = 0;
  for (let t = 0; t < 40; t += 0.25) {
    const g = liveWindGust(20, -20, 29.2, 1.6, t);
    minS = Math.min(minS, g.speed);
    maxS = Math.max(maxS, g.speed);
    assert.ok(g.pulse >= 0 && g.pulse <= 1);
  }
  assert.ok(minS < 29.2 && maxS > 40, `expected gust range spanning 29->45 m/s, got ${minS.toFixed(1)}..${maxS.toFixed(1)}`);
});

test('computeWindFeel: calm breeze has zero shove, violent storm pushes & shakes, shelter blocks wind', () => {
  const calm = computeWindFeel({ windU: 4, windV: 0, liveSpeed: 4, gustPulse: 0.4, shelter: 0 });
  assert.equal(calm.pushE, 0);
  assert.equal(calm.shake, 0);
  assert.equal(calm.driftIntensity, 0);

  const storm = computeWindFeel({ windU: 25, windV: -25, liveSpeed: 38, gustPulse: 0.9, shelter: 0 });
  assert.ok(Math.hypot(storm.pushE, storm.pushN) > 2.2, 'violent storm physically pushes player downwind');
  assert.ok(storm.pushE > 0 && storm.pushN < 0, 'push aligns with NW wind vector (+E, -N)');
  assert.ok(storm.shake > 0.02, 'violent storm gusts buffet the camera');
  assert.ok(storm.driftIntensity > 0.9 && storm.streakIntensity > 0.9, 'spindrift and wind streaks roar at 38 m/s');

  const indoors = computeWindFeel({ windU: 25, windV: -25, liveSpeed: 38, gustPulse: 0.9, shelter: 0.95 });
  assert.equal(indoors.pushE, 0, 'cottages & caves shelter player from wind push');
  assert.equal(indoors.shake, 0, 'cottages & caves stop camera wind buffet');
});
