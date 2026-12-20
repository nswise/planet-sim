// RPG PROGRESSION smoke: runs the game's own frame loop (main.js) in node, with
// the stand-in renderer (three-shim.mjs) and the chunk workers in-process, and
// plays the progression layer through (Survival: a kill, a craft, a scoop, a
// feat, the drawer) and times its frame. Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-progression.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-prog.mjs --log-level=error && node /tmp/smoke-prog.mjs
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
const { MineralId } = await import('../../src/engine/minerals.js');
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
const P = globalThis.__progression, S = globalThis.__survival, W = globalThis.__weapons;
const ok = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) errors++; };
ok(!!P && !!S && !!W, 'progression, survival and weapons installed');
S.setMode('survival'); step(20, 1);
const sh = () => P.sheet;
ok(sh().level === 1 && sh().xp === 0, 'a new Survival sheet: level ' + sh().level);
const pack = M.dig.pack;
// a kill: experience by danger and a weapon skill
const lw = M.livingWorld;
const victim = lw && lw.agents.find((a) => a.spec && (a.spec.kind === 'npc' || a.spec.kind === 'monster') && !a.dead);
if (victim) {
  const x0 = sh().xp, b0 = sh().skills.blades;
  W.strike(victim, { J: 1e6, edge: 'cut', mat: 'steel', source: 'melee', weapon: 'steel_sword' });
  ok(sh().xp > x0 && sh().skills.blades > b0, `slaying a ${victim.id}: +${sh().xp - x0} xp, Blades ${b0.toFixed(2)} -> ${sh().skills.blades.toFixed(2)}`);
} else console.log('(no person or monster near the start; kill skipped)');
// a first craft: experience and Smithing
pack._add('hide', 'Hide', 'hide', 2); M.dig.grant('stone_knife');
const x1 = sh().xp, s1 = sh().skills.smithing;
const st = S.crafter.start('make_hide_head', { creative: false });
S.crafter.tick(1e6, { heat: true }); step(5, 1);
ok(st.ok && sh().xp > x1 && sh().skills.smithing > s1, `first Rawhide Cap: +${sh().xp - x1} xp, Smithing ${s1.toFixed(2)} -> ${sh().skills.smithing.toFixed(2)}`);
// a scoop with iron ore in it: a first ore and Mining
const x2 = sh().xp, m2 = sh().skills.mining;
pack.addRemoved({ [MineralId.SOIL]: 0.01, [MineralId.IRON_ORE]: 0.002 });
ok(sh().xp > x2 && sh().skills.mining > m2 && sh().firsts.ores.includes(String(MineralId.IRON_ORE)), `a scoop with iron ore: +${sh().xp - x2} xp, Mining ${sh().skills.mining.toFixed(2)}`);
// level up to 3 (experience, as if earned) and take a feat
P.xp(2000, { raw: true }, 'smoke');
ok(sh().level >= 3 && sh().featFree() >= 1 && sh().attrFree() >= 2, `level ${sh().level}: ${sh().attrFree()} points, ${sh().featFree()} feat`);
for (let i = 0; i < 6; i++) P.spend('grit');
ok(stats.get('max_health') >= 9 - 1e-9, 'Grit feeds max_health through source attr: ' + JSON.stringify(stats.of('attr')));
P.chooseFeat('night_watch');
ok(sh().feats.includes('night_watch') && stats.of('feats').cold_clo === 0.15, 'Night Watch taken: ' + JSON.stringify(stats.of('feats')));
// the drawer, and Creative's own sheet
M.dig.renderDrawer(true); P.render();
S.setMode('creative'); step(10, 1);
ok(sh().level === 1, 'Creative has its own sheet (level ' + sh().level + ')');
const cx = sh().xp; P.xp(500, { raw: true }); ok(sh().xp === cx, 'nothing is gained in Creative');
S.setMode('survival'); step(10, 1);
ok(sh().feats.includes('night_watch'), 'back in Survival the sheet is there again');
// run on and time the progression frame
step(300, 1);
{
  const io = { pos: M.pos, dt: 1 / 60 };
  let ft = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const a = realNow(); P._frame(io, 2e9 + i * (1000 / 60)); ft += realNow() - a; }
  console.log('progression frame (average over 4,000 frames, its 4 Hz work included):', (ft / N * 1000).toFixed(2), 'µs');
  ft = 0; let n = 0;
  for (let i = 0; i < 400; i++) { const a = realNow(); P._frame(io, 3e9 + i * 300); ft += realNow() - a; n++; }
  console.log('progression frame (every call a slow tick, worst case):', (ft / n * 1000).toFixed(2), 'µs');
}
ok(!P.errors, 'no errors inside the progression hooks' + (P.lastError ? ': ' + P.lastError.stack : ''));
console.log('progression perf', JSON.stringify(P.perf()), 'skills', JSON.stringify(stats.of('skills')));
console.log('frames', frames, 'errors', errors);
process.exit(errors ? 1 : 0);
