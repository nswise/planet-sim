// SPELL LOOKS (CANT.md "How casting feels now"): who a Verse sounds and looks like.
// Pure tables, no three.js, no DOM (tests/spellfx.test.mjs).
//
// Every Verse is drawn in the colours and motion of one Voice (CANT.md section 1):
//   Ithrax, the Eye        cold sight: pale blue-white, thin lines, eyes and rings
//   Oumbra, Hollow Mother  birth and storm: violet with a sick green, branching, crawling motes
//   Saal, the Drowned Bell deep teal and bronze, slow rings, ground ripples
//   the Unnamed            wrong: a dark core with magenta and cyan split edges, flicker
//   Founder Seals          warm red-gold sparks and crisp geometric glyphs
// The kind of effect (cantaim.js effectKind: push, fire, stone ...) decides the SHAPE;
// the Voice decides the colour, the glyph, how thin, how slow and how wrong it looks,
// and the timbre of its sound. A SOFT seal turns any Verse Founder; wards are Founder
// work whatever their noun (a ward is a seal); a Vulgar Verse adds the Choir's tear.
//
// lookFor() builds on cantaim.js fxParams (the Marks: WIDE larger, SWIFT faster, DEEP
// denser, SOFT muted, thin Gloam thinner), so the sizes stay the numbers already tested.

import { fxParams, soundParams, mixHex } from './cantaim.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- the atlas cells each Voice uses
// (spellatlas.js draws them; the names here must exist there)
export const VOICE_LOOK = {
  ITHRAX: {
    name: 'Ithrax', core: 0xf4f9ff, main: 0xbfe0ff, deep: 0x6fa8ff, accent: 0xffffff, dark: 0x1c2c4a,
    glyph: 'eye', spark: 'spark', mote: 'mote',
    sizeMul: 0.75, speedMul: 1.15, lifeMul: 0.9, stretch: 1.6,       // thin quick lines
    flicker: 0, split: 0, inverted: false, crawl: 0, rings: 1, ringSlow: 1.0,
    travelSpeed: 70,                                                  // m/s: a lance of light
  },
  OUMBRA: {
    name: 'Oumbra', core: 0xf2e6ff, main: 0xa56cf0, deep: 0x5b21b6, accent: 0x9be35a, dark: 0x1a1030,
    glyph: 'branch', spark: 'spark', mote: 'mote',
    sizeMul: 1.0, speedMul: 1.0, lifeMul: 1.0, stretch: 1.0,
    flicker: 0.25, split: 0, inverted: false, crawl: 1, rings: 1, ringSlow: 1.0,   // crawling motes
    travelSpeed: 48,
  },
  SAAL: {
    name: 'Saal', core: 0xd8fff6, main: 0x2bb3a3, deep: 0x0e5a58, accent: 0xc08a4a, dark: 0x0b2422,
    glyph: 'ripple', spark: 'ember', mote: 'mote',
    sizeMul: 1.1, speedMul: 0.75, lifeMul: 1.3, stretch: 0.6,          // slow and heavy
    flicker: 0, split: 0, inverted: false, crawl: 0, rings: 3, ringSlow: 0.55,
    travelSpeed: 30,
  },
  UNNAMED: {
    name: 'the Unnamed', core: 0x14001c, main: 0xff3df2, deep: 0x2a0030, accent: 0x3dfff2, dark: 0x000000,
    glyph: 'tear', spark: 'shard', mote: 'mote',
    sizeMul: 1.0, speedMul: 0.9, lifeMul: 1.1, stretch: 0.8,
    flicker: 1, split: 0.07, inverted: true, crawl: 0.5, rings: 1, ringSlow: 0.8,   // split, flicker, dark core
    travelSpeed: 38,
  },
  FOUNDER: {
    name: 'Founder', core: 0xfff2cc, main: 0xffb627, deep: 0xd2301e, accent: 0xff7a2e, dark: 0x3a1006,
    glyph: 'seal', spark: 'spark', mote: 'ember',
    sizeMul: 0.85, speedMul: 1.0, lifeMul: 1.0, stretch: 1.2,          // crisp sparks
    flicker: 0, split: 0, inverted: false, crawl: 0, rings: 2, ringSlow: 0.9,
    travelSpeed: 44,
  },
};
export const VOICE_IDS = Object.keys(VOICE_LOOK);
export const CHOIR_HEX = 0x9d4dff;          // the Choir's violet: a Vulgar Verse's tear

// Which Voice draws a Verse of this kind.
export function styleVoice(comp, kind) {
  if (comp && comp.hasSoft) return 'FOUNDER';
  if (kind === 'ward') return 'FOUNDER';
  const v = comp && comp.primaryVoice;
  return VOICE_LOOK[v] ? v : 'SAAL';
}

// The glow colour of a readied Verse (hand, crosshair, aim preview).
export function styleHex(comp, kind) {
  return VOICE_LOOK[styleVoice(comp, kind)].main;
}

// ---------------------------------------------------------------- what each kind keeps of its own
// Materials the world gives the effect whatever the Voice (rock dust, fire, frost), the
// ground mark it leaves (an atlas cell, how long it stays, in seconds) and the light.
export const KIND_LOOK = {
  push:   { dust: 0x8a7a63, mark: null,     markLife: 0,  shock: 1, light: 0.5 },
  pull:   { dust: 0x8a7a63, mark: null,     markLife: 0,  shock: 0, light: 0.3 },
  fire:   { dust: 0x3a3430, mark: 'scorch', markLife: 30, shock: 0, light: 2.2, embers: [0xfff1c4, 0xffb347, 0xff5a1f, 0x5a1a08] },
  quench: { dust: 0xd8dde6, mark: 'frost',  markLife: 18, shock: 0, light: 0.2 },
  light:  { dust: 0,        mark: null,     markLife: 0,  shock: 0, light: 3.0 },
  veil:   { dust: 0x140c24, mark: null,     markLife: 0,  shock: 0, light: 0 },
  stone:  { dust: 0x6b5d4f, mark: 'crack',  markLife: 20, shock: 1, light: 0.2, rock: [0x5b5047, 0x3e352e, 0x7a6c5d] },
  water:  { dust: 0xe7eef5, mark: 'frost',  markLife: 14, shock: 0, light: 0.8 },
  wind:   { dust: 0x9aa3ad, mark: null,     markLife: 0,  shock: 0, light: 0 },
  bell:   { dust: 0x7a6a55, mark: 'crack',  markLife: 10, shock: 0, light: 0.4 },
  sight:  { dust: 0,        mark: null,     markLife: 0,  shock: 0, light: 0.8 },
  storm:  { dust: 0x6b6b7a, mark: 'scorch', markLife: 25, shock: 1, light: 6.0 },
  ward:   { dust: 0,        mark: 'seal',   markLife: 6,  shock: 0, light: 1.2 },
  beast:  { dust: 0x2a1033, mark: 'scorch', markLife: 8,  shock: 0, light: 0.6 },
  star:   { dust: 0x4a3d33, mark: 'crack',  markLife: 40, shock: 1, light: 8.0, embers: [0xffffff, 0xffd27a, 0xff6b35, 0x4a1a0a] },
};

// Screen flash (a brief tint of the whole view) only for the biggest: storms, stars,
// and the Unnamed's inversion. strength 0..1 at the eye; zero past 'reach' metres.
export const FLASH = { storm: { k: 0.35, reach: 90 }, star: { k: 0.6, reach: 160 }, beast: { k: 0.25, reach: 40, invert: true } };
export function flashAt(kind, voice, dist, vulgar = false) {
  let f = FLASH[kind];
  if (!f && voice === 'UNNAMED') f = FLASH.beast;
  if (!f && vulgar) f = { k: 0.18, reach: 30, invert: true };
  if (!f) return null;
  const k = f.k * clamp(1 - dist / f.reach, 0, 1);
  return k > 0.02 ? { k, invert: !!f.invert } : null;
}

// ---------------------------------------------------------------- one cast's look
// kind: cantaim.js effectKind; comp: the compiled Verse; strength 0.2..1 (thin Gloam).
export function lookFor(kind, comp, strength = 1) {
  const p = fxParams(kind, comp, strength);
  const voice = styleVoice(comp, kind);
  const V = VOICE_LOOK[voice], K = KIND_LOOK[kind] || KIND_LOOK.push;
  const soft = p.soft;
  // the Voice's colours; a SOFT seal pulls them all to Founder gold and mutes them
  const pal = { core: V.core, main: V.main, deep: V.deep, accent: V.accent, dark: V.dark };
  return {
    kind, voice, V, K,
    pal,
    count: Math.round(p.count * (V.inverted ? 0.8 : 1)),
    dust: Math.round(p.dustCount),
    size: p.size * V.sizeMul,
    speed: p.speed * V.speedMul,
    life: p.life * V.lifeMul,
    ring: p.ringScale,
    rings: Math.max(p.rings, V.rings),
    opacity: p.opacity,
    light: soft ? 0 : K.light * (0.5 + 0.5 * clamp(strength, 0.2, 1)) * (p.vulgar ? 1.3 : 1),
    lightHex: kind === 'fire' ? mixHex(0xff8a33, V.main, 0.25) : kind === 'star' ? 0xffb070 : V.main,
    stretch: V.stretch,
    glyph: V.glyph,
    mark: K.mark, markLife: K.markLife,
    dome: p.dome, seal: p.seal, bolt: p.bolt, fall: p.fall,
    tear: p.tear, choir: p.vulgar ? CHOIR_HEX : 0,
    soft, vulgar: p.vulgar, swift: p.swift, wide: p.wide, deep: p.deep,
    travelSpeed: V.travelSpeed * (p.swift ? 1.5 : 1),
  };
}

// How long something takes to fly dist metres from the hand: per Voice, slow enough to
// see (Saal's 30 m/s crosses 6 m in 0.2 s; Ithrax's lance 70 m/s), 0.12 to 0.6 s.
export function travelTime(look, dist) {
  return clamp(dist / Math.max(5, look.travelSpeed), 0.12, 0.6);
}

// ---------------------------------------------------------------- the sound of each Voice
// Layers synthesised in cantsound.js (WebAudio, no files). The kind gives the body of
// the sound (cantaim.js SOUND_TABLE: thumps, noise, crackle); the Voice adds its timbre:
//   glass    two sines a few hertz apart (a wet rim's cold beating), Ithrax
//   growl    a band-passed saw sweeping up (ozone, a throat in the storm), Oumbra
//   hum      a sub-bass sine (felt more than heard: "bone hum"), Saal, with bell partials
//   whisper  noise through moving vocal formants (F1 ~500-800 Hz, F2 ~1100-2400 Hz), the Unnamed
//   swell    a reversed swell that cuts off instead of fading, the Unnamed
//   chime    short inharmonic metal partials (1 : 2.76 : 5.40 : 8.93, a struck bar), Founder
// travel layers last as long as the flight (their duration is replaced).
export const VOICE_TIMBRE = {
  ITHRAX:  { cast: [['glass', 1760, 0.55, 0.35]], travel: [['glass', 1318.5, 1, 0.22]], impact: [['glass', 2093, 1.3, 0.32], ['noise', 'highpass', 7000, 9000, 0.6, 0.5, 0.1]] },
  OUMBRA:  { cast: [['growl', 92, 0.45, 0.4], ['crackle', 6, 2500, 6000, 0.3, 0.3]], travel: [['growl', 70, 1, 0.22]], impact: [['crackle', 12, 1800, 6000, 0.6, 0.4], ['growl', 55, 0.9, 0.38]] },
  SAAL:    { cast: [['hum', 49, 0.8, 0.5], ['bell', 130.8, 1.4, 0.28]], travel: [['hum', 41.2, 1, 0.34]], impact: [['bell', 87.3, 3.4, 0.55], ['hum', 36.7, 2.2, 0.6]] },
  UNNAMED: { cast: [['whisper', 0.8, 0.5]], travel: [['whisper', 1, 0.3]], impact: [['whisper', 1.6, 0.55], ['swell', 140, 0.7, 0.5]] },
  FOUNDER: { cast: [['chime', 1568, 0.6, 0.4]], travel: [['tones', [523.25, 784], 'sine', 1, 0.16, 1.0]], impact: [['chime', 2093, 1.4, 0.45], ['chime', 3136, 0.8, 0.25]] },
};

// soundParams plus the Voice's timbre and its own travel hum.
export function voiceSound(kind, comp, loudness) {
  const sp = soundParams(kind, comp, loudness);
  const voice = styleVoice(comp, kind);
  const T = VOICE_TIMBRE[voice];
  sp.voice = voice;
  sp.cast = sp.cast.concat(T.cast);
  sp.impact = sp.impact.concat(T.impact);
  sp.travel = T.travel.concat(sp.vulgar ? [['whisper', 1, 0.15]] : []);
  return sp;
}
