// COMBAT (slice 1): runs the game's own frame loop (main.js) in node, as
// smoke-main.mjs does, and checks the combat hooks with the real ground meshes:
// creatures spawned near you stand on the real ground, a pit dug under one
// drops it in and holds it, blows and a Verse show their reactions, and the
// per-frame cost of the combat code (real time, not the simulated clock).
// Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-combat.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-combat.mjs --log-level=error && node /tmp/smoke-combat.mjs
import './stubs.mjs';

globalThis.location.hash = process.env.HASH || '';
const realNow = performance.now.bind(performance);
let simT = realNow();
performance.now = () => simT;
let raf = null;
globalThis.requestAnimationFrame = (cb) => { raf = cb; return 1; };
const Q = [];
let current = null;
globalThis.postMessage = (m) => { current.replies.push(m); };
await import('../../src/engine/worker.js');
const handle = globalThis.onmessage;
globalThis.Worker = class { constructor() { this.replies = []; } postMessage(m) { Q.push([this, m]); } terminate() {} };
function pump(maxJobs) {
  let n = 0;
  while (Q.length && n < maxJobs) {
    const [w, m] = Q.shift();
    current = w;
    handle({ data: m });
    if (m.type === 'build' || m.type === 'remesh') n++;
    for (const r of w.replies.splice(0)) w.onmessage({ data: r });
  }
}
const fire = (type, ev) => { for (const fn of (globalThis.__listeners.get(type) || [])) fn(ev); };
await import('../../src/engine/main.js');
const M = globalThis.__moon, CB = globalThis.__combat, WP = globalThis.__weapons, lw = M.livingWorld;
let frames = 0, errors = 0;
const step = (n, jobs = 1) => {
  for (let i = 0; i < n; i++) {
    simT += 1000 / 60;
    const cb = raf; raf = null;
    try { cb(simT); } catch (e) { errors++; if (errors < 4) console.log('FRAME ERROR', e && e.stack); if (!raf) raf = cb; }
    pump(jobs);
    frames++;
  }
};
const t0 = realNow();
while (!M.terrain.ready && realNow() - t0 < 120000) { step(1, 1); await new Promise((r) => setTimeout(r, 2)); }
const tb = realNow();
while (realNow() - tb < (+(process.env.BUILD_S || 200)) * 1000) { step(1, 6); if (frames % 50 === 0) await new Promise((r) => setTimeout(r, 1)); if (!Q.length && M.terrain.stats.queued === 0 && frames > 400) break; }
fire('keydown', { code: 'KeyG', preventDefault() {} }); fire('keyup', { code: 'KeyG' });   // walk
step(120, 2);
const fine = M.terrain.shown.filter((n) => n.group && n.group.visible && n.l <= 3).length;
console.log('combat installed:', !!CB, '; fine chunks shown', fine, '; built in', ((realNow() - tb) / 1000).toFixed(0), 's');
const V3 = M.camera.position.constructor;
const P = M.pos, U = P.clone().normalize();
const E = new V3(0, 1, 0).cross(U).normalize(), N = U.clone().cross(E);
const onGround = (d, e) => { const q = P.clone().addScaledVector(N, d).addScaledVector(E, e).normalize(); return q.multiplyScalar(M.R + M.terrain.groundHeight(q.x, q.y, q.z)); };
// a few creatures 3-12 m ahead
lw.clear();
const ids = ['wolf', 'villager', 'troll', 'stag', 'goblin', 'wolf', 'pilgrim', 'orc'];
const A = ids.map((id, i) => lw.spawn(id, onGround(4 + i * 1.2, (i % 3 - 1) * 2.5), null, { persistent: true }));
for (const a of A) a.state = 'idle';
step(60, 1);
const report = (a) => `${a.id}: mode ${a.gnd ? a.gnd.mode : '-'}, feet ${(Math.hypot(a.pos.x, a.pos.y, a.pos.z) - M.R).toFixed(2)} m vs map ${M.terrain.groundHeight(...(() => { const u = a.pos.clone().normalize(); return [u.x, u.y, u.z]; })()).toFixed(2)} m`;
for (const a of A.slice(0, 4)) console.log('  ', report(a));
console.log('ground rays/frame', CB.ground.stats.frameRays, '; unstick', CB.ground.stats.unstick);
// cost: real time of livingWorld.update for 300 frames, with the ground on (as in play) and off
const up = lw.update;
let acc = 0, n = 0;
lw.update = (args) => { const t = realNow(); up(args); acc += realNow() - t; n++; };
step(300, 1);
const withGround = acc / n;
const cmb = { ms: 0 };
CB.ground.enabled = false; const en = Object.getOwnPropertyDescriptor(CB.ground, 'enabled');
Object.defineProperty(CB.ground, 'enabled', { get: () => false, set: () => {}, configurable: true });
acc = 0; n = 0; step(300, 1);
const noGround = acc / n;
Object.defineProperty(CB.ground, 'enabled', { value: true, writable: true, configurable: true }); void en; void cmb;
lw.update = up;
console.log(`living world update (8 creatures, real ms/frame): ground on ${withGround.toFixed(3)}, ground off ${noGround.toFixed(3)}`);
// a pit under the wolf: 2 m deep
const wolf = A[0];
step(30, 1);
const before = Math.hypot(wolf.pos.x, wolf.pos.y, wolf.pos.z) - M.R;
M.modifyTerrain(wolf.pos.clone(), { x: 1.8, y: 2.2, z: 1.8 }, 'subtract', 0, 'box');
for (let k = 0; k < 200; k++) { step(1, 4); await new Promise((r) => setTimeout(r, 1)); }
const after = Math.hypot(wolf.pos.x, wolf.pos.y, wolf.pos.z) - M.R;
console.log(`pit dug under the wolf: feet ${before.toFixed(2)} -> ${after.toFixed(2)} m (${(before - after).toFixed(2)} m down), mode ${wolf.gnd.mode}`);
// make it walk for 6 s: it stays in
wolf.state = 'wander';
step(360, 2);
const later = Math.hypot(wolf.pos.x, wolf.pos.y, wolf.pos.z) - M.R;
console.log(`after 6 s of wandering: feet ${later.toFixed(2)} m (held: ${later < before - 1})`);
// blows: a sword cut on the villager, a REND on the troll
const vil = A[1], tr = A[2];
WP.strike(vil, { J: 70, edge: 'cut', mat: 'steel', land: 1, source: 'melee', weapon: 'steel_sword', dir: { x: N.x, y: N.y, z: N.z } });
step(2, 1);
console.log('villager struck:', { hp: +vil.hp.toFixed(2), flinch: !!vil.cfx, knock: vil.gnd ? +Math.hypot(vil.gnd.kx, vil.gnd.ky, vil.gnd.kz).toFixed(2) : 0, particles: CB.fx.n });
const lines = [];
const at = { pos: P.clone(), dir: N.clone(), aimP: tr.pos.clone(), spec: { len: 10, halfDeg: 18 } };
CB.onCreatures({ name: 'REND STONE', clauses: [{ verb: 'REND', noun: 'STONE', vector: 'BOLT' }], powerMult: 1, deepTier: 1 }, at, { rad: 4 }, (s) => lines.push(s));
step(2, 1);
console.log('REND STONE on the troll:', lines, { hp: +(tr.hp ?? 1).toFixed(2), flinch: !!tr.cfx });
WP.strike(vil, { J: 4000, edge: 'cut', mat: 'steel', land: 1, source: 'melee', weapon: 'steel_sword', dir: { x: N.x, y: N.y, z: N.z } });
step(90, 1);
console.log('villager killed:', { dead: vil.dead, toppled: vil.cdie ? +vil.cdie.t.toFixed(2) : null, loot: !!vil.loot });
// the combat module's own per-frame work, in real time: bursts (a few dozen live
// particles), the bars (all creatures marked hostile), statuses with one creature burning
{
  const F = M.camera.getWorldDirection(new V3());
  for (const a of lw.agents) if (!a.dead) a.cbarT = 1e9;
  CB.fx.burst(A[3].pos, null, 'blood', 40, Math.hypot(A[3].pos.x, A[3].pos.y, A[3].pos.z));
  let t = realNow();
  for (let i = 0; i < 600; i++) CB.fx.update(1 / 60, P, F, lw.agents, 100 + i / 60, () => true, 7.8);
  const fxMs = (realNow() - t) / 600;
  console.log(`combat fx update (particles, marker, ${CB.fx.barPick.length} bars): ${(fxMs * 1000).toFixed(1)} us/frame`);
}
console.log('combat perf', JSON.stringify(CB.perf()), 'frames', frames, 'errors', errors);
process.exit(errors ? 1 : 0);
