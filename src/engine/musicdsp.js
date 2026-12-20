// MUSIC DSP (pure): the sample-level pieces of the score's instruments, made
// once when the music starts: the reverb's impulse response, plucked-string
// tones (Karplus-Strong), and the tables the voices are built from (bell
// partials, vowel formants). No browser: tests/music.test.mjs.

// A stereo reverb impulse response: a few early reflections, then decorrelated
// noise under an exponential decay that also darkens over time (high
// frequencies die first, as in a stone hall). rt60: seconds to fall 60 dB
// (amplitude exp(-6.91 t / rt60), since ln(1000) = 6.91).
// Returns [left, right] Float32Arrays of seconds * sr samples.
export function impulseResponse(sr, seconds = 3.6, { rt60 = 3.2, predelay = 0.02, bright = 0.85, dark = 0.06 } = {}, rng = Math.random) {
  const n = Math.max(1, Math.floor(sr * seconds));
  const out = [new Float32Array(n), new Float32Array(n)];
  const pre = Math.floor(sr * predelay);
  const k = 6.91 / Math.max(0.05, rt60);
  for (let ch = 0; ch < 2; ch++) {
    const d = out[ch];
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const x = rng() * 2 - 1;
      const a = dark + (bright - dark) * Math.exp(-t * 1.6);   // one-pole low-pass, closing with time
      lp += a * (x - lp);
      d[i] = lp * Math.exp(-k * t);
    }
    // early reflections: walls a few metres off (sound travels 343 m/s)
    const er = ch === 0 ? [0.011, 0.019, 0.029, 0.041] : [0.013, 0.023, 0.031, 0.047];
    for (let j = 0; j < er.length; j++) {
      const i = pre + Math.floor(er[j] * sr);
      if (i < n) d[i] += (j % 2 ? -1 : 1) * 0.5 * Math.pow(0.7, j);
    }
  }
  // normalise to unit energy per channel so the reverb send sets the level
  for (const d of out) {
    let e = 0;
    for (let i = 0; i < n; i++) e += d[i] * d[i];
    const g = e > 0 ? 1 / Math.sqrt(e) : 0;
    for (let i = 0; i < n; i++) d[i] *= g;
  }
  return out;
}

// A plucked string by the Karplus-Strong method (K. Karplus and A. Strong,
// "Digital Synthesis of Plucked-String and Drum Timbres", Computer Music
// Journal 7(2), 1983): a burst of noise circulates in a delay line one period
// long and is averaged each pass, so the highs die first, as on a real string.
// damp < 1 shortens it; soft (0..1) low-passes the first burst (a thumb, not a pick).
// Returns { data, hz } (hz: the exact pitch of the integer delay line).
export function karplusStrong(sr, hz, seconds = 2.5, { damp = 0.996, soft = 0.5 } = {}, rng = Math.random) {
  const N = Math.max(2, Math.round(sr / hz));
  const len = Math.max(N + 2, Math.floor(sr * seconds));
  const y = new Float32Array(len);
  let lp = 0;
  for (let i = 0; i < N; i++) { lp += (1 - soft * 0.85) * ((rng() * 2 - 1) - lp); y[i] = lp; }
  for (let i = N; i < len; i++) y[i] = damp * 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1]);
  let peak = 0;
  for (let i = 0; i < len; i++) { const a = Math.abs(y[i]); if (a > peak) peak = a; }
  if (peak > 0) for (let i = 0; i < len; i++) y[i] /= peak;
  // a short fade at the end so a looped or cut buffer never clicks
  const f = Math.min(len, Math.floor(sr * 0.05));
  for (let i = 0; i < f; i++) y[len - 1 - i] *= i / f;
  return { data: y, hz: sr / N };
}

// A muted bell's partials, as multiples of the strike note, with relative level
// and decay (s). A tuned church bell's strongest partials are the hum (an
// octave below), the prime, the minor-third "tierce", the fifth and the
// octave "nominal" (T. D. Rossing, The Science of Sound, ch. 13). Muted: the
// upper partials are left quiet and short.
export const BELL_PARTIALS = [
  { ratio: 0.5, level: 0.55, decay: 7.0 },    // hum
  { ratio: 1.0, level: 0.75, decay: 4.5 },    // prime (strike note)
  { ratio: 1.2, level: 0.45, decay: 3.2 },    // tierce (minor third)
  { ratio: 2.0, level: 0.25, decay: 1.6 },    // nominal
];

// Vowel formants for the Choir pad: adult male averages of F1-F3 (Hz) from
// G. E. Peterson and H. L. Barney, "Control Methods Used in a Study of the
// Vowels", JASA 24(2), 1952: /ɑ/ "ah" 730 1090 2440, /ɔ/ "aw" 570 840 2410,
// /u/ "oo" 300 870 2240. Q = F / bandwidth (bandwidths ~ 80, 100, 120 Hz).
export const FORMANTS = {
  ah: [730, 1090, 2440],
  aw: [570, 840, 2410],
  oo: [300, 870, 2240],
};
export const FORMANT_BW = [80, 100, 120];
export const FORMANT_GAIN = [1.0, 0.55, 0.25];

// Velocity (0..1) to amplitude: a gentle curve so soft notes stay audible.
export const velAmp = (v) => { const x = v < 0 ? 0 : v > 1 ? 1 : v; return x * Math.sqrt(x); };
