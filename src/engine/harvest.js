// SURVIVAL: gathering by hand and axe (the browser side of harvestmath.js).
//   - Bucking: in dig mode (V), aim at a settled fallen trunk (fallingtrees.js)
//     with the Woodcutter Axe (or the Earth Rite) and hold left mouse / F: the
//     log is cut into lengths in real time (quicker than felling: harvestmath.js),
//     its timber goes into the pack and the log is gone; the stump stays. The
//     tree itself stays felled across reloads (fallingtrees.js felled zones).
//   - Stones: E (when no door is in reach; doors keep E first) picks up the loose
//     stone or pebble patch you look at (rocks.js classes 0 and 1, not outcrops),
//     or a thrown stone / small body lying in the world (bodies.js), if one
//     person can lift it (23 kg); its mass goes into the pack as "<rock> stones"
//     (building stone, buildcost.js). Picked rocks stay gone (PickLedger, per planet).
//   - Survival: T throws only with a stone in the pack (one stone's mass is
//     taken; picking the stone up again gives it back). Creative: unlimited.
// No three.js here: positions are plain {x,y,z} from the moon's centre; the only
// scene calls are fallingTrees.root.remove(pivot) and the stumps' positions.

import { R_ID, R_KIND, PER, PATCH_ROUND, PATCH_ANGULAR, OUTCROP_KIND } from './rockplace.js';
import { KINDS } from './bodies.js';
import {
  buckSeconds, logTimber, fallenDiameter, logAxis, rayCapsule, raySphere,
  LIFT_LIMIT_KG, PICK_REACH, KIND_DENSITY, KIND_STONE, stoneItem, stoneMassKg, patchMassKg, PickLedger,
} from './harvestmath.js';
import { fmtMass } from './pack.js';

const BUCK_REACH = 4.5;          // m: an axe's swing from where you stand
const LOG_AIM_GAP_MS = 50;       // 20 Hz, as digging2.js aims
const PICK_APPLY_GAP_MS = 200;
const PROMPT_GAP_MS = 120;
const fmtDur = (s) => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`);
const NOKEYS = {};

export class Harvest {
  // d: { terrain, fallingTrees, props, dig, isSurvival(), $ }
  constructor(d) {
    this.d = d;
    this.pack = d.dig.pack;
    this.picks = new PickLedger();
    this.bucking = new Map();     // fallen-tree entry -> share done
    this.stumps = [];             // { stump, pos }: stumps of bucked logs
    this.log = { t: -1e9, entry: null, dist: Infinity };
    this.pickT = 0; this.promptT = 0; this.promptEl = null; this.lastPicksSave = 0;
    this.felling = false;         // true while digging2.js fells (its stem timber is already paid out)
    this.wrap();
  }

  // ---------- hooks ----------
  wrap() {
    const ft = this.d.fallingTrees, dig = this.d.dig, props = this.d.props, self = this;
    if (ft && !ft.__survival) {
      ft.__survival = true;
      const fell0 = ft.fellTree.bind(ft);
      ft.fellTree = (info, dir, opts) => {
        const e = fell0(info, dir, opts);
        if (e) {
          e.trunkD = fallenDiameter(info && info.T && info.T.H, info && info.mat);
          e.timberPaid = self.felling;
        }
        return e;
      };
      const clear0 = ft.clear.bind(ft);
      ft.clear = (persist) => { self.dropStumps(); self.bucking.clear(); return clear0(persist); };
    }
    if (dig && dig.stepFell && !dig.__survivalFell) {
      dig.__survivalFell = true;
      const fellStep0 = dig.stepFell.bind(dig);
      dig.stepFell = (...a) => { self.felling = true; try { return fellStep0(...a); } finally { self.felling = false; } };
    }
    if (props && props.throwStone && !props.__survival) {
      props.__survival = true;
      const throw0 = props.throwStone.bind(props);
      props.throwStone = (charge = 0, kind = 'stone') => self.throwGated(throw0, charge, kind);
    }
  }

  loadForPlanet(fp) {
    this.picks.loadForPlanet(fp);
    this.bucking.clear();
    this.dropStumps();
    this.lastPickV = -1;
  }

  // ---------- throwing (Survival: only with a stone in the pack) ----------
  throwGated(throw0, charge, kind) {
    if (!this.d.isSurvival()) return throw0(charge, kind);
    const k = KINDS[kind] || KINDS.stone;
    const m = k.density * (4 / 3) * Math.PI * k.radius ** 3;
    const id = takeStoneId(this.pack.items, m);
    if (!id) {
      const t = 'No stone in your pack to throw: pick one up first (E)';
      if (this.d.props.toast) this.d.props.toast(t); else this.d.dig.toast(t);
      return null;
    }
    const it = this.pack.items[id];
    const item = { id, name: it.name, kind: it.kind };
    it.kg -= m;
    if (it.kg <= 1e-6) delete this.pack.items[id];
    this.pack.dirty = true;
    const b = throw0(charge, kind);
    if (b) b.data = Object.assign(b.data || {}, { packItem: item });
    else this.pack._add(item.id, item.name, item.kind, m);
    return b;
  }

  // ---------- picking up (E) ----------
  // The thing to pick up along the view (pos, unit F): { what: 'body'|'rock', ..., kg, name, dist } or null.
  findPickable(pos, F) {
    let best = null;
    const props = this.d.props;
    const bodies = props && props.world ? props.world.bodies : [];
    for (const b of bodies) {
      if (b.dead || b.kind === 'sling' || b.onHit) continue;
      const t = raySphere(pos, F, b.x, b.y, b.z, Math.max(b.r, 0.12));
      if (!(t <= PICK_REACH) || (best && t >= best.dist)) continue;
      best = { what: 'body', b, kg: b.m, dist: t, name: b.data && b.data.packItem ? b.data.packItem.name.replace(/s$/, '') : `${b.look || 'granite'} ${b.kind}` };
    }
    const terrain = this.d.terrain;
    const shown = terrain && terrain.shown;
    if (shown) {
      const rch = PICK_REACH + 1;
      for (let ni = 0; ni < shown.length; ni++) {
        const node = shown[ni], d = node.rocks;
        if (!d || !d.n) continue;
        const s = node.size || 0;
        if (pos.x < node.ox - rch || pos.x > node.ox + s + rch || pos.y < node.oy - rch || pos.y > node.oy + s + rch
          || pos.z < node.oz - rch || pos.z > node.oz + s + rch) continue;
        const M = d.mat, rec = d.rec;
        for (let i = 0; i < d.n; i++) {
          const c = d.cls[i], size = d.size[i];
          if (c > 1 || !(size > 0)) continue;
          const kind = rec[i * PER + R_KIND];
          if (kind === OUTCROP_KIND) continue;
          const o = i * 16;
          const x = node.ox + M[o + 12], y = node.oy + M[o + 13], z = node.oz + M[o + 14];
          const patch = d.shape[i] >= PATCH_ROUND;
          const t = raySphere(pos, F, x, y, z, patch ? 0.3 * size : Math.max(0.06, size * 0.55));
          if (!(t <= PICK_REACH) || (best && t >= best.dist)) continue;
          const rho = KIND_DENSITY[kind] || 2700;
          const kg = patch ? patchMassKg(d.shape[i] - (d.shape[i] >= PATCH_ANGULAR ? PATCH_ANGULAR : PATCH_ROUND), size, rho) : stoneMassKg(size, rho);
          const nm = KIND_STONE[kind] || 'granite';
          best = { what: 'rock', node, i, x, y, z, id: rec[i * PER + R_ID], kind, kg, dist: t, name: patch ? `${nm} pebbles` : `${nm} stone` };
        }
      }
    }
    return best;
  }

  // E with no door in reach. Returns true when something was picked up.
  pickup(pos, F) {
    const p = this.findPickable(pos, F);
    if (!p) return false;
    const dig = this.d.dig;
    if (p.kg > LIFT_LIMIT_KG) {
      dig.toast(`The ${p.name} is about ${fmtMass(p.kg)}: too heavy to lift into the pack (one person lifts about ${LIFT_LIMIT_KG} kg)`);
      return false;
    }
    let item;
    if (p.what === 'body') {
      const b = p.b;
      item = b.data && b.data.packItem ? b.data.packItem : stoneItem(Math.max(0, KIND_STONE.indexOf(b.look)));
      this.d.props.world.remove(b);
    } else {
      item = stoneItem(p.kind);
      p.node.rocks.size[p.i] = 0;
      this.picks.add(p.id, p.x, p.y, p.z);
      this.hideEverywhere(p.id, p.x, p.y, p.z);
      if (this.d.terrain.rocks) this.d.terrain.rocks.sig = -1;
    }
    this.pack._add(item.id, item.name, item.kind || 'rubble', p.kg);
    dig.renderDrawer();
    dig.toast(`Picked up the ${p.name}: +${fmtMass(p.kg)} ${item.name.toLowerCase()}${dig.overTxt ? dig.overTxt() : ''}`);
    return true;
  }

  // The same rock held by another live chunk (a finer or coarser one) goes too.
  hideEverywhere(id, x, y, z) {
    const rocks = this.d.terrain && this.d.terrain.rocks;
    if (!rocks) return;
    for (const node of rocks.live) {
      const d = node.rocks, s = node.size || 0;
      if (!d || x < node.ox - 1 || x > node.ox + s + 1 || y < node.oy - 1 || y > node.oy + s + 1 || z < node.oz - 1 || z > node.oz + s + 1) continue;
      for (let i = 0; i < d.n; i++) {
        if (d.cls[i] > 1 || !(d.size[i] > 0) || d.rec[i * PER + R_ID] !== id) continue;
        const o = i * 16, dx = node.ox + d.mat[o + 12] - x, dy = node.oy + d.mat[o + 13] - y, dz = node.oz + d.mat[o + 14] - z;
        if (dx * dx + dy * dy + dz * dz < 0.25) d.size[i] = 0;
      }
    }
  }

  // Keep picked rocks gone in chunks that are (re)built (cheap: each chunk is
  // checked once, when it arrives or the planet's list is loaded).
  applyPicks(budget = 80) {
    const rocks = this.d.terrain && this.d.terrain.rocks;
    if (!rocks || !this.picks.size) return 0;
    const v = this.picks.epoch;
    let n = 0, left = budget;
    this.more = false;
    for (const node of rocks.live) {
      const d = node.rocks;
      if (!d || d.pickV === v) continue;
      if (left-- <= 0) { this.more = true; break; }   // the rest next frame (no long frame after a load)
      d.pickV = v;
      for (let i = 0; i < d.n; i++) {
        if (d.cls[i] > 1 || !(d.size[i] > 0)) continue;
        const id = d.rec[i * PER + R_ID];
        if (!this.picks.ids.has(id >>> 0)) continue;
        const o = i * 16;
        if (this.picks.has(id, node.ox + d.mat[o + 12], node.oy + d.mat[o + 13], node.oz + d.mat[o + 14])) { d.size[i] = 0; n++; }
      }
    }
    if (n) rocks.sig = -1;
    return n;
  }

  // ---------- bucking ----------
  // The settled fallen trunk along the view within reach: { entry, dist } or null.
  aimLog(pos, F) {
    const ft = this.d.fallingTrees;
    let best = null;
    for (const e of (ft && ft.active) || []) {
      if (!e.settled) continue;
      const a = logAxis(e);
      // only trunks near enough to matter
      const mx = a.ax + a.dx * a.len * 0.5 - pos.x, my = a.ay + a.dy * a.len * 0.5 - pos.y, mz = a.az + a.dz * a.len * 0.5 - pos.z;
      if (mx * mx + my * my + mz * mz > (a.len * 0.5 + BUCK_REACH) ** 2) continue;
      const t = rayCapsule(pos, F, a.ax, a.ay, a.az, a.dx, a.dy, a.dz, a.len, a.r0 + 0.15);
      if (t <= BUCK_REACH && (!best || t < best.dist)) best = { entry: e, dist: t };
    }
    return best;
  }

  // Called by survival.js around digging2.js's step: returns true when a log is
  // aimed (the dig step then runs with no button held, so it cannot dig the ground below).
  logAimed(io, now) {
    if (now - this.log.t > LOG_AIM_GAP_MS) {
      this.log.t = now;
      const hit = this.aimLog(io.pos, io.F);
      this.log.entry = hit ? hit.entry : null;
    }
    const e = this.log.entry;
    if (e && !this.d.fallingTrees.active.includes(e)) { this.log.entry = null; return false; }
    return !!e;
  }
  stepBuck(dt, io, now) {
    const dig = this.d.dig, e = this.log.entry;
    if (!e) return;
    const mode = io.held || (io.keys && io.keys.KeyF ? 1 : 0);
    const d = e.trunkD || Math.max(0.12, (e.stumpRadius || 0.15) * 2);
    const total = buckSeconds(dig.tool.id, d, e.height, now);
    const name = e.species || 'tree';
    let done = this.bucking.get(e) || 0;
    if (!Number.isFinite(total)) {
      dig.setFill(done);
      dig.setText('digLabel', `Fallen ${name} · ${Math.round(d * 100)} cm · ${dig.tool.name} cannot buck a log: take the Woodcutter Axe (4)`);
      return;
    }
    if (mode === 1) { done += dt / total; this.bucking.set(e, done); }
    dig.setFill(done);
    dig.setText('digLabel', `Buck fallen ${name} into lengths · ${Math.round(d * 100)} cm · ${dig.tool.name} · ${fmtDur((1 - Math.min(1, done)) * total)} left`);
    if (done < 1) return;
    this.bucking.delete(e);
    const wood = logTimber(e.height, d, name, !!e.timberPaid);
    this.removeLog(e);
    this.log.entry = null; this.log.t = -1e9;
    this.pack.addTimber(wood.kg, wood.logs);
    dig.renderDrawer();
    dig.toast(e.timberPaid
      ? `Bucked the ${name}: its logs were taken at felling; +${fmtMass(wood.kg)} of limb wood${dig.overTxt ? dig.overTxt() : ''}`
      : `Bucked the ${name}: +${wood.logs} log${wood.logs === 1 ? '' : 's'}, ${fmtMass(wood.kg)} timber${dig.overTxt ? dig.overTxt() : ''}`);
  }
  // Take a bucked log out of the world; its stump stays (kept here, placed each frame).
  removeLog(e) {
    const ft = this.d.fallingTrees;
    const i = ft.active.indexOf(e);
    if (i >= 0) ft.active.splice(i, 1);
    if (ft.root && e.pivot) ft.root.remove(e.pivot);
    if (e.stump) {
      this.stumps.push({ stump: e.stump, pos: e.stumpPos });
      if (this.stumps.length > 48) { const old = this.stumps.shift(); if (ft.root) ft.root.remove(old.stump); }
    }
  }
  dropStumps() {
    const ft = this.d.fallingTrees;
    for (const s of this.stumps) if (ft && ft.root) ft.root.remove(s.stump);
    this.stumps.length = 0;
  }

  // ---------- every frame (cheap; see BUILDING.md for the measured cost) ----------
  frame(io, now) {
    if (this.stumps.length) {
      for (const s of this.stumps) {
        const p = s.pos, x = p.x - io.pos.x, y = p.y - io.pos.y, z = p.z - io.pos.z;
        const far = x * x + y * y + z * z > 1800 * 1800;
        s.stump.visible = !far;
        if (!far) s.stump.position.set(x, y, z);
      }
    }
    if (now - this.pickT > PICK_APPLY_GAP_MS || this.more) {
      this.pickT = now;
      this.applyPicks();
      if (this.picks.dirty && now - this.lastPicksSave > 2000) { this.picks.save(); this.lastPicksSave = now; }
    }
    if (now - this.promptT > PROMPT_GAP_MS) { this.promptT = now; this.prompt(io); }
  }
  prompt(io) {
    const $ = this.d.$;
    if (typeof document === 'undefined' || !$) return;
    const door = $('doorPrompt');
    const busy = (door && door.classList.contains('open')) || (this.d.buildMode && this.d.buildMode()) || this.d.dig.active;
    const p = busy ? null : this.findPickable(io.pos, io.F);
    if (!this.promptEl) {
      if (!p) return;
      const el = document.createElement('div');
      el.id = 'pickPrompt';
      el.style.cssText = 'position:fixed;left:50%;bottom:140px;transform:translateX(-50%);padding:5px 12px;background:rgba(18,22,30,0.88);border:1px solid #8a9bb0;border-radius:999px;font-size:12px;color:#dfe6ee;pointer-events:none;display:none';
      document.body.appendChild(el);
      this.promptEl = el;
    }
    const s = p ? (p.kg > LIFT_LIMIT_KG ? `${p.name}: about ${fmtMass(p.kg)}, too heavy to lift` : `E: pick up ${p.name} (${fmtMass(p.kg)})`) : '';
    if (this.promptEl.textContent !== s) this.promptEl.textContent = s;
    const disp = p ? 'block' : 'none';
    if (this.promptEl.style.display !== disp) this.promptEl.style.display = disp;
  }
}

export { NOKEYS };

// The pack item to throw a stone of mass m from (loose stones first, then any rubble), or null.
export function takeStoneId(items, m) {
  let any = null;
  for (const [id, it] of Object.entries(items || {})) {
    if (it.kind !== 'rubble' || !(it.kg >= m - 1e-9)) continue;
    if (/stones$/.test(id)) return id;
    if (!any) any = id;
  }
  return any;
}
