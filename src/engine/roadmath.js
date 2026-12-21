// ROADS (slice 3): the pure core of the Founder Roads (no DOM, no three.js;
// tested in node, tests/roads.test.mjs). ROADS.md documents it.
//
// What is here:
//   - the road graph over the waystation nodes (window.__atlas places, or a
//     fallback lattice when there is no atlas): near neighbours joined by the
//     relative-neighbourhood rule (no road where a third node is nearer to both
//     ends), kept off the sea (a road whose longest stretch over water is
//     longer than CAUSEWAY_KM is dropped), then joined into one network by the
//     cheapest links between its pieces (those over water are causeways), and
//     spurs from every story place (src/engine/storyplaces.js) to its nearest
//     waystations, so every Keystone and the Nailhead can be reached;
//   - paths (Dijkstra), what a journey may use (lit ends, or roads walked),
//     the journey's days, food and danger, a point along a path;
//   - the day's event on a journey, rolled from the regions crossed;
//   - world events: ringfall craters (a seeded schedule on the Watched side)
//     and the Heard host's march along the roads towards the Nailhead;
//   - bounties: generated per settlement from what is near, and the quest
//     each becomes (QUESTS.md format) with its words in English and French;
//   - the save (per planet, versioned, loaded defensively).
//
// Directions are unit vectors in the moon's frame (storyplaces.js): (cos lat cos
// lon, sin lat, cos lat sin lon). Distances on the ground are great-circle km.

import { STORY_PLACES, dirOf } from './storyplaces.js';

export const R_KM = 3390;                // the moon's radius (planet.js R, in km)
export const ROADS_VERSION = 1;
export const saveKey = (fp) => `talveno-roads-v${ROADS_VERSION}-${fp}`;
export const netCacheKey = (fp) => `talveno-roadnet-v${ROADS_VERSION}-${fp}`;

// ---------------------------------------------------------------- figures
// Real figures first, then the game's own numbers in one marked table.
//
// Walking pace on a road: 5 km/h is the usual planning pace for a laden walker
// on good paths (Naismith's rule uses 5 km/h on the flat). A day on the road is
// about six hours of walking with halts: 30 km. Roman legions marched 20 Roman
// miles (29.6 km) in five summer hours on a normal day (Vegetius, De Re
// Militari I.9); a walker alone does about the same.
export const WALK_KMH = 5;
export const ROAD_KM_DAY = 30;
export const CAUSEWAY_KM_DAY = 20;       // causeways: tide-washed stone, slower going
export const DAY_H = 24;                 // a day on the road: one waking and one sleep, Earth hours
// Energy: Pandolf et al. (1977), J. Appl. Physiol. 43(4): metabolic rate of
// load carriage, M = 1.5 W + 2.0 (W + L)(L / W)^2 + eta (W + L)(1.5 V^2 + 0.35 V G)
// in watts, W body kg, L load kg, V m/s, G grade %, eta terrain factor (1.0
// blacktop, 1.1 dirt road, 1.2 light brush). The moving terms scale with
// gravity (they are work against weight): we multiply them by g / 9.81.
export const PANDOLF_ETA = { road: 1.1, causeway: 1.2 };
export const BODY_KG = 75;               // bodymath.js BODY.MASS
export const REST_W = 1.2 * 110.6;       // awake in camp, sitting, eating: ~1.2 met (bodymath.js MET 110.6 W)
export const SLEEP_W = 0.95 * 110.6;     // asleep: a little under 1 met
export const SLEEP_H = 8;
export const RATION_KCAL_KG = 3600;      // bodymath.js FOODS 'trail ration'
export const FULL_KCAL = 8000;           // bodymath.js BODY.FULL_KCAL: a full food bar
// An army's march: Engels (1978, Alexander the Great and the Logistics of the
// Macedonian Army) puts Alexander's army at about 19 km a day over long
// campaigns. The Heard's host, pilgrims and penitents with carts, goes slower.
export const HOST_KM_DAY = 16;

// The game's own numbers (not measurements):
export const GAME = {
  NEIGHBOUR_KM: 560,          // roads join nodes at most this far apart (before the joining pass)
  SAMPLE_KM: 12,              // land checked every 12 km along a road
  CAUSEWAY_KM: 45,            // longest stretch of water a road may cross (a Founder causeway)
  STORY_SPURS: 2,             // each story place joins its two nearest waystations
  FALLBACK_SPACING_KM: 300,   // the fallback lattice's spacing (no atlas)
  FOOD_FLOOR: 15,             // a journey never takes the food bar below this (the body's warning)
  FATIGUE_CEIL: 80,           // nor fatigue above this
  EVENT_BASE: 0.16, EVENT_PER_TIER: 0.035, EVENT_MAX: 0.62,   // chance of an event on a day
  HOST_NEAR_KM: 140,          // the host's reach: danger and events where it passes
  HOST_START_DAY: 6,          // the host sets out on the sixth game day
  RINGFALL_GAP_DAYS: [2, 5],  // a crater every 2-5 game days somewhere on the Watched side
  RINGFALL_KEEP: 14,          // craters kept on the map (the oldest are forgotten)
  BOARD_PERIOD_DAYS: 6,       // a settlement's board changes every six game days
  BOUNTIES_PER_BOARD: 3,
  BOUNTY_RANGE_KM: 80,        // a bounty names a place within this of its board
  MAX_ACCEPTED: 4,             // notices under way at once
  KEEP_BOUNTIES: 16,          // notices remembered (so the journal keeps the finished ones)
};

// ---------------------------------------------------------------- small maths
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const arcKm = (a, b) => R_KM * Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
export const latLonOf = (d) => [Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180 / Math.PI, Math.atan2(d[2], d[0]) * 180 / Math.PI];
// the point a fraction t of the way along the great circle from a to b
export function slerp(a, b, t, out = [0, 0, 0]) {
  const c = Math.max(-1, Math.min(1, dot(a, b))), w = Math.acos(c);
  if (w < 1e-9) { out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; return out; }
  const s = Math.sin(w), ka = Math.sin((1 - t) * w) / s, kb = Math.sin(t * w) / s;
  out[0] = a[0] * ka + b[0] * kb; out[1] = a[1] * ka + b[1] * kb; out[2] = a[2] * ka + b[2] * kb;
  return out;
}
// seeded random numbers
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickW = (r, items) => {   // items: [[value, weight]]
  let s = 0;
  for (const [, w] of items) s += Math.max(0, w);
  if (s <= 0) return null;
  let x = r() * s;
  for (const [v, w] of items) { x -= Math.max(0, w); if (x <= 0) return v; }
  return items[items.length - 1][0];
};

// ---------------------------------------------------------------- the fallback lattice
// No atlas: waystations on a jittered Fibonacci lattice, kept where isLand(dir)
// holds. Also the stub that the tests use for the atlas.
export function fallbackNodes(seed, isLand, opts = {}) {
  const spacing = opts.spacingKm || GAME.FALLBACK_SPACING_KM;
  const area = 4 * Math.PI * R_KM * R_KM;
  const n = Math.max(12, Math.round(area / (spacing * spacing * 0.87)));
  const r = rng(seed ^ 0x51ab3);
  const ga = Math.PI * (3 - Math.sqrt(5)), jit = (spacing / R_KM) * 0.28;
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, rad = Math.sqrt(1 - y * y), th = ga * i;
    let d = [Math.cos(th) * rad, y, Math.sin(th) * rad];
    d = norm([d[0] + (r() - 0.5) * jit, d[1] + (r() - 0.5) * jit, d[2] + (r() - 0.5) * jit]);
    if (isLand && !isLand(d)) continue;
    out.push({ id: `ws_${i}`, kind: 'waystation', dir: d, name: null });
  }
  return out;
}

// ---------------------------------------------------------------- the network
// Edge kinds: 'road' (over land), 'causeway' (crosses water), 'spur' (a story
// place to a waystation).
export const EDGE_KINDS = ['road', 'causeway', 'spur'];
// Land along a, b: { seaKm, runKm (longest stretch of water) }.
export function seaAlong(a, b, isLand, stepKm = GAME.SAMPLE_KM) {
  const g = seaAlongSteps(a, b, isLand, stepKm);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
// The same, yielding every 8 terrain samples (the network builder spreads it over frames).
export function* seaAlongSteps(a, b, isLand, stepKm = GAME.SAMPLE_KM) {
  const km = arcKm(a, b), n = Math.max(2, Math.ceil(km / stepKm));
  const p = [0, 0, 0];
  let sea = 0, run = 0, best = 0;
  for (let i = 0; i <= n; i++) {
    slerp(a, b, i / n, p);
    const wet = isLand ? !isLand(p) : false;
    const seg = (i === 0 || i === n ? 0.5 : 1) * (km / n);
    if (wet) { sea += seg; run += seg; best = Math.max(best, run); } else run = 0;
    if (isLand && (i & 7) === 7) yield;
  }
  return { seaKm: sea, runKm: best };
}
class DSU {
  constructor(n) { this.p = Int32Array.from({ length: n }, (_, i) => i); }
  find(x) { while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; } return x; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a === b) return false; this.p[a] = b; return true; }
}
// Build the network. o: { waystations: [{ id, dir, ... }], story: STORY_PLACES-like
// (with dir or lat/lon), isLand(dir) -> bool, neighbourKm?, causewayKm? }.
// A generator: it yields now and then so the browser can spread the work over
// frames; buildNetwork runs it to the end.
export function* networkBuilder(o) {
  const ways = (o.waystations || []).filter((w) => w && typeof w.id === 'string' && Array.isArray(w.dir) && w.dir.length === 3 && w.dir.every(Number.isFinite));
  const story = (o.story || STORY_PLACES).map((p) => ({ id: p.id, kind: 'story', name: p.name, dir: p.dir ? norm(p.dir) : dirOf(p.lat, p.lon), storyKind: p.kind }));
  const nodes = [];
  const seen = new Set();
  for (const w of ways) { if (seen.has(w.id)) continue; seen.add(w.id); nodes.push({ ...w, kind: 'waystation', dir: norm(w.dir) }); }
  const nW = nodes.length;
  for (const s of story) if (!seen.has(s.id)) { seen.add(s.id); nodes.push(s); }
  const isLand = o.isLand || null;
  const maxKm = o.neighbourKm || GAME.NEIGHBOUR_KM, cwKm = o.causewayKm || GAME.CAUSEWAY_KM;
  const maxDot = Math.cos(maxKm / R_KM);
  // neighbours within maxKm (brute force: a few thousand nodes at most)
  const near = Array.from({ length: nW }, () => []);
  for (let i = 0; i < nW; i++) {
    const a = nodes[i].dir;
    for (let j = i + 1; j < nW; j++) {
      const c = dot(a, nodes[j].dir);
      if (c < maxDot) continue;
      const km = R_KM * Math.acos(Math.min(1, c));
      near[i].push([j, km]); near[j].push([i, km]);
    }
    if (i % 100 === 99) yield;
  }
  // the relative-neighbourhood rule: drop a-b when some c is nearer to both
  const cand = [];
  const kmOf = new Map();
  const key = (i, j) => (i < j ? i * 65536 + j : j * 65536 + i);
  for (let i = 0; i < nW; i++) for (const [j, km] of near[i]) kmOf.set(key(i, j), km);
  for (let i = 0; i < nW; i++) {
    for (const [j, dij] of near[i]) {
      if (j < i) continue;
      let blocked = false;
      for (const [k, dik] of near[i]) {
        if (k === j || dik >= dij) continue;
        const djk = kmOf.get(key(j, k));
        if (djk !== undefined && djk < dij) { blocked = true; break; }
      }
      if (!blocked) cand.push([i, j, dij]);
    }
    if (i % 50 === 49) yield;
  }
  // keep them off the sea
  const edges = [];
  const dsu = new DSU(nodes.length);
  const dropped = [];
  for (let c = 0; c < cand.length; c++) {
    const [i, j, km] = cand[c];
    const s = yield* seaAlongSteps(nodes[i].dir, nodes[j].dir, isLand);
    if (s.runKm > cwKm) { dropped.push([i, j, km, s.seaKm]); yield; continue; }
    edges.push({ a: i, b: j, km, seaKm: s.seaKm, kind: s.seaKm > 0.5 ? 'causeway' : 'road' });
    dsu.union(i, j);
    yield;                       // each road's land check is up to ~50 terrain samples: a slice each
  }
  // join the pieces: cheapest first (water counts four times), among the dropped
  // roads and then, if still apart, among all pairs (an island far out)
  dropped.sort((p, q) => (p[2] + 3 * p[3]) - (q[2] + 3 * q[3]));
  for (const [i, j, km, sea] of dropped) {
    if (dsu.find(i) === dsu.find(j)) continue;
    dsu.union(i, j);
    edges.push({ a: i, b: j, km, seaKm: sea, kind: 'causeway' });
  }
  for (let guard = 0; guard < nW; guard++) {
    const roots = new Set();
    for (let i = 0; i < nW; i++) roots.add(dsu.find(i));
    if (roots.size <= 1) break;
    // the largest piece, then the nearest node outside it
    const size = new Map();
    for (let i = 0; i < nW; i++) { const r = dsu.find(i); size.set(r, (size.get(r) || 0) + 1); }
    let main = -1, best = -1;
    for (const [r, s] of size) if (s > best) { best = s; main = r; }
    let bi = -1, bj = -1, bd = -2;
    for (let i = 0; i < nW; i++) {
      if (dsu.find(i) !== main) continue;
      for (let j = 0; j < nW; j++) {
        if (dsu.find(j) === main) continue;
        const c = dot(nodes[i].dir, nodes[j].dir);
        if (c > bd) { bd = c; bi = i; bj = j; }
      }
    }
    if (bi < 0) break;
    const km = arcKm(nodes[bi].dir, nodes[bj].dir), s = yield* seaAlongSteps(nodes[bi].dir, nodes[bj].dir, isLand);
    dsu.union(bi, bj);
    edges.push({ a: bi, b: bj, km, seaKm: s.seaKm, kind: s.seaKm > 0.5 ? 'causeway' : 'road' });
    yield;
  }
  // spurs: each story place to its nearest waystations (land-only ones first)
  for (let s = nW; s < nodes.length; s++) {
    const d = nodes[s].dir;
    const order = [];
    for (let i = 0; i < nW; i++) order.push([i, arcKm(d, nodes[i].dir)]);
    order.sort((p, q) => p[1] - q[1]);
    const pick = [];
    for (const [i, km] of order.slice(0, 8)) {
      const sa = yield* seaAlongSteps(d, nodes[i].dir, isLand);
      pick.push([i, km + 3 * sa.seaKm, km, sa.seaKm]);
      yield;
    }
    pick.sort((p, q) => p[1] - q[1]);
    for (const [i, , km, sea] of pick.slice(0, o.storySpurs || GAME.STORY_SPURS)) edges.push({ a: s, b: i, km, seaKm: sea, kind: 'spur' });
  }
  return finishNetwork(nodes, edges);
}
export function buildNetwork(o) {
  const g = networkBuilder(o);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
export function finishNetwork(nodes, edges) {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const adj = nodes.map(() => []);
  edges.forEach((e, k) => {
    e.id = edgeId(nodes[e.a].id, nodes[e.b].id);
    adj[e.a].push(k); adj[e.b].push(k);
  });
  const edgeIndex = new Map(edges.map((e, k) => [e.id, k]));
  return { nodes, edges, adj, index, edgeIndex };
}
export const edgeId = (p, q) => (p < q ? `${p}~${q}` : `${q}~${p}`);
// compact form for the cache: the node ids in order, then [a, b, km, seaKm, kind]
export function packNetwork(net, sig) {
  return { v: ROADS_VERSION, sig, ids: net.nodes.map((n) => n.id), e: net.edges.map((e) => [e.a, e.b, +e.km.toFixed(2), +e.seaKm.toFixed(2), EDGE_KINDS.indexOf(e.kind)]) };
}
export function unpackNetwork(o, nodes, sig) {
  if (!o || o.v !== ROADS_VERSION || o.sig !== sig || !Array.isArray(o.ids) || !Array.isArray(o.e)) return null;
  if (o.ids.length !== nodes.length || o.ids.some((id, i) => id !== nodes[i].id)) return null;
  const edges = [];
  for (const r of o.e) {
    if (!Array.isArray(r) || r.length < 5 || !(r[0] >= 0 && r[0] < nodes.length) || !(r[1] >= 0 && r[1] < nodes.length)) return null;
    edges.push({ a: r[0], b: r[1], km: +r[2], seaKm: +r[3], kind: EDGE_KINDS[r[4]] || 'road' });
  }
  return finishNetwork(nodes, edges);
}
// the node list for a network (waystations then story places), so a cache can be checked
export function nodeList(waystations, story = STORY_PLACES) {
  const seen = new Set(), nodes = [];
  for (const w of waystations || []) {
    if (!w || typeof w.id !== 'string' || !Array.isArray(w.dir) || seen.has(w.id)) continue;
    seen.add(w.id); nodes.push({ ...w, kind: 'waystation', dir: norm(w.dir) });
  }
  for (const p of story) if (!seen.has(p.id)) { seen.add(p.id); nodes.push({ id: p.id, kind: 'story', name: p.name, dir: p.dir ? norm(p.dir) : dirOf(p.lat, p.lon), storyKind: p.kind }); }
  return nodes;
}
export function netSignature(nodes) {
  let h = 2166136261 >>> 0;
  for (const n of nodes) { const s = `${n.id}:${n.dir.map((v) => v.toFixed(5)).join(',')};`; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } }
  return `${nodes.length}:${h.toString(36)}`;
}

// ---------------------------------------------------------------- paths
// Dijkstra from node `from`; edgeOk(edge) says which roads may be used.
// Returns { dist: Float64Array (km), prev: Int32Array (edge index into the node) }.
export function shortestFrom(net, from, edgeOk = null) {
  const n = net.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  if (from < 0 || from >= n) return { dist, prev };
  dist[from] = 0;
  const heap = [[0, from]];
  const push = (x) => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (d > dist[u]) continue;
    for (const k of net.adj[u]) {
      const e = net.edges[k];
      if (edgeOk && !edgeOk(e, k)) continue;
      const v = e.a === u ? e.b : e.a, nd = d + e.km;
      if (nd < dist[v]) { dist[v] = nd; prev[v] = k; push([nd, v]); }
    }
  }
  return { dist, prev };
}
// The path to `to` from a shortestFrom result: { nodes: [idx], edges: [edge idx], km } or null.
export function pathTo(net, sp, from, to) {
  if (!Number.isFinite(sp.dist[to])) return null;
  const nodes = [to], edges = [];
  let u = to;
  for (let guard = 0; u !== from && guard < net.nodes.length; guard++) {
    const k = sp.prev[u];
    if (k < 0) return null;
    edges.push(k);
    const e = net.edges[k];
    u = e.a === u ? e.b : e.a;
    nodes.push(u);
  }
  if (u !== from) return null;
  nodes.reverse(); edges.reverse();
  return { nodes, edges, km: sp.dist[to] };
}
export function shortestPath(net, from, to, edgeOk = null) { return pathTo(net, shortestFrom(net, from, edgeOk), from, to); }
// Which roads a journey may use: both ends lit, or a road you have walked.
export function journeyEdgeOk(net, lit, walked) {
  return (e) => e.kind !== 'spur' && ((lit.has(net.nodes[e.a].id) && lit.has(net.nodes[e.b].id)) || walked.has(e.id));
}
// Every waystation a journey from `from` can reach: [{ idx, id, path }], nearest first.
export function reachable(net, from, lit, walked) {
  const sp = shortestFrom(net, from, journeyEdgeOk(net, lit, walked));
  const out = [];
  for (let i = 0; i < net.nodes.length; i++) {
    if (i === from || net.nodes[i].kind !== 'waystation' || !Number.isFinite(sp.dist[i])) continue;
    const path = pathTo(net, sp, from, i);
    if (path) out.push({ idx: i, id: net.nodes[i].id, path });
  }
  return out.sort((a, b) => a.path.km - b.path.km);
}
// The point `km` along a path (clamped), and the edge it lies on.
export function pointAlong(net, path, km, out = [0, 0, 0]) {
  let left = Math.max(0, km);
  for (let i = 0; i < path.edges.length; i++) {
    const e = net.edges[path.edges[i]], a = net.nodes[path.nodes[i]].dir, b = net.nodes[path.nodes[i + 1]].dir;
    if (left <= e.km || i === path.edges.length - 1) { slerp(a, b, Math.min(1, e.km > 0 ? left / e.km : 1), out); return { dir: out, edge: path.edges[i], leg: i }; }
    left -= e.km;
  }
  const last = net.nodes[path.nodes[path.nodes.length - 1]].dir;
  out[0] = last[0]; out[1] = last[1]; out[2] = last[2];
  return { dir: out, edge: path.edges.length ? path.edges[path.edges.length - 1] : -1, leg: Math.max(0, path.edges.length - 1) };
}

// ---------------------------------------------------------------- the journey
// Watts of walking at V m/s with a load (Pandolf 1977; see the figures above).
export function pandolfW(loadKg, vMs = WALK_KMH / 3.6, eta = PANDOLF_ETA.road, gRatio = 1, gradePct = 0, bodyKg = BODY_KG) {
  const W = bodyKg, L = Math.max(0, loadKg);
  const standing = 1.5 * W;
  const load = 2.0 * (W + L) * (L / W) * (L / W);
  const moving = eta * (W + L) * (1.5 * vMs * vMs + 0.35 * vMs * gradePct);
  return standing + gRatio * (load + moving);
}
// kcal for one day on the road walking `walkH` hours with packKg.
export function dayKcal(packKg, walkH, eta = PANDOLF_ETA.road, gRatio = 7.8 / 9.81) {
  const walkJ = pandolfW(packKg, WALK_KMH / 3.6, eta, gRatio) * walkH * 3600;
  const sleepJ = SLEEP_W * SLEEP_H * 3600;
  const restJ = REST_W * Math.max(0, DAY_H - SLEEP_H - walkH) * 3600;
  return (walkJ + sleepJ + restJ) / 4184;
}
// fatigue points per walking hour: bodymath.js, (M - 150 W) / 20
export const walkFatigueH = (packKg, gRatio = 7.8 / 9.81) => Math.max(0, (pandolfW(packKg, WALK_KMH / 3.6, PANDOLF_ETA.road, gRatio) - 150) / 20);
// The plan of a journey along `path`: days, food, danger.
// o: { packKg, regionAt(dir) -> { tier }, foodKcalInPack? }
export function journeyPlan(net, path, o = {}) {
  let roadKm = 0, cwKm = 0;
  for (const k of path.edges) { const e = net.edges[k]; if (e.kind === 'causeway') { roadKm += Math.max(0, e.km - e.seaKm); cwKm += Math.min(e.km, e.seaKm); } else roadKm += e.km; }
  const days = roadKm / ROAD_KM_DAY + cwKm / CAUSEWAY_KM_DAY;
  const nDays = Math.max(1, Math.ceil(days - 1e-9));
  const packKg = o.packKg || 0;
  // kcal: whole days walked at 6 h; the last day only as far as it goes
  let kcal = 0;
  for (let d = 0; d < nDays; d++) {
    const frac = d < nDays - 1 ? 1 : days - (nDays - 1);
    kcal += dayKcal(packKg, Math.max(0.5, frac * 6), path.edges.some((k) => net.edges[k].kind === 'causeway') ? PANDOLF_ETA.causeway : PANDOLF_ETA.road);
  }
  // danger: the tier where each day's march takes you
  let maxT = 0, sumT = 0;
  const km = path.km, p = [0, 0, 0];
  for (let d = 0; d < nDays; d++) {
    const at = pointAlong(net, path, Math.min(km, ((d + 0.5) / nDays) * km), p);
    const reg = o.regionAt ? o.regionAt(at.dir, d) : null;
    const t = reg && Number.isFinite(reg.tier) ? reg.tier : 1;
    maxT = Math.max(maxT, t); sumT += t;
  }
  return {
    km, roadKm, causewayKm: cwKm, days, nDays, hours: nDays * DAY_H,
    kcal, rationKg: kcal / RATION_KCAL_KG, foodPts: (kcal / FULL_KCAL) * 100,
    dangerMax: maxT, dangerAvg: nDays ? sumT / nDays : 0,
  };
}
// One day of the journey for the body: how much to eat, the fatigue at day's end.
// pack: [{ id, kg, kcalPerKg, portion }]; state: { food, fatigue } (0-100).
// Eats the fewest portions that keep food at or above what the day costs, never
// below FOOD_FLOOR or fatigue above FATIGUE_CEIL. Returns { eaten: [{ id, kg }],
// food, fatigue, hungry }.
export function dayForBody(state, foods, kcalDay, walkH, packKg) {
  const cost = (kcalDay / FULL_KCAL) * 100;
  let food = state.food - cost;
  const eaten = [];
  const list = foods.filter((f) => f.kg > 1e-6 && f.kcalPerKg > 0).sort((a, b) => b.kcalPerKg - a.kcalPerKg);
  for (const f of list) {
    while (food < 70 && f.kg > 1e-6) {
      const kg = Math.min(f.kg, f.portion || 0.5);
      f.kg -= kg;
      food += (kg * f.kcalPerKg * (f.raw || 1)) / FULL_KCAL * 100;
      const prev = eaten.find((x) => x.id === f.id);
      if (prev) prev.kg += kg; else eaten.push({ id: f.id, kg });
    }
  }
  const hungry = food < GAME.FOOD_FLOOR + 1e-9;
  food = Math.max(GAME.FOOD_FLOOR, Math.min(100, food));
  // a night's sleep (8 h at 12.5 points an hour) clears the day before; the day's
  // walk is what is left at evening
  const fatigue = Math.min(GAME.FATIGUE_CEIL, Math.max(0, walkH * walkFatigueH(packKg)));
  return { eaten, food, fatigue, hungry };
}

// ---------------------------------------------------------------- the day's event
// region: { tier (1-10), watched (0-1), far (bool), biome?, hostKm (km to the
// Heard host), settlementKm?, wink (0-1: the chance a Wink falls on this day) }
export const EVENT_KINDS = ['ambush_beasts', 'ambush_heard', 'ringfall', 'traveller', 'wink', 'procession', 'merchant'];
export function eventChance(region) {
  const t = Math.max(1, Math.min(10, region.tier || 1));
  const host = Number.isFinite(region.hostKm) && region.hostKm < GAME.HOST_NEAR_KM ? 0.18 : 0;
  return Math.min(GAME.EVENT_MAX, GAME.EVENT_BASE + GAME.EVENT_PER_TIER * (t - 1) + host);
}
export function eventWeights(region) {
  const t = Math.max(1, Math.min(10, region.tier || 1));
  const watched = Math.max(0, Math.min(1, region.watched == null ? 1 : region.watched));
  const hostNear = Number.isFinite(region.hostKm) && region.hostKm < GAME.HOST_NEAR_KM ? 1 - region.hostKm / GAME.HOST_NEAR_KM : 0;
  const settled = Number.isFinite(region.settlementKm) ? Math.max(0, 1 - region.settlementKm / 120) : 0.3;
  return [
    ['ambush_beasts', 2 + 0.45 * t],
    ['ambush_heard', 0.4 + 0.15 * t + 5 * hostNear],
    ['ringfall', 1.4 * watched],
    ['traveller', 1.6 + 0.8 * settled],
    ['wink', 3.2 * watched * Math.max(0, Math.min(1, region.wink == null ? 0.4 : region.wink))],
    ['procession', 0.3 + 6 * hostNear],
    ['merchant', (1.2 + 1.6 * settled) * (t <= 6 ? 1 : 0.35)],
  ];
}
// Beasts by tier and side (creaturemath.js species).
export function ambushSpecies(region, r) {
  const t = region.tier || 1;
  if (region.far) return pickW(r, [['choir_stalker', 3], ['mi_go', 2], ['star_spawn', t >= 8 ? 1 : 0.2], ['shoggoth', t >= 9 ? 0.5 : 0]]);
  return pickW(r, [
    ['wolf', t <= 4 ? 4 : 1], ['goblin', t >= 2 && t <= 6 ? 3 : 0.5], ['orc', t >= 3 ? 2.5 : 0],
    ['giant_spider', t >= 4 ? 2 : 0], ['troll', t >= 5 ? 1.6 : 0], ['wight', t >= 4 ? 1 : 0],
    ['choir_stalker', t >= 7 ? 1.5 : 0],
  ]);
}
export function ambushCount(kind, tier, r) {
  if (kind === 'ambush_heard') return 2 + Math.floor(r() * (tier >= 6 ? 3 : 2));
  return 2 + Math.floor(r() * (tier >= 5 ? 3 : 2));
}
// Roll the day: null or { kind, species?, count?, drops (bool: you are put in the world) }.
export function rollDay(region, r) {
  if (r() >= eventChance(region)) return null;
  const kind = pickW(r, eventWeights(region));
  if (!kind) return null;
  const tier = region.tier || 1;
  if (kind === 'ambush_beasts') { const species = ambushSpecies(region, r); return { kind, species, count: species === 'troll' || species === 'star_spawn' || species === 'shoggoth' ? 1 : ambushCount(kind, tier, r), drops: true }; }
  if (kind === 'ambush_heard') return { kind, species: 'heard_cantor', count: ambushCount(kind, tier, r), drops: true };
  if (kind === 'ringfall') return { kind, drops: true };
  return { kind, drops: false };
}
// The daily seed of a journey: the same journey on the same day rolls the same.
export const daySeed = (fpSeed, fromId, toId, startH, day) => hashStr(`${fpSeed}|${fromId}|${toId}|${Math.floor(startH)}|${day}`);

// ---------------------------------------------------------------- ringfall craters
// A seeded schedule: crater k lands at day t_k (gaps of 2-5 days), somewhere on
// the Watched side (the sub-Ithrax half, x > 0.12) on land, 6-14 m across, with
// 2-10 kg of star-iron (nickel-iron meteorites of 0.1-5 kg are the usual finds
// in small craters; the Henbury field's largest pieces weigh up to ~100 kg).
export function craterOf(seed, k, isLand) {
  const r = rng(hashStr(`${seed}|ringfall|${k}`));
  let day = 0;
  const rd = rng(hashStr(`${seed}|ringfall-days`));
  for (let i = 0; i <= k; i++) day += GAME.RINGFALL_GAP_DAYS[0] + rd() * (GAME.RINGFALL_GAP_DAYS[1] - GAME.RINGFALL_GAP_DAYS[0]);
  let dir = null;
  for (let tries = 0; tries < 40 && !dir; tries++) {
    const u = 2 * r() - 1, th = 2 * Math.PI * r(), s = Math.sqrt(1 - u * u);
    const d = [s * Math.cos(th), u, s * Math.sin(th)];
    if (d[0] < 0.12) d[0] = 0.12 + Math.abs(d[0]);
    const dn = norm(d);
    if (!isLand || isLand(dn)) dir = dn;
  }
  if (!dir) return null;
  return { id: `rf${k}`, k, day, dir, diameterM: 6 + r() * 8, ironKg: +(2 + r() * 8).toFixed(1), lumps: 3 + Math.floor(r() * 4) };
}
// The craters fallen by game day `day` (the newest `keep`): k from 0 upward.
export function cratersBy(seed, day, isLand, keep = GAME.RINGFALL_KEEP, cache = null) {
  const out = [];
  for (let k = 0; k < 10000; k++) {
    const c = cache && cache.has(k) ? cache.get(k) : craterOf(seed, k, isLand);
    if (cache && !cache.has(k)) cache.set(k, c);
    if (!c) continue;
    if (c.day > day) break;
    out.push(c);
  }
  return out.slice(-keep);
}
// A crater as a bowl: a subtracting sphere of radius rs, centred h above the
// ground, leaves a bowl `diameter` across and `depth` deep:
// rs = (r^2 + depth^2) / (2 depth), h = rs - depth. Simple craters are about
// one fifth as deep as they are wide (Melosh 1989, Impact Cratering).
export function craterBowl(diameterM, depthRatio = 0.2) {
  const r = diameterM / 2, depth = diameterM * depthRatio;
  const rs = (r * r + depth * depth) / (2 * depth);
  return { r, depth, rs, h: rs - depth };
}

// ---------------------------------------------------------------- the Heard host
// The host's road: from the waystation nearest its muster point towards the
// Nailhead. o: { startDay?, kmDay? }. Its place on game day `day`:
// { dir, km, onRoad (bool), arrived (bool) }.
export const HOST_MUSTER = { lat: 6, lon: -96 };   // where the Watched side meets the Far Side, west of the start
export function hostRoute(net, o = {}) {
  const target = net.index.get('nailhead');
  if (target === undefined) return null;
  const m = dirOf(o.lat ?? HOST_MUSTER.lat, o.lon ?? HOST_MUSTER.lon);
  let best = -1, bd = -2;
  for (let i = 0; i < net.nodes.length; i++) {
    if (net.nodes[i].kind !== 'waystation') continue;
    const c = dot(m, net.nodes[i].dir);
    if (c > bd) { bd = c; best = i; }
  }
  if (best < 0) return null;
  const path = shortestPath(net, best, target);
  return path ? { from: best, path } : null;
}
export function hostAt(net, route, day, o = {}) {
  if (!route) return null;
  const start = o.startDay ?? GAME.HOST_START_DAY, v = o.kmDay ?? HOST_KM_DAY;
  const km = Math.max(0, (day - start) * v);
  const at = pointAlong(net, route.path, Math.min(km, route.path.km));
  return { dir: at.dir.slice(), km: Math.min(km, route.path.km), onRoad: day >= start, arrived: km >= route.path.km, edge: at.edge };
}

// ---------------------------------------------------------------- bounties
// Kinds: 'clear' (a dungeon), 'hunt' (a marked beast at a place), 'cache' (a
// cache to recover), 'escort' (a pilgrim to a waystation or shrine), 'relic'
// (a lost relic's rumour at a landmark or dungeon).
export const BOUNTY_KINDS = ['clear', 'hunt', 'cache', 'escort', 'relic'];
const HUNT_BY_TIER = (t, far) => (far ? ['choir_stalker', 'mi_go'] : t <= 2 ? ['wolf'] : t <= 4 ? ['wolf', 'goblin', 'orc'] : t <= 6 ? ['orc', 'giant_spider', 'troll'] : ['troll', 'giant_spider', 'choir_stalker']);
// o: { settlement: { id, name, dir, faction?, tier }, near: atlas-like places
// [{ id, kind, name, dir, dungeonKind? }], day, seed, far? }
export function makeBounties(o) {
  const s = o.settlement;
  if (!s || !Array.isArray(s.dir)) return [];
  const period = Math.floor((o.day || 0) / GAME.BOARD_PERIOD_DAYS);
  const r = rng(hashStr(`${o.seed}|board|${s.id}|${period}`));
  const tier = Math.max(1, Math.min(10, s.tier || 1));
  const near = (o.near || []).filter((p) => p && p.id !== s.id && Array.isArray(p.dir) && arcKm(s.dir, p.dir) <= GAME.BOUNTY_RANGE_KM);
  const dungeons = near.filter((p) => p.kind === 'dungeon');
  const marks = near.filter((p) => ['landmark', 'shrine', 'dungeon', 'archive'].includes(p.kind));
  const goals = near.filter((p) => p.kind === 'waystation' || p.kind === 'shrine' || p.kind === 'village');
  const kinds = [['clear', dungeons.length ? 3 : 0], ['hunt', 3], ['cache', 2.4], ['escort', goals.length ? 1.8 : 0], ['relic', marks.length ? 1.4 : 0]];
  const out = [];
  const used = new Set();
  for (let k = 0; k < GAME.BOUNTIES_PER_BOARD; k++) {
    const kind = pickW(r, kinds.map(([v, w]) => [v, used.has(v) ? w * 0.25 : w]));
    if (!kind) break;
    used.add(kind);
    const id = `bty_${s.id}_${period}_${k}`.replace(/[^a-zA-Z0-9_]/g, '_');
    const b = { id, kind, board: s.id, boardName: s.name || null, faction: s.faction || 'folk', tier, period };
    const pickOf = (list) => list[Math.floor(r() * list.length)];
    // a spot 2-14 km from the board, in a random bearing
    const spot = () => {
      const km = 2 + r() * 12, th = r() * 2 * Math.PI;
      const up = s.dir, ref = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e = norm([ref[1] * up[2] - ref[2] * up[1], ref[2] * up[0] - ref[0] * up[2], ref[0] * up[1] - ref[1] * up[0]]);
      const n = [up[1] * e[2] - up[2] * e[1], up[2] * e[0] - up[0] * e[2], up[0] * e[1] - up[1] * e[0]];
      const a = km / R_KM, c = Math.cos(a), sn = Math.sin(a);
      return norm([up[0] * c + (e[0] * Math.cos(th) + n[0] * Math.sin(th)) * sn, up[1] * c + (e[1] * Math.cos(th) + n[1] * Math.sin(th)) * sn, up[2] * c + (e[2] * Math.cos(th) + n[2] * Math.sin(th)) * sn]);
    };
    if (kind === 'clear') { const p = pickOf(dungeons); b.place = { id: p.id, name: p.name, dir: p.dir, kind: p.kind }; b.dungeon = p.id; }
    else if (kind === 'hunt') { const list = HUNT_BY_TIER(tier, o.far); b.species = list[Math.floor(r() * list.length)]; b.place = { id: `${id}_lair`, name: null, dir: spot(), kind: 'lair' }; }
    else if (kind === 'cache') { b.place = { id: `${id}_cache`, name: null, dir: spot(), kind: 'cache' }; b.cacheKg = +(1 + r() * 2).toFixed(1); }
    else if (kind === 'escort') { const p = pickOf(goals); b.place = { id: p.id, name: p.name, dir: p.dir, kind: p.kind }; }
    else if (kind === 'relic') { const p = pickOf(marks); b.place = { id: p.id, name: p.name, dir: p.dir, kind: p.kind }; }
    b.km = arcKm(s.dir, b.place.dir);
    b.reward = { xp: Math.round(60 + 35 * tier + 4 * b.km), ilvl: Math.min(80, 8 + 3 * tier), standing: { [b.faction === 'heard' ? 'heard' : b.faction]: 4 + Math.round(tier / 3) } };
    if (kind === 'cache') b.reward.rations = 1;
    out.push(b);
  }
  return out;
}
// Words for bounties (English and French); {0} etc. are filled with names.
export const BOUNTY_TEXT = {
  title: {
    clear: { en: 'Clear {0}', fr: 'Nettoyer {0}' },
    hunt: { en: 'The beast near {0}', fr: 'La bête près de {0}' },
    cache: { en: 'A cache on the road from {0}', fr: 'Une cache sur la route de {0}' },
    escort: { en: 'A pilgrim for {0}', fr: 'Un pèlerin pour {0}' },
    relic: { en: 'The rumour of {0}', fr: 'La rumeur de {0}' },
  },
  summary: {
    clear: { en: 'The board at {0} offers a reward to whoever puts down what keeps {1}.', fr: 'Le tableau de {0} promet une récompense à qui abattra ce qui garde {1}.' },
    hunt: { en: 'There is {1} taking what it pleases near {0}. Its lair lies about {2} out.', fr: 'Il y a {1} qui se sert à sa guise près de {0}. Son repaire est à environ {2}.' },
    cache: { en: 'A Warden left a cache {2} from {0} and never came back for it. Bring back what is in it.', fr: 'Un Gardien a laissé une cache à {2} de {0} et n\'est jamais revenu. Rapportez ce qu\'elle contient.' },
    escort: { en: 'A pilgrim at {0} wants to reach {1} alive. The roads are not kind.', fr: 'Un pèlerin de {0} veut atteindre {1} vivant. Les routes ne sont pas tendres.' },
    relic: { en: 'Talk at {0} says something of the Founders lies at {1}. Go and see.', fr: 'On dit à {0} que quelque chose des Fondateurs repose à {1}. Allez voir.' },
  },
  obj: {
    clear: { en: 'Put down what keeps {0}', fr: 'Abattre ce qui garde {0}' },
    hunt: { en: 'Kill the marked {0}', fr: 'Tuer la bête marquée ({0})' },
    huntGo: { en: 'Find its lair', fr: 'Trouver son repaire' },
    cache: { en: 'Find the cache and open it (E)', fr: 'Trouver la cache et l\'ouvrir (E)' },
    escortMeet: { en: 'Meet the pilgrim at the board', fr: 'Retrouver le pèlerin au tableau' },
    escort: { en: 'Bring the pilgrim to {0}', fr: 'Conduire le pèlerin à {0}' },
    relic: { en: 'Search {0}', fr: 'Fouiller {0}' },
    back: { en: 'Go back to the board at {0}', fr: 'Retourner au tableau de {0}' },
  },
  stage: {
    go: { en: 'The board\'s task, set down in a Warden\'s hand.', fr: 'La tâche du tableau, de la main d\'un Gardien.' },
    back: { en: 'Done. The reward waits at the board.', fr: 'C\'est fait. La récompense attend au tableau.' },
  },
  log: {
    start: { en: 'You took a notice from the board at {0}.', fr: 'Vous avez pris un avis au tableau de {0}.' },
    done: { en: 'The board\'s reward is yours.', fr: 'La récompense du tableau est à vous.' },
    fail: { en: 'The task is lost.', fr: 'La tâche est perdue.' },
  },
  species: {
    wolf: { en: 'wolf', fr: 'loup' }, goblin: { en: 'goblin', fr: 'gobelin' }, orc: { en: 'orc', fr: 'orque' }, giant_spider: { en: 'giant spider', fr: 'araignée géante' },
    troll: { en: 'troll', fr: 'troll' }, choir_stalker: { en: 'Choir stalker', fr: 'traqueur du Chœur' }, mi_go: { en: 'Mi-Go', fr: 'Mi-Go' }, wight: { en: 'wight', fr: 'revenant' },
  },
  // the same with an article, inside a sentence
  speciesA: {
    wolf: { en: 'a wolf', fr: 'un loup' }, goblin: { en: 'a goblin', fr: 'un gobelin' }, orc: { en: 'an orc', fr: 'un orque' }, giant_spider: { en: 'a giant spider', fr: 'une araignée géante' },
    troll: { en: 'a troll', fr: 'un troll' }, choir_stalker: { en: 'a Choir stalker', fr: 'un traqueur du Chœur' }, mi_go: { en: 'a Mi-Go', fr: 'un Mi-Go' }, wight: { en: 'a wight', fr: 'un revenant' },
  },
  unnamed: { en: 'the marked place', fr: 'le lieu marqué' },
  board: { en: 'the board', fr: 'le tableau' },
};
const fmtT = (s, a) => String(s).replace(/\{(\d)\}/g, (m, i) => (a[+i] !== undefined ? String(a[+i]) : m));
const both = (e, a) => ({ en: fmtT(e.en, a), fr: fmtT(e.fr, a) });
const kmWords = (km) => ({ en: km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`, fr: km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km` });
// The quest a bounty becomes (QUESTS.md format), with its words. Places are
// `roads:<placeId>` (roads.js resolves them); the hunt's beast is the
// person `bounty:<id>` (spawned by roads.js); the cache's flag is
// `roads.cache.<id>`.
export function bountyQuest(b) {
  const T = BOUNTY_TEXT, k = (s) => `${b.id}.${s}`;
  const board = b.boardName || null;
  const boardW = board ? { en: board, fr: board } : T.board;
  const placeW = b.place.name ? { en: b.place.name, fr: b.place.name } : T.unnamed;
  const sp = b.species ? (T.species[b.species] || { en: b.species, fr: b.species }) : null;
  const text = {};
  const put = (key, en, fr) => { text[k(key)] = { en, fr }; };
  const titleArg = b.kind === 'hunt' || b.kind === 'cache' ? boardW : placeW;
  put('title', fmtT(T.title[b.kind].en, [titleArg.en]), fmtT(T.title[b.kind].fr, [titleArg.fr]));
  const dist = kmWords(b.km || 0);
  const spA = b.species ? (T.speciesA[b.species] || sp) : null;
  const sArgs = (L) => [boardW[L], b.kind === 'hunt' ? spA[L] : placeW[L], b.kind === 'hunt' || b.kind === 'cache' ? dist[L] : placeW[L]];
  put('summary', fmtT(T.summary[b.kind].en, sArgs('en')), fmtT(T.summary[b.kind].fr, sArgs('fr')));
  put('stage', T.stage.go.en, T.stage.go.fr);
  put('stageBack', T.stage.back.en, T.stage.back.fr);
  put('back', fmtT(T.obj.back.en, [boardW.en]), fmtT(T.obj.back.fr, [boardW.fr]));
  put('log.start', fmtT(T.log.start.en, [boardW.en]), fmtT(T.log.start.fr, [boardW.fr]));
  put('log.done', T.log.done.en, T.log.done.fr);
  put('log.fail', T.log.fail.en, T.log.fail.fr);
  const place = `roads:${b.place.id}`, boardPlace = `roads:${b.board}`;
  const objectives = [];
  let failIf;
  if (b.kind === 'clear') {
    put('o1', fmtT(T.obj.clear.en, [placeW.en]), fmtT(T.obj.clear.fr, [placeW.fr]));
    objectives.push({ id: 'boss', type: 'dungeon', ev: 'boss_killed', dungeon: b.dungeon, text: k('o1'), place });
  } else if (b.kind === 'hunt') {
    put('o0', T.obj.huntGo.en, T.obj.huntGo.fr);
    put('o1', fmtT(T.obj.hunt.en, [sp.en]), fmtT(T.obj.hunt.fr, [sp.fr]));
    objectives.push({ id: 'lair', type: 'go', place, r: 120, text: k('o0'), optional: true });
    objectives.push({ id: 'beast', type: 'kill', npc: `bounty:${b.id}`, text: k('o1'), place });
  } else if (b.kind === 'cache') {
    put('o1', T.obj.cache.en, T.obj.cache.fr);
    objectives.push({ id: 'cache', type: 'flag', flag: `roads.cache.${b.id}`, text: k('o1'), place });
  } else if (b.kind === 'escort') {
    put('o0', T.obj.escortMeet.en, T.obj.escortMeet.fr);
    put('o1', fmtT(T.obj.escort.en, [placeW.en]), fmtT(T.obj.escort.fr, [placeW.fr]));
    objectives.push({ id: 'meet', type: 'flag', flag: `roads.escort.${b.id}.met`, text: k('o0'), place: boardPlace });
    objectives.push({ id: 'arrive', type: 'flag', flag: `roads.escort.${b.id}.arrived`, text: k('o1'), place, when: { flag: `roads.escort.${b.id}.met` } });
    failIf = [{ npcDead: `bounty:${b.id}`, log: k('log.fail') }];
  } else {
    put('o1', fmtT(T.obj.relic.en, [placeW.en]), fmtT(T.obj.relic.fr, [placeW.fr]));
    objectives.push({ id: 'search', type: 'go', place, r: 60, text: k('o1') });
  }
  const rewards = [{ xp: b.reward.xp }, { gear: { ilvl: b.reward.ilvl } }, { standing: b.reward.standing }];
  if (b.reward.rations) rewards.push({ item: { id: 'trail ration', name: 'Trail ration', kind: 'food', kg: 0.5 * b.reward.rations } });
  const def = {
    id: b.id, kind: 'side', act: 0, bounty: true,
    title: k('title'), summary: k('summary'), start: 'go',
    stages: {
      go: { text: k('stage'), objectives, next: 'back' },
      back: { text: k('stageBack'), objectives: [{ id: 'board', type: 'go', place: boardPlace, r: 25, text: k('back') }], next: 'win' },
      win: { end: 'done' },
    },
    rewards,
  };
  if (failIf) def.failIf = failIf;
  return { def, text };
}

// ---------------------------------------------------------------- the save
// { v, lit: [id], walked: [edge id], seen: [crater id] (seen or heard of),
//   looted: { craterId: kg taken }, gameH (game hours since the first visit),
//   accepted: [bounty], doneBounties: [id], lastNode, journey (suspended) | null,
//   host: { startDay, kmDay } }
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
export class RoadsSave {
  constructor() { this.reset(); }
  reset() {
    this.lit = new Set(); this.walked = new Set(); this.seen = new Set(); this.looted = {};
    this.gameH = 0; this.accepted = []; this.doneBounties = new Set(); this.lastNode = null; this.journey = null;
    this.host = null; this.hostKnown = false; this.extraCraters = []; this.dirty = false;
    return this;
  }
  toJSON() {
    return {
      v: ROADS_VERSION, lit: [...this.lit], walked: [...this.walked], seen: [...this.seen], looted: this.looted,
      gameH: Math.round(this.gameH * 100) / 100, accepted: this.accepted, done: [...this.doneBounties].slice(-200),
      lastNode: this.lastNode, journey: this.journey, host: this.host, hostKnown: this.hostKnown, extra: this.extraCraters,
    };
  }
  fromJSON(o) {
    this.reset();
    if (!isObj(o) || o.v !== ROADS_VERSION) return this;
    const strs = (a, max = 4000) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.length < 120).slice(0, max) : []);
    for (const s of strs(o.lit)) this.lit.add(s);
    for (const s of strs(o.walked)) this.walked.add(s);
    for (const s of strs(o.seen)) this.seen.add(s);
    for (const s of strs(o.done)) this.doneBounties.add(s);
    if (isObj(o.looted)) for (const [k, v] of Object.entries(o.looted).slice(0, 400)) if (Number.isFinite(v) && v >= 0) this.looted[k] = v;
    this.gameH = Number.isFinite(o.gameH) && o.gameH >= 0 ? o.gameH : 0;
    if (Array.isArray(o.accepted)) this.accepted = o.accepted.filter((b) => isObj(b) && typeof b.id === 'string' && /^bty_[A-Za-z0-9_]+$/.test(b.id) && BOUNTY_KINDS.includes(b.kind) && typeof b.board === 'string' && isObj(b.place) && typeof b.place.id === 'string' && Array.isArray(b.place.dir) && b.place.dir.length === 3 && b.place.dir.every(Number.isFinite) && isObj(b.reward) && Number.isFinite(b.reward.xp) && Number.isFinite(b.reward.ilvl) && (b.kind !== 'hunt' || typeof b.species === 'string') && (b.kind !== 'clear' || typeof b.dungeon === 'string')).slice(-GAME.KEEP_BOUNTIES);
    this.lastNode = typeof o.lastNode === 'string' ? o.lastNode : null;
    if (isObj(o.journey) && typeof o.journey.from === 'string' && typeof o.journey.to === 'string' && Number.isFinite(o.journey.day)) this.journey = { from: o.journey.from, to: o.journey.to, day: o.journey.day, startH: Number.isFinite(o.journey.startH) ? o.journey.startH : 0, at: Array.isArray(o.journey.at) && o.journey.at.every(Number.isFinite) ? o.journey.at.slice(0, 3) : null };
    this.hostKnown = o.hostKnown === true;
    if (Array.isArray(o.extra)) this.extraCraters = o.extra.filter((c) => isObj(c) && typeof c.id === 'string' && Array.isArray(c.dir) && c.dir.length === 3 && c.dir.every(Number.isFinite) && Number.isFinite(c.diameterM) && Number.isFinite(c.ironKg)).slice(-8).map((c) => ({ id: c.id, k: -1, day: Number.isFinite(c.day) ? c.day : 0, dir: c.dir.slice(), diameterM: Math.min(20, Math.max(3, c.diameterM)), ironKg: Math.min(20, Math.max(0, c.ironKg)), lumps: Math.min(8, Math.max(1, Math.round(c.lumps || 3))) }));
    if (isObj(o.host)) this.host = { startDay: Number.isFinite(o.host.startDay) ? o.host.startDay : GAME.HOST_START_DAY, kmDay: Number.isFinite(o.host.kmDay) ? o.host.kmDay : HOST_KM_DAY };
    this.dirty = false;
    return this;
  }
  load(storage, fp) {
    this.reset();
    if (!storage || !fp) return this;
    try { this.fromJSON(JSON.parse(storage.getItem(saveKey(fp)) || 'null')); } catch { this.reset(); }
    return this;
  }
  save(storage, fp) {
    if (!storage || !fp) return false;
    try { storage.setItem(saveKey(fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
  get day() { return this.gameH / DAY_H; }
}
