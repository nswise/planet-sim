// Physics.
//  - Blocks: sand and gravel fall and roll down slopes, soil falls straight
//    down, water runs downhill and spreads to find lower ground. Only blocks
//    near a recent change are checked, so a still planet costs nothing.
//  - The sea refills any hole dug below sea level that touches it.
//  - Water above sea level (rain puddles, streams, lakes) slowly evaporates.
//  - Debris: flying chunks that fall toward the centre and land as blocks.
//  - Meteors: fall from space, blast a crater and throw debris.

import * as THREE from 'three';
import { AIR, STONE, GRAVEL, WATER, CORE, MATS } from './materials.js';
import { clamp } from './climate.js';
import { G_BLOCKS } from './environment.js';

class IndexSet {
  constructor() { this.a = []; this.m = new Map(); }
  get size() { return this.a.length; }
  add(i) { if (this.m.has(i)) return; this.m.set(i, this.a.length); this.a.push(i); }
  delete(i) {
    const p = this.m.get(i);
    if (p === undefined) return;
    const last = this.a.pop();
    if (p < this.a.length) { this.a[p] = last; this.m.set(last, p); }
    this.m.delete(i);
  }
  random() { return this.a[(Math.random() * this.a.length) | 0]; }
}

const MAX_DEBRIS = 1500;
const STEP = 1 / 30; // block physics runs 30 times a second

export class Physics {
  constructor(world, group) {
    this.world = world;
    this.inQ = new Uint8Array(world.N ** 3);
    this.next = [];
    this.free = new IndexSet();
    this.acc = 0;
    this.budget = 30000;
    this.active = 0;
    const N = world.N;
    this.OFF = [1, -1, N, -N, N * N, -N * N];
    this._q = new Int32Array(128); this._root = new Int32Array(128); this._depth = new Uint8Array(128);
    this._seen = new Set();
    world.listeners.push((i, old, m, x, y, z) => this.onSet(i, old, m, x, y, z));

    // debris
    this.debris = [];
    this.debrisMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.7, 0.7, 0.7),
      new THREE.MeshLambertMaterial(),
      MAX_DEBRIS,
    );
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    group.add(this.debrisMesh);
    this.matColors = MATS.map((m) => new THREE.Color(m.color));

    // meteors
    this.meteors = [];
    this.group = group;
    this.glowTex = makeGlowTexture();
    this._m = new THREE.Matrix4(); this._q4 = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  onSet(i, old, m, x, y, z) {
    this.wakeAround(x, y, z);
    if (old === WATER) this.free.delete(i);
    if (m === WATER && this.world.radius(x, y, z) >= this.world.seaR + 0.5) this.free.add(i);
  }

  // Right after generation: let every loose block find its rest, so the
  // terrain is stable before plants grow and nothing collapses later.
  settle(maxSteps = 800) {
    const vox = this.world.vox;
    for (let i = 0; i < vox.length; i++) if (MATS[vox[i]].falls) this.wake(i);
    const keep = this.budget;
    this.budget = 1e9;
    let s = 0;
    while (this.next.length && s < maxSteps) { this.stepBlocks(); s++; }
    this.budget = keep;
    return s;
  }

  wake(i) { if (!this.inQ[i]) { this.inQ[i] = 1; this.next.push(i); } }
  wakeAround(x, y, z) {
    const w = this.world, N = w.N;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (X < 0 || Y < 0 || Z < 0 || X >= N || Y >= N || Z >= N) continue;
      this.wake(X + N * (Y + N * Z));
    }
  }

  update(dt, dtH, weather) {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 2) { this.acc -= STEP; steps++; this.stepBlocks(); }
    if (this.acc > STEP * 4) this.acc = 0;
    this.updateDebris(dt);
    this.updateMeteors(dt);
    this.evaporate(dtH, weather);
  }

  stepBlocks() {
    const cur = this.next;
    this.next = [];
    const lim = Math.min(cur.length, this.budget);
    for (let k = 0; k < lim; k++) {
      const i = cur[k];
      this.inQ[i] = 0;
      this.updateCell(i);
    }
    for (let k = lim; k < cur.length; k++) this.next.push(cur[k]);
    this.active = cur.length;
  }

  updateCell(i) {
    const w = this.world, vox = w.vox, N = w.N, m = vox[i];
    const x = i % N, y = ((i / N) | 0) % N, z = (i / (N * N)) | 0;
    if (m === AIR) {
      // the sea pours into holes below sea level
      if (w.radius(x, y, z) < w.seaR + 0.5) {
        const O = this.OFF;
        for (let f = 0; f < 6; f++) if (vox[i + O[f]] === WATER) { w.set(i, WATER); return; }
      }
      return;
    }
    if (m === WATER) { this.flow(i, x, y, z); return; }
    const mat = MATS[m];
    if (mat.falls) this.fall(i, x, y, z, m, mat.slides);
  }

  fall(i, x, y, z, m, slides) {
    const w = this.world, vox = w.vox, N = w.N;
    const d = w.downDelta(x, y, z);
    const below = vox[i + d];
    if (below === AIR || below === WATER) { w.set(i, below); w.set(i + d, m); return; }
    if (!slides) return;
    const ad = Math.abs(d);
    const perps = ad === 1 ? [N, -N, N * N, -N * N] : ad === N ? [1, -1, N * N, -N * N] : [1, -1, N, -N];
    const start = (Math.random() * 4) | 0;
    const r = w.radius(x, y, z);
    for (let k = 0; k < 4; k++) {
      const p = perps[(start + k) & 3];
      const s = vox[i + p], sd = vox[i + p + d];
      if ((s === AIR || s === WATER) && (sd === AIR || sd === WATER) && w.radiusI(i + p + d) < r - 0.3) {
        w.set(i, sd);
        w.set(i + p + d, m);
        return;
      }
    }
  }

  flow(i, x, y, z) {
    const w = this.world, vox = w.vox;
    const r = w.radius(x, y, z);
    if (r < w.seaR + 0.5) return; // sea water stays put
    const O = this.OFF;
    // reaching the sea: the water joins it
    if (r < w.seaR + 1.6) {
      for (let f = 0; f < 6; f++) {
        const j = i + O[f];
        if (vox[j] === WATER && w.radiusI(j) < w.seaR + 0.5) { w.set(i, AIR); return; }
      }
    }
    let best = -1, bestR = r - 0.25;
    for (let f = 0; f < 6; f++) {
      const j = i + O[f];
      if (vox[j] !== AIR) continue;
      const rj = w.radiusI(j);
      if (rj < bestR) { bestR = rj; best = j; }
    }
    if (best < 0) best = this.findDrop(i, r);
    if (best >= 0) { w.set(i, AIR); w.set(best, WATER); }
  }

  // Look a few blocks sideways for somewhere lower to run to, and jump
  // straight there. The target is always lower than where the water is,
  // so water can never bounce back and forth.
  findDrop(i, r) {
    const w = this.world, vox = w.vox, O = this.OFF;
    const q = this._q, root = this._root, depth = this._depth, seen = this._seen;
    seen.clear(); seen.add(i);
    let head = 0, tail = 0;
    const st = (Math.random() * 6) | 0;
    for (let k = 0; k < 6; k++) {
      const j = i + O[(st + k) % 6];
      if (vox[j] !== AIR) continue;
      seen.add(j);
      if (w.radiusI(j) <= r + 0.35) { q[tail] = j; root[tail] = j; depth[tail] = 1; tail++; }
    }
    while (head < tail) {
      const c = q[head], dp = depth[head]; head++;
      const rc = w.radiusI(c);
      if (rc < r - 0.25) return c;
      for (let k = 0; k < 6; k++) {
        const j = c + O[(st + k) % 6];
        if (seen.has(j)) continue;
        seen.add(j);
        if (vox[j] !== AIR) continue;
        const rj = w.radiusI(j);
        if (rj < rc - 0.25 && rj < r - 0.1) return j;
        if (dp < 6 && rj <= r + 0.35 && tail < 120) { q[tail] = j; depth[tail] = dp + 1; tail++; }
      }
    }
    return -1;
  }

  evaporate(dtH, weather) {
    const n = this.free.size;
    if (!n || dtH <= 0) return;
    const w = this.world, vox = w.vox;
    const samples = Math.min(n, 300), scale = n / samples;
    for (let s = 0; s < samples; s++) {
      const i = this.free.random();
      if (vox[i] !== WATER) { this.free.delete(i); continue; }
      if (vox[i - w.downDeltaI(i)] !== AIR) continue; // only the top of the water
      const pl = w.place(...w.xyz(i, [0, 0, 0]));
      const c = weather.cellAt(pl.lat, pl.lon);
      const T = weather.T[c], pr = weather.precip[c];
      const p = 0.02 * dtH * scale * clamp((T + 5) / 25, 0, 1.5) * (pr > 0.004 ? 0.05 : 1);
      if (Math.random() < p) w.set(i, AIR);
    }
  }

  // ---------------- debris ----------------
  spawnDebris(x, y, z, vx, vy, vz, m) {
    if (this.debris.length >= MAX_DEBRIS) return;
    this.debris.push({ x, y, z, vx, vy, vz, m, life: 0, last: -1, rx: Math.random() * 6, ry: Math.random() * 6 });
  }

  updateDebris(dt) {
    const w = this.world, N = w.N, c = w.c, vox = w.vox;
    const g = G_BLOCKS; // flying rocks fall at the moon's real gravity
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const d = this.debris[k];
      d.life += dt;
      let r = Math.hypot(d.x, d.y, d.z);
      d.vx -= (d.x / r) * g * dt; d.vy -= (d.y / r) * g * dt; d.vz -= (d.z / r) * g * dt;
      const sp = Math.hypot(d.vx, d.vy, d.vz);
      const steps = Math.max(1, Math.ceil((sp * dt) / 0.5));
      let gone = false;
      for (let s = 0; s < steps && !gone; s++) {
        d.x += (d.vx * dt) / steps; d.y += (d.vy * dt) / steps; d.z += (d.vz * dt) / steps;
        const X = Math.floor(d.x + c), Y = Math.floor(d.y + c), Z = Math.floor(d.z + c);
        if (X < 0 || Y < 0 || Z < 0 || X >= N || Y >= N || Z >= N) continue;
        const i = X + N * (Y + N * Z);
        const m = vox[i];
        if (m === WATER && d.m !== WATER) { d.vx *= 0.85; d.vy *= 0.85; d.vz *= 0.85; }
        if (m !== AIR && !(m === WATER && d.m !== WATER)) {
          if (d.last >= 0 && (vox[d.last] === AIR || vox[d.last] === WATER)) w.set(d.last, d.m);
          gone = true;
        } else d.last = i;
      }
      if (gone || d.life > 10) this.debris.splice(k, 1);
    }
    const mesh = this.debrisMesh, M = this._m, q = this._q4, v = this._v, s = this._s;
    s.set(1, 1, 1);
    for (let k = 0; k < this.debris.length; k++) {
      const d = this.debris[k];
      q.setFromEuler(new THREE.Euler(d.rx + d.life * 4, d.ry + d.life * 3, 0));
      v.set(d.x, d.y, d.z);
      M.compose(v, q, s);
      mesh.setMatrixAt(k, M);
      mesh.setColorAt(k, this.matColors[d.m]);
    }
    mesh.count = this.debris.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // ---------------- meteors ----------------
  launchMeteor(tx, ty, tz, size) {
    const target = new THREE.Vector3(tx, ty, tz);
    const n = target.clone().normalize();
    const side = new THREE.Vector3().randomDirection().cross(n).normalize();
    const start = n.clone().multiplyScalar(this.world.R * 2.6).addScaledVector(side, this.world.R * 0.9);
    const vel = target.clone().sub(start).normalize().multiplyScalar(75 * this.world.k);
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.35 + size * 0.18, 1),
      new THREE.MeshBasicMaterial({ color: 0xffc27a }),
    );
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0xff7a2a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    glow.scale.setScalar(3 + size * 1.5);
    rock.add(glow);
    rock.position.copy(start);
    this.group.add(rock);
    this.meteors.push({ pos: start, vel, size, mesh: rock, target, life: 0 });
  }

  updateMeteors(dt) {
    const w = this.world, N = w.N, c = w.c;
    for (let k = this.meteors.length - 1; k >= 0; k--) {
      const m = this.meteors[k];
      m.life += dt;
      const steps = Math.max(1, Math.ceil((m.vel.length() * dt) / 0.5));
      let hit = false;
      for (let s = 0; s < steps && !hit; s++) {
        m.pos.addScaledVector(m.vel, dt / steps);
        const X = Math.floor(m.pos.x + c), Y = Math.floor(m.pos.y + c), Z = Math.floor(m.pos.z + c);
        if (X >= 0 && Y >= 0 && Z >= 0 && X < N && Y < N && Z < N && w.vox[X + N * (Y + N * Z)] !== AIR) hit = true;
        if (m.pos.distanceTo(m.target) < 0.6) hit = true;
      }
      m.mesh.position.copy(m.pos);
      if (hit || m.life > 6) {
        this.group.remove(m.mesh);
        m.mesh.geometry.dispose(); m.mesh.material.dispose();
        m.mesh.children[0].material.dispose();
        this.meteors.splice(k, 1);
        if (hit) this.explode(m.pos.x, m.pos.y, m.pos.z, 1.6 + m.size * 1.1);
      }
    }
  }

  explode(px, py, pz, rad) {
    const w = this.world, N = w.N, c = w.c, vox = w.vox;
    const cx = Math.floor(px + c), cy = Math.floor(py + c), cz = Math.floor(pz + c);
    const ri = Math.ceil(rad), R2 = rad * rad;
    const up = new THREE.Vector3(px, py, pz).normalize();
    for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > R2) continue;
      const X = cx + dx, Y = cy + dy, Z = cz + dz;
      if (!w.inb(X, Y, Z)) continue;
      const i = X + N * (Y + N * Z);
      const m = vox[i];
      if (m === AIR || m === CORE) continue;
      const throwIt = m === WATER ? Math.random() < 0.12 : Math.random() < 0.35;
      if (throwIt) {
        const l = Math.sqrt(d2) || 1;
        const speed = (10 + Math.random() * 14) * w.k;
        const ox = dx / l, oy = dy / l, oz = dz / l;
        this.spawnDebris(
          X + 0.5 - c, Y + 0.5 - c, Z + 0.5 - c,
          (ox * 0.55 + up.x) * speed, (oy * 0.55 + up.y) * speed, (oz * 0.55 + up.z) * speed,
          m === STONE ? GRAVEL : m,
        );
      }
      w.set(i, AIR);
    }
    if (this.onExplode) this.onExplode(px, py, pz, rad);
  }
}

export function makeGlowTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
