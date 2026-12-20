// PERF (PERF.md): the pure maths behind the speed fixes, with no three.js and
// no browser, so node can test it (tests/perf.test.mjs):
//  - depthModeFrom, depthStep: which depth buffer, and how fine each kind is (renderpipe.js)
//  - translateAfter, shadowDue: keeping the last shadow map in place, and when to redraw it (shadowcache.js)
//  - castGrid: a ray against a chunk's bucketed triangles (walkcast.js, meshcontact.js TriGrid)
//  - pickLights: the nearest point lights for the fixed pool (lightpool.js)

// What the page asked for: #depth=log forces the old buffer; anything else
// (default) uses the reversed float buffer when the browser supports it.
export function depthModeFrom(hash) {
  const m = /(?:^|[#&?])depth=([a-z]+)/.exec(hash || '');
  return m && m[1] === 'log' ? 'log' : 'rev';
}

// Depth resolution (metres) at distance z for a depth buffer of the given kind,
// for the tests and PERF.md: how far apart two surfaces must be to sort.
//   'd24'    : standard 24-bit fixed point, near n, far f
//   'log'    : three.js logarithmic buffer (24-bit, log2(z + 1) / log2(f + 1))
//   'revf32' : reversed 32-bit float (depth ~ n / z, float spacing 2^-23 relative)
export function depthStep(kind, z, n, f) {
  if (kind === 'd24') {
    // d = (1/n - 1/z) / (1/n - 1/f); dd/dz = (1/z^2) / (1/n - 1/f)
    return (z * z * (1 / n - 1 / f)) / 16777216;
  }
  if (kind === 'log') {
    // d = log2(z + 1) / log2(f + 1); dd/dz = 1 / ((z + 1) ln2 log2(f + 1))
    return ((z + 1) * Math.LN2 * Math.log2(f + 1)) / 16777216;
  }
  if (kind === 'revf32') {
    // d = n (f - z) / (z (f - n)) ~ n / z; a float holds d to 2^-23 of itself,
    // so dz / z = 2^-23 (independent of z, until d meets the float's smallest normal)
    const d = (n * (f - z)) / (z * (f - n));
    return d > 1.2e-38 ? z / 8388608 : Infinity;
  }
  return NaN;
}

// m (16 numbers, column-major as three.js keeps them) times a translation by
// (dx, dy, dz), written into out. Pure, for the tests.
export function translateAfter(m, dx, dy, dz, out) {
  if (out !== m) for (let i = 0; i < 16; i++) out[i] = m[i];
  out[12] = m[0] * dx + m[4] * dy + m[8] * dz + m[12];
  out[13] = m[1] * dx + m[5] * dy + m[9] * dz + m[13];
  out[14] = m[2] * dx + m[6] * dy + m[10] * dz + m[14];
  out[15] = m[3] * dx + m[7] * dy + m[11] * dz + m[15];
  return out;
}

// Should the shadow map be redrawn this frame? Pure, for the tests.
//   since: frames since the last redraw; every: the steady interval (frames)
//   moved: metres the camera went since the last redraw; half: the box's half-width (m)
//   sunTurn: radians the sun turned since the last redraw
export function shadowDue({ since, every, moved, half, sunTurn, fresh }) {
  if (fresh) return true;                       // first frames, a new box size, a cleared map
  if (since >= every) return true;
  if (moved > half * 0.12) return true;         // the box is centred 0.55 half-widths ahead; keep it ahead
  if (sunTurn > 0.002) return true;             // 2 mrad: a 20 m tree's shadow tip moves < 0.1 m
  return false;
}

// Moller-Trumbore on triangle t of grid g, ray o + s d (d unit): s, or -1.
// Front faces only (the ray must go into the face: d . n < 0).
function rayTri(g, t, ox, oy, oz, dx, dy, dz) {
  const fn = g.fn;
  if (dx * fn[t * 3] + dy * fn[t * 3 + 1] + dz * fn[t * 3 + 2] >= 0) return -1;
  const tv = g.tv, o = t * 9;
  const ax = tv[o], ay = tv[o + 1], az = tv[o + 2];
  const e1x = tv[o + 3] - ax, e1y = tv[o + 4] - ay, e1z = tv[o + 5] - az;
  const e2x = tv[o + 6] - ax, e2y = tv[o + 7] - ay, e2z = tv[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-12 && det < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

// Nearest front-face hit of the ray o + s d (local coords of grid g, d unit) with
// near <= s <= far. Writes res.s and res.t (triangle). Returns true on a hit.
export function castGrid(g, ox, oy, oz, dx, dy, dz, near, far, res) {
  const B = g.box, pad = 1e-4;
  // clip the segment to the grid's box (slab test)
  let s0 = near, s1 = far;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz;
    const lo = B[a] - pad, hi = B[a + 3] + pad;
    if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) return false; continue; }
    let ta = (lo - o) / d, tb = (hi - o) / d;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > s0) s0 = ta;
    if (tb < s1) s1 = tb;
    if (s0 > s1) return false;
  }
  // march in pieces about two buckets long; the first piece with a hit has the nearest
  const step = g.cs * 2;
  const C = CUR;
  C.g = g; C.ox = ox; C.oy = oy; C.oz = oz; C.dx = dx; C.dy = dy; C.dz = dz; C.near = near; C.far = far; C.best = Infinity; C.bt = -1;
  for (let a = s0; a <= s1; a += step) {
    const b = Math.min(s1, a + step);
    const x0 = ox + dx * a, y0 = oy + dy * a, z0 = oz + dz * a, x1 = ox + dx * b, y1 = oy + dy * b, z1 = oz + dz * b;
    g._each(Math.min(x0, x1) - pad, Math.min(y0, y1) - pad, Math.min(z0, z1) - pad, Math.max(x0, x1) + pad, Math.max(y0, y1) + pad, Math.max(z0, z1) + pad, visit);
    if (C.bt >= 0 && C.best <= b + pad) break;
    if (b >= s1) break;
  }
  if (C.bt < 0) return false;
  res.s = C.best; res.t = C.bt;
  return true;
}

// the ray being cast (one at a time; no closure made per ray)
const CUR = { g: null, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0, near: 0, far: 0, best: Infinity, bt: -1 };
function visit(t) {
  const C = CUR;
  const s = rayTri(C.g, t, C.ox, C.oy, C.oz, C.dx, C.dy, C.dz);
  if (s >= C.near && s <= C.far && s < C.best) { C.best = s; C.bt = t; }
}


// #lights=N: the size of the point-light pool (0 to 8; default 4)
export function poolSizeFrom(hash) {
  const m = /(?:^|[#&?])lights=(\d+)/.exec(hash || '');
  return m ? Math.max(0, Math.min(8, +m[1])) : 4;
}

// The point lights to draw (lightpool.js): of n candidates C[i] = [light, score]
// (score: metres outside the light's range, lower is nearer), the k lowest.
// A light already in `set` gets HYST m of advantage, so two lights at about the
// same distance do not swap back and forth. `set` is refilled and returned.
const HYST = 3;
const PICK = [], PICKS = [];
export function pickLights(C, n, k, set) {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const s = C[i][1] - (set.has(C[i][0]) ? HYST : 0);
    if (m < k) { PICK[m] = C[i][0]; PICKS[m] = s; m++; }
    else {
      let w = 0;
      for (let j = 1; j < m; j++) if (PICKS[j] > PICKS[w]) w = j;
      if (s < PICKS[w]) { PICK[w] = C[i][0]; PICKS[w] = s; }
    }
  }
  set.clear();
  for (let j = 0; j < m; j++) set.add(PICK[j]);
  PICK.length = 0;
  return set;
}

// Plants and rocks (plants.js, rocks.js) rebuild all their instance lists when
// the shown chunks change. While chunks stream in that was up to 16 rebuilds a
// second (9 ms each for plants, 7 ms for rocks in node). ChunkChanges says
// whether any chunk that came or went since the last rebuild lies within
// `radius` m of the camera (then rebuild soon), or only farther away (then a
// rebuild can wait and cover many). Walking past chunks is not a change.
// field: 'plants' or 'rocks' (the per-chunk data that carries an id).
export class ChunkChanges {
  constructor(field) { this.field = field; this.base = new Map(); this.cur = new Map(); }
  // nodes in `show` whose data is new since the last commit, or nodes gone since: any near?
  nearChange(show, cam, radius) {
    const f = this.field, cur = this.cur, base = this.base;
    cur.clear();
    let near = false;
    for (let i = 0; i < show.length; i++) {
      const n = show[i], d = n[f];
      if (!d) continue;
      cur.set(d.id, n);
      if (!near && !base.has(d.id) && boxNear(n, cam, radius)) near = true;
    }
    if (!near) for (const [id, n] of base) if (!cur.has(id) && boxNear(n, cam, radius)) { near = true; break; }
    return near;
  }
  // the lists were rebuilt from `show`: it is the new base
  commit(show) {
    const f = this.field, base = this.base;
    base.clear();
    for (let i = 0; i < show.length; i++) { const n = show[i], d = n[f]; if (d) base.set(d.id, n); }
  }
}
function boxNear(n, cam, radius) {
  const h = n.size * 0.5;
  const dx = n.ox + h - cam.x, dy = n.oy + h - cam.y, dz = n.oz + h - cam.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - h * 1.7321 <= radius;
}

// Should the lists be rebuilt now? sinceMs: since the last rebuild.
//   near change or a move: after minMs (as before); far change only: after farMs.
export function rebuildDue({ allChanged, nearChanged, moved, sinceMs, minMs, farMs }) {
  if (sinceMs <= minMs) return false;
  if (moved || nearChanged) return true;
  return allChanged && sinceMs > farMs;
}
