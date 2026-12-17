import test from 'node:test';
import assert from 'node:assert/strict';
import { footprintKind, stepTreeFall } from '../src/engine/realismmath.js';

test('footprintKind: stamps in snow, mud, sand, and wet trails, skips dry bedrock and dry bridges', () => {
  assert.equal(footprintKind({ mineral: 8, surfaceSnow: 0.4 }), 'snow');
  assert.equal(footprintKind({ mineral: 1, surfaceWet: 0.6 }), 'mud');
  assert.equal(footprintKind({ mineral: 2 }), 'sand');
  assert.equal(footprintKind({ mineral: 8, surfaceSnow: 0, surfaceWet: 0, wetShoes: 0 }), null);
  assert.equal(footprintKind({ mineral: 8, onStructure: true, wetShoes: 0 }), null);
  assert.equal(footprintKind({ mineral: 8, onStructure: true, wetShoes: 4 }), 'wet');
});

test('stepTreeFall: rigid tree accelerates, bounces on impact, and settles cleanly on slope', () => {
  const s = { height: 12, angle: 0.04, angVel: 0.14, targetAngle: Math.PI * 0.48, dropOffset: 0, dropTarget: -0.6, dropVel: 0, bounces: 0, settled: false, justHit: false };
  let hits = 0;
  for (let i = 0; i < 400; i++) {
    stepTreeFall(s, 0.025);
    if (s.justHit) hits++;
    if (s.settled) break;
  }
  assert.equal(s.settled, true, 'tree should settle after tumbling');
  assert.ok(hits >= 1, 'tree should register ground impact');
  assert.ok(Math.abs(s.angle - Math.PI * 0.48) < 1e-4, 'settled angle matches ground slope');
  assert.ok(s.dropOffset <= -0.59, 'undermined tree should drop into dug pit');
});
