// Runs the game's own frame loop (main.js) in node, with a stand-in renderer
// (three-shim.mjs) and the chunk workers run in-process, to catch mistakes in
// the PERF hooks without a browser. Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-main.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke.mjs --log-level=error && node /tmp/smoke.mjs
// HASH='#depth=log' runs it with the old depth buffer.
// FRONT END: the run starts straight in play (#skipintro=1, no title screen);
// FE=1 runs the title, a Creative new game, the intro (skipped), the pause menu
// and Continue instead of skipping them (see the end of this file).
import './stubs.mjs';

globalThis.location.hash = (process.env.HASH || '') + (process.env.FE === '1' ? '' : (process.env.HASH ? '&' : '#') + 'skipintro=1');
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
console.log('terrain ready after', frames, 'frames,', ((realNow() - t0) / 1000).toFixed(0), 's; depth', M.pipe.mode);
// let the ground near the start build (a few hundred chunks)
const tb = realNow();
while (realNow() - tb < (+(process.env.BUILD_S || 150)) * 1000) { step(1, 6); if (frames % 50 === 0) await new Promise((r) => setTimeout(r, 1)); if (!Q.length && M.terrain.stats.queued === 0 && frames > 400) break; }
console.log('built for', ((realNow() - tb) / 1000).toFixed(0), 's:', M.terrain.stats.shown, 'chunks shown');
// walk forward (W) for 5 s, light the lantern, then fly up (G) for 3 s
fire('keydown', { code: 'KeyL', preventDefault() {} }); fire('keyup', { code: 'KeyL' });
fire('keydown', { code: 'KeyW', preventDefault() {} });
step(300, 1);
const p1 = M.perf();
fire('keydown', { code: 'KeyG', preventDefault() {} }); fire('keyup', { code: 'KeyG' });
fire('keydown', { code: 'Space', preventDefault() {} });
step(180, 1);
fire('keyup', { code: 'Space' }); fire('keyup', { code: 'KeyW' });
const p2 = M.perf();
// back to walking, dig mode (V) aimed at the ground for 1 s
fire('keydown', { code: 'KeyG', preventDefault() {} }); fire('keyup', { code: 'KeyG' });
step(120, 1);
fire('keydown', { code: 'KeyV', preventDefault() {} }); fire('keyup', { code: 'KeyV' });
step(60, 1);
{
  const P = M.pos, l = Math.hypot(P.x, P.y, P.z), down = { x: -P.x / l, y: -P.y / l, z: -P.z / l };
  const g = M.dig.aimGround(P, new (M.camera.position.constructor)(down.x, down.y, down.z));
  console.log('dig aim straight down finds the ground at', g ? g.dist.toFixed(2) + ' m' : 'nothing', '(eye 1.7 m up)');
  const near = [];
  for (const n of M.terrain.shown) { if (n.l > 3 || !n.group || !n.group.visible) continue; const gp = n.group.position, sz = n.size; if (gp.x > 8 || gp.x + sz < -8 || gp.y > 8 || gp.y + sz < -8 || gp.z > 8 || gp.z + sz < -8) continue; for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c); }
  const THREEm = await import('three');
  const rc = new THREEm.Raycaster(); rc.set(new THREEm.Vector3(), new THREEm.Vector3(down.x, down.y, down.z)); rc.near = 0.5; rc.far = 30;
  const h3 = rc.intersectObjects(near, false);
  const levels = M.terrain.shown.filter((n) => n.group && n.group.visible && n.l <= 3).length;
  console.log('near ground meshes under the eye', near.length, '; shown fine chunks', levels, '; three.js Raycaster:', h3.length ? h3[0].distance.toFixed(2) + ' m' : 'nothing', '; ground height check: eye', (Math.hypot(P.x, P.y, P.z) - 3390000).toFixed(1), 'm, ground', M.terrain.groundHeight(-down.x, -down.y, -down.z).toFixed(1), 'm');
}
console.log('walking:', JSON.stringify({ fps: p1.fps, shadowRedrawsPerS: p1.shadowRedrawsPerS, depth: p1.depth, systems: Object.fromEntries(Object.entries(p1.systems).map(([k, v]) => [k, v.ms])) }));
console.log('flying :', JSON.stringify({ fps: p2.fps, shadowRedrawsPerS: p2.shadowRedrawsPerS }));
console.log('light pool:', M.lightPool.active, 'in use of', M.lightPool.size, '; markers', M.lightPool.markers.size, '; lantern hidden as a marker:', M.lightPool.markers.size > 0);
console.log('renders', M.renderer.renders, 'shadow redraws', M.renderer.shadowRedraws, 'render targets used', M.renderer.targets.length, 'frames', frames, 'errors', errors);
const hud = globalThis.document.getElementById('hud').innerHTML;
console.log('F3 panel has the perf lines:', /perf: frame/.test(hud) && /js ms:/.test(hud) && /shaders/.test(hud));
// QUESTS (see quests.js): the Hold placed and its people there after a walk in, the module's own cost, 0 errors
{
  const Qs = globalThis.__quests;
  if (!Qs) { console.log('QUESTS: not installed'); errors++; }
  else {
    step(120, 1);
    const si = Qs.siteInfo();
    const ws = globalThis.__firstHour && globalThis.__firstHour.siteCentre;
    if (si && si.holdPos) { const u = si.holdPos.clone().normalize(); M.pos.copy(si.holdPos).addScaledVector(u, 3); step(300, 4); }
    const people = (M.livingWorld.agents || []).filter((a) => a.questNpc).map((a) => a.questNpc);
    const tq = realNow(); let tMax = 0;
    for (let i = 0; i < 1200; i++) { const t1 = realNow(); Qs._frame({ pos: M.pos, dt: 1 / 60, eclRed: 0 }); tMax = Math.max(tMax, realNow() - t1); }
    console.log('quests frame (real clock, node):', ((realNow() - tq) / 1200).toFixed(4), 'ms average,', tMax.toFixed(3), 'ms at most (its 4 Hz tick)');
    console.log('quests:', JSON.stringify(Qs.perf()), '; hold', si && si.holdPos && ws ? `${(si.holdPos.distanceTo(ws) / 1000).toFixed(2)} km from the waystation` : 'not placed', '; people', people.join(','), '; stillwater', Qs.state('stillwater'), Qs.stage('stillwater') || '');
    if (Qs.perf().errors) { console.log('quests error:', Qs.lastError && Qs.lastError.stack); errors++; }
  }
}
// FRONT END: the menus around the game
{
  const FE = globalThis.__frontEnd;
  let feErr = 0;
  if (!FE) { console.log('FRONT END: not installed'); feErr++; }
  else if (process.env.FE === '1') {
    const seen = [FE.perf().state];
    const go = (a) => { FE.act(a); seen.push(FE.perf().state); };
    // the title showed while the ground streamed in; then New game, Creative, the intro
    go('new'); go('creative');
    step(240, 2);
    const introT = FE.intro ? FE.intro.t : -1;
    const alt = Math.hypot(M.pos.x, M.pos.y, M.pos.z) - 3390000;
    console.log('intro: running', introT > 0, 't', introT.toFixed(1), 's; camera', (alt / 1000).toFixed(0), 'km up');
    fire('keydown', { code: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });   // Escape skips it
    step(30, 1);
    seen.push(FE.perf().state);
    const pl = Math.hypot(M.pos.x, M.pos.y, M.pos.z), site = globalThis.__firstHour && globalThis.__firstHour.siteCentre;
    const altEnd = pl - 3390000 - Math.max(0, M.terrain.groundHeight(M.pos.x / pl, M.pos.y / pl, M.pos.z / pl));
    if (site) console.log('waystation', site.distanceTo(M.pos).toFixed(1), 'm away');
    console.log('after the intro: ', (altEnd).toFixed(1), 'm above the ground');
    fire('keydown', { code: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });   // pause
    const r0 = M.renderer.renders; step(30, 1); const frozen = M.renderer.renders - r0;
    seen.push(FE.perf().state);
    go('settings'); go('back'); go('quit');
    step(60, 1);
    go('continue');
    step(60, 1);
    console.log('front end states:', seen.join(' -> '), '; renders while paused:', frozen);
    if (seen.join(',') !== 'title,newgame,intro,play,pause,settings,pause,title,play') feErr++;
    // a Survival new game: the calling picker, then the intro
    fire('keydown', { code: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });
    go('quit'); step(10, 1); go('new'); go('survival');
    let waited = 0;
    while (FE.perf().state === 'calling' && !(globalThis.__callings && globalThis.__callings.open) && waited < 600) { step(10, 1); waited += 10; }
    const pickerUp = !!(globalThis.__callings && globalThis.__callings.open);
    if (pickerUp) globalThis.__callings.choose('hunter');
    step(20, 1);
    console.log('survival: picker shown', pickerUp, 'after', waited, 'frames; calling', globalThis.__callings && globalThis.__callings.saved && globalThis.__callings.saved.id, '; state', FE.perf().state, '; mode', globalThis.__survival && globalThis.__survival.mode);
    if (FE.perf().state !== 'intro' || !pickerUp) feErr++;
    FE.skipIntro(); step(10, 1);
    if (FE.perf().state !== 'play') feErr++;
    // the Low preset, then High again
    FE.settings.quality = 'low'; FE.applySettings(); step(30, 1);
    const low = { lights: M.lightPool.size, shadow: globalThis.__moon.shadowCache.light ? globalThis.__moon.shadowCache.light.shadow.mapSize.x : '?' };
    FE.settings.quality = 'high'; FE.applySettings(); step(30, 1);
    console.log('quality low: lights', low.lights, 'shadow map', low.shadow, '; high: lights', M.lightPool.size);
  } else if (FE.perf().state !== 'play') { console.log('FRONT END: #skipintro=1 did not start in play'); feErr++; }
  if (FE) {   // the two frame hooks in play (HUD: compass 15 times a second, held and Heard 4 times), real time in node (drawing calls are stand-ins)
    const tR = realNow(); for (let i = 0; i < 1200; i++) { FE.preFrame(1 / 60); FE.cameraFrame(1 / 60); }
    console.log('front end hooks in play:', ((realNow() - tR) / 1200).toFixed(4), 'ms per frame (node, JS only)');
  }
  console.log('front end:', JSON.stringify(FE ? FE.perf() : null));
  if (FE && FE.perf().errors) { console.log('front end error:', FE.lastError && FE.lastError.stack, globalThis.__feHud && globalThis.__feHud.lastError && globalThis.__feHud.lastError.stack); feErr++; }
  errors += feErr;
}
process.exit(errors ? 1 : 0);
