// Minerals: what the ground is made of at any point, for digging, mining and the
// look of the rock. The answer follows the world's geological history, from the
// seed's world map:
//   - a cover of loose ground (soil, sand, gravel, clay, peat, ash, ice) a metre
//     or two thick, chosen by climate, water and nearby volcanoes;
//   - under it, the bedrock:
//     - in layered country, beds of limestone or sandstone (hard) and shale
//       (soft), the same beds that stand as cliffs;
//     - where plates collided, slate near the top and schist deeper down;
//     - on volcanoes, basalt (shields), tuff and obsidian (cones; obsidian in
//       the young lava near the top);
//     - under the sea floor, basalt;
//     - elsewhere, the old granite basement;
//   - ore in veins and pods through it:
//     - iron in banded beds of old layered rock;
//     - copper and sulfides around volcanic roots and hot vents;
//     - "tidal crystals" where tidal heating is strongest (the map's tidal
//       layer, W/m2: the equator and the sub- and anti-giant bulges).
//
// mineralAt(shape, x, y, z) is pure: it reads only the world map and the position
// (metres from the planet's centre), so every worker gets the same answer.

import { R, LAYER, hardBed } from './planet.js';
import { sampleMap, sampleMapCubic, LAST, VS } from './tectonics.js';
import { hashString, mulberry32, makeNoise3 } from '../noise.js';
import { TIDAL_HEAT_W_M2 } from '../environment.js';

export const MineralId = {
  AIR: 0, SOIL: 1, SAND: 2, GRAVEL: 3, CLAY: 4, LIMESTONE: 5, SANDSTONE: 6, SHALE: 7,
  GRANITE: 8, BASALT: 9, OBSIDIAN: 10, SLATE: 11, SCHIST: 12, IRON_ORE: 13, COPPER_ORE: 14,
  SULFIDES: 15, TIDAL_CRYSTAL: 16, ICE: 17, PEAT: 18, ASH: 19, TUFF: 20, SALT: 21,
};

// hardness 0..1 (how slowly it digs; 1 = hardest), density kg/m3
export const MINERALS = [
  { name: 'air', hardness: 0, density: 1 },
  { name: 'soil', hardness: 0.08, density: 1500 },
  { name: 'sand', hardness: 0.05, density: 1600 },
  { name: 'gravel', hardness: 0.12, density: 1800 },
  { name: 'clay', hardness: 0.15, density: 1900 },
  { name: 'limestone', hardness: 0.5, density: 2600 },
  { name: 'sandstone', hardness: 0.45, density: 2300 },
  { name: 'shale', hardness: 0.3, density: 2400 },
  { name: 'granite', hardness: 0.85, density: 2700 },
  { name: 'basalt', hardness: 0.8, density: 2900 },
  { name: 'obsidian', hardness: 0.7, density: 2400 },
  { name: 'slate', hardness: 0.65, density: 2750 },
  { name: 'schist', hardness: 0.6, density: 2800 },
  { name: 'iron ore', hardness: 0.75, density: 4500 },
  { name: 'copper ore', hardness: 0.6, density: 4000 },
  { name: 'sulfides', hardness: 0.5, density: 4200 },
  { name: 'tidal crystal', hardness: 0.95, density: 3100 },
  { name: 'ice', hardness: 0.2, density: 917 },
  { name: 'peat', hardness: 0.04, density: 1100 },
  { name: 'ash', hardness: 0.06, density: 900 },
  { name: 'tuff', hardness: 0.35, density: 1800 },
  { name: 'salt', hardness: 0.18, density: 2160 },
];

const M = MineralId;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

let NZ = null, NZseed = null;
function noises(seed) {
  if (NZseed !== seed) {
    const r = mulberry32(hashString(String(seed) + '/minerals'));
    NZ = { a: makeNoise3(r), b: makeNoise3(r), c: makeNoise3(r), d: makeNoise3(r) };
    NZseed = seed;
  }
  return NZ;
}

const OUT = [0, 0];

// The volcano nearest a direction whose slopes reach it: [record index, distance (m)] or null.
function nearVolcano(map, node, ux, uy, uz) {
  if (!map.vnear) return null;
  let best = null, bd = Infinity;
  for (let q = 0; q < 3; q++) {
    const k = map.vnear[node * 3 + q];
    if (k < 0) break;
    const o = k * VS, V = map.vol;
    const d = Math.hypot(ux - V[o], uy - V[o + 1], uz - V[o + 2]) * R;
    if (d < V[o + 5] && d < bd) { bd = d; best = k; }
  }
  return best === null ? null : [best, bd];
}

export function mineralAt(shape, x, y, z) {
  const map = shape.map;
  const r = Math.hypot(x, y, z), ux = x / r, uy = y / r, uz = z / r, a = r - R;
  shape.heightWater(ux, uy, uz, 2, OUT);
  const g = OUT[0], wl = OUT[1], depth = g - a;
  if (depth < 0) return M.AIR;
  if (!map) return depth < 1.5 ? M.SOIL : M.GRANITE;
  const N = noises(shape.seed);
  sampleMapCubic(map, map.height, ux, uy, uz);
  const node = LAST.node;
  const at = (f) => (f ? sampleMap(map, f, ux, uy, uz) : 0);
  const layer = at(map.layer), mount = at(map.mount), volc = at(map.volc);
  // tidal heat relative to the moon's mean (1 = 2 W/m2); 0 on an older map
  // without the layer, which gives no tidal ores, as before
  const hr = map.tidal ? at(map.tidal) / TIDAL_HEAT_W_M2 : 0;
  const ash = map.ash ? at(map.ash) : 0;
  const glac = map.glac ? at(map.glac) : 0;
  const v = nearVolcano(map, node, ux, uy, uz);

  // 1. the loose cover
  const wob = N.a(ux * R / 7, uy * R / 7, uz * R / 7);
  const cover = (g > 1500 ? 0.4 : 1.5) * (1 + 0.4 * wob) * (1 - smooth(0.8, 1.6, shape.slopeAt ? shape.slopeAt(ux, uy, uz) : 0));
  if (depth < cover) {
    if (glac > 0.3 && g > 0) return M.ICE;
    if (wl > g + 0.05) return g < 0 ? (g > -30 ? M.SAND : M.CLAY) : M.GRAVEL; // sea, lake and river beds
    if (g < 6 && wl <= 0.05) return M.SAND;                                     // beaches
    if (ash > 0.35 || (v && v[1] < 0.5 * map.vol[v[0] * VS + 5])) return M.ASH;
    const moist = shape.moisture(ux, uy, uz), temp = shape.temperature(uy, g);
    if (moist > 0.7 && temp < 8 && temp > -3 && g < 800) return M.PEAT;
    if (moist < 0.2) return M.SAND;
    return M.SOIL;
  }

  // 2. bedrock
  let rock;
  if (v) {
    const o = v[0] * VS, V = map.vol, type = V[o + 8], age = V[o + 10];
    const t = v[1] / V[o + 5];
    if (type === 1) rock = M.BASALT;
    else if (type === 0 && t < 0.35 && age < 0.5 && depth < 40) rock = M.OBSIDIAN;
    else rock = depth < 60 ? M.TUFF : M.BASALT;
  } else if (g < -200 && wl > g) {
    rock = M.BASALT; // the sea floor
  } else if (mount > 0.45 && layer < 0.4) {
    rock = depth < 150 + 100 * N.b(ux * R / 2000, uy * R / 2000, uz * R / 2000) ? M.SLATE : M.SCHIST;
  } else if (layer > 0.1) {
    const sh = at(map.shift);
    const j = Math.floor((a + sh) / LAYER);
    if (hardBed(j)) {
      // limestone where rain dissolves it into karst, sandstone elsewhere
      const lime = N.c(ux * 9 + 3.3, uy * 9, uz * 9 - 1.7) + 0.4 * (shape.moisture(ux, uy, uz) - 0.4);
      rock = lime > 0 ? M.LIMESTONE : M.SANDSTONE;
    } else rock = M.SHALE;
    if (depth > 400 + 200 * layer) rock = M.GRANITE; // under the beds, the basement
  } else rock = M.GRANITE;

  // 3. ore: veins (thin sheets where a noise crosses zero) and pods
  const q = R / 60;
  const vein = Math.abs(N.d(ux * q, uy * q + a / 40, uz * q));
  if (rock === M.SANDSTONE || rock === M.LIMESTONE || rock === M.SHALE) {
    // banded iron in old beds, in some beds only
    const band = Math.sin((Math.floor((a + at(map.shift)) / LAYER)) * 91.7) * 43758.5;
    if (band - Math.floor(band) < 0.12 && vein < 0.06) return M.IRON_ORE;
  }
  if (volc > 0.25 || v || hr > 1.6) {
    // copper and sulfides around volcanic roots and vents, deeper is richer
    const heat = Math.max(volc, v ? 0.8 : 0, smooth(1.6, 4, hr));
    const w = 0.025 * heat * (0.5 + smooth(10, 200, depth));
    if (vein < w) return vein < w * 0.4 ? M.COPPER_ORE : M.SULFIDES;
  }
  if (hr > 1.3) {
    // tidal crystals: rare pods where the tides heat and flex the rock most,
    // commoner the hotter it is (the bulges and the weak plate edges on them)
    const p = N.b(ux * R / 12, uy * R / 12 + a / 12, uz * R / 12);
    if (p > 0.8 - 0.1 * smooth(1.3, 4.5, hr) && depth > 3) return M.TIDAL_CRYSTAL;
  }
  if (rock === M.SLATE || rock === M.SCHIST || rock === M.GRANITE) {
    if (vein < 0.012) return M.IRON_ORE;
  }
  return rock;
}
