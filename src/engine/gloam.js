// GLOAM: the winds of magic (LORE.md section 6, GLOAM.md).
//
// Gloam is the Choir's breath. It leaks out of the ringed giant along its
// magnetic field, which the moon orbits inside, and comes down on the ground
// as slow winds. This module is the field itself: pure functions of place and
// time (no browser, no three.js; tests/gloam.test.mjs), built only from things
// the engine already models:
//   - the hemisphere: thick on the Watched Hemisphere (+X, under the Eye), thin
//     and stale on the Far Side; a little thicker on the trailing hemisphere
//     (+Z), where the giant's corotating plasma overtakes the moon, as it
//     darkens the trailing faces of Io and Europa;
//   - the poles: where the field lines and the aurora meet the ground (an oval
//     near 70 degrees of latitude and the caps inside it), stronger when the
//     magnetosphere is stormy (aurora.js activity(), injected: see
//     setAuroraActivity, because aurora.js needs three.js);
//   - heat from below: the tidal corridors (heat.js tidalProxy, or the map's
//     own tidal heat) and geothermal vents (the caller passes a 0..1 vent);
//   - the Wink (the blood-eclipse, sky.js eclipseAt): a surge that lingers for
//     about an hour after the giant uncovers the sun;
//   - slow drifting noise, so it gathers in rivers and pockets that move.
//
// The wind: Gloam slides down the giant's field lines. The giant's field is a
// tilted dipole (B ~ 3(m.r)r - m over r^3), like Jupiter's (tilt 9.6 deg in
// Connerney's O6 model, about 10.3 in Juno's JRM09) spinning with the giant
// (Saturn's 10 h 33 min, Mankovich et al. 2019), so seen from the moon it wobbles once per
// synodic period (about 12.8 h here; Io sees 13 h). Where the line meets the
// ground the flow is its horizontal part, signed so that it runs down the line:
// away from the magnetic poles, gathering along the magnetic equator, which
// lies over the tidal corridors. Added to it: the corotating plasma's drift
// past the moon (towards -Z, the leading side) and the ordinary wind.
//
// Units: pos in metres from the moon's centre, t in game hours (weatherhook's
// clock), speeds in m/s, field in nT. Strength is 0..1.

import { eclipseAt, GIANT_DIST, GIANT_R } from './sky.js';
import { tidalProxy } from './heat.js';
import { ORBIT_HOURS, TIDAL_HEAT_W_M2 } from '../environment.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { HeardMeter, heardWord } from './heard.js';   // BODY: one Heard meter for the Cant and the rites

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const GLOAM = {
  // the giant's magnetic field
  TILT_DEG: 9.6,              // dipole tilt to the spin axis: Jupiter 9.6 deg (Saturn < 0.06 deg)
  SPIN_HOURS: 10.55,          // the giant's day: Saturn's 10 h 33 min (ring seismology)
  B_SURFACE_NT: 21000,        // equatorial surface field: Saturn's 0.21 gauss (Cassini)
  // the strength recipe (weights of each source, before soft saturation)
  BASE: 0.10, WATCHED: 0.40, EYE: 0.18, TRAILING: 0.07, POLAR: 0.34, TIDAL: 0.22, VENT: 0.35, CAVE: 0.15,
  STORM: 0.25, WINK: 0.45, WINK_WATCHED: 0.25,
  OVAL_LAT: 70, OVAL_W: 9,    // where the aurora lines meet the ground (deg)
  SAT: 1.3,                   // strength = 1 - exp(-SAT * raw)
  // the wind
  FLOW_GAIN: 1.0, PLASMA: 0.35, WIND_PER_MS: 1 / 8,
  SPEED0: 0.7, SPEED_S: 3.0, SPEED_WIND: 0.3,   // m/s: slow ribbons
  // drawing it (GloamWell)
  POOL: 30, REFILL_S: 45,
  // the Earth Rite (key 5): x10 in thin Gloam, x60 in a Wink surge
  RITE_MIN: 10, RITE_MAX: 60, RITE_DRAW_PER_S: 0.25, RITE_FLOOR: 0.5,
};

// synodic period of the field's wobble seen from the locked moon (hours)
export const SYNODIC_HOURS = 1 / (1 / GLOAM.SPIN_HOURS - 1 / ORBIT_HOURS);

// ---------- injected sources (so this stays pure) ----------
let auroraActivity = null;         // (tHours, seed) -> 0..1, from aurora.js
let SEED = 'Talveno', noise = null, psi0 = 0;
export function setAuroraActivity(fn) { auroraActivity = typeof fn === 'function' ? fn : null; }
export function setGloamSeed(seed = 'Talveno') {
  SEED = String(seed);
  const h = hashString(SEED + ':gloam') >>> 0;
  noise = makeNoise3(mulberry32(h));
  psi0 = ((h % 3600) / 3600) * TAU;
}
setGloamSeed('Talveno');
// the magnetosphere's storminess: aurora.js when it is wired in, else its quiet mean
export function stormAt(t) { return auroraActivity ? clamp(auroraActivity(t, SEED), 0, 1) : 0.35; }

// ---------- the giant's field ----------
// Unit field direction at pos (into out[0..2]) and its strength in nT (returned).
export function magneticField(pos, t, out = [0, 0, 0]) {
  const b = GLOAM.TILT_DEG * D2R, psi = psi0 + (TAU * t) / SYNODIC_HOURS;
  // the moment points north (like Jupiter's and Saturn's), tilted, turning about the spin axis
  const mx = Math.sin(b) * Math.cos(psi), my = Math.cos(b), mz = Math.sin(b) * Math.sin(psi);
  // from the giant's centre (at +X, GIANT_DIST) to the place
  const rx = pos.x - GIANT_DIST, ry = pos.y, rz = pos.z, r = Math.hypot(rx, ry, rz);
  const ux = rx / r, uy = ry / r, uz = rz / r, md = mx * ux + my * uy + mz * uz;
  let bx = 3 * md * ux - mx, by = 3 * md * uy - my, bz = 3 * md * uz - mz;
  const bl = Math.hypot(bx, by, bz) || 1;
  out[0] = bx / bl; out[1] = by / bl; out[2] = bz / bl;
  return GLOAM.B_SURFACE_NT * (GIANT_R / r) ** 3 * bl;
}

// The Gloam's own flow at a place: the horizontal part of the field line,
// running down it (unit up ux, uy, uz; unit field b). Length 0..1: 0 on the
// magnetic equator, where the flows from north and south meet.
export function fieldFlow(ux, uy, uz, b, out = [0, 0, 0]) {
  const dip = b[0] * ux + b[1] * uy + b[2] * uz;     // sine of the field's dip below the horizon (signed)
  const k = -Math.tanh(dip / 0.25);                   // down the line, fading out at the magnetic equator
  const vx = b[0] * k, vy = b[1] * k, vz = b[2] * k;
  const vu = vx * ux + vy * uy + vz * uz;
  out[0] = vx - vu * ux; out[1] = vy - vu * uy; out[2] = vz - vu * uz;
  return dip;
}

// ---------- the Wink ----------
// 0..1: the blood-eclipse now, and what lingers of it for about an hour after.
export function winkSurge(pos, t) {
  const e0 = eclipseAt(pos, t);
  if (e0 >= 0.999) return 1;
  const e1 = eclipseAt(pos, t - 0.5), e2 = eclipseAt(pos, t - 1.0);
  return clamp(Math.max(sstep(0, 0.6, e0), 0.6 * e1, 0.3 * e2), 0, 1);
}

// ---------- the field: strength, wind, surge ----------
const _b = [0, 0, 0], _f = [0, 0, 0];
// env (all optional): { vent 0..1, cave 0..1, geothermalWm2, windE, windN (m/s
// east and north), N: [x,y,z], E: [x,y,z] (the local north and east, needed
// for the ordinary wind), storm 0..1 (overrides the aurora's activity) }
export function gloamAt(pos, t, env = {}, out = null) {
  const o = out || { strength: 0, dir: [0, 0, 0], speed: 0, surge: 0, field: 0, pool: 0, parts: {} };
  const r = Math.hypot(pos.x, pos.y, pos.z) || 1;
  const ux = pos.x / r, uy = pos.y / r, uz = pos.z / r;
  const G = GLOAM;
  // the hemisphere, the Eye and the trailing side
  const watched = sstep(-0.3, 0.5, ux);
  const eyeAng = Math.acos(clamp(ux, -1, 1));
  const eye = Math.exp(-(eyeAng * eyeAng) / (2 * 0.35 * 0.35));
  const trailing = clamp(uz, 0, 1);
  // the poles and the aurora
  const latD = Math.abs(Math.asin(clamp(uy, -1, 1))) / D2R;
  const oval = Math.exp(-(((latD - G.OVAL_LAT) / G.OVAL_W) ** 2));
  const polarGeom = Math.max(oval, 0.6 * sstep(55, 85, latD));
  const storm = env.storm !== undefined ? clamp(env.storm, 0, 1) : stormAt(t);
  const polar = polarGeom * (0.45 + 0.55 * storm);
  // heat from below
  const wm2 = env.geothermalWm2 !== undefined ? env.geothermalWm2 : tidalProxy(ux, uy, uz);
  const tidal = sstep(1.25 * TIDAL_HEAT_W_M2, 3.5 * TIDAL_HEAT_W_M2, wm2);
  const vent = clamp(env.vent || 0, 0, 1), cave = clamp(env.cave || 0, 0, 1);
  // drifting noise: broad rivers (about 500 km) and pockets (about 30 km) that move
  const tS = t * 3600;
  const n1 = noise(pos.x / 5e5, pos.y / 5e5, pos.z / 5e5 + tS / 40000);
  const n2 = noise(pos.x / 3e4 + tS / 2600, pos.y / 3e4, pos.z / 3e4 - tS / 3100);
  const mod = clamp(1 + 0.32 * n1 + 0.18 * n2, 0.45, 1.6);
  // the sum, then the surges
  let raw = G.BASE + G.WATCHED * watched + G.EYE * eye + G.TRAILING * trailing + G.POLAR * polar +
    G.TIDAL * tidal + G.VENT * vent + G.CAVE * cave;
  raw *= mod;
  raw += G.STORM * sstep(0.55, 1, storm) * (0.4 + 0.6 * Math.max(watched, polarGeom));
  const surge = winkSurge(pos, t);
  raw += surge * (G.WINK + G.WINK_WATCHED * watched);
  const strength = 1 - Math.exp(-G.SAT * raw);
  // the wind: down the field lines, the plasma's drift, the ordinary wind
  o.field = magneticField(pos, t, _b);
  fieldFlow(ux, uy, uz, _b, _f);
  let dx = _f[0] * G.FLOW_GAIN, dy = _f[1] * G.FLOW_GAIN, dz = _f[2] * G.FLOW_GAIN;
  // corotating plasma overtakes the moon from the trailing side: a drift to -Z, along the ground
  const pz = -1, pu = pz * uz;
  dx += G.PLASMA * (0 - pu * ux); dy += G.PLASMA * (0 - pu * uy); dz += G.PLASMA * (pz - pu * uz);
  let windSp = 0;
  if (env.N && env.E && (env.windE || env.windN)) {
    const we = env.windE || 0, wn = env.windN || 0, k = G.WIND_PER_MS;
    windSp = Math.hypot(we, wn);
    dx += k * (env.E[0] * we + env.N[0] * wn); dy += k * (env.E[1] * we + env.N[1] * wn); dz += k * (env.E[2] * we + env.N[2] * wn);
  }
  const dl = Math.hypot(dx, dy, dz);
  if (dl > 1e-9) { o.dir[0] = dx / dl; o.dir[1] = dy / dl; o.dir[2] = dz / dl; }
  else { o.dir[0] = -uz; o.dir[1] = 0; o.dir[2] = ux; }    // dead calm: any horizontal way
  o.strength = strength;
  o.speed = G.SPEED0 + G.SPEED_S * strength + G.SPEED_WIND * windSp + 1.5 * surge;
  o.surge = surge;
  o.storm = storm;
  o.pool = sstep(0.55, 0.8, strength);   // where it pools: flames burn violet, compasses turn
  const p = o.parts;
  p.watched = watched; p.eye = eye; p.polar = polar; p.tidal = tidal; p.vent = vent; p.cave = cave; p.noise = mod; p.raw = raw;
  return o;
}

// ---------- how much of it shows ----------
// 0..1: faint by day, clear at night, in caves and in the Wink.
// sunUp: sine of the sun's height; cave 0..1; surge 0..1 (winkSurge).
export function gloamVisibility(sunUp, cave = 0, surge = 0) {
  const night = 1 - sstep(-0.12, 0.15, sunUp);
  return clamp(0.15 + 0.85 * Math.max(night, clamp(cave, 0, 1), surge), 0, 1);
}

// ---------- using it ----------
// The Earth Rite's dig and fell multiplier from the local strength (0..1).
export function riteMultiplier(strength) {
  return GLOAM.RITE_MIN + (GLOAM.RITE_MAX - GLOAM.RITE_MIN) * clamp(strength, 0, 1);
}

// What a person may draw where they stand: a pool that fills with the local
// strength (POOL units at strength 1, refilled in REFILL_S seconds) and thins
// where it is drawn. Every unit drawn is heard: `attention` is now an alias of
// the one Heard meter (heard.js), which the Cant feeds too; it is saved per
// planet there (an old saved attention is migrated on load).
export class GloamWell {
  constructor(meter = new HeardMeter()) { this.pool = 0; this.cap = 0; this.meter = meter; this.dirty = false; this.lastSave = 0; }
  get attention() { return this.meter.total; }
  set attention(v) { this.meter.total = v; this.dirty = true; }
  get fp() { return this.meter.fp; }
  set fp(v) { this.meter.fp = v; }
  step(dt, strength) {
    this.cap = GLOAM.POOL * clamp(strength, 0, 1);
    const fill = (GLOAM.POOL / GLOAM.REFILL_S) * clamp(strength, 0, 1);
    this.pool = Math.min(this.cap, this.pool + fill * Math.max(0, dt));
    return this.pool;
  }
  get fraction() { return this.cap > 0 ? this.pool / this.cap : 0; }
  // Draw up to `amount`; returns what was really drawn. opts.heard === false:
  // drawn quietly (the Cant draws so, then adds its own Audibility).
  draw(amount, opts) {
    const got = Math.max(0, Math.min(amount, this.pool));
    this.pool -= got;
    if (got > 0 && !(opts && opts.heard === false)) { this.meter.add(got, 'rite'); this.dirty = true; }
    return got;
  }
  // per planet, like the pack (pack.js) and the felled trees (heard.js keys)
  key(fp) { return HeardMeter.key(fp); }
  load(fp, store = globalThis.localStorage) { this.meter.load(fp, store); this.dirty = false; }
  save(store = globalThis.localStorage) { if (this.meter.save(store)) this.dirty = false; }
}

// How the Choir regards someone who has been heard `a` (cant.js choirStage, in lower case).
export function attentionWord(a) { return heardWord(a); }

// The way a compass needle points (radians from north, + east) where Gloam
// pools: it drifts from north towards the Eye (the sub-planetary point, +X).
// eyeBearing: the Eye's bearing here (radians from north, + east); pool 0..1.
export function compassDrift(eyeBearing, pool, wobble = 0) {
  let d = Math.atan2(Math.sin(eyeBearing), Math.cos(eyeBearing));   // shortest way round
  return d * clamp(pool, 0, 1) * 0.85 + wobble * clamp(pool, 0, 1);
}
