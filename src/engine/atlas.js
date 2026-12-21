// ATLAS (slice 3): the atlas in the world. atlasmath.js makes the whole moon as
// data (provinces, places); this module reads it as you travel. ATLAS.md has the
// design; every word is in atlas.text.js (English and French).
//
// What it does:
//   - once per planet (from the planet seed and the terrain's macro map, ~60-120
//     ms once, nothing saved but what you found) it makes the atlas;
//   - three times a second (nothing else per frame): which province you stand in
//     (a banner "Entering the Brine Steppes · danger 4" when you cross into
//     another, an event the first time), what you can see (landmarks and spires
//     over the curve of the moon, settlements within 2 km: found and saved), the
//     dungeons within ~4 km (registered with dungeons.js, which carves them at
//     ~300 m) and the settlements within ~1.8 km;
//   - settlements near you are built from modular pieces and props like
//     Stillwater Hold (settlemath.js plans), with their folk (names from the
//     region, faction by kind), a notice board (the roads fill it: __roads.boardFor;
//     an empty board without them), a trader and a fire to rest at, and taken down
//     again past ~2.6 km. Waystations get the Warden waystation shell with a cold
//     ward-hearth: the roads relight it (E is theirs when window.__roads is there),
//     else E relights it here as firsthour.js does;
//   - landmarks (atlaslandmarks.js) are drawn while they stand in your line of
//     sight over the curve (at most 45 km), solid and clearing the flora within
//     1.2 km, taken down when out of sight;
//   - the world map (Tab) shows the province borders and names faintly and the
//     places you know; the compass shows the known places near you.
//
// Hooks (main.js: one import and one install line, marked "ATLAS hook"): body.update
// (its 3 Hz tick runs after the body's frame), survival.pickup (E: board, hearth),
// the factions' talkHook / promptHook (chained: the folk of the atlas), worldMap.draw
// (chained), worldObjects remove / undo / exportScene (its pieces are not the
// player's). dungeons.js (ATLAS hook) takes register / unregister. ui/hud.js and
// ui/compass.js draw the compass marks (ATLAS hook). No new key.
//
// window.__atlas (the slice 3 contract): provinces(), provinceAt(dir), places(filter),
// place(id), onEvent(fn) ('place_discovered', 'province_entered', 'waystation_found',
// plus 'hearth_lit', 'board_opened', 'settlement_built'); also compassMarks(), hearth(id),
// setHearthLit(id, lit), known(id), perf(), goTo(id) (debug).

import * as THREE from 'three';
import { R } from './planet.js';
import { generateAtlas, makeSampler, AtlasSave, seenFrom, LANDMARK_H, viewKm, R_KM } from './atlasmath.js';
import { layoutOf, folkOf, chooseSpot, groupSamples, siteDir, FOOTPRINT, BOARD_PREFAB, FIRE } from './settlemath.js';
import { ui, cap, BIOME_WORD } from './atlas.text.js';
import { HEARTH_FUEL_KG, findTarget, hashStr } from './firsthourmath.js';
import { ARROW_KG } from './weaponmath.js';
import { loadSettings } from './ui/settings.js';
import { buildLandmark, disposeLandmark, LANDMARK_RADIUS } from './atlaslandmarks.js';
import { tangentFrame } from './worldobjects.js';

const TICK_S = 0.3;          // the slow check: ~3.3 Hz
const NEAR_KM = 60;          // what the tick looks at (landmarks are seen from at most ~40 km)
const DG_IN_KM = 4, DG_OUT_KM = 7;        // register atlas dungeons with dungeons.js inside 4 km, drop them past 7 km
const BUILD_KM = 1.8, UNBUILD_KM = 2.6;   // settlements built within ~2 km (the brief), taken down past 2.6 km
const WS_BUILD_KM = 1.5;
const FOLK_IN_M = 150, FOLK_OUT_M = 230;  // the folk come out when you are this close
const PIECES_PER_FRAME = 6;               // pieces placed a frame (a village is ~45)
const BANNER_S = 5.5, BANNER_AGAIN_S = 40;
const COMPASS_KM = 15;
const LM_MAX_KM = 45, LM_MARGIN_KM = 4;   // landmarks shown within their line of sight (at most 45 km), taken down 4 km further
const LM_SOLID_KM = 1.2;                 // their colliders and flora clearing while you are this close
const RATION = { id: 'trail ration', name: 'Trail ration', kind: 'food', kg: 0.5 };
const ARROWS6 = { id: 'arrows', name: 'Arrows (flint)', kind: 'ammo', kg: 6 * (ARROW_KG && ARROW_KG.arrows ? ARROW_KG.arrows : 0.03) };

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const W = () => (typeof window !== 'undefined' ? window : globalThis);

export function installAtlas(d) {
  const { $, terrain, worldObjects: wo, PREFABS, survival, body, dig, firstHour, worldMap } = d;
  const scene = d.scene || null;   // the landmarks' own groups (seen from tens of km, past worldobjects.js's 12 km)
  const lw = d.livingWorld;
  if (!terrain) return null;
  const pack = dig && dig.pack;
  const storage = d.storage !== undefined ? d.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const save = new AtlasSave(storage);
  const AT = {
    A: null, fp: null, save, listeners: [], lang: 'en', pos: null, provIdx: -1, pendIdx: -1, pendN: 0, lastBanner: new Map(),
    built: new Map(), lms: new Map(), dgReg: new Set(), pending: [], marks: [], items: [], target: null, panel: null,
    perfMs: 0, tickMs: 0, tickMax: 0, errors: 0, lastError: null, genMs: 0, tickT: 0, fixT: 0, bannerT: 0, noMap: 0,
  };
  const T = () => ui(AT.lang);
  const nm = (o) => (o && o.names ? o.names[AT.lang] || o.names.en : o ? o.name : '');
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const say = (m) => { if (!m) return; if (body && body.toast) body.toast(m); else if (dig && dig.toast) dig.toast(m); };
  function emit(ev) {
    for (const fn of AT.listeners) { try { fn(ev); } catch (e) { AT.errors++; AT.lastError = e; } }
    const w = W();
    if (w.dispatchEvent && typeof CustomEvent === 'function') { try { w.dispatchEvent(new CustomEvent('talveno:atlas', { detail: ev })); } catch { /* no window */ } }
  }
  function readLang() { try { const s = loadSettings(storage); AT.lang = s && s.lang === 'fr' ? 'fr' : 'en'; } catch { AT.lang = 'en'; } }
  readLang();
  if (typeof addEventListener === 'function') addEventListener('talveno:settings', (e) => { const l = e && e.detail && e.detail.lang; AT.lang = l === 'fr' ? 'fr' : 'en'; AT.mapNames = null; });
  const roads = () => { const r = W().__roads; return r && typeof r === 'object' ? r : null; };
  const dungeons = () => { const g = W().__dungeons; return g && typeof g.register === 'function' ? g : null; };

  // ---------- the terrain ----------
  const tmpW = [0, 0];
  const sample = (x, y, z) => { terrain.groundWater(x, y, z, tmpW); return [tmpW[0], tmpW[1]]; };
  const groundAt = (u) => terrain.groundHeight(u[0], u[1], u[2]);
  const vAt = (u, h) => new THREE.Vector3(u[0], u[1], u[2]).multiplyScalar(R + h);
  function loadPlanet(fp) {
    if (save.dirty) save.save();
    for (const S of AT.built.values()) unbuild(S);
    for (const L of AT.lms.values()) dropLandmark(L);
    AT.lms.clear();
    AT.built.clear();
    const DG = dungeons();
    if (DG) for (const id of AT.dgReg) DG.unregister(id);
    AT.dgReg.clear(); AT.pending.length = 0; AT.marks.length = 0; AT.items = [];
    AT.fp = fp; AT.A = null; AT.provIdx = -1; AT.mapRaster = null; AT.mapNames = null;
    save.loadForPlanet(fp);
    if (!terrain.map) return;
    const t0 = now();
    AT.A = generateAtlas(String(terrain.seed !== undefined ? terrain.seed : fp), makeSampler({ map: terrain.map, shape: terrain.shape }));
    AT.genMs = now() - t0;
  }

  // ---------- the pieces are not the player's (as quests.js) ----------
  const isOurs = (id) => typeof id === 'string' && id.startsWith('at:');
  let allowRemove = false;
  if (wo && !wo.__atlas) {
    wo.__atlas = true;
    const remove0 = wo.remove.bind(wo), undo0 = wo.undo.bind(wo), export0 = wo.exportScene.bind(wo);
    wo.remove = (id) => {
      if (isOurs(id) && !allowRemove) { const e = $ && $('buildStatus'); if (e) e.textContent = AT.lang === 'fr' ? 'Ceci ne vous appartient pas.' : 'That is not yours to take down.'; return false; }
      return remove0(id);
    };
    wo.undo = () => {
      const items = wo.items;
      if (items.length && items[items.length - 1].atlasAuthored) {
        const a = items.filter((it) => it.authored), b = items.filter((it) => !it.authored);
        items.length = 0; items.push(...a, ...b);
      }
      if (!items.some((it) => !it.authored)) return false;
      return undo0();
    };
    wo.exportScene = () => { const o = export0(); if (o && Array.isArray(o.objects)) o.objects = o.objects.filter((r) => !isOurs(r.id)); return o; };
  }
  // the notice board: a post and a plank board with pinned sheets (its own prefab, never saved)
  if (wo && wo.registerPrefab && !(PREFABS && PREFABS[BOARD_PREFAB]) && !wo.__atlasBoard) {
    wo.__atlasBoard = true;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 0.92 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 1 });
    const bx = (w, h, dd, x, y, z, m) => { const g = new THREE.BoxGeometry(w, h, dd); g.translate(x, y, z); return new THREE.Mesh(g, m); };
    try {
      wo.registerPrefab({
        id: BOARD_PREFAB, name: 'Notice board', category: 'Authored', clearRadius: 0.8,
        build: () => {
          const g = new THREE.Group();
          g.add(bx(0.12, 2.1, 0.12, -0.7, 1.05, 0, wood), bx(0.12, 2.1, 0.12, 0.7, 1.05, 0, wood), bx(1.6, 0.9, 0.06, 0, 1.45, 0, wood), bx(1.75, 0.1, 0.22, 0, 1.95, 0.04, wood));
          g.add(bx(0.32, 0.4, 0.01, -0.35, 1.5, 0.04, paper), bx(0.28, 0.34, 0.01, 0.25, 1.4, 0.04, paper));
          return g;
        },
        colliders: [{ type: 'box', min: [-0.8, 0, -0.12], max: [0.8, 2.0, 0.12] }], snapPoints: [],
      });
    } catch (e) { AT.errors++; AT.lastError = e; }
  }
  // the landmarks' collision and flora clearing (empty meshes: the landmark draws itself, atlaslandmarks.js)
  if (wo && wo.registerPrefab && !(PREFABS && PREFABS.atlas_lm_col) && !wo.__atlasLm) {
    wo.__atlasLm = true;
    try {
      wo.registerPrefab({ id: 'atlas_lm_col', name: 'Landmark (solid)', category: 'Authored', clearRadius: 0, build: () => new THREE.Group(), colliders: [], snapPoints: [] });
      wo.registerPrefab({ id: 'atlas_lm_clear', name: 'Landmark (clearing)', category: 'Authored', clearRadius: 1, build: () => new THREE.Group(), colliders: [], snapPoints: [] });
    } catch (e) { AT.errors++; AT.lastError = e; }
  }

  // ---------- landmarks: shown while in sight, solid while near ----------
  const _lu = new THREE.Vector3(), _lr = new THREE.Vector3(), _lf = new THREE.Vector3();
  function showLandmark(p) {
    const rad = LANDMARK_RADIUS[p.sub] || 6;
    let lo = groundAt(p.dir), sum = 0;
    for (let k = 0; k < 6; k++) { const g = groundAt(siteDir({ dir: p.dir, yaw: 0 }, Math.cos(k) * rad * 0.8, Math.sin(k) * rad * 0.8, R)); sum += g; }
    lo = Math.min(lo, sum / 6) - 0.4;
    const world = vAt(p.dir, lo), yaw = (hashStr(`${AT.fp}|${p.id}|yaw`) % 6283) / 1000;
    const { group, colliders } = buildLandmark(p.sub, hashStr(`${AT.fp}|${p.id}`));
    const q = tangentFrame(world, yaw, _lu, _lr, _lf);
    group.quaternion.copy(q);
    group.matrixAutoUpdate = true;
    if (scene) scene.add(group);
    return { p, group, world, yaw, colliders, up: _lu.clone(), right: _lr.clone(), fwd: _lf.clone(), rad, solid: null };
  }
  function solidLandmark(L, on) {
    if (!wo || (on ? L.solid : !L.solid)) return;
    if (!on) {
      const ids = new Set(L.solid.map((x) => x.id));
      for (let i = wo.items.length - 1; i >= 0; i--) if (ids.has(wo.items[i].id)) { if (wo.root && wo.items[i].mesh) wo.root.remove(wo.items[i].mesh); wo.items.splice(i, 1); }
      L.solid = null;
      if (wo.syncClearZones) wo.syncClearZones();
      return;
    }
    L.solid = [];
    const at = (x, y, z) => L.world.clone().addScaledVector(L.right, x).addScaledVector(L.up, y).addScaledVector(L.fwd, z);
    const clear = wo.place('atlas_lm_clear', L.world, L.yaw, { save: false, id: `at:lm:${L.p.id}:clear`, scale: L.rad + 2 });
    if (clear) { clear.authored = true; clear.atlasAuthored = true; L.solid.push(clear); }
    L.colliders.forEach((c, k) => {
      // one instance per collider, at its own centre (collision.js looks at objects within 32 m of you)
      const cx = c.type === 'box' ? (c.min[0] + c.max[0]) / 2 : c.pos[0], cz = c.type === 'box' ? (c.min[2] + c.max[2]) / 2 : c.pos[2];
      const inst = wo.place('atlas_lm_col', at(cx, 0, cz), L.yaw, { save: false, id: `at:lm:${L.p.id}:${k}` });
      if (!inst) return;
      inst.authored = true; inst.atlasAuthored = true;
      inst.colliders = [c.type === 'box'
        ? { type: 'box', min: [c.min[0] - cx, c.min[1], c.min[2] - cz], max: [c.max[0] - cx, c.max[1], c.max[2] - cz], walkable: c.walkable }
        : { type: 'cyl', pos: [0, c.pos[1], 0], r: c.r, h: c.h, walkable: c.walkable }];
      L.solid.push(inst);
    });
    if (wo.syncClearZones) wo.syncClearZones();
  }
  function dropLandmark(L) {
    solidLandmark(L, false);
    if (L.group) { if (scene) scene.remove(L.group); disposeLandmark(L.group); L.group = null; }
  }
  const lmShowKm = (p, eye) => Math.min(LM_MAX_KM, viewKm(LANDMARK_H[p.sub] || 10, eye) + 1);

  const prefabOf = (p, S) => {
    if (p === FIRE) return PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit';
    if (p === 'HEARTH') return S && S.lit ? (PREFABS && PREFABS.stone_fire_pit ? 'stone_fire_pit' : 'warden_fire_pit') : 'warden_ash_ring';
    return p;
  };
  const hasPrefab = (id) => !!(PREFABS && PREFABS[id]);   // registerPrefab adds to the same table (worldobjects.js)

  // ---------- building a settlement or a waystation near you ----------
  function build(p) {
    const kind = p.kind;
    const seed = hashStr(`${AT.fp}|${p.id}`);
    const spot = chooseSpot({ dir: p.dir, seed, sample, R, rad: FOOTPRINT[kind] || 10, searchM: 400, tries: 24 });
    if (!spot) return { p, none: true };
    const site = { dir: spot.dir, yaw: spot.yaw };
    const plan = layoutOf(kind, seed);
    const S = { p, site, plan, insts: [], items: [], folk: new Map(), lit: kind === 'waystation' ? isLit(p.id) : false, centre: vAt(spot.dir, spot.base) };
    queue(S);
    return S;
  }
  function queue(S) {
    const { site, plan } = S;
    const bases = {};
    for (const [g, pts] of Object.entries(groupSamples(plan))) {
      let lo = Infinity;
      for (const [x, z] of pts) lo = Math.min(lo, groundAt(siteDir(site, x, z, R)));
      bases[g] = lo - 0.05;
    }
    let i = 0;
    const push = (prefab, x, z, y, yaw, group, sink, key) => {
      const pf = prefabOf(prefab, S);
      const id = `at:${S.p.id}:${i++}`;
      if (!hasPrefab(pf)) return;
      const dir = siteDir(site, x, z, R);
      const ground = group !== 'own' && bases[group] !== undefined ? bases[group] : groundAt(dir) - (sink || 0);
      AT.pending.push({ S, prefab: pf, pos: vAt(dir, ground + (y || 0)), yaw: site.yaw + (yaw || 0), id, key });
    };
    for (const it of plan.items) push(it.prefab, it.x, it.z, it.y, it.yaw, it.group, it.sink, it.key);
    const sp = plan.spots;
    S.items = [];
    if (sp.board) {
      push(BOARD_PREFAB, sp.board[0], sp.board[1], 0, sp.board[2], 'own', 0.05, 'board');
      const bd = siteDir(site, sp.board[0], sp.board[1], R);
      S.items.push({ kind: 'board', pos: vAt(bd, groundAt(bd) + 1.45), reach: 2.6, S });
    }
    if (sp.hearth) {
      const hd = siteDir(site, sp.hearth[0], sp.hearth[1], R);
      S.items.push({ kind: 'hearth', pos: vAt(hd, (bases.shelter !== undefined ? bases.shelter : groundAt(hd)) + 0.3), reach: 2.6, S, off: S.lit });
      S.hearthPos = S.items[S.items.length - 1].pos;
      const rd = siteDir(site, 1.15, 1.45, R);
      S.respawn = vAt(rd, groundAt(rd) + 1.75);
    }
    S.queued = true;
  }
  function placeSome(n) {
    let k = 0;
    while (AT.pending.length && k < n) {
      const q = AT.pending.shift();
      if (!AT.built.has(q.S.p.id) || AT.built.get(q.S.p.id) !== q.S) continue;
      k++;
      const inst = wo.place(q.prefab, q.pos, q.yaw, { save: false, id: q.id });
      if (inst) { inst.authored = true; inst.atlasAuthored = true; q.S.insts.push(inst); if (q.key === 'hearth') q.S.hearthInst = inst; }
    }
    if (k && !AT.pending.length) { if (wo.syncClearZones) wo.syncClearZones(); if (wo.onChange) wo.onChange(); }
  }
  function dropInsts(S) {
    if (!wo || !S.insts.length) return;
    const ids = new Set(S.insts.map((x) => x.id));
    const items = wo.items;
    for (let i = items.length - 1; i >= 0; i--) if (ids.has(items[i].id)) { if (wo.root && items[i].mesh) wo.root.remove(items[i].mesh); items.splice(i, 1); }
    S.insts = []; S.hearthInst = null;
    if (wo.syncClearZones) wo.syncClearZones();
  }
  function unbuild(S) {
    if (!S || S.none) return;
    for (const f of S.folk.values()) removeAgent(f.a);
    S.folk.clear();
    dropInsts(S);
    if (AT.panel && AT.panel.S === S) closePanel(false);
  }
  // something else swept our pieces away (firsthour.js re-placing its site drops every authored piece)
  function stillThere(S) { return !S.insts.length || wo.items.includes(S.insts[0]); }

  // ---------- the ward-hearth of a waystation ----------
  function isLit(id) {
    const r = roads();
    if (r && typeof r.lit === 'function') { try { return !!r.lit(id); } catch { /* their trouble */ } }
    return save.lit.has(id);
  }
  function setLitLook(S, lit) {
    if (!S || S.none || S.lit === lit) return;
    S.lit = lit;
    const it = S.items.find((x) => x.kind === 'hearth');
    if (it) it.off = lit;
    if (S.hearthInst && wo) {
      const old = S.hearthInst;
      const pos = old.pos ? old.pos.clone() : null, yaw = old.yaw || 0;
      const items = wo.items, i = items.indexOf(old);
      if (i >= 0) { if (wo.root && old.mesh) wo.root.remove(old.mesh); items.splice(i, 1); }
      S.insts = S.insts.filter((x) => x !== old);
      if (pos) {
        const inst = wo.place(prefabOf('HEARTH', S), pos, yaw, { save: false, id: old.id });
        if (inst) { inst.authored = true; inst.atlasAuthored = true; S.insts.push(inst); S.hearthInst = inst; }
      }
    }
  }
  function timberKg() { let s = 0; if (pack) for (const it of Object.values(pack.items)) if (it.kind === 'timber') s += it.kg; return s; }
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
  function kgHeld(sel) { let s = 0; if (pack) for (const [id, it] of Object.entries(pack.items)) if (sel.id ? id === sel.id : it.kind === sel.kind) s += it.kg; return s; }
  function lightHearth(S) {
    if (S.lit) return false;
    const surv = isSurv();
    if (surv) {
      if (timberKg() < HEARTH_FUEL_KG - 1e-6) { say(T().hearthNoWood); return true; }
      takeKg({ kind: 'timber' }, HEARTH_FUEL_KG);
      if (dig && dig.renderDrawer) dig.renderDrawer();
    }
    save.light(S.p.id); save.save();
    setLitLook(S, true);
    if (surv && body && body.run && S.respawn) { body.run.setHearth(S.respawn); if (body.run.save) body.run.save(); }
    say(T().hearthLit);
    emit({ type: 'hearth_lit', id: S.p.id, name: nm(S.p) });
    return true;
  }

  // ---------- the folk ----------
  function removeAgent(a) {
    if (!a || !lw) return;
    const i = lw.agents.indexOf(a);
    if (i >= 0) lw.agents.splice(i, 1);
    if (a.group && lw.root) lw.root.remove(a.group);
  }
  const hTmp = new THREE.Vector3();
  function folkTick(S) {
    if (!lw || !lw.spawn || S.none || S.p.kind === 'waystation') return;
    const dd = S.centre.distanceTo(AT.pos);
    if (dd > FOLK_OUT_M) { for (const f of S.folk.values()) removeAgent(f.a); S.folk.clear(); return; }
    if (!S.folkDefs) S.folkDefs = folkOf(S.p.id, S.p.kind, (AT.A.province(S.p.provinceId) || {}).region, hashStr(`${AT.fp}|${S.p.id}`));
    const mctx = lw.minds && lw.minds.ctx, t = mctx ? mctx.now || 0 : 0;
    for (const def of S.folkDefs) {
      let f = S.folk.get(def.id);
      if (f && (f.a.dead || !lw.agents.includes(f.a))) { if (f.a.dead) f.a.persistent = false; S.folk.delete(def.id); if (f.a.dead) { S.dead = S.dead || new Set(); S.dead.add(def.id); } f = null; }
      if (S.dead && S.dead.has(def.id)) continue;
      if (!f) {
        if (dd > FOLK_IN_M) continue;
        const pd = siteDir(S.site, def.at[0], def.at[1], R), fd = siteDir(S.site, def.face[0], def.face[1], R);
        const post = vAt(pd, groundAt(pd));
        hTmp.set(fd[0], fd[1], fd[2]).multiplyScalar(R).sub(post);
        const a = lw.spawn(def.species, post.clone(), hTmp.lengthSq() > 1e-6 ? hTmp.clone() : null, { persistent: true });
        if (!a) continue;
        a.atlasFolk = { placeId: S.p.id, role: def.role, name: def.name, kind: S.p.kind, id: def.id };
        S.folk.set(def.id, { a, post, def });
        continue;
      }
      // keep them near their post (as quests.js does for the Hold's people)
      const a = f.a, away = a.pos.distanceTo(f.post);
      if (a.wpn && (a.wpn.hostileUntil > t || a.wpn.fleeUntil > t)) continue;
      if (away > 40 && a.pos.distanceTo(AT.pos) > 30) { a.pos.copy(f.post); continue; }
      if (def.species === 'heard_cantor') continue;                   // factions.js steers the cult
      const m = lw.minds && lw.minds.mind ? lw.minds.mind(a) : null;
      if (!m) continue;
      if (AT.panel && AT.panel.a === a) { m.forced = 'greet'; m.forcedUntil = t + 1; continue; }
      if (away > 4) { m.home = { x: f.post.x, y: f.post.y, z: f.post.z }; m.forced = 'home'; m.forcedUntil = t + 1.2; }
      else if (a.pos.distanceTo(AT.pos) < 7) { m.forced = 'greet'; m.forcedUntil = t + 0.8; }
    }
  }
  // talking: the factions' talk asks talkHook first (quests.js named people, then ours)
  function hookFactions() {
    const FX = W().__factions;
    if (!FX || FX.__atlas) return !!FX;
    FX.__atlas = true;
    const talk0 = FX.talkHook, prompt0 = FX.promptHook;
    FX.talkHook = (a) => (a && a.atlasFolk ? openFolk(a) : talk0 ? talk0(a) : false);
    FX.promptHook = (a) => (a && a.atlasFolk ? (a.atlasFolk.role === 'trader' ? T().traderPrompt(a.atlasFolk.name) : T().folkPrompt(a.atlasFolk.name)) : prompt0 ? prompt0(a) : '');
    return true;
  }

  // a dungeon found by dungeons.js (60 m from its mouth) is a place found
  let dgHooked = null;
  function hookDungeons() {
    const DG = dungeons();
    if (!DG || dgHooked === DG || !DG.onEvent) return;
    dgHooked = DG;
    DG.onEvent((ev) => { if (ev && ev.type === 'discovered' && AT.A) { const p = AT.A.place(ev.id); if (p) discover(p, 'found'); } });
  }

  // ---------- the panel (board, trader, a word with the folk) ----------
  let doc = typeof document !== 'undefined' ? document : null;
  let panelEl = null, bannerEl = null, promptEl = null;
  function ensureDom() {
    if (!doc || !doc.createElement || panelEl) return;
    try {
      if (doc.head && !doc.getElementById('atlasStyle')) {
        const st = doc.createElement('style');
        st.id = 'atlasStyle';
        st.textContent = `/* ATLAS (atlas.js): the province banner, the settlement panel, the prompt; UI.md tokens */
#atBanner { position: fixed; left: 50%; top: 64px; transform: translateX(-50%); text-align: center; pointer-events: none; opacity: 0; transition: opacity .8s var(--ease, ease); z-index: 27; text-shadow: var(--shadow-text, 0 1px 2px #000); zoom: var(--ui-scale, 1); }
#atBanner.open { opacity: 1; }
#atBanner .atTitle { font-family: var(--font-display, Georgia, serif); font-size: var(--fs-xl, 20px); letter-spacing: .08em; color: var(--gold-hi, #ead096); }
#atBanner .atRule { height: 1px; margin: 5px auto; width: 70%; background: linear-gradient(90deg, transparent, var(--gold-rule, rgba(201,164,92,.55)), transparent); }
#atBanner .atSub { font-family: var(--font-text, sans-serif); font-size: var(--fs-s, 11.5px); color: var(--parch-dim, #bcae8f); max-width: 520px; }
#atPrompt { display: none; position: fixed; left: 50%; bottom: 23%; transform: translateX(-50%); padding: 6px 16px; background: rgba(14, 12, 9, 0.82); border: var(--line-strong, 1px solid rgba(201,164,92,.55)); border-radius: var(--r-m, 4px); color: var(--parch, #e9dec4); font-family: var(--font-text, sans-serif); font-size: var(--fs-m, 12.5px); letter-spacing: .03em; pointer-events: none; z-index: 28; text-shadow: var(--shadow-text, 0 1px 2px #000); }
#atPanel { display: none; position: fixed; right: 4%; top: 22%; width: 340px; max-width: 90vw; padding: var(--sp-4, 16px); background: var(--panel-bg, rgba(20,18,14,.95)); border: var(--line-strong, 1px solid rgba(201,164,92,.55)); border-radius: var(--r-l, 7px); box-shadow: var(--shadow-panel, 0 14px 40px rgba(0,0,0,.6)); color: var(--parch, #e9dec4); font-family: var(--font-text, sans-serif); font-size: var(--fs-m, 12.5px); z-index: 40; zoom: var(--ui-scale, 1); }
#atPanel.open { display: block; }
#atPanel h3 { margin: 0 0 4px; font-family: var(--font-display, Georgia, serif); font-weight: normal; font-size: var(--fs-l, 15px); letter-spacing: .06em; color: var(--gold-hi, #ead096); }
#atPanel .atKind { font-size: var(--fs-xs, 10.5px); letter-spacing: .18em; text-transform: uppercase; color: var(--gold, #c9a45c); margin-bottom: var(--sp-2, 8px); }
#atPanel .atLine { margin: var(--sp-2, 8px) 0; line-height: 1.4; color: var(--parch-dim, #bcae8f); }
#atPanel .atNote { border-top: var(--line, 1px solid rgba(201,164,92,.22)); padding: var(--sp-2, 8px) 0; }
#atPanel .atNote b { color: var(--parch, #e9dec4); font-weight: 600; }
#atPanel .atBtns { display: flex; flex-direction: column; gap: var(--sp-1, 4px); margin-top: var(--sp-3, 12px); }
#atPanel button { text-align: left; padding: 6px 10px; font-size: var(--fs-m, 12.5px); }
#atPanel button[disabled] { opacity: .45; cursor: default; }`;
        doc.head.appendChild(st);
      }
      const mk = (id) => { let e = doc.getElementById(id); if (!e) { e = doc.createElement('div'); e.id = id; (doc.body || doc.documentElement).appendChild(e); } return e; };
      panelEl = mk('atPanel'); bannerEl = mk('atBanner'); promptEl = mk('atPrompt');
    } catch (e) { AT.errors++; AT.lastError = e; doc = null; }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function showPanel(o) {
    ensureDom();
    AT.panel = o;
    emit({ type: 'panel', what: o.what, id: o.S ? o.S.p.id : null });
    if (!panelEl) return true;
    const t = T();
    let html = `<h3>${esc(o.title)}</h3><div class="atKind">${esc(o.kind || '')}</div>`;
    if (o.line) html += `<div class="atLine">${esc(o.line)}</div>`;
    for (const n of o.notes || []) html += `<div class="atNote">${n.title ? `<b>${esc(n.title)}</b><br>` : ''}${esc(n.text || '')}</div>`;
    html += '<div class="atBtns">';
    (o.buttons || []).forEach((b, i) => { html += `<button data-i="${i}"${b.off ? ' disabled' : ''}>${esc(b.label)}</button>`; });
    html += `<button data-i="close">${esc(t.close)}</button></div>`;
    panelEl.innerHTML = html;
    panelEl.classList.add('open');
    if (panelEl.querySelectorAll) for (const btn of panelEl.querySelectorAll('button')) {
      btn.onclick = () => {
        const k = btn.getAttribute('data-i');
        if (k === 'close') { closePanel(true); return; }
        const b = o.buttons[+k];
        if (b && !b.off && b.go) b.go();
      };
    }
    if (doc && doc.pointerLockElement && doc.exitPointerLock) doc.exitPointerLock();
    return true;
  }
  function closePanel(relock) {
    if (!AT.panel) return;
    AT.panel = null;
    if (panelEl) panelEl.classList.remove('open');
    if (relock) {
      const c = d.renderer && d.renderer.domElement;
      if (c && c.requestPointerLock) { try { const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not now */ } }
    }
  }
  function kindWord(p) { return p.kind === 'landmark' || p.kind === 'dungeon' ? T().kinds[p.kind] : T().kinds[p.kind] || ''; }
  function openBoard(S) {
    const t = T();
    let notes = [];
    const r = roads();
    const fn = r && (typeof r.boardFor === 'function' ? r.boardFor : typeof r.board === 'function' ? r.board : null);   // the roads' name for it (boardFor, or board)
    if (fn) {
      try {
        const got = fn.call(r, S.p.id, { kind: S.p.kind, provinceId: S.p.provinceId, tier: S.p.tier, name: nm(S.p) }) || [];
        const loc = (v) => (v && typeof v === 'object' ? String(v[AT.lang] || v.en || '') : v ? String(v) : '');   // a plain string or { en, fr }
        notes = (Array.isArray(got) ? got : []).slice(0, 8).map((n) => (typeof n === 'string' ? { text: n } : { title: loc(n && n.title), text: loc(n && (n.text || n.body)) }));
      } catch (e) { AT.errors++; AT.lastError = e; }
    }
    if (!notes.length) notes = [{ text: t.boardEmpty }];
    emit({ type: 'board_opened', id: S.p.id, name: nm(S.p) });
    return showPanel({ what: 'board', S, title: `${t.board} · ${nm(S.p)}`, kind: kindWord(S.p), notes });
  }
  function tradeButtons(S, a) {
    const t = T(), surv = isSurv();
    return t.offers.map((o) => {
      const sel = o.give === 'hide' ? { id: 'hide' } : { kind: o.give };
      const can = surv && kgHeld(sel) >= o.kg - 1e-6;
      return { label: o.label, off: !can, go: () => {
        if (!isSurv() || kgHeld(sel) < o.kg - 1e-6) return;
        takeKg(sel, o.kg);
        const got = o.get === 'arrows' ? ARROWS6 : RATION;
        if (pack && pack._add) pack._add(got.id, got.name, got.kind, got.kg);
        if (dig && dig.renderDrawer) dig.renderDrawer();
        say(t.tradeDone);
        openFolk(a, true);
      } };
    });
  }
  function openFolk(a, again = false) {
    const F = a.atlasFolk, S = AT.built.get(F.placeId);
    if (!S) return false;
    const t = T();
    const lines = t.greet[S.p.kind] || t.greet.village;
    const line = lines[(hashStr(F.id) + (again ? 1 : 0)) % lines.length];
    const trader = F.role === 'trader';
    const buttons = trader ? tradeButtons(S, a) : [];
    const anyTrade = buttons.some((b) => !b.off);
    return showPanel({
      what: trader ? 'trader' : 'folk', S, a, title: `${F.name} · ${nm(S.p)}`, kind: trader ? t.trader : kindWord(S.p),
      line: trader && !anyTrade && isSurv() ? t.tradeNone : line, buttons,
    });
  }

  // ---------- E ----------
  if (survival && survival.pickup && !survival.__atlas) {
    survival.__atlas = true;
    const pick0 = survival.pickup;
    survival.pickup = (pos, fwd) => {
      try {
        if (AT.panel) { closePanel(true); return true; }
        if (!(body && body.isResting && body.isResting()) && AT.items.length) {
          const it = findTarget(AT.items, pos, fwd);
          if (it && it.kind === 'board') return openBoard(it.S);
          if (it && it.kind === 'hearth' && !roads()) return lightHearth(it.S);
        }
      } catch (e) { AT.errors++; AT.lastError = e; }
      return pick0(pos, fwd);
    };
  }
  function promptFor(it) {
    if (!it) return '';
    const t = T();
    if (it.kind === 'board') return t.boardPrompt;
    if (it.kind === 'hearth') return roads() ? '' : t.hearthPrompt;
    return '';
  }

  // ---------- the banner ----------
  function banner(p) {
    ensureDom();
    const t = T();
    if (!bannerEl) { say(t.entering(nm(p), p.tier)); return; }
    bannerEl.innerHTML = `<div class="atTitle">${esc(cap(t.entering(nm(p), p.tier)))}</div><div class="atRule"></div><div class="atSub">${esc(p.desc[AT.lang] || p.desc.en)}</div>`;
    bannerEl.classList.add('open');
    AT.bannerT = BANNER_S;
  }

  // ---------- the 3 Hz tick ----------
  const U = [0, 0, 0];
  function syncFixed() {
    const A = AT.A;
    try {
      const fi = firstHour && firstHour.siteInfo ? firstHour.siteInfo() : null;
      if (fi && Array.isArray(fi.dir)) A.moveFixed('waystation_start', fi.dir);
      const Q = W().__quests, qi = Q && Q.siteInfo ? Q.siteInfo() : null;
      if (qi && qi.hold && Array.isArray(qi.hold.dir)) A.moveFixed('stillwater', qi.hold.dir);
    } catch (e) { AT.errors++; AT.lastError = e; }
  }
  function discover(p, how) {
    if (!save.know(p.id)) return;
    save.save();
    if (p.kind !== 'dungeon') say(T().found(nm(p)));   // dungeons.js says its own
    emit({ type: 'place_discovered', id: p.id, kind: p.kind, name: nm(p), sub: p.sub, dungeonKind: p.dungeonKind, provinceId: p.provinceId, how });
    if (p.kind === 'waystation') emit({ type: 'waystation_found', id: p.id, name: nm(p), dir: p.dir.slice(), pos: hearthOf(p.id) });
  }
  function hearthOf(id) {
    const S = AT.built.get(id);
    const v = S && S.hearthPos;
    return v ? { x: v.x, y: v.y, z: v.z } : null;
  }
  function tick(pos, F) {
    const A = AT.A;
    const r = pos.length() || 1;
    U[0] = pos.x / r; U[1] = pos.y / r; U[2] = pos.z / r;
    // the province
    const idx = A.provinceIndexAt(U);
    if (idx !== AT.provIdx) {
      if (idx === AT.pendIdx) AT.pendN++; else { AT.pendIdx = idx; AT.pendN = 1; }
      if (AT.pendN >= 2 || AT.provIdx < 0) {
        const p = A.provinces[idx], first = save.enter(p.id);
        if (first) save.save();
        const last = AT.lastBanner.get(p.id) || -1e9, tNow = now() / 1000;
        if (AT.provIdx >= 0 || first) { if (tNow - last > BANNER_AGAIN_S || first) { banner(p); AT.lastBanner.set(p.id, tNow); } }
        AT.provIdx = idx;
        emit({ type: 'province_entered', id: p.id, name: nm(p), tier: p.tier, biome: p.biome, first });
      }
    } else AT.pendN = 0;
    // the start's waystation and Stillwater are where the game put them
    AT.fixT -= TICK_S;
    if (AT.fixT <= 0) { AT.fixT = 2; syncFixed(); }
    // what is near
    const eye = Math.max(1.8, r - R);
    const DG = dungeons();
    AT.marks.length = 0;
    A.near(U, NEAR_KM, (p, km) => {
      if (!save.known.has(p.id) && seenFrom(p, km, Math.max(1.8, eye - (p.h || 0)))) discover(p, 'seen');
      if (p.fixed) return;
      if (p.kind === 'dungeon') {
        if (km < DG_IN_KM && DG && !AT.dgReg.has(p.id)) {
          if (DG.register({ id: p.id, kind: p.dungeonKind, dir: p.dir, seed: p.seed, dIdx: p.dIdx, tier: p.tier, region: p.region, names: p.names, dist: 0 })) AT.dgReg.add(p.id);
        }
        return;
      }
      if (p.kind === 'landmark') {
        const show = lmShowKm(p, eye);
        if (km < show && !AT.lms.has(p.id)) { try { AT.lms.set(p.id, showLandmark(p)); } catch (e) { AT.errors++; AT.lastError = e; } }
        if (save.known.has(p.id) && km < show) mark(p, km);
        return;
      }
      const want = p.kind === 'waystation' ? WS_BUILD_KM : BUILD_KM;
      if (km < want && !AT.built.has(p.id)) {
        const S = build(p);
        AT.built.set(p.id, S);
        if (!S.none) emit({ type: 'settlement_built', id: p.id, kind: p.kind });
      }
      if (save.known.has(p.id) && km < COMPASS_KM) mark(p, km);
    });
    // dungeons gone far, settlements left behind
    if (DG) {
      const reg = DG.registered ? new Set(DG.registered()) : null;
      for (const id of AT.dgReg) {
        const p = A.place(id);
        const km = p ? Math.acos(Math.max(-1, Math.min(1, p.dir[0] * U[0] + p.dir[1] * U[1] + p.dir[2] * U[2]))) * R_KM : Infinity;
        if (reg && !reg.has(id)) { AT.dgReg.delete(id); continue; }           // dungeons.js forgot it (another planet): again next tick
        if (km > DG_OUT_KM && DG.unregister(id)) AT.dgReg.delete(id);
      }
    }
    // landmarks out of sight are taken down; the near ones are solid
    for (const [id, L] of AT.lms) {
      const km = Math.acos(Math.max(-1, Math.min(1, L.p.dir[0] * U[0] + L.p.dir[1] * U[1] + L.p.dir[2] * U[2]))) * R_KM;
      if (km > lmShowKm(L.p, eye) + LM_MARGIN_KM) { dropLandmark(L); AT.lms.delete(id); continue; }
      if (L.solid && L.solid.length && !wo.items.includes(L.solid[0])) L.solid = null;   // swept away by someone else: placed again
      solidLandmark(L, km < LM_SOLID_KM);
    }
    AT.items = [];
    for (const [id, S] of AT.built) {
      const p = S.p;
      const km = Math.acos(Math.max(-1, Math.min(1, p.dir[0] * U[0] + p.dir[1] * U[1] + p.dir[2] * U[2]))) * R_KM;
      if (km > UNBUILD_KM) { unbuild(S); AT.built.delete(id); continue; }
      if (S.none) continue;
      if (S.queued && !AT.pending.some((q) => q.S === S) && !stillThere(S)) { S.insts = []; queue(S); }
      if (p.kind === 'waystation') {
        const lit = isLit(p.id);
        if (lit !== S.lit) setLitLook(S, lit);
        if (!save.known.has(p.id) && S.centre.distanceTo(pos) < 60) discover(p, 'visited');
      } else if (!save.known.has(p.id) && S.centre.distanceTo(pos) < 200) discover(p, 'visited');
      folkTick(S);
      if (S.centre.distanceTo(pos) < 60) for (const it of S.items) AT.items.push(it);
    }
    AT.marks.sort((a, b) => a.km - b.km);
    if (AT.marks.length > 4) AT.marks.length = 4;
    // what E would do, and the prompt
    const it = AT.items.length && !(body && body.isResting && body.isResting()) ? findTarget(AT.items, pos, F || { x: 0, y: 0, z: 0 }) : null;
    AT.target = it;
    const txt = AT.panel ? '' : promptFor(it);
    if (txt) ensureDom();
    if (promptEl) { promptEl.textContent = txt; promptEl.style.display = txt ? 'block' : 'none'; }
    if (txt && $) { const bp = $('bodyPrompt'); if (bp && bp.classList && bp.classList.contains('open')) bp.classList.remove('open'); }
    // walked away from the panel
    if (AT.panel) {
      const at = AT.panel.a ? AT.panel.a.pos : AT.panel.S && AT.panel.S.items[0] ? AT.panel.S.items[0].pos : null;
      if (at && at.distanceTo(pos) > 7) closePanel(false);
    }
    if (save.dirty) save.save();
  }
  const markPool = [];
  function mark(p, km) {
    const m = markPool[AT.marks.length] || (markPool[AT.marks.length] = { x: 0, y: 0, z: 0, label: '', kind: 'place', km: 0, id: '' });
    const rr = R + (p.h || 0);
    m.x = p.dir[0] * rr; m.y = p.dir[1] * rr; m.z = p.dir[2] * rr; m.label = nm(p); m.km = km; m.id = p.id; m.kind = 'place';
    AT.marks.push(m);
  }

  // ---------- the frame (after the body's) ----------
  AT.frame = (io) => {
    const t0 = now();
    try {
      const fp = terrain.fp;
      if (!fp || !terrain.ready) return;
      if (fp !== AT.fp) loadPlanet(fp);
      if (!AT.A) { if (terrain.map && AT.noMap++ % 30 === 0) loadPlanet(fp); return; }
      const dt = io.dt || 0.016;
      AT.pos = io.pos;
      if (AT.pending.length) placeSome(PIECES_PER_FRAME);
      for (const L of AT.lms.values()) if (L.group) L.group.position.set(L.world.x - io.pos.x, L.world.y - io.pos.y, L.world.z - io.pos.z);   // the floating origin (main.js)
      if (AT.bannerT > 0) { AT.bannerT -= dt; if (AT.bannerT <= 0 && bannerEl) bannerEl.classList.remove('open'); }
      AT.tickT -= dt;
      if (AT.tickT <= 0) {
        AT.tickT = TICK_S;
        hookFactions(); hookDungeons();
        const k0 = now();
        tick(io.pos, io.F);
        const k = now() - k0;
        AT.tickMs += (k - AT.tickMs) * 0.1; AT.tickMax = Math.max(AT.tickMax * 0.995, k);
      }
    } catch (e) { AT.errors++; AT.lastError = e; }
    finally { AT.perfMs += (now() - t0 - AT.perfMs) * 0.05; }
  };
  if (body && body.update && !body.__atlas) {
    body.__atlas = true;
    const update0 = body.update;
    body.update = (io) => { update0(io); AT.frame(io); };
  }

  // ---------- the world map (Tab): province borders and names, faintly; the places you know ----------
  const MAP_W = 240, MAP_H = 120;
  function mapRaster() {
    if (AT.mapRaster || !AT.A || !doc || !doc.createElement) return AT.mapRaster;
    const t0 = now();
    const A = AT.A, ids = new Uint8Array(MAP_W * MAP_H);
    const u = [0, 0, 0];
    for (let y = 0; y < MAP_H; y++) {
      const la = (0.5 - (y + 0.5) / MAP_H) * Math.PI, cl = Math.cos(la), sl = Math.sin(la);
      for (let x = 0; x < MAP_W; x++) {
        const lo = (0.5 - (x + 0.5) / MAP_W) * Math.PI * 2;
        u[0] = cl * Math.cos(lo); u[1] = sl; u[2] = cl * Math.sin(lo);
        ids[y * MAP_W + x] = A.provinceIndexAt(u);
      }
    }
    const cv = doc.createElement('canvas');
    cv.width = MAP_W; cv.height = MAP_H;
    const c = cv.getContext && cv.getContext('2d');
    if (!c) return null;
    const img = c.createImageData(MAP_W, MAP_H);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const i = y * MAP_W + x, v = ids[i];
      const edge = (x + 1 < MAP_W && ids[i + 1] !== v) || (y + 1 < MAP_H && ids[i + MAP_W] !== v) || (x === MAP_W - 1 && ids[y * MAP_W] !== v);
      if (!edge) continue;
      img.data[i * 4] = 234; img.data[i * 4 + 1] = 208; img.data[i * 4 + 2] = 150; img.data[i * 4 + 3] = 120;
    }
    c.putImageData(img, 0, 0);
    AT.mapRaster = cv; AT.mapMs = now() - t0;
    return cv;
  }
  const KIND_COL = { waystation: '#d4633a', village: '#c9a45c', archive: '#e9dec4', shrine: '#a57cf2', camp: '#9fb46a', landmark: '#ead096', dungeon: '#877c67' };
  const KIND_SHAPE = { waystation: 'diamondS', village: 'circle', archive: 'square', shrine: 'triangle', camp: 'circleO', landmark: 'triangle', dungeon: 'square' };
  // POLISH: drawn for the map's view (zoom, pan), names laid out by the map (no overlap), the map's filters
  function drawMapLayer() {
    const c = worldMap.ctx, cv = worldMap.canvas;
    if (!c || !cv || !worldMap.open || !AT.A) return;
    const Wd = cv.width, Ht = cv.height, D2 = 180 / Math.PI;
    const pv = worldMap.xy ? null : [0, 0];
    const toXY = (u) => {
      if (worldMap.dirXY) return worldMap.dirXY(u[0], u[1], u[2], [0, 0]);
      const la = Math.asin(Math.max(-1, Math.min(1, u[1]))) * D2, lo = Math.atan2(u[2], u[0]) * D2; pv[0] = ((180 - lo) / 360) * Wd; pv[1] = ((90 - la) / 180) * Ht; return pv;
    };
    const show = (f) => !worldMap.show || worldMap.show(f);
    const onCv = (x, y, m = 20) => x >= -m && y >= -m && x <= Wd + m && y <= Ht + m;
    const label = (t, x, y, o) => { if (worldMap.label) worldMap.label(t, x, y, o); else { c.fillStyle = o.color; c.fillText(t, x, y); } };
    const ras = mapRaster();
    if (ras) { if (worldMap.drawEquirect) worldMap.drawEquirect(ras, 0.55, false); else { c.save(); c.globalAlpha = 0.55; c.imageSmoothingEnabled = false; c.drawImage(ras, 0, 0, Wd, Ht); c.restore(); } }
    const z = worldMap.view ? worldMap.view.z : 1;
    // province names, faint; the ones you entered a little brighter (and their tier)
    if (show('names')) {
      for (const p of AT.A.provinces) {
        const [x, y] = toXY(p.dir);
        if (!onCv(x, y, 60)) continue;
        const ent = save.entered.has(p.id);
        label(cap(nm(p)) + (ent ? ` · ${p.tier}` : ''), x, y, { priority: ent ? 6 : 2, color: '#e9dec4', alpha: ent ? 0.9 : 0.45, font: `italic ${z > 2.5 ? 11 : 9}px "Palatino Linotype", Georgia, serif`, r: 0 });
      }
    }
    // the places you know: a shape per kind (colour-blind safe), named when zoomed in
    if (show('places')) {
      c.save();
      for (const id of save.known) {
        const p = AT.A.place(id);
        if (!p) continue;
        const [x, y] = toXY(p.dir);
        if (!onCv(x, y)) continue;
        c.fillStyle = worldMap.colour ? worldMap.colour(p.kind) : (KIND_COL[p.kind] || '#c9a45c'); c.strokeStyle = '#0c0f15'; c.lineWidth = 1;
        const sh = p.kind === 'landmark' && !(p.sub === 'spire' || p.sub === 'monolith') ? 'circle' : (KIND_SHAPE[p.kind] || 'circle');
        if (worldMap.shape) worldMap.shape(c, sh, x, y, z > 2.5 ? 4.5 : 3.5); else { c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); }
        c.fill(); c.stroke();
        if (z > 1.8 || p.kind === 'waystation' || p.kind === 'dungeon') label(cap(nm(p)), x, y, { priority: p.kind === 'dungeon' ? 14 : p.kind === 'waystation' ? 12 : 10, color: '#f4e6c4', r: 5, font: '10px system-ui, sans-serif' });
      }
      c.restore();
    }
  }
  if (worldMap && worldMap.draw && !worldMap.__atlas) {
    worldMap.__atlas = true;
    const draw0 = worldMap.draw.bind(worldMap);
    worldMap.draw = (ctxObj) => { draw0(ctxObj); try { drawMapLayer(); } catch (e) { AT.errors++; AT.lastError = e; } };
  }

  // ---------- window.__atlas (the slice 3 contract) ----------
  const provRec = (p) => (p ? { id: p.id, name: nm(p), tier: p.tier, biome: p.biome, watched: p.watched, region: p.region, names: p.names, desc: p.desc[AT.lang] || p.desc.en, biomeWord: BIOME_WORD[p.biome] ? BIOME_WORD[p.biome][AT.lang] : p.biome, dir: p.dir.slice(), entered: save.entered.has(p.id) } : null);
  const placeRec = (p) => {
    if (!p) return null;
    const o = { id: p.id, kind: p.kind, name: nm(p), names: p.names, dir: p.dir.slice(), provinceId: p.provinceId, tier: p.tier, known: save.known.has(p.id) };
    if (p.faction) o.faction = p.faction;
    if (p.dungeonKind) o.dungeonKind = p.dungeonKind;
    if (p.sub) o.sub = p.sub;
    if (p.host) o.host = p.host;
    return o;
  };
  AT.api = {
    ready: () => !!AT.A,
    provinces: () => (AT.A ? AT.A.provinces.map(provRec) : []),
    provinceAt: (dir) => {
      if (!AT.A || !dir) return null;
      const u = Array.isArray(dir) ? dir : [dir.x, dir.y, dir.z];
      const l = Math.hypot(u[0], u[1], u[2]) || 1;
      return provRec(AT.A.provinceAt([u[0] / l, u[1] / l, u[2] / l]));
    },
    province: (id) => (AT.A ? provRec(AT.A.province(id)) : null),
    places: (filter = {}) => {
      if (!AT.A) return [];
      const f = filter || {};
      const list = AT.A.filter(f);
      return (f.known === undefined ? list : list.filter((p) => save.known.has(p.id) === !!f.known)).map(placeRec);
    },
    place: (id) => (AT.A ? placeRec(AT.A.place(id)) : null),
    onEvent: (fn) => { if (typeof fn !== 'function') return () => {}; AT.listeners.push(fn); return () => { AT.listeners = AT.listeners.filter((x) => x !== fn); }; },
    known: (id) => save.known.has(id),
    compassMarks: () => AT.marks,
    hearth: (id) => hearthOf(id),
    respawnAt: (id) => { const S = AT.built.get(id); return S && S.respawn ? { x: S.respawn.x, y: S.respawn.y, z: S.respawn.z } : null; },
    setHearthLit: (id, lit = true) => { const S = AT.built.get(id); if (S) setLitLook(S, !!lit); return !!S; },
    landmarks: () => [...AT.lms.values()].map((L) => ({ id: L.p.id, sub: L.p.sub, shown: !!(L.group && L.group.parent), solid: L.solid ? L.solid.length : 0, parts: L.group ? L.group.children.length : 0 })),
    built: () => [...AT.built.values()].filter((S) => !S.none).map((S) => ({ id: S.p.id, kind: S.p.kind, pieces: S.insts.length, folk: S.folk.size, lit: S.lit })),
    perf: () => ({ ms: +AT.perfMs.toFixed(4), tickMs: +AT.tickMs.toFixed(3), tickMax: +AT.tickMax.toFixed(3), genMs: +AT.genMs.toFixed(1), mapMs: AT.mapMs ? +AT.mapMs.toFixed(1) : null,
      provinces: AT.A ? AT.A.provinces.length : 0, places: AT.A ? AT.A.places.length : 0, known: save.known.size, built: AT.built.size, landmarks: AT.lms.size, pending: AT.pending.length, dungeons: AT.dgReg.size, errors: AT.errors }),
    // debugging and the smoke run: stand `m` metres from a place (on the ground)
    goTo: (id, m = 0) => {
      const p = AT.A && AT.A.place(id);
      if (!p || !AT.pos) return false;
      const S = AT.built.get(id), c = S && !S.none && S.site ? S.site.dir : p.dir;   // a built settlement stands where chooseSpot put it
      const u = m ? siteDir({ dir: c, yaw: 0 }, 0, m, R) : c;
      const v = vAt(u, groundAt(u) + 1.8);
      AT.pos.set(v.x, v.y, v.z);
      return true;
    },
    // the eye-height point of a built settlement's notice board (null until it is built, within ~2 km); roads.js reads it
    boardAt: (id) => { const S = AT.built.get(id); const it = S && !S.none ? S.items.find((x) => x.kind === 'board') : null; return it ? { x: it.pos.x, y: it.pos.y, z: it.pos.z } : null; },
    _AT: AT,
    _openBoard: (id) => { const S = AT.built.get(id); return S && !S.none ? openBoard(S) : false; },
    _light: (id) => { const S = AT.built.get(id); return S && !S.none ? lightHearth(S) : false; },
    _closePanel: () => closePanel(false),
    resetPlanet: () => { save.known.clear(); save.entered.clear(); save.lit.clear(); save.dirty = true; save.save(); AT.fp = null; },
  };
  if (typeof window !== 'undefined') window.__atlas = AT.api;
  return AT.api;
}
