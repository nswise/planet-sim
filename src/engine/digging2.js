// DIG: real-time digging, packing earth and felling (dig mode, V), tools 1-5 and
// the pack drawer (I). main.js keeps only thin calls into this (its "DIG hook").
//
// How it works:
//   - Holding F / left mouse on the ground does real work: the tool's real rate
//     for the mineral being cut (digrates.js, m3/h from ILO and handbook labour
//     figures) adds up as "credit". The hole grows in small steps under the spot
//     first aimed at: a chain of nested spheres (digrates.js stepSphere), one
//     ModifyTerrain op each time the credit covers the next step (at least 4 cm
//     deeper, never more often than every 0.35 s). The worker measures what each
//     op really removed; that is what is paid for and what goes in the pack, so
//     pace and pack follow the real volume even on slopes.
//   - Holding R / right mouse packs earth from the pack into a mound the same way.
//   - Aiming at a trunk with an axe (4) or the Earth Rite (5) fells it in real
//     time (10 min for a 30 cm trunk with an axe); the work done on each tree is
//     kept while you look away. Digging under roots still topples trees
//     (main.js modifyTerrainWithPhysics, once a hole is 25 cm deep).
//   - ORES: aiming at an ore outcrop (a veined boulder, a crystal cluster, a
//     lump of star-iron; rocks.js) with a pick (3) or the rite chips it away in
//     real time (digrates.js chipRateM3h); each chip puts its ore in the pack
//     and shrinks the outcrop (outcrops.js outcropLedger, saved per planet).
//   - ORES: picks have tiers (digrates.js MIN_TIER: "Needs a star-iron pick");
//     key 3 takes the pick chosen in the pack drawer, which also lists the
//     Warded Gauntlets (gloamstone yields nothing without them) and the Gloam
//     Lens (gloamlens.js). Debug: URL #kit=all, or __moon.dig.grant(id).
// Note: the ground is meshed from 0.5 m voxels, so the first ~15 cm of a hole
// barely shows on the mesh; the HUD shows the depth and the litres moved.

import * as THREE from 'three';
import { NEAR_LEVEL } from './lod.js';
import { WalkRay } from './walkcast.js'; // PERF hook (walkcast.js): bucketed ground raycasts
import { MINERALS, MineralId } from './minerals.js';
import {
  TOOLS, toolById, digRateM3h, packRateM3h, cannotDigReason, fellSeconds, trunkDiameter, timberFromTree,
  HOLE, MOUND, stepSphere, stepRadius, nextStep, litresPerMin, fmtDuration,
  setDigSpeedMultiplier, getDigSpeedMultiplier, addDigBuff, removeDigBuff, buffMul,
  PICKS, GEAR, pickById, needsGauntlets, chipRateM3h, baseDigRate,
  getRiteMultiplier, // GLOAM hook: the rite's strength follows the local Gloam
  BASIC_TOOLS, // BODY: the Stone Axe and the Wooden Spade
} from './digrates.js';
import { Pack, fmtMass, carryComfortKg } from './pack.js';   // RPG STATS hook: carryComfortKg (carry_kg)
import { OUTCROP, outcropLedger, outcropVolume, chipVolume } from './outcrops.js';   // ORES
import { PER, R_MINERAL } from './rockplace.js';
import { GloamLens } from './gloamlens.js';

const OP_GAP_MS = 350;     // at most one terrain op this often
const AIM_GAP_MS = 50;     // aim (raycast + tree search) at 20 Hz
const SAVE_GAP_MS = 2000;  // pack saved at most this often
const REACH = 6.5;         // metres

export class DigController {
  // deps: { terrain, fallingTrees, modifyWithPhysics(c, r, op, fill), modifyRaw(c, r, op, fill), $ }
  constructor(deps) {
    this.d = deps;
    this.tools = TOOLS;
    this.tool = TOOLS[0];
    this.pack = new Pack();
    this.active = false;
    this.drawerOpen = false;
    this.hole = null;          // { mode: 'dig'|'pack', S, U, d, credit }
    this.busy = false;
    this.lastOp = 0;
    this.lastSave = 0;
    this.felling = new Map();  // tree key -> fraction done
    this.aim = { t: -1e9, tree: null, ground: null, mode: -1 };
    this.ray = new WalkRay(); // PERF hook: same answers as THREE.Raycaster on the ground chunks, much faster
    this.hitPos = new THREE.Vector3();
    this.mnCache = { key: '', mn: 1 };
    // the buffs hook, for spells, potions and better tools later
    this.setDigSpeedMultiplier = setDigSpeedMultiplier;
    this.getDigSpeedMultiplier = getDigSpeedMultiplier;
    this.addDigBuff = addDigBuff;
    this.removeDigBuff = removeDigBuff;
    // ORES: the pick key 3 takes, the outcrop being chipped, the lens
    this.pickId = 'iron_pick';
    this.chip = null;          // { key, credit }
    this.ledger = outcropLedger;
    this.lens = null;
    this.lastWarn = 0;
  }
  // ---------- ORES: equipment ----------
  // The best pick owned (by tier).
  bestPick() { let b = null; for (const p of PICKS) if (this.pack.owns(p.id)) b = p; return b || PICKS[0]; }
  // Give equipment (an id from digrates.js EQUIPMENT, or 'all'): debug and,
  // later, crafting. A better pick is taken up at once.
  grant(id) {
    const added = this.pack.grant(id);
    const best = this.bestPick();
    if (added.includes(best.id)) { this.pickId = best.id; if (this.tool.pick) this.tool = best; }
    this.renderDrawer();
    return added;
  }
  // #kit=all or #kit=steel_pick,gauntlets in the page's address
  grantFromHash() {
    const h = typeof location !== 'undefined' ? location.hash || '' : '';
    const m = /(?:^#|&)kit=([\w,]+)/.exec(h);
    if (m) for (const id of m[1].split(',')) this.grant(id);
  }
  setLens(on) {
    if (on && !this.pack.owns('lens')) { this.toast('You have no Gloam Lens'); return; }
    if (!this.lens && on) this.lens = new GloamLens(this.d.terrain && this.d.terrain.scene);
    if (this.lens) this.lens.setOn(on);
    this.renderDrawer();
  }

  // ---------- UI ----------
  $(id) { return this.d.$ ? this.d.$(id) : null; }
  setText(id, s) { const e = this.$(id); if (e && e.textContent !== s) e.textContent = s; }
  setFill(f) { const e = this.$('digFill'); if (e) e.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`; }
  toast(s) { this.setText('digToast', s); }

  selectTool(idOrIdx) {
    let t = typeof idOrIdx === 'number' ? TOOLS[idOrIdx] : toolById(idOrIdx);
    if (!t) return;
    // ORES: key 3 (and the Stone Pickaxe button) takes the pick chosen in the drawer
    if (t.id === 'pickaxe' && typeof idOrIdx === 'number') t = pickById(this.pickId) || this.bestPick();
    // BODY: keys 2 and 4 take the Wooden Spade or the Stone Axe when the iron ones are not owned
    if (!this.pack.owns(t.id)) { const b = BASIC_TOOLS.find((x) => x.base === t.id && this.pack.owns(x.id)); if (b) t = b; }
    if (!this.pack.owns(t.id)) { this.toast(`You do not have the ${t.name} yet`); return; }
    if (t.pick) this.pickId = t.id;
    this.tool = t;
    this.renderDrawer();
    if (this.active) this.toast(`Equipped ${t.name}${t.magic ? ` (draws on the Gloam here: x${Math.round(getRiteMultiplier())} digging and felling)` : ''}`);
  }
  setActive(on) {
    this.active = !!on;
    this.setFill(0);
    if (on) this.toast('Hold left mouse (or F) to dig or fell · hold right mouse (or R) to pack earth from your pack');
  }
  renderDrawer(open) {
    if (open !== undefined) this.drawerOpen = !!open;
    this.setText('activeToolLbl', this.tool.name);
    const grid = this.$('toolGrid');
    if (grid) {
      grid.innerHTML = '';
      for (const tl0 of TOOLS) {
        let tl = tl0.id === 'pickaxe' ? pickById(this.pickId) || tl0 : tl0;   // ORES: key 3 is the chosen pick
        if (!this.pack.owns(tl.id)) tl = BASIC_TOOLS.find((x) => x.base === tl.id && this.pack.owns(x.id)) || tl;   // BODY
        const b = document.createElement('button');
        b.textContent = `${tl.key}. ${tl.name}`;
        if (tl.id === this.tool.id) b.className = 'active';
        b.title = tl.magic ? 'Draws on the local Gloam: x10 in thin Gloam up to x60 in a Wink surge, on digging and felling' : '';
        b.onclick = () => this.selectTool(tl.id);
        grid.appendChild(b);
      }
      this.renderEquipment(grid);
    }
    const list = this.$('invList');
    if (list) {
      const rows = this.pack.rows(), kg = this.pack.totalKg;
      const t = this.tool.id;
      const rate = (mn) => { const r = digRateM3h(t, mn); return r > 0 ? `${litresPerMin(r).toFixed(r < 0.06 ? 2 : 1)} L/min` : 'no'; };
      const fellTxt = Number.isFinite(fellSeconds(t, 0.3)) ? fmtDuration(fellSeconds(t, 0.3)) : 'cannot';
      const info = `<div class="dim" style="margin-top:6px">${this.tool.name}: soil ${rate(MineralId.SOIL)} · sand ${rate(MineralId.SAND)} · granite ${rate(MineralId.GRANITE)} · 30 cm trunk ${fellTxt}</div>`;
      const comfort = carryComfortKg();   // RPG STATS hook (see stats.js): carry_kg
      const load = `<div style="margin-top:4px;color:${kg > comfort ? '#fca5a5' : '#cfd6e0'}">Load ${fmtMass(kg)} of a comfortable ${Math.round(comfort)} kg${kg > comfort ? ' (overloaded)' : ''}</div>`;
      if (!rows.length) {
        list.className = 'dim';
        list.innerHTML = 'Nothing gathered yet. Press V to dig earth or fell trees.' + info;
      } else {
        list.className = '';
        list.innerHTML = rows.map((r) => `<div><b>${r.name}</b>: ${r.text}</div>`).join('') + load + info;
      }
    }
  }

  // ORES: the picks (click to choose the one key 3 takes) and the special kit.
  renderEquipment(grid) {
    const head = (txt) => {
      const h = document.createElement('div');
      h.className = 'dim'; h.style.cssText = 'grid-column:1/-1;font-size:11px;margin-top:4px';
      h.textContent = txt; grid.appendChild(h);
    };
    head('Picks (key 3 takes the one chosen)');
    for (const p of PICKS) {
      const own = this.pack.owns(p.id), b = document.createElement('button');
      b.textContent = `${'I II III IV V'.split(' ')[p.tier - 1]} ${p.name}`;
      if (p.id === this.pickId) b.className = 'active';
      if (!own) { b.style.opacity = '0.4'; b.title = 'Not owned yet'; } else b.title = `Tier ${p.tier}: x${p.mul} on rock`;
      b.onclick = () => { if (own) this.selectTool(p.id); else this.toast(`You do not have the ${p.name} yet`); };
      grid.appendChild(b);
    }
    head('Special kit');
    for (const g of GEAR) {
      const own = this.pack.owns(g.id), b = document.createElement('button');
      const on = g.id === 'lens' ? !!(this.lens && this.lens.on) : own;
      b.textContent = g.id === 'lens' ? `${g.name}: ${on ? 'on' : 'off'}` : `${g.name}${own ? ' (worn)' : ''}`;
      b.title = own ? g.info : `Not owned yet: ${g.info}`;
      if (on) b.className = 'active';
      if (!own) b.style.opacity = '0.4';
      b.onclick = () => {
        if (!own) { this.toast(`You do not have the ${g.name} yet`); return; }
        if (g.id === 'lens') this.setLens(!(this.lens && this.lens.on));
      };
      grid.appendChild(b);
    }
  }

  // ---------- aiming ----------
  // ORES: the nearest ore outcrop the view ray (from the eye, along F) meets
  // within REACH: { node, q (index in node.rocks.outs), i, dist } or null.
  aimOutcrop(pos, F) {
    let best = null;
    for (const node of this.d.terrain.shown) {
      const d = node.rocks;
      if (!d || !d.outs || node.l > NEAR_LEVEL) continue;
      for (let q = 0; q < d.outs.length; q++) {
        const i = d.outs[q], size = d.size[i];
        if (!(size > 0)) continue;
        const o = i * 16;
        const cx = node.ox + d.mat[o + 12] - pos.x, cy = node.oy + d.mat[o + 13] - pos.y, cz = node.oz + d.mat[o + 14] - pos.z;
        const t = cx * F.x + cy * F.y + cz * F.z, r = size * 0.5 + 0.1;
        if (t < 0 || t > REACH + r) continue;
        const d2 = cx * cx + cy * cy + cz * cz - t * t;
        if (d2 > r * r) continue;
        const dist = t - Math.sqrt(r * r - d2);
        if (dist <= REACH && (!best || dist < best.dist)) best = { node, q, i, dist };
      }
    }
    return best;
  }
  aimGround(pos, F) {
    const ray = this.ray, terrain = this.d.terrain;
    ray.set(new THREE.Vector3(0, 0, 0), F);
    ray.near = 0.5; ray.far = REACH;
    const near = [];
    for (const n of terrain.shown) {
      if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
      const g = n.group.position, s = n.size;
      if (g.x > 8 || g.x + s < -8 || g.y > 8 || g.y + s < -8 || g.z > 8 || g.z + s < -8) continue;
      for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c);
    }
    const hits = near.length ? ray.intersectObjects(near, false) : [];
    if (!hits.length) return null;
    return { pos: this.hitPos.copy(pos).add(hits[0].point).clone(), dist: hits[0].distance, nrm: hits[0].face ? hits[0].face.normal.clone() : null };
  }
  // The mineral being cut at depth d under the anchor (cached per step).
  mineralUnder(h) {
    const shape = this.d.terrain.shape;
    const key = `${h.S.x.toFixed(2)},${h.S.y.toFixed(2)},${h.S.z.toFixed(2)},${h.d.toFixed(2)},${h.mode}`;
    if (this.mnCache.key === key) return this.mnCache.mn;
    let mn = MineralId.SOIL;
    if (shape && shape.mineralAt) {
      const dir = h.N || h.U; // step inward along actual rock face normal (works on vertical cliff/cave walls!)
      for (const extra of [0.06, 0.28, 0.65]) {
        const k = -(h.d + extra);
        const m = shape.mineralAt(h.S.x + dir.x * k, h.S.y + dir.y * k, h.S.z + dir.z * k);
        if (m > 0) { mn = m; break; }
      }
    }
    this.mnCache = { key, mn };
    return mn;
  }

  // ---------- the frame ----------
  // io: { pos, F, H, keys, held (0, 1 dig/fell, 2 pack) }
  step(dt, io) {
    const terrain = this.d.terrain;
    // the pack belongs to the planet: load it when the planet (fingerprint) changes
    if (terrain.fp && terrain.fp !== this.pack.fp) {
      this.pack.loadForPlanet(terrain.fp); this.felling.clear(); this.hole = null;
      // ORES: the worked outcrops of this planet, the debug kit, the pick to take
      this.ledger.loadForPlanet(terrain.fp); this.chip = null;
      this.grantFromHash();
      if (!this.pack.owns(this.pickId)) this.pickId = this.bestPick().id;
      if (!this.pack.owns(this.tool.id)) this.tool = TOOLS[0];
      if (this.lens && this.lens.on && !this.pack.owns('lens')) this.lens.setOn(false);
      this.renderDrawer();
    }
    const now = performance.now();
    if (this.pack.dirty && now - this.lastSave > SAVE_GAP_MS) { this.pack.save(); this.ledger.save(); this.lastSave = now; }
    if (this.ledger.dirty && now - this.lastSave > SAVE_GAP_MS) { this.ledger.save(); this.lastSave = now; }
    if (this.lens) this.lens.update(io.pos, terrain, now);   // ORES: works outside dig mode too
    if (!this.active || !terrain.ready) return;
    const mode = io.held || (io.keys.KeyF ? 1 : io.keys.KeyR ? 2 : 0);

    if (now - this.aim.t > AIM_GAP_MS || (mode === 2) !== (this.aim.mode === 2)) {
      this.aim.t = now; this.aim.mode = mode;
      this.aim.out = mode !== 2 ? this.aimOutcrop(io.pos, io.F) : null;   // ORES
      this.aim.tree = mode !== 2 && !this.aim.out ? this.d.fallingTrees.findAimedTree(io.pos, io.F, REACH) : null;
      this.aim.ground = this.aim.tree || this.aim.out ? null : this.aimGround(io.pos, io.F);
    }
    if (this.aim.out) return this.stepOutcrop(dt, mode, this.aim.out, now);
    if (this.aim.tree) return this.stepFell(dt, mode, this.aim.tree, io);
    const t = this.aim.ground;
    if (!t) {
      this.setFill(0);
      this.setText('digLabel', `${this.tool.name}: aim closer at the ground or a tree trunk`);
      return;
    }
    this.stepGround(dt, mode, t, now);
  }

  stepFell(dt, mode, tr, io) {
    const T = tr.T, M = tr.mat;
    const sxz = Math.max(Math.hypot(M[0], M[1], M[2]), Math.hypot(M[8], M[9], M[10]));
    const sy = Math.hypot(M[4], M[5], M[6]);
    const height = Math.max(3.5, Math.min(42, (T.H || 10) * Math.min(1.35, Math.max(0.65, sy))));
    const D = trunkDiameter(T.H || 10, sxz);
    const total = fellSeconds(this.tool.id, D);
    const key = this.d.fallingTrees.treeKey(tr.basePos.x, tr.basePos.y, tr.basePos.z);
    let done = this.felling.get(key) || 0;
    const name = T.name || 'tree';
    if (!Number.isFinite(total)) {
      this.setFill(done);
      this.setText('digLabel', `${name} · trunk ${Math.round(D * 100)} cm · ${this.tool.name} cannot fell a tree: take the Woodcutter Axe (4)`);
      return;
    }
    if (mode === 1) {
      done += dt / total;
      this.felling.set(key, done);
    }
    this.setFill(done);
    this.setText('digLabel', `Fell ${name} · trunk ${Math.round(D * 100)} cm · ${this.tool.name} · ${fmtDuration((1 - Math.min(1, done)) * total)} left`);
    if (done >= 1) {
      this.felling.delete(key);
      const felled = this.d.fallingTrees.fellTree(tr, io.H, { leaveStump: true });
      this.aim.t = -1e9;
      if (felled) {
        const wood = timberFromTree(height, D, felled.species || name);
        this.pack.addTimber(wood.kg, wood.logs);
        this.renderDrawer();
        this.toast(`Felled ${felled.species || name}: +${wood.logs} log${wood.logs === 1 ? '' : 's'}, ${fmtMass(wood.kg)} timber${this.overTxt()}`);
      }
    }
  }

  // ORES: chipping an outcrop. Credit builds at the tool's rate on loose rock
  // with free faces; each chip (4 % of the outcrop) puts its ore share in the
  // pack (the waste rock is knocked off and left) and shrinks the outcrop.
  stepOutcrop(dt, mode, a, now) {
    const d = a.node.rocks;
    if (!d || d.outs[a.q] !== a.i) { this.aim.t = -1e9; return; }
    const mn = d.rec[a.i * PER + R_MINERAL], O = OUTCROP[mn], key = d.keys[a.q];
    if (!O) return;
    const keep = this.ledger.get(key);
    const tool = this.tool.id;
    if (needsGauntlets(mn) && !this.pack.owns('gauntlets')) {
      this.setFill(0);
      this.setText('digLabel', `${O.name} · raw gloamstone numbs bare hands: you need Warded Gauntlets`);
      if (mode && now - this.lastWarn > 2500) { this.lastWarn = now; this.toast('Gloamstone burns cold through bare skin: no yield without Warded Gauntlets'); }
      return;
    }
    const rate = chipRateM3h(tool, mn, now);
    if (!(rate > 0)) {
      this.setFill(0);
      const why = baseDigRate(tool, mn) > 0 ? `the ${this.tool.name} cannot break up an outcrop: take a pick (3)` : cannotDigReason(tool, mn) || 'take a pick (3)';
      this.setText('digLabel', `${O.name} · ${why}`);
      return;
    }
    const v0 = outcropVolume(d.size0[a.q], O.mode), dv = chipVolume(v0);
    if (!this.chip || this.chip.key !== key) this.chip = { key, credit: 0 };
    const c = this.chip, rs = rate / 3600;
    if (mode === 1) c.credit += rs * dt;
    this.setFill(c.credit / dv);
    this.setText('digLabel', `${O.name} · ${this.tool.name} · ${litresPerMin(rate).toFixed(rate < 0.06 ? 2 : 1)} L/min · ${Math.round(keep * 100)}% left · next chip ${fmtDuration(Math.max(0, dv - c.credit) / rs)}${mode ? '' : ' (hold to work)'}`);
    if (c.credit < dv) return;
    c.credit -= dv;
    const left = this.ledger.set(key, keep - dv / v0);
    const m3 = (keep - left) * v0 * O.frac;
    const got = this.pack.addMineral(mn, m3);
    this.renderDrawer();
    const what = got.map((g) => `${fmtMass(g.kg)} ${g.name.toLowerCase()}`).join(', ');
    this.toast(left > 0 ? `Chipped ${what} from the ${O.name} (${Math.round(left * 100)}% left)${this.overTxt()}` : `Worked out the ${O.name}: ${what}${this.overTxt()}`);
    if (left <= 0) { this.chip = null; this.aim.t = -1e9; }
  }

  overTxt() {
    const kg = this.pack.totalKg;
    return kg > carryComfortKg() ? ` · pack ${fmtMass(kg)}: over a comfortable ${Math.round(carryComfortKg())} kg (piles on the ground are not modelled yet)` : '';   // RPG STATS hook: carry_kg
  }

  stepGround(dt, mode, t, now) {
    const want = mode === 2 ? 'pack' : 'dig';
    const P = want === 'dig' ? HOLE : MOUND;
    const U = t.pos.clone().normalize();
    // keep growing the same hole (or mound) while the aim stays on it; a new one
    // starts only when work starts somewhere else (until then it is a preview)
    let h = this.hole;
    if (h) {
      const v = t.pos.clone().sub(h.S), along = v.dot(h.U), horiz = v.addScaledVector(h.U, -along).length();
      const on = h.mode === want && horiz <= stepRadius(h.d, P) + 0.35 &&
        (want === 'dig' ? along <= 0.6 && along >= -(h.d + 0.8) : along >= -0.6 && along <= h.d + 0.8);
      if (!on) h = null;
    }
    if (!h) {
      h = { mode: want, S: t.pos.clone(), U, N: t.nrm || U, d: 0, credit: 0 };
      if (mode) this.hole = h;
    }

    const tool = this.tool.id;
    let mn, rate, what;
    if (want === 'dig') {
      mn = this.mineralUnder(h);
      rate = digRateM3h(tool, mn);
      what = (MINERALS[mn] || MINERALS[1]).name;
      if (needsGauntlets(mn) && !this.pack.owns('gauntlets')) what += ' (no yield without Warded Gauntlets)';   // ORES
    } else {
      mn = this.pack.earthForPacking();
      if (mn < 0) {
        this.setFill(0);
        this.setText('digLabel', 'Pack earth: no loose earth in your pack. Dig some first (soil, sand, gravel, clay, peat, ash)');
        return;
      }
      rate = packRateM3h(tool);
      what = `${(MINERALS[mn] || MINERALS[1]).name} from the pack`;
    }
    if (!(rate > 0)) {
      this.setFill(0);
      this.setText('digLabel', `${what} · ${cannotDigReason(tool, mn)}`);
      return;
    }
    if (h.d >= P.D_MAX - 1e-6) {
      this.setFill(1);
      this.setText('digLabel', want === 'dig' ? `${this.tool.name}: this shaft is ${P.D_MAX} m deep; aim beside it` : `This mound is as high as loose earth will stand (${P.D_MAX} m); aim beside it`);
      return;
    }
    const rs = rate / 3600;
    if (mode) h.credit += rs * dt;
    const nx = nextStep(h.d, Math.max(0, h.credit), P);
    const left = Math.max(0, nx.dV - h.credit) / rs;
    this.setFill(h.credit / nx.dV);
    const depthTxt = want === 'dig' ? `hole ${Math.round(h.d * 100)} cm` : `mound ${Math.round(h.d * 100)} cm`;
    this.setText('digLabel', `${want === 'dig' ? this.tool.name : 'Pack earth'} · ${what} · ${litresPerMin(rate).toFixed(rate < 0.06 ? 2 : 1)} L/min · ${depthTxt} · next scoop ${fmtDuration(left)}${mode ? '' : ' (hold to work)'}`);

    if (!mode || this.busy || now - this.lastOp < OP_GAP_MS || h.credit < nx.dV) return;
    const fillMn = mn;
    if (want === 'pack') {
      const needKg = nx.dV * (MINERALS[fillMn] || MINERALS[1]).density;
      if (this.pack.earthKg() < needKg * 0.5) {
        this.toast(`Not enough earth in your pack for the next scoop (${fmtMass(needKg)} needed)`);
        return;
      }
    }
    const sph = stepSphere(h.S, h.U, nx.d, P, want === 'dig' ? -1 : 1);
    const center = new THREE.Vector3(sph.x, sph.y, sph.z);
    const prevD = h.d, est = nx.dV;
    h.credit -= est; h.d = nx.d;
    this.busy = true; this.lastOp = now;
    const isDig = want === 'dig';
    // digging under roots topples trees once the hole is deep enough to matter
    const fn = isDig && nx.d >= 0.25 ? this.d.modifyWithPhysics : this.d.modifyRaw;
    Promise.resolve(fn(center, sph.r, isDig ? 'subtract' : 'add', isDig ? 0 : fillMn)).then((res) => {
      this.busy = false;
      if (!res) return;
      if (isDig) {
        let m3 = 0;
        for (const v of Object.values(res.removed || {})) m3 += v;
        if (this.hole === h) h.credit += est - m3;   // pay for what was really moved
        // ORES: gloamstone cannot be handled without Warded Gauntlets: it is lost
        const rem = { ...(res.removed || {}) };
        let lost = 0;
        if (!this.pack.owns('gauntlets')) for (const k of Object.keys(rem)) if (needsGauntlets(+k)) { lost += rem[k]; delete rem[k]; }
        if (lost > 1e-6) { this.lastWarn = performance.now(); this.toast(`Gloamstone burns cold through bare skin: ${(lost * 1000).toFixed(1)} L crumbled away. You need Warded Gauntlets`); }
        const got = this.pack.addRemoved(rem);
        got.sort((a, b) => b.kg - a.kg);
        this.renderDrawer();
        if (!(lost > 1e-6)) this.toast(m3 > 1e-5
          ? `Dug ${(m3 * 1000).toFixed(1)} L: ${got.slice(0, 3).map((g) => `${fmtMass(g.kg)} ${g.name.toLowerCase()}`).join(', ')}${this.overTxt()}`
          : 'Cleared loose ground');
      } else {
        const m3 = res.added || 0;
        if (this.hole === h) h.credit += est - m3;
        const kg = this.pack.takeEarth(m3 * (MINERALS[fillMn] || MINERALS[1]).density, fillMn);
        this.renderDrawer();
        this.toast(`Packed ${(m3 * 1000).toFixed(1)} L of earth (${fmtMass(kg)} from your pack)`);
      }
    }).catch(() => {
      this.busy = false;
      if (this.hole === h) { h.credit += est; h.d = prevD; }
    });
  }

  // a summary for tools and the console
  state() {
    return { tool: this.tool.id, hole: this.hole && { mode: this.hole.mode, d: this.hole.d, credit: this.hole.credit },
      packKg: this.pack.totalKg, digMul: buffMul('dig'), fellMul: buffMul('fell'),
      // ORES
      pick: this.pickId, tier: this.tool.tier || 0, gear: [...this.pack.gear], outcropsWorked: this.ledger.size,
      lens: this.lens ? { on: this.lens.on, ...this.lens.stats } : null };
  }
}
