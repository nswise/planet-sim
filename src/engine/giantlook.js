// The look of Ithrax, the ringed giant, as plain numbers (no three.js): where
// the Eye stands and how open it is, the clocks that make the clouds churn,
// the deep shapes, the Wink's light on the ground, ringfall meteors and the
// star catalogue. giant.js, starfield.js and ringfall.js draw them; node tests
// check them (tests/giant.test.mjs). See GIANT.md and LORE.md, sections 2, 3, 5.
//
// FRAMES
// The giant frame is the one the giant shader uses: z = the giant's spin axis
// (the rings' normal), x and y in its equator. giantFrame(ringN) builds it
// from the ring normal in the moon frame (+Y north, +X towards the giant),
// exactly as the shader does, so a direction here is a direction there.
//
// TIME
// t is game time in hours (sky.js), realT is wall-clock seconds. The clouds
// and the Eye run on game time so time acceleration speeds them up with the
// rest of the sky; lightning, meteors and twinkling run on real time because
// they are flashes the eye has to see.

import { hashString } from '../noise.js';
import { DAY_HOURS } from '../environment.js';

const TAU = Math.PI * 2, D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
// a repeatable number in 0..1 from integers
export function hash3(a, b, c) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b) ^ Math.imul((c | 0) + 0x1b873593, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// smooth 1-D value noise in 0..1
function noise1(x, s) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash3(i, s, 17) * (1 - u) + hash3(i + 1, s, 17) * u;
}

// ---------- the giant frame ----------
// The same construction as the shader: ex = normalize(cross(ez, (0.3, 1, 0))).
export function giantFrame(ringN) {
  const ez = [ringN[0], ringN[1], ringN[2]];
  const k = [0.3, 1, 0];
  let ex = [ez[1] * k[2] - ez[2] * k[1], ez[2] * k[0] - ez[0] * k[2], ez[0] * k[1] - ez[1] * k[0]];
  const l = Math.hypot(ex[0], ex[1], ex[2]) || 1; ex = ex.map((v) => v / l);
  const ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];
  return { ex, ey, ez };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---------- the Eye of Ithrax ----------
// One storm, darker and rounder than the rest. Its radius is 0.17 giant radii
// of arc: about 9,900 km, 20,000 km across. Jupiter's Great Red Spot is about
// 16,000 km long today and was some 40,000 km long in the 1880s (Simon et al.
// 2018), so this is a big storm, not an impossible one, and clearly larger than
// the giant's other storms (0.07-0.11). From the moon it is about 3.2 degrees
// of arc across (some 50 pixels at 1080p with the 65 degree camera). It sits at
// 11 degrees south. Its longitude wanders but keeps returning to the point under
// the moon (LORE.md section 2: "it always comes back to face Talveno").
export const EYE_RADIUS = 0.17;          // giant radii of arc
export const EYE_LAT = -11 * D2R;
const EYE_WANDER_H = 30 * DAY_HOURS;     // its slow excursions take about a month
// The Eye's longitude from the sub-moon meridian (radians) at game time t:
// mostly within 20 degrees, now and then (a few times a year) wandering out
// to 60-80 degrees for a fortnight and drifting back. Cubing a smooth noise
// keeps it near zero most of the time; a small wobble keeps it alive.
export function eyeOffset(t, seed = 'Talveno') {
  const s = (hashString(seed + ':eye') >>> 0) % 9973;
  const n = noise1(t / EYE_WANDER_H, s) * 2 - 1;                 // -1..1, smooth
  const wobble = 0.06 * Math.sin((TAU * t) / 41) + 0.04 * (noise1(t / 9, s + 5) * 2 - 1);
  return (1.45 * n * n * n + wobble) * (1 - gazeBias);
}
// BODY hook (heard.js, body.js): when the Choir has heard you, the Eye turns to
// track the moon (0 = its own wandering, 1 = full on). Eased by the caller.
let gazeBias = 0;
export function setGazeBias(b) { gazeBias = Number.isFinite(b) ? Math.max(0, Math.min(1, b)) : 0; return gazeBias; }
export const getGazeBias = () => gazeBias;
// How squarely the Eye faces the moon now (1 = full on, 0 = 90 degrees away
// or more). A hook for gameplay: LORE.md says tides, quakes and Gloam rise
// when it does. Nothing uses it yet.
export function eyeGaze(t, seed) { return Math.max(0, Math.cos(eyeOffset(t, seed))); }
// The Eye's centre as a unit vector in the giant frame, given the direction
// from the observer to the giant (moon frame) and the ring normal (moon frame).
export function eyeCentre(t, giantDir, ringN, seed, out = [0, 0, 0]) {
  const { ex, ey, ez } = giantFrame(ringN);
  const sub = [-giantDir[0], -giantDir[1], -giantDir[2]];       // from the giant towards us
  const lon = Math.atan2(dot(sub, ey), dot(sub, ex)) + eyeOffset(t, seed);
  const cl = Math.cos(EYE_LAT);
  out[0] = cl * Math.cos(lon); out[1] = cl * Math.sin(lon); out[2] = Math.sin(EYE_LAT);
  return out;
}
// the longitude, in the giant frame, of the point under the moon
export function subMoonLongitude(giantDir, ringN) {
  const { ex, ey } = giantFrame(ringN);
  const sub = [-giantDir[0], -giantDir[1], -giantDir[2]];
  return Math.atan2(dot(sub, ey), dot(sub, ex));
}

// ---------- the Wink: the Eye closes ----------
// win = { start, end } (hours) of the blood-eclipse in progress or next
// (sky.js nextEclipse). Cloud lids slide over the Eye during the first 25
// minutes of the eclipse and open again over its last 25 minutes.
// 0 = open, 1 = shut.
export const LID_HOURS = 25 / 60;
export function winkLid(t, win) {
  if (!win || t < win.start || t > win.end) return 0;
  const len = Math.max(win.end - win.start, 1e-3), ramp = Math.min(LID_HOURS, len / 3);
  return sstep(win.start, win.start + ramp, t) * (1 - sstep(win.end - ramp, win.end, t));
}
// The pupil's radius as a fraction of the Eye's: it breathes over a few
// minutes, now and then dilates for about a minute, and in the two hours
// before a Wink it opens wide.
export const PUPIL_MIN = 0.24, PUPIL_MAX = 0.5;
export function pupil(realT, t, win) {
  let p = 0.3 + 0.035 * Math.sin((TAU * realT) / 170) + 0.02 * Math.sin((TAU * realT) / 47 + 1.3);
  // a dilation now and then: one 10-minute slot in four, rising and falling over 90 s
  const slot = Math.floor(realT / 600), inSlot = realT - slot * 600;
  if (hash3(slot, 3, 9) < 0.25) {
    const at = 60 + hash3(slot, 4, 9) * 420;
    p += 0.11 * Math.exp(-(((inSlot - at) / 30) ** 2));
  }
  // before the Wink
  if (win && t < win.start) p += 0.12 * sstep(win.start - 2, win.start - 0.1, t);
  return clamp(p, PUPIL_MIN, PUPIL_MAX);
}

// ---------- the clouds' clocks ----------
// The jets shear the cloud field without limit: sampled at one time, after
// days of game time it would be smeared into noise. So the field is drawn in
// two layers, each advected for at most FLOW_MIN game minutes, and cross-faded
// (each fades out just before it restarts). This returns their ages (0..1 of
// FLOW_MIN), their weights and a fresh seed for each restart.
//
// CHURN (radians of the giant's longitude per game minute, for a jet of unit
// strength) is a stylised speed, chosen so the churn reads within minutes in
// real time: about 0.02 rad/min. Jupiter's fastest jets (about 150 m/s, Galileo
// probe and Voyager cloud tracking) would move 0.00016 rad/min at this size,
// 125 times slower: too slow to see at all from the moon. Lore: the Choir stirs it.
export const FLOW_MIN = 30;
export const CHURN = 0.02;
export function flowLayers(t) {
  const c = (t * 60) / FLOW_MIN;
  const a = fract(c), b = fract(c + 0.5);
  const wA = 1 - Math.abs(2 * a - 1);
  return {
    a, b, wA, wB: 1 - wA,
    seedA: (Math.floor(c) % 97) * 7.31 % 50, seedB: (Math.floor(c + 0.5) % 97) * 7.31 % 50,
  };
}
// A phase in 0..2pi that turns once every `hours` of game time: used as a
// circle in noise space (two noise coordinates move round a circle), so slow
// changes never jump however long the game runs.
export function phaseAngle(t, hours) { return TAU * fract(t / hours); }

// The huge dark shapes under the upper haze (Oumbra's children rising): only
// hinted, and only now and then. 0..1, changing over hours of game time.
export function deepShapeVisibility(t, seed = 'Talveno') {
  const s = (hashString(seed + ':deep') >>> 0) % 9973;
  return sstep(0.66, 0.88, noise1(t / 7, s));
}

// ---------- the Wink's light on the ground ----------
// In totality the giant shows us its night side: its reflected light (giantshine)
// is gone and the only light left is the sunlight bent through its air, a thin
// red-amber ring. We put the land at about 0.003 + 0.004 on the "sun = 3.0"
// scale (some 100 + 130 lux, a thousandth of daylight, deep red): a declared
// choice. The Moon in a total lunar eclipse gets roughly 1e-4 to 1e-5 of
// sunlight (Danjon scale); we keep a little more so the land stays readable
// once the eye has adapted (main.js lets exposure rise 14 times under the giant).
export const WINK_GIANT = 0.003, WINK_HEMI = 0.004;
export const WINK_RED = [1.0, 0.16, 0.05];
// eclRed: main.js's eclipse x giant-in-view x air, 0..1. Returns how far to pull
// the giant's light and the sky light towards those levels (0..1).
export function winkPull(eclRed) { return sstep(0.05, 0.9, eclRed); }

// ---------- ringfall (LORE.md section 5: Ossuar's bones) ----------
// Meteors per minute seen from one place. A dark sky on Earth shows some 5-10
// sporadic meteors an hour (zenithal hourly rate); Talveno, inside the giant's
// ring debris, gets 6 an hour as background, a storm of about 4 a minute in
// the Wink, and up to 1.5 a minute more in strong aurora storms.
export const RINGFALL_BASE = 0.1, RINGFALL_WINK = 4, RINGFALL_AURORA = 1.5;
export function ringfallRate(aurora, wink) {
  return RINGFALL_BASE + RINGFALL_WINK * clamp(wink, 0, 1) + RINGFALL_AURORA * sstep(0.4, 0.9, aurora);
}
// The meteor (if any) that starts in second `sec` of real time, at `rate`
// meteors a minute. Deterministic: the same seed and second give the same
// meteor. Directions are left to the drawing code (radiant on the rings).
// About 6% survive to the ground: those carry an impact place on the Watched
// Hemisphere near the equator (the ring plane) and a mass from a power law
// (dN/dm ~ m^-2, 0.05-80 kg) for later code: craters, star-iron finds.
export const RINGFALL_GROUND = 0.06;
export function meteorAt(seedN, sec, rate) {
  const p = clamp(rate / 60, 0, 1);
  if (hash3(sec, seedN, 1) >= p) return null;
  const h = (k) => hash3(sec, seedN, k + 2);
  const m = {
    sec, t0: sec + h(0),                  // start time (real seconds)
    ringPhi: h(1) * TAU,                  // where on the rings it seems to come from
    ringX: 0.15 + 0.8 * h(2),             // how far out (0 inner edge .. 1 outer)
    psi: h(3) * TAU,                      // direction away from the radiant
    a0: (2 + 10 * h(4)) * D2R,            // starting distance from the radiant
    len: (4 + 16 * h(5)) * D2R,           // path length across the sky
    dur: 0.4 + 1.2 * h(6),                // seconds
    bright: 0.35 + 0.65 * h(7) ** 2,
    odd: h(8) < 0.12,                     // "sometimes not stone": a duller, wrong-coloured one
    reachesGround: h(9) < RINGFALL_GROUND,
    impact: null, massKg: 0,
  };
  if (m.reachesGround) {
    m.impact = { lat: (h(10) * 2 - 1) * 35, lon: (h(11) * 2 - 1) * 80 };
    const mmin = 0.05, mmax = 80;
    m.massKg = 1 / (1 / mmin - h(12) * (1 / mmin - 1 / mmax));
  }
  return m;
}
// every meteor starting in [s0, s1) (whole seconds)
export function meteorsBetween(seedN, s0, s1, rate) {
  const out = [];
  for (let s = Math.ceil(s0); s < s1; s++) { const m = meteorAt(seedN, s, rate); if (m) out.push(m); }
  return out;
}
// A point along a meteor's path at age `age` (s): the angle from its radiant
// (radians), 0..1 brightness, and whether it is still alight.
export function meteorPath(m, age) {
  const k = clamp(age / m.dur, 0, 1);
  const head = m.a0 + m.len * k;
  const tail = Math.max(m.a0, head - Math.min(m.len * k, 6 * D2R));
  const glow = age < 0 || age > m.dur ? 0 : Math.pow(Math.sin(Math.PI * k), 0.7) * m.bright;
  return { head, tail, glow, alive: age >= 0 && age <= m.dur };
}

// ---------- the stars ----------
// n stars over the whole sky, uniform in direction, with magnitudes drawn so
// that N(brighter than m) grows as 10^(0.48 m): about 20 brighter than
// magnitude 1 and n at magnitude 6, close to the real naked-eye sky (about
// 22 stars brighter than 1.0, some 5,000-9,000 to 6.0). Returns
// Float32Arrays: dir (x, y, z), mag, tint (-1 blue .. 1 orange).
export function makeStars(n = 5000, seed = 'Talveno') {
  const s = (hashString(seed + ':stars') >>> 0) % 99991;
  const dir = new Float32Array(n * 3), mag = new Float32Array(n), tint = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = hash3(i, s, 1) * 2 - 1, ph = hash3(i, s, 2) * TAU, r = Math.sqrt(1 - u * u);
    dir[i * 3] = r * Math.cos(ph); dir[i * 3 + 1] = u; dir[i * 3 + 2] = r * Math.sin(ph);
    // invert N(<m) = n 10^(0.48 (m - 6))
    const q = Math.max(hash3(i, s, 3), 1e-6);
    mag[i] = 6 + Math.log10(q) / 0.48;
    tint[i] = clamp((hash3(i, s, 4) + hash3(i, s, 5)) - 1, -1, 1);
  }
  return { dir, mag, tint, n };
}
// a star's brightness relative to magnitude 0
export function starFlux(m) { return Math.pow(10, -0.4 * m); }
// How visible the stars are (0..1): not by day, dimmed under bright
// giantshine (a full giant overhead is like a bright moonlit night), fully in
// the Wink and in space.
export function starVisibility(day, air, giantSky, eclipse, under) {
  if (under) return 0;
  const sky = clamp(day, 0, 1) * (1 - clamp(eclipse, 0, 1));
  return clamp((1 - sky) * (1 - 0.6 * clamp(giantSky, 0, 1) * (1 - eclipse)), 0, 1) * clamp(air, 0, 1) + (1 - clamp(air, 0, 1));
}
// the stars turn with the moon: once a sidereal rotation (the orbit), not once a solar day
export { fract };
