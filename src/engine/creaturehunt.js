// CREATURES step 3 (browser side): feeds the creatures' minds (creaturemind.js)
// from the running world, and closes the hunting loop. CREATURES.md has the design.
//
// Each frame, before the living world steps (it wraps livingWorld.update):
//   - what the creatures can sense of you: your noise (walking, running,
//     swimming, digging, felling, the crackle of a fire beside you), your
//     light (the lantern, a fire), the light of day, the weather's visibility,
//     the wind (for scent) and its noise, rain; the Heard stage (horrors);
//     your state (weak, sheltered) and where fires burn (wolves keep off);
//   - thrown stones and boulders (bodies.js): an impact makes a sound that
//     startles what hears it; a body that strikes a creature hurts and scares
//     it (impact energy, creaturemind.js HUNT); small game dies of one good stone;
//   - carcasses (and your dropped piles) draw ravens; at night carcasses draw wolves.
// After it steps: carcasses (saved per planet, spoiling with warmth and time),
// butchering, wolves feeding, the night pack gathering.
//
// E (before the waystation, the body's rest and forage): butcher a carcass
// within reach: one cut per press (raw meat, and the hide with an edge);
// a stone knife is quick, a stone axe slower, bare hands slow and no hide.
// Creative: butchering is immediate; nothing harms you.
// Bites (Survival only) go through body.hurt; raw meat may upset the gut.
//
// Hooks: it wraps livingWorld.update, body.update (to read what you are doing),
// body.eat, survival.pickup (E), props.throwStone and dig.renderDrawer on their
// instances. main.js: one import and one install line, marked "CREATURES hook".
// No new key.

import * as THREE from 'three';
import { R } from './planet.js';
import { weatherState } from './weatherhook.js';
import { heardMeter } from './heard.js';
import { choirStage } from './cant.js';
import { HEAT_PREFAB } from './crafting.js';
import { fmtMass } from './pack.js';
import { CREATURE_SPECS } from './creaturemath.js';
import { NOISE_DB, ambientDb, impactDb } from './creaturesense.js';
import { CarcassLedger, BUTCHER, butcherTool, butcherJob, freshShare, huntable, RAW_MEAT, WOLF } from './creaturemind.js';
import { segmentHitsBody } from './combatmath.js';   // COMBAT hook (see combatmath.js): stones meet the capsule bodies along their path

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const SHOW_M = 150, HIDE_M = 230;         // carcasses are put in the world within SHOW_M of you, taken out beyond HIDE_M
const HIT_SPEED = 3;                      // m/s: slower bodies do not hurt
// the body a creature presents to a stone: a column from its feet (land) or around
// its centre (birds, fish), m at scale 1

export function installCreatureHunt(d) {
  const { livingWorld: lw, props, survival, body, dig, worldObjects, fire, terrain, $ } = d;
  if (!lw || lw.__hunt) return null;
  lw.__hunt = true;
  const minds = lw.minds;
  const pack = dig.pack;
  const ledger = new CarcassLedger(d.storage);
  const H = { minds, ledger, perfMs: 0, threwAt: -1e9, job: null, io: {}, fp: null };
  const ex = {
    fires: [], attractors: [], impacts: [], wind: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    windSpeed: 0, rain: 0, vis: 60000, lit: false, litRange: 140, weak: false, sheltered: false,
    survival: false, threwAt: -1e9, perf: () => performance.now(),
  };
  lw.extra = ex;
  const GW = [0, 0];
  const tmp = new THREE.Vector3(), foot = new THREE.Vector3(), lastPos = new THREE.Vector3();
  let havePos = false, slowT = 1, careT = 0, now = 0, nightPackAt = -1e9;
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const toast = (msg) => (body && body.toast ? body.toast(msg) : dig.toast && dig.toast(msg));
  const nameOf = (id) => (CREATURE_SPECS[id] ? CREATURE_SPECS[id].name.toLowerCase().replace(/^woodland |^timber |^river /, '') : id);

  // ---------- what you are doing (read from body.update's io) ----------
  if (body && body.update) {
    const bu0 = body.update;
    body.update = (io) => { H.io = io || {}; return bu0(io); };
  }
  // ---------- throws: people take note of stones flying ----------
  if (props && props.throwStone) {
    const th0 = props.throwStone.bind(props);
    props.throwStone = (...args) => { const b = th0(...args); if (b) H.threwAt = now; return b; };
  }

  // ---------- bites, kills ----------
  minds.onBite = (a, hp) => {
    if (!body || !body.hurt) return;
    const n = Math.round(hp);
    body.hurt(hp, `A wolf bites you (-${n} Health)`);
  };
  minds.onKill = (a, info) => {
    a.persistent = true;
    // birds fall, fish float up
    const u = tmp.copy(a.pos).normalize();
    terrain.groundWater(u.x, u.y, u.z, GW);
    if (a.spec.kind === 'air') a.pos.copy(u).multiplyScalar(R + Math.max(GW[0], GW[1]));
    else if (a.spec.kind === 'water') a.pos.copy(u).multiplyScalar(R + GW[1] - 0.05);
    const ws = weatherState();
    a.carcass = ledger.add(a, ws && Number.isFinite(ws.clock) ? ws.clock : 0);
    ledger.save();
    toast(info && info.boulder ? `The boulder kills the ${nameOf(a.id)}` : `You kill the ${nameOf(a.id)}${huntable(a.id) ? ': E to butcher it' : ''}`);
  };

  // ---------- the slow refresh (4 Hz): fires, light, weather, attractors ----------
  function slow(args) {
    const { pos, N, E } = args;
    const ws = weatherState(), here = ws && ws.here;
    // wind (u east, v north: the air's travel, as bodiesview.js uses it)
    if (here && N && E) {
      ex.wind.x = E.x * here.u + N.x * here.v; ex.wind.y = E.y * here.u + N.y * here.v; ex.wind.z = E.z * here.u + N.z * here.v;
      ex.windSpeed = Math.hypot(ex.wind.x, ex.wind.y, ex.wind.z);
    } else { ex.wind.x = ex.wind.y = ex.wind.z = 0; ex.windSpeed = 0; }
    ex.rain = here ? here.rate || 0 : 0;
    ex.ambient = ambientDb(ex.windSpeed * 0.65, ex.rain);
    ex.vis = ws && ws.fx && ws.fx.fog > 0 ? 2 / ws.fx.fog : 60000;
    // fires: placed fire pits / hearths, burning wildfire cells nearby
    ex.fires.length = 0;
    let pitNear = Infinity;
    const items = worldObjects && worldObjects.items;
    if (items) for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!HEAT_PREFAB.test(it.prefab || '')) continue;
      const dd = it.pos.distanceTo(pos);
      if (dd > 200) continue;
      ex.fires.push({ x: it.pos.x, y: it.pos.y, z: it.pos.z, r: WOLF.FIRE_R });
      pitNear = Math.min(pitNear, dd);
    }
    const cells = fire && fire.burning;
    let cellNear = Infinity;
    if (cells) for (let i = 0; i < cells.length && ex.fires.length < 48; i++) {
      const c = cells[i], dd = Math.hypot(c.x - pos.x, c.y - pos.y, c.z - pos.z);
      if (dd > 150) continue;
      ex.fires.push({ x: c.x, y: c.y, z: c.z, r: WOLF.WILDFIRE_R });
      cellNear = Math.min(cellNear, dd);
    }
    H.byFire = pitNear < 4 || cellNear < 10;
    // your light: the lantern, a fire beside you
    const lantern = !!(typeof window !== 'undefined' && window.__moon && window.__moon.lighting && window.__moon.lighting().lanternOn);
    ex.lit = lantern || pitNear < 6 || cellNear < 15;
    ex.litRange = pitNear < 6 || cellNear < 15 ? 250 : 140;
    // you
    const st = body && body.state;
    ex.survival = isSurv();
    ex.weak = !!(ex.survival && st && (st.health < 40 || st.warmth < 30));
    ex.sheltered = (H.io.shelter || 0) > 0.5;
    ex.choirTier = choirStage(heardMeter.total).tier;
    // people beside you (wolves keep off a group)
    let company = 0;
    for (const a of lw.agents) if (!a.dead && a.spec.kind === 'npc' && a.pos.distanceTo(pos) < 20) company++;
    ex.company = company > 0;
    // carcasses and your dropped piles draw ravens; carcasses draw wolves at night
    ex.attractors.length = 0;
    for (const r of ledger.list) if (r.meat > 0.2) ex.attractors.push({ x: r.x, y: r.y, z: r.z, kind: 'carcass', rec: r });
    const piles = body && body.run && body.run.piles;
    if (piles) for (const p of piles) ex.attractors.push({ x: p.x, y: p.y, z: p.z, kind: 'pile' });
  }

  // ---------- stones and boulders: impacts and hits ----------
  const SP0 = { x: 0, y: 0, z: 0 }, SP1 = { x: 0, y: 0, z: 0 };   // COMBAT hook: a stone's path this frame
  function bodiesStep(pos) {
    ex.impacts.length = 0;
    const W = props && props.world;
    if (!W) return;
    const B = W.bodies, A = lw.agents;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (!b.awake) continue;
      const v = Math.hypot(b.vx, b.vy, b.vz), C = b.cache;
      // an impact: the body lost a good part of its speed since last frame
      const pv = C.cv === undefined ? v : C.cv;
      C.cv = v;
      if (pv > 4 && pv - v > 3 && ex.impacts.length < 8) {
        ex.impacts.push({ x: b.x, y: b.y, z: b.z, db: impactDb(0.5 * b.m * (pv * pv - v * v), b.mineral > 0 && b.mineral <= 4) });
      }
      // COMBAT hook: the path since last frame (a 30 m/s stone crosses a wolf's body between two frames)
      const sp0 = SP0, sp1 = SP1;
      sp1.x = b.x; sp1.y = b.y; sp1.z = b.z;
      if (C.px === undefined || Math.abs(C.px - b.x) + Math.abs(C.py - b.y) + Math.abs(C.pz - b.z) > 6) { sp0.x = b.x; sp0.y = b.y; sp0.z = b.z; }
      else { sp0.x = C.px; sp0.y = C.py; sp0.z = C.pz; }
      C.px = b.x; C.py = b.y; C.pz = b.z;
      if (v < HIT_SPEED) continue;
      for (let j = 0; j < A.length; j++) {
        const a = A[j];
        if (a.dead || C.hitUid === a.uid) continue;
        const dx = b.x - a.pos.x, dy = b.y - a.pos.y, dz = b.z - a.pos.z;
        const reach = 3 + b.r + v * 0.05;
        if (dx > reach || dx < -reach || dy > reach || dy < -reach || dz > reach || dz < -reach) continue;
        // COMBAT hook (see combatmath.js): the stone's path against the body's capsules (laid out like the model)
        if (segmentHitsBody(a, sp0, sp1, b.r) < 0) continue;
        // struck: harm by the energy it carries; it glances off
        C.hitUid = a.uid;
        minds.hit(a, { m: b.m, v, from: H.threwAt > now - 6 ? pos : { x: b.x, y: b.y, z: b.z }, boulder: b.kind === 'boulder', dir: { x: b.vx / v, y: b.vy / v, z: b.vz / v }, at: { x: b.x, y: b.y, z: b.z } });   // COMBAT hook: dir, at
        b.vx *= -0.25; b.vy *= -0.25; b.vz *= -0.25;
        if (W.wake) W.wake(b);
        break;
      }
    }
  }

  // ---------- the frame ----------
  const up0 = lw.update.bind(lw);
  lw.update = (args) => {
    const t0 = performance.now();
    const { pos, dt } = args;
    now += dt;
    // the planet's carcasses
    const fp = terrain && terrain.fp;
    if (fp && fp !== H.fp) { removeAllCarcassAgents(); H.fp = fp; ledger.loadForPlanet(fp); H.job = null; }
    // your speed over the ground and noise
    if (havePos && dt > 0) {
      const k = Math.min(1, dt * 6), v = ex.vel;
      v.x += ((pos.x - lastPos.x) / dt - v.x) * k; v.y += ((pos.y - lastPos.y) / dt - v.y) * k; v.z += ((pos.z - lastPos.z) / dt - v.z) * k;
      if (Math.hypot(v.x, v.y, v.z) > 40) { v.x = v.y = v.z = 0; }   // a teleport
    }
    lastPos.copy(pos); havePos = true;
    slowT += dt; if (slowT >= 0.25) { slowT = 0; slow(args); }
    const io = H.io;
    const sp = Math.hypot(ex.vel.x, ex.vel.y, ex.vel.z);
    let noise = NOISE_DB.still;
    if (args.walking) {
      if (io.swim) noise = NOISE_DB.swim;
      else if (sp > 2.6) noise = NOISE_DB.run;
      else if (sp > 0.3) noise = NOISE_DB.walk;
      if (io.digHeld && dig.active) noise = Math.max(noise, dig.tool && dig.tool.fells ? NOISE_DB.fell : NOISE_DB.dig);
      if (H.byFire) noise = Math.max(noise, NOISE_DB.fire);
    } else noise = NOISE_DB.walk;      // flying low: the rush of air, roughly a walker
    ex.noiseDb = noise;
    ex.moving = sp > 0.3; ex.running = !!args.walking && sp > 2.6;
    ex.threwAt = H.threwAt;
    bodiesStep(pos);
    const tA = performance.now();
    up0(args);
    const tB = performance.now();
    careT += dt; if (careT >= 1) { careT = 0; care(pos); }
    butcherStep(pos, dt);
    H.perfMs += ((performance.now() - t0) - (tB - tA) - H.perfMs) * 0.05;   // this module's own share
  };

  // ---------- carcasses in the world (1 Hz) ----------
  const agentOf = new Map();       // record key -> dead agent
  function removeAgent(a) {
    const i = lw.agents.indexOf(a);
    if (i >= 0) lw.agents.splice(i, 1);
    if (a.group) lw.root.remove(a.group);
  }
  function removeAllCarcassAgents() {
    for (const a of agentOf.values()) removeAgent(a);
    agentOf.clear();
  }
  function care(pos) {
    const ws = weatherState(), here = ws && ws.here;
    const tH = ws && Number.isFinite(ws.clock) ? ws.clock : 0;
    // kills made this session already have agents
    for (const a of lw.agents) if (a.dead && a.carcass && !agentOf.has(a.carcass.k)) agentOf.set(a.carcass.k, a);
    for (const r of ledger.age(tH, here && Number.isFinite(here.T) ? here.T : 12)) {
      const a = agentOf.get(r.k); if (a) { removeAgent(a); agentOf.delete(r.k); }
    }
    for (const r of ledger.list) {
      const dd = Math.hypot(r.x - pos.x, r.y - pos.y, r.z - pos.z);
      let a = agentOf.get(r.k);
      if (!a && dd < SHOW_M) {
        a = lw.spawn(r.id, new THREE.Vector3(r.x, r.y, r.z), null, { persistent: true, scale: r.scale });
        if (a) { a.dead = true; a.carcass = r; a.mind = null; agentOf.set(r.k, a); }
      } else if (a && dd > HIDE_M) { removeAgent(a); agentOf.delete(r.k); }
    }
    // wolves at a carcass eat (a wolf can bolt ~9 kg in a meal: Mech & Boitani 2003)
    for (const a of lw.agents) {
      if (a.dead || a.id !== 'wolf' || !a.mind || a.mind.mode !== 'feed' || !a.mind.target || !a.mind.target.rec) continue;
      const r = a.mind.target.rec;
      if (Math.hypot(r.x - a.pos.x, r.y - a.pos.y, r.z - a.pos.z) < 2.6) { r.meat = Math.max(0, r.meat - 0.05); ledger.dirty = true; }
    }
    // the night pack: at night (more under the Wink) a lone wolf's packmates come in; a
    // carcass at night draws a pack from the dark
    const night = minds.ctx && minds.ctx.night, wink = minds.ctx && minds.ctx.wink;
    if ((night || wink) && terrain.ready && now - nightPackAt > 2) {
      nightPackAt = now;
      const wolves = lw.agents.filter((a) => !a.dead && a.id === 'wolf');
      const want = wink ? 4 : 3;
      if (wolves.length && wolves.length < want) spawnNear('wolf', wolves[0].pos, 8, 18);
      else if (!wolves.length && night && now - (H.packAt || -1e9) > 120) {
        const r = ledger.list.find((c) => c.meat > 1 && Math.hypot(c.x - pos.x, c.y - pos.y, c.z - pos.z) < 150);
        if (r) { H.packAt = now; spawnNear('wolf', r, 70, 100); spawnNear('wolf', r, 70, 100); }
      }
    }
    if (ledger.dirty) ledger.save();
  }
  function spawnNear(id, p, r0, r1) {
    const u = tmp.set(p.x, p.y, p.z).normalize();
    // a tangent frame at p
    const ax = Math.abs(u.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const e = ax.clone().cross(u).normalize(), n = u.clone().cross(e);
    for (let k = 0; k < 6; k++) {
      const ang = Math.random() * Math.PI * 2, dist = r0 + Math.random() * (r1 - r0);
      const q = new THREE.Vector3(p.x, p.y, p.z).addScaledVector(e, Math.cos(ang) * dist).addScaledVector(n, Math.sin(ang) * dist).normalize();
      terrain.groundWater(q.x, q.y, q.z, GW);
      if (GW[0] <= GW[1] + 0.35) continue;
      return lw.spawn(id, q.multiplyScalar(R + GW[0]));
    }
    return null;
  }

  // ---------- butchering (E) ----------
  function carcassInReach(pos) {
    foot.copy(pos).addScaledVector(tmp.copy(pos).normalize(), -1.7);
    let best = null, bd = BUTCHER.REACH;
    for (const a of lw.agents) {
      if (!a.dead || !a.carcass) continue;
      const dd = a.pos.distanceTo(foot);
      if (dd < bd) { bd = dd; best = a; }
    }
    return best;
  }
  function startButcher(a, pos) {
    const r = a.carcass;
    const tool = isSurv() ? butcherTool((id) => pack.owns(id)) : 'knife';
    const fresh = freshShare(r.age);
    const job = butcherJob({ meat: r.meat, hide: r.hide, small: r.small }, tool);
    if (!(job.takesMeat > 0.01) && !(job.hideKg > 0)) { toast(r.hide > 0 ? 'Only the hide is left: you need an edge to take it' : 'Nothing left worth taking'); return true; }
    H.job = { a, r, tool, job, fresh, t: 0, total: isSurv() ? job.seconds : 0, at: pos.clone() };
    if (H.job.total > 0) toast(`You butcher the ${nameOf(r.id)} with ${BUTCHER[tool].label} (~${Math.round(job.seconds)} s)${job.noHide ? ': without an edge the hide stays on' : ''}`);
    return true;
  }
  function finishButcher() {
    const { r, a, job, fresh } = H.job;
    H.job = null;
    const meat = job.meatKg * fresh;
    r.meat = Math.max(0, r.meat - job.takesMeat);
    const got = [];
    if (meat > 0.005) { pack._add('raw meat', 'Raw meat', 'food', meat); got.push(`raw meat ${fmtMass(meat)}`); }
    else if (job.takesMeat > 0) got.push('spoilt meat (left)');
    if (job.hideKg > 0) { pack._add('hide', 'Hide', 'hide', job.hideKg); got.push(`hide ${fmtMass(job.hideKg)}`); r.hide = 0; }
    pack.dirty = true; if (dig.renderDrawer) dig.renderDrawer(); if (pack.save) pack.save();
    ledger.dirty = true;
    const left = r.meat > 0.05 ? ` (${fmtMass(r.meat)} left)` : '';
    toast(`${got.length ? 'You take ' + got.join(', ') : 'Nothing worth taking'}${left}${fresh < 1 ? ' · it is going off' : ''}`);
    if (r.meat <= 0.05 && r.hide <= 0) { ledger.remove(r); removeAgent(a); agentOf.delete(r.k); }
    ledger.save();
  }
  function butcherStep(pos, dt) {
    const j = H.job;
    if (!j) return;
    if (j.a.pos.distanceTo(foot.copy(pos).addScaledVector(tmp.copy(pos).normalize(), -1.7)) > BUTCHER.REACH + 1.5) {
      H.job = null; toast('You leave the carcass'); return;
    }
    j.t += dt;
    if (j.t >= j.total) finishButcher();
  }
  if (survival && survival.pickup) {
    const pick0 = survival.pickup;
    survival.pickup = (pos, F) => {
      if (body && body.isResting && body.isResting()) return pick0(pos, F);
      if (H.job) { toast(`Butchering… ${Math.round(100 * H.job.t / Math.max(1e-3, H.job.total))} %`); return true; }
      const a = carcassInReach(pos);
      if (a) return startButcher(a, pos);
      return pick0(pos, F);
    };
  }
  if (body) {
    body.extraPrompt = (pos) => {
      if (H.job) return `Butchering the ${nameOf(H.job.r.id)}… ${Math.round(100 * H.job.t / Math.max(1e-3, H.job.total))} %`;
      const a = carcassInReach(pos);
      if (!a) return '';
      const tool = butcherTool((id) => pack.owns(id));
      return `E: butcher the ${nameOf(a.id)} (${BUTCHER[tool].label})`;
    };
    // raw meat may upset the gut
    const eat0 = body.eat;
    if (eat0) body.eat = (id) => {
      const r = eat0(id);
      if (id === 'raw meat' && Math.random() < RAW_MEAT.CHANCE && body.hurt) body.hurt(RAW_MEAT.HEALTH, 'Your gut cramps: the raw meat was bad', RAW_MEAT.FATIGUE);
      return r;
    };
  }

  // ---------- the drawer: the hunting kit you wear and carry ----------
  if (dig.renderDrawer) {
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      rd0(open);
      const list = typeof document !== 'undefined' && $ && $('invList');
      if (!list) return;
      const worn = [];
      if (pack.owns('hide_cloak')) worn.push('Hide Cloak (+0.8 clo)');
      if (pack.owns('stone_knife')) worn.push('Stone Knife');
      if (!worn.length) return;
      const el = document.createElement('div');
      el.className = 'dim'; el.style.cssText = 'font-size:11px;margin-top:4px';
      el.textContent = `Worn and carried: ${worn.join(', ')}`;
      list.appendChild(el);
    };
  }

  H.perf = () => ({ ms: +H.perfMs.toFixed(3), thinks: minds.stats.thinks, thinkMs: +minds.stats.ms.toFixed(2) });
  if (typeof window !== 'undefined') window.__creatures = H;
  return H;
}
