// The planet: a cube grid of blocks with a ball-shaped world inside it.
// The planet's centre is the centre of the grid, and "down" everywhere
// points toward that centre.

import { AIR, STONE, DIRT, SAND, GRAVEL, WATER, CORE } from './materials.js';
import { LAPSE_C_PER_KM, CLIMATE_M_PER_BLOCK } from './environment.js';
import { hashString, mulberry32, makeNoise3, fbm, ridged } from './noise.js';
import { temperature, biomeOf, baseMoisture, B } from './climate.js';

export const CHUNK = 16; // the grid is drawn in 16x16x16 pieces

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// A value stored for every direction from the centre (a "cube map"):
// used for terrain height and moisture.
export class CubeField {
  constructor(res) {
    this.res = res;
    this.data = new Float32Array(6 * res * res);
  }
  fill(fn) {
    const r = this.res;
    for (let f = 0; f < 6; f++) {
      for (let j = 0; j < r; j++) {
        for (let i = 0; i < r; i++) {
          const u = ((i + 0.5) / r) * 2 - 1, v = ((j + 0.5) / r) * 2 - 1;
          let x, y, z;
          switch (f) {
            case 0: x = 1; y = v; z = u; break;
            case 1: x = -1; y = v; z = u; break;
            case 2: x = u; y = 1; z = v; break;
            case 3: x = u; y = -1; z = v; break;
            case 4: x = u; y = v; z = 1; break;
            default: x = u; y = v; z = -1;
          }
          const l = Math.hypot(x, y, z);
          this.data[(f * r + j) * r + i] = fn(x / l, y / l, z / l);
        }
      }
    }
  }
  sample(x, y, z) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let f, u, v, m;
    if (ax >= ay && ax >= az) { f = x > 0 ? 0 : 1; m = ax; u = z / m; v = y / m; }
    else if (ay >= az) { f = y > 0 ? 2 : 3; m = ay; u = x / m; v = z / m; }
    else { f = z > 0 ? 4 : 5; m = az; u = x / m; v = y / m; }
    const r = this.res;
    let fx = (u * 0.5 + 0.5) * r - 0.5, fy = (v * 0.5 + 0.5) * r - 0.5;
    fx = fx < 0 ? 0 : fx > r - 1 ? r - 1 : fx;
    fy = fy < 0 ? 0 : fy > r - 1 ? r - 1 : fy;
    const i0 = Math.floor(fx), j0 = Math.floor(fy);
    const i1 = Math.min(i0 + 1, r - 1), j1 = Math.min(j0 + 1, r - 1);
    const tx = fx - i0, ty = fy - j0, base = f * r * r, d = this.data;
    return (d[base + j0 * r + i0] * (1 - tx) + d[base + j0 * r + i1] * tx) * (1 - ty) +
           (d[base + j1 * r + i0] * (1 - tx) + d[base + j1 * r + i1] * tx) * ty;
  }
}

export class World {
  constructor(size, seedText) {
    this.N = size;
    this.c = size / 2;
    this.k = size / 160;                       // scale factor vs. the medium planet
    this.R = Math.round(size * 0.36);          // sea-level radius in blocks
    this.seaR = this.R;
    this.maxH = Math.floor(this.c - this.R - 3); // highest mountains
    this.maxD = Math.round(16 * this.k);       // deepest ocean
    this.coreR = Math.round(this.R * 0.3);
    this.vox = new Uint8Array(size * size * size);
    // How full each block is, 0..255. The smooth ground surface passes where
    // this crosses the middle (127.5). Solid blocks are always 128 or more,
    // air and water always 127 or less.
    this.dens = new Uint8Array(size * size * size);
    this.nc = size / CHUNK;
    this.dirty = new Set();                    // chunks that need redrawing
    this.listeners = [];                       // called on every block change
    this.seedText = seedText;
    this.height = new CubeField(Math.max(96, size));
    this.moist = new CubeField(64);
    // lapse: °C lost per block of height (one block is 150 m for the climate)
    this.lapsePerBlock = (LAPSE_C_PER_KM * CLIMATE_M_PER_BLOCK) / 1000 / this.k;
    this.clim = { decl: 0, offset: 0, humid: 0, lapse: this.lapsePerBlock, sunLag: [1, 0, 0] };
  }

  generate() {
    const rand = mulberry32(hashString(this.seedText));
    const nC = makeNoise3(rand), nW = makeNoise3(rand), nM = makeNoise3(rand);
    const nD = makeNoise3(rand), nH = makeNoise3(rand), nG = makeNoise3(rand);
    const H = this.maxH, D = this.maxD, k = this.k;
    const seaBias = -0.03 + (rand() - 0.5) * 0.08; // some seeds wetter, some drier

    // 1. Height of the ground in every direction.
    this.height.fill((x, y, z) => {
      const w = fbm(nW, x * 1.1, y * 1.1, z * 1.1, 3) * 0.4; // warp: twistier coasts
      const cont = fbm(nC, x * 1.25 + w, y * 1.25 - w, z * 1.25 + w * 0.5, 6) + seaBias;
      const detail = fbm(nD, x * 7, y * 7, z * 7, 3);
      let e;
      if (cont > 0) {
        const mountainMask = smooth(0.03, 0.32, cont);
        const rg = ridged(nM, x * 2.4, y * 2.4, z * 2.4, 5);
        e = cont * 1.35 * H * 0.6 + Math.pow(rg, 2.0) * mountainMask * H * 0.8 + detail * 1.2 * k;
      } else {
        e = cont * D * 2.6 + detail * 1.0 * k;
      }
      return Math.max(-D, Math.min(H, e));
    });

    // 2. Base moisture in every direction.
    this.moist.fill((x, y, z) => {
      const lat = Math.asin(y);
      return baseMoisture(lat, fbm(nH, x * 2.2, y * 2.2, z * 2.2, 4), this.height.sample(x, y, z) / k);
    });

    // 3. Fill the blocks.
    const N = this.N, c = this.c, vox = this.vox, dens = this.dens, R = this.R;
    const outer = R + H + 1, outer2 = outer * outer;
    const inner = R - D - 4, inner2 = inner * inner;
    const core2 = this.coreR * this.coreR;
    const clim0 = { decl: 0, offset: 0, lapse: this.lapsePerBlock };
    for (let z = 0; z < N; z++) {
      const dz = z + 0.5 - c;
      for (let y = 0; y < N; y++) {
        const dy = y + 0.5 - c;
        for (let x = 0; x < N; x++) {
          const dx = x + 0.5 - c;
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 > outer2) continue;
          const i = x + N * (y + N * z);
          if (r2 < inner2) { vox[i] = r2 < core2 ? CORE : STONE; dens[i] = 255; continue; }
          const r = Math.sqrt(r2);
          const nx = dx / r, ny = dy / r, nz = dz / r;
          const e = this.height.sample(nx, ny, nz);
          const surf = R + e;
          const dv = Math.round(127.5 + (surf - r) * 127);
          dens[i] = dv < 0 ? 0 : dv > 255 ? 255 : dv;
          if (r > surf) {
            if (r < this.seaR + 0.5) vox[i] = WATER;
            continue;
          }
          const depth = surf - r;
          let m = STONE;
          if (depth < 3.2) {
            if (e < 1.4 * k && e > -2.5 * k) m = depth < 2.5 ? SAND : STONE;          // beaches
            else if (e <= -2.5 * k) m = depth < 1.8 ? (nG(nx * 9, ny * 9, nz * 9) > 0.15 ? GRAVEL : SAND) : STONE; // sea floor
            else if (e > H * 0.74) m = STONE;                                        // bare peaks
            else {
              const M = this.moist.sample(nx, ny, nz);
              const T = temperature(Math.asin(ny), e, M, clim0);
              m = depth < 3 && biomeOf(T, M) === B.DESERT ? SAND : DIRT;
            }
          }
          vox[i] = m;
        }
      }
    }
  }

  // ---------- block access ----------
  idx(x, y, z) { return x + this.N * (y + this.N * z); }
  inb(x, y, z) { const N = this.N; return x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N; }
  get(x, y, z) { return this.inb(x, y, z) ? this.vox[x + this.N * (y + this.N * z)] : AIR; }
  xyz(i, out) {
    const N = this.N;
    out[0] = i % N; out[1] = ((i / N) | 0) % N; out[2] = (i / (N * N)) | 0;
    return out;
  }

  // Change a block. d: how full (optional); kept on the right side of 127.5.
  set(i, m, d) {
    const old = this.vox[i];
    const solid = m !== AIR && m !== WATER;
    if (d === undefined) d = solid ? 255 : 0;
    else d = solid ? Math.max(128, Math.min(255, d)) : Math.max(0, Math.min(127, d));
    d = Math.floor(d + Math.random()); // random rounding keeps slow, steady work from vanishing
    if (old === m && this.dens[i] === d) return;
    this.vox[i] = m;
    this.dens[i] = d;
    const N = this.N;
    const x = i % N, y = ((i / N) | 0) % N, z = (i / (N * N)) | 0;
    this.markDirty(x, y, z);
    if (old !== m) for (const l of this.listeners) l(i, old, m, x, y, z);
  }

  // Change only how full a block is, not what it is.
  setDensity(i, d) {
    const m = this.vox[i];
    const solid = m !== AIR && m !== WATER;
    d = Math.floor(Math.random() + (solid ? Math.max(128, Math.min(255, d)) : Math.max(0, Math.min(127, d))));
    d = solid ? Math.min(255, d) : Math.min(127, d);
    if (this.dens[i] === d) return;
    this.dens[i] = d;
    const N = this.N;
    this.markDirty(i % N, ((i / N) | 0) % N, (i / (N * N)) | 0);
  }

  // Smoothly blended fullness at any point (world coordinates). >= 127.5 is ground.
  fieldAt(px, py, pz) {
    const N = this.N, d = this.dens;
    const gx = px + this.c - 0.5, gy = py + this.c - 0.5, gz = pz + this.c - 0.5;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
    if (x0 < 0 || y0 < 0 || z0 < 0 || x0 >= N - 1 || y0 >= N - 1 || z0 >= N - 1) return 0;
    const tx = gx - x0, ty = gy - y0, tz = gz - z0;
    const i = x0 + N * (y0 + N * z0), NN = N * N;
    const c00 = d[i] * (1 - tx) + d[i + 1] * tx;
    const c10 = d[i + N] * (1 - tx) + d[i + N + 1] * tx;
    const c01 = d[i + NN] * (1 - tx) + d[i + NN + 1] * tx;
    const c11 = d[i + NN + N] * (1 - tx) + d[i + NN + N + 1] * tx;
    return (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
  }

  // Where the smooth ground lies between a solid block and the open block above it.
  surfacePoint(ground, cell, out) {
    const N = this.N, c = this.c;
    const dg = this.dens[ground], da = this.dens[cell];
    const t = dg === da ? 0.5 : Math.max(0, Math.min(1, (dg - 127.5) / (dg - da)));
    const gx = ground % N, gy = ((ground / N) | 0) % N, gz = (ground / (N * N)) | 0;
    const ax = cell % N, ay = ((cell / N) | 0) % N, az = (cell / (N * N)) | 0;
    out.set(gx + (ax - gx) * t + 0.5 - c, gy + (ay - gy) * t + 0.5 - c, gz + (az - gz) * t + 0.5 - c);
    return out;
  }

  markDirty(x, y, z) {
    const nc = this.nc, cx = x >> 4, cy = y >> 4, cz = z >> 4;
    const lx = x & 15, ly = y & 15, lz = z & 15;
    const ax0 = lx === 0 ? -1 : 0, ax1 = lx === 15 ? 1 : 0;
    const ay0 = ly === 0 ? -1 : 0, ay1 = ly === 15 ? 1 : 0;
    const az0 = lz === 0 ? -1 : 0, az1 = lz === 15 ? 1 : 0;
    for (let a = ax0; a <= ax1; a++) for (let b = ay0; b <= ay1; b++) for (let d = az0; d <= az1; d++) {
      const X = cx + a, Y = cy + b, Z = cz + d;
      if (X < 0 || Y < 0 || Z < 0 || X >= nc || Y >= nc || Z >= nc) continue;
      this.dirty.add(X + nc * (Y + nc * Z));
    }
  }

  // ---------- geometry helpers ----------
  radius(x, y, z) { const c = this.c; return Math.hypot(x + 0.5 - c, y + 0.5 - c, z + 0.5 - c); }
  radiusI(i) {
    const N = this.N, c = this.c;
    return Math.hypot(i % N + 0.5 - c, ((i / N) | 0) % N + 0.5 - c, ((i / (N * N)) | 0) + 0.5 - c);
  }
  // Index step toward the centre: gravity on a block planet.
  downDelta(x, y, z) {
    const c = this.c, N = this.N;
    const dx = x + 0.5 - c, dy = y + 0.5 - c, dz = z + 0.5 - c;
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    if (ax >= ay && ax >= az) return dx > 0 ? -1 : 1;
    if (ay >= az) return dy > 0 ? -N : N;
    return dz > 0 ? -N * N : N * N;
  }
  downDeltaI(i) {
    const N = this.N;
    return this.downDelta(i % N, ((i / N) | 0) % N, (i / (N * N)) | 0);
  }
  isUnderSea(x, y, z) { return this.radius(x, y, z) < this.seaR + 0.5; }

  // Walk inward from the sky along a direction; first block that is not air.
  surfaceAt(nx, ny, nz) {
    const c = this.c, N = this.N;
    let prev = -1;
    for (let r = this.R + this.maxH + 1.5; r > this.coreR; r -= 0.4) {
      const x = Math.floor(c + nx * r), y = Math.floor(c + ny * r), z = Math.floor(c + nz * r);
      const i = x + N * (y + N * z);
      if (i === prev) continue;
      const m = this.vox[i];
      if (m !== AIR) return { ground: i, mat: m };
      prev = i;
    }
    return null;
  }

  // Follow a ray through the grid; returns the first block hit.
  raycast(o, d, hitWater = true) {
    const N = this.N, c = this.c;
    let ox = o.x + c, oy = o.y + c, oz = o.z + c;
    const dx = d.x, dy = d.y, dz = d.z;
    let t0 = 0, t1 = Infinity;
    const slab = (oo, dd) => {
      if (Math.abs(dd) < 1e-9) return oo >= 0 && oo <= N;
      let ta = -oo / dd, tb = (N - oo) / dd;
      if (ta > tb) { const t = ta; ta = tb; tb = t; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      return true;
    };
    if (!slab(ox, dx) || !slab(oy, dy) || !slab(oz, dz) || t0 > t1) return null;
    const ts = t0 + 1e-4;
    ox += dx * ts; oy += dy * ts; oz += dz * ts;
    let x = Math.min(N - 1, Math.max(0, Math.floor(ox)));
    let y = Math.min(N - 1, Math.max(0, Math.floor(oy)));
    let z = Math.min(N - 1, Math.max(0, Math.floor(oz)));
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? 1 / Math.abs(dx) : Infinity;
    const tdy = dy !== 0 ? 1 / Math.abs(dy) : Infinity;
    const tdz = dz !== 0 ? 1 / Math.abs(dz) : Infinity;
    let tmx = dx !== 0 ? (sx > 0 ? x + 1 - ox : ox - x) * tdx : Infinity;
    let tmy = dy !== 0 ? (sy > 0 ? y + 1 - oy : oy - y) * tdy : Infinity;
    let tmz = dz !== 0 ? (sz > 0 ? z + 1 - oz : oz - z) * tdz : Infinity;
    let prev = -1;
    for (let s = 0; s < N * 3; s++) {
      if (x < 0 || y < 0 || z < 0 || x >= N || y >= N || z >= N) return null;
      const i = x + N * (y + N * z);
      const m = this.vox[i];
      if (m !== AIR && (hitWater || m !== WATER)) return { i, x, y, z, prev, mat: m };
      prev = i;
      if (tmx < tmy && tmx < tmz) { x += sx; tmx += tdx; }
      else if (tmy < tmz) { y += sy; tmy += tdy; }
      else { z += sz; tmz += tdz; }
    }
    return null;
  }

  // Latitude, longitude, height and moisture at a block.
  place(x, y, z) {
    const c = this.c;
    const px = x + 0.5 - c, py = y + 0.5 - c, pz = z + 0.5 - c;
    const r = Math.hypot(px, py, pz);
    const nx = px / r, ny = py / r, nz = pz / r;
    return {
      nx, ny, nz, r,
      lat: Math.asin(ny), lon: Math.atan2(nz, nx),
      elev: r - this.seaR,
      moist: this.moist.sample(nx, ny, nz),
    };
  }
}
