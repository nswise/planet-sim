// Turns one 16x16x16 piece of the grid into a smooth surface ("surface nets").
// Every block has a fullness 0..255; the ground surface passes where that
// crosses the middle. One point is placed inside each little cube of 8 block
// centres that the surface passes through, and neighbouring points are joined
// into quads. The result: slopes and rounded hills instead of stairs.
//
// Water gets its own smooth surface (the sea is a true sphere).
//
// Each vertex carries aBio = (grass amount, moisture, shade, snow-ability):
// the terrain shader uses these with the climate to colour grass and snow.

import * as THREE from 'three';
import { AIR, WATER, DIRT, SAND, GRAVEL, MATS } from './materials.js';
import { CHUNK } from './world.js';

const LIN = MATS.map((m) => new THREE.Color(m.color)); // linear colours
const S = CHUNK + 3;          // samples per side (one extra before, two after)
const Q = CHUNK + 2;          // cubes per side
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

class Buf {
  constructor(maxV, maxQ) {
    this.pos = new Float32Array(maxV * 3);
    this.nrm = new Float32Array(maxV * 3);
    this.col = new Float32Array(maxV * 3);
    this.bio = new Float32Array(maxV * 4);
    this.mat = new Float32Array(maxV * 4); // weights: soil, sand, gravel, stone
    this.idx = new Uint32Array(maxQ * 6);
    this.v = 0; this.i = 0;
  }
  geometry() {
    if (!this.i) return null;
    const v = this.v, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, v * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, v * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, v * 3), 3));
    g.setAttribute('aBio', new THREE.BufferAttribute(this.bio.slice(0, v * 4), 4));
    g.setAttribute('aMat', new THREE.BufferAttribute(this.mat.slice(0, v * 4), 4));
    g.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.i), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const opq = new Buf(Q * Q * Q, CHUNK * CHUNK * CHUNK * 3);
const wat = new Buf(Q * Q * Q, CHUNK * CHUNK * CHUNK * 3);
const TF = new Float32Array(S * S * S);   // ground fullness
const WF = new Float32Array(S * S * S);   // water fullness
const MT = new Uint8Array(S * S * S);     // material
const RR = new Float32Array(S * S * S);   // distance from the centre
const TV = new Int32Array(Q * Q * Q);     // vertex index per cube
const WV = new Int32Array(Q * Q * Q);
const val = new Float32Array(8);

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const sIdx = (x, y, z) => x + S * (y + S * z);
const qIdx = (x, y, z) => x + Q * (y + Q * z);

export function meshChunk(world, cx, cy, cz) {
  const N = world.N, vox = world.vox, dens = world.dens, c = world.c;
  const seaS = world.seaR + 0.5;
  const x0 = cx * CHUNK - 1, y0 = cy * CHUNK - 1, z0 = cz * CHUNK - 1;

  // 1. copy the samples we need
  let anyT = false, anyW = false;
  for (let lz = 0; lz < S; lz++) for (let ly = 0; ly < S; ly++) for (let lx = 0; lx < S; lx++) {
    const X = x0 + lx, Y = y0 + ly, Z = z0 + lz, l = sIdx(lx, ly, lz);
    const r = Math.hypot(X + 0.5 - c, Y + 0.5 - c, Z + 0.5 - c);
    RR[l] = r;
    if (X < 0 || Y < 0 || Z < 0 || X >= N || Y >= N || Z >= N) { TF[l] = 0; WF[l] = 0; MT[l] = AIR; continue; }
    const i = X + N * (Y + N * Z), m = vox[i];
    MT[l] = m;
    TF[l] = dens[i];
    if (dens[i] >= 128) anyT = true;
    const ocean = Math.max(0, Math.min(255, 127.5 + (seaS - r) * 127));
    if (m === WATER) { WF[l] = r < seaS ? Math.max(128, ocean) : 255; anyW = true; }
    else if (m !== AIR) WF[l] = 255;
    else WF[l] = Math.min(127, ocean);
  }
  opq.v = opq.i = 0; wat.v = wat.i = 0;
  if (!anyT && !anyW) return { opaque: null, water: null };
  TV.fill(-1); WV.fill(-1);

  // 2. a vertex inside a cube of 8 samples (or -1)
  function vertex(F, V, buf, qx, qy, qz, isWater) {
    const qi = qIdx(qx, qy, qz);
    if (V[qi] >= 0) return V[qi];
    if (V[qi] === -2) return -1; // already known: no surface in this cube
    let mask = 0;
    for (let k = 0; k < 8; k++) {
      const v = F[sIdx(qx + (k & 1), qy + ((k >> 1) & 1), qz + ((k >> 2) & 1))];
      val[k] = v;
      if (v >= 127.5) mask |= 1 << k;
    }
    if (mask === 0 || mask === 255) { V[qi] = -2; return -1; }
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const ia = val[a] >= 127.5, ib = val[b] >= 127.5;
      if (ia === ib) continue;
      const t = (127.5 - val[a]) / (val[b] - val[a]);
      px += (a & 1) + ((b & 1) - (a & 1)) * t;
      py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      pz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n++;
    }
    const wx = x0 + qx + 0.5 + px / n - c, wy = y0 + qy + 0.5 + py / n - c, wz = z0 + qz + 0.5 + pz / n - c;
    // normal: the fullness grows into the ground, so the surface faces the other way
    let gx = val[1] + val[3] + val[5] + val[7] - val[0] - val[2] - val[4] - val[6];
    let gy = val[2] + val[3] + val[6] + val[7] - val[0] - val[1] - val[4] - val[5];
    let gz = val[4] + val[5] + val[6] + val[7] - val[0] - val[1] - val[2] - val[3];
    let gl = Math.hypot(gx, gy, gz);
    const r = Math.hypot(wx, wy, wz);
    if (gl < 1e-5) { gx = -wx; gy = -wy; gz = -wz; gl = r; }
    const nx = -gx / gl, ny = -gy / gl, nz = -gz / gl;
    const vi = buf.v++;
    buf.pos[vi * 3] = wx; buf.pos[vi * 3 + 1] = wy; buf.pos[vi * 3 + 2] = wz;
    buf.nrm[vi * 3] = nx; buf.nrm[vi * 3 + 1] = ny; buf.nrm[vi * 3 + 2] = nz;
    const moist = world.moist.sample(wx / r, wy / r, wz / r);
    if (isWater) {
      const col = LIN[WATER];
      buf.col[vi * 3] = col.r; buf.col[vi * 3 + 1] = col.g; buf.col[vi * 3 + 2] = col.b;
      buf.bio[vi * 4] = 0; buf.bio[vi * 4 + 1] = moist; buf.bio[vi * 4 + 2] = 1; buf.bio[vi * 4 + 3] = 0;
      buf.mat[vi * 4] = buf.mat[vi * 4 + 1] = buf.mat[vi * 4 + 2] = buf.mat[vi * 4 + 3] = 0;
    } else {
      // surface material: the outermost solid corner
      let mat = 1, best = -1, fill = 0;
      let wSoil = 0, wSand = 0, wGrav = 0, wStone = 0;
      for (let k = 0; k < 8; k++) {
        fill += Math.min(255, val[k]);
        if (val[k] < 127.5) continue;
        const l = sIdx(qx + (k & 1), qy + ((k >> 1) & 1), qz + ((k >> 2) & 1));
        const m = MT[l];
        if (m === AIR || m === WATER) continue;
        const wk = val[k] - 120; // fuller corners count more
        if (m === DIRT) wSoil += wk; else if (m === SAND) wSand += wk; else if (m === GRAVEL) wGrav += wk; else wStone += wk;
        if (RR[l] > best) { best = RR[l]; mat = m; }
      }
      // crevices darker, ridges lighter (cheap ambient occlusion)
      const h = (Math.imul(qx + x0, 73856093) ^ Math.imul(qy + y0, 19349663) ^ Math.imul(qz + z0, 83492791)) >>> 0;
      const shade = (1.22 - 0.75 * (fill / (8 * 255))) * (0.96 + (h % 100) / 1250);
      const up = (nx * wx + ny * wy + nz * wz) / r; // 1 = facing the sky
      const col = LIN[mat];
      buf.col[vi * 3] = col.r * shade; buf.col[vi * 3 + 1] = col.g * shade; buf.col[vi * 3 + 2] = col.b * shade;
      buf.bio[vi * 4] = mat === DIRT ? smooth(0.3, 0.6, up) : 0;
      buf.bio[vi * 4 + 1] = moist;
      buf.bio[vi * 4 + 2] = shade;
      buf.bio[vi * 4 + 3] = smooth(0.4, 0.75, up);
      const ws = wSoil + wSand + wGrav + wStone || 1;
      buf.mat[vi * 4] = wSoil / ws; buf.mat[vi * 4 + 1] = wSand / ws; buf.mat[vi * 4 + 2] = wGrav / ws; buf.mat[vi * 4 + 3] = wStone / ws;
    }
    V[qi] = vi;
    return vi;
  }

  // 3. join the vertices across every sample edge the surface crosses
  function quad(buf, a, b, cc, d, flip) {
    if (a < 0 || b < 0 || cc < 0 || d < 0) return;
    const I = buf.idx;
    let k = buf.i;
    if (!flip) { I[k++] = a; I[k++] = b; I[k++] = cc; I[k++] = a; I[k++] = cc; I[k++] = d; }
    else { I[k++] = a; I[k++] = cc; I[k++] = b; I[k++] = a; I[k++] = d; I[k++] = cc; }
    buf.i = k;
  }
  const off = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let lz = 1; lz <= CHUNK; lz++) for (let ly = 1; ly <= CHUNK; ly++) for (let lx = 1; lx <= CHUNK; lx++) {
    const p = sIdx(lx, ly, lz);
    const P = [lx, ly, lz];
    for (let a = 0; a < 3; a++) {
      const o = off[a];
      const q = sIdx(lx + o[0], ly + o[1], lz + o[2]);
      const u = (a + 1) % 3, v = (a + 2) % 3;
      const c0 = [...P], c1 = [...P], c2 = [...P], c3 = [...P];
      c1[u]--; c2[u]--; c2[v]--; c3[v]--;
      // ground
      const s0 = TF[p] >= 127.5, s1 = TF[q] >= 127.5;
      if (s0 !== s1) {
        quad(opq,
          vertex(TF, TV, opq, c0[0], c0[1], c0[2], false), vertex(TF, TV, opq, c1[0], c1[1], c1[2], false),
          vertex(TF, TV, opq, c2[0], c2[1], c2[2], false), vertex(TF, TV, opq, c3[0], c3[1], c3[2], false), !s0);
      }
      // water meets air
      if (anyW) {
        const m0 = MT[p], m1 = MT[q];
        if ((m0 === WATER && m1 === AIR) || (m0 === AIR && m1 === WATER)) {
          quad(wat,
            vertex(WF, WV, wat, c0[0], c0[1], c0[2], true), vertex(WF, WV, wat, c1[0], c1[1], c1[2], true),
            vertex(WF, WV, wat, c2[0], c2[1], c2[2], true), vertex(WF, WV, wat, c3[0], c3[1], c3[2], true), m0 !== WATER);
        }
      }
    }
  }
  return { opaque: opq.geometry(), water: wat.geometry() };
}
