// The full-size moon (engine review, milestone 1): fly from orbit down to the
// ground and walk anywhere. The camera always sits at the centre of the 3D
// scene and the world is moved around it, so everything stays steady even
// thousands of kilometres from the planet's centre.

import * as THREE from 'three';
import { R } from './planet.js';
import { Terrain, LEVELS } from './lod.js';
import { groundMaterial, waterMaterial, installAtmosphere, atmosphere, skyDome } from './materials.js';
import { sampleMap } from './tectonics.js';
import { GRAVITY, WALK_MS, RUN_MS, JUMP_MS, DAY_HOURS, SWIM_MS } from '../environment.js';
import workerSrc from '../../build/world-worker.txt';
import { weatherFrame, weatherHud } from './weatherhook.js'; // WEATHER hook (weather specialist): seasons, sun tilt, weather, clouds, rain — see WEATHER.md

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
const num = (k, d) => (params.has(k) && !isNaN(+params.get(k)) ? +params.get(k) : d);

// ---------- scene ----------
installAtmosphere(); // aerial perspective replaces three.js's fog (see materials.js)
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.2, 5e7);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
const sun = new THREE.DirectionalLight(0xfff2e0, 3);
// sun shadows for the nearby ground: a box a few km wide that follows the eye
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10; sun.shadow.camera.far = 80000;
sun.shadow.bias = -0.0002;
const hemi = new THREE.HemisphereLight(0x8fb8f0, 0x3a3226, 0.5);
const skyMesh = skyDome();
scene.add(sun, sun.target, hemi, skyMesh);
// fog is used only under water; above it the air is drawn by the aerial perspective
scene.fog = new THREE.FogExp2(0xa8c4e0, 0);

const seed = params.get('seed') || 'Talveno';
$('seed').value = seed;
const terrain = new Terrain(scene, seed, groundMaterial(), waterMaterial(), workerSrc, params.get('workers') !== '0');

// ---------- where we are ----------
const pos = new THREE.Vector3();           // metres from the moon's centre
const deg = Math.PI / 180;
function placeAt(latD, lonD, alt) {
  const la = latD * deg, lo = lonD * deg;
  pos.set(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
  const g = Math.max(0, terrain.groundHeight(pos.x, pos.y, pos.z));
  pos.multiplyScalar(R + g + alt);
}
let yaw = num('yaw', 0) * deg, pitch = num('pitch', num('alt', 9e6) > 2e5 ? -89 : -15) * deg;
// start on land: the given place, or the first coast found near 22° N, 30° E
let lat0 = num('lat', 22), lon0 = num('lon', 30);
function startPlace() {
  if (!params.has('lat')) {
    search: for (let ring = 0; ring < 60; ring++) for (let k = 0; k < 12 + ring * 6; k++) {
      const a = (k / (12 + ring * 6)) * Math.PI * 2, la = 22 + ring * 0.5 * Math.sin(a), lo = 30 + ring * 0.5 * Math.cos(a);
      const d = [Math.cos(la * deg) * Math.cos(lo * deg), Math.sin(la * deg), Math.cos(la * deg) * Math.sin(lo * deg)];
      if (terrain.groundHeight(...d) > 350) { lat0 = la; lon0 = lo; break search; }
    }
  }
  placeAt(lat0, lon0, num('alt', 9e6));
}
// the planet's shape (plates, erosion, rivers) takes a few seconds to work out
let placed = false;
terrain.onReady = () => { if (!placed) { placed = true; startPlace(); } };
if (terrain.ready) terrain.onReady(); else placeAt(lat0, lon0, num('alt', 9e6));
let walking = params.get('walk') === '1';
let vUp = 0, onGround = false, speedMul = 1;

// local directions: up (away from the centre), north, east
const U = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3(), F = new THREE.Vector3(), Rt = new THREE.Vector3();
function frame() {
  U.copy(pos).normalize();
  N.set(0, 1, 0).addScaledVector(U, -U.y);
  if (N.lengthSq() < 1e-8) N.set(1, 0, 0).addScaledVector(U, -U.x);
  N.normalize();
  E.crossVectors(U, N);
  F.copy(N).multiplyScalar(Math.cos(yaw)).addScaledVector(E, Math.sin(yaw)).multiplyScalar(Math.cos(pitch)).addScaledVector(U, Math.sin(pitch));
  Rt.crossVectors(F, U).normalize();
}

// ---------- time and sun ----------
// The moon is locked to the gas giant, not the sun: it turns once per 108 h
// orbit, so every place gets day and night (about 54 h each).
let hour = num('hour', 40);                 // 0 = midnight at longitude 0
let timeScale = 60;                         // game seconds per real second
const sunDir = new THREE.Vector3();
function sunAt(h) {
  const a = (h / DAY_HOURS) * Math.PI * 2 - Math.PI;   // the sun is overhead at longitude 0 at hour 54
  sunDir.set(Math.cos(a), 0, -Math.sin(a)); // tilt and seasons come in milestone 4
}

// ---------- input ----------
const keys = {};
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyG') toggleWalk();
  if (e.code === 'Space' && walking && onGround) { vUp = JUMP_MS; onGround = false; }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
renderer.domElement.addEventListener('click', () => renderer.domElement.requestPointerLock());
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw += e.movementX * 0.0022;
  pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * 0.0022));
});
addEventListener('wheel', (e) => { speedMul = Math.max(0.05, Math.min(20, speedMul * (e.deltaY > 0 ? 0.8 : 1.25))); });

function toggleWalk() {
  walking = !walking;
  if (walking) {
    const g = terrain.groundHeight(U.x, U.y, U.z);
    const alt = pos.length() - R - Math.max(g, 0);
    if (alt > 3000) { // drop down from the sky to the ground below
      pos.copy(U).multiplyScalar(R + Math.max(g, 0) + 1.7);
      pitch = -0.1;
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
  for (let i = 0; i < 500; i++) {
    const z = Math.random() * 1.6 - 0.8, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    const h = terrain.groundHeight(r * Math.cos(a), z, r * Math.sin(a));
    if (h > 30) { pos.set(r * Math.cos(a), z, r * Math.sin(a)).multiplyScalar(R + h + 300); pitch = -0.25; break; }
  }
};
for (const [id, sc] of [['tPause', 0], ['tNormal', 60], ['tFast', 3600]]) $(id).onclick = () => { timeScale = sc; };

// ---------- each frame ----------
let last = performance.now(), frameNo = 0;
const GW = [0, 0];
const LAZY = params.get('lazy') === '1';
const sky = new THREE.Color(), space = new THREE.Color(0, 0, 0), sea = new THREE.Color(0.02, 0.12, 0.2);
// sky colours (linear): pale blue haze at the horizon, deeper blue overhead
const hazeDay = new THREE.Color(0.50, 0.62, 0.80), zenithDay = new THREE.Color(0.11, 0.26, 0.62);
const duskTint = new THREE.Color(1.5, 0.8, 0.5), nightFloor = new THREE.Color(0.003, 0.004, 0.008), sunLow = new THREE.Color(1, 0.62, 0.35);
const horizon = new THREE.Color(), zenith = new THREE.Color(), tmpC = new THREE.Color();
const HAZE = 2.6e-5;   // haze per metre of sea-level air: far hills turn blue-grey from about 20 km
const fwdH = new THREE.Vector3(), shCtr = new THREE.Vector3(), shX = new THREE.Vector3(), shY = new THREE.Vector3(), Y_AXIS = new THREE.Vector3(0, 1, 0);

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

function step() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  frameNo++;
  hour = (hour + dt * timeScale / 3600) % DAY_HOURS;
  sunAt(hour);
  frame();

  const r = pos.length();
  terrain.groundWater(U.x, U.y, U.z, GW);
  const gH = GW[0], wl = GW[1];
  const alt = r - R - Math.max(gH, wl);
  if (walking && terrain.ready) {
    const swim = gH < wl - 1.2 && r < R + wl + 0.5;
    const sp = (keys.ShiftLeft || keys.ShiftRight ? RUN_MS : WALK_MS) * (swim ? SWIM_MS / WALK_MS : 1);
    const fw = new THREE.Vector3().copy(N).multiplyScalar(Math.cos(yaw)).addScaledVector(E, Math.sin(yaw));
    const mv = new THREE.Vector3();
    if (keys.KeyW) mv.add(fw); if (keys.KeyS) mv.sub(fw);
    if (keys.KeyD) mv.add(Rt); if (keys.KeyA) mv.sub(Rt);
    if (mv.lengthSq()) pos.addScaledVector(mv.normalize(), sp * dt);
    pos.setLength(r);
    const floor = swim ? R + wl - 0.2 : R + gH + 1.7;
    vUp -= GRAVITY * dt;
    if (swim && keys.Space) vUp = 1;
    let nr = pos.length() + vUp * dt;
    if (nr <= floor) { nr = floor; vUp = 0; onGround = true; } else onGround = false;
    pos.setLength(nr);
  } else if (!walking) {
    // flying: speed grows with height, from walking pace near the ground to 1000s of km/s in orbit
    const sp = Math.max(5, Math.min(3e6, alt * 0.9)) * speedMul * (keys.ShiftLeft ? 4 : 1);
    const mv = new THREE.Vector3();
    if (keys.KeyW) mv.add(F); if (keys.KeyS) mv.sub(F);
    if (keys.KeyD) mv.add(Rt); if (keys.KeyA) mv.sub(Rt);
    if (keys.Space) mv.add(U); if (keys.KeyC || keys.ControlLeft) mv.sub(U);
    if (mv.lengthSq()) pos.addScaledVector(mv.normalize(), sp * dt);
    const minR = R + Math.max(gH, -1e9) + 1.5;
    if (pos.length() < minR) pos.setLength(minR);
  }
  frame();

  camera.position.set(0, 0, 0);
  camera.up.copy(U);
  camera.lookAt(F);

  terrain.update(pos, frameNo);
  // WEATHER hook: tilts sunDir for the season, steps the weather, places clouds and rain; its light/fog effects go on top at draw time
  weatherFrame({ scene, camera, renderer, terrain, sun, hemi, sunDir, pos, U, N, E, hour, dt, gH, wl, frameNo });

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
  hemi.intensity = 0.06 + 0.34 * dayF;
  // horizon and haze colour: the same formula as apHaze() in materials.js
  horizon.copy(hazeDay).multiplyScalar(dayF);
  horizon.lerp(tmpC.copy(horizon).multiply(duskTint), duskF).add(nightFloor);
  zenith.copy(zenithDay).multiplyScalar(dayF).lerp(tmpC.copy(zenithDay).multiply(duskTint).multiplyScalar(0.5 * dayF), duskF * 0.6).add(nightFloor);
  const su = skyMesh.material.uniforms;
  su.uUp.value.copy(U); su.uSun.value.copy(sunDir);
  su.uHorizon.value.copy(horizon).multiplyScalar(Math.max(air, 0.0));
  su.uZenith.value.copy(zenith).multiplyScalar(air);
  su.uSunCol.value.copy(sun.color).multiplyScalar(THREE.MathUtils.smoothstep(sd, -0.05, 0.02) * (0.3 + 0.7 * air) + (1 - air));
  su.uGlow.value = 0.4 + 0.6 * air;
  skyMesh.visible = !under;
  // aerial perspective (materials.js): eye's up and height, sun, haze
  atmosphere.a[0] = U.x; atmosphere.a[1] = U.y; atmosphere.a[2] = U.z; atmosphere.a[3] = r - R;
  atmosphere.b[0] = sunDir.x; atmosphere.b[1] = sunDir.y; atmosphere.b[2] = sunDir.z; atmosphere.b[3] = under ? 0 : HAZE;
  atmosphere.c[0] = hazeDay.r; atmosphere.c[1] = hazeDay.g; atmosphere.c[2] = hazeDay.b; atmosphere.c[3] = 0.8;
  atmosphere.cam[0] = pos.x; atmosphere.cam[1] = pos.y; atmosphere.cam[2] = pos.z;
  if (under) {
    sky.copy(sea).multiplyScalar(0.3 + 0.7 * dayF);
    scene.fog.density = 1 / 25;
    scene.background = sky;
  } else {
    scene.fog.density = 0;
    scene.background = space;
  }
  scene.fog.color.copy(sky);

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
    // box half-width: 400 m when walking, growing with height, in steps so texels stay put
    const hs = Math.min(6400, 400 * 2 ** Math.ceil(Math.log2(Math.max(1, (alt * 2.5 + 300) / 400))));
    const sc = sun.shadow.camera;
    if (sc.right !== hs) { sc.left = sc.bottom = -hs; sc.right = sc.top = hs; sc.updateProjectionMatrix(); }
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
    sun.position.copy(shCtr).addScaledVector(sunDir, 40000);
    sun.shadow.normalBias = tx * 1.5;
  } else {
    sun.target.position.set(0, 0, 0);
    sun.position.copy(sunDir).multiplyScalar(1000);
  }
  sun.target.updateMatrixWorld();

  // lazy=1 (for test pictures on machines without a graphics card): draw rarely while chunks load
  if (!LAZY || frameNo % 60 === 0 || (terrain.ready && !terrain.stats.queued && !terrain.stats.building)) renderer.render(scene, camera);

  if (frameNo % 10 === 0) {
    const lat = Math.asin(U.y) / deg, lon = Math.atan2(U.z, U.x) / deg;
    const s = terrain.stats;
    const fmt = (m) => (Math.abs(m) >= 10000 ? `${(m / 1000).toFixed(0)} km` : `${m.toFixed(0)} m`);
    const h = Math.floor(hour), mm = Math.floor((hour - h) * 60);
    if (!terrain.ready) { $('hud').innerHTML = terrain.progress; requestAnimationFrame(step); return; }
    $('hud').innerHTML =
      `${walking ? 'Walking' : 'Flying'} · ${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}<br>` +
      `height above ground ${fmt(alt)} · ground ${gH >= 0 ? fmt(gH) + ' above' : fmt(-gH) + ' below'} sea level<br>` +
      `time ${h}:${String(mm).padStart(2, '0')} of ${DAY_HOURS} h · ${sd > 0.05 ? 'day' : sd > -0.12 ? 'twilight' : 'night'}<br>` +
      hazards(U) + weatherHud() + // WEATHER hook: date, season, weather here
      `<span class="dim">${s.shown} chunks shown · ${s.building} building · ${s.queued} waiting · ${(s.tris / 1000).toFixed(0)}k triangles</span>` +
      // plants hook (plants specialist, src/engine/plants.js): one HUD line with the plants drawn
      (terrain.plants ? `<br><span class="dim">${terrain.plants.hudLine()}</span>` : '');
  }
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
window.__moon = { terrain, pos, R, LEVELS };
