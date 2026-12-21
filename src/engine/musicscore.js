// MUSIC SCORE (pure): the cues of the original score, written as data, and the
// passage builder that turns a cue into timed notes (MUSIC.md has what plays
// when and how to add a cue). No browser: tests/music.test.mjs.
//
// Two kinds of cue:
//   - 'composed': a fixed piece in sections (the title theme, the intro, the
//     victory sting). Each passage is one section; it loops or ends.
//   - 'bed': generative ambience for play. Each passage picks a chord
//     progression, a pad under it, and some of the cue's melodic voices; the
//     Nail theme returns at least every few passages; then, usually, a long
//     rest. Silence is part of the score: explore beds play in passages with
//     rests between, not wall to wall.
//
// Instruments (musicsynth.js): pad (low drone pad, slow filter), sub (sine
// under the pad), lead (glass/bowed FM lead), bell (muted bell, for Saal),
// pluck (plucked string), choir (formant "ah" pad, for the Choir), drum (deep
// taiko-like drum) and drumhi (small high drum).
//
// A passage's notes: { t, dur (s), inst, midi, vel (0..1), bus ('deck'|'perc') }.
// 'perc' notes go to the combat percussion layer, whose level follows the fight.

import { degreeToMidi, parsePhrase, chordDegrees, themePhrase, NAIL_THEME, pick, between } from './musictheory.js';

export const CUE_IDS = ['title', 'intro', 'explore', 'night', 'wink', 'combat', 'dungeon', 'farside', 'victory', 'journey'];   // ROADS hook: 'journey'
export const INSTRUMENTS = ['pad', 'sub', 'lead', 'bell', 'pluck', 'choir', 'drum', 'drumhi'];

const THEME = themePhrase(0);

// ---------------------------------------------------------------- composed cues
// Sections: chords (one chord root degree per bar of 4 beats), an optional
// mode for the section, a pad ('triad' | 'fifth' | 'add9' | 'seventh' | null),
// and layers: { inst, oct (semitones from the cue's root), phrase (string or
// list of strings: absolute degrees) | arp (degrees from each bar's chord root,
// every `step` beats) | chord (sustained chord per bar) | drums (16 steps per
// bar: X accent, x hit, . rest) }.
export const CUES = {
  // Title theme: D Aeolian, 56 beats a minute, 35 bars = 150 s, loops on the
  // pad's held tonic. A: Saal's bell under the drone. B: the Nail theme on the
  // glass lead. C: the Choir, in Phrygian, over a diminished chord. D: the
  // theme high with choir and soft drums. E: coda, the theme on a lone string.
  title: {
    kind: 'composed', mode: 'aeolian', root: 50, bpm: 56, loop: true,
    sections: [
      { name: 'saal', chords: '0 0 5 5 3 4', pad: 'fifth', padVel: 0.42,
        layers: [
          { inst: 'sub', oct: -24, phrase: '0:8:0.5 5:8:0.45 3:4:0.45 4:4:0.45' },
          { inst: 'bell', oct: 0, phrase: '0:4:0.7 0:4:0.45 -2:4:0.6 -2:4:0.4 -4:4:0.6 -3:4:0.55' },
        ] },
      { name: 'nail', chords: '0 0 5 5 3 3 4 4', pad: 'triad', padVel: 0.4,
        layers: [
          { inst: 'lead', oct: 12, phrase: `${THEME} r:1 2:1 4:1 5:1 4:3 2:1 ${themePhrase(3)} 4:2 6:1 4:1 3:2 1:2` },
          { inst: 'pluck', oct: 0, arp: '0 4 7 4', step: 1, vel: 0.32 },
          { inst: 'bell', oct: 0, phrase: '0:16:0.45 -4:16:0.4' },
        ] },
      { name: 'choir', chords: '0 1 0 6 0 1 3 4', mode: 'phrygian', pad: 'fifth', padVel: 0.36,
        layers: [
          { inst: 'choir', oct: 0, chord: 'triad', vel: 0.5 },
          { inst: 'pluck', oct: 0, arp: '0 2 4 2', step: 0.5, vel: 0.28 },
          { inst: 'bell', oct: 0, phrase: '0:16:0.55 0:16:0.45' },
          { inst: 'sub', oct: -24, phrase: '0:32:0.4' },
        ] },
      { name: 'rise', chords: '0 5 3 4 0 0', pad: 'triad', padVel: 0.45,
        layers: [
          { inst: 'lead', oct: 12, phrase: `${themePhrase(7, 0.85)} ${themePhrase(5, 0.8)} 4:2 2:1 1:1 0:4` },
          { inst: 'choir', oct: 0, chord: 'triad', vel: 0.42 },
          { inst: 'drum', oct: 0, drums: 'X.......x.......', vel: 0.38 },
          { inst: 'sub', oct: -24, phrase: '0:4:0.5 5:4:0.45 3:4:0.45 4:4:0.5 0:8:0.5' },
        ] },
      { name: 'coda', chords: '0 0 5 5 3 4 0', pad: 'fifth', padVel: 0.34,
        layers: [
          { inst: 'pluck', oct: 0, phrase: `r:8 ${themePhrase(0, 0.5)} r:12` },
          { inst: 'bell', oct: 0, phrase: '0:16:0.5 -4:8:0.4 0:4:0.35' },
          { inst: 'lead', oct: 12, phrase: 'r:20 4:4:0.35 2:4:0.3' },
        ] },
    ],
  },

  // The intro (about 60 s in engine, from the rings down to the waystation):
  // the bell and the drone, the theme on the bowed lead, the Choir rising.
  // It does not loop; it ends in silence until the next cue is asked for.
  intro: {
    kind: 'composed', mode: 'aeolian', root: 50, bpm: 56, loop: false,
    sections: [
      { name: 'rings', chords: '0 0 5 4', pad: 'fifth', padVel: 0.38,
        layers: [
          { inst: 'bell', oct: 0, phrase: '0:8:0.6 -2:4:0.5 -3:4:0.5' },
          { inst: 'sub', oct: -24, phrase: '0:16:0.45' },
        ] },
      { name: 'descent', chords: '0 0 5 5 3 4', pad: 'triad', padVel: 0.38,
        layers: [
          { inst: 'lead', oct: 12, phrase: `${THEME} r:4 4:3 3:1 2:4 1:4` },
          { inst: 'pluck', oct: 0, arp: '0 4 7 9', step: 1, vel: 0.26 },
        ] },
      { name: 'waystation', chords: '0 1 0 0', mode: 'phrygian', pad: 'fifth', padVel: 0.32,
        layers: [
          { inst: 'choir', oct: 0, chord: 'triad', vel: 0.45 },
          { inst: 'bell', oct: 0, phrase: '0:8:0.5 0:8:0.35' },
        ] },
    ],
  },

  // Victory sting (~10 s, once): the theme lifted, ending up an octave instead
  // of driven down, on a major chord (a raised third: the old "Picardy third").
  victory: {
    kind: 'composed', mode: 'aeolian', root: 50, bpm: 72, loop: false, sting: true,
    sections: [
      { name: 'sting', chords: '0 0 0', pad: null,
        layers: [
          { inst: 'lead', oct: 12, phrase: '0:1:0.8 2:1:0.8 1:1:0.8 4:1:0.85 7:6:0.9 r:2' },
          { inst: 'pad', oct: -12, phrase: ['r:4 0:8:0.5', 'r:4 2+:8:0.45', 'r:4 4:8:0.45'] },
          { inst: 'bell', oct: 0, phrase: 'r:4 0:8:0.7' },
          { inst: 'drum', oct: 0, drums: 'X...............', vel: 0.6 },
        ] },
    ],
  },

  // ------------------------------------------------------------------ beds
  // progressions: chord root degrees, each chordBeats long. voices: melodic
  // voices, each with a chance per passage and motifs (degrees from the root
  // of the chord they start on). theme: who plays the Nail theme and how often
  // (maxGap: passages without it at most). choir: 'heard' adds Choir voices as
  // the Heard meter rises (tierProb per tier 0..4); always: true sings anyway.
  // rest: seconds of silence after a passage, with restProb.

  // The Watched side by day: D Aeolian, slow, open.
  explore: {
    kind: 'bed', mode: 'aeolian', root: 50, bpm: 60, chordBeats: 8,
    progressions: [[0, 5, 3, 4], [0, 3, 5, 4], [0, 6, 5, 0], [0, 5, 6, 4]],
    pad: { kind: 'triad', oct: -12, vel: 0.4 },
    voices: [
      { inst: 'pluck', oct: 0, prob: 0.5, motifs: ['0:1 2:1 4:2 2:2 r:2', '4:1.5 3:0.5 2:2 0:4', '0:0.5 4:0.5 7:1 4:2 r:4', '2:2 1:1 0:1 -1:4'] },
      { inst: 'lead', oct: 12, prob: 0.35, motifs: ['4:3 5:1 4:4', '2:2 4:2 3:4', '7:4 6:2 4:2'] },
      { inst: 'bell', oct: 0, prob: 0.2, motifs: ['0:8:0.45', '-3:8:0.4'] },
    ],
    theme: { inst: 'lead', oct: 12, prob: 0.3, maxGap: 3, atChord: 1 },
    choir: { mode: 'heard', oct: 0, tierProb: [0, 0.2, 0.4, 0.65, 0.9], vel: 0.32 },
    rest: [8, 30], restProb: 0.8,
  },

  // The Watched side at night, under giantshine: A Aeolian, slower, high glass.
  night: {
    kind: 'bed', mode: 'aeolian', root: 45, bpm: 50, chordBeats: 8,
    progressions: [[0, 6, 5, 6], [0, 3, 0, 4], [0, 5, 3, 0]],
    pad: { kind: 'add9', oct: -12, vel: 0.34 },
    voices: [
      { inst: 'lead', oct: 24, prob: 0.45, motifs: ['4:4 2:4', '7:2 6:2 4:4', '2:3 4:1 1:4'] },
      { inst: 'bell', oct: 12, prob: 0.35, motifs: ['0:4:0.4 4:4:0.35', '2:8:0.35'] },
      { inst: 'pluck', oct: 12, prob: 0.2, motifs: ['0:1:0.4 4:1:0.35 7:2:0.35 r:4'] },
    ],
    theme: { inst: 'bell', oct: 12, prob: 0.3, maxGap: 3, atChord: 2 },
    choir: { mode: 'heard', oct: 0, tierProb: [0, 0.25, 0.45, 0.7, 0.95], vel: 0.3 },
    rest: [12, 40], restProb: 0.85,
  },

  // The Far Side: C Phrygian, sparse and low; no giantshine, and the Choir
  // cannot see you here, so no Choir voices.
  farside: {
    kind: 'bed', mode: 'phrygian', root: 48, bpm: 44, chordBeats: 8,
    progressions: [[0, 1, 0, 6], [0, 1, 3, 1], [0, 6, 5, 1]],
    pad: { kind: 'fifth', oct: -12, vel: 0.4 },
    sub: { oct: -24, vel: 0.34 },
    voices: [
      { inst: 'bell', oct: 0, prob: 0.35, motifs: ['0:8:0.35', '1:8:0.3'] },
      { inst: 'pluck', oct: 0, prob: 0.3, motifs: ['0:2 1:2 0:4', '4:1 3:1 1:2 0:4'] },
    ],
    theme: { inst: 'pluck', oct: 0, prob: 0.25, maxGap: 4, atChord: 1 },
    choir: null,
    rest: [15, 45], restProb: 0.9,
  },

  // Caves and dungeons: E Phrygian, a low drone, drips of string and bell.
  dungeon: {
    kind: 'bed', mode: 'phrygian', root: 40, bpm: 48, chordBeats: 8,
    progressions: [[0, 0, 1, 0], [0, 6, 0, 1]],
    pad: { kind: 'fifth', oct: 0, vel: 0.32 },
    sub: { oct: -12, vel: 0.3 },
    voices: [
      { inst: 'pluck', oct: 24, prob: 0.35, motifs: ['7:0.5:0.4 r:3.5 4:0.5:0.3 r:3.5', '1:1:0.4 r:7'] },
      { inst: 'bell', oct: 24, prob: 0.2, motifs: ['0:8:0.25'] },
    ],
    theme: { inst: 'bell', oct: 12, prob: 0.2, maxGap: 4, atChord: 2 },
    choir: { mode: 'heard', oct: 12, tierProb: [0, 0.15, 0.35, 0.6, 0.9], vel: 0.28 },
    rest: [10, 35], restProb: 0.8,
  },

  // The Wink, the blood-eclipse: D Locrian (the Choir's mode). A dread swell:
  // diminished pads that grow through each passage, the Choir always sings,
  // a slow heartbeat on the drum, the theme with its tritone. Little rest.
  wink: {
    kind: 'bed', mode: 'locrian', root: 50, bpm: 54, chordBeats: 8, swell: true,
    progressions: [[0, 0, 1, 0], [0, 4, 0, 1]],
    pad: { kind: 'triad', oct: -12, vel: 0.45 },
    sub: { oct: -24, vel: 0.4 },
    voices: [
      { inst: 'drum', oct: 0, prob: 1, drums: 'x..x............', vel: 0.42 },
    ],
    theme: { inst: 'lead', oct: 12, prob: 0.6, maxGap: 1, atChord: 1 },
    choir: { mode: 'heard', always: true, oct: 0, tierProb: [0.8, 0.85, 0.9, 1, 1], vel: 0.42 },
    rest: [0, 4], restProb: 0.3,
  },

  // Combat: E Phrygian at 96 a minute, one-bar chords, a low string ostinato
  // and the taiko-like drums on the percussion layer (it rises when a hostile
  // creature is near and fighting, and falls 8-10 s after). No rests.
  combat: {
    kind: 'bed', mode: 'phrygian', root: 40, bpm: 96, chordBeats: 4,
    progressions: [[0, 0, 1, 0], [0, 1, 0, 6], [0, 0, 6, 1]],
    pad: { kind: 'fifth', oct: 0, vel: 0.32 },
    voices: [
      { inst: 'pluck', oct: 0, prob: 1, arp: '0 0 7 0 1 0 7 0', step: 0.5, vel: 0.5 },
      { inst: 'drum', oct: 0, prob: 1, drums: 'X..x..x.X...x.x.', vel: 0.9, bus: 'perc' },
      { inst: 'drumhi', oct: 12, prob: 1, drums: '....x.......x..x', vel: 0.6, bus: 'perc' },
    ],
    theme: { inst: 'lead', oct: 12, prob: 0.35, maxGap: 2, atChord: 2 },
    choir: { mode: 'heard', oct: 0, tierProb: [0, 0.2, 0.4, 0.6, 0.85], vel: 0.3 },
    rest: [0, 0], restProb: 0,
  },

  // ROADS hook (see roads.js, ROADS.md): the journey screen. D Aeolian at 56 a
  // minute: a plucked string on every half beat (112 a minute, a walker's
  // cadence) over slow chords, a soft drum on the beat, the theme on the lead.
  journey: {
    kind: 'bed', mode: 'aeolian', root: 50, bpm: 56, chordBeats: 8,
    progressions: [[0, 5, 3, 4], [0, 3, 4, 0], [0, 6, 5, 4]],
    pad: { kind: 'fifth', oct: -12, vel: 0.34 },
    voices: [
      { inst: 'pluck', oct: 0, prob: 1, arp: '0 4 2 4 0 4 2 4', step: 0.5, vel: 0.32 },
      { inst: 'drum', oct: 0, prob: 0.8, drums: 'x...x...x...x...', vel: 0.28 },
      { inst: 'lead', oct: 12, prob: 0.35, motifs: ['4:2 3:1 2:1 0:4', '2:3 4:1 5:4', '7:2 5:2 4:4'] },
    ],
    theme: { inst: 'lead', oct: 12, prob: 0.4, maxGap: 2, atChord: 1 },
    choir: { mode: 'heard', oct: 0, tierProb: [0, 0.15, 0.3, 0.5, 0.8], vel: 0.26 },
    rest: [0, 2], restProb: 0.1,
  },
  // end ROADS hook
};

// Seconds per beat.
export const spb = (bpm) => 60 / bpm;

// Bars as chord root degrees from a section's chords string.
export const sectionChords = (sec) => String(sec.chords).trim().split(/\s+/).map(Number);

// The length of a composed section in beats (4 beats a bar).
export const sectionBeats = (sec) => sectionChords(sec).length * 4;

const DRUM_MIDI = { drum: 40, drumhi: 52 };   // E2 ~82 Hz and E3 ~165 Hz drum heads before the pitch drop

function pushNote(out, t, dur, inst, midi, vel, bus = 'deck') {
  out.push({ t, dur, inst, midi, vel, bus });
}

// The drums of one bar pattern (16 steps of a 4-beat bar), repeated over `bars`.
function drumNotes(out, pattern, inst, vel, t0, bars, sp, bus) {
  const step = sp / 4;
  for (let b = 0; b < bars; b++) {
    for (let i = 0; i < pattern.length && i < 16; i++) {
      const c = pattern[i];
      if (c !== 'x' && c !== 'X') continue;
      pushNote(out, t0 + (b * 16 + i) * step, Math.min(1.2, sp), inst, DRUM_MIDI[inst] || 40, Math.min(1, vel * (c === 'X' ? 1 : 0.7)), bus);
    }
  }
}

// A phrase (degrees relative to `rel`) placed at t0.
function phraseNotes(out, text, inst, root, oct, mode, rel, t0, sp, velMul = 1, bus = 'deck') {
  const ph = parsePhrase(text);
  for (const n of ph) pushNote(out, t0 + n.beat * sp, n.beats * sp, inst, degreeToMidi(root + oct, n.degree + rel, mode, n.acc), Math.min(1, n.vel * velMul), bus);
  return ph.beats;
}

// One composed section -> notes and its length (s).
function composedPassage(cue, sec) {
  const out = [];
  const sp = spb(cue.bpm);
  const mode = sec.mode || cue.mode;
  const chords = sectionChords(sec);
  const barS = 4 * sp;
  if (sec.pad) {
    chords.forEach((c, i) => {
      for (const d of chordDegrees(c, sec.pad)) pushNote(out, i * barS, barS + sp, 'pad', degreeToMidi(cue.root - 12, d, mode), sec.padVel || 0.4);
    });
  }
  for (const L of sec.layers || []) {
    if (L.phrase) {
      const list = Array.isArray(L.phrase) ? L.phrase : [L.phrase];
      for (const p of list) phraseNotes(out, p, L.inst, cue.root, L.oct || 0, mode, 0, 0, sp, 1, L.bus);
    } else if (L.arp) {
      const steps = String(L.arp).trim().split(/\s+/).map(Number);
      const per = Math.round(4 / L.step);
      chords.forEach((c, i) => {
        for (let k = 0; k < per; k++) pushNote(out, i * barS + k * L.step * sp, L.step * sp * 1.5, L.inst, degreeToMidi(cue.root + (L.oct || 0), c + steps[k % steps.length], mode), L.vel || 0.4, L.bus);
      });
    } else if (L.chord) {
      chords.forEach((c, i) => {
        for (const d of chordDegrees(c, L.chord)) pushNote(out, i * barS, barS + 0.5 * sp, L.inst, degreeToMidi(cue.root + (L.oct || 0), d, mode), L.vel || 0.4, L.bus);
      });
    } else if (L.drums) {
      drumNotes(out, L.drums, L.inst, L.vel || 0.6, 0, chords.length, sp, L.bus || 'deck');
    }
  }
  out.sort((a, b) => a.t - b.t);
  return { events: out, len: chords.length * barS, name: sec.name };
}

// One generative passage of a bed. ctx: { heardTier 0..4, sinceTheme (passages
// since the theme last played) }. Returns { events, len, theme (bool), rest (s) }.
function bedPassage(cue, rng, ctx) {
  const out = [];
  const sp = spb(cue.bpm);
  const prog = pick(rng, cue.progressions);
  const cb = cue.chordBeats;
  const chordS = cb * sp;
  const musicLen = prog.length * chordS;
  const tier = Math.max(0, Math.min(4, ctx.heardTier | 0));
  // pad (and sub) under each chord; a swell grows through the passage
  prog.forEach((c, i) => {
    const sw = cue.swell ? 0.55 + 0.45 * (i / Math.max(1, prog.length - 1)) : 1;
    if (cue.pad) for (const d of chordDegrees(c, cue.pad.kind)) pushNote(out, i * chordS, chordS + 1.5 * sp, 'pad', degreeToMidi(cue.root + cue.pad.oct, d, cue.mode), cue.pad.vel * sw);
    if (cue.sub) pushNote(out, i * chordS, chordS + sp, 'sub', degreeToMidi(cue.root + cue.sub.oct, c, cue.mode), cue.sub.vel * sw);
  });
  // the Nail theme: at least every maxGap passages
  let theme = false;
  const th = cue.theme;
  if (th && (ctx.sinceTheme >= th.maxGap || rng() < th.prob)) {
    theme = true;
    const at = Math.min(prog.length - 1, th.atChord || 0);
    phraseNotes(out, THEME, th.inst, cue.root, th.oct, cue.mode, 0, at * chordS, sp, 1);
  }
  // melodic voices (the theme's instrument rests while the theme plays)
  for (const v of cue.voices || []) {
    if (rng() >= v.prob) continue;
    if (v.drums) { drumNotes(out, v.drums, v.inst, v.vel || 0.6, 0, Math.round(musicLen / (4 * sp)), sp, v.bus || 'deck'); continue; }
    if (v.arp) {
      const steps = String(v.arp).trim().split(/\s+/).map(Number);
      const per = Math.round(cb / v.step);
      prog.forEach((c, i) => {
        for (let k = 0; k < per; k++) pushNote(out, i * chordS + k * v.step * sp, v.step * sp * 1.4, v.inst, degreeToMidi(cue.root + (v.oct || 0), c + steps[k % steps.length], cue.mode), v.vel || 0.4, v.bus || 'deck');
      });
      continue;
    }
    if (theme && th.inst === v.inst) continue;
    const ci = Math.floor(rng() * prog.length);
    const off = Math.floor(rng() * 2) * 2;                  // start on beat 1 or 3 of the chord
    phraseNotes(out, pick(rng, v.motifs), v.inst, cue.root, v.oct || 0, cue.mode, prog[ci], ci * chordS + off * sp, sp, 1, v.bus || 'deck');
  }
  // the Choir: chord tones held, more of them as the Heard meter rises; at the
  // Heard and beyond it adds the tritone (the Locrian fifth) whatever the mode
  const ch = cue.choir;
  if (ch && (tier > 0 || ch.always)) {
    const p = ch.tierProb[tier] || 0;
    const vel = Math.min(0.75, ch.vel * (0.7 + 0.15 * tier));
    prog.forEach((c, i) => {
      if (rng() >= p) return;
      const degs = tier >= 2 ? [c, c + 2, c + 4] : [c, c + 4];
      for (const d of degs) pushNote(out, i * chordS, chordS + sp, 'choir', degreeToMidi(cue.root + ch.oct, d, cue.mode), vel);
      if (tier >= 3 && cue.mode !== 'locrian') pushNote(out, i * chordS + sp, chordS, 'choir', degreeToMidi(cue.root + ch.oct, c + 4, cue.mode, -1), vel * 0.7);
    });
  }
  out.sort((a, b) => a.t - b.t);
  const rest = rng() < cue.restProb ? between(rng, cue.rest[0], cue.rest[1]) : 0;
  return { events: out, len: musicLen + rest, theme, rest, name: cue.id || 'bed' };
}

// The next passage of a cue, or null when a non-looping cue has ended.
// ctx: { passageIndex, heardTier, sinceTheme }
export function buildPassage(cueId, rng, ctx = {}) {
  const cue = CUES[cueId];
  if (!cue) return null;
  if (cue.kind === 'composed') {
    const n = cue.sections.length;
    const i = ctx.passageIndex | 0;
    if (!cue.loop && i >= n) return null;
    return composedPassage(cue, cue.sections[i % n]);
  }
  return bedPassage(cue, rng, { heardTier: ctx.heardTier || 0, sinceTheme: ctx.sinceTheme || 0 });
}

// The length (s) of a composed cue, all sections once.
export function composedLength(cueId) {
  const cue = CUES[cueId];
  if (!cue || cue.kind !== 'composed') return 0;
  return cue.sections.reduce((s, sec) => s + sectionBeats(sec) * spb(cue.bpm), 0);
}

export { NAIL_THEME };

for (const k of Object.keys(CUES)) CUES[k].id = k;
