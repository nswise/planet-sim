// DUNGEONS (slice 2): the dungeons in the world. dungeonmath.js plans them (pure);
// this module carves them into the real voxel ground, furnishes them, fills them
// with the dead, the Heard and the Choir's things, and runs their doors, seals,
// traps, chests, boss and the first Keystone. DUNGEONS.md has the design;
// every line of text is in dungeons.text.js (English and French).
//
// What it does:
//   - once per planet (seeded by the fingerprint, saved) it places the first
//     Keystone 6-12 km from the Warden waystation towards the Far Side and three
//     barrows within 3 km (firsthour.js's site is the waystation);
//   - a dungeon is carved when you come within ~300 m: each room, door, stair
//     step and ramp step is one box op in the voxel edits (edits.js), with ids in
//     (0, 1) so they apply before every dig of yours. They are never saved (the
//     plan is the same each time); your own digs into a dungeon are, as usual;
//   - furnishing (Founder dark stone and rune light, or barrow timber), door
//     slabs, chests, keys, seals, braziers (point lights through lightpool.js) is
//     drawn by this module, merged per material; props you would bump into get an
//     invisible collider in worldObjects (ids 'dg:', never saved with your builds);
//   - shut doors are 1 m plugs of rock (add ops): a key or a Verse with the
//     seal's word (cant.castActive, chained) carves the plug away and the slab
//     sinks into the floor; the boss's door opens when the boss falls;
//   - creatures come into a room as you near it and go when you leave; the dead
//     stay dead (saved). The Keystone's boss is a Warden who joined the Heard: a
//     heard_cantor with more life whose Verses (factions.js: shove, kindle) come
//     faster after half health, and who calls the vault's dead;
//   - traps: pressure plates drop stones (physics bodies, bodiesview.js), Gloam
//     vents raise the Heard meter (heard.js), pits drop you onto stakes;
//   - at the bottom of the Keystone, E on the ward-lever relights it, E on its
//     heart takes the heart (a relic in the pack; the Heard meter jumps; the
//     factions notice); a lift takes you back up to a hatch by the entrance;
//   - a Founder spire with a faint light marks the Keystone from kilometres off;
//   - window.__dungeons: list(), get(id), onEvent(fn) (slice2common.md), plus
//     compassMarks(pos) for the compass (ui/hud.js, marked block).
//
// Hooks (main.js: one import and one install line, marked "DUNGEONS hook"):
// body.update (the frame runs right after it, like firsthour.js), survival.pickup
// (E), cant.castActive (seals), livingWorld.onCreatureKilled / onCreatureHurt,
// worldObjects remove / undo / clearAll / exportScene (the colliders). No new key.
//
// Music: inside, the cave shade already makes the music director choose its
// 'dungeon' bed (MUSIC.md: combat > Wink > dungeon), so the cue is not pinned
// (a pinned cue would silence the combat music in a boss fight); the boss's
// death plays the 'victory' sting.

import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { R } from './planet.js';
import { OP, SHAPE, MODE, WORKER_OPS } from './edits.js';
import { CH } from './mesher.js';
import { MineralId } from './minerals.js';
import { heardMeter } from './heard.js';
import { rollGear } from './lootmath.js';
import { itemKg } from './itemmath.js';
import { DENSITY } from './bodies.js';
import { LEXICON } from './cant.js';
import { loadSettings } from './ui/settings.js';
import * as DM from './dungeonmath.js';
import { text as textFor, dungeonName } from './dungeons.text.js';
// ACTS (slice 3): Keystones 2-5 (keystonemath.js: themes, the bosses' patterns, two-word seals); acts.js gives their sites
import * as KM from './keystonemath.js';
import { verseClass } from './factionmath.js';
import { makeItem } from './itemmath.js';
const isKS = (kind) => KM.isKeystoneKind(kind);
import medStoneC from '../../assets/textures/structures/medieval_stone_c.jpg';
import basaltC from '../../assets/textures/rocks/basalt_c.jpg';
import timberC from '../../assets/textures/structures/dark_timber_c.jpg';

const CARVE_M = 300;        // carve when this close to the dungeon's box (the brief: ~300 m)
const BUILD_M = 350;        // draw the furnishing
const UNBUILD_M = 520;      // and drop it again
const NEAR_ROOM_M = 45;     // a room's creatures come in this close (the walk's fine chunks reach ~56 m)
const GONE_M = 85;          // and go beyond this
const DISCOVER_M = 60;      // slice2common.md: 'discovered' within 60 m of the entrance
const SPAWN_DELAY_S = 3;    // after carving, before anything walks the new floors
const MAX_LIVE = 8;         // dungeon creatures awake at once (the boss and what it calls aside)
const HOSTILE_M = 9;        // dungeon creatures turn on you this close (Survival)
const HEART_KG = 3.2;       // the Keystone's heart (game figure: a fist of orichalcum-cored stone)
const HEART_HEARD = 120;    // what taking it adds to the Heard meter (to The Hum: heard.js stages)
const SPIRE_H = 52;         // m: the Founder spire over the Keystone (seen ~25 km off at 2 px; a 1.8 m eye sees the horizon at ~3.5 km)
const PLATE_FALL_S = 0.8;   // stones from a 2.5-3 m ceiling fall in ~0.8 s at 7.8 m/s2

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---------- materials (their own: the structures' weather shader would put snow on a crypt floor) ----------
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const tex = (url, rep) => { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4; return t; };
  const stone = tex(medStoneC, 1), basalt = tex(basaltC, 1), timber = tex(timberC, 1);
  MATS = {
    dark: new THREE.MeshStandardMaterial({ map: stone, color: 0x5d6068, roughness: 0.9, metalness: 0.06 }),
    obsidian: new THREE.MeshStandardMaterial({ map: basalt, color: 0x2a2d36, roughness: 0.45, metalness: 0.2 }),
    floor: new THREE.MeshStandardMaterial({ map: stone, color: 0x4a4c53, roughness: 0.94, metalness: 0.04 }),
    rune: new THREE.MeshStandardMaterial({ color: 0x62d6b4, emissive: 0x2ea888, emissiveIntensity: 1.6, roughness: 0.3 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc8892e, emissive: 0x8a3a0a, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.85 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.52, metalness: 0.78 }),
    timber: new THREE.MeshStandardMaterial({ map: timber, color: 0x8a735c, roughness: 0.88, metalness: 0.02 }),
    earthStone: new THREE.MeshStandardMaterial({ map: stone, color: 0x7d776c, roughness: 0.95, metalness: 0.02 }),
    coals: new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 2.4, roughness: 0.6 }),
    water: new THREE.MeshStandardMaterial({ color: 0x0b1418, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.78, depthWrite: false }),
    vent: new THREE.MeshStandardMaterial({ color: 0x8a5cff, emissive: 0x6a3cff, emissiveIntensity: 2.0, roughness: 0.4 }),
    heart: new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xff8a1a, emissiveIntensity: 2.6, roughness: 0.25 }),
    spireTip: new THREE.MeshBasicMaterial({ color: 0x7ee8c8 }),
    beam: new THREE.MeshBasicMaterial({ color: 0x7ee8c8, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  };
  return MATS;
}

// ---------- geometry helpers: boxes with UVs in metres (textures tile every 2 m) ----------
function boxGeo(x0, y0, z0, x1, y1, z1, tile = 2) {
  const g = new THREE.BoxGeometry(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0));
  const sx = (x1 - x0) / tile, sy = (y1 - y0) / tile, sz = (z1 - z0) / tile;
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const su = ax > 0.5 ? sz : sx, sv = ay > 0.5 ? sz : sy;
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
function cylGeo(rt, rb, h, seg, x, y, z) { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(x, y, z); return g; }

// A bin of geometries per material, merged into one mesh each.
class Bins {
  constructor() { this.b = new Map(); }
  add(mat, g) { if (!this.b.has(mat)) this.b.set(mat, []); this.b.get(mat).push(g); }
  box(mat, x0, y0, z0, x1, y1, z1, tile) { this.add(mat, boxGeo(x0, y0, z0, x1, y1, z1, tile)); }
  into(group, shadow = false) {
    const M = mats();
    for (const [k, list] of this.b) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, M[k]);
      m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
      group.add(m);
    }
    this.b.clear();
  }
}

export function installDungeons(d) {
  const { $, terrain, scene, survival, body, cant, dig, firstHour, worldObjects: wo, props, soundscape } = d;
  const lw = d.livingWorld;
  if (!terrain || !scene) return null;
  const storage = d.storage !== undefined ? d.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const save = new DM.DungeonSave(storage);
  const D = {
    save, fp: null, gen: -1, sites: null, list: [], byId: new Map(), listeners: [], perfMs: 0, errors: 0, lastError: null,
    inside: null, target: null, pos: null, teleport: null, plates: [], marks: [], lang: 'en',
    extra: new Map(),   // ATLAS hook: dungeons registered by atlas.js (id -> site), prepared while near
    story: null,   // ACTS: { fp, sites } the story's Keystones (acts.js, addSites)
  };
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const say = (m) => { if (!m) return; if (body && body.toast) body.toast(m); else if (dig && dig.toast) dig.toast(m); };
  const T = () => textFor(D.lang);
  const note = (title, txt) => { if (firstHour && firstHour.showNote) firstHour.showNote(title, txt); else say(txt); };
  const lwNow = () => (lw && lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0);
  function emit(ev) {
    for (const fn of D.listeners) { try { fn(ev); } catch (e) { D.errors++; D.lastError = e; } }
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function' && window.dispatchEvent) {
      try { window.dispatchEvent(new CustomEvent('talveno:dungeon', { detail: ev })); } catch { /* no window */ }
    }
  }
  function readLang() { try { const s = loadSettings(storage); D.lang = s && s.lang === 'fr' ? 'fr' : 'en'; } catch { D.lang = 'en'; } }
  readLang();
  if (typeof addEventListener === 'function') addEventListener('talveno:settings', (e) => { const l = e && e.detail && e.detail.lang; D.lang = l === 'fr' ? 'fr' : 'en'; renameAll(); });

  // ---------- the colliders in worldObjects are not the player's builds ----------
  const isDg = (id) => typeof id === 'string' && id.startsWith('dg:');
  let allowRemove = false;
  if (wo && !wo.__dungeons) {
    wo.__dungeons = true;
    const removeS = wo.remove.bind(wo), clearS = wo.clearAll.bind(wo), exportS = wo.exportScene.bind(wo), undoS = wo.undo.bind(wo);
    wo.remove = (id) => (isDg(id) && !allowRemove ? false : removeS(id));
    wo.undo = () => {
      const items = wo.items;
      if (items.length && isDg(items[items.length - 1].id)) {
        const a = items.filter((it) => it.authored), b = items.filter((it) => !it.authored);
        items.length = 0; items.push(...a, ...b);
      }
      if (!items.some((it) => !it.authored)) return false;
      return undoS();
    };
    wo.clearAll = (persist = true) => { const r = clearS(persist); for (const S of D.list) S.cols = []; return r; };
    wo.exportScene = () => { const o = exportS(); if (o && Array.isArray(o.objects)) o.objects = o.objects.filter((r) => !isDg(r.id)); return o; };
  }
  const colPrefab = (hx, hy, hz) => {
    const id = `dg_col_${hx.toFixed(2)}_${hy.toFixed(2)}_${hz.toFixed(2)}`;
    if (wo && wo.registerPrefab && !(wo.__dgCols || (wo.__dgCols = new Set())).has(id)) {
      wo.__dgCols.add(id);
      wo.registerPrefab({ id, name: 'Dungeon stone', category: 'Authored', clearRadius: 0, build: () => new THREE.Group(), colliders: [{ type: 'box', min: [-hx, 0, -hz], max: [hx, 2 * hy, hz], walkable: true }], snapPoints: [] });
    }
    return id;
  };
  // yaw pi: worldObjects' right/fwd are then this module's +x (E = U x N) and +z (N)
  function addCollider(S, key, lx, ly, lz, hx, hy, hz) {
    if (!wo || !wo.place) return;
    const p = S.w(lx, ly, lz);
    const inst = wo.place(colPrefab(hx, hy, hz), new THREE.Vector3(p[0], p[1], p[2]), Math.PI, { save: false, id: `dg:${S.id}:${key}` });
    if (inst) { inst.authored = true; S.cols.push(inst.id); }
  }
  function dropColliders(S) {
    if (!wo) return;
    allowRemove = true;
    try { for (const id of S.cols) { const idx = wo.items.findIndex((x) => x.id === id); if (idx >= 0) { const [it] = wo.items.splice(idx, 1); if (wo.root) wo.root.remove(it.mesh); } } } finally { allowRemove = false; }
    S.cols = [];
  }

  // ---------- the planet ----------
  function loadPlanet(fp) {
    if (save.dirty) save.save();
    for (const S of D.list) { unbuild(S); despawnAll(S, true); if (S.spire) { scene.remove(S.spire); S.spire = null; } }
    D.fp = fp; D.gen = terrain.gen; D.list = []; D.byId.clear(); D.inside = null; D.target = null; spireTold = false;
    if (D.extra) D.extra.clear();   // ATLAS hook: another planet, other dungeons (atlas.js registers them again)
    save.loadForPlanet(fp);
    D.sites = save.sites;
    if (D.sites) prepareAll();
  }
  const heightAt = (u) => (terrain.shape && terrain.shape.height ? terrain.shape.height(u[0], u[1], u[2], 2 * (terrain.finest || 0.5)) : terrain.groundHeight(u[0], u[1], u[2]));
  const waterAt = (u) => { const o = [0, 0]; if (terrain.shape && terrain.shape.heightWater) terrain.shape.heightWater(u[0], u[1], u[2], 2 * (terrain.finest || 0.5), o); else terrain.groundWater(u[0], u[1], u[2], o); return o; };
  function tryPlace() {
    const info = firstHour && firstHour.siteInfo ? firstHour.siteInfo() : null;
    if (!info || !Array.isArray(info.dir)) return false;
    const sites = DM.placeSites({ ws: info.dir, seed: DM.hashStr(`${D.fp}|dungeons`), sample: waterAt, R });
    save.sites = sites; save.dirty = true; save.save();
    D.sites = sites;
    prepareAll();
    return true;
  }
  function prepareAll() {
    D.list = [];
    D.sites.forEach((s, i) => { try { D.list.push(prepare(s, i)); } catch (e) { D.errors++; D.lastError = e; } });
    for (const s of D.extra.values()) { try { D.list.push(prepare(s, s.dIdx)); } catch (e) { D.errors++; D.lastError = e; } }   // ATLAS hook: the atlas's dungeons near you
    addExtra();   // ACTS: the story's Keystones
    for (const S of D.list) D.byId.set(S.id, S);
  }
  // everything about a dungeon that needs no carving: layout, frame, depth, the way in
  function prepare(site, idx) {
    const L = DM.generateLayout(site.kind, site.seed);
    if (site.tier) { L.tier = site.tier; L.region = site.region; }   // ATLAS hook (see atlas.js): creatures by the province's danger and region
    const f = DM.frameOf(site.dir);
    const h0 = heightAt(site.dir);
    const o = [site.dir[0] * (R + h0), site.dir[1] * (R + h0), site.dir[2] * (R + h0)];
    const ground = (x, z) => heightAt(DM.offsetDir(site.dir, x, z, R)) - h0;
    const y0 = DM.chooseY0(L, ground);
    const traps = DM.rollTraps(L), spawns = DM.rollSpawns(L), chests = DM.rollChests(L);
    const ramp = DM.rampBoxes(L, y0, ground);
    const S = {
      id: site.id, kind: site.kind, idx, site, L, f, o, h0, y0, ground, traps, spawns, chests, ramp,
      w: (x, y, z) => DM.toWorld(o, f, x, y, z),
      carved: false, carveT: 0, group: null, cols: [], doors: new Map(), items: [], agents: new Map(), late: 0, spire: null,
      lift: null, bossAgent: null, summons: [], mech: null, pitCovers: new Map(),
    };
    S.boxesOf = (opened) => DM.carveBoxes(L, y0, ground, opened, traps);
    S.bounds = DM.boundsOf(S.boxesOf(new Set()));
    S.name = nameOf(S);
    S.entrance = S.w(ramp.mouth[0], ramp.mouth[1], ramp.mouth[2]);
    S.depth = Math.max(0, ramp.mouth[1] - S.bounds.y0);
    if (L.exits.some((x) => x.kind === 'lift')) {
      const kr = L.rooms[L.exits.find((x) => x.kind === 'lift').room];
      const ls = DM.liftSpot(L, kr, y0);
      S.lift = { room: kr.idx, x: ls.x, z: ls.z, floor: ls.floor, top: ground(ls.x, ls.z) };
    }
    if (isKS(S.kind)) makeSpire(S);   // ACTS: every Keystone kind
    return S;
  }
  function nameOf(S) {
    if (S.site.names) return S.site.names[D.lang] || S.site.names.en;   // ATLAS hook: the atlas names its dungeons
    const t = T();
    return dungeonName(t, S.site, DM.barrowNameParts(S.site.seed, t.names.barrowFirst.length, t.names.barrowPlace.length));
  }
  function renameAll() { for (const S of D.list) S.name = nameOf(S); }
  // ACTS: the story's Keystones (sites from acts.js: { id, kind, dir, seed, dist, idx }); idx is their op-id slot
  function addExtra() {
    if (!D.story || D.story.fp !== D.fp) return 0;
    let n = 0;
    for (const s of D.story.sites) {
      if (D.list.some((S) => S.id === s.id)) continue;
      try { const S = prepare(s, s.idx); D.list.push(S); D.byId.set(S.id, S); n++; } catch (e) { D.errors++; D.lastError = e; }
    }
    return n;
  }
  const actsText = () => T().acts || textFor('en').acts;
  const lanternLit = () => { try { const m = globalThis.__moon; return !!(m && m.lighting && m.lighting().lanternOn); } catch (e) { return false; } };   // ACTS: main.js's lantern (L)
  const ksTitle = (S) => { const a = T().acts; return (a && a.title[S.id]) || T().note.keystoneTitle; };

  // ---------- carving (voxel edits) ----------
  const opened = (S) => new Set(save.get(S.id).opened);
  function opOf(S, k, b) {
    const rec = new Float64Array(OP);
    const c = S.w(b.c[0], b.c[1], b.c[2]);
    rec[0] = DM.opId(S.idx, k); rec[1] = Date.now();
    rec[2] = SHAPE.BOX; rec[3] = b.mode === 'add' ? MODE.ADD : MODE.SUBTRACT;
    rec[4] = c[0]; rec[5] = c[1]; rec[6] = c[2];
    rec[7] = b.h[0]; rec[8] = b.h[1]; rec[9] = b.h[2];
    rec[10] = b.mode === 'add' ? (S.L.style === 'founder' ? MineralId.OBSIDIAN : MineralId.SLATE) : 0; rec[11] = 0;
    return rec;
  }
  function worldBox(S, b) {   // the world box holding local box b (corners)
    const out = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
    for (let k = 0; k < 8; k++) {
      const p = S.w(k & 1 ? b.x1 : b.x0, k & 2 ? b.y1 : b.y0, k & 4 ? b.z1 : b.z0);
      out.x0 = Math.min(out.x0, p[0]); out.x1 = Math.max(out.x1, p[0]); out.y0 = Math.min(out.y0, p[1]); out.y1 = Math.max(out.y1, p[1]); out.z0 = Math.min(out.z0, p[2]); out.z1 = Math.max(out.z1, p[2]);
    }
    return out;
  }
  // mark the chunks that the new ops touch for an immediate rebuild (as lod.js modifyTerrain does)
  function remeshIn(wb, maxVoxel) {
    if (!terrain.nodes) return 0;
    let n = 0;
    for (const nd of terrain.nodes.values()) {
      const v = nd.size / CH;
      if (v > maxVoxel) continue;
      const m = 10 * v;
      if (nd.ox > wb.x1 + m || nd.ox + nd.size < wb.x0 - m || nd.oy > wb.y1 + m || nd.oy + nd.size < wb.y0 - m || nd.oz > wb.z1 + m || nd.oz + nd.size < wb.z0 - m) continue;
      nd.urgent = true; nd.remesh = true; nd.empty = false; n++;
    }
    terrain.changed = true;
    return n;
  }
  function carve(S) {
    const c0 = Date.now();
    const boxes = S.boxesOf(opened(S));
    let maxSize = 0;
    boxes.forEach((b, k) => {
      const rec = opOf(S, k, b);
      maxSize = Math.max(maxSize, Math.min(b.h[0], b.h[1], b.h[2]));
      if (terrain.edits) terrain.edits.push(rec);
      WORKER_OPS.push(rec);
    });
    if (terrain.workers && terrain.workers.length && terrain.edits) {
      const all = terrain.edits.ops.slice();
      for (const w of terrain.workers) w.postMessage({ type: 'edits', gen: terrain.gen, ops: all });
    }
    S.remeshed = remeshIn(worldBox(S, S.bounds), 2 * maxSize + 0.01);
    S.carved = true; S.carveT = now(); S.ops = boxes.length;
    S.carveMs = Date.now() - c0;
  }
  // one more op later (a door opened): after every op of this dungeon, before the player's digs
  function pushLate(S, b) {
    const rec = opOf(S, DM.OP_ID_LATE + (S.late++), b);
    if (terrain.edits) terrain.edits.push(rec);
    WORKER_OPS.push(rec);
    if (terrain.workers) for (const w of terrain.workers) w.postMessage({ type: 'edit', gen: terrain.gen, op: rec });
    remeshIn(worldBox(S, { x0: b.c[0] - b.h[0], x1: b.c[0] + b.h[0], y0: b.c[1] - b.h[1], y1: b.c[1] + b.h[1], z0: b.c[2] - b.h[2], z1: b.c[2] + b.h[2] }), 2.01);
  }

  // ---------- the furnishing ----------
  function openingsOf(S, r) {   // doorways on each wall of room r: { side: 'x0'|'x1'|'z0'|'z1', lat }
    const out = [];
    const b = DM.roomBox(S.L, r, S.y0);
    for (const e of S.L.edges) {
      if (e.a !== r.idx && e.b !== r.idx) continue;
      const mine = e.a === r.idx ? e.ca : e.cb, other = e.a === r.idx ? e.cb : e.ca;
      if (r.tpl === 'stair' && mine[2] !== r.level) continue;
      const di = other[0] - mine[0], dj = other[1] - mine[1];
      const dbx = DM.doorBox(S.L, e, S.y0);
      out.push({ side: di > 0 ? 'x1' : di < 0 ? 'x0' : dj > 0 ? 'z1' : 'z0', lat: dbx.lat, e, b });
    }
    return out;
  }
  function wallSegments(lo, hi, cuts, half) {   // [lo, hi] less the doorways
    const segs = [];
    let a = lo;
    for (const c of cuts.slice().sort((p, q) => p - q)) { if (c - half > a) segs.push([a, c - half]); a = Math.max(a, c + half); }
    if (hi > a) segs.push([a, hi]);
    return segs;
  }
  // A spot by a wall of room r clear of its doorways: { x, z, side } (local). inset: from the wall.
  function wallSpot(S, r, b, ops, inset = 0.45, other = false) {
    const st = DM.STYLE[S.L.style], clear = st.doorW / 2 + 0.7;
    const sides = other ? ['x1', 'z0', 'x0', 'z1'] : ['z1', 'x0', 'z0', 'x1'];
    for (const side of sides) {
      const alongX = side[0] === 'z', lo = (alongX ? b.x0 : b.z0) + 0.8, hi = (alongX ? b.x1 : b.z1) - 0.8;
      for (const lat of other ? [lo, hi] : [hi, lo]) {
        if (ops.some((o) => o.side === side && Math.abs(o.lat - lat) < clear)) continue;
        const w = b[side] + (side[1] === '0' ? 1 : -1) * inset;
        return alongX ? { x: lat, z: w, side } : { x: w, z: lat, side };
      }
    }
    return { x: (b.x0 + b.x1) / 2 + 0.6, z: (b.z0 + b.z1) / 2 + 0.6, side: 'z1' };
  }
  function build(S) {
    const b0 = Date.now();
    const M = mats(), L = S.L, st = DM.STYLE[L.style], founder = L.style === 'founder';
    const bare = !!(DM.KINDS[S.kind] && DM.KINDS[S.kind].bare);   // ATLAS hook: natural caves (lava tubes, rifts, ringfall pits) stay bare rock
    const g = new THREE.Group(); g.name = `dungeon-${S.id}`;
    g.matrixAutoUpdate = true;
    const bins = new Bins();
    const items = [];
    const sv = save.get(S.id);
    const lights = [];
    const light = (x, y, z, col, I, dist) => lights.push([x, y, z, col, I, dist]);
    const brazier = (x, fy, z, key, gold = false) => {
      bins.add('iron', cylGeo(0.06, 0.08, 0.9, 6, x, fy + 0.45, z));
      bins.add('iron', cylGeo(0.36, 0.18, 0.22, 10, x, fy + 1.0, z));
      bins.add('coals', cylGeo(0.3, 0.3, 0.06, 10, x, fy + 1.1, z));
      light(x, fy + 1.45, z, gold ? 0xffc46a : 0xff9b48, founder ? 7 : 4, founder ? 16 : 10);
      addCollider(S, `br:${key}`, x, fy, z, 0.36, 0.6, 0.36);
    };
    for (const r of L.rooms) {
      const t = DM.TEMPLATES[r.tpl], b = DM.roomBox(L, r, S.y0), fy = b.y0;
      const ops = openingsOf(S, r);
      const pit = S.traps.find((x) => x.room === r.idx && x.kind === 'pit');
      if (r.tpl === 'stair') {
        // landings and steps (the steps lie over the voxel staircase)
        const oc = r.outCell, lfy = DM.floorY(S.y0, oc[2]), hw = t.w / 2;
        bins.box('floor', b.x0, fy - 0.1, b.z0, b.x1, fy + 0.02, b.z1);
        bins.box('floor', oc[0] * DM.CELL - hw, lfy - 0.1, oc[1] * DM.CELL - hw, oc[0] * DM.CELL + hw, lfy + 0.02, oc[1] * DM.CELL + hw);
        const n = Math.ceil(DM.LEVEL / 0.38 - 1e-9), s0 = t.w / 2, s1 = DM.CELL - t.w / 2, run = (s1 - s0) / n, rise = DM.LEVEL / n;
        const [di, dj] = r.dir, ox = r.inCell[0] * DM.CELL, oz = r.inCell[1] * DM.CELL;
        for (let k = 0; k < n; k++) {
          const top = fy - (k + 1) * rise + 0.02, a = s0 + k * run, c = s0 + (k + 1) * run;
          if (di) bins.box(founder ? 'dark' : 'earthStone', Math.min(ox + di * a, ox + di * c), top - 0.45, oz - 1.45, Math.max(ox + di * a, ox + di * c), top, oz + 1.45);
          else bins.box(founder ? 'dark' : 'earthStone', ox - 1.45, top - 0.45, Math.min(oz + dj * a, oz + dj * c), ox + 1.45, top, Math.max(oz + dj * a, oz + dj * c));
        }
        continue;
      }
      // floor and ceiling
      if (!pit) {
        if (t.basin) {
          const i = t.basin.inset;
          bins.box('floor', b.x0, fy - 0.1, b.z0, b.x1, fy + 0.02, b.z0 + i); bins.box('floor', b.x0, fy - 0.1, b.z1 - i, b.x1, fy + 0.02, b.z1);
          bins.box('floor', b.x0, fy - 0.1, b.z0 + i, b.x0 + i, fy + 0.02, b.z1 - i); bins.box('floor', b.x1 - i, fy - 0.1, b.z0 + i, b.x1, fy + 0.02, b.z1 - i);
          bins.box('floor', b.x0 + i, fy - t.basin.depth - 0.1, b.z0 + i, b.x1 - i, fy - t.basin.depth + 0.02, b.z1 - i);
          bins.box('water', b.x0 + i, fy - 0.17, b.z0 + i, b.x1 - i, fy - 0.15, b.z1 - i);
        } else bins.box(founder ? 'floor' : 'earthStone', b.x0, fy - 0.1, b.z0, b.x1, fy + 0.02, b.z1);
      }
      if (founder) bins.box('dark', b.x0, b.y1 - 0.02, b.z0, b.x1, b.y1 + 0.1, b.z1);
      // walls: Founder dark stone with a rune band; barrows keep their earth, held by timber
      const half = st.doorW / 2 + 0.05;
      for (const side of ['x0', 'x1', 'z0', 'z1']) {
        const cuts = ops.filter((o) => o.side === side).map((o) => o.lat);
        const alongX = side[0] === 'z';
        const lo = alongX ? b.x0 : b.z0, hi = alongX ? b.x1 : b.z1, wpos = b[side], inward = side[1] === '0' ? 1 : -1;
        const p0 = wpos - inward * 0.06, p1 = wpos + inward * 0.06;
        const slab = (a, c, y0b, y1b, mat) => (alongX ? bins.box(mat, a, y0b, Math.min(p0, p1), c, y1b, Math.max(p0, p1)) : bins.box(mat, Math.min(p0, p1), y0b, a, Math.max(p0, p1), y1b, c));
        if (founder) {
          for (const [a, c] of wallSegments(lo, hi, cuts, half)) {
            slab(a, c, fy, b.y1, 'dark');
            const q0 = wpos + inward * 0.06, q1 = wpos + inward * 0.09;   // the rune band, a little proud of the wall
            if (alongX) bins.box('rune', a, fy + 2.55, Math.min(q0, q1), c, fy + 2.62, Math.max(q0, q1));
            else bins.box('rune', Math.min(q0, q1), fy + 2.55, a, Math.max(q0, q1), fy + 2.62, c);
          }
          for (const c of cuts) {
            slab(c - half, c + half, fy + st.doorH, b.y1, 'dark');
            // the doorway's frame: two jambs and a lintel of obsidian, a rune stone at its crown
            const j0 = wpos + inward * 0.06, j1 = wpos + inward * 0.3;
            for (const s of [-1, 1]) {
              if (alongX) bins.box('obsidian', c + s * half - 0.2, fy, Math.min(j0, j1), c + s * half + 0.2, fy + st.doorH, Math.max(j0, j1));
              else bins.box('obsidian', Math.min(j0, j1), fy, c + s * half - 0.2, Math.max(j0, j1), fy + st.doorH, c + s * half + 0.2);
            }
            if (alongX) { bins.box('obsidian', c - half - 0.2, fy + st.doorH, Math.min(j0, j1), c + half + 0.2, fy + st.doorH + 0.35, Math.max(j0, j1)); bins.box('rune', c - 0.18, fy + st.doorH + 0.05, Math.min(j1, j1 + inward * 0.03), c + 0.18, fy + st.doorH + 0.3, Math.max(j1, j1 + inward * 0.03)); }
            else { bins.box('obsidian', Math.min(j0, j1), fy + st.doorH, c - half - 0.2, Math.max(j0, j1), fy + st.doorH + 0.35, c + half + 0.2); bins.box('rune', Math.min(j1, j1 + inward * 0.03), fy + st.doorH + 0.05, c - 0.18, Math.max(j1, j1 + inward * 0.03), fy + st.doorH + 0.3, c + 0.18); }
          }
        } else {
          for (const c of bare ? [] : cuts) {   // timber door frames (ATLAS hook: none in bare caves)
            const j0 = wpos + inward * 0.02, j1 = wpos + inward * 0.26;
            for (const s of [-1, 1]) {
              if (alongX) bins.box('timber', c + s * half - 0.13, fy, Math.min(j0, j1), c + s * half + 0.13, fy + st.doorH, Math.max(j0, j1));
              else bins.box('timber', Math.min(j0, j1), fy, c + s * half - 0.13, Math.max(j0, j1), fy + st.doorH, c + s * half + 0.13);
            }
            if (alongX) bins.box('timber', c - half - 0.15, fy + st.doorH, Math.min(j0, j1), c + half + 0.15, fy + st.doorH + 0.22, Math.max(j0, j1));
            else bins.box('timber', Math.min(j0, j1), fy + st.doorH, c - half - 0.15, Math.max(j0, j1), fy + st.doorH + 0.22, c + half + 0.15);
          }
        }
      }
      if (!founder && !bare) {   // corner posts and ceiling beams (ATLAS hook: not in bare caves)
        for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
          const sx = x === b.x0 ? 1 : -1, sz = z === b.z0 ? 1 : -1;
          bins.box('timber', Math.min(x, x + sx * 0.25), fy, Math.min(z, z + sz * 0.25), Math.max(x, x + sx * 0.25), b.y1, Math.max(z, z + sz * 0.25));
        }
        for (let x = b.x0 + 1.2; x < b.x1 - 0.6; x += 1.6) bins.box('timber', x - 0.11, b.y1 - 0.24, b.z0, x + 0.11, b.y1 + 0.05, b.z1);
      }
      // pillars over the stone left standing
      for (const [px, pz] of bare ? [] : t.pillars || []) {   // ATLAS hook: bare caves keep their rock pillars as they are
        const q = t.pr + 0.05, cx = r.x + px, cz = r.z + pz;
        bins.box('dark', cx - q, fy, cz - q, cx + q, b.y1, cz + q);
        bins.box('obsidian', cx - q - 0.12, fy, cz - q - 0.12, cx + q + 0.12, fy + 0.4, cz + q + 0.12);
        bins.box('obsidian', cx - q - 0.12, b.y1 - 0.4, cz - q - 0.12, cx + q + 0.12, b.y1, cz + q + 0.12);
        bins.box('rune', cx - q - 0.02, fy + 2.0, cz - q - 0.02, cx + q + 0.02, fy + 2.08, cz + q + 0.02);
      }
      // lights
      const hx = t.w / 2 - 0.8, hz = t.d / 2 - 0.8;
      if (!t.spine && founder) {
        const corners = t.role === 'boss' || r.tpl === 'keystone' ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, 1]];
        corners.forEach(([sx, sz], n) => brazier(r.x + sx * hx, fy, r.z + sz * hz, `${r.idx}:${n}`, r.tpl === 'keystone'));
      } else if (founder && r.tpl === 'crossing') {
        light(r.x, fy + 3.2, r.z, 0x62d6b4, 3, 10);
        bins.box('rune', r.x - 0.3, b.y1 - 0.06, r.z - 0.3, r.x + 0.3, b.y1 - 0.02, r.z + 0.3);
      } else if (!founder && (t.role === 'entry' || t.role === 'boss')) {
        // a tallow lamp in a niche: the barrow is dark and wants your lantern
        bins.add('coals', cylGeo(0.05, 0.05, 0.08, 6, r.x + hx, fy + 1.4, r.z + hz));
        light(r.x + hx, fy + 1.5, r.z + hz, 0xffa04a, 2.2, 7);
      }
      // crypts: sarcophagi along the long walls, clear of the doors
      if (r.tpl === 'crypt' || r.tpl === 'barrow_crypt' || r.tpl === 'barrow_lord') {
        const n = r.tpl === 'barrow_crypt' ? 1 : 2;
        for (let k = 0; k < n; k++) {
          for (const side of ['x0', 'x1']) {
            const zc = r.z + (n === 1 ? 0 : (k === 0 ? -1 : 1) * t.d / 4);
            if (ops.some((o) => o.side === side && Math.abs(o.lat - zc) < 2.2)) continue;
            const x0 = side === 'x0' ? b.x0 + 0.25 : b.x1 - 1.25, x1 = x0 + 1.0;
            bins.box(founder ? 'dark' : 'earthStone', x0, fy, zc - 1.1, x1, fy + 0.85, zc + 1.1);
            bins.box(founder ? 'obsidian' : 'earthStone', x0 - 0.05, fy + 0.85, zc - 1.15, x1 + 0.05, fy + 0.97, zc + 1.15);
            addCollider(S, `sar:${r.idx}:${k}:${side}`, (x0 + x1) / 2, fy, zc, 0.55, 0.49, 1.15);
          }
        }
      }
      // the key on its pedestal (a corner; in a passage it lies on a stone by the wall)
      if (r.key && !sv.keys.includes(r.key)) {
        const ws = wallSpot(S, r, b, ops, 0.45);
        const px = ws.x, pz = ws.z, ped = t.spine ? 0.35 : 0.95;
        bins.box(founder ? 'obsidian' : 'earthStone', px - 0.25, fy, pz - 0.25, px + 0.25, fy + ped, pz + 0.25);
        if (!t.spine) addCollider(S, `ped:${r.idx}`, px, fy, pz, 0.25, ped / 2, 0.25);
        const key = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 12), M.iron); ring.position.set(-0.1, 0, 0); key.add(ring);
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.02), M.iron); shaft.position.set(0.04, 0, 0); key.add(shaft);
        const bit = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.02), M.iron); bit.position.set(0.12, -0.03, 0); key.add(bit);
        key.position.set(px, fy + ped + 0.05, pz); key.rotation.x = -Math.PI / 2;
        g.add(key);
        items.push({ kind: 'key', key: r.key, mesh: key, lp: [px, fy + ped + 0.05, pz], reach: 2.4 });
      }
      // the inscription: a plaque on a wall, near a corner (clear of any door)
      if (r.inscription) {
        const ws = wallSpot(S, r, b, ops, 0.1, !!r.key);
        const sx = ws.side[0] === 'x' ? 0.06 : 0.55, sz = ws.side[0] === 'z' ? 0.06 : 0.55;
        const ix = ws.side[0] === 'x' ? (ws.side[1] === '0' ? 1 : -1) * 0.08 : 0, iz = ws.side[0] === 'z' ? (ws.side[1] === '0' ? 1 : -1) * 0.08 : 0;
        bins.box('obsidian', ws.x - sx, fy + 1.1, ws.z - sz, ws.x + sx, fy + 2.1, ws.z + sz);
        bins.box('rune', ws.x + ix - (sx > 0.1 ? 0.4 : 0.02), fy + 1.3, ws.z + iz - (sz > 0.1 ? 0.4 : 0.02), ws.x + ix + (sx > 0.1 ? 0.4 : 0.02), fy + 1.9, ws.z + iz + (sz > 0.1 ? 0.4 : 0.02));
        items.push({ kind: 'inscription', word: r.inscription, lp: [ws.x + ix * 4, fy + 1.6, ws.z + iz * 4], reach: 2.6 });
      }
      // the Keystone itself
      if (r.tpl === 'keystone') buildMechanism(S, g, bins, items, r, b);
      if (KM.KEYSTONE_TEMPLATES[r.tpl]) themeDress(r, t, b, fy, ops, bins, light);   // ACTS: each Voice's rooms dressed
    }
    // the doorways themselves: lined in Founder vaults
    for (const e of L.edges) {
      const db = DM.doorBox(L, e, S.y0);
      if (founder) {
        if (db.axis === 'x') { bins.box('dark', db.x0, db.y0 - 0.1, db.z0, db.x1, db.y0 + 0.02, db.z1); bins.box('dark', db.x0, db.y1 - 0.02, db.z0, db.x1, db.y1 + 0.1, db.z1); bins.box('dark', db.x0, db.y0, db.z0 - 0.1, db.x1, db.y1, db.z0 + 0.04); bins.box('dark', db.x0, db.y0, db.z1 - 0.04, db.x1, db.y1, db.z1 + 0.1); }
        else { bins.box('dark', db.x0, db.y0 - 0.1, db.z0, db.x1, db.y0 + 0.02, db.z1); bins.box('dark', db.x0, db.y1 - 0.02, db.z0, db.x1, db.y1 + 0.1, db.z1); bins.box('dark', db.x0 - 0.1, db.y0, db.z0, db.x0 + 0.04, db.y1, db.z1); bins.box('dark', db.x1 - 0.04, db.y0, db.z0, db.x1 + 0.1, db.y1, db.z1); }
      }
      if (e.type === 'open') continue;
      // the slab of a shut door (it sinks into the floor when it opens)
      const pb = DM.plugBox(L, e, S.y0);
      const slab = new THREE.Group();
      const w2 = st.doorW / 2 + 0.25, h2 = st.doorH + 0.25;
      const slabMat = e.type === 'seal' || e.type === 'boss' ? M.obsidian : founder ? M.dark : M.timber;
      const sm = new THREE.Mesh(db.axis === 'x' ? new THREE.BoxGeometry(1.04, h2, 2 * w2) : new THREE.BoxGeometry(2 * w2, h2, 1.04), slabMat);
      sm.position.y = h2 / 2;
      slab.add(sm);
      for (const s of [-1, 1]) {   // its faces: a seal disc, a keyhole plate, the boss's gold
        const face = e.type === 'seal' ? new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20), M.gold) : e.type === 'boss' ? new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.04), M.gold) : new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.03), M.iron);
        if (e.type === 'seal') face.rotation.x = Math.PI / 2;
        const off = s * 0.535;
        if (db.axis === 'x') { face.position.set(off, 1.55, 0); face.rotation.y = Math.PI / 2; if (e.type === 'seal') { face.rotation.set(0, 0, Math.PI / 2); } }
        else face.position.set(0, 1.55, off);
        slab.add(face);
      }
      slab.position.set(pb.c[0], db.y, pb.c[2]);
      g.add(slab);
      const open = sv.opened.includes(e.idx);
      slab.visible = !open;
      S.doors.set(e.idx, { slab, sink: 0, open, e, h: h2 });
      items.push({ kind: e.type === 'seal' ? 'seal' : e.type === 'boss' ? 'bossdoor' : 'door', edge: e.idx, lp: [pb.c[0], db.y + 1.5, pb.c[2]], reach: 2.6, off: open });
    }
    // pit covers: a false floor over the stakes
    for (const tr of S.traps) {
      const r = L.rooms[tr.room], fy = DM.floorY(S.y0, r.level), cx = r.x + tr.x, cz = r.z + tr.z;
      if (tr.kind === 'pit') {
        bins.box(founder ? 'floor' : 'earthStone', cx - 1.5, fy - 0.1, cz - 1.5, cx - 1.0, fy + 0.02, cz + 1.5);
        bins.box(founder ? 'floor' : 'earthStone', cx + 1.0, fy - 0.1, cz - 1.5, cx + 1.5, fy + 0.02, cz + 1.5);
        for (let k = 0; k < 5; k++) for (let q = 0; q < 5; q++) bins.add('iron', cylGeo(0.005, 0.04, 0.5, 5, cx - 0.8 + 0.4 * k, fy - DM.PIT_DEPTH + 0.25, cz - 0.8 + 0.4 * q));
        if (!sv.sprung.includes(tr.id)) {
          const cover = new THREE.Mesh(boxGeo(-1, -0.05, -1, 1, 0.02, 1), founder ? M.floor : M.earthStone);
          cover.position.set(cx, fy, cz); g.add(cover);
          S.pitCovers.set(tr.id, cover);
        }
      } else if (tr.kind === 'plate') {
        bins.box(founder ? 'dark' : 'earthStone', cx - 0.32, fy, cz - 0.32, cx + 0.32, fy + 0.045, cz + 0.32);
      } else if (tr.kind === 'vent') {
        bins.box('vent', cx - 0.7, fy, cz - 0.06, cx + 0.7, fy + 0.025, cz + 0.06);
        bins.box('vent', cx - 0.06, fy, cz - 0.45, cx + 0.06, fy + 0.025, cz + 0.45);
        light(cx, fy + 0.6, cz, 0x8a5cff, 1.6, 6);
      }
    }
    // chests
    for (const c of S.chests) {
      const r = L.rooms[c.room], fy = DM.floorY(S.y0, r.level);
      let cx = r.x + c.x, cz = r.z + c.z;
      // not in front of a doorway on its own wall
      const t = DM.TEMPLATES[r.tpl];
      const side = Math.abs(c.yaw - Math.PI) < 0.1 ? 'z1' : Math.abs(c.yaw + Math.PI / 2) < 0.1 ? 'x1' : Math.abs(c.yaw) < 0.1 ? 'z0' : 'x0';
      for (const o of openingsOf(S, r)) {
        if (o.side !== side) continue;
        const clear = st.doorW / 2 + 0.8;
        if (side[0] === 'z' && Math.abs(cx - o.lat) < clear) cx = o.lat + (cx >= o.lat ? 1 : -1) * (clear + 0.1);
        if (side[0] === 'x' && Math.abs(cz - o.lat) < clear) cz = o.lat + (cz >= o.lat ? 1 : -1) * (clear + 0.1);
      }
      cx = clamp(cx, r.x - t.w / 2 + 0.6, r.x + t.w / 2 - 0.6); cz = clamp(cz, r.z - t.d / 2 + 0.6, r.z + t.d / 2 - 0.6);
      const chest = new THREE.Group();
      const bodyMat = c.tier === 'folk' ? M.timber : c.tier === 'reliquary' ? M.obsidian : M.dark;
      const base = new THREE.Mesh(boxGeo(-0.45, 0, -0.3, 0.45, 0.5, 0.3, 1), bodyMat); chest.add(base);
      const band = new THREE.Mesh(boxGeo(-0.47, 0.18, -0.32, 0.47, 0.24, 0.32, 1), c.tier === 'reliquary' ? M.gold : M.iron); chest.add(band);
      const lid = new THREE.Group(); lid.position.set(0, 0.5, -0.3);
      const lidM = new THREE.Mesh(boxGeo(-0.46, 0, 0, 0.46, 0.16, 0.61, 1), bodyMat); lid.add(lidM);
      chest.add(lid);
      chest.position.set(cx, fy, cz); chest.rotation.y = c.yaw;
      g.add(chest);
      const looted = sv.chests.includes(c.id);
      if (looted) lid.rotation.x = -1.9;
      addCollider(S, `chest:${c.id}`, cx, fy, cz, Math.abs(Math.sin(c.yaw)) > 0.5 ? 0.3 : 0.45, 0.33, Math.abs(Math.sin(c.yaw)) > 0.5 ? 0.45 : 0.3);
      items.push({ kind: 'chest', chest: c.id, tier: c.tier, room: c.room, lid, lp: [cx, fy + 0.6, cz], reach: 2.4, looted });
    }
    // the way in: steps down from the mouth, and its gate
    const rp = S.ramp, hwR = 1.45;
    for (let k = 0; k < rp.path.length; k++) {
      const [x, f, z] = rp.path[k];
      bins.box(founder ? 'dark' : 'earthStone', x - hwR, f - 0.45 + 0.02, z - 0.35, x + hwR, f + 0.02, z + 0.35);
    }
    const [mx, my, mz] = rp.mouth;
    if (founder) {
      for (const s of [-1, 1]) bins.box('obsidian', mx + s * 1.9 - 0.35, my - 0.6, mz - 0.35, mx + s * 1.9 + 0.35, my + 4.2, mz + 0.35);
      bins.box('obsidian', mx - 2.4, my + 4.2, mz - 0.4, mx + 2.4, my + 4.8, mz + 0.4);
      bins.box('rune', mx - 0.3, my + 4.3, mz + 0.4, mx + 0.3, my + 4.7, mz + 0.43);
      for (const s of [-1, 1]) addCollider(S, `gate:${s}`, mx + s * 1.9, my - 0.6, mz, 0.35, 2.4, 0.35);
    } else {
      for (const s of [-1, 1]) bins.box('earthStone', mx + s * 1.6 - 0.4, my - 0.5, mz - 0.3, mx + s * 1.6 + 0.4, my + 1.9, mz + 0.3);
      bins.box('earthStone', mx - 2.1, my + 1.9, mz - 0.5, mx + 2.1, my + 2.4, mz + 0.5);
      for (const s of [-1, 1]) addCollider(S, `gate:${s}`, mx + s * 1.6, my - 0.5, mz, 0.4, 1.2, 0.3);
    }
    // the lift: a cage at the bottom of its shaft, a hatch by the way in
    if (S.lift) {
      const lf = S.lift;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bins.add('iron', cylGeo(0.04, 0.04, 2.6, 6, lf.x + sx * 1.0, lf.floor + 1.3, lf.z + sz * 1.0));
      bins.box('iron', lf.x - 1.05, lf.floor, lf.z - 1.05, lf.x + 1.05, lf.floor + 0.08, lf.z + 1.05);
      bins.box('iron', lf.x - 1.05, lf.floor + 2.55, lf.z - 1.05, lf.x + 1.05, lf.floor + 2.62, lf.z + 1.05);
      bins.box('obsidian', lf.x - 1.3, lf.top - 0.1, lf.z - 1.3, lf.x + 1.3, lf.top + 0.25, lf.z + 1.3);
      bins.add('iron', new THREE.TorusGeometry(0.22, 0.03, 6, 14).rotateX(Math.PI / 2).translate(lf.x, lf.top + 0.27, lf.z));
      items.push({ kind: 'liftUp', lp: [lf.x, lf.floor + 1.4, lf.z], reach: 2.2 });
      items.push({ kind: 'liftDown', lp: [lf.x, lf.top + 0.6, lf.z], reach: 2.6 });
    }
    if (S.spire) { const sl = S.spire.userData.local; addCollider(S, 'spire', sl[0], sl[1] - 1.5, sl[2], 2.4, 8, 2.4); }
    bins.into(g, false);
    themeRunes(S, g);   // ACTS: each Voice's Keystone has its own rune light
    // lights last (lightpool.js takes the nearest few)
    for (const [x, y, z, col, I, dist] of lights) { const pl = new THREE.PointLight(col, I, dist, 1.6); pl.position.set(x, y, z); g.add(pl); }
    scene.add(g);
    S.group = g;
    S.items = items;
    for (const it of items) { const p = S.w(it.lp[0], it.lp[1], it.lp[2]); it.pos = new THREE.Vector3(p[0], p[1], p[2]); }
    refreshItems(S);
    S.builtAt = now();
    S.buildMs = Date.now() - b0;
  }
  function buildMechanism(S, g, bins, items, r, b) {
    const M = mats(), fy = b.y0, cx = r.x, cz = r.z;
    // a dais, the wheel, its heart, the ward-lever
    bins.box('obsidian', cx - 2.6, fy, cz - 1.6, cx + 2.6, fy + 0.5, cz + 1.6);
    addCollider(S, 'dais', cx, fy, cz, 2.6, 0.25, 1.6);
    const mech = new THREE.Group();
    mech.position.set(cx, fy + 0.5 + 3.0, cz);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.32, 10, 40), M.dark);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.08, 6, 40), M.gold);
    const spokes = new THREE.Group();
    for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.6, 0.16), M.obsidian); s.rotation.z = k * Math.PI / 6; spokes.add(s); }
    const wg = new THREE.Group(); wg.add(wheel, rim, spokes);
    const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), M.heart.clone());
    const heartLight = new THREE.PointLight(0xffa040, 9, 18, 1.6);
    heart.add(heartLight);
    mech.add(wg, heart);
    g.add(mech);
    for (const s of [-1, 1]) bins.box('obsidian', cx + s * 2.9 - 0.3, fy + 0.5, cz - 0.3, cx + s * 2.9 + 0.3, fy + 6.2, cz + 0.3);
    // the ward-lever on the left of the dais
    const lever = new THREE.Group(); lever.position.set(cx - 3.8, fy, cz + 1.6);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.1, 0.4), M.obsidian); post.position.y = 0.55; lever.add(post);
    const arm = new THREE.Group(); arm.position.y = 1.1;
    const armM = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), M.gold); armM.position.y = 0.45; arm.add(armM);
    lever.add(arm); g.add(lever);
    addCollider(S, 'lever', cx - 3.8, fy, cz + 1.6, 0.25, 0.55, 0.25);
    S.mech = { mech, wheel: wg, heart, heartLight, arm, spin: 0.02 };
    items.push({ kind: 'lever', lp: [cx - 3.8, fy + 1.3, cz + 1.6], reach: 2.4 });
    items.push({ kind: 'heart', lp: [cx, fy + 2.2, cz + 1.7], reach: 3.0 });
    setMechLook(S);
  }
  // ACTS: the dress of each Voice's rooms (merged with the rest; game looks, not measurements): ice mirrors
  // on the Crown's walls, star-iron crystals and egg sacs in the Fall, the bronze bell over the Rift's hall,
  // the whole Cant cut in bands round the Shelf's empty hall
  function actsMats() {
    const M = mats();
    if (!M.mirror) {
      M.mirror = new THREE.MeshStandardMaterial({ color: 0xd8ecff, emissive: 0x1a3048, emissiveIntensity: 0.5, roughness: 0.06, metalness: 0.92 });
      M.crystal = new THREE.MeshStandardMaterial({ color: 0x7a4ab8, emissive: 0x5a2aa8, emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.4, flatShading: true });
      M.egg = new THREE.MeshStandardMaterial({ color: 0x5e5248, emissive: 0x3a1a40, emissiveIntensity: 0.35, roughness: 0.7 });
      M.bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.42, metalness: 0.85 });
    }
    return M;
  }
  function themeDress(r, t, b, fy, ops, bins, light) {
    actsMats();
    const th = t.theme, clear = (side, lat, half) => !ops.some((o) => o.side === side && Math.abs(o.lat - lat) < half + 1.6);
    const rnd = (k) => { const x = Math.sin((r.idx + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    if (th === 'mirror' || th === 'crown') {
      for (const side of ['x0', 'x1', 'z0', 'z1']) {
        const alongX = side[0] === 'z', mid = alongX ? (b.x0 + b.x1) / 2 : (b.z0 + b.z1) / 2;
        if (!clear(side, mid, 1.2)) continue;
        const wpos = b[side], inward = side[1] === '0' ? 1 : -1, q0 = wpos + inward * 0.07, q1 = wpos + inward * 0.16;
        if (alongX) bins.box('mirror', mid - 1.2, fy + 0.4, Math.min(q0, q1), mid + 1.2, Math.min(b.y1 - 0.4, fy + 3.6), Math.max(q0, q1));
        else bins.box('mirror', Math.min(q0, q1), fy + 0.4, mid - 1.2, Math.max(q0, q1), Math.min(b.y1 - 0.4, fy + 3.6), mid + 1.2);
      }
      light(r.x, fy + 3.4, r.z, 0xbfe8ff, 2.5, 12);
    } else if (th === 'stariron' || th === 'nest') {
      const n = th === 'nest' ? 9 : 4;
      for (let k = 0; k < n; k++) {
        const x = r.x + (rnd(k) - 0.5) * (t.w - 2.4), z = r.z + (rnd(k + 20) - 0.5) * (t.d - 2.4), hgt = 0.6 + rnd(k + 40) * 1.4;
        bins.add('crystal', new THREE.OctahedronGeometry(0.35, 0).scale(1, hgt / 0.35 / 2, 1).translate(x, fy + hgt / 2, z));
        if (th === 'nest' || k % 2) bins.add('egg', new THREE.SphereGeometry(0.42, 8, 6).scale(1, 1.3, 1).translate(x + 0.7, fy + 0.5, z + 0.3));
      }
      light(r.x, fy + 1.2, r.z, 0xa070ff, 2.2, 10);
    } else if (th === 'bell') {
      // the bell the Rift's ringers hung against Saal: 3 m across, on a beam under the ceiling
      const top = b.y1 - 0.3;
      bins.box('iron', r.x - 4, top - 0.2, r.z - 0.25, r.x + 4, top + 0.25, r.z + 0.25);
      bins.add('bronze', new THREE.CylinderGeometry(0.6, 1.5, 2.4, 20, 1, true).translate(r.x, top - 1.45, r.z));
      bins.add('bronze', new THREE.TorusGeometry(1.5, 0.12, 6, 20).rotateX(Math.PI / 2).translate(r.x, top - 2.65, r.z));
    } else if (th === 'empty' || th === 'silence') {
      // every word of the Cant, cut in bands round the walls (and one blank)
      const ys = th === 'empty' ? [1.4, 3.2, 4.6, 6.0] : [1.6];
      for (const side of ['x0', 'x1', 'z0', 'z1']) {
        const alongX = side[0] === 'z', wpos = b[side], inward = side[1] === '0' ? 1 : -1, q0 = wpos + inward * 0.06, q1 = wpos + inward * 0.085;
        const lo = alongX ? b.x0 + 0.6 : b.z0 + 0.6, hi = alongX ? b.x1 - 0.6 : b.z1 - 0.6;
        const segs = wallSegments(lo, hi, ops.filter((o) => o.side === side).map((o) => o.lat), DM.STYLE.founder.doorW / 2 + 0.25);
        for (const y of ys) {
          if (y > b.y1 - fy - 0.4) continue;
          for (const [a0, a1] of y < DM.STYLE.founder.doorH + 0.2 ? segs : [[lo, hi]]) {
            if (alongX) bins.box('rune', a0, fy + y, Math.min(q0, q1), a1, fy + y + 0.05, Math.max(q0, q1));
            else bins.box('rune', Math.min(q0, q1), fy + y, a0, Math.max(q0, q1), fy + y + 0.05, a1);
          }
        }
      }
    }
  }
  // ACTS: a Keystone of a Voice swaps the shared rune material for its own colour (one material per kind, kept)
  const RUNE_MATS = new Map();
  function themeRunes(S, g) {
    const th = KM.KEYSTONE_THEMES[S.kind];
    if (!th || !th.rune || S.kind === 'keystone') return;
    const M = mats();
    let m = RUNE_MATS.get(S.kind);
    if (!m) { m = M.rune.clone(); m.color.setHex(th.rune); m.emissive.setHex(th.rune).multiplyScalar(0.55); RUNE_MATS.set(S.kind, m); }
    for (const c of g.children) if (c.isMesh && c.material === M.rune) c.material = m;
  }
  function setMechLook(S) {
    const m = S.mech, st = save.get(S.id);
    if (!m) return;
    m.heart.visible = !st.taken;
    if (st.relit) { m.heart.material.emissiveIntensity = 4; m.heartLight.intensity = 16; m.heartLight.color.setHex(0xffd27a); m.spin = 0.25; m.arm.rotation.z = -1.1; }
    else if (st.taken) { m.heartLight.intensity = 0; m.spin = 0; }
    else { m.heart.material.emissiveIntensity = 1.4; m.heartLight.intensity = 5; m.spin = 0.02; }
    setSpireLook(S);
  }
  function unbuild(S) {
    if (!S.group) return;
    scene.remove(S.group);
    S.group.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    S.group = null; S.items = []; S.doors.clear(); S.mech = null; S.pitCovers.clear();
    dropColliders(S);
  }

  // ---------- the spire over the Keystone ----------
  function makeSpire(S) {
    const M = mats();
    const g = new THREE.Group(); g.name = `spire-${S.id}`;
    // beside the way in, on the ground there
    const sx = 9, sz = S.ramp.mouth[2] - 4, sy = S.ground(sx, sz);
    const segs = [[3.2, 2.6, 14], [2.6, 1.9, 16], [1.9, 1.1, 14], [1.1, 0.25, 8]];
    let y = -1.5;
    for (const [rb, rt, h] of segs) { const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 6), M.obsidian); c.position.y = y + h / 2; c.castShadow = true; c.receiveShadow = true; g.add(c); y += h; }
    for (const yy of [12, 28]) { const band = new THREE.Mesh(new THREE.CylinderGeometry(yy < 20 ? 2.66 : 1.95, yy < 20 ? 2.66 : 1.95, 0.4, 6), M.rune); band.position.y = yy; g.add(band); }
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), M.spireTip.clone()); tip.position.y = SPIRE_H + 0.6; g.add(tip);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 420, 8, 1, true), M.beam.clone()); beam.position.y = SPIRE_H + 210; beam.frustumCulled = false; g.add(beam);
    const tipLight = new THREE.PointLight(0x7ee8c8, 6, 60, 1.6); tipLight.position.y = SPIRE_H + 0.6; g.add(tipLight);
    g.userData.local = [sx, sy, sz];
    g.userData.world = S.w(sx, sy, sz);
    g.userData.tip = tip; g.userData.beam = beam; g.userData.light = tipLight;
    g.quaternion.copy(quatOf(S));
    scene.add(g);
    S.spire = g;
    setSpireLook(S);
  }
  function setSpireLook(S) {
    const g = S.spire;
    if (!g) return;
    const st = save.get(S.id);
    const th = KM.KEYSTONE_THEMES[S.kind];   // ACTS: each Voice's Keystone has its own idle colour
    const col = st.relit ? 0xffd27a : st.taken ? 0xc0306a : th && th.spire ? th.spire : 0x7ee8c8;
    g.userData.tip.material.color.setHex(col);
    g.userData.beam.material.color.setHex(col);
    g.userData.beam.material.opacity = st.relit ? 0.09 : st.taken ? 0.07 : 0.045;
    g.userData.light.color.setHex(col);
  }
  const _m4 = new THREE.Matrix4(), _e = new THREE.Vector3(), _u = new THREE.Vector3(), _n = new THREE.Vector3();
  function quatOf(S) {
    _e.set(...S.f.E); _u.set(...S.f.U); _n.set(...S.f.N);
    _m4.makeBasis(_e, _u, _n);
    return new THREE.Quaternion().setFromRotationMatrix(_m4);
  }

  // ---------- doors ----------
  function openDoor(S, edgeIdx, how) {
    const st = save.get(S.id);
    if (st.opened.includes(edgeIdx)) return false;
    save.add(S.id, 'opened', edgeIdx); save.save();
    const e = S.L.edges[edgeIdx];
    // carve the plug away (after this dungeon's own ops, before your digs)
    const pb = DM.plugBox(S.L, e, S.y0);
    pushLate(S, { c: pb.c, h: [pb.h[0] + 0.02, pb.h[1], pb.h[2] + 0.02], mode: 'sub', tag: `open:${edgeIdx}` });
    const dr = S.doors.get(edgeIdx);
    if (dr) { dr.open = true; dr.sink = 0.0001; }
    const it = S.items.find((x) => x.edge === edgeIdx);
    if (it) it.off = true;
    if (soundscape && soundscape.playDoor) { try { soundscape.playDoor(true); } catch { /* no audio */ } }
    say(how === 'seal' ? T().toast.sealOpened : how === 'boss' ? T().toast.bossDoor : T().toast.doorOpened);
    emit({ type: 'door_opened', id: S.id, edge: edgeIdx, how });
    return true;
  }

  // ---------- E ----------
  function refreshItems(S) {
    const st = save.get(S.id);
    for (const it of S.items) {
      if (it.kind === 'key') it.off = st.keys.includes(it.key);
      else if (it.kind === 'door' || it.kind === 'seal' || it.kind === 'bossdoor') it.off = st.opened.includes(it.edge);
      else if (it.kind === 'lever' || it.kind === 'heart') it.off = st.taken && it.kind === 'heart';
    }
  }
  function interact(S, it) {
    const t = T(), st = save.get(S.id);
    switch (it.kind) {
      case 'key': {
        if (st.keys.includes(it.key)) return false;
        save.add(S.id, 'keys', it.key); save.save();
        if (it.mesh) it.mesh.visible = false;
        it.off = true;
        say(t.toast.keyTaken(it.key.replace('key', '#')));
        emit({ type: 'key_taken', id: S.id, key: it.key });
        return true;
      }
      case 'door': {
        const e = S.L.edges[it.edge];
        if (st.keys.includes(e.key)) return openDoor(S, it.edge, 'key');
        note(t.note.lockedTitle, t.note.locked);
        return true;
      }
      case 'seal': {
        const e = S.L.edges[it.edge];
        if (e.words) { note(t.note.sealTitle, actsText().sealWords(e.words, (w) => !!(cant && cant.hasWord && cant.hasWord(w))) + (e.quiet ? actsText().sealQuiet : '')); return true; }   // ACTS: a seal of two words
        if (e.word === 'HUSH') note(t.note.sealTitle, t.note.sealHush);
        else note(t.note.sealTitle, cant && cant.hasWord && cant.hasWord(e.word) ? t.note.sealKnown(e.word) : t.note.sealUnknown);
        return true;
      }
      case 'bossdoor': note(t.note.lockedTitle, t.note.locked); return true;
      case 'inscription': {
        if (KM.readsInDark(S.kind) && lanternLit()) { note(t.note.inscriptionTitle, actsText().glare); return true; }   // ACTS: the Crown's words show only in the dark
        if (it.word === 'HUSH') { note(t.note.inscriptionTitle, t.note.inscriptionHush); return true; }
        const lx = LEXICON[it.word];
        const isNew = cant && cant.discoverWord ? cant.discoverWord(it.word, 'a Founder inscription') : false;
        note(t.note.inscriptionTitle, isNew || !cant ? t.note.inscription(it.word, lx ? lx.desc : '') : t.note.inscriptionAgain(it.word));
        save.add(S.id, 'read', it.word); save.save();
        emit({ type: 'word_learned', id: S.id, word: it.word, isNew: !!isNew });
        return true;
      }
      case 'chest': return openChest(S, it);
      case 'lever': {
        if (st.relit || st.taken) { note(ksTitle(S), st.relit ? t.note.relitAfter : t.toast.already); return true; }
        save.set(S.id, 'relit'); save.save();
        setMechLook(S);
        say(t.toast.relit);
        note(ksTitle(S), t.note.relitAfter);
        faction('keystone_relit');
        emit({ type: 'keystone_relit', id: S.id });
        return true;
      }
      case 'heart': {
        if (st.relit || st.taken) { note(ksTitle(S), st.taken ? t.note.takenAfter : t.toast.already); return true; }
        save.set(S.id, 'taken'); save.save();
        const pack = dig && dig.pack;
        const hn = S.id === 'keystone_1' ? 'Heart of the First Keystone' : (textFor('en').acts.heart[S.id] || 'Heart of a Keystone');   // ACTS: each heart its own name
        if (pack && pack._add) { pack._add(`keystone_heart_${S.id.split('_')[1] || 1}`, hn, 'relic', HEART_KG); if (pack.save) pack.save(); if (dig.renderDrawer) dig.renderDrawer(); }
        heardMeter.add(HEART_HEARD, 'keystone-heart');
        setMechLook(S); refreshItems(S);
        say(t.toast.taken);
        note(ksTitle(S), t.note.takenAfter);
        faction('keystone_heart');
        emit({ type: 'relic_taken', id: S.id, relic: 'keystone_heart' });
        return true;
      }
      case 'liftUp': {
        if (!st.boss) return false;
        save.set(S.id, 'lift'); save.save();
        say(t.toast.liftUp);
        const p = S.w(S.lift.x, S.lift.top + 0.3 + DM.EYE, S.lift.z);
        D.teleport = { t: 1.6, to: p };
        return true;
      }
      case 'liftDown': {
        if (!st.lift) { note(null, t.toast.liftLocked); return true; }
        say(t.toast.liftDown);
        const p = S.w(S.lift.x, S.lift.floor + 0.1 + DM.EYE, S.lift.z);
        D.teleport = { t: 1.6, to: p };
        return true;
      }
      default: return false;
    }
  }
  function faction(ev) {
    const FX = typeof window !== 'undefined' ? window.__factions : null;
    if (!FX || !FX.apply || !FX.events) return;
    if (!FX.events.keystone_relit) FX.events.keystone_relit = { reason: 'you relit a Keystone', deltas: { wardens: 15, scribes: 6, heard: -12 } };
    if (!FX.events.keystone_heart) FX.events.keystone_heart = { reason: "you took a Keystone's heart", deltas: { heard: 25, wardens: -30, scribes: -12, folk: -5 } };
    try { FX.apply(ev); } catch (e) { D.errors++; D.lastError = e; }
  }
  function openChest(S, it) {
    const t = T();
    if (it.looted) { note(null, t.toast.chestEmpty); return true; }
    it.looted = true;
    if (it.lid) it.lid.rotation.x = -1.9;
    save.add(S.id, 'chests', it.chest); save.save();
    if (soundscape && soundscape.playDoor) { try { soundscape.playDoor(true); } catch { /* no audio */ } }
    emit({ type: 'chest_opened', id: S.id, chest: it.chest });
    if (!isSurv()) { say(t.toast.chestCreative); return true; }
    const I = typeof window !== 'undefined' ? window.__items : null;
    const r = S.L.rooms[it.room];
    const ilvl = DM.chestIlvl(S.kind, r.level, kmFromWaystation(S), gloamHere(), S.site.tier || 0);
    const n = it.tier === 'reliquary' ? 3 : it.tier === 'founder' ? 2 : 1 + (Math.random() < 0.4 ? 1 : 0);
    const src = isKS(S.kind) ? (r.level === 0 ? 'heard_cantor' : 'choir_stalker') : 'wight';   // ACTS: every Keystone kind
    let got = 0;
    for (let k = 0; k < n; k++) {
      const item = rollGear(src, ilvl, Math.random, src !== 'wight');
      if (item && I && I.dropHere) { I.dropHere(item); got++; }
    }
    // folk graves keep folk things
    const pack = dig && dig.pack;
    if (it.tier === 'folk' && pack && pack._add) { pack._add('trail ration', 'Trail ration', 'food', 0.25); pack._add('iron', 'Wrought iron', 'metal', 0.4 + Math.random() * 0.6); if (dig.renderDrawer) dig.renderDrawer(); }
    // ACTS: a later Keystone's reliquary holds its Voice's relic (itemtables.js RELICS)
    const th = KM.KEYSTONE_THEMES[S.kind];
    if (it.tier === 'reliquary' && th && th.relic && I && I.dropHere) {
      const rel = makeItem({ relic: th.relic, ilvl: ilvl + 4 });
      if (rel) { I.dropHere(rel); got++; note(ksTitle(S), actsText().relic(rel.name)); }
    }
    say(t.toast.chestLoot(got));
    return true;
  }
  function kmFromWaystation(S) {
    const ws = firstHour && (firstHour.respawn || firstHour.siteCentre);
    if (!ws) return S.site.dist / 1000;
    return Math.hypot(ws.x - S.entrance[0], ws.y - S.entrance[1], ws.z - S.entrance[2]) / 1000;
  }
  const gloamHere = () => { const g = d.gloamFx; return g && g.here ? g.here.strength || 0 : 0; };
  if (survival && survival.pickup && !survival.__dungeons) {
    survival.__dungeons = true;
    const pick0 = survival.pickup;
    survival.pickup = (pos, fwd) => {
      try {
        if (!(body && body.isResting && body.isResting()) && D.list.length) {
          for (const S of D.list) {
            if (!S.group || !S.items.length) continue;
            const t = DM.findTarget(S.items, pos, fwd);
            if (t && interact(S, t)) return true;
          }
        }
      } catch (e) { D.errors++; D.lastError = e; }
      return pick0(pos, fwd);
    };
  }
  function promptOf(it) {
    const p = T().prompt, st = it.S ? save.get(it.S.id) : null;
    switch (it.kind) {
      case 'key': return p.key;
      case 'door': return st && st.keys.includes(it.S.L.edges[it.edge].key) ? p.doorKey : p.door;
      case 'seal': return p.seal;
      case 'bossdoor': return p.door;
      case 'inscription': return p.inscription;
      case 'chest': return it.looted ? p.chestOpen : p.chest;
      case 'lever': return p.lever;
      case 'heart': return p.heart;
      case 'liftUp': return st && st.boss ? p.liftUp : '';
      case 'liftDown': return st && st.lift ? p.liftDown : p.hatch;
      default: return '';
    }
  }
  let promptEl = null, promptShown = '';
  function showPrompt(txt) {
    if (txt === promptShown) return;
    promptShown = txt;
    if (!promptEl && $) {
      promptEl = $('dgPrompt');
      if (!promptEl && typeof document !== 'undefined' && document.createElement) {
        promptEl = document.createElement('div'); promptEl.id = 'dgPrompt';
        if (document.body && document.body.appendChild) document.body.appendChild(promptEl);
      }
    }
    if (!promptEl) return;
    promptEl.textContent = txt;
    if (promptEl.classList) promptEl.classList.toggle('open', !!txt);
  }

  // ---------- the Cant at a seal ----------
  if (cant && cant.castActive && !cant.__dungeons) {
    cant.__dungeons = true;
    const cast0 = cant.castActive.bind(cant);
    cant.castActive = (ctx) => {
      const comp = cast0(ctx);
      try {
        if (comp && comp.valid !== false && ctx && ctx.pos) {
          const words = DM.verseWords(cant.getActiveVerse ? cant.getActiveVerse() : null);
          const cls = verseClass(comp);   // ACTS: a quiet seal and the Unnamed listen to how loud it was
          for (const S of D.list) {
            if (!S.group) continue;
            for (const it of S.items) {
              if (it.kind !== 'seal' || it.off) continue;
              const e = S.L.edges[it.edge];
              if (it.pos.distanceTo(ctx.pos) > 10) continue;
              if (e.words) {   // ACTS: a seal of two words wants both in one Verse (and a quiet one, no loud Verse)
                if (DM.opensSealEdge(e, words, cls)) openDoor(S, it.edge, 'seal');
                else if (e.quiet && cls === 'loud' && KM.sealWords(e).every((w) => words.has(w))) say(actsText().sealLoud);
                continue;
              }
              if (DM.opensSeal(e.word, words)) openDoor(S, it.edge, 'seal');
            }
            if (S.bossAgent) bossHearsVerse(S, words, cls, ctx.pos);   // ACTS: the Unnamed
          }
        }
      } catch (e) { D.errors++; D.lastError = e; }
      return comp;
    };
  }

  // ---------- creatures ----------
  const tmpV = new THREE.Vector3();
  function spawnOne(S, sp, extra = {}) {
    if (!lw || !lw.spawn) return null;
    const r = S.L.rooms[sp.room], fy = DM.floorY(S.y0, r.level);
    const p = S.w(r.x + sp.x, fy + 0.05, r.z + sp.z);
    const boss = !!sp.boss, B = DM.BOSSES[S.kind];
    const a = lw.spawn(sp.creature, tmpV.set(p[0], p[1], p[2]), null, { persistent: true, ...(boss && B ? { scale: B.scale } : {}) });
    if (!a) return null;
    a.dg = { d: S.id, s: sp.id, room: sp.room, boss, summoned: !!extra.summoned };
    if (a.id === 'heard_cantor') a.fac = { rec: { phase: 'hostile', t: 0 }, cd: 2 + Math.random() * 3, lastBind: -1e9, fightSince: 0, warnedAt: -1e9, hurtAt: -1e9, tinted: false };
    if (boss) { a.dgBoss = { phase: 1, summonT: B && B.summonS ? B.summonS[0] * 0.5 : 0, name: T().bosses[B.name] }; S.bossAgent = a; }
    S.agents.set(extra.key || sp.id, a);
    return a;
  }
  function removeAgent(a) {
    if (!lw) return;
    const i = lw.agents.indexOf(a);
    if (i >= 0) lw.agents.splice(i, 1);
    if (a.group && lw.root) lw.root.remove(a.group);
  }
  function despawnAll(S, all = false) {
    for (const [k, a] of S.agents) { removeAgent(a); S.agents.delete(k); }
    S.bossAgent = null; S.summons = [];
  }
  function roomCentreW(S, r) { const fy = DM.floorY(S.y0, r.level); return S.w(r.x, fy + 1, r.z); }
  function creatures(S, pos, surv) {
    if (!lw) return;
    const st = save.get(S.id);
    const ready = now() - S.carveT > SPAWN_DELAY_S * 1000;
    // come in as you near a room (only while you are in the dungeon or at its door)
    if (ready && (D.inside === S || S.nearMouth)) {
      // the rooms of your own level near you (and anything right above or below), nearest first, a few at a time
      let live = 0;
      for (const a of S.agents.values()) if (!a.dead && !a.dg.boss && !a.dg.summoned) live++;
      const pl = DM.toLocal(S.o, S.f, [pos.x, pos.y, pos.z]);
      const cand = [];
      for (const sp of S.spawns) {
        if (S.agents.has(sp.id) || st.killed.includes(sp.id) || (sp.boss && st.boss)) continue;
        const r = S.L.rooms[sp.room], fy = DM.floorY(S.y0, r.level);
        const dh = Math.hypot(r.x - pl[0], r.z - pl[2]), dv = Math.abs(fy + DM.EYE - pl[1]);
        const dd = Math.hypot(dh, dv);
        if (sp.boss ? dd < 26 : (dd < NEAR_ROOM_M && (dv < DM.LEVEL * 0.6 || dd < 18))) cand.push([sp, dd]);
      }
      cand.sort((a, b) => a[1] - b[1]);
      for (const [sp] of cand) {
        if (!sp.boss && live >= MAX_LIVE) continue;
        if (spawnOne(S, sp) && !sp.boss) live++;
      }
    }
    // go when you are far, or leave
    const t = lwNow();
    for (const [k, a] of S.agents) {
      const dd = a.pos.distanceTo(pos);
      if (!lw.agents.includes(a) || dd > GONE_M || (!D.inside && !S.nearMouth && dd > 40)) { removeAgent(a); S.agents.delete(k); if (a === S.bossAgent) S.bossAgent = null; continue; }
      if (a.dead) continue;
      if (surv && dd < HOSTILE_M) { const w = a.wpn || (a.wpn = {}); if (!(w.hostileUntil > t)) w.hostileUntil = t + 30; }
    }
    // the boss's pattern
    const b = S.bossAgent;
    if (b && !b.dead && b.dgBoss && surv) {
      const B = DM.BOSSES[S.kind], db = b.dgBoss, dd = b.pos.distanceTo(pos);
      if (db.phase === 1 && (b.hp ?? 1) < 0.5) {
        db.phase = 2; db.summonT = 0;
        say(T().toast.bossPhase(db.name));
      }
      if (B.castCdMax && b.fac && b.fac.cd > B.castCdMax[db.phase - 1]) b.fac.cd = B.castCdMax[db.phase - 1];
      if (B.summon && dd < 32) {
        db.summonT -= 0.25;
        S.summons = S.summons.filter((x) => !x.dead && lw.agents.includes(x));
        if (db.summonT <= 0 && S.summons.length < B.summonCap) {
          db.summonT = B.summonS[db.phase - 1];
          const n = db.phase === 2 && S.summons.length < B.summonCap - 1 ? 2 : 1;
          for (let k = 0; k < n; k++) {
            const ang = Math.random() * Math.PI * 2, rr = S.L.rooms[b.dg.room];
            const bl = DM.toLocal(S.o, S.f, [b.pos.x, b.pos.y, b.pos.z]);
            const t2 = DM.TEMPLATES[rr.tpl];
            const x = clamp(bl[0] + Math.cos(ang) * 2.6 - rr.x, -t2.w / 2 + 1.2, t2.w / 2 - 1.2), z = clamp(bl[2] + Math.sin(ang) * 2.6 - rr.z, -t2.d / 2 + 1.2, t2.d / 2 - 1.2);
            const a = spawnOne(S, { id: `summon${S.late}_${k}_${Math.floor(now())}`, room: rr.idx, creature: B.summon, x, z }, { summoned: true, key: `summon_${Math.random().toString(36).slice(2)}` });
            if (a) { S.summons.push(a); const w = a.wpn || (a.wpn = {}); w.hostileUntil = lwNow() + 30; }
          }
          say(T().toast.bossSummon);
        }
      }
      if (B.pattern) actsBoss(S, b, B, pos, dd);   // ACTS: the later Keystones' bosses (keystonemath.js bossStep)
    }
  }
  // ---------- ACTS: the bosses of Keystones 2-5 (keystonemath.js says what, this applies it) ----------
  const bossOut = {};
  function summonNear(S, b, B, n, cap) {
    S.summons = S.summons.filter((x) => !x.dead && lw.agents.includes(x));
    const rr = S.L.rooms[b.dg.room], t2 = DM.TEMPLATES[rr.tpl];
    const bl = DM.toLocal(S.o, S.f, [b.pos.x, b.pos.y, b.pos.z]);
    for (let k = 0; k < n && S.summons.length < cap; k++) {
      const ang = Math.random() * Math.PI * 2;
      const x = clamp(bl[0] + Math.cos(ang) * 2.6 - rr.x, -t2.w / 2 + 1.2, t2.w / 2 - 1.2), z = clamp(bl[2] + Math.sin(ang) * 2.6 - rr.z, -t2.d / 2 + 1.2, t2.d / 2 - 1.2);
      const a = spawnOne(S, { id: `brood${S.late}_${k}_${Math.floor(now())}`, room: rr.idx, creature: B.summon || 'giant_spider', x, z }, { summoned: true, key: `brood_${Math.random().toString(36).slice(2)}` });
      if (a) { S.summons.push(a); const w = a.wpn || (a.wpn = {}); w.hostileUntil = lwNow() + 30; }
    }
  }
  function actsBoss(S, b, B, pos, dd) {
    const db = b.dgBoss, st = db.ks || (db.ks = KM.newBossState());
    const r = S.L.rooms[b.dg.room], fy = DM.floorY(S.y0, r.level);
    const pl = DM.toLocal(S.o, S.f, [pos.x, pos.y, pos.z]);
    const o = KM.bossStep(B, st, { dt: 0.25, dist: dd, feet: pl[1] - DM.EYE - fy, phase: db.phase, hp: b.hp ?? 1 }, bossOut);
    const A = actsText();
    if (B.pattern === 'gaze' && dd <= B.gazeR && !st.told) { st.told = true; say(A.gaze); }
    if (o.toll > 0) { if (body && body.hurt) body.hurt(o.toll, A.tollHit(o.toll)); else say(A.tollHit(o.toll)); }
    else if (o.say && A[o.say]) say(A[o.say]);
    if (o.heard > 0) heardMeter.add(o.heard, 'keystone-boss');
    if (o.summon > 0) summonNear(S, b, B, o.summon, (B.summonCap || 2) + o.summon);
    if (o.blink) {
      // it steps through the gaze: to blinkToM short of you, on its own floor, inside its hall
      const bl = DM.toLocal(S.o, S.f, [b.pos.x, b.pos.y, b.pos.z]), t2 = DM.TEMPLATES[r.tpl];
      let dx = bl[0] - pl[0], dz = bl[2] - pl[2];
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const x = clamp(pl[0] + dx * B.blinkToM, r.x - t2.w / 2 + 1.2, r.x + t2.w / 2 - 1.2), z = clamp(pl[2] + dz * B.blinkToM, r.z - t2.d / 2 + 1.2, r.z + t2.d / 2 - 1.2);
      const w = S.w(x, fy + 0.05, z);
      b.pos.set(w[0], w[1], w[2]);
      const wp = b.wpn || (b.wpn = {}); wp.hostileUntil = lwNow() + 30;
    }
  }
  function bossHearsVerse(S, words, cls, at) {
    const b = S.bossAgent, B = DM.BOSSES[S.kind];
    if (!b || b.dead || !b.dgBoss || !B || B.pattern !== 'unnamed' || !at) return;
    if (b.pos.distanceTo(at) > B.hearR) return;
    const st = b.dgBoss.ks || (b.dgBoss.ks = KM.newBossState());
    const r = KM.bossHears(B, st, words, cls);
    if (r.heal > 0) b.hp = Math.min(1, (b.hp ?? 1) + r.heal);
    if (r.say && actsText()[r.say]) say(actsText()[r.say]);
  }
  if (lw && lw.onCreatureKilled) lw.onCreatureKilled((ev) => {
    try {
      const a = ev && ev.agent;
      if (!a || !a.dg) return;
      const S = D.byId.get(a.dg.d);
      if (!S) return;
      if (a.dg.boss) {
        save.set(S.id, 'boss'); save.save();
        say(T().toast.bossKilled(a.dgBoss ? a.dgBoss.name : ''));
        const M = typeof window !== 'undefined' ? window.__music : null;
        if (M && M.play) { try { M.play('victory'); } catch { /* no music */ } }
        // the boss carries better things (Survival: items.js adds its own roll too)
        if (isSurv()) {
          const r = S.L.rooms[a.dg.room];
          const ilvl = DM.chestIlvl(S.kind, r.level, kmFromWaystation(S), gloamHere(), S.site.tier || 0) + 4;
          const I = typeof window !== 'undefined' ? window.__items : null;
          for (let k = 0; k < (isKS(S.kind) ? 2 : 1); k++) {   // ACTS: every Keystone kind
            const it = rollGear(a.id, ilvl, Math.random, true);
            if (!it) continue;
            if (Array.isArray(ev.loot)) { ev.loot.push({ id: it.uid, name: it.name, kind: 'gear', kg: itemKg(it), inst: it }); a.loot = ev.loot; }
            else if (I && I.dropHere) I.dropHere(it);
          }
        }
        emit({ type: 'boss_killed', id: S.id, name: a.dgBoss ? a.dgBoss.name : '' });
        const be = S.L.edges.find((e) => e.type === 'boss');
        if (be) openDoor(S, be.idx, 'boss');
        return;
      }
      if (a.dg.summoned) return;
      if (save.add(S.id, 'killed', a.dg.s)) {
        save.save();
        const room = a.dg.room;
        const left = S.spawns.filter((x) => x.room === room && !x.boss && !save.has(S.id, 'killed', x.id));
        if (!left.length) emit({ type: 'room_cleared', id: S.id, room, tpl: S.L.rooms[room].tpl });
      }
    } catch (e) { D.errors++; D.lastError = e; }
  });
  if (lw && lw.onCreatureHurt) lw.onCreatureHurt((ev) => {
    const a = ev && ev.agent;
    if (!a || !a.dg || !a.dg.boss || a.dead || !(ev.harm > 0)) return;
    const B = DM.BOSSES[a.dg.d && D.byId.get(a.dg.d) ? D.byId.get(a.dg.d).kind : 'keystone'];
    if (B && B.hpMul > 1 && !KM.bossTakesFull(B, a.dgBoss && a.dgBoss.ks)) a.hp = Math.min(1, (a.hp ?? 0) + ev.harm * (1 - 1 / B.hpMul));   // more life than its kind (killJOf x scale^3 does the rest); ACTS: the Unnamed hushed takes it all
    // ACTS: the Brood-Mother splits the moment a blow takes her past a threshold (not only at the 4 Hz tick)
    if (B && B.pattern === 'brood' && a.dgBoss && isSurv()) {
      const S = D.byId.get(a.dg.d), st = a.dgBoss.ks || (a.dgBoss.ks = KM.newBossState());
      const o = KM.bossStep(B, st, { dt: 0, dist: 0, feet: 0, phase: a.dgBoss.phase, hp: a.hp ?? 1 }, {});
      if (S && o.summon > 0) { summonNear(S, a, B, o.summon, (B.summonCap || 2) + o.summon); say(actsText().brood); }
    }
  });

  // ---------- traps ----------
  function traps(S, pos, dt, surv) {
    const st = save.get(S.id), L = S.L;
    const loc = DM.toLocal(S.o, S.f, [pos.x, pos.y, pos.z]);
    const feetY = loc[1] - DM.EYE;
    for (const tr of S.traps) {
      const r = L.rooms[tr.room], fy = DM.floorY(S.y0, r.level), cx = r.x + tr.x, cz = r.z + tr.z;
      const dx = loc[0] - cx, dz = loc[2] - cz, near = Math.hypot(dx, dz);
      if (near > 6 || Math.abs(feetY - fy) > 3) continue;
      if (tr.kind === 'plate') {
        if (st.sprung.includes(tr.id) || near > DM.TRAPS.plate.r || Math.abs(feetY - fy) > 0.6) continue;
        save.add(S.id, 'sprung', tr.id); save.save();
        say(T().toast.plate);
        const P = DM.TRAPS.plate, ceil = DM.roomBox(L, r, S.y0).y1 - 0.35;
        if (props && props.spawnBody) for (let k = 0; k < P.stones; k++) {
          const p = S.w(cx + (Math.random() - 0.5) * 0.8, ceil, cz + (Math.random() - 0.5) * 0.8);
          props.spawnBody({ kind: 'boulder', radius: P.stoneR[0] + Math.random() * (P.stoneR[1] - P.stoneR[0]), density: DENSITY.granite, pos: { x: p[0], y: p[1], z: p[2] } });
        }
        D.plates.push({ S, cx, cz, fy, t: PLATE_FALL_S });
        emit({ type: 'trap', id: S.id, trap: tr.id, kind: 'plate' });
      } else if (tr.kind === 'pit') {
        if (near < 1.0 + 0.3 && Math.abs(dx) < 1.1 && Math.abs(dz) < 1.1) {
          if (!st.sprung.includes(tr.id)) {
            save.add(S.id, 'sprung', tr.id); save.save();
            const c = S.pitCovers.get(tr.id); if (c) c.visible = false;
            emit({ type: 'trap', id: S.id, trap: tr.id, kind: 'pit' });
            S.pitArmed = tr.id;
          }
          if (S.pitArmed === tr.id && feetY < fy - 1.0) {
            S.pitArmed = null;
            const P = DM.TRAPS.pit, hp = Math.round(P.hurt[0] + Math.random() * (P.hurt[1] - P.hurt[0]));
            if (surv && body && body.hurt) body.hurt(hp, T().toast.pit(hp)); else say(T().toast.pit(hp));
          }
        }
      } else if (tr.kind === 'vent') {
        if (near > DM.TRAPS.vent.r) { if (S.ventIn === tr.id) S.ventIn = null; continue; }
        if (S.ventIn !== tr.id) { S.ventIn = tr.id; S.ventT = 0; say(T().toast.vent); }
        S.ventT += dt;
        if (S.ventT > DM.TRAPS.vent.warnS) heardMeter.add(DM.TRAPS.vent.heardPerS * dt, 'gloam-vent');
      }
    }
  }

  // ---------- the compass ----------
  const marks = [];
  for (let i = 0; i < 4; i++) marks.push({ x: 0, y: 0, z: 0, label: '', kind: 'pin' });
  D.compassMarks = (pos) => {
    D.marks.length = 0;
    if (!D.list.length || !pos) return D.marks;
    if (D.inside) {
      const S = D.inside, m = marks[0], st = save.get(S.id);
      let p = S.entrance;
      if (S.lift && st.boss && S.lift) {
        const lp = S.w(S.lift.x, S.lift.floor + 1, S.lift.z);
        if (Math.hypot(lp[0] - pos.x, lp[1] - pos.y, lp[2] - pos.z) < Math.hypot(p[0] - pos.x, p[1] - pos.y, p[2] - pos.z)) p = lp;
      }
      m.x = p[0]; m.y = p[1]; m.z = p[2]; m.label = T().wayOut; m.kind = 'way';
      D.marks.push(m);
      return D.marks;
    }
    let k = 0;
    for (const S of D.list) {
      if (k >= marks.length) break;
      const st = save.get(S.id);
      if (!st.seen) continue;
      const p = S.entrance, dd = Math.hypot(p[0] - pos.x, p[1] - pos.y, p[2] - pos.z);
      if (dd > (isKS(S.kind) ? 40000 : 4000) || dd < 15) continue;   // ACTS: every Keystone kind
      const m = marks[k++];
      m.x = p[0]; m.y = p[1]; m.z = p[2]; m.label = S.name; m.kind = 'pin';
      D.marks.push(m);
    }
    return D.marks;
  };

  // ---------- the frame (runs right after body.update) ----------
  let scanT = 0, slowT = 0, saveT = 0;
  const loc = [0, 0, 0];
  function insideOf(S, pos) {
    const b = S.bounds;
    DM.toLocal(S.o, S.f, [pos.x, pos.y, pos.z], loc);
    if (loc[0] < b.x0 - 1 || loc[0] > b.x1 + 1 || loc[2] < b.z0 - 1 || loc[2] > b.z1 + 1 || loc[1] < b.y0 - 1 || loc[1] > b.y1 + 2.5) return false;
    // below the ground there (the way in's open trench counts once you are a little way down)
    return loc[1] < S.ground(loc[0], loc[2]) - 0.6 + DM.EYE * 0.5;
  }
  function boxDistLocal(S, pos) {
    const b = S.bounds;
    DM.toLocal(S.o, S.f, [pos.x, pos.y, pos.z], loc);
    return Math.hypot(Math.max(b.x0 - loc[0], 0, loc[0] - b.x1), Math.max(b.y0 - loc[1], 0, loc[1] - b.y1), Math.max(b.z0 - loc[2], 0, loc[2] - b.z1));
  }
  D.frame = (io) => {
    const t0 = now();
    try {
      const fp = terrain.fp;
      if (!fp || !terrain.ready) return;
      if (fp !== D.fp || terrain.gen !== D.gen) loadPlanet(fp);
      const pos = io.pos, dt = io.dt || 0.016;
      D.pos = pos;
      if (!D.sites) {
        scanT -= dt;
        if (scanT <= 0) { scanT = 1; tryPlace(); }
        if (!D.sites) return;
      }
      const surv = isSurv();
      // carve, build and unbuild by distance (cheap: a few dungeons)
      for (const S of D.list) {
        const dd = boxDistLocal(S, pos);
        if (!S.carved && dd < CARVE_M) carve(S);
        if (!S.group && dd < BUILD_M) build(S);
        else if (S.group && dd > UNBUILD_M) { despawnAll(S); unbuild(S); }
        if (S.group) {
          S.group.position.set(S.o[0] - pos.x, S.o[1] - pos.y, S.o[2] - pos.z);
          if (!S.q) S.q = quatOf(S);
          S.group.quaternion.copy(S.q);
          // doors sinking, the Keystone turning
          for (const dr of S.doors.values()) {
            if (!dr.open || !dr.slab.visible) continue;
            dr.sink += dt / 2.4;
            dr.slab.position.y = (DM.floorY(S.y0, dr.e.ca[2])) - dr.h * Math.min(1, dr.sink);
            if (dr.sink >= 1) dr.slab.visible = false;
          }
          if (S.mech) { S.mech.wheel.rotation.z += S.mech.spin * dt; if (!save.get(S.id).taken) S.mech.heart.rotation.y += dt * 0.6; }
        }
        if (S.spire) {
          const w = S.spire.userData.world;
          const far = Math.hypot(w[0] - pos.x, w[1] - pos.y, w[2] - pos.z);
          S.spire.visible = far < 60000;
          S.spire.position.set(w[0] - pos.x, w[1] - pos.y, w[2] - pos.z);
        }
      }
      // falling stones from a plate
      for (let i = D.plates.length - 1; i >= 0; i--) {
        const pl = D.plates[i];
        pl.t -= dt;
        if (pl.t > 0) continue;
        D.plates.splice(i, 1);
        const l = DM.toLocal(pl.S.o, pl.S.f, [pos.x, pos.y, pos.z]);
        if (Math.hypot(l[0] - pl.cx, l[2] - pl.cz) < 1.3 && Math.abs(l[1] - DM.EYE - pl.fy) < 1.2) {
          const P = DM.TRAPS.plate, hp = Math.round(P.hurt[0] + Math.random() * (P.hurt[1] - P.hurt[0]));
          if (surv && body && body.hurt) body.hurt(hp, T().toast.plateHit(hp));
        }
      }
      // a lift ride
      if (D.teleport) {
        D.teleport.t -= dt;
        if (D.teleport.t <= 0) {
          const p = D.teleport.to; pos.set(p[0], p[1], p[2]); D.teleport = null;
          // the walk casts its rays at the chunks where they were drawn last: move them now,
          // so the next frame finds the floor here instead of falling back to the surface
          if (terrain.shown) for (const n of terrain.shown) if (n.group) n.group.position.set(n.ox - p[0], n.oy - p[1], n.oz - p[2]);
          if (terrain.root && terrain.root.updateMatrixWorld) terrain.root.updateMatrixWorld(true);
        }
      }
      // 4 Hz: inside, events, creatures, traps, what E would work on
      slowT -= dt;
      if (slowT <= 0) {
        const sdt = 0.25 - slowT;
        slowT = 0.25;
        const was = D.inside;
        let now_ = null;
        for (const S of D.list) {
          if (!S.carved) continue;
          const st = save.get(S.id);
          const me = S.entrance, dm = Math.hypot(me[0] - pos.x, me[1] - pos.y, me[2] - pos.z);
          S.nearMouth = dm < 30;
          if (!st.seen && dm < DISCOVER_M) { save.set(S.id, 'seen'); save.save(); say(T().toast.discovered(S.name)); emit({ type: 'discovered', id: S.id, kind: S.kind, name: S.name }); }
          if (!now_ && insideOf(S, pos)) now_ = S;
        }
        if (S_spireSeen()) { /* told once */ }
        if (now_ !== was) {
          if (was) { say(T().toast.left(was.name)); emit({ type: 'left', id: was.id }); }
          if (now_) {
            const st = save.get(now_.id);
            if (!st.entered) { save.set(now_.id, 'entered'); save.save(); }
            say(T().toast.entered(now_.name)); emit({ type: 'entered', id: now_.id, kind: now_.kind, name: now_.name });
          }
          D.inside = now_;
        }
        for (const S of D.list) {
          if (!S.group) continue;
          creatures(S, pos, surv);
          if (D.inside === S) traps(S, pos, sdt, surv);
        }
        // E target and prompt
        let best = null;
        if (!(body && body.isResting && body.isResting())) {
          for (const S of D.list) {
            if (!S.group || !S.items.length) continue;
            const t = DM.findTarget(S.items, pos, io.F || { x: 0, y: 0, z: 0 });
            if (t) { t.S = S; best = t; break; }
          }
        }
        D.target = best;
        showPrompt(best ? promptOf(best) : '');
        if (best && $) { const bp = $('bodyPrompt'); if (bp && bp.classList && bp.classList.contains('open')) bp.classList.remove('open'); }
      }
      saveT -= dt;
      if (saveT <= 0) { saveT = 3; if (save.dirty) save.save(); }
    } catch (e) { D.errors++; D.lastError = e; }
    finally { D.perfMs += (now() - t0 - D.perfMs) * 0.05; }
  };
  let spireTold = false;
  const spiresTold = new Set();   // ACTS: the later Keystones' spires, each told once a session
  function S_spireSeen() {
    if (!D.pos) return false;
    for (const S of D.list) {   // ACTS: every Keystone's spire (keystone_1's line as before)
      if (!S.spire || (S.id === 'keystone_1' ? spireTold : spiresTold.has(S.id)) || save.get(S.id).seen) continue;
      const w = S.spire.userData.world, dd = Math.hypot(w[0] - D.pos.x, w[1] - D.pos.y, w[2] - D.pos.z);
      if (dd < 4000 && dd > 400) {
        if (S.id === 'keystone_1') { spireTold = true; say(T().toast.spire); } else { spiresTold.add(S.id); say(actsText().spire(S.name)); }
        return true;
      }
    }
    return false;
  }
  if (body && body.update && !body.__dungeons) {
    body.__dungeons = true;
    const update0 = body.update;
    body.update = (io) => { update0(io); D.frame(io); };
  }

  // ---------- window.__dungeons (slice2common.md contract) ----------
  const v3 = (p) => ({ x: p[0], y: p[1], z: p[2] });
  const rec = (S) => ({
    id: S.id, kind: S.kind, name: S.name, pos: v3(S.entrance), entrance: v3(S.entrance), depth: +S.depth.toFixed(1),
    levels: new Set(S.L.rooms.map((r) => r.level)).size, rooms: S.L.rooms.length,
  });
  D.api = {
    list: () => D.list.map(rec),
    get: (id) => {
      const S = D.byId.get(id);
      if (!S) return null;
      const st = save.get(id);
      return { ...rec(S), centre: v3(S.w((S.bounds.x0 + S.bounds.x1) / 2, (S.bounds.y0 + S.bounds.y1) / 2, (S.bounds.z0 + S.bounds.z1) / 2)),
        carved: S.carved, inside: D.inside === S, boss: DM.BOSSES[S.kind] ? T().bosses[DM.BOSSES[S.kind].name] : null,
        state: { seen: st.seen, entered: st.entered, bossKilled: st.boss, relit: st.relit, heartTaken: st.taken, opened: st.opened.length, chests: st.chests.length, killed: st.killed.length, keys: st.keys.slice(), lift: st.lift },
        seals: S.L.seals.map((x) => x.word), spawns: S.spawns.length, chests: S.chests.length, traps: S.traps.length };
    },
    onEvent: (fn) => { if (typeof fn !== 'function') return () => {}; D.listeners.push(fn); return () => { D.listeners = D.listeners.filter((f) => f !== fn); }; },
    compassMarks: D.compassMarks,
    perf: () => ({ ms: +D.perfMs.toFixed(3), carved: D.list.filter((S) => S.carved).length, built: D.list.filter((S) => S.group).length, agents: D.list.reduce((s, S) => s + S.agents.size, 0), errors: D.errors }),
    // debugging and the smoke run
    _D: D,
    _open: (id, e) => { const S = D.byId.get(id); return S ? openDoor(S, e, 'key') : false; },
    _interact: (id, kind) => { const S = D.byId.get(id); const it = S && S.items.find((x) => x.kind === kind); return it ? interact(S, it) : false; },
    goTo: (id) => { const S = D.byId.get(id); if (!S || !D.pos) return false; const p = S.w(S.ramp.mouth[0], S.ramp.mouth[1] + DM.EYE + 0.3, S.ramp.mouth[2]); D.pos.set(p[0], p[1], p[2]); return true; },
    // ATLAS hook (see atlas.js, ATLAS.md): the atlas registers the dungeons of the provinces near you
    // (site: { id, kind, dir, seed, dIdx (op index, >= 200), tier, region, names }) and drops them when
    // far; a dungeon once carved stays (its ops are in the edits), so unregister keeps it.
    register: (site) => {
      if (!site || typeof site.id !== 'string' || !DM.KINDS[site.kind] || !Array.isArray(site.dir) || D.byId.has(site.id)) return false;
      D.extra.set(site.id, site);
      if (!D.sites) return true;   // prepared with the others once the waystation's dungeons are placed
      try { const S = prepare(site, site.dIdx); D.list.push(S); D.byId.set(S.id, S); return true; } catch (e) { D.errors++; D.lastError = e; return false; }
    },
    unregister: (id) => {
      const S = D.byId.get(id);
      if (!D.extra.has(id) || (S && (S.carved || D.inside === S))) return false;
      D.extra.delete(id);
      if (S) { despawnAll(S, true); unbuild(S); D.list = D.list.filter((x) => x !== S); D.byId.delete(id); }
      return true;
    },
    registered: () => [...D.extra.keys()],
    // ACTS (acts.js): the story's Keystones for planet fp, [{ id, kind, dir, seed, dist, idx }]; prepared now if the planet is up
    addSites: (fp, sites) => {
      if (!fp || !Array.isArray(sites)) return 0;
      D.story = { fp, sites: sites.filter((s) => s && typeof s.id === 'string' && isKS(s.kind) && Array.isArray(s.dir) && Number.isFinite(s.idx)) };
      return D.fp === fp && D.sites ? addExtra() : 0;
    },
    resetPlanet: () => { for (const S of D.list) { despawnAll(S, true); unbuild(S); if (S.spire) scene.remove(S.spire); } save.reset(); save.save(); D.fp = null; },
  };
  if (typeof window !== 'undefined') window.__dungeons = D.api;
  return D.api;
}
