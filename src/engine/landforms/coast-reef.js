// LANDFORMS: coasts (coast.js), part 3: coral reefs and atolls, in warm
// shallow tropical seas (|latitude| under about 30 degrees).
//   - Fringing reefs: the shallow sea floor next to a tropical shore is built
//     up into a reef flat half a metre under the sea, ending in a reef front
//     where the water gets deep; patchy on wide shallow shelves; none where a
//     river muddies the sea.
//   - Barrier reefs: round old, sinking volcanic islands, a reef crest along
//     the 25-70 m depth line, with a lagoon between it and the island.
//   - Atolls: on volcanoes that have sunk below the sea (seamounts of the
//     hotspot chains), a ring reef at the old shoreline, a few km across, with
//     low sandy islets (motu) on it, passes through it, a flat lagoon 20-50 m
//     deep inside and a steep outer slope.
// Reef rock is LIMESTONE (MineralId 5); the motu are SAND (2).
import { RC } from './coast-map.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);
const LIME = 5, SAND = 2;

// How tropical (warm enough for coral) a latitude is: 1 inside 22 deg, 0 past 30.
export const tropics = (alatDeg) => 1 - smooth(22, 30, alatDeg);

// Atoll ring for volcano V[o..]: is this volcano an atoll, and its numbers.
// Out: A = { r: ring radius, w: half width, lag: lagoon floor (m, < 0), sd }.
// Only sunken (or nearly sunken) volcanoes in the tropics.
export function atollOf(V, o, k, minWave, A) {
  const cy = V[o + 1], alat = Math.asin(clamp(Math.abs(cy), 0, 1)) * 57.29578;
  if (alat > 30) return 0;
  const summit = V[o + 3] + V[o + 4];
  if (summit > 150 || summit < -2200) return 0;
  const hk = (Math.sin(k * 12.9898 + 4.1) * 43758.5453) % 1, hr = Math.abs(hk);
  if (hr > 0.85) return 0; // a few drowned too fast for the coral (guyots)
  const w = tropics(alat) * smooth(-2200, -1700, summit) * (1 - smooth(60, 150, summit));
  if (w <= 0) return 0;
  A.r = clamp(0.3 * V[o + 5], 3000, 15000) * (0.85 + 0.35 * hr);
  A.w = clamp(Math.max(260 + 300 * hr, 0.45 * minWave), 260, 2500);
  A.lag = -(18 + 34 * ((hr * 7.31) % 1));
  A.sd = V[o + 11];
  return w;
}

// Builds atolls on the volcanoes near this column. shape: noises (nX);
// N: the coast noises; vols: list of volcano offsets near (in V). Raises
// out.h only (a reef grows up from the seamount). Returns the atoll weight.
const AT = { r: 0, w: 0, lag: 0, sd: 0 };
export function atolls(ctx, V, list, n, N, out) {
  let best = 0;
  const x = ctx.x, y = ctx.y, z = ctx.z, mw = ctx.minWave;
  for (let q = 0; q < n; q++) {
    const o = list[q * 2], k = list[q * 2 + 1];
    const w = atollOf(V, o, k, mw, AT);
    if (w <= 0) continue;
    const cx = V[o], cy = V[o + 1], cz = V[o + 2];
    const d = Math.hypot(x - cx, y - cy, z - cz) * RC;
    if (d > AT.r * 1.35 + AT.w + 3000) continue;
    // angle round the centre (planet.js measures volcano angles the same way)
    const ex = V[o + 12], ey = V[o + 13], ez = V[o + 14];
    const fx = cy * ez - cz * ey, fy = cz * ex - cx * ez, fz = cx * ey - cy * ex;
    const px = x - cx, py = y - cy, pz = z - cz;
    const ang = Math.atan2(px * fx + py * fy + pz * fz, px * ex + py * ey + pz * ez);
    const ca = Math.cos(ang), sa = Math.sin(ang), sd = AT.sd;
    // the ring is not round: lobes and straight stretches
    const rr = AT.r * (1 + 0.13 * N.a(ca * 1.4 + sd, sa * 1.4, sd * 0.37) + 0.05 * N.a(ca * 4 + sd, sa * 4 + 2, sd));
    const hw = AT.w * (0.8 + 0.4 * (0.5 + 0.5 * N.b(ca * 3 + sd, sa * 3, sd + 5)));
    const rin = rr - 0.6 * hw, rout = rr + 0.6 * hw;
    // the crest: half a metre under the sea; motu (sand islets) on some stretches;
    // passes (deep gaps) through it in a few places
    const motu = smooth(0.15, 0.45, N.c(ca * 2.6 + sd, sa * 2.6, sd + 9)) * (1 - smooth(0.2, 0.6, Math.abs(d - rr) / hw));
    const pass = smooth(0.62, 0.72, N.d(ca * 1.7 + sd, sa * 1.7 - 4, sd + 2));
    const fine = 0.25 * N.e(x * RC / 90, y * RC / 90, z * RC / 90) * keep(180, mw);
    const crest = -0.45 + fine + motu * (2.2 + 1.6 * (0.5 + 0.5 * N.c(x * RC / 400, y * RC / 400, z * RC / 400))) * (1 - pass) - 9 * pass;
    let t;
    if (d < rin) t = Math.max(AT.lag, crest - 0.12 * (rin - d));     // back reef down to the lagoon floor
    else if (d < rout) t = crest;                                    // the reef flat and islets
    else t = crest - 0.9 * (d - rout);                               // the steep outer slope
    // the lagoon floor: flat with scattered coral heads (patch reefs)
    if (d < rin) {
      const ph = smooth(0.66, 0.8, N.f(x * RC / 350, y * RC / 350, z * RC / 350)) * keep(500, mw);
      t = Math.max(t, AT.lag + ph * (-1.2 - AT.lag));
    }
    // the reef's own slope ends within 3 km of the rim, on the seamount's flank
    const wo = w * (1 - smooth(rout + 1500, rout + 3000, d));
    if (t > out.h && wo > 0) {
      const raise = (t - out.h) * wo;
      out.h += raise;
      if (raise > 0.3) {
        out.mat = motu > 0.5 && t > 0.5 ? SAND : LIME;
        out.rockDepth = Math.max(out.rockDepth, raise + 5);
      }
      best = Math.max(best, wo * smooth(0, 1, raise));
    }
  }
  return best;
}

// Fringing and barrier reefs on the column's ground height h (m): returns the
// new height and sets out.mat/rockDepth when it put reef on top. wr: reef
// weight (tropics, clear water, not mud or a lagoon behind a barrier island);
// patch: 0..1 how patchy (wide shallow shelves); barrier: 0..1 sinking island.
export function fringingReef(ctx, h, wr, patch, barrier, N, out) {
  if (wr <= 0 || h >= -0.05 || h < -95) return h;
  const x = ctx.x * RC, y = ctx.y * RC, z = ctx.z * RC, mw = ctx.minWave;
  const dep = -h;
  // reef flat: down to Dr m deep, built up to half a metre under the sea
  const Dr = 3 + 8 * (0.5 + 0.5 * N.b(x / 6000, y / 6000, z / 6000));
  const pm = smooth(-0.15, 0.35, N.f(x / 900 + 3.1, y / 900, z / 900));
  const pt = 0.35 + 0.65 * patch;
  let k = (1 - smooth(Dr, Dr + 8, dep)) * (1 - pt + pt * pm);
  // barrier reef: a crest along the 25-70 m depth line round a sinking island
  if (barrier > 0) {
    const kb = smooth(22, 30, dep) * (1 - smooth(60, 72, dep)) * barrier;
    const gap = smooth(0.6, 0.7, N.d(x / 5000, y / 5000 + 7, z / 5000)); // passes
    k = Math.max(k, kb * (1 - gap));
  }
  k *= wr;
  if (k <= 0.001) return h;
  const top = -0.5 + 0.3 * N.e(x / 60, y / 60, z / 60) * keep(120, mw) + 0.25 * N.c(x / 700, y / 700, z / 700) * keep(1400, mw);
  const tp = Math.min(top, -0.15);
  if (tp <= h) return h;
  const nh = h + (tp - h) * k;
  if (k > 0.35 && nh > h + 0.3) { out.mat = LIME; out.rockDepth = Math.max(out.rockDepth, nh - h + 6); }
  return nh;
}
