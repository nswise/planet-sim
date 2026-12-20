// MUSIC (browser): the game's original score, synthesised in WebAudio
// (MUSIC.md). This module owns the cues, the crossfades and the hooks into the
// game; musicscore.js is the score as data, musicsched.js the timing and cue
// choice, musicsynth.js the instruments.
//
// API (also on window.__music; import { music } from './music.js'):
//   music.play(cue)       'title' | 'intro' | 'victory' | 'night' | 'farside' |
//                         'dungeon' | 'wink' | 'combat' pin that cue;
//                         'explore' or 'auto' hands the choice back to the game
//                         (day, night, Far Side, caves, the Wink, combat);
//                         'victory' is a sting: it plays once, then whatever
//                         was playing comes back; null or 'none' fades to silence.
//   music.setVolume(v)    0..1, the music's own level under the master (saved)
//   music.duck(a, s)      lower the music by a (0..1) for s seconds (narration)
//   music.state()         what is playing, voices, cost (for F3 and tests)
// Before the first click or key the browser keeps audio locked; play() calls
// made earlier are remembered and start when the soundscape unlocks.
//
// Game hooks (installMusic, one line in main.js, no key): it wraps
// soundscape.update (the frame's sound step: cave shade, altitude; the music's
// own work runs there, so F3 counts it under "sound") and livingWorld.update
// (up vector, sun height, the Wink's red). It reads hostile creatures near and
// fighting (weapons.js hostileUntil, the minds' attack mode) and the Heard
// meter's stage (heard.js) four times a second. U mute and the master volume
// apply because the score plays into the soundscape's master gain.

import { CUE_IDS, CUES } from './musicscore.js';
import { Sequencer, CueDirector, VoiceCounter, lookaheadFor, fadeCurve, fadeSeconds, duckGain, noteEnd, COMBAT, WAKE_MS, MAX_VOICES } from './musicsched.js';
import { MusicSynth } from './musicsynth.js';
import { makeRng } from './musictheory.js';
import { heardMeter, watchedShare } from './heard.js';
import { choirStage } from './cant.js';

const SAVE_KEY = 'planet-sim-music-v1';
const PINNABLE = new Set(CUE_IDS);
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function loadVolume() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SAVE_KEY) : null;
    const v = raw ? JSON.parse(raw).volume : 0.6;
    return typeof v === 'number' && v >= 0 && v <= 1 ? v : 0.6;
  } catch (e) { return 0.6; }
}

class Music {
  constructor() {
    this.ctx = null;
    this.synth = null;
    this.decks = [];
    this.cur = null;                 // the deck of the cue now playing
    this.mode = 'auto';              // 'auto' (the game chooses) | 'pinned'
    this.pinned = null;              // the pinned cue (null = silence)
    this.sting = null;               // { back: { mode, pinned } } while a sting plays
    this.director = new CueDirector();
    this.voices = new VoiceCounter(MAX_VOICES);
    this.volume = loadVolume();
    this.muted = () => false;
    this.rng = makeRng((Date.now() ^ 0x5eed) >>> 0);
    this.game = { watched: 1, sunDot: 1, eclRed: 0, cave: 0, hostile: 0, alt: 0 };
    this.heardTier = 0;
    this.lastWake = 0;
    this.lastFrameMs = -1e9;
    this.scanT = 0;
    this.percLevel = -1;
    this.vowelT = 0;
    this.costMs = 0;
    this.timer = null;
    this._curve = new Float32Array(48);
    this._ctxFn = () => ({ heardTier: this.heardTier });
    this._emitDeck = null;
    this._emit = (ev, t) => {
      if (this.muted()) return;
      const deck = this._emitDeck;
      if (!this.voices.tryAdd(t, noteEnd(ev.inst, t, ev.dur))) return;
      const end = this.synth.note(ev.inst, ev.midi, ev.vel, t, ev.dur, deck, ev.bus === 'perc');
      if (end > deck.busyUntil) deck.busyUntil = end;
    };
  }

  // The soundscape's context is ready: build the instruments and start.
  attach(ctx, master) {
    if (this.ctx || !ctx || !master) return false;
    const sr = +ctx.sampleRate;
    if (!(sr >= 8000) || typeof ctx.createConvolver !== 'function') return false;   // not a real AudioContext (node stand-ins)
    try {
      this.synth = new MusicSynth(ctx, master);
    } catch (e) { this.synth = null; return false; }
    this.ctx = ctx;
    this.synth.vol.gain.value = this.volume;
    this.lastWake = ctx.currentTime;
    if (this.mode === 'pinned' && this.pinned) this._start(this.pinned);
    if (typeof setInterval === 'function') {
      this.timer = setInterval(() => { if (nowMs() - this.lastFrameMs > 120) this.tick(); }, WAKE_MS);
      if (this.timer && typeof this.timer.unref === 'function') this.timer.unref();   // node: never keep a test alive
    }
    return true;
  }

  // ------------------------------------------------------------ the API
  play(cue) {
    if (cue === undefined) return this.mode === 'auto' ? 'auto' : this.pinned;
    if (cue === 'auto' || cue === 'explore') {
      this.sting = null;
      this.mode = 'auto';
      this.pinned = null;
      if (this.director.cue) this._start(this.director.cue);
      return 'auto';
    }
    if (cue === null || cue === 'none' || cue === 'silence') {
      this.sting = null; this.mode = 'pinned'; this.pinned = null;
      this._start(null);
      return null;
    }
    if (!PINNABLE.has(cue)) return this.play();
    if (CUES[cue].sting) {
      if (!this.sting) this.sting = { back: { mode: this.mode, pinned: this.pinned } };
      this._start(cue);
      return cue;
    }
    this.sting = null;
    this.mode = 'pinned';
    this.pinned = cue;
    this._start(cue);
    return cue;
  }

  setVolume(v) {
    const x = Math.max(0, Math.min(1, +v || 0));
    this.volume = x;
    if (this.synth) this.synth.vol.gain.setTargetAtTime(x, this.ctx.currentTime, 0.08);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(SAVE_KEY, JSON.stringify({ volume: x })); } catch (e) { /* storage full or blocked */ }
    return x;
  }

  duck(amount = 0.5, seconds = 3) {
    if (!this.synth) return;
    const g = this.synth.duckNode.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(duckGain(amount), t, 0.15);
    g.setTargetAtTime(1, t + Math.max(0.1, seconds), 0.6);
  }

  state() {
    const t = this.ctx ? this.ctx.currentTime : 0;
    return {
      cue: this.cur ? this.cur.cue : null,
      passage: this.cur && this.cur.seq ? this.cur.seq.passage : null,
      mode: this.mode, pinned: this.pinned, auto: this.director.cue,
      combat: +this.director.combat.toFixed(2), heardTier: this.heardTier,
      voices: this.voices.active(t), voicesPeak: this.voices.peak, voicesMax: MAX_VOICES, dropped: this.voices.dropped,
      decks: this.decks.filter((d) => d.seq && !d.seq.stopped).map((d) => d.cue),
      volume: this.volume, ms: +this.costMs.toFixed(4), ready: !!this.synth,
    };
  }

  // ------------------------------------------------------------ cues and decks
  _deck(t) {
    // a free deck: silent and rung out, else make one (at most 3), else the quietest
    for (const d of this.decks) if (d !== this.cur && d.out && t > d.fadeEnd && t > d.busyUntil) return d;
    if (this.decks.length < 3) { const d = this.synth.makeDeck(); this.decks.push(d); return d; }
    let q = null;
    for (const d of this.decks) if (d !== this.cur && (!q || d.fadeEnd < q.fadeEnd)) q = d;
    return q;
  }

  _fade(deck, to, seconds, t) {
    const g = deck.gain.gain;
    const from = g.value;
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
    try {
      // the curve starts just after the held point: a curve may not overlap another automation event
      g.setValueCurveAtTime(fadeCurve(from, to, this._curve.length, this._curve), t + 0.003, Math.max(0.05, seconds));
    } catch (e) {
      g.setValueAtTime(from, t);
      g.linearRampToValueAtTime(to, t + Math.max(0.05, seconds));
    }
    deck.fadeEnd = t + seconds;
  }

  _start(cue) {
    if (!this.synth) return;
    const t = this.ctx.currentTime;
    if (this.cur && this.cur.cue === cue && !this.cur.out && this.cur.seq && !this.cur.seq.stopped) return;   // already playing (an ended intro may start again)
    const from = this.cur ? this.cur.cue : null;
    const secs = fadeSeconds(from, cue);
    if (this.cur) {
      this.cur.out = true;
      if (this.cur.seq) this.cur.seq.stopped = true;
      this._fade(this.cur, 0, secs, t + 0.01);
    }
    if (!cue) { this.cur = null; return; }
    const d = this._deck(t);
    if (d.seq) d.seq.stopped = true;
    d.cue = cue; d.out = false;
    d.seq = new Sequencer(cue, t + 0.12, this.rng, this._ctxFn);
    this._fade(d, 1, CUES[cue].kind === 'composed' && !from ? 1.5 : secs, t + 0.01);
    this.cur = d;
  }

  // ------------------------------------------------------------ the clock
  // Schedules every note inside the look-ahead window (sample-exact start
  // times on the audio clock). Called from the frame and a 50 ms fallback.
  tick() {
    if (!this.synth) return;
    const t0 = nowMs();
    const t = this.ctx.currentTime;
    const ahead = lookaheadFor(t - this.lastWake);
    this.lastWake = t;
    for (const d of this.decks) {
      if (!d.seq || d.seq.stopped) continue;
      this._emitDeck = d;
      d.seq.pump(t, ahead, this._emit);
    }
    // a finished sting gives the music back; a finished intro leaves silence
    const c = this.cur;
    if (c && c.seq && c.seq.done(t, 1.5)) {
      if (this.sting) {
        const b = this.sting.back; this.sting = null;
        this.mode = b.mode; this.pinned = b.pinned;
        this._start(b.mode === 'auto' ? this.director.cue : b.pinned);
      } else if (c.seq.ended) { c.seq.stopped = true; }
    }
    this.costMs += (nowMs() - t0 - this.costMs) * 0.05;
  }

  // The frame's music step: read the game, choose the cue, set the combat
  // layer, schedule. dt in seconds.
  frame(dt) {
    this.lastFrameMs = nowMs();
    if (!(dt > 0) || dt > 1) dt = 0.016;
    const t0 = nowMs();
    const changed = this.director.update(dt, this.game);
    if (this.synth) {
      const t = this.ctx.currentTime;
      if (changed && this.mode === 'auto' && !this.sting) this._start(this.director.cue);
      else if (this.mode === 'auto' && !this.sting && !this.cur && this.director.cue) this._start(this.director.cue);
      // the percussion layer follows the fight (changes of 2% or more)
      const lvl = this.director.combat;
      if (Math.abs(lvl - this.percLevel) > 0.02 || (lvl === 0 && this.percLevel !== 0)) {
        this.percLevel = lvl;
        this.synth.perc.gain.setTargetAtTime(lvl, t, lvl > 0.5 ? 0.25 : 0.8);
      }
      // the Choir's vowel drifts between "ah" and "aw" every ~20 s
      this.vowelT -= dt;
      if (this.vowelT <= 0 && this.cur) { this.vowelT = 20; this.synth.setVowel(this.cur, this.rng(), t); }
    }
    this.costMs += (nowMs() - t0 - this.costMs) * 0.05;
    this.tick();
  }
}

export const music = new Music();

// The public face, for the front end and the console.
const api = {
  play: (cue) => music.play(cue),
  setVolume: (v) => music.setVolume(v),
  duck: (a, s) => music.duck(a, s),
  state: () => music.state(),
  get volume() { return music.volume; },
  cues: CUE_IDS.slice(),
};
if (typeof window !== 'undefined') window.__music = api;
export { api as musicApi };

// One install, from main.js. d: { soundscape, livingWorld }
export function installMusic(d = {}) {
  const { soundscape: snd, livingWorld: lw } = d;
  if (!snd || snd.__music) return api;
  snd.__music = true;
  music.muted = () => !!snd.muted;
  // join the soundscape's context when it unlocks (audio.js MUSIC hook)
  const prevReady = snd.onReady;
  snd.onReady = (ctx, master) => { if (prevReady) { try { prevReady(ctx, master); } catch (e) { /* theirs */ } } music.attach(ctx, master); };
  if (snd.ready && snd.ctx && snd.master) music.attach(snd.ctx, snd.master);
  const G = music.game;
  // the frame: soundscape.update carries cave shade and altitude, and is timed under "sound"
  if (typeof snd.update === 'function') {
    const up0 = snd.update.bind(snd);
    snd.update = (state, dt) => {
      up0(state, dt);
      try {
        if (state) {
          G.cave = state.caveShade || 0;
          G.alt = state.alt || 0;
        }
        music.frame(dt);
      } catch (e) { /* music must never stop the frame */ }
    };
  }
  // the sky and the creatures: livingWorld.update's arguments
  if (lw && typeof lw.update === 'function') {
    const lw0 = lw.update.bind(lw);
    lw.update = (args) => {
      lw0(args);
      try { readWorld(args, lw, G, music); } catch (e) { /* never break the creatures */ }
    };
  }
  return api;
}

// Four times a second: where you are, the sun, the Wink, hostile creatures
// near and fighting, the Heard meter's stage.
function readWorld(args, lw, G, m) {
  if (!args) return;
  m.scanT -= args.dt > 0 && args.dt < 1 ? args.dt : 0.016;
  if (m.scanT > 0) return;
  m.scanT = 0.25;
  if (args.U) G.watched = watchedShare(args.U.x);
  if (typeof args.sunDot === 'number') G.sunDot = args.sunDot;
  if (typeof args.eclipseRed === 'number') G.eclRed = args.eclipseRed;
  let n = 0;
  const p = args.pos, agents = lw.agents;
  if (p && agents && agents.length) {
    const tNow = lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
    const r2 = COMBAT.NEAR_M * COMBAT.NEAR_M;
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      if (!a || a.dead || !a.pos) continue;
      const dx = a.pos.x - p.x, dy = a.pos.y - p.y, dz = a.pos.z - p.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const fighting = (a.wpn && a.wpn.hostileUntil > tNow) || (a.mind && (a.mind.mode === 'attack' || (a.mind.forced === 'attack' && a.mind.forcedUntil > tNow)));
      if (fighting) n++;
    }
  }
  G.hostile = n;
  try { m.heardTier = choirStage(heardMeter.total || 0).tier; } catch (e) { m.heardTier = 0; }
}
