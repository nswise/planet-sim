// ROADS (slice 3): the Founder Roads in the running game. The pure core is
// roadmath.js (the graph, paths, journeys, events, craters, the host, bounties,
// the save); every word is in roads.text.js (English and French). ROADS.md.
//
// What it does:
//   - builds the road network over the waystations of window.__atlas (read
//     guarded; a fallback lattice when there is no atlas) and the story places,
//     a slice a frame (~2 ms), cached per planet in localStorage;
//   - near the player: a faint worn path on the ground along the roads (a ground
//     overlay texture, groundoverlay.js tRoad) and a Founder road-stone every 2 km;
//   - E on a waystation's cold hearth with 0.5 kg of dry wood relights it (the
//     atlas builds the shell; firsthour.js owns the starting one): it joins your
//     roads, and you wake there after a fall; E on a lit hearth opens the
//     waystation's road map: the lit waystations you can reach, with the road's
//     length, days at a walking pace, food and danger;
//   - journeys: a short screen shows the road passing day by day (the game clock
//     moves, the body eats from the pack and tires, never past its warnings, the
//     music plays the road); each day may roll an event from the regions crossed
//     (an ambush, a ringfall crater, a lost traveller, the Wink, a Heard
//     procession, a carter); some put you in the world at that spot, and the world
//     map (Tab) takes you back on the road; arriving puts you at the destination;
//   - world events: ringfall craters fall every few game days on the Watched side
//     (shown on the map once seen or heard of; near you, a bowl carved into the
//     voxel ground with star-iron to take), and the Heard's host marches along the
//     roads towards the Nailhead, raising danger where it passes;
//   - bounties: notices on settlement boards (atlas villages, and the Wardens'
//     at waystations), each naming a place and a reward; a taken notice becomes a
//     quest (window.__quests.registerQuest) with markers; folk tell rumours.
//
// The atlas (window.__atlas, another module; read guarded, never required): its
// waystations are the road's nodes, its provinces give danger, its settlements'
// boards carry the notices. Where it offers them, hearth(id) and respawnAt(id) say
// where its ward-hearth and wake spot stand, setHearthLit(id) shows the hearth lit,
// and its board is found through boardAt(id) (or its built items); E on that board is
// ours (we wrap E again if the atlas wrapped it after us) and boardFor(id) gives its
// own read-only panel the notes. With no atlas: a fallback lattice of waystations.
//
// Hooks: wraps body.update (its frame runs right after the body's), body.timeSkip
// (the journey's game hours), body.hurt (nothing hurts you on the journey screen),
// survival.pickup (E, first), worldMap.draw and setOpen, the quests' modalOpen and
// takeEscape, placeHooks / labelHooks / loadHooks (quests.js ROADS hook), factions'
// talkHook (rumours, after the named people). main.js: one import and one install
// line (ROADS hook). world.html: one CSS block (ROADS hook). No new key.

import * as THREE from 'three';
import { R } from './planet.js';
import {
  GAME, DAY_H, R_KM, dot, norm, arcKm, latLonOf, slerp, hashStr, rng, fallbackNodes, networkBuilder, nodeList, netSignature,
  packNetwork, unpackNetwork, shortestFrom, pathTo, reachable, journeyEdgeOk, pointAlong, journeyPlan, dayForBody, dayKcal,
  rollDay, daySeed, cratersBy, craterBowl, hostRoute, hostAt, makeBounties, bountyQuest, RoadsSave, netCacheKey, edgeId,
  PANDOLF_ETA, HOST_KM_DAY,
} from './roadmath.js';
import { TEXT } from './roads.text.js';
import { textOf } from './questmath.js';
import { findTarget, eastNorth, bearingWord } from './firsthourmath.js';
import { HEARTH_FUEL_KG } from './firsthourmath.js';
import { FOODS, isFood, REST_SCALE } from './bodymath.js';
import { factionOf } from './factionmath.js';
import { heardMeter, watchedShare } from './heard.js';
import { MineralId, MINERALS } from './minerals.js';
import { OUTCROP } from './outcrops.js';
import { groundOverlay, ROAD_N, ROAD_CELL } from './groundoverlay.js';
import { WORKER_OPS } from './edits.js';
import { CH } from './mesher.js';
import { STORY_PLACES } from './storyplaces.js';

const ID_PREFIX = 'fh:r:';          // firsthour.js keeps 'fh:' ids out of the builder and the save
const NEAR_NODE_M = 400;            // you are "at" a waystation within this
const HEARTH_SEARCH_M = 40;         // an atlas-built hearth (warden_ash_ring / fire pit) this near the node
const OWN_HEARTH_M = 600, OWN_HEARTH_OFF_M = 1500;
const BOARD_NEAR_M = 400;
const BOARD_KINDS = new Set(['village', 'archive', 'shrine', 'camp']);   // atlas settlements with a notice board (settlemath.js)
const STONE_KM = 2, STONE_NEAR_M = 1600, STONE_MAX = 48;
const OVERLAY_MOVE_M = 110, OVERLAY_ROAD_M = 600;
const DAY_REAL_S = 1.25;            // a day on the journey screen
const RESUME_KM = 3;                // walk this far from where an event left you and the journey is over
const CRATER_NEAR_M = 650, CRATER_SEEN_KM = 6;
const CRATER_OP_BASE = 2e-4;        // edit op ids under the dungeons' (1e-3 +) and every dig's (1 +): they carve first
const LUMP_REACH = 2.4;
const ESCORT_FOLLOW_M = 5;
const FOOT_JUMP_M = 1500;           // more than this in a quarter second is a jump, not travel
const FOOT_SHARE = 0.6;             // a road counts as walked when this much of its length was covered
const W = () => (typeof window !== 'undefined' ? window : {});

export function installRoads(d) {
  const { $, terrain, scene, worldObjects: wo, PREFABS, livingWorld: lw, survival, body, dig, firstHour, worldMap, pos } = d;
  if (typeof window !== 'undefined' && window.__roads) return window.__roads;
  const storage = d.storage !== undefined ? d.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const pack = dig && dig.pack;
  const S = new RoadsSave();
  const RD = {
    save: S, fp: null, net: null, netSig: null, building: null, buildMs: 0, source: 'none', perfMs: 0, errors: 0, lastError: null,
    jr: null, open: null, listeners: [], nearNode: -1, target: null, overlayMs: 0, version: 0, t: 0,   // t: seconds of play (frames)
    footKm: 0, footPrev: new THREE.Vector3(),
  };
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const lang = () => { const fe = W().__frontEnd; return (fe && fe.settings && fe.settings.lang) || 'en'; };
  const tx = (k, a) => textOf(TEXT, k, lang(), a);
  const fmtKm = (km) => { const s = km < 10 ? km.toFixed(1) : String(Math.round(km)); return lang() === 'fr' ? s.replace('.', ',') : s; };
  const kmWords = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : tx('km', [fmtKm(km)]));
  const emit = (ev) => { for (const fn of RD.listeners.slice()) { try { fn(ev); } catch (e) { RD.errors++; RD.lastError = e; } } };
  const toastQ = [];
  let toastT = 0;
  const toast = (m) => { if (m && toastQ.length < 6) toastQ.push(m); };
  const wrap = (fn) => (...a) => { try { return fn(...a); } catch (e) { RD.errors++; RD.lastError = e; return undefined; } };

  // ---------------------------------------------------------------- the ground
  const tmpW = [0, 0];
  const groundAt = (dir) => terrain.groundHeight(dir[0], dir[1], dir[2]);
  const isLand = (dir) => { terrain.groundWater(dir[0], dir[1], dir[2], tmpW); return tmpW[0] >= tmpW[1] - 0.5; };
  const vAt = (dir, h) => new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(R + h);
  const unitOf = (p) => { const l = Math.hypot(p.x, p.y, p.z) || 1; return [p.x / l, p.y / l, p.z / l]; };
  const atlas = () => { const A = W().__atlas; return A && typeof A.places === 'function' ? A : null; };
  const seedOf = () => hashStr(String(RD.fp || 'talveno'));

  // ---------------------------------------------------------------- the save
  function loadFor(fp) {
    if (RD.fp === fp) return;
    if (RD.fp && S.dirty) S.save(storage, RD.fp);
    RD.fp = fp;
    S.load(storage, fp);
    RD.net = null; RD.netSig = null; RD.building = null; RD.source = 'none';
    RD.craterCache = new Map(); RD.extraCraters = null; RD.hostRoute = null;
    dropAll();
    registerBounties();
    RD.version++;
  }
  const saveNow = () => { if (RD.fp) S.save(storage, RD.fp); };

  // ---------------------------------------------------------------- the network
  function startInfo() { return firstHour && firstHour.siteInfo ? firstHour.siteInfo() : null; }
  function wantedNodes() {
    const A = atlas();
    let ways = null;
    if (A) {
      try {
        const all = A.places({ kind: 'waystation' }) || [];
        ways = all.filter((p) => p && p.kind === 'waystation' && Array.isArray(p.dir));
      } catch (e) { RD.errors++; RD.lastError = e; ways = null; }
    }
    const info = startInfo();
    if (!ways || !ways.length) {
      if (!info || !Array.isArray(info.dir)) return null;                 // wait for the first waystation
      ways = fallbackNodes(seedOf(), isLand).filter((n) => arcKm(n.dir, info.dir) > GAME.FALLBACK_SPACING_KM * 0.45);
      ways.forEach((n, i) => { n.name = fallbackName(seedOf(), i); });
      RD.source = 'fallback';
    } else RD.source = 'atlas';
    if (!ways.some((w) => w.id === 'waystation_start')) {
      if (!info || !Array.isArray(info.dir)) return null;
      ways = [{ id: 'waystation_start', kind: 'waystation', dir: info.dir, name: null }, ...ways];
    }
    return nodeList(ways, STORY_PLACES);
  }
  function startBuild() {
    const nodes = wantedNodes();
    if (!nodes) return false;
    const sig = netSignature(nodes);
    if (RD.netSig === sig && (RD.net || RD.building)) return true;
    RD.netSig = sig;
    // the cache first
    try {
      const o = JSON.parse((storage && storage.getItem(netCacheKey(RD.fp))) || 'null');
      const net = unpackNetwork(o, nodes, sig);
      if (net) { setNet(net); return true; }
    } catch { /* rebuild */ }
    RD.building = { gen: networkBuilder({ waystations: nodes.filter((n) => n.kind === 'waystation'), story: nodes.filter((n) => n.kind === 'story').map((n) => STORY_PLACES.find((p) => p.id === n.id) || n), isLand }), sig, ms: 0, t0: now() };
    return true;
  }
  function stepBuild(budgetMs) {
    const b = RD.building;
    if (!b) return;
    const t0 = now();
    let r;
    do { r = b.gen.next(); } while (!r.done && now() - t0 < budgetMs);
    const sl = now() - t0;
    b.ms += sl;
    RD.buildMaxMs = Math.max(RD.buildMaxMs || 0, sl);
    if (!r.done) return;
    RD.building = null;
    RD.buildMs = b.ms;
    setNet(r.value);
    try { if (storage) storage.setItem(netCacheKey(RD.fp), JSON.stringify(packNetwork(r.value, b.sig))); } catch { /* full */ }
  }
  function setNet(net) {
    RD.net = net;
    RD.netVer = (RD.netVer || 0) + 1;
    RD.hostRoute = null;
    RD.nodePos = new Map();
    RD.boards = null;
    RD.netCache = null;
    RD.version++;
    emit({ type: 'network_ready', nodes: net.nodes.length, edges: net.edges.length });
  }
  const NAME_A = ['Ash', 'Cold', 'Grey', 'Iron', 'Lamp', 'Stone', 'Wind', 'Hollow', 'Salt', 'Thorn', 'Ember', 'Mere', 'Raven', 'Bell', 'Black', 'White', 'Long', 'High', 'Elder', 'Wan', 'Bitter', 'Tallow', 'Rime', 'Nail'];
  const NAME_B = ['ford', 'mark', 'hearth', 'watch', 'gate', 'cross', 'stead', 'fell', 'moor', 'brook', 'barrow', 'reach', 'well', 'stair', 'post', 'cairn'];
  function fallbackName(seed, i) { const r = rng(seed ^ (i * 2654435761)); return `${NAME_A[Math.floor(r() * NAME_A.length)]}${NAME_B[Math.floor(r() * NAME_B.length)]}`; }
  const nodeName = (n) => {
    if (!n) return '';
    if (n.id === 'waystation_start') return n.name || tx('startName');
    return n.name || n.id;
  };
  const nodeById = (id) => { const i = RD.net ? RD.net.index.get(id) : undefined; return i === undefined ? null : RD.net.nodes[i]; };
  const isLit = (id) => S.lit.has(id);
  function nodePos(i) {
    let p = RD.nodePos.get(i);
    if (!p) { const n = RD.net.nodes[i]; p = vAt(n.dir, groundAt(n.dir)); RD.nodePos.set(i, p); }
    return p;
  }

  // ---------------------------------------------------------------- hearths
  // The starting waystation's hearth is firsthour.js's; an atlas waystation's is a
  // warden_ash_ring / warden_fire_pit the atlas placed near the node (or at
  // place.hearth); with none, we put our own down when you come near.
  const hearths = new Map();          // node idx -> { pos: Vector3, own: inst | null, lit: inst | null, atlasInst }
  function hearthOf(i) {
    const n = RD.net.nodes[i];
    if (n.kind !== 'waystation') return null;
    let h = hearths.get(i);
    if (h && h.pos) return h;
    if (!h) { h = { pos: null, own: null, lit: null, atlasInst: null, searched: -1e9 }; hearths.set(i, h); }
    if (n.id === 'waystation_start') {
      const it = firstHour && firstHour.items ? firstHour.items.find((x) => x.kind === 'hearth') : null;
      h.pos = it ? it.pos.clone() : (firstHour && firstHour.respawn ? firstHour.respawn.clone() : null);
      h.start = true;
      return h.pos ? h : null;
    }
    if (Array.isArray(n.hearth) && n.hearth.length === 3) { h.pos = vAt(norm(n.hearth), groundAt(norm(n.hearth)) + 0.3); return h; }
    // the atlas's own word for where its ward-hearth stands (atlas.js hearth(id): built shells only)
    const A = atlas();
    if (A && typeof A.hearth === 'function') {
      try {
        const v = A.hearth(n.id);
        if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) { h.pos = new THREE.Vector3(v.x, v.y, v.z); h.atlasOwned = true; return h; }
      } catch (e) { RD.errors++; RD.lastError = e; }
    }
    // look for the atlas's hearth piece (not too often: every 2 s of play)
    const t = RD.t;
    if (t - h.searched > 2 && wo && wo.items) {
      h.searched = t;
      const c = nodePos(i);
      let best = null, bd = HEARTH_SEARCH_M * HEARTH_SEARCH_M;
      for (const it of wo.items) {
        if (it.roadsOwn || (it.prefab !== 'warden_ash_ring' && it.prefab !== 'warden_fire_pit' && it.prefab !== 'stone_fire_pit')) continue;
        const dd = it.pos.distanceToSquared(c);
        if (dd < bd) { bd = dd; best = it; }
      }
      if (best) { h.atlasInst = best; h.pos = best.pos.clone().addScaledVector(best.pos.clone().normalize(), 0.3); return h; }
    }
    return null;
  }
  function placeOwnHearth(i, lit) {
    const n = RD.net.nodes[i];
    let h = hearths.get(i);
    if (!h) { h = { pos: null, own: null, lit: null, atlasInst: null, searched: RD.t }; hearths.set(i, h); }
    if (h.start || h.atlasInst || h.atlasOwned || (Array.isArray(n.hearth))) return h;
    const want = lit ? (PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit') : 'warden_ash_ring';
    if (h.own && h.own.prefab === want) return h;
    if (h.own) removeOwn(h.own);
    const p = vAt(n.dir, groundAt(n.dir) - 0.05);
    const inst = wo && PREFABS && PREFABS[want] ? wo.place(want, p, 0, { save: false, id: `${ID_PREFIX}hearth:${n.id}` }) : null;
    if (inst) { inst.roadsOwn = true; inst.authored = true; h.own = inst; if (wo.syncClearZones) wo.syncClearZones(); }
    h.pos = p.clone().addScaledVector(p.clone().normalize(), 0.3);
    return h;
  }
  function removeOwn(inst) {
    if (!inst || !wo) return;
    const i = wo.items.indexOf(inst);
    if (i >= 0) { wo.items.splice(i, 1); if (wo.root) wo.root.remove(inst.mesh); }
  }
  // the atlas's cold ring: show it lit (hide the ring, our fire pit over it)
  function showLit(i) {
    const h = hearths.get(i);
    if (!h || h.start) return;
    if (h.atlasInst || h.atlasOwned) {
      const A = atlas();
      let done = false;
      const fn = A && (typeof A.setHearthLit === 'function' ? A.setHearthLit : typeof A.setLit === 'function' ? A.setLit : null);
      if (fn) { try { done = !!fn.call(A, RD.net.nodes[i].id, true); } catch (e) { RD.errors++; RD.lastError = e; } }
      if (done) h.litShown = true;
      if (!h.atlasInst) return;
      if (!done && h.atlasInst.prefab === 'warden_ash_ring' && !h.lit) {
        if (h.atlasInst.mesh) h.atlasInst.mesh.visible = false;
        const want = PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit';
        const inst = wo.place(want, h.atlasInst.pos, h.atlasInst.yaw || 0, { save: false, id: `${ID_PREFIX}lit:${RD.net.nodes[i].id}` });
        if (inst) { inst.roadsOwn = true; inst.authored = true; h.lit = inst; if (wo.syncClearZones) wo.syncClearZones(); }
      }
    } else placeOwnHearth(i, true);
  }
  function dropHearth(i) {
    const h = hearths.get(i);
    if (!h) return;
    if (h.own) removeOwn(h.own);
    if (h.lit) removeOwn(h.lit);
    if (h.atlasInst && h.atlasInst.mesh) h.atlasInst.mesh.visible = true;
    hearths.delete(i);
  }
  function timberKg() { let s = 0; for (const it of Object.values(pack.items)) if (it && it.kind === 'timber') s += it.kg; return s; }
  function takeKind(kind, kg) {
    for (const [id, it] of Object.entries(pack.items)) {
      if (kg <= 1e-9) break;
      if (!it || it.kind !== kind) continue;
      const t = Math.min(it.kg, kg);
      it.kg -= t; kg -= t;
      if (it.kg <= 1e-6) delete pack.items[id];
    }
    pack.dirty = true;
  }
  function light(i, free = false) {
    const n = RD.net.nodes[i];
    if (!n || n.kind !== 'waystation' || isLit(n.id)) return false;
    if (n.id === 'waystation_start') return false;                       // firsthour.js lights that one
    const surv = isSurv();
    if (surv && !free) {
      if (timberKg() < HEARTH_FUEL_KG - 1e-6) { toast(tx('noWood', [HEARTH_FUEL_KG])); return 'nowood'; }
      takeKind('timber', HEARTH_FUEL_KG);
      if (dig.renderDrawer) dig.renderDrawer();
    }
    S.lit.add(n.id); S.dirty = true;
    showLit(i);
    const h = hearths.get(i);
    const wake = wakeAt(i, h);
    if (surv && body && body.run && wake) { body.run.setHearth(wake); if (body.run.save) body.run.save(); }
    toast(tx(surv ? 'lit' : 'litCreative', [nodeName(n)]));
    S.lastNode = n.id;
    RD.netCache = null; RD.version++;
    emit({ type: 'lit', id: n.id });
    saveNow();
    return true;
  }

  // where you wake after a fall once this hearth is yours: the atlas's spot in its shell, or beside the hearth
  function wakeAt(i, h) {
    const A = atlas();
    if (A && typeof A.respawnAt === 'function') {
      try { const v = A.respawnAt(RD.net.nodes[i].id); if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) return new THREE.Vector3(v.x, v.y, v.z); } catch (e) { RD.errors++; RD.lastError = e; }
    }
    return h && h.pos ? h.pos.clone().addScaledVector(h.pos.clone().normalize(), 1.2) : null;
  }

  // ---------------------------------------------------------------- what is where (for the panels and the events)
  function regionAt(dir, extra = {}) {
    const A = atlas();
    let reg = null;
    if (A && typeof A.provinceAt === 'function') { try { reg = A.provinceAt(dir); } catch (e) { RD.errors++; RD.lastError = e; } }
    const watched = reg && Number.isFinite(reg.watched) ? reg.watched : watchedShare(dir[0]);
    let tier = reg && Number.isFinite(reg.tier) ? reg.tier : null;
    if (tier == null) {   // no atlas: by distance from the start, and the Far Side
      const info = startInfo(), sd = info && Array.isArray(info.dir) ? info.dir : [0.86, 0.47, -0.25];
      tier = Math.round(1 + 8 * Math.pow(Math.min(1, arcKm(dir, sd) / (Math.PI * R_KM)), 0.8) + (1 - watched) * 1.5);
    }
    const host = hostNow();
    const hostKm = host && host.onRoad ? arcKm(dir, host.dir) : Infinity;
    if (hostKm < GAME.HOST_NEAR_KM) tier += 2 * (1 - hostKm / GAME.HOST_NEAR_KM);
    tier = Math.max(1, Math.min(10, Math.round(tier)));
    return { tier, watched, far: watched < 0.5, biome: reg && reg.biome, name: reg && reg.name, provinceId: reg && reg.id, hostKm, wink: watched > 0.5 ? DAY_H / 60.35 : 0, settlementKm: extra.settlementKm };
  }
  const dangerWord = (t) => tx(`danger.${t <= 2 ? 0 : t <= 4 ? 1 : t <= 7 ? 2 : 3}`);
  function hostNow() {
    if (!RD.net) return null;
    if (!RD.hostRoute) RD.hostRoute = hostRoute(RD.net) || false;
    if (!RD.hostRoute) return null;
    const o = S.host || {};
    return hostAt(RD.net, RD.hostRoute, S.day, { startDay: o.startDay, kmDay: o.kmDay });
  }
  function nearestNode(dir, kind = 'waystation', maxKm = Infinity) {
    if (!RD.net) return -1;
    let best = -1, bd = -2;
    for (let i = 0; i < RD.net.nodes.length; i++) {
      const n = RD.net.nodes[i];
      if (kind && n.kind !== kind) continue;
      const c = dot(dir, n.dir);
      if (c > bd) { bd = c; best = i; }
    }
    if (best >= 0 && arcKm(dir, RD.net.nodes[best].dir) > maxKm) return -1;
    return best;
  }
  function bearingFrom(a, b) { const en = eastNorth(a, b, R); return tx(`bearing.${bearingWord(en.east, en.north)}`); }

  // ---------------------------------------------------------------- the panels (DOM; in node they only keep state)
  const doc = typeof document !== 'undefined' && document.createElement && document.body ? document : null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let panel = null, promptEl = null;
  if (doc) {
    panel = doc.getElementById('rdPanel') || doc.createElement('div');
    panel.id = 'rdPanel';
    if (!panel.parentNode && doc.body.appendChild) doc.body.appendChild(panel);
    const stop = (e) => e.stopPropagation();
    if (panel.addEventListener) { panel.addEventListener('mousedown', stop); panel.addEventListener('click', onPanelClick); panel.addEventListener('wheel', stop, { passive: true }); }
    promptEl = doc.getElementById('rdPrompt') || doc.createElement('div');
    promptEl.id = 'rdPrompt';
    if (!promptEl.parentNode && doc.body.appendChild) doc.body.appendChild(promptEl);
  }
  const actions = new Map();          // data-a id -> fn (rebuilt with each panel)
  function onPanelClick(e) {
    e.stopPropagation();
    let el = e.target;
    for (let k = 0; el && k < 4 && !(el.dataset && el.dataset.a); k++) el = el.parentNode;
    const a = el && el.dataset && el.dataset.a;
    if (a && actions.has(a)) wrap(actions.get(a))();
  }
  function showPanel(kind, html) {
    RD.open = kind;
    if (panel) {
      panel.className = `open rd-${kind}`;
      panel.innerHTML = html;
      if (kind === 'map') drawMapCanvas();
    }
    const dc = doc && doc.pointerLockElement && doc.exitPointerLock;
    if (dc) doc.exitPointerLock();
  }
  function closePanel() {
    if (RD.open === 'journey' && RD.jr && RD.jr.phase !== 'done') return false;   // the road is walked to its end or an event
    RD.open = null;
    actions.clear();
    if (panel) { panel.className = ''; panel.innerHTML = ''; }
    const c = d.renderer && d.renderer.domElement;
    if (c && c.requestPointerLock) { try { const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not now */ } }
    return true;
  }
  RD.closePanel = closePanel;
  let actN = 0;
  const act = (fn) => { const k = `a${actN++}`; actions.set(k, fn); return k; };

  // ---------------------------------------------------------------- the waystation's map
  function foodCarried() {
    if (!pack) return { kg: 0, kcal: 0, list: [] };
    let kg = 0, kcal = 0;
    const list = [];
    for (const [id, it] of Object.entries(pack.items)) {
      if (!it || !isFood(id) || !(it.kg > 1e-6)) continue;
      const f = FOODS[id];
      kg += it.kg; kcal += it.kg * f.kcalPerKg * (f.raw || 1);
      list.push({ id, kg: it.kg, kcalPerKg: f.kcalPerKg, portion: f.portion, raw: f.raw, name: f.name });
    }
    return { kg, kcal, list };
  }
  function destinations(fromIdx) {
    const net = RD.net;
    const walked = S.walked, lit = new Set(S.lit);
    const list = reachable(net, fromIdx, lit, walked);
    const packKg = pack ? pack.totalKg || 0 : 0;
    return list.map((r) => {
      const plan = journeyPlan(net, r.path, { packKg, regionAt: (dir) => regionAt(dir) });
      return { ...r, plan, name: nodeName(net.nodes[r.idx]), lit: isLit(r.id) };
    });
  }
  function coldNear(fromIdx) {   // unlit waystations one or two roads away
    const net = RD.net, out = [];
    const sp = shortestFrom(net, fromIdx, (e) => e.kind !== 'spur');
    for (let i = 0; i < net.nodes.length; i++) {
      const n = net.nodes[i];
      if (n.kind !== 'waystation' || isLit(n.id) || !Number.isFinite(sp.dist[i]) || sp.dist[i] > 900) continue;
      out.push({ i, km: sp.dist[i], name: nodeName(n), bearing: bearingFrom(net.nodes[fromIdx].dir, n.dir) });
    }
    return out.sort((a, b) => a.km - b.km).slice(0, 4);
  }
  function openMap(fromIdx) {
    if (!RD.net) return false;
    actions.clear();
    const n = RD.net.nodes[fromIdx];
    RD.mapFrom = fromIdx;
    const dests = destinations(fromIdx).slice(0, 12);
    const food = foodCarried();
    const surv = isSurv();
    RD.lastDests = dests;
    const rows = dests.map((x) => {
      const go = act(() => startJourney(fromIdx, x.idx));
      const need = x.plan.rationKg;
      return `<tr><td class="rdName">${esc(x.name)}</td><td>${esc(kmWords(x.plan.km))}</td><td>${x.plan.nDays}</td>`
        + `<td class="${surv && need > food.kg ? 'rdWarn' : ''}">${surv ? esc(tx('map.foodKg', [fmtKm(need)])) : '–'}</td>`
        + `<td class="rdDanger t${Math.min(3, Math.floor((x.plan.dangerMax - 1) / 2.5))}">${esc(dangerWord(x.plan.dangerMax))}</td>`
        + `<td><button type="button" data-a="${go}">${esc(tx('map.go'))}</button></td></tr>`;
    }).join('');
    const cold = coldNear(fromIdx).map((c) => `<li>${esc(c.name)} · ${esc(kmWords(c.km))} ${esc(c.bearing)}</li>`).join('');
    const close = act(() => closePanel());
    showPanel('map', `<div class="rdBox"><div class="rdHead"><h2>${esc(nodeName(n))}</h2><div class="rdSub">${esc(tx('map.sub'))}</div></div>`
      + `<div class="rdMapBody"><canvas class="rdCanvas" width="360" height="360"></canvas><div class="rdList">`
      + (dests.length ? `<table class="rdTable"><tr><th>${esc(tx('map.dest'))}</th><th>${esc(tx('map.dist'))}</th><th>${esc(tx('map.days'))}</th><th>${esc(tx('map.food'))}</th><th>${esc(tx('map.danger'))}</th><th></th></tr>${rows}</table>` : `<p class="rdNone">${esc(tx('map.none'))}</p>`)
      + `<p class="rdFood">${surv ? esc(tx('map.foodHave', [fmtKm(food.kg)])) : esc(tx('map.creative'))}</p>`
      + (cold ? `<h4>${esc(tx('map.cold'))}</h4><ul class="rdCold">${cold}</ul>` : '')
      + `<p class="rdLegend">${esc(tx('map.legend'))}</p></div></div>`
      + `<div class="rdFoot"><button type="button" data-a="${close}">${esc(tx('map.close'))}</button></div></div>`);
    return true;
  }
  // a small azimuthal map of the roads around the waystation (1,600 km across)
  function drawMapCanvas() {
    if (!panel || !panel.querySelector || !RD.net || RD.mapFrom == null) return;
    const cv = panel.querySelector('.rdCanvas');
    const c = cv && cv.getContext ? cv.getContext('2d') : null;
    if (!c) return;
    const net = RD.net, o = net.nodes[RD.mapFrom].dir, Wd = cv.width, Ht = cv.height, span = 1800;
    const up = o, ref = Math.abs(up[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
    const e = norm([ref[1] * up[2] - ref[2] * up[1], ref[2] * up[0] - ref[0] * up[2], ref[0] * up[1] - ref[1] * up[0]]);
    const nn = [up[1] * e[2] - up[2] * e[1], up[2] * e[0] - up[0] * e[2], up[0] * e[1] - up[1] * e[0]];
    const xy = (dd) => { const km = arcKm(o, dd), x = dot(dd, e), y = dot(dd, nn), l = Math.hypot(x, y) || 1; return [Wd / 2 + (x / l) * (km / span) * Wd, Ht / 2 - (y / l) * (km / span) * Ht]; };
    c.fillStyle = 'rgba(12,11,9,0.9)'; c.fillRect(0, 0, Wd, Ht);
    c.strokeStyle = 'rgba(201,164,92,0.18)'; c.lineWidth = 1;
    for (const rk of [300, 600, 900]) { c.beginPath(); c.arc(Wd / 2, Ht / 2, (rk / span) * Wd, 0, Math.PI * 2); c.stroke(); }
    const vis = (dd) => arcKm(o, dd) < span * 0.75;
    for (const ed of net.edges) {
      const a = net.nodes[ed.a], b = net.nodes[ed.b];
      if (!vis(a.dir) && !vis(b.dir)) continue;
      const litE = isLit(a.id) && isLit(b.id), walked = S.walked.has(ed.id);
      c.strokeStyle = litE ? '#c9a45c' : walked ? 'rgba(201,164,92,0.55)' : ed.kind === 'spur' ? 'rgba(212,99,58,0.5)' : 'rgba(188,174,143,0.28)';
      c.lineWidth = litE ? 2 : 1;
      c.setLineDash && c.setLineDash(ed.kind === 'causeway' ? [4, 3] : []);
      const p = xy(a.dir), q = xy(b.dir);
      c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
    }
    c.setLineDash && c.setLineDash([]);
    for (const n of net.nodes) {
      if (!vis(n.dir)) continue;
      const [x, y] = xy(n.dir);
      if (n.kind === 'story') { c.fillStyle = '#d4633a'; c.fillRect(x - 3, y - 3, 6, 6); continue; }
      c.beginPath(); c.arc(x, y, isLit(n.id) ? 3.5 : 2.5, 0, Math.PI * 2);
      if (isLit(n.id)) { c.fillStyle = '#ead096'; c.fill(); } else { c.strokeStyle = '#877c67'; c.stroke(); }
    }
    c.strokeStyle = '#f4e6c4'; c.lineWidth = 1.5; c.beginPath(); c.arc(Wd / 2, Ht / 2, 6, 0, Math.PI * 2); c.stroke();
  }

  // ---------------------------------------------------------------- journeys
  // RD.jr: { from, to, path, plan, day, t, phase ('walk' | 'event' | 'arrive' | 'done'), log, ev, startH, skipS }
  function canJourney(fromIdx, toIdx) {
    if (!RD.net) return { ok: false, reason: 'no-network' };
    const net = RD.net, from = net.nodes[fromIdx], to = net.nodes[toIdx];
    if (!from || !to) return { ok: false, reason: 'unknown' };
    if (to.kind !== 'waystation') return { ok: false, reason: 'not-a-waystation' };
    if (!isLit(from.id)) return { ok: false, reason: 'start-not-lit' };
    const sp = shortestFrom(net, fromIdx, journeyEdgeOk(net, new Set(S.lit), S.walked));
    const path = pathTo(net, sp, fromIdx, toIdx);
    if (!path) return { ok: false, reason: 'unreachable' };
    const plan = journeyPlan(net, path, { packKg: pack ? pack.totalKg || 0 : 0, regionAt: (dir) => regionAt(dir) });
    return { ok: true, path, plan };
  }
  function startJourney(fromIdx, toIdx, resumeDay = 0, startH = null) {
    const c = canJourney(fromIdx, toIdx);
    if (!c.ok) return c;
    const net = RD.net;
    RD.jr = {
      from: fromIdx, to: toIdx, path: c.path, plan: c.plan, day: resumeDay, t: 0, phase: 'walk', log: [], ev: null,
      startH: startH == null ? S.gameH : startH, skipS: 0, spawned: [],
    };
    S.journey = null; S.dirty = true;
    if (resumeDay > 0) RD.jr.log.push(tx('j.day', [resumeDay + 1, c.plan.nDays]));
    const M = W().__music;
    if (M && M.play) { try { M.play('journey'); } catch { /* no such cue */ } }
    emit({ type: 'journey_start', from: net.nodes[fromIdx].id, to: net.nodes[toIdx].id, days: c.plan.nDays, km: c.plan.km });
    drawJourney(true);
    return { ok: true, plan: c.plan, path: c.path.nodes.map((i) => net.nodes[i].id) };
  }
  function dayDir(jr, day) {
    const km = jr.plan.km, nd = jr.plan.nDays;
    return pointAlong(RD.net, jr.path, Math.min(km, ((day + 0.5) / nd) * km), [0, 0, 0]);
  }
  function finishDay(jr) {
    const net = RD.net, nd = jr.plan.nDays, d0 = jr.day;
    const frac = d0 < nd - 1 ? 1 : Math.max(0.1, jr.plan.days - (nd - 1));
    const kmToday = Math.min(jr.plan.km - (d0 / nd) * jr.plan.km, jr.plan.km / nd);
    const at = dayDir(jr, d0);
    const reg = regionAt(at.dir);
    const e = net.edges[at.edge];
    const parts = [tx('j.walk', [d0 + 1, fmtKm(kmToday), `${reg.name ? reg.name + ', ' : ''}${tx('j.region', [dangerWord(reg.tier)])}`])];
    if (e && e.kind === 'causeway' && (!jr.lastEdge || jr.lastEdge !== at.edge)) parts.push(tx('j.causeway'));
    jr.lastEdge = at.edge;
    // the body: food from the pack, the day's walk tiring you (Survival)
    if (isSurv() && body && body.state) {
      const s = body.state, food = foodCarried();
      const walkH = frac * ROAD_KM_H();
      const kcal = dayKcal(pack.totalKg || 0, walkH, e && e.kind === 'causeway' ? PANDOLF_ETA.causeway : PANDOLF_ETA.road);
      const r = dayForBody({ food: s.food, fatigue: s.fatigue }, food.list.map((f) => ({ ...f })), kcal, walkH, pack.totalKg || 0);
      for (const x of r.eaten) {
        const it = pack.items[x.id];
        if (!it) continue;
        it.kg -= x.kg; if (it.kg <= 1e-6) delete pack.items[x.id];
      }
      if (r.eaten.length) { pack.dirty = true; parts.push(tx('j.eat', [r.eaten.map((x) => tx('j.eatItem', [fmtKm(x.kg), (FOODS[x.id] ? FOODS[x.id].name : x.id).toLowerCase()])).join(', ')])); }
      if (r.hungry) parts.push(tx('j.hungry'));
      s.food = r.food; s.fatigue = Math.max(0, Math.min(100, r.fatigue));
    }
    jr.log.push(parts.join(' '));
    S.gameH += DAY_H * frac; S.dirty = true;
    // the day's event
    const settlementKm = nearestSettlementKm(at.dir);
    const ev = rollDay({ ...reg, settlementKm }, rng(daySeed(seedOf(), net.nodes[jr.from].id, net.nodes[jr.to].id, jr.startH, d0)));
    jr.day = d0 + 1;
    emit({ type: 'journey_day', day: jr.day, of: nd, tier: reg.tier });
    if (ev) { jr.ev = { ...ev, dir: at.dir.slice(), tier: reg.tier, far: reg.far, day: d0 }; jr.phase = 'event'; emit({ type: 'journey_event', kind: ev.kind, day: jr.day }); }
    else if (jr.day >= nd) jr.phase = 'arrive';
  }
  const ROAD_KM_H = () => 6;   // six hours of walking make a full day (roadmath.js ROAD_KM_DAY at 5 km/h)
  function nearestSettlementKm(dir) {
    let best = Infinity;
    for (const s of settlements()) if (s.kind !== 'waystation') best = Math.min(best, arcKm(dir, s.dir));
    const w = nearestNode(dir);
    if (w >= 0) best = Math.min(best, arcKm(dir, RD.net.nodes[w].dir) + 20);
    return best;
  }
  function journeyFrame(dt) {
    const jr = RD.jr;
    if (!jr) return;
    if (jr.phase === 'walk') {
      jr.t += dt;
      jr.skipS += (dt / DAY_REAL_S) * DAY_H * 3600;   // the sky turns with the days (body.timeSkip)
      if (jr.t >= DAY_REAL_S) { jr.t = 0; finishDay(jr); drawJourney(true); }
      else drawJourney(false);
    } else if (jr.phase === 'arrive') {
      jr.t += dt;
      if (jr.t > 0.6 && !jr.arrivedShown) { jr.arrivedShown = true; jr.log.push(tx('j.arrive', [nodeName(RD.net.nodes[jr.to])])); drawJourney(true); }
    }
  }
  function arrive() {
    const jr = RD.jr;
    if (!jr) return;
    const net = RD.net, n = net.nodes[jr.to];
    jr.phase = 'done';
    RD.jr = null;
    S.lastNode = n.id; S.journey = null; S.dirty = true;
    for (const k of jr.path.edges) { const e = net.edges[k]; if (!S.walked.has(e.id)) { S.walked.add(e.id); emit({ type: 'road_walked', id: e.id }); } }
    const h = hearthOf(jr.to) || placeOwnHearth(jr.to, isLit(n.id));
    const target = h && h.pos ? h.pos.clone() : nodePos(jr.to).clone();
    // a step from the hearth, on its east side
    const dirT = unitOf(target), en = eastOf(dirT);
    const p = norm([dirT[0] + en[0] * (3 / R), dirT[1] + en[1] * (3 / R), dirT[2] + en[2] * (3 / R)]);
    teleportTo(p);
    const wake = isLit(n.id) ? wakeAt(jr.to, h) : null;
    if (isSurv() && body && body.run && wake) { body.run.setHearth(wake); if (body.run.save) body.run.save(); }
    escortFollow(true);
    const M = W().__music;
    if (M && M.play) { try { M.play('explore'); } catch { /* fine */ } }
    closePanel();
    emit({ type: 'arrived', id: n.id });
    saveNow();
  }
  const eastOf = (u) => { const ref = Math.abs(u[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]; return norm([ref[1] * u[2] - ref[2] * u[1], ref[2] * u[0] - ref[0] * u[2], ref[0] * u[1] - ref[1] * u[0]]); };
  function teleportTo(dir) {
    const [la, lo] = latLonOf(dir);
    if (typeof d.teleport === 'function') d.teleport(la, lo, dir);
    else if (worldMap && typeof worldMap.onTeleport === 'function') worldMap.onTeleport(la, lo);
    else pos.set(dir[0], dir[1], dir[2]).multiplyScalar(R + groundAt(dir) + 1.7);
    RD.ov = null; RD.stoneC = null;
  }
  // an event's answer
  function answer(choice) {
    const jr = RD.jr;
    if (!jr || jr.phase !== 'event' || !jr.ev) return;
    const ev = jr.ev, surv = isSurv();
    let line = null;
    if (choice === 'drop') {
      // the journey waits where the event left you: the world map takes it up again
      S.journey = { from: RD.net.nodes[jr.from].id, to: RD.net.nodes[jr.to].id, day: jr.day, startH: jr.startH, at: ev.dir.slice() };
      S.dirty = true;
      const dropDir = ev.dir;
      RD.jr = null;
      closePanel();
      const M = W().__music;
      if (M && M.play) { try { M.play('explore'); } catch { /* fine */ } }
      if (ev.kind === 'ringfall') {
        const c = addJourneyCrater(dropDir);
        const off = c ? c.dir : dropDir;
        const e2 = eastOf(off);
        teleportTo(norm([off[0] + e2[0] * (30 / R), off[1] + e2[1] * (30 / R), off[2] + e2[2] * (30 / R)]));
      } else {
        teleportTo(dropDir);
        RD.pendingAmbush = { species: ev.species, count: ev.count, at: dropDir.slice(), t: 1.8, heard: ev.kind === 'ambush_heard' };
      }
      toast(tx('ev.dropped')); toast(tx('j.resumeToast'));
      emit({ type: 'journey_suspended', kind: ev.kind });
      saveNow();
      return;
    }
    if (choice === 'share' && surv) {
      const f = foodCarried();
      if (f.list.length) { const x = f.list.sort((a, b) => a.kcalPerKg - b.kcalPerKg)[0]; const it = pack.items[x.id]; const kg = Math.min(it.kg, 0.5); it.kg -= kg; if (it.kg <= 1e-6) delete pack.items[x.id]; pack.dirty = true; }
      const FX = W().__factions; if (FX && FX.applyDeltas) FX.applyDeltas({ folk: 3 });
      line = tx('ev.shared');
    } else if (choice === 'share') { const FX = W().__factions; if (FX && FX.applyDeltas) FX.applyDeltas({ folk: 3 }); line = tx('ev.shared'); }
    else if (choice === 'point') { const P = W().__progression; if (P && P.xp) P.xp(25, { raw: true }, tx('ev.traveller.t')); line = tx('ev.pointed'); }
    else if (choice === 'wait') {
      if (surv && body && body.state) { const s = body.state; s.core = Math.max(35.6, Math.min(s.core, 36.4)); }
      try { heardMeter.add(18, 'wink'); } catch { /* fine */ }
      line = tx('ev.waited');
    } else if (choice === 'watch') { S.hostKnown = true; S.seen.add('host'); line = tx('ev.watched'); }
    else if (choice === 'trade') {
      const t = tradeOffer();
      if (t && surv) { takeKind(t.kind, t.kg); pack._add('trail ration', 'Trail ration', 'food', t.kg); if (dig.renderDrawer) dig.renderDrawer(); line = tx('ev.traded'); }
    } else if (choice === 'news') { line = tellNews(ev.dir); }
    if (line) jr.log.push(line);
    jr.ev = null;
    jr.phase = jr.day >= jr.plan.nDays ? 'arrive' : 'walk';
    jr.t = 0;
    S.dirty = true;
    drawJourney(true);
  }
  // the carter's news: a crater fallen within a few hundred km, or where the host was seen
  function tellNews(dir) {
    const cs = craters().filter((c) => !S.seen.has(c.id) && arcKm(dir, c.dir) < 800);
    if (cs.length) { const c = cs[cs.length - 1]; S.seen.add(c.id); S.dirty = true; return tx('rumour.crater', [kmWords(arcKm(dir, c.dir)), bearingFrom(dir, c.dir)]); }
    const h = hostNow();
    if (h && h.onRoad) { const ni = nearestNode(h.dir); if (ni >= 0) { S.hostKnown = true; S.dirty = true; return tx('rumour.host', [nodeName(RD.net.nodes[ni])]); } }
    return tx('rumour.road');
  }
  function tradeOffer() {
    if (!pack) return null;
    for (const kind of ['ore', 'hide', 'metal']) { let kg = 0; for (const it of Object.values(pack.items)) if (it && it.kind === kind) kg += it.kg; if (kg >= 1) return { kind, kg: 1, name: kind }; }
    return null;
  }
  // stop the journey here (a road walked part-way is not walked)
  function stopJourney() {
    const jr = RD.jr;
    if (!jr || jr.phase !== 'walk') return false;
    const at = dayDir(jr, Math.max(0, jr.day - 1));
    jr.log.push(tx('j.stopped', [jr.day]));
    RD.jr = null;
    closePanel();
    teleportTo(jr.day > 0 ? at.dir : RD.net.nodes[jr.from].dir);
    const M = W().__music; if (M && M.play) { try { M.play('explore'); } catch { /* fine */ } }
    return true;
  }
  function drawJourney(force) {
    const jr = RD.jr;
    if (!jr) return;
    const nd = jr.plan.nDays;
    const prog = Math.min(1, (jr.day + (jr.phase === 'walk' ? jr.t / DAY_REAL_S : 0)) / nd);
    if (!force) {
      if (panel && panel.querySelector) { const m = panel.querySelector('.rdMarker'); if (m && m.style) m.style.left = `${(prog * 100).toFixed(1)}%`; }
      return;
    }
    actions.clear();
    const to = RD.net.nodes[jr.to];
    let card = '';
    if (jr.phase === 'event' && jr.ev) {
      const ev = jr.ev, k = ev.kind;
      const btns = [];
      const b = (label, choice) => btns.push(`<button type="button" data-a="${act(() => answer(choice))}">${esc(label)}</button>`);
      let x = tx(`ev.${k}.x`);
      if (k === 'ambush_beasts') { x = ev.count > 1 ? tx('ev.ambush_beasts.x', [tx(`sp.${ev.species}`), ev.count]) : tx('ev.ambush_beasts.one', [tx(`sp1.${ev.species}`)]); b(tx('ev.fight'), 'drop'); }
      else if (k === 'ambush_heard') b(tx('ev.fight'), 'drop');
      else if (k === 'ringfall') { b(tx('ev.toCrater'), 'drop'); b(tx('j.continue'), 'on'); }
      else if (k === 'traveller') { b(tx('ev.share', [0.5]), 'share'); b(tx('ev.point'), 'point'); b(tx('j.continue'), 'on'); }
      else if (k === 'wink') b(tx('ev.wait'), 'wait');
      else if (k === 'procession') b(tx('ev.watch'), 'watch');
      else if (k === 'merchant') { const t = tradeOffer(); if (t && isSurv()) b(tx('ev.trade', [1, t.name]), 'trade'); b(tx('ev.news'), 'news'); b(tx('j.continue'), 'on'); }
      card = `<div class="rdEvent"><h3>${esc(tx(`ev.${k}.t`))}</h3><p>${esc(x)}</p><div class="rdBtns">${btns.join('')}</div></div>`;
    } else if (jr.phase === 'arrive') {
      card = `<div class="rdEvent"><div class="rdBtns"><button type="button" class="rdMain" data-a="${act(() => arrive())}">${esc(tx('j.arriveBtn'))}</button></div></div>`;
    } else {
      card = `<div class="rdEvent rdQuiet"><div class="rdBtns"><button type="button" data-a="${act(() => stopJourney())}">${esc(tx('j.stop'))}</button></div></div>`;
    }
    const ticks = Array.from({ length: Math.min(nd, 60) }, (_, i) => `<i style="left:${(((i + 1) / nd) * 100).toFixed(1)}%"></i>`).join('');
    showPanel('journey', `<div class="rdJourney"><h2>${esc(tx('j.title', [nodeName(to)]))}</h2>`
      + `<div class="rdDayNum">${esc(tx('j.day', [Math.min(nd, jr.day + (jr.phase === 'walk' ? 1 : 0)), nd]))}</div>`
      + `<div class="rdRoad"><div class="rdTrack">${ticks}<b class="rdMarker" style="left:${(prog * 100).toFixed(1)}%"></b></div></div>`
      + `<div class="rdLog">${jr.log.slice(-7).map((l) => `<p>${esc(l)}</p>`).join('')}</div>${card}</div>`);
  }
  // take the journey up again where an event left it
  function resumeJourney() {
    const j = S.journey;
    if (!j || !RD.net) return false;
    if (hostileNear(30)) { toast(tx('j.fightFirst')); return false; }
    const from = RD.net.index.get(j.from), to = RD.net.index.get(j.to);
    if (from === undefined || to === undefined) { S.journey = null; return false; }
    const r = startJourney(from, to, j.day, j.startH);
    return !!(r && r.ok);
  }
  function hostileNear(m) {
    if (!lw || !lw.agents) return false;
    const t = lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
    for (const a of lw.agents) if (!a.dead && a.wpn && a.wpn.hostileUntil > t && a.pos.distanceTo(pos) < m) return true;
    return false;
  }
  function spawnAmbush(pa) {
    if (!lw || !lw.spawn) return;
    const u = pa.at, e = eastOf(u), n = norm([u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]]);
    const t = lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
    const r = rng(hashStr(`${pa.at.join(',')}|${pa.species}`));
    for (let k = 0; k < pa.count; k++) {
      const th = (k / pa.count) * Math.PI * 2 + r() * 0.6, dm = 22 + r() * 14;
      const dd = norm([u[0] + (e[0] * Math.cos(th) + n[0] * Math.sin(th)) * dm / R, u[1] + (e[1] * Math.cos(th) + n[1] * Math.sin(th)) * dm / R, u[2] + (e[2] * Math.cos(th) + n[2] * Math.sin(th)) * dm / R]);
      const p = vAt(dd, groundAt(dd) + 0.4);
      const a = lw.spawn(pa.species, p, pos.clone().sub(p), {});
      if (!a) continue;
      a.wpn = a.wpn || {}; a.wpn.hostileUntil = t + 90; a.wpn.fleeUntil = 0;
      if (pa.heard) { a.fac = a.fac || { rec: { phase: 'hostile' }, cd: 3, lastBind: -1e9, fightSince: 0, warnedAt: -1e9, hurtAt: -1e9 }; a.fac.attacked = true; }
    }
  }

  // ---------------------------------------------------------------- ringfall craters
  function craters() {
    if (!RD.fp) return [];
    if (!RD.craterCache) RD.craterCache = new Map();
    const list = cratersBy(seedOf(), S.day, isLand, GAME.RINGFALL_KEEP, RD.craterCache);
    return list.concat(S.extraCraters || []);
  }
  function addJourneyCrater(dir) {
    const r = rng(hashStr(`${dir.join(',')}|jc`));
    // 40-160 m off the road
    const e = eastOf(dir), dm = 40 + r() * 120, th = r() * Math.PI * 2, n = norm([dir[1] * e[2] - dir[2] * e[1], dir[2] * e[0] - dir[0] * e[2], dir[0] * e[1] - dir[1] * e[0]]);
    let cd = norm([dir[0] + (e[0] * Math.cos(th) + n[0] * Math.sin(th)) * dm / R, dir[1] + (e[1] * Math.cos(th) + n[1] * Math.sin(th)) * dm / R, dir[2] + (e[2] * Math.cos(th) + n[2] * Math.sin(th)) * dm / R]);
    if (!isLand(cd)) cd = dir.slice();
    const c = { id: `rfj${hashStr(cd.map((v) => v.toFixed(6)).join(','))}`, k: -1, day: S.day, dir: cd, diameterM: 7 + r() * 6, ironKg: +(3 + r() * 6).toFixed(1), lumps: 3 + Math.floor(r() * 3) };
    S.extraCraters = (S.extraCraters || []).filter((x) => x.id !== c.id).concat([c]).slice(-8);
    S.seen.add(c.id); S.dirty = true;
    return c;
  }
  const builtCraters = new Map();     // id -> { lumps: [{ pos, kg, mesh }], carved }
  let lumpGeo = null, lumpMat = null;
  function lumpMesh(size) {
    if (!lumpGeo) {
      lumpGeo = new THREE.DodecahedronGeometry(0.5, 0);
      const o = OUTCROP[MineralId.STAR_IRON];
      lumpMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.col[0] * 1.6, o.col[1] * 1.5, o.col[2] * 1.5), roughness: 0.55, metalness: 0.65 });
    }
    const m = new THREE.Mesh(lumpGeo, lumpMat);
    m.scale.set(size, size * 0.7, size * 0.9);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  function carveCrater(c) {
    if (!terrain.edits || !terrain.edits.push) return false;
    const b = craterBowl(c.diameterM);
    const g = groundAt(c.dir);
    const cx = c.dir[0] * (R + g + b.h), cy = c.dir[1] * (R + g + b.h), cz = c.dir[2] * (R + g + b.h);
    const id = CRATER_OP_BASE + (c.k >= 0 ? c.k % 500 : 500 + (hashStr(c.id) % 400)) * 1e-6;
    const rec = new Float64Array(12);
    rec[0] = id; rec[1] = 0; rec[2] = 0; rec[3] = 0; rec[4] = cx; rec[5] = cy; rec[6] = cz; rec[7] = b.rs;
    terrain.edits.push(rec);
    WORKER_OPS.push(rec);
    if (terrain.workers && terrain.workers.length) for (const w of terrain.workers) w.postMessage({ type: 'edit', gen: terrain.gen, op: rec });
    if (terrain.nodes) {
      const m = b.rs + 12;
      for (const nd of terrain.nodes.values()) {
        if (nd.size / CH > 2 * b.rs) continue;
        if (nd.ox > cx + m || nd.ox + nd.size < cx - m || nd.oy > cy + m || nd.oy + nd.size < cy - m || nd.oz > cz + m || nd.oz + nd.size < cz - m) continue;
        nd.urgent = true; nd.remesh = true; nd.empty = false;
      }
      terrain.changed = true;
    }
    return true;
  }
  function buildCrater(c) {
    const b = craterBowl(c.diameterM);
    const g = groundAt(c.dir);
    const left = Math.max(0, c.ironKg - (S.looted[c.id] || 0));
    const carved = !builtCraters.has(c.id) || !builtCraters.get(c.id).carved ? carveCrater(c) : true;
    const st = { lumps: [], carved };
    if (left > 0.05) {
      const r = rng(hashStr(`${c.id}|lumps`));
      const each = left / c.lumps;
      const e = eastOf(c.dir), n = norm([c.dir[1] * e[2] - c.dir[2] * e[1], c.dir[2] * e[0] - c.dir[0] * e[2], c.dir[0] * e[1] - c.dir[1] * e[0]]);
      for (let k = 0; k < c.lumps; k++) {
        const rr = b.r * 0.5 * Math.sqrt(r()), th = r() * Math.PI * 2;
        const dd = norm([c.dir[0] + (e[0] * Math.cos(th) + n[0] * Math.sin(th)) * rr / R, c.dir[1] + (e[1] * Math.cos(th) + n[1] * Math.sin(th)) * rr / R, c.dir[2] + (e[2] * Math.cos(th) + n[2] * Math.sin(th)) * rr / R]);
        // the bowl's floor under this point (the sphere's lower surface), less a little
        const hBowl = carved ? g + b.h - Math.sqrt(Math.max(0, b.rs * b.rs - rr * rr)) : g;
        const size = 0.25 + 0.45 * Math.cbrt(each / 8);
        const p = vAt(dd, hBowl + size * 0.15);
        const mesh = lumpMesh(size);
        st.lumps.push({ pos: p, kg: each, mesh, crater: c.id });
      }
    }
    builtCraters.set(c.id, st);
    rebuildLocalGroup();
  }
  function unbuildCrater(id) {
    const st = builtCraters.get(id);
    if (!st) return;
    for (const l of st.lumps) if (l.mesh && l.mesh.parent) l.mesh.parent.remove(l.mesh);
    st.lumps = [];
    st.far = true;
  }
  function takeLump(l) {
    if (!isSurv()) { toast(tx('crater.creative')); return true; }
    if (pack && pack.addMineral) pack.addMineral(MineralId.STAR_IRON, l.kg / MINERALS[MineralId.STAR_IRON].density);   // the pack takes a volume (star-iron 7,000 kg/m3)
    S.looted[l.crater] = (S.looted[l.crater] || 0) + l.kg; S.dirty = true;
    toast(tx('crater.took', [fmtKm(l.kg)]));
    if (dig.renderDrawer) dig.renderDrawer();
    const st = builtCraters.get(l.crater);
    if (st) { const i = st.lumps.indexOf(l); if (i >= 0) st.lumps.splice(i, 1); }
    if (l.mesh && l.mesh.parent) l.mesh.parent.remove(l.mesh);
    emit({ type: 'star_iron', crater: l.crater, kg: l.kg });
    return true;
  }

  // ---------------------------------------------------------------- bounties
  function settlements() {
    if (RD.boards) return RD.boards;
    const out = [];
    const A = atlas();
    // the atlas's settlements (villages, archives, shrines, camps: each has a notice board)
    if (A) { try { for (const p of A.places() || []) if (p && BOARD_KINDS.has(p.kind) && Array.isArray(p.dir)) out.push({ id: p.id, name: p.name, dir: norm(p.dir), faction: p.faction || (p.kind === 'archive' ? 'scribes' : 'folk'), kind: p.kind }); } catch (e) { RD.errors++; RD.lastError = e; } }
    if (RD.net) for (const n of RD.net.nodes) if (n.kind === 'waystation') out.push({ id: n.id, name: nodeName(n), dir: n.dir, faction: 'wardens', kind: 'waystation' });
    RD.boards = out;
    return out;
  }
  function boardsNear(dir, km) { return settlements().filter((s) => arcKm(dir, s.dir) <= km); }
  function nearPlaces(dir) {
    const out = [];
    const A = atlas();
    if (A) { try { for (const p of A.places() || []) if (p && Array.isArray(p.dir) && arcKm(dir, p.dir) <= GAME.BOUNTY_RANGE_KM) out.push(p); } catch (e) { RD.errors++; RD.lastError = e; } }
    if (RD.net) for (const n of RD.net.nodes) if (n.kind === 'waystation' && arcKm(dir, n.dir) <= GAME.BOUNTY_RANGE_KM && !out.some((p) => p.id === n.id)) out.push({ id: n.id, kind: 'waystation', name: nodeName(n), dir: n.dir });
    return out;
  }
  function boardBounties(s) {
    const reg = regionAt(s.dir);
    return makeBounties({ settlement: { ...s, tier: reg.tier }, near: nearPlaces(s.dir), day: S.day, seed: seedOf(), far: reg.far });
  }
  const quests = () => { const Q = W().__quests; return Q && Q.registerQuest ? Q : null; };
  function registerBounties() {
    const Q = quests();
    if (!Q) return;
    for (const b of S.accepted) { const { def, text } = bountyQuest(b); Q.registerQuest(def, text); }
  }
  const activeBounties = () => { const Q = quests(); return S.accepted.filter((b) => !Q || Q.state(b.id) === 'active'); };
  function accept(b) {
    const Q = quests();
    if (!Q) return false;
    if (S.accepted.some((x) => x.id === b.id) || S.doneBounties.has(b.id)) return false;
    if (activeBounties().length >= GAME.MAX_ACCEPTED) { toast(tx('board.full', [GAME.MAX_ACCEPTED])); return false; }
    const { def, text } = bountyQuest(b);
    if (!Q.registerQuest(def, text)) return false;
    S.accepted.push(b);
    if (S.accepted.length > 16) { const drop = S.accepted.findIndex((x) => Q.state(x.id) !== 'active'); if (drop >= 0) S.accepted.splice(drop, 1); }
    S.dirty = true;
    Q.start(b.id);
    toast(tx('board.took', [Q.tx ? Q.tx(def.title) : b.id]));
    emit({ type: 'bounty_accepted', id: b.id, kind: b.kind });
    saveNow();
    return true;
  }
  function openBoard(s) {
    actions.clear();
    const Q = quests();
    const list = boardBounties(s);
    const rows = list.map((b) => {
      const { def, text } = bountyQuest(b);
      const L = lang();
      const title = (text[def.title] && text[def.title][L]) || b.id, sum = (text[def.summary] && text[def.summary][L]) || '';
      const st = Q ? Q.state(b.id) : 'none';
      const taken = S.accepted.some((x) => x.id === b.id);
      const btn = st === 'done' || S.doneBounties.has(b.id) ? `<span class="rdDone">${esc(tx('board.done'))}</span>`
        : taken ? `<span class="rdTaken">${esc(tx('board.taken'))}</span>`
          : `<button type="button" data-a="${act(() => { accept(b); openBoard(s); })}">${esc(tx('board.take'))}</button>`;
      return `<div class="rdNotice"><h4>${esc(title)}</h4><p>${esc(sum)}</p><p class="rdReward">${esc(tx('board.reward', [b.reward.xp, b.reward.ilvl]))} · ${esc(tx('board.where', [kmWords(b.km), bearingFrom(s.dir, b.place.dir)]))}</p>${btn}</div>`;
    }).join('');
    const close = act(() => closePanel());
    showPanel('board', `<div class="rdBox"><div class="rdHead"><h2>${esc(tx('board.title', [s.name || s.id]))}</h2><div class="rdSub">${esc(tx('board.refresh'))}</div></div>`
      + `<div class="rdNotices">${rows || `<p class="rdNone">${esc(tx('board.empty'))}</p>`}</div>`
      + `<div class="rdFoot"><button type="button" data-a="${close}">${esc(tx('map.close'))}</button></div></div>`);
    RD.boardOpen = s.id;
    return list;
  }
  // the eye-height point of an atlas settlement's notice board (atlas.js builds it within ~2 km):
  // its boardAt(id) when it has one, else its built items (read guarded)
  function atlasBoardEye(id) {
    const A = atlas();
    if (!A) return null;
    try {
      if (typeof A.boardAt === 'function') { const v = A.boardAt(id); return v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) ? new THREE.Vector3(v.x, v.y, v.z) : null; }
      const items = A._AT && A._AT.items;
      if (Array.isArray(items)) for (const it of items) if (it && it.kind === 'board' && it.S && it.S.p && it.S.p.id === id && it.pos && Number.isFinite(it.pos.x)) return it.pos.clone();
    } catch (e) { RD.errors++; RD.lastError = e; }
    return null;
  }
  // the notices of a settlement's board as plain notes (atlas.js shows them when its own E opens the board)
  function boardNotes(id) {
    const s = settlements().find((x) => x.id === id);
    if (!s) return [];
    const L = lang();
    return boardBounties(s).map((b) => {
      const { def, text } = bountyQuest(b);
      const taken = S.accepted.some((x) => x.id === b.id), done = S.doneBounties.has(b.id);
      const tail = done ? tx('board.done') : taken ? tx('board.taken') : tx('board.reward', [b.reward.xp, b.reward.ilvl]);
      return { id: b.id, title: (text[def.title] && text[def.title][L]) || b.id, text: `${(text[def.summary] && text[def.summary][L]) || ''} (${tail})`, taken, done };
    });
  }

  // the places a bounty names, for the quests' markers
  function placeById(id) {
    if (!RD.net) return null;
    const i = RD.net.index.get(id);
    if (i !== undefined) return RD.net.nodes[i].dir;
    for (const b of S.accepted) { if (b.place && b.place.id === id) return b.place.dir; if (b.board === id) { const s = settlements().find((x) => x.id === id); if (s) return s.dir; } }
    const A = atlas();
    if (A && typeof A.place === 'function') { try { const p = A.place(id); if (p && Array.isArray(p.dir)) return norm(p.dir); } catch { /* none */ } }
    const s = settlements().find((x) => x.id === id);
    return s ? s.dir : null;
  }
  const placeVec = new Map();
  function questPlace(place) {
    if (typeof place !== 'string' || !place.startsWith('roads:')) return null;
    const id = place.slice(6);
    let v = placeVec.get(id);
    if (v) return v;
    const dir = placeById(id);
    if (!dir) return null;
    v = vAt(dir, groundAt(dir));
    placeVec.set(id, v);
    return v;
  }
  function questLabel(place) {
    if (typeof place !== 'string' || !place.startsWith('roads:')) return '';
    const id = place.slice(6);
    const b = S.accepted.find((x) => x.place && x.place.id === id);
    if (b) return b.place.name || tx(b.kind === 'cache' ? 'prompt.cache' : 'crater.name').replace(/^E\s?:\s?/, '');
    const s = settlements().find((x) => x.id === id);
    return s ? s.name || '' : '';
  }
  // what a bounty needs near you: the marked beast, the cache, the pilgrim
  const live = new Map();             // bounty id -> { beast | crate | pilgrim }
  function bountyTick() {
    const Q = quests();
    if (!Q || !RD.net) return;
    const t = lw && lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
    for (const b of S.accepted) {
      const st = Q.state(b.id);
      let L = live.get(b.id);
      if (st !== 'active') { if (L) { dropLive(L); live.delete(b.id); } if (st === 'done' || st === 'failed') { if (!S.doneBounties.has(b.id)) { S.doneBounties.add(b.id); S.dirty = true; } } continue; }
      if (!L) { L = {}; live.set(b.id, L); }
      const placeP = questPlace(`roads:${b.place.id}`);
      const dPlace = placeP ? placeP.distanceTo(pos) : Infinity;
      if (b.kind === 'hunt' && lw && lw.spawn) {
        if (L.beast && (L.beast.dead || !lw.agents.includes(L.beast))) L.beast = null;
        if (!L.beast && dPlace < 350 && Q.stage(b.id) === 'go') {
          const p = placeP.clone().addScaledVector(placeP.clone().normalize(), 0.5);
          const a = lw.spawn(b.species, p, null, { persistent: true, scale: 1.25 });
          if (a) { a.questNpc = `bounty:${b.id}`; a.roadsBounty = b.id; L.beast = a; if (!L.told) { L.told = true; toast(tx('hunt.near')); } }
        } else if (L.beast && dPlace > 800) { removeAgent(L.beast); L.beast = null; }
      } else if (b.kind === 'cache') {
        const flag = `roads.cache.${b.id}`;
        const opened = Q.book && Q.book.flags && Q.book.flags[flag];
        if (!L.crate && !opened && dPlace < 300 && wo && PREFABS && PREFABS.wooden_crate) {
          const inst = wo.place('wooden_crate', placeP, 0, { save: false, id: `${ID_PREFIX}cache:${b.id}` });
          if (inst) { inst.roadsOwn = true; inst.authored = true; L.crate = inst; }
        } else if (L.crate && (opened || dPlace > 700)) { removeOwn(L.crate); L.crate = null; }
      } else if (b.kind === 'escort' && lw && lw.spawn) {
        const met = Q.book && Q.book.flags && Q.book.flags[`roads.escort.${b.id}.met`];
        if (L.pilgrim && L.pilgrim.dead) { if (Q.book && Q.book.npcDied) Q.book.npcDied(`bounty:${b.id}`); L.pilgrim = null; L.dead = true; continue; }
        if (L.pilgrim && !lw.agents.includes(L.pilgrim)) L.pilgrim = null;
        if (L.dead) continue;
        const boardP = questPlace(`roads:${b.board}`);
        if (!met) {
          const dB = boardP ? boardP.distanceTo(pos) : Infinity;
          if (!L.pilgrim && dB < 300) {
            const a = lw.spawn('pilgrim', boardP.clone().addScaledVector(boardP.clone().normalize(), 0.6), null, { persistent: true });
            if (a) { a.roadsBounty = b.id; a.questNpc = `bounty:${b.id}`; L.pilgrim = a; }
          }
          if (L.pilgrim && L.pilgrim.pos.distanceTo(pos) < 6) { Q.book.flag(`roads.escort.${b.id}.met`); toast(tx('escort.met')); }
        } else {
          if (!L.pilgrim) {
            const p = pos.clone().addScaledVector(pos.clone().normalize(), -1.2);
            const a = lw.spawn('pilgrim', p, null, { persistent: true });
            if (a) { a.roadsBounty = b.id; a.questNpc = `bounty:${b.id}`; L.pilgrim = a; }
          }
          const a = L.pilgrim;
          if (a) {
            const m = lw.minds && lw.minds.mind ? lw.minds.mind(a) : null;
            const away = a.pos.distanceTo(pos);
            if (away > 120) a.pos.copy(pos).addScaledVector(pos.clone().normalize(), -1.2).add(new THREE.Vector3(3, 0, 0));
            else if (m && away > ESCORT_FOLLOW_M) { m.home = { x: pos.x, y: pos.y, z: pos.z }; m.forced = 'home'; m.forcedUntil = t + 1.2; }
            if (placeP && a.pos.distanceTo(placeP) < 45 && !(Q.book.flags[`roads.escort.${b.id}.arrived`])) { Q.book.flag(`roads.escort.${b.id}.arrived`); toast(tx('escort.arrived')); }
          }
        }
      }
    }
  }
  function escortFollow() { for (const L of live.values()) if (L.pilgrim && !L.pilgrim.dead) L.pilgrim.pos.copy(pos).addScaledVector(pos.clone().normalize(), -1.2); }
  function removeAgent(a) {
    if (!a || !lw) return;
    const i = lw.agents.indexOf(a);
    if (i >= 0) lw.agents.splice(i, 1);
    if (a.group && lw.root) lw.root.remove(a.group);
  }
  function dropLive(L) { if (L.beast) removeAgent(L.beast); if (L.pilgrim) removeAgent(L.pilgrim); if (L.crate) removeOwn(L.crate); }

  // ---------------------------------------------------------------- rumours (folk on E)
  function rumourLine(dir, seed) {
    const r = rng(seed);
    const opts = [];
    const bs = boardsNear(dir, 40);
    if (bs.length) {
      const s = bs[Math.floor(r() * bs.length)];
      const list = boardBounties(s);
      if (list.length) { const b = list[Math.floor(r() * list.length)]; const { def, text } = bountyQuest(b); opts.push(() => tx('rumour.bounty', [s.name || s.id, (text[def.title] && text[def.title][lang()]) || ''])); }
    }
    const cs = craters().filter((c) => arcKm(dir, c.dir) < 600);
    if (cs.length) { const c = cs[Math.floor(r() * cs.length)]; opts.push(() => { S.seen.add(c.id); S.dirty = true; return tx('rumour.crater', [kmWords(arcKm(dir, c.dir)), bearingFrom(dir, c.dir)]); }); }
    const h = hostNow();
    if (h && h.onRoad && arcKm(dir, h.dir) < 2500) {
      const ni = nearestNode(h.dir);
      if (ni >= 0) opts.push(() => { S.hostKnown = true; S.seen.add('host'); S.dirty = true; return tx('rumour.host', [nodeName(RD.net.nodes[ni])]); });
    }
    const ci = nearestColdNode(dir);
    if (ci >= 0) { const n = RD.net.nodes[ci]; opts.push(() => tx('rumour.hearth', [kmWords(arcKm(dir, n.dir)), bearingFrom(dir, n.dir)])); }
    opts.push(() => tx('rumour.road'));
    return opts[Math.floor(r() * opts.length)]();
  }
  function nearestColdNode(dir) {
    if (!RD.net) return -1;
    let best = -1, bd = Infinity;
    for (let i = 0; i < RD.net.nodes.length; i++) {
      const n = RD.net.nodes[i];
      if (n.kind !== 'waystation' || isLit(n.id)) continue;
      const km = arcKm(dir, n.dir);
      if (km > 20 && km < bd) { bd = km; best = i; }
    }
    return bd < 700 ? best : -1;
  }
  function hookTalk() {
    const FX = W().__factions;
    if (!FX || FX.__roads) return;
    FX.__roads = true;
    const prev = FX.talkHook;
    FX.talkHook = (a) => {
      if (prev && prev(a)) return true;
      if (!a || a.dead || a.questNpc || factionOf(a.id) !== 'folk' || !RD.net) return false;
      const day = Math.floor(S.day);
      const seed = hashStr(`${a.uid}|${day}|rumour`);
      if ((seed % 100) >= 45) return false;                           // most days they say their own line
      const line = wrap(rumourLine)(unitOf(pos), seed);
      if (!line) return false;
      if (body && body.toast) body.toast(`${tx('folk')}: “${line}”`); else toast(line);
      return true;
    };
  }

  // ---------------------------------------------------------------- near the player: the local group, stones, boards
  const G = new THREE.Group();
  G.name = 'roads';
  if (scene && scene.add) scene.add(G);
  const origin = new THREE.Vector3();
  let stoneMesh = null, boardGeo = null;
  const boards = new Map();           // settlement id -> { group, pos, s }
  function stoneGeometry() {
    // a Founder road-stone: a slightly tapered post 1.3 m high, 0.36 x 0.24 m, with a cap
    const g = new THREE.CylinderGeometry(0.15, 0.2, 1.3, 6, 1);
    g.translate(0, 0.65 - 0.25, 0);
    return g;
  }
  function ensureStoneMesh() {
    if (stoneMesh) return stoneMesh;
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.09, 0.085, 0.08), roughness: 0.92, metalness: 0.0, emissive: new THREE.Color(0.06, 0.022, 0.01), emissiveIntensity: 0.25 });
    stoneMesh = new THREE.InstancedMesh(stoneGeometry(), mat, STONE_MAX);
    stoneMesh.count = 0; stoneMesh.castShadow = true; stoneMesh.receiveShadow = true;
    stoneMesh.frustumCulled = false;
    G.add(stoneMesh);
    return stoneMesh;
  }
  function boardMesh() {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.9 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95 });
    if (!boardGeo) boardGeo = { post: new THREE.BoxGeometry(0.12, 2.2, 0.12), plank: new THREE.BoxGeometry(1.5, 0.9, 0.06), note: new THREE.PlaneGeometry(0.28, 0.36), roof: new THREE.BoxGeometry(1.75, 0.05, 0.4) };
    for (const x of [-0.7, 0.7]) { const p = new THREE.Mesh(boardGeo.post, wood); p.position.set(x, 1.1, 0); g.add(p); }
    const pl = new THREE.Mesh(boardGeo.plank, wood); pl.position.set(0, 1.45, 0.03); g.add(pl);
    const rf = new THREE.Mesh(boardGeo.roof, wood); rf.position.set(0, 2.05, 0.05); rf.rotation.x = 0.25; g.add(rf);
    for (let k = 0; k < 3; k++) { const n = new THREE.Mesh(boardGeo.note, paper); n.position.set(-0.45 + k * 0.45, 1.45 + (k % 2) * 0.08, 0.065); n.rotation.z = (k - 1) * 0.06; g.add(n); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }
  function boardSpot(s) {
    if (s.kind === 'waystation') {
      const i = RD.net.index.get(s.id), h = i !== undefined ? hearthOf(i) : null;
      const base = h && h.pos ? unitOf(h.pos) : s.dir, e = eastOf(base);
      return norm([base[0] - e[0] * (4.5 / R), base[1] - e[1] * (4.5 / R), base[2] - e[2] * (4.5 / R)]);
    }
    const e = eastOf(s.dir);
    return norm([s.dir[0] + e[0] * (10 / R), s.dir[1] + e[1] * (10 / R), s.dir[2] + e[2] * (10 / R)]);
  }
  // put things in G relative to `origin`; G moves with the camera every frame
  function place(obj, p, up) {
    obj.position.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
    const u = up || p.clone().normalize();
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);
  }
  function rebuildLocalGroup() {
    origin.copy(pos);
    for (const b of boards.values()) if (b.group) place(b.group, b.pos);
    for (const st of builtCraters.values()) for (const l of st.lumps) { place(l.mesh, l.pos); if (!l.mesh.parent) G.add(l.mesh); }
    RD.stoneC = null;
  }
  const stoneM = new THREE.Matrix4(), stoneQ = new THREE.Quaternion(), stoneS = new THREE.Vector3(1, 1, 1), stoneP = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0), uTmp = new THREE.Vector3();
  function rebuildStones() {
    const m = ensureStoneMesh();
    const u = unitOf(pos);
    RD.stoneC = pos.clone();
    let n = 0;
    if (RD.net) {
      for (const k of roadsNear(u, STONE_NEAR_M + 600)) {
        const e = RD.net.edges[k], a = RD.net.nodes[e.a].dir, b = RD.net.nodes[e.b].dir;
        const steps = Math.floor(e.km / STONE_KM);
        const tc = closestT(a, b, u), span = (STONE_NEAR_M / 1000) / e.km;
        const i0 = Math.max(1, Math.ceil((tc - span) * e.km / STONE_KM)), i1 = Math.min(steps, Math.floor((tc + span) * e.km / STONE_KM));
        for (let i = i0; i <= i1 && n < STONE_MAX; i++) {
          const dd = slerp(a, b, (i * STONE_KM) / e.km, [0, 0, 0]);
          // a stone stands beside the road (2.2 m to one side)
          const side = eastOfRoad(a, b);
          const sd = norm([dd[0] + side[0] * (2.2 / R), dd[1] + side[1] * (2.2 / R), dd[2] + side[2] * (2.2 / R)]);
          const p = vAt(sd, groundAt(sd));
          if (p.distanceTo(pos) > STONE_NEAR_M) continue;
          uTmp.set(sd[0], sd[1], sd[2]);
          stoneQ.setFromUnitVectors(yAxis, uTmp);
          stoneP.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
          stoneM.compose(stoneP, stoneQ, stoneS);
          m.setMatrixAt(n++, stoneM);
        }
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    RD.stones = n;
  }
  // the parameter t in [0, 1] of the point of the great circle a-b nearest u
  function closestT(a, b, u) {
    const nrm = norm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
    const k = dot(u, nrm), pr = norm([u[0] - nrm[0] * k, u[1] - nrm[1] * k, u[2] - nrm[2] * k]);
    const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
    const ap = Math.acos(Math.max(-1, Math.min(1, dot(a, pr))));
    const sgn = dot([a[1] * pr[2] - a[2] * pr[1], a[2] * pr[0] - a[0] * pr[2], a[0] * pr[1] - a[1] * pr[0]], nrm) >= 0 ? 1 : -1;
    return w > 1e-12 ? (sgn * ap) / w : 0;
  }
  function offRoadKm(a, b, u) {
    const nrm = norm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
    const t = closestT(a, b, u);
    if (t < 0) return arcKm(a, u);
    if (t > 1) return arcKm(b, u);
    return Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(u, nrm))))) * R_KM;
  }
  // the road's side direction (the normal of its great circle's plane: level, across the road)
  function eastOfRoad(a, b) { return norm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]); }
  // roads (not spurs) passing within `m` metres of u
  function roadsNear(u, m) {
    if (!RD.net) return [];
    const out = [], km = m / 1000;
    const cMax = Math.cos((GAME.NEIGHBOUR_KM * 2.2) / R_KM);
    for (let k = 0; k < RD.net.edges.length; k++) {
      const e = RD.net.edges[k];
      if (e.kind === 'spur') continue;
      const a = RD.net.nodes[e.a].dir, b = RD.net.nodes[e.b].dir;
      if (dot(a, u) < cMax && dot(b, u) < cMax) continue;
      if (offRoadKm(a, b, u) <= km) out.push(k);
    }
    return out;
  }

  // ---------------------------------------------------------------- the worn path (groundoverlay.js tRoad)
  function rebuildOverlay() {
    const t0 = now();
    const g = groundOverlay, data = g.tRoad.value.image.data;
    data.fill(0);
    const u = unitOf(pos), r = Math.hypot(pos.x, pos.y, pos.z);
    const c = [u[0] * r, u[1] * r, u[2] * r];
    const Ev = eastOf(u), Nv = norm([u[1] * Ev[2] - u[2] * Ev[1], u[2] * Ev[0] - u[0] * Ev[2], u[0] * Ev[1] - u[1] * Ev[0]]);
    RD.ov = { c, e: Ev, n: Nv };
    let any = false;
    for (const k of roadsNear(u, OVERLAY_ROAD_M)) {
      const e = RD.net.edges[k], a = RD.net.nodes[e.a].dir, b = RD.net.nodes[e.b].dir;
      const tc = closestT(a, b, u), span = 0.55 / e.km;
      const t0e = Math.max(0, tc - span), t1e = Math.min(1, tc + span);
      const steps = Math.ceil(((t1e - t0e) * e.km * 1000) / 2.4);   // a sample every 2.4 m (texels of 3 m, a 4 x 4 stamp)
      const dd = [0, 0, 0], side = eastOfRoad(a, b), sE = dot(side, Ev), sN = dot(side, Nv);
      for (let i = 0; i <= steps; i++) {
        slerp(a, b, t0e + ((t1e - t0e) * i) / Math.max(1, steps), dd);
        // a gentle meander, a few metres, so it reads as a worn track and not a ruled line
        const along = (t0e + ((t1e - t0e) * i) / Math.max(1, steps)) * e.km * 1000;
        const wob = Math.sin(along / 37 + k) * 1.4 + Math.sin(along / 113 + 2 * k) * 2.2;
        const lx = (dd[0] * r - c[0]), ly = (dd[1] * r - c[1]), lz = (dd[2] * r - c[2]);
        let x = (lx * Ev[0] + ly * Ev[1] + lz * Ev[2]), y = (lx * Nv[0] + ly * Nv[1] + lz * Nv[2]);
        x += wob * sE; y += wob * sN;
        const fu = x / ROAD_CELL + ROAD_N / 2 - 0.5, fv = y / ROAD_CELL + ROAD_N / 2 - 0.5;
        const i0 = Math.floor(fu), j0 = Math.floor(fv);
        for (let j = j0 - 1; j <= j0 + 2; j++) for (let ii = i0 - 1; ii <= i0 + 2; ii++) {
          if (ii < 0 || j < 0 || ii >= ROAD_N || j >= ROAD_N) continue;
          const dx = ii - fu, dy = j - fv, w = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 1.6);
          const v = Math.round(255 * w);
          const q = ii + j * ROAD_N;
          if (v > data[q]) data[q] = v;
        }
        any = true;
      }
    }
    g.tRoad.value.needsUpdate = true;
    RD.ovAny = any;
    RD.overlayMs = now() - t0;
  }
  function overlayFrame() {
    const g = groundOverlay;
    if (!RD.net) { g.uRoadC.value.w = 0; return; }
    if (!RD.ov || Math.hypot(pos.x - RD.ov.c[0], pos.y - RD.ov.c[1], pos.z - RD.ov.c[2]) > OVERLAY_MOVE_M) rebuildOverlay();
    const o = RD.ov;
    g.uRoadC.value.set(o.c[0] - pos.x, o.c[1] - pos.y, o.c[2] - pos.z, RD.ovAny ? ROAD_N * ROAD_CELL : 0);
    g.uRoadE.value.set(o.e[0], o.e[1], o.e[2]);
    g.uRoadN.value.set(o.n[0], o.n[1], o.n[2]);
  }

  // ---------------------------------------------------------------- E (first, before every other E)
  function targets() {
    const list = [];
    if (!RD.net) return list;
    const i = RD.nearNode;
    if (i >= 0) {
      const n = RD.net.nodes[i], h = hearthOf(i);
      if (h && h.pos) {
        if (n.id === 'waystation_start') { if (isLit(n.id)) list.push({ kind: 'map', i, pos: h.pos, reach: 2.8 }); }
        else list.push({ kind: isLit(n.id) ? 'map' : 'hearth', i, pos: h.pos, reach: 2.8 });
      }
    }
    for (const [id, b] of boards) list.push({ kind: 'board', id, s: b.s, pos: b.eye, reach: 2.6 });
    for (const st of builtCraters.values()) for (const l of st.lumps) list.push({ kind: 'lump', l, pos: l.pos, reach: LUMP_REACH });
    for (const [bid, L] of live) if (L.crate) list.push({ kind: 'cache', id: bid, pos: L.crate.pos.clone().addScaledVector(L.crate.pos.clone().normalize(), 0.5), reach: 2.4 });
    return list;
  }
  function interact(t) {
    if (t.kind === 'hearth') { const r = light(t.i); return !!r; }
    if (t.kind === 'map') return openMap(t.i);
    if (t.kind === 'board') { openBoard(t.s); return true; }
    if (t.kind === 'lump') return takeLump(t.l);
    if (t.kind === 'cache') {
      const Q = quests();
      if (Q && Q.book) Q.book.flag(`roads.cache.${t.id}`);
      if (isSurv() && pack) { pack._add('trail ration', 'Trail ration', 'food', 0.5); if (dig.renderDrawer) dig.renderDrawer(); }
      toast(tx('cache.opened'));
      const L = live.get(t.id); if (L && L.crate) { removeOwn(L.crate); L.crate = null; }
      return true;
    }
    return false;
  }
  function promptOf(t) {
    if (!t) return '';
    if (t.kind === 'hearth') return isSurv() ? tx('prompt.light', [HEARTH_FUEL_KG]) : tx('prompt.lightCreative');
    if (t.kind === 'map') return tx('prompt.map', [nodeName(RD.net.nodes[t.i])]);
    if (t.kind === 'board') return tx('prompt.board');
    if (t.kind === 'lump') return tx('prompt.lump', [fmtKm(t.l.kg)]);
    if (t.kind === 'cache') return tx('prompt.cache');
    return '';
  }
  // E: ours first. A module installed after us that wraps E too (atlas.js opens its boards
  // read-only) is wrapped once more, so a notice can be taken; at most a few times.
  let ourPick = null, rewraps = 0;
  function wrapPickup() {
    const pick0 = survival.pickup;
    ourPick = (p, fwd) => {
      if (RD.open) return true;
      if (body && body.isResting && body.isResting()) return pick0(p, fwd);
      try {
        const t = RD.net ? findTarget(targets(), p, fwd || { x: 0, y: 0, z: 0 }) : null;
        if (t && interact(t)) return true;
      } catch (e) { RD.errors++; RD.lastError = e; }
      return pick0(p, fwd);
    };
    survival.pickup = ourPick;
  }
  function ensureFirstE() {
    if (!survival || !survival.pickup || survival.pickup === ourPick || rewraps >= 3) return;
    rewraps++;
    wrapPickup();
  }
  if (survival && survival.pickup && !survival.__roads) { survival.__roads = true; wrapPickup(); }

  // ---------------------------------------------------------------- the world map (Tab)
  if (worldMap && worldMap.draw && !worldMap.__roads) {
    worldMap.__roads = true;
    const draw0 = worldMap.draw.bind(worldMap);
    worldMap.draw = (ctxObj) => {
      draw0(ctxObj);
      try { drawWorld(); } catch (e) { RD.errors++; RD.lastError = e; }
    };
    if (worldMap.setOpen) {
      const open0 = worldMap.setOpen.bind(worldMap);
      worldMap.setOpen = (v, ctx) => { const r = open0(v, ctx); try { mapBar(); } catch (e) { RD.errors++; RD.lastError = e; } return r; };
    }
  }
  // POLISH: drawn for the map's view (zoom, pan) and its filters; names laid out by the map
  function drawWorld() {
    const c = worldMap.ctx, cv = worldMap.canvas;
    if (!c || !cv || !worldMap.open || !RD.net) return;
    if (worldMap.show && !worldMap.show('roads')) return;
    const Wd = cv.width, Ht = cv.height;
    const xy = (dd) => {
      if (worldMap.dirXY) return worldMap.dirXY(dd[0], dd[1], dd[2], [0, 0]);
      const [la, lo] = latLonOf(dd); return [((180 - lo) / 360) * Wd, ((90 - la) / 180) * Ht];
    };
    const onCv = (p, m = 20) => p[0] >= -m && p[1] >= -m && p[0] <= Wd + m && p[1] <= Ht + m;
    const z = worldMap.view ? worldMap.view.z : 1;
    const lit = worldMap.colour ? worldMap.colour('road') : '#ead096';
    const net = RD.net;
    c.save && c.save();
    for (const e of net.edges) {
      const a = net.nodes[e.a], b = net.nodes[e.b];
      const litE = isLit(a.id) && isLit(b.id), walked = S.walked.has(e.id);
      if (!litE && !walked && e.kind !== 'spur') { c.strokeStyle = 'rgba(188,174,143,0.16)'; c.lineWidth = 0.6; }
      else if (e.kind === 'spur') { c.strokeStyle = 'rgba(212,99,58,0.35)'; c.lineWidth = 0.8; }
      else { c.strokeStyle = litE ? lit : 'rgba(201,164,92,0.6)'; c.lineWidth = litE ? 1.6 : 1; c.globalAlpha = litE ? 0.9 : 1; }
      const p = xy(a.dir), q = xy(b.dir);
      if (Math.abs(p[0] - q[0]) > Wd / 2 || (!onCv(p) && !onCv(q))) { c.globalAlpha = 1; continue; }   // across the seam, or off the view
      c.setLineDash && c.setLineDash(e.kind === 'causeway' ? [4, 3] : []);
      c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
      c.globalAlpha = 1;
    }
    c.setLineDash && c.setLineDash([]);
    for (const n of net.nodes) {
      if (n.kind !== 'waystation') continue;
      const p = xy(n.dir);
      if (!onCv(p)) continue;
      const on = isLit(n.id);
      c.beginPath(); c.arc(p[0], p[1], on ? 2.6 : 1.6, 0, Math.PI * 2);
      if (on) { c.fillStyle = lit; c.fill(); } else { c.fillStyle = 'rgba(135,124,103,0.8)'; c.fill(); }
      if (on && z > 2.2 && worldMap.label) worldMap.label(nodeName(n), p[0], p[1], { priority: 8, color: '#ead096', r: 4, font: '10px system-ui, sans-serif' });
    }
    for (const cr of craters()) {
      if (!S.seen.has(cr.id)) continue;
      const p = xy(cr.dir);
      if (!onCv(p)) continue;
      c.fillStyle = worldMap.colour ? worldMap.colour('crater') : '#f0935c'; c.strokeStyle = '#0c0f15'; c.lineWidth = 1;
      if (worldMap.shape) worldMap.shape(c, 'star', p[0], p[1], 4.2);
      else { c.beginPath(); for (let k = 0; k < 10; k++) { const rr = k % 2 ? 2.2 : 5, a = (k / 10) * Math.PI * 2; c[k ? 'lineTo' : 'moveTo'](p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr); } c.closePath(); }
      c.fill(); c.stroke();
    }
    const h = hostNow();
    if (h && h.onRoad && (S.hostKnown || S.seen.has('host'))) {
      const [x, y] = xy(h.dir);
      c.fillStyle = '#b0447e'; c.strokeStyle = '#0c0f15'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x + 6, y - 5); c.lineTo(x, y - 2); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x, y + 4); c.stroke();
      if (worldMap.label) worldMap.label(tx('host.name'), x, y - 4, { priority: 60, color: '#f4e6c4', r: 7 });
      else { c.font = 'bold 10px system-ui, sans-serif'; c.textAlign = 'left'; c.fillStyle = '#f4e6c4'; c.fillText(tx('host.name'), x + 8, y - 2); }
    }
    c.restore && c.restore();
  }
  let mapBarEl = null;
  function mapBar() {
    if (!doc || !worldMap.modal) return;
    if (!mapBarEl) {
      mapBarEl = doc.createElement('div');
      mapBarEl.id = 'rdMapBar';
      if (worldMap.modal.appendChild) worldMap.modal.appendChild(mapBarEl);
      if (mapBarEl.addEventListener) mapBarEl.addEventListener('click', (e) => { e.stopPropagation(); let el = e.target; const a = el && el.dataset && el.dataset.a; if (a === 'resume') { if (resumeJourney() && worldMap.setOpen) worldMap.setOpen(false); } else if (a === 'roads' && RD.nearNode >= 0) { if (worldMap.setOpen) worldMap.setOpen(false); openMap(RD.nearNode); } });
    }
    const parts = [];
    if (S.journey && RD.net) { const n = nodeById(S.journey.to); if (n) parts.push(`<button type="button" data-a="resume">${esc(tx('j.resume', [nodeName(n)]))}</button>`); }
    if (RD.nearNode >= 0 && isLit(RD.net.nodes[RD.nearNode].id)) parts.push(`<button type="button" data-a="roads">${esc(tx('j.mapBtn', [nodeName(RD.net.nodes[RD.nearNode])]))}</button>`);
    mapBarEl.innerHTML = parts.join('');
    mapBarEl.className = parts.length && worldMap.open ? 'open' : '';
  }

  // ---------------------------------------------------------------- the quests, the front end, the body
  function hookQuests() {
    const Q = W().__quests;
    if (!Q || Q.__roads) return;
    Q.__roads = true;
    if (Q.placeHooks) Q.placeHooks.push(questPlace);
    if (Q.labelHooks) Q.labelHooks.push(questLabel);
    if (Q.loadHooks) Q.loadHooks.push((fp) => { loadFor(fp); registerBounties(); });
    const m0 = Q.modalOpen, e0 = Q.takeEscape;
    Q.modalOpen = () => !!RD.open || (m0 ? m0() : false);
    Q.takeEscape = () => {
      if (RD.open) { if (RD.open === 'journey') { if (RD.jr && RD.jr.phase === 'walk') stopJourney(); return true; } closePanel(); return true; }
      return e0 ? e0() : false;
    };
    registerBounties();
  }
  hookQuests();
  hookTalk();
  // keys while a panel is open: nothing reaches the game (Escape is asked through the quests' takeEscape)
  const onKey = (e) => {
    if (!RD.open) return;
    if (e.code === 'Escape') return;
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  };
  if (typeof addEventListener === 'function') addEventListener('keydown', onKey, true);
  if (body && body.timeSkip && !body.__roadsSkip) {
    body.__roadsSkip = true;
    const skip0 = body.timeSkip;
    body.timeSkip = (dt, ts) => {
      let s = skip0(dt, ts);
      const jr = RD.jr;
      if (jr && jr.skipS > 0) { const k = Math.min(jr.skipS, 6 * 3600); jr.skipS -= k; s += k; }
      return s;
    };
  }
  if (body && body.hurt && !body.__roadsHurt) {
    body.__roadsHurt = true;
    const hurt0 = body.hurt;
    body.hurt = (...a) => (RD.jr ? 0 : hurt0(...a));
  }

  // ---------------------------------------------------------------- the frame (right after body.update)
  let slowT = 0, slowerT = 0, saveT = 0, promptShown = '', wasResting = false;
  function frame(io) {
    const fp = terrain && terrain.fp;
    if (!fp || !terrain.ready) return;
    if (fp !== RD.fp) loadFor(fp);
    const dt = io.dt || 0;
    RD.t += dt;
    // the game clock (ours: game hours since the first visit; resting by a fire runs it fast)
    const resting = !!(body && body.isResting && body.isResting());
    if (!RD.jr) S.gameH += (dt * (resting ? REST_SCALE : (io.timeScale || 1))) / 3600;
    if (resting !== wasResting) { wasResting = resting; S.dirty = true; }
    if (RD.building) stepBuild(2);
    if (RD.jr) journeyFrame(dt);
    if (RD.pendingAmbush) { RD.pendingAmbush.t -= dt; if (RD.pendingAmbush.t <= 0) { const pa = RD.pendingAmbush; RD.pendingAmbush = null; spawnAmbush(pa); } }
    // the camera is at the origin: our group follows
    G.position.set(origin.x - pos.x, origin.y - pos.y, origin.z - pos.z);
    if (RD.net) overlayFrame();
    toastT -= dt;
    if (toastT <= 0 && toastQ.length) { const m = toastQ.shift(); if (body && body.toast) body.toast(m); else if (dig && dig.toast) dig.toast(m); toastT = 3.4; }
    slowT += dt;
    if (slowT >= 0.25) { slowT = 0; slow(io); }
    slowerT += dt;
    if (slowerT >= 1) { slowerT = 0; slower(); }
    saveT += dt;
    if (saveT >= 3) { saveT = 0; if (S.dirty) saveNow(); }
  }
  function slow(io) {
    if (!RD.net) return;
    const u = unitOf(pos);
    // the ground covered since the last waystation; a jump (a teleport, a journey) starts it again
    const mv = RD.footPrev.distanceTo(pos);
    RD.footKm = mv < FOOT_JUMP_M ? RD.footKm + mv / 1000 : 0;
    RD.footPrev.copy(pos);
    // the waystation you are at
    let ni = -1;
    const near = nearestNode(u, 'waystation');
    if (near >= 0 && nodePos(near).distanceTo(pos) < NEAR_NODE_M) ni = near;
    RD.nearNode = ni;
    // E's target and its prompt
    RD.target = !RD.open && !(body && body.isResting && body.isResting()) ? findTarget(targets(), pos, io.F || { x: 0, y: 0, z: 0 }) : null;
    const pt = promptOf(RD.target);
    if (promptEl && pt !== promptShown) { promptShown = pt; promptEl.textContent = pt; promptEl.className = pt ? 'open' : ''; }
    if (pt && $) { const bp = $('bodyPrompt'); if (bp && bp.classList && bp.classList.contains('open')) bp.classList.remove('open'); }
    if (RD.stoneC == null || RD.stoneC.distanceTo(pos) > 220) rebuildStones();
    if (origin.distanceTo(pos) > 2000) rebuildLocalGroup();
    bountyTick();
  }
  function slower() {
    if (!RD.net && !RD.building) startBuild();
    else if (RD.net && RD.source === 'fallback' && atlas()) startBuild();   // the atlas came after us
    if (!RD.net) return;
    hookQuests(); hookTalk();
    const u = unitOf(pos);
    // the starting waystation is lit when its hearth is (firsthour.js)
    const info = startInfo();
    if (info && info.lit && !S.lit.has('waystation_start')) { S.lit.add('waystation_start'); S.dirty = true; RD.version++; }
    // walking a road: from one waystation to its neighbour on foot
    if (RD.nearNode >= 0 && !RD.jr) {
      const id = RD.net.nodes[RD.nearNode].id;
      if (S.lastNode && S.lastNode !== id) {
        const k = RD.net.edgeIndex.get(edgeId(S.lastNode, id));
        // walked (or flown) the way, not jumped: most of the road's length covered since the last waystation
        if (k !== undefined && !S.walked.has(RD.net.edges[k].id) && RD.footKm >= FOOT_SHARE * RD.net.edges[k].km) { S.walked.add(RD.net.edges[k].id); S.dirty = true; RD.version++; emit({ type: 'road_walked', id: RD.net.edges[k].id }); }
      }
      if (S.lastNode !== id) { S.lastNode = id; S.dirty = true; }
      RD.footKm = 0;
    }
    // the hearths near you: our own cold ring where the atlas built none; lit ones shown lit
    for (const [i] of hearths) if (nodePos(i).distanceTo(pos) > OWN_HEARTH_OFF_M) dropHearth(i);
    const near = nearestNode(u, 'waystation');
    if (near >= 0 && nodePos(near).distanceTo(pos) < OWN_HEARTH_M) {
      const n = RD.net.nodes[near];
      if (n.id !== 'waystation_start') {
        let h = hearthOf(near);
        const rec = hearths.get(near);
        if (rec && rec.firstNear == null) rec.firstNear = RD.t;
        // the atlas builds its shells a few pieces a frame: give it six seconds before we put our own ring down
        if (!h && (RD.source === 'fallback' || (rec && RD.t - rec.firstNear > 6))) h = placeOwnHearth(near, isLit(n.id));
        if (h && isLit(n.id) && !h.lit && !h.litShown && !(h.own && h.own.prefab !== 'warden_ash_ring')) showLit(near);
      }
    }
    // boards within reach
    for (const [id, b] of boards) if (b.pos.distanceTo(pos) > BOARD_NEAR_M * 1.6) { if (b.group) G.remove(b.group); boards.delete(id); }
    for (const s of boardsNear(u, BOARD_NEAR_M / 1000)) {
      if (boards.has(s.id)) continue;
      if (s.kind !== 'waystation') {
        // an atlas settlement: its own board (settlemath.js), with E ours
        const eye = atlasBoardEye(s.id);
        if (eye) { boards.set(s.id, { group: null, pos: eye, s, eye }); ensureFirstE(); }
        continue;
      }
      const bd = boardSpot(s);
      const p = vAt(bd, groundAt(bd) - 0.05);
      const group = boardMesh();
      boards.set(s.id, { group, pos: p, s, eye: p.clone().addScaledVector(p.clone().normalize(), 1.45) });
      place(group, p);
      G.add(group);
    }
    // craters: seen within 6 km; built within 650 m
    const list = craters();
    list.forEach((c) => {
      const km = arcKm(u, c.dir);
      if (km < CRATER_SEEN_KM && !S.seen.has(c.id)) { S.seen.add(c.id); S.dirty = true; toast(tx('crater.seen')); emit({ type: 'crater_seen', id: c.id }); }
      const st = builtCraters.get(c.id);
      if (km * 1000 < CRATER_NEAR_M && (!st || st.far)) buildCrater(c);
      else if (st && !st.far && km * 1000 > CRATER_NEAR_M * 1.8) unbuildCrater(c.id);
    });
    // a journey left by an event: too far from the road and it is over
    if (S.journey && S.journey.at && arcKm(u, S.journey.at) > RESUME_KM) { S.journey = null; S.dirty = true; toast(tx('j.abandoned')); emit({ type: 'journey_abandoned' }); }
    if (worldMap && worldMap.open) mapBar();
  }
  function dropAll() {
    for (const i of [...hearths.keys()]) dropHearth(i);
    for (const [id, b] of boards) { if (b.group) G.remove(b.group); boards.delete(id); }
    for (const id of [...builtCraters.keys()]) unbuildCrater(id);
    builtCraters.clear();
    for (const L of live.values()) dropLive(L);
    live.clear();
    placeVec.clear();
    RD.jr = null; RD.ov = null; RD.stoneC = null;
    if (RD.open) { RD.open = null; if (panel) { panel.className = ''; panel.innerHTML = ''; } }
  }
  // the clock for budgets and costs (the smoke run sets RD.clock to the real clock while the game's is simulated)
  const now = () => (RD.clock ? RD.clock() : typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (body && body.update && !body.__roads) {
    body.__roads = true;
    const up0 = body.update;
    body.update = (io) => {
      const r = up0(io);
      const t0 = now();
      try { if (io && io.pos) frame(io); } catch (e) { RD.errors++; RD.lastError = e; }
      const ms = now() - t0;
      RD.perfMs += (ms - RD.perfMs) * 0.05;
      if (ms > (RD.frameMaxMs || 0)) RD.frameMaxMs = ms;
      return r;
    };
  }

  // ---------------------------------------------------------------- the contract (window.__roads) and debugging
  RD.network = () => {
    if (!RD.net) return null;
    if (RD.netCache && RD.netCache.v === RD.version) return RD.netCache.o;
    const net = RD.net;
    const o = {
      source: RD.source,
      nodes: net.nodes.map((n) => ({ id: n.id, kind: n.kind, name: nodeName(n), dir: n.dir.slice(), lit: n.kind === 'waystation' ? isLit(n.id) : false })),
      edges: net.edges.map((e) => ({ id: e.id, a: net.nodes[e.a].id, b: net.nodes[e.b].id, km: e.km, seaKm: e.seaKm, kind: e.kind, walked: S.walked.has(e.id) })),
    };
    RD.netCache = { v: RD.version, o };
    return o;
  };
  RD.lit = (id) => isLit(id);
  RD.light = (id, free = true) => { const i = RD.net ? RD.net.index.get(id) : undefined; return i === undefined ? false : light(i, free) === true; };
  // the plan of a journey between two waystations (null if the network is not ready)
  RD.journey = (fromId, toId) => {
    if (!RD.net) return null;
    const a = RD.net.index.get(fromId), b = RD.net.index.get(toId);
    if (a === undefined || b === undefined) return { ok: false, reason: 'unknown' };
    const c = canJourney(a, b);
    if (!c.ok) return c;
    return { ok: true, km: c.plan.km, days: c.plan.nDays, rationKg: c.plan.rationKg, dangerMax: c.plan.dangerMax, path: c.path.nodes.map((i) => RD.net.nodes[i].id) };
  };
  RD.travel = (fromId, toId) => { if (!RD.net) return { ok: false, reason: 'no-network' }; const a = RD.net.index.get(fromId), b = RD.net.index.get(toId); if (a === undefined || b === undefined) return { ok: false, reason: 'unknown' }; return startJourney(a, b); };
  RD.answer = answer;
  RD.arrive = arrive;
  RD.resume = resumeJourney;
  RD.stop = stopJourney;
  RD.state = () => (RD.jr ? { from: RD.net.nodes[RD.jr.from].id, to: RD.net.nodes[RD.jr.to].id, day: RD.jr.day, of: RD.jr.plan.nDays, phase: RD.jr.phase, event: RD.jr.ev ? RD.jr.ev.kind : null, log: RD.jr.log.slice() } : null);
  RD.suspended = () => (S.journey ? { ...S.journey } : null);
  RD.openMap = (id) => { const i = id ? RD.net && RD.net.index.get(id) : RD.nearNode; return i !== undefined && i >= 0 ? openMap(i) : false; };
  RD.craters = () => craters().map((c) => ({ id: c.id, day: c.day, dir: c.dir.slice(), ironKg: c.ironKg, left: Math.max(0, c.ironKg - (S.looted[c.id] || 0)), seen: S.seen.has(c.id) }));
  RD.host = () => { const h = hostNow(); return h ? { dir: h.dir, km: h.km, onRoad: h.onRoad, arrived: h.arrived, known: !!(S.hostKnown || S.seen.has('host')), route: RD.hostRoute ? RD.hostRoute.path.nodes.map((i) => RD.net.nodes[i].id) : null } : null; };
  RD.setHost = (o = {}) => { S.host = { startDay: Number.isFinite(o.startDay) ? o.startDay : GAME.HOST_START_DAY, kmDay: Number.isFinite(o.kmDay) ? o.kmDay : HOST_KM_DAY }; S.dirty = true; return true; };
  RD.region = (dir) => regionAt(norm(dir));
  RD.day = () => S.day;
  RD.bounties = (settlementId) => { const s = settlements().find((x) => x.id === settlementId); return s ? boardBounties(s) : []; };
  RD.accept = (bountyId) => {
    for (const s of settlements()) { const b = boardBounties(s).find((x) => x.id === bountyId); if (b) return accept(b); }
    return false;
  };
  RD.accepted = () => S.accepted.map((b) => ({ id: b.id, kind: b.kind, place: b.place.id, board: b.board }));
  RD.boardFor = (settlementId) => (RD.net ? boardNotes(settlementId) : []);   // atlas.js: the notes on its board
  RD.openBoard = (settlementId) => { const s = settlements().find((x) => x.id === settlementId); return s ? openBoard(s) : null; };
  RD.onEvent = (fn) => { if (typeof fn !== 'function') return () => {}; RD.listeners.push(fn); return () => { const i = RD.listeners.indexOf(fn); if (i >= 0) RD.listeners.splice(i, 1); }; };
  RD.rumour = () => (RD.net ? rumourLine(unitOf(pos), hashStr(`${Math.floor(S.day)}|r`)) : null);
  RD.targets = (full = false) => targets().map((t) => (full ? { kind: t.kind, m: +t.pos.distanceTo(pos).toFixed(2), reach: t.reach, at: [t.pos.x, t.pos.y, t.pos.z] } : t.kind));
  RD.interact = () => { const t = RD.net ? findTarget(targets(), pos, { x: 0, y: 0, z: 0 }, { minDot: -2 }) : null; return t ? interact(t) : false; };
  RD.perf = () => ({ ms: +RD.perfMs.toFixed(4), frameMaxMs: +(RD.frameMaxMs || 0).toFixed(3), buildMs: +RD.buildMs.toFixed(1), buildSliceMaxMs: +(RD.buildMaxMs || 0).toFixed(2), overlayMs: +RD.overlayMs.toFixed(3), building: !!RD.building, nodes: RD.net ? RD.net.nodes.length : 0, edges: RD.net ? RD.net.edges.length : 0, stones: RD.stones || 0, errors: RD.errors, source: RD.source });
  RD.resetPlanet = () => { S.reset(); saveNow(); dropAll(); };
  RD._frame = frame; RD._step = stepBuild;
  if (typeof window !== 'undefined') window.__roads = RD;
  return RD;
}
