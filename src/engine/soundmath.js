// SOUND (slice 4): the mixer's maths, pure (no WebAudio, no three.js), tested in
// node (tests/sound.test.mjs). sound.js builds the WebAudio graph from these.
//
//   - buses: music, effects, ambience, voices (creatures and people), interface;
//     their levels come from the settings' volumes (ui/settings.js vol);
//   - ducking: the music (and some ambience) dips under combat hits, dialogue
//     and big events; each duck is an attack / hold / release envelope and the
//     deepest one at any moment wins;
//   - distance: inverse-distance loudness from a reference distance, faded to
//     nothing at the sound's own range, and air absorption (far sounds lose
//     their highs);
//   - occlusion: a sound behind terrain or on the other side of a dungeon wall
//     is quieter and muffled (a low-pass), from a cheap ray against the ground
//     height and from whether the ears and the source are inside;
//   - reverb by place: open plain, forest, canyon, interior, natural cave,
//     dungeon halls and Keystone chambers, chosen with hysteresis;
//   - the voice limit: a fixed number of one-shots at once; a new sound steals
//     the least important (then the quietest, then the oldest) or is refused.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth01 = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- buses
export const BUSES = ['music', 'effects', 'ambience', 'voices', 'interface'];

// The settings' volumes -> each bus's level (0..1). The master volume is applied
// after the soundscape's own master (front end), and the music's own level goes
// to music.setVolume (front end), so here music is 1 (only ducked). Voices and the
// interface follow the effects slider until the settings have sliders of their own.
export function busLevels(vol, out = {}) {
  const v = vol || {};
  const n = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, 0, 1) : d);
  const fx = n(v.effects, 0.9);
  out.music = 1;
  out.effects = fx;
  out.ambience = n(v.ambience, 0.8);
  out.voices = n(v.voices, fx);
  out.interface = n(v.interface, fx);
  return out;
}

export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

// ---------------------------------------------------------------- ducking
// One duck: depth (0..1, how far the level falls), attack (s, to full depth),
// hold (s at full depth), release (s, back to nothing, cosine-shaped).
export function duckEnv(t, attack, hold, release) {
  if (t < 0) return 0;
  if (t < attack) return attack > 0 ? t / attack : 1;
  const r = t - attack - hold;
  if (r <= 0) return 1;
  if (r >= release) return 0;
  return 0.5 + 0.5 * Math.cos(Math.PI * r / release);
}

// Ducks in flight for one bus (fixed slots, no allocation). gain(now) is the
// bus level under the deepest duck (1 = untouched).
export class Ducker {
  constructor(slots = 8) {
    this.t0 = new Float64Array(slots); this.depth = new Float32Array(slots);
    this.a = new Float32Array(slots); this.h = new Float32Array(slots); this.r = new Float32Array(slots);
    this.used = new Uint8Array(slots);
    this.held = 0;                         // a held duck (dialogue open): depth while set
  }
  add(now, depth, attack = 0.05, hold = 0.3, release = 0.8) {
    if (!(depth > 0)) return -1;
    let k = -1, weakest = 2, wi = 0;
    for (let i = 0; i < this.used.length; i++) {
      if (!this.used[i] || now > this.t0[i] + this.a[i] + this.h[i] + this.r[i]) { k = i; break; }
      const left = this.depth[i] * duckEnv(now - this.t0[i], this.a[i], this.h[i], this.r[i]);
      if (left < weakest) { weakest = left; wi = i; }
    }
    if (k < 0) k = wi;                     // all busy: replace the one with least left
    this.used[k] = 1; this.t0[k] = now; this.depth[k] = clamp(depth, 0, 1);
    this.a[k] = Math.max(0, attack); this.h[k] = Math.max(0, hold); this.r[k] = Math.max(0.01, release);
    return k;
  }
  setHeld(depth) { this.held = clamp(+depth || 0, 0, 1); }
  depthAt(now) {
    let d = this.held;
    for (let i = 0; i < this.used.length; i++) {
      if (!this.used[i]) continue;
      const t = now - this.t0[i];
      if (t > this.a[i] + this.h[i] + this.r[i]) { this.used[i] = 0; continue; }
      const x = this.depth[i] * duckEnv(t, this.a[i], this.h[i], this.r[i]);
      if (x > d) d = x;
    }
    return d;
  }
  gain(now) { return 1 - this.depthAt(now); }
}

// What ducks what (depth, attack, hold, release), by the event's kind.
export const DUCKS = {
  hit:      { music: [0.22, 0.02, 0.12, 0.5] },
  bigHit:   { music: [0.4, 0.02, 0.3, 1.2], ambience: [0.25, 0.02, 0.2, 1] },
  hurt:     { music: [0.35, 0.02, 0.25, 1.0] },
  event:    { music: [0.55, 0.15, 1.2, 2.0], ambience: [0.3, 0.15, 1.0, 1.5] },
  impact:   { music: [0.6, 0.05, 1.5, 3.0], ambience: [0.5, 0.05, 1.0, 2.5], effects: [0.2, 0.05, 0.5, 1.5] },
  sting:    { ambience: [0.35, 0.3, 2.0, 2.5] },
  dialogue: { music: 0.45, ambience: 0.3 },              // held while a conversation is open
};

// ---------------------------------------------------------------- distance and air
// Loudness at distance d (m): ref/d beyond the reference distance (spherical
// spreading, -6 dB per doubling), times a smooth fade over the last 25% of the
// sound's range so nothing pops in or out at the edge.
export function distanceGain(d, ref = 2, range = 60, rolloff = 1) {
  if (!(d > 0)) return 1;
  if (d >= range) return 0;
  const g = d <= ref ? 1 : Math.pow(ref / d, rolloff);
  const edge = range * 0.75;
  return d <= edge ? g : g * (1 - smooth01((d - edge) / (range - edge)));
}

// Air absorption: highs die over distance (about -3 dB at 8 kHz per 100 m, which
// a one-pole low-pass falling from 20 kHz approximates). Never below 1.2 kHz.
export const airCutoffHz = (d) => clamp(20000 * Math.exp(-(d > 0 ? d : 0) / 140), 1200, 20000);

// ---------------------------------------------------------------- occlusion
// Ground in the way: heights of the ground (m above the datum) at points along
// the line from the ears to the source, and the line's own height at those
// points. Returns the share of points where the ground stands over the line
// (0 = clear, 1 = buried), counting a point blocked only when the ground rises
// at least `margin` metres over it.
export function rayBlocked(groundH, lineH, n = groundH.length, margin = 0.6) {
  if (!n) return 0;
  let b = 0;
  for (let i = 0; i < n; i++) if (groundH[i] > lineH[i] + margin) b++;
  return b / n;
}

// The occlusion of a sound: blocked (0..1 from rayBlocked), and how far inside
// a cave or dungeon the ears and the source are (0..1 each). A sound from
// outside heard deep in a dungeon is as muffled as one behind a hill.
// Returns { o, gain, hz } (o 0..1; gain falls to 0.35; the low-pass to 500 Hz).
export function occlusion(blocked = 0, earsIn = 0, srcIn = 0, out = { o: 0, gain: 1, hz: 20000 }) {
  const wall = Math.abs(clamp(earsIn, 0, 1) - clamp(srcIn, 0, 1));
  const o = clamp(Math.max(blocked, wall), 0, 1);
  out.o = o;
  out.gain = 1 - 0.65 * o;
  out.hz = 20000 * Math.pow(500 / 20000, o);
  return out;
}

// ---------------------------------------------------------------- the listener's frame
// A world point into the listener's frame (x right, y up, -z ahead), as a
// PannerNode wants. L: { x, y, z, rx, ry, rz, ux, uy, uz, fx, fy, fz }.
export function toListener(L, wx, wy, wz, out) {
  const dx = wx - L.x, dy = wy - L.y, dz = wz - L.z;
  out.x = dx * L.rx + dy * L.ry + dz * L.rz;
  out.y = dx * L.ux + dy * L.uy + dz * L.uz;
  out.z = -(dx * L.fx + dy * L.fy + dz * L.fz);
  out.d = Math.hypot(dx, dy, dz);
  return out;
}

// ---------------------------------------------------------------- reverb by place
// seconds: the tail (RT60); wet: the send level of a sound near you; pre: the
// pre-delay (s); damp: how fast the highs die (0 bright .. 1 dark); early: early
// reflections as [delay s, gain, pan -1..1]; echo: a canyon's slap-back.
export const REVERBS = {
  open:     { seconds: 0.5, wet: 0.05, pre: 0.002, damp: 0.6, early: [[0.011, 0.25, -0.3], [0.019, 0.18, 0.4]] },
  forest:   { seconds: 1.1, wet: 0.13, pre: 0.006, damp: 0.75, early: [[0.013, 0.3, -0.5], [0.021, 0.26, 0.6], [0.034, 0.2, -0.2], [0.047, 0.16, 0.3]] },
  canyon:   { seconds: 2.0, wet: 0.16, pre: 0.012, damp: 0.45, early: [[0.09, 0.5, -0.8], [0.17, 0.42, 0.8], [0.29, 0.3, -0.6], [0.43, 0.2, 0.6]], echo: true },
  interior: { seconds: 0.55, wet: 0.14, pre: 0.003, damp: 0.5, early: [[0.004, 0.5, -0.6], [0.007, 0.45, 0.6], [0.011, 0.35, 0.1]] },
  cave:     { seconds: 1.8, wet: 0.24, pre: 0.008, damp: 0.55, early: [[0.012, 0.5, -0.7], [0.02, 0.45, 0.6], [0.031, 0.35, -0.3], [0.045, 0.3, 0.4]] },
  dungeon:  { seconds: 2.4, wet: 0.3, pre: 0.01, damp: 0.5, early: [[0.009, 0.55, -0.7], [0.015, 0.5, 0.7], [0.026, 0.4, -0.2], [0.038, 0.35, 0.3], [0.052, 0.25, -0.5]] },
  keystone: { seconds: 4.6, wet: 0.36, pre: 0.022, damp: 0.35, early: [[0.021, 0.45, -0.8], [0.036, 0.42, 0.8], [0.055, 0.36, -0.4], [0.081, 0.3, 0.5], [0.12, 0.22, 0]] },
};
export const REVERB_IDS = Object.keys(REVERBS);

// The place's reverb from what the frame knows:
//   dungeon: the kind of dungeon you are inside (dungeonmath.js KINDS) or null
//   cave: 0..1 (main.js caveShade), indoor: 0..1 (indoorShade)
//   biome: atlas biome ('forest', 'wetland', 'steppe', ...)
//   canyon: 0..1 (canyonScore), trees: 0..1 (how wooded it is here)
// With hysteresis on the current choice `cur`.
export function chooseReverb(s, cur = null) {
  const k = s.dungeon || null;
  if (k) return /^keystone/.test(k) ? 'keystone' : 'dungeon';
  const cave = s.cave || 0;
  if (cave > (cur === 'cave' ? 0.3 : 0.5)) return 'cave';
  if ((s.indoor || 0) > (cur === 'interior' ? 0.3 : 0.5)) return 'interior';
  if ((s.canyon || 0) > (cur === 'canyon' ? 0.35 : 0.55)) return 'canyon';
  const wooded = Math.max(s.trees || 0, s.biome === 'forest' ? 0.7 : s.biome === 'wetland' ? 0.45 : 0);
  if (wooded > (cur === 'forest' ? 0.4 : 0.55)) return 'forest';
  return 'open';
}

// How canyon-like the ground around you is: heights (m) on a ring of 2n points
// around you, and the ground height where you stand. A direction is walled when
// the ground there rises `wall` metres over you; a canyon has walls on both
// sides of the same line. Returns the share of the n opposite pairs walled on
// both sides, lifted a little by single walls (a cliff foot echoes too).
export function canyonScore(ring, here, wall = 14) {
  const m = ring.length;
  if (m < 2) return 0;
  const n = m >> 1;
  let both = 0, one = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i] - here > wall, b = ring[i + n] - here > wall;
    if (a && b) both++; else if (a || b) one++;
  }
  return clamp((both + 0.25 * one) / n, 0, 1);
}

// ---------------------------------------------------------------- the voice limit
// Priorities (higher wins): interface 9, your own body 8, your weapon and blows
// 7, creatures' attacks and dungeon events 6, footsteps and creature cries 4-5,
// idle calls 3, ambient one-shots (drips, knocks, birds) 1.
export const PRIO = { ui: 9, body: 8, weapon: 7, hit: 7, attack: 6, event: 6, cry: 5, step: 4, call: 3, ambient: 1 };

// A fixed pool of voice slots. acquire(prio, loud, now, end) -> the slot to use
// (free, or stolen from a weaker voice) or -1 when every voice matters more.
// After a steal, `lastStolen` is the slot whose old sound must be stopped.
export class VoicePool {
  constructor(max = 32) {
    this.cap = max;
    this.prio = new Float32Array(max); this.loud = new Float32Array(max);
    this.start = new Float64Array(max); this.end = new Float64Array(max);
    this.max = max;
    this.stolen = 0; this.refused = 0; this.peak = 0; this.lastStolen = -1;
  }
  setMax(n) { this.max = clamp(n | 0, 1, this.cap); }
  active(now) { let n = 0; for (let i = 0; i < this.max; i++) if (this.end[i] > now) n++; return n; }
  acquire(prio, loud, now, end) {
    this.lastStolen = -1;
    let v = -1;
    for (let i = 0; i < this.max; i++) {
      if (this.end[i] <= now) { v = i; break; }
      // the weakest: lowest priority, then quietest, then oldest
      if (v < 0 || this.prio[i] < this.prio[v] || (this.prio[i] === this.prio[v] && (this.loud[i] < this.loud[v] || (this.loud[i] === this.loud[v] && this.start[i] < this.start[v])))) v = i;
    }
    if (this.end[v] > now) {
      if (this.prio[v] > prio || (this.prio[v] === prio && this.loud[v] > loud)) { this.refused++; return -1; }
      this.stolen++; this.lastStolen = v;
    }
    this.prio[v] = prio; this.loud[v] = loud; this.start[v] = now; this.end[v] = end;
    const a = this.active(now);
    if (a > this.peak) this.peak = a;
    return v;
  }
  release(i) { if (i >= 0 && i < this.cap) this.end[i] = 0; }
}

// Voices allowed at once by the graphics preset (low keeps the audio thread light).
export const VOICES_BY_QUALITY = { low: 16, medium: 24, high: 32 };
export const voicesFor = (q) => VOICES_BY_QUALITY[q] || VOICES_BY_QUALITY.high;
// Reverb by preset: low has none; medium a shorter tail; high the full one.
export const REVERB_BY_QUALITY = { low: 0, medium: 0.6, high: 1 };
export const reverbScaleFor = (q) => (q in REVERB_BY_QUALITY ? REVERB_BY_QUALITY[q] : 1);

// A sum of gains under 1 never clips; the bus compressor catches the rest.
// headroom(n, g): the level each of n equal sounds may have to sum to g.
export const headroom = (n, g = 0.9) => (n > 0 ? g / Math.sqrt(n) : g);
