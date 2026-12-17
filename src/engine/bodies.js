// Physical props: stones, boulders, sling balls and anything else that is
// thrown, dropped or left to roll. Pure maths on plain numbers (no three.js, no
// browser), so node can test it; bodiesview.js draws the bodies and feeds them
// the terrain. Model and figures: PHYSICS-PROPS.md.
//
// - Every body is a solid sphere with its own pull toward the moon's centre:
//   gravity is radial and falls off with height, gravityAt(r) from physics.js.
// - Quadratic air drag against the air's motion (the wind), with the air
//   thinning with height; in water: buoyancy from the submerged cap, water drag.
// - Contacts with the ground: restitution, Coulomb friction and rolling
//   resistance by ground material (MineralId), so spheres ROLL down slopes (they
//   carry an angular velocity; friction at the contact point makes them roll,
//   not slide) and soft sand stops them fast while rock lets them bounce.
// - Fixed 120 Hz sub-steps; bodies that come to rest go to sleep and cost
//   nothing until something wakes them.
// Positions are metres from the moon's centre (JS numbers are doubles).
import { gravityAt, RADIUS_M } from './physics.js';
import { GRAVITY } from '../environment.js';

// ---------- figures ----------
// Air: we assume a 1-bar nitrogen-oxygen air like ours (environment.js), so sea
// level density is the ISA value 1.225 kg/m3 (15 C). It thins with the scale
// height H = R_air T / g = 287.05 J/(kg K) x 288.15 K / 7.8 m/s2 = 10.6 km
// (8.4 km on Earth: the weaker pull lets the air reach higher).
export const AIR_RHO0 = 1.225;
export const AIR_SCALE_H = (287.05 * 288.15) / GRAVITY;
export const WATER_RHO = 1000;        // fresh water; sea water is 1,025 (2.5 % more lift)
// Drag coefficient of a sphere: ~0.47 for Reynolds numbers 1e3 to 2e5 (a thrown
// stone: Re = v d / nu = 20 x 0.08 / 1.5e-5 = 1e5). Rough stones are near 0.5.
export const CD_SPHERE = 0.47;
// "Radiation" damping of a body bobbing in water (it makes waves that carry its
// energy away): a gentle linear term, 1.5 per second, so floats settle in a few
// seconds as real ones do; quadratic drag alone dies out too slowly at low speed.
const WATER_LIN = 1.5;
const AIR_SPIN_DAMP = 0.05;           // 1/s: slow loss of spin in the air
const WATER_SPIN_DAMP = 2.0;          // 1/s: much faster in water

export const STEP = 1 / 120;          // fixed sub-step, s
export const MAX_SUBSTEPS = 8;        // per frame: a long frame drops time rather than spiralling
export const MAX_AWAKE = 64;
export const MAX_BODIES = 128;        // awake + sleeping
export const DESPAWN_M = 600;         // bodies farther than this from the anchor (the eye) are removed
const REST_V = 0.5;                   // m/s: slower impacts do not bounce (resting contact)
const SLEEP_V = 0.06;                 // m/s
const SLEEP_T = 0.6;                  // s below SLEEP_V before sleeping

// Densities, kg/m3 (rock values as minerals.js; pumice 250-650 depending on its
// gas bubbles, so it floats until waterlogged; fired clay ~1,900; lead 11,340).
export const DENSITY = {
  granite: 2700, basalt: 2900, limestone: 2600, sandstone: 2300, pumice: 550,
  clay: 1900, iron: 7870, lead: 11340, oak: 750, ice: 917,
};

// Ready-made kinds. A fist-sized stone (8 cm across) of granite weighs 0.72 kg.
export const KINDS = {
  stone:   { radius: 0.04, density: DENSITY.granite, look: 'granite' },
  pebble:  { radius: 0.02, density: DENSITY.granite, look: 'granite' },
  sling:   { radius: 0.022, density: DENSITY.clay, look: 'clay' },
  boulder: { radius: 0.4, density: DENSITY.granite, look: 'granite' },
  pumice:  { radius: 0.08, density: DENSITY.pumice, look: 'pumice' },
  basalt:  { radius: 0.06, density: DENSITY.basalt, look: 'basalt' },
};

// ---------- ground materials, by MineralId (minerals.js; ids are append-only) ----------
// e: normal coefficient of restitution of a rock striking this ground. Rockfall
//    models use about 0.35-0.5 on bare bedrock, ~0.3 on scree and gravel, 0.2-0.3
//    on soil and 0.1-0.2 on loose sand (RocFall / CRSP calibration tables).
// mu: sliding friction. Rock on rock 0.6-0.85 (Byerlee 1978); rock on soil or
//    sand 0.5-0.6; on ice near melting 0.02-0.1.
// crr: rolling resistance coefficient (resisting force / normal load). Hard ball
//    on rock or concrete ~0.01-0.03; on firm soil or turf ~0.05-0.1; gravel
//    ~0.1-0.15; on loose sand 0.2-0.4 (a sinking ball ploughs its own rut).
const ROCK = { e: 0.5, mu: 0.65, crr: 0.02 };
const SOFTROCK = { e: 0.4, mu: 0.6, crr: 0.03 };
export const GROUND = [
  { e: 0.3, mu: 0.6, crr: 0.05 },    // 0 air (unknown: a middling ground)
  { e: 0.25, mu: 0.6, crr: 0.08 },   // 1 soil
  { e: 0.12, mu: 0.55, crr: 0.3 },   // 2 sand
  { e: 0.3, mu: 0.6, crr: 0.12 },    // 3 gravel
  { e: 0.2, mu: 0.5, crr: 0.1 },     // 4 clay
  ROCK,                              // 5 limestone
  SOFTROCK,                          // 6 sandstone
  SOFTROCK,                          // 7 shale
  ROCK,                              // 8 granite
  ROCK,                              // 9 basalt
  { e: 0.55, mu: 0.55, crr: 0.015 }, // 10 obsidian (glassy)
  ROCK,                              // 11 slate
  ROCK,                              // 12 schist
  ROCK,                              // 13 iron ore
  ROCK,                              // 14 copper ore
  SOFTROCK,                          // 15 sulfides
  { e: 0.55, mu: 0.5, crr: 0.015 },  // 16 tidal crystal
  { e: 0.35, mu: 0.06, crr: 0.01 },  // 17 ice
  { e: 0.1, mu: 0.5, crr: 0.2 },     // 18 peat
  { e: 0.12, mu: 0.55, crr: 0.25 },  // 19 ash
  { e: 0.35, mu: 0.6, crr: 0.04 },   // 20 tuff
  { e: 0.35, mu: 0.55, crr: 0.03 },  // 21 salt
  SOFTROCK,                          // 22 coal (brittle, soft rock)
  ROCK,                              // 23 gold-bearing quartz
  { e: 0.3, mu: 0.6, crr: 0.12 },    // 24 placer gold (river gravel)
  ROCK,                              // 25 silver-lead ore
  { e: 0.3, mu: 0.55, crr: 0.04 },   // 26 sulphur (soft, crumbly crystals)
  SOFTROCK,                          // 27 jet
  SOFTROCK,                          // 28 cinnabar
  // ORES mythical ores (minerals.js 29-33)
  ROCK,                              // 29 orichalcum (veins in hard quartz)
  { e: 0.55, mu: 0.6, crr: 0.015 },  // 30 star-iron (a stone rings off metal: bouncy, rolls freely)
  { e: 0.55, mu: 0.5, crr: 0.015 },  // 31 gloamstone (glassy crystal, as tidal crystal)
  { e: 0.25, mu: 0.6, crr: 0.04 },   // 32 blood amber (soft resin: dull, little bounce)
  SOFTROCK,                          // 33 drowned silver (cinnabar host)
];
export const BARK = { e: 0.35, mu: 0.5, crr: 0.05 };   // trunks
const BODY_E = 0.45, BODY_MU = 0.4;             // stone on stone (body-body)

/** Air density (kg/m3) at height h (m) above sea level. */
export function airDensity(h) { return AIR_RHO0 * Math.exp(-Math.max(-2000, h) / AIR_SCALE_H); }

/** Volume (m3) of a sphere of radius r below a plane cutting it at depth d from its bottom (0..2r). */
export function capVolume(r, d) {
  if (d <= 0) return 0;
  if (d >= 2 * r) return (4 / 3) * Math.PI * r * r * r;
  return (Math.PI * d * d * (3 * r - d)) / 3;
}

/** A realistic release speed (m/s) for an overarm throw of mass m (kg), charge 0..1.
 *  A strong adult throws a 0.15 kg ball ~35 m/s and a 0.7 kg stone ~20-25 m/s;
 *  speed falls roughly as m^-0.25 (the arm's own mass and power limit it), and a
 *  7.26 kg shot leaves the hand at ~13-14 m/s. A tap is an underarm toss. */
export function throwSpeed(m, charge = 1) {
  const vMax = Math.min(35, Math.max(6, 24 * Math.pow(0.72 / Math.max(0.01, m), 0.25)));
  const vMin = Math.min(7, vMax * 0.6);
  const c = Math.max(0, Math.min(1, charge));
  return vMin + (vMax - vMin) * Math.sqrt(c);
}

let nextId = 1;

export class PhysicsWorld {
  /**
   * env: what the world stands on.
   *  env.surface(x, y, z, out, body) (required): the ground and water under the
   *    direction of (x, y, z): out.groundR (m from the centre), out.nx/ny/nz (unit
   *    outward ground normal), out.mineral (MineralId), out.waterR (water surface
   *    radius, or -Infinity). body is null for trajectory previews.
   *  env.contacts(body, px, py, pz, list) (optional): exact contacts with nearby
   *    meshes; px.. is the position before this sub-step (for sweeps). Returns -1
   *    when no mesh covers the body (then the surface above is used as a plane),
   *    else the number of entries written to list: {cx, cy, cz, nx, ny, nz, mineral}.
   *  env.obstacles(body) (optional): vertical cylinders near the body (tree
   *    trunks, standing rocks): [{x, y, z (base), r, h}].
   * opts: { airDrag (true), wind {x,y,z}, materials (GROUND) }
   */
  constructor(env, opts = {}) {
    this.env = env;
    this.bodies = [];
    this.airDrag = opts.airDrag !== false;
    this.wind = opts.wind || { x: 0, y: 0, z: 0 };
    this.materials = opts.materials || GROUND;
    this.anchor = null;               // {x,y,z}: the eye, for despawning far bodies
    this.acc = 0;
    this.time = 0;
    this.stats = { bodies: 0, awake: 0, substeps: 0, ms: 0 };
    this._surf = { groundR: 0, nx: 0, ny: 1, nz: 0, mineral: 0, waterR: -Infinity };
    this._list = [];
    for (let i = 0; i < 8; i++) this._list.push({ cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: 0, mineral: 0 });
  }

  /** Add a body: {kind, radius, density, pos {x,y,z}, vel, spin, onHit, data}. Returns it. */
  spawnBody(o = {}) {
    const k = KINDS[o.kind] || KINDS.stone;
    const r = o.radius || k.radius, rho = o.density || k.density;
    const m = rho * (4 / 3) * Math.PI * r * r * r;
    const p = o.pos || { x: 0, y: RADIUS_M, z: 0 }, v = o.vel || { x: 0, y: 0, z: 0 }, w = o.spin || { x: 0, y: 0, z: 0 };
    const b = {
      id: nextId++, kind: o.kind || 'stone', look: o.look || k.look || 'granite',
      r, rho, m, invM: 1 / m, I: 0.4 * m * r * r, area: Math.PI * r * r,
      x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z,
      q: [0, 0, 0, 1],                 // orientation quaternion (x, y, z, w), for drawing
      awake: true, still: 0, age: 0, onGround: false, inWater: false, sub: 0, mineral: 0,
      onHit: o.onHit || null, hits: 0, data: o.data || null, cache: {}, dead: false,
    };
    this.bodies.push(b);
    this._enforceLimits(b);
    return b;
  }

  /** A projectile for spells, arrows and the like: a body whose onHit({body, x, y, z, nx, ny, nz,
   *  speed, what, mineral, other}) is called at its first impact ('ground', 'water', 'obstacle',
   *  'body'). Return 'remove' (or true) to remove it, 'again' to be called at the next impact too;
   *  anything else leaves it to bounce and roll as a plain body. */
  spawnProjectile(o = {}) { return this.spawnBody({ kind: 'sling', ...o }); }

  remove(b) {
    const i = this.bodies.indexOf(b);
    if (i >= 0) this.bodies.splice(i, 1);
    b.dead = true;
  }

  wake(b) { if (!b.awake) { b.awake = true; b.still = 0; } }

  /** Wake every body within radius of p (after a terrain edit, an explosion...). */
  wakeNear(p, radius) {
    const r2 = radius * radius;
    for (const b of this.bodies) {
      const dx = b.x - p.x, dy = b.y - p.y, dz = b.z - p.z;
      if (dx * dx + dy * dy + dz * dz < r2) this.wake(b);
    }
  }

  _enforceLimits(keep) {
    const B = this.bodies;
    while (B.length > MAX_BODIES) {   // drop the oldest sleeping body, else the oldest
      let idx = B.findIndex((b) => !b.awake && b !== keep);
      if (idx < 0) idx = B[0] === keep ? 1 : 0;
      B[idx].dead = true; B.splice(idx, 1);
    }
    let awake = 0;
    for (const b of B) if (b.awake) awake++;
    while (awake > MAX_AWAKE) {       // too many in motion: the oldest still rolling goes
      const idx = B.findIndex((b) => b.awake && b !== keep);
      B[idx].dead = true; B.splice(idx, 1); awake--;
    }
  }

  /** Advance by dt seconds of real time (fixed 120 Hz sub-steps). */
  step(dt) {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this.acc = Math.min(this.acc + dt, STEP * MAX_SUBSTEPS);
    let n = 0;
    while (this.acc >= STEP) { this.acc -= STEP; this.substep(STEP); n++; }
    // despawn far or lost bodies
    const B = this.bodies, a = this.anchor;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      let gone = b.dead;
      if (a) { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z; if (dx * dx + dy * dy + dz * dz > DESPAWN_M * DESPAWN_M) gone = true; }
      if (gone) { b.dead = true; B.splice(i, 1); }
    }
    let awake = 0; for (const b of B) if (b.awake) awake++;
    const s = this.stats;
    s.bodies = B.length; s.awake = awake; s.substeps = n;
    s.ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return n;
  }

  substep(h) {
    this.time += h;
    const B = this.bodies;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (!b.awake || b.dead) continue;
      this._integrate(b, h);
    }
    this._bodyPairs();
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (!b.awake || b.dead) continue;
      this._orient(b, h);
      // sleep: slow, touching the ground (or floating) for a while
      const sp = Math.hypot(b.vx, b.vy, b.vz), spin = Math.hypot(b.wx, b.wy, b.wz) * b.r;
      if ((b.onGround || b.inWater) && sp < SLEEP_V && spin < SLEEP_V) {
        b.still += h;
        if (b.still > (b.inWater && !b.onGround ? 2.5 : SLEEP_T)) {
          b.awake = false; b.vx = b.vy = b.vz = 0; b.wx = b.wy = b.wz = 0;
        }
      } else b.still = 0;
    }
  }

  // forces, motion, then contacts for one body over one sub-step
  _integrate(b, h) {
    b.age += h;
    const env = this.env, S = this._surf;
    const px = b.x, py = b.y, pz = b.z;
    const r = Math.hypot(px, py, pz), ux = px / r, uy = py / r, uz = pz / r;
    const g = gravityAt(r);
    env.surface(px, py, pz, S, b);
    const mat0 = this.materials;
    // water: how deep the sphere sits (0..2r) below the surface
    const sub = S.waterR > -1e30 ? Math.max(0, Math.min(2 * b.r, S.waterR - (r - b.r))) : 0;
    const frac = sub / (2 * b.r);
    const enteredWater = !b.inWater && frac > 0.05;
    b.inWater = frac > 0.05; b.sub = frac;
    // gravity minus buoyancy (Archimedes: the weight of the water pushed aside)
    const vSub = capVolume(b.r, sub);
    const aUp = -g + (WATER_RHO * vSub * g) * b.invM;
    const ovx = b.vx, ovy = b.vy, ovz = b.vz;
    let vx = ovx + ux * aUp * h, vy = ovy + uy * aUp * h, vz = ovz + uz * aUp * h;
    // drag (implicit: a body can be slowed, never pushed backwards): air against the wind, water against still water
    const hgt = r - RADIUS_M;
    if (this.airDrag && frac < 1) {
      const W = this.wind;
      const rx = vx - W.x, ry = vy - W.y, rz = vz - W.z, s = Math.hypot(rx, ry, rz);
      const c = (0.5 * airDensity(hgt) * CD_SPHERE * b.area * (1 - frac)) * b.invM;
      const f = 1 / (1 + c * s * h);
      vx = W.x + rx * f; vy = W.y + ry * f; vz = W.z + rz * f;
    }
    if (frac > 0) {
      const s = Math.hypot(vx, vy, vz);
      const c = (0.5 * WATER_RHO * CD_SPHERE * b.area * frac) * b.invM;
      const f = 1 / (1 + (c * s + WATER_LIN * frac) * h);
      vx *= f; vy *= f; vz *= f;
      const fw = 1 / (1 + WATER_SPIN_DAMP * frac * h);
      b.wx *= fw; b.wy *= fw; b.wz *= fw;
    } else if (!b.onGround) {
      const fw = 1 / (1 + AIR_SPIN_DAMP * h);
      b.wx *= fw; b.wy *= fw; b.wz *= fw;
    }
    // trapezoid step: exact for a constant acceleration
    b.x += 0.5 * (ovx + vx) * h; b.y += 0.5 * (ovy + vy) * h; b.z += 0.5 * (ovz + vz) * h;
    b.vx = vx; b.vy = vy; b.vz = vz;
    if (enteredWater && b.onHit) {
      const sp = Math.hypot(vx, vy, vz);
      this._hit(b, { x: b.x, y: b.y, z: b.z, nx: ux, ny: uy, nz: uz, speed: sp, what: 'water', mineral: -1, other: null });
      if (b.dead) return;
    }

    // ---------- contacts ----------
    b.onGround = false;
    const L = this._list;
    let nc = env.contacts ? env.contacts(b, px, py, pz, L) : -1;
    if (nc < 0) {
      // the surface as a plane through the ground point under the body
      const r2 = Math.hypot(b.x, b.y, b.z);
      env.surface(b.x, b.y, b.z, S, b);
      const gx = b.x / r2 * S.groundR, gy = b.y / r2 * S.groundR, gz = b.z / r2 * S.groundR;
      const d = (b.x - gx) * S.nx + (b.y - gy) * S.ny + (b.z - gz) * S.nz;
      nc = 0;
      if (d < b.r) {
        const c = L[0];
        c.cx = b.x - S.nx * d; c.cy = b.y - S.ny * d; c.cz = b.z - S.nz * d;
        c.nx = S.nx; c.ny = S.ny; c.nz = S.nz; c.mineral = S.mineral;
        nc = 1;
      }
    }
    for (let i = 0; i < nc; i++) {
      const c = L[i];
      const m = mat0[c.mineral] || mat0[0];
      if (this._contact(b, c.cx, c.cy, c.cz, c.nx, c.ny, c.nz, m, 'ground', c.mineral)) b.mineral = c.mineral;
      if (b.dead) return;
    }
    // trunks and standing rocks: vertical cylinders along the local up
    if (env.obstacles) {
      const obs = env.obstacles(b);
      if (obs) for (let i = 0; i < obs.length; i++) { this._cylinder(b, obs[i]); if (b.dead) return; }
    }
  }

  // one sphere-surface contact: push out, bounce, friction that makes it roll, rolling resistance
  _contact(b, cx, cy, cz, nx, ny, nz, mat, what, mineral, other = null) {
    const d = (b.x - cx) * nx + (b.y - cy) * ny + (b.z - cz) * nz;
    const pen = b.r - d;
    if (pen <= 0) return false;
    b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (b.onHit && vn < -REST_V) {
      this._hit(b, { x: cx, y: cy, z: cz, nx, ny, nz, speed: Math.hypot(b.vx, b.vy, b.vz), what, mineral, other });
      if (b.dead) return true;
    }
    // ground "under" the body (normal not steeper than ~70 degrees from up)
    const r = Math.hypot(b.x, b.y, b.z);
    if ((nx * b.x + ny * b.y + nz * b.z) / r > 0.34) b.onGround = true;
    if (vn >= 0) return true;
    const e = -vn > REST_V ? mat.e : 0;
    const jn = -(1 + e) * vn * b.m;     // normal impulse (includes this sub-step's weight when resting)
    b.vx += nx * jn * b.invM; b.vy += ny * jn * b.invM; b.vz += nz * jn * b.invM;
    if (-vn > 2.5) this.wakeNear(b, b.r * 2 + 0.3);
    // rolling resistance: a torque crr N r against the rolling (and spin about the normal)
    const rr = b.r, I = b.I;
    let wn = b.wx * nx + b.wy * ny + b.wz * nz;
    let wtx = b.wx - nx * wn, wty = b.wy - ny * wn, wtz = b.wz - nz * wn;
    const wt = Math.hypot(wtx, wty, wtz);
    const dW = (mat.crr * jn * rr) / I;
    if (wt > 0) { const k = Math.max(0, wt - dW) / wt; wtx *= k; wty *= k; wtz *= k; }
    const dWn = (mat.crr * jn * rr * 0.5) / I;   // "drilling" friction
    wn = Math.sign(wn) * Math.max(0, Math.abs(wn) - dWn);
    b.wx = wtx + nx * wn; b.wy = wty + ny * wn; b.wz = wtz + nz * wn;
    // friction at the contact point: the slip velocity v + w x (-r n)
    const sx = b.vx - rr * (b.wy * nz - b.wz * ny);
    const sy = b.vy - rr * (b.wz * nx - b.wx * nz);
    const sz = b.vz - rr * (b.wx * ny - b.wy * nx);
    const sn = sx * nx + sy * ny + sz * nz;
    const tx = sx - nx * sn, ty = sy - ny * sn, tz = sz - nz * sn;
    const slip = Math.hypot(tx, ty, tz);
    if (slip > 1e-9) {
      // impulse that would stop the slip: 1 / (1/m + r^2/I) = (2/7) m for a solid sphere
      const jStop = slip / (b.invM + (rr * rr) / I);
      const jt = Math.min(jStop, mat.mu * jn);
      const Jx = -tx / slip * jt, Jy = -ty / slip * jt, Jz = -tz / slip * jt;
      b.vx += Jx * b.invM; b.vy += Jy * b.invM; b.vz += Jz * b.invM;
      // torque: (-r n) x J
      b.wx += (-rr * (ny * Jz - nz * Jy)) / I;
      b.wy += (-rr * (nz * Jx - nx * Jz)) / I;
      b.wz += (-rr * (nx * Jy - ny * Jx)) / I;
    }
    return true;
  }

  // a vertical cylinder of radius o.r and height o.h standing at o (base point), along the local up
  _cylinder(b, o) {
    const bl = Math.hypot(o.x, o.y, o.z), ux = o.x / bl, uy = o.y / bl, uz = o.z / bl;
    const dx = b.x - o.x, dy = b.y - o.y, dz = b.z - o.z;
    const hd = dx * ux + dy * uy + dz * uz;
    if (hd < -b.r || hd > o.h + b.r) return;
    const tx = dx - ux * hd, ty = dy - uy * hd, tz = dz - uz * hd;
    const td = Math.hypot(tx, ty, tz);
    if (td > o.r + b.r) return;
    if (hd > o.h && td < o.r) {        // on the flat top
      this._contact(b, b.x - ux * (hd - o.h), b.y - uy * (hd - o.h), b.z - uz * (hd - o.h), ux, uy, uz, o.mat || GROUND[8], 'obstacle', -1, o);
      return;
    }
    if (hd < 0 || hd > o.h || td < 1e-6) return;
    const nx = tx / td, ny = ty / td, nz = tz / td;
    this._contact(b, o.x + ux * hd + nx * o.r, o.y + uy * hd + ny * o.r, o.z + uz * hd + nz * o.r, nx, ny, nz, o.mat || BARK, 'obstacle', -1, o);
  }

  // sphere-sphere contacts between bodies (at least one awake)
  _bodyPairs() {
    const B = this.bodies, n = B.length;
    for (let i = 0; i < n; i++) {
      const a = B[i];
      if (a.dead) continue;
      for (let j = i + 1; j < n; j++) {
        const c = B[j];
        if (c.dead || (!a.awake && !c.awake)) continue;
        const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z, rs = a.r + c.r;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rs * rs || d2 < 1e-12) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, pen = rs - d;
        const rvx = c.vx - a.vx, rvy = c.vy - a.vy, rvz = c.vz - a.vz;
        const vn = rvx * nx + rvy * ny + rvz * nz;
        if (-vn > 0.3) { this.wake(a); this.wake(c); }
        // a sleeping body acts as an immovable one until struck hard enough to wake it
        const ia = a.awake ? a.invM : 0, ic = c.awake ? c.invM : 0;
        if (ia + ic === 0) continue;
        const wa = ia / (ia + ic), wc = 1 - wa;
        a.x -= nx * pen * wa; a.y -= ny * pen * wa; a.z -= nz * pen * wa;
        c.x += nx * pen * wc; c.y += ny * pen * wc; c.z += nz * pen * wc;
        if (vn >= 0) continue;
        const e = -vn > REST_V ? BODY_E : 0;
        const jn = (-(1 + e) * vn) / (ia + ic);
        a.vx -= nx * jn * ia; a.vy -= ny * jn * ia; a.vz -= nz * jn * ia;
        c.vx += nx * jn * ic; c.vy += ny * jn * ic; c.vz += nz * jn * ic;
        // contact from above counts as ground for sleeping (a stone resting on a boulder)
        const ra = Math.hypot(a.x, a.y, a.z), rc = Math.hypot(c.x, c.y, c.z);
        if ((-nx * a.x - ny * a.y - nz * a.z) / ra > 0.34) a.onGround = true;
        if ((nx * c.x + ny * c.y + nz * c.z) / rc > 0.34) c.onGround = true;
        // tangential friction (no spin coupling between bodies: kept simple)
        const tx = rvx - nx * vn, ty = rvy - ny * vn, tz = rvz - nz * vn, ts = Math.hypot(tx, ty, tz);
        if (ts > 1e-9) {
          const jt = Math.min(ts / (ia + ic), BODY_MU * jn);
          a.vx += tx / ts * jt * ia; a.vy += ty / ts * jt * ia; a.vz += tz / ts * jt * ia;
          c.vx -= tx / ts * jt * ic; c.vy -= ty / ts * jt * ic; c.vz -= tz / ts * jt * ic;
        }
        if (-vn < REST_V) continue;
        if (a.onHit) this._hit(a, { x: a.x + nx * a.r, y: a.y + ny * a.r, z: a.z + nz * a.r, nx: -nx, ny: -ny, nz: -nz, speed: -vn, what: 'body', mineral: -1, other: c });
        if (c.onHit) this._hit(c, { x: c.x - nx * c.r, y: c.y - ny * c.r, z: c.z - nz * c.r, nx, ny, nz, speed: -vn, what: 'body', mineral: -1, other: a });
      }
    }
  }

  _hit(b, info) {
    const cb = b.onHit;
    if (!cb) return;
    b.hits++;
    info.body = b;
    const res = cb(info);
    if (res !== 'again') b.onHit = null;
    if (res === true || res === 'remove') { b.dead = true; b.awake = false; }
  }

  // orientation for drawing: q += 0.5 (w, 0) q dt
  _orient(b, h) {
    const q = b.q, wx = b.wx, wy = b.wy, wz = b.wz;
    if (wx === 0 && wy === 0 && wz === 0) return;
    const [x, y, z, w] = q, k = 0.5 * h;
    q[0] = x + k * (wx * w + wy * z - wz * y);
    q[1] = y + k * (wy * w + wz * x - wx * z);
    q[2] = z + k * (wz * w + wx * y - wy * x);
    q[3] = w - k * (wx * x + wy * y + wz * z);
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
  }
}

/**
 * The path a thrown body will follow: the same forces as PhysicsWorld (radial
 * gravity, air drag in the given wind) but coarser steps, stopping where it meets
 * the ground or water. env.surface is queried only every `every` steps (and a few
 * times more to find the landing), so it is cheap enough to run every frame.
 * Returns the number of points written to out (Float64Array, x y z per point);
 * the last one is the landing point.
 */
export function predictTrajectory(env, start, vel, o = {}, out) {
  const radius = o.radius || 0.04, rho = o.density || DENSITY.granite, dt = o.dt || 1 / 30;
  const maxPts = Math.min(o.maxPts || 150, Math.floor(out.length / 3));
  const every = o.every || 5, wind = o.wind || { x: 0, y: 0, z: 0 }, drag = o.drag !== false;
  const m = rho * (4 / 3) * Math.PI * radius ** 3, area = Math.PI * radius * radius;
  const S = { groundR: 0, nx: 0, ny: 1, nz: 0, mineral: 0, waterR: -Infinity };
  let x = start.x, y = start.y, z = start.z, vx = vel.x, vy = vel.y, vz = vel.z;
  const below = (px, py, pz) => {
    env.surface(px, py, pz, S, null);
    return Math.hypot(px, py, pz) - radius < Math.max(S.groundR, S.waterR);
  };
  out[0] = x; out[1] = y; out[2] = z;
  let n = 1;
  for (let i = 1; i < maxPts; i++) {
    const r = Math.hypot(x, y, z), g = gravityAt(r);
    const ovx = vx, ovy = vy, ovz = vz;
    vx -= x / r * g * dt; vy -= y / r * g * dt; vz -= z / r * g * dt;
    if (drag) {
      const rx = vx - wind.x, ry = vy - wind.y, rz = vz - wind.z, s = Math.hypot(rx, ry, rz);
      const f = 1 / (1 + (0.5 * airDensity(r - RADIUS_M) * CD_SPHERE * area / m) * s * dt);
      vx = wind.x + rx * f; vy = wind.y + ry * f; vz = wind.z + rz * f;
    }
    x += 0.5 * (ovx + vx) * dt; y += 0.5 * (ovy + vy) * dt; z += 0.5 * (ovz + vz) * dt;
    out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z; n++;
    if (i % every === 0 || i === maxPts - 1) {
      if (below(x, y, z)) {
        // walk back to the first point under ground, then bisect the segment before it
        let j = Math.max(1, n - every);
        for (; j < n - 1; j++) if (below(out[j * 3], out[j * 3 + 1], out[j * 3 + 2])) break;
        const ax = out[(j - 1) * 3], ay = out[(j - 1) * 3 + 1], az = out[(j - 1) * 3 + 2];
        let bx = out[j * 3], by = out[j * 3 + 1], bz = out[j * 3 + 2];
        let lo = 0, hi = 1;
        for (let k = 0; k < 4; k++) {
          const t = (lo + hi) / 2;
          if (below(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) hi = t; else lo = t;
        }
        const t = hi;
        out[j * 3] = ax + (bx - ax) * t; out[j * 3 + 1] = ay + (by - ay) * t; out[j * 3 + 2] = az + (bz - az) * t;
        return j + 1;
      }
    }
  }
  return n;
}
