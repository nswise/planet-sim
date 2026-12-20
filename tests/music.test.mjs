import test from 'node:test';
import assert from 'node:assert/strict';
import { MODES, NAIL_THEME, degreeSemis, degreeToMidi, midiToHz, inMode, parsePhrase, themePhrase, chordDegrees, makeRng } from '../src/engine/musictheory.js';
import { CUES, CUE_IDS, INSTRUMENTS, buildPassage, composedLength, sectionBeats, spb } from '../src/engine/musicscore.js';
import {
  Sequencer, CueDirector, VoiceCounter, chooseCue, lookaheadFor, fadeCurve, fadeInAt, fadeOutAt, fadeSeconds,
  noteEnd, duckGain, LOOKAHEAD_S, MAX_AHEAD_S, COMBAT, MAX_VOICES,
} from '../src/engine/musicsched.js';
import { impulseResponse, karplusStrong, BELL_PARTIALS, FORMANTS, velAmp } from '../src/engine/musicdsp.js';
import { INST_LEVEL } from '../src/engine/musicsynth.js';

// ---------------------------------------------------------------- theory
test('modes: Aeolian, Phrygian and Locrian steps; degrees wrap by octaves', () => {
  assert.deepEqual(MODES.aeolian, [0, 2, 3, 5, 7, 8, 10]);
  assert.equal(MODES.phrygian[1], 1, 'Phrygian flat 2');
  assert.equal(MODES.locrian[4], 6, 'Locrian diminished fifth (the tritone)');
  assert.equal(degreeSemis(7, 'aeolian'), 12);
  assert.equal(degreeSemis(-7, 'aeolian'), -12);
  assert.equal(degreeSemis(-1, 'aeolian'), -2);
  assert.equal(degreeSemis(2, 'aeolian', 1), 4, 'raised third');
  assert.ok(Math.abs(midiToHz(69) - 440) < 1e-9 && Math.abs(midiToHz(57) - 220) < 1e-9);
});

test('the Nail theme: five notes, falls an octave below its start, stays in every mode', () => {
  assert.equal(NAIL_THEME.degrees.length, 5);
  assert.equal(NAIL_THEME.degrees[4], NAIL_THEME.degrees[0] - 7);
  const ph = parsePhrase(themePhrase(0));
  assert.equal(ph.length, 5);
  assert.equal(ph.beats, 8);
  for (const mode of Object.keys(MODES)) {
    for (const n of ph) assert.ok(inMode(degreeToMidi(50, n.degree, mode), 50, mode), `${mode} ${n.degree}`);
  }
  // recoloured by the mode: the step is a flat 2 in Phrygian, the fifth a tritone in Locrian
  assert.equal(degreeToMidi(50, 1, 'phrygian') - 50, 1);
  assert.equal(degreeToMidi(50, 4, 'locrian') - 50, 6);
});

test('parsePhrase: lengths, rests, accidentals, velocities; typos fail loudly', () => {
  const ph = parsePhrase('0:1 r:2 4+:0.5:0.6 -3:1.5');
  assert.equal(ph.length, 3);
  assert.equal(ph.beats, 5);
  assert.deepEqual([ph[1].beat, ph[1].acc, ph[1].vel], [3, 1, 0.6]);
  assert.equal(ph[2].degree, -3);
  assert.throws(() => parsePhrase('0:1 x:2'));
  assert.throws(() => parsePhrase('0:0'));
  assert.throws(() => parsePhrase('0:1:1.5'));
  assert.deepEqual(chordDegrees(3, 'triad'), [3, 5, 7]);
});

// ---------------------------------------------------------------- the score
const allPhrases = (cue) => {
  const out = [];
  for (const sec of cue.sections || []) for (const L of sec.layers || []) if (L.phrase) for (const p of [].concat(L.phrase)) out.push({ sec, L, p });
  for (const v of cue.voices || []) for (const m of v.motifs || []) out.push({ sec: null, L: v, p: m });
  return out;
};

test('every cue is defined, uses known instruments, and its phrases parse', () => {
  for (const id of CUE_IDS) {
    const cue = CUES[id];
    assert.ok(cue, id);
    assert.ok(MODES[cue.mode], `${id} mode`);
    assert.ok(cue.bpm >= 40 && cue.bpm <= 120, `${id} tempo`);
    for (const { p } of allPhrases(cue)) assert.doesNotThrow(() => parsePhrase(p), `${id}: ${p}`);
  }
  for (const i of INSTRUMENTS) assert.ok(INST_LEVEL[i] > 0, `level for ${i}`);
  for (const id of CUE_IDS) {
    for (const ev of buildPassage(id, makeRng(3), { heardTier: 4 }).events) assert.ok(INSTRUMENTS.includes(ev.inst), `${id} ${ev.inst}`);
  }
});

test('composed sections: every written line fills its bars exactly', () => {
  for (const id of ['title', 'intro', 'victory']) {
    for (const sec of CUES[id].sections) {
      for (const L of sec.layers) {
        if (!L.phrase) continue;
        for (const p of [].concat(L.phrase)) assert.equal(parsePhrase(p).beats, sectionBeats(sec), `${id}/${sec.name}: ${p}`);
      }
    }
  }
});

test('the title theme runs 2-3 minutes and loops; the intro is about a minute; the sting is short', () => {
  const tl = composedLength('title');
  assert.ok(tl >= 120 && tl <= 180, `title ${tl.toFixed(1)} s`);
  assert.equal(CUES.title.loop, true);
  const il = composedLength('intro');
  assert.ok(il >= 50 && il <= 75, `intro ${il.toFixed(1)} s`);
  assert.ok(composedLength('victory') <= 12);
  assert.equal(buildPassage('victory', makeRng(1), { passageIndex: 1 }), null, 'the sting ends');
  assert.ok(buildPassage('title', makeRng(1), { passageIndex: 99 }), 'the title loops');
});

test('notes stay in each cue\'s mode (the only accidentals: the sting\'s raised third, the Choir\'s tritone at Heard)', () => {
  for (const id of CUE_IDS) {
    const cue = CUES[id];
    for (const { sec, p } of allPhrases(cue)) {
      const mode = (sec && sec.mode) || cue.mode;
      for (const n of parsePhrase(p)) {
        if (n.acc) { assert.equal(id, 'victory', `accidental in ${id}: ${p}`); continue; }
        assert.ok(inMode(degreeToMidi(cue.root, n.degree, mode), cue.root, mode), `${id}: ${p}`);
      }
    }
    if (cue.kind === 'bed') {
      const rng = makeRng(11);
      for (let k = 0; k < 30; k++) {
        const pitched = (ev) => ev.inst !== 'drum' && ev.inst !== 'drumhi';   // the drums are unpitched
        for (const ev of buildPassage(id, rng, { heardTier: 2 }).events.filter(pitched)) assert.ok(inMode(ev.midi, cue.root, cue.mode), `${id} ${ev.inst} ${ev.midi}`);
        for (const ev of buildPassage(id, rng, { heardTier: 4 }).events.filter(pitched)) {
          if (!inMode(ev.midi, cue.root, cue.mode)) assert.equal(ev.inst, 'choir', `${id}: only the Choir leaves the mode`);
        }
      }
    }
  }
});

test('the Nail theme returns in every cue (beds: at least every maxGap+1 passages)', () => {
  const th = parsePhrase(themePhrase(0)).map((n) => n.degree);
  for (const id of ['title', 'intro']) {
    const found = CUES[id].sections.some((s) => s.layers.some((L) => L.phrase && [].concat(L.phrase).some((p) => {
      const d = parsePhrase(p).map((n) => n.degree);
      for (let i = 0; i + 5 <= d.length; i++) if (d.slice(i, i + 5).every((x, j) => x - d[i] === th[j] - th[0])) return true;
      return false;
    })));
    assert.ok(found, `${id} states the theme`);
  }
  for (const id of CUE_IDS.filter((c) => CUES[c].kind === 'bed')) {
    const cue = CUES[id];
    const seq = new Sequencer(id, 0, makeRng(5));
    let gap = 0, maxGap = 0, n = 0;
    for (let i = 0; i < 60; i++) {
      seq._next(0);
      if (seq.sinceTheme === 0) n++;
      gap = seq.sinceTheme; if (gap > maxGap) maxGap = gap;
    }
    assert.ok(n >= 60 / (cue.theme.maxGap + 1), `${id} theme ${n} times`);
    assert.ok(maxGap <= cue.theme.maxGap, `${id} gap ${maxGap}`);
  }
});

test('silence matters: explore beds rest between passages; combat does not', () => {
  for (const id of ['explore', 'night', 'farside', 'dungeon']) {
    const rng = makeRng(21);
    let rest = 0, total = 0;
    for (let i = 0; i < 80; i++) { const p = buildPassage(id, rng, {}); rest += p.rest; total += p.len; }
    assert.ok(rest / total > 0.2, `${id} rests ${(100 * rest / total).toFixed(0)}% of the time`);
  }
  const rng = makeRng(2);
  for (let i = 0; i < 20; i++) assert.equal(buildPassage('combat', rng, {}).rest, 0);
  assert.ok(buildPassage('combat', makeRng(1), {}).events.some((e) => e.bus === 'perc' && e.inst === 'drum'), 'combat drums on the percussion layer');
});

test('the Heard meter adds Choir voices as it rises; the Far Side has none', () => {
  const count = (id, tier) => { const rng = makeRng(9); let c = 0; for (let i = 0; i < 40; i++) c += buildPassage(id, rng, { heardTier: tier }).events.filter((e) => e.inst === 'choir').length; return c; };
  assert.equal(count('explore', 0), 0);
  assert.ok(count('explore', 1) > 0);
  assert.ok(count('explore', 4) > count('explore', 1) * 2);
  assert.equal(count('farside', 4), 0);
  assert.ok(count('wink', 0) > 0, 'the Choir always sings in the Wink');
});

// ---------------------------------------------------------------- scheduling
test('lookahead: 0.25 s normally, grows with the wake-up gap, capped at 2 s', () => {
  assert.equal(lookaheadFor(0.016), LOOKAHEAD_S);
  assert.equal(lookaheadFor(0.5), 0.75);
  assert.equal(lookaheadFor(10), MAX_AHEAD_S);
  assert.equal(lookaheadFor(-1), LOOKAHEAD_S);
});

test('Sequencer: every note once, in order, inside the window, at the exact written time', () => {
  const seq = new Sequencer('title', 10, makeRng(1));
  const p0 = buildPassage('title', makeRng(1), { passageIndex: 0 });
  const got = [];
  let now = 10;
  for (let f = 0; f < 60 * 40; f++) {                       // 40 s of 60 fps wake-ups
    const ahead = lookaheadFor(1 / 60);
    seq.pump(now, ahead, (ev, t) => { assert.ok(t <= now + ahead + 1e-9 && t >= now - 0.05, 'inside the window'); got.push([t, ev]); });
    now += 1 / 60;
  }
  for (let i = 1; i < got.length; i++) assert.ok(got[i][0] >= got[i - 1][0] - 1e-9, 'in order');
  const firstSection = got.filter(([t]) => t < 10 + p0.len);
  assert.equal(firstSection.length, p0.events.length, 'no note lost or doubled');
  for (let i = 0; i < p0.events.length; i++) assert.ok(Math.abs(firstSection[i][0] - (10 + p0.events[i].t)) < 1e-9, 'sample-exact start');
  // a beat is 60/bpm seconds: the second bar starts 4 beats in
  assert.ok(Math.abs(spb(56) * 4 - 4.2857) < 1e-3);
  assert.equal(seq.skipped, 0);
});

test('Sequencer: after a long stall (hidden tab) it skips ahead, never plays a burst of late notes', () => {
  const seq = new Sequencer('combat', 0, makeRng(4));
  let n = 0;
  seq.pump(0, 0.25, () => n++);
  const before = n;
  let late = 0;
  seq.pump(30, lookaheadFor(30), (ev, t) => { if (t < 30 - 0.05) late++; n++; });
  assert.equal(late, 0);
  assert.ok(seq.skipped > 0);
  assert.ok(n - before < 60, `only the notes of the next ${MAX_AHEAD_S} s (${n - before})`);
});

test('Sequencer: a non-looping cue ends and reports done after its tail', () => {
  const seq = new Sequencer('victory', 0, makeRng(1));
  let t = 0;
  while (t < 20) { seq.pump(t, 0.25, () => {}); t += 0.05; }
  assert.ok(seq.ended);
  assert.ok(seq.done(20, 3));
  assert.ok(!seq.done(seq.lastEnd + 1, 3));
});

// ---------------------------------------------------------------- cue choice
test('chooseCue: combat, the Wink, caves, the Far Side, night, day', () => {
  const day = { watched: 1, sunDot: 0.5, eclRed: 0, cave: 0, hostile: 0 };
  assert.equal(chooseCue(day), 'explore');
  assert.equal(chooseCue({ ...day, sunDot: -0.3 }), 'night');
  assert.equal(chooseCue({ ...day, watched: 0 }), 'farside');
  assert.equal(chooseCue({ ...day, watched: 0, sunDot: -0.5 }), 'farside', 'no giantshine bed on the Far Side');
  assert.equal(chooseCue({ ...day, cave: 0.9 }), 'dungeon');
  assert.equal(chooseCue({ ...day, eclRed: 0.6 }), 'wink');
  assert.equal(chooseCue({ ...day, eclRed: 0.6, cave: 0.9 }), 'dungeon', 'the Wink is not seen from a cave');
  assert.equal(chooseCue({ ...day, hostile: 1, eclRed: 0.6 }), 'combat');
  assert.equal(chooseCue({ ...day }, 'explore', 0.5), 'combat', 'combat holds while its level falls');
  // hysteresis: the edge of a cave does not flap
  assert.equal(chooseCue({ ...day, cave: 0.5 }, 'explore'), 'explore');
  assert.equal(chooseCue({ ...day, cave: 0.5 }, 'dungeon'), 'dungeon');
  assert.equal(chooseCue({ ...day, sunDot: -0.02 }, 'explore'), 'explore');
  assert.equal(chooseCue({ ...day, sunDot: -0.02 }, 'night'), 'night');
});

test('CueDirector: beds need a held wish; combat comes fast and its drums fall over 9 s', () => {
  const D = new CueDirector();
  const s = { watched: 1, sunDot: 0.5, eclRed: 0, cave: 0, hostile: 0 };
  let t = 0;
  const run = (secs) => { for (let i = 0; i < secs * 20; i++) { D.update(0.05, s); t += 0.05; } };
  run(4); assert.equal(D.cue, 'explore');
  s.cave = 0.9; run(1); assert.equal(D.cue, 'explore', 'a short dip into a cave mouth changes nothing');
  s.cave = 0; run(20); assert.equal(D.cue, 'explore');
  s.hostile = 1; run(0.5); assert.equal(D.cue, 'combat', 'combat within half a second');
  run(2); assert.ok(D.combat > 0.99, 'drums up');
  s.hostile = 0; run(4.5);
  assert.ok(D.combat > 0.4 && D.combat < 0.6, `half way down after 4.5 s (${D.combat.toFixed(2)})`);
  assert.equal(D.cue, 'combat');
  run(5); assert.equal(D.combat, 0, 'gone after 9 s');
  run(1.5); assert.equal(D.cue, 'explore', 'back to the bed');
  assert.equal(COMBAT.HOLD_S >= 8 && COMBAT.HOLD_S <= 10, true);
});

// ---------------------------------------------------------------- fades and voices
test('crossfades: equal power (cos^2 + sin^2 = 1), monotone, exact ends', () => {
  for (let i = 0; i <= 10; i++) { const x = i / 10; assert.ok(Math.abs(fadeInAt(x) ** 2 + fadeOutAt(x) ** 2 - 1) < 1e-12); }
  const up = fadeCurve(0, 1, 32), down = fadeCurve(1, 0, 32), mid = fadeCurve(0.4, 0.9, 16);
  assert.equal(up[0], 0); assert.ok(Math.abs(up[31] - 1) < 1e-6);
  assert.ok(Math.abs(down[0] - 1) < 1e-6); assert.ok(Math.abs(down[31]) < 1e-6);
  for (let i = 1; i < 32; i++) { assert.ok(up[i] >= up[i - 1]); assert.ok(down[i] <= down[i - 1]); }
  assert.ok(Math.abs(mid[0] - 0.4) < 1e-6 && Math.abs(mid[15] - 0.9) < 1e-6);
  const reuse = new Float32Array(16);
  assert.equal(fadeCurve(0, 1, 16, reuse), reuse, 'the curve buffer is reused');
  assert.ok(fadeSeconds('explore', 'combat') < fadeSeconds('combat', 'explore'));
  assert.ok(fadeSeconds('explore', 'night') >= 4);
  assert.equal(duckGain(0.7).toFixed(2), '0.30');
});

test('VoiceCounter: a hard cap on notes sounding at once', () => {
  const v = new VoiceCounter(4);
  for (let i = 0; i < 4; i++) assert.ok(v.tryAdd(0, 10));
  assert.equal(v.tryAdd(1, 5), false);
  assert.equal(v.dropped, 1);
  assert.ok(v.tryAdd(10.5, 12), 'room again once they end');
  assert.equal(v.peak, 4);
  assert.equal(noteEnd('drum', 1, 9), 2.1);
  assert.equal(noteEnd('pad', 1, 4), 8);
});

// ---------------------------------------------------------------- DSP
test('impulse response: the right length, unit energy, and it decays', () => {
  const sr = 8000;
  const [L, R] = impulseResponse(sr, 2, { rt60: 1.5 }, makeRng(1));
  assert.equal(L.length, 16000);
  let e = 0; for (const x of L) e += x * x;
  assert.ok(Math.abs(e - 1) < 1e-3);
  const energy = (d, a, b) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return s; };
  assert.ok(energy(L, 0, 4000) > 50 * energy(L, 12000, 16000), 'the tail dies away');
  assert.notDeepEqual(L.slice(500, 520), R.slice(500, 520), 'left and right decorrelated');
});

test('Karplus-Strong: the string sounds its pitch and dies away', () => {
  const sr = 22050;
  const { data, hz } = karplusStrong(sr, 110, 1.5, {}, makeRng(2));
  assert.ok(Math.abs(hz - 110) / 110 < 0.01);
  // autocorrelation peaks at one period
  const N = Math.round(sr / hz);
  let c0 = 0, cN = 0, cH = 0;
  for (let i = 2000; i < 6000; i++) { c0 += data[i] * data[i]; cN += data[i] * data[i + N]; cH += data[i] * data[i + (N >> 1)]; }
  assert.ok(cN / c0 > 0.9 && cH < cN);
  const rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += data[i] * data[i]; return Math.sqrt(s / (b - a)); };
  assert.ok(rms(0, 2000) > 3 * rms(28000, 30000));
});

test('tables: bell partials include the minor-third tierce; formants are ordered; velocity curve', () => {
  assert.ok(BELL_PARTIALS.some((p) => Math.abs(p.ratio - 1.2) < 1e-9));
  for (const v of Object.values(FORMANTS)) assert.ok(v[0] < v[1] && v[1] < v[2]);
  assert.equal(velAmp(0), 0); assert.equal(velAmp(1), 1);
  assert.ok(velAmp(0.5) > 0.3 && velAmp(0.5) < 0.5);
});

// ---------------------------------------------------------------- the music engine with a stand-in AudioContext
function fakeAudio() {
  const stats = { nodes: 0 };
  const param = () => { const p = { value: 0 }; for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) p[k] = () => p; return p; };
  const node = () => {
    stats.nodes++;
    return { connect() {}, disconnect() {}, start() {}, stop() {}, frequency: param(), detune: param(), gain: param(), Q: param(), playbackRate: param(),
      threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), type: '', buffer: null, normalize: true };
  };
  const ctx = {
    sampleRate: 8000, currentTime: 0, state: 'running',
    createGain: node, createOscillator: node, createBiquadFilter: node, createBufferSource: node, createConvolver: node, createDynamicsCompressor: node,
    createBuffer: (ch, len, sr) => { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { getChannelData: (i) => d[i], duration: len / sr, length: len }; },
  };
  return { ctx, stats };
}

test('music engine: auto cues from the game, combat layer, pinned title, the sting comes back, the voice cap holds', async () => {
  const { music, installMusic } = await import('../src/engine/music.js');
  const { ctx, stats } = fakeAudio();
  const snd = { ready: true, ctx, master: {}, muted: false, update() {} };
  const lw = { agents: [], minds: { ctx: { now: 0 } }, update() {} };
  installMusic({ soundscape: snd, livingWorld: lw });
  assert.ok(music.synth, 'attached to the soundscape context');
  const pos = { x: 0, y: 0, z: 0 };
  const args = { pos, U: { x: 1, y: 0, z: 0 }, sunDot: 0.6, eclipseRed: 0, dt: 1 / 60 };
  const frames = (secs, cave = 0) => {
    for (let i = 0; i < secs * 60; i++) { ctx.currentTime += 1 / 60; lw.minds.ctx.now += 1 / 60; lw.update(args); snd.update({ caveShade: cave, alt: 2 }, 1 / 60); }
  };
  frames(2);
  assert.equal(music.state().cue, 'explore');
  frames(30);
  const n1 = stats.nodes;
  assert.ok(n1 > 40, 'notes are being played');
  args.U = { x: -1, y: 0, z: 0 }; frames(12);
  assert.equal(music.state().cue, 'farside');
  args.U = { x: 1, y: 0, z: 0 }; args.eclipseRed = 0.7; frames(3);
  assert.equal(music.state().cue, 'wink');
  args.eclipseRed = 0;
  lw.agents.push({ pos: { x: 10, y: 0, z: 0 }, wpn: { hostileUntil: 1e9 }, mind: { mode: 'attack' } });
  frames(2);
  assert.equal(music.state().cue, 'combat');
  assert.ok(music.state().combat > 0.9);
  lw.agents[0].dead = true;
  frames(12);
  assert.notEqual(music.state().cue, 'combat', 'the fight is over after ~10 s');
  assert.equal(music.play('title'), 'title');
  frames(2);
  assert.equal(music.state().cue, 'title');
  assert.equal(music.state().mode, 'pinned');
  music.play('victory'); frames(1);
  assert.equal(music.state().cue, 'victory');
  frames(16);
  assert.equal(music.state().cue, 'title', 'the sting gives the title back');
  music.play('explore'); frames(1);
  assert.equal(music.state().mode, 'auto');
  assert.ok(music.state().voicesPeak <= MAX_VOICES);
  assert.equal(music.setVolume(2), 1);
  assert.equal(music.setVolume(0.4), 0.4);
  music.duck(0.6, 2);
  music.play(null); frames(1);
  assert.equal(music.state().cue, null);
  // muted: no notes are made at all
  music.play('combat'); snd.muted = true; const n2 = stats.nodes; frames(5);
  assert.equal(stats.nodes, n2, 'muted music schedules nothing');
  snd.muted = false;
  console.log('music cost (node, fake context):', music.state().ms, 'ms per wake; peak voices', music.state().voicesPeak, '; persistent+note nodes made', stats.nodes);
  clearInterval(music.timer);
});
