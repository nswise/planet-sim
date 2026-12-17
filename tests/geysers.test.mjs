import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid } from '../src/engine/tectonics.js';
import { findThermalVents, geyserEruption } from '../src/engine/geysermath.js';
import { R } from '../src/engine/planet.js';

const GRID = buildGrid(8);
function makeMap(f = {}) {
  const n = GRID.n, fill = (v) => new Float32Array(n).fill(v);
  return {
    ...GRID,
    height: fill(f.height ?? 300),
    volc: fill(f.volc ?? 0),
    tidal: fill(f.tidal ?? 1),
  };
}

test('geyserEruption: bounded 0..1, periodic eruptions and calm intervals', () => {
  let peak = 0, calm = 0;
  for (let t = 0; t < 120; t += 0.5) {
    const v = geyserEruption(t, 60, 0.2);
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `out of bounds: ${v}`);
    if (v > 0.9) peak++;
    if (v === 0) calm++;
  }
  assert.ok(peak > 5, 'geyser should reach peak eruption');
  assert.ok(calm > 100, 'geyser should spend most of its cycle simmering calmly');
});

test('findThermalVents: deterministic, finds vents on hot volcanic land and none in cold sea', () => {
  const coldSea = makeMap({ height: -800, volc: 0.0, tidal: 1.0 });
  const hotLand = makeMap({ height: 350, volc: 0.85, tidal: 7.5 });

  // Scan a few equatorial points to verify vents appear on hot land and never in cold sea
  let foundHot = 0;
  for (let k = 0; k < 20; k++) {
    const ang = k * 0.002;
    const p = { x: Math.cos(ang) * R, y: 0.1 * R, z: Math.sin(ang) * R };
    const len = Math.hypot(p.x, p.y, p.z);
    p.x = (p.x / len) * R; p.y = (p.y / len) * R; p.z = (p.z / len) * R;

    assert.equal(findThermalVents(coldSea, 'Talveno', p, 1200).length, 0);
    const a = findThermalVents(hotLand, 'Talveno', p, 2400);
    const b = findThermalVents(hotLand, 'Talveno', p, 2400);
    assert.deepEqual(a, b, 'findThermalVents must be deterministic');
    foundHot += a.length;
    for (const v of a) {
      assert.ok(v.kind === 0 || v.kind === 1 || v.kind === 2);
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
      assert.ok(v.period >= 48 && v.period <= 90);
    }
  }
  assert.ok(foundHot > 0, 'hot volcanic land should produce thermal vents');
});
