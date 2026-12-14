// Planet simulator: sets up the 3D view, builds a planet from a seed,
// runs the simulations every frame and connects the side panel.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { World, CHUNK } from './world.js';
import { meshChunk } from './mesher.js';
import { createClimateUniforms, createTerrainMaterial, createWaterMaterial, addSkyLight } from './render.js';
import { Weather, PRESETS } from './weather.js';
import { Physics } from './physics.js';
import { Flora, SPECIES } from './flora.js';
import { Sky } from './sky.js';
import { Tools, TOOLS } from './tools.js';
import { TILT, YEAR_DAYS, DAY_HOURS, dailySwing, temperature, biomeOf, BIOME_NAMES, clamp } from './climate.js';
import { MATS, PLACEABLE, WATER, CORE } from './materials.js';
import { Walker } from './walker.js';
import { GasGiant } from './giant.js';
import { Grass } from './vegetation.js';
import { GRAVITY, SWING_LAG_HOURS, CLIMATE_M_PER_BLOCK } from './environment.js';
import { DIGGERS, IMPLEMENTS, digRate, hoursPerBlock } from './digging.js';

const $ = (id) => document.getElementById(id);

// ---------------- renderer, camera ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03040a);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.3, 6000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------- simulation state ----------------
const SPEEDS = [['Pause', 0], ['Slow', 0.1], ['Normal', 1], ['Fast', 6], ['Ages', 72]]; // game hours per second
const S = {
  speed: 1, haze: 0, sunLon: 0, yearPhase: 0.2, seasonsTurn: true,
  time: 0, showClouds: true, overlay: 0, impactFlash: 0,
};
let P = null; // the current planet and everything on it
const params = new URLSearchParams(location.hash.slice(1));
const tools = new Tools(null);
const sunVec = new THREE.Vector3();
const walker = new Walker(camera);
let walking = false;

// ---------------- building a planet ----------------
function newPlanet(seed, size) {
  if (P) disposePlanet();
  const world = new World(size, seed);
  world.generate();
  world.clim.offset = +$('temp').value;
  world.clim.humid = +$('humid').value;

  const group = new THREE.Group();
  scene.add(group);
  const uniforms = createClimateUniforms(world);
  const weather = new Weather(world, group);
  uniforms.uWeather.value = weather.tex;
  weather.setPreset(currentPreset);
  weather.windMult = +$('wind').value;
  weather.rainFillsLand = $('rainFills').checked;
  const physics = new Physics(world, group);
  const flora = new Flora(world, group);
  const sky = new Sky(group, world, weather);
  const giant = new GasGiant(group);
  P = {
    world, group, uniforms, weather, physics, flora, sky, giant, chunks: new Map(),
    terrainMat: createTerrainMaterial(uniforms), waterMat: createWaterMaterial(uniforms),
  };
  tools.app = P;
  for (const m of flora.materials) addSkyLight(m, uniforms);
  const grass = new Grass(group, flora.wind);
  addSkyLight(grass.mat, uniforms);
  P.grass = grass;
  addSkyLight(physics.debrisMesh.material, uniforms);
  walker.attach(world, group);
  weather.occupied = (i) => flora.map.has(i);
  physics.settle();
  buildAllChunks();
  flora.seed(world.clim);

  physics.onExplode = (x, y, z, rad) => {
    S.impactFlash = 1;
    const c = world.c;
    flora.forEachNear(Math.floor(x + c), Math.floor(y + c), Math.floor(z + c), rad * 2.6, (id) => {
      if (Math.random() < 0.7) flora.ignite(id);
    });
  };
  weather.onStrike = (dx, dy, dz) => {
    const spot = world.surfaceAt(dx, dy, dz);
    if (!spot || Math.random() > 0.35) return;
    world.xyz(spot.ground, xyzTmp);
    flora.forEachNear(xyzTmp[0], xyzTmp[1], xyzTmp[2], 2, (id) => flora.ignite(id));
  };

  // camera: start looking at a sunny spot
  const R = world.R;
  controls.minDistance = R + world.maxH + 6;
  controls.maxDistance = R * 7;
  const camDist = R * clamp(+params.get('cam') || 3.3, 1.5, 7);
  // start over the far face, turned so the giant shows at the side of the view
  const camLon0 = params.has('lon') ? +params.get('lon') : 2.7;
  camera.position.set(Math.cos(0.35) * Math.cos(camLon0) * camDist, Math.sin(0.35) * camDist, Math.cos(0.35) * Math.sin(camLon0) * camDist);
  controls.target.set(0, 0, 0);
  controls.update();
  S.sunLon = camLon() + 0.6;

  $('seedLabel').textContent = seed;
  history.replaceState(null, '', `#seed=${encodeURIComponent(seed)}&size=${size}`);
}
const xyzTmp = [0, 0, 0];

function disposePlanet() {
  scene.remove(P.group);
  P.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
  });
  P.terrainMat.dispose();
  P.waterMat.dispose();
  P.weather.tex.dispose();
  P = null;
}

function buildChunk(key) {
  const w = P.world, nc = w.nc;
  const cx = key % nc, cy = ((key / nc) | 0) % nc, cz = (key / (nc * nc)) | 0;
  const { opaque, water } = meshChunk(w, cx, cy, cz);
  let e = P.chunks.get(key);
  if (!e) { e = { o: null, w: null }; P.chunks.set(key, e); }
  e.o = swapMesh(e.o, opaque, P.terrainMat, false);
  e.w = swapMesh(e.w, water, P.waterMat, true);
}

function swapMesh(mesh, geo, mat, isWater) {
  if (mesh) mesh.geometry.dispose();
  if (!geo) { if (mesh) P.group.remove(mesh); return null; }
  if (mesh) { mesh.geometry = geo; return mesh; }
  const m = new THREE.Mesh(geo, mat);
  if (isWater) { m.renderOrder = 1; m.receiveShadow = true; }
  else { m.castShadow = true; m.receiveShadow = true; }
  P.group.add(m);
  return m;
}

function buildAllChunks() {
  const w = P.world, nc = w.nc, half = CHUNK * 0.866;
  const outer = w.R + w.maxH + 1, inner = w.R - w.maxD - 4;
  for (let cz = 0; cz < nc; cz++) for (let cy = 0; cy < nc; cy++) for (let cx = 0; cx < nc; cx++) {
    const d = Math.hypot((cx + 0.5) * CHUNK - w.c, (cy + 0.5) * CHUNK - w.c, (cz + 0.5) * CHUNK - w.c);
    if (d - half > outer || d + half < inner) continue;
    buildChunk(cx + nc * (cy + nc * cz));
  }
  w.dirty.clear();
}

function remesh(budgetMs) {
  const t0 = performance.now();
  for (const key of P.world.dirty) {
    P.world.dirty.delete(key);
    buildChunk(key);
    if (performance.now() - t0 > budgetMs) break;
  }
}

// ---------------- helpers ----------------
function camLon() { return Math.atan2(camera.position.z, camera.position.x); }
function localHour(lon) { const D = DAY_HOURS; return (((D / 2 + ((S.sunLon - lon) * D) / (2 * Math.PI)) % D) + D) % D; }
function fmtHour(h) {
  const H = Math.floor(h), M = Math.floor((h - H) * 60), D = DAY_HOURS;
  const f = h / D, part = f < 0.22 || f > 0.78 ? 'night' : f < 0.3 ? 'dawn' : f > 0.7 ? 'dusk' : Math.abs(f - 0.5) < 0.04 ? 'noon' : f < 0.5 ? 'morning' : 'afternoon';
  return `${H}:${String(M).padStart(2, '0')} of ${D} h · ${part}`;
}
function seasonName(p) {
  const names = ['spring', 'summer', 'autumn', 'winter'];
  return `${names[Math.floor(((p + 0.125) % 1) * 4)]} in the north`;
}

const SYL = ['ka', 'ro', 'mi', 'tal', 'ven', 'or', 'sa', 'lu', 'dre', 'nim', 'ash', 'qu', 'el', 'tor', 'bri', 'zan', 'ul', 'fe', 'gor', 'yth', 'ma', 're', 'sil', 'dun'];
function randomSeed() {
  let s = '';
  const n = 2 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) s += SYL[(Math.random() * SYL.length) | 0];
  return s[0].toUpperCase() + s.slice(1);
}

// ---------------- mouse ----------------
const mouse = new THREE.Vector2(), raycaster = new THREE.Raycaster();
let painting = false, firstPaint = false, mouseIn = false;

function pick(hitWater = true) {
  raycaster.setFromCamera(mouse, camera);
  return P.world.raycast(raycaster.ray.origin, raycaster.ray.direction, hitWater);
}

const canvas = renderer.domElement;
canvas.addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  mouseIn = true;
});
canvas.addEventListener('pointerleave', () => { mouseIn = false; $('hover').hidden = true; });
canvas.addEventListener('pointerdown', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (e.button === 0 && tools.tool !== 'look' && !walking) { painting = true; firstPaint = true; canvas.setPointerCapture(e.pointerId); }
});
addEventListener('pointerup', () => { painting = false; });

function describeHit(hit) {
  const w = P.world, p = w.place(hit.x, hit.y, hit.z);
  const mean = { decl: 0, offset: w.clim.offset, lapse: w.clim.lapse };
  const Tm = temperature(p.lat, p.elev, p.moist, mean);
  const sl = w.clim.sunLag, nx = Math.cos(p.lat) * Math.cos(p.lon), ny = Math.sin(p.lat), nz = Math.cos(p.lat) * Math.sin(p.lon);
  const Tn = temperature(p.lat, Math.max(p.elev, 0), p.moist, w.clim) + dailySwing(nx * sl[0] + ny * sl[1] + nz * sl[2], p.elev > 0 && hit.mat !== WATER, p.moist);
  const M = clamp(p.moist + w.clim.humid, 0, 1);
  const wc = P.weather.cellAt(p.lat, p.lon);
  let place;
  if (hit.mat === WATER) place = Tn < -2 ? 'Frozen water' : p.elev < 0.5 ? 'Ocean' : 'Fresh water';
  else place = BIOME_NAMES[biomeOf(Tm, M)];
  const metres = Math.round(((p.elev + 0.5) / w.k) * CLIMATE_M_PER_BLOCK / 10) * 10;
  const lat = (p.lat * 180) / Math.PI;
  const up = hit.i - w.downDeltaI(hit.i);
  const pid = P.flora.map.get(up);
  let plant = '';
  if (pid !== undefined) {
    const f = P.flora;
    const state = f.fire[pid] > 0 ? 'burning' : f.dead[pid] > 0 ? (f.burnt[pid] ? 'burnt' : 'dead') : f.age[pid] < 0.5 ? 'young' : f.health[pid] < 0.5 ? 'struggling' : 'healthy';
    plant = `<br>${SPECIES[f.sp[pid]].name}, ${state}`;
  }
  return `<b>${place}</b> · ${Math.round(Tn)} °C<br>` +
    `<span class="sub">${MATS[hit.mat].name} · ${metres >= 0 ? 'altitude' : 'depth'} ${Math.abs(metres).toLocaleString()} m · ${Math.abs(lat).toFixed(0)}° ${lat >= 0 ? 'N' : 'S'}</span><br>` +
    `<span class="sub">Humidity ${Math.round(M * 100)}% · ${P.weather.describe(wc)} · ${fmtHour(localHour(p.lon))}</span>` +
    plant;
}

// ---------------- panel ----------------
let currentPreset = 'natural';

function segment(el, items, onPick, initial) {
  const btns = items.map(([label, value]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { btns.forEach((x) => x.classList.toggle('on', x === b)); onPick(value); };
    if (value === initial) b.classList.add('on');
    el.appendChild(b);
    return b;
  });
  return btns;
}

segment($('speed'), SPEEDS, (v) => { S.speed = v; }, 1);
segment($('bodySeg'), DIGGERS, (v) => { walker.body = v; }, 0);
segment($('implSeg'), IMPLEMENTS, (v) => { walker.tool = v; }, 0);
segment($('weatherSeg'), Object.keys(PRESETS).map((k) => [k[0].toUpperCase() + k.slice(1), k]), (v) => {
  currentPreset = v;
  if (P) P.weather.setPreset(v);
}, 'natural');
segment($('overlaySeg'), [['Normal', 0], ['Temperature', 1], ['Moisture', 2]], (v) => { S.overlay = v; }, 0);

const toolBtns = TOOLS.map((t, i) => {
  const b = document.createElement('button');
  b.innerHTML = `${t.name}<kbd>${i + 1}</kbd>`;
  b.onclick = () => selectTool(t.id);
  $('tools').appendChild(b);
  return b;
});
function selectTool(id) {
  tools.tool = id;
  TOOLS.forEach((t, i) => toolBtns[i].classList.toggle('on', t.id === id));
  $('toolTip').textContent = TOOLS.find((t) => t.id === id).tip;
  $('matPick').hidden = id !== 'raise';
  $('spPick').hidden = id !== 'plant';
  controls.mouseButtons.LEFT = id === 'look' ? THREE.MOUSE.ROTATE : null;
  controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
}
for (const m of PLACEABLE) $('mat').add(new Option(MATS[m].name, m));
$('mat').onchange = () => { tools.mat = +$('mat').value; walker.placeMat = tools.mat; };
$('species').add(new Option('Best for the spot', -1));
SPECIES.forEach((s, i) => $('species').add(new Option(s.name, i)));
$('species').onchange = () => { tools.species = +$('species').value; };

function bindSlider(id, fmt, fn) {
  const el = $(id), out = $(id + 'Out');
  const upd = () => { out.textContent = fmt(+el.value); fn(+el.value); };
  el.addEventListener('input', upd);
  upd();
}
bindSlider('brush', (v) => v, (v) => { tools.brush = v; });
bindSlider('temp', (v) => `${v > 0 ? '+' : ''}${v} °C`, (v) => { if (P) P.world.clim.offset = v; });
bindSlider('humid', (v) => (v === 0 ? 'normal' : `${v > 0 ? 'wetter' : 'drier'} ${Math.round(Math.abs(v) * 100)}%`), (v) => { if (P) P.world.clim.humid = v; });
bindSlider('wind', (v) => `${v.toFixed(1)}×`, (v) => { if (P) P.weather.windMult = v; });

let timeDrag = false;
$('time').max = DAY_HOURS;
$('time').addEventListener('pointerdown', () => { timeDrag = true; });
addEventListener('pointerup', () => { timeDrag = false; });
$('time').addEventListener('input', () => {
  const h = +$('time').value;
  S.sunLon = camLon() + ((h - DAY_HOURS / 2) * 2 * Math.PI) / DAY_HOURS;
  $('timeOut').textContent = fmtHour(h);
});
$('season').addEventListener('input', () => { S.yearPhase = +$('season').value; });
$('seasonsTurn').onchange = (e) => { S.seasonsTurn = e.target.checked; };
$('rainFills').onchange = (e) => { if (P) P.weather.rainFillsLand = e.target.checked; };
$('showClouds').onchange = (e) => { S.showClouds = e.target.checked; };
$('shadows').onchange = (e) => { if (P) P.sky.sun.castShadow = e.target.checked; };

$('randomSeed').onclick = () => { $('seed').value = randomSeed(); };
$('generate').onclick = () => startPlanet($('seed').value.trim() || randomSeed(), +$('size').value);
$('seed').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('generate').click(); });

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if (e.code === 'KeyF') { walking ? exitWalk() : enterWalk(); return; }
  if (walking) {
    walker.keys[e.code] = true;
    if (e.code === 'Space') e.preventDefault();
    const n = +e.key;
    if (n >= 1 && n <= PLACEABLE.length) {
      walker.placeMat = PLACEABLE[n - 1];
      $('mat').value = walker.placeMat;
      tools.mat = walker.placeMat;
    }
    return;
  }
  if (e.key >= '1' && e.key <= String(TOOLS.length)) selectTool(TOOLS[+e.key - 1].id);
  else if (e.key === '[') { $('brush').value = Math.max(1, tools.brush - 1); $('brush').dispatchEvent(new Event('input')); }
  else if (e.key === ']') { $('brush').value = Math.min(8, tools.brush + 1); $('brush').dispatchEvent(new Event('input')); }
  else if (e.key === ' ') {
    e.preventDefault();
    const btns = [...$('speed').children];
    (S.speed === 0 ? btns[2] : btns[0]).click();
  }
});

// ---------------- walking ----------------
const SKY_DAY = new THREE.Color(0x78acd8), SKY_DUSK = new THREE.Color(0xc97a55), SKY_NIGHT = new THREE.Color(0x03040a);
const skyCol = new THREE.Color();

function enterWalk() {
  if (!P || walking) return;
  // land under the centre of the screen (or below the camera)
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = P.world.raycast(raycaster.ray.origin, raycaster.ray.direction, true);
  const c = P.world.c;
  const dir = hit ? new THREE.Vector3(hit.x + 0.5 - c, hit.y + 0.5 - c, hit.z + 0.5 - c) : camera.position.clone();
  walker.spawn(dir);
  if (params.get('face') === 'giant') { // test links: turn toward the giant
    walker.fwd.copy(P.giant.dir).addScaledVector(walker.up, -P.giant.dir.dot(walker.up)).normalize();
    walker.pitch = 0.25;
  }
  walking = true;
  painting = false;
  controls.enabled = false;
  camera.fov = 70; camera.near = 0.04; camera.updateProjectionMatrix();
  scene.fog = new THREE.Fog(0x000000, 30, 140);
  document.body.classList.add('walking');
  $('crosshair').hidden = false;
  $('walkBtn').firstChild.textContent = 'Fly back to orbit ';
  lockMouse();
  updateWalkHint();
}

function exitWalk() {
  if (!walking) return;
  walking = false;
  if (document.pointerLockElement) document.exitPointerLock();
  walker.outline.visible = false;
  walker.keys = {};
  walker.mouseL = false; walker.mouseR = false;
  const up = walker.pos.clone().normalize();
  camera.position.copy(up.multiplyScalar(P.world.R * 2.4));
  camera.fov = 45; camera.near = 0.3; camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.enabled = true;
  controls.update();
  scene.fog = null;
  scene.background.set(0x03040a);
  P.sky.stars.material.opacity = 1;
  document.body.classList.remove('walking');
  $('crosshair').hidden = true;
  $('walkHint').hidden = true;
  $('walkBtn').firstChild.textContent = 'Walk on the surface ';
}

function lockMouse() {
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* needs a click first */ }
}
function updateWalkHint() { $('walkHint').hidden = !walking || document.pointerLockElement === canvas; }
document.addEventListener('pointerlockchange', () => { updateWalkHint(); if (!document.pointerLockElement) walker.keys = {}; });
$('walkBtn').onclick = () => (walking ? exitWalk() : enterWalk());

canvas.addEventListener('mousemove', (e) => { if (walking && document.pointerLockElement === canvas) walker.look(e.movementX, e.movementY); });
canvas.addEventListener('mousedown', (e) => {
  if (!walking) return;
  if (document.pointerLockElement !== canvas) { lockMouse(); return; }
  if (e.button === 0) walker.mouseL = true;
  if (e.button === 2) walker.mouseR = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) walker.mouseL = false; if (e.button === 2) walker.mouseR = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keyup', (e) => { walker.keys[e.code] = false; });

// sky colour seen from the ground
function walkSky() {
  const up = walker.up;
  const e = up.dot(sunVec); // sun height: 1 overhead, 0 horizon, -1 midnight
  const day = THREE.MathUtils.smoothstep(e, -0.05, 0.35) * (1 - P.giant.eclipse * 0.97);
  const dusk = Math.max(0, 1 - Math.abs(e - 0.02) / 0.22);
  skyCol.copy(SKY_NIGHT).lerp(SKY_DAY, day).lerp(SKY_DUSK, dusk * 0.6);
  // grey skies under thick cloud
  const p = walker.pos;
  const r = p.length();
  const wc = P.weather.cellAt(Math.asin(p.y / r), Math.atan2(p.z, p.x));
  const overcast = P.weather.cloud[wc];
  skyCol.lerp(new THREE.Color(0x5d6670).multiplyScalar(0.25 + day * 0.75), overcast * 0.6);
  if (walker.inWater) skyCol.setRGB(0.04, 0.16, 0.28);
  scene.background.copy(skyCol);
  scene.fog.color.copy(skyCol);
  scene.fog.near = walker.inWater ? 1 : 30 - overcast * 15;
  scene.fog.far = walker.inWater ? 12 : 140 - overcast * 60;
  P.sky.stars.material.opacity = 1 - day;
  // our blue sky in front of the giant: a bright giant shows through clearly
  S.haze = walker.inWater ? 0.9 : day * 0.32;
}

function startPlanet(seed, size) {
  exitWalk();
  $('loading').classList.remove('gone');
  $('seed').value = seed;
  setTimeout(() => {
    newPlanet(seed, size);
    $('loading').classList.add('gone');
    if (params.get('walk') === '1') { params.delete('walk'); enterWalk(); }
  }, 30);
}

// ---------------- main loop ----------------
let last = performance.now(), uiT = 0, frames = 0, fps = 0, hoverT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!P) return;
  const w = P.world;
  const dtH = dt * S.speed;
  S.time += dt;
  S.sunLon += (dtH * Math.PI * 2) / DAY_HOURS;
  if (S.seasonsTurn) S.yearPhase = (S.yearPhase + dtH / DAY_HOURS / YEAR_DAYS) % 1;
  const decl = TILT * Math.sin(2 * Math.PI * S.yearPhase);
  w.clim.decl = decl;
  sunVec.set(Math.cos(decl) * Math.cos(S.sunLon), Math.sin(decl), Math.cos(decl) * Math.sin(S.sunLon));
  // the heat of the day peaks hours after noon: use where the sun was then
  const lagLon = S.sunLon - (2 * Math.PI * SWING_LAG_HOURS) / DAY_HOURS;
  w.clim.sunLag[0] = Math.cos(decl) * Math.cos(lagLon); w.clim.sunLag[1] = Math.sin(decl); w.clim.sunLag[2] = Math.cos(decl) * Math.sin(lagLon);
  P.uniforms.uSunLag.value.fromArray(w.clim.sunLag);
  const U = P.uniforms;
  U.uSun.value.copy(sunVec);
  P.giant.update(sunVec, walking ? S.haze : 0, skyCol);
  const sunPower = 1 - P.giant.eclipse;
  U.uSunPower.value = sunPower;
  U.uDecl.value = decl; U.uTempOff.value = w.clim.offset; U.uHumid.value = w.clim.humid; U.uOverlay.value = S.overlay;

  P.weather.update(dt, dtH, w.clim);
  P.physics.update(dt, dtH, P.weather);
  updateWind(walking ? walker.pos : camera.position);
  P.flora.viewPos.copy(walking ? walker.pos : camera.position);
  P.flora.update(dt, dtH, w.clim, P.weather);
  P.grass.setVisible(walking);
  if (walking) P.grass.update(dt, walker.pos, w, grassLook);

  if (painting && tools.tool !== 'look' && !walking) {
    const hit = pick(tools.tool !== 'raise');
    if (hit) tools.apply(dt, hit, firstPaint);
    firstPaint = false;
  }
  remesh(7);

  S.impactFlash = Math.max(0, S.impactFlash - dt * 2.5);
  P.sky.update(sunVec, S.time, Math.max(P.weather.flash, S.impactFlash), S.showClouds, sunPower);
  if (walking) {
    walker.update(dt, dtH);
    walkSky();
  } else {
    const dist = camera.position.length();
    controls.rotateSpeed = clamp((dist - w.R - w.maxH) / (w.R * 2), 0.06, 1);
    controls.update();
  }
  renderer.render(scene, camera);

  frames++;
  uiT += dt; hoverT += dt;
  if (hoverT > 0.1) {
    hoverT = 0;
    const hit = walking ? walker.target : mouseIn ? pick(true) : null;
    $('hover').hidden = !hit;
    if (hit) $('hover').innerHTML = describeHit(hit);
  }
  if (uiT > 0.25) {
    fps = Math.round(frames / uiT); frames = 0; uiT = 0;
    if (!timeDrag) {
      const h = localHour(camLon());
      $('time').value = h;
      $('timeOut').textContent = fmtHour(h);
    }
    $('season').value = S.yearPhase;
    $('seasonOut').textContent = seasonName(S.yearPhase);
    $('stats').innerHTML =
      (walking ? digStatus() : '') +
      `${fps} fps · ${P.flora.population.toLocaleString()} plants${P.flora.burning ? ` · ${P.flora.burning} burning` : ''}<br>` +
      `${P.physics.active.toLocaleString()} moving blocks · ${P.physics.free.size.toLocaleString()} fresh water<br>` +
      `Seed ${w.seedText} · ${w.N}³ blocks<br>` +
      `Moon of a gas giant · gravity ${(GRAVITY / 9.81).toFixed(2)} g · day ${DAY_HOURS} h${P.giant.eclipse > 0.05 ? ' · <b>eclipse</b>' : ''}`;
  }
}

function fmtHours(h) {
  if (!isFinite(h)) return 'impossible';
  if (h < 1) return `about ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `about ${Math.round(h)} h`;
  return `about ${Math.round(h / 24)} days`;
}
function digStatus() {
  const who = walker.body === 'man' ? 'Man' : 'Woman';
  const how = walker.tool === 'shovel' ? 'pick & shovel' : 'bare hands';
  let s = `<b>On foot</b> · ${who}, ${how} · heaping ${MATS[walker.placeMat].name} (keys 1–5)<br>`;
  const t = walker.target;
  if (t && t.mat !== CORE) {
    const r = digRate(t.mat, walker.body, walker.tool);
    s += `${MATS[t.mat].name}: ${r.toFixed(2)} m³/h · one 2 m block takes ${fmtHours(hoursPerBlock(t.mat, walker.body, walker.tool))}<br>`;
  }
  if (walker.working) {
    s += S.speed === 0 ? 'Time is paused: no digging happens<br>' : `Moved ${walker.dug.toFixed(2)} m³ so far<br>`;
  }
  return s;
}

// Wind for the plants: the weather's wind where you are, as a world vector.
const _east = new THREE.Vector3(), _north = new THREE.Vector3();
function updateWind(at) {
  const W = P.flora.wind, r = at.length() || 1;
  const lat = Math.asin(clamp(at.y / r, -1, 1)), lon = Math.atan2(at.z, at.x);
  const wc = P.weather.cellAt(lat, lon);
  const u = P.weather.u[wc], v = P.weather.v[wc];
  _east.set(-Math.sin(lon), 0, Math.cos(lon));
  _north.set(-Math.sin(lat) * Math.cos(lon), Math.cos(lat), -Math.sin(lat) * Math.sin(lon));
  const strength = clamp(Math.hypot(u, v) * 0.7, 0.12, 2.6);
  W.uWindW.value.copy(_east).multiplyScalar(u).addScaledVector(_north, v).normalize().multiplyScalar(strength);
  W.uTime.value = S.time;
  // gusts come and go, stronger in a storm
  W.uGust.value = clamp(0.25 + 0.35 * Math.sin(S.time * 0.37) * Math.sin(S.time * 0.91 + 1) + P.weather.precip[wc] * 20, 0, 1);
}

// Grass colour and height from the climate where it grows.
const GRASS_PAL = {
  [1]: [0.56, 0.55, 0.40, 0.35, 0.45], // tundra: low, sparse
  [2]: [0.36, 0.47, 0.27, 0.5, 0.6],   // taiga
  [3]: [0.47, 0.63, 0.28, 1.0, 1.0],   // grassland
  [4]: [0.33, 0.52, 0.22, 0.7, 0.75],  // temperate forest
  [6]: [0.72, 0.66, 0.34, 1.25, 0.9],  // savanna: tall dry grass
  [7]: [0.20, 0.48, 0.18, 0.85, 0.8],  // rainforest
};
const _gc = new THREE.Color(), STRAW = new THREE.Color().setRGB(0.74, 0.66, 0.42, THREE.SRGBColorSpace);
function grassLook(lat, elev, moist) {
  const w = P.world, clim = w.clim;
  const Tm = temperature(lat, elev, moist, { decl: 0, offset: clim.offset, lapse: clim.lapse });
  const M = clamp(moist + clim.humid, 0, 1);
  const pal = GRASS_PAL[biomeOf(Tm, M)];
  if (!pal) return null; // desert, ice
  const Tn = temperature(lat, Math.max(elev, 0), moist, clim);
  const wc = P.weather.cellAt(lat, 0);
  if (Tn < -3) return null; // under snow
  _gc.setRGB(pal[0], pal[1], pal[2], THREE.SRGBColorSpace);
  if (Tn < 6) _gc.lerp(STRAW, clamp((6 - Tn) / 9, 0, 0.8)); // goes yellow in the cold season
  return { col: _gc, height: pal[3], density: pal[4] };
}

// ---------------- start ----------------
selectTool('look');
const startSeed = params.get('seed') || randomSeed();
const startSize = [128, 160, 192].includes(+params.get('size')) ? +params.get('size') : 160;
$('size').value = startSize;
startPlanet(startSeed, startSize);
requestAnimationFrame(frame);
