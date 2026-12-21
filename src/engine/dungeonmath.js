// DUNGEONS (slice 2): the pure half of the dungeon system (no three.js, no
// browser; tests/dungeons.test.mjs, tools/perf/smoke-dungeons.mjs). dungeons.js
// carves what this module plans into the real voxel ground (edits.js ops),
// furnishes it, fills it and runs it. DUNGEONS.md has the design.
//
//   - Room templates are data (TEMPLATES): an interior box (w x d x h metres),
//     pillars, a sunk basin, how many cells of the grid they take.
//   - Kinds are data too (KINDS): barrows (small folk graves, one level) and the
//     Founder vault of the first Keystone (three levels, a seal puzzle, a boss).
//   - A layout is seeded: rooms on a 3D grid of CELL x CELL cells, LEVEL apart,
//     grown as a main path that goes down by stairs, with side branches and a
//     few loops; locked doors whose keys lie before them, a Founder seal whose
//     word is cut into a wall before it, and the boss's door.
//   - Geometry: each room, door, stair step and ramp step is an axis-aligned box
//     in the dungeon's local frame (x along the frame's E = U x N, y up, z north:
//     edits.js frameAt), so each one is exactly one voxel edit (a box op).
//   - Traps, creatures and chests are rolled per room from tables.
//   - Placement picks where each dungeon lies from the waystation and a sample of
//     the ground (deterministic per planet seed).
//   - DungeonSave keeps what changed (doors opened, chests looted, the dead, the
//     boss, the Keystone) per planet in localStorage, with a defensive load.
//
// Figures: Founder doorways 2.6 x 3.2 m and stairs of 0.38 m rise on 0.5 m run
// (~37 deg, a steep old stone stair; a comfortable modern stair is 30-37 deg,
// rise 15-20 cm: these are giant's steps cut for a Founder's stride). Barrow
// passages 2.0 x 2.4 m (real chambered barrows: passages ~1-1.5 m wide and
// 1.5-2 m high, West Kennet's chambers ~2.3 m high: ours are a little roomier so
// a person can fight in them). Barrow cover 3.5 m of earth and stone
// (Newgrange's mound is ~12 m high, small chambered cairns 2-4 m).

import * as KM from './keystonemath.js';   // ACTS: Keystones 2-5 (merged at the end of this file)

export const DG_VERSION = 1;
export const CELL = 12;        // m: the grid's horizontal cell
export const LEVEL = 6.5;      // m: floor to floor between levels
export const EYE = 1.7;        // m: the player's eye over the floor (collision.js EYE_H)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- seeded numbers (same as firsthourmath.js: FNV-1a and mulberry32) ----------
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  const str = String(s == null ? '' : s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rint = (rnd, [a, b]) => a + Math.floor(rnd() * (b - a + 1));
function pickW(rnd, entries) {
  let s = 0;
  for (const e of entries) s += e[1];
  let r = rnd() * s;
  for (const e of entries) { r -= e[1]; if (r <= 0) return e[0]; }
  return entries[entries.length - 1][0];
}
function shuffle(rnd, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

// ---------- the local frame (edits.js frameAt: E = U x N, so (E, U, N) is right-handed) ----------
export function frameOf(d) {
  const l = Math.hypot(d[0], d[1], d[2]) || 1, ux = d[0] / l, uy = d[1] / l, uz = d[2] / l;
  let nx = -ux * uy, ny = 1 - uy * uy, nz = -uz * uy;
  if (nx * nx + ny * ny + nz * nz < 1e-8) { nx = 1 - ux * ux; ny = -uy * ux; nz = -uz * ux; }
  const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
  return { E: [uy * nz - uz * ny, uz * nx - ux * nz, ux * ny - uy * nx], U: [ux, uy, uz], N: [nx, ny, nz] };
}
// The unit direction x m along E and z m along N from unit direction d (tangent offset;
// the error at 12 km is under 2e-8 rad).
export function offsetDir(d, x, z, R) {
  const f = frameOf(d);
  const p = [f.U[0] * R + f.E[0] * x + f.N[0] * z, f.U[1] * R + f.E[1] * x + f.N[1] * z, f.U[2] * R + f.E[2] * x + f.N[2] * z];
  const l = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / l, p[1] / l, p[2] / l];
}
// Local (x, y, z) at origin o (world point) with frame f -> world point.
export const toWorld = (o, f, x, y, z) => [
  o[0] + f.E[0] * x + f.U[0] * y + f.N[0] * z,
  o[1] + f.E[1] * x + f.U[1] * y + f.N[1] * z,
  o[2] + f.E[2] * x + f.U[2] * y + f.N[2] * z,
];
// World point -> local (x, y, z).
export function toLocal(o, f, p, out = [0, 0, 0]) {
  const dx = p[0] - o[0], dy = p[1] - o[1], dz = p[2] - o[2];
  out[0] = dx * f.E[0] + dy * f.E[1] + dz * f.E[2];
  out[1] = dx * f.U[0] + dy * f.U[1] + dz * f.U[2];
  out[2] = dx * f.N[0] + dy * f.N[1] + dz * f.N[2];
  return out;
}

// ---------- room templates (interior metres; cells = footprint in cells) ----------
// spine: a passage, whose doors run from its small centre box to the next room.
// pillars: [x, z] offsets of square stone pillars left standing (voxel adds),
// pr their half-width. basin: a sunk floor (depth, inset from the walls).
// role: what a layout may use it for. founder / barrow: which style it suits.
export const TEMPLATES = {
  entry:          { w: 8, d: 8, h: 4.5, role: 'entry', style: 'founder' },
  corridor:       { w: 3, d: 3, h: 3.4, spine: true, style: 'founder' },
  crossing:       { w: 5, d: 5, h: 3.8, spine: true, style: 'founder' },
  pillared:       { w: 10, d: 10, h: 5, pillars: [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]], pr: 0.45, style: 'founder' },
  crypt:          { w: 7, d: 9, h: 3.6, style: 'founder' },
  cistern:        { w: 10, d: 10, h: 4.8, basin: { depth: 0.5, inset: 1.4 }, style: 'founder' },   // a shin-deep basin: a 0.5 m step, under a person's 0.58 m
  seal:           { w: 8, d: 8, h: 4.5, role: 'seal', style: 'founder' },
  treasury:       { w: 6, d: 6, h: 3.4, style: 'founder' },
  boss:           { w: 20, d: 20, h: 8, cells: [2, 2], pillars: [[-5, -5], [5, -5], [-5, 5], [5, 5], [-5, 0], [5, 0]], pr: 0.7, role: 'boss', style: 'founder' },
  keystone:       { w: 10, d: 10, h: 9, role: 'keystone', style: 'founder' },
  stair:          { w: 3.4, d: 3.4, h: 3.4, role: 'stair', style: 'any' },
  barrow_hall:    { w: 6, d: 7, h: 3.0, role: 'entry', style: 'barrow' },
  barrow_passage: { w: 2.4, d: 2.4, h: 2.6, spine: true, style: 'barrow' },
  barrow_crypt:   { w: 5, d: 7, h: 2.8, style: 'barrow' },
  barrow_lord:    { w: 7, d: 8, h: 3.2, role: 'boss', style: 'barrow' },
};
export const cellsOf = (tpl) => (TEMPLATES[tpl] && TEMPLATES[tpl].cells) || [1, 1];
export const STYLE = {
  founder: { doorW: 2.6, doorH: 3.2, cover: 6, wall: 0.5 },
  barrow: { doorW: 2.0, doorH: 2.4, cover: 3.5, wall: 0.4 },
};
// A template fits when its interior stays CELL_MARGIN inside its cells (the rock between rooms).
export const CELL_MARGIN = 1;
export function templateFits(id) {
  const t = TEMPLATES[id];
  if (!t) return false;
  const [cw, cd] = cellsOf(id);
  const st = STYLE[t.style === 'barrow' ? 'barrow' : 'founder'];
  if (t.w > cw * CELL - 2 * CELL_MARGIN || t.d > cd * CELL - 2 * CELL_MARGIN) return false;
  if (t.h + 1 > LEVEL && t.role !== 'boss' && t.role !== 'keystone') return false;   // a slab of rock between levels
  if (t.spine && t.w < st.doorW + 0.2) return false;                                // a passage at least as wide as its doors
  if (t.h < st.doorH && t.role !== 'stair') return false;
  for (const [px, pz] of t.pillars || []) if (Math.abs(px) + t.pr > t.w / 2 - 1 || Math.abs(pz) + t.pr > t.d / 2 - 1) return false;
  return true;
}

// ---------- kinds ----------
// main: room counts on each level's main path (the last level ends with `end`);
// pools: [template, weight]; branches: side branches (each 1..branchDepth rooms).
export const KINDS = {
  barrow: {
    style: 'barrow', levels: 1, rooms: [3, 6], entry: 'barrow_hall',
    main: [[1, 2]], end: ['barrow_lord'],
    mainPool: [[['barrow_passage', 3], ['barrow_crypt', 2]]],
    sidePool: [['barrow_crypt', 3], ['barrow_passage', 1]],
    branches: [0, 2], branchDepth: 1, loopP: 0.25, maxLoops: 1,
    keyLocks: [0, 1], keyLockP: 0.35, seal: { p: 0.3, word: 'HUSH' },
    ilvl: 10, levelIlvl: 0,
  },
  keystone: {
    style: 'founder', levels: 3, rooms: [12, 20], entry: 'entry',
    main: [[3, 4], [2, 3], [0, 1]], beforeStair: [null, 'seal'], end: ['boss', 'keystone'],
    mainPool: [
      [['corridor', 3], ['crossing', 2], ['pillared', 2], ['crypt', 1]],
      [['crossing', 2], ['cistern', 2], ['pillared', 1], ['corridor', 2], ['crypt', 1]],
      [['corridor', 3], ['crossing', 1]],
    ],
    sidePool: [['crypt', 3], ['treasury', 2], ['pillared', 1], ['cistern', 1], ['corridor', 1]],
    branches: [4, 6], branchDepth: 2, loopP: 0.35, maxLoops: 2,
    keyLocks: [2, 2], keyLockP: 1, seal: { p: 1, word: 'BIND' },
    ilvl: 22, levelIlvl: 3, lift: true,
  },
};

// ---------- the layout ----------
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const ck = (i, j, l) => `${i},${j},${l}`;
export const RAMP_CELLS = 4;          // cells south of the entry kept free at level 0 for the way in
const LOOPABLE = new Set(['corridor', 'crossing', 'pillared', 'crypt', 'cistern', 'entry', 'barrow_passage', 'barrow_crypt', 'barrow_hall']);

// Generate the layout of a dungeon of kind `kind` from a uint seed. Deterministic.
// Returns { kind, seed, style, rooms, edges, main, exits, keys, seals } (see DUNGEONS.md).
export function generateLayout(kind, seed) {
  const K = KINDS[kind];
  if (!K) throw new Error(`unknown dungeon kind ${kind}`);
  for (let attempt = 0; attempt < 80; attempt++) {
    const L = tryLayout(K, kind, (seed + attempt * 7919) >>> 0);
    if (L) { L.seed = seed >>> 0; L.attempt = attempt; return L; }
  }
  throw new Error(`no layout for ${kind} ${seed}`);
}

function tryLayout(K, kind, seed) {
  const rnd = rng(seed);
  const L = { kind, style: K.style, rooms: [], edges: [], main: [], exits: [], keys: [], seals: [] };
  const occ = new Map();
  const reserved = (i, j, l) => l === 0 && i === 0 && j < 0 && j >= -RAMP_CELLS;
  const isFree = (c) => !occ.has(ck(c[0], c[1], c[2])) && !reserved(c[0], c[1], c[2]);
  const addRoom = (tpl, cells, o = {}) => {
    const idx = L.rooms.length;
    const occCells = o.occ || cells;
    for (const c of occCells) occ.set(ck(c[0], c[1], c[2]), idx);
    const fc = cells.filter((c) => c[2] === cells[0][2]);
    const room = { idx, tpl, cells, occ: occCells, level: cells[0][2], main: !!o.main, dir: o.dir || null, depth: o.depth || 0,
      x: (fc.reduce((s, c) => s + c[0], 0) / fc.length) * CELL, z: (fc.reduce((s, c) => s + c[1], 0) / fc.length) * CELL };
    if (o.inCell) room.inCell = o.inCell;
    if (o.outCell) room.outCell = o.outCell;
    L.rooms.push(room);
    return room;
  };
  const connect = (a, b, ca, cb, main = false) => {
    const e = { idx: L.edges.length, a: a.idx, b: b.idx, ca, cb, type: 'open', main };
    L.edges.push(e);
    return e;
  };
  // where a room can be left from / entered at
  const exitCells = (r) => (r.tpl === 'stair' ? [r.outCell] : r.cells);
  const entryCellsOk = (r, c, from) => {
    if (r.tpl !== 'stair') return true;
    return c[0] === r.inCell[0] && c[1] === r.inCell[1] && c[2] === r.inCell[2] && !(from[0] === c[0] + r.dir[0] && from[1] === c[1] + r.dir[1]);
  };
  // candidate attachments of template tpl next to room r: [{ cells, at (the new room's cell), from (r's cell) }]
  function attachments(r, tpl, biasJ = 0) {
    const out = [];
    const [cw, cd] = cellsOf(tpl);
    for (const c of exitCells(r)) {
      for (const [di, dj] of DIRS) {
        if (r.tpl === 'stair' && di === -r.dir[0] && dj === -r.dir[1]) continue;   // the ramp lies behind the lower landing
        const n = [c[0] + di, c[1] + dj, c[2]];
        if (tpl === 'stair') {
          const U = n, Lc = [n[0] + di, n[1] + dj, n[2]];
          const cells = [U, Lc, [U[0], U[1], U[2] + 1], [Lc[0], Lc[1], Lc[2] + 1]];
          if (cells.every(isFree)) out.push({ cells: [U, [Lc[0], Lc[1], Lc[2] + 1]], occ: cells, at: U, from: c, dir: [di, dj], w: 1 + biasJ * dj });
          continue;
        }
        // every placement of a cw x cd block that covers n
        for (let oi = 0; oi < cw; oi++) for (let oj = 0; oj < cd; oj++) {
          const cells = [];
          for (let a = 0; a < cw; a++) for (let b = 0; b < cd; b++) cells.push([n[0] - oi + a, n[1] - oj + b, n[2]]);
          if (cells.every(isFree)) out.push({ cells, at: n, from: c, w: Math.max(0.1, 1 + biasJ * dj) });
        }
      }
    }
    return out;
  }
  function place(r, tpl, o = {}) {
    const opts = attachments(r, tpl, o.bias || 0);
    if (!opts.length) return null;
    const ch = pickW(rnd, opts.map((x) => [x, x.w]));
    const room = tpl === 'stair'
      ? addRoom(tpl, ch.cells, { occ: ch.occ, inCell: ch.cells[0], outCell: ch.cells[1], dir: ch.dir, main: o.main, depth: r.depth + 1 })
      : addRoom(tpl, ch.cells, { main: o.main, depth: r.depth + 1 });
    connect(r, room, ch.from, ch.at, !!o.main);
    return room;
  }

  // the main path
  const entry = addRoom(K.entry, [[0, 0, 0]], { main: true });
  L.main.push(entry.idx);
  let cur = entry;
  for (let l = 0; l < K.levels; l++) {
    const n = rint(rnd, K.main[l]);
    const pool = K.mainPool[Math.min(l, K.mainPool.length - 1)];
    for (let k = 0; k < n; k++) {
      const r = place(cur, pickW(rnd, pool), { main: true, bias: 0.8 });
      if (!r) return null;
      L.main.push(r.idx); cur = r;
    }
    if (l < K.levels - 1) {
      const pre = K.beforeStair && K.beforeStair[l];
      if (pre) { const r = place(cur, pre, { main: true, bias: 0.6 }); if (!r) return null; L.main.push(r.idx); cur = r; }
      const st = place(cur, 'stair', { main: true, bias: 0.6 });
      if (!st) return null;
      L.main.push(st.idx); cur = st;
    }
  }
  for (const t of K.end) {
    const r = place(cur, t, { main: true, bias: 0.5 });
    if (!r) return null;
    L.main.push(r.idx); cur = r;
  }
  // side branches off the main path
  const nb = rint(rnd, K.branches);
  const hosts = L.main.map((i) => L.rooms[i]).filter((r) => r.tpl !== 'stair' && TEMPLATES[r.tpl].role !== 'boss' && r.tpl !== 'keystone' && r.tpl !== 'seal');
  for (let b = 0; b < nb && hosts.length; b++) {
    let at = hosts[Math.floor(rnd() * hosts.length)];
    const depth = 1 + Math.floor(rnd() * K.branchDepth);
    for (let k = 0; k < depth; k++) {
      const r = place(at, pickW(rnd, K.sidePool), {});
      if (!r) break;
      at = r;
    }
  }
  const nRooms = L.rooms.length;
  if (nRooms < K.rooms[0] || nRooms > K.rooms[1]) return null;
  // loops: same-level neighbours not yet joined
  let loops = 0;
  const joined = new Set(L.edges.map((e) => `${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`));
  const pairs = [];
  for (const [key, idx] of occ) {
    const [i, j, l] = key.split(',').map(Number);
    const ra = L.rooms[idx];
    if (!LOOPABLE.has(ra.tpl) || !ra.cells.some((c) => c[0] === i && c[1] === j && c[2] === l)) continue;
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const ib = occ.get(ck(i + di, j + dj, l));
      if (ib === undefined || ib === idx) continue;
      const rb = L.rooms[ib];
      if (!LOOPABLE.has(rb.tpl) || !rb.cells.some((c) => c[0] === i + di && c[1] === j + dj && c[2] === l)) continue;
      const pk = `${Math.min(idx, ib)}-${Math.max(idx, ib)}`;
      if (joined.has(pk)) continue;
      pairs.push([ra, rb, [i, j, l], [i + di, j + dj, l], pk]);
    }
  }
  shuffle(rnd, pairs);
  for (const [ra, rb, ca, cb, pk] of pairs) {
    if (loops >= K.maxLoops) break;
    if (joined.has(pk) || rnd() >= K.loopP) continue;
    connect(ra, rb, ca, cb, false);
    joined.add(pk); loops++;
  }
  L.loops = loops;
  // locks along the main path
  const mainEdges = [];
  for (let k = 1; k < L.main.length; k++) {
    const a = L.main[k - 1], b = L.main[k];
    const e = L.edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (!e) return null;
    mainEdges.push(e);
  }
  const bossIdx = L.main.find((i) => TEMPLATES[L.rooms[i].tpl].role === 'boss');
  const goal = L.main[L.main.length - 1];
  const isBridge = (e) => !reach(L, 0, (x) => x !== e).has(goal);
  // the boss's door: the keystone opens when the boss falls
  const kroom = L.rooms.find((r) => r.tpl === 'keystone');
  if (kroom) {
    const be = mainEdges.find((e) => e.b === kroom.idx || e.a === kroom.idx);
    be.type = 'boss'; be.order = 1e9;
  }
  // the seal: the edge out of the seal room (a stair down), or for barrows a main edge into the deep end
  const lockOrder = [];
  const sealRoom = L.rooms.find((r) => r.tpl === 'seal');
  if (K.seal && rnd() < K.seal.p) {
    let se = null;
    if (sealRoom) se = mainEdges.find((e) => (e.a === sealRoom.idx || e.b === sealRoom.idx) && L.main.indexOf(e.a === sealRoom.idx ? e.b : e.a) > L.main.indexOf(sealRoom.idx));
    else {
      const cand = mainEdges.filter((e) => e.type === 'open' && isBridge(e) && e.b === bossIdx);
      se = cand.length ? cand[0] : null;
    }
    if (se && se.type === 'open' && isBridge(se)) {
      se.type = 'seal'; se.word = K.seal.word; lockOrder.push(se);
      if (K.seal.words) { se.words = K.seal.words.slice(); if (K.seal.quiet) se.quiet = true; }   // ACTS: a seal of two words (keystonemath.js)
    }
    else if (sealRoom) return null;
  }
  // key locks: bridges on the main path, not touching the boss or the keystone
  const nk = rnd() < K.keyLockP ? rint(rnd, K.keyLocks) : 0;
  const cands = mainEdges.filter((e) => e.type === 'open' && isBridge(e)
    && ![e.a, e.b].some((i) => ['boss', 'keystone'].includes(TEMPLATES[L.rooms[i].tpl].role) || L.rooms[i].tpl === 'keystone'));
  shuffle(rnd, cands);
  const keyEdges = cands.slice(0, nk);
  if (keyEdges.length < nk) return null;
  keyEdges.forEach((e, n) => { e.type = 'key'; e.key = `key${n + 1}`; lockOrder.push(e); });
  // order the locks as they come along the main path
  const pos = (e) => mainEdges.indexOf(e);
  lockOrder.sort((a, b) => pos(a) - pos(b));
  lockOrder.forEach((e, n) => { e.order = n; });
  // what opens each lock lies before it: keys on a pedestal, the seal's word cut into a wall
  const used = new Set();
  for (const e of lockOrder) {
    const region = reach(L, 0, (x) => !(x.type !== 'open' && (x.order ?? -1) >= e.order));
    const dist = bfsDepth(L, 0, (x) => !(x.type !== 'open' && (x.order ?? -1) >= e.order));
    let rooms = [...region].map((i) => L.rooms[i]).filter((r) => r.idx !== 0 && r.tpl !== 'stair' && !used.has(r.idx));
    const side = rooms.filter((r) => !r.main);
    if (side.length) rooms = side;
    if (!rooms.length) rooms = [...region].map((i) => L.rooms[i]).filter((r) => r.tpl !== 'stair' && !used.has(r.idx));
    if (!rooms.length) return null;
    rooms.sort((a, b) => (dist.get(b.idx) - dist.get(a.idx)) || (a.idx - b.idx));
    const host = rooms[0];
    used.add(host.idx);
    if (e.type === 'key') { host.key = e.key; L.keys.push({ key: e.key, room: host.idx, edge: e.idx }); }
    else if (!e.words) { host.inscription = e.word; L.seals.push({ word: e.word, room: host.idx, edge: e.idx }); }
    else {
      // ACTS (keystonemath.js): each word of a two-word seal on its own wall before it, the deepest rooms first
      const more = [...rooms, ...[...region].map((i) => L.rooms[i]).filter((r) => r.idx !== 0 && r.tpl !== 'stair').sort((a, b) => (dist.get(b.idx) - dist.get(a.idx)) || (a.idx - b.idx))];
      for (let k = 0; k < e.words.length; k++) {
        const h = k === 0 ? host : more.find((r) => !used.has(r.idx));
        if (!h) return null;
        used.add(h.idx);
        h.inscription = e.words[k]; L.seals.push({ word: e.words[k], room: h.idx, edge: e.idx });
      }
    }
  }
  // the ways out
  L.exits.push({ kind: 'entrance', room: 0 });
  if (K.lift && kroom) L.exits.push({ kind: 'lift', room: kroom.idx });
  if (!solvable(L).ok) return null;
  return L;
}

// Rooms reachable from room `from` through edges that pass(e).
export function reach(L, from, pass = () => true) {
  const seen = new Set([from]), q = [from];
  while (q.length) {
    const r = q.shift();
    for (const e of L.edges) {
      if (!pass(e)) continue;
      const o = e.a === r ? e.b : e.b === r ? e.a : -1;
      if (o >= 0 && !seen.has(o)) { seen.add(o); q.push(o); }
    }
  }
  return seen;
}
function bfsDepth(L, from, pass) {
  const d = new Map([[from, 0]]), q = [from];
  while (q.length) {
    const r = q.shift();
    for (const e of L.edges) {
      if (!pass(e)) continue;
      const o = e.a === r ? e.b : e.b === r ? e.a : -1;
      if (o >= 0 && !d.has(o)) { d.set(o, d.get(r) + 1); q.push(o); }
    }
  }
  return d;
}
// Play the dungeon through: walk what is open, pick up keys, learn words, open what
// they open, kill the boss (its door opens). ok when every room is reached.
// state (optional): { opened: Set of edge idx already open }.
export function solvable(L, state = null) {
  const keys = new Set(), words = new Set(), open = new Set(state && state.opened ? state.opened : []);
  let boss = false, steps = 0;
  const bossRoom = L.rooms.find((r) => TEMPLATES[r.tpl].role === 'boss');
  for (;;) {
    const pass = (e) => e.type === 'open' || open.has(e.idx);
    const got = reach(L, 0, pass);
    let changed = false;
    for (const i of got) {
      const r = L.rooms[i];
      if (r.key && !keys.has(r.key)) { keys.add(r.key); changed = true; }
      if (r.inscription && !words.has(r.inscription)) { words.add(r.inscription); changed = true; }
      if (bossRoom && i === bossRoom.idx && !boss) { boss = true; changed = true; }
    }
    for (const e of L.edges) {
      if (open.has(e.idx) || e.type === 'open') continue;
      if (!got.has(e.a) && !got.has(e.b)) continue;
      const ok = (e.type === 'key' && keys.has(e.key)) || (e.type === 'seal' && (e.words ? e.words.every((w) => words.has(w)) : (words.has(e.word) || e.word === 'HUSH'))) || (e.type === 'boss' && boss);   // ACTS: two-word seals want both
      if (ok) { open.add(e.idx); changed = true; }
    }
    if (!changed || ++steps > 64) {
      return { ok: got.size === L.rooms.length, reached: got.size, keys: [...keys], words: [...words] };
    }
  }
}
// A key is never behind its own door: the room holding a lock's key (or a seal's
// word) is reachable with that lock (and every later lock) shut.
export function keysBeforeLocks(L) {
  for (const e of L.edges) {
    if (e.type !== 'key' && e.type !== 'seal') continue;
    const region = reach(L, 0, (x) => !(x.type !== 'open' && (x.order ?? -1) >= e.order));
    if (e.type === 'seal' && e.words) {   // ACTS: every word of a two-word seal before it
      for (const w of e.words) { const h = L.seals.find((x) => x.edge === e.idx && x.word === w); if (!h || !region.has(h.room)) return false; }
      continue;
    }
    const host = e.type === 'key' ? L.rooms.find((r) => r.key === e.key) : L.rooms.find((r) => r.inscription === e.word);
    if (!host) return false;
    if (!region.has(host.idx)) return false;
  }
  return true;
}

// ---------- geometry (local frame, metres) ----------
// A box: { c: [x, y, z] centre, h: [hx, hy, hz] half-sizes, mode: 'sub' | 'add', tag }.
const STEP_RUN = 0.5, STEP_RISE = 0.38;     // stair steps (see the header)
const RAMP_RUN = 0.7, RAMP_RISE = 0.4;      // the way in: ~30 deg
const RAMP_W = 3, RAMP_H = 3.2;
export const floorY = (y0, level) => y0 - level * LEVEL;
// The interior box of a room (lower corner, upper corner).
export function roomBox(L, r, y0) {
  const t = TEMPLATES[r.tpl], fy = floorY(y0, r.level);
  if (r.tpl === 'stair') {
    const ix = r.inCell[0] * CELL, iz = r.inCell[1] * CELL;
    return { x0: ix - t.w / 2, x1: ix + t.w / 2, y0: fy, y1: fy + t.h, z0: iz - t.d / 2, z1: iz + t.d / 2 };
  }
  return { x0: r.x - t.w / 2, x1: r.x + t.w / 2, y0: fy, y1: fy + t.h, z0: r.z - t.d / 2, z1: r.z + t.d / 2 };
}
const boxFrom = (x0, y0, z0, x1, y1, z1, mode, tag) => ({ c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], mode, tag });
// The doorway between the two cells of edge e: { x0..z1 box, axis 'x' | 'z', mid (the wall plane), y }.
export function doorBox(L, e, y0) {
  const st = STYLE[L.style];
  const a = L.rooms[e.a], b = L.rooms[e.b];
  const di = e.cb[0] - e.ca[0], dj = e.cb[1] - e.ca[1];
  const fy = floorY(y0, e.ca[2]);
  const ba = cellBox(L, a, e.ca, y0), bb = cellBox(L, b, e.cb, y0);
  const half = st.doorW / 2;
  if (di !== 0) {
    const zc = e.ca[1] * CELL;
    const xa = di > 0 ? ba.x1 : ba.x0, xb = di > 0 ? bb.x0 : bb.x1;
    const x0 = Math.min(xa, xb) - 0.3, x1 = Math.max(xa, xb) + 0.3;
    return { x0, x1, y0: fy, y1: fy + st.doorH, z0: zc - half, z1: zc + half, axis: 'x', mid: (e.ca[0] + e.cb[0]) / 2 * CELL, lat: zc, y: fy, sign: di };
  }
  const xc = e.ca[0] * CELL;
  const za = dj > 0 ? ba.z1 : ba.z0, zb = dj > 0 ? bb.z0 : bb.z1;
  const z0 = Math.min(za, zb) - 0.3, z1 = Math.max(za, zb) + 0.3;
  return { x0: xc - half, x1: xc + half, y0: fy, y1: fy + st.doorH, z0, z1, axis: 'z', mid: (e.ca[1] + e.cb[1]) / 2 * CELL, lat: xc, y: fy, sign: dj };
}
// The part of room r's box that faces cell c (for a stair: its landing in that cell).
function cellBox(L, r, c, y0) {
  if (r.tpl === 'stair') {
    const t = TEMPLATES.stair, fy = floorY(y0, c[2]);
    return { x0: c[0] * CELL - t.w / 2, x1: c[0] * CELL + t.w / 2, y0: fy, y1: fy + t.h, z0: c[1] * CELL - t.d / 2, z1: c[1] * CELL + t.d / 2 };
  }
  return roomBox(L, r, y0);
}
// The plug that holds a shut door: a 1 m thick slab of rock across the doorway (an add op).
export function plugBox(L, e, y0) {
  const st = STYLE[L.style], d = doorBox(L, e, y0);
  const hw = st.doorW / 2 + 0.3, hh = st.doorH + 0.3;
  if (d.axis === 'x') return boxFrom(d.mid - 0.5, d.y - 0.3, d.lat - hw, d.mid + 0.5, d.y + hh, d.lat + hw, 'add', `plug:${e.idx}`);
  return boxFrom(d.lat - hw, d.y - 0.3, d.mid - 0.5, d.lat + hw, d.y + hh, d.mid + 0.5, 'add', `plug:${e.idx}`);
}
// The stair's steps: boxes, each over its own step and the two next ones down
// (so the union is a staircase, the deepest box wins under every step, and every
// box is over 1 m long: opSize >= 0.5, seen by the 0.5 m and 1 m chunks).
export function stairBoxes(r, y0) {
  const t = TEMPLATES.stair, out = [];
  const [di, dj] = r.dir, fy = floorY(y0, r.level);
  const s0 = t.w / 2, s1 = CELL - t.w / 2;
  const n = Math.ceil(LEVEL / STEP_RISE - 1e-9), run = (s1 - s0) / n, rise = LEVEL / n;
  const ox = r.inCell[0] * CELL, oz = r.inCell[1] * CELL;
  for (let k = 0; k < n; k++) {
    const a = s0 + k * run - (k === 0 ? 0.3 : 0), b = Math.max(a + 1.0, Math.min(s1 + 0.3, s0 + (k + 3) * run));   // the last ones run on into the landing (same floor)
    const f = fy - (k + 1) * rise;
    const lo = Math.min(a, b), hi = Math.max(a, b), hw = 1.5;
    if (di !== 0) {
      const xa = ox + di * lo, xb = ox + di * hi;
      out.push(boxFrom(Math.min(xa, xb), f, oz - hw, Math.max(xa, xb), f + RAMP_H, oz + hw, 'sub', `stair:${r.idx}:${k}`));
    } else {
      const za = oz + dj * lo, zb = oz + dj * hi;
      out.push(boxFrom(ox - hw, f, Math.min(za, zb), ox + hw, f + RAMP_H, Math.max(za, zb), 'sub', `stair:${r.idx}:${k}`));
    }
  }
  return out;
}
// The way in: from the entry's south wall up at ~30 deg until it meets the ground.
// ground(x, z) -> local height of the surface. Returns { boxes, mouth: [x, y, z], steps, path }.
export function rampBoxes(L, y0, ground, maxSteps = 90) {
  const r = L.rooms[0], b = roomBox(L, r, y0), out = [], path = [];
  const zw = b.z0, fy = b.y0;
  let k = 0, mouth = null;
  for (; k < maxSteps; k++) {
    const f = fy + k * RAMP_RISE;
    const za = zw - (k - 1) * RAMP_RUN + (k === 0 ? 0.3 : 0), zb = zw - (k + 1) * RAMP_RUN;
    out.push(boxFrom(-RAMP_W / 2, f, zb, RAMP_W / 2, f + RAMP_H, za, 'sub', `ramp:${k}`));
    const zm = zw - (k + 0.5) * RAMP_RUN;
    path.push([0, f, zm]);
    const g = ground(0, zm);
    if (f >= g - 0.15) { mouth = [0, Math.max(f, g), zm]; break; }
  }
  if (!mouth) mouth = [0, fy + k * RAMP_RISE, zw - k * RAMP_RUN];
  return { boxes: out, mouth, steps: out.length, path };
}
// The lift shaft (Keystone): from the room's ceiling to 1.5 m under the ground.
export function liftSpot(L, r, y0) {
  const b = roomBox(L, r, y0);
  return { x: b.x1 - 2.2, z: b.z1 - 2.2, floor: b.y0 };
}
export function liftBox(L, r, y0, ground) {
  const s = liftSpot(L, r, y0), b = roomBox(L, r, y0);
  const top = ground(s.x, s.z) - 1.5;
  if (!(top > b.y1 + 1)) return null;
  return boxFrom(s.x - 1.2, b.y1 - 0.5, s.z - 1.2, s.x + 1.2, top, s.z + 1.2, 'sub', 'lift');
}
// Every box the dungeon carves, in order: rooms, pillars (left standing), basins,
// doors, stairs, the way in, pits, the lift, then the plugs of doors still shut.
// opened: Set of edge idx already open (their plug is left out). ground: see rampBoxes.
export function carveBoxes(L, y0, ground, opened = new Set(), traps = []) {
  const out = [];
  for (const r of L.rooms) {
    const t = TEMPLATES[r.tpl];
    if (r.tpl === 'stair') {
      const ib = roomBox(L, r, y0);
      out.push(boxFrom(ib.x0, ib.y0, ib.z0, ib.x1, ib.y1, ib.z1, 'sub', `room:${r.idx}`));
      const oc = r.outCell, fy = floorY(y0, oc[2]);
      out.push(boxFrom(oc[0] * CELL - t.w / 2, fy, oc[1] * CELL - t.d / 2, oc[0] * CELL + t.w / 2, fy + t.h, oc[1] * CELL + t.d / 2, 'sub', `room:${r.idx}:low`));
      out.push(...stairBoxes(r, y0));
      continue;
    }
    const b = roomBox(L, r, y0);
    out.push(boxFrom(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, 'sub', `room:${r.idx}`));
    if (t.basin) out.push(boxFrom(b.x0 + t.basin.inset, b.y0 - t.basin.depth, b.z0 + t.basin.inset, b.x1 - t.basin.inset, b.y0 + 0.5, b.z1 - t.basin.inset, 'sub', `basin:${r.idx}`));
    for (const [px, pz] of t.pillars || []) out.push(boxFrom(r.x + px - t.pr, b.y0 - 0.5, r.z + pz - t.pr, r.x + px + t.pr, b.y1 + 0.5, r.z + pz + t.pr, 'add', `pillar:${r.idx}`));
  }
  for (const e of L.edges) { const d = doorBox(L, e, y0); out.push(boxFrom(d.x0, d.y0, d.z0, d.x1, d.y1, d.z1, 'sub', `door:${e.idx}`)); }
  out.push(...rampBoxes(L, y0, ground).boxes);
  for (const tr of traps) if (tr.kind === 'pit') {
    const r = L.rooms[tr.room], fy = floorY(y0, r.level);
    out.push(boxFrom(r.x + tr.x - 1, fy - PIT_DEPTH, r.z + tr.z - 1, r.x + tr.x + 1, fy + 0.3, r.z + tr.z + 1, 'sub', `pit:${tr.id}`));
  }
  for (const x of L.exits) if (x.kind === 'lift') { const lb = liftBox(L, L.rooms[x.room], y0, ground); if (lb) out.push(lb); }
  for (const e of L.edges) if (e.type !== 'open' && !opened.has(e.idx)) out.push(plugBox(L, e, y0));
  return out;
}
// The bounds of a set of boxes (local).
export function boundsOf(boxes) {
  const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (const x of boxes) {
    b.x0 = Math.min(b.x0, x.c[0] - x.h[0]); b.x1 = Math.max(b.x1, x.c[0] + x.h[0]);
    b.y0 = Math.min(b.y0, x.c[1] - x.h[1]); b.y1 = Math.max(b.y1, x.c[1] + x.h[1]);
    b.z0 = Math.min(b.z0, x.c[2] - x.h[2]); b.z1 = Math.max(b.z1, x.c[2] + x.h[2]);
  }
  return b;
}
// The deepest the rooms may start: the lowest ground over the footprint, less the
// style's cover and the tallest room of the top level. ground(x, z) local.
export function chooseY0(L, ground) {
  let gMin = Infinity, hMax = 0;
  const pad = CELL / 2 + 1;
  for (const r of L.rooms) {
    for (const c of r.occ) {
      const cx = c[0] * CELL, cz = c[1] * CELL;
      for (const [ox, oz] of [[0, 0], [-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]]) gMin = Math.min(gMin, ground(cx + ox, cz + oz));
    }
    if (r.level === 0) hMax = Math.max(hMax, TEMPLATES[r.tpl].h);
  }
  return gMin - STYLE[L.style].cover - hMax;
}

// ---------- traps ----------
// Founder vents breathe the Gloam (the Heard meter climbs while you stand in it);
// pressure plates bring stones down from the ceiling (physics bodies); pits are
// 1.6 m deep under a false floor (jump 4 m/s at 7.8 m/s2 lifts the feet ~1 m, and
// the 0.72 m step does the rest: you can climb out).
export const PIT_DEPTH = 1.6;
export const TRAPS = {
  pit:   { r: 1.0, hurt: [6, 10] },
  plate: { r: 0.6, stones: 3, stoneR: [0.14, 0.2], hurt: [8, 14], rearm: 0 },
  vent:  { r: 1.6, heardPerS: 0.8, warnS: 1.2 },
};
export const TRAP_TABLE = {
  barrow:  { barrow_passage: [['pit', 1], ['plate', 1]], barrow_crypt: [['plate', 1]], chance: 0.28 },
  founder: { corridor: [['pit', 2], ['plate', 2]], crossing: [['plate', 2], ['vent', 1]], pillared: [['vent', 2], ['plate', 1]],
    cistern: [['vent', 1]], crypt: [['plate', 1]], seal: [['vent', 1]], chance: 0.45 },
};
export function rollTraps(L) {
  const rnd = rng(hashStr(`traps|${L.kind}|${L.seed}`)), T = TRAP_TABLE[L.style], out = [];
  for (const r of L.rooms) {
    if (r.idx === 0 || r.key || r.inscription) continue;
    const tab = T[r.tpl];
    if (!tab) { rnd(); continue; }
    if (rnd() >= T.chance) continue;
    const kind = pickW(rnd, tab), t = TEMPLATES[r.tpl];
    // pits in the middle of a passage; plates and vents off the middle line
    let x = 0, z = 0;
    if (kind !== 'pit') {
      const mx = Math.max(0, t.w / 2 - 1.2), mz = Math.max(0, t.d / 2 - 1.2);
      x = (rnd() * 2 - 1) * mx; z = (rnd() * 2 - 1) * mz;
      for (const [px, pz] of t.pillars || []) if (Math.hypot(px - x, pz - z) < t.pr + 1) { x = 0; z = 0; }
    }
    out.push({ id: `t${r.idx}`, room: r.idx, kind, x: +x.toFixed(2), z: +z.toFixed(2) });
  }
  return out;
}

// ---------- creatures ----------
// What lives in each room: by kind and how deep (the Keystone: the Heard and
// their bound dead on the top level, Choir things below). Counts by template.
export const SPAWNS = {
  barrow: [[['wight', 4], ['giant_spider', 1]]],
  keystone: [
    [['heard_cantor', 2], ['wight', 3]],
    [['choir_stalker', 3], ['wight', 1], ['mi_go', 1]],
    [['choir_stalker', 2], ['mi_go', 2], ['star_spawn', 0.3]],
  ],
};
export const SPAWN_COUNT = {
  corridor: [0, 1], crossing: [1, 2], pillared: [2, 3], crypt: [1, 2], cistern: [1, 2], seal: [1, 2], treasury: [1, 1],
  entry: [0, 0], stair: [0, 0], keystone: [0, 0], boss: [2, 2],
  barrow_hall: [0, 1], barrow_passage: [0, 1], barrow_crypt: [1, 2], barrow_lord: [0, 1],
};
// The boss: a named creature with more life and its own pattern (dungeons.js).
export const BOSSES = {
  keystone: { creature: 'heard_cantor', scale: 1.22, hpMul: 2.4, name: 'turnedWarden', summon: 'wight', summonS: [15, 9], summonCap: 3, castCdMax: [8, 3.2] },
  barrow: { creature: 'wight', scale: 1.15, hpMul: 1.4, name: 'barrowLord', summon: null },
};
export function rollSpawns(L) {
  const rnd = rng(hashStr(`spawns|${L.kind}|${L.seed}`)), out = [];
  const tabs = spawnTable(L);   // ATLAS: by the province's tier and region when the site has them (else SPAWNS)
  for (const r of L.rooms) {
    const t = TEMPLATES[r.tpl], range = SPAWN_COUNT[r.tpl] || [0, 1];
    const n = rint(rnd, range) + (L.kind === 'keystone' && r.level > 0 && rnd() < 0.3 ? 1 : 0) + (L.tier > 1 && rnd() < tierExtraP(L.tier) ? 1 : 0);   // ATLAS: tierExtraP
    const pool = tabs[Math.min(r.level, tabs.length - 1)];
    const bossRoom = t.role === 'boss';
    for (let k = 0; k < (bossRoom ? range[0] : n); k++) {
      const c = bossRoom && BOSSES[L.kind] && BOSSES[L.kind].summon ? BOSSES[L.kind].summon : pickW(rnd, pool);
      const p = spotIn(t, rnd);
      out.push({ id: `s${r.idx}_${k}`, room: r.idx, creature: c, x: p[0], z: p[1] });
    }
    if (bossRoom && BOSSES[L.kind]) out.push({ id: `boss`, room: r.idx, creature: BOSSES[L.kind].creature, x: 0, z: t.d / 4, boss: true });
  }
  return out;
}
function spotIn(t, rnd) {
  for (let k = 0; k < 8; k++) {
    const x = (rnd() * 2 - 1) * Math.max(0, t.w / 2 - 1.2), z = (rnd() * 2 - 1) * Math.max(0, t.d / 2 - 1.2);
    if (!(t.pillars || []).some(([px, pz]) => Math.hypot(px - x, pz - z) < t.pr + 1.2)) return [+x.toFixed(2), +z.toFixed(2)];
  }
  return [0, 0];
}

// ---------- chests ----------
export const CHESTS = {
  treasury: [2, 3], crypt: [0, 1], barrow_crypt: [0, 1], barrow_lord: [1, 1], keystone: [1, 1], seal: [0, 0],
};
export function rollChests(L) {
  const rnd = rng(hashStr(`chests|${L.kind}|${L.seed}`)), out = [];
  for (const r of L.rooms) {
    const range = CHESTS[r.tpl];
    if (!range) continue;
    const t = TEMPLATES[r.tpl];
    let n = rint(rnd, range);
    if (r.tpl === 'crypt' || r.tpl === 'barrow_crypt') n = rnd() < 0.35 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      // against the wall away from the room's centre, facing in
      const side = (k + Math.floor(rnd() * 4)) % 4, along = (rnd() * 2 - 1) * 0.6;
      const hx = t.w / 2 - 0.7, hz = t.d / 2 - 0.7;
      const x = side === 0 ? along * hx : side === 1 ? hx : side === 2 ? along * hx : -hx;
      const z = side === 0 ? hz : side === 1 ? along * hz : side === 2 ? -hz : along * hz;
      const yaw = side === 0 ? Math.PI : side === 1 ? -Math.PI / 2 : side === 2 ? 0 : Math.PI / 2;
      out.push({ id: `c${r.idx}_${k}`, room: r.idx, x: +x.toFixed(2), z: +z.toFixed(2), yaw, tier: r.tpl === 'keystone' ? 'reliquary' : L.style === 'barrow' ? 'folk' : 'founder' });
    }
  }
  return out;
}
// ---------- ATLAS kinds (slice 3: atlasmath.js places these over the whole moon; ATLAS.md) ----------
// Founder vaults (two levels behind a seal of BIND), Heard catacombs under the
// cult's shrines (a nave for the Cantor who keeps it, a seal of SEVER now and
// then), ringfall pits, lava tubes and tidal rifts (natural caves: bare rock,
// `bare` tells dungeons.js to leave out the barrows' timber and the Founders'
// pillar casings). Barrows keep their own kind. Who lives in them follows the
// province's danger tier and region (spawnTable), what they hold its item
// level (chestIlvl's tier term). Cave rooms keep the barrow's door size (2 x 2.4 m:
// a natural passage a person walks upright) and a 3.5 m roof of rock.
Object.assign(TEMPLATES, {
  nave:         { w: 10, d: 10, h: 5.4, pillars: [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]], pr: 0.45, role: 'boss', style: 'founder' },
  cave_mouth:   { w: 7, d: 8, h: 3.4, role: 'entry', style: 'barrow' },
  cave_passage: { w: 3, d: 3, h: 2.8, spine: true, style: 'barrow' },
  cave_gallery: { w: 8, d: 9, h: 3.6, style: 'barrow' },
  cave_hall:    { w: 10, d: 10, h: 5, pillars: [[-2.4, 1.8], [2.8, -2.2]], pr: 0.8, style: 'barrow' },
  cave_den:     { w: 9, d: 10, h: 4.4, role: 'boss', style: 'barrow' },
});
const CAVE_MAIN = [['cave_passage', 3], ['cave_gallery', 2], ['cave_hall', 1]];
const CAVE_SIDE = [['cave_gallery', 2], ['cave_passage', 1]];
Object.assign(KINDS, {
  founder_vault: {
    style: 'founder', levels: 2, rooms: [7, 14], entry: 'entry',
    main: [[2, 3], [1, 2]], beforeStair: ['seal'], end: ['boss', 'treasury'],
    mainPool: [[['corridor', 3], ['crossing', 2], ['pillared', 2], ['crypt', 1]], [['crossing', 2], ['cistern', 2], ['corridor', 2]]],
    sidePool: [['crypt', 3], ['treasury', 1], ['pillared', 1], ['corridor', 1]],
    branches: [1, 3], branchDepth: 1, loopP: 0.3, maxLoops: 1,
    keyLocks: [0, 1], keyLockP: 0.5, seal: { p: 1, word: 'BIND' }, ilvl: 22, levelIlvl: 3,
  },
  heard_catacomb: {
    style: 'founder', levels: 1, rooms: [5, 9], entry: 'entry',
    main: [[2, 3]], end: ['nave'],
    mainPool: [[['corridor', 2], ['crypt', 3], ['crossing', 1]]],
    sidePool: [['crypt', 3], ['treasury', 1]],
    branches: [1, 3], branchDepth: 1, loopP: 0.25, maxLoops: 1,
    keyLocks: [0, 1], keyLockP: 0.4, seal: { p: 0.5, word: 'SEVER' }, ilvl: 20, levelIlvl: 0,
  },
  ringfall_pit: {
    style: 'barrow', bare: true, levels: 2, rooms: [5, 10], entry: 'cave_mouth',
    main: [[1, 2], [1, 2]], end: ['cave_den'],
    mainPool: [[['cave_passage', 2], ['cave_gallery', 2]], [['cave_hall', 2], ['cave_gallery', 1], ['cave_passage', 1]]],
    sidePool: CAVE_SIDE, branches: [1, 2], branchDepth: 1, loopP: 0, maxLoops: 0,
    keyLocks: [0, 0], keyLockP: 0, seal: null, ilvl: 30, levelIlvl: 3,
  },
  lava_tube: {
    style: 'barrow', bare: true, levels: 1, rooms: [4, 8], entry: 'cave_mouth',
    main: [[2, 4]], end: ['cave_den'], mainPool: [CAVE_MAIN], sidePool: CAVE_SIDE,
    branches: [0, 2], branchDepth: 1, loopP: 0, maxLoops: 0, keyLocks: [0, 0], keyLockP: 0, seal: null, ilvl: 16, levelIlvl: 0,
  },
  tidal_rift: {
    style: 'barrow', bare: true, levels: 2, rooms: [5, 10], entry: 'cave_mouth',
    main: [[1, 2], [1, 2]], end: ['cave_den'],
    mainPool: [[['cave_passage', 2], ['cave_gallery', 1]], [['cave_hall', 2], ['cave_gallery', 1]]],
    sidePool: CAVE_SIDE, branches: [1, 2], branchDepth: 1, loopP: 0, maxLoops: 0,
    keyLocks: [0, 0], keyLockP: 0, seal: null, ilvl: 18, levelIlvl: 3,
  },
});
// who lives there, per level, at low / middle / high danger (tiers 1-3, 4-6, 7-10), and per region
export const ATLAS_SPAWNS = {
  barrow: [[[['wight', 4], ['giant_spider', 1]]], [[['wight', 4], ['giant_spider', 2], ['troll', 0.3]]], [[['wight', 3], ['troll', 1], ['choir_stalker', 1]]]],
  founder_vault: [
    [[['wight', 3], ['heard_cantor', 1]], [['wight', 2], ['choir_stalker', 1]]],
    [[['wight', 3], ['heard_cantor', 2]], [['choir_stalker', 3], ['mi_go', 1]]],
    [[['heard_cantor', 2], ['choir_stalker', 2]], [['choir_stalker', 2], ['mi_go', 2], ['star_spawn', 0.5]]],
  ],
  heard_catacomb: [[[['heard_cantor', 2], ['wight', 3]]], [[['heard_cantor', 3], ['wight', 2], ['choir_stalker', 0.5]]], [[['heard_cantor', 3], ['choir_stalker', 2], ['mi_go', 0.5]]]],
  ringfall_pit: [
    [[['giant_spider', 2], ['wolf', 1]], [['giant_spider', 2], ['choir_stalker', 0.5]]],
    [[['giant_spider', 2], ['choir_stalker', 1]], [['choir_stalker', 2], ['mi_go', 1]]],
    [[['choir_stalker', 2], ['mi_go', 1]], [['mi_go', 2], ['star_spawn', 0.6], ['shoggoth', 0.2]]],
  ],
  lava_tube: [[[['giant_spider', 2], ['troll', 0.3]]], [[['giant_spider', 2], ['troll', 1]]], [[['troll', 2], ['choir_stalker', 1]]]],
  tidal_rift: [
    [[['giant_spider', 2], ['wight', 1]], [['giant_spider', 1], ['troll', 0.5]]],
    [[['giant_spider', 1], ['troll', 1]], [['troll', 1], ['choir_stalker', 1]]],
    [[['troll', 1], ['choir_stalker', 2]], [['choir_stalker', 2], ['mi_go', 1], ['star_spawn', 0.4]]],
  ],
};
// the Far Side and the poles lean to the Choir's things (GAME.md 3: the far side is endgame)
const REGION_EXTRA = { far: ['choir_stalker', 1.2], pole: ['mi_go', 0.6] };
export const tierBandOf = (tier) => (!(tier > 0) ? 0 : tier <= 3 ? 0 : tier <= 6 ? 1 : 2);
// The table rollSpawns reads for layout L (L.tier and L.region are set by dungeons.js from the site)
export function spawnTable(L) {
  const T = ATLAS_SPAWNS[L.kind];
  if (!T || !(L.tier > 0)) return SPAWNS[L.kind] || SPAWNS.barrow;
  const band = T[tierBandOf(L.tier)];
  const extra = REGION_EXTRA[L.region];
  return extra && L.tier >= 4 ? band.map((pool) => [...pool, extra]) : band;
}
// one more creature in a room now and then as the danger rises
export const tierExtraP = (tier) => (tier > 0 ? Math.min(0.5, (tier - 1) * 0.06) : 0);
Object.assign(BOSSES, {
  founder_vault: { creature: 'heard_cantor', scale: 1.18, hpMul: 2.0, name: 'vaultWarden', summon: 'wight', summonS: [18, 11], summonCap: 2, castCdMax: [9, 4] },
  heard_catacomb: { creature: 'heard_cantor', scale: 1.15, hpMul: 1.8, name: 'catacombCantor', summon: 'wight', summonS: [20, 12], summonCap: 2, castCdMax: [9, 4.5] },
  ringfall_pit: { creature: 'choir_stalker', scale: 1.2, hpMul: 1.8, name: 'pitBrood', summon: null },
  lava_tube: { creature: 'troll', scale: 1.12, hpMul: 1.5, name: 'tubeTroll', summon: null },
  tidal_rift: { creature: 'troll', scale: 1.15, hpMul: 1.6, name: 'riftTroll', summon: null },
});
Object.assign(CHESTS, { nave: [1, 1], cave_den: [1, 1], cave_gallery: [0, 1], cave_hall: [0, 1] });
Object.assign(SPAWN_COUNT, { nave: [2, 2], cave_mouth: [0, 1], cave_passage: [0, 1], cave_gallery: [1, 2], cave_hall: [2, 3], cave_den: [1, 1] });
TRAP_TABLE.founder.nave = [['vent', 1]];
// the item level a province's danger adds (+2 a tier above the first: tier 10 = +18)
export const tierIlvl = (tier) => (tier > 1 ? Math.round((tier - 1) * 2) : 0);
// ---------- end ATLAS kinds ----------

// The item level of what a room holds: the kind's base, its level, the distance
// from the waystation and the Gloam (lootmath.js gives the same km/Gloam rule to kills).
export function chestIlvl(kind, level, kmFromWaystation = 0, gloam = 0, tier = 0) {   // ATLAS: tier (the province's danger, 0 = none)
  const K = KINDS[kind] || KINDS.barrow;
  const km = Math.min(8, Math.floor(Math.max(0, kmFromWaystation) / 2));
  const g = clamp((gloam - 0.4) / 0.6, 0, 1) * 8;
  return clamp(Math.round(K.ilvl + level * K.levelIlvl + km + g + tierIlvl(tier)), 1, 60);   // ATLAS: + tierIlvl
}

// ---------- the route a player walks (smoke runs, tests) ----------
// Local points from the mouth of the way in to room `to` (default: the boss's room),
// through the doors of the shortest way (every door counted open).
export function route(L, y0, ground, to = null) {
  const target = to ?? L.rooms.find((r) => TEMPLATES[r.tpl].role === 'boss').idx;
  const prev = new Map([[0, null]]), q = [0];
  while (q.length) {
    const r = q.shift();
    if (r === target) break;
    for (const e of L.edges) {
      const o = e.a === r ? e.b : e.b === r ? e.a : -1;
      if (o >= 0 && !prev.has(o)) { prev.set(o, { from: r, e }); q.push(o); }
    }
  }
  const chain = [];
  for (let r = target; r !== 0; r = prev.get(r).from) chain.unshift(prev.get(r));
  const pts = [];
  const ramp = rampBoxes(L, y0, ground);
  for (let k = ramp.path.length - 1; k >= 0; k--) pts.push(ramp.path[k]);
  const centre = (r, c) => {
    if (r.tpl === 'stair') return [c[0] * CELL, floorY(y0, c[2]), c[1] * CELL];
    const t = TEMPLATES[r.tpl];
    return [r.x, floorY(y0, r.level) - (t.basin ? t.basin.depth : 0), r.z];
  };
  pts.push(centre(L.rooms[0], [0, 0, 0]));
  for (const { from, e } of chain) {
    const a = L.rooms[from], bIdx = e.a === from ? e.b : e.a, b = L.rooms[bIdx];
    const ca = e.a === from ? e.ca : e.cb, cb = e.a === from ? e.cb : e.ca;
    const pa = centre(a, ca);
    pts.push(pa);
    const d = doorBox(L, e, y0);
    pts.push(d.axis === 'x' ? [d.mid, d.y, d.lat] : [d.lat, d.y, d.mid]);
    const pb = centre(b, cb);
    pts.push(pb);
    if (b.tpl === 'stair') {   // down the steps to the lower landing
      const [di, dj] = b.dir, n = Math.ceil(LEVEL / STEP_RISE - 1e-9);
      const s0 = TEMPLATES.stair.w / 2, s1 = CELL - TEMPLATES.stair.w / 2, run = (s1 - s0) / n, rise = LEVEL / n;
      const fy = floorY(y0, b.level);
      for (let k = 0; k < n; k++) { const s = s0 + (k + 0.5) * run; pts.push([pb[0] + di * s, fy - (k + 1) * rise, pb[2] + dj * s]); }
      pts.push(centre(b, b.outCell));
    }
  }
  return pts;
}

// ---------- placement ----------
// o: { ws: unit direction of the waystation, seed (uint), sample(dir) -> [ground m, water m], R }.
// Returns [{ id, kind, dir, seed, dist, name }]: keystone_1 6-12 km from the
// waystation towards the Far Side (away from the sub-Ithrax point, +X), on dry,
// fairly flat land; barrow_1..3 0.5-3 km away in any direction, 450 m apart.
export const PLACE = { KEY_MIN: 6000, KEY_MAX: 12000, KEY_SPREAD: 0.6, BARROW_MIN: 500, BARROW_MAX: 3000, BARROW_N: 3, BARROW_SEP: 450, DRY: 1.0, TRIES: 64 };
export function awayFromIthrax(ws) {
  // the tangent at ws of -X (towards the Far Side), as (x along E, z along N) of frameOf(ws)
  const f = frameOf(ws);
  const tx = -f.E[0], tz = -f.N[0];
  const l = Math.hypot(tx, tz);
  return l > 1e-9 ? [tx / l, tz / l] : [0, 1];
}
function siteOk(o, dir, ring, maxSpread) {
  let hMin = Infinity, hMax = -Infinity;
  for (const [x, z] of ring) {
    const d = x || z ? offsetDir(dir, x, z, o.R) : dir;
    const s = o.sample(d);
    const h = s[0], w = s[1];
    if (!Number.isFinite(h) || h < 0.5 || (Number.isFinite(w) && w > h - PLACE.DRY)) return null;
    hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
  }
  return hMax - hMin <= maxSpread ? { spread: hMax - hMin } : null;
}
const KEY_RING = [[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20], [0, -30], [30, 30], [-30, 30], [30, -30], [-30, -30]];
const BARROW_RING = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [0, -14]];
export function placeSites(o) {
  const rnd = rng(o.seed >>> 0), out = [];
  const [ax, az] = awayFromIthrax(o.ws), base = Math.atan2(ax, az);
  let key = null;
  for (let pass = 0; pass < 3 && !key; pass++) {
    const spread = PLACE.KEY_SPREAD * (1 + pass), flat = 8 + pass * 8;
    let best = null;
    for (let k = 0; k < PLACE.TRIES; k++) {
      const a = base + (rnd() * 2 - 1) * spread, dist = PLACE.KEY_MIN + rnd() * (PLACE.KEY_MAX - PLACE.KEY_MIN);
      const dir = offsetDir(o.ws, Math.sin(a) * dist, Math.cos(a) * dist, o.R);
      const ok = siteOk(o, dir, KEY_RING, flat);
      if (!ok) continue;
      const score = -ok.spread - Math.abs(dist - 9000) / 1500;
      if (!best || score > best.score) best = { dir, dist, score };
    }
    if (best) key = best;
  }
  if (key) out.push({ id: 'keystone_1', kind: 'keystone', dir: key.dir, dist: Math.round(key.dist), seed: hashStr(`${o.seed}|keystone_1`) });
  const barrows = [];
  for (let k = 0; k < PLACE.TRIES * 2 && barrows.length < PLACE.BARROW_N; k++) {
    const a = rnd() * Math.PI * 2, dist = PLACE.BARROW_MIN + rnd() * (PLACE.BARROW_MAX - PLACE.BARROW_MIN);
    const dir = offsetDir(o.ws, Math.sin(a) * dist, Math.cos(a) * dist, o.R);
    if (barrows.some((b) => Math.hypot(b.dir[0] - dir[0], b.dir[1] - dir[1], b.dir[2] - dir[2]) * o.R < PLACE.BARROW_SEP)) continue;
    if (!siteOk(o, dir, BARROW_RING, 3.5)) continue;
    barrows.push({ dir, dist });
  }
  barrows.forEach((b, n) => out.push({ id: `barrow_${n + 1}`, kind: 'barrow', dir: b.dir, dist: Math.round(b.dist), seed: hashStr(`${o.seed}|barrow_${n + 1}`) }));
  return out;
}

// ---------- names ----------
// Barrows are named for the folk buried in them (parts in dungeons.text.js).
export function barrowNameParts(seed, nFirst, nPlace) {
  const r = rng(seed ^ 0x5bd1e995);
  return [Math.floor(r() * nFirst), Math.floor(r() * nPlace)];
}

// ---------- what E finds (same rule as firsthourmath.js findTarget) ----------
export function findTarget(list, eye, fwd, opts = {}) {
  const minDot = opts.minDot ?? 0.5, beside = opts.beside ?? 1.2;
  let best = null, bestS = Infinity;
  for (const it of list || []) {
    if (it.off) continue;
    const dx = it.pos.x - eye.x, dy = it.pos.y - eye.y, dz = it.pos.z - eye.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(d <= it.reach)) continue;
    const dot = d > 1e-6 ? (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d : 1;
    if (dot < minDot && d > beside) continue;
    const s = d * (2 - dot);
    if (s < bestS) { bestS = s; best = it; }
  }
  return best;
}

// ---------- the Cant at a seal ----------
// The words of a Verse (cant.js clause objects: verb, noun, vector, marks, link).
export function verseWords(verse) {
  const out = new Set();
  for (const c of (verse && verse.clauses) || []) {
    for (const k of ['verb', 'noun', 'vector', 'link']) if (c[k]) out.add(c[k]);
    for (const m of c.marks || []) out.add(m);
  }
  return out;
}
// Does a Verse open a seal that wants `word`? Any seal answers HUSH too only when it
// asks for HUSH (barrow seals); a Founder seal wants its own word.
export const opensSeal = (word, words) => !!word && words.has(word);

// ---------- saving ----------
const blank = () => ({ seen: false, entered: false, opened: [], keys: [], chests: [], killed: [], read: [], sprung: [], boss: false, relit: false, taken: false, lift: false });
export class DungeonSave {
  constructor(storage) { this.storage = storage || null; this.fp = null; this.sites = null; this.d = {}; this.dirty = false; }
  static key(fp) { return `talveno-dungeons-v${DG_VERSION}|${fp}`; }
  loadForPlanet(fp) {
    this.fp = fp; this.sites = null; this.d = {}; this.dirty = false;
    let raw = null;
    try { raw = this.storage ? JSON.parse(this.storage.getItem(DungeonSave.key(fp)) || 'null') : null; } catch { raw = null; }
    this.fromJSON(raw);
    return this;
  }
  fromJSON(raw) {
    this.sites = null; this.d = {};
    if (!raw || typeof raw !== 'object' || raw.v !== DG_VERSION) return;
    if (Array.isArray(raw.sites)) {
      const ok = raw.sites.filter((s) => s && typeof s.id === 'string' && KINDS[s.kind] && Array.isArray(s.dir) && s.dir.length === 3 && s.dir.every(Number.isFinite));
      if (ok.length) this.sites = ok.map((s) => ({ id: s.id, kind: s.kind, dir: s.dir.slice(), seed: s.seed >>> 0, dist: +s.dist || 0 }));
    }
    if (raw.d && typeof raw.d === 'object') {
      for (const [id, s] of Object.entries(raw.d)) {
        if (!s || typeof s !== 'object') continue;
        const b = blank();
        for (const k of ['seen', 'entered', 'boss', 'relit', 'taken', 'lift']) b[k] = !!s[k];
        for (const k of ['opened']) b[k] = Array.isArray(s[k]) ? s[k].filter(Number.isInteger) : [];
        for (const k of ['keys', 'chests', 'killed', 'read', 'sprung']) b[k] = Array.isArray(s[k]) ? s[k].filter((x) => typeof x === 'string') : [];
        if (b.relit && b.taken) b.taken = false;     // one or the other
        this.d[id] = b;
      }
    }
  }
  toJSON() { return { v: DG_VERSION, sites: this.sites, d: this.d }; }
  get(id) { return this.d[id] || (this.d[id] = blank()); }
  has(id, list, v) { const s = this.d[id]; return !!(s && s[list].includes(v)); }
  add(id, list, v) { const s = this.get(id); if (!s[list].includes(v)) { s[list].push(v); this.dirty = true; return true; } return false; }
  set(id, k, v = true) { const s = this.get(id); if (s[k] !== v) { s[k] = v; this.dirty = true; return true; } return false; }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(DungeonSave.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
  reset() { this.sites = null; this.d = {}; this.dirty = true; }
}

// ---------- ids of the voxel edits ----------
// Dungeon ops take ids in (0, 1): they apply before every dig of the player (ids
// from 1 up, edits.js OpList keeps id order), so the player can dig into, fill
// and reshape a dungeon and it stays that way across sessions while the dungeon
// itself is carved afresh (never saved) each time you come near.
export const OP_ID_BASE = 1e-3, OP_ID_PER_DUNGEON = 1e-4, OP_ID_STEP = 1e-8, OP_ID_LATE = 8000;
export const opId = (dIdx, k) => OP_ID_BASE + dIdx * OP_ID_PER_DUNGEON + k * OP_ID_STEP;

// ---------- ACTS (slice 3): Keystones 2-5, one per Voice (keystonemath.js) ----------
// Their templates, kinds, creatures, bosses, chests and traps join the tables above;
// keystone_1 and the barrows are untouched (same layouts from the same seeds).
Object.assign(TEMPLATES, KM.KEYSTONE_TEMPLATES);
Object.assign(KINDS, KM.KEYSTONE_KINDS);
Object.assign(SPAWNS, KM.KEYSTONE_SPAWNS);
Object.assign(SPAWN_COUNT, KM.KEYSTONE_SPAWN_COUNT);
Object.assign(BOSSES, KM.KEYSTONE_BOSSES);
Object.assign(CHESTS, KM.KEYSTONE_CHESTS);
Object.assign(TRAP_TABLE.founder, KM.KEYSTONE_TRAPS);
for (const [id, t] of Object.entries(KM.KEYSTONE_TEMPLATES)) if (!t.role) LOOPABLE.add(id);
export const isKeystoneKind = KM.isKeystoneKind;
export const opensSealEdge = KM.opensSealEdge;
// ---------- end ACTS ----------
