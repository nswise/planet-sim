// VOXEL (voxel specialist): digging and building (VOXEL.md section 4).
//
// An edit ("op") is a sphere or a box, taken away (subtract) or added (add),
// kept as 12 numbers:
//   [id, time, shape (0 sphere, 1 box), op (0 subtract, 1 add),
//    cx, cy, cz (m from the moon's centre),
//    radius, 0, 0  |  box half-sizes east, up, north (m, in the local frame at the centre),
//    fill MineralId (for add), 0]
// Ops apply in id order on top of the ground's fullness (metres inside the
// rock): subtract f = min(f, sdf), add f = max(f, -sdf). An op only touches a
// sample whose detail is at most twice its size, and only within size + 8 x detail
// of its centre, so a 1 m hole never moves a 16 km vertex.
//
// This module runs in the workers (the ops they mesh with, the volume measure)
// and on the page (the list, the save files in IndexedDB, walking heights).

import { R } from './planet.js';
import { MINERALS, mineralAt } from './minerals.js';
import { CH } from './mesher.js';

export const OP = 12;
export const SHAPE = { SPHERE: 0, BOX: 1 };
export const MODE = { SUBTRACT: 0, ADD: 1 };
export const REGION = 256;                 // metres: one save region (a level-4 chunk of the 0.5 m tree; level 3 of the 1 m one)
export const ROOT = 2 ** 24;               // the octree's span (lod.js)
export const MINERAL_NAMES = MINERALS.map((m) => m.name);

// ---------- VOXEL: octree addressing (lod.js; pure, testable in node) ----------
// The finest voxel is 0.5 m (VOXEL.md 1.1 and 1.3); 1 m is the fallback, chosen
// with #voxel=1 (or ?voxel=1) in the page's address.
export const FINEST_DEFAULT = 0.5;
export const VOXEL_CHOICES = [0.5, 1];
export function finestVoxelFrom(str) {
  const m = /(?:^|[#?&])voxel=([0-9.]+)/.exec(str || '');
  const v = m ? Number(m[1]) : FINEST_DEFAULT;
  return VOXEL_CHOICES.includes(v) ? v : FINEST_DEFAULT;
}
const SPLIT_K = 1.75;   // >= sqrt(3): the 2:1 restricted octree (VOXEL.md 3.1)
// The octree for a finest voxel of `finest` metres. ROOT stays 2^24 m, so the
// 0.5 m tree has one level more (21) than the 1 m tree (20).
export function octree(finest = FINEST_DEFAULT) {
  const LEVELS = Math.round(Math.log2(ROOT / (CH * finest))) + 1;
  const shift = Math.round(Math.log2(1 / finest));   // levels finer than 1 m
  const voxelOf = (l) => finest * 2 ** l;
  const sizeOf = (l) => CH * finest * 2 ** l;
  const idx = (p, L) => Math.floor((p + ROOT / 2) / L);
  const chunkAt = (px, py, pz, l) => {
    const L = sizeOf(l), x = idx(px, L), y = idx(py, L), z = idx(pz, L);
    return { l, x, y, z, key: chunkKey(l, x, y, z), ox: -ROOT / 2 + x * L, oy: -ROOT / 2 + y * L, oz: -ROOT / 2 + z * L };
  };
  // the chunk and the voxel (i, j, k: 0..31 inside it) holding a point
  const voxelAt = (px, py, pz, l) => {
    const c = chunkAt(px, py, pz, l), v = voxelOf(l);
    return { chunk: c, i: Math.min(CH - 1, Math.floor((px - c.ox) / v)), j: Math.min(CH - 1, Math.floor((py - c.oy) / v)), k: Math.min(CH - 1, Math.floor((pz - c.oz) / v)) };
  };
  // the split factor: a chunk splits when its box is nearer than splitAt(l) x its size.
  // Counted with 1 m voxels at level 0 (as before the 0.5 m level), so the coarse
  // levels split exactly as they always did; never shrinks with level.
  const splitAt = (l) => { const m = l - shift; return m <= 12 ? SPLIT_K : Math.min(10, SPLIT_K * 1.8 ** (m - 12)); };
  return { finest, LEVELS, ROOT, shift, voxelOf, sizeOf, chunkAt, voxelAt, splitAt };
}
export const chunkKey = (l, x, y, z) => `${l}:${x}:${y}:${z}`;
// Distance from a point to a chunk's box (0 inside).
export function boxDist(ox, oy, oz, size, p) {
  const dx = Math.max(ox - p.x, 0, p.x - (ox + size));
  const dy = Math.max(oy - p.y, 0, p.y - (oy + size));
  const dz = Math.max(oz - p.z, 0, p.z - (oz + size));
  return Math.hypot(dx, dy, dz);
}
// The 26-character finer-neighbour mask of chunk (l, x, y, z) (order dz, dy, dx
// from -1 to 1, centre skipped; VOXEL.md 3.4): '1' where the same-level
// neighbour is split into finer chunks. isSplit(key) answers for a neighbour.
// The finest level never has a finer neighbour.
export function finerMask(l, x, y, z, isSplit) {
  let m = '';
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy && !dz) continue;
    m += l > 0 && isSplit(chunkKey(l, x + dx, y + dy, z + dz)) ? '1' : '0';
  }
  return m;
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- the local frame at a point (same as main.js) ----------
export function frameAt(cx, cy, cz, out = new Float64Array(9)) {
  const l = Math.hypot(cx, cy, cz) || 1, ux = cx / l, uy = cy / l, uz = cz / l;
  let nx = -ux * uy, ny = 1 - uy * uy, nz = -uz * uy;
  if (nx * nx + ny * ny + nz * nz < 1e-8) { nx = 1 - ux * ux; ny = -uy * ux; nz = -uz * ux; }
  const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
  // E = U x N
  out[0] = uy * nz - uz * ny; out[1] = uz * nx - ux * nz; out[2] = ux * ny - uy * nx;
  out[3] = ux; out[4] = uy; out[5] = uz;
  out[6] = nx; out[7] = ny; out[8] = nz;
  return out;
}

// The op's size (for the detail rule) and the radius of a sphere holding it.
export const opSize = (o, k = 0) => (o[k + 2] === 0 ? o[k + 7] : Math.min(o[k + 7], o[k + 8], o[k + 9]));
export const opBound = (o, k = 0) => (o[k + 2] === 0 ? o[k + 7] : Math.hypot(o[k + 7], o[k + 8], o[k + 9]));

const FR = new Float64Array(9);
// Signed distance from the op's shape (negative inside).
export function opSdf(o, k, px, py, pz) {
  const dx = px - o[k + 4], dy = py - o[k + 5], dz = pz - o[k + 6];
  if (o[k + 2] === 0) return Math.hypot(dx, dy, dz) - o[k + 7];
  frameAt(o[k + 4], o[k + 5], o[k + 6], FR);
  const qx = Math.abs(dx * FR[0] + dy * FR[1] + dz * FR[2]) - o[k + 7];
  const qy = Math.abs(dx * FR[3] + dy * FR[4] + dz * FR[5]) - o[k + 8];
  const qz = Math.abs(dx * FR[6] + dy * FR[7] + dz * FR[8]) - o[k + 9];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}

// Apply the ops in list (a Float64Array of records) to the fullness v at (px, py, pz), detail d.
export function applyOps(list, n, v, px, py, pz, d) {
  for (let k = 0; k < n * OP; k += OP) {
    const sz = opSize(list, k);
    if (sz < d / 2) continue;
    const reach = opBound(list, k) + 8 * d;
    const dx = px - list[k + 4], dy = py - list[k + 5], dz = pz - list[k + 6];
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
    const sd = opSdf(list, k, px, py, pz);
    v = list[k + 3] === 0 ? Math.min(v, sd) : Math.max(v, -sd);
  }
  return v;
}

// ---------- VOXEL: which chunks an op changes (page side; pure) ----------
// A chunk of voxel s samples points up to 2 s outside its box, at detail s, or
// s/2 in the half-voxel cells next to a finer neighbour (mesher.js). An op
// changes a sample only if its size >= detail/2 and the sample is within
// bound + 8 x detail (applyOps). minDetail: s, or s/2 when the chunk has any
// finer neighbour (its mask holds a '1').
export function opAffectsChunk(op, ox, oy, oz, size, minDetail = size / CH) {
  if (opSize(op) < minDetail / 2) return false;
  const s = size / CH, m = opBound(op) + 8 * Math.max(minDetail, s) + 2 * s;
  return !(op[4] + m < ox || op[4] - m > ox + size || op[5] + m < oy || op[5] - m > oy + size ||
           op[6] + m < oz || op[6] - m > oz + size);
}
// Every chunk at level l of tree (octree()) that op changes, as keys; withFiner:
// count those chunks as having a finer neighbour (their boundary cells at s/2).
export function chunksTouchedByOp(op, l, tree, withFiner = false) {
  const size = tree.sizeOf(l), s = size / CH, d = withFiner ? s / 2 : s, out = [];
  if (opSize(op) < d / 2) return out;
  const m = opBound(op) + 8 * s + 2 * s;
  const a = tree.chunkAt(op[4] - m, op[5] - m, op[6] - m, l), b = tree.chunkAt(op[4] + m, op[5] + m, op[6] + m, l);
  for (let z = a.z; z <= b.z; z++) for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) {
    const ox = -ROOT / 2 + x * size, oy = -ROOT / 2 + y * size, oz = -ROOT / 2 + z * size;
    if (opAffectsChunk(op, ox, oy, oz, size, d)) out.push(chunkKey(l, x, y, z));
  }
  return out;
}

// ---------- the op list (both sides) ----------
export class OpList {
  constructor() { this.a = new Float64Array(OP * 64); this.n = 0; this.ids = new Set(); this.mm = null; this.mmCbs = []; }
  clear() { this.n = 0; this.ids.clear(); }
  // VOXEL (F10 fingerprint guard): saved digs made for another version of this
  // planet, kept on disk but not applied. null, or { stored, current, reason,
  // message, regions } (see fingerprintMismatch). The HUD can poll mismatch(),
  // subscribe with onMismatch(cb), or listen for the 'moon-edits-mismatch' event.
  mismatch() { return this.mm; }
  setMismatch(m) {
    this.mm = m || null;
    for (const cb of this.mmCbs) try { cb(this.mm); } catch (e) { console.warn(e); }
    if (this.mm && typeof globalThis.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      try { globalThis.dispatchEvent(new CustomEvent('moon-edits-mismatch', { detail: this.mm })); } catch { /* no event target */ }
    }
  }
  onMismatch(cb) {
    this.mmCbs.push(cb);
    if (this.mm) cb(this.mm);
    return () => { const i = this.mmCbs.indexOf(cb); if (i >= 0) this.mmCbs.splice(i, 1); };
  }
  push(op, k = 0) {
    const id = op[k];
    if (this.ids.has(id)) return false;
    if ((this.n + 1) * OP > this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; }
    // keep id order
    let at = this.n;
    while (at > 0 && this.a[(at - 1) * OP] > id) at--;
    if (at < this.n) this.a.copyWithin((at + 1) * OP, at * OP, this.n * OP);
    for (let q = 0; q < OP; q++) this.a[at * OP + q] = op[k + q];
    this.n++; this.ids.add(id);
    return true;
  }
  setAll(arr) { this.clear(); for (let k = 0; k + OP <= arr.length; k += OP) this.push(arr, k); }
  get maxId() { return this.n ? this.a[(this.n - 1) * OP] : 0; }
  get ops() { return this.a.subarray(0, this.n * OP); }
  // The ops that can change anything inside the box (expanded by margin m); a new compact array.
  near(x0, y0, z0, x1, y1, z1, m) {
    const out = [];
    for (let k = 0; k < this.n * OP; k += OP) {
      const r = opBound(this.a, k) + m, cx = this.a[k + 4], cy = this.a[k + 5], cz = this.a[k + 6];
      if (cx + r < x0 || cx - r > x1 || cy + r < y0 || cy - r > y1 || cz + r < z0 || cz - r > z1) continue;
      for (let q = 0; q < OP; q++) out.push(this.a[k + q]);
    }
    return out.length ? Float64Array.from(out) : null;
  }
}

// The ops a worker meshes with (worker side).
export const WORKER_OPS = new OpList();

// ---------- the volume an op removes or adds (worker side) ----------
// field(px, py, pz, d) -> fullness before this op (ops so far included).
// Returns { removed: Float64Array(256) m3 per MineralId, added: m3 }.
export function measureOp(shape, field, op) {
  const sz = opSize(op), bound = opBound(op);
  const step = Math.max(Math.min(0.1, sz / 8), (2 * bound) / 64);
  const n = Math.ceil((2 * bound) / step), dV = step ** 3;
  const removed = new Float64Array(256);
  let added = 0;
  const cx = op[4] - bound + step / 2, cy = op[5] - bound + step / 2, cz = op[6] - bound + step / 2;
  const sub = op[3] === 0;
  // the mineral is looked up once per block of 2 x 2 x 2 samples
  const mcache = new Map();
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const px = cx + i * step, py = cy + j * step, pz = cz + k * step;
    const inShape = clamp(0.5 - opSdf(op, 0, px, py, pz) / step, 0, 1);
    if (inShape <= 0) continue;
    const occ = clamp(0.5 + field(px, py, pz, 0.5) / step, 0, 1);
    if (sub) {
      const w = inShape * occ * dV;
      if (w <= 0) continue;
      const bk = (i >> 1) + 1024 * ((j >> 1) + 1024 * (k >> 1));
      let m = mcache.get(bk);
      if (m === undefined) {
        // DIG: the shape's own mineralAt when it has one (river bars, placer gold, salt flats, gothic covers)
        m = typeof shape.mineralAt === 'function' ? shape.mineralAt(px, py, pz) : mineralAt(shape, px, py, pz);
        if (m === 0) m = 1;
        mcache.set(bk, m);
      }
      removed[m] += w;
    } else added += inShape * (1 - occ) * dV;
  }
  return { removed, added };
}

// ---------- walking height under the edits (page side) ----------
// The top of the solid ground along the radial line through the unit direction
// (ux, uy, uz), given the plain ground height h (m above sea level).
export function heightUnderOps(list, n, ux, uy, uz, h) {
  for (let k = 0; k < n * OP; k += OP) {
    const r = opBound(list, k), cx = list[k + 4], cy = list[k + 5], cz = list[k + 6];
    const tc = cx * ux + cy * uy + cz * uz;
    const px = cx - ux * tc, py = cy - uy * tc, pz = cz - uz * tc;
    const rho2 = px * px + py * py + pz * pz;
    if (rho2 >= r * r) continue;
    let lo, hi;
    if (list[k + 2] === 0) {
      const w = Math.sqrt(r * r - rho2); lo = tc - w; hi = tc + w;
    } else {
      // the line through the box, in the box's own frame (slab test)
      frameAt(cx, cy, cz, FR);
      // the line starts at the moon's centre: its origin relative to the box, and its direction
      const ox = -cx, oy = -cy, oz = -cz;
      const O = [ox * FR[0] + oy * FR[1] + oz * FR[2], ox * FR[3] + oy * FR[4] + oz * FR[5], ox * FR[6] + oy * FR[7] + oz * FR[8]];
      const Dv = [ux * FR[0] + uy * FR[1] + uz * FR[2], ux * FR[3] + uy * FR[4] + uz * FR[5], ux * FR[6] + uy * FR[7] + uz * FR[8]];
      const hs = [list[k + 7], list[k + 8], list[k + 9]];
      lo = -Infinity; hi = Infinity;
      for (let q = 0; q < 3; q++) {
        if (Math.abs(Dv[q]) < 1e-12) { if (Math.abs(O[q]) > hs[q]) { lo = 1; hi = 0; } continue; }
        let t0 = (-hs[q] - O[q]) / Dv[q], t1 = (hs[q] - O[q]) / Dv[q];
        if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
        lo = Math.max(lo, t0); hi = Math.min(hi, t1);
      }
      if (lo > hi) continue;
    }
    const top = R + h;
    if (list[k + 3] === 0) { if (top > lo && top <= hi + 0.001) h = lo - R; } // dug out: down to the hole's floor
    else if (top >= lo - 0.001 && top < hi) h = hi - R;                      // built up
  }
  return h;
}

// ---------- region files (page side, IndexedDB) ----------
export const fingerprint = (seed, mapVersion, radius = R) => `${seed}|m${mapVersion}|r${Math.round(radius)}`;

// ---------- VOXEL: the fingerprint guard (locked decision F10; pure) ----------
// "<seed>|m<map version>|r<radius m>" -> { seed, map, radius }, or null.
export function parseFingerprint(fp) {
  const m = /^(.*)\|m([^|]*)\|r(-?\d+)$/.exec(String(fp));
  return m ? { seed: m[1], map: m[2], radius: Number(m[3]) } : null;
}
// null when the saved digs were made for this very planet; otherwise why not.
export function fingerprintMismatch(stored, current) {
  if (stored === current) return null;
  const a = parseFingerprint(stored), b = parseFingerprint(current);
  const reason = !a || !b || a.seed !== b.seed ? 'seed' : a.map !== b.map ? 'map' : 'radius';
  let what;
  if (reason === 'map') what = `map v${a.map}; this planet is now map v${b.map}`;
  else if (reason === 'radius') what = `radius ${(a.radius / 1000).toFixed(1)} km; it is now ${(b.radius / 1000).toFixed(1)} km`;
  else what = `seed ${a ? a.seed : '?'}`;
  return { stored, current, reason,
    message: `Saved digs were made for a different version of this planet (${what}); they are kept but not applied.` };
}
// The region-file key "<fingerprint>|<rx>,<ry>,<rz>" -> its fingerprint.
export const fingerprintOfKey = (key) => String(key).slice(0, String(key).lastIndexOf('|'));
// Sort saved region records ({ key, value: { ops } }) for the current planet:
// returns { ops: Float64Array of this fingerprint's ops (id order, one copy per
// id), mismatch: null | fingerprintMismatch() of the newest other fingerprint of
// the same seed, plus { regions, others } }. The other records are only counted:
// never applied, never deleted. Records of other seeds are other planets and
// are left out (they load when that seed is chosen).
export function guardOps(records, current) {
  const list = new OpList(), others = new Map();
  const cur = parseFingerprint(current);
  for (const rec of records || []) {
    if (!rec || !rec.value || !rec.value.ops) continue;
    const fp = fingerprintOfKey(rec.key);
    if (fp === current) { addAll(list, rec.value.ops); continue; }
    const p = parseFingerprint(fp);
    if (cur && p && p.seed !== cur.seed) continue;
    others.set(fp, (others.get(fp) || 0) + 1);
  }
  let mismatch = null;
  if (others.size) {
    const fps = [...others.keys()].sort((x, y) => (Number(parseFingerprint(y)?.map) || 0) - (Number(parseFingerprint(x)?.map) || 0));
    mismatch = fingerprintMismatch(fps[0], current);
    mismatch.regions = others.get(fps[0]);
    mismatch.others = fps;
  }
  return { ops: list.ops.slice(), mismatch };
}
export function regionsOf(op) {
  const b = opBound(op), out = [];
  const f = (x) => Math.floor((x + ROOT / 2) / REGION);
  for (let z = f(op[6] - b); z <= f(op[6] + b); z++) for (let y = f(op[5] - b); y <= f(op[5] + b); y++)
    for (let x = f(op[4] - b); x <= f(op[4] + b); x++) out.push(`${x},${y},${z}`);
  return out;
}

const DB = 'moon-edits', STORE = 'regions';
let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((res) => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbP;
}

// All ops saved under a planet fingerprint, as one Float64Array in id order.
export async function loadOps(fp) {
  const d = await db();
  if (!d) return new Float64Array(0);
  return new Promise((res) => {
    const list = new OpList();
    try {
      const rq = d.transaction(STORE).objectStore(STORE).getAll(IDBKeyRange.bound(fp + '|', fp + '|￿'));
      rq.onsuccess = () => { for (const rec of rq.result || []) if (rec && rec.ops) addAll(list, rec.ops); res(list.ops.slice()); };
      rq.onerror = () => res(new Float64Array(0));
    } catch { res(new Float64Array(0)); }
  });
}
function addAll(list, ops) { for (let k = 0; k + OP <= ops.length; k += OP) list.push(ops, k); }

// VOXEL (F10): the ops saved for this planet, and whether digs saved for another
// version of it (same seed, other map version or radius) were left unapplied.
// -> { ops: Float64Array, mismatch: null | { stored, current, reason, message, regions, others } }
export async function loadOpsGuarded(fp) {
  const d = await db();
  if (!d) return { ops: new Float64Array(0), mismatch: null };
  const p = parseFingerprint(fp), prefix = p ? `${p.seed}|m` : fp + '|';
  return new Promise((res) => {
    const recs = [];
    try {
      const rq = d.transaction(STORE).objectStore(STORE).openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      rq.onsuccess = () => {
        const c = rq.result;
        if (c) { recs.push({ key: c.key, value: c.value }); c.continue(); } else res(guardOps(recs, fp));
      };
      rq.onerror = () => res({ ops: new Float64Array(0), mismatch: null });
    } catch { res({ ops: new Float64Array(0), mismatch: null }); }
  });
}

// Save one op into every region it touches.
export async function saveOp(fp, op) {
  const d = await db();
  if (!d) return false;
  return new Promise((res) => {
    try {
      const tx = d.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
      for (const rk of regionsOf(op)) {
        const key = `${fp}|${rk}`, g = st.get(key);
        g.onsuccess = () => {
          const old = g.result && g.result.ops ? g.result.ops : new Float64Array(0);
          const ops = new Float64Array(old.length + OP); ops.set(old); ops.set(op.subarray(0, OP), old.length);
          st.put({ v: 1, ops }, key);
        };
      }
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    } catch { res(false); }
  });
}

// Forget every op saved under a fingerprint (a fresh start for that planet).
export async function clearOps(fp) {
  const d = await db();
  if (!d) return;
  await new Promise((res) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(IDBKeyRange.bound(fp + '|', fp + '|￿'));
    tx.oncomplete = res; tx.onerror = res;
  });
}

// ---------- ModifyTerrain on the active terrain ----------
let active = null;
export function setActiveTerrain(t) { active = t; }
// ModifyTerrain(center {x,y,z}, radius (m, or {x,y,z} half-sizes for a box), op 'subtract' | 'add', fill MineralId)
export function ModifyTerrain(center, radius, op = 'subtract', fill = 0, shape) {
  if (!active) return Promise.reject(new Error('no terrain'));
  return active.modifyTerrain(center, radius, op, fill, shape);
}
