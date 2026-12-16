// VOXEL (voxel specialist): cube-sphere addressing (VOXEL.md section 1).
//
// Faces 0..5 = +X, -X, +Y, -Y, +Z, -Z. On face f the main axis is a = f >> 1
// with sign sg, and the face coordinates are gnomonic:
//   s = d[b] / |d[a]|,  t = d[c] / |d[a]|,  (a, b, c) = (0,1,2), (1,2,0), (2,0,1)
// (the same rotation chunkgen.js, caves.js and field.js use).
//
// Along a cube edge the coordinate that runs along the edge has the same value
// on both faces, which is what makes neighbour2D() seam-free and symmetric.

export const FACES = 6;
const axes = (f) => { const a = f >> 1; return [a, (a + 1) % 3, (a + 2) % 3, f & 1 ? -1 : 1]; };

// Which face holds a direction, and its (s, t) there.
export function dirToFace(x, y, z, out = { f: 0, s: 0, t: 0 }) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let a, pa;
  if (ax >= ay && ax >= az) { a = 0; pa = x; } else if (ay >= az) { a = 1; pa = y; } else { a = 2; pa = z; }
  const d = [x, y, z], m = Math.abs(pa) || 1;
  out.f = a * 2 + (pa < 0 ? 1 : 0);
  out.s = d[(a + 1) % 3] / m; out.t = d[(a + 2) % 3] / m;
  return out;
}

// The unit direction for (s, t) on face f (s, t may lie past the face's edge:
// the point is then on the face's plane, extended).
export function faceToDir(f, s, t, out = [0, 0, 0]) {
  const [a, b, c, sg] = axes(f);
  out[a] = sg; out[b] = s; out[c] = t;
  const l = Math.hypot(out[0], out[1], out[2]);
  out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}

// (s, t) anywhere on face f's extended plane, moved onto the face that really holds it.
export function wrapDir(f, s, t, out) {
  const d = faceToDir(f, s, t);
  return dirToFace(d[0], d[1], d[2], out);
}

// ---------- the map grid: N x N nodes a face, node (i, j) at the cell centre ----------
export const nodeST = (i, N) => -1 + (2 * (i + 0.5)) / N;
export function nodeOfDir(x, y, z, N) {
  const p = dirToFace(x, y, z);
  const cl = (v) => Math.min(N - 1, Math.max(0, Math.floor(((v + 1) / 2) * N)));
  return { f: p.f, i: cl(p.s), j: cl(p.t) };
}
export const nodeIndex = (f, i, j, N) => (f * N + j) * N + i;

// The node (di, dj) steps from (f, i, j), across face edges if need be.
// Returns { f, i, j }, or null for the missing diagonal at a cube corner.
// Stepping back from the result returns to the start.
export function neighbour2D(f, i, j, di, dj, N) {
  const i2 = i + di, j2 = j + dj;
  const inI = i2 >= 0 && i2 < N, inJ = j2 >= 0 && j2 < N;
  if (inI && inJ) return { f, i: i2, j: j2 };
  if (!inI && !inJ) return null;
  const [a, b, c, sg] = axes(f);
  let over, overSign, k, along, alongAxis;
  if (!inI) { over = b; overSign = i2 < 0 ? -1 : 1; k = i2 < 0 ? -1 - i2 : i2 - N; along = j2; alongAxis = c; }
  else { over = c; overSign = j2 < 0 ? -1 : 1; k = j2 < 0 ? -1 - j2 : j2 - N; along = i2; alongAxis = b; }
  if (k >= N) return null;
  const f2 = over * 2 + (overSign < 0 ? 1 : 0);
  const [, B2, C2] = axes(f2);
  // on the new face, the old main axis a sits at the edge: value sg there
  const idxA = sg > 0 ? N - 1 - k : k;
  const out = { f: f2, i: 0, j: 0 };
  if (B2 === a) { out.i = idxA; out.j = along; } else { out.j = idxA; out.i = along; }
  void C2; void alongAxis;
  return out;
}

// The up-to-8 neighbours of a node (7 at a cube corner), seam-free.
export function neighbours8(f, i, j, N) {
  const out = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!di && !dj) continue;
    const n = neighbour2D(f, i, j, di, dj, N);
    if (n) out.push(n);
  }
  return out;
}

// ---------- 2D tiles ----------
export const tileKey = (f, l, i, j) => `${f}/${l}/${i}/${j}`;
export function tileOfDir(x, y, z, l) {
  const n = nodeOfDir(x, y, z, 2 ** l);
  return { f: n.f, l, i: n.i, j: n.j, key: tileKey(n.f, l, n.i, n.j) };
}
export function tileNeighbour(f, l, i, j, di, dj) {
  const n = neighbour2D(f, i, j, di, dj, 2 ** l);
  return n ? { f: n.f, l, i: n.i, j: n.j, key: tileKey(n.f, l, n.i, n.j) } : null;
}

// ---------- 3D chunk keys (the terrain octree, lod.js) ----------
export const ROOT = 2 ** 24;
export const LEVELS = 21;
export const voxelOf = (l) => 0.5 * 2 ** l;
export const chunkSizeOf = (l) => 16 * 2 ** l;
export const chunkKey = (l, x, y, z) => `${l}:${x}:${y}:${z}`;
export const chunkKey3 = (l, x, y, z) => (((BigInt(l) << 21n | BigInt(x)) << 21n | BigInt(y)) << 21n) | BigInt(z);
export function parseChunkKey(k) { const [l, x, y, z] = k.split(':').map(Number); return { l, x, y, z }; }
export function chunkAt(px, py, pz, l) {
  const L = chunkSizeOf(l);
  return { l, x: Math.floor((px + ROOT / 2) / L), y: Math.floor((py + ROOT / 2) / L), z: Math.floor((pz + ROOT / 2) / L) };
}
export const regionKey = (px, py, pz) => `${Math.floor((px + ROOT / 2) / 256)},${Math.floor((py + ROOT / 2) / 256)},${Math.floor((pz + ROOT / 2) / 256)}`;
