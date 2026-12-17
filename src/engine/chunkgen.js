// Builds one chunk of ground: 32 x 32 x 32 voxels of any size. Runs in a
// background worker. This file works out the field (how far inside the ground
// each point is) and the colours and materials of each vertex; the triangles
// themselves come from the mesher (mesher.js, crack-free between levels of
// detail; see VOXEL.md). Everything here uses plain arrays so the result can
// be handed back to the page.

import { R, LAYER, hardBed } from './planet.js';
import { sampleMap, VS } from './tectonics.js'; // LOOK: rock kind for the ground colours (aGeo below)
import { prepareCaves, caveFull } from './caves.js'; // LANDFORMS: caves, arches, overhangs
import { CH, MeshBuf, meshDual, parseMask } from './mesher.js'; // VOXEL: the mesher (VOXEL.md)
import { Lattice } from './field.js';                            // VOXEL: planet-fixed height lattice
import { WORKER_OPS, applyOps, OP } from './edits.js';           // VOXEL: digging
import { mineralAt, dugLook } from './minerals.js';              // VOXEL: what a dug face shows (DIG: dugLook)
import { SEAM_ORES } from './outcrops.js';                        // ORES: seams showing on natural cliffs

export { CH };
const TEX_P = 4096;              // texture coordinates wrap every 4096 m

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// work buffers, reused between chunks
const G = 56;
const HG = new Float64Array(G * G);
const WG = new Float64Array(G * G); // water surface (sea, river or lake level)
// LOOK: per grid point, for the ground colours (aGeo): hollow (+) or ridge (-),
// volcanic rock, layered rock, the rock beds' offset
const LG = new Float32Array(G * G), VG = new Float32Array(G * G), YG = new Float32Array(G * G), SG = new Float32Array(G * G);
const HWO = [0, 0], HW2 = [0, 0];
// VOXEL: vertex buffers (mesher.js); geo is LOOK's aGeo, see groundVertex()
const TB = new MeshBuf({ col: 3, mat: 4, geo: 4, bio: 4, tex: 3 });
const WB = new MeshBuf({ wat: 4, tex: 3 });
let LAT = null; // VOXEL: the planet-fixed height lattice (field.js), one per worker

// Ground colour for a climate (linear RGB): dry, lush, cold.
function biomeColor(T, M, out) {
  const lush = smooth(0.2, 0.7, M) * smooth(-4, 10, T);
  const cold = 1 - smooth(-8, 6, T);
  const hot = smooth(18, 30, T) * (1 - smooth(0.4, 0.8, M));
  let r = 0.07 + 0.12 * (1 - lush), g = 0.13 + 0.08 * lush, b = 0.035 + 0.01 * lush;
  r = r * (1 - cold) + 0.16 * cold; g = g * (1 - cold) + 0.15 * cold; b = b * (1 - cold) + 0.08 * cold;
  r += 0.1 * hot; g += 0.04 * hot;
  out[0] = r; out[1] = g; out[2] = b;
}

// shape: a PlanetShape; (ox, oy, oz): the chunk's lowest corner, metres from
// the planet's centre; s: voxel size in metres; opts.mask: which of the 26
// neighbours are finer (VOXEL.md 3.4).
export function buildChunk(shape, ox, oy, oz, s, opts = {}) {
  const size = CH * s, minWave = 2 * s;
  const cx = ox + size / 2, cy = oy + size / 2, cz = oz + size / 2;
  // VOXEL: heights from the planet-fixed lattice, so neighbours agree exactly; and the digging nearby
  if (!LAT || LAT.shape !== shape) LAT = new Lattice(shape);
  LAT.begin(ox - 3 * s, oy - 3 * s, oz - 3 * s, ox + size + 3 * s, oy + size + 3 * s, oz + size + 3 * s);
  const ops = WORKER_OPS.n ? WORKER_OPS.near(ox - 2 * s, oy - 2 * s, oz - 2 * s, ox + size + 2 * s, oy + size + 2 * s, oz + size + 2 * s, 8 * s) : null;
  const nOps = ops ? ops.length / OP : 0;

  // 1. ground height for every sample direction
  let hMin = Infinity, hMax = -Infinity;
  let sampleH, sampleW;
  // LOOK: rock kind, wetness and hollows for the ground colours (aGeo), worked out
  // on the height grid the first time a chunk with ground in it needs them
  let makeGeo = null, geo = null;
  let wet = false, wlMin = Infinity, wlMax = -Infinity;
  let caves = null; // LANDFORMS: where the ground is not a plain height field
  if (size < 0.4 * R) {
    // a small grid of heights over the chunk, seen from the nearest cube face
    const ac = [Math.abs(cx), Math.abs(cy), Math.abs(cz)];
    const a = ac[0] >= ac[1] && ac[0] >= ac[2] ? 0 : ac[1] >= ac[2] ? 1 : 2;
    const b = (a + 1) % 3, c = (a + 2) % 3;
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (let k = 0; k < 8; k++) {
      const p = [ox + ((k & 1) ? size + s : -s), oy + ((k & 2) ? size + s : -s), oz + ((k & 4) ? size + s : -s)];
      const u = p[b] / Math.abs(p[a]), v = p[c] / Math.abs(p[a]);
      if (u < uMin) uMin = u; if (u > uMax) uMax = u;
      if (v < vMin) vMin = v; if (v > vMax) vMax = v;
    }
    const sa = [cx, cy, cz][a] >= 0 ? 1 : -1;
    const du = (uMax - uMin) / (G - 1), dv = (vMax - vMin) / (G - 1);
    const d = [0, 0, 0];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      d[a] = sa; d[b] = uMin + i * du; d[c] = vMin + j * dv;
      LAT.heightWater(d[0], d[1], d[2], s, HWO); // VOXEL: from the lattice (was shape.heightWater at minWave)
      const h = HWO[0], w = HWO[1];
      HG[i + G * j] = h; WG[i + G * j] = w;
      if (w > h) { wet = true; if (w < wlMin) wlMin = w; if (w > wlMax) wlMax = w; }
      if (h < hMin) hMin = h; if (h > hMax) hMax = h;
    }
    const grid = (GR) => (px, py, pz) => {
      const p = a === 0 ? px : a === 1 ? py : pz, pb = b === 0 ? px : b === 1 ? py : pz, pc = c === 0 ? px : c === 1 ? py : pz;
      const fu = clamp((pb / Math.abs(p) - uMin) / du, 0, G - 1.0001), fv = clamp((pc / Math.abs(p) - vMin) / dv, 0, G - 1.0001);
      const i = fu | 0, j = fv | 0, tu = fu - i, tv = fv - j, k = i + G * j;
      return (GR[k] * (1 - tu) + GR[k + 1] * tu) * (1 - tv) + (GR[k + G] * (1 - tu) + GR[k + G + 1] * tu) * tv;
    };
    sampleH = grid(HG); sampleW = grid(WG);
    // LOOK (see makeGeo above)
    makeGeo = () => {
      const map = shape.map, V = map && map.vol, vols = [];
      if (V) {   // the volcanoes whose cones reach this chunk
        const cl = Math.hypot(cx, cy, cz) || 1, reach = size * 0.9;
        for (let o = 0; o < V.length; o += VS) {
          const dd = Math.hypot(cx / cl - V[o], cy / cl - V[o + 1], cz / cl - V[o + 2]) * R;
          if (dd < V[o + 15] * 1.3 + reach) vols.push(o);
        }
      }
      const cellM = (size + 2 * s) / (G - 1), kk = Math.max(1, Math.min(8, Math.round(30 / cellM)));
      const at = (ii, jj) => HG[clamp(ii, 0, G - 1) + G * clamp(jj, 0, G - 1)];
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const k = i + G * j;
        // hollows and ridges about 30 m across
        LG[k] = clamp(((at(i - kk, j) + at(i + kk, j) + at(i, j - kk) + at(i, j + kk)) / 4 - HG[k]) / (kk * cellM) * 4, -1, 1);
        d[a] = sa; d[b] = uMin + i * du; d[c] = vMin + j * dv;
        const l = Math.hypot(d[0], d[1], d[2]), x = d[0] / l, y = d[1] / l, z = d[2] / l;
        // volcanic: the cones, and a little across volcanic belts
        let vo = map && map.volc ? 0.25 * clamp(sampleMap(map, map.volc, x, y, z), 0, 1) : 0;
        for (const o of vols) vo = Math.max(vo, 1 - smooth(0.7 * V[o + 15], 1.15 * V[o + 15], Math.hypot(x - V[o], y - V[o + 1], z - V[o + 2]) * R));
        VG[k] = vo;
        YG[k] = map && map.layer ? clamp(sampleMap(map, map.layer, x, y, z), 0, 1) : 0;
        SG[k] = shape.layerShift ? shape.layerShift(x, y, z) : 0;
      }
      return { L: grid(LG), V: grid(VG), Y: grid(YG), S: grid(SG) };
    };
    caves = prepareCaves(shape, ox, oy, oz, s, size, HG, WG, G, grid, hMin, hMax); // LANDFORMS
  } else {
    sampleH = (px, py, pz) => LAT.heightWater(px, py, pz, s, HWO)[0]; // VOXEL: the lattice (was shape.height at minWave)
    sampleW = (px, py, pz) => LAT.heightWater(px, py, pz, s, HWO)[1];
    hMin = -9500; hMax = 9500; wet = true; wlMin = -9500; wlMax = 9500;
    void minWave;
  }

  // nothing to draw if the whole chunk is above the ground and the sea, or deep inside the ground
  const nx = clamp(0, ox - s, ox + size + s) - 0, ny = clamp(0, oy - s, oy + size + s), nz = clamp(0, oz - s, oz + size + s);
  const rNear = Math.hypot(nx, ny, nz);
  let rFar = 0;
  for (let k = 0; k < 8; k++) rFar = Math.max(rFar, Math.hypot(ox + ((k & 1) ? size + s : -s), oy + ((k & 2) ? size + s : -s), oz + ((k & 4) ? size + s : -s)));
  const margin = 2 * s;
  const groundIn = (rNear < R + hMax + margin && rFar > R + hMin - margin - (caves ? caves.reach : 0)) || nOps > 0; // VOXEL: digging can open any chunk
  const seaIn = wet && rNear < R + wlMax + margin && rFar > R + wlMin - margin;
  if (!groundIn && !seaIn) return null;

  // 2. VOXEL: the field, evaluated by the mesher at each lattice point at that
  // point's own detail d (VOXEL.md 2.2): height lattice, caves, digging. Far
  // above or below every height here its sign is certain, and no surface cell
  // ever reads such a point, so the lattice is skipped there.
  const out = { ground: null, water: null };
  const col = [0, 0, 0];
  const toff = [((ox % TEX_P) + TEX_P) % TEX_P, ((oy % TEX_P) + TEX_P) % TEX_P, ((oz % TEX_P) + TEX_P) % TEX_P];
  const finer = parseMask(opts.mask);
  const reachDown = caves ? caves.reach : 0;
  const groundValue = (px, py, pz, d) => {
    const r = Math.hypot(px, py, pz), m = 4 * d + 2 * s + 2;
    if (!nOps) {
      if (r > R + hMax + m) return R + hMax + m - r;
      if (r < R + hMin - m - reachDown) return R + hMin - m - reachDown - r;
    }
    LAT.heightWater(px, py, pz, d, HW2);
    let v = R + HW2[0] - r;
    if (caves) v = caveFull(caves, px, py, pz, v); // LANDFORMS
    if (nOps) v = applyOps(ops, nOps, v, px, py, pz, d); // VOXEL: digging
    return v;
  };

  // 3. the ground's vertices: colour and materials (VOXEL: moved here from the old surface nets)
  function groundVertex(buf, vi, wx, wy, wz, nx, ny, nz, cell) {
    const F = buf.f;
    const lx = F.pos[vi * 3], ly = F.pos[vi * 3 + 1], lz = F.pos[vi * 3 + 2];
    const r = Math.hypot(wx, wy, wz), ux = wx / r, uy = wy / r, uz = wz / r;
    {
      const alt = r - R, up = nx * ux + ny * uy + nz * uz;
      const T = shape.temperature(uy, alt), M = shape.moisture(ux, uy, uz);
      biomeColor(T, M, col);
      F.col[vi * 3] = col[0]; F.col[vi * 3 + 1] = col[1]; F.col[vi * 3 + 2] = col[2];
      // ground materials: soil, sand, gravel, rock
      const rock = 1 - smooth(0.6, 0.8, up);
      const beach = (1 - smooth(1.5, 5, alt)) * smooth(-60, -1, alt);
      const desert = (1 - smooth(0.18, 0.32, M)) * smooth(12, 20, T);
      const seabed = 1 - smooth(-3, -0.5, alt);
      let sand = Math.max(beach, desert, seabed * 0.8) * (1 - rock);
      const gravel = (1 - rock) * (1 - sand) * smooth(0.6, 0.85, (1 - smooth(0.75, 0.9, up)) + smooth(1800, 3200, alt) * 0.5);
      const soil = Math.max(0, 1 - rock - sand - gravel);
      F.mat[vi * 4] = soil; F.mat[vi * 4 + 1] = sand; F.mat[vi * 4 + 2] = gravel; F.mat[vi * 4 + 3] = rock;
      // grass and lying snow
      const grass = soil * smooth(0.78, 0.9, up) * smooth(0.12, 0.35, M) * smooth(-7, 0, T) * smooth(0.5, 3, alt);
      const snow = (1 - smooth(-6, -1, T)) * smooth(0.35, 0.6, up);
      F.bio[vi * 4] = grass; F.bio[vi * 4 + 1] = snow; F.bio[vi * 4 + 2] = M; F.bio[vi * 4 + 3] = T;
      F.tex[vi * 3] = toff[0] + lx; F.tex[vi * 3 + 1] = toff[1] + ly; F.tex[vi * 3 + 2] = toff[2] + lz;
      // LOOK (ground colours, ground.js): aGeo = volcanic rock 0..1; layered rock
      // (1 a hard bed, 0.45 a soft one, 0 none; beds 25 m thick as in planet.js);
      // wet ground by a river, lake or shore 0..1; 1 - hollow (hollow +1, ridge -1)
      if (!geo && makeGeo) geo = makeGeo();
      if (geo) {
        const lay = geo.Y(wx, wy, wz) * smooth(80, 400, alt);
        const sed = lay > 0.01 ? lay * (hardBed(Math.floor((alt + geo.S(wx, wy, wz)) / LAYER) + 1) ? 1 : 0.45) : 0;
        F.geo[vi * 4] = geo.V(wx, wy, wz); F.geo[vi * 4 + 1] = sed; F.geo[vi * 4 + 3] = 1 - geo.L(wx, wy, wz);
      } else { F.geo[vi * 4] = 0; F.geo[vi * 4 + 1] = 0; F.geo[vi * 4 + 3] = 1; }
      F.geo[vi * 4 + 2] = alt > -1 ? 1 - smooth(0.3, 7, alt - Math.max(0, sampleW(wx, wy, wz))) : 1;
      if (caves) { // LANDFORMS: under an overhang or in a cave the walls are bare rock, without grass or snow
        const k = smooth(0.7, 2.5, sampleH(wx, wy, wz) - alt);
        if (k > 0) {
          for (let q = 0; q < 3; q++) F.mat[vi * 4 + q] *= 1 - k;
          F.mat[vi * 4 + 3] += (1 - F.mat[vi * 4 + 3]) * k;
          F.bio[vi * 4] *= 1 - k; F.bio[vi * 4 + 1] *= 1 - k;
        }
      }
      // ORES: on the finest chunks, ore seams show where a natural cliff or a
      // river cut exposes them (coal bands black in the shale, ore stains),
      // asked of the rock just behind the face; the dug-face look below wins
      if (s <= 1 && up < 0.55 && alt > -1) {
        const mn = mineralAt(shape, wx - nx * 0.4, wy - ny * 0.4, wz - nz * 0.4);
        if (SEAM_ORES[mn]) {
          const lk = dugLook(mn), k = smooth(0.55, 0.3, up);
          F.mat[vi * 4] *= 1 - k; F.mat[vi * 4 + 1] *= 1 - k; F.mat[vi * 4 + 2] *= 1 - k; F.mat[vi * 4 + 3] += (1 - F.mat[vi * 4 + 3]) * k;
          if (lk.volc) F.geo[vi * 4] = Math.max(F.geo[vi * 4], k * lk.volc);
          if (lk.ore) { F.col[vi * 3] = 1 + k * lk.ore[0]; F.col[vi * 3 + 1] = 1 + k * lk.ore[1]; F.col[vi * 3 + 2] = 1 + k * lk.ore[2]; }
          if (lk.glo) F.col[vi * 3] = -k * lk.glo;
        }
      }
      // VOXEL: a dug face shows what the ground is made of there (minerals.js), bare
      if (nOps) {
        const below = LAT.heightWater(wx, wy, wz, cell, HW2)[0] - alt;
        const k = smooth(0.1, 0.4, below);
        if (k > 0) {
          const mn = mineralAt(shape, wx, wy, wz);
          // soil, sand, gravel, rock channels: loose cover by kind, bedrock and ore as rock
          // DIG: one table per MineralId (minerals.js DUG_LOOK), so new ids never break the look
          const lk = dugLook(mn), ch = lk.ch;
          for (let q = 0; q < 4; q++) F.mat[vi * 4 + q] = F.mat[vi * 4 + q] * (1 - k) + (q === ch ? k : 0);
          // Gothic & volcanic dug faces: dark volcanic basalt/obsidian/tuff (and coal, jet), pale salt/ice, glowing tidal crystal tint
          if (lk.volc) F.geo[vi * 4] = Math.max(F.geo[vi * 4], k * lk.volc);
          if (lk.col) { F.col[vi * 3] = lk.col[0]; F.col[vi * 3 + 1] = lk.col[1]; F.col[vi * 3 + 2] = lk.col[2]; }
          // DIG: ore tints for ground.js, as 1 + weight in the vertex colour
          if (lk.ore) { F.col[vi * 3] = 1 + k * lk.ore[0]; F.col[vi * 3 + 1] = 1 + k * lk.ore[1]; F.col[vi * 3 + 2] = 1 + k * lk.ore[2]; }
          if (lk.glo) F.col[vi * 3] = -k * lk.glo;   // ORES: gloamstone's violet-green, as a negative red (ground.js)
          F.bio[vi * 4] *= 1 - k; F.bio[vi * 4 + 1] *= 1 - k;
        }
      }
    }
  }

  // 4. water vertices: put exactly on their level sphere; kind, depth, level, slope (water.js)
  function waterVertex(buf, vi, wx, wy, wz, nx, ny, nz, cell) {
    const F = buf.f, r = Math.hypot(wx, wy, wz), ux = wx / r, uy = wy / r, uz = wz / r;
    LAT.heightWater(wx, wy, wz, cell, HW2);
    const hb = HW2[0], wl = HW2[1], k = (R + wl) / r;
    const px = wx * k, py = wy * k, pz = wz * k;
    F.pos[vi * 3] = px - ox; F.pos[vi * 3 + 1] = py - oy; F.pos[vi * 3 + 2] = pz - oz;
    F.nrm[vi * 3] = ux; F.nrm[vi * 3 + 1] = uy; F.nrm[vi * 3 + 2] = uz;
    let kind = 0, slope = 0;
    if (Math.abs(wl) > 0.01) {
      // inland: a river where the level slopes, a lake where it is flat
      const e = 4 * cell, ex = -uz, ez = ux, el = Math.hypot(ex, ez) || 1;
      const a = LAT.heightWater(px + (ex / el) * e, py, pz + (ez / el) * e, cell, HWO)[1];
      const b = LAT.heightWater(px - (ex / el) * e, py, pz - (ez / el) * e, cell, HWO)[1];
      const tx = uy * (ez / el), ty = uz * (ex / el) - ux * (ez / el), tz = -uy * (ex / el);
      const c = LAT.heightWater(px + tx * e, py + ty * e, pz + tz * e, cell, HWO)[1];
      const d2 = LAT.heightWater(px - tx * e, py - ty * e, pz - tz * e, cell, HWO)[1];
      slope = Math.hypot(a - b, c - d2) / (2 * e);
      kind = slope > 4e-4 ? 2 : 1;
    }
    F.wat[vi * 4] = kind; F.wat[vi * 4 + 1] = Math.min(500, Math.max(0, wl - hb)); F.wat[vi * 4 + 2] = wl; F.wat[vi * 4 + 3] = slope;
    F.tex[vi * 3] = toff[0] + px - ox; F.tex[vi * 3 + 1] = toff[1] + py - oy; F.tex[vi * 3 + 2] = toff[2] + pz - oz;
    void nx; void ny; void nz;
  }

  if (groundIn) {
    out.ground = meshDual({ ox, oy, oz, s, finer, value: groundValue, buf: TB, onVertex: groundVertex });
  }
  if (seaIn) {
    // water surface: the sea, rivers and lakes, kept only where the ground is below it
    // (asked of the height lattice itself, so it works even where a voxel is wider than the coast)
    const waterValue = (px, py, pz, d) => { LAT.heightWater(px, py, pz, d, HW2); return R + HW2[1] - Math.hypot(px, py, pz); };
    const dry = (px, py, pz, d) => { LAT.heightWater(px, py, pz, d, HW2); return HW2[0] >= HW2[1]; };
    out.water = meshDual({ ox, oy, oz, s, finer, value: waterValue, buf: WB, onVertex: waterVertex, dry });
  }
  if (!out.ground && !out.water) return { ground: null, water: null, none: true };
  return out;
}
