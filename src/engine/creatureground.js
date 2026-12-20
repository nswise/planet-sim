// COMBAT (slice 1): creatures stand on the REAL ground, the one the player walks
// on: dug holes, mounds, placed structures, not the analytic height map that
// ignores every edit. A creature over a hole falls in under gravity
// (physics.js gravityAt) and cannot climb a ledge higher than its step
// (combatmath.js BODIES: a wolf 0.6 m, a troll 1.2 m), so pit traps hold.
// Blows and Verses knock bodies back here (a skid on the feet, or a throw
// through the air), and creatures give way to the player instead of running
// through you.
//
// How the floor is found: a ray straight down through the ground chunks near
// the player (the same meshes and the same bucketed raycaster as the walk,
// walkcast.js WalkRay), from a little above the highest ledge the creature could
// step onto. Far from the player (no near chunks there) it falls back to the
// analytic height. Cost is kept down by rate: creatures within NEAR_M look every
// time they have moved 5 cm (or every 0.3 s standing, to notice a hole dug
// under them); out to MID_M every 12 cm moved (or every second standing);
// beyond that the analytic height. A body that slipped a few cm into a wall
// between two looks may still step back out (the un-stick rule in move()).
//
// No three.js here (node tests drive it with a stand-in floor): main.js's WalkRay
// and lod.js's NEAR_LEVEL come in through combat.js.

import { gravityAt } from './physics.js';
import { stepOf, verticalStep, KNOCK, FALL, massOf } from './combatmath.js';

export const NEAR_M = 45, MID_M = 100;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const HIGH = 1.2;          // m above the top step the floor ray starts (a ledge just over it reads as a wall)
const EYE_H = 1.7;         // the player's eye above the feet (collision.js EYE_H)
const PLAYER_R = 0.42;     // collision.js PLAYER_R
const SLOPE_MAX = 1.35;    // rise over run a creature walks up on the height map (creatures.js's old rule, ~53 deg)
const MIN_UP_DOT = 0.56;   // a ground face steeper than this (cos ~56 deg) is a cliff (main.js MIN_WALK_UP_DOT)

export class CreatureGround {
  // o: { R (moon radius), heightAt(ux, uy, uz) -> m above R (analytic), ray (a WalkRay),
  //   terrain (for .shown chunks), nearLevel, worldObjects, floorFn (tests: (x, y, z, feetR, a) -> floor radius | null | undefined) }
  constructor(o = {}) {
    this.R = o.R || 3390000;
    this.heightAt = o.heightAt || (() => 0);
    this.ray = o.ray || null;
    this.terrain = o.terrain || null;
    this.nearLevel = o.nearLevel ?? 3;
    this.worldObjects = o.worldObjects || null;
    this.floorFn = o.floorFn || null;
    this.onLand = null;                       // (agent, v m/s) => void
    this.eye = { x: 0, y: 0, z: 0 }; this.U = { x: 0, y: 1, z: 0 };
    this.frame = 0; this.now = 0;
    this.chunks = [];                         // near ground chunks: { mesh list, x0 y0 z0 s } relative to the eye
    this._chunkN = 0;
    this._meshes = [];                        // meshes along one ray (reused)
    this.structs = []; this._structT = -1;
    this.stats = { rays: 0, rays2: 0, frameRays: 0, ms: 0, unstick: 0 };
    this._o = { x: 0, y: 0, z: 0 }; this._d = { x: 0, y: 0, z: 0 };
    this.enabled = true;
    this.lastUpDot = 1;                       // the up-share of the last floor face found (1: flat or unknown)
  }

  // Once a frame, before the creatures move: where the player is, which chunks are near.
  beginFrame(eye, U, dt) {
    this.eye.x = eye.x; this.eye.y = eye.y; this.eye.z = eye.z;
    if (U) { this.U.x = U.x; this.U.y = U.y; this.U.z = U.z; }
    this.frame++; this.now += dt || 0;
    this.stats.frameRays = 0;
    this._gatherChunks();
    if (this.now - this._structT > 0.5) { this._structT = this.now; this._gatherStructs(); }
  }

  _gatherChunks() {
    this._chunkN = 0;
    const t = this.terrain;
    if (!t || !t.shown || this.floorFn) return;
    for (const n of t.shown) {
      if (n.l > this.nearLevel || !n.group || !n.group.visible) continue;
      const g = n.group.position, s = n.size;
      if (g.x > MID_M || g.x + s < -MID_M || g.y > MID_M || g.y + s < -MID_M || g.z > MID_M || g.z + s < -MID_M) continue;
      let c = this.chunks[this._chunkN];
      if (!c) { c = { meshes: [], x0: 0, y0: 0, z0: 0, s: 0 }; this.chunks[this._chunkN] = c; }
      c.meshes.length = 0;
      for (const m of n.group.children) if (m.geometry && m.geometry.attributes && m.geometry.attributes.aMat) c.meshes.push(m);
      if (!c.meshes.length) continue;
      c.x0 = g.x; c.y0 = g.y; c.z0 = g.z; c.s = s;
      this._chunkN++;
    }
  }

  _gatherStructs() {
    this.structs.length = 0;
    const wo = this.worldObjects;
    if (!wo || !wo.items || !wo.items.length) return;
    const e = this.eye, lim = MID_M * MID_M;
    for (const it of wo.items) {
      if (!it.colliders || !it.colliders.length || !it.up) continue;
      const dx = it.pos.x - e.x, dy = it.pos.y - e.y, dz = it.pos.z - e.z;
      if (dx * dx + dy * dy + dz * dz < lim) this.structs.push(it);
    }
  }

  // The floor (radius, m) a body of agent a whose feet are at feetR would stand on at
  // the world point (x, y, z) (at about that radius): the topmost walkable surface no
  // higher than its step above the feet. null: a wall or solid rock (it may not go
  // there). Also sets this.lastStruct (a structure blocks or carries it).
  floorAt(a, x, y, z, feetR) {
    const step = stepOf(a);
    this.lastUpDot = 1;
    const L = Math.hypot(x, y, z) || 1;
    const ux = x / L, uy = y / L, uz = z / L;
    let floor;
    if (this.floorFn) {
      floor = this.floorFn(x, y, z, feetR, a);
      if (floor === undefined) floor = this.R + this.heightAt(ux, uy, uz);
    } else {
      floor = this._meshFloor(ux, uy, uz, x, y, z, feetR, step);
      if (floor === undefined) floor = this.R + this.heightAt(ux, uy, uz);
    }
    // placed structures: a floor to stand on, or a wall
    if (this.structs.length) {
      const sf = this._structFloor(a, x, y, z, feetR, step);
      if (sf === null) return null;
      if (sf !== undefined && (floor === null || sf > floor)) floor = sf;
    }
    return floor;
  }

  // Ray down through the near chunks. undefined: no near chunk here (use the height map).
  _meshFloor(ux, uy, uz, x, y, z, feetR, step) {
    if (!this.ray || !this._chunkN) return undefined;
    const e = this.eye;
    // relative to the eye, at the feet
    const scale = feetR / (Math.hypot(x, y, z) || 1);
    const px = x * scale - e.x, py = y * scale - e.y, pz = z * scale - e.z;
    const top = step + 0.35 + HIGH, far = top + FALL.PROBE;
    // chunks the vertical segment crosses
    const ax = px + ux * top, ay = py + uy * top, az = pz + uz * top;
    const bx = px - ux * FALL.PROBE, by = py - uy * FALL.PROBE, bz = pz - uz * FALL.PROBE;
    const mnx = Math.min(ax, bx), mxx = Math.max(ax, bx), mny = Math.min(ay, by), mxy = Math.max(ay, by), mnz = Math.min(az, bz), mxz = Math.max(az, bz);
    const M = this._meshes;
    M.length = 0;
    let covered = false;
    for (let i = 0; i < this._chunkN; i++) {
      const c = this.chunks[i];
      if (mxx < c.x0 || mnx > c.x0 + c.s || mxy < c.y0 || mny > c.y0 + c.s || mxz < c.z0 || mnz > c.z0 + c.s) continue;
      // the feet column itself inside this chunk's box: the place is covered by near ground
      if (px >= c.x0 && px <= c.x0 + c.s && py >= c.y0 && py <= c.y0 + c.s && pz >= c.z0 && pz <= c.z0 + c.s) covered = true;
      for (let k = 0; k < c.meshes.length; k++) M.push(c.meshes[k]);
    }
    if (!covered || !M.length) return undefined;
    const o = this._o, d = this._d;
    d.x = -ux; d.y = -uy; d.z = -uz;
    o.x = ax; o.y = ay; o.z = az;
    this.ray.set(o, d); this.ray.near = 0; this.ray.far = far;
    this.stats.rays++; this.stats.frameRays++;
    let hits = this.ray.intersectObjects(M, false);
    if (!hits.length) return undefined;        // a hole in the mesh: trust the height map
    const f1 = feetR + top - hits[0].distance;
    const n = hits[0].face && hits[0].face.normal;
    this.lastUpDot = n ? n.x * ux + n.y * uy + n.z * uz : 1;
    if (f1 - feetR <= step + 1e-6) return f1;
    // something higher than its step: an overhang above a floor it can reach, or a wall
    const lowTop = step + 0.35;
    o.x = px + ux * lowTop; o.y = py + uy * lowTop; o.z = pz + uz * lowTop;
    this.ray.set(o, d); this.ray.near = 0; this.ray.far = lowTop + FALL.PROBE;
    this.stats.rays2++; this.stats.frameRays++;
    hits = this.ray.intersectObjects(M, false);
    if (hits.length) {
      const f2 = feetR + lowTop - hits[0].distance;
      const n2 = hits[0].face && hits[0].face.normal;
      this.lastUpDot = n2 ? n2.x * ux + n2.y * uy + n2.z * uz : 1;
      if (f2 - feetR <= step + 1e-6 && f2 >= feetR - 0.6) return f2;
    }
    return null;
  }

  // Placed structures (worldobjects.js colliders, oriented boxes): a walkable top no
  // higher than the step carries it; any other box in its way is a wall (null).
  _structFloor(a, x, y, z, feetR, step) {
    const L = Math.hypot(x, y, z) || 1, k = feetR / L;
    const fx = x * k, fy = y * k, fz = z * k;
    const rC = ((a.spec && a.spec.radius) || 0.4) * (a.scale || 1) * 0.7;
    const hC = 1.2 * (a.scale || 1);
    let floor;
    for (const inst of this.structs) {
      const dx = fx - inst.pos.x, dy = fy - inst.pos.y, dz = fz - inst.pos.z;
      if (dx * dx + dy * dy + dz * dz > 400) continue;
      const sc = inst.scale || 1;
      const lx = (dx * inst.right.x + dy * inst.right.y + dz * inst.right.z) / sc;
      const ly = (dx * inst.up.x + dy * inst.up.y + dz * inst.up.z) / sc;
      const lz = (dx * inst.fwd.x + dy * inst.fwd.y + dz * inst.fwd.z) / sc;
      const pr = rC / sc, st = step / sc, hh = hC / sc;
      for (const c of inst.colliders) {
        if (c.type !== 'box') continue;
        if ((c.isDoor || inst.isGate) && inst.doorOpen) continue;
        const x0 = c.min[0] - pr, x1 = c.max[0] + pr, z0 = c.min[2] - pr, z1 = c.max[2] + pr;
        if (lx < x0 || lx > x1 || lz < z0 || lz > z1) continue;
        const y0 = c.min[1], y1 = c.max[1];
        if (ly + hh <= y0 || ly >= y1 + 0.5 / sc) continue;           // under it (a doorway lintel) or above it
        if (c.walkable !== false && ly >= y1 - st) {
          const top = (inst.baseR || Math.hypot(inst.pos.x, inst.pos.y, inst.pos.z)) + y1 * sc;
          if (floor === undefined || top > floor) floor = top;
          continue;
        }
        return null;
      }
    }
    return floor;
  }

  _state(a) {
    let s = a.gnd;
    if (!s || this.frame - s.f > 3) {
      // new, or not looked after for a while (the ground was off while you flew): start from where it is
      const r = Math.hypot(a.pos.x, a.pos.y, a.pos.z);
      if (!s) s = a.gnd = { feetR: r, vUp: 0, air: false, kx: 0, ky: 0, kz: 0, floor: r, sx: a.pos.x, sy: a.pos.y, sz: a.pos.z, sT: -1, mode: '', fresh: true, f: 0 };
      else { s.feetR = r; s.vUp = 0; s.air = false; s.kx = s.ky = s.kz = 0; s.floor = r; s.sT = -1; s.mode = ''; s.fresh = true; }
    }
    s.f = this.frame;
    return s;
  }
  _distEye(x, y, z) { const e = this.eye; return Math.hypot(x - e.x, y - e.y, z - e.z); }
  // Should this creature look at the meshes now (rate by distance)? 'mesh' | 'map' | ''
  _rate(a, s, moved) {
    const d = this._distEye(a.pos.x, a.pos.y, a.pos.z);
    if (d <= NEAR_M) return moved > 0.05 || this.now - s.sT > 0.3 || s.air ? 'mesh' : '';
    if (d <= MID_M) return moved > 0.12 || s.air || ((this.frame + a.uid) % 4 === 0 && this.now - s.sT > 1) ? 'mesh' : '';
    return moved > 2 || this.now - s.sT > 1 ? 'map' : '';
  }
  _sample(a, s, x, y, z, how) {
    let f;
    if (how === 'map') { const L = Math.hypot(x, y, z) || 1; f = this.R + this.heightAt(x / L, y / L, z / L); s.mode = 'map'; }
    else {
      f = this.floorAt(a, x, y, z, s.feetR);
      // a creature coming in from the height map (or just born) takes the mesh's ground whatever it is
      if (f === null && (s.mode !== 'mesh' || s.fresh)) { const L = Math.hypot(x, y, z) || 1; f = this.R + this.heightAt(x / L, y / L, z / L); }
      else if (f !== null && (s.mode !== 'mesh' || s.fresh) && f > s.feetR) s.feetR = f;
      s.mode = 'mesh';
    }
    s.fresh = false;
    s.sx = x; s.sy = y; s.sz = z; s.sT = this.now;
    if (f !== null) s.floor = f;
    return f;
  }

  // creatures.js asks to move a walker to the direction (nux, nuy, nuz) this frame.
  // Returns 1 moved, 0 blocked (it should turn away), 2 held (it should stay: in the
  // air, skidding, or pressed against you).
  move(a, nux, nuy, nuz, stepM, ngh, nwl) {
    const t0 = now();
    const r = this._move(a, nux, nuy, nuz, stepM, ngh, nwl);
    this.stats.ms += now() - t0;
    return r;
  }
  _move(a, nux, nuy, nuz, stepM, ngh, nwl) {
    const s = this._state(a);
    if (s.air || s.kx * s.kx + s.ky * s.ky + s.kz * s.kz > 1.0) return 2;
    if (ngh <= nwl + 0.12) return 0;                                  // deep water ahead
    const x = nux * s.feetR, y = nuy * s.feetR, z = nuz * s.feetR;
    // give way to the player: no closer than both bodies' radii
    const minD = ((a.spec && a.spec.radius) || 0.4) * (a.scale || 1) * 0.9 + PLAYER_R;
    const dNew = this._horizToPlayer(x, y, z), dOld = this._horizToPlayer(a.pos.x, a.pos.y, a.pos.z);
    if (dNew < minD && dNew < dOld) return 2;
    const moved = Math.hypot(x - s.sx, y - s.sy, z - s.sz);
    let how = this._rate(a, s, moved);
    if (!how && s.floor !== null && s.floor - s.feetR > stepOf(a)) how = s.mode === 'map' ? 'map' : 'mesh';   // standing in a wall: look every step
    // kept, in case the step is refused: a refused floor must not become the floor under it
    const f0 = s.floor, sx = s.sx, sy = s.sy, sz = s.sz, sT = s.sT, mode = s.mode, fresh = s.fresh;
    let f = s.floor;
    if (how) f = this._sample(a, s, x, y, z, how);
    else if (s.mode === 'map') { f = this.R + ngh; s.floor = f; }
    const rise = f === null ? Infinity : f - s.feetR;
    // a ledge higher than its step, or a slope steeper than it can walk (old rule, 1.35 ~ 53 deg)
    // (on the meshes: a floor whose face is steeper than the player may walk, collision.js's
    // ~56 deg, is a cliff face, not ground; on the height map: the old rise-over-run rule)
    const steep = s.mode === 'mesh'
      ? how && rise > 0.05 && this.lastUpDot < MIN_UP_DOT
      : rise > 0.2 && rise / Math.max(stepM, 0.12) > SLOPE_MAX;
    if (f === null || rise > stepOf(a) + 1e-6 || steep) {
      s.floor = f0; s.sx = sx; s.sy = sy; s.sz = sz; s.sT = sT; s.mode = mode; s.fresh = fresh;
      // un-stick: a body that slipped into a wall between two looks may step back
      // toward the last place it stood on good ground
      if (how && s.okx !== undefined) {
        const here = this.floorAt(a, a.pos.x, a.pos.y, a.pos.z, s.feetR);
        if (here === null || here - s.feetR > stepOf(a)) {
          const dOld = Math.hypot(a.pos.x - s.okx, a.pos.y - s.oky, a.pos.z - s.okz), dNew = Math.hypot(x - s.okx, y - s.oky, z - s.okz);
          this.stats.unstick++;
          if (dNew < dOld) { a.pos.x = x; a.pos.y = y; a.pos.z = z; return 1; }
        }
      }
      return 0;
    }
    if (how) { s.okx = x; s.oky = y; s.okz = z; }
    a.pos.x = x; a.pos.y = y; a.pos.z = z;
    return 1;
  }

  _horizToPlayer(x, y, z) {
    const e = this.eye, U = this.U;
    const dx = x - e.x, dy = y - e.y, dz = z - e.z;
    const v = dx * U.x + dy * U.y + dz * U.z;
    if (v > 0.5 || v < -EYE_H - 3) return 1e9;                        // above your head or well below your feet
    return Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - v * v));
  }

  // A shove (world velocity, m/s): the part along up throws it into the air.
  knock(a, vx, vy, vz) {
    const s = this._state(a);
    const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
    const ux = a.pos.x / L, uy = a.pos.y / L, uz = a.pos.z / L;
    const vu = vx * ux + vy * uy + vz * uz;
    s.kx += vx - ux * vu; s.ky += vy - uy * vu; s.kz += vz - uz * vu;
    if (vu > 0.5) { s.vUp = Math.max(s.vUp, vu); s.air = true; }
  }

  // Every frame for every walker (after creatures.js moved it): skid, gravity, the
  // floor, giving way to the player. Writes a.pos's radius.
  settle(a, dt) {
    const t0 = now();
    this._settle(a, dt);
    this.stats.ms += now() - t0;
  }
  _settle(a, dt) {
    const s = this._state(a);
    const L0 = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
    // the skid or the throw: across the ground, stopped by walls
    const k2 = s.kx * s.kx + s.ky * s.ky + s.kz * s.kz;
    if (k2 > 1e-6) {
      const nx = a.pos.x + s.kx * dt, ny = a.pos.y + s.ky * dt, nz = a.pos.z + s.kz * dt;
      const nl = Math.hypot(nx, ny, nz) || 1, k = s.feetR / nl;
      const cx = nx * k, cy = ny * k, cz = nz * k;
      const f = this._sample(a, s, cx, cy, cz, this._distEye(cx, cy, cz) <= MID_M ? 'mesh' : 'map');
      if (f === null || (!s.air && f - s.feetR > stepOf(a) + 1e-6) || (s.air && f > s.feetR + 0.05)) { s.kx = s.ky = s.kz = 0; }
      else { a.pos.x = cx; a.pos.y = cy; a.pos.z = cz; }
      // turn the skid's velocity with the sphere (it stays tangent) and slow it on the ground
      const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
      const ux = a.pos.x / L, uy = a.pos.y / L, uz = a.pos.z / L;
      const vu = s.kx * ux + s.ky * uy + s.kz * uz;
      s.kx -= ux * vu; s.ky -= uy * vu; s.kz -= uz * vu;
      if (!s.air) {
        const sp = Math.sqrt(s.kx * s.kx + s.ky * s.ky + s.kz * s.kz);
        const ns = Math.max(0, sp - KNOCK.FRICTION * gravityAt(L) * dt);
        const m = sp > 1e-6 ? ns / sp : 0;
        s.kx *= m; s.ky *= m; s.kz *= m;
      }
    } else {
      const moved = Math.hypot(a.pos.x - s.sx, a.pos.y - s.sy, a.pos.z - s.sz);
      const how = this._rate(a, s, moved);
      if (how) this._sample(a, s, a.pos.x, a.pos.y, a.pos.z, how);
    }
    // you walked into it: it gives way (it does not stand inside you)
    const minD = ((a.spec && a.spec.radius) || 0.4) * (a.scale || 1) * 0.8 + PLAYER_R;
    const dh = this._horizToPlayer(a.pos.x, a.pos.y, a.pos.z);
    if (dh < minD && !a.dead) {
      const e = this.eye, U = this.U;
      let dx = a.pos.x - e.x, dy = a.pos.y - e.y, dz = a.pos.z - e.z;
      const v = dx * U.x + dy * U.y + dz * U.z;
      dx -= U.x * v; dy -= U.y * v; dz -= U.z * v;
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-4) {
        const push = Math.min(minD - dh, 3 * dt);
        a.pos.x += (dx / l) * push; a.pos.y += (dy / l) * push; a.pos.z += (dz / l) * push;
      }
    }
    // gravity and the floor
    const v = verticalStep(s, s.floor, dt, gravityAt(L0), stepOf(a));
    if (v > 0 && this.onLand) this.onLand(a, v);
    const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1, k = s.feetR / L;
    a.pos.x *= k; a.pos.y *= k; a.pos.z *= k;
  }

  // The mass a shove moves (for callers that only have the agent).
  massOf(a) { return massOf(a); }
}
