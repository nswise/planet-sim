// VOXEL: the 0.5 m level, its 2:1 transitions with the 1 m level, edit
// dirtying and the fingerprint guard (VOXEL.md 1.3, 3, 4). Pure node tests:
// no three.js, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  octree, finestVoxelFrom, finerMask, chunkKey, boxDist, opAffectsChunk, chunksTouchedByOp,
  applyOps, OP, ROOT, fingerprint, parseFingerprint, fingerprintMismatch, guardOps, OpList, regionsOf,
} from '../src/engine/edits.js';
import { meshDual, MeshBuf, parseMask, NO_FINER, CH } from '../src/engine/mesher.js';

const T5 = octree(0.5), T1 = octree(1);

// ---------- chunk and level math ----------
test('finest voxel switch: 0.5 m by default, #voxel=1 falls back, junk ignored', () => {
  assert.equal(finestVoxelFrom(''), 0.5);
  assert.equal(finestVoxelFrom('#voxel=1'), 1);
  assert.equal(finestVoxelFrom('#seed=4&voxel=1'), 1);
  assert.equal(finestVoxelFrom('&?voxel=1'), 1);
  assert.equal(finestVoxelFrom('#voxel=0.5'), 0.5);
  assert.equal(finestVoxelFrom('#voxel=0.25'), 0.5);
  assert.equal(finestVoxelFrom('#novoxel=1'), 0.5);
});

test('octree levels: 0.5 m tree has one level more, same root', () => {
  assert.equal(T5.LEVELS, 21); assert.equal(T1.LEVELS, 20);
  assert.equal(T5.voxelOf(0), 0.5); assert.equal(T5.sizeOf(0), 16);
  assert.equal(T5.voxelOf(1), 1); assert.equal(T5.sizeOf(1), 32);
  assert.equal(T5.sizeOf(T5.LEVELS - 1), ROOT); assert.equal(T1.sizeOf(T1.LEVELS - 1), ROOT);
  // the coarse levels split exactly as in the 1 m tree, and k never shrinks
  for (let l = 1; l < T5.LEVELS; l++) assert.equal(T5.splitAt(l), T1.splitAt(l - 1));
  for (let l = 1; l < T5.LEVELS; l++) assert.ok(T5.splitAt(l) >= T5.splitAt(l - 1) && T5.splitAt(l) >= Math.sqrt(3));
  // 1 m chunks split into 0.5 m within 56 m
  assert.equal(T5.splitAt(1) * T5.sizeOf(1), 56);
});

test('a world point maps to the right 0.5 m chunk and voxel', () => {
  const pts = [[123.26, 1695123.74, -77.1], [-0.01, -1694000.2, 3.9999], [8191.75, 0.5, -8192.0]];
  for (const [px, py, pz] of pts) {
    const v = T5.voxelAt(px, py, pz, 0), c = v.chunk;
    assert.ok(px >= c.ox && px < c.ox + 16 && py >= c.oy && py < c.oy + 16 && pz >= c.oz && pz < c.oz + 16);
    assert.equal(c.key, chunkKey(0, c.x, c.y, c.z));
    for (const [q, o, i] of [[px, c.ox, v.i], [py, c.oy, v.j], [pz, c.oz, v.k]]) {
      assert.ok(i >= 0 && i < CH);
      assert.ok(q >= o + i * 0.5 && q < o + (i + 1) * 0.5, `voxel ${i} holds ${q}`);
    }
    // the 1 m parent holds the 0.5 m chunk
    const p = T5.chunkAt(px, py, pz, 1);
    assert.deepEqual([p.x, p.y, p.z], [Math.floor(c.x / 2), Math.floor(c.y / 2), Math.floor(c.z / 2)]);
  }
});

test('neighbours across a 0.5 m chunk edge agree', () => {
  const c = T5.chunkAt(40.2, 1695000.3, -12.7, 0);
  const lastX = c.ox + 16 - 0.25, firstX = c.ox + 16 + 0.25;   // centres of voxel 31 and the next chunk's voxel 0
  const a = T5.voxelAt(lastX, c.oy + 3.1, c.oz + 9.6, 0), b = T5.voxelAt(firstX, c.oy + 3.1, c.oz + 9.6, 0);
  assert.equal(a.i, 31); assert.equal(b.i, 0);
  assert.equal(b.chunk.x, a.chunk.x + 1); assert.equal(b.chunk.y, a.chunk.y); assert.equal(b.chunk.z, a.chunk.z);
  assert.equal(a.j, b.j); assert.equal(a.k, b.k);
  assert.equal(b.chunk.ox, a.chunk.ox + 16);
  // the shared face is exact in doubles
  assert.equal(a.chunk.ox + 16, b.chunk.ox);
});

test('split rule keeps the octree 2:1 down to the 0.5 m level', () => {
  let rnd = 12345; const r = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let t = 0; t < 300; t++) {
    const cam = { x: (r() - 0.5) * 300, y: 1695000 + (r() - 0.5) * 300, z: (r() - 0.5) * 300 };
    for (let l = 0; l < 8; l++) {
      const L = T5.sizeOf(l), a = T5.chunkAt(cam.x + (r() - 0.5) * 6 * L, cam.y + (r() - 0.5) * 6 * L, cam.z + (r() - 0.5) * 6 * L, l);
      if (!(boxDist(a.ox, a.oy, a.oz, L, cam) < T5.splitAt(l) * L)) continue;   // a is split
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const bx = a.x + dx, by = a.y + dy, bz = a.z + dz, P = T5.sizeOf(l + 1);
        const px = Math.floor(bx / 2), py = Math.floor(by / 2), pz = Math.floor(bz / 2);
        const d = boxDist(-ROOT / 2 + px * P, -ROOT / 2 + py * P, -ROOT / 2 + pz * P, P, cam);
        assert.ok(d < T5.splitAt(l + 1) * P, 'the neighbour\'s parent is split too');
      }
    }
  }
});

// ---------- transition masks between 0.5 m and 1 m ----------
test('finer-neighbour mask marks exactly the split 1 m neighbours', () => {
  const c = T5.chunkAt(0, 1695000, 0, 1);
  const split = new Set([chunkKey(1, c.x + 1, c.y, c.z), chunkKey(1, c.x, c.y - 1, c.z + 1)]);
  const m = finerMask(1, c.x, c.y, c.z, (k) => split.has(k));
  assert.equal(m.length, 26);
  const f = parseMask(m);
  for (let k = 0; k < 27; k++) {
    const dx = (k % 3) - 1, dy = ((k / 3) | 0) % 3 - 1, dz = ((k / 9) | 0) - 1;
    const want = (dx === 1 && !dy && !dz) || (!dx && dy === -1 && dz === 1) ? 1 : 0;
    assert.equal(f[k], want, `bit ${dx},${dy},${dz}`);
  }
  // the 0.5 m level never has a finer neighbour
  assert.equal(finerMask(0, 5, 5, 5, () => true), NO_FINER);
});

// Mesh helpers: world-space triangles of a set of chunks, and their open edges.
const plane = (px, py, pz) => 3 + 0.13 * px + 0.07 * py - pz;   // fullness of a tilted ground
const buf = new MeshBuf({});
function meshChunk(ox, oy, oz, s, mask, value = plane) {
  const r = meshDual({ ox, oy, oz, s, finer: parseMask(mask), value, buf, onVertex: () => {} });
  if (!r) return [];
  const tris = [];
  for (let t = 0; t < r.idx.length; t += 3) {
    const tri = [];
    for (let q = 0; q < 3; q++) { const v = r.idx[t + q] * 3; tri.push([ox + r.pos[v], oy + r.pos[v + 1], oz + r.pos[v + 2]]); }
    tris.push(tri);
  }
  return tris;
}
const vk = (p) => p.map((x) => Math.round(x * 1000)).join(',');
function openEdges(tris) {
  const cnt = new Map();
  for (const t of tris) for (let q = 0; q < 3; q++) {
    const a = vk(t[q]), b = vk(t[(q + 1) % 3]); if (a === b) continue;
    const k = a < b ? a + '|' + b : b + '|' + a; cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  return [...cnt].filter(([, n]) => n === 1).map(([k]) => k.split('|').map((s) => s.split(',').map((x) => x / 1000)));
}
// A 1 m chunk at the origin and its +x neighbour split into eight 0.5 m chunks.
function seamCase(coarseMask) {
  const tris = meshChunk(0, 0, 0, 1, coarseMask);
  for (let k = 0; k < 8; k++) tris.push(...meshChunk(32 + (k & 1) * 16, ((k >> 1) & 1) * 16, ((k >> 2) & 1) * 16, 0.5, NO_FINER));
  // open edges along the 0.5 m / 1 m seam (x = 32), away from the outer border
  return openEdges(tris).filter((e) => e.every((p) => p[0] > 26 && p[0] < 38 && p[1] > 3 && p[1] < 29));
}

test('0.5 m and 1 m chunks meet without cracks when the 1 m mask is right', () => {
  const split = new Set([chunkKey(1, 1, 0, 0)]);
  const mask = finerMask(1, 0, 0, 0, (k) => split.has(k));
  assert.equal(seamCase(mask).length, 0);
  // and the test can see a crack: a 1 m chunk that ignores its finer neighbour leaves one
  assert.ok(seamCase(NO_FINER).length > 0);
});

// ---------- edits at 0.5 m ----------
const sphereOp = (id, x, y, z, r, add = false) => {
  const o = new Float64Array(OP); o[0] = id; o[2] = 0; o[3] = add ? 1 : 0; o[4] = x; o[5] = y; o[6] = z; o[7] = r; return o;
};

test('a dig rebuilds every 0.5 m chunk whose mesh it changes', () => {
  // a 0.4 m hole on the ground right at a 0.5 m chunk corner (x = 16, y = 16)
  const surfZ = plane(16, 16, 0);
  const op = sphereOp(1, 16 - 0.1, 16 + 0.1, surfZ, 0.4);
  const keys = new Set(chunksTouchedByOp(op, 0, T5));
  const home = T5.chunkAt(op[4], op[5], op[6], 0);
  assert.ok(keys.has(home.key));
  const x0 = Math.floor((ROOT / 2) / 16); // chunk index of x = 0
  let changed = 0;
  for (let cz = -1; cz <= 1; cz++) for (let cy = 0; cy <= 2; cy++) for (let cx = 0; cx <= 2; cx++) {
    const ox = cx * 16, oy = cy * 16, oz = cz * 16;
    const dug = (px, py, pz, d) => applyOps(op, 1, plane(px, py, pz), px, py, pz, d);
    const a = JSON.stringify(meshChunk(ox, oy, oz, 0.5, NO_FINER)), b = JSON.stringify(meshChunk(ox, oy, oz, 0.5, NO_FINER, dug));
    const key = chunkKey(0, x0 + cx, x0 + cy, x0 + cz);
    assert.equal(opAffectsChunk(op, ox, oy, oz, 16), keys.has(key));
    if (a !== b) { changed++; assert.ok(keys.has(key), `changed chunk ${key} is dirtied`); }
  }
  assert.ok(changed >= 4, 'the hole shows in the chunks around the corner');
  // regions (save files) still hold it
  assert.ok(regionsOf(op).length >= 1);
});

test('a 0.3 m dig by a 0.5 m chunk also rebuilds the 1 m chunk beside it', () => {
  const op = sphereOp(2, 31.8, 15.3, plane(31.8, 15.3, 0), 0.3);
  // without a finer neighbour the 1 m chunk never sees an op under half its voxel
  assert.equal(opAffectsChunk(op, 0, 0, 0, 32), false);
  assert.equal(opAffectsChunk(op, 0, 0, 0, 32, 0.5), true);
  const keys1 = chunksTouchedByOp(op, 1, T5, true);
  assert.ok(keys1.includes(T5.chunkAt(1, 1, 1, 1).key));
  assert.equal(chunksTouchedByOp(op, 1, T5, false).length, 0);
  // and its mesh does change (its half-voxel border cells take the dig)
  const mask = finerMask(1, 0, 0, 0, (k) => k === chunkKey(1, 1, 0, 0));
  const dug = (px, py, pz, d) => applyOps(op, 1, plane(px, py, pz), px, py, pz, d);
  assert.notEqual(JSON.stringify(meshChunk(0, 0, 0, 1, mask)), JSON.stringify(meshChunk(0, 0, 0, 1, mask, dug)));
});

// ---------- fingerprint guard (F10) ----------
test('fingerprint mismatch gives the clear message', () => {
  const cur = fingerprint('42', 7, 1695000), old = fingerprint('42', 6, 1695000);
  assert.deepEqual(parseFingerprint(cur), { seed: '42', map: '7', radius: 1695000 });
  assert.equal(fingerprintMismatch(cur, cur), null);
  const m = fingerprintMismatch(old, cur);
  assert.equal(m.reason, 'map'); assert.equal(m.stored, old); assert.equal(m.current, cur);
  assert.match(m.message, /^Saved digs were made for a different version of this planet \(map v6; this planet is now map v7\); they are kept but not applied\.$/);
  const r = fingerprintMismatch(fingerprint('42', 7, 1700000), cur);
  assert.equal(r.reason, 'radius'); assert.match(r.message, /radius 1700\.0 km; it is now 1695\.0 km/);
});

test('ops saved for another version are not applied, but kept and reported', () => {
  const cur = fingerprint('42', 7, 1695000), old = fingerprint('42', 6, 1695000), other = fingerprint('99', 7, 1695000);
  const a = sphereOp(1, 0, 1695000, 0, 2), b = sphereOp(2, 5, 1695000, 0, 2), z = sphereOp(9, 9, 1695000, 0, 2);
  const oldOps = new Float64Array([...z]);
  const records = [
    { key: `${old}|1,2,3`, value: { v: 1, ops: oldOps } },
    { key: `${cur}|1,2,3`, value: { v: 1, ops: new Float64Array([...a, ...b]) } },
    { key: `${cur}|1,2,4`, value: { v: 1, ops: new Float64Array([...b]) } },     // b crosses two regions
    { key: `${other}|1,2,3`, value: { v: 1, ops: new Float64Array([...z]) } },
  ];
  const g = guardOps(records, cur);
  assert.equal(g.ops.length, 2 * OP);
  assert.deepEqual([g.ops[0], g.ops[OP]], [1, 2]);
  assert.ok(g.mismatch && g.mismatch.stored === old && g.mismatch.current === cur);
  assert.match(g.mismatch.message, /kept but not applied/);
  assert.equal(records[0].value.ops, oldOps); assert.equal(oldOps[0], 9);   // left as it was
  // the op list carries it for the HUD, without the old ops
  const list = new OpList(); const seen = [];
  list.onMismatch((m) => seen.push(m));
  list.setAll(g.ops); list.setMismatch(g.mismatch);
  assert.equal(list.mismatch().message, g.mismatch.message);
  assert.equal(seen.length, 1); assert.equal(list.n, 2); assert.ok(!list.ids.has(9));
  // other seeds are other planets: no mismatch, nothing applied
  const g2 = guardOps([records[3]], cur);
  assert.equal(g2.mismatch, null); assert.equal(g2.ops.length, 0);
  // only old digs: none applied, mismatch reported
  const g3 = guardOps([records[0]], cur);
  assert.equal(g3.ops.length, 0); assert.equal(g3.mismatch.reason, 'map');
});
