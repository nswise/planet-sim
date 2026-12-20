// SPELL LOOKS: the fixed pools behind ground marks and trails. Pure (no three.js):
// cantvisual.js uploads their arrays to two instanced decal meshes and one ribbon
// mesh; tests/spellfx.test.mjs checks they never grow and what they write.
//
// DecalPool: flat quads lying on the ground (shock rings, ripples, seal glyphs, the
//   Eye's ring, Oumbra's branching, scorches, cracks, frost), each with its own size
//   over life (a ring grows, a pull's ring shrinks), spin, colour, fade and an
//   optional delay (Saal's slow second and third ripple). Full: the oldest goes.
// TrailPool: ribbons that face the eye. 'follow' trails grow behind something flying
//   (a BOLT, a streak, a falling star) and fade point by point; 'static' trails are
//   set once (lightning and its branches) and flicker out.
// Positions are metres from the moon's centre (Float64), written eye-relative (Float32).

const DS = 26;   // cx cy cz ax ay az bx by bz age life s0 s1 rot rotv r g b a sprite fadeIn fadeOut ease spare...
export class DecalPool {
  constructor(cap = 32) {
    this.cap = cap;
    this.d = new Float64Array(cap * DS);
    this.n = 0;
    this.pos = new Float32Array(cap * 3);
    this.ax = new Float32Array(cap * 3);
    this.bx = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.spr = new Float32Array(cap);
    this.evicted = 0;
  }

  // c: centre {x,y,z} (world); A, B: unit tangents on the ground (A x B = up);
  // s0 -> s1: half size in metres over the life; delay: seconds before it shows.
  add(c, A, B, sprite, hex, alpha, life, s0, s1, opt = null) {
    let i = this.n;
    if (i >= this.cap) {
      // replace the one nearest its end
      let best = 0, bk = -1;
      for (let j = 0; j < this.n; j++) { const o = j * DS, k = this.d[o + 9] / this.d[o + 10]; if (k > bk) { bk = k; best = j; } }
      i = best; this.evicted++;
    } else this.n++;
    const o = i * DS, d = this.d;
    d[o] = c.x; d[o + 1] = c.y; d[o + 2] = c.z;
    d[o + 3] = A.x; d[o + 4] = A.y; d[o + 5] = A.z; d[o + 6] = B.x; d[o + 7] = B.y; d[o + 8] = B.z;
    d[o + 9] = opt && opt.delay ? -opt.delay : 0; d[o + 10] = Math.max(0.05, life);
    d[o + 11] = s0; d[o + 12] = s1;
    d[o + 13] = opt && opt.rot ? opt.rot : 0; d[o + 14] = opt && opt.spin ? opt.spin : 0;
    d[o + 15] = ((hex >> 16) & 255) / 255; d[o + 16] = ((hex >> 8) & 255) / 255; d[o + 17] = (hex & 255) / 255;
    d[o + 18] = alpha; d[o + 19] = sprite;
    d[o + 20] = opt && opt.fadeIn !== undefined ? opt.fadeIn : 0.05;
    d[o + 21] = opt && opt.fadeOut !== undefined ? opt.fadeOut : 0.6;   // fraction of life when it starts to fade
    d[o + 22] = opt && opt.ease ? opt.ease : 2.5;                     // size easing: 1 - (1-k)^ease
    return i;
  }

  clear() { this.n = 0; }

  step(dt, eye) {
    const d = this.d;
    let i = 0;
    while (i < this.n) {
      const o = i * DS;
      const age = d[o + 9] + dt, life = d[o + 10];
      if (age >= life) {
        const last = (this.n - 1) * DS;
        if (last !== o) for (let k = 0; k < DS; k++) d[o + k] = d[last + k];
        this.n--;
        continue;
      }
      d[o + 9] = age;
      const i3 = i * 3, i4 = i * 4;
      const k = Math.max(0, age / life), fi = d[o + 20], fo = d[o + 21];
      let a = age < 0 ? 0 : k < fi ? k / fi : k > fo ? (1 - k) / (1 - fo) : 1;
      const e = 1 - Math.pow(1 - k, d[o + 22]);
      const s = d[o + 11] + (d[o + 12] - d[o + 11]) * e;
      const rot = d[o + 13] + d[o + 14] * Math.max(0, age), cr = Math.cos(rot) * s, sr = Math.sin(rot) * s;
      const Ax = d[o + 3], Ay = d[o + 4], Az = d[o + 5], Bx = d[o + 6], By = d[o + 7], Bz = d[o + 8];
      this.pos[i3] = d[o] - eye.x; this.pos[i3 + 1] = d[o + 1] - eye.y; this.pos[i3 + 2] = d[o + 2] - eye.z;
      this.ax[i3] = Ax * cr + Bx * sr; this.ax[i3 + 1] = Ay * cr + By * sr; this.ax[i3 + 2] = Az * cr + Bz * sr;
      this.bx[i3] = Bx * cr - Ax * sr; this.bx[i3 + 1] = By * cr - Ay * sr; this.bx[i3 + 2] = Bz * cr - Az * sr;
      this.col[i4] = d[o + 15]; this.col[i4 + 1] = d[o + 16]; this.col[i4 + 2] = d[o + 17]; this.col[i4 + 3] = d[o + 18] * a;
      this.spr[i] = d[o + 19];
      i++;
    }
    return this.n;
  }
}

// ---------------------------------------------------------------- trails
export class TrailPool {
  constructor(trails = 12, pts = 32) {
    this.T = trails; this.M = pts;
    this.p = new Float64Array(trails * pts * 3);    // points (oldest first, shifted when full)
    this.pt = new Float64Array(trails * pts);       // each point's age (s)
    this.cnt = new Int32Array(trails);
    this.active = new Uint8Array(trails);           // 0 free, 1 following, 2 released (fading), 3 static
    this.w = new Float32Array(trails);              // width (m)
    this.rgb = new Float32Array(trails * 3);
    this.a = new Float32Array(trails);
    this.fadeT = new Float32Array(trails);          // a point's life (follow) or the trail's life (static)
    this.age = new Float32Array(trails);
    this.flick = new Float32Array(trails);
    this.minSeg = new Float32Array(trails);
    this.t0 = new Float64Array(trails);             // start order (to steal the oldest)
    this.clock = 0;
    const V = trails * pts * 2;
    this.pos = new Float32Array(V * 3);
    this.col = new Float32Array(V * 4);
    this.index = new Uint16Array(trails * (pts - 1) * 6);
    for (let t = 0, m = 0; t < trails; t++) for (let j = 0; j < pts - 1; j++) {
      const a = (t * pts + j) * 2;
      this.index[m++] = a; this.index[m++] = a + 1; this.index[m++] = a + 2;
      this.index[m++] = a + 1; this.index[m++] = a + 3; this.index[m++] = a + 2;
    }
    this.drawCount = 0;     // indices to draw (up to the last trail in use)
    this.stolen = 0;
  }

  _take() {
    for (let t = 0; t < this.T; t++) if (!this.active[t]) return t;
    let best = 0;
    for (let t = 1; t < this.T; t++) if (this.t0[t] < this.t0[best]) best = t;
    this.stolen++;
    return best;
  }

  // A trail that follows something: push() points as it moves, release() at the end.
  start(hex, width, alpha, fadeT, minSeg = 0.15) {
    const t = this._take();
    this.active[t] = 1; this.cnt[t] = 0; this.age[t] = 0; this.flick[t] = 0;
    this.w[t] = width; this.a[t] = alpha; this.fadeT[t] = Math.max(0.05, fadeT); this.minSeg[t] = minSeg;
    this.rgb[t * 3] = ((hex >> 16) & 255) / 255; this.rgb[t * 3 + 1] = ((hex >> 8) & 255) / 255; this.rgb[t * 3 + 2] = (hex & 255) / 255;
    this.t0[t] = this.clock++;
    return t;
  }

  push(t, x, y, z) {
    if (t < 0 || this.active[t] !== 1) return;
    const M = this.M, b = t * M;
    let c = this.cnt[t];
    if (c > 0) {
      const o = (b + c - 1) * 3, dx = x - this.p[o], dy = y - this.p[o + 1], dz = z - this.p[o + 2];
      if (dx * dx + dy * dy + dz * dz < this.minSeg[t] * this.minSeg[t]) {   // too close: move the head instead
        if (c > 1) { this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.pt[b + c - 1] = 0; }
        return;
      }
    }
    if (c === M) {               // full: drop the oldest
      this.p.copyWithin(b * 3, (b + 1) * 3, (b + M) * 3);
      this.pt.copyWithin(b, b + 1, b + M);
      c = M - 1;
    }
    const o = (b + c) * 3;
    this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.pt[b + c] = 0;
    this.cnt[t] = c + 1;
  }

  release(t) { if (t >= 0 && this.active[t] === 1) this.active[t] = 2; }

  // A trail set once (lightning): pts world xyz (n points), visible for life seconds.
  setStatic(hex, width, alpha, life, pts, n, flicker = 0.6) {
    const t = this._take();
    const M = this.M, b = t * M, c = Math.min(n, M);
    for (let j = 0; j < c; j++) { this.p[(b + j) * 3] = pts[j * 3]; this.p[(b + j) * 3 + 1] = pts[j * 3 + 1]; this.p[(b + j) * 3 + 2] = pts[j * 3 + 2]; this.pt[b + j] = 0; }
    this.cnt[t] = c; this.active[t] = 3; this.age[t] = 0; this.flick[t] = flicker;
    this.w[t] = width; this.a[t] = alpha; this.fadeT[t] = Math.max(0.05, life); this.minSeg[t] = 0;
    this.rgb[t * 3] = ((hex >> 16) & 255) / 255; this.rgb[t * 3 + 1] = ((hex >> 8) & 255) / 255; this.rgb[t * 3 + 2] = (hex & 255) / 255;
    this.t0[t] = this.clock++;
    return t;
  }

  clear() { this.active.fill(0); this.cnt.fill(0); this.drawCount = 0; }

  // Age everything and write the ribbon vertices (eye at the origin: the width runs
  // across the trail, facing the eye).
  step(dt, eye) {
    const M = this.M, P = this.p, pos = this.pos, col = this.col;
    let lastUsed = -1;
    for (let t = 0; t < this.T; t++) {
      const st = this.active[t];
      const vb = t * M * 2;
      if (!st) continue;
      this.age[t] += dt;
      const b = t * M;
      let c = this.cnt[t];
      // age the points; a released trail drops its faded tail
      if (st !== 3) {
        for (let j = 0; j < c; j++) this.pt[b + j] += dt;
        let drop = 0;
        while (drop < c && this.pt[b + drop] >= this.fadeT[t]) drop++;
        if (drop) {
          P.copyWithin(b * 3, (b + drop) * 3, (b + c) * 3);
          this.pt.copyWithin(b, b + drop, b + c);
          c -= drop; this.cnt[t] = c;
        }
        if (st === 2 && c < 2) { this.active[t] = 0; this.cnt[t] = 0; this._blank(t); continue; }
      } else if (this.age[t] >= this.fadeT[t]) { this.active[t] = 0; this.cnt[t] = 0; this._blank(t); continue; }
      lastUsed = t;
      const r = this.rgb[t * 3], g = this.rgb[t * 3 + 1], bl = this.rgb[t * 3 + 2];
      let aT = this.a[t];
      if (st === 3) {
        const k = this.age[t] / this.fadeT[t];
        aT *= (1 - k) * (1 - k);
        if (this.flick[t] > 0 && Math.sin(this.age[t] * 90 + t) > 0.4) aT *= 1 - this.flick[t];
      }
      for (let j = 0; j < M; j++) {
        const v = (vb + j * 2) * 3, w4 = (vb + j * 2) * 4;
        if (j >= c) {              // unused: collapse onto the last point, clear
          const jj = Math.max(0, c - 1);
          const ox = P[(b + jj) * 3] - eye.x, oy = P[(b + jj) * 3 + 1] - eye.y, oz = P[(b + jj) * 3 + 2] - eye.z;
          pos[v] = pos[v + 3] = ox; pos[v + 1] = pos[v + 4] = oy; pos[v + 2] = pos[v + 5] = oz;
          col[w4 + 3] = col[w4 + 7] = 0;
          continue;
        }
        const o = (b + j) * 3;
        const px = P[o] - eye.x, py = P[o + 1] - eye.y, pz = P[o + 2] - eye.z;
        const jn = Math.min(c - 1, j + 1), jp = Math.max(0, j - 1);
        const tx = P[(b + jn) * 3] - P[(b + jp) * 3], ty = P[(b + jn) * 3 + 1] - P[(b + jp) * 3 + 1], tz = P[(b + jn) * 3 + 2] - P[(b + jp) * 3 + 2];
        let sx = ty * pz - tz * py, sy = tz * px - tx * pz, sz = tx * py - ty * px;
        const sl = Math.hypot(sx, sy, sz) || 1;
        // follow trails taper to the tail and fade by point age; static ones are even
        const kk = c > 1 ? j / (c - 1) : 1;
        const taper = st === 3 ? 0.6 + 0.4 * Math.sin(kk * Math.PI) : 0.15 + 0.85 * kk;
        const fa = st === 3 ? 1 : Math.max(0, 1 - this.pt[b + j] / this.fadeT[t]);
        const hw = this.w[t] * 0.5 * taper / sl;
        sx *= hw; sy *= hw; sz *= hw;
        pos[v] = px + sx; pos[v + 1] = py + sy; pos[v + 2] = pz + sz;
        pos[v + 3] = px - sx; pos[v + 4] = py - sy; pos[v + 5] = pz - sz;
        const a = aT * fa;
        col[w4] = col[w4 + 4] = r; col[w4 + 1] = col[w4 + 5] = g; col[w4 + 2] = col[w4 + 6] = bl;
        col[w4 + 3] = col[w4 + 7] = a;
      }
    }
    this.drawCount = (lastUsed + 1) * (M - 1) * 6;
    return lastUsed + 1;
  }

  _blank(t) {
    const vb = t * this.M * 2;
    for (let j = 0; j < this.M * 2; j++) this.col[(vb + j) * 4 + 3] = 0;
  }
}
