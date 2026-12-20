// CAST FEEL (cantaim.js, cantparticles.js): aim maths, range clamp, the area at the
// target, BOLT flight, push cones, the look and sound tables per kind, the particle
// pool, and putting a fire out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RANGE, CONE, BOLT, aimSpec, clampAim, aimRefusal, marchHeight, boltPath, inCone, pushDeltaV, PUSH,
  verseRadius, verseDuration, effectRadius, effectKind, fxParams, soundParams, verseLoudness, kickFor,
  KINDS, FX_TABLE, quenchFire, mixHex, verseHex,
} from '../src/engine/cantaim.js';
import { ParticlePool } from '../src/engine/cantparticles.js';
import { compileVerse, PRESET_VERSES, HIDDEN_IDIOMS } from '../src/engine/cant.js';

const R0 = 3390000;
const verse = (clauses, focus = 'none', name) => compileVerse({ name, focus, clauses });
const cl = (verb, noun, vector = 'TOUCH', marks = [], link) => ({ verb, noun, vector, marks, ...(link ? { link } : {}) });

test('every Vector has a range and TOUCH is the lexicon\'s 6.5 m', () => {
  assert.equal(RANGE.TOUCH, 6.5);
  for (const v of ['TOUCH', 'RING', 'FIELD', 'ANCHOR']) assert.ok(RANGE[v] > 0);
  assert.ok(RANGE.RING > RANGE.TOUCH && RANGE.FIELD > RANGE.RING);
});

test('aim shapes: self, area, cone, line, arc', () => {
  assert.equal(aimSpec(verse([cl('WAKE', 'LIGHT', 'SELF')])).shape, 'self');
  const rend = aimSpec(verse([cl('REND', 'STONE', 'TOUCH')]));
  assert.equal(rend.shape, 'area'); assert.equal(rend.range, 6.5);
  const ring = aimSpec(verse([cl('SHAPE', 'STONE', 'RING')]));
  assert.equal(ring.shape, 'area'); assert.equal(ring.range, RANGE.RING);
  const push = aimSpec(verse([cl('PUSH', 'FORCE', 'TOUCH')]));
  assert.equal(push.shape, 'cone'); assert.equal(push.len, CONE.TOUCH); assert.equal(push.halfDeg, CONE.HALF_DEG);
  const pushWide = aimSpec(verse([cl('PUSH', 'FORCE', 'TOUCH', ['WIDE'])]));
  assert.ok(pushWide.len > push.len && pushWide.halfDeg > push.halfDeg);
  const fire = aimSpec(verse([cl('WAKE', 'EMBER', 'TOUCH')]));
  assert.equal(fire.shape, 'line'); assert.ok(fire.tree);
  const bolt = aimSpec(verse([cl('REND', 'STONE', 'BOLT')]));
  assert.equal(bolt.shape, 'arc'); assert.equal(bolt.speed, BOLT.SPEED);
  assert.equal(aimSpec(verse([cl('REND', 'STONE', 'BOLT', ['SWIFT'])])).speed, BOLT.SPEED * 2);
  // a SELF push throws you: a dash arrow
  assert.ok(aimSpec(verse([cl('PUSH', 'FORCE', 'SELF')])).dash);
});

test('every preset Verse and idiom has an aim with a finite range and radius', () => {
  for (const v of PRESET_VERSES) {
    const c = compileVerse(v, { nearAltar: true });
    assert.ok(c.valid, v.name);
    const s = aimSpec(c);
    assert.ok(['self', 'area', 'cone', 'line', 'arc'].includes(s.shape), v.name);
    assert.ok(Number.isFinite(s.range) && s.range >= 0 && Number.isFinite(s.radius) && s.radius > 0, v.name);
    assert.ok(KINDS.includes(s.kind), `${v.name}: ${s.kind}`);
  }
  for (const id of HIDDEN_IDIOMS) assert.ok(id.id);
  assert.equal(aimSpec(compileVerse(PRESET_VERSES.find((v) => v.name.startsWith('Star-Call')))).range, 40);
  assert.equal(aimSpec(compileVerse(PRESET_VERSES.find((v) => v.name.startsWith('Gale')))).shape, 'self');
});

test('range clamp: inside, too far, nothing', () => {
  assert.deepEqual(clampAim(4, 6.5), { dist: 4, ok: true, why: null });
  assert.deepEqual(clampAim(20, 6.5), { dist: 6.5, ok: false, why: 'far' });
  assert.deepEqual(clampAim(-1, 6.5), { dist: 6.5, ok: false, why: 'nothing' });
  const spec = { range: 18 };
  assert.match(aimRefusal(spec, 'far', 31.2), /31 m away.*18 m/);
  assert.match(aimRefusal(spec, 'nothing'), /Aim at the ground/);
});

test('the area at the target is the radius the Verse really works at', () => {
  // cantfx.js: rad = (WIDE ? 6.5 : 3.2) x (0.85 + 0.15 deep) x (0.55 + 0.45 strength)
  const c = verse([cl('SHAPE', 'STONE', 'RING', ['WIDE'])]);
  assert.ok(Math.abs(verseRadius(c, 1) - 6.5) < 1e-9);
  assert.ok(Math.abs(verseRadius(c, 0.2) - 6.5 * (0.55 + 0.09)) < 1e-9);
  const deep = verse([cl('REND', 'STONE', 'TOUCH', ['DEEP'])]);
  assert.ok(Math.abs(verseRadius(deep, 1) - 3.2 * (0.85 + 0.3)) < 1e-9);
  // the carve is min(3.5, 0.42 rad), the raise min(3.2, 0.38 rad), quench 2 rad, Unnamed 4 rad
  assert.ok(Math.abs(effectRadius(deep, 3.68) - 0.42 * 3.68) < 1e-9);
  assert.equal(effectRadius(verse([cl('REND', 'STONE', 'TOUCH')]), 20), 3.5);
  assert.equal(effectRadius(verse([cl('HUSH', 'EMBER', 'RING')]), 3), 6);
  assert.equal(effectRadius(verse([cl('HUSH', 'DREAD', 'RING')]), 3), 12);
  // the ring the preview shows is that same number
  const s = aimSpec(deep, 1);
  assert.ok(Math.abs(s.radius - 0.42 * verseRadius(deep, 1)) < 1e-9);
  assert.equal(verseDuration(verse([cl('WAKE', 'LIGHT', 'SELF', ['LONG'])]), 1), 30);
});

test('ray-march finds the ground: flat sphere, looking down at 30 degrees from 1.7 m', () => {
  const flat = () => 100;
  const o = { x: R0 + 101.7, y: 0, z: 0 };
  const a = (30 * Math.PI) / 180;
  const d = { x: -Math.sin(a), y: Math.cos(a), z: 0 };
  const t = marchHeight(o, d, 50, flat, R0);
  assert.ok(Math.abs(t - 1.7 / Math.sin(a)) < 0.02, `t=${t}`);
  // level look: the curvature brings the ground up only after ~3.4 km, so nothing within 50 m
  assert.equal(marchHeight(o, { x: 0, y: 1, z: 0 }, 50, flat, R0), -1);
  // below the height field (a cave): -2
  assert.equal(marchHeight({ x: R0 + 99, y: 0, z: 0 }, d, 50, flat, R0), -2);
  // a wall 10 m ahead (height jumps to 120 m): the face is found
  const wall = (ux, uy) => (uy * R0 > 10 ? 120 : 100);
  const tw = marchHeight(o, { x: 0, y: 1, z: 0 }, 50, wall, R0);
  assert.ok(Math.abs(tw - 10) < 0.05, `tw=${tw}`);
});

test('ray-march cost: a level look across 80 m takes few height samples', () => {
  let n = 0;
  const h = () => { n++; return 100; };
  const o = { x: R0 + 101.7, y: 0, z: 0 };
  marchHeight(o, { x: -0.02, y: 0.9998, z: 0 }, 80, h, R0);
  assert.ok(n < 60, `samples ${n}`);
});

test('BOLT flight: lands where a projectile on flat ground would (g = 7.8)', () => {
  const flat = () => 0;
  const v = 38, a = (20 * Math.PI) / 180;
  const p0 = { x: R0 + 1.5, y: 0, z: 0 };
  const out = new Float64Array(400 * 3);
  const res = boltPath(p0, { x: v * Math.sin(a), y: v * Math.cos(a), z: 0 }, flat, R0, out, 6);
  assert.ok(res.hit);
  // flat-ground range with launch height h: (v cos a / g) (v sin a + sqrt((v sin a)^2 + 2 g h))
  const g = 7.8, vs = v * Math.sin(a), vc = v * Math.cos(a);
  const range = (vc / g) * (vs + Math.sqrt(vs * vs + 2 * g * 1.5));
  const landed = Math.atan2(res.y, res.x) * R0;
  assert.ok(Math.abs(landed - range) / range < 0.03, `landed ${landed.toFixed(1)} vs ${range.toFixed(1)}`);
  assert.ok(res.n > 10 && res.t > 1);
  // straight up and too slow to come down within maxT: no hit
  const up = boltPath(p0, { x: 38, y: 0, z: 0 }, flat, R0, out, 4);
  assert.equal(up.hit, false);
});

test('push cones and the impulse', () => {
  const o = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 1, z: 0 }, tanH = Math.tan((18 * Math.PI) / 180);
  assert.ok(inCone(0, 5, 0, o, d, 8, tanH) > 4.9);
  assert.ok(inCone(1.5, 5, 0, o, d, 8, tanH) > 0);          // 1.62 m allowed at 5 m (+0.3)
  assert.equal(inCone(3, 5, 0, o, d, 8, tanH), -1);
  assert.equal(inCone(0, -2, 0, o, d, 8, tanH), -1);         // behind you
  assert.equal(inCone(0, 12, 0, o, d, 8, tanH), -1);         // beyond the cone
  // a 0.8 m granite boulder (~720 kg) at the apex leaves at ~5.5 m/s; light stones are capped
  const boulder = pushDeltaV(1, 720, 0, 8);
  assert.ok(boulder > 5 && boulder < 6, `boulder ${boulder}`);
  assert.equal(pushDeltaV(1, 0.5, 0, 8), PUSH.DV_MAX);
  assert.ok(pushDeltaV(1, 720, 8, 8) < boulder);              // weaker at the cone's end
  assert.ok(pushDeltaV(1, 720, 0, 8, 2) > boulder);           // DEEP pushes harder
  assert.ok(pushDeltaV(0.3, 720, 0, 8) < boulder);            // a thin Verse pushes less
});

test('effect kinds: one per kind of Verse, the idioms have theirs', () => {
  assert.equal(effectKind(verse([cl('PUSH', 'FORCE')])), 'push');
  assert.equal(effectKind(verse([cl('PULL', 'WIND')])), 'pull');
  assert.equal(effectKind(verse([cl('WAKE', 'EMBER')])), 'fire');
  assert.equal(effectKind(verse([cl('HUSH', 'EMBER')])), 'quench');
  assert.equal(effectKind(verse([cl('WAKE', 'LIGHT', 'SELF')])), 'light');
  assert.equal(effectKind(verse([cl('VEIL', 'LIGHT', 'SELF')])), 'veil');
  assert.equal(effectKind(verse([cl('REND', 'STONE')])), 'stone');
  assert.equal(effectKind(verse([cl('HUSH', 'WATER')])), 'water');
  assert.equal(effectKind(verse([cl('WAKE', 'BELL')])), 'bell');
  assert.equal(effectKind(verse([cl('SEE', 'VEIN', 'RING')])), 'sight');
  assert.equal(effectKind(verse([cl('WAKE', 'STORM', 'RING')])), 'storm');
  assert.equal(effectKind(verse([cl('BIND', 'STONE', 'ANCHOR')])), 'ward');
  assert.equal(effectKind(verse([cl('HUSH', 'DREAD', 'RING')])), 'beast');
  assert.equal(effectKind(compileVerse(PRESET_VERSES.find((v) => v.name.startsWith('Star-Call')))), 'star');
  assert.equal(effectKind(compileVerse(PRESET_VERSES.find((v) => v.name.startsWith('Hearth')))), 'ward');
});

test('look tables: every kind is distinct and complete', () => {
  const seen = new Set();
  for (const k of KINDS) {
    const t = FX_TABLE[k];
    assert.ok(t, k);
    assert.ok(t.colors.length >= 2 && t.count > 0 && t.life > 0 && t.size > 0 && t.motion, k);
    seen.add(`${t.motion}|${t.colors[0]}`);
  }
  assert.equal(seen.size, KINDS.length, 'no two kinds share motion and colour');
});

test('Marks scale the look: WIDE larger, SWIFT faster, DEEP denser, SOFT muted, Vulgar tears', () => {
  const base = fxParams('push', verse([cl('PUSH', 'FORCE')]), 1);
  const wide = fxParams('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['WIDE'])]), 1);
  const swift = fxParams('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['SWIFT'])]), 1);
  const deep = fxParams('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['DEEP'])]), 1);
  const soft = fxParams('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['SOFT'])]), 1);
  const vulgar = fxParams('stone', verse([cl('SHAPE', 'STONE', 'TOUCH')]), 1);
  assert.ok(wide.ringScale > base.ringScale && wide.count > base.count);
  assert.ok(swift.speed > base.speed && swift.life < base.life);
  assert.ok(deep.count > base.count);
  assert.ok(soft.opacity < base.opacity && soft.light === 0 && soft.seal);
  assert.notEqual(soft.colors[0], base.colors[0]);
  assert.ok(vulgar.vulgar && vulgar.tear && vulgar.choir);
  assert.ok(!base.tear);
  // a thin Verse (strength 0.2) is thinner
  assert.ok(fxParams('push', verse([cl('PUSH', 'FORCE')]), 0.2).count < base.count);
  assert.equal(mixHex(0x000000, 0xffffff, 0.5), 0x808080);
  assert.equal(verseHex(verse([cl('WAKE', 'LIGHT', 'SELF', ['SOFT'])])), 0xfbbf24);
});

test('sounds: each kind has cast and impact layers; Vulgar sounds wrong, sealed ones are quiet', () => {
  for (const k of KINDS) {
    const s = soundParams(k, verse([cl('PUSH', 'FORCE')]), 4);
    assert.ok(s.cast.length && s.impact.length && s.travel.length, k);
    assert.ok(s.gain > 0 && s.gain < 0.25, k);
  }
  const loudV = verse([cl('SHAPE', 'STONE', 'TOUCH')]);
  assert.equal(loudV.vulgarity, 'VULGAR');
  const v = soundParams('stone', loudV, verseLoudness(loudV));
  assert.ok(v.impact.some((l) => l[0] === 'wrong') && v.detune < 0);
  const quiet = verse([cl('WAKE', 'LIGHT', 'SELF', ['SOFT'])]);
  const q = soundParams('light', quiet, verseLoudness(quiet));
  const plain = soundParams('light', verse([cl('WAKE', 'LIGHT', 'SELF')]), verseLoudness(verse([cl('WAKE', 'LIGHT', 'SELF')])));
  assert.ok(q.gain < plain.gain * 0.5 && q.lowpass > 0 && !q.impact.some((l) => l[0] === 'wrong'));
  // loudness is the Verse's own (before the place): the same under the Eye and on the Far Side
  const eye = verse([cl('REND', 'STONE')]);
  const far = compileVerse({ focus: 'none', clauses: [cl('REND', 'STONE')] }, { watched: 0 });
  assert.ok(Math.abs(verseLoudness(eye) - verseLoudness(far)) < 0.05);
});

test('camera kick: big pushes and stars kick, a light does not; distance softens it', () => {
  const push = verse([cl('PUSH', 'FORCE', 'TOUCH', ['WIDE'])]);
  assert.ok(kickFor('push', push, 1) > 0.02);
  assert.equal(kickFor('light', verse([cl('WAKE', 'LIGHT', 'SELF')]), 1), 0);
  assert.ok(kickFor('star', push, 1, 40) < kickFor('star', push, 1, 0));
});

test('particle pool: steps, fades, falls, expires, and is cheap', () => {
  const P = new ParticlePool(64);
  const eye = { x: R0, y: 0, z: 0 };
  P.add(R0 + 2, 0, 0, 0, 0, 0, 1, 0.2, 0xff0000, 1, 0, 1);      // falls under gravity
  P.add(R0 + 2, 0, 0, 0, 0, 0, 0.1, 0.2, 0x00ff00, 1, 0, 0);    // dies fast
  for (let i = 0; i < 5; i++) P.step(1 / 60, 7.8, eye);
  assert.equal(P.n, 2);
  assert.ok(P.d[0] < R0 + 2);                                  // fell toward the centre
  assert.ok(Math.abs(P.pos[0] - (P.d[0] - R0)) < 1e-3);        // written eye-relative
  for (let i = 0; i < 10; i++) P.step(1 / 60, 7.8, eye);
  assert.equal(P.n, 1);                                         // the short one expired
  // converge: ends near its target
  const C = new ParticlePool(4);
  C.add(R0 + 5, 3, 0, 0, 0, 0, 3, 0.1, 0xffffff, 1, 0, 0, 1, R0 + 1, 0, 0);
  for (let i = 0; i < 120; i++) C.step(1 / 60, 7.8, eye);
  assert.ok(Math.hypot(C.d[0] - (R0 + 1), C.d[1], C.d[2]) < 0.3);
  // full pool refuses quietly
  const F = new ParticlePool(2);
  assert.ok(F.add(R0, 0, 0, 0, 0, 0, 1, 1, 0, 1) && F.add(R0, 0, 0, 0, 0, 0, 1, 1, 0, 1));
  assert.equal(F.add(R0, 0, 0, 0, 0, 0, 1, 1, 0, 1), false);
  // cost: 2,300 live particles (both pools full) per frame
  const big = new ParticlePool(2304);
  for (let i = 0; i < 2304; i++) big.add(R0 + Math.random(), Math.random(), Math.random(), 1, 1, 1, 100, 0.1, 0xffffff, 1, 1, i % 3 ? 1 : -0.2, i % 5 === 0 ? 2 : 0, R0, 0, 0, 2);
  for (let i = 0; i < 30; i++) big.step(1 / 60, 7.8, eye);
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) big.step(1 / 60, 7.8, eye);
  const ms = (performance.now() - t0) / 100;
  assert.ok(ms < 1.0, `particle step ${ms.toFixed(3)} ms`);
});

test('quench: burning cells within reach go out like rain puts them out; others keep burning', () => {
  const ends = [];
  const near = { x: 0, y: 2, z: 0, tEnd: 50, state: 2, rainOut: false };
  const far = { x: 0, y: 40, z: 0, tEnd: 50, state: 2, rainOut: false };
  const pendNear = { x: 1, y: 0, z: 0, state: 0, tPend: 12 };
  const fire = { burning: [near, far], clock: 10, ends: { push: (t, c) => ends.push([t, c]) }, cells: new Map([['a', pendNear]]) };
  const n = quenchFire(fire, { x: 0, y: 0, z: 0 }, 6);
  assert.equal(n, 1);
  assert.ok(near.rainOut && near.tEnd <= 10.02 && ends.length === 1 && ends[0][1] === near);
  assert.ok(!far.rainOut && far.tEnd === 50);
  assert.equal(pendNear.tPend, Infinity);
  assert.equal(quenchFire(null, { x: 0, y: 0, z: 0 }, 6), 0);
});
