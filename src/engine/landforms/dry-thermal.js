// LANDFORMS (drylands.js): hot ground on land, where volcanism or the giant's
// tidal heating is strong: hot springs on stepped sinter (travertine) mounds,
// geyser cones with a water-filled vent, and fumarole fields of small steaming
// pits and mud pots crusted with sulphur. Terrain only: the steam, the
// eruptions and the warm water are for the effects and weather code.
import { RM, smooth, keep, MID, cellFeature, featDist, mapAt, mget } from './dry-util.js';

// How hot the ground is for springs, 0..1: from the map's volcanism (0..1) and
// tidal heat (W/m2; about 1.3 median on land, 4 at the 90th percentile).
export function heatMask(volc, tidal) {
  return Math.max(smooth(0.3, 0.6, volc), smooth(3.5, 7, tidal));
}

export const HOT_OUT = { kind: -1, w: 0 }; // kind: 0 hot spring, 1 geyser, 2 fumaroles
const HOT_C = 2400, HOT_M = 320;
const FU = [0, 0, 0];

export function hotGround(ctx, D, heatHere) {
  HOT_OUT.kind = -1; HOT_OUT.w = 0;
  if (heatHere <= 0 || ctx.minWave > 160) return;
  const px = ctx.x * RM, py = ctx.y * RM, pz = ctx.z * RM;
  const F = cellFeature(D.seed, px, py, pz, HOT_C, HOT_M, HOT_M, 700);
  if (F.s <= 0 || F.r0 > 0.65) return;
  const d = featDist(px, py, pz, ctx.x, ctx.y, ctx.z);
  if (d > HOT_M) return;
  const riv = ctx.riv;
  if (riv.bd < riv.edge + 60) return;
  if (ctx.wl > ctx.h - 0.2) return; // not under water
  // the feature's own place decides whether it exists, so all of it agrees
  const map = ctx.map, l = Math.hypot(F.fx, F.fy, F.fz);
  FU[0] = F.fx / l; FU[1] = F.fy / l; FU[2] = F.fz / l;
  mapAt(map, FU[0], FU[1], FU[2]);
  const heat = heatMask(mget(map.volc), mget(map.tidal));
  if (F.r0 > 0.65 * heat || mget(map.height) < 5) return;
  const w = smooth(0, 0.3, F.s) * smooth(0, 0.15, 0.65 * heat - F.r0);
  if (w <= 0) return;
  const h0 = ctx.h;
  const kind = F.r1 < 0.4 ? 0 : F.r1 < 0.7 ? 1 : 2;
  if (kind === 0) {
    // hot spring: a low mound of travertine in steps, a hot pool on top
    const rm = (50 + 90 * F.r2) * F.s, Hm = 4 + 8 * F.r3;
    if (d >= rm) return;
    const u = d / rm, zt = Hm * Math.pow(1 - u * u, 1.5);
    const kt = keep(3, ctx.minWave);
    const fz = zt - Math.floor(zt);
    // treads and risers, with a little lip at each tread's edge holding a pool of water
    const stepped = Math.floor(zt) + smooth(0.82, 1, fz) + 0.18 * Math.exp(-(((fz - 0.78) / 0.05) ** 2));
    const zq = zt + (stepped - zt) * kt;
    const rp = 0.22 * rm;
    const zr = Hm * Math.pow(1 - 0.22 * 0.22, 1.5);
    let hz = zq;
    if (d < rp) hz = Math.min(zq, zr - 1.4 * (1 - (d / rp) ** 2) - 0.2);
    ctx.h = h0 + hz * w;
    if (d < rp && w > 0.5) ctx.wl = Math.max(ctx.wl, h0 + zr * w - 0.3);
    if (w > 0.4) { ctx.cover = MID.TUFF; ctx.rock = MID.TUFF; ctx.rockDepth = hz + 2; }
  } else if (kind === 1) {
    // geyser: a sinter cone with a narrow vent full of hot water, on a flat sinter apron
    const rc = (14 + 16 * F.r2) * F.s, Hc = 1.5 + 3.5 * F.r3, ra = 2.6 * rc;
    if (d >= ra) return;
    const zc = d < rc ? Hc * Math.pow(1 - d / rc, 1.3) : 0;
    const rv = 1.3, kv = keep(rv * 2, ctx.minWave), zv = Hc * Math.pow(1 - rv / rc, 1.3);
    let hz = zc + 0.3 * (1 - smooth(rc, ra, d));
    if (d < rv) hz -= (zc - zv + 5 * (1 - (d / rv) ** 2)) * kv;
    ctx.h = h0 + hz * w;
    if (d < rv && kv > 0.5 && w > 0.5) ctx.wl = Math.max(ctx.wl, h0 + (zv + 0.3) * w - 0.6);
    if (w > 0.4) { ctx.cover = MID.TUFF; if (d < rc) { ctx.rock = MID.TUFF; ctx.rockDepth = hz + 1; } }
  } else {
    // fumarole field: a patch of altered, sulphur-crusted ground pocked with
    // steaming vents; some of the pits are mud pots
    const rf = (60 + 120 * F.r2) * F.s;
    if (d >= rf) return;
    const g = (1 - smooth(0.6 * rf, rf, d)) * w;
    let hz = 0.8 * g * D.nB(px / 9, py / 9 + F.r3 * 40, pz / 9);
    const P = cellFeature(D.seed, px, py, pz, 14, 3, 3, 720);
    let mud = false;
    if (P.s > 0 && P.r0 < 0.7) {
      const rpit = (1 + 1.6 * P.r1) * P.s, dp = featDist(px, py, pz, ctx.x, ctx.y, ctx.z);
      const kp = keep(rpit * 2, ctx.minWave);
      if (dp < rpit && kp > 0) {
        const dep = (1.2 + 1.8 * P.r2) * kp * g;
        hz -= dep * (1 - (dp / rpit) ** 2);
        if (P.r3 < 0.4 && g > 0.5) { mud = true; ctx.wl = Math.max(ctx.wl, h0 - 0.3 * dep); }
      }
    }
    ctx.h = h0 + hz;
    if (g > 0.3) ctx.cover = mud ? MID.CLAY : MID.SULFIDES;
  }
  HOT_OUT.kind = kind; HOT_OUT.w = w;
}
