// ROADS: the pure core of the Founder Roads (roadmath.js) and its words
// (roads.text.js): the graph over a stand-in atlas (every story place reachable
// from the start, the edge rules, causeways), paths and what a journey may use,
// the journey's days, food and danger, the day's events by region and tier,
// ringfall craters, the Heard host's march, bounties and the quests they become
// (validated and run in a QuestBook as a stand-in for window.__quests), the cache
// of the network and the save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  R_KM, GAME, ROAD_KM_DAY, CAUSEWAY_KM_DAY, HOST_KM_DAY, RATION_KCAL_KG, FULL_KCAL, EDGE_KINDS, EVENT_KINDS, BOUNTY_KINDS,
  dot, norm, arcKm, slerp, rng, hashStr, fallbackNodes, buildNetwork, networkBuilder, nodeList, netSignature, packNetwork, unpackNetwork,
  seaAlong, seaAlongSteps, shortestFrom, shortestPath, journeyEdgeOk, reachable, pointAlong, pandolfW, dayKcal, walkFatigueH, journeyPlan, dayForBody,
  eventChance, eventWeights, ambushSpecies, rollDay, daySeed, craterOf, cratersBy, craterBowl, hostRoute, hostAt, HOST_MUSTER,
  makeBounties, bountyQuest, BOUNTY_TEXT, RoadsSave, saveKey, ROADS_VERSION,
} from '../src/engine/roadmath.js';
import { STORY_PLACES, dirOf } from '../src/engine/storyplaces.js';
import { TEXT } from '../src/engine/roads.text.js';
import { QuestBook, validateQuests } from '../src/engine/questmath.js';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- a stand-in moon and atlas
// Land: a smooth pattern (~70 % land) and a sea strait ~70 km wide round latitude 17.5 N
// that no road may cross except on a causeway.
const isLand = (d) => {
  if (Math.abs(d[1] - 0.3) < 0.01) return false;
  return Math.sin(d[0] * 5 + 1) + Math.cos(d[2] * 4 + d[1] * 3) > -0.9;
};
const START = dirOf(28, -16);
// waystations: the start, then a jittered lattice kept on land (the atlas does it its own way)
function stubWaystations(spacingKm = 340, seed = 11) {
  const ways = [{ id: 'waystation_start', kind: 'waystation', name: 'The First Waystation', dir: START }];
  for (const n of fallbackNodes(seed, isLand, { spacingKm })) if (arcKm(n.dir, START) > spacingKm * 0.4) ways.push({ ...n, name: `Mark ${n.id}` });
  return ways;
}
const WAYS = stubWaystations();
const NET = buildNetwork({ waystations: WAYS, story: STORY_PLACES, isLand });
const iOf = (id) => NET.index.get(id);

// a small hand-made network for exact sums: a - b - c in a line, 90 km apart, c - d over 60 km with 30 km of water
function lineNet() {
  const offs = (u, km) => { const e = norm([-u[2], 0, u[0]]); return slerp(u, norm([u[0] + e[0], u[1] + e[1], u[2] + e[2]]), (km / R_KM) / Math.acos(dot(u, norm([u[0] + e[0], u[1] + e[1], u[2] + e[2]])))); };
  const a = dirOf(10, 20), b = offs(a, 90), c = offs(a, 180), dd = offs(a, 240);
  const nodes = [{ id: 'a', kind: 'waystation', dir: a }, { id: 'b', kind: 'waystation', dir: b }, { id: 'c', kind: 'waystation', dir: c }, { id: 'd', kind: 'waystation', dir: dd }];
  const net = buildNetwork({ waystations: nodes, story: [], isLand: () => true });
  // make c-d a causeway with 30 km of water, by hand
  const k = net.edges.findIndex((e) => (net.nodes[e.a].id === 'c' && net.nodes[e.b].id === 'd') || (net.nodes[e.a].id === 'd' && net.nodes[e.b].id === 'c'));
  net.edges[k].kind = 'causeway'; net.edges[k].seaKm = 30;
  return net;
}

// ---------------------------------------------------------------- the graph
test('roads: every story place and every waystation can be reached from the start', () => {
  assert.ok(NET.nodes.length > 300, `a moon of waystations (${NET.nodes.length})`);
  const sp = shortestFrom(NET, iOf('waystation_start'));
  for (const p of STORY_PLACES) {
    const i = iOf(p.id);
    assert.ok(i !== undefined, `${p.id} is a node`);
    assert.ok(Number.isFinite(sp.dist[i]), `${p.id} reachable`);
    // and along roads to the waystation its spur leaves from (journeys use no spurs)
    const spur = NET.edges.find((e) => e.kind === 'spur' && (e.a === i || e.b === i));
    const w = spur.a === i ? spur.b : spur.a;
    assert.ok(Number.isFinite(shortestFrom(NET, iOf('waystation_start'), (e) => e.kind !== 'spur').dist[w]), `${p.id}'s waystation reachable by road`);
  }
  for (let i = 0; i < NET.nodes.length; i++) assert.ok(Number.isFinite(sp.dist[i]), `${NET.nodes[i].id} reachable`);
  // the Nailhead is a long way: across most of the moon
  assert.ok(sp.dist[iOf('nailhead')] > 0.6 * Math.PI * R_KM, `the Nailhead ${sp.dist[iOf('nailhead')].toFixed(0)} km by road`);
});

test('roads: edge rules (near neighbours, off the sea, causeways, spurs)', () => {
  const byKind = Object.fromEntries(EDGE_KINDS.map((k) => [k, 0]));
  const deg = new Map();
  for (const e of NET.edges) {
    assert.ok(EDGE_KINDS.includes(e.kind), e.kind);
    byKind[e.kind]++;
    assert.notEqual(e.a, e.b);
    assert.ok(Math.abs(e.km - arcKm(NET.nodes[e.a].dir, NET.nodes[e.b].dir)) < 1e-6, 'km is the great circle');
    if (e.kind === 'road') {
      assert.ok(e.seaKm <= 0.5, `a road over land (${e.seaKm} km of water)`);
      assert.ok(e.km <= GAME.NEIGHBOUR_KM + 1e-9, `a road joins near neighbours (${e.km.toFixed(0)} km)`);
    }
    if (e.kind === 'causeway') assert.ok(e.seaKm > 0.5);
    if (e.kind !== 'spur') { for (const x of [e.a, e.b]) deg.set(x, (deg.get(x) || 0) + 1); }
    if (e.kind === 'spur') { assert.equal(NET.nodes[e.a].kind, 'story'); assert.equal(NET.nodes[e.b].kind, 'waystation'); }
  }
  assert.ok(byKind.road > 0.85 * (byKind.road + byKind.causeway), `mostly over land: ${JSON.stringify(byKind)}`);
  assert.ok(byKind.causeway >= 1, 'the strait is crossed by at least one causeway');
  assert.equal(byKind.spur, STORY_PLACES.length * GAME.STORY_SPURS, 'two spurs from each story place');
  // every waystation is on at least one road; none is a hub of dozens
  for (let i = 0; i < NET.nodes.length; i++) if (NET.nodes[i].kind === 'waystation') { assert.ok((deg.get(i) || 0) >= 1, NET.nodes[i].id); assert.ok(deg.get(i) <= 12, `${NET.nodes[i].id}: ${deg.get(i)} roads`); }
  // the relative-neighbourhood rule: no plain road a-b with a third waystation nearer to both
  const ways = NET.nodes.map((n, i) => i).filter((i) => NET.nodes[i].kind === 'waystation');
  let checked = 0;
  for (const e of NET.edges.filter((x) => x.kind === 'road').slice(0, 120)) {
    for (const k of ways) {
      if (k === e.a || k === e.b) continue;
      const da = arcKm(NET.nodes[k].dir, NET.nodes[e.a].dir), db = arcKm(NET.nodes[k].dir, NET.nodes[e.b].dir);
      if (da < e.km - 1e-6 && db < e.km - 1e-6) {
        // only the joining pass may add such a road (pieces apart): then both ends were in different pieces
        const sp = shortestFrom(NET, e.a, (x) => x !== e && x.kind !== 'spur');
        assert.ok(!Number.isFinite(sp.dist[e.b]) || sp.dist[e.b] > 2 * e.km, `road ${e.id} breaks the rule without need`);
      }
    }
    checked++;
  }
  assert.ok(checked > 50);
  // a road is never drawn over a long stretch of water: check the land along a few
  for (const e of NET.edges.filter((x) => x.kind === 'road').slice(0, 40)) assert.ok(seaAlong(NET.nodes[e.a].dir, NET.nodes[e.b].dir, isLand).runKm <= GAME.CAUSEWAY_KM);
});

test('roads: an island far out is still joined (one network)', () => {
  const ways = [
    { id: 'w0', dir: dirOf(0, 0) }, { id: 'w1', dir: dirOf(3, 0) }, { id: 'w2', dir: dirOf(0, 3) },
    { id: 'isle', dir: dirOf(-20, 40) },
  ];
  const net = buildNetwork({ waystations: ways, story: [], isLand: (d) => arcKm(d, dirOf(-20, 40)) < 30 || arcKm(d, dirOf(1, 1)) < 300 });
  const sp = shortestFrom(net, 0);
  for (let i = 0; i < net.nodes.length; i++) assert.ok(Number.isFinite(sp.dist[i]));
  assert.ok(net.edges.some((e) => e.kind === 'causeway' && (net.nodes[e.a].id === 'isle' || net.nodes[e.b].id === 'isle')));
});

test('roads: the generator yields and builds the same network; the cache packs and checks it', () => {
  const ways = stubWaystations(700, 5);
  const g = networkBuilder({ waystations: ways, story: STORY_PLACES, isLand });
  let n = 0, r = g.next();
  while (!r.done) { n++; r = g.next(); }
  assert.ok(n > 20, `yields ${n} times`);
  // the sliced land check gives the same answer as the whole one, a slice every 8 samples
  {
    const a = ways[0].dir, b = ways[1].dir, gs = seaAlongSteps(a, b, isLand);
    let k = 0, q = gs.next();
    while (!q.done) { k++; q = gs.next(); }
    assert.deepEqual(q.value, seaAlong(a, b, isLand));
    assert.ok(k >= Math.floor(Math.ceil(arcKm(a, b) / GAME.SAMPLE_KM) / 8), `land check sliced ${k} times`);
  }
  const net2 = buildNetwork({ waystations: ways, story: STORY_PLACES, isLand });
  assert.deepEqual(r.value.edges.map((e) => e.id), net2.edges.map((e) => e.id), 'deterministic');
  const nodes = nodeList(ways, STORY_PLACES), sig = netSignature(nodes);
  const packed = JSON.parse(JSON.stringify(packNetwork(net2, sig)));
  const back = unpackNetwork(packed, nodes, sig);
  assert.equal(back.edges.length, net2.edges.length);
  assert.deepEqual(back.edges.map((e) => [e.id, e.kind]), net2.edges.map((e) => [e.id, e.kind]));
  assert.equal(unpackNetwork(packed, nodes, sig + 'x'), null, 'another set of places: rebuilt');
  assert.equal(unpackNetwork({ ...packed, v: ROADS_VERSION + 1 }, nodes, sig), null, 'another version: rebuilt');
  assert.equal(unpackNetwork({ ...packed, e: [[0, 99999, 1, 0, 0]] }, nodes, sig), null, 'garbage: rebuilt');
  const moved = nodes.map((x, i) => (i === 3 ? { ...x, dir: dirOf(1, 2) } : x));
  assert.notEqual(netSignature(moved), sig, 'a moved place changes the signature');
});

// ---------------------------------------------------------------- paths and journeys
test('roads: a journey only uses roads between lit hearths, or roads walked', () => {
  const start = iOf('waystation_start');
  const nbs = NET.adj[start].map((k) => NET.edges[k]).filter((e) => e.kind !== 'spur').map((e) => (e.a === start ? e.b : e.a));
  assert.ok(nbs.length >= 2);
  const [n1, n2] = nbs, id1 = NET.nodes[n1].id, id2 = NET.nodes[n2].id;
  const lit = new Set(['waystation_start']), walked = new Set();
  assert.equal(reachable(NET, start, lit, walked).length, 0, 'nothing lit: nowhere to go');
  lit.add(id1);
  const r1 = reachable(NET, start, lit, walked);
  assert.deepEqual(r1.map((x) => x.id), [id1]);
  // a road walked on foot to a cold hearth: the journey may go back along it
  const e2 = NET.edges.find((e) => e.kind !== 'spur' && ((e.a === start && e.b === n2) || (e.b === start && e.a === n2)));
  walked.add(e2.id);
  assert.ok(reachable(NET, start, lit, walked).some((x) => x.id === id2), 'back along a road walked');
  assert.ok(!journeyEdgeOk(NET, lit, walked)({ ...e2, kind: 'spur' }), 'never on a spur');
  // paths: the shortest
  const p = shortestPath(NET, start, n1);
  assert.equal(p.nodes[0], start); assert.equal(p.nodes[p.nodes.length - 1], n1);
  // a point along a path lies on it
  const half = pointAlong(NET, p, p.km / 2);
  assert.ok(Math.abs(arcKm(NET.nodes[start].dir, half.dir) - p.km / 2) < 1 || p.edges.length > 1);
});

test('roads: a journey\'s days, food and danger (Naismith pace, Pandolf energy)', () => {
  const net = lineNet();
  const a = net.index.get('a'), c = net.index.get('c'), d = net.index.get('d');
  const p = shortestPath(net, a, c);
  assert.ok(Math.abs(p.km - 180) < 0.5, `180 km (${p.km})`);
  const plan = journeyPlan(net, p, { packKg: 10, regionAt: () => ({ tier: 3 }) });
  assert.ok(Math.abs(plan.days - 180 / ROAD_KM_DAY) < 0.05, `six days at ${ROAD_KM_DAY} km a day`);
  assert.equal(plan.nDays, 6);
  assert.equal(plan.dangerMax, 3);
  // a day's food: ~3,000-4,000 kcal at g = 7.8 (a soldier's ration is 3,600-4,000 kcal on Earth)
  const kDay = plan.kcal / plan.nDays;
  assert.ok(kDay > 2800 && kDay < 4300, `${kDay.toFixed(0)} kcal a day`);
  assert.ok(Math.abs(plan.rationKg - plan.kcal / RATION_KCAL_KG) < 1e-9);
  assert.ok(Math.abs(plan.foodPts - (plan.kcal / FULL_KCAL) * 100) < 1e-9);
  // over the causeway: slower going
  const pc = shortestPath(net, c, d), planC = journeyPlan(net, pc, {});
  assert.ok(Math.abs(planC.days - (30 / ROAD_KM_DAY + 30 / CAUSEWAY_KM_DAY)) < 0.02, `causeway days ${planC.days}`);
  assert.equal(planC.causewayKm, 30);
  // the energy: more load, more food; lower gravity, less; resting costs something
  assert.ok(dayKcal(30, 6) > dayKcal(0, 6));
  assert.ok(dayKcal(10, 6, 1.1, 1) > dayKcal(10, 6, 1.1, 7.8 / 9.81));
  assert.ok(dayKcal(0, 0) > 1800 && dayKcal(0, 0) < 2800, `a day in camp ${dayKcal(0, 0).toFixed(0)} kcal`);
  // Pandolf at 0 m/s, no load: standing, 1.5 W per kg
  assert.ok(Math.abs(pandolfW(0, 0) - 1.5 * 75) < 1e-9);
  assert.ok(walkFatigueH(20) > walkFatigueH(0));
  // the danger is the worst day's region
  const planD = journeyPlan(net, p, { regionAt: (dir, day) => ({ tier: day === 4 ? 8 : 2 }) });
  assert.equal(planD.dangerMax, 8);
});

test('roads: a day on the road eats from the pack and stops at the warnings', () => {
  const kcal = dayKcal(10, 6);
  // plenty of food: eaten, food stays up, nothing hungry
  const foods = [{ id: 'trail ration', kg: 3, kcalPerKg: 3600, portion: 0.5 }, { id: 'berries', kg: 1, kcalPerKg: 500, portion: 0.2 }];
  const r = dayForBody({ food: 60, fatigue: 0 }, foods, kcal, 6, 10);
  assert.ok(r.eaten.length >= 1 && r.eaten[0].id === 'trail ration', 'the richest food first');
  assert.ok(r.food >= 60 && !r.hungry);
  assert.ok(r.fatigue > 0 && r.fatigue <= GAME.FATIGUE_CEIL);
  // nothing to eat, many days: food drops to the floor and no further
  let st = { food: 50, fatigue: 0 };
  for (let i = 0; i < 10; i++) st = dayForBody(st, [], kcal, 6, 40);
  assert.equal(st.food, GAME.FOOD_FLOOR);
  assert.ok(st.hungry);
  assert.ok(dayForBody({ food: 50, fatigue: 0 }, [], kcal, 30, 200).fatigue <= GAME.FATIGUE_CEIL, 'never past the tired warning');
  // the floor sits above "starving" and at or below "hungry" (bodymath.js WARNINGS: 8 and 25)
  assert.ok(GAME.FOOD_FLOOR > 8 && GAME.FOOD_FLOOR < 25);
  assert.ok(GAME.FATIGUE_CEIL < 85);
});

// ---------------------------------------------------------------- the day's events
test('roads: event tables by region and tier', () => {
  const low = { tier: 1, watched: 1, wink: 0.4 }, high = { tier: 9, watched: 1, wink: 0.4 };
  assert.ok(eventChance(high) > eventChance(low));
  assert.ok(eventChance({ tier: 10, hostKm: 10 }) <= GAME.EVENT_MAX);
  assert.ok(eventChance({ tier: 3, hostKm: 50 }) > eventChance({ tier: 3 }), 'the host near: more happens');
  const w = (reg) => Object.fromEntries(eventWeights(reg));
  for (const k of EVENT_KINDS) assert.ok(k in w(low), k);
  assert.ok(w(high).ambush_beasts > w(low).ambush_beasts);
  assert.ok(w(high).merchant < w(low).merchant, 'few carters in deadly lands');
  assert.equal(w({ tier: 3, watched: 0 }).ringfall, 0, 'no ringfall on the Far Side');
  assert.equal(w({ tier: 3, watched: 0, wink: 0 }).wink, 0, 'no Wink where Ithrax is not in the sky');
  assert.ok(w({ tier: 3, hostKm: 20 }).procession > 5 * w({ tier: 3 }).procession, 'processions where the host passes');
  assert.ok(w({ tier: 3, hostKm: 20 }).ambush_heard > 3 * w({ tier: 3 }).ambush_heard);
  // counts over many days
  const count = (reg, n = 4000) => {
    const r = rng(77), c = Object.fromEntries(EVENT_KINDS.map((k) => [k, 0]));
    let any = 0;
    for (let i = 0; i < n; i++) { const ev = rollDay(reg, r); if (ev) { any++; c[ev.kind]++; } }
    return { any: any / n, c };
  };
  const cl = count(low), ch = count(high);
  assert.ok(Math.abs(cl.any - eventChance(low)) < 0.03, `tier 1: ${cl.any}`);
  assert.ok(ch.any > cl.any + 0.15, `tier 9: ${ch.any}`);
  assert.ok(ch.c.ambush_beasts / ch.any > cl.c.ambush_beasts / cl.any);
  // what an event carries
  const r = rng(3);
  for (let i = 0; i < 400; i++) {
    const ev = rollDay({ tier: 6, watched: 0.8, hostKm: 60 }, r);
    if (!ev) continue;
    assert.ok(EVENT_KINDS.includes(ev.kind));
    assert.equal(ev.drops, ev.kind === 'ambush_beasts' || ev.kind === 'ambush_heard' || ev.kind === 'ringfall');
    if (ev.kind.startsWith('ambush')) { assert.ok(typeof ev.species === 'string'); assert.ok(ev.count >= 1 && ev.count <= 5); }
  }
  // beasts by side and tier
  const sp = (reg) => { const r2 = rng(9), s = new Set(); for (let i = 0; i < 300; i++) s.add(ambushSpecies(reg, r2)); return s; };
  const far = sp({ tier: 8, far: true });
  assert.ok([...far].every((x) => ['choir_stalker', 'mi_go', 'star_spawn', 'shoggoth'].includes(x)), [...far].join());
  assert.ok(!sp({ tier: 1 }).has('troll'), 'no trolls by the first waystations');
  // the same journey on the same day rolls the same
  assert.equal(daySeed(5, 'a', 'b', 30, 2), daySeed(5, 'a', 'b', 30, 2));
  assert.notEqual(daySeed(5, 'a', 'b', 30, 2), daySeed(5, 'a', 'b', 30, 3));
});

// ---------------------------------------------------------------- world events
test('roads: ringfall craters fall every few days on the Watched side', () => {
  const seed = 1234;
  let last = 0;
  for (let k = 0; k < 30; k++) {
    const c = craterOf(seed, k, isLand);
    if (!c) continue;
    assert.deepEqual(craterOf(seed, k, isLand), c, 'deterministic');
    assert.ok(c.dir[0] > 0.1, 'the Watched side (+X, under Ithrax)');
    assert.ok(isLand(c.dir));
    assert.ok(c.day > last);
    const gap = c.day - last;
    if (k > 0) assert.ok(gap >= GAME.RINGFALL_GAP_DAYS[0] - 1e-9 && gap <= GAME.RINGFALL_GAP_DAYS[1] + 1e-9, `gap ${gap}`);
    last = c.day;
    assert.ok(c.diameterM >= 6 && c.diameterM <= 14 && c.ironKg >= 2 && c.ironKg <= 10 && c.lumps >= 3);
  }
  const by20 = cratersBy(seed, 20, isLand);
  assert.ok(by20.length >= 3 && by20.length <= 10, `${by20.length} by day 20`);
  assert.ok(by20.every((c) => c.day <= 20));
  assert.ok(cratersBy(seed, 400, isLand).length <= GAME.RINGFALL_KEEP, 'the oldest are forgotten');
  const cache = new Map();
  assert.deepEqual(cratersBy(seed, 50, isLand, 14, cache).map((c) => c.id), cratersBy(seed, 50, isLand).map((c) => c.id));
  assert.ok(cache.size > 0);
  // the bowl: a sphere through the rim, a fifth as deep as wide
  const b = craterBowl(10);
  assert.ok(Math.abs(b.depth - 2) < 1e-9);
  assert.ok(Math.abs(Math.hypot(b.r, b.h) - b.rs) < 1e-9, 'the sphere passes through the rim');
  assert.ok(Math.abs(b.rs - b.h - b.depth) < 1e-9);
});

test('roads: the Heard host marches along the roads to the Nailhead', () => {
  const route = hostRoute(NET);
  assert.ok(route, 'a route');
  const nail = iOf('nailhead');
  assert.equal(route.path.nodes[route.path.nodes.length - 1], nail);
  const muster = dirOf(HOST_MUSTER.lat, HOST_MUSTER.lon);
  assert.ok(arcKm(NET.nodes[route.from].dir, muster) < 900, 'it musters where the sides meet');
  const before = hostAt(NET, route, GAME.HOST_START_DAY - 1);
  assert.equal(before.onRoad, false); assert.equal(before.km, 0);
  const d10 = hostAt(NET, route, GAME.HOST_START_DAY + 10);
  assert.ok(Math.abs(d10.km - 10 * HOST_KM_DAY) < 1e-9);
  assert.ok(d10.onRoad && !d10.arrived);
  const end = hostAt(NET, route, GAME.HOST_START_DAY + route.path.km / HOST_KM_DAY + 1);
  assert.ok(end.arrived);
  assert.ok(arcKm(end.dir, NET.nodes[nail].dir) < 1e-6);
  // its march is slower than a walker's (Engels: ~19 km a day for Alexander's army)
  assert.ok(HOST_KM_DAY < ROAD_KM_DAY && HOST_KM_DAY < 19);
  assert.equal(hostRoute({ ...NET, index: new Map() }), null, 'no Nailhead, no march');
});

// ---------------------------------------------------------------- bounties
const village = { id: 'vil_a', name: 'Harrowdale', dir: START, faction: 'folk', tier: 3 };
const near = [
  { id: 'dg_low', kind: 'dungeon', name: 'The Low Barrow', dir: slerp(START, dirOf(28, -15), 0.3), dungeonKind: 'barrow' },
  { id: 'lm_spire', kind: 'landmark', name: 'The Leaning Spire', dir: slerp(START, dirOf(29, -16), 0.4) },
  { id: 'ws_n', kind: 'waystation', name: 'Coldmark', dir: slerp(START, dirOf(29, -16), 0.9) },
  { id: 'far_dg', kind: 'dungeon', name: 'Too Far', dir: dirOf(-10, 60) },
];
test('roads: bounties are made per board from what is near, and change every few days', () => {
  const a = makeBounties({ settlement: village, near, day: 1, seed: 9 });
  assert.equal(a.length, GAME.BOUNTIES_PER_BOARD);
  assert.deepEqual(makeBounties({ settlement: village, near, day: 2, seed: 9 }), a, 'the same within a period');
  const later = makeBounties({ settlement: village, near, day: 1 + GAME.BOARD_PERIOD_DAYS, seed: 9 });
  assert.notDeepEqual(later.map((b) => b.id), a.map((b) => b.id), 'new notices next period');
  const kinds = new Set();
  for (let day = 0; day < 200; day += GAME.BOARD_PERIOD_DAYS) {
    for (const b of makeBounties({ settlement: village, near, day, seed: 9 })) {
      kinds.add(b.kind);
      assert.ok(BOUNTY_KINDS.includes(b.kind));
      assert.match(b.id, /^bty_[A-Za-z0-9_]+$/);
      assert.ok(b.km <= GAME.BOUNTY_RANGE_KM + 1e-9, 'a place near the board');
      assert.notEqual(b.place.id, 'far_dg');
      assert.ok(b.reward.xp > 0 && b.reward.ilvl > 0 && b.reward.standing.folk > 0);
      if (b.kind === 'clear') assert.equal(b.place.kind, 'dungeon');
      if (b.kind === 'hunt') assert.ok(typeof b.species === 'string');
      if (b.kind === 'relic') assert.ok(['landmark', 'shrine', 'dungeon', 'archive'].includes(b.place.kind));
    }
  }
  assert.deepEqual([...kinds].sort(), [...BOUNTY_KINDS].sort(), 'every kind turns up');
  // a lonely board: no dungeon to clear, no relic, no escort
  const lone = makeBounties({ settlement: village, near: [], day: 0, seed: 1 });
  assert.ok(lone.every((b) => b.kind === 'hunt' || b.kind === 'cache'));
  // higher tier, better reward
  const hi = makeBounties({ settlement: { ...village, tier: 8 }, near, day: 1, seed: 9 });
  assert.ok(hi[0].reward.ilvl > a[0].reward.ilvl);
});

test('roads: an accepted bounty is a quest (QUESTS.md format) that runs to its end', () => {
  // every kind, valid, with every word in both languages
  const all = [];
  for (let day = 0; day < 200 && new Set(all.map((b) => b.kind)).size < BOUNTY_KINDS.length; day += GAME.BOARD_PERIOD_DAYS) all.push(...makeBounties({ settlement: village, near, day, seed: 9 }));
  const defs = {}, text = {};
  for (const b of all) { const q = bountyQuest(b); defs[b.id] = q.def; Object.assign(text, q.text); }
  assert.deepEqual(validateQuests(defs), []);
  const keysOf = (d) => {
    const ks = [d.title, d.summary];
    for (const s of Object.values(d.stages)) { if (s.text) ks.push(s.text); for (const o of s.objectives || []) ks.push(o.text); }
    for (const f of d.failIf || []) if (f.log) ks.push(f.log);
    return ks;
  };
  for (const d of Object.values(defs)) {
    assert.equal(d.bounty, true);
    for (const k of keysOf(d)) { assert.ok(text[k] && text[k].en && text[k].fr, `${k} in both languages`); assert.doesNotMatch(text[k].en + text[k].fr, /\{\d\}/, `${k} filled`); }
    for (const k of ['log.start', 'log.done']) assert.ok(text[`${d.id}.${k}`]);
    for (const o of Object.values(d.stages).flatMap((s) => s.objectives || [])) if (o.place) assert.match(o.place, /^roads:/);
  }
  // a stand-in for window.__quests.registerQuest (quests.js QUESTS hook) over a QuestBook
  const QUESTS = { written: { id: 'written', title: 'x', start: 's', stages: { s: { end: 'done' } } } };
  const registerQuest = (def) => { if (!def || !def.stages || (QUESTS[def.id] && !QUESTS[def.id].bounty)) return false; QUESTS[def.id] = def; return true; };
  assert.equal(registerQuest({ ...defs[all[0].id], id: 'written' }), false, 'never over a written quest');
  const book = new QuestBook(QUESTS);
  const dist = new Map();
  book.ctx = { distTo: (p) => (dist.has(p) ? dist.get(p) : Infinity) };
  // the cache: open it (the flag), then back to the board
  const cache = all.find((b) => b.kind === 'cache');
  assert.ok(registerQuest(defs[cache.id]));
  book.start(cache.id);
  book.tick(book.ctx);
  assert.equal(book.stage(cache.id), 'go');
  book.flag(`roads.cache.${cache.id}`); book.tick(book.ctx);
  assert.equal(book.stage(cache.id), 'back');
  dist.set(`roads:${cache.board}`, 10); book.tick(book.ctx);
  assert.equal(book.state(cache.id), 'done');
  dist.delete(`roads:${cache.board}`);             // walk away from the board again
  // the hunt: the marked beast's kill (quests.js fires { type: 'kill', npc: a.questNpc })
  const hunt = all.find((b) => b.kind === 'hunt');
  registerQuest(defs[hunt.id]); book.start(hunt.id);
  book.event({ type: 'kill', species: hunt.species, npc: 'someone_else' });
  assert.equal(book.stage(hunt.id), 'go');
  book.event({ type: 'kill', species: hunt.species, npc: `bounty:${hunt.id}` });
  assert.equal(book.stage(hunt.id), 'back', 'the lair is optional; the kill is not');
  // the clear: the dungeon's boss (quests.js fires { type: 'dungeon', ev, id })
  const clear = all.find((b) => b.kind === 'clear');
  registerQuest(defs[clear.id]); book.start(clear.id);
  book.event({ type: 'dungeon', ev: 'boss_killed', id: clear.dungeon });
  assert.equal(book.stage(clear.id), 'back');
  // the escort: met, then arrived; the pilgrim's death fails it
  const esc = all.find((b) => b.kind === 'escort');
  registerQuest(defs[esc.id]); book.start(esc.id);
  book.flag(`roads.escort.${esc.id}.arrived`); book.tick(book.ctx);
  assert.equal(book.stage(esc.id), 'go', 'arriving before meeting does not count');
  book.flag(`roads.escort.${esc.id}.met`); book.tick(book.ctx);
  assert.equal(book.stage(esc.id), 'back');
  const esc2 = { ...esc, id: `${esc.id}_b` };
  const q2 = bountyQuest(esc2); registerQuest(q2.def); book.start(esc2.id);
  book.npcDied(`bounty:${esc2.id}`);
  assert.equal(book.state(esc2.id), 'failed');
  // the relic: go there
  const relic = all.find((b) => b.kind === 'relic');
  registerQuest(defs[relic.id]); book.start(relic.id);
  dist.set(`roads:${relic.place.id}`, 20); book.tick(book.ctx);
  assert.equal(book.stage(relic.id), 'back');
  // rewards name real effects (QUESTS.md)
  for (const d of Object.values(defs)) for (const r of d.rewards) assert.ok(r.xp || r.gear || r.standing || r.item, JSON.stringify(r));
});

// ---------------------------------------------------------------- the save
function memStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; }
test('roads: the save per planet (lit hearths, roads walked, craters, bounties, a journey left mid-way)', () => {
  const st = memStorage();
  const s = new RoadsSave();
  s.lit.add('waystation_start'); s.lit.add('ws_3'); s.walked.add('a~b'); s.seen.add('rf2'); s.looted.rf2 = 1.5;
  s.gameH = 123.456; s.lastNode = 'ws_3'; s.hostKnown = true;
  const b = makeBounties({ settlement: village, near, day: 1, seed: 9 })[0];
  s.accepted.push(b); s.doneBounties.add('bty_old_0_0');
  s.journey = { from: 'waystation_start', to: 'ws_3', day: 2, startH: 100, at: [1, 0, 0] };
  s.extraCraters.push({ id: 'rfj1', k: -1, day: 4, dir: [0.9, 0.1, 0.1], diameterM: 9, ironKg: 5, lumps: 4 });
  s.host = { startDay: 3, kmDay: 12 };
  assert.ok(s.save(st, 'planetA'));
  assert.ok(st.m.has(saveKey('planetA')));
  const t = new RoadsSave().load(st, 'planetA');
  assert.deepEqual([...t.lit].sort(), ['waystation_start', 'ws_3']);
  assert.ok(t.walked.has('a~b') && t.seen.has('rf2') && t.looted.rf2 === 1.5);
  assert.ok(Math.abs(t.gameH - 123.46) < 1e-9 && Math.abs(t.day - 123.46 / 24) < 1e-9);
  assert.equal(t.accepted.length, 1); assert.equal(t.accepted[0].id, b.id);
  assert.ok(t.doneBounties.has('bty_old_0_0'));
  assert.deepEqual(t.journey, s.journey);
  assert.equal(t.extraCraters[0].id, 'rfj1');
  assert.deepEqual(t.host, { startDay: 3, kmDay: 12 });
  assert.equal(t.hostKnown, true);
  // another planet is its own
  assert.equal(new RoadsSave().load(st, 'planetB').lit.size, 0);
  // garbage and other versions load as nothing, never throw
  st.setItem(saveKey('bad'), '{not json');
  assert.equal(new RoadsSave().load(st, 'bad').lit.size, 0);
  st.setItem(saveKey('old'), JSON.stringify({ v: ROADS_VERSION + 1, lit: ['x'] }));
  assert.equal(new RoadsSave().load(st, 'old').lit.size, 0);
  st.setItem(saveKey('evil'), JSON.stringify({ v: ROADS_VERSION, lit: [5, 'ok', 'x'.repeat(500)], gameH: -4, looted: { a: -1, b: 2 }, accepted: [{ id: '<img>', kind: 'hunt' }, { id: 'bty_x', kind: 'nope' }], journey: { from: 1 }, extra: [{ id: 'e', dir: [1, 0, 0], diameterM: 900, ironKg: 999, lumps: 50 }] }));
  const e = new RoadsSave().load(st, 'evil');
  assert.deepEqual([...e.lit], ['ok']);
  assert.equal(e.gameH, 0);
  assert.deepEqual(e.looted, { b: 2 });
  assert.equal(e.accepted.length, 0);
  assert.equal(e.journey, null);
  assert.ok(e.extraCraters[0].diameterM <= 20 && e.extraCraters[0].ironKg <= 20 && e.extraCraters[0].lumps <= 8, 'clamped');
  // no storage: no harm
  assert.equal(new RoadsSave().save(null, 'x'), false);
});

// ---------------------------------------------------------------- the words
test('roads: every word in English and French, with the same blanks; every key roads.js asks for exists', () => {
  const blanks = (s) => (String(s).match(/\{\d\}/g) || []).sort().join();
  for (const [k, v] of Object.entries(TEXT)) {
    assert.ok(v.en && v.fr, `${k}: both languages`);
    assert.equal(blanks(v.en), blanks(v.fr), `${k}: the same blanks`);
  }
  const walk = (o, path) => {
    if (o && typeof o === 'object' && 'en' in o) { assert.ok(o.fr, `${path}: French`); assert.equal(blanks(o.en), blanks(o.fr), path); return; }
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
  };
  walk(BOUNTY_TEXT, 'BOUNTY_TEXT');
  // the keys in roads.js
  const src = readFileSync(join(HERE, '../src/engine/roads.js'), 'utf8');
  const keys = new Set([...src.matchAll(/tx\('([^']+)'/g)].map((m) => m[1]));
  for (const k of keys) assert.ok(TEXT[k], `roads.js asks for '${k}'`);
  for (const k of EVENT_KINDS) { assert.ok(TEXT[`ev.${k}.t`] && TEXT[`ev.${k}.x`], k); }
  for (const s of ['wolf', 'goblin', 'orc', 'giant_spider', 'troll', 'wight', 'choir_stalker', 'mi_go', 'star_spawn', 'shoggoth', 'heard_cantor']) assert.ok(TEXT[`sp.${s}`] && TEXT[`sp1.${s}`], s);
  for (const b of ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']) assert.ok(TEXT[`bearing.${b}`]);
  for (let i = 0; i < 4; i++) assert.ok(TEXT[`danger.${i}`]);
});
