// ATLAS (slice 3): the pure half of the atlas (no three.js, no browser;
// tests/atlas.test.mjs). atlas.js puts it in the world. ATLAS.md has the design.
//
// The whole moon as data, from the planet seed and the terrain's macro map:
//   - ~60 provinces: a seeded Voronoi on the sphere. Seeds are spread by
//     farthest-point sampling, most of them on land (sea provinces fill the
//     oceans). A point belongs to the nearest seed, with a penalty when the
//     point is land and the seed sea (or the other way round), so the borders
//     follow the coasts; a low-frequency warp bends the straight Voronoi edges.
//   - each province: a name from a syllable generator of its region (the
//     Watched side, the tidal corridors, the poles, the Far Side), a biome
//     summary, a danger tier 1-10 that rises with the arc distance from the
//     start (and with the Gloam above the start's), and a line of description;
//   - places per province, data only: waystations (the Founder Roads' nodes,
//     150-400 km apart over land, 1-3 a province), villages, Scribe archives,
//     Heard shrines (on the Watched side and more towards the Nailhead),
//     hunters' camps, landmarks (Founder monoliths and spires, ringfall
//     craters, giant bones, drowned ruins on the coasts, petrified forests,
//     vents) and 2-5 dungeons of the kinds that fit (dungeonmath.js KINDS);
//   - nothing within clearKm of a story place (storyplaces.js), nothing within
//     START_CLEAR_KM of the start but the starting waystation and Stillwater Hold;
//   - discovery (AtlasSave): what you have seen and the provinces you entered,
//     saved per planet. Only the seed is needed for the rest.
//
// The sampler (makeSampler) reads the terrain's macro map (tectonics.js:
// height, volcanism), the shape's moisture and temperature, the tidal heat
// pattern (tidal.js) and the Gloam's still part (gloam.js, at t = 0); in node
// the tests build a small macro map. Everything here is deterministic.
//
// Figures: R = 3,390 km. Line of sight over a sphere: d = sqrt(2 R h_eye) +
// sqrt(2 R h_object) (no refraction; a 1.8 m eye sees the ground 3.5 km off, a
// 60 m spire stands above the horizon from 23.7 km).

import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { STORY_PLACES, dirOf, arcKm } from './storyplaces.js';
import { sampleMap } from './tectonics.js';
import { tidalPattern } from './tidal.js';
import { gloamAt } from './gloam.js';
import { SYL, LAND, ADJ, PLACE_PATTERNS, PEOPLE, DESC_BIOME, DESC_REGION, DESC_TIER, provinceName } from './atlas.text.js';

export const ATLAS_VERSION = 1;
export const R_KM = 3390;
const R_M = R_KM * 1000;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- the game numbers (not measurements) ----------
export const ATLAS = {
  PROVINCES: 60, CANDIDATES: 1800,
  LAND_SEEDS: [30, 50],          // how many provinces are land (scaled with the land share)
  COAST_PEN: 0.12,               // rad (~400 km): a land point leans to a land seed, a sea point to a sea seed
  WARP: [0.06, 0.02],            // the border warp (unit-vector amplitude at frequency 3 and 9)
  START: { lat: 28, lon: -16 },  // main.js startPlace: the game's default start
  START_CLEAR_KM: 40,            // only the starting waystation and Stillwater Hold this close
  LAND_MIN_M: 30,                // a place stands on macro ground this far above the sea
  // The roads' nodes: 150 km apart at least, another one wherever land lies more than WS_GAP_KM from
  // every node. A province is ~2.4 million km2 (the moon's 144 million km2 over 60), so one to three
  // nodes a province would leave 500-900 km legs: the 150-400 km spacing of the roads wins, and a
  // big land province holds more (WS_MAX at most).
  WS_MIN_KM: 150, WS_GAP_KM: 260, WS_MAX: 24,
  PLACE_MIN_KM: 6,               // between any two places that are not attached to each other
  SETTLE_MIN_KM: 20,             // between settlements (villages, archives, shrines, camps)
  CANDS: 360,                    // candidate spots tried per province
  DUNGEON_IDX0: 200,             // atlas dungeons take dungeonmath op indices from here (dungeons.js uses 0-3)
  TIER_EXP: 0.85, GLOAM_TIER: 1.5,
};
export const SETTLEMENT_KINDS = new Set(['village', 'archive', 'shrine', 'camp']);
export const LANDMARK_KINDS = ['monolith', 'spire', 'ringfall_crater', 'giant_bones', 'drowned_ruin', 'petrified_forest', 'vent'];
export const DUNGEON_KINDS = ['barrow', 'founder_vault', 'ringfall_pit', 'heard_catacomb', 'lava_tube', 'tidal_rift'];
export const FACTION_OF = { waystation: 'wardens', village: 'folk', archive: 'scribes', shrine: 'heard', camp: 'folk' };
// how tall each landmark stands (m), for when it is seen (line of sight over the curve)
export const LANDMARK_H = { monolith: 14, spire: 60, ringfall_crater: 16, giant_bones: 30, drowned_ruin: 10, petrified_forest: 18, vent: 120 };
export const viewKm = (hObj, hEye = 1.8) => (Math.sqrt(2 * R_M * Math.max(0, hEye)) + Math.sqrt(2 * R_M * Math.max(0, hObj))) / 1000;

// ---------- vectors on the sphere ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
export const kmBetween = (a, b) => angle(a, b) * R_KM;
export function latLonOf(u) { return { lat: Math.asin(clamp(u[1], -1, 1)) * 180 / Math.PI, lon: Math.atan2(u[2], u[0]) * 180 / Math.PI }; }
// the direction `a` radians from c along azimuth az (any fixed tangent frame)
export function capPoint(c, a, az) {
  const up = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm([c[1] * up[2] - c[2] * up[1], c[2] * up[0] - c[0] * up[2], c[0] * up[1] - c[1] * up[0]]);
  const t2 = [c[1] * t1[2] - c[2] * t1[1], c[2] * t1[0] - c[0] * t1[2], c[0] * t1[1] - c[1] * t1[0]];
  const ca = Math.cos(a), sa = Math.sin(a), cz = Math.cos(az), sz = Math.sin(az);
  return norm([c[0] * ca + (t1[0] * cz + t2[0] * sz) * sa, c[1] * ca + (t1[1] * cz + t2[1] * sz) * sa, c[2] * ca + (t1[2] * cz + t2[2] * sz) * sa]);
}
export const START_DIR = dirOf(ATLAS.START.lat, ATLAS.START.lon);
export const NAILHEAD_DIR = (() => { const p = STORY_PLACES.find((s) => s.id === 'nailhead'); return p ? dirOf(p.lat, p.lon) : [-1, 0, 0]; })();

// ---------- a grid over the sphere (spacing and nearby queries) ----------
export class SphereGrid {
  constructor(cellRad) { this.c = cellRad; this.m = new Map(); }
  key(i, j, k) { return `${i},${j},${k}`; }
  add(u, item) {
    const c = this.c, k = this.key(Math.floor(u[0] / c), Math.floor(u[1] / c), Math.floor(u[2] / c));
    let b = this.m.get(k); if (!b) this.m.set(k, (b = []));
    b.push(item);
  }
  // fn(item) for every item in the cells within `rad` (chord ~ angle for small angles)
  each(u, rad, fn) {
    const c = this.c, n = Math.ceil(rad / c);
    const i0 = Math.floor(u[0] / c), j0 = Math.floor(u[1] / c), k0 = Math.floor(u[2] / c);
    for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (let k = k0 - n; k <= k0 + n; k++) {
      const b = this.m.get(this.key(i, j, k));
      if (b) for (const it of b) if (fn(it) === false) return;
    }
  }
}

// ---------- the sampler ----------
// o: { map (tectonics.js world map), shape (planet.js PlanetShape, optional) }.
// Returns functions of a unit direction [x, y, z]: height (m, macro), volc (0..1),
// moisture (0..1), temp (deg C at that height), tidal (pattern, area mean 1),
// gloam (0..1: the still part, gloam.js at t = 0, the aurora's mean storm).
export function makeSampler(o) {
  const map = o.map, shape = o.shape || null;
  const P = { x: 0, y: 0, z: 0 }, G = { strength: 0, dir: [0, 0, 0], speed: 0, surge: 0, field: 0, pool: 0, parts: {} };
  const ENV = { storm: 0.35 };
  return {
    height: (u) => sampleMap(map, map.height, u[0], u[1], u[2]),
    volc: (u) => (map.volc ? sampleMap(map, map.volc, u[0], u[1], u[2]) : 0),
    moisture: (u) => (shape && shape.moisture ? shape.moisture(u[0], u[1], u[2]) : 0.55 + 0.35 * Math.cos(Math.abs(u[1]) * Math.PI * 3.2) * (1 - Math.abs(u[1]))),
    temp: (u, h) => (shape && shape.temperature ? shape.temperature(u[1], h) : 28 - 48 * Math.pow(Math.abs(u[1]), 1.4) - 5.1 * Math.max(0, h) / 1000),
    tidal: (u) => tidalPattern(u[0], u[1], u[2]),
    gloam: (u) => { P.x = u[0] * R_M; P.y = u[1] * R_M; P.z = u[2] * R_M; gloamAt(P, 0, ENV, G); return G.strength; },
  };
}

// ---------- names ----------
function pick(rnd, a) { return a[Math.floor(rnd() * a.length) % a.length]; }
export function regionOf(u, tidal) {
  const lat = Math.abs(Math.asin(clamp(u[1], -1, 1))) * 180 / Math.PI;
  if (lat > 58) return 'pole';
  if (tidal > 1.6) return 'corridor';
  return u[0] >= -0.1 ? 'watched' : 'far';
}
// a root name of the region, unique in `used` (case-blind)
export function rootName(rnd, region, used) {
  const S = SYL[region] || SYL.watched;
  for (let k = 0; k < 60; k++) {
    let r = pick(rnd, S.on) + (rnd() < 0.5 ? pick(rnd, S.mid) : '') + pick(rnd, S.end);
    if (k > 30) r = pick(rnd, S.on) + pick(rnd, S.mid) + pick(rnd, S.on).toLowerCase() + pick(rnd, S.end);
    r = r[0].toUpperCase() + r.slice(1).toLowerCase();
    if (k < 50 && /[aeiouy]{3}|([a-z])\1\1/.test(r.toLowerCase())) continue;   // no 'Gheouoth': three vowels or one letter thrice in a row
    if (!used.has(r.toLowerCase())) { used.add(r.toLowerCase()); return r; }
  }
  let n = 2, base = pick(rnd, S.on) + pick(rnd, S.end);
  while (used.has(`${base}${n}`.toLowerCase())) n++;
  used.add(`${base}${n}`.toLowerCase());
  return `${base} ${['', '', 'Second', 'Third', 'Fourth'][n] || n}`.trim();
}
export function placeName(kind, rnd, region, used, usedNames) {
  const pats = PLACE_PATTERNS[kind];
  for (let k = 0; k < 20; k++) {
    const root = rootName(rnd, region, used);
    const pat = pick(rnd, pats);
    const person = pick(rnd, PEOPLE[region] || PEOPLE.watched);
    const names = { en: pat.en(root, person), fr: pat.fr(root, person) };
    if (!usedNames.has(names.en.toLowerCase())) { usedNames.add(names.en.toLowerCase()); return names; }
  }
  const root = rootName(rnd, region, used);
  const names = { en: PLACE_PATTERNS[kind][0].en(root, root), fr: PLACE_PATTERNS[kind][0].fr(root, root) };
  usedNames.add(names.en.toLowerCase());
  return names;
}
export const personName = (rnd, region) => pick(rnd, PEOPLE[region] || PEOPLE.watched);

// ---------- the biome of a province, from its samples ----------
export function biomeOf(s) {
  if (s.land < 0.15) return 'sea';
  if (s.temp < -6) return 'ice';
  if (s.temp < 1.5) return 'tundra';
  if (s.volc > 0.5 || s.tidal > 2.0) return 'volcanic';
  if (s.h > 1700) return 'highland';
  if (s.moist < 0.32) return s.temp > 17 ? 'desert' : 'steppe';
  if (s.moist > 0.6 && s.h < 220) return 'wetland';
  if (s.moist > 0.58) return 'forest';
  return 'downs';
}
export function tierBand(t) { return t <= 2 ? 0 : t <= 4 ? 1 : t <= 6 ? 2 : t <= 8 ? 3 : 4; }

// ---------- the atlas ----------
// generateAtlas(seed, sampler, opts) -> Atlas. opts: { start: [x,y,z] (default START_DIR) }.
export function generateAtlas(seed, sampler, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const S = String(seed);
  const rnd = mulberry32(hashString(`${S}|atlas`));
  const start = opts.start || START_DIR;
  const N = ATLAS.PROVINCES;

  const TM = opts.timing || null, tmark = (k) => { if (TM) TM[k] = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0; };
  // 1. candidate seed points: a jittered Fibonacci sphere under a random rotation
  const C = ATLAS.CANDIDATES, gold = Math.PI * (3 - Math.sqrt(5));
  const ra = rnd() * TAU, rb = Math.acos(rnd() * 2 - 1), rc = rnd() * TAU;
  const rot = (v) => {   // z-y-z Euler rotation
    let [x, y, z] = v;
    let c = Math.cos(ra), s = Math.sin(ra); [x, z] = [x * c - z * s, x * s + z * c];
    c = Math.cos(rb); s = Math.sin(rb); [y, z] = [y * c - z * s, y * s + z * c];
    c = Math.cos(rc); s = Math.sin(rc); [x, z] = [x * c - z * s, x * s + z * c];
    return norm([x, y, z]);
  };
  const cand = [];
  for (let i = 0; i < C; i++) {
    const y = 1 - (2 * (i + 0.2 + 0.6 * rnd())) / C, r = Math.sqrt(Math.max(0, 1 - y * y)), ph = i * gold + (rnd() - 0.5) * 0.3;
    const u = rot([r * Math.cos(ph), y, r * Math.sin(ph)]);
    cand.push({ u, land: sampler.height(u) > 0, j: rnd() });
  }
  const nLandCand = cand.reduce((s, c) => s + (c.land ? 1 : 0), 0);
  const landShare = nLandCand / C;
  let nLand = clamp(Math.round(N * (0.35 + landShare)), ATLAS.LAND_SEEDS[0], ATLAS.LAND_SEEDS[1]);
  nLand = Math.min(nLand, Math.floor(nLandCand / 3), N);
  const nSea = Math.min(N - nLand, C - nLandCand);

  tmark('seedsCand');
  // 2. farthest-point sampling: land seeds first (the first at the start), then the sea
  const minD = new Float64Array(C).fill(Infinity), chosen = new Uint8Array(C);
  const seeds = [];
  const take = (i) => {
    chosen[i] = 1; seeds.push({ u: cand[i].u, land: cand[i].land });
    for (let k = 0; k < C; k++) { const a = angle(cand[k].u, cand[i].u); if (a < minD[k]) minD[k] = a; }
  };
  if (nLand > 0) {
    let bi = -1, ba = Infinity;
    for (let i = 0; i < C; i++) if (cand[i].land) { const a = angle(cand[i].u, start); if (a < ba) { ba = a; bi = i; } }
    take(bi);
  }
  const farthest = (wantLand) => {
    let bi = -1, bs = -1;
    for (let i = 0; i < C; i++) {
      if (chosen[i] || cand[i].land !== wantLand) continue;
      const s = minD[i] * (0.85 + 0.3 * cand[i].j);
      if (s > bs) { bs = s; bi = i; }
    }
    return bi;
  };
  while (seeds.length < nLand) { const i = farthest(true); if (i < 0) break; take(i); }
  for (let k = 0; k < nSea; k++) { const i = farthest(false); if (i < 0) break; take(i); }

  tmark('fps');
  // 3. the warp and provinceAt
  const nx = makeNoise3(rnd), ny = makeNoise3(rnd), nz = makeNoise3(rnd);
  const [W1, W2] = ATLAS.WARP;
  const warp = (u) => norm([
    u[0] + W1 * nx(u[0] * 3, u[1] * 3, u[2] * 3) + W2 * nx(u[0] * 9 + 7, u[1] * 9, u[2] * 9),
    u[1] + W1 * ny(u[0] * 3, u[1] * 3, u[2] * 3) + W2 * ny(u[0] * 9, u[1] * 9 + 7, u[2] * 9),
    u[2] + W1 * nz(u[0] * 3, u[1] * 3, u[2] * 3) + W2 * nz(u[0] * 9, u[1] * 9, u[2] * 9 + 7),
  ]);
  const SU = seeds.map((s) => s.u), SL = seeds.map((s) => s.land), NS = seeds.length, PEN = ATLAS.COAST_PEN;
  // index of the province at unit direction u (landKnown: skip the height sample)
  function provinceIndexAt(u, landKnown) {
    const w = warp(u);
    const land = landKnown !== undefined ? landKnown : sampler.height(u) > 0;
    // the nearest seed of the same kind (land or sea) and the nearest of the other kind by the dot
    // product (no acos in the loop); then one comparison with the coast penalty on the other one
    let bSame = -1, dSame = -2, bOther = -1, dOther = -2;
    for (let i = 0; i < NS; i++) {
      const s = SU[i], dd = w[0] * s[0] + w[1] * s[1] + w[2] * s[2];
      if (SL[i] === land) { if (dd > dSame) { dSame = dd; bSame = i; } }
      else if (dd > dOther) { dOther = dd; bOther = i; }
    }
    if (bSame < 0) return bOther < 0 ? 0 : bOther;
    if (bOther < 0) return bSame;
    return Math.acos(clamp(dSame, -1, 1)) <= Math.acos(clamp(dOther, -1, 1)) + PEN ? bSame : bOther;
  }

  tmark('warp');
  // 4. the provinces: samples, biome, region, tier, names, description
  const usedRoots = new Set(), usedNames = new Set();
  const gStart = sampler.gloam(start);
  const startIdx = provinceIndexAt(start);
  const provinces = seeds.map((sd, i) => {
    const pr = mulberry32(hashString(`${S}|province|${i}`));
    const st = { n: 0, land: 0, h: 0, moist: 0, temp: 0, volc: 0, tidal: 0, gloam: 0, nl: 0, rmax: 0 };
    const pts = [sd.u];
    for (let k = 0; k < 40; k++) pts.push(capPoint(sd.u, 0.03 + 0.3 * Math.sqrt((k + 0.5) / 40), k * gold));
    for (const u of pts) {
      const h = sampler.height(u);
      if (u !== sd.u && provinceIndexAt(u, h > 0) !== i) continue;
      st.n++; st.rmax = Math.max(st.rmax, angle(u, sd.u));
      st.tidal += sampler.tidal(u);
      if (h > 0) { st.nl++; st.h += h; st.moist += sampler.moisture(u); st.temp += sampler.temp(u, h); st.volc += sampler.volc(u); }
    }
    st.land = st.nl / Math.max(1, st.n);
    if (st.nl) { st.h /= st.nl; st.moist /= st.nl; st.temp /= st.nl; st.volc /= st.nl; }
    else { st.temp = sampler.temp(sd.u, 0); st.moist = 0.6; }
    st.tidal /= Math.max(1, st.n);
    st.gloam = sampler.gloam(sd.u);
    const biome = biomeOf(st);
    const region = regionOf(sd.u, st.tidal);
    const coastal = st.land > 0.25 && st.land < 0.8;
    // danger: the arc from the start (0 at the start, 1 at its antipode), and the Gloam above the start's
    const d = kmBetween(sd.u, start) / (Math.PI * R_KM);
    let tier = 1 + 9 * Math.pow(d, ATLAS.TIER_EXP) + ATLAS.GLOAM_TIER * clamp((st.gloam - gStart) / 0.35, 0, 1);
    tier = i === startIdx ? 1 : clamp(Math.round(tier), 1, 10);
    // the name
    const words = biome !== 'sea' && coastal && pr() < 0.35 ? LAND.coast : LAND[biome];
    const w = pick(pr, words);
    const adjs = ADJ.filter((a) => a.fit.includes(biome) || (words === LAND.coast && a.fit.includes('coast')));
    let names = null;
    for (let k = 0; k < 30 && !names; k++) {
      const form = adjs.length && pr() < 0.45 ? 'adj' : 'root';
      const cand2 = form === 'adj' ? provinceName('adj', w, pick(pr, adjs), null) : provinceName('root', w, null, rootName(pr, region, usedRoots));
      if (!usedNames.has(cand2.en.toLowerCase())) { usedNames.add(cand2.en.toLowerCase()); names = cand2; }
    }
    if (!names) { names = provinceName('root', pick(pr, LAND[biome]), null, rootName(pr, region, usedRoots)); usedNames.add(names.en.toLowerCase()); }
    const desc = {
      en: `${DESC_BIOME[biome].en} ${DESC_REGION[region].en} ${DESC_TIER[tierBand(tier)].en}`,
      fr: `${DESC_BIOME[biome].fr} ${DESC_REGION[region].fr} ${DESC_TIER[tierBand(tier)].fr}`,
    };
    const ll = latLonOf(sd.u);
    return {
      id: `p${String(i).padStart(2, '0')}`, idx: i, dir: sd.u, land: sd.land, name: names.en, names, biome, region, coastal, tier,
      watched: +sstep(-0.3, 0.5, sd.u[0]).toFixed(3), gloam: +st.gloam.toFixed(3), landShare: +st.land.toFixed(2),
      height: Math.round(st.h), temp: +st.temp.toFixed(1), desc, lat: +ll.lat.toFixed(2), lon: +ll.lon.toFixed(2), rmax: st.rmax,
    };
  });

  tmark('provinces');
  // 5. the places
  const places = [], byId = new Map();
  const placeGrid = new SphereGrid(ATLAS.PLACE_MIN_KM / R_KM), settleGrid = new SphereGrid(ATLAS.SETTLE_MIN_KM / R_KM);
  const add = (p) => {
    places.push(p); byId.set(p.id, p);
    if (!p.host) placeGrid.add(p.dir, p);
    if (SETTLEMENT_KINDS.has(p.kind) || p.kind === 'waystation') settleGrid.add(p.dir, p);
    return p;
  };
  const clearOfStory = (u) => {
    if (kmBetween(u, start) < ATLAS.START_CLEAR_KM) return false;
    for (const sp of STORY_DIRS) if (kmBetween(u, sp.u) < sp.clearKm) return false;
    return true;
  };
  const roomFor = (u, minKm, grid) => {
    let ok = true;
    const rad = minKm / R_KM;
    grid.each(u, rad, (q) => { if (angle(q.dir, u) < rad) { ok = false; return false; } return true; });
    return ok;
  };
  // the fixed places: the starting waystation and Stillwater Hold (atlas.js moves them to where they really are)
  const pStart = provinces[startIdx];
  const nameRnd = mulberry32(hashString(`${S}|fixed`));
  const wsName = placeName('waystation', nameRnd, pStart.region, usedRoots, usedNames);
  add({ id: 'waystation_start', kind: 'waystation', name: wsName.en, names: wsName, dir: start, provinceId: pStart.id, faction: 'wardens', tier: 1, fixed: true });
  const still = capPoint(start, 2.1 / R_KM, Math.PI);
  add({ id: 'stillwater', kind: 'village', name: 'Stillwater Hold', names: { en: 'Stillwater Hold', fr: 'Fort-Eau-Dormante' }, dir: still, provinceId: pStart.id, faction: 'wardens', tier: 1, fixed: true });
  usedNames.add('stillwater hold');

  // candidates per province (land, inside the province, clear of the story places)
  const cands = provinces.map((p) => {
    const pr = mulberry32(hashString(`${S}|cands|${p.id}`));
    const out = [];
    const rMax = Math.max(0.08, Math.min(0.45, (p.rmax || 0.25) * 1.25));
    for (let k = 0; k < ATLAS.CANDS; k++) {
      const u = capPoint(p.dir, rMax * Math.sqrt(pr()), pr() * TAU);
      const h = sampler.height(u);
      if (h < ATLAS.LAND_MIN_M) continue;
      if (provinceIndexAt(u, true) !== p.idx) continue;
      if (!clearOfStory(u)) continue;
      out.push({ u, h, j: pr(), used: false, _f: null });
    }
    return out;
  });
  const feat = (c) => {
    if (c._f) return c._f;
    let coast = false;
    for (let k = 0; k < 4 && !coast; k++) if (sampler.height(capPoint(c.u, 15 / R_KM, k * Math.PI / 2)) <= 0) coast = true;
    const tid = sampler.tidal(c.u), vol = sampler.volc(c.u);
    return (c._f = { coast, tidal: tid, volc: vol, moist: sampler.moisture(c.u), gloam: sampler.gloam(c.u), hot: tid > 1.45 || vol > 0.35 });
  };
  // the best free candidate of province pi that keeps its distances: score(c) higher is better
  const pickCand = (pi, score, opt = {}) => {
    let best = null, bs = -Infinity;
    for (const c of cands[pi]) {
      if (c.used) continue;
      const s = score(c);
      if (!(s > -Infinity) || s <= bs) continue;
      if (!roomFor(c.u, ATLAS.PLACE_MIN_KM, placeGrid)) continue;
      if (opt.settle && !roomFor(c.u, ATLAS.SETTLE_MIN_KM, settleGrid)) continue;
      bs = s; best = c;
    }
    if (best) best.used = true;
    return best;
  };

  tmark('cands');
  // 5a. waystations: provinces in order of distance from the start. Each candidate keeps its
  // distance to the nearest node (filled once per province, kept up as nodes are added).
  const waystations = [places[0]];
  const order = provinces.filter((p) => cands[p.idx].length).sort((a, b) => kmBetween(a.dir, start) - kmBetween(b.dir, start));
  const wsCount = new Map();
  for (const p of order) {
    const cs = cands[p.idx];
    let cx = 0, cy = 0, cz = 0;
    for (const c of cs) {
      cx += c.u[0]; cy += c.u[1]; cz += c.u[2];
      let m = -2;   // the nearest node by the dot product (one acos after the loop)
      const u = c.u;
      for (let k = 0; k < waystations.length; k++) { const v = waystations[k].dir, dd = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; if (dd > m) m = dd; }
      c.ws = Math.acos(clamp(m, -1, 1)) * R_KM;
    }
    const cen = norm([cx, cy, cz]);
    let n = p.idx === startIdx ? 1 : 0;
    const mk = (c) => {
      const pr = mulberry32(hashString(`${S}|ws|${p.id}|${n}`));
      const nm = placeName('waystation', pr, p.region, usedRoots, usedNames);
      const w = add({ id: `${p.id}_waystation_${n + 1}`, kind: 'waystation', name: nm.en, names: nm, dir: c.u, provinceId: p.id, faction: 'wardens', tier: p.tier, h: Math.round(c.h) });
      waystations.push(w); n++;
      for (const q of cs) { const d = kmBetween(w.dir, q.u); if (d < q.ws) q.ws = d; }
    };
    if (n === 0) {
      const c = pickCand(p.idx, (c) => (c.h < 2600 && c.ws >= ATLAS.WS_MIN_KM ? -angle(c.u, cen) - 0.02 * c.j : -Infinity));
      if (c) mk(c);
    }
    while (n > 0 && n < ATLAS.WS_MAX) {
      const c = pickCand(p.idx, (c) => (c.h < 2600 && c.ws > ATLAS.WS_GAP_KM ? c.ws : -Infinity));
      if (!c) break;
      mk(c);
    }
    wsCount.set(p.id, n);
  }

  tmark('waystations');
  // 5b. everything else, province by province
  let dIdx = ATLAS.DUNGEON_IDX0;
  const nailKm = (u) => kmBetween(u, NAILHEAD_DIR);
  for (const p of provinces) {
    const cs = cands[p.idx];
    if (!cs.length) continue;
    const pr = mulberry32(hashString(`${S}|places|${p.id}`));
    const rint = (a, b) => a + Math.floor(pr() * (b - a + 1));
    const counts = {};
    const mkPlace = (kind, c, extra = {}) => {
      counts[kind] = (counts[kind] || 0) + 1;
      const nm = placeName(extra.sub || kind, pr, p.region, usedRoots, usedNames);
      const pl = { id: `${p.id}_${extra.sub || kind}_${counts[kind]}`, kind, name: nm.en, names: nm, dir: c.u || c, provinceId: p.id, tier: p.tier, h: Math.round(c.h || 0) };
      if (FACTION_OF[kind]) pl.faction = FACTION_OF[kind];
      Object.assign(pl, extra);
      if (pl.sub) pl.view = +viewKm(LANDMARK_H[pl.sub] || 10).toFixed(1);
      return add(pl);
    };
    const ice = p.biome === 'ice' || p.biome === 'tundra';
    // settlements
    const nVillage = p.biome === 'ice' || p.tier >= 8 ? rint(0, 1) : rint(1, 2);
    for (let k = 0; k < nVillage; k++) {
      const c = pickCand(p.idx, (c) => (c.h > 1600 || feat(c).hot ? -Infinity : -c.h / 800 + feat(c).moist + (feat(c).coast ? 0.4 : 0) + 0.5 * c.j), { settle: true });
      if (c) mkPlace('village', c);
    }
    if (pr() < 0.35 + 0.1 * (1 - p.watched)) {
      const c = pickCand(p.idx, (c) => (c.h > 2400 ? -Infinity : c.h / 1500 + 0.6 * c.j), { settle: true });
      if (c) mkPlace('archive', c);
    }
    let shrine = null;
    const nail = clamp(1 - nailKm(p.dir) / 5000, 0, 1);
    if (pr() < clamp(0.12 + 0.45 * p.watched + 0.4 * nail, 0, 0.9)) {
      const c = pickCand(p.idx, (c) => feat(c).gloam + 0.4 * c.j, { settle: true });
      if (c) shrine = mkPlace('shrine', c);
    }
    const nCamp = ice || p.biome === 'desert' ? rint(0, 1) : rint(1, 2);
    for (let k = 0; k < nCamp; k++) {
      const c = pickCand(p.idx, (c) => (c.h > 2200 ? -Infinity : (p.biome === 'forest' ? 0.3 : 0) + feat(c).moist * 0.5 + c.j), { settle: true });
      if (c) mkPlace('camp', c);
    }
    // landmarks
    const nLand = rint(2, 4), lms = [];
    for (let k = 0; k < nLand; k++) {
      const hotShare = cs.slice(0, 12).filter((c) => feat(c).hot).length / Math.max(1, Math.min(12, cs.length));
      const coastShare = cs.slice(0, 12).filter((c) => feat(c).coast).length / Math.max(1, Math.min(12, cs.length));
      const wts = {
        monolith: 2, spire: 1, ringfall_crater: 1.2, giant_bones: ['steppe', 'desert', 'tundra', 'downs'].includes(p.biome) ? 1.4 : 0.4,
        drowned_ruin: coastShare > 0 ? 2.5 : 0, petrified_forest: p.biome === 'desert' || p.biome === 'steppe' ? 2 : 0.2,
        vent: hotShare > 0 || p.biome === 'volcanic' ? 3 : 0,
      };
      let tot = 0; for (const v of Object.values(wts)) tot += v;
      let r = pr() * tot, sub = 'monolith';
      for (const [kk, v] of Object.entries(wts)) { r -= v; if (r <= 0) { sub = kk; break; } }
      const fit = {
        monolith: (c) => c.j, spire: (c) => c.h / 1000 + c.j * 0.5, ringfall_crater: (c) => (c.h < 2500 ? c.j : -Infinity),
        giant_bones: (c) => c.j - feat(c).moist, drowned_ruin: (c) => (feat(c).coast && c.h < 200 ? c.j : -Infinity),
        petrified_forest: (c) => (feat(c).moist < 0.45 ? c.j : -Infinity), vent: (c) => (feat(c).hot ? feat(c).tidal + feat(c).volc + c.j * 0.3 : -Infinity),
      }[sub];
      let c = pickCand(p.idx, fit);
      if (!c && sub !== 'monolith') { sub = 'monolith'; c = pickCand(p.idx, (x) => x.j); }
      if (c) lms.push(mkPlace('landmark', c, { sub }));
    }
    // dungeons: those that belong to a host first, then the kinds of the ground, then barrows
    const target = rint(2, 5), dg = [];
    const attach = (host, kind, km0, km1) => {
      for (let k = 0; k < 8; k++) {
        const u = capPoint(host.dir, (km0 + pr() * (km1 - km0)) / R_KM, pr() * TAU);
        const h = sampler.height(u);
        if (h < ATLAS.LAND_MIN_M || !clearOfStory(u)) continue;
        return u;
      }
      return null;
    };
    if (shrine && pr() < 0.8) { const u = attach(shrine, 'heard_catacomb', 0.25, 0.4); if (u) mkDungeonNamed('heard_catacomb', u, shrine); }
    for (const lm of lms) {
      if (dg.length >= target) break;
      if (lm.sub === 'ringfall_crater' && pr() < 0.7) { const u = attach(lm, 'ringfall_pit', 0.3, 0.6); if (u) mkDungeonNamed('ringfall_pit', u, lm); }
      else if ((lm.sub === 'monolith' || lm.sub === 'spire') && pr() < 0.5) { const u = attach(lm, 'founder_vault', 1, 2.5); if (u) mkDungeonNamed('founder_vault', u, lm); }
    }
    if (dg.length < target) {
      const c = pickCand(p.idx, (c) => (feat(c).hot ? feat(c).tidal + feat(c).volc + c.j * 0.2 : -Infinity));
      if (c) mkDungeonNamed(c.h < 300 && feat(c).coast ? 'tidal_rift' : 'lava_tube', c);
    }
    if (dg.length < target && pr() < 0.25) { const c = pickCand(p.idx, (c) => c.j); if (c) mkDungeonNamed('founder_vault', c); }
    while (dg.length < target) {
      const c = pickCand(p.idx, (c) => (c.h < 2500 ? c.j : -Infinity));
      if (!c) break;
      mkDungeonNamed('barrow', c);
    }
    function mkDungeonNamed(kind, at, host = null) {
      counts.dungeon = (counts.dungeon || 0) + 1;
      const nm = placeName(kind, pr, p.region, usedRoots, usedNames);
      const u = at.u || at;
      const pl = { id: `${p.id}_${kind}_${counts.dungeon}`, kind: 'dungeon', dungeonKind: kind, name: nm.en, names: nm, dir: u, provinceId: p.id, tier: p.tier, h: Math.round(at.h || sampler.height(u)), region: p.region, dIdx: dIdx++ };
      pl.seed = hashString(`${S}|${pl.id}`);
      if (host) pl.host = host.id;
      dg.push(pl);
      return add(pl);
    }
  }

  tmark('places');
  const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return makeAtlas({ seed: S, provinces, places, byId, provinceIndexAt, startIdx, start, ms, landShare, sampler, wsCount });
}
const STORY_DIRS = STORY_PLACES.map((p) => ({ id: p.id, u: dirOf(p.lat, p.lon), clearKm: p.clearKm }));

// ---------- the Atlas object ----------
function makeAtlas(o) {
  const nearGrid = new SphereGrid(40 / R_KM);
  for (const p of o.places) nearGrid.add(p.dir, p);
  const provById = new Map(o.provinces.map((p) => [p.id, p]));
  const A = {
    seed: o.seed, provinces: o.provinces, places: o.places, byId: o.byId, start: o.start, ms: o.ms, landShare: o.landShare,
    startProvince: o.provinces[o.startIdx],
    provinceIndexAt: o.provinceIndexAt,
    provinceAt: (u) => o.provinces[o.provinceIndexAt(u)],
    province: (id) => provById.get(id) || null,
    place: (id) => o.byId.get(id) || null,
    filter(f = {}) {
      return o.places.filter((p) => (!f.kind || (Array.isArray(f.kind) ? f.kind.includes(p.kind) : p.kind === f.kind))
        && (!f.provinceId || p.provinceId === f.provinceId) && (!f.dungeonKind || p.dungeonKind === f.dungeonKind)
        && (!f.faction || p.faction === f.faction));
    },
    // places within km of unit direction u: fn(place, km) (only up to ~120 km)
    near(u, km, fn) {
      const rad = km / R_KM;
      nearGrid.each(u, rad, (p) => { const a = angle(p.dir, u); if (a <= rad) fn(p, a * R_KM); });
    },
    // move a fixed place (the start's waystation, Stillwater) to where the game put it
    moveFixed(id, u) {
      const p = o.byId.get(id);
      if (!p || !p.fixed || !Array.isArray(u) || u.length !== 3 || !u.every(Number.isFinite)) return false;
      const n = norm(u);
      if (angle(n, p.dir) < 1e-9) return false;
      for (const [, b] of nearGrid.m) { const i = b.indexOf(p); if (i >= 0) b.splice(i, 1); }
      p.dir = n; nearGrid.add(n, p);
      return true;
    },
  };
  return A;
}

// ---------- discovery, saved per planet ----------
export class AtlasSave {
  constructor(storage) { this.storage = storage || null; this.fp = null; this.known = new Set(); this.entered = new Set(); this.lit = new Set(); this.dirty = false; }
  static key(fp) { return `talveno-atlas-v${ATLAS_VERSION}|${fp}`; }
  loadForPlanet(fp) {
    this.fp = fp; this.known = new Set(); this.entered = new Set(); this.lit = new Set(); this.dirty = false;
    let raw = null;
    try { raw = this.storage ? JSON.parse(this.storage.getItem(AtlasSave.key(fp)) || 'null') : null; } catch { raw = null; }
    this.fromJSON(raw);
    return this;
  }
  fromJSON(raw) {
    this.known = new Set(); this.entered = new Set(); this.lit = new Set();
    if (!raw || typeof raw !== 'object' || raw.v !== ATLAS_VERSION) return;
    const ok = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.length < 80) : []);
    this.known = new Set(ok(raw.known)); this.entered = new Set(ok(raw.entered)); this.lit = new Set(ok(raw.lit));
  }
  toJSON() { return { v: ATLAS_VERSION, known: [...this.known], entered: [...this.entered], lit: [...this.lit] }; }
  know(id) { if (this.known.has(id)) return false; this.known.add(id); this.dirty = true; return true; }
  enter(id) { if (this.entered.has(id)) return false; this.entered.add(id); this.dirty = true; return true; }
  light(id) { if (this.lit.has(id)) return false; this.lit.add(id); this.dirty = true; return true; }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(AtlasSave.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}

// ---------- what you can see (4 Hz in atlas.js) ----------
// Is place p seen from a player at unit direction u, eyeAboveGround m over the place's
// ground (the curve hides it past viewKm), km away? Settlements show within 2 km,
// dungeons only when found (dungeons.js 'discovered'), waystations within 3 km.
export function seenFrom(p, km, eyeAbove = 1.8) {
  if (p.kind === 'landmark') return km <= viewKm(LANDMARK_H[p.sub] || 10, Math.max(1.8, eyeAbove));
  if (p.kind === 'dungeon') return km <= 0.06;
  if (p.kind === 'waystation') return km <= 3;
  return km <= 2;
}
