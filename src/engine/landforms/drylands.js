// LANDFORMS: dry lands, ice and hot ground. See index.js for ctx.
//   dry-desert.js:  salt flats, wadis, sand seas and dunes (barchan,
//                   transverse, linear, star), desert pavement, badlands, oases
//   ice-glacier.js: glacier ice (ice sheets, valley glaciers, summit caps) with
//                   crevasses, moraines, erratic boulders, frost polygons
//   dry-thermal.js: hot springs, geysers, fumaroles (volcanic or tidal heat)
// Sea ice is not terrain: the water and weather code would draw it. There is
// no salt mineral yet: salt flats use CLAY for their white crust.
//
// The column's climate comes from the shape (temperature(y, h), moisture) and
// the map (monsoon, the ice ages' glaciers, volcanism, tidal heat), read once
// here into CL. Everything is a function of position only, with masks that
// return at once where nothing can be.
import { drySet, mapAt, mget, nodeFlags, NF_COLD, NF_HOT, NF_MONSOON } from './dry-util.js';
import { aridity, desertMask, desertForms, DRY_OUT } from './dry-desert.js';
import { iceForms, ICE_OUT } from './ice-glacier.js';
import { heatMask, hotGround, HOT_OUT } from './dry-thermal.js';

export { aridity, desertMask, duneZone, duneKinds, badlandMask, barchan, duneHeight, sandSupply } from './dry-desert.js';
export { sheetMask, valleyMask, capMask, permafrostMask, polygonEdge } from './ice-glacier.js';
export { heatMask } from './dry-thermal.js';
export { DRY_OUT, ICE_OUT, HOT_OUT };

// The column's climate: T (valley-floor mean, C), Th (mean at the ground
// here), m (moisture 0..1), monsoon, arid, desert, glacier (ice-age ice, 0..1),
// glac (glacial work 0..1), heat (hot ground 0..1).
const LAPSE = 0.0051; // C per metre, as PlanetShape.temperature (6.5 C/km at this gravity)
export const CL = { T: 0, Th: 0, m: 0, monsoon: 0, arid: 0, desert: 0, glacier: 0, glac: 0, heat: 0 };

export function drylandsAndIce(ctx) {
  DRY_OUT.playa = DRY_OUT.wadi = DRY_OUT.erg = DRY_OUT.dune = DRY_OUT.pave = DRY_OUT.bad = DRY_OUT.oasis = 0;
  ICE_OUT.sheet = ICE_OUT.valley = ICE_OUT.cap = ICE_OUT.ice = ICE_OUT.thick = ICE_OUT.moraine = ICE_OUT.erratic = ICE_OUT.poly = ICE_OUT.crevasse = 0;
  HOT_OUT.kind = -1; HOT_OUT.w = 0;
  const map = ctx.map, shape = ctx.shape;
  if (!map || !shape || !map.glacier || ctx.base < -60) return; // the sea floor: nothing (sea ice is the water's)
  const x = ctx.x, y = ctx.y, z = ctx.z;
  const cl = CL;
  const flags = nodeFlags(map)[ctx.node];
  cl.T = shape.temperature(y, Math.max(0, ctx.base));
  cl.Th = cl.T - LAPSE * (Math.max(0, ctx.h) - Math.max(0, ctx.base)); // (the lapse rate of shape.temperature)
  cl.m = shape.moisture(x, y, z);
  const arid0 = aridity(cl.m, 0);
  // the map's fields, only where this node's neighbourhood has any of them
  cl.glacier = cl.glac = cl.monsoon = cl.heat = 0;
  if ((flags & (NF_COLD | NF_HOT)) || (arid0 > 0 && (flags & NF_MONSOON))) {
    mapAt(map, x, y, z);
    if (flags & NF_COLD) { cl.glacier = mget(map.glacier); cl.glac = mget(map.glac); }
    if (flags & NF_MONSOON) cl.monsoon = mget(map.monsoon);
    if (flags & NF_HOT) cl.heat = heatMask(mget(map.volc), mget(map.tidal));
  }
  cl.arid = cl.monsoon > 0 ? aridity(cl.m, cl.monsoon) : arid0;
  cl.desert = desertMask(cl.arid, cl.T);
  const h0 = ctx.h, wl0 = ctx.wl, chan = ctx.chan;
  const D = drySet(shape);
  if ((cl.arid > 0 && cl.T > -2) || (cl.m < 0.54 && ctx.layered > 0.25)) desertForms(ctx, D, cl);
  if (cl.T < 4 || cl.Th < -1 || cl.glacier > 0.03) iceForms(ctx, D, cl);
  if (cl.heat > 0) hotGround(ctx, D, cl.heat);
  // the rules: no ground raised in a river's channel or under standing water,
  // except by the features that belong there (a salt crust in a dried lake,
  // glacier ice burying its valley's stream)
  if (ctx.h > h0 && !(ICE_OUT.thick > 0.7)) {
    if (chan > 0) ctx.h = h0;
    else if (wl0 > h0 + 0.05 && !(DRY_OUT.playa > 0)) ctx.h = h0;
  }
}
