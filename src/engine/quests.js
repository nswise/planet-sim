// QUESTS (slice 2): the quest system in the running game. The pure core is
// questmath.js (the book: quests, objectives, branching, failure, saves, the
// dialogue rules), the content quests.data.js (act 1), the words quests.text.js
// (English and French), the places holdmath.js, the screens questui.js.
// QUESTS.md documents the data format.
//
// What it does:
//   - keeps a QuestBook per planet and mode (localStorage
//     'talveno-quests-v1-<fp>-<mode>', versioned, defensive), ticks its state
//     objectives four times a second (places reached, items carried, the Choir
//     stage, the first hour's flags), and feeds it events from the existing
//     hooks: creatures killed (livingWorld.onCreatureKilled), crafts
//     (survival.crafter.produce), words (cant.onWordDiscovered), Verses
//     (cant.onVerseHeard), the waystation (firstHour.siteInfo), the dungeons
//     (window.__dungeons.onEvent, guarded: it may not be there);
//   - runs the rewards through the game's own systems: experience
//     (progression.xp, Survival only, as everything there), items (the pack) and
//     gear (items.give), standing (factions), words (cant.discoverWord);
//   - places Stillwater Hold (1.5-3 km from the waystation, holdmath.js) and the
//     Hollow Cairn once per planet as authored objects (ids 'fh:q:...': the
//     builder cannot take them down, they are never in the player's save, cost
//     nothing), and keeps the named people there: spawned persistent near you
//     (within 450 m), sent home when they wander, put away when you are far, and
//     remembered when they die;
//   - talking: factions.js's talk on E asks talkHook first, so the named people
//     open a conversation (questui.js) and everyone else keeps their one line;
//   - the tracker under the compass, quest markers on the compass bar (hud.js
//     asks compassMarks()) and on the world map (Tab: drawn after its own
//     picture), the journal (pause menu and pack drawer).
//
// Hooks: wraps body.update (its own frame runs right after the body's: no
// main.js frame line), survival.crafter.produce, cant.onWordDiscovered
// (chained), dig.renderDrawer (the Journal button), worldMap.draw, worldObjects
// remove/undo; registers on livingWorld.onCreatureKilled, cant.onVerseHeard and
// window.__dungeons.onEvent. main.js: one import and one install line (QUESTS
// hook). No new key: E talks (through factions.js), 1-4 answer only while a
// conversation is open, Escape closes the open panel (frontend.js asks first).

import * as THREE from 'three';
import { R } from './planet.js';
import { QuestBook, openNode, repliesOf, chooseReply, checkCond, textOf, fmt, placeOf } from './questmath.js';
import { QUESTS, NPCS, DIALOGUES, CODEX, DUNGEON_CODEX } from './quests.data.js';
import { TEXT } from './quests.text.js';
import { chooseHold, chooseCairn, holdLayout, CAIRN_LAYOUT, GROUP_SAMPLES, POSTS, siteDir, hashStr } from './holdmath.js';
import { eastNorth, bearingWord } from './firsthourmath.js';
import { choirStage, LEXICON } from './cant.js';
import { heardMeter } from './heard.js';
import { verseClass, newRecruit } from './factionmath.js';
import { pickBase } from './itemmath.js';
import { makeQuestUi } from './questui.js';

const SITES_KEY = (fp) => `talveno-quests-sites-v1-${fp}`;
const ID_PREFIX = 'fh:q:';           // firsthour.js protects 'fh:' ids from the builder and the save
const NPC_NEAR_M = 450, NPC_FAR_M = 700;
const TALK_KEEP_M = 7;               // the conversation closes if you walk this far away
const SEEN_HOLD_M = 160;
const PLACE_NEAR_M = 80;             // events "at" a place (a Verse at the cairn)

export function installQuests(d) {
  const { $, terrain, worldObjects: wo, PREFABS, livingWorld: lw, survival, body, cant, dig, firstHour, worldMap } = d;
  if (typeof window !== 'undefined' && window.__quests) return window.__quests;
  const storage = d.storage !== undefined ? d.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const pack = dig && dig.pack;
  const W = () => (typeof window !== 'undefined' ? window : {});
  const book = new QuestBook(QUESTS, CODEX);
  const Q = {
    book, fp: null, mode: null, sites: null, placed: false, perfMs: 0, errors: 0, lastError: null,
    npcs: new Map(),                 // id -> { a: agent, post }
    pos: new THREE.Vector3(), ver: 0, dlg: null, mmarks: [], cmarks: [], noSite: 0,
  };
  // ROADS hook (see roads.js): other modules add quests at run time (bounties), resolve
  // their own places ('roads:<id>') and name them, and register before a planet's book loads
  Q.placeHooks = []; Q.labelHooks = []; Q.loadHooks = [];
  Q.registerQuest = (def, text) => {
    if (!def || typeof def.id !== 'string' || !def.stages) return false;
    if (QUESTS[def.id] && !QUESTS[def.id].bounty) return false;      // never over a written quest
    QUESTS[def.id] = def;
    if (text) Object.assign(TEXT, text);
    Q.ver++;
    return true;
  };
  // end ROADS hook
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const lang = () => { const fe = W().__frontEnd; return (fe && fe.settings && fe.settings.lang) || 'en'; };
  const tx = (k, a) => textOf(TEXT, k, lang(), a);
  const toastQ = [];
  let toastT = 0;
  const toast = (m) => { if (m && !toastQ.includes(m) && toastQ.length < 6) toastQ.push(m); };

  // ---------------------------------------------------------------- places
  const tmpW = [0, 0];
  const sample = (x, y, z) => { terrain.groundWater(x, y, z, tmpW); return [tmpW[0], tmpW[1]]; };
  const groundAt = (dir) => terrain.groundHeight(dir[0], dir[1], dir[2]);
  const vAt = (dir, h) => new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(R + h);
  const postPos = new Map();         // post id -> Vector3 (ground)
  function siteOf(name) {
    const s = Q.sites ? Q.sites[name] || null : null;
    if (s) return s;
    const St = W().__story; return St && St.site ? St.site(name) : null;   // ACTS hook: the story's sites (acts.js)
  }
  function postAt(postId) {
    if (postPos.has(postId)) return postPos.get(postId);
    const P = POSTS[postId], s = P && siteOf(P.site);
    if (!s) return null;
    const dir = siteDir(s, P.at[0], P.at[1], R);
    const v = vAt(dir, groundAt(dir));
    postPos.set(postId, v);
    return v;
  }
  function dungeons() { const D = W().__dungeons; return D && typeof D.list === 'function' ? D : null; }
  const vecOf = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) ? p : null);
  const dTmp = new THREE.Vector3();
  function placePos(place) {
    if (!place) return null;
    if (place === 'waystation') return firstHour ? (firstHour.siteCentre || firstHour.respawn || null) : null;
    if (place === 'hold' || place === 'cairn') { const s = siteOf(place); return s ? (s.centre || (s.centre = vAt(s.dir, s.base != null ? s.base : s.h))) : null; }
    if (place.startsWith('npc:')) {
      const id = place.slice(4), n = Q.npcs.get(id);
      if (n && n.a && !n.a.dead) return n.a.pos;
      const def = NPCS[id];
      return def ? postAt(npcPostId(id)) : null;
    }
    if (place.startsWith('story:')) { const St = W().__story; return St && St.pos ? St.pos(place.slice(6)) : null; }   // ACTS hook (acts.js)
    if (place.startsWith('dungeon:')) {
      const D = dungeons(), id = place.slice(8);
      if (!D) return null;
      try {
        if (!id.endsWith('*')) { const g = D.get(id); return g ? vecOf(g.entrance) || vecOf(g.pos) : null; }
        let best = null, bd = Infinity;
        for (const g of D.list() || []) {
          if (!g || typeof g.id !== 'string' || !g.id.startsWith(id.slice(0, -1))) continue;
          const p = vecOf(g.entrance) || vecOf(g.pos);
          if (!p) continue;
          dTmp.set(p.x, p.y, p.z);
          const dd = dTmp.distanceToSquared(Q.pos);
          if (dd < bd) { bd = dd; best = p; }
        }
        return best;
      } catch (e) { Q.errors++; Q.lastError = e; return null; }
    }
    for (const f of Q.placeHooks) { try { const p = f(place); if (p) return p; } catch (e) { Q.errors++; Q.lastError = e; } }   // ROADS hook
    return null;
  }
  function distTo(place) {
    const p = placePos(place);
    if (!p) return Infinity;
    return Math.hypot(p.x - Q.pos.x, p.y - Q.pos.y, p.z - Q.pos.z);
  }
  const unit = (p) => { const l = Math.hypot(p.x, p.y, p.z) || 1; return [p.x / l, p.y / l, p.z / l]; };
  // "2.1 km to the north-west" between two points (from: the player by default)
  function distWords(to, from = Q.pos) {
    if (!to || !from) return tx('ui.distUnknown');
    const dd = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (dd < 20) return tx('ui.distHere');
    const en = eastNorth(unit(from), unit(to), R);
    const km = dd < 1000 ? `${Math.round(dd / 10) * 10} m` : `${(dd / 1000).toFixed(1)} km`;
    return tx('ui.distAt', [lang() === 'fr' ? km.replace('.', ',') : km, tx(`ui.bearing.${bearingWord(en.east, en.north)}`)]);
  }
  const shortDist = (place) => {
    const p = placePos(place);
    if (!p) return '';
    const dd = Math.hypot(p.x - Q.pos.x, p.y - Q.pos.y, p.z - Q.pos.z);
    if (dd < 15) return '';
    const s = dd < 1000 ? `${Math.round(dd / 5) * 5} m` : `${(dd / 1000).toFixed(1)} km`;
    return lang() === 'fr' ? s.replace('.', ',') : s;
  };
  // text tokens: {dist:<place>} in lines, '@from:<a>:<b>' as a log argument
  const fill = (s) => String(s).replace(/\{dist:([a-z_:0-9*]+)\}/g, (m, pl) => distWords(placePos(pl)));
  const argOf = (a) => {
    if (typeof a === 'string' && a.startsWith('@from:')) { const [, from, to] = a.split(':'); return distWords(placePos(to), placePos(from)); }
    return a;
  };

  // ---------------------------------------------------------------- the game's context
  let flagsCache = { t: -1, f: new Set() };
  function worldFlags() {
    const now = book.t;
    if (Math.abs(now - flagsCache.t) < 0.4) return flagsCache.f;
    const f = new Set();
    const info = firstHour && firstHour.siteInfo ? firstHour.siteInfo() : null;
    if (info) {
      if (info.lit) f.add('fh.lit');
      if (info.seal) f.add('fh.seal');
      if (info.cache) f.add('fh.cache');
      for (const n of info.notes || []) f.add(`fh.note.${n}`);
      const done = info.done && Array.isArray(info.done.done) ? info.done.done : [];
      for (const k of done) f.add(`fh.${k}`);
    }
    if (pack && pack.owns && pack.owns('stone_axe')) f.add('fh.axe');
    { const St = W().__story; if (St && St.flags) for (const k of St.flags()) f.add(k); }   // ACTS hook: the story's world flags (acts.js)
    flagsCache = { t: now, f };
    return f;
  }
  function kgOf(sel) {
    if (!pack || !sel) return 0;
    if (sel.id) return pack.kgOf ? pack.kgOf(sel.id) : (pack.items[sel.id] ? pack.items[sel.id].kg : 0);
    if (sel.kind) { let s = 0; for (const it of Object.values(pack.items)) if (it && it.kind === sel.kind) s += it.kg || 0; return s; }
    return 0;
  }
  const heardTier = () => choirStage(heardMeter.total).tier;
  const ctxObj = {
    distTo, kgOf,
    flag: (n) => worldFlags().has(n),
    tier: (f) => { const FX = W().__factions; return FX && FX.tierOf ? FX.tierOf(f) : 'neutral'; },
    get heardTier() { return heardTier(); },
    get calling() { const C = W().__callings; return C && C.saved ? C.saved.id : null; },
    get mode() { return isSurv() ? 'survival' : 'creative'; },
    get dungeons() { return !!dungeons(); },
  };
  const condCtx = () => book.condCtx(ctxObj);

  // ---------------------------------------------------------------- loading, saving
  function loadFor(fp, mode) {
    if (Q.fp && book.dirty) book.save(storage, Q.fp, Q.mode);
    Q.fp = fp; Q.mode = mode;
    for (const f of Q.loadHooks) { try { f(fp, mode); } catch (e) { Q.errors++; Q.lastError = e; } }   // ROADS hook: bounties register before the book loads
    book.load(storage, fp, mode);
    book.ctx = ctxObj;
    closeDialog(false);
    Q.ver++;
  }
  function loadSites(fp) {
    Q.sites = null; postPos.clear();
    try {
      const o = JSON.parse((storage && storage.getItem(SITES_KEY(fp))) || 'null');
      const okSite = (s) => s && Array.isArray(s.dir) && s.dir.length === 3 && s.dir.every(Number.isFinite) && Number.isFinite(s.yaw);
      if (o && o.v === 1 && okSite(o.hold)) Q.sites = { hold: o.hold, cairn: okSite(o.cairn) ? o.cairn : null };
    } catch { Q.sites = null; }
  }
  function saveSites() {
    if (!storage || !Q.fp || !Q.sites) return;
    const strip = (s) => (s ? { dir: s.dir, yaw: s.yaw, h: s.h, base: s.base, dist: s.dist } : null);
    try { storage.setItem(SITES_KEY(Q.fp), JSON.stringify({ v: 1, hold: strip(Q.sites.hold), cairn: strip(Q.sites.cairn) })); } catch { /* full */ }
  }

  // ---------------------------------------------------------------- placing the Hold and the cairn
  let pieces = [];                   // our worldObjects instances
  function dropPieces() {
    pending.length = 0;
    const items = wo.items;
    for (let i = items.length - 1; i >= 0; i--) if (items[i].questAuthored) { if (wo.root) wo.root.remove(items[i].mesh); items.splice(i, 1); }
    pieces = []; Q.placed = false;
  }
  // the pieces go in a few a frame (about 90 for the Hold), so placing them never stalls a frame
  const pending = [];
  function queueSet(site, layout, tag) {
    const bases = {};
    if (tag === 'hold') for (const [g, pts] of Object.entries(GROUP_SAMPLES)) {
      let lo = Infinity;
      for (const [x, z] of pts) lo = Math.min(lo, groundAt(siteDir(site, x, z, R)));
      bases[g] = lo - 0.05;
    }
    let i = 0;
    for (const p of layout) {
      let prefab = p.prefab;
      if (prefab === 'FIRE') prefab = PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit';
      if (!PREFABS || !PREFABS[prefab]) { i++; continue; }
      const dir = siteDir(site, p.x, p.z, R);
      const ground = p.group !== 'own' && bases[p.group] !== undefined ? bases[p.group] : groundAt(dir) - (p.sink || 0);
      pending.push({ prefab, pos: vAt(dir, ground + (p.y || 0)), yaw: site.yaw + (p.yaw || 0), id: `${ID_PREFIX}${tag}:${i}` });
      i++;
    }
  }
  function placeSome(n) {
    let k = 0;
    while (pending.length && k++ < n) {
      const p = pending.shift();
      const inst = wo.place(p.prefab, p.pos, p.yaw, { save: false, id: p.id });
      if (inst) { inst.questAuthored = true; pieces.push(inst); }
    }
    if (!pending.length && k) {
      if (wo.syncClearZones) wo.syncClearZones();
      if (wo.onChange) wo.onChange();
      Q.placed = pieces.length > 0;
    }
  }
  function placeSites() {
    if (!Q.sites || !terrain.ready) return false;
    dropPieces();
    pending.length = 0;
    queueSet(Q.sites.hold, holdLayout(), 'hold');
    if (Q.sites.cairn) queueSet(Q.sites.cairn, CAIRN_LAYOUT, 'cairn');
    Q.placing = true;
    return true;
  }
  function ensureSites() {
    if (Q.sites) return placeSites();
    if (Q.noSite > 3 || !terrain.shape) return false;
    const info = firstHour && firstHour.siteInfo ? firstHour.siteInfo() : null;
    if (!info || !Array.isArray(info.dir)) return false;           // the waystation first
    const seed = hashStr(`${Q.fp}:stillwater`);
    const hold = chooseHold({ anchor: info.dir, seed, sample, R });
    if (!hold) { Q.noSite++; return false; }
    const cairn = chooseCairn({ hold: hold.dir, waystation: info.dir, seed, sample, R });
    Q.sites = { hold, cairn };
    saveSites();
    return placeSites();
  }
  // the builder: the Hold is not the player's to take down
  if (wo && !wo.__quests) {
    wo.__quests = true;
    const remove0 = wo.remove.bind(wo), undo0 = wo.undo.bind(wo);
    wo.remove = (id) => {
      if (typeof id === 'string' && id.startsWith(ID_PREFIX) && !allowRemove) { const e = $ && $('buildStatus'); if (e) e.textContent = tx('ui.notYours'); return false; }
      return remove0(id);
    };
    wo.undo = () => {
      const items = wo.items;
      if (items.length && items[items.length - 1].questAuthored) {   // keep the Hold at the front: undo takes the player's last piece
        const a = items.filter((it) => it.questAuthored), b = items.filter((it) => !it.questAuthored);
        items.length = 0; items.push(...a, ...b);
      }
      if (!items.some((it) => !it.questAuthored && !it.authored)) return false;
      return undo0();
    };
  }
  let allowRemove = false;

  // ---------------------------------------------------------------- the named people
  function npcPostId(id) {
    const def = NPCS[id];
    if (def.moveTo && checkCond(def.moveTo.when, condCtx())) return def.moveTo.post;
    return def.post;
  }
  function removeAgent(a) {
    if (!a) return;
    const i = lw.agents.indexOf(a);
    if (i >= 0) lw.agents.splice(i, 1);
    if (a.group && lw.root) lw.root.remove(a.group);
  }
  const hTmp = new THREE.Vector3();
  function npcTick() {
    if (!lw || !Q.sites) return;
    const cc = condCtx();
    const mctx = lw.minds && lw.minds.ctx;
    const now = mctx ? mctx.now || 0 : 0;
    for (const [id, def] of Object.entries(NPCS)) {
      let n = Q.npcs.get(id);
      if (n && n.a && (n.a.dead || !lw.agents.includes(n.a))) {
        if (n.a.dead && !book.npcDead[id]) { book.npcDied(id); Q.ver++; }
        if (n.a.dead) n.a.persistent = false;                          // the body goes the way of other bodies
        if (!n.a.dead) Q.npcs.delete(id);                            // put away by someone else: spawn again later
        else { Q.npcs.delete(id); continue; }
        n = null;
      }
      if (book.npcDead[id]) continue;
      const postId = npcPostId(id), post = postAt(postId);
      if (!post) continue;
      const want = (!def.when || checkCond(def.when, cc));
      const dPost = post.distanceTo(Q.pos);
      if (n && (!want || dPost > NPC_FAR_M || n.postId !== postId && n.a.pos.distanceTo(Q.pos) > 60)) { removeAgent(n.a); Q.npcs.delete(id); n = null; continue; }
      if (!n) {
        if (!want || dPost > NPC_NEAR_M) continue;
        const P = POSTS[postId], s = siteOf(P.site);
        const fd = siteDir(s, P.face[0], P.face[1], R);
        hTmp.set(fd[0], fd[1], fd[2]).multiplyScalar(R).sub(post);
        const a = lw.spawn(def.species, post.clone(), hTmp.lengthSq() > 1e-6 ? hTmp.clone() : null, { persistent: true });
        if (!a) continue;
        a.questNpc = id;
        Q.npcs.set(id, { a, postId });
        continue;
      }
      // keep them near their post
      const a = n.a, away = a.pos.distanceTo(post);
      const fighting = a.wpn && (a.wpn.hostileUntil > now || a.wpn.fleeUntil > now);
      if (fighting) continue;
      if (away > 40 && a.pos.distanceTo(Q.pos) > 30) { a.pos.copy(post); continue; }
      if (def.species === 'heard_cantor') continue;                   // factions.js steers the cult
      const m = lw.minds && lw.minds.mind ? lw.minds.mind(a) : null;
      if (!m) continue;
      if (Q.dlg && Q.dlg.a === a) { m.forced = 'greet'; m.forcedUntil = now + 1; continue; }
      if (away > 4) { m.home = { x: post.x, y: post.y, z: post.z }; m.forced = 'home'; m.forcedUntil = now + 1.2; }
      else if (a.pos.distanceTo(Q.pos) < 7) { m.forced = 'greet'; m.forcedUntil = now + 0.8; }
    }
  }

  // ---------------------------------------------------------------- effects
  const qTitle = (q) => (q && QUESTS[q] ? tx(QUESTS[q].title) : '');
  function runOut() {
    for (const ef of book.drainOut()) {
      try { runEffect(ef); } catch (e) { Q.errors++; Q.lastError = e; }
    }
  }
  function takeKg(sel, kg) {
    if (!pack || !(kg > 0)) return 0;
    let left = kg;
    for (const [id, it] of Object.entries(pack.items)) {
      if (left <= 1e-9) break;
      if (sel.id ? id !== sel.id : it.kind !== sel.kind) continue;
      const t = Math.min(it.kg, left);
      it.kg -= t; left -= t;
      if (it.kg <= 1e-6) delete pack.items[id];
    }
    pack.dirty = true;
    return kg - left;
  }
  function runEffect(ef) {
    const v = ef.v;
    switch (ef.type) {
      case 'xp': { const P = W().__progression; if (P && P.xp) P.xp(+v || 0, { raw: true }, qTitle(ef.q) || null); break; }
      case 'item': {
        if (!pack || !v || !(v.kg > 0)) break;
        if (!isSurv()) break;                                          // Creative: the pack is a sandbox
        pack._add(v.id, v.name, v.kind, v.kg);
        toast(tx('ui.reward.item', [v.name]));
        if (dig.renderDrawer) dig.renderDrawer();
        break;
      }
      case 'gear': {
        const I = W().__items;
        if (!I || !I.give || !v) break;
        const ilvl = Number.isFinite(v.ilvl) ? v.ilvl : 10;
        let base = v.base;
        if (!base) { const b = pickBase(ilvl, Math.random); base = b && b.id; }
        if (!base) break;
        const it = I.give(base, ilvl);
        if (it && it.name) toast(tx('ui.reward.gear', [it.name]));
        break;
      }
      case 'standing': {
        const FX = W().__factions;
        if (!FX || !v) break;
        if (FX.applyDeltas) FX.applyDeltas(v); else if (FX.S && FX.S.applyDeltas) FX.S.applyDeltas(v);
        break;
      }
      case 'word': if (cant && cant.discoverWord && LEXICON[v]) cant.discoverWord(v, ef.q ? `${qTitle(ef.q)}` : 'a gift'); break;
      case 'take': if (isSurv() && v) { takeKg(v, v.kg || 0); if (dig.renderDrawer) dig.renderDrawer(); } break;
      case 'toast': toast(tx(v)); break;
      case 'provoke': {
        const n = Q.npcs.get(v), a = n && n.a;
        if (!a || a.dead) break;
        if (!a.fac) a.fac = { rec: newRecruit(), cd: 3, lastBind: -1e9, fightSince: 0, warnedAt: -1e9, hurtAt: -1e9 };
        a.fac.attacked = true;
        const now = lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
        a.wpn = a.wpn || {}; a.wpn.hostileUntil = now + 60; a.wpn.fleeUntil = 0;
        break;
      }
      default: break;
    }
  }
  const listeners = [];
  function showNews() {
    for (const n of book.drainNews()) {
      for (const fn of listeners) { try { fn({ type: n.kind, id: n.q || null, stage: n.q ? book.stage(n.q) : null, objective: n.o || null, entry: n.e || null }); } catch (e) { Q.errors++; Q.lastError = e; } }
      if (n.kind === 'started') toast(tx('ui.newQuest', [qTitle(n.q)]));
      else if (n.kind === 'done') toast(tx('ui.questDone', [qTitle(n.q)]));
      else if (n.kind === 'failed') toast(tx('ui.questFailed', [qTitle(n.q)]));
      else if (n.kind === 'stage' && n.q === book.tracked) {
        const cur = book.current(n.q).filter((o) => !o.optional && !o.hidden)[0];
        if (cur) toast(tx('ui.stage', [qTitle(n.q), tx(cur.text)]));
      } else if (n.kind === 'codex') toast(tx('ui.codexNew', [codexTitle(n.e)]));
      Q.ver++;
    }
  }
  function codexTitle(e) {
    if (CODEX[e]) return tx(CODEX[e].title);
    const c = book.codex[e];
    return (c && c.name) || e.replace(/^dungeon:/, '').replace(/_/g, ' ');
  }

  // ---------------------------------------------------------------- events in
  const fire = (ev) => { try { if (book.event(ev)) Q.ver++; runOut(); showNews(); } catch (e) { Q.errors++; Q.lastError = e; } };
  Q.fire = fire;
  if (lw && lw.onCreatureKilled) lw.onCreatureKilled((ev) => {
    if (!ev || !ev.id) return;
    const a = ev.agent;
    fire({ type: 'kill', species: ev.id, npc: a && a.questNpc ? a.questNpc : null });
    if (ev.id === 'heard_cantor') book.unlock('heard');
  });
  const crafter = survival && survival.crafter;
  if (crafter && crafter.produce && !crafter.__quests) {
    crafter.__quests = true;
    const produce0 = crafter.produce.bind(crafter);
    crafter.produce = (r) => { const out = produce0(r); if (r && r.id) fire({ type: 'craft', recipe: r.id }); return out; };
  }
  if (cant) {
    const prev = cant.onWordDiscovered;
    cant.onWordDiscovered = (w, source) => {
      if (prev) prev(w, source);
      book.unlock('cant');
      fire({ type: 'event', name: 'word', word: w });
    };
    if (cant.onVerseHeard) cant.onVerseHeard((ev) => {
      const comp = ev && ev.comp;
      const words = [];
      for (const c of (comp && comp.clauses) || []) for (const k of Object.keys(c || {})) { const w = c[k]; if (typeof w === 'string' && LEXICON[w] && !words.includes(w)) words.push(w); }
      book.unlock('gloam');
      fire({ type: 'verse', cls: verseClass(comp), words, places: placesHere() });
    });
  }
  function placesHere() {
    const out = [];
    for (const pl of ['hold', 'cairn', 'waystation']) if (distTo(pl) < PLACE_NEAR_M) out.push(pl);
    { const St = W().__story; if (St && St.placesNear) for (const pl of St.placesNear(Q.pos, PLACE_NEAR_M)) out.push(pl); }   // ACTS hook (acts.js)
    return out;
  }
  let dungeonsHooked = null;
  function hookDungeons() {
    const D = dungeons();
    if (!D || dungeonsHooked === D || typeof D.onEvent !== 'function') return;
    dungeonsHooked = D;
    D.onEvent((ev) => {
      if (!ev || typeof ev.type !== 'string' || typeof ev.id !== 'string') return;
      let name = ev.name, kind = ev.kind;
      if (ev.type === 'discovered' && (!name || !kind)) { try { const g = D.get(ev.id); if (g) { name = name || g.name; kind = kind || g.kind; } } catch { /* theirs */ } }
      fire({ type: 'dungeon', ev: ev.type, id: ev.id, name, kind });
    });
  }

  // ---------------------------------------------------------------- talking (factions.js asks first)
  const ui = makeQuestUi({
    onReply: (i) => reply(i),
    onJournal: (what, arg) => {
      if (what === 'close') closeJournal();
      else if (what === 'track') { book.track(arg); Q.ver++; drawJournal(true); }
      else drawJournal(true);
    },
  });
  function canTalk(a) {
    const id = a && a.questNpc, def = id && NPCS[id];
    if (!def || !def.dialogue || !DIALOGUES[def.dialogue] || a.dead) return false;
    const FX = W().__factions;
    if (FX && FX.tierOf && FX.tierOf(def.faction) === 'hunted') return false;              // they fight or run (factions.js)
    if (def.faction === 'heard' && a.fac && a.fac.rec && a.fac.rec.phase === 'hostile') return false;
    if (FX && FX.offer && FX.offer.a === a) return false;                                    // the cult's offer comes first
    return true;
  }
  function openDialog(a) {
    const id = a.questNpc, def = NPCS[id], tree = DIALOGUES[def.dialogue];
    const node = openNode(tree, condCtx());
    if (!node) return false;
    Q.dlg = { a, id, tree, node };
    // the meeting itself counts (talk objectives without a topic), after the opening line is chosen
    fire({ type: 'talk', npc: id });
    unlockOnMeet(id);
    drawDialog();
    const doc = typeof document !== 'undefined' ? document : null;
    if (doc && doc.pointerLockElement && doc.exitPointerLock) doc.exitPointerLock();
    return true;
  }
  function unlockOnMeet(id) {
    const f = NPCS[id] && NPCS[id].faction;
    if (f === 'wardens') book.unlock('wardens');
    else if (f === 'scribes') book.unlock('scribes');
    else if (f === 'heard') book.unlock('heard');
    else if (f === 'folk') book.unlock('folk');
  }
  function drawDialog() {
    const g = Q.dlg;
    if (!g) return;
    const def = NPCS[g.id], n = g.tree.nodes[g.node];
    const reps = repliesOf(g.tree, g.node, condCtx());
    ui.showDialog({
      name: tx(def.name), role: def.role ? tx(def.role) : '', faction: def.faction,
      lines: (n.lines || []).map((k) => fill(tx(k))),
      replies: reps.map((r) => fill(tx(r.text))),
      hint: tx('ui.replyKeys'),
    });
  }
  function reply(i) {
    const g = Q.dlg;
    if (!g) return;
    try {
      const nx = chooseReply(book, g.tree, g.node, i, condCtx());
      runOut(); showNews(); Q.ver++;
      if (nx) { g.node = nx; drawDialog(); } else closeDialog(true);
    } catch (e) { Q.errors++; Q.lastError = e; closeDialog(true); }
  }
  function closeDialog(relock) {
    if (!Q.dlg) return;
    Q.dlg = null;
    ui.hideDialog();
    if (relock) {
      const c = d.renderer && d.renderer.domElement;
      if (c && c.requestPointerLock && !ui.open.journal) { try { const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not now */ } }
    }
  }
  const FXnow = W().__factions;
  if (FXnow) {
    FXnow.talkHook = (a) => (canTalk(a) ? openDialog(a) : false);
    FXnow.promptHook = (a) => (a && a.questNpc && NPCS[a.questNpc] && NPCS[a.questNpc].name ? tx('ui.talkPrompt', [tx(NPCS[a.questNpc].name)]) : '');
  }
  // keys while a panel is open: 1-4 answer, Escape is asked by frontend.js (takeEscape); nothing else reaches the game
  const onKey = (e) => {
    if (!Q.dlg && !ui.open.journal) return;
    if (e.code === 'Escape') return;                                  // frontend.js calls takeEscape()
    const tag = typeof document !== 'undefined' && document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (Q.dlg) {
      const m = /^Digit([1-4])$/.exec(e.code) || /^Numpad([1-4])$/.exec(e.code);
      if (m) { reply(+m[1] - 1); if (e.preventDefault) e.preventDefault(); }
    }
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  };
  if (typeof addEventListener === 'function') addEventListener('keydown', onKey, true);

  // ---------------------------------------------------------------- the journal
  function journalData() {
    const L = {
      journal: tx('ui.journal'), tasks: tx('ui.quests'), codex: tx('ui.codex'), close: tx('ui.close'), active: tx('ui.active'), finished: tx('ui.finished'),
      none: tx('ui.none'), noneCodex: tx('ui.noneCodex'), optional: tx('ui.optional'), track: tx('ui.track'), tracked: tx('ui.tracked'), log: tx('ui.log'),
    };
    const ids = [...book.active(), ...book.finished().reverse()];
    const quests = ids.map((id) => {
      const qd = QUESTS[id], e = book.q[id], s = book.stageDef(id);
      const cc = condCtx();
      const objs = s && e.s === 'active' ? (s.objectives || []).filter((o) => !o.hidden && (!o.when || checkCond(o.when, cc))).map((o) => {
        const done = book.objDone(id, o), cnt = Math.max(1, o.count || 1);
        return { text: tx(o.text), done, optional: !!o.optional, prog: cnt > 1 && !done ? `${book.progress(id, o)}/${cnt}` : '', dist: done ? '' : shortDist(placeOf(o)) };
      }) : [];
      const giver = qd.giver && NPCS[qd.giver] && NPCS[qd.giver].name ? tx('ui.from', [tx(NPCS[qd.giver].name)]) : '';
      return {
        id, title: tx(qd.title), kind: qd.kind || 'side', kindLabel: tx(qd.kind === 'main' ? 'ui.main' : 'ui.side'), giver, state: e.s, tracked: book.tracked === id,
        summary: tx(qd.summary), stage: s && s.text ? fill(tx(s.text)) : '', objectives: objs,
        stateLabel: e.s === 'done' ? tx('ui.done') : e.s === 'failed' ? tx('ui.failed') : '',
        log: book.log.filter((l) => l.q === id).slice(-8).map((l) => tx(l.k, l.a ? l.a.map(argOf) : null)),
      };
    });
    const groups = { world: [], people: [], places: [], dungeons: [] };
    for (const [k, c] of Object.entries(book.codex)) {
      if (CODEX[k]) groups[CODEX[k].group || 'world'].push({ id: k, title: tx(CODEX[k].title), text: tx(CODEX[k].text), t: c.t });
      else if (k.startsWith('dungeon:')) groups.dungeons.push({ id: k, title: codexTitle(k), text: tx(DUNGEON_CODEX[c.kind] || DUNGEON_CODEX.default), t: c.t });
    }
    const codex = Object.entries(groups).filter(([, v]) => v.length).map(([g, entries]) => ({ group: g, groupLabel: tx(`ui.group.${g}`), entries: entries.sort((a, b) => a.t - b.t) }));
    return { labels: L, quests, codex, sig: `${Q.ver}|${lang()}|${Math.round(book.t / 5)}` };
  }
  function drawJournal(force) { if (ui.open.journal) ui.drawJournal(journalData(), force); }
  function openJournal() {
    if (!ui.showJournal) return false;
    ui.showJournal(journalData());
    const doc = typeof document !== 'undefined' ? document : null;
    if (doc && doc.pointerLockElement && doc.exitPointerLock) doc.exitPointerLock();
    return true;
  }
  function closeJournal() { if (ui.hideJournal) ui.hideJournal(); }
  Q.openJournal = openJournal; Q.closeJournal = closeJournal;
  Q.modalOpen = () => !!Q.dlg || !!ui.open.journal;
  // Escape: the conversation first, then the journal (frontend.js asks before anything else)
  Q.takeEscape = () => {
    if (Q.dlg) { closeDialog(false); return true; }
    if (ui.open.journal) { closeJournal(); return true; }
    return false;
  };
  Q.journalLabel = () => tx('ui.journal');
  // the pack drawer (I): a Journal button
  if (dig && dig.renderDrawer && !dig.__quests) {
    dig.__quests = true;
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      const r = rd0(open);
      try {
        const grid = typeof document !== 'undefined' && $ && $('toolGrid');
        if (grid && grid.appendChild) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'qJournalBtn';
          b.style.cssText = 'grid-column:1/-1;margin-top:6px';
          b.textContent = tx('ui.journalBtn', [book.active().length]);
          b.onclick = (e) => { e.stopPropagation(); openJournal(); };
          grid.appendChild(b);
        }
      } catch (e) { Q.errors++; Q.lastError = e; }
      return r;
    };
  }

  // ---------------------------------------------------------------- tracker and markers
  function trackerData() {
    const id = book.tracked;
    if (!id || book.state(id) !== 'active') return null;
    const cur = book.current(id).filter((o) => !o.hidden && !o.optional);
    const lines = cur.slice(0, 2).map((o) => {
      const cnt = Math.max(1, o.count || 1);
      return { text: tx(o.text) + (cnt > 1 ? ` (${book.progress(id, o)}/${cnt})` : ''), dist: shortDist(placeOf(o)) };
    });
    if (!lines.length) return null;
    return { title: tx(QUESTS[id].title), lines };
  }
  const placeLabel = (pl) => {
    if (pl === 'hold' || pl === 'cairn' || pl === 'waystation') return tx(`ui.place.${pl}`);
    if (pl.startsWith('npc:')) { const def = NPCS[pl.slice(4)]; return def && def.name ? tx(def.name) : ''; }
    if (pl.startsWith('dungeon:keystone')) return tx('ui.place.keystone');
    if (pl.startsWith('dungeon:barrow')) return tx('ui.place.barrow');
    for (const f of Q.labelHooks) { try { const s = f(pl); if (s) return s; } catch (e) { Q.errors++; Q.lastError = e; } }   // ROADS hook
    return '';
  };
  function refreshMarks() {
    const list = book.markers(4);
    const out = [];
    for (const m of list) {
      const p = placePos(m.place);
      if (!p) continue;
      out.push({ x: p.x, y: p.y, z: p.z, label: placeLabel(m.place), tracked: m.tracked, q: m.q, place: m.place });
    }
    Q.mmarks = out;
    Q.cmarks = out.filter((m) => m.place !== 'waystation');   // the compass shows the waystation already (hud.js)
  }
  Q.compassMarks = () => Q.cmarks;
  // the world map (Tab): our marks after its own picture
  if (worldMap && worldMap.draw && !worldMap.__quests) {
    worldMap.__quests = true;
    const draw0 = worldMap.draw.bind(worldMap);
    worldMap.draw = (ctxObj) => {
      draw0(ctxObj);
      try {
        const c = worldMap.ctx, cv = worldMap.canvas;
        if (!c || !cv || !worldMap.open) return;
        if (worldMap.show && !worldMap.show('quests')) return;
        const Wd = cv.width, Ht = cv.height, D2 = 180 / Math.PI;
        for (const m of Q.mmarks) {   // POLISH: drawn for the map's view, the name laid out by the map, a diamond per quest (colour-blind safe)
          let x, y;
          if (worldMap.dirXY) { const p = worldMap.dirXY(m.x, m.y, m.z, [0, 0]); x = p[0]; y = p[1]; }
          else {
            const l = Math.hypot(m.x, m.y, m.z) || 1;
            const la = Math.asin(Math.max(-1, Math.min(1, m.y / l))) * D2, lo = Math.atan2(m.z, m.x) * D2;
            x = ((180 - lo) / 360) * Wd; y = ((90 - la) / 180) * Ht;
          }
          if (x < -20 || y < -20 || x > Wd + 20 || y > Ht + 20) continue;
          c.fillStyle = m.tracked ? '#ead096' : '#c9a45c'; if (worldMap.colour) c.fillStyle = worldMap.colour('quest');
          c.strokeStyle = m.tracked ? '#f6e6bd' : '#0c0f15'; c.lineWidth = m.tracked ? 2 : 1.5;
          c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 6, y); c.lineTo(x, y + 7); c.lineTo(x - 6, y); c.closePath(); c.fill(); c.stroke();
          const dd = Math.hypot(m.x - Q.pos.x, m.y - Q.pos.y, m.z - Q.pos.z);
          const t = `${m.label}${m.label ? ' · ' : ''}${dd < 1000 ? Math.round(dd) + ' m' : (dd / 1000).toFixed(1) + ' km'}`;
          if (worldMap.label) worldMap.label(t, x, y, { priority: m.tracked ? 90 : 70, color: '#f4e6c4', r: 8 });
          else { c.font = 'bold 10px system-ui, sans-serif'; c.textAlign = 'left'; c.fillStyle = '#f4e6c4'; c.fillText(t, x + 8, y - 6); }
        }
      } catch (e) { Q.errors++; Q.lastError = e; }
    };
  }
  if (typeof addEventListener === 'function') addEventListener('talveno:settings', () => { Q.ver++; if (Q.dlg) drawDialog(); drawJournal(true); });

  // ---------------------------------------------------------------- the frame (right after body.update)
  let slowT = 0, slowDt = 0, saveT = 0, siteT = 0, lastMode = null;
  function frame(io) {
    const fp = terrain && terrain.fp;
    if (!fp || !terrain.ready) return;
    Q.pos.copy(io.pos);
    const mode = isSurv() ? 'survival' : 'creative';
    if (fp !== Q.fp || mode !== Q.mode) {
      if (fp !== Q.fp) { dropPieces(); for (const n of Q.npcs.values()) removeAgent(n.a); Q.npcs.clear(); loadSites(fp); }
      loadFor(fp, mode);
      lastMode = mode;
    }
    if (pending.length) placeSome(8);
    // the conversation closes if you walk off (or they die)
    if (Q.dlg && (Q.dlg.a.dead || Q.dlg.a.pos.distanceTo(Q.pos) > TALK_KEEP_M)) closeDialog(false);
    // toasts, one at a time on the body's line
    toastT -= io.dt;
    if (toastT <= 0 && toastQ.length) { const m = toastQ.shift(); if (body && body.toast) body.toast(m); else if (dig && dig.toast) dig.toast(m); toastT = 3.4; }
    slowT += io.dt; slowDt += io.dt;
    if (slowT < 0.25) return;
    slowT = 0;
    const sdt = slowDt; slowDt = 0;
    // the Hold: placed once the waystation is; put back if something swept it away
    siteT -= sdt;
    if (siteT <= 0) {
      siteT = 1;
      if (!pending.length && (!Q.placed || (pieces.length && !wo.items.includes(pieces[0])))) ensureSites();
      hookDungeons();
    }
    // discoveries the book cannot see
    if (!book.codex.ithrax) book.unlock('ithrax');
    if (!book.flags.seen_hold && Q.sites && distTo('hold') < SEEN_HOLD_M) { book.flag('seen_hold'); book.unlock('stillwater'); }
    const wf = worldFlags();
    if (wf.has('fh.seal')) book.unlock('founders');
    if (wf.has('fh.lit')) book.unlock('waystation');
    if (wf.has('fh.note.soft') || heardTier() >= 1) book.unlock('choir');
    if (heardTier() >= 2) book.unlock('heard');
    if ((io.eclRed || 0) > 0.25) book.unlock('wink');
    book.tick(ctxObj, sdt);
    runOut(); showNews();
    npcTick();
    refreshMarks();
    ui.drawTracker && ui.drawTracker(trackerData());
    if (ui.open.journal) drawJournal(false);
    if (book.dirty) Q.ver++;
    saveT += sdt;
    if (saveT >= 2) { saveT = 0; if (book.dirty) book.save(storage, Q.fp, Q.mode); }
  }
  if (body && body.update && !body.__quests) {
    body.__quests = true;
    const up0 = body.update;
    body.update = (io) => {
      const r = up0(io);
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      try { if (io && io.pos) frame(io); } catch (e) { Q.errors++; Q.lastError = e; }
      Q.perfMs += ((typeof performance !== 'undefined' ? performance.now() : 0) - t0 - Q.perfMs) * 0.05;
      return r;
    };
  }

  // ---------------------------------------------------------------- the contract and debugging
  Q.start = (id) => { const ok = book.start(id); runOut(); showNews(); Q.ver++; return ok; };
  Q.state = (id) => book.state(id);
  Q.stage = (id) => book.stage(id);
  // onEvent(fn): fn({ type: 'started'|'stage'|'objective'|'done'|'failed'|'codex', id, stage, objective, entry }); returns an unsubscribe
  Q.onEvent = (fn) => { if (typeof fn !== 'function') return () => {}; listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; };
  Q.event = fire;                // push a game event into the book (QUESTS.md: event shapes)
  Q.placeSites = placeSites;
  Q.siteInfo = () => (Q.sites ? { hold: Q.sites.hold, cairn: Q.sites.cairn, holdPos: placePos('hold'), cairnPos: placePos('cairn') } : null);
  Q.talk = (id) => { const n = Q.npcs.get(id); return n && n.a ? openDialog(n.a) : false; };
  Q.reply = reply;
  Q.dialog = () => (Q.dlg ? { npc: Q.dlg.id, node: Q.dlg.node, replies: repliesOf(Q.dlg.tree, Q.dlg.node, condCtx()).map((r) => tx(r.text)) } : null);
  Q.perf = () => ({ ms: +Q.perfMs.toFixed(4), active: book.active().length, npcs: Q.npcs.size, pieces: pieces.length, errors: Q.errors });
  Q.resetPlanet = () => { book.reset(); book.save(storage, Q.fp, Q.mode); };
  Q._frame = frame; Q._journal = journalData; Q._tracker = trackerData;
  Q.tx = tx; Q.fmt = fmt;
  if (typeof window !== 'undefined') window.__quests = Q;
  return Q;
}
