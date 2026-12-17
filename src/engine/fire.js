// Wildfire on the full-size moon: lighting it, its spread through the plants
// near the player, the flames, smoke and glow, and the burnt ground it leaves.
//
// - K lights the plant or ground the crosshair points at, within 6.5 m
//   (igniteAimed). ignite(pos) is the hook for later fire spells, torches and
//   thrown fire; strikeLightning(pos) for lightning. In a thunderstorm, cloud-to-
//   ground strikes land near the player now and then, and may start a fire in
//   dry fuel ("dry lightning"); in the rain they hardly ever do.
// - The ground is cut into 2 m cells (firemath.js cellKey). A cell's fuel comes
//   from the plants placed in it (placement.js, via the shown chunks' plant
//   data): grass, ferns, moss, heath, shrubs, logs, and trees, which also spread
//   their litter over the cells round them. Cells without plants (bare rock,
//   sand, snow, water) have no fuel, so fire never burns there; lying snow and
//   water stop it too.
// - A burning cell sets a time of arrival in each of its 8 neighbours from the
//   Rothermel rate of spread (firemath.js): the neighbour's fuel, the wind along
//   that way (the local weather, weatherhook.js), the slope between the two
//   cells and the fuel's moisture (temperature, humidity, rain and wetness).
//   Trees also pass fire crown to crown in a strong wind. Each cell flames for
//   its fuel's time (grass 10 s, trees 150 s), then is burnt for good. Rain
//   soaks the fuel and puts the fire out.
// - Burnt cells are kept per planet fingerprint in localStorage
//   ('planet-sim-burnt-<fp>', like fallingtrees.js's felled trees). Burnt grass
//   and small plants are gone; burnt trees stand as charred snags without leaves
//   (plants.js, its FIRE hook); the ground is darkened with char and ash
//   (groundoverlay.js, 256 m round the player). No regrowth yet.
// - Fire spreads only within 250 m of the player (the loaded, finely placed
//   ground); beyond it a front simply stops. Felled logs (fallingtrees.js) and
//   placed timber buildings (worldobjects.js) do not burn.
// - Flames and smoke are cheap particles within 160 m; up to two flickering
//   orange lights (the flicker of worldobjects.js) at the fire nearest you,
//   added to the scene the first time a fire is lit.

import * as THREE from 'three';
import { R } from './planet.js';
import { TYPES } from './placement.js';
import { NEAR_LEVEL } from './lod.js';
import { weatherState } from './weatherhook.js';
import { qsat } from './weather.js';
import { groundOverlay, BURN_N, BURN_CELL } from './groundoverlay.js';
import {
  CELL, cellKey, cellDir, offsetKey, neighbourKeys, encodeKeys, decodeKeys, FUEL, FUELS, TREE_BURN, LOG_BURN,
  fuelOfType, combineFuel, fuelMoisture, canBurn, midflame, spreadRate, crownRate, extinguishSeconds,
} from './firemath.js';

const RANGE = 250;            // m from the player where fire can spread
const VIS = 160;              // m: flames and smoke drawn
const MAX_BURNING = 6000;
const N_FLAME = 1400, N_SMOKE = 700;
const BUCKET = 64;            // m: coarse cells for the plants' burnt test
const SIM_MS = 0.45;          // per-frame budget for spreading and indexing
const FUEL_OF = TYPES.map((T) => fuelOfType(T));

// ---------------------------------------------------------------- a small heap of (time, cell)
class TimeHeap {
  constructor() { this.t = []; this.c = []; }
  get size() { return this.t.length; }
  peek() { return this.t[0]; }
  push(t, c) {
    const T = this.t, C = this.c; let k = T.length; T.push(t); C.push(c);
    while (k > 0) { const p = (k - 1) >> 1; if (T[p] <= t) break; T[k] = T[p]; C[k] = C[p]; k = p; }
    T[k] = t; C[k] = c;
  }
  pop() {
    const T = this.t, C = this.c, top = C[0], topT = T[0], lt = T.pop(), lc = C.pop(), n = T.length;
    if (n) {
      let k = 0;
      for (;;) { let ch = 2 * k + 1; if (ch >= n) break; if (ch + 1 < n && T[ch + 1] < T[ch]) ch++; if (T[ch] >= lt) break; T[k] = T[ch]; C[k] = C[ch]; k = ch; }
      T[k] = lt; C[k] = lc;
    }
    this.lastT = topT;
    return top;
  }
  clear() { this.t.length = 0; this.c.length = 0; }
}

// ---------------------------------------------------------------- particle materials
const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aCol;
attribute float aSize;
uniform float uScale;
varying vec4 vCol;
varying float vSeed;
void main() {
  vCol = aCol;
  vSeed = fract(aSize * 7.31);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.3, -mv.z), 1.0, 640.0);
  #include <logdepthbuf_vertex>
}`;
const FLAME_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vCol;
varying float vSeed;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  c.y *= 0.8;                                        // a little taller than wide
  float a = pow(max(0.0, 1.0 - length(c) * 2.0), 1.6);
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vCol.rgb * (0.7 + 0.6 * a), vCol.a * a);
}`;
const SMOKE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vCol;
varying float vSeed;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float ang = atan(c.y, c.x);
  float lump = 0.82 + 0.18 * sin(ang * 3.0 + vSeed * 40.0) * sin(ang * 5.0 - vSeed * 23.0);
  float a = smoothstep(1.0, 0.25, r / lump);
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
}`;

class Particles {
  constructor(n, frag, blending) {
    this.n = n; this.count = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n);
    this.s0 = new Float32Array(n); this.s1 = new Float32Array(n); this.k = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize);
    g.setDrawRange(0, 0);
    this.u = { uScale: { value: 500 } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, blending }));
    this.mesh.frustumCulled = false;
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, k) {
    if (this.count >= this.n) return;
    const i = this.count++, o = i * 3;
    this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z;
    this.v[o] = vx; this.v[o + 1] = vy; this.v[o + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.k[i] = k;
  }
  kill(i) {
    const j = --this.count;
    if (i === j) return;
    for (let a = 0; a < 3; a++) { this.p[i * 3 + a] = this.p[j * 3 + a]; this.v[i * 3 + a] = this.v[j * 3 + a]; }
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j]; this.k[i] = this.k[j];
  }
  shift(dx, dy, dz) { for (let i = 0; i < this.count; i++) { this.p[i * 3] += dx; this.p[i * 3 + 1] += dy; this.p[i * 3 + 2] += dz; } }
}

// ---------------------------------------------------------------- the fire system
let SYSTEM = null;
export function ignite(pos) { return SYSTEM ? SYSTEM.ignite(pos) : { ok: false, msg: 'fire not ready' }; }
export function strikeLightning(pos) { return SYSTEM ? SYSTEM.lightning(pos) : false; }

// GLOAM hook (gloamfx.js sets FireSystem.gloamViolet 0..1 where Gloam pools)
const GLOAM_FIRE = new THREE.Color(0x9a5cff), clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const _ray = new THREE.Raycaster(), _o = new THREE.Vector3(), _dirV = new THREE.Vector3(), _dir3 = [0, 0, 0];
const _t1 = [0, 0, 0], _t2 = [0, 0, 0];
// two directions along the ground at a place (unit up ux, uy, uz)
function tangents(ux, uy, uz, a, b) {
  if (Math.abs(uy) < 0.9) { const l = Math.hypot(uz, ux); a[0] = uz / l; a[1] = 0; a[2] = -ux / l; }
  else { const l = Math.hypot(uz, uy); a[0] = 0; a[1] = -uz / l; a[2] = uy / l; }
  b[0] = uy * a[2] - uz * a[1]; b[1] = uz * a[0] - ux * a[2]; b[2] = ux * a[1] - uy * a[0];
}

export class FireSystem {
  constructor(scene, terrain, fallingTrees) {
    this.scene = scene; this.terrain = terrain; this.fallingTrees = fallingTrees;
    this.cells = new Map();          // key -> cell { k, x, y, z, fuel, tree, treeH, shaded, log, state 0 unburnt 2 burning 3 burnt, tPend, t0, tEnd }
    this.burnt = new Set();          // keys of burnt cells (saved)
    this.buckets = new Map();        // coarse key -> { keys: [] } of burnt cells, for the plants' test
    this.burnV = 0;                  // bumps whenever the burnt set changes
    this.burning = [];
    this.pend = new TimeHeap(); this.ends = new TimeHeap();
    this.indexed = new Set(); this.idxCursor = 0;
    this.box = null;                 // [minx, miny, minz, maxx, maxy, maxz] round the fire
    this.clock = 0;                  // fire time (s)
    this.fp = null; this.saveDirty = false; this.lastSave = 0;
    this.wx = { T: 18, RH: 0.45, wE: 4, wN: 0, speed: 4, rain: 0, wet: 0, snow: 0, thunder: 0, ok: false };
    this.wvec = [0, 0, 0]; this.Mop = 0.08; this.Msh = 0.1; this.lastWx = -1e9;
    this.lastPlantsKick = 0; this.plantsDirty = false;
    // visuals
    this.group = new THREE.Group(); this.group.renderOrder = 25;
    this.flames = new Particles(N_FLAME, FLAME_FRAG, THREE.AdditiveBlending);
    this.smoke = new Particles(N_SMOKE, SMOKE_FRAG, THREE.NormalBlending);
    this.flames.mesh.renderOrder = 26; this.smoke.mesh.renderOrder = 25;
    this.group.add(this.smoke.mesh, this.flames.mesh);
    scene.add(this.group);
    this.anchor = new THREE.Vector3(1e12, 0, 0);
    this.lights = null; this.lightT = 0;
    // burnt-ground overlay
    this.ov = { c: null, e: [1, 0, 0], n: [0, 0, 1], dirty: false, last: 0 };
    // the plants' hook (plants.js reads it while it rebuilds)
    this.hook = {
      nodeHit: (node) => this.nodeHit(node),
      isBurnt: (x, y, z) => this.burnt.has(cellKey(x, y, z, R)),
    };
    this.toastEl = null; this.toastUntil = 0;
    this.stats = { ms: 0, burning: 0, pending: 0, cells: 0, burnt: 0 };
    SYSTEM = this;
    if (typeof window !== 'undefined') {
      window.__fire = this;
      window.__ignite = (p) => this.ignite(p);
      addEventListener('pagehide', () => this.save(true));
    }
  }

  // ---------------------------------------------------------------- per frame
  // ctx: { pos, U, N, E, dt, timeScale } from main.js
  update(ctx) {
    const t0 = performance.now();
    const T = this.terrain;
    if (!T.ready) return;
    if (T.fp && T.fp !== this.fp) this.loadForPlanet(T.fp);
    if (T.plants && T.plants.burntHook !== this.hook) T.plants.burntHook = this.hook;
    const dt = Math.min(0.1, ctx.dt), ts = ctx.timeScale === undefined ? 1 : ctx.timeScale;
    const active = this.burning.length || this.pend.size;
    if (t0 - this.lastWx > 500) this.sampleWeather(ctx, active);
    if (active) {
      this.clock += dt * Math.min(Math.max(ts, 0), 30);
      this.indexNear(t0);
      this.spread(t0);
      if (!this.burning.length && !this.pend.size) this.quiet();
    }
    // the plants rebuild to show new burnt trees, at most once a second
    if (this.plantsDirty && t0 - this.lastPlantsKick > 1000 && T.plants) { T.plants.sig = -1; this.plantsDirty = false; this.lastPlantsKick = t0; }
    this.visuals(ctx, dt);
    this.overlay(ctx, t0);
    if (this.saveDirty && t0 - this.lastSave > 10000) this.save();
    if (this.toastEl && this.toastUntil && t0 > this.toastUntil) { this.toastEl.style.opacity = '0'; this.toastUntil = 0; }
    this.stats.ms = performance.now() - t0;
    this.stats.burning = this.burning.length; this.stats.pending = this.pend.size; this.stats.cells = this.cells.size; this.stats.burnt = this.burnt.size;
  }

  // The weather where the player is: wind, temperature, humidity, rain, wetness,
  // snow and thunder (weatherhook.js), and the fuel moisture from them.
  sampleWeather(ctx, active) {
    this.lastWx = performance.now();
    const ws = weatherState(), here = ws && ws.here, surf = ws && ws.surface, m = ws && ws.model, w = this.wx;
    if (here && typeof here.T === 'number') {
      w.T = here.T; w.wE = here.u; w.wN = here.v; w.speed = here.speed;
      const ov = surf && surf.override;
      const rate = ov && ov.rate !== undefined ? ov.rate : here.rate || 0, snowF = ov && ov.snowF !== undefined ? ov.snowF : here.snow || 0;
      w.rain = rate * (1 - snowF);
      w.thunder = here.thunderHere || 0;
      let rh = 0.5;
      if (m && m.q0 && m.sample) { const q = m.sample(m.q0, here.lat ?? 0, here.lon ?? 0); rh = q / qsat(here.T); }
      w.RH = Number.isFinite(rh) ? Math.max(0.05, Math.min(1, rh)) : 0.5;
      w.ok = true;
    }
    w.wet = surf ? surf.wet : 0;
    w.snow = surf ? surf.snow : 0;
    const { E, N } = ctx;
    this.wvec[0] = E.x * w.wE + N.x * w.wN; this.wvec[1] = E.y * w.wE + N.y * w.wN; this.wvec[2] = E.z * w.wE + N.z * w.wN;
    this.Mop = fuelMoisture(w.T, w.RH, w.wet, w.rain, false);
    this.Msh = fuelMoisture(w.T, w.RH, w.wet, w.rain, true);
    if (active) {
      // rain soaks burning fuel: soaked cells go out
      if (w.rain > 0.2) {
        for (const c of this.burning) {
          if (canBurn(c.fuel, c.shaded ? this.Msh : this.Mop)) continue;
          const te = this.clock + extinguishSeconds(c.fuel, w.rain, c.tree);
          if (te < c.tEnd) { c.tEnd = te; c.rainOut = true; this.ends.push(te, c); }
        }
      }
    }
    // lightning: cloud-to-ground flashes land within reach now and then
    if (w.thunder > 0.05 && ctx.pos) {
      // ~0.1 flashes per km2 per minute under an active thunderstorm (storm cells:
      // a few CG flashes a minute over 50-300 km2; the cores far more)
      const area = Math.PI * (RANGE / 1000) ** 2, perS = (w.thunder * 0.1 * area) / 60;
      if (Math.random() < perS * 0.5) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * RANGE;
        const p = new THREE.Vector3().copy(ctx.pos).addScaledVector(E, Math.cos(a) * d).addScaledVector(N, Math.sin(a) * d);
        this.lightning(p);
      }
    }
  }

  // ---------------------------------------------------------------- fuel cells from the plants
  cell(k, x, y, z) {
    let c = this.cells.get(k);
    if (!c) {
      c = { k, x, y, z, fuel: 0, tree: 0, treeH: 0, shaded: 0, log: 0, state: this.burnt.has(k) ? 3 : 0, tPend: Infinity, t0: 0, tEnd: 0, natural: 1, rainOut: false, bi: -1, nb: null, cn: null, src: null };
      this.cells.set(k, c);
    }
    return c;
  }

  plantNodes() { const T = this.terrain; return T.plantShown || (T.plants && T.plants.shown) || T.shown || []; }

  // Read a chunk's plants into fuel cells; with a deadline (performance.now() ms)
  // it stops there and carries on from the same plant next time (returns false).
  indexNode(node, deadline = Infinity) {
    const pl = node.plants;
    if (!pl || !pl.n || this.indexed.has(pl.id)) return true;
    const job = this.job && this.job.id === pl.id ? this.job : (this.job = { id: pl.id, i: 0 });
    const M = pl.mat, ty = pl.type;
    for (let i = job.i; i < pl.n; i++) {
      if ((i & 63) === 0 && i > job.i && performance.now() > deadline) { job.i = i; return false; }
      const t = ty[i];
      let f = FUEL_OF[t];
      if (!f) continue;
      const T = TYPES[t], o = i * 16;
      const x = node.ox + M[o + 12], y = node.oy + M[o + 13], z = node.oz + M[o + 14];
      const k = cellKey(x, y, z, R), c = this.cell(k, x, y, z);
      const sy = Math.hypot(M[o + 4], M[o + 5], M[o + 6]);
      if (T.tree && f !== FUEL.BRUSH) {
        const H = (T.H || 8) * sy;
        if (H < 2.2) { c.fuel = combineFuel(c.fuel, FUEL.BRUSH); continue; }
        c.tree = 1; c.treeH = Math.max(c.treeH, H); c.shaded = 1;
        c.fuel = combineFuel(c.fuel, f);
        // its litter and shade on the cells round it
        const r = Math.hypot(x, y, z);
        for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) {
          if (!da && !db) continue;
          const kk = offsetKey(k, da, db, R);
          let cc = this.cells.get(kk);
          if (!cc) { cellDir(kk, R, _dir3); cc = this.cell(kk, _dir3[0] * r, _dir3[1] * r, _dir3[2] * r); }
          cc.fuel = combineFuel(cc.fuel, f); cc.shaded = 1;
        }
      } else {
        if (T.name === 'Grass' && sy > 1.6) f = FUEL.TALL_GRASS;
        c.fuel = combineFuel(c.fuel, f);
        if (T.name === 'Log') c.log = 1;
      }
    }
    this.indexed.add(pl.id); this.job = null;
    // a front that reached this chunk before it was indexed carries on into it
    const s = node.size;
    for (const b of this.burning) {
      if (b.x < node.ox - 4 || b.x > node.ox + s + 4 || b.y < node.oy - 4 || b.y > node.oy + s + 4 || b.z < node.oz - 4 || b.z > node.oz + s + 4) continue;
      this.scheduleFrom(b);
    }
    return true;
  }

  // Index the plant chunks that overlap the fire (and a margin ahead of it).
  indexNear(t0) {
    const b = this.box;
    if (!b) return;
    const nodes = this.plantNodes(), m = 24, deadline = t0 + SIM_MS * 0.5;
    // finish a chunk begun in an earlier frame first
    if (this.job) {
      const jn = nodes.find((n) => n.plants && n.plants.id === this.job.id);
      if (!jn) this.job = null;
      else if (!this.indexNode(jn, deadline)) return;
    }
    for (let n = 0; n < nodes.length && performance.now() < deadline; n++) {
      const node = nodes[(this.idxCursor + n) % nodes.length];
      if (!node.plants || this.indexed.has(node.plants.id)) continue;
      const s = node.size;
      if (node.ox > b[3] + m || node.ox + s < b[0] - m || node.oy > b[4] + m || node.oy + s < b[1] - m || node.oz > b[5] + m || node.oz + s < b[2] - m) continue;
      if (!this.indexNode(node, deadline)) return;
    }
    this.idxCursor = (this.idxCursor + 7) % Math.max(1, nodes.length);
  }

  // Index every plant chunk within reach of a point, right now.
  indexAround(p, reach = 12) {
    for (const node of this.plantNodes()) {
      if (!node.plants) continue;
      const s = node.size;
      if (p.x < node.ox - reach || p.x > node.ox + s + reach || p.y < node.oy - reach || p.y > node.oy + s + reach || p.z < node.oz - reach || p.z > node.oz + s + reach) continue;
      this.indexNode(node);
    }
  }

  grow(c) {
    const b = this.box;
    if (!b) { this.box = [c.x, c.y, c.z, c.x, c.y, c.z]; return; }
    if (c.x < b[0]) b[0] = c.x; if (c.y < b[1]) b[1] = c.y; if (c.z < b[2]) b[2] = c.z;
    if (c.x > b[3]) b[3] = c.x; if (c.y > b[4]) b[4] = c.y; if (c.z > b[5]) b[5] = c.z;
  }

  // ---------------------------------------------------------------- spreading
  moistureOf(c) { return c.shaded ? this.Msh : this.Mop; }
  burnSeconds(c) { return (c.log ? LOG_BURN : c.tree ? TREE_BURN : FUELS[c.fuel].burn) * (0.8 + 0.4 * Math.random()); }

  igniteCell(c) {
    if (c.state !== 0 || !c.fuel || this.burning.length >= MAX_BURNING) return false;
    c.state = 2; c.t0 = this.clock; c.tEnd = this.clock + this.burnSeconds(c); c.natural = c.tEnd - c.t0; c.rainOut = false;
    c.bi = this.burning.length; this.burning.push(c);
    this.ends.push(c.tEnd, c);
    this.grow(c);
    this.markOverlay(c, 150);
    this.scheduleFrom(c);
    if (!this.lights) this.addLights();
    return true;
  }

  scheduleFrom(c) {
    const nb = c.nb || (c.nb = neighbourKeys(c.k, R));
    for (let i = 0; i < 8; i++) { const n = this.cells.get(nb[i]); if (n && n.state === 0 && n.fuel) this.link(c, n, false); }
    if (c.tree) {
      if (!c.cn) {
        c.cn = [];
        for (let da = -3; da <= 3; da++) for (let db = -3; db <= 3; db++) {
          if (Math.abs(da) <= 1 && Math.abs(db) <= 1) continue;
          const n = this.cells.get(offsetKey(c.k, da, db, R));
          if (n && n.tree) c.cn.push(n);
        }
      }
      for (const n of c.cn) if (n.state === 0) this.link(c, n, true);
    }
  }

  link(c, n, crown) {
    const p = this.playerPos;
    if (p && Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z) > RANGE) return;     // only on the loaded ground near you
    const dx = n.x - c.x, dy = n.y - c.y, dz = n.z - c.z;
    let dist = Math.hypot(dx, dy, dz);
    if (dist < 0.2) dist = CELL;
    const rl = Math.hypot(c.x, c.y, c.z) || 1, ux = c.x / rl, uy = c.y / rl, uz = c.z / rl;
    const dh = dx * ux + dy * uy + dz * uz;
    const hz = Math.sqrt(Math.max(1e-4, dist * dist - dh * dh));
    const tanUp = dh / hz;
    const hx = (dx - ux * dh) / hz, hy = (dy - uy * dh) / hz, hzz = (dz - uz * dh) / hz;
    const w = this.wvec, wAlong = w[0] * hx + w[1] * hy + w[2] * hzz;     // 10 m wind along the way (m/s)
    const M = this.moistureOf(n);
    const ros = crown ? crownRate(wAlong, tanUp, M) : spreadRate(n.fuel, midflame(wAlong, !!n.shaded), tanUp, M);
    if (ros <= 1e-6) return;
    const t = this.clock + dist / ros;
    if (t < n.tPend) { n.tPend = t; n.src = c; this.pend.push(t, n); this.grow(n); }
  }

  spread(t0) {
    const P = this.pend, E = this.ends;
    // cells whose fire arrives now catch, if their fuel is dry enough
    while (P.size && P.peek() <= this.clock && performance.now() - t0 < SIM_MS) {
      const n = P.pop(), t = P.lastT;
      if (n.state !== 0 || n.tPend !== t) continue;
      // no arrival from a fire the rain put out, nor into fuel too damp to burn
      if ((n.src && n.src.rainOut && n.src.state !== 2) || !canBurn(n.fuel, this.moistureOf(n))) { n.tPend = Infinity; continue; }
      this.igniteCell(n);
    }
    // cells that have burnt out
    while (E.size && E.peek() <= this.clock) {
      const c = E.pop(), t = E.lastT;
      if (c.state !== 2 || c.tEnd !== t) continue;
      this.finish(c);
    }
  }

  finish(c) {
    // swap-remove from the burning list
    const last = this.burning.pop();
    if (last !== c) { this.burning[c.bi] = last; last.bi = c.bi; }
    c.bi = -1;
    // put out early by rain before much of it burnt: only scorched
    if (c.rainOut && this.clock - c.t0 < 0.4 * c.natural) { c.state = 0; c.tPend = Infinity; this.markOverlay(c, 0); return; }
    c.state = 3;
    this.addBurnt(c.k);
    this.markOverlay(c, 255);
  }

  addBurnt(k) {
    if (this.burnt.has(k)) return;
    this.burnt.add(k);
    cellDir(k, R, _dir3);
    const bk = cellKey(_dir3[0] * R, _dir3[1] * R, _dir3[2] * R, R, BUCKET);
    let b = this.buckets.get(bk);
    if (!b) { b = { keys: [] }; this.buckets.set(bk, b); }
    b.keys.push(k);
    this.burnV++; this.plantsDirty = true; this.saveDirty = true;
  }

  // the fire is out: free the fuel map (the burnt set stays)
  quiet() {
    this.cells.clear(); this.indexed.clear(); this.box = null; this.job = null;
    this.pend.clear(); this.ends.clear();
  }

  // ---------------------------------------------------------------- the plants' burnt test (plants.js)
  // Could this plant chunk hold a burnt plant? Cached per chunk until the burnt set changes.
  nodeHit(node) {
    if (!this.burnt.size) return false;
    if (node._fireV === this.burnV) return node._fireHit;
    node._fireV = this.burnV;
    const s = node.size, cx = node.ox + s / 2, cy = node.oy + s / 2, cz = node.oz + s / 2;
    let hit = false;
    if (s <= 128) {
      // the coarse cells (45-64 m) within 90-190 m of the chunk's centre
      const k0 = cellKey(cx, cy, cz, R, BUCKET), q = s <= 64 ? 2 : 3;
      for (let da = -q; da <= q && !hit; da++) for (let db = -q; db <= q && !hit; db++) if (this.buckets.has(offsetKey(k0, da, db, R, BUCKET))) hit = true;
    } else {
      const l = Math.hypot(cx, cy, cz) || 1, reach = s * 0.9 + BUCKET;
      for (const bk of this.buckets.keys()) {
        cellDir(bk, R, _dir3, 0, 0, BUCKET);
        if (Math.hypot(_dir3[0] - cx / l, _dir3[1] - cy / l, _dir3[2] - cz / l) * R < reach) { hit = true; break; }
      }
    }
    node._fireHit = hit;
    return hit;
  }

  // ---------------------------------------------------------------- lighting fires
  // Light the plant or ground the crosshair points at (K).
  igniteAimed(pos, F) {
    if (!this.terrain.ready) return null;
    let p = null;
    const tr = this.fallingTrees && this.fallingTrees.findAimedTree(pos, F, 6.5);
    if (tr) p = tr.basePos.clone();
    else p = this.aimGround(pos, F, 6.5);
    if (!p) { this.toast('Nothing to light: aim at a plant or the ground within 6 m (K)'); return null; }
    const res = this.ignite(p);
    this.toast(res.msg);
    return res;
  }

  aimGround(pos, F, far) {
    _ray.set(_o.set(0, 0, 0), _dirV.copy(F));
    _ray.near = 0.3; _ray.far = far;
    const near = [];
    for (const n of this.terrain.shown) {
      if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
      const g = n.group.position, s = n.size;
      if (g.x > far || g.x + s < -far || g.y > far || g.y + s < -far || g.z > far || g.z + s < -far) continue;
      for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c);
    }
    const hits = near.length ? _ray.intersectObjects(near, false) : [];
    return hits.length ? new THREE.Vector3().copy(pos).add(hits[0].point) : null;
  }

  // Start a fire at a point (m from the moon's centre). Returns { ok, msg }.
  ignite(p) {
    const T = this.terrain;
    if (!T.ready) return { ok: false, msg: 'The world is still loading' };
    const l = Math.hypot(p.x, p.y, p.z) || 1, gw = [0, 0];
    T.groundWater(p.x / l, p.y / l, p.z / l, gw);
    if (gw[1] > gw[0] + 0.05 && l - R < gw[1] + 0.3) return { ok: false, msg: 'Water does not burn' };
    if (this.wx.snow > 0.15) return { ok: false, msg: 'The ground is under snow: nothing catches' };
    this.indexAround(p, 12);
    const k = cellKey(p.x, p.y, p.z, R);
    let c = this.cells.get(k);
    if (!c || !c.fuel) {
      // the nearest cell with fuel next to it
      let best = null, bd = Infinity;
      for (const nk of neighbourKeys(k, R)) {
        const n = this.cells.get(nk);
        if (!n || !n.fuel) continue;
        const d = Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z);
        if (d < bd) { bd = d; best = n; }
      }
      c = best;
    }
    if (!c) return { ok: false, msg: 'Nothing here will burn (bare ground, rock or sand)' };
    if (c.state === 3) return { ok: false, msg: 'Already burnt' };
    if (c.state === 2) return { ok: false, msg: 'Already burning' };
    const M = this.moistureOf(c), F = FUELS[c.fuel];
    if (!canBurn(c.fuel, M)) return { ok: false, msg: `Too damp to catch: ${F.name}, fuel moisture ${Math.round(M * 100)}% (dies out at ${Math.round(F.Mx * 100)}%)` };
    this.playerPos = this.playerPos || p.clone();
    this.igniteCell(c);
    const wind = Math.hypot(this.wvec[0], this.wvec[1], this.wvec[2]);
    const head = spreadRate(c.fuel, midflame(wind, !!c.shaded), 0, M) * 3.6;
    return { ok: true, msg: `Fire! ${c.tree ? 'tree, ' : ''}${F.name} · fuel moisture ${Math.round(M * 100)}% · wind ${wind.toFixed(0)} m/s · head runs about ${head < 0.1 ? Math.round(head * 1000) + ' m/h' : head.toFixed(1) + ' km/h'}` };
  }

  // A cloud-to-ground strike at a point: it hits the tallest tree near it, and
  // starts a fire only now and then (a few in a hundred strikes, more in dry fuel).
  lightning(p) {
    if (!this.terrain.ready) return false;
    this.indexAround(p, 16);
    let best = null, bh = -1;
    const k0 = cellKey(p.x, p.y, p.z, R);
    for (let da = -4; da <= 4; da++) for (let db = -4; db <= 4; db++) {
      const c = this.cells.get(offsetKey(k0, da, db, R));
      if (c && c.fuel && c.state === 0 && (c.treeH || 0.5) > bh) { bh = c.treeH || 0.5; best = c; }
    }
    if (!best) return false;
    const M = this.moistureOf(best), F = FUELS[best.fuel];
    const chance = 0.15 * Math.max(0, 1 - M / F.Mx);
    if (Math.random() >= chance) return false;
    const ok = this.igniteCell(best);
    if (ok && this.playerPos && Math.hypot(best.x - this.playerPos.x, best.y - this.playerPos.y, best.z - this.playerPos.z) < 600) this.toast('Lightning has started a fire nearby');
    return ok;
  }

  // ---------------------------------------------------------------- flames, smoke and glow
  addLights() {
    this.lights = [0, 1].map(() => { const l = new THREE.PointLight(0xff8a33, 0, 45, 1.6); l.userData.phase = Math.random() * 6.28; this.scene.add(l); return l; });
  }

  visuals(ctx, dt) {
    const cam = ctx.pos;
    this.playerPos = this.playerPos || cam.clone();
    this.playerPos.copy(cam);
    const F = this.flames, S = this.smoke;
    if (!this.burning.length && !F.count && !S.count) {
      if (this.lights) for (const l of this.lights) l.intensity = 0;
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    // floating origin for the particles
    if (this.anchor.distanceTo(cam) > 400) {
      const dx = this.anchor.x - cam.x, dy = this.anchor.y - cam.y, dz = this.anchor.z - cam.z;
      if (this.anchor.x < 1e11) { F.shift(dx, dy, dz); S.shift(dx, dy, dz); } else { F.count = 0; S.count = 0; }
      this.anchor.copy(cam);
    }
    const A = this.anchor;
    const w = this.wvec, light = (weatherState().fx || { light: 1 }).light;
    const B = this.burning, nb = B.length;
    // emitters: a random sample of the burning cells within sight
    if (nb) {
      const samples = Math.min(nb, 40), scale = nb / samples;
      for (let s = 0; s < samples; s++) {
        const c = B[(Math.random() * nb) | 0];
        const dx = c.x - cam.x, dy = c.y - cam.y, dz = c.z - cam.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > VIS * VIS) continue;
        const rl = Math.hypot(c.x, c.y, c.z), ux = c.x / rl, uy = c.y / rl, uz = c.z / rl;
        const age = (this.clock - c.t0) / Math.max(1, c.natural);
        const torch = c.tree && age < 0.35, fade = c.rainOut ? 0.4 : 1;
        const fuel = FUELS[c.fuel] || FUELS[1];
        const rate = (torch ? 34 : c.tree ? 5 : c.log ? 5 : c.fuel === FUEL.GRASS || c.fuel === FUEL.TALL_GRASS ? 16 : 9) * fade;
        let nF = rate * dt * scale;
        const wl = Math.min(4, midflame(Math.hypot(w[0], w[1], w[2]), !!c.shaded)) * 0.6;
        while (nF > 0 && F.count < F.n) {
          if (nF < 1 && Math.random() > nF) break;
          nF -= 1;
          // a random spot in the cell; tree flames climb the crown while it torches
          const ox = (Math.random() - 0.5) * CELL, oz = (Math.random() - 0.5) * CELL;
          tangents(ux, uy, uz, _t1, _t2);
          const h = torch ? Math.random() * c.treeH * 0.9 + 0.3 : c.tree ? Math.random() * 1.5 : Math.random() * 0.3;
          const px = c.x + _t1[0] * ox + _t2[0] * oz + ux * h - A.x, py = c.y + _t1[1] * ox + _t2[1] * oz + uy * h - A.y, pz = c.z + _t1[2] * ox + _t2[2] * oz + uz * h - A.z;
          const size = torch ? 1.6 + Math.random() * 2.2 : (0.5 + Math.random() * 0.6) * fuel.flame;
          const up = torch ? 3 + Math.random() * 3 : 1.2 + Math.random() * 1.5;
          const wk = (Math.random() * 0.5 + 0.5) * wl / Math.max(1, Math.hypot(w[0], w[1], w[2]));
          F.spawn(px, py, pz, ux * up + w[0] * wk, uy * up + w[1] * wk, uz * up + w[2] * wk, 0.45 + Math.random() * (torch ? 0.7 : 0.4), size, size * 0.35, 0);
          // smoke from about one in four flames
          if (Math.random() < 0.25 && S.count < S.n) {
            const sp = 1.4 + Math.random() * 1.6, wd = 0.7 + Math.random() * 0.3;
            S.spawn(px + ux * size * 0.8, py + uy * size * 0.8, pz + uz * size * 0.8, ux * sp + w[0] * wd, uy * sp + w[1] * wd, uz * sp + w[2] * wd,
              5 + Math.random() * 5, (torch ? 2.5 : 1.2) + Math.random(), (torch ? 12 : 7) + Math.random() * 4, c.tree ? 1 : 0);
          }
        }
      }
    }
    // move and colour the particles
    const ra = this.toRel || (this.toRel = new THREE.Vector3());
    ra.set(A.x - cam.x, A.y - cam.y, A.z - cam.z);
    this.group.position.copy(ra);
    const pp = F.aPos.array, pc = F.aCol.array, ps = F.aSize.array;
    const vg = clamp01(this.gloamViolet || 0);   // GLOAM hook (gloamfx.js): flames burn violet where Gloam pools
    for (let i = 0; i < F.count; i++) {
      F.age[i] += dt;
      const t = F.age[i] / F.life[i];
      if (t >= 1) { F.kill(i); i--; continue; }
      const o = i * 3;
      F.p[o] += F.v[o] * dt; F.p[o + 1] += F.v[o + 1] * dt; F.p[o + 2] += F.v[o + 2] * dt;
      pp[o] = F.p[o]; pp[o + 1] = F.p[o + 1]; pp[o + 2] = F.p[o + 2];
      // white-yellow at the root, orange, then a dull red as it dies
      const q = i * 4;
      pc[q] = 1.0; pc[q + 1] = Math.max(0.12, 0.85 - 0.75 * t); pc[q + 2] = Math.max(0.03, 0.45 - 0.6 * t);
      pc[q + 3] = Math.min(1, t * 10) * Math.pow(1 - t, 1.1) * (0.55 + 0.4 * (1 - light));
      if (vg > 0) {   // GLOAM hook: pale lilac at the root, violet, then a sickly green-gold as it dies
        pc[q] += (0.85 - 0.5 * t + 0.2 * t * t - pc[q]) * vg; pc[q + 1] += (0.62 - 1.2 * t + 1.15 * t * t - pc[q + 1]) * vg; pc[q + 2] += (1.0 - 0.3 * t - 0.5 * t * t - pc[q + 2]) * vg;
      }
      ps[i] = F.s0[i] + (F.s1[i] - F.s0[i]) * t;
    }
    const sp = S.aPos.array, sc = S.aCol.array, ss = S.aSize.array;
    const grey = 0.08 + 0.3 * light;
    for (let i = 0; i < S.count; i++) {
      S.age[i] += dt;
      const t = S.age[i] / S.life[i];
      if (t >= 1) { S.kill(i); i--; continue; }
      const o = i * 3;
      // the plume slows as it cools and spreads
      const drag = Math.exp(-dt * 0.25);
      S.v[o] *= drag; S.v[o + 1] *= drag; S.v[o + 2] *= drag;
      S.p[o] += S.v[o] * dt; S.p[o + 1] += S.v[o + 1] * dt; S.p[o + 2] += S.v[o + 2] * dt;
      sp[o] = S.p[o]; sp[o + 1] = S.p[o + 1]; sp[o + 2] = S.p[o + 2];
      const q = i * 4, glow = (1 - light) * Math.max(0, 0.25 - t) * 1.2;   // lit orange from below at night, near the flames
      sc[q] = grey + glow; sc[q + 1] = grey * 0.97 + glow * 0.45; sc[q + 2] = grey * 0.93 + glow * 0.15;
      sc[q + 3] = Math.min(1, t * 6) * (1 - t) * (S.k[i] ? 0.42 : 0.3);
      ss[i] = S.s0[i] + (S.s1[i] - S.s0[i]) * Math.sqrt(t);
    }
    for (const P of [F, S]) {
      P.aPos.needsUpdate = P.aCol.needsUpdate = P.aSize.needsUpdate = true;
      P.mesh.geometry.setDrawRange(0, P.count);
    }
    // point size scale: pixels per metre at 1 m
    const h = typeof innerHeight !== 'undefined' ? innerHeight * Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, 2) : 800;
    const scl = h / (2 * Math.tan((65 * Math.PI) / 360));
    F.u.uScale.value = scl; S.u.uScale.value = scl;
    this.updateLights(cam, dt);
  }

  updateLights(cam, dt) {
    if (!this.lights) return;
    const now = performance.now() / 1000;
    if (now - this.lightT > 0.25) {
      this.lightT = now;
      // the nearest burning cell, and the nearest one at least 12 m from it
      let a = null, ad = 90 * 90, b = null, bd = 90 * 90;
      for (const c of this.burning) {
        const d = (c.x - cam.x) ** 2 + (c.y - cam.y) ** 2 + (c.z - cam.z) ** 2;
        if (d < ad) { b = a; bd = ad; a = c; ad = d; } else if (d < bd) { b = c; bd = d; }
      }
      if (a && b && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < 144) {
        b = null; bd = 90 * 90;
        for (const c of this.burning) {
          if ((c.x - a.x) ** 2 + (c.y - a.y) ** 2 + (c.z - a.z) ** 2 < 144) continue;
          const d = (c.x - cam.x) ** 2 + (c.y - cam.y) ** 2 + (c.z - cam.z) ** 2;
          if (d < bd) { b = c; bd = d; }
        }
      }
      this.lightAt = [a, b];
    }
    const at = this.lightAt || [];
    for (let i = 0; i < 2; i++) {
      const l = this.lights[i], c = at[i];
      if (!c || c.state !== 2) { l.intensity = 0; continue; }
      const rl = Math.hypot(c.x, c.y, c.z), torch = c.tree && (this.clock - c.t0) / Math.max(1, c.natural) < 0.35;
      const h = torch ? c.treeH * 0.5 : 1.2;
      l.position.set(c.x + (c.x / rl) * h - cam.x, c.y + (c.y / rl) * h - cam.y, c.z + (c.z / rl) * h - cam.z);
      // the flicker of worldobjects.js's fire pits, livelier
      const ph = l.userData.phase, sp = 7.5;
      const fl = 1 + 0.3 * (0.65 * Math.sin(now * sp + ph) + 0.35 * Math.sin(now * sp * 2.3 + ph * 1.7));
      l.intensity = (torch ? 40 : 14) * fl * (c.rainOut ? 0.4 : 1);
      l.color.setHex(0xff8a33).lerp(GLOAM_FIRE, clamp01(this.gloamViolet || 0));   // GLOAM hook (gloamfx.js)
      l.distance = torch ? 70 : 40;
    }
    void dt;
  }

  // ---------------------------------------------------------------- the burnt ground (groundoverlay.js)
  overlay(ctx, now) {
    const o = this.ov, g = groundOverlay, cam = ctx.pos;
    if (!this.burnt.size && !this.burning.length) { g.uBurnC.value.w = 0; o.c = null; return; }
    const U = ctx.U;
    if (!o.c || Math.hypot(cam.x - o.c[0], cam.y - o.c[1], cam.z - o.c[2]) > 48) {
      const r = Math.hypot(cam.x, cam.y, cam.z);
      o.c = [U.x * r, U.y * r, U.z * r]; o.r = r;
      o.e = [ctx.E.x, ctx.E.y, ctx.E.z]; o.n = [ctx.N.x, ctx.N.y, ctx.N.z];
      this.rebuildOverlay();
    }
    if (o.dirty && now - o.last > 300) { g.tBurn.value.needsUpdate = true; o.dirty = false; o.last = now; }
    g.uBurnC.value.set(o.c[0] - cam.x, o.c[1] - cam.y, o.c[2] - cam.z, BURN_N * BURN_CELL);
    g.uBurnE.value.set(o.e[0], o.e[1], o.e[2]);
    g.uBurnN.value.set(o.n[0], o.n[1], o.n[2]);
  }

  // write one cell (2 x 2 texels) into the overlay
  markOverlay(c, v) {
    const o = this.ov;
    if (!o.c) return;
    if (c.x !== undefined) this.splat(c.x, c.y, c.z, v);
    o.dirty = true;
  }
  splat(x, y, z, v) {
    const o = this.ov, d = groundOverlay.tBurn.value.image.data;
    const lx = x - o.c[0], ly = y - o.c[1], lz = z - o.c[2];
    const u = (lx * o.e[0] + ly * o.e[1] + lz * o.e[2]) / BURN_CELL + BURN_N / 2 - 0.5;
    const w = (lx * o.n[0] + ly * o.n[1] + lz * o.n[2]) / BURN_CELL + BURN_N / 2 - 0.5;
    const i0 = Math.floor(u), j0 = Math.floor(w);
    for (let j = j0; j <= j0 + 1; j++) for (let i = i0; i <= i0 + 1; i++) {
      if (i < 0 || j < 0 || i >= BURN_N || j >= BURN_N) continue;
      const k = i + j * BURN_N;
      d[k] = v === 0 ? 0 : Math.max(d[k], v);
    }
  }
  rebuildOverlay() {
    const o = this.ov, d = groundOverlay.tBurn.value.image.data;
    d.fill(0);
    if (this.burnt.size) {
      const k0 = cellKey(o.c[0], o.c[1], o.c[2], R, BUCKET), reach = Math.ceil((BURN_N * BURN_CELL * 0.71) / (BUCKET * 0.7)) + 1;   // coarse cells are 45-64 m
      const seen = new Set();
      for (let da = -reach; da <= reach; da++) for (let db = -reach; db <= reach; db++) {
        const bk = offsetKey(k0, da, db, R, BUCKET);
        if (seen.has(bk)) continue; seen.add(bk);
        const b = this.buckets.get(bk);
        if (!b) continue;
        for (const k of b.keys) { cellDir(k, R, _dir3); this.splat(_dir3[0] * o.r, _dir3[1] * o.r, _dir3[2] * o.r, 255); }
      }
    }
    for (const c of this.burning) this.splat(c.x, c.y, c.z, 150);
    groundOverlay.tBurn.value.needsUpdate = true;
  }

  // ---------------------------------------------------------------- saving
  loadForPlanet(fp) {
    if (this.fp && this.saveDirty) this.save(true);
    this.fp = fp;
    this.burnt.clear(); this.buckets.clear(); this.burnV++;
    for (const c of this.burning) c.state = 0;
    this.burning.length = 0; this.quiet(); this.ov.c = null;
    if (typeof localStorage !== 'undefined' && fp) {
      try { for (const k of decodeKeys(localStorage.getItem('planet-sim-burnt-' + fp) || '')) this.addBurnt(k); } catch {}
    }
    this.saveDirty = false; this.plantsDirty = true;
  }
  save(force) {
    this.lastSave = performance.now();
    if (!this.saveDirty && !force) return;
    if (typeof localStorage === 'undefined' || !this.fp) return;
    try {
      let keys = this.burnt;
      if (keys.size > 250000) keys = Array.from(keys).slice(-250000);
      localStorage.setItem('planet-sim-burnt-' + this.fp, encodeKeys(keys));
      this.saveDirty = false;
    } catch {}
  }
  // forget every burnt cell on this planet (for testing)
  clearBurnt() {
    this.burnt.clear(); this.buckets.clear(); this.burnV++; this.plantsDirty = true; this.saveDirty = true; this.ov.c = null;
    for (const c of this.cells.values()) if (c.state === 3) c.state = 0;
    this.save(true);
  }

  // ---------------------------------------------------------------- a short message on screen
  toast(msg) {
    if (typeof document === 'undefined') return;
    if (!this.toastEl) {
      const el = document.createElement('div');
      el.id = 'fireToast';
      el.style.cssText = 'position:fixed;left:50%;bottom:92px;transform:translateX(-50%);max-width:70vw;padding:6px 12px;border-radius:6px;' +
        'background:rgba(20,12,8,0.72);color:#ffd9a8;font:13px/1.35 system-ui,sans-serif;pointer-events:none;z-index:20;transition:opacity 0.6s;opacity:0';
      document.body.appendChild(el);
      this.toastEl = el;
    }
    this.toastEl.textContent = msg;
    this.toastEl.style.opacity = '1';
    this.toastUntil = performance.now() + 4500;
  }
}
