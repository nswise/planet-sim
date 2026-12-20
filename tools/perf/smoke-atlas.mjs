// ATLAS smoke run: the game's own frame loop (main.js) in node with the chunk
// workers in-process (as smoke-dungeons.mjs). It waits for the atlas, then
// teleports to four places in four provinces around the moon (a village, an
// archive or shrine, a hunters' camp on the far side, a waystation): streams
// the ground there, lets the atlas build the settlement (pieces, folk, the board,
// the trader), opens the board, relights a waystation's hearth (no roads here),
// and goes to a dungeon of a new kind near one of them: registered with
// dungeons.js, carved and furnished. 0 errors wanted. It also times the atlas's
// frame and its 3 Hz tick on the real clock.
// Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-atlas.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-atlas.mjs --log-level=error && node /tmp/smoke-atlas.mjs
import './stubs.mjs';

globalThis.location.hash = '#skipintro=1';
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
    if (m.type === 'build') n++;
    for (const r of w.replies.splice(0)) w.onmessage({ data: r });
  }
}
await import('../../src/engine/main.js');
const THREEm = await import('three');
const M = globalThis.__moon;
let frames = 0, errors = 0, fails = 0;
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
while (!M.terrain.ready && realNow() - t0 < 180000) { step(1, 1); await new Promise((r) => setTimeout(r, 2)); }
console.log('terrain ready after', frames, 'frames,', ((realNow() - t0) / 1000).toFixed(0), 's');
const AT = globalThis.__atlas, DG = globalThis.__dungeons;
let w = 0;
while ((!AT.ready() || !DG.list().length) && w < 1500) { step(10, 2); w += 10; }
const pf = AT.perf();
console.log(`atlas ready after ${w} more frames: ${pf.provinces} provinces, ${pf.places} places, made in ${pf.genMs} ms (sim clock; see the tests for node timing)`);
if (!AT.ready()) { console.log('FAIL: no atlas'); process.exit(1); }
const events = [];
AT.onEvent((e) => events.push(e));
const here = () => { const p = M.pos, l = Math.hypot(p.x, p.y, p.z); return [p.x / l, p.y / l, p.z / l]; };
console.log('the start is in', JSON.stringify(AT.provinceAt(here())));

function prestream(n = 160) {
  const v = M.pos.clone();
  let idle = 0, i = 0;
  for (; i < n && idle < 40; i++) { M.terrain.update(v, 1e6 + frames * 1000 + i); const q = Q.length; pump(12); idle = q === 0 ? idle + 1 : 0; }
  M.terrain.root.updateMatrixWorld(true);
  return i;
}
const provs = AT.provinces();
const prov = (id) => provs.find((p) => p.id === id);
const used = new Set();
function pickPlace(kinds, test) {
  const all = AT.places({ kind: kinds }).filter((p) => !p.id.startsWith('waystation_start') && p.id !== 'stillwater' && !used.has(p.provinceId) && test(p, prov(p.provinceId)));
  const p = all[Math.floor(all.length / 2)] || null;
  if (p) used.add(p.provinceId);
  return p;
}
const targets = [
  pickPlace(['village'], (p, v) => v.tier >= 2 && v.tier <= 5),
  pickPlace(['archive', 'shrine'], (p, v) => v.tier >= 5),
  pickPlace(['camp'], (p, v) => v.region === 'far'),
  pickPlace(['waystation'], (p, v) => v.tier >= 3),
].filter(Boolean);
console.log('targets:', targets.map((p) => `${p.id} (${p.kind}, ${p.name}, ${prov(p.provinceId).name}, tier ${prov(p.provinceId).tier})`).join('; '));
if (targets.length < 4) { console.log('FAIL: fewer than four targets'); fails++; }

for (const p of targets) {
  const tA = realNow();
  AT.goTo(p.id, 600);
  const it = prestream();
  step(40, 4);
  const pv = AT.provinceAt(here());
  const ent = events.filter((e) => e.type === 'province_entered').slice(-1)[0];
  let b = AT.built().find((x) => x.id === p.id);
  console.log(`${p.id}: streamed ${it} updates; province ${pv.id} ${pv.name} (tier ${pv.tier}); entered event ${ent ? ent.id : 'none'}; built ${b ? b.pieces + ' pieces' : 'NO'}`);
  if (!ent || ent.id !== pv.id) { console.log('  FAIL: no province_entered for', pv.id); fails++; }
  if (!b || b.pieces < 5) { console.log('  FAIL: not built'); fails++; }
  // walk in: the folk come out, the board, the trader, the hearth
  AT.goTo(p.id, 25);
  prestream(100);
  step(60, 4);
  b = AT.built().find((x) => x.id === p.id);
  const folk = (M.livingWorld || globalThis.__livingWorld || { agents: [] }).agents.filter((a) => a.atlasFolk && a.atlasFolk.placeId === p.id);
  console.log(`  standing in it: ${b ? b.pieces : 0} pieces, folk ${folk.length} (${folk.map((a) => `${a.atlasFolk.name} the ${a.atlasFolk.role}, ${a.id}`).join('; ')}); known ${AT.known(p.id)}`);
  if (!AT.known(p.id)) { console.log('  FAIL: not discovered'); fails++; }
  if (p.kind === 'waystation') {
    const lit0 = b && b.lit;
    const ok = AT._light(p.id);
    step(10, 2);
    const lit1 = AT.built().find((x) => x.id === p.id);
    console.log(`  hearth: lit before ${lit0}, relight ${ok}, lit after ${lit1 && lit1.lit}; hearth at ${JSON.stringify(AT.hearth(p.id))}; waystation_found ${events.some((e) => e.type === 'waystation_found' && e.id === p.id)}`);
    if (!lit1 || !lit1.lit) { console.log('  FAIL: hearth not lit'); fails++; }
  } else {
    const ok = AT._openBoard(p.id);
    console.log(`  board opened: ${ok}; event ${events.some((e) => e.type === 'board_opened' && e.id === p.id)}`);
    AT._closePanel();
    if (!ok) fails++;
    if (!folk.length) { console.log('  FAIL: no folk'); fails++; }
    if (folk.length && !folk.some((a) => a.atlasFolk.role === 'trader')) { console.log('  FAIL: no trader'); fails++; }
    const FX = globalThis.__factions;
    if (FX && FX.talkHook && folk[0]) { const t = FX.talkHook(folk[0]); console.log(`  talk to ${folk[0].atlasFolk.name}: ${t}`); AT._closePanel(); if (!t) fails++; }
  }
  console.log(`  ${((realNow() - tA) / 1000).toFixed(1)} s`);
}

// landmarks: a few kinds near the last target, shown in sight, solid when near, discovered
{
  const u0 = here();
  const d2 = (p) => (p.dir[0] - u0[0]) ** 2 + (p.dir[1] - u0[1]) ** 2 + (p.dir[2] - u0[2]) ** 2;
  const lms = AT.places({ kind: 'landmark' }).sort((a, b) => d2(a) - d2(b));
  const pick = [], subs = new Set();
  for (const p of lms) { if (!subs.has(p.sub)) { subs.add(p.sub); pick.push(p); } if (pick.length >= 3) break; }
  for (const p of pick) {
    AT.goTo(p.id, 400);
    prestream(60);
    step(30, 4);
    const L = AT.landmarks().find((x) => x.id === p.id);
    console.log(`${p.id} (${p.sub}, ${p.name}): shown ${L && L.shown}, ${L && L.parts} parts, ${L && L.solid} solid pieces at 400 m; known ${AT.known(p.id)}`);
    if (!L || !L.shown || !L.parts) { console.log('  FAIL: landmark not shown'); fails++; }
    if (!L || !L.solid) { console.log('  FAIL: landmark not solid near'); fails++; }
    if (!AT.known(p.id)) { console.log('  FAIL: landmark not discovered'); fails++; }
    AT.goTo(p.id, 3000);
    step(25, 2);
    const L2 = AT.landmarks().find((x) => x.id === p.id);
    console.log(`  from 3 km: shown ${L2 && L2.shown}, solid ${L2 && L2.solid}`);
    if (L2 && L2.solid) { console.log('  FAIL: still solid from 3 km'); fails++; }
  }
}

// a dungeon of a new kind near the last target
{
  const near = [];
  const u0 = here();
  const dgs = AT.places({ kind: 'dungeon' }).filter((p) => p.dungeonKind !== 'barrow');
  dgs.sort((a, b) => (a.dir[0] - u0[0]) ** 2 + (a.dir[1] - u0[1]) ** 2 + (a.dir[2] - u0[2]) ** 2 - ((b.dir[0] - u0[0]) ** 2 + (b.dir[1] - u0[1]) ** 2 + (b.dir[2] - u0[2]) ** 2));
  for (const kind of ['founder_vault', 'lava_tube', 'heard_catacomb', 'ringfall_pit', 'tidal_rift']) { const x = dgs.find((p) => p.dungeonKind === kind); if (x) near.push(x); if (near.length >= 2) break; }
  for (const p of near) {
    const tA = realNow();
    AT.goTo(p.id, 150);
    prestream(160);
    step(30, 4);
    const g = DG.get(p.id);
    console.log(`${p.id} (${p.dungeonKind}, ${p.name}, tier ${p.tier}): registered ${AT.perf().dungeons > 0 && !!g}; carved ${g && g.carved}; rooms ${g && g.rooms}; boss ${g && g.boss}; spawns ${g && g.spawns}`);
    if (!g || !g.carved) { console.log('  FAIL: not carved'); fails++; }
    const S = DG._D.byId.get(p.id);
    console.log(`  built ${!!(S && S.group)} in ${S && S.buildMs} ms; ${S && S.ops} ops carved in ${S && S.carveMs} ms; ${((realNow() - tA) / 1000).toFixed(1)} s`);
    if (!S || !S.group) fails++;
    DG.goTo(p.id);
    step(60, 4);
    console.log(`  at its mouth: found ${AT.known(p.id)}; dungeon events ${events.filter((e) => e.id === p.id).map((e) => e.type).join(', ')}`);
  }
}

// the atlas's own cost, on the real clock
{
  const AT_ = AT._AT, io = { pos: M.pos, dt: 1 / 60, F: new THREEm.Vector3(0, 0, 1) };
  let tF = realNow();
  for (let i = 0; i < 1200; i++) AT_.frame(io);
  const frameMs = (realNow() - tF) / 1200;
  let worst = 0, sum = 0;
  for (let i = 0; i < 40; i++) { AT_.tickT = 0; const t1 = realNow(); AT_.frame(io); const k = realNow() - t1; sum += k; worst = Math.max(worst, k); }
  console.log(`atlas frame ${frameMs.toFixed(4)} ms on average (a tick every 0.3 s included); a tick ${(sum / 40).toFixed(3)} ms average, ${worst.toFixed(3)} ms worst (node, real clock)`);
}
const per = AT.perf();
console.log('landmarks shown at the end:', JSON.stringify(AT.landmarks()));
console.log('perf:', JSON.stringify(per), 'internal errors', AT._AT.errors, AT._AT.lastError ? AT._AT.lastError.stack : '');
console.log('dungeons perf:', JSON.stringify(DG.perf()), DG._D.lastError ? DG._D.lastError.stack : '');
console.log('events:', JSON.stringify(events.reduce((o, e) => { o[e.type] = (o[e.type] || 0) + 1; return o; }, {})));
console.log('frames', frames, 'frame errors', errors, 'smoke problems', fails);
process.exit(errors || fails || AT._AT.errors || DG._D.errors ? 1 : 0);
