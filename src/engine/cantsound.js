// CAST FEEL: how the Cant sounds. Each kind of effect has its own short cast, travel
// and impact sound (cantaim.js soundParams), synthesised with WebAudio on the
// soundscape's own context and noise buffers (audio.js), no files and no downloads.
// Everything goes through the soundscape's master gain, so the U mute and the master
// volume apply. Loud Vulgar Verses add the Choir's 'wrong' layer (detuned saws through
// a ring modulator, sliding flat); SOFT-sealed Verses are quiet and muffled.

const BELL_PARTIALS = [1, 2.76, 5.4, 8.93];       // a struck bar/bell's inharmonic modes (free-free beam ratios)

export class CantSound {
  constructor(soundscape) {
    this.s = soundscape;
    this.hum = null;
  }

  _ok() { return this.s && typeof this.s.ensureActive === 'function' && this.s.ensureActive() && this.s.master; }

  // A bus for one sound: gain (and a low-pass for sealed Verses) into the master,
  // panned slightly and quieter with distance.
  _bus(sp, dist = 0) {
    const ctx = this.s.ctx;
    const g = ctx.createGain();
    g.gain.value = sp.gain / (1 + Math.max(0, dist) / 18);
    let head = g;
    if (sp.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = sp.lowpass;
      g.connect(f); f.connect(this.s.master);
    } else g.connect(this.s.master);
    return head;
  }

  _layer(L, out, t, sp) {
    const ctx = this.s.ctx, type = L[0];
    if (type === 'thump') {
      const [, f0, f1, dur, gain] = L;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
      o.detune.value = sp.detune;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    } else if (type === 'noise') {
      const [, ftype, f0, f1, q, dur, gain, attack = 0.01] = L;
      const src = ctx.createBufferSource();
      src.buffer = this.s.noiseBuf;
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = ftype; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t, Math.random() * 2, dur + 0.1);
    } else if (type === 'tones') {
      const [, freqs, wave, dur, gain, glide = 1] = L;
      for (const fq of freqs) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = wave; o.detune.value = sp.detune;
        o.frequency.setValueAtTime(fq, t);
        if (glide !== 1) o.frequency.exponentialRampToValueAtTime(fq * glide, t + dur);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain / freqs.length, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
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
    } else if (type === 'bell') {
      const [, f0, dur, gain] = L;
      BELL_PARTIALS.forEach((k, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f0 * k; o.detune.value = sp.detune;
        const d = dur / (1 + i * 0.8);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain / (1 + i * 1.4), t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + d);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
      });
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

  _play(layers, sp, dist = 0, delay = 0) {
    if (!this._ok() || !layers || !layers.length) return;
    const out = this._bus(sp, dist), t = this.s.ctx.currentTime + delay;
    for (const L of layers) { try { this._layer(L, out, t, sp); } catch {} }
  }

  cast(sp) { this._play(sp.cast, sp); }
  impact(sp, dist = 0) { this._play(sp.impact, sp, dist); }

  // A hum while something flies, for dur seconds (its pitch drops a little as it goes away).
  travel(sp, dur) {
    if (!this._ok() || dur < 0.08) return;
    const L = sp.travel[0], ctx = this.s.ctx, t = ctx.currentTime, out = this._bus(sp);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = L[2]; o.detune.value = sp.detune;
    o.frequency.setValueAtTime(L[1][0], t); o.frequency.exponentialRampToValueAtTime(L[1][0] * 0.82, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(L[4] * 0.5, t + 0.04); g.gain.setValueAtTime(L[4] * 0.5, t + Math.max(0.05, dur - 0.08)); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    this._layer(['noise', 'bandpass', 2400, 600, 1.5, dur, 0.25, 0.02], out, t, sp);
  }

  // A quiet held tone while a Verse is readied (its Voice's pitch); stopped on release or cancel.
  ready(sp) {
    this.unready();
    if (!this._ok()) return;
    const ctx = this.s.ctx, t = ctx.currentTime, out = this._bus({ ...sp, gain: sp.gain * 0.35 });
    const o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = sp.travel[0][1][0] * 0.5; o.detune.value = sp.detune;
    l.frequency.value = 5.5; lg.gain.value = 6; l.connect(lg); lg.connect(o.frequency);   // a slow vibrato: the Verse held on the tongue
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
    o.connect(g); g.connect(out); o.start(t); l.start(t);
    this.hum = { o, l, g };
  }
  unready() {
    if (!this.hum || !this.s.ctx) { this.hum = null; return; }
    const { o, l, g } = this.hum, t = this.s.ctx.currentTime;
    try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.04); o.stop(t + 0.2); l.stop(t + 0.2); } catch {}
    this.hum = null;
  }

  // A dull fizzle: out of range, nothing to aim at, a Verse that falls apart.
  fizzle() {
    if (!this._ok()) return;
    const out = this._bus({ gain: 0.06, detune: 0 }), t = this.s.ctx.currentTime;
    this._layer(['noise', 'lowpass', 900, 200, 0.7, 0.35, 0.5], out, t, { detune: 0 });
    this._layer(['tones', [220], 'triangle', 0.25, 0.3, 0.6], out, t, { detune: 0 });
  }
}
