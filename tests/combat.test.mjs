// COMBAT (slice 1): hit volumes, melee reach, knockback, the real ground (pits),
// the Cant on creatures through the weapons' strike() (combatmath.js,
// creatureground.js, combat.js). WEAPONS.md and CREATURES.md have the design.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BODIES, bodyOf, massOf, stepOf, bodyRadius, bodyTop, capsulesOf, segmentHitsBody, pointInBody, meleePick, stillInReach,
  sweepBodies, blowImpulse, knockDv, hitShow, leanAt, KNOCK, verticalStep, fallJ, FALL, clauseOnCreatures, idiomOnCreatures,
  verseDv, verseReach, verseOnCreature, fallsOnSide, lyingLift, toppleTime, toppleAngle,
} from '../src/engine/combatmath.js';
import { CreatureGround } from '../src/engine/creatureground.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { weaponSpec, woundHarm } from '../src/engine/weaponmath.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const R = 3390000;
let uid = 1;
// a creature `x` m east and `z` m south of the north pole, facing H (default north = -z... any tangent)
const agent = (id, x, z, H = { x: 0, y: 0, z: 1 }, y = R) => ({ uid: uid++, id, spec: CREATURE_SPECS[id], pos: { x, y, z }, H, scale: 1 });
const eye = { x: 0, y: R + 1.7, z: 0 };
const unit = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const aimAt = (p) => unit({ x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z });

test('bodies: every species has a body with a real mass, a step and capsules matching its drawn size', () => {
  for (const id of Object.keys(CREATURE_SPECS)) {
    const b = bodyOf(id);
    assert.ok(BODIES[id], `${id} has its own body`);
    assert.ok(b.kg > 0 && b.caps.length >= 1 && b.caps.length <= 4, id);
    assert.ok(['blood', 'ichor', 'hemolymph', 'ash', 'splinter'].includes(b.bleed), id);
  }
  // measured models (tools/combat/measure-creatures.mjs): heights within 10%
  const H = { wolf: 0.95, stag: 1.89, villager: 1.76, troll: 2.68, goblin: 1.16, choir_stalker: 3.08, star_spawn: 3.44 };
  for (const [id, h] of Object.entries(H)) {
    const top = bodyTop({ id, scale: 1 });
    assert.ok(Math.abs(top - h) / h < 0.12, `${id} top ${top.toFixed(2)} vs model ${h}`);
  }
  // the design's steps: a wolf ~0.6 m, a troll ~1.2 m; heavier bodies weigh more
  assert.equal(stepOf({ id: 'wolf', scale: 1 }), 0.6);
  assert.equal(stepOf({ id: 'troll', scale: 1 }), 1.2);
  assert.ok(massOf({ id: 'troll', scale: 1 }) > 8 * massOf({ id: 'wolf', scale: 1 }));
  assert.ok(Math.abs(massOf({ id: 'wolf', scale: 1.1 }) - 40 * 1.331) < 1e-6, 'mass goes with scale cubed');
  assert.ok(bodyOf('choir_stalker').bleed === 'ichor' && bodyOf('wight').bleed === 'ash' && bodyOf('giant_spider').bleed === 'hemolymph');
});

test('capsules: a wolf is a long body with a head, laid out along its heading', () => {
  const w = agent('wolf', 3, 0);                        // facing +z
  const out = new Float64Array(28);
  const n = capsulesOf(w, out);
  assert.equal(n, 2);
  // its trunk runs along z (its heading), at its shoulder height, its head forward
  assert.ok(Math.abs(out[1] - (R + 0.56)) < 1e-6 && Math.abs(out[4] - (R + 0.56)) < 1e-6);
  assert.ok(out[5] - out[2] > 0.9, 'trunk length along the heading');
  assert.ok(out[7 + 5] > 0.8, 'the head is forward');
  // turned east, the same body runs along x
  const w2 = agent('wolf', 3, 0, { x: 1, y: 0, z: 0 });
  capsulesOf(w2, out);
  assert.ok(out[3] - out[0] > 0.9 && Math.abs(out[5] - out[2]) < 1e-6);
});

test('capsule-ray hits and misses', () => {
  // a wolf 2.5 m east, head-on (facing you): the view at its head hits; the old column at its feet was missed
  const w = agent('wolf', 2.5, 0, { x: -1, y: 0, z: 0 });
  const head = { x: 2.5 - 0.7, y: R + 0.68, z: 0 };
  const F = aimAt(head);
  const far = { x: eye.x + F.x * 10, y: eye.y + F.y * 10, z: eye.z + F.z * 10 };
  assert.ok(segmentHitsBody(w, eye, far, 0) >= 0, 'through its head');
  // just over its back, and beside it: misses
  const over = aimAt({ x: 2.5, y: R + 1.05, z: 0 });
  assert.ok(segmentHitsBody(w, eye, { x: eye.x + over.x * 3.2, y: eye.y + over.y * 3.2, z: eye.z + over.z * 3.2 }, 0) < 0, 'over its back');
  const beside = aimAt({ x: 2.5, y: R + 0.5, z: 0.7 });
  assert.ok(segmentHitsBody(w, eye, { x: eye.x + beside.x * 10, y: eye.y + beside.y * 10, z: eye.z + beside.z * 10 }, 0) < 0, 'beside it');
  // a stone's path through its body between two frames hits, though neither end is inside it
  const s = agent('wolf', 10, 0);
  const p0 = { x: 10, y: R + 0.56, z: -0.6 + 0 - 0.4 }, p1 = { x: 10, y: R + 0.56, z: 1.2 };
  const side0 = { x: 9.4, y: R + 0.56, z: 0 }, side1 = { x: 10.6, y: R + 0.56, z: 0 };
  assert.equal(pointInBody(s, side0, 0.03) || pointInBody(s, side1, 0.03), false, 'both ends outside');
  assert.ok(segmentHitsBody(s, side0, side1, 0.03) >= 0, 'the path crosses it');
  assert.ok(segmentHitsBody(s, p0, p1, 0.03) >= 0);
  // arrows: the first body along the path; a dead one is not hit
  const a1 = agent('stag', 30, 0), a2 = agent('stag', 25, 0);
  assert.equal(sweepBodies([a1, a2], { x: 20, y: R + 1.1, z: 0 }, { x: 35, y: R + 1.1, z: 0 }).agent, a2);
  assert.equal(sweepBodies([{ ...a2, dead: true }], { x: 20, y: R + 1.1, z: 0 }, { x: 35, y: R + 1.1, z: 0 }), null);
});

test('melee: reach (weapon + creature radius), the swing cone, the body marked at the click', () => {
  const sword = weaponSpec('steel_sword'), spear = weaponSpec('iron_spear'), knife = weaponSpec('stone_knife');
  const v = agent('villager', 2, 0), far = agent('warden', 3.4, 0);
  const F = { x: 1, y: 0, z: 0 };
  assert.equal(meleePick([v, far], eye, F, sword).agent, v);
  assert.equal(meleePick([far], eye, F, sword), null, 'out of a sword\'s reach');
  assert.equal(meleePick([far], eye, F, spear).agent, far, 'a spear reaches it');
  // a low wolf 1.5 m away, looking down at it with a knife: reach is measured across the ground too
  const w = agent('wolf', 1.5, 0);
  assert.equal(meleePick([w], eye, aimAt({ x: 1.5, y: R + 0.5, z: 0 }), knife).agent, w);
  // the swing's cone: a person 26 deg off the crosshair is caught by a swing, not by a thrust
  const off = { x: Math.cos(0.45), y: 0, z: Math.sin(0.45) };
  const w2 = agent('villager', 1.6, 0);
  const pick = meleePick([w2], eye, off, sword);
  assert.ok(pick && pick.agent === w2 && pick.how === 'cone');
  assert.equal(meleePick([w2], eye, off, spear), null, 'a thrust is a line');
  // nearest along the view takes the blow
  const n1 = agent('villager', 1.2, 0), n2 = agent('scribe', 2.2, 0);
  assert.equal(meleePick([n2, n1], eye, F, spear).agent, n1);
  // marked at the click: it moved 0.5 m on before the blow landed, still struck; 2 m on, not
  const m = agent('wolf', 1.4, 0);
  m.pos.x += 0.5;
  assert.ok(stillInReach(m, eye, aimAt({ x: 1.4, y: R + 0.5, z: 0 }), sword));
  m.pos.x += 2;
  assert.equal(stillInReach(m, eye, F, sword), null);
  assert.equal(stillInReach({ ...m, dead: true }, eye, F, sword), null);
});

test('knockback by mass: the same blow moves a troll a fraction of a wolf; a show for every hit', () => {
  const p = blowImpulse(70, 1.2 + 2.5);                 // a sword cut: sqrt(2 m E)
  assert.ok(Math.abs(p - Math.sqrt(2 * 3.7 * 70)) < 1e-9);
  const wolf = knockDv(p, massOf({ id: 'wolf', scale: 1 })), troll = knockDv(p, massOf({ id: 'troll', scale: 1 }));
  assert.ok(wolf > 1 && wolf <= KNOCK.MELEE_MAX, `wolf ${wolf.toFixed(2)} m/s`);
  assert.ok(troll < wolf / 8, `troll ${troll.toFixed(2)} m/s`);
  assert.ok(knockDv(1e6, 1) === KNOCK.MELEE_MAX, 'capped');
  // the Verse's push follows the props' law (4,000 N s x power): a wolf flies, a shoggoth barely moves
  assert.ok(verseDv(1, 40, 2, 10) > 10 && verseDv(1, 8000, 2, 10) < 1);
  // the show: bigger harm, bigger lean, a stagger past a fifth of its life
  const small = hitShow(0.05, 0.5, 40), big = hitShow(0.5, 3, 40), troll2 = hitShow(0.5, 0.3, 420);
  assert.ok(big.lean > small.lean && big.stagger > 0 && small.stagger === 0);
  assert.ok(troll2.lean < big.lean, 'a big body sways less');
  assert.ok(leanAt(big.lean, big.time * 0.3, big.time) > 0 && leanAt(big.lean, big.time * 3, big.time) === 0);
});

// A stand-in floor: flat ground at R, a round pit of `depth` m and radius `rad` m at (px, pz).
function pitFloor(px, pz, rad, depth) {
  return (x, y, z) => (Math.hypot(x - px, z - pz) < rad ? R - depth : R);
}
function walkInto(g, a, dir, frames, dt = 1 / 30, speed = 2.5, eyeAt = { x: 50, y: R + 1.7, z: 50 }) {
  for (let i = 0; i < frames; i++) {
    const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z);
    const nx = a.pos.x + dir.x * speed * dt, ny = a.pos.y, nz = a.pos.z + dir.z * speed * dt;
    const nl = Math.hypot(nx, ny, nz);
    g.beginFrame(eyeAt, { x: 0, y: 1, z: 0 }, dt);
    g.move(a, nx / nl, ny / nl, nz / nl, speed * dt, 10, -100);
    g.settle(a, dt);
    void L;
  }
}

test('ground: a creature over a pit falls in under gravity and cannot climb out deeper than its step', () => {
  // a wolf walks east into a 1.5 m deep pit (its step is 0.6 m)
  const g = new CreatureGround({ R, floorFn: pitFloor(5, 0, 1.6, 1.5) });
  const landed = [];
  g.onLand = (a, v) => landed.push(v);
  const w = agent('wolf', 2, 0, { x: 1, y: 0, z: 0 });
  walkInto(g, w, { x: 1, z: 0 }, 60);
  const depth = R - Math.hypot(w.pos.x, w.pos.y, w.pos.z);
  assert.ok(Math.abs(depth - 1.5) < 0.05, `the wolf is at the pit's floor (${depth.toFixed(2)} m down)`);
  assert.ok(landed.length === 1 && Math.abs(landed[0] - Math.sqrt(2 * 7.8 * 1.5)) < 0.6, `it fell and landed at ${landed[0] && landed[0].toFixed(2)} m/s`);
  // it tries every way out for 10 s: it stays in
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    walkInto(g, w, { x: Math.cos(ang), z: Math.sin(ang) }, 40);
  }
  const d2 = R - Math.hypot(w.pos.x, w.pos.y, w.pos.z);
  assert.ok(d2 > 1.4 && Math.hypot(w.pos.x - 5, w.pos.z) < 1.6 + 0.13, 'still in the pit (within one look, 12 cm, of its wall)');
  // the same with you standing at the pit's edge (the ground is looked at every 5 cm then)
  const gN = new CreatureGround({ R, floorFn: pitFloor(5, 0, 1.6, 1.5) });
  const wN = agent('wolf', 2, 0, { x: 1, y: 0, z: 0 });
  const edge = { x: 5, y: R + 1.7, z: 3 };
  walkInto(gN, wN, { x: 1, z: 0 }, 60, 1 / 30, 2.5, edge);
  for (let k = 0; k < 8; k++) walkInto(gN, wN, { x: Math.cos(k * 0.785), z: Math.sin(k * 0.785) }, 40, 1 / 30, 2.5, edge);
  assert.ok(R - Math.hypot(wN.pos.x, wN.pos.y, wN.pos.z) > 1.4 && Math.hypot(wN.pos.x - 5, wN.pos.z) < 1.6 + 0.06, 'held, near you');
  // a troll (step 1.2 m) walks out of a 1 m pit but not a 1.5 m one
  const g2 = new CreatureGround({ R, floorFn: pitFloor(5, 0, 1.6, 1.0) });
  const t = agent('troll', 5, 0, { x: 1, y: 0, z: 0 });
  t.pos.y = R - 1.0;
  walkInto(g2, t, { x: 1, z: 0 }, 60);
  assert.ok(Math.hypot(t.pos.x, t.pos.y, t.pos.z) > R - 0.01, 'out of the shallow pit');
  const g3 = new CreatureGround({ R, floorFn: pitFloor(5, 0, 1.6, 1.5) });
  const t2 = agent('troll', 5, 0, { x: 1, y: 0, z: 0 });
  t2.pos.y = R - 1.5;
  walkInto(g3, t2, { x: 1, z: 0 }, 60);
  assert.ok(Math.hypot(t2.pos.x, t2.pos.y, t2.pos.z) < R - 1.4, `held by the deep pit (${t2.pos.x.toFixed(2)}, ${(Math.hypot(t2.pos.x, t2.pos.y, t2.pos.z) - R).toFixed(2)})`);
  // a hole dug under a standing creature: it drops in
  let dug = false;
  const g4 = new CreatureGround({ R, floorFn: (x, y, z) => (dug && Math.hypot(x - 8, z) < 1.5 ? R - 2 : R) });
  const s = agent('villager', 8, 0);
  const near = { x: 4, y: R + 1.7, z: 0 };                // you, 4 m away, digging
  walkInto(g4, s, { x: 0, z: 0 }, 10, 1 / 30, 0, near);
  dug = true;
  walkInto(g4, s, { x: 0, z: 0 }, 40, 1 / 30, 0, near);
  assert.ok(Math.hypot(s.pos.x, s.pos.y, s.pos.z) < R - 1.9, 'it fell into the hole dug under it');
  // landing hurts only past a safe speed: 6 m/s is ~2.3 m of fall at 7.8 m/s2
  assert.equal(fallJ(40, 5), 0);
  assert.ok(fallJ(40, 8) > 0);
  assert.ok(Math.abs(FALL.V_SAFE ** 2 / (2 * 7.8) - 2.3) < 0.1);
});

test('ground: knockback skids a body and walls stop it; a body gives way to the player', () => {
  const g = new CreatureGround({ R, floorFn: (x) => (x > 6 ? R + 3 : R) });   // a 3 m wall at x = 6
  const w = agent('wolf', 4, 0);
  g.beginFrame({ x: 0, y: R + 1.7, z: 0 }, { x: 0, y: 1, z: 0 }, 1 / 60);
  g.knock(w, 4, 0, 0);
  for (let i = 0; i < 120; i++) { g.beginFrame({ x: 0, y: R + 1.7, z: 0 }, { x: 0, y: 1, z: 0 }, 1 / 60); g.settle(w, 1 / 60); }
  assert.ok(w.pos.x > 4.5 && w.pos.x <= 6.01, `skidded to ${w.pos.x.toFixed(2)} m and stopped at the wall`);
  assert.ok(Math.abs(Math.hypot(w.pos.x, w.pos.y, w.pos.z) - R) < 0.02, 'on the ground');
  // a creature standing where you stand is pushed out of you
  const v = agent('villager', 0.2, 0);
  for (let i = 0; i < 60; i++) { g.beginFrame({ x: 0, y: R + 1.7, z: 0 }, { x: 0, y: 1, z: 0 }, 1 / 60); g.settle(v, 1 / 60); }
  assert.ok(Math.hypot(v.pos.x, v.pos.z) > 0.7, 'it gave way');
  // a big upward shove throws it into the air; it lands again
  const t = agent('wolf', -4, 0);
  g.knock(t, 0, 5, 0);
  let maxUp = 0;
  for (let i = 0; i < 120; i++) { g.beginFrame({ x: 0, y: R + 1.7, z: 0 }, { x: 0, y: 1, z: 0 }, 1 / 60); g.settle(t, 1 / 60); maxUp = Math.max(maxUp, Math.hypot(t.pos.x, t.pos.y, t.pos.z) - R); }
  assert.ok(maxUp > 1 && Math.abs(Math.hypot(t.pos.x, t.pos.y, t.pos.z) - R) < 0.02, `thrown up ${maxUp.toFixed(2)} m and landed`);
  // verticalStep: walking off a ledge falls, a small step up snaps
  const st = { feetR: R + 2, vUp: 0, air: false };
  let v2 = 0;
  for (let i = 0; i < 60 && !v2; i++) v2 = verticalStep(st, R, 1 / 60, 7.8, 0.6);
  assert.ok(v2 > 5 && st.feetR === R);
  const st2 = { feetR: R, vUp: 0, air: false };
  verticalStep(st2, R + 0.3, 1 / 60, 7.8, 0.6);
  assert.equal(st2.feetR, R + 0.3);
});

test('the Cant on creatures: which clauses reach them, and what they do', () => {
  assert.equal(clauseOnCreatures('SEE', 'VEIN', 'BOLT'), null);
  const rend = clauseOnCreatures('REND', 'STONE', 'BOLT', 4, 1);
  assert.ok(rend.area === 'spot' && rend.J > 500);
  const push = clauseOnCreatures('PUSH', 'WIND', 'BOLT', 4, 1);
  assert.ok(push.area === 'cone' && push.push === 1);
  assert.equal(clauseOnCreatures('PUSH', 'WIND', 'SELF', 4, 1), null, 'a SELF push throws you, not them');
  assert.ok(clauseOnCreatures('PULL', 'FORCE', 'BOLT').push === -1);
  assert.ok(clauseOnCreatures('WAKE', 'EMBER', 'BOLT').burn > 0);
  assert.ok(clauseOnCreatures('HUSH', 'BEAST', 'BOLT', 3).hush > 0);
  assert.ok(clauseOnCreatures('HUSH', 'EMBER', 'BOLT').quell);
  assert.ok(idiomOnCreatures('star_call', 4, 1).J > 5000);
  // where they reach: a spot at the aimed point, a cone from your hand
  const at = { pos: eye, dir: { x: 1, y: 0, z: 0 }, aimP: { x: 6, y: R, z: 0 }, spec: { len: 10, halfDeg: 18 } };
  const near = agent('wolf', 6.5, 0), off = agent('wolf', 6, 9);
  assert.ok(verseReach(rend, near, at) >= 0 && verseReach(rend, off, at) < 0);
  assert.ok(verseReach(push, near, at) >= 0 && verseReach(push, off, at) < 0);
  assert.equal(verseReach(clauseOnCreatures('WAKE', 'LIGHT', 'BOLT'), near, at), -1, 'the burning light only troubles horrors');
  // what: the push throws a wolf along the aim, a pull brings it toward you but not past
  const r1 = verseOnCreature(push, near, at, verseReach(push, near, at), 1, 1);
  assert.ok(r1.dv > 5 && r1.dx > 0.99 && r1.J === 0);
  const pull = clauseOnCreatures('PULL', 'WIND', 'BOLT');
  const r2 = verseOnCreature(pull, near, at, verseReach(pull, near, at), 1, 1);
  assert.ok(r2.dx < -0.9 && r2.dv <= 1.5 + 0.9 * Math.sqrt(7) + 1e-9);
  // a heavier body is moved less by the same Verse
  const troll = agent('troll', 6.5, 0);
  assert.ok(verseOnCreature(push, troll, at, 6, 0.1, 1).dv < verseOnCreature(push, near, at, 6, 0.1, 1).dv / 5);
  // harm falls off toward the edge of the area; HOLLOW doubles on horrors
  const r3 = verseOnCreature(rend, near, at, 0, 1, 1), r4 = verseOnCreature(rend, near, at, rend.r, 1, 1);
  assert.ok(r3.J > r4.J && Math.abs(r4.J - r3.J / 2) < 1e-6);
  const hollow = clauseOnCreatures('REND', 'HOLLOW', 'BOLT', 3, 1);
  const stalker = agent('choir_stalker', 6.5, 0);
  assert.ok(verseOnCreature(hollow, stalker, at, 0, 1, 1).J === 2 * verseOnCreature(hollow, near, at, 0, 1, 1).J);
  // the Cant is a bane to horrors (the weapons' rule): a REND hurts a stalker in full
  assert.equal(woundHarm('choir_stalker', { J: 1000, mat: 'cant', edge: 'blunt' }).ordinary, false);
});

test('death: long bodies fall on their side, upright ones topple; they lie lifted out of the ground', () => {
  assert.equal(fallsOnSide('wolf'), true);
  assert.equal(fallsOnSide('stag'), true);
  assert.equal(fallsOnSide('villager'), false);
  assert.equal(fallsOnSide('troll'), false);
  const v = { id: 'villager', scale: 1 }, w = { id: 'wolf', scale: 1 };
  assert.ok(Math.abs(lyingLift(v, 0, -1) - 0.27) < 1e-9, 'a person on its back: its half-depth');
  assert.ok(Math.abs(lyingLift(w, 1, 0) - 0.26) < 1e-9, 'a wolf on its side');
  const T = toppleTime(v);
  assert.ok(T > 0.5 && T < 1.1, `${T.toFixed(2)} s`);
  assert.ok(toppleTime({ id: 'troll', scale: 1 }) > T, 'a tall body falls slower');
  assert.equal(toppleAngle(0, T), 0);
  assert.ok(toppleAngle(T * 0.5, T) < Math.PI / 4, 'slow start');
  assert.ok(Math.abs(toppleAngle(T + 2, T) - Math.PI / 2) < 1e-3, 'lies flat');
});

// ---------- combat.js with stand-ins: the Cant goes through the weapons' strike() ----------
let CJS = null;
async function combatjs() {
  if (CJS) return CJS;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'combat-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs');
  writeFileSync(entry, `export { installCombat } from ${JSON.stringify(join(root, 'src', 'engine', 'combat.js'))};
export * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  CJS = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return CJS;
}
function rig(C, agents) {
  const { installCombat, THREE } = C;
  const calls = [];
  const minds = { ctx: { now: 0 } };
  const W = {
    hurtFns: [], killFns: [], gone: [],
    onCreatureHurt(fn) { this.hurtFns.push(fn); },
    onCreatureKilled(fn) { this.killFns.push(fn); },
    // the weapons' strike(), as weapons.js does it: the wound, then every hurt hook
    strike(a, s) {
      calls.push({ a, s });
      const r = woundHarm(a.id, s, a.scale || 1);
      if (a.hp === undefined) a.hp = 1;
      a.hp = Math.max(0, a.hp - r.harm);
      const ev = { agent: a, id: a.id, kind: a.spec.kind, harm: r.harm, hpLeft: a.hp, source: s.source, edge: s.edge, mat: s.mat, blow: s, from: s.from };
      if (a.hp <= 0) { a.dead = true; for (const f of this.killFns) f(ev); }
      for (const f of this.hurtFns) f(ev);
      return r.harm;
    },
  };
  const lw = { agents, minds, weapons: W, update() {}, root: new THREE.Group() };
  const cant = {};
  const terrain = { groundHeight: () => 0, shown: [], ready: true };
  const C2 = installCombat({ scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), livingWorld: lw, terrain, worldObjects: { items: [] }, cant, soundscape: null });
  const frame = (dt = 1 / 30) => { minds.ctx.now += dt; lw.update({ pos: eye, U: { x: 0, y: 1, z: 0 }, F: { x: 1, y: 0, z: 0 }, dt, walking: true }); };
  return { C2, W, lw, cant, calls, frame, minds };
}
const verse = (verb, noun, vector = 'BOLT') => ({ name: `${verb} ${noun}`, clauses: [{ verb, noun, vector }], powerMult: 1, deepTier: 1 });
const atAhead = () => ({ pos: eye, dir: { x: 1, y: 0, z: 0 }, aimP: { x: 6, y: R, z: 0 }, spec: { len: 10, halfDeg: 18 } });

test('combat.js: a Verse harms creatures through the weapons\' strike(), with the same reactions as a blow', async () => {
  const C = await combatjs();
  const wolf = agent('troll', 6.3, 0), far = agent('wolf', 40, 0);   // a troll takes a REND and lives
  const r = rig(C, [wolf, far]);
  assert.equal(typeof r.cant.onCreatures, 'function', 'the hook is on the Cant');
  const lines = [];
  const n = r.cant.onCreatures(verse('REND', 'STONE'), atAhead(), { rad: 4 }, (s) => lines.push(s));
  assert.equal(n, 1);
  assert.equal(r.calls.length, 1, 'one strike, on the wolf in reach');
  const c = r.calls[0];
  assert.equal(c.a, wolf);
  assert.equal(c.s.source, 'cant');
  assert.ok(c.s.J > 500 && c.s.mat === 'cant');
  assert.ok(wolf.hp < 1, 'it was hurt');
  assert.ok(wolf.cfx && wolf.cfx.lean > 0, 'it flinches (the same show as a blow)');
  assert.ok(wolf.gnd && Math.hypot(wolf.gnd.kx, wolf.gnd.ky, wolf.gnd.kz) > 0, 'it is knocked back');
  assert.ok(lines.length === 1 && /creature/.test(lines[0]));
  assert.equal(far.hp, undefined, 'the far wolf is untouched');
  // a melee blow goes through the same reaction: a sword cut knocks a wolf back less than a troll is not moved
  const w2 = agent('wolf', 2, 3), tr = agent('troll', 2, -3);
  const r2 = rig(C, [w2, tr]);
  r2.W.strike(w2, { J: 70, edge: 'cut', mat: 'steel', land: 1, source: 'melee', weapon: 'steel_sword', dir: { x: 1, y: 0, z: 0 } });
  r2.W.strike(tr, { J: 70, edge: 'cut', mat: 'steel', land: 1, source: 'melee', weapon: 'steel_sword', dir: { x: 1, y: 0, z: 0 } });
  const kw = Math.hypot(w2.gnd.kx, w2.gnd.ky, w2.gnd.kz), kt = tr.gnd ? Math.hypot(tr.gnd.kx, tr.gnd.ky, tr.gnd.kz) : 0;
  assert.ok(kw > 8 * kt, `wolf ${kw.toFixed(2)} vs troll ${kt.toFixed(2)} m/s`);
});

test('combat.js: PUSH throws, EMBER burns over time and spreads panic, HUSH silences a cantor', async () => {
  const C = await combatjs();
  // PUSH WIND: a harmless shove along the aim (dv by mass), through strike() with J 0
  const w = agent('wolf', 5, 0);
  const r = rig(C, [w]);
  r.cant.onCreatures(verse('PUSH', 'WIND'), atAhead(), { rad: 4 }, () => {});
  assert.equal(r.calls.length, 1);
  assert.ok(r.calls[0].s.J === 0 && r.calls[0].s.dv > 5);
  assert.ok(w.gnd.kx > 5, 'thrown east along the aim');
  // EMBER: it burns for seconds, harmed every half second by fire, and runs; a wolf beside it catches, others panic
  const b = agent('wolf', 6, 0), nb = agent('wolf', 6.4, 0.9), watcher = agent('stag', 12, 0);
  const r2 = rig(C, [b, nb, watcher]);
  r2.cant.onCreatures(verse('WAKE', 'EMBER'), atAhead(), { rad: 4 }, () => {});
  assert.ok(b.cst && b.cst.burnUntil > 4, 'it burns');
  for (let i = 0; i < 60; i++) r2.frame(1 / 30);
  const fireHits = r2.calls.filter((c) => c.s.source === 'fire' && c.a === b);
  assert.ok(fireHits.length >= 3, `${fireHits.length} burns in 2 s`);
  assert.ok(b.hp < 1 && b.wpn.fleeUntil > r2.minds.ctx.now, 'hurt and fleeing');
  assert.ok(watcher.wpn && watcher.wpn.fleeUntil > r2.minds.ctx.now, 'the stag nearby panics');
  assert.ok(nb.cst && nb.cst.burnUntil > 0, 'the wolf pressed against it caught fire');
  // HUSH BEAST: a cantor goes still and cannot cast for its length
  const cantor = agent('heard_cantor', 7, 0);
  cantor.fac = { cd: 0.5 };
  const r3 = rig(C, [cantor]);
  r3.cant.onCreatures(verse('HUSH', 'BEAST'), atAhead(), { rad: 3 }, () => {});
  assert.ok(cantor.cst.hushUntil >= 8 && cantor.fac.cd >= 8);
  assert.ok(cantor.wpn.staggerUntil > 0, 'it stands still');
  r3.frame(1);
  assert.ok(cantor.fac.cd > 6, 'still hushed a second later');
});

test('combat.js: a killing blow makes the body topple and lie; a horror comes apart and leaves', async () => {
  const C = await combatjs();
  const v = agent('villager', 2, 0);
  const r = rig(C, [v]);
  r.W.strike(v, { J: 5000, edge: 'cut', mat: 'steel', land: 1, source: 'melee', weapon: 'steel_sword', dir: { x: 1, y: 0, z: 0 } });
  assert.ok(v.dead && v.cdie, 'dead, its fall begins');
  v.group = new C.THREE.Group(); v.loaded = false;
  r.lw.deathHook(v, eye, 2);
  for (let i = 0; i < 90; i++) r.lw.deathHook(v, eye, 2);
  assert.ok(v.cdie.t > 0 && v.cdie.init);
  // it toppled away from the blow (east): lying, so its up points east-ish
  const up = new C.THREE.Vector3(0, 1, 0).applyQuaternion(v.group.quaternion);
  assert.ok(up.y < 0.3, `lying (up.y ${up.y.toFixed(2)})`);
  // a horror: it sinks and is taken out of the world
  const h = agent('choir_stalker', 3, 0);
  h.group = new C.THREE.Group();
  const r2 = rig(C, [h]);
  r2.W.onDissolve(h); h.dead = true;
  for (let i = 0; i < 200 && !r2.W.gone.length; i++) { r2.frame(1 / 30); r2.lw.deathHook(h, eye, 3); }
  assert.deepEqual(r2.W.gone, [h]);
});
