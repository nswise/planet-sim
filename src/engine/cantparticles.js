// CAST FEEL: a fixed pool of short-lived spell particles (embers, dust, chips, motes,
// streaks), stepped on typed arrays with no allocation per frame. Pure (no three.js):
// cantvisual.js draws it as THREE.Points; tests/cantfeel.test.mjs times it in node.
//
// Positions are kept in metres from the moon's centre (Float64) and written out
// relative to the eye (Float32) for the GPU, like everything else in the engine.
// Motions: 0 ballistic (gravity toward the centre x grav, air drag), 1 converge on a
// target point (pull streaks), 2 orbit a centre while rising (wind, veil, wards).

const STRIDE = 20;   // x y z vx vy vz age life size r g b a drag grav tx ty tz mode spin
export const P = { X: 0, Y: 1, Z: 2, VX: 3, VY: 4, VZ: 5, AGE: 6, LIFE: 7, SIZE: 8, R: 9, G: 10, B: 11, A: 12, DRAG: 13, GRAV: 14, TX: 15, TY: 16, TZ: 17, MODE: 18, SPIN: 19 };

export class ParticlePool {
  constructor(cap = 1024) {
    this.cap = cap;
    this.d = new Float64Array(cap * STRIDE);
    this.n = 0;                       // live particles are 0..n-1 (swap-remove keeps them packed)
    this.pos = new Float32Array(cap * 3);   // eye-relative, for the GPU
    this.col = new Float32Array(cap * 4);   // rgb + alpha
    this.siz = new Float32Array(cap);
  }

  // Add one; returns false when the pool is full (the oldest are not evicted: a burst
  // that does not fit is simply thinner, which is cheaper than shuffling).
  add(x, y, z, vx, vy, vz, life, size, hex, alpha = 1, drag = 1.2, grav = 1, mode = 0, tx = 0, ty = 0, tz = 0, spin = 0) {
    if (this.n >= this.cap) return false;
    const o = this.n * STRIDE, d = this.d;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
    d[o + 6] = 0; d[o + 7] = Math.max(0.05, life); d[o + 8] = size;
    d[o + 9] = ((hex >> 16) & 255) / 255; d[o + 10] = ((hex >> 8) & 255) / 255; d[o + 11] = (hex & 255) / 255;
    d[o + 12] = alpha; d[o + 13] = drag; d[o + 14] = grav;
    d[o + 15] = tx; d[o + 16] = ty; d[o + 17] = tz; d[o + 18] = mode; d[o + 19] = spin;
    this.n++;
    return true;
  }

  clear() { this.n = 0; }

  // Step every live particle by dt and write the eye-relative buffers.
  // g: gravity at the surface (m/s2); eye: {x,y,z}. Returns the live count.
  step(dt, g, eye) {
    const d = this.d, pos = this.pos, col = this.col, siz = this.siz;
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
      const mode = d[o + 18];
      const r = Math.hypot(x, y, z), ux = x / r, uy = y / r, uz = z / r;
      if (mode === 1) {
        // converge: spring toward the target, critically damped-ish
        const kx = d[o + 15] - x, ky = d[o + 16] - y, kz = d[o + 17] - z;
        vx += (kx * 9 - vx * 3.5) * dt; vy += (ky * 9 - vy * 3.5) * dt; vz += (kz * 9 - vz * 3.5) * dt;
      } else if (mode === 2) {
        // orbit the target axis (the local up through tx,ty,tz) while rising
        const kx = x - d[o + 15], ky = y - d[o + 16], kz = z - d[o + 17];
        const s = d[o + 19];
        // tangential push: up x radial
        const tx = uy * kz - uz * ky, ty = uz * kx - ux * kz, tz = ux * ky - uy * kx;
        vx += (tx * s - kx * 0.6) * dt; vy += (ty * s - ky * 0.6) * dt; vz += (tz * s - kz * 0.6) * dt;
      }
      const grav = d[o + 14] * g, drag = Math.max(0, 1 - d[o + 13] * dt);
      vx = (vx - ux * grav * dt) * drag; vy = (vy - uy * grav * dt) * drag; vz = (vz - uz * grav * dt) * drag;
      x += vx * dt; y += vy * dt; z += vz * dt;
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
      const k = age / life;
      // fade in fast, out slow; sizes grow a little as they fade (smoke, mist) or shrink (embers)
      const fade = k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9;
      const i3 = i * 3, i4 = i * 4;
      pos[i3] = x - eye.x; pos[i3 + 1] = y - eye.y; pos[i3 + 2] = z - eye.z;
      col[i4] = d[o + 9]; col[i4 + 1] = d[o + 10]; col[i4 + 2] = d[o + 11]; col[i4 + 3] = d[o + 12] * fade;
      siz[i] = d[o + 8] * (grav < 0 ? 1 + k * 1.5 : 1 - 0.4 * k);
      i++;
    }
    return this.n;
  }
}
