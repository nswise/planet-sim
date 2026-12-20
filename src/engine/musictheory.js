// MUSIC THEORY (pure): the modes the score is written in, how a scale degree
// becomes a pitch, the Nail's five-note theme, and the small text notation the
// phrases are written in (MUSIC.md). No browser, no WebAudio: tests/music.test.mjs.
//
// Modes are the old church modes as semitone steps from the tonic:
//   Aeolian (natural minor)  0 2 3 5 7 8 10   the Watched side, the road
//   Phrygian (minor, flat 2) 0 1 3 5 7 8 10   the Far Side, the deep, combat
//   Locrian (flat 2, flat 5) 0 1 3 5 6 8 10   the Choir: the diminished fifth
//                                              (tritone) is its signature
// Pitches are equal-tempered MIDI notes, A4 = MIDI 69 = 440 Hz (ISO 16).

export const MODES = {
  aeolian:  [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  locrian:  [0, 1, 3, 5, 6, 8, 10],
};

// The Nail's theme, as scale degrees (0 = tonic) and lengths in beats: up a
// third, a step back, up to the fifth, then driven down an octave below the
// start, like a nail struck home. It returns in every cue, recoloured by the
// cue's mode (in Phrygian the step is a flat 2, in Locrian the fifth is a
// tritone, which is how the Choir hears it).
export const NAIL_THEME = Object.freeze({
  degrees: Object.freeze([0, 2, 1, 4, -7]),
  beats: Object.freeze([1.5, 0.5, 1, 1, 4]),
});

// Semitones from the tonic for a scale degree (any integer: 7 is the octave
// above, -1 the 7th below). acc: +1 sharpens, -1 flattens (chromatic colour).
export function degreeSemis(degree, mode = 'aeolian', acc = 0) {
  const steps = MODES[mode] || MODES.aeolian;
  const oct = Math.floor(degree / 7);
  const idx = degree - oct * 7;
  return steps[idx] + 12 * oct + acc;
}
export const degreeToMidi = (root, degree, mode, acc = 0) => root + degreeSemis(degree, mode, acc);
export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Is a MIDI note inside the mode on this root (any octave)?
export function inMode(midi, root, mode) {
  const pc = (((midi - root) % 12) + 12) % 12;
  return (MODES[mode] || MODES.aeolian).includes(pc);
}

// Phrase notation: space-separated tokens "degree:beats", "r:beats" for a rest.
// A degree may end in + or - (sharpen or flatten one semitone) and may carry a
// velocity after a second colon: "4:2:0.6". Example, the Nail theme:
//   "0:1.5 2:0.5 1:1 4:1 -7:4"
// Returns [{ beat, beats, degree, acc, vel }] (rests leave a gap) and the total
// length in beats as .beats on the array. Bad tokens throw (the score is data
// written by hand, so a typo must fail the tests, not play silence).
export function parsePhrase(text) {
  const out = [];
  let beat = 0;
  const toks = String(text).trim().split(/\s+/).filter(Boolean);
  for (const tok of toks) {
    const m = /^(r|-?\d+)([+-]?):(\d*\.?\d+)(?::(\d*\.?\d+))?$/.exec(tok);
    if (!m) throw new Error(`bad phrase token "${tok}"`);
    const beats = +m[3];
    if (!(beats > 0)) throw new Error(`bad length in "${tok}"`);
    if (m[1] !== 'r') {
      const vel = m[4] !== undefined ? +m[4] : 0.8;
      if (!(vel > 0 && vel <= 1)) throw new Error(`bad velocity in "${tok}"`);
      out.push({ beat, beats, degree: +m[1], acc: m[2] === '+' ? 1 : m[2] === '-' ? -1 : 0, vel });
    }
    beat += beats;
  }
  out.beats = beat;
  return out;
}

// The Nail theme as a phrase string, transposed by `shift` degrees.
export function themePhrase(shift = 0, vel = 0.8) {
  return NAIL_THEME.degrees.map((d, i) => `${d + shift}:${NAIL_THEME.beats[i]}:${vel}`).join(' ');
}

// A chord on a scale degree: stacked thirds within the mode (triad, or with
// the 7th / 9th). Returns degrees.
export function chordDegrees(rootDeg, kind = 'triad') {
  if (kind === 'fifth') return [rootDeg, rootDeg + 4];
  if (kind === 'seventh') return [rootDeg, rootDeg + 2, rootDeg + 4, rootDeg + 6];
  if (kind === 'add9') return [rootDeg, rootDeg + 2, rootDeg + 4, rootDeg + 8];
  return [rootDeg, rootDeg + 2, rootDeg + 4];
}

// A small seeded random generator (mulberry32) so a cue's passages can be
// replayed in tests; the browser seeds it from the clock.
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (rng, arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
export const between = (rng, lo, hi) => lo + (hi - lo) * rng();
