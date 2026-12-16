// The weather of the whole moon (milestone 4), on a coarse grid that steps
// forward one game hour at a time.
//
// Nothing here is scripted for a place: the world map made from the seed
// (land and sea, mountains, wet and dry ground, where the monsoon and the
// typhoon belts fall) and the sun's yearly path decide what happens where.
//
// The grid: 128 x 64 cells of latitude and longitude (about 250 km). Each
// cell has the ground under it, from the world map, and three layers of air:
//   low    - the air we live in, up to about 1.5 km: wind, warmth, water
//   middle - around 5 km: the wind that steers storms, altostratus clouds
//   high   - around 9 km: the jet stream and cirrus
//
// Each hour:
// 1. The sun and the season set the ground's temperature (seasons.js). Sea
//    ice forms where the sea gets cold enough.
// 2. Air pressure: the belts of the planet's circulation (a low along the
//    thermal equator, highs near 36°, lows near 63°, highs at the poles; they
//    follow the sun north and south), plus continents warmer than the sea
//    making lows in summer and colder ones making highs in winter (that is
//    what drives the monsoons), plus the travelling lows and highs and the
//    typhoons.
// 3. Wind blows from high to low pressure, turned by the moon's spin (to the
//    right in the north, to the left in the south) and slowed and turned
//    less by friction over rough land. Higher up, the contrast between warm
//    and cold air adds the westerly jet stream.
// 4. The air carries its warmth and its water along with the wind. Sea and
//    wet land evaporate water. Where air converges, climbs a mountain, or
//    warm air slides over cold air (a front), it rises, cools, makes clouds
//    and rain. Where it sinks (highs, the lee of mountains) it dries and
//    warms. Warm, wet air under cooler air bubbles up into cumulus and, if
//    strong, thunderstorms.
// 5. Rain falling into dry air partly evaporates on the way down (virga).
// 6. The lows travel with the middle wind and fill up; new ones form where
//    cold and warm air meet most sharply. Typhoons are born over the warmest
//    water of the map's typhoon belt in the warm season, move west with the
//    trade winds, curve poleward and then east with the westerlies, and die
//    over land or cool sea, or turn into an ordinary storm in the westerlies.
//
// The hour's work is cut into small slices (stepper()), done over several
// frames so the picture never stutters.

import { hashString, mulberry32 } from '../noise.js';
import { sampleMap } from './tectonics.js';
import { declination, lagged, dailySun, meanTemp, seaTemp, seaAirTemp, seaFrozen, swing, SWING_LAG, LAPSE, warmSeason, landAnom, seaAnom } from './seasons.js';
import { DAY_HOURS } from '../environment.js';
import { eclipseAt, sunDir } from './sky.js';
import {
  eclipseResponse, eclipseCoolingC, eclipseCoolingAmp, ECL_TAU_LAND, ECL_TAU_SEA,
  giantExposure, giantHeatFrom, giantHeatC, tidalProxy, geothermalC, steamFog, snowKeep,
  FRICTION_SEA, FRICTION_LAND, crossIsobarAngle,
} from './heat.js';

// Heat from outside the sun (heat.js; WEATHER.md, "Heat from outside the sun"):
// - Blood-eclipses (sky.js): the giant hides the sun from the whole lit Watched
//   side for about 3 h. The ground there cools (dry land most, the sea least)
//   with a lag: it builds while the eclipse lasts and fades after it (land
//   e-folds in 0.75 h, the sea in 2.5 h). The cooled air sinks and spreads, and
//   the wind rises.
// - The giant's glow: its infrared and reflected light warm the Watched side,
//   most at Watched midnight when its face is full; nothing on the Far Side.
// - Tidal heat from below: the map's `tidal` layer (W/m2) or the analytic proxy;
//   a `vent` layer (0..1) if the map has one. Warmer air, less snow, steam fog.
// The lagged darkness for land (0..1), seen from the moon's centre.
export function eclipseDark(t) { return eclipseResponse(t, ECL_TAU_LAND); }
// how much an eclipse cools a place (degrees C at full darkness, the sun overhead)
export function eclipseCooling(land, wet, cloud) { const a = eclipseCoolingAmp(land, wet, cloud); return land * a.land + (1 - land) * a.sea; }

export const NX = 128, NY = 64, NC = NX * NY;
const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// water the air can hold (g/kg) at a temperature (°C), near sea-level pressure
export const qsat = (T) => 3.75 * Math.exp((17.67 * T) / (T + 243.5));
// cloud cover from how close a layer is to full (Sundqvist)
const sund = (rh, rc) => (rh <= rc ? 0 : 1 - Math.sqrt(Math.max(0, 1 - rh) / (1 - rc)));
// kg of air per m2 in each layer (pressure thickness / gravity): 1 g/kg rained
// out of a layer gives this many mm of rain
const MM0 = 1.96, MM1 = 5.2, MM2 = 3.9;
const M01 = 150 / 400, M12 = 400 / 300, M02 = 150 / 300;

const LAT = new Float64Array(NY), SL = new Float64Array(NY), CL = new Float64Array(NY), LON = new Float64Array(NX);
for (let j = 0; j < NY; j++) { LAT[j] = -90 + ((j + 0.5) * 180) / NY; SL[j] = Math.sin(LAT[j] * D2R); CL[j] = Math.cos(LAT[j] * D2R); }
for (let i = 0; i < NX; i++) LON[i] = -180 + ((i + 0.5) * 360) / NX;
const F = () => new Float32Array(NC);

export class WeatherModel {
  constructor(map, shape, R, seed, tHours) {
    this.R = R;
    this.t = tHours;
    this.rnd = mulberry32(hashString(`${seed}:weather:${Math.floor(tHours)}`));
    // the ground under each cell
    this.land = F(); this.hgt = F(); this.wet = F(); this.mon = F(); this.cyc = F(); this.inland = F(); this.landS = F();
    // the air
    this.Ta = F(); this.q0 = F(); this.q1 = F(); this.q2 = F();
    // worked out each hour
    this.Ts = F(); this.Tnow = F(); this.p = F(); this.pTy = F(); this.ice = F();
    this.u = F(); this.v = F(); this.um = F(); this.vm = F(); this.uh = F(); this.vh = F();
    this.div = F(); this.lift = F();
    this.cLow = F(); this.cCu = F(); this.cMid = F(); this.cHigh = F();
    this.prS = F(); this.prC = F(); this.thunder = F(); this.fog = F();
    this.tmp = F(); this.contrast = F();
    this.eCool = F(); this.geo = F();   // eclipse cooling now (C); heat from below (C)
    this.geoW = F(); this.vent = F();   // heat from below (W/m2); vents (0..1)
    this.gExp = F(); this.gHeat = F();  // how much the giant stands in the sky (0..1); its heat now (W/m2)
    this.dx = new Float32Array(NC); this.dy = new Float32Array(NC); // departure points
    this.lows = []; this.typhoons = [];
    this.version = 0;
    this.groundFromMap(map, shape);
    this.init();
  }

  // ---------- the ground, from the world map ----------
  groundFromMap(map, shape) {
    const zero = new Float32Array(map.n);
    const fOcean = map.ocean, fH = map.height, fMon = map.monsoon || zero, fCyc = map.cyclone || zero;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      let sea = 0, h = 0, w = 0, mo = 0, cy = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const la = (LAT[j] + ((a - 1) * 180) / NY / 3) * D2R, lo = (LON[i] + ((b - 1) * 360) / NX / 3) * D2R;
        const x = Math.cos(la) * Math.cos(lo), y = Math.sin(la), z = Math.cos(la) * Math.sin(lo);
        sea += sampleMap(map, fOcean, x, y, z);
        h += Math.max(0, sampleMap(map, fH, x, y, z));
        w += shape ? shape.moisture(x, y, z) : 0.5;
        mo += sampleMap(map, fMon, x, y, z);
        cy += sampleMap(map, fCyc, x, y, z);
      }
      this.land[c] = 1 - sea / 9; this.hgt[c] = h / 9; this.wet[c] = w / 9; this.mon[c] = mo / 9; this.cyc[c] = cy / 9;
    }
    // heat from below: the tectonics' tidal-heating layer (W/m2) when the map has
    // it, else the analytic proxy; vents (0..1) when the map has them
    this.map = map;
    this.heatField = map.tidal || map.tidalHeat || map.heat || null;
    this.ventField = map.vent || map.vents || null;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      let hw = 0, vt = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const la = (LAT[j] + ((a - 1) * 180) / NY / 3) * D2R, lo = (LON[i] + ((b - 1) * 360) / NX / 3) * D2R;
        const x = Math.cos(la) * Math.cos(lo), y = Math.sin(la), z = Math.cos(la) * Math.sin(lo);
        hw += this.heatField ? sampleMap(map, this.heatField, x, y, z) : tidalProxy(x, y, z);
        if (this.ventField) vt += Math.max(0, Math.min(1, sampleMap(map, this.ventField, x, y, z)));
      }
      this.geoW[c] = hw / 9; this.vent[c] = vt / 9;
      this.geo[c] = geothermalC(this.geoW[c], this.vent[c]);
      // the giant never moves in the sky, so how much it stands over a cell never changes
      const la = LAT[j] * D2R, lo = LON[i] * D2R;
      this.gExp[c] = giantExposure(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
    }
    // how far inland: land fraction averaged over about 1,200 km
    this.blur(this.land, this.inland, 1200e3);
    this.blur(this.land, this.landS, 500e3);
    for (let c = 0; c < NC; c++) this.inland[c] = clamp((this.inland[c] - 0.35) / 0.55, 0, 1) * this.land[c];
    // where typhoons can be born: open sea in the map's typhoon belt
    this.birth = [[], []];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i, la = LAT[j];
      if (this.land[c] < 0.1 && this.cyc[c] > 0.6 && Math.abs(la) >= 6 && Math.abs(la) <= 24) this.birth[la > 0 ? 0 : 1].push(c);
    }
  }

  blur(src, dst, radius) {
    const rr = radius / this.R;
    const dj = Math.ceil((rr / D2R) / (180 / NY));
    for (let j = 0; j < NY; j++) {
      const di = Math.min(NX / 2, Math.ceil(dj / Math.max(0.05, CL[j])));
      for (let i = 0; i < NX; i++) {
        let s = 0, n = 0;
        for (let b = -dj; b <= dj; b++) {
          const jj = j + b; if (jj < 0 || jj >= NY) continue;
          for (let a = -di; a <= di; a++) {
            const x = ((a * 360) / NX) * CL[j], y = (b * 180) / NY;
            if ((x * x + y * y) * D2R * D2R > rr * rr) continue;
            s += src[jj * NX + ((((i + a) % NX) + NX) % NX)]; n++;
          }
        }
        dst[j * NX + i] = n ? s / n : src[j * NX + i];
      }
    }
  }

  // ---------- start: the air as it usually is, then four days of weather ----------
  init() {
    this.surface();
    for (let c = 0; c < NC; c++) {
      this.Ta[c] = this.Ts[c];
      const rh = 0.85 - 0.45 * this.land[c] * (1 - this.wet[c]);
      this.q0[c] = rh * qsat(this.Ta[c] - 4);
      this.q1[c] = 0.45 * qsat(this.Ta[c] - 25) * 1.8;
      this.q2[c] = 0.4 * qsat(this.Ta[c] - 47) * 3.2;
    }
    // storms already under way
    for (const sg of [1, -1]) {
      for (let k = 0; k < 6; k++) this.spawnLow(sg, true);
      for (let k = 0; k < 3; k++) this.spawnHigh(sg, true);
      const sf = clamp((warmSeason(this.t, sg, true) - 0.1) / 0.7, 0, 1);
      const n = Math.floor(this.rnd() + 2.4 * sf);
      for (let k = 0; k < n; k++) this.spawnTyphoon(sg, 10 + this.rnd() * 60);
    }
  }
  // Run the weather for four days before showing it, so fronts and cloud
  // bands have formed (in slices, like stepper()); it ends at the start time.
  *spinUp() {
    const t0 = this.t;
    this.t -= 96;
    for (let k = 0; k < 32; k++) yield* this.stepper(3);
    this.t = t0;
  }

  // one whole step at once (tests)
  step(dtH = 1) { const g = this.stepper(dtH); while (!g.next().done); }
  spinUpNow() { const g = this.spinUp(); while (!g.next().done); }

  // one step in slices: call next() once a frame until done
  *stepper(dtH = 1) {
    this.t += dtH;
    this.surface(); this.systems(dtH); yield;
    this.pressure(); yield;
    this.winds(); yield;
    const dt = dtH * 3600;
    this.departures(this.u, this.v, dt); this.advect(this.Ta); yield;
    this.advect(this.q0); yield;
    this.departures(this.um, this.vm, dt); this.advect(this.q1); yield;
    this.departures(this.uh, this.vh, dt); this.advect(this.q2); yield;
    for (let j = 0; j < NY; j += 8) { this.physics(dtH, j, j + 8); yield; }
    this.storms();
    this.version++;
  }

  // ---------- 1. the ground's temperature now ----------
  surface() {
    const t = this.t, lag = lagged(t), dec = declination(t);
    // the sun is overhead at longitude 0 at hour 54 of each day
    const hour = ((t % DAY_HOURS) + DAY_HOURS) % DAY_HOURS;
    const lonSun = -((hour / DAY_HOURS) * TAU - Math.PI);
    this.dec = dec; this.lag = lag; this.lonSun = lonSun;
    // the lagged eclipse darkness for land and sea (the whole lit side shares one
    // shadow: parallax across the moon shifts it by only about 5 minutes)
    const eL = eclipseResponse(t, ECL_TAU_LAND), eS = eclipseResponse(t, ECL_TAU_SEA), sd = sunDir(t);
    const E = Math.max(eL, eS);
    this.eclipse = eL; this.eclipseSea = eS;
    for (let j = 0; j < NY; j++) {
      const la = LAT[j];
      const Tm = meanTemp(la), Tsea = seaAirTemp(la, lag), sA = seaAnom(la, lag), frozen = seaFrozen(la, lag) ? 1 : 0;
      const sunUp = dailySun(la, dec) > 1 ? 1 : 0.3; // no daily swing in the polar night
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i, L = this.land[c];
        const lA = landAnom(la, lag, this.inland[c]);
        const gh = this.gExp[c] > 0 ? giantHeatFrom(this.gExp[c], t) : null;
        this.gHeat[c] = gh ? gh.total : 0;
        const Ts = L * (Tm + lA) + (1 - L) * Tsea - LAPSE * this.hgt[c] + this.geo[c] + (gh ? giantHeatC({ ir: gh.ir, refl: 0 }, L) : 0);
        this.Ts[c] = Ts;
        this.ice[c] = frozen * (1 - L);
        const cloud = Math.min(1, this.cLow[c] + 0.5 * this.cMid[c] + this.cCu[c]);
        const cosH = Math.cos(LON[i] * D2R - lonSun - SWING_LAG);
        this.Tnow[c] = Ts + swing(1 - this.wet[c], (1 - L) * (1 - frozen), cloud) * cosH * sunUp + (gh ? giantHeatC({ ir: 0, refl: gh.refl }, L) : 0);
        if (E > 0) {
          const cz = CL[j] * Math.cos(LON[i] * D2R) * sd[0] + SL[j] * sd[1] + CL[j] * Math.sin(LON[i] * D2R) * sd[2];
          const cool = eclipseCoolingC(L, this.wet[c], cloud, cz, eL, eS);
          this.Tnow[c] -= cool; this.eCool[c] = cool;
        } else this.eCool[c] = 0;
        this.contrast[c] = lA - sA; // seasonal land-sea contrast, for the monsoon lows and highs
      }
    }
  }

  // ---------- 2. air pressure ----------
  pressure() {
    const shift = 0.28 * this.lag.land; // the belts follow the sun
    const ex = Math.exp;
    for (let j = 0; j < NY; j++) {
      const ls = LAT[j] - shift, al = Math.abs(ls);
      const base = -6 * ex(-((ls / 9) ** 2)) + 9 * ex(-(((al - 36) / 10) ** 2)) - 11 * ex(-(((al - 63) / 9) ** 2)) + 4 * ex(-(((al - 90) / 12) ** 2));
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i;
        this.p[c] = base - 0.5 * this.landS[c] * this.contrast[c] + 0.35 * this.eCool[c];   // eclipse-cooled air: higher pressure, winds out of it
      }
    }
    this.pTy.fill(0);
    for (const s of this.lows) this.blob(this.p, s.lat, s.lon, s.dp * s.env, s.r);
    for (const s of this.typhoons) this.blob(this.pTy, s.lat, s.lon, -0.9 * s.v, 450e3);
  }
  // add amp * exp(-(d/r)^2) round a point
  blob(f, latD, lonD, amp, r) {
    const R = this.R, sl0 = Math.sin(latD * D2R), cl0 = Math.cos(latD * D2R);
    const ang = (2.2 * r) / R, cosA = Math.cos(ang), angD = ang / D2R;
    const j0 = Math.max(0, Math.floor((latD - angD + 90) / (180 / NY))), j1 = Math.min(NY - 1, Math.ceil((latD + angD + 90) / (180 / NY)));
    const ic = Math.round(((lonD + 180) / 360) * NX - 0.5);
    for (let j = j0; j <= j1; j++) {
      const k = (cosA - SL[j] * sl0) / (CL[j] * cl0 + 1e-9);
      if (k >= 1) continue;
      const half = k <= -1 ? Math.PI : Math.acos(k);
      const n = Math.min(NX / 2, Math.ceil(half / (TAU / NX)) + 1);
      for (let a = -n; a < n; a++) {
        const i = (((ic + a) % NX) + NX) % NX;
        const cosd = SL[j] * sl0 + CL[j] * cl0 * Math.cos((LON[i] - lonD) * D2R);
        if (cosd < cosA) continue;
        const dd = (Math.acos(Math.min(1, cosd)) * R) / r;
        f[j * NX + i] += amp * Math.exp(-dd * dd);
      }
    }
  }

  // ---------- 3. wind ----------
  winds() {
    const R = this.R, dLat = ((180 / NY) * D2R * R) / 1000, dLon = ((360 / NX) * D2R * R) / 1000; // km
    const p = this.p, Ta = this.Ta;
    const ws = [clamp(warmSeason(this.t, 1) * 1.6, -1, 1), clamp(warmSeason(this.t, -1) * 1.6, -1, 1)];
    for (let j = 0; j < NY; j++) {
      const la = LAT[j], sg = la >= 0 ? 1 : -1, cl = Math.max(0.2, CL[j]);
      // the thermal wind only outside the deep tropics, where the spin matters
      const sM = sg * sstep(14, 32, Math.abs(la));
      const polar = Math.min(1, CL[j] * 6);
      const K = 1.25 * polar;
      // how far friction turns the wind across the isobars, from the Coriolis
      // parameter of the moon's real spin (heat.js: 59.9 h sidereal, not 24 h)
      const aSea = crossIsobarAngle(la, FRICTION_SEA), aLand = crossIsobarAngle(la, FRICTION_LAND);
      const caS = Math.cos(aSea), saS = Math.sin(aSea), caL = Math.cos(aLand), saL = Math.sin(aLand);
      const jn = Math.min(NY - 1, j + 1), js = Math.max(0, j - 1), dyk = (jn - js) * dLat;
      const mw = 2.5 * sg * ws[sg > 0 ? 0 : 1];
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i, ie = j * NX + ((i + 1) % NX), iw = j * NX + ((i + NX - 1) % NX);
        // pressure gradient in hPa per 1000 km, pointing to low pressure
        const gx = (-(p[ie] - p[iw]) / (2 * dLon * cl)) * 1000;
        const gy = (-(p[jn * NX + i] - p[js * NX + i]) / dyk) * 1000;
        const geoX = sg * gy, geoY = -sg * gx;
        const L = this.land[c], ca = caS + (caL - caS) * L, sa = saS + (saL - saS) * L;
        // monsoon: wet sea air drawn onto the land in the warm season, dry land air pushed out in the cool one
        this.u[c] = K * (ca * geoX + sa * gx);
        this.v[c] = K * (ca * geoY + sa * gy) + mw * this.mon[c];
        // thermal wind: westerlies grow with height where it is colder toward the pole
        const dTx = ((Ta[ie] - Ta[iw]) / (2 * dLon * cl)) * 1000, dTy = ((Ta[jn * NX + i] - Ta[js * NX + i]) / dyk) * 1000;
        const tx = -sM * dTy, ty = sM * dTx;
        this.um[c] = (0.9 * K * geoX + 1.7 * tx) * polar; this.vm[c] = (0.9 * K * geoY + 1.7 * ty) * polar;
        let uh = 0.6 * K * geoX + 4.2 * tx, vh = 0.6 * K * geoY + 4.2 * ty;
        const sh = Math.hypot(uh, vh); if (sh > 75) { uh *= 75 / sh; vh *= 75 / sh; }
        this.uh[c] = uh * polar; this.vh[c] = vh * polar;
      }
    }
    // typhoon winds (coarse, for carrying the air round)
    for (const s of this.typhoons) this.vortex(s, this.u, this.v, 0.8);
    // divergence of the low wind, 1/s (negative: air piling in, so rising)
    for (let j = 0; j < NY; j++) {
      const cl = Math.max(0.2, CL[j]), dx = (360 / NX) * D2R * R * cl, dy = (180 / NY) * D2R * R;
      const jn = Math.min(NY - 1, j + 1), js = Math.max(0, j - 1), tl = Math.tan(LAT[j] * D2R) / R;
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i;
        const dudx = (this.u[j * NX + ((i + 1) % NX)] - this.u[j * NX + ((i + NX - 1) % NX)]) / (2 * dx);
        const dvdy = (this.v[jn * NX + i] - this.v[js * NX + i]) / ((jn - js) * dy);
        this.div[c] = dudx + dvdy - this.v[c] * tl;
      }
    }
  }
  // a typhoon's wind speed at a distance d (m) from its eye
  static typhoonWind(s, d) {
    const rm = s.rmax * 1000;
    return d < rm ? s.v * (d / rm) : s.v * Math.pow(rm / d, 0.55) * Math.exp(-((d / 900e3) ** 2));
  }
  vortex(s, U, V, k) {
    const R = this.R, reach = 900e3;
    const la0 = s.lat * D2R, lo0 = s.lon * D2R, sg = s.lat >= 0 ? 1 : -1;
    for (let j = 0; j < NY; j++) {
      const la = LAT[j] * D2R;
      if (Math.abs(la - la0) * R > reach) continue;
      for (let i = 0; i < NX; i++) {
        let dlo = LON[i] * D2R - lo0; dlo -= Math.round(dlo / TAU) * TAU;
        const x = dlo * CL[j] * R, y = (la - la0) * R, d = Math.hypot(x, y);
        if (d > reach || d < 1) continue;
        const vt = WeatherModel.typhoonWind(s, d) * k, c = j * NX + i;
        // counter-clockwise in the north, clockwise in the south, spiralling in
        U[c] += vt * ((-sg * y) / d - (0.3 * x) / d);
        V[c] += vt * ((sg * x) / d - (0.3 * y) / d);
      }
    }
  }

  // ---------- 4. carrying things with the wind (semi-Lagrangian) ----------
  departures(U, V, dt) {
    const R = this.R;
    for (let j = 0; j < NY; j++) {
      const cl = Math.max(0.05, CL[j]);
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i;
        let lat = LAT[j] - (V[c] * dt) / R / D2R;
        let lon = LON[i] - (U[c] * dt) / (R * cl) / D2R;
        if (lat > 90) { lat = 180 - lat; lon += 180; } else if (lat < -90) { lat = -180 - lat; lon += 180; }
        this.dx[c] = ((lon + 180) / 360) * NX - 0.5;
        this.dy[c] = clamp(((lat + 90) / 180) * NY - 0.5, 0, NY - 1.0001);
      }
    }
  }
  advect(f) {
    const out = this.tmp, DX = this.dx, DY = this.dy;
    for (let c = 0; c < NC; c++) {
      let x = DX[c] % NX; if (x < 0) x += NX;
      const y = DY[c], i0 = x | 0, i1 = i0 + 1 === NX ? 0 : i0 + 1, tx = x - i0, j0 = y | 0, ty = y - j0;
      const r0 = j0 * NX, r1 = j0 + 1 < NY ? r0 + NX : r0;
      out[c] = (f[r0 + i0] * (1 - tx) + f[r0 + i1] * tx) * (1 - ty) + (f[r1 + i0] * (1 - tx) + f[r1 + i1] * tx) * ty;
    }
    f.set(out);
  }
  sample(f, latD, lonD) {
    let x = ((lonD + 180) / 360) * NX - 0.5, y = ((latD + 90) / 180) * NY - 0.5;
    y = clamp(y, 0, NY - 1.0001); x = ((x % NX) + NX) % NX;
    const i0 = x | 0, i1 = (i0 + 1) % NX, tx = x - i0, j0 = y | 0, j1 = Math.min(NY - 1, j0 + 1), ty = y - j0;
    return (f[j0 * NX + i0] * (1 - tx) + f[j0 * NX + i1] * tx) * (1 - ty) + (f[j1 * NX + i0] * (1 - tx) + f[j1 * NX + i1] * tx) * ty;
  }

  // ---------- 4-5. water: evaporating, rising, raining ----------
  physics(dtH, ja, jb) {
    const R = this.R, dy = (180 / NY) * D2R * R;
    const wsN = clamp(warmSeason(this.t, 1) * 1.8, -1, 1), wsS = clamp(warmSeason(this.t, -1) * 1.8, -1, 1);
    for (let j = ja; j < jb; j++) {
      const la = LAT[j], cl = Math.max(0.2, CL[j]), dx = (360 / NX) * D2R * R * cl;
      const jn = Math.min(NY - 1, j + 1), js = Math.max(0, j - 1), dyj = (jn - js) * dy;
      const ws = la >= 0 ? wsN : wsS;
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i, ie = j * NX + ((i + 1) % NX), iw = j * NX + ((i + NX - 1) % NX), inn = jn * NX + i, iss = js * NX + i;
        const L = this.land[c], u = this.u[c], v = this.v[c], sp = Math.hypot(u, v);
        // --- lifting and sinking (fraction of the low air per hour) ---
        let lift = -this.div[c] * 3600 * 1.1;
        // mountains: air pushed up the windward side, sinking down the lee
        const dhx = (this.hgt[ie] - this.hgt[iw]) / (2 * dx), dhy = (this.hgt[inn] - this.hgt[iss]) / dyj;
        const oro = (((u * dhx + v * dhy) * 3600) / 1500) * 0.6;
        lift += oro;
        // fronts: warm air pushed toward cold air rides up over it
        const dTx = (this.Ta[ie] - this.Ta[iw]) / (2 * dx), dTy = (this.Ta[inn] - this.Ta[iss]) / dyj;
        const adv = -(u * dTx + v * dTy) * 3600; // °C per hour of warming by the wind
        lift += 0.12 * Math.max(0, adv);
        // monsoon: months of rising wet air while the sun is high on this side, sinking dry air the rest
        if (this.mon[c] > 0.05) lift += 0.05 * this.mon[c] * ws;
        lift = clamp(lift, -0.3, 0.4);
        this.lift[c] = lift;

        let q0 = this.q0[c], q1 = this.q1[c], q2 = this.q2[c];
        // --- the air's temperature: drawn toward the ground's; föhn warming in the lee ---
        const tau = L > 0.5 ? 20 : 30;
        const foehn = oro < 0 ? Math.min(8, -oro * 40) : 0;
        const Ta = this.Ta[c] + ((this.Ts[c] + foehn - this.Ta[c]) * dtH) / tau;
        this.Ta[c] = Ta;
        const Tair = Ta + (this.Tnow[c] - this.Ts[c]) * 0.7;
        const qs0 = qsat(Tair - 4), qs1 = qsat(Ta - 25) * 1.8, qs2 = qsat(Ta - 47) * 3.2;
        // --- evaporation from open sea and wet ground ---
        const Tsurf = this.Tnow[c];
        const src = (1 - L) * (1 - 0.9 * this.ice[c]) + L * 0.85 * this.wet[c] * (Tsurf > 0 ? 1 : 0.3);
        q0 += 0.003 * Math.max(3, sp) * Math.max(0, qsat(Tsurf) * 0.85 - q0) * src * dtH;
        // --- rising air carries water up (the low air is fed again by the
        //     air streaming in); sinking air brings dry air down ---
        if (lift > 0) {
          const d = Math.min(0.5, lift * dtH) * q0;
          q0 -= 0.35 * d; q1 += d * M01;
          if (lift > 0.1) { const d2 = Math.min(0.4, (lift - 0.1) * dtH) * q1; q1 -= d2; q2 += d2 * M12; }
        } else {
          q0 -= Math.min(0.3, -lift * dtH * 0.6) * Math.max(0, q0 - 0.4 * qs0);
        }
        // --- bubbling up: cumulus and thunderstorms ---
        const thE = Tsurf + 2.5 * q0, ref = Ta + 1.2 * q1 + 14;
        const inst = 0.08 * (thE - ref) - Math.max(0, -lift) * 1.5;
        // (how damp the air is at the clouds' base, from the day's average warmth)
        const rh0 = q0 / qsat(Ta - 4);
        const cc = clamp(inst, 0, 1) * clamp(rh0 * 1.6 - 0.5, 0, 1);
        const pc = Math.min(q0 * 0.5, Math.pow(cc, 1.5) * q0 * 0.1 * dtH);
        q0 -= pc; q2 += 0.15 * pc * M02; q1 += 0.1 * pc * M01;
        let prC = (pc * MM0) / dtH;
        // --- water the air cannot hold falls as rain or snow ---
        let prS = 0;
        if (q0 > qs0) { prS += (q0 - qs0) * 0.7 * MM0; q0 = qs0 + (q0 - qs0) * 0.3; }
        if (q1 > qs1) { prS += (q1 - qs1) * MM1; q1 = qs1; }
        if (q2 > qs2) { prS += (q2 - qs2) * MM2 * 0.4; q2 = qs2; }
        prS /= dtH;
        // rain falling through dry air evaporates on the way down (virga)
        const ev = 0.5 * (1 - clamp(q0 / qs0, 0, 1));
        q0 += (((prS + prC * 0.5) * ev * dtH) / MM0) * 0.5;
        prS *= 1 - ev; prC *= 1 - ev * 0.5;
        // slow losses aloft: ice crystals settle, air mixes down
        q2 -= 0.02 * dtH * q2;
        q1 -= 0.01 * dtH * Math.max(0, q1 - 0.3 * qs1);
        q0 = Math.max(0.01, q0); q1 = Math.max(0.005, q1); q2 = Math.max(0.001, q2);
        this.q0[c] = q0; this.q1[c] = q1; this.q2[c] = q2;
        // --- clouds from how close each layer is to full ---
        const R0 = q0 / qs0, R1 = q1 / qs1, R2 = q2 / qs2;
        const rainy = clamp((prS + prC) / 3, 0, 1);
        this.cCu[c] = cc;
        this.cLow[c] = clamp(Math.max(sund(R0, 0.82), rainy * 0.8) * (1 - 0.5 * cc), 0, 1);
        this.cMid[c] = clamp(Math.max(sund(R1, 0.7), rainy * 0.6 * clamp(lift * 6, 0, 1)), 0, 1);
        this.cHigh[c] = clamp(sund(R2, 0.5) + 0.4 * Math.max(0, cc - 0.5), 0, 1);
        this.prS[c] = prS; this.prC[c] = prC;
        this.thunder[c] = clamp((inst - 0.35) * 2.5, 0, 1) * clamp(rh0 * 2.2 - 1, 0, 1);
        // fog: air near the ground saturated and calm
        this.fog[c] = clamp((R0 - 0.93) / 0.07, 0, 1) * clamp(1 - sp / 7, 0, 1) * clamp(1 - cc * 2, 0, 1);
        // steam fog over hot ground and vents (tidal heat from below)
        if (this.geoW[c] > 3 || this.vent[c] > 0) this.fog[c] = Math.max(this.fog[c], steamFog(this.geoW[c], this.vent[c], Tair, sp, R0));
      }
    }
  }
  // typhoons: torrential rain and towering clouds in a ring round the eye
  storms() {
    for (const s of this.typhoons) {
      const k = s.v / 60;
      this.stamp(this.prC, s.lat, s.lon, 14 * k, 380e3, false);
      this.stamp(this.cCu, s.lat, s.lon, 0.9 * k, 420e3, true);
      this.stamp(this.cHigh, s.lat, s.lon, 0.8, 700e3, true);
      this.stamp(this.thunder, s.lat, s.lon, 0.7 * k, 350e3, true);
    }
  }
  stamp(f, lat, lon, amp, r, cap) {
    this.tmp.fill(0);
    this.blob(this.tmp, lat, lon, amp, r);
    for (let c = 0; c < NC; c++) if (this.tmp[c] > 1e-4) f[c] = cap ? Math.min(1, Math.max(f[c], this.tmp[c])) : f[c] + this.tmp[c];
  }

  // ---------- 6. travelling lows, highs and typhoons ----------
  systems(dtH) {
    const R = this.R, dt = dtH * 3600;
    const move = (s, k, north, east) => {
      const um = this.sample(this.um, s.lat, s.lon), vm = this.sample(this.vm, s.lat, s.lon);
      s.lat += ((vm * k + north) * dt) / R / D2R;
      s.lon += ((um * k + east) * dt) / (R * Math.max(0.1, Math.cos(s.lat * D2R))) / D2R;
      s.lon = ((((s.lon + 180) % 360) + 360) % 360) - 180;
    };
    for (const s of this.lows) {
      s.age += dtH;
      const x = s.age / s.life, sg = s.lat >= 0 ? 1 : -1;
      s.env = x < 0.35 ? sstep(0, 0.35, x) : 1 - sstep(0.35, 1, x);
      if (s.dp < 0) move(s, 0.85, 1.2 * sg, 0); else move(s, 0.35, -0.3 * sg, 0);
    }
    this.lows = this.lows.filter((s) => s.age < s.life && Math.abs(s.lat) < 82);
    for (const sg of [1, -1]) {
      let lows = 0, highs = 0;
      for (const s of this.lows) if (Math.sign(s.lat) === sg) { if (s.dp < 0) lows++; else highs++; }
      const winter = clamp(-warmSeason(this.t, sg) * 0.5 + 0.5, 0, 1);
      if (lows < 4 + Math.round(3 * winter) && this.rnd() < 0.04 * dtH) this.spawnLow(sg, false);
      if (highs < 3 && this.rnd() < 0.02 * dtH) this.spawnHigh(sg, false);
    }
    // typhoons
    const lag = lagged(this.t);
    for (const s of this.typhoons) {
      s.age += dtH;
      const sg = s.lat >= 0 ? 1 : -1;
      move(s, 1, 1.8 * sg, -1.0); // steered by the middle wind, plus the storm's own drift poleward and west
      const land = this.sample(this.land, s.lat, s.lon);
      const pot = clamp((seaTemp(s.lat, lag) - 22) * 9, 0, 78); // what the sea's warmth can feed
      if (land > 0.5) s.v *= Math.exp(-dtH / 10);
      else s.v += ((pot - s.v) * dtH) / (pot > s.v ? 36 : 24);
      const shear = Math.hypot(this.sample(this.uh, s.lat, s.lon) - this.sample(this.um, s.lat, s.lon), this.sample(this.vh, s.lat, s.lon) - this.sample(this.vm, s.lat, s.lon));
      if (shear > 25) s.v -= 0.4 * dtH; // torn apart by winds changing with height
      s.rmax = 35 + Math.abs(s.lat) * 1.5;
      // in the westerlies it turns into an ordinary storm
      if (Math.abs(s.lat) > 34 && s.v > 15) {
        this.lows.push({ lat: s.lat, lon: s.lon, dp: -Math.min(30, 10 + s.v * 0.4), r: 900e3, age: 18, life: 90, env: 0.6 });
        s.dead = true;
      }
      if ((s.age > 18 && s.v < 13) || Math.abs(s.lat) > 50) s.dead = true;
    }
    this.typhoons = this.typhoons.filter((s) => !s.dead);
    for (const sg of [1, -1]) {
      const sf = clamp((warmSeason(this.t, sg, true) - 0.1) / 0.7, 0, 1);
      if (sf > 0 && this.typhoons.length < 7 && this.rnd() < 0.012 * sf * dtH) this.spawnTyphoon(sg, 0);
    }
  }
  // the latitude where cold and warm air meet most sharply, in a hemisphere
  frontLat(sg) {
    let best = 50, bv = -1;
    for (let la = 34; la <= 66; la += 2) {
      const j = clamp(Math.round((sg * la + 90) / (180 / NY) - 0.5), 1, NY - 2);
      let g = 0;
      for (let i = 0; i < NX; i += 4) g += Math.abs(this.Ta[(j + 1) * NX + i] - this.Ta[(j - 1) * NX + i]);
      if (g > bv) { bv = g; best = la; }
    }
    return best;
  }
  // A new low forms where the physics favours it: of a dozen spots along the
  // hemisphere's front, the one where warm and cold air meet most sharply,
  // helped by open sea and by the lee of mountain ranges.
  spawnLow(sg, anyAge) {
    const r = this.rnd, fl = this.frontLat(sg);
    let best = null, bv = -1;
    for (let k = 0; k < 12; k++) {
      const la = sg * (fl + (r() - 0.5) * 14), lo = r() * 360 - 180;
      const grad = Math.abs(this.sample(this.Ta, la + 3, lo) - this.sample(this.Ta, la - 3, lo));
      const sea = 1 - this.sample(this.land, la, lo);
      const lee = Math.max(0, this.sample(this.hgt, la, lo - 4) - this.sample(this.hgt, la, lo)) / 1500;
      const v = grad * (1 + 0.4 * sea + Math.min(0.6, lee)) * (0.8 + 0.4 * r());
      if (v > bv) { bv = v; best = [la, lo]; }
    }
    const life = 80 + r() * 90, strength = clamp(bv / 6, 0.6, 1.4);
    this.lows.push({ lat: best[0], lon: best[1], dp: -(9 + 16 * r()) * strength, r: (850 + 700 * r()) * 1000, age: anyAge ? r() * life * 0.8 : 0, life, env: 0 });
  }
  // highs settle where air sinks: the subtropical belt, preferring cool sea
  // and continents colder than the sea
  spawnHigh(sg, anyAge) {
    const r = this.rnd, life = 140 + r() * 140;
    let best = null, bv = -1e9;
    for (let k = 0; k < 8; k++) {
      const la = sg * (28 + r() * 20), lo = r() * 360 - 180;
      const v = -this.sample(this.contrast, la, lo) * this.sample(this.landS, la, lo) - this.sample(this.Ta, la, lo) * 0.1 + r();
      if (v > bv) { bv = v; best = [la, lo]; }
    }
    this.lows.push({ lat: best[0], lon: best[1], dp: 6 + 9 * r(), r: (1400 + 900 * r()) * 1000, age: anyAge ? r() * life * 0.8 : 0, life, env: 0 });
  }
  // A typhoon is born over the warmest open sea of the map's typhoon belt:
  // of a few spots of the belt, the one with the most heat to feed it.
  spawnTyphoon(sg, age) {
    const list = this.birth[sg > 0 ? 0 : 1];
    if (!list.length) return;
    const lag = lagged(this.t);
    let best = -1, bv = 0;
    for (let k = 0; k < 8; k++) {
      const c = list[Math.floor(this.rnd() * list.length)];
      const v = (seaTemp(LAT[Math.floor(c / NX)], lag) - 24.5) * this.cyc[c] * (this.lift[c] < -0.05 ? 0.3 : 1);
      if (v > bv) { bv = v; best = c; }
    }
    if (best < 0) return;
    this.typhoons.push({ lat: LAT[Math.floor(best / NX)], lon: LON[best % NX], v: 17 + (age ? 20 : 0), rmax: 45, age, name: this.stormName() });
  }
  stormName() {
    // invented names, never two alike at once
    this.used = this.used || new Set();
    for (let k = 0; k < 20; k++) { const n = this.nameOnce(); if (!this.used.has(n)) { this.used.add(n); if (this.used.size > 150) this.used.clear(); return n; } }
    return this.nameOnce();
  }
  nameOnce() {
    const a = ['Ka', 'Ve', 'Lo', 'Mi', 'Sa', 'Tor', 'Ny', 'Ari', 'Bel', 'Doa', 'Ese', 'Fen', 'Gal', 'Hiro', 'Ilu', 'Jor', 'Ume', 'Ora', 'Quel', 'Zan'];
    const b = ['ra', 'vin', 'na', 'lo', 'ssa', 'mir', 'tes', 'dal', 'u', 'rel', 'ka', 'non'];
    return a[Math.floor(this.rnd() * a.length)] + b[Math.floor(this.rnd() * b.length)];
  }

  // ---------- the weather at one place, for the HUD and the effects ----------
  // latD, lonD: where; groundH: ground height (m); seaHere: open water here
  // tNow: the exact game time (hours) for the eclipse; the rest is the model's last hour
  local(latD, lonD, groundH, seaHere, tNow = this.t) {
    const S = (f) => this.sample(f, latD, lonD);
    const lag = this.lag;
    const Tbase = seaHere ? seaAirTemp(latD, lag) : meanTemp(latD) + landAnom(latD, lag, S(this.inland));
    const anom = S(this.Ta) - S(this.Ts); // warmer or colder air brought by the wind (fronts)
    const cloud = Math.min(1, S(this.cLow) + 0.5 * S(this.cMid) + S(this.cCu));
    const cosH = Math.cos(lonD * D2R - this.lonSun - SWING_LAG);
    const sunUp = dailySun(latD, this.dec) > 1 ? 1 : 0.3;
    // heat from outside the sun, exactly here (heat.js)
    const la0 = latD * D2R, lo0 = lonD * D2R;
    const ux = Math.cos(la0) * Math.cos(lo0), uy = Math.sin(la0), uz = Math.cos(la0) * Math.sin(lo0);
    const geoW = this.heatField ? sampleMap(this.map, this.heatField, ux, uy, uz) : tidalProxy(ux, uy, uz);
    const vent = this.ventField ? clamp(sampleMap(this.map, this.ventField, ux, uy, uz), 0, 1) : 0;
    const geoC = geothermalC(geoW, vent);
    const gh = giantHeatFrom(giantExposure(ux, uy, uz), tNow), ghC = giantHeatC(gh, seaHere ? 0 : 1);
    let T = Tbase + anom - LAPSE * Math.max(0, groundH) + swing(1 - S(this.wet), seaHere ? 1 : 0, cloud) * cosH * sunUp + geoC + ghC;
    let u = S(this.u), v = S(this.v);
    // a blood-eclipse: cooling that builds and fades with a lag, and the wind
    // rising as the chilled air spills out (the eclipse as seen from here)
    const pos = { x: ux * this.R, y: uy * this.R, z: uz * this.R }, eHere = (tt) => eclipseAt(pos, tt);
    const E = eclipseResponse(tNow, ECL_TAU_LAND, eHere);
    const Es = seaHere ? eclipseResponse(tNow, ECL_TAU_SEA, eHere) : 0;
    let eGust = 0, eCoolC = 0;
    if (E > 0 || Es > 0) {
      const sd = sunDir(tNow), la = la0, lo = lo0;
      const cz = Math.cos(la) * Math.cos(lo) * sd[0] + Math.sin(la) * sd[1] + Math.cos(la) * Math.sin(lo) * sd[2];
      if (cz > 0) {
        eCoolC = eclipseCoolingC(seaHere ? 0 : 1, S(this.wet), cloud, cz, E, Es);
        T -= eCoolC;
        const k = 1 + 0.6 * E * Math.sqrt(cz);
        u *= k; v *= k; eGust = 0.5 * E;
        if (Math.hypot(u, v) < 4 * E) { u += 4 * E * Math.sin(lo); v += 4 * E * Math.sin(la - Math.asin(sd[1])); }   // outflow even in a calm
      }
    }
    let ty = null, tyD = Infinity;
    for (const s of this.typhoons) { const d = this.dist(latD, lonD, s.lat, s.lon); if (d < tyD) { tyD = d; ty = s; } }
    if (ty && tyD < 900e3) {
      // the typhoon's own winds, exactly (the grid only knows them roughly)
      const la = latD * D2R, la0 = ty.lat * D2R;
      let dlo = (lonD - ty.lon) * D2R; dlo -= Math.round(dlo / TAU) * TAU;
      const x = dlo * Math.cos(la) * this.R, y = (la - la0) * this.R, d = Math.max(1, Math.hypot(x, y));
      const vt = WeatherModel.typhoonWind(ty, d), sg = ty.lat >= 0 ? 1 : -1;
      u = u * 0.3 + vt * ((-sg * y) / d - (0.3 * x) / d);
      v = v * 0.3 + vt * ((sg * x) / d - (0.3 * y) / d);
    }
    if (!seaHere && groundH > 0) { const k = 1 + Math.min(0.6, groundH / 4000); u *= k; v *= k; } // windier on the heights
    return {
      T, u, v, speed: Math.hypot(u, v),
      cLow: S(this.cLow), cCu: S(this.cCu), cMid: S(this.cMid), cHigh: S(this.cHigh),
      prS: S(this.prS), prC: S(this.prC), snow: (1 - sstep(-1, 2, T)) * snowKeep(geoW, vent), thunder: S(this.thunder),
      fog: Math.max(S(this.fog), steamFog(geoW, vent, T, Math.hypot(u, v))),
      p: 1013 + S(this.p) + S(this.pTy), mon: S(this.mon), cyc: S(this.cyc), ice: seaHere && seaFrozen(latD, lag),
      typhoon: ty, typhoonDist: tyD, eclipse: E, eclipseGust: eGust,
      // the outside heat terms (WEATHER.md): C taken off by an eclipse now; heat
      // from below (W/m2, and C added); the giant's glow (W/m2, and C added)
      eclipseCoolingC: eCoolC, geothermalWm2: geoW, geothermalC: geoC, vent,
      giantHeatWm2: gh.total, giantHeatC: ghC,
    };
  }
  dist(la1, lo1, la2, lo2) {
    const a = la1 * D2R, b = la2 * D2R;
    return Math.acos(clamp(Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((lo1 - lo2) * D2R), -1, 1)) * this.R;
  }

  // ---------- for the cloud textures ----------
  // clouds: low stratus, cumulus, middle, high (0..255); winds: low u v, high u v
  fill(clouds, winds) {
    for (let c = 0; c < NC; c++) {
      clouds[c * 4] = this.cLow[c] * 255; clouds[c * 4 + 1] = this.cCu[c] * 255;
      clouds[c * 4 + 2] = this.cMid[c] * 255; clouds[c * 4 + 3] = this.cHigh[c] * 255;
      winds[c * 4] = clamp(this.u[c] / 80 + 0.5, 0, 1) * 255; winds[c * 4 + 1] = clamp(this.v[c] / 80 + 0.5, 0, 1) * 255;
      winds[c * 4 + 2] = clamp(this.uh[c] / 160 + 0.5, 0, 1) * 255; winds[c * 4 + 3] = clamp(this.vh[c] / 160 + 0.5, 0, 1) * 255;
    }
  }
}
