// MODULAR BUILDING: wires the snap-together pieces (modular.js rules,
// modularpieces.js looks) into the World Builder (B) and the running world.
//
// What it adds, all by wrapping methods on the existing instances (no frame line):
//   - snapping: worldObjects.findSnap snaps a modular piece to the nearest free
//     socket of a placed piece within reach (modular.js findSnap); the turn is the
//     socket's, in 90 deg steps, chosen nearest the yaw you ask for (Q / E / wheel).
//     Snap off (R or the Snap button) places it free, as before; roofs placed free
//     turn in 45 deg steps.
//   - the ghost: green free, blue snapped, gold "upgrade", amber "would not stand
//     in Survival" (Creative only), red blocked (taken, or unsupported in Survival).
//   - placing: in Survival a piece must have a path of support to the ground
//     (modular.js ModGraph); Creative places anything (no support, no collapse).
//     Placing a higher tier of the same piece on a placed one upgrades it in place
//     and pays only the difference (modular.js upgradePay); the drawer's "Upgrade
//     aimed" button does the same for the piece under the crosshair.
//   - taking a piece away (X, right click, undo) in Survival: whatever it held up
//     falls as debris (bodies.js physics, the piece's own mesh riding each body),
//     and half its materials come back as salvage.
//   - drawing: placed static pieces are drawn instanced, one InstancedMesh per
//     piece kind and 2 km region (a draw call per material in it, however many are
//     placed); each placed item keeps an invisible stand-in for rays.
//   - shelter: under a modular roof or floor, the body's shelter is the room's
//     enclosure (modular.js roomShelter: roof alone 0.5, closed room 1).
//   - the drawer: a tier row, a line saying what the ghost will do, and the
//     upgrade button, in a section added to the World Builder drawer.
//   - saves: worldobjects.js already saves each piece (prefab id, place, yaw) per
//     planet; which ground pieces hang off a neighbour is saved beside it
//     ('planet-sim-modular-v1-<fp>'), read defensively (missing = on the ground).
//
// main.js: the import and one install line (marked MODULAR BUILDING).

import * as THREE from 'three';
import {
  PIECES, TIER, TIERS, prefabId, specOfPrefab, ModGraph, findSnap, checkPlacement, tangentFrame,
  toWorld, roomShelter, upgradePay, nextTier, isRoof, sidecarKey, encodeSidecar, decodeSidecar,
} from './modular.js';
import { MOD_RENDER, mergedPiece } from './modularpieces.js';
import { prefabCost, pay, refund, canAfford, costLine, planPayment, MATERIAL_NAMES, fmtKg } from './buildcost.js';
import { PhysicsWorld } from './bodies.js';
import { R } from './planet.js';

export const SALVAGE = 0.5;          // share of a collapsed piece's materials that comes back
const REGION_M = 2000;               // instancing regions (keeps float32 offsets small)
const DRAW_FAR = 12000;              // m: placed objects are hidden beyond this (as worldobjects.js does)
const MAX_DEBRIS = 24;
const DEBRIS_LIFE = 6;               // s before a fallen piece crumbles away
const TIER_KEY = 'planet-sim-modular-tier';
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

// ---------------------------------------------------------------- instanced drawing
class ModDrawer {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = 'modular-instanced';
    scene.add(this.root);
    this.groups = new Map();   // key -> { mesh, anchor, cap }
    this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.drawn = 0;
  }
  sync(items, prefabs) {
    const want = new Map();
    for (const it of items) {
      const def = prefabs[it.prefab];
      if (!def || !def.mod || PIECES[def.mod.type].dynamic) continue;
      const key = `${Math.floor(it.pos.x / REGION_M)},${Math.floor(it.pos.y / REGION_M)},${Math.floor(it.pos.z / REGION_M)}|${it.prefab}`;
      let l = want.get(key); if (!l) want.set(key, l = []); l.push(it);
    }
    for (const [key, g] of this.groups) if (!want.has(key)) { this.root.remove(g.mesh); g.mesh.dispose(); this.groups.delete(key); }
    this.drawn = 0;
    for (const [key, list] of want) {
      let g = this.groups.get(key);
      if (!g || g.cap < list.length) {
        if (g) { this.root.remove(g.mesh); g.mesh.dispose(); }
        const def = prefabs[list[0].prefab], mp = mergedPiece(def);
        let cap = 8; while (cap < list.length) cap *= 2;
        const mesh = new THREE.InstancedMesh(mp.geo, mp.mats, cap);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = true;
        g = { mesh, anchor: list[0].pos.clone(), cap };
        this.groups.set(key, g);
        this.root.add(mesh);
      }
      const m = this._m, p = this._p, s = this._s;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        p.set(it.pos.x - g.anchor.x, it.pos.y - g.anchor.y, it.pos.z - g.anchor.z);
        s.setScalar(it.scale || 1);
        m.compose(p, it.quat, s);
        g.mesh.setMatrixAt(i, m);
      }
      g.mesh.count = list.length;
      g.mesh.instanceMatrix.needsUpdate = true;
      g.mesh.computeBoundingSphere();
      this.drawn += list.length;
    }
  }
  update(cam) {
    for (const g of this.groups.values()) {
      const dx = g.anchor.x - cam.x, dy = g.anchor.y - cam.y, dz = g.anchor.z - cam.z;
      g.mesh.position.set(dx, dy, dz);
      g.mesh.visible = dx * dx + dy * dy + dz * dz < (DRAW_FAR + REGION_M) ** 2;
    }
  }
  // draw calls if every region were in view: one per material group per InstancedMesh
  drawCalls() { let n = 0; for (const g of this.groups.values()) n += g.mesh.geometry.groups.length || 1; return n; }
}

// ---------------------------------------------------------------- falling debris
class Debris {
  constructor(scene, env) {
    this.root = new THREE.Group();
    this.root.name = 'modular-debris';
    scene.add(this.root);
    this.world = env ? new PhysicsWorld(env) : null;
    this.list = [];
    this._q = new THREE.Quaternion();
  }
  get count() { return this.list.length; }
  spawn(inst, def, kg) {
    if (!this.world || this.list.length >= MAX_DEBRIS) return false;
    const mp = mergedPiece(def);
    const F = { r: [inst.right.x, inst.right.y, inst.right.z], u: [inst.up.x, inst.up.y, inst.up.z], f: [inst.fwd.x, inst.fwd.y, inst.fwd.z] };
    const c = toWorld(inst.pos, F, mp.center[0], mp.center[1], mp.center[2]);
    const V = Math.max(0.05, mp.size[0] * mp.size[1] * mp.size[2]);
    const r = Math.min(1.0, Math.max(0.3, Math.cbrt(V) / 2));
    const m = Math.max(20, kg || 500);
    const rho = Math.min(20000, Math.max(200, m / ((4 / 3) * Math.PI * r ** 3)));
    const kick = () => (Math.random() - 0.5) * 1.2;
    const body = this.world.spawnBody({
      kind: 'boulder', radius: r, density: rho, pos: { x: c[0], y: c[1], z: c[2] },
      vel: { x: F.r[0] * kick() + F.f[0] * kick(), y: F.r[1] * kick() + F.f[1] * kick(), z: F.r[2] * kick() + F.f[2] * kick() },
      spin: { x: kick() * 2, y: kick() * 2, z: kick() * 2 },
    });
    const holder = new THREE.Group();
    const mesh = new THREE.Mesh(mp.geo, mp.mats);
    mesh.position.set(-mp.center[0], -mp.center[1], -mp.center[2]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    holder.add(mesh);
    this.root.add(holder);
    this.list.push({ body, holder, quat: inst.quat.clone(), t: 0, fade: 0 });
    return true;
  }
  step(env, cam, dt, frameBefore) {
    if (!this.list.length || !this.world) return;
    if (env.frame === frameBefore) env.beginFrame(cam);   // the props did not refresh the near ground this frame
    this.world.anchor = cam;
    this.world.step(dt);
    const q = this._q;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i], b = d.body;
      d.t += dt;
      if (!d.fade && (d.t > DEBRIS_LIFE || (!b.awake && d.t > 1.5) || b.dead)) d.fade = 0.001;
      if (d.fade) d.fade += dt;
      const k = d.fade ? Math.max(0, 1 - d.fade / 0.8) : 1;
      if (k <= 0) { this.root.remove(d.holder); if (!b.dead) this.world.remove(b); this.list.splice(i, 1); continue; }
      d.holder.position.set(b.x - cam.x, b.y - cam.y, b.z - cam.z);
      q.set(b.q[0], b.q[1], b.q[2], b.q[3]).multiply(d.quat);
      d.holder.quaternion.copy(q);
      d.holder.scale.setScalar(0.92 * k);
    }
  }
}

// ---------------------------------------------------------------- install
// d: { scene, $, worldObjects, PREFABS, survival, body, props, terrain, dig, pos, F }
export function installModular(d) {
  const { scene, worldObjects: wo, PREFABS } = d;
  const $ = d.$ || ((id) => (typeof document !== 'undefined' ? document.getElementById(id) : null));
  if (wo.__modular) return wo.__modular;
  const pack = d.dig && d.dig.pack;
  const isSurvival = () => !!(d.survival && d.survival.isSurvival && d.survival.isSurvival());
  const M = {
    tier: 'timber', graph: new ModGraph(), dirty: true, hang: new Set(), ghost: null, stats: { ms: 0, graphMs: 0, pieces: 0, drawCalls: 0 },
    drawer: new ModDrawer(scene), debris: new Debris(scene, d.props && d.props.env),
  };
  wo.__modular = M;
  MOD_RENDER.instanced = true;
  try { const t = store() && store().getItem(TIER_KEY); if (t && TIER[t]) M.tier = t; } catch { /* no storage */ }
  showTier(M.tier);

  const markDirty = () => { M.dirty = true; M.drawDirty = true; };
  const ensureGraph = () => {
    if (!M.dirty) return M.graph;
    const t0 = performance.now();
    M.graph.rebuild(wo.items, (id) => !M.hang.has(id));
    M.dirty = false;
    M.stats.graphMs = performance.now() - t0;
    M.stats.pieces = M.graph.nodes.size;
    return M.graph;
  };
  M.ensureGraph = ensureGraph;
  // height (m) of a piece's base over the analytic ground (null when the terrain cannot say)
  const groundGapAt = (p) => {
    const t = d.terrain;
    if (!t || !t.groundHeight) return null;
    const l = Math.hypot(p.x, p.y, p.z) || 1;
    const gh = t.groundHeight(p.x / l, p.y / l, p.z / l);
    return Number.isFinite(gh) ? l - R - gh : null;
  };
  const checkOpts = (pos) => ({ survival: isSurvival(), groundGap: () => groundGapAt(pos) });
  const status = (s) => { const e = $('modStatus'); if (e) e.textContent = s; const b = $('buildStatus'); if (b && s) b.textContent = s; };
  const loadSidecar = () => { try { M.hang = decodeSidecar(store() && wo.fp ? store().getItem(sidecarKey(wo.fp)) : null); } catch { M.hang = new Set(); } markDirty(); };
  const saveSidecar = () => { try { if (store() && wo.fp) store().setItem(sidecarKey(wo.fp), encodeSidecar(M.hang)); } catch { /* full */ } };

  // ---------------- snapping and the ghost
  const find0 = wo.findSnap.bind(wo);
  const snapPos = new THREE.Vector3();
  wo.findSnap = (prefab, aimPos, userYaw, snapEnabled = true) => {
    const def = PREFABS[prefab];
    if (!def || !def.mod) { M.ghost = null; return find0(prefab, aimPos, userYaw, snapEnabled); }
    const t0 = performance.now();
    const g = ensureGraph();
    const { type, tier } = def.mod;
    const s = snapEnabled ? findSnap(type, tier, aimPos, userYaw, g, { eye: d.pos }) : null;
    let yaw = userYaw, snapped = false;
    if (s) {
      snapPos.set(s.pos.x, s.pos.y, s.pos.z); yaw = s.yaw; snapped = true;
      if (PIECES[type].follow) {   // fences and palisades follow the ground
        const gap = groundGapAt(snapPos);
        if (gap !== null) snapPos.multiplyScalar((snapPos.length() - gap) / snapPos.length());
      }
    } else {
      snapPos.copy(aimPos);
      if (isRoof(type)) yaw = Math.round(userYaw / (Math.PI / 4)) * (Math.PI / 4);
    }
    const chk = checkPlacement(type, tier, snapPos, yaw, g, checkOpts(snapPos));
    M.ghost = { prefab, ok: chk.ok, why: chk.why, s: chk.s, upgrade: chk.upgrade || null, snapped };
    showGhostLine(def);
    M.stats.snapMs = performance.now() - t0;
    return { pos: snapPos, yaw, snapped };
  };
  const GHOST = {};
  const ghostMat = (hex, op) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: op, depthWrite: false });
  const setGhost0 = wo.setGhost.bind(wo);
  wo.setGhost = (prefab, pos, yaw, snapped = false) => {
    setGhost0(prefab, pos, yaw, snapped);
    const gs = M.ghost;
    if (!prefab || !wo.ghost || !gs || gs.prefab !== prefab) return;
    let want = null;
    if (!gs.ok) want = GHOST.bad || (GHOST.bad = ghostMat(0xef4444, 0.5));
    else if (gs.upgrade) want = GHOST.up || (GHOST.up = ghostMat(0xfacc15, 0.5));
    else if (!(gs.s > 1e-9)) want = GHOST.weak || (GHOST.weak = ghostMat(0xf59e0b, 0.42));
    if (!want) return;   // worldobjects.js's own green / blue
    wo.ghost.traverse((o) => { if (o.isMesh && o.material !== want) o.material = want; });
    wo.snapped = null;   // so its own colour comes back when the state does
  };
  let lastLine = '';
  function showGhostLine(def) {
    const gs = M.ghost;
    let s;
    if (!gs.ok) s = gs.why === 'taken' ? 'Taken: something already stands there.' : gs.why.startsWith('already') ? `Already ${gs.why.slice(8)} there: pick a higher tier to upgrade.` : 'Nothing holds it up here: it needs a foundation, wall, pillar or beam under it.';
    else if (gs.upgrade) {
      const from = gs.upgrade.tier, to = def.mod.tier;
      s = `Upgrade ${TIER[from].short} → ${TIER[to].short}: ${isSurvival() ? 'pays the difference' : 'free in Creative'}.`;
    } else if (!(gs.s > 1e-9)) s = 'Creative: it would not stand in Survival.';
    else s = `${gs.snapped ? 'Snapped' : 'Free'} · support ${Math.round(gs.s * 100)} %`;
    if (s !== lastLine) { lastLine = s; const e = $('modStatus'); if (e) e.textContent = s; }
  }

  // ---------------- placing, upgrading, removing
  const place1 = wo.place.bind(wo), remove1 = wo.remove.bind(wo), clear1 = wo.clearAll.bind(wo);
  const hasModParts = (def) => Array.isArray(def.parts) && def.parts.some((p) => PREFABS[p.prefab] && PREFABS[p.prefab].mod);
  wo.place = (id, pos, yaw = 0, opts = {}) => {
    const def = PREFABS[id];
    if (def && hasModParts(def)) return placeExploded(def, pos, yaw, opts);
    if (!def || !def.mod || (opts && opts.save === false)) { const inst = place1(id, pos, yaw, opts); if (inst) markDirty(); return inst; }
    const g = ensureGraph();
    const { type, tier } = def.mod;
    const chk = checkPlacement(type, tier, pos, yaw, g, checkOpts(pos));
    if (chk.upgrade) return upgrade(chk.upgrade.id, id);
    if (!chk.ok) { status(chk.why === 'unsupported' ? `${def.name}: nothing holds it up there.` : `${def.name}: that place is taken.`); return null; }
    const inst = place1(id, pos, yaw, opts);
    if (inst) {
      if (PIECES[type].ground && !chk.ground) { M.hang.add(inst.id); saveSidecar(); }
      markDirty();
    }
    return inst;
  };
  // a blueprint holding modular pieces is laid piece by piece (each one is then a
  // normal piece: support, upgrades, collapse); in Survival it must be affordable whole
  function placeExploded(def, pos, yaw, opts) {
    const free = opts && opts.save === false;
    if (!free && isSurvival() && pack && !canAfford(pack, prefabCost(def.id, PREFABS))) {
      const plan = planPayment(pack.items, prefabCost(def.id, PREFABS));
      status(`Not enough for ${def.name}: short ${Object.entries(plan.short).map(([m, kg]) => `${fmtKg(kg)} ${MATERIAL_NAMES[m] || m}`).join(', ')}`);
      return null;
    }
    const F = tangentFrame(pos, yaw);
    let first = null;
    for (const pt of def.parts) {
      const w = toWorld(pos, F, pt.pos[0], pt.pos[1], pt.pos[2]);
      const isMod = PREFABS[pt.prefab] && PREFABS[pt.prefab].mod;
      const p = new THREE.Vector3(w[0], w[1], w[2]);
      const inst = place1(pt.prefab, p, yaw + (pt.yaw || 0), { scale: isMod ? 1 : pt.scale || 1, save: free ? false : undefined });
      if (!inst) continue;
      if (isMod && PIECES[isMod.type].ground) {
        const gap = groundGapAt(p), gr = PIECES[isMod.type].ground;
        if (gap !== null && (gap < gr[0] || gap > gr[1])) M.hang.add(inst.id);
      }
      first = first || inst;
    }
    markDirty(); saveSidecar();
    return first;
  }
  // replace a placed piece by another tier of it, in place, paying the difference
  function upgrade(id, newPrefab) {
    const idx = wo.items.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    const it = wo.items[idx];
    const def = PREFABS[newPrefab];
    const ledger = d.survival && d.survival.ledger;
    const old = ledger ? ledger.take(it.id) : null;   // out of the ledger, so the swap refunds nothing
    let receipt = old;                                 // Creative: the piece keeps what it paid
    const surv = isSurvival() && ledger && pack;
    if (surv) {
      receipt = upgradePay(pack, old, prefabCost(newPrefab, PREFABS), { pay, refund });
      if (!receipt) {
        if (old) ledger.set(it.id, old);
        const plan = planPayment(pack.items, prefabCost(newPrefab, PREFABS));
        status(`Not enough to upgrade to ${def.name}: short ${Object.entries(plan.short).map(([m, kg]) => `${fmtKg(kg)} ${MATERIAL_NAMES[m] || m}`).join(', ')}`);
        return null;
      }
    }
    const pos = it.pos.clone(), yaw = it.yaw, scale = it.scale;
    remove1(id);                      // its receipt is out of the ledger: nothing refunded twice
    const inst = place1(newPrefab, pos, yaw, { save: false, id, scale });
    if (!inst) return null;
    const j = wo.items.indexOf(inst);
    if (j >= 0 && j !== idx) { wo.items.splice(j, 1); wo.items.splice(Math.min(idx, wo.items.length), 0, inst); }
    if (receipt && ledger) ledger.set(inst.id, receipt);
    wo.syncClearZones(); wo.save(); if (wo.onChange) wo.onChange();
    markDirty();
    status(`Upgraded to ${def.name}${surv ? '' : ' (Creative: free)'}.`);
    if (d.dig && d.dig.renderDrawer) d.dig.renderDrawer();
    return inst;
  }
  M.upgrade = upgrade;
  let collapsing = false;
  wo.remove = (id) => {
    let falling = [];
    if (!collapsing && isSurvival()) {
      const g = ensureGraph();
      if (g.nodes.has(id)) falling = g.wouldFall([id]).filter((x) => g.nodes.get(x).s > 1e-9);
    }
    const ok = remove1(id);
    if (!ok) return ok;
    if (M.hang.delete(id)) saveSidecar();
    markDirty();
    if (falling.length) collapse(falling);
    return ok;
  };
  function collapse(ids) {
    collapsing = true;
    let kg = 0, shown = 0;
    try {
      for (const id of ids) {
        const it = wo.items.find((x) => x.id === id);
        if (!it) continue;
        const rc = d.survival && d.survival.ledger ? d.survival.ledger.take(id) : null;
        const mass = rc ? rc.reduce((s, r) => s + r.kg, 0) : Object.values(prefabCost(it.prefab, PREFABS)).reduce((a, b) => a + b, 0);
        if (rc && pack) kg += refund(pack, rc, SALVAGE);
        if (M.debris.spawn(it, PREFABS[it.prefab], mass)) shown++;
        remove1(id);
        M.hang.delete(id);
      }
    } finally { collapsing = false; }
    saveSidecar();
    markDirty();
    status(`${ids.length} piece${ids.length > 1 ? 's' : ''} fell${kg > 0 ? `: ${fmtKg(kg)} salvaged (${Math.round(SALVAGE * 100)} %)` : ''}.`);
    if (d.dig && d.dig.renderDrawer) d.dig.renderDrawer();
  }
  wo.clearAll = (persist = true) => {
    const r = clear1(persist);
    M.hang.clear();
    if (persist) saveSidecar();
    markDirty();
    return r;
  };
  const load1 = wo.loadForPlanet.bind(wo);
  wo.loadForPlanet = async (fp) => { const r = await load1(fp); loadSidecar(); return r; };
  if (wo.fp) loadSidecar();

  // ---------------- each frame (inside worldObjects.update and props.update)
  const update1 = wo.update.bind(wo);
  wo.update = (cam, dt) => {
    const r = update1(cam, dt);
    const t0 = performance.now();
    if (M.drawDirty) { M.drawDirty = false; M.drawer.sync(wo.items, PREFABS); M.stats.drawCalls = M.drawer.drawCalls(); }
    M.drawer.update(cam);
    M.stats.ms = performance.now() - t0;
    return r;
  };
  if (d.props && d.props.update && d.props.env) {
    const pu0 = d.props.update.bind(d.props);
    d.props.update = (ctx) => {
      const f0 = d.props.env.frame;
      const r = pu0(ctx);
      if (M.debris.count && ctx && ctx.pos && d.terrain && d.terrain.ready) M.debris.step(d.props.env, ctx.pos, ctx.dt || 0.016, f0);
      return r;
    };
  }

  // ---------------- shelter: modular rooms (wraps body.update; 4 times a second)
  if (d.body && d.body.update) {
    const bu0 = d.body.update;
    let t = 1, last = { value: 0, cover: false };
    d.body.update = (io) => {
      if (io && io.pos) {
        t += io.dt || 0;
        if (t >= 0.25) {
          t = 0;
          const near = wo.near(io.pos, 20);
          last = near.length ? roomShelter(near, io.pos) : { value: 0, cover: false };
          M.shelter = last;
        }
        if (last.cover) io.shelter = Math.max(io.cave || 0, last.value);
      }
      return bu0(io);
    };
  }

  // ---------------- the drawer: tiers, the ghost's line, upgrade aimed
  function showTier(tier) {
    for (const def of Object.values(PREFABS)) if (def.mod) def.category = def.mod.tier === tier ? 'Modular' : 'Modular-other';
  }
  function setTier(tier) {
    if (!TIER[tier]) return;
    const pal = $('buildPalette');
    let type = null;
    if (pal) {
      const act = pal.querySelector('button.active');
      const name = act && act.firstChild && act.firstChild.nodeType === 3 ? act.firstChild.nodeValue : null;
      const def = name && Object.values(PREFABS).find((x) => x.mod && x.name === name);
      if (def) type = def.mod.type;
    }
    M.tier = tier;
    try { if (store()) store().setItem(TIER_KEY, tier); } catch { /* full */ }
    showTier(tier);
    if (wo.onRegistry) wo.onRegistry();
    if (type && pal) {
      const want = PREFABS[prefabId(type, tier)].name;
      for (const b of pal.querySelectorAll('button')) {
        const nm = b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.nodeValue : b.textContent;
        if (nm === want) { b.click(); break; }
      }
    }
    renderUi();
  }
  M.setTier = setTier;
  function aimedItem() {
    if (!d.F) return null;
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 0), d.F, 0.5, 42);
    const hits = ray.intersectObjects(wo.items.map((it) => it.mesh), true);
    for (const h of hits) {
      const id = h.object.userData.worldObjectId;
      const it = id && wo.items.find((x) => x.id === id);
      if (it) return it;
    }
    return null;
  }
  function upgradeAimed() {
    const it = aimedItem();
    const def = it && PREFABS[it.prefab];
    if (!def || !def.mod) { status('Aim at a modular piece first.'); return; }
    const nt = nextTier(def.mod.tier);
    if (!nt) { status(`${def.name} is already the highest tier.`); return; }
    if (isSurvival()) {
      const add = Object.entries(prefabCost(prefabId(def.mod.type, nt), PREFABS)).filter(([, kg]) => kg > 0);
      if (!add.length) return;
    }
    upgrade(it.id, prefabId(def.mod.type, nt));
  }
  let uiEl = null;
  function ensureUi() {
    if (uiEl || typeof document === 'undefined') return uiEl;
    const pal = $('buildPalette');
    if (!pal || !pal.parentNode) return null;
    uiEl = document.createElement('div');
    uiEl.id = 'modBuild';   // MODULAR BUILDING section of the World Builder drawer
    uiEl.style.cssText = 'margin:8px 0 6px;padding:6px 0;border-top:1px solid #39404d;border-bottom:1px solid #39404d;font-size:11px';
    pal.parentNode.insertBefore(uiEl, pal);
    const cats = $('buildCats');
    if (cats && typeof MutationObserver !== 'undefined') new MutationObserver(() => renderUi()).observe(cats, { childList: true, subtree: true, attributes: true });
    return uiEl;
  }
  function renderUi() {
    const el = ensureUi();
    if (!el) return;
    const cats = $('buildCats');
    const act = cats && cats.querySelector('button.active');
    el.style.display = act && act.textContent === 'Modular' ? '' : 'none';
    if (el.style.display === 'none') return;
    const T = TIER[M.tier];
    el.innerHTML = '<div style="opacity:0.7;margin-bottom:3px">Tier · snaps to sockets; R frees it</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:3px">'
      + TIERS.map((t) => `<button data-tier="${t.id}" title="${t.name}: stands ${Math.ceil(1 / t.vert - 1e-9) - 1} walls high, reaches ${Math.max(0, Math.floor((1 - 2 * t.vert) / t.span))} bays past a wall" style="font-size:10.5px;padding:2px 6px${t.id === M.tier ? ';outline:1px solid #c8924a' : ''}">${t.short}</button>`).join('')
      + '</div>'
      + `<div id="modStatus" style="margin-top:4px;opacity:0.85;min-height:14px">${lastLine || T.name}</div>`
      + '<button id="modUpgrade" style="margin-top:3px;font-size:10.5px;padding:2px 6px" title="The piece under the crosshair goes up one tier (Survival: pays the difference)">Upgrade aimed piece</button>';
    for (const b of el.querySelectorAll('button[data-tier]')) b.onclick = (e) => { e.stopPropagation(); setTier(b.dataset.tier); };
    const up = el.querySelector('#modUpgrade');
    if (up) up.onclick = (e) => { e.stopPropagation(); upgradeAimed(); };
  }
  if (typeof document !== 'undefined') {
    const reg0 = wo.onRegistry;
    wo.onRegistry = () => { if (reg0) reg0(); renderUi(); };
    renderUi();
  }
  M.costLineOf = (prefab) => costLine(prefabCost(prefab, PREFABS), 3);
  if (typeof window !== 'undefined') window.__modular = M;
  return M;
}
