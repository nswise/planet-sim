// LOOK (slice 4, LOOK.md): the maths of the light, the air and the camera.
// Pure: no browser, no three.js (tests/look.test.mjs). look.js applies it to the
// scene each frame; materials.js and lookpost.js hold the same formulas in GLSL
// (the constants below are written into the shaders, so the two cannot drift).
//
//   - the sun through the air: its colour and strength from how much air it
//     shines through (Kasten & Young's air mass, per-channel extinction of a
//     thinner air than Earth's);
//   - Ithrax's light: sunlight thrown back by the giant, by its phase (a Lambert
//     sphere), in the giant's own bruised ochre-grey;
//   - the sky's light on the ground: a hemisphere light whose sky colour is the
//     sky's own and whose ground colour is light bounced off the ground;
//   - the eye: how bright the picture should be for the light here, and how fast
//     the eye gets there (fast into brightness, slow into darkness);
//   - the air: scale heights for Talveno's gravity, optical depth along a slanted
//     path, the haze and the low fog layer;
//   - the camera's tone curve (ACES filmic, Hill's fit, with part of the old
//     linear toe kept), the bloom's soft threshold and the highlight soft clip;
//   - the grade: a look per situation (Watched day, Watched night, the Far Side,
//     the Wink, a dungeon, the Heard near, thick Gloam), weighed and blended;
//   - firelight: a black body's colour by temperature, and warming a light to it;
//   - the presets: which switches each graphics preset turns on.

import { LOOK_QUALITY } from './ui/settings.js';

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
export const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---------------------------------------------------------------- the sun
// Optical depth of the air straight up at sea level, per channel (Rayleigh
// scattering falls as 1/lambda^4, so blue is lost most). Earth's clear air is
// about 0.10 / 0.17 / 0.33 at 680 / 550 / 440 nm (with a little aerosol);
// Talveno's air is thinner (GAME.md: thin air, g 7.8): THIN of that.
export const AIR = { tau: [0.10, 0.17, 0.33], THIN: 0.72, SUN_I: 3.0 };

// Kasten & Young (1989) relative air mass for a sun at sine-of-elevation s
// (1 overhead, about 38 at the horizon); below the horizon it is held at the
// horizon's value (the sun's light is cut by the disc term in sunLight).
export function airMass(s) {
  const h = Math.asin(clamp(s, -1, 1)) * 180 / Math.PI;
  const hc = Math.max(h, 0);
  return 1 / (Math.sin(hc * Math.PI / 180) + 0.50572 * Math.pow(hc + 6.07995, -1.6364));
}

// The sun's light here: out.r/g/b its colour (brightest channel 1), out.i its
// strength (AIR.SUN_I overhead in clear air). air: 1 at the ground, 0 above the
// air (in space the sun is white and full). The disc term fades the light as the
// sun's disc goes under the horizon (its half-width is 0.27 deg; refraction and
// the hills give it a little more).
export function sunLight(s, air = 1, out = { r: 1, g: 1, b: 1, i: AIR.SUN_I }) {
  const m = airMass(s), k = AIR.THIN * clamp(air, 0, 1);
  const r = Math.exp(-AIR.tau[0] * k * m), g = Math.exp(-AIR.tau[1] * k * m), b = Math.exp(-AIR.tau[2] * k * m);
  const r0 = Math.exp(-AIR.tau[0] * k), g0 = Math.exp(-AIR.tau[1] * k), b0 = Math.exp(-AIR.tau[2] * k);
  const mx = Math.max(r, g, b, 1e-6);
  out.r = r / mx; out.g = g / mx; out.b = b / mx;
  const disc = air < 1e-3 ? 1 : smoothstep(-0.02, 0.03, s);
  out.i = AIR.SUN_I * (lum(r, g, b) / lum(r0, g0, b0)) * disc;
  return out;
}

// ---------------------------------------------------------------- Ithrax's light
// A full giant gives about 1,350 lux at the moon (sun 3.0 = about 100,000 lux),
// so 0.0405. Its colour: sunlight off bruised charcoal, deep ochre and abyssal
// indigo bands (LORE.md 2), a warm, slightly lilac grey.
export const GIANT = { FULL: 3.0 * 1350 / 100000, colour: [0.86, 0.78, 0.76] };
// Brightness of a Lambert sphere seen at phase angle a (0 = full, pi = new),
// as a share of full: (sin a + (pi - a) cos a) / pi.
export function lambertPhase(a) {
  const x = clamp(a, 0, Math.PI);
  return Math.max(0, (Math.sin(x) + (Math.PI - x) * Math.cos(x)) / Math.PI);
}
// sunX: the sun's direction along the giant's (cos of the angle between them,
// main.js sunDir.x); the giant is full when the sun is behind the moon (sunX = -1).
export const giantPhaseAngle = (sunX) => Math.acos(clamp(-sunX, -1, 1));
// Giantshine's strength on the ground: giantVis 0..1 (the giant above the
// horizon), air 0..1 as for the sun (the giant's light through our air);
// highUp: in space the whole of it.
export function giantShine(sunX, giantVis, air = 1, highUp = false) {
  const p = lambertPhase(giantPhaseAngle(sunX));
  return highUp ? GIANT.FULL * p : GIANT.FULL * p * clamp(giantVis, 0, 1) * clamp(air, 0, 1);
}

// ---------------------------------------------------------------- the sky's light
// The hemisphere light: skyOut gets the sky's colour (zenith and horizon mixed as
// a surface facing up sees them), with luminance 1 (the light's intensity
// carries the brightness); groundOut gets the colour of light bounced off the
// ground, relative to the sky's: albedo (linear rgb, ~0.15 for soil and grass)
// times the light falling on the ground (direct + sky) over the sky's own light,
// in the colour of the light that does most of the falling. Kept within
// [0.03, 0.45] of the sky so undersides never glow nor go black.
export function hemiColours(zenith, horizon, albedo, direct, skyIllum, lightCol, skyOut, groundOut) {
  let r = zenith[0] * 0.62 + horizon[0] * 0.38, g = zenith[1] * 0.62 + horizon[1] * 0.38, b = zenith[2] * 0.62 + horizon[2] * 0.38;
  const L = lum(r, g, b);
  if (L < 1e-6) { r = 0.5; g = 0.6; b = 0.9; } else { r /= L; g /= L; b /= L; }
  // a sky colour that is too saturated (deep dusk) would tint everything: pull halfway to grey
  const sat = 0.75;
  skyOut[0] = lerp(1, r, sat); skyOut[1] = lerp(1, g, sat); skyOut[2] = lerp(1, b, sat);
  const sL = lum(skyOut[0], skyOut[1], skyOut[2]);
  skyOut[0] /= sL; skyOut[1] /= sL; skyOut[2] /= sL;
  const aL = Math.max(lum(albedo[0], albedo[1], albedo[2]), 1e-4);
  const bounce = clamp(aL * (1 + Math.max(direct, 0) / Math.max(skyIllum, 1e-4)), 0.03, 0.45);
  const lc = [lightCol[0], lightCol[1], lightCol[2]], lL = Math.max(lum(lc[0], lc[1], lc[2]), 1e-4);
  for (let i = 0; i < 3; i++) groundOut[i] = (albedo[i] / aL) * (lc[i] / lL) * bounce;
  const gL = lum(groundOut[0], groundOut[1], groundOut[2]);
  if (gL > 0.45) for (let i = 0; i < 3; i++) groundOut[i] *= 0.45 / gL;
  return groundOut;
}

// ---------------------------------------------------------------- the eye
// How bright the picture is made for the light here (illum: the light falling on
// the ground, in the units of the lights; DAY = a sunny day). The eye adapts up
// to 14 times where the giant is in the sky (bright Watched nights, LORE.md 2),
// only 3 times on the Far Side, whose nights stay black, and only DUNGEON times
// deep in a dungeon, so torches and the Keystones' rune light rule there.
export const EYE = { DAY: 2.5, POW: 0.75, MAX_GIANT: 14, MAX_FAR: 3, DUNGEON: 2.2,
  DARK_RATE: 0.45, LIGHT_RATE: 1.6 };   // per second, in stops (log2): into darkness slowly, into light fast
export function exposureTarget(illum, giantVis, dungeon = 0) {
  const cap = lerp(EYE.MAX_FAR + (EYE.MAX_GIANT - EYE.MAX_FAR) * clamp(giantVis, 0, 1), EYE.DUNGEON, clamp(dungeon, 0, 1));
  return clamp(Math.pow(EYE.DAY / (Math.max(illum, 0) + 1e-4), EYE.POW), 1, Math.max(1, cap));
}
// One step of the eye's adaptation (cur 0 = not started: jump to the target).
// In stops, so going from 1x to 2x takes as long as from 7x to 14x.
export function adaptExposure(cur, target, dt) {
  if (!(cur > 0)) return target;
  const a = Math.log2(cur), b = Math.log2(Math.max(target, 1e-6));
  const rate = b > a ? EYE.DARK_RATE : EYE.LIGHT_RATE;
  return Math.pow(2, a + (b - a) * (1 - Math.exp(-rate * Math.max(dt, 0))));
}

// ---------------------------------------------------------------- the air
// The scale height of an isothermal air is kT / (m g): with Talveno's 7.8 m/s^2
// (Earth 9.81) the air thins more slowly with height. Clear air (Rayleigh) and
// the low dust and moisture layer (Mie).
export const G_TALVENO = 7.8;
export const H_RAYLEIGH = Math.round(8000 * 9.81 / G_TALVENO);   // 10062 m
export const H_MIE = Math.round(1200 * 9.81 / G_TALVENO);        // 1509 m
// Haze per metre of sea-level air (main.js HAZE): thin air, so far hills turn
// blue-violet only from about 20 km; near ground stays crisp.
export const HAZE = 2.2e-5;
// Rayleigh extinction per channel (relative), shifted a little to violet: far
// ranges turn blue-violet, not grey (the in-scattered colour is RAYLEIGH_COL).
export const RAYLEIGH_EXT = [0.20, 0.33, 0.62];
export const RAYLEIGH_COL = [0.38, 0.46, 0.86];   // the colour far air takes in daylight (linear, before the sun's tint)
// Optical depth (in sea-level metres) along a straight path of length d from
// height h0 to height h1 through air whose density falls as exp(-h / H): the same
// as materials.js apDepth (the path's height is taken as changing linearly).
export function opticalDepth(d, h0, h1, H) {
  const e0 = Math.exp(-h0 / H), e1 = Math.exp(-h1 / H), dh = h1 - h0;
  return Math.abs(dh) < 20 ? d * 0.5 * (e0 + e1) : d * (e0 - e1) * H / dh;
}
// Density of the low fog (relative to the haze) at height h above sea level: a
// layer that lies in the lowlands and valleys, thick at dawn, at night and in
// wet air, gone in the dry midday. Used for the fog uniform (apE.w).
export function lowFog(dayF, duskF, wet = 0) {
  return clamp(0.25 + 0.9 * (1 - dayF) + 1.2 * duskF + 1.4 * wet, 0, 3);
}

// ---------------------------------------------------------------- the tone curve
// ACES filmic, Hill's fit of the RRT and ODT (as three.js's ACESFilmicToneMapping),
// for a grey input. TONE_GAIN sets middle grey (0.18) to about 0.17 on screen, as
// the old curve did, so the picture's overall brightness stays where it was;
// TOE_KEEP of the old, linear toe is kept, so shade under trees keeps its detail
// on an ordinary monitor (pure ACES crushes it three times darker).
export const TONE_GAIN = 0.84 / 0.6;
export const TONE_MIX = 0.7;     // share of ACES; the rest is the old curve
export function rrtOdt(v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
export function acesGrey(x) { return clamp(rrtOdt(Math.max(x, 0) * TONE_GAIN), 0, 1); }
// the curve the game had before (materials.js apGrade, slices 1-3)
export function oldCurve(x) {
  const c = Math.pow(Math.max(x, 0), 1.04), k = Math.max(c - 0.78, 0);
  return Math.min(1, Math.min(c, 0.78) + k / (1 + k * 1.45));
}
export function tone(x) { return lerp(oldCurve(x), acesGrey(x), TONE_MIX); }

// Bloom's soft threshold (as in most engines): how much of a pixel of luminance
// l goes into the bloom, 0 well below thr, a smooth knee of half-width knee, all
// of what is above thr beyond it. Returns the share of the pixel (0..1).
export function bloomShare(l, thr, knee) {
  const k = Math.max(knee, 1e-5);
  let soft = clamp(l - thr + k, 0, 2 * k);
  soft = soft * soft / (4 * k + 1e-5);
  return Math.max(soft, l - thr) / Math.max(l, 1e-5);
}
// Brighter than white (spells and embers in the float target) rolled smoothly
// into the top of the screen's range: unchanged below k, never above 1, and
// smooth (slope 1) where it starts.
export function softClip(x, k = 0.8) {
  return x <= k ? x : k + (1 - k) * (1 - Math.exp(-(x - k) / (1 - k)));
}

// ---------------------------------------------------------------- the grade
// A grade is 16 numbers (a Float32Array so it goes to the shader as it is):
//   0-2 lift (added to the shadows), 3-5 gamma, 6-8 gain (times the highlights),
//   9 saturation, 10 contrast (around middle grey), 11 vignette, 12 grain,
//   13 bloom strength, 14 bloom threshold, 15 spare.
// All on the screen's colour (after the tone curve), subtle: one look per
// situation, blended by how much each situation holds now.
export const GRADE_N = 16;
const G = (lift, gamma, gain, sat, con, vig, grain, bloom, thr) => Float32Array.from([...lift, ...gamma, ...gain, sat, con, vig, grain, bloom, thr, 0]);
export const GRADES = {
  // the Watched day: clean, a touch of contrast, warm light against cool shade
  day:     G([0, 0, 0.004], [1, 1, 1], [1.01, 1, 0.98], 1.04, 1.05, 0.16, 0.016, 0.10, 0.92),
  // a bright Watched night under the giant: cool, a little desaturated, lilac shadows
  night:   G([-0.002, 0.001, 0.012], [0.98, 1, 1.04], [0.93, 0.97, 1.05], 0.80, 1.06, 0.26, 0.026, 0.16, 0.86),
  // a Far Side night: black, nearly colourless, close corners
  far:     G([0, 0, 0.006], [0.96, 0.98, 1.02], [0.86, 0.9, 1.0], 0.55, 1.12, 0.38, 0.034, 0.20, 0.80),
  // the Wink: blood light, crushed blue, deep corners
  eclipse: G([0.012, -0.004, -0.006], [1.04, 0.96, 0.94], [1.12, 0.86, 0.80], 1.05, 1.12, 0.36, 0.030, 0.22, 0.80),
  // a dungeon: warm torchlight, cold stone in the shade, heavy corners
  dungeon: G([-0.004, -0.002, 0.008], [1.02, 1, 0.97], [1.06, 0.98, 0.88], 0.85, 1.14, 0.42, 0.030, 0.24, 0.78),
  // the Heard near: drained, violet in the dark, the eye closing in
  heard:   G([0.008, -0.004, 0.014], [1, 0.95, 1.03], [0.98, 0.9, 1.04], 0.62, 1.10, 0.50, 0.045, 0.18, 0.82),
  // thick Gloam: violet shadows, the glow of it
  gloam:   G([0.006, 0, 0.012], [1, 0.98, 1.03], [1, 0.96, 1.06], 0.95, 1.04, 0.24, 0.025, 0.22, 0.82),
};
export const GRADE_KEYS = Object.keys(GRADES);
// the most of the picture the overlays (Wink, dungeon, Heard, Gloam) may take
export const OVERLAY_MAX = { eclipse: 0.9, dungeon: 0.85, heard: 0.7, gloam: 0.5 };

// How much each look holds now. s: { day, giantVis, eclipse, dungeon, heard, gloam }
// (all 0..1): day and night share what the overlays leave; a night is the
// Watched night where the giant is up, the Far Side's where it is not.
// out: an object keyed like GRADES; the weights add up to 1.
export function gradeWeights(s, out = {}) {
  const ov = {
    eclipse: clamp(s.eclipse || 0, 0, 1) * OVERLAY_MAX.eclipse,
    dungeon: clamp(s.dungeon || 0, 0, 1) * OVERLAY_MAX.dungeon,
    heard: clamp(s.heard || 0, 0, 1) * OVERLAY_MAX.heard,
    gloam: clamp(s.gloam || 0, 0, 1) * OVERLAY_MAX.gloam,
  };
  let o = ov.eclipse + ov.dungeon + ov.heard + ov.gloam;
  if (o > 0.95) { const k = 0.95 / o; for (const key in ov) ov[key] *= k; o = 0.95; }
  const base = 1 - o, day = clamp(s.day || 0, 0, 1), gv = clamp(s.giantVis || 0, 0, 1);
  out.day = base * day;
  out.night = base * (1 - day) * gv;
  out.far = base * (1 - day) * (1 - gv);
  out.eclipse = ov.eclipse; out.dungeon = ov.dungeon; out.heard = ov.heard; out.gloam = ov.gloam;
  return out;
}
// The grade for these weights (a weighted sum of the looks).
export function blendGrade(w, out = new Float32Array(GRADE_N)) {
  out.fill(0);
  for (const k of GRADE_KEYS) {
    const wk = w[k] || 0;
    if (wk <= 0) continue;
    const g = GRADES[k];
    for (let i = 0; i < GRADE_N; i++) out[i] += g[i] * wk;
  }
  return out;
}
// A Keystone's Voice (keystonemath.js KEYSTONE_THEMES rune colour) tints the
// gain towards its colour, by k (0..1): rgb is linear 0..1.
export function tintGrade(grade, rgb, k) {
  if (!(k > 0) || !rgb) return grade;
  const L = Math.max(lum(rgb[0], rgb[1], rgb[2]), 1e-4);
  for (let i = 0; i < 3; i++) grade[6 + i] *= lerp(1, clamp(rgb[i] / L, 0.5, 1.6), clamp(k, 0, 1));
  return grade;
}
// The grade on screen eases towards the wanted one (rate: per second; about 1.5 s to settle).
export function approachGrade(cur, target, dt, rate = 1.5) {
  const a = 1 - Math.exp(-rate * Math.max(dt, 0));
  for (let i = 0; i < GRADE_N; i++) cur[i] += (target[i] - cur[i]) * a;
  return cur;
}

// ---------------------------------------------------------------- firelight
// The colour of a black body at K kelvin as screen sRGB 0..1 (Tanner Helland's
// fit of the CIE data, good to a few per cent from 1000 K to 40000 K), and as
// linear rgb (what three.js lights take).
export function blackbodySRGB(K, out = [0, 0, 0]) {
  const t = clamp(K, 1000, 40000) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  out[0] = clamp(r, 0, 255) / 255; out[1] = clamp(g, 0, 255) / 255; out[2] = clamp(b, 0, 255) / 255;
  return out;
}
export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function blackbodyLinear(K, out = [0, 0, 0]) {
  blackbodySRGB(K, out);
  for (let i = 0; i < 3; i++) out[i] = srgbToLinear(out[i]);
  return out;
}
// Wood fire burns at about 1,100-1,300 C, but the light we see from a hearth or
// a lantern is that of its glowing gases and embers: a black body near 1,850 K.
export const FIRE_K = 1850;
const FIRE_LIN = blackbodyLinear(FIRE_K);
// Is this light colour (linear rgb) a flame's? (orange: red over blue, green between)
export const isWarm = (r, g, b) => r > 0.2 && r >= g && g >= b * 0.9 && r > b * 1.6;
// Pull a light's colour (linear, in place) towards firelight by k, keeping its luminance.
export function warmTowardsFire(c, k) {
  const L = Math.max(lum(c[0], c[1], c[2]), 1e-5), F = lum(FIRE_LIN[0], FIRE_LIN[1], FIRE_LIN[2]);
  for (let i = 0; i < 3; i++) c[i] = lerp(c[i], FIRE_LIN[i] * L / F, clamp(k, 0, 1));
  return c;
}

// ---------------------------------------------------------------- the presets
// The switches for a graphics preset (settings.js LOOK_QUALITY), with the page's
// #look= overrides for play-tests: #look=off (no post at all), low / medium / high
// (that preset's look whatever the settings say), noao, nobloom, nograin, novig.
export function lookSwitches(quality, hash = '') {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const words = (params.get('look') || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  let q = LOOK_QUALITY[quality] ? quality : 'high';
  for (const w of words) if (LOOK_QUALITY[w]) q = w;
  const s = { quality: q, ...LOOK_QUALITY[q] };
  if (words.includes('off')) { s.post = false; s.hdr = false; s.bloom = 0; s.ao = false; s.grain = false; s.vignette = false; }
  if (words.includes('noao')) s.ao = false;
  if (words.includes('nobloom')) s.bloom = 0;
  if (words.includes('nograin')) s.grain = false;
  if (words.includes('novig')) s.vignette = false;
  if (!s.post) { s.hdr = false; s.bloom = 0; s.ao = false; s.grain = false; s.vignette = false; }
  return s;
}

// ---------------------------------------------------------------- the ground's micro-relief
// A tiling noise picture (size x size, RGBA bytes) for the ground's fine detail
// (ground.js, LOOK): r, g the slope of the bumps (0.5 = flat) in x and y, b a
// roughness variation (0.5 = none), a the height. Four octaves of value noise on
// a lattice that wraps, so the picture tiles with no seam.
export function detailNoise(size = 128, seed = 7) {
  const hash = (x, y, o) => {
    let h = (x * 374761393 + y * 668265263 + o * 2147483647 + seed * 144665) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const vnoise = (x, y, per, o) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const m = (v) => ((v % per) + per) % per;
    const a = hash(m(xi), m(yi), o), b = hash(m(xi + 1), m(yi), o), c = hash(m(xi), m(yi + 1), o), d = hash(m(xi + 1), m(yi + 1), o);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const H = new Float32Array(size * size), Rv = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let h = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < 4; o++) {
      const per = 8 << o, f = per / size;
      h += vnoise(x * f, y * f, per, o) * amp; tot += amp; amp *= 0.5;
    }
    H[y * size + x] = h / tot;
    Rv[y * size + x] = vnoise(x * 6 / size, y * 6 / size, 6, 9);
  }
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * size * 0.025, dy = (at(x, y + 1) - at(x, y - 1)) * size * 0.025;
    const i = (y * size + x) * 4;
    out[i] = Math.round(clamp(0.5 + dx, 0, 1) * 255);
    out[i + 1] = Math.round(clamp(0.5 + dy, 0, 1) * 255);
    out[i + 2] = Math.round(clamp(Rv[y * size + x], 0, 1) * 255);
    out[i + 3] = Math.round(clamp(H[y * size + x], 0, 1) * 255);
  }
  return out;
}
