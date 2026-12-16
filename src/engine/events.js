// What happens in the world, as events other code can listen for:
//   'eclipse'  phases start, total, end         (sky.js: the giant hides the sun)
//   'cyclone'  phases born, landfall, died      (the weather model's typhoons)
//   'seismic'  phase quake, with mag, depthKm   (the map's earthquake belts and tidal flexing)
//   'volcanic' phases erupt, end, with vei      (the map's volcanoes; they rain ash)
// Every event carries { type, phase, t, lat, lon }. Earthquakes and eruptions
// are drawn from the seed's map and the hour, so the same seed and time give
// the same events. See WEATHER.md, "SKY + WEATHER handoff contract".
//
// Earthquakes (maps with quakeRate/quakeMax, MAP_VERSION 8+): a Poisson
// process. quakeRate is the expected number of M >= 5 a year per 10^4 km2;
// magnitudes follow Gutenberg-Richter (b = 1), truncated at the place's
// quakeMax. Over the whole moon only M >= 4.5 are drawn; round the player
// (setObserver(x, y, z), or update(t, model, [x, y, z])) everything M >= 3
// within LOCAL_KM is drawn too, flagged local: true with distKm.
// Older maps without those layers fall back to the old quake-belt draw.

import { sampleMap, VS } from './tectonics.js';
import { hashString } from '../noise.js';
import { eclipseGlobal, sunDir } from './sky.js';
import { MOON_RADIUS_KM, TIDAL_HEAT_W_M2 } from '../environment.js';
import { sampleGR, rateAbove, poissonCount } from './tidal.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const YEAR_H = 365.25 * 24;     // game hours in a year, for the yearly quake rates
const GLOBAL_MMIN = 4.5;        // the smallest quake drawn anywhere on the moon
export const LOCAL_KM = 150;    // round the player, every quake of M >= LOCAL_MMIN
export const LOCAL_MMIN = 3;
// a repeatable random number in 0..1 for (seed, kind, hour, index)
function rnd(seedN, kind, hour, k) {
  let h = (seedN ^ Math.imul(kind + 1, 0x9e3779b1) ^ Math.imul(hour | 0, 0x85ebca6b) ^ Math.imul(k + 7, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class EnvEvents {
  constructor(map, seed) {
    this.seedN = hashString(seed + ':events') >>> 0;
    this.fns = new Map();
    this.recent = [];             // the last 30 events, newest last
    this.eruptions = [];          // erupting now: { lat, lon, x, y, z, vei, start, end, name }
    this.lastHour = null; this.eclPhase = 'none'; this.tyNames = new Map();
    this.map = map; this.observer = null;
    // quake-prone places: 2-degree cells, weighted by their expected quakes
    // (quakeRate), or on older maps by the map's quake belt
    this.rated = !!(map.quakeRate && map.quakeMax);
    this.quakeCells = []; let tot = 0;
    const cellKm2 = (2 * D2R * MOON_RADIUS_KM) ** 2;
    for (let la = -89; la < 90; la += 2) for (let lo = -179; lo < 180; lo += 2) {
      const c = Math.cos(la * D2R), x = c * Math.cos(lo * D2R), y = Math.sin(la * D2R), z = c * Math.sin(lo * D2R);
      if (this.rated) {
        const mmax = sampleMap(map, map.quakeMax, x, y, z);
        const r = rateAbove(sampleMap(map, map.quakeRate, x, y, z) * cellKm2 * c / 1e4, GLOBAL_MMIN, mmax); // a year
        if (r > 0) { tot += r; this.quakeCells.push({ la, lo, w: tot, mmax }); }
      } else {
        const q = map.quake ? sampleMap(map, map.quake, x, y, z) : 0;
        if (q > 0.15) { tot += q * c; this.quakeCells.push({ la, lo, w: tot }); }
      }
    }
    this.quakeTotal = tot;
    this.quakesPerHour = this.rated ? tot / YEAR_H : 0;
    // volcanoes: the map's cones, shields and calderas; the youngest are the most restless
    this.volcanoes = [];
    if (map.vol) for (let o = 0; o + VS <= map.vol.length; o += VS) {
      const x = map.vol[o], y = map.vol[o + 1], z = map.vol[o + 2], age = map.vol[o + 10];
      // tidal heat makes a volcano more restless (x0.7 to x1.4)
      const tide = map.tidal ? clamp(Math.sqrt(sampleMap(map, map.tidal, x, y, z) / TIDAL_HEAT_W_M2), 0.7, 1.4) : 1;
      this.volcanoes.push({ x, y, z, lat: Math.asin(clamp(y, -1, 1)) / D2R, lon: Math.atan2(z, x) / D2R, rate: (1 - clamp(age, 0, 1)) ** 2 * (map.vol[o + 8] === 0 ? 1 : 0.6) * tide, k: o / VS });
    }
  }
  on(type, fn) {
    if (!this.fns.has(type)) this.fns.set(type, new Set());
    this.fns.get(type).add(fn);
    return () => this.fns.get(type).delete(fn);
  }
  emit(ev) {
    this.recent.push(ev); if (this.recent.length > 30) this.recent.shift();
    const s = this.fns.get(ev.type); if (s) for (const f of s) { try { f(ev); } catch (e) { console.error(e); } }
    const a = this.fns.get('*'); if (a) for (const f of a) { try { f(ev); } catch (e) { console.error(e); } }
  }
  // Where the player is (unit direction, or null): local quakes are drawn round it.
  setObserver(x, y, z) {
    if (x === null || x === undefined) { this.observer = null; return; }
    const l = Math.hypot(x, y, z) || 1;
    this.observer = [x / l, y / l, z / l];
  }
  // The expected quakes round a unit direction: { perHour (M >= mMin within
  // radiusKm), rate5 (M >= 5 a year per 10^4 km2), mmax }; null on older maps.
  quakeOdds(x, y, z, radiusKm = LOCAL_KM, mMin = LOCAL_MMIN) {
    if (!this.rated) return null;
    const rate5 = sampleMap(this.map, this.map.quakeRate, x, y, z), mmax = sampleMap(this.map, this.map.quakeMax, x, y, z);
    return { perHour: rateAbove(rate5 * Math.PI * radiusKm * radiusKm / 1e4, mMin, mmax) / YEAR_H, rate5, mmax };
  }
  // Called each frame with the game time and the weather model (may be null);
  // observer (optional): the player's position, as setObserver.
  update(t, model, observer) {
    if (observer) this.setObserver(observer[0] ?? observer.x, observer[1] ?? observer.y, observer[2] ?? observer.z);
    // eclipses
    const e = eclipseGlobal(t);
    const ph = e <= 0 ? 'none' : e >= 0.999 ? 'total' : 'partial';
    if (ph !== this.eclPhase) {
      const sd = sunDir(t), at = { lat: Math.asin(sd[1]) / D2R, lon: 0 };
      if (this.eclPhase === 'none' && ph !== 'none') this.emit({ type: 'eclipse', phase: 'start', t, ...at, depth: e });
      if (ph === 'total') this.emit({ type: 'eclipse', phase: 'total', t, ...at, depth: e });
      if (ph === 'none') this.emit({ type: 'eclipse', phase: 'end', t, ...at, depth: 0 });
      this.eclPhase = ph;
    }
    // typhoons: born, landfall, died
    if (model) {
      const seen = new Set();
      for (const s of model.typhoons) {
        seen.add(s.name);
        const land = model.sample(model.land, s.lat, s.lon) > 0.5;
        const was = this.tyNames.get(s.name);
        if (!was) this.emit({ type: 'cyclone', phase: 'born', t, lat: s.lat, lon: s.lon, name: s.name, v: s.v });
        else if (land && !was.land) this.emit({ type: 'cyclone', phase: 'landfall', t, lat: s.lat, lon: s.lon, name: s.name, v: s.v });
        this.tyNames.set(s.name, { land, lat: s.lat, lon: s.lon, v: s.v });
      }
      for (const [n, s] of this.tyNames) if (!seen.has(n)) { this.emit({ type: 'cyclone', phase: 'died', t, lat: s.lat, lon: s.lon, name: n, v: s.v }); this.tyNames.delete(n); }
    }
    // earthquakes and eruptions, hour by hour (only the last day is caught up)
    const H = Math.floor(t);
    if (this.lastHour === null) this.lastHour = H - 1;
    for (let h = Math.max(this.lastHour + 1, H - 24); h <= H; h++) this.hour(h);
    this.lastHour = H;
    for (let i = this.eruptions.length - 1; i >= 0; i--) {
      const er = this.eruptions[i];
      if (t >= er.end) { this.emit({ type: 'volcanic', phase: 'end', t, lat: er.lat, lon: er.lon, vei: er.vei, name: er.name }); this.eruptions.splice(i, 1); }
    }
  }
  hour(h) {
    if (this.rated) this.ratedQuakes(h);
    // older maps: quakes of magnitude 4.5 and more, about one every 3 h over the
    // whole moon, where the belts are; sizes by Gutenberg-Richter (ten times rarer per magnitude)
    else if (this.quakeCells.length) {
      const n = rnd(this.seedN, 1, h, 0) < 0.33 ? 1 + (rnd(this.seedN, 1, h, 1) < 0.15 ? 1 : 0) : 0;
      for (let k = 0; k < n; k++) {
        const u = rnd(this.seedN, 2, h, k) * this.quakeTotal;
        let lo = 0, hi = this.quakeCells.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (this.quakeCells[m].w < u) lo = m + 1; else hi = m; }
        const c = this.quakeCells[lo];
        const mag = Math.min(9.3, 4.5 - Math.log10(Math.max(1e-6, rnd(this.seedN, 3, h, k))));
        this.emit({ type: 'seismic', phase: 'quake', t: h + rnd(this.seedN, 4, h, k), lat: c.la + (rnd(this.seedN, 5, h, k) - 0.5) * 2, lon: c.lo + (rnd(this.seedN, 6, h, k) - 0.5) * 2, mag: +mag.toFixed(1), depthKm: Math.round(5 + 60 * rnd(this.seedN, 7, h, k) ** 2) });
      }
    }
    // eruptions: each restless volcano about once in 150 days
    for (const v of this.volcanoes) {
      if (v.rate <= 0 || this.eruptions.some((e) => e.k === v.k)) continue;
      if (rnd(this.seedN, 8, h, v.k) < v.rate / (150 * 60)) {
        const vei = Math.min(6, 1 + Math.floor(-Math.log10(Math.max(1e-6, rnd(this.seedN, 9, h, v.k))) * 1.3));
        const dur = 6 + 90 * rnd(this.seedN, 10, h, v.k) * (vei / 3);
        const er = { ...v, vei, start: h, end: h + dur, name: `volcano ${v.k + 1}` };
        this.eruptions.push(er);
        this.emit({ type: 'volcanic', phase: 'erupt', t: h, lat: v.lat, lon: v.lon, vei, name: er.name, endsAt: er.end });
      }
    }
  }
  // Quakes for hour h from the map's rates: a Poisson number over the whole
  // moon (M >= 4.5), and round the observer (M >= 3 within LOCAL_KM).
  ratedQuakes(h) {
    const S = this.seedN;
    const n = this.quakeCells.length ? poissonCount(this.quakesPerHour, rnd(S, 1, h, 0)) : 0;
    for (let k = 0; k < n; k++) {
      const u = rnd(S, 2, h, k) * this.quakeTotal;
      let lo = 0, hi = this.quakeCells.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.quakeCells[m].w < u) lo = m + 1; else hi = m; }
      const c = this.quakeCells[lo];
      const mag = sampleGR(rnd(S, 3, h, k), GLOBAL_MMIN, c.mmax);
      this.emit({ type: 'seismic', phase: 'quake', t: h + rnd(S, 4, h, k), lat: c.la + (rnd(S, 5, h, k) - 0.5) * 2, lon: c.lo + (rnd(S, 6, h, k) - 0.5) * 2, mag: +mag.toFixed(1), depthKm: Math.round(5 + 60 * rnd(S, 7, h, k) ** 2) });
    }
    const o = this.observer;
    if (!o) return;
    const odds = this.quakeOdds(o[0], o[1], o[2]);
    // the draw depends on the hour and the player's 1-degree cell, so it repeats
    const la0 = Math.asin(clamp(o[1], -1, 1)), lo0 = Math.atan2(o[2], o[0]);
    const cell = (Math.floor(la0 / D2R) + 90) * 360 + Math.floor(lo0 / D2R) + 180;
    const nl = poissonCount(odds.perHour, rnd(S, 11, h, cell));
    for (let k = 0; k < nl; k++) {
      const key = cell * 8 + k;
      const mag = sampleGR(rnd(S, 12, h, key), LOCAL_MMIN, odds.mmax);
      const dist = LOCAL_KM * Math.sqrt(rnd(S, 13, h, key)), brg = 2 * Math.PI * rnd(S, 14, h, key);
      const a = dist / MOON_RADIUS_KM;
      const la = Math.asin(clamp(Math.sin(la0) * Math.cos(a) + Math.cos(la0) * Math.sin(a) * Math.cos(brg), -1, 1));
      const lo = lo0 + Math.atan2(Math.sin(brg) * Math.sin(a) * Math.cos(la0), Math.cos(a) - Math.sin(la0) * Math.sin(la));
      this.emit({ type: 'seismic', phase: 'quake', t: h + rnd(S, 15, h, key), lat: la / D2R, lon: (((lo / D2R) + 540) % 360) - 180, mag: +mag.toFixed(1), depthKm: Math.round(3 + 40 * rnd(S, 16, h, key) ** 2), local: true, distKm: Math.round(dist) });
    }
  }
  // Ash falling at a unit direction (mm/h), from the eruptions now, carried
  // downwind by the middle-level wind at each vent (windAt(lat, lon) -> [u, v]).
  ashAt(x, y, z, windAt) {
    let a = 0;
    for (const er of this.eruptions) {
      const cosd = clamp(x * er.x + y * er.y + z * er.z, -1, 1), d = Math.acos(cosd) * MOON_RADIUS_KM;   // km
      const reach = 60 * 2 ** er.vei;                                    // km, plume length
      if (d > reach * 1.5) continue;
      const [u, v] = windAt ? windAt(er.lat, er.lon) : [0, 0], sp = Math.hypot(u, v) || 1;
      // the place's offset from the vent, in km east and north
      const la = Math.asin(y), lo = Math.atan2(z, x);
      let dlo = lo - er.lon * D2R; dlo -= Math.round(dlo / (2 * Math.PI)) * 2 * Math.PI;
      const ex = dlo * Math.cos(la) * MOON_RADIUS_KM, ny = (la - er.lat * D2R) * MOON_RADIUS_KM;
      const along = (ex * u + ny * v) / sp, across = Math.abs(-ex * v + ny * u) / sp;
      const plume = along > 0 ? Math.exp(-along / reach) * Math.exp(-((across / (20 + along * 0.25)) ** 2)) : 0;
      const near = Math.exp(-((d / 25) ** 2));
      a += (plume + near) * 0.4 * 2 ** er.vei;
    }
    return a;
  }
}
