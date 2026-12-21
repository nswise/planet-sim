// ---- ROADS smoke (tools/perf/smoke-roads.mjs): the Founder Roads in the running frame loop ----
// Same build line as smoke-main.mjs, with this file:
//   npx esbuild tools/perf/smoke-roads.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-roads.mjs --log-level=error && node /tmp/smoke-roads.mjs
// A stand-in atlas (the real one is another branch) gives waystations round the start, two
// villages and the provinces; the run lights the start, lights the next waystation, takes the
// journey with its events, takes a crater's star-iron and a bounty, and counts errors (0).
import './stubs.mjs';

globalThis.location.hash = '#skipintro=1';
const realNow = performance.now.bind(performance);
let simT = realNow();
performance.now = () => simT;
let raf = null;
globalThis.requestAnimationFrame = (cb) => { raf = cb; return 1; };
const Qw = [];
let current = null;
globalThis.postMessage = (m) => { current.replies.push(m); };
await import('../../src/engine/worker.js');
const handle = globalThis.onmessage;
globalThis.Worker = class { constructor() { this.replies = []; } postMessage(m) { Qw.push([this, m]); } terminate() {} };
function pump(maxJobs) {
  let n = 0;
  while (Qw.length && n < maxJobs) {
    const [w, m] = Qw.shift();
    current = w;
    handle({ data: m });
    if (m.type === 'build') n++;
    for (const r of w.replies.splice(0)) w.onmessage({ data: r });
  }
}
const fire = (type, ev) => { for (const fn of (globalThis.__listeners.get(type) || [])) fn(ev); };
const RM = await import('../../src/engine/roadmath.js');

// ---- the stand-in atlas: a ring of waystations 180-420 km round the first waystation, two villages
const D = Math.PI / 180;
const offset = (u, km, brg) => {
  const ref = Math.abs(u[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const e = RM.norm([ref[1] * u[2] - ref[2] * u[1], ref[2] * u[0] - ref[0] * u[2], ref[0] * u[1] - ref[1] * u[0]]);
  const n = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]];
  const a = km / RM.R_KM, c = Math.cos(a), s = Math.sin(a), th = brg * D;
  return RM.norm([0, 1, 2].map((k) => u[k] * c + (e[k] * Math.sin(th) + n[k] * Math.cos(th)) * s));
};
let atlasPlaces = null;
globalThis.__atlas = {
  places(filter) {
    const F = globalThis.__firstHour, info = F && F.siteInfo ? F.siteInfo() : null;
    if (!info || !Array.isArray(info.dir)) return [];
    if (!atlasPlaces) {
      const u = info.dir;
      atlasPlaces = [{ id: 'waystation_start', kind: 'waystation', name: 'The First Waystation', dir: u }];
      [[200, 20], [260, 100], [310, 170], [240, 250], [330, 320], [420, 60], [450, 210]].forEach(([km, b], i) => atlasPlaces.push({ id: `ws_t${i}`, kind: 'waystation', name: `Testmark ${i}`, dir: offset(u, km, b) }));
      // the rest of the moon, coarser (so the story places can be reached)
      for (const n of RM.fallbackNodes(7, null, { spacingKm: 500 })) if (RM.arcKm(n.dir, u) > 520) atlasPlaces.push({ ...n, name: `Far ${n.id}` });
      atlasPlaces.push({ id: 'vil_a', kind: 'village', name: 'Harrowdale', dir: offset(u, 1.2, 130) });
      atlasPlaces.push({ id: 'vil_b', kind: 'village', name: 'Saltmere', dir: offset(offset(u, 200, 20), 6, 90) });
      atlasPlaces.push({ id: 'dg_x', kind: 'dungeon', name: 'The Low Barrow', dir: offset(u, 9, 40), dungeonKind: 'barrow' });
    }
    return filter && filter.kind ? atlasPlaces.filter((p) => p.kind === filter.kind) : atlasPlaces.slice();
  },
  place(id) { return (atlasPlaces || []).find((p) => p.id === id) || null; },
  provinceAt(dir) { const F = globalThis.__firstHour.siteInfo(); const km = RM.arcKm(dir, F.dir); return { id: `p${Math.floor(km / 400)}`, name: `Province ${Math.floor(km / 400)}`, tier: Math.min(10, 1 + Math.floor(km / 300)), biome: 'temperate', watched: Math.max(0, Math.min(1, (dir[0] + 0.15) / 0.3)) }; },
  provinces() { return []; },
  // a village's notice board at eye height, 12 m east of its centre (the real atlas builds it from settlemath.js)
  boardAt(id) {
    const p = (atlasPlaces || []).find((x) => x.id === id);
    if (!p || p.kind !== 'village') return null;
    const d = offset(p.dir, 0.012, 90), T = globalThis.__moon.terrain, h = T.groundHeight(d[0], d[1], d[2]);
    return { x: d[0] * (3390000 + h + 1.45), y: d[1] * (3390000 + h + 1.45), z: d[2] * (3390000 + h + 1.45) };
  },
  onEvent() { return () => {}; },
};

await import('../../src/engine/main.js');
const M = globalThis.__moon;
globalThis.__roads.clock = realNow;   // the roads' budgets and costs on the real clock (the game's is simulated)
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
const ok = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) errors++; };
const t0 = realNow();
while (!M.terrain.ready && realNow() - t0 < 120000) { step(1, 1); await new Promise((r) => setTimeout(r, 2)); }
const tb = realNow();
while (realNow() - tb < (+(process.env.BUILD_S || 30)) * 1000) { step(1, 6); if (frames % 50 === 0) await new Promise((r) => setTimeout(r, 1)); if (!Qw.length && M.terrain.stats.queued === 0 && frames > 400) break; }
const RD = globalThis.__roads, FH = globalThis.__firstHour, Qs = globalThis.__quests;
ok(!!RD && !!FH && !!Qs, 'roads, the first hour and the quests are installed');
// the network (built a slice a frame)
const tn = realNow();
for (let i = 0; i < 4000 && !(RD.network() && RD.perf().source === 'atlas'); i++) { step(1, 1); if (i % 100 === 0) await new Promise((r) => setTimeout(r, 1)); }
const net = RD.network();
ok(!!net && net.nodes.length > 40, `the network: ${net ? net.nodes.length : 0} nodes, ${net ? net.edges.length : 0} roads, from the ${RD.perf().source}; built in ${RD.perf().buildMs} ms of slices of at most ${RD.perf().buildSliceMaxMs} ms (${((realNow() - tn) / 1000).toFixed(1)} s real)`);
// the start: lit by the first hour (Creative: free)
FH.interact({ kind: 'hearth' });
step(80, 1);
ok(RD.lit('waystation_start'), 'the first waystation\'s hearth relit (firsthour.js) joins the roads');
// the next waystation along a road: lit (as E on its hearth would)
const nb = net.edges.filter((e) => e.kind !== 'spur' && (e.a === 'waystation_start' || e.b === 'waystation_start')).map((e) => (e.a === 'waystation_start' ? e.b : e.a));
ok(nb.length > 0, `roads from the start: ${nb.join(', ')}`);
const dest = nb[0];
ok(!RD.journey('waystation_start', dest).ok, 'no journey to a cold hearth: ' + RD.journey('waystation_start', dest).reason);
ok(RD.light(dest), `lit ${dest}`);
const plan = RD.journey('waystation_start', dest);
ok(plan && plan.ok, `journey planned: ${plan && plan.km.toFixed(0)} km, ${plan && plan.days} days, ${plan && plan.rationKg.toFixed(1)} kg of food, danger ${plan && plan.dangerMax}`);
// E on the start's hearth opens the waystation map
{
  const h = FH.items.find((x) => x.kind === 'hearth');
  M.pos.copy(h.pos).addScaledVector(h.pos.clone().normalize(), 1.2);
  step(40, 1);
  const tg = RD.targets();
  ok(tg.includes('map'), 'at the lit start hearth E has the road map: ' + tg.join(','));
  RD.interact(); step(2, 1);
  ok(RD.open === 'map', 'the waystation\'s map opened');
  RD.closePanel();
}
// E on another neighbour's cold hearth (no atlas shell here: the roads put their own ring down after 6 s)
{
  const other = nb[1];
  const d = net.nodes.find((n) => n.id === other).dir, R0 = 3390000;
  M.pos.set(d[0], d[1], d[2]).multiplyScalar(R0 + M.terrain.groundHeight(d[0], d[1], d[2]) + 1.7);
  step(60 * 9, 3);
  const tg = RD.targets();
  ok(tg.includes('hearth'), `at ${other} E has its cold hearth: ${tg.join(',')}`);
  // step up to it
  const ht = RD.targets(true).find((t) => t.kind === 'hearth');
  const hp = new M.pos.constructor(...ht.at);
  M.pos.copy(hp).addScaledVector(hp.clone().normalize(), 1.4);
  step(20, 1);
  let lit = false;
  for (let k = 0; k < 4 && !lit; k++) { M.pos.copy(hp).addScaledVector(hp.clone().normalize(), 1.4); RD.interact(); step(2, 1); lit = RD.lit(other); }
  ok(lit, `E relit ${other}'s hearth (Creative: free): ${JSON.stringify(RD.targets(true).map((t) => [t.kind, t.m]))}`);
  step(70, 1);
  ok(RD.targets().includes('map'), 'its hearth now opens the road map: ' + RD.targets().join(','));
  ok(RD.journey('waystation_start', other).ok, 'and a journey from the start can reach it');
}
// the village's own board (the atlas's): E on it is the roads'. With the real atlas (main.js installs it over
// the stand-in above) the village is the nearest one the atlas builds; we walk there and wait for it.
const startDir = FH.siteInfo().dir;
const VIL = (globalThis.__atlas.places({ kind: 'village' }) || []).filter((p) => p.id !== 'stillwater').sort((a, b) => RM.arcKm(a.dir, startDir) - RM.arcKm(b.dir, startDir))[0];
ok(!!VIL, `the nearest village: ${VIL ? VIL.name : 'none'} (${VIL ? RM.arcKm(VIL.dir, startDir).toFixed(1) : '?'} km)`);
{
  if (globalThis.__atlas.goTo) globalThis.__atlas.goTo(VIL.id, 30);
  let v = null;
  for (let i = 0; i < 3000 && !(v = globalThis.__atlas.boardAt(VIL.id)); i++) { step(1, 1); if (i % 100 === 0) await new Promise((r) => setTimeout(r, 1)); }
  ok(!!v, `${VIL.name} is built, with its board`);
  const up = Math.hypot(v.x, v.y, v.z);
  M.pos.set(v.x, v.y, v.z).multiplyScalar((up + 0.2) / up);
  M.pos.x += 1.2;
  step(90, 2);
  ok(RD.targets().includes('board'), `at ${VIL.name}'s board: ` + RD.targets().join(','));
  // stand right at it (the village's walls and the board's post can push the walker a few metres in 90 frames)
  { const b = RD.targets(true).find((t) => t.kind === 'board'); if (b) { const [x, y, z] = b.at, u = Math.hypot(x, y, z); M.pos.set(x, y, z).multiplyScalar((u + 0.6) / u); } }
  const r0 = RD.interact(); const o0 = RD.open; step(2, 1);
  ok(RD.open === 'board', `E opened the notices (interact ${r0}, open ${o0} then ${RD.open}, atlas panel ${globalThis.__atlas._AT && globalThis.__atlas._AT.panel ? 'open' : 'none'}; targets ${JSON.stringify(RD.targets(true).map((t) => [t.kind, t.m]))})`);
  RD.closePanel();
  const notes = RD.boardFor(VIL.id);
  ok(notes.length === 3 && notes.every((n) => n.title && n.text), `boardFor gives the atlas's panel ${notes.length} notes: ${notes.map((n) => n.title).join(' | ')}`);
}
// the journey, with events: forced to roll one every day for the test
const G = RM.GAME, keep = { ...G };
G.EVENT_BASE = 1; G.EVENT_MAX = 1;
const dayH0 = RD.day();
RD.frameMaxMs = 0;
const r = RD.travel('waystation_start', dest);
ok(r && r.ok, 'the journey starts');
const seen = [];
let drops = 0, guard = 0, tj = realNow(), maxFrame = 0;
while (guard++ < 40) {
  for (let i = 0; i < 400 && RD.state() && RD.state().phase === 'walk'; i++) { const t1 = realNow(); step(1, 1); maxFrame = Math.max(maxFrame, realNow() - t1); }
  const st = RD.state();
  if (!st) {
    const sus = RD.suspended();
    if (!sus) break;
    // put down what came at us, then take up the road again
    step(150, 2);
    for (const a of M.livingWorld.agents) if (a.wpn && a.wpn.hostileUntil) { a.wpn.hostileUntil = 0; a.dead = true; }
    step(5, 1);
    ok(RD.resume(), 'the journey taken up again after the event');
    continue;
  }
  if (st.phase === 'event') {
    seen.push(st.event);
    const drop = st.event === 'ambush_beasts' || st.event === 'ambush_heard' || (st.event === 'ringfall' && drops === 0);
    if (drop) { drops++; RD.answer('drop'); } else RD.answer(st.event === 'traveller' ? 'share' : st.event === 'wink' ? 'wait' : st.event === 'procession' ? 'watch' : st.event === 'merchant' ? 'news' : 'on');
    step(3, 1);
    continue;
  }
  if (st.phase === 'arrive') { step(60, 1); RD.arrive(); step(10, 1); break; }
}
Object.assign(G, keep);
const destPos = net.nodes.find((n) => n.id === dest).dir;
const u = M.pos.clone().normalize();
const kmLeft = RM.arcKm([u.x, u.y, u.z], destPos);
ok(!RD.state() && kmLeft < 2, `arrived at ${dest} (${(kmLeft * 1000).toFixed(0)} m from its node) after ${seen.length} events (${seen.join(', ')}), ${drops} into the world; ${(RD.day() - dayH0).toFixed(1)} game days passed`);
console.log('journey frames: at most', maxFrame.toFixed(2), 'ms of real time a whole frame (node: terrain streaming after each jump included); the roads\' own share at most', RD.perf().frameMaxMs, 'ms');
// a crater: the schedule's newest fallen one, or the journey's; go to it, take star-iron
step(60, 2);
const cr = RD.craters().slice(-1)[0];
if (cr) {
  const p = cr.dir, R0 = 3390000, h = M.terrain.groundHeight(p[0], p[1], p[2]);
  M.pos.set(p[0], p[1], p[2]).multiplyScalar(R0 + h + 1.7);
  step(120, 4);
  const tg = RD.targets();
  const before = RD.craters().find((c) => c.id === cr.id).left;
  M.survival && M.survival.setMode ? M.survival.setMode('survival') : (globalThis.__survival && globalThis.__survival.setMode('survival'));
  step(5, 1);
  // stand by the nearest lump
  const lumps = tg.filter((k) => k === 'lump').length;
  ok(lumps > 0, `crater ${cr.id}: ${lumps} star-iron lumps built, ${before} kg left`);
  let took = false;
  console.log('lump targets:', JSON.stringify(RD.targets(true).map((t) => [t.kind, t.m])));
  console.log('survival mode now:', globalThis.__survival && globalThis.__survival.isSurvival ? globalThis.__survival.isSurvival() : '?', M.survival && M.survival.isSurvival ? M.survival.isSurvival() : '?');
  // stand over the nearest lump (the walker slides down the crater's bowl while it settles)
  { const l = RD.targets(true).filter((t) => t.kind === 'lump').sort((a, b) => a.m - b.m)[0]; if (l) { const [x, y, z] = l.at, u = Math.hypot(x, y, z); M.pos.set(x, y, z).multiplyScalar((u + 0.9) / u); } }
  for (let k = 0; k < 8 && !took; k++) took = RD.interact();
  step(3, 1);
  const after = RD.craters().find((c) => c.id === cr.id).left;
  ok(after < before, `star-iron taken: ${before} -> ${after} kg; the pack holds ${(M.dig.pack.kgOf('star-iron') || Object.entries(M.dig.pack.items).filter(([k]) => /star/.test(k)).reduce((s, [, v]) => s + v.kg, 0)).toFixed(2)} kg`);
} else console.log('(no crater seen yet; skipped)');
// walking a road out of the waystation (fast, as in flight): the worn track and the road-stones, real-clock cost
{
  const e = net.edges.find((x) => x.kind === 'road' && (x.a === dest || x.b === dest));
  const a = net.nodes.find((n) => n.id === dest).dir, b = net.nodes.find((n) => n.id === (e.a === dest ? e.b : e.a)).dir;
  const R0 = 3390000;
  performance.now = realNow;   // the real clock for the cost
  let tMax = 0, tSum = 0, n = 0, stonesMax = 0, ovMax = 0;
  for (let i = 0; i <= 240; i++) {
    const d = RM.slerp(a, b, (i * 25) / (e.km * 1000));
    M.pos.set(d[0], d[1], d[2]).multiplyScalar(R0 + M.terrain.groundHeight(d[0], d[1], d[2]) + 1.7);
    const t1 = realNow();
    RD._frame({ pos: M.pos, dt: 1 / 60, timeScale: 1, F: { x: 0, y: 0, z: 0 } });
    const dt = realNow() - t1; tMax = Math.max(tMax, dt); tSum += dt; n++;
    stonesMax = Math.max(stonesMax, RD.perf().stones); ovMax = Math.max(ovMax, RD.perf().overlayMs);
  }
  simT = realNow();
  ok(stonesMax > 0, `walking ${(240 * 25 / 1000).toFixed(1)} km of road: up to ${stonesMax} road-stones near you; the worn track redrawn in ${ovMax.toFixed(2)} ms at most`);
  console.log('roads frame while moving 25 m a frame (real clock):', (tSum / n).toFixed(3), 'ms average,', tMax.toFixed(2), 'ms at most');
  const tex = (await import('../../src/engine/groundoverlay.js')).groundOverlay;
  let lit = 0; for (const v of tex.tRoad.value.image.data) if (v > 0) lit++;
  ok(lit > 50 && tex.uRoadC.value.w > 0, `the worn track texture: ${lit} texels marked, overlay ${tex.uRoadC.value.w} m across`);
}
// a bounty from the village board near the start, as a quest
{
  const list = RD.bounties(VIL.id);
  ok(list.length > 0, `the board at ${VIL.name}: ${list.map((b) => b.kind).join(', ')}`);
  const okA = RD.accept(list[0].id);
  step(30, 1);
  ok(okA && Qs.state(list[0].id) === 'active', `bounty ${list[0].id} (${list[0].kind}) is a quest: ${Qs.state(list[0].id)}, tracked marker ${Qs.compassMarks().length}`);
}
step(120, 1);
// the cost
const tq = realNow(); let tMax = 0;
for (let i = 0; i < 600; i++) { const t1 = realNow(); RD._frame({ pos: M.pos, dt: 1 / 60, timeScale: 1, F: { x: 0, y: 0, z: 0 } }); tMax = Math.max(tMax, realNow() - t1); }
console.log('roads frame (real clock, node):', ((realNow() - tq) / 600).toFixed(4), 'ms average,', tMax.toFixed(3), 'ms at most; perf', JSON.stringify(RD.perf()));
if (RD.perf().errors) { console.log('roads error:', RD.lastError && RD.lastError.stack); errors++; }
if (Qs.perf().errors) { console.log('quests error:', Qs.lastError && Qs.lastError.stack); errors++; }
console.log('frames', frames, 'errors', errors);
process.exit(errors ? 1 : 0);
