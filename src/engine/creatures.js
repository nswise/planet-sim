// Full-sphere Living World engine: biome-aware animated wildlife (ravens, stags,
// timber wolves, river trout), dark-fantasy human NPCs (hooded pilgrims), and
// cosmic-horror Choir Stalkers.
//
// - Lazy-loads skeletal-rigged GLBs from build/creatures/<id>.js (works over file://)
// - Clones skinned meshes cleanly via SkeletonUtils.clone + per-agent AnimationMixer
// - Parallel-transports tangent headings on the 3,390 km sphere (pole-safe, floating origin)

import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../../vendor/addons/utils/SkeletonUtils.js';
import { R } from './planet.js';
import { transportHeading, yawHeading } from './physics.js';
import { CREATURE_SPECS, desiredPopulation, chooseBehavior } from './creaturemath.js';
import { verseAlarmBehavior } from './cantcost.js'; // CANT COSTS hook: creatures that heard a Verse (cantfx.js)
import { CreatureMinds } from './creaturemind.js'; // CREATURES step 3: senses, awareness, reactions (CREATURES.md)
import { NOISE_DB, ambientDb } from './creaturesense.js';

const loader = new GLTFLoader();
const CACHE = new Map(); // id -> { scene, clips }
const LOADING = new Map();

let _envMapRef = null;
const _envMats = [];

function loadCreatureModel(id) {
  if (CACHE.has(id)) return Promise.resolve(CACHE.get(id));
  if (LOADING.has(id)) return LOADING.get(id);

  const p = new Promise((resolve) => {
    const parseB64 = (b64) => {
      if (!b64) { resolve(null); return; }
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      loader.parse(bytes.buffer, '', (gltf) => {
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            o.frustumCulled = false; // skinned meshes around floating origin stay always cleanly culled by distance
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const mat of mats) {
              if (!mat) continue;
              const nm = ((o.name || '') + ' ' + (mat.name || '')).toLowerCase();
              const isHairCard = nm.includes('hair') || nm.includes('eyebrow') || nm.includes('eyelash') || nm.includes('braid') || nm.includes('ponytail') || nm.includes('short0') || nm.includes('long0');
              if (isHairCard) {
                mat.transparent = false;
                mat.alphaTest = 0.42;
                mat.depthWrite = true;
                mat.side = THREE.DoubleSide;
              } else if (mat.transparent) {
                // Prevent depth-sorting bleed on opaque human skin & garments
                mat.transparent = false;
                mat.depthWrite = true;
              }
              const isHorrorMat = id === 'star_spawn' || id === 'mi_go' || id === 'shoggoth' || id === 'giant_spider' || id === 'choir_stalker';
              if ('envMapIntensity' in mat) {
                if (_envMapRef && !mat.envMap) mat.envMap = _envMapRef;
                const mul = isHorrorMat ? 0.22 : 1.05;
                mat.userData.baseEnvMul = mul;
                mat.envMapIntensity = mul * 0.52;
                _envMats.push(mat);
              }
              if (isHorrorMat) {
                if ('clearcoat' in mat && mat.clearcoat > 0.28) mat.clearcoat = 0.28;
                const isGlow = nm.includes('eye') || nm.includes('brain') || nm.includes('core') || (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.15);
                if (!isGlow && mat.color && (id === 'star_spawn' || id === 'mi_go' || id === 'shoggoth')) {
                  mat.color.multiplyScalar(0.45);
                }
              }
              mat.needsUpdate = true;
            }
          }
        });
        const entry = { scene: gltf.scene, clips: gltf.animations || [] };
        CACHE.set(id, entry);
        resolve(entry);
      }, () => resolve(null));
    };

    if (window.__creaturePack && window.__creaturePack[id]) {
      parseB64(window.__creaturePack[id]);
      return;
    }
    const sc = document.createElement('script');
    sc.src = `build/creatures/${id}.js`;
    sc.onload = () => parseB64(window.__creaturePack && window.__creaturePack[id]);
    sc.onerror = () => resolve(null);
    document.head.appendChild(sc);
  });

  LOADING.set(id, p);
  return p;
}

const _U = new THREE.Vector3();
const _X = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _toP = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _GW = [0, 0];

export class LivingWorld {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.root = new THREE.Group();
    this.root.name = 'living-world';
    scene.add(this.root);

    this.agents = []; // active living creatures & NPCs
    this.enabled = true;
    this.spawnTimer = 0.8;
    this.callTimer = 6.0;
    this.onCall = null; // optional audio hook: (id, dist) => void
    this.nextUid = 1;
    this._tick = 0;
    if (scene && scene.userData && scene.userData.skyEnvMap) _envMapRef = scene.userData.skyEnvMap;
    // CREATURES step 3 (creaturemind.js): each creature's senses and mind. creaturehunt.js
    // fills this.extra each frame (wind, light, noise, fires, the body...) and handles
    // bites, kills and carcasses; without it the minds still run on what update() gets.
    this.minds = new CreatureMinds();
    this.minds.onCall = (id, d) => { if (this.onCall) this.onCall(id, d); };
    this.extra = null;
    this._mctx = { agents: this.agents };
  }

  // CREATURES hook for factions (step 4): fn(ev) when a creature becomes alert or
  // reacts to you; ev = { agent, from, to, cause, dist, player, reaction } and fn may
  // change ev.reaction. Returns an unsubscribe. (The Cant's hook is cant.onVerseHeard.)
  onCreatureAlert(fn) { return this.minds.onCreatureAlert(fn); }

  // The minds' frame context: what update() was given, plus this.extra.
  _mindCtx(args) {
    const c = this._mctx;
    c.now = (c.now || 0) + args.dt; c.dt = args.dt;
    c.player = args.pos; c.U = args.U; c.agents = this.agents;
    const sd = args.sunDot ?? 0.4;
    c.sunDot = sd;
    c.night = sd < -0.04;
    c.wink = (args.eclipseRed || 0) > 0.25;
    c.light = Math.max(0.12, Math.min(1, (sd + 0.1) / 0.25)) * (1 - 0.7 * (args.eclipseRed || 0));
    c.running = !!args.running && !!args.walking;
    c.moving = c.running || !!args.walking;
    c.noiseDb = c.running ? NOISE_DB.run : c.moving ? NOISE_DB.walk : NOISE_DB.still;
    c.ambient = ambientDb(0, 0);
    c.windSpeed = 0; c.wind = c.wind || { x: 0, y: 0, z: 0 };
    c.choirTier = (args.heard || 0) > 0.5 ? 3 : (args.heard || 0) > 0.25 ? 2 : (args.heard || 0) > 0.05 ? 1 : 0;
    c.impacts = null;
    if (this.extra) Object.assign(c, this.extra);
    return c;
  }

  clear() {
    for (const a of this.agents) {
      if (a.group) this.root.remove(a.group);
    }
    this.agents.length = 0;
  }

  /**
   * Explicitly spawn a creature at planet-centred position `pos` (used both by
   * the ecosystem spawner and by World Builder / test hooks).
   */
  spawn(id, posVec, headingVec = null, opts = {}) {
    const spec = CREATURE_SPECS[id];
    if (!spec) return null;
    const u = posVec.clone().normalize();
    let h = headingVec ? headingVec.clone() : new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    h.addScaledVector(u, -h.dot(u));
    if (h.lengthSq() < 1e-6) {
      h.set(0, 1, 0).addScaledVector(u, -u.y);
      if (h.lengthSq() < 1e-6) h.set(1, 0, 0).addScaledVector(u, -u.x);
    }
    h.normalize();

    const sc = opts.scale || (spec.scaleMin + Math.random() * (spec.scaleMax - spec.scaleMin));
    const agent = {
      uid: this.nextUid++,
      id,
      spec,
      pos: posVec.clone(),
      prevU: u.clone(),
      H: h,
      scale: sc,
      state: 'wander',
      clipName: null,
      phase: Math.random() * 20,
      stateTimer: 2 + Math.random() * 6,
      wanderTurn: (Math.random() - 0.5) * 0.45,
      circleDir: Math.random() < 0.5 ? 1 : -1,
      flyAlt: spec.kind === 'air' ? (opts.flyAlt || (18 + Math.random() * 28)) : 0,
      swimDepth: spec.kind === 'water' ? (0.45 + Math.random() * 0.85) : 0,
      persistent: !!opts.persistent,
      group: new THREE.Group(),
      mixer: null,
      actions: {},
      activeAction: null,
      loaded: false,
    };
    agent.group.scale.setScalar(sc);
    this.root.add(agent.group);
    this.agents.push(agent);

    loadCreatureModel(spec.model || id).then((tpl) => { // FACTIONS: a species may wear another's model (spec.model)
      if (!tpl || !this.agents.includes(agent)) return;
      const inst = cloneSkinned(tpl.scene);
      agent.group.add(inst);
      agent.mixer = new THREE.AnimationMixer(inst);
      for (const clip of tpl.clips) {
        agent.actions[clip.name] = agent.mixer.clipAction(clip);
      }
      agent.loaded = true;
      const first = agent.clipName || (tpl.clips[0] && tpl.clips[0].name);
      if (first) this._playClip(agent, first, true);
    });

    return agent;
  }

  _playClip(agent, name, immediate = false) {
    if (!agent.loaded || !agent.actions[name]) return;
    if (agent.clipName === name && agent.activeAction) return;
    const next = agent.actions[name];
    next.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    if (agent.activeAction && !immediate) {
      agent.activeAction.crossFadeTo(next, 0.32, false);
    } else if (agent.activeAction && agent.activeAction !== next) {
      agent.activeAction.stop();
    }
    agent.activeAction = next;
    agent.clipName = name;
  }

  _trySpawnNear(id, playerPos, U, N, E, worldObjects) {
    const spec = CREATURE_SPECS[id];
    const t = this.terrain;
    for (let attempt = 0; attempt < 10; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = spec.minDist + Math.random() * (spec.maxDist - spec.minDist);
      let wx = playerPos.x + (E.x * Math.cos(ang) + N.x * Math.sin(ang)) * dist;
      let wy = playerPos.y + (E.y * Math.cos(ang) + N.y * Math.sin(ang)) * dist;
      let wz = playerPos.z + (E.z * Math.cos(ang) + N.z * Math.sin(ang)) * dist;
      // Human NPCs love spawning near player-built cottages/fire pits if any exist nearby
      if (spec.kind === 'npc' && attempt < 4 && worldObjects && worldObjects.items.length) {
        const b = worldObjects.items[Math.floor(Math.random() * worldObjects.items.length)];
        if (b && b.pos.distanceTo(playerPos) < 90) {
          const oa = Math.random() * Math.PI * 2, od = 6 + Math.random() * 14;
          wx = b.pos.x + (E.x * Math.cos(oa) + N.x * Math.sin(oa)) * od;
          wy = b.pos.y + (E.y * Math.cos(oa) + N.y * Math.sin(oa)) * od;
          wz = b.pos.z + (E.z * Math.cos(oa) + N.z * Math.sin(oa)) * od;
        }
      }
      const l = Math.hypot(wx, wy, wz) || 1;
      const ux = wx / l, uy = wy / l, uz = wz / l;
      t.groundWater(ux, uy, uz, _GW);
      const gh = _GW[0], wl = _GW[1];

      if (spec.kind === 'water') {
        if (wl <= gh + 0.65) continue;
        const p = new THREE.Vector3(ux, uy, uz).multiplyScalar(R + wl - 0.55);
        return this.spawn(id, p);
      }
      if (spec.kind === 'air') {
        const flyAlt = 18 + Math.random() * 28;
        const p = new THREE.Vector3(ux, uy, uz).multiplyScalar(R + Math.max(gh, wl) + flyAlt);
        return this.spawn(id, p, null, { flyAlt });
      }
      // Land / NPC / Horror: require dry ground above water and reasonable slope
      if (gh <= wl + 0.35) continue;
      // Check local slope (~2 m offset) so creatures don't spawn on vertical cliffs
      const nx = wx + E.x * 2.5, ny = wy + E.y * 2.5, nz = wz + E.z * 2.5;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const gh2 = t.groundHeight(nx / nl, ny / nl, nz / nl);
      if (Math.abs(gh2 - gh) > 2.2) continue;

      const p = new THREE.Vector3(ux, uy, uz).multiplyScalar(R + gh);
      return this.spawn(id, p);
    }
    return null;
  }

  update({ pos, U, N, E, F, dt, alt, gH, wl, sunDot, eclipseRed, gloam, heard, walking, running, worldObjects, fire }) {
    if (!this.enabled || !this.terrain || !this.terrain.ready) return;
    if ((this._tick & 15) === 0 && this.scene && this.scene.userData) {
      const em = this.scene.userData.skyEnvMap;
      const ei = this.scene.userData.skyEnvIntensity ?? 0.5;
      if (em) _envMapRef = em;
      for (let i = 0; i < _envMats.length; i++) {
        const m = _envMats[i];
        if (em && !m.envMap) { m.envMap = em; m.needsUpdate = true; }
        m.envMapIntensity = (m.userData.baseEnvMul ?? 1.0) * ei;
      }
    }

    // 1. Periodic biome population maintenance
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.6;
      // Count nearby player structures & check nearby water
      let nearBuildings = 0;
      if (worldObjects && worldObjects.items.length) {
        for (let i = 0; i < worldObjects.items.length; i++) {
          if (worldObjects.items[i].pos.distanceTo(pos) < 110) nearBuildings++;
        }
      }
      let hasWaterNear = wl > gH + 0.35;
      if (!hasWaterNear && alt < 90) {
        for (let k = 0; k < 6; k++) {
          const a = k * (Math.PI / 3);
          const wx = pos.x + (E.x * Math.cos(a) + N.x * Math.sin(a)) * 28;
          const wy = pos.y + (E.y * Math.cos(a) + N.y * Math.sin(a)) * 28;
          const wz = pos.z + (E.z * Math.cos(a) + N.z * Math.sin(a)) * 28;
          const l = Math.hypot(wx, wy, wz) || 1;
          this.terrain.groundWater(wx / l, wy / l, wz / l, _GW);
          if (_GW[1] > _GW[0] + 0.55) { hasWaterNear = true; break; }
        }
      }
      const shape = this.terrain.shape;
      const tempC = shape && shape.temperature ? shape.temperature(U.y, Math.max(0, gH)) : 14;
      const moisture = shape && shape.moisture ? shape.moisture(U.x, U.y, U.z) : 0.5;
      const target = desiredPopulation({
        tempC, moisture, groundH: gH, hasWaterNear, sunDot, eclipseRed,
        gloam, heard, farSide: U.x < -0.1, nearBuildings, alt,
      });

      const counts = {};
      for (const k of Object.keys(CREATURE_SPECS)) counts[k] = 0;
      for (const a of this.agents) if (!a.dead) counts[a.id] = (counts[a.id] || 0) + 1; // CREATURES: carcasses do not count

      for (const id of Object.keys(target)) {
        if ((counts[id] || 0) < target[id]) {
          this._trySpawnNear(id, pos, U, N, E, worldObjects);
        }
      }
    }

    // 2. Step each living agent: AI steering, full-sphere motion, grounding, skeletal animation
    this._tick++;
    this.minds.beginFrame(this._mindCtx(arguments[0])); // CREATURES step 3: the minds' frame (creaturemind.js)
    let closestCall = null;
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      const dist = a.pos.distanceTo(pos);
      if (!a.persistent && dist > a.spec.despawnDist) {
        this.root.remove(a.group);
        this.agents.splice(i, 1);
        continue;
      }

      if (a.dead) { this._drawDead(a, pos, dist); continue; } // CREATURES: a carcass lies still (creaturehunt.js)

      a.phase += dt;
      a.stateTimer -= dt;
      const expired = a.stateTimer <= 0;
      if (expired) {
        a.stateTimer = 2.5 + Math.random() * 5.5;
        a.wanderTurn = (Math.random() - 0.5) * 0.65;
      }

      // Check player gaze & nearest campfire
      _toP.subVectors(pos, a.pos);
      const invD = dist > 1e-4 ? 1 / dist : 0;
      const lookDot = -(F.x * _toP.x + F.y * _toP.y + F.z * _toP.z) * invD;
      const playerLookingAt = lookDot > 0.72;
      let nearFireDist = 999;
      let nearFirePos = null;
      if (worldObjects && worldObjects.items.length) {
        for (let j = 0; j < worldObjects.items.length; j++) {
          const it = worldObjects.items[j];
          if (it.prefab === 'stone_fire_pit') {
            const fd = it.pos.distanceTo(a.pos);
            if (fd < nearFireDist) { nearFireDist = fd; nearFirePos = it.pos; }
          }
        }
      }

      // CANT COSTS hook (see cantcost.js): a Verse heard lately (flee / turn and watch / come) comes first
      const beh = verseAlarmBehavior(a, { distToPlayer: dist, playerLookingAt, dt })
        || this.minds.behavior(a, { dist, lookingAt: playerLookingAt, nearFireDist, expired }) // CREATURES step 3: senses and moods (creaturemind.js)
        || chooseBehavior(a, {
        distToPlayer: dist,
        playerLookingAt,
        playerRunning: !!running,
        sunDot,
        nearFireDist,
        timerExpired: expired,
        rand: Math.random(),
      });
      a.state = beh.state;

      // Local sphere up & parallel-transported heading
      _U.copy(a.pos).normalize();
      transportHeading(a.H, a.prevU, _U);
      a.prevU.copy(_U);

      // Desired steering yaw
      let turn = beh.turnBias;
      if (beh.state === 'flee' || beh.state === 'flee_fire' || beh.state === 'stalk' || beh.state === 'greet' || beh.state === 'circle' || beh.steer) { // CANT COSTS: beh.steer
        const ref = beh.target || ((beh.state === 'flee_fire' && nearFirePos) ? nearFirePos : pos); // CANT COSTS: beh.target
        _tan.subVectors(ref, a.pos);
        _tan.addScaledVector(_U, -_tan.dot(_U));
        if (_tan.lengthSq() > 1e-6) {
          _tan.normalize();
          if (beh.state === 'flee' || beh.state === 'flee_fire') _tan.negate();
          if (beh.state === 'circle') {
            // Tangent perpendicular to player direction
            _X.crossVectors(_U, _tan).multiplyScalar(a.circleDir);
            _tan.copy(_X);
          }
          _X.crossVectors(_U, a.H); // local left (+X)
          const sinA = _X.dot(_tan);
          const cosA = a.H.dot(_tan);
          const ang = Math.atan2(sinA, cosA);
          turn = Math.max(-2.6, Math.min(2.6, ang * 2.4));
        }
      }
      if (Math.abs(turn) > 1e-4) yawHeading(a.H, _U, -turn * dt);

      // Move forward along tangent heading H and probe ground/water ahead
      if (beh.speed > 0.01) {
        const stepM = beh.speed * dt;
        const nx = a.pos.x + a.H.x * stepM;
        const ny = a.pos.y + a.H.y * stepM;
        const nz = a.pos.z + a.H.z * stepM;
        const nl = Math.hypot(nx, ny, nz) || 1;
        const nux = nx / nl, nuy = ny / nl, nuz = nz / nl;
        this.terrain.groundWater(nux, nuy, nuz, _GW);
        const ngh = _GW[0], nwl = _GW[1];

        if (a.spec.kind === 'air') {
          const baseH = Math.max(ngh, nwl);
          const targetR = R + baseH + a.flyAlt + Math.sin(a.phase * 0.65) * 3.0;
          const curR = a.pos.length();
          const newR = curR + (targetR - curR) * Math.min(1, dt * 1.4);
          a.pos.set(nux * newR, nuy * newR, nuz * newR);
        } else if (a.spec.kind === 'water') {
          if (nwl > ngh + 0.45) {
            const targetR = R + Math.max(ngh + 0.25, nwl - a.swimDepth);
            a.pos.set(nux * targetR, nuy * targetR, nuz * targetR);
          } else {
            // Shallow bank ahead: turn back into deeper water!
            yawHeading(a.H, _U, (1.8 + Math.random() * 0.8) * a.circleDir * dt * 2.5);
          }
        } else if (this.ground && this.ground.enabled) {
          // COMBAT GROUND hook (see creatureground.js): the real ground (dug holes, structures), its step, giving way to you
          if (this.ground.move(a, nux, nuy, nuz, stepM, ngh, nwl) === 0) yawHeading(a.H, _U, (2.2 * a.circleDir) * dt * 2.5);
        } else {
          // Grounded wildlife / NPC / horror: avoid wading into deep water or scaling vertical cliffs
          const curGh = a.pos.length() - R;
          const slopeM = Math.abs(ngh - curGh) / Math.max(stepM, 0.15);
          if (ngh <= nwl + 0.12 || slopeM > 1.35) {
            yawHeading(a.H, _U, (2.2 * a.circleDir) * dt * 2.5);
          } else {
            const smoothR = a.pos.length() + (R + ngh - a.pos.length()) * Math.min(1, dt * 10);
            a.pos.set(nux * smoothR, nuy * smoothR, nuz * smoothR);
          }
        }
      }

      // COMBAT GROUND hook (see creatureground.js): skids and throws, gravity, the floor under it
      if (this.ground && this.ground.enabled && a.spec.kind !== 'air' && a.spec.kind !== 'water') this.ground.settle(a, dt);

      // Update floating-origin transform & local sphere orthonormal basis:
      // Blender -Y forward -> glTF +Z forward, so basis = (U x H, U, H) has det = +1.
      _U.copy(a.pos).normalize();
      _X.crossVectors(_U, a.H).normalize();
      _m4.makeBasis(_X, _U, a.H);
      a.group.quaternion.setFromRotationMatrix(_m4);
      // Slight banking angle for circling ravens
      if (a.spec.kind === 'air') {
        a.group.rotateZ(Math.max(-0.38, Math.min(0.38, turn * 0.55)));
      }
      a.group.position.copy(a.pos).sub(pos);
      if (a.cfx && this.fxHook) this.fxHook(a, dt, pos); // COMBAT hook (see combatfx.js): flinch, lean and tint of a hit

      // Smart distance LOD for butter-smooth 60 FPS: hide far skinned agents,
      // cast shadows only within 46 m, and half-rate animation updates beyond 36 m.
      const vis = dist < 125;
      if (a.group.visible !== vis) a.group.visible = vis;
      if (a.loaded && vis) {
        const wantSh = dist < 46;
        if (a._castShadow !== wantSh) {
          a._castShadow = wantSh;
          a.group.traverse((o) => { if (o.isMesh) o.castShadow = wantSh; });
        }
        if (a.mixer) {
          this._playClip(a, beh.clip);
          if (dist < 36) {
            a.mixer.update(dt * (beh.clip === 'Run' ? 1.25 : 1.0));
          } else if (((this._tick + a.uid) & 1) === 0) {
            a.mixer.update(dt * 2 * (beh.clip === 'Run' ? 1.25 : 1.0));
          }
        }
      }

      if ((a.id === 'raven' || a.id === 'wolf' || a.spec.kind === 'horror') && dist < 85) {
        if (!closestCall || dist < closestCall.dist) closestCall = { id: a.spec.kind === 'horror' ? 'choir_stalker' : a.id, dist };
      }
    }

    // 3. Occasional atmospheric creature calls (raven caw, wolf howl, Choir Stalker whisper)
    this.callTimer -= dt;
    if (this.callTimer <= 0 && closestCall && this.onCall) {
      this.onCall(closestCall.id, closestCall.dist);
      this.callTimer = closestCall.id === 'choir_stalker' ? (8 + Math.random() * 8) : (14 + Math.random() * 18);
    }
  }

  // CREATURES: a carcass lies on its side where it fell; it keeps its place as the world moves.
  _drawDead(a, pos, dist) {
    if (this.deathHook && this.deathHook(a, pos, dist)) return; // COMBAT hook (see combat.js): the body topples and lies on the real ground
    if (!a._deadPosed && a.loaded) {
      a._deadPosed = true;
      if (a.mixer) a.mixer.stopAllAction();
      _U.copy(a.pos).normalize();
      _X.crossVectors(_U, a.H).normalize();
      _m4.makeBasis(_X, _U, a.H);
      a.group.quaternion.setFromRotationMatrix(_m4);
      a.group.rotateZ(Math.PI / 2);
      a.deadLift = a.spec.radius * a.scale * 0.5;   // lying on its side: lift it out of the ground
    }
    if (!a._deadPosed) {
      _U.copy(a.pos).normalize();
      _X.crossVectors(_U, a.H).normalize();
      _m4.makeBasis(_X, _U, a.H);
      a.group.quaternion.setFromRotationMatrix(_m4);
    }
    a.group.position.copy(a.pos).sub(pos);
    if (a.deadLift) a.group.position.addScaledVector(_U.copy(a.pos).normalize(), a.deadLift);
    const vis = dist < 125;
    if (a.group.visible !== vis) a.group.visible = vis;
  }

  hudSummary() {
    if (!this.agents.length) return '';
    const by = {};
    for (const a of this.agents) if (!a.dead) by[a.id] = (by[a.id] || 0) + 1;
    const parts = [];
    for (const [id, n] of Object.entries(by)) {
      const nm = CREATURE_SPECS[id]?.name || id;
      const pl = nm.endsWith('Wolf') ? nm.slice(0, -1) + 'ves' : nm + 's';
      parts.push(`${n} ${n > 1 ? pl : nm}`);
    }
    return `life: ${parts.join(', ')}`;
  }
}
