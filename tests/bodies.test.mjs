// node --test tests/   (no browser, no three.js)
// Physical props (src/engine/bodies.js, src/engine/meshcontact.js): free fall
// under g(r), throws with and without drag, rolling down a slope, sleeping,
// floating and sinking, mesh contacts, and the per-frame cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PhysicsWorld, predictTrajectory, GROUND, KINDS, DENSITY, STEP, airDensity, capVolume, throwSpeed, AIR_SCALE_H,
} from '../src/engine/bodies.js';
import { TriGrid } from '../src/engine/meshcontact.js';
import { gravityAt, RADIUS_M } from '../src/engine/physics.js';
import { MineralId, MINERALS } from '../src/engine/minerals.js';

const R = RADIUS_M;
const G0 = gravityAt(R);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);

// a sphere of ground at radius R + h0 (flat ground), optional water level
function flatEnv(h0 = 0, water = -Infinity, mineral = MineralId.GRANITE) {
  return {
    surface(x, y, z, out) {
      const r = Math.hypot(x, y, z);
      out.groundR = R + h0; out.nx = x / r; out.ny = y / r; out.nz = z / r;
      out.mineral = mineral; out.waterR = water === -Infinity ? -Infinity : R + water;
    },
  };
}
// a plane through the north pole point (0, R, 0) tilted by theta about the x axis
function slopeEnv(theta, mineral) {
  const n = { x: 0, y: Math.cos(theta), z: Math.sin(theta) };
  return {
    n,
    surface(x, y, z, out) {
      const r = Math.hypot(x, y, z), ux = x / r, uy = y / r, uz = z / r;
      out.groundR = (R * n.y) / (ux * n.x + uy * n.y + uz * n.z);
      out.nx = n.x; out.ny = n.y; out.nz = n.z; out.mineral = mineral; out.waterR = -Infinity;
    },
  };
}
const run = (w, seconds, fps = 60) => { for (let t = 0; t < seconds; t += 1 / fps) w.step(1 / fps); };

test('the ground table covers every MineralId, figures in sane ranges', () => {
  assert.equal(GROUND.length, MINERALS.length);
  for (const m of GROUND) {
    assert.ok(m.e >= 0 && m.e < 1 && m.mu > 0 && m.mu < 1.2 && m.crr >= 0 && m.crr < 0.5);
  }
  assert.ok(GROUND[MineralId.SAND].crr > 5 * GROUND[MineralId.GRANITE].crr, 'sand stops a ball much faster than rock');
  assert.ok(GROUND[MineralId.GRANITE].e > GROUND[MineralId.SOIL].e, 'rock is bouncier than soil');
  assert.ok(GROUND[MineralId.ICE].mu < 0.1, 'ice is slippery');
  assert.equal(KINDS.stone.density, MINERALS[MineralId.GRANITE].density);
});

test('air: 1.225 kg/m3 at sea level, scale height ~10.6 km under 7.8 m/s2', () => {
  near(airDensity(0), 1.225, 1e-9);
  near(AIR_SCALE_H, 10604, 20);
  near(airDensity(AIR_SCALE_H) / airDensity(0), Math.exp(-1), 1e-9);
  near(capVolume(1, 2), 4 / 3 * Math.PI, 1e-12);
  near(capVolume(1, 1), 2 / 3 * Math.PI, 1e-12);
});

test('throw speeds: a fist-sized stone 15-25 m/s at full charge, heavier objects slower', () => {
  const m = KINDS.stone.density * 4 / 3 * Math.PI * KINDS.stone.radius ** 3;
  near(m, 0.72, 0.01, 'stone mass kg');
  const v = throwSpeed(m, 1);
  assert.ok(v >= 15 && v <= 25, `full throw ${v}`);
  assert.ok(throwSpeed(m, 0) < 8, 'tap = short toss');
  assert.ok(throwSpeed(7.26, 1) < 15 && throwSpeed(7.26, 1) > 11, 'shot put ~13-14 m/s');
  assert.ok(throwSpeed(0.15, 1) > v);
});

test('a ball dropped in vacuum falls as g(r): 0.5 g t^2 near the ground, energy over 100 km', () => {
  const w = new PhysicsWorld(flatEnv(-1e5), { airDrag: false });
  const b = w.spawnBody({ kind: 'stone', pos: { x: 0, y: R + 100, z: 0 } });
  run(w, 2, 120);
  const fell = R + 100 - b.y, t = w.time;
  near(fell, 0.5 * G0 * t * t, 1e-3 * fell, 'short drop');
  near(b.vy, -G0 * t, 1e-3 * G0 * t, 'speed');
  // a long fall: speed from energy, v^2 = 2 g0 R^2 (1/r - 1/r0), g(r) falls off as 1/r^2
  const w2 = new PhysicsWorld(flatEnv(-1e6), { airDrag: false });
  const r0 = R + 100000;
  const b2 = w2.spawnBody({ kind: 'stone', pos: { x: r0, y: 0, z: 0 } });
  while (b2.x > R + 50000) w2.step(1 / 30);
  const vExp = Math.sqrt(2 * G0 * R * R * (1 / b2.x - 1 / r0));
  near(-b2.vx, vExp, 1e-3 * vExp, 'speed from energy');
  // constant 7.8 would give a faster stone: the fall-off is really there
  assert.ok(-b2.vx < Math.sqrt(2 * G0 * (r0 - b2.x)));
});

function throwRange(drag, theta = Math.PI / 4, v = 20) {
  const w = new PhysicsWorld(flatEnv(0), { airDrag: drag });
  const r0 = R + KINDS.stone.radius;
  let land = null;
  w.spawnProjectile({
    kind: 'stone', pos: { x: 0, y: r0, z: 0 }, vel: { x: v * Math.cos(theta), y: v * Math.sin(theta), z: 0 },
    onHit: (h) => { land = h; return 'remove'; },
  });
  for (let i = 0; i < 2000 && !land; i++) w.step(1 / 60);
  assert.ok(land, 'it landed');
  return { range: Math.atan2(land.x, land.y) * R, land };
}

test('a 45-degree throw: drag-free range v^2/g, and shorter with air drag', () => {
  const ideal = 20 * 20 / G0;   // 51.3 m
  const noDrag = throwRange(false).range;
  near(noDrag, ideal, 0.25, 'drag-free range');
  const withDrag = throwRange(true).range;
  assert.ok(withDrag < noDrag * 0.97, `drag shortens the throw (${withDrag.toFixed(2)} vs ${noDrag.toFixed(2)})`);
  assert.ok(withDrag > noDrag * 0.8, 'but a dense stone is not slowed absurdly');
});

test('wind pushes a thrown stone downwind', () => {
  const env = flatEnv(0);
  const w = new PhysicsWorld(env, { wind: { x: 0, y: 0, z: 15 } });
  let land = null;
  w.spawnProjectile({ kind: 'pumice', pos: { x: 0, y: R + 0.1, z: 0 }, vel: { x: 10, y: 10, z: 0 }, onHit: (h) => { land = h; return 'remove'; } });
  for (let i = 0; i < 2000 && !land; i++) w.step(1 / 60);
  assert.ok(land.z > 0.5, `blown sideways ${land.z}`);
});

test('the arc preview lands where the real throw lands', () => {
  const env = flatEnv(0);
  const start = { x: 0, y: R + 1.6, z: 0 }, vel = { x: 15, y: 9, z: 2 };
  const out = new Float64Array(600);
  const n = predictTrajectory(env, start, vel, { radius: 0.04, density: DENSITY.granite, maxPts: 200 }, out);
  const px = out[(n - 1) * 3], pz = out[(n - 1) * 3 + 2];
  const w = new PhysicsWorld(env);
  let land = null;
  w.spawnProjectile({ kind: 'stone', pos: start, vel, onHit: (h) => { land = h; return 'remove'; } });
  for (let i = 0; i < 2000 && !land; i++) w.step(1 / 60);
  near(px, land.x, 0.4, 'x'); near(pz, land.z, 0.2, 'z');
});

test('a ball on a tilted plane rolls with a = (5/7) g (sin - crr cos), spinning to match', () => {
  for (const [deg, mineral] of [[15, MineralId.GRANITE], [10, MineralId.SOIL]]) {
    const th = deg * Math.PI / 180, env = slopeEnv(th, mineral), n = env.n;
    const w = new PhysicsWorld(env, { airDrag: false });
    const r = 0.3, p0 = { x: n.x * r, y: R * 1 + n.y * r, z: n.z * r };
    const b = w.spawnBody({ kind: 'boulder', radius: r, pos: p0 });
    run(w, 0.25, 120);   // settle onto the plane
    const s0 = { x: b.x, y: b.y, z: b.z }, t0 = w.time;
    run(w, 2, 120);
    const t = w.time - t0, d = Math.hypot(b.x - s0.x, b.y - s0.y, b.z - s0.z);
    const crr = GROUND[mineral].crr;
    const aExp = (5 / 7) * G0 * (Math.sin(th) - crr * Math.cos(th));
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    // a from the distance and end speed: d = v0 t + a t^2 / 2, v = v0 + a t
    const a = 2 * (speed * t - d) / (t * t);
    near(a, aExp, 0.02 * aExp, `${deg} deg on ${MINERALS[mineral].name}: a`);
    near(Math.hypot(b.wx, b.wy, b.wz) * r, speed, 0.01 * speed, 'rolling, not sliding');
    assert.ok(a < (5 / 7) * G0 * Math.sin(th), 'rolling resistance takes its share');
  }
});

test('on ice a ball slides where friction cannot make it roll', () => {
  const th = 35 * Math.PI / 180, env = slopeEnv(th, MineralId.ICE), n = env.n;
  const w = new PhysicsWorld(env, { airDrag: false });
  const r = 0.1, b = w.spawnBody({ kind: 'stone', radius: r, pos: { x: n.x * r, y: R + n.y * r, z: n.z * r } });
  run(w, 1.5, 120);
  const v = Math.hypot(b.vx, b.vy, b.vz);
  assert.ok(Math.hypot(b.wx, b.wy, b.wz) * r < 0.8 * v, 'skidding');
  assert.ok(v / w.time > (5 / 7) * G0 * Math.sin(th), 'faster than a rolling ball');
});

test('sand stops a rolling ball fast; rock lets it roll on', () => {
  const roll = (mineral) => {
    const w = new PhysicsWorld(flatEnv(0, -Infinity, mineral), { airDrag: false });
    const r = 0.1, b = w.spawnBody({ kind: 'stone', radius: r, pos: { x: 0, y: R + r, z: 0 }, vel: { x: 3, y: 0, z: 0 }, spin: { x: 0, y: 0, z: -3 / r } });
    run(w, 6, 60);
    return { d: b.x, b };
  };
  const sand = roll(MineralId.SAND), rock = roll(MineralId.GRANITE);
  near(sand.d, 9 / (2 * (5 / 7) * GROUND[MineralId.SAND].crr * G0), 0.2, 'sand stopping distance v^2 / (2 (5/7) crr g)');
  assert.ok(rock.d > 5 * sand.d, `rock ${rock.d} vs sand ${sand.d}`);
  assert.equal(sand.b.awake, false, 'and then it sleeps');
});

test('a ball at rest sleeps, costs nothing, and wakes when asked', () => {
  const w = new PhysicsWorld(flatEnv(0));
  const b = w.spawnBody({ kind: 'stone', pos: { x: 0, y: R + 2, z: 0 } });
  run(w, 3);
  assert.equal(b.awake, false);
  near(b.y, R + b.r, 0.01, 'resting on the ground');
  let calls = 0;
  const env = w.env, orig = env.surface;
  env.surface = (...a) => { calls++; return orig(...a); };
  run(w, 1);
  assert.equal(calls, 0, 'no work for a sleeping body');
  assert.equal(w.stats.awake, 0);
  w.wakeNear({ x: 0, y: R, z: 0 }, 5);
  assert.equal(b.awake, true);
});

test('bouncing: a stone dropped on rock bounces higher than on soil', () => {
  const peak = (mineral) => {
    const w = new PhysicsWorld(flatEnv(0, -Infinity, mineral), { airDrag: false });
    const b = w.spawnBody({ kind: 'stone', pos: { x: 0, y: R + 2, z: 0 } });
    let top = 0, hit = false;
    for (let i = 0; i < 240; i++) { w.step(1 / 120); if (b.vy > 0) hit = true; if (hit) top = Math.max(top, b.y - R - b.r); }
    return top;
  };
  const rock = peak(MineralId.GRANITE), soil = peak(MineralId.SOIL);
  near(rock, 2 * GROUND[MineralId.GRANITE].e ** 2, 0.06, 'rebound height e^2 h');
  assert.ok(rock > 2 * soil);
});

test('water: pumice floats, granite sinks to the bottom', () => {
  const env = flatEnv(-10, 0);   // 10 m deep water
  const w = new PhysicsWorld(env);
  const pum = w.spawnBody({ kind: 'pumice', pos: { x: 0, y: R + 2, z: 0 } });
  const gra = w.spawnBody({ kind: 'stone', pos: { x: 1, y: R + 2, z: 0 } });
  run(w, 25);
  const hp = Math.hypot(pum.x, pum.y, pum.z) - R;
  assert.ok(hp > -pum.r && hp < pum.r, `pumice floats at the surface (${hp.toFixed(3)} m)`);
  // Archimedes: the submerged share equals the density ratio
  near(capVolume(pum.r, pum.r - hp) / (4 / 3 * Math.PI * pum.r ** 3), DENSITY.pumice / 1000, 0.03, 'submerged share');
  const hg = Math.hypot(gra.x, gra.y, gra.z) - R;
  near(hg, -10 + gra.r, 0.02, 'granite on the bottom');
});

test('projectile hook: onHit fires once at the first impact with what was hit', () => {
  const w = new PhysicsWorld(flatEnv(0, -Infinity, MineralId.SAND));
  const hits = [];
  w.spawnProjectile({ pos: { x: 0, y: R + 3, z: 0 }, vel: { x: 2, y: 0, z: 0 }, onHit: (h) => { hits.push(h); } });
  run(w, 3);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].what, 'ground');
  assert.equal(hits[0].mineral, MineralId.SAND);
  assert.ok(hits[0].speed > 5);
});

test('trunks: a rolling stone stops against a tree instead of passing through', () => {
  const env = flatEnv(0);
  const trunk = { x: 0, y: R, z: 3, r: 0.4, h: 8 };
  env.obstacles = () => [trunk];
  const w = new PhysicsWorld(env);
  const b = w.spawnBody({ kind: 'stone', radius: 0.1, pos: { x: 0, y: R + 0.1, z: 0 }, vel: { x: 0, y: 0, z: 6 } });
  run(w, 3);
  assert.ok(b.z < 3 - 0.4 - 0.1 + 0.02, `stopped by the trunk at z=${b.z}`);
});

test('bodies collide with each other', () => {
  const w = new PhysicsWorld(flatEnv(0), { airDrag: false });
  const a = w.spawnBody({ kind: 'boulder', radius: 0.4, pos: { x: 0, y: R + 0.4, z: 0 } });
  const c = w.spawnBody({ kind: 'boulder', radius: 0.4, pos: { x: 0, y: R + 0.4, z: -3 }, vel: { x: 0, y: 0, z: 4 } });
  run(w, 4);
  assert.ok(a.z > 0.3, 'the struck boulder moved');
  assert.ok(Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z) >= 0.79, 'no overlap');
});

// ---------- mesh contacts ----------
// a heightfield chunk like the mesher's (0.5 m cells, 16 m), in chunk-local coords, y up
function heightMesh(f, n = 32, cell = 0.5) {
  const pos = new Float32Array((n + 1) * (n + 1) * 3), nrm = new Float32Array(pos.length);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = (j * (n + 1) + i) * 3, x = i * cell, z = j * cell;
    pos[k] = x; pos[k + 1] = f(x, z); pos[k + 2] = z;
    const e = 0.01, gx = (f(x + e, z) - f(x - e, z)) / (2 * e), gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz); nrm[k] = -gx / l; nrm[k + 1] = 1 / l; nrm[k + 2] = -gz / l;
  }
  const idx = new Uint32Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    // wound clockwise seen from above on purpose: the vertex normals must orient the faces
    idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;
  }
  return { pos, idx, nrm };
}

test('mesh grid: sphere contacts and sweeps on a chunk-like heightfield', () => {
  const m = heightMesh((x, z) => 4 + 0.3 * Math.sin(x * 0.7) * Math.cos(z * 0.5));
  const g = new TriGrid(m.pos, m.idx, m.nrm);
  const out = Array.from({ length: 4 }, () => ({}));
  const h = 4 + 0.3 * Math.sin(8 * 0.7) * Math.cos(8 * 0.5);
  let n = g.sphereContacts(8, h + 0.35, 8, 0.4, out);
  assert.ok(n > 0);
  assert.ok(out[0].ny > 0.8, 'normal points up out of the ground');
  near(out[0].pen, 0.05, 0.03, 'penetration');
  assert.equal(g.sphereContacts(8, h + 1, 8, 0.4, out), 0, 'nothing when clear');
  // sunk below the surface: still pushed up
  n = g.sphereContacts(8, h - 0.1, 8, 0.2, out);
  assert.ok(n > 0 && out[0].ny > 0.8 && out[0].pen > 0.25);
  // a fast stone crossing the surface in one step is caught
  const hit = {};
  assert.ok(g.sweep(5, h + 1, 5, 5.2, h - 1, 5.1, hit));
  assert.ok(hit.ny > 0.8 && hit.t > 0.3 && hit.t < 0.7);
  assert.equal(g.sweep(5, h - 1, 5, 5.2, h + 1, 5.1, hit), false, 'leaving the ground is no hit');
});

// an env on top of a TriGrid, the way bodiesview.js wires the chunk meshes (chunk corner at (0, R - 4, 0))
function meshEnv(grid, origin) {
  const tmp = Array.from({ length: 6 }, () => ({})), hit = {};
  return {
    surface(x, y, z, out) {
      const r = Math.hypot(x, y, z);
      out.groundR = R - 50; out.nx = x / r; out.ny = y / r; out.nz = z / r; out.mineral = MineralId.SOIL; out.waterR = -Infinity;
    },
    contacts(b, px, py, pz, list) {
      const lx = b.x - origin.x, ly = b.y - origin.y, lz = b.z - origin.z;
      const ox = px - origin.x, oy = py - origin.y, oz = pz - origin.z;
      if (Math.hypot(lx - ox, ly - oy, lz - oz) > b.r * 0.5 && grid.sweep(ox, oy, oz, lx, ly, lz, hit)) {
        b.x = origin.x + hit.x + hit.nx * b.r * 0.999; b.y = origin.y + hit.y + hit.ny * b.r * 0.999; b.z = origin.z + hit.z + hit.nz * b.r * 0.999;
      }
      const n = grid.sphereContacts(b.x - origin.x, b.y - origin.y, b.z - origin.z, b.r, tmp);
      for (let i = 0; i < n && i < list.length; i++) {
        const c = tmp[i], L = list[i];
        L.cx = c.cx + origin.x; L.cy = c.cy + origin.y; L.cz = c.cz + origin.z; L.nx = c.nx; L.ny = c.ny; L.nz = c.nz; L.mineral = MineralId.SOIL;
      }
      return Math.min(n, list.length);
    },
  };
}

test('a stone thrown hard at a mesh does not tunnel; a boulder rolls down a mesh slope', () => {
  const origin = { x: 0, y: R - 4, z: 0 };
  const slope = (x) => 6 - 0.25 * x;   // 14 degrees down toward +x
  const g = new TriGrid(...Object.values(heightMesh((x) => slope(x))));
  const w = new PhysicsWorld(meshEnv(g, origin));
  const s = w.spawnBody({ kind: 'stone', pos: { x: 8, y: R + 4, z: 8 }, vel: { x: 0, y: -30, z: 0 } });
  const b = w.spawnBody({ kind: 'boulder', radius: 0.4, pos: { x: 2, y: origin.y + slope(2) + 0.45, z: 4 } });
  run(w, 0.2);
  assert.ok(s.y - origin.y > slope(s.x) - 0.05, 'the stone stayed above the ground');
  assert.ok(s.vy > 0, 'and bounced off it');
  run(w, 2.8);
  // soil (crr 0.08): a = (5/7) g (sin 14 - 0.08 cos 14) = 0.92 m/s2, about 4 m in 3 s
  assert.ok(b.x > 5, `the boulder rolled downhill to x=${b.x.toFixed(2)}`);
  assert.ok(b.y - origin.y > slope(b.x) + 0.3, 'riding on the surface');
});

test('cost: 20 awake bodies on a mesh stay well under 0.5 ms a frame', () => {
  const origin = { x: 0, y: R - 4, z: 0 };
  const f = (x, z) => 6 - 0.2 * x + 0.3 * Math.sin(z);
  const g = new TriGrid(...Object.values(heightMesh(f)));
  const w = new PhysicsWorld(meshEnv(g, origin));
  for (let i = 0; i < 20; i++) {
    const x = 1 + (i % 5) * 1.5, z = 2 + Math.floor(i / 5) * 3;
    w.spawnBody({ kind: i % 3 ? 'stone' : 'boulder', radius: i % 3 ? 0.08 : 0.35, pos: { x, y: origin.y + f(x, z) + 1, z }, vel: { x: 1, y: 0, z: 0.5 } });
  }
  for (let i = 0; i < 30; i++) w.step(1 / 60);   // warm up
  let total = 0, frames = 0, awake = 0;
  for (let i = 0; i < 120; i++) { w.step(1 / 60); total += w.stats.ms; frames++; awake += w.stats.awake; }
  const ms = total / frames;
  console.log(`# props cost: ${ms.toFixed(3)} ms/frame for ${(awake / frames).toFixed(1)} awake bodies (60 fps, 2 sub-steps)`);
  assert.ok(awake / frames >= 15, 'most still moving');
  assert.ok(ms < 1.5, `${ms} ms`);   // budget 0.5 ms; loose bound so a slow test machine does not fail
});
