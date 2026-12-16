// The three outside heat sources of the weather, and the moon's spin, as pure
// functions (no three.js, no map object): the weather grid (weather.js) and
// the local sampler (weatherhook.js) call them, and node tests import them.
// See WEATHER.md, "Heat from outside the sun".
//
// 1. Blood-eclipse cooling: while the giant hides the sun the ground under
//    the shadow loses its sunshine and cools. The response lags: it builds
//    while the eclipse lasts and fades after it (land in under an hour, the
//    sea over a few hours).
// 2. The giant's glow: the giant's own warmth (infrared, a small steady term)
//    and the sunlight it reflects (giantlight) fall on the Watched Hemisphere
//    only, weighted by how high the giant stands. Its face is full at Watched
//    midnight, so it is the Watched nights that are a little warmer.
// 3. Tidal (geothermal) heat from below: the map's `tidal` layer (W/m2) when
//    it has one, else an analytic proxy with the locked shape (an equatorial
//    corridor plus the two tidal bulges at +X and -X), area mean 2 W/m2.
//
// Frame: +Y north (spin axis), +X the sub-giant point, -X the Far Side centre.

import { ORBIT_HOURS, MOON_RADIUS_KM, TIDAL_HEAT_W_M2, GIANTLIGHT_LUX } from '../environment.js';
import { giantDir, giantAngRadius, giantPhaseLight, sunDir, eclipseGlobal } from './sky.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- the spin and the Coriolis parameter ----------
// The moon is locked to the giant, so it turns once per orbit: the sidereal
// rotation period is ORBIT_HOURS (59.9 h), not Earth's 23.93 h. (The solar
// day, DAY_HOURS = 60.35 h, is slightly longer and is NOT the spin period.)
export const SIDEREAL_HOURS = ORBIT_HOURS;
export const OMEGA = TAU / (SIDEREAL_HOURS * 3600);          // 2.91e-5 rad/s (Earth 7.29e-5)
export const coriolisF = (latDeg) => 2 * OMEGA * Math.sin(latDeg * D2R);   // 1/s
// Friction rates of the air near the ground (1/s). A slab boundary layer turns
// the wind across the isobars by atan(r / |f|). These r give Earth's usual
// 20 degrees over the sea and 35 over land at 45 degrees latitude; with the
// moon's slower spin the same friction turns the wind further across them
// (about 42 and 60 degrees at 45 N), and near the equator it blows straight
// down the pressure gradient.
const F_EARTH_45 = 2 * (TAU / 86164) * Math.sin(45 * D2R);
export const FRICTION_SEA = Math.tan(20 * D2R) * F_EARTH_45;
export const FRICTION_LAND = Math.tan(35 * D2R) * F_EARTH_45;
// cross-isobar angle (radians) at a latitude for a friction rate r
export const crossIsobarAngle = (latDeg, r) => Math.atan2(r, Math.abs(coriolisF(latDeg)));

// ---------- 1. eclipse cooling ----------
// e-folding times (hours) of the surface's answer to losing the sun
export const ECL_TAU_LAND = 0.75, ECL_TAU_SEA = 2.5;
// Lagged response of a surface with time constant tau (hours) to the eclipse
// fraction ecl(t): R(t) = integral over s >= 0 of ecl(t - s) exp(-s / tau) ds / tau.
// 0 outside eclipses, climbs toward the eclipse depth while it lasts, and
// decays as exp(-dt / tau) after it ends.
export function eclipseResponse(t, tau, ecl = eclipseGlobal) {
  const ds = Math.min(0.1, tau / 8), n = Math.ceil((6 * tau) / ds), k = Math.exp(-ds / tau);
  let w = 1 - k, sum = 0;            // the exponential's weight over each step, midpoint sample
  for (let i = 0; i < n; i++) { sum += ecl(t - (i + 0.5) * ds) * w; w *= k; }
  return sum;
}
// Degrees C an eclipse takes off the air at full (lagged) darkness with the sun
// overhead: dry land 8, damp land 3, the open sea 1; cloud already shading the
// ground halves it or more.
export const ECL_LAND_DRY_C = 8, ECL_LAND_WET_C = 3, ECL_SEA_C = 1;
export function eclipseCoolingAmp(land, wet, cloud) {
  const c = 1 - 0.6 * clamp(cloud, 0, 1);
  return { land: (ECL_LAND_WET_C + (ECL_LAND_DRY_C - ECL_LAND_WET_C) * (1 - clamp(wet, 0, 1))) * c, sea: ECL_SEA_C * c };
}
// The cooling now (C, >= 0): land fraction, wetness, cloud, the sine of the
// sun's height, and the land and sea responses (eclipseResponse).
export function eclipseCoolingC(land, wet, cloud, sunUp, respLand, respSea) {
  if (!(sunUp > 0) || (respLand <= 0 && respSea <= 0)) return 0;
  const a = eclipseCoolingAmp(land, wet, cloud), s = Math.sqrt(sunUp);
  return s * (land * a.land * respLand + (1 - land) * a.sea * respSea);
}

// ---------- 2. the giant's glow ----------
export const GIANT_IR_W_M2 = 1.5;          // the giant's own warmth, giant overhead (locked range 0.5-2)
export const LUX_PER_W = 100;              // sunlight-like light: about 100 lm per W
export const GROUND_ABSORB = 0.7;          // ground albedo about 0.3
// degrees C per W/m2 of steady heat at the surface (air mixed through the low layer)
export const HEAT_C_PER_W = 0.2;
const MOON_R = MOON_RADIUS_KM * 1000;
const _g = [0, 0, 0];
// How much the giant stands in this sky (unit direction ux, uy, uz from the
// moon's centre): sine of its height times the part of its disc above the
// horizon. 0 on the Far Side. Constant in time (the moon is locked).
export function giantExposure(ux, uy, uz) {
  const pos = { x: ux * MOON_R, y: uy * MOON_R, z: uz * MOON_R };
  const g = giantDir(pos, _g), up = ux * g[0] + uy * g[1] + uz * g[2];
  const sr = Math.sin(giantAngRadius(pos));
  const disc = clamp((up + sr) / (2 * sr), 0, 1);
  return Math.max(0, up) * disc;
}
// W/m2 the ground absorbs from the giant: its infrared plus its reflected light.
export function giantHeatFrom(exposure, t) {
  if (exposure <= 0) return { ir: 0, refl: 0, total: 0 };
  const ir = GIANT_IR_W_M2 * exposure;
  const refl = ((GIANTLIGHT_LUX * giantPhaseLight(t, sunDir(t))) / LUX_PER_W) * GROUND_ABSORB * exposure;
  return { ir, refl, total: ir + refl };
}
export const giantHeatWm2 = (ux, uy, uz, t) => giantHeatFrom(giantExposure(ux, uy, uz), t).total;
// temperature it adds (C): the steady infrared fully, the daily-varying
// reflected light damped over the sea like the daily swing
export const giantHeatC = (h, land) => HEAT_C_PER_W * (h.ir + h.refl * (land + 0.2 * (1 - land)));

// ---------- 3. tidal heat from below ----------
export const TIDAL_LAT_EFOLD_DEG = 16, TIDAL_BULGE_EFOLD_DEG = 32;
function tidalShape(ux, uy, uz) {
  const lat = Math.asin(clamp(uy, -1, 1));
  const ap = Math.acos(clamp(ux, -1, 1)), am = Math.PI - ap;      // angle from +X and from -X
  return Math.exp(-Math.abs(lat) / (TIDAL_LAT_EFOLD_DEG * D2R)) +
    Math.exp(-ap / (TIDAL_BULGE_EFOLD_DEG * D2R)) + Math.exp(-am / (TIDAL_BULGE_EFOLD_DEG * D2R));
}
// area mean of the shape over the sphere (fine latitude-longitude quadrature)
const SHAPE_MEAN = (() => {
  const NLA = 720, NLO = 1440; let s = 0, w = 0;
  for (let j = 0; j < NLA; j++) {
    const la = -Math.PI / 2 + ((j + 0.5) * Math.PI) / NLA, cl = Math.cos(la), sl = Math.sin(la);
    for (let i = 0; i < NLO; i++) {
      const lo = -Math.PI + ((i + 0.5) * TAU) / NLO;
      s += tidalShape(cl * Math.cos(lo), sl, cl * Math.sin(lo)) * cl; w += cl;
    }
  }
  return s / w;
})();
const TIDAL_K = TIDAL_HEAT_W_M2 / SHAPE_MEAN;
// the analytic proxy, W/m2, at a unit direction
export const tidalProxy = (ux, uy, uz) => TIDAL_K * tidalShape(ux, uy, uz);
// Air warming (C) from heat below: only the part above the moon's mean
// (the mean is already in the base climate), plus a vent's own warmth.
export const GEO_C_PER_W = 0.25, VENT_C = 3;
export const geothermalC = (wm2, vent = 0) => GEO_C_PER_W * Math.max(0, wm2 - TIDAL_HEAT_W_M2) + VENT_C * clamp(vent, 0, 1);
// Steam and fog over hot ground and vents (0..1): strongest in cold, calm,
// damp air, where the warm ground's moisture condenses at once.
export function steamFog(wm2, vent, Tair, wind, rh = 0.7) {
  const hot = clamp((wm2 - TIDAL_HEAT_W_M2 - 1) / 6, 0, 1) * 0.6 + clamp(vent, 0, 1);
  if (hot <= 0) return 0;
  return clamp(hot * clamp((12 - Tair) / 20, 0.15, 1) * clamp(1 - wind / 12, 0, 1) * clamp(0.4 + rh, 0, 1), 0, 1);
}
// how much of the snow that falls on hot ground or near a vent lies (0..1)
export const snowKeep = (wm2, vent = 0) => clamp(1 - Math.max(0, wm2 - TIDAL_HEAT_W_M2) / 12 - 0.8 * clamp(vent, 0, 1), 0, 1);
