// The physical props in the world: throwing stones (T, hold to charge a lob,
// with a faint arc of where it will land), dropping boulders to watch them roll
// (P), and the hook for later spells and arrows (spawnProjectile). The physics
// is bodies.js; this file feeds it the terrain and draws the bodies.
//
// What the bodies stand on:
// - near the eye, the real ground meshes of the shown chunks (0.5-4 m voxels),
//   so stones roll into dug pits, under overhangs and into caves; each mesh's
//   triangles are bucketed once (meshcontact.js), and a fast stone is swept
//   along its step so it cannot pass through the ground;
// - farther off, the analytic ground height (terrain.groundWater), as a plane
//   through the point under the body with the slope's normal;
// - water level from terrain.groundWater; wind from the local weather;
// - tree trunks and standing rocks (the same lists collision.js uses for the
//   player) as vertical cylinders; placed structures are not collided (yet).
// Everything is in metres from the moon's centre; drawn relative to the eye.

import * as THREE from 'three';
import { PhysicsWorld, KINDS, DENSITY, MAX_BODIES, GROUND, BARK, predictTrajectory, throwSpeed } from './bodies.js';
import { TriGrid } from './meshcontact.js';
import { R } from './planet.js';
import { NEAR_LEVEL } from './lod.js';
import { TYPES } from './placement.js';
import { SH, PATCH_ROUND } from './rockplace.js';
import { weatherState } from './weatherhook.js';

const NEAR_MESH_M = 400;        // ground meshes within this of the eye are collided exactly
const GRID_BUILDS_PER_FRAME = 2;
const OBST_EVERY = 8;           // frames between refreshes of a body's trunk/rock list
const MAX_PREVIEW = 150;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- what the bodies stand on ----------
class TerrainEnv {
  constructor(terrain) {
    this.terrain = terrain;
    this.near = [];             // {ox, oy, oz, size, geo} ground meshes near the eye
    this.geos = new Set();
    this.grids = new WeakMap(); // geometry -> TriGrid (a remeshed chunk gets a new geometry)
    this.buildLeft = GRID_BUILDS_PER_FRAME;
    this.frame = 0;
    this.GW = [0, 0];
    this.tmp = Array.from({ length: 6 }, () => ({ cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: 0, pen: 0 }));
    this.hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  }

  beginFrame(cam) {
    this.frame++;
    this.buildLeft = GRID_BUILDS_PER_FRAME;
    this.near.length = 0; this.geos.clear();
    const shown = this.terrain.shown;
    if (!shown) return;
    const D = NEAR_MESH_M;
    for (const n of shown) {
      if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
      const s = n.size;
      if (cam.x < n.ox - D || cam.x > n.ox + s + D || cam.y < n.oy - D || cam.y > n.oy + s + D || cam.z < n.oz - D || cam.z > n.oz + s + D) continue;
      for (const c of n.group.children) {
        const g = c.geometry;
        if (!g || !g.attributes.aMat) continue;
        this.near.push({ ox: n.ox, oy: n.oy, oz: n.oz, size: s, geo: g });
        this.geos.add(g);
      }
    }
  }

  grid(geo, force = false) {
    let g = this.grids.get(geo);
    if (g) return g;
    if (this.buildLeft <= 0 && !force) return null;
    this.buildLeft--;
    const p = geo.attributes.position, nr = geo.attributes.normal, ix = geo.index;
    g = new TriGrid(p.array, ix ? ix.array : null, nr ? nr.array : null);
    this.grids.set(geo, g);
    return g;
  }

  mineral(b, x, y, z, nx, ny, nz) {
    const C = b.cache, sh = this.terrain.shape;
    if (!sh || !sh.mineralAt) return 1;
    if (C.mF !== undefined && this.frame - C.mF < 90 && (x - C.mx) ** 2 + (y - C.my) ** 2 + (z - C.mz) ** 2 < 0.6) return C.mn;
    C.mx = x; C.my = y; C.mz = z; C.mF = this.frame;
    C.mn = sh.mineralAt(x - nx * 0.08, y - ny * 0.08, z - nz * 0.08) | 0;
    if (!(C.mn > 0)) C.mn = 1;   // air just under a contact: call it soil
    return C.mn;
  }

  // exact contacts with the near ground meshes; -1 when none covers the body
  contacts(b, px, py, pz, list) {
    const r = b.r, near = this.near;
    if (!near.length) return -1;
    let covered = false, n = 0;
    const mv = Math.hypot(b.x - px, b.y - py, b.z - pz), pad = r + mv + 0.05;
    for (let i = 0; i < near.length; i++) {
      const e = near[i], s = e.size;
      if (b.x < e.ox - pad || b.x > e.ox + s + pad || b.y < e.oy - pad || b.y > e.oy + s + pad || b.z < e.oz - pad || b.z > e.oz + s + pad) continue;
      const g = this.grid(e.geo);
      if (!g) continue;
      covered = true;
      // a fast body: did its centre cross the surface during this step?
      if (mv > r * 0.5) {
        const H = this.hit;
        if (g.sweep(px - e.ox, py - e.oy, pz - e.oz, b.x - e.ox, b.y - e.oy, b.z - e.oz, H)) {
          b.x = e.ox + H.x + H.nx * r * 0.999; b.y = e.oy + H.y + H.ny * r * 0.999; b.z = e.oz + H.z + H.nz * r * 0.999;
        }
      }
      const k = g.sphereContacts(b.x - e.ox, b.y - e.oy, b.z - e.oz, r, this.tmp);
      for (let j = 0; j < k && n < list.length; j++) {
        const c = this.tmp[j], L = list[n++];
        L.cx = c.cx + e.ox; L.cy = c.cy + e.oy; L.cz = c.cz + e.oz; L.nx = c.nx; L.ny = c.ny; L.nz = c.nz;
        L.mineral = this.mineral(b, L.cx, L.cy, L.cz, c.nx, c.ny, c.nz);
        b.cache.sup = e.geo;    // what it rests on: a sleeping body wakes when this mesh is rebuilt (dug)
      }
    }
    b.cache.covered = covered;
    return covered ? n : -1;
  }

  // the analytic ground under a direction (and water), cached per body as a local plane
  surface(x, y, z, out, b) {
    const t = this.terrain, GW = this.GW;
    const r = Math.hypot(x, y, z), ux = x / r, uy = y / r, uz = z / r;
    if (!b) {   // trajectory preview: height and water only
      t.groundWater(ux, uy, uz, GW);
      out.groundR = R + GW[0]; out.waterR = GW[1] > GW[0] ? R + GW[1] : -Infinity;
      out.nx = ux; out.ny = uy; out.nz = uz; out.mineral = 1;
      return;
    }
    const C = b.cache;
    // on a near mesh only the water level is used: skip the slope and the mineral
    const lite = !!C.covered;
    let stale = C.sF === undefined || (!lite && C.lite);
    if (!stale) {
      const dx = x - C.sx, dy = y - C.sy, dz = z - C.sz, rad = dx * ux + dy * uy + dz * uz;
      const tan2 = dx * dx + dy * dy + dz * dz - rad * rad, age = this.frame - C.sF;
      const above = r - C.gR, sp = Math.hypot(b.vx, b.vy, b.vz);
      stale = tan2 > 0.6 || age > 90;
      if (stale && above > 4 + sp * 0.3 && age < 30 && tan2 < 400) stale = false;   // high in the air: an old guess will do
    }
    if (stale) {
      t.groundWater(ux, uy, uz, GW);
      const gH = GW[0];
      let nx = ux, ny = uy, nz = uz;
      if (!lite) {
        // the slope from two samples 1 m away along the tangent plane
        const ax = Math.abs(ux) < 0.9 ? 1 : 0, ay = ax ? 0 : 1;
        let e1x = ay * uz, e1y = -ax * uz, e1z = ax * uy - ay * ux;
        const l1 = Math.hypot(e1x, e1y, e1z); e1x /= l1; e1y /= l1; e1z /= l1;
        const e2x = uy * e1z - uz * e1y, e2y = uz * e1x - ux * e1z, e2z = ux * e1y - uy * e1x;
        const k = 1 / (R + gH);
        const h1 = t.groundHeight(ux + e1x * k, uy + e1y * k, uz + e1z * k) - gH;
        const h2 = t.groundHeight(ux + e2x * k, uy + e2y * k, uz + e2z * k) - gH;
        nx = ux - e1x * h1 - e2x * h2; ny = uy - e1y * h1 - e2y * h2; nz = uz - e1z * h1 - e2z * h2;
        const ln = Math.hypot(nx, ny, nz); nx /= ln; ny /= ln; nz /= ln;
      }
      C.sx = x; C.sy = y; C.sz = z; C.sF = this.frame; C.lite = lite;
      C.gR = R + gH; C.gx = ux * C.gR; C.gy = uy * C.gR; C.gz = uz * C.gR;
      C.nx = nx; C.ny = ny; C.nz = nz;
      C.wR = GW[1] > gH ? R + GW[1] : -Infinity;
      const sh = t.shape;
      C.smn = !lite && sh && sh.mineralAt ? (sh.mineralAt(C.gx - ux * 0.3, C.gy - uy * 0.3, C.gz - uz * 0.3) | 0) || 1 : 1;
    }
    const un = ux * C.nx + uy * C.ny + uz * C.nz;
    out.groundR = un > 0.2 ? (C.gx * C.nx + C.gy * C.ny + C.gz * C.nz) / un : C.gR;
    out.nx = C.nx; out.ny = C.ny; out.nz = C.nz; out.mineral = C.smn; out.waterR = C.wR;
  }

  obstacles(b) { return b.cache.obs || null; }

  /** The first ground mesh surface (facing up) on the segment from (x, y, z) down
   *  along -u for len metres: its radius from the centre, or null. */
  rayDown(x, y, z, u, len) {
    const ex = x - u.x * len, ey = y - u.y * len, ez = z - u.z * len, H = this.hit;
    let best = 2, bestR = null;
    for (const e of this.near) {
      const s = e.size;
      if (Math.max(x, ex) < e.ox || Math.min(x, ex) > e.ox + s || Math.max(y, ey) < e.oy || Math.min(y, ey) > e.oy + s || Math.max(z, ez) < e.oz || Math.min(z, ez) > e.oz + s) continue;
      const g = this.grid(e.geo, true);
      if (g.sweep(x - e.ox, y - e.oy, z - e.oz, ex - e.ox, ey - e.oy, ez - e.oz, H) && H.t < best) {
        best = H.t; bestR = Math.hypot(H.x + e.ox, H.y + e.oy, H.z + e.oz);
      }
    }
    return bestR;
  }
}

// trunks and standing rocks near p (the same hitboxes collision.js gives the player)
function gatherObstacles(terrain, p, range, out) {
  let n = 0;
  const put = (x, y, z, r, h, rock) => {
    if (n >= 12) return;
    const o = out[n] || (out[n] = { x: 0, y: 0, z: 0, r: 0, h: 0, mat: null });
    o.x = x; o.y = y; o.z = z; o.r = r; o.h = h; o.mat = rock ? GROUND[8] : BARK;
    n++;
  };
  const pl = terrain.plants;
  const plantChunks = terrain.plantShown || (pl && pl.shown) || terrain.shown || [];
  const cz = pl ? pl.clearZones : null, fz = pl ? pl.felledZones : null;
  const R2 = range * range;
  for (const node of plantChunks) {
    if (node.l > NEAR_LEVEL) continue;
    const s = node.size;
    if (p.x < node.ox - range || p.x > node.ox + s + range || p.y < node.oy - range || p.y > node.oy + s + range || p.z < node.oz - range || p.z > node.oz + s + range) continue;
    const P = node.plants;
    if (!P || !P.n) continue;
    const M = P.mat, ty = P.type;
    for (let i = 0; i < P.n; i++) {
      const T = TYPES[ty[i]];
      if (!T || !T.tree || T.H <= 2) continue;
      const o = i * 16;
      const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
      const dx = p.x - bx, dy = p.y - by, dz = p.z - bz;
      if (dx * dx + dy * dy + dz * dz > R2 + 100) continue;
      if (cleared(bx, by, bz, cz, fz)) continue;
      const sw = Math.hypot(M[o], M[o + 1], M[o + 2]), shh = Math.hypot(M[o + 4], M[o + 5], M[o + 6]);
      const trunkR = clamp(sw * (0.036 * T.H + 0.065) * (T.special ? 1.45 : 1.0), 0.16, 1.35);
      put(bx, by, bz, trunkR, T.H * shh * 0.72, false);
    }
  }
  const rcz = terrain.rocks ? terrain.rocks.clearZones : null;
  for (const node of terrain.shown || []) {
    if (node.l > NEAR_LEVEL) continue;
    const s = node.size;
    if (p.x < node.ox - range || p.x > node.ox + s + range || p.y < node.oy - range || p.y > node.oy + s + range || p.z < node.oz - range || p.z > node.oz + s + range) continue;
    const rk = node.rocks;
    if (!rk || !rk.n) continue;
    const M = rk.mat, cls = rk.cls, sz = rk.size, shp = rk.shape;
    for (let i = 0; i < rk.n; i++) {
      if (cls[i] === 0 || shp[i] >= PATCH_ROUND || sz[i] < 0.3) continue;
      const o = i * 16;
      const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
      const dx = p.x - bx, dy = p.y - by, dz = p.z - bz, size = sz[i];
      if (dx * dx + dy * dy + dz * dz > (range + size) ** 2) continue;
      if (cleared(bx, by, bz, rcz, null)) continue;
      const shape = shp[i];
      const radH = size * (shape === SH.BLOCK_LONG ? 0.52 : 0.44);
      const halfY = size * (shape === SH.STACK ? 1.45 : shape === SH.SLAB ? 0.22 : shape === SH.SLAB_THICK ? 0.34 : 0.42);
      const bl = Math.hypot(bx, by, bz);
      put(bx - bx / bl * halfY, by - by / bl * halfY, bz - bz / bl * halfY, radH, 2 * halfY, true);
    }
  }
  out.length = n;
  return out;
}

function cleared(bx, by, bz, cz, fz) {
  if (cz) for (let z = 0; z < cz.length; z++) {
    const dx = bx - cz[z].x, dy = by - cz[z].y, dz = bz - cz[z].z;
    if (dx * dx + dy * dy + dz * dz < cz[z].r2) return true;
  }
  if (fz) for (let z = 0; z < fz.length; z++) {   // felled trees: a column match, as collision.js
    const f = fz[z], dx = bx - f.x, dy = by - f.y, dz = bz - f.z, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > 340) continue;
    const fl = Math.hypot(f.x, f.y, f.z) || 1, rad = (dx * f.x + dy * f.y + dz * f.z) / fl;
    if (Math.abs(rad) < 18 && d2 - rad * rad < f.r2) return true;
  }
  return false;
}

// ---------- looks ----------
const LOOKS = {
  granite: new THREE.Color(0.50, 0.47, 0.45), basalt: new THREE.Color(0.17, 0.17, 0.18),
  pumice: new THREE.Color(0.78, 0.75, 0.68), clay: new THREE.Color(0.60, 0.36, 0.23),
  iron: new THREE.Color(0.30, 0.28, 0.27), limestone: new THREE.Color(0.74, 0.71, 0.63),
};
// a lumpy unit "stone": a sphere pushed in and out a little (the physics stays a sphere)
function stoneGeometry() {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.07 * Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.3 - x) + 0.04 * Math.sin(y * 5.3 + z * 4.1);
    p.setXYZ(i, x * k, y * k * 0.94, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- the props system ----------
export class PropBodies {
  constructor(scene, terrain) {
    this.scene = scene; this.terrain = terrain;
    this.env = new TerrainEnv(terrain);
    this.world = new PhysicsWorld(this.env);
    this.ms = 0;
    this.ctx = null;
    // drawing
    this.mesh = new THREE.InstancedMesh(stoneGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 }), MAX_BODIES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    // arc preview while charging a throw
    this.prevPts = new Float64Array(MAX_PREVIEW * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PREVIEW * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.arc = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xfff0cc, transparent: true, opacity: 0.4, depthWrite: false }));
    this.arc.frustumCulled = false; this.arc.visible = false; this.arc.renderOrder = 3;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 24), new THREE.MeshBasicMaterial({ color: 0xfff0cc, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.visible = false; this.ring.frustumCulled = false;
    scene.add(this.arc, this.ring);
    this.prevN = 0; this.prevAge = 99;
    // input: T (tap = toss, hold = charge a lob), P (drop a boulder ahead)
    this.charging = false; this.chargeStart = 0;
    this.lastPos = null; this.camVel = new THREE.Vector3();
    if (typeof addEventListener === 'function') {
      addEventListener('keydown', (e) => {
        if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
        if (e.code === 'KeyT' && !e.repeat && !this.charging) { this.charging = true; this.chargeStart = performance.now(); }
        if (e.code === 'KeyP' && !e.repeat) this.dropBoulder();
      });
      addEventListener('keyup', (e) => {
        if (e.code === 'KeyT' && this.charging) { this.charging = false; this.throwStone(this.charge()); }
      });
      addEventListener('blur', () => { this.charging = false; });
    }
    this.hud = null;
    this.toastT = 0;
  }

  // ---------- API ----------
  /** {kind, radius, density, pos, vel, spin, onHit, data}: see bodies.js PhysicsWorld.spawnBody. */
  spawnBody(o) { return this.world.spawnBody(o); }
  /** Spells, arrows...: {pos, vel, radius, density, onHit({body, x, y, z, nx, ny, nz, speed, what, mineral, other})}. */
  spawnProjectile(o) { return this.world.spawnProjectile(o); }
  wakeNear(p, radius) { this.world.wakeNear(p, radius); }

  charge() { return this.charging ? clamp((performance.now() - this.chargeStart - 150) / 1100, 0, 1) : 0; }

  // where a throw leaves the hand and how fast
  _launch(charge, kind = 'stone') {
    const c = this.ctx;
    if (!c) return null;
    const k = KINDS[kind];
    const m = k.density * (4 / 3) * Math.PI * k.radius ** 3;
    const sp = throwSpeed(m, charge);
    const Rt = this._s.crossVectors(c.F, c.U).normalize();
    const p = { x: c.pos.x + c.F.x * 0.45 + Rt.x * 0.18 - c.U.x * 0.12, y: c.pos.y + c.F.y * 0.45 + Rt.y * 0.18 - c.U.y * 0.12, z: c.pos.z + c.F.z * 0.45 + Rt.z * 0.18 - c.U.z * 0.12 };
    const cv = c.walking ? this.camVel : { x: 0, y: 0, z: 0 };
    const v = { x: c.F.x * sp + cv.x, y: c.F.y * sp + cv.y, z: c.F.z * sp + cv.z };
    return { p, v, sp, k, m };
  }

  /** Throw a stone along the view; charge 0 = a short toss, 1 = a full overarm lob. */
  throwStone(charge = 0, kind = 'stone') {
    const L = this._launch(charge, kind);
    if (!L) return null;
    // backspin from the fingers, about 5 turns a second, axis to the thrower's right
    const c = this.ctx, Rt = this._s.crossVectors(c.F, c.U).normalize(), w = 30;
    const b = this.world.spawnBody({ kind, pos: L.p, vel: L.v, spin: { x: Rt.x * w, y: Rt.y * w, z: Rt.z * w } });
    this.toast(`Threw a ${kind} · ${L.sp.toFixed(0)} m/s`);
    return b;
  }

  /** Drop a granite boulder (0.6-1 m across) on the ground a few metres ahead. */
  dropBoulder(radius) {
    const c = this.ctx;
    if (!c || !this.terrain.ready) return null;
    const r = radius || 0.3 + Math.random() * 0.2;
    let hx = c.F.x - c.U.x * c.F.dot(c.U), hy = c.F.y - c.U.y * c.F.dot(c.U), hz = c.F.z - c.U.z * c.F.dot(c.U);
    const hl = Math.hypot(hx, hy, hz) || 1; hx /= hl; hy /= hl; hz /= hl;
    const ax = c.pos.x + hx * (3 + r), ay = c.pos.y + hy * (3 + r), az = c.pos.z + hz * (3 + r);
    const al = Math.hypot(ax, ay, az), ux = ax / al, uy = ay / al, uz = az / al;
    // the ground there: the real mesh (dug pits, packed mounds, caves) found by a ray down
    // from above head height, else the analytic height
    this.env.beginFrame(c.pos);
    let gr = this.env.rayDown(ux * (al + 1.5), uy * (al + 1.5), uz * (al + 1.5), { x: ux, y: uy, z: uz }, 40);
    if (gr === null) { const GW = [0, 0]; this.terrain.groundWater(ux, uy, uz, GW); gr = R + GW[0]; }
    const pos = { x: ux * (gr + r + 0.25), y: uy * (gr + r + 0.25), z: uz * (gr + r + 0.25) };
    const b = this.world.spawnBody({ kind: 'boulder', radius: r, density: DENSITY.granite, pos });
    this.toast(`Boulder ${(2 * r).toFixed(1)} m across · ${Math.round(b.m)} kg`);
    return b;
  }

  // ---------- each frame ----------
  /** ctx: { pos, F, U, N, E, dt, walking } (main.js's vectors, by reference). */
  update(ctx) {
    const t0 = performance.now();
    this.ctx = ctx;
    const { pos, dt } = ctx;
    if (!this.terrain.ready) return;
    // the eye's own motion, so a stone thrown while walking keeps it
    if (this.lastPos && dt > 0) {
      const k = Math.min(1, dt * 8);
      this.camVel.x += ((pos.x - this.lastPos.x) / dt - this.camVel.x) * k;
      this.camVel.y += ((pos.y - this.lastPos.y) / dt - this.camVel.y) * k;
      this.camVel.z += ((pos.z - this.lastPos.z) / dt - this.camVel.z) * k;
      if (this.camVel.length() > 12) this.camVel.setLength(12);
      this.lastPos.copy(pos);
    } else this.lastPos = pos.clone();
    const W = this.world, env = this.env;
    W.anchor = pos;
    // wind near the ground from the weather here (u east, v north, m/s)
    const ws = weatherState(), here = ws && ws.here;
    if (here && ctx.N && ctx.E && pos.length() - R < 3000) {
      W.wind.x = ctx.E.x * here.u + ctx.N.x * here.v; W.wind.y = ctx.E.y * here.u + ctx.N.y * here.v; W.wind.z = ctx.E.z * here.u + ctx.N.z * here.v;
    } else { W.wind.x = W.wind.y = W.wind.z = 0; }
    const B = W.bodies;
    if (B.length || this.charging) env.beginFrame(pos);
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      // a sleeping body whose ground was rebuilt (dug away, built up) wakes and looks again
      if (!b.awake) { if (b.cache.sup && !env.geos.has(b.cache.sup) && dist2(b, pos) < 300 * 300) { b.cache.sup = null; W.wake(b); } continue; }
      if ((env.frame + b.id) % OBST_EVERY === 0 || !b.cache.obs) {
        if (dist2(b, pos) < 150 * 150) b.cache.obs = gatherObstacles(this.terrain, b, 3 + b.r + Math.hypot(b.vx, b.vy, b.vz) * 0.15, b.cache.obs || []);
        else b.cache.obs = null;
      }
    }
    if (B.length && ctx.walking) this._kick(pos, ctx.U);
    if (B.length) W.step(dt);
    // lost through a hole in the ground: gone
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i], C = b.cache;
      if (C.gR !== undefined && Math.hypot(b.x, b.y, b.z) < C.gR - 150) W.remove(b);
    }
    this._preview(ctx);
    this._draw(pos);
    this._hud();
    this.ms = performance.now() - t0;
  }

  // walking into a body shoves it: the player's capsule (0.42 m, feet to head) pushes it
  // aside and hands it the walking speed, less for heavy ones (a 75 kg walker, elastic
  // share 2 m_p / (m_p + m)); the walker is not slowed (main.js owns the player)
  _kick(pos, U) {
    const B = this.world.bodies, cv = this.camVel, PR = 0.42, MP = 75;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      const dx = b.x - pos.x, dy = b.y - pos.y, dz = b.z - pos.z;
      if (dx * dx + dy * dy + dz * dz > 9) continue;
      const hd = dx * U.x + dy * U.y + dz * U.z;          // height relative to the eye
      if (hd < -1.7 - b.r || hd > 0.18 + b.r) continue;
      const tx = dx - U.x * hd, ty = dy - U.y * hd, tz = dz - U.z * hd, td = Math.hypot(tx, ty, tz);
      if (td >= PR + b.r || td < 1e-4) continue;
      const nx = tx / td, ny = ty / td, nz = tz / td, pen = PR + b.r - td;
      // a boulder the walker could not shift (much heavier) only stops being overlapped
      b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
      const vp = cv.x * nx + cv.y * ny + cv.z * nz, vb = b.vx * nx + b.vy * ny + b.vz * nz;
      const vNew = (2 * MP / (MP + b.m)) * vp;
      if (vp > 0.2 && vNew > vb) {
        const dv = vNew - vb;
        b.vx += nx * dv; b.vy += ny * dv; b.vz += nz * dv;
        this.world.wake(b);
      }
    }
  }

  _preview(ctx) {
    if (!this.charging) { this.arc.visible = this.ring.visible = false; return; }
    // recompute every third frame (about 30 ground lookups each; the path moves with the view)
    this.prevAge++;
    if (this.prevAge >= 3 || !this.prevN) {
      this.prevAge = 0;
      const L = this._launch(this.charge());
      if (!L) return;
      this.prevN = predictTrajectory(this.env, L.p, L.v, { radius: L.k.radius, density: L.k.density, wind: this.world.wind, dt: 1 / 24, maxPts: MAX_PREVIEW, every: 6 }, this.prevPts);
    }
    const n = this.prevN, P = this.prevPts, pos = ctx.pos, a = this.arc.geometry.attributes.position;
    for (let i = 0; i < n; i++) a.setXYZ(i, P[i * 3] - pos.x, P[i * 3 + 1] - pos.y, P[i * 3 + 2] - pos.z);
    a.needsUpdate = true;
    this.arc.geometry.setDrawRange(0, n);
    this.arc.visible = n > 1;
    if (n > 1) {
      const lx = P[(n - 1) * 3], ly = P[(n - 1) * 3 + 1], lz = P[(n - 1) * 3 + 2], ll = Math.hypot(lx, ly, lz);
      this.ring.position.set(lx - pos.x, ly - pos.y, lz - pos.z);
      this._p.set(lx / ll, ly / ll, lz / ll);
      this.ring.quaternion.setFromUnitVectors(Z_AXIS, this._p);
      this.ring.position.addScaledVector(this._p, 0.03);
      this.ring.visible = true;
    }
  }

  _draw(pos) {
    const B = this.world.bodies, M = this.mesh, m = this._m, q = this._q, p = this._p, s = this._s;
    let n = 0;
    for (let i = 0; i < B.length && n < MAX_BODIES; i++) {
      const b = B[i];
      p.set(b.x - pos.x, b.y - pos.y, b.z - pos.z);
      if (p.lengthSq() > 2500 * 2500) continue;
      q.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      s.setScalar(b.r);
      m.compose(p, q, s);
      M.setMatrixAt(n, m);
      M.setColorAt(n, LOOKS[b.look] || LOOKS.granite);
      n++;
    }
    M.count = n;
    M.instanceMatrix.needsUpdate = true;
    if (M.instanceColor) M.instanceColor.needsUpdate = true;
  }

  // a small charge bar and toasts, in a box of our own (nothing in world.html to change)
  toast(text) {
    this._ensureHud();
    if (!this.hud) return;
    this.hudText.textContent = text;
    this.toastT = performance.now() + 1600;
  }
  _ensureHud() {
    if (this.hud || typeof document === 'undefined' || !document.body) return;
    const d = document.createElement('div');
    d.id = 'propsHud';
    d.style.cssText = 'position:fixed;left:50%;bottom:138px;transform:translateX(-50%);padding:4px 10px;border-radius:6px;background:rgba(10,12,16,0.55);color:#f2ead8;font:12px/1.4 system-ui,sans-serif;pointer-events:none;display:none;text-align:center;min-width:150px';
    const t = document.createElement('div');
    const bar = document.createElement('div');
    bar.style.cssText = 'height:4px;margin-top:3px;background:rgba(255,255,255,0.15);border-radius:2px;overflow:hidden';
    const fill = document.createElement('div');
    fill.style.cssText = 'height:100%;width:0%;background:#f0c674';
    bar.appendChild(fill); d.append(t, bar);
    document.body.appendChild(d);
    this.hud = d; this.hudText = t; this.hudBar = bar; this.hudFill = fill;
  }
  _hud() {
    if (!this.charging && performance.now() > this.toastT) { if (this.hud) this.hud.style.display = 'none'; return; }
    this._ensureHud();
    if (!this.hud) return;
    this.hud.style.display = 'block';
    if (this.charging) {
      const c = this.charge(), L = this._launch(c);
      this.hudText.textContent = c < 0.02 ? 'Toss (hold T to throw harder)' : `Throw ${L ? L.sp.toFixed(0) : '?'} m/s`;
      this.hudBar.style.display = 'block';
      this.hudFill.style.width = `${Math.round(c * 100)}%`;
    } else this.hudBar.style.display = 'none';
  }

  /** One line for a HUD: bodies, awake, cost. */
  hudLine() { const s = this.world.stats; return `props: ${s.bodies} (${s.awake} moving) · ${this.ms.toFixed(2)} ms`; }
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
function dist2(b, p) { const dx = b.x - p.x, dy = b.y - p.y, dz = b.z - p.z; return dx * dx + dy * dy + dz * dz; }
