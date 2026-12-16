// What happens in the world, as events other code can listen for:
//   'eclipse'  phases start, total, end         (sky.js: the giant hides the sun)
//   'cyclone'  phases born, landfall, died      (the weather model's typhoons)
//   'seismic'  phase quake, with mag            (the map's earthquake belts)
//   'volcanic' phases erupt, end, with vei      (the map's volcanoes; they rain ash)
// Every event carries { type, phase, t, lat, lon }. Earthquakes and eruptions
// are drawn from the seed's map and the hour, so the same seed and time give
// the same events. See WEATHER.md, "SKY + WEATHER handoff contract".

import { sampleMap, VS } from './tectonics.js';
import { hashString } from '../noise.js';
import { eclipseGlobal, sunDir } from './sky.js';
import { MOON_RADIUS_KM } from '../environment.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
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
    // quake-prone places: 2-degree cells weighted by the map's quake belt
    this.quakeCells = []; let tot = 0;
    for (let la = -89; la < 90; la += 2) for (let lo = -179; lo < 180; lo += 2) {
      const c = Math.cos(la * D2R), x = c * Math.cos(lo * D2R), y = Math.sin(la * D2R), z = c * Math.sin(lo * D2R);
      const q = map.quake ? sampleMap(map, map.quake, x, y, z) : 0;
      if (q > 0.15) { tot += q * c; this.quakeCells.push({ la, lo, w: tot }); }
    }
    this.quakeTotal = tot;
    // volcanoes: the map's cones, shields and calderas; the youngest are the most restless
    this.volcanoes = [];
    if (map.vol) for (let o = 0; o + VS <= map.vol.length; o += VS) {
      const x = map.vol[o], y = map.vol[o + 1], z = map.vol[o + 2], age = map.vol[o + 10];
      this.volcanoes.push({ x, y, z, lat: Math.asin(clamp(y, -1, 1)) / D2R, lon: Math.atan2(z, x) / D2R, rate: (1 - clamp(age, 0, 1)) ** 2 * (map.vol[o + 8] === 0 ? 1 : 0.6), k: o / VS });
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
  // Called each frame with the game time and the weather model (may be null).
  update(t, model) {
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
    // quakes of magnitude 4.5 and more: about one every 3 h over the whole moon,
    // where the belts are; sizes by Gutenberg-Richter (ten times rarer per magnitude)
    if (this.quakeCells.length) {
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
