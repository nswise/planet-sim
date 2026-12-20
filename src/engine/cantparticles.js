// SPELL LOOKS: a fixed pool of short-lived spell particles (sparks, embers, motes,
// smoke, shards, streaks), stepped on typed arrays with no allocation per frame. Pure
// (no three.js): cantvisual.js draws it as instanced quads (one draw call a pool);
// tests/cantfeel.test.mjs and tests/spellfx.test.mjs time it in node.
//
// Positions are kept in metres from the moon's centre (Float64) and written out
// relative to the eye (Float32) for the GPU, like everything else in the engine.
// Motions: 0 ballistic (gravity toward the centre x grav, air drag), 1 converge on a
// target point (pull streaks), 2 orbit a centre while rising (wind, veil, wards).
// Each particle has a size and a colour at birth and at death (blended over its life),
// an atlas sprite (spellatlas.js), a spin, a stretch along its motion (sparks and
// streaks become lines) and a flicker (the Unnamed's wrongness).
// The pool never grows: a burst that does not fit is simply thinner.

const STRIDE = 30;
// x y z vx vy vz age life size0 size1 r0 g0 b0 r1 g1 b1 a drag grav tx ty tz mode spin sprite rot rotv stretch flicker fadeIn
export const P = {
  X: 0, Y: 1, Z: 2, VX: 3, VY: 4, VZ: 5, AGE: 6, LIFE: 7, SIZE: 8, SIZE1: 9, R: 10, G: 11, B: 12, R1: 13, G1: 14, B1: 15,
  A: 16, DRAG: 17, GRAV: 18, TX: 19, TY: 20, TZ: 21, MODE: 22, SPIN: 23, SPRITE: 24, ROT: 25, ROTV: 26, STRETCH: 27, FLICKER: 28, FADEIN: 29,
};
export const SPRITE_NO_NEAR_FADE = 16;   // added to a sprite index: not faded near the eye (the hand)

// A spawn description, reused by emitters (no object per particle).
export function particleSpec() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 0.1, size1: -1, c0: 0xffffff, c1: -1, alpha: 1, drag: 1.2, grav: 1,
    mode: 0, tx: 0, ty: 0, tz: 0, spin: 0, sprite: 1, rot: 0, rotv: 0, stretch: 0, flicker: 0, fadeIn: 0.1 };
}

export class ParticlePool {
  // cap: particles; extra: slots after them in the GPU arrays that the owner fills
  // itself each frame (cantvisual.js's flares: the hand, orbs, flying heads).
  constructor(cap = 1024, extra = 0) {
    this.cap = cap;
    this.extra = extra;
    this.d = new Float64Array(cap * STRIDE);
    this.n = 0;                                   // live particles are 0..n-1 (swap-remove keeps them packed)
    const g = cap + extra;
    this.pos = new Float32Array(g * 3);           // eye-relative, for the GPU
    this.vel = new Float32Array(g * 3);           // for the stretch along the motion
    this.col = new Float32Array(g * 4);           // rgb + alpha
    this.misc = new Float32Array(g * 4);          // size, sprite, rotation, stretch
    this.siz = this.misc;                         // (old name)
    this.dropped = 0;                             // spawns refused because the pool was full
  }

  // The old call (cantvisual.js before the spell-looks pass, and tests): one colour,
  // a soft ember sprite, embers shrink and smoke (grav < 0) grows.
  add(x, y, z, vx, vy, vz, life, size, hex, alpha = 1, drag = 1.2, grav = 1, mode = 0, tx = 0, ty = 0, tz = 0, spin = 0) {
    const s = this._s || (this._s = particleSpec());
    s.x = x; s.y = y; s.z = z; s.vx = vx; s.vy = vy; s.vz = vz; s.life = life; s.size = size; s.size1 = size * (grav < 0 ? 2.5 : 0.6);
    s.c0 = hex; s.c1 = -1; s.alpha = alpha; s.drag = drag; s.grav = grav; s.mode = mode; s.tx = tx; s.ty = ty; s.tz = tz; s.spin = spin;
    s.sprite = 1; s.rot = 0; s.rotv = 0; s.stretch = 0; s.flicker = 0; s.fadeIn = 0.1;
    return this.spawn(s);
  }

  // Add one from a spec; false when the pool is full.
  spawn(s) {
    if (this.n >= this.cap) { this.dropped++; return false; }
    const o = this.n * STRIDE, d = this.d;
    d[o] = s.x; d[o + 1] = s.y; d[o + 2] = s.z; d[o + 3] = s.vx; d[o + 4] = s.vy; d[o + 5] = s.vz;
    d[o + 6] = 0; d[o + 7] = Math.max(0.05, s.life); d[o + 8] = s.size; d[o + 9] = s.size1 >= 0 ? s.size1 : s.size;
    const c0 = s.c0, c1 = s.c1 >= 0 ? s.c1 : c0;
    d[o + 10] = ((c0 >> 16) & 255) / 255; d[o + 11] = ((c0 >> 8) & 255) / 255; d[o + 12] = (c0 & 255) / 255;
    d[o + 13] = ((c1 >> 16) & 255) / 255; d[o + 14] = ((c1 >> 8) & 255) / 255; d[o + 15] = (c1 & 255) / 255;
    d[o + 16] = s.alpha; d[o + 17] = s.drag; d[o + 18] = s.grav;
    d[o + 19] = s.tx; d[o + 20] = s.ty; d[o + 21] = s.tz; d[o + 22] = s.mode; d[o + 23] = s.spin;
    d[o + 24] = s.sprite; d[o + 25] = s.rot; d[o + 26] = s.rotv; d[o + 27] = s.stretch; d[o + 28] = s.flicker;
    d[o + 29] = Math.min(0.9, Math.max(0.001, s.fadeIn));
    this.n++;
    return true;
  }

  clear() { this.n = 0; }

  // Step every live particle by dt and write the eye-relative buffers.
  // g: gravity at the surface (m/s2); eye: {x,y,z}. Returns the live count.
  step(dt, g, eye) {
    const d = this.d, pos = this.pos, vel = this.vel, col = this.col, misc = this.misc;
    const ex = eye.x, ey = eye.y, ez = eye.z;
    let i = 0;
    while (i < this.n) {
      const o = i * STRIDE;
      const age = d[o + 6] + dt, life = d[o + 7];
      if (age >= life) {
        // swap-remove: move the last live particle here and look at it next
        const last = (this.n - 1) * STRIDE;
        if (last !== o) for (let k = 0; k < STRIDE; k++) d[o + k] = d[last + k];
        this.n--;
        continue;
      }
      d[o + 6] = age;
      let x = d[o], y = d[o + 1], z = d[o + 2], vx = d[o + 3], vy = d[o + 4], vz = d[o + 5];
      const mode = d[o + 22];
      const r = Math.hypot(x, y, z), ux = x / r, uy = y / r, uz = z / r;
      if (mode === 1) {
        // converge: spring toward the target, critically damped-ish
        const kx = d[o + 19] - x, ky = d[o + 20] - y, kz = d[o + 21] - z;
        vx += (kx * 9 - vx * 3.5) * dt; vy += (ky * 9 - vy * 3.5) * dt; vz += (kz * 9 - vz * 3.5) * dt;
      } else if (mode === 2) {
        // orbit the target axis (the local up through tx,ty,tz) while rising
        const kx = x - d[o + 19], ky = y - d[o + 20], kz = z - d[o + 21];
        const s = d[o + 23];
        const tx = uy * kz - uz * ky, ty = uz * kx - ux * kz, tz = ux * ky - uy * kx;   // up x radial
        vx += (tx * s - kx * 0.6) * dt; vy += (ty * s - ky * 0.6) * dt; vz += (tz * s - kz * 0.6) * dt;
      }
      const grav = d[o + 18] * g, drag = Math.max(0, 1 - d[o + 17] * dt);
      vx = (vx - ux * grav * dt) * drag; vy = (vy - uy * grav * dt) * drag; vz = (vz - uz * grav * dt) * drag;
      x += vx * dt; y += vy * dt; z += vz * dt;
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
      const rot = d[o + 25] + d[o + 26] * dt; d[o + 25] = rot;
      const k = age / life, fi = d[o + 29];
      // fade in fast, out smoothly
      let f = k < fi ? k / fi : (1 - k) / (1 - fi);
      f = f * f * (3 - 2 * f);
      const fl = d[o + 28];
      if (fl > 0) f *= 1 - fl * 0.5 * (1 + Math.sin(age * 53 + life * 97));
      const i3 = i * 3, i4 = i * 4;
      pos[i3] = x - ex; pos[i3 + 1] = y - ey; pos[i3 + 2] = z - ez;
      vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
      col[i4] = d[o + 10] + (d[o + 13] - d[o + 10]) * k;
      col[i4 + 1] = d[o + 11] + (d[o + 14] - d[o + 11]) * k;
      col[i4 + 2] = d[o + 12] + (d[o + 15] - d[o + 12]) * k;
      col[i4 + 3] = d[o + 16] * f;
      misc[i4] = d[o + 8] + (d[o + 9] - d[o + 8]) * k;
      misc[i4 + 1] = d[o + 24];
      misc[i4 + 2] = rot;
      misc[i4 + 3] = d[o + 27];
      i++;
    }
    return this.n;
  }
}
