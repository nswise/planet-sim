// LANDFORMS: mountains, cliffs, gullies and scree (see index.js for ctx).
// Real-world relief added on top of the plates, hills, rivers and layered cliffs:
//   1. inselbergs: isolated granite domes and koppies standing out of old plains
//   2. fault scarps (tilted fault blocks near plate edges, like the Basin and
//      Range) and great escarpments at the edges of uplands
//   3. glacial horns and aretes: cirques carved into glaciated peaks leave
//      knife-edge ridges that meet in pyramidal horns
//   4. hanging valleys: side valleys cut into a glacial trough's wall whose
//      floors end high above the trough's floor
//   5. ravines and gullies: steep V-cuts on hillsides, deeper in soft rock
//   6. hoodoos: clusters of rock pillars with hard caps in dry layered rock
//   7. scree: talus aprons at the angle of repose (32-34 deg) at the foot of the
//      scarps and cirque walls, and loose rock below mountain faces
//   8. boulder fields: frost-shattered blocks on cold uplands (cover only)
// Raised features (inselbergs, scarps) fade out near rivers, lakes and the
// sea, so they never raise a channel or ground below the water nearby; the
// rest only lower the ground, never below the floor of the valley around them.
// Each feature has a mask (exported for tests) that is 0 where it cannot be,
// and the column returns at once where every mask is 0.
import { sampleMap } from '../tectonics.js';
import { RR, clamp, smooth, keep, reliefNoises, hash3, pillars, quakeBounds, ND } from './relief-noise.js';

// (plain numbers: minerals.js imports planet.js, which imports this file)
const SAND = 2, GRAVEL = 3, LIMESTONE = 5, GRANITE = 8;
export const TAN_REPOSE = Math.tan(34 * Math.PI / 180); // scree's angle of repose
const TAN_FACE = Math.tan(65 * Math.PI / 180);          // fresh fault and cliff faces
const TAN_CIRQUE = Math.tan(32 * Math.PI / 180);        // finer scree below cirque walls
const NOISE_GRAD_MAX = 8;                               // steepest the relief noises get (per unit; measured 7.6)

// What the last relief() call did, per feature (0..1 weights, for probes and tests).
export const RLAST = { scarp: 0, escarp: 0, insel: 0, horn: 0, hang: 0, ravine: 0, gully: 0, hoodoo: 0, scree: 0, boulder: 0, dh: 0 };

// ---- masks: 0 where the feature cannot be ----
// q: the map's quake level (0..1, plate edges), base: map height (m), mnt: mountains 0..1
export function scarpMask(q, base, mnt) {
  if (q <= 0.3 || base <= 20) return 0;
  return smooth(0.3, 0.55, q) * smooth(20, 120, base) * (1 - 0.6 * smooth(0.4, 0.8, mnt));
}
export function escarpMask(base, mnt, q) {
  if (base <= 250 || mnt >= 0.4 || q >= 0.5) return 0;
  return smooth(250, 600, base) * (1 - smooth(0.2, 0.4, mnt)) * (1 - smooth(0.3, 0.5, q));
}
// old, dry-ish plains away from mountains, layered rock and ice
export function inselMask(base, mnt, lay, glac, moist) {
  if (base <= 30 || base >= 2000 || mnt >= 0.3 || lay >= 0.45 || glac >= 0.35 || moist >= 0.8) return 0;
  return smooth(30, 120, base) * (1 - smooth(1200, 2000, base)) * (1 - smooth(0.12, 0.3, mnt))
    * (1 - smooth(0.2, 0.45, lay)) * (1 - smooth(0.15, 0.35, glac)) * (1 - smooth(0.6, 0.8, moist));
}
export function hornMask(glac, mnt) {
  if (glac <= 0.25 || mnt <= 0.25) return 0;
  return smooth(0.25, 0.55, glac) * smooth(0.25, 0.5, mnt);
}
// hw: half width of the nearest river (m), rel: ground above its water (m)
export function hangMask(glac, hw, rel) {
  if (glac <= 0.2 || hw <= 5 || rel <= 120) return 0;
  return smooth(0.2, 0.45, glac) * smooth(5, 14, hw) * smooth(120, 250, rel);
}
// rr: ground above the valley floor around it (m)
export function ravineMask(rr) { return rr <= 15 ? 0 : smooth(15, 120, rr); }
export function gullyMask(rr) { return rr <= 5 ? 0 : smooth(5, 40, rr); }
export function hoodooMask(lay, moist, temp) {
  if (lay <= 0.3 || moist >= 0.4 || temp <= -2) return 0;
  return smooth(0.3, 0.5, lay) * (1 - smooth(0.25, 0.4, moist)) * smooth(-2, 4, temp);
}
// mw: mountain weight 0..1, rel: height above the valley floor over the possible relief
export function screeMask(mw, rel) {
  if (mw <= 0.35 || rel <= 0.04 || rel >= 0.32) return 0;
  return smooth(0.35, 0.6, mw) * smooth(0.04, 0.08, rel) * (1 - smooth(0.22, 0.32, rel));
}
export function boulderMask(temp, base, mnt) {
  if (temp >= 3 || temp <= -16 || base <= 300 || mnt >= 0.5) return 0;
  return (1 - smooth(-1, 3, temp)) * smooth(-16, -11, temp) * smooth(300, 700, base) * (1 - smooth(0.3, 0.5, mnt));
}

// ---- profiles ----
// A fault scarp of throw T (m) at d metres from its trace (up side +), with
// a talus apron at the angle of repose over its lower third. SCR[1] is how
// far the talus stands above the bare face (m): > 0 on scree.
const SCR = [0, 0];
export function scarpProfile(d, T, minWave) {
  SCR[0] = 0; SCR[1] = 0;
  if (T <= 0.01) return SCR;
  const Wf = 1.5 * Math.max(T / TAN_FACE, 0.5 * minWave); // smoothstep: steepest slope T * 1.5 / Wf = tan 65
  const face = d <= 0 ? 0 : T * smooth(0, Wf, d);
  const Ha = 0.38 * T, dInt = 0.4243 * Wf; // the face is Ha high at dInt (smoothstep(0.4243) = 0.38)
  const talus = clamp(Ha + (d - dInt) * TAN_REPOSE, 0, Ha);
  SCR[0] = Math.max(face, talus); SCR[1] = talus - face;
  return SCR;
}

// Tilted fault blocks: open, gently sinuous linear fault strike coordinates
// (domain-warped directional planes, so faults form natural Basin-and-Range
// ridges and escarpments instead of closed oval contour rings). TB = [height, scree height].
const TB = [0, 0];
function tiltedBlocks(nd, sd, px, py, pz, ux, uy, uz, L, o, K, T, minWave) {
  // Choose a deterministic strike normal per seed & offset (orthogonal-ish across the sphere)
  const a0 = hash3(sd, Math.round(o * 100), 3, 7) * 6.2831853;
  const az = hash3(sd, Math.round(o * 100), 11, 19) * 1.4 - 0.7;
  const ar = Math.sqrt(Math.max(0.01, 1 - az * az));
  const ax = ar * Math.cos(a0), ay = az, az2 = ar * Math.sin(a0);
  // Linear coordinate along strike normal + gentle 3D noise warp (warp < 0.35 so gradient never vanishes -> no closed rings!)
  const wL = L * 1.4;
  const n = nd(px / wL + o, py / wL - o, pz / wL + 0.5 * o);
  const coord = (px * ax + py * ay + pz * az2) / L + 0.34 * n;
  const gx = ax / L + 0.34 * ND[0] / wL, gy = ay / L + 0.34 * ND[1] / wL, gz = az2 / L + 0.34 * ND[2] / wL;
  const gr = gx * ux + gy * uy + gz * uz; // the gradient along the ground (per metre)
  const g = Math.max(0.15 / L, Math.hypot(gx - gr * ux, gy - gr * uy, gz - gr * uz));
  const s = coord * K, i = Math.floor(s), u = s - i, dm = 1 / (K * g);
  const Ti = T * (0.35 + 0.65 * hash3(sd, i, 17, 3)), Tn = T * (0.35 + 0.65 * hash3(sd, i + 1, 17, 3));
  const a = scarpProfile(u * dm, Ti, minWave), ha = a[0] * (1 - u), sa = a[1] > 0.3 ? a[1] * (1 - u) : 0;
  const b = scarpProfile((u - 1) * dm, Tn, minWave), hb = b[0], sb = b[1] > 0.3 ? b[1] : 0;
  if (hb > ha) { TB[0] = hb; TB[1] = sb; } else { TB[0] = ha; TB[1] = sa; }
  return TB;
}
// Natural monadnock / inselberg profile: smooth foot (no white cliff ring), rising into a bold dome
const prof = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t) * (0.4 + 0.6 * t));

export function relief(ctx) {
  const L = RLAST;
  L.scarp = L.escarp = L.insel = L.horn = L.hang = L.ravine = L.gully = L.hoodoo = L.scree = L.boulder = L.dh = 0;
  const h0 = ctx.h, wl = ctx.wl, base = ctx.base;
  if (h0 < wl + 0.2 || base < -20) return; // under water, or the sea floor
  const shape = ctx.shape, map = ctx.map;
  const NZ = reliefNoises(shape.seed), N = NZ.n, ND3 = NZ.d, sd = NZ.seed;
  const x = ctx.x, y = ctx.y, z = ctx.z, px = x * RR, py = y * RR, pz = z * RR, minWave = ctx.minWave;
  const mnt = ctx.mnt, glac = ctx.glac, lay = ctx.layered, riv = ctx.riv;
  let h = h0, cover = -1, rock = -1, rockDepth = 0;

  // where ground may be raised: not in or beside a river's channel, not on
  // ground at or below the water nearby (lakes, flood plains, the shore)
  let guard = ctx.chan > 0 ? 0 : smooth(wl + 0.5, wl + 8, h0);
  if (guard > 0 && ctx.floorLev > -1e8) guard *= smooth(ctx.floorLev + 1, ctx.floorLev + 15, h0);
  if (guard > 0 && riv.bd < 1e8) guard *= smooth(40, 500, riv.bd - riv.hw); // (from the bank: no jump between rivers)
  const floor = Math.max(base, wl); // the valley floor around (the map's height is the valley floor)
  const mwx = clamp(mnt * 1.3 + 0.8 * smooth(900, 3600, base), 0, 1); // planet.js's mountain weight
  const rmax = mwx * (2200 + 700 * mwx) + 1;                         // the mountains' possible relief

  // ---- 2. fault scarps and escarpments (raise) ----
  if (guard > 0 && base > 20) {
    // the quake level only matters above 0.3: skip the lookup where no grid point near has it
    const qb = map && map.quake ? quakeBounds(map) : null;
    const q = qb && qb.hi[ctx.node] > 0.3 ? sampleMap(map, map.quake, x, y, z) : 0;
    const ms = scarpMask(q, base, mnt) * keep(20000, minWave);
    if (ms > 0) {
      const along = smooth(-0.15, 0.3, N[1](px / 110000 + 3.1, py / 110000, pz / 110000)); // faults end
      if (along > 0) {
        const tb = tiltedBlocks(ND3[0], sd, px, py, pz, x, y, z, 50000, 1.7, 3, (40 + 200 * q) * ms * along, minWave);
        h = h0 + guard * tb[0];
        L.scarp = ms * along;
        if (tb[1] * guard > 0.5) { cover = GRAVEL; L.scree = 1; }
      }
    }
    const me = escarpMask(base, mnt, q) * keep(40000, minWave);
    if (me > 0) {
      const reg = smooth(0.2, 0.45, N[1](px / 400000 - 7.7, py / 400000, pz / 400000));
      if (reg > 0) {
        const tb = tiltedBlocks(ND3[1], sd ^ 0x1234, px, py, pz, x, y, z, 140000, 5.3, 1, 380 * me * reg, minWave);
        const w = guard * tb[0];
        if (w > h - h0) {
          h = h0 + w; cover = -1; L.scree = 0;
          if (tb[1] * guard > 0.5) { cover = GRAVEL; L.scree = 1; }
        }
        L.escarp = me * reg;
      }
    }
  }

  // ---- 1. inselbergs (raise) ----
  if (guard > 0 && base > 30 && base < 2000 && mnt < 0.3 && lay < 0.45 && glac < 0.35) {
    // Isolated rugged granite domes ~4.5 km apart with craggy irregular outlines (never uniform rings)
    const warp = 0.22 * N[6](px / 1800 - 3.1, py / 1800, pz / 1800 + 2.7);
    const n1 = N[5](px / 4400 + 9.3 + warp, py / 4400 + warp, pz / 4400 - warp);
    const k2 = n1 > 0.25 ? keep(500, minWave) * smooth(0.25, 0.4, n1) : 0; // koppies only round the domes
    const n2 = k2 > 0 ? N[6](px / 700, py / 700 - 4.1, pz / 700) : -1;
    if (n1 > 0.48 || n2 > 0.52) {
      const reg = smooth(0.18, 0.42, N[4](px / 350000 + 1.7, py / 350000, pz / 350000)); // old shields
      const mi = reg > 0 ? inselMask(base, mnt, lay, glac, shape.moisture(x, y, z)) * keep(1500, minWave) * reg : 0;
      if (mi > 0) {
        const t1 = clamp((n1 - 0.52) / 0.28, 0, 1), t2 = clamp((n2 - 0.52) / 0.28, 0, 1);
        if (t1 > 0 || t2 > 0) {
          const crag = 0.78 + 0.22 * N[6](px / 450, py / 450, pz / 450);
          const H1 = (120 + 200 * (0.5 + 0.5 * N[7](px / 9000, py / 9000 + 2.2, pz / 9000))) * crag;
          const w = guard * Math.max(H1 * prof(t1), 35 * prof(t2) * k2) * mi;
          if (w > h - h0) { h = h0 + w; if (L.scree) { cover = -1; L.scree = 0; } } // the dome stands over any scarp's scree
          L.insel = mi;
          if (mi > 0.4 && t1 > 0.2) { rock = GRANITE; rockDepth = 400; }
        } else if (mi > 0.4) { cover = GRAVEL; L.boulder = 1; } // fallen blocks round the foot
      }
    }
  }

  let rr = h - floor;

  // ---- 3. horns and aretes (lower) ----
  const mh = hornMask(glac, mnt) * keep(2500, minWave);
  if (mh > 0 && rr > 0.25 * rmax) {
    const A = 0.45 * mh * (rr - 0.25 * rmax); // cirques bite deepest near the tops
    // distances to the crest lines of two noises (zero lines), measured so
    // they never change faster than 1 m per m (|value| / steepest gradient):
    // walls are steeper where the noise is, and the scree never steeper than its angle
    const d1 = Math.abs(N[2](px / 6500 + 21.7, py / 6500 - 21.7, pz / 6500 + 10.9)) * 6500 / NOISE_GRAD_MAX;
    const d2 = Math.abs(N[3](px / 5200 - 13.3, py / 5200 + 13.3, pz / 5200 - 6.7)) * 5200 / NOISE_GRAD_MAX;
    const dc = Math.min(d1, d2), dx = Math.max(d1, d2), Wc = 220;
    // knife edges along both crest families; away from where they cross, the
    // crests drop a little, so each crossing stands as a horn
    const drop = 0.25 * smooth(0, 3000, dx);
    const cf = h - A * (0.75 + drop); // the cirque's floor
    const hc = h - A * (0.75 * Math.pow(smooth(0, Wc, dc), 0.8) + drop);
    // scree at the foot of the cirque walls, a third of the way up them
    const Wa = 0.25 * A / TAN_CIRQUE;
    const ht = Math.min(cf + Math.max(0, Wc + Wa - dc) * TAN_CIRQUE, cf + 0.35 * A);
    h = Math.max(hc, Math.min(h, ht));
    if (ht > hc + 0.5) { cover = GRAVEL; L.scree = 1; }
    L.horn = mh;
    rr = h - floor;
  }

  // ---- 4. hanging valleys (lower) ----
  if (glac > 0.2 && riv.bd < 1e8 && riv.hw > 5) {
    const rel = h - riv.w;
    const edge = riv.edge, Wu = edge + Math.min(2500, 120 + 40 * riv.hw / 1.3); // the trough's floor, as planet.js
    const mg = hangMask(glac, riv.hw, rel) * smooth(edge, Wu, riv.bd) * (1 - smooth(Wu + 4000, Wu + 6000, riv.bd)) * keep(700, minWave);
    if (mg > 0) {
      const an = Math.abs(N[4](px / 3000 - 5.5, py / 3000, pz / 3000 + 8.8)), Wn = 350 * 1.5 / 3000; // notches ~350 m wide
      if (an < Wn) {
        const hf = riv.w + 150 + 0.08 * Math.max(0, riv.bd - Wu); // the hanging floor: well above the trough, rising gently
        const c = (1 - smooth(0.45 * Wn, Wn, an)) * mg;
        if (c > 0 && h > hf) { h -= (h - hf) * c; L.hang = c; rr = h - floor; }
      }
    }
  }

  // ---- 6. hoodoos (the ground wears down round the capped pillars) ----
  if (lay > 0.3 && rr > 8 && minWave < 8) {
    const moist = shape.moisture(x, y, z);
    const mo = hoodooMask(lay, moist, shape.temperature(y, h)) * smooth(8, 40, rr) * keep(8, minWave);
    if (mo > 0) {
      const reg = smooth(0.15, 0.4, N[7](px / 2500 + 4.4, py / 2500, pz / 2500));
      if (reg > 0) {
        const P = pillars(sd ^ 0x600d, px, py, pz, x, y, z, 11);
        const D = Math.min(12 + 18 * reg, 0.6 * rr) * mo * reg;
        h -= D * (1 - P[0]);
        L.hoodoo = mo * reg;
        if (P[1] > 0.5 && D > 3) { rock = LIMESTONE; rockDepth = 1.5 + 2 * P[2]; } // the hard cap
        else if (D > 3 && cover < 0) cover = SAND;
        rr = h - floor;
      }
    }
  }

  // ---- 5. ravines and gullies (lower) ----
  const soft = 0.45 + 0.55 * Math.max(lay, 1 - smooth(0.2, 0.6, mwx)); // soft rock cuts deeper
  const mr = ravineMask(rr) * keep(90, minWave);
  if (mr > 0) {
    const n = Math.abs(N[0](px / 1100 + 2.9, py / 1100, pz / 1100)), W = 45 * 1.5 / 1100;
    const reg = n < W ? smooth(-0.3, 0.1, N[5](px / 8000, py / 8000 - 6.6, pz / 8000)) : 0;
    if (reg > 0) {
      {
        const D = Math.min(30 * soft, 0.3 * rr) * mr * reg * (1 - n / W);
        h -= D; rr -= D; L.ravine = mr * reg;
      }
    }
  }
  const mgy = gullyMask(rr) * keep(14, minWave);
  if (mgy > 0) {
    const n = Math.abs(N[1](px / 220 - 1.3, py / 220, pz / 220 + 5.1)), W = 7 * 1.5 / 220;
    if (n < W) { h -= Math.min(5 * soft, 0.25 * rr) * mgy * (1 - n / W); L.gully = mgy; }
  }

  // ---- 7, 8. loose rock below mountain faces, boulder fields (cover only) ----
  if (cover < 0 && mwx > 0.35) {
    const ms = screeMask(mwx, rr / rmax);
    if (ms > 0.3 && N[6](px / 350 + 7.1, py / 350, pz / 350) > 0.25 - 0.4 * ms) { cover = GRAVEL; L.scree = 1; } // talus cones
  }
  const warm = (25 - 0.0051 * Math.max(0, h)) / 48; // |y| ** 1.4 below this: warmer than 3 C
  if (cover < 0 && base > 300 && mnt < 0.5 && Math.abs(y) >= warm) {
    const mb = boulderMask(shape.temperature(y, h), base, mnt);
    if (mb > 0.3 && N[3](px / 1500 - 2.2, py / 1500, pz / 1500) > 0.55 - 0.3 * mb) { cover = GRAVEL; L.boulder = 1; }
  }

  // never below the river or lake nearby, never raised in a channel
  if (h < h0 && ctx.floorLev > -1e8 && h < ctx.floorLev + 0.5) h = Math.min(h0, ctx.floorLev + 0.5);
  if (ctx.chan > 0 && h > h0) h = h0;
  ctx.h = h; L.dh = h - h0;
  if (cover >= 0) ctx.cover = cover;
  if (rock >= 0) { ctx.rock = rock; ctx.rockDepth = rockDepth; }
}
