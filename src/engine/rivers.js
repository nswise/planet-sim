// Rivers as vectors: a read-only query over the world map's river network
// (tectonics.js: each map point's discharge `flow` in m³/s, its downstream
// neighbour `rec`, and the water levels `wlev` / `rfloor`), giving the channel
// and canyon a point lies in, and the locked carved cross-section.
//
//   const rivers = new RiverNetwork(map);            // R defaults to the moon's radius
//   rivers.nearest(dir)      -> { distanceM, widthM, depthM, bedAltM, canyonDepthM,
//                                 canyonHalfWidthM, flow, levelM } or null
//   rivers.carveAltitude(dir) -> altitude (m) of the carved profile there,
//                                 +Infinity more than 2 km past the canyon rim
//   RiverNetwork.profile(attrs, d) / riverProfile(attrs, d): the cross-section
//
// Channel geometry from discharge Q (m³/s): width = 3.0 Q^0.5, depth = 0.35 Q^0.4.
// Cross-section, d = distance from the centreline (m), hc = width / 2,
// bank = bed + depth, rim = bank + canyonDepth, hw = canyonHalfWidth,
// hf = hc + 0.3 (hw - hc):
//   0 .. hc   parabolic channel, bed -> bank
//   hc .. hf  flat floor at bank level
//   hf .. hw  canyon wall, a cosine S-curve from bank up to rim
//   hw ..     a ramp at slope 2 (rises 2 m per metre) back up to the land
// It is continuous and never decreases with d.
//
// How planet.js could use it (not wired in; planet.js keeps its own river
// carving for now): build one RiverNetwork per PlanetShape in setMap(map),
// then in heightWater take h = Math.min(h, rivers.carveAltitude(dir)) for land
// points, and the water level as nearest(dir).bedAltM + depthM inside the
// channel (d < widthM / 2). Directions passed in should be the meandered ones
// planet.js already uses for its own river lookup, so channels line up.

import { nearRivers, sampleMapCubic, RIVER_MIN } from './tectonics.js';
import { MOON_RADIUS_KM } from '../environment.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const RIVER_SHAPE = {
  WIDTH_K: 3.0, WIDTH_EXP: 0.5,    // width = 3.0 Q^0.5 (m)
  DEPTH_K: 0.35, DEPTH_EXP: 0.4,   // depth = 0.35 Q^0.4 (m)
  FLOOR_SHARE: 0.3,                 // the flat floor takes 30% of hw - hc
  RAMP_SLOPE: 2,                    // beyond the rim
  CARVE_REACH_M: 2000,              // carveAltitude is +Infinity beyond hw + this
  MAX_CANYON_M: 1500,               // deepest canyon a river is credited with
  RELIEF_PROBE_M: 8000,             // how far either side the canyon's rim is looked for
};

export const channelWidth = (Q) => RIVER_SHAPE.WIDTH_K * Math.pow(Math.max(0, Q), RIVER_SHAPE.WIDTH_EXP);
export const channelDepth = (Q) => RIVER_SHAPE.DEPTH_K * Math.pow(Math.max(0, Q), RIVER_SHAPE.DEPTH_EXP);
// The canyon's half-width for a channel: the flood plain (3 channel widths
// and 40 m, as planet.js draws it) plus room for walls about 1.5 times as
// wide as they are high.
export const canyonHalfWidth = (widthM, canyonDepthM) => {
  const hc = widthM / 2;
  return hc + 40 + 3 * hc + 1.5 * Math.max(0, canyonDepthM) / (1 - RIVER_SHAPE.FLOOR_SHARE);
};

// The locked cross-section: altitude (m) at distance d (m) from the centreline.
export function riverProfile(attrs, d) {
  d = Math.abs(d);
  const hc = Math.max(1e-6, attrs.widthM / 2), bed = attrs.bedAltM, depth = Math.max(0, attrs.depthM);
  const bank = bed + depth, cdep = Math.max(0, attrs.canyonDepthM), rim = bank + cdep;
  const hw = Math.max(hc, attrs.canyonHalfWidthM), hf = hc + RIVER_SHAPE.FLOOR_SHARE * (hw - hc);
  if (d <= hc) { const s = d / hc; return bed + depth * s * s; }
  if (d <= hf) return bank;
  if (d <= hw) { const s = (d - hf) / Math.max(1e-6, hw - hf); return bank + cdep * 0.5 * (1 - Math.cos(Math.PI * s)); }
  return rim + RIVER_SHAPE.RAMP_SLOPE * (d - hw);
}

export class RiverNetwork {
  constructor(map, R = MOON_RADIUS_KM * 1000, qMin = RIVER_MIN) {
    this.map = map; this.R = R; this.qMin = qMin;
    this.ok = !!(map && map.flow && map.rec && map.P);
  }
  static profile(attrs, d) { return riverProfile(attrs, d); }
  profile(attrs, d) { return riverProfile(attrs, d); }

  // The water level (m) at fraction t along the stretch from map point A to B:
  // the same as PlanetShape.riverLevel, never rising downstream.
  levelAt(A, B, t) {
    const m = this.map;
    if (!m.wlev) return (m.height[A] + (m.height[B] - m.height[A]) * t) - 0.5;
    const top = m.wlev[A], bot = Math.min(top, m.wlev[B]);
    const o = m.rprof ? m.rprof[A] : -1;
    if (o < 0) return top + (bot - top) * t;
    const f = t * 8, k = Math.min(7, f | 0), u = f - k;
    const a = k === 0 ? top : m.rfloor[o * 7 + k - 1];
    const b = k === 7 ? bot : m.rfloor[o * 7 + k];
    return a + (b - a) * u;
  }

  // The river nearest a unit direction (within about two map cells), with
  // its channel and canyon; null if there is none.
  nearest(dir) {
    if (!this.ok) return null;
    let [x, y, z] = dir.length !== undefined ? dir : [dir.x, dir.y, dir.z];
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const m = this.map;
    let best = Infinity, bA = -1, bB = -1, bt = 0, bd = 0, bq = 0;
    nearRivers(m, x, y, z, this.R, this.qMin, (A, B, t, dist) => {
      const q = m.flow[A] + (m.flow[B] - m.flow[A]) * t * 0.5;
      const edge = dist - channelWidth(q) / 2;
      if (edge < best) { best = edge; bA = A; bB = B; bt = t; bd = dist; bq = q; }
    });
    if (bA < 0) return null;
    const widthM = channelWidth(bq), depthM = channelDepth(bq);
    const levelM = this.levelAt(bA, bB, bt);
    const bedAltM = levelM - depthM;
    // the canyon: how far the land either side stands above the banks (the
    // lower side sets the rim), looked for RELIEF_PROBE_M across the river
    const P = m.P;
    const ax = P[bA * 3], ay = P[bA * 3 + 1], az = P[bA * 3 + 2];
    let ex = P[bB * 3] - ax, ey = P[bB * 3 + 1] - ay, ez = P[bB * 3 + 2] - az;
    const cx = ax + ex * bt, cy = ay + ey * bt, cz = az + ez * bt, cl = Math.hypot(cx, cy, cz);
    const ux = cx / cl, uy = cy / cl, uz = cz / cl;
    // across = up x along
    let sx = uy * ez - uz * ey, sy = uz * ex - ux * ez, sz = ux * ey - uy * ex;
    const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const a = RIVER_SHAPE.RELIEF_PROBE_M / this.R, ca = Math.cos(a), sa = Math.sin(a);
    const side = (k) => sampleMapCubic(m, m.height, ux * ca + k * sx * sa, uy * ca + k * sy * sa, uz * ca + k * sz * sa);
    const bank = bedAltM + depthM;
    const canyonDepthM = clamp(Math.min(side(1), side(-1)) - bank, 0, RIVER_SHAPE.MAX_CANYON_M);
    return {
      distanceM: bd, widthM, depthM, bedAltM, levelM, flow: bq,
      canyonDepthM, canyonHalfWidthM: canyonHalfWidth(widthM, canyonDepthM),
    };
  }

  // Altitude (m) of the carved river profile at a unit direction: the ground
  // should be no higher than this. +Infinity far from any river.
  carveAltitude(dir) {
    const r = this.nearest(dir);
    if (!r || r.distanceM > r.canyonHalfWidthM + RIVER_SHAPE.CARVE_REACH_M) return Infinity;
    return riverProfile(r, r.distanceM);
  }
}
