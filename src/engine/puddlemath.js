// Rain puddles in real hollows (pure maths: no three.js, testable in node).
// puddles.js samples a small grid of ground heights round the player and runs it.
//
// 1. The grid is filled up to its spill levels (priority flood, Barnes et al.
//    2014): every closed hollow, a dug pit included, gets the level at which
//    water would start to run out over its lowest rim. Water is never put above
//    that level, so it never runs uphill.
// 2. Each hollow keeps a volume of water: rain on it, plus runoff from the
//    ground that drains into it (only the part of the rain the soil cannot drink),
//    minus soaking-in through its wet floor and evaporation. Its level comes from
//    the volume, filling the lowest cells first.
// Infiltration: saturated hydraulic conductivity, Rawls, Brakensiek & Saxton
// (1982): sand 210 mm/h, loamy sand 61, sandy loam 26, loam 13, silt loam 6.8,
// clay loam 2.3, clay 0.6. Gravel drinks hundreds of mm/h; solid rock and ice
// almost nothing. Evaporation from open water: typically 2-8 mm a day, up to
// about 0.5-1 mm/h in hot, sunny, windy weather (e.g. Shuttleworth 1993).

// Saturated infiltration rate (mm/h) by mineral id (minerals.js MineralId).
// soil 1 (taken as silt loam) sand 2 gravel 3 clay 4 limestone 5 sandstone 6 shale 7 ... ice 17 peat 18 ash 19 tuff 20 salt 21
const KS = { 1: 6.8, 2: 210, 3: 500, 4: 0.6, 5: 0.2, 6: 1, 7: 0.05, 17: 0, 18: 4, 19: 60, 20: 1, 21: 0.5 };
export const infiltrationRate = (mineral) => (KS[mineral] !== undefined ? KS[mineral] : 0.05);

// Open-water evaporation (mm/h) from air temperature (C), daylight (0..1) and wind (m/s).
export function evaporationRate(tempC, light, wind) {
  const base = Math.max(0, 0.03 + 0.012 * tempC);        // ~0.33 mm/h at 25 C in full sun, calm
  return base * (0.35 + 0.65 * Math.max(0, Math.min(1, light))) * (1 + 0.12 * Math.max(0, wind));
}

// A tiny binary heap of [value, index] pairs, smallest value first.
class Heap {
  constructor() { this.v = []; this.i = []; }
  get size() { return this.v.length; }
  push(val, idx) {
    const v = this.v, ii = this.i; let k = v.length; v.push(val); ii.push(idx);
    while (k > 0) { const p = (k - 1) >> 1; if (v[p] <= val) break; v[k] = v[p]; ii[k] = ii[p]; k = p; }
    v[k] = val; ii[k] = idx;
  }
  pop() {
    const v = this.v, ii = this.i, top = ii[0], lv = v.pop(), li = ii.pop(), n = v.length;
    if (n) {
      let k = 0;
      for (;;) { let c = 2 * k + 1; if (c >= n) break; if (c + 1 < n && v[c + 1] < v[c]) c++; if (v[c] >= lv) break; v[k] = v[c]; ii[k] = ii[c]; k = c; }
      v[k] = lv; ii[k] = li;
    }
    return top;
  }
}

const DA = [1, -1, 0, 0], DB = [0, 0, 1, -1];

// Spill level of every cell of an nx x ny height grid (edges drain away).
export function fillDepressions(H, nx, ny) {
  const n = nx * ny, W = new Float64Array(n), done = new Uint8Array(n), q = new Heap();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (i && j && i < nx - 1 && j < ny - 1) continue;
    const k = i + j * nx; W[k] = H[k]; done[k] = 1; q.push(H[k], k);
  }
  while (q.size) {
    const k = q.pop(), i = k % nx, j = (k - i) / nx, wk = W[k];
    for (let d = 0; d < 4; d++) {
      const a = i + DA[d], b = j + DB[d];
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const m = a + b * nx;
      if (done[m]) continue;
      done[m] = 1; W[m] = Math.max(H[m], wk); q.push(W[m], m);
    }
  }
  return W;
}

// The hollows: connected cells whose spill level stands above the ground. For
// each: its cells sorted from the lowest, the spill level, its catchment (cells
// draining into it, steepest descent on the ground), and the volume it holds full.
export function findHollows(H, nx, ny, cellArea = 1, eps = 0.003) {
  const n = nx * ny, W = fillDepressions(H, nx, ny), lab = new Int32Array(n).fill(-1), hollows = [];
  for (let k = 0; k < n; k++) {
    if (lab[k] >= 0 || W[k] - H[k] <= eps) continue;
    const id = hollows.length, cells = [k], spill = W[k];
    lab[k] = id;
    for (let s = 0; s < cells.length; s++) {
      const c = cells[s], i = c % nx, j = (c - i) / nx;
      for (let d = 0; d < 4; d++) {
        const a = i + DA[d], b = j + DB[d];
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const m = a + b * nx;
        if (lab[m] >= 0 || W[m] - H[m] <= eps || Math.abs(W[m] - spill) > 1e-6) continue;
        lab[m] = id; cells.push(m);
      }
    }
    cells.sort((p, q) => H[p] - H[q]);
    let cap = 0; for (const c of cells) cap += (spill - H[c]) * cellArea;
    hollows.push({ cells, spill, cap, catch: 0, vol: 0, level: H[cells[0]] });
  }
  // catchment: follow the steepest way down from every dry cell
  const to = new Int32Array(n).fill(-2), path = new Int32Array(n);
  const follow = (k) => {
    let c = k, np = 0;
    while (to[c] === -2 && lab[c] < 0) {
      path[np++] = c;
      const i = c % nx, j = (c - i) / nx;
      if (!i || !j || i === nx - 1 || j === ny - 1) { to[c] = -1; break; }
      let best = -1, bh = H[c];
      for (let d = 0; d < 4; d++) { const m = i + DA[d] + (j + DB[d]) * nx; if (H[m] < bh) { bh = H[m]; best = m; } }
      if (best < 0) { to[c] = -1; break; }
      c = best;
    }
    const end = lab[c] >= 0 ? lab[c] : to[c];
    for (let q = 0; q < np; q++) to[path[q]] = end;
    return end;
  };
  for (let k = 0; k < n; k++) if (lab[k] < 0) { const h = follow(k); if (h >= 0) hollows[h].catch += cellArea; }
  return { W, lab, hollows };
}

// Water level for a volume in a hollow (fills the lowest cells first, never above the spill level).
export function levelForVolume(hollow, H, vol, cellArea = 1) {
  const c = hollow.cells;
  if (vol <= 0) return H[c[0]];
  if (vol >= hollow.cap) return hollow.spill;
  let sum = 0;
  for (let k = 0; k < c.length; k++) {
    sum += H[c[k]];
    const L = (vol / cellArea + sum) / (k + 1);
    if (k + 1 === c.length || L <= H[c[k + 1]]) return Math.min(L, hollow.spill);
  }
  return hollow.spill;
}

// Wet floor area (m2) at a level.
export function wetArea(hollow, H, level, cellArea = 1) {
  let a = 0; for (const c of hollow.cells) { if (H[c] < level) a += cellArea; else break; }
  return a;
}

// One step of a hollow's water: dt in s, rain, infiltration and evaporation in mm/h.
export function stepHollow(hollow, H, dt, rain, ks, evap, cellArea = 1) {
  const mps = 1 / 3.6e6;                                     // mm/h -> m/s
  const area = hollow.cells.length * cellArea;
  const runoff = Math.max(0, rain - ks);                     // what the soil round it cannot drink
  const wet = wetArea(hollow, H, hollow.level, cellArea);
  // rain on the pool itself, plus what runs off the dry part of the hollow and its catchment
  const inflow = (rain * wet + runoff * (area - wet + hollow.catch)) * mps;
  const loss = (ks + evap) * wet * mps;
  hollow.vol = Math.max(0, Math.min(hollow.cap, hollow.vol + (inflow - loss) * dt));   // the rest spills over the rim
  hollow.level = levelForVolume(hollow, H, hollow.vol, cellArea);
  return hollow.level;
}
