// FRONT END (slice 1): settings, the menu state machine, the intro timeline and
// camera path, the compass maths, the credits parser and the HUD helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SETTINGS_KEY, defaultSettings, sanitizeSettings, loadSettings, saveSettings, qualitySwitches, lookFactors, stepValue, RANGES, QUALITY,
} from '../src/engine/ui/settings.js';
import { MenuMachine, hasSave, runKeysToWipe, runStarted, storageKeys, escapeAction, SAVE_MARK_KEY } from '../src/engine/ui/menustate.js';
import {
  INTRO_S, LINE_TIMES, FADE_OUT, buildIntroPath, sampleIntroCamera, sampleIntroText, titleLook, slerp, norm, along, tangentTowards, GIANT_DIR,
} from '../src/engine/ui/intro.js';
import { INTRO_LINES, TEXT, text, introLines } from '../src/engine/ui/intro.text.js';
import { wrapPi, bearingOfDir, bearingToPoint, latLonDir, barX, ticks, fmtDist } from '../src/engine/ui/compass.js';
import { parseCredits, plainInline } from '../src/engine/ui/credits.js';
import { heardFill, HEARD_MARKS } from '../src/engine/ui/hudmath.js';

const mem = () => ({ _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } });
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const R = 3390000;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// ---------- settings ----------
test('settings: defaults, a missing or broken save gives the defaults', () => {
  const s = mem();
  assert.deepEqual(loadSettings(s), defaultSettings());
  s.setItem(SETTINGS_KEY, '{not json');
  assert.deepEqual(loadSettings(s), defaultSettings());
  s.setItem(SETTINGS_KEY, 'null');
  assert.deepEqual(loadSettings(s), defaultSettings());
  assert.deepEqual(loadSettings(null), defaultSettings());
  const throwing = { getItem() { throw new Error('denied'); } };
  assert.deepEqual(loadSettings(throwing), defaultSettings());
});

test('settings: save and load round-trip; out-of-range and wrong types are clamped or dropped', () => {
  const s = mem();
  const mine = { ...defaultSettings(), quality: 'low', fov: 80, sens: 1.5, invertY: true, textScale: 1.2, lang: 'fr' };
  mine.vol = { master: 0.5, music: 0.2, effects: 1, ambience: 0 };
  mine.hud = { ...mine.hud, minimap: false };
  assert.ok(saveSettings(s, mine));
  assert.deepEqual(loadSettings(s), mine);
  const bad = sanitizeSettings({ quality: 'ultra', fov: 500, sens: -3, invertY: 'yes', textScale: 'big', vol: { master: 7, music: NaN }, hud: { compass: 0, meters: false }, lang: 'xx' });
  assert.equal(bad.quality, 'high');
  assert.equal(bad.fov, RANGES.fov[1]);
  assert.equal(bad.sens, RANGES.sens[0]);
  assert.equal(bad.invertY, false);
  assert.equal(bad.textScale, 1);
  assert.equal(bad.vol.master, 1);
  assert.equal(bad.vol.music, defaultSettings().vol.music);
  assert.equal(bad.hud.compass, true);     // 0 is not a boolean: default kept
  assert.equal(bad.hud.meters, false);
  assert.equal(bad.lang, 'en');
  // a save from an older shape (no hud, no vol) still loads whole
  s.setItem(SETTINGS_KEY, JSON.stringify({ v: 0, fov: 70 }));
  const old = loadSettings(s);
  assert.equal(old.fov, 70);
  assert.deepEqual(old.hud, defaultSettings().hud);
});

test('settings: quality presets map to the engine switches; High is the engine default', () => {
  assert.deepEqual(qualitySwitches('high', 2), { pixelRatio: 1.5, shadowMap: 2048, lights: 4 });   // main.js: min(dpr, 1.5), 2048 px, #lights default 4
  assert.deepEqual(qualitySwitches('high', 1), { pixelRatio: 1, shadowMap: 2048, lights: 4 });
  assert.deepEqual(qualitySwitches('low', 1), { pixelRatio: 0.75, shadowMap: 1024, lights: 2 });
  assert.equal(qualitySwitches('medium', 2).pixelRatio, 1);
  assert.deepEqual(qualitySwitches('nonsense', 1), qualitySwitches('high', 1));
  for (const q of Object.values(QUALITY)) assert.ok(q.lights >= 0 && q.lights <= 4, 'the light pool is built with 4 slots: presets can only lower it');
});

test('settings: mouse look factors and slider steps', () => {
  assert.deepEqual(lookFactors({ sens: 2, invertY: false }), { x: 2, y: 2 });
  assert.deepEqual(lookFactors({ sens: 0.5, invertY: true }), { x: 0.5, y: -0.5 });
  assert.deepEqual(lookFactors(null), { x: 1, y: 1 });
  assert.equal(stepValue(0.333, RANGES.vol), 0.35);
  assert.equal(stepValue(200, RANGES.fov), 90);
});

// ---------- the menu state machine ----------
test('menu: title -> new game -> survival -> calling -> intro -> play -> pause -> quit to title', () => {
  const m = new MenuMachine();
  assert.equal(m.send('start', {}), 'title');
  assert.ok(m.scripted() && m.inMenu() && !m.frozen());
  assert.equal(m.send('continue', { hasSave: false }), null, 'no Continue without a save');
  assert.equal(m.send('new'), 'newgame');
  assert.equal(m.send('survival', { runExists: false }), 'calling');
  assert.equal(m.mode, 'survival');
  assert.equal(m.send('chosen'), 'intro');
  assert.ok(m.scripted());
  assert.equal(m.send('pause'), null, 'no pause during the intro');
  assert.equal(m.send('skip'), 'play');
  assert.ok(!m.inMenu() && !m.scripted() && !m.frozen());
  assert.equal(m.send('pause'), 'pause');
  assert.ok(m.frozen() && m.inMenu() && !m.scripted());
  assert.equal(m.send('settings'), 'settings');
  assert.ok(m.frozen(), 'settings from the pause menu keep the world frozen');
  assert.equal(m.send('back'), 'pause');
  assert.equal(m.send('quit'), 'title');
  assert.ok(m.scripted());
});

test('menu: creative skips the calling; an existing run asks first; settings and credits return where they came from', () => {
  const m = new MenuMachine();
  m.send('start', {});
  assert.equal(m.send('settings'), 'settings');
  assert.ok(m.scripted() && !m.frozen(), 'settings from the title keep the title shot running');
  assert.equal(m.send('back'), 'title');
  assert.equal(m.send('credits'), 'credits');
  assert.equal(m.send('back'), 'title');
  m.send('new');
  assert.equal(m.send('creative'), 'intro');
  assert.equal(m.mode, 'creative');
  const k = new MenuMachine(); k.send('start', {}); k.send('new');
  assert.equal(k.send('survival', { runExists: true }), 'confirm');
  assert.equal(k.send('back'), 'newgame');
  k.send('survival', { runExists: true });
  assert.equal(k.send('keep'), 'play');
  const r = new MenuMachine(); r.send('start', {}); r.send('new'); r.send('survival', { runExists: true });
  assert.equal(r.send('restart'), 'restarting');
  const c = new MenuMachine(); c.send('start', {});
  assert.equal(c.send('continue', { hasSave: true }), 'play');
});

test('menu: #skipintro=1 goes straight to play; a reload after "Begin again" resumes the new game', () => {
  const m = new MenuMachine();
  assert.equal(m.send('start', { skipIntro: true }), 'play');
  const n = new MenuMachine();
  assert.equal(n.send('newgame', { mode: 'survival' }), 'calling');
  const c = new MenuMachine();
  assert.equal(c.send('newgame', { mode: 'creative' }), 'intro');
});

test('saves: Continue shows for our marker or older per-planet records', () => {
  assert.equal(hasSave([]), false);
  assert.equal(hasSave(['planet-sim-gloamfx', 'talveno-settings-v1']), false);
  assert.equal(hasSave([SAVE_MARK_KEY]), true);
  assert.equal(hasSave(['planet-sim-body-abc']), true);
  assert.equal(hasSave(['planet-sim-pack-abc']), true);
});

test('saves: "Begin again" forgets the run on this world only and keeps the land', () => {
  const fp = 'f00d';
  const keys = [
    'planet-sim-body-f00d', 'planet-sim-pack-f00d', 'planet-sim-items-f00d-survival', 'planet-sim-items-f00d-creative',
    'planet-sim-prog-v1-f00d-survival', 'planet-sim-prog-v1-f00d-creative', 'planet-sim-calling-v1-f00d-survival',
    'planet-sim-firsthour-f00d', 'planet-sim-heard-f00d', 'planet-sim-factions-f00d', 'planet-sim-gloamstore-f00d', 'planet-sim-craft-f00d',
    'planet-sim-receipts-f00d', 'planet-sim-carcass-f00d', 'planet-sim-cant-f00d', 'planet-sim-mode-f00d',
    'planet-sim-world-objects', 'planet-sim-felled-f00d', 'planet-sim-burnt-f00d', 'planet-sim-picked-f00d', 'planet-sim-outcrops-f00d',
    'planet-sim-modular-v1-f00d', 'planet-sim-pins-f00d', 'planet-sim-blueprints',
    'planet-sim-body-other', 'planet-sim-prog-v1-f00dx-survival', 'planet-sim-calling-v2-xf00d-survival',
  ];
  const w = new Set(runKeysToWipe(keys, fp));
  for (const k of ['planet-sim-body-f00d', 'planet-sim-pack-f00d', 'planet-sim-items-f00d-survival', 'planet-sim-prog-v1-f00d-survival',
    'planet-sim-calling-v1-f00d-survival', 'planet-sim-firsthour-f00d', 'planet-sim-heard-f00d', 'planet-sim-factions-f00d', 'planet-sim-cant-f00d', 'planet-sim-mode-f00d']) assert.ok(w.has(k), k);
  for (const k of ['planet-sim-items-f00d-creative', 'planet-sim-prog-v1-f00d-creative', 'planet-sim-world-objects', 'planet-sim-felled-f00d',
    'planet-sim-burnt-f00d', 'planet-sim-picked-f00d', 'planet-sim-outcrops-f00d', 'planet-sim-modular-v1-f00d', 'planet-sim-pins-f00d',
    'planet-sim-blueprints', 'planet-sim-body-other', 'planet-sim-prog-v1-f00dx-survival', 'planet-sim-calling-v2-xf00d-survival']) assert.ok(!w.has(k), k);
  assert.deepEqual(runKeysToWipe(keys, null), []);
});

test('saves: run started is read from the body record, defensively; storage keys are listed', () => {
  const s = mem();
  assert.equal(runStarted(s, 'a'), false);
  s.setItem('planet-sim-body-a', JSON.stringify({ started: true }));
  assert.equal(runStarted(s, 'a'), true);
  s.setItem('planet-sim-body-a', '{oops');
  assert.equal(runStarted(s, 'a'), false);
  assert.deepEqual(storageKeys(s), ['planet-sim-body-a']);
  const web = { length: 2, key: (i) => ['x', 'y'][i] };
  assert.deepEqual(storageKeys(web), ['x', 'y']);
  assert.deepEqual(storageKeys(null), []);
});

// ---------- the intro ----------
test('intro: about 60 s, seven lines in order without overlap, the text table has every line in both languages', () => {
  assert.ok(INTRO_S >= 55 && INTRO_S <= 70);
  assert.equal(LINE_TIMES.length, INTRO_LINES.en.length);
  assert.ok(INTRO_LINES.en.length >= 6 && INTRO_LINES.en.length <= 8);
  assert.equal(INTRO_LINES.fr.length, INTRO_LINES.en.length);
  for (let i = 0; i < LINE_TIMES.length; i++) {
    const [a, b] = LINE_TIMES[i];
    assert.ok(b - a >= 6, `line ${i} stays at least 6 s`);
    if (i) assert.ok(a > LINE_TIMES[i - 1][1], 'no two lines at once');
    // reading time: about 15 characters a second at most
    assert.ok(INTRO_LINES.en[i].length / (b - a) < 16, `line ${i} can be read in time`);
  }
  assert.ok(LINE_TIMES[LINE_TIMES.length - 1][1] <= FADE_OUT[0], 'the last line is gone before the fade');
  for (const k of Object.keys(TEXT.en)) assert.ok(typeof text('fr')[k] === 'string' && text('fr')[k].length, `fr ${k}`);
  assert.equal(text('xx').newGame, TEXT.en.newGame);
  assert.equal(introLines('xx'), INTRO_LINES.en);
});

test('intro: the narration timeline fades in from black, shows each line, and ends in black', () => {
  let s = sampleIntroText(0);
  assert.ok(near(s.black, 1) && s.line === -1 && !s.done);
  s = sampleIntroText(5);
  assert.equal(s.line, 0); assert.equal(s.alpha, 1); assert.equal(s.black, 0);
  s = sampleIntroText(LINE_TIMES[2][0] + 0.4);
  assert.equal(s.line, 2); assert.ok(s.alpha > 0 && s.alpha < 1);
  s = sampleIntroText(60.6);
  assert.ok(s.black > 0.3 && s.black < 1);
  s = sampleIntroText(INTRO_S);
  assert.ok(near(s.black, 1) && s.done);
});

test('intro: the camera path starts high on the giant, never goes under the ground, and ends at eye height looking at the waystation', () => {
  const site = latLonDir(28.1, -15.9).map((v) => v * (R + 120));
  const ground = () => 120;
  const path = buildIntroPath(site);
  assert.equal(path[0].t, 0); assert.equal(path[path.length - 1].t, INTRO_S);
  let prevAlt = Infinity, prevPos = null, maxStep = 0;
  for (let t = 0; t <= INTRO_S; t += 0.25) {
    const c = sampleIntroCamera(path, t, ground);
    const r = len(c.pos);
    assert.ok(r >= R + 120 + 1.69, `above the ground at ${t} s`);
    assert.ok(c.alt <= prevAlt + 1e-6, `never climbs (t ${t})`);
    prevAlt = c.alt;
    assert.ok(near(len(c.look), 1, 1e-9));
    if (prevPos) maxStep = Math.max(maxStep, Math.hypot(c.pos[0] - prevPos[0], c.pos[1] - prevPos[1], c.pos[2] - prevPos[2]));
    prevPos = c.pos.slice();
  }
  const c0 = sampleIntroCamera(path, 0, ground);
  assert.ok(dot(c0.look, GIANT_DIR) > 0.99, 'opens on Ithrax');
  assert.ok(c0.alt > 5e6, 'from thousands of km up');
  const cE = sampleIntroCamera(path, INTRO_S, ground);
  assert.ok(near(cE.alt, 1.7, 1e-6));
  const toSite = norm([site[0] - cE.pos[0], site[1] - cE.pos[1], site[2] - cE.pos[2]]);
  assert.ok(dot(cE.look, toSite) > 0.999, 'ends looking at the waystation');
  const dSite = Math.hypot(site[0] - cE.pos[0], site[1] - cE.pos[1], site[2] - cE.pos[2]);
  assert.ok(dSite > 8 && dSite < 25, `ends beside it (${dSite.toFixed(1)} m)`);
  // the fastest stretch (orbit to the plains) stays within what the streamer was tuned for (fast flight)
  assert.ok(maxStep / 0.25 < 1.2e6, `top speed ${(maxStep / 0.25 / 1000).toFixed(0)} km/s`);
});

test('intro: vector helpers', () => {
  const a = [1, 0, 0], b = [0, 1, 0];
  const m = slerp(a, b, 0.5);
  assert.ok(near(m[0], Math.SQRT1_2) && near(m[1], Math.SQRT1_2));
  const t = tangentTowards([0, 1, 0], [0, 1, 0]);   // straight up: any tangent, never NaN
  assert.ok(near(len(t), 1) && near(dot(t, [0, 1, 0]), 0));
  const p = along([1, 0, 0], [0, 0, 1], R * Math.PI / 2);
  assert.ok(near(p[2], 1, 1e-9));
});

test('title shot: looks at the giant from the Watched side, along the horizon towards it from the Far Side', () => {
  const uW = latLonDir(28, -16), uF = latLonDir(0, 180);
  for (const t of [0, 10, 33, 60, 200]) {
    const lw = titleLook(uW, t);
    assert.ok(near(len(lw), 1, 1e-9));
    assert.ok(dot(lw, GIANT_DIR) > Math.cos(14 * Math.PI / 180), 'the giant stays in frame');
    const lf = titleLook(uF, t);
    assert.ok(Math.abs(dot(lf, uF)) < 0.35, 'Far Side: near the horizon');
  }
});

// ---------- the compass ----------
test('compass: bearings from the local frame, wrap, bar positions and ticks', () => {
  // at (0 N, 0 E) on +X: north = +Y, east = +Z (E = N x U)
  const n = [0, 1, 0], e = [0, 0, 1];
  assert.ok(near(bearingOfDir(n, e, [0, 1, 0]), 0));
  assert.ok(near(bearingOfDir(n, e, [0, 0, 1]), Math.PI / 2));
  assert.ok(near(Math.abs(bearingOfDir(n, e, [0, -1, 0])), Math.PI));
  assert.ok(near(wrapPi(3 * Math.PI / 2), -Math.PI / 2));
  assert.ok(near(wrapPi(-3 * Math.PI / 2), Math.PI / 2));
  const span = Math.PI;
  assert.equal(barX(0, 0, 600, span), 300);
  assert.equal(barX(Math.PI / 2, 0, 600, span), 600);
  assert.equal(barX(Math.PI * 0.6, 0, 600, span), null);
  assert.ok(near(barX(0.1, 2 * Math.PI - 0.1, 600, span), 300 + (0.2 / span) * 600, 1e-9), 'wraps through north');
  const tk = ticks(0, 600, span);
  assert.ok(tk.some((t) => t.label === 'N' && t.x === 300));
  assert.ok(tk.some((t) => t.label === 'E') && tk.some((t) => t.label === 'W') && !tk.some((t) => t.label === 'S'));
  assert.equal(tk.filter((t) => t.label === 'NE').length, 1);
});

test('compass: bearing and ground distance to a point; lat/lon matches the engine frame', () => {
  const p = latLonDir(0, 0).map((v) => v * R);
  const q = latLonDir(0.01, 0).map((v) => v * R);    // 0.01 deg north: about 592 m
  const o = bearingToPoint([0, 1, 0], [0, 0, 1], p, q);
  assert.ok(near(o.b, 0, 1e-6));
  assert.ok(near(o.dist, R * 0.01 * Math.PI / 180, 0.01));
  const d = latLonDir(28, -16);
  assert.ok(near(d[1], Math.sin(28 * Math.PI / 180)));
  assert.ok(d[2] < 0, 'west is -Z');
  assert.equal(fmtDist(12), '10 m');
  assert.equal(fmtDist(2345), '2.3 km');
  assert.equal(fmtDist(10600000), '10,600 km');
});

// ---------- credits ----------
test('credits: CREDITS.md parses into headings, lines and table rows with the marks taken out', () => {
  const md = readFileSync(new URL('../CREDITS.md', import.meta.url), 'utf8');
  const b = parseCredits(md);
  assert.equal(b[0].t, 'h1');
  assert.ok(b.some((x) => x.t === 'h2' && /Textures/.test(x.text)));
  assert.ok(b.some((x) => x.t === 'row' && /leafy_grass/.test(x.text)));
  assert.ok(b.some((x) => /three\.js/.test(x.text)));
  for (const x of b) assert.ok(!/\*\*|\|/.test(x.text), `no markdown left: ${x.text}`);
  assert.ok(!b.some((x) => /^-{3}/.test(x.text)), 'no table separators');
  // every top-level section of the file is on the screen
  const heads = md.split('\n').filter((l) => /^## /.test(l)).map((l) => plainInline(l.slice(3)));
  for (const h of heads) assert.ok(b.some((x) => x.t === 'h2' && x.text === h), h);
  assert.equal(plainInline('From **Poly Haven** ([site](https://x.y)), `a/b`'), 'From Poly Haven (site (https://x.y)), a/b');
});

// ---------- HUD helpers ----------
test('hud: the Heard bar gives each stage its stretch and stays in 0..1', () => {
  assert.equal(heardFill(0), 0);
  assert.equal(heardFill(-5), 0);
  assert.equal(heardFill(NaN), 0);
  assert.ok(near(heardFill(10), 0.12));
  assert.ok(near(heardFill(900), 0.9));
  assert.equal(heardFill(1e9), 1);
  let prev = -1;
  for (let v = 0; v < 2000; v += 7) { const f = heardFill(v); assert.ok(f >= prev); prev = f; }
  assert.equal(HEARD_MARKS.length, 4);
});

test('escape: a readied Verse and open panels come first, then drawers, then the pause menu; one path when the mouse was locked', () => {
  const play = (o) => escapeAction({ state: 'play', ...o });
  // a key the page received (mouse not locked)
  assert.equal(play({ via: 'key' }), 'pause');
  assert.equal(play({ via: 'key', drawers: true }), 'close');
  assert.equal(play({ via: 'key', othersTake: true, drawers: true }), 'pass');   // the Verse or the grimoire first (their own listeners)
  assert.equal(play({ via: 'key', mapOpen: true }), 'pass');
  assert.equal(play({ via: 'key', locked: true }), 'none');                     // the unlock decides
  // the browser freed the mouse
  assert.equal(play({ via: 'unlock' }), 'pause');
  assert.equal(play({ via: 'unlock', drawers: true }), 'cursor');               // keep the drawer, give the cursor to click in it
  assert.equal(play({ via: 'unlock', othersTake: true }), 'cursor');
  assert.equal(play({ via: 'unlock', castRecent: true }), 'none');              // that Escape let a readied Verse go
  // menus
  assert.equal(escapeAction({ state: 'intro', via: 'key' }), 'skip');
  assert.equal(escapeAction({ state: 'pause', via: 'key' }), 'resume');
  for (const s of ['settings', 'credits', 'newgame', 'confirm', 'calling']) assert.equal(escapeAction({ state: s, via: 'key' }), 'back');
  assert.equal(escapeAction({ state: 'title', via: 'key' }), 'none');
  assert.equal(escapeAction({ state: 'pause', via: 'unlock' }), 'none');
  assert.equal(escapeAction({ state: 'boot', via: 'key' }), 'none');
  assert.equal(escapeAction(), 'none');
});

test('front end files: no new key, the music hooks are guarded, the text table feeds every menu line', () => {
  const fe = readFileSync(new URL('../src/engine/ui/frontend.js', import.meta.url), 'utf8');
  const hud = readFileSync(new URL('../src/engine/ui/hud.js', import.meta.url), 'utf8');
  // the only key the front end reads is Escape
  const codes = new Set([...(fe + hud).matchAll(/e\.code === '([A-Za-z0-9]+)'/g)].map((m) => m[1]));
  assert.deepEqual([...codes], ['Escape']);
  // every call into the music module goes through the guarded callMusic
  assert.ok(!/__music\.[a-zA-Z]+\(/.test(fe));
  // every text key the menus use is in English and French
  for (const k of [...fe.matchAll(/\bt\.([a-zA-Z]+)/g)].map((m) => m[1])) { assert.ok(k in TEXT.en, `TEXT.en.${k}`); assert.ok(k in TEXT.fr, `TEXT.fr.${k}`); }
});
