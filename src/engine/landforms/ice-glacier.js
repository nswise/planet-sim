// LANDFORMS (drylands.js): cold land. Glacier ice (ice sheets on the coldest
// land, valley glaciers below cold mountains, thin ice caps on cold summits)
// with crevasses near the player; moraines (terminal arcs and lateral ridges)
// left by today's and the ice ages' glaciers; erratic boulders on the lowlands
// the ice sheets crossed; frost polygons (ice-wedge troughs) on permafrost.
import { RM, clamp, smooth, keep, smax, MID, cellFeature, featDist, hash3, frame, E, stripeDirs, SD_W, STRIPE_DIRS, STRIPE_N } from './dry-util.js';

// ---- masks ----
// Ice sheet: the valley-floor mean T below about -15 C, with enough snow, on land.
export function sheetMask(T, m, base) {
  if (T >= -14 || m <= 0.2 || base <= -20) return 0;
  return smooth(-14, -19, T) * smooth(0.2, 0.34, m) * smooth(-20, 40, base);
}
// The ice-sheet mask at a point, from the shape alone (no ctx): used by the
// river ribbons so they stop where an ice sheet buries the map's streams.
export function iceSheetAt(shape, x, y, z, base) {
  if (base <= -20) return 0;
  return sheetMask(shape.temperature(y, Math.max(0, base)), shape.moisture(x, y, z), base);
}
// Valley glaciers: valleys the ice ages shaped (glac 0..1, the map's glacial
// work) whose mountains still rise above the snowline: the mean at the peaks
// (Tpk) below about -6 C, and a valley floor no warmer than a few degrees.
export function valleyMask(glac, T, Tpk, m) {
  if (glac <= 0 || Tpk >= -5 || T >= 3 || m <= 0.2) return 0;
  return clamp(glac, 0, 1) * smooth(-5, -10, Tpk) * (1 - smooth(-3, 3, T)) * smooth(0.2, 0.34, m);
}
// Ice caps and snowfields on cold summits: the local mean below about -10 C,
// on ground standing well above its valleys.
export function capMask(Th, m, rise) {
  if (Th >= -9 || m <= 0.15 || rise <= 150) return 0;
  return smooth(-9, -14, Th) * smooth(0.15, 0.3, m) * smooth(150, 600, rise);
}
// Patterned ground: permafrost (mean below about -2 C) not under ice, on gentle land.
export function permafrostMask(Th, ice, mnt) {
  if (Th >= -1.5 || ice >= 0.2 || mnt >= 0.45) return 0;
  return smooth(-1.5, -4, Th) * (1 - smooth(0.05, 0.2, ice)) * (1 - smooth(0.25, 0.45, mnt));
}

const LAPSE = 0.0051; // C per metre, as PlanetShape.temperature (6.5 C/km at this gravity)

export const ICE_OUT = { sheet: 0, valley: 0, cap: 0, ice: 0, thick: 0, moraine: 0, erratic: 0, poly: 0, crevasse: 0 };

// cl: the column's climate and map fields (drylands.js)
export function iceForms(ctx, D, cl) {
  const O = ICE_OUT; O.sheet = O.valley = O.cap = O.ice = O.thick = O.moraine = O.erratic = O.poly = O.crevasse = 0;
  const x = ctx.x, y = ctx.y, z = ctx.z, px = x * RM, py = y * RM, pz = z * RM;
  const riv = ctx.riv, hasRiv = riv.bd < 1e8;
  const h0 = ctx.h, wl0 = ctx.wl, base = ctx.base;
  // water here: a river (ice may bury it) or a lake or the sea (ice stays off it)
  const riverWater = hasRiv && riv.bd < riv.hw * 1.3 + 1 && Math.abs(wl0 - riv.w) < 0.6;
  const underWater = wl0 > h0 + 0.05 && !riverWater;
  const lowFloor = Math.max(wl0, ctx.floorLev) + 0.4;

  // 1. glacier ice
  const Is = sheetMask(cl.T, cl.m, base);
  // the peaks above this valley: how high the mountains here can rise (planet.js: mountains up to ~2900 m over the floor)
  const Tpk = cl.T - LAPSE * (300 + 2600 * clamp(ctx.mnt * 1.3, 0, 1));
  let Iv = valleyMask(cl.glac, cl.T, Tpk, cl.m);
  let Ic = capMask(cl.Th, cl.m, h0 - base);
  // Rivers outside the ice sheets stay open: valley glaciers and summit ice
  // keep off a river's channel and a strip beside it, so meltwater rivers
  // run between the ice (only the ice sheets, mean below about -14 C, bury
  // the streams the map routes under them).
  if (hasRiv && Is < 0.5) {
    const hw = Math.max(riv.hw, 0.4 * ctx.minWave);
    if (hw > 4) {
      const f = smooth(hw + 4, hw + 30 + 0.5 * hw, riv.bd);
      Iv *= f; Ic *= f;
    }
  }
  const I = Math.max(Is, Iv);
  O.sheet = Is; O.valley = Iv; O.cap = Ic; O.ice = Math.max(I, Ic);
  if (!underWater && (I > 0 || Ic > 0)) {
    // the ice's own smooth surface over the valley floors: hundreds of metres
    // on the ice sheets, tens to a couple of hundred in valley glaciers.
    // Peaks higher than that stand out through it (nunataks).
    const ts = 150 + 1100 * smooth(-12, -24, cl.T), tv = 60 + 220 * clamp(cl.glac, 0, 1);
    const S = base + Math.max(ts * Is, tv * Iv);
    let h1 = ctx.h;
    if (I > 0) h1 += (smax(ctx.h, S, 30) - ctx.h) * smooth(0, 0.2, I);
    h1 = Math.max(h1, ctx.h + 6 * Ic); // a skin of ice and firn on cold summits
    let t = h1 - h0;
    // crevasses: narrow deep slots across the flow where the ice is thick and moving
    if (t > 25 && ctx.minWave < 6) {
      const cz = smooth(0.05, 0.4, D.nC(px / 900 + 3.3, py / 900, pz / 900)) * smooth(25, 60, t) * keep(6, ctx.minWave);
      if (cz > 0) {
        frame(x, y, z);
        const ang = 3 * D.nA(px / 4000, py / 4000 + 7.1, pz / 4000);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const N0 = y * E[2] - z * E[1], N1 = z * E[0] - x * E[2], N2 = x * E[1] - y * E[0]; // up x east = north
        stripeDirs(x, y, z, ca * E[0] + sa * N0, ca * E[1] + sa * N1, ca * E[2] + sa * N2, 0.05);
        let cut = 0;
        for (let k = 0; k < STRIPE_N; k++) {
          if (SD_W[k] <= 0) continue;
          const d = STRIPE_DIRS[k];
          const ph = (px * d[0] + py * d[1] + pz * d[2]) / 23 + 0.3 * D.nB(px / 70 + k, py / 70, pz / 70);
          const dist = Math.abs(ph - Math.floor(ph) - 0.5) * 23;
          const wc = 0.7 + 1.4 * (0.5 + 0.5 * D.nD(px / 40, py / 40 + k * 3.3, pz / 40));
          const lens = smooth(0.0, 0.35, D.nD(px / 110 + k * 5.1, py / 110, pz / 110));
          cut = Math.max(cut, SD_W[k] * lens * (1 - smooth(0, wc, dist)));
        }
        const dc = Math.min(0.7 * t, 18) * cz * cut;
        h1 -= dc; t -= dc; O.crevasse = dc;
      }
    }
    if (t > 0.7) {
      ctx.h = h1; ctx.cover = MID.ICE;
      if (t > 1.5) { ctx.rock = MID.ICE; ctx.rockDepth = t; }
      O.thick = t;
    } else ctx.h = Math.max(ctx.h, h1);
  }
  const iceNow = O.thick > 0.7;

  // 2. moraines: gravel ridges where glaciers ended or ran along valley sides
  if (!iceNow && !underWater && (cl.glacier > 0.05 || Iv > 0.01)) {
    const free = 1 - smooth(0.05, 0.25, I);
    let mr = 0;
    if (free > 0 && ctx.minWave < 2000) {
      // terminal and recessional moraines: arcs along where the ice-age ice ended
      // (two stands), and just in front of today's valley glaciers
      const G = cl.glacier, sg = 0.022;
      if ((G > 0.03 && G < 0.4) || (Iv > 0 && Iv < 0.13)) {
        mr = 22 * Math.exp(-(((G - 0.12) / sg) ** 2)) + 12 * Math.exp(-(((G - 0.3) / sg) ** 2)) + 15 * Math.exp(-(((Iv - 0.05) / 0.02) ** 2)) * smooth(0, 0.02, Iv);
        mr *= keep(700, ctx.minWave);
        if (mr > 0.01) mr *= 0.7 + 0.5 * D.nC(px / 260, py / 260 + 1.1, pz / 260); // hummocky
        else mr = 0;
      }
      // lateral moraines: on both sides of a glacier valley, at the edge of the old ice
      if (hasRiv && cl.glac > 0.25) {
        const Wu = riv.edge + Math.min(2500, 120 + 40 * riv.hw / 1.3);
        const dl = (riv.bd - 0.92 * Wu) / (60 + 0.04 * Wu);
        if (Math.abs(dl) < 4) mr = Math.max(mr, (25 + 25 * cl.glac) * Math.exp(-dl * dl) * smooth(0.25, 0.5, cl.glac) * keep(150, ctx.minWave));
      }
      mr *= free * smooth(-10, 20, base);
      // rivers cut through them
      if (hasRiv) mr *= smooth(riv.hw, riv.hw + 80, riv.bd);
      if (mr > 0) {
        ctx.h += mr; O.moraine = mr;
        if (mr > 2) ctx.cover = MID.GRAVEL;
      }
    }
    // 3. erratics: big boulders the ice sheets carried and dropped on the lowlands
    const gE = cl.glacier;
    if (gE > 0.25 && free > 0 && ctx.mnt < 0.3 && ctx.minWave < 16 && (!hasRiv || riv.bd > riv.edge + 20)) {
      const Fe = cellFeature(D.seed, px, py, pz, 80, 13, 13, 400);
      if (Fe.s > 0 && Fe.r0 < 0.45 * smooth(0.25, 0.5, gE)) {
        const rb = (2 + 5.5 * Fe.r1) * Fe.s;
        const dd = featDist(px, py, pz, x, y, z);
        const kb = keep(rb * 2, ctx.minWave);
        if (dd < rb * 1.15 && kb > 0) {
          const lump = 1 + 0.18 * D.nB(px / 2.5, py / 2.5, pz / 2.5 + Fe.r2 * 50);
          const u = dd / (rb * lump);
          if (u < 1) {
            const hb = 0.75 * rb * Math.sqrt(1 - u * u) * kb * free * smooth(0, 0.3, Fe.s);
            ctx.h += hb; O.erratic = hb;
            if (hb > 0.4) { ctx.cover = MID.GRANITE; ctx.rock = MID.GRANITE; ctx.rockDepth = hb + 0.5; }
          }
        }
      }
    }
  }

  // 4. frost polygons on permafrost: shallow troughs over ice wedges, 10-30 m cells, low rims beside them
  if (!iceNow && !underWater && ctx.minWave < 10 && cl.Th < -1.5) {
    const pf = permafrostMask(cl.Th, I, ctx.mnt) * keep(10, ctx.minWave) * smooth(0, 20, base)
      * (hasRiv ? smooth(riv.hw + 2, riv.hw + 20, riv.bd) : 1);
    if (pf > 0) {
      const de = polygonEdge(D.seed, px, py, pz, 17);
      const dh = 0.25 * Math.exp(-(((de - 1.8) / 0.6) ** 2)) - 0.75 * (1 - smooth(0.3, 1.4, de));
      const before = ctx.h;
      ctx.h += dh * pf;
      if (ctx.h < before && before > lowFloor) ctx.h = Math.max(ctx.h, lowFloor); else if (ctx.h < before) ctx.h = before;
      O.poly = pf;
    }
  }
}

// Distance (m) from p to the nearest edge of a Voronoi pattern of points
// scattered one per C-metre cube (a slice through 3D cells: irregular polygons).
export function polygonEdge(seed, px, py, pz, C) {
  const i0 = Math.floor(px / C), j0 = Math.floor(py / C), k0 = Math.floor(pz / C);
  let d1 = Infinity, d2 = Infinity, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (let k = k0 - 1; k <= k0 + 1; k++) {
    const fx = (i + hash3(seed, i, j, k, 501)) * C, fy = (j + hash3(seed, i, j, k, 502)) * C, fz = (k + hash3(seed, i, j, k, 503)) * C;
    const d = (px - fx) ** 2 + (py - fy) ** 2 + (pz - fz) ** 2;
    if (d < d1) { d2 = d1; bx = ax; by = ay; bz = az; d1 = d; ax = fx; ay = fy; az = fz; }
    else if (d < d2) { d2 = d; bx = fx; by = fy; bz = fz; }
  }
  const sep = Math.hypot(bx - ax, by - ay, bz - az);
  return sep > 0 ? (d2 - d1) / (2 * sep) : C;
}
