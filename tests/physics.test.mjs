// node --test tests/   (no browser, no three.js)
// Ported from the design pack's core tests (test_gravity, test_motor, test_orbit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gravityAt, transportHeading, yawHeading, headingFromYaw, jumpHeight, RADIUS_M } from '../src/engine/physics.js';
import { GRAVITY, JUMP_MS, DAY_HOURS, ORBIT_HOURS, ECLIPSE_HOURS, GIANT_SKY_DEG, RING_OUTER_KM, ORBIT_KM, RING_TILT_DEG } from '../src/environment.js';
import { eclipseAt, sunDir } from '../src/engine/sky.js';

const R = RADIUS_M;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);
const v = (x, y, z) => ({ x, y, z });
const len = (a) => Math.hypot(a.x, a.y, a.z);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (a) => { const l = len(a); return v(a.x / l, a.y / l, a.z / l); };
const fromLatLon = (la, lo) => v(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));

test('gravity: 7.8 m/s2 at the surface, inverse-square above, linear inside', () => {
  near(gravityAt(R), 7.8, 1e-12);
  near(gravityAt(2 * R), 7.8 / 4, 1e-12);
  near(gravityAt(R / 2), 3.9, 1e-12);
  assert.equal(gravityAt(0), 0);
  near(gravityAt(R + 2), 7.8, 1e-5, 'standing height changes nothing visible');
});

test('jump: 4.0 m/s take-off rises about 1.0 m', () => {
  assert.equal(JUMP_MS, 4.0);
  near(jumpHeight(JUMP_MS), 1.03, 0.01);
  // integrate the same way main.js does, at 60 fps
  let y = 0, vy = JUMP_MS, top = 0; const dt = 1 / 60;
  while (vy > 0 || y > 0) { vy -= gravityAt(R + y) * dt; y += vy * dt; top = Math.max(top, y); if (y < 0) break; }
  near(top, 1.03, 0.04, 'simulated peak');
});

test('heading: walking straight over the north pole comes out heading south, no flip', () => {
  // start ~590 m south of the pole on longitude 0, facing north, walk 1200 m
  let up = fromLatLon((90 - 0.01) * Math.PI / 180, 0);
  let pos = v(up.x * R, up.y * R, up.z * R);
  const H = headingFromYaw(up, 0);
  near(dot(H, v(0, 1, 0)) > 0 ? 1 : 0, 1, 0, 'starts facing north');
  const dt = 1 / 60, speed = 5; let worst = 0, closest = Infinity;
  for (let k = 0; k < 240 * 60; k++) {
    const prev = { ...H };
    pos = v(pos.x + H.x * speed * dt, pos.y + H.y * speed * dt, pos.z + H.z * speed * dt);
    const nu = unit(pos); pos = v(nu.x * R, nu.y * R, nu.z * R);
    transportHeading(H, up, nu); up = nu;
    worst = Math.max(worst, Math.acos(Math.min(1, dot(prev, H))));
    closest = Math.min(closest, R * Math.acos(Math.min(1, up.y)));
    assert.ok(Number.isFinite(H.x) && Number.isFinite(pos.x));
  }
  assert.ok(closest < 5, `passed within ${closest} m of the pole`);
  const lon = Math.atan2(up.z, up.x);
  near(Math.abs(lon), Math.PI, 1e-3, 'ends on the far meridian');
  // local north at the end
  const n = unit(v(-up.x * up.y, 1 - up.y * up.y, -up.z * up.y));
  assert.ok(dot(H, n) < -0.999, 'heading south');
  assert.ok(worst < 1e-4, `largest per-frame heading change ${worst} rad`);
});

test('heading: spinning in place on the pole stays tangent and returns home', () => {
  const up = v(0, 1, 0);
  const H = headingFromYaw(up, 0); const h0 = { ...H };
  for (let k = 0; k < 360; k++) {
    yawHeading(H, up, (2 * Math.PI) / 360);
    near(len(H), 1, 1e-12); near(dot(H, up), 0, 1e-12);
  }
  assert.ok(Math.acos(Math.min(1, dot(h0, H))) < 1e-6);
});

test('heading: yaw turns right, and a teleport to the antipode keeps a tangent heading', () => {
  const up = v(1, 0, 0);
  const H = headingFromYaw(up, 0);          // north = +Y
  yawHeading(H, up, Math.PI / 2);           // right of north is east = N x U
  const east = v(0 * 0 - 0, 0, 0);          // N x U with N=(0,1,0), U=(1,0,0) is (0,0,-1)
  near(H.z, -1, 1e-12, 'faces east'); void east;
  transportHeading(H, up, v(-1, 0, 0));
  near(dot(H, v(-1, 0, 0)), 0, 1e-12); near(len(H), 1, 1e-12);
});

test('orbit: the locked numbers (355,000 km, ~60.4 h day, 3.2 h eclipse, 18.9 deg giant, 42 deg rings)', () => {
  assert.equal(GRAVITY, 7.8);
  assert.equal(ORBIT_KM, 355000);
  near(ORBIT_HOURS / 24, 2.50, 0.01, 'sidereal period, days');
  near(DAY_HOURS / 24, 2.515, 0.005, 'solar day, days');
  assert.ok(DAY_HOURS > ORBIT_HOURS);
  assert.ok(ECLIPSE_HOURS > 2.5 && ECLIPSE_HOURS < 4.0, `eclipse ${ECLIPSE_HOURS} h`);
  assert.ok(GIANT_SKY_DEG > 18 && GIANT_SKY_DEG < 20, `giant ${GIANT_SKY_DEG} deg`);
  const ringDeg = (2 * Math.atan(RING_OUTER_KM / ORBIT_KM) * 180) / Math.PI;
  assert.ok(ringDeg > 40 && ringDeg < 45, `rings ${ringDeg} deg`);
  assert.equal(RING_TILT_DEG, 12);
});

test('eclipse: happens at local noon under the giant, and only in the Far Side night', () => {
  const sub = v(R, 0, 0);
  // find the hour when the sun is highest at the sub-giant point
  let best = 0, bestT = 0;
  for (let k = 0; k < 6000; k++) {
    const t = (DAY_HOURS * k) / 6000, s = sunDir(t);   // sky.js time is in hours
    if (s[0] > best) { best = s[0]; bestT = t; }
  }
  assert.ok(eclipseAt(sub, bestT) > 0.5, 'sun hidden behind the giant at noon overhead');
  const far = v(-R, 0, 0);
  // the giant is below the Far Side's horizon: when the shadow geometry lines up
  // there, the sun is down anyway (it is the Far Side's midnight)
  for (let k = 0; k < 2000; k++) {
    const t = (DAY_HOURS * k) / 2000;
    if (eclipseAt(far, t) > 0) assert.ok(sunDir(t)[0] * -1 < 0, 'sun below the Far Side horizon');
  }
});
