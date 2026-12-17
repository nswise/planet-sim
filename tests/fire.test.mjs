// Wildfire maths (src/engine/firemath.js): cells, fuel, Rothermel spread rates
// against Anderson's (1982) published figures, wind, slope, wet fuel, rain, and
// fire on a grid stopping at bare ground and water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { R } from '../src/engine/planet.js';
import { TYPES } from '../src/engine/placement.js';
import {
  CELL, cellKey, cellDir, neighbourKeys, encodeKeys, decodeKeys, FUEL, FUELS, fuelOfType, combineFuel,
  fuelMoisture, canBurn, midflame, spreadRate, crownRate, extinguishSeconds, arrivalTimes,
} from '../src/engine/firemath.js';

const KMH = 3.6;

test('cells: a key round-trips to its place, and has 8 distinct neighbours about one cell away', () => {
  for (const d of [[0.3, 0.8, -0.52], [-0.9, 0.1, 0.42], [0.01, -0.99, 0.12], [0.6, 0.6, 0.53]]) {
    const l = Math.hypot(...d), p = d.map((v) => (v / l) * (R + 120));
    const k = cellKey(p[0], p[1], p[2], R), dir = cellDir(k, R);
    const off = Math.hypot(dir[0] * R - (p[0] / (R + 120)) * R, dir[1] * R - (p[1] / (R + 120)) * R, dir[2] * R - (p[2] / (R + 120)) * R);
    assert.ok(off < CELL * 1.5, `cell centre ${off.toFixed(2)} m from the point`);
    const nb = neighbourKeys(k, R);
    assert.equal(new Set(nb).size, 8);
    for (const n of nb) {
      const q = cellDir(n, R), dd = Math.hypot((q[0] - dir[0]) * R, (q[1] - dir[1]) * R, (q[2] - dir[2]) * R);
      // 1.4-2.8 m on a face; up to ~2 cells across a cube edge, where the grids meet unaligned
      assert.ok(dd > CELL * 0.5 && dd < CELL * 2, `neighbour ${dd.toFixed(2)} m away`);
    }
  }
});

test('burnt cells save and load unchanged', () => {
  const keys = new Set();
  for (let i = 0; i < 500; i++) keys.add(cellKey(Math.sin(i) * R, Math.cos(i * 1.3) * R, (i % 7) * 1000, R));
  assert.deepEqual(new Set(decodeKeys(encodeKeys(keys))), keys);
});

test('fuel: grass and litter burn; water, tidal plants, cacti and bare ground do not', () => {
  const by = (n) => TYPES.find((t) => t.name === n);
  assert.equal(fuelOfType(by('Grass')), FUEL.GRASS);
  assert.equal(fuelOfType(by('Spruce')), FUEL.LITTER_TIMBER);
  assert.equal(fuelOfType(by('Oak')), FUEL.LITTER_HARDWOOD);
  for (const t of TYPES.filter((t) => t.water || t.tidal)) assert.equal(fuelOfType(t), 0, t.name);
  assert.equal(fuelOfType(by('Cactus')), 0);
  assert.equal(fuelOfType(by('Reeds')), 0);
  assert.equal(fuelOfType(null), 0);              // no plant: rock, sand, snow
  assert.equal(combineFuel(FUEL.GRASS, FUEL.LITTER_TIMBER), FUEL.TIMBER_GRASS);
});

test('rates match Anderson (1982) at 5 mi/h midflame wind and 8% moisture', () => {
  // published: FM1 78 ch/h, FM3 104, FM8 1.6, FM10 7.9 (1 ch/h = 20.1168 m/h)
  for (const [f, ch] of [[1, 78], [3, 104], [8, 1.6], [10, 7.9]]) {
    const r = spreadRate(f, 2.235, 0, 0.08), ref = (ch * 20.1168) / 3600;
    assert.ok(Math.abs(r / ref - 1) < 0.1, `FM${f}: ${r.toFixed(4)} m/s vs ${ref.toFixed(4)}`);
  }
  // grass with no wind crawls; before a strong 15 m/s wind it runs several km/h
  assert.ok(spreadRate(1, 0, 0, 0.06) * KMH < 0.3);
  const gale = spreadRate(1, midflame(15, false), 0, 0.06) * KMH;
  assert.ok(gale > 2 && gale < 15, `grass in a gale ${gale.toFixed(1)} km/h`);
  // litter under trees: tens to a couple of hundred metres an hour
  const lit = spreadRate(10, midflame(10, true), 0, 0.08) * 1000 * KMH;
  assert.ok(lit > 15 && lit < 300, `forest litter ${lit.toFixed(0)} m/h`);
  // crown fire: about 1 km/h in a 10 m/s wind, none in a light wind or damp fuel
  const cr = crownRate(10, 0, 0.08) * KMH;
  assert.ok(cr > 0.5 && cr < 3, `crown ${cr.toFixed(2)} km/h`);
  assert.equal(crownRate(2, 0, 0.08), 0);
  assert.equal(crownRate(10, 0, 0.14), 0);
});

test('faster downwind and upslope, slower upwind; downhill gets no help', () => {
  const flat = spreadRate(1, 0, 0, 0.06);
  assert.ok(spreadRate(1, 3, 0, 0.06) > 5 * flat);
  assert.ok(spreadRate(1, -3, 0, 0.06) < flat);
  assert.ok(spreadRate(10, 0, 0.5, 0.06) > 2 * spreadRate(10, 0, 0, 0.06));     // 27 degrees up
  assert.equal(spreadRate(10, 0, -0.5, 0.06), spreadRate(10, 0, 0, 0.06));
});

test('wet fuel slows the fire, and at its moisture of extinction stops it', () => {
  for (const f of [1, 2, 8, 10]) {
    const Mx = FUELS[f].Mx;
    assert.ok(spreadRate(f, 2, 0, 0.04) > spreadRate(f, 2, 0, Mx * 0.6), `FM${f}`);
    assert.equal(spreadRate(f, 2, 0, Mx), 0);
    assert.equal(canBurn(f, Mx), false);
    assert.equal(canBurn(f, 0.05), true);
  }
  // a hot dry afternoon: grass burns; after rain on wet ground nothing does
  assert.ok(canBurn(FUEL.GRASS, fuelMoisture(28, 0.25, 0, 0)));
  const soaked = fuelMoisture(18, 0.7, 0.8, 4);
  for (const f of [1, 2, 3, 5, 8, 9, 10]) assert.equal(canBurn(f, soaked), false, `FM${f} in the rain`);
});

test('rain puts burning fuel out: grass in seconds, trees in a minute or two', () => {
  assert.ok(extinguishSeconds(FUEL.GRASS, 5, 0) < 20);
  const tree = extinguishSeconds(FUEL.LITTER_TIMBER, 5, 1);
  assert.ok(tree > 20 && tree < 300);
  assert.ok(extinguishSeconds(FUEL.GRASS, 20, 0) < extinguishSeconds(FUEL.GRASS, 1, 0));   // heavier rain, quicker
});

// a 61 x 61 grid of 2 m cells, all grass unless changed
const NX = 61, MID = 30 * NX + 30;
const grass = () => new Uint8Array(NX * NX).fill(FUEL.GRASS);
const reach = (T, t) => { let n = 0; for (const v of T) if (v <= t) n++; return n; };

test('on a grid: the head runs downwind much farther than the back burns upwind', () => {
  const T = arrivalTimes(grass(), NX, NX, MID, { wind: [8, 0], M: 0.06 });
  const east = T[MID + 20], west = T[MID - 20];
  assert.ok(east * 4 < west, `40 m downwind in ${east.toFixed(0)} s, upwind ${west.toFixed(0)} s`);
});

test('on a grid: faster up a slope than down it', () => {
  const h = new Float64Array(NX * NX);
  for (let j = 0; j < NX; j++) for (let i = 0; i < NX; i++) h[i + j * NX] = j * 2 * 0.5;    // rising northwards, 1 in 2
  const T = arrivalTimes(grass(), NX, NX, MID, { h, M: 0.06 });
  assert.ok(T[MID + 20 * NX] * 2 < T[MID - 20 * NX]);
});

test('on a grid: fire stops at a stream or bare rock, and wet fuel burns slower', () => {
  const f = grass();
  for (let j = 0; j < NX; j++) f[40 + j * NX] = 0;             // a 2 m stream running north-south, 20 m east
  const T = arrivalTimes(f, NX, NX, MID, { wind: [10, 0], M: 0.06 });
  assert.ok(T[39 + 30 * NX] < Infinity);
  for (let j = 0; j < NX; j++) for (let i = 40; i < NX; i++) assert.equal(T[i + j * NX], Infinity);
  const dry = arrivalTimes(grass(), NX, NX, MID, { wind: [3, 0], M: 0.05 })[MID + 10];
  const damp = arrivalTimes(grass(), NX, NX, MID, { wind: [3, 0], M: 0.10 })[MID + 10];
  assert.ok(damp > dry * 1.4, `20 m downwind: ${dry.toFixed(0)} s dry, ${damp.toFixed(0)} s damp`);
  assert.equal(reach(arrivalTimes(grass(), NX, NX, MID, { M: 0.13 }), 1e9), 0);   // past grass's 12%
});
