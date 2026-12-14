// The shape of the moon, as a formula of the seed.
// height(direction) gives the ground's height above sea level in metres.
// Detail goes down to whatever size is asked for (minWave), so far chunks
// only pay for big shapes and near chunks get every pebble-scale bump.

import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { MOON_RADIUS_KM } from '../environment.js';
import { sampleMapCubic, nearRivers } from './tectonics.js';

export const R = MOON_RADIUS_KM * 1000;   // sea-level radius, metres
export const MAX_UP = 9000;               // highest peaks (m above sea)
export const MAX_DOWN = 9000;             // deepest sea floor (m below sea)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Fade factor for an octave of wavelength w when nothing finer than minWave is wanted.
const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);
const HW = [0, 0];
const Q_MIN = 25; // smallest river drawn (m³/s, about a large stream)

export class PlanetShape {
  constructor(seed) {
    this.seed = seed;
    const rnd = mulberry32(hashString(String(seed)));
    this.nC = makeNoise3(rnd);  // continents
    this.nB = makeNoise3(rnd);  // mountain belts
    this.nM = makeNoise3(rnd);  // mountain crests
    this.nH = makeNoise3(rnd);  // hills
    this.nD = makeNoise3(rnd);  // fine detail
    this.nW = makeNoise3(rnd);  // moisture
    this.nX = makeNoise3(rnd);  // domain warp
    this.off = [rnd() * 100, rnd() * 100, rnd() * 100];
  }

  // The world map from tectonics.js (plates, erosion, rivers). Until it is
  // set, the older all-noise formula below is used.
  setMap(map) { this.map = map; }

  // Height above sea level (m) for a unit direction.
  height(x, y, z, minWave = 1) {
    if (this.map) { this.heightWater(x, y, z, minWave, HW); return HW[0]; }
    return this.noiseHeight(x, y, z, minWave);
  }

  // Ground height and water surface height together (out[0], out[1]).
  // The water surface is sea level, or a river's or lake's own level inland.
  heightWater(x, y, z, minWave, out) {
    const map = this.map;
    if (!map) { out[0] = this.noiseHeight(x, y, z, minWave); out[1] = 0; return out; }
    const base = sampleMapCubic(map, map.height, x, y, z);
    const mnt = clamp(sampleMapCubic(map, map.mount, x, y, z), 0, 1);
    const land = smooth(-40, 250, base);
    let h = base;
    const wx = x + 0.08 * this.nX(x * 3 + 7, y * 3, z * 3);
    const wy = y + 0.08 * this.nX(x * 3, y * 3 + 7, z * 3);
    const wz = z + 0.08 * this.nX(x * 3, y * 3, z * 3 + 7);

    // mountains: rough where the plates pushed the land up, and wherever it stands high
    const mw = clamp(mnt * 1.3 + 0.8 * smooth(900, 3600, base), 0, 1) * land;
    if (mw > 0.001) {
      let s = 0, amp = 0.5, fq = R / 16000, wgt = 1; // only shapes smaller than the map's grid
      for (let i = 0; i < 20; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nM(wx * fq, wy * fq, wz * fq));
        v *= v; v *= wgt;
        wgt = clamp(v * 1.8, 0, 1);
        s += amp * v * k; amp *= 0.6; fq *= 2.07;
      }
      let pk = 0; amp = 1; fq = R / 9000; wgt = 1;
      for (let i = 0; i < 12; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nH(wx * fq + 5, wy * fq, wz * fq));
        v *= v; v *= wgt; wgt = clamp(v * 2, 0, 1);
        pk += amp * v * k; amp *= 0.5; fq *= 2.1;
      }
      // only upwards: the map's height is the valley floor, peaks rise above it
      h += mw * s * 2200 + mw * mw * pk * 700;
    }
    // hills and plains
    let hl = 0, a = 1, f = R / 14000;
    for (let i = 0; i < 5; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      hl += a * k * this.nH(wx * f, wy * f, wz * f);
      a *= 0.5; f *= 2.1;
    }
    h += Math.max(0, hl + 0.8) * 0.55 * (30 + 260 * land * (0.2 + 0.8 * this.nB(x * 13, y * 13, z * 13) ** 2)); // hills rise from the plains
    // abyssal hills on the deep sea floor
    h += (1 - smooth(-4000, -2500, base)) * 220 * this.nH(wx * 140, wy * 140, wz * 140);
    // fine detail
    const rough = 0.25 + 0.75 * clamp(h / 2500, 0, 1) + 0.3 * mw;
    let d = 0; a = 1; f = 600;
    for (let i = 0; i < 16; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      d += a * k * this.nD(x * f, y * f, z * f);
      a *= 0.57; f *= 2.0;
    }
    h += d * 110 * rough;

    // rivers: valleys, flood plains and channels, carved down to the river's level
    let wl = 0;
    if (land > 0 || base > -200) {
      // meanders: rivers wind instead of following the map's straight lines
      const m1 = 2200 / R, m2 = 380 / R;
      let qx = x + m1 * this.nX(x * 520 + 3, y * 520, z * 520) + m2 * this.nX(x * 2600, y * 2600 + 5, z * 2600);
      let qy = y + m1 * this.nX(x * 520, y * 520 + 3, z * 520) + m2 * this.nX(x * 2600, y * 2600, z * 2600 + 5);
      let qz = z + m1 * this.nX(x * 520, y * 520, z * 520 + 3) + m2 * this.nX(x * 2600 + 5, y * 2600, z * 2600);
      const ql = Math.hypot(qx, qy, qz); qx /= ql; qy /= ql; qz /= ql;
      // the nearest river (measured from its bank)
      let best = Infinity, bd = 0, bq = 0, lakeLev = -1e9, bA = 0, bB = 0, bt = 0;
      nearRivers(map, qx, qy, qz, R, Q_MIN, (A, B, t, dist) => {
        const q = map.flow[A] + (map.flow[B] - map.flow[A]) * t * 0.5;
        const hw = 1.3 * Math.sqrt(q);
        if (dist - hw < best) { best = dist - hw; bd = dist; bq = q; bA = A; bB = B; bt = t; lakeLev = map.lake[A] > -1e8 ? map.lake[A] : -1e9; }
      });
      if (best < Infinity) {
        const hw = 1.3 * Math.sqrt(bq);            // half the channel's width (m)
        const depth = 0.4 * Math.pow(bq, 0.35);    // channel depth (m)
        const plain = hw * 3 + 40;                 // flat flood plain each side
        // the river's level: the valley's own floor, on the river's line
        const P = map.P;
        let sx = P[bA * 3] + (P[bB * 3] - P[bA * 3]) * bt, sy = P[bA * 3 + 1] + (P[bB * 3 + 1] - P[bA * 3 + 1]) * bt, sz = P[bA * 3 + 2] + (P[bB * 3 + 2] - P[bA * 3 + 2]) * bt;
        const sl = Math.hypot(sx, sy, sz);
        const floor = sampleMapCubic(map, map.height, sx / sl, sy / sl, sz / sl);
        // a lake has one level all over
        const lev = lakeLev > -1e8 ? Math.max(lakeLev, floor - 0.5) : floor - 0.5;
        // hills and mountains settle smoothly onto the flood plain: the steeper
        // the relief, the wider the valley it needs
        const relief = h - lev - 0.8;
        const att = smooth(hw + plain * 0.5, hw + plain + 500 + 5 * Math.abs(relief), bd);
        if (lakeLev < -1e8 || relief > 0) h = lev + 0.8 + relief * att;
        if (lakeLev < -1e8 && bd < hw && hw > minWave * 0.4) h = Math.min(h, lev - depth * (1 - (bd / hw) ** 2));
        if (bd < hw + plain || (lakeLev > -1e8 && bd < 30000)) wl = Math.max(0, lev);
      }
    }
    out[0] = h; out[1] = wl;
    return out;
  }

  noiseHeight(x, y, z, minWave = 1) {
    const o = this.off;
    // gentle warping makes coasts and ranges wind instead of looking like noise
    const wx = x + 0.08 * this.nX(x * 3 + 7, y * 3, z * 3);
    const wy = y + 0.08 * this.nX(x * 3, y * 3 + 7, z * 3);
    const wz = z + 0.08 * this.nX(x * 3, y * 3, z * 3 + 7);

    // continents: a few big blobs, sea in between (wavelengths ~4000 km..60 km)
    let c = 0, a = 1, f = 1.1, n = 0;
    for (let i = 0; i < 7; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      c += a * k * this.nC(wx * f + o[0], wy * f + o[1], wz * f + o[2]);
      n += a; a *= 0.5; f *= 2.03;
    }
    c = c / 1.6 - 0.075; // about 30% land, like Earth
    // mountain belts: long bands where a slow noise crosses zero
    const belt = 1 - Math.abs(this.nB(wx * 2.2, wy * 2.2, wz * 2.2) + 0.5 * this.nB(wx * 4.6, wy * 4.6, wz * 4.6)) * 3.2;
    let h;
    if (c >= 0) h = 2 + 1700 * Math.pow(c, 1.15) + 60 * smooth(0, 0.02, c);
    else {
      // Earth's sea-floor profile (see MARINE.md): shelf to ~130 m over ~60 km,
      // slope to ~3000 m, rise, then abyssal plains at 4000-5500 m
      const e = -c;
      h = -130 * smooth(0, 0.03, e)
        - 2870 * smooth(0.03, 0.065, e)
        - 1200 * smooth(0.065, 0.13, e)
        - 900 * smooth(0.13, 0.35, e);
      // abyssal hills, the commonest landform on any ocean planet
      const deep = smooth(0.06, 0.15, e);
      h += deep * 260 * this.nH(wx * 140, wy * 140, wz * 140);
      // mid-ocean ridges: broad swells up to ~2500 m deep, with a rift down the middle
      const rq = 1 - Math.abs(this.nB(wx * 1.6 + 31, wy * 1.6, wz * 1.6)) * 5;
      const ridge = smooth(0, 1, rq) * smooth(0.12, 0.25, e);
      h += ridge * 2400 - ridge * smooth(0.9, 0.98, rq) * 700;
      // trenches: narrow and very deep, off the coasts where mountains rise
      const tr = smooth(0.6, 1, belt) * smooth(0.035, 0.06, e) * (1 - smooth(0.08, 0.13, e));
      h -= tr * 5200;
    }
    const land = smooth(-0.03, 0.12, c);

    // mountain ranges along the belts, with sharp crests
    const mw = smooth(0, 0.9, belt) * land;
    if (mw > 0.001) {
      let s = 0, amp = 0.5, fq = 16, wgt = 1, norm = 0;
      for (let i = 0; i < 20; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nM(wx * fq, wy * fq, wz * fq));
        v *= v; v *= wgt;
        wgt = clamp(v * 1.8, 0, 1);
        s += amp * v * k; norm += amp; amp *= 0.6; fq *= 2.07; // high gain: steep peaks and ridges
      }
      // individual peaks and sharp ridges a few km apart, carved like real massifs
      let pk = 0; amp = 1; fq = R / 9000; wgt = 1;
      for (let i = 0; i < 12; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nH(wx * fq + 5, wy * fq, wz * fq));
        v *= v; v *= wgt; wgt = clamp(v * 2, 0, 1);
        pk += amp * v * k; amp *= 0.5; fq *= 2.1;
      }
      h += mw * mw * pk * 850;
      h += mw * s * 6200 * (0.55 + 0.45 * this.nB(wx * 9, wy * 9, wz * 9));
    }

    // rolling hills and plains
    let hl = 0; a = 1; f = 40;
    for (let i = 0; i < 5; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      hl += a * k * this.nH(wx * f, wy * f, wz * f);
      a *= 0.5; f *= 2.1;
    }
    h += hl * (140 + 700 * land * (0.2 + 0.8 * this.nB(x * 13, y * 13, z * 13) ** 2));

    // fine detail from 8 km down to ~1 m, rougher where the ground is high
    const rough = 0.25 + 0.75 * clamp(h / 2500, 0, 1) + 0.3 * mw;
    let d = 0; a = 1; f = 600;
    for (let i = 0; i < 16; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      d += a * k * this.nD(x * f, y * f, z * f);
      a *= 0.57; f *= 2.0;
    }
    h += d * 110 * rough;
    return h;
  }

  // Moisture 0..1 (rain belts and continental interiors), for colours and biomes.
  moisture(x, y, z) {
    const lat = Math.abs(y);
    const belt = 0.55 + 0.35 * Math.cos(lat * Math.PI * 3.2) * (1 - lat);
    return clamp(belt + 0.35 * this.nW(x * 5, y * 5, z * 5), 0, 1);
  }

  // Mean temperature (°C) at a direction and height above sea.
  temperature(y, h) {
    return 28 - 48 * Math.pow(Math.abs(y), 1.4) - 5.1 * Math.max(0, h) / 1000;
  }
}
