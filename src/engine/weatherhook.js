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
// The date comes from the address: #day=30 (day 1 to 81 of the year) and
// optionally year=2. weather=off turns all of this off.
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
let fx = { shade: 0, sky: 0, fog: 0, flash: 0, near: 0, light: 1 };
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
  if (OFF || !terrain.ready || !terrain.map) return;

  // ---------- start (again, for a new seed) ----------
  if (!W || W.map !== terrain.map) {
    if (W) { for (const m of W.clouds.meshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } }
    const map = terrain.map;
    const heightAt = (x, y, z) => { const l = Math.hypot(x, y, z); return sampleMap(map, map.height, x / l, y / l, z / l); };
    const model = new WeatherModel(map, terrain.shape, R, terrain.seed || hp.get('seed') || 'Talveno', W ? clock.t : clock.t0);
    W = { model, map, heightAt, clouds: new Clouds(scene, R, heightAt), precip: W ? W.precip : new Precip(scene), busy: model.spinUp(), spinning: true, tA: clock.t, tB: clock.t };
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
  for (const m of clouds.meshes) m.visible = !W.spinning;
  if (W.spinning) return;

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
  tmpV.copy(pos).negate();
  clouds.update(tmpV, camR, sunDir, clock.t, realT, blend, storms, fx.flash, camera, renderer);

  // ---------- the weather right here ----------
  const lat = Math.asin(clamp(U.y, -1, 1)) / D2R, lon = Math.atan2(U.z, U.x) / D2R;
  const alt = camR - R - Math.max(gH, wl);
  const sea = wl > gH + 0.5;
  if (!here || ctx.frameNo % 6 === 0) {
    const L = model.local(lat, lon, Math.max(0, gH), sea);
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
    L.gust = 1.3 + 0.3 * Math.min(1, L.cCu + L.speed / 25);
    L.lat = lat; L.lon = lon; L.alt = alt;
    here = L;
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
    fx.shade = block;
  } else if (camR >= R + SHELLS[2].h + 4000) fx.shade = 0;

  // ---------- rain, snow, lightning ----------
  const light = sstep(-0.1, 0.2, U.dot(sunDir));
  const groundNear = alt < 2500 && below;
  fx.flash = precip.update(dt, realT, here.rate, here.snow, here.u, here.v, U, N, E, light, here.thunderHere, groundNear);

  // ---------- what the look code's light and fog get from us ----------
  const near = 1 - sstep(3000, 25000, alt);
  const skyCover = clamp(here.sLow + here.sCu * 0.6 + here.sMid * 0.7 + 0.2 * here.sHigh, 0, 1);
  // visibility: rain, snow, mist, being inside a cloud
  let inCloud = 0;
  for (let k = 0; k < 2; k++) if (Math.abs(camR - R - clouds.shellHeight(k, U.x, U.y, U.z)) < 250) inCloud = Math.max(inCloud, clouds.density(k, U.x, U.y, U.z).dens * (k ? 0.8 : 1));
  let vis = 60000;
  if (groundNear) {
    if (here.rate > 0.03) vis = Math.min(vis, here.snow > 0.5 ? 9000 / (1 + here.rate * 2.5) : 25000 / (1 + here.rate * 0.6));
    const mist = here.fog * (1 - sstep(300, 1500, alt));
    if (mist > 0.05) vis = Math.min(vis, 200 + 3000 * (1 - mist));
  }
  if (inCloud > 0.2) vis = Math.min(vis, 60 + 400 * (1 - inCloud));
  fx.fog = vis < 59000 ? 2 / vis : 0;
  fx.sky = near * skyCover;
  fx.near = near;
  fx.light = light;
  fx.thunder = here.thunderHere;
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
  if (OFF) return `<span class="dim">${date} · weather off</span><br>`;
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
  if (L.ice) fall += ' · sea ice';
  const where = L.alt > 30000 ? 'Below: ' : '';
  return `${date}${season.length ? ' · ' + season.join(' · ') : ''}<br>` +
    `${where}${L.T.toFixed(0)} °C · ${wind} · ${sky} · ${fall} · ${L.p.toFixed(0)} hPa<br>`;
}
function bearing(la1, lo1, la2, lo2) {
  const a = la1 * D2R, b = la2 * D2R, dl = (lo2 - lo1) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / D2R + 360) % 360;
}
// for tests and later code (the game can ask what the weather is anywhere)
export function weatherState() { return { clock: clock && clock.t, model: W && W.model, here, W, fx }; }
window.__weather = weatherState;
void YEAR_HOURS;
