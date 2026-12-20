// CALLINGS smoke: runs the game's own frame loop (main.js) in node, with the
// stand-in renderer (three-shim.mjs) and the chunk workers in-process, and plays
// the calling picker through (a Survival start: the picker, a choice, the weapon
// in hand and the arrows in the pack; a reload, a fall, Creative, a new run) and
// times its frame. Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-callings.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-call.mjs --log-level=error && node /tmp/smoke-call.mjs
import './stubs.mjs';

globalThis.location.hash = (process.env.HASH || '#') + (process.env.HASH ? '&' : '') + 'skipintro=1';   // FRONT END: straight into play, no title screen
// game clock: 60 frames a second
const realNow = performance.now.bind(performance);
let simT = realNow();
performance.now = () => simT;
let raf = null;
globalThis.requestAnimationFrame = (cb) => { raf = cb; return 1; };

// the chunk workers, in-process on a queue (as in bench.mjs)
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
    if (m.type === 'build') n++;
    for (const r of w.replies.splice(0)) w.onmessage({ data: r });
  }
}
const fire = (type, ev) => { for (const fn of (globalThis.__listeners.get(type) || [])) fn(ev); };

await import('../../src/engine/main.js');
const M = globalThis.__moon;
let frames = 0, errors = 0;
// the stand-in DOM has no parentNode: give appended elements one (weapons.js's HUD reads it)
{ const ce = globalThis.document.createElement; globalThis.document.createElement = (t) => { const e = ce(t); const ap = e.appendChild; e.appendChild = function (x) { if (x && typeof x === 'object') x.parentNode = this; return ap.call(this, x); }; e.append = function (...xs) { for (const x of xs) this.appendChild(x); }; return e; }; }
const { stats } = await import('../../src/engine/stats.js');
const { STARTER_KIT } = await import('../../src/engine/digrates.js');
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
while (realNow() - tb < (+(process.env.BUILD_S || 30)) * 1000) { step(1, 6); if (frames % 50 === 0) await new Promise((r) => setTimeout(r, 1)); if (!Q.length && M.terrain.stats.queued === 0 && frames > 400) break; }
const C = globalThis.__callings, S = globalThis.__survival, I = globalThis.__items, P = globalThis.__progression, B = M.body || globalThis.__body;
const ok = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) errors++; };
ok(!!C && !!S && !!I && !!P, 'callings, survival, items and progression installed');
ok(!C.open, 'no picker in Creative');
S.setMode('survival'); step(150, 1);
ok(C.open, 'Survival start: the picker shows after a moment');
const pack = M.dig.pack;
const arrows0 = pack.kgOf('arrows'), bows0 = P.sheet.skills.bows;
ok(C.choose('hunter'), 'chose the Fell-tracker');
ok(!C.open && I.gear.mainBase() === 'self_bow', 'a self bow in the main hand: ' + I.gear.mainBase());
ok(pack.owns('self_bow'), 'the pack knows the bow (key 1, the arrow count)');
ok(Math.abs(pack.kgOf('arrows') - arrows0 - 0.36) < 1e-6, 'twelve flint arrows in the pack: ' + pack.kgOf('arrows').toFixed(3) + ' kg');
ok(P.sheet.skills.bows >= bows0 + 5 - 1e-9 && stats.of('skills') !== undefined, `Bows ${bows0} -> ${P.sheet.skills.bows}`);
ok(/Fell-tracker/.test(C.line()), 'Character line: ' + C.line());
ok(!C.choose('warden'), 'a second choice is refused');
step(30, 1);
// a reload of this planet: nothing again
C.key = ''; step(150, 1);
ok(!C.open && C.saved && C.saved.id === 'hunter', 'after a reload: no picker, the calling is kept');
ok(I.gear.items.filter((it) => it.base === 'self_bow').length === 1, 'one bow, not two');
// a fall: gear is kept, no regrant
const run = B && B.run;
if (run) {
  run.collapse(pack.items, { x: M.pos.x, y: M.pos.y, z: M.pos.z });
  step(150, 1);
  ok(!C.open && I.gear.mainBase() === 'self_bow', 'after a fall: the bow is still in hand, no picker');
} else console.log('(no body run reachable; fall skipped)');
// Creative: no picker, no line
S.setMode('creative'); step(150, 1);
ok(!C.open && C.line() === '', 'Creative: no picker, no calling line');
S.setMode('survival'); step(150, 1);
ok(!C.open, 'back in Survival: still chosen');
// a new Survival run forgets the calling: the picker shows again; closing it keeps the Warden oath
if (run) {
  run.started = false;
  const r = run.applyKit(pack, 'survival', STARTER_KIT, 'survival');
  step(150, 1);
  ok(r.gaveFood && C.open, 'a new Survival run: the picker shows again');
  ok(C.choose('warden', true) && I.gear.mainBase() === 'fire_spear', 'closing it: the Seal-sworn, a fire-hardened spear in hand');
}
M.dig.renderDrawer(true); P.render();
// time the callings frame
{
  const io = { pos: M.pos, dt: 1 / 60 };
  let ft = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const a = realNow(); C._frame(io, 2e9 + i * (1000 / 60)); ft += realNow() - a; }
  console.log('callings frame (average over 4,000 frames, its 4 Hz check included):', (ft / N * 1000).toFixed(2), 'µs');
  ft = 0; let n = 0;
  for (let i = 0; i < 400; i++) { const a = realNow(); C._frame(io, 3e9 + i * 300); ft += realNow() - a; n++; }
  console.log('callings frame (every call a 4 Hz check, worst case):', (ft / n * 1000).toFixed(2), 'µs');
}
ok(!C.errors, 'no errors inside the callings hooks' + (C.lastError ? ': ' + C.lastError.stack : ''));
ok(!P.errors && !(I.errors), 'no errors in progression or items' + (P.lastError ? ': ' + P.lastError.stack : '') + (I.lastError ? ': ' + I.lastError.stack : ''));
console.log('callings perf', JSON.stringify(C.perf()));
console.log('frames', frames, 'errors', errors);
process.exit(errors ? 1 : 0);
