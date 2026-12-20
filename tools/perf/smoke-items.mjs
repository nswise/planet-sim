// Runs the game's own frame loop (main.js) in node, with a stand-in renderer
// (three-shim.mjs) and the chunk workers run in-process, to catch mistakes in
// the PERF hooks without a browser. Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-main.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke.mjs --log-level=error && node /tmp/smoke.mjs
// HASH='#depth=log' runs it with the old depth buffer.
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
// ---- RPG ITEMS smoke (tools/perf/smoke-items.mjs): the item layer in the running frame loop ----
// Same build line as smoke-main.mjs, with this file:
//   npx esbuild tools/perf/smoke-items.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-items.mjs --log-level=error && node /tmp/smoke-items.mjs
// the stand-in DOM has no parentNode: give appended elements one (weapons.js's HUD reads it)
{ const ce = globalThis.document.createElement; globalThis.document.createElement = (t) => { const e = ce(t); const ap = e.appendChild; e.appendChild = function (x) { if (x && typeof x === 'object') x.parentNode = this; return ap.call(this, x); }; e.append = function (...xs) { for (const x of xs) this.appendChild(x); }; return e; }; }
const { LOOT_GAME } = await import('../../src/engine/lootmath.js');
const { stats } = await import('../../src/engine/stats.js');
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
const I = globalThis.__items, S = globalThis.__survival, W = globalThis.__weapons, B = globalThis.__body;
const ok = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) errors++; };
ok(!!I && !!S && !!W && !!B, 'items, survival, weapons and body installed');
S.setMode('survival'); step(20, 1);
ok(I.gear.mode === 'survival', 'the gear store follows the mode: ' + I.gear.mode);
const pack = M.dig.pack;
// a crafted Rawhide Cap: stone knife (an item now), hide, the armoury recipe
M.dig.grant('stone_knife'); pack._add('hide', 'Hide', 'hide', 2);
ok(pack.owns('stone_knife') && I.gear.owns('stone_knife'), 'a granted Stone Knife is an item and pack.owns still sees it');
const n0 = I.gear.items.length;
const st = S.crafter.start('make_hide_head', { creative: false });
ok(st.ok, 'the armoury recipe starts: ' + (st.reason || 'yes'));
S.crafter.tick(1e6, { heat: true }); step(5, 1);
ok(I.gear.items.length === n0 + 1 && I.gear.inSlot('head'), 'the cap is made and worn: ' + (I.gear.inSlot('head') || {}).name);
// a dropped item, taken with E
I.dropHere(); step(3, 1);
const c0 = I.gear.items.length;
fire('keydown', { code: 'KeyE', preventDefault() {} }); fire('keyup', { code: 'KeyE' }); step(3, 1);
ok(I.gear.items.length === c0 + 1, 'E takes the item lying at your feet');
// loot on a killed person (drop chance forced to 1)
for (const k of Object.keys(LOOT_GAME.DROP)) LOOT_GAME.DROP[k] = 1;
const lw = M.livingWorld || globalThis.__moon.livingWorld;
let victim = lw && lw.agents.find((a) => a.spec && (a.spec.kind === 'npc' || a.spec.kind === 'monster') && !a.dead);
if (lw && victim) {
  W.strike(victim, { J: 1e6, edge: 'cut', mat: 'steel', source: 'melee' });
  ok(victim.dead && victim.loot && victim.loot.some((x) => x.inst), `a slain ${victim.id} carries gear: ${(victim.loot.find((x) => x.inst) || {}).name}`);
} else console.log('(no person or monster near the start to test loot on; skipped)');
// a bite with armour on
const b = lw && lw.agents.find((a) => a.id === 'wolf' || (a.spec && a.spec.kind !== 'horror'));
I.give('plate_body'); const plate = I.gear.items.find((x) => x.base === 'plate_body');
if (plate) I.wear(plate.uid);
ok(stats.get('armour_cut') > 500, 'plate worn: armour vs cuts ' + stats.get('armour_cut'));
if (b && lw.minds && lw.minds.onBite) { B.state.health = 100; lw.minds.onBite({ ...b, id: 'orc', pos: b.pos, spec: { kind: 'monster' } }, 16); ok(B.state.health > 100 - 12 * 0.5, 'an orc blow through plate takes ' + (100 - B.state.health).toFixed(1) + ' Health (unarmoured 12-20)'); }
// currencies and salvage
pack._add('mark of binding', 'Mark of Binding', 'currency', 0.02);
const target = I.gear.items.find((x) => x.rarity === 'plain' && !I.gear.slotOf(x.uid)) || I.gear.items[0];
const nm = target.name; I.useCurrency(target.uid, 'binding');
ok(target.affixes.length >= 1 && pack.kgOf('mark of binding') < 1e-6, `a Mark of Binding: ${nm} -> ${target.name}`);
const kg0 = pack.totalKg; I.salvage(target.uid);
ok(!I.gear.get(target.uid) && pack.kgOf('ward-ash') > 0, 'salvage gives ward-ash back; load ' + kg0.toFixed(2) + ' -> ' + pack.totalKg.toFixed(2) + ' kg');
M.dig.renderDrawer(true); I.render();
// run on and measure: 30 items on the ground around you, the item frame timed on the real clock
for (let i = 0; i < 30; i++) I.dropHere();
step(300, 1);
{
  const io = { pos: M.pos, U: M.pos.clone().normalize(), F: new (M.pos.constructor)(1, 0, 0) };
  let ft = 0; const N = 2000;
  for (let i = 0; i < N; i++) { const a = realNow(); I._frame(io, 1e9 + i * 200); ft += realNow() - a; }
  console.log('item frame (markers for 30 ground items, the look test every call, worst case):', (ft / N * 1000).toFixed(1), 'µs');
}
ok(!I.errors, 'no errors inside the item frame' + (I.lastError ? ': ' + I.lastError.stack : ''));
console.log('items perf', JSON.stringify(I.perf()), 'stats', JSON.stringify(stats.all()));
console.log('frames', frames, 'errors', errors);
process.exit(errors ? 1 : 0);
