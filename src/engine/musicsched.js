// MUSIC SCHEDULER (pure): when notes are handed to WebAudio, how cues fade into
// each other, which cue the game state asks for, and the voice cap. No
// browser: tests/music.test.mjs.
//
// Timing: notes are never started by a timer. A wake-up (the frame, or a 50 ms
// interval when frames stop) asks each Sequencer for every note that starts
// within the next `ahead` seconds and those are scheduled on the AudioContext's
// own clock, which is sample-exact ("A Tale of Two Clocks", C. Wilson, 2013:
// a coarse JavaScript timer + look-ahead + audio-clock start times). The
// look-ahead grows with the gap between wake-ups (a background tab wakes
// about once a second), and a sequencer that fell far behind (a hidden tab)
// skips ahead instead of playing a burst of late notes.

import { buildPassage } from './musicscore.js';

export const LOOKAHEAD_S = 0.25;   // normal look-ahead
export const MAX_AHEAD_S = 2.0;    // never further (cue changes must still be quick)
export const LATE_S = 0.05;        // a note this late is dropped, not played late
export const WAKE_MS = 50;         // the fallback wake-up when frames stop

// The look-ahead for a gap (s) between wake-ups: 1.5x the gap, 0.25..2 s.
export function lookaheadFor(gapS) {
  const a = 1.5 * (gapS > 0 ? gapS : 0);
  return a < LOOKAHEAD_S ? LOOKAHEAD_S : a > MAX_AHEAD_S ? MAX_AHEAD_S : a;
}

// Plays one cue: builds passages as needed and emits notes inside the window.
// ctxFn() -> { heardTier } is read when a passage is built.
export class Sequencer {
  constructor(cueId, startT, rng, ctxFn = null) {
    this.cue = cueId;
    this.rng = rng;
    this.ctxFn = ctxFn;
    this.cursor = startT;          // when the next passage starts (audio-clock s)
    this.base = startT;            // when the current passage started
    this.queue = [];
    this.qi = 0;
    this.passageIndex = 0;
    this.sinceTheme = 0;
    this.ended = false;
    this.stopped = false;
    this.lastEnd = startT;         // when the last emitted note ends
    this.skipped = 0;
    this.emitted = 0;
    this.passage = null;           // the current passage's name
  }

  _next(now) {
    if (this.cursor < now - 1) { this.cursor = now + 0.1; this.skipped++; }   // fell far behind: start fresh
    const c = this.ctxFn ? this.ctxFn() : null;
    const p = buildPassage(this.cue, this.rng, {
      passageIndex: this.passageIndex, heardTier: c ? c.heardTier : 0, sinceTheme: this.sinceTheme,
    });
    if (!p) { this.ended = true; return false; }
    this.passageIndex++;
    this.sinceTheme = p.theme ? 0 : this.sinceTheme + 1;
    this.queue = p.events; this.qi = 0;
    this.base = this.cursor;
    this.cursor += p.len;
    this.passage = p.name;
    return true;
  }

  // emit(note, startTime) for each note starting before now + ahead.
  // Returns how many notes were emitted.
  pump(now, ahead, emit) {
    if (this.stopped) return 0;
    let n = 0;
    for (;;) {
      if (this.qi >= this.queue.length) {
        if (this.ended || this.cursor > now + ahead) break;
        if (!this._next(now)) break;
        continue;
      }
      const ev = this.queue[this.qi];
      const t = this.base + ev.t;
      if (t > now + ahead) break;
      this.qi++;
      if (t < now - LATE_S) { this.skipped++; continue; }
      const end = t + ev.dur;
      if (end > this.lastEnd) this.lastEnd = end;
      emit(ev, t);
      n++;
    }
    this.emitted += n;
    return n;
  }

  // Has a non-looping cue finished and rung out (plus `tail` s of reverb)?
  done(now, tail = 3) {
    return this.ended && this.qi >= this.queue.length && now > this.lastEnd + tail;
  }
}

// ---------------------------------------------------------------- fades
// Equal-power crossfade: the outgoing cue follows cos, the incoming sin, so
// the summed power stays constant (cos^2 + sin^2 = 1) and the middle does not
// dip as a linear crossfade does (-3 dB instead of -6 dB at the midpoint).
export const fadeInAt = (x) => Math.sin((x < 0 ? 0 : x > 1 ? 1 : x) * Math.PI / 2);
export const fadeOutAt = (x) => Math.cos((x < 0 ? 0 : x > 1 ? 1 : x) * Math.PI / 2);

// A gain curve from v0 to v1 in n points with the equal-power shape, written
// into `out` (reused; setValueCurveAtTime copies it). Monotone.
export function fadeCurve(v0, v1, n = 64, out = null) {
  const c = out && out.length === n ? out : new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = n > 1 ? i / (n - 1) : 1;
    c[i] = v1 >= v0 ? v0 + (v1 - v0) * fadeInAt(x) : v1 + (v0 - v1) * fadeOutAt(x);
  }
  return c;
}

// How long a change into `to` fades (s): the urgent ones are quick.
export function fadeSeconds(from, to) {
  if (to === 'combat') return 1.5;
  if (to === 'wink') return 3;
  if (to === 'victory') return 0.5;
  if (from === 'combat') return 5;
  if (from === 'title' || from === 'intro') return 3;
  return 6;
}

// ---------------------------------------------------------------- cue choice
// The game state the music reads (each guarded in music.js):
//   watched: 0 Far Side .. 1 Watched side (heard.js watchedShare of up.x)
//   sunDot: the sun's height (sine), negative at night
//   eclRed: the Wink's red, 0..1 (main.js eclRed)
//   cave: 0..1 (main.js caveShade; dungeons are carved caves)
//   hostile: hostile creatures near and fighting (count)
//   alt: metres above the ground
export const COMBAT = { HOLD_S: 9, RISE_S: 1.5, NEAR_M: 60 };

// The cue the state asks for, with hysteresis around the current cue `cur`
// (enter and leave thresholds differ, so standing on an edge does not flap).
export function chooseCue(s, cur = null, combatLevel = 0) {
  if ((s.hostile > 0) || combatLevel > 0.02) return 'combat';
  const caveIn = cur === 'dungeon' ? 0.35 : 0.6;
  const winkIn = cur === 'wink' ? 0.1 : 0.25;
  if ((s.eclRed || 0) > winkIn && (s.cave || 0) < caveIn) return 'wink';
  if ((s.cave || 0) > caveIn) return 'dungeon';
  const farIn = cur === 'farside' ? 0.45 : 0.3;
  if ((s.watched === undefined ? 1 : s.watched) < farIn) return 'farside';
  const nightIn = cur === 'night' ? 0.02 : -0.06;
  if ((s.sunDot === undefined ? 1 : s.sunDot) < nightIn) return 'night';
  return 'explore';
}

// Wanted cue -> playing cue, with a dwell (a new wish must hold this long) and
// the combat level (rises over 1.5 s when a hostile creature is near and
// fighting, falls linearly to nothing over 9 s after the last one).
export class CueDirector {
  constructor() {
    this.cue = null;
    this.t = 0;
    this.since = 0;          // s in the current cue
    this.wish = null;
    this.wishT = 0;          // s the wish has held
    this.combat = 0;
    this.lastHostileT = -1e9;
  }
  static dwellFor(to, from) {
    if (from === null) return 0.5;                 // the first cue comes almost at once
    if (to === 'combat') return 0.4;
    if (to === 'wink') return 1.5;
    if (from === 'combat') return 1;
    return 3;
  }
  update(dt, s) {
    this.t += dt; this.since += dt;
    if (s.hostile > 0) {
      this.lastHostileT = this.t;
      this.combat = Math.min(1, this.combat + dt / COMBAT.RISE_S);
    } else {
      const fall = 1 - (this.t - this.lastHostileT) / COMBAT.HOLD_S;
      this.combat = Math.max(0, Math.min(this.combat, fall));
    }
    const want = chooseCue(s, this.cue, this.combat);
    if (want === this.cue) { this.wish = null; this.wishT = 0; return false; }
    if (want !== this.wish) { this.wish = want; this.wishT = 0; }
    this.wishT += dt;
    const urgent = want === 'combat' || want === 'wink';
    const minHold = this.cue === null || urgent || this.cue === 'combat' ? 0 : 8;   // beds hold 8 s at least
    if (this.wishT >= CueDirector.dwellFor(want, this.cue) && this.since >= minHold) {
      this.cue = want; this.since = 0; this.wish = null; this.wishT = 0;
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- voices
// A fixed cap on notes sounding at once (each note is 2-5 short-lived nodes).
// tryAdd(start, end) -> false when full at `start` (the note is skipped).
export const MAX_VOICES = 32;
export class VoiceCounter {
  constructor(max = MAX_VOICES) {
    this.ends = new Float64Array(max);
    this.n = 0;
    this.peak = 0;
    this.dropped = 0;
  }
  active(t) {
    let w = 0;
    for (let i = 0; i < this.n; i++) if (this.ends[i] > t) this.ends[w++] = this.ends[i];
    this.n = w;
    return w;
  }
  tryAdd(start, end) {
    if (this.active(start) >= this.ends.length) { this.dropped++; return false; }
    this.ends[this.n++] = end;
    if (this.n > this.peak) this.peak = this.n;
    return true;
  }
}

// The music bus level under a duck (0 = none, 1 = silent).
export const duckGain = (amount) => 1 - (amount < 0 ? 0 : amount > 1 ? 1 : amount);

// How long a note sounds after its written length (s): its release tail, as
// musicsynth.js plays it (the drums have fixed lengths). Used for the voice cap.
export const RELEASE_S = { pad: 3, sub: 2, lead: 1.5, bell: 5, pluck: 1.2, choir: 2.5 };
export function noteEnd(inst, t, dur) {
  if (inst === 'drum') return t + 1.1;
  if (inst === 'drumhi') return t + 0.35;
  return t + dur + (RELEASE_S[inst] || 1);
}
