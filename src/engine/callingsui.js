// CALLINGS (browser side of callings.js): the picker shown once when a Survival
// run starts, the grant of the calling's weapon and ammunition, and the line in
// the Character section of the pack drawer (I). RPG.md "Callings" has the design.
//
// No new key. When a Survival run has started on a planet and no calling is
// saved for it (saves from before callings included), a small panel shows over
// the game after a moment: six buttons with the calling's name, its weapon and
// one line. Choosing puts the weapon in the main hand (key 1 takes it up), the
// arrows or sling stones in the pack, a few ranks in the weapon's skill, and
// saves the calling. The ✕ closes it and picks the Seal-sworn (Warden), so
// nobody walks off unarmed. It does not stop play: the first hour goes on behind
// it (click the game to look around, Esc to get the cursor back).
// Falls keep everything (falls never touch gear); a new Survival run forgets the
// calling and the picker shows again. Creative: no picker, no calling.
//
// Hooks (on the instances, as the other RPG modules do; main.js has one import
// and one install line): body.run.applyKit (a new Survival run forgets the
// calling), body.update (the check, 4 times a second, after the body's frame).
// The items store (window.__items) holds the weapon; the progression sheet
// (window.__progression) gets the skill ranks; progression.js asks
// window.__callings.line() for the Character section.

import { stats } from './stats.js';
import { skillContribs, SKILLS } from './progmath.js';
import { CALLINGS, CALLING_GAME, callingById, callingKit, kitText, grantCalling, loadCalling, saveCalling, clearCalling, needsPicker } from './callings.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHOW_AFTER_MS = 1500;      // let the Survival start's own toast show first
const EYE = 1.7;

export function installCallings(d) {
  const { survival, body, dig, terrain } = d;
  if (!dig || !dig.pack || !body || dig.__callings) return null;
  dig.__callings = true;
  const pack = dig.pack;
  const storage = typeof localStorage !== 'undefined' ? localStorage : null;
  const C = { saved: null, open: false, perfMs: 0, errors: 0, key: '' };
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const toast = (m) => { if (body.toast) body.toast(m); else if (dig.toast) dig.toast(m); };
  const items = () => (typeof window !== 'undefined' ? window.__items : null);
  const prog = () => (typeof window !== 'undefined' ? window.__progression : null);
  let fp = null, mode = 'creative', readyT = 0, slowT = 0, lastPos = null;

  // ---------- a new Survival run forgets the calling ----------
  const run = body.run;
  if (run && run.applyKit) {
    const ak0 = run.applyKit.bind(run);
    run.applyKit = (...args) => {
      const r = ak0(...args);
      try {
        if (r && r.gaveFood && run.fp) { clearCalling(storage, run.fp, 'survival'); C.key = ''; }
      } catch (e) { C.errors++; C.lastError = e; }
      return r;
    };
  }

  function loadIfNeeded() {
    const f = terrain && terrain.fp;
    if (!f || pack.fp !== f) return false;
    const m = isSurv() ? 'survival' : 'creative';
    const k = f + '|' + m;
    if (k === C.key) return true;
    C.key = k; fp = f; mode = m;
    C.saved = m === 'survival' ? loadCalling(storage, fp, mode) : null;
    readyT = 0;
    hide();
    return true;
  }

  // ---------- the frame ----------
  if (body.update) {
    const up0 = body.update;
    body.update = (io) => {
      up0(io);
      const t0 = performance.now();
      try { frame(io, t0); } catch (e) { C.errors++; C.lastError = e; }   // never break the frame (__callings.lastError)
      C.perfMs += (performance.now() - t0 - C.perfMs) * 0.05;
    };
  }
  function frame(io, now) {
    if (io && io.pos) lastPos = io.pos;
    if (now - slowT < 250) return;
    slowT = now;
    if (!loadIfNeeded()) return;
    const started = !!(run && run.fp === fp && run.started);
    if (!needsPicker(mode, started, C.saved) || !gearReady()) { readyT = 0; if (C.open) hide(); return; }
    if (!readyT) readyT = now;
    if (!C.open && now - readyT >= SHOW_AFTER_MS) show();
  }
  // the items store has loaded this planet's Survival gear
  function gearReady() { const I = items(); return !!(I && I.gear && I.gear.fp === fp && I.gear.mode === mode); }

  // ---------- choosing ----------
  function choose(id, closed = false) {
    if (!loadIfNeeded() || mode !== 'survival' || C.saved || !callingById(id) || !gearReady()) { hide(); return false; }
    const I = items(), c = callingById(id);
    const r = grantCalling(I.gear, pack, id);
    if (!r) return false;
    if (!r.added && lastPos) {                  // carrying too much gear: it lies at your feet (E takes it)
      const u = Math.hypot(lastPos.x, lastPos.y, lastPos.z) || 1;
      I.gear.drop(r.item, { x: lastPos.x - lastPos.x / u * EYE, y: lastPos.y - lastPos.y / u * EYE, z: lastPos.z - lastPos.z / u * EYE });
    }
    if (I.sync) I.sync();
    if (r.worn && I.wear) I.wear(r.item.uid);    // takes it up at once if you hold a weapon now
    if (I.gear.save) I.gear.save();
    if (pack.save) pack.save();
    giveRanks(c);
    C.saved = { id, granted: true, t: Date.now() };
    saveCalling(storage, fp, mode, C.saved);
    hide();
    if (dig.renderDrawer) dig.renderDrawer();
    const k = callingKit(id);
    toast(`${closed ? 'You keep your oath: ' : ''}${c.name}. ${r.added ? `${k.weaponName} in hand (key 1)` : `${k.weaponName} at your feet (E)`}${k.ammo ? `, ${k.ammo.n} ${k.ammo.word} in the pack` : ''}.`);
    return true;
  }
  // a few ranks in the weapon's skill, saved with the sheet at once
  function giveRanks(c) {
    const P = prog();
    if (!P || !P.sheet || !SKILLS[c.skill] || !(CALLING_GAME.SKILL_RANKS > 0)) return;
    const S = P.sheet;
    S.skills[c.skill] = Math.min(100, (+S.skills[c.skill] || 0) + CALLING_GAME.SKILL_RANKS);
    S.touch();
    stats.set('skills', skillContribs(S.skills, P.held || null));
    if (P.save) P.save();
  }

  // ---------- the picker ----------
  let el = null;
  function ensureEl() {
    if (el || typeof document === 'undefined' || !document.body) return el;
    el = document.createElement('div');
    el.id = 'callingPicker';
    el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,92vw);max-height:86vh;overflow:auto;z-index:40;padding:10px 12px;border:1px solid #6b5a2e;border-radius:8px;background:rgba(22,24,30,0.94);color:#d8dde6;font:12px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,0.5);display:none';
    el.addEventListener('click', onClick);
    el.addEventListener('mousedown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    return el;
  }
  function render() {
    const e = ensureEl();
    if (!e) return;
    let h = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b style="color:#e6c36a">What were you, before the river?</b><button data-act="close" title="Close: you keep the Warden's oath (Seal-sworn, a fire-hardened spear)" style="font-size:11px;padding:0 6px">✕</button></div>`;
    h += '<div style="font-size:10.5px;opacity:0.7;margin-bottom:6px">Your calling gives one weapon to start with. Everything else you earn. Chosen once for this world.</div>';
    for (const c of CALLINGS) {
      const k = callingKit(c.id);
      h += `<button data-act="pick" data-c="${c.id}" title="${esc(`${c.line}\nStarts with: ${kitText(c.id)}\n+${k.ranks} ${SKILLS[k.skill].name}`)}" style="display:block;width:100%;text-align:left;font-size:11px;padding:3px 6px;margin-bottom:3px;${c.id === 'choir' ? 'color:#cf9fff' : ''}"><b>${esc(c.name)}</b> <span style="opacity:0.7">· ${esc(kitText(c.id))}</span><br><span style="opacity:0.75">${esc(c.line)}</span></button>`;
    }
    e.innerHTML = h;
  }
  function show() {
    if (!ensureEl()) { C.open = true; return; }
    render();
    el.style.display = 'block';
    C.open = true;
    if (typeof document !== 'undefined' && document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();   // a cursor to choose with
  }
  function hide() { if (el) el.style.display = 'none'; C.open = false; }
  function onClick(e) {
    const t = e.target.closest && e.target.closest('[data-act]');
    if (!t) return;
    e.stopPropagation();
    if (t.dataset.act === 'pick') choose(t.dataset.c);
    else if (t.dataset.act === 'close') choose(CALLING_GAME.DEFAULT, true);
  }

  // ---------- the Character section (progression.js asks) ----------
  C.line = () => {
    if (!isSurv() || !C.saved) return '';
    const c = callingById(C.saved.id);
    return c ? `Calling: ${c.name} · began with ${kitText(c.id)}` : '';
  };
  C.title = () => { const c = C.saved && callingById(C.saved.id); return c ? c.line : ''; };

  // ---------- console and tests ----------
  C.choose = choose; C.show = show; C.hide = hide; C._frame = frame;
  C.perf = () => ({ ms: +C.perfMs.toFixed(4), open: C.open, calling: C.saved ? C.saved.id : null, errors: C.errors });
  if (typeof window !== 'undefined') window.__callings = C;
  return C;
}
