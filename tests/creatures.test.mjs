import test from 'node:test';
import assert from 'node:assert/strict';
import { CREATURE_SPECS, desiredPopulation, chooseBehavior } from '../src/engine/creaturemath.js';

test('desiredPopulation: biome wildlife, pilgrims near buildings, and night/Gloam Choir Stalkers', () => {
  // Temperate sunlit valley with river & player cottage
  const day = desiredPopulation({
    tempC: 16, moisture: 0.55, groundH: 140, hasWaterNear: true,
    sunDot: 0.55, eclipseRed: 0, gloam: 0.25, heard: 0, farSide: false, nearBuildings: 2, alt: 2,
  });
  assert.ok(day.raven >= 3, 'ravens soar in temperate skies');
  assert.ok(day.stag >= 2, 'stags graze temperate woodlands');
  assert.ok(day.trout >= 3, 'trout swim when water is near');
  assert.ok(day.pilgrim >= 2, 'pilgrims gather near built cottages');
  assert.equal(day.choir_stalker, 0, 'no Choir Stalkers in calm midday');

  // High-Gloam night / blood eclipse spawns Choir Stalkers
  const wink = desiredPopulation({
    tempC: 8, moisture: 0.4, groundH: 200, hasWaterNear: false,
    sunDot: -0.25, eclipseRed: 0.65, gloam: 0.72, heard: 0.5, farSide: false, nearBuildings: 0, alt: 2,
  });
  assert.ok(wink.choir_stalker >= 1, 'Choir Stalkers emerge during blood eclipse / high Gloam');
  assert.equal(wink.trout, 0, 'no fish without nearby water');

  // High-altitude flight pauses local creature spawns
  const orbit = desiredPopulation({ alt: 2000 });
  assert.equal(Object.values(orbit).reduce((s, v) => s + v, 0), 0);
});

test('chooseBehavior: stags bolt from close player, wolves avoid fire, Choir Stalkers freeze when watched', () => {
  const stag = { id: 'stag', state: 'wander', phase: 1, circleDir: 1, wanderTurn: 0.1 };
  const bolt = chooseBehavior(stag, { distToPlayer: 8, playerRunning: true });
  assert.equal(bolt.state, 'flee');
  assert.equal(bolt.clip, 'Run');
  assert.ok(bolt.speed >= CREATURE_SPECS.stag.runSpeed * 0.9);

  const wolf = { id: 'wolf', state: 'wander', phase: 1, circleDir: 1 };
  const fireShy = chooseBehavior(wolf, { distToPlayer: 20, nearFireDist: 5 });
  assert.equal(fireShy.state, 'flee_fire');
  assert.equal(fireShy.clip, 'Run');

  const stalker = { id: 'choir_stalker', state: 'stalk', phase: 2, circleDir: 1 };
  const frozen = chooseBehavior(stalker, { distToPlayer: 26, playerLookingAt: true, sunDot: -0.3 });
  assert.equal(frozen.state, 'freeze');
  assert.equal(frozen.speed, 0);
  assert.equal(frozen.clip, 'Idle');

  const creeping = chooseBehavior(stalker, { distToPlayer: 26, playerLookingAt: false, sunDot: -0.3 });
  assert.equal(creeping.state, 'stalk');
  assert.ok(creeping.speed > 1.5);
  assert.equal(creeping.clip, 'Walk');
});
