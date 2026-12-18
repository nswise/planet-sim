// HEARD: how much the Choir has heard you. One meter, saved per planet, that
// both kinds of magic feed (BODY.md "Heard"):
//   - the Cant of the Nail: every spoken Verse adds its compiled Audibility
//     (cant.js compileVerse audibilityDelta; cantfx.js through gloamFx.heard);
//   - the Gloam rites: every unit of Gloam drawn from the well (gloam.js
//     GloamWell.draw: the Earth Rite, key 5) adds one.
// gloamFx.heard and GloamWell.attention are aliases of this meter, so older
// code that reads or writes them keeps working.
//
// It fades back towards a floor over real hours (a half-life of 6 h in the open,
// 3 h under a roof or in a cave, 1.5 h beside a warded hearth: a fire pit or
// hearth within 6 m, or the Hearth-Ward idiom), and is lifted by the Wink: under
// the blood-eclipse, out under the open sky, the Choir's attention rises at once
// (a transient that eases in over ~10 min and out over ~30 min after the Wink)
// and some of it stays. The Watched Hemisphere doubles it (CANT.md: the Watched
// side is 2.0x Audibility); on the Far Side Ithrax cannot see you (0.15x).
// The transient is never decayed away: the total is the kept value plus what the
// Wink adds now.
//
// Stages are cant.js choirStage() everywhere: Unheard < 10 <= A Murmur < 90 <=
// The Hum < 300 <= Heard < 900 <= The Eye Turns. stageEffects() says how strong
// each small effect is at a stage (whispers, compass drift, vignette, the Eye's
// gaze, horror spawns, restless sleep, the Eye Turns' drain); heard effects are
// applied by body.js and gloamfx.js through small hooks.
//
// Pure: no browser, no three.js (tests/heard.test.mjs).

import { choirStage } from './cant.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const HEARD_VERSION = 1;

export const HEARD = {
  FLOOR: 0,                 // what it fades back to
  HALF_LIFE_H: 6,           // in the open (real hours)
  HALF_LIFE_SHELTER_H: 3,   // under a roof, in a cave
  HALF_LIFE_HEARTH_H: 1.5,  // beside a warded hearth
  WINK_ADD: 120,            // the Wink's transient at full exposure, before the hemisphere factor
  WINK_KEEP_PER_H: 20,      // what stays per hour of full exposure, before the hemisphere factor
  WATCHED_MUL: 2.0,         // CANT.md: Watched Hemisphere, 2.0x Audibility
  FAR_MUL: 0.15,            // CANT.md: the Far Side, 0.15x
  RISE_S: 600,              // the transient eases in over ~10 min
  FALL_S: 1800,             // and out over ~30 min after the Wink
  MAX: 5000,                // a sanity cap
};

// How exposed to the Wink you are (0..1 before the hemisphere factor):
// eclRed: main.js's blood-eclipse redness here (0 on the Far Side and in space);
// surge: gloam.js winkSurge (lingers ~1 h); open: 1 - shelter; gaze: giantlook
// eyeGaze (how squarely the Eye faces the moon; it counts half).
export function winkExposure({ eclRed = 0, surge = 0, open = 1, gaze = 1 } = {}) {
  const w = Math.max(clamp(eclRed, 0, 1), 0.6 * clamp(surge, 0, 1));
  return w * clamp(open, 0, 1) * (0.5 + 0.5 * clamp(gaze, 0, 1));
}
// The hemisphere factor from the Watched share (0 Far Side .. 1 Watched).
export const hemisphereMul = (watched) => HEARD.FAR_MUL + (HEARD.WATCHED_MUL - HEARD.FAR_MUL) * clamp(watched, 0, 1);
// 0..1 Watched share from local up's x (as cantfx.js buildEnv does).
export const watchedShare = (ux) => clamp((ux + 0.15) / 0.3, 0, 1);
// The half-life (hours) where you are. env: { shelter 0..1, hearth bool }
export function halfLifeH(env = {}) {
  if (env.hearth) return HEARD.HALF_LIFE_HEARTH_H;
  return (env.shelter || 0) > 0.5 ? HEARD.HALF_LIFE_SHELTER_H : HEARD.HALF_LIFE_H;
}

export class HeardMeter {
  constructor() {
    this.value = 0;        // what the Choir keeps (saved)
    this.wink = 0;         // what the Wink adds now (transient, not saved)
    this.fp = null;
    this.dirty = false;
    this.bySource = { cant: 0, rite: 0, wink: 0 };   // this session, for the HUD and tests
  }
  get total() { return this.value + this.wink; }
  set total(v) { this.value = clamp((+v || 0) - this.wink, 0, HEARD.MAX); this.dirty = true; }
  // Add heard from a source ('cant', 'rite', 'wink' or anything else).
  add(amount, source = 'cant') {
    const a = +amount;
    if (!(a > 0)) return 0;
    this.value = Math.min(HEARD.MAX, this.value + a);
    this.bySource[source] = (this.bySource[source] || 0) + a;
    this.dirty = true;
    return a;
  }
  // Step by dtReal seconds. env: { shelter, hearth, exposure (winkExposure), watched }
  step(dtReal, env = {}) {
    const dt = Math.max(0, +dtReal || 0);
    if (!dt) return this.total;
    const hemi = hemisphereMul(env.watched === undefined ? 1 : env.watched);
    const ex = clamp(env.exposure || 0, 0, 1) * hemi;
    // the Wink's transient eases towards its target
    const target = HEARD.WINK_ADD * ex;
    const tau = target > this.wink ? HEARD.RISE_S : HEARD.FALL_S;
    this.wink += (target - this.wink) * (1 - Math.exp(-dt / tau));
    if (this.wink < 1e-3) this.wink = 0;
    // some of it stays
    if (ex > 0) this.add(HEARD.WINK_KEEP_PER_H * ex * dt / 3600, 'wink');
    // the kept value fades towards the floor
    if (this.value > HEARD.FLOOR) {
      const k = Math.exp(-Math.LN2 * dt / (halfLifeH(env) * 3600));
      const before = this.value;
      this.value = HEARD.FLOOR + (this.value - HEARD.FLOOR) * k;
      if (Math.abs(before - this.value) > 1e-6) this.dirty = true;
    }
    return this.total;
  }
  stage() { return choirStage(this.total); }

  // ---- saving, per planet ----
  static key(fp) { return 'planet-sim-heard-' + fp; }
  static legacyKey(fp) { return 'planet-sim-gloam-' + fp; }   // gloam.js GloamWell's old { attention }
  load(fp, store = globalThis.localStorage) {
    this.fp = fp; this.value = 0; this.wink = 0; this.dirty = false;
    if (!store || !fp) return this;
    try {
      const s = store.getItem(HeardMeter.key(fp));
      if (s) { this.value = clamp(+JSON.parse(s).value || 0, 0, HEARD.MAX); return this; }
      // migrate the Gloam well's saved attention (the old, separate counter)
      const old = store.getItem(HeardMeter.legacyKey(fp));
      if (old) {
        this.value = clamp(+JSON.parse(old).attention || 0, 0, HEARD.MAX);
        this.migrated = true;
        this.save(store);
      }
    } catch (e) { /* none saved */ }
    return this;
  }
  save(store = globalThis.localStorage) {
    if (!this.fp || !store) return false;
    try {
      store.setItem(HeardMeter.key(this.fp), JSON.stringify({ v: HEARD_VERSION, value: +this.value.toFixed(3) }));
      // the old key keeps a copy, so an older build still reads something sensible
      store.setItem(HeardMeter.legacyKey(this.fp), JSON.stringify({ attention: +this.value.toFixed(3) }));
      this.dirty = false;
      return true;
    } catch (e) { return false; }
  }
}

// The one meter the running world shares (gloamfx.js, cantfx.js via gloamFx.heard, body.js).
export const heardMeter = new HeardMeter();

// Lower-case words for a heard amount (gloam.js attentionWord), from choirStage.
const WORDS = { unheard: 'unheard', murmur: 'a murmur', hum: 'the hum', heard: 'heard', eye_turns: 'the Eye turns' };
export const heardWord = (h) => WORDS[choirStage(h).id];

// 0..1 for creaturemath.js desiredPopulation's `heard` (its thresholds: > 0.25
// horrors may come, > 0.45 Mi-Go, > 0.6 two Stalkers, > 0.65 the worst). Below
// Heard the Choir sends nothing; Heard brings Stalkers and Mi-Go; the Eye Turns all.
export function heardNorm(h) {
  const st = choirStage(h);
  if (st.tier <= 0) return 0;
  if (st.tier === 1) return 0.05 + 0.07 * clamp((h - 10) / 80, 0, 1);
  if (st.tier === 2) return 0.12 + 0.1 * clamp((h - 90) / 210, 0, 1);
  if (st.tier === 3) return 0.5 + 0.1 * clamp((h - 300) / 600, 0, 1);
  return Math.min(0.85, 0.7 + 0.15 * clamp((h - 900) / 900, 0, 1));
}

// How strong each heard effect is at a stage (tier 0..4). Kept subtle at first.
//   whisper: seconds between whispers [min, max] (0 = none), whisperGain
//   drift: extra compass drift towards the Eye (gloam.js compassDrift pool, 0..1)
//   vignette: darker screen edge with a faint violet fringe (gloamfx screen, 0..1)
//   gaze: how far the Eye turns to track you (giantlook setGazeBias, 0..1)
//   restMul: how much rest restores (restless sleep)
//   drainWarmth, drainHealth: points per hour while it lasts (Survival only)
export const STAGE_EFFECTS = [
  { whisper: null,      whisperGain: 0,     drift: 0,    vignette: 0,    gaze: 0,    restMul: 1,    drainWarmth: 0, drainHealth: 0 },
  { whisper: [45, 90],  whisperGain: 0.010, drift: 0.2,  vignette: 0,    gaze: 0,    restMul: 1,    drainWarmth: 0, drainHealth: 0 },
  { whisper: [25, 55],  whisperGain: 0.016, drift: 0.35, vignette: 0.28, gaze: 0,    restMul: 0.55, drainWarmth: 0, drainHealth: 0 },
  { whisper: [14, 32],  whisperGain: 0.022, drift: 0.55, vignette: 0.42, gaze: 0.6,  restMul: 0.35, drainWarmth: 0, drainHealth: 0 },
  { whisper: [7, 16],   whisperGain: 0.030, drift: 0.8,  vignette: 0.7,  gaze: 0.92, restMul: 0.15, drainWarmth: 8, drainHealth: 4 },
];
export const stageEffects = (h) => STAGE_EFFECTS[choirStage(h).tier];
