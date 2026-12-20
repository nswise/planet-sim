// COMBAT (slice 1): the sounds of a fight, synthesized with Web Audio on the
// game's own sound system (audio.js Soundscape: its context, master gain and
// noise buffer), so nothing is downloaded and audio.js is left alone.
// - hit(bleed, edge, harm, dist): the blow landing on the body. Flesh is a dull
//   thump (a falling sine at 70-140 Hz under a short band-passed noise slap);
//   horrors' ichor a lower, wetter thump with a detuned slide; a construct's
//   splinters a dry crack; a wight's ash a hiss.
// - dealt(kill): a short tick that says "your blow did harm" (two notes on a kill).
// - whiff(): the swish of a blow that met nothing.
// Loudness falls with distance as 1/r beyond 2 m (spherical spreading), cut off at 60 m.
// Every call is a few audio nodes that stop by themselves within 0.4 s.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class CombatSound {
  constructor(soundscape) {
    this.s = soundscape || null;
    this.lastDealt = 0;
    this.lastHit = 0;
  }
  _ok() { return !!(this.s && typeof this.s.ensureActive === 'function' && this.s.ensureActive() && this.s.ctx && this.s.master && this.s.noiseBuf); }

  _noise(t, dur, type, f0, f1, q, gain) {
    const ctx = this.s.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.s.noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.s.master);
    src.start(t, Math.random() * 2, dur + 0.03);
  }
  _tone(t, dur, type, f0, f1, gain) {
    const ctx = this.s.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0004, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    o.connect(g); g.connect(this.s.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  hit(bleed = 'blood', edge = 'blunt', harm = 0.2, dist = 2) {
    if (dist > 60 || !this._ok()) return;
    const now = this.s.ctx.currentTime;
    if (now - this.lastHit < 0.04) return;           // a burst of fire ticks or a spread of stones: one sound
    this.lastHit = now;
    const t = now + 0.005;
    const fall = clamp(2 / Math.max(2, dist), 0.05, 1);
    const k = clamp(0.35 + 1.6 * harm, 0.35, 1.2) * fall;
    const cut = edge === 'cut' || edge === 'chop' || edge === 'pierce' || edge === 'arrow';
    if (bleed === 'splinter') {
      this._noise(t, 0.07, 'highpass', 2600, 2600, 0.7, 0.22 * k);
      this._tone(t, 0.09, 'triangle', 420, 180, 0.12 * k);
    } else if (bleed === 'ash') {
      this._noise(t, 0.22, 'bandpass', 3200, 1400, 0.9, 0.12 * k);
      this._tone(t, 0.12, 'sine', 110, 60, 0.12 * k);
    } else if (bleed === 'ichor') {
      this._tone(t, 0.26, 'sine', 70, 38, 0.32 * k);
      this._tone(t, 0.2, 'sawtooth', 190, 133, 0.035 * k);    // a dissonant slide under it
      this._noise(t, 0.16, 'lowpass', 700, 240, 1.2, 0.2 * k);
    } else {
      // flesh (blood, or a spider's hemolymph): a thump, and a slap or a cut on top
      this._tone(t, 0.16, 'sine', bleed === 'hemolymph' ? 170 : 130, 62, 0.34 * k);
      this._noise(t, cut ? 0.08 : 0.11, 'bandpass', cut ? 2200 : 900, cut ? 1300 : 500, cut ? 1.4 : 1.1, 0.26 * k);
    }
  }

  dealt(kill = false) {
    if (!this._ok()) return;
    const now = this.s.ctx.currentTime;
    if (!kill && now - this.lastDealt < 0.06) return;
    this.lastDealt = now;
    const t = now + 0.01;
    this._tone(t, 0.05, 'sine', 1480, 1480, 0.05);
    if (kill) this._tone(t + 0.07, 0.12, 'sine', 990, 990, 0.06);
  }

  whiff(heavy = false) {
    if (!this._ok()) return;
    const t = this.s.ctx.currentTime + 0.005;
    this._noise(t, heavy ? 0.24 : 0.17, 'bandpass', heavy ? 420 : 700, heavy ? 1500 : 2600, 1.6, heavy ? 0.1 : 0.07);
  }
}
