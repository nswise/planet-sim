// WEAPONS (browser side of weaponmath.js): holding a weapon, swinging,
// thrusting, blocking, drawing a bow and whirling a sling, what the blow or the
// arrow meets, how the creature takes it, and its blows back at you.
// WEAPONS.md has the design and the figures.
//
// Controls (no new key):
//   - Key 1 takes the weapon chosen in the pack drawer (I; the last one made, at
//     first); 1 again goes back to bare hands (fists are a weapon too). Key 4
//     holds the axe (Stone Axe or Woodcutter Axe), key 3 a pick, key 2 a shovel:
//     all can be swung at a creature.
//   - With the pointer locked and not in build (B) or dig (V) mode, walking:
//     left click strikes (a swing or a thrust; it lands after a short wind-up);
//     right click held blocks (a spear braces: a creature that charges onto it
//     takes the point). Bow and sling: hold left to draw or whirl, release to
//     loose; right click cancels.
// Survival: blows cost Fatigue; arrows and sling stones come from the pack.
//
// Hooks (installed on the instances, as creaturehunt.js does): it wraps
// livingWorld.update (its frame, before creaturehunt's: arrows, swings,
// hostility), livingWorld.minds.hit (every blow, stone and boulder goes
// through strike(), so people, monsters and horrors can be hurt and killed),
// minds.onBite (the creatures' blows, per kind, with blocking), minds.onKill
// (the killed hook), dig.selectTool (key 1), dig.grant (a new weapon is taken
// up), dig.renderDrawer (the weapons list), survival.pickup and
// body.extraPrompt (E: search the dead). For step 4 (factions):
// livingWorld.onCreatureHurt(fn) and livingWorld.onCreatureKilled(fn).
// main.js: one import and one install line, marked "WEAPONS hook".

import * as THREE from 'three';
import { KINDS, DENSITY, throwSpeed } from './bodies.js';
import { CREATURE_SPECS } from './creaturemath.js';
import { BODY } from './bodymath.js';
import { fmtMass } from './pack.js';
import {
  WEAPONS, weaponSpec, isWeapon, blowJ, woundHarm, hurtReaction, HOSTILE_S, CALL_M, ARMED, attackOf, blockedHp,
  blowFatigue, meleeTarget, sweepHit, arrowSpeed, drawOf, slingSpeed, SLING, BOW, ARROW_KG, ARROW_MAT, lootOf,
} from './weaponmath.js';
import { stillInReach } from './combatmath.js';   // COMBAT hook (see combatmath.js, combat.js): a body marked at the click is still struck if it is near
import { blowMul, fireJ, attackSpeedMul, blockShare, armourHp, statMul } from './stats.js';   // RPG STATS hook (see stats.js, RPG.md)
import { attackBlow } from './itemtables.js';   // RPG STATS hook: the edge and energy of each creature's blow, for armour

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const MAX_ARROWS = 16;
const ARROW_R = 0.006;                    // m: the physics sphere standing in for the shaft (drag ~ an arrow's)
const LOOT_REACH = 2.8;                   // m from your feet
const HORROR_RULE_KEY = 'planet-sim-horror-rule';
const nameOf = (id) => (CREATURE_SPECS[id] ? CREATURE_SPECS[id].name.toLowerCase().replace(/^woodland |^timber |^river /, '') : id);
const theName = (id) => (CREATURE_SPECS[id] ? `the ${nameOf(id)}` : 'it');

export function installWeapons(d) {
  const { scene, camera, livingWorld: lw, props, survival, body, dig, fire, $ } = d;
  if (!lw || lw.__weapons) return null;
  lw.__weapons = true;
  const minds = lw.minds, pack = dig.pack;
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const W = {
    chosen: null, phase: 'idle', t: 0, held: 0, blocking: false, spec: null, walking: false,
    perfMs: 0, hurtFns: [], killFns: [], arrows: [], gone: [], msg: '', msgT: 0, lastHit: null,
    pos: new THREE.Vector3(), F: new THREE.Vector3(0, 0, -1), U: new THREE.Vector3(0, 1, 0),
  };
  if (!KINDS.slingstone) KINDS.slingstone = { radius: SLING.STONE_R, density: DENSITY.granite, look: 'granite' };   // a 0.25 kg sling stone (bodies.js KINDS)
  const now = () => (minds.ctx ? minds.ctx.now || 0 : 0);
  const toast = (msg, big = false) => {
    W.msg = msg; W.msgT = performance.now() + 2200;
    if (big && body && body.toast) body.toast(msg);
  };

  // ---------- the held weapon ----------
  const held = () => (dig.tool ? weaponSpec(dig.tool.id) : null);
  const bestWeapon = () => { let b = null; for (const w of WEAPONS) if (pack.owns(w.id)) b = w.id; return b; };
  if (dig.selectTool) {
    const st0 = dig.selectTool.bind(dig);
    dig.selectTool = (idOrIdx) => {
      cancelAction();
      // key 1: the chosen weapon, or (holding one) back to bare hands
      if (idOrIdx === 0) {
        const want = W.chosen && pack.owns(W.chosen) ? W.chosen : bestWeapon();
        if (want && !isWeapon(dig.tool && dig.tool.id)) { st0(want); W.chosen = want; announce(); return; }
        st0(0); announce(); return;
      }
      st0(idOrIdx);
      if (typeof idOrIdx === 'string' && isWeapon(idOrIdx) && pack.owns(idOrIdx)) W.chosen = idOrIdx;
      announce();
    };
  }
  function announce() {
    const w = held();
    if (!w || !isWeapon(w.id)) return;
    const how = w.blow === 'shoot' ? 'hold left mouse to draw, release to loose' : w.blow === 'sling' ? 'hold left mouse to whirl, release to loose'
      : `left click ${w.blow === 'thrust' ? 'thrusts' : 'strikes'}, hold right to ${w.brace ? 'brace' : 'block'}`;
    toast(`${w.name}: ${how}`);
  }
  if (dig.grant) {
    const gr0 = dig.grant.bind(dig);
    dig.grant = (id) => {
      const added = gr0(id);
      const w = added && added.find((k) => isWeapon(k));
      if (w && id !== 'all') { W.chosen = w; toast(`${weaponSpec(w).name} made: key 1 takes it`, true); }
      return added;
    };
  }
  if (dig.renderDrawer) {
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      rd0(open);
      const grid = typeof document !== 'undefined' && $ && $('toolGrid');
      if (!grid) return;
      const h = document.createElement('div');
      h.className = 'dim'; h.style.cssText = 'grid-column:1/-1;font-size:11px;margin-top:4px';
      const arrows = Math.floor(pack.kgOf('arrows') / ARROW_KG.arrows + 1e-6) + Math.floor(pack.kgOf('iron arrows') / ARROW_KG['iron arrows'] + 1e-6);
      h.textContent = `Weapons (key 1 takes the one chosen, 1 again bare hands)${pack.owns('self_bow') ? ` · ${arrows} arrow${arrows === 1 ? '' : 's'}` : ''}`;
      grid.appendChild(h);
      for (const w of WEAPONS) {
        const own = pack.owns(w.id), b = document.createElement('button');
        b.textContent = `${w.name}${w.id === W.chosen ? ' (1)' : ''}`;
        if (dig.tool && dig.tool.id === w.id) b.className = 'active';
        if (!own) { b.style.opacity = '0.4'; b.title = 'Not made yet (crafting)'; } else b.title = `${w.kg} kg · ${w.blow === 'shoot' || w.blow === 'sling' ? w.blow === 'shoot' ? 'bow' : 'sling' : `${w.blow}, ${w.reach} m reach, ${w.edge}`}`;
        b.onclick = () => { if (own) dig.selectTool(w.id); else toast(`You have not made the ${w.name} yet`); };
        grid.appendChild(b);
      }
    };
  }

  // ---------- input ----------
  const modesOk = () => !(d.buildMode && d.buildMode()) && !(d.digMode && d.digMode()) && W.walking;
  function cancelAction() { if (W.phase === 'draw') W.phase = 'idle'; W.blocking = false; }
  if (typeof addEventListener === 'function') {
    addEventListener('mousedown', (e) => {
      if (typeof document === 'undefined' || !document.pointerLockElement || !modesOk()) return;
      const w = held();
      if (!w) return;
      if (e.button === 0) primaryDown(w);
      else if (e.button === 2) { if (W.phase === 'draw') { W.phase = 'idle'; toast('Let the draw down'); } else if (w.block > 0) W.blocking = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 2) W.blocking = false;
      if (e.button === 0 && W.phase === 'draw') release();
    });
    addEventListener('contextmenu', (e) => { if (typeof document !== 'undefined' && document.pointerLockElement && held()) e.preventDefault(); });
    addEventListener('blur', () => { W.blocking = false; if (W.phase === 'draw') W.phase = 'idle'; });
  }
  function primaryDown(w) {
    if (W.phase !== 'idle' || W.blocking) return;
    W.spec = w;
    if (w.blow === 'shoot') {
      if (isSurv() && !arrowItem()) { toast('No arrows in your pack: make some (crafting)'); return; }
      W.phase = 'draw'; W.t = 0;
      return;
    }
    if (w.blow === 'sling') { W.phase = 'draw'; W.t = 0; return; }
    W.phase = 'wind'; W.t = 0;
    W.clickT = meleeTarget(lw.agents, W.pos, W.F, w);   // COMBAT hook (see combat.js): what was under the crosshair at the click
    spendFatigue(w);
  }
  function spendFatigue(w, share = 1) {
    if (!isSurv() || !body || !body.state) return;
    const st = body.state;
    st.fatigue = clamp(st.fatigue + share * blowFatigue(w, BODY.MET, BODY.FATIGUE_SUSTAIN_W, BODY.FATIGUE_W_PER_PT), 0, 100);
    if (body.run) body.run.dirty = true;
  }
  const fatigueNow = () => (isSurv() && body && body.state ? body.state.fatigue : 0);
  const arrowItem = () => (pack.kgOf('iron arrows') >= ARROW_KG['iron arrows'] - 1e-6 ? 'iron arrows' : pack.kgOf('arrows') >= ARROW_KG.arrows - 1e-6 ? 'arrows' : null);

  function release() {
    const w = W.spec, heldS = W.t;
    W.phase = 'recover'; W.t = 0;
    spendFatigue(w);
    if (w.blow === 'shoot') shootArrow(drawOf(heldS));
    else slingStone(clamp(heldS / SLING.FULL_S, 0, 1));
  }
  function shootArrow(draw) {
    let item = arrowItem();
    if (!item && isSurv()) { toast('No arrows left'); return; }
    if (!item) item = 'iron arrows';
    const m = ARROW_KG[item];
    if (isSurv()) {
      const it = pack.items[item];
      it.kg -= m; if (it.kg <= 1e-6) delete pack.items[item];
      pack.dirty = true;
    }
    const v = arrowSpeed(draw, m);
    const P = W.pos, F = W.F, U = W.U;
    const cv = props.ctx && props.ctx.walking && props.camVel ? props.camVel : { x: 0, y: 0, z: 0 };
    const rho = m / ((4 / 3) * Math.PI * ARROW_R ** 3);
    const b = props.spawnProjectile({
      radius: ARROW_R, density: rho, look: 'oak',
      pos: { x: P.x + F.x * 0.6 - U.x * 0.05, y: P.y + F.y * 0.6 - U.y * 0.05, z: P.z + F.z * 0.6 - U.z * 0.05 },
      vel: { x: F.x * v + cv.x, y: F.y * v + cv.y, z: F.z * v + cv.z },
      data: { arrow: true },
      onHit: () => 'remove',   // an arrow that misses breaks or is lost in the grass (no recovery yet)
    });
    if (!b) return;
    if (W.arrows.length >= MAX_ARROWS) W.arrows.shift();
    W.arrows.push({ b, px: b.x, py: b.y, pz: b.z, m, mat: ARROW_MAT[item], age: 0 });
    toast(`Loosed an arrow · ${v.toFixed(0)} m/s (${Math.round(0.5 * m * v * v)} J)`);
  }
  function slingStone(c) {
    if (!props.throwStone) return;
    const k = KINDS.slingstone, m = k.density * (4 / 3) * Math.PI * k.radius ** 3;
    const b = props.throwStone(c, 'slingstone');   // takes the stone from the pack (Survival), as T does
    if (!b) return;
    const cv = props.ctx && props.ctx.walking && props.camVel ? props.camVel : { x: 0, y: 0, z: 0 };
    const sp0 = throwSpeed(m, c), vs = slingSpeed(m, c), f = vs / Math.max(0.1, sp0);
    b.vx = (b.vx - cv.x) * f + cv.x; b.vy = (b.vy - cv.y) * f + cv.y; b.vz = (b.vz - cv.z) * f + cv.z;
    if (props.toast) props.toast(`Slung a stone · ${vs.toFixed(0)} m/s (${Math.round(0.5 * m * vs * vs)} J)`);
  }

  // ---------- the blow lands ----------
  function landBlow(w) {
    // COMBAT hook (see combatmath.js): the capsules under the crosshair, else the swing's cone, else the body marked at the click
    const t = meleeTarget(lw.agents, W.pos, W.F, w) || (W.clickT ? stillInReach(W.clickT.agent, W.pos, W.F, w) : null);
    W.clickT = null;
    if (!t) { if (w.cls !== 'fist') toast('Missed'); if (W.onMiss) W.onMiss(w); return; }
    const J = blowJ(w, fatigueNow());
    strike(t.agent, blowMul({ J, edge: w.edge, mat: w.mat, land: 0.6 + 0.4 * Math.random(), source: 'melee', weapon: w.id, at: { x: t.x, y: t.y, z: t.z }, dir: { x: W.F.x, y: W.F.y, z: W.F.z } }, w, t.agent));   // RPG STATS hook (see stats.js): melee_dmg_pct, horror_dmg_pct, crit_chance
    if (fireJ() > 0 && !t.agent.dead && t.agent.hp > 0) strike(t.agent, { J: fireJ(), edge: 'blunt', mat: 'fire', land: 1, source: 'fire', weapon: w.id });   // RPG STATS hook: fire_dmg_flat (a bane to horrors)
  }

  // ---------- strike: every hurt goes through here ----------
  const hit0 = minds.hit.bind(minds);
  // A creature struck: s = { J (J), edge, mat, land (0..1), source, weapon, from, boulder }.
  // Returns the share of its life taken.
  function strike(a, s = {}) {
    if (!a || a.dead) return 0;
    const spec = a.spec || CREATURE_SPECS[a.id] || {};
    const from = s.from || W.pos;
    const r = woundHarm(a.id, s, a.scale || 1);
    if (a.hp === undefined) a.hp = 1;
    a.hp = Math.max(0, a.hp - r.harm);
    // the minds: awareness, fear and the alert hook (cause 'struck'); a huntable kill
    // becomes a carcass there (creaturehunt.js onKill)
    hit0(a, { m: 0, v: 0, from, boulder: s.boulder });
    const ev = {
      agent: a, id: a.id, kind: spec.kind, harm: r.harm, hpLeft: a.hp, source: s.source || 'melee', weapon: s.weapon || null,
      edge: s.edge || 'blunt', mat: s.mat || 'flesh', ordinary: r.ordinary, reaction: null, called: 0,
      player: { x: W.pos.x, y: W.pos.y, z: W.pos.z }, person: spec.kind === 'npc',
      blow: s, from,   // COMBAT hook (see combat.js): the blow itself (J, p, dir, at, weapon) for the reaction it shows
    };
    if (r.ordinary) horrorRule(a);
    if (a.hp <= 0) {
      if (!a.dead) killOther(a, ev);              // people, monsters, horrors (animals: hit0 made the carcass)
      ev.reaction = 'dead';
    } else {
      const m = minds.mind(a);
      const rx = hurtReaction(a.id, { kind: spec.kind, hpLeft: a.hp, survival: isSurv(), bold: m.bold, ordinary: r.ordinary });
      const st = a.wpn || (a.wpn = {});
      const t = now();
      if (rx.stagger) st.staggerUntil = t + rx.stagger;
      if (rx.mode === 'attack') { st.hostileUntil = t + (HOSTILE_S[spec.kind] || 30); st.fleeUntil = 0; }
      else if (rx.mode === 'flee') { st.hostileUntil = 0; if (spec.kind === 'horror' || spec.kind === 'npc') st.fleeUntil = t + 12; }
      ev.reaction = rx.mode;
      if (rx.call) ev.called = callForHelp(a);
      if (s.source === 'melee' || s.source === 'arrow' || s.source === 'brace') {
        const word = a.hp < 0.25 ? 'badly hurt' : a.hp < 0.6 ? 'hurt' : 'grazed';
        toast(r.ordinary ? `The blow barely marks ${theName(a.id)}: it staggers` : `Hit ${theName(a.id)}: ${word}`);
      }
    }
    W.lastHit = ev;
    for (const fn of W.hurtFns) { try { fn(ev); } catch (e) { /* a handler failed */ } }
    return r.harm;
  }
  // Stones and boulders (creaturehunt.js) go through strike() too: blunt, by energy.
  minds.hit = (a, info = {}) => {
    const m = info.m || 0, v = info.v || 0;
    return strike(a, { J: 0.5 * m * v * v, edge: 'blunt', mat: 'stone', land: 1, from: info.from, boulder: info.boulder, source: info.boulder ? 'boulder' : 'thrown', p: m * v, dir: info.dir, at: info.at });   // COMBAT hook: p, dir, at
  };
  // the killed hook for animals (their carcass is creaturehunt.js's)
  const kill0 = minds.onKill;
  minds.onKill = (a, info) => {
    if (kill0) kill0(a, info);
    const ev = { agent: a, id: a.id, kind: (a.spec || {}).kind, source: info && info.boulder ? 'boulder' : (W.lastHit && W.lastHit.agent === a ? W.lastHit.source : 'thrown'), weapon: W.lastHit && W.lastHit.agent === a ? W.lastHit.weapon : null, person: false, loot: [] };
    for (const fn of W.killFns) { try { fn(ev); } catch (e) { /* a handler failed */ } }
  };
  function killOther(a, ev) {
    const spec = a.spec || {}, m = minds.mind(a);
    a.dead = true; m.mode = 'dead';
    if (a.wpn) a.wpn.hostileUntil = 0;
    const kev = { agent: a, id: a.id, kind: spec.kind, source: ev.source, weapon: ev.weapon, person: spec.kind === 'npc', loot: [] };
    if (spec.kind === 'horror') {
      // it does not lie there: it comes apart (taken out of the world after this frame's loops)
      if (W.onDissolve) W.onDissolve(a); else W.gone.push(a);   // COMBAT hook (see combat.js): it topples and comes apart over a few seconds
      toast(`${CREATURE_SPECS[a.id].name} comes apart into a reek of ozone and brine`, true);
    } else {
      a.loot = lootOf(a.id);
      kev.loot = a.loot;
      if (spec.kind === 'npc') {
        toast(`The ${nameOf(a.id)} falls and does not rise.${a.loot.length ? ' (E: search the body)' : ''}`, true);
        if (!W.killedPerson) { W.killedPerson = true; setTimeout(() => toast('You have killed a person. Their kind will remember it.', true), 2600); }
      } else toast(`The ${nameOf(a.id)} falls.${a.loot.length ? ' (E: search the body)' : ''}`, true);
    }
    for (const fn of W.killFns) { try { fn(kev); } catch (e) { /* a handler failed */ } }
  }
  function horrorRule(a) {
    if (W.ruleShown) return;
    W.ruleShown = true;
    let seen = false;
    try { seen = typeof localStorage !== 'undefined' && localStorage.getItem(HORROR_RULE_KEY) === '1'; } catch { seen = false; }
    if (seen) return;
    try { localStorage.setItem(HORROR_RULE_KEY, '1'); } catch { /* no storage */ }
    toast(`Iron and wood do not bite ${theName(a.id)}. Only fire, star-iron, orichalcum or drowned silver will (or the Cant).`, true);
  }
  // A person cries out: people within CALL_M hear it. Armed ones come for you
  // (Survival); the rest run. Returns how many heard.
  function callForHelp(src) {
    let n = 0;
    const t = now();
    for (const o of lw.agents) {
      if (o === src || o.dead || !o.spec || o.spec.kind !== 'npc' || o.pos.distanceTo(src.pos) > CALL_M) continue;
      if (W.sidesWith && !W.sidesWith(o, src)) continue;   // FACTIONS hook (factions.js): only those who side with the one struck come
      const om = minds.mind(o), st = o.wpn || (o.wpn = {});
      om.aw = 1; om.state = 'react'; om.lastKnown = { x: W.pos.x, y: W.pos.y, z: W.pos.z }; om.lastT = t;
      if (ARMED.has(o.id) && isSurv()) st.hostileUntil = t + HOSTILE_S.npc;
      else st.fleeUntil = t + 15;
      n++;
    }
    return n;
  }

  // ---------- their blows (creaturemind.js calls onBite in Survival only) ----------
  minds.onBite = (a, hp) => {
    if (!body || !body.hurt) return;
    const at = attackOf(a.id);
    let pts = a.id === 'wolf' ? hp : at.hp[0] + Math.random() * (at.hp[1] - at.hp[0]);
    const w = held();
    const dx = a.pos.x - W.pos.x, dy = a.pos.y - W.pos.y, dz = a.pos.z - W.pos.z, dl = Math.hypot(dx, dy, dz) || 1;
    const facing = (dx * W.F.x + dy * W.F.y + dz * W.F.z) / dl;
    const melee = w && w.blow !== 'shoot' && w.blow !== 'sling';
    const bl = blockedHp(pts, melee ? { ...w, block: blockShare(w) } : null, W.blocking && melee, facing);   // RPG STATS hook (see stats.js): a shield, block_pct
    let txt = at.text;
    if (bl.blocked > 0) {
      spendFatigue(w, 0.25);
      txt += ` (you take part of it on your ${w.name.toLowerCase()})`;
      if (w.brace) { txt += ': it runs onto the point'; strike(a, { J: 2 * blowJ(w, fatigueNow()), edge: w.edge, mat: w.mat, land: 0.9, source: 'brace', weapon: w.id }); }
    }
    pts = bl.hp;
    { const ab = attackBlow(a.id); pts = armourHp(pts, ab.J, ab.edge, (a.spec || {}).kind === 'horror'); }   // RPG STATS hook (see stats.js): worn armour and wards
    body.hurt(pts, `${txt} (-${Math.round(pts)} Health)`, at.fatigue || 0);
  };

  // ---------- the dead: E searches a body ----------
  const foot = new THREE.Vector3();
  function lootInReach(pos) {
    foot.copy(pos).addScaledVector(W.U, -1.7);
    let best = null, bd = LOOT_REACH;
    for (const a of lw.agents) {
      if (!a.dead || !a.loot || a.looted) continue;
      const dd = a.pos.distanceTo(foot);
      if (dd < bd) { bd = dd; best = a; }
    }
    return best;
  }
  if (survival && survival.pickup) {
    const pk0 = survival.pickup;
    survival.pickup = (pos, F) => {
      const a = lootInReach(pos);
      if (!a) return pk0(pos, F);
      a.looted = true;
      if (!a.loot.length) { toast(`The ${nameOf(a.id)} carried nothing you can use`, true); return true; }
      for (const it of a.loot) if (!(it.inst && W.takeItem && W.takeItem(it.inst))) pack._add(it.id, it.name, it.kind, it.kg);   // RPG ITEMS hook (see items.js): gear found on the dead
      dig.renderDrawer();
      toast(`You take what the ${nameOf(a.id)} carried: ${a.loot.map((it) => `${it.name.toLowerCase()} ${fmtMass(it.kg)}`).join(', ')}`, true);
      return true;
    };
  }
  if (body) {
    const ep0 = body.extraPrompt;
    body.extraPrompt = (pos) => (lootInReach(pos) ? 'E: search the body' : ep0 ? ep0(pos) : '');
  }

  // ---------- the frame (before creaturehunt.js and the living world step) ----------
  let slowT = 0;
  function pre(args) {
    const { pos, F, U, dt } = args;
    W.pos.copy(pos); W.F.copy(F); W.U.copy(U); W.walking = !!args.walking;
    const w = held();
    // a weapon put away mid-action
    if ((!w || !modesOk()) && W.phase === 'draw') W.phase = 'idle';
    if (!w || !modesOk()) W.blocking = false;
    // swings: wind-up, the blow, recovery
    if (W.phase !== 'idle') {
      W.t += dt * attackSpeedMul();   // RPG STATS hook (see stats.js): attack_speed_pct
      const s = W.spec;
      if (W.phase === 'wind' && W.t >= s.windS) { W.phase = 'strike'; W.t = 0; landBlow(s); }
      else if (W.phase === 'strike' && W.t >= 0.08) { W.phase = 'recover'; W.t = 0; }
      else if (W.phase === 'recover' && W.t >= s.recoverS) { W.phase = 'idle'; W.t = 0; }
    }
    arrowsStep(dt);
    // hostility, flight and staggers, as forced moods (creaturemind.js m.forced)
    const t = now(), surv = isSurv();
    slowT += dt;
    const slow = slowT >= 0.25;
    if (slow) slowT = 0;
    for (const a of lw.agents) {
      if (a.dead) continue;
      const spec = a.spec;
      if (slow && surv) escalate(a, spec, t, pos);
      if (slow && spec.kind === 'horror') fireBurn(a);
      const st = a.wpn;
      if (!st || a.dead) continue;
      const m = minds.mind(a);
      if (st.staggerUntil > t) { m.forced = 'freeze'; m.forcedUntil = st.staggerUntil; m.mode = 'freeze'; continue; }
      if (st.fleeUntil > t) {
        m.threat = { x: pos.x, y: pos.y, z: pos.z }; m.fearUntil = Math.max(m.fearUntil, st.fleeUntil);
        const mode = spec.kind === 'npc' ? 'backoff' : 'flee';
        m.forced = mode; m.forcedUntil = t + 0.3; m.mode = mode; continue;
      }
      if (st.hostileUntil > t && surv) {
        const dist = a.pos.distanceTo(pos);
        if (dist > 90) { st.hostileUntil = 0; continue; }            // it lost you
        if (a.id === 'choir_stalker' && dist < 45 && lookedAt(a, pos, F, dist)) continue;   // it still freezes while you watch it
        if (m.mode === 'retreat' && t < m.modeUntil) continue;      // hit and run
        m.forced = 'attack'; m.forcedUntil = t + 0.3; m.mode = 'attack';
        m.aw = 1; m.state = 'react'; m.lastKnown = { x: pos.x, y: pos.y, z: pos.z }; m.lastT = t;
      }
    }
  }
  const lookedAt = (a, pos, F, dist) => ((a.pos.x - pos.x) * F.x + (a.pos.y - pos.y) * F.y + (a.pos.z - pos.z) * F.z) / Math.max(dist, 1e-3) > 0.72;
  // Unprovoked attacks (Survival): a monster whose ground you push into, goblins
  // and spiders on the hunt at night, a horror the Choir has drawn to you.
  function escalate(a, spec, t, pos) {
    const m = a.mind;
    if (!m || (a.wpn && a.wpn.hostileUntil > t)) return;
    const dist = a.pos.distanceTo(pos);
    let go = false;
    if (spec.kind === 'monster') {
      const shy = a.id === 'goblin' || a.id === 'giant_spider';
      if (m.mode === 'threaten' && dist < 5) go = true;
      else if (shy && minds.ctx && minds.ctx.night && (m.state === 'alert' || m.state === 'react') && dist < 12) go = true;
    } else if (spec.kind === 'horror') {
      if (m.mode === 'drawn' && dist < 6 && (minds.ctx && minds.ctx.choirTier >= 2)) go = true;
    }
    if (go) { const st = a.wpn || (a.wpn = {}); st.hostileUntil = t + (HOSTILE_S[spec.kind] || 30); }
  }
  // The horror rule's other half: fire hurts them (a burning cell within 2.5 m).
  function fireBurn(a) {
    const cells = fire && fire.burning;
    if (!cells || !cells.length) return;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (Math.abs(c.x - a.pos.x) > 2.5 || Math.abs(c.y - a.pos.y) > 2.5 || Math.abs(c.z - a.pos.z) > 2.5) continue;
      if (Math.hypot(c.x - a.pos.x, c.y - a.pos.y, c.z - a.pos.z) > 2.5) continue;
      strike(a, { J: 150, edge: 'blunt', mat: 'fire', land: 1, source: 'fire', from: c });   // ~600 J a second of flame
      return;
    }
  }
  // Arrows in flight: the path since last frame against every creature's body.
  const p0 = { x: 0, y: 0, z: 0 }, p1 = { x: 0, y: 0, z: 0 };
  function arrowsStep(dt) {
    for (let i = W.arrows.length - 1; i >= 0; i--) {
      const ar = W.arrows[i], b = ar.b;
      ar.age += dt;
      if (b.dead || ar.age > 10) { W.arrows.splice(i, 1); continue; }
      p0.x = ar.px; p0.y = ar.py; p0.z = ar.pz; p1.x = b.x; p1.y = b.y; p1.z = b.z;
      const hit = sweepHit(lw.agents, p0, p1, 0.05);
      ar.px = b.x; ar.py = b.y; ar.pz = b.z;
      if (!hit) continue;
      const v = Math.hypot(b.vx, b.vy, b.vz);
      strike(hit.agent, { J: 0.5 * ar.m * v * v * statMul('ranged_dmg_pct'), edge: 'arrow', mat: ar.mat, land: 0.7 + 0.3 * Math.random(), source: 'arrow', weapon: 'self_bow', from: { x: W.pos.x, y: W.pos.y, z: W.pos.z },
        p: ar.m * v, dir: { x: b.vx / (v || 1), y: b.vy / (v || 1), z: b.vz / (v || 1) }, at: { x: hit.x, y: hit.y, z: hit.z } });   // RPG STATS hook (see stats.js): ranged_dmg_pct; COMBAT hook: p, dir, at
      if (props.world) props.world.remove(b);
      W.arrows.splice(i, 1);
    }
  }

  // ---------- the view: a few primitive meshes, and a HUD line ----------
  const view = makeView(scene);
  function post(args) {
    for (const a of W.gone) {
      const i = lw.agents.indexOf(a);
      if (i >= 0) lw.agents.splice(i, 1);
      if (a.group) lw.root.remove(a.group);
    }
    W.gone.length = 0;
    const w = held();
    view.update(w, W, camera, args, modesOk());
    hud(w);
  }
  let hudEl = null, hudFill = null, hudText = null, hudT = 0;
  function hud(w) {
    const t = performance.now();
    if (t - hudT < 100) return;
    hudT = t;
    if (typeof document === 'undefined' || !document.body) return;
    if (!hudEl) {
      hudEl = document.createElement('div');
      hudEl.id = 'weaponHud';
      hudEl.style.cssText = 'position:fixed;left:50%;bottom:172px;transform:translateX(-50%);padding:3px 10px;border-radius:6px;background:rgba(10,12,16,0.5);color:#efe6d2;font:12px/1.4 system-ui,sans-serif;pointer-events:none;display:none;text-align:center;min-width:140px';
      hudText = document.createElement('div');
      const bar = document.createElement('div');
      bar.style.cssText = 'height:3px;margin-top:2px;background:rgba(255,255,255,0.15);border-radius:2px;overflow:hidden';
      hudFill = document.createElement('div');
      hudFill.style.cssText = 'height:100%;width:0%;background:#e8b86a';
      bar.appendChild(hudFill); hudEl.append(hudText, bar);
      document.body.appendChild(hudEl);
    }
    const show = w && modesOk() && w.cls !== 'fist';
    const msg = t < W.msgT ? W.msg : '';
    if (!show && !msg) { hudEl.style.display = 'none'; return; }
    hudEl.style.display = 'block';
    let line = '';
    let fill = 0;
    if (show) {
      if (W.phase === 'draw') {
        const s = W.spec, c = clamp(W.t / (s.blow === 'shoot' ? BOW.FULL_S : SLING.FULL_S), 0, 1);
        const k = KINDS.slingstone, ms = k.density * (4 / 3) * Math.PI * k.radius ** 3;
        line = s.blow === 'shoot' ? `Drawing ${Math.round(c * 100)} % · ${arrowSpeed(c, ARROW_KG[arrowItem() || 'arrows']).toFixed(0)} m/s` : `Whirling · ${slingSpeed(ms, c).toFixed(0)} m/s`;
        fill = c;
      } else if (W.blocking) line = `${w.name}: ${w.brace ? 'braced' : 'blocking'}`;
      else if (W.phase !== 'idle') { line = w.name; fill = W.phase === 'wind' ? W.t / W.spec.windS : 1; }
      else {
        const ammo = w.blow === 'shoot' ? ` · ${Math.floor(pack.kgOf('arrows') / ARROW_KG.arrows + 1e-6) + Math.floor(pack.kgOf('iron arrows') / ARROW_KG['iron arrows'] + 1e-6)} arrows` : '';
        line = `${w.name}${w.reach ? ` · ${w.reach} m` : ''}${ammo}`;
      }
    }
    hudText.textContent = msg ? (line ? `${line} · ${msg}` : msg) : line;
    hudFill.style.width = `${Math.round(clamp(fill, 0, 1) * 100)}%`;
    hudFill.parentNode.style.display = fill > 0 ? 'block' : 'none';
  }

  const up0 = lw.update.bind(lw);
  lw.update = (args) => {
    const t0 = performance.now();
    pre(args);
    const tA = performance.now();
    up0(args);
    const tB = performance.now();
    post(args);
    W.perfMs += ((performance.now() - t0) - (tB - tA) - W.perfMs) * 0.05;   // this module's own share
  };

  // ---------- hooks for step 4 (factions) ----------
  // fn(ev): ev = { agent, id, kind, harm, hpLeft, source ('melee' | 'arrow' | 'thrown' |
  //   'boulder' | 'brace' | 'fire' | 'cant'), weapon, edge, mat, ordinary, reaction, called, player, person }
  W.onCreatureHurt = (fn) => { if (typeof fn !== 'function') return () => {}; W.hurtFns.push(fn); return () => { W.hurtFns = W.hurtFns.filter((f) => f !== fn); }; };
  // fn(ev): ev = { agent, id, kind, source, weapon, person, loot }
  W.onCreatureKilled = (fn) => { if (typeof fn !== 'function') return () => {}; W.killFns.push(fn); return () => { W.killFns = W.killFns.filter((f) => f !== fn); }; };
  lw.onCreatureHurt = W.onCreatureHurt;
  lw.onCreatureKilled = W.onCreatureKilled;
  W.strike = strike;                       // for the Cant and later systems: strike(agent, { J, edge, mat, source })
  lw.weapons = W;                          // COMBAT hook (see combat.js): the hits' reactions, the Cant's harm through strike()
  W.held = held;
  W.perf = () => ({ ms: +W.perfMs.toFixed(3), arrows: W.arrows.length });
  if (typeof window !== 'undefined') window.__weapons = W;
  return W;
}

// ---------- the view model ----------
// A held weapon drawn from a handful of primitives in front of the camera
// (copies the camera's position and orientation each frame; nothing else).
const MAT_COLOR = { wood: 0x7a5534, stone: 0x8d8a83, iron: 0x6f7378, steel: 0xb9c0c7, stariron: 0x5d6676, orichalcum: 0xc8743a, dsilver: 0xa9c4cf, flesh: 0xc9a184 };
function makeView(scene) {
  const root = new THREE.Group();
  root.name = 'weapon-view';
  root.visible = false;
  if (scene) scene.add(root);
  const mats = {};
  const mat = (k, extra = {}) => mats[k] || (mats[k] = new THREE.MeshStandardMaterial({ color: MAT_COLOR[k] || 0x888888, roughness: k === 'wood' ? 0.85 : 0.45, metalness: k === 'wood' || k === 'stone' || k === 'flesh' ? 0 : 0.8, ...extra }));
  const pivot = new THREE.Group();        // the hand
  root.add(pivot);
  const models = new Map();
  const cyl = (r0, r1, len, m) => { const g = new THREE.CylinderGeometry(r0, r1, len, 8); return new THREE.Mesh(g, m); };
  const box = (x, y, z, m) => new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m);
  function build(w) {
    const g = new THREE.Group();
    const wood = mat('wood'), head = mat(w.mat === 'wood' ? 'wood' : w.mat);
    // models point along -Z (forward) from the hand at the origin; up is +Y
    if (w.cls === 'spear') {
      const L = w.len || 2.2;
      const s = cyl(0.014, 0.016, L, wood); s.rotation.x = Math.PI / 2; s.position.z = -L / 2 + 0.6; g.add(s);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(w.mat === 'wood' ? 0.016 : 0.028, w.mat === 'wood' ? 0.12 : 0.22, 8), w.mat === 'wood' ? mat('flesh', { color: 0x3a2a1e }) : head);
      tip.rotation.x = -Math.PI / 2; tip.position.z = -L + 0.6 - 0.06; g.add(tip);
    } else if (w.cls === 'knife' || w.cls === 'seax' || w.cls === 'sword') {
      const bl = w.cls === 'knife' ? 0.13 : w.cls === 'seax' ? 0.42 : 0.8, bw = w.cls === 'knife' ? 0.022 : w.cls === 'seax' ? 0.035 : 0.045;
      const blade = box(bw, 0.006, bl, head); blade.position.z = -bl / 2 - 0.05; g.add(blade);
      const grip = cyl(0.014, 0.014, 0.12, mat('wood', { color: 0x3b2a1c })); grip.rotation.x = Math.PI / 2; grip.position.z = 0.03; g.add(grip);
      if (w.cls === 'sword') { const guard = box(0.16, 0.02, 0.02, head); guard.position.z = -0.04; g.add(guard); }
    } else if (w.cls === 'axe' || w.cls === 'pick' || w.cls === 'shovel' || w.cls === 'club') {
      const L = w.cls === 'club' ? 0.65 : 0.75;
      const haft = w.cls === 'club' ? cyl(0.055, 0.02, L, wood) : cyl(0.016, 0.018, L, wood);
      haft.position.y = L / 2 - 0.08; g.add(haft);
      if (w.cls === 'axe') { const hd = box(0.04, 0.09, 0.16, head); hd.position.set(0, L - 0.12, -0.07); g.add(hd); }
      if (w.cls === 'pick') { const hd = box(0.03, 0.04, 0.42, head); hd.position.set(0, L - 0.1, 0); g.add(hd); }
      if (w.cls === 'shovel') { const hd = box(0.2, 0.26, 0.01, head); hd.position.set(0, L + 0.08, 0); g.add(hd); }
      g.rotation.x = -0.9;                 // the haft leans forward, the head up and out
    } else if (w.cls === 'bow') {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.012, 6, 24, 1.5), wood);
      arc.rotation.z = Math.PI / 2 - 0.75; arc.position.x = -0.62; g.add(arc);
      const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.51, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.51, 0)]);
      const string = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0xd8ccb0 }));
      string.position.x = -0.62 + 0.75 * Math.cos(0.75); g.add(string);
      const arrow = cyl(0.004, 0.004, 0.72, wood); arrow.rotation.x = Math.PI / 2; arrow.visible = false; g.add(arrow);
      g.userData = { string, arrow, x0: string.position.x };
    } else if (w.cls === 'sling') {
      const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat('flesh', { color: 0x6b4a30 }));
      pouch.position.set(0, -0.45, 0); g.add(pouch);
      const cg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.45, 0)]);
      const cord = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0x9a7a55 })); g.add(cord);
      g.userData = { pouch, cord };
    }
    return g;
  }
  const model = (w) => { let m = models.get(w.id); if (!m) { m = build(w); models.set(w.id, m); } return m; };
  let cur = null, swingT = 0;
  // arrows in flight (the physics draws them as tiny spheres): thin shafts along their flight
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.004, 0.004, 0.72, 5), mat('wood'), MAX_ARROWS);
  shafts.count = 0; shafts.frustumCulled = false;
  if (scene) scene.add(shafts);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
  function drawArrows(arrows, pos) {
    let n = 0;
    for (const ar of arrows) {
      const b = ar.b;
      if (b.dead || n >= MAX_ARROWS) continue;
      _v.set(b.vx, b.vy, b.vz);
      if (_v.lengthSq() < 1e-6) continue;
      _q.setFromUnitVectors(_y, _v.normalize());
      _p.set(b.x - pos.x, b.y - pos.y, b.z - pos.z);
      _m.compose(_p, _q, _s);
      shafts.setMatrixAt(n++, _m);
    }
    shafts.count = n;
    if (n) shafts.instanceMatrix.needsUpdate = true;
  }
  return {
    root,
    update(w, S, camera, args, ok) {
      drawArrows(S.arrows, args.pos);
      const show = !!(w && ok && w.cls !== 'fist' && camera);
      root.visible = show;
      if (!show) return;
      const m = model(w);
      if (cur !== m) { if (cur) pivot.remove(cur); pivot.add(m); cur = m; }
      root.position.copy(camera.position);
      root.quaternion.copy(camera.quaternion);
      // rest pose, low and to the right
      let px = 0.26, py = -0.27, pz = -0.42, rx = 0, ry = 0, rz = 0;
      const ph = S.phase, t = S.t, s = S.spec || w;
      swingT += args.dt || 0;
      if (w.cls === 'bow') {
        px = 0.06; py = -0.1; pz = -0.55; rz = 0.15;
        const ud = m.userData, c = ph === 'draw' ? clamp(t / BOW.FULL_S, 0, 1) : 0;
        ud.string.position.x = ud.x0 + 0.5 * c;
        ud.arrow.visible = ph === 'draw';
        ud.arrow.position.set(ud.string.position.x - 0.36, 0, 0);
        ud.arrow.rotation.set(0, 0, Math.PI / 2);
      } else if (w.cls === 'sling') {
        px = 0.22; py = -0.05; pz = -0.6;
        const ud = m.userData;
        if (ph === 'draw') { const a = swingT * (6 + 8 * clamp(t / SLING.FULL_S, 0, 1)); ud.pouch.position.set(Math.sin(a) * 0.45, Math.cos(a) * 0.45, 0); }
        else ud.pouch.position.set(0, -0.45, 0);
        ud.cord.geometry.attributes.position.setXYZ(1, ud.pouch.position.x, ud.pouch.position.y, 0);
        ud.cord.geometry.attributes.position.needsUpdate = true;
      } else if (S.blocking) {
        px = 0.05; py = -0.15; pz = -0.45; rz = w.cls === 'spear' ? 0 : 1.2; rx = w.cls === 'spear' ? 0.1 : 0;
      } else if (s.blow === 'thrust') {
        const k = ph === 'wind' ? clamp(t / s.windS, 0, 1) : ph === 'strike' ? 1 : ph === 'recover' ? 1 - clamp(t / s.recoverS, 0, 1) : 0;
        pz += ph === 'wind' ? 0.15 * k : -0.35 * k; px -= 0.1 * k;
      } else {
        const k = ph === 'wind' ? clamp(t / s.windS, 0, 1) : 0;
        const k2 = ph === 'strike' ? 1 : ph === 'recover' ? 1 - clamp(t / s.recoverS, 0, 1) : 0;
        rx = 0.9 * k - 1.3 * k2; rz = 0.4 * k - 0.6 * k2; py += 0.12 * k - 0.05 * k2; px -= 0.12 * k2;
      }
      pivot.position.set(px, py, pz);
      pivot.rotation.set(rx, ry, rz);
    },
  };
}
