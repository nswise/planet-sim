// LANDFORMS (drylands.js): hot and dry land. Salt flats (playas) in dry closed
// basins, wadis (rivers that only run after storms), sand seas (ergs) with
// crescent (barchan), transverse, linear (seif) and star dunes, desert
// pavement (reg), badlands and oases. Every part is a function of position
// and the column's climate (CL, filled by drylands.js) only.
import {
  RM, clamp, smooth, keep, MID, cellFeature, featDist, windAt, WIND, stripeDirs, SD_W, SD_S, STRIPE_DIRS, STRIPE_N,
  mapAt, mget,
} from './dry-util.js';

// ---- masks (0 outside their conditions) ----

// How dry the climate is, 0..1: moisture (the map's rain proxy, 0 dry .. 1 wet)
// below 0.44 starts to count, below 0.28 is full desert; monsoon coasts are wet.
export function aridity(m, monsoon = 0) { return (1 - smooth(0.28, 0.44, m)) * (1 - 0.9 * clamp(monsoon, 0, 1)); }
// Hot or warm desert: dry and a mean above about 5 C at the valley floor.
export function desertMask(arid, T) { return arid <= 0 || T <= 1 ? 0 : arid * smooth(1, 9, T); }
// Where dunes can be: deep desert, low relief, inland and not too high.
export function duneZone(desert, mnt, base, layered) {
  if (desert <= 0.45 || mnt >= 0.35 || base <= 15 || base >= 2600) return 0;
  return smooth(0.45, 0.75, desert) * (1 - smooth(0.12, 0.35, mnt)) * smooth(15, 80, base) * (1 - smooth(1800, 2600, base)) * (1 - 0.6 * clamp(layered, 0, 1));
}
// Dune kinds from the sand supply S and the wind's variability V (0..1 each):
// little sand: barchans; much sand and one wind: transverse ridges; two
// seasonal winds: linear dunes; winds from all round: star dunes.
export const DUNE_W = { bar: 0, tr: 0, lin: 0, star: 0, erg: 0 };
export function duneKinds(zone, S, V) {
  const W = DUNE_W;
  W.bar = zone * smooth(0, 0.15, S) * (1 - smooth(0.3, 0.55, S));
  const full = zone * smooth(0.3, 0.55, S);
  W.tr = full * (1 - smooth(0.3, 0.55, V));
  W.lin = full * smooth(0.3, 0.55, V) * (1 - smooth(0.62, 0.82, V));
  W.star = full * smooth(0.5, 0.75, S) * smooth(0.62, 0.82, V);
  W.erg = full;
  return W;
}
// Badlands: soft layered rock in a dry or semi-dry climate, away from the mountains.
export function badlandMask(m, T, layered, mnt, patch) {
  if (layered <= 0.25 || m >= 0.54 || T <= 3 || mnt >= 0.5) return 0;
  return (1 - smooth(0.34, 0.54, m)) * smooth(3, 10, T) * smooth(0.25, 0.55, layered) * (1 - smooth(0.3, 0.5, mnt)) * smooth(0.05, 0.35, patch);
}

// sand supply 0..1 at a unit direction (slow noise: sand seas hundreds of km wide)
export function sandSupply(D, x, y, z) {
  return smooth(-0.05, 0.45, 0.65 * D.nD(x * 6 + 4.1, y * 6, z * 6) + 0.35 * D.nD(x * 17, y * 17 + 8.3, z * 17));
}

// ---- dunes ----
// Height (m, >= 0) of the dunes at p (metres from the centre, on the sea-level
// sphere), u (its unit direction), for the kinds' weights W. The wind (WIND)
// must be set for u first.
const LIN_L = 1150, TR_L = 430, SMALL_L = 95, BAR_C = 560, STAR_C = 2300;
export function duneHeight(D, px, py, pz, x, y, z, W, S, minWave) {
  const wx = WIND[0], wy = WIND[1], wz = WIND[2];
  const cx = y * wz - z * wy, cy = z * wx - x * wz, cz = x * wy - y * wx; // across the wind
  let hd = 0;
  // linear (seif) dunes: long sharp ridges along the wind, joining in Y's
  const kL = keep(LIN_L * 0.5, minWave);
  if (W.lin > 0.01 && kL > 0) {
    stripeDirs(x, y, z, cx, cy, cz, 0.09);
    const H = (25 + 110 * smooth(0.3, 0.95, S)) * W.lin * kL;
    for (let k = 0; k < STRIPE_N; k++) {
      if (SD_W[k] <= 0) continue;
      const d = STRIPE_DIRS[k];
      const ph = (px * d[0] + py * d[1] + pz * d[2]) / LIN_L + 0.45 * D.nC(px / 4500 + k * 3.1, py / 4500, pz / 4500);
      const tri = 1 - Math.abs(2 * (ph - Math.floor(ph)) - 1);
      const r = tri > 0.3 ? Math.pow((tri - 0.3) / 0.7, 1.7) : 0;
      if (r <= 0) continue;
      const along = 0.45 + 0.55 * smooth(-0.45, 0.25, D.nD(px / 13000 + k * 7.7, py / 13000, pz / 13000 + 1.3));
      hd = Math.max(hd, H * SD_W[k] * r * along);
    }
  }
  // transverse (crescentic) ridges: across the wind, gentle upwind, a steep slip face downwind
  const kT = keep(TR_L * 0.4, minWave), kS = keep(SMALL_L * 0.4, minWave);
  if ((W.tr > 0.01 && kT > 0) || (W.erg > 0.01 && kS > 0)) {
    stripeDirs(x, y, z, wx, wy, wz, 0.09);
    const HT = (10 + 40 * S) * W.tr * kT, HS = (1.2 + 2.3 * S) * W.erg * kS;
    let tr = 0, sm = 0;
    for (let k = 0; k < STRIPE_N; k++) {
      if (SD_W[k] <= 0) continue;
      const d = STRIPE_DIRS[k], pd = (px * d[0] + py * d[1] + pz * d[2]) * SD_S[k];
      if (HT > 0) {
        const ph = pd / TR_L + 0.3 * D.nC(px / 560, py / 560 + k * 5.3, pz / 560);
        tr = Math.max(tr, SD_W[k] * slipProfile(ph - Math.floor(ph), 0.86));
      }
      if (HS > 0) {
        const ph = pd / SMALL_L + 0.35 * D.nC(px / 130 + k * 2.9, py / 130, pz / 130);
        sm = Math.max(sm, SD_W[k] * slipProfile(ph - Math.floor(ph), 0.8));
      }
    }
    hd = Math.max(hd, HT * tr * (0.75 + 0.25 * D.nD(px / 1500, py / 1500 + 2.2, pz / 1500)));
    hd += HS * sm; // small dunes ride on everything
  }
  // barchans: lone crescents with their horns pointing downwind (two offset grids)
  if (W.bar > 0.01) for (let g = 0; g < 2; g++) {
    const o = g * 0.5 * BAR_C;
    const F = cellFeature(D.seed, px + o, py + 0.31 * o, pz + 0.73 * o, BAR_C, 175, 175, 100 + g * 10);
    if (F.s <= 0 || F.r0 > 0.8) continue;
    const rb = (40 + 72 * F.r1) * F.s;
    const kb = keep(rb * 1.2, minWave);
    if (kb <= 0) continue;
    const vx = px + o - F.fx, vy = py + 0.31 * o - F.fy, vz = pz + 0.73 * o - F.fz;
    const a = vx * wx + vy * wy + vz * wz, b = vx * cx + vy * cy + vz * cz;
    hd = Math.max(hd, W.bar * kb * barchan(a, b, rb) * smooth(0, 0.35, F.s));
  }
  // star dunes: pyramids with three to five winding arms, where the wind comes from all round
  if (W.star > 0.01) {
    const F = cellFeature(D.seed, px, py, pz, STAR_C, 820, 820, 200);
    const ks = keep(500, minWave);
    if (F.s > 0 && F.r0 < 0.85 && ks > 0) {
      const rs = (520 + 280 * F.r1) * F.s, Hs = (55 + 95 * F.r2) * F.s;
      const vx = px - F.fx, vy = py - F.fy, vz = pz - F.fz;
      const a = vx * wx + vy * wy + vz * wz, b = vx * cx + vy * cy + vz * cz;
      const rho = Math.hypot(a, b);
      if (rho < rs) {
        const nArm = 3 + Math.floor(F.r3 * 3), step = 2 * Math.PI / nArm;
        const th = Math.atan2(b, a) + F.r0 * 7 + 0.35 * D.nC(px / 450, py / 450, pz / 450 + 4.4) * smooth(0, 200, rho);
        const dd = th - step * Math.round(th / step), lat = rho * Math.abs(Math.sin(dd));
        const t = 1 - rho / rs;
        const arm = Math.exp(-((lat / (30 + 0.2 * rho)) ** 2));
        hd = Math.max(hd, W.star * ks * Hs * (0.55 * Math.pow(t, 1.5) + 0.45 * arm * Math.pow(t, 0.9)) * smooth(0, 0.35, F.s));
      }
    }
  }
  return hd;
}
// a dune's cross-section along the wind, s = 0..1 through one wavelength: a
// gentle rise to the crest at s = top, then the slip face
function slipProfile(s, top) {
  if (s < top) { const u = s / top; return u * u * (3 - 2 * u) * 0.8 + 0.2 * u; }
  const u = (s - top) / (1 - top);
  return 1 - u * u * (3 - 2 * u);
}
// One barchan: a along the wind, b across it (m from the centre), rb its half
// width (m). A dune with a gentle upwind (stoss) slope up to a curved brink,
// a steep slip face below it on the downwind side, and two horns trailing
// downwind, lower and thinner towards their tips. Height about 0.2 rb.
export function barchan(a, b, rb) {
  const t = b / rb;
  if (t <= -1 || t >= 1) return 0;
  const cb = 1 - t * t;
  const ab = rb * (0.9 * t * t - 0.25);       // the brink: furthest downwind at the horns
  const Hb = 0.2 * rb * Math.pow(cb, 0.8);
  const Ls = rb * (0.05 + 0.8 * Math.sqrt(cb)); // the upwind slope's length
  const Lf = 1.6 * Hb + 1;                    // the slip face (about 32 degrees)
  const da = a - ab;
  if (da <= -Ls || da >= Lf) return 0;
  const f = da < 0 ? Math.pow(smooth(-Ls, 0, da), 0.7) : 1 - smooth(0, Lf, da);
  return Hb * f;
}

// ---- the dry-land pass ----
// cl: the column's climate (drylands.js). Returns flags in OUT (playa, ...)
export const DRY_OUT = { playa: 0, wadi: 0, erg: 0, dune: 0, pave: 0, bad: 0, oasis: 0 };
export function desertForms(ctx, D, cl) {
  const O = DRY_OUT; O.playa = O.wadi = O.erg = O.dune = O.pave = O.bad = O.oasis = 0;
  const x = ctx.x, y = ctx.y, z = ctx.z, px = x * RM, py = y * RM, pz = z * RM;
  const riv = ctx.riv, hasRiv = riv.bd < 1e8;
  const desert = cl.desert, arid = cl.arid;
  const wl0 = ctx.wl, h0 = ctx.h;
  // the floor nothing here may cut below: the water nearby, and the nearby river's level (base level)
  const lowFloor = Math.max(wl0, ctx.floorLev) + 0.5;

  // 1. salt flats: a lake in a dry closed basin has dried out to a dead-flat crust
  const isLake = !hasRiv && ctx.floorLev > -1e8 && wl0 > 0.3 && wl0 > h0 + 0.02;
  if (isLake && arid > 0.4) {
    const wp = smooth(0.4, 0.7, arid) * smooth(-2, 6, cl.T);
    if (wp > 0) {
      const L = wl0, F = L - 2; // the crust: 2 m below the old shoreline
      const hf = Math.max(ctx.h, F);
      ctx.h += (hf - ctx.h) * wp;
      ctx.wl = L - wp * (L - (F - 1));
      if (wp > 0.5 && ctx.h < L - 0.5) { ctx.cover = MID.CLAY; ctx.rock = MID.CLAY; ctx.rockDepth = 3; }
      O.playa = wp;
    }
  }
  // 2. wadis: small rivers in dry land carry water only after storms. The
  // channel stays (gravel floored); the water goes. Big rivers from wetter
  // lands (like the Nile) keep running.
  if (hasRiv && riv.bd < riv.edge * 1.05 && arid > 0) {
    const q = (riv.hw / 1.3) ** 2;
    const we = smooth(0.35, 0.75, arid) * smooth(-1, 5, cl.T) * (1 - smooth(250, 900, q));
    if (we > 0 && Math.abs(ctx.wl - riv.w) < 0.6) {
      // the water sinks into the bed: at full dryness it is below the channel's floor
      const dry = Math.min(ctx.wl, riv.w - riv.depth - 0.5, ctx.h - 0.5);
      ctx.wl -= (ctx.wl - dry) * we;
      if (we > 0.5 && riv.bd < riv.hw * 1.6 + 2) ctx.cover = MID.GRAVEL;
      O.wadi = we;
    }
  }
  const dryGround = ctx.h > ctx.wl + 0.2;
  // away from rivers' flood plains
  const rf = hasRiv ? smooth(riv.edge, riv.edge + 400, riv.bd) : 1;
  // 3. sand seas and dunes, or a stony desert pavement where there is little sand
  const zone = O.playa > 0 || !dryGround ? 0 : duneZone(desert, ctx.mnt, ctx.base, ctx.layered) * rf;
  let S = 0;
  if (zone > 0 || (desert > 0.45 && rf > 0)) S = sandSupply(D, x, y, z);
  if (zone > 0) {
    windAt(D, x, y, z);
    const W = duneKinds(zone, S, WIND[3]);
    // the sand sheet: hollows filled up towards the basin's level
    if (W.erg > 0) ctx.h += W.erg * (3 + 0.55 * Math.max(0, ctx.base + 25 - ctx.h));
    const hd = duneHeight(D, px, py, pz, x, y, z, W, S, ctx.minWave);
    ctx.h += hd;
    O.erg = W.erg; O.dune = hd;
    if (W.erg > 0.35 || hd > 0.8) { ctx.cover = MID.SAND; if (ctx.rock < 0) { ctx.rock = MID.SAND; ctx.rockDepth = hd + 4 * W.erg; } }
  }
  const pave = desert <= 0.45 || !dryGround || O.playa > 0 ? 0
    : smooth(0.45, 0.75, desert) * (1 - smooth(0.25, 0.45, S)) * (1 - smooth(0.15, 0.35, ctx.mnt)) * rf * (1 - 0.5 * clamp(ctx.layered, 0, 1));
  if (pave > 0) {
    // stony plains: the low hills worn down, the gaps filled, a lag of pebbles on top
    const dh = ctx.h - ctx.base;
    if (dh > 0) ctx.h = Math.max(ctx.h - dh * 0.55 * pave, Math.min(ctx.h, lowFloor));
    if (pave > 0.4 && O.dune < 0.8 && !(O.erg > 0.35)) ctx.cover = MID.GRAVEL;
    O.pave = pave;
  }
  // 4. badlands: soft beds cut into dense steep gullies and knife-edge ridges, bare of plants
  if (dryGround && ctx.layered > 0.25 && cl.m < 0.54) {
    const patch = D.nB(x * 22 + 1.9, y * 22, z * 22 + 6.1);
    const wb = badlandMask(cl.m, cl.T, ctx.layered, ctx.mnt, patch) * (1 - O.erg) * (hasRiv ? smooth(riv.edge, riv.edge + 250, riv.bd) : 1);
    if (wb > 0) {
      let s = 0, sa = 0;
      const L = [420, 170, 70, 28], A = [1, 0.55, 0.3, 0.16];
      for (let i = 0; i < 4; i++) {
        const k = keep(L[i], ctx.minWave);
        if (k <= 0) break;
        const l = L[i];
        const n = D.nA(px / l + i * 13.7, py / l + 0.4 * D.nC(px / (2.3 * l), py / (2.3 * l), pz / (2.3 * l)), pz / l);
        s += A[i] * k * (1 - Math.pow(Math.min(1, Math.abs(n) * 1.9), 0.8));
        sa += A[i];
      }
      if (sa > 0) {
        const before = ctx.h;
        ctx.h -= 38 * wb * s / 1.4;
        if (before > lowFloor) ctx.h = Math.max(ctx.h, lowFloor); else ctx.h = before;
      }
      if (wb > 0.35) { ctx.cover = MID.CLAY; ctx.rock = MID.SHALE; ctx.rockDepth = 50; }
      O.bad = wb;
    }
  }
  // 5. oases: a spring-fed pool and a patch of good soil, in a hollow on a fault or at a basin's edge
  if (desert > 0.5 && dryGround && ctx.minWave < 1500) oasis(ctx, D, px, py, pz, wl0, h0);
}

// One oasis per 5 km cell at most; the cell's point decides (so the whole oasis agrees).
const OAS_C = 5000, OAS_M = 900;
const FU = [0, 0, 0];
function oasis(ctx, D, px, py, pz, wl0, h0) {
  const F = cellFeature(D.seed, px, py, pz, OAS_C, OAS_M, OAS_M, 300);
  if (F.s <= 0 || F.r0 > 0.75) return;
  const d = featDist(px, py, pz, ctx.x, ctx.y, ctx.z);
  const rp = (35 + 80 * F.r1) * F.s, Rf = 2.2 * rp, Rb = Rf + 240;
  if (d >= Rb) return;
  if (ctx.riv.bd < ctx.riv.edge + 600) return;
  // the place itself: dry, warm, and low on a fault line or at the foot of higher ground
  const map = ctx.map, shape = ctx.shape, l = Math.hypot(F.fx, F.fy, F.fz);
  FU[0] = F.fx / l; FU[1] = F.fy / l; FU[2] = F.fz / l;
  mapAt(map, FU[0], FU[1], FU[2]);
  const bF = mget(map.height), qF = mget(map.quake), monF = mget(map.monsoon), mntF = mget(map.mount);
  if (bF < 20 || mntF > 0.3) return;
  const des = desertMask(aridity(shape.moisture(FU[0], FU[1], FU[2]), monF), shape.temperature(FU[1], bF));
  if (des < 0.5) return;
  let around = 0;
  const e = 25000 / RM;
  for (let s = 0; s < 4; s++) {
    const ox = s === 0 ? e : s === 1 ? -e : 0, oz = s === 2 ? e : s === 3 ? -e : 0, oy = 0.6 * (s & 1 ? e : -e);
    const qx = FU[0] + ox, qy = FU[1] + oy, qz = FU[2] + oz, ql = Math.hypot(qx, qy, qz);
    mapAt(map, qx / ql, qy / ql, qz / ql); around += mget(map.height) / 4;
  }
  const site = Math.max(smooth(0.12, 0.35, qF), smooth(8, 45, around - bF)) * smooth(0.5, 0.7, des);
  if (site <= 0.05) return;
  const Lp = bF - 2; // the water table comes out a little below the basin floor
  const dep = 2.5 + 3 * F.r2;
  const T = d < rp ? Lp - dep * (1 - (d / rp) ** 2) : Lp + 0.4 + 2.2 * ((d - rp) / (Rf - rp)) ** 2;
  const tgt = T + (ctx.h - T) * smooth(Rf, Rb, d);
  const a = (1 - smooth(30, 90, Math.abs(ctx.h - Lp))) * smooth(0.05, 0.3, site) * smooth(0, 0.35, F.s);
  ctx.h += (tgt - ctx.h) * a;
  if (d < rp * 1.15 && ctx.h < Lp && a > 0.5) ctx.wl = Math.max(ctx.wl, Lp);
  if (d < Rf * 1.1 && a > 0.4) { ctx.cover = MID.SOIL; if (ctx.rock === MID.SAND) ctx.rock = -1; }
  DRY_OUT.oasis = a * (1 - smooth(Rf, Rb, d));
}
