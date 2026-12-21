// FRONT END: the player's settings (pure, tested in node: tests/frontend.test.mjs).
// One versioned record in localStorage ('talveno-settings-v1'), loaded
// defensively: a missing, old or broken record gives the defaults, and every
// value is clamped to its range, so a bad save can never break the game.
//
// Graphics quality is a preset that maps to switches the engine already has
// (main.js, lightpool.js, shadowcache.js): the pixel ratio cap, the sun's
// shadow map size and how many point lights the light pool may use. "High" is
// exactly the engine's own defaults (pixel ratio up to 1.5, 2048 px shadows,
// 4 pooled lights); medium and low trade sharpness for speed. There is no
// plant-density switch in the engine yet (plants.js has fixed distances), so
// the presets leave plants alone.

export const SETTINGS_KEY = 'talveno-settings-v1';
export const SETTINGS_VERSION = 1;

export const QUALITY = {
  low:    { label: 'Low',    pixelRatioCap: 0.75, shadowMap: 1024, lights: 2 },
  medium: { label: 'Medium', pixelRatioCap: 1.0,  shadowMap: 2048, lights: 3 },
  high:   { label: 'High',   pixelRatioCap: 1.5,  shadowMap: 2048, lights: 4 },
};

// HUD parts the player can hide one by one (H still hides everything)
export const HUD_PARTS = {
  compass: 'Compass bar',
  meters: 'Body meters',
  held: 'Held weapon and Verse',
  minimap: 'Minimap',
  tracker: 'First-hour tracker',
  toasts: 'Messages',
};

export const LANGS = { en: 'English', fr: 'Français' };

// ranges: [min, max, step]
export const RANGES = {
  fov: [50, 90, 1],            // vertical field of view in degrees (65 = the engine's own; about 98 deg across at 16:9)
  sens: [0.25, 3, 0.05],       // times the engine's 0.0022 rad per pixel of mouse travel
  textScale: [0.85, 1.4, 0.05],
  vol: [0, 1, 0.05],
};

export function defaultSettings() {
  return {
    v: SETTINGS_VERSION,
    quality: 'high',
    fov: 65,
    sens: 1,
    invertY: false,
    vol: { master: 0.8, music: 0.6, effects: 0.9, ambience: 0.8 },
    textScale: 1,
    hud: { compass: true, meters: true, held: true, minimap: true, tracker: true, toasts: true },
    lang: 'en',
  };
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (v, d, [a, b]) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);

// Any object (or nothing) -> a complete, valid settings record.
export function sanitizeSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const s = d;
  if (typeof raw.quality === 'string' && QUALITY[raw.quality]) s.quality = raw.quality;
  s.fov = Math.round(num(raw.fov, d.fov, RANGES.fov));
  s.sens = num(raw.sens, d.sens, RANGES.sens);
  s.invertY = raw.invertY === true;
  s.textScale = num(raw.textScale, d.textScale, RANGES.textScale);
  if (raw.vol && typeof raw.vol === 'object') for (const k of Object.keys(d.vol)) s.vol[k] = num(raw.vol[k], d.vol[k], RANGES.vol);
  if (raw.hud && typeof raw.hud === 'object') for (const k of Object.keys(d.hud)) if (typeof raw.hud[k] === 'boolean') s.hud[k] = raw.hud[k];
  if (typeof raw.lang === 'string' && LANGS[raw.lang]) s.lang = raw.lang;
  return s;
}

export function loadSettings(storage) {
  try {
    const txt = storage && storage.getItem(SETTINGS_KEY);
    return sanitizeSettings(txt ? JSON.parse(txt) : null);
  } catch { return defaultSettings(); }
}

export function saveSettings(storage, s) {
  try { if (storage) storage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(s))); return true; } catch { return false; }
}

// The engine switches for a preset on this screen.
export function qualitySwitches(quality, devicePixelRatio = 1) {
  const q = QUALITY[quality] || QUALITY.high;
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return { pixelRatio: Math.min(dpr, q.pixelRatioCap), shadowMap: q.shadowMap, lights: q.lights };
}

// Mouse look factors for main.js (yaw x, pitch y), from sensitivity and invert Y.
export function lookFactors(s) {
  const k = s && typeof s.sens === 'number' ? s.sens : 1;
  return { x: k, y: k * (s && s.invertY ? -1 : 1) };
}

// Round a slider value to its step (so saved values stay tidy).
export function stepValue(v, [a, b, st]) {
  const r = Math.round((clamp(+v || 0, a, b) - a) / st) * st + a;
  return +r.toFixed(4);
}

// LOOK (slice 4, LOOK.md): what each graphics preset does to the picture. The
// engine's own switches above stay as they were; these are read by look.js
// (lookmath.js lookSwitches) each time the preset changes.
//   post:   the post-processing chain (renderpipe.js + lookpost.js); off = the
//           picture is copied straight to the screen (tone mapping only, in the
//           materials, as before)
//   hdr:    the scene is drawn into a 16-bit float target, so spells, embers and
//           the sun can be brighter than white and bloom from that
//   bloom:  how many halvings the bloom blur goes down (0 = no bloom)
//   ao:     screen-space ambient occlusion (half resolution, near ground only)
//   grain, vignette: film grain and the darkened corners (graded per situation)
//   detail: the ground's generated micro-relief and the water's wave glints
//   motes:  dust in the air inside dungeons and caves
export const LOOK_QUALITY = {
  low:    { post: false, hdr: false, bloom: 0, ao: false, grain: false, vignette: false, detail: false, motes: false },
  medium: { post: true,  hdr: false, bloom: 4, ao: false, grain: true,  vignette: true,  detail: true,  motes: true },
  high:   { post: true,  hdr: true,  bloom: 6, ao: true,  grain: true,  vignette: true,  detail: true,  motes: true },
};
// end LOOK
