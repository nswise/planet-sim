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
//   - DIG resources (RESOURCES.md; ids 22-28, appended after SALT):
//     - coal seams in some soft beds of layered country (old swamp beds), with
//       jet lenses in them;
//     - gold in thin quartz reefs through granite, slate and schist, and
//       placer gold in the gravel at the bottom of river beds and bars;
//     - silver with lead (galena pods) on the fringe of volcanic roots;
//     - cinnabar (mercury ore) shallow over hot volcanic roots;
//     - native sulphur crystals round volcanic summits and fumaroles.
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
  // DIG resources (RESOURCES.md). Append-only: never renumber or reorder.
  COAL: 22, GOLD: 23, PLACER_GOLD: 24, SILVER: 25, SULPHUR: 26, JET: 27, CINNABAR: 28,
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
  // DIG resources. Densities: bituminous coal in place ~1,350 kg/m3; gold reef
  // quartz ~2,700 (quartz 2,650); placer gravel ~2,000; galena ore ~5,000
  // (pure galena 7,500, here mixed with gangue); native sulphur 2,070; jet
  // ~1,300; cinnabar ore ~3,500 (pure cinnabar 8,100). Hardness on the same
  // 0..1 scale as above (Mohs: quartz 7, galena 2.5, sulphur 2, jet 3, cinnabar 2.5,
  // but the host rock sets how slowly a vein comes out).
  { name: 'coal', hardness: 0.3, density: 1350 },
  { name: 'gold-bearing quartz', hardness: 0.85, density: 2700 },
  { name: 'placer gold gravel', hardness: 0.14, density: 2000 },
  { name: 'silver-lead ore', hardness: 0.55, density: 5000 },
  { name: 'sulphur', hardness: 0.2, density: 2070 },
  { name: 'jet', hardness: 0.25, density: 1300 },
  { name: 'cinnabar', hardness: 0.4, density: 3500 },
];

// How a dug face shows each MineralId (chunkgen.js; ground.js reads it): ch is the
// ground channel (0 soil, 1 sand, 2 gravel, 3 rock), volc darkens it like
// volcanic rock (coal, jet: black), col an old vertex tint, and ore = [yellow,
// metal grey, red] tint weights 0..1 (sent to ground.js in the vertex colour as
// 1 + weight; plain biome colours stay <= 1, so ground without ore is unchanged).
// One entry per MineralId; dugLook() falls back to plain rock for any id without one.
export const DUG_LOOK = [
  { ch: 3 },                     // air (never dug)
  { ch: 0 }, { ch: 1 }, { ch: 2 }, { ch: 0 },                 // soil, sand, gravel, clay
  { ch: 3 }, { ch: 3 }, { ch: 3 }, { ch: 3 },                 // limestone, sandstone, shale, granite
  { ch: 3, volc: 1 }, { ch: 3, volc: 1 },                     // basalt, obsidian
  { ch: 3 }, { ch: 3 }, { ch: 3 }, { ch: 3 }, { ch: 3 },      // slate, schist, iron ore, copper ore, sulfides
  { ch: 3, col: [0.25, 0.65, 0.72] },                         // tidal crystal
  { ch: 3, col: [0.78, 0.80, 0.84] },                         // ice
  { ch: 0 }, { ch: 1 }, { ch: 3, volc: 1 },                   // peat, ash, tuff
  { ch: 1, col: [0.78, 0.80, 0.84] },                         // salt
  { ch: 3, volc: 1 },                                         // coal: black
  { ch: 3, ore: [0.55, 0, 0] },                               // gold-bearing quartz: pale with yellow
  { ch: 2, ore: [0.35, 0, 0] },                               // placer gold gravel: gravel with a yellow glint
  { ch: 3, ore: [0, 0.85, 0] },                               // silver-lead ore: lead grey
  { ch: 3, ore: [0.95, 0, 0] },                               // sulphur: yellow
  { ch: 3, volc: 1, ore: [0, 0.25, 0] },                      // jet: glossy black
  { ch: 3, ore: [0, 0, 0.9] },                                // cinnabar: vermilion
];
const LOOK_ROCK = { ch: 3 };
export const dugLook = (id) => DUG_LOOK[id] || LOOK_ROCK;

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
// DIG: what the last mineralAt call found about the loose cover, so planet.js can
// put placer gold in the river bars it lays (placerAfterQuery)
const CQ = { x: NaN, y: NaN, z: NaN, frac: 0, mount: 0, gold: 0 };
// Placer gold: gold is ~19 times as dense as water, so in a river it settles to the
// bottom of the gravel, on or near bedrock (the "pay streak"). Rivers carry it down
// from mountain belts, where gold weathers out of quartz reefs. frac = depth / cover.
function placerAt(N, ux, uy, uz, frac, mount) {
  if (frac < 0.45 || mount < 0.12) return false;
  const p = N.c(ux * R / 90 + 11.3, uy * R / 90, uz * R / 90 - 4.1);
  return p > 0.62 - 0.25 * smooth(0.12, 0.6, mount);
}
// planet.js: is the river gravel just returned for (x, y, z) placer gold?
export function placerAfterQuery(shape, x, y, z) {
  const r = Math.hypot(x, y, z);
  if (CQ.x !== x / r || CQ.y !== y / r || CQ.z !== z / r) return false;
  return placerAt(noises(shape.seed), CQ.x, CQ.y, CQ.z, CQ.frac, CQ.mount);
}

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
    CQ.x = ux; CQ.y = uy; CQ.z = uz; CQ.frac = depth / cover; CQ.mount = mount; // DIG
    if (glac > 0.3 && g > 0) return M.ICE;
    if (wl > g + 0.05) {                                                       // sea, lake and river beds
      if (g < 0) return g > -30 ? M.SAND : M.CLAY;
      return placerAt(N, ux, uy, uz, CQ.frac, mount) ? M.PLACER_GOLD : M.GRAVEL; // DIG: placer gold
    }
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
    else if (rock === M.SHALE) {
      // DIG: coal. Coal measures are cycles of sandstone, shale and coal laid down
      // in old swamps: about one soft bed in five carries a seam 0.5-2.5 m thick
      // (worked seams are typically 0.6-3 m), in basins a few hundred km across.
      const cb = Math.sin(j * 57.31 + 19.17) * 43758.5453;
      if (cb - Math.floor(cb) < 0.2) {
        const f = (a + sh) / LAYER - j;                          // 0 at the bed's base, 1 at its top
        const lens = N.a(ux * R / 400 - 7.7, uy * R / 400, uz * R / 400 + 2.9);   // seams pinch and swell
        const t = (0.5 + 2.0 * (0.5 + 0.5 * lens)) / LAYER;
        if (f > 0.4 && f < 0.4 + t && N.c(ux * 30 - 5.5, uy * 30, uz * 30 + 8.1) > -0.15) {
          // jet: fossil driftwood, in small lenses in the seam
          const jet = N.b(ux * R / 6 + 3.1, uy * R / 6 + a / 3, uz * R / 6);
          return jet > 0.78 ? M.JET : M.COAL;
        }
      }
    }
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
    if (vein < w) {
      // DIG: cinnabar forms where hot springs cool near the surface (epithermal,
      // the top ~100 m), in rare pods along the same veins
      if (depth < 90 && vein < w * 0.5 && N.b(ux * R / 15 - 2.2, uy * R / 15 + a / 15, uz * R / 15 + 6.6) > 0.66) return M.CINNABAR;
      return vein < w * 0.4 ? M.COPPER_ORE : M.SULFIDES;
    }
    // DIG: silver with lead (argentiferous galena) in pods on the cooler fringe of the sulfide veins
    if (vein < w * 1.8 && depth > 4 && N.b(ux * R / 20 + 7.7, uy * R / 20 + a / 20, uz * R / 20) > 0.55) return M.SILVER;
  }
  if (v && depth < 12) {
    // DIG: native sulphur crystallises where volcanic gas (H2S, SO2) vents and
    // cools, round summit craters and fumaroles, in the top few metres
    const t = v[1] / map.vol[v[0] * VS + 5];
    if (t < 0.3 && N.b(ux * R / 8 - 9.9, uy * R / 8 + a / 6, uz * R / 8 + 1.3) > 0.6 - 0.3 * (1 - t / 0.3)) return M.SULPHUR;
  }
  if (hr > 1.3) {
    // tidal crystals: rare pods where the tides heat and flex the rock most,
    // commoner the hotter it is (the bulges and the weak plate edges on them)
    const p = N.b(ux * R / 12, uy * R / 12 + a / 12, uz * R / 12);
    if (p > 0.8 - 0.1 * smooth(1.3, 4.5, hr) && depth > 3) return M.TIDAL_CRYSTAL;
  }
  if (rock === M.SLATE || rock === M.SCHIST || rock === M.GRANITE) {
    // DIG: gold in thin quartz reefs (orogenic gold), only in some districts:
    // reefs are another family of sheets than the iron veins
    if (vein > 0.012 && vein < 0.2) {
      const reef = Math.abs(N.a(ux * q * 0.8 + 5.1, uy * q * 0.8 + a / 25, uz * q * 0.8 - 2.3));
      if (reef < 0.008 && N.c(ux * R / 3000 + 1.9, uy * R / 3000, uz * R / 3000 - 3.7) > 0.25) return M.GOLD;
    }
    if (vein < 0.012) return M.IRON_ORE;
  }
  return rock;
}
