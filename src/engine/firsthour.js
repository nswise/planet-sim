// FIRST HOUR: the handmade starting valley. A small Warden waystation near the
// default Survival start (the river-bank spawn) that teaches the first hour of
// Survival in the world's own voice. FIRSTHOUR.md has the design; the pure parts
// (site choice, layout, objectives, the Wink watcher, saving) are in
// firsthourmath.js; every line of text is in firsthour.text.js.
//
// What it does:
//   - once per planet (seeded by the planet fingerprint, saved per planet) it
//     picks a dry, flat spot 40-120 m from the river-bank spawn and places the
//     waystation as authored objects in worldObjects: a ruined stone shelter
//     with a cold hearth, a Warden's cache, a ruin arch and a Founder Seal, and
//     three pages. They are never saved with the player's builds, cannot be
//     deleted, undone or cleared by the builder, and cost nothing;
//   - E (before the body's rest and forage): relight the hearth (0.5 kg of dry
//     wood in Survival; it becomes a fire pit and the first place you wake after
//     a fall), take the cache once (Survival), read the Founder Seal (teaches
//     SOFT through cant.discoverWord, source 'founder-seal'), read the pages;
//   - Survival only: a quiet "first hour" checklist that ticks itself from
//     events (the hearth lit, food eaten, the stone axe crafted, the seal read,
//     the next Wink spent under cover or a night slept by a fire), one short
//     toast each, saved per planet; it hides when done or when you click "hide";
//   - the first Wink: a toast telling you to get under a roof (no new threats:
//     the Heard meter and the horrors already answer the Wink).
//
// Hooks: it wraps survival.pickup (E), body.update (its own frame runs right
// after the body's, so main.js needs no extra frame line), body.state.eat,
// survival.crafter.produce, cant.onWordDiscovered (chained), and worldObjects'
// remove / undo / clearAll / exportScene on the instance. main.js: one import
// and one install line, marked "FIRST HOUR hook". No new key.

import * as THREE from 'three';
import { riverSpawn } from './riverribbons.js';
import { R } from './planet.js';
import { REST_SCALE } from './bodymath.js';
import { LEXICON } from './cant.js';
import {
  FirstHourSave, WinkWatch, chooseSite, hashStr, offsetDir, localToEN, eastNorth, bearingWord, findTarget,
  SITE_PARTS, SHELTER_SAMPLES, INTERACTABLES, RESPAWN_AT, CACHE_ITEMS, OBJECTIVE_IDS, partByKey,
  SEAL_WORD, SEAL_SOURCE, HEARTH_FUEL_KG, REST_NIGHT_H,
} from './firsthourmath.js';
import * as TXT from './firsthour.text.js';

const ID = (k) => 'fh:' + k;
const isAuthoredId = (id) => typeof id === 'string' && id.startsWith('fh:');
const SITE_NEAR_M = 160;        // E and prompts only look at the site within this distance

export function installFirstHour(d) {
  const { $, terrain, worldObjects: wo, survival, body, cant, dig, PREFABS } = d;
  const pack = dig.pack;
  const save = new FirstHourSave(d.storage);
  const wink = new WinkWatch();
  const F = {
    save, wink, fp: null, placed: false, parts: new Map(), items: [], target: null, perfMs: 0,
    respawn: null, siteCentre: null, noSite: 0,
  };
  const tmpW = [0, 0];
  const sample = (x, y, z) => { terrain.groundWater(x, y, z, tmpW); return [tmpW[0], tmpW[1]]; };
  const groundAt = (dir) => terrain.groundHeight(dir[0], dir[1], dir[2]);
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const status = (s) => { const e = $ && $('buildStatus'); if (e) e.textContent = s; };

  // ---------- the waystation is not the player's build ----------
  let allow = false;
  const removeS = wo.remove.bind(wo), undoS = wo.undo.bind(wo), clearS = wo.clearAll.bind(wo), exportS = wo.exportScene.bind(wo);
  wo.remove = (id) => {
    if (isAuthoredId(id) && !allow) { status(TXT.NOT_YOURS); return false; }
    return removeS(id);
  };
  wo.undo = () => {
    const items = wo.items;
    if (!items.some((it) => !it.authored)) return false;
    if (items.length && items[items.length - 1].authored) {
      // keep the waystation at the front: undo takes the player's last piece
      const a = items.filter((it) => it.authored), b = items.filter((it) => !it.authored);
      items.length = 0; items.push(...a, ...b);
    }
    return undoS();
  };
  wo.clearAll = (persist = true) => {
    const r = clearS(persist);
    F.placed = false; F.parts.clear();
    if (save.site && wo.fp && wo.fp === save.fp) placeSite();
    return r;
  };
  wo.exportScene = () => {
    const o = exportS();
    if (o && Array.isArray(o.objects)) o.objects = o.objects.filter((r) => !isAuthoredId(r.id));
    return o;
  };

  // ---------- placing the site ----------
  const litPrefab = () => (PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit');
  function dropAuthored() {
    const items = wo.items;
    for (let i = items.length - 1; i >= 0; i--) if (items[i].authored) { if (wo.root) wo.root.remove(items[i].mesh); items.splice(i, 1); }
    F.parts.clear(); F.placed = false;
  }
  function placeOne(key, prefab, pos, yaw) {
    const inst = wo.place(prefab, pos, yaw, { save: false, id: ID(key) });
    if (inst) inst.authored = true;
    return inst;
  }
  function placeSite() {
    const s = save.site;
    if (!s || !terrain.ready) return false;
    dropAuthored();
    const dirOf = (x, z) => { const en = localToEN(x, z, s.yaw); return offsetDir(s.dir, en.east, en.north, R); };
    let base = Infinity;
    for (const [x, z] of SHELTER_SAMPLES) base = Math.min(base, groundAt(dirOf(x, z)));
    base -= 0.05;
    for (const p of SITE_PARTS) {
      const dir = dirOf(p.x, p.z);
      const ground = p.group === 'shelter' ? base : groundAt(dir) - (p.sink || 0);
      const pos = new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(R + ground + p.y);
      const prefab = p.key === 'hearth' ? (save.lit ? litPrefab() : 'warden_ash_ring') : p.prefab;
      const yaw = s.yaw + (p.yaw || 0);
      const inst = placeOne(p.key, prefab, pos, yaw);
      F.parts.set(p.key, { inst, ground, dir, pos, yaw, part: p });
    }
    // the pages, pinned to their hosts (children of the host's mesh: no frame cost)
    for (const it of INTERACTABLES) {
      if (it.kind !== 'note') continue;
      const h = F.parts.get(it.host);
      if (!h || !h.inst) continue;
      const hp = h.part, hy = hp.yaw || 0;
      const dx = it.at[0] - hp.x, dz = it.at[2] - hp.z;
      const page = makePage();
      // site frame -> host frame (the host is turned by hy more than the site)
      page.position.set(dx * Math.cos(hy) + dz * Math.sin(hy), it.at[1] - (hp.y || 0), -dx * Math.sin(hy) + dz * Math.cos(hy));
      page.rotation.set(0, -hy, (hashStr(it.id) % 9 - 4) * 0.02);
      h.inst.mesh.add(page);
    }
    // what E works on
    F.items = INTERACTABLES.map((it) => {
      const h = F.parts.get(it.host);
      const dir = dirOf(it.at[0], it.at[2]);
      const ground = h ? h.ground : groundAt(dir);
      return { ...it, pos: new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(R + ground + it.at[1]), off: false };
    });
    const rd = dirOf(RESPAWN_AT[0], RESPAWN_AT[2]);
    F.respawn = new THREE.Vector3(rd[0], rd[1], rd[2]).multiplyScalar(R + groundAt(rd) + RESPAWN_AT[1]);
    F.siteCentre = new THREE.Vector3(s.dir[0], s.dir[1], s.dir[2]).multiplyScalar(R + base);
    refreshOff();
    if (wo.syncClearZones) wo.syncClearZones();
    if (wo.onChange) wo.onChange();
    F.placed = true;
    return true;
  }
  let pageGeo = null, pageMat = null;
  function makePage() {
    if (!pageGeo) {
      pageGeo = new THREE.PlaneGeometry(0.21, 0.28);
      pageMat = new THREE.MeshStandardMaterial({ color: 0xd9cdb0, emissive: 0x2a2418, emissiveIntensity: 0.35, roughness: 0.95, side: THREE.DoubleSide });
    }
    const m = new THREE.Mesh(pageGeo, pageMat);
    m.castShadow = false; m.receiveShadow = true;
    return m;
  }
  function swapHearth(lit) {
    const h = F.parts.get('hearth');
    if (!h) return;
    allow = true;
    try { wo.remove(ID('hearth')); } finally { allow = false; }
    h.inst = placeOne('hearth', lit ? litPrefab() : 'warden_ash_ring', h.pos, h.yaw);
    if (wo.syncClearZones) wo.syncClearZones();
  }
  // the Poly Haven fire pit may register after the site was placed: use it once it does
  if (wo.propsReady && wo.propsReady.then) wo.propsReady.then(() => {
    const h = F.parts.get('hearth');
    if (save.lit && h && h.inst && h.inst.prefab === 'warden_fire_pit' && litPrefab() === 'stone_fire_pit') swapHearth(true);
  });
  function refreshOff() {
    for (const it of F.items) {
      if (it.kind === 'hearth') it.off = save.lit;
      else if (it.kind === 'cache') it.off = save.cache;
    }
  }

  function ensureSite(io) {
    if (save.site) return placeSite();
    if (F.noSite > 3 || !terrain.shape) return false;
    let spawn = null;
    try {
      const rs = terrain.map ? riverSpawn(terrain.shape, terrain.map, 28, -16) : null;
      if (rs) { const la = rs.lat * Math.PI / 180, lo = rs.lon * Math.PI / 180; spawn = [Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)]; }
    } catch { spawn = null; }
    if (!spawn) {
      const st = body && body.run && body.run.start;
      const p = st || io.pos;
      const l = Math.hypot(p.x, p.y, p.z) || 1;
      spawn = [p.x / l, p.y / l, p.z / l];
    }
    const site = chooseSite({ spawn, seed: hashStr(save.fp), sample, R });
    if (!site) { F.noSite++; return false; }
    save.site = site; save.dirty = true; save.save();
    return placeSite();
  }

  function loadPlanet(fp) {
    if (save.dirty) save.save();
    F.fp = fp;
    save.loadForPlanet(fp);
    wink.reset();
    F.noSite = 0; F.placed = false; F.items = []; F.target = null;
    dropAuthored();
    lastMode = null;
    renderHud();
  }

  // ---------- events -> objectives (Survival only) ----------
  const queue = [];
  let toastT = 0;
  function toast(msg) { if (msg) queue.push(msg); }
  function fire(ev) {
    if (!isSurv()) return [];
    const ids = save.book.apply(ev);
    if (!ids.length) return ids;
    save.dirty = true;
    for (const id of ids) {
      const o = TXT.OBJECTIVES[id];
      toast(id === 'wink' && ev === 'rested' && o.doneRest ? o.doneRest : o.done);
    }
    if (save.book.takeFinish()) toast(TXT.FINISHED);
    renderHud();
    return ids;
  }
  F.fire = fire;
  // what already holds counts too (a hearth lit, a seal read or an axe owned before Survival)
  function reconcile() {
    if (!isSurv()) return;
    if (save.lit) {
      fire('hearth-lit');
      if (body && body.run && !body.run.hearth && F.respawn) { body.run.setHearth(F.respawn); body.run.save(); }
    }
    if (save.seal) fire('seal-read');
    if (pack.owns && pack.owns('stone_axe')) fire('crafted:stone_axe');
  }

  if (body && body.state && body.state.eat && !body.state.__firstHour) {
    body.state.__firstHour = true;
    const eat0 = body.state.eat.bind(body.state);
    body.state.eat = (id, kg) => { const p = eat0(id, kg); fire('ate'); return p; };
  }
  const crafter = survival && survival.crafter;
  if (crafter && crafter.produce && !crafter.__firstHour) {
    crafter.__firstHour = true;
    const produce0 = crafter.produce.bind(crafter);
    crafter.produce = (r) => { const out = produce0(r); if (r && r.id === 'stone_axe') fire('crafted:stone_axe'); return out; };
  }
  if (cant) {
    const prev = cant.onWordDiscovered;
    cant.onWordDiscovered = (w, source) => {
      if (prev) prev(w, source);
      if (source === SEAL_SOURCE) fire('seal-read');
    };
  }

  // ---------- E ----------
  function interact(t) {
    if (t.kind === 'hearth') return lightHearth();
    if (t.kind === 'cache') return openCache();
    if (t.kind === 'seal') return readSeal();
    if (t.kind === 'note') {
      const n = TXT.NOTES[t.id];
      if (!n) return false;
      showNote(n.title, n.text);
      if (!save.notes.has(t.id)) { save.notes.add(t.id); save.dirty = true; }
      return true;
    }
    return false;
  }
  function timberKg() { let s = 0; for (const it of Object.values(pack.items)) if (it.kind === 'timber') s += it.kg; return s; }
  function takeTimber(kg) {
    for (const [id, it] of Object.entries(pack.items)) {
      if (kg <= 1e-9) break;
      if (it.kind !== 'timber') continue;
      const t = Math.min(it.kg, kg);
      it.kg -= t; kg -= t;
      if (it.kg <= 1e-6) delete pack.items[id];
    }
    pack.dirty = true;
  }
  function lightHearth() {
    if (save.lit) return false;
    const surv = isSurv();
    if (surv) {
      if (timberKg() < HEARTH_FUEL_KG - 1e-6) { showNote(null, TXT.HEARTH.noWood); return true; }
      takeTimber(HEARTH_FUEL_KG);
      if (dig.renderDrawer) dig.renderDrawer();
    }
    save.lit = true; save.dirty = true;
    swapHearth(true);
    refreshOff();
    if (surv && body && body.run && F.respawn) { body.run.setHearth(F.respawn); body.run.save(); }
    showNote(null, surv ? TXT.HEARTH.lit : TXT.HEARTH.litCreative);
    fire('hearth-lit');
    save.save();
    return true;
  }
  function openCache() {
    if (save.cache) { showNote(TXT.CACHE.title, TXT.CACHE.empty); return true; }
    if (!isSurv()) { showNote(TXT.CACHE.title, TXT.CACHE.creative); return true; }
    for (const c of CACHE_ITEMS) {
      if (c.kind === 'timber' && pack.addTimber) pack.addTimber(c.kg, 0);
      else pack._add(c.id, c.name, c.kind, c.kg);
    }
    pack.dirty = true;
    if (dig.renderDrawer) dig.renderDrawer();
    if (pack.save) pack.save();
    save.cache = true; save.dirty = true; refreshOff(); save.save();
    showNote(TXT.CACHE.title, TXT.CACHE.text);
    return true;
  }
  function readSeal() {
    const lx = LEXICON[SEAL_WORD];
    const isNew = cant && cant.discoverWord ? cant.discoverWord(SEAL_WORD, SEAL_SOURCE) : false;   // toasts the word and its desc
    if (!save.seal) { save.seal = true; save.dirty = true; save.save(); }
    showNote(TXT.SEAL.title, isNew || !cant ? `${TXT.SEAL.text} ${SEAL_WORD}: ${lx ? lx.desc : ''}` : `${TXT.SEAL.again} ${SEAL_WORD}: ${lx ? lx.desc : ''}`);
    fire('seal-read');
    return true;
  }
  const near = (pos) => F.placed && F.siteCentre && F.siteCentre.distanceToSquared(pos) < SITE_NEAR_M * SITE_NEAR_M;
  if (survival && survival.pickup && !survival.__firstHour) {
    survival.__firstHour = true;
    const pick0 = survival.pickup;
    survival.pickup = (pos, fwd) => {
      if (body && body.isResting && body.isResting()) return pick0(pos, fwd);
      if (near(pos)) {
        const t = findTarget(F.items, pos, fwd);
        if (t && interact(t)) return true;
      }
      return pick0(pos, fwd);
    };
  }

  // ---------- the screen ----------
  let noteT = 0, notePos = null;
  function showNote(title, text) {
    const el = $ && $('fhNote');
    if (!el) { toast(text); return; }
    el.innerHTML = `${title ? `<div class="fhNoteTitle">${esc(title)}</div>` : ''}<div class="fhNoteText">${esc(text)}</div>`;
    el.classList.add('open');
    noteT = 16; notePos = lastPos ? lastPos.clone() : null;
  }
  F.showNote = showNote;
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  let hudBuilt = false, hudSig = '';
  function buildHud() {
    const el = $ && $('firstHour');
    if (!el || hudBuilt) return el;
    hudBuilt = true;
    el.innerHTML = `<div class="fhHead"><span>${esc(TXT.CHECKLIST_TITLE)}</span><button type="button" class="fhHide" id="fhHide">${esc(TXT.CHECKLIST_HIDE)}</button></div>`
      + `<ul class="fhList">${OBJECTIVE_IDS.map((id) => `<li data-id="${id}" id="fhObj_${id}">${esc(TXT.OBJECTIVES[id].label)}</li>`).join('')}</ul><div class="fhWay" id="fhWay"></div>`;
    const b = $('fhHide');
    if (b) b.onclick = (e) => { e.stopPropagation(); e.preventDefault(); save.book.dismiss(); save.dirty = true; save.save(); renderHud(); };
    return el;
  }
  function renderHud() {
    const el = $ && $('firstHour');
    if (!el) return;
    const on = !!F.fp && F.placed && save.book.visible(isSurv() ? 'survival' : 'creative');
    el.classList.toggle('open', on);
    if (!on) return;
    buildHud();
    const sig = OBJECTIVE_IDS.map((id) => (save.book.isDone(id) ? 1 : 0)).join('');
    if (sig === hudSig) return;
    hudSig = sig;
    for (const id of OBJECTIVE_IDS) { const li = $('fhObj_' + id); if (li) li.classList.toggle('done', save.book.isDone(id)); }
  }
  function drawWay(pos) {
    const el = $ && $('fhWay');
    if (!el || !F.siteCentre) return;
    let t = '';
    const dist = F.siteCentre.distanceTo(pos);
    if (dist > 15) {
      const a = [pos.x, pos.y, pos.z].map((v) => v / pos.length()), b = save.site.dir;
      const en = eastNorth(a, b, R);
      t = TXT.WAY_LINE(dist < 1000 ? `${Math.round(dist / 5) * 5} m` : `${(dist / 1000).toFixed(1)} km`, bearingWord(en.east, en.north));
    }
    if (el.textContent !== t) el.textContent = t;
  }
  function whereWords(pos) {
    if (!F.siteCentre) return '';
    const dist = F.siteCentre.distanceTo(pos);
    if (dist < 25) return '';
    const a = [pos.x, pos.y, pos.z].map((v) => v / pos.length()), en = eastNorth(a, save.site.dir, R);
    return `${dist < 1000 ? Math.round(dist / 5) * 5 + ' m' : (dist / 1000).toFixed(1) + ' km'} ${bearingWord(en.east, en.north)}`;
  }
  function promptText(t) {
    if (!t) return '';
    if (t.kind === 'hearth') return isSurv() ? TXT.HEARTH.prompt(HEARTH_FUEL_KG) : TXT.HEARTH.promptCreative;
    if (t.kind === 'cache') return TXT.CACHE.prompt;
    if (t.kind === 'seal') return TXT.SEAL.prompt;
    const n = TXT.NOTES[t.id];
    return n ? n.prompt : '';
  }

  // ---------- the frame: runs right after body.update ----------
  let lastMode = null, scanT = 0, saveT = 0, restGame = 0, wasResting = false, lastPos = null, promptShown = '';
  F.frame = (io) => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const fp = terrain.fp;
    if (!fp || !terrain.ready) return;
    if (fp !== F.fp) loadPlanet(fp);
    const { pos, dt } = io;
    lastPos = pos;
    if (!F.placed) {
      scanT -= dt;
      if (scanT <= 0) { scanT = 1; ensureSite(io); renderHud(); }
      if (!F.placed) return;
    }
    const mode = survival ? survival.mode : 'creative';
    if (mode !== lastMode) { lastMode = mode; reconcile(); renderHud(); }
    const surv = mode === 'survival';

    // the Wink (game time, so it works at any time scale and while resting)
    const resting = !!(body && body.isResting && body.isResting());
    const gdt = dt * (resting ? REST_SCALE : (io.timeScale || 1));
    const ev = wink.step(gdt, io.eclRed || 0, io.shelter || 0);
    if (ev.length && surv) for (const e of ev) {
      if (e === 'start' && (io.shelter || 0) < 0.5) toast(TXT.WINK_START);
      else if (e === 'exposed') toast(TXT.WINK_EXPOSED(whereWords(pos)));
      else if (e === 'sheltered') { if (!save.book.isDone('wink')) toast(TXT.WINK_SHELTERED); fire('wink-sheltered'); }
    }
    // a night by the fire
    if (resting) { wasResting = true; if (body.resting) restGame = Math.max(restGame, body.resting.game || 0); }
    else if (wasResting) { wasResting = false; if (restGame >= REST_NIGHT_H * 3600) fire('rested'); restGame = 0; }

    // 4 Hz: what E would work on, the prompt, the way to the waystation, the axe owned
    scanT -= dt;
    if (scanT <= 0) {
      scanT = 0.25;
      F.target = near(pos) && !resting ? findTarget(F.items, pos, io.F || { x: 0, y: 0, z: 0 }) : null;
      const pt = promptText(F.target);
      const pe = $ && $('fhPrompt');
      if (pe && pt !== promptShown) { promptShown = pt; pe.textContent = pt; pe.classList.toggle('open', !!pt); }
      if ($) { const fh = $('firstHour'); if (fh) fh.classList.toggle('drawer', ['builder', 'invDrawer', 'weatherDrawer'].some((k) => { const e = $(k); return !!(e && e.classList.contains('open')); })); }
      if (surv && save.book.visible('survival')) { drawWay(pos); if (!save.book.isDone('axe') && pack.owns && pack.owns('stone_axe')) fire('crafted:stone_axe'); }
    }
    // our prompt wins over the body's when we have a target (E comes to us first)
    if (promptShown && $) { const bp = $('bodyPrompt'); if (bp && bp.classList.contains('open')) bp.classList.remove('open'); }
    // the page you are reading fades after a while or when you walk away
    if (noteT > 0) {
      noteT -= dt;
      if (noteT <= 0 || (notePos && notePos.distanceToSquared(pos) > 36)) { noteT = 0; const el = $ && $('fhNote'); if (el) el.classList.remove('open'); }
    }
    // toasts, one at a time (the body's toast line)
    toastT -= dt;
    if (toastT <= 0 && queue.length) {
      const m = queue.shift();
      if (body && body.toast) body.toast(m); else if (dig.toast) dig.toast(m);
      toastT = 3.4;
    }
    saveT -= dt;
    if (saveT <= 0) { saveT = 2; if (save.dirty) save.save(); }
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    F.perfMs += (t1 - t0 - F.perfMs) * 0.05;
  };
  if (body && body.update && !body.__firstHour) {
    body.__firstHour = true;
    const update0 = body.update;
    body.update = (io) => { update0(io); F.frame(io); };
  }

  // ---------- for later handmade content and debugging ----------
  F.placeSite = placeSite;
  F.interact = interact;
  F.isAuthored = (inst) => !!(inst && inst.authored);
  F.siteInfo = () => (save.site ? { ...save.site, lit: save.lit, cache: save.cache, seal: save.seal, notes: [...save.notes], done: save.book.toJSON() } : null);
  F.resetPlanet = () => { save.reset(); save.save(); dropAuthored(); F.noSite = 0; };   // debug: forget this planet's first hour
  if (typeof window !== 'undefined') window.__firstHour = F;
  return F;
}
