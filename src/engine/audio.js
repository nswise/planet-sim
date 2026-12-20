// Procedural Web Audio soundscape: wind, rain, thunder, coast/river surf, fire crackle,
// Gloam resonance, cave/interior muffling, surface-matched footsteps, tree-fall crash,
// hinged door creaks, and digging/chopping hits. Zero external audio assets required.

import { computeAmbientMix, footstepParams } from './audiomath.js';

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.master = null;
    this.muffle = null;
    this.noiseBuf = null;
    this.pinkBuf = null;
    this.windGain = null;
    this.windFilt = null;
    this.galeGain = null;
    this.galeFilt = null;
    this.rainGain = null;
    this.surfGain = null;
    this.fireGain = null;
    this.gloamGain = null;
    this.lastThunder = 0;
    this.crackleAcc = 0;
    this.onMuteChange = null;
    // Lazy-loaded real field-recording sample bank (build/audio/<id>.js, works over file://)
    this.samples = new Map();     // id -> AudioBuffer
    this.loading = new Set();
    this.loopNodes = {};          // id -> { src, gain }
  }

  _loadSample(id, onReady = null) {
    if (!this.ctx) return;
    if (this.samples.has(id)) { if (onReady) onReady(this.samples.get(id)); return; }
    if (this.loading.has(id)) return;
    this.loading.add(id);
    const decodeB64 = (b64) => {
      if (!b64 || !this.ctx) return;
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this.ctx.decodeAudioData(bytes.buffer.slice(0)).then((buf) => {
          this.samples.set(id, buf);
          if (onReady) onReady(buf);
        }).catch(() => {});
      } catch {}
    };
    if (window.__audioPack && window.__audioPack[id]) { decodeB64(window.__audioPack[id]); return; }
    if (typeof document === 'undefined') return;
    const sc = document.createElement('script');
    sc.src = `build/audio/${id}.js`;
    sc.onload = () => decodeB64(window.__audioPack && window.__audioPack[id]);
    document.head.appendChild(sc);
  }

  _startLoopSample(id, dest) {
    this._loadSample(id, (buf) => {
      if (!this.ctx || this.loopNodes[id]) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(dest);
      src.start();
      this.loopNodes[id] = { src, gain };
    });
  }

  _playSample(id, { gain = 0.25, rate = 1.0, offset = 0, dur = null, dest = null } = {}) {
    const buf = this.samples.get(id);
    if (!buf || !this.ctx) { this._loadSample(id); return false; }
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, t);
    const g = ctx.createGain();
    const playDur = dur ? Math.min(dur, Math.max(0.05, buf.duration - offset)) : Math.max(0.05, buf.duration - offset);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, playDur * 0.2));
    g.gain.setValueAtTime(gain, t + Math.max(0.02, playDur - 0.05));
    g.gain.exponentialRampToValueAtTime(0.001, t + playDur);
    src.connect(g);
    g.connect(dest || this.master);
    src.start(t, Math.max(0, Math.min(offset, Math.max(0, buf.duration - 0.08))), playDur + 0.02);
    return true;
  }

  unlock() {
    if (this.ready || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;

      // Build reusable 3-second white & pink noise buffers once
      const sr = ctx.sampleRate;
      const len = sr * 3;
      this.noiseBuf = ctx.createBuffer(1, len, sr);
      this.pinkBuf = ctx.createBuffer(1, len, sr);
      const wn = this.noiseBuf.getChannelData(0);
      const pn = this.pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        wn[i] = w;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        pn[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(ctx.destination);

      // Shelter low-pass filter (muffles exterior wind/rain inside caves, cottages & underwater)
      this.muffle = ctx.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = 16000;
      this.muffle.Q.value = 0.7;
      this.muffle.connect(this.master);

      const loopNoise = (buf, filterType, freq, q, dest) => {
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        const flt = ctx.createBiquadFilter();
        flt.type = filterType; flt.frequency.value = freq; flt.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(flt); flt.connect(g); g.connect(dest);
        src.start();
        return { src, flt, g };
      };

      const wind = loopNoise(this.pinkBuf, 'bandpass', 260, 1.1, this.muffle);
      this.windFilt = wind.flt; this.windGain = wind.g;

      // High-Q howling gale whistle over ridges & violent storms
      const gale = loopNoise(this.pinkBuf, 'bandpass', 680, 6.5, this.muffle);
      this.galeFilt = gale.flt; this.galeGain = gale.g;

      const rain = loopNoise(this.noiseBuf, 'bandpass', 3400, 0.55, this.muffle);
      this.rainGain = rain.g;

      const surf = loopNoise(this.pinkBuf, 'lowpass', 320, 0.8, this.muffle);
      this.surfGain = surf.g;

      const fire = loopNoise(this.pinkBuf, 'bandpass', 950, 1.1, this.master);
      this.fireGain = fire.g;

      // Subtle eerie harmonic drone for strong Gloam magic winds
      const osc1 = ctx.createOscillator(), osc2 = ctx.createOscillator();
      osc1.type = 'sine'; osc1.frequency.value = 55;
      osc2.type = 'triangle'; osc2.frequency.value = 82.41;
      const gFlt = ctx.createBiquadFilter();
      gFlt.type = 'lowpass'; gFlt.frequency.value = 180;
      this.gloamGain = ctx.createGain();
      this.gloamGain.gain.value = 0;
      osc1.connect(gFlt); osc2.connect(gFlt); gFlt.connect(this.gloamGain); this.gloamGain.connect(this.master);
      osc1.start(); osc2.start();

      this.ready = true;
      // MUSIC hook (see music.js, MUSIC.md): the score joins this context, under the same master (U mute, volume)
      if (this.onReady) { try { this.onReady(ctx, this.master); } catch (e) { /* the music must not stop the soundscape */ } }
      // Lazily attach real field-recording ambience loops & preload core SFX
      this._startLoopSample('wind_loop', this.muffle);
      this._startLoopSample('rain_loop', this.muffle);
      this._startLoopSample('surf_loop', this.muffle);
      this._startLoopSample('river_loop', this.muffle);
      this._startLoopSample('fire_loop', this.master);
      for (const id of ['step_snow', 'step_mud', 'step_wood', 'step_gravel', 'door_creak', 'tree_fall', 'wolf_howl', 'quake', 'bell_toll']) {
        this._loadSample(id);
      }
    } catch {
      this.ready = false;
    }
  }

  ensureActive() {
    if (!this.ready) this.unlock();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ready && !this.muted && this.ctx && this.ctx.state === 'running';
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.06);
    }
    if (this.onMuteChange) this.onMuteChange(this.muted);
    return this.muted;
  }

  toggleMute() {
    if (!this.ready) this.unlock();
    return this.setMuted(!this.muted);
  }

  update(state, dt = 0.016) {
    if (!this.ready || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const mix = computeAmbientMix(state);

    // Crossfade smoothly to real field-recording loops once decoded (synth stays seamlessly as fallback!)
    const hasWindS = !!this.loopNodes.wind_loop;
    const hasRainS = !!this.loopNodes.rain_loop;
    const hasSurfS = !!this.loopNodes.surf_loop;
    const hasRiverS = !!this.loopNodes.river_loop;
    const hasFireS = !!this.loopNodes.fire_loop;
    this.windGain.gain.setTargetAtTime(mix.windGain * (hasWindS ? 0.35 : 1.0), now, 0.14);
    this.windFilt.frequency.setTargetAtTime(mix.windFreq, now, 0.20);
    if (hasWindS) this.loopNodes.wind_loop.gain.gain.setTargetAtTime(mix.windGain * 1.15, now, 0.16);
    if (this.galeGain && this.galeFilt) {
      this.galeGain.gain.setTargetAtTime(mix.galeGain, now, 0.16);
      this.galeFilt.frequency.setTargetAtTime(mix.galeFreq, now, 0.22);
    }
    this.rainGain.gain.setTargetAtTime(mix.rainGain * (hasRainS ? 0.20 : 1.0), now, 0.25);
    if (hasRainS) this.loopNodes.rain_loop.gain.gain.setTargetAtTime(mix.rainGain * 1.15, now, 0.25);
    this.surfGain.gain.setTargetAtTime(mix.surfGain * (hasSurfS ? 0.25 : 1.0), now, 0.35);
    if (hasSurfS) this.loopNodes.surf_loop.gain.gain.setTargetAtTime(mix.surfGain * 1.15, now, 0.35);
    if (hasRiverS) this.loopNodes.river_loop.gain.gain.setTargetAtTime((mix.riverGain || 0) * 1.0, now, 0.35);
    this.fireGain.gain.setTargetAtTime(mix.fireGain * (hasFireS ? 0.20 : 1.0), now, 0.18);
    if (hasFireS) this.loopNodes.fire_loop.gain.gain.setTargetAtTime(mix.fireGain * 1.25, now, 0.18);
    this.gloamGain.gain.setTargetAtTime(mix.gloamGain, now, 0.5);
    this.muffle.frequency.setTargetAtTime(mix.muffleHz, now, 0.18);

    // Random wood-crackle spark pops near fire pits or wildfires
    if (!this.muted && mix.fireGain > 0.02) {
      this.crackleAcc += dt * (4 + mix.fireGain * 35);
      if (this.crackleAcc >= 1) {
        this.crackleAcc = 0;
        if (Math.random() < 0.55) this._pop(1600 + Math.random() * 2400, 0.025, 0.04 * (mix.fireGain / 0.18));
      }
    }

    // Automatic rolling thunder on lightning flashes
    if (state.flash && state.flash > 0.22 && now - this.lastThunder > 4.5) {
      this.lastThunder = now;
      this.playThunder(Math.min(1, state.flash));
    }
  }

  _pop(freq, dur, gain) {
    if (!this.ensureActive()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass'; flt.frequency.value = freq; flt.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 2.5, dur + 0.02);
  }

  playFootstep(surface = 'soil') {
    if (!this.ensureActive()) return;
    // Play randomized crisp slice from real recorded footsteps when available
    const map = { snow: 'step_snow', mud: 'step_mud', wet: 'step_mud', wood: 'step_wood', rock: 'step_gravel', sand: 'step_gravel', soil: 'step_gravel' };
    const sid = map[surface] || 'step_gravel';
    const buf = this.samples.get(sid);
    if (buf) {
      const off = buf.duration > 0.6 ? Math.random() * Math.max(0.05, buf.duration - 0.35) : 0;
      if (this._playSample(sid, { gain: surface === 'snow' ? 0.26 : 0.22, rate: 0.9 + Math.random() * 0.22, offset: off, dur: 0.26 })) return;
    }
    const p = footstepParams(surface);
    const ctx = this.ctx, t = ctx.currentTime;
    const pitchJit = 0.88 + Math.random() * 0.24;

    // Filtered noise burst for tread texture (snow crunch, sand grit, mud squelch)
    const src = ctx.createBufferSource();
    src.buffer = p.crunch ? this.noiseBuf : this.pinkBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(p.freq * pitchJit, t);
    if (surface === 'mud') flt.frequency.exponentialRampToValueAtTime(240, t + p.dur);
    flt.Q.value = p.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(p.gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t + p.dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 2.2, p.dur + 0.03);

    // Optional heel-thump / hollow-wood / stone-tap body resonance
    if (p.toneHz > 0) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(p.toneHz * pitchJit, t);
      osc.frequency.exponentialRampToValueAtTime(p.toneHz * 0.45, t + p.dur * 0.8);
      const og = ctx.createGain();
      og.gain.setValueAtTime(p.gain * 0.55, t);
      og.gain.exponentialRampToValueAtTime(0.0008, t + p.dur * 0.85);
      osc.connect(og); og.connect(this.master);
      osc.start(t); osc.stop(t + p.dur);
    }
  }

  playThunder(strength = 0.8) {
    if (!this.ensureActive()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.15 + Math.random() * 0.35;
    const dur = 2.6 + strength * 2.2;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf; src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(420 + strength * 300, t);
    flt.frequency.exponentialRampToValueAtTime(65, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.36 * strength, t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.muffle);
    src.start(t); src.stop(t + dur + 0.05);
  }

  playTreeCrash(distM = 6) {
    if (!this.ensureActive()) return;
    const atten = Math.max(0.08, Math.min(1, 1 - distM / 34));
    if (this._playSample('tree_fall', { gain: 0.48 * atten, rate: 0.92 + Math.random() * 0.14, dur: 3.2 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Heavy low thud + foliage/branch crackle burst
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.45);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.42 * atten, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc.connect(og); og.connect(this.master);
    osc.start(t); osc.stop(t + 0.52);

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass'; flt.frequency.setValueAtTime(1400, t);
    flt.frequency.exponentialRampToValueAtTime(180, t + 0.75);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.32 * atten, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    src.connect(flt); flt.connect(ng); ng.connect(this.master);
    src.start(t, Math.random() * 1.5, 0.85);
  }

  playDoor(opening = true) {
    if (!this.ensureActive()) return;
    if (this._playSample('door_creak', { gain: 0.26, rate: opening ? 1.0 : 0.88, offset: opening ? 0 : 0.5, dur: 0.85 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Moody creaking wood hinge sweep + iron latch click
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 135 : 190, t);
    osc.frequency.exponentialRampToValueAtTime(opening ? 215 : 115, t + 0.32);
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass'; flt.frequency.value = 540; flt.Q.value = 6.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.085, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(flt); flt.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.36);
    this._pop(2200, 0.03, 0.09);
  }

  playDigHit(kind = 'soil') {
    if (!this.ensureActive()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (kind === 'rite') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.25);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + 0.3);
      return;
    }
    const isRock = kind === 'rock' || kind === 'ore';
    const isWood = kind === 'wood';
    const f = isRock ? 2100 : isWood ? 420 : 580;
    this._pop(f * (0.9 + Math.random() * 0.2), isRock ? 0.07 : 0.11, isRock ? 0.16 : 0.14);
    if (isRock || isWood) {
      const osc = ctx.createOscillator();
      osc.type = isRock ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime((isRock ? 1180 : 155) * (0.92 + Math.random() * 0.16), t);
      osc.frequency.exponentialRampToValueAtTime(isRock ? 820 : 78, t + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(isRock ? 0.09 : 0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + 0.12);
    }
  }

  playCantVoice(voice = 'SAAL', vulgar = false, soft = false) {
    if (!this.ensureActive()) return;
    // Layer real bronze bell toll on Saal / Founder Seal castings
    if (voice === 'SAAL' || soft) {
      this._playSample('bell_toll', { gain: soft ? 0.16 : 0.26, rate: voice === 'SAAL' ? 0.68 : 1.12, dur: 2.2 });
    }
    const ctx = this.ctx, t = ctx.currentTime;
    const vol = soft ? 0.07 : vulgar ? 0.16 : 0.11;
    // Signature harmonic profile per Voice (CANT.md Section 1)
    const chords = {
      ITHRAX:  [587.3, 880.0, 1174.6],   // cold crystalline violet chime
      OUMBRA:  [220.0, 329.6, 440.0],    // crackling storm resonance
      SAAL:    [73.4, 110.0, 146.8],     // deep Drowned Bell sub-bass toll
      UNNAMED: [123.5, 130.8, 185.0],    // eerie dissonant chorus
      FOUNDER: [523.25, 783.99, 1046.5], // warm metallic gold seal chime
    };
    const freqs = soft ? chords.FOUNDER : (chords[voice] || chords.SAAL);
    const dur = voice === 'SAAL' ? 1.5 : 0.95;
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = voice === 'OUMBRA' ? 'sawtooth' : voice === 'SAAL' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], t);
      if (voice === 'UNNAMED') osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.92, t + dur);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass'; flt.frequency.value = voice === 'SAAL' ? 360 : 2400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol / freqs.length, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc.connect(flt); flt.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + dur + 0.04);
    }
  }

  playQuake(mag = 6.5) {
    if (!this.ensureActive()) return;
    this._playSample('quake', { gain: 0.58, rate: 0.78, dur: 3.8 });
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = 3.2 + Math.min(2.5, (mag - 4) * 0.7);
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf; src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(115, t);
    flt.frequency.exponentialRampToValueAtTime(42, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  playCreatureCall(id, distM = 40) {
    if (!this.ensureActive()) return;
    const atten = Math.max(0.05, Math.min(1, 1 - distM / 95));
    const ctx = this.ctx, t = ctx.currentTime;
    if (id === 'raven') {
      // Raspy double raven caw
      for (let k = 0; k < 2; k++) {
        const st = t + k * 0.34;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(520 + Math.random() * 60, st);
        osc.frequency.exponentialRampToValueAtTime(340, st + 0.22);
        const flt = ctx.createBiquadFilter();
        flt.type = 'bandpass'; flt.frequency.value = 1150; flt.Q.value = 3.5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(0.055 * atten, st + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.24);
        osc.connect(flt); flt.connect(g); g.connect(this.muffle);
        osc.start(st); osc.stop(st + 0.26);
      }
    } else if (id === 'wolf') {
      if (this._playSample('wolf_howl', { gain: 0.30 * atten, rate: 0.92 + Math.random() * 0.14, dur: 3.4, dest: this.muffle })) return;
      // Distant lonely timber wolf howl (synth fallback)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.55);
      osc.frequency.exponentialRampToValueAtTime(360, t + 1.45);
      osc.frequency.exponentialRampToValueAtTime(210, t + 2.1);
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = 460; flt.Q.value = 4.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075 * atten, t + 0.4);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.15);
      osc.connect(flt); flt.connect(g); g.connect(this.muffle);
      osc.start(t); osc.stop(t + 2.2);
    } else if (id === 'choir_stalker') {
      // Uncanny dissonant harmonic Choir whisper
      for (const hz of [118, 124.5, 177]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, t);
        osc.frequency.exponentialRampToValueAtTime(hz * 0.94, t + 1.8);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.038 * atten, t + 0.5);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.85);
        osc.connect(g); g.connect(this.master);
        osc.start(t); osc.stop(t + 1.9);
      }
    }
  }
}
