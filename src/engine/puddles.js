// Rain puddles that gather in the real hollows of the ground near the player,
// dug pits included (the maths is in puddlemath.js).
//
// A 48 x 48 grid of ground heights, 1 m apart, is sampled round the player from
// terrain.groundHeight (the walking-detail height, digging included), a few
// hundred heights a frame inside a fixed time budget, whenever the player has
// walked 10 m from its centre and rain is about. Its hollows are found and
// filled to their spill levels, and each holds a volume of water fed by the
// rain and the runoff of its catchment and drained by infiltration (by the
// ground's mineral) and evaporation. The water depth goes to the ground shader
// as a small texture (groundoverlay.js); outside the grid the shader keeps its
// old noise puddles.

import { R } from './planet.js';
import { weatherState } from './weatherhook.js';
import { groundOverlay, PUD_N, PUD_CELL } from './groundoverlay.js';
import { findHollows, stepHollow, infiltrationRate, evaporationRate } from './puddlemath.js';

const N = PUD_N, CELLM = PUD_CELL, HALF = (N * CELLM) / 2;
const RECENTRE = 10;          // m walked before the grid moves
const BUDGET_MS = 0.35;       // height sampling per frame (terrain.groundHeight ~5 us each: ~70 a frame)

export class Puddles {
  constructor(terrain) {
    this.terrain = terrain;
    this.H = new Float64Array(N * N);
    this.c = null;            // centre (x, y, z: m from the moon's centre) of the live grid
    this.e = [1, 0, 0]; this.n = [0, 0, 1]; this.u = [0, 1, 0];
    this.build = null;        // a grid being sampled: { c, e, n, u, H, k }
    this.hollows = null; this.ks = 6.8;
    this.lastTex = 0; this.stats = { hollows: 0, wet: 0, ms: 0 };
    if (typeof window !== 'undefined') window.__puddles = this;
  }

  // ctx: { pos, U, N, E, dt } from main.js (the player's place and local frame)
  update(ctx) {
    const t0 = performance.now();
    const ws = weatherState();
    const surf = ws && ws.surface, here = ws && ws.here;
    const rainy = surf && (surf.puddle > 0.01 || surf.rain > 0.01 || (this.hollows && this.stats.wet > 0));
    const o = groundOverlay;
    if (!this.terrain.ready || !rainy) {
      if (!rainy) { o.uPudC.value.w = 0; this.hollows = null; this.c = null; }
      return;
    }
    const { pos, U } = ctx;
    const r = Math.hypot(pos.x, pos.y, pos.z);
    // walking or low flying only
    if (r - R - this.terrain.groundHeight(U.x, U.y, U.z) > 60) { o.uPudC.value.w = 0; return; }
    // start sampling a new grid when we have walked off the centre of the old one
    const far = !this.c || Math.hypot(pos.x - this.c[0] * (R + this.cH), pos.y - this.c[1] * (R + this.cH), pos.z - this.c[2] * (R + this.cH)) > RECENTRE;
    if (far && !this.build) {
      this.build = { c: [U.x, U.y, U.z], e: [ctx.E.x, ctx.E.y, ctx.E.z], n: [ctx.N.x, ctx.N.y, ctx.N.z], H: new Float64Array(N * N), k: 0 };
    }
    if (this.build) this.sampleSome(t0);
    if (this.hollows) this.stepWater(Math.min(0.25, ctx.dt), here, surf, ws.fx ? ws.fx.light : 0.5);
    // the texture's centre, relative to the camera
    if (this.c) {
      const cr = R + this.cH;
      o.uPudC.value.set(this.c[0] * cr - pos.x, this.c[1] * cr - pos.y, this.c[2] * cr - pos.z, N * CELLM);
      o.uPudE.value.set(this.e[0], this.e[1], this.e[2]);
      o.uPudN.value.set(this.n[0], this.n[1], this.n[2]);
    }
    this.stats.ms = performance.now() - t0;
  }

  // Sample heights until the frame's budget is spent; when the grid is complete, find its hollows.
  sampleSome(t0) {
    const b = this.build, T = this.terrain;
    const sampling = b.k < N * N;
    while (b.k < N * N && performance.now() - t0 < BUDGET_MS) {
      const k = b.k++, i = k % N, j = (k - i) / N;
      const x = (i + 0.5) * CELLM - HALF, y = (j + 0.5) * CELLM - HALF;
      const dx = b.c[0] * R + b.e[0] * x + b.n[0] * y, dy = b.c[1] * R + b.e[1] * x + b.n[1] * y, dz = b.c[2] * R + b.e[2] * x + b.n[2] * y;
      const l = Math.hypot(dx, dy, dz);
      b.H[k] = T.groundHeight(dx / l, dy / l, dz / l);
    }
    if (sampling) return;                 // finding the hollows waits for a frame of its own (~0.3 ms)
    // complete: swap it in
    this.build = null;
    this.H = b.H; this.c = b.c; this.e = b.e; this.n = b.n;
    this.cH = b.H[(N >> 1) * N + (N >> 1)];
    const found = findHollows(this.H, N, N, CELLM * CELLM);
    this.hollows = found.hollows;
    // the ground's mineral, from a few points of the grid: the most common decides the infiltration
    const shape = T.shape, votes = {};
    if (shape && shape.mineralAt) {
      for (const [i, j] of [[N >> 1, N >> 1], [8, 8], [N - 8, 8], [8, N - 8], [N - 8, N - 8]]) {
        const x = (i + 0.5) * CELLM - HALF, y = (j + 0.5) * CELLM - HALF, h = this.H[i + j * N] - 0.3;
        const dx = this.c[0] * R + this.e[0] * x + this.n[0] * y, dy = this.c[1] * R + this.e[1] * x + this.n[1] * y, dz = this.c[2] * R + this.e[2] * x + this.n[2] * y;
        const l = Math.hypot(dx, dy, dz), s = (R + h) / l;
        const mn = shape.mineralAt(dx * s, dy * s, dz * s);
        votes[mn] = (votes[mn] || 0) + 1;
      }
    }
    const best = Object.entries(votes).sort((a, b2) => b2[1] - a[1])[0];
    this.ks = infiltrationRate(best ? +best[0] : 1);
    // start each hollow as full as the rain so far would have made it (weatherhook's puddle state)
    const surf = weatherState().surface || { puddle: 0 };
    const k0 = Math.min(1, 10 / Math.max(0.1, this.ks)) * Math.max(0, surf.puddle);
    for (const h of this.hollows) { h.vol = h.cap * k0 * 0.8; stepHollow(h, this.H, 0, 0, 0, 0, CELLM * CELLM); }
    this.writeTexture(true);
  }

  stepWater(dt, here, surf, light) {
    const rain = here ? Math.max(0, here.rate * (1 - (here.snow || 0))) : 0;
    const ov = surf && surf.override;
    const rainNow = ov && ov.rate !== undefined ? ov.rate * (1 - (ov.snowF || 0)) : rain;
    const evap = evaporationRate(here ? here.T : 15, light ?? 0.5, here ? here.speed : 2);
    let wet = 0;
    for (const h of this.hollows) { stepHollow(h, this.H, dt, rainNow, this.ks, evap, CELLM * CELLM); if (h.vol > 0) wet++; }
    this.stats.hollows = this.hollows.length; this.stats.wet = wet;
    const now = performance.now();
    if (now - this.lastTex > 400) this.writeTexture();
  }

  writeTexture(force) {
    this.lastTex = performance.now();
    const tex = groundOverlay.tPud.value, d = tex.image.data;
    d.fill(0);
    for (const h of this.hollows || []) {
      if (h.vol <= 0) continue;
      for (const c of h.cells) {
        const depth = h.level - this.H[c];
        if (depth <= 0) break;
        d[c] = Math.min(255, Math.round((depth / 0.25) * 255) + 1);
      }
    }
    tex.needsUpdate = true;
    void force;
  }
}
