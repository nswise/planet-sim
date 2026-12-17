// The planet's large-scale shape, worked out once from the seed:
//
// 1. Tectonic plates: a dozen or so plates, each drifting in its own
//    direction. Where they collide mountain ranges rise (or deep trenches
//    and island arcs form at sea); where they pull apart, ridges open in
//    the ocean and rift valleys on land.
// 2. Erosion: the land is lifted by the plates and worn down by rivers,
//    step by step, until the two balance. Rivers find their own way to the
//    sea and carve branching valleys; the shape of real mountain ranges
//    comes out of that balance.
// 3. Rivers and lakes: how much water flows through every point (from
//    rain, which depends on the climate), and where it pools in lakes.
// 4. Tidal heating (tidal.js): the giant flexes the moon, most along the
//    equator and round the sub- and anti-giant points; the heat feeds
//    volcanoes, hot vents on the sea floor and earthquakes (layers tidal,
//    vent, quakeRate, quakeMax).
//
// The map is a cube wrapped onto the sphere (6 faces of N x N cells, about
// 30 km apart at N = 256). Finer detail is added on top by the height
// formula in planet.js.

import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { TIDAL_HEAT_W_M2 } from '../environment.js';
import { nodeAreaWeights, tidalField, weakBoundary, tidalActivity, tidalMaxMagnitude } from './tidal.js';

export const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
const Q4 = Math.PI / 4;
// numbers kept per volcano in map.vol: centre x, y, z; base height; height;
// foot radius; crater radius; crater depth; type; lake level; age; noise
// offset; sideways direction x, y, z; radius of its low swell on the map
export const VS = 16;
// numbers kept per delta in map.deltas: apex x, y, z; seaward direction x, y, z;
// radius; spread (radians); number of channels; noise offset; river flow; spare
export const DS = 12;
// RIVERS: numbers kept per alluvial fan in map.fans: apex x, y, z; downstream
// direction x, y, z; radius (m); height at the apex (m); spread (radians, each
// side); noise offset; the stream's flow; its map point
export const FS = 12;
// the smallest river drawn (m³/s, about a large stream)
export const RIVER_MIN = 25;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Direction of grid node (i, j) on face f.
function nodeDir(f, i, j, N, out) {
  const F = FACES[f];
  const a = Math.tan((-1 + (2 * i) / N) * Q4), b = Math.tan((-1 + (2 * j) / N) * Q4);
  const x = F.n[0] + a * F.u[0] + b * F.v[0], y = F.n[1] + a * F.u[1] + b * F.v[1], z = F.n[2] + a * F.u[2] + b * F.v[2];
  const l = Math.hypot(x, y, z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}

// Binary heap of node ids keyed by a Float64Array, for the flood fill.
class Heap {
  constructor(n, key) { this.a = new Int32Array(n); this.n = 0; this.k = key; }
  push(i) {
    const a = this.a, k = this.k; let c = this.n++;
    a[c] = i;
    while (c > 0) { const p = (c - 1) >> 1; if (k[a[p]] <= k[a[c]]) break; const t = a[p]; a[p] = a[c]; a[c] = t; c = p; }
  }
  pop() {
    const a = this.a, k = this.k, top = a[0];
    a[0] = a[--this.n];
    let c = 0;
    for (;;) {
      const l = c * 2 + 1, r = l + 1; let m = c;
      if (l < this.n && k[a[l]] < k[a[m]]) m = l;
      if (r < this.n && k[a[r]] < k[a[m]]) m = r;
      if (m === c) break;
      const t = a[m]; a[m] = a[c]; a[c] = t; c = m;
    }
    return top;
  }
}

// Build the grid: unique nodes (edges shared between faces), neighbours, distances.
export function buildGrid(N) {
  const S = N + 1;
  const ids = new Int32Array(6 * S * S);
  const key = new Map();
  const pos = [];
  const d = [0, 0, 0];
  for (let f = 0; f < 6; f++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    nodeDir(f, i, j, N, d);
    let id;
    if (i === 0 || j === 0 || i === N || j === N) {
      const k = `${Math.round(d[0] * 1e5)},${Math.round(d[1] * 1e5)},${Math.round(d[2] * 1e5)}`;
      id = key.get(k);
      if (id === undefined) { id = pos.length / 3; key.set(k, id); pos.push(d[0], d[1], d[2]); }
    } else { id = pos.length / 3; pos.push(d[0], d[1], d[2]); }
    ids[f * S * S + j * S + i] = id;
  }
  const n = pos.length / 3;
  const P = new Float64Array(pos);
  const sets = Array.from({ length: n }, () => new Set());
  for (let f = 0; f < 6; f++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const a = ids[f * S * S + j * S + i];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
      const b = ids[f * S * S + jj * S + ii];
      if (b !== a) sets[a].add(b);
    }
  }
  const start = new Int32Array(n + 1);
  for (let a = 0; a < n; a++) start[a + 1] = start[a] + sets[a].size;
  const nb = new Int32Array(start[n]);
  const nd = new Float32Array(start[n]); // angle between neighbours (radians)
  for (let a = 0; a < n; a++) {
    let k = start[a];
    for (const b of sets[a]) {
      nb[k] = b;
      const dot = P[a * 3] * P[b * 3] + P[a * 3 + 1] * P[b * 3 + 1] + P[a * 3 + 2] * P[b * 3 + 2];
      nd[k] = Math.acos(clamp(dot, -1, 1));
      k++;
    }
  }
  return { N, S, n, ids, P, start, nb, nd };
}

// Everything about the planet's big shape. R: radius in metres.
// moistureAt(x, y, z): 0..1 rain, from the climate.
export function buildWorldMap(seed, R, moistureAt, N = 256, log = () => {}) {
  const t0 = Date.now();
  const G = buildGrid(N);
  const { n, P, start, nb, nd } = G;
  const rnd = mulberry32(hashString(String(seed) + '/plates'));
  const nWarp = makeNoise3(rnd), nCrust = makeNoise3(rnd), nCrust2 = makeNoise3(rnd);
  const cellArea = (4 * Math.PI * R * R) / n;
  log(`grid: ${n} points, about ${Math.round(Math.sqrt(cellArea) / 1000)} km apart`);

  // ---- 1. plates ----
  const NP = 11 + Math.floor(rnd() * 7);
  const seeds = [], axis = [], omega = [];
  for (let p = 0; p < NP; p++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    seeds.push([r * Math.cos(a), z, r * Math.sin(a)]);
    const z2 = rnd() * 2 - 1, a2 = rnd() * Math.PI * 2, r2 = Math.sqrt(1 - z2 * z2);
    axis.push([r2 * Math.cos(a2), z2, r2 * Math.sin(a2)]);
    omega.push((0.4 + rnd() * 0.8) * (rnd() < 0.5 ? -1 : 1)); // relative speeds
  }
  const plate = new Uint8Array(n);
  const crust = new Float32Array(n); // > 0 continental crust, < 0 oceanic
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    // warped distance makes plate edges wander like real ones
    const wx = x + 0.25 * nWarp(x * 2.3, y * 2.3, z * 2.3) + 0.08 * nWarp(x * 7, y * 7, z * 7 + 9);
    const wy = y + 0.25 * nWarp(x * 2.3 + 11, y * 2.3, z * 2.3) + 0.08 * nWarp(x * 7 + 9, y * 7, z * 7);
    const wz = z + 0.25 * nWarp(x * 2.3, y * 2.3 + 23, z * 2.3) + 0.08 * nWarp(x * 7, y * 7 + 9, z * 7);
    let best = -1e9, bp = 0;
    for (let p = 0; p < NP; p++) {
      const s = seeds[p], dd = s[0] * wx + s[1] * wy + s[2] * wz;
      if (dd > best) { best = dd; bp = p; }
    }
    plate[i] = bp;
    // continents: big blobs of light crust, about 30% of the surface above water
    let c = 0, a = 1, f = 1.1;
    for (let o = 0; o < 6; o++) { c += a * nCrust(x * f, y * f, z * f); a *= 0.5; f *= 2.03; }
    crust[i] = c / 1.6 - 0.075 + 0.05 * nCrust2(x * 3, y * 3, z * 3);
  }

  // ---- plate boundaries: how fast the plates meet or part there ----
  const vel = (p, i, out) => { // velocity of plate p at node i (tangent)
    const A = axis[p], w = omega[p];
    out[0] = w * (A[1] * P[i * 3 + 2] - A[2] * P[i * 3 + 1]);
    out[1] = w * (A[2] * P[i * 3] - A[0] * P[i * 3 + 2]);
    out[2] = w * (A[0] * P[i * 3 + 1] - A[1] * P[i * 3]);
    return out;
  };
  const conv = new Float32Array(n);     // + collide, - pull apart (at the boundary)
  const bdist = new Float32Array(n).fill(1e9); // distance to the nearest boundary (m)
  const bconv = new Float32Array(n);    // that boundary's convergence
  const bOther = new Float32Array(n);   // crust on the other side of it
  const va = [0, 0, 0], vb = [0, 0, 0];
  const queue = [];
  for (let i = 0; i < n; i++) {
    let sum = 0, cnt = 0, oc = 0;
    for (let k = start[i]; k < start[i + 1]; k++) {
      const j = nb[k];
      if (plate[j] === plate[i]) continue;
      vel(plate[i], i, va); vel(plate[j], i, vb);
      // direction from i towards j, in the tangent plane
      let dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2];
      const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      // closing speed: how fast the other plate comes towards this one
      sum += (va[0] - vb[0]) * dx + (va[1] - vb[1]) * dy + (va[2] - vb[2]) * dz;
      oc += crust[j]; cnt++;
    }
    if (cnt) {
      conv[i] = sum / cnt; bdist[i] = 0; bconv[i] = conv[i]; bOther[i] = oc / cnt;
      queue.push(i);
    }
  }
  // spread the boundary information inland (Dijkstra-like, by distance)
  {
    const key = new Float64Array(n).fill(Infinity);
    const h = new Heap(n * 8, key);
    for (const i of queue) { key[i] = 0; h.push(i); }
    const done = new Uint8Array(n);
    while (h.n) {
      const i = h.pop();
      if (done[i]) continue; done[i] = 1;
      for (let k = start[i]; k < start[i + 1]; k++) {
        const j = nb[k], dd = bdist[i] + nd[k] * R;
        if (dd < bdist[j] && dd < 1.5e6) {
          bdist[j] = dd; bconv[j] = bconv[i]; bOther[j] = bOther[i]; key[j] = dd; h.push(j);
        }
      }
    }
  }

  // ---- tidal heating (W/m2): equatorial corridor and giant-facing bulges,
  // focused on the weak plate boundaries, area mean TIDAL_HEAT_W_M2 ----
  const nodeArea = nodeAreaWeights(N, G.ids, n);
  const tidal = tidalField(P, n, nodeArea, (i) => weakBoundary(bdist[i], bconv[i]));
  const ACT = tidalActivity(TIDAL_HEAT_W_M2);   // activity A, about 2.58
  const MT = tidalMaxMagnitude(ACT);              // largest tidal quake, about Mw 6.9
  const VOLC_MULT = Math.min(ACT, 2.5);           // more volcanoes than an Earth-like world
  const quakeRate = new Float32Array(n);          // M >= 5 per year per 10^4 km2
  const quakeMax = new Float32Array(n);           // largest credible magnitude (Mw)

  // ---- starting heights and how fast the plates lift each place ----
  const h = new Float64Array(n);
  const uplift = new Float32Array(n);   // m per erosion step
  const mount = new Float32Array(n);    // 0..1: how mountainous (for the detail formula)
  const ocean = new Uint8Array(n);
  const quake = new Float32Array(n), volc = new Float32Array(n), tsuSrc = new Uint8Array(n);
  // hotspots: plumes of hot rock under the plates (like Hawaii or Iceland)
  const hot = [];
  for (let k = 0, nh = 3 + Math.floor(rnd() * 5); k < nh; k++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    hot.push([r * Math.cos(a), z, r * Math.sin(a)]);
  }
  for (let i = 0; i < n; i++) {
    const c = crust[i], d = bdist[i] / 1000, cv = bconv[i];
    const land = smooth(-0.03, 0.08, c), otherLand = smooth(-0.03, 0.08, bOther[i]);
    let e;
    if (c >= 0) e = 30 + 900 * Math.pow(c, 1.1);
    else {
      const x = -c;
      e = -130 * smooth(0, 0.03, x) - 2870 * smooth(0.03, 0.065, x) - 1200 * smooth(0.065, 0.13, x) - 900 * smooth(0.13, 0.35, x);
    }
    let u = land * 2.5; // slow rise of all continents (they float on the mantle)
    if (cv > 0) {
      // collisions
      const s = clamp(cv, 0, 1.6);
      if (land > 0.3) {
        // continent hits continent (Himalaya) or ocean (Andes): a range a few hundred km wide
        const width = otherLand > 0.3 ? 380 : 230;
        const off = otherLand > 0.3 ? 0 : 140; // the range stands back from the trench
        const g = Math.exp(-(((d - off) / width) ** 2));
        u += s * 55 * g;
        mount[i] = Math.max(mount[i], clamp(s * g * 1.4, 0, 1));
      } else {
        // ocean side: a trench right at the edge, an island arc behind it
        e -= s * 4200 * Math.exp(-((d / 70) ** 2)) * (otherLand > 0.3 || c < -0.1 ? 1 : 0.5);
        const arc = Math.exp(-(((d - 180) / 60) ** 2)) * (otherLand > 0.3 ? 0 : 1);
        e += arc * s * 3800;
        mount[i] = Math.max(mount[i], clamp(arc * s, 0, 1));
      }
    } else if (cv < 0) {
      // plates pulling apart
      const s = clamp(-cv, 0, 1.6);
      if (land > 0.3) {
        // rift valley: a sunken floor between raised shoulders
        e += s * (-900 * Math.exp(-((d / 45) ** 2)) + 500 * Math.exp(-(((d - 110) / 60) ** 2)));
      } else {
        // mid-ocean ridge: a broad swell rising to ~2500 m below the sea
        e += s * 2400 * Math.exp(-((d / 450) ** 2)) * smooth(0.1, 0.25, -c);
      }
    }
    // the sides of plates that slide past each other get a little roughness
    if (Math.abs(cv) < 0.15 && d < 80 && land > 0.3) mount[i] = Math.max(mount[i], 0.25);
    // earthquakes and volcanoes, from the same plate edges
    {
      const s = clamp(Math.abs(cv), 0, 1.2) / 1.2;
      let qk = 0.45 * Math.exp(-((d / 110) ** 2)); // every plate edge shakes a little
      let vo = 0;
      if (cv > 0) {
        const cc = land > 0.3 && otherLand > 0.3;
        qk = Math.max(qk, s * Math.exp(-((d / (cc ? 550 : 320)) ** 2)));   // collisions and subduction: the strongest quakes
        if (!cc) vo = Math.max(vo, s * Math.exp(-(((d - 210) / 70) ** 2))); // volcanic arc behind the trench
      } else if (cv < 0) {
        qk = Math.max(qk, 0.55 * s * Math.exp(-((d / 90) ** 2)));
        vo = Math.max(vo, (land > 0.3 ? 0.7 : 0.35) * s * Math.exp(-((d / 60) ** 2))); // rift and ridge volcanoes
      }
      // tidal heat: hot, flexed crust melts and cracks more readily
      const hr = tidal[i] / TIDAL_HEAT_W_M2, weak = weakBoundary(bdist[i], cv);
      vo = Math.min(1, vo * (1 + 0.3 * Math.max(0, hr - 1)));
      vo = Math.max(vo, 0.6 * smooth(1.6, 3.2, hr) * (0.35 + 0.65 * weak));
      quake[i] = qk; volc[i] = vo;
      if (cv > 0.2 && d < 120) tsuSrc[i] = 1; // trenches start tsunamis
      // expected quakes (M >= 5 a year per 10^4 km2) and the largest credible
      // one: subduction up to Mw 9, collisions 8.5, transforms 7.5, rifts 7,
      // ridges 6.5, dying away from the boundary; plus the tidal flexing
      const cc = land > 0.3 && otherLand > 0.3;
      let mb, wb;
      if (cv > 0.15) { mb = cc ? 8.5 : 7.8 + 1.2 * s; wb = cc ? 550 : 320; }
      else if (cv < -0.15) { mb = land > 0.3 ? 7.0 : 6.5; wb = 120; }
      else { mb = 7.5; wb = 150; }
      mb = 5.5 + (mb - 5.5) * Math.exp(-((d / wb) ** 2));
      const mt = Math.min(MT, tidalMaxMagnitude(tidalActivity(tidal[i])));
      quakeRate[i] = 0.6 * qk * qk + 0.012 * ACT * hr;
      quakeMax[i] = Math.max(mb, mt);
    }
    for (const p of hot) {
      const ang = Math.acos(clamp(p[0] * P[i * 3] + p[1] * P[i * 3 + 1] + p[2] * P[i * 3 + 2], -1, 1)) * R / 1000;
      if (ang < 600) { const g = Math.exp(-((ang / 140) ** 2)); volc[i] = Math.max(volc[i], g); e += g * 2500; u += g * 4; }
    }
    h[i] = e;
    uplift[i] = c >= -0.02 || e > 0 ? u : 0;
    ocean[i] = e < 0 && c < 0 ? 1 : 0;
  }
  log(`plates: ${NP}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // ---- 2. erosion: uplift against rivers, until they balance ----
  const fill = new Float64Array(n);
  const rec = new Int32Array(n);        // where the water goes next
  const recL = new Float32Array(n);     // how far (m)
  const order = new Int32Array(n);      // nodes from the sea upwards
  const rain = new Float32Array(n);
  for (let i = 0; i < n; i++) rain[i] = 0.15 + moistureAt(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  const area = new Float64Array(n);
  const heap = new Heap(n * 9, fill);
  const seen = new Uint8Array(n);

  // Flood from the sea: every land point gets a downhill route to the sea
  // (pits fill up into lakes and spill over).
  function route() {
    seen.fill(0); heap.n = 0;
    let k = 0;
    for (let i = 0; i < n; i++) if (ocean[i]) { fill[i] = h[i]; seen[i] = 1; rec[i] = -1; heap.push(i); }
    while (heap.n) {
      const i = heap.pop();
      order[k++] = i;
      for (let q = start[i]; q < start[i + 1]; q++) {
        const j = nb[q];
        if (seen[j]) continue;
        seen[j] = 1;
        fill[j] = Math.max(h[j], fill[i] + 1e-3);
        rec[j] = i; recL[j] = nd[q] * R;
        heap.push(j);
      }
    }
    // a better route: the steepest way down to any neighbour already nearer the sea
    // (the flood order gives every node a valid receiver; this picks the steepest)
    for (let a = 0; a < k; a++) {
      const i = order[a];
      if (ocean[i]) continue;
      let best = (fill[i] - fill[rec[i]]) / recL[i], br = rec[i], bl = recL[i];
      for (let q = start[i]; q < start[i + 1]; q++) {
        const j = nb[q];
        if (fill[j] >= fill[i]) continue;
        const sl = (fill[i] - fill[j]) / (nd[q] * R);
        if (sl > best) { best = sl; br = j; bl = nd[q] * R; }
      }
      rec[i] = br; recL[i] = bl;
    }
    // rain gathers downstream
    for (let i = 0; i < n; i++) area[i] = cellArea * rain[i];
    for (let a = k - 1; a >= 0; a--) { const i = order[a]; if (rec[i] >= 0) area[rec[i]] += area[i]; }
    return k;
  }
  // Stream power erosion (Braun & Willett 2013), solved implicitly so it stays stable.
  const STEPS = 70, K = 1.6e-4, M = 0.45;
  let count = 0;
  for (let s = 0; s < STEPS; s++) {
    count = route();
    const ramp = s < STEPS - 10 ? 1 : 0.3;
    for (let a = 0; a < count; a++) {
      const i = order[a];
      if (ocean[i]) continue;
      const r = rec[i];
      h[i] = Math.max(h[i], fill[i] - 0.0) + uplift[i] * ramp;
      const f = K * Math.pow(area[i], M) / recL[i];
      const hr = h[r];
      if (h[i] > hr) h[i] = (h[i] + f * hr) / (1 + f);
    }
    // gentle hillslope creep, so peaks don't become needles
    if (s % 3 === 0) {
      const tmp = Float64Array.from(h);
      for (let i = 0; i < n; i++) {
        if (ocean[i]) continue;
        let m = 0, c = 0;
        for (let q = start[i]; q < start[i + 1]; q++) { m += tmp[nb[q]]; c++; }
        h[i] = tmp[i] * 0.85 + (m / c) * 0.15;
      }
    }
  }
  // ---- volcanoes: cones on the arcs and rifts, shields and island chains on hotspots ----
  // They are young, so they go on after erosion. The map gets only a broad,
  // low version of each (so rivers flow round them); the real cone with its
  // crater is drawn by the height formula in planet.js.
  const vol = [];          // VS numbers per volcano, see VS below
  const vnear = new Int32Array(n * 3).fill(-1); // up to 3 volcanoes near each node
  {
    const vr = mulberry32(hashString(String(seed) + '/volcanoes'));
    const gm = { N, S: G.S, ids: G.ids };
    const before = Float32Array.from(h);
    const hAt = (x, y, z) => sampleMapCubic(gm, before, x, y, z);
    const near = (x, y, z, km) => { // is there a volcano closer than km?
      for (let k = 0; k < vol.length; k += VS) {
        const dx = vol[k] - x, dy = vol[k + 1] - y, dz = vol[k + 2] - z;
        if ((dx * dx + dy * dy + dz * dz) * R * R < km * km * 1e6) return true;
      }
      return false;
    };
    // type: 0 cone (stratovolcano), 1 shield, 2 caldera field on a hotspot under a continent
    const add = (x, y, z, type, H, Rb, rc, cd, lakeFill, age) => {
      const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
      const base = hAt(x, y, z);
      // a sideways direction at the volcano, to measure angles round it
      let ex = -z, ey = 0, ez = x; if (Math.abs(y) > 0.9) { ex = 0; ey = z; ez = -y; }
      const el = Math.hypot(ex, ey, ez); ex /= el; ey /= el; ez /= el;
      const prof = (t) => (type === 0 ? (1 - t) * (1 - t) : (1 - t * t) * (1 - t * t));
      const rim = base + H * prof(rc / Rb);
      const lake = lakeFill > 0 && rim > 0 ? rim - cd * (1 - lakeFill) : -1e9;
      vol.push(x, y, z, base, H, Rb, rc, cd, type, lake, age, vr() * 100, ex, ey, ez, 0);
    };
    const nodeNear = (x, y, z) => {
      facePos(gm, x, y, z, FP);
      return G.ids[FP[0] * G.S * G.S + Math.round(clamp(FP[2], 0, N)) * G.S + Math.round(clamp(FP[1], 0, N))];
    };
    // move along the ground from p, in tangent direction t, by dist metres
    const move = (p, t, dist, out) => {
      const a = dist / R, c = Math.cos(a), s = Math.sin(a);
      out[0] = p[0] * c + t[0] * s; out[1] = p[1] * c + t[1] * s; out[2] = p[2] * c + t[2] * s;
      return out;
    };
    // 1. hotspots: the plate drifts over the plume, so a chain of older and
    // older volcanoes trails away in the direction the plate moves
    for (const hp of hot) {
      let p = hp.slice();
      const i0 = nodeNear(p[0], p[1], p[2]), pl = plate[i0];
      const onLand = h[i0] > 200;
      const K = 5 + Math.floor(vr() * 9);
      const top = 1500 + vr() * 2700;           // summit of the active one, m above sea
      const spacing = 55000 + vr() * 45000;
      const bendAt = vr() < 0.4 ? 2 + Math.floor(vr() * K) : 99; // chains sometimes bend
      const bend = (vr() - 0.5) * 1.6;
      const v = [0, 0, 0];
      for (let k = 0; k < K; k++) {
        const i = nodeNear(p[0], p[1], p[2]);
        if (plate[i] !== pl) break; // carried off the plate's edge
        const age = k / K;
        if (onLand) {
          // a wide caldera on a low swell (like Yellowstone); older ones sink into a lava plain
          const H = (900 + vr() * 600) * Math.pow(0.7, k);
          add(p[0], p[1], p[2], 2, H, 45000 + vr() * 25000, 12000 + vr() * 12000, 250 + vr() * 250 * (1 - age), k === 0 || vr() < 0.5 ? 0.5 + vr() * 0.4 : 0, age);
        } else {
          const base = hAt(p[0], p[1], p[2]);
          const sum = top - k * (450 + vr() * 400); // older islands sink and wear down
          const H = sum - base;
          if (H > 600) {
            const Rb = clamp(H * (6 + vr() * 3), 18000, 60000);
            const cal = k < 2 ? 1500 + vr() * 2500 : 600 + vr() * 1000;
            add(p[0], p[1], p[2], 1, H, Rb, cal, k < 2 ? 120 + vr() * 150 : 40, vr() < 0.3 ? 0.6 : 0, age);
          }
        }
        vel(pl, i, v);
        let tx = v[0], ty = v[1], tz = v[2];
        if (k >= bendAt) { // turn the chain
          const cx = p[1] * tz - p[2] * ty, cy = p[2] * tx - p[0] * tz, cz = p[0] * ty - p[1] * tx;
          tx += cx * bend; ty += cy * bend; tz += cz * bend;
        }
        const tl = Math.hypot(tx, ty, tz) || 1;
        // a little side-to-side wander
        const sx = p[1] * tz - p[2] * ty, sy = p[2] * tx - p[0] * tz, sz = p[0] * ty - p[1] * tx;
        const w = (vr() - 0.5) * 0.35;
        const t = [(tx + sx * w) / tl, (ty + sy * w) / tl, (tz + sz * w) / tl];
        const ttl = Math.hypot(t[0], t[1], t[2]);
        p = move(p, [t[0] / ttl, t[1] / ttl, t[2] / ttl], spacing * (0.8 + vr() * 0.4), [0, 0, 0]);
        const pl2 = Math.hypot(p[0], p[1], p[2]); p[0] /= pl2; p[1] /= pl2; p[2] /= pl2;
      }
    }
    // 2. volcanic arcs (behind trenches) and rifts: cones a few tens of km apart
    const cand = [];
    for (let i = 0; i < n; i++) if (volc[i] > 0.5 && bconv[i] !== 0) cand.push(i);
    for (let k = cand.length - 1; k > 0; k--) { const j = Math.floor(vr() * (k + 1)); const t = cand[k]; cand[k] = cand[j]; cand[j] = t; }
    for (const i of cand) {
      const nearHot = hot.some((q) => q[0] * P[i * 3] + q[1] * P[i * 3 + 1] + q[2] * P[i * 3 + 2] > Math.cos(450e3 / R));
      if (nearHot) continue;
      if (vr() > 0.35 * volc[i] * VOLC_MULT) continue; // tidal heat: x min(A, 2.5) volcanoes
      // a random spot inside the cell, so they don't line up on the grid
      const jit = 26000 / R;
      const x = P[i * 3] + (vr() - 0.5) * jit, y = P[i * 3 + 1] + (vr() - 0.5) * jit, z = P[i * 3 + 2] + (vr() - 0.5) * jit;
      const rift = bconv[i] < 0;
      if (near(x, y, z, rift ? 70 : 45 + vr() * 25)) continue;
      if (rift && h[i] < -500) continue; // ridge volcanoes under the deep sea: not drawn
      const shield = rift && vr() < 0.5;
      if (shield) {
        const H = 1000 + vr() * 1800;
        add(x, y, z, 1, H, H * (9 + vr() * 5), 800 + vr() * 1500, 60 + vr() * 120, vr() < 0.3 ? 0.5 : 0, vr() * 0.6);
      } else {
        const big = vr();
        // summits stop near 6.5 km above the sea, even on high plateaus
        const H = Math.min((1700 + 2800 * big * big) * (0.7 + 0.3 * volc[i]), Math.max(1200, 6500 - h[i] * 0.8));
        const caldera = vr() < 0.22;
        const Rb = H * (2.8 + vr() * 1.4);
        if (caldera) add(x, y, z, 0, H, Rb, 0.22 * Rb + vr() * 0.12 * Rb, 350 + vr() * 500, vr() < 0.75 ? 0.35 + vr() * 0.4 : 0, vr() * 0.5);
        else add(x, y, z, 0, H, Rb, 200 + vr() * 450, 80 + vr() * 160, 0, vr() * 0.8);
      }
    }
    // the broad, low version on the map, and which volcanoes each node should look at
    const nv = vol.length / VS;
    const stack = [];
    for (let k = 0; k < nv; k++) {
      const o = k * VS, x = vol[o], y = vol[o + 1], z = vol[o + 2];
      const H = vol[o + 4], Rb = vol[o + 5];
      const Rs = Math.max(Rb, 45000), Hs = H * Math.min(1, (Rb / 45000) ** 2) * (vol[o + 8] === 0 ? 0.6 : 0.85);
      const lim = Rs + 40000;
      vol[o + 15] = Rs;
      const seen2 = new Set();
      stack.length = 0; stack.push(nodeNear(x, y, z));
      while (stack.length) {
        const i = stack.pop();
        if (seen2.has(i)) continue; seen2.add(i);
        const dx = P[i * 3] - x, dy = P[i * 3 + 1] - y, dz = P[i * 3 + 2] - z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * R;
        if (d > lim) continue;
        // Keep the 3 closest volcanoes per node so a close cone is never evicted by 3 faraway volcanoes
        let slot = -1, worstD = d;
        for (let s = 0; s < 3; s++) {
          const cur = vnear[i * 3 + s];
          if (cur < 0) { slot = s; break; }
          const co = cur * VS;
          const cd = Math.hypot(P[i * 3] - vol[co], P[i * 3 + 1] - vol[co + 1], P[i * 3 + 2] - vol[co + 2]) * R;
          if (cd > worstD) { worstD = cd; slot = s; }
        }
        if (slot >= 0) vnear[i * 3 + slot] = k;
        if (d < Rs) {
          // never above the crater's floor, so the real crater stays open
          const prof = vol[o + 8] === 0 ? (1 - vol[o + 6] / Rb) ** 2 : (1 - (vol[o + 6] / Rb) ** 2) ** 2;
          const floor = vol[o + 3] + H * prof - vol[o + 7] - 150;
          const t = d / Rs, lift = Math.min(floor, vol[o + 3] + Hs * (1 - t * t) * (1 - t * t));
          if (lift > h[i]) h[i] = lift;
        }
        for (let q = start[i]; q < start[i + 1]; q++) stack.push(nb[q]);
      }
    }
    log(`volcanoes: ${nv}`);
  }

  count = route();
  const level = Float32Array.from(fill); // water surface along the rivers
  log(`erosion: ${STEPS} steps, ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // ---- 3. lakes and rivers ----
  // lake surface where the flood fill had to rise above the ground
  const lake = new Float32Array(n).fill(-1e9);
  // proper fill without the tiny slope, to find standing water
  {
    seen.fill(0); heap.n = 0;
    for (let i = 0; i < n; i++) if (ocean[i]) { fill[i] = h[i]; seen[i] = 1; heap.push(i); }
    while (heap.n) {
      const i = heap.pop();
      for (let q = start[i]; q < start[i + 1]; q++) {
        const j = nb[q];
        if (seen[j]) continue;
        seen[j] = 1; fill[j] = Math.max(h[j], fill[i]); heap.push(j);
      }
    }
    for (let i = 0; i < n; i++) if (!ocean[i] && fill[i] - h[i] > 3) { lake[i] = fill[i]; level[i] = fill[i]; }
  }
  // discharge (m3/s): rain over the catchment; ~1 m of rain a year at moisture 1
  const flow = new Float32Array(n);
  for (let i = 0; i < n; i++) flow[i] = (area[i] * 1.0) / 3.15e7 * 0.4; // 40% runs off
  const height = Float32Array.from(h);
  // the water level of every river and lake at each map point (wlev): a lake's
  // own level, or half a metre below the river's floor. Water never runs
  // uphill: going down any river the level never rises. Ground just upstream
  // of a lake that lies below the lake's surface joins the lake; then, from
  // the sources down, each point's level is clamped to at most the level of
  // every river flowing into it (where rivers or a lake meet, the lowest wins).
  const wlev = new Float32Array(n);
  for (let i = 0; i < n; i++) wlev[i] = lake[i] > -1e8 ? lake[i] : height[i] - 0.5;
  {
    const need = new Float32Array(n).fill(-1e9); // the highest lake level downstream
    for (let a = 0; a < count; a++) {
      const i = order[a], r = rec[i];
      if (ocean[i] || r < 0 || ocean[r]) continue;
      need[i] = Math.max(need[r], lake[r]);
      if (wlev[i] < need[i]) { lake[i] = need[i]; wlev[i] = need[i]; }
    }
  }
  for (let a = count - 1; a >= 0; a--) {
    const i = order[a], r = rec[i];
    if (ocean[i] || r < 0 || ocean[r]) continue;
    if (wlev[r] > wlev[i]) wlev[r] = wlev[i];
  }
  // the water level of every river at 7 points between each map point and the
  // next one down: the smooth map height half a metre down, kept between the
  // two map points' levels and never rising downstream (a lake keeps its level
  // to the end of the stretch)
  const rprof = new Int32Array(n).fill(-1);
  let nr = 0;
  for (let i = 0; i < n; i++) if (!ocean[i] && rec[i] >= 0 && flow[i] >= 20) rprof[i] = nr++;
  const rfloor = new Float32Array(nr * 7);
  {
    const gm = { N, S: G.S, ids: G.ids };
    for (let i = 0; i < n; i++) {
      const o = rprof[i];
      if (o < 0) continue;
      const r = rec[i];
      const top = wlev[i], bot = ocean[r] ? Math.min(top, height[r] - 0.5) : wlev[r];
      let last = top;
      for (let k = 1; k <= 7; k++) {
        const t = k / 8;
        if (lake[i] > -1e8) { rfloor[o * 7 + k - 1] = top; continue; }
        const x = P[i * 3] + (P[r * 3] - P[i * 3]) * t, y = P[i * 3 + 1] + (P[r * 3 + 1] - P[i * 3 + 1]) * t, z = P[i * 3 + 2] + (P[r * 3 + 2] - P[i * 3 + 2]) * t;
        const l = Math.hypot(x, y, z);
        // and always at least a tenth of the straight slope, so it never lies quite flat
        const ramp = bot + 0.1 * (top - bot) * (1 - t);
        const v = Math.max(ramp, Math.min(last, sampleMapCubic(gm, height, x / l, y / l, z / l) - 0.5));
        last = Math.min(top, Math.max(bot, v));
        rfloor[o * 7 + k - 1] = last;
      }
    }
  }
  // rock layers: where the rock lies in flat beds (plateaus and basins), and
  // how far the beds are lifted or lowered here (they tilt and fold gently)
  const layer = new Float32Array(n), shift = new Float32Array(n);
  {
    const nl = makeNoise3(mulberry32(hashString(String(seed) + '/layers')));
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const r = nl(x * 4.2 + 11.3, y * 4.2, z * 4.2) + 0.4 * nl(x * 11, y * 11 + 4.4, z * 11);
      layer[i] = smooth(0.05, 0.35, r) * (1 - Math.min(1, mount[i] * 2));
      shift[i] = 400 * nl(x * 7 + 3.1, y * 7, z * 7 + 50) + 60 * nl(x * 30, y * 30 + 7.7, z * 30 + 50);
    }
  }
  // the rock beds a river's waterfalls drop over: one height for the whole
  // river system (taken where it meets the sea), so the steps never climb
  const bshift = new Float32Array(n);
  for (let a = 0; a < count; a++) {
    const i = order[a], r = rec[i];
    bshift[i] = r < 0 || ocean[r] || ocean[i] ? shift[i] : bshift[r];
  }
  // glaciers of the ice ages: how strongly ice filled each valley (0..1).
  // A valley held a glacier when the highest ground above it rose over the
  // snowline; the ice flowed down until the air got too warm for it, and
  // near the poles it reached the sea and carved fjords.
  const glacier = new Float32Array(n);
  {
    const maxUp = Float32Array.from(height);
    for (let a = count - 1; a >= 0; a--) { const i = order[a], r = rec[i]; if (r >= 0 && maxUp[i] > maxUp[r]) maxUp[r] = maxUp[i]; }
    // mean temperature (°C), the same formula as PlanetShape.temperature, 5 °C colder in the ice ages
    const temp = (i, hh) => 28 - 48 * Math.pow(Math.abs(P[i * 3 + 1]), 1.4) - 5.1 * Math.max(0, hh) / 1000 - 5;
    for (let i = 0; i < n; i++) {
      if (ocean[i]) continue;
      glacier[i] = smooth(-1, -7, temp(i, maxUp[i])) * smooth(6, 1, temp(i, height[i]));
    }
  }
  // glacial work (0..1): ice cut U-shaped troughs and cirques only where it
  // had relief to work on, not on the plains
  const glac = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!(glacier[i] > 0)) continue;
    let mx = height[i];
    for (let q = start[i]; q < start[i + 1]; q++) mx = Math.max(mx, height[nb[q]]);
    glac[i] = glacier[i] * Math.max(smooth(150, 700, mx - height[i]), smooth(0.15, 0.5, mount[i]));
  }
  // fjords: where a glacier reached the sea it scoured its trough far below
  // sea level. fjord[i] is how far below the river's floor the trough goes;
  // it is set from the sea upwards and never grows going upstream, so the
  // floor (and the water) still only goes downhill
  const fjord = new Float32Array(n);
  for (let a = 0; a < count; a++) {
    const i = order[a], r = rec[i];
    // Lakes hold a flat surface and never carve below sea level as a fjord
    if (ocean[i] || r < 0 || flow[i] < RIVER_MIN || lake[i] > -1e8) continue;
    const own = 700 * glac[i] * (1 - smooth(0, 1100, height[i]));
    fjord[i] = ocean[r] ? own : Math.min(own, fjord[r]);
    if (fjord[i] < 1) fjord[i] = 0;
  }
  // past the coast the trough shallows again (the sill at a fjord's mouth)
  for (let i = 0; i < n; i++) { const r = rec[i]; if (!ocean[i] && r >= 0 && ocean[r]) fjord[r] = Math.max(fjord[r], fjord[i]); }
  log(`fjords: ${(() => { let c = 0; for (let i = 0; i < n; i++) if (!ocean[i] && rec[i] >= 0 && ocean[rec[i]] && fjord[i] > 150) c++; return c; })()} glaciated land: ${(() => { let c = 0, l = 0; for (let i = 0; i < n; i++) if (!ocean[i]) { l++; if (glac[i] > 0.5) c++; } return Math.round(100 * c / l); })()}%`);
  // springs: where a river begins (no river flows into that map point)
  const spring = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (!ocean[i] && flow[i] >= RIVER_MIN && rec[i] >= 0) spring[i] = 1;
  for (let i = 0; i < n; i++) if (flow[i] >= RIVER_MIN && rec[i] >= 0 && !ocean[i]) spring[rec[i]] = 0;
  // RIVERS: where rivers meet the sea. Big rivers reaching a low coast build a
  // delta: a fan of channels and flat land out into the sea. The others end in
  // an estuary: a funnel of tidal water, a drowned valley (estu: its half
  // width at the first sea point, m). Fjords have their own.
  const deltas = [];
  const dnear = new Int32Array(n * 2).fill(-1);
  const estu = new Float32Array(n);
  const segL = (i, r) => Math.hypot(P[r * 3] - P[i * 3], P[r * 3 + 1] - P[i * 3 + 1], P[r * 3 + 2] - P[i * 3 + 2]) * R;
  // mark every map point within reach of a feature centred at (x, y, z) in near (two per point)
  const markNear = (near, k, x, y, z, lim) => {
    const seen2 = new Set(), stack = [];
    facePos({ N, S: G.S }, x, y, z, FP);
    stack.push(G.ids[FP[0] * G.S * G.S + Math.round(clamp(FP[2], 0, N)) * G.S + Math.round(clamp(FP[1], 0, N))]);
    while (stack.length) {
      const i = stack.pop();
      if (seen2.has(i)) continue; seen2.add(i);
      const d = Math.hypot(P[i * 3] - x, P[i * 3 + 1] - y, P[i * 3 + 2] - z) * R;
      if (d > lim) continue;
      if (near[i * 2] < 0) near[i * 2] = k; else if (near[i * 2 + 1] < 0) near[i * 2 + 1] = k;
      for (let q = start[i]; q < start[i + 1]; q++) stack.push(nb[q]);
    }
  };
  {
    const dr = mulberry32(hashString(String(seed) + '/deltas'));
    let ne = 0;
    for (let i = 0; i < n; i++) {
      const r = rec[i];
      if (ocean[i] || r < 0 || !ocean[r] || flow[i] < 60 || lake[i] > -1e8) continue;
      const u = dr(), u2 = dr(), u3 = dr(), u4 = dr();
      if (fjord[i] > 30) continue;
      // deltas: the bigger the river and the lower the coast, the likelier
      // (Earth has dozens of big ones: Nile, Ganges, Mississippi, Niger...)
      const isDelta = height[i] < 160 && (flow[i] >= 1500 || (flow[i] >= 350 && u < 0.5 && height[i] < 120) || (flow[i] >= 150 && u < 0.15 && height[i] < 60));
      if (!isDelta) {
        // an estuary: half width at the first sea point, about 60 channel widths
        estu[i] = clamp(90 * Math.sqrt(flow[i]) * (0.6 + 0.8 * u2), 400, 12000);
        ne++;
        continue;
      }
      // seaward direction, along the ground
      let tx = P[r * 3] - P[i * 3], ty = P[r * 3 + 1] - P[i * 3 + 1], tz = P[r * 3 + 2] - P[i * 3 + 2];
      const up = tx * P[i * 3] + ty * P[i * 3 + 1] + tz * P[i * 3 + 2];
      tx -= up * P[i * 3]; ty -= up * P[i * 3 + 1]; tz -= up * P[i * 3 + 2];
      const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
      const Rd = clamp(15000 * Math.pow(flow[i] / 1000, 0.55), 9000, 100000);
      deltas.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], tx, ty, tz, Rd, 1.3 + u3 * 1.1, 4 + Math.min(7, Math.floor(flow[i] / 2000) + Math.floor(u4 * 3)), u2 * 100, flow[i], i); // (the last: the river's mouth)
    }
    const nd = deltas.length / DS;
    for (let k = 0; k < nd; k++) { const o = k * DS; markNear(dnear, k, deltas[o], deltas[o + 1], deltas[o + 2], deltas[o + 6] + 40000); }
    log(`deltas: ${nd}, estuaries: ${ne}`);
  }
  // RIVERS: alluvial fans: where a steep mountain stream comes out onto a flat
  // basin it drops its gravel in a cone spreading from the valley's mouth.
  // fans: FS numbers each (see FS); fnear: the fans near each map point.
  const fans = [];
  const fnear = new Int32Array(n * 2).fill(-1);
  {
    const fr = mulberry32(hashString(String(seed) + '/fans'));
    const upS = new Float32Array(n), upQ = new Float32Array(n), upI = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const r = rec[i];
      if (ocean[i] || r < 0 || ocean[r] || flow[i] < RIVER_MIN) continue;
      if (flow[i] > upQ[r]) { upQ[r] = flow[i]; upS[r] = Math.max(0, (height[i] - height[r]) / segL(i, r)); upI[r] = i; }
    }
    for (let i = 0; i < n; i++) {
      const r = rec[i], j = upI[i];
      if (ocean[i] || r < 0 || ocean[r] || j < 0 || lake[i] > -1e8 || lake[j] > -1e8 || flow[i] < RIVER_MIN) continue;
      const S = Math.max(0, (height[i] - height[r]) / segL(i, r));
      if (!(upS[i] > 0.01 && S < 0.004 && height[i] > 5 && glac[i] < 0.5)) continue;
      const u = fr(), u2 = fr(), u3 = fr();
      // the apex: three quarters of the way down the steep stretch, at the mountains' foot
      let ax = P[j * 3] + 0.75 * (P[i * 3] - P[j * 3]), ay = P[j * 3 + 1] + 0.75 * (P[i * 3 + 1] - P[j * 3 + 1]), az = P[j * 3 + 2] + 0.75 * (P[i * 3 + 2] - P[j * 3 + 2]);
      const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
      // it opens downstream (the steep stream's direction, along the ground)
      let tx = P[i * 3] - P[j * 3], ty = P[i * 3 + 1] - P[j * 3 + 1], tz = P[i * 3 + 2] - P[j * 3 + 2];
      const up = tx * ax + ty * ay + tz * az;
      tx -= up * ax; ty -= up * ay; tz -= up * az;
      const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
      const Rf = clamp(2200 * Math.pow(upQ[i], 0.3), 3000, 15000) * (0.8 + 0.4 * u);
      const Hf = Rf * (0.012 + 0.012 * u2);  // a few % slope near the apex
      fans.push(ax, ay, az, tx, ty, tz, Rf, Hf, 1.0 + 0.5 * u3, u * 100, upQ[i], i);
    }
    const nf = fans.length / FS;
    for (let k = 0; k < nf; k++) { const o = k * FS; markNear(fnear, k, fans[o], fans[o + 1], fans[o + 2], fans[o + 6] * 1.3 + 25000); }
    log(`alluvial fans: ${nf}`);
  }
  // how far below its valley floor a river may drop in falls (fallCap) and
  // rapids (rapidCap), in metres. Steep rivers get falls; and going upstream
  // from a plain the allowance grows only as fast as the ground rises, so the
  // gorge below the last fall always runs out before the river reaches the plain.
  const fallCap = new Float32Array(n), rapidCap = new Float32Array(n);
  for (let a = 0; a < count; a++) {
    const i = order[a], r = rec[i];
    if (ocean[i] || r < 0 || lake[i] > -1e8) continue;
    const dh = ocean[r] ? 0 : Math.max(0, wlev[i] - wlev[r]), S = Math.max(0, (h[i] - h[r]) / recL[i]);
    fallCap[i] = Math.min(300 * smooth(0.006, 0.022, S), fallCap[r] + 0.8 * dh);
    rapidCap[i] = Math.min(2.5 * smooth(0.0015, 0.005, S), rapidCap[r] + 0.8 * dh);
  }

  // ---- 4. where the dangers belong ----
  const isSea = (x, y, z) => sampleMap({ N, S: G.S, ids: G.ids }, height, x, y, z) < 0;
  const TILT = 26.7; // the giant's tilt, which gives the moon its seasons and tropics
  const look = (i, distKm, bearing, out) => { // the point distKm away in a direction (0 = north, 90 = east)
    const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
    let ex = -pz, ez = px; const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
    let nx = -px * py, ny = 1 - py * py, nz = -pz * py; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const a = distKm * 1000 / R, b = bearing * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    out[0] = px * ca + (nx * Math.cos(b) + ex * Math.sin(b)) * sa;
    out[1] = py * ca + ny * Math.cos(b) * sa;
    out[2] = pz * ca + (nz * Math.cos(b) + ez * Math.sin(b)) * sa;
    return out;
  };
  const q3 = [0, 0, 0];
  const latOf = (i) => Math.asin(P[i * 3 + 1]) * 180 / Math.PI;
  // spread outwards from sources over the grid; cost per metre given by costAt
  function spread(src, costAt, maxCost) {
    const dist = new Float64Array(n).fill(Infinity);
    const hp = new Heap(n * 9, dist);
    for (let i = 0; i < n; i++) if (src[i]) { dist[i] = 0; hp.push(i); }
    const doneS = new Uint8Array(n);
    while (hp.n) {
      const i = hp.pop();
      if (doneS[i]) continue; doneS[i] = 1;
      for (let k = start[i]; k < start[i + 1]; k++) {
        const j = nb[k], c = costAt(j);
        if (c === Infinity) continue;
        const dd = dist[i] + nd[k] * R * c;
        if (dd < dist[j] && dd < maxCost) { dist[j] = dd; hp.push(j); }
      }
    }
    return dist;
  }
  // tropical cyclones (typhoons, hurricanes): born over wide warm oceans at 6-24°,
  // where the trade winds have piled up warm water on the west side of the ocean
  const birth = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!ocean[i]) continue;
    const la = Math.abs(latOf(i));
    if (la < 6 || la > 24) continue;
    let fetch = 0;
    for (const km of [800, 1600, 2400, 3200]) { look(i, km, 90, q3); if (isSea(q3[0], q3[1], q3[2])) fetch++; }
    if (fetch >= 3) birth[i] = 1;
  }
  const cycD = spread(birth, (j) => (Math.abs(latOf(j)) > 42 ? Infinity : ocean[j] ? 1 : 6), 3.2e6);
  const cyclone = new Float32Array(n);
  for (let i = 0; i < n; i++) if (cycD[i] < Infinity) cyclone[i] = Math.exp(-((cycD[i] / 1.6e6) ** 2));
  // tsunamis: coasts and low ground facing a trench
  const tsuD = spread(tsuSrc, (j) => (ocean[j] ? 1 : h[j] < 60 ? 25 : Infinity), 4e6);
  const tsunami = new Float32Array(n);
  for (let i = 0; i < n; i++) if (!ocean[i] && tsuD[i] < Infinity) tsunami[i] = Math.exp(-((tsuD[i] / 2e6) ** 2));
  // monsoons: tropical and subtropical land at the edge of a big continent with
  // ocean towards the equator. In summer the continent heats, sucks in wet sea
  // air and it rains for months; in winter the wind turns and it is dry.
  const monsoon = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (ocean[i] || h[i] < 0) continue;
    const la = latOf(i), al = Math.abs(la);
    if (al < 4 || al > TILT + 12) continue;
    let landN = 0;
    for (let k = 0; k < 12; k++) { look(i, 1800, k * 30, q3); if (!isSea(q3[0], q3[1], q3[2])) landN++; }
    let seaEq = 0;
    const toEq = la > 0 ? 180 : 0;
    for (const km of [700, 1300, 1900]) for (const db of [-35, 0, 35]) { look(i, km, toEq + db, q3); if (isSea(q3[0], q3[1], q3[2])) seaEq++; }
    monsoon[i] = smooth(3, 9, al) * (1 - smooth(TILT + 2, TILT + 12, al)) * smooth(4, 9, landN) * smooth(2, 6, seaEq);
  }
  // hydrothermal vents (0..1): sea floor deeper than 200 m, on spreading
  // ridges and volcanic ground, stronger where the tides heat the rock
  const vent = new Float32Array(n);
  {
    const sA = Math.min(ACT, 2.5) / 2.5;
    for (let i = 0; i < n; i++) {
      if (!ocean[i] || height[i] > -200) continue;
      const ridge = bconv[i] < 0 ? (clamp(-bconv[i], 0, 1.2) / 1.2) * Math.exp(-((bdist[i] / 120e3) ** 2)) : 0;
      const heat = smooth(0.8, 3, tidal[i] / TIDAL_HEAT_W_M2);
      vent[i] = clamp(1.6 * (0.65 * Math.max(ridge, volc[i]) + 0.35 * heat) * (0.5 + 0.5 * heat) * (0.4 + 0.6 * sA), 0, 1);
    }
  }
  {
    let rq = 0, ra = 0, mx = 0;
    for (let i = 0; i < n; i++) { rq += quakeRate[i] * nodeArea[i]; ra += nodeArea[i]; mx = Math.max(mx, quakeMax[i]); }
    log(`tides: A ${ACT.toFixed(2)}, M>=5 quakes ${Math.round(rq / ra * 4 * Math.PI * R * R / 1e10)} a year, largest Mw ${mx.toFixed(1)}`);
  }
  let land = 0, maxH = -1e9, minH = 1e9;
  for (let i = 0; i < n; i++) { if (height[i] > 0) land++; maxH = Math.max(maxH, height[i]); minH = Math.min(minH, height[i]); }
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s: land ${(land / n * 100).toFixed(0)}%, highest ${maxH.toFixed(0)} m, deepest ${minH.toFixed(0)} m`);
  return { N, S: G.S, n, ids: G.ids, P: Float32Array.from(P), height, mount, lake, level, flow, rec, plate, ocean,
    quake, volc, tsunami, cyclone, monsoon, vol: Float64Array.from(vol), vnear, fallCap, rapidCap, rprof, rfloor, spring, deltas: Float64Array.from(deltas), dnear, estu, fans: Float64Array.from(fans), fnear, layer, shift, glacier, glac, fjord, wlev, bshift,
    // tidal heating (tidal.js): tidalHeat is the same array under the name weather.js reads
    tidal, tidalHeat: tidal, tidalActivity: ACT, vent, quakeRate, quakeMax };
}

// Which face a direction falls on, and its fractional grid position there.
function facePos(map, x, y, z, out) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const f = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  const F = FACES[f];
  const dn = x * F.n[0] + y * F.n[1] + z * F.n[2];
  const a = Math.atan((x * F.u[0] + y * F.u[1] + z * F.u[2]) / dn) / Q4;
  const b = Math.atan((x * F.v[0] + y * F.v[1] + z * F.v[2]) / dn) / Q4;
  out[0] = f; out[1] = (a + 1) * 0.5 * map.N; out[2] = (b + 1) * 0.5 * map.N;
  return out;
}
const FP = [0, 0, 0];
export const LAST = { node: 0, base: 0, i: 0, j: 0, ti: 0, tj: 0 }; // the grid node nearest the last sampleMapCubic

// Bilinear lookup of another field at the same place as the last sampleMapCubic.
export function sampleLast(map, field) {
  const S = map.S, ids = map.ids, o = LAST.base + LAST.j * S + LAST.i, ti = LAST.ti, tj = LAST.tj;
  return (field[ids[o]] * (1 - ti) + field[ids[o + 1]] * ti) * (1 - tj) + (field[ids[o + S]] * (1 - ti) + field[ids[o + S + 1]] * ti) * tj;
}
const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

// Smooth (bicubic) lookup: no visible creases along the grid lines.
export function sampleMapCubic(map, field, x, y, z) {
  facePos(map, x, y, z, FP);
  const N = map.N, S = map.S, base = FP[0] * S * S, ids = map.ids;
  const fi = clamp(FP[1], 0, N - 1e-6), fj = clamp(FP[2], 0, N - 1e-6);
  const i = fi | 0, j = fj | 0, ti = fi - i, tj = fj - j;
  LAST.node = ids[base + (tj < 0.5 ? j : j + 1) * S + (ti < 0.5 ? i : i + 1)];
  LAST.base = base; LAST.i = i; LAST.j = j; LAST.ti = ti; LAST.tj = tj;
  const row = (jj) => {
    jj = clamp(jj, 0, N);
    const o = base + jj * S;
    return cr(field[ids[o + clamp(i - 1, 0, N)]], field[ids[o + i]], field[ids[o + i + 1]], field[ids[o + clamp(i + 2, 0, N)]], ti);
  };
  return cr(row(j - 1), row(j), row(j + 1), row(j + 2), tj);
}

// The rivers near a direction: calls fn(nodeId, receiverId, t, distanceMetres)
// for each river segment within reach (flow of at least qMin).
export function nearRivers(map, x, y, z, R, qMin, fn) {
  // near a face's edge, the rivers just across it count too
  const top = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - 0.04;
  if (x > top) nearRiversOn(map, 0, x, y, z, R, qMin, fn);
  if (-x > top) nearRiversOn(map, 1, x, y, z, R, qMin, fn);
  if (y > top) nearRiversOn(map, 2, x, y, z, R, qMin, fn);
  if (-y > top) nearRiversOn(map, 3, x, y, z, R, qMin, fn);
  if (z > top) nearRiversOn(map, 4, x, y, z, R, qMin, fn);
  if (-z > top) nearRiversOn(map, 5, x, y, z, R, qMin, fn);
}

function nearRiversOn(map, f, x, y, z, R, qMin, fn) {
  const F = FACES[f], dn = x * F.n[0] + y * F.n[1] + z * F.n[2];
  const fa = (Math.atan((x * F.u[0] + y * F.u[1] + z * F.u[2]) / dn) / Q4 + 1) * 0.5 * map.N;
  const fb = (Math.atan((x * F.v[0] + y * F.v[1] + z * F.v[2]) / dn) / Q4 + 1) * 0.5 * map.N;
  const N = map.N, S = map.S, base = f * S * S, ids = map.ids, P = map.P;
  const i0 = Math.floor(fa), j0 = Math.floor(fb);
  if (i0 < -3 || j0 < -3 || i0 > N + 2 || j0 > N + 2) return;
  for (let jj = Math.max(0, j0 - 1); jj <= Math.min(N, j0 + 2); jj++) {
    for (let ii = Math.max(0, i0 - 1); ii <= Math.min(N, i0 + 2); ii++) {
      const a = ids[base + jj * S + ii];
      if (map.flow[a] < qMin || map.ocean[a]) continue;
      const b = map.rec[a];
      if (b < 0) continue;
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
      const ex = P[b * 3] - ax, ey = P[b * 3 + 1] - ay, ez = P[b * 3 + 2] - az;
      const ee = ex * ex + ey * ey + ez * ez;
      const t = clamp(((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / ee, 0, 1);
      const dx = x - ax - t * ex, dy = y - ay - t * ey, dz = z - az - t * ez;
      // sideways distance only: the straight line between two map points dips
      // below the ground (up to ~40 m mid-way), which must not count
      const up = dx * x + dy * y + dz * z;
      fn(a, b, t, Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - up * up)) * R);
    }
  }
}

// Smooth lookup of a map field at a unit direction (bilinear on the cube face).
export function sampleMap(map, field, x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const f = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  const F = FACES[f];
  const dn = x * F.n[0] + y * F.n[1] + z * F.n[2];
  const a = Math.atan((x * F.u[0] + y * F.u[1] + z * F.u[2]) / dn) / Q4;
  const b = Math.atan((x * F.v[0] + y * F.v[1] + z * F.v[2]) / dn) / Q4;
  const N = map.N, S = map.S;
  const fi = clamp((a + 1) * 0.5 * N, 0, N - 1e-6), fj = clamp((b + 1) * 0.5 * N, 0, N - 1e-6);
  const i = fi | 0, j = fj | 0, ti = fi - i, tj = fj - j;
  const base = f * S * S, ids = map.ids;
  const v00 = field[ids[base + j * S + i]], v10 = field[ids[base + j * S + i + 1]];
  const v01 = field[ids[base + (j + 1) * S + i]], v11 = field[ids[base + (j + 1) * S + i + 1]];
  return (v00 * (1 - ti) + v10 * ti) * (1 - tj) + (v01 * (1 - ti) + v11 * ti) * tj;
}

// The grid cell a direction falls in (face, column, row), for finding nearby rivers.
export function cellOf(map, x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const f = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  const F = FACES[f];
  const dn = x * F.n[0] + y * F.n[1] + z * F.n[2];
  const a = Math.atan((x * F.u[0] + y * F.u[1] + z * F.u[2]) / dn) / Q4;
  const b = Math.atan((x * F.v[0] + y * F.v[1] + z * F.v[2]) / dn) / Q4;
  return [f, clamp(Math.floor((a + 1) * 0.5 * map.N), 0, map.N - 1), clamp(Math.floor((b + 1) * 0.5 * map.N), 0, map.N - 1)];
}
