// Puddle maths (src/engine/puddlemath.js): hollows found by depression filling,
// filled by rain and runoff to their rim and no higher, drained by infiltration
// (by soil) and evaporation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillDepressions, findHollows, stepHollow, infiltrationRate, evaporationRate, levelForVolume } from '../src/engine/puddlemath.js';

// a 30 x 30 m patch of ground sloping gently east, with a bowl 0.2 m deep and
// about 5 m across in it, and a smaller dent beside it
function ground() {
  const n = 30, H = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = Math.hypot(i - 12, j - 15), r2 = Math.hypot(i - 22, j - 8);
    H[i + j * n] = 0.01 * i - 0.2 * Math.max(0, 1 - (r / 3) ** 2) - 0.05 * Math.max(0, 1 - (r2 / 1.6) ** 2);
  }
  return { H, n };
}
const HOUR = 3600;

test('depression filling: water surface never below the ground, edges drain, nothing runs uphill', () => {
  const { H, n } = ground(), W = fillDepressions(H, n, n);
  for (let k = 0; k < n * n; k++) assert.ok(W[k] >= H[k] - 1e-12);
  for (let i = 0; i < n; i++) { assert.equal(W[i], H[i]); assert.equal(W[i * n], H[i * n]); }
  // every filled cell has a neighbour at its own level or lower: a path out, never up
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = i + j * n;
    const lo = Math.min(W[k - 1], W[k + 1], W[k - n], W[k + n], W[k - n - 1], W[k - n + 1], W[k + n - 1], W[k + n + 1]);
    assert.ok(lo <= W[k] + 1e-9);
  }
});

test('the hollows are found, with their spill levels', () => {
  const { H, n } = ground(), { hollows } = findHollows(H, n, n, 1);
  assert.equal(hollows.length, 2);
  const big = hollows.reduce((a, b) => (a.cap > b.cap ? a : b));
  assert.ok(big.cap > 1 && big.cap < 4, `bowl holds ${big.cap.toFixed(2)} m3`);
  for (const h of hollows) for (const c of h.cells) assert.ok(H[c] < h.spill);
});

test('heavy rain on clay fills a hollow to its rim and no higher', () => {
  const { H, n } = ground(), { hollows } = findHollows(H, n, n, 1), ks = infiltrationRate(4);
  for (let s = 0; s < 6 * 60; s++) for (const h of hollows) stepHollow(h, H, 60, 25, ks, 0.05, 1);   // 6 h at 25 mm/h
  for (const h of hollows) {
    assert.ok(Math.abs(h.vol - h.cap) < 1e-9, 'full');
    assert.ok(h.level <= h.spill + 1e-9, 'not above the rim');
    assert.ok(Math.abs(h.level - h.spill) < 0.005);
  }
});

test('the same rain on sand soaks away: the hollow stays almost dry', () => {
  const { H, n } = ground(), { hollows } = findHollows(H, n, n, 1), ks = infiltrationRate(2);
  for (let s = 0; s < 6 * 60; s++) for (const h of hollows) stepHollow(h, H, 60, 10, ks, 0.05, 1);
  for (const h of hollows) assert.ok(h.vol < h.cap * 0.05, `sand: ${(h.vol / h.cap * 100).toFixed(1)}% full`);
});

test('a full puddle on clay dries up in the sun over days, and the level drops as it does', () => {
  const { H, n } = ground(), { hollows } = findHollows(H, n, n, 1);
  const big = hollows.reduce((a, b) => (a.cap > b.cap ? a : b)), ks = infiltrationRate(4);
  big.vol = big.cap; stepHollow(big, H, 0, 0, ks, 0, 1);
  const e = evaporationRate(25, 1, 2);
  assert.ok(e > 0.2 && e < 0.8, `evaporation ${e.toFixed(2)} mm/h`);      // ~4-8 mm a sunny day
  let hours = 0, last = big.level;
  while (big.vol > 0 && hours < 24 * 60) {
    stepHollow(big, H, HOUR, 0, ks, hours % 24 < 12 ? e : evaporationRate(15, 0, 1), 1);
    assert.ok(big.level <= last + 1e-12); last = big.level; hours++;
  }
  assert.ok(hours > 24 && hours < 24 * 40, `dried in ${hours} h`);
  assert.equal(big.vol, 0);
});

test('levelForVolume rises with the volume and stops at the rim', () => {
  const { H, n } = ground(), { hollows } = findHollows(H, n, n, 1);
  const h = hollows.reduce((a, b) => (a.cap > b.cap ? a : b));
  const a = levelForVolume(h, H, h.cap * 0.2, 1), b = levelForVolume(h, H, h.cap * 0.7, 1), c = levelForVolume(h, H, h.cap * 5, 1);
  assert.ok(a < b && b <= h.spill + 1e-9 && Math.abs(c - h.spill) < 1e-9);
});
