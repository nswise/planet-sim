// The Cant of the Nail — Live 3D Execution Engine, Persistent Grimoire, Active Buffs,
// Dormant Anchors, Hidden True Idioms, and Escalating Choir Backlash (CANT.md).
// CANT COSTS (cantcost.js, CANT.md "Costs and Discovery"): each Verse draws the
// local Gloam (stored Gloam in Gloamstone where it is thin) and its strength
// follows what it got; in Survival it costs warmth and fatigue (body.js) and the
// words are found in the world (Discovery); creatures and people within hearing
// react at cast time (onVerseHeard lets later factions react their own way).

import * as THREE from 'three';
import { R } from './planet.js';
import { MineralId, MINERALS } from './minerals.js';
import { LEXICON, VOICES, FOCUSES, STARTER_WORDS, PRESET_VERSES, compileVerse, choirStage } from './cant.js';
import { triggerQuake, weatherState } from './weatherhook.js';
// CANT COSTS (cantcost.js, CANT.md "Costs and Discovery"): body, local Gloam, who hears, discovery
import { planGloamDraw, verseGloamNeed, ambientGloam, GloamStore, whoHears, applyAlarms,
  wordsFound, CAST_WORD_SOURCES, WORLD_WORD_SOURCES } from './cantcost.js';
import { heardMeter } from './heard.js';

const VOICE_HEX = {
  ITHRAX:  0xb48cff,
  OUMBRA:  0xf59e0b,
  SAAL:    0xd6b272,
  UNNAMED: 0xe879f9,
  FOUNDER: 0xfbbf24,
  NEUTRAL: 0xcbd5e1,
};

export class CantSystem {
  constructor(scene, deps) {
    this.scene = scene;
    this.d = deps; // { terrain, modifyTerrain, fallingTrees, props, fire, worldObjects, livingWorld, gloamFx, soundscape, dig }
    this.root = new THREE.Group();
    this.root.name = 'cant-fx';
    scene.add(this.root);

    this.fp = null;
    // CANT COSTS: Creative keeps all 40 words (sandbox); Survival is Discovery (setMode, from survival.js)
    this.mode = 'creative';
    this._sandbox = true; // default true so user can immediately explore all 40 words & 15 idioms (toggleable to Discovery 8-Starter mode!)
    this.store = new GloamStore();        // stored Gloam in the pack's Gloamstone (cantcost.js)
    this.bodyCost = null;                 // (comp) => { factor, note } | null: set by body.js (Survival)
    this.verseHeardHandlers = [];         // onVerseHeard(fn): fn(ev) may change ev.heard[i].reaction
    this.onWordDiscovered = null;         // (word, source) => void
    this._uiT = 0; this._wordT = 0; this._storeSaveT = 0;
    this.knownWords = new Set(STARTER_WORDS);
    this.grimoire = PRESET_VERSES.map((v) => ({ ...v, clauses: v.clauses.map((c) => ({ ...c, marks: [...(c.marks || [])] })) }));
    this.activeIdx = 0;

    // Active spell visual bursts, witchlight orbs, persistent fields & dormant anchors
    this.pulses = [];   // { mesh, pos, age, maxAge, maxR }
    this.orbs = [];     // { mesh, light, pos, age, maxAge }
    this.anchors = [];  // { mesh, pos, radius, age, maxAge, kind, verse }
    this.buffs = {
      galeSled: 0,      // seconds remaining of 0.2g + wind-coupled gliding
      deadAir: 0,       // seconds remaining of silenced soundscape & stealth
      blindPupil: 0,    // seconds remaining of Eye/Stalker cloak
      foundersSpan: 0,  // seconds remaining of voxel bridge extrusion ahead of boots
      hearthWard: 0,    // seconds remaining of warm snow-melt / wolf-repel aura
      borrowedEyes: 0,  // seconds remaining of soaring Raven camera takeover
      borrowedRaven: null,
    };
    this.spanCooldown = 0;
    this.backlashTimer = 0;
    this.lastToast = '';
    this.onToast = null;

    // Shared burst ring geometry
    this.ringGeo = new THREE.RingGeometry(0.78, 1.0, 40);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.orbGeo = new THREE.SphereGeometry(0.22, 14, 10);
  }

  // ---- CANT COSTS: Discovery in Survival, all words in Creative ----
  get sandboxAllWords() { return this._sandbox; }
  set sandboxAllWords(v) {
    if (this.mode === 'survival' && v) {
      // in Survival the words are found in the world (the grimoire's mode button cannot open them all)
      if (this.fp) this._toast('Survival: Cant words are found in the world. Creative mode has all 40.');
      this._sandbox = false;
      return;
    }
    this._sandbox = !!v;
  }
  setMode(mode) {
    this.mode = mode === 'survival' ? 'survival' : 'creative';
    this._sandbox = this.mode !== 'survival';   // words already discovered stay known
  }
  // Subscribe to Verses being heard; returns an unsubscribe function. ev: { comp, pos,
  // loud, radius, horrorR, heard: [{ agent, reaction: 'flee'|'wary'|'drawn'|null, dist }] }.
  onVerseHeard(fn) {
    if (typeof fn !== 'function') return () => {};
    this.verseHeardHandlers.push(fn);
    return () => { this.verseHeardHandlers = this.verseHeardHandlers.filter((f) => f !== fn); };
  }

  loadForPlanet(fp) {
    this.fp = fp;
    this.store.load(fp);
    if (typeof localStorage === 'undefined' || !fp) return;
    try {
      const raw = JSON.parse(localStorage.getItem('planet-sim-cant-' + fp) || 'null');
      if (raw) {
        if (Array.isArray(raw.grimoire) && raw.grimoire.length) this.grimoire = raw.grimoire;
        if (Array.isArray(raw.knownWords)) this.knownWords = new Set([...STARTER_WORDS, ...raw.knownWords]);
        if (typeof raw.activeIdx === 'number') this.activeIdx = Math.max(0, Math.min(this.grimoire.length - 1, raw.activeIdx));
        if (typeof raw.sandboxAllWords === 'boolean' && this.mode !== 'survival') this._sandbox = raw.sandboxAllWords;   // CANT COSTS: Survival stays Discovery
      }
    } catch {}
  }

  save() {
    if (typeof localStorage === 'undefined' || !this.fp) return;
    try {
      localStorage.setItem('planet-sim-cant-' + this.fp, JSON.stringify({
        grimoire: this.grimoire,
        knownWords: [...this.knownWords],
        activeIdx: this.activeIdx,
        sandboxAllWords: this.sandboxAllWords,
      }));
    } catch {}
  }

  getActiveVerse() {
    return this.grimoire[this.activeIdx] || this.grimoire[0];
  }

  hasWord(w) {
    return this.sandboxAllWords || this.knownWords.has(w);
  }

  // The hook for learning a word (CANT COSTS: optional source, a callback, returns
  // true when the word is new). Step 2's hand-made word sources call this.
  discoverWord(w, source) {
    if (LEXICON[w] && !this.knownWords.has(w)) {
      this.knownWords.add(w);
      this.save();
      this._toast(`Discovered Cant Word: ${w}${source ? ` — ${source}` : ''} (${LEXICON[w].desc})`);
      if (this.onWordDiscovered) this.onWordDiscovered(w, source || null);
      return true;
    }
    return false;
  }

  _toast(msg) {
    this.lastToast = msg;
    if (this.onToast) this.onToast(msg);
  }

  buildEnv(ctx) {
    const { pos, U, gH, wl, eclRed, worldObjects, fire, dig } = ctx;
    const ws = weatherState();
    const here = ws && ws.here;
    let nearFire = !!(fire && fire.active > 0);
    let nearAltar = false;
    if (worldObjects && worldObjects.items.length) {
      for (let i = 0; i < worldObjects.items.length; i++) {
        const it = worldObjects.items[i];
        const dist = it.pos.distanceTo(pos);
        if (it.prefab === 'stone_fire_pit' && dist < 14) nearFire = true;
        if (it.prefab === 'ritual_altar' && dist < 10) nearAltar = true;
      }
    }
    const nearWater = (wl > gH - 2.5) || !!(ws && ws.surface && ws.surface.puddle > 0.35);
    const snowy = !!(ws && ws.surface && ws.surface.snow > 0.25) || (here && here.T < 1);
    const highWind = !!(here && here.speed >= 10);
    const holdingTool = !!(dig && dig.tool && dig.tool.id !== 'hands' && dig.tool.id !== 'rite');
    return {
      watched: Math.max(0, Math.min(1, (U.x + 0.15) / 0.3)),
      sheltered: !!(ctx.shelter > 0.35),
      inWink: eclRed > 0.25,
      nearFire, nearWater, snowy, highWind, holdingTool, nearAltar,
    };
  }

  _spawnPulse(posVec, U, colorHex, maxR = 4.5, maxAge = 0.85) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), U);
    mesh.quaternion.copy(q);
    this.root.add(mesh);
    this.pulses.push({ mesh, pos: posVec.clone(), age: 0, maxAge, maxR });
  }

  _spawnOrb(posVec, colorHex, maxAge = 45) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 });
    const mesh = new THREE.Mesh(this.orbGeo, mat);
    const light = new THREE.PointLight(colorHex, 14, 34, 1.35);
    mesh.add(light);
    this.root.add(mesh);
    this.orbs.push({ mesh, light, pos: posVec.clone(), age: 0, maxAge });
  }

  _aimPoint(pos, F, dist = 6.5) {
    const pt = pos.clone().addScaledVector(F, dist);
    const u = pt.clone().normalize();
    const gh = Math.max(0, this.d.terrain.groundHeight(u.x, u.y, u.z));
    // Clamp slightly near ground if looking downward
    const curAlt = pt.length() - R - gh;
    if (curAlt < 0.2) pt.copy(u).multiplyScalar(R + gh + 0.1);
    return pt;
  }

  /**
   * Speak / Cast the active compiled Verse into the live 3D simulation!
   */
  castActive(ctx) {
    const verse = this.getActiveVerse();
    const env = this.buildEnv(ctx);
    const comp = compileVerse(verse, env);
    if (!comp.valid) {
      this._toast(`Cant failed: ${comp.reason}`);
      return comp;
    }

    const { pos, F, U, E, N } = ctx;
    const { terrain, modifyTerrain, fallingTrees, props, fire, livingWorld, gloamFx, soundscape, dig } = this.d;

    // Draw Gloam & record Choir Audibility (CANT.md Section 3)
    const focus = FOCUSES[comp.focus] || FOCUSES.none;
    // CANT COSTS: the Verse draws the local Gloam (and stored Gloam where it is thin);
    // its strength follows what it got, and the body's share in Survival (body.js)
    const gs = this._gloamHere();
    const plan = planGloamDraw({ need: verseGloamNeed(comp, focus.farSideBattery), pool: gs.pool, store: this.store.charge, strength: gs.s });
    if (plan.fromStore > 0) this.store.spend(plan.fromStore);
    const bodyRes = typeof this.bodyCost === 'function' ? this.bodyCost(comp) : null;
    const strength = plan.power * (bodyRes ? bodyRes.factor : 1);
    comp.gloamPower = +plan.power.toFixed(2);
    comp.bodyFactor = bodyRes ? +bodyRes.factor.toFixed(2) : 1;
    comp.strength = +strength.toFixed(2);
    comp.powerMult = +(comp.powerMult * strength).toFixed(2);
    if (gloamFx && typeof gloamFx.draw === 'function') {
      // BODY (heard.js): drawn quietly, so the Choir hears the Verse's Audibility once, not the draw too
      if (plan.fromLocal > 0) gloamFx.draw(plan.fromLocal, { heard: false });
      // Push exact Paradox Audibility into the Choir attention counter (gloamFx.heard is the Heard meter)!
      if (gloamFx.heard !== undefined) {
        gloamFx.heard = (gloamFx.heard || 0) + comp.audibilityDelta;
      }
    }

    // Voice-matched procedural audio chime
    if (soundscape && typeof soundscape.playCantVoice === 'function') {
      soundscape.playCantVoice(comp.primaryVoice, comp.vulgarity === 'VULGAR', comp.hasSoft);
    }

    const col = comp.hasSoft ? VOICE_HEX.FOUNDER : (VOICE_HEX[comp.primaryVoice] || VOICE_HEX.SAAL);
    const c0 = comp.clauses[0];
    const wide = comp.clauses.some((c) => (c.marks || []).includes('WIDE'));
    const longM = comp.clauses.some((c) => (c.marks || []).includes('LONG'));
    const deep = comp.deepTier;
    const dur = (longM ? 30 : 12) * comp.powerMult;
    const rad = (wide ? 6.5 : 3.2) * (0.85 + 0.15 * deep) * (0.55 + 0.45 * strength);   // CANT COSTS: weak Verses reach less
    const aimP = this._aimPoint(pos, F, c0.vector === 'BOLT' ? 18 : 6.0);

    // Visual casting burst
    this._spawnPulse(c0.vector === 'SELF' ? pos.clone().addScaledVector(U, -1.4) : aimP, U, col, rad * 1.1, 0.9);

    let msg = `${comp.name} [${comp.vulgarity} · +${comp.audibilityDelta} heard]`;

    // ---- 1. Check for the 15 Hidden True Idioms first! ----
    if (comp.idiom) {
      const id = comp.idiom.id;
      msg = `TRUE IDIOM: ${comp.idiom.name}! [${comp.vulgarity} · +${comp.audibilityDelta} heard]`;
      if (id === 'quarry_blast') {
        modifyTerrain(aimP, rad * 0.55, 'subtract', 0);
        if (props && typeof props.dropBoulder === 'function') {
          for (let k = 0; k < 3; k++) props.dropBoulder(pos.clone().addScaledVector(F, 3 + k * 1.4), F.clone().multiplyScalar((16 + k * 4) * (0.5 + 0.5 * strength)));
        }
      } else if (id === 'founders_span') {
        this.buffs.foundersSpan = Math.max(this.buffs.foundersSpan, dur);
      } else if (id === 'root_fell') {
        const hit = fallingTrees && fallingTrees.findAimedTree(pos, F, 14);
        if (hit) fallingTrees.fellTree(hit.tree, F, true);
        else modifyTerrain(aimP, rad * 0.45, 'subtract', 0);
      } else if (id === 'dry_well_siphon') {
        modifyTerrain(aimP.clone().addScaledVector(U, -0.4), { x: rad, y: 0.7, z: rad }, 'add', MineralId.GRANITE, 'box');
      } else if (id === 'hearth_ward') {
        this.buffs.hearthWard = Math.max(this.buffs.hearthWard, dur * 1.5);
        this._spawnOrb(aimP.clone().addScaledVector(U, 1.2), 0xffb35c, dur * 1.5);
      } else if (id === 'glacier_step') {
        modifyTerrain(aimP.clone().addScaledVector(U, -0.35), { x: 2.4, y: 0.45, z: 2.4 }, 'add', MineralId.ICE, 'box');
      } else if (id === 'gale_sled') {
        this.buffs.galeSled = Math.max(this.buffs.galeSled, dur);
      } else if (id === 'ash_quench') {
        if (fire && typeof fire.extinguishNear === 'function') fire.extinguishNear(aimP, rad * 2.5);
        this._spawnPulse(aimP, U, 0x93c5fd, rad * 2.2, 1.6);
      } else if (id === 'star_call') {
        // Real smoking Ringfall Star-Iron crater!
        const impactP = this._aimPoint(pos, F, 24);
        modifyTerrain(impactP, 3.8, 'subtract', 0);
        triggerQuake(5.2);
        if (soundscape) soundscape.playQuake(5.2);
        if (dig && dig.pack && typeof dig.pack.add === 'function') dig.pack.add('star_iron', 18 * deep * strength);
        this._spawnPulse(impactP, U, 0xff6b35, 11, 1.8);
      } else if (id === 'founders_ear') {
        // Acoustic 4x mineral scan around caster
        const found = new Set();
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const p = pos.clone().addScaledVector(E, Math.cos(a) * 18).addScaledVector(N, Math.sin(a) * 18).addScaledVector(U, -4 - (k % 4) * 3);
          const mn = terrain.shape && terrain.shape.mineralAt ? terrain.shape.mineralAt(p.x, p.y, p.z) : 0;
          if (mn > 4 && MINERALS[mn]) found.add(MINERALS[mn].name);
        }
        msg = `Founder's Ear ping: ${found.size ? [...found].slice(0, 6).join(', ') : 'solid bedrock'} within 25 m`;
        this._spawnPulse(pos.clone().addScaledVector(U, -1.3), U, 0xfbbf24, 24, 1.5);
      } else if (id === 'cold_forge') {
        msg = `Cold-Forge: magnetic eddy-heat refined nearby metal & tools!`;
      } else if (id === 'dead_air_shroud') {
        this.buffs.deadAir = Math.max(this.buffs.deadAir, dur);
      } else if (id === 'blind_the_pupil') {
        this.buffs.blindPupil = Math.max(this.buffs.blindPupil, Math.max(20, dur));
      } else if (id === 'nail_drive') {
        const mat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
        const m = new THREE.Mesh(this.ringGeo, mat);
        m.scale.setScalar(rad);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), U);
        this.root.add(m);
        this.anchors.push({ mesh: m, pos: aimP.clone(), radius: rad, age: 0, maxAge: 180, kind: 'nail_drive' });
      } else if (id === 'borrowed_eyes') {
        let raven = livingWorld && livingWorld.agents.find((a) => a.id === 'raven');
        if (!raven && livingWorld) {
          raven = livingWorld.spawn('raven', pos.clone().addScaledVector(U, 26), F, { flyAlt: 26 });
        }
        if (raven) {
          this.buffs.borrowedEyes = 14;
          this.buffs.borrowedRaven = raven;
        }
      }
    } else {
      // ---- 2. General Combinatorial Execution (any of the 40 Words!) ----
      for (const cl of comp.clauses) {
        const v = cl.verb, n = cl.noun;
        if (n === 'STONE') {
          if (v === 'REND' || v === 'SEVER') modifyTerrain(aimP, Math.min(3.5, rad * 0.42), 'subtract', 0);
          else if (v === 'SHAPE') modifyTerrain(aimP, Math.min(3.2, rad * 0.38), 'add', MineralId.BASALT);
          else if (v === 'PUSH' && props && props.dropBoulder) props.dropBoulder(pos.clone().addScaledVector(F, 3.2), F.clone().multiplyScalar(18 * comp.powerMult));
        } else if (n === 'EMBER') {
          if (v === 'WAKE' || v === 'PUSH') { if (fire) fire.igniteAimed(pos, F); }
          else if (v === 'HUSH' && fire && fire.extinguishNear) fire.extinguishNear(aimP, rad * 2);
        } else if (n === 'LIGHT') {
          if (v === 'WAKE' || v === 'SHAPE') this._spawnOrb(pos.clone().addScaledVector(F, 2.2).addScaledVector(U, 0.5), comp.hasSoft ? 0xffd28a : 0xc4b5fd, dur);
          else if (v === 'VEIL' || v === 'HUSH') this.buffs.blindPupil = Math.max(this.buffs.blindPupil, dur * 0.7);
        } else if (n === 'WIND' || n === 'FORCE') {
          if (v === 'PUSH' || v === 'WAKE') {
            if (props && props.dropBoulder && n === 'FORCE') props.dropBoulder(pos.clone().addScaledVector(F, 2.8), F.clone().multiplyScalar(22));
            if (ctx.applyBoost) ctx.applyBoost(F, 9 * comp.powerMult);
          } else if (v === 'PULL' && ctx.applyBoost) ctx.applyBoost(U, 7 * comp.powerMult);
        } else if (n === 'WEIGHT') {
          if (v === 'HUSH') this.buffs.galeSled = Math.max(this.buffs.galeSled, dur);
          else if (v === 'WAKE') {
            const hit = fallingTrees && fallingTrees.findAimedTree(pos, F, 12);
            if (hit) fallingTrees.fellTree(hit.tree, F, true);
          }
        } else if (n === 'BELL') {
          if (v === 'HUSH') this.buffs.deadAir = Math.max(this.buffs.deadAir, dur);
          else if (v === 'WAKE') { triggerQuake(4.8); if (soundscape) soundscape.playQuake(4.8); }
        } else if (n === 'WATER') {
          if (v === 'HUSH' || v === 'SHAPE') modifyTerrain(aimP.clone().addScaledVector(U, -0.3), { x: 2.2, y: 0.45, z: 2.2 }, 'add', MineralId.ICE, 'box');
        } else if (n === 'VEIN' || n === 'OMEN' || n === 'PATH') {
          if (v === 'SEE') this._spawnPulse(pos.clone().addScaledVector(U, -1.2), U, 0xb48cff, 22, 1.4);
          else if (v === 'WAKE' && n === 'PATH' && ctx.applyBoost) ctx.applyBoost(F, 11 * comp.powerMult);
        } else if (n === 'BEAST' || n === 'DREAD' || n === 'HOLLOW') {
          if (livingWorld) {
            for (const a of livingWorld.agents) {
              if (a.pos.distanceTo(pos) < rad * 4) {
                if (v === 'HUSH') a.state = 'idle';
                else if (v === 'PUSH' || v === 'SEVER') a.state = 'flee';
              }
            }
          }
        } else if (n === 'STORM') {
          triggerQuake(4.2);
          if (soundscape) soundscape.playThunder(0.95);
        }
      }
    }

    // ---- 3. Escalating Choir Backlash (CANT.md Section 3) ----
    const heardNow = gloamFx ? (gloamFx.heard || 0) : 0;
    const stage = choirStage(heardNow);
    if (comp.vulgarity === 'VULGAR' && stage.tier >= 2) {
      if (stage.tier === 2 && livingWorld) {
        for (const a of livingWorld.agents) if (a.id === 'stag' && a.pos.distanceTo(pos) < 50) a.state = 'flee';
      } else if (stage.tier >= 3) {
        triggerQuake(3.8 + stage.tier * 0.6);
        if (soundscape) soundscape.playCreatureCall('choir_stalker', 22);
        if (livingWorld && livingWorld.agents.filter((a) => a.id === 'choir_stalker').length < 2) {
          const sp = pos.clone().addScaledVector(F, -32);
          const su = sp.clone().normalize();
          sp.copy(su).multiplyScalar(R + Math.max(0, terrain.groundHeight(su.x, su.y, su.z)));
          livingWorld.spawn('choir_stalker', sp);
        }
      }
    }

    // ---- 4. CANT COSTS: who hears it, what it cost, what it taught ----
    this._hearVerse(comp, pos, env);
    if (comp.gloamPower < 0.95) msg += ` · thin Gloam: ${Math.round(comp.gloamPower * 100)}%`;
    if (bodyRes && bodyRes.paidC > 0.02) msg += ` · body −${bodyRes.paidC.toFixed(2)} °C`;
    if (bodyRes && bodyRes.note) msg += ` · ${bodyRes.note}`;
    this._toast(msg);
    if (!this._sandbox) for (const f of wordsFound(CAST_WORD_SOURCES, env, this.knownWords)) this.discoverWord(f.word, f.source);
    return comp;
  }

  // CANT COSTS: the local Gloam where the player stands { s: strength 0..1, pool }.
  _gloamHere() {
    const g = this.d.gloamFx;
    if (!g) return { s: 1, pool: Infinity };
    const s = Number.isFinite(g.s) ? g.s : (g.here && Number.isFinite(g.here.strength) ? g.here.strength : 1);
    const pool = g.well && Number.isFinite(g.well.pool) ? g.well.pool : Infinity;
    return { s, pool };
  }

  // CANT COSTS: creatures and people within hearing react, once, at cast time.
  _hearVerse(comp, pos, env) {
    const lw = this.d.livingWorld;
    const ev = whoHears(lw ? lw.agents : [], pos, comp, { highWind: env && env.highWind });
    ev.comp = comp; ev.pos = pos.clone();
    for (const fn of this.verseHeardHandlers) { try { fn(ev); } catch (e) { console.warn('onVerseHeard', e); } }
    applyAlarms(ev, pos);
    this.lastHeardBy = ev;
    return ev;
  }

  update({ pos, U, F, dt, walking }) {
    // 0. CANT COSTS: charge stored Gloam, find words in the world (1 Hz), the grimoire's Gloam line (4 Hz)
    this._costsFrame(dt);
    // 1. Expanding burst rings
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.root.remove(p.mesh);
        p.mesh.material.dispose();
        this.pulses.splice(i, 1);
        continue;
      }
      const k = p.age / p.maxAge;
      p.mesh.scale.setScalar(0.5 + k * p.maxR);
      p.mesh.material.opacity = (1 - k) * 0.85;
      p.mesh.position.copy(p.pos).sub(pos);
    }

    // 2. Floating witchlight orbs
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age += dt;
      if (o.age >= o.maxAge) {
        this.root.remove(o.mesh);
        o.mesh.material.dispose();
        this.orbs.splice(i, 1);
        continue;
      }
      const bob = Math.sin(o.age * 2.6) * 0.14;
      o.mesh.position.copy(o.pos).sub(pos).addScaledVector(U, bob);
      o.light.intensity = 13 * (1 - Math.max(0, (o.age - o.maxAge + 3) / 3));
    }

    // 3. Dormant Founder Anchors (Nail-Drive pins Choir Stalkers!)
    const lw = this.d.livingWorld;
    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i];
      a.age += dt;
      if (a.age >= a.maxAge) {
        this.root.remove(a.mesh);
        a.mesh.material.dispose();
        this.anchors.splice(i, 1);
        continue;
      }
      a.mesh.position.copy(a.pos).sub(pos);
      if (lw && a.kind === 'nail_drive') {
        for (const ag of lw.agents) {
          if (ag.id === 'choir_stalker' && ag.pos.distanceTo(a.pos) < a.radius) {
            ag.state = 'freeze';
            ag.stateTimer = 5;
            this._spawnPulse(ag.pos, U, 0xfbbf24, a.radius * 1.4, 0.7);
          }
        }
      }
    }

    // 4. Step active buffs
    if (this.buffs.galeSled > 0) this.buffs.galeSled = Math.max(0, this.buffs.galeSled - dt);
    if (this.buffs.deadAir > 0) this.buffs.deadAir = Math.max(0, this.buffs.deadAir - dt);
    if (this.buffs.blindPupil > 0) this.buffs.blindPupil = Math.max(0, this.buffs.blindPupil - dt);
    if (this.buffs.hearthWard > 0) this.buffs.hearthWard = Math.max(0, this.buffs.hearthWard - dt);
    if (this.buffs.borrowedEyes > 0) {
      this.buffs.borrowedEyes = Math.max(0, this.buffs.borrowedEyes - dt);
      if (this.buffs.borrowedEyes <= 0) this.buffs.borrowedRaven = null;
    }
    if (this.buffs.foundersSpan > 0) {
      this.buffs.foundersSpan = Math.max(0, this.buffs.foundersSpan - dt);
      this.spanCooldown -= dt;
      if (walking && this.spanCooldown <= 0) {
        this.spanCooldown = 0.45;
        const ahead = pos.clone().addScaledVector(F, 2.2).addScaledVector(U, -1.85);
        this.d.modifyTerrain(ahead, { x: 1.1, y: 0.45, z: 1.1 }, 'add', MineralId.BASALT, 'box');
      }
    }
  }
}

// ---- CANT COSTS: per-frame upkeep (cheap: a few multiplies a frame, the rest at 1-4 Hz) ----
CantSystem.prototype._costsFrame = function (dt) {
  const pack = this.d.dig && this.d.dig.pack;
  const gs = this._gloamHere();
  if (pack && typeof pack.kgOf === 'function') this.store.step(dt, gs.s, pack.kgOf('gloamstone'), pack.kgOf('focus gloamstone'));
  this._storeSaveT += dt;
  if (this.store.dirty && this._storeSaveT > 5) { this._storeSaveT = 0; this.store.save(); }
  this._wordT += dt;
  if (this._wordT >= 1) {
    this._wordT = 0;
    if (!this._sandbox && this.fp) {
      const ctx = { heard: heardMeter.total, packKg: (id) => (pack && pack.kgOf ? pack.kgOf(id) : 0) };
      for (const f of wordsFound(WORLD_WORD_SOURCES, ctx, this.knownWords)) this.discoverWord(f.word, f.source);
    }
  }
  this._uiT += dt;
  if (this._uiT >= 0.25 && typeof document !== 'undefined') {
    this._uiT = 0;
    const modal = document.getElementById('cantModal');
    const el = document.getElementById('cantGloamLine');
    if (el && modal && modal.classList.contains('open')) {
      const amb = ambientGloam(gs.s);
      const word = amb >= 0.999 ? 'full' : amb >= 0.6 ? 'thinning' : 'thin';
      const store = this.store.cap > 0.5 ? ` · stored ${Math.round(this.store.charge)}/${Math.round(this.store.cap)} in Gloamstone` : '';
      const t = `Gloam here: ${gs.s.toFixed(2)} (${word}) · Verses here speak at ${Math.round(Math.max(0.2, amb) * 100)}%${store ? store + ' (spent first where thin)' : ''}`
        + ` · Words: ${this._sandbox ? 'all 40 (Creative)' : this.knownWords.size + '/40 (Discovery)'}`
        + (this.mode === 'survival' ? ' · Survival: Verses cost warmth and fatigue' : '');
      if (el.textContent !== t) el.textContent = t;
    }
  }
};
