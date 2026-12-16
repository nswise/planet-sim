// Climate rules shared by the simulation (JavaScript) and the terrain colouring
// (the GLSL copy in render.js). Keep both in step if you change a number here.

import {
  TILT_DEG, DAY_HOURS as DH, YEAR_DAYS as YD, T_POLE, T_SPAN, TROPIC_EDGE_DEG, STORM_BELT_DEG,
  SWING_DRY, SWING_WET, SWING_SEA,
} from './environment.js';

// See environment.js for where each number comes from.
export const TILT = (TILT_DEG * Math.PI) / 180; // gives the seasons
export const DAY_HOURS = DH;   // 60.35 h: the moon is locked to its giant
export const YEAR_DAYS = YD;   // about 145 local days

// Circulation phase: maps latitude so that 0 is the equator, pi/2 the edge
// of the tropics, pi the stormy wet belt and 1.5 pi the pole. On Earth this
// would simply be 3 * latitude.
const E1 = (TROPIC_EDGE_DEG * Math.PI) / 180, E2 = (STORM_BELT_DEG * Math.PI) / 180;
export function circulation(lat) {
  const a = Math.abs(lat), h = Math.PI / 2;
  if (a < E1) return (a / E1) * h;
  if (a < E2) return h + ((a - E1) / (E2 - E1)) * h;
  return Math.PI + ((a - E2) / (h - E2)) * h;
}

// Swing between day and night, in °C, added to the daily mean.
// sunDot: how high the (lagged) sun stands, -1..1; land or sea; moisture 0..1.
export function dailySwing(sunDot, land, moist) {
  const amp = land ? SWING_DRY + (SWING_WET - SWING_DRY) * Math.min(1, Math.max(0, moist)) : SWING_SEA;
  return amp * sunDot;
}
export const B = { ICE: 0, TUNDRA: 1, TAIGA: 2, GRASS: 3, FOREST: 4, DESERT: 5, SAVANNA: 6, RAINFOREST: 7 };
export const BIOME_NAMES = ['Ice sheet', 'Tundra', 'Taiga', 'Grassland', 'Temperate forest', 'Desert', 'Savanna', 'Rainforest'];

// Temperature in °C.
// lat: latitude in radians. elev: height above sea level in blocks.
// moist: base moisture 0..1. clim: { decl, offset, lapse }.
// decl is the sun's declination (season); use 0 for the yearly average.
export function temperature(lat, elev, moist, clim) {
  const c = Math.max(Math.cos(lat - clim.decl), 0);
  return T_POLE + T_SPAN * Math.pow(c, 1.5) - Math.max(elev, 0) * clim.lapse + (moist - 0.5) * 4 + clim.offset;
}

// Base moisture 0..1 before the player's humidity shift.
// Wet tropics, dry belts at the edge of the tropics (42° here), a wet stormy
// belt further out, dry poles: the atmosphere's circulation cells.
export function baseMoisture(lat, n, elevUnits) {
  const m = 0.5 + 0.22 * Math.cos(2 * circulation(lat)) + 0.38 * n - 0.01 * Math.max(elevUnits, 0);
  return Math.min(1, Math.max(0, m));
}

// T should be the yearly-average temperature, M the moisture.
export function biomeOf(T, M) {
  if (T < -4) return B.ICE;
  if (T < 2) return B.TUNDRA;
  if (T < 9) return M > 0.4 ? B.TAIGA : B.TUNDRA;
  if (T < 20) return M > 0.58 ? B.FOREST : M > 0.3 ? B.GRASS : B.DESERT;
  return M > 0.66 ? B.RAINFOREST : M > 0.36 ? B.SAVANNA : B.DESERT;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
