// FRONT END: the in-game HUD around the existing pieces (browser side).
//
//   - the compass bar at the top (compass.js): N/E/S/W, the Eye (Ithrax, +X),
//     the waystation (firsthour.js) and the world map's pins (worldmap.js),
//     redrawn at most 15 times a second and only when something moved;
//   - the held panel at the bottom right, above the minimap: what is in the
//     hand (dig.tool: tool or weapon) and the active Verse (cant.js), lit when
//     a Verse is readied (cantcast.js);
//   - the message stack at the top right: the body's and the Cant's toasts
//     (#bodyToast, #cantToast) are mirrored here as cards that stack and fade,
//     by watching those elements (MutationObserver), so the modules that write
//     them need no change; the originals stay in the page, hidden;
//   - the body meters stay body.js's own (#bodyHud, bottom left, restyled in
//     world.html's FRONT END block as thin bars);
//   - the Heard meter (heard.js) gets its own Gloam-violet bar under them, in
//     both modes, with a tick at each stage (A Murmur, The Hum, Heard, The Eye
//     Turns) and the stage's name; it pulses when the stage rises.
// Everything here is DOM written a few times a second at most; per frame it is
// a counter check (measured with perf.lap(PS.hud) in main.js's F3 panel).

import { CompassBar, bearingOfDir, bearingToPoint, latLonDir } from './compass.js';
import { heldLabel, heardFill, HEARD_MARKS } from './hudmath.js';
import { heardMeter } from '../heard.js';
import { choirStage } from '../cant.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GIANT = [1, 0, 0];
const TOAST_S = 4.6, TOAST_MAX = 4;

export function installHud(d) {
  const { $, U, N, E, H, pos, dig, cant, castFeel, worldMap } = d;
  const doc = typeof document !== 'undefined' ? document : null;
  const H_ = { perfMs: 0, errors: 0 };
  if (!doc || !doc.body) return H_;

  // ---------- the DOM ----------
  const mk = (tag, id, cls, parent = doc.body) => { const e = doc.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; parent.appendChild(e); return e; };
  const compassWrap = $('feCompass') || mk('div', 'feCompass', 'feHudPart');
  const cv = compassWrap.querySelector && compassWrap.querySelector('canvas') || mk('canvas', null, null, compassWrap);
  const bar = new CompassBar(cv);
  const held = $('feHeld') || mk('div', 'feHeld', 'feHudPart');
  held.innerHTML = '<div class="feHeldRow"><span class="feKey">Hand</span><span id="feHeldName">Bare hands</span></div><div class="feHeldRow feVerse"><span class="feKey">Verse</span><span id="feVerseName"></span></div>';
  const toasts = $('feToasts') || mk('div', 'feToasts', 'feHudPart');
  const heard = $('feHeard') || mk('div', 'feHeard', 'feHudPart');
  heard.innerHTML = `<div class="feHeardHead"><span class="feKey">The Choir</span><span id="feHeardStage">Unheard</span></div><div class="feHeardBar"><div class="feHeardFill" id="feHeardFill"></div>${HEARD_MARKS.map((f) => `<i style="left:${(f * 100).toFixed(1)}%"></i>`).join('')}</div>`;

  // ---------- the compass ----------
  const n = [0, 0, 0], e = [0, 0, 0], h = [0, 0, 0], p = [0, 0, 0], q = [0, 0, 0], bt = { b: 0, dist: 0 };
  const markers = [];
  const pool = [];
  const mark = (i) => pool[i] || (pool[i] = { b: 0, kind: 'pin', label: '', dist: 0, dim: false });
  function drawCompass() {
    const w = Math.max(240, Math.min(640, (typeof innerWidth === 'number' ? innerWidth : 1280) * 0.46));
    bar.resize(w, 40, Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1));
    n[0] = N.x; n[1] = N.y; n[2] = N.z; e[0] = E.x; e[1] = E.y; e[2] = E.z; h[0] = H.x; h[1] = H.y; h[2] = H.z;
    const heading = bearingOfDir(n, e, h);
    markers.length = 0;
    let k = 0;
    // the Eye: always there on the Watched side; dim below the horizon
    const up = GIANT[0] * U.x + GIANT[1] * U.y + GIANT[2] * U.z;
    { const m = mark(k++); m.b = bearingOfDir(n, e, GIANT); m.kind = 'eye'; m.label = up > 0 ? 'the Eye' : ''; m.dist = 0; m.dim = up <= 0; markers.push(m); }
    p[0] = pos.x; p[1] = pos.y; p[2] = pos.z;
    const F = typeof window !== 'undefined' ? window.__firstHour : null;
    const site = F && (F.respawn || F.siteCentre);
    if (site) {
      q[0] = site.x; q[1] = site.y; q[2] = site.z;
      bearingToPoint(n, e, p, q, bt);
      if (bt.dist > 12) { const m = mark(k++); m.b = bt.b; m.kind = 'way'; m.label = 'Waystation'; m.dist = bt.dist; m.dim = false; markers.push(m); }
    }
    // DUNGEONS hook (see dungeons.js compassMarks): the way out while in a dungeon; found dungeons near you
    const DG = typeof window !== 'undefined' ? window.__dungeons : null;
    const dgm = DG && DG.compassMarks ? DG.compassMarks(pos) : null;
    if (dgm) for (let i = 0; i < dgm.length; i++) {
      q[0] = dgm[i].x; q[1] = dgm[i].y; q[2] = dgm[i].z;
      bearingToPoint(n, e, p, q, bt);
      const m = mark(k++); m.b = bt.b; m.kind = dgm[i].kind; m.label = dgm[i].label; m.dist = bt.dist; m.dim = false; markers.push(m);
    }
    // end DUNGEONS hook
    const pins = worldMap && worldMap.pins ? worldMap.pins : [];
    const r = Math.hypot(p[0], p[1], p[2]);
    for (let i = 0; i < pins.length && i < 8; i++) {
      latLonDir(pins[i].lat, pins[i].lon, q);
      q[0] *= r; q[1] *= r; q[2] *= r;
      bearingToPoint(n, e, p, q, bt);
      const m = mark(k++); m.b = bt.b; m.kind = 'pin'; m.label = pins[i].name || ''; m.dist = bt.dist; m.dim = false; markers.push(m);
    }
    // ATLAS hook (see atlas.js compassMarks): the known places near you (settlements, waystations, landmarks in sight)
    const AM = typeof window !== 'undefined' && window.__atlas && window.__atlas.compassMarks ? window.__atlas.compassMarks() : null;
    if (AM) for (let i = 0; i < AM.length && i < 4; i++) {
      q[0] = AM[i].x; q[1] = AM[i].y; q[2] = AM[i].z;
      bearingToPoint(n, e, p, q, bt);
      const m = mark(k++); m.b = bt.b; m.kind = 'place'; m.label = AM[i].label || ''; m.dist = bt.dist; m.dim = false; markers.push(m);
    }
    // end ATLAS hook
    // QUESTS hook (see quests.js): the places the followed task (and the others) point at
    const QM = typeof window !== 'undefined' && window.__quests && window.__quests.compassMarks ? window.__quests.compassMarks() : null;
    if (QM) for (let i = 0; i < QM.length && i < 4; i++) {
      q[0] = QM[i].x; q[1] = QM[i].y; q[2] = QM[i].z;
      bearingToPoint(n, e, p, q, bt);
      const m = mark(k++); m.b = bt.b; m.kind = 'quest'; m.label = QM[i].label || ''; m.dist = bt.dist; m.dim = !QM[i].tracked; markers.push(m);
    }
    bar.draw(heading, markers);
  }

  // ---------- the held panel ----------
  let heldKey = '';
  function drawHeld() {
    const t = dig && dig.tool;
    const name = heldLabel(t, '');
    const v = cant && cant.getActiveVerse ? cant.getActiveVerse() : null;
    const vName = v ? (v.name || 'Unnamed Verse') : '';
    const ready = !!(castFeel && castFeel.state === 'ready');
    const key = `${name}|${vName}|${ready}`;
    if (key === heldKey) return;
    heldKey = key;
    const a = $('feHeldName'), b = $('feVerseName');
    if (a) a.textContent = name;
    if (b) b.textContent = ready ? `${vName} · readied` : vName;
    held.classList.toggle('ready', ready);
  }

  // ---------- the Heard bar ----------
  let heardKey = '', heardTier = -1, pulseT = 0;
  function drawHeard() {
    const total = heardMeter.total;
    const f = heardFill(total), st = choirStage(total);
    const key = `${(f * 200) | 0}|${st.tier}`;
    if (key === heardKey) return;
    heardKey = key;
    const fill = $('feHeardFill'), lab = $('feHeardStage');
    if (fill) fill.style.width = `${(f * 100).toFixed(1)}%`;
    if (lab) lab.textContent = st.label;
    heard.dataset.tier = String(st.tier);
    if (heardTier >= 0 && st.tier > heardTier) { heard.classList.add('pulse'); pulseT = 2.4; }
    heardTier = st.tier;
  }

  // ---------- the message stack ----------
  const cards = [];   // { el, t }
  function push(text, kind) {
    if (!text) return;
    const last = cards[cards.length - 1];
    if (last && last.text === text && last.t > TOAST_S - 1.2) { last.t = TOAST_S; return; }   // the same message again: keep it up
    const el = doc.createElement('div');
    el.className = `feToast ${kind}`;
    el.textContent = text;
    toasts.appendChild(el);
    cards.push({ el, t: TOAST_S, text });
    while (cards.length > TOAST_MAX) { const c = cards.shift(); if (c.el.remove) c.el.remove(); }
  }
  function watch(id, kind) {
    const src = $(id);
    if (!src || typeof MutationObserver === 'undefined') return;
    let lastText = '';
    const check = () => {
      const open = src.classList && src.classList.contains('open');
      const txt = (src.textContent || '').trim();
      if (open && txt && txt !== lastText) push(txt, kind);
      lastText = open ? txt : '';
    };
    new MutationObserver(check).observe(src, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
  }
  watch('bodyToast', 'body');
  watch('cantToast', 'cant');
  // the dig line's messages (the mode, tools: digging2.js toast) show here too when the dig bar is closed
  (() => {
    const src = $('digToast');
    if (!src || typeof MutationObserver === 'undefined') return;
    let lastText = (src.textContent || '').trim();
    new MutationObserver(() => {
      const t = (src.textContent || '').trim();
      if (t === lastText) return;
      lastText = t;
      const bar = $('digbar');
      if (t && !(bar && bar.classList && bar.classList.contains('open'))) push(t, 'body');
    }).observe(src, { childList: true, characterData: true, subtree: true });
  })();
  H_.push = push;

  // ---------- the frame ----------
  let tC = 0, tH = 0;
  H_.frame = (dt, visible) => {
    const t0 = performance.now();
    try {
      for (let i = cards.length - 1; i >= 0; i--) {
        const c = cards[i];
        c.t -= dt;
        if (c.t < 0.6 && !c.fading) { c.fading = true; c.el.classList.add('fade'); }
        if (c.t <= 0) { if (c.el.remove) c.el.remove(); cards.splice(i, 1); }
      }
      if (pulseT > 0) { pulseT -= dt; if (pulseT <= 0) heard.classList.remove('pulse'); }
      if (!visible) return;
      tC -= dt; tH -= dt;
      if (tC <= 0) { tC = 1 / 15; drawCompass(); }
      if (tH <= 0) { tH = 0.25; drawHeld(); drawHeard(); }
    } catch (err) { H_.errors++; H_.lastError = err; }
    H_.perfMs += (performance.now() - t0 - H_.perfMs) * 0.05;
  };
  if (typeof window !== 'undefined') window.__feHud = H_;
  return H_;
}
