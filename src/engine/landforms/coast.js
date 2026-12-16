// LANDFORMS: coasts. See index.js for ctx. Runs last of the landforms, on the
// ground the plates, hills, rivers, deltas, relief and dry lands made.
//
// The map's coast is smooth (its grid is ~20 km) and the hills and detail of
// planet.js make the drawn shore; here it gets real coastal landforms:
//   1. Sea cliffs: where hard or high land meets strong waves (steep shelves,
//      storm belts, cyclone and tsunami coasts) the land ends in a near-vertical
//      face, with a wave-cut platform just under the sea in front of it.
//      (caves.js cuts the notches, sea caves and arches into these faces.)
//   2. Sea stacks: rock pillars standing on the platform off cliffed headlands.
//   3. Bays, coves and headlands: the shore is pushed out where the rock is
//      hard (headlands, often cliffed) and back where it is soft (bays, often
//      beaches), at 2-9 km; small coves cut into rocky coasts at a few hundred m.
//   4. Beaches: sand from the berm (1-2.5 m above the sea) down a concave
//      underwater profile (depth ~ A x^2/3), with dunes behind on gentle coasts
//      and longshore sand bars under the surf on exposed ones.
//   5. Barrier islands and lagoons on gentle low coasts with wide shallow
//      shelves: long thin sand islands 1.5-5 km out, broken by tidal inlets,
//      a shallow lagoon behind; spits growing downdrift from headlands across
//      bay mouths, with a lagoon behind them.
//   6. Coral reefs and atolls (coast-reef.js) in warm tropical seas.
//   7. Mudflats: wide, nearly flat tidal flats cut by winding creeks, with a
//      salt marsh behind, in sheltered bays where the tide is large (wide
//      shelves and funnel-shaped bays amplify the 3 m open-ocean tide).
// River mouths, estuaries and deltas are left to the rivers (planet.js).
//
// How: most types remap the height near the sea by a rising curve (a cliff
// lifts the land just above the sea by tens of metres within a few metres and
// flattens the sea floor just below into a platform; a beach lifts it to a
// berm; a mudflat flattens it), so the shore stays where the ground crosses
// the sea and keeps its shape at every scale, islets included. Bays and
// headlands shift the ground near the sea up or down by the map's slope times
// the shift wanted. Barrier islands and spits follow the map's coast instead:
// s (coast-map.js) is the distance to it, u = s + the bays' shift; the ground
// is clamped into their profile. Everything is blended by smooth masks and
// faded out near rivers, deltas and volcano cones, so nothing jumps.
import { hashString, mulberry32 } from '../../noise.js';
import { makeSmoothNoise3 as makeNoise3 } from './coast-noise.js';
import { makeCoastFields, sampleCoastFields, nearVolcanoes, RC, LIN, LOUT } from './coast-map.js';
import { tropics, atolls, fringingReef } from './coast-reef.js';

export { makeCoastFields, sampleCoastFields } from './coast-map.js';
export { tropics, atollOf } from './coast-reef.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const keep = (w, minWave) => clamp(w / minWave - 1, 0, 1);
const bump = (q) => (q > -1 && q < 1 ? (1 - q * q) * (1 - q * q) : 0);
// MineralId (plain numbers: minerals.js imports planet.js, which imports this)
const SAND = 2, CLAY = 4;

// The coast's own noises and hash seed, one set per planet seed.
const NOISES = new Map();
export function coastNoises(seed) {
  let N = NOISES.get(seed);
  if (!N) {
    const r = mulberry32(hashString(String(seed) + '/coast'));
    N = { a: makeNoise3(r), b: makeNoise3(r), c: makeNoise3(r), d: makeNoise3(r), e: makeNoise3(r), f: makeNoise3(r),
      hs: hashString(String(seed) + '/coast-stacks') };
    NOISES.set(seed, N);
  }
  return N;
}

// What the last column got (0..1 weights, for probes and tests; no effect on the ground).
export const COAST_LAST = { u: 1e9, zone: 0, cliff: 0, beach: 0, island: 0, lagoon: 0, spit: 0, mud: 0, stack: 0, reef: 0, atoll: 0, bay: 0, head: 0 };
function resetLast() {
  const L = COAST_LAST;
  L.u = 1e9; L.zone = L.cliff = L.beach = L.island = L.lagoon = L.spit = L.mud = L.stack = L.reef = L.atoll = L.bay = L.head = 0;
}

const F = makeCoastFields();
export function coast(ctx) {
  resetLast();
  // river channels and any water above the sea (rivers, lakes, crater lakes) stay as they are
  if (ctx.chan > 0 || !ctx.map) return;
  // a lake or river above the sea nearby: keep the ground near its level as it is
  const wet = 1 - smooth(0.01, 0.5, ctx.wl) * (1 - smooth(1, 4, ctx.h - ctx.wl));
  if (wet <= 0) return;
  const b = ctx.base, near = b > -1500 && b < 800;
  if (!near) {
    if (Math.abs(ctx.y) > 0.5) return; // far from any coast, and too cold for coral (|latitude| > 30 deg)
    const vn = ctx.map.vnear;
    if (ctx.h < -100 && !(vn && vn[ctx.node * 3] >= 0)) return; // open ocean, no seamount
  }
  sampleCoastFields(ctx, F);
  F.fade *= wet; F.clear *= wet;
  shapeCoast(ctx, F);
}

// 32-bit hash of the seed and three integers, as 0..1.
function hash(seed, a, b, c) {
  let h = seed ^ Math.imul(a | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ Math.imul(c | 0, 0x9e3779b1);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const VL = new Int32Array(8);
const RO = { h: 0, mat: -1, rockDepth: 0 };

// The coast for ctx's column, given its fields F (sampleCoastFields, or set by hand).
export function shapeCoast(ctx, F) {
  const N = coastNoises(ctx.shape ? ctx.shape.seed : 'coast');
  const L = COAST_LAST;
  const mw = ctx.minWave, hl = ctx.h;
  const px = ctx.x * RC, py = ctx.y * RC, pz = ctx.z * RC;
  let h = hl, cover = -1, rock = -1, rockDepth = 0;
  let gentle = 0, lagoonW = 0, mudW = 0;
  if (F.near && F.fade > 0.001) {
    const s = F.s, g = F.g, alat = F.alat, b = ctx.base;
    const wz = F.fade * smooth(0.001, 0.01, F.fade) * smooth(-1500, -1200, b) * (1 - smooth(500, 800, b)) * smooth(-60, -45, hl) * (1 - smooth(150, 175, hl));
    gentle = 1 - smooth(0.0015, 0.006, g);              // wide shallow shelf, low coastal plain
    const steep = smooth(0.004, 0.025, g);              // deep water close in, high land behind
    // rock hardness (0 soft clay and sand .. 1 granite, basalt): where it is hard the shore stands out
    const hn = 0.65 * N.a(px / 7000, py / 7000, pz / 7000) + 0.35 * N.a(px / 2500 + 17.3, py / 2500, pz / 2500);
    const Hd = clamp(0.5 + 0.7 * hn + 0.3 * F.mnt + 0.3 * F.volc + 0.25 * F.glac + 0.15 * F.layered - 0.2 * gentle, 0, 1);
    // wave exposure: steep shelves, the stormy westerlies, cyclones, tsunamis
    const storm = smooth(35, 45, alat) * (1 - smooth(62, 72, alat));
    const E = clamp(0.1 + 0.5 * steep + 0.25 * storm + 0.15 * F.cyc + 0.2 * F.tsu + 0.15 * N.b(px / 50000, py / 50000, pz / 50000), 0, 1);
    // where barrier islands can be: gentle soft coasts, in long stretches, where the map's coast is clear enough to follow
    const wBpot = (1 - smooth(LIN + 2000, LIN + 4500, s)) * smooth(-LOUT - 4500, -LOUT - 2000, s) * gentle * smooth(0.0004, 0.0008, g) * (1 - smooth(0.4, 0.6, Hd)) * smooth(-0.1, 0.25, N.c(px / 150000, py / 150000, pz / 150000)) * (1 - F.glac);
    // 3. bays and headlands: hard rock stands out, soft rock is worn back. The
    // shore moves by disp metres: near the sea the ground is raised by the
    // slope times that (headlands) or lowered (bays)
    const A = (250 + 2300 * E) * (1 - 0.8 * wBpot);
    const kBay = keep(5000, mw);
    const dBay = A * clamp(1.4 * hn, -1, 1) * kBay;
    const disp = dBay + (50 + 220 * E) * Hd * N.d(px / 450, py / 450, pz / 450) * keep(800, mw); // coves
    const lift = clamp(Math.max(g, 0.001) * disp, -20, 20) * wz;
    const a = hl + lift * (1 - smooth(10, 50, Math.abs(hl)));  // (stays monotone: |lift| * 1.5 / 40 < 1)
    const u = s + disp, v = -u;
    L.u = u;
    const head = smooth(0.1, 0.6, disp / A), bay = smooth(0.1, 0.6, -disp / A);
    const El = E * (1 - 0.5 * bay);                     // bays are sheltered
    // 1. cliffs: hard rock and strong waves
    const wc = smooth(0.45, 0.65, 0.5 * Hd + 0.4 * El + 0.2 * steep + 0.1 * head) * (1 - 0.5 * bay);
    // tide range (m): 3 m in the open ocean, more over wide shelves and in their bays
    const TR = 3 * (0.7 + 1.3 * gentle + 1.3 * bay * gentle);
    const wm = smooth(5.5, 8, TR) * bay * (1 - wc);     // 7. mudflats
    const wB = wBpot * (1 - smooth(6, 8.5, TR)) * (1 - wc); // 5. barrier islands (micro- and mesotidal)

    // Each type remaps the height near the sea (a) by a rising curve, so the
    // shore stays where the ground crosses the sea and follows it at every
    // scale; only the profile across it changes.
    // 1. cliff: the land just above the sea is raised by Hc in a few metres (the
    // face), the sea floor just below it flattened into a wave-cut platform
    const Hc = (8 + 45 * Hd * (0.4 + 0.6 * El) + 6 * N.b(px / 900, py / 900, pz / 900)) * (1 - smooth(0.5 * LIN, LIN, s));
    const pz0 = 0.4 + 0.5 * (0.5 + 0.5 * N.f(px / 300, py / 300, pz / 300)); // the platform's depth at the cliff's foot
    const Dp = 2 + 4 * El;                              // sea floor this shallow becomes platform
    const eps = 0.3 + 0.04 * mw;
    let TC;
    if (a >= 0) {
      const S = smooth(0, eps, a);
      TC = a + Hc * S * (1 - smooth(40, 40 + 2 * Hc, a)) - pz0 * (1 - S); // (Hc < 65: still rising)
    } else if (a > -Dp) TC = -pz0 - 2.2 * (-a / Dp);
    else TC = a + (-pz0 - 2.2 + Dp) * (1 - smooth(Dp, Dp + 4, -a));
    // 4. beach: a berm hb above the sea, a dune ridge behind on gentle coasts, bars under the surf
    const hb = 1.1 + 1.4 * El, epsB = 0.25 + 0.04 * mw;
    const dn = 0.5 + 0.5 * N.e(px / 700, py / 700, pz / 700);
    let TB;
    if (a >= 0) {
      const dh = (1.5 + 5 * dn) * (0.2 + 0.8 * gentle) * keep(150, mw);
      TB = Math.max(a, hb * smooth(0, epsB, a)) + dh * bump((a - hb - 0.3) / (0.6 + 0.8 * dn));
    } else {
      const bars = 0.7 * El * keep(150, mw) * (bump((a + 1.6) / 0.7) + 0.6 * bump((a + 3.4) / 0.9));
      TB = a + bars;
    }
    let T = TB + (TC - TB) * wc;
    L.cliff = wc * wz * (1 - smooth(Dp, Dp + 4, -a)) * (1 - smooth(40, 120, a));
    L.beach = (1 - wc) * (1 - wm) * wz * (1 - smooth(4, 8, Math.abs(a)));
    L.bay = bay; L.head = head;

    // 7. mudflats: the sea floor down to Dm becomes a flat sloping out to half the
    // tide range below the sea, cut by winding creeks; a salt marsh behind
    if (wm > 0.001) {
      const TRh = 0.5 * TR, Dm = TRh + 2 + 4 * gentle;
      let TM;
      if (a >= 2) TM = a - 1.2 * (1 - smooth(2, 8, a));
      else if (a >= 0) TM = 0.4 * a;
      else if (a > -Dm) {
        const creek = (1 - smooth(0.03, 0.09, Math.abs(N.e(px / 380 + 5.5, py / 380, pz / 380)))) * keep(300, mw) * smooth(0, 0.6, -a) * (1 - smooth(Dm - 1, Dm, -a));
        TM = -TRh * (-a / Dm) - 1.5 * creek;
      } else TM = a + (Dm - TRh) * (1 - smooth(Dm, Dm + 4, -a));
      T += (TM - T) * wm;
      mudW = wm * wz * (1 - smooth(Dm, Dm + 2, -a)) * (1 - smooth(1.5, 3, a));
      L.mud = mudW;
    }

    // 5. barrier islands with a lagoon behind, broken by tidal inlets. These
    // follow the map's coast (u, v: distance from it), as real barrier coasts
    // are long and smooth: the ground is clamped into the profile.
    if (wB > 0.001 && u >= 0 && u < 3500) {
      // the mainland behind a barrier coast: a smooth low plain, salt marsh at the lagoon's edge
      const lo = 0.4 + 0.3 * smooth(0, 300, u), hi = hb + 2 + 0.004 * u;
      T += (clamp(T, lo, hi) - T) * wB * smooth(0, 200, u) * (1 - smooth(1500, 3500, u)) * (1 - smooth(20, 60, hl));
    }
    if (wB > 0.001 && v > 0 && v < LOUT) {
      const nn = 0.5 + 0.5 * N.b(px / 40000 + 3, py / 40000, pz / 40000);
      const hwI = clamp(Math.max(110 + 280 * (0.5 + 0.5 * N.c(px / 25000, py / 25000 + 4, pz / 25000)), 0.45 * mw), 110, 2500);
      const xb = Math.max((1500 + 3000 * nn) * (0.7 + 0.6 * gentle), hwI + 450);
      const dune = (0.5 + 0.5 * N.e(px / 160, py / 160, pz / 160)) * keep(300, mw);
      const hTop = 1.8 + 1.2 * El + 3.5 * dune;
      const gate = smooth(0.04, 0.11, Math.abs(N.d(px / 20000 + 9, py / 20000, pz / 20000))); // inlets
      const q = (v - xb) / hwI;
      const isl = gate * hTop * (1 - q * q * q * q) + (1 - gate) * (-3.5 - 0.5 * q * q);
      const Dl = 0.9 + 2.2 * (0.5 + 0.5 * N.f(px / 9000, py / 9000, pz / 9000));
      const lag = v <= xb ? -Dl * smooth(0, 300, v) : -Dl - (v - xb);
      const e = xb + 0.95 * hwI;
      const Ad = 0.08 + 0.07 * El;
      const shore = v > e ? -Ad * Math.pow(v - e, 2 / 3) - (1 - gate) * 3.5 : -(1 - gate) * 3.5 - 3 * (e - v);
      const prof = Math.max(lag, isl, shore);
      const TI = clamp(T, prof - 0.04 * Math.max(0, v - e), prof);
      const wBs = wB * smooth(0, 80, v) * (1 - smooth(0.7 * LOUT, LOUT, v)) * smooth(-50, -30, hl) * (1 - smooth(30, 60, hl));
      const k = smooth(0, 0.6, wBs); // where the barrier coast is at all, it is all there
      T += (TI - T) * k;
      if (isl > 0) L.island = k * wz * smooth(0, 0.5, isl);
      const lw = k * wz * (1 - smooth(xb - hwI - 100, xb - hwI, v));
      if (lw > 0) { lagoonW = lw; L.lagoon = lw; }
      if (k > 0.4 && (isl > -1.5 || v < xb - hwI)) cover = isl > -1.5 ? SAND : CLAY;
    }

    // 5. spits and bay-mouth bars: where a bay has been worn back, a sand ridge
    // runs on along the old shore (the ground's own shoreline before the bay's
    // shift), growing downdrift from the headland, with the drowned bay behind
    // it as a lagoon
    if (bay > 0 && kBay > 0 && lift < -1.5 && g > 0) {
      const wS0 = bay * (1 - Hd) * (1 - wc) * (1 - wB) * (1 - 0.7 * wm) * smooth(1.5, 4, -lift);
      if (wS0 > 0.005) {
        let wSp = wS0 * smooth(0.005, 0.02, wS0);
        // longshore drift: waves from the east in the trade winds, from the west in the westerlies
        const wsg = -(1 - smooth(25, 35, alat)) + smooth(25, 35, alat) * (1 - smooth(60, 70, alat));
        const x = ctx.x, y = ctx.y, z = ctx.z;
        const el = Math.hypot(x, z) || 1, ex = -z / el, ez = x / el; // east
        const cx = y * F.lz - z * F.ly, cy = z * F.lx - x * F.lz, cz = x * F.ly - y * F.lx; // along the coast
        const dw = wsg * (ex * cx + ez * cz) * 2500 / RC;            // the updrift point (m -> unit)
        const ux = (x - cx * dw) * RC, uy = (y - cy * dw) * RC, uz = (z - cz * dw) * RC;
        const hu = 0.65 * N.a(ux / 7000, uy / 7000, uz / 7000) + 0.35 * N.a(ux / 2500 + 17.3, uy / 2500, uz / 2500);
        const dUp = A * clamp(1.4 * hu, -1, 1) * kBay;
        wSp *= smooth(0.05, 0.35, (dUp - dBay) / A) * smooth(-30, -12, hl); // (a shallow bay, not the deep sea)
        if (wSp > 0) {
          const hS = 1.4 + 1.8 * dn, wR = 0.8 + 0.6 * dn + 0.02 * mw;
          const ridge = hS * bump((hl + 0.8) / wR) - 4 * (1 - bump((hl + 0.8) / wR));
          if (ridge > T) T += (ridge - T) * wSp;
          L.spit = wSp * wz * smooth(0, 0.5, ridge);
          if (wSp * wz > 0.4 && ridge > -1) cover = SAND;
          lagoonW = Math.max(lagoonW, wSp * wz * smooth(-0.8 + wR, -0.3 + wR, hl) * (1 - smooth(-0.5, 0, T)));
        }
      }
    }

    // 2. sea stacks on the platform off cliffed headlands
    if (wc > 0.3 && a < -0.2 && a > -Dp - 2) {
      // (each cell's pillar grows with the mask, so none appears or vanishes at once)
      const wst = smooth(0.3, 0.6, wc) * smooth(-0.2, 0.4, disp / A) * keep(60, mw) * smooth(0.2, 0.6, -a) * (1 - smooth(Dp, Dp + 2, -a));
      const Cs = 110, ci = Math.floor(F.fa / Cs), cj = Math.floor(F.fb / Cs), sd = N.hs, fc = F.face * 7919;
      const h1 = hash(sd, fc + ci, cj, 1);
      if (h1 < 0.3 && wst > 0) {
        const scx = (ci + 0.3 + 0.4 * hash(sd, fc + ci, cj, 2)) * Cs, scy = (cj + 0.3 + 0.4 * hash(sd, fc + ci, cj, 3)) * Cs;
        const rs = 8 + 16 * hash(sd, fc + ci, cj, 4);
        const d = Math.hypot(F.fa - scx, F.fb - scy);
        if (d < rs) {
          const t0 = 0.5 * h1 / 0.3, grow = smooth(t0, t0 + 0.5, wst);
          const Hs = (0.35 + 0.65 * hash(sd, fc + ci, cj, 5)) * Math.max(Hc, 10);
          const top = -pz0 + (Hs + pz0) * (1 - smooth(0.65 * rs, 0.9 * rs, d)) + 1.5 * N.e(px / 9, py / 9, pz / 9) * keep(18, mw);
          const gr = grow * (1 - smooth(0.88 * rs, rs, d)); // a steep foot, not a step
          if (top > T && gr > 0) { T += (top - T) * gr; L.stack = wz * gr; }
        }
      }
    }

    h = hl + (T - hl) * wz;
    L.island *= smooth(0, 0.3, h);       // an island is the part above the sea
    L.lagoon *= 1 - smooth(-0.3, 0, h);  // a lagoon, the water behind it
    L.zone = wz * (1 - smooth(60, 120, Math.abs(hl)));
    // loose cover: sand on beaches, clay on the mudflats
    if (cover < 0 && wz > 0.5) {
      if (mudW > 0.5 && h < 1.2) cover = CLAY;
      else if (L.beach > 0.5 && h > -4 && h < hb + 6) cover = SAND;
    }
  }

  // 6. coral reefs and atolls
  const trop = tropics(F.alat);
  if (trop > 0) {
    let n = 0, sink = 0;
    const V = ctx.map ? ctx.map.vol : null;
    if (V) nearVolcanoes(ctx, (o, k) => {
      if (n < 4) { VL[n * 2] = o; VL[n * 2 + 1] = k; n++; }
      // old volcanic islands that are slowly sinking grow barrier reefs round them
      const top = V[o + 3] + V[o + 4];
      if (top > 150) {
        const d = Math.hypot(ctx.x - V[o], ctx.y - V[o + 1], ctx.z - V[o + 2]) * RC;
        sink = Math.max(sink, (1 - smooth(1.0 * V[o + 5], 1.4 * V[o + 5], d)) * smooth(0.3, 0.5, V[o + 10]));
      }
    });
    RO.h = h; RO.mat = -1; RO.rockDepth = 0;
    if (n > 0) {
      L.atoll = atolls(ctx, V, VL, n, N, RO) * F.clear;
      h += (RO.h - h) * F.clear; // never across a river mouth
      if (F.clear < 0.5) RO.mat = -1;
    }
    const wr = trop * F.clear * (1 - 0.85 * lagoonW) * (1 - mudW);
    const h1 = fringingReef(ctx, h, wr, gentle, sink * trop, N, RO);
    if (h1 > h + 0.3) L.reef = wr;
    h = h1;
    if (RO.mat >= 0) { cover = RO.mat; rock = 5; rockDepth = RO.rockDepth; }
  }
  ctx.h = h;
  if (cover >= 0) ctx.cover = cover;
  if (rock >= 0) { ctx.rock = rock; ctx.rockDepth = Math.max(ctx.rockDepth, rockDepth); }
}
