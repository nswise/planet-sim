// Tidal heating and what it does to the rock: pure maths, no map, no three.js.
//
// The moon's orbit round the giant is slightly eccentric, so the giant's pull
// stretches and relaxes it twice per orbit. The flexing heats the rock: on
// average TIDAL_HEAT_W_M2 (2 W/m², about 25 times Earth's own heat flow).
// The locked pattern ("equatorial bulge corridors", macro-geology contract):
//   - an equatorial corridor, weight exp(-|lat| / 16°);
//   - two bulge regions, centred on the sub-giant point (+X, the middle of the
//     Watched Hemisphere) and the anti-giant point (-X), weight
//     exp(-angle / 32°) each;
//   - blended with 25% of a first-order eccentricity-tide pattern, a smooth
//     (1 + 3 x²) / 2 dependence on the giant's direction (unit area mean);
//   - focused up to x2 on weak plate boundaries (rifts, ridges, transforms),
//     where the flexing opens the crust;
//   - scaled so the area mean is exactly TIDAL_HEAT_W_M2.
// Engine frame: +Y north (spin axis), +X towards the giant.
//
// The activity factor A = clamp(sqrt(meanFlux / 0.3), 0.25, 4) (about 2.58 at
// 2 W/m²) scales the volcano count (x min(A, 2.5)), vents and tidal quakes;
// the tidal quakes' maximum magnitude is 6.2 + 0.5 log2(A) (about 6.88).
// Quake sizes follow Gutenberg-Richter (b = 1), truncated at quakeMax.

import { TIDAL_HEAT_W_M2 } from '../environment.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const TIDAL = {
  MEAN_W_M2: TIDAL_HEAT_W_M2,
  CORRIDOR_DEG: 16,      // equatorial corridor, e-folding half-width (latitude)
  BULGE_DEG: 32,         // sub-giant / anti-giant bulges, e-folding radius
  ECC_BLEND: 0.25,       // share of the eccentricity-tide pattern
  BOUNDARY_FOCUS: 2,     // multiplier right on a weak plate boundary
  REF_W_M2: 0.3,         // the flux at which activity A = 1
  B_VALUE: 1,            // Gutenberg-Richter b
};

// Activity factor from a (mean) heat flux in W/m².
export function tidalActivity(flux = TIDAL_HEAT_W_M2) {
  return clamp(Math.sqrt(Math.max(0, flux) / TIDAL.REF_W_M2), 0.25, 4);
}
// Largest tidal quake (Mw) for activity A.
export function tidalMaxMagnitude(A = tidalActivity()) {
  return 6.2 + 0.5 * Math.log2(A);
}

// The static corridor + bulge pattern (unnormalised) at a unit direction.
function staticPattern(x, y, z) {
  const lat = Math.asin(clamp(y, -1, 1));
  const corridor = Math.exp(-Math.abs(lat) / (TIDAL.CORRIDOR_DEG * D2R));
  const aSub = Math.acos(clamp(x, -1, 1)), aAnti = Math.PI - aSub;
  const b = TIDAL.BULGE_DEG * D2R;
  return corridor + Math.exp(-aSub / b) + Math.exp(-aAnti / b);
}
// first-order eccentricity tide: (1 + 3 x²) / 2 has an area mean of exactly 1
const eccPattern = (x) => 0.5 * (1 + 3 * x * x);

// Area mean of the static pattern, by quadrature on a fine lat/lon grid.
const STATIC_MEAN = (() => {
  const NL = 720, NO = 360;
  let s = 0, w = 0;
  for (let j = 0; j < NL; j++) {
    const la = (-90 + (j + 0.5) * 180 / NL) * D2R, c = Math.cos(la), y = Math.sin(la);
    for (let i = 0; i < NO; i++) {
      const lo = (i + 0.5) * 2 * Math.PI / NO;
      s += staticPattern(c * Math.cos(lo), y, c * Math.sin(lo)) * c; w += c;
    }
  }
  return s / w;
})();

// The unfocused pattern, with an area mean of 1.
export function tidalPattern(x, y, z) {
  const e = TIDAL.ECC_BLEND;
  return (1 - e) * staticPattern(x, y, z) / STATIC_MEAN + e * eccPattern(x);
}

// Time-averaged tidal heat flux (W/m²) at a unit direction, with no plate
// boundaries known. Area mean = TIDAL_HEAT_W_M2.
export function tidalHeatAt(x, y, z) {
  return TIDAL.MEAN_W_M2 * tidalPattern(x, y, z);
}

// How weak the crust is at a plate boundary (0..1): rifts and ridges (plates
// pulling apart) and transforms (sliding past) are weak, collisions are not.
// d: distance to the boundary (m); conv: the boundary's convergence (+ closing).
export function weakBoundary(d, conv) {
  const near = Math.exp(-((d / 150e3) ** 2));
  const weak = conv <= 0.1 ? 1 : conv >= 0.3 ? 0 : 1 - (conv - 0.1) / 0.2;
  return near * weak;
}

// Area weight of every node of a cube-sphere grid (equi-angular faces, as in
// tectonics.js), by the trapezoid rule: sums to 4 pi. ids: the grid's node ids
// per face (6 * (N + 1)²), n: number of unique nodes.
export function nodeAreaWeights(N, ids, n) {
  const S = N + 1, w = new Float64Array(n), h = (Math.PI / 2) / N;
  for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) {
    const b = -Math.PI / 4 + j * h, tb = Math.tan(b), sb = 1 + tb * tb;
    const wj = j === 0 || j === N ? 0.5 : 1;
    for (let i = 0; i <= N; i++) {
      const a = -Math.PI / 4 + i * h, ta = Math.tan(a), sa = 1 + ta * ta;
      const wi = i === 0 || i === N ? 0.5 : 1;
      // dA = sec²a sec²b / (1 + tan²a + tan²b)^1.5 da db
      w[ids[f * S * S + j * S + i]] += wi * wj * h * h * sa * sb / Math.pow(1 + ta * ta + tb * tb, 1.5);
    }
  }
  return w;
}

// The tidal heat layer for a grid. P: node directions (x, y, z per node);
// focus(i): 0..1 weak-boundary weight of node i (or null); area: node area
// weights. Returns a Float32Array (W/m²) whose area mean is TIDAL_HEAT_W_M2.
export function tidalField(P, n, area, focus = null) {
  const q = new Float32Array(n);
  let s = 0, w = 0;
  for (let i = 0; i < n; i++) {
    const f = focus ? 1 + (TIDAL.BOUNDARY_FOCUS - 1) * clamp(focus(i), 0, 1) : 1;
    const v = tidalPattern(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]) * f;
    q[i] = v; s += v * area[i]; w += area[i];
  }
  const k = TIDAL.MEAN_W_M2 * w / s;
  for (let i = 0; i < n; i++) q[i] *= k;
  return q;
}

// ---- earthquakes ----
// Magnitude from Gutenberg-Richter with slope b, truncated at mMax: u in [0, 1).
// Never below mMin, never above mMax.
export function sampleGR(u, mMin, mMax, b = TIDAL.B_VALUE) {
  if (!(mMax > mMin)) return mMin;
  const span = 1 - Math.pow(10, -b * (mMax - mMin));
  const m = mMin - Math.log10(1 - clamp(u, 0, 1 - 1e-12) * span) / b;
  return Math.min(mMax, m);
}
// Rate of quakes of at least magnitude m, from the rate of M >= 5 (truncated G-R).
export function rateAbove(rate5, m, mMax, b = TIDAL.B_VALUE) {
  if (m >= mMax || mMax <= 5) return 0;
  const top = Math.pow(10, -b * (mMax - 5));
  const r = rate5 * (Math.pow(10, -b * (m - 5)) - top) / Math.max(1e-9, 1 - top);
  return Math.max(0, r);
}
// Number of events in a window with Poisson mean lambda, from one uniform u (inversion).
export function poissonCount(lambda, u) {
  if (!(lambda > 0)) return 0;
  let k = 0, p = Math.exp(-lambda), c = p;
  while (u > c && k < 50) { k++; p *= lambda / k; c += p; }
  return k;
}
