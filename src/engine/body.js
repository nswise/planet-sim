// BODY: the player's body in Survival mode and the Choir's attention (the one
// "Heard" meter) on screen. BODY.md has the rules and numbers; bodymath.js and
// heard.js are the pure parts (tested in node).
//
// What this does each frame (main.js calls body.update after the Cant):
//   - steps the Heard meter (heard.js) in both modes: its slow fade, faster
//     under a roof and beside a hearth, the Wink's spike out under the open sky,
//     more on the Watched Hemisphere; and its stage effects: whispers (a quiet
//     formant noise through the Soundscape), the Eye turning to track you
//     (giantlook setGazeBias); gloamfx.js draws the compass drift and the
//     vignette, creatures.js reads gloamFx.last.heard for the horrors' spawns;
//   - in Survival only: the body (Health, Warmth, Wetness, Fatigue, Hunger)
//     from the weather (weatherhook here: air temperature, rain, snow, wind),
//     shelter and caves, swimming, fire pits and wildfire, what you are doing
//     (walking, running, digging, the pack's weight), falls (landing speed);
//     The Eye Turns drains Warmth and Health while it lasts;
//   - E (after doors and stone pickup): recover a dropped pile, rest at a fire
//     pit or hearth (8 h pass in ~20 s, sets where you wake), or forage;
//   - collapse at 0 Health: you wake at the last hearth you rested at (or where
//     you started) and half your pack's materials lie in a marked pile;
//   - the kit: Survival starts with bare hands and a stone pick (and two trail
//     rations); Creative keeps the full kit; #kit=all still works;
//   - the HUD: a small frosted panel (five thin bars, the Heard stage word),
//     short warning toasts; hidden with the HUD (H). Creative shows nothing.
//
// No new key. Per-frame cost: see BODY.md (measured in node).

import * as THREE from 'three';
import { BodyRun, BODY, REST_SCALE, FOODS, isFood, foodPoints, windChillC, airTempFallback, caveTempC, waterTempC,
  fireFlux, checkWarnings, pileKg, forage, forageKey, forageLeft, wornClo } from './bodymath.js';
import { heardMeter, stageEffects, winkExposure, watchedShare } from './heard.js';
import { choirStage } from './cant.js';
import { setGazeBias, getGazeBias, eyeGaze } from './giantlook.js';
import { weatherState } from './weatherhook.js';
import { HEAT_PREFAB, HEAT_RANGE } from './crafting.js';
import { STARTER_KIT, TOOLS } from './digrates.js';
import { R } from './planet.js';
import { warmSeason } from './seasons.js';
import { fmtMass } from './pack.js';
import { verseBodyCost, payVerseCost } from './cantcost.js';   // CANT COSTS: a spoken Verse costs warmth and fatigue

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const REST_REACH = 3.5;      // m from a fire pit or hearth to rest by it
const FALL_GRACE_S = 4;      // no fall damage just after a load, a wake or a teleport
const BROADLEAF = /Oak|Beech|Maple|Willow|Birch/;
const UP = new THREE.Vector3(0, 1, 0);

export function installBody(d) {
  const { scene, $, survival, dig, worldObjects, fire, gloamFx, cant, soundscape, fallingTrees } = d;
  const pack = dig.pack;
  const run = new BodyRun();
  const s = run.state;
  const B = {
    run, state: s, resting: null, down: 0,
    env: null, act: null, feelsLike: 15, flags: {}, perfMs: 0,
  };
  let key = '', lastMode = null, grace = FALL_GRACE_S, lastVUp = 0, wasOnGround = true, fromFlight = false;
  let lastSave = 0, uiT = 0, scanT = 1, near = { pitQ: 0, pitD: Infinity, pit: null, burnQ: 0, burning: false, hearth: false };
  const prevPos = new THREE.Vector3(), tmp = new THREE.Vector3(), foot = new THREE.Vector3();
  let havePrev = false;

  // ---------- the kit by mode ----------
  // pack.grant (crafting, dig.grant, #kit=...) also updates the current mode's kit
  const grant0 = pack.grant.bind(pack);
  pack.grant = (id) => {
    const added = grant0(id);
    if (added.length && lastMode) run.rememberKit(pack, lastMode, STARTER_KIT);
    return added;
  };
  function applyMode(fp, mode) {
    const from = run.fp === fp ? lastMode : null;
    if (run.fp !== fp) { if (run.dirty) run.save(); run.loadForPlanet(fp); }
    const r = run.applyKit(pack, mode, STARTER_KIT, from);
    lastMode = mode;
    dig.grantFromHash();                                   // #kit=all still works, in both modes
    if (!pack.owns(dig.pickId)) dig.pickId = dig.bestPick().id;
    if (!pack.owns(dig.tool.id)) dig.tool = TOOLS[0];
    dig.renderDrawer();
    if (r.gaveFood) toast('Survival: bare hands, a stone pick and two trail rations. Forage with E, rest by a fire pit.');
    grace = FALL_GRACE_S;
    pack.save(); run.save();
  }

  // ---------- CANT COSTS hook (see cantcost.js): each spoken Verse costs the body (Survival only) ----------
  if (cant) cant.bodyCost = (comp) => {
    if (!survival.isSurvival() || B.down) return null;
    const r = payVerseCost(s, verseBodyCost(comp));
    run.dirty = true;
    return r;
  };

  // ---------- E: pile, rest, forage (after doors and stone pickup) ----------
  const pick0 = survival.pickup;
  survival.pickup = (pos, F) => {
    if (B.resting) { stopRest('You get up from the fire'); return true; }
    if (survival.harvest.findPickable(pos, F) || !survival.isSurvival()) return pick0(pos, F);
    scan(pos, tmp.copy(pos).normalize().clone());   // fresh: what is near now
    if (recoverPile(pos)) return true;
    if (startRest(pos)) return true;
    if (B.beforeForage && B.beforeForage(pos, F)) return true;   // FACTIONS: talking to a person comes before foraging (factions.js)
    if (doForage(pos)) return true;
    return pick0(pos, F);
  };
  function recoverPile(pos) {
    const kg = run.recover(pack.items, pos);
    if (!(kg > 0)) return false;
    pack.dirty = true; dig.renderDrawer(); run.save(); pack.save();
    toast(`You gather up your dropped things: ${fmtMass(kg)}`);
    return true;
  }
  function startRest(pos) {
    if (!near.pit || near.pitD > REST_REACH) return false;
    B.resting = { start: pos.clone(), game: 0 };
    run.setHearth(pos);
    const st = choirStage(heardMeter.total);
    toast(st.tier >= 2 ? 'You rest by the fire, but the Choir murmurs in your sleep: a restless night' : 'You rest by the fire. You will wake here if you fall.');
    run.save();
    return true;
  }
  function stopRest(msg) {
    if (!B.resting) return;
    const h = B.resting.game / 3600;
    B.resting = null;
    if (msg) toast(`${msg} (rested ${h < 1 ? Math.round(h * 60) + ' min' : h.toFixed(1) + ' h'})`);
  }
  function doForage(pos) {
    const ws = weatherState(), here = ws && ws.here, tH = ws && Number.isFinite(ws.clock) ? ws.clock : 0;
    const U = tmp.copy(pos).normalize();
    const lat = Math.asin(clamp(U.y, -1, 1)) * 180 / Math.PI;
    foot.copy(pos).addScaledVector(U, -1.7);
    const trees = fallingTrees ? fallingTrees.findTreesNear(foot, 8) : [];
    const k = forageKey(foot.x, foot.y, foot.z);
    const res = forage(run.forage, {
      key: k, tH, trees: trees.length, broadleaf: trees.some((t) => t.T && BROADLEAF.test(t.T.name || '')),
      season: warmSeason(tH, lat >= 0 ? 1 : -1), T: here ? here.T : 12, wet: ws && ws.surface ? ws.surface.wet : 0, lat,
    });
    if (res.spent) { toast('You have picked this spot clean for today'); return true; }
    if (!res.finds.length) return false;
    const words = [];
    for (const f of res.finds) {
      if (f.id === 'timber') pack.addTimber(f.kg, 0);
      else pack._add(f.id, f.name, f.kind, f.kg);
      words.push(`${f.name.toLowerCase()} ${fmtMass(f.kg)}`);
    }
    run.dirty = true; dig.renderDrawer();
    toast(`Foraged: ${words.join(', ')}${forageLeft(run.forage, k, tH) <= 0 ? ' (nothing more here today)' : ''}`);
    return true;
  }

  // ---------- eating: Eat buttons under the pack list (I) ----------
  const render0 = dig.renderDrawer.bind(dig);
  dig.renderDrawer = (open) => {
    render0(open);
    const list = typeof document !== 'undefined' && $('invList');
    if (!list || !survival.isSurvival()) return;
    const foods = Object.entries(pack.items).filter(([id, it]) => isFood(id) && it.kg > 1e-3);
    if (!foods.length) return;
    const box = document.createElement('div');
    box.style.cssText = 'margin-top:6px;border-top:1px solid #2c3340;padding-top:5px';
    box.innerHTML = '<div class="dim" style="font-size:11px;margin-bottom:3px">Food (eat a portion)</div>';
    for (const [id, it] of foods) {
      const f = FOODS[id], kg = Math.min(it.kg, f.portion), pts = foodPoints(id, kg);
      const b = document.createElement('button');
      b.style.cssText = 'font-size:11px;padding:3px 6px;margin:0 4px 4px 0';
      b.textContent = `Eat ${f.name.toLowerCase()} (+${Math.round(pts)})`;
      b.title = `${fmtMass(kg)}, about ${Math.round(kg * f.kcalPerKg * (f.raw || 1))} kcal${f.note ? ' · ' + f.note : ''}`;
      b.onclick = () => B.eat(id);   // CREATURES: B.eat, so creaturehunt.js can wrap it (raw meat)
      box.appendChild(b);
    }
    list.appendChild(box);
  };
  function eat(id) {
    const it = pack.items[id], f = FOODS[id];
    if (!it || !f) return;
    const kg = Math.min(it.kg, f.portion);
    const p = s.eat(id, kg);
    it.kg -= kg; if (it.kg <= 1e-4) delete pack.items[id];
    pack.dirty = true; run.dirty = true; dig.renderDrawer();
    toast(`You eat the ${f.name.toLowerCase()} (+${Math.round(p)} food)${f.raw ? ': ' + f.note : ''}`);
  }
  B.eat = eat;

  // ---------- the pile markers ----------
  const markers = [];
  const markGeo = new THREE.ConeGeometry(0.28, 0.55, 6), markMat = new THREE.MeshBasicMaterial({ color: 0xd9a441 });
  const beamGeo = new THREE.CylinderGeometry(0.03, 0.03, 6, 5), beamMat = new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true, opacity: 0.35, depthWrite: false });
  function syncMarkers(pos, U) {
    while (markers.length < run.piles.length) {
      const g = new THREE.Group(); g.add(new THREE.Mesh(markGeo, markMat));
      const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.y = 3; g.add(beam);
      g.renderOrder = 2; scene.add(g); markers.push(g);
    }
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i], p = run.piles[i];
      m.visible = !!p && survival.isSurvival();
      if (!m.visible) continue;
      // positions are from the moon's centre; the camera sits at the origin
      const pu = tmp.set(p.x, p.y, p.z).normalize();
      m.position.set(p.x - pos.x, p.y - pos.y, p.z - pos.z).addScaledVector(pu, -1.42);
      m.quaternion.setFromUnitVectors(UP, pu);
    }
  }

  // ---------- the HUD ----------
  let toastT = 0;
  function toast(msg) {
    const el = $('bodyToast');
    if (el) { el.textContent = msg; el.classList.add('open'); toastT = 4; }
    else if (dig.toast) dig.toast(msg);
  }
  B.toast = toast;
  const BARS = [['health', 'Health'], ['warmth', 'Warmth'], ['wetness', 'Wet'], ['fatigue', 'Fatigue'], ['food', 'Hunger']];
  let hudBuilt = false;
  function buildHud() {
    const el = $('bodyHud');
    if (!el || hudBuilt) return;
    hudBuilt = true;
    el.innerHTML = BARS.map(([k, n]) => `<div class="bRow"><span>${n}</span><div class="bBar"><div class="bFill b_${k}" id="bodyF_${k}"></div></div></div>`).join('')
      + '<div class="bHeard" id="bodyHeard"></div><div class="bInfo" id="bodyInfo"></div>';
  }
  function drawHud(pos) {
    const el = $('bodyHud');
    if (!el) return;
    const on = survival.isSurvival();
    el.classList.toggle('open', on);
    const pr = $('bodyPrompt');
    if (!on) { if (pr) pr.classList.remove('open'); return; }
    buildHud();
    const v = { health: s.health, warmth: s.warmth, wetness: s.wetness, fatigue: s.fatigue, food: s.food };
    for (const [k] of BARS) { const f = $('bodyF_' + k); if (f) f.style.width = `${Math.round(clamp(v[k], 0, 100))}%`; }
    const st = choirStage(heardMeter.total);
    const hEl = $('bodyHeard');
    if (hEl) { hEl.textContent = st.label; hEl.dataset.tier = st.tier; }
    const info = $('bodyInfo');
    if (info) {
      let t = '';
      if (B.resting) t = `Resting by the fire · ${(B.resting.game / 3600).toFixed(1)} of ${BODY.REST_HOURS} h`;
      else if (B.env) t = `Air ${Math.round(B.env.T)} °C${Math.abs(B.feelsLike - B.env.T) >= 2 ? ` · feels ${Math.round(B.feelsLike)} °C` : ''}${near.pitQ > 30 ? ' · by the fire' : ''}`;
      const p = run.nearestPile(pos);
      if (p) {
        const dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z, dist = Math.hypot(dx, dy, dz);
        t += `<br>Your dropped things: ${dist < 1000 ? Math.round(dist) + ' m' : (dist / 1000).toFixed(1) + ' km'} (${fmtMass(pileKg(p))})`;
      }
      if (info.innerHTML !== t) info.innerHTML = t;
    }
    if (pr) {
      let txt = '';
      const ex = B.extraPrompt ? B.extraPrompt(pos) : '';   // CREATURES: e.g. "E: butcher the stag" (creaturehunt.js)
      if (B.resting) txt = 'E: get up';
      else if (ex) txt = ex;
      else if (run.nearestPile(pos, 2.5)) txt = 'E: gather your dropped things';
      else if (near.pit && near.pitD <= REST_REACH) txt = 'E: rest by the fire';
      pr.textContent = txt;
      pr.classList.toggle('open', !!txt);
    }
  }

  // ---------- whispers (Murmur and up): quiet formant noise, a breath of words ----------
  let nextWhisper = 20;
  function whisper(gain) {
    const sc = soundscape;
    if (!sc || !sc.pinkBuf || !sc.master || !sc.ensureActive || !sc.ensureActive()) return;
    const ctx = sc.ctx, t = ctx.currentTime, dur = 1.1 + Math.random() * 1.6;
    const src = ctx.createBufferSource(); src.buffer = sc.pinkBuf; src.loop = true;
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 500 + Math.random() * 500; f1.Q.value = 7;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1800 + Math.random() * 900; f2.Q.value = 9;
    const g = ctx.createGain(); g.gain.value = 0;
    // syllables: the level rises and falls 4-6 times a second
    const syl = ctx.createOscillator(); syl.frequency.value = 4 + Math.random() * 2;
    const sg = ctx.createGain(); sg.gain.value = gain * 0.6;
    syl.connect(sg); sg.connect(g.gain);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.35);
    g.gain.setValueAtTime(gain, t + dur - 0.4);
    g.gain.linearRampToValueAtTime(0, t + dur);
    // a slow glide of the formants, as if words were being shaped
    f1.frequency.linearRampToValueAtTime(f1.frequency.value * (0.7 + Math.random() * 0.6), t + dur);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) pan.pan.value = (Math.random() * 2 - 1) * 0.9;
    src.connect(f1); src.connect(f2); f1.connect(g); f2.connect(g);
    (pan ? (g.connect(pan), pan) : g).connect(sc.master);
    src.start(t, Math.random() * 2); syl.start(t);
    src.stop(t + dur + 0.05); syl.stop(t + dur + 0.05);
  }

  // ---------- what is near (4 Hz) ----------
  function scan(pos, U) {
    near.pitQ = 0; near.pitD = Infinity; near.pit = null; near.burnQ = 0; near.burning = false; near.hearth = false;
    foot.copy(pos).addScaledVector(U, -1.7);
    const items = worldObjects && worldObjects.items;
    if (items) for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!HEAT_PREFAB.test(it.prefab || '')) continue;
      const dx = it.pos.x - foot.x, dy = it.pos.y - foot.y, dz = it.pos.z - foot.z;
      const dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dd < near.pitD) { near.pitD = dd; near.pit = it; }
      if (dd <= HEAT_RANGE) near.hearth = true;
      if (dd < 25) near.pitQ += fireFlux(dd);
      // standing in the pit itself burns
      const up = dx * U.x + dy * U.y + dz * U.z, h2 = dd * dd - up * up;
      if (h2 < 0.45 * 0.45 && Math.abs(up) < 1) near.burning = true;
    }
    const cells = fire && fire.burning;
    if (cells && cells.length) for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const dx = c.x - foot.x, dy = c.y - foot.y, dz = c.z - foot.z, dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dd > 40) continue;
      near.burnQ += fireFlux(dd, BODY.WILDFIRE_RAD_W);
      if (dd < BODY.BURN_RANGE) near.burning = true;
    }
    if (cant && cant.buffs && cant.buffs.hearthWard > 0) near.hearth = true;
  }

  // ---------- the frame ----------
  // io: { pos, U, F, dt, timeScale, walking, onGround, vUp, swim, shelter, cave, eclRed, keys, digHeld }
  B.update = (io) => {
    const t0 = performance.now();
    const { pos, U, dt } = io;
    const fp = d.terrain && d.terrain.fp;
    if (!fp || pack.fp !== fp) return;
    const mode = survival.mode;
    const k = fp + '|' + mode;
    if (k !== key) { key = k; applyMode(fp, mode); if (mode === 'survival') run.setStart(pos); stopRest(); }
    const surv = mode === 'survival';
    const shelter = clamp(io.shelter || 0, 0, 1);
    scanT += dt; if (scanT >= 0.25) { scanT = 0; scan(pos, U); }   // 4 Hz

    // ---- the Heard meter (both modes) ----
    const ws = weatherState(), here = ws && ws.here;
    const tH = ws && Number.isFinite(ws.clock) ? ws.clock : 0;
    const blind = cant && cant.buffs && cant.buffs.blindPupil > 0;
    const exposure = winkExposure({ eclRed: io.eclRed || 0, surge: gloamFx && gloamFx.here ? gloamFx.here.surge : 0, open: 1 - shelter, gaze: blind ? 0 : eyeGaze(tH) });
    const restMul = B.resting ? REST_SCALE : 1;
    heardMeter.step(dt * restMul, { shelter, hearth: near.hearth, exposure, watched: watchedShare(U.x) });
    const fx = stageEffects(heardMeter.total);
    // the Eye turns to track you (eased over ~20 s)
    const gb = getGazeBias();
    setGazeBias(gb + (fx.gaze - gb) * (1 - Math.exp(-dt / 20)));
    // whispers
    if (fx.whisper) {
      nextWhisper -= dt;
      if (nextWhisper <= 0) { whisper(fx.whisperGain); nextWhisper = fx.whisper[0] + Math.random() * (fx.whisper[1] - fx.whisper[0]); }
    } else nextWhisper = Math.max(nextWhisper, 20);

    // ---- the body (Survival only) ----
    if (surv && io.walking && !B.down) {
      const gdt = dt * (B.resting ? REST_SCALE : (io.timeScale || 1));
      grace = Math.max(0, grace - dt);
      // what you are doing
      let speed = 0;
      if (havePrev) { tmp.copy(pos).sub(prevPos); const up = tmp.dot(U); speed = Math.sqrt(Math.max(0, tmp.lengthSq() - up * up)) / Math.max(dt, 1e-3); }
      if (speed > 30) { speed = 0; grace = FALL_GRACE_S; }                   // a teleport, not a run
      // falls: the landing speed is the last frame's fall speed (none after flying
      // until you are down, nor just after a load, a wake or a teleport)
      if (io.onGround && !wasOnGround) {
        if (grace <= 0 && !fromFlight) {
          const dmg = s.fall(-lastVUp, io.swim);
          if (dmg > 0) { toast(dmg > 40 ? 'You land hard: something breaks' : 'You land hard'); if (B.resting) stopRest(); }
        }
        fromFlight = false;
      }
      const working = io.digHeld && dig.active;
      const kind = io.swim ? 'swim' : working ? (dig.tool && dig.tool.fells ? 'fell' : 'dig') : speed > 2.6 ? 'run' : speed > 0.3 ? 'walk' : 'stand';
      // the air here
      const lat = Math.asin(clamp(U.y, -1, 1)) * 180 / Math.PI;
      let T = here && Number.isFinite(here.T) ? here.T : airTempFallback(lat, Math.max(0, pos.length() - R), tH, 0);
      const cave = clamp(io.cave || 0, 0, 1);
      if (cave > 0) T += (caveTempC(lat, 0) - T) * cave * 0.8;
      const wind10 = here ? here.speed || 0 : 0;
      const wind = wind10 * 0.65 * (1 - shelter);                         // at body height (log profile ~0.65 of 10 m)
      const rate = here ? here.rate || 0 : 0;
      const env = {
        T, wind, shelter, rain: rate, snow: here ? here.snow || 0 : 0,
        inWater: !!io.swim, waterT: waterTempC(T), still: false,
        fireQ: near.pitQ + near.burnQ, burning: near.burning,
        clo: wornClo(pack.gear),                                          // CREATURES: a hide cloak adds clo
        eyeTurns: fx.drainHealth || fx.drainWarmth ? { warmth: fx.drainWarmth, health: fx.drainHealth } : null,
      };
      const act = { kind, speed, load: pack.totalKg, resting: !!B.resting, restMul: fx.restMul };
      const h0 = s.health;
      s.step(gdt, env, act);
      run.dirty = true;
      B.env = env; B.act = act;
      B.feelsLike = windChillC(T, wind10 * 3.6 * (1 - shelter));
      // rest: ends when you move, when 8 h have passed, or when you are hurt
      if (B.resting) {
        B.resting.game += gdt;
        const moved = tmp.copy(pos).sub(B.resting.start).length() > 0.6;
        const keys = io.keys || {};
        const keyMove = keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight || keys.Space;
        if (moved || keyMove) stopRest('You get up');
        else if (B.resting.game >= BODY.REST_HOURS * 3600) stopRest('You wake by the fire');
        else if (s.health < h0 - 0.5) stopRest('Something wakes you');
      }
      for (const w of checkWarnings(s, { feelsLike: B.feelsLike, burning: near.burning }, B.flags)) toast(w.text);
      if (s.health <= 0) collapse(pos);
    } else if (B.resting) stopRest();
    if (!io.walking) fromFlight = true;
    if (B.down > 0) {
      B.down -= dt;
      const f = $('bodyFade'); if (f) f.style.opacity = String(clamp(1.2 - Math.abs(B.down - 1.5) / 1.5, 0, 1));
      if (B.down <= 0) wake(pos);
    }
    lastVUp = io.vUp || 0; wasOnGround = !!io.onGround;
    prevPos.copy(pos); havePrev = true;

    // ---- the screen and saving ----
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) { const el = $('bodyToast'); if (el) el.classList.remove('open'); } }
    if (t0 - uiT > 200) { uiT = t0; drawHud(pos); syncMarkers(pos, U); }
    else if (run.piles.length && markers.length) syncMarkers(pos, U);
    if (t0 - lastSave > 3000) { lastSave = t0; if (run.dirty) run.save(); }
    B.perfMs += (performance.now() - t0 - B.perfMs) * 0.05;
  };

  function collapse(pos) {
    if (B.down) return;
    stopRest();
    const r = run.collapse(pack.items, pos);
    pack.dirty = true; dig.renderDrawer(); pack.save(); run.save();
    B.down = 3; B.wakeTo = r.to;
    toast(r.pile ? 'You collapse. Half of what you carried falls where you lie.' : 'You collapse.');
  }
  function wake(pos) {
    B.down = 0;
    const f = $('bodyFade'); if (f) f.style.opacity = '0';
    if (B.wakeTo) pos.set(B.wakeTo.x, B.wakeTo.y, B.wakeTo.z);
    grace = FALL_GRACE_S; havePrev = false;
    toast(run.hearth ? 'You wake by the last fire you rested at.' : 'You wake where you began.');
  }

  // ---------- main.js: the extra game time while resting ----------
  // Returns game seconds to add to the clock this frame (0 unless resting).
  B.timeSkip = (dt, timeScale = 1) => (B.resting ? dt * Math.max(0, REST_SCALE - timeScale) : 0);
  B.isResting = () => !!B.resting;
  // CREATURES hook (creaturehunt.js): a wolf's bite, raw meat gone bad. Survival only;
  // Creative takes no harm. Returns the Health taken.
  B.hurt = (pts, msg, fatigue = 0) => {
    if (!survival.isSurvival() || B.down || !(pts > 0)) return 0;
    s.health = clamp(s.health - pts, 0, 100);
    if (fatigue > 0) s.fatigue = clamp(s.fatigue + fatigue, 0, 100);
    run.dirty = true;
    if (B.resting) stopRest('Something wakes you');
    if (msg) toast(msg);
    return pts;
  };

  if (typeof window !== 'undefined') window.__body = B;
  return B;
}
