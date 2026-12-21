// SOUND BANK (slice 4, pure): every sound the game makes, by id, as a recipe for
// sounddsp.js and a few numbers for the mixer (sound.js). No browser: tested in
// node (tests/sound.test.mjs). SOUND.md lists the ids for other parts.
//
// An entry: { bus, prio, ref (m, full loudness within), range (m, silent beyond),
// gain (0..1), rate: [lo, hi] (playback-rate jitter: pitch variety), vars (how
// many variants are made, each from its own seed), cool (s between two plays),
// wet (reverb send multiplier), sample (a repo recording from assets/audio used
// instead once decoded, with sampleDur), recipe (object, or (rng, v) -> object) }.
//
// Also here, the game logic that picks a sound: the footstep surface from the
// ground under you, the landing from the fall speed, the heartbeat and the
// breath from your body, a creature's voice from its species, digging by tool
// and material, the weapons' sounds, and the events of dungeons, quests,
// journeys and the ringfall.

import { PRIO } from './soundmath.js';

const N = (o) => ({ k: 'noise', ...o });
const T = (o) => ({ k: 'tone', ...o });
const P = (o) => ({ k: 'partials', ...o });
const G = (o) => ({ k: 'grains', ...o });
const K = (o) => ({ k: 'pluck', ...o });
const V = (o) => ({ k: 'voice', ...o });
const C = (o) => ({ k: 'clicks', ...o });
const BELL = [1, 2.76, 5.4, 8.93];        // a struck bar / bell's inharmonic modes (free-free beam)
const METAL = [1, 2.01, 2.76, 4.1, 5.4];  // a blade: nearly harmonic second mode, then bar modes

// ---------------------------------------------------------------- footsteps
// One thump under every step (the heel), and the surface's own texture on top.
const thump = (f = 90, amp = 0.5, len = 0.07) => T({ f0: f, f1: f * 0.55, len, a: 0.002, d: len * 0.35, amp });
export const SURFACES = ['grass', 'dirt', 'gravel', 'rock', 'sand', 'snow', 'mud', 'wood', 'water', 'stone', 'metal'];
const STEP_RECIPES = {
  grass: { len: 0.24, layers: [thump(95, 0.45), N({ color: 'pink', filter: { type: 'bp', f0: 900, f1: 600, q: 0.9 }, len: 0.12, a: 0.004, d: 0.04, amp: 0.45 }), N({ filter: { type: 'hp', f0: 3800, q: 0.7 }, t0: 0.01, len: 0.2, a: 0.03, d: 0.06, amp: 0.35 })] },
  dirt: { len: 0.2, layers: [thump(85, 0.6), N({ color: 'pink', filter: { type: 'bp', f0: 700, f1: 500, q: 1.1 }, len: 0.1, a: 0.003, d: 0.035, amp: 0.55 }), G({ n: 6, f: 1500, spread: 0.4, len: 0.08, grain: 0.006, amp: 0.3 })] },
  gravel: { len: 0.22, layers: [thump(80, 0.35), G({ n: 16, f: 2600, spread: 0.5, len: 0.12, grain: 0.006, q: 1.5, amp: 0.7, bias: 1.6 }), N({ filter: { type: 'bp', f0: 1800, q: 0.9 }, len: 0.06, a: 0.002, d: 0.02, amp: 0.35 })] },
  rock: { len: 0.14, layers: [N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.015, a: 0.0005, d: 0.004, amp: 0.6 }), T({ f0: 320, f1: 250, len: 0.05, a: 0.001, d: 0.015, amp: 0.45 }), thump(110, 0.4, 0.05), G({ n: 4, f: 4000, len: 0.05, grain: 0.004, amp: 0.25 })] },
  sand: { len: 0.24, layers: [thump(75, 0.3), N({ filter: { type: 'bp', f0: 1400, q: 0.8 }, len: 0.2, a: 0.03, d: 0.06, amp: 0.55 }), G({ n: 10, f: 3200, spread: 0.5, len: 0.15, grain: 0.004, amp: 0.2 })] },
  snow: { len: 0.24, layers: [thump(80, 0.35), G({ n: 26, f: 2200, spread: 0.6, len: 0.16, grain: 0.008, q: 1.2, amp: 0.65, bias: 1.4 }), N({ filter: { type: 'bp', f0: 900, q: 1.2 }, len: 0.12, a: 0.01, d: 0.04, amp: 0.3 })] },
  mud: { len: 0.28, layers: [T({ f0: 140, f1: 90, len: 0.09, a: 0.005, d: 0.03, amp: 0.45 }), N({ color: 'pink', filter: { type: 'bp', f0: 300, f1: 900, q: 2.2 }, len: 0.22, a: 0.02, d: 0.07, amp: 0.6 }), G({ n: 4, f: 600, spread: 0.3, t0: 0.08, len: 0.12, grain: 0.02, q: 5, amp: 0.3 })] },
  wood: { len: 0.2, layers: [T({ f0: 170, f1: 150, len: 0.08, a: 0.001, d: 0.03, amp: 0.55 }), P({ f: 410, ratios: [1, 2.3, 3.9], d: 0.05, len: 0.15, amp: 0.4 }), N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 0.01, a: 0.0005, d: 0.003, amp: 0.4 })] },
  water: { len: 0.34, layers: [N({ filter: { type: 'bp', f0: 700, f1: 2600, q: 1.2 }, len: 0.3, a: 0.01, d: 0.1, amp: 0.6 }), G({ n: 9, f: 1800, spread: 0.6, t0: 0.03, len: 0.25, grain: 0.012, q: 4, amp: 0.35 }), T({ f0: 900, f1: 1500, len: 0.05, a: 0.002, d: 0.02, t0: 0.05, amp: 0.15 })] },
  stone: { len: 0.16, layers: [N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 0.012, a: 0.0005, d: 0.004, amp: 0.65 }), T({ f0: 240, f1: 200, len: 0.06, a: 0.001, d: 0.02, amp: 0.5 }), N({ filter: { type: 'bp', f0: 1200, q: 1.4 }, len: 0.04, a: 0.001, d: 0.012, amp: 0.3 })] },
  metal: { len: 0.4, layers: [P({ f: 380, ratios: BELL, decays: [0.18, 0.12, 0.08, 0.05], len: 0.38, amp: 0.55 }), N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.01, a: 0.0005, d: 0.003, amp: 0.5 }), thump(95, 0.4)] },
};

// ---------------------------------------------------------------- creature voices
// Each voice type has five calls; a species is a type plus a pitch (playback
// rate: below 1 is bigger and lower, which also lowers its formants) and a loudness.
export const CALLS = ['idle', 'alert', 'attack', 'hurt', 'death'];
const caw = (t0, f0, f1, len) => V({ t0, f0, f1, v0: 'a', v1: 'o', growl: 0.6, growlHz: 70, breath: 0.3, len, q: 5, a: 0.01, d: len * 0.6 });
const VOICE_RECIPES = {
  bird: {
    idle: { len: 0.65, layers: [caw(0, 520, 420, 0.22), caw(0.32, 500, 400, 0.24)] },
    alert: { len: 0.6, layers: [caw(0, 600, 480, 0.14), caw(0.18, 620, 500, 0.14), caw(0.36, 600, 470, 0.16)] },
    attack: { len: 0.4, layers: [V({ f0: 720, f1: 520, v0: 'ae', v1: 'a', breath: 0.5, growl: 0.5, growlHz: 90, len: 0.35, q: 4 })] },
    hurt: { len: 0.3, layers: [V({ f0: 900, f1: 620, v0: 'e', v1: 'a', breath: 0.4, len: 0.22, q: 4 }), G({ n: 8, f: 800, len: 0.25, grain: 0.02, amp: 0.3 })] },
    death: { len: 0.8, layers: [V({ f0: 500, f1: 240, v0: 'a', v1: 'u', breath: 0.4, growl: 0.5, len: 0.5, q: 4 }), G({ n: 14, f: 500, t0: 0.2, len: 0.5, grain: 0.03, amp: 0.35 })] },
  },
  deer: {
    idle: { len: 1.5, layers: [V({ f0: 120, f1: 165, shape: 'arch', v0: 'o', v1: 'u', growl: 0.5, growlHz: 25, breath: 0.15, size: 0.8, len: 1.4, a: 0.15, d: 0.8 })] },
    alert: { len: 0.25, layers: [V({ f0: 300, f1: 240, v0: 'a', breath: 0.55, len: 0.18, a: 0.005, d: 0.08 })] },
    attack: { len: 0.7, layers: [N({ filter: { type: 'bp', f0: 600, q: 1 }, len: 0.15, a: 0.01, d: 0.05, amp: 0.6 }), V({ t0: 0.15, f0: 150, f1: 130, v0: 'o', growl: 0.6, breath: 0.2, size: 0.8, len: 0.5 })] },
    hurt: { len: 0.4, layers: [V({ f0: 380, f1: 300, v0: 'e', v1: 'a', breath: 0.2, len: 0.35, vib: null, a: 0.01, d: 0.2 })] },
    death: { len: 1.1, layers: [V({ f0: 150, f1: 70, v0: 'a', v1: 'u', breath: 0.35, growl: 0.4, size: 0.8, len: 1.0, d: 0.6 })] },
  },
  canine: {
    idle: { len: 2.5, layers: [V({ f0: 330, f1: 480, shape: 'arch', v0: 'u', v1: 'o', breath: 0.08, len: 2.4, a: 0.3, d: 1.4, q: 12 })] },
    alert: { len: 1.0, layers: [V({ f0: 85, f1: 80, v0: 'u', v1: 'o', growl: 0.9, growlHz: 32, breath: 0.3, size: 0.6, len: 0.9, a: 0.1 })] },
    attack: { len: 0.55, layers: [V({ f0: 260, f1: 180, v0: 'a', v1: 'uh', growl: 0.6, growlHz: 45, breath: 0.3, len: 0.2, a: 0.005, d: 0.1 }), V({ t0: 0.26, f0: 250, f1: 170, v0: 'a', v1: 'uh', growl: 0.6, growlHz: 45, breath: 0.3, len: 0.22, a: 0.005, d: 0.1 })] },
    hurt: { len: 0.3, layers: [V({ f0: 900, f1: 700, v0: 'i', v1: 'e', size: 1.3, breath: 0.1, len: 0.22, a: 0.004, d: 0.1 })] },
    death: { len: 1.1, layers: [V({ f0: 700, f1: 380, v0: 'i', v1: 'u', size: 1.2, breath: 0.25, len: 0.7, d: 0.4 }), N({ t0: 0.6, filter: { type: 'bp', f0: 800, q: 1 }, len: 0.45, a: 0.1, d: 0.2, amp: 0.3 })] },
  },
  person: {
    idle: { len: 0.9, layers: [V({ f0: 135, f1: 150, shape: 'arch', v0: 'u', v1: 'o', breath: 0.25, len: 0.8, a: 0.12, d: 0.4, amp: 0.6 })] },
    alert: { len: 0.35, layers: [V({ f0: 170, f1: 235, v0: 'e', v1: 'ae', breath: 0.1, len: 0.28, a: 0.015, d: 0.15 })] },
    attack: { len: 0.6, layers: [V({ f0: 185, f1: 150, v0: 'a', breath: 0.2, growl: 0.25, growlHz: 40, len: 0.55, a: 0.02, d: 0.35 })] },
    hurt: { len: 0.32, layers: [V({ f0: 150, f1: 118, v0: 'uh', v1: 'u', breath: 0.3, growl: 0.2, len: 0.26, a: 0.008, d: 0.12 })] },
    death: { len: 1.2, layers: [V({ f0: 140, f1: 78, v0: 'a', v1: 'u', breath: 0.4, len: 1.1, a: 0.03, d: 0.6 })] },
  },
  beast: {
    idle: { len: 1.2, layers: [V({ f0: 70, f1: 62, v0: 'o', v1: 'u', growl: 0.7, growlHz: 18, breath: 0.35, size: 0.65, len: 1.1, a: 0.15, d: 0.6 })] },
    alert: { len: 0.9, layers: [V({ f0: 95, f1: 120, shape: 'arch', v0: 'a', v1: 'o', growl: 0.8, growlHz: 26, breath: 0.35, size: 0.65, len: 0.8, a: 0.05 })] },
    attack: { len: 1.1, layers: [V({ f0: 110, f1: 85, v0: 'a', v1: 'uh', growl: 0.85, growlHz: 30, breath: 0.4, size: 0.62, len: 1.0, a: 0.03, d: 0.6 })], drive: 1.8 },
    hurt: { len: 0.55, layers: [V({ f0: 120, f1: 95, v0: 'uh', v1: 'o', growl: 0.6, breath: 0.35, size: 0.65, len: 0.45, a: 0.01, d: 0.2 })] },
    death: { len: 2.0, layers: [V({ f0: 100, f1: 45, v0: 'a', v1: 'u', growl: 0.7, growlHz: 20, breath: 0.45, size: 0.62, len: 1.9, a: 0.05, d: 1.0 }), thump(60, 0.6, 0.4)] },
  },
  small: {
    idle: { len: 1.0, layers: [0, 0.14, 0.3, 0.52].map((t0, i) => V({ t0, f0: 260 + 25 * i, f1: 300 + 20 * i, v0: i % 2 ? 'e' : 'ae', v1: 'a', breath: 0.2, size: 1.3, len: 0.11, a: 0.005, d: 0.05 })) },
    alert: { len: 0.45, layers: [V({ f0: 420, f1: 620, v0: 'ae', v1: 'i', breath: 0.25, size: 1.3, len: 0.38, a: 0.01, d: 0.2 })] },
    attack: { len: 0.55, layers: [V({ f0: 560, f1: 440, v0: 'i', v1: 'a', breath: 0.4, growl: 0.4, growlHz: 60, size: 1.35, len: 0.5, a: 0.01, d: 0.3 })], drive: 1.5 },
    hurt: { len: 0.3, layers: [V({ f0: 700, f1: 820, v0: 'e', v1: 'i', breath: 0.2, size: 1.3, len: 0.22, a: 0.005, d: 0.1 })] },
    death: { len: 0.9, layers: [V({ f0: 420, f1: 200, v0: 'a', v1: 'u', breath: 0.5, growl: 0.5, growlHz: 35, size: 1.3, len: 0.8, a: 0.01, d: 0.4 })] },
  },
  undead: {
    idle: { len: 1.4, layers: [G({ n: 30, f: 700, spread: 0.5, len: 0.8, grain: 0.015, q: 3, amp: 0.4 }), V({ t0: 0.3, f0: 90, v0: 'a', v1: 'o', breath: 1, len: 1.0, a: 0.3, d: 0.4, q: 6, amp: 0.5 })] },
    alert: { len: 0.9, layers: [N({ filter: { type: 'hp', f0: 2000, f1: 4200, q: 0.8 }, len: 0.8, a: 0.5, d: 0.15, amp: 0.6 }), V({ f0: 90, v0: 'o', v1: 'e', breath: 1, len: 0.8, a: 0.4, q: 6, amp: 0.4 })] },
    attack: { len: 0.8, layers: [V({ f0: 600, f1: 900, v0: 'a', v1: 'e', breath: 0.6, growl: 0.5, growlHz: 55, len: 0.7, a: 0.03, d: 0.4 }), N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.6, a: 0.05, d: 0.25, amp: 0.4 })], drive: 1.6 },
    hurt: { len: 0.6, layers: [G({ n: 18, f: 1100, spread: 0.6, len: 0.35, grain: 0.012, amp: 0.6 }), V({ f0: 90, v0: 'a', v1: 'uh', breath: 1, len: 0.4, a: 0.01, d: 0.15, amp: 0.5 })] },
    death: { len: 2.4, layers: [V({ f0: 90, v0: 'a', v1: 'u', breath: 1, len: 1.8, a: 0.05, d: 0.9, q: 6, amp: 0.6 }), G({ n: 24, f: 1300, t0: 0.9, len: 1.2, grain: 0.02, q: 4, amp: 0.55, bias: 2 }), P({ t0: 1.0, f: 900, ratios: [1, 2.3, 3.7], d: 0.06, len: 0.3, amp: 0.3 })] },
  },
  spider: {
    idle: { len: 0.9, layers: [C({ f: 3500, rate: 38, burst: [0.08, 0.12], len: 0.8, click: 0.002, amp: 0.6 })] },
    alert: { len: 0.8, layers: [N({ filter: { type: 'hp', f0: 3200, q: 0.7 }, len: 0.6, a: 0.08, d: 0.25, amp: 0.55 }), C({ f: 3000, rate: 70, len: 0.7, click: 0.002, amp: 0.5 })] },
    attack: { len: 0.6, layers: [C({ f: 2800, rate: 110, len: 0.5, click: 0.002, amp: 0.6 }), V({ f0: 900, f1: 1300, v0: 'i', breath: 0.8, size: 1.6, len: 0.45, a: 0.02, d: 0.2, amp: 0.5 })] },
    hurt: { len: 0.4, layers: [T({ f0: 1800, f1: 2500, wave: 'saw', lp: 4000, len: 0.25, a: 0.005, d: 0.1, amp: 0.4 }), C({ f: 3200, rate: 80, len: 0.3, click: 0.002, amp: 0.5 })] },
    death: { len: 1.4, layers: [N({ filter: { type: 'bp', f0: 900, q: 1 }, len: 0.2, a: 0.002, d: 0.05, amp: 0.7 }), G({ n: 10, f: 1500, len: 0.2, grain: 0.01, amp: 0.4 }), C({ t0: 0.15, f: 2400, rate: 40, rate1: 4, len: 1.2, click: 0.003, amp: 0.5 })] },
  },
  stalker: {
    idle: { len: 2.0, layers: [118, 124.5, 177].map((f) => T({ f0: f, f1: f * 0.94, len: 1.9, a: 0.6, d: 0.8, amp: 0.3 })).concat([V({ f0: 100, v0: 'o', v1: 'a', breath: 1, len: 1.6, a: 0.5, d: 0.6, q: 7, amp: 0.25 })]) },
    alert: { len: 1.6, layers: [235, 249, 332].map((f) => T({ f0: f, f1: f * 1.06, len: 1.5, a: 0.7, amp: 0.3 })).concat([N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 1.5, a: 1.0, d: 0.2, amp: 0.2 })]) },
    attack: { len: 0.8, layers: [470, 498, 664].map((f) => T({ f0: f, f1: f * 0.9, wave: 'saw', lp: 3000, len: 0.7, a: 0.02, d: 0.35, amp: 0.25 })).concat([N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.5, a: 0.02, d: 0.2, amp: 0.3 })]) },
    hurt: { len: 0.6, layers: [P({ f: 2200, ratios: [1, 1.31, 1.77, 2.43], d: 0.2, len: 0.55, amp: 0.6 }), N({ filter: { type: 'hp', f0: 4000, q: 0.7 }, len: 0.02, a: 0.0005, d: 0.006, amp: 0.7 })] },
    death: { len: 2.6, layers: [118, 124.5, 177, 236].map((f) => T({ f0: f, f1: f * 0.45, len: 2.5, a: 0.05, d: 1.1, amp: 0.3 })).concat([P({ f: 1800, ratios: [1, 1.31, 1.77], d: 0.5, len: 1.2, amp: 0.3 })]) },
  },
  spawn: {
    idle: { len: 1.4, layers: [N({ color: 'brown', filter: { type: 'bp', f0: 250, q: 2 }, len: 1.3, a: 0.2, d: 0.6, am: { hz: 9, depth: 0.8 }, amp: 0.8 }), T({ f0: 60, f1: 55, len: 1.3, a: 0.3, d: 0.6, amp: 0.3 })] },
    alert: { len: 1.2, layers: [V({ f0: 70, f1: 85, v0: 'o', v1: 'a', growl: 0.9, growlHz: 14, breath: 0.5, size: 0.5, len: 1.1, a: 0.1, d: 0.6 }), N({ color: 'brown', filter: { type: 'bp', f0: 300, q: 2 }, len: 1.0, am: { hz: 11, depth: 0.8 }, amp: 0.5 })] },
    attack: { len: 1.0, layers: [V({ f0: 90, f1: 65, v0: 'a', v1: 'o', growl: 0.9, growlHz: 17, breath: 0.6, size: 0.5, len: 0.9, a: 0.03, d: 0.5 })], drive: 2 },
    hurt: { len: 0.5, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 400, f1: 200, q: 3 }, len: 0.4, a: 0.005, d: 0.15, amp: 0.8 }), T({ f0: 80, f1: 50, len: 0.3, d: 0.1, amp: 0.4 })] },
    death: { len: 2.5, layers: [V({ f0: 80, f1: 35, v0: 'o', v1: 'u', growl: 0.8, growlHz: 12, breath: 0.6, size: 0.5, len: 2.0, a: 0.05, d: 1.0 }), N({ color: 'brown', filter: { type: 'bp', f0: 220, q: 2 }, t0: 0.5, len: 2.0, am: { hz: 7, hz1: 2, depth: 0.9 }, amp: 0.6 })] },
  },
  migo: {
    idle: { len: 1.0, layers: [T({ f0: 180, f1: 190, wave: 'saw', lp: 1500, vib: { hz: 40, depth: 0.05 }, len: 0.9, a: 0.1, d: 0.5, amp: 0.4 }), C({ f: 5000, rate: 12, len: 0.9, click: 0.002, amp: 0.3 })] },
    alert: { len: 0.9, layers: [T({ f0: 180, f1: 270, wave: 'saw', lp: 1800, vib: { hz: 45, depth: 0.06 }, len: 0.8, a: 0.05, amp: 0.45 })] },
    attack: { len: 0.7, layers: [T({ f0: 300, f1: 430, wave: 'saw', lp: 2500, vib: { hz: 55, depth: 0.07 }, len: 0.6, a: 0.02, d: 0.3, amp: 0.45 }), C({ f: 4500, rate: 60, len: 0.6, click: 0.002, amp: 0.35 })] },
    hurt: { len: 0.5, layers: [N({ filter: { type: 'bp', f0: 220, q: 6 }, len: 0.4, am: { hz: 25, depth: 1 }, a: 0.005, d: 0.2, amp: 0.7 }), T({ f0: 260, f1: 200, wave: 'saw', lp: 1500, len: 0.35, am: null, d: 0.15, amp: 0.3 })] },
    death: { len: 1.6, layers: [T({ f0: 220, f1: 55, wave: 'saw', lp: 1400, vib: { hz: 35, depth: 0.05 }, len: 1.5, a: 0.01, d: 0.8, amp: 0.45 })] },
  },
  shoggoth: {
    idle: { len: 1.2, layers: [[0, 1300, 1700, 0.12], [0.15, 1700, 1500, 0.1], [0.3, 1250, 1250, 0.12], [0.46, 1650, 1600, 0.16]].map(([t0, f0, f1, len]) => T({ t0, f0, f1, len, a: 0.01, d: len * 0.6, vib: { hz: 7, depth: 0.01 }, amp: 0.35 })).concat([N({ color: 'brown', filter: { type: 'bp', f0: 180, q: 2 }, len: 1.1, am: { hz: 8, depth: 0.8 }, amp: 0.5 })]) },
    alert: { len: 1.2, layers: [[0, 1400, 1900], [0.12, 1900, 1600], [0.25, 1300, 1300], [0.38, 1750, 1650], [0.52, 1500, 2000]].map(([t0, f0, f1]) => T({ t0, f0, f1, len: 0.11, a: 0.005, d: 0.07, amp: 0.4 })).concat([N({ color: 'brown', filter: { type: 'bp', f0: 200, q: 2 }, len: 1.1, am: { hz: 10, depth: 0.8 }, amp: 0.55 })]) },
    attack: { len: 1.0, layers: [T({ f0: 1500, f1: 2300, len: 0.6, vib: { hz: 12, depth: 0.04 }, a: 0.02, d: 0.3, amp: 0.4 }), V({ f0: 60, v0: 'o', v1: 'a', growl: 0.9, growlHz: 12, breath: 0.6, size: 0.45, len: 0.9, a: 0.02, d: 0.5 })], drive: 1.6 },
    hurt: { len: 0.5, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 350, f1: 150, q: 3 }, len: 0.4, d: 0.15, amp: 0.7 }), T({ f0: 1800, f1: 1200, len: 0.2, d: 0.08, amp: 0.3 })] },
    death: { len: 2.6, layers: [T({ f0: 1800, f1: 300, len: 2.2, vib: { hz: 6, depth: 0.03 }, a: 0.05, d: 1.0, amp: 0.35 }), N({ color: 'brown', filter: { type: 'bp', f0: 200, q: 2 }, len: 2.5, am: { hz: 9, hz1: 2, depth: 0.9 }, a: 0.05, d: 1.2, amp: 0.6 })] },
  },
};

// Species -> voice type, pitch (rate) and loudness. trout (and anything not
// listed) has no voice.
export const SPECIES_VOICE = {
  raven: { type: 'bird', rate: 1, gain: 0.55, range: 90 },
  stag: { type: 'deer', rate: 1, gain: 0.7, range: 120 },
  wolf: { type: 'canine', rate: 1, gain: 0.75, range: 160 },
  pilgrim: { type: 'person', rate: 1.0, gain: 0.6, range: 45 },
  warden: { type: 'person', rate: 0.92, gain: 0.65, range: 50 },
  traveller: { type: 'person', rate: 1.05, gain: 0.6, range: 45 },
  villager: { type: 'person', rate: 1.12, gain: 0.55, range: 40 },
  scribe: { type: 'person', rate: 1.08, gain: 0.5, range: 40 },
  scout: { type: 'person', rate: 0.98, gain: 0.6, range: 50 },
  heard_cantor: { type: 'person', rate: 0.88, gain: 0.65, range: 55 },
  elf: { type: 'person', rate: 1.25, gain: 0.55, range: 45 },
  dwarf: { type: 'person', rate: 0.8, gain: 0.65, range: 50 },
  orc: { type: 'beast', rate: 1.2, gain: 0.75, range: 70 },
  goblin: { type: 'small', rate: 1, gain: 0.6, range: 55 },
  troll: { type: 'beast', rate: 0.85, gain: 0.9, range: 110 },
  wight: { type: 'undead', rate: 1, gain: 0.7, range: 60 },
  giant_spider: { type: 'spider', rate: 0.9, gain: 0.7, range: 50 },
  choir_stalker: { type: 'stalker', rate: 1, gain: 0.7, range: 95 },
  star_spawn: { type: 'spawn', rate: 1, gain: 0.85, range: 110 },
  mi_go: { type: 'migo', rate: 1, gain: 0.65, range: 80 },
  shoggoth: { type: 'shoggoth', rate: 1, gain: 0.85, range: 120 },
};
// Seconds between idle calls of one creature near you (lo, hi), by type.
export const IDLE_EVERY = { bird: [10, 26], deer: [30, 70], canine: [25, 60], person: [35, 90], beast: [18, 45], small: [12, 30], undead: [12, 30], spider: [8, 20], stalker: [10, 22], spawn: [12, 28], migo: [10, 24], shoggoth: [14, 30] };

export function creatureVoice(species, call = 'idle') {
  const sv = SPECIES_VOICE[species];
  if (!sv || !CALLS.includes(call)) return null;
  return { id: `cv_${sv.type}_${call}`, rate: sv.rate, gain: sv.gain, range: sv.range, type: sv.type };
}

// ---------------------------------------------------------------- the catalogue
const E = (bus, prio, o) => ({ bus, prio, ref: 2, range: 60, gain: 0.8, rate: [0.94, 1.06], vars: 2, cool: 0, wet: 1, ...o });
const BANK = {};
for (const s of SURFACES) BANK[`step_${s}`] = E('effects', PRIO.step, { ref: 1.5, range: 30, gain: s === 'rock' || s === 'stone' ? 0.42 : 0.5, rate: [0.9, 1.1], vars: 4, recipe: STEP_RECIPES[s] });
Object.assign(BANK, {
  // ---- your body
  cloth: E('effects', PRIO.step, { range: 20, gain: 0.22, vars: 3, rate: [0.9, 1.12], recipe: { len: 0.3, layers: [N({ filter: { type: 'bp', f0: 1800, q: 0.7 }, len: 0.28, a: 0.05, d: 0.09, am: { hz: 18, depth: 0.5 }, amp: 0.7 })] } }),
  mail: E('effects', PRIO.step, { range: 25, gain: 0.2, vars: 3, recipe: { len: 0.3, layers: [[0, 2900], [0.03, 3700], [0.07, 3300], [0.11, 4200]].map(([t0, f]) => P({ t0, f, ratios: [1, 1.37, 1.93], d: 0.05, len: 0.15, amp: 0.4 })) } }),
  land_soft: E('effects', PRIO.body, { range: 25, gain: 0.55, vars: 2, recipe: { len: 0.3, layers: [thump(80, 0.8, 0.15), N({ color: 'pink', filter: { type: 'bp', f0: 400, q: 0.9 }, len: 0.12, d: 0.04, amp: 0.5 }), G({ n: 8, f: 1600, len: 0.1, grain: 0.008, amp: 0.25 })] } }),
  land_hard: E('effects', PRIO.body, { range: 30, gain: 0.75, vars: 2, recipe: { len: 0.45, layers: [thump(70, 1, 0.3), N({ color: 'pink', filter: { type: 'bp', f0: 300, q: 0.8 }, len: 0.25, d: 0.07, amp: 0.6 }), V({ t0: 0.02, f0: 125, f1: 95, v0: 'uh', v1: 'u', breath: 0.3, len: 0.2, a: 0.01, d: 0.08, amp: 0.4 })], drive: 1.3 } }),
  land_heavy: E('effects', PRIO.body, { range: 35, gain: 0.9, vars: 2, recipe: { len: 0.8, layers: [thump(60, 1, 0.45), N({ color: 'brown', filter: { type: 'lp', f0: 400, q: 0.7 }, len: 0.4, d: 0.12, amp: 0.8 }), N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, t0: 0.01, len: 0.03, d: 0.008, amp: 0.4 }), V({ t0: 0.05, f0: 150, f1: 90, v0: 'a', v1: 'u', breath: 0.35, growl: 0.3, len: 0.6, a: 0.01, d: 0.3, amp: 0.55 })], drive: 1.5 } }),
  breath_in: E('effects', PRIO.body, { range: 6, gain: 0.32, rate: [0.95, 1.05], vars: 3, wet: 0.3, recipe: { len: 0.6, layers: [V({ f0: 100, v0: 'uh', v1: 'a', breath: 1, shape: 'arch', len: 0.55, a: 0.2, d: 0, q: 3 })] } }),
  breath_out: E('effects', PRIO.body, { range: 6, gain: 0.3, rate: [0.95, 1.05], vars: 3, wet: 0.3, recipe: { len: 0.75, layers: [V({ f0: 100, v0: 'a', v1: 'uh', breath: 1, len: 0.7, a: 0.04, d: 0.3, q: 3 })] } }),
  heartbeat: E('effects', PRIO.body, { range: 4, gain: 0.7, rate: [0.98, 1.02], vars: 1, wet: 0, recipe: { len: 0.5, lp: 260, layers: [T({ f0: 58, f1: 44, len: 0.13, a: 0.004, d: 0.045 }), T({ t0: 0.2, f0: 50, f1: 40, len: 0.12, a: 0.004, d: 0.04, amp: 0.7 })] } }),
  hurt_grunt: E('effects', PRIO.body, { range: 8, gain: 0.55, vars: 3, rate: [0.92, 1.08], recipe: { len: 0.32, layers: [V({ f0: 140, f1: 105, v0: 'uh', v1: 'u', breath: 0.25, growl: 0.2, len: 0.28, a: 0.01, d: 0.12 })] } }),
  // ---- digging, chopping, mining
  dig_soil: E('effects', PRIO.weapon, { range: 35, gain: 0.6, vars: 3, recipe: { len: 0.32, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 500, f1: 300, q: 1 }, len: 0.25, a: 0.005, d: 0.07, amp: 0.7 }), G({ n: 10, f: 900, spread: 0.5, t0: 0.05, len: 0.22, grain: 0.012, amp: 0.4 }), thump(120, 0.5, 0.06)] } }),
  dig_sand: E('effects', PRIO.weapon, { range: 30, gain: 0.5, vars: 3, recipe: { len: 0.4, layers: [N({ filter: { type: 'bp', f0: 1500, q: 0.8 }, len: 0.22, a: 0.01, d: 0.07, amp: 0.6 }), G({ n: 28, f: 2400, spread: 0.6, t0: 0.05, len: 0.32, grain: 0.005, amp: 0.4, bias: 1.5 })] } }),
  dig_stone: E('effects', PRIO.weapon, { range: 60, gain: 0.75, vars: 3, recipe: { len: 0.5, layers: [P({ f: 1650, ratios: [1, 1.78, 2.6, 3.9], decays: [0.12, 0.08, 0.05, 0.03], len: 0.3, amp: 0.8 }), N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 0.05, d: 0.015, amp: 0.6 }), G({ n: 9, f: 1500, spread: 0.6, t0: 0.03, len: 0.35, grain: 0.012, amp: 0.45, bias: 1.4 })] } }),
  dig_ore: E('effects', PRIO.weapon, { range: 60, gain: 0.75, vars: 3, recipe: { len: 0.7, layers: [P({ f: 2300, ratios: [1, 1.5, 2.43, 3.6], decays: [0.3, 0.2, 0.12, 0.07], len: 0.6, amp: 0.8 }), N({ filter: { type: 'hp', f0: 2800, q: 0.7 }, len: 0.04, d: 0.012, amp: 0.6 }), T({ t0: 0.02, f0: 4200, len: 0.3, d: 0.1, amp: 0.12 }), G({ n: 7, f: 1600, t0: 0.03, len: 0.3, grain: 0.01, amp: 0.35 })] } }),
  dig_ice: E('effects', PRIO.weapon, { range: 50, gain: 0.65, vars: 3, recipe: { len: 0.4, layers: [N({ filter: { type: 'hp', f0: 4000, q: 0.7 }, len: 0.012, d: 0.003, amp: 0.8 }), P({ f: 2600, ratios: [1, 2.3, 3.1], d: 0.05, len: 0.2, amp: 0.5 }), N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.12, d: 0.04, amp: 0.4 }), G({ n: 14, f: 4500, t0: 0.02, len: 0.3, grain: 0.004, amp: 0.3 })] } }),
  chop: E('effects', PRIO.weapon, { range: 70, gain: 0.75, vars: 4, recipe: { len: 0.35, layers: [T({ f0: 190, f1: 120, len: 0.13, a: 0.001, d: 0.035, amp: 0.8 }), N({ filter: { type: 'bp', f0: 900, q: 1.5 }, len: 0.08, d: 0.02, amp: 0.6 }), N({ filter: { type: 'hp', f0: 2200, q: 0.7 }, len: 0.04, d: 0.01, amp: 0.4 }), G({ n: 5, f: 1200, t0: 0.02, len: 0.12, grain: 0.01, amp: 0.3 })] } }),
  dig_rite: E('effects', PRIO.weapon, { range: 40, gain: 0.55, vars: 2, recipe: { len: 0.6, layers: [T({ f0: 98, f1: 52, len: 0.32, d: 0.12, amp: 0.8 }), P({ f: 196, ratios: [1, 1.5, 2], d: 0.4, len: 0.55, amp: 0.3 })] } }),
  // ---- weapons
  whoosh_light: E('effects', PRIO.weapon, { range: 15, gain: 0.45, vars: 3, rate: [0.9, 1.12], wet: 0.5, recipe: { len: 0.24, layers: [N({ filter: { type: 'bp', f0: 700, f1: 2600, q: 1.6 }, len: 0.22, a: 0.12, d: 0.035, amp: 1 })] } }),
  whoosh_heavy: E('effects', PRIO.weapon, { range: 18, gain: 0.55, vars: 3, rate: [0.9, 1.1], wet: 0.5, recipe: { len: 0.36, layers: [N({ filter: { type: 'bp', f0: 350, f1: 1400, q: 1.3 }, len: 0.34, a: 0.19, d: 0.06, amp: 1 }), T({ f0: 90, f1: 140, len: 0.3, a: 0.15, d: 0.06, amp: 0.2 })] } }),
  whoosh_blunt: E('effects', PRIO.weapon, { range: 15, gain: 0.5, vars: 3, rate: [0.9, 1.1], wet: 0.5, recipe: { len: 0.32, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 300, f1: 900, q: 1.1 }, len: 0.3, a: 0.17, d: 0.05, amp: 1 })] } }),
  draw_blade: E('effects', PRIO.weapon, { range: 15, gain: 0.45, vars: 2, recipe: { len: 0.6, layers: [N({ filter: { type: 'hp', f0: 2500, f1: 6000, q: 0.8 }, len: 0.42, a: 0.03, am: { hz: 60, depth: 0.5 }, amp: 0.6 }), P({ t0: 0.38, f: 3100, ratios: [1, 1.41, 2.1], d: 0.4, len: 0.22, amp: 0.4 })] } }),
  draw_wood: E('effects', PRIO.weapon, { range: 12, gain: 0.4, vars: 2, recipe: { len: 0.3, layers: [N({ filter: { type: 'bp', f0: 1500, q: 0.8 }, len: 0.18, a: 0.03, am: { hz: 30, depth: 0.5 }, amp: 0.5 }), T({ t0: 0.15, f0: 210, f1: 180, len: 0.07, d: 0.02, amp: 0.5 })] } }),
  draw_bow: E('effects', PRIO.weapon, { range: 12, gain: 0.4, vars: 2, recipe: { len: 0.8, layers: [C({ f: 900, rate: 25, rate1: 60, len: 0.75, click: 0.004, amp: 0.6 }), N({ filter: { type: 'bp', f0: 400, q: 4 }, len: 0.75, a: 0.5, amp: 0.2 })] } }),
  bow_release: E('effects', PRIO.weapon, { range: 30, gain: 0.6, vars: 3, recipe: { len: 0.55, layers: [K({ f: 98, len: 0.5, damp: 0.1, amp: 0.8 }), thump(70, 0.5, 0.1), N({ filter: { type: 'hp', f0: 1800, q: 0.7 }, len: 0.05, d: 0.012, amp: 0.4 })] } }),
  sling_whirl: E('effects', PRIO.weapon, { range: 15, gain: 0.35, vars: 2, recipe: { len: 0.65, layers: [N({ filter: { type: 'bp', f0: 500, f1: 800, q: 1.4 }, len: 0.62, a: 0.1, am: { hz: 6, depth: 0.85 }, amp: 1 })] } }),
  sling_release: E('effects', PRIO.weapon, { range: 25, gain: 0.5, vars: 2, recipe: { len: 0.3, layers: [N({ filter: { type: 'bp', f0: 1500, f1: 800, q: 1.2 }, len: 0.25, a: 0.02, d: 0.08, amp: 0.8 }), N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.01, d: 0.003, amp: 0.6 })] } }),
  parry: E('effects', PRIO.hit, { range: 60, gain: 0.85, vars: 3, rate: [0.92, 1.08], recipe: { len: 0.9, layers: [P({ f: 620, ratios: METAL, decays: [0.5, 0.35, 0.25, 0.18, 0.1], len: 0.85, amp: 1 }), N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.03, d: 0.008, amp: 0.8 }), G({ n: 6, f: 6000, len: 0.15, grain: 0.004, amp: 0.3 })] } }),
  block_wood: E('effects', PRIO.hit, { range: 40, gain: 0.7, vars: 3, recipe: { len: 0.3, layers: [T({ f0: 160, f1: 120, len: 0.12, d: 0.035, amp: 0.8 }), N({ filter: { type: 'bp', f0: 700, q: 1.2 }, len: 0.08, d: 0.02, amp: 0.6 })] } }),
  // ---- dungeons
  door_stone: E('effects', PRIO.event, { range: 70, gain: 0.85, vars: 2, recipe: { len: 2.0, layers: [N({ color: 'brown', filter: { type: 'bp', f0: 180, q: 1 }, len: 1.6, a: 0.1, am: { hz: 11, depth: 0.6 }, amp: 1 }), N({ filter: { type: 'bp', f0: 900, q: 2 }, len: 1.4, a: 0.1, am: { hz: 23, depth: 0.7 }, amp: 0.3 }), T({ f0: 45, len: 1.6, a: 0.2, amp: 0.4 }), T({ t0: 1.55, f0: 70, f1: 40, len: 0.35, d: 0.1, amp: 0.9 }), G({ t0: 1.55, n: 10, f: 1200, len: 0.4, grain: 0.015, amp: 0.4 })] } }),
  door_wood: E('effects', PRIO.event, { range: 40, gain: 0.6, vars: 2, sample: 'door_creak', sampleDur: 0.85, recipe: { len: 0.9, layers: [C({ f: 500, rate: 40, rate1: 90, len: 0.65, click: 0.006, jitter: 0.4, amp: 0.6 }), T({ f0: 180, f1: 230, wave: 'saw', lp: 900, vib: { hz: 9, depth: 0.08 }, len: 0.6, a: 0.05, d: 0.3, amp: 0.2 }), P({ t0: 0.7, f: 2200, ratios: [1, 1.5], d: 0.03, len: 0.1, amp: 0.4 })] } }),
  chest_open: E('effects', PRIO.event, { range: 30, gain: 0.65, vars: 2, recipe: { len: 0.9, layers: [P({ f: 2400, ratios: [1, 1.5], d: 0.04, len: 0.1, amp: 0.5 }), C({ t0: 0.08, f: 700, rate: 30, rate1: 50, len: 0.45, click: 0.006, jitter: 0.4, amp: 0.5 }), thump(150, 0.5, 0.15)] } }),
  key_take: E('effects', PRIO.event, { range: 15, gain: 0.5, vars: 2, recipe: { len: 0.4, layers: [[0, 3200], [0.05, 3900], [0.11, 4500]].map(([t0, f]) => P({ t0, f, ratios: [1, 1.41, 2.2], d: 0.1, len: 0.22, amp: 0.5 })) } }),
  trap_click: E('effects', PRIO.event, { range: 30, gain: 0.65, vars: 2, recipe: { len: 0.4, layers: [P({ f: 1100, ratios: [1, 2.3], d: 0.05, len: 0.12, amp: 0.6 }), T({ f0: 90, f1: 60, len: 0.1, d: 0.03, amp: 0.5 }), C({ t0: 0.05, f: 1400, rate: 30, len: 0.25, click: 0.004, amp: 0.4 })] } }),
  trap_stones: E('effects', PRIO.event, { range: 60, gain: 0.85, vars: 2, recipe: { len: 1.3, layers: [G({ n: 16, f: 900, spread: 0.5, len: 1.0, grain: 0.03, q: 1.5, amp: 0.6 }), ...[0.2, 0.45, 0.62].map((t0) => T({ t0, f0: 85, f1: 50, len: 0.2, d: 0.06, amp: 0.8 }))] } }),
  trap_vent: E('effects', PRIO.event, { range: 30, gain: 0.6, vars: 2, recipe: { len: 2.2, layers: [N({ filter: { type: 'hp', f0: 1500, f1: 800, q: 0.7 }, len: 2.1, a: 0.3, d: 1.0, amp: 0.7 }), T({ f0: 55, len: 2, a: 0.5, d: 1, amp: 0.3 }), T({ f0: 55.6, len: 2, a: 0.5, d: 1, amp: 0.3 })] } }),
  trap_pit: E('effects', PRIO.event, { range: 30, gain: 0.75, vars: 2, recipe: { len: 0.6, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 600, f1: 250, q: 1 }, len: 0.3, a: 0.05, d: 0.1, amp: 0.6 }), T({ t0: 0.28, f0: 75, f1: 40, len: 0.3, d: 0.1, amp: 0.9 }), N({ t0: 0.29, filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 0.03, d: 0.008, amp: 0.5 })] } }),
  seal_open: E('effects', PRIO.event, { range: 70, gain: 0.8, vars: 1, recipe: { len: 2.6, layers: [[0, 293.7], [0.12, 349.2], [0.24, 440]].map(([t0, f]) => T({ t0, f0: f, len: 2.2, a: 0.2, d: 0.9, amp: 0.35 })).concat([P({ t0: 0.3, f: 1760, ratios: [1, 1.5, 2.01], d: 0.8, len: 2.0, amp: 0.3 }), N({ color: 'brown', filter: { type: 'lp', f0: 200, q: 0.7 }, t0: 0.4, len: 1.6, a: 0.1, d: 0.6, amp: 0.6 }), T({ t0: 0.4, f0: 50, f1: 40, len: 1.2, d: 0.5, amp: 0.4 })]) } }),
  lever: E('effects', PRIO.event, { range: 40, gain: 0.75, vars: 1, recipe: { len: 1.0, layers: [C({ f: 1400, rate: 22, len: 0.5, click: 0.006, amp: 0.6 }), P({ t0: 0.5, f: 340, ratios: [1, 2.7, 4.4], d: 0.2, len: 0.45, amp: 0.7 }), T({ t0: 0.5, f0: 70, f1: 45, len: 0.3, d: 0.1, amp: 0.7 })] } }),
  keystone_relit: E('effects', PRIO.event, { range: 200, gain: 0.9, vars: 1, wet: 1.4, recipe: { len: 4.5, layers: [55, 82.5, 110, 165].map((f) => T({ f0: f, len: 4.2, a: 1.5, d: 0, amp: 0.3 })).concat([P({ t0: 0.3, f: 220, ratios: BELL, decays: [3, 2, 1, 0.5], len: 4, amp: 0.5 }), N({ filter: { type: 'hp', f0: 5000, q: 0.7 }, len: 4, a: 1.6, am: { hz: 3, depth: 0.7 }, amp: 0.08 })]) } }),
  relic_taken: E('effects', PRIO.event, { range: 200, gain: 0.85, vars: 1, wet: 1.4, recipe: { len: 2.3, layers: [[95, 'a'], [120, 'o'], [142, 'a'], [170, 'e']].map(([f0, v0]) => V({ f0, v0, v1: 'o', breath: 0.85, len: 2.0, a: 1.8, q: 7, amp: 0.4 })).concat([T({ f0: 40, len: 2.0, a: 1.6, amp: 0.4 })]) } }),
  word_learned: E('interface', PRIO.ui, { range: 0, gain: 0.45, vars: 1, wet: 0.6, recipe: { len: 1.6, layers: [P({ f: 880, ratios: [1, 2, 3.01], d: 0.8, len: 1.4, amp: 0.6 }), P({ t0: 0.15, f: 1320, ratios: [1, 2], d: 0.6, len: 1.3, amp: 0.4 })] } }),
  boss_fall: E('effects', PRIO.event, { range: 150, gain: 0.9, vars: 1, recipe: { len: 3.0, layers: [T({ f0: 50, f1: 25, len: 2.6, a: 0.02, d: 1.0, amp: 1 }), N({ color: 'brown', filter: { type: 'lp', f0: 260, q: 0.7 }, len: 2.6, a: 0.03, d: 0.9, amp: 0.8 }), G({ n: 20, f: 900, t0: 0.3, len: 2.0, grain: 0.03, amp: 0.4, bias: 2 })] } }),
  drip: E('ambience', PRIO.ambient, { ref: 3, range: 40, gain: 0.35, vars: 4, rate: [0.8, 1.25], wet: 1.6, recipe: { len: 0.25, layers: [T({ f0: 1400, f1: 2600, len: 0.05, a: 0.001, d: 0.015, amp: 0.7 }), P({ t0: 0.01, f: 2100, ratios: [1, 1.5], d: 0.05, len: 0.2, amp: 0.25 })] } }),
  knock: E('ambience', PRIO.ambient, { ref: 5, range: 400, gain: 0.5, vars: 4, rate: [0.85, 1.1], wet: 2, recipe: (r) => { const n = 2 + Math.floor(r() * 2), L = []; for (let i = 0; i < n; i++) { const t0 = i * (0.32 + 0.08 * r()); L.push(T({ t0, f0: 140, f1: 110, len: 0.09, d: 0.03, amp: 0.8 }), P({ t0, f: 280, ratios: [1, 2.4], d: 0.08, len: 0.2, amp: 0.4 })); } return { len: n * 0.42 + 0.3, lp: 1800, layers: L }; } }),
  bird_day: E('ambience', PRIO.ambient, { ref: 5, range: 90, gain: 0.3, vars: 6, rate: [0.85, 1.2], recipe: (r) => { const n = 2 + Math.floor(r() * 4), f = 2600 + r() * 1800, L = []; for (let i = 0; i < n; i++) L.push(T({ t0: i * (0.09 + 0.05 * r()), f0: f * (0.9 + 0.2 * r()), f1: f * (1.1 + 0.35 * r()), len: 0.06 + 0.04 * r(), a: 0.005, d: 0.03, amp: 0.6 })); return { len: n * 0.15 + 0.1, layers: L }; } }),
  owl: E('ambience', PRIO.ambient, { ref: 5, range: 160, gain: 0.35, vars: 2, rate: [0.9, 1.05], recipe: { len: 1.3, layers: [V({ f0: 380, f1: 360, v0: 'u', breath: 0.1, len: 0.35, a: 0.03, d: 0.15, q: 14 }), V({ t0: 0.55, f0: 370, f1: 330, v0: 'u', breath: 0.1, len: 0.55, a: 0.05, d: 0.25, q: 14 })] } }),
  ice_creak: E('ambience', PRIO.ambient, { ref: 5, range: 120, gain: 0.4, vars: 3, rate: [0.8, 1.2], wet: 1.6, recipe: { len: 0.9, layers: [C({ f: 1700, rate: 30, rate1: 80, len: 0.5, click: 0.004, jitter: 0.5, amp: 0.5 }), P({ t0: 0.45, f: 900, ratios: [1, 2.3, 4.1], d: 0.15, len: 0.4, amp: 0.4 }), N({ t0: 0.45, filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.03, d: 0.008, amp: 0.4 })] } }),
  bell_far: E('ambience', PRIO.ambient, { ref: 10, range: 600, gain: 0.45, vars: 2, rate: [0.95, 1.02], wet: 2, recipe: { len: 3.5, layers: [P({ f: 196, ratios: BELL, decays: [2.5, 1.4, 0.7, 0.35], len: 3.4, amp: 0.8 })] } }),
  hammer: E('ambience', PRIO.ambient, { ref: 5, range: 120, gain: 0.35, vars: 3, rate: [0.92, 1.08], recipe: { len: 0.4, layers: [P({ f: 1900, ratios: [1, 2.3, 3.4], d: 0.08, len: 0.3, amp: 0.7 }), T({ f0: 300, f1: 220, len: 0.06, d: 0.02, amp: 0.4 })] } }),
  whisper: E('ambience', PRIO.ambient, { ref: 3, range: 30, gain: 0.3, vars: 4, rate: [0.85, 1.15], wet: 1.5, recipe: (r) => ({ len: 1.4, layers: [0, 1, 2].map((i) => V({ t0: i * 0.35 + 0.1 * r(), f0: 100, v0: ['a', 'e', 'o', 'i'][Math.floor(r() * 4)], v1: ['o', 'u', 'a'][Math.floor(r() * 3)], breath: 1, len: 0.3 + 0.2 * r(), a: 0.05, d: 0.15, q: 7, amp: 0.6 })) }) }),
  // ---- the world
  hearth_light: E('effects', PRIO.event, { range: 40, gain: 0.7, vars: 2, recipe: { len: 1.3, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 200, f1: 800, q: 0.8 }, len: 1.2, a: 0.25, d: 0.4, amp: 0.9 }), G({ n: 26, f: 2500, spread: 0.6, t0: 0.3, len: 0.9, grain: 0.004, amp: 0.4 }), T({ f0: 60, len: 1.0, a: 0.3, d: 0.4, amp: 0.3 })] } }),
  ringfall_streak: E('effects', PRIO.event, { ref: 400, range: 30000, gain: 0.5, vars: 2, wet: 0.5, recipe: { len: 2.8, layers: [N({ filter: { type: 'bp', f0: 4000, f1: 800, q: 1.2 }, len: 2.6, a: 1.2, d: 0.3, amp: 0.8 }), G({ n: 20, f: 1800, len: 2.4, grain: 0.01, amp: 0.25 })] } }),
  ringfall_impact: E('effects', PRIO.event, { ref: 600, range: 60000, gain: 1, vars: 2, rate: [0.9, 1.05], wet: 0.8, recipe: { len: 5.5, layers: [T({ f0: 38, f1: 22, len: 5, a: 0.02, d: 1.6, amp: 1 }), N({ color: 'brown', filter: { type: 'lp', f0: 220, q: 0.7 }, len: 5, a: 0.05, d: 1.4, amp: 0.8 }), N({ filter: { type: 'bp', f0: 900, q: 1 }, len: 0.4, d: 0.1, amp: 0.5 }), G({ n: 30, f: 700, t0: 0.5, len: 3.5, grain: 0.04, amp: 0.3, bias: 2 })], drive: 1.4 } }),
  star_iron: E('interface', PRIO.ui, { range: 0, gain: 0.45, vars: 1, recipe: { len: 1.0, layers: [P({ f: 2800, ratios: [1, 1.41, 2.2], d: 0.6, len: 0.9, amp: 0.7 })] } }),
  journey_start: E('interface', PRIO.ui, { range: 0, gain: 0.5, vars: 1, wet: 1.2, recipe: { len: 2.0, layers: [T({ f0: 146.8, wave: 'saw', lp: 900, vib: { hz: 4.5, depth: 0.006 }, len: 1.8, a: 0.3, d: 0.9, amp: 0.5 }), T({ t0: 0.25, f0: 220.2, wave: 'saw', lp: 1100, vib: { hz: 4.7, depth: 0.006 }, len: 1.5, a: 0.3, d: 0.8, amp: 0.35 })] } }),
  journey_day: E('interface', PRIO.ui, { range: 0, gain: 0.4, vars: 1, wet: 1.2, recipe: { len: 2.6, layers: [P({ f: 330, ratios: BELL, decays: [2, 1, 0.5, 0.25], len: 2.5, amp: 0.8 })] } }),
  journey_event: E('interface', PRIO.ui, { range: 0, gain: 0.6, vars: 1, recipe: { len: 1.4, layers: [T({ f0: 60, f1: 40, len: 0.5, d: 0.15, amp: 0.9 }), N({ filter: { type: 'bp', f0: 1200, f1: 600, q: 3 }, len: 0.8, a: 0.05, d: 0.3, amp: 0.4 }), T({ f0: 233, wave: 'saw', lp: 1500, len: 1.0, a: 0.05, d: 0.5, amp: 0.25 }), T({ f0: 247, wave: 'saw', lp: 1500, len: 1.0, a: 0.05, d: 0.5, amp: 0.25 })] } }),
  journey_arrive: E('interface', PRIO.ui, { range: 0, gain: 0.5, vars: 1, wet: 1.2, recipe: { len: 2.5, layers: [293.7, 370, 440].map((f, i) => T({ t0: i * 0.1, f0: f, wave: 'tri', lp: 2000, len: 2.2, a: 0.3, d: 0.9, amp: 0.3 })).concat([P({ f: 587.3, ratios: BELL, decays: [1.5, 0.8, 0.4, 0.2], len: 2.2, amp: 0.4 })]) } }),
  // ---- the interface
  ui_click: E('interface', PRIO.ui, { range: 0, gain: 0.35, vars: 3, rate: [0.96, 1.04], wet: 0, recipe: { len: 0.06, peak: 0.6, layers: [T({ f0: 1900, f1: 1500, len: 0.03, d: 0.008, amp: 0.5 }), N({ filter: { type: 'hp', f0: 4000, q: 0.7 }, len: 0.01, d: 0.003, amp: 0.4 }), T({ f0: 420, len: 0.025, d: 0.008, amp: 0.5 })] } }),
  ui_open: E('interface', PRIO.ui, { range: 0, gain: 0.35, vars: 2, wet: 0, recipe: { len: 0.25, peak: 0.6, layers: [N({ filter: { type: 'bp', f0: 900, f1: 1400, q: 0.9 }, len: 0.18, a: 0.03, d: 0.05, amp: 0.6 }), T({ f0: 220, f1: 200, len: 0.06, d: 0.02, amp: 0.5 })] } }),
  ui_close: E('interface', PRIO.ui, { range: 0, gain: 0.3, vars: 2, wet: 0, recipe: { len: 0.22, peak: 0.6, layers: [N({ filter: { type: 'bp', f0: 1400, f1: 800, q: 0.9 }, len: 0.15, a: 0.01, d: 0.04, amp: 0.6 }), T({ t0: 0.1, f0: 180, f1: 160, len: 0.06, d: 0.02, amp: 0.5 })] } }),
  page_turn: E('interface', PRIO.ui, { range: 0, gain: 0.4, vars: 4, rate: [0.9, 1.1], wet: 0, recipe: { len: 0.4, peak: 0.6, layers: [N({ filter: { type: 'hp', f0: 2500, f1: 1800, q: 0.7 }, len: 0.35, a: 0.08, d: 0.1, am: { hz: 30, depth: 0.6 }, amp: 0.6 }), G({ n: 12, f: 3500, len: 0.3, grain: 0.006, amp: 0.3 }), N({ t0: 0.28, filter: { type: 'bp', f0: 600, q: 1 }, len: 0.08, d: 0.025, amp: 0.4 })] } }),
  quest_accept: E('interface', PRIO.ui, { range: 0, gain: 0.5, vars: 1, wet: 1, recipe: { len: 2.3, peak: 0.7, layers: [P({ f: 293.7, ratios: BELL, decays: [1.6, 1, 0.6, 0.3], len: 2.0, amp: 0.7 }), P({ t0: 0.18, f: 440, ratios: BELL, decays: [1.6, 1, 0.6, 0.3], len: 2.0, amp: 0.6 }), T({ f0: 146.8, wave: 'tri', lp: 800, len: 1.9, a: 0.2, d: 0.8, amp: 0.3 })] } }),
  quest_stage: E('interface', PRIO.ui, { range: 0, gain: 0.4, vars: 1, wet: 1, recipe: { len: 1.3, peak: 0.6, layers: [P({ f: 587.3, ratios: [1, 2, 3.01], d: 0.6, len: 1.2, amp: 0.6 }), P({ t0: 0.1, f: 880, ratios: [1, 2], d: 0.5, len: 1.1, amp: 0.4 })] } }),
  quest_complete: E('interface', PRIO.ui, { range: 0, gain: 0.55, vars: 1, wet: 1, recipe: { len: 3.4, peak: 0.75, layers: [[0, 293.7], [0.12, 349.2], [0.24, 440], [0.4, 587.3]].map(([t0, f]) => P({ t0, f, ratios: BELL, decays: [1.8, 1, 0.5, 0.25], len: 2.9, amp: 0.55 })).concat([T({ f0: 146.8, wave: 'tri', lp: 700, len: 3, a: 0.4, d: 1.2, amp: 0.35 })]) } }),
  quest_fail: E('interface', PRIO.ui, { range: 0, gain: 0.5, vars: 1, wet: 1, recipe: { len: 1.9, peak: 0.65, layers: [T({ f0: 220, f1: 207.7, wave: 'tri', lp: 1200, len: 1.6, a: 0.1, d: 0.7, amp: 0.4 }), T({ f0: 146.8, f1: 138.6, wave: 'tri', lp: 900, len: 1.6, a: 0.1, d: 0.7, amp: 0.4 }), P({ f: 110, ratios: BELL, decays: [1.5, 0.8, 0.4, 0.2], len: 1.8, amp: 0.4 })] } }),
  discover: E('interface', PRIO.ui, { range: 0, gain: 0.5, vars: 1, wet: 1.2, recipe: { len: 3.6, peak: 0.7, layers: [P({ f: 130.8, ratios: [1, 1.48, 2.0, 2.76, 3.9], decays: [3, 2, 1.6, 1, 0.6], len: 3.5, a: 0.01, amp: 0.8 }), N({ filter: { type: 'bp', f0: 600, q: 0.8 }, len: 1.5, a: 0.6, d: 0.5, amp: 0.1 })] } }),
  codex: E('interface', PRIO.ui, { range: 0, gain: 0.35, vars: 2, wet: 0.4, recipe: { len: 0.8, peak: 0.6, layers: [N({ filter: { type: 'hp', f0: 3000, q: 0.7 }, len: 0.4, a: 0.02, am: { hz: 40, depth: 0.8 }, amp: 0.5 }), P({ t0: 0.35, f: 1175, ratios: [1, 2], d: 0.4, len: 0.45, amp: 0.4 })] } }),
});
// creature voices
for (const [type, calls] of Object.entries(VOICE_RECIPES)) {
  for (const call of CALLS) {
    const r = calls[call];
    if (!r) continue;
    BANK[`cv_${type}_${call}`] = E('voices', call === 'idle' ? PRIO.call : call === 'attack' ? PRIO.attack : PRIO.cry, {
      ref: 3, range: 90, gain: 0.75, vars: call === 'idle' ? 3 : 2, rate: [0.92, 1.08], cool: call === 'hurt' ? 0.25 : call === 'idle' ? 2 : 0.5,
      sample: type === 'canine' && call === 'idle' ? 'wolf_howl' : null, sampleDur: 3.4, recipe: r,
    });
  }
}
export const SOUNDS = BANK;
export const SOUND_IDS = Object.keys(BANK);

// ---------------------------------------------------------------- ambience beds
// Loops, mono, made at BED_SR (low: they are textures, not detail) and played
// as two sources (left and right, half a loop apart) so they sound wide.
export const BED_SR = 16000;
const BEDS = {
  grass: { len: 6.5, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 1400, q: 0.5 }, len: 6.5, am: { hz: 0.18, depth: 0.7 }, a: 0, amp: 0.8 }), N({ filter: { type: 'hp', f0: 4500, q: 0.7 }, len: 6.5, am: { hz: 0.27, depth: 0.8 }, amp: 0.4 }), G({ n: 70, f: 3000, spread: 0.5, len: 6.4, grain: 0.02, amp: 0.25 })] },
  cold: { len: 6.5, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 700, f1: 1100, q: 6, lin: true }, len: 6.5, am: { hz: 0.11, depth: 0.7 }, amp: 0.7 }), N({ filter: { type: 'hp', f0: 2500, q: 0.7 }, len: 6.5, am: { hz: 0.3, depth: 0.6 }, amp: 0.5 }), T({ f0: 1240, vib: { hz: 0.3, depth: 0.03 }, len: 6.5, a: 2, amp: 0.04 })] },
  insects: { len: 6, layers: [C({ f: 4300, rate: 55, burst: [0.09, 0.21], len: 6, click: 0.003, amp: 0.6 }), C({ f: 3700, rate: 40, burst: [0.14, 0.3], len: 6, click: 0.004, amp: 0.4 }), C({ f: 5200, rate: 70, burst: [0.05, 0.5], len: 6, click: 0.002, amp: 0.3 }), N({ color: 'pink', filter: { type: 'lp', f0: 400, q: 0.7 }, len: 6, amp: 0.08 })] },
  leaves: { len: 6.5, layers: [G({ n: 140, f: 2500, spread: 0.6, len: 6.4, grain: 0.015, amp: 0.4 }), N({ color: 'pink', filter: { type: 'bp', f0: 900, q: 0.6 }, len: 6.5, am: { hz: 0.2, depth: 0.7 }, amp: 0.5 })] },
  gloam: { len: 7, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 380, f1: 520, q: 8, lin: true }, len: 7, am: { hz: 0.07, depth: 0.6 }, amp: 0.8 }), T({ f0: 55, len: 7, amp: 0.25 }), T({ f0: 55.6, len: 7, amp: 0.25 }), T({ f0: 82.4, len: 7, amp: 0.15 }), N({ filter: { type: 'hp', f0: 5000, q: 0.7 }, len: 7, am: { hz: 4, depth: 0.8 }, amp: 0.08 })] },
  ithrax: { len: 8, layers: [[36.7, 0.35], [37.1, 0.35], [55, 0.25], [73.4, 0.2], [110.4, 0.08], [146.8, 0.05]].map(([f, amp]) => T({ f0: f, vib: { hz: 0.13, depth: 0.004 }, len: 8, amp })) },
  farside: { len: 6, layers: [N({ color: 'brown', filter: { type: 'lp', f0: 90, q: 0.7 }, len: 6, amp: 0.7 }), N({ color: 'pink', filter: { type: 'bp', f0: 200, q: 3 }, len: 6, am: { hz: 0.05, depth: 0.8 }, amp: 0.2 })] },
  village: { len: 7, lp: 1800, layers: (r) => { const L = [N({ color: 'pink', filter: { type: 'bp', f0: 500, q: 0.8 }, len: 7, amp: 0.15 })]; for (let i = 0; i < 46; i++) L.push(V({ t0: r() * 6.6, f0: 110 + r() * 110, f1: 110 + r() * 110, v0: ['a', 'e', 'o', 'uh', 'i'][Math.floor(r() * 5)], v1: ['a', 'e', 'o', 'u'][Math.floor(r() * 4)], breath: 0.35, len: 0.12 + r() * 0.25, a: 0.02, d: 0.1, amp: 0.25 + 0.3 * r() })); return L; } },
  crater: { len: 7, layers: [[82, 0.3], [82.7, 0.3], [123, 0.2], [165.5, 0.12]].map(([f, amp]) => T({ f0: f, len: 7, amp })).concat([P({ f: 1312, ratios: [1, 1.5, 2.2], d: 6, len: 7, a: 2, amp: 0.05 }), N({ filter: { type: 'hp', f0: 4000, q: 0.7 }, len: 7, am: { hz: 0.5, depth: 0.9 }, amp: 0.05 })]) },
  dg_earth: { len: 6, layers: [N({ color: 'brown', filter: { type: 'lp', f0: 150, q: 0.7 }, len: 6, amp: 0.8 }), N({ color: 'pink', filter: { type: 'bp', f0: 300, q: 2 }, len: 6, am: { hz: 0.07, depth: 0.7 }, amp: 0.3 })] },
  dg_founder: { len: 6, layers: [T({ f0: 60, len: 6, amp: 0.2 }), T({ f0: 120.5, len: 6, amp: 0.1 }), N({ color: 'brown', filter: { type: 'lp', f0: 120, q: 0.7 }, len: 6, amp: 0.6 }), N({ filter: { type: 'bp', f0: 1800, q: 10 }, len: 6, am: { hz: 0.1, depth: 0.8 }, amp: 0.05 })] },
  dg_fire: { len: 6, layers: [N({ color: 'brown', filter: { type: 'lp', f0: 80, q: 0.7 }, len: 6, amp: 0.9 }), G({ n: 40, f: 300, spread: 0.5, len: 5.9, grain: 0.05, q: 3, amp: 0.35 }), G({ n: 30, f: 2000, len: 5.9, grain: 0.004, amp: 0.2 })] },
  dg_water: { len: 6.5, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 500, q: 1 }, len: 6.5, am: { hz: 0.3, depth: 0.8 }, amp: 0.6 }), N({ color: 'brown', filter: { type: 'lp', f0: 140, q: 0.7 }, len: 6.5, amp: 0.5 })] },
  dg_metal: { len: 6, layers: [T({ f0: 98, len: 6, amp: 0.2 }), T({ f0: 98.8, len: 6, amp: 0.2 }), P({ f: 734, ratios: [1, 1.31, 1.77], d: 5, len: 6, a: 1.5, amp: 0.06 }), N({ color: 'brown', filter: { type: 'lp', f0: 120, q: 0.7 }, len: 6, amp: 0.5 })] },
  ks_saal: { len: 7, layers: [N({ color: 'pink', filter: { type: 'bp', f0: 420, q: 1 }, len: 7, am: { hz: 0.22, depth: 0.85 }, amp: 0.6 }), T({ f0: 49, len: 7, amp: 0.3 }), T({ f0: 73.5, len: 7, amp: 0.12 }), N({ color: 'brown', filter: { type: 'lp', f0: 130, q: 0.7 }, len: 7, amp: 0.4 })] },
  ks_oumbra: { len: 6, layers: [G({ n: 220, f: 3000, spread: 0.7, len: 5.9, grain: 0.003, amp: 0.25 }), V({ f0: 41, v0: 'o', v1: 'u', growl: 0.9, growlHz: 9, breath: 0.4, size: 0.5, len: 6, a: 0, amp: 0.5 }), T({ f0: 61.7, len: 6, amp: 0.15 })] },
  ks_ithrax: { len: 7, layers: [[1318.5, 0.05], [1323.5, 0.05], [1975.5, 0.025], [659.3, 0.06]].map(([f, amp]) => T({ f0: f, vib: { hz: 0.2, depth: 0.002 }, len: 7, amp })).concat([N({ filter: { type: 'hp', f0: 6000, q: 0.7 }, len: 7, am: { hz: 0.15, depth: 0.9 }, amp: 0.05 }), N({ color: 'brown', filter: { type: 'lp', f0: 100, q: 0.7 }, len: 7, amp: 0.3 })]) },
  ks_hollow: { len: 6, layers: [N({ color: 'brown', filter: { type: 'lp', f0: 60, q: 0.7 }, len: 6, amp: 0.5 })] },
};
export const BED_IDS = Object.keys(BEDS);
export function bedRecipe(id, rng) {
  const b = BEDS[id];
  if (!b) return null;
  return { len: b.len, lp: b.lp, peak: 0.8, layers: typeof b.layers === 'function' ? b.layers(rng) : b.layers };
}

// A sound's recipe for variant v (rng seeded per id and variant).
export function recipeOf(id, rng, v = 0) {
  const s = BANK[id];
  if (!s) return null;
  return typeof s.recipe === 'function' ? s.recipe(rng, v) : s.recipe;
}

// A stable seed per id and variant (FNV-1a).
export function seedOf(id, v = 0) {
  let h = 2166136261 >>> 0;
  const s = `${id}#${v}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h || 1;
}

// ---------------------------------------------------------------- choosing sounds from the game
// The mineral ids (minerals.js MineralId; tests check these match).
export const M = { SOIL: 1, SAND: 2, GRAVEL: 3, CLAY: 4, ICE: 17, PEAT: 18, ASH: 19, SALT: 21, ORE_FIRST: 13, ORE_LAST: 14, COAL: 22, GOLD: 23, PLACER_GOLD: 24, SILVER: 25, ORICHALCUM: 29, STAR_IRON: 30, GLOAMSTONE: 31, BLOOD_AMBER: 32, DROWNED_SILVER: 33 };
const ORES = new Set([13, 14, 22, 23, 25, 28, 29, 30, 31, 33]);
export const isOre = (m) => ORES.has(m);

// The footstep surface. g: { kind (footprints.js: soil, mud, snow, sand, wet,
// wood, rock, or null), mineral, onStructure, inWater, snow (0..1 surface snow),
// dungeon (the kind you are inside, or null), style ('founder' | 'barrow' |
// null: the dungeon's build), biome (atlas), structureMetal (a grate or iron
// floor under you) }.
export function surfaceFor(g = {}) {
  if (g.inWater) return 'water';
  if (g.structureMetal) return 'metal';
  if (g.onStructure) return g.kind === 'snow' ? 'snow' : 'wood';
  if (g.dungeon) return g.style === 'barrow' ? (g.kind === 'mud' ? 'mud' : 'dirt') : 'stone';
  switch (g.kind) {
    case 'snow': return 'snow';
    case 'mud': return 'mud';
    case 'wet': return 'mud';
    case 'sand': return 'sand';
    case 'wood': return 'wood';
    case 'soil': {
      if (g.mineral === M.GRAVEL) return 'gravel';
      const grassy = g.biome === 'forest' || g.biome === 'downs' || g.biome === 'wetland' || g.biome === undefined || g.biome === null;
      return grassy ? 'grass' : 'dirt';
    }
    default:
      if (g.mineral === M.ICE) return 'snow';
      if (g.mineral === M.GRAVEL || g.mineral === M.ASH) return 'gravel';
      return 'rock';
  }
}

// A step: the surface's sound, louder and a little higher when running, with a
// cloth rustle (and mail, if worn) on some steps.
export function stepSound(surface, running = false, out = { id: '', gain: 1, rate: 1 }) {
  out.id = `step_${SURFACES.includes(surface) ? surface : 'dirt'}`;
  out.gain = running ? 1.3 : 1;
  out.rate = running ? 1.06 : 1;
  return out;
}

// Landing: the fall speed (m/s, downward) when you touch the ground -> the sound
// and its loudness, or null for a step-sized drop. On Talveno (7.8 m/s2), 2.5
// m/s is a 0.4 m drop, 6 m/s 2.3 m and 9 m/s 5.2 m.
export const LAND = { SOFT: 2.5, HARD: 6, HEAVY: 9 };
export function landingFor(v) {
  if (!(v >= LAND.SOFT)) return null;
  if (v >= LAND.HEAVY) return { id: 'land_heavy', gain: Math.min(1, 0.75 + (v - LAND.HEAVY) * 0.05) };
  if (v >= LAND.HARD) return { id: 'land_hard', gain: 0.7 + 0.3 * (v - LAND.HARD) / (LAND.HEAVY - LAND.HARD) };
  return { id: 'land_soft', gain: 0.45 + 0.5 * (v - LAND.SOFT) / (LAND.HARD - LAND.SOFT) };
}

// The heartbeat at low health: null above 35; else beats a minute (70 at 35
// health up to 140 near death, faster in a fight) and loudness.
export function heartbeatFor(health, fighting = false) {
  if (!(health < 35) || health <= 0) return null;
  const x = 1 - health / 35;
  const bpm = Math.min(160, 70 + 70 * x + (fighting ? 15 : 0));
  return { bpm, interval: 60 / bpm, gain: 0.35 + 0.65 * x };
}

// Breathing when tired: fatigue 0..100 (bodymath.js), whether you are running
// and for how long (s). Returns null (no breath heard) or { interval (s per
// breath, in and out), gain }.
export function breathFor(fatigue = 0, running = false, runS = 0) {
  const tired = Math.max(0, (fatigue - 55) / 45);
  const winded = running ? Math.min(1, Math.max(0, (runS - 5) / 12)) : 0;
  const k = Math.max(tired, winded);
  if (k <= 0.02) return null;
  return { interval: 3.4 - 1.6 * k, gain: 0.35 + 0.65 * k };
}

// Digging: main.js's kind ('soil' shovel or hands, 'rock' pick, 'wood' axe,
// 'rite' the Earth Rite) and the mineral there -> the sound.
export function digSound(kind, mineral) {
  if (kind === 'rite') return 'dig_rite';
  if (kind === 'wood') return 'chop';
  if (mineral === M.ICE) return 'dig_ice';
  if (isOre(mineral)) return 'dig_ore';
  if (kind === 'rock') return mineral === M.SAND || mineral === M.SALT ? 'dig_sand' : mineral === M.SOIL || mineral === M.CLAY || mineral === M.PEAT ? 'dig_soil' : 'dig_stone';
  if (mineral === M.SAND || mineral === M.SALT || mineral === M.ASH) return 'dig_sand';
  if (mineral > 4 && mineral !== M.PEAT && !isOre(mineral)) return 'dig_stone';
  return 'dig_soil';
}

// Weapons (weaponmath.js specs: blow 'swing' | 'thrust' | 'shoot' | 'sling',
// kg, edge, cls, mat).
export function swingSound(w) {
  if (!w) return { id: 'whoosh_light', rate: 1, gain: 0.8 };
  const kg = w.kg || 1;
  const id = w.edge === 'blunt' || w.cls === 'fist' ? (kg > 1.5 ? 'whoosh_heavy' : 'whoosh_blunt') : kg > 1.6 ? 'whoosh_heavy' : 'whoosh_light';
  return { id, rate: Math.max(0.75, Math.min(1.2, 1.12 - 0.08 * kg)), gain: w.cls === 'fist' ? 0.5 : Math.min(1, 0.65 + 0.12 * kg) };
}
export function drawSound(w) {
  if (!w || w.cls === 'fist') return null;
  if (w.blow === 'shoot') return 'draw_wood';
  if (w.blow === 'sling') return 'draw_wood';
  if (w.mat === 'wood' || w.mat === 'stone' || w.mat === 'bone') return 'draw_wood';
  return 'draw_blade';
}
export function blockSound(w) {
  if (!w) return 'block_wood';
  return w.mat === 'wood' || w.mat === 'stone' || w.mat === 'bone' || w.cls === 'fist' ? 'block_wood' : 'parry';
}

// Dungeon events (dungeons.js onEvent) -> sound id, or null.
export function dungeonEventSound(ev, style = 'founder') {
  if (!ev) return null;
  switch (ev.type) {
    case 'door_opened': return ev.how === 'word' || ev.how === 'seal' || ev.how === 'cant' ? 'seal_open' : style === 'barrow' ? 'door_wood' : 'door_stone';
    case 'chest_opened': return 'chest_open';
    case 'key_taken': return 'key_take';
    case 'word_learned': return 'word_learned';
    case 'keystone_relit': return 'lever';
    case 'relic_taken': return 'relic_taken';
    case 'boss_killed': return 'boss_fall';
    case 'trap': return ev.kind === 'plate' ? 'trap_stones' : ev.kind === 'pit' ? 'trap_pit' : ev.kind === 'vent' ? 'trap_vent' : 'trap_click';
    case 'discovered': return 'discover';
    default: return null;
  }
}

// Quests (quests.js onEvent types) -> a stinger.
export function questEventSound(ev) {
  if (!ev) return null;
  return { started: 'quest_accept', stage: 'quest_stage', objective: 'quest_stage', done: 'quest_complete', failed: 'quest_fail', codex: 'codex' }[ev.type] || null;
}

// Journeys (roads.js onEvent types) -> a sound.
export function roadEventSound(ev) {
  if (!ev) return null;
  return { journey_start: 'journey_start', journey_day: 'journey_day', journey_event: 'journey_event', arrived: 'journey_arrive', lit: 'hearth_light', star_iron: 'star_iron', bounty_accepted: 'quest_accept', crater_seen: 'discover' }[ev.type] || null;
}
