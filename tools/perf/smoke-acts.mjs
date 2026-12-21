// ACTS smoke run: the game's own frame loop (main.js) in node with the chunk workers
// in-process (as smoke-dungeons.mjs), Survival on. It waits for acts.js to snap the
// story's places, then for each later Keystone (Saal's Rift, Oumbra's Fall, Ithrax's
// Crown, the Hollow Shelf): teleports there, carves and furnishes it, checks each
// shut door blocks and opens clear, walks the route from the mouth to the boss and
// to the Keystone with rays against the real 0.5 m chunks (smoke-dungeons.mjs's
// walk), stands in it, fights the boss (its pattern runs), relights the Keystone or
// takes its heart and rides the lift up. Then it visits the story's settlements
// (the contacts, the Last Archive, the hermit, the Heard host, the Nailhead): the
// pieces go up, the people come, the pillar of dark light shows. The act 2 quests
// run on the dungeons' events. 0 errors expected.
// Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-acts.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-acts.mjs --log-level=error && node /tmp/smoke-acts.mjs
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
const fire = (type, ev) => { for (const fn of (globalThis.__listeners.get(type) || [])) fn(ev); };
const { buildChunk } = await import('../../src/engine/chunkgen.js');
const DM = await import('../../src/engine/dungeonmath.js');
await import('../../src/engine/main.js');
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

const DG = globalThis.__dungeons, ST = globalThis.__story, QS = globalThis.__quests;
const events = [];
DG.onEvent((e) => events.push(e));
const surv = globalThis.__survival;
surv.isSurvival = () => true;                       // the bosses' patterns run in Survival
const B = globalThis.__body;
const hurts = [];
if (B) { B.hurt = (hp, msg) => { hurts.push([hp, msg]); return true; }; }   // nobody dies in the smoke run
let w = 0;
while ((!ST.ready() || DG.list().filter((x) => x.id.startsWith('keystone_')).length < 5) && w < 3000) { step(10, 2); w += 10; }
console.log('story ready after', w, 'frames; dungeons:', DG.list().map((x) => x.id).join(' '));
for (const p of ST.places()) console.log(`  ${p.id.padEnd(20)} ${p.name.padEnd(18)} ${p.km != null ? p.km + ' km from nominal' : ''} dry ${p.dry} flat ${p.flat}`);
for (const id of ['keystone_2', 'keystone_3', 'keystone_4', 'keystone_5']) if (!DG.get(id)) { console.log('FAIL: no', id); fails++; }
// act 2 on: the quest book runs on the dungeons' own events
QS.start('longroad'); QS.event({ type: 'talk', npc: 'scribe', topic: 'longroad' });
step(30, 1);
console.log('quests after the Long Road opens:', ['longroad', 'act2', 'ks_saal', 'ks_oumbra', 'ks_ithrax', 'ks_hollow'].map((q) => `${q}:${QS.state(q)}/${QS.stage(q)}`).join(' '));
const THREEm = await import('three');
function prestream(p, n = 900) {
  const v = new THREEm.Vector3(p[0], p[1], p[2]);
  let idle = 0, i = 0;
  for (; i < n && idle < 40; i++) { M.terrain.update(v, 1e6 + frames * 1000 + i); const q = Q.length; pump(12); idle = q === 0 ? idle + 1 : 0; }
  let fine = 0;
  for (const nd of M.terrain.shown) if (nd.l === 0 && nd.group && nd.group.visible && Math.hypot(nd.ox + 8 - p[0], nd.oy + 8 - p[1], nd.oz + 8 - p[2]) < 24) fine++;
  return { iters: i, fine };
}
function standAt(p) { const r = prestream(p); M.pos.set(p[0], p[1], p[2]); M.terrain.root.updateMatrixWorld(true); return r; }
// ---- rays against the real chunks ----
const CH = 32, VOX = 0.5, SZ = CH * VOX, ROOT = 2 ** 24;
const chunks = new Map();
let buildMs = 0, tris = 0;
function chunkAt(x, y, z) {
  const ix = Math.floor((x + ROOT / 2) / SZ), iy = Math.floor((y + ROOT / 2) / SZ), iz = Math.floor((z + ROOT / 2) / SZ);
  const k = `${ix},${iy},${iz}`;
  let c = chunks.get(k);
  if (c) return c;
  const ox = -ROOT / 2 + ix * SZ, oy = -ROOT / 2 + iy * SZ, oz = -ROOT / 2 + iz * SZ;
  const a = realNow();
  const res = buildChunk(M.terrain.shape, ox, oy, oz, VOX, { mask: '0'.repeat(26) });
  buildMs += realNow() - a;
  c = { ox, oy, oz, pos: res && res.ground ? res.ground.pos : null, idx: res && res.ground ? res.ground.idx : null };
  if (c.idx) tris += c.idx.length / 3;
  chunks.set(k, c);
  return c;
}
function rayChunk(c, o, d, far) {
  if (!c.pos) return Infinity;
  const P = c.pos, I = c.idx;
  const ox = o[0] - c.ox, oy = o[1] - c.oy, oz = o[2] - c.oz;
  let best = far;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, e = I[t + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
    const e2x = P[e] - P[a], e2y = P[e + 1] - P[a + 1], e2z = P[e + 2] - P[a + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < 0 || u + v > 1) continue;
    const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (dist > 1e-4 && dist < best) best = dist;
  }
  return best;
}
// the first hit along a ray (o world, d unit, far m), through every chunk it crosses
function ray(o, d, far) {
  const seen = new Set();
  let best = far;
  for (let s = 0; s <= far + 0.5; s += 0.5) {
    const p = [o[0] + d[0] * Math.min(s, far), o[1] + d[1] * Math.min(s, far), o[2] + d[2] * Math.min(s, far)];
    for (const [dx, dy, dz] of [[0, 0, 0], [0.4, 0, 0], [-0.4, 0, 0], [0, 0.4, 0], [0, -0.4, 0], [0, 0, 0.4], [0, 0, -0.4]]) {
      const c = chunkAt(p[0] + dx, p[1] + dy, p[2] + dz);
      const k = `${c.ox},${c.oy},${c.oz}`;
      if (seen.has(k)) continue;
      seen.add(k);
      best = Math.min(best, rayChunk(c, o, d, best));
    }
  }
  return best;
}
function walk(S, label, pts) {
  const U = S.f.U;
  const down = [-U[0], -U[1], -U[2]];
  let bad = 0, worstFloor = 0, minHead = Infinity;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const top = S.w(p[0], p[1] + 1.6, p[2]);
    const f = ray(top, down, 4);
    const floorOff = f - 1.6;   // + below the planned floor, - above it
    const trap = S.traps.find((t) => t.kind === 'pit' && Math.abs(S.L.rooms[t.room].x + t.x - p[0]) < 1.2 && Math.abs(S.L.rooms[t.room].z + t.z - p[2]) < 1.2);
    if (!(Math.abs(floorOff) < 0.45) && !(trap && floorOff > 0 && floorOff < DM.PIT_DEPTH + 0.5)) { bad++; if (bad < 6) console.log(`  ${label}: no floor at point ${k} (${p.map((v) => v.toFixed(1))}): hit ${f.toFixed(2)} m down from 1.6 m`); }
    worstFloor = Math.max(worstFloor, Math.abs(trap ? 0 : floorOff));
    const head = ray(S.w(p[0], p[1] + 0.3, p[2]), U, 4) + 0.3;
    minHead = Math.min(minHead, head);
    if (head < 2.05) { bad++; if (bad < 6) console.log(`  ${label}: low ceiling ${head.toFixed(2)} m at point ${k}`); }
    if (k) {   // nothing between this step and the last, at knee and chest height
      const q = pts[k - 1];
      for (const hgt of [0.6, 1.3]) {
        const a = S.w(q[0], q[1] + hgt, q[2]), b = S.w(p[0], p[1] + hgt, p[2]);
        const dv = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...dv);
        if (L < 0.05) continue;
        const h = ray(a, dv.map((v) => v / L), L);
        if (h < L - 0.05 && Math.abs(p[1] - q[1]) < 0.2) { bad++; if (bad < 6) console.log(`  ${label}: wall between points ${k - 1} and ${k} at ${hgt} m (${h.toFixed(2)} of ${L.toFixed(2)} m)`); }
      }
    }
  }
  console.log(`  ${label}: ${pts.length} points walked, ${bad} problems; worst floor offset ${worstFloor.toFixed(2)} m, lowest head room ${minHead.toFixed(2)} m`);
  return bad;
}


const take = { keystone_3: true, keystone_5: true };   // relight two, plunder two
for (const id of ['keystone_2', 'keystone_3', 'keystone_4', 'keystone_5']) {
  const S = DG._D.byId.get(id);
  if (!S) continue;
  for (const k of [...chunks.keys()]) chunks.delete(k);
  const tA = realNow();
  DG.goTo(id);
  const rs = standAt([M.pos.x, M.pos.y, M.pos.z]);
  step(4, 2);
  console.log(`${id} ${S.name} [${S.kind}] (${S.L.rooms.length} rooms, ${S.L.edges.length} doors, ${S.ops} ops): streamed ${rs.iters}; carved ${S.carved} in ${S.carveMs} ms, built ${!!S.group} in ${S.buildMs} ms; ${S.cols.length} colliders, ${S.items.length} things for E; seals ${JSON.stringify(S.L.edges.filter((e) => e.type === 'seal').map((e) => e.words || e.word))}; ${(realNow() - tA).toFixed(0)} ms`);
  if (!S.carved || !S.group) fails++;
  const sealIts = S.items.filter((x) => x.kind === 'inscription').map((x) => x.word);
  console.log(`  inscriptions: ${sealIts.join(', ')}`);
  for (const e of S.L.edges) if (e.type === 'seal' && e.words && !e.words.every((wd) => sealIts.includes(wd))) { console.log('  FAIL: a seal word has no wall'); fails++; }
  for (const e of S.L.edges) if (e.type !== 'open') {
    const db = DM.doorBox(S.L, e, S.y0);
    const c = db.axis === 'x' ? [db.mid, db.y + 1.2, db.lat] : [db.lat, db.y + 1.2, db.mid];
    const a = db.axis === 'x' ? S.w(c[0] - 1.6, c[1], c[2]) : S.w(c[0], c[1], c[2] - 1.6);
    const b = db.axis === 'x' ? S.w(c[0] + 1.6, c[1], c[2]) : S.w(c[0], c[1], c[2] + 1.6);
    const dv = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...dv), dn = dv.map((v) => v / L);
    const before = ray(a, dn, L);
    DG._open(id, e.idx);
    for (const k of [...chunks.keys()]) chunks.delete(k);
    const after = ray(a, dn, L);
    console.log(`  door ${e.idx} (${e.type}${e.key ? ' ' + e.key : ''}${e.words ? ' ' + e.words.join('+') : e.word ? ' ' + e.word : ''}): shut ${before < L ? 'blocks' : 'DOES NOT BLOCK'}, open ${after < L ? 'BLOCKED' : 'clear'}`);
    if (!(before < L) || after < L) fails++;
  }
  fails += walk(S, `${id} entrance to boss`, DM.route(S.L, S.y0, S.ground));
  fails += walk(S, `${id} to the Keystone`, DM.route(S.L, S.y0, S.ground, S.L.rooms.find((r) => r.tpl === 'keystone').idx).slice(-12));
  const r0 = S.L.rooms[0], fy = DM.floorY(S.y0, 0);
  standAt(S.w(r0.x, fy + DM.EYE + 0.05, r0.z));
  step(240, 4);
  console.log(`  in the first room: inside ${DG.get(id).inside}; creatures ${S.agents.size} (${[...S.agents.values()].map((a) => a.id).join(', ')})`);
  if (!DG.get(id).inside) fails++;
  const br = S.L.rooms.find((r) => DM.TEMPLATES[r.tpl].role === 'boss');
  standAt(S.w(br.x, DM.floorY(S.y0, br.level) + DM.EYE + 0.05, br.z - 3));
  const h0 = hurts.length;
  step(600, 4);   // ten seconds with the boss: its pattern runs
  const boss = S.bossAgent;
  console.log(`  boss: ${boss ? (boss.dgBoss && boss.dgBoss.name) + ' (' + boss.id + ' x' + boss.scale.toFixed(2) + ')' : 'NOT THERE'}; hurts in 10 s ${hurts.length - h0}; summoned ${S.summons.length}; pattern state ${boss && boss.dgBoss && boss.dgBoss.ks ? JSON.stringify(boss.dgBoss.ks) : '-'}`);
  if (!boss) fails++;
  else {
    const Wp = globalThis.__weapons;
    let hits = 0;
    while (!boss.dead && hits < 400) { Wp.strike(boss, { J: 400, edge: 'cut', mat: 'steel', land: 1, source: 'melee' }); hits++; step(2, 1); }
    step(30, 2);
    console.log(`  boss down after ${hits} blows of 400 J: ${boss.dead}; saved ${DG.get(id).state.bossKilled}; summoned ${S.summons.length}`);
    if (!boss.dead || !DG.get(id).state.bossKilled) fails++;
  }
  const kq = { keystone_2: 'ks_saal', keystone_3: 'ks_oumbra', keystone_4: 'ks_ithrax', keystone_5: 'ks_hollow' }[id];
  const okE = DG._interact(id, take[id] ? 'heart' : 'lever');
  step(70, 2);
  const st = DG.get(id).state;
  console.log(`  ${take[id] ? 'heart taken' : 'relit'}: ${okE} -> relit ${st.relit}, taken ${st.heartTaken}; quest ${kq}: ${QS.state(kq)}/${QS.stage(kq)}`);
  if (take[id] ? !st.heartTaken : !st.relit) fails++;
  const up = DG._interact(id, 'liftUp');
  step(120, 2);
  console.log(`  lift up: ${up}; inside after: ${DG.get(id).inside}`);
  if (!up || DG.get(id).inside) fails++;
  step(90, 2);
}
console.log(`chunks built for the rays: ${buildMs.toFixed(0)} ms, ${tris} triangles`);
// ---- the settlements of the story ----
const QN = QS.npcs;
for (const site of ['contact_keystone_2', 'contact_keystone_3', 'contact_keystone_4', 'contact_keystone_5', 'archive', 'hermit', 'hostcamp', 'nailhead']) {
  if (!ST.goTo(site)) { console.log('FAIL: cannot go to', site); fails++; continue; }
  standAt([M.pos.x, M.pos.y, M.pos.z]);
  step(150, 3);
  const A = ST._A, rec = A.built.get(site);
  const people = [...QN.entries()].filter(([, n]) => n.a && n.a.pos.distanceTo(M.pos) < 80).map(([k]) => k);
  const tF = realNow(); for (let i = 0; i < 300; i++) ST._frame({ pos: M.pos, dt: 1 / 60 }); const fMs = (realNow() - tF) / 300;
  console.log(`  ${site}: ${rec ? rec.pieces.length + '/' + rec.n : 'NOT BUILT'} pieces; people ${people.join(', ') || '-'}; pillar ${ST.perf().beam}; acts frame ${fMs.toFixed(4)} ms`);
  if (!rec || !rec.pieces.length) fails++;
  if (site === 'nailhead' && !ST.perf().beam) fails++;
}
console.log('quests at the end:', ['act2', 'ks_saal', 'ks_oumbra', 'ks_ithrax', 'ks_hollow', 'far_side', 'the_shaft'].map((q) => `${q}:${QS.state(q)}/${QS.stage(q)}`).join(' '));
console.log('ledger:', JSON.stringify(ST.ledger()), 'flags:', JSON.stringify(ST.flags()));
console.log('story perf:', JSON.stringify(ST.perf()), ST._A.lastError ? ST._A.lastError.stack : '');
console.log('dungeons perf:', JSON.stringify(DG.perf()), DG._D.lastError ? DG._D.lastError.stack : '');
console.log('quests perf:', JSON.stringify(QS.perf()), QS.lastError ? QS.lastError.stack : '');
console.log('frames', frames, 'frame errors', errors, 'smoke problems', fails);
process.exit(errors || fails || DG._D.errors || ST._A.errors || QS.errors ? 1 : 0);
