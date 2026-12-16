// Builds one chunk of ground: 32 x 32 x 32 voxels of any size, smoothed
// into a surface (surface nets). Runs in a background worker. Everything
// here uses plain arrays so the result can be handed back to the page.

import { R, LAYER, hardBed } from './planet.js';
import { sampleMap, VS } from './tectonics.js'; // LOOK: rock kind for the ground colours (aGeo below)

export const CH = 32;            // voxels per chunk side
const S = CH + 2;                // samples per side (one before, one after)
const Q = CH + 1;                // cells per side that can hold a vertex
const TEX_P = 4096;              // texture coordinates wrap every 4096 m

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

// work buffers, reused between chunks
const D = new Float32Array(S * S * S);
const G = 56;
const HG = new Float64Array(G * G);
const WG = new Float64Array(G * G); // water surface (sea, river or lake level)
// LOOK: per grid point, for the ground colours (aGeo): hollow (+) or ridge (-),
// volcanic rock, layered rock, the rock beds' offset
const LG = new Float32Array(G * G), VG = new Float32Array(G * G), YG = new Float32Array(G * G), SG = new Float32Array(G * G);
const HWO = [0, 0];
const VI = new Int32Array(Q * Q * Q);
const WI = new Int32Array(Q * Q * Q);
const MAXV = Q * Q * Q;
const val = new Float32Array(8);

function makeBuf(water) {
  return {
    water, v: 0, i: 0,
    pos: new Float32Array(MAXV * 3 + 30000), nrm: new Float32Array(MAXV * 3 + 30000),
    col: water ? null : new Float32Array(MAXV * 3 + 30000),
    mat: water ? null : new Float32Array(MAXV * 4 + 40000),
    geo: water ? null : new Float32Array(MAXV * 4 + 40000), // LOOK: aGeo, see vertex()
    bio: water ? null : new Float32Array(MAXV * 4 + 40000),
    tex: water ? null : new Float32Array(MAXV * 3 + 30000),
    idx: new Uint32Array(CH * CH * CH * 18 + 60000),
  };
}
const TB = makeBuf(false), WB = makeBuf(true);

const sIdx = (x, y, z) => x + S * (y + S * z);
const qIdx = (x, y, z) => x + Q * (y + Q * z);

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
// the planet's centre; s: voxel size in metres.
export function buildChunk(shape, ox, oy, oz, s) {
  const size = CH * s, minWave = 2 * s;
  const cx = ox + size / 2, cy = oy + size / 2, cz = oz + size / 2;

  // 1. ground height for every sample direction
  let hMin = Infinity, hMax = -Infinity;
  let sampleH, sampleW;
  // LOOK: rock kind, wetness and hollows for the ground colours (aGeo), worked out
  // on the height grid the first time a chunk with ground in it needs them
  let makeGeo = null, geo = null;
  let wet = false, wlMin = Infinity, wlMax = -Infinity;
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
      const l = Math.hypot(d[0], d[1], d[2]);
      shape.heightWater(d[0] / l, d[1] / l, d[2] / l, minWave, HWO);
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
  } else {
    sampleH = (px, py, pz) => { const l = Math.hypot(px, py, pz); return l < 1 ? 0 : shape.height(px / l, py / l, pz / l, minWave); }; // the centre has no direction
    sampleW = () => 0;
    hMin = -9500; hMax = 9500; wet = true; wlMin = 0; wlMax = 0;
  }

  // nothing to draw if the whole chunk is above the ground and the sea, or deep inside the ground
  const nx = clamp(0, ox - s, ox + size + s) - 0, ny = clamp(0, oy - s, oy + size + s), nz = clamp(0, oz - s, oz + size + s);
  const rNear = Math.hypot(nx, ny, nz);
  let rFar = 0;
  for (let k = 0; k < 8; k++) rFar = Math.max(rFar, Math.hypot(ox + ((k & 1) ? size + s : -s), oy + ((k & 2) ? size + s : -s), oz + ((k & 4) ? size + s : -s)));
  const margin = 2 * s;
  const groundIn = rNear < R + hMax + margin && rFar > R + hMin - margin;
  const seaIn = wet && rNear < R + wlMax + margin && rFar > R + wlMin - margin;
  if (!groundIn && !seaIn) return null;

  // 2. fullness of every sample: metres inside the ground (negative: in the air)
  let anyT = false, pos = false, neg = false;
  if (groundIn) {
    for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const px = ox + (i - 1) * s, py = oy + (j - 1) * s, pz = oz + (k - 1) * s;
      const v = R + sampleH(px, py, pz) - Math.hypot(px, py, pz);
      D[sIdx(i, j, k)] = v;
      if (v > 0) pos = true; else neg = true;
    }
    anyT = pos && neg;
  }

  // 3. surface nets
  const out = { ground: null, water: null };
  const col = [0, 0, 0];
  const toff = [((ox % TEX_P) + TEX_P) % TEX_P, ((oy % TEX_P) + TEX_P) % TEX_P, ((oz % TEX_P) + TEX_P) % TEX_P];

  function vertex(buf, V, field, qx, qy, qz) {
    const qi = qIdx(qx, qy, qz);
    if (V[qi] >= 0) return V[qi];
    if (V[qi] === -2) return -1;
    let mask = 0;
    for (let k = 0; k < 8; k++) {
      const v = field(qx + (k & 1), qy + ((k >> 1) & 1), qz + ((k >> 2) & 1));
      val[k] = v;
      if (v > 0) mask |= 1 << k;
    }
    if (mask === 0 || mask === 255) { V[qi] = -2; return -1; }
    let fx = 0, fy = 0, fz = 0, n = 0;
    for (const [ea, eb] of EDGES) {
      if ((val[ea] > 0) === (val[eb] > 0)) continue;
      const t = val[ea] / (val[ea] - val[eb]);
      fx += (ea & 1) + ((eb & 1) - (ea & 1)) * t;
      fy += ((ea >> 1) & 1) + (((eb >> 1) & 1) - ((ea >> 1) & 1)) * t;
      fz += ((ea >> 2) & 1) + (((eb >> 2) & 1) - ((ea >> 2) & 1)) * t;
      n++;
    }
    const lx = (qx - 1 + fx / n) * s, ly = (qy - 1 + fy / n) * s, lz = (qz - 1 + fz / n) * s;
    const wx = ox + lx, wy = oy + ly, wz = oz + lz;
    const r = Math.hypot(wx, wy, wz), ux = wx / r, uy = wy / r, uz = wz / r;
    let gx = val[1] + val[3] + val[5] + val[7] - val[0] - val[2] - val[4] - val[6];
    let gy = val[2] + val[3] + val[6] + val[7] - val[0] - val[1] - val[4] - val[5];
    let gz = val[4] + val[5] + val[6] + val[7] - val[0] - val[1] - val[2] - val[3];
    let gl = Math.hypot(gx, gy, gz);
    if (gl < 1e-9) { gx = -ux; gy = -uy; gz = -uz; gl = 1; }
    let nx = -gx / gl, ny = -gy / gl, nz = -gz / gl;
    if (buf.water) { nx = ux; ny = uy; nz = uz; }
    const vi = buf.v++;
    buf.pos[vi * 3] = lx; buf.pos[vi * 3 + 1] = ly; buf.pos[vi * 3 + 2] = lz;
    buf.nrm[vi * 3] = nx; buf.nrm[vi * 3 + 1] = ny; buf.nrm[vi * 3 + 2] = nz;
    if (!buf.water) {
      const alt = r - R, up = nx * ux + ny * uy + nz * uz;
      const T = shape.temperature(uy, alt), M = shape.moisture(ux, uy, uz);
      biomeColor(T, M, col);
      buf.col[vi * 3] = col[0]; buf.col[vi * 3 + 1] = col[1]; buf.col[vi * 3 + 2] = col[2];
      // ground materials: soil, sand, gravel, rock
      const rock = 1 - smooth(0.6, 0.8, up);
      const beach = (1 - smooth(1.5, 5, alt)) * smooth(-60, -1, alt);
      const desert = (1 - smooth(0.18, 0.32, M)) * smooth(12, 20, T);
      const seabed = 1 - smooth(-3, -0.5, alt);
      let sand = Math.max(beach, desert, seabed * 0.8) * (1 - rock);
      const gravel = (1 - rock) * (1 - sand) * smooth(0.6, 0.85, (1 - smooth(0.75, 0.9, up)) + smooth(1800, 3200, alt) * 0.5);
      const soil = Math.max(0, 1 - rock - sand - gravel);
      buf.mat[vi * 4] = soil; buf.mat[vi * 4 + 1] = sand; buf.mat[vi * 4 + 2] = gravel; buf.mat[vi * 4 + 3] = rock;
      // grass and lying snow
      const grass = soil * smooth(0.78, 0.9, up) * smooth(0.12, 0.35, M) * smooth(-7, 0, T) * smooth(0.5, 3, alt);
      const snow = (1 - smooth(-6, -1, T)) * smooth(0.35, 0.6, up);
      buf.bio[vi * 4] = grass; buf.bio[vi * 4 + 1] = snow; buf.bio[vi * 4 + 2] = M; buf.bio[vi * 4 + 3] = T;
      buf.tex[vi * 3] = toff[0] + lx; buf.tex[vi * 3 + 1] = toff[1] + ly; buf.tex[vi * 3 + 2] = toff[2] + lz;
      // LOOK (ground colours, ground.js): aGeo = volcanic rock 0..1; layered rock
      // (1 a hard bed, 0.45 a soft one, 0 none; beds 25 m thick as in planet.js);
      // wet ground by a river, lake or shore 0..1; 1 - hollow (hollow +1, ridge -1)
      if (!geo && makeGeo) geo = makeGeo();
      if (geo) {
        const lay = geo.Y(wx, wy, wz) * smooth(80, 400, alt);
        const sed = lay > 0.01 ? lay * (hardBed(Math.floor((alt + geo.S(wx, wy, wz)) / LAYER) + 1) ? 1 : 0.45) : 0;
        buf.geo[vi * 4] = geo.V(wx, wy, wz); buf.geo[vi * 4 + 1] = sed; buf.geo[vi * 4 + 3] = 1 - geo.L(wx, wy, wz);
      } else { buf.geo[vi * 4] = 0; buf.geo[vi * 4 + 1] = 0; buf.geo[vi * 4 + 3] = 1; }
      buf.geo[vi * 4 + 2] = alt > -1 ? 1 - smooth(0.3, 7, alt - Math.max(0, sampleW(wx, wy, wz))) : 1;
    }
    V[qi] = vi;
    return vi;
  }

  function quad(buf, a, b, c, d, flip) {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const I = buf.idx; let k = buf.i;
    if (!flip) { I[k++] = a; I[k++] = b; I[k++] = c; I[k++] = a; I[k++] = c; I[k++] = d; }
    else { I[k++] = a; I[k++] = c; I[k++] = b; I[k++] = a; I[k++] = d; I[k++] = c; }
    buf.i = k;
  }

  // Skirts: walls hanging down from the chunk's border edges, hiding the
  // small cracks where a detailed chunk meets a coarser neighbour.
  function skirt(buf, a, b) {
    const P = buf.pos, N = buf.nrm;
    const sk = 2.5 * s;
    const base = buf.v;
    for (const v of [a, b]) {
      const o = buf.v++;
      const wx = ox + P[v * 3], wy = oy + P[v * 3 + 1], wz = oz + P[v * 3 + 2], r = Math.hypot(wx, wy, wz);
      P[o * 3] = P[v * 3] - wx / r * sk; P[o * 3 + 1] = P[v * 3 + 1] - wy / r * sk; P[o * 3 + 2] = P[v * 3 + 2] - wz / r * sk;
      N[o * 3] = N[v * 3]; N[o * 3 + 1] = N[v * 3 + 1]; N[o * 3 + 2] = N[v * 3 + 2];
      if (!buf.water) {
        for (let q = 0; q < 3; q++) { buf.col[o * 3 + q] = buf.col[v * 3 + q]; buf.tex[o * 3 + q] = buf.tex[v * 3 + q] - [wx, wy, wz][q] / r * sk; }
        for (let q = 0; q < 4; q++) { buf.mat[o * 4 + q] = buf.mat[v * 4 + q]; buf.bio[o * 4 + q] = buf.bio[v * 4 + q]; buf.geo[o * 4 + q] = buf.geo[v * 4 + q]; }
      }
    }
    const I = buf.idx; let k = buf.i;
    // both windings, so the wall shows from either side
    I[k++] = a; I[k++] = b; I[k++] = base + 1; I[k++] = a; I[k++] = base + 1; I[k++] = base;
    I[k++] = a; I[k++] = base + 1; I[k++] = b; I[k++] = a; I[k++] = base; I[k++] = base + 1;
    buf.i = k;
  }

  function mesh(buf, V, field, solidAt, keepCell) {
    buf.v = 0; buf.i = 0; V.fill(-1);
    const border = [];
    for (let lz = 1; lz <= CH; lz++) for (let ly = 1; ly <= CH; ly++) for (let lx = 1; lx <= CH; lx++) {
      const s0 = solidAt(lx, ly, lz);
      for (let a = 0; a < 3; a++) {
        const s1 = solidAt(lx + (a === 0), ly + (a === 1), lz + (a === 2));
        if (s0 === s1) continue;
        const u = (a + 1) % 3, v = (a + 2) % 3;
        const c0 = [lx, ly, lz], c1 = [lx, ly, lz], c2 = [lx, ly, lz], c3 = [lx, ly, lz];
        c1[u]--; c2[u]--; c2[v]--; c3[v]--;
        if (keepCell && !keepCell(c0, c1, c2, c3)) continue;
        const cs = [c0, c1, c2, c3];
        const ids = cs.map((cc) => vertex(buf, V, field, cc[0], cc[1], cc[2]));
        quad(buf, ids[0], ids[1], ids[2], ids[3], !s0);
        if (ids.some((x) => x < 0)) continue;
        // border edges of this quad: both cells on the same outer layer
        for (let e = 0; e < 4; e++) {
          const A = cs[e], B = cs[(e + 1) & 3];
          for (let ax = 0; ax < 3; ax++) {
            if ((A[ax] === 0 && B[ax] === 0) || (A[ax] === CH && B[ax] === CH)) { border.push(ids[e], ids[(e + 1) & 3]); break; }
          }
        }
      }
    }
    if (!buf.water) for (let k = 0; k < border.length; k += 2) skirt(buf, border[k], border[k + 1]);
    if (!buf.i) return null;
    const v = buf.v;
    const res = { pos: buf.pos.slice(0, v * 3), nrm: buf.nrm.slice(0, v * 3), idx: buf.idx.slice(0, buf.i) };
    if (!buf.water) { res.col = buf.col.slice(0, v * 3); res.mat = buf.mat.slice(0, v * 4); res.bio = buf.bio.slice(0, v * 4); res.tex = buf.tex.slice(0, v * 3); res.geo = buf.geo.slice(0, v * 4); }
    return res;
  }

  if (anyT) {
    out.ground = mesh(TB, VI, (x, y, z) => D[sIdx(x, y, z)], (x, y, z) => D[sIdx(x, y, z)] > 0);
  }
  if (seaIn) {
    // water surface: the sea, rivers and lakes, kept only where the ground is below it
    const wf = (x, y, z) => { const px = ox + (x - 1) * s, py = oy + (y - 1) * s, pz = oz + (z - 1) * s; return R + sampleW(px, py, pz) - Math.hypot(px, py, pz); };
    // dry: the ground at this spot is above sea level (asked of the height
    // formula itself, so it works even where a voxel is wider than the coast)
    const dry = (cell) => { const px = ox + (cell[0] - 0.5) * s, py = oy + (cell[1] - 0.5) * s, pz = oz + (cell[2] - 0.5) * s; return sampleH(px, py, pz) >= sampleW(px, py, pz); };
    out.water = mesh(WB, WI, wf, (x, y, z) => wf(x, y, z) > 0, (c0, c1, c2, c3) => !(dry(c0) && dry(c1) && dry(c2) && dry(c3)));
  }
  if (!out.ground && !out.water) return null;
  return out;
}
