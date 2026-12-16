// Tides, storm surge and waves for the full-size moon.
//
// THE TIDE ITSELF
// The moon is locked to the giant, so the giant's huge tidal bulge stands
// still. But the orbit is slightly eccentric: once per orbit (59.9 h) the
// giant comes a little nearer and the bulge swells, and the moon's steady
// spin against its uneven orbital speed rocks the bulge east and west. In
// the open ocean that makes a tide of about 3 m (TIDE_OCEAN_M), with this
// shape (Europa's eccentricity tide, in moon coordinates, x toward the giant):
//   radial part     P2(x) * cos M      (swelling, strongest under the giant)
//   librating part  2 x z * sin M      (rocking, strongest 45 degrees east and west)
// where M is the orbit's mean anomaly.
//
// WHY COASTS DIFFER (worked out from the seed's map, once per world)
// - Shoaling: a tide wave slows and piles up over shallow shelves (Green's
//   law, amplitude ~ depth^-1/4).
// - Funnelling: bays that close in around a place squeeze the water higher.
// - Resonance: a gulf or shelf sloshes with its own period, four times the
//   time a long wave takes to run its length (sqrt(g h) speed). The nearer
//   that is to the 59.9 h forcing, the bigger the tide (damped, so at most
//   about 4 times). The tide also comes later the further it must travel.
// STORM SURGE: low pressure lifts the sea 1 cm per hPa; onshore wind piles
// water up across the shelf (wind stress times shelf width over depth).
// WAVES: significant wave height from wind speed and the fetch of open water
// upwind (JONSWAP growth, capped by full development and by depth).
//
// Contract (WEATHER.md): new Tides(map, R); *build(); level(x,y,z,t);
// surge(x,y,z,w); waves(x,y,z,w); all positions are unit directions.

import { sampleMap } from './tectonics.js';
import { ORBIT_HOURS, TIDE_OCEAN_M, GRAVITY } from '../environment.js';

export const TNX = 512, TNY = 256, TNC = TNX * TNY;
const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ZETA = 0.12;              // damping of the coastal sloshing
const M0 = 1.3;                 // the orbit's phase at t = 0

// open-ocean tide pattern (unnormalised) at a unit direction, its two parts
function openParts(x, y, z) { return [0.75 * (3 * x * x - 1) / 2, 2 * x * z]; }
// the largest open-ocean amplitude over the sphere, to scale to TIDE_OCEAN_M / 2
const NORM = (() => {
  let m = 0;
  for (let la = -90; la <= 90; la += 3) for (let lo = -180; lo < 180; lo += 3) {
    const c = Math.cos(la * D2R), [p, l] = openParts(c * Math.cos(lo * D2R), Math.sin(la * D2R), c * Math.sin(lo * D2R));
    m = Math.max(m, Math.hypot(p, l));
  }
  return (TIDE_OCEAN_M / 2) / m;
})();

export class Tides {
  constructor(map, R) {
    this.map = map; this.R = R;
    const F = () => new Float32Array(TNC);
    this.sea = new Uint8Array(TNC);
    this.depth = F();     // m below sea level (0 on land)
    this.Ac = F(); this.As = F();   // amplification times cos and sin of the phase lag
    this.amp = F();       // amplification alone (for the HUD and the queries)
    this.lagH = F();      // the tide's delay (h)
    this.shelfL = F();    // width of shallow shelf crossed to get here (m)
    this.shelfH = F();    // its mean depth (m)
    this.nE = F(); this.nN = F();   // landward direction at the coast (east, north)
    this.ready = false;
  }
  idx(i, j) { return j * TNX + (((i % TNX) + TNX) % TNX); }
  static dirOf(i, j) {
    const la = (-90 + ((j + 0.5) * 180) / TNY) * D2R, lo = (-180 + ((i + 0.5) * 360) / TNX) * D2R;
    return [Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)];
  }

  // worked out once per world, in slices (a generator: call next() until done)
  *build() {
    const map = this.map, R = this.R;
    for (let j = 0; j < TNY; j++) {
      for (let i = 0; i < TNX; i++) {
        const [x, y, z] = Tides.dirOf(i, j), c = j * TNX + i;
        const sea = sampleMap(map, map.ocean, x, y, z) > 0.5;
        this.sea[c] = sea ? 1 : 0;
        this.depth[c] = sea ? Math.max(5, -sampleMap(map, map.height, x, y, z)) : 0;
      }
      if (j % 8 === 7) yield;
    }
    const dy = (Math.PI * R) / TNY;
    const dxAt = (j) => Math.max(0.05, Math.cos((-90 + ((j + 0.5) * 180) / TNY) * D2R)) * (TAU * R) / TNX;
    const g = GRAVITY;
    // the tide's travel from the open ocean: time (s) and distance (m), Dijkstra on long-wave speed
    const tau = new Float64Array(TNC).fill(Infinity), dist = new Float64Array(TNC);
    const heap = new MinHeap();
    for (let c = 0; c < TNC; c++) if (this.sea[c] && this.depth[c] > 1500) { tau[c] = 0; heap.push(0, c); }
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let n = 0;
    while (heap.size) {
      const [tc, c] = heap.pop();
      if (tc > tau[c]) continue;
      const j = (c / TNX) | 0, i = c - j * TNX;
      for (const [di, dj] of nb) {
        const jj = j + dj; if (jj < 0 || jj >= TNY) continue;
        const cc = this.idx(i + di, jj); if (!this.sea[cc]) continue;
        const ds = dj ? dy : dxAt(j), h = 0.5 * (this.depth[c] + this.depth[cc]);
        const t2 = tc + ds / Math.sqrt(g * Math.max(h, 5));
        if (t2 < tau[cc]) { tau[cc] = t2; dist[cc] = dist[c] + ds; heap.push(t2, cc); }
      }
      if (++n % 4000 === 0) yield;
    }
    // the shelf: width of water shallower than 200 m crossed from the shelf break, and its depth
    const sd = new Float64Array(TNC).fill(Infinity), sh = new Float64Array(TNC);
    const q = [];
    for (let c = 0; c < TNC; c++) if (this.sea[c] && this.depth[c] >= 200) { sd[c] = 0; q.push(c); }
    for (let k = 0; k < q.length; k++) {
      const c = q[k], j = (c / TNX) | 0, i = c - j * TNX;
      for (const [di, dj] of nb) {
        const jj = j + dj; if (jj < 0 || jj >= TNY) continue;
        const cc = this.idx(i + di, jj); if (!this.sea[cc] || sd[cc] < Infinity) continue;
        const ds = dj ? dy : dxAt(j);
        sd[cc] = sd[c] + ds; sh[cc] = sh[c] + ds * this.depth[cc]; q.push(cc);
      }
    }
    yield;
    // how enclosed each sea cell is: of 12 rays of 400 km, the share that meet land
    const T = ORBIT_HOURS * 3600;
    for (let j = 0; j < TNY; j++) {
      const dx = dxAt(j);
      for (let i = 0; i < TNX; i++) {
        const c = j * TNX + i;
        if (!this.sea[c]) continue;
        const coastal = this.depth[c] < 600 || tau[c] > 0;
        let enc = 0;
        if (coastal) {
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * TAU, ex = Math.cos(a), ny = Math.sin(a);
            for (let s = 1; s <= 8; s++) {
              const ii = Math.round(i + (ex * s * 50e3) / dx), jj = Math.round(j + (ny * s * 50e3) / dy);
              if (jj < 0 || jj >= TNY) break;
              if (!this.sea[this.idx(ii, jj)]) { enc++; break; }
            }
          }
          enc /= 12;
        }
        // (most of the climb from the deep ocean is reflected at the steep shelf break, so
        // shoaling counts from 200 m)
        const shoal = clamp(Math.pow(200 / Math.max(this.depth[c], 15), 0.25), 1, 1.6);
        const r = Number.isFinite(tau[c]) ? (4 * tau[c]) / T : 0;
        const res = 1 / Math.sqrt((1 - r * r) ** 2 + (2 * ZETA * r) ** 2);
        const funnel = 1 + 0.9 * enc * enc;
        const raw = shoal * res * funnel;
        // a sea with no deep-water connection only gets its own small tide
        const amp = 6 * Math.tanh(raw / 6) * (Number.isFinite(tau[c]) ? 1 : 0.3);
        const lag = (Number.isFinite(tau[c]) ? (TAU * tau[c]) / T : 0) + Math.atan2(2 * ZETA * r, 1 - r * r);
        this.amp[c] = amp; this.lagH[c] = (lag / TAU) * ORBIT_HOURS;
        this.Ac[c] = amp * Math.cos(lag); this.As[c] = amp * Math.sin(lag);
        this.shelfL[c] = Number.isFinite(sd[c]) ? sd[c] : 0;
        this.shelfH[c] = sd[c] > 0 && Number.isFinite(sd[c]) ? sh[c] / sd[c] : this.depth[c];
      }
      if (j % 8 === 7) yield;
    }
    // land cells next to the sea take the nearest sea's values (beaches, river mouths,
    // and the water meshes that reach a little inland); landward direction at coasts
    for (let pass = 0; pass < 3; pass++) {
      const filled = [];
      for (let j = 0; j < TNY; j++) for (let i = 0; i < TNX; i++) {
        const c = j * TNX + i;
        if (this.sea[c] || this.amp[c] > 0) continue;
        let ac = 0, as = 0, am = 0, sl = 0, shh = 0, w = 0, lg = 0;
        for (const [di, dj] of nb) {
          const jj = j + dj; if (jj < 0 || jj >= TNY) continue;
          const cc = this.idx(i + di, jj);
          if (this.amp[cc] > 0) { ac += this.Ac[cc]; as += this.As[cc]; am += this.amp[cc]; sl += this.shelfL[cc]; shh += this.shelfH[cc]; lg += this.lagH[cc]; w++; }
        }
        if (w) filled.push([c, ac / w, as / w, am / w, sl / w, shh / w, lg / w]);
      }
      for (const [c, ac, as, am, sl, shh, lg] of filled) { this.Ac[c] = ac; this.As[c] = as; this.amp[c] = am; this.shelfL[c] = sl; this.shelfH[c] = shh; this.lagH[c] = lg; }
    }
    for (let j = 1; j < TNY - 1; j++) for (let i = 0; i < TNX; i++) {
      const c = j * TNX + i;
      const e = 1 - this.sea[this.idx(i + 1, j)], w = 1 - this.sea[this.idx(i - 1, j)], nn = 1 - this.sea[this.idx(i, j + 1)], s = 1 - this.sea[this.idx(i, j - 1)];
      const gx = e - w, gy = nn - s, l = Math.hypot(gx, gy);
      if (l > 0) { this.nE[c] = gx / l; this.nN[c] = gy / l; }
    }
    this.ready = true;
  }

  // bilinear look-up on the grid at a unit direction
  at(f, x, y, z) {
    const la = Math.asin(clamp(y, -1, 1)), lo = Math.atan2(z, x);
    let fx = ((lo / TAU + 0.5) * TNX - 0.5), fy = clamp((la / Math.PI + 0.5) * TNY - 0.5, 0, TNY - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    return (f[this.idx(i, j)] * (1 - tx) + f[this.idx(i + 1, j)] * tx) * (1 - ty) + (f[this.idx(i, j + 1)] * (1 - tx) + f[this.idx(i + 1, j + 1)] * tx) * ty;
  }
  // the open-ocean tide (m) at a unit direction and time (hours)
  static open(x, y, z, t) {
    const M = (TAU * t) / ORBIT_HOURS + M0, [p, l] = openParts(x, y, z);
    return NORM * (p * Math.cos(M) + l * Math.sin(M));
  }
  // the tide here (m above mean sea level), with the coast's amplification and delay
  level(x, y, z, t) {
    if (!this.ready) return Tides.open(x, y, z, t);
    const ac = this.at(this.Ac, x, y, z), as = this.at(this.As, x, y, z);
    if (ac === 0 && as === 0) return 0;     // inland
    const M = (TAU * t) / ORBIT_HOURS + M0, cm = Math.cos(M), sm = Math.sin(M), [p, l] = openParts(x, y, z);
    // cos(M - lag) = cos M cos lag + sin M sin lag; sin(M - lag) = sin M cos lag - cos M sin lag
    return NORM * (p * (cm * ac + sm * as) + l * (sm * ac - cm * as));
  }
  // storm surge (m): w = { p (hPa), u, v (m/s) } from the weather here
  surge(x, y, z, w) {
    if (!this.ready || !w) return 0;
    if (this.at(this.amp, x, y, z) <= 0) return 0;
    let s = clamp((1013 - w.p) * 0.0099, -0.3, 1.2);
    const nE = this.at(this.nE, x, y, z), nN = this.at(this.nN, x, y, z), nl = Math.hypot(nE, nN);
    if (nl > 0.2) {
      const U = Math.hypot(w.u, w.v), on = (w.u * nE + w.v * nN) / nl;
      if (on > 0) {
        const Cd = Math.min(3e-3, 1.2e-3 + 6.5e-5 * U);
        const tauW = 1.2 * Cd * U * on;
        const L = Math.min(400e3, Math.max(20e3, this.at(this.shelfL, x, y, z))), h = Math.max(10, this.at(this.shelfH, x, y, z));
        s += Math.min(8, (tauW * L) / (1025 * GRAVITY * h));
      }
    }
    return s;
  }
  // significant wave height (m) on open water: w = { u, v } (m/s)
  waves(x, y, z, w) {
    if (!this.ready || !w) return 0;
    const la = Math.asin(clamp(y, -1, 1)), lo = Math.atan2(z, x);
    const c0 = this.idx(Math.floor((lo / TAU + 0.5) * TNX), clamp(Math.floor((la / Math.PI + 0.5) * TNY), 0, TNY - 1));
    if (!this.sea[c0]) return 0;
    const U = Math.hypot(w.u, w.v); if (U < 0.5) return 0;
    // fetch: open water upwind, in 25 km steps, up to 1,500 km
    const ue = -w.u / U, un = -w.v / U;
    let F = 0;
    const cl = Math.max(0.05, Math.cos(la));
    for (let s = 1; s <= 60; s++) {
      const d = s * 25e3, lo2 = lo + (ue * d) / (this.R * cl), la2 = la + (un * d) / this.R;
      if (la2 < -Math.PI / 2 || la2 > Math.PI / 2) break;
      const c = this.idx(Math.floor((lo2 / TAU + 0.5) * TNX), clamp(Math.floor((la2 / Math.PI + 0.5) * TNY), 0, TNY - 1));
      if (!this.sea[c]) break;
      F = d;
    }
    F = Math.max(F, 5e3);
    const full = (0.21 * U * U) / GRAVITY, limited = 0.0016 * U * Math.sqrt(F / GRAVITY);
    return Math.min(full, limited, 0.6 * this.depth[c0]);
  }
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, topK = k[0], topV = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [topK, topV];
  }
}
