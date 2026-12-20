// SPELL LOOKS (spellstyle.js, spellatlas.js, spellpools.js, spellcore.js, cantparticles.js):
// every kind and Voice fires without error, pools never grow however much you cast,
// the per-kind and per-Voice tables are complete, the atlas layout is sound, and a
// busy frame of spell parts costs little.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS } from '../src/engine/cantaim.js';
import { compileVerse } from '../src/engine/cant.js';
import { ATLAS, cellOf, cellUV, drawAtlas } from '../src/engine/spellatlas.js';
import { VOICE_LOOK, VOICE_IDS, KIND_LOOK, VOICE_TIMBRE, styleVoice, styleHex, lookFor, travelTime, voiceSound, flashAt } from '../src/engine/spellstyle.js';
import { DecalPool, TrailPool } from '../src/engine/spellpools.js';
import { SpellCore, CAPS } from '../src/engine/spellcore.js';
import { ParticlePool, particleSpec } from '../src/engine/cantparticles.js';

const R0 = 3390000;
const verse = (clauses, focus = 'none') => compileVerse({ focus, clauses });
const cl = (verb, noun, vector = 'TOUCH', marks = []) => ({ verb, noun, vector, marks });
// a stand-in compiled Verse for a Voice (the look only reads these fields)
const fake = (voice, extra = {}) => ({ primaryVoice: voice === 'FOUNDER' ? 'SAAL' : voice, hasSoft: voice === 'FOUNDER', deepTier: 1, vulgarity: 'COINCIDENTAL', clauses: [{ verb: 'WAKE', noun: 'STONE', vector: 'TOUCH', marks: voice === 'FOUNDER' ? ['SOFT'] : [] }], ...extra });

const eye = { x: R0 + 1.7, y: 0, z: 0 };
const U = { x: 1, y: 0, z: 0 }, F = { x: 0, y: 0, z: -1 }, Rt = { x: 0, y: 1, z: 0 };
const at = { x: R0, y: 0, z: -6 };

test('atlas: 16 named cells in a 4 x 4 grid, UVs tile the texture without overlap', () => {
  assert.equal(ATLAS.names.length, ATLAS.grid * ATLAS.grid);
  assert.equal(new Set(ATLAS.names).size, ATLAS.names.length);
  assert.equal(ATLAS.cell * ATLAS.grid, ATLAS.size);
  let area = 0;
  for (let i = 0; i < ATLAS.names.length; i++) {
    const [u0, v0, u1, v1] = cellUV(i);
    assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0);
    area += (u1 - u0) * (v1 - v0);
    assert.equal(cellOf(ATLAS.names[i]), i);
  }
  assert.ok(Math.abs(area - 1) < 1e-9);
  assert.equal(cellOf('no such shape'), cellOf('glow'));
  // every glyph and spark a Voice or kind names is drawn in the atlas
  for (const v of VOICE_IDS) for (const k of ['glyph', 'spark', 'mote']) assert.ok(ATLAS.names.includes(VOICE_LOOK[v][k]), `${v}.${k}`);
  for (const k of KINDS) if (KIND_LOOK[k].mark) assert.ok(ATLAS.names.includes(KIND_LOOK[k].mark), k);
});

test('atlas: drawing runs against a 2D context (a stub that records calls)', () => {
  let calls = 0;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, p) => (p in t ? t[p] : (p === 'createRadialGradient' || p === 'createLinearGradient' ? () => grad : () => { calls++; })), set: (t, p, v) => { t[p] = v; return true; } });
  assert.equal(drawAtlas(ctx), 16);
  assert.ok(calls > 100);
});

test('every kind has a look and every Voice a look and a timbre', () => {
  for (const k of KINDS) assert.ok(KIND_LOOK[k], k);
  for (const v of VOICE_IDS) {
    const V = VOICE_LOOK[v];
    for (const c of ['core', 'main', 'deep', 'accent', 'dark']) assert.ok(Number.isInteger(V[c]) && V[c] >= 0 && V[c] <= 0xffffff, `${v}.${c}`);
    assert.ok(V.travelSpeed >= 20 && V.travelSpeed <= 90, v);
    for (const part of ['cast', 'travel', 'impact']) assert.ok(VOICE_TIMBRE[v][part].length > 0, `${v}.${part}`);
  }
  // the five Voices are told apart by colour
  assert.equal(new Set(VOICE_IDS.map((v) => VOICE_LOOK[v].main)).size, VOICE_IDS.length);
  // and the Unnamed is the wrong one: inverted, flickering, split
  assert.ok(VOICE_LOOK.UNNAMED.inverted && VOICE_LOOK.UNNAMED.flicker > 0 && VOICE_LOOK.UNNAMED.split > 0);
});

test('who draws a Verse: its Voice, Founder when sealed SOFT, wards are Founder work', () => {
  const stone = verse([cl('REND', 'STONE')]);
  assert.equal(styleVoice(stone, 'stone'), 'SAAL');
  assert.equal(styleVoice(verse([cl('WAKE', 'EMBER')]), 'fire'), 'OUMBRA');
  assert.equal(styleVoice(verse([cl('WAKE', 'LIGHT')]), 'light'), 'ITHRAX');
  assert.equal(styleVoice(verse([cl('REND', 'STONE', 'TOUCH', ['SOFT'])]), 'stone'), 'FOUNDER');
  assert.equal(styleVoice(stone, 'ward'), 'FOUNDER');
  assert.equal(styleHex(stone, 'stone'), VOICE_LOOK.SAAL.main);
  assert.equal(styleVoice(null, 'push'), 'SAAL');
});

test('lookFor: Marks scale the look; travel reads, 0.12..0.6 s', () => {
  const base = lookFor('push', verse([cl('PUSH', 'FORCE')]));
  const wide = lookFor('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['WIDE'])]));
  const swift = lookFor('push', verse([cl('PUSH', 'FORCE', 'TOUCH', ['SWIFT'])]));
  assert.ok(wide.ring > base.ring && wide.count > base.count);
  assert.ok(swift.speed > base.speed && swift.travelSpeed > base.travelSpeed);
  const thin = lookFor('push', verse([cl('PUSH', 'FORCE')]), 0.2);
  assert.ok(thin.opacity < base.opacity && thin.count < base.count);
  for (const v of VOICE_IDS) {
    const L = lookFor('stone', fake(v));
    assert.equal(L.voice, v);
    const t6 = travelTime(L, 6), t40 = travelTime(L, 40);
    assert.ok(t6 >= 0.12 && t40 <= 0.6 && t40 >= t6, v);
  }
  // Ithrax's lance is quicker than Saal's heavy streak over the same ground
  assert.ok(travelTime(lookFor('light', fake('ITHRAX')), 20) < travelTime(lookFor('light', fake('SAAL')), 20));
});

test('screen flash only for the biggest, and only near', () => {
  assert.equal(flashAt('push', 'SAAL', 2), null);
  assert.ok(flashAt('star', 'SAAL', 10).k > flashAt('star', 'SAAL', 120).k);
  assert.equal(flashAt('star', 'SAAL', 500), null);
  assert.ok(flashAt('stone', 'UNNAMED', 3).invert);
});

test('voiceSound: the kind\'s layers plus the Voice\'s timbre; each Voice sounds different', () => {
  const sigs = new Set();
  for (const v of VOICE_IDS) {
    const sp = voiceSound('stone', fake(v), 6);
    assert.equal(sp.voice, v);
    assert.ok(sp.cast.length >= 2 && sp.impact.length >= 2 && sp.travel.length >= 1);
    sigs.add(sp.impact.map((l) => l[0]).join(','));
  }
  assert.equal(sigs.size, VOICE_IDS.length);
});

test('particle spec: colour and size over life, stretch and sprite written for the GPU', () => {
  const P = new ParticlePool(8, 2);
  const S = particleSpec();
  S.x = R0 + 2; S.life = 1; S.size = 0.2; S.size1 = 0.6; S.c0 = 0xff0000; S.c1 = 0x0000ff; S.grav = 0; S.drag = 0; S.sprite = 4; S.stretch = 0.05;
  assert.ok(P.spawn(S));
  P.step(0.5, 7.8, { x: R0, y: 0, z: 0 });
  assert.ok(Math.abs(P.misc[0] - 0.4) < 0.01);              // size half way
  assert.ok(P.col[0] > 0.4 && P.col[0] < 0.6 && P.col[2] > 0.4);   // red to blue half way
  assert.equal(P.misc[1], 4); assert.ok(Math.abs(P.misc[3] - 0.05) < 1e-6);
  assert.equal(P.pos.length, 10 * 3);                        // room for the owner's two extra slots
});

test('decal pool: grows, fades, waits out its delay, and never holds more than its cap', () => {
  const D = new DecalPool(4);
  const A = { x: 0, y: 1, z: 0 }, B = { x: 0, y: 0, z: 1 };
  D.add(at, A, B, 4, 0xffffff, 1, 1, 0.2, 2);
  D.add(at, A, B, 4, 0xffffff, 1, 1, 0.2, 2, { delay: 0.5 });
  D.step(0.25, eye);
  assert.equal(D.n, 2);
  assert.ok(D.col[3] > 0 && D.col[7] === 0);                 // the delayed one is not shown yet
  const s = Math.hypot(D.ax[0], D.ax[1], D.ax[2]);
  assert.ok(s > 0.2 && s < 2);
  for (let i = 0; i < 10; i++) D.add(at, A, B, 4, 0xffffff, 1, 1, 0.2, 2);
  assert.equal(D.n, 4); assert.ok(D.evicted >= 8);
  for (let i = 0; i < 120; i++) D.step(1 / 60, eye);
  assert.equal(D.n, 0);
});

test('trail pool: follows, releases and fades; lightning flickers out; a full pool steals the oldest', () => {
  const T = new TrailPool(3, 8);
  const t = T.start(0xffffff, 0.1, 1, 0.3, 0.1);
  for (let i = 0; i < 20; i++) { T.push(t, R0, 0, -i * 0.5); T.step(1 / 60, eye); }
  assert.equal(T.cnt[t], 8);                                 // capped at its points
  assert.ok(T.drawCount > 0);
  T.release(t);
  for (let i = 0; i < 40; i++) T.step(1 / 60, eye);
  assert.equal(T.active[t], 0);
  const pts = new Float64Array([R0, 0, 0, R0 + 10, 0, 0, R0 + 20, 0, 0]);
  const s = T.setStatic(0xffffff, 0.4, 1, 0.3, pts, 3);
  T.step(0.1, eye); assert.equal(T.active[s], 3);
  T.step(0.3, eye); assert.equal(T.active[s], 0);
  for (let i = 0; i < 5; i++) T.start(0xffffff, 0.1, 1, 1);
  assert.equal(T.stolen, 2);
  assert.equal(T.index.length, 3 * 7 * 6);
});

// fire every kind in every Voice (with and without Marks), stepping between casts
function castAll(core, rounds = 1) {
  const dir = { x: 0, y: 0, z: -1 };
  for (let r = 0; r < rounds; r++) {
    for (const v of VOICE_IDS) {
      for (const k of KINDS) {
        const comp = fake(v, r % 2 ? { vulgarity: 'VULGAR', deepTier: 3 } : {});
        const look = lookFor(k, comp, r % 3 === 2 ? 0.3 : 1);
        const hand = core.handWorld({ x: 0, y: 0, z: 0 });
        core.releaseBurst(hand, dir, U, look);
        if (k === 'star') core.fallFrom(at, U, 0.9, look);
        else core.travel(hand, at, travelTime(look, 6), look);
        core.impact(at, U, dir, look, 2.5, { toward: hand, orbAt: at, line: { from: hand }, domeLife: 3 });
        if (k === 'light') core.orb(at, look.pal.main, 8);
        core.step(1 / 60, eye, U, F, Rt);
      }
    }
  }
}

test('spell core: every kind in every Voice fires and draws, and nothing is NaN', () => {
  const core = new SpellCore(7.8);
  core.setHand(true, VOICE_LOOK.OUMBRA.main, 'OUMBRA');
  castAll(core, 2);
  for (let i = 0; i < 30; i++) core.step(1 / 60, eye, U, F, Rt);
  assert.ok(core.glow.n > 0 && core.smoke.n > 0 && core.marksGlow.n > 0 && core.marksDark.n > 0);
  assert.ok(core.flareN >= 3);                                // the hand at least
  for (const a of [core.glow.pos, core.glow.col, core.glow.misc, core.smoke.pos, core.marksGlow.ax, core.trails.pos, core.trails.col]) {
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) assert.fail(`NaN at ${i}`);
  }
  assert.ok(core.lights.hand.i > 0);
});

test('spell core: pools never grow however much you cast', () => {
  const core = new SpellCore(7.8);
  const sizes = () => [core.glow.d.length, core.glow.pos.length, core.smoke.d.length, core.marksGlow.d.length, core.marksDark.d.length,
    core.trails.p.length, core.trails.pos.length, core.fP.length, core.tPath.length, core.tPath[0].length].join(',');
  const before = sizes();
  castAll(core, 4);
  assert.equal(sizes(), before);
  assert.ok(core.glow.n <= CAPS.glow && core.smoke.n <= CAPS.smoke);
  assert.ok(core.marksGlow.n <= CAPS.marksGlow && core.marksDark.n <= CAPS.marksDark);
  assert.ok(core.flareN <= CAPS.flares);
  assert.ok(core.glow.dropped > 0, 'a storm of casts thins out instead of growing');
});

test('spell core: everything ends; the hand fades when let go', () => {
  const core = new SpellCore(7.8);
  core.setHand(true, 0xffffff, 'SAAL');
  castAll(core, 1);
  core.setHand(false);
  for (let i = 0; i < 60 * 45; i++) core.step(1 / 60, eye, U, F, Rt);
  assert.equal(core.glow.n, 0); assert.equal(core.smoke.n, 0);
  assert.equal(core.marksGlow.n + core.marksDark.n, 0);
  assert.equal(core.flareN, 0);
  assert.equal(core.trails.drawCount, 0);
  assert.equal(core.lights.hand.i, 0); assert.equal(core.lights.flash.i, 0);
});

test('spell core: a busy frame costs little (both pools full, all marks and trails live)', () => {
  const core = new SpellCore(7.8);
  castAll(core, 3);
  for (let i = 0; i < 10; i++) core.step(1 / 60, eye, U, F, Rt);
  const t0 = performance.now();
  for (let i = 0; i < 60; i++) core.step(1 / 600, eye, U, F, Rt);
  const ms = (performance.now() - t0) / 60;
  assert.ok(ms < 1.0, `spell core step ${ms.toFixed(3)} ms`);
  // and one cast's spawning (the worst kind: a falling star in a Vulgar Verse)
  const look = lookFor('star', fake('UNNAMED', { vulgarity: 'VULGAR', deepTier: 3 }));
  const t1 = performance.now();
  for (let i = 0; i < 20; i++) core.impact(at, U, { x: 0, y: 0, z: -1 }, look, 4);
  const castMs = (performance.now() - t1) / 20;
  assert.ok(castMs < 2.0, `one impact ${castMs.toFixed(3)} ms`);
});

test('sound: every Voice has a held hum; travel layers take the flight\'s length', async () => {
  const { READY, withDur } = await import('../src/engine/cantsound.js');
  for (const v of VOICE_IDS) assert.ok(READY[v] && READY[v][0] > 20 && READY[v][0] < 2000, v);
  assert.equal(withDur(['glass', 1318.5, 1, 0.22], 0.3)[2], 0.3);
  assert.equal(withDur(['whisper', 1, 0.3], 0.4)[1], 0.4);
  assert.equal(withDur(['tones', [523.25], 'sine', 1, 0.16, 1], 0.5)[3], 0.5);
  assert.equal(withDur(['noise', 'bandpass', 2400, 600, 1.5, 1, 0.25], 0.2)[5], 0.2);
  // the source layer is not changed (the tables are shared)
  const L = ['hum', 41.2, 1, 0.34];
  withDur(L, 0.2); assert.equal(L[2], 1);
  for (const v of VOICE_IDS) for (const T of VOICE_TIMBRE[v].travel) assert.notEqual(withDur(T, 0.37).indexOf(0.37), -1, `${v} ${T[0]}`);
});
