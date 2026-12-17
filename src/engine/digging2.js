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
// Note: the ground is meshed from 0.5 m voxels, so the first ~15 cm of a hole
// barely shows on the mesh; the HUD shows the depth and the litres moved.

import * as THREE from 'three';
import { NEAR_LEVEL } from './lod.js';
import { MINERALS, MineralId } from './minerals.js';
import {
  TOOLS, toolById, digRateM3h, packRateM3h, cannotDigReason, fellSeconds, trunkDiameter, timberFromTree,
  HOLE, MOUND, stepSphere, stepRadius, nextStep, litresPerMin, fmtDuration,
  setDigSpeedMultiplier, getDigSpeedMultiplier, addDigBuff, removeDigBuff, buffMul,
  getRiteMultiplier, // GLOAM hook: the rite's strength follows the local Gloam
} from './digrates.js';
import { Pack, fmtMass, CARRY_COMFORT_KG } from './pack.js';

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
    this.ray = new THREE.Raycaster();
    this.hitPos = new THREE.Vector3();
    this.mnCache = { key: '', mn: 1 };
    // the buffs hook, for spells, potions and better tools later
    this.setDigSpeedMultiplier = setDigSpeedMultiplier;
    this.getDigSpeedMultiplier = getDigSpeedMultiplier;
    this.addDigBuff = addDigBuff;
    this.removeDigBuff = removeDigBuff;
  }

  // ---------- UI ----------
  $(id) { return this.d.$ ? this.d.$(id) : null; }
  setText(id, s) { const e = this.$(id); if (e && e.textContent !== s) e.textContent = s; }
  setFill(f) { const e = this.$('digFill'); if (e) e.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`; }
  toast(s) { this.setText('digToast', s); }

  selectTool(idOrIdx) {
    const t = typeof idOrIdx === 'number' ? TOOLS[idOrIdx] : toolById(idOrIdx);
    if (!t) return;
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
      for (const tl of TOOLS) {
        const b = document.createElement('button');
        b.textContent = `${tl.key}. ${tl.name}`;
        if (tl.id === this.tool.id) b.className = 'active';
        b.title = tl.magic ? 'Draws on the local Gloam: x10 in thin Gloam up to x60 in a Wink surge, on digging and felling' : '';
        b.onclick = () => this.selectTool(tl.id);
        grid.appendChild(b);
      }
    }
    const list = this.$('invList');
    if (list) {
      const rows = this.pack.rows(), kg = this.pack.totalKg;
      const t = this.tool.id;
      const rate = (mn) => { const r = digRateM3h(t, mn); return r > 0 ? `${litresPerMin(r).toFixed(r < 0.06 ? 2 : 1)} L/min` : 'no'; };
      const fellTxt = Number.isFinite(fellSeconds(t, 0.3)) ? fmtDuration(fellSeconds(t, 0.3)) : 'cannot';
      const info = `<div class="dim" style="margin-top:6px">${this.tool.name}: soil ${rate(MineralId.SOIL)} · sand ${rate(MineralId.SAND)} · granite ${rate(MineralId.GRANITE)} · 30 cm trunk ${fellTxt}</div>`;
      const load = `<div style="margin-top:4px;color:${kg > CARRY_COMFORT_KG ? '#fca5a5' : '#cfd6e0'}">Load ${fmtMass(kg)} of a comfortable ${CARRY_COMFORT_KG} kg${kg > CARRY_COMFORT_KG ? ' (overloaded)' : ''}</div>`;
      if (!rows.length) {
        list.className = 'dim';
        list.innerHTML = 'Nothing gathered yet. Press V to dig earth or fell trees.' + info;
      } else {
        list.className = '';
        list.innerHTML = rows.map((r) => `<div><b>${r.name}</b>: ${r.text}</div>`).join('') + load + info;
      }
    }
  }

  // ---------- aiming ----------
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
    return { pos: this.hitPos.copy(pos).add(hits[0].point).clone(), dist: hits[0].distance };
  }
  // The mineral being cut at depth d under the anchor (cached per step).
  mineralUnder(h) {
    const shape = this.d.terrain.shape;
    const key = `${h.S.x.toFixed(2)},${h.S.y.toFixed(2)},${h.S.z.toFixed(2)},${h.d.toFixed(2)},${h.mode}`;
    if (this.mnCache.key === key) return this.mnCache.mn;
    let mn = MineralId.SOIL;
    if (shape && shape.mineralAt) {
      for (const extra of [0.06, 0.35, 0.8]) {
        const k = -(h.d + extra);
        const m = shape.mineralAt(h.S.x + h.U.x * k, h.S.y + h.U.y * k, h.S.z + h.U.z * k);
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
    if (terrain.fp && terrain.fp !== this.pack.fp) { this.pack.loadForPlanet(terrain.fp); this.felling.clear(); this.hole = null; this.renderDrawer(); }
    const now = performance.now();
    if (this.pack.dirty && now - this.lastSave > SAVE_GAP_MS) { this.pack.save(); this.lastSave = now; }
    if (!this.active || !terrain.ready) return;
    const mode = io.held || (io.keys.KeyF ? 1 : io.keys.KeyR ? 2 : 0);

    if (now - this.aim.t > AIM_GAP_MS || (mode === 2) !== (this.aim.mode === 2)) {
      this.aim.t = now; this.aim.mode = mode;
      this.aim.tree = mode !== 2 ? this.d.fallingTrees.findAimedTree(io.pos, io.F, REACH) : null;
      this.aim.ground = this.aim.tree ? null : this.aimGround(io.pos, io.F);
    }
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

  overTxt() {
    const kg = this.pack.totalKg;
    return kg > CARRY_COMFORT_KG ? ` · pack ${fmtMass(kg)}: over a comfortable ${CARRY_COMFORT_KG} kg (piles on the ground are not modelled yet)` : '';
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
      h = { mode: want, S: t.pos.clone(), U, d: 0, credit: 0 };
      if (mode) this.hole = h;
    }

    const tool = this.tool.id;
    let mn, rate, what;
    if (want === 'dig') {
      mn = this.mineralUnder(h);
      rate = digRateM3h(tool, mn);
      what = (MINERALS[mn] || MINERALS[1]).name;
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
        const got = this.pack.addRemoved(res.removed);
        got.sort((a, b) => b.kg - a.kg);
        this.renderDrawer();
        this.toast(m3 > 1e-5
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
      packKg: this.pack.totalKg, digMul: buffMul('dig'), fellMul: buffMul('fell') };
  }
}
