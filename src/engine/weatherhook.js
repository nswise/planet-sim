// Weather in the full-size moon (milestone 4): the one place main.js talks to.
//
// main.js calls weatherFrame() once a frame (after the camera and terrain
// are placed, before its light and sky code) and weatherHud() for one line
// of the HUD. Everything else lives in:
//   seasons.js - the calendar, the sun's height through the year, temperature
//   weather.js - the weather model of the whole moon (pressure, wind, rain...)
//   clouds.js  - the three cloud layers, seen from the ground and from orbit
//   precip.js  - rain, snow, lightning and thunder round the camera
//
//   sky.js     - the clockwork: sun, giant, phases, blood-eclipses, rings, light
//   giant.js   - the ringed giant in the Watched sky;  aurora.js - the auroras
//   tides.js   - tides, storm surge, waves;  events.js - eclipse, cyclone, quake, eruption events
//
// The date comes from the address: #day=30 (day 1 to 145 of the year) and
// optionally year=2. weather=off turns the weather off (the sky stays).
// Queries for other code: sampleLocalEnvironment(pos), waterOffset(x, y, z),
// onEnvironmentEvent(type, fn); see WEATHER.md (SKY + WEATHER handoff contract).
//
// Our effects go ON TOP of the look code's light, sky and fog: just before
// the picture is drawn we dim the sun under clouds, grey the sky and thicken
// the fog for rain, snow and mist, and just after it we put their values
// back, so their own code always starts from its own numbers.

import * as THREE from 'three';
import { WeatherModel } from './weather.js';
import { Clouds, SHELLS } from './clouds.js';
import { Precip } from './precip.js';
import { declination, dateWords, warmSeason, YEAR_HOURS } from './seasons.js';
import { R } from './planet.js';
import { sampleMap } from './tectonics.js';
import * as looks from './materials.js';   // reads the look code's haze colour, if it has one
const HAZE0 = [0.5, 0.62, 0.8];
import { DAY_HOURS, YEAR_DAYS } from '../environment.js';
import { giantDir, giantDistance, giantPhase, eclipseAt, ringState, lightAt, nextEclipse } from './sky.js';
import { Giant } from './giant.js';
import { giantHeatWm2, tidalProxy, geothermalC } from './heat.js';
import { Aurora, intensityAt as auroraAt, activity as auroraActivity } from './aurora.js';
import { Tides } from './tides.js';
import { EnvEvents } from './events.js';
import { GeothermalPlumes } from './geysers.js';
import { setWaterDisplacement } from './water.js'; // VOXEL: move sea surface with tide and waves
import { liveWindGust, computeWindFeel } from './windfeel.js';

const D2R = Math.PI / 180;
const hp = new URLSearchParams(location.hash.slice(1));
const OFF = hp.get('weather') === 'off';
const DAY0 = hp.has('day') && !isNaN(+hp.get('day')) ? Math.max(1, +hp.get('day')) : 30;
const YEAR0 = hp.has('year') && !isNaN(+hp.get('year')) ? Math.max(1, +hp.get('year')) : 1;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

let clock = null;      // game time in hours since year 1, day 1, 0:00
let W = null;          // { model, clouds, precip, map, gen, busy, tA, tB }
let here = null;       // the weather right here, for the HUD and effects
let camLat = 0;
let fx = { shade: 0, sky: 0, fog: 0, flash: 0, near: 0, light: 1, aurora: 0 };
let SKY = null;        // the giant and the aurora drawings
const skyState = { t: 0, pos: { x: 0, y: 0, z: 0 }, up: new THREE.Vector3(), sun: [1, 0, 0], giant: [1, 0, 0], giantDist: 0, ring: { n: [0, 1, 0], open: 0 },
  eclipse: 0, phase: 0, watched: 0, day: 0, air: 1, realT: 0, giantVisible: true, light: null, aurora: 0, next: null };
let TERRAIN = null, SEED = 'Talveno';
let quakeShake = 0, quakeLast = null;
let liveWind = { speed: 0, u: 0, v: 0, pulse: 0 };
let windFeel = { pushE: 0, pushN: 0, shake: 0, driftIntensity: 0, streakIntensity: 0 };
let weatherOv = null;       // Weather/Disaster test menu override (null = Natural / Auto)
let auroraBoost = 0;        // 0 = natural, 1 = forced Aurora Storm

export const WEATHER_PRESETS = {
  auto:       { label: 'Natural (Auto)', override: null },
  clear:      { label: 'Clear & Calm', speedKmh: 9, gust: 1.2, rate: 0, snowF: 0, thunder: 0, fog: 0, ash: 0, overcast: 0.08, tempC: 19, wet: 0, puddle: 0, snow: 0 },
  fog:        { label: 'Dense Mist / Fog', speedKmh: 12, gust: 1.2, rate: 0, snowF: 0, thunder: 0, fog: 0.92, ash: 0, overcast: 0.65, tempC: 9, wet: 0.45, puddle: 0.1, snow: 0 },
  light_rain: { label: 'Light Rain (36 km/h)', speedKmh: 36, gust: 1.35, rate: 3.5, snowF: 0, thunder: 0, fog: 0.18, ash: 0, overcast: 0.72, tempC: 14, wet: 0.85, puddle: 0.45, snow: 0 },
  monsoon:    { label: 'Monsoon Storm', speedKmh: 58, gust: 1.5, rate: 34, snowF: 0, thunder: 0.9, fog: 0.35, ash: 0, overcast: 0.96, tempC: 16, wet: 1.0, puddle: 0.92, snow: 0 },
  snow:       { label: 'Snowfall', speedKmh: 26, gust: 1.3, rate: 7.5, snowF: 1, thunder: 0, fog: 0.25, ash: 0, overcast: 0.85, tempC: -4, wet: 0, puddle: 0, snow: 0.85 },
  blizzard:   { label: 'Alpine Blizzard', speedKmh: 118, gust: 1.58, rate: 18, snowF: 1, thunder: 0.2, fog: 0.55, ash: 0, overcast: 0.95, tempC: -14, wet: 0, puddle: 0, snow: 1.0 },
  gale:       { label: 'Dry Violent Gale', speedKmh: 112, gust: 1.55, rate: 0, snowF: 0, thunder: 0, fog: 0.12, ash: 0, overcast: 0.35, tempC: 10, wet: 0, puddle: 0, snow: 0 },
  typhoon:    { label: 'Typhoon / Superstorm', speedKmh: 155, gust: 1.48, rate: 55, snowF: 0, thunder: 1.0, fog: 0.48, ash: 0, overcast: 1.0, tempC: 18, wet: 1.0, puddle: 1.0, snow: 0 },
  ashfall:    { label: 'Volcanic Ashfall', speedKmh: 38, gust: 1.4, rate: 0, snowF: 1, thunder: 0.45, fog: 0.68, ash: 14, overcast: 0.98, tempC: 24, wet: 0, puddle: 0, snow: 0 },
};

export function setWeatherPreset(key) {
  if (!key || key === 'auto' || !WEATHER_PRESETS[key]) {
    weatherOv = null;
    surface.override = null;
    auroraBoost = 0;
    return 'auto';
  }
  const p = WEATHER_PRESETS[key];
  weatherOv = { key, ...p };
  surface.override = {
    wet: p.wet, puddle: p.puddle, snow: p.snow,
    rain: p.snowF < 0.5 ? clamp(p.rate / 8, 0, 1) : 0,
    rate: p.rate, snowF: p.snowF,
  };
  surface.wet = p.wet; surface.puddle = p.puddle; surface.snow = p.snow;
  surface.rain = surface.override.rain;
  return key;
}

export function setWeatherCustom(patch) {
  if (!weatherOv) {
    const h = here || {};
    weatherOv = {
      key: 'custom',
      speedKmh: Math.round((h.speed || 5) * 3.6),
      gust: h.gust || 1.35,
      rate: h.rate || 0,
      snowF: h.snow || 0,
      thunder: h.thunderHere || 0,
      fog: h.fog || 0,
      ash: h.ash || 0,
      overcast: h.overDens || 0.3,
      tempC: h.T !== undefined ? h.T : 14,
      wet: surface.wet, puddle: surface.puddle, snow: surface.snow,
    };
  }
  Object.assign(weatherOv, patch, { key: 'custom' });
  surface.override = {
    wet: weatherOv.rate > 0.2 && weatherOv.snowF < 0.5 ? clamp(0.4 + weatherOv.rate * 0.04, 0, 1) : weatherOv.wet,
    puddle: weatherOv.rate > 1.5 && weatherOv.snowF < 0.5 ? clamp(weatherOv.rate * 0.03, 0, 0.95) : weatherOv.puddle,
    snow: weatherOv.rate > 0.2 && weatherOv.snowF >= 0.5 ? clamp(0.45 + weatherOv.rate * 0.05, 0, 1) : weatherOv.snow,
    rain: weatherOv.snowF < 0.5 ? clamp(weatherOv.rate / 8, 0, 1) : 0,
    rate: weatherOv.rate,
    snowF: weatherOv.snowF,
  };
  return weatherOv;
}

export function triggerQuake(mag = 6.5) {
  quakeShake = Math.max(quakeShake, clamp((mag - 2.4) / 4.2, 0.25, 1.35));
  quakeLast = { local: true, mag, distKm: 4, manual: true };
  return quakeShake;
}

export function setAuroraBoost(v) {
  auroraBoost = v ? 1 : 0;
  return auroraBoost;
}

export function jumpToBloodEclipse() {
  if (!clock) return null;
  const e = nextEclipse(clock.t + 0.05);
  if (!e) return null;
  clock.t = e.peak;
  clock.last = ((e.peak % DAY_HOURS) + DAY_HOURS) % DAY_HOURS;
  return clock.last;
}
// Dynamic ground surface state: rain wetness, pooled puddles, piled-up snow, active ripple rate
const surface = { wet: 0, puddle: 0, snow: 0, rain: 0, inited: false, override: null };
if (hp.get('rain') === '1') surface.override = { wet: 0.95, puddle: 0.85, snow: 0, rain: 0.9, rate: 14, snowF: 0 };
else if (hp.get('snow') === '1') surface.override = { wet: 0, puddle: 0, snow: 0.85, rain: 0, rate: 8, snowF: 1 };
window.__setSurfaceWeather = (o) => {
  surface.override = o || null;
  if (o) {
    if (o.wet !== undefined) surface.wet = clamp(o.wet, 0, 1);
    if (o.puddle !== undefined) surface.puddle = clamp(o.puddle, 0, 1);
    if (o.snow !== undefined) surface.snow = clamp(o.snow, 0, 1);
    if (o.rain !== undefined) surface.rain = clamp(o.rain, 0, 1);
  }
  return { ...surface };
};
const pendingListeners = [];
// VOXEL water hook: live tide + storm surge + wind waves on sea meshes (aWater.x < 0.5).
// Wave frequencies are exact integer multiples of 2*PI/4096 (TEX_P) so waves are
// 100% seamless across 4096 m chunk wraps, and fade smoothly with distance so far
// coarse ocean chunks stay watertight.
const waterU = { uTide: { value: 0 }, uWave: { value: 0 }, uWTime: { value: 0 } };
setWaterDisplacement({
  glsl: /* glsl */`float waterDisplace(vec3 up, vec3 wp, vec4 w) {
    if (w.x > 0.5) return 0.0;
    float d = clamp(w.y * 0.25, 0.0, 1.0);
    const float P = 0.0015339807878856412;
    float fade = (1.0 - smoothstep(160.0, 680.0, wCamDist)) * (1.0 - smoothstep(0.905, 0.962, abs(up.y)));
    float wv = (sin(wp.x * (91.0 * P) + wp.y * (53.0 * P) + wp.z * (72.0 * P) + uWTime * 1.4) * 0.6
              + sin(wp.x * (176.0 * P) - wp.y * (113.0 * P) - wp.z * (150.0 * P) + uWTime * 2.1) * 0.4)
              * uWave * 0.25 * d * fade;
    return uTide * d + wv;
  }`,
  uniforms: waterU,
});
const saved = { sun: 0, hemi: 0, fogD: 0, fogC: new THREE.Color(), bg: new THREE.Color(), hasBg: false };
const gray = new THREE.Color();
const tmpV = new THREE.Vector3();

export function weatherFrame(ctx) {
  const { scene, camera, renderer, terrain, sun, hemi, sunDir, pos, U, N, E, hour, dt, gH, wl } = ctx;
  // ---------- the calendar ----------
  // (t0: the time asked for in the address; the weather always starts from it, so
  // the same seed, day and hour always give the same weather)
  if (!clock) { const t = ((YEAR0 - 1) * Math.round(YEAR_DAYS) + (DAY0 - 1)) * DAY_HOURS + hour; clock = { t, t0: t, last: hour }; }
  else {
    let dh = hour - clock.last;
    if (dh < -DAY_HOURS / 2) dh += DAY_HOURS;
    clock.t += dh; clock.last = hour;
  }
  // ---------- the season tilts the sun north and south ----------
  camLat = Math.asin(clamp(U.y, -1, 1)) / D2R;
  const dec = declination(clock.t) * D2R;
  const cd = Math.cos(dec), len = Math.hypot(sunDir.x, sunDir.z) || 1;
  sunDir.set((sunDir.x / len) * cd, Math.sin(dec), (sunDir.z / len) * cd);
  TERRAIN = terrain; SEED = terrain.seed || hp.get('seed') || 'Talveno';
  installEffects(scene, sun, hemi);
  skyFrame(scene, pos, U, sunDir, gH, wl);
  if (OFF || !terrain.ready || !terrain.map) return;

  // ---------- start (again, for a new seed) ----------
  if (!W || W.map !== terrain.map) {
    if (W) { for (const m of W.clouds.meshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } }
    const map = terrain.map;
    const heightAt = (x, y, z) => { const l = Math.hypot(x, y, z); return sampleMap(map, map.height, x / l, y / l, z / l); };
    const model = new WeatherModel(map, terrain.shape, R, terrain.seed || hp.get('seed') || 'Talveno', W ? clock.t : clock.t0);
    const tides = new Tides(map, R), events = new EnvEvents(map, SEED);
    events.on('seismic', (ev) => {
      if (ev.local && ev.mag >= 3.0) {
        const amp = clamp((ev.mag - 2.6) / 4.5, 0.08, 1.0) / (1 + (ev.distKm || 0) / 80);
        quakeShake = Math.max(quakeShake, amp);
        quakeLast = ev;
      }
    });
    for (const [ty, fn] of pendingListeners) events.on(ty, fn);
    W = { model, map, heightAt, clouds: new Clouds(scene, R, heightAt), precip: W ? W.precip : new Precip(scene), geysers: W ? W.geysers : new GeothermalPlumes(scene), busy: model.spinUp(), spinning: true, tA: clock.t, tB: clock.t, tides, tideBusy: tides.build(), events };
    installEffects(scene, sun, hemi);
  }
  const { model, clouds, precip } = W;

  // ---------- step the model a little each frame ----------
  const t0 = performance.now(), budget = W.spinning ? 14 : 4;
  for (;;) {
    if (!W.busy) {
      if (clock.t - model.t < 1) break;
      if (clock.t - model.t > 72) model.t = clock.t - 6;      // far behind (very fast time): skip ahead
      const dtH = clamp(Math.floor(clock.t - model.t), 1, 6);
      W.busy = model.stepper(dtH);
    }
    if (W.busy.next().done) {
      W.busy = null;
      if (W.spinning) { W.spinning = false; clouds.first(model); W.tA = W.tB = model.t; }
      else { clouds.push(model); W.tA = W.tB; W.tB = model.t; }
    }
    if (performance.now() - t0 > budget) break;
  }
  // the tides' coast survey, in slices, once the weather has spun up
  while (!W.spinning && W.tideBusy && performance.now() - t0 < budget + 2) if (W.tideBusy.next().done) W.tideBusy = null;
  for (const m of clouds.meshes) m.visible = !W.spinning;
  if (W.spinning) return;
  W.events.update(clock.t, model, [U.x, U.y, U.z]);
  if (quakeShake > 0.002) {
    const tq = performance.now() / 1000;
    const mag = quakeShake * 0.06;
    camera.position.set(Math.sin(tq * 41) * mag, Math.cos(tq * 37) * mag, Math.sin(tq * 53) * mag);
    quakeShake *= Math.exp(-dt * 1.4);
  } else quakeShake = 0;

  // ---------- clouds ----------
  const blend = W.tB > W.tA ? clamp((clock.t - W.tB) / Math.max(1, W.tB - W.tA), 0, 1) : 1;
  const storms = [];
  for (const s of model.typhoons) {
    const sg = s.lat >= 0 ? 1 : -1;
    storms.push({ pos: dirV(s.lat, s.lon, (550e3 + s.v * 6e3) / R), par: new THREE.Vector4(clamp(s.v / 45, 0.35, 1), sg, 1, sg * clock.t * (Math.PI * 2) / 14) });
  }
  for (const s of model.lows) if (s.dp < 0 && s.env > 0.15) {
    const sg = s.lat >= 0 ? 1 : -1;
    storms.push({ pos: dirV(s.lat, s.lon, (s.r * 1.2) / R), par: new THREE.Vector4(clamp((-s.dp * s.env) / 22, 0, 0.9), sg, 0, sg * clock.t * (Math.PI * 2) / 40) });
  }
  const camR = pos.length();
  const realT = performance.now() / 1000;
  waterU.uWTime.value = realT % 3600;
  if (here) { waterU.uTide.value = (here.tide || 0) + (here.surge || 0); waterU.uWave.value = here.waves || 0; }
  tmpV.copy(pos).negate();
  clouds.update(tmpV, camR, sunDir, clock.t, realT, blend, storms, fx.flash, camera, renderer);

  // ---------- the weather right here ----------
  const lat = Math.asin(clamp(U.y, -1, 1)) / D2R, lon = Math.atan2(U.z, U.x) / D2R;
  const alt = camR - R - Math.max(gH, wl);
  const sea = wl > gH + 0.5;
  if (!here || ctx.frameNo % 6 === 0) {
    const L = model.local(lat, lon, Math.max(0, gH), sea, clock.t);
    const low = clouds.density(0, U.x, U.y, U.z), mid = clouds.density(1, U.x, U.y, U.z);
    // which layers are over our head (on a high mountain the low clouds lie below us)
    const camH = camR - R;
    // (from high up the HUD reports the weather on the ground below instead)
    const up = alt > 30000 ? [1, 1, 1] : [0, 1, 2].map((k) => sstep(-150, 150, clouds.shellHeight(k, U.x, U.y, U.z) - camH));
    const upCu = Math.max(up[0], up[1] * sstep(0.2, 0.6, L.thunder));   // thunderheads tower high
    // rain falls from the clouds above: steady rain under sheets, showers under heaps
    const sheet = sstep(0.1, 0.6, Math.max(low.st * up[0], mid.dens * up[1]));
    const shower = L.cCu > 0.02 ? (L.prC / Math.max(0.15, L.cCu)) * low.cu * upCu : 0;
    L.rate = Math.min(80, L.prS * sheet * 1.5 + shower * 0.9 + (L.typhoonDist < 400e3 ? L.prC * 0.5 * Math.max(up[0], up[1]) : 0));
    L.thunderHere = L.thunder * Math.max(low.cu, sstep(0.5, 0.9, low.dens)) * upCu;
    L.overDens = Math.max(low.dens * up[0], mid.dens * 0.8 * up[1]);
    // the sky as seen from here: only the layers above count; those below are a sea of cloud
    L.sLow = L.cLow * up[0]; L.sCu = L.cCu * upCu; L.sMid = L.cMid * up[1]; L.sHigh = L.cHigh * up[2];
    L.under = Math.max(L.cLow * (1 - up[0]), L.cMid * (1 - up[1]));
    L.gust = 1.3 + 0.3 * Math.min(1, L.cCu + L.speed / 25) + L.eclipseGust;
    L.lat = lat; L.lon = lon; L.alt = alt;
    // the sea here: tide, surge, waves; ash from eruptions; the aurora
    L.tide = W.tides.level(U.x, U.y, U.z, clock.t); L.surge = W.tides.surge(U.x, U.y, U.z, L);
    L.tideAmp = W.tides.ready ? W.tides.at(W.tides.amp, U.x, U.y, U.z) : 0;
    L.tideRising = W.tides.level(U.x, U.y, U.z, clock.t + 0.25) > L.tide;
    L.waves = W.tides.waves(U.x, U.y, U.z, L);
    L.ash = W.events.ashAt(U.x, U.y, U.z, (la, lo) => [model.sample(model.um, la, lo), model.sample(model.vm, la, lo)]);
    L.aurora = skyState.aurora;
    here = L;
  }
  // Apply Weather / Disaster test menu override if active (keeps natural simulation intact when cleared)
  if (weatherOv && here) {
    const spd = Math.max(0, (weatherOv.speedKmh || 0) / 3.6);
    const dirAng = (weatherOv.windDeg !== undefined ? weatherOv.windDeg : 315) * D2R; // default NW wind
    here.speed = spd;
    here.u = Math.sin(dirAng + Math.PI) * spd;
    here.v = Math.cos(dirAng + Math.PI) * spd;
    here.gust = weatherOv.gust || 1.35;
    here.rate = weatherOv.rate || 0;
    here.snow = weatherOv.snowF || 0;
    here.thunderHere = weatherOv.thunder || 0;
    here.fog = weatherOv.fog || 0;
    here.ash = weatherOv.ash || 0;
    if (weatherOv.tempC !== undefined) here.T = weatherOv.tempC;
    if (weatherOv.overcast !== undefined) {
      here.sLow = weatherOv.overcast;
      here.sMid = weatherOv.overcast * 0.85;
      here.overDens = weatherOv.overcast;
    }
    here.waves = Math.max(here.waves || 0, clamp(spd * 0.28, 0.2, 12));
  }
  // cloud shadows: is there cloud where the sunbeam crosses the layers?
  const below = alt < SHELLS[0].h + 200;
  let block = 0;
  if (camR < R + SHELLS[2].h + 4000 && ctx.frameNo % 2 === 0) {
    const el = Math.max(0.08, U.dot(sunDir));
    const camH = camR - R;
    for (let k = 0; k < 3; k++) {
      const shellH = clouds.shellHeight(k, U.x, U.y, U.z);
      if (shellH < camH) continue;
      const dist = Math.min(80e3, (shellH - camH) / el);
      tmpV.copy(pos).addScaledVector(sunDir, dist).normalize();
      const d = clouds.density(k, tmpV.x, tmpV.y, tmpV.z).dens;
      block = 1 - (1 - block) * (1 - d * [0.8, 0.55, 0.2][k]);
    }
    fx.shade = weatherOv && weatherOv.overcast !== undefined ? Math.max(block, weatherOv.overcast * 0.82) : block;
  } else if (camR >= R + SHELLS[2].h + 4000) fx.shade = 0;

  // ---------- rain, snow, lightning + surface accumulation (puddles & snow pile-up) ----------
  const light = sstep(-0.1, 0.2, U.dot(sunDir));
  const groundNear = alt < 2500 && below;
  const ov = surface.override;
  const effRate = ov && ov.rate !== undefined ? ov.rate : here.rate;
  const effSnow = ov && ov.snowF !== undefined ? ov.snowF : here.snow;
  const ashy = here.ash > 0.05 && here.ash > effRate;
  // Live turbulent gust wave & physical wind feel (spindrift, streaks, player shove, camera buffet)
  liveWind = liveWindGust(here.u, here.v, here.speed, here.gust || 1.3, realT);
  windFeel = computeWindFeel({
    windU: liveWind.u, windV: liveWind.v, liveSpeed: liveWind.speed, gustPulse: liveWind.pulse,
    shelter: ctx.shelter || 0, underwater: !!ctx.underwater, alt,
  });
  const shape = terrain.shape;
  const moHere = shape && shape.moisture ? shape.moisture(U.x, U.y, U.z) : 0.5;
  const snowyGround = (here.T < 2.2) || (surface.snow > 0.22);
  const dustyGround = !snowyGround && (moHere < 0.36 || gH > 1800 || ashy);
  fx.flash = precip.update(
    dt, realT, ashy ? here.ash : effRate, ashy ? 1 : effSnow,
    liveWind.u, liveWind.v, U, N, E, light, here.thunderHere, groundNear,
    { driftIntensity: windFeel.driftIntensity, streakIntensity: windFeel.streakIntensity, snowy: snowyGround, dusty: dustyGround },
  );
  // Step live surface wetness, gathering rain puddles, and fallen snow accumulation
  const rainMm = effRate * (1 - effSnow);
  const snowMm = effRate * effSnow;
  if (!surface.inited && !ov) {
    surface.inited = true;
    if (rainMm > 0.15) {
      surface.wet = clamp(0.25 + rainMm * 0.08, 0, 0.92);
      surface.puddle = clamp((rainMm - 0.4) * 0.06, 0, 0.75);
    }
    if (snowMm > 0.1) surface.snow = clamp(0.18 + snowMm * 0.09, 0, 0.85);
  }
  if (!ov) {
    const dtS = clamp(dt, 0.001, 0.25);
    // Rain wets ground quickly, gathers into puddles more slowly, dries faster in warm sun
    const dryRate = (0.004 + 0.006 * light * clamp((here.T - 5) / 25, 0, 1)) * (1 + 0.08 * here.speed);
    if (rainMm > 0.05) {
      surface.wet = clamp(surface.wet + dtS * (0.018 + 0.012 * Math.min(20, rainMm)), 0, 1);
      if (rainMm > 0.35 && surface.wet > 0.35) {
        surface.puddle = clamp(surface.puddle + dtS * (0.005 + 0.004 * Math.min(20, rainMm)), 0, 1);
      }
    } else {
      surface.puddle = clamp(surface.puddle - dtS * dryRate * 0.8, 0, 1);
      surface.wet = clamp(surface.wet - dtS * dryRate * (surface.puddle > 0.05 ? 0.2 : 1.0), 0, 1);
    }
    surface.rain = clamp(rainMm / 8.0, 0, 1);
    // Snow piles up while falling and melts back when warm or rained on
    if (snowMm > 0.05) {
      surface.snow = clamp(surface.snow + dtS * (0.007 + 0.006 * Math.min(15, snowMm)), 0, 1);
    } else if (here.T > 0.5 || rainMm > 0.2) {
      const melt = (Math.max(0, here.T) * 0.0012 + rainMm * 0.004) * (0.6 + 0.8 * light);
      surface.snow = clamp(surface.snow - dtS * melt, 0, 1);
    }
  } else {
    surface.wet = clamp(ov.wet ?? surface.wet, 0, 1);
    surface.puddle = clamp(ov.puddle ?? surface.puddle, 0, 1);
    surface.snow = clamp(ov.snow ?? surface.snow, 0, 1);
    surface.rain = clamp(ov.rain ?? surface.rain, 0, 1);
  }
  if (looks.atmosphere && looks.atmosphere.weather) {
    looks.atmosphere.weather[0] = surface.wet;
    looks.atmosphere.weather[1] = surface.puddle;
    looks.atmosphere.weather[2] = surface.snow;
    looks.atmosphere.weather[3] = surface.rain;
  }
  if (W.geysers) {
    W.geysers.update({
      map: W.map, seed: SEED, pos, U, N, E, dt, realT, alt,
      windU: here.u, windV: here.v, sunCol: sun.color, lightF: light,
      geothermalC: here.geothermalC || 0, vent: here.vent || 0,
      heightFn: (ux, uy, uz) => terrain.groundHeight(ux, uy, uz),
      viewportH: renderer.domElement.clientHeight || 800,
    });
  }

  // ---------- what the look code's light and fog get from us ----------
  const near = 1 - sstep(3000, 25000, alt);
  const skyCover = clamp(here.sLow + here.sCu * 0.6 + here.sMid * 0.7 + 0.2 * here.sHigh, 0, 1);
  // visibility: rain, snow, mist, being inside a cloud
  let inCloud = 0;
  for (let k = 0; k < 2; k++) if (Math.abs(camR - R - clouds.shellHeight(k, U.x, U.y, U.z)) < 250) inCloud = Math.max(inCloud, clouds.density(k, U.x, U.y, U.z).dens * (k ? 0.8 : 1));
  let vis = 60000;
  if (groundNear) {
    if (here.rate > 0.03) vis = Math.min(vis, here.snow > 0.5 ? 9000 / (1 + here.rate * 2.5) : 25000 / (1 + here.rate * 0.6));
    if (here.ash > 0.05) vis = Math.min(vis, 3000 / (1 + here.ash * 2));
    const mist = here.fog * (1 - sstep(300, 1500, alt));
    if (mist > 0.05) vis = Math.min(vis, 200 + 3000 * (1 - mist));
    // Blowing ground snow / dust haze in gale & violent storm winds
    if (windFeel.driftIntensity > 0.3) {
      const blowVis = snowyGround ? (950 + 3200 * (1 - windFeel.driftIntensity)) : (2400 + 5000 * (1 - windFeel.driftIntensity));
      vis = Math.min(vis, blowVis);
    }
  }
  if (inCloud > 0.2) vis = Math.min(vis, 60 + 400 * (1 - inCloud));
  fx.fog = vis < 59000 ? 2 / vis : 0;
  fx.sky = near * skyCover;
  fx.near = near;
  fx.light = light;
  fx.thunder = here.thunderHere;
}

// ---------- the sky: giant, rings, eclipse, aurora (also with weather=off) ----------
function skyFrame(scene, pos, U, sunDir, gH, wl) {
  if (!SKY) SKY = { giant: new Giant(scene), aurora: new Aurora(scene, SEED) };
  const s = skyState, t = clock.t;
  s.t = t; s.pos.x = pos.x; s.pos.y = pos.y; s.pos.z = pos.z; s.up.copy(U);
  s.sun[0] = sunDir.x; s.sun[1] = sunDir.y; s.sun[2] = sunDir.z;
  giantDir(pos, s.giant); s.giantDist = giantDistance(pos);
  ringState(t, s.ring);
  s.eclipse = eclipseAt(pos, t);
  s.phase = giantPhase(t, s.sun);
  s.light = lightAt(pos, t);
  s.watched = s.light.watched;
  const camR = pos.length(), alt = camR - R - Math.max(gH, wl);
  s.day = sstep(-0.12, 0.15, U.dot(sunDir)) * (1 - s.eclipse);
  s.air = 1 - sstep(2e4, 1.2e5, alt);
  s.realT = performance.now() / 1000;
  s.giantVisible = camR - R > 60e3 || s.watched > 0;
  s.aurora = Math.max(auroraAt(U.x, U.y, U.z, t, U.dot(sunDir), s.eclipse, SEED), auroraBoost);
  fx.aurora = s.aurora;
  if (!s.next || t > s.next.end) s.next = nextEclipse(t);
  SKY.giant.update(s);
  SKY.aurora.update(s, R);
}

function dirV(latD, lonD, angR) {
  const la = latD * D2R, lo = lonD * D2R;
  return new THREE.Vector4(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo), angR);
}

// just before drawing: our weather on top of the look code's light; just after: theirs back
function installEffects(scene, sun, hemi) {
  if (scene.userData.weatherFx) return;
  scene.userData.weatherFx = true;
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  scene.onBeforeRender = function (...a) {
    before.apply(this, a);
    saved.sun = sun.intensity; saved.hemi = hemi.intensity;
    if (scene.fog) { saved.fogD = scene.fog.density; saved.fogC.copy(scene.fog.color); }
    saved.hasBg = !!(scene.background && scene.background.isColor);
    if (saved.hasBg) saved.bg.copy(scene.background);
    // the aurora's own faint light on the land (its colour is in the sky itself)
    hemi.intensity += 0.0025 * fx.aurora;
    if (!W || W.spinning) return;
    const n = fx.near;
    sun.intensity *= 1 - n * 0.85 * fx.shade;
    hemi.intensity = hemi.intensity * (1 - 0.45 * fx.sky) + fx.flash * 2.5;
    // rain, snow and mist: three.js fog on top of the look code's haze (not under water,
    // where the look code has its own fog). Its colour: the haze colour, greyed
    // by cloud, dimmed at night, as sRGB.
    if (scene.fog && scene.fog.isFogExp2 && saved.fogD < 0.01 && fx.fog > 0) {
      scene.fog.density = Math.sqrt(scene.fog.density ** 2 + (fx.fog * n) ** 2);
      const c = (looks.atmosphere && looks.atmosphere.c) || HAZE0, k = fx.light * (1 - 0.45 * fx.sky) + 0.01;
      const lum = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
      const g = (x) => Math.pow(clamp((x + (lum - x) * 0.7 * fx.sky) * k * 1.1, 0, 1), 1 / 2.2);
      scene.fog.color.setRGB(g(c[0]), g(c[1]), g(c[2]));
      if (fx.flash > 0) scene.fog.color.lerp(gray.setRGB(0.75, 0.78, 0.85), fx.flash * 0.6);
    }
  };
  scene.onAfterRender = function (...a) {
    after.apply(this, a);
    sun.intensity = saved.sun; hemi.intensity = saved.hemi;
    if (scene.fog) { scene.fog.density = saved.fogD; scene.fog.color.copy(saved.fogC); }
    if (saved.hasBg && scene.background && scene.background.isColor) scene.background.copy(saved.bg);
  };
}

// ---------- one line for the HUD ----------
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const BEAUFORT = [[0.5, 'calm'], [1.5, 'light air'], [3.3, 'light breeze'], [5.5, 'gentle breeze'], [7.9, 'moderate breeze'], [10.7, 'fresh breeze'], [13.8, 'strong breeze'], [17.1, 'near gale'], [20.7, 'gale'], [24.4, 'strong gale'], [28.4, 'storm'], [32.6, 'violent storm'], [1e9, 'hurricane-force']];
export function weatherHud() {
  if (!clock) return '';
  const lat = camLat;
  const date = dateWords(clock.t, lat).text;
  if (OFF) return `<span class="dim">${date} · weather off</span><br>` + skyHud();
  if (!W || W.spinning || !here) return `${date}<br><span class="dim">weather: working out the skies…</span><br>`;
  const L = here, sg = lat >= 0 ? 1 : -1;
  const season = [];
  if (L.mon > 0.3) {
    const ws = warmSeason(clock.t, sg);
    season.push(ws > 0.25 ? 'monsoon rains' : ws < -0.25 ? 'dry monsoon season' : 'monsoon turning');
  }
  const tySeason = clamp((warmSeason(clock.t, sg, true) - 0.1) / 0.7, 0, 1);
  if (L.cyc > 0.3 && tySeason > 0.05) season.push(tySeason > 0.6 ? 'height of the typhoon season' : 'typhoon season');
  if (L.typhoon && L.typhoonDist < 2500e3) {
    const s = L.typhoon, b = bearing(lat, L.lon, s.lat, s.lon);
    season.push(`<b>typhoon ${s.name}</b> ${(L.typhoonDist / 1000).toFixed(0)} km ${COMPASS[Math.round(b / 45) % 8]}, ${(s.v * 3.6).toFixed(0)} km/h`);
  }
  // wind: where it blows from
  const from = (Math.atan2(-L.u, -L.v) / D2R + 360) % 360;
  const kmh = L.speed * 3.6, bf = BEAUFORT.find(([v]) => L.speed < v)[1];
  const wind = L.speed < 0.5 ? 'calm' : `wind from the ${COMPASS[Math.round(from / 45) % 8]} ${kmh.toFixed(0)} km/h, gusts ${(kmh * L.gust).toFixed(0)} (${bf})`;
  // sky
  const tot = 1 - (1 - L.sLow) * (1 - 0.8 * L.sMid) * (1 - 0.5 * L.sHigh) * (1 - L.sCu);
  let sky = tot < 0.1 ? 'clear' : tot < 0.3 ? 'a few clouds' : tot < 0.6 ? 'partly cloudy' : tot < 0.85 ? 'mostly cloudy' : 'overcast';
  const kind = L.thunder > 0.3 && L.sCu > 0.1 ? 'thunderheads' : L.sCu > 0.3 ? 'cumulus' : L.sLow >= L.sMid && L.sLow > 0.2 ? 'stratus' : L.sMid > 0.2 ? 'altostratus' : L.sHigh > 0.2 ? 'cirrus' : '';
  if (kind && tot >= 0.1) sky += `, ${kind}`;
  if (L.under > 0.4 && L.alt < 30000) sky += ', clouds below';
  if (L.fog > 0.5 && L.alt < 1500) sky = 'fog';
  // rain or snow
  const r = L.rate;
  let fall = 'dry';
  if (r > 0.03) {
    if (L.snow > 0.7) fall = r < 0.5 ? 'snow flurries' : r < 2 ? 'snow' : L.speed > 15 ? 'blizzard' : 'heavy snow';
    else if (L.snow > 0.3) fall = 'sleet';
    else fall = r < 0.3 ? 'drizzle' : r < 2.5 ? 'light rain' : r < 8 ? 'rain' : r < 30 ? 'heavy rain' : 'downpour';
    fall += ` ${r < 1 ? r.toFixed(1) : r.toFixed(0)} mm/h`;
  }
  if (L.thunderHere > 0.15) fall += ' · thunder';
  if (L.eclipseCoolingC > 0.3) fall += ` · eclipse chill −${L.eclipseCoolingC.toFixed(1)} °C`;
  if (L.geothermalC > 0.5) fall += ` · warm ground (${L.geothermalWm2.toFixed(0)} W/m²${L.vent > 0.1 ? ', vents' : ''})`;
  if (surface.snow > 0.08) fall += ` · fresh snow ${(surface.snow * 28).toFixed(0)} cm`;
  else if (surface.puddle > 0.12) fall += ' · rain puddles';
  if (L.ice) fall += ' · sea ice';
  if (L.ash > 0.05) fall = `ash fall ${L.ash.toFixed(1)} mm/h` + (r > 0.03 ? ' · ' + fall : '');
  const where = L.alt > 30000 ? 'Below: ' : '';
  let seaW = '';
  if (L.tideAmp > 0 && L.alt < 30000) seaW = ` · tide ${L.tide + L.surge >= 0 ? '+' : ''}${(L.tide + L.surge).toFixed(1)} m ${L.tideRising ? 'rising' : 'falling'}${L.surge > 0.3 ? ` (storm surge ${L.surge.toFixed(1)} m)` : ''}${L.waves > 0.2 ? `, waves ${L.waves.toFixed(1)} m` : ''}`;
  return `${date}${season.length ? ' · ' + season.join(' · ') : ''}<br>` +
    `${where}${L.T.toFixed(0)} °C · ${wind} · ${sky} · ${fall} · ${L.p.toFixed(0)} hPa${seaW}<br>` + skyHud();
}
function bearing(la1, lo1, la2, lo2) {
  const a = la1 * D2R, b = la2 * D2R, dl = (lo2 - lo1) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / D2R + 360) % 360;
}
// one line about the sky: the giant, the rings, the next blood-eclipse, the aurora
function skyHud() {
  const s = skyState;
  if (!s.light) return '';
  const parts = [];
  if (s.watched > 0) {
    parts.push(`the giant ${Math.round(s.phase * 100)}% lit, rings ${Math.abs(s.ring.open / D2R).toFixed(0)}° open`);
  } else parts.push('Far Side: the giant is never seen here');
  if (s.eclipse > 0) parts.push(`<b>blood-eclipse</b> ${s.eclipse >= 0.999 ? 'total' : Math.round(s.eclipse * 100) + '%'}`);
  else if (s.next) { const h = s.next.start - s.t; parts.push(`next blood-eclipse in ${h < 1 ? Math.round(h * 60) + ' min' : h < 72 ? h.toFixed(1) + ' h' : (h / DAY_HOURS).toFixed(0) + ' days'}`); }
  else parts.push('no blood-eclipses this season');
  if (s.aurora > 0.08) parts.push(`aurora ${s.aurora > 0.6 ? 'blazing' : s.aurora > 0.3 ? 'bright' : 'faint'}`);
  const lux = s.light.sunLux + s.light.giantLux;
  parts.push(`${lux < 1 ? lux.toFixed(2) : lux < 100 ? lux.toFixed(0) : Math.round(lux / 100) * 100} lux`);
  return `<span class="dim">${parts.join(' · ')}</span><br>`;
}

// ---------- queries for other code (WEATHER.md, SKY + WEATHER handoff contract) ----------
// Everything about the air, sea and sky at a place (pos: metres from the moon's
// centre). No side effects; before the weather is ready it answers from the sky alone.
export function sampleLocalEnvironment(pos, t = clock ? clock.t : 0) {
  const r = Math.hypot(pos.x, pos.y, pos.z) || 1, x = pos.x / r, y = pos.y / r, z = pos.z / r;
  const lat = Math.asin(clamp(y, -1, 1)) / D2R, lon = Math.atan2(z, x) / D2R;
  const light = lightAt(pos, t);
  const sd = light.sunUp;
  const out = { t, lat, lon, temperature: null, wind: { u: 0, v: 0, speed: 0, gust: 0, fromDeg: 0 }, precip: { type: 'none', rate: 0 },
    visibility: 60000, cloud: { low: 0, cumulus: 0, mid: 0, high: 0 }, pressure: 1013, waveHeight: 0, tideLevel: 0,
    aurora: auroraAt(x, y, z, t, sd, light.eclipse, SEED), eclipse: light.eclipse, giantPhase: giantPhase(t),
    watched: light.watched, sunLux: light.sunLux, giantLux: light.giantLux,
    // heat from outside the sun (heat.js, WEATHER.md): C an eclipse takes off now,
    // tidal heat from below (W/m2), the giant's infrared + reflected light (W/m2)
    eclipseCoolingC: 0, geothermalWm2: 0, geothermalC: 0, giantHeatWm2: giantHeatWm2(x, y, z, t), giantHeatC: 0 };
  const map = TERRAIN && TERRAIN.map, hf = map && (map.tidal || map.tidalHeat || map.heat);
  out.geothermalWm2 = hf ? sampleMap(map, hf, x, y, z) : tidalProxy(x, y, z);
  out.geothermalC = geothermalC(out.geothermalWm2);
  if (!W || W.spinning) return out;
  const m = W.model;
  let gH = 0, wl = 0;
  if (TERRAIN && TERRAIN.groundWater) { const g = [0, 0]; TERRAIN.groundWater(x, y, z, g); gH = g[0]; wl = g[1]; }
  const sea = wl > gH + 0.5, alt = Math.max(0, r - R - Math.max(gH, wl));
  const L = m.local(lat, lon, Math.max(0, gH) + alt, sea, t);
  const gust = (1.3 + 0.3 * Math.min(1, L.cCu + L.speed / 25) + L.eclipseGust) * L.speed;
  out.temperature = L.T;
  out.eclipseCoolingC = L.eclipseCoolingC; out.geothermalWm2 = L.geothermalWm2; out.geothermalC = L.geothermalC;
  out.giantHeatWm2 = L.giantHeatWm2; out.giantHeatC = L.giantHeatC;
  out.wind = { u: L.u, v: L.v, speed: L.speed, gust, fromDeg: (Math.atan2(-L.u, -L.v) / D2R + 360) % 360 };
  out.cloud = { low: L.cLow, cumulus: L.cCu, mid: L.cMid, high: L.cHigh };
  out.pressure = L.p;
  const rain = L.prS + L.prC, ash = W.events.ashAt(x, y, z, (la, lo) => [m.sample(m.um, la, lo), m.sample(m.vm, la, lo)]);
  out.precip = ash > 0.05 && ash > rain ? { type: 'ash', rate: ash } : rain > 0.03 ? { type: L.snow > 0.7 ? 'snow' : L.snow > 0.3 ? 'sleet' : 'rain', rate: rain } : { type: 'none', rate: 0 };
  let vis = 60000;
  if (rain > 0.03) vis = Math.min(vis, L.snow > 0.5 ? 9000 / (1 + rain * 2.5) : 25000 / (1 + rain * 0.6));
  if (L.fog > 0.05 && alt < 1500) vis = Math.min(vis, 200 + 3000 * (1 - L.fog));
  if (ash > 0.05) vis = Math.min(vis, 3000 / (1 + ash * 2));
  out.visibility = vis;
  out.waveHeight = sea ? W.tides.waves(x, y, z, L) : 0;
  out.tideLevel = W.tides.level(x, y, z, t) + W.tides.surge(x, y, z, L);
  return out;
}
// The water level's offset from mean sea level (m: tide + storm surge) at a unit
// direction, now. Cheap enough for many calls a frame (the water meshes' hook).
export function waterOffset(x, y, z) {
  if (!W || !clock) return 0;
  const m = W.model, la = Math.asin(clamp(y, -1, 1)) / D2R, lo = Math.atan2(z, x) / D2R;
  const w = { p: 1013 + m.sample(m.p, la, lo) + m.sample(m.pTy, la, lo), u: m.sample(m.u, la, lo), v: m.sample(m.v, la, lo) };
  return W.tides.level(x, y, z, clock.t) + W.tides.surge(x, y, z, w);
}
// Listen for 'eclipse', 'cyclone', 'seismic', 'volcanic' (or '*'). Returns a function that stops listening.
export function onEnvironmentEvent(type, fn) {
  if (W && W.events) return W.events.on(type, fn);
  const entry = [type, fn]; pendingListeners.push(entry);
  return () => { const i = pendingListeners.indexOf(entry); if (i >= 0) pendingListeners.splice(i, 1); };
}
window.__env = sampleLocalEnvironment;
window.__sky = () => ({ ...skyState, light: skyState.light && { ...skyState.light }, auroraActivity: auroraActivity(skyState.t, SEED), events: W && W.events ? W.events.recent.slice() : [], eruptions: W && W.events ? W.events.eruptions.length : 0 });
window.__onEnvironmentEvent = onEnvironmentEvent;

// for tests and later code (the game can ask what the weather is anywhere)
export function weatherState() { return { clock: clock && clock.t, model: W && W.model, here, W, fx, surface, liveWind, windFeel, weatherOv, auroraBoost }; }
window.__weather = weatherState;
window.__setWeatherPreset = setWeatherPreset;
window.__triggerQuake = triggerQuake;
void YEAR_HOURS;
