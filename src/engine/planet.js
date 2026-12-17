// The shape of the moon, as a formula of the seed.
// height(direction) gives the ground's height above sea level in metres.
// Detail goes down to whatever size is asked for (minWave), so far chunks
// only pay for big shapes and near chunks get every pebble-scale bump.

import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { MOON_RADIUS_KM } from '../environment.js';
import { sampleMapCubic, sampleMap, sampleLast, nearRivers, LAST, VS, DS, FS, RIVER_MIN } from './tectonics.js';
import { channelWidth, channelDepth } from './rivers.js'; // RIVERS: the locked channel size
import { mineralAt as queryMineral, MINERALS, MineralId, placerAfterQuery } from './minerals.js'; // DIG: placerAfterQuery
import { LANDFORMS, makeLandformCtx, applyLandforms } from './landforms/index.js'; // LANDFORMS
import { makeGothic, makeFields, makeOut, ashSteppe, peatBog, slateTerraces, obsidianRidges, basaltColumns } from './gothic.js'; // GOTHIC

export const R = MOON_RADIUS_KM * 1000;   // sea-level radius, metres
export const MAX_UP = 9000;               // highest peaks (m above sea)
export const MAX_DOWN = 9000;             // deepest sea floor (m below sea)

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// the larger of a and b, rounded off over k metres (no crease where they meet)
const smax = (a, b, k) => { const d = Math.abs(a - b); return d >= k ? Math.max(a, b) : Math.max(a, b) + (k - d) * (k - d) / (4 * k); };
// Rock layers: beds LAYER metres thick; about a third are hard (sandstone,
// basalt, limestone), the rest soft (shale, clay). Bed j is the one between
// heights j * LAYER and (j + 1) * LAYER, before the shift.
export const LAYER = 25;
export const hardBed = (j) => { const s = Math.sin(j * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) < 0.3; };
// The hard beds just below and above a (shifted) height: their tops, in
// shifted metres, go to BEDS[0] and BEDS[1].
const BEDS = [0, 0];
const FALL = [0, 0, 0, 0];
function bedsAround(hs) {
  const j = Math.floor(hs / LAYER);
  let lo = j; while (lo > j - 16 && !hardBed(lo)) lo--;
  let hi = j + 1; while (hi < j + 17 && !hardBed(hi)) hi++;
  BEDS[0] = lo * LAYER; BEDS[1] = hi * LAYER;
  return BEDS;
}
const VK = new Int32Array(12), VDIST = new Float64Array(12);
const FK = new Int32Array(8), DK = new Int32Array(8), CN = new Int32Array(4);

// Fade factor for an octave of wavelength w when nothing finer than minWave is wanted.
const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);
const HW = [0, 0];
const Q_MIN = RIVER_MIN; // smallest river drawn (m³/s, about a large stream)
const frac = (v) => v - Math.floor(v);

// GOTHIC: the dark-fantasy landforms (gothic.js, ROCKS.md "Gothic profiles"):
// basalt columns, obsidian ridges, slate terraces, ash steppes, peat bogs.
// One switch for all of them; a shape can also turn them off with shape.gothic = null.
export const GOTHIC = true;
const GF = makeFields(), GO = makeOut();
// what the last heightWater call found for the gothic materials, for mineralAt
const GLAST = { x: NaN, y: NaN, z: NaN, h: 0, cover: -1, rock: -1, rockDepth: 0 };
const GCOVER = new Set([1, 2, 3, 4, 18, 19]);            // soil, sand, gravel, clay, peat, ash (MineralId)
const GROCK = new Set([5, 6, 7, 8, 9, 10, 11, 12, 20]);  // bedrock kinds (not ore, crystal or ice)
// LANDFORMS: the shared context for landforms/index.js, and what it chose last for mineralAt
const LC = makeLandformCtx();
const LLAST = { x: NaN, y: NaN, z: NaN, h: 0, cover: -1, rock: -1, rockDepth: 0 };
// RIVERS: what the last heightWater call found by the rivers: loose cover (MineralId:
// gravel on bars and fans, sand and clay in estuaries and oxbows) and the feature
// (RIVER_KIND), for mineralAt and the tests
export const RLAST = { x: NaN, y: NaN, z: NaN, cover: -1, kind: 0 };
export const RIVER_KIND = { NONE: 0, CHANNEL: 1, OXBOW: 2, SCAR: 3, BAR: 4, FAN: 5, ESTUARY: 6, BRAID: 7, DELTA: 8 };
const WQ = [0, 0, 0]; // RIVERS: the meander warp's scratch
// (plain numbers: minerals.js imports this file, so MineralId may not exist yet while it loads)

export class PlanetShape {
  constructor(seed) {
    this.seed = seed;
    const rnd = mulberry32(hashString(String(seed)));
    this.nC = makeNoise3(rnd);  // continents
    this.nB = makeNoise3(rnd);  // mountain belts
    this.nM = makeNoise3(rnd);  // mountain crests
    this.nH = makeNoise3(rnd);  // hills
    this.nD = makeNoise3(rnd);  // fine detail
    this.nW = makeNoise3(rnd);  // moisture
    this.nX = makeNoise3(rnd);  // domain warp
    this.off = [rnd() * 100, rnd() * 100, rnd() * 100];
    this.gothic = GOTHIC ? makeGothic(seed) : null; // GOTHIC
    this.baseAt = (ux, uy, uz) => sampleMapCubic(this.map, this.map.height, ux, uy, uz); // GOTHIC: bog pools' level
  }

  // The world map from tectonics.js (plates, erosion, rivers). Until it is
  // set, the older all-noise formula below is used.
  setMap(map) { this.map = map; }
  // MineralId at (x, y, z) metres from the moon's centre (minerals.js, LANDFORMS.md).
  mineralAt(x, y, z) {
    const m = queryMineral(this, x, y, z);
    if (m === MineralId.AIR) return m;
    { // RIVERS: gravel bars and fans, sand and mud in estuaries and oxbows
      const r = Math.hypot(x, y, z);
      if (RLAST.x === x / r && RLAST.y === y / r && RLAST.z === z / r && RLAST.cover >= 0 && GCOVER.has(m)) {
        // DIG hook (see minerals.js placerAfterQuery): placer gold at the bottom of gravel bars
        if (RLAST.cover === MineralId.GRAVEL && placerAfterQuery(this, x, y, z)) return MineralId.PLACER_GOLD;
        return RLAST.cover;
      }
    }
    { // LANDFORMS: sand on dunes and spits, salt on salt flats, ice on glaciers...
      const r = Math.hypot(x, y, z);
      if (LLAST.x === x / r && LLAST.y === y / r && LLAST.z === z / r) {
        if (LLAST.cover >= 0 && GCOVER.has(m)) return LLAST.cover;
        if (LLAST.rock >= 0 && GROCK.has(m) && LLAST.h - (r - R) < LLAST.rockDepth) return LLAST.rock;
      }
    }
    if (!this.gothic) return m;
    // GOTHIC: queryMineral's own heightWater call was for this column, so GLAST
    // holds its gothic materials: ash or peat for the loose cover, basalt or
    // obsidian for the rock near the top
    const r = Math.hypot(x, y, z);
    if (GLAST.x !== x / r || GLAST.y !== y / r || GLAST.z !== z / r) return m;
    if (GLAST.cover >= 0 && GCOVER.has(m)) return GLAST.cover;
    if (GLAST.rock >= 0 && GROCK.has(m) && GLAST.h - (r - R) < GLAST.rockDepth) return GLAST.rock;
    return m;
  }
  get mineralNames() { return MINERALS.map((m) => m.name); }

  // Height above sea level (m) for a unit direction.
  height(x, y, z, minWave = 1) {
    if (this.map) { this.heightWater(x, y, z, minWave, HW); return HW[0]; }
    return this.noiseHeight(x, y, z, minWave);
  }

  // Ground height and water surface height together (out[0], out[1]).
  // The water surface is sea level, or a river's or lake's own level inland.
  heightWater(x, y, z, minWave, out) {
    const map = this.map;
    if (!map) { out[0] = this.noiseHeight(x, y, z, minWave); out[1] = 0; return out; }
    const base = sampleMapCubic(map, map.height, x, y, z);
    const node = LAST.node;
    // All 4 corner nodes of the current map cell so volcanoes, fans & deltas never clip along cell midlines (ti=0.5)
    const cS = map.S, cIds = map.ids, cO = LAST.base + LAST.j * cS + LAST.i;
    CN[0] = cIds[cO]; CN[1] = cIds[cO + 1]; CN[2] = cIds[cO + cS]; CN[3] = cIds[cO + cS + 1];
    const layerHere = map.layer ? sampleLast(map, map.layer) : -1, shiftHere = map.shift ? sampleLast(map, map.shift) : 0;
    const glacHere = map.glac ? sampleLast(map, map.glac) : 0;
    const mnt = clamp(sampleMapCubic(map, map.mount, x, y, z), 0, 1);
    // volcanoes near here: unique union across all 4 corner nodes of the cell
    let nv = 0, vw = 0;
    const V = map.vol;
    if (map.vnear) for (let ci = 0; ci < 4; ci++) {
      const cn = CN[ci];
      for (let s = 0; s < 3; s++) {
        const k = map.vnear[cn * 3 + s];
        if (k < 0) break;
        let dup = false;
        for (let u = 0; u < nv; u++) if (VK[u] === k) { dup = true; break; }
        if (dup) continue;
        const o = k * VS, dx = x - V[o], dy = y - V[o + 1], dz = z - V[o + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * R;
        if (d > V[o + 15] * 1.25) continue;
        if (nv < 12) { VK[nv] = k; VDIST[nv++] = d; }
        vw = Math.max(vw, 1 - smooth(0.5 * V[o + 15], V[o + 15], d));
      }
    }
    const land = smooth(-40, 250, base);
    let h = base;
    const wx = x + 0.08 * this.nX(x * 3 + 7, y * 3, z * 3);
    const wy = y + 0.08 * this.nX(x * 3, y * 3 + 7, z * 3);
    const wz = z + 0.08 * this.nX(x * 3, y * 3, z * 3 + 7);

    // mountains: rough where the plates pushed the land up, and wherever it stands high
    const mw = clamp(mnt * 1.3 + 0.8 * smooth(900, 3600, base), 0, 1) * land * (1 - vw);
    if (mw > 0.001) {
      let s = 0, amp = 0.5, fq = R / 16000, wgt = 1; // only shapes smaller than the map's grid
      for (let i = 0; i < 20; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nM(wx * fq, wy * fq, wz * fq));
        v *= v; v *= wgt;
        wgt = clamp(v * 1.8, 0, 1);
        s += amp * v * k; amp *= 0.6; fq *= 2.07;
      }
      let pk = 0; amp = 1; fq = R / 9000; wgt = 1;
      for (let i = 0; i < 12; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nH(wx * fq + 5, wy * fq, wz * fq));
        v *= v; v *= wgt; wgt = clamp(v * 2, 0, 1);
        pk += amp * v * k; amp *= 0.5; fq *= 2.1;
      }
      // only upwards: the map's height is the valley floor, peaks rise above it
      h += mw * s * 2200 + mw * mw * pk * 700;
    }
    // hills and plains
    let hl = 0, a = 1, f = R / 14000;
    for (let i = 0; i < 5; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      hl += a * k * this.nH(wx * f, wy * f, wz * f);
      a *= 0.5; f *= 2.1;
    }
    h += (1 - vw) * Math.max(0, hl + 0.8) * 0.55 * (30 + 260 * land * (0.2 + 0.8 * this.nB(x * 13, y * 13, z * 13) ** 2)); // hills rise from the plains
    // abyssal hills on the deep sea floor
    h += (1 - smooth(-4000, -2500, base)) * 220 * this.nH(wx * 140, wy * 140, wz * 140);
    // fine detail
    const rough = 0.25 + 0.75 * clamp(h / 2500, 0, 1) + 0.3 * mw;
    let d = 0; a = 1; f = 600;
    for (let i = 0; i < 16; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      d += a * k * this.nD(x * f, y * f, z * f);
      a *= 0.57; f *= 2.0;
    }
    h += d * 110 * rough * (1 - 0.7 * vw);

    // GOTHIC (gothic.js): the fields of this column, then ash steppes, peat bogs
    // and slate terraces, before the cones and rivers so they cut through them
    const G = this.gothic;
    let gCover = -1, gRock = -1, gRockDepth = 0, gWl = -1e9, gFloor = 0, gObs = false, gCol = false;
    if (G) {
      const f = GF;
      const volcMap = map.volc ? clamp(sampleLast(map, map.volc), 0, 1) : 0;
      let cone = 0, bas = 0, obs = 0;
      for (let q = 0; q < nv; q++) {
        const o = VK[q] * VS, dist = VDIST[q], t = dist / V[o + 5];
        if (t > 1.05) continue;
        const k = 1 - smooth(0.85, 1.05, t);
        cone = Math.max(cone, k);
        if (V[o + 8] === 1) bas = Math.max(bas, k); // shields: basalt
        else if (V[o + 10] < 0.5) // young cones: obsidian near the top, but not in the crater
          obs = Math.max(obs, (1 - smooth(0.28, 0.4, t)) * (1 - smooth(0.35, 0.5, V[o + 10])) * smooth(V[o + 6], 1.25 * V[o + 6], dist));
      }
      const lay = layerHere > 0 ? layerHere : 0;
      // lava plains: strong volcanism away from cones and mountains
      bas = Math.max(bas, smooth(0.4, 0.55, volcMap) * (1 - smooth(0.3, 0.5, mnt)) * (1 - cone));
      f.volc = Math.max(volcMap, cone);
      f.basalt = bas; f.obsidian = obs;
      f.slate = smooth(0.4, 0.5, mnt) * (1 - smooth(0.35, 0.45, lay)) * (1 - cone);
      f.mw = mw; f.relief = mw * (2200 + 700 * mw);
      f.base = base; f.land = smooth(-5, 15, base); f.minWave = minWave;
      f.temp = this.temperature(y, base);
      f.moist = f.land > 0 && base < 800 && mw < 0.4 && f.temp > -4 && f.temp < 9 && f.volc < 0.08 ? this.moisture(x, y, z) : 0;
      f.baseAt = this.baseAt;
      if (f.land > 0) {
        const px = x * R, py = y * R, pz = z * R;
        if (ashSteppe(G, px, py, pz, x, y, z, f, h, GO) > 0) { h += GO.dh; if (GO.w > 0.4) gCover = GO.mat; }
        if (peatBog(G, px, py, pz, x, y, z, f, h, GO) > 0) {
          h += GO.dh; if (GO.w > 0.4) gCover = GO.mat;
          if (GO.wl > -1e8) { gWl = GO.wl; gFloor = h; }
        }
        if (slateTerraces(G, px, py, pz, x, y, z, f, h, GO) > 0) h += GO.dh;
        gObs = f.obsidian > 0 && f.volc > 0.6;
        gCol = f.basalt > 0 && f.volc > 0.3 && minWave < 6;
      }
    }

    // volcanoes: the cone, its crater or caldera, and a lake in some of them
    let wl = 0;
    for (let q = 0; q < nv; q++) {
      const o = VK[q] * VS, dist = VDIST[q];
      const H = V[o + 4], rc = V[o + 6], cd = V[o + 7], type = V[o + 8], age = V[o + 10], sd = V[o + 11];
      // angle round the volcano, for lava lobes and gullies
      const ex = V[o + 12], ey = V[o + 13], ez = V[o + 14];
      const cx = V[o], cy = V[o + 1], cz = V[o + 2];
      const fx = cy * ez - cz * ey, fy = cz * ex - cx * ez, fz = cx * ey - cy * ex;
      const px = x - cx, py = y - cy, pz = z - cz;
      const ang = Math.atan2(px * fx + py * fy + pz * fz, px * ex + py * ey + pz * ez);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      // lava flows make the outline lobed (but not round the crater, so its rim stays level)
      const lobe = smooth(rc, rc + 0.3 * V[o + 5], dist);
      const Rb = V[o + 5] * (1 + lobe * (0.16 * this.nX(ca * 1.3 + sd, sa * 1.3, sd) + 0.07 * this.nX(ca * 4 + sd, sa * 4 + 3, sd)));
      const t = dist / Rb;
      if (t >= 1) continue;
      const prof = (u) => (type === 0 ? (1 - u) * (1 - u) : (1 - u * u) * (1 - u * u));
      let z0;
      if (dist > rc) z0 = H * prof(t);
      else {
        // inside the crater: steep walls, and a flat floor in calderas
        const u = dist / rc, rim = H * prof(rc / Rb);
        const bowl = rc > 1500 ? 1 - smooth(0.7, 1, u) : 1 - u * u;
        z0 = rim - cd * bowl;
      }
      const ur = (dist / rc - 1) / 0.15;
      z0 += 0.15 * cd * Math.exp(-ur * ur); // a raised lip round the rim
      // gullies running down the flanks, deeper on old volcanoes
      const gN = clamp(V[o + 5] / 2200, 2, 9);
      const g = this.nX(ca * gN + sd, sa * gN, dist / 3000 + sd);
      const slope = 4 * t * (1 - t);
      z0 -= (40 + 260 * age) * Math.min(1.5, H / 2500) * slope * (1 - smooth(0.03, 0.2, Math.abs(g)));
      // older ones lose their sharp shape
      const hv = V[o + 3] + z0 + d * (18 + 30 * age);
      h = smax(h, hv, 120);
      if (V[o + 9] > -1e8 && dist < rc) wl = Math.max(wl, V[o + 9]);
    }
    if (gObs && obsidianRidges(G, x * R, y * R, z * R, x, y, z, GF, h, GO) > 0) { // GOTHIC: on the young cones
      h += GO.dh;
      if (GO.w > 0.4) { gRock = GO.mat; gRockDepth = 40; }
    }

    // layered rock (plateaus away from the mountains): soft beds wear back
    // into slopes and hard beds stand as cliffs, so hills become mesas and
    // buttes, and valleys become canyons with stepped walls
    const layered = (layerHere >= 0 ? layerHere * smooth(80, 400, base) : this.layered(x, y, z, base)) * (1 - vw) * (1 - smooth(0.15, 0.5, mw));
    let floorLev = -1e9; // the river's or lake's level nearby: cliffs never cut below it
    let chan = 0;        // 1 in the middle of a river's channel, 0 outside it
    let rivA = -1, rivT = 0, rivBd = 1e9, rivEdge = 0, rivW = -1e9, rivDepth = 0, rivHw = 0; // the nearest river, for the deltas

    // RIVERS: alluvial fans, cones of gravel spread where a steep mountain
    // stream comes out onto a flat basin (tectonics.js map.fans). Added before
    // the rivers, so each river cuts its own trench through its fan.
    let rCover = -1, rKind = 0; // what the rivers left here (RLAST, for mineralAt and the tests)
    let nfk = 0;
    if (map.fnear && base > 0) {
      for (let ci = 0; ci < 4; ci++) for (let q = 0; q < 2; q++) {
        const k = map.fnear[CN[ci] * 2 + q];
        if (k < 0) break;
        let dup = false;
        for (let u = 0; u < nfk; u++) if (FK[u] === k) { dup = true; break; }
        if (!dup && nfk < 8) FK[nfk++] = k;
      }
    }
    for (let fi = 0; fi < nfk; fi++) {
      const k = FK[fi];
      const Fa = map.fans, o = k * FS;
      const vx = x - Fa[o], vy = y - Fa[o + 1], vz = z - Fa[o + 2];
      const along = (vx * Fa[o + 3] + vy * Fa[o + 4] + vz * Fa[o + 5]) * R;
      const sx2 = Fa[o + 1] * Fa[o + 5] - Fa[o + 2] * Fa[o + 4], sy2 = Fa[o + 2] * Fa[o + 3] - Fa[o] * Fa[o + 5], sz2 = Fa[o] * Fa[o + 4] - Fa[o + 1] * Fa[o + 3];
      const side = (vx * sx2 + vy * sy2 + vz * sz2) * R;
      const dist = Math.hypot(along, side), Rf = Fa[o + 6];
      if (dist > Rf * 1.25) continue;
      const ang = Math.atan2(side, along), half = Fa[o + 8], sd = Fa[o + 9];
      const u = dist / (Rf * (1 + 0.15 * this.nX(ang * 2.1 + sd, sd, 4.4) + 0.06 * this.nX(ang * 7 + sd, sd + 3, 1.3)));
      if (u >= 1) continue;
      // a sector opening downstream, rounded off at the apex (the valley's mouth)
      const w = Math.max(1 - smooth(0.7, 1, Math.abs(ang) / half), 1 - smooth(0.03 * Rf, 0.1 * Rf, dist)) * smooth(0, 30, base) * (1 - smooth(0.8, 1, u));
      if (w <= 0) continue;
      let dh = Fa[o + 7] * Math.pow(1 - u, 1.6) + 6 * d; // a smooth concave cone, burying the small hills
      // braided distributary channels: shallow radial grooves of dry gravel
      if (minWave < 80) {
        const g = Math.abs(Math.sin(ang * (6 + 5 * frac(sd)) + 1.6 * this.nX(dist / 900 + sd, sd, 2.2)));
        dh -= (1 - smooth(0.04, 0.3, g)) * (0.5 + 2.5 * (1 - u)) * keep(80, minWave);
      }
      const hf = base + dh;
      if (hf > h) h += (hf - h) * w;
      if (w > 0.5 && u < 0.9) { rCover = 3; rKind = 5; }
    }

    // rivers: valleys, flood plains and channels, carved down to the river's level
    if (land > 0 || base > -200) {
      // meanders: rivers wind instead of following the map's straight lines
      // (glaciers straightened their valleys: little winding where the ice was)
      this.riverWarp(x, y, z, glacHere, WQ);
      const qx = WQ[0], qy = WQ[1], qz = WQ[2];
      // the nearest river (measured from its bank)
      let best = Infinity, bd = 0, bq = 0, lakeLev = -1e9, bA = 0, bB = 0, bt = 0;
      let bts = -1;
      nearRivers(map, qx, qy, qz, R, Q_MIN, (A, B, t, dist) => {
        let q = map.flow[A] + (map.flow[B] - map.flow[A]) * t * 0.5;
        let ts = -1;
        if (map.spring[A]) {
          // the river starts at a spring part-way down the first stretch, and widens from there
          ts = 0.1 + 0.3 * frac(A * 0.6180339);
          if (t < ts - 0.12) return;
          q *= 0.03 + 0.97 * smooth(ts, ts + 0.35, t);
        }
        const hw = 0.5 * channelWidth(q);
        if (dist - hw < best) { best = dist - hw; bd = dist; bq = q; bA = A; bB = B; bt = t; bts = ts; lakeLev = map.lake[A] > -1e8 ? map.lake[A] : -1e9; }
      });
      if (best < Infinity) {
        const h0 = h;
        const pre = bts >= 0 && bt < bts; // above the spring: a dry valley head
        const hw = 0.5 * channelWidth(bq);         // half the channel's width (m): 3.0 Q^0.5 wide (rivers.js)
        const depth = channelDepth(bq);            // channel depth (m): 0.35 Q^0.4
        const P = map.P;
        const ax = P[bA * 3], ay = P[bA * 3 + 1], az = P[bA * 3 + 2];
        const ex = P[bB * 3] - ax, ey = P[bB * 3 + 1] - ay, ez = P[bB * 3 + 2] - az;
        const L = R * Math.hypot(ex, ey, ez);
        // the river's (or lake's) level here: from the map's levels, which never
        // rise downstream, so neither does this
        const lev0 = this.riverLevel(map, bA, bB, bt);
        // glaciers: how strongly the ice shaped this valley, and how far below
        // the floor it scoured near the sea (a fjord, flooded by the sea).
        // The fjord's depth only grows downstream, so it only lowers the water.
        let gU = 0, fd = 0;
        if (map.glac && lakeLev < -1e8) {
          gU = map.glac[bA] + (map.glac[bB] - map.glac[bA]) * bt;
          fd = map.fjord[bA] + (map.fjord[bB] - map.fjord[bA]) * bt;
        }
        const lev = lev0 - fd;
        const run = lakeLev < -1e8 && !pre; // a running river here (not a lake, not above its spring)
        // RIVERS: where along the river and on which side of it this point is
        // (u along the map's stretch, v across, + to the left), in the meandered
        // frame, for the oxbows and braids
        const cx = ax + ex * bt, cy = ay + ey * bt, cz = az + ez * bt;
        const sgn = ((qx - cx) * (qy * ez - qz * ey) + (qy - cy) * (qz * ex - qx * ez) + (qz - cz) * (qx * ey - qy * ex)) >= 0 ? 1 : -1;
        const u = bt * L, v = sgn * bd;
        const S = run ? this.riverSlope(map, bA, bB, bt) : 0;
        // RIVERS: lowland rivers (big, gentle, never under ice) wander over
        // broad flood plains, leaving oxbow lakes and meander scars behind
        const lowl = run ? smooth(120, 500, bq) * (1 - smooth(0.0007, 0.002, S)) * (1 - smooth(0.05, 0.3, gU)) * (1 - smooth(0.3, 0.6, layered)) : 0;
        // RIVERS: braided rivers: steep, loaded with gravel from glaciers or
        // mountains, they spread into several wandering channels between bars
        let braid = 0;
        if (run && fd < 1 && frac(bA * 0.7548777 + 0.31) < 0.75) {
          const sed = Math.max(smooth(0.2, 0.5, mnt), smooth(0.05, 0.35, gU), map.glacier ? smooth(0.1, 0.5, map.glacier[bA]) : 0);
          braid = sed * smooth(30, 90, bq) * smooth(0.0012, 0.0028, S) * (1 - smooth(0.012, 0.025, S)) * (1 - smooth(0.4, 0.7, layered));
        }
        const hb = hw * (1 + 3.5 * braid);         // the braided belt's half width
        // RIVERS: estuaries: a funnel of tidal water widening to the sea where
        // a river reaches it without building a delta (map.estu: its half width
        // at the first sea point), a drowned valley with mudflats at its sides
        const estW = run && fd < 1 ? this.estuaryWidth(map, bA, bB, bt, hw) : 0;
        // flat flood plain each side: broad along the lowland rivers
        let plain = hw * (3 + 20 * lowl) + 40 + 400 * lowl;
        plain = Math.max(plain, hb * 1.3 + 40 - hw, estW * 1.2 + 60 - hw);
        // hills and mountains settle smoothly onto the flood plain: the steeper
        // the relief, the wider the valley it needs
        const relief = h - lev - 0.8;
        let att = smooth(hw + plain * 0.5, hw + plain + (500 + 5 * Math.abs(relief)) * (1 - 0.7 * layered), bd);
        if (gU > 0.01) {
          // a glacier's trough: a wide flat floor and steep walls (U, not V)
          const Wu = hw + plain + Math.min(2500, 120 + 40 * Math.sqrt(bq)) + 1.5 * fd; // fjords are broad
          const uu = clamp((bd - Wu) / (250 + 0.9 * Math.abs(relief)), 0, 1);
          att += (uu * uu * (2 - uu) - att) * gU;
        }
        if (relief > 0) {
          h = lev + 0.8 + relief * att;
          // RIVERS: river terraces: benches left on the valley sides by older,
          // higher flood plains, at the same heights above the river all along it
          if (run && minWave < 400 && gU < 0.3 && bq > 40 && bd > hw + plain * 0.5) {
            const tr = smooth(40, 150, bq) * (1 - smooth(0.05, 0.3, gU)) * (frac(bA * 0.5698403 + 0.17) < 0.6 ? 1 : 0) * (1 - smooth(0.4, 0.7, layered));
            if (tr > 0) {
              const zz = h - lev - 0.8, Ht = 5 + 9 * frac(bA * 0.3819660 + 0.5); // the step height
              const f = zz / Ht, kk = Math.floor(f), fr = f - kk;
              const zt = Ht * (kk + (fr < 0.6 ? 0.2 * fr / 0.6 : 0.2 + 0.8 * smooth(0.6, 1, fr)));
              h -= (zz - zt) * tr * (1 - smooth(2.4 * Ht, 3.2 * Ht, zz)) * (1 - smooth(hw + plain + 1500, hw + plain + 2500, bd));
            }
          }
        } else if (lakeLev < -1e8) {
          // ground lower than the river nearby: the river keeps banks of its own
          h = lev + 0.8 + relief * smooth(hw + plain + 10, hw + plain + 300 + 5 * Math.abs(relief), bd);
        }
        // a fjord's floor curves up towards its sides, so its head ends rounded
        if (fd > 1) h += Math.min(150, fd) * Math.min(1, (bd / (hw + plain + 1.5 * fd)) ** 2);
        // waterfalls and rapids: where the river is steep its level goes down
        // in steps instead of a smooth slope. The steps sit at fixed heights
        // (the tops of rock layers), so every river crossing a layer falls
        // there. Below each fall the river has cut a gorge back into the step,
        // with a plunge pool at its foot.
        let wlev = lev, pool = 0;
        if (lakeLev < -1e8) {
          wlev = this.riverWater(map, bA, bB, bt, lev0) - fd;
          const F = FALL;
          if (F[3] > 0.01) {
            const Sf = Math.max(0.002, S);
            const after = (F[1] - F[2] - lev0) / Sf; // metres below the fall
            if (after > 0) pool = Math.exp(-((after / (0.3 * F[0] + hw + 4)) ** 2)) * Math.min(0.3 * F[0], 30, 0.3 * F[3]);
          }
        }
        const cut = lev - wlev;
        if (cut > 0.3) { const g = smooth(hw * 0.8, hw + 0.45 * cut + 5, bd); h = Math.min(h, wlev + 0.8 + (h - wlev - 0.8) * g); }
        // RIVERS: the channel. Far chunks only see shapes bigger than minWave,
        // so a river narrower than that is drawn a little wider there (up to
        // 0.35 minWave across, never past its flood plain) and at least 1.5 m
        // deep, so its water still shows on coarse chunks; nearer it narrows to
        // its true width. Rivers far below that size are left to the ribbons
        // (riverribbons.js).
        const hwp = hw * (1 + pool / 25);
        const vis = smooth(0.12, 0.2, hwp / minWave);
        const hwD = vis > 0 ? hwp + (Math.min(Math.max(hwp, 0.35 * minWave), hwp + 0.8 * plain) - hwp) * vis : hwp;
        const depD = Math.max(depth + pool, 1.5 * vis);
        if (run && vis > 0 && bd < hwD) h = Math.min(h, wlev - depD * (1 - (bd / hwD) ** 2));
        if ((bd < hw + plain && !pre) || (lakeLev > -1e8 && bd < 30000)) wl = Math.max(wl, wlev);
        // RIVERS: the braided belt: shallow wandering channels between gravel
        // bars that stand just out of the water, long along the flow
        if (braid > 0.02 && bd < hb * 1.15 && hb / minWave > 0.15) {
          const lb = Math.max(60, 10 * hw);
          const nb = this.nX(u / lb + bA * 0.137, v / (0.3 * lb), 7.7 + bA * 0.0371) + 0.5 * this.nX(u / (0.4 * lb), v / (0.15 * lb) + 3.3, bA * 0.0371) * keep(0.15 * lb, minWave);
          const bar = nb > 0.12;
          let hbr = bar ? wlev + 0.15 + 0.7 * Math.min(1, (nb - 0.12) * 3) : wlev - Math.min(0.8 * depth, 0.3 + 2 * (0.12 - nb));
          if (bd < hw * 0.6) hbr = Math.min(hbr, wlev - 0.6 * depth); // one channel always runs through
          const e = smooth(0.8 * hb, 1.15 * hb, bd), bank = lev + 0.8;
          hbr += (bank - hbr) * e;
          h += (Math.min(h, hbr) - h) * smooth(0.02, 0.25, braid);
          if (braid > 0.15 && bd < hb) { rCover = 3; rKind = bar ? 4 : 7; }
        }
        // RIVERS: the estuary's funnel, drowned below the sea's level, with
        // mudflats along its sides
        if (estW > 0 && bd < estW * 1.1) {
          const wE = Math.max(0, wlev), dE = depth + 6 * (estW - hw) / Math.max(1, estW);
          const uu = bd / estW;
          const hE = uu < 1 ? wE + 0.3 - (dE + 0.3) * (1 - uu * uu) : wE + 0.3 + (lev + 0.8 - wE - 0.3) * smooth(1, 1.1, uu);
          if (hE < h) { h = hE; if (uu < 1) { rKind = 6; rCover = uu > 0.6 ? 4 : 2; } }
          wl = Math.max(wl, wE);
        }
        // RIVERS: oxbow lakes and meander scars on the lowland flood plains:
        // old loops of the river cut off when it straightened. Crescents of
        // still water (or dry, marshy hollows) beside the channel.
        if (lowl > 0.05 && bd > hw && bd < hw + plain && hw / minWave > 0.06) {
          const lam = 18 * hw + 300, c0 = Math.floor(u / lam);
          for (let c = c0 - 1; c <= c0 + 1; c++) {
            const hsh = (s) => frac(Math.sin(bA * 12.9898 + c * 78.233 + s * 37.719) * 43758.5453);
            const kind = hsh(1);
            if (kind > 0.85 * lowl) continue;
            const ox = kind < 0.5 * lowl;                   // a lake, or else a dry scar
            const side = hsh(2) < 0.5 ? -1 : 1;
            const ro = hw * (4 + 3 * hsh(3)), th = hw * (ox ? 0.5 + 0.3 * hsh(4) : 0.8);
            const room = plain - 2 * ro - 2 * th - hw;
            if (room < 0) continue;
            const vc = side * (hw + 0.5 * hw + room * hsh(5) + ro + th), uc = (c + 0.5) * lam + (hsh(6) - 0.5) * 0.3 * lam;
            const du = u - uc, dv = v - vc, rr = Math.hypot(du, dv), e = Math.abs(rr - ro);
            if (e > 1.6 * th) continue;
            // the loop's open side faces the river, where its neck was cut through
            const phi = Math.atan2(dv * side, du), ah = 2.2 + 0.5 * hsh(7);
            const off = Math.abs(phi - (Math.PI / 2 + (hsh(8) - 0.5) * 0.6));
            const da = Math.min(off, 2 * Math.PI - off);
            const tap = 1 - smooth(ah - 0.5, ah, da);
            if (tap <= 0) continue;
            const dO = ox ? 1 + 2 * hsh(9) : 0.7;
            const top = ox ? wlev + 0.2 : lev + 0.8;
            const hO = top + (lev + 1 - top) * smooth(th, 1.6 * th, e) - dO * Math.max(0, 1 - (e / th) ** 2) * (ox ? 1 : tap);
            const hn = h + (Math.min(h, hO) - h) * (ox ? smooth(0, 0.25, tap) : 1);
            if (hn < h) {
              h = hn;
              if (ox && e < th && tap > 0.25) { wl = Math.max(wl, wlev + 0.2); rKind = 2; rCover = 4; }
              else if (!ox && e < th) { rKind = 3; rCover = 4; }
            }
          }
        }
        if (bts >= 0) {
          // the valley closes off gradually above the spring
          h = h0 + (h - h0) * smooth(bts - 0.12, bts, bt);
          // the spring: a small pool where the water comes out of the ground
          // (the pool and the tarn are flat, at the river's level where it starts)
          const wS = this.riverWater(map, bA, bB, bts, this.riverLevel(map, bA, bB, bts)) - (map.fjord ? map.fjord[bA] + (map.fjord[bB] - map.fjord[bA]) * bts : 0);
          const rp = 5 + 9 * frac(bA * 0.7548777), ds = Math.hypot((bt - bts) * L, bd);
          if (ds < rp) { h = Math.min(h, wS - 1.5 * (1 - (ds / rp) ** 2)); wl = Math.max(wl, wS); }
          if (gU > 0.05) {
            // a cirque: the glacier's head scooped out a bowl with a steep back
            // wall just above the spring, often holding a small lake (a tarn)
            const rc = (800 + 1000 * frac(bA * 0.381966)) * (0.5 + 0.5 * gU);
            const dc = Math.hypot((bt - bts) * L + 0.5 * rc, bd);
            if (dc < 1.15 * rc) {
              const wb = smooth(0.3 * rc, 1.15 * rc, dc);
              const hbw = wS + 0.8 + Math.max(0, h0 - wS - 0.8) * wb * wb;
              if (hbw < h) h -= (h - hbw) * gU;
              const rt = 0.28 * rc, dt = Math.hypot((bt - bts) * L + rt, bd);
              if (dt < rt && gU > 0.3) {
                h = Math.min(h, wS - (3 + 12 * frac(bA * 0.5698403)) * (1 - (dt / rt) ** 2));
                wl = Math.max(wl, wS);
              }
            }
          }
        }
        floorLev = lakeLev > -1e8 ? Math.max(lakeLev, wlev) : wlev;
        if (bd < hwD && run) { chan = 1 - (bd / hwD) ** 2; rKind = rKind === 0 || rKind === 5 ? 1 : rKind; }
        if (run) { rivA = bA; rivT = bt; rivBd = bd; rivEdge = hw + plain; rivW = wlev; rivDepth = depD; rivHw = Math.max(hwD, estW); }
      }
    }
    if (layered > 0.01) {
      const sh = map.shift ? shiftHere : this.layerShift(x, y, z);
      bedsAround(h + sh);
      const b0 = BEDS[0], U = BEDS[1] - b0, c = LAYER / U;
      const u = (h + sh - b0) / U, e = 0.07 * c; // the cliff takes only a sliver of the slope
      // a bench on top of each hard bed, a slope steepening down the soft beds, then the cliff
      const v = u < 1 - e ? (1 - c) * Math.pow(u / (1 - e), 1.7) : 1 - c + c * (u - 1 + e) / e;
      let ht = b0 + v * U - sh;
      const keep = Math.max(floorLev, wl) + 0.8; // never below the water nearby
      if (ht < keep) ht = Math.min(h, keep);
      h += (ht - h) * layered;
    }
    // deltas: a fan of flat, low land with branching channels where a big river meets the sea
    let ndk = 0;
    if (map.dnear) {
      for (let ci = 0; ci < 4; ci++) for (let q = 0; q < 2; q++) {
        const k = map.dnear[CN[ci] * 2 + q];
        if (k < 0) break;
        let dup = false;
        for (let u = 0; u < ndk; u++) if (DK[u] === k) { dup = true; break; }
        if (!dup && ndk < 8) DK[ndk++] = k;
      }
    }
    for (let di = 0; di < ndk; di++) {
      const k = DK[di];
      const D = map.deltas, o = k * DS;
      const vx = x - D[o], vy = y - D[o + 1], vz = z - D[o + 2];
      const along = (vx * D[o + 3] + vy * D[o + 4] + vz * D[o + 5]) * R;
      // sideways: across the seaward direction, along the ground
      const sx2 = D[o + 1] * D[o + 5] - D[o + 2] * D[o + 4], sy2 = D[o + 2] * D[o + 3] - D[o] * D[o + 5], sz2 = D[o] * D[o + 4] - D[o + 1] * D[o + 3];
      const side = (vx * sx2 + vy * sy2 + vz * sz2) * R;
      const dist = Math.hypot(along, side), ang = Math.atan2(side, along);
      const Rd = D[o + 6], half = D[o + 7] / 2, nch = D[o + 8], sd = D[o + 9];
      const RdE = Rd * (1 + 0.18 * this.nX(ang * 1.7 + sd, sd, 3.3) + 0.08 * this.nX(ang * 6 + sd, sd + 2, 1.1));
      let w = (1 - smooth(0.7, 1, Math.abs(ang) / half)) * (1 - smooth(0.8, 1, dist / RdE)) * smooth(0.02 * Rd, 0.1 * Rd, dist);
      w *= 1 - smooth(30, 150, base);
      // the plain: a few metres above the sea, lower towards the front
      const hd = 0.6 + 2.8 * (1 - Math.min(1, dist / Rd)) + d * 0.8;
      // all round the mouth, drowned low ground is filled up to the plain
      const wb = (1 - smooth(0.35 * RdE, 0.6 * RdE, dist)) * (1 - smooth(5, 40, base));
      if (wb > 0 && h < hd && !(wl > 0.01 && wl > h)) { // (rivers and lakes above the sea stay)
        h += (hd - h) * wb; wl *= 1 - wb;
        if (chan > 0) h = Math.min(h, -4 * chan); // the river's own channel runs on through it
      }
      // the delta's own river fades out going down the fan, by how far along
      // its own line it has come, so its water only ever goes down
      const own = rivA >= 0 && rivA === D[o + 11];
      if (own) {
        const P = map.P, B2 = map.rec[rivA];
        const alongR = rivT * ((P[B2 * 3] - P[rivA * 3]) * D[o + 3] + (P[B2 * 3 + 1] - P[rivA * 3 + 1]) * D[o + 4] + (P[B2 * 3 + 2] - P[rivA * 3 + 2]) * D[o + 5]) * R;
        wl *= 1 - smooth(0.02 * Rd, 0.1 * Rd, alongR);
      }
      if (w > 0) {
      h += (hd - h) * w;
      // the channels fan out from the river's mouth and wander as they go
      const flow = D[o + 10];
      for (let c = 0; c < nch; c++) {
        const th = ((c + 0.5) / nch - 0.5) * 2 * half * 0.8 * smooth(0, 0.45 * Rd, dist)
          + 0.25 * half * this.nX(dist / 9000 + c * 3.7 + sd, sd + c, 0.5) * smooth(0, 0.2 * Rd, dist);
        const lat = (ang - th) * dist;
        const hwc = 0.5 * channelWidth(flow / nch) * (1 - 0.5 * dist / Rd) * (1 + 0.3 * this.nX(dist / 3000, c + sd, 2.2));
        // RIVERS: drawn a little wider on far chunks, like the rivers (at most 0.35 minWave)
        const vc = smooth(0.12, 0.2, hwc / minWave), hwcD = hwc + (Math.max(hwc, 0.35 * minWave) - hwc) * vc;
        if (Math.abs(lat) < hwcD && dist < RdE * 1.05) { h = Math.min(h, -2.5 * (1 - (lat / hwcD) ** 2)); rKind = 8; }
      }
      }
      // any other river crossing the fan keeps its level, its banks and its channel
      if (!own && rivA >= 0 && rivW > 0 && (w > 0 || wb > 0)) {
        const bank = rivW + 0.8;
        if (h < bank) h = bank - (bank - h) * smooth(rivEdge, rivEdge + 200, rivBd);
        if (rivBd < rivHw) h = Math.min(h, rivW - rivDepth * (1 - (rivBd / rivHw) ** 2));
      }
    }
    RLAST.x = x; RLAST.y = y; RLAST.z = z; RLAST.cover = rCover; RLAST.kind = rKind; // RIVERS
    // LANDFORMS (landforms/index.js): coasts, relief, ice and dry lands
    if (LANDFORMS) {
      const c = LC;
      c.shape = this; c.map = map; c.node = node; c.x = x; c.y = y; c.z = z; c.minWave = minWave; c.base = base;
      c.mnt = mnt; c.glac = glacHere; c.layered = layered; c.chan = chan; c.floorLev = floorLev;
      c.riv.bd = rivA >= 0 ? rivBd : 1e9; c.riv.hw = rivHw; c.riv.w = rivW; c.riv.depth = rivDepth; c.riv.edge = rivEdge;
      c.h = h; c.wl = wl; c.cover = -1; c.rock = -1; c.rockDepth = 0;
      applyLandforms(c);
      h = c.h; wl = c.wl;
      LLAST.x = x; LLAST.y = y; LLAST.z = z; LLAST.h = h; LLAST.cover = c.cover; LLAST.rock = c.rock; LLAST.rockDepth = c.rockDepth;
    }
    if (G) {
      // GOTHIC: basalt columns last, on dry ground only (never in a channel or under water)
      if (gCol) {
        const dry = smooth(0.5, 2, h - wl) * (1 - chan);
        if (dry > 0 && basaltColumns(G, x * R, y * R, z * R, x, y, z, GF, h, GO) > 0) {
          h += GO.dh * dry;
          if (GO.w > 0.4 && gRock < 0) { gRock = GO.mat; gRockDepth = 200; }
        }
      }
      // the bog's pools hold water, unless a river has since cut the ground away
      if (gWl > -1e8 && Math.abs(h - gFloor) < 0.3) wl = Math.max(wl, gWl);
      GLAST.x = x; GLAST.y = y; GLAST.z = z; GLAST.h = h; GLAST.cover = gCover; GLAST.rock = gRock; GLAST.rockDepth = gRockDepth;
    }
    out[0] = h; out[1] = wl;
    return out;
  }

  // RIVERS: the meander warp. Rivers follow the map's straight stretches in a
  // warped copy of space, so in real space they wind (glaciers straightened
  // their valleys: g, 0..1, is how much ice there was). out <- the warped direction.
  riverWarp(x, y, z, g, out) {
    const m1 = 2200 * (1 - 0.75 * g) / R, m2 = 380 * (1 - 0.6 * g) / R;
    const qx = x + m1 * this.nX(x * 520 + 3, y * 520, z * 520) + m2 * this.nX(x * 2600, y * 2600 + 5, z * 2600);
    const qy = y + m1 * this.nX(x * 520, y * 520 + 3, z * 520) + m2 * this.nX(x * 2600, y * 2600, z * 2600 + 5);
    const qz = z + m1 * this.nX(x * 520, y * 520, z * 520 + 3) + m2 * this.nX(x * 2600 + 5, y * 2600, z * 2600);
    const ql = Math.hypot(qx, qy, qz);
    out[0] = qx / ql; out[1] = qy / ql; out[2] = qz / ql;
    return out;
  }
  // RIVERS: the half width (m) of an estuary's funnel on the stretch A -> B at
  // t, for a channel of half width hw (0 where there is none). map.estu holds
  // the funnel's half width at the first sea point; it narrows upstream to
  // the river's own width over a few convergence lengths.
  estuaryWidth(map, A, B, t, hw) {
    if (!map.estu) return 0;
    const P = map.P;
    let M = 0, s = 0;
    const Lab = R * Math.hypot(P[B * 3] - P[A * 3], P[B * 3 + 1] - P[A * 3 + 1], P[B * 3 + 2] - P[A * 3 + 2]);
    if (map.ocean[B]) { M = map.estu[A]; s = (1 - t) * Lab; }
    else {
      const C = map.rec[B];
      if (C >= 0 && map.ocean[C] && map.estu[B] > 0) { M = map.estu[B]; s = (1 - t) * Lab + R * Math.hypot(P[C * 3] - P[B * 3], P[C * 3 + 1] - P[B * 3 + 1], P[C * 3 + 2] - P[B * 3 + 2]); }
    }
    if (!(M > hw)) return 0;
    const Lc = clamp(2.5 * M, 2000, 9000);
    const w = hw + (M - hw) * Math.exp(-s / Lc) * (1 - smooth(3 * Lc, 4 * Lc, s));
    return w < hw * 1.02 ? 0 : w;
  }
  // RIVERS: the water surface (m) of the river from map point A to B at t,
  // waterfalls and fjords included: what heightWater gives on its centreline
  // (lakes: their level).
  riverSurface(map, A, B, t) {
    if (map.lake[A] > -1e8) return this.riverLevel(map, A, B, t);
    const fd = map.fjord ? map.fjord[A] + (map.fjord[B] - map.fjord[A]) * t : 0;
    return this.riverWater(map, A, B, t, this.riverLevel(map, A, B, t)) - fd;
  }

  // The water level of the river (or lake) from map point A to B, at t (0..1)
  // along it, before waterfalls: never rises downstream (tectonics.js wlev).
  riverLevel(map, A, B, t) {
    const top = map.wlev[A], bot = Math.min(top, map.wlev[B]);
    const o = map.rprof[A];
    if (o < 0) return top + (bot - top) * t;
    const f = t * 8, k = Math.min(7, f | 0), u = f - k;
    const a = k === 0 ? top : map.rfloor[o * 7 + k - 1];
    const b = k === 7 ? bot : map.rfloor[o * 7 + k];
    return a + (b - a) * u;
  }

  // The river's water surface at level lev (from riverLevel at t), with its
  // waterfalls and rapids. Where a river is steep its level goes down in steps
  // instead of a smooth slope: it runs over the top of a hard rock bed, then
  // drops to the next one. The beds lie at one set of heights for a whole
  // river system and the allowances for falls (fallCap, rapidCap) change by
  // less than the level does, so this only ever lowers the water, and lower
  // levels give lower water: going downstream it never rises.
  // FALL is left with [bed step, top bed, face, fall allowance] for the pools.
  riverWater(map, A, B, t, lev) {
    const top = map.wlev[A], bot = Math.min(top, map.wlev[B]);
    const u = top - bot > 1e-3 ? clamp((lev - bot) / (top - bot), 0, 1) : 1 - t;
    const cf = map.fallCap[B] + (map.fallCap[A] - map.fallCap[B]) * u;
    const cr = map.rapidCap[B] + (map.rapidCap[A] - map.rapidCap[B]) * u;
    FALL[3] = 0;
    if (!(cr > 0.01 || cf > 0.01)) return lev;
    let cutF = 0;
    if (cf > 0.01) {
      // falls: the water stays on the top of a hard bed, then drops to the next one
      const sh = map.bshift[A];
      bedsAround(lev + sh);
      const b0 = BEDS[0] - sh, b1 = BEDS[1] - sh, fh = b1 - b0, dz = 0.3;
      const wf = lev > b1 - dz ? b0 + fh * smooth(b1 - dz, b1, lev) : b0;
      cutF = Math.min(cf, (lev - wf) * 0.7); // the pools between falls still run gently downhill
      FALL[0] = fh; FALL[1] = b1; FALL[2] = dz; FALL[3] = cf;
    }
    // rapids: many small steps where the river is only fairly steep
    const r0 = 2.5 * Math.floor(lev / 2.5), dr = 0.08;
    const wr = lev > r0 + 2.5 - dr ? r0 + 2.5 * smooth(r0 + 2.5 - dr, r0 + 2.5, lev) : r0;
    return lev - Math.max(cutF, Math.min(cr, lev - wr));
  }

  // The floor of the river from map point A to B, at t (0..1) along it: never rises downstream.
  riverFloor(map, A, B, t) {
    const o = map.rprof[A];
    if (o < 0) return map.height[A] + (map.height[B] - map.height[A]) * t;
    const f = t * 8, k = Math.min(7, f | 0), u = f - k;
    const a = k === 0 ? map.height[A] : map.rfloor[o * 7 + k - 1];
    const b = k === 7 ? map.height[B] : map.rfloor[o * 7 + k];
    return a + (b - a) * u;
  }

  // How much the rock here is flat-lying layers (0..1): broad regions of the
  // lower and middle uplands, not the mountain belts or the sea floor.
  layered(x, y, z, base) {
    const r = this.nC(x * 4.2 + 11.3, y * 4.2, z * 4.2) + 0.4 * this.nC(x * 11, y * 11 + 4.4, z * 11);
    return smooth(0.05, 0.35, r) * smooth(80, 400, base);
  }
  // How hard the rock is at height hgt (m above sea) over a direction: 1 hard, 0.25 soft.
  // A formula in 3D, so cliffs, overhangs and caves can follow the beds later.
  hardness(x, y, z, hgt) {
    const j = Math.floor((hgt + this.layerShift(x, y, z)) / LAYER);
    return hardBed(j + 1) ? 1 : 0.25;
  }

  // How steep a river is (drop per metre) at a point t along its map segment
  // A -> B, blended between the two nodes so it has no jumps.
  riverSlope(map, A, B, t) {
    const sA = this.segSlope(map, A), C = map.rec[B];
    const sB = C >= 0 && !map.ocean[B] ? this.segSlope(map, B) : sA;
    return sA + (sB - sA) * t;
  }
  segSlope(map, A) {
    const B = map.rec[A], P = map.P;
    if (B < 0) return 0;
    const L = Math.hypot(P[A * 3] - P[B * 3], P[A * 3 + 1] - P[B * 3 + 1], P[A * 3 + 2] - P[B * 3 + 2]) * R;
    return Math.max(0, (map.height[A] - map.height[B]) / L);
  }
  // Rock beds are LAYER m thick, nearly flat, gently tilted and folded: the
  // height of every bed is shifted by this many metres here.
  layerShift(x, y, z) {
    if (this.map && this.map.shift) return sampleMap(this.map, this.map.shift, x, y, z);
    return 400 * this.nC(x * 7 + 3.1, y * 7, z * 7) + 60 * this.nC(x * 30, y * 30 + 7.7, z * 30);
  }

  noiseHeight(x, y, z, minWave = 1) {
    const o = this.off;
    // gentle warping makes coasts and ranges wind instead of looking like noise
    const wx = x + 0.08 * this.nX(x * 3 + 7, y * 3, z * 3);
    const wy = y + 0.08 * this.nX(x * 3, y * 3 + 7, z * 3);
    const wz = z + 0.08 * this.nX(x * 3, y * 3, z * 3 + 7);

    // continents: a few big blobs, sea in between (wavelengths ~4000 km..60 km)
    let c = 0, a = 1, f = 1.1, n = 0;
    for (let i = 0; i < 7; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      c += a * k * this.nC(wx * f + o[0], wy * f + o[1], wz * f + o[2]);
      n += a; a *= 0.5; f *= 2.03;
    }
    c = c / 1.6 - 0.075; // about 30% land, like Earth
    // mountain belts: long bands where a slow noise crosses zero
    const belt = 1 - Math.abs(this.nB(wx * 2.2, wy * 2.2, wz * 2.2) + 0.5 * this.nB(wx * 4.6, wy * 4.6, wz * 4.6)) * 3.2;
    let h;
    if (c >= 0) h = 2 + 1700 * Math.pow(c, 1.15) + 60 * smooth(0, 0.02, c);
    else {
      // Earth's sea-floor profile (see MARINE.md): shelf to ~130 m over ~60 km,
      // slope to ~3000 m, rise, then abyssal plains at 4000-5500 m
      const e = -c;
      h = -130 * smooth(0, 0.03, e)
        - 2870 * smooth(0.03, 0.065, e)
        - 1200 * smooth(0.065, 0.13, e)
        - 900 * smooth(0.13, 0.35, e);
      // abyssal hills, the commonest landform on any ocean planet
      const deep = smooth(0.06, 0.15, e);
      h += deep * 260 * this.nH(wx * 140, wy * 140, wz * 140);
      // mid-ocean ridges: broad swells up to ~2500 m deep, with a rift down the middle
      const rq = 1 - Math.abs(this.nB(wx * 1.6 + 31, wy * 1.6, wz * 1.6)) * 5;
      const ridge = smooth(0, 1, rq) * smooth(0.12, 0.25, e);
      h += ridge * 2400 - ridge * smooth(0.9, 0.98, rq) * 700;
      // trenches: narrow and very deep, off the coasts where mountains rise
      const tr = smooth(0.6, 1, belt) * smooth(0.035, 0.06, e) * (1 - smooth(0.08, 0.13, e));
      h -= tr * 5200;
    }
    const land = smooth(-0.03, 0.12, c);

    // mountain ranges along the belts, with sharp crests
    const mw = smooth(0, 0.9, belt) * land;
    if (mw > 0.001) {
      let s = 0, amp = 0.5, fq = 16, wgt = 1, norm = 0;
      for (let i = 0; i < 20; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nM(wx * fq, wy * fq, wz * fq));
        v *= v; v *= wgt;
        wgt = clamp(v * 1.8, 0, 1);
        s += amp * v * k; norm += amp; amp *= 0.6; fq *= 2.07; // high gain: steep peaks and ridges
      }
      // individual peaks and sharp ridges a few km apart, carved like real massifs
      let pk = 0; amp = 1; fq = R / 9000; wgt = 1;
      for (let i = 0; i < 12; i++) {
        const k = keep(R / fq, minWave);
        if (k <= 0) break;
        let v = 1 - Math.abs(this.nH(wx * fq + 5, wy * fq, wz * fq));
        v *= v; v *= wgt; wgt = clamp(v * 2, 0, 1);
        pk += amp * v * k; amp *= 0.5; fq *= 2.1;
      }
      h += mw * mw * pk * 850;
      h += mw * s * 6200 * (0.55 + 0.45 * this.nB(wx * 9, wy * 9, wz * 9));
    }

    // rolling hills and plains
    let hl = 0; a = 1; f = 40;
    for (let i = 0; i < 5; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      hl += a * k * this.nH(wx * f, wy * f, wz * f);
      a *= 0.5; f *= 2.1;
    }
    h += hl * (140 + 700 * land * (0.2 + 0.8 * this.nB(x * 13, y * 13, z * 13) ** 2));

    // fine detail from 8 km down to ~1 m, rougher where the ground is high
    const rough = 0.25 + 0.75 * clamp(h / 2500, 0, 1) + 0.3 * mw;
    let d = 0; a = 1; f = 600;
    for (let i = 0; i < 16; i++) {
      const k = keep(R / f, minWave);
      if (k <= 0) break;
      d += a * k * this.nD(x * f, y * f, z * f);
      a *= 0.57; f *= 2.0;
    }
    h += d * 110 * rough;
    return h;
  }

  // Moisture 0..1 (rain belts and continental interiors), for colours and biomes.
  moisture(x, y, z) {
    const lat = Math.abs(y);
    const belt = 0.55 + 0.35 * Math.cos(lat * Math.PI * 3.2) * (1 - lat);
    return clamp(belt + 0.35 * this.nW(x * 5, y * 5, z * 5), 0, 1);
  }

  // Mean temperature (°C) at a direction and height above sea.
  temperature(y, h) {
    return 28 - 48 * Math.pow(Math.abs(y), 1.4) - 5.1 * Math.max(0, h) / 1000;
  }
}
