// The full-size moon (engine review, milestone 1): fly from orbit down to the
// ground and walk anywhere. The camera always sits at the centre of the 3D
// scene and the world is moved around it, so everything stays steady even
// thousands of kilometres from the planet's centre.

import * as THREE from 'three';
import { R } from './planet.js';
import { Terrain, LEVELS, NEAR_LEVEL } from './lod.js';
import { ModifyTerrain } from './edits.js';
import { MINERALS } from './minerals.js';
import { DigController } from './digging2.js'; // DIG hook
import { resolveAssetCollisions } from './collision.js';
import { WorldObjects, PREFABS } from './worldobjects.js';
import { Footprints } from './footprints.js';
import { FallingTrees } from './fallingtrees.js';
import { PropBodies } from './bodiesview.js'; // PROPS hook: thrown stones, rolling boulders (see bodies.js, PHYSICS-PROPS.md)
// FIRE hook (see fire.js, puddles.js): wildfire (K lights it) and puddles in the real hollows
import { FireSystem } from './fire.js';
import { Puddles } from './puddles.js';
import { Minimap } from './minimap.js';
import { WorldMap } from './worldmap.js';
import { Soundscape } from './audio.js';
import { installMusic } from './music.js'; // MUSIC hook (see music.js, MUSIC.md): the original score, synthesised in the browser
import { LivingWorld } from './creatures.js';
import { LEXICON, FOCUSES, compileVerse } from './cant.js';
import { CantSystem } from './cantfx.js';
import { installCastFeel } from './cantcast.js'; // CAST FEEL hook (see cantcast.js)
import { GloamFx } from './gloamfx.js'; // GLOAM hook (see gloam.js, gloamfx.js, GLOAM.md): the winds of magic
import { groundMaterial, waterMaterial, installAtmosphere, atmosphere, skyDome } from './materials.js';
import { sampleMap } from './tectonics.js';
import { riverSpawn } from './riverribbons.js'; // RIVERS: the default start is on a river bank
import { WALK_MS, RUN_MS, JUMP_MS, DAY_HOURS, SWIM_MS } from '../environment.js';
import { gravityAt, transportHeading, yawHeading, headingFromYaw } from './physics.js';
import workerSrc from '../../build/world-worker.txt';
import { weatherFrame, weatherHud, weatherState, WEATHER_PRESETS, setWeatherPreset, setWeatherCustom, triggerQuake, setAuroraBoost, jumpToBloodEclipse } from './weatherhook.js'; // WEATHER hook (weather specialist): seasons, sun tilt, weather, clouds, rain — see WEATHER.md
import { winkGround } from './giant.js'; // GIANT hook: the Wink's red dimness on the ground (see giant.js, GIANT.md)
import { installSurvival } from './survival.js'; // SURVIVAL hook (see survival.js, BUILDING.md)
import { installBody } from './body.js'; // BODY hook (see body.js, BODY.md): the body in Survival, the Heard meter's effects, rest at a fire pit
import { installFirstHour } from './firsthour.js'; // FIRST HOUR hook (see firsthour.js, FIRSTHOUR.md): the Warden waystation and the first-hour checklist
import { installCreatureHunt } from './creaturehunt.js'; // CREATURES hook (see creaturehunt.js, CREATURES.md): creatures sense and react to you, hunting and carcasses
import { installWeapons } from './weapons.js'; // WEAPONS hook (see weapons.js, WEAPONS.md): craftable weapons, fighting creatures, their blows back
import { installCombat } from './combat.js'; // COMBAT hook (see combat.js, WEAPONS.md): hit reactions, creatures on the real ground, the Cant on creatures
import { installFactions } from './factions.js'; // FACTIONS hook (see factions.js, FACTIONS.md): Wardens, Scribes, the Heard and the folk remember what you do
import { installItems } from './items.js'; import { statMul } from './stats.js'; // RPG ITEMS hook (see items.js, stats.js, RPG.md): gear, random loot, armour, crafting currencies, the stats
import { installModular } from './modularbuild.js'; // MODULAR BUILDING hook (see modularbuild.js, modular.js, BUILDING.md): snap-together pieces in five tiers, support, upgrades
import { installProgression } from './progression.js'; // RPG PROGRESSION hook (see progression.js, progmath.js, RPG.md): level, attributes, skills, feats
import { installCallings } from './callingsui.js'; // CALLINGS hook (see callingsui.js, callings.js, RPG.md "Callings"): a starting weapon for every calling, chosen once per Survival run
import { installQuests } from './quests.js'; // QUESTS hook (see quests.js, QUESTS.md): quests, journal, dialogue, markers, Stillwater Hold and act 1
import { installFrontEnd } from './ui/frontend.js'; // FRONT END hook (see ui/frontend.js): title screen, menus, intro, pause, settings, the HUD
import { installDungeons } from './dungeons.js'; // DUNGEONS hook (see dungeons.js, dungeonmath.js, DUNGEONS.md): barrows and the first Keystone, carved into the voxel ground
import { installAtlas } from './atlas.js'; // ATLAS hook (see atlas.js, atlasmath.js, ATLAS.md): provinces, settlements, landmarks and dungeons over the whole moon; window.__atlas
import { installRoads } from './roads.js'; // ROADS hook (see roads.js, roadmath.js, ROADS.md): the Founder Roads, lit waystations, journeys, ringfall craters, the Heard's host, bounties
import { installActs } from './acts.js'; // ACTS hook (see acts.js, storymath.js, ACTS.md): acts 2-3, the story's places, Keystones 2-5, the Nailhead
// PERF hook (see PERF.md): profiler (F3 panel, window.__moon.perf()), reversed float depth, shadow cache, fast ground raycasts, hidden-tab care
import { FrameProfiler, PS } from './perf.js';
import { RenderPipe, depthModeFrom, probeClipControl } from './renderpipe.js';
import { ShadowCache } from './shadowcache.js';
import { WalkRay } from './walkcast.js';
import { installPageCare, FrameGate, fpsCapFrom } from './pagecare.js';
import { LightPool, watchPointLights, poolSizeFrom } from './lightpool.js';
// end PERF hook

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
const num = (k, d) => (params.has(k) && !isNaN(+params.get(k)) ? +params.get(k) : d);

// ---------- scene ----------
installAtmosphere(); // aerial perspective replaces three.js's fog (see materials.js)
// PERF hook (renderpipe.js): reversed 32-bit float depth where the browser has EXT_clip_control (MSAA in the
// off-screen target), else the old logarithmic depth straight to the canvas; #depth=log forces the old way
watchPointLights(); // (lightpool.js) every PointLight the game makes from here on is a hidden marker for the pool
const REV_DEPTH = depthModeFrom(location.hash) === 'rev' && probeClipControl();
const renderer = new THREE.WebGLRenderer({ antialias: !REV_DEPTH, logarithmicDepthBuffer: !REV_DEPTH, reversedDepthBuffer: REV_DEPTH, powerPreference: 'high-performance' });
const pipe = new RenderPipe(renderer, REV_DEPTH ? 'rev' : 'log'), perf = new FrameProfiler(renderer), frameGate = new FrameGate(fpsCapFrom(location.hash));
// end PERF hook
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
// Cap DPR at 1.5 for butter-smooth 60 FPS on HiDPI displays while staying crisp
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const lightPool = new LightPool(scene, poolSizeFrom(location.hash)); // PERF hook (lightpool.js): a fixed number of point lights (#lights=N)

// Bake a lightweight procedural Sky/Horizon/Ground PMREM environment map ONCE at startup
// (< 3 ms, zero per-frame GPU cost) so PBR humans, armor, weapons, cottages & horror chitin
// catch lush natural sky-bounce light and crisp metallic specular highlights even in forest shade!
(() => {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envGeo = new THREE.SphereGeometry(20, 24, 16);
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){
      float y = vP.y;
      vec3 zenith = vec3(0.36, 0.56, 0.88);
      vec3 horiz  = vec3(0.78, 0.76, 0.72);
      vec3 ground = vec3(0.16, 0.18, 0.13);
      vec3 col = y >= 0.0 ? mix(horiz, zenith, pow(y, 0.6)) : mix(horiz * 0.62, ground, pow(-y, 0.45));
      gl_FragColor = vec4(col, 1.0);
    }`,
  });
  envScene.add(new THREE.Mesh(envGeo, envMat));
  const rt = pmrem.fromScene(envScene, 0.04);
  // Keep global scene.environment null so terrain/rocks/foliage keep their calibrated
  // 17-layer Poly Haven shading and pay zero PMREM cost; PBR characters & structures opt in!
  scene.userData.skyEnvMap = rt.texture;
  scene.userData.skyEnvIntensity = 0.52;
  envGeo.dispose(); envMat.dispose(); pmrem.dispose();
})();

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.2, 5e7);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
const sun = new THREE.DirectionalLight(0xfff2e0, 3);
// Crisp 2048x2048 shadow map with tight walking frustum (~0.21 m/texel dappled tree shade
// at 4x lower GPU shadow-pass cost than 4096x4096 for locked 60 FPS)
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1; sun.shadow.camera.far = 10000;
sun.shadow.radius = 1.35;
sun.shadow.intensity = 0.84;
const shadowCache = new ShadowCache(sun, renderer, 2); // PERF hook (shadowcache.js): redraw 30 times a second, shadows kept in place between
const hemi = new THREE.HemisphereLight(0x96bff5, 0x4a4234, 0.58);
// light from the ringed giant, which hangs still over the Watched Hemisphere (+X):
// sunlight it reflects at night, and the red ring of a blood eclipse
const giantLight = new THREE.DirectionalLight(0xc8cceb, 0);
giantLight.position.set(1, 0, 0); scene.add(giantLight, giantLight.target);
const skyMesh = skyDome();
scene.add(sun, sun.target, hemi, skyMesh);
// fog is used only under water; above it the air is drawn by the aerial perspective
scene.fog = new THREE.FogExp2(0xa8c4e0, 0);

const seed = params.get('seed') || 'Talveno';
$('seed').value = seed;
const terrain = new Terrain(scene, seed, groundMaterial(), waterMaterial(), workerSrc, params.get('workers') !== '0');
const worldObjects = new WorldObjects(scene, terrain);
const footprints = new Footprints(scene);
const fallingTrees = new FallingTrees(scene, terrain);
const livingWorld = new LivingWorld(scene, terrain);
const soundscape = new Soundscape();
footprints.onStep = (surf) => soundscape.playFootstep(surf);
fallingTrees.onImpact = (d) => soundscape.playTreeCrash(d);
livingWorld.onCall = (id, d) => soundscape.playCreatureCall(id, d);
soundscape.onMuteChange = (muted) => {
  if ($('muteBtn')) {
    $('muteBtn').classList.toggle('active', !muted);
    $('muteBtn').textContent = muted ? 'Muted (U)' : 'Sound (U)';
  }
};
addEventListener('pointerdown', () => soundscape.unlock(), { once: true });
addEventListener('keydown', () => soundscape.unlock(), { once: true });
installMusic({ soundscape, livingWorld }); // MUSIC hook (see music.js): cues by place, time, the Wink, combat and the Heard; wraps soundscape.update and livingWorld.update, no frame line, no key; window.__music
// PROPS hook (see bodiesview.js): T throws a stone (hold to charge, arc preview), P drops a boulder ahead
const props = new PropBodies(scene, terrain);
window.__props = props;
// FIRE hook (see fire.js, puddles.js)
const fire = new FireSystem(scene, terrain, fallingTrees);
const puddles = new Puddles(terrain);
const minimap = new Minimap($('minimap'), {
  onZoomChange: (rng) => { if ($('mmRange')) $('mmRange').textContent = rng >= 1000 ? `${(rng / 1000).toFixed(1)} km` : `${rng} m`; },
});
const worldMap = new WorldMap({
  modalEl: $('worldMapModal'),
  canvasEl: $('worldMapCanvas'),
  listEl: $('wmPinList'),
  coordsEl: $('wmCoords'),
  onTeleport: (latD, lonD) => {
    placeAt(latD, lonD, walking ? 2 : 180);
    vUp = 0;
    minimap.invalidate();
  },
  onPinsChange: (pins) => { minimap.pins = pins; },
});
// Handheld player lantern (toggle with L): illuminates dark caves, gothic halls & pitch-black Far Side nights
let lanternOn = false;
const handLantern = new THREE.PointLight(0xffa94a, 0, 28, 1.45);
scene.add(handLantern);

// Wrap ModifyTerrain so any terrain subtraction under a tree's roots makes it tumble naturally!
async function modifyTerrainWithPhysics(center, radius, op = 'subtract', fill = 0, shape) {
  const rad = typeof radius === 'object' ? Math.max(radius.x, radius.y, radius.z) : radius;
  const preTrees = op === 'subtract' ? fallingTrees.findTreesNear(center, rad + 1.85) : null;
  const res = await ModifyTerrain(center, radius, op, fill, shape);
  if (op === 'subtract') {
    fallingTrees.checkUndermined(center, radius, preTrees);
    const toolId = dig && dig.tool ? dig.tool.id : 'hands';
    soundscape.playDigHit(toolId === 'rite' ? 'rite' : toolId === 'pickaxe' ? 'rock' : toolId === 'axe' ? 'wood' : 'soil');
  } else {
    soundscape.playDigHit('soil');
  }
  minimap.invalidate();
  return res;
}

// ---------- where we are ----------
const pos = new THREE.Vector3();           // metres from the moon's centre
const deg = Math.PI / 180;
let headingSet = false, yawIn = 0;   // view heading: see frame()
function placeAt(latD, lonD, alt) {
  const la = latD * deg, lo = lonD * deg;
  pos.set(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
  const g = Math.max(0, terrain.groundHeight(pos.x, pos.y, pos.z));
  pos.multiplyScalar(R + g + alt);
  headingSet = false;                       // a new place: take the heading from #yaw again
}
let hour = num('hour', 40);                 // 0 = midnight at longitude 0
const hasAlt = params.has('alt');
let yaw = num('yaw', 0) * deg, pitch = num('pitch', hasAlt && num('alt', 2) > 2e5 ? -89 : -6) * deg;
// start on sunlit hilly land in walking mode by default (unless #alt= or #walk=0 is specified)
let lat0 = num('lat', 28), lon0 = num('lon', -16);
let walking = params.has('walk') ? params.get('walk') === '1' : (!hasAlt || num('alt', 2) < 20);
function startPlace() {
  // RIVERS: by default, a dry and scenic spot a little beyond the water's edge
  // of a river near (28, -16), facing the water (#lat= skips it, #yaw= keeps its heading)
  const rs = params.has('lat') ? null : riverSpawn(terrain.shape, terrain.map, 28, -16);
  if (rs) {
    lat0 = rs.lat; lon0 = rs.lon;
    if (!params.has('yaw')) yaw = rs.yaw * deg;
  } else if (!params.has('lat')) {
    let best = null, bestScore = -1;
    search: for (let ring = 0; ring < 45; ring++) for (let k = 0; k < 12 + ring * 6; k++) {
      const a = (k / (12 + ring * 6)) * Math.PI * 2, la = 28 + ring * 0.5 * Math.sin(a), lo = -16 + ring * 0.5 * Math.cos(a);
      const d = [Math.cos(la * deg) * Math.cos(lo * deg), Math.sin(la * deg), Math.cos(la * deg) * Math.sin(lo * deg)];
      const h = terrain.groundHeight(...d);
      if (h < 80 || h > 1100) continue;
      // prefer scenic rolling hills / wooded valleys with visible relief nearby
      const dN = [Math.cos((la + 0.008) * deg) * Math.cos(lo * deg), Math.sin((la + 0.008) * deg), Math.cos((la + 0.008) * deg) * Math.sin(lo * deg)];
      const dE = [Math.cos(la * deg) * Math.cos((lo + 0.008) * deg), Math.sin(la * deg), Math.cos(la * deg) * Math.sin((lo + 0.008) * deg)];
      const relief = Math.abs(terrain.groundHeight(...dN) - h) + Math.abs(terrain.groundHeight(...dE) - h);
      if (relief > bestScore) { bestScore = relief; best = [la, lo]; }
      if (relief > 45) break search;
    }
    if (best) { lat0 = best[0]; lon0 = best[1]; }
  }
  if (!params.has('hour')) hour = (((180 - lon0) / 360) * DAY_HOURS + 3.5 + DAY_HOURS) % DAY_HOURS;
  placeAt(lat0, lon0, num('alt', walking ? 2 : 9e6));
}
// the planet's shape (plates, erosion, rivers) takes a few seconds to work out
let placed = false;
terrain.onReady = () => {
  if (!placed) { placed = true; startPlace(); }
  if (terrain.fp) {
    worldObjects.loadForPlanet(terrain.fp);
    fallingTrees.loadForPlanet(terrain.fp);
    worldMap.loadForPlanet(terrain.fp);
    if (cant) cant.loadForPlanet(terrain.fp);
  }
  footprints.clear();
  livingWorld.clear();
};
if (terrain.ready) terrain.onReady(); else placeAt(lat0, lon0, num('alt', walking ? 2 : 9e6));
let vUp = 0, onGround = false, speedMul = 1;

// local directions: up (away from the centre), north, east (right-handed: E = N x U = screen right when facing N)
// N and E are for the compass, the HUD and the weather. The view heading H is a
// separate tangent vector carried along by parallel transport (physics.js), so
// it never flips or spins at the poles. #yaw= only sets the starting heading.
const U = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3(), F = new THREE.Vector3(), Rt = new THREE.Vector3();
const H = new THREE.Vector3(), prevU = new THREE.Vector3();
function frame() {
  U.copy(pos).normalize();
  N.set(0, 1, 0).addScaledVector(U, -U.y);
  if (N.lengthSq() < 1e-8) N.set(1, 0, 0).addScaledVector(U, -U.x);
  N.normalize();
  E.crossVectors(N, U);
  if (!headingSet) { headingFromYaw(U, yaw, H); headingSet = true; }
  else transportHeading(H, prevU, U);
  if (yawIn) { yawHeading(H, U, yawIn); yawIn = 0; }
  prevU.copy(U);
  F.copy(H).multiplyScalar(Math.cos(pitch)).addScaledVector(U, Math.sin(pitch));
  Rt.crossVectors(F, U).normalize();
}
// compass heading of H (0 = north, + = east), for code that still thinks in yaw (the world builder)
function headingYaw() { return Math.atan2(H.dot(E), H.dot(N)); }

// ---------- time and sun ----------
// The moon is locked to the gas giant, not the sun: it turns once per 108 h
// orbit, so every place gets day and night (about 54 h each).
// LOCKED (decision D3): real time by default, 1 game second per real second;
// #timescale=N starts faster, and the buttons change it.
let timeScale = num('timescale', 1);         // game seconds per real second
const sunDir = new THREE.Vector3();
function sunAt(h) {
  const a = (h / DAY_HOURS) * Math.PI * 2 - Math.PI;   // the sun is overhead at longitude 0 at hour 54
  sunDir.set(Math.cos(a), 0, -Math.sin(a)); // tilt and seasons come in milestone 4
}

// ---------- modular world builder ----------
let buildMode = false;
let buildCat = 'Buildings';
let buildPrefab = 'cottage_small';
let buildYaw = 0;
let buildSnap = true;
let buildPad = false;
const buildRay = new THREE.Raycaster();
const buildAim = new THREE.Vector3();

// ---------- DIG hook (see digging2.js, digrates.js, pack.js): real-time digging & felling (V), tools 1-5, pack (I) ----------
const dig = new DigController({
  terrain, fallingTrees, $,
  modifyWithPhysics: (c, r, op, fill) => modifyTerrainWithPhysics(c, r, op, fill),
  modifyRaw: (c, r, op, fill) => ModifyTerrain(c, r, op, fill).then((res) => { minimap.invalidate(); return res; }),
});
const TOOLS = dig.tools;
let invOpen = false;
let wxOpen = false;
let wxActivePreset = 'auto';
let wxSnowMode = false;
let digMode = false;
let digHeld = 0; // 0 none, 1 subtract (dig/fell), 2 add (pack earth)
const digInventory = dig.pack.items; // kg by item (pack.js), saved per planet
function renderInventory() { dig.renderDrawer(invOpen); }
function selectTool(idOrIdx) { dig.selectTool(idOrIdx); }
// ---------- end DIG hook ----------
// GLOAM hook (see gloamfx.js): Gloam motes and ribbons, violet flames, the minimap needle, the Earth Rite's strength
const gloamFx = new GloamFx(scene, { terrain, fire, minimap, dig, $ });
// THE CANT OF THE NAIL (cant.js, cantfx.js): 40-word Verse magic, Grimoire, 15 Hidden Idioms & Choir Paradox
const cant = new CantSystem(scene, { terrain, modifyTerrain: modifyTerrainWithPhysics, fallingTrees, props, fire, worldObjects, livingWorld, gloamFx, soundscape, dig });
// SURVIVAL hook (see survival.js): Creative/Survival mode, building costs, bucking logs, picking up stones, crafting
const survival = installSurvival({ $, worldObjects, PREFABS, dig, fallingTrees, props, terrain, cant, pos, buildMode: () => buildMode });
window.__survival = survival;
const body = installBody({ scene, $, survival, dig, worldObjects, fire, gloamFx, cant, soundscape, terrain, fallingTrees }); // BODY hook (see body.js)
const firstHour = installFirstHour({ $, terrain, worldObjects, PREFABS, survival, body, cant, dig }); // FIRST HOUR hook (see firsthour.js): wraps body.update and E, no frame line needed
installCreatureHunt({ livingWorld, props, survival, body, dig, worldObjects, fire, terrain, $ }); // CREATURES hook (see creaturehunt.js): wraps livingWorld.update, body.update and E, no frame line needed
installWeapons({ scene, camera, livingWorld, props, survival, body, dig, fire, $, buildMode: () => buildMode, digMode: () => digMode }); // WEAPONS hook (see weapons.js): key 1 and the mouse, wraps livingWorld.update and the minds, no frame line needed
installCombat({ scene, camera, livingWorld, terrain, worldObjects, cant, soundscape, perf, PS }); // COMBAT hook (see combat.js): wraps livingWorld.update and the weapons' hooks, no frame line needed
installDungeons({ $, terrain, scene, livingWorld, survival, body, cant, dig, firstHour, worldObjects, props, soundscape, gloamFx }); // DUNGEONS hook (see dungeons.js): wraps body.update, E (before talking), the Cant (seals) and the kill hooks; window.__dungeons; no frame line, no key
installFactions({ livingWorld, cant, survival, body, dig, fire, firstHour, terrain, $, boost: (dir, spd) => cantCtx().applyBoost(dir, spd) }); // FACTIONS hook (see factions.js): standing, witnesses, the cult, talking (E, last); wraps livingWorld.update, cant.castActive and E, no frame line needed
installItems({ scene, camera, livingWorld, survival, body, dig, worldObjects, PREFABS, gloamFx, firstHour, terrain, $ }); // RPG ITEMS hook (see items.js): the gear in the pack drawer (I), loot on the dead and the ground (E first), stats; wraps body.update, E and the crafter, no frame line needed
installModular({ scene, $, worldObjects, PREFABS, survival, body, props, terrain, dig, pos, F }); // MODULAR BUILDING hook (see modularbuild.js): wraps worldObjects (snap, ghost, place, remove, update), props.update and body.update, no frame line needed
installProgression({ livingWorld, survival, body, dig, worldObjects, PREFABS, cant, fallingTrees, terrain, $ }); // RPG PROGRESSION hook (see progression.js): the Character section in the pack drawer (I), experience, skills, feats; wraps body.update, E, the crafter, the pack and the builder, no frame line needed
installCallings({ survival, body, dig, terrain }); // CALLINGS hook (see callingsui.js): the calling picker at a Survival start, its weapon in the main hand; wraps body.update and body.run.applyKit, no frame line needed
let cantOpen = false, cantToastTimer = 0;
cant.onToast = (msg) => {
  if ($('cantToast')) { $('cantToast').textContent = msg; $('cantToast').classList.add('open'); }
  cantToastTimer = 4.5;
};
// CAST FEEL hook (see cantcast.js): X readies the Verse with an aim preview, X or left click speaks it, right click lets it go; own looks and sounds per kind. Wraps cant.update: no frame line.
const castFeel = installCastFeel({ scene, camera, renderer, cant, terrain, worldObjects, props, fallingTrees, fire, soundscape, getCtx: () => cantCtx(), isBlocked: () => buildMode || cantOpen });
function cantCtx() {
  const rNow = pos.length();
  terrain.groundWater(U.x, U.y, U.z, GW);
  const sep = Math.acos(THREE.MathUtils.clamp(sunDir.x, -1, 1));
  const ecl = 1 - THREE.MathUtils.smoothstep(sep, GIANT_R - 0.01, GIANT_R + 0.015);
  return {
    pos, F, U, E, N, gH: GW[0], wl: GW[1], eclRed: ecl * Math.max(0, U.x),
    shelter: Math.max(caveShade, indoorShade), worldObjects, fire, dig,
    applyBoost: (dir, spd) => {
      pos.addScaledVector(dir, spd * 0.25);
      vUp += dir.dot(U) * spd * 0.85;
    },
  };
}
function renderCantComposer() {
  if (!$('cantList')) return;
  const listEl = $('cantList');
  listEl.innerHTML = '';
  cant.grimoire.forEach((v, i) => {
    const b = document.createElement('button');
    b.textContent = v.name || `Verse ${i + 1}`;
    if (i === cant.activeIdx) b.className = 'active';
    b.onclick = () => { cant.activeIdx = i; cant.save(); renderCantComposer(); };
    listEl.appendChild(b);
  });
  if ($('cantModeBtn')) $('cantModeBtn').textContent = cant.sandboxAllWords ? 'Words: All 40 (Sandbox)' : `Words: ${cant.knownWords.size}/40 (Discovery)`;

  const v = cant.getActiveVerse();
  if ($('cantName')) $('cantName').value = v.name || '';
  const fillSel = (el, role, cur, allowNone = false) => {
    if (!el) return;
    el.innerHTML = '';
    if (allowNone) {
      const o = document.createElement('option'); o.value = ''; o.textContent = '— No 2nd Clause —'; el.appendChild(o);
    }
    for (const w of Object.values(LEXICON)) {
      if (w.role !== role) continue;
      if (!cant.hasWord(w.word) && w.word !== cur) continue;
      const o = document.createElement('option');
      o.value = w.word;
      o.textContent = role === 'noun' ? `${w.word} (${w.voice})` : w.word;
      if (w.word === cur) o.selected = true;
      el.appendChild(o);
    }
  };
  if ($('cantFocus')) {
    $('cantFocus').innerHTML = '';
    for (const f of Object.values(FOCUSES)) {
      const o = document.createElement('option'); o.value = f.id; o.textContent = `Focus: ${f.name}`;
      if (f.id === (v.focus || 'none')) o.selected = true;
      $('cantFocus').appendChild(o);
    }
  }
  const c1 = v.clauses[0] || (v.clauses[0] = { verb: 'WAKE', noun: 'LIGHT', vector: 'SELF', marks: [] });
  const c2 = v.clauses[1] || null;
  fillSel($('c1Verb'), 'verb', c1.verb);
  fillSel($('c1Noun'), 'noun', c1.noun);
  fillSel($('c1Vec'), 'vector', c1.vector || 'TOUCH');
  fillSel($('c2Link'), 'link', c2 ? c2.link : '', true);
  fillSel($('c2Verb'), 'verb', c2 ? c2.verb : 'PUSH');
  fillSel($('c2Noun'), 'noun', c2 ? c2.noun : 'FORCE');
  fillSel($('c2Vec'), 'vector', c2 ? c2.vector : 'TOUCH');
  for (const id of ['c2Verb', 'c2Noun', 'c2Vec']) if ($(id)) $(id).disabled = !c2;

  const renderMarks = (el, clause) => {
    if (!el) return;
    el.innerHTML = '';
    if (!clause) return;
    for (const w of Object.values(LEXICON)) {
      if (w.role !== 'mark' || (!cant.hasWord(w.word) && !(clause.marks || []).includes(w.word))) continue;
      const b = document.createElement('button');
      b.textContent = w.word;
      const on = (clause.marks || []).includes(w.word);
      if (on) b.className = 'active';
      b.onclick = () => {
        clause.marks = clause.marks || [];
        if (on) clause.marks = clause.marks.filter((m) => m !== w.word);
        else clause.marks.push(w.word);
        cant.save(); renderCantComposer();
      };
      el.appendChild(b);
    }
  };
  renderMarks($('c1Marks'), c1);
  renderMarks($('c2Marks'), c2);

  // Live Paradox & Idiom Compiler Preview
  if ($('cantPreview')) {
    const comp = compileVerse(v, cant.buildEnv(cantCtx()));
    if (!comp.valid) {
      $('cantPreview').innerHTML = `<span class="dim">${comp.reason}</span>`;
    } else {
      const idBadge = comp.idiom ? `<span class="badge IDIOM">TRUE IDIOM: ${comp.idiom.name}</span>` : '';
      const idDesc = comp.idiom ? `<div style="color:#fde68a;margin-top:3px;">${comp.idiom.desc}</div>` : '';
      const fDef = FOCUSES[comp.focus] || FOCUSES.none;
      $('cantPreview').innerHTML =
        `<span class="badge ${comp.vulgarity}">${comp.vulgarity}</span>${idBadge}` +
        `<strong>Gloam:</strong> ${comp.gloamCost} · <strong>Choir Audibility:</strong> +${comp.audibilityDelta} heard · ` +
        `<strong>Power:</strong> ×${comp.powerMult} · <strong>Deep Tier:</strong> ${comp.deepTier}` +
        `<div class="dim" style="margin-top:2px;">${fDef.name}: ${fDef.desc}</div>${idDesc}`;
    }
  }
}
function toggleCantModal(force) {
  cantOpen = force !== undefined ? !!force : !cantOpen;
  if ($('cantModal')) $('cantModal').classList.toggle('open', cantOpen);
  if ($('cantBtn')) $('cantBtn').classList.toggle('active', cantOpen);
  if (cantOpen) {
    renderCantComposer();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
function toggleInv(force) {
  invOpen = force !== undefined ? !!force : !invOpen;
  if (invOpen && buildMode) toggleBuild(false);
  if (invOpen && wxOpen) toggleWeatherMenu(false);
  if ($('invDrawer')) $('invDrawer').classList.toggle('open', invOpen);
  if ($('invBtn')) $('invBtn').classList.toggle('active', invOpen);
  if (invOpen) renderInventory();
}
function renderWeatherMenu() {
  const grid = $('wxPresets');
  if (!grid) return;
  grid.innerHTML = '';
  for (const [key, def] of Object.entries(WEATHER_PRESETS)) {
    const b = document.createElement('button');
    b.textContent = def.label;
    if (key === wxActivePreset) b.className = 'active';
    b.onclick = () => {
      wxActivePreset = setWeatherPreset(key);
      if (def.speedKmh !== undefined && $('wxWindSlider')) {
        $('wxWindSlider').value = String(def.speedKmh);
        if ($('wxWindVal')) $('wxWindVal').textContent = `${def.speedKmh} km/h`;
      }
      if (def.rate !== undefined && $('wxRateSlider')) {
        $('wxRateSlider').value = String(Math.round(def.rate));
        if ($('wxRateVal')) $('wxRateVal').textContent = `${Math.round(def.rate)} mm/h`;
      }
      wxSnowMode = !!(def.snowF >= 0.5);
      if ($('wxRainTypeBtn')) $('wxRainTypeBtn').classList.toggle('active', !wxSnowMode);
      if ($('wxSnowTypeBtn')) $('wxSnowTypeBtn').classList.toggle('active', wxSnowMode);
      if ($('wxModeLbl')) $('wxModeLbl').textContent = key === 'auto' ? 'Auto' : def.label;
      if ($('wxAuroraBtn')) $('wxAuroraBtn').classList.toggle('active', !!weatherState().auroraBoost);
      renderWeatherMenu();
    };
    grid.appendChild(b);
  }
}
function toggleWeatherMenu(force) {
  wxOpen = force !== undefined ? !!force : !wxOpen;
  if (wxOpen && buildMode) toggleBuild(false);
  if (wxOpen && invOpen) toggleInv(false);
  if ($('weatherDrawer')) $('weatherDrawer').classList.toggle('open', wxOpen);
  if ($('weatherBtn')) $('weatherBtn').classList.toggle('active', wxOpen);
  if (wxOpen) {
    const h = weatherState().here;
    if (wxActivePreset === 'auto' && h && $('wxWindSlider')) {
      const kmh = Math.round((h.speed || 0) * 3.6);
      $('wxWindSlider').value = String(Math.min(180, kmh));
      if ($('wxWindVal')) $('wxWindVal').textContent = `${kmh} km/h`;
      if ($('wxRateSlider')) $('wxRateSlider').value = String(Math.min(60, Math.round(h.rate || 0)));
      if ($('wxRateVal')) $('wxRateVal').textContent = `${Math.round(h.rate || 0)} mm/h`;
    }
    renderWeatherMenu();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
function toggleLantern(force) {
  lanternOn = force !== undefined ? !!force : !lanternOn;
  if ($('lanternBtn')) $('lanternBtn').classList.toggle('active', lanternOn);
  if (!lanternOn) handLantern.intensity = 0;
}
function toggleMinimap(force) {
  const next = force !== undefined ? !!force : !minimap.visible;
  minimap.setVisible(next);
  if ($('mapBtn')) $('mapBtn').classList.toggle('active', next);
}
function toggleWorldMap(force) {
  const ctx = { terrain, pos, headingYaw: headingYaw(), worldObjects };
  const open = force !== undefined ? (worldMap.setOpen(force, ctx), worldMap.open) : worldMap.toggle(ctx);
  if (open && document.pointerLockElement) document.exitPointerLock();
}
renderInventory();
function toggleDig(force) {
  digMode = force !== undefined ? !!force : !digMode;
  if (digMode && buildMode) toggleBuild(false);
  digHeld = 0;
  dig.setActive(digMode); // DIG hook
  if ($('digbar')) $('digbar').classList.toggle('open', digMode);
  if ($('crosshair')) $('crosshair').classList.toggle('open', buildMode || digMode);
  if ($('digBtn')) $('digBtn').classList.toggle('active', digMode);
}
// DIG hook (see digging2.js): the dig mode's frame
function stepDig(dt) { dig.step(dt, { pos, F, H, keys, held: digHeld }); }

function renderBuilderPalette() {
  const catsEl = $('buildCats'), palEl = $('buildPalette');
  if (!catsEl || !palEl) return;
  const cats = ['Buildings', 'Modular', 'Props', 'Living'];
  catsEl.innerHTML = '';
  for (const c of cats) {
    const b = document.createElement('button');
    b.textContent = c;
    if (c === buildCat) b.className = 'active';
    b.onclick = () => { buildCat = c; renderBuilderPalette(); };
    catsEl.appendChild(b);
  }
  palEl.innerHTML = '';
  if (buildCat === 'Living') {
    const groups = [
      ['Humans', [
        ['living:pilgrim', 'Hooded Wayfarer'],
        ['living:warden', 'Watched Warden'],
        ['living:traveller', 'Pathfinder'],
        ['living:villager', 'Homesteader'],
        ['living:scribe', 'Cant Scribe'],
        ['living:scout', 'Frontier Scout'],
      ]],
      ['Fantasy Races', [
        ['living:elf', 'Pale Elf'],
        ['living:dwarf', 'Ironhold Dwarf'],
        ['living:orc', 'Ironjaw Orc'],
        ['living:goblin', 'Crag Goblin'],
      ]],
      ['Monsters', [
        ['living:troll', 'Crag Troll'],
        ['living:wight', 'Barrow Wight'],
        ['living:giant_spider', 'Crypt Arachnid'],
      ]],
      ['Gas-Giant Horrors', [
        ['living:star_spawn', 'Star-Spawn of Ithrax'],
        ['living:mi_go', 'Ring-Drifter Mi-Go'],
        ['living:shoggoth', 'Abyssal Shoggoth'],
        ['living:choir_stalker', 'Choir Stalker'],
      ]],
      ['Wildlife', [
        ['living:stag', 'Woodland Stag'],
        ['living:wolf', 'Timber Wolf'],
        ['living:raven', 'Raven (Sky)'],
        ['living:trout', 'River Trout'],
      ]],
    ];
    for (const [heading, list] of groups) {
      const h = document.createElement('div');
      h.style.cssText = 'grid-column:1/-1;font-size:10px;opacity:0.68;letter-spacing:0.06em;text-transform:uppercase;margin-top:4px';
      h.textContent = heading;
      palEl.appendChild(h);
      for (const [id, label] of list) {
        const b = document.createElement('button');
        b.textContent = label;
        if (id === buildPrefab) b.className = 'active';
        b.onclick = () => { buildPrefab = id; worldObjects.setGhost(null, null, 0); renderBuilderPalette(); };
        palEl.appendChild(b);
      }
    }
    return;
  }
  for (const def of Object.values(PREFABS)) {
    if ((def.category || 'Props') !== buildCat) continue;
    const b = document.createElement('button');
    b.textContent = def.name;
    if (def.id === buildPrefab) b.className = 'active';
    b.onclick = () => { buildPrefab = def.id; renderBuilderPalette(); };
    palEl.appendChild(b);
  }
}
function updateBuildCount() {
  const el = $('buildCount');
  if (el) el.textContent = `${worldObjects.items.length} placed`;
}
worldObjects.onChange = updateBuildCount;
worldObjects.onRegistry = () => { if (buildMode) renderBuilderPalette(); };
function toggleBuild(force) {
  buildMode = force !== undefined ? !!force : !buildMode;
  if (buildMode && digMode) toggleDig(false);
  if (buildMode && invOpen) toggleInv(false);
  if (buildMode && wxOpen) toggleWeatherMenu(false);
  if ($('builder')) $('builder').classList.toggle('open', buildMode);
  if ($('crosshair')) $('crosshair').classList.toggle('open', buildMode || digMode);
  if ($('buildBtn')) $('buildBtn').classList.toggle('active', buildMode);
  if (!buildMode) worldObjects.setGhost(null, null, 0);
  else renderBuilderPalette();
}
function aimBuildTarget() {
  buildRay.set(new THREE.Vector3(0, 0, 0), F);
  buildRay.near = 1.2; buildRay.far = 42;
  const objs = worldObjects.items.map((it) => it.mesh);
  const objHits = objs.length ? buildRay.intersectObjects(objs, true) : [];
  const nearGround = [];
  for (const n of terrain.shown) {
    if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
    const g = n.group.position, s = n.size;
    if (g.x > 46 || g.x + s < -46 || g.y > 46 || g.y + s < -46 || g.z > 46 || g.z + s < -46) continue;
    for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) nearGround.push(c);
  }
  const gHits = nearGround.length ? buildRay.intersectObjects(nearGround, false) : [];
  let hit = null, hitObjId = null;
  if (objHits.length && (!gHits.length || objHits[0].distance <= gHits[0].distance)) {
    hit = objHits[0];
    hitObjId = hit.object.userData.worldObjectId || null;
  } else if (gHits.length) {
    hit = gHits[0];
  }
  if (hit) {
    buildAim.copy(pos).add(hit.point);
    return { pos: buildAim, hitObjId };
  }
  const probe = pos.clone().addScaledVector(F, 12);
  const pu = probe.clone().normalize();
  const gh = Math.max(0, terrain.groundHeight(pu.x, pu.y, pu.z));
  buildAim.copy(pu).multiplyScalar(R + gh);
  return { pos: buildAim, hitObjId: null };
}
function placeAimedBuild() {
  if (!buildMode) return;
  if (buildPrefab && buildPrefab.startsWith('living:')) {
    const id = buildPrefab.slice(7);
    const t = aimBuildTarget();
    const p = t.pos.clone();
    if (id === 'raven') p.addScaledVector(p.clone().normalize(), 12);
    livingWorld.spawn(id, p, H.clone().negate(), { persistent: true });
    if ($('buildStatus')) $('buildStatus').textContent = `Summoned living ${id.replace('_', ' ')}!`;
    return;
  }
  if (!worldObjects.ghostPose) return;
  const gp = worldObjects.ghostPose;
  const inst = worldObjects.place(gp.prefab, gp.pos, gp.yaw);
  // Optional ground-pad flattening: carve a gentle flat terrace around buildings/foundations!
  if (buildPad && inst && inst.def.clearRadius >= 2.2) {
    const rad = Math.min(6.0, inst.def.clearRadius * 0.9);
    const up = gp.pos.clone().normalize();
    modifyTerrainWithPhysics(gp.pos.clone().addScaledVector(up, rad * 0.55), { x: rad, y: rad * 0.55, z: rad }, 'subtract', 0, 'box');
    modifyTerrainWithPhysics(gp.pos.clone().addScaledVector(up, -0.85), { x: rad * 0.95, y: 0.85, z: rad * 0.95 }, 'add', 1, 'box');
  }
}
function deleteAimedBuild() {
  if (!buildMode) return;
  const t = aimBuildTarget();
  if (t.hitObjId) worldObjects.remove(t.hitObjId);
}
if ($('buildBtn')) $('buildBtn').onclick = () => toggleBuild();
if ($('digBtn')) $('digBtn').onclick = () => toggleDig();
if ($('lanternBtn')) $('lanternBtn').onclick = () => toggleLantern();
if ($('invBtn')) $('invBtn').onclick = () => toggleInv();
if ($('mapBtn')) $('mapBtn').onclick = () => toggleMinimap();
if ($('muteBtn')) $('muteBtn').onclick = () => soundscape.toggleMute();
if ($('cantBtn')) $('cantBtn').onclick = () => toggleCantModal();
if ($('cantCloseBtn')) $('cantCloseBtn').onclick = () => toggleCantModal(false);
if ($('cantCastBtn')) $('cantCastBtn').onclick = () => { toggleCantModal(false); castFeel.ready(); }; // CAST FEEL hook: readies the Verse to aim
if ($('cantModal')) $('cantModal').addEventListener('click', (e) => { if (e.target === $('cantModal')) toggleCantModal(false); });
if ($('cantModeBtn')) $('cantModeBtn').onclick = () => { cant.sandboxAllWords = !cant.sandboxAllWords; cant.save(); renderCantComposer(); };
if ($('cantNewBtn')) $('cantNewBtn').onclick = () => {
  cant.grimoire.push({ name: `Verse #${cant.grimoire.length + 1}`, focus: 'none', clauses: [{ verb: 'WAKE', noun: 'LIGHT', vector: 'SELF', marks: [] }] });
  cant.activeIdx = cant.grimoire.length - 1; cant.save(); renderCantComposer();
};
if ($('cantDelBtn')) $('cantDelBtn').onclick = () => {
  if (cant.grimoire.length <= 1) return;
  cant.grimoire.splice(cant.activeIdx, 1);
  cant.activeIdx = Math.max(0, cant.activeIdx - 1); cant.save(); renderCantComposer();
};
if ($('cantName')) $('cantName').oninput = (e) => { cant.getActiveVerse().name = e.target.value; cant.save(); };
if ($('cantFocus')) $('cantFocus').onchange = (e) => { cant.getActiveVerse().focus = e.target.value; cant.save(); renderCantComposer(); };
const wireClause = (idx, field, elId) => {
  if (!$(elId)) return;
  $(elId).onchange = (e) => {
    const v = cant.getActiveVerse();
    if (idx === 1 && field === 'link') {
      if (!e.target.value) v.clauses.length = 1;
      else v.clauses[1] = v.clauses[1] ? { ...v.clauses[1], link: e.target.value } : { link: e.target.value, verb: 'PUSH', noun: 'FORCE', vector: 'TOUCH', marks: [] };
    } else if (v.clauses[idx]) {
      v.clauses[idx][field] = e.target.value;
    }
    cant.save(); renderCantComposer();
  };
};
wireClause(0, 'verb', 'c1Verb'); wireClause(0, 'noun', 'c1Noun'); wireClause(0, 'vector', 'c1Vec');
wireClause(1, 'link', 'c2Link'); wireClause(1, 'verb', 'c2Verb'); wireClause(1, 'noun', 'c2Noun'); wireClause(1, 'vector', 'c2Vec');
if ($('weatherBtn')) $('weatherBtn').onclick = () => toggleWeatherMenu();
if ($('wxCloseBtn')) $('wxCloseBtn').onclick = () => toggleWeatherMenu(false);
if ($('wxWindSlider')) $('wxWindSlider').oninput = (e) => {
  const kmh = +e.target.value;
  if ($('wxWindVal')) $('wxWindVal').textContent = `${kmh} km/h`;
  wxActivePreset = 'custom';
  setWeatherCustom({ speedKmh: kmh, gust: kmh > 60 ? 1.52 : 1.35 });
  if ($('wxModeLbl')) $('wxModeLbl').textContent = 'Custom';
  renderWeatherMenu();
};
if ($('wxRateSlider')) $('wxRateSlider').oninput = (e) => {
  const r = +e.target.value;
  if ($('wxRateVal')) $('wxRateVal').textContent = `${r} mm/h`;
  wxActivePreset = 'custom';
  setWeatherCustom({ rate: r, snowF: wxSnowMode ? 1 : 0, overcast: r > 0 ? Math.min(1, 0.55 + r / 40) : 0.25, tempC: wxSnowMode ? -5 : 15 });
  if ($('wxModeLbl')) $('wxModeLbl').textContent = 'Custom';
  renderWeatherMenu();
};
if ($('wxRainTypeBtn')) $('wxRainTypeBtn').onclick = () => {
  wxSnowMode = false;
  $('wxRainTypeBtn').classList.add('active');
  if ($('wxSnowTypeBtn')) $('wxSnowTypeBtn').classList.remove('active');
  wxActivePreset = 'custom';
  setWeatherCustom({ snowF: 0, tempC: 15 });
  if ($('wxModeLbl')) $('wxModeLbl').textContent = 'Custom';
};
if ($('wxSnowTypeBtn')) $('wxSnowTypeBtn').onclick = () => {
  wxSnowMode = true;
  $('wxSnowTypeBtn').classList.add('active');
  if ($('wxRainTypeBtn')) $('wxRainTypeBtn').classList.remove('active');
  wxActivePreset = 'custom';
  setWeatherCustom({ snowF: 1, tempC: -6 });
  if ($('wxModeLbl')) $('wxModeLbl').textContent = 'Custom';
};
if ($('wxQuakeBtn')) $('wxQuakeBtn').onclick = () => {
  triggerQuake(6.5);
  soundscape.playQuake(6.5);
};
if ($('wxEclipseBtn')) $('wxEclipseBtn').onclick = () => {
  const h = jumpToBloodEclipse();
  if (h !== null) hour = h;
};
if ($('wxAuroraBtn')) $('wxAuroraBtn').onclick = () => {
  const on = !weatherState().auroraBoost;
  setAuroraBoost(on);
  $('wxAuroraBtn').classList.toggle('active', on);
};
if ($('wxFireBtn')) $('wxFireBtn').onclick = () => {
  fire.igniteAimed(pos, F);
};
if ($('wxDayNightBtn')) $('wxDayNightBtn').onclick = () => {
  const curLon = Math.atan2(U.z, U.x) / deg;
  const noonH = (((180 - curLon) / 360) * DAY_HOURS + DAY_HOURS) % DAY_HOURS;
  const sdNow = U.dot(sunDir);
  hour = sdNow > 0 ? (noonH + DAY_HOURS * 0.5) % DAY_HOURS : (noonH + 2.5) % DAY_HOURS;
};
if ($('mmIn')) $('mmIn').onclick = () => minimap.cycleZoom(-1);
if ($('mmOut')) $('mmOut').onclick = () => minimap.cycleZoom(1);
if ($('minimap')) $('minimap').onclick = () => toggleWorldMap(true);
if ($('wmClose')) $('wmClose').onclick = () => toggleWorldMap(false);
if ($('wmPinHere')) $('wmPinHere').onclick = () => {
  const pLat = Math.asin(Math.max(-1, Math.min(1, U.y))) / deg;
  const pLon = Math.atan2(U.z, U.x) / deg;
  worldMap.addPin(pLat, pLon);
  worldMap.draw({ terrain, pos, headingYaw: headingYaw(), worldObjects });
};
if ($('worldMapModal')) $('worldMapModal').addEventListener('click', (e) => {
  if (e.target === $('worldMapModal')) toggleWorldMap(false);
});
if ($('closeBuildBtn')) $('closeBuildBtn').onclick = () => toggleBuild(false);
if ($('snapBtn')) $('snapBtn').onclick = () => {
  buildSnap = !buildSnap;
  $('snapBtn').classList.toggle('active', buildSnap);
  $('snapBtn').textContent = `Snap: ${buildSnap ? 'ON' : 'OFF'} (R)`;
};
if ($('padBtn')) $('padBtn').onclick = () => {
  buildPad = !buildPad;
  $('padBtn').classList.toggle('active', buildPad);
  $('padBtn').textContent = `Pad: ${buildPad ? 'ON' : 'OFF'}`;
};
if ($('saveBpBtn')) $('saveBpBtn').onclick = () => {
  const bp = worldObjects.saveGroupAsBlueprint(null, pos, headingYaw(), 28);
  if (bp) {
    buildCat = 'Buildings';
    buildPrefab = bp.id;
    renderBuilderPalette();
    if ($('buildStatus')) $('buildStatus').textContent = `Saved "${bp.name}" (${bp.parts.length} pieces) — ready to stamp anywhere!`;
  } else if ($('buildStatus')) $('buildStatus').textContent = 'Place pieces within 28 m first to save a group blueprint.';
};
if ($('undoBtn')) $('undoBtn').onclick = () => worldObjects.undo();
if ($('clearBuildBtn')) $('clearBuildBtn').onclick = () => worldObjects.clearAll();
if ($('exportBtn')) $('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(worldObjects.exportScene(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `world-scene-${terrain.seed || 'moon'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
if ($('importBtn') && $('importFile')) {
  $('importBtn').onclick = () => $('importFile').click();
  $('importFile').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try { worldObjects.importScene(await f.text(), true); } catch (err) { console.warn('Import scene failed:', err); }
    e.target.value = '';
  };
}

// ---------- input ----------
const keys = {};
addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (e.code === 'Tab') { e.preventDefault(); toggleWorldMap(); return; }
  if (e.code === 'Escape' && worldMap.open) { toggleWorldMap(false); return; }
  if (e.code === 'Escape' && cantOpen) { toggleCantModal(false); return; }
  if (e.code === 'KeyC' && walking) { toggleCantModal(); return; }
  if (e.code === 'KeyX' && !buildMode && !cantOpen) { castFeel.pressX(e); return; } // CAST FEEL hook: ready / release (see cantcast.js)
  if (e.code === 'KeyG') toggleWalk();
  if (e.code === 'KeyK') fire.igniteAimed(pos, F);   // FIRE hook (see fire.js)
  if (e.code === 'KeyB') toggleBuild();
  if (e.code === 'KeyV') toggleDig();
  if (e.code === 'KeyL') toggleLantern();
  if (e.code === 'KeyI') toggleInv();
  if (e.code === 'KeyM') toggleMinimap();
  if (e.code === 'KeyO') toggleWeatherMenu();
  if (e.code === 'KeyU') soundscape.toggleMute();
  if (e.code === 'KeyH') toggleHudVisibility();
  if (e.code === 'F3') { e.preventDefault(); toggleHudDetails(); }
  if (e.code === 'Digit1') selectTool(0);
  if (e.code === 'Digit2') selectTool(1);
  if (e.code === 'Digit3') selectTool(2);
  if (e.code === 'Digit4') selectTool(3);
  if (e.code === 'Digit5') selectTool(4); // DIG hook: Earth Rite (placeholder spell)
  if (buildMode) {
    if (e.code === 'KeyQ') buildYaw -= (e.shiftKey ? Math.PI / 4 : Math.PI / 12);
    if (e.code === 'KeyE') buildYaw += (e.shiftKey ? Math.PI / 4 : Math.PI / 12);
    if (e.code === 'KeyR' && $('snapBtn')) $('snapBtn').click();
    if (e.code === 'KeyF') placeAimedBuild();
    if (e.code === 'KeyX') deleteAimedBuild();
    if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); worldObjects.undo(); }
  } else if (e.code === 'KeyE') {
    const d = worldObjects.findNearestDoor(pos, 4.2);
    if (d) soundscape.playDoor(worldObjects.toggleDoor(d));
    else survival.pickup(pos, F); // SURVIVAL hook (harvest.js): pick up the stone you look at
  }
  if (e.code === 'Space' && walking && onGround) { vUp = JUMP_MS; onGround = false; }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement === renderer.domElement && buildMode) {
    if (e.button === 0) placeAimedBuild();
    else if (e.button === 2) deleteAimedBuild();
    return;
  }
  if (document.pointerLockElement === renderer.domElement && digMode) {
    if (e.button === 0) digHeld = 1;
    else if (e.button === 2) digHeld = 2;
    return;
  }
  if (e.button === 0) renderer.domElement.requestPointerLock();
});
addEventListener('mouseup', () => { digHeld = 0; });
renderer.domElement.addEventListener('contextmenu', (e) => { if (buildMode || digMode) e.preventDefault(); });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yawIn += e.movementX * 0.0022 * feLook.x; // FRONT END hook: mouse sensitivity and invert Y (settings)
  pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * 0.0022 * feLook.y));
});
addEventListener('wheel', (e) => {
  if (buildMode && document.pointerLockElement === renderer.domElement) {
    buildYaw += (e.deltaY > 0 ? 1 : -1) * (Math.PI / 12);
    return;
  }
  speedMul = Math.max(0.05, Math.min(20, speedMul * (e.deltaY > 0 ? 0.8 : 1.25)));
});

function toggleWalk() {
  walking = !walking;
  if (walking) {
    const g = terrain.groundHeight(U.x, U.y, U.z);
    const alt = pos.length() - R - Math.max(g, 0);
    if (alt > 15) { // place smoothly onto the ground below
      pos.copy(U).multiplyScalar(R + Math.max(g, 0) + 1.7);
      pitch = -0.08;
    }
    vUp = 0;
  }
  $('walk').textContent = walking ? 'Fly (G)' : 'Walk (G)';
}
$('walk').onclick = toggleWalk;
$('walk').textContent = walking ? 'Fly (G)' : 'Walk (G)';
$('go').onclick = () => {
  const s = $('seed').value.trim() || 'Talveno';
  terrain.setSeed(s);
  location.hash = `seed=${encodeURIComponent(s)}`;
};
$('land').onclick = () => {
  // pick a sunlit land spot with real topography (avoiding pitch-black night)
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 400; i++) {
    const z = Math.random() * 1.4 - 0.7, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    const dx = r * Math.cos(a), dy = z, dz = r * Math.sin(a);
    if (pass === 0 && dx * sunDir.x + dy * sunDir.y + dz * sunDir.z < 0.3) continue;
    const h = terrain.groundHeight(dx, dy, dz);
    if (h > 40 && h < 2200) {
      pos.set(dx, dy, dz).multiplyScalar(R + h + (walking ? 1.7 : 150));
      headingSet = false;
      pitch = walking ? -0.08 : -0.2;
      vUp = 0;
      return;
    }
  }
};
for (const [id, sc] of [['tPause', 0], ['tNormal', 1], ['tMin', 60], ['tFast', 3600]]) { const b = $(id); if (b) b.onclick = () => { timeScale = sc; }; }

// ---------- each frame ----------
let last = performance.now(), frameNo = 0;
const GW = [0, 0];
const LAZY = params.get('lazy') === '1';
const sky = new THREE.Color(), space = new THREE.Color(0, 0, 0), sea = new THREE.Color(0.02, 0.12, 0.2);
// sky colours (linear): pale blue haze at the horizon, deeper blue overhead
const hazeDay = new THREE.Color(0.50, 0.62, 0.80), zenithDay = new THREE.Color(0.11, 0.26, 0.62);
const duskTint = new THREE.Color(1.5, 0.8, 0.5), nightFloor = new THREE.Color(0.003, 0.004, 0.008), sunLow = new THREE.Color(1, 0.62, 0.35);
const horizon = new THREE.Color(), zenith = new THREE.Color(), tmpC = new THREE.Color();
// the giant: 58,232 km across at 355,000 km, so its disc is 9.4 degrees in radius
const GIANT_R = Math.asin(58232 / 355000);
const giantCol = new THREE.Color(0.78, 0.80, 0.92), bloodRed = new THREE.Color(1.0, 0.2, 0.08);
const hemiSky = new THREE.Color(0x8fb8f0), giantSkyCol = new THREE.Color(0.016, 0.018, 0.024), eclSky = new THREE.Color(0.06, 0.008, 0.004);
// Light levels for the eye (sun 3.0 = about 100,000 lux): a full giant gives about
// 1,350 lux, so 0.04. The eye adapts up to 14 times where the giant is in the sky,
// only 3 times on the Far Side, whose nights stay pitch black.
const GIANT_FULL = 3.0 * 1350 / 100000, DAY_LIGHT = 2.5;
let exposure = 0, caveShade = 0, indoorShade = 0;
const HAZE = 2.6e-5;   // haze per metre of sea-level air: far hills turn blue-grey from about 20 km
const fwdH = new THREE.Vector3(), shCtr = new THREE.Vector3(), shX = new THREE.Vector3(), shY = new THREE.Vector3(), Y_AXIS = new THREE.Vector3(0, 1, 0), tmpV_foot = new THREE.Vector3();
// Walkable mesh raycaster: lets the player walk under overhangs, through arches,
// inside caves and into dug holes (falls back to analytic height when no mesh is loaded).
const walkRay = new WalkRay(); // PERF hook (walkcast.js): bucketed ground raycasts, same answers as THREE.Raycaster
const walkOrig = new THREE.Vector3(), walkDir = new THREE.Vector3(), walkNear = [];
const prevWalkPos = new THREE.Vector3(), stepHoriz = new THREE.Vector3(), wallNrm = new THREE.Vector3();
const MAX_STEP_UP = 0.72;      // max vertical ledge step-up without jumping (m)
const MIN_WALK_UP_DOT = 0.56;  // cos(~56 deg): steeper rock walls cannot be spider-climbed!

function gatherWalkMeshes() {
  walkNear.length = 0;
  for (const n of terrain.shown) {
    if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
    const g = n.group.position, s = n.size;
    if (g.x > 4 || g.x + s < -4 || g.y > 4 || g.y + s < -4 || g.z > 4 || g.z + s < -4) continue;
    for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) walkNear.push(c);
  }
}

// Horizontal cliff-face raycast at waist & chest height: stops player clipping into vertical walls and slides along them.
function slideAgainstCliffWalls(stepVec, u) {
  const len = stepVec.length();
  if (len < 1e-5 || !walkNear.length) return;
  walkDir.copy(stepVec).multiplyScalar(1 / len);
  const reach = 0.48 + len;
  for (const eyeOff of [-0.85, -0.25]) {
    walkOrig.copy(u).multiplyScalar(eyeOff);
    walkRay.set(walkOrig, walkDir);
    walkRay.near = 0.02; walkRay.far = reach;
    const hits = walkRay.intersectObjects(walkNear, false);
    if (hits.length && hits[0].face) {
      wallNrm.copy(hits[0].face.normal);
      const upDot = wallNrm.dot(u);
      if (upDot < MIN_WALK_UP_DOT) {
        // Project wall normal onto local tangent plane and cancel the into-wall motion
        wallNrm.addScaledVector(u, -upDot);
        if (wallNrm.lengthSq() > 1e-6) {
          wallNrm.normalize();
          const into = stepVec.dot(wallNrm);
          if (into < 0) stepVec.addScaledVector(wallNrm, -into);
        } else {
          stepVec.set(0, 0, 0);
        }
      }
    }
  }
}

function meshFloorAndCeil(r, u, offset = null) {
  gatherWalkMeshes();
  if (!walkNear.length) return null;
  // Cast down from slightly above head (+0.8 m) to find the real floor under feet
  walkOrig.copy(u).multiplyScalar(0.8);
  if (offset) walkOrig.add(offset);
  walkDir.copy(u).negate();
  walkRay.set(walkOrig, walkDir);
  walkRay.near = 0.01; walkRay.far = 30;
  const down = walkRay.intersectObjects(walkNear, false);
  let floorR = null, floorNrm = null;
  if (down.length) {
    floorR = r + 0.8 - down[0].distance + 1.7;
    if (down[0].face) floorNrm = down[0].face.normal.clone();
  }
  // Cast up from eye to detect a cave ceiling right overhead (up to 24 m for tall karst halls)
  walkOrig.set(0, 0, 0);
  if (offset) walkOrig.add(offset);
  walkRay.set(walkOrig, u);
  walkRay.near = 0.05; walkRay.far = 24;
  const up = walkRay.intersectObjects(walkNear, false);
  const ceilR = up.length ? r + up[0].distance - 0.35 : Infinity;
  return { floorR, ceilR, floorNrm };
}

// What nature can throw at this place, from the world map.
function hazards(u) {
  const m = terrain.map;
  if (!m) return '';
  const at = (f) => sampleMap(m, m[f], u.x, u.y, u.z);
  const word = (v) => (v > 0.7 ? 'high' : v > 0.4 ? 'moderate' : 'low');
  const out = [];
  if (at('quake') > 0.25) out.push(`earthquakes: ${word(at('quake'))}`);
  if (at('volc') > 0.3) out.push('volcanic region');
  if (at('cyclone') > 0.3) out.push(`typhoons: ${word(at('cyclone'))}`);
  if (at('monsoon') > 0.35) out.push('monsoon climate');
  if (at('tsunami') > 0.3) out.push('tsunami coast');
  return out.length ? `<span class="dim">${out.join(' · ')}</span><br>` : '';
}

let hudHidden = false, hudDetails = false, fpsSmooth = 60, frameMsSmooth = 16.6;
function toggleHudVisibility(force) {
  hudHidden = force === undefined ? !hudHidden : !!force;
  if ($('panel')) $('panel').classList.toggle('hudHidden', hudHidden);
  if ($('hudShowBtn')) $('hudShowBtn').classList.toggle('open', hudHidden);
}
function toggleHudDetails(force) {
  hudDetails = force === undefined ? !hudDetails : !!force;
  if ($('panel')) $('panel').classList.toggle('expanded', hudDetails);
  if ($('detailsBtn')) $('detailsBtn').classList.toggle('active', hudDetails);
}
if ($('hudHideBtn')) $('hudHideBtn').onclick = () => toggleHudVisibility(true);
if ($('hudShowBtn')) $('hudShowBtn').onclick = () => toggleHudVisibility(false);
if ($('detailsBtn')) $('detailsBtn').onclick = () => toggleHudDetails();

// FRONT END hook (see ui/frontend.js): the title screen over Ithrax, New game / Continue / Settings / Credits, the
// intro, the pause menu on Escape (the old buttons live there now), settings, and the HUD (compass, Heard bar, held, messages)
const feLook = { x: 1, y: 1 };
const fe = installFrontEnd({ $, renderer, camera, sun, shadowCache, lightPool, soundscape, terrain, pos, keys, look: feLook, U, N, E, H,
  dig, cant, castFeel, worldMap, survival, body, params, toggleInv, toggleBuild, toggleWeather: toggleWeatherMenu,
  setWalking: (w) => { walking = !!w; vUp = 0; $('walk').textContent = walking ? 'Fly (G)' : 'Walk (G)'; },
  setView: (b, p) => { yaw = b; pitch = p; headingSet = false; } });
// end FRONT END hook
installQuests({ $, terrain, worldObjects, PREFABS, livingWorld, survival, body, cant, dig, firstHour, worldMap, renderer }); // QUESTS hook (see quests.js): wraps body.update, E talk (factions.js talkHook), the crafter, the pack drawer and the map; no frame line, no key
installAtlas({ $, terrain, scene, worldObjects, PREFABS, livingWorld, survival, body, dig, firstHour, worldMap, renderer }); // ATLAS hook (see atlas.js): wraps body.update (a 3 Hz tick), E (boards, hearths), the factions' talkHook and the map; no frame line, no key
installRoads({ $, terrain, scene, worldObjects, PREFABS, livingWorld, survival, body, cant, dig, firstHour, worldMap, pos, renderer }); // ROADS hook (see roads.js): wraps body.update, body.timeSkip, E (first), the map, the quests' panels and factions' talk; window.__roads; no frame line, no key
installActs({ terrain, scene, worldObjects, PREFABS, livingWorld, survival, body, cant, pos }); // ACTS hook (see acts.js): wraps body.update and the builder's remove/undo; window.__story; no frame line, no key

function step() {
  if (fe.frozen()) { last = performance.now(); if (fe.redraw()) { pipe.beginFrame(); pipe.render(scene, camera); } requestAnimationFrame(step); return; } // FRONT END hook: the pause menu freezes the world
  const now = performance.now();
  if (!frameGate.ready(now)) { requestAnimationFrame(step); return; } perf.begin(now); pipe.beginFrame(); // PERF hook: #fps= cap, profiler
  const rawDt = Math.max(0.001, (now - last) / 1000);
  const dt = Math.min(0.1, rawDt);
  last = now;
  frameMsSmooth += (rawDt * 1000 - frameMsSmooth) * 0.08;
  fpsSmooth += ((1 / rawDt) - fpsSmooth) * 0.08;
  frameNo++;
  fe.preFrame(dt); perf.lap(PS.hud); // FRONT END hook: the intro moves the player; the title and calling screens
  hour = (hour + dt * timeScale / 3600) % DAY_HOURS;
  hour = (hour + body.timeSkip(dt, timeScale) / 3600) % DAY_HOURS; // BODY hook: resting by a fire passes 8 h in ~20 s
  sunAt(hour);
  frame();

  const r = pos.length();
  terrain.groundWater(U.x, U.y, U.z, GW);
  const gH = GW[0], wl = GW[1];
  const alt = r - R - Math.max(gH, wl);
  let inCave = false, inRoof = false, onStruct = false, swimNow = false;
  let floorNrm = null;
  if (walking && terrain.ready) {
    const swim = gH < wl - 1.2 && r < R + wl + 0.5;
    swimNow = swim;
    const sp = (keys.ShiftLeft || keys.ShiftRight ? RUN_MS : WALK_MS) * (swim ? SWIM_MS / WALK_MS : 1) * statMul('move_speed_pct'); // RPG STATS hook (see stats.js): move_speed_pct
    const fw = H;
    prevWalkPos.copy(pos);
    stepHoriz.set(0, 0, 0);
    if (keys.KeyW || keys.ArrowUp) stepHoriz.add(fw); if (keys.KeyS || keys.ArrowDown) stepHoriz.sub(fw);
    if (keys.KeyD || keys.ArrowRight) stepHoriz.add(Rt); if (keys.KeyA || keys.ArrowLeft) stepHoriz.sub(Rt);
    if (stepHoriz.lengthSq()) stepHoriz.normalize().multiplyScalar(sp * dt);
    // Physical gale / violent storm wind shove when outdoors (fighting a 105+ km/h headwind or being buffeted by gusts!)
    const wfPrev = weatherState().windFeel;
    if (wfPrev && !swim && (wfPrev.pushE || wfPrev.pushN)) {
      stepHoriz.addScaledVector(E, wfPrev.pushE * dt).addScaledVector(N, wfPrev.pushN * dt);
    }
    if (!swim) {
      gatherWalkMeshes();
      slideAgainstCliffWalls(stepHoriz, U);
    }
    pos.add(stepHoriz);
    pos.setLength(r);
    // Probe floor at the candidate horizontal step (offset relative to current floating origin prevWalkPos!)
    const hit = !swim ? meshFloorAndCeil(r, U, stepHoriz) : null;
    if (hit && hit.floorNrm) floorNrm = hit.floorNrm;
    // Re-evaluate analytic ground height at the candidate new position (prevents stepping blindly up cliffs)
    let candGH = gH;
    if (stepHoriz.lengthSq() > 1e-8) {
      const cl = pos.length() || 1;
      candGH = terrain.groundHeight(pos.x / cl, pos.y / cl, pos.z / cl);
    }
    let baseFloor = swim ? R + wl - 0.2 : (hit && hit.floorR !== null ? hit.floorR : R + candGH + 1.7);
    const assetCol = resolveAssetCollisions(pos, U, terrain, worldObjects, baseFloor, fallingTrees);
    onStruct = assetCol.floorR > baseFloor + 0.05;
    // Block spider-climbing vertical cliffs / sheer rock walls when not on walkable stairs/structures!
    if (!swim && !onStruct && stepHoriz.lengthSq() > 1e-8) {
      const rise = baseFloor - r;
      const tooSteepMesh = hit && hit.floorNrm && hit.floorNrm.dot(U) < MIN_WALK_UP_DOT && rise > 0.04;
      const tooHighStep = rise > MAX_STEP_UP;
      if (tooHighStep || tooSteepMesh) {
        // Revert horizontal step into the cliff face and re-sample standing floor
        pos.copy(prevWalkPos);
        const h0 = meshFloorAndCeil(r, U);
        if (h0 && h0.floorNrm) floorNrm = h0.floorNrm;
        baseFloor = h0 && h0.floorR !== null ? h0.floorR : R + gH + 1.7;
      }
    }
    inCave = !!(hit && hit.ceilR < Infinity && hit.ceilR < r + 45);
    inRoof = !!(assetCol && (assetCol.sheltered || assetCol.ceilR < Infinity));
    const floor = Math.max(baseFloor, assetCol.floorR);
    const ceil = Math.min(hit ? hit.ceilR : Infinity, assetCol.ceilR);
    // Gale-Sled idiom: drops gravity to 0.2g & couples player stride to live global wind!
    const gravScale = cant.buffs.galeSled > 0 ? 0.22 : 1.0;
    if (cant.buffs.galeSled > 0 && !onGround) {
      const lw = weatherState().liveWind;
      if (lw && lw.speed > 1) pos.addScaledVector(E, lw.u * 0.45 * dt).addScaledVector(N, lw.v * 0.45 * dt);
    }
    vUp -= gravityAt(r) * gravScale * dt;
    if (swim && keys.Space) vUp = 1;
    let nr = pos.length() + vUp * dt;
    if (nr > ceil && vUp > 0) { nr = ceil; vUp = 0; }
    if (nr <= floor) { nr = floor; vUp = 0; onGround = true; } else onGround = false;
    pos.setLength(nr);
  } else if (!walking) {
    // flying: speed grows with height, from walking pace near the ground to 1000s of km/s in orbit
    const sp = Math.max(5, Math.min(3e6, alt * 0.9)) * speedMul * (keys.ShiftLeft ? 4 : 1);
    const mv = new THREE.Vector3();
    if (keys.KeyW || keys.ArrowUp) mv.add(F); if (keys.KeyS || keys.ArrowDown) mv.sub(F);
    if (keys.KeyD || keys.ArrowRight) mv.add(Rt); if (keys.KeyA || keys.ArrowLeft) mv.sub(Rt);
    if (keys.Space) mv.add(U); if (keys.KeyC || keys.ControlLeft) mv.sub(U);
    if (mv.lengthSq()) pos.addScaledVector(mv.normalize(), sp * dt);
    const minR = R + Math.max(gH, -1e9) + 1.5;
    if (pos.length() < minR) pos.setLength(minR);
  }
  frame();

  camera.position.set(0, 0, 0);
  camera.up.copy(U);
  camera.lookAt(F);
  // Borrowed Eyes idiom: briefly view the moon from a soaring Raven overhead!
  if (cant.buffs.borrowedEyes > 0 && cant.buffs.borrowedRaven) {
    const rv = cant.buffs.borrowedRaven;
    camera.position.copy(rv.pos).sub(pos).addScaledVector(U, 1.2);
    camera.lookAt(camera.position.clone().add(rv.H).addScaledVector(U, -0.35));
  }

  perf.lap(PS.move); // PERF hook
  fe.cameraFrame(dt); perf.lap(PS.hud); // FRONT END hook: the title and intro camera, the HUD
  terrain.update(pos, frameNo);
  perf.lap(PS.terrain); // PERF hook
  if (buildMode && terrain.ready && !buildPrefab.startsWith('living:')) {
    const t = aimBuildTarget();
    const sn = worldObjects.findSnap(buildPrefab, t.pos, headingYaw() + buildYaw, buildSnap);
    worldObjects.setGhost(buildPrefab, sn.pos, sn.yaw, sn.snapped);
  }
  worldObjects.update(pos, dt);
  fallingTrees.update(pos, dt);
  props.update({ pos, F, U, N, E, dt, walking }); // PROPS hook: step and draw the physical props
  // Update player handheld lantern (warm flickering glow anchored beside the camera)
  if (lanternOn) {
    const lt = performance.now() / 1000;
    const bob = walking && onGround ? Math.sin(lt * 6.5) * 0.035 : 0;
    handLantern.position.copy(Rt).multiplyScalar(0.42).addScaledVector(F, 0.55).addScaledVector(U, -0.24 + bob);
    handLantern.intensity = 12.5 * (1 + 0.12 * Math.sin(lt * 8.2) + 0.06 * Math.sin(lt * 19.3));
  }
  // Interactive hinged door prompt when standing near any cottage/castle door or gate
  if (frameNo % 4 === 0 && $('doorPrompt')) {
    const nd = !buildMode ? worldObjects.findNearestDoor(pos, 4.2) : null;
    $('doorPrompt').classList.toggle('open', !!nd);
    if (nd) $('doorPrompt').textContent = `Press E to ${nd.doorOpen ? 'close' : 'open'} ${nd.def.name || 'Door'}`;
  }
  perf.lap(PS.world); // PERF hook
  // Full-sphere compass minimap refresh (every 5 frames = 12 Hz, silky-smooth with lower canvas load)
  if (frameNo % 5 === 0 && terrain.ready) {
    minimap.update({ terrain, pos, U, N, E, headingYaw: headingYaw(), worldObjects, fallingTrees, livingWorld });
  }
  minimap.bakeStep(1.0); perf.lap(PS.minimap); // PERF hook: the minimap's terrain picture is baked ~1 ms a frame (minimap.js)
  if (fallingTrees.impactShake > 0.002) {
    const ti = performance.now() / 1000, im = fallingTrees.impactShake * 0.08;
    camera.position.set(Math.sin(ti * 47) * im, Math.cos(ti * 39) * im, Math.sin(ti * 59) * im);
  }
  // Turbulent storm-gust camera buffet outdoors in gale / violent storm winds
  const wfCam = weatherState().windFeel;
  if (wfCam && wfCam.shake > 0.001) {
    const tw = performance.now() / 1000, ws = wfCam.shake;
    camera.position.x += (Math.sin(tw * 23.1) * 0.6 + Math.sin(tw * 41.7) * 0.4) * ws;
    camera.position.y += (Math.cos(tw * 19.4) * 0.6 + Math.cos(tw * 37.3) * 0.4) * ws;
    camera.position.z += (Math.sin(tw * 29.8) * 0.5 + Math.cos(tw * 47.1) * 0.5) * ws;
  }
  stepDig(dt);
  perf.lap(PS.dig); // PERF hook
  // WEATHER hook: tilts sunDir for the season, steps the weather, places clouds and rain; its light/fog effects go on top at draw time
  const shelterNow = Math.max(caveShade, indoorShade);
  const underNow = r < R + wl && gH < wl;
  weatherFrame({ scene, camera, renderer, terrain, sun, hemi, sunDir, pos, U, N, E, hour, dt, gH, wl, frameNo, shelter: shelterNow, underwater: underNow });
  perf.lap(PS.weather); // PERF hook
  // FIRE hook (see fire.js, puddles.js): spread, flames and smoke, burnt ground; puddles
  fire.update({ pos, U, N, E, dt, timeScale });
  puddles.update({ pos, U, N, E, dt });
  perf.lap(PS.fire); // PERF hook
  // Dynamic footprints in snow, mud/wet earth, sand, soil, and wet-boot trails
  if (terrain.ready) {
    const ws = weatherState();
    const surf = ws && ws.surface ? ws.surface : { wet: 0, puddle: 0, snow: 0, rain: 0 };
    const hereW = ws && ws.here;
    const footPos = tmpV_foot.copy(pos).addScaledVector(U, -1.7);
    const mn = terrain.shape && terrain.shape.mineralAt ? terrain.shape.mineralAt(footPos.x, footPos.y, footPos.z) : 1;
    const climateSnow = terrain.shape && terrain.shape.temperature ? THREE.MathUtils.clamp((-terrain.shape.temperature(U.y, gH) + 1) / 6, 0, 1) : 0;
    footprints.update({
      camPos: pos, footPos, U, groundNormal: floorNrm || U, heading: H, dt,
      walking, onGround, swim: swimNow, inWater: gH < wl + 0.15 && r - 1.7 < R + wl + 0.25,
      mineral: mn, surfaceSnow: surf.snow, surfaceWet: surf.wet, surfacePuddle: surf.puddle,
      climateSnow, onStructure: onStruct,
      precipRate: hereW ? hereW.rate : 0, precipSnow: hereW ? hereW.snow : 0,
    });
  }
  perf.lap(PS.foot); // PERF hook

  // light and sky
  const sd = U.dot(sunDir);                                  // the sun's height in the sky (sine)
  const dayF = THREE.MathUtils.smoothstep(sd, -0.12, 0.15);
  const duskF = (1 - THREE.MathUtils.smoothstep(sd, 0, 0.35)) * dayF;
  const air = 1 - THREE.MathUtils.smoothstep(alt, 2e4, 1.2e5);
  const under = r < R + wl && gH < wl;
  sun.intensity = 3.0 * THREE.MathUtils.smoothstep(sd, -0.1, 0.05);
  if (alt > 1e5) sun.intensity = 3.0;
  // a low sun shines through more air: warmer
  sun.color.setRGB(1, 0.95, 0.88).lerp(sunLow, duskF * air);
  hemi.position.copy(U);                                     // sky light comes from local up, not world +Y
  // the giant: its height in the sky, how much of its face is lit (full at the
  // Watched midnight), and the eclipse when the sun passes behind it
  const gUp = U.x;
  const giantVis = THREE.MathUtils.smoothstep(gUp, -Math.sin(GIANT_R), Math.sin(GIANT_R));
  const phase = (1 - sunDir.x) / 2;
  const sep = Math.acos(THREE.MathUtils.clamp(sunDir.x, -1, 1));
  const ecl = 1 - THREE.MathUtils.smoothstep(sep, GIANT_R - 0.01, GIANT_R + 0.015);
  const eclRed = ecl * giantVis * air;
  sun.intensity *= 1 - ecl;
  const gl = GIANT_FULL * phase * phase * giantVis * air + (alt > 1e5 ? GIANT_FULL * phase : 0);
  giantLight.intensity = gl + 0.12 * eclRed;
  giantLight.color.copy(giantCol).lerp(bloodRed, Math.min(1, eclRed * 3));
  giantLight.target.position.set(0, 0, 0); giantLight.position.set(1, 0, 0);
  hemi.intensity = (0.015 + 0.56 * dayF) * (1 - 0.85 * ecl) + 0.52 * gl + 0.05 * eclRed;
  hemi.color.copy(hemiSky).lerp(bloodRed, eclRed * 0.8);
  winkGround(giantLight, hemi, eclRed); // GIANT hook: in the Wink, giantshine and sky light fall to a deep red dimness (giant.js)
  // Cave and roofed building ambient darkening: smoothly lowers skylight/sunlight
  // under rock ceilings or inside gothic structures so lanterns, fires and eldritch altars shine.
  const shadeRate = Math.min(1, dt * 4.5);
  caveShade += ((inCave ? 1 : 0) - caveShade) * shadeRate;
  indoorShade += ((inRoof && !inCave ? 1 : 0) - indoorShade) * shadeRate;
  // Balanced sky IBL intensity for PBR humans, races, weapons & horrors (zero washout on terrain)
  scene.userData.skyEnvIntensity = THREE.MathUtils.clamp(
    (0.04 + 0.56 * dayF * (1 - 0.78 * ecl) + 0.16 * gl + 0.10 * eclRed) * (1 - 0.78 * caveShade) * (1 - 0.45 * indoorShade),
    0.03, 0.62
  );
  const outIllum = sun.intensity * Math.max(sd, 0) + hemi.intensity * 0.8 + giantLight.intensity * Math.max(gUp, 0);
  if (caveShade > 0.001 || indoorShade > 0.001) {
    const shelter = Math.max(caveShade, indoorShade * 0.72);
    sun.intensity *= 1 - 0.88 * caveShade;
    giantLight.intensity *= 1 - 0.9 * shelter;
    hemi.intensity *= (1 - 0.86 * caveShade) * (1 - 0.62 * indoorShade);
  }
  // the eye adapts to the light: night under the giant reads as bright moonlight
  // (blend exterior illumination inside caves/interiors so darkness stays atmospheric)
  const inIllum = sun.intensity * Math.max(sd, 0) + hemi.intensity * 0.8 + giantLight.intensity * Math.max(gUp, 0);
  const illum = THREE.MathUtils.lerp(inIllum, outIllum, 0.75 * Math.max(caveShade, indoorShade));
  const expTarget = THREE.MathUtils.clamp((DAY_LIGHT / (illum + 1e-4)) ** 0.75, 1, 3 + 11 * giantVis);
  exposure = exposure === 0 ? expTarget : exposure + (expTarget - exposure) * Math.min(1, dt * 0.6);
  // horizon and haze colour: the same formula as apHaze() in materials.js
  horizon.copy(hazeDay).multiplyScalar(dayF);
  horizon.lerp(tmpC.copy(horizon).multiply(duskTint), duskF).add(nightFloor);
  zenith.copy(zenithDay).multiplyScalar(dayF).lerp(tmpC.copy(zenithDay).multiply(duskTint).multiplyScalar(0.5 * dayF), duskF * 0.6).add(nightFloor);
  // giant-lit night air, and the blood eclipse's red sky
  const giantSky = phase * phase * giantVis;
  horizon.add(tmpC.copy(giantSkyCol).multiplyScalar(giantSky)).lerp(tmpC.copy(eclSky).multiplyScalar(0.3 + dayF), eclRed);
  zenith.add(tmpC.copy(giantSkyCol).multiplyScalar(giantSky * 0.6)).lerp(tmpC.copy(eclSky).multiplyScalar(0.12 + 0.4 * dayF), eclRed);
  const su = skyMesh.material.uniforms;
  su.uUp.value.copy(U); su.uSun.value.copy(sunDir);
  su.uHorizon.value.copy(horizon).multiplyScalar(Math.max(air, 0.0));
  su.uZenith.value.copy(zenith).multiplyScalar(air);
  su.uSunCol.value.copy(sun.color).multiplyScalar((THREE.MathUtils.smoothstep(sd, -0.05, 0.02) * (0.3 + 0.7 * air) + (1 - air)) * (1 - ecl));
  su.uGlow.value = 0.4 + 0.6 * air;
  skyMesh.visible = !under;
  // aerial perspective (materials.js): eye's up and height, sun, haze
  atmosphere.a[0] = U.x; atmosphere.a[1] = U.y; atmosphere.a[2] = U.z; atmosphere.a[3] = r - R;
  atmosphere.b[0] = sunDir.x; atmosphere.b[1] = sunDir.y; atmosphere.b[2] = sunDir.z; atmosphere.b[3] = under ? 0 : HAZE;
  atmosphere.c[0] = hazeDay.r; atmosphere.c[1] = hazeDay.g; atmosphere.c[2] = hazeDay.b; atmosphere.c[3] = 0.8;
  atmosphere.cam[0] = pos.x; atmosphere.cam[1] = pos.y; atmosphere.cam[2] = pos.z; atmosphere.cam[3] = (performance.now() / 1000) % 3600;
  // the camera (materials.js apGrade): exposure, giant-lit air, eclipse red, valley mist
  atmosphere.d[0] = exposure; atmosphere.d[1] = giantSky; atmosphere.d[2] = eclRed;
  atmosphere.d[3] = (0.22 + 0.6 * (1 - dayF)) * (1 - eclRed * 0.5);   // mist: thin at midday, thick at dawn, dusk and night
  if (under) {
    // under water: the deeper, the darker and the murkier (25 m of sight near the
    // surface, 10 m at 120 m down)
    const depth = Math.max(0, R + wl - r);
    sky.copy(sea).multiplyScalar((0.3 + 0.7 * dayF) * Math.exp(-depth / 45));
    scene.fog.density = 1 / (25 - 15 * THREE.MathUtils.smoothstep(depth, 0, 120));
    scene.background = sky;
  } else {
    scene.fog.density = 0;
    scene.background = space;
  }
  scene.fog.color.copy(sky);
  perf.lap(PS.sky); // PERF hook

  // AUDIO hook (audio.js): continuous ambient wind, rain, thunder, coast/river surf, fire crackle, Gloam hum, cave muffling
  if (terrain.ready) {
    const ws = weatherState();
    const hereW = ws && ws.here;
    const fxW = ws && ws.fx;
    const surfW = ws && ws.surface;
    const ov = surfW && surfW.override;
    const effRate = ov && ov.rate !== undefined ? ov.rate : (hereW ? hereW.rate : 0);
    const effSnow = ov && ov.snowF !== undefined ? ov.snowF : (hereW ? hereW.snow : 0);
    let nearFire = fire && fire.active ? Math.min(1, fire.active / 6) : 0;
    if (nearFire < 1 && worldObjects.items.length) {
      for (let i = 0; i < worldObjects.items.length; i++) {
        const it = worldObjects.items[i];
        if (it.prefab === 'stone_fire_pit') {
          const d = it.pos.distanceTo(pos);
          if (d < 16) nearFire = Math.max(nearFire, 1 - d / 16);
        }
      }
    }
    // Keep crashing ocean surf strictly on sea coasts (wl <= 1.5 m), and play a soft flowing stream beside inland rivers!
    const nearSea = (wl <= 1.5 && gH < 18 && alt < 85) ? Math.max(0, 1 - Math.max(0, gH) / 18) * (1 - alt / 85) : 0;
    const nearRiver = (wl > 1.5 && wl > gH - 3.0 && alt < 35) ? Math.max(0, 1 - Math.max(0, gH - wl) / 3.0) * (1 - alt / 35) : 0;
    const lw = ws && ws.liveWind;
    soundscape.update({
      windSpeed: lw && lw.speed > 0 ? lw.speed : (hereW ? hereW.speed : 3),
      gust: lw ? (1 + 0.55 * lw.pulse) : (hereW ? hereW.gust : 1.1),
      rainRate: effRate,
      snowFrac: effSnow,
      alt,
      caveShade,
      indoorShade,
      underwater: under,
      nearFire,
      nearWater: nearSea,
      nearRiver,
      gloam: gloamFx && gloamFx.last ? gloamFx.last.value : 0,
      gloamFxOn: gloamFx ? gloamFx.enabled : false,
      flash: fxW ? fxW.flash : 0,
    }, dt);
  }
  perf.lap(PS.sound); // PERF hook
  // sun shadows near the eye (off high up, at night and under water)
  const wantShadow = !under && sd > -0.03 && alt < (sun.castShadow ? 60000 : 40000);
  if (wantShadow !== sun.castShadow) sun.castShadow = wantShadow;
  if (frameNo % 15 === 0) {
    for (const g of terrain.root.children) for (const m of g.children) {
      if (m.userData.shadowSet) continue;
      m.userData.shadowSet = true;
      m.receiveShadow = true;
      m.castShadow = !!m.geometry.attributes.aMat;   // ground casts, the sea only receives
    }
  }
  if (sun.castShadow) {
    // Tight 220 m half-width when walking (~0.21 m/texel at 2048x2048), growing cleanly in flight
    const hs = Math.min(6400, 220 * 2 ** Math.ceil(Math.log2(Math.max(1, (alt * 2.5 + 180) / 220))));
    const sc = sun.shadow.camera;
    // the light sits just far enough back to see hills and trees that shade the box,
    // and the depth range ends just past it (casters further off throw no shadow here)
    const shD = 2 * hs + 3000, shFar = shD + 2 * hs + 3000;
    if (sc.right !== hs) {
      sc.left = sc.bottom = -hs; sc.right = sc.top = hs; sc.far = shFar; sc.updateProjectionMatrix();
      sun.shadow.bias = -0.05 / shFar;   // 5 cm, as a share of the depth range
    }
    // centred on the ground a little ahead of the eye
    fwdH.copy(F).addScaledVector(U, -F.dot(U));
    if (fwdH.lengthSq() > 1e-6) fwdH.normalize();
    shCtr.copy(U).multiplyScalar(-Math.max(0, alt)).addScaledVector(fwdH, hs * 0.55);
    // snap to whole texels measured from the moon's centre, so edges don't crawl as you move
    shX.crossVectors(Y_AXIS, sunDir).normalize(); shY.crossVectors(sunDir, shX);
    const tx = (2 * hs) / sun.shadow.mapSize.x;
    const ax = pos.dot(shX) + shCtr.dot(shX), ay = pos.dot(shY) + shCtr.dot(shY);
    shCtr.addScaledVector(shX, Math.round(ax / tx) * tx - ax).addScaledVector(shY, Math.round(ay / tx) * tx - ay);
    sun.target.position.copy(shCtr);
    sun.position.copy(shCtr).addScaledVector(sunDir, shD);
    sun.shadow.normalBias = tx * 1.2;
  } else {
    sun.target.position.set(0, 0, 0);
    sun.position.copy(sunDir).multiplyScalar(1000);
  }
  sun.target.updateMatrixWorld();
  perf.lap(PS.shadow); // PERF hook

  // GLOAM hook (see gloamfx.js): the field here, its motes, ribbons and tint, the Earth Rite, the meter
  gloamFx.update({ pos, U, N, E, dt, sunDir, alt, cave: caveShade, digHeld, keys, frameNo });
  perf.lap(PS.gloam); // PERF hook
  // THE CANT OF THE NAIL update (bursts, witchlight orbs, dormant anchors, buffs, toast)
  cant.update({ pos, U, F, dt, walking });
  perf.lap(PS.cant); // PERF hook
  body.update({ pos, U, F, dt, timeScale, walking, onGround, vUp, swim: swimNow, shelter: Math.max(caveShade, indoorShade), cave: caveShade, eclRed, keys, digHeld }); // BODY hook (see body.js)
  perf.lap(PS.body); // PERF hook
  if (cantToastTimer > 0) {
    cantToastTimer -= dt;
    if (cantToastTimer <= 0 && $('cantToast')) $('cantToast').classList.remove('open');
  }
  // LIVING WORLD hook (creatures.js): biome wildlife, fantasy human pilgrims & cosmic-horror Choir Stalkers
  livingWorld.update({
    pos, U, N, E, F, dt, alt, gH, wl, sunDot: sd, eclipseRed: eclRed,
    gloam: gloamFx && gloamFx.last ? gloamFx.last.value : 0,
    heard: gloamFx && gloamFx.last ? gloamFx.last.heard : 0,
    walking, running: !!(keys.ShiftLeft || keys.ShiftRight), worldObjects, fire,
  });
  perf.lap(PS.creatures); // PERF hook
  lightPool.update(now); // PERF hook (lightpool.js): the pool takes the nearest lit lanterns, fires and witchlights
  // PERF hook (shadowcache.js): the shadow map is redrawn 30 times a second (walking or flying), at once when the
  // camera has moved a good part of the box or the sun has turned; between redraws the last map is kept in place
  shadowCache.beforeRender(pos, sun.shadow.camera.right, sunDir, sun.castShadow, frameNo < 8);
  perf.lap(PS.shadow);
  // lazy=1 (for test pictures on machines without a graphics card): draw rarely while chunks load
  if (!LAZY || frameNo % 60 === 0 || (terrain.ready && !terrain.stats.queued && !terrain.stats.building)) { perf.gpuBegin(shadowCache.pending); pipe.render(scene, camera); perf.gpuEnd(); } // PERF hook: pipe.render
  shadowCache.afterRender(); perf.lap(PS.render); // PERF hook

  if (frameNo % 15 === 0) {
    const lat = Math.asin(U.y) / deg, lon = Math.atan2(U.z, U.x) / deg;
    const s = terrain.stats;
    const fmt = (m) => (Math.abs(m) >= 10000 ? `${(m / 1000).toFixed(0)} km` : `${m.toFixed(0)} m`);
    const h = Math.floor(hour), mm = Math.floor((hour - h) * 60);
    if (!terrain.ready) { $('hud').innerHTML = terrain.progress; requestAnimationFrame(step); return; }
    const basicHtml =
      `${walking ? 'Walking' : 'Flying'} · ${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'} · <b>${Math.round(fpsSmooth)} fps</b><br>` +
      `alt ${fmt(alt)} · elev ${gH >= 0 ? fmt(gH) : '-' + fmt(-gH)} · ${h}:${String(mm).padStart(2, '0')} (${sd > 0.05 ? 'day' : sd > -0.12 ? 'twilight' : 'night'})`;
    const detailHtml =
      `<div class="hudExtra">${hazards(U)}${weatherHud()}` +
      `<span class="dim">${s.shown} chunks · ${s.building} building · ${s.queued} waiting · ${(s.tris / 1000).toFixed(0)}k terrain tris</span>` +
      (terrain.plants ? `<br><span class="dim">${terrain.plants.hudLine()}</span>` : '') +
      (livingWorld.agents.length ? `<br><span class="dim">${livingWorld.hudSummary()}</span>` : '') +
      `<br>${perf.hudHtml(` · depth ${pipe.mode} · lights ${lightPool.active}/${lightPool.size} of ${lightPool.markers.size}${frameGate.maxFps ? ` · cap ${frameGate.maxFps} fps` : ''}`)}` + // PERF hook
      `</div>`;
    $('hud').innerHTML = basicHtml + detailHtml;
  }
  perf.lap(PS.hud); perf.end(renderer, shadowCache.redrawn); // PERF hook
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
window.__moon = { terrain, pos, camera, renderer, worldObjects, footprints, fallingTrees, livingWorld, cant, minimap, worldMap, soundscape, R, LEVELS, modifyTerrain: modifyTerrainWithPhysics, inventory: digInventory, toggleLantern, toggleInv, toggleWorldMap, toggleWeatherMenu, toggleCantModal, toggleHudVisibility, toggleHudDetails, selectTool, perf: () => ({ fps: Math.round(fpsSmooth), frameMs: +frameMsSmooth.toFixed(2), drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }), lighting: () => ({ caveShade, indoorShade, hemi: hemi.intensity, sun: sun.intensity, env: scene.userData.skyEnvIntensity, exposure, lanternOn }) };
window.__modifyTerrain = modifyTerrainWithPhysics;
window.__worldObjects = worldObjects;
window.__inventory = digInventory;
// PERF hook (perf.js): per-system ms over the last second, GPU time where the browser allows, renderer.info
window.__moon.perf = () => perf.snapshot({ depth: pipe.mode, fpsCap: frameGate.maxFps, shadowEvery: shadowCache.every, chunks: terrain.stats.shown, chunksBuilding: terrain.stats.building, chunksQueued: terrain.stats.queued });
window.__moon.pipe = pipe; window.__moon.shadowCache = shadowCache; window.__moon.lightPool = lightPool;
installPageCare({ terrain });
// end PERF hook
window.__moon.dig = dig; // DIG hook: dig.setDigSpeedMultiplier(x), dig.addDigBuff(id, { dig, fell, seconds }), dig.pack
