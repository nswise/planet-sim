// FRONT END (slice 1): the title screen, main menu, new game (Survival or
// Creative, then the calling for Survival), the intro, the pause menu, the
// settings and the credits, around the running engine. GAME.md section 7 is
// the design; the pure parts are menustate.js, settings.js, intro.js,
// compass.js and credits.js (tests/frontend.test.mjs).
//
// How it sits in the engine (main.js has one import, one install block and
// three marked hook lines in its frame: frozen / preFrame / cameraFrame):
//   - the title shot: the player stands where the game starts (the river bank
//     by the waystation), so the ground there streams in behind the menu; the
//     camera only turns, slowly, to Ithrax and its rings (intro.js titleLook);
//   - the intro moves the player's own position along a path from 9,000 km up
//     down to eye height beside the waystation (flying), before main.js works
//     out the local frame, so the engine streams, lights and draws the world
//     from where the camera really is; it ends in play there;
//   - while a menu covers the game the body's needs do not run and nothing
//     can hurt you (body.update sees walking = false, body.hurt gives 0);
//   - the pause menu freezes the world: main.js's frame returns early and the
//     last picture stays on screen (redrawn once when a setting changes);
//   - keys: while a menu shows, a capturing key listener keeps the keys from
//     the game; in play, Escape goes first to the open world map or grimoire
//     (main.js) and a readied Verse (cantcast.js), then closes open drawers,
//     then pauses. When the browser takes Escape to free the mouse (pointer
//     lock), a readied Verse is let go, an open drawer just gets the cursor
//     (to click in it), and otherwise the game pauses;
//   - the old top-left buttons (walk/fly, builder, dig, lantern, pack, map,
//     the Cant, Gloam, sound, weather, seed, time) move into the pause menu's
//     Field kit, unchanged (their handlers stay main.js's); pressing one
//     resumes the game;
//   - sound: the settings' four volumes. Master, ambience and effects are
//     gain stages put around audio.js's own nodes once it starts (no change to
//     audio.js); music goes to window.__music.setVolume / .play(cue) when the
//     music module is there (guarded: it may not be on this branch). The same
//     news also goes out as window events 'talveno:settings' (detail: the
//     settings) and 'talveno:scene' (detail: { scene: 'title' | 'intro' |
//     'explore' | 'pause' }), for any module that would rather listen.
// No new key. #skipintro=1 starts straight in play (the smoke run uses it).

import { MenuMachine, hasSave, runKeysToWipe, runStarted, storageKeys, escapeAction, SAVE_MARK_KEY, PENDING_KEY } from './menustate.js';
import { loadSettings, saveSettings, qualitySwitches, lookFactors, QUALITY, HUD_PARTS, LANGS, RANGES, stepValue } from './settings.js';
import { buildIntroPath, sampleIntroCamera, sampleIntroText, titleLook, INTRO_S } from './intro.js';
import { bearingToPoint } from './compass.js';
import { text as textFor, introLines } from './intro.text.js';
import { parseCredits } from './credits.js';
import { installHud } from './hud.js';
import creditsMd from '../../../CREDITS.md' with { type: 'text' };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SCRIPT_STATES = new Set(['title', 'newgame', 'confirm', 'calling', 'intro', 'restarting']);

export function installFrontEnd(d) {
  const { $, renderer, camera, sun, shadowCache, lightPool, soundscape, terrain, pos, keys, look, U, N, E, H,
    dig, cant, castFeel, worldMap, survival, body, params } = d;
  if (typeof window !== 'undefined' && window.__frontEnd) return window.__frontEnd;   // installed once
  const doc = typeof document !== 'undefined' ? document : null;
  const storage = typeof localStorage !== 'undefined' ? localStorage : null;
  const session = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  const music = () => (typeof window !== 'undefined' && window.__music) || null;
  const callMusic = (fn, ...a) => { try { const m = music(); if (m && typeof m[fn] === 'function') m[fn](...a); } catch { /* the music module's own problem */ } };
  const emit = (name, detail) => { try { if (typeof dispatchEvent === 'function' && typeof CustomEvent === 'function') dispatchEvent(new CustomEvent(name, { detail })); } catch { /* old browser */ } };
  let sceneNow = '';
  const scene = (cue) => { if (cue === sceneNow) return; sceneNow = cue; callMusic('play', cue); emit('talveno:scene', { scene: cue }); };

  const FE = {
    machine: new MenuMachine(), settings: loadSettings(storage), perfMs: 0, errors: 0,
    t: 0, intro: null, wantDraw: false, audio: { wired: false }, ignoreUnlock: 0, castReadyAt: -1e9,
  };
  const M = FE.machine;
  const txt = () => textFor(FE.settings.lang);
  const ctx = () => ({ hasSave: hasSave(storageKeys(storage)), runExists: runStarted(storage, terrain.fp), skipIntro: params.get('skipintro') === '1' });

  // ---------- a "Begin again" asked for before the page reloaded ----------
  let pending = null;
  try {
    pending = JSON.parse((session && session.getItem(PENDING_KEY)) || 'null');
    if (session) session.removeItem(PENDING_KEY);
    if (pending && (!pending.t || Date.now() - pending.t > 120000)) pending = null;
    if (pending && pending.wipe && storage) for (const k of runKeysToWipe(storageKeys(storage), pending.wipe)) storage.removeItem(k);
  } catch { pending = null; }

  // ---------- settings applied to the engine ----------
  const lightsLocked = params.has('lights');   // #lights=N (lightpool.js) wins over the preset
  function applySettings() {
    const s = FE.settings;
    try {
      const sw = qualitySwitches(s.quality, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
      if (renderer && renderer.getPixelRatio && Math.abs(renderer.getPixelRatio() - sw.pixelRatio) > 1e-3) {
        renderer.setPixelRatio(sw.pixelRatio);
        renderer.setSize(innerWidth, innerHeight);
      }
      if (sun && sun.shadow && sun.shadow.mapSize.x !== sw.shadowMap) {
        sun.shadow.mapSize.set(sw.shadowMap, sw.shadowMap);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        if (shadowCache) shadowCache.valid = false;
        if (renderer && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
      }
      if (lightPool && !lightsLocked && lightPool.slots && lightPool.size !== Math.min(sw.lights, lightPool.slots.length)) {
        // fewer pooled lights; the unused ones are hidden so the shaders really count fewer (a one-off recompile on change)
        lightPool.size = Math.min(sw.lights, lightPool.slots.length);
        lightPool.slots.forEach((sl, i) => { if (sl.light) sl.light.visible = i < lightPool.size; });
      }
      if (camera && camera.fov !== s.fov) { camera.fov = s.fov; camera.updateProjectionMatrix(); }
      const lk = lookFactors(s);
      if (look) { look.x = lk.x; look.y = lk.y; }
      applyVolumes();
      if (doc && doc.documentElement && doc.documentElement.style && doc.documentElement.style.setProperty) doc.documentElement.style.setProperty('--ui-scale', String(s.textScale));
      if (doc && doc.body && doc.body.classList) for (const k of Object.keys(HUD_PARTS)) doc.body.classList.toggle('fe-hide-' + k, !s.hud[k]);
    } catch (err) { FE.errors++; FE.lastError = err; }
    FE.wantDraw = true;
  }
  function changeSetting(fn) { fn(FE.settings); saveSettings(storage, FE.settings); applySettings(); }

  // ---------- sound: gain stages around audio.js's nodes (once it has started) ----------
  function wireAudio() {
    const ss = soundscape;
    if (FE.audio.wired || !ss || !ss.ready || !ss.ctx || !ss.master || !ss.muffle) return;
    FE.audio.wired = true;
    try {
      const c = ss.ctx;
      const out = c.createGain(), amb = c.createGain(), fx = c.createGain();
      ss.master.disconnect(); ss.master.connect(out); out.connect(c.destination);       // master volume after audio.js's mute
      amb.connect(ss.master); fx.connect(ss.master);
      ss.muffle.disconnect(); ss.muffle.connect(amb);                                     // wind, gale, rain, surf, thunder, distant calls
      for (const g of [ss.fireGain, ss.gloamGain]) if (g) { g.disconnect(); g.connect(amb); }   // fire crackle, the Gloam's hum
      // effects: audio.js's play* methods connect to this.master as they run; point them at the effects stage
      const proto = Object.getPrototypeOf(ss);
      for (const k of Object.getOwnPropertyNames(proto)) {
        if (!/^play[A-Z]/.test(k) || typeof ss[k] !== 'function') continue;
        const f = ss[k];
        ss[k] = function (...a) { const m = this.master; this.master = fx; try { return f.apply(this, a); } finally { this.master = m; } };
      }
      FE.audio = { wired: true, out, amb, fx };
      applyVolumes();
    } catch (err) { FE.errors++; FE.lastError = err; }
  }
  function applyVolumes() {
    const v = FE.settings.vol, A = FE.audio;
    if (A.out && soundscape && soundscape.ctx) {
      const t = soundscape.ctx.currentTime;
      A.out.gain.setTargetAtTime(v.master, t, 0.05);
      A.amb.gain.setTargetAtTime(v.ambience, t, 0.05);
      A.fx.gain.setTargetAtTime(v.effects, t, 0.05);
    }
    callMusic('setVolume', v.master * v.music);
    emit('talveno:settings', FE.settings);
  }

  // ---------- the DOM ----------
  const H_ = installHud({ $, U, N, E, H, pos, dig, cant, castFeel, worldMap });
  let root = null, screen = null, hold = null, kit = null, introEl = null, fadeEl = null;
  function buildDom() {
    if (!doc || !doc.body) return;
    root = $('feRoot') || doc.createElement('div');
    root.id = 'feRoot';
    if (!root.parentNode) doc.body.appendChild(root);
    screen = doc.createElement('div'); screen.id = 'feScreen'; root.appendChild(screen);
    hold = doc.createElement('div'); hold.id = 'feHold'; hold.style.display = 'none'; doc.body.appendChild(hold);
    introEl = doc.createElement('div'); introEl.id = 'feIntro';
    introEl.innerHTML = '<div class="feBand top"></div><div class="feBand bottom"></div><div class="feLine" id="feIntroLine"></div><div class="feSkip" id="feIntroSkip"></div>';
    doc.body.appendChild(introEl);
    fadeEl = doc.createElement('div'); fadeEl.id = 'feFade'; doc.body.appendChild(fadeEl);
    // the Field kit: the old top-left buttons, moved as they are (main.js's handlers stay on them)
    kit = doc.createElement('div'); kit.id = 'feKit';
    const panel = $('panel');
    if (panel && panel.querySelectorAll) {
      const rows = panel.querySelectorAll('.row');
      const kitRows = doc.createElement('div'); kitRows.className = 'feKitRows';
      const worldRows = doc.createElement('div'); worldRows.className = 'feKitRows';
      for (const r of Array.from(rows || [])) ((r.classList && (r.classList.contains('seedRow') || r.classList.contains('timeRow'))) ? worldRows : kitRows).appendChild(r);
      const help = panel.querySelector('.help');
      kit.innerHTML = '';
      const h1 = doc.createElement('h3'); h1.textContent = txt().fieldKit; kit.appendChild(h1); kit.appendChild(kitRows);
      const h2 = doc.createElement('h3'); h2.textContent = txt().world; kit.appendChild(h2); kit.appendChild(worldRows);
      if (help) {
        help.classList.add('feHelp');
        if (typeof help.innerHTML === 'string') help.innerHTML = help.innerHTML.replace('Esc frees mouse', 'Esc lets a readied Verse go, then frees the mouse in a drawer, then closes it, then pauses');
        kit.appendChild(help);
      }
    }
    hold.appendChild(kit);
    screen.addEventListener('click', onClick);
    screen.addEventListener('input', onInput);
    screen.addEventListener('change', onInput);
    screen.addEventListener('mousedown', (e) => e.stopPropagation());
    introEl.addEventListener('click', () => { if (M.state === 'intro') skipIntro(); });
    const boot = $('feBoot');
    if (boot && boot.parentNode && boot.parentNode.removeChild) boot.parentNode.removeChild(boot);
  }

  // ---------- the screens ----------
  const btn = (act, label, extra = '') => `<button class="feBtn" data-act="${act}" ${extra}>${esc(label)}</button>`;
  function renderScreen() {
    if (!screen) return;
    if (kit && kit.parentNode !== hold) hold.appendChild(kit);
    const s = M.state, t = txt();
    let h = '';
    if (s === 'title') {
      const ready = terrain.ready, save = ctx().hasSave;
      const dis = ready ? '' : 'disabled';
      h = `<div class="feTitle"><div class="feBrand"><div class="feName">${esc(t.title)}</div><div class="feRuleGold"></div><div class="feTag">${esc(t.tagline)}</div></div>
        <nav class="feMain">${save ? btn('continue', t.continue, dis) : ''}${btn('new', t.newGame, dis)}${btn('settings', t.settings)}${btn('credits', t.credits)}</nav>
        <div class="feLoad" id="feLoad">${ready ? '' : esc(t.loading)}</div>
        <div class="feFoot">Ithrax · the Watched side</div></div>`;
    } else if (s === 'newgame') {
      h = `<div class="fePanel feNarrow"><h2>${esc(t.chooseMode)}</h2><div class="feRuleGold"></div>
        <button class="feCard" data-act="survival"><b>${esc(t.survival)}</b><span>${esc(t.survivalLine)}</span></button>
        <button class="feCard" data-act="creative"><b>${esc(t.creative)}</b><span>${esc(t.creativeLine)}</span></button>
        <div class="feRow">${btn('back', t.back)}</div></div>`;
    } else if (s === 'confirm') {
      h = `<div class="fePanel feNarrow"><h2>${esc(t.confirmTitle)}</h2><div class="feRuleGold"></div><p>${esc(t.confirmLine)}</p>
        <div class="feRow">${btn('restart', t.restart, 'data-tone="founder"')}${btn('keep', t.keep)}${btn('back', t.back)}</div></div>`;
    } else if (s === 'calling' || s === 'restarting') {
      h = `<div class="feWaiting" id="feWaiting">${esc(t.callingWait)}</div>`;
    } else if (s === 'pause') {
      h = `<div class="fePanel fePause"><div class="fePauseMain"><h2>${esc(t.paused)}</h2><div class="feRuleGold"></div>
        <nav class="feMain feSmall">${btn('resume', t.resume)}${typeof window !== 'undefined' && window.__quests && window.__quests.openJournal ? btn('journal', window.__quests.journalLabel()) : ''}${btn('settings', t.settings)}${btn('quit', t.saveQuit)}</nav></div>
        <div class="fePauseKit" id="fePauseKit"></div></div>`;
    } else if (s === 'settings') {
      h = settingsHtml();
    } else if (s === 'credits') {
      h = `<div class="fePanel feWide feCredits"><h2>${esc(t.credits)}</h2><div class="feRuleGold"></div><div class="feScroll">${creditsHtml()}</div><div class="feRow">${btn('back', t.back)}</div></div>`;
    }
    screen.innerHTML = h;
    screen.className = s;
    if (s === 'pause') { const k = $('fePauseKit'); if (k && kit) k.appendChild(kit); }
    syncBody();
  }
  let creditsCache = '';
  function creditsHtml() {
    if (creditsCache) return creditsCache;
    const out = [];
    let inList = false;
    for (const b of parseCredits(creditsMd)) {
      const li = b.t === 'li' || b.t === 'row';
      if (li && !inList) { out.push('<ul>'); inList = true; }
      if (!li && inList) { out.push('</ul>'); inList = false; }
      if (b.t === 'h1') continue;
      if (b.t === 'h2') out.push(`<h3>${esc(b.text)}</h3>`);
      else if (b.t === 'h3') out.push(`<h4>${esc(b.text)}</h4>`);
      else if (b.t === 'head') out.push(`<div class="feTHead">${esc(b.text)}</div>`);
      else if (li) out.push(`<li>${esc(b.text)}</li>`);
      else out.push(`<p>${esc(b.text)}</p>`);
    }
    if (inList) out.push('</ul>');
    out.push('<h3>This game</h3><p>Talveno: design, world, code and words made for this project. Interface type: the system\'s own fonts (Palatino Linotype or Georgia for titles, Segoe UI or the system sans for text); no font files are bundled.</p>');
    return (creditsCache = out.join(''));
  }
  function settingsHtml() {
    const s = FE.settings, t = txt();
    const seg = (key, opts, cur) => `<div class="feSeg">${Object.entries(opts).map(([k, v]) => `<button class="feBtn${k === cur ? ' on' : ''}" data-set="${key}" data-val="${k}">${esc(v.label || v)}</button>`).join('')}</div>`;
    const slider = (key, label, val, [a, b, st], fmt) => `<label class="feSlider"><span>${esc(label)}</span><input type="range" min="${a}" max="${b}" step="${st}" value="${val}" data-set="${key}"><output id="feOut_${key.replace('.', '_')}">${esc(fmt(val))}</output></label>`;
    const pct = (v) => `${Math.round(v * 100)} %`;
    const check = (key, label, on) => `<label class="feCheck"><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    return `<div class="fePanel feWide feSettings"><h2>${esc(t.settings)}</h2><div class="feRuleGold"></div><div class="feScroll">
      <h3>Graphics</h3>
      <div class="feField"><span>Quality</span>${seg('quality', QUALITY, s.quality)}</div>
      <p class="feNote">Low and Medium render fewer pixels, use a smaller shadow map and fewer lantern and fire lights. High is the engine's full setting.</p>
      ${slider('fov', 'Field of view (vertical)', s.fov, RANGES.fov, (v) => `${Math.round(v)}°`)}
      <h3>Controls</h3>
      ${slider('sens', 'Mouse sensitivity', s.sens, RANGES.sens, (v) => `×${(+v).toFixed(2)}`)}
      ${check('invertY', 'Invert vertical look', s.invertY)}
      <h3>Sound</h3>
      ${slider('vol.master', 'Master', s.vol.master, RANGES.vol, pct)}
      ${slider('vol.music', 'Music', s.vol.music, RANGES.vol, pct)}
      ${slider('vol.effects', 'Effects', s.vol.effects, RANGES.vol, pct)}
      ${slider('vol.ambience', 'Ambience', s.vol.ambience, RANGES.vol, pct)}
      <p class="feNote">U still mutes everything.${music() ? '' : ' (The music is not in this build yet.)'}</p>
      <h3>Interface</h3>
      ${slider('textScale', 'Text size', s.textScale, RANGES.textScale, pct)}
      <div class="feField"><span>Language of the story text</span>${seg('lang', LANGS, s.lang)}</div>
      <div class="feChecks">${Object.entries(HUD_PARTS).map(([k, label]) => check('hud.' + k, label, s.hud[k])).join('')}</div>
      <p class="feNote">H hides the whole interface; F3 shows the details and timings.</p>
      </div><div class="feRow">${btn('back', t.back)}</div></div>`;
  }
  function onInput(e) {
    const el = e.target;
    const key = el && el.dataset && el.dataset.set;
    if (!key || el.tagName === 'BUTTON') return;
    let v;
    if (el.type === 'checkbox') v = !!el.checked;
    else {
      const r = key === 'fov' ? RANGES.fov : key === 'sens' ? RANGES.sens : key === 'textScale' ? RANGES.textScale : RANGES.vol;
      v = stepValue(+el.value, r);
    }
    changeSetting((s) => {
      const [a, b] = key.split('.');
      if (b) s[a][b] = v; else s[a] = v;
    });
    const out = $('feOut_' + key.replace('.', '_'));
    if (out && typeof v === 'number') out.textContent = key === 'fov' ? `${Math.round(v)}°` : key === 'sens' ? `×${v.toFixed(2)}` : `${Math.round(v * 100)} %`;
  }
  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    e.stopPropagation();
    if (M.state === 'pause' && kit && kit.contains && kit.contains(b)) {   // a Field kit button: main.js's own handler has run; back to the game
      if (b.id === 'go' || b.id === 'detailsBtn') return;                  // a new world reloads; Info stays a toggle
      setTimeout(() => {
        if (M.state !== 'pause') return;
        const panelUp = drawersOpen() || othersTakeEscape() || (worldMap && worldMap.open);
        M.send('resume'); enter();
        if (!panelUp) relock();
      }, 0);
      return;
    }
    if (b.dataset.set) {   // a choice in the settings
      const key = b.dataset.set, val = b.dataset.val;
      changeSetting((s) => { s[key] = val; });
      renderScreen();
      return;
    }
    if (b.disabled) return;
    act(b.dataset.act);
  }

  // ---------- moving between screens ----------
  function act(a) {
    const s = M.state;
    if (s === 'newgame' && a === 'survival') { M.send('survival', ctx()); return enter(); }
    if (s === 'confirm' && a === 'restart') {
      M.send('restart');
      try { if (session) session.setItem(PENDING_KEY, JSON.stringify({ wipe: terrain.fp, mode: 'survival', t: Date.now() })); } catch { /* no session storage: nothing wiped */ }
      enter();
      setTimeout(() => { try { location.reload(); } catch { /* node */ } }, 60);
      return;
    }
    if (s === 'pause' && a === 'journal') { if (typeof window !== 'undefined' && window.__quests && window.__quests.openJournal) window.__quests.openJournal(); return; }   // QUESTS hook: the journal over the pause menu
    if (s === 'pause' && a === 'quit') saveAll();
    if (s === 'pause' && a === 'resume') { M.send('resume'); enter(); relock(); return; }
    if (M.send(a, ctx())) enter();
  }
  FE.act = act;
  // on entering a state
  function enter() {
    const s = M.state;
    if (s === 'title') { scene('title'); FE.t = 0; }
    if (s === 'calling') { FE.callT = 0; FE.modeSet = false; }
    if (s === 'intro') startIntroWhenReady();
    if (s === 'pause') scene('pause');
    if (s === 'play') { markSave(); scene('explore'); }
    if (s !== 'play' && doc && doc.pointerLockElement && doc.exitPointerLock) { FE.ignoreUnlock = performance.now() + 500; doc.exitPointerLock(); }
    if (M.inMenu() && keys) for (const k of Object.keys(keys)) keys[k] = false;   // nothing keeps walking behind a menu
    renderScreen();
  }
  function relock() {
    const c = renderer && renderer.domElement;
    if (!c || !c.requestPointerLock) return;
    try { const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* the browser said not yet */ }
  }
  function syncBody() {
    if (!doc || !doc.body || !doc.body.classList) return;
    const cl = doc.body.classList;
    cl.toggle('fe-menu', M.inMenu());
    cl.toggle('fe-scripted', SCRIPT_STATES.has(M.state) || (M.from === 'title' && (M.state === 'settings' || M.state === 'credits')));
    cl.toggle('fe-frozen', M.frozen());
    cl.toggle('fe-intro', M.state === 'intro');
  }
  function markSave() {
    try { if (storage) storage.setItem(SAVE_MARK_KEY, JSON.stringify({ v: 1, seed: terrain.seed || null, fp: terrain.fp || null, mode: survival && survival.mode, t: Date.now() })); } catch { /* full */ }
  }
  // Save & quit: write everything that keeps a save now rather than on its own timer
  function saveAll() {
    const W = typeof window !== 'undefined' ? window : {};
    const tryIt = (f) => { try { f(); } catch { /* each module's own save is defensive too */ } };
    tryIt(() => body && body.run && body.run.save && body.run.save());
    tryIt(() => dig && dig.pack && dig.pack.save && dig.pack.save());
    tryIt(() => W.__items && W.__items.gear && W.__items.gear.save && W.__items.gear.save());
    tryIt(() => W.__progression && W.__progression.save && W.__progression.save());
    tryIt(() => cant && cant.save && cant.save());
    tryIt(() => W.__firstHour && W.__firstHour.save && W.__firstHour.save.save && W.__firstHour.save.save());
    markSave();
  }

  // ---------- the calling (Survival) ----------
  function callingFrame(dt) {
    if (!terrain.ready || !terrain.fp) return;
    if (!FE.modeSet) {
      FE.modeSet = true;
      if (survival && survival.mode !== 'survival' && survival.setMode) survival.setMode('survival');
    }
    FE.callT += dt;
    const C = typeof window !== 'undefined' ? window.__callings : null;
    const I = typeof window !== 'undefined' ? window.__items : null;
    if (C && C.saved) { M.send('chosen'); enter(); return; }
    const gearReady = !!(I && I.gear && I.gear.fp === terrain.fp && I.gear.mode === 'survival');
    const started = !!(body && body.run && body.run.started && body.run.fp === terrain.fp);
    if (C && !C.open && gearReady && started && C.show) C.show();      // callingsui.js's picker, at once (it would wait 1.5 s)
    // no picker after a while (no callings module, or this run already had one): go on
    if ((!C || (!C.open && FE.callT > 6)) && FE.callT > 1) { M.send('chosen'); enter(); }
  }

  // ---------- the intro ----------
  const groundAt = (dir) => terrain.groundHeight(dir[0], dir[1], dir[2]);
  const cam = { pos: [0, 0, 0], look: [0, 0, 1], seg: 0 };
  const tl = { line: -1, alpha: 0, black: 0, done: false };
  function startIntroWhenReady() {
    FE.intro = { t: -1, wait: 0, path: null, line: -2 };
    scene('intro');
    if (fadeEl) fadeEl.style.opacity = '1';
  }
  function introFrame(dt) {
    const I = FE.intro;
    if (!I) return;
    if (!I.path) {
      I.wait += dt;
      if (!terrain.ready) return;
      if (survival && M.mode === 'creative' && survival.mode !== 'creative' && survival.setMode) survival.setMode('creative');
      const F = typeof window !== 'undefined' ? window.__firstHour : null;
      const site = F && F.siteCentre;
      if (!site && I.wait < 8) return;                     // the waystation is placed a moment after the ground is ready
      const sp = site ? [site.x, site.y, site.z] : [pos.x, pos.y, pos.z];
      I.site = sp;
      I.path = buildIntroPath(sp);
      I.t = 0;
      if (d.setWalking) d.setWalking(false);
      const ln = $('feIntroSkip'); if (ln) ln.textContent = txt().skip;
    }
    I.t += dt;
    sampleIntroCamera(I.path, I.t, groundAt, cam);
    pos.set(cam.pos[0], cam.pos[1], cam.pos[2]);
    sampleIntroText(I.t, tl);
    if (fadeEl) fadeEl.style.opacity = tl.black.toFixed(3);
    const el = $('feIntroLine');
    if (el) {
      if (tl.line !== I.line) { I.line = tl.line; el.textContent = tl.line >= 0 ? introLines(FE.settings.lang)[tl.line] : ''; }
      el.style.opacity = tl.alpha.toFixed(3);
    }
    if (tl.done) endIntro();
  }
  function skipIntro() {
    if (!FE.intro || !FE.intro.path) { // still waiting for the ground: skip as soon as it is there
      if (FE.intro) FE.intro.skip = true;
      return;
    }
    FE.intro.t = INTRO_S;
    endIntro();
  }
  function endIntro() {
    const I = FE.intro;
    if (!I || I.ended) return;
    I.ended = true;
    if (I.path) {
      sampleIntroCamera(I.path, INTRO_S, groundAt, cam);
      pos.set(cam.pos[0], cam.pos[1], cam.pos[2]);
      if (d.setWalking) d.setWalking(true);
      // face the waystation (the local north and east where the intro ends)
      const p = cam.pos, l = Math.hypot(p[0], p[1], p[2]) || 1, u = [p[0] / l, p[1] / l, p[2] / l];
      const n = [-u[0] * u[1], 1 - u[1] * u[1], -u[2] * u[1]], nl = Math.hypot(n[0], n[1], n[2]) || 1;
      n[0] /= nl; n[1] /= nl; n[2] /= nl;
      const e = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];   // N x U, as main.js
      const o = bearingToPoint(n, e, cam.pos, I.site);
      if (d.setView) d.setView(o.b, -0.1);
    }
    const el = $('feIntroLine'); if (el) { el.textContent = ''; el.style.opacity = '0'; }
    FE.fadeIn = 1.2;
    if (fadeEl) fadeEl.style.opacity = '1';
    FE.intro = null;
    M.send('done'); enter();
  }

  // ---------- keys and the mouse ----------
  const isOpen = (id) => { const e = $(id); return !!(e && e.classList && e.classList.contains('open')); };
  const drawersOpen = () => isOpen('invDrawer') || isOpen('builder') || isOpen('weatherDrawer');
  function closeDrawers() {
    if (isOpen('invDrawer') && d.toggleInv) d.toggleInv(false);
    if (isOpen('builder') && d.toggleBuild) d.toggleBuild(false);
    if (isOpen('weatherDrawer') && d.toggleWeather) d.toggleWeather(false);
  }
  const othersTakeEscape = () => (worldMap && worldMap.open) || isOpen('cantModal') || (castFeel && castFeel.state === 'ready')
    || !!(typeof window !== 'undefined' && window.__callings && window.__callings.open)
    || !!(typeof window !== 'undefined' && window.__quests && window.__quests.modalOpen && window.__quests.modalOpen());   // QUESTS hook: a conversation or the journal
  const escState = (via) => ({
    state: M.state, via, locked: !!(doc && doc.pointerLockElement), mapOpen: !!(worldMap && worldMap.open),
    othersTake: othersTakeEscape(), drawers: drawersOpen(), castRecent: performance.now() - FE.castReadyAt < 400,
  });
  function onKey(e) {
    if (M.state === 'boot') return;
    const stop = () => { if (e.stopImmediatePropagation) e.stopImmediatePropagation(); };
    if (e.code === 'Escape' && typeof window !== 'undefined' && window.__quests && window.__quests.takeEscape && window.__quests.takeEscape()) { stop(); return; }   // QUESTS hook: Escape closes the conversation or the journal first
    if (M.inMenu()) {
      if (e.code === 'Escape') {
        const a = escapeAction(escState('key'));
        if (a === 'skip') skipIntro(); else if (a === 'resume') act('resume'); else if (a === 'back') act('back');
        stop();
        return;
      }
      const tag = doc && doc.activeElement && doc.activeElement.tagName;
      if (tag !== 'INPUT') stop();                         // the game gets no keys behind a menu (a text box keeps its own)
      return;
    }
    if (e.code !== 'Escape') return;
    const a = escapeAction(escState('key'));
    if (a === 'close') { stop(); closeDrawers(); }
    else if (a === 'pause') { stop(); act('pause'); }
  }
  function onUnlock() {
    if (!doc || doc.pointerLockElement) return;
    if (M.state !== 'play' || performance.now() < FE.ignoreUnlock) return;
    // The browser took Escape to free the mouse (or the window lost focus). A
    // module that frees the mouse itself (grimoire, weather, world map, the
    // calling picker) has its panel open: leave it. A readied Verse is let go.
    // An open drawer (pack, builder) keeps the cursor, to click in it; the next
    // Escape closes it (onKey).
    const a = escapeAction(escState('unlock'));
    if (a === 'cursor') { if (castFeel && castFeel.state === 'ready' && castFeel.cancel) castFeel.cancel(true); }
    else if (a === 'pause') act('pause');
  }
  if (typeof addEventListener === 'function') {
    addEventListener('keydown', onKey, true);
    addEventListener('resize', () => { FE.wantDraw = true; });
  }
  if (doc && doc.addEventListener) doc.addEventListener('pointerlockchange', onUnlock);

  // ---------- the frame hooks (main.js) ----------
  // The first line of main.js's frame: is the world frozen (pause)?
  FE.frozen = () => M.frozen();
  FE.redraw = () => { const w = FE.wantDraw; FE.wantDraw = false; return w; };
  // At the start of main.js's frame, before it works out the local frame from
  // pos: the intro moves the player, the calling waits, the title updates.
  FE.preFrame = (dt) => {
    const t0 = performance.now();
    try {
      if (!FE.audio.wired && soundscape && soundscape.ready) wireAudio();
      const s = M.state;
      FE.t += dt;
      if (s === 'intro') {
        introFrame(dt);
        if (FE.intro && FE.intro.skip && FE.intro.path) skipIntro();
      } else if (s === 'calling') callingFrame(dt);
      else if (s === 'title') {
        if (terrain.ready !== FE.lastReady) { FE.lastReady = terrain.ready; renderScreen(); }
        if (!terrain.ready) {
          FE.loadT = (FE.loadT || 0) - dt;
          if (FE.loadT <= 0) { FE.loadT = 0.5; const l = $('feLoad'); if (l) l.textContent = `${txt().loading} · ${String(terrain.progress || '').replace(/<[^>]*>/g, '').replace(/^Shaping the planet:\s*/, '')}`; }
        }
      }
      if (FE.fadeIn > 0) {
        FE.fadeIn -= dt;
        if (fadeEl) fadeEl.style.opacity = Math.max(0, FE.fadeIn / 1.2).toFixed(3);
      }
    } catch (err) { FE.errors++; FE.lastError = err; }
    FE.perfMs += (performance.now() - t0 - FE.perfMs) * 0.05;
  };
  // After main.js has placed the camera: the scripted shots turn it, then the HUD.
  const uA = [0, 0, 0], lk = [0, 0, 1];
  FE.cameraFrame = (dt) => {
    const t0 = performance.now();
    FE.wantDraw = false;              // main.js is drawing this frame anyway
    if (castFeel && castFeel.state === 'ready') FE.castReadyAt = t0;
    try {
      if (M.state === 'intro') {
        if (FE.intro && FE.intro.path) camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
      } else if (M.scripted()) {
        uA[0] = U.x; uA[1] = U.y; uA[2] = U.z;
        titleLook(uA, FE.t, lk);
        camera.lookAt(lk[0], lk[1], lk[2]);
      }
      if (H_.frame) H_.frame(dt, !M.inMenu() || M.frozen());
    } catch (err) { FE.errors++; FE.lastError = err; }
    FE.perfMs += (performance.now() - t0) * 0.05;
  };

  // ---------- while a menu covers the game ----------
  // The body's needs wait (body.update sees walking = false: the same as
  // flying, so no hunger, cold or fall damage) and nothing can hurt you.
  if (body && body.update && !body.__frontEnd) {
    body.__frontEnd = true;
    const up0 = body.update;
    body.update = (io) => { if (io && M.inMenu()) io.walking = false; return up0(io); };
    if (body.hurt) { const hurt0 = body.hurt; body.hurt = (...a) => (M.inMenu() ? 0 : hurt0(...a)); }
  }

  // ---------- start ----------
  buildDom();
  applySettings();
  if (pending && pending.mode) { M.send('newgame', { mode: pending.mode }); }
  else M.send('start', ctx());
  enter();
  if (M.state === 'play' && fadeEl) fadeEl.style.opacity = '0';

  FE.perf = () => ({ ms: +FE.perfMs.toFixed(4), hudMs: +(H_.perfMs || 0).toFixed(4), state: M.state, errors: FE.errors + (H_.errors || 0) });
  FE.applySettings = applySettings;
  FE.skipIntro = skipIntro;
  if (typeof window !== 'undefined') window.__frontEnd = FE;
  return FE;
}
