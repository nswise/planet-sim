// node --test tests/   (no browser, no three.js)
// STREAM (fast flight): the pure look-ahead and priority rules of stream.js,
// and the height lattice's cache (field.js) giving the same numbers as fresh calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Motion, minSplitLevel, lookAhead, effDist, priority, pickForWorker, workerCount,
  DWELL_S, AHEAD_S, AHEAD_MAX } from '../src/engine/stream.js';
import { octree } from '../src/engine/edits.js';
import { Lattice, TILE_MAX } from '../src/engine/field.js';

const T = octree(0.5); // the 0.5 m tree, as lod.js builds it
const R = 3390e3;
const P = (x, y, z) => ({ x, y, z });

// a camera flying along +z at speed v (m/s), sampled at 60 frames a second
function fly(m, v, frames, z0 = 0, t0 = 0) {
  for (let f = 0; f <= frames; f++) m.update(R, 0, z0 + v * f / 60, t0 + f * 1000 / 60);
  return m;
}

test('motion: speed estimated from successive positions, smoothed', () => {
  const m = fly(new Motion(), 300, 120);
  assert.ok(Math.abs(m.speed - 300) < 1, `speed ${m.speed}`);
  assert.ok(Math.abs(m.vz - 300) < 1 && Math.abs(m.vx) < 1e-6);
  // standing still: decays to ~0 within a second or two
  for (let f = 1; f <= 120; f++) m.update(R, 0, m.z, m.t + 1000 / 60);
  assert.ok(m.speed < 1, `after stopping ${m.speed}`);
});

test('motion: a teleport is not a speed; a real sudden boost is taken', () => {
  const m = fly(new Motion(), 5, 60);
  m.update(R * 0.6, R * 0.8, 0, m.t + 16.7);          // jump to the far side of the moon
  assert.ok(m.speed < 10, `teleport read as ${m.speed} m/s`);
  for (let f = 1; f <= 30; f++) m.update(R * 0.6, R * 0.8, 3 * f / 60, m.t + 1000 / 60);
  assert.ok(m.speed < 10, `after teleport ${m.speed}`);
  // from rest straight to orbit speed (3,000 km/s): skipped one frame, then taken
  const o = new Motion();
  for (let f = 0; f < 10; f++) o.update(2 * R, 0, 0, f * 16.7);
  for (let f = 1; f <= 5; f++) o.update(2 * R, 0, 3e6 * f / 60, 9 * 16.7 + f * 1000 / 60);
  assert.ok(Math.abs(o.speed - 3e6) < 3e4, `orbit speed ${o.speed}`);
  // a stall (hidden tab) resets instead of reading a huge speed
  const s = fly(new Motion(), 50, 30);
  s.update(R, 0, s.z + 50, s.t + 5000);
  assert.equal(s.speed, 0);
});

test('finest level by speed: walking keeps 0.5 m chunks, fast flight drops them, with hysteresis', () => {
  const L = T.LEVELS, sp = T.splitAt, sz = T.sizeOf;
  assert.equal(minSplitLevel(0, sp, sz, L), 1);     // level 1 may split: 0.5 m chunks built
  assert.equal(minSplitLevel(1.4, sp, sz, L), 1);   // walking
  assert.equal(minSplitLevel(8, sp, sz, L), 1);     // running
  assert.equal(minSplitLevel(20, sp, sz, L), 1);    // flying low with Shift
  // a level's chunks must stay in use DWELL_S seconds: radius splitAt(l) x size(l) >= v x DWELL_S
  for (const v of [30, 60, 150, 300, 1000, 5000]) {
    const m = minSplitLevel(v, sp, sz, L);
    assert.ok(sp(m) * sz(m) >= v * DWELL_S, `v ${v}: level ${m} too fine`);
    assert.ok(m === 1 || sp(m - 1) * sz(m - 1) < v * DWELL_S, `v ${v}: level ${m} too coarse`);
  }
  assert.ok(minSplitLevel(300, sp, sz, L) >= 4, 'no 0.5-4 m chunks at 300 m/s');
  // hysteresis: slowing a little below the cut-off keeps the coarser level, slowing well below gives the finer one back
  const cut = sp(1) * sz(1) / DWELL_S;              // 28 m/s: above this no 0.5 m chunks
  assert.equal(minSplitLevel(cut * 1.05, sp, sz, L), 2);
  assert.equal(minSplitLevel(cut * 0.95, sp, sz, L, 2), 2);
  assert.equal(minSplitLevel(cut * 0.75, sp, sz, L, 2), 1);
  // speeding up coarsens at once
  assert.equal(minSplitLevel(cut * 1.05, sp, sz, L, 1), 2);
});

test('look-ahead: the point AHEAD_S seconds along the motion, capped; none when standing still', () => {
  const m = fly(new Motion(), 100, 120), cam = P(R, 0, m.z), a = P(0, 0, 0), mid = P(0, 0, 0);
  assert.ok(lookAhead(cam, m, a, mid));
  assert.ok(Math.abs(a.z - cam.z - 100 * AHEAD_S) < 2 && Math.abs(a.x - R) < 1e-6);
  assert.ok(Math.abs(mid.z - cam.z - 50 * AHEAD_S) < 1);
  const o = fly(new Motion(), 3e6, 60);
  lookAhead(P(R, 0, o.z), o, a, mid);
  assert.ok(Math.abs(a.z - o.z - AHEAD_MAX) < 1e3, 'orbit speeds look at most AHEAD_MAX ahead');
  assert.equal(lookAhead(cam, new Motion(), a, mid), false);
});

test('priority: chunks ahead come before equally far chunks behind; nearest first otherwise', () => {
  const m = fly(new Motion(), 200, 120), cam = P(R, 0, m.z), a = P(0, 0, 0), mid = P(0, 0, 0);
  lookAhead(cam, m, a, mid);
  const s = 64, box = (dz) => [R - s / 2, -s / 2, cam.z + dz - s / 2, s];
  const pAhead = priority(...box(250), cam, mid, a, m), pBehind = priority(...box(-250), cam, mid, a, m);
  assert.ok(pAhead < pBehind, `ahead ${pAhead} vs behind ${pBehind}`);
  // the chunk the camera will be in within AHEAD_S counts as near as the one it is in
  assert.equal(effDist(...box(200 * AHEAD_S), cam, mid, a), 0);
  assert.equal(priority(...box(0), cam, mid, a, m), 0);
  // standing still: plain distance in chunk sizes, as before (nearest first, coarse before fine at equal ratio)
  const still = new Motion();
  assert.equal(priority(...box(250), cam, mid, null, still), priority(...box(-250), cam, mid, null, still));
  assert.ok(priority(R + 100, 0, cam.z, 32, cam, mid, null, still) > priority(R + 100, 0, cam.z, 256, cam, mid, null, still));
});

test('worker affinity: picks a candidate touching a recent chunk of the same level, else the first', () => {
  const c = [{ l: 2, x: 0, y: 0, z: 0 }, { l: 2, x: 9, y: 9, z: 9 }, { l: 2, x: 5, y: 6, z: 7 }];
  assert.equal(pickForWorker(c, 3, [{ l: 2, x: 4, y: 7, z: 8 }]), 2);
  assert.equal(pickForWorker(c, 3, [{ l: 3, x: 4, y: 7, z: 8 }]), 0); // another level: no shared lattice nodes
  assert.equal(pickForWorker(c, 2, [{ l: 2, x: 4, y: 7, z: 8 }]), 0); // only the first n are candidates
  assert.equal(pickForWorker(c, 3, []), 0);
});

test('worker count: one or two cores kept free, at most 8', () => {
  assert.equal(workerCount(4), 3);
  assert.equal(workerCount(8), 6);
  assert.equal(workerCount(12), 8);
  assert.equal(workerCount(16), 8);
  assert.equal(workerCount(2), 2);
  assert.equal(workerCount(undefined), 3);
});

test('height lattice cache: cached nodes equal fresh calls, any order, past the cache size', () => {
  let calls = 0;
  // a stand-in shape: any deterministic function of the direction and the detail
  const shape = { map: {}, heightWater(x, y, z, mw, out) { calls++; out[0] = 1000 * Math.sin(9e3 * x + 7e3 * y) + mw; out[1] = 3 * z; return out; } };
  const L1 = new Lattice(shape), out = [0, 0], ref = [0, 0];
  const pts = []; // a patch ~4 km across
  for (let i = 0; i < 400; i++) { const a = i * 3e-6, b = i * 5e-6; pts.push([Math.cos(a) * R, Math.sin(b) * R * 0.3, Math.sin(a) * R]); }
  for (const d of [0.5, 1, 64]) for (const p of pts) {
    new Lattice(shape).heightWater(p[0], p[1], p[2], d, ref);      // fresh lattice: no cache
    L1.heightWater(p[0], p[1], p[2], d, out);
    assert.equal(out[0], ref[0]); assert.equal(out[1], ref[1]);
  }
  const before = calls;
  for (const p of pts) L1.heightWater(p[0], p[1], p[2], 1, out);  // all cached now
  assert.equal(calls, before);
  // a new world map clears the cache
  shape.map = {}; L1.begin(0, 0, 0, 1, 1, 1);
  L1.heightWater(pts[0][0], pts[0][1], pts[0][2], 1, out);
  assert.ok(calls > before);
  // the cache stays bounded
  for (let i = 0; i < 3000; i++) L1.heightWater(R, i * 37, -i * 53, 0.5 * (1 + (i % 4)), out);
  assert.ok(L1.tiles.size <= TILE_MAX);
});
