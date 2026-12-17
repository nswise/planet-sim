// Wildfire maths (pure: no three.js, testable in node). fire.js runs it.
//
// The ground near the player is cut into 2 m cells on the cube faces of the
// moon (cellKey). Each cell with plants in it holds one fuel model, and a fire
// moves from a burning cell into its 8 neighbours at a rate of spread worked
// out the way Rothermel (1972) does it:
//
//   R = R0 * etaM * (1 + phiW + phiS)
//
// - R0, the no-wind, no-slope rate, comes from the classic Anderson (1982)
//   "Aids to determining fuel models" table: the rate at a 5 mi/h (2.2 m/s)
//   midflame wind and 8% dead fuel moisture, divided by (1 + phiW) at that wind.
//   1 chain/h = 20.1168 m/h.
//     FM1 short grass 78 ch/h, FM2 timber with grass under it 35, FM3 tall
//     grass 104, FM5 brush 18, FM8 closed timber litter 1.6, FM9 hardwood
//     litter 7.5, FM10 timber litter with understory 7.9.
// - phiW = C * U^B * (beta/beta_op)^-E (Rothermel's wind factor), written here as
//   phiW(2.2 m/s) * (U / 2.2)^B with B, C, E, beta_op from each model's surface-to-
//   volume ratio (sigma) and its packing ratio beta (load / depth / 32 lb/ft3).
// - phiS = 5.275 * beta^-0.3 * tan^2(slope), upslope only (Rothermel 1972).
// - etaM = 1 - 2.59 r + 5.11 r^2 - 3.52 r^3, r = M / Mx: the moisture damping,
//   0 at the moisture of extinction Mx (Anderson 1982: 12% short grass ... 30%
//   closed timber litter). Wet fuel slows a fire, and at Mx it will not spread.
// - Dead fuel moisture: the equilibrium moisture content of Simard (1968, as used
//   in the US NFDRS) from air temperature and relative humidity, plus water left
//   on the fuel by rain.
// - Midflame wind: 0.4 of the 6 m (20 ft) wind in the open and 0.2 under trees
//   (Albini & Baughman 1979; Andrews 2012: 0.2 for fully sheltered fuel in an
//   open stand, 0.1 in a dense one); the 6 m wind is the 10 m wind / 1.15.
// - Crown fire (Rothermel 1991): an active crown fire runs at 3.34 times the
//   FM10 rate with a 0.4 wind adjustment, about 1-2 km/h in a strong wind.
//
// Typical results: a grass fire ~0.1 km/h with no wind, 2-15 km/h with the head
// before a strong wind (10-20 m/s); litter burning under trees 15-200 m/h, grass
// under open trees (FM2) 0.2-1 km/h in a strong wind; a crown fire about 1 km/h
// in a 10 m/s wind, ~2 km/h at 15 m/s; all faster upslope, much slower in
// damp fuel, and out in the rain.

// ---------------------------------------------------------------- cells on the sphere
export const CELL = 2;                       // m
const OFF = 2 ** 21, SPAN = 2 ** 22;          // per-face cell index offset and span (keys stay below 2^47)

// A whole-number key for the 2 m cell holding a point (x, y, z from the moon's
// centre, any height): the cube face, then the two angles along the face (an
// equal-angle cube, so cells stay 1.4-2 m on a side even at the face corners),
// as arc lengths at radius R. Digging or height changes never move a cell.
export function cellKey(x, y, z, R, cell = CELL) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let f, a, b, c;
  if (ax >= ay && ax >= az) { f = x >= 0 ? 0 : 1; a = y; b = z; c = ax; }
  else if (ay >= az) { f = y >= 0 ? 2 : 3; a = z; b = x; c = ay; }
  else { f = z >= 0 ? 4 : 5; a = x; b = y; c = az; }
  c = c || 1e-9;
  const ia = Math.floor((Math.atan(a / c) * R) / cell) + OFF, ib = Math.floor((Math.atan(b / c) * R) / cell) + OFF;
  return (f * SPAN + ia) * SPAN + ib;
}

// The unit direction of a cell's centre (or of a cell offset by da, db cells on
// the same face, which may lie over a face edge: the point is still on the sphere).
export function cellDir(key, R, out = [0, 0, 0], da = 0, db = 0, cell = CELL) {
  const ib = key % SPAN, rest = (key - ib) / SPAN, ia = rest % SPAN, f = (rest - ia) / SPAN;
  const ta = Math.min(Math.PI / 2 - 1e-6, Math.max(-Math.PI / 2 + 1e-6, ((ia - OFF + 0.5 + da) * cell) / R));
  const tb = Math.min(Math.PI / 2 - 1e-6, Math.max(-Math.PI / 2 + 1e-6, ((ib - OFF + 0.5 + db) * cell) / R));
  const a = Math.tan(ta), b = Math.tan(tb), c = f & 1 ? -1 : 1;
  let x, y, z;
  if (f < 2) { x = c; y = a; z = b; } else if (f < 4) { y = c; z = a; x = b; } else { z = c; x = a; y = b; }
  const l = Math.hypot(x, y, z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}

// The key of the cell da, db cells away (across face edges too).
const _d = [0, 0, 0];
export function offsetKey(key, da, db, R, cell = CELL) {
  cellDir(key, R, _d, da, db, cell);
  return cellKey(_d[0] * R, _d[1] * R, _d[2] * R, R, cell);
}
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export function neighbourKeys(key, R, cell = CELL) { return N8.map(([a, b]) => offsetKey(key, a, b, R, cell)); }

// Saved sets of keys: sorted, then the gaps between them in base 36.
export function encodeKeys(keys) {
  const a = Array.from(keys).sort((p, q) => p - q);
  let prev = 0;
  return a.map((k) => { const d = k - prev; prev = k; return d.toString(36); }).join(',');
}
export function decodeKeys(s) {
  const out = [];
  if (!s) return out;
  let prev = 0;
  for (const part of s.split(',')) { const d = parseInt(part, 36); if (!Number.isFinite(d)) continue; prev += d; out.push(prev); }
  return out;
}

// ---------------------------------------------------------------- fuel models
const CH = 20.1168 / 3600;                    // 1 chain per hour in m/s
// ref: m/s at 2.2 m/s midflame and 8% moisture (Anderson 1982); phiW: Rothermel's
// wind factor at that wind; B: its exponent; slope: 5.275 beta^-0.3; Mx: moisture
// of extinction; burn: how long a cell of it flames (s; fine fuels about
// 384/sigma minutes, Anderson 1969, longer for shrubs, trunks and logs); flame: m.
export const FUEL = {
  NONE: 0, GRASS: 1, TIMBER_GRASS: 2, TALL_GRASS: 3, BRUSH: 5, LITTER_CLOSED: 8, LITTER_HARDWOOD: 9, LITTER_TIMBER: 10,
};
export const FUELS = [];
FUELS[0] = null;
FUELS[1] = { name: 'short grass (FM1)', ref: 78 * CH, phiW: 20.3, B: 2.07, slope: 41.2, Mx: 0.12, burn: 10, flame: 1.2 };
FUELS[2] = { name: 'timber with grass (FM2)', ref: 35 * CH, phiW: 14.8, B: 1.91, slope: 24.8, Mx: 0.15, burn: 20, flame: 1.5 };
FUELS[3] = { name: 'tall grass (FM3)', ref: 104 * CH, phiW: 25.3, B: 1.31, slope: 35.6, Mx: 0.25, burn: 18, flame: 3.0 };
FUELS[5] = { name: 'brush (FM5)', ref: 18 * CH, phiW: 19.5, B: 1.53, slope: 31.8, Mx: 0.20, burn: 30, flame: 2.0 };
FUELS[8] = { name: 'closed timber litter (FM8)', ref: 1.6 * CH, phiW: 7.7, B: 1.53, slope: 14.3, Mx: 0.30, burn: 25, flame: 0.3 };
FUELS[9] = { name: 'hardwood litter (FM9)', ref: 7.5 * CH, phiW: 9.5, B: 1.73, slope: 16.0, Mx: 0.25, burn: 25, flame: 0.6 };
FUELS[10] = { name: 'timber litter and understory (FM10)', ref: 7.9 * CH, phiW: 10.0, B: 1.53, slope: 17.8, Mx: 0.25, burn: 25, flame: 1.4 };
export const TREE_BURN = 150, LOG_BURN = 300;  // s: a tree torches, then its trunk burns; a fallen log smoulders

// How fast a fuel's fire runs ahead of each fuel (m/s) with no wind on flat ground.
export const r0 = (f) => FUELS[f].ref / (1 + FUELS[f].phiW);

// The fuel a plant type stands for (from placement.js TYPES: name, kind, tree).
const CONIFER = new Set(['spruce', 'fir', 'larch', 'pine', 'redwood', 'cypress', 'gnarled-pine']);
export function fuelOfType(T) {
  if (!T || T.water || T.tidal) return 0;
  if (T.tree) {
    if (T.kind === 'cactus' || T.kind === 'mangrove') return 0;
    if (T.kind === 'shrub' || T.kind === 'dwarf' || T.kind === 'juniper') return FUEL.BRUSH;
    return CONIFER.has(T.kind) ? FUEL.LITTER_TIMBER : FUEL.LITTER_HARDWOOD;
  }
  switch (T.name) {
    case 'Grass': case 'Flowers': return FUEL.GRASS;
    case 'Fern': return FUEL.LITTER_HARDWOOD;
    case 'Moss': case 'Glow moss': return FUEL.LITTER_CLOSED;
    case 'Bilberry': return FUEL.BRUSH;
    case 'Log': return FUEL.LITTER_TIMBER;
    default: return 0;                         // reeds, lilies, seagrass, kelp, wrack, bog moss, glowcaps: wet or in water
  }
}
// Two fuels in one cell: grass under trees is FM2; otherwise the faster one.
export function combineFuel(a, b) {
  if (!a) return b; if (!b) return a;
  const g = (f) => f === FUEL.GRASS || f === FUEL.TALL_GRASS;
  const t = (f) => f === FUEL.LITTER_TIMBER || f === FUEL.LITTER_HARDWOOD || f === FUEL.LITTER_CLOSED;
  if ((g(a) && t(b)) || (g(b) && t(a))) return FUEL.TIMBER_GRASS;
  return FUELS[a].ref >= FUELS[b].ref ? a : b;
}

// ---------------------------------------------------------------- moisture
// Equilibrium moisture content of dead fine fuel (fraction) from air temperature
// (C) and relative humidity (0..1): Simard (1968), NFDRS form, in F and %.
export function emc(tempC, rh) {
  const T = tempC * 1.8 + 32, H = Math.max(0, Math.min(100, rh * 100));
  let m;
  if (H < 10) m = 0.03229 + 0.281073 * H - 0.000578 * H * T;
  else if (H < 50) m = 2.22749 + 0.160107 * H - 0.01478 * T;
  else m = 21.0606 + 0.005565 * H * H - 0.00035 * H * T - 0.483199 * H;
  return Math.max(0.01, m / 100);
}
// Dead fuel moisture (fraction) from the weather: wet (0..1) is the ground's rain
// wetness (weatherhook.js surface.wet), rain the rate falling now (mm/h).
// Shaded litter under trees stays a little damper (+2%).
export function fuelMoisture(tempC, rh, wet = 0, rain = 0, shaded = false) {
  return emc(tempC, rh) + 0.35 * Math.max(0, Math.min(1, wet)) + Math.min(0.6, 0.06 * Math.max(0, rain)) + (shaded ? 0.02 : 0);
}
export function moistureDamping(M, Mx) {
  const r = Math.max(0, M / Mx);
  if (r >= 1) return 0;
  return Math.max(0, 1 - 2.59 * r + 5.11 * r * r - 3.52 * r * r * r);
}
const ETA8 = FUELS.map((f) => (f ? moistureDamping(0.08, f.Mx) : 0));
export const canBurn = (f, M) => !!FUELS[f] && M < FUELS[f].Mx;

// ---------------------------------------------------------------- spread
// Midflame wind (m/s) from the 10 m wind: the 6 m wind is 10 m / 1.15, then
// 0.4 of it in the open and 0.2 under trees.
export const midflame = (wind10, canopy) => (wind10 / 1.15) * (canopy ? 0.2 : 0.4);

// Rate of spread (m/s) into fuel f, in one direction: windAlong is the midflame
// wind along it (m/s, negative = against the wind: then no wind help), tanUp the
// slope along it (rise/run, negative = downhill: no slope help), M the fuel's moisture.
export function spreadRate(f, windAlong, tanUp, M) {
  const F = FUELS[f];
  if (!F) return 0;
  const eta = moistureDamping(M, F.Mx);
  if (eta <= 0) return 0;
  const u = Math.min(Math.max(0, windAlong), 12);               // Rothermel's wind limit, roughly
  const phiW = u > 0 ? F.phiW * Math.pow(u / 2.2, F.B) : 0;
  const t = Math.min(Math.max(0, tanUp), 1);                    // to 45 degrees
  const phiS = F.slope * t * t;
  let R = r0(f) * (eta / ETA8[f]) * (1 + phiW + phiS);
  if (windAlong < 0) R /= 1 + 0.1 * -windAlong;                   // backing into the wind: a little slower still
  return R;
}
// Active crown fire between trees (Rothermel 1991): 3.34 x FM10 with a 0.4 wind
// adjustment. Only when the crowns can carry it: a 10 m wind of 5 m/s or more,
// or a steep upslope, and dry fuel (dead moisture 10% or less).
export function crownRate(wind10Along, tanUp, M) {
  if (M > 0.10) return 0;
  if (wind10Along < 5 && tanUp < 0.45) return 0;
  return 3.34 * spreadRate(FUEL.LITTER_TIMBER, midflame(Math.max(0, wind10Along), false), tanUp, M);
}
// How long (s) moderate-to-heavy rain takes to put a burning cell out once its
// fuel is soaked past the moisture of extinction: fine fuels go out fast, trunks
// and logs keep glowing longer.
export function extinguishSeconds(f, rain, tree) {
  const r = Math.max(0.1, rain);
  return (tree ? 90 : f === FUEL.GRASS || f === FUEL.TALL_GRASS ? 8 : 25) * Math.min(4, 2.5 / r + 0.25);
}

// ---------------------------------------------------------------- a fire on a flat grid
// Time of arrival (s) of a fire lit at cell `start` over an nx x ny grid of cells
// `cell` m apart: the same rule fire.js uses cell by cell (8 neighbours, the
// Rothermel rate along each step from its wind and slope, fuel 0 never burns).
// fuel[k]: fuel id per cell; h: ground height per cell (m) or null; wind: the 10 m
// wind [east, north] (m/s, grid x is east, y north); M: dead fuel moisture;
// canopy[k]: 1 where trees shade the cell. Unreached cells stay Infinity.
export function arrivalTimes(fuel, nx, ny, start, { h = null, wind = [0, 0], M = 0.06, canopy = null, cell = CELL, tMax = Infinity } = {}) {
  const T = new Float64Array(nx * ny).fill(Infinity);
  if (!fuel[start] || !canBurn(fuel[start], M)) return T;
  const hk = [], ht = [];
  const push = (t, k) => { let i = ht.length; ht.push(t); hk.push(k); while (i > 0) { const p = (i - 1) >> 1; if (ht[p] <= t) break; ht[i] = ht[p]; hk[i] = hk[p]; i = p; } ht[i] = t; hk[i] = k; };
  const pop = () => {
    const k = hk[0], lt = ht.pop(), lk = hk.pop(), n = ht.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && ht[c + 1] < ht[c]) c++; if (ht[c] >= lt) break; ht[i] = ht[c]; hk[i] = hk[c]; i = c; } ht[i] = lt; hk[i] = lk; }
    return k;
  };
  T[start] = 0; push(0, start);
  const done = new Uint8Array(nx * ny);
  while (ht.length) {
    const t = ht[0], k = pop();
    if (done[k] || t > T[k]) continue;
    done[k] = 1;
    if (t > tMax) break;
    const i = k % nx, j = (k - i) / nx;
    for (const [a, b] of N8) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const n = ii + jj * nx, f = fuel[n];
      if (done[n] || !f || !canBurn(f, M)) continue;
      const run = cell * Math.hypot(a, b), ex = (a * cell) / run, ey = (b * cell) / run;
      const tanUp = h ? (h[n] - h[k]) / run : 0;
      const r = spreadRate(f, midflame(wind[0] * ex + wind[1] * ey, !!(canopy && canopy[n])), tanUp, M);
      if (r <= 0) continue;
      const tn = t + run / r;
      if (tn < T[n]) { T[n] = tn; push(tn, n); }
    }
  }
  return T;
}
