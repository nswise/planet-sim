// Gloam, the winds of magic (src/engine/gloam.js, GLOAM.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gloamAt, magneticField, fieldFlow, winkSurge, gloamVisibility, riteMultiplier, GloamWell, attentionWord,
  compassDrift, setAuroraActivity, setGloamSeed, stormAt, SYNODIC_HOURS, GLOAM,
} from '../src/engine/gloam.js';
import { nextEclipse } from '../src/engine/sky.js';
import { DAY_HOURS } from '../src/environment.js';
import { setRiteMultiplier, getRiteMultiplier, baseDigRate, fellSeconds, RITE_MUL } from '../src/engine/digrates.js';
import { MineralId as M } from '../src/engine/minerals.js';

const R = 3390e3, D = Math.PI / 180;
const at = (la, lo, h = 0) => ({ x: (R + h) * Math.cos(la * D) * Math.cos(lo * D), y: (R + h) * Math.sin(la * D), z: (R + h) * Math.cos(la * D) * Math.sin(lo * D) });
// mean strength over a set of places and many times (well away from eclipses)
const ECL = nextEclipse(0);
const quietTimes = [];
for (let k = 0; k < 24; k++) {
  const t = 2 + k * 2.37;
  if (Math.abs(t - ECL.peak) > 4) quietTimes.push(t);
}
function mean(places, times = quietTimes) {
  let s = 0, n = 0;
  for (const [la, lo] of places) for (const t of times) { s += gloamAt(at(la, lo), t).strength; n++; }
  return s / n;
}
const ring = (la, step = 15) => { const o = []; for (let lo = -180; lo < 180; lo += step) o.push([la, lo]); return o; };

test('the giant\'s field: a dipole of tens of nT, wobbling once per synodic period', () => {
  assert.ok(SYNODIC_HOURS > 12 && SYNODIC_HOURS < 14, `synodic ${SYNODIC_HOURS}`);
  const b = [0, 0, 0];
  const nT = magneticField(at(0, 0), 10, b);
  assert.ok(nT > 50 && nT < 250, `field ${nT} nT`);
  assert.ok(Math.abs(Math.hypot(...b) - 1) < 1e-9);
  assert.ok(b[1] < -0.8, 'at the moon (the giant\'s magnetic equator) the field points roughly south');
  // the tilt sweeps it round: same place, half a synodic period later, a different direction
  const b2 = [0, 0, 0]; magneticField(at(0, 0), 10 + SYNODIC_HOURS / 2, b2);
  assert.ok(Math.abs(b[0] - b2[0]) + Math.abs(b[2] - b2[2]) > 0.1);
  // and back again after a whole period
  const b3 = [0, 0, 0]; magneticField(at(0, 0), 10 + SYNODIC_HOURS, b3);
  assert.ok(Math.abs(b[0] - b3[0]) + Math.abs(b[1] - b3[1]) + Math.abs(b[2] - b3[2]) < 1e-9);
});

test('stronger on the Watched Hemisphere than on the Far Side', () => {
  const lats = [-50, -30, -10, 10, 30, 50];
  const watched = [], far = [];
  for (const la of lats) for (const lo of [-30, -15, 0, 15, 30]) { watched.push([la, lo]); far.push([la, lo + 180]); }
  const w = mean(watched), f = mean(far);
  assert.ok(w > f * 1.6, `watched ${w.toFixed(3)} vs far ${f.toFixed(3)}`);
  assert.ok(f < 0.35, `Far Side Gloam is thin: ${f.toFixed(3)}`);
  // and strongest of all under the Eye
  assert.ok(mean([[0, 0]]) > w);
});

test('higher at high latitude (under the aurora) than at mid-latitudes, on average', () => {
  const high = mean([...ring(70), ...ring(-70)]), mid = mean([...ring(35), ...ring(-35)]);
  assert.ok(high > mid * 1.15, `70 deg ${high.toFixed(3)} vs 35 deg ${mid.toFixed(3)}`);
  // and an aurora storm thickens it there
  setAuroraActivity(() => 1);
  const stormy = mean(ring(70));
  setAuroraActivity(() => 0);
  const calm = mean(ring(70));
  setAuroraActivity(null);
  assert.ok(stormy > calm + 0.1, `storm ${stormy.toFixed(3)} vs calm ${calm.toFixed(3)}`);
  assert.equal(stormAt(5), 0.35);
});

test('tidal corridors and vents and caves add to it', () => {
  // the equatorial corridor beats the same longitude at 30 deg, on the Far Side too (no Eye there)
  assert.ok(mean([[0, 180], [0, 160], [0, -160]]) > mean([[30, 180], [30, 160], [30, -160]]));
  const p = at(40, 120), t = 11;
  const s0 = gloamAt(p, t).strength, sv = gloamAt(p, t, { vent: 1 }).strength, sc = gloamAt(p, t, { cave: 1 }).strength;
  assert.ok(sv > s0 + 0.1 && sc > s0 + 0.05);
});

test('surges in the Wink (the blood-eclipse), lingering a while after it', () => {
  const p = at(0, 0), e = ECL;
  assert.ok(e && e.depth > 0.9);
  const before = gloamAt(p, e.start - 6).strength, peak = gloamAt(p, e.peak).strength;
  assert.equal(winkSurge(p, e.peak), 1);
  assert.ok(peak > before + 0.12, `peak ${peak.toFixed(3)} vs before ${before.toFixed(3)}`);
  assert.ok(peak > 0.85);
  assert.ok(winkSurge(p, e.end + 0.4) > 0.2, 'it lingers just after the giant uncovers the sun');
  assert.equal(winkSurge(p, e.end + 3), 0);
  assert.equal(winkSurge(p, e.peak + DAY_HOURS / 2), 0);
});

test('the wind runs down the field lines along the ground', () => {
  const t = 20, b = [0, 0, 0], f = [0, 0, 0];
  for (const [la, lo] of [[50, 0], [-50, 0], [30, 120], [-30, -150], [65, 60]]) {
    const p = at(la, lo), r = Math.hypot(p.x, p.y, p.z), u = [p.x / r, p.y / r, p.z / r];
    magneticField(p, t, b);
    const dip = fieldFlow(u[0], u[1], u[2], b, f);
    // along the ground
    assert.ok(Math.abs(f[0] * u[0] + f[1] * u[1] + f[2] * u[2]) < 1e-9);
    // along the field line's horizontal part, running downhill along it
    const bh = [b[0] - dip * u[0], b[1] - dip * u[1], b[2] - dip * u[2]];
    const fl = Math.hypot(...f), bl = Math.hypot(...bh);
    const cos = (f[0] * bh[0] + f[1] * bh[1] + f[2] * bh[2]) / (fl * bl);
    assert.ok(Math.abs(Math.abs(cos) - 1) < 1e-9, 'parallel to the field line');
    assert.ok(Math.sign(cos) === -Math.sign(dip), 'down the line');
    // away from the magnetic poles: in the north it heads south, in the south north
    assert.ok(Math.sign(f[1]) === -Math.sign(la), `lat ${la}: ${f}`);
    // the full Gloam wind (field + plasma drift, calm air) still follows the field line closely
    const g = gloamAt(p, t);
    const c2 = (g.dir[0] * f[0] + g.dir[1] * f[1] + g.dir[2] * f[2]) / fl;
    assert.ok(c2 > 0.75, `lat ${la} lon ${lo}: cos ${c2.toFixed(3)}`);
    assert.ok(Math.abs(g.dir[0] * u[0] + g.dir[1] * u[1] + g.dir[2] * u[2]) < 1e-9);
  }
  // the ordinary wind bends it: a strong east wind pulls it east
  const p = at(40, 30), r = Math.hypot(p.x, p.y, p.z), U = [p.x / r, p.y / r, p.z / r];
  let N = [-U[0] * U[1], 1 - U[1] * U[1], -U[2] * U[1]]; const nl = Math.hypot(...N); N = N.map((x) => x / nl);
  const E = [N[1] * U[2] - N[2] * U[1], N[2] * U[0] - N[0] * U[2], N[0] * U[1] - N[1] * U[0]];
  const calm = gloamAt(p, t, { N, E }), windy = gloamAt(p, t, { N, E, windE: 20, windN: 0 });
  const east = (d) => d[0] * E[0] + d[1] * E[1] + d[2] * E[2];
  assert.ok(east(windy.dir) > east(calm.dir) + 0.3);
  assert.ok(windy.speed > calm.speed);
});

test('deterministic for a seed and place and time; another seed moves the pockets', () => {
  const p = at(23, 47), t = 33.3;
  const a = gloamAt(p, t), b = gloamAt(p, t);
  assert.equal(a.strength, b.strength);
  assert.deepEqual(a.dir, b.dir);
  setGloamSeed('Elsewhere');
  const c = gloamAt(p, t);
  setGloamSeed('Talveno');
  assert.equal(gloamAt(p, t).strength, a.strength);
  assert.notEqual(c.strength, a.strength);
  // it flows: the same place changes with time
  assert.notEqual(gloamAt(p, t + 0.5).strength, a.strength);
  assert.ok(a.strength >= 0 && a.strength <= 1);
});

test('faint by day, clear at night, in caves and in the Wink', () => {
  const day = gloamVisibility(0.8), night = gloamVisibility(-0.5);
  assert.ok(day < 0.2 && night > 0.95);
  assert.ok(gloamVisibility(0.8, 1) > 0.95);
  assert.ok(gloamVisibility(0.8, 0, 1) > 0.95);
});

test('the Earth Rite: x10 in thin Gloam up to x60 in a Wink surge', () => {
  assert.equal(riteMultiplier(0), 10);
  assert.equal(riteMultiplier(1), 60);
  assert.equal(riteMultiplier(2), 60);
  const far = riteMultiplier(gloamAt(at(20, 175), quietTimes[3]).strength);
  const wink = riteMultiplier(gloamAt(at(0, 0), ECL.peak).strength);
  assert.ok(far < 20, `far side x${far.toFixed(1)}`);
  assert.ok(wink > 50, `wink x${wink.toFixed(1)}`);
  // it really drives the dig and fell rates (digrates.js)
  assert.equal(getRiteMultiplier(), RITE_MUL);
  setRiteMultiplier(wink);
  assert.ok(Math.abs(baseDigRate('rite', M.SOIL) - baseDigRate('shovel', M.SOIL) * wink) < 1e-12);
  assert.ok(Math.abs(fellSeconds('rite', 0.3) - 600 / wink) < 1e-9);
  setRiteMultiplier(NaN);
  assert.equal(getRiteMultiplier(), RITE_MUL);
});

test('drawing Gloam: a pool that thins and refills, and attention that is kept', () => {
  const w = new GloamWell();
  for (let i = 0; i < 100; i++) w.step(1, 1);
  assert.equal(w.pool, GLOAM.POOL);
  assert.equal(w.draw(5), 5);
  assert.equal(w.draw(1000), GLOAM.POOL - 5);
  assert.equal(w.draw(1), 0);
  assert.equal(w.attention, GLOAM.POOL);
  // thin Gloam holds less
  w.step(1000, 0.2);
  assert.ok(Math.abs(w.pool - GLOAM.POOL * 0.2) < 1e-9);
  // saved per planet
  const store = new Map(); const S = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  w.fp = 'abc'; w.save(S);
  const w2 = new GloamWell(); w2.load('abc', S);
  assert.equal(w2.attention, GLOAM.POOL);
  w2.load('other', S);
  assert.equal(w2.attention, 0);
  assert.equal(attentionWord(0), 'unheard');
  assert.equal(attentionWord(1000), 'the Eye turns');
});

test('the compass turns towards the Eye where Gloam pools', () => {
  assert.equal(compassDrift(1.2, 0), 0);
  assert.ok(Math.abs(compassDrift(1.2, 1) - 1.2 * 0.85) < 1e-12);
  // the short way round
  assert.ok(compassDrift(5.5, 1) < 0);
});

test('cheap enough to call every frame', () => {
  const t0 = performance.now();
  let s = 0;
  for (let i = 0; i < 5000; i++) s += gloamAt(at((i * 7) % 180 - 90, (i * 13) % 360 - 180), i * 0.01).strength;
  const us = ((performance.now() - t0) / 5000) * 1000;
  assert.ok(s > 0);
  assert.ok(us < 60, `${us.toFixed(1)} us per call`);
});
