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

export const SETTINGS_KEY = 'talveno-settings-v1';   // the key keeps its name; the record inside carries its version
export const SETTINGS_VERSION = 2;                     // 2 (slice 4, POLISH): access + bindings (a v1 record migrates)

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
  captionScale: [0.8, 1.6, 0.05], // POLISH: the size of the captions
  mouseSmooth: [0, 0.9, 0.05],    // POLISH: 0 = raw mouse, 0.9 = heavily smoothed
};

// POLISH (slice 4): accessibility. Read by any module through
// window.__frontEnd.settings.access or the 'talveno:settings' event
// (detail.access); BODIES and LOOK read reduceMotion.
export const HOLD_MODES = { hold: 'Hold', toggle: 'Toggle' };
export const HOLD_ACTIONS = ['sprint', 'crouch', 'aim'];
export function defaultAccess() {
  return {
    reduceMotion: false,    // less head bob, sway, camera shake and flashes; no panel slides
    highContrast: false,    // solid panels, brighter text, thicker rules
    cbSafe: false,          // colour-blind-safe markers: a shape per kind and a palette that does not lean on red/green
    captions: true,         // spoken lines as subtitles
    soundCaptions: false,   // important sounds as captions ([a wolf howls, close])
    captionScale: 1,
    mouseSmooth: 0,
    sprint: 'hold', crouch: 'hold', aim: 'hold',
  };
}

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
    access: defaultAccess(),   // POLISH
    bindings: {},              // POLISH: only the keys the player moved: { logical code: physical code } (keybinds.js)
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
  // POLISH: a v1 record has neither; it migrates to the defaults (nothing else changes)
  const a = raw.access && typeof raw.access === 'object' ? raw.access : {};
  for (const k of ['reduceMotion', 'highContrast', 'cbSafe', 'captions', 'soundCaptions']) if (typeof a[k] === 'boolean') s.access[k] = a[k];
  s.access.captionScale = num(a.captionScale, s.access.captionScale, RANGES.captionScale);
  s.access.mouseSmooth = num(a.mouseSmooth, s.access.mouseSmooth, RANGES.mouseSmooth);
  for (const k of HOLD_ACTIONS) if (typeof a[k] === 'string' && HOLD_MODES[a[k]]) s.access[k] = a[k];
  if (raw.bindings && typeof raw.bindings === 'object' && !Array.isArray(raw.bindings)) {
    for (const [k, v] of Object.entries(raw.bindings)) if (CODE_RE.test(k) && (v === '' || CODE_RE.test(String(v)))) s.bindings[k] = String(v);
  }
  return s;
}
// a KeyboardEvent.code: letters and digits only (KeyW, Digit1, F3, ShiftLeft, Space ...)
const CODE_RE = /^[A-Za-z][A-Za-z0-9]{1,24}$/;
// Which version a stored record says it is (1 when it says nothing).
export function recordVersion(raw) { return raw && typeof raw === 'object' && Number.isInteger(raw.v) ? raw.v : 1; }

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
