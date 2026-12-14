// Plant life. Every plant is a small model standing on a block.
// Each species likes a range of yearly-average temperature and moisture.
// Plants that fit their spot grow and spread seeds nearby; plants that don't
// lose health and die. Change the climate and forests slowly move.
// Leaves turn in autumn, deciduous trees go bare in winter, snow settles on
// needles. Fire spreads between plants when it's dry; rain puts it out.

import * as THREE from 'three';
import { AIR, DIRT, SAND } from './materials.js';
import { temperature, clamp } from './climate.js';
import { growPlant, barkMaterial, leafMaterial, leafDepthMaterial, createWind, Batch } from './vegetation.js';

const VARIANTS = 3;     // differently grown trees per species
const NEAR = 45;        // blocks: closer than this, trees are drawn in full detail

// Modelled on Earth's forest types (boreal taiga, temperate broadleaf,
// temperate rainforest, Mediterranean, tropical rain and dry forest,
// savanna, mangrove, desert, tundra). H: mature height in blocks (2 m);
// trees run a little taller than on Earth in the lighter gravity.
export const SPECIES = [
  // boreal taiga
  { name: 'Spruce', T: [-12, 7], M: [0.35, 1], ground: [DIRT], density: 0.8, grow: 0.04, seed: 0.08, kind: 'spruce', H: 13, bark: 0x5a4233, leaf: 0x24492f },
  { name: 'Fir', T: [-8, 9], M: [0.5, 1], ground: [DIRT], density: 0.6, grow: 0.04, seed: 0.07, kind: 'fir', H: 14, bark: 0x6a5a4e, leaf: 0x2a5236 },
  { name: 'Larch', T: [-16, 3], M: [0.3, 1], ground: [DIRT], density: 0.5, grow: 0.05, seed: 0.07, kind: 'larch', H: 11, bark: 0x6e4a34, leaf: 0x6f9a3e, deciduous: true },
  { name: 'Birch', T: [-10, 13], M: [0.35, 1], ground: [DIRT], density: 0.45, grow: 0.08, seed: 0.1, kind: 'birch', H: 9, bark: 0xd8d2c4, leaf: 0x6e9e3a, deciduous: true },
  // temperate broadleaf
  { name: 'Oak', T: [5, 19], M: [0.45, 1], ground: [DIRT], density: 0.7, grow: 0.04, seed: 0.06, kind: 'broadleaf', H: 11, bark: 0x5e4a3c, leaf: 0x3f7a2a, deciduous: true },
  { name: 'Beech', T: [5, 15], M: [0.55, 1], ground: [DIRT], density: 0.6, grow: 0.04, seed: 0.06, kind: 'beech', H: 13, bark: 0x8a8578, leaf: 0x4a8a2c, deciduous: true },
  { name: 'Maple', T: [3, 16], M: [0.5, 1], ground: [DIRT], density: 0.45, grow: 0.05, seed: 0.08, kind: 'maple', H: 11, bark: 0x6a5a4a, leaf: 0x4a8430, deciduous: true },
  { name: 'Willow', T: [2, 22], M: [0.78, 1], ground: [DIRT], density: 0.25, grow: 0.07, seed: 0.05, kind: 'willow', H: 8, bark: 0x5c4c3c, leaf: 0x7a9a48, deciduous: true },
  // temperate rainforest
  { name: 'Redwood', T: [8, 17], M: [0.8, 1], ground: [DIRT], density: 0.5, grow: 0.03, seed: 0.04, kind: 'redwood', H: 26, bark: 0x7a3e26, leaf: 0x2c5a32 },
  // Mediterranean and dry woodland
  { name: 'Pine', T: [-6, 21], M: [0.25, 0.8], ground: [DIRT, SAND], density: 0.6, grow: 0.05, seed: 0.08, kind: 'pine', H: 12, bark: 0x7a5236, leaf: 0x34603a },
  { name: 'Cypress', T: [11, 22], M: [0.2, 0.55], ground: [DIRT], density: 0.3, grow: 0.04, seed: 0.05, kind: 'cypress', H: 10, bark: 0x6a5040, leaf: 0x2e4f30 },
  { name: 'Olive', T: [13, 23], M: [0.2, 0.5], ground: [DIRT], density: 0.45, grow: 0.03, seed: 0.05, kind: 'olive', H: 4.5, bark: 0x6e665a, leaf: 0x7f8f5e },
  { name: 'Juniper', T: [-5, 18], M: [0.13, 0.4], ground: [DIRT, SAND], density: 0.35, grow: 0.03, seed: 0.05, kind: 'juniper', H: 3, bark: 0x6a5040, leaf: 0x4a6a48 },
  // tropical rainforest
  { name: 'Jungle tree', T: [19, 40], M: [0.65, 1], ground: [DIRT], density: 0.9, grow: 0.07, seed: 0.1, kind: 'jungle', H: 16, bark: 0x7a6a58, leaf: 0x2a7a2a },
  { name: 'Emergent', T: [21, 40], M: [0.75, 1], ground: [DIRT], density: 0.25, grow: 0.04, seed: 0.04, kind: 'emergent', H: 28, bark: 0x9a8e7a, leaf: 0x357f2e },
  { name: 'Tree fern', T: [14, 32], M: [0.75, 1], ground: [DIRT], density: 0.4, grow: 0.08, seed: 0.08, kind: 'treefern', H: 4, bark: 0x4a3a2c, leaf: 0x4f9a36 },
  // tropical dry forest and savanna
  { name: 'Acacia', T: [18, 40], M: [0.25, 0.62], ground: [DIRT], density: 0.22, grow: 0.05, seed: 0.05, kind: 'acacia', H: 6, bark: 0x5d4a3a, leaf: 0x7a8f2e },
  { name: 'Baobab', T: [21, 40], M: [0.22, 0.5], ground: [DIRT], density: 0.06, grow: 0.02, seed: 0.02, kind: 'baobab', H: 11, bark: 0x8a7a6a, leaf: 0x6a8a3a, deciduous: true },
  // coasts
  { name: 'Mangrove', T: [21, 40], M: [0.5, 1], ground: [SAND], density: 0.4, grow: 0.06, seed: 0.07, kind: 'mangrove', H: 6, bark: 0x5a4a3c, leaf: 0x2f6a2c, coast: true },
  { name: 'Palm', T: [20, 40], M: [0.25, 1], ground: [SAND], density: 0.35, grow: 0.06, seed: 0.06, kind: 'palm', H: 9, bark: 0x8a7a62, leaf: 0x3d8f3a },
  // deserts, scrub, tundra
  { name: 'Cactus', T: [13, 45], M: [0, 0.3], ground: [SAND, DIRT], density: 0.1, grow: 0.03, seed: 0.04, kind: 'cactus', H: 3, bark: 0x5c8a48, leaf: 0x4c8a3a },
  { name: 'Shrub', T: [-8, 33], M: [0.15, 1], ground: [DIRT], density: 0.3, grow: 0.12, seed: 0.12, kind: 'shrub', H: 1, bark: 0x5a4636, leaf: 0x5d7d3a },
  { name: 'Dwarf willow', T: [-22, -4], M: [0.2, 1], ground: [DIRT, SAND], density: 0.5, grow: 0.06, seed: 0.1, kind: 'dwarf', H: 0.35, bark: 0x5a4636, leaf: 0x6f7f40, deciduous: true },
];
// The globe is still a small scale model, so trees are drawn at 40% of
// their real height until the world gets its full size.
export const TREE_SCALE = 0.4;
for (const s of SPECIES) if (s.H > 2) s.H *= TREE_SCALE;

export function fitness(sp, T, M) {
  const dT = T < sp.T[0] ? sp.T[0] - T : T > sp.T[1] ? T - sp.T[1] : 0;
  const dM = M < sp.M[0] ? sp.M[0] - M : M > sp.M[1] ? M - sp.M[1] : 0;
  return Math.max(0, 1 - dT / 5 - dM / 0.12);
}

const MAXP = 14000;
const C_TRUNK = new THREE.Color(0x5a3d24), C_DEAD = new THREE.Color(0x6b5a45), C_BURNT = new THREE.Color(0x1d1712);
const C_AUTUMN = new THREE.Color(0xc8692a), C_SNOW = new THREE.Color(0xeef2f8), C_FIRE = new THREE.Color(0x8a3010);

export class Flora {
  constructor(world, group) {
    this.world = world;
    this.cell = new Int32Array(MAXP);
    this.sp = new Uint8Array(MAXP);
    this.age = new Float32Array(MAXP);
    this.health = new Float32Array(MAXP);
    this.fire = new Float32Array(MAXP);
    this.dead = new Float32Array(MAXP);   // >0: dead for this many days
    this.burnt = new Uint8Array(MAXP);
    this.lat = new Float32Array(MAXP); this.lon = new Float32Array(MAXP);
    this.elev = new Float32Array(MAXP); this.moist = new Float32Array(MAXP);
    this.yaw = new Float32Array(MAXP);
    this.alive = new Uint8Array(MAXP);
    this.count = 0; this.free = []; this.population = 0;
    this.map = new Map(); // block index -> plant id
    this.leafColors = SPECIES.map((s) => new THREE.Color(s.leaf));
    this.realAcc = 0; this.hourAcc = 0;

    // grown models: per species, a few variants, each near and far
    this.wind = createWind();
    this.barkMat = barkMaterial(this.wind);
    this.leafMat = leafMaterial(this.wind);
    this.leafDepth = leafDepthMaterial();
    this.materials = [this.barkMat, this.leafMat];
    this.batches = SPECIES.map((sp, s) => Array.from({ length: VARIANTS }, (_, v) => {
      const lods = {};
      for (const lod of ['near', 'far']) {
        const g = growPlant(sp.kind, sp.H, 1000 + s * 97 + v * 13, lod === 'far');
        lods[lod] = {
          bark: new Batch(g.bark, this.barkMat, group),
          leaf: g.leaf ? new Batch(g.leaf, this.leafMat, group, this.leafDepth) : null,
        };
      }
      return lods;
    }));
    this.barkColors = SPECIES.map((s) => new THREE.Color(s.bark));
    this.viewPos = new THREE.Vector3(0, 0, 1e6);    this.flames = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.35, 0.6, 0.35).translate(0, 0.3, 0),
      new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      2000,
    );
    this.flames.count = 0; this.flames.frustumCulled = false;
    group.add(this.flames);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._n = new THREE.Vector3();
    this._c = new THREE.Color(); this._up = new THREE.Vector3(0, 1, 0);
    this.xyz = [0, 0, 0];
  }

  // A free spot to grow in a direction, or null.
  findSpot(nx, ny, nz) {
    const w = this.world;
    const s = w.surfaceAt(nx, ny, nz);
    if (!s) return null;
    const cell = s.ground - w.downDeltaI(s.ground);
    if (w.vox[cell] !== AIR || w.radiusI(cell) < w.seaR + 0.5) return null;
    return { ground: s.ground, cell, mat: s.mat };
  }

  climateOf(cell) {
    const w = this.world, p = w.place(...w.xyz(cell, this.xyz));
    return { lat: p.lat, lon: p.lon, elev: p.elev - 0.5, moist: p.moist };
  }

  add(cell, sp, age) {
    if (this.map.has(cell)) return -1;
    // a big tree needs room for its crown, more the taller it grows
    if (SPECIES[sp].H >= 2.5) {
      const w = this.world, N = w.N;
      w.xyz(cell, this.xyz);
      const [x0, y0, z0] = this.xyz;
      const rr = Math.max(1.5, SPECIES[sp].H * 0.16), ri = Math.ceil(rr);
      for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
        const o = this.map.get(x0 + dx + N * (y0 + dy + N * (z0 + dz)));
        if (o !== undefined && SPECIES[this.sp[o]].H >= 2.5) return -1;
      }
    }
    let id;
    if (this.free.length) id = this.free.pop();
    else if (this.count < MAXP) id = this.count++;
    else return -1;
    const cl = this.climateOf(cell);
    this.cell[id] = cell; this.sp[id] = sp; this.age[id] = age; this.health[id] = 1;
    this.fire[id] = 0; this.dead[id] = 0; this.burnt[id] = 0;
    this.lat[id] = cl.lat; this.lon[id] = cl.lon; this.elev[id] = cl.elev; this.moist[id] = cl.moist;
    this.yaw[id] = Math.random() * Math.PI * 2;
    this.alive[id] = 1;
    this.map.set(cell, id);
    this.population++;
    return id;
  }

  remove(id) {
    if (!this.alive[id]) return;
    this.alive[id] = 0;
    this.map.delete(this.cell[id]);
    this.free.push(id);
    this.population--;
  }

  // Best species for a spot, weighted by chance; or -1.
  chooseSpecies(T, M, groundMat) {
    let total = 0;
    const w = [];
    for (let s = 0; s < SPECIES.length; s++) {
      const sp = SPECIES[s];
      const f = sp.ground.includes(groundMat) ? fitness(sp, T, M) : 0;
      const v = f > 0.6 ? f * sp.density : 0;
      w.push(v); total += v;
    }
    if (total <= 0) return -1;
    let r = Math.random() * total;
    for (let s = 0; s < w.length; s++) { r -= w[s]; if (r <= 0) return s; }
    return w.length - 1;
  }

  // Cover the new planet with plants.
  seed(clim) {
    const w = this.world;
    const tries = Math.round(4 * Math.PI * w.R * w.R * 2.2);
    const mean = { decl: 0, offset: clim.offset, lapse: clim.lapse };
    for (let t = 0; t < tries; t++) {
      const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
      const spot = this.findSpot(rr * Math.cos(a), z, rr * Math.sin(a));
      if (!spot) continue;
      const cl = this.climateOf(spot.cell);
      const T = temperature(cl.lat, cl.elev, cl.moist, mean), M = clamp(cl.moist + clim.humid, 0, 1);
      const s = this.chooseSpecies(T, M, spot.mat);
      if (s < 0) continue;
      if (Math.random() < SPECIES[s].density * fitness(SPECIES[s], T, M)) this.add(spot.cell, s, 0.3 + Math.random() * 0.7);
    }
  }

  ignite(id) { if (this.alive[id] && !this.dead[id] && !this.fire[id]) this.fire[id] = 0.0001; }

  // Plants within a radius of a block position.
  forEachNear(x, y, z, rad, fn) {
    const w = this.world, N = w.N, ri = Math.ceil(rad), r2 = rad * rad;
    for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (!w.inb(X, Y, Z)) continue;
      const id = this.map.get(X + N * (Y + N * Z));
      if (id !== undefined) fn(id);
    }
  }

  update(dt, dtH, clim, weather) {
    this.realAcc += dt; this.hourAcc += dtH;
    if (this.realAcc < 0.25) return;
    this.realAcc = 0;
    const hours = this.hourAcc; this.hourAcc = 0;
    if (hours > 0) this.tick(hours / 24, clim, weather);
    this.render(clim, weather);
  }

  tick(days, clim, weather) {
    const w = this.world, vox = w.vox;
    const mean = { decl: 0, offset: clim.offset, lapse: clim.lapse };
    for (let id = 0; id < this.count; id++) {
      if (!this.alive[id]) continue;
      const c = this.cell[id], sp = SPECIES[this.sp[id]];
      if (vox[c] !== AIR || !sp.ground.includes(vox[c + w.downDeltaI(c)])) { this.remove(id); continue; }
      if (this.dead[id] > 0) {
        this.dead[id] += days;
        if (this.dead[id] > 4) this.remove(id);
        continue;
      }
      const M = clamp(this.moist[id] + clim.humid, 0, 1);
      const T = temperature(this.lat[id], this.elev[id], this.moist[id], mean);
      const f = fitness(sp, T, M);
      const wc = weather.cellAt(this.lat[id], this.lon[id]);

      if (this.fire[id] > 0) {
        this.fire[id] += days;
        if (weather.precip[wc] > 0.004 && Math.random() < 0.6) { this.fire[id] = 0; }
        else {
          const dry = clamp(1.1 - M + (weather.T[wc] - 10) / 40, 0.1, 1);
          const p = Math.min(1, days * 14 * dry);
          w.xyz(c, this.xyz);
          this.forEachNear(this.xyz[0], this.xyz[1], this.xyz[2], 2.3, (o) => { if (o !== id && Math.random() < p) this.ignite(o); });
          if (this.fire[id] > 0.25) { this.dead[id] = 0.001; this.burnt[id] = 1; this.fire[id] = 0; continue; }
        }
      }

      this.health[id] = Math.min(1, this.health[id] + (f - 0.3) * days * 0.6);
      if (this.health[id] <= 0) { this.dead[id] = 0.001; continue; }
      this.age[id] = Math.min(1, this.age[id] + sp.grow * days * (0.3 + f));
      if (this.age[id] > 0.6 && f > 0.45 && Math.random() < sp.seed * days * f * 3) this.spread(id, clim);
    }
    // new plants arrive on bare ground from far away (wind, birds)
    const tries = Math.min(80, Math.round(days * 60));
    for (let t = 0; t < tries; t++) {
      const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
      const spot = this.findSpot(rr * Math.cos(a), z, rr * Math.sin(a));
      if (!spot) continue;
      const cl = this.climateOf(spot.cell);
      const T = temperature(cl.lat, cl.elev, cl.moist, mean), M = clamp(cl.moist + clim.humid, 0, 1);
      const s = this.chooseSpecies(T, M, spot.mat);
      if (s >= 0 && Math.random() < 0.3) this.add(spot.cell, s, 0.05);
    }
  }

  spread(id, clim) {
    const w = this.world;
    w.xyz(this.cell[id], this.xyz);
    const p = w.place(this.xyz[0], this.xyz[1], this.xyz[2]);
    const n = this._n.set(p.nx, p.ny, p.nz);
    const t = new THREE.Vector3().randomDirection().cross(n).normalize();
    const dist = 1.5 + Math.random() * 5;
    const d = n.clone().multiplyScalar(p.r).addScaledVector(t, dist).normalize();
    const spot = this.findSpot(d.x, d.y, d.z);
    if (!spot || this.map.has(spot.cell)) return;
    const sp = SPECIES[this.sp[id]];
    if (!sp.ground.includes(spot.mat)) return;
    // keep a little room between plants
    for (const o of [1, -1, w.N, -w.N, w.N * w.N, -w.N * w.N]) if (this.map.has(spot.cell + o) && Math.random() < 0.6) return;
    this.add(spot.cell, this.sp[id], 0.05);
  }

  render(clim, weather) {
    const w = this.world;
    for (const sp of this.batches) for (const v of sp) for (const lod of ['near', 'far']) {
      v[lod].bark.begin(); if (v[lod].leaf) v[lod].leaf.begin();
    }
    let fl = 0;
    const M4 = this._m, q = this._q, q2 = this._q2, P = this._p, S = this._s, n = this._n, col = this._c;
    for (let id = 0; id < this.count; id++) {
      if (!this.alive[id]) continue;
      const sp = SPECIES[this.sp[id]];
      const cell = this.cell[id];
      w.xyz(cell, this.xyz);
      const c = w.c, x = this.xyz[0] + 0.5 - c, y = this.xyz[1] + 0.5 - c, z = this.xyz[2] + 0.5 - c;
      const r = Math.hypot(x, y, z);
      n.set(x / r, y / r, z / r);
      // stand on the smooth ground surface below, sunk a little into it
      w.surfacePoint(cell + w.downDeltaI(cell), cell, P);
      P.addScaledVector(n, -0.1 * sp.H / 4);
      q.setFromUnitVectors(this._up, n);
      q2.setFromAxisAngle(this._up, this.yaw[id]);
      q.multiply(q2);
      const dead = this.dead[id];
      let s = (0.25 + 0.75 * this.age[id]) * (0.85 + ((id * 7919) % 100) / 330);
      if (dead > 0) s *= Math.max(0.25, 1 - dead / 4);
      S.setScalar(s);
      M4.compose(P, q, S);
      // beyond the horizon (behind the ground's own plane as seen from you): skip
      const vx = this.viewPos.x - P.x, vy = this.viewPos.y - P.y, vz = this.viewPos.z - P.z;
      const facing = vx * n.x + vy * n.y + vz * n.z;
      if (facing < -2) continue;
      const lod = vx * vx + vy * vy + vz * vz < NEAR * NEAR ? 'near' : 'far';
      const b = this.batches[this.sp[id]][id % VARIANTS][lod];
      b.bark.push(M4, this.burnt[id] ? C_BURNT : dead > 0 ? C_DEAD : this.barkColors[this.sp[id]]);

      // leaf colour from the current weather and season
      const wc = weather.cellAt(this.lat[id], this.lon[id]);
      const Tn = temperature(this.lat[id], this.elev[id], this.moist[id], clim);
      let bare = false;
      col.copy(this.leafColors[this.sp[id]]);
      if (dead > 0) { if (this.burnt[id]) bare = true; else col.copy(C_DEAD); }
      else if (this.fire[id] > 0) col.copy(C_FIRE);
      else {
        if (sp.deciduous) {
          if (Tn < -1) bare = true;
          else if (Tn < 9) col.lerp(C_AUTUMN, clamp((9 - Tn) / 9, 0, 1));
        }
        if (!bare && weather.snow[wc] > 0.25 && Tn < 1) col.lerp(C_SNOW, 0.55);
      }
      if (b.leaf && !bare) b.leaf.push(M4, col);

      if (this.fire[id] > 0 && fl < 2000) {
        S.setScalar(s * (0.8 + Math.random() * 0.6) * Math.max(1, sp.H / 1.5));
        M4.compose(P, q, S);
        this.flames.setMatrixAt(fl++, M4);
      }
    }
    for (const sp of this.batches) for (const v of sp) for (const lod of ['near', 'far']) {
      v[lod].bark.end(); if (v[lod].leaf) v[lod].leaf.end();
    }
    this.flames.count = fl;
    this.flames.instanceMatrix.needsUpdate = true;
    this.burning = fl;
  }
}