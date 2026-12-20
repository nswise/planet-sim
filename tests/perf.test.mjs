// PERF (PERF.md): the pure helpers behind the speed fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { depthModeFrom, depthStep, translateAfter, shadowDue, castGrid } from '../src/engine/perfmath.js';
import { FrameGate, fpsCapFrom } from '../src/engine/pagecare.js';
import { FrameProfiler, PS, PS_NAMES } from '../src/engine/perf.js';
import { TriGrid } from '../src/engine/meshcontact.js';

test('depth mode: reversed by default, #depth=log for the old buffer', () => {
  assert.equal(depthModeFrom(''), 'rev');
  assert.equal(depthModeFrom('#seed=Talveno'), 'rev');
  assert.equal(depthModeFrom('#depth=log'), 'log');
  assert.equal(depthModeFrom('#seed=x&depth=log&alt=3'), 'log');
  assert.equal(depthModeFrom('#depth=rev'), 'rev');
});

test('depth resolution: reversed float beats a plain 24-bit buffer everywhere, matches log near and far', () => {
  const n = 0.2, f = 5e7;
  // at the feet: millimetres or better for all three
  for (const k of ['d24', 'log', 'revf32']) assert.ok(depthStep(k, 2, n, f) < 1e-3, k);
  // 2 km away a plain 24-bit buffer from 0.2 m can no longer tell a shore from the sea (~1.2 m)
  assert.ok(depthStep('d24', 2000, n, f) > 1);
  assert.ok(depthStep('revf32', 2000, n, f) < 0.001);
  // reversed float is within a factor of 2-ish of the log buffer from 1 m to the giant's distance
  for (const z of [1, 100, 1e4, 1e6, 4e7]) {
    const r = depthStep('revf32', z, n, f) / depthStep('log', z, n, f);
    assert.ok(r < 0.5, `z=${z} ratio ${r}`);
  }
  // and is relative: the same fraction of the distance at every range
  assert.ok(Math.abs(depthStep('revf32', 1e5, n, f) / 1e5 - depthStep('revf32', 10, n, f) / 10) < 1e-12);
});

test('shadow matrix moved with the camera keeps a still point where it was', () => {
  // any affine-ish 4x4 (column-major), like an orthographic shadow matrix
  const m = [0.002, 0.0003, 0.0001, 0, -0.0004, 0.0019, 0.0002, 0, 0.0001, -0.0002, 0.0001, 0, 0.5, 0.48, 0.3, 1];
  const apply = (M, x, y, z) => [0, 1, 2, 3].map((r) => M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r]);
  const P = [3390000.5, 1200.25, -4500.75];       // a still point, m from the centre
  const cam0 = [3389990, 1190, -4510], cam1 = [3389993.4, 1191.2, -4508.1];
  const at0 = apply(m, P[0] - cam0[0], P[1] - cam0[1], P[2] - cam0[2]);
  const moved = translateAfter(m, cam1[0] - cam0[0], cam1[1] - cam0[1], cam1[2] - cam0[2], new Array(16));
  const at1 = apply(moved, P[0] - cam1[0], P[1] - cam1[1], P[2] - cam1[2]);
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(at0[i] - at1[i]) < 1e-9, `${i}: ${at0[i]} vs ${at1[i]}`);
  // in place works too, and the rotation part is untouched
  const m2 = m.slice();
  translateAfter(m2, 1, 2, 3, m2);
  for (let i = 0; i < 12; i++) assert.equal(m2[i], m[i]);
});

test('shadow redraw: steady rate, plus at once on a big move or a turning sun', () => {
  const base = { since: 1, every: 2, moved: 0.1, half: 220, sunTurn: 0, fresh: false };
  assert.equal(shadowDue(base), false);
  assert.equal(shadowDue({ ...base, since: 2 }), true);
  assert.equal(shadowDue({ ...base, fresh: true }), true);
  assert.equal(shadowDue({ ...base, moved: 30 }), true);       // 220 m box: redraw after ~26 m
  assert.equal(shadowDue({ ...base, sunTurn: 0.01 }), true);   // 1 h/s time: the sun turns fast
  // walking (5 m/s) and running never trip the distance rule between steady redraws
  assert.equal(shadowDue({ ...base, moved: 0.2 }), false);
});

test('frame cap: off by default, lets through about maxFps a second', () => {
  assert.equal(fpsCapFrom(''), 0);
  assert.equal(fpsCapFrom('#fps=60'), 60);
  assert.equal(fpsCapFrom('#fps=5'), 0);           // silly values ignored
  const free = new FrameGate(0);
  for (let t = 0; t < 100; t += 7) assert.equal(free.ready(t), true);
  for (const [hz, cap] of [[144, 60], [120, 60], [60, 60], [144, 72]]) {
    const g = new FrameGate(cap);
    let drawn = 0;
    for (let i = 0; i < hz * 10; i++) if (g.ready(i * 1000 / hz)) drawn++;
    const rate = drawn / 10;
    assert.ok(Math.abs(rate - Math.min(cap, hz)) <= 1.5, `${hz} Hz display, cap ${cap}: ${rate}`);
  }
});

// a bumpy little ground patch: a grid of triangles, wound so they face +y
function patch(nx = 24, size = 16) {
  const pos = [], idx = [], nrm = [];
  const h = (x, z) => Math.sin(x * 0.7) * 0.6 + Math.cos(z * 0.5) * 0.4;
  for (let j = 0; j <= nx; j++) for (let i = 0; i <= nx; i++) {
    const x = (i / nx) * size, z = (j / nx) * size;
    pos.push(x, 4 + h(x, z), z); nrm.push(0, 1, 0);
  }
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), nrm: new Float32Array(nrm) };
}

// every triangle, the slow way (what three.js's Raycaster does), front faces only
function brute(g, o, d, near, far) {
  let best = Infinity;
  for (let t = 0; t < g.nT; t++) {
    const tv = g.tv, k = t * 9, fn = g.fn;
    if (d[0] * fn[t * 3] + d[1] * fn[t * 3 + 1] + d[2] * fn[t * 3 + 2] >= 0) continue;
    const e1 = [tv[k + 3] - tv[k], tv[k + 4] - tv[k + 1], tv[k + 5] - tv[k + 2]];
    const e2 = [tv[k + 6] - tv[k], tv[k + 7] - tv[k + 1], tv[k + 8] - tv[k + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const tt = [o[0] - tv[k], o[1] - tv[k + 1], o[2] - tv[k + 2]];
    const u = (tt[0] * p[0] + tt[1] * p[1] + tt[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [tt[1] * e1[2] - tt[2] * e1[1], tt[2] * e1[0] - tt[0] * e1[2], tt[0] * e1[1] - tt[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const s = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (s >= near && s <= far && s < best) best = s;
  }
  return best === Infinity ? -1 : best;
}

test('bucketed raycast finds the same nearest hit as testing every triangle', () => {
  const P = patch();
  const g = new TriGrid(P.pos, P.idx, P.nrm);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let hits = 0;
  const res = { s: 0, t: 0 };
  for (let k = 0; k < 2000; k++) {
    const o = [rnd() * 20 - 2, rnd() * 10 - 1, rnd() * 20 - 2];
    let d = [rnd() * 2 - 1, rnd() * 2 - 1.3, rnd() * 2 - 1];
    const l = Math.hypot(...d); d = d.map((v) => v / l);
    const near = rnd() * 0.1, far = [0.6, 3, 30][k % 3];
    const want = brute(g, o, d, near, far);
    const got = castGrid(g, o[0], o[1], o[2], d[0], d[1], d[2], near, far, res) ? res.s : -1;
    if (want >= 0) hits++;
    assert.ok(Math.abs(want - got) < 1e-6, `ray ${k}: brute ${want} grid ${got}`);
  }
  assert.ok(hits > 100, `enough rays hit (${hits})`);
  // straight down from above finds the ground; straight up from above finds nothing (back faces)
  assert.ok(castGrid(g, 8, 9, 8, 0, -1, 0, 0, 30, res) && Math.abs(res.s - (9 - (4 + Math.sin(8 * 0.7) * 0.6 + Math.cos(8 * 0.5) * 0.4))) < 0.05);
  assert.equal(castGrid(g, 8, 9, 8, 0, 1, 0, 0, 30, res), false);
  assert.equal(castGrid(g, 8, 2, 8, 0, 1, 0, 0, 30, res), false);   // from under the ground: its back
});

test('profiler: averages per system over a window, no work on an empty frame', () => {
  const p = new FrameProfiler(null);
  assert.equal(PS_NAMES.length, Object.keys(PS).length);
  let t = 1000;
  const realNow = performance.now;
  try {
    performance.now = () => t;
    for (let f = 0; f < 70; f++) {
      p.begin(t);
      t += 2; p.lap(PS.terrain);
      t += 1; p.lap(PS.render);
      t += 13.67;
      p.end(null, f % 2 === 0);
    }
  } finally { performance.now = realNow; }
  const s = p.snapshot();
  assert.ok(Math.abs(s.systems.terrain.ms - 2) < 1e-6);
  assert.ok(Math.abs(s.systems.render.ms - 1) < 1e-6);
  assert.ok(Math.abs(s.fps - 60) <= 1, `fps ${s.fps}`);
  assert.ok(s.shadowRedrawsPerS > 25 && s.shadowRedrawsPerS < 35);
  assert.equal(s.gpuMs, null);   // no GPU timer in node
  assert.match(p.hudHtml(), /terrain 2\.0/);
});

test('light pool picks the nearest lights, keeps a current one in a near tie', async () => {
  const { pickLights } = await import('../src/engine/perfmath.js');
  const C = [['a', 50], ['b', -20], ['c', 5], ['d', 4], ['e', 100], ['f', -1]];
  const set = new Set();
  pickLights(C, C.length, 3, set);
  assert.deepEqual([...set].sort(), ['b', 'd', 'f']);
  // c moves 1 m nearer than d: d stays (3 m of hysteresis); 4 m nearer: c takes over
  C[2][1] = 3;
  pickLights(C, C.length, 3, set);
  assert.deepEqual([...set].sort(), ['b', 'd', 'f']);
  C[2][1] = -0.5;
  pickLights(C, C.length, 3, set);
  assert.deepEqual([...set].sort(), ['b', 'c', 'f']);
  // fewer candidates than slots, and a pool of 0
  pickLights(C, 2, 3, set);
  assert.deepEqual([...set].sort(), ['a', 'b']);
  pickLights(C, C.length, 0, set);
  assert.equal(set.size, 0);
});

test('#lights=, #fps= and #depth= read from the page address', async () => {
  const { poolSizeFrom } = await import('../src/engine/perfmath.js');
  assert.equal(poolSizeFrom(''), 4);
  assert.equal(poolSizeFrom('#lights=2'), 2);
  assert.equal(poolSizeFrom('#lights=99'), 8);
  assert.equal(poolSizeFrom('#lights=0'), 0);
  assert.equal(depthModeFrom('#fps=60&depth=log'), 'log');
  assert.equal(fpsCapFrom('#depth=log&fps=72'), 72);
});

test('plants and rocks: a far chunk change waits, a near one or a move does not', async () => {
  const { ChunkChanges, rebuildDue } = await import('../src/engine/perfmath.js');
  const cam = { x: 0, y: 0, z: 0 };
  const mk = (ox, size, id) => ({ ox, oy: 0, oz: 0, size, plants: { id } });
  const show = [mk(-8, 16, 1), mk(500, 64, 2), mk(5000, 1024, 3)];
  const cc = new ChunkChanges('plants');
  cc.commit(show);
  assert.equal(cc.nearChange(show, cam, 120), false);
  show[2] = mk(5000, 1024, 9);                     // a far chunk rebuilt: not near
  assert.equal(cc.nearChange(show, cam, 120), false);
  cam.x = 450;                                     // walking up to an unchanged chunk is no change
  assert.equal(cc.nearChange(show, cam, 120), false);
  cam.x = 0;
  show.push(mk(40, 16, 10));                       // a new chunk beside you: near
  assert.equal(cc.nearChange(show, cam, 120), true);
  cc.commit(show);
  assert.equal(cc.nearChange(show, cam, 120), false);
  show.splice(0, 1);                               // the chunk under the feet went away: near
  assert.equal(cc.nearChange(show, cam, 120), true);
  const base = { allChanged: true, nearChanged: false, moved: false, minMs: 60, farMs: 450 };
  assert.equal(rebuildDue({ ...base, sinceMs: 100 }), false);
  assert.equal(rebuildDue({ ...base, sinceMs: 500 }), true);
  assert.equal(rebuildDue({ ...base, nearChanged: true, sinceMs: 70 }), true);
  assert.equal(rebuildDue({ ...base, moved: true, allChanged: false, sinceMs: 70 }), true);
  assert.equal(rebuildDue({ ...base, nearChanged: true, sinceMs: 30 }), false);
  assert.equal(rebuildDue({ ...base, allChanged: false, sinceMs: 5000 }), false);
});
