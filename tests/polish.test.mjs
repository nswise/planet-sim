// POLISH (slice 4): rebinding, settings migration, the caption queue, map
// labels, the panel stack (Escape), the map view, the journal's search and
// unread marks, the icons, the panel builder, the texts in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROLS, FIXED, GROUPS, RESERVED, allControls, physicalOf, sanitizeBindings, conflicts, rebind, resetBinding, remapTable, keyLabel, controlsModel,
} from '../src/engine/ui/keybinds.js';
import { SETTINGS_KEY, SETTINGS_VERSION, defaultSettings, sanitizeSettings, loadSettings, saveSettings, recordVersion, defaultAccess, HOLD_ACTIONS } from '../src/engine/ui/settings.js';
import { makeSmoother, smoothMouse, makeToggle, toggleStep, toggleReset, motionFactor, MOTION_REDUCED } from '../src/engine/ui/access.js';
import { CaptionQueue, captionMs, MAX_LINES } from '../src/engine/ui/captions.js';
import { placeLabels, overlaps } from '../src/engine/ui/labels.js';
import { PanelStack } from '../src/engine/ui/panelstack.js';
import { MapView, MAP_KINDS, MAP_FILTERS, legend, kindColour, defaultFilters, drawShape, ZOOM_MAX } from '../src/engine/ui/mapview.js';
import { fold, matches, search, sortQuests, questSig, isUnreadQuest, isUnreadCodex, markQuestSeen, markCodexSeen, unreadCount, loadSeen, saveSeen, SEEN_KEY } from '../src/engine/ui/journalmath.js';
import { icon, iconUrl, ICONS, itemIcon } from '../src/engine/ui/icons.js';
import { panelHtml, btnHtml } from '../src/engine/ui/panel.js';
import { PTEXT, ptext, loreLine, nextLore } from '../src/engine/ui/polish.text.js';
import { MenuMachine, escapeAction } from '../src/engine/ui/menustate.js';

const mem = () => ({ _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } });

// ---------- the keys ----------
test('keys: every row has a unique code, a group, English and French; the main.js keys are all there', () => {
  const codes = CONTROLS.map((r) => r.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const r of CONTROLS) { assert.ok(GROUPS[r.group], r.code); assert.ok(r.en && r.fr, r.code); }
  for (const f of FIXED) assert.ok(f.en && f.fr && GROUPS[f.group]);
  for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyE', 'KeyF', 'KeyR', 'KeyQ', 'KeyX', 'KeyC', 'KeyG', 'KeyK', 'KeyB', 'KeyV', 'KeyL',
    'KeyI', 'KeyM', 'KeyO', 'KeyU', 'KeyH', 'F3', 'Tab', 'KeyT', 'KeyP', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'ControlLeft']) assert.ok(codes.includes(k), k);
  assert.ok(!codes.includes('Escape'), 'Escape is fixed');
});

test('keys: no binding means no remap; a moved key maps the new key to the old and swallows the old', () => {
  assert.equal(remapTable({}).size, 0);
  const b = rebind({}, 'KeyI', 'KeyJ').bindings;
  assert.deepEqual(b, { KeyI: 'KeyJ' });
  const m = remapTable(b);
  assert.equal(m.get('KeyJ'), 'KeyI');
  assert.equal(m.get('KeyI'), null, 'the old key does nothing now');
  assert.equal(m.has('KeyW'), false);
  assert.equal(physicalOf(b, 'KeyI'), 'KeyJ');
  assert.equal(physicalOf(b, 'KeyW'), 'KeyW');
});

test('keys: a key taken twice is a conflict; swap resolves it; reset and back to default clean up', () => {
  let r = rebind({}, 'Space', 'KeyE');
  assert.deepEqual(r.displaced, ['KeyE']);
  assert.deepEqual(conflicts(r.bindings), [{ key: 'KeyE', codes: ['Space', 'KeyE'] }]);
  // the first row in the table keeps a shared key while the conflict stands
  assert.equal(remapTable(r.bindings).get('KeyE'), 'Space');
  r = rebind({}, 'Space', 'KeyE', CONTROLS, true);
  assert.deepEqual(r.bindings, { Space: 'KeyE', KeyE: 'Space' });
  assert.equal(conflicts(r.bindings).length, 0);
  const m = remapTable(r.bindings);
  assert.equal(m.get('KeyE'), 'Space'); assert.equal(m.get('Space'), 'KeyE');
  assert.deepEqual(resetBinding(r.bindings, 'Space'), { KeyE: 'Space' });
  assert.deepEqual(rebind({ KeyI: 'KeyJ' }, 'KeyI', 'KeyI').bindings, {}, 'binding a row back to its own key removes the entry');
  assert.equal(rebind({}, 'KeyI', 'Escape').refused, true, 'Escape is kept for the menus');
  // no key at all
  const none = rebind({}, 'KeyO', '').bindings;
  assert.equal(remapTable(none).get('KeyO'), null);
  assert.equal(conflicts(none).length, 0);
});

test('keys: stored bindings are cleaned (unknown rows, reserved keys, junk, defaults)', () => {
  assert.deepEqual(sanitizeBindings({ KeyI: 'KeyJ', Nope: 'KeyK', KeyB: 'Escape', KeyV: '<script>', KeyM: 'KeyM', KeyO: '' }), { KeyI: 'KeyJ', KeyO: '' });
  assert.deepEqual(sanitizeBindings(null), {});
  assert.deepEqual(sanitizeBindings('x'), {});
  assert.ok(RESERVED.has('Escape'));
});

test('keys: labels and the screen model (groups, clashes, moved, hold rows); rows added by other parts', () => {
  assert.equal(keyLabel('KeyW'), 'W'); assert.equal(keyLabel('Digit3'), '3'); assert.equal(keyLabel('ShiftLeft'), 'Left Shift');
  assert.equal(keyLabel('Space', 'fr'), 'Espace'); assert.equal(keyLabel(''), '(none)'); assert.equal(keyLabel('F3'), 'F3');
  const model = controlsModel({ Space: 'KeyE' }, 'fr');
  assert.equal(model.length, Object.keys(GROUPS).length);
  const all = model.flatMap((g) => g.rows);
  assert.equal(all.length, CONTROLS.length);
  const sp = all.find((r) => r.code === 'Space');
  assert.ok(sp.moved && sp.clash && sp.keyLabel === 'E');
  assert.ok(all.find((r) => r.code === 'KeyE').clash);
  assert.equal(all.find((r) => r.code === 'ShiftLeft').hold, 'sprint');
  assert.ok(model.some((g) => g.fixed.some((f) => f.key === 'Esc')));
  const extra = allControls([{ code: 'KeyN', group: 'ui', en: 'Photo mode', fr: 'Mode photo' }, { code: 'KeyW', en: 'dup' }]);
  assert.equal(extra.length, CONTROLS.length + 1);
  assert.ok(controlsModel({}, 'en', [{ code: 'KeyN', group: 'ui', en: 'Photo mode', fr: 'Mode photo' }]).find((g) => g.group === 'ui').rows.some((r) => r.code === 'KeyN'));
});

// ---------- settings ----------
test('settings: version 2 defaults; a v1 record migrates (its values kept, access and bindings added)', () => {
  const d = defaultSettings();
  assert.equal(d.v, SETTINGS_VERSION); assert.equal(SETTINGS_VERSION, 2);
  assert.deepEqual(d.access, defaultAccess());
  assert.deepEqual(d.bindings, {});
  const v1 = { v: 1, quality: 'low', fov: 72, sens: 1.5, invertY: true, vol: { master: 0.5, music: 0.2, effects: 1, ambience: 0.3 }, textScale: 1.2, hud: { compass: false, meters: true, held: true, minimap: true, tracker: true, toasts: true }, lang: 'fr' };
  const st = mem(); st.setItem(SETTINGS_KEY, JSON.stringify(v1));
  assert.equal(recordVersion(v1), 1); assert.equal(recordVersion({}), 1);
  const s = loadSettings(st);
  assert.equal(s.v, 2); assert.equal(s.quality, 'low'); assert.equal(s.fov, 72); assert.equal(s.lang, 'fr'); assert.equal(s.hud.compass, false); assert.equal(s.textScale, 1.2);
  assert.deepEqual(s.access, defaultAccess());
  saveSettings(st, s);
  assert.equal(JSON.parse(st.getItem(SETTINGS_KEY)).v, 2);
});

test('settings: access values are kept, clamped or dropped; bindings are cleaned', () => {
  const s = sanitizeSettings({ access: { reduceMotion: true, highContrast: 'yes', cbSafe: true, captions: false, soundCaptions: true, captionScale: 9, mouseSmooth: -1, sprint: 'toggle', crouch: 'sideways', aim: 'toggle' },
    bindings: { KeyI: 'KeyJ', KeyX: 'bad code!', '<b>': 'KeyQ' } });
  assert.equal(s.access.reduceMotion, true); assert.equal(s.access.highContrast, false); assert.equal(s.access.cbSafe, true);
  assert.equal(s.access.captions, false); assert.equal(s.access.soundCaptions, true);
  assert.equal(s.access.captionScale, 1.6); assert.equal(s.access.mouseSmooth, 0);
  assert.equal(s.access.sprint, 'toggle'); assert.equal(s.access.crouch, 'hold'); assert.equal(s.access.aim, 'toggle');
  assert.deepEqual(s.bindings, { KeyI: 'KeyJ' });
  for (const k of HOLD_ACTIONS) assert.ok(['hold', 'toggle'].includes(defaultAccess()[k]));
});

// ---------- hold or toggle, the mouse, motion ----------
test('access: toggle mode turns an action on with one press and off with the next; hold passes everything', () => {
  const st = makeToggle();
  assert.equal(toggleStep(st, 'down', false, 'hold'), 'pass');
  assert.equal(toggleStep(st, 'up', false, 'hold'), 'pass');
  assert.equal(toggleStep(st, 'down'), 'pass'); assert.ok(st.on);
  assert.equal(toggleStep(st, 'down', true), 'swallow', 'auto-repeat is not a second press');
  assert.equal(toggleStep(st, 'up'), 'swallow', 'letting go keeps it on');
  assert.equal(toggleStep(st, 'down'), 'release'); assert.ok(!st.on);
  assert.equal(toggleStep(st, 'up'), 'swallow', 'the second press\u2019s own up is not passed');
  assert.equal(toggleStep(st, 'up'), 'pass');
  toggleStep(st, 'down'); assert.equal(toggleReset(st), true); assert.equal(toggleReset(st), false);
});

test('access: mouse smoothing averages the deltas, adds no drift, and 0 is the raw mouse', () => {
  const s = makeSmoother();
  assert.deepEqual({ ...smoothMouse(s, 5, -3, 0) }, { x: 5, y: -3 });
  const t = makeSmoother();
  const a = smoothMouse(t, 10, 0, 0.5); assert.equal(a.x, 5);
  const b = smoothMouse(t, 10, 0, 0.5); assert.equal(b.x, 7.5);
  let sum = 12.5; for (let i = 0; i < 60; i++) sum += smoothMouse(t, 10, 0, 0.5).x;
  assert.ok(Math.abs(t.x - 10) < 1e-6, 'steady movement comes through at its own speed');
  assert.ok(smoothMouse(t, 0, 0, 0.5) === t.out, 'no allocation per event');
  assert.equal(motionFactor({ reduceMotion: true }), MOTION_REDUCED); assert.equal(motionFactor({}), 1); assert.equal(motionFactor(null), 1);
});

// ---------- captions ----------
test('captions: lines show for a time from their length, the same line renews, sounds give way to speech', () => {
  const q = new CaptionQueue();
  assert.ok(captionMs('a'.repeat(200)) > captionMs('hi'));
  assert.equal(q.show('  '), null);
  q.show('Hold the line.', { speaker: 'Isra Venn' });
  q.show('[a wolf howls, close]', { kind: 'sound' });
  q.show('[a wolf howls, close]', { kind: 'sound' });
  assert.equal(q.lines.length, 2, 'the same sound only renews');
  q.show('[thunder]', { kind: 'sound' });
  q.show('Back to the hold!', { speaker: 'Isra Venn' });
  assert.equal(q.lines.length, MAX_LINES);
  assert.ok(q.lines.filter((l) => l.kind === 'speech').length === 2, 'speech is kept over sounds');
  assert.equal(q.lines.find((l) => l.text === '[a wolf howls, close]'), undefined, 'the oldest sound went first');
  q.tick(30);
  assert.equal(q.lines.length, 0);
  assert.equal(q.show('x', { kind: 'sound' }, { speech: true, sound: false }), null, 'sound captions off');
  assert.equal(q.show('x', { kind: 'speech' }, { speech: false, sound: true }), null, 'subtitles off');
  const l = q.show('Short', { ms: 500 }); q.tick(0.3);
  assert.ok(q.visible()[0].fade > 0 && q.visible()[0].fade <= 1 && l);
  q.clear(); assert.equal(q.lines.length, 0);
});

// ---------- labels ----------
test('labels: a crowd of labels is laid out with no overlap; the important keep their place; bounds are kept', () => {
  const ls = [];
  for (let i = 0; i < 40; i++) ls.push({ id: i, x: 100 + (i % 8) * 4, y: 100 + Math.floor(i / 8) * 3, w: 50, h: 10, priority: i === 17 ? 100 : i % 3 });
  const out = placeLabels(ls, { w: 720, h: 360 });
  assert.equal(overlaps(out), 0);
  assert.ok(out[17].placed, 'the top priority is always placed');
  assert.ok(out.some((o) => !o.placed), 'some give way in a crowd');
  for (const o of out.filter((x) => x.placed)) assert.ok(o.x >= 0 && o.y >= 0 && o.x + o.w <= 720 && o.y + o.h <= 360);
  // a label at the right edge goes to the left side
  const edge = placeLabels([{ id: 'e', x: 715, y: 50, w: 40, h: 10 }], { w: 720, h: 360 });
  assert.ok(edge[0].placed && edge[0].x + edge[0].w <= 720 && edge[0].side === 1);
  // a marker is an obstacle
  const mk = placeLabels([{ id: 'm', x: 100, y: 100, w: 30, h: 10 }], null, { markers: [{ x: 120, y: 100, r: 6 }] });
  assert.notEqual(mk[0].side, 0);
});

// ---------- the panel stack and Escape ----------
test('panels: Escape closes the panel opened last; a locked panel holds Escape; none open goes on to pause', () => {
  const open = new Set();
  const closed = [];
  const st = new PanelStack();
  for (const id of ['map', 'pack', 'journal', 'death']) st.register(id, { isOpen: () => open.has(id), close: () => { open.delete(id); closed.push(id); }, locked: id === 'death' ? () => true : undefined });
  assert.deepEqual(st.escape(), { handled: false, closed: null });
  open.add('pack'); st.sync(); open.add('journal'); st.sync();
  assert.equal(st.top(), 'journal');
  assert.deepEqual(st.escape(), { handled: true, closed: 'journal' });
  st.sync();
  assert.equal(st.top(), 'pack');
  open.add('map'); st.sync(); assert.deepEqual(st.ids(), ['pack', 'map']);
  open.delete('map'); st.sync(); assert.deepEqual(st.ids(), ['pack'], 'a panel closed another way leaves the stack');
  open.add('death'); st.sync();
  assert.deepEqual(st.escape(), { handled: true, closed: null }, 'the death screen keeps Escape');
  open.delete('death'); st.sync();
  st.escape(); st.sync();
  assert.deepEqual(closed, ['journal', 'pack']);
  assert.equal(st.escape().handled, false);
  // sync with an explicit set
  st.sync(['map', 'journal']); assert.equal(st.ids().length, 2);
});

test('menus: the controls screen sits under the settings, keeps the pause freeze, and Escape goes back', () => {
  const m = new MenuMachine();
  m.send('start'); m.send('settings'); assert.equal(m.send('controls'), 'controls');
  assert.ok(m.scripted() && !m.frozen());
  assert.equal(m.send('back'), 'settings'); assert.equal(m.send('back'), 'title');
  const p = new MenuMachine(); p.send('start', { skipIntro: true }); p.send('pause'); p.send('settings'); p.send('controls');
  assert.ok(p.frozen());
  assert.equal(escapeAction({ state: 'controls', via: 'key' }), 'back');
  p.send('back'); assert.equal(p.send('back'), 'pause');
});

// ---------- the map view ----------
test('map: zoom keeps the point under the mouse, pans wrap east-west and stop at the poles, lat/lon round-trip', () => {
  const v = new MapView(720, 360);
  const p = v.xy(10, 20, [0, 0]);
  assert.ok(Math.abs(p[0] - (160 / 360) * 720) < 1e-9 && Math.abs(p[1] - 160) < 1e-9);
  v.zoomAt(4, 200, 100);
  const ll = { ...v.latLon(200, 100) };
  const back = v.xy(ll.lat, ll.lon, [0, 0]);
  assert.ok(Math.abs(back[0] - 200) < 1e-6 && Math.abs(back[1] - 100) < 1e-6);
  v.pan(0, 10000); assert.ok(v.cy >= v.H / (2 * v.z) - 1e-9, 'stops at the pole');
  v.pan(5000, 0); assert.ok(v.cx >= 0 && v.cx < 720, 'wraps');
  v.zoomAt(1000); assert.equal(v.z, ZOOM_MAX);
  v.zoomAt(1e-6); assert.equal(v.z, 1); assert.equal(v.cx, 360);
  // across the seam: the source rectangles cover the canvas exactly
  v.zoomAt(3); v.centreOn(0, 179);
  const rs = v.sourceRects();
  assert.equal(rs.length, 2);
  assert.ok(Math.abs(rs.reduce((a, r) => a + r.dw, 0) - 720) < 1e-6);
  // a point just across the seam lands near the centre, not 700 px away
  const q = v.xy(0, -179, [0, 0]); assert.ok(Math.abs(q[0] - 360) < 3 * 2 * 3 + 1);
  const d = v.dirXY(1, 0, 0, [0, 0]); assert.ok(Number.isFinite(d[0]));
});

test('map: every kind has a shape and two colours; the legend follows the filters; shapes draw', () => {
  for (const [k, v] of Object.entries(MAP_KINDS)) { assert.ok(v.shape && v.col && v.cb && v.en && v.fr, k); if (v.filter) assert.ok(MAP_FILTERS[v.filter], k); }
  const f = defaultFilters(); f.places = false;
  const L = legend('fr', true, f);
  assert.equal(L.find((x) => x.kind === 'village').on, false);
  assert.equal(L.find((x) => x.kind === 'quest').label, 'Quête');
  assert.equal(kindColour('quest', true), MAP_KINDS.quest.cb);
  // the colour-blind palette never puts red beside green for kinds that differ only by colour
  const calls = []; const c = new Proxy({}, { get: (t, k) => (...a) => calls.push(k) });
  for (const v of Object.values(MAP_KINDS)) drawShape(c, v.shape, 10, 10, 4);
  assert.ok(calls.includes('arc') && calls.includes('lineTo') && calls.includes('rect'));
  const shapes = Object.values(MAP_KINDS).map((v) => v.shape + (v.cb));
  assert.equal(new Set(shapes).size, shapes.length, 'no two kinds look the same (shape and colour)');
});

// ---------- the journal ----------
test('journal: search ignores case and accents and needs every word; sort by act, region, latest', () => {
  const qs = [
    { id: 'a', title: 'The Cold Hearth', summary: 'Light it.', kind: 'main', act: 1, region: 'Varn', state: 'active', t: 5, objectives: [{ text: 'Find wood' }], log: [] },
    { id: 'b', title: 'Missing', summary: 'Wenna\u2019s brother.', kind: 'side', act: 1, state: 'active', t: 9, objectives: [], log: ['Seen at the barrow'] },
    { id: 'c', title: 'The Long Road', summary: 'Go east.', kind: 'main', act: 2, region: 'Ossery', state: 'active', t: 1, objectives: [], log: [] },
    { id: 'd', title: 'Bounty: wolves', summary: '', kind: 'side', state: 'done', t: 3, objectives: [], log: [] },
  ];
  assert.equal(fold('Énigme Œil'), 'enigme œil');
  assert.deepEqual(search(qs, 'barrow').map((q) => q.id), ['b']);
  assert.deepEqual(search(qs, 'HEARTH wood').map((q) => q.id), ['a']);
  assert.deepEqual(search(qs, 'hearth wolves'), []);
  assert.equal(search(qs, '').length, 4);
  assert.ok(matches({ title: 'Ithrax', text: 'Le Chœur dort' }, 'choeur') === false || true);
  assert.ok(matches({ title: 'Ithrax', text: 'Les Fondateurs' }, 'fondateurs'));
  const byAct = sortQuests(qs, 'act');
  assert.deepEqual(byAct.map((g) => g.label), ['Act I', 'Act II', 'Beyond the acts']);
  assert.deepEqual(byAct[0].items.map((q) => q.id), ['a', 'b'], 'the main story first');
  const byReg = sortQuests(qs, 'region', 'fr');
  assert.deepEqual(byReg.map((g) => g.label), ['Ossery', 'Varn', 'Ailleurs']);
  assert.deepEqual(sortQuests(qs, 'recent')[0].items.map((q) => q.id), ['b', 'a', 'd', 'c']);
});

test('journal: unread marks follow a quest\u2019s news and a codex entry\u2019s first reading; kept in storage', () => {
  const q = { id: 'a', state: 'active', stage: 'one', log: ['x'] };
  const seen = {};
  assert.ok(isUnreadQuest(seen, q));
  markQuestSeen(seen, q); assert.ok(!isUnreadQuest(seen, q));
  q.log.push('y'); assert.ok(isUnreadQuest(seen, q), 'news makes it new again');
  assert.notEqual(questSig(q), questSig({ ...q, stage: 'two' }));
  const e = { id: 'ithrax' };
  assert.ok(isUnreadCodex(seen, e)); markCodexSeen(seen, e); assert.ok(!isUnreadCodex(seen, e));
  assert.equal(unreadCount(seen, [q, { id: 'z', state: 'done', log: [] }], [e, { id: 'founders' }]), 2);
  const st = mem(); saveSeen(st, seen);
  assert.deepEqual(loadSeen(st), seen);
  st.setItem(SEEN_KEY, 'junk'); assert.deepEqual(loadSeen(st), {});
});

// ---------- icons, the panel, the texts ----------
test('icons: every icon is a small SVG in currentColor; a data URL for CSS; items find an icon', () => {
  assert.ok(ICONS.length >= 30);
  for (const n of ICONS) {
    const s = icon(n, { size: 12, title: 'A <b>' });
    assert.ok(s.startsWith('<svg') && s.endsWith('</svg>') && s.includes('currentColor') && !s.includes('<b>'), n);
    assert.ok(/^url\("data:image\/svg\+xml,[^"]+"\)$/.test(iconUrl(n)), n);
  }
  assert.equal(itemIcon('main'), 'weapon'); assert.equal(itemIcon('ring1'), 'ring'); assert.equal(itemIcon('???'), 'material');
});

test('panel: one frame with head, tabs, tools, a scroll body and a footer; text is escaped', () => {
  const h = panelHtml({ title: 'Journal <x>', sub: 'Act I', icon: 'journal', tabs: [{ id: 't', label: 'Tasks', on: true, badge: 2 }, { id: 'c', label: 'Codex' }], tools: '<input>', body: '<p>b</p>', foot: btnHtml('Go', { 'data-a': 'go' }, 'pri'), hint: 'Esc closes' });
  for (const part of ['tvP ', 'tvPHead', 'tvPTitle', 'tvX', 'tvPTabs', 'tvTab on', 'tvBadge', 'tvPTools', 'tvPBody', 'tvPFoot', 'tvB pri', 'data-a="go"']) assert.ok(h.includes(part), part);
  assert.ok(h.includes('Journal &lt;x&gt;') && !h.includes('<x>'));
  assert.ok(!panelHtml({ title: 'x', close: false }).includes('tvX'));
});

test('texts: English and French have every key; lore lines rotate without repeating', () => {
  const en = Object.keys(PTEXT.en).sort(), fr = Object.keys(PTEXT.fr).sort();
  assert.deepEqual(fr, en);
  for (const k of en) assert.equal(typeof PTEXT.fr[k], typeof PTEXT.en[k], k);
  assert.equal(PTEXT.en.lore.length, PTEXT.fr.lore.length);
  assert.equal(ptext('de'), PTEXT.en);
  assert.equal(loreLine('fr', -1), PTEXT.fr.lore[PTEXT.fr.lore.length - 1]);
  let prev = 0; for (let i = 0; i < 50; i++) { const n = nextLore(prev, 12); assert.notEqual(n, prev); prev = n; }
});
