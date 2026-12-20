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

test('snap: a floor or roof on a wall top goes to the side the player stands on', () => {
  const W = world();
  const f0 = W.add(prefabId('foundation', 'timber'), BASE, 0);
  const w = W.put('wall', 'timber', f0, [1.8, FH, 0]);
  const top = toWorldPt(f0, [2, FH + STOREY, 0]);
  for (const [eyeX, want] of [[0, -1], [5, 1]]) {
    for (const yaw of [0, Math.PI / 2, Math.PI]) {
      const eye = toWorldPt(f0, [eyeX, FH + 1.7, 0.5]);
      for (const type of ['floor', 'roof_slope']) {
        const s = findSnap(type, 'timber', top, yaw, W.g, { eye });
        const P = PIECES[type];
        const F = s.F, mid = toWorld(s.pos, F, P.slot[1], P.slot[2], P.slot[3]);
        const lm = toLocal(f0.pos, f0.frame, ...mid);
        assert.ok(Math.sign(lm[0] - 2) === want, `${type}, eye at x=${eyeX}, yaw ${yaw}: middle at x=${lm[0].toFixed(2)}`);
      }
    }
  }
  assert.ok(w);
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

// ---------- a sample hut (the BUILDING.md cost table) ----------
export function buildHut(W, tier) {
  const f0 = W.add(prefabId('foundation', tier), BASE, 0);
  const wS = W.put('wall', tier, f0, [0, FH, -1.8]);
  const wN = W.put('window', tier, f0, [0, FH, 1.8]);
  const wE = W.put('wall', tier, f0, [1.8, FH, 0]);
  const dW = W.put('doorway', tier, f0, [-1.8, FH, 0]);
  W.put('door', tier, dW, [0, 1, 0]);
  const roof = W.put('roof_ridge', tier, wS, [0, STOREY, 0.4], 0);
  W.put('gable_peak', tier, wE, [0, STOREY, 0]);
  W.put('gable_peak', tier, dW, [0, STOREY, 0]);
  return { f0, roof, wN };
}
test('a one-bay hut builds by snapping, stands, keeps you sheltered, and costs what BUILDING.md says', () => {
  const rows = [];
  for (const tier of ['wattle', 'timber', 'stone']) {
    const W = world();
    const { f0, roof } = buildHut(W, tier);
    assert.equal(W.items.length, 9);
    for (const it of W.items) assert.ok(W.s(it) > 0, `${tier} ${it.prefab} stands`);
    const lr = W.loc(f0, roof);
    assert.ok(close(lr[0], 0) && close(lr[1], FH + STOREY) && close(lr[2], 0), `ridge at ${lr}`);
    assert.ok(W.g.nodes.get(roof.id).links.filter((L) => L.flow === 'rest').length >= 2, 'the ridge rests on both eave walls');
    const sh = roomShelter(W.items, toWorldPt(f0, [0.4, FH + 1.7, 0.3]));
    assert.ok(sh.cover && sh.value > 0.95, `${tier} hut shelter ${sh.value}`);
    const cost = {};
    for (const it of W.items) for (const [m, kg] of Object.entries(prefabCost({ id: it.prefab }))) cost[m] = (cost[m] || 0) + kg;
    rows.push([tier, cost]);
  }
  console.log('# hut costs: ' + rows.map(([t, c]) => `${t}: ${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([m, kg]) => `${m} ${Math.round(kg)} kg`).join(', ')}`).join(' | '));
  const kg = (r) => total(r[1]);
  assert.ok(kg(rows[2]) > 3 * kg(rows[1]), 'stone is far heavier than timber');
});

// ---------- the browser glue, driven in node with the real WorldObjects (modularbuild.js) ----------
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let GLUE = null;
async function glue() {
  if (GLUE) return GLUE;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'mod-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs');
  const src = (f) => JSON.stringify(join(root, 'src', 'engine', f));
  writeFileSync(entry, `globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }), head: { appendChild(s) { if (s.onerror) s.onerror(); } } };
export * as THREE from 'three';
export { WorldObjects, PREFABS } from ${src('worldobjects.js')};
export { installModular } from ${src('modularbuild.js')};
export { wrapBuilder, BuildLedger } from ${src('survival.js')};
export { Pack } from ${src('pack.js')};`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  GLUE = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return GLUE;
}
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
async function scene(survivalOn = true) {
  const G = await glue();
  globalThis.localStorage = memStore();
  const { THREE } = G;
  const sc = new THREE.Scene();
  let ground = () => 0;
  const terrain = { seed: 1, fp: 'fpMod', ready: true, plants: null, rocks: null, groundHeight: (x, y, z) => ground(x, y, z), shown: [] };
  const wo = new G.WorldObjects(sc, terrain);
  wo.fp = 'fpMod';
  const pack = new G.Pack(null);
  pack.addTimber(60000, 100);
  pack._add('granite stones', 'Granite stones', 'rubble', 900000);
  pack._add('clay', 'Clay', 'earth', 200000);
  pack._add('iron', 'Wrought iron', 'metal', 3000);
  pack._add('slate rubble', 'Slate rubble', 'rubble', 50000);
  let surv = survivalOn;
  const ledger = new G.BuildLedger(null);
  G.wrapBuilder(wo, { pack, prefabs: G.PREFABS, ledger, isSurvival: () => surv });
  // the ground for the debris: flat at the moon's radius
  const env = { frame: 0, beginFrame() { this.frame++; }, surface(x, y, z, o) { const l = Math.hypot(x, y, z); o.groundR = R; o.nx = x / l; o.ny = y / l; o.nz = z / l; o.mineral = 1; o.waterR = -Infinity; } };
  const props = { env, update() {} };
  const seen = { shelter: null };
  const body = { update(io) { seen.shelter = io.shelter; } };
  const F = new THREE.Vector3(1, 0, 0);
  const M = G.installModular({ $: () => null, scene: sc, worldObjects: wo, PREFABS: G.PREFABS, survival: { isSurvival: () => surv, ledger }, body, props, terrain, dig: { pack }, pos: new THREE.Vector3(), F });
  const V = (o) => new THREE.Vector3(o.x, o.y, o.z);
  // snap a piece near a local point of an item and place it as main.js does (findSnap, then place the pose)
  const put = (prefab, on, local, yaw) => {
    const F0 = tangentFrame(on.pos, on.yaw);
    const w = toWorld(on.pos, F0, ...local);
    const sn = wo.findSnap(prefab, V({ x: w[0], y: w[1], z: w[2] }), yaw === undefined ? on.yaw : yaw, true);
    return wo.place(prefab, sn.pos.clone(), sn.yaw);
  };
  return { G, THREE, wo, M, pack, ledger, props, body, seen, put, V, setSurvival: (v) => { surv = v; }, setGround: (fn) => { ground = fn; } };
}

test('glue: snap, place and pay in Survival; instanced drawing; stand-ins for rays', async () => {
  const S = await scene(true);
  const { wo, M, pack, put, V } = S;
  const timber0 = pack.kgOf('timber');
  const f0 = wo.place(prefabId('foundation', 'timber'), V(BASE), 0.4);
  assert.ok(f0, 'a foundation on the ground');
  assert.ok(pack.kgOf('timber') < timber0, 'Survival paid for it');
  const w = put(prefabId('wall', 'timber'), f0, [1.8, FH, 0.2]);
  assert.ok(w);
  const lw = toLocal(f0.pos, tangentFrame(f0.pos, f0.yaw), w.pos.x, w.pos.y, w.pos.z);
  assert.ok(close(lw[0], 2) && close(lw[1], FH) && close(lw[2], 0));
  assert.ok(M.ghost.ok && M.ghost.snapped && M.ghost.s > 0.8);
  // an unsupported wall in mid-air is refused in Survival
  const air = toWorld(f0.pos, tangentFrame(f0.pos, 0), 30, 8, 0);
  const sn = wo.findSnap(prefabId('wall', 'timber'), V({ x: air[0], y: air[1], z: air[2] }), 0, true);
  assert.equal(M.ghost.ok, false);
  assert.equal(wo.place(prefabId('wall', 'timber'), sn.pos.clone(), sn.yaw), null);
  // a door has its own meshes (a hinged leaf); static pieces are instanced
  const dw = put(prefabId('doorway', 'timber'), f0, [-1.8, FH, 0]);
  const door = put(prefabId('door', 'timber'), dw, [0, 1, 0]);
  assert.ok(door && door.hasDoor && door.doorPivots.length === 1, 'the door opens with E like the old doorway');
  wo.update(f0.pos, 0.016);
  let inst = 0;
  M.drawer.root.traverse((o) => { if (o.isInstancedMesh) inst += o.count; });
  assert.equal(inst, 3, 'foundation, wall and doorway drawn instanced');
  // the stand-in is invisible but rays still find it
  let standIn = null;
  w.mesh.traverse((o) => { if (o.userData.modStandIn) standIn = o; });
  assert.ok(standIn && standIn.material.visible === false);
  const ray = new S.THREE.Raycaster();
  const from = toWorld(w.pos, tangentFrame(w.pos, w.yaw), 0, 1.5, 3);
  wo.update(V({ x: from[0], y: from[1], z: from[2] }), 0.016);
  w.mesh.updateMatrixWorld(true);
  ray.set(new S.THREE.Vector3(0, 0, 0), new S.THREE.Vector3(w.pos.x - from[0], w.pos.y + w.up.y * 1.5 - from[1] + (w.up.x * 1.5 * 0), w.pos.z - from[2]).normalize());
  ray.set(new S.THREE.Vector3(0, 0, 0), new S.THREE.Vector3(-w.fwd.x, -w.fwd.y, -w.fwd.z));
  const hits = ray.intersectObject(w.mesh, true);
  assert.ok(hits.length && hits[0].object.userData.worldObjectId === w.id, 'the aim ray hits the instanced wall');
});

test('glue: upgrades pay the difference in place; collapse drops debris and salvages; Creative is free', async () => {
  const S = await scene(true);
  const { wo, M, pack, ledger, put, V } = S;
  const f0 = wo.place(prefabId('foundation', 'timber'), V(BASE), 0);
  const w = put(prefabId('wall', 'timber'), f0, [1.8, FH, 0]);
  const fl = put(prefabId('floor', 'timber'), w, [-0.5, STOREY, 0]);
  const fl2 = put(prefabId('floor', 'timber'), fl, [-4.2, 0, 0]);
  assert.ok(fl && fl2);
  const n0 = wo.items.length;
  // upgrade the wall to stone: same id, same place, in the same order; the stone is paid
  const stone0 = pack.kgOf('granite stones'), timber0 = pack.kgOf('timber');
  const idx = wo.items.indexOf(w);
  const up = put(prefabId('wall', 'stone'), f0, [1.8, FH, 0]);
  assert.ok(up && up.id === w.id && up.prefab === prefabId('wall', 'stone'));
  assert.equal(wo.items.indexOf(up), idx);
  assert.equal(wo.items.length, n0);
  const need = prefabCost({ id: prefabId('wall', 'stone') });
  assert.ok(close(stone0 - pack.kgOf('granite stones'), need.stone, 1));
  assert.ok(pack.kgOf('timber') > timber0, 'the timber wall came back');
  assert.ok(ledger.map.get(up.id).some((r) => r.id === 'granite stones'));
  // taking the wall away drops both floors: debris, half the materials back
  const t1 = pack.kgOf('timber');
  assert.ok(wo.remove(up.id));
  assert.ok(!wo.items.includes(fl) && !wo.items.includes(fl2), 'the floors fell');
  assert.equal(M.debris.count, 2);
  const floorKg = prefabCost({ id: prefabId('floor', 'timber') }).timber;
  assert.ok(pack.kgOf('timber') - t1 > 0.9 * floorKg && pack.kgOf('timber') - t1 < 1.1 * floorKg, 'two floors at 50 % salvage');
  // the debris falls with bodies.js and crumbles away
  const b = M.debris.list[0].body, h0 = Math.hypot(b.x, b.y, b.z);
  for (let i = 0; i < 60; i++) S.props.update({ pos: f0.pos, dt: 1 / 60 });
  assert.ok(Math.hypot(b.x, b.y, b.z) < h0, 'debris falls');
  for (let i = 0; i < 60 * 9; i++) S.props.update({ pos: f0.pos, dt: 1 / 60 });
  assert.equal(M.debris.count, 0, 'and is gone after a while');
  // Creative: free, unsupported allowed, nothing collapses
  S.setSurvival(false);
  const before = JSON.stringify(pack.items);
  const air = toWorld(f0.pos, tangentFrame(f0.pos, 0), 30, 8, 0);
  const sn = wo.findSnap(prefabId('wall', 'timber'), V({ x: air[0], y: air[1], z: air[2] }), 0, true);
  assert.ok(M.ghost.ok && !(M.ghost.s > 0));
  assert.ok(wo.place(prefabId('wall', 'timber'), sn.pos.clone(), sn.yaw));
  const w2 = put(prefabId('wall', 'timber'), f0, [1.8, FH, 0]);
  const fl3 = put(prefabId('floor', 'timber'), w2, [-0.5, STOREY, 0]);
  assert.ok(wo.remove(w2.id) && wo.items.includes(fl3));
  assert.equal(JSON.stringify(pack.items), before);
});

test('glue: shelter under a modular roof, the hanging sidecar, a blueprint laid piece by piece', async () => {
  const S = await scene(false);
  const { wo, M, put, V, body, seen } = S;
  const f0 = wo.place(prefabId('foundation', 'timber'), V(BASE), 0);
  const ws = [[1.8, FH, 0], [-1.8, FH, 0], [0, FH, 1.8], [0, FH, -1.8]].map((l) => put(prefabId('wall', 'timber'), f0, l));
  const eye = toWorld(f0.pos, tangentFrame(f0.pos, 0), 0, FH + 1.7, 0);
  const io = () => ({ pos: V({ x: eye[0], y: eye[1], z: eye[2] }), dt: 0.3, shelter: 1, cave: 0 });
  body.update(io());
  assert.equal(seen.shelter, 1, 'no modular roof: the old rule stands');
  put(prefabId('floor', 'timber'), ws[0], [-0.5, STOREY, 0]);
  body.update(io());
  assert.ok(seen.shelter > 0.95, `closed room ${seen.shelter}`);
  wo.remove(ws[3].id); wo.remove(ws[2].id);
  body.update(io());
  assert.ok(seen.shelter > 0.5 && seen.shelter < 0.95, `two walls and a roof ${seen.shelter}`);
  // a foundation snapped out over a drop (the ground 6 m below it) hangs off its neighbour, and is remembered
  const F0 = tangentFrame(f0.pos, 0);
  S.setGround((x, y, z) => (x * F0.r[0] + y * F0.r[1] + z * F0.r[2] > D[0] * F0.r[0] + D[1] * F0.r[1] + D[2] * F0.r[2] + 3 / R ? -6 : 0));
  const fHang = put(prefabId('foundation', 'stone'), f0, [4.2, 0, 0]);
  assert.ok(fHang && M.hang.has(fHang.id));
  assert.ok(close(M.ensureGraph().nodes.get(fHang.id).s, 1 - TIER.stone.span));
  assert.deepEqual([...decodeSidecar(globalThis.localStorage.getItem(sidecarKey('fpMod')))], [fHang.id]);
  S.setGround(() => 0);
  // blueprints of modular pieces are laid as separate pieces
  const bp = wo.saveGroupAsBlueprint('hut', f0.pos, 0, 12);
  assert.ok(bp && bp.parts.length >= 4);
  const far = toWorld(f0.pos, tangentFrame(f0.pos, 0), 40, 0, 0);
  const n0 = wo.items.length;
  const first = wo.place(bp.id, V({ x: far[0], y: far[1], z: far[2] }), 0);
  assert.ok(first);
  assert.equal(wo.items.length, n0 + bp.parts.length);
  assert.ok(wo.items.slice(n0).every((it) => it.prefab.startsWith('mod_')));
  // reloading the planet reads the sidecar back; a broken one reads as "all on the ground"
  await wo.loadForPlanet('fpMod');
  assert.ok(M.hang.has(fHang.id));
  globalThis.localStorage.setItem(sidecarKey('fpMod'), '{broken');
  await wo.loadForPlanet('fpMod');
  assert.equal(M.hang.size, 0);
});

test('glue: many pieces stay cheap (node timings)', async () => {
  const S = await scene(false);
  const { wo, M, put, V } = S;
  const f0 = wo.place(prefabId('foundation', 'timber'), V(BASE), 0);
  // a 12 x 12 bay hall: 144 foundations, walls round every bay edge on the outside and inside
  const grid = [[f0]];
  const F0 = tangentFrame(f0.pos, 0);
  for (let i = 0; i < 12; i++) {
    grid[i] = grid[i] || [];
    for (let j = 0; j < 12; j++) {
      if (!i && !j) continue;
      const prev = j ? grid[i][j - 1] : grid[i - 1][0];
      grid[i][j] = put(prefabId('foundation', 'timber'), prev, j ? [0, 0, 4.2] : [4.2, 0, 0]);
      assert.ok(grid[i][j], `foundation ${i},${j}`);
    }
  }
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    put(prefabId('wall', 'timber'), grid[i][j], [1.8, FH, 0]);
    put(prefabId('wall', 'timber'), grid[i][j], [0, FH, 1.8]);
  }
  const n = wo.items.length;
  assert.ok(n > 400, `${n} pieces`);
  let t = performance.now(); M.dirty = true; M.graph.rebuild(wo.items, () => true); const rebuildMs = performance.now() - t;
  const aim = toWorld(f0.pos, F0, 20, FH + 3, 21);
  t = performance.now();
  for (let k = 0; k < 50; k++) wo.findSnap(prefabId('floor', 'timber'), V({ x: aim[0], y: aim[1], z: aim[2] }), 0, true);
  const snapMs = (performance.now() - t) / 50;
  M.drawDirty = true;
  t = performance.now(); wo.update(f0.pos, 0.016); const syncMs = performance.now() - t;
  t = performance.now(); for (let k = 0; k < 100; k++) wo.update(f0.pos, 0.016); const frameMs = (performance.now() - t) / 100;
  t = performance.now(); for (let k = 0; k < 100; k++) M.drawer.update(f0.pos); const drawMs = (performance.now() - t) / 100;
  const eye = toWorld(f0.pos, F0, 10, FH + 1.7, 10);
  t = performance.now(); for (let k = 0; k < 20; k++) roomShelter(wo.near(V({ x: eye[0], y: eye[1], z: eye[2] }), 24), { x: eye[0], y: eye[1], z: eye[2] }); const shelterMs = (performance.now() - t) / 20;
  let meshes = 0; for (const it of wo.items) it.mesh.traverse((o) => { if (o.isMesh && o.material.visible !== false) meshes++; });
  console.log(`# modular: ${n} pieces; graph rebuild ${rebuildMs.toFixed(1)} ms; snap ${snapMs.toFixed(3)} ms/frame; instancing sync ${syncMs.toFixed(1)} ms (on change);`
    + ` worldObjects.update ${frameMs.toFixed(3)} ms/frame (of it, instanced draw ${drawMs.toFixed(4)} ms); shelter ${shelterMs.toFixed(3)} ms (4 Hz);`
    + ` draw calls ${M.drawer.drawCalls()} instanced vs ${n * 8}+ as separate meshes; visible non-instanced meshes ${meshes}`);
  assert.ok(M.drawer.drawCalls() <= 12, `draw calls ${M.drawer.drawCalls()}`);
  assert.equal(meshes, 0);
  assert.ok(snapMs < 3 && drawMs < 0.2, `snap ${snapMs} ms, draw ${drawMs} ms`);
});
