// SOUND DSP (slice 4, pure): every sound effect and ambience bed of the game is
// synthesised here into plain Float32Arrays, once, from a recipe (soundbank.js),
// then played as an AudioBuffer by sound.js. No browser and no samples, so it is
// tested in node (tests/sound.test.mjs) and licence-free.
//
// A recipe: { len (s), peak (0..1, the loudest sample after normalising),
// layers: [...] }. Each layer is one generator, placed at t0 (s):
//   noise    filtered noise (white, pink or brown) under an envelope, with an
//            optional filter sweep (f0 -> f1) and amplitude flutter (am)
//   tone     an oscillator (sine, tri, saw, square) gliding f0 -> f1, with vibrato
//   partials inharmonic modes (a struck bar, a bell, a blade, a grate)
//   grains   many tiny band-passed bursts scattered over a span (gravel, snow,
//            chitter, crackle, rain on leaves)
//   pluck    a Karplus-Strong string (a bowstring)
//   voice    a buzzing source through three vowel formants that can move from
//            one vowel to another (cries, grunts, growls, breaths, whispers)
//   clicks   regular click trains (insects, a bow's creak, a spider's chitter)
// Envelope: a linear attack `a` (s), then an exponential decay with time
// constant `d` (s) (d 0 = hold), and a 4 ms fade at the layer's end.
//
// Also here: a seamless loop maker for ambience beds and an incremental
// impulse-response job (room reverb), so a 2-5 s stereo tail can be made a
// slice at a time over a few frames.

import { makeRng } from './musictheory.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- filters
// RBJ biquad (Audio EQ Cookbook), direct form I. Coefficients can be re-set while
// running (a sweep updates them every 16 samples).
export class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(type, f, q, sr) {
    const w = TAU * clamp(f, 10, sr * 0.45) / sr, cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * Math.max(0.05, q));
    let b0, b1, b2;
    const a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
    if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
    else { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }   // 'lp'
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// Noise colours: white; pink (Paul Kellet's filter, as audio.js); brown (leaky
// integrated white). Returns a sampler function.
export function noiseSource(color, rng) {
  if (color === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    return () => {
      const w = rng() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      return p;
    };
  }
  if (color === 'brown') { let b = 0; return () => { b = (b + 0.02 * (rng() * 2 - 1)) * 0.998; return b * 3.5; }; }
  return () => rng() * 2 - 1;
}

// ---------------------------------------------------------------- envelope
// Amplitude at time t (s) into a layer of length len: attack a, decay d (time
// constant; 0 holds), a 4 ms fade-out at the end.
export function envAt(t, len, a = 0.002, d = 0) {
  if (t < 0 || t >= len) return 0;
  let g = a > 0 && t < a ? t / a : 1;
  if (d > 0 && t > a) g *= Math.exp(-(t - a) / d);
  const tail = len - t;
  if (tail < 0.004) g *= tail / 0.004;
  return g;
}

const span = (sr, t0, len, n) => {
  const i0 = Math.max(0, Math.floor(t0 * sr));
  return [i0, Math.min(n, i0 + Math.ceil(len * sr))];
};
// A glide from f0 to f1 over x 0..1: exponential (musical) or linear.
const glide = (f0, f1, x, lin) => (f1 === undefined || f1 === f0 ? f0 : lin ? f0 + (f1 - f0) * x : f0 * Math.pow(f1 / f0, x));

// ---------------------------------------------------------------- generators (add into out)
export function addNoise(out, sr, rng, L) {
  const len = L.len || 0.1, [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const src = noiseSource(L.color || 'white', rng);
  const f = L.filter ? new Biquad() : null;
  const f2 = L.filter && L.filter.steep ? new Biquad() : null;
  const amp = L.amp === undefined ? 1 : L.amp, am = L.am || null;
  let amPh = rng() * TAU;
  for (let i = i0; i < i1; i++) {
    const t = (i - i0) / sr;
    if (f && ((i - i0) & 15) === 0) {
      const fr = glide(L.filter.f0, L.filter.f1, t / len, L.filter.lin);
      f.set(L.filter.type || 'bp', fr, L.filter.q || 0.7, sr);
      if (f2) f2.set(L.filter.type || 'bp', fr, L.filter.q || 0.7, sr);
    }
    let x = src();
    if (f) x = f.run(x);
    if (f2) x = f2.run(x);
    let g = amp * envAt(t, len, L.a, L.d);
    if (am) { amPh += TAU * glide(am.hz, am.hz1, t / len) / sr; g *= 1 - am.depth * (0.5 + 0.5 * Math.sin(amPh)); }
    out[i] += x * g;
  }
}

export function addTone(out, sr, rng, L) {
  const len = L.len || 0.1, [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const amp = L.amp === undefined ? 1 : L.amp, wave = L.wave || 'sine';
  const vib = L.vib || null;
  let ph = L.phase !== undefined ? L.phase : rng(), vph = 0;
  const lp = L.lp ? new Biquad().set('lp', L.lp, 0.7, sr) : null;
  for (let i = i0; i < i1; i++) {
    const t = (i - i0) / sr;
    let fr = glide(L.f0, L.f1, clamp(t / (L.glide || len), 0, 1), L.lin);
    if (vib) { vph += TAU * vib.hz / sr; fr *= 1 + vib.depth * Math.sin(vph); }
    if (L.jitter) fr *= 1 + L.jitter * (rng() * 2 - 1);
    ph += fr / sr; ph -= Math.floor(ph);
    let x;
    if (wave === 'saw') x = 2 * ph - 1;
    else if (wave === 'square') x = ph < 0.5 ? 1 : -1;
    else if (wave === 'tri') x = 1 - 4 * Math.abs(ph - 0.5);
    else x = Math.sin(TAU * ph);
    if (lp) x = lp.run(x);
    out[i] += x * amp * envAt(t, len, L.a, L.d);
  }
}

// Inharmonic modes: f (Hz) times each ratio, each with its own decay (s) and level.
export function addPartials(out, sr, rng, L) {
  const len = L.len || 1, ratios = L.ratios || [1], [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const amp = L.amp === undefined ? 1 : L.amp;
  for (let k = 0; k < ratios.length; k++) {
    const fr = L.f * ratios[k] * (1 + (L.detune || 0) * (rng() * 2 - 1));
    if (fr >= sr * 0.45) continue;
    const dec = (L.decays && L.decays[k]) || (L.d || 0.4) / (1 + k * 0.6);
    const lv = (L.amps && L.amps[k] !== undefined ? L.amps[k] : 1 / (1 + k)) * amp;
    const w = TAU * fr / sr;
    let ph = rng() * TAU;
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / sr;
      ph += w;
      out[i] += Math.sin(ph) * lv * envAt(t, len, L.a || 0.001, dec);
    }
  }
}

// Many tiny bursts: n grains over len s, each `grain` s long, band-passed around
// f (spread: +- share), level jittered; `bias` > 1 bunches them at the start.
export function addGrains(out, sr, rng, L) {
  const n = L.n || 10, len = L.len || 0.2, gl = L.grain || 0.01, amp = L.amp === undefined ? 1 : L.amp;
  const f = new Biquad();
  const src = noiseSource(L.color || 'white', rng);
  for (let g = 0; g < n; g++) {
    const at = (L.t0 || 0) + len * Math.pow(rng(), L.bias || 1);
    const fr = L.f * (1 + (L.spread || 0.3) * (rng() * 2 - 1));
    f.set(L.type || 'bp', fr, L.q || 2, sr); f.x1 = f.x2 = f.y1 = f.y2 = 0;
    const lv = amp * (0.4 + 0.6 * rng()) * envAt(at - (L.t0 || 0), len + gl, 0, L.d || 0);
    const [i0, i1] = span(sr, at, gl, out.length);
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / sr;
      out[i] += f.run(src()) * lv * envAt(t, gl, gl * 0.1, gl * 0.35);
    }
  }
}

// Karplus-Strong string at f (Hz), damp 0..1 (how fast it dulls).
export function addPluck(out, sr, rng, L) {
  const len = L.len || 0.8, [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const p = Math.max(2, Math.round(sr / L.f));
  const ring = new Float32Array(p);
  for (let i = 0; i < p; i++) ring[i] = rng() * 2 - 1;
  const k = 0.5 * (1 - 0.02 * (L.damp || 0.3)), amp = L.amp === undefined ? 1 : L.amp;
  let j = 0;
  for (let i = i0; i < i1; i++) {
    const nx = (j + 1) % p;
    const y = ring[j];
    ring[j] = k * (ring[j] + ring[nx]) * (0.999 - 0.004 * (L.damp || 0.3));
    j = nx;
    out[i] += y * amp * envAt((i - i0) / sr, len, 0.0005, 0);
  }
}

// Vowel formants (Hz) for the voices (adult-ish; scaled by `size` for small or
// big throats) and the breath ('h') used for whispers.
export const VOWELS = {
  a: [730, 1090, 2440], e: [530, 1840, 2480], i: [300, 2200, 2950], o: [570, 840, 2410], u: [325, 870, 2250],
  uh: [520, 1190, 2390], ae: [660, 1720, 2410], er: [490, 1350, 1690],
};
// A buzzing glottal source (saw with jitter and shimmer, or noise for a breath)
// at f0 -> f1 through three formants that move from vowel v0 to v1. growl: a
// rough sub-harmonic flutter (0..1, at growlHz); breath: noise mixed in (0..1);
// size: formant scale (1 adult, >1 small throat, <1 big beast).
export function addVoice(out, sr, rng, L) {
  const len = L.len || 0.4, [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const v0 = VOWELS[L.v0] || VOWELS.a, v1 = VOWELS[L.v1 || L.v0] || v0, size = L.size || 1;
  const fs = [new Biquad(), new Biquad(), new Biquad()];
  const fgain = [1, 0.55, 0.25];
  const amp = L.amp === undefined ? 1 : L.amp, breath = clamp(L.breath || 0, 0, 1), growl = clamp(L.growl || 0, 0, 1);
  const noise = noiseSource('white', rng);
  let ph = rng(), gph = 0, jit = 0;
  const q = L.q || 9;
  for (let i = i0; i < i1; i++) {
    const t = (i - i0) / sr, x = t / len;
    if (((i - i0) & 15) === 0) {
      const sh = L.shape === 'arch' ? Math.sin(Math.PI * x) : x;
      for (let k = 0; k < 3; k++) fs[k].set('bp', (v0[k] + (v1[k] - v0[k]) * sh) * size, q, sr);
      jit = 1 + 0.012 * (rng() * 2 - 1);
    }
    const sh = L.shape === 'arch' ? Math.sin(Math.PI * x) : x;
    const fr = (L.f1 === undefined ? L.f0 : L.f0 + (L.f1 - L.f0) * sh) * jit;
    ph += fr / sr; ph -= Math.floor(ph);
    let src = (1 - breath) * (2 * ph - 1) + breath * noise() * 0.9;
    if (growl > 0) { gph += TAU * (L.growlHz || 30) / sr; src *= 1 - growl * (0.5 + 0.5 * Math.sin(gph)); }
    let y = 0;
    for (let k = 0; k < 3; k++) y += fs[k].run(src) * fgain[k];
    out[i] += y * amp * envAt(t, len, L.a === undefined ? 0.02 : L.a, L.d || 0);
  }
}

// Click trains: `rate` clicks a second (rate1 at the end) for len s, each a
// short ping at f Hz (an insect's stridulation, a bow's creak, a spider's
// chitter); `burst`: [on, off] s pulses the train (cricket chirps).
export function addClicks(out, sr, rng, L) {
  const len = L.len || 0.5, [i0, i1] = span(sr, L.t0 || 0, len, out.length);
  const amp = L.amp === undefined ? 1 : L.amp, cl = Math.max(8, Math.floor((L.click || 0.003) * sr));
  const w = TAU * (L.f || 3000) / sr;
  let next = i0, burstPh = rng() * (L.burst ? L.burst[0] + L.burst[1] : 1);
  for (let i = i0; i < i1; i++) {
    if (i < next) continue;
    const t = (i - i0) / sr;
    const rate = glide(L.rate || 20, L.rate1, t / len, true);
    next = i + Math.max(1, Math.floor(sr / rate * (1 + (L.jitter || 0.1) * (rng() * 2 - 1))));
    if (L.burst) {
      const cyc = L.burst[0] + L.burst[1];
      const ph = (t + burstPh) % cyc;
      if (ph > L.burst[0]) continue;
    }
    const lv = amp * envAt(t, len, L.a || 0.001, L.d || 0) * (0.6 + 0.4 * rng());
    const end = Math.min(out.length, i + cl);
    for (let k = i; k < end; k++) { const u = (k - i) / cl; out[k] += Math.sin(w * (k - i)) * lv * (1 - u) * (1 - u); }
  }
}

const GEN = { noise: addNoise, tone: addTone, partials: addPartials, grains: addGrains, pluck: addPluck, voice: addVoice, clicks: addClicks };
export const LAYER_KINDS = Object.keys(GEN);

// ---------------------------------------------------------------- recipes
// Scale so the loudest sample is `peak` (0.9 by default); a soft clip first
// when `drive` is set (a little grit for blows and growls).
export function normalize(out, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); if (a > m) m = a; }
  if (m > 0) { const g = peak / m; for (let i = 0; i < out.length; i++) out[i] *= g; }
  return out;
}

// A recipe at sample rate sr with seed -> Float32Array (mono).
export function renderRecipe(recipe, sr = 32000, seed = 1) {
  const rng = makeRng(seed >>> 0);
  const n = Math.max(8, Math.ceil((recipe.len || 0.5) * sr));
  const out = new Float32Array(n);
  for (const L of recipe.layers || []) {
    const g = GEN[L.k];
    if (!g) throw new Error(`sound recipe: unknown layer ${L.k}`);
    g(out, sr, rng, L);
  }
  if (recipe.drive) for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * recipe.drive);
  if (recipe.hp) { const f = new Biquad().set('hp', recipe.hp, 0.7, sr); for (let i = 0; i < n; i++) out[i] = f.run(out[i]); }
  if (recipe.lp) { const f = new Biquad().set('lp', recipe.lp, 0.7, sr); for (let i = 0; i < n; i++) out[i] = f.run(out[i]); }
  normalize(out, recipe.peak === undefined ? 0.9 : recipe.peak);
  // never start or end on a step (a click): 2 ms fades
  const f = Math.min(n >> 2, Math.floor(0.002 * sr));
  for (let i = 0; i < f; i++) { out[i] *= i / f; out[n - 1 - i] *= i / f; }
  return out;
}

// A seamless loop: the last xf seconds are faded into the first (equal power),
// and the result is that much shorter. For ambience beds.
export function makeLoop(buf, sr, xf = 0.5) {
  const x = Math.min(Math.floor(xf * sr), buf.length >> 2);
  const n = buf.length - x;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf[i];
  for (let i = 0; i < x; i++) {
    const u = i / x;
    out[i] = buf[i] * Math.sin(u * Math.PI / 2) + buf[n + i] * Math.cos(u * Math.PI / 2);
  }
  return out;
}

// Root-mean-square level (tests and the mixer's reckoning).
export function rms(buf) { let e = 0; for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i]; return buf.length ? Math.sqrt(e / buf.length) : 0; }

// ---------------------------------------------------------------- reverb: impulse responses
// One place's stereo impulse response (soundmath.js REVERBS), made a slice at
// a time: job.step(maxSamples) -> true when done; job.out = [L, R]. The tail is
// decorrelated noise under an exponential decay (RT60) that darkens with time
// (damp), after the pre-delay; early reflections are discrete taps panned left
// or right; a canyon adds two slap-back echoes. Normalised to unit energy so
// the send level sets the loudness. scale shortens the tail (quality presets).
export class IrJob {
  constructor(preset, sr, seed = 7, scale = 1) {
    this.p = preset; this.sr = sr;
    this.secs = Math.max(0.2, preset.seconds * (scale > 0 ? scale : 1) * 1.15);
    this.n = Math.floor(this.secs * sr);
    this.out = [new Float32Array(this.n), new Float32Array(this.n)];
    this.rngs = [makeRng(seed), makeRng(seed * 31 + 17)];
    this.lp = [0, 0];
    this.i = Math.floor((preset.pre || 0) * sr);
    this.k = 6.91 / Math.max(0.05, preset.seconds * (scale > 0 ? scale : 1));
    this.done = false;
  }
  step(max = 20000) {
    if (this.done) return true;
    const { sr, n, out, p } = this;
    const pre = Math.floor((p.pre || 0) * sr);
    const end = Math.min(n, this.i + max);
    const dk = 1 + 6 * (p.damp || 0.5);
    for (let ch = 0; ch < 2; ch++) {
      const d = out[ch], rng = this.rngs[ch];
      let lp = this.lp[ch];
      for (let i = this.i; i < end; i++) {
        const t = (i - pre) / sr;
        const a = 0.06 + 0.84 * Math.exp(-t * dk);   // one-pole low-pass closing with time
        lp += a * ((rng() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-this.k * t);
      }
      this.lp[ch] = lp;
    }
    this.i = end;
    if (end >= n) this._finish();
    return this.done;
  }
  _finish() {
    const { sr, n, out, p } = this;
    const pre = Math.floor((p.pre || 0) * sr);
    // early reflections, panned: louder on their own side
    for (const [dl, g, pan] of p.early || []) {
      const i = pre + Math.floor(dl * sr);
      if (i >= n) continue;
      out[0][i] += g * (0.5 - 0.5 * pan) * 2.2;
      out[1][i + 1 < n ? i + 1 : i] += g * (0.5 + 0.5 * pan) * 2.2;
    }
    // a canyon's slap-back: two late echoes from the walls, a little smeared
    if (p.echo) {
      for (const [dl, g, ch] of [[0.38, 0.55, 0], [0.61, 0.4, 1], [0.95, 0.22, 0]]) {
        const i = pre + Math.floor(dl * sr);
        for (let k = 0; k < 24 && i + k < n; k++) out[ch][i + k] += g * Math.exp(-k / 6) * (k % 2 ? -0.6 : 1);
      }
    }
    for (const d of out) {
      let e = 0;
      for (let i = 0; i < n; i++) e += d[i] * d[i];
      const g = e > 0 ? 1 / Math.sqrt(e) : 0;
      for (let i = 0; i < n; i++) d[i] *= g;
    }
    this.done = true;
  }
}
