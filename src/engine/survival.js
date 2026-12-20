// SURVIVAL: the Creative / Survival switch, building costs, and the glue that
// hooks harvest.js (bucking, picking up stones, gated throws) and crafting.js
// (the pack drawer's workbench) into the running world.
//
// Creative (the default): building, crafting and throwing are free, as before.
// Survival: every World Builder prefab, modular piece and blueprint costs pack
// materials (buildcost.js: measured volume x real density); its cost shows on
// its palette button, unaffordable ones are greyed out, the materials are taken
// on place, 80 % comes back on delete (X) and 100 % on undo (Ctrl+Z).
// The mode is saved per planet ('planet-sim-mode-<fp>'), the receipts of what
// each placed piece cost too ('planet-sim-receipts-<fp>').
//
// main.js has two marked hook lines (installSurvival after the Cant is made,
// and survival.pickup on E when no door is in reach). Everything else here
// wraps existing objects' methods on the instance, so their own files are untouched.

import { prefabCost, pay, refund, canAfford, costLine, costTooltip, planPayment, MATERIAL_NAMES, fmtKg } from './buildcost.js';
import { Crafter, RECIPES, heatNear, MAT_LABEL, planCraft, focusItemId, FOCUS_NAMES } from './crafting.js';
import { Harvest, NOKEYS } from './harvest.js';
import { isItemBase } from './itemtables.js';   // RPG ITEMS hook (see items.js): weapons and cloaks are items now, made again for a new roll

export const MODES = ['creative', 'survival'];
export const DELETE_REFUND = 0.8;
export const UNDO_REFUND = 1;
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

// ---------- the mode, per planet ----------
export function loadMode(fp, storage = store()) {
  try { return storage && fp && storage.getItem('planet-sim-mode-' + fp) === 'survival' ? 'survival' : 'creative'; } catch { return 'creative'; }
}
export function saveMode(fp, mode, storage = store()) {
  try { if (storage && fp) storage.setItem('planet-sim-mode-' + fp, mode === 'survival' ? 'survival' : 'creative'); } catch { /* full */ }
}

// ---------- what each placed piece cost ----------
export class BuildLedger {
  constructor(storage = store()) { this.storage = storage; this.fp = null; this.map = new Map(); this.dirty = false; }
  static key(fp) { return 'planet-sim-receipts-' + fp; }
  set(id, receipt) { this.map.set(id, receipt); this.dirty = true; }
  take(id) { const r = this.map.get(id); if (r) { this.map.delete(id); this.dirty = true; } return r || null; }
  clear() { if (this.map.size) this.dirty = true; this.map.clear(); }
  loadForPlanet(fp) {
    this.fp = fp; this.map.clear(); this.dirty = false;
    if (!this.storage || !fp) return this;
    try {
      const o = JSON.parse(this.storage.getItem(BuildLedger.key(fp)) || 'null');
      if (o && Array.isArray(o.r)) for (const [id, rc] of o.r) if (Array.isArray(rc)) this.map.set(id, rc);
    } catch { this.map.clear(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try {
      const r = [...this.map].map(([id, rc]) => [id, rc.map((x) => ({ ...x, kg: +x.kg.toFixed(4) }))]);
      this.storage.setItem(BuildLedger.key(this.fp), JSON.stringify({ v: 1, r }));
      this.dirty = false; return true;
    } catch { return false; }
  }
}

// The cost of placing `prefabId` at `scale` (kg by material).
export function placeCost(prefabId, prefabs, scale = 1) {
  const c = prefabCost(prefabId, prefabs);
  if (scale === 1) return c;
  const k = scale ** 3, o = {};
  for (const [m, kg] of Object.entries(c)) o[m] = kg * k;
  return o;
}

// Wrap a WorldObjects-like object's place/remove/undo/clearAll (pure: tests use a fake).
// o: { pack, prefabs, ledger, isSurvival(), onBlocked(def, cost, plan), onPaid(def, cost), onRefund(kg, frac) }
export function wrapBuilder(wo, o) {
  if (wo.__survival) return wo;
  wo.__survival = true;
  const place0 = wo.place.bind(wo), remove0 = wo.remove.bind(wo), undo0 = wo.undo.bind(wo), clear0 = wo.clearAll.bind(wo);
  let undoing = false;
  wo.place = (id, pos, yaw, opts = {}) => {
    if (opts && opts.save === false) {
      const inst = place0(id, pos, yaw, opts);
      // an imported piece (no saved id) reuses an id: it was not paid for
      if (inst && opts.id == null) o.ledger.take(inst.id);
      return inst;
    }
    const def = o.prefabs[id];
    if (!def || !o.isSurvival()) return place0(id, pos, yaw, opts);
    const cost = placeCost(id, o.prefabs, (opts && opts.scale) || 1);
    const receipt = pay(o.pack, cost);
    if (!receipt) { if (o.onBlocked) o.onBlocked(def, cost, planPayment(o.pack.items, cost)); return null; }
    const inst = place0(id, pos, yaw, opts);
    if (!inst) { refund(o.pack, receipt, 1); return null; }
    o.ledger.set(inst.id, receipt);
    if (o.onPaid) o.onPaid(def, cost);
    return inst;
  };
  wo.remove = (id) => {
    const ok = remove0(id);
    if (ok) {
      const rc = o.ledger.take(id);
      if (rc) { const frac = undoing ? UNDO_REFUND : DELETE_REFUND; const kg = refund(o.pack, rc, frac); if (o.onRefund) o.onRefund(kg, frac); }
    }
    return ok;
  };
  wo.undo = () => { undoing = true; try { return undo0(); } finally { undoing = false; } };
  wo.clearAll = (persist = true) => {
    if (persist) {
      let kg = 0;
      for (const it of wo.items || []) { const rc = o.ledger.take(it.id); if (rc) kg += refund(o.pack, rc, DELETE_REFUND); }
      o.ledger.clear();
      if (kg && o.onRefund) o.onRefund(kg, DELETE_REFUND);
    }
    return clear0(persist);
  };
  return wo;
}

// ---------- the browser glue ----------
// d: { $, worldObjects, PREFABS, dig, fallingTrees, props, terrain, cant, buildMode() }
export function installSurvival(d) {
  const { $, worldObjects, PREFABS, dig, terrain } = d;
  const pack = dig.pack;
  const S = {
    fp: null, mode: 'creative',
    ledger: new BuildLedger(),
    crafter: new Crafter(pack, { grant: (id) => dig.grant(id) }),
    harvest: null,
    isSurvival: () => S.mode === 'survival',
  };
  S.harvest = new Harvest({ terrain, fallingTrees: d.fallingTrees, props: d.props, dig, $, isSurvival: S.isSurvival, buildMode: d.buildMode });

  const status = (s) => { const e = $('buildStatus'); if (e) e.textContent = s; };
  wrapBuilder(worldObjects, {
    pack, prefabs: PREFABS, ledger: S.ledger, isSurvival: S.isSurvival,
    onBlocked: (def, cost, plan) => status(`Not enough for ${def.name}: short ${Object.entries(plan.short).map(([m, kg]) => `${fmtKg(kg)} ${MATERIAL_NAMES[m] || m}`).join(', ')}`),
    onPaid: (def, cost) => { status(`Built ${def.name}: used ${costLine(cost, 4)}`); dig.renderDrawer(); },
    onRefund: (kg, frac) => { status(`${frac >= 1 ? 'Undone' : 'Taken down'}: ${fmtKg(kg)} of materials back in your pack (${Math.round(frac * 100)} %)`); dig.renderDrawer(); },
  });

  // ---- the Cant: in Survival a Verse's Ore Focus only counts if you have crafted it ----
  const cant = d.cant;
  if (cant && cant.castActive && !cant.__survival) {
    cant.__survival = true;
    const cast0 = cant.castActive.bind(cant);
    cant.castActive = (ctx) => {
      const v = cant.getActiveVerse && cant.getActiveVerse();
      if (!S.isSurvival() || !v || !v.focus || v.focus === 'none' || S.crafter.hasFocus(v.focus)) return cast0(ctx);
      const f = v.focus;
      v.focus = 'none';
      try {
        if (cant.onToast) cant.onToast(`You carry no ${FOCUS_NAMES[f] || f} focus: craft one in the pack (I). The Verse is spoken without it.`);
        return cast0(ctx);
      } finally { v.focus = f; }
    };
  }

  // ---- the frame: wraps digging2.js's step, which main.js calls every frame ----
  const step0 = dig.step.bind(dig);
  let lastSave = 0, lastUi = 0, heat = false, heatT = 0;
  dig.step = (dt, io) => {
    const now = performance.now();
    if (terrain.fp && terrain.fp !== S.fp) loadPlanet(terrain.fp);
    if (S.harvest.logAimed(io, now) && dig.active && terrain.ready) {
      step0(dt, { pos: io.pos, F: io.F, H: io.H, keys: NOKEYS, held: 0 });   // keeps the pack saving, the lens, etc.
      S.harvest.stepBuck(dt, io, now);
    } else step0(dt, io);
    S.harvest.frame(io, now);
    // crafting: hot work goes on only by a fire pit or hearth
    if (S.crafter.job) {
      if (now - heatT > 500) { heatT = now; heat = heatNear(worldObjects.items, io.pos); }
      const r = S.crafter.tick(dt, { heat });
      if (r) { dig.renderDrawer(); dig.toast(`Crafted: ${r.name}`); }
      if (now - lastUi > 250) { lastUi = now; updateCraftProgress(); }
    }
    if (now - lastSave > 2000) {
      lastSave = now;
      if (S.ledger.dirty) S.ledger.save();
      if (S.crafter.dirty) S.crafter.save();
      if (pack.dirty) pack.save();
    }
  };
  function loadPlanet(fp) {
    S.fp = fp;
    S.mode = loadMode(fp);
    S.ledger.loadForPlanet(fp);
    S.crafter.loadForPlanet(fp);
    S.harvest.loadForPlanet(fp);
    if (cant && cant.setMode) cant.setMode(S.mode);   // CANT COSTS hook (see cantcost.js): Survival = Discovery words
    renderModeButtons(); decoratePalette(); renderCraft();
  }
  S.setMode = (m) => {
    S.mode = m === 'survival' ? 'survival' : 'creative';
    if (S.fp) saveMode(S.fp, S.mode);
    if (cant && cant.setMode) cant.setMode(S.mode);   // CANT COSTS hook (see cantcost.js): Survival = Discovery words
    renderModeButtons(); decoratePalette(); renderCraft();
    dig.toast(S.mode === 'survival'
      ? 'Survival: building and crafting cost what your pack holds; throwing needs a stone'
      : 'Creative: building, crafting and throwing are free');
  };
  S.pickup = (pos, F) => S.harvest.pickup(pos, F);

  // ---- UI: the mode switches (World Builder drawer and pack drawer) ----
  const modeBtns = [];
  function makeModeRow(parent, before) {
    if (typeof document === 'undefined' || !parent) return;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;align-items:center;margin:2px 0 8px;font-size:12px';
    const lbl = document.createElement('span'); lbl.textContent = 'Mode'; lbl.style.cssText = 'opacity:0.7;margin-right:4px';
    row.appendChild(lbl);
    for (const m of MODES) {
      const b = document.createElement('button');
      b.textContent = m === 'creative' ? 'Creative' : 'Survival';
      b.title = m === 'creative' ? 'Building, crafting and throwing are free' : 'Building costs pack materials (80 % back on delete, 100 % on undo); crafting takes time and materials; throwing needs a stone';
      b.style.cssText = 'font-size:12px;padding:3px 10px';
      b.onclick = (e) => { e.stopPropagation(); S.setMode(m); };
      b.dataset.mode = m;
      row.appendChild(b); modeBtns.push(b);
    }
    parent.insertBefore(row, before || null);
  }
  function renderModeButtons() {
    for (const b of modeBtns) {
      const on = b.dataset.mode === S.mode;
      b.className = on ? 'active' : '';
      b.style.background = on ? (S.mode === 'survival' ? '#6b4a2a' : '#3b5878') : '';
      b.style.color = on ? '#fff' : '';
    }
  }
  if (typeof document !== 'undefined') {
    const builder = $('builder'), inv = $('invDrawer');
    if (builder) { const h = builder.querySelector('h2'); makeModeRow(builder, h ? h.nextSibling : builder.firstChild); }
    if (inv) { const h = inv.querySelector('h2'); makeModeRow(inv, h ? h.nextSibling : inv.firstChild); }
    renderModeButtons();
  }

  // ---- UI: the cost on each palette button ----
  const byName = new Map();
  const nameIndex = () => { byName.clear(); for (const def of Object.values(PREFABS)) if (!byName.has(def.name)) byName.set(def.name, def.id); };
  const costCache = new Map();
  const costOf = (id) => { let c = costCache.get(id); if (!c) { c = placeCost(id, PREFABS); costCache.set(id, c); } return c; };
  function decoratePalette() {
    const pal = typeof document !== 'undefined' && $('buildPalette');
    if (!pal) return;
    nameIndex();
    for (const b of pal.querySelectorAll('button')) {
      let id = b.dataset.prefab;
      if (!id) {
        id = byName.get(b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.nodeValue : b.textContent);
        if (!id) continue;
        b.dataset.prefab = id;
        const line = document.createElement('div');
        line.className = 'costLine';
        line.style.cssText = 'font-size:9.5px;opacity:0.72;line-height:1.25;margin-top:2px;white-space:normal';
        b.appendChild(line);
      }
      const cost = costOf(id);
      const line = b.querySelector('.costLine');
      const ok = !S.isSurvival() || canAfford(pack, cost);
      if (line) line.textContent = S.isSurvival() ? costLine(cost, 2) : `free (Survival: ${costLine(cost, 2)})`;
      b.title = `${PREFABS[id].name}\n${S.isSurvival() ? 'Costs' : 'Creative mode: free. In Survival it costs'}:\n${costTooltip(cost, pack.items)}`;
      b.style.opacity = ok ? '' : '0.45';
    }
  }
  if (typeof MutationObserver !== 'undefined' && $('buildPalette')) {
    new MutationObserver(() => decoratePalette()).observe($('buildPalette'), { childList: true });
  }
  if (worldObjects.onRegistry !== undefined) {
    const reg0 = worldObjects.onRegistry;
    worldObjects.onRegistry = () => { costCache.clear(); if (reg0) reg0(); decoratePalette(); };
  }

  // ---- UI: the workbench in the pack drawer ----
  let craftEl = null, progEl = null;
  function ensureCraftEl() {
    if (craftEl || typeof document === 'undefined') return craftEl;
    const inv = $('invDrawer');
    if (!inv) return null;
    craftEl = document.createElement('div');
    craftEl.id = 'craftBench';
    craftEl.style.cssText = 'margin-top:10px;border-top:1px solid #39404d;padding-top:8px;font-size:12px';
    inv.appendChild(craftEl);
    return craftEl;
  }
  function renderCraft() {
    const el = ensureCraftEl();
    if (!el) return;
    const creative = !S.isSurvival();
    const near = heatNear(worldObjects.items, d.pos || { x: 1e12, y: 0, z: 0 });
    const j = S.crafter.job;
    let html = `<div style="display:flex;justify-content:space-between;margin-bottom:4px"><b>Workbench</b><span class="dim" style="opacity:0.7">${creative ? 'Creative: free, at once' : near ? 'by a fire' : 'no fire pit near'}</span></div>`;
    if (j) {
      const r = RECIPES.find((x) => x.id === j.id);
      html += `<div style="margin:4px 0">${r ? r.name : j.id}${j.paused ? ' · <span style="color:#e0a060">paused: needs a fire pit or hearth within 6 m</span>' : ''}</div>`
        + `<div style="height:6px;background:#2a303a;border-radius:3px;overflow:hidden"><div id="craftProg" style="height:100%;width:${(S.crafter.progress() * 100).toFixed(1)}%;background:#c8924a"></div></div>`
        + `<div id="craftLeft" class="dim" style="opacity:0.7;margin:2px 0 4px">${leftTxt()}</div><button id="craftCancel" style="font-size:11px;padding:2px 8px">Cancel (all back)</button>`;
    }
    html += '<div style="display:grid;grid-template-columns:1fr;gap:3px;margin-top:6px">';
    for (const r of RECIPES) {
      if (r.group) continue;   // RPG ITEMS hook (see items.js): the armoury has its own list in the Gear section
      const owned = r.out.gear && pack.owns(r.out.gear) && !isItemBase(r.out.gear);   // RPG ITEMS hook: items can be made again
      const why = owned ? 'owned' : S.crafter.blocker(r, { creative });
      const ins = r.in.map(([m, kg]) => `${kg < 1 ? Math.round(kg * 1000) + ' g' : kg + ' kg'} ${MAT_LABEL[m] || m}`).join(' + ') + (r.fuel ? ` + ${r.fuel} kg fuel` : '');
      const have = r.out.focus ? ` · have ${pack.kgOf(focusItemId(r.out.focus)) > 0 ? 'one' : 'none'}` : '';
      html += `<button data-recipe="${r.id}" title="${r.name}\n${ins}\n${r.heat ? 'Needs a fire pit or hearth within 6 m. ' : ''}${r.min} min${why ? '\n' + why : ''}" style="text-align:left;font-size:11px;padding:4px 6px;${why ? 'opacity:0.5' : ''}">`
        + `<b>${r.name}</b>${have}<br><span style="opacity:0.7">${ins} · ${r.heat ? '🔥 ' : ''}${r.min} min</span></button>`;
    }
    html += '</div>';
    el.innerHTML = html;
    progEl = el.querySelector('#craftProg');
    const cancel = el.querySelector('#craftCancel');
    if (cancel) cancel.onclick = (e) => { e.stopPropagation(); S.crafter.cancel(); dig.renderDrawer(); };
    for (const b of el.querySelectorAll('button[data-recipe]')) {
      b.onclick = (e) => {
        e.stopPropagation();
        const r = RECIPES.find((x) => x.id === b.dataset.recipe);
        if (r.out.gear && pack.owns(r.out.gear) && !isItemBase(r.out.gear)) { dig.toast(`You already have the ${r.name}`); return; }   // RPG ITEMS hook
        const res = S.crafter.start(r.id, { creative: !S.isSurvival() });
        if (!res.ok) { dig.toast(`${r.name}: ${res.reason}`); return; }
        dig.toast(res.done ? `Crafted: ${r.name}` : `Started: ${r.name} (${r.min} min${r.heat ? ', by a fire' : ''})`);
        dig.renderDrawer();
      };
    }
  }
  function leftTxt() {
    const j = S.crafter.job;
    if (!j) return '';
    const s = Math.max(0, j.total - j.done);
    return `${s >= 3600 ? (s / 3600).toFixed(1) + ' h' : s >= 90 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s'} left`;
  }
  let lastPaused = null;
  function updateCraftProgress() {
    const inv = typeof document !== 'undefined' && $('invDrawer');
    if (!inv || !inv.classList.contains('open') || !craftEl) return;
    const j = S.crafter.job;
    if (!j || !progEl || j.paused !== lastPaused) { lastPaused = j ? j.paused : null; renderCraft(); return; }
    progEl.style.width = `${(S.crafter.progress() * 100).toFixed(1)}%`;
    const l = craftEl.querySelector('#craftLeft');
    if (l) l.textContent = leftTxt();
  }
  // every drawer redraw (digging2.js) also redraws the workbench and the palette costs
  const render0 = dig.renderDrawer.bind(dig);
  dig.renderDrawer = (open) => {
    const r = render0(open);
    renderCraft();
    decoratePalette();
    return r;
  };

  S.planCraft = (id) => planCraft(pack.items, RECIPES.find((r) => r.id === id));
  S.renderCraft = renderCraft;
  return S;
}
