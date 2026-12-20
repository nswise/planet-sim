// MODULAR BUILDING: sockets, snapping maths, support rules, costs, shelter,
// upgrading and the save sidecar (src/engine/modular.js; pieces in modularpieces.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAY, STOREY, FH, TIERS, TIER, PIECES, PIECE_ORDER, nextTier, prefabId, parsePrefab, specOfPrefab,
  tangentFrame, turnFrame, toLocal, toWorld, worldSockets, joins, ModGraph, findSnap, checkPlacement,
  roomShelter, upgradePay, upgradeDelta, encodeSidecar, decodeSidecar, sidecarKey, transfer,
} from '../src/engine/modular.js';
import { prefabCost, pay, refund, planPayment, DENSITY } from '../src/engine/buildcost.js';
import { PIECE_VOLUMES } from '../src/engine/buildcost.table.js';
import { Pack } from '../src/engine/pack.js';

const R = 3390000;
const D = (() => { const v = [0.31, 0.79, 0.53], l = Math.hypot(...v); return v.map((x) => x / l); })();
const BASE = { x: D[0] * R, y: D[1] * R, z: D[2] * R };
const close = (a, b, eps = 1e-4) => Math.abs(a - b) < eps;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);

// a little world: items as worldobjects.js keeps them (pos, yaw, prefab, frame)
function world() {
  const items = [];
  let nextId = 1;
  const g = new ModGraph();
  const hang = new Set();
  const W = {
    items, g,
    add(prefab, pos, yaw = 0, o = {}) {
      const it = { id: nextId++, prefab, pos: { ...pos }, yaw, frame: tangentFrame(pos, yaw) };
      items.push(it);
      if (o.hanging) hang.add(it.id);
      g.rebuild(items, (id) => !hang.has(id));
      return it;
    },
    remove(id) { const i = items.findIndex((x) => x.id === id); items.splice(i, 1); g.rebuild(items, (id2) => !hang.has(id2)); },
    // place what findSnap offers near a local aim point of item `on`
    snap(type, tier, on, local, userYaw = on.yaw) {
      const w = toWorld(on.pos, on.frame, ...local);
      return findSnap(type, tier, { x: w[0], y: w[1], z: w[2] }, userYaw, g);
    },
    put(type, tier, on, local, userYaw, o) {
      const s = W.snap(type, tier, on, local, userYaw);
      assert.ok(s, `${type} found nowhere to snap`);
      return W.add(prefabId(type, tier), s.pos, s.yaw, o);
    },
    loc(of, it) { return toLocal(of.pos, of.frame, it.pos.x, it.pos.y, it.pos.z); },
    s(it) { return g.nodes.get(it.id).s; },
  };
  return W;
}

// ---------- the pieces ----------
test('every piece in every tier has an id, sockets and a measured cost', () => {
  assert.equal(TIERS.length, 5);
  assert.deepEqual(TIERS.map((t) => t.id), ['wattle', 'timber', 'ironbound', 'stone', 'founder']);
  assert.equal(nextTier('timber'), 'ironbound'); assert.equal(nextTier('founder'), null);
  for (const type of PIECE_ORDER) {
    assert.ok(PIECES[type].sockets.length > 0, type);
    for (const t of TIERS) {
      const id = prefabId(type, t.id);
      assert.deepEqual(parsePrefab(id), { type, tier: t.id });
      assert.ok(PIECE_VOLUMES[id], `${id} is not in the measured table (run node tools/measure-prefabs.mjs)`);
      const c = prefabCost({ id });
      assert.ok(total(c) > 0, `${id} costs nothing`);
      for (const [m, kg] of Object.entries(c)) assert.ok(DENSITY[m] && Number.isFinite(kg) && kg >= 0, `${id}: ${m}`);
    }
  }
  assert.equal(parsePrefab('stone_wall'), null);
  assert.deepEqual(specOfPrefab('stone_foundation'), { type: 'foundation', tier: 'stone', legacy: true });
  // the brief's pieces are all there
  for (const p of ['foundation', 'foundation_tri', 'floor', 'wall', 'half_wall', 'doorway', 'window', 'door', 'shutters', 'pillar', 'beam', 'stairs', 'ramp', 'roof_slope', 'roof_corner', 'roof_ridge', 'gable_peak', 'fence', 'gate', 'palisade']) assert.ok(PIECES[p], p);
});

test('costs follow the tiers: real masses for real walls', () => {
  const kg = (type, tier) => total(prefabCost({ id: prefabId(type, tier) }));
  // a 4 x 3 m ashlar wall 0.45 m thick is ~5.4 m3 of masonry: ~14 t
  assert.ok(kg('wall', 'stone') > 12000 && kg('wall', 'stone') < 17000, `stone wall ${kg('wall', 'stone')}`);
  // a boarded timber wall bay is under a tonne of timber
  const tw = prefabCost({ id: prefabId('wall', 'timber') });
  assert.ok(tw.timber > 400 && tw.timber < 1200 && !tw.stone);
  // wattle and daub is mostly daub (earth)
  const ww = prefabCost({ id: prefabId('wall', 'wattle') });
  assert.ok(ww.earth > ww.timber);
  // iron-bound costs iron, a little; the Founder tier costs gloamstone (crystal) and dark stone
  const iw = prefabCost({ id: prefabId('wall', 'ironbound') });
  assert.ok(iw.iron > 5 && iw.iron < 60, `iron ${iw.iron}`);
  const fw = prefabCost({ id: prefabId('wall', 'founder') });
  assert.ok(fw.crystal > 0 && fw.crystal < 20 && fw.blackstone > 10000);
  // slate roofs are 25-50 kg/m2 of slate: a 4 x 5.4 m panel ~0.5-1.1 t
  const rs = prefabCost({ id: prefabId('roof_slope', 'stone') });
  assert.ok(rs.slate > 500 && rs.slate < 1300, `slate ${rs.slate}`);
});

// ---------- frames ----------
test('frames: orthonormal, turning matches a new yaw, local and world round-trip', () => {
  const F = tangentFrame(BASE, 0.7);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const v of [F.r, F.u, F.f]) assert.ok(close(dot(v, v), 1, 1e-9));
  assert.ok(close(dot(F.r, F.u), 0, 1e-9) && close(dot(F.r, F.f), 0, 1e-9) && close(dot(F.u, F.f), 0, 1e-9));
  const G = turnFrame(F, 0.9), H = tangentFrame(BASE, 1.6);
  for (const k of ['r', 'u', 'f']) for (let i = 0; i < 3; i++) assert.ok(close(G[k][i], H[k][i], 1e-9));
  const w = toWorld(BASE, F, 1.5, -2, 3), l = toLocal(BASE, F, ...w);
  assert.ok(close(l[0], 1.5) && close(l[1], -2) && close(l[2], 3));
});

// ---------- snapping ----------
test('snap: walls stand on foundation edges, foundations line up, triangles meet squares', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0.3);
  // a wall aimed near the +x edge sits on it, centred, turned along it
  const s = W.snap('wall', 'timber', f0, [1.7, FH, 0.4]);
  assert.ok(s);
  const l = toLocal(f0.pos, f0.frame, s.pos.x, s.pos.y, s.pos.z);
  assert.ok(close(l[0], 2) && close(l[1], FH) && close(l[2], 0), `wall at ${l}`);
  assert.ok(close(Math.abs(wrap(s.yaw - f0.yaw)), Math.PI / 2, 1e-6));
  // a second foundation beside the first
  const f1 = W.put('foundation', 'timber', f0, [4.3, 0, -0.5]);
  const l1 = W.loc(f0, f1);
  assert.ok(close(l1[0], BAY) && close(l1[1], 0) && close(l1[2], 0), `foundation at ${l1}`);
  // a triangle on the -z edge: its centroid one apothem beyond the edge
  const tri = W.put('foundation_tri', 'timber', f0, [0, 0, -2.9]);
  const lt = W.loc(f0, tri);
  assert.ok(close(lt[0], 0) && close(lt[2], -2 - BAY / (2 * Math.sqrt(3))), `triangle at ${lt}`);
  // a wall on the triangle's outer edge joins it
  const tw = W.put('wall', 'timber', tri, [0.9, FH, 0.9]);
  assert.ok(W.g.nodes.get(tw.id).links.some((L) => L.other.id === tri.id));
});

test('snap: turns in 90 degree steps toward the asked yaw; fences in 45', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'stone'), BASE, 0);
  for (const want of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const s = W.snap('stairs', 'stone', f0, [0, FH, 0], want + 0.2);
    assert.ok(s);
    assert.ok(close(wrap(s.yaw - want), 0, 1e-6), `stairs asked ${want}, got ${s.yaw}`);
  }
  const fe = W.add(prefabId('fence', 'timber'), toWorldPt(f0, [10, 0, 0]), 0);
  const s45 = W.snap('fence', 'timber', fe, [3.4, 0, 1.4], Math.PI / 4);
  assert.ok(close(wrap(s45.yaw - Math.PI / 4), 0, 1e-6));
  const l = toLocal(fe.pos, fe.frame, s45.pos.x, s45.pos.y, s45.pos.z);
  // its -x end sits on the first fence's +x end
  assert.ok(close(l[0], 2 + 2 * Math.cos(Math.PI / 4)) && close(l[2], 2 * Math.sin(Math.PI / 4)), `${l}`);
});
const toWorldPt = (it, l) => { const w = toWorld(it.pos, it.frame, ...l); return { x: w[0], y: w[1], z: w[2] }; };

test('snap: a taken slot is offered only as an upgrade; doors and shutters fit their openings', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0);
  const w0 = W.put('wall', 'timber', f0, [1.8, FH, 0]);
  const again = W.snap('wall', 'timber', f0, [1.8, FH, 0]);
  assert.ok(again.occupied && again.occupied.id === w0.id);
  assert.equal(checkPlacement('wall', 'timber', again.pos, again.yaw, W.g).why, 'taken');
  const up = checkPlacement('wall', 'stone', again.pos, again.yaw, W.g);
  assert.ok(up.ok && up.upgrade && up.upgrade.id === w0.id);
  assert.equal(checkPlacement('wall', 'wattle', again.pos, again.yaw, W.g).ok, false);   // no downgrades
  // a doorway on another edge; the door fits it exactly
  const dw = W.put('doorway', 'timber', f0, [-1.8, FH, 0]);
  const d = W.put('door', 'timber', dw, [0.2, 1, 0]);
  const ld = W.loc(dw, d);
  assert.ok(close(ld[0], 0) && close(ld[1], 0) && close(ld[2], 0));
  assert.ok(W.s(d) > 0 && close(W.s(d), W.s(dw)), 'a door is held as well as its doorway');
  const wi = W.put('window', 'timber', f0, [0, FH, 1.8]);
  const sh = W.put('shutters', 'timber', wi, [0, 1.8, 0.1]);
  assert.ok(close(W.loc(wi, sh)[0], 0) && W.s(sh) > 0);
});

test('snap: roofs sit on wall tops and meet at the ridge; gables sit on the end walls', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'stone'), BASE, 0);
  const f1 = W.put('foundation', 'stone', f0, [0, 0, 4.1]);
  const wA = W.put('wall', 'stone', f0, [0, FH, -1.8]);       // the -z eave wall
  const wB = W.put('wall', 'stone', f1, [0, FH, 1.8]);        // the +z eave wall
  // a slope on wall A, rising inward (+z)
  const rA = W.put('roof_slope', 'stone', wA, [0, STOREY, 0.3], f0.yaw);
  const lA = W.loc(f0, rA);
  assert.ok(close(lA[1], FH + STOREY) && close(lA[2], 0), `slope A at ${lA}`);
  // and one on wall B, rising toward -z: the two meet at the ridge
  const rB = W.put('roof_slope', 'stone', wB, [0, STOREY, -0.3], f0.yaw + Math.PI);
  const nA = W.g.nodes.get(rA.id);
  assert.ok(nA.links.some((L) => L.other.id === rB.id), 'the slopes join at the ridge');
  assert.ok(W.s(rA) > 0 && W.s(rB) > 0);
  // a half gable on an end wall
  const end = W.put('wall', 'stone', f0, [1.8, FH, 0]);
  const gb = W.put('gable', 'stone', end, [0, STOREY, 0]);
  assert.ok(close(W.loc(end, gb)[1], STOREY) && W.s(gb) > 0);
});

// ---------- support ----------
test('support: flows up and sideways, weakens with distance and tier; timber spans less than stone', () => {
  const reach = (tier) => {
    const W = world();
    const f0 = W.add(prefabId('foundation', tier), BASE, 0);
    const w = W.put('wall', tier, f0, [1.8, FH, 0]);
    let fl = W.put('floor', tier, w, [-0.5, STOREY, 0]);     // over the room
    assert.ok(close(W.s(w), 1 - TIER[tier].vert) && close(W.s(fl), 1 - 2 * TIER[tier].vert));
    // floors marching outward past the wall until nothing holds them
    let n = 0;
    for (;;) {
      const s = W.snap('floor', tier, fl, [4.2, 0, 0]);
      if (!s) break;
      const c = checkPlacement('floor', tier, s.pos, s.yaw, W.g, { survival: true });
      if (!c.ok) { assert.equal(c.why, 'unsupported'); break; }
      fl = W.add(prefabId('floor', tier), s.pos, s.yaw); n++;
      if (n > 20) break;
    }
    return n;
  };
  const timber = reach('timber'), stone = reach('stone'), wattle = reach('wattle');
  assert.ok(timber >= 1 && timber < stone, `timber ${timber}, stone ${stone}`);
  assert.ok(wattle <= timber);
  // walls stack higher in stone than in wattle
  const stack = (tier) => { let s = 1, n = 0; while (transfer(s, 'carry', tier) > 1e-9) { s = transfer(s, 'carry', tier); n++; } return n; };
  assert.ok(stack('stone') > stack('timber') && stack('timber') > stack('wattle'));
  assert.equal(transfer(1, 'rest', 'stone'), -1);   // what rests on a piece does not hold it up
});

test('support: taking a piece away tells what falls; old pieces and the ground never do', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0);
  const w = W.put('wall', 'timber', f0, [1.8, FH, 0]);
  const fl = W.put('floor', 'timber', w, [-0.5, STOREY, 0]);
  const fl2 = W.put('floor', 'timber', fl, [-4.2, 0, 0]);
  assert.deepEqual(W.g.wouldFall([w.id]).sort(), [fl.id, fl2.id].sort());
  assert.deepEqual(W.g.wouldFall([f0.id]).sort(), [w.id, fl.id, fl2.id].sort());
  assert.deepEqual(W.g.wouldFall([fl2.id]), []);
  // supports are back to normal after asking
  assert.ok(W.s(fl2) > 0);
  // a free-floating wall: unsupported (Survival refuses it, Creative allows it)
  const air = toWorldPt(f0, [12, 6, 0]);
  assert.equal(checkPlacement('wall', 'timber', air, 0, W.g, { survival: true }).ok, false);
  assert.equal(checkPlacement('wall', 'timber', air, 0, W.g, { survival: false }).ok, true);
  // a foundation on the ground is held by the ground
  const gnd = checkPlacement('foundation', 'timber', toWorldPt(f0, [20, 0, 0]), 0, W.g, { survival: true, groundGap: () => 0.2 });
  assert.ok(gnd.ok && gnd.ground && gnd.s === 1);
  const cliff = checkPlacement('foundation', 'timber', toWorldPt(f0, [20, 0, 0]), 0, W.g, { survival: true, groundGap: () => 6 });
  assert.equal(cliff.ok, false);
  // old pieces (pre-modular) always stand and hold new ones
  const V = world();
  const old = V.add('stone_foundation', BASE, 0);
  const nw = V.put('wall', 'timber', old, [1.8, FH, 0]);
  assert.ok(V.s(old) === 1 && close(V.s(nw), 1 - TIER.timber.vert));
  assert.deepEqual(V.g.wouldFall([nw.id]), []);
});

test('support: a foundation hanging off a neighbour is held sideways and falls with it', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'stone'), BASE, 0);
  const f1 = W.put('foundation', 'stone', f0, [4.2, 0, 0], 0, { hanging: true });
  assert.ok(close(W.s(f1), 1 - TIER.stone.span));
  assert.deepEqual(W.g.wouldFall([f0.id]), [f1.id]);
});

// ---------- shelter ----------
test('shelter: an enclosed room counts; a roof alone keeps the rain off; open ground does not', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0);
  const eye = toWorldPt(f0, [0.3, FH + 1.7, -0.2]);
  assert.equal(roomShelter(W.items, eye).value, 0);
  const walls = [[1.8, FH, 0], [-1.8, FH, 0], [0, FH, 1.8]].map((l) => W.put('wall', 'timber', f0, l));
  const dw = W.put('doorway', 'timber', f0, [0, FH, -1.8]);
  const open = roomShelter(W.items, eye);
  assert.ok(!open.cover && open.value > 0.2 && open.value < 0.36, `walls only ${open.value}`);
  W.put('floor', 'timber', walls[0], [-0.5, STOREY, 0]);
  const room = roomShelter(W.items, eye);
  assert.ok(room.cover && room.value > 0.95, `room ${room.value}`);
  W.put('door', 'timber', dw, [0, 1, 0]);
  assert.ok(roomShelter(W.items, eye).value >= room.value);
  // a roof on posts, no walls
  const V = world();
  const g0 = V.add(prefabId('foundation', 'timber'), BASE, 0);
  for (const l of [[2, FH, 2], [-2, FH, 2], [2, FH, -2], [-2, FH, -2]]) V.put('pillar', 'timber', g0, l);
  const p0 = V.items[1];
  V.put('floor', 'timber', p0, [-1.5, STOREY, -1.5]);
  const lean = roomShelter(V.items, toWorldPt(g0, [0, FH + 1.7, 0]));
  assert.ok(lean.cover && lean.value >= 0.5 && lean.value < 0.6, `pavilion ${lean.value}`);
});

// ---------- upgrading ----------
test('upgrade: pays only the difference; falls short without changing anything', () => {
  const p = new Pack(null);
  p.addTimber(2000, 4);
  p._add('granite stones', 'Granite stones', 'rubble', 20000);
  p._add('clay', 'Clay', 'earth', 12000);
  const oldCost = prefabCost({ id: prefabId('foundation', 'wattle') });
  const newCost = prefabCost({ id: prefabId('foundation', 'stone') });
  const rc = pay(p, oldCost);
  assert.ok(rc);
  const before = JSON.parse(JSON.stringify(p.items));
  // not enough stone for the stone tier yet: nothing changes
  assert.equal(upgradePay(p, rc, newCost, { pay, refund }), null);
  for (const [id, it] of Object.entries(before)) assert.ok(close(p.items[id].kg, it.kg, 1e-6), id);
  assert.equal(Object.keys(p.items).length, Object.keys(before).length);
  // with enough, the wattle tier's materials come back and only the rest is taken
  p._add('granite stones', 'Granite stones', 'rubble', 20000);
  const delta = upgradeDelta(oldCost, newCost);
  const stone0 = p.kgOf('granite stones'), timber0 = p.kgOf('timber');
  const rc2 = upgradePay(p, rc, newCost, { pay, refund });
  assert.ok(rc2);
  assert.ok(close(stone0 - p.kgOf('granite stones'), newCost.stone - (oldCost.stone || 0), 1e-3));
  assert.ok(p.kgOf('timber') > timber0);   // the old deck's timber is back
  assert.ok(delta.stone > 0 && !delta.timber);
  assert.ok(planPayment(p.items, {}).ok);
});

// ---------- saves ----------
test('saves: the sidecar round-trips and bad or old saves never break or bring buildings down', () => {
  assert.equal(sidecarKey('fp1'), 'planet-sim-modular-v1-fp1');
  assert.deepEqual([...decodeSidecar(encodeSidecar(new Set([5, 2, 9])))], [2, 5, 9]);
  for (const bad of [null, '', '{', '[]', '{"v":0,"hang":[1]}', '{"v":1,"hang":"x"}', '{"v":1,"hang":[1,"a",null]}']) {
    const s = decodeSidecar(bad);
    assert.ok(s instanceof Set);
  }
  assert.deepEqual([...decodeSidecar('{"v":1,"hang":[1,"a",null]}')], [1]);
  // a building saved as worldobjects.js exports it (id, prefab, pos, yaw) rebuilds to the same support
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0.2);
  const w = W.put('wall', 'timber', f0, [1.8, FH, 0]);
  W.put('floor', 'timber', w, [-0.5, STOREY, 0]);
  const saved = JSON.parse(JSON.stringify({ version: 1, objects: W.items.map((it) => ({ id: it.id, prefab: it.prefab, pos: [it.pos.x, it.pos.y, it.pos.z], yaw: +it.yaw.toFixed(4) })) }));
  const items = saved.objects.map((o) => { const pos = { x: o.pos[0], y: o.pos[1], z: o.pos[2] }; return { id: o.id, prefab: o.prefab, pos, yaw: o.yaw, frame: tangentFrame(pos, o.yaw) }; });
  const g = new ModGraph().rebuild(items);
  for (const it of W.items) assert.ok(close(g.nodes.get(it.id).s, W.s(it), 1e-9), it.prefab);
  // an old save holding only old pieces, and unknown prefabs, loads with everything standing
  const old = [{ id: 1, prefab: 'stone_foundation', pos: BASE, yaw: 0 }, { id: 2, prefab: 'cottage_small', pos: BASE, yaw: 0 }, { id: 3, prefab: 'mod_nothing_timber', pos: BASE, yaw: 0 }]
    .map((o) => ({ ...o, frame: tangentFrame(o.pos, 0) }));
  const g2 = new ModGraph().rebuild(old);
  assert.equal(g2.nodes.size, 1);
  assert.equal(g2.nodes.get(1).s, 1);
});

test('joins: compatible types, same place, facing the right way', () => {
  const F = tangentFrame(BASE, 0);
  const a = worldSockets('foundation', BASE, F);
  const fe = a.find((s) => s.t === 'fe' && s.n && close(s.n[0], F.r[0]));
  const wallPos = toWorldPt({ pos: BASE, frame: F }, [2, FH, 0]);
  const wb = worldSockets('wall', wallPos, turnFrame(F, Math.PI / 2)).find((s) => s.t === 'wb');
  assert.ok(joins(fe, wb) && joins(fe, wb).flow === 'carry');
  assert.equal(joins(fe, { ...wb, x: wb.x + 1 }), null);
  assert.equal(joins(fe, { ...fe, t: 'pt' }), null);
});
