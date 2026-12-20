// DUNGEONS smoke run: the game's own frame loop (main.js) in node with the chunk
// workers in-process (as smoke-main.mjs), then for a barrow and the first
// Keystone: carve them, build the real 0.5 m voxel chunks along the way from the
// entrance to the boss (chunkgen.js buildChunk, the same code the workers run,
// with the dungeon's ops in edits.js WORKER_OPS) and walk it with rays against
// those meshes: a floor under every step, head room over it, no wall between
// steps, a shut door blocks and an opened one does not. Then it stands in the
// dungeon for a while (creatures, traps, the frame) and fights the boss.
// Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-dungeons.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke-dungeons.mjs --log-level=error && node /tmp/smoke-dungeons.mjs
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
const DG = globalThis.__dungeons;
const events = [];
DG.onEvent((e) => events.push(e));
let w = 0;
while (!DG.list().length && w < 1200) { step(10, 2); w += 10; }
console.log('placed after', w, 'frames:', JSON.stringify(DG.list().map((x) => ({ id: x.id, depth: x.depth, rooms: x.rooms }))));
const ws = globalThis.__firstHour && (globalThis.__firstHour.respawn || globalThis.__firstHour.siteCentre);
for (const x of DG.list()) if (ws) console.log(`  ${x.id}: ${(Math.hypot(x.pos.x - ws.x, x.pos.y - ws.y, x.pos.z - ws.z) / 1000).toFixed(2)} km from the waystation, ${x.name}`);
if (!DG.list().find((x) => x.id === 'keystone_1')) { console.log('FAIL: no keystone_1'); fails++; }
// stream the ground around a point before standing there (as walking in would have)
const THREEm = await import('three');
function prestream(p, n = 600) {
  const v = new THREEm.Vector3(p[0], p[1], p[2]);
  let idle = 0, i = 0;
  for (; i < n && idle < 40; i++) { M.terrain.update(v, 1e6 + frames * 1000 + i); const q = Q.length; pump(12); idle = q === 0 ? idle + 1 : 0; }
  let fine = 0;
  for (const nd of M.terrain.shown) if (nd.l === 0 && nd.group && nd.group.visible && Math.hypot(nd.ox + 8 - p[0], nd.oy + 8 - p[1], nd.oz + 8 - p[2]) < 24) fine++;
  return { iters: i, fine };
}
function standAt(p) { const r = prestream(p); M.pos.set(p[0], p[1], p[2]); M.terrain.root.updateMatrixWorld(true); console.log(`  (streamed ${r.iters} updates, ${r.fine} fine chunks shown near)`); }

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

for (const id of ['barrow_1', 'keystone_1']) {
  const S = DG._D.byId.get(id);
  if (!S) { console.log('FAIL: no', id); fails++; continue; }
  const tA = realNow();
  DG.goTo(id);
  step(3, 1);
  console.log(`${id} (${S.L.rooms.length} rooms, ${S.L.edges.length} doors, ${S.ops} ops): carved ${S.carved} in ${S.carveMs} ms, built ${!!S.group} in ${S.buildMs} ms, ${S.remeshed} chunks marked; ${S.cols.length} colliders, ${S.items.length} things for E; ${(realNow() - tA).toFixed(0)} ms incl. 3 frames`);
  if (!S.carved || !S.group) fails++;
  // the route with every door open (open them, as the player would)
  for (const e of S.L.edges) if (e.type !== 'open') {
    // a shut door blocks first
    const db = DM.doorBox(S.L, e, S.y0);
    const c = db.axis === 'x' ? [db.mid, db.y + 1.2, db.lat] : [db.lat, db.y + 1.2, db.mid];
    const a = db.axis === 'x' ? S.w(c[0] - 1.6, c[1], c[2]) : S.w(c[0], c[1], c[2] - 1.6);
    const b = db.axis === 'x' ? S.w(c[0] + 1.6, c[1], c[2]) : S.w(c[0], c[1], c[2] + 1.6);
    const dv = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...dv), dn = dv.map((v) => v / L);
    const before = ray(a, dn, L);
    DG._open(id, e.idx);
    for (const k of [...chunks.keys()]) chunks.delete(k);   // rebuild with the plug carved away
    const after = ray(a, dn, L);
    console.log(`  door ${e.idx} (${e.type}${e.key ? ' ' + e.key : ''}${e.word ? ' ' + e.word : ''}): shut ${before < L ? 'blocks at ' + before.toFixed(2) + ' m' : 'DOES NOT BLOCK'}, open ${after < L ? 'BLOCKED at ' + after.toFixed(2) + ' m' : 'clear'}`);
    if (!(before < L) || after < L) fails++;
  }
  const pts = DM.route(S.L, S.y0, S.ground);
  fails += walk(S, `${id} entrance to boss`, pts);
  if (id === 'keystone_1') fails += walk(S, `${id} to the Keystone`, DM.route(S.L, S.y0, S.ground, S.L.rooms.find((r) => r.tpl === 'keystone').idx).slice(-12));
  // stand in the first room for 6 s: creatures come in, the frame runs
  const r0 = S.L.rooms[0], fy = DM.floorY(S.y0, 0);
  standAt(S.w(r0.x, fy + DM.EYE + 0.05, r0.z));
  const hgt = () => (DM.toLocal(S.o, S.f, [M.pos.x, M.pos.y, M.pos.z])[1] - DM.EYE - fy).toFixed(2);
  {
    const h0 = hgt();
    const near = [];
    for (const n of M.terrain.shown) { if (n.l > 3 || !n.group || !n.group.visible) continue; const gp = n.group.position, sz = n.size; if (gp.x > 8 || gp.x + sz < -8 || gp.y > 8 || gp.y + sz < -8 || gp.z > 8 || gp.z + sz < -8) continue; for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c); }
    const P = M.pos, l = Math.hypot(P.x, P.y, P.z), down = new THREEm.Vector3(-P.x / l, -P.y / l, -P.z / l);
    const rc = new THREEm.Raycaster(); rc.set(new THREEm.Vector3(), down); rc.near = 0.01; rc.far = 30;
    const hd = rc.intersectObjects(near, false);
    step(1, 1);
    const h1 = hgt();
    console.log(`  the walk after the teleport: ${h0} m over the floor, after 1 frame ${h1} m; walk meshes near ${near.length}, ray down ${hd.length ? hd[0].distance.toFixed(2) + ' m' : 'nothing'}`);
    if (!(Math.abs(+h1) < 0.3)) fails++;
  }
  step(360, 4);
  const lp = DM.toLocal(S.o, S.f, [M.pos.x, M.pos.y, M.pos.z]);
  // the dungeon's own frame, timed on the real clock (the game clock is stepped here)
  const tF = realNow(); for (let i = 0; i < 600; i++) DG._D.frame({ pos: M.pos, dt: 1 / 60, F: M.camera.getWorldDirection ? new THREEm.Vector3(0, 0, -1) : { x: 0, y: 0, z: 1 } }); const frameMs = (realNow() - tF) / 600;
  console.log(`  standing in the first room: ${(lp[1] - DM.EYE - fy).toFixed(2)} m over its floor; inside: ${DG.get(id).inside}; creatures in: ${S.agents.size} (${[...S.agents.values()].map((a) => a.id).join(', ')}); dungeon frame ${frameMs.toFixed(4)} ms (node, JS); events ${events.filter((e) => e.id === id).map((e) => e.type).join(', ')}`);
  if (!DG.get(id).inside) fails++;
  // the boss's room: the boss comes, falls, its door opens
  const br = S.L.rooms.find((r) => DM.TEMPLATES[r.tpl].role === 'boss');
  standAt(S.w(br.x, DM.floorY(S.y0, br.level) + DM.EYE + 0.05, br.z - 3));
  step(240, 4);
  const boss = S.bossAgent;
  console.log(`  boss: ${boss ? boss.id + ' scale ' + boss.scale.toFixed(2) : 'NOT THERE'}; agents ${S.agents.size}`);
  if (!boss) fails++;
  else {
    const W = globalThis.__weapons;
    let hits = 0;
    while (!boss.dead && hits < 200) { W.strike(boss, { J: 400, edge: 'cut', mat: 'steel', land: 1, source: 'melee' }); hits++; step(2, 1); }
    step(30, 2);
    const st = DG.get(id).state;
    console.log(`  boss down after ${hits} blows of 400 J: ${boss.dead}; saved ${st.bossKilled}; events ${events.filter((e) => e.id === id && (e.type === 'boss_killed' || e.type === 'door_opened')).map((e) => e.type).join(', ')}`);
    if (!boss.dead || !st.bossKilled) fails++;
  }
  if (id === 'keystone_1') {
    const relit = DG._interact(id, 'lever');
    const st = DG.get(id).state;
    console.log(`  Keystone relit: ${relit} -> ${st.relit}; heart now refused: ${DG._interact(id, 'heart') && !DG.get(id).state.heartTaken}; event ${events.some((e) => e.type === 'keystone_relit')}`);
    if (!st.relit || st.heartTaken) fails++;
    const up = DG._interact(id, 'liftUp');
    step(120, 2);
    const p = M.pos, l = Math.hypot(p.x, p.y, p.z), gh = M.terrain.groundHeight(p.x / l, p.y / l, p.z / l);
    console.log(`  lift up: ${up}; now ${(l - 3390000 - gh).toFixed(1)} m above the ground (inside: ${DG.get(id).inside})`);
    if (!up || DG.get(id).inside) fails++;
  }
}
console.log(`chunks built for the rays: ${buildMs.toFixed(0)} ms, ${tris} triangles`);
console.log('list():', JSON.stringify(DG.list().map((x) => ({ id: x.id, pos: [x.pos.x, x.pos.y, x.pos.z].map(Math.round), depth: x.depth }))));
console.log('perf:', JSON.stringify(DG.perf()), 'internal errors', DG._D.errors, DG._D.lastError ? DG._D.lastError.stack : '');
console.log('frames', frames, 'frame errors', errors, 'smoke problems', fails);
process.exit(errors || fails || DG._D.errors ? 1 : 0);
