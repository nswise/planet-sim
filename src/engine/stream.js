// STREAM (fast flight): the pure rules lod.js uses to keep the ground loaded
// when the player moves fast (flight, and later speed spells and levitation).
// No three.js and no DOM here, so tests/stream.test.mjs can check them in node.
//
//  - Motion: the player's velocity, estimated from successive camera
//    positions (Terrain.update gets only the position), smoothed, and not
//    fooled by teleports (a jump to a new place is not a speed).
//  - minSplitLevel: the finest chunk level worth building at a speed. A chunk
//    at level l - 1 is only on screen inside the split radius of its level-l
//    parent (splitAt(l) x size(l)); at speed v it stays there about
//    radius / v seconds. Levels that would be gone in under DWELL_S seconds
//    are not built: at 300 m/s nobody sees 0.5 m detail, and those chunks are
//    most of the work (their count per second grows as v / chunk size).
//  - effDist / lookAhead: chunks are chosen and queued by their distance to
//    the camera's path over the next AHEAD_S seconds (a capsule from the
//    camera to the point ahead), so the ground in front is built before the
//    player gets there.
//  - priority: the queue order. Nearest (in chunk sizes) first, as before;
//    at speed, chunks left behind the camera go last.
//  - pickForWorker: among the next few chunks of about the same priority,
//    give a worker one next to a chunk it built lately, so its height-lattice
//    cache (field.js) already holds most of the nodes.
//  - workerCount: how many chunk workers for the machine's cores.

export const DWELL_S = 2.0;    // s: a level is built only if its chunks stay in use this long at this speed
export const HYST = 0.8;       // a finer level comes back only below 0.8 x its cut-off speed (no flicker)
export const AHEAD_S = 1.5;    // s: how far ahead along the motion chunks are chosen and queued
export const AHEAD_MAX = 200e3; // m: never look further ahead than this (orbit speeds)
export const V_MOVE = 1.0;     // m/s: below this the player counts as standing still
export const TAU_S = 0.25;     // s: smoothing time of the speed estimate

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The player's velocity (m/s, metres from the moon's centre), from the camera's
// successive positions and times (ms).
export class Motion {
  constructor() { this.reset(); this.t = NaN; this.x = NaN; this.y = 0; this.z = 0; }
  reset() { this.vx = 0; this.vy = 0; this.vz = 0; this.speed = 0; this.ix = 0; this.iy = 0; this.iz = 0; this.skipped = false; }
  update(x, y, z, tMs) {
    const dt = (tMs - this.t) / 1000;
    const px = this.x, py = this.y, pz = this.z;
    this.x = x; this.y = y; this.z = z; this.t = tMs;
    if (!(dt > 0) || px !== px) return this;      // first call, or no time passed
    if (dt > 0.5) { this.reset(); return this; }   // a stall (hidden tab, debugger): start again
    const ix = (x - px) / dt, iy = (y - py) / dt, iz = (z - pz) / dt;
    const jump = Math.hypot(x - px, y - py, z - pz);
    // a teleport: a big jump that fits neither the smoothed nor the last measured
    // velocity. Skip it; if the next frame moves at the same velocity again it
    // was real (a sudden boost, or orbit speeds from rest) and is taken at once.
    const dIx = Math.hypot(ix - this.ix, iy - this.iy, iz - this.iz), iv = Math.hypot(ix, iy, iz);
    const fitsLast = dIx < 0.3 * iv + 20;
    this.ix = ix; this.iy = iy; this.iz = iz;
    const dV = Math.hypot(ix - this.vx, iy - this.vy, iz - this.vz);
    if (jump > 200 && dV > 0.5 * iv + 50 && !(this.skipped && fitsLast)) {
      this.skipped = true;
      return this;
    }
    const a = this.skipped ? 1 : 1 - Math.exp(-dt / TAU_S);
    this.skipped = false;
    this.vx += (ix - this.vx) * a; this.vy += (iy - this.vy) * a; this.vz += (iz - this.vz) * a;
    this.speed = Math.hypot(this.vx, this.vy, this.vz);
    return this;
  }
}

// The finest level (>= 1) whose chunks may split into finer ones at this speed,
// beyond the splits the 2:1 rule forces: levels below it are not built.
// splitAt(l), sizeOf(l): the octree's (edits.js octree()); prev: last frame's
// answer, for the hysteresis.
export function minSplitLevel(speed, splitAt, sizeOf, levels, prev) {
  const need = speed * DWELL_S;
  let m = 1;
  while (m < levels - 1 && splitAt(m) * sizeOf(m) < need) m++;
  if (prev === undefined || m >= prev) return m;
  let mf = 1;                                       // finer again only with some margin
  while (mf < levels - 1 && HYST * splitAt(mf) * sizeOf(mf) < need) mf++;
  return Math.min(prev, Math.max(m, mf));
}

// The point the camera will be at in AHEAD_S seconds (into out), and the
// middle of the way there (into mid). Returns false when the player is
// (nearly) standing still: then the camera alone is used.
export function lookAhead(cam, motion, out, mid) {
  if (motion.speed < V_MOVE) return false;
  const lead = Math.min(motion.speed * AHEAD_S, AHEAD_MAX) / motion.speed;
  out.x = cam.x + motion.vx * lead; out.y = cam.y + motion.vy * lead; out.z = cam.z + motion.vz * lead;
  mid.x = (cam.x + out.x) / 2; mid.y = (cam.y + out.y) / 2; mid.z = (cam.z + out.z) / 2;
  return true;
}

// Distance from a point to the box [o, o + size]^3 (0 inside).
export function boxDistance(ox, oy, oz, size, p) {
  const dx = Math.max(ox - p.x, 0, p.x - (ox + size));
  const dy = Math.max(oy - p.y, 0, p.y - (oy + size));
  const dz = Math.max(oz - p.z, 0, p.z - (oz + size));
  return Math.hypot(dx, dy, dz);
}

// A chunk's distance to the camera's path (camera, mid, ahead): the nearest of
// the three. With ahead === null, the distance to the camera.
export function effDist(ox, oy, oz, size, cam, mid, ahead) {
  const d = boxDistance(ox, oy, oz, size, cam);
  if (!ahead) return d;
  return Math.min(d, boxDistance(ox, oy, oz, size, mid), boxDistance(ox, oy, oz, size, ahead));
}

// Queue order (smaller is sooner): the path distance in chunk sizes; at speed,
// chunks wholly behind the camera (against the motion) count up to 3x further.
export function priority(ox, oy, oz, size, cam, mid, ahead, motion) {
  let p = effDist(ox, oy, oz, size, cam, mid, ahead) / size;
  if (ahead && motion.speed > 10) {
    const h = size / 2, cx = ox + h - cam.x, cy = oy + h - cam.y, cz = oz + h - cam.z;
    const along = (cx * motion.vx + cy * motion.vy + cz * motion.vz) / motion.speed;
    if (along < -0.87 * size) p = p * (1 + 2 * smoothstep(10, 60, motion.speed)) + 0.5;
  }
  return p;
}

// Of candidate chunks c[0..n) ({ l, x, y, z }, best first), the index of the
// first one at the same level as, and touching (edge, face or corner), or the
// same as, a chunk in recent; 0 if none.
export function pickForWorker(c, n, recent) {
  for (let i = 0; i < n; i++) {
    const a = c[i];
    for (let j = 0; j < recent.length; j++) {
      const b = recent[j];
      if (b.l === a.l && Math.abs(b.x - a.x) <= 1 && Math.abs(b.y - a.y) <= 1 && Math.abs(b.z - a.z) <= 1) return i;
    }
  }
  return 0;
}

// Chunk workers for a machine with `cores` logical cores: one or two cores left
// for the page and the browser, at most 8 (each worker holds its own ~60 MB copy
// of the world map and a ~10 MB height cache).
export function workerCount(cores) {
  const c = cores || 4;
  return c >= 8 ? Math.min(8, c - 2) : Math.max(2, Math.min(6, c - 1));
}
