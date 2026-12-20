// MUSIC SYNTH (browser): the score's instruments in WebAudio and the mixing
// graph they play into (MUSIC.md). Every sound is synthesised; there are no
// recordings, so the score is original and free of licences.
//
// Graph, made once:  notes -> deck (one per cue, for crossfades) -> dry bus
//   and reverb send -> convolver (generated hall) -> compressor -> duck ->
//   music volume -> the soundscape's master (so U mutes it and the master
//   volume applies). Combat drums go through the percussion bus, whose level
//   follows the fight. Each deck has its own vowel-formant bank for the Choir.
// Per note: 2-8 short-lived nodes that stop and are released when the note
// ends; persistent nodes ~40 (buses, reverb, decks, two LFOs).
//
// Instruments: pad (two detuned saws + a triangle an octave down, low-pass
// filter that opens and closes slowly), sub (sine), lead (FM glass/bowed tone,
// modulator 1:1 whose index swells like a bow, slow vibrato), bell (muted:
// four inharmonic partials of a tuned bell), pluck (Karplus-Strong tones made
// once and re-pitched), choir (two saws through "ah"/"aw" formant filters),
// drum and drumhi (a falling sine for the head and a burst of filtered noise).

import { impulseResponse, karplusStrong, BELL_PARTIALS, FORMANTS, FORMANT_BW, FORMANT_GAIN, velAmp } from './musicdsp.js';
import { midiToHz } from './musictheory.js';

// Peak amplitude of each instrument at velocity 1 (before the bus levels).
// Game-mix numbers (not measurements): set by ear for a bed at about -18 dBFS.
export const INST_LEVEL = { pad: 0.05, sub: 0.14, lead: 0.085, bell: 0.07, pluck: 0.2, choir: 0.045, drum: 0.55, drumhi: 0.22 };
const PLUCK_BASES = [55, 110, 220, 440];   // Hz of the pre-made string tones (A1..A4)

export class MusicSynth {
  constructor(ctx, destination) {
    this.ctx = ctx;
    const sr = ctx.sampleRate;
    this.vol = ctx.createGain();
    this.vol.gain.value = 0.6;
    this.vol.connect(destination);
    this.duckNode = ctx.createGain();
    this.duckNode.connect(this.vol);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.knee.value = 12; this.comp.ratio.value = 3;
    this.comp.attack.value = 0.02; this.comp.release.value = 0.4;
    this.comp.connect(this.duckNode);
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.85;
    this.dry.connect(this.comp);
    // the hall: 3.6 s of generated response, RT60 3.2 s (a large stone room)
    this.reverb = ctx.createConvolver();
    this.reverb.normalize = false;
    const ir = impulseResponse(sr, 3.6, { rt60: 3.2 });
    const irBuf = ctx.createBuffer(2, ir[0].length, sr);
    irBuf.getChannelData(0).set(ir[0]); irBuf.getChannelData(1).set(ir[1]);
    this.reverb.buffer = irBuf;
    this.revOut = ctx.createGain();
    this.revOut.gain.value = 0.9;
    this.reverb.connect(this.revOut); this.revOut.connect(this.comp);
    // percussion bus (the combat layer)
    this.perc = ctx.createGain();
    this.perc.gain.value = 0;
    this.perc.connect(this.dry);
    const ps = ctx.createGain(); ps.gain.value = 0.25; this.perc.connect(ps); ps.connect(this.reverb);
    // shared vibrato: ~5 Hz on the lead, slower and wider on the choir (cents, into .detune)
    this.vibLead = this._lfo(4.8, 9);
    this.vibChoir = this._lfo(5.4, 14);
    // noise for the drums (1 s, made once)
    this.noise = ctx.createBuffer(1, sr, sr);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // the plucked string at four base pitches, re-pitched by playbackRate (at most +-6 semitones of stretch)
    this.plucks = PLUCK_BASES.map((hz) => {
      const ks = karplusStrong(sr, hz, hz < 100 ? 3.2 : 2.4, { damp: 0.996, soft: 0.55 });
      const b = ctx.createBuffer(1, ks.data.length, sr);
      b.getChannelData(0).set(ks.data);
      return { hz: ks.hz, buf: b };
    });
  }

  _lfo(hz, cents) {
    const o = this.ctx.createOscillator();
    o.frequency.value = hz;
    const g = this.ctx.createGain();
    g.gain.value = cents;
    o.connect(g);
    o.start();
    return g;
  }

  // A deck: one cue's output, with its own crossfade gain and formant bank.
  makeDeck() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.55;
    gain.connect(send); send.connect(this.reverb);
    // the Choir's vowel: three band-pass formants in parallel
    const vowelIn = ctx.createGain();
    const vowelOut = ctx.createGain();
    vowelOut.gain.value = 2.2;
    const formants = [];
    for (let i = 0; i < 3; i++) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = FORMANTS.ah[i];
      f.Q.value = FORMANTS.ah[i] / FORMANT_BW[i];
      const g = ctx.createGain(); g.gain.value = FORMANT_GAIN[i];
      vowelIn.connect(f); f.connect(g); g.connect(vowelOut);
      formants.push(f);
    }
    vowelOut.connect(gain);
    return { gain, send, vowelIn, formants, cue: null, seq: null, fadeEnd: 0, out: false, busyUntil: 0 };
  }

  // Slowly move a deck's vowel between "ah" and "aw" (called rarely).
  setVowel(deck, x, t) {
    for (let i = 0; i < 3; i++) {
      const f = FORMANTS.ah[i] + (FORMANTS.aw[i] - FORMANTS.ah[i]) * x;
      deck.formants[i].frequency.setTargetAtTime(f, t, 2.5);
    }
  }

  // Play one note: inst, midi, vel at time t for dur seconds into `deck`
  // (or the percussion bus). Returns when the note's sound has ended (s).
  note(inst, midi, vel, t, dur, deck, toPerc = false) {
    const ctx = this.ctx;
    const dest = toPerc ? this.perc : deck.gain;
    const amp = velAmp(vel) * (INST_LEVEL[inst] || 0.05);
    const hz = midiToHz(midi);
    switch (inst) {
      case 'pad': {
        const att = Math.min(2.5, dur * 0.4), rel = 3;
        const end = t + dur + rel;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.Q.value = 0.8;
        f.frequency.setValueAtTime(hz * 1.5 + 120, t);
        f.frequency.linearRampToValueAtTime(hz * (3 + 5 * vel) + 300, t + Math.max(att, dur * 0.55));
        f.frequency.linearRampToValueAtTime(hz * 1.2 + 100, end);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amp, t + att);
        g.gain.setValueAtTime(amp, t + dur);
        g.gain.linearRampToValueAtTime(0, end);
        f.connect(g); g.connect(dest);
        for (let i = 0; i < 3; i++) {
          const o = ctx.createOscillator();
          o.type = i < 2 ? 'sawtooth' : 'triangle';
          o.frequency.value = i < 2 ? hz : hz / 2;
          o.detune.value = i === 0 ? -7 : i === 1 ? 7 : 0;
          o.connect(f); o.start(t); o.stop(end + 0.05);
        }
        return end;
      }
      case 'sub': {
        const end = t + dur + 2;
        const o = ctx.createOscillator();
        o.frequency.value = hz;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amp, t + Math.min(1.5, dur * 0.3));
        g.gain.setValueAtTime(amp, t + dur);
        g.gain.linearRampToValueAtTime(0, end);
        o.connect(g); g.connect(dest); o.start(t); o.stop(end + 0.05);
        return end;
      }
      case 'lead': {
        // FM: carrier and modulator at the same frequency (a 1:1 ratio gives all
        // harmonics, like a bowed string); the index swells with the bow and
        // settles, so the tone opens and then turns glassy.
        const att = Math.min(0.6, 0.15 + dur * 0.1), rel = Math.min(2.5, 0.6 + dur * 0.3);
        const end = t + dur + rel;
        const c = ctx.createOscillator(); c.frequency.value = hz;
        const m = ctx.createOscillator(); m.frequency.value = hz;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(0, t);
        mg.gain.linearRampToValueAtTime(hz * (0.8 + 1.4 * vel), t + att * 1.5);
        mg.gain.linearRampToValueAtTime(hz * 0.35, t + dur + rel * 0.5);
        m.connect(mg); mg.connect(c.frequency);
        this.vibLead.connect(c.detune);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amp, t + att);
        g.gain.setValueAtTime(amp * 0.85, t + dur);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        c.connect(g); g.connect(dest);
        c.start(t); m.start(t); c.stop(end + 0.05); m.stop(end + 0.05);
        c.onended = () => { try { this.vibLead.disconnect(c.detune); } catch (e) { /* already gone */ } };
        return end;
      }
      case 'bell': {
        let end = t;
        for (const p of BELL_PARTIALS) {
          const d = p.decay * (0.6 + 0.4 * vel);
          const e = t + d;
          if (e > end) end = e;
          const o = ctx.createOscillator();
          o.frequency.value = hz * p.ratio;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(amp * p.level, t + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0001, e);
          o.connect(g); g.connect(dest); o.start(t); o.stop(e + 0.05);
        }
        return end;
      }
      case 'pluck': {
        let best = this.plucks[0];
        for (const p of this.plucks) if (Math.abs(Math.log(hz / p.hz)) < Math.abs(Math.log(hz / best.hz))) best = p;
        const s = ctx.createBufferSource();
        s.buffer = best.buf;
        s.playbackRate.value = hz / best.hz;
        const len = best.buf.duration / s.playbackRate.value;
        const end = t + Math.min(len, dur + 1.2);
        const g = ctx.createGain();
        g.gain.setValueAtTime(amp, t);
        g.gain.setValueAtTime(amp, Math.max(t, end - 0.4));
        g.gain.linearRampToValueAtTime(0, end);
        s.connect(g); g.connect(dest); s.start(t); s.stop(end + 0.05);
        return end;
      }
      case 'choir': {
        const att = Math.min(2.2, dur * 0.35), rel = 2.5;
        const end = t + dur + rel;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amp, t + att);
        g.gain.setValueAtTime(amp, t + dur);
        g.gain.linearRampToValueAtTime(0, end);
        g.connect(toPerc ? this.perc : deck.vowelIn);
        for (let i = 0; i < 2; i++) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = hz;
          o.detune.value = i ? 11 : -11;
          this.vibChoir.connect(o.detune);
          o.connect(g); o.start(t); o.stop(end + 0.05);
          o.onended = () => { try { this.vibChoir.disconnect(o.detune); } catch (e) { /* already gone */ } };
        }
        return end;
      }
      case 'drum':
      case 'drumhi': {
        const hi = inst === 'drumhi';
        const len = hi ? 0.35 : 1.1;
        const end = t + len;
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(hz * (hi ? 1.6 : 2.0), t);
        o.frequency.exponentialRampToValueAtTime(hz * (hi ? 0.9 : 0.62), t + (hi ? 0.08 : 0.18));
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        o.connect(g); g.connect(dest); o.start(t); o.stop(end + 0.05);
        // the skin's slap: a short burst of filtered noise
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = hi ? 'bandpass' : 'lowpass';
        f.frequency.value = hi ? 1800 : 700;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(amp * (hi ? 0.5 : 0.35), t);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + (hi ? 0.06 : 0.12));
        n.connect(f); f.connect(ng); ng.connect(dest);
        n.start(t, Math.random() * 0.5, 0.15); n.stop(t + 0.16);
        return end;
      }
      default:
        return t;
    }
  }
}
