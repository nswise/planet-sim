// ACTS (slice 3): the story's places in the running game. storymath.js decides
// where they are (pure), acts.data.js / acts.text.js hold acts 2 and 3 (quests,
// people, conversations, Codex: quests.js runs them), keystonemath.js the four
// later Keystones (dungeons.js carves and runs them). ACTS.md is the story.
//
// What it does:
//   - once per planet it snaps every STORY_PLACES entry (storyplaces.js) to dry,
//     flat land within its snapKm, one place a frame (a few ms each), then the
//     sites that hang off them (each Keystone's local contact, the Far Side
//     settlements, the Nailhead, the Heard host's camp); saved per planet
//     ('talveno-story-v1-<fp>'), so it never moves and costs nothing again;
//   - gives dungeons.js the four later Keystones (window.__dungeons.addSites):
//     they are carved and furnished near you like the first;
//   - builds the settlements of the story near you (within 900 m, gone beyond
//     1.4 km) from the game's own prefabs, a few pieces a frame, as quests.js
//     builds Stillwater Hold: authored objects ('fh:s:' ids, never in your save,
//     the builder cannot take them down): the Keystones' contacts' camps, the
//     Last Archive, Corwen's hut, the Heard host's camp, the ring of the
//     Nailhead with its vigil and the sealed shaft (a seal you can stand on);
//   - draws the Nailhead's pillar of dark light: one mesh pair (a dark core,
//     a faint violet fringe) 200 km tall, seen over the horizon from ~1,150 km
//     (a height h shows above the horizon to sqrt(2 R h): sqrt(2 x 3,390 km x
//     200 km) = 1,164 km), drawn only on the Far Side within 1,300 km, widened
//     with distance so it stays a few pixels wide;
//   - keeps the ending's ledger in the quest book (storymath.js ledger): flags
//     ks<n>_relit / ks<n>_plundered, heard_ever, ending_<id>; choices
//     relit_count, plundered_count (sided_with is set by the oaths); and
//     catches the Keystone quests up with what the dungeons already saw;
//   - world flags for the quests: near_archive (within 150 km of the Last
//     Archive), roads_lit_2 (two waystations of the Founder Roads relit,
//     window.__roads, guarded), far_side (on the hemisphere that never sees
//     the Eye);
//   - the Heard host fights you unless it knows you (acts.data.js hostFriendly);
//   - window.__story: places(), place(id) (the contract), plus site(name),
//     pos(id), placesNear(pos, r), flags(), ledger(), perf(), goTo(id) (debug).
//
// Hooks: wraps body.update (its frame runs right after the body's) and
// worldObjects.remove / undo (its pieces are not the player's). main.js: one
// import and one install line (ACTS hook). No new key.

import * as THREE from 'three';
import { R } from './planet.js';
import { STORY_PLACES, snapOne, deriveSites, CONTACT_LAYOUTS, archiveLayout, ARCHIVE_GROUPS, HERMIT_LAYOUT, HOSTCAMP_LAYOUT, NAILHEAD_LAYOUT, ledger, arcKm, STORY_VERSION } from './storymath.js';
import { siteDir, hashStr } from './holdmath.js';
import { KEYSTONE_OF_PLACE, STORY_DUNGEON_IDX } from './keystonemath.js';
import { HOST_PEOPLE, hostFriendly, LEDGER_KEYSTONES, TRUTHS } from './acts.data.js';
import { checkCond, textOf } from './questmath.js';
import { ACT_TEXT } from './acts.text.js';
import { choirStage } from './cant.js';
import { heardMeter } from './heard.js';

const KEY = (fp) => `talveno-story-v${STORY_VERSION}-${fp}`;
const ID_PREFIX = 'fh:s:';            // firsthour.js keeps 'fh:' ids out of the player's save
const BUILD_M = 900, UNBUILD_M = 1400;
const NEAR_ARCHIVE_KM = 150;
const BEAM_H = 200000;                // m: the pillar's height (see the header: seen to ~1,160 km)
const BEAM_KM = 1300;                 // drawn within this arc distance of the Nailhead
const HOST_FIGHT_M = 35;
const PIECES_PER_FRAME = 6;
// the Keystone quests (acts.data.js) by story place
const KQ = { keystone_2: 'ks_saal', keystone_3: 'ks_oumbra', keystone_4: 'ks_ithrax', keystone_5: 'ks_hollow' };
// what each site is built from
const SITE_LAYOUT = {
  contact_keystone_2: () => CONTACT_LAYOUTS.keystone_2, contact_keystone_3: () => CONTACT_LAYOUTS.keystone_3,
  contact_keystone_4: () => CONTACT_LAYOUTS.keystone_4, contact_keystone_5: () => CONTACT_LAYOUTS.keystone_5,
  archive: archiveLayout, hermit: () => HERMIT_LAYOUT, hostcamp: () => HOSTCAMP_LAYOUT,
  nailhead: () => [...NAILHEAD_LAYOUT, { prefab: 'story_shaft_seal', x: 0, z: 0, y: 0, yaw: 0, group: 'own', sink: 0.05 }],
};
const SITE_GROUPS = { archive: ARCHIVE_GROUPS };

export function installActs(d) {
  const { terrain, scene, worldObjects: wo, PREFABS, body, cant } = d;
  if (typeof window !== 'undefined' && window.__story) return window.__story;
  if (!terrain) return null;
  const storage = d.storage !== undefined ? d.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const W = () => (typeof window !== 'undefined' ? window : {});
  const A = {
    fp: null, gen: -1, layout: null, queue: [], snapped: null, perfMs: 0, errors: 0, lastError: null,
    registered: null, built: new Map(), pending: [], pos: new THREE.Vector3(), posCache: new Map(),
    flags: [], told: new Set(), beam: null, heardEver: false, litN: 0, roadsT: 0,
  };
  const lang = () => { const fe = W().__frontEnd; return (fe && fe.settings && fe.settings.lang) || 'en'; };
  const tx = (k, a) => textOf(ACT_TEXT, k, lang(), a);
  const say = (m) => { if (!m) return; if (body && body.toast) body.toast(m); };
  const quests = () => { const Q = W().__quests; return Q && Q.book ? Q : null; };
  const dungeons = () => { const D = W().__dungeons; return D && typeof D.get === 'function' ? D : null; };

  // ---------------------------------------------------------------- sampling the ground
  const tmpW = [0, 0];
  const sample = (u) => {
    if (terrain.shape && terrain.shape.heightWater) terrain.shape.heightWater(u[0], u[1], u[2], 2 * (terrain.finest || 0.5), tmpW);
    else terrain.groundWater(u[0], u[1], u[2], tmpW);
    return [tmpW[0], tmpW[1]];
  };
  const groundAt = (dir) => terrain.groundHeight(dir[0], dir[1], dir[2]);
  const vAt = (dir, h) => new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(R + h);
  const unit = (p) => { const l = Math.hypot(p.x, p.y, p.z) || 1; return [p.x / l, p.y / l, p.z / l]; };

  // ---------------------------------------------------------------- the planet's layout
  const okDir = (x) => Array.isArray(x) && x.length === 3 && x.every(Number.isFinite);
  function loadPlanet(fp) {
    dropAll();
    A.fp = fp; A.gen = terrain.gen; A.layout = null; A.snapped = null; A.queue = []; A.registered = null; A.posCache.clear(); A.flags = []; A.told.clear();
    try {
      const o = JSON.parse((storage && storage.getItem(KEY(fp))) || 'null');
      if (o && o.v === STORY_VERSION && o.snapped && o.sites && STORY_PLACES.every((p) => o.snapped[p.id] && okDir(o.snapped[p.id].dir))
        && Object.values(o.sites).every((s) => s && okDir(s.dir) && Number.isFinite(s.yaw))) { A.layout = o; return; }
    } catch { /* a bad save: snap again */ }
    A.snapped = {};
    A.queue = STORY_PLACES.slice();
  }
  function snapStep() {
    const p = A.queue.shift();
    if (p) { A.snapped[p.id] = snapOne(p, { seed: `${A.fp}|story`, sample, R }); return; }
    const sites = deriveSites(A.snapped, { seed: `${A.fp}|story`, sample, R });
    A.layout = { v: STORY_VERSION, snapped: A.snapped, sites };
    A.snapped = null;
    try { if (storage) storage.setItem(KEY(A.fp), JSON.stringify(A.layout)); } catch { /* full */ }
  }

  // ---------------------------------------------------------------- the later Keystones go to the dungeons
  function register() {
    const DG = dungeons();
    if (!DG || !DG.addSites || !A.layout || A.registered === A.fp) return;
    const sites = [];
    for (const [pid, kind] of Object.entries(KEYSTONE_OF_PLACE)) {
      const s = A.layout.snapped[pid];
      if (!s || !s.dry) continue;   // nothing dry to carve into: the quest still points at the place
      sites.push({ id: pid, kind, dir: s.dir, seed: hashStr(`${A.fp}|${pid}|vault`), dist: 0, idx: STORY_DUNGEON_IDX[pid] });
    }
    DG.addSites(A.fp, sites);
    A.registered = A.fp;
    A.posCache.clear();
  }

  // ---------------------------------------------------------------- places
  function siteOf(name) { return A.layout ? A.layout.sites[name] || null : null; }
  // a place id -> its point on the ground (THREE.Vector3, cached)
  function posOf(id) {
    if (!A.layout) return null;
    if (A.posCache.has(id)) return A.posCache.get(id);
    let v = null;
    if (KQ[id]) {
      const DG = dungeons(), g = DG ? DG.get(id) : null;
      if (g && g.entrance) v = new THREE.Vector3(g.entrance.x, g.entrance.y, g.entrance.z);
    }
    const key = id === 'shaft' ? 'nailhead' : id;
    if (!v) {
      const s = A.layout.sites[key] || A.layout.snapped[key];
      if (!s) return null;
      v = vAt(s.dir, groundAt(s.dir));
    }
    if (!KQ[id] || (v && dungeons() && dungeons().get(id))) A.posCache.set(id, v);   // a Keystone waits for its dungeon's real entrance
    return v;
  }
  function placesNear(p, r) {
    const out = [];
    if (!A.layout || !p) return out;
    for (const id of [...Object.keys(A.layout.sites), 'shaft']) { const v = posOf(id); if (v && v.distanceTo(p) < r) out.push(`story:${id}`); }
    return out;
  }
  function placeRec(id) {
    if (!A.layout) return null;
    const s = A.layout.snapped[id], st = A.layout.sites[id];
    const P = STORY_PLACES.find((x) => x.id === id);
    if (!s && !st) return null;
    const dir = (s || st).dir;
    return { id, name: P ? P.name : id, kind: P ? P.kind : id.startsWith('contact_') ? 'camp' : id, voice: P ? P.voice || null : null,
      dir: dir.slice(), km: s ? s.km : null, dry: s ? s.dry : true, flat: s ? s.flat : true };
  }

  // ---------------------------------------------------------------- building near you
  if (wo && !wo.__acts) {
    wo.__acts = true;
    const remove0 = wo.remove.bind(wo), undo0 = wo.undo.bind(wo);
    wo.remove = (id) => (typeof id === 'string' && id.startsWith(ID_PREFIX) && !allowRemove ? false : remove0(id));
    wo.undo = () => {
      const items = wo.items;
      if (items.length && items[items.length - 1].storyAuthored) {   // keep ours at the front: undo takes the player's last piece
        const a = items.filter((it) => it.storyAuthored), b = items.filter((it) => !it.storyAuthored);
        items.length = 0; items.push(...a, ...b);
      }
      return undo0();
    };
  }
  let allowRemove = false;
  // the shaft's seal: a ring of black stone, a disc you can stand on, a gold eye (an authored prefab)
  if (wo && wo.registerPrefab && PREFABS && !PREFABS.story_shaft_seal) {
    try {
      wo.registerPrefab({
        id: 'story_shaft_seal', name: 'The sealed shaft', category: 'Authored', clearRadius: 0, snapPoints: [],
        colliders: [{ type: 'box', min: [-6, 0, -6], max: [6, 0.35, 6], walkable: true }],
        build: () => {
          const g = new THREE.Group();
          const dark = new THREE.MeshStandardMaterial({ color: 0x15161b, roughness: 0.5, metalness: 0.3 });
          const gold = new THREE.MeshStandardMaterial({ color: 0xc8892e, emissive: 0x8a4a10, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.9 });
          const ring = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.7, 8, 40), dark); ring.rotation.x = Math.PI / 2; ring.position.y = 0.35; g.add(ring);
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.35, 40), dark); disc.position.y = 0.175; g.add(disc);
          const iris = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 6, 32), gold); iris.rotation.x = Math.PI / 2; iris.position.y = 0.37; g.add(iris);
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 10), gold); eye.scale.set(1, 0.18, 0.55); eye.position.y = 0.38; g.add(eye);
          for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; const r = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 2.4), gold); r.position.set(Math.sin(a) * 3.9, 0.36, Math.cos(a) * 3.9); r.rotation.y = a; g.add(r); }
          g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          return g;
        },
      });
    } catch (e) { A.errors++; A.lastError = e; }
  }
  function queueSite(name) {
    const site = siteOf(name), lay = SITE_LAYOUT[name];
    if (!site || !lay || !wo) return;
    const rec = { pieces: [], n: 0 };
    A.built.set(name, rec);
    const bases = {};
    for (const [g, pts] of Object.entries(SITE_GROUPS[name] || {})) {
      let lo = Infinity;
      for (const [x, z] of pts) lo = Math.min(lo, groundAt(siteDir(site, x, z, R)));
      bases[g] = lo - 0.05;
    }
    let i = 0;
    for (const p of lay()) {
      const prefab = p.prefab;
      if (!PREFABS || !PREFABS[prefab]) { i++; continue; }
      const dir = siteDir(site, p.x, p.z, R);
      const ground = p.group !== 'own' && bases[p.group] !== undefined ? bases[p.group] : groundAt(dir) - (p.sink || 0);
      A.pending.push({ name, prefab, pos: vAt(dir, ground + (p.y || 0)), yaw: site.yaw + (p.yaw || 0), id: `${ID_PREFIX}${name}:${i}` });
      rec.n++; i++;
    }
  }
  function placeSome(n) {
    let k = 0;
    while (A.pending.length && k++ < n) {
      const p = A.pending.shift(), rec = A.built.get(p.name);
      if (!rec) continue;
      const inst = wo.place(p.prefab, p.pos, p.yaw, { save: false, id: p.id });
      if (inst) { inst.storyAuthored = true; inst.authored = true; rec.pieces.push(inst); }
    }
    if (!A.pending.length && k) { if (wo.syncClearZones) wo.syncClearZones(); if (wo.onChange) wo.onChange(); }
  }
  function dropSite(name) {
    const rec = A.built.get(name);
    if (!rec) return;
    A.built.delete(name);
    for (let i = A.pending.length - 1; i >= 0; i--) if (A.pending[i].name === name) A.pending.splice(i, 1);
    const items = wo.items, mine = new Set(rec.pieces);
    for (let i = items.length - 1; i >= 0; i--) if (mine.has(items[i])) { if (wo.root) wo.root.remove(items[i].mesh); items.splice(i, 1); }
    if (wo.syncClearZones) wo.syncClearZones();
  }
  function dropAll() { for (const name of [...A.built.keys()]) dropSite(name); A.pending.length = 0; }
  function buildTick() {
    if (!A.layout || !wo) return;
    for (const name of Object.keys(SITE_LAYOUT)) {
      const s = siteOf(name);
      if (!s) continue;
      const v = vAt(s.dir, s.h || 0), dd = v.distanceTo(A.pos);
      const rec = A.built.get(name);
      if (rec && rec.pieces.length && !wo.items.includes(rec.pieces[0])) { dropSite(name); continue; }   // swept away (Clear all): again next second
      if (!rec && dd < BUILD_M) queueSite(name);
      else if (rec && dd > UNBUILD_M) dropSite(name);
    }
  }

  // ---------------------------------------------------------------- the pillar of dark light
  function makeBeam() {
    const geo = (alphaPow) => {
      const g = new THREE.CylinderGeometry(1, 1, 1, 16, 8, true);
      g.translate(0, 0.5, 0);
      const p = g.attributes.position, c = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) { const t = Math.min(1, Math.max(0, p.getY(i))); c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1; c[i * 4 + 3] = Math.pow(1 - t, alphaPow); }
      g.setAttribute('color', new THREE.BufferAttribute(c, 4));
      return g;
    };
    const core = new THREE.Mesh(geo(0.7), new THREE.MeshBasicMaterial({ color: 0x0a0612, vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const halo = new THREE.Mesh(geo(1.6), new THREE.MeshBasicMaterial({ color: 0x6a3cc0, vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    const g = new THREE.Group(); g.name = 'nailhead-pillar';
    g.add(core, halo);
    for (const m of [core, halo]) { m.frustumCulled = false; m.renderOrder = 2; }
    g.userData = { core, halo };
    g.visible = false;
    scene.add(g);
    return g;
  }
  const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
  function beamFrame() {
    const s = A.layout && A.layout.sites.nailhead;
    if (!s || !scene) return;
    const u = unit(A.pos);
    const km = arcKm(u, s.dir);
    if (km > BEAM_KM) { if (A.beam) A.beam.visible = false; return; }
    if (!A.beam) {
      A.beam = makeBeam();
      A.beamBase = vAt(s.dir, (s.h || 0) + 2.5);
      _d.set(s.dir[0], s.dir[1], s.dir[2]);
      A.beam.quaternion.copy(_q.setFromUnitVectors(_up, _d));
    }
    const b = A.beam, base = A.beamBase;
    const dist = base.distanceTo(A.pos);
    const r = Math.min(2600, Math.max(4, dist * 0.0018));   // ~3 px wide at any distance on a 1080p screen (65 deg)
    b.position.set(base.x - A.pos.x, base.y - A.pos.y, base.z - A.pos.z);
    b.userData.core.scale.set(r, BEAM_H, r);
    b.userData.halo.scale.set(r * 1.7, BEAM_H, r * 1.7);
    b.userData.core.visible = dist > r * 1.5 + 6;   // standing in it, only the fringe shows
    b.visible = true;
    if (!A.told.has('pillar') && km < 1000 && km > 2) { A.told.add('pillar'); say(tx('ui.story.pillar')); const Q = quests(); if (Q) Q.book.unlock('nailhead'); }
  }

  // ---------------------------------------------------------------- the quests: catch-up, the ledger, flags
  function litCount() {
    const RD = W().__roads;
    if (!RD) return 0;
    let n = 0;
    try {
      const net = typeof RD.network === 'function' ? RD.network() : null;
      const nodes = net ? (Array.isArray(net) ? net : Array.isArray(net.nodes) ? net.nodes : []) : [];
      for (const x of nodes) {
        const id = x && typeof x === 'object' ? x.id : x;
        if (!id || id === 'waystation_start') continue;
        if ((x && x.lit === true) || (typeof RD.lit === 'function' && RD.lit(id) === true)) n++;
      }
    } catch (e) { A.errors++; A.lastError = e; }
    return n;
  }
  function questTick(dt) {
    const Q = quests(), DG = dungeons();
    if (!Q) return;
    const book = Q.book;
    // the Keystone quests catch up with what their dungeons already saw (an event that came before the quest)
    if (DG) for (const [pid, qid] of Object.entries(KQ)) {
      if (book.state(qid) !== 'active') continue;
      const g = DG.get(pid);
      if (!g || !g.state) continue;
      const st = book.stage(qid), s = g.state, ev = (e) => Q.event({ type: 'dungeon', ev: e, id: pid, kind: g.kind, name: g.name });
      if (st === 'find' && s.seen) ev('discovered');
      else if ((st === 'contact' || st === 'enter') && s.entered) ev('entered');
      else if (st === 'boss' && s.bossKilled) ev('boss_killed');
      else if (st === 'heart') { if (s.relit) ev('keystone_relit'); else if (s.heartTaken) ev('relic_taken'); }
    }
    // the ledger
    const dgState = (id) => { const g = DG ? DG.get(id) : null; return g && g.state ? g.state : {}; };
    let relit = 0, plundered = 0;
    for (const k of LEDGER_KEYSTONES) {
      const s = dgState(k.id);
      if (s.relit && !book.flags[k.relit]) book.flag(k.relit);
      if (s.heartTaken && !book.flags[k.plundered]) book.flag(k.plundered);
      if (book.flags[k.relit]) relit++;
      if (book.flags[k.plundered]) plundered++;
    }
    if (choirStage(heardMeter.total).tier >= 3 && !book.flags.heard_ever) book.flag('heard_ever');
    const setChoice = (id, v) => { if (book.choices[id] !== v) { book.choices[id] = v; book.dirty = true; } };
    setChoice('relit_count', relit);
    setChoice('plundered_count', plundered);
    const L = ledger({
      relit, plundered, sidedWith: book.choices.sided_with, heardEver: !!book.flags.heard_ever,
      truths: TRUTHS.filter((t) => book.codex[t]).length, words: cant && cant.knownWords ? cant.knownWords.size : 0,
      hollowDone: book.state('ks_hollow') === 'done',
    });
    for (const [k, ok] of Object.entries(L.endings)) if (!!book.flags[`ending_${k}`] !== ok) book.flag(`ending_${k}`, ok);
    A.ledger = L;
    // world flags
    const f = [];
    const u = unit(A.pos);
    const arch = A.layout && A.layout.snapped.archive;
    if (arch && arcKm(u, arch.dir) < NEAR_ARCHIVE_KM) f.push('near_archive');
    A.roadsT -= dt;
    if (A.roadsT <= 0) { A.roadsT = 5; A.litN = litCount(); }
    if (A.litN >= 2) f.push('roads_lit_2');
    if (u[0] < 0) {   // the hemisphere that never sees Ithrax (the sub-Ithrax point is +X)
      f.push('far_side');
      if (!A.told.has('farside')) { A.told.add('farside'); if (book.unlock('farside')) say(tx('ui.story.farside')); }
    }
    A.flags = f;
    // the Heard host: it fights you unless it knows you
    const camp = posOf('hostcamp');
    if (camp && camp.distanceTo(A.pos) < 80) {
      const friendly = checkCond(hostFriendly, book.condCtx());
      const surv = !!(d.survival && d.survival.isSurvival && d.survival.isSurvival());
      for (const id of HOST_PEOPLE) {
        const n = Q.npcs && Q.npcs.get(id), a = n && n.a;
        if (!a || a.dead || friendly || !surv || a.pos.distanceTo(A.pos) > HOST_FIGHT_M) continue;
        if (!a.fac) a.fac = { rec: { phase: 'hostile', t: 0 }, cd: 3, lastBind: -1e9, fightSince: 0, warnedAt: -1e9, hurtAt: -1e9 };
        a.fac.attacked = true;
        const lw = d.livingWorld, now = lw && lw.minds && lw.minds.ctx ? lw.minds.ctx.now || 0 : 0;
        a.wpn = a.wpn || {}; if (!(a.wpn.hostileUntil > now)) a.wpn.hostileUntil = now + 60; a.wpn.fleeUntil = 0;
        if (!A.told.has('host')) { A.told.add('host'); say(tx('ui.story.hostHostile')); }
      }
      if (friendly && !A.told.has('hostOk')) { A.told.add('hostOk'); say(tx('ui.story.hostFriendly')); }
    }
  }

  // ---------------------------------------------------------------- the frame (right after body.update)
  let slowT = 0;
  function frame(io) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    try {
      const fp = terrain.fp;
      if (!fp || !terrain.ready || !io || !io.pos) return;
      if (fp !== A.fp || terrain.gen !== A.gen) loadPlanet(fp);
      A.pos.copy(io.pos);
      if (!A.layout) { snapStep(); return; }
      if (A.pending.length) placeSome(PIECES_PER_FRAME);
      beamFrame();
      slowT -= io.dt || 0.016;
      if (slowT > 0) return;
      const sdt = 1 - slowT;
      slowT = 1;
      register();
      buildTick();
      questTick(sdt);
    } catch (e) { A.errors++; A.lastError = e; }
    finally { if (typeof performance !== 'undefined') A.perfMs += (performance.now() - t0 - A.perfMs) * 0.05; }
  }
  if (body && body.update && !body.__acts) {
    body.__acts = true;
    const up0 = body.update;
    body.update = (io) => { const r = up0(io); frame(io); return r; };
  }

  // ---------------------------------------------------------------- window.__story
  const S = {
    places: () => (A.layout ? [...STORY_PLACES.map((p) => placeRec(p.id)), ...Object.keys(A.layout.sites).filter((k) => !A.layout.snapped[k]).map(placeRec)].filter(Boolean) : []),
    place: (id) => placeRec(id),
    site: (name) => siteOf(name),
    pos: (id) => posOf(id),
    placesNear,
    flags: () => A.flags,
    ledger: () => A.ledger || null,
    ready: () => !!A.layout,
    perf: () => ({ ms: +A.perfMs.toFixed(4), built: A.built.size, pending: A.pending.length, beam: !!(A.beam && A.beam.visible), errors: A.errors }),
    goTo: (id) => { const v = posOf(id); if (!v || !d.pos) return false; const l = v.length(); d.pos.copy(v).multiplyScalar((l + 1.8) / l); return true; },
    _A: A, _frame: frame,
  };
  if (typeof window !== 'undefined') window.__story = S;
  return S;
}
