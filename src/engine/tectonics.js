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
//
// The map is a cube wrapped onto the sphere (6 faces of N x N cells, about
// 30 km apart at N = 256). Finer detail is added on top by the height
// formula in planet.js.

import { hashString, mulberry32, makeNoise3 } from '../noise.js';

export const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
const Q4 = Math.PI / 4;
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
      quake[i] = qk; volc[i] = vo;
      if (cv > 0.2 && d < 120) tsuSrc[i] = 1; // trenches start tsunamis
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
  let land = 0, maxH = -1e9, minH = 1e9;
  for (let i = 0; i < n; i++) { if (height[i] > 0) land++; maxH = Math.max(maxH, height[i]); minH = Math.min(minH, height[i]); }
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s: land ${(land / n * 100).toFixed(0)}%, highest ${maxH.toFixed(0)} m, deepest ${minH.toFixed(0)} m`);
  return { N, S: G.S, n, ids: G.ids, P: Float32Array.from(P), height, mount, lake, level, flow, rec, plate, ocean,
    quake, volc, tsunami, cyclone, monsoon };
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
const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

// Smooth (bicubic) lookup: no visible creases along the grid lines.
export function sampleMapCubic(map, field, x, y, z) {
  facePos(map, x, y, z, FP);
  const N = map.N, S = map.S, base = FP[0] * S * S, ids = map.ids;
  const fi = clamp(FP[1], 0, N - 1e-6), fj = clamp(FP[2], 0, N - 1e-6);
  const i = fi | 0, j = fj | 0, ti = fi - i, tj = fj - j;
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
      fn(a, b, t, Math.sqrt(dx * dx + dy * dy + dz * dz) * R);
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
