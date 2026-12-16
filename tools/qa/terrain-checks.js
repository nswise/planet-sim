// QA gate, part 1: terrain checks that need no browser (run with `node tools/qa/run.mjs terrain`).
//
// What it measures (all on the real engine code, imported from src/engine/):
//   1. NaN / Infinity: PlanetShape.heightWater over the whole sphere (poles, cube
//      edges and corners included), and every number in built chunks
//      (ground, water, plants, rocks).
//   2. Water never runs uphill: the water level along every river on the map,
//      from its first stretch to the sea, sampled 16 times per map stretch.
//   3. Rivers sit in the lowest ground: cross-sections either side of each
//      river; a DRY point lower than the river's water surface is a failure
//      (the water would spill out there).
//   4. Cube-face seams in the map: the slope of the map's bicubic height just
//      either side of each of the 12 cube edges, compared with the same
//      measure across ordinary grid lines inside a face.
//   5. LOD cracks: two chunks meeting along a vertical wall; vertical lines
//      just either side of the wall are cast down onto each chunk's ground
//      mesh, and the height difference is the crack (step) at the seam.
//      Same-level neighbours and fine-against-coarse neighbours, levels 0-8.
//   6. Chunk build time per level (ground mesh, plants, rocks), in Node's V8.
//
// Output: a readable report on stdout and tools/qa/out/terrain.json.
// Exit code 1 if a hard gate fails (NaN, uphill water > 0.5 m, same-level crack).

import fs from 'fs';
import path from 'path';
import v8 from 'v8';
import { createHash } from 'crypto';
import { PlanetShape, R } from '../../src/engine/planet.js';
import { buildWorldMap, sampleMapCubic, FACES, RIVER_MIN } from '../../src/engine/tectonics.js';
import { buildChunk, CH } from '../../src/engine/chunkgen.js';
import { placePlants } from '../../src/engine/placement.js';
import { placeRocks } from '../../src/engine/rockplace.js';
import { MAP_VERSION } from '../../src/engine/mapcache.js';

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const SEED = (args.find((a) => a.startsWith('--seed=')) || '--seed=Talveno').slice(7);
const LEVELS = +(/export const LEVELS = (\d+)/.exec(fs.readFileSync('src/engine/lod.js', 'utf8')) || [0, 20])[1];
const ROOT = CH * 2 ** (LEVELS - 1);
const cacheDir = 'tools/qa/.cache', outDir = 'tools/qa/out';
fs.mkdirSync(cacheDir, { recursive: true }); fs.mkdirSync(outDir, { recursive: true });
const report = { seed: SEED, mapVersion: MAP_VERSION, when: new Date().toISOString(), quick: QUICK, gates: [] };
const log = (...a) => console.log(...a);
const gate = (name, ok, evidence, hard = true) => { report.gates.push({ name, ok, hard, evidence }); log(`${ok ? 'PASS' : hard ? 'FAIL' : 'WARN'}  ${name}: ${evidence}`); };
const deg = Math.PI / 180;
const dirOf = (latD, lonD) => [Math.cos(latD * deg) * Math.cos(lonD * deg), Math.sin(latD * deg), Math.cos(latD * deg) * Math.sin(lonD * deg)];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };

// ---------- the world map (built once per seed and map version, then cached) ----------
const shape = new PlanetShape(SEED);
// keyed by the source files the map is made from, so a changed generator never reuses an old map
const srcHash = createHash('sha1').update(['src/engine/tectonics.js', 'src/engine/planet.js', 'src/noise.js', 'src/climate.js', 'src/environment.js'].map((f) => fs.existsSync(f) ? fs.readFileSync(f) : '').join('|')).digest('hex').slice(0, 10);
report.mapSourceHash = srcHash;
const mapFile = path.join(cacheDir, `map-v${MAP_VERSION}-${SEED}-${srcHash}.bin`);
let map;
if (fs.existsSync(mapFile)) { map = v8.deserialize(fs.readFileSync(mapFile)); log(`map: cached (${mapFile})`); }
else {
  const t0 = Date.now();
  map = buildWorldMap(SEED, R, (x, y, z) => shape.moisture(x, y, z), 256, (m) => log('  map: ' + m));
  report.mapBuildS = (Date.now() - t0) / 1000;
  fs.writeFileSync(mapFile, v8.serialize(map));
  log(`map: built in ${report.mapBuildS.toFixed(0)} s`);
}
shape.setMap(map);
const HW = [0, 0];
const hw = (d, mw = 2) => { shape.heightWater(d[0], d[1], d[2], mw, HW); return HW; };

// ---------- 1. NaN over the sphere ----------
{
  let bad = 0, n = 0; const where = [];
  const test = (d, mw) => { n++; hw(d, mw); if (!Number.isFinite(HW[0]) || !Number.isFinite(HW[1])) { bad++; if (where.length < 5) where.push(d.map((v) => +v.toFixed(5))); } };
  const N = QUICK ? 200000 : 1000000, ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * ga; test([r * Math.cos(a), y, r * Math.sin(a)], i % 3 ? 2 : 64); }
  // poles, the 8 cube corners, points on the 12 cube edges, and points 1e-9 off them
  const special = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) special.push(norm([sx, sy, sz]));
  for (let a = 0; a < 3; a++) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) for (let k = 0; k <= 64; k++) {
    const v = [0, 0, 0]; v[a] = -1 + (2 * k) / 64; v[(a + 1) % 3] = s1; v[(a + 2) % 3] = s2; special.push(norm(v));
  }
  for (const d of special) for (const e of [0, 1e-9, -1e-9]) for (const mw of [1, 2, 64, 4096]) test(norm([d[0] + e, d[1] - e, d[2] + e * 0.5]), mw);
  // a ring 1 m from each pole
  for (const s of [1, -1]) for (let k = 0; k < 360; k++) test(norm([Math.cos(k * deg) / R, s, Math.sin(k * deg) / R]), 1);
  report.nanSphere = { samples: n, bad, where };
  gate('no NaN in heightWater (sphere, poles, cube edges/corners)', bad === 0, `${bad} bad of ${n} samples${bad ? ' e.g. ' + JSON.stringify(where) : ''}`);
}

// ---------- 2 + 3. rivers: downhill water, lowest ground ----------
{
  const P = map.P, n = map.n;
  const slerp = (a, b, t) => norm([P[a * 3] + (P[b * 3] - P[a * 3]) * t, P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * t, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t]);
  const isRiv = (a) => map.flow[a] >= RIVER_MIN && !map.ocean[a] && map.rec[a] >= 0;
  // 2a. The river's own water surface (the engine's riverLevel/riverWater,
  // exactly as heightWater uses them), 32 points per map stretch and across
  // each junction: it must never rise downstream.
  const isLake = (a) => map.lake[a] > -1e8;
  const level = (a, b, t) => {
    const lev0 = shape.riverLevel(map, a, b, t);
    if (isLake(a)) return lev0;
    const fd = map.glac && map.fjord ? map.fjord[a] + (map.fjord[b] - map.fjord[a]) * t : 0;
    return shape.riverWater(map, a, b, t, lev0) - fd;
  };
  let stretches = 0, rises = 0, worst = 0, worstAt = null, joinRises = 0, worstJoin = 0, worstJoinAt = null;
  const riseList = [];
  for (let a = 0; a < n; a++) {
    if (!isRiv(a)) continue;
    const b = map.rec[a];
    stretches++;
    let prev = level(a, b, 0);
    for (let k = 1; k <= 32; k++) {
      const t = k / 32, w = level(a, b, t);
      if (w > prev + 0.01) { rises++; riseList.push(w - prev); if (w - prev > worst) { const d = slerp(a, b, t); worst = w - prev; worstAt = { node: a, t, lat: +(Math.asin(d[1]) / deg).toFixed(4), lon: +(Math.atan2(d[2], d[0]) / deg).toFixed(4), from: +prev.toFixed(2), to: +w.toFixed(2) }; } }
      prev = w;
    }
    // the next stretch starts where this one ends: no step up at the joint
    if (isRiv(b)) {
      const w1 = level(b, map.rec[b], 0);
      if (w1 > prev + 0.01) { joinRises++; if (w1 - prev > worstJoin) { const d = slerp(b, b, 0); worstJoin = w1 - prev; worstJoinAt = { node: b, lat: +(Math.asin(d[1]) / deg).toFixed(4), lon: +(Math.atan2(d[2], d[0]) / deg).toFixed(4), from: +prev.toFixed(2), to: +w1.toFixed(2) }; } }
    }
  }
  report.riverProfile = { stretches, rises, worstRise: worst, worstAt, joinRises, worstJoinRise: worstJoin, worstJoinAt, p99Rise: pct(riseList, 0.99) };
  gate('water never runs uphill (river surface along every stretch and junction)', Math.max(worst, worstJoin) <= 0.5,
    `${stretches} stretches x 32 points: ${rises} rises over 1 cm inside stretches (worst +${worst.toFixed(2)} m${worstAt ? ` at ${worstAt.lat}, ${worstAt.lon}` : ''}), ${joinRises} at junctions (worst +${worstJoin.toFixed(2)} m${worstJoinAt ? ` at ${worstJoinAt.lat}, ${worstJoinAt.lon}` : ''})`);

  // 2b + 3. The water as drawn. Rivers meander away from the map's straight
  // lines (up to ~2.6 km), so each sample searches sideways for water whose
  // level matches this stretch's own level (2a) near that point. Then,
  // walking outward from that water both ways, the first ground at or above
  // the river's level is its bank. Before the bank, a spot the engine draws
  // dry with ground below the river's level means the water stops in mid-air:
  // a wall of water, or a river perched above lower ground (not in the
  // lowest ground).
  const want = QUICK ? 500 : 2000, rivNodes = [];
  for (let a = 0; a < n; a++) if (isRiv(a) && !isLake(a) && !map.spring[a]) rivNodes.push(a);
  const step = Math.max(1, Math.floor(rivNodes.length / want));
  let sections = 0, found = 0, notDrawn = 0, spills = 0, worstSpill = 0, worstSpillAt = null, noBank = 0;
  const spillList = [];
  const at = (c, s, m) => { const dm = m / R; return norm([c[0] + s[0] * dm, c[1] + s[1] * dm, c[2] + s[2] * dm]); };
  for (let k = 0; k < rivNodes.length; k += step) {
    const a = rivNodes[k], b = map.rec[a];
    for (const t of [0.3, 0.7]) {
      sections++;
      const c = slerp(a, b, t);
      const e = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
      const s = norm([e[1] * c[2] - e[2] * c[1], e[2] * c[0] - e[0] * c[2], e[0] * c[1] - e[1] * c[0]]);
      // this stretch's levels near t (meanders move the river along its line too)
      let lo = Infinity, hi = -Infinity;
      for (let u = Math.max(0, t - 0.2); u <= Math.min(1, t + 0.2) + 1e-9; u += 0.05) { const w = level(a, b, u); lo = Math.min(lo, w); hi = Math.max(hi, w); }
      let hit = null;
      // step no wider than the river (narrow rivers are ~13 m across)
      const stepM = Math.max(5, Math.min(50, 1.5 * 1.3 * Math.sqrt(map.flow[a])));
      const offs = [0]; for (let o = stepM; o <= 3000; o += stepM) offs.push(o, -o);
      for (const o of offs) {
        hw(at(c, s, o), 2);
        if (HW[0] < HW[1] && HW[1] >= lo - 0.3 && HW[1] <= hi + 0.3) { hit = { o, wl: HW[1] }; break; }
      }
      if (!hit) { notDrawn++; continue; }
      found++;
      const riv = hit.wl;
      for (const sg of [-1, 1]) {
        let banked = false;
        for (let m = 20; m <= 3000; m += 20) {
          const d = at(c, s, hit.o + sg * m); hw(d, 2);
          if (HW[0] >= riv) { banked = true; break; }                                    // the bank
          if (HW[0] < HW[1] && Math.abs(HW[1] - riv) > 0.5) { banked = true; break; }    // other water (a tributary, a lake, the sea)
          if (HW[0] >= HW[1] && HW[0] < riv - 0.3) {                                      // drawn dry, yet below the river's level
            spills++; spillList.push(riv - HW[0]);
            if (riv - HW[0] > worstSpill) worstSpill = riv - HW[0], worstSpillAt = { node: a, t, lat: +(Math.asin(d[1]) / deg).toFixed(4), lon: +(Math.atan2(d[2], d[0]) / deg).toFixed(4), river: +riv.toFixed(2), ground: +HW[0].toFixed(2), fromWaterM: m };
            banked = true; break;
          }
        }
        if (!banked) noBank++;
      }
    }
  }
  report.riverDrawn = { sections, found, notDrawn, spills, spillMedianM: pct(spillList, 0.5), worstSpill, worstSpillAt, sidesWithNoBankWithin3km: noBank };
  gate('rivers are drawn: water at the stretch\'s level within 3 km of its map line', notDrawn / sections < 0.1, `${found} of ${sections} sampled sections found (${notDrawn} not found)`, false);
  gate('rivers sit in the lowest ground (no dry ground below the river level before its bank)', spills / Math.max(1, 2 * found) < 0.01,
    `${2 * found} river sides walked outward: ${spills} reach dry ground below the river's level before any bank (median ${(pct(spillList, 0.5) || 0).toFixed(1)} m, worst ${worstSpill.toFixed(1)} m below` + (worstSpillAt ? ` at ${worstSpillAt.lat}, ${worstSpillAt.lon}, ${worstSpillAt.fromWaterM} m from the water` : '') + `); ${noBank} sides with no bank within 3 km`, false);
}

// ---------- 4. cube-face seams in the map ----------
{
  // slope (m per km) of the map's bicubic height either side of a line, at
  // d km steps; kink = |right slope - left slope|
  const f = (d) => sampleMapCubic(map, map.height, d[0], d[1], d[2]);
  const cell = (Math.PI / 2) / 256; // radians per map cell at a face centre
  const h = 0.02 * cell;
  const kinkAcross = (p, s) => {
    const at = (k) => f(norm([p[0] + s[0] * k * h, p[1] + s[1] * k * h, p[2] + s[2] * k * h]));
    const f0 = at(0), sl = (f0 - at(-1)) / (h * R / 1000), sr = (at(1) - f0) / (h * R / 1000);
    const jump = Math.abs(at(1e-6) - at(-1e-6));
    return { kink: Math.abs(sr - sl), jump };
  };
  const edge = [], ctrl = [];
  let maxJump = 0;
  // 12 cube edges: points on each, the across-edge direction in the tangent plane
  for (let a = 0; a < 3; a++) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
    const K = QUICK ? 80 : 400;
    for (let k = 1; k < K; k++) {
      const v = [0, 0, 0]; v[a] = -0.97 + (1.94 * k) / K; v[(a + 1) % 3] = s1; v[(a + 2) % 3] = s2;
      const p = norm(v);
      // across the edge: from face (a+1) towards face (a+2)
      const u1 = [0, 0, 0]; u1[(a + 1) % 3] = s1; const u2 = [0, 0, 0]; u2[(a + 2) % 3] = s2;
      let s = [u2[0] - u1[0], u2[1] - u1[1], u2[2] - u1[2]];
      const dp = s[0] * p[0] + s[1] * p[1] + s[2] * p[2]; s = norm([s[0] - dp * p[0], s[1] - dp * p[1], s[2] - dp * p[2]]);
      const r = kinkAcross(p, s); edge.push(r.kink); maxJump = Math.max(maxJump, r.jump);
    }
  }
  // control: interior grid lines on face 0 (x = +1): lines of constant i
  const Q4 = Math.PI / 4;
  for (let k = 0; k < (QUICK ? 1000 : 5000); k++) {
    const i = 20 + ((k * 37) % 216), b = -0.9 + 1.8 * ((k * 0.618034) % 1);
    const A = Math.tan((-1 + (2 * i) / 256) * Q4), B = Math.tan(b * Q4);
    const F = FACES[0];
    const p = norm([F.n[0] + A * F.u[0] + B * F.v[0], F.n[1] + A * F.u[1] + B * F.v[1], F.n[2] + A * F.u[2] + B * F.v[2]]);
    let s = F.u.slice(); const dp = s[0] * p[0] + s[1] * p[1] + s[2] * p[2]; s = norm([s[0] - dp * p[0], s[1] - dp * p[1], s[2] - dp * p[2]]);
    ctrl.push(kinkAcross(p, s).kink);
  }
  const e50 = pct(edge, 0.5), e99 = pct(edge, 0.99), c50 = pct(ctrl, 0.5), c99 = pct(ctrl, 0.99);
  report.cubeSeam = { edgeKinkMedian: e50, edgeKinkP99: e99, edgeKinkMax: Math.max(...edge), ctrlKinkMedian: c50, ctrlKinkP99: c99, maxValueJump: maxJump, units: 'm per km slope change across the line' };
  gate('no cube-face edge seam in the map (height continuous)', maxJump < 0.01, `largest height jump across an edge ${maxJump.toExponential(2)} m`);
  gate('no cube-face edge crease (slope continuous across edges)', e99 <= Math.max(3 * c99, 1),
    `slope change across cube edges: median ${e50.toFixed(2)}, 99% ${e99.toFixed(2)}, max ${Math.max(...edge).toFixed(1)} m/km; across ordinary grid lines: median ${c50.toFixed(3)}, 99% ${c99.toFixed(2)} m/km`, false);
}

// ---------- 5 + 6. chunks: NaN, LOD cracks, build time ----------
// A chunk node at level L containing point p (metres from the centre).
const nodeAt = (L, p) => { const s = CH * 2 ** L; return [0, 1, 2].map((k) => Math.floor((p[k] + ROOT / 2) / s)); };
const originOf = (L, ix) => { const s = CH * 2 ** L; return ix.map((i) => -ROOT / 2 + i * s); };
const timing = {}; let chunkNaN = 0, chunksBuilt = 0, emptyChunks = 0;
function build(L, ix, extras = false) {
  const o = originOf(L, ix), s = 2 ** L;
  const t0 = performance.now();
  const res = buildChunk(shape, o[0], o[1], o[2], s);
  const t1 = performance.now();
  let tp = 0, tr = 0;
  if (res && extras) {
    res.plants = placePlants(shape, res, o[0], o[1], o[2], s); const t2 = performance.now(); tp = t2 - t1;
    res.rocks = placeRocks(shape, res, o[0], o[1], o[2], s); tr = performance.now() - t2;
  }
  chunksBuilt++;
  if (!res) { emptyChunks++; return null; }
  (timing[L] ||= { mesh: [], plants: [], rocks: [], tris: [] });
  timing[L].mesh.push(t1 - t0); if (extras) { timing[L].plants.push(tp); timing[L].rocks.push(tr); }
  timing[L].tris.push((res.ground ? res.ground.idx.length / 3 : 0) + (res.water ? res.water.idx.length / 3 : 0));
  for (const part of [res.ground, res.water]) if (part) for (const k in part) { const A = part[k]; for (let i = 0; i < A.length; i++) if (!Number.isFinite(A[i])) { chunkNaN++; break; } }
  for (const A of [res.plants, res.rocks]) if (A) for (let i = 0; i < A.length; i++) if (!Number.isFinite(A[i])) { chunkNaN++; break; }
  res.o = o; res.L = L;
  return res;
}
// Radial line through point q (world metres): the hit radius on a chunk's ground
// mesh (skirt walls, which are radial, are skipped).
function hitRadius(res, q) {
  if (!res || !res.ground) return null;
  const Pp = res.ground.pos, I = res.ground.idx, o = res.o;
  const ql = Math.hypot(q[0], q[1], q[2]), u = [q[0] / ql, q[1] / ql, q[2] / ql];
  let best = null;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const A = [o[0] + Pp[a], o[1] + Pp[a + 1], o[2] + Pp[a + 2]], B = [o[0] + Pp[b], o[1] + Pp[b + 1], o[2] + Pp[b + 2]], C = [o[0] + Pp[c], o[1] + Pp[c + 1], o[2] + Pp[c + 2]];
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const nl = Math.hypot(n[0], n[1], n[2]); if (!nl) continue;
    const nu = (n[0] * u[0] + n[1] * u[1] + n[2] * u[2]) / nl;
    if (Math.abs(nu) < 0.02) continue; // a skirt wall or a vertical sliver
    // Moller-Trumbore with the line origin at the planet's centre
    const pv = [u[1] * e2[2] - u[2] * e2[1], u[2] * e2[0] - u[0] * e2[2], u[0] * e2[1] - u[1] * e2[0]];
    const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2];
    const tv = [-A[0], -A[1], -A[2]];
    const uu = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det; if (uu < -1e-9 || uu > 1 + 1e-9) continue;
    const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
    const vv = (u[0] * qv[0] + u[1] * qv[1] + u[2] * qv[2]) / det; if (vv < -1e-9 || uu + vv > 1 + 1e-9) continue;
    const r = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det;
    // the outermost hit is the ground seen from above
    if (best === null || r > best) best = r;
  }
  return best;
}
{
  // Places on the lon = 90 meridian, where local up has no x part: the chunk
  // faces x = const are then vertical walls, and radial lines just either
  // side of a wall run down along it.
  const lats = QUICK ? [12, 31] : [4, 12, 23, 31, 38, 47];
  const levels = QUICK ? [0, 2, 4, 6] : [0, 1, 2, 3, 4, 5, 6, 8];
  const same = {}, cross = {};
  for (const L of levels) {
    for (const la of lats) {
      const d = dirOf(la, 90);
      const g = hw(d, 2)[0];
      const p = d.map((v) => v * (R + Math.max(g, HW[1])));
      const ix = nodeAt(L, p);
      if (ix[0] % 2 === 0) ix[0] -= 1; // odd, so that x + 1 is the lower corner of a coarser node
      const s = CH * 2 ** L, o = originOf(L, ix), X0 = o[0] + s;
      // the chunk column at this x: the one along the surface through p
      const A = build(L, ix, L <= 2), B = build(L, [ix[0] + 1, ix[1], ix[2]]);
      const C = build(L + 1, [(ix[0] + 1) / 2, Math.floor(ix[1] / 2), Math.floor(ix[2] / 2)]);
      if (!A || !A.ground) continue;
      // Surface nets: a chunk's mesh ends at the vertices of its last cell
      // column (world x in [X0 - s, X0]); the neighbour's mesh starts with
      // the vertices of that same column. For each of A's vertices there
      // (not its skirt copies), the radial line through it is cast onto the
      // neighbour's mesh: the radial gap is the crack (or step) at the seam.
      const Pp = A.ground.pos;
      // skirt vertices are copies of border vertices moved 2.5 voxels down
      // (chunkgen.js skirt()): find them by looking for their twin above
      const key = (x, y, z) => `${Math.round(x / (0.01 * s))},${Math.round(y / (0.01 * s))},${Math.round(z / (0.01 * s))}`;
      const keys = new Set(); for (let i = 0; i < Pp.length; i += 3) keys.add(key(Pp[i], Pp[i + 1], Pp[i + 2]));
      for (let i = 0; i < Pp.length; i += 3) {
        const v = [A.o[0] + Pp[i], A.o[1] + Pp[i + 1], A.o[2] + Pp[i + 2]];
        if (v[0] < X0 - s || v[0] > X0) continue;
        const rv = Math.hypot(v[0], v[1], v[2]), sk = 2.5 * 2 ** L;
        if (keys.has(key(Pp[i] + v[0] / rv * sk, Pp[i + 1] + v[1] / rv * sk, Pp[i + 2] + v[2] / rv * sk))) continue; // a skirt vertex
        const rB = hitRadius(B, v), rC = hitRadius(C, v);
        if (rB !== null) (same[L] ||= []).push(Math.abs(rv - rB));
        if (rC !== null) (cross[L] ||= []).push(Math.abs(rv - rC));
      }
    }
  }
  const summ = (o) => Object.fromEntries(Object.entries(o).map(([L, a]) => [L, { n: a.length, median: +pct(a, 0.5).toFixed(4), p99: +pct(a, 0.99).toFixed(4), max: +Math.max(...a).toFixed(4), voxel: 2 ** L }]));
  report.lodCracks = { sameLevel: summ(same), fineVsCoarse: summ(cross), units: 'metres of vertical step at the seam' };
  const sameMax = Math.max(0, ...Object.values(same).flat());
  const crossRel = Object.entries(cross).map(([L, a]) => Math.max(...a) / 2 ** L);
  gate('no crack between same-level chunks', sameMax < 0.02, `largest step ${sameMax.toFixed(4)} m over ${Object.values(same).flat().length} probes`);
  gate('no LOD crack between fine and coarse chunks (pack: Transvoxel/DC, no skirts)', Math.max(0, ...crossRel) < 0.05,
    Object.entries(report.lodCracks.fineVsCoarse).map(([L, v]) => `L${L} (${v.voxel} m voxels): median ${v.median} m, max ${v.max} m`).join('; ') + ' — hidden by skirts today (declared departure 3)', false);
}
{
  // build time: a column of chunks round a few land places, every level 0..10
  const places = [[23, 90], [31, 90], [47, 12]];
  for (const L of [0, 1, 2, 3, 4, 6, 8, 10]) for (const [la, lo] of places) {
    const d = dirOf(la, lo); const g = hw(d, 2)[0]; const p = d.map((v) => v * (R + g));
    const ix = nodeAt(L, p);
    for (let k = 0; k < (QUICK ? 2 : 6); k++) build(L, [ix[0] + (k % 3) - 1, ix[1] + ((k / 3) | 0), ix[2]], true);
  }
  report.chunkBuild = Object.fromEntries(Object.entries(timing).map(([L, t]) => [L, {
    n: t.mesh.length, voxel: 2 ** L, meshMs: +pct(t.mesh, 0.5).toFixed(1), meshMsMax: +Math.max(...t.mesh).toFixed(1),
    plantsMs: t.plants.length ? +pct(t.plants, 0.5).toFixed(1) : null, rocksMs: t.rocks.length ? +pct(t.rocks, 0.5).toFixed(1) : null,
    totalMsMedian: +pct(t.mesh.map((m, i) => m + (t.plants[i] || 0) + (t.rocks[i] || 0)), 0.5).toFixed(1), trisMedian: pct(t.tris, 0.5),
  }]));
  log('chunk build (Node V8, one thread; ms median): ' + Object.entries(report.chunkBuild).map(([L, v]) => `L${L} ${v.totalMsMedian} (mesh ${v.meshMs}, plants ${v.plantsMs ?? '-'}, rocks ${v.rocksMs ?? '-'}, ${v.trisMedian} tris)`).join(' | '));
  gate('no NaN in built chunks (ground, water, plants, rocks)', chunkNaN === 0, `${chunkNaN} arrays with NaN in ${chunksBuilt} chunks (${emptyChunks} empty)`);
}

fs.writeFileSync(path.join(outDir, 'terrain.json'), JSON.stringify(report, null, 1));
const hardFail = report.gates.filter((g) => g.hard && !g.ok).length;
log(`\n${report.gates.filter((g) => g.ok).length} pass, ${report.gates.filter((g) => !g.ok && !g.hard).length} warn, ${hardFail} fail -> tools/qa/out/terrain.json`);
process.exit(hardFail ? 1 : 0);
