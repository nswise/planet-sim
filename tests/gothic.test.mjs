// Tests for the gothic profiles (src/engine/gothic.js). Pure math, no three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeGothic, makeFields, makeOut, columnsMask, obsidianMask, terraceMask, ashMask, bogMask,
  basaltColumns, obsidianRidges, slateTerraces, ashSteppe, peatBog, columnCell, faceDir, tprof,
} from '../src/engine/gothic.js';
import { MineralId } from '../src/engine/minerals.js';
import { MOON_RADIUS_KM } from '../src/environment.js';

const R = MOON_RADIUS_KM * 1000;
const G = makeGothic('gothic-test');

// a surface point: direction and position (sea-level radius)
function at(dx, dy, dz) {
  const l = Math.hypot(dx, dy, dz);
  const u = [dx / l, dy / l, dz / l];
  return { u, p: [u[0] * R, u[1] * R, u[2] * R] };
}
// the point at sea level whose x is exactly X metres (a chunk boundary), near direction (1, b, c)
function onPlane(X, b, c) {
  // x = X, choose y, z so |p| = R: p = (X, yy, zz) with yy:zz = b:c
  const k = Math.sqrt((R * R - X * X) / (b * b + c * c));
  return at(X, b * k, c * k);
}
const fieldsWith = (o) => Object.assign(makeFields(), o);
const PROFILES = {
  columns: [basaltColumns, { basalt: 1, volc: 0.8 }],
  obsidian: [obsidianRidges, { obsidian: 1, volc: 1 }],
  terraces: [slateTerraces, { slate: 1, relief: 2500, base: 500, mw: 1 }],
  ash: [ashSteppe, { volc: 0.18, base: 200 }],
  bog: [peatBog, { moist: 0.9, temp: 3, base: 40 }],
};
const H0 = { columns: 300, obsidian: 1500, terraces: 2100, ash: 260, bog: 45 };
function run(name, pt, extra = {}, g = G) {
  const [fn, f0] = PROFILES[name];
  const f = fieldsWith({ ...f0, ...extra }), out = makeOut();
  const w = fn(g, pt.p[0], pt.p[1], pt.p[2], pt.u[0], pt.u[1], pt.u[2], f, extra.h ?? H0[name], out);
  return { w, dh: out.dh, mat: out.mat, wl: out.wl };
}

test('masks are 0 outside their conditions', () => {
  // basalt columns: basalt and volc > 0.3
  assert.equal(columnsMask(fieldsWith({ basalt: 0, volc: 0.9 })), 0);
  assert.equal(columnsMask(fieldsWith({ basalt: 1, volc: 0.3 })), 0);
  assert.equal(columnsMask(fieldsWith({ basalt: 1, volc: 0.1 })), 0);
  assert.equal(columnsMask(fieldsWith({ basalt: 1, volc: 0.9, land: 0 })), 0);
  assert.equal(columnsMask(fieldsWith({ basalt: 1, volc: 0.9, minWave: 8 })), 0); // far chunks: too fine to draw
  assert.ok(columnsMask(fieldsWith({ basalt: 1, volc: 0.9 })) > 0.99);
  // obsidian: young lava, volc > 0.6
  assert.equal(obsidianMask(fieldsWith({ obsidian: 0, volc: 1 })), 0);
  assert.equal(obsidianMask(fieldsWith({ obsidian: 1, volc: 0.6 })), 0);
  assert.ok(obsidianMask(fieldsWith({ obsidian: 1, volc: 1 })) > 0.99);
  // terraces: slate/schist and big relief, above the valley floor
  assert.equal(terraceMask(fieldsWith({ slate: 0, relief: 3000, base: 0 }), 2000), 0);
  assert.equal(terraceMask(fieldsWith({ slate: 1, relief: 1000, base: 0 }), 2000), 0);
  assert.equal(terraceMask(fieldsWith({ slate: 1, relief: 3000, base: 500 }), 520), 0);
  assert.ok(terraceMask(fieldsWith({ slate: 1, relief: 3000, base: 0 }), 2000) > 0.99);
  // ash: 0.05 < volc < 0.3
  for (const v of [0, 0.05, 0.3, 0.6]) assert.equal(ashMask(fieldsWith({ volc: v })), 0, `volc ${v}`);
  assert.ok(ashMask(fieldsWith({ volc: 0.18 })) > 0.99);
  // bogs: cool, wet, low
  assert.equal(bogMask(fieldsWith({ moist: 0.4, temp: 3, base: 40 }), 45), 0);
  assert.equal(bogMask(fieldsWith({ moist: 0.9, temp: 20, base: 40 }), 45), 0);
  assert.equal(bogMask(fieldsWith({ moist: 0.9, temp: 3, base: 1200 }), 1205), 0);
  assert.equal(bogMask(fieldsWith({ moist: 0.9, temp: 3, base: 40, volc: 0.2 }), 45), 0);
  assert.ok(bogMask(fieldsWith({ moist: 0.9, temp: 3, base: 40 }), 45) > 0.99);
  // and the profiles themselves change nothing where the mask is 0
  const pt = at(0.3, 0.8, 0.5);
  const off = { columns: { basalt: 0 }, obsidian: { volc: 0.5 }, terraces: { relief: 900 }, ash: { volc: 0.4 }, bog: { temp: 15 } };
  for (const name of Object.keys(PROFILES)) {
    const r = run(name, pt, off[name]);
    assert.equal(r.w, 0, name); assert.equal(r.dh, 0, name); assert.equal(r.mat, -1, name);
  }
});

test('masks blend smoothly at their edges', () => {
  let prev = 0;
  for (let v = 0.3; v <= 0.5; v += 0.002) {
    const m = columnsMask(fieldsWith({ basalt: 1, volc: v }));
    assert.ok(Math.abs(m - prev) < 0.03, `columns jump at volc ${v}`);
    prev = m;
  }
  prev = 0;
  for (let v = 0.0; v <= 0.35; v += 0.002) {
    const m = ashMask(fieldsWith({ volc: v }));
    assert.ok(Math.abs(m - prev) < 0.05, `ash jumps at volc ${v}`);
    prev = m;
  }
});

test('basalt column cells are 0.6-2 m wide', () => {
  let n = 0;
  for (let k = 0; k < 400; k++) {
    // directions all over the moon, cube corners included
    const a = Math.sin(k * 12.9898) * 43758.5453, b = Math.sin(k * 78.233) * 12543.23, c = Math.sin(k * 37.719) * 9631.7;
    const pt = at(a - Math.floor(a) - 0.5, b - Math.floor(b) - 0.5, c - Math.floor(c) - 0.5);
    const C = columnCell(G, pt.u[0], pt.u[1], pt.u[2], pt.p[0], pt.p[1], pt.p[2]);
    assert.ok(C.width >= 0.6 && C.width <= 2, `width ${C.width}`);
    assert.ok(C.amp >= 0.2 && C.amp <= 1.5, `step ${C.amp}`);
    // the distance on the ground from this column's centre to its nearest neighbours
    const ctr = faceDir(C.face, C.sx, C.sy, [0, 0, 0]);
    const rh = C.c * 0.8660254037844386;
    for (const [di, dj] of [[1, 0], [-1, 0]]) {
      void dj;
      const nb = faceDir(C.face, C.sx + di * C.c, C.sy, [0, 0, 0]);
      const dm = Math.hypot(nb[0] - ctr[0], nb[1] - ctr[1], nb[2] - ctr[2]) * R;
      assert.ok(dm >= 0.6 && dm <= 2, `neighbour spacing ${dm}`);
    }
    const up = faceDir(C.face, C.sx + 0.5 * C.c, C.sy + rh, [0, 0, 0]);
    const du = Math.hypot(up[0] - ctr[0], up[1] - ctr[1], up[2] - ctr[2]) * R;
    assert.ok(du >= 0.6 && du <= 2, `diagonal neighbour spacing ${du}`);
    // the point is no further from its column's centre than about a column width
    assert.ok(C.d1 <= C.c, 'nearest site');
    n++;
  }
  assert.equal(n, 400);
});

test('basalt columns: flat tops a step apart, crisp faces', () => {
  const pt = at(0.2, 0.9, -0.4);
  const r0 = run('columns', pt);
  assert.equal(r0.mat, MineralId.BASALT);
  // walk 6 m along the ground in 1 cm steps: the height is constant inside a
  // column and jumps at the faces
  const t = [-pt.u[1], pt.u[0], 0], tl = Math.hypot(...t);
  let jumps = 0, prev = null, cells = new Set();
  for (let i = 0; i <= 600; i++) {
    const d = i * 0.01;
    const q = at(pt.p[0] + t[0] / tl * d, pt.p[1] + t[1] / tl * d, pt.p[2] + t[2] / tl * d);
    const r = run('columns', q);
    const C = columnCell(G, q.u[0], q.u[1], q.u[2], q.p[0], q.p[1], q.p[2]);
    cells.add(`${C.key}/${C.i}/${C.j}`);
    if (prev !== null && r.dh !== prev) { jumps++; assert.ok(Math.abs(r.dh - prev) >= 0.06, 'a real step'); }
    prev = r.dh;
  }
  assert.ok(cells.size >= 3 && cells.size <= 12, `crossed ${cells.size} columns in 6 m`);
  assert.ok(jumps >= 1 && jumps < cells.size, `${jumps} steps`);
});

test('deterministic per seed, and different seeds differ', () => {
  const g2 = makeGothic('gothic-test'), g3 = makeGothic('another seed');
  let differ = 0;
  for (let k = 0; k < 50; k++) {
    const pt = at(Math.cos(k), Math.sin(k * 1.3), 0.4 + 0.01 * k);
    for (const name of Object.keys(PROFILES)) {
      const a = run(name, pt), b = run(name, pt, {}, g2), c = run(name, pt, {}, g3);
      assert.equal(a.dh, b.dh, name); assert.equal(a.mat, b.mat, name); assert.equal(a.w, b.w, name);
      if (a.dh !== c.dh) differ++;
    }
  }
  assert.ok(differ > 100);
});

test('seam-free across a chunk boundary (x = 32 m and others)', () => {
  // the same world point gives the same answer whatever chunk asks; and the
  // smooth profiles change by almost nothing across the plane
  for (const X of [32, 64, -96, 1024 * 32]) {
    for (let k = 0; k < 20; k++) {
      const b = 1 + 0.1 * k, c = 0.7 - 0.05 * k;
      const a0 = onPlane(X - 1e-4, b, c), a1 = onPlane(X + 1e-4, b, c), mid = onPlane(X, b, c);
      for (const name of Object.keys(PROFILES)) {
        const m1 = run(name, mid), m2 = run(name, onPlane(X, b, c));
        assert.equal(m1.dh, m2.dh, `${name} repeatable`);
        const r0 = run(name, a0), r1 = run(name, a1);
        if (name === 'columns') {
          // piecewise constant: equal unless the boundary happens to be a column's face
          if (r0.dh !== r1.dh) {
            const id = (q) => { const C = columnCell(G, q.u[0], q.u[1], q.u[2], q.p[0], q.p[1], q.p[2]); return `${C.key}/${C.i}/${C.j}`; };
            assert.notEqual(id(a0), id(a1), 'a step only at a column face');
          }
        } else {
          assert.ok(Math.abs(r0.dh - r1.dh) < 0.01, `${name} at x=${X}: ${r0.dh} vs ${r1.dh}`);
        }
      }
    }
  }
});

test('ash steppe reduces relief', () => {
  // a hilly patch: heights above the valley floor varying by ~150 m
  const base = 300, hs = [], outs = [];
  for (let k = 0; k < 200; k++) {
    const pt = at(0.5 + 0.0003 * k, 0.6, 0.62);
    const h = base + 80 + 75 * Math.sin(k * 0.37) + 20 * Math.cos(k * 1.9);
    const r = run('ash', pt, { base, h });
    hs.push(h); outs.push(h + r.dh);
    assert.equal(r.mat, MineralId.ASH);
  }
  const range = (a) => Math.max(...a) - Math.min(...a);
  const sd = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
  assert.ok(range(outs) < 0.3 * range(hs), `range ${range(outs)} vs ${range(hs)}`);
  assert.ok(sd(outs) < 0.3 * sd(hs));
});

test('peat bogs: flat, low, with pools of level water', () => {
  let pools = 0, maxDev = 0;
  const flat = (ux, uy, uz) => 40 + 0 * (ux + uy + uz); // a dead flat floor
  for (let k = 0; k < 2000; k++) {
    const pt = at(0.3 + 0.000002 * k, 0.9, 0.31 + 0.0000013 * (k % 37));
    const r = run('bog', pt, { h: 70, baseAt: flat });
    const g = 70 + r.dh;
    maxDev = Math.max(maxDev, Math.abs(g - 40.45));
    assert.equal(r.mat, MineralId.PEAT);
    if (r.wl > -1e8) { pools++; assert.ok(Math.abs(r.wl - 40.37) < 1e-9); }
  }
  assert.ok(maxDev < 1, `bog relief ${maxDev}`);
  assert.ok(pools > 0, 'some pools');
});

test('slate terraces: benches and risers, ground stays in order', () => {
  // the bed profile goes 0 -> 1 and only up
  assert.equal(tprof(0), 0); assert.ok(Math.abs(tprof(1) - 1) < 1e-12);
  let p = -1;
  for (let u = 0; u <= 1; u += 0.001) { const v = tprof(u); assert.ok(v >= p); p = v; }
  // along a steep slope the terraced height still rises monotonically
  const pt = at(-0.4, 0.5, 0.77);
  let prev = -Infinity, flatSteps = 0;
  for (let i = 0; i < 2000; i++) {
    const h = 1500 + i * 0.25;
    const r = run('terraces', pt, { h, base: 500 });
    const g = h + r.dh;
    assert.ok(g >= prev - 1e-9, `terraces fold over at ${h}`);
    if (g - prev < 0.02) flatSteps++;
    prev = g;
  }
  assert.ok(flatSteps > 700, `benches: ${flatSteps}`);
});

test('results are finite everywhere', () => {
  for (let k = 0; k < 300; k++) {
    const pt = at(Math.sin(k * 3.1), Math.cos(k * 1.7), Math.sin(k * 0.3 + 1));
    for (const name of Object.keys(PROFILES)) {
      for (const mw of [1, 3, 20, 200]) {
        const r = run(name, pt, { minWave: mw });
        assert.ok(Number.isFinite(r.dh) && Number.isFinite(r.w), `${name} ${mw}`);
        assert.ok(r.w >= 0 && r.w <= 1);
      }
    }
  }
  // exact cube-face edges and corners
  for (const d of [[1, 1, 0], [1, 1, 1], [0, 0, 1], [-1, -1, -1], [1, 0, -1]]) {
    const pt = at(...d);
    for (const name of Object.keys(PROFILES)) assert.ok(Number.isFinite(run(name, pt).dh), name);
  }
});
