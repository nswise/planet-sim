// The sky's clockwork: where the sun and the giant stand, how much of the
// giant is lit, the blood-eclipses, the rocking rings and the light they give.
// Pure functions of time and place, no three.js: anything may call them
// (the weather, the drawing code, later the game). See WEATHER.md, "SKY +
// WEATHER handoff contract".
//
// THE FRAME
// +Y is the moon's spin axis (north). The moon is tidally locked to the giant
// and circles it in its own equator plane, so the giant hangs still over +X
// (longitude 0, the middle of the Watched Hemisphere): it never rises or sets
// there, and the Far Side never sees it. The sun goes round once a solar day
// (DAY_HOURS), overhead at longitude 0 at hour DAY_HOURS / 2, like sunAt() in
// main.js.
//
// SEASONS (a declared departure, PACK.md)
// The giant leans 26.7 degrees against its path round the star and the moon
// shares that lean, so over the 145-day year the sun climbs to 26.7 degrees
// north and south of the moon's equator. One consequence, worked out here and
// not hidden: the giant's disc is 9.45 degrees in radius, so the sun can only
// pass behind it while it is within about 9.7 degrees of the equator plane.
// Blood-eclipses come once a cycle in two "eclipse seasons" of some 17 days
// round each equinox, and not at all near the solstices. With TILT_DEG = 0
// (the pack's strict reading) there is one every cycle.
//
// THE ECLIPSE
// It happens when the giant stands between the sun and the moon: the sun is
// behind the giant, which only Watched-side observers see, at their LOCAL
// NOON (not midnight). The giant's shadow is 116,000 km wide, far wider than
// the moon, so the whole lit Watched side goes dark together, for about 3.1 h.

import { DAY_HOURS, ORBIT_HOURS, ORBIT_KM, GIANT_RADIUS_KM, RING_TILT_DEG, RING_INNER_KM, RING_OUTER_KM, GIANTLIGHT_LUX } from '../environment.js';
import { declination } from './seasons.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const GIANT_DIST = ORBIT_KM * 1000;          // m, moon centre to giant centre
export const GIANT_R = GIANT_RADIUS_KM * 1000;      // m
export const RING_IN = RING_INNER_KM * 1000, RING_OUT = RING_OUTER_KM * 1000;
export const sunAngRadius = 696000 / 1.496e8;      // 0.00466 rad: the sun at 1 AU
export const SUN_LUX = 100000;
const RING_I = RING_TILT_DEG * D2R;
const RING_PSI0 = 0.7;                              // where the rings start rocking at t = 0

// The sun's direction at game time t (hours), season included.
export function sunDir(t, out = [0, 0, 0]) {
  const h = ((t % DAY_HOURS) + DAY_HOURS) % DAY_HOURS;
  const a = (h / DAY_HOURS) * TAU - Math.PI;
  const dec = declination(t) * D2R, cd = Math.cos(dec);
  out[0] = cd * Math.cos(a); out[1] = Math.sin(dec); out[2] = -cd * Math.sin(a);
  return out;
}

// The giant's centre as seen from pos (metres from the moon's centre).
export function giantDir(pos, out = [0, 0, 0]) {
  const x = GIANT_DIST - pos.x, y = -pos.y, z = -pos.z, l = Math.hypot(x, y, z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}
export function giantDistance(pos) { return Math.hypot(GIANT_DIST - pos.x, pos.y, pos.z); }
export function giantAngRadius(pos) { return Math.asin(GIANT_R / giantDistance(pos)); }

// How much of the giant's face is lit, seen from the moon (0 new, 1 full),
// and the brightness that gives (a matt ball: Lambert's phase law).
export function giantPhase(t, sun = sunDir(t)) { return (1 - sun[0]) / 2; }
export function giantPhaseLight(t, sun = sunDir(t)) {
  const al = Math.acos(clamp(-sun[0], -1, 1));      // phase angle: 0 at full
  return (Math.sin(al) + (Math.PI - al) * Math.cos(al)) / Math.PI;
}

// Area of overlap of two discs (radii r1, r2, centres d apart), over the first's area.
function discOverlap(r1, r2, d) {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r2 - r1)) return r1 <= r2 ? 1 : (r2 * r2) / (r1 * r1);
  const a1 = Math.acos(clamp((d * d + r1 * r1 - r2 * r2) / (2 * d * r1), -1, 1));
  const a2 = Math.acos(clamp((d * d + r2 * r2 - r1 * r1) / (2 * d * r2), -1, 1));
  const area = r1 * r1 * (a1 - Math.sin(2 * a1) / 2) + r2 * r2 * (a2 - Math.sin(2 * a2) / 2);
  return clamp(area / (Math.PI * r1 * r1), 0, 1);
}
const _s = [0, 0, 0], _g = [0, 0, 0];
// The part of the sun's disc the giant hides, seen from pos at time t.
export function eclipseAt(pos, t) {
  const s = sunDir(t, _s), g = giantDir(pos, _g);
  const d = Math.acos(clamp(s[0] * g[0] + s[1] * g[1] + s[2] * g[2], -1, 1));
  return discOverlap(sunAngRadius, giantAngRadius(pos), d);
}
const ORIGIN = { x: 0, y: 0, z: 0 };
export function eclipseGlobal(t) { return eclipseAt(ORIGIN, t); }
// the next eclipse (its start and end, in hours) at or after t, or null within a year
export function nextEclipse(t, pos = ORIGIN) {
  const day0 = Math.floor(t / DAY_HOURS);
  for (let k = 0; k < 160; k++) {
    const noon = (day0 + k) * DAY_HOURS + DAY_HOURS / 2;
    if (eclipseAt(pos, noon) <= 0) continue;
    let a = noon, b = noon;
    while (eclipseAt(pos, a - 0.02) > 0) a -= 0.02;
    while (eclipseAt(pos, b + 0.02) > 0) b += 0.02;
    if (b < t) continue;
    return { start: a, end: b, peak: noon, depth: eclipseAt(pos, noon) };
  }
  return null;
}

// The rings: their plane's normal (moon frame) and how far open they look
// from the moon (radians, +-12 degrees once per orbit).
export function ringState(t, out = { n: [0, 1, 0], open: 0 }) {
  const psi = RING_PSI0 - (TAU * t) / ORBIT_HOURS;
  out.n[0] = Math.sin(RING_I) * Math.cos(psi); out.n[1] = Math.cos(RING_I); out.n[2] = Math.sin(RING_I) * Math.sin(psi);
  out.open = Math.asin(out.n[0]);      // the line of sight to the giant is +X
  return out;
}

// Light at a place: lux from the sun and from the giant, how high each stands
// (sine of its height above the horizon), and how much this is a Watched sky.
export function lightAt(pos, t) {
  const r = Math.hypot(pos.x, pos.y, pos.z) || 1;
  const ux = pos.x / r, uy = pos.y / r, uz = pos.z / r;
  const s = sunDir(t, _s), g = giantDir(pos, _g);
  const sunUp = ux * s[0] + uy * s[1] + uz * s[2], giantUp = ux * g[0] + uy * g[1] + uz * g[2];
  const ecl = eclipseAt(pos, t);
  const rg = giantAngRadius(pos);
  // how much of the giant's disc is above the horizon (flat-horizon estimate)
  const watched = clamp((giantUp + Math.sin(rg)) / (2 * Math.sin(rg)), 0, 1);
  const sunLux = SUN_LUX * Math.max(0, sunUp) * (1 - ecl);
  const giantLux = GIANTLIGHT_LUX * giantPhaseLight(t, s) * Math.max(0, giantUp) * watched;
  return { sunLux, giantLux, sunUp, giantUp, watched, eclipse: ecl };
}
export { RING_I };
