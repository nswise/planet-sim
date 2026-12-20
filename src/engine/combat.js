// COMBAT (slice 1, browser side): fighting creatures reads and feels right.
// The maths is in combatmath.js (bodies, hits, knockback, the Cant on creatures),
// the ground in creatureground.js, the looks in combatfx.js, the sounds in
// combatsound.js. This module wires them to the game:
// - every hurt goes through weapons.js strike() (blows, arrows, stones, boulders,
//   fire, falls and now the Cant); onCreatureHurt shows it: a flinch away from the
//   blow, a tint flash, knockback by the blow's impulse (p = sqrt(2 m E), dv = p / M:
//   a troll moves a tenth as far as a wolf), a stagger on big hits, a burst of
//   blood / ichor / ash / splinters, a hit sound, and for your own blows a hit
//   marker on the crosshair and a "damage dealt" tick;
// - death: the body topples away from the killing blow and lies on the real
//   ground (still searchable with E); a horror topples, sinks and comes apart;
// - creatures walk on the real ground (dug holes, structures) and fall into pits
//   they cannot climb out of (creatureground.js), and land hard if they fall far;
// - the Cant: cantfx.js calls onCreatures() once a Verse lands; each clause that
//   reaches a creature harms, throws, pulls, burns, staggers, scares or hushes it,
//   through the same strike();
// - statuses: burning (harm over time, panic, it spreads to bodies close by),
//   hushed (a Heard cantor cannot cast; beasts stand still).
// main.js: one import and one install line (marked "COMBAT hook"), after
// installWeapons. Hooks: livingWorld.ground / fxHook / deathHook (creatures.js),
// weapons' onCreatureHurt / onCreatureKilled / onMiss / onDissolve, cant.onCreatures.

import { WalkRay } from './walkcast.js';
import { NEAR_LEVEL } from './lod.js';
import { R } from './planet.js';
import { gravityAt } from './physics.js';
import { weaponSpec } from './weaponmath.js';
import {
  bodyOf, bodyTop, massOf, blowImpulse, knockDv, hitShow, fallJ, BURN, clauseOnCreatures, idiomOnCreatures,
  verseReach, verseOnCreature, nearestOnBody,
} from './combatmath.js';
import { CreatureGround } from './creatureground.js';
import { CombatFx, localDir } from './combatfx.js';
import { CombatSound } from './combatsound.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
// The mass behind a blow besides the weapon: the arm and the turn of the body.
// Studies of punches put the "effective mass" of a strike at a few kg (~2-3 kg for
// trained strikers); 2.5 kg is used here.
const ARM_KG = 2.5;
// sources that are your own doing (hit marker, damage-dealt tick)
const YOURS = new Set(['melee', 'arrow', 'thrown', 'boulder', 'brace', 'cant']);
const PANIC_M = 10;

export function installCombat(d) {
  const { scene, camera, livingWorld: lw, terrain, worldObjects, cant, soundscape, perf, PS } = d;
  const W = lw && lw.weapons;
  if (!lw || !W || lw.__combat) return null;
  lw.__combat = true;
  const minds = lw.minds;
  const mnow = () => (minds && minds.ctx ? minds.ctx.now || 0 : 0);
  const C = { t: 0, dt: 1 / 60, ms: 0, groundMs: 0, hits: 0, verses: 0, eye: { x: 0, y: 0, z: 0 }, F: { x: 0, y: 0, z: -1 } };

  // ---------- the real ground ----------
  const ground = new CreatureGround({
    R, terrain, nearLevel: NEAR_LEVEL, worldObjects, ray: new WalkRay(),
    heightAt: (ux, uy, uz) => Math.max(terrain.groundHeight(ux, uy, uz), -1e5),
  });
  lw.ground = ground;
  ground.onLand = (a, v) => {
    const J = fallJ(massOf(a), v);
    if (J > 0 && !a.dead) W.strike(a, { J, edge: 'blunt', mat: 'stone', land: 1, source: 'fall', from: { x: a.pos.x, y: a.pos.y, z: a.pos.z } });
  };

  const fx = new CombatFx(scene, camera);
  const snd = new CombatSound(soundscape);
  lw.fxHook = (a, dt) => fx.lean(a, dt);
  lw.deathHook = (a, pos, dist) => {
    const r = fx.drawDead(a, pos, dist, C.dt, ground);
    if (r === 'gone' && !a._cGone) { a._cGone = true; W.gone.push(a); }
    return true;
  };

  // ---------- every hurt shows ----------
  const LD = { lx: 0, lz: 1 }, DIR = { x: 0, y: 0, z: 0 }, AT = { x: 0, y: 0, z: 0, r: 0, gap: 0 };
  const strikerKg = (s) => {
    const w = s.weapon ? weaponSpec(s.weapon) : null;
    return (w ? w.kg || 0 : 0) + ARM_KG;
  };
  function react(ev) {
    const a = ev.agent;
    if (!a || !a.pos) return;
    const s = ev.blow || {}, src = ev.source || 'melee';
    const kg = massOf(a), bleed = bodyOf(a.id).bleed;
    // the blow's way: as given, else from where it came
    if (s.dir && (s.dir.x || s.dir.y || s.dir.z)) { DIR.x = s.dir.x; DIR.y = s.dir.y; DIR.z = s.dir.z; }
    else {
      const f = ev.from || C.eye;
      DIR.x = a.pos.x - f.x; DIR.y = a.pos.y - f.y; DIR.z = a.pos.z - f.z;
      const l = Math.hypot(DIR.x, DIR.y, DIR.z) || 1; DIR.x /= l; DIR.y /= l; DIR.z /= l;
    }
    // the shove: a Verse gives its dv; a blow its impulse over the body's mass
    let dv = 0;
    if (s.dv !== undefined) dv = s.dv;
    else if (src !== 'fire' && src !== 'fall') dv = knockDv(s.p !== undefined ? s.p : blowImpulse(s.J || 0, strikerKg(s)), kg);
    const kind = a.spec && a.spec.kind;
    if (dv > 0.05 && kind !== 'air' && kind !== 'water') {
      const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1, ux = a.pos.x / L, uy = a.pos.y / L, uz = a.pos.z / L;
      const lift = s.lift !== undefined ? s.lift : dv > 3 ? 0.15 : 0;
      ground.knock(a, (DIR.x + ux * lift) * dv, (DIR.y + uy * lift) * dv, (DIR.z + uz * lift) * dv);
    }
    localDir(a, DIR, LD);
    const show = hitShow(ev.harm || 0, dv, kg);
    if (!a.dead) fx.hit(a, show, LD.lx, LD.lz, src === 'fire' ? 'ember' : bleed);
    else if (a.cdie && !a.cdie.init) { a.cdie.lx = LD.lx; a.cdie.lz = LD.lz; }
    const t = mnow();
    if (show.stagger && !a.dead && src !== 'fire') { const st = a.wpn || (a.wpn = {}); st.staggerUntil = Math.max(st.staggerUntil || 0, t + show.stagger); }
    // the burst, where it landed (else the body's middle)
    let p = s.at;
    if (!p) { AT.x = C.eye.x; AT.y = C.eye.y; AT.z = C.eye.z; nearestOnBody(a, AT, AT); p = AT; }
    const feetR = a.gnd ? a.gnd.feetR : Math.hypot(a.pos.x, a.pos.y, a.pos.z);
    const dist = Math.hypot(a.pos.x - C.eye.x, a.pos.y - C.eye.y, a.pos.z - C.eye.z);
    if (dist < 90) {
      if (src === 'fire') fx.burst(p, null, 'ember', 3, feetR, 0.8);
      else fx.burst(p, DIR, bleed, clamp(Math.round(6 + 40 * (ev.harm || 0)), 6, 36), feetR, 1.6 + Math.min(3, dv));
    }
    if (src !== 'fire' || Math.random() < 0.25) snd.hit(bleed, ev.edge, ev.harm || 0, dist);
    if (YOURS.has(src) && (ev.harm > 0 || src !== 'cant')) { fx.showMark(!!a.dead); snd.dealt(!!a.dead); }
    a.cbarT = t;
    C.hits++;
  }
  W.onCreatureHurt(react);
  W.onCreatureKilled((ev) => {
    const a = ev.agent;
    if (a && !a.cdie) a.cdie = { t: 0, lx: 1, lz: 0, init: false, dissolve: false };
  });
  W.onDissolve = (a) => { a.cdie = { t: 0, lx: 1, lz: 0, init: false, dissolve: true }; };
  W.onMiss = (w) => snd.whiff(!!(w && w.kg > 1.4));

  // ---------- statuses ----------
  const cst = (a) => a.cst || (a.cst = { burnUntil: 0, burnTick: 0, burnFx: 0, hushUntil: 0, from: null });
  function burnOn(a, s, from) {
    const st = cst(a), t = mnow();
    if (st.burnUntil < t) st.burnTick = 0.15;
    st.burnUntil = Math.max(st.burnUntil, t + s);
    st.from = from ? { x: from.x, y: from.y, z: from.z } : null;
  }
  function statuses(dt) {
    const t = mnow();
    for (const a of lw.agents) {
      const st = a.cst;
      if (!st || a.dead) continue;
      if (st.burnUntil > t) {
        // harm over time (fire-rated: a bane to horrors), embers, and panic
        st.burnTick -= dt;
        if (st.burnTick <= 0) {
          st.burnTick = 0.5;
          W.strike(a, { J: BURN.J_PER_S * 0.5, edge: 'blunt', mat: 'fire', land: 1, source: 'fire', from: st.from || a.pos });
          if (a.dead) continue;
          const w = a.wpn || (a.wpn = {});
          w.fleeUntil = Math.max(w.fleeUntil || 0, t + 1);
          // it spreads to bodies pressed close, and the sight of it scares the rest
          for (const o of lw.agents) {
            if (o === a || o.dead || !o.pos) continue;
            const dd = Math.hypot(o.pos.x - a.pos.x, o.pos.y - a.pos.y, o.pos.z - a.pos.z);
            if (dd > PANIC_M) continue;
            const ow = o.wpn || (o.wpn = {});
            ow.fleeUntil = Math.max(ow.fleeUntil || 0, t + BURN.PANIC_S);
            if (dd < BURN.SPREAD_M + bodyOf(o.id).caps[0][6] * (o.scale || 1) && (!o.cst || o.cst.burnUntil < t)) burnOn(o, BURN.S * 0.6, a.pos);
          }
        }
        st.burnFx -= dt;
        if (st.burnFx <= 0) {
          st.burnFx = 0.07;
          const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1, h = bodyTop(a) * (0.2 + 0.6 * Math.random());
          AT.x = a.pos.x + (a.pos.x / L) * h; AT.y = a.pos.y + (a.pos.y / L) * h; AT.z = a.pos.z + (a.pos.z / L) * h;
          if (Math.hypot(a.pos.x - C.eye.x, a.pos.y - C.eye.y, a.pos.z - C.eye.z) < 70) fx.burst(AT, null, 'ember', 2, 0, 0.5);
        }
      }
      if (st.hushUntil > t && a.fac && typeof a.fac.cd === 'number') a.fac.cd = Math.max(a.fac.cd, st.hushUntil - t);   // a hushed cantor cannot cast (factions.js)
    }
  }

  // ---------- the Cant on creatures (cantfx.js COMBAT hook) ----------
  const E = [];
  function onCreatures(comp, at, k, say) {
    E.length = 0;
    const power = comp.powerMult || 1, deep = comp.deepTier || 1, rad = (k && k.rad) || 2;
    if (comp.idiom) { const e = idiomOnCreatures(comp.idiom.id, rad, power); if (e) E.push(e); }
    else for (const cl of comp.clauses) { const e = clauseOnCreatures(cl.verb, cl.noun, cl.vector || comp.clauses[0].vector, rad, power); if (e) E.push(e); }
    if (!E.length) return 0;
    const t = mnow();
    let n = 0, killed = 0, burning = 0, thrown = 0;
    const seen = new Set();
    for (const e of E) {
      for (const a of lw.agents) {
        if (a.dead || !a.pos) continue;
        const reach = verseReach(e, a, at);
        if (reach < 0) continue;
        const r = verseOnCreature(e, a, at, reach, power, deep);
        const w = a.wpn || (a.wpn = {});
        if (r.quell && a.cst) a.cst.burnUntil = 0;
        if (r.burn) { burnOn(a, r.burn, at.aimP || at.pos); burning++; }
        if (r.hush) {
          const st = cst(a); st.hushUntil = Math.max(st.hushUntil, t + r.hush);
          w.staggerUntil = Math.max(w.staggerUntil || 0, t + Math.min(4, r.hush));
          if (a.fac && typeof a.fac.cd === 'number') a.fac.cd = Math.max(a.fac.cd, r.hush);
        }
        if (r.flee) w.fleeUntil = Math.max(w.fleeUntil || 0, t + r.flee);
        if (r.J > 0 || r.dv > 0.05) {
          DIR.x = r.dx; DIR.y = r.dy; DIR.z = r.dz;
          nearestOnBody(a, e.area === 'cone' || e.area === 'around' ? at.pos : (at.aimP || at.pos), AT);
          W.strike(a, { J: r.J, edge: r.edge, mat: r.mat, land: 1, source: 'cant', weapon: comp.name || 'verse', from: at.pos,
            dir: { x: r.dx, y: r.dy, z: r.dz }, dv: r.dv, lift: r.lift, at: { x: AT.x, y: AT.y, z: AT.z } });
          if (r.dv > 2) thrown++;
        }
        if (r.stagger && !a.dead) w.staggerUntil = Math.max(w.staggerUntil || 0, t + r.stagger);
        if (a.dead) killed++;
        if (!seen.has(a)) { seen.add(a); n++; }
      }
    }
    C.verses++;
    if (n && say) {
      if (n === 1) say(killed ? 'a creature falls' : burning ? 'a creature catches fire' : thrown ? 'a creature is thrown' : 'a creature is struck');
      else say(`${n} creatures ${killed ? `are struck, ${killed} killed` : burning ? 'catch fire' : thrown ? 'are thrown' : 'are struck'}`);
    }
    return n;
  }
  if (cant) cant.onCreatures = onCreatures;

  // ---------- the frame ----------
  const hostile = (a) => !!(a.wpn && a.wpn.hostileUntil > mnow());
  function pre(args) {
    const dt = Math.min(0.1, args.dt || 0);
    C.dt = dt; C.t += dt;
    C.eye.x = args.pos.x; C.eye.y = args.pos.y; C.eye.z = args.pos.z;
    if (args.F) { C.F.x = args.F.x; C.F.y = args.F.y; C.F.z = args.F.z; }
    // the ground only while walking near the ground (flying high, creatures keep the old height map)
    ground.enabled = !!args.walking || (terrain && terrain.ready && args.alt !== undefined && args.alt < 60);
    ground.beginFrame(args.pos, args.U, dt);
    statuses(dt);
  }
  function post(args) {
    fx.update(C.dt, args.pos, args.F || C.F, lw.agents, mnow(), hostile, gravityAt(Math.hypot(args.pos.x, args.pos.y, args.pos.z)));
  }
  const up0 = lw.update.bind(lw);
  lw.update = (args) => {
    const t0 = performance.now();
    pre(args);
    const t1 = performance.now();
    up0(args);
    const t2 = performance.now();
    if (perf && PS && PS.combat !== undefined) perf.lap(PS.creatures);   // PERF: what came before is the creatures'
    post(args);
    const t3 = performance.now();
    if (perf && PS && PS.combat !== undefined) perf.lap(PS.combat);
    C.ms += ((t1 - t0) + (t3 - t2) + ground.stats.ms - C.ms) * 0.05;
    C.groundMs += (ground.stats.ms - C.groundMs) * 0.05;
    ground.stats.ms = 0;
  };

  C.ground = ground; C.fx = fx; C.snd = snd; C.onCreatures = onCreatures; C.react = react;
  C.perf = () => ({ ms: +C.ms.toFixed(3), groundMs: +C.groundMs.toFixed(3), rays: ground.stats.frameRays, particles: fx.n });
  if (typeof window !== 'undefined') window.__combat = C;
  return C;
}
