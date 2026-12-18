// HEARD: the one meter of the Choir's attention (heard.js) that the Cant and
// the Gloam rites both feed; its fade, the Wink's spike, stages, the saved
// migration of the Gloam well's old attention.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { HeardMeter, HEARD, heardMeter, heardWord, heardNorm, stageEffects, STAGE_EFFECTS, winkExposure, hemisphereMul, watchedShare, halfLifeH } from '../src/engine/heard.js';
import { GloamWell, attentionWord } from '../src/engine/gloam.js';
import { choirStage, compileVerse } from '../src/engine/cant.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// gloamfx.js (three.js) bundled for node, for its heard alias
let GFX = null;
async function gloamfx() {
  if (GFX) return GFX;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'heard-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs');
  const shim = join(dir, 'shim.mjs');
  writeFileSync(shim, `globalThis.window = globalThis.window || globalThis;
globalThis.location = globalThis.location || { hash: '', search: '', href: '' };
globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }) };`);
  writeFileSync(entry, `import ${JSON.stringify(shim)};
export { GloamFx } from ${JSON.stringify(join(root, 'src', 'engine', 'gloamfx.js'))};
export { heardMeter } from ${JSON.stringify(join(root, 'src', 'engine', 'heard.js'))};`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  GFX = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return GFX;
}

test('one meter: the Gloam rites (GloamWell.draw) and the Cant both feed it', () => {
  const m = new HeardMeter();
  const w = new GloamWell(m);
  w.step(100, 1);
  const got = w.draw(5);
  assert.equal(got, 5);
  assert.equal(m.total, 5);
  assert.equal(m.bySource.rite, 5);
  // the well's attention is the meter (alias both ways)
  assert.equal(w.attention, 5);
  w.attention = 40;
  assert.equal(m.total, 40);
  // a Verse's compiled Audibility goes in as 'cant'
  const comp = compileVerse({ focus: 'none', clauses: [{ verb: 'HUSH', noun: 'DREAD', vector: 'RING', marks: ['LONG'] }] }, { watched: 1 });
  assert.equal(comp.valid, true);
  const a = comp.audibilityDelta;
  assert.ok(a > 0);
  m.add(a, 'cant');
  assert.ok(near(m.total, 40 + a));
  assert.ok(near(m.bySource.cant, a));
  // a quiet draw (the Cant's own Gloam cost) does not count twice
  w.draw(1, { heard: false });
  assert.ok(near(m.total, 40 + a));
});

test('gloamFx.heard is an alias of the shared meter (what cantfx.js adds a Verse\'s Audibility to)', async () => {
  const { GloamFx, heardMeter: hm } = await gloamfx();
  const d = Object.getOwnPropertyDescriptor(GloamFx.prototype, 'heard');
  assert.ok(d && d.get && d.set, 'GloamFx has a heard getter and setter');
  const fake = {};
  hm.total = 0;
  const before = hm.bySource.cant || 0;
  // cantfx.js: gloamFx.heard = (gloamFx.heard || 0) + comp.audibilityDelta
  d.set.call(fake, (d.get.call(fake) || 0) + 12);
  assert.equal(hm.total, 12);
  assert.equal(hm.bySource.cant - before, 12);
  // and a rite drawn through the well adds to the same number
  const w = new GloamWell(hm); w.step(100, 1); w.draw(3);
  assert.equal(d.get.call(fake), 15);
  hm.total = 0;
});

test('fades back towards the floor: 6 h half-life in the open, faster sheltered, fastest at a hearth', () => {
  const open = new HeardMeter(); open.add(400);
  open.step(6 * 3600, {});
  assert.ok(near(open.total, 200, 1e-6));
  const roof = new HeardMeter(); roof.add(400); roof.step(6 * 3600, { shelter: 0.8 });
  assert.ok(near(roof.total, 100, 1e-6));
  const hearth = new HeardMeter(); hearth.add(400); hearth.step(6 * 3600, { hearth: true });
  assert.ok(near(hearth.total, 25, 1e-6));
  assert.ok(halfLifeH({ hearth: true }) < halfLifeH({ shelter: 1 }) && halfLifeH({ shelter: 1 }) < halfLifeH({}));
  // never below the floor
  const m = new HeardMeter(); m.step(1e6, {});
  assert.equal(m.total, HEARD.FLOOR);
});

test('the Wink spikes it out under the open sky, more on the Watched side; the fade never takes away what the Wink adds', () => {
  const ex = winkExposure({ eclRed: 1, surge: 0, open: 1, gaze: 1 });
  assert.equal(ex, 1);
  assert.equal(winkExposure({ eclRed: 1, open: 0 }), 0, 'sheltered: no exposure');
  assert.ok(winkExposure({ eclRed: 1, gaze: 0 }) < ex, 'the Eye looking away halves it');
  const watched = new HeardMeter(), far = new HeardMeter();
  for (let i = 0; i < 60; i++) { watched.step(60, { exposure: ex, watched: 1 }); far.step(60, { exposure: ex, watched: 0 }); }
  assert.ok(watched.total > 100, `watched after an hour of Wink: ${watched.total}`);
  assert.ok(watched.total > far.total * 5);
  assert.ok(near(hemisphereMul(1) / hemisphereMul(0), HEARD.WATCHED_MUL / HEARD.FAR_MUL));
  // the transient stays while the Wink lasts, whatever the hearth's fade
  const m = new HeardMeter();
  for (let i = 0; i < 300; i++) m.step(60, { exposure: 1, watched: 1, hearth: true });
  assert.ok(m.total >= m.wink && m.wink > 0.95 * HEARD.WINK_ADD * HEARD.WATCHED_MUL);
  // after the Wink the transient eases out and some of it was kept
  for (let i = 0; i < 240; i++) m.step(60, { exposure: 0, watched: 1 });
  assert.ok(m.wink < 1);
  assert.ok(m.bySource.wink > 0);
  assert.equal(watchedShare(1), 1); assert.equal(watchedShare(-1), 0);
});

test('stages are choirStage everywhere (gloam.js attentionWord included)', () => {
  const cases = [[0, 0], [9.9, 0], [10, 1], [89, 1], [90, 2], [299, 2], [300, 3], [899, 3], [900, 4], [5000, 4]];
  for (const [h, tier] of cases) {
    assert.equal(choirStage(h).tier, tier);
    const m = new HeardMeter(); m.total = h;
    assert.equal(m.stage().tier, tier);
    assert.equal(stageEffects(h), STAGE_EFFECTS[tier]);
    assert.equal(attentionWord(h), heardWord(h));
  }
  assert.equal(heardWord(0), 'unheard');
  assert.equal(heardWord(1000), 'the Eye turns');
  // effects grow with the stage; only The Eye Turns drains; restless sleep from The Hum
  for (let t = 1; t < 5; t++) {
    assert.ok(STAGE_EFFECTS[t].vignette >= STAGE_EFFECTS[t - 1].vignette);
    assert.ok(STAGE_EFFECTS[t].restMul <= STAGE_EFFECTS[t - 1].restMul);
  }
  assert.equal(STAGE_EFFECTS[3].drainHealth, 0);
  assert.ok(STAGE_EFFECTS[4].drainHealth > 0 && STAGE_EFFECTS[4].drainWarmth > 0);
  assert.ok(STAGE_EFFECTS[1].whisper && !STAGE_EFFECTS[0].whisper);
  assert.ok(STAGE_EFFECTS[2].restMul < 1 && STAGE_EFFECTS[1].restMul === 1);
  assert.ok(STAGE_EFFECTS[3].gaze > 0 && STAGE_EFFECTS[2].gaze === 0);
  // the horrors' spawn weight (creaturemath desiredPopulation's heard > 0.25) starts at Heard
  assert.equal(heardNorm(0), 0);
  assert.ok(heardNorm(200) < 0.25);
  assert.ok(heardNorm(300) > 0.45);
  assert.ok(heardNorm(1200) > 0.65);
});

test('saved per planet; the Gloam well\'s old saved attention is migrated', () => {
  const S = memStore();
  S.setItem('planet-sim-gloam-fp1', JSON.stringify({ attention: 123.5 }));
  const m = new HeardMeter().load('fp1', S);
  assert.equal(m.total, 123.5);
  assert.ok(m.migrated);
  assert.ok(S.getItem('planet-sim-heard-fp1'), 'migrated into the new key');
  // the new key wins after that
  S.setItem('planet-sim-gloam-fp1', JSON.stringify({ attention: 999 }));
  assert.equal(new HeardMeter().load('fp1', S).total, 123.5);
  // a GloamWell loads through the meter too
  const w = new GloamWell(); w.load('fp1', S);
  assert.equal(w.attention, 123.5);
  // saving writes both keys (an older build still reads its attention)
  m.add(10); m.save(S);
  assert.equal(JSON.parse(S.getItem('planet-sim-gloam-fp1')).attention, 133.5);
  // another planet starts unheard
  assert.equal(new HeardMeter().load('fp2', S).total, 0);
  assert.ok(heardMeter instanceof HeardMeter);
});
