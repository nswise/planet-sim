// DUNGEONS (slice 2): the pure planner (dungeonmath.js) and the text table.
// Layout determinism, connectivity and exits, template fit, locks and keys,
// traps, creatures and chests, geometry (each piece one voxel box), placement,
// saving, the Cant at a seal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/engine/dungeonmath.js';
import { TEXT, text, dungeonName } from '../src/engine/dungeons.text.js';
import { LEXICON } from '../src/engine/cant.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { opSize } from '../src/engine/edits.js';

const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const R0 = 3390000;
const flat = () => 0;
const KINDS = ['barrow', 'keystone'];
const SEEDS = Array.from({ length: 60 }, (_, i) => (i * 2654435761 + 17) >>> 0);
const strip = (L) => JSON.stringify({ rooms: L.rooms, edges: L.edges, main: L.main, keys: L.keys, seals: L.seals, exits: L.exits });

test('every room template fits its cells, its doors and the rock between levels', () => {
  for (const id of Object.keys(D.TEMPLATES)) assert.ok(D.templateFits(id), id);
  // a template too wide for its cell does not fit
  D.TEMPLATES.__wide = { w: 11.5, d: 6, h: 3, style: 'founder' };
  assert.equal(D.templateFits('__wide'), false);
  delete D.TEMPLATES.__wide;
  // every pool names real templates
  for (const K of Object.values(D.KINDS)) {
    for (const pool of [...K.mainPool, K.sidePool]) for (const [t] of pool) assert.ok(D.TEMPLATES[t], t);
    assert.ok(D.TEMPLATES[K.entry]);
    for (const t of K.end) assert.ok(D.TEMPLATES[t]);
  }
});

test('a layout is fixed by its kind and seed', () => {
  for (const kind of KINDS) for (const s of SEEDS.slice(0, 12)) {
    assert.equal(strip(D.generateLayout(kind, s)), strip(D.generateLayout(kind, s)));
  }
  assert.notEqual(strip(D.generateLayout('keystone', 1)), strip(D.generateLayout('keystone', 2)));
});

test('room counts, levels and the shape of each kind', () => {
  for (const s of SEEDS) {
    const b = D.generateLayout('barrow', s);
    assert.ok(b.rooms.length >= 3 && b.rooms.length <= 6, `barrow rooms ${b.rooms.length}`);
    assert.ok(b.rooms.every((r) => r.level === 0));
    assert.equal(b.rooms[0].tpl, 'barrow_hall');
    assert.ok(b.rooms.some((r) => r.tpl === 'barrow_lord'));
    const k = D.generateLayout('keystone', s);
    assert.ok(k.rooms.length >= 12 && k.rooms.length <= 20, `keystone rooms ${k.rooms.length}`);
    const levels = new Set(k.rooms.map((r) => r.level));
    assert.ok(levels.size >= 2 && levels.size <= 3);
    assert.equal(k.rooms[0].tpl, 'entry');
    assert.equal(k.rooms.filter((r) => r.tpl === 'boss').length, 1);
    assert.equal(k.rooms.filter((r) => r.tpl === 'keystone').length, 1);
    assert.ok(k.rooms.find((r) => r.tpl === 'keystone').level === Math.max(...levels), 'the Keystone is at the bottom');
    assert.equal(k.rooms.filter((r) => r.tpl === 'seal').length, 1);
    // nothing overlaps: every occupied cell has one room
    for (const L of [b, k]) {
      const seen = new Set();
      for (const r of L.rooms) for (const c of r.occ) { const key = c.join(','); assert.ok(!seen.has(key), `cell ${key} twice`); seen.add(key); }
      // the way in stays free
      for (let j = -D.RAMP_CELLS; j < 0; j++) assert.ok(!seen.has(`0,${j},0`));
    }
  }
});

test('every room is reachable and a way out exists', () => {
  for (const kind of KINDS) for (const s of SEEDS) {
    const L = D.generateLayout(kind, s);
    assert.equal(D.reach(L, 0).size, L.rooms.length, 'connected with every door open');
    const sv = D.solvable(L);
    assert.ok(sv.ok, `${kind} ${s} solvable (reached ${sv.reached}/${L.rooms.length})`);
    assert.ok(L.exits.some((x) => x.kind === 'entrance' && x.room === 0));
    if (kind === 'keystone') assert.ok(L.exits.some((x) => x.kind === 'lift' && L.rooms[x.room].tpl === 'keystone'));
    // doors join neighbouring cells on one level
    for (const e of L.edges) {
      assert.equal(e.ca[2], e.cb[2]);
      assert.equal(Math.abs(e.ca[0] - e.cb[0]) + Math.abs(e.ca[1] - e.cb[1]), 1);
      assert.ok(L.rooms[e.a].occ.some((c) => c.join() === e.ca.join()) && L.rooms[e.b].occ.some((c) => c.join() === e.cb.join()));
    }
  }
});

test('locks: a key is never behind its own door, the seal word lies before the seal, the boss guards the Keystone', () => {
  let keyed = 0, sealed = 0;
  for (const kind of KINDS) for (const s of SEEDS) {
    const L = D.generateLayout(kind, s);
    assert.ok(D.keysBeforeLocks(L), `${kind} ${s}`);
    for (const e of L.edges.filter((x) => x.type === 'key')) {
      keyed++;
      assert.ok(L.rooms.some((r) => r.key === e.key));
      // with that door shut, the room beyond is cut off (the lock is a real lock)
      const shut = D.reach(L, 0, (x) => x.type === 'open' || (x !== e && x.type === 'key' && x.order < e.order));
      assert.ok(!(shut.has(e.a) && shut.has(e.b)), 'a lock is on a bridge');
    }
    for (const e of L.edges.filter((x) => x.type === 'seal')) {
      sealed++;
      assert.ok(LEXICON[e.word], e.word);
      assert.ok(L.rooms.some((r) => r.inscription === e.word));
    }
    if (kind === 'keystone') {
      const be = L.edges.find((x) => x.type === 'boss');
      assert.ok(be);
      const ids = [L.rooms[be.a].tpl, L.rooms[be.b].tpl].sort();
      assert.deepEqual(ids, ['boss', 'keystone']);
      assert.equal(L.edges.filter((x) => x.type === 'seal')[0].word, 'BIND');
      // without the word the boss cannot be reached
      const noWord = D.reach(L, 0, (x) => x.type === 'open' || x.type === 'key');
      assert.ok(!noWord.has(L.rooms.find((r) => r.tpl === 'boss').idx));
    }
  }
  assert.ok(keyed > 60 && sealed > 60, `locks seen: ${keyed} keys, ${sealed} seals`);
});

test('geometry: each piece is one voxel box, the 1 m chunks see it, and the route stays inside the carved space', () => {
  for (const kind of KINDS) for (const s of SEEDS.slice(0, 20)) {
    const L = D.generateLayout(kind, s);
    const ground = (x, z) => 2 * Math.sin(x / 37) + 1.5 * Math.cos(z / 29);
    const y0 = D.chooseY0(L, ground);
    const traps = D.rollTraps(L);
    const boxes = D.carveBoxes(L, y0, ground, new Set(), traps);
    for (const b of boxes) {
      assert.ok(b.h.every((h) => h > 0), b.tag);
      // as an op: edits.js applies an op at detail d only if opSize >= d/2
      const op = new Float64Array(12); op[2] = 1; op[7] = b.h[0]; op[8] = b.h[1]; op[9] = b.h[2];
      const need = b.tag.startsWith('pillar') ? 0.25 : 0.5;
      assert.ok(opSize(op) >= need, `${b.tag} opSize ${opSize(op)}`);
    }
    // the rock over the top level: the style's cover at least
    for (const r of L.rooms.filter((q) => q.level === 0 && q.tpl !== 'stair')) {
      const rb = D.roomBox(L, r, y0);
      for (const [x, z] of [[rb.x0, rb.z0], [rb.x1, rb.z0], [rb.x0, rb.z1], [rb.x1, rb.z1], [(rb.x0 + rb.x1) / 2, (rb.z0 + rb.z1) / 2]]) {
        assert.ok(rb.y1 <= ground(x, z) - D.STYLE[L.style].cover + 0.05, `${kind} ${s} room ${r.idx} cover`);
      }
    }
    // every point of the route lies in a carved box and none is in a pillar
    const air = (p) => {
      let inSub = false;
      for (const b of boxes) {
        const inside = Math.abs(p[0] - b.c[0]) <= b.h[0] + 1e-6 && Math.abs(p[1] - b.c[1]) <= b.h[1] + 1e-6 && Math.abs(p[2] - b.c[2]) <= b.h[2] + 1e-6;
        if (!inside) continue;
        if (b.mode === 'sub') inSub = true;
        else if (!b.tag.startsWith('plug')) inSub = false;
      }
      return inSub;
    };
    const pts = D.route(L, y0, ground);
    assert.ok(pts.length > 10);
    for (const p of pts) {
      assert.ok(air([p[0], p[1] + 0.4, p[2]]), `${kind} ${s} route point ${p.map((v) => v.toFixed(1))} at knee height`);
      assert.ok(air([p[0], p[1] + 1.9, p[2]]), `${kind} ${s} route point ${p.map((v) => v.toFixed(1))} at head height`);
    }
    // the way in meets the ground
    const ramp = D.rampBoxes(L, y0, ground);
    assert.ok(ramp.mouth[1] >= ground(ramp.mouth[0], ramp.mouth[2]) - 0.2, 'the ramp reaches the surface');
    // steps no higher than a creature's step (combatmath.js: people 0.58 m)
    for (let k = 1; k < pts.length; k++) assert.ok(Math.abs(pts[k][1] - pts[k - 1][1]) <= 0.58 + 1e-9 || Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]) > 1.5, `step ${k}`);
  }
});

test('a shut door is a plug of rock; an open one is left out', () => {
  const L = D.generateLayout('keystone', 4242);
  const y0 = D.chooseY0(L, flat);
  const locked = L.edges.filter((e) => e.type !== 'open');
  const all = D.carveBoxes(L, y0, flat, new Set());
  assert.equal(all.filter((b) => b.tag.startsWith('plug')).length, locked.length);
  const opened = new Set([locked[0].idx]);
  const some = D.carveBoxes(L, y0, flat, opened);
  assert.equal(some.filter((b) => b.tag.startsWith('plug')).length, locked.length - 1);
  // the plug sits across its doorway
  const e = locked[0], d = D.doorBox(L, e, y0), p = D.plugBox(L, e, y0);
  assert.equal(p.mode, 'add');
  if (d.axis === 'x') assert.ok(Math.abs(p.c[0] - d.mid) < 1e-9 && p.h[2] > (d.z1 - d.z0) / 2);
  else assert.ok(Math.abs(p.c[2] - d.mid) < 1e-9 && p.h[0] > (d.x1 - d.x0) / 2);
});

test('traps, creatures and chests come from the tables, fixed by the seed', () => {
  for (const kind of KINDS) for (const s of SEEDS.slice(0, 20)) {
    const L = D.generateLayout(kind, s);
    const tr = D.rollTraps(L), sp = D.rollSpawns(L), ch = D.rollChests(L);
    assert.deepEqual(tr, D.rollTraps(D.generateLayout(kind, s)));
    for (const t of tr) {
      assert.ok(D.TRAPS[t.kind]);
      const r = L.rooms[t.room];
      assert.ok(r.idx !== 0 && !r.key && !r.inscription);
      if (t.kind === 'vent') assert.equal(L.style, 'founder');
      if (t.kind === 'pit') assert.ok(D.TEMPLATES[r.tpl].spine);
    }
    for (const x of sp) {
      assert.ok(CREATURE_SPECS[x.creature], x.creature);
      const t = D.TEMPLATES[L.rooms[x.room].tpl];
      assert.ok(Math.abs(x.x) <= t.w / 2 && Math.abs(x.z) <= t.d / 2);
    }
    assert.equal(sp.filter((x) => x.boss).length, 1);
    if (kind === 'keystone') {
      // the Heard and their bound dead above, Choir things below
      for (const x of sp.filter((y) => !y.boss)) {
        const lv = L.rooms[x.room].level;
        if (lv === 0) assert.ok(['heard_cantor', 'wight'].includes(x.creature));
        else if (D.TEMPLATES[L.rooms[x.room].tpl].role !== 'boss') assert.ok(['choir_stalker', 'mi_go', 'star_spawn', 'wight'].includes(x.creature));
      }
      assert.equal(sp.find((x) => x.boss).creature, 'heard_cantor');
      assert.ok(ch.some((c) => c.tier === 'reliquary'));
    } else assert.ok(sp.every((x) => ['wight', 'giant_spider'].includes(x.creature)));
    for (const c of ch) { const t = D.TEMPLATES[L.rooms[c.room].tpl]; assert.ok(Math.abs(c.x) < t.w / 2 && Math.abs(c.z) < t.d / 2); }
  }
  // deeper and further is richer
  assert.ok(D.chestIlvl('keystone', 2, 9) > D.chestIlvl('keystone', 0, 9));
  assert.ok(D.chestIlvl('keystone', 0, 9) > D.chestIlvl('barrow', 0, 1));
  assert.ok(D.chestIlvl('barrow', 0, 1, 0.9) > D.chestIlvl('barrow', 0, 1, 0));
});

test('placement: the Keystone 6-12 km towards the Far Side, barrows within 3 km, on dry land, fixed per seed', () => {
  const ws = [0.62, 0.45, 0.64].map((v, _, a) => v / Math.hypot(...a));
  const sample = (d) => [40 + 8 * Math.sin(d[0] * 900) + 6 * Math.cos(d[2] * 700), d[1] > 0.47 ? 60 : 0];   // a lake to the north
  const o = { ws, seed: 777, sample, R: R0 };
  const a = D.placeSites(o), b = D.placeSites(o);
  assert.deepEqual(a, b);
  const key = a.find((s) => s.id === 'keystone_1');
  assert.ok(key);
  const dist = (d) => Math.acos(Math.min(1, d[0] * ws[0] + d[1] * ws[1] + d[2] * ws[2])) * R0;
  assert.ok(dist(key.dir) >= 5990 && dist(key.dir) <= 12010, `keystone at ${dist(key.dir)}`);
  assert.ok(key.dir[0] < ws[0], 'further from the sub-Ithrax point (+X) than the waystation');
  const s = sample(key.dir); assert.ok(s[0] > s[1] + 1);
  const barrows = a.filter((x) => x.kind === 'barrow');
  assert.ok(barrows.length >= 2);
  for (const x of barrows) {
    assert.ok(/^barrow_\d$/.test(x.id));
    assert.ok(dist(x.dir) >= 490 && dist(x.dir) <= 3010);
    const g = sample(x.dir); assert.ok(g[0] > g[1] + 1);
    for (const y of barrows) if (y !== x) assert.ok(Math.hypot(...x.dir.map((v, i) => v - y.dir[i])) * R0 >= D.PLACE.BARROW_SEP - 1);
  }
  // an all-sea world places nothing
  assert.deepEqual(D.placeSites({ ...o, sample: () => [-5, 0] }), []);
});

test('frames and offsets agree with the voxel ops (edits.js frameAt)', async () => {
  const { frameAt } = await import('../src/engine/edits.js');
  const d = [0.3, -0.5, 0.81].map((v, _, a) => v / Math.hypot(...a));
  const f = D.frameOf(d), g = frameAt(d[0], d[1], d[2]);
  for (let i = 0; i < 3; i++) { assert.ok(Math.abs(f.E[i] - g[i]) < 1e-12); assert.ok(Math.abs(f.U[i] - g[3 + i]) < 1e-12); assert.ok(Math.abs(f.N[i] - g[6 + i]) < 1e-12); }
  const o = d.map((v) => v * R0);
  const w = D.toWorld(o, f, 12, -3, 40), l = D.toLocal(o, f, w);
  assert.ok(Math.abs(l[0] - 12) < 1e-6 && Math.abs(l[1] + 3) < 1e-6 && Math.abs(l[2] - 40) < 1e-6);
});

test('saving: per planet, versioned, defensive', () => {
  const st = memStore();
  const a = new D.DungeonSave(st).loadForPlanet('fpA');
  a.sites = [{ id: 'keystone_1', kind: 'keystone', dir: [1, 0, 0], seed: 5, dist: 9000 }];
  a.add('keystone_1', 'opened', 3); a.add('keystone_1', 'chests', 'c4_0'); a.add('keystone_1', 'killed', 's2_1');
  a.set('keystone_1', 'boss'); a.set('keystone_1', 'relit');
  assert.ok(a.save());
  const b = new D.DungeonSave(st).loadForPlanet('fpA');
  assert.deepEqual(b.get('keystone_1').opened, [3]);
  assert.ok(b.has('keystone_1', 'chests', 'c4_0') && b.has('keystone_1', 'killed', 's2_1'));
  assert.ok(b.get('keystone_1').boss && b.get('keystone_1').relit && !b.get('keystone_1').taken);
  assert.equal(b.sites[0].id, 'keystone_1');
  // another planet starts clean
  assert.equal(new D.DungeonSave(st).loadForPlanet('fpB').sites, null);
  // bad, old and odd saves do not break anything
  for (const bad of ['{', 'null', '42', JSON.stringify({ v: 0, d: { x: { boss: true } } }), JSON.stringify({ v: 1, sites: [{ id: 3 }, { id: 'k', kind: 'nope', dir: [0, 0, 1] }], d: { k: { opened: ['a', 2], keys: [1, 'key1'], relit: 1, taken: 1 }, j: 5 } })]) {
    st.setItem(D.DungeonSave.key('fpC'), bad);
    const c = new D.DungeonSave(st).loadForPlanet('fpC');
    assert.equal(c.sites, null);
    const k = c.get('k');
    assert.ok(Array.isArray(k.opened) && k.opened.every(Number.isInteger));
    assert.ok(!(k.relit && k.taken));
  }
  // a store that throws
  const boom = { getItem() { throw new Error('x'); }, setItem() { throw new Error('y'); } };
  const z = new D.DungeonSave(boom).loadForPlanet('fpZ');
  assert.equal(z.save(), false);
});

test('op ids: dungeons carve before every dig of the player and never collide', () => {
  const ids = new Set();
  for (let d = 0; d < 20; d++) for (const k of [0, 1, 500, D.OP_ID_LATE, D.OP_ID_LATE + 900]) {
    const id = D.opId(d, k);
    assert.ok(id > 0 && id < 1);
    assert.ok(!ids.has(id)); ids.add(id);
  }
  assert.ok(D.opId(0, D.OP_ID_LATE + 1999) < D.opId(1, 0), 'a dungeon\'s late ops stay in its own range');
});

test('the Cant at a seal: the words of a Verse', () => {
  const verse = { clauses: [{ verb: 'BIND', noun: 'STONE', vector: 'TOUCH', marks: ['SOFT'] }, { link: 'AND', verb: 'HUSH', noun: 'LIGHT', vector: 'SELF', marks: [] }] };
  const w = D.verseWords(verse);
  for (const x of ['BIND', 'STONE', 'TOUCH', 'SOFT', 'AND', 'HUSH', 'LIGHT', 'SELF']) assert.ok(w.has(x));
  assert.ok(D.opensSeal('BIND', w));
  assert.ok(!D.opensSeal('SEVER', w));
  assert.ok(!D.opensSeal(null, w));
  assert.equal(D.verseWords(null).size, 0);
});

test('what E finds: the nearest thing you look at, in reach', () => {
  const list = [{ id: 'a', pos: { x: 2, y: 0, z: 0 }, reach: 3 }, { id: 'b', pos: { x: 0, y: 0, z: 2 }, reach: 3 }, { id: 'c', pos: { x: 9, y: 0, z: 0 }, reach: 3 }];
  assert.equal(D.findTarget(list, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }).id, 'a');
  assert.equal(D.findTarget(list, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }).id, 'b');
  assert.equal(D.findTarget(list, { x: 0, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }), null);
});

test('text: English and French cover the same lines', () => {
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? shape(v) : typeof v]));
  assert.deepEqual(shape(TEXT.fr), shape(TEXT.en));
  assert.equal(text('xx'), TEXT.en);
  for (const lang of ['en', 'fr']) {
    const t = text(lang);
    assert.ok(dungeonName(t, { id: 'keystone_1', kind: 'keystone' }).length > 4);
    const n = dungeonName(t, { id: 'barrow_1', kind: 'barrow' }, D.barrowNameParts(99, t.names.barrowFirst.length, t.names.barrowPlace.length));
    assert.ok(n.length > 4);
    assert.ok(t.bosses[D.BOSSES.keystone.name] && t.bosses[D.BOSSES.barrow.name]);
    assert.ok(t.toast.chestLoot(2).length && t.note.inscription('BIND', 'x').includes('BIND'));
  }
});
