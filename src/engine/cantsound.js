// SPELL LOOKS: how the Cant sounds. Each cast has three layers, cast (at the hand),
// travel (following what flies) and impact (where it lands), synthesised with WebAudio
// on the soundscape's own context and noise buffers (audio.js): no files, no downloads.
// The kind of effect gives the body of the sound (cantaim.js soundParams: thumps, noise,
// crackle); the Voice adds its own timbre (spellstyle.js VOICE_TIMBRE):
//   Ithrax   glass: two close sines beating like a wet rim, cold and high
//   Oumbra   growl: a band-passed saw sweeping up through ozone crackle
//   Saal     hum: a sub-bass sine felt more than heard, under a struck bell
//   Unnamed  whisper: noise through moving vocal formants, and a reversed swell that cuts off
//   Founder  chime: short inharmonic metal partials, a struck bar
// Every sound is placed in the world (a PannerNode, in the listener's own frame, set
// each frame from the view), so it comes from where the spell is and fades with
// distance (inverse law from 4 m); a flight's sound moves with it. Louder Verses are
// louder (soundParams' gain from the Verse's Audibility), a SOFT seal is muffled, and a
// Vulgar Verse adds the Choir's 'wrong' layer. A shared room (one convolver made at the
// first cast, a synthetic 2.2 s tail) gives Saal's bell its drowned depth.
// Everything goes through the soundscape's master gain, so the U mute and volume apply.

const BELL_PARTIALS = [1, 2.76, 5.4, 8.93];       // a struck bar's inharmonic modes (free-free beam ratios 1 : 2.76 : 5.40 : 8.93)
const VOICE_WET = { ITHRAX: 0.25, OUMBRA: 0.12, SAAL: 0.5, UNNAMED: 0.35, FOUNDER: 0.18 };
// the held hum of a readied Verse: pitch (Hz), wave and a beating twin (Hz apart) by Voice
export const READY = { ITHRAX: [659.3, 'sine', 4.5], OUMBRA: [82.4, 'sawtooth', 0], SAAL: [55, 'sine', 0], UNNAMED: [61.7, 'sine', 0], FOUNDER: [261.6, 'triangle', 0] };
const MOVERS = 6;

export class CantSound {
  constructor(soundscape) {
    this.s = soundscape;
    this.hum = null;
    this.roomIn = null;
    // the listener's frame (world), set each frame by cantcast.js
    this.L = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1 };
    this.movers = [];
    for (let i = 0; i < MOVERS; i++) this.movers.push({ p: null, slot: -1, until: 0, get: null });
  }

  _ok() { return this.s && typeof this.s.ensureActive === 'function' && this.s.ensureActive() && this.s.master; }

  // The view, each frame: where the ears are and which way they face. Moving sounds follow their flight.
  setListener(eye, F, U, Rt) {
    const L = this.L;
    L.x = eye.x; L.y = eye.y; L.z = eye.z;
    L.rx = Rt.x; L.ry = Rt.y; L.rz = Rt.z; L.ux = U.x; L.uy = U.y; L.uz = U.z; L.fx = F.x; L.fy = F.y; L.fz = F.z;
    if (!this.s || !this.s.ctx) return;
    const now = this.s.ctx.currentTime;
    for (let i = 0; i < MOVERS; i++) {
      const m = this.movers[i];
      if (!m.p) continue;
      if (now > m.until) { m.p = null; m.get = null; continue; }
      const w = m.get(m.slot);
      if (w) this._place(m.p, w);
    }
  }

  // World point -> the listener's frame (x right, y up, -z ahead), as the panner wants.
  _place(p, w) {
    const L = this.L, dx = w.x - L.x, dy = w.y - L.y, dz = w.z - L.z;
    const x = dx * L.rx + dy * L.ry + dz * L.rz, y = dx * L.ux + dy * L.uy + dz * L.uz, z = -(dx * L.fx + dy * L.fy + dz * L.fz);
    if (p.positionX) {
      const t = this.s.ctx.currentTime;
      p.positionX.setTargetAtTime(x, t, 0.02); p.positionY.setTargetAtTime(y, t, 0.02); p.positionZ.setTargetAtTime(z, t, 0.02);
    } else if (p.setPosition) p.setPosition(x, y, z);
  }

  _roomBus() {
    if (this.roomIn) return this.roomIn;
    const ctx = this.s.ctx;
    try {
      const sr = ctx.sampleRate, len = Math.floor(sr * 2.2), ir = ctx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      const conv = ctx.createConvolver(); conv.buffer = ir;
      const g = ctx.createGain(); g.gain.value = 0.55;
      conv.connect(g); g.connect(this.s.master);
      this.roomIn = conv;
    } catch { this.roomIn = this.s.master; }
    return this.roomIn;
  }

  // A bus for one sound: gain (a low-pass for sealed Verses) -> panner -> master, and a
  // send to the room. pos: world point or null (at the ears).
  _bus(sp, pos = null) {
    const ctx = this.s.ctx;
    const g = ctx.createGain();
    g.gain.value = sp.gain;
    let tail = g;
    if (sp.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = sp.lowpass;
      g.connect(f); tail = f;
    }
    let panner = null;
    if (pos && typeof ctx.createPanner === 'function') {
      panner = ctx.createPanner();
      panner.panningModel = 'equalpower'; panner.distanceModel = 'inverse';
      panner.refDistance = 4; panner.rolloffFactor = 1; panner.maxDistance = 400;
      this._place(panner, pos);
      tail.connect(panner); panner.connect(this.s.master);
    } else tail.connect(this.s.master);
    const wet = VOICE_WET[sp.voice] || 0;
    if (wet > 0) {
      const send = ctx.createGain(); send.gain.value = wet;
      (panner || tail).connect(send); send.connect(this._roomBus());
    }
    g.panner = panner;
    return g;
  }

  _env(g, t, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0005, t + Math.max(attack + 0.01, dur));
  }

  _osc(type, f, t, dur, out, detune = 0) {
    const o = this.s.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  _layer(L, out, t, sp) {
    const ctx = this.s.ctx, type = L[0];
    if (type === 'thump') {
      const [, f0, f1, dur, gain] = L;
      const g = ctx.createGain(); g.connect(out);
      const o = this._osc('sine', f0, t, dur, g, sp.detune);
      o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
      this._env(g, t, gain, 0.008, dur);
    } else if (type === 'noise') {
      const [, ftype, f0, f1, q, dur, gain, attack = 0.01] = L;
      const src = ctx.createBufferSource();
      src.buffer = this.s.noiseBuf;
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = ftype; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      this._env(g, t, gain, attack, dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t, Math.random() * 2, dur + 0.1);
    } else if (type === 'tones') {
      const [, freqs, wave, dur, gain, glide = 1] = L;
      for (const fq of freqs) {
        const g = ctx.createGain(); g.connect(out);
        const o = this._osc(wave, fq, t, dur, g, sp.detune);
        if (glide !== 1) o.frequency.exponentialRampToValueAtTime(fq * glide, t + dur);
        this._env(g, t, gain / freqs.length, 0.02, dur);
      }
    } else if (type === 'crackle') {
      const [, n, fmin, fmax, dur, gain] = L;
      for (let i = 0; i < n; i++) {
        const tt = t + Math.random() * dur, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = this.s.noiseBuf;
        f.type = 'bandpass'; f.Q.value = 4; f.frequency.value = fmin + Math.random() * (fmax - fmin);
        g.gain.setValueAtTime(gain * (0.4 + Math.random() * 0.6), tt); g.gain.exponentialRampToValueAtTime(0.0005, tt + 0.03);
        src.connect(f); f.connect(g); g.connect(out);
        src.start(tt, Math.random() * 2.5, 0.05);
      }
    } else if (type === 'bell' || type === 'chime') {
      // bell: long, low partials dominate; chime: short and bright, the upper partials ring
      const [, f0, dur, gain] = L, chime = type === 'chime';
      for (let i = 0; i < BELL_PARTIALS.length; i++) {
        const g = ctx.createGain(); g.connect(out);
        const d = chime ? dur / (1 + i * 0.35) : dur / (1 + i * 0.8);
        this._osc('sine', f0 * BELL_PARTIALS[i], t, d, g, sp.detune);
        this._env(g, t, chime ? gain / (1 + i * 0.5) : gain / (1 + i * 1.4), chime ? 0.002 : 0.005, d);
      }
    } else if (type === 'glass') {
      // Ithrax: two sines 4.5 Hz apart (the cold beating of a wet glass rim) and a faint octave
      const [, f, dur, gain] = L;
      const g = ctx.createGain(); g.connect(out);
      this._osc('sine', f, t, dur, g, sp.detune); this._osc('sine', f + 4.5, t, dur, g, sp.detune);
      const g2 = ctx.createGain(); g2.connect(out);
      this._osc('sine', f * 2.01, t, dur * 0.5, g2, sp.detune);
      this._env(g, t, gain * 0.5, 0.004, dur); this._env(g2, t, gain * 0.15, 0.002, dur * 0.5);
    } else if (type === 'growl') {
      // Oumbra: a saw rising a fifth through a band-pass that opens like a throat
      const [, f, dur, gain] = L;
      const flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = 'bandpass'; flt.Q.value = 5;
      flt.frequency.setValueAtTime(260, t); flt.frequency.exponentialRampToValueAtTime(1400, t + dur);
      flt.connect(g); g.connect(out);
      const o = this._osc('sawtooth', f, t, dur, flt, sp.detune);
      o.frequency.exponentialRampToValueAtTime(f * 1.5, t + dur);
      this._env(g, t, gain, 0.03, dur);
    } else if (type === 'hum') {
      // Saal: a sub-bass sine and its octave, slow in and slow out ("bone hum")
      const [, f, dur, gain] = L;
      const g = ctx.createGain(); g.connect(out);
      this._osc('sine', f, t, dur, g, sp.detune);
      const g2 = ctx.createGain(); g2.gain.value = 0.3; g2.connect(g);
      this._osc('sine', f * 2, t, dur, g2, sp.detune);
      this._env(g, t, gain, Math.min(0.12, dur * 0.3), dur);
    } else if (type === 'whisper') {
      // the Unnamed: noise through two vocal formants that slide (F1 ~500 to 800 Hz,
      // F2 ~2400 to 1100 Hz, a voice moving from "ee" to "oh"), stuttering
      const [, dur, gain] = L;
      const src = ctx.createBufferSource(); src.buffer = this.s.noiseBuf;
      const g = ctx.createGain(); g.connect(out);
      const F1 = 500 + Math.random() * 100, F2 = 1100 + Math.random() * 200;
      for (let k = 0; k < 2; k++) {
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 9;
        f.frequency.setValueAtTime(k ? 2400 : F1, t); f.frequency.exponentialRampToValueAtTime(k ? F2 : 800, t + dur);
        src.connect(f); f.connect(g);
      }
      g.gain.setValueAtTime(0.0001, t);
      const steps = Math.max(3, Math.round(dur * 14));
      for (let i = 0; i < steps; i++) g.gain.setValueAtTime(gain * (i % 2 ? 0.25 : 1) * (1 - (i / steps) * 0.6), t + (i / steps) * dur);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      src.start(t, Math.random() * 2, dur + 0.1);
    } else if (type === 'swell') {
      // the Unnamed: a reversed swell, growing and sliding flat, that stops dead
      const [, f, dur, gain] = L;
      const flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = 'lowpass'; flt.frequency.setValueAtTime(300, t); flt.frequency.exponentialRampToValueAtTime(3000, t + dur);
      flt.connect(g); g.connect(out);
      for (const k of [1, 1.06]) { const o = this._osc('sawtooth', f * k, t, dur, flt, sp.detune); o.frequency.exponentialRampToValueAtTime(f * k * 0.8, t + dur); }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.95); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    } else if (type === 'wrong') {
      // The Choir's tongue: two saws a little more than a semitone apart, ring-modulated
      // at 37 Hz (a growl that belongs to no instrument), sliding down a fourth, with a
      // swell that cuts off instead of fading.
      const [, f0, dur, gain] = L;
      const a = ctx.createOscillator(), b = ctx.createOscillator(), rm = ctx.createGain(), mod = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      a.type = b.type = 'sawtooth';
      a.frequency.setValueAtTime(f0, t); a.frequency.exponentialRampToValueAtTime(f0 * 0.75, t + dur);
      b.frequency.setValueAtTime(f0 * 1.067, t); b.frequency.exponentialRampToValueAtTime(f0 * 0.79, t + dur);
      mod.frequency.value = 37;
      rm.gain.value = 0;
      mod.connect(rm.gain);
      f.type = 'lowpass'; f.frequency.value = 2200;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      a.connect(rm); b.connect(rm); rm.connect(f); f.connect(g); g.connect(out);
      for (const o of [a, b, mod]) { o.start(t); o.stop(t + dur + 0.05); }
    }
  }

  _play(layers, sp, pos = null, delay = 0) {
    if (!this._ok() || !layers || !layers.length) return null;
    const out = this._bus(sp, pos), t = this.s.ctx.currentTime + delay;
    for (const L of layers) { try { this._layer(L, out, t, sp); } catch { /* a bad layer is silent */ } }
    return out;
  }

  // sp: spellstyle.js voiceSound(); hand / at: world points.
  cast(sp, hand = null) { this._play(sp.cast, sp, hand); }
  impact(sp, at = null) { this._play(sp.impact, sp, at); }

  // The sound of something flying for dur seconds: the Voice's travel layers stretched
  // to the flight and a rushing band of noise, following getPos(slot) each frame.
  travel(sp, dur, from = null, slot = -1, getPos = null) {
    if (!this._ok() || dur < 0.08) return;
    const layers = (sp.travel || []).map((L) => withDur(L, dur));
    layers.push(['noise', 'bandpass', 2400, 600, 1.5, dur, 0.25, 0.02]);
    const out = this._play(layers, sp, from);
    if (out && out.panner && getPos && slot >= 0) {
      const m = this.movers.find((x) => !x.p) || this.movers[0];
      m.p = out.panner; m.slot = slot; m.get = getPos; m.until = this.s.ctx.currentTime + dur + 0.1;
    }
  }

  // A quiet held tone while a Verse is readied (its Voice's pitch and wave); stopped on release or cancel.
  ready(sp) {
    this.unready();
    if (!this._ok()) return;
    const ctx = this.s.ctx, t = ctx.currentTime;
    const [f, wave, beat] = READY[sp.voice] || READY.SAAL;
    const out = this._bus({ gain: sp.gain * 0.35, lowpass: sp.lowpass, voice: null });
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = wave === 'sawtooth' ? 420 : 4000;
    const g = ctx.createGain();
    const o = ctx.createOscillator(); o.type = wave; o.frequency.value = f; o.detune.value = sp.detune;
    const l = ctx.createOscillator(), lg = ctx.createGain();
    const unn = sp.voice === 'UNNAMED';
    l.frequency.value = unn ? 13 : 5.5; lg.gain.value = unn ? f * 0.06 : 6;   // a slow vibrato: the Verse held on the tongue; the Unnamed's shudders
    l.connect(lg); lg.connect(o.frequency);
    o.connect(flt); flt.connect(g); g.connect(out);
    const extra = [];
    if (beat) { const o2 = ctx.createOscillator(); o2.type = wave; o2.frequency.value = f + beat; o2.connect(flt); o2.start(t); extra.push(o2); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
    o.start(t); l.start(t);
    this.hum = { o, l, g, extra };
  }
  unready() {
    if (!this.hum || !this.s || !this.s.ctx) { this.hum = null; return; }
    const { o, l, g, extra } = this.hum, t = this.s.ctx.currentTime;
    try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.04); o.stop(t + 0.2); l.stop(t + 0.2); for (const x of extra) x.stop(t + 0.2); } catch { /* already stopped */ }
    this.hum = null;
  }

  // A dull fizzle: out of range, nothing to aim at, a Verse that falls apart.
  fizzle() {
    if (!this._ok()) return;
    const sp = { gain: 0.06, detune: 0, voice: null };
    const out = this._bus(sp), t = this.s.ctx.currentTime;
    this._layer(['noise', 'lowpass', 900, 200, 0.7, 0.35, 0.5], out, t, sp);
    this._layer(['tones', [220], 'triangle', 0.25, 0.3, 0.6], out, t, sp);
  }
}

// A travel layer with its duration replaced by the flight's (where the duration sits
// differs by layer type).
export function withDur(L, dur) {
  const c = L.slice();
  switch (L[0]) {
    case 'glass': case 'growl': case 'hum': case 'bell': case 'chime': case 'swell': case 'wrong': c[2] = dur; break;
    case 'whisper': c[1] = dur; break;
    case 'tones': case 'thump': c[3] = dur; break;
    case 'crackle': c[4] = dur; break;
    case 'noise': c[5] = dur; break;
  }
  return c;
}
