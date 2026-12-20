// ITEMS (browser side of itemmath.js, gear.js, lootmath.js, itemcraft.js): the
// gear you carry and wear, random loot on the dead and in the deep, items on the
// ground, crafting armour and using crafting currencies, and the stats they give
// (stats.js). RPG.md has the design, the tables and every hook.
//
// No new key:
//   - I (the pack drawer): a Gear section at the top: the eleven slots, what you
//     carry, a tooltip with the item's figures and how it compares with what you
//     wear; click an item to wear it or take it off, its ▸ for salvage, dropping
//     and the crafting currencies; the Armoury list (armour, shields, cloaks,
//     foci, rings and charms) beside the workbench.
//   - E: takes an item lying on the ground (before talking, foraging and the
//     rest), or searches the dead as before (their gear is in what they carry).
//   - Key 1 still takes up the weapon: the one worn in the main hand.
// Survival: loot drops, crafting takes time and materials. Creative: a separate
// set of gear (saved apart from Survival's), crafting and currencies are free
// and at once, a Conjure row makes an item of each rarity; nothing drops.
//
// Hooks (on the instances, as the other modules do): body.update (its frame,
// after the body's), body.hurt (max_health), body.state.step (clo, carry,
// fatigue, mending), heard.js heardMeter.step (forgetting, the Choir's ear),
// survival.pickup and body.extraPrompt (E), survival.crafter (produce, blocker,
// tick: rolled items, the forge), dig.grant (#kit=all, crafted weapons become
// items), dig.renderDrawer (the Gear section), pack.addRemoved (the buried cache),
// pack.itemsKg (the load), livingWorld.onCreatureKilled (loot), weapons.js
// W.takeItem and W.chosen (key 1). main.js: one import and one install line.

import * as THREE from 'three';
import { Gear, LEGACY_ITEM_IDS } from './gear.js';
import { stats, statGet, statMul, fmtStat, healthScale, STAT_DEFS } from './stats.js';
import { baseById, isItemBase, isWeaponBase, SLOTS, SLOT_NAMES, RARITIES, RARITY_ORDER, CURRENCIES, CURRENCY_LIST, ARMOUR_MATS } from './itemtables.js';
import { describe, compareMods, salvageOf, applyCurrency, makeItem, pickBase, itemKg } from './itemmath.js';
import { rollKillDrop, rollGear, lootIlvl, cacheChance, rollCache } from './lootmath.js';
import { craftedItem, stationTier, hasForgePrefab, ITEM_RECIPES } from './itemcraft.js';
import { RECIPES, MAT_LABEL } from './crafting.js';
import { heardMeter, halfLifeH, HEARD } from './heard.js';
import { HIDE_CLOAK_CLO, BODY } from './bodymath.js';
import { EQUIPMENT, toolById } from './digrates.js';
import { MineralId } from './minerals.js';
import { fmtMass } from './pack.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TAKE_REACH = 2.6;          // m from your feet to an item on the ground
const LOOK_REACH = 7;            // m: the name shows when you look at it
const MARK_RANGE = 90;           // m: markers drawn within this
const MAX_MARKS = 30;
const EYE = 1.7;

export function installItems(d) {
  const { scene, livingWorld: lw, survival, body, dig, worldObjects, PREFABS, gloamFx, firstHour, terrain, $ } = d;
  if (!dig || !dig.pack || dig.__items) return null;
  dig.__items = true;
  const pack = dig.pack;
  const gear = new Gear();
  const I = { gear, stats, perfMs: 0, selected: null, foldGear: false, foldArmoury: true, armouryMat: 'all', look: null };
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const forgeExists = hasForgePrefab(PREFABS);
  const toast = (m) => { if (body && body.toast) body.toast(m); else if (dig.toast) dig.toast(m); };
  const pos = new THREE.Vector3(), U = new THREE.Vector3(0, 1, 0), F = new THREE.Vector3(0, 0, -1);
  let key = '', lastSave = 0, uiVer = -1, stationT = 0, station = 0;

  // ---------- the pack's load counts every item ----------
  pack.itemsKg = () => gear.totalKg;

  // ---------- keeping pack.js, weapons.js and the stats in step ----------
  function sync() {
    const want = gear.weaponIds();
    const cloakOn = gear.inSlot('cloak') && gear.inSlot('cloak').base === 'hide_cloak';
    for (const id of [...pack.gear]) if (LEGACY_ITEM_IDS(id) && !want.has(id) && !(id === 'hide_cloak' && cloakOn)) pack.gear.delete(id);
    for (const id of want) pack.gear.add(id);
    // the Hide Cloak keeps its old id while worn, so bodymath.js wornClo (and the
    // butchering note) still see it; its warmth is then not counted twice
    if (cloakOn) pack.gear.add('hide_cloak'); else pack.gear.delete('hide_cloak');
    const m = gear.mods();
    if (cloakOn) m.cold_clo = (m.cold_clo || 0) - HIDE_CLOAK_CLO;
    stats.set('gear', m);
    // key 1 takes the weapon in the main hand
    const W = typeof window !== 'undefined' ? window.__weapons : null;
    const mb = gear.mainBase();
    if (W) W.chosen = mb && isWeaponBase(mb) ? mb : (W.chosen && pack.owns(W.chosen) ? W.chosen : null);
    if (dig.tool && LEGACY_ITEM_IDS(dig.tool.id) && !pack.owns(dig.tool.id)) dig.tool = toolById('hands') || dig.tool;
    pack.dirty = true;
  }
  // stats that other systems keep their own way: digging and felling (digrates buffs)
  stats.onChange(() => {
    if (dig.addDigBuff) dig.addDigBuff('rpg-stats', { dig: statMul('dig_speed_pct'), fell: statMul('fell_speed_pct') });
  });

  function loadIfNeeded() {
    const fp = terrain && terrain.fp;
    if (!fp || pack.fp !== fp) return false;
    const mode = isSurv() ? 'survival' : 'creative';
    const k = fp + '|' + mode;
    if (k === key) return true;
    if (key && gear.dirty) gear.save();
    key = k;
    gear.loadFor(fp, mode);
    const made = gear.migrate([...pack.gear]);
    if (made.length) gear.save();
    I.selected = null;
    sync();
    renderGear();
    return true;
  }

  // ---------- wearing ----------
  function wear(uid) {
    const it = gear.get(uid);
    if (!it) return;
    const r = gear.equip(uid);
    if (!r.ok) return;
    sync();
    const b = baseById(it.base);
    if (b.kind === 'weapon') {
      const W = typeof window !== 'undefined' ? window.__weapons : null;
      if (dig.tool && isWeaponBase(dig.tool.id)) dig.selectTool(it.base);   // holding a weapon: take this one up now
      else if (W) toast(`${it.name}: key 1 takes it up`);
    } else toast(`You put on the ${it.name}`);
  }
  function takeOff(slot) { if (gear.unequip(slot)) sync(); }
  // put a new item on if its slot is empty
  function autoWear(it) { const s = gear.slotFor(it); if (s && !gear.equipped[s]) { gear.equip(it.uid, s); return true; } return false; }
  function gain(it, how) {
    if (!it) return false;
    if (!gear.add(it)) { toast('You can carry no more gear: salvage or drop something (I)'); return false; }
    const on = autoWear(it);
    sync();
    if (how) toast(`${how}: ${it.name} (${RARITIES[it.rarity].name.toLowerCase()})${on ? ', worn' : ''}`);
    return true;
  }
  // a selected weapon from the old drawer list goes into the main hand
  if (dig.selectTool) {
    const st0 = dig.selectTool.bind(dig);
    dig.selectTool = (idOrIdx) => {
      if (typeof idOrIdx === 'string' && isWeaponBase(idOrIdx)) {
        const it = gear.bestOf(idOrIdx);
        if (it && gear.slotOf(it.uid) !== 'main') { gear.equip(it.uid, 'main'); sync(); }
      }
      return st0(idOrIdx);
    };
  }

  // ---------- crafting: rolled items, the forge ----------
  const crafter = survival && survival.crafter;
  let crafting = null;
  if (crafter) {
    const produce0 = crafter.produce.bind(crafter);
    crafter.produce = (r) => {
      loadIfNeeded();
      if (r && r.out && r.out.make) {
        const it = craftedItem(r.out.make, isSurv() ? station : 3, Math.random, statGet('craft_ilvl'));
        gain(it, 'Made');
        return;
      }
      crafting = r;
      try { produce0(r); } finally { crafting = null; }
    };
    const blocker0 = crafter.blocker.bind(crafter);
    crafter.blocker = (r, ctx = {}) => {
      const why = blocker0(r, ctx);
      if (why || ctx.creative || !r || r.station !== 'forge' || !forgeExists) return why;
      return stationTier(worldObjects.items, pos) >= 3 ? '' : 'needs a forge or furnace within 6 m';
    };
    const tick0 = crafter.tick.bind(crafter);
    crafter.tick = (dt, ctx = {}) => {
      const j = crafter.job;
      const r = j && RECIPES.find((x) => x.id === j.id);
      if (r && r.station === 'forge' && forgeExists) ctx = { ...ctx, heat: !!ctx.heat && station >= 3 };
      return tick0(dt, ctx);
    };
  }
  if (dig.grant) {
    const gr0 = dig.grant.bind(dig);
    dig.grant = (id) => {
      loadIfNeeded();                                     // body.js grants #kit= while it switches mode: use the new mode's gear
      const added = gr0(id);
      const ids = id === 'all' ? EQUIPMENT.map((e) => e.id).filter(isItemBase) : isItemBase(id) ? [id] : [];
      for (const k of ids) {
        if (!crafting && gear.owns(k)) continue;           // #kit=all: one of each
        const b = baseById(k);
        const it = crafting ? craftedItem(k, isSurv() ? station : 3, Math.random, statGet('craft_ilvl')) : makeItem({ base: k, ilvl: b.ilvl, rarity: 'plain' });
        if (it && gear.add(it)) { if (crafting || k === 'hide_cloak') autoWear(it); if (crafting && it.rarity !== 'plain') toast(`Made: ${it.name} (${RARITIES[it.rarity].name.toLowerCase()})`); }
      }
      if (ids.length) sync();
      return added;
    };
  }

  // ---------- the body: Health, warmth, carrying, effort, mending ----------
  if (body && body.hurt) {
    const hurt0 = body.hurt;
    body.hurt = (pts, msg, fatigue = 0) => hurt0(pts * healthScale(), msg, fatigue);   // max_health: a bigger pool on the same bar
  }
  if (body && body.state && body.state.step) {
    const st = body.state, step0 = st.step.bind(st);
    st.step = (gdt, env = {}, act = {}) => {
      const clo = statGet('cold_clo'), carry = statGet('carry_kg'), fat = statGet('fatigue_pct'), regen = statGet('health_regen');
      if (clo) env.clo = Math.max(0.3, (env.clo || BODY.CLO) + clo);
      if (carry > 0 && act.load) act.load = Math.max(0, act.load - carry);
      const f0 = st.fatigue;
      const out = step0(gdt, env, act);
      if (fat && st.fatigue > f0) st.fatigue = clamp(f0 + (st.fatigue - f0) * statMul('fatigue_pct'), 0, 100);
      if (regen && st.health > 0) st.health = clamp(st.health + regen * Math.max(0, gdt) / 3600, 0, 100);
      return out;
    };
  }
  // the Heard meter: forgetting (a shorter half-life) and the Choir's ear
  if (!heardMeter.__items) {
    heardMeter.__items = true;
    const hs0 = heardMeter.step.bind(heardMeter);
    heardMeter.step = (dtReal, env = {}) => {
      const r = hs0(dtReal, env);
      const dt = Math.max(0, +dtReal || 0), fade = statGet('heard_fade_pct'), ear = statGet('heard_per_hour');
      if (dt && fade > 0 && heardMeter.value > HEARD.FLOOR) {
        const k = Math.exp(-Math.LN2 * dt * (fade / 100) / (halfLifeH(env) * 3600));
        heardMeter.value = HEARD.FLOOR + (heardMeter.value - HEARD.FLOOR) * k;
      }
      if (dt && ear > 0) heardMeter.add(ear * dt / 3600, 'gear');
      return heardMeter.total;
    };
  }

  // ---------- loot ----------
  const lootCtx = (p) => {
    const ws = firstHour && (firstHour.respawn || firstHour.siteCentre);
    const km = ws && p ? Math.hypot(ws.x - p.x, ws.y - p.y, ws.z - p.z) / 1000 : 0;
    const g = gloamFx && gloamFx.here ? gloamFx.here.strength || 0 : 0;
    return { kmFromWaystation: km, gloam: g };
  };
  if (lw && lw.onCreatureKilled) {
    lw.onCreatureKilled((ev) => {
      if (!isSurv() || !ev || !ev.agent) return;
      const a = ev.agent, horror = ev.kind === 'horror';
      const it = rollKillDrop(ev.id, { ...lootCtx(a.pos), horror });
      if (!it) return;
      if (!(ev.kind === 'npc' || ev.kind === 'monster') || !Array.isArray(ev.loot)) {   // horrors come apart, animals are carcasses: it lies on the ground
        gear.drop(it, a.pos);
        toast(horror ? `Something remains in the reek where it was: ${it.name}` : `Something glints where the ${ev.id.replace(/_/g, ' ')} fell`);
        return;
      }
      ev.loot.push({ id: it.uid, name: it.name, kind: 'gear', kg: itemKg(it), inst: it });
      a.loot = ev.loot;
      toast(`Something glints on the body (E: search it)`);
    });
  }
  const W0 = typeof window !== 'undefined' ? window.__weapons : null;
  if (W0) W0.takeItem = (inst) => { if (!gain(inst, null)) gear.drop(inst, foot(pos)); return true; };   // too much to carry: it stays on the ground at your feet

  // ---------- the buried cache (digging deep in Founder ground) ----------
  const cacheHoles = new WeakSet();
  const ar0 = pack.addRemoved.bind(pack);
  pack.addRemoved = (removed) => {
    const out = ar0(removed);
    try {
      const h = dig.hole;
      if (isSurv() && h && !cacheHoles.has(h)) {
        const ori = !!(removed && removed[MineralId.ORICHALCUM] > 0);
        const ctx = lootCtx(pos);
        const p = cacheChance({ depth: h.d, gloam: ctx.gloam, orichalcum: ori });
        if (p > 0 && Math.random() < p) {
          cacheHoles.add(h);
          const items = rollCache(lootIlvl('wight', ctx));
          const at = foot(pos);
          for (const it of items) gear.drop(it, at);
          toast(`Your pick rings on worked stone: a Founder cache, ${items.length} thing${items.length === 1 ? '' : 's'} (E)`);
        }
      }
    } catch (e) { /* never break digging */ }
    return out;
  };

  // ---------- E: items on the ground (first) ----------
  const tmpV = new THREE.Vector3();
  function foot(p) { const u = tmpV.copy(p).normalize(); return { x: p.x - u.x * EYE, y: p.y - u.y * EYE, z: p.z - u.z * EYE }; }
  function groundInReach(p) {
    if (I.look && gear.ground.includes(I.look)) {
      const f = foot(p), g = I.look;
      if ((g.x - f.x) ** 2 + (g.y - f.y) ** 2 + (g.z - f.z) ** 2 <= (TAKE_REACH + 1) ** 2) return g;
    }
    return gear.nearestGround(foot(p), TAKE_REACH);
  }
  if (survival && survival.pickup) {
    const pk0 = survival.pickup;
    survival.pickup = (p, f) => {
      const g = groundInReach(p);
      if (!g) return pk0(p, f);
      const it = gear.takeGround(g);
      if (!it) { toast('You can carry no more gear: salvage or drop something (I)'); return true; }
      const on = autoWear(it);
      sync();
      toast(`You take the ${it.name} (${RARITIES[it.rarity].name.toLowerCase()}${on ? ', worn' : ''})`);
      if (I.look === g) I.look = null;
      return true;
    };
  }
  if (body) {
    const ep0 = body.extraPrompt;
    body.extraPrompt = (p) => { const g = groundInReach(p); return g ? `E: take the ${g.item.name}` : ep0 ? ep0(p) : ''; };
  }

  // ---------- the frame (after the body's) ----------
  if (body && body.update) {
    const up0 = body.update;
    body.update = (io) => {
      up0(io);
      const t0 = performance.now();
      try { frame(io, t0); } catch (e) { I.errors = (I.errors || 0) + 1; I.lastError = e; }   // never break the frame (__items.lastError)
      I.perfMs += (performance.now() - t0 - I.perfMs) * 0.05;
    };
  }
  let lookT = 0;
  function frame(io, now) {
    pos.copy(io.pos); if (io.U) U.copy(io.U); if (io.F) F.copy(io.F);
    if (!loadIfNeeded()) return;
    if (now - stationT > 500) { stationT = now; station = worldObjects ? stationTier(worldObjects.items, pos) : 0; }
    markers.update();
    if (now - lookT > 100) { lookT = now; lookAt(); }
    if (now - lastSave > 3000) { lastSave = now; if (gear.dirty) gear.save(); }
    if (uiVer !== gear.version && drawerOpen()) renderGear();
  }

  // ---------- markers on the ground ----------
  const markers = makeMarkers(scene, gear, pos, isSurv);
  // the name of the item you look at
  let lookEl = null;
  function lookAt() {
    let best = null, bc = 0.985;
    for (const g of gear.ground) {
      const dx = g.x - pos.x, dy = g.y - pos.y, dz = g.z - pos.z, dd = Math.hypot(dx, dy, dz);
      if (dd > LOOK_REACH + EYE || dd < 1e-3) continue;
      const c = (dx * F.x + dy * F.y + dz * F.z) / dd;
      if (c > bc) { bc = c; best = g; }
    }
    I.look = best;
    if (typeof document === 'undefined' || !document.body) return;
    if (!lookEl) {
      lookEl = document.createElement('div');
      lookEl.id = 'rpgLook';
      lookEl.style.cssText = 'position:fixed;left:50%;top:calc(50% + 26px);transform:translateX(-50%);padding:2px 9px;border-radius:5px;background:rgba(12,10,8,0.66);font:12px/1.4 var(--font-text, system-ui, sans-serif);pointer-events:none;display:none;text-shadow:0 1px 2px #000';
      document.body.appendChild(lookEl);
    }
    if (!best) { lookEl.style.display = 'none'; return; }
    const R = RARITIES[best.item.rarity] || RARITIES.plain;
    lookEl.style.display = 'block';
    lookEl.style.color = R.color;
    const txt = `${best.item.name} · ${R.name.toLowerCase()}`;
    if (lookEl.textContent !== txt) lookEl.textContent = txt;
  }

  // ---------- the Gear section of the pack drawer (I) ----------
  const drawerOpen = () => { const inv = typeof document !== 'undefined' && $ && $('invDrawer'); return !!(inv && inv.classList.contains('open')); };
  let gearEl = null, tipEl = null;
  function ensureEl() {
    if (gearEl || typeof document === 'undefined' || !$) return gearEl;
    const inv = $('invDrawer');
    if (!inv) return null;
    gearEl = document.createElement('div');
    gearEl.id = 'rpgGear';
    gearEl.style.cssText = 'font-size:12px;margin:0 0 10px;border-bottom:1px solid #3a342b;padding-bottom:8px';
    const grid = $('toolGrid');
    inv.insertBefore(gearEl, grid || null);
    gearEl.addEventListener('click', onClick);
    gearEl.addEventListener('change', onChange);
    gearEl.addEventListener('mouseover', onHover);
    gearEl.addEventListener('mouseleave', () => hideTip());
    tipEl = document.createElement('div');
    tipEl.id = 'rpgTip';
    tipEl.style.cssText = 'position:fixed;right:300px;top:20px;width:250px;padding:8px 10px;background:rgba(18,15,12,0.97);border:1px solid #5a4c34;border-radius:8px;color:#e9dec4;font:12px/1.45 var(--font-text, system-ui, sans-serif);pointer-events:none;display:none;z-index:30';
    document.body.appendChild(tipEl);
    return gearEl;
  }
  const col = (it) => (RARITIES[it.rarity] || RARITIES.plain).color;
  function statLine() {
    const t = stats.all(), parts = [];
    const ac = (t.armour || 0) + (t.armour_cut || 0), ap = (t.armour || 0) + (t.armour_pierce || 0), ab = (t.armour || 0) + (t.armour_blunt || 0);
    if (ac || ap || ab) parts.push(`Armour ${Math.round(ac)} / ${Math.round(ap)} / ${Math.round(ab)} J`);
    for (const k of Object.keys(STAT_DEFS)) {
      if (/^armour/.test(k) || !t[k]) continue;
      parts.push(fmtStat(k, Math.round(t[k] * 100) / 100));
    }
    return parts.length ? parts.join(' · ') : 'Nothing worn that changes you.';
  }
  function itemTip(it, worn) {
    const D = describe(it);
    let h = `<div style="color:${D.color};font-weight:600">${esc(D.name)}</div><div style="opacity:0.7">${esc(D.rarity)} · ${esc(D.baseName)} · ${esc(D.slot)} · ${fmtMass(D.kg)} · level ${D.ilvl}</div>`;
    h += '<div style="margin-top:4px">';
    for (const l of D.lines) {
      const c = l.cls === 'base' ? '#d9cdb0' : l.cls === 'drawback' ? '#e28b8b' : l.cls === 'strong' ? '#cf9fff' : l.cls === 'relic' ? '#eda65a' : '#a9d9b4';
      h += `<div style="color:${c}">${esc(l.text)}</div>`;
    }
    h += '</div>';
    if (D.lore) h += `<div style="margin-top:4px;font-style:italic;color:#c9b38f">${esc(D.lore)}</div>`;
    if (worn !== undefined && worn !== it) {
      const cmp = compareMods(it, worn);
      h += `<div style="margin-top:6px;border-top:1px solid #3a342b;padding-top:4px;opacity:0.85">${worn ? `Against your ${esc(worn.name)}:` : 'The slot is empty:'}</div>`;
      if (!cmp.length) h += '<div style="opacity:0.7">no change</div>';
      for (const c of cmp.slice(0, 8)) h += `<div style="color:${c.better ? '#8fd3a0' : '#e28b8b'}">${esc(c.text)}</div>`;
    }
    return h;
  }
  function currencyCount(k) { const c = CURRENCIES[k]; return Math.floor((pack.kgOf(c.id) + 1e-6) / c.unit); }
  function renderGear() {
    const el = ensureEl();
    if (!el) return;
    uiVer = gear.version;
    const surv = isSurv();
    const wornKg = gear.worn().reduce((s, it) => s + itemKg(it), 0);
    let h = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>Gear</b><span style="opacity:0.7">${fmtMass(wornKg)} worn · ${gear.items.length} carried <button data-act="foldGear" style="font-size:10px;padding:0 5px;margin-left:4px">${I.foldGear ? '▸' : '▾'}</button></span></div>`;
    if (!I.foldGear) {
      h += `<div style="opacity:0.75;font-size:11px;line-height:1.4;margin-bottom:6px">${esc(statLine())}</div>`;
      h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:3px">';
      for (const s of SLOTS) {
        const it = gear.inSlot(s);
        h += `<div data-slot="${s}" ${it ? `data-uid="${esc(it.uid)}"` : ''} style="padding:3px 5px;border:1px solid #3a342b;border-radius:5px;cursor:${it ? 'pointer' : 'default'};min-height:30px;background:${it ? 'rgba(48,41,32,0.7)' : 'transparent'}" title="${it ? 'Click: take it off' : ''}">`
          + `<div style="font-size:9.5px;opacity:0.55">${SLOT_NAMES[s]}</div><div style="font-size:11px;color:${it ? col(it) : '#6b6252'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${it ? esc(it.name) : '—'}</div></div>`;
      }
      h += '</div>';
      const carried = gear.items.filter((it) => !gear.slotOf(it.uid));
      h += `<div style="font-size:11px;opacity:0.6;margin:6px 0 2px">Carried${carried.length ? ' (click to wear)' : ': nothing else'}</div>`;
      carried.sort((a, b) => RARITIES[b.rarity].rank - RARITIES[a.rarity].rank || b.ilvl - a.ilvl);
      for (const it of carried) {
        h += `<div style="display:flex;align-items:center;gap:4px;padding:1px 0"><span data-uid="${esc(it.uid)}" data-act="wear" style="flex:1;cursor:pointer;color:${col(it)};overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.name)}</span>`
          + `<span style="opacity:0.55;font-size:10.5px">${fmtMass(itemKg(it))}</span><button data-act="sel" data-uid="${esc(it.uid)}" style="font-size:10px;padding:0 5px" title="Salvage, drop, currencies">▸</button></div>`;
      }
      const sel = I.selected && gear.get(I.selected);
      if (sel) h += detailHtml(sel);
      // currencies held
      const held = CURRENCY_LIST.filter((k) => currencyCount(k) > 0);
      if (held.length) h += `<div style="font-size:10.5px;opacity:0.7;margin-top:4px">Currencies: ${held.map((k) => `${esc(CURRENCIES[k].name)} ×${currencyCount(k)}`).join(' · ')}</div>`;
      if (!surv) {
        h += '<div style="font-size:11px;opacity:0.6;margin:6px 0 2px">Creative: conjure an item</div><div style="display:flex;gap:3px;flex-wrap:wrap">';
        for (const r of RARITY_ORDER) h += `<button data-act="conjure" data-r="${r}" style="font-size:10.5px;padding:2px 6px;color:${RARITIES[r].color}">${RARITIES[r].name}</button>`;
        h += '</div>';
      }
      h += armouryHtml(surv);
    }
    el.innerHTML = h;
  }
  function detailHtml(it) {
    const s = gear.slotOf(it.uid);
    let h = `<div style="margin-top:6px;padding:6px;border:1px solid #5a4c34;border-radius:6px;background:rgba(30,26,20,0.85)">${itemTip(it, s ? undefined : gear.inSlot(gear.slotFor(it)))}`;
    h += '<div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:6px">';
    h += s ? `<button data-act="off" data-slot="${s}" style="font-size:10.5px;padding:2px 6px">Take off</button>` : `<button data-act="wear" data-uid="${esc(it.uid)}" style="font-size:10.5px;padding:2px 6px">Wear</button>`;
    const sv = salvageOf(it).map((x) => `${fmtMass(x.kg)} ${x.name.toLowerCase()}`).join(', ');
    h += `<button data-act="salvage" data-uid="${esc(it.uid)}" title="Break it down: ${esc(sv)}" style="font-size:10.5px;padding:2px 6px">Salvage</button>`;
    h += `<button data-act="drop" data-uid="${esc(it.uid)}" style="font-size:10.5px;padding:2px 6px">Drop</button>`;
    h += '</div><div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:4px">';
    const surv = isSurv();
    for (const k of CURRENCY_LIST) {
      const n = currencyCount(k);
      if (surv && !n) continue;
      h += `<button data-act="cur" data-k="${k}" data-uid="${esc(it.uid)}" title="${esc(CURRENCIES[k].does)}" style="font-size:10px;padding:1px 5px">${esc(CURRENCIES[k].name)}${surv ? ` ×${n}` : ''}</button>`;
    }
    h += `</div><div style="font-size:10px;opacity:0.55;margin-top:3px">Salvage gives: ${esc(sv || 'nothing')}</div></div>`;
    return h;
  }
  function armouryHtml(surv) {
    let h = `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><b style="font-size:12px">Armoury</b><button data-act="foldArmoury" style="font-size:10px;padding:0 5px">${I.foldArmoury ? '▸' : '▾'}</button></div>`;
    if (I.foldArmoury) return h;
    const where = surv ? ['by hand', 'at a fire pit', 'at a hearth', 'at a forge'][station] : 'Creative: free, at once';
    h += `<div style="font-size:10.5px;opacity:0.7;margin:2px 0 4px">Made ${esc(where)}: better stations make better pieces.${forgeExists ? '' : ' (No forge in this build yet: forge work takes any fire.)'}</div>`;
    const mats = ['all', ...Object.keys(ARMOUR_MATS), 'other'];
    h += `<select data-act="mat" style="font-size:11px;margin-bottom:4px;width:100%">${mats.map((m) => `<option value="${m}" ${m === I.armouryMat ? 'selected' : ''}>${m === 'all' ? 'All materials' : m === 'other' ? 'Shields, cloaks, foci, rings, charms' : ARMOUR_MATS[m].adj}</option>`).join('')}</select>`;
    const list = ITEM_RECIPES.filter((r) => r.group === 'armoury' && (I.armouryMat === 'all' || (I.armouryMat === 'other' ? !ARMOUR_MATS[baseById(r.out.make).mat] || baseById(r.out.make).kind !== 'armour' : baseById(r.out.make).kind === 'armour' && baseById(r.out.make).mat === I.armouryMat)));
    h += '<div style="display:grid;grid-template-columns:1fr;gap:3px">';
    for (const r of list) {
      const why = crafter ? crafter.blocker(r, { creative: !surv }) : '';
      const ins = r.in.map(([m, kg]) => `${kg < 1 ? Math.round(kg * 1000) + ' g' : kg + ' kg'} ${MAT_LABEL[m] || m}`).join(' + ') + (r.fuel ? ` + ${r.fuel} kg fuel` : '');
      const b = baseById(r.out.make);
      h += `<button data-recipe="${r.id}" title="${esc(`${r.name} (${fmtMass(b.kg)})\n${ins}\n${r.station === 'forge' ? 'Needs a forge. ' : r.heat ? 'Needs a fire within 6 m. ' : ''}${r.min} min${why ? '\n' + why : ''}`)}" style="text-align:left;font-size:11px;padding:3px 6px;${why ? 'opacity:0.5' : ''}">`
        + `<b>${esc(r.name)}</b> <span style="opacity:0.6">${fmtMass(b.kg)}</span><br><span style="opacity:0.7">${esc(ins)} · ${r.station === 'forge' ? '⚒ ' : r.heat ? '🔥 ' : ''}${r.min} min</span></button>`;
    }
    h += '</div>';
    return h;
  }
  function onChange(e) {
    const t = e.target;
    if (t && t.dataset && t.dataset.act === 'mat') { I.armouryMat = t.value; renderGear(); }
  }
  function onClick(e) {
    const t = e.target.closest && e.target.closest('[data-act],[data-slot],[data-recipe]');
    if (!t) return;
    e.stopPropagation();
    const act = t.dataset.act, uid = t.dataset.uid;
    if (t.dataset.recipe) return startRecipe(t.dataset.recipe);
    if (!act && t.dataset.slot) { if (gear.inSlot(t.dataset.slot)) { takeOff(t.dataset.slot); hideTip(); renderGear(); } return; }
    if (act === 'foldGear') I.foldGear = !I.foldGear;
    else if (act === 'foldArmoury') I.foldArmoury = !I.foldArmoury;
    else if (act === 'wear') { wear(uid); hideTip(); }
    else if (act === 'off') takeOff(t.dataset.slot);
    else if (act === 'sel') I.selected = I.selected === uid ? null : uid;
    else if (act === 'salvage') salvage(uid);
    else if (act === 'drop') dropItem(uid);
    else if (act === 'cur') useCurrency(uid, t.dataset.k);
    else if (act === 'conjure') conjure(t.dataset.r);
    else if (act === 'mat') return;
    renderGear();
    if (dig.renderDrawer) dig.renderDrawer();
  }
  function startRecipe(id) {
    if (!crafter) return;
    const r = RECIPES.find((x) => x.id === id);
    if (!r) return;
    const res = crafter.start(r.id, { creative: !isSurv() });
    if (!res.ok) { toast(`${r.name}: ${res.reason}`); return; }
    if (!res.done) toast(`Started: ${r.name} (${r.min} min${r.station === 'forge' ? ', at a forge' : r.heat ? ', by a fire' : ''})`);
    if (dig.renderDrawer) dig.renderDrawer();
  }
  function salvage(uid) {
    const it = gear.get(uid);
    if (!it) return;
    gear.remove(uid);
    const out = salvageOf(it);
    for (const x of out) pack._add(x.id, x.name, x.kind, x.kg);
    I.selected = null;
    sync();
    toast(`Salvaged the ${it.name}: ${out.map((x) => `${fmtMass(x.kg)} ${x.name.toLowerCase()}`).join(', ') || 'nothing worth keeping'}`);
  }
  function dropItem(uid) {
    const it = gear.remove(uid);
    if (!it) return;
    gear.drop(it, foot(pos));
    I.selected = null;
    sync();
    toast(`You set down the ${it.name}`);
  }
  function useCurrency(uid, k) {
    const it = gear.get(uid), c = CURRENCIES[k];
    if (!it || !c) return;
    const surv = isSurv();
    if (surv && currencyCount(k) < 1) { toast(`You have no ${c.name}`); return; }
    const before = it.name;
    const r = applyCurrency(it, k);
    if (!r.ok) { toast(`${c.name}: ${r.reason}`); return; }
    if (surv) { const p = pack.items[c.id]; p.kg -= c.unit; if (p.kg <= 1e-6) delete pack.items[c.id]; pack.dirty = true; }
    if (r.heard && surv) heardMeter.add(r.heard, 'gear');
    gear.touch();
    sync();
    toast(`${c.name} on the ${before}: ${it.name}${r.heard ? '. Far below, something turns to listen.' : ''}`);
  }
  function conjure(rarity) {
    const lvl = 30;
    const it = rarity === 'relic' ? makeItem({ rarity: 'relic', ilvl: lvl }) : (() => { const b = pickBase(lvl, Math.random); return b ? makeItem({ base: b.id, ilvl: lvl, rarity }) : null; })();
    gain(it, 'Conjured');
  }
  function onHover(e) {
    const t = e.target.closest && e.target.closest('[data-uid]');
    if (!t || !tipEl) { hideTip(); return; }
    const it = gear.get(t.dataset.uid);
    if (!it) { hideTip(); return; }
    const s = gear.slotOf(it.uid);
    tipEl.innerHTML = itemTip(it, s ? undefined : gear.inSlot(gear.slotFor(it)));
    tipEl.style.display = 'block';
    const y = clamp((e.clientY || 40) - 20, 10, (typeof innerHeight === 'number' ? innerHeight : 800) - tipEl.offsetHeight - 10);
    tipEl.style.top = `${y}px`;
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }
  if (dig.renderDrawer) {
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      const r = rd0(open);
      if (open || drawerOpen()) renderGear(); else uiVer = -1;   // closed: redrawn when it opens (frame)
      if (open === false) hideTip();
      return r;
    };
  }

  // ---------- console ----------
  I.give = (baseOrRarity, ilvl = 30) => { const it = RARITIES[baseOrRarity] ? rollGear('warden', ilvl, Math.random) : makeItem({ base: baseOrRarity, ilvl, rarity: 'storied' }); return gain(it, 'Given') ? it : null; };
  I.dropHere = (it) => gear.drop(it || rollGear('troll', 32, Math.random), foot(pos));
  I.perf = () => ({ ms: +I.perfMs.toFixed(3), ground: gear.ground.length, carried: gear.items.length, marks: markers.shown });
  I.sync = sync; I.wear = wear; I.takeOff = takeOff; I.salvage = salvage; I.useCurrency = useCurrency; I.render = renderGear; I._frame = frame;   // _frame: for tools/perf/smoke-items.mjs
  if (typeof window !== 'undefined') window.__items = I;
  return I;
}

// ---------- markers: a small glowing rhombus and a faint beam, coloured by rarity ----------
function makeMarkers(scene, gear, pos, isSurv) {
  const M = { shown: 0, update: () => {} };
  if (!scene) return M;
  const root = new THREE.Group();
  root.name = 'item-markers';
  scene.add(root);
  const gem = new THREE.OctahedronGeometry(0.11, 0);
  const beam = new THREE.CylinderGeometry(0.012, 0.012, 1.4, 5);
  const mats = {}, beamMats = {};
  for (const [k, r] of Object.entries(RARITIES)) {
    mats[k] = new THREE.MeshBasicMaterial({ color: new THREE.Color(r.color) });
    beamMats[k] = new THREE.MeshBasicMaterial({ color: new THREE.Color(r.color), transparent: true, opacity: 0.32, depthWrite: false });
  }
  const pool = [];
  for (let i = 0; i < MAX_MARKS; i++) {
    const g = new THREE.Group();
    const a = new THREE.Mesh(gem, mats.plain), b = new THREE.Mesh(beam, beamMats.plain);
    a.position.y = 0.22; b.position.y = 0.85;
    g.add(a, b); g.visible = false; g.userData = { a, b, rarity: 'plain' };
    root.add(g); pool.push(g);
  }
  const UP = new THREE.Vector3(0, 1, 0), u = new THREE.Vector3();
  let spin = 0;
  M.update = () => {
    spin += 0.03;
    let n = 0;
    const list = gear.ground;
    for (let i = 0; i < list.length && n < MAX_MARKS; i++) {
      const gi = list[i];
      const dx = gi.x - pos.x, dy = gi.y - pos.y, dz = gi.z - pos.z;
      if (dx > MARK_RANGE || dx < -MARK_RANGE || dy > MARK_RANGE || dy < -MARK_RANGE || dz > MARK_RANGE || dz < -MARK_RANGE) continue;
      const m = pool[n++];
      const r = gi.item.rarity;
      if (m.userData.rarity !== r) { m.userData.rarity = r; m.userData.a.material = mats[r] || mats.plain; m.userData.b.material = beamMats[r] || beamMats.plain; }
      m.position.set(dx, dy, dz);
      u.set(gi.x, gi.y, gi.z).normalize();
      m.quaternion.setFromUnitVectors(UP, u);
      m.userData.a.rotation.y = spin;
      m.visible = true;
    }
    for (let i = n; i < MAX_MARKS; i++) pool[i].visible = false;
    M.shown = n;
  };
  return M;
}
