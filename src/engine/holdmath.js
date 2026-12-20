// QUESTS: Stillwater Hold and the Hollow Cairn, the places of act 1 (pure, tested
// in node: tests/quests.test.mjs). quests.js places them in the world.
//
// Stillwater Hold is a small Warden settlement: a timber palisade 32 m square
// with an 8 m opening, a hall (the captain's), the quartermaster's store, a
// stone archive (the Scribe's), a lookout and a yard with a well and a fire.
// Real proportions: a frontier palisade of split logs stands 3-4 m (the modular
// palisade is 3.2 m); a single-room timber hall of 8 x 8 m with a 3 m storey is
// a common size for a garrison house of a dozen. It is built from the modular
// pieces (modular.js, timber and stone tiers) and existing props (worldobjects.js),
// placed as authored objects: not the player's, never saved with their builds.
//
// Where: once per planet (seeded by the planet fingerprint, saved), 1.5 to 3 km
// from the starting waystation (the slice 2 contract), on dry land, as flat as
// the ground allows over the 40 m site, preferring the bearing away from the
// sub-Ithrax point (the way the road to the first Keystone runs, towards the Far
// Side). The gate faces the waystation, so the player arrives at it.
//
// The Hollow Cairn: a Heard shrine 0.7 to 1.4 km from the Hold, away from the
// waystation (the missing pilgrim's quest).

import { offsetDir, eastNorth, localToEN, yawFacing, rng, hashStr } from './firsthourmath.js';

export const HOLD_MIN_M = 1500, HOLD_MAX_M = 3000;     // the contract: 1.5 to 3 km from the waystation
export const HOLD_BEST_M = 2100;
export const CAIRN_MIN_M = 700, CAIRN_MAX_M = 1400;
const DRY_MARGIN = 0.6;          // m: the water surface must sit this far under the ground (as firsthour)
const SITE_SPREAD_MAX = 3.2;     // m: the most the ground may vary over the Hold's 40 m
const BEAR_SPREAD = 75 * Math.PI / 180;   // how far from the far-side bearing a candidate may lie before it is penalised hard

// sample points over the Hold (site frame m: [x, z]): the centre, the palisade ring, the buildings
export const HOLD_SAMPLES = (() => {
  const out = [[0, 0]];
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; out.push([Math.cos(a) * 19, Math.sin(a) * 19]); }
  for (const [x, z] of [[0, -8], [-10, 2], [10, -2], [-12, -12], [8, 8], [-8, 8]]) out.push([x, z]);
  return out;
})();
const CAIRN_SAMPLES = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]];

// The tangent bearing (east, north unit) from unit direction a towards the Far Side
// (away from the sub-Ithrax point, +X). Null at the poles of that axis.
export function farSideBearing(a) {
  // the direction to (-1, 0, 0) on the tangent plane, as east / north
  const en = eastNorth(a, [a[0] - 0.01, a[1], a[2]], 1);
  const l = Math.hypot(en.east, en.north);
  return l > 1e-7 ? { east: en.east / l, north: en.north / l } : null;
}

function spreadAt(dir, yaw, samples, sample, R) {
  let lo = Infinity, hi = -Infinity, h0 = 0;
  for (let k = 0; k < samples.length; k++) {
    const [x, z] = samples[k];
    const en = localToEN(x, z, yaw);
    const p = k === 0 && !x && !z ? dir : offsetDir(dir, en.east, en.north, R);
    const s = sample(p[0], p[1], p[2]);
    const h = s[0], w = s[1];
    if (!Number.isFinite(h) || h < 0.5 || (Number.isFinite(w) && w > h - DRY_MARGIN)) return null;
    if (k === 0) h0 = h;
    if (h < lo) lo = h; if (h > hi) hi = h;
  }
  return { spread: hi - lo, h: h0, lo, hi };
}

// o: { anchor: unit [x,y,z] (the waystation), seed, sample(x,y,z) -> [groundH, waterH], R, tries? }
// Returns { dir, yaw, h, base, dist, east, north, spread, flat } or null when every try was wet.
export function chooseHold(o) {
  const R = o.R, rnd = rng((o.seed >>> 0) ^ 0x5eed401d), tries = o.tries || 72;
  const fb = farSideBearing(o.anchor) || { east: 0, north: 1 };
  const fa = Math.atan2(fb.east, fb.north);
  let best = null, bestScore = -Infinity, bestWet = null, bestWetScore = -Infinity;
  for (let i = 0; i < tries; i++) {
    // half the tries near the far-side bearing, the rest anywhere
    const near = i % 2 === 0;
    const a = near ? fa + (rnd() - 0.5) * 2 * BEAR_SPREAD : rnd() * Math.PI * 2;
    const dist = HOLD_MIN_M + rnd() * (HOLD_MAX_M - HOLD_MIN_M);
    const east = Math.sin(a) * dist, north = Math.cos(a) * dist;
    const dir = offsetDir(o.anchor, east, north, R);
    // the gate (+z) faces the waystation
    const back = eastNorth(dir, o.anchor, R);
    const yaw = yawFacing(back.east, back.north);
    const sp = spreadAt(dir, yaw, HOLD_SAMPLES, o.sample, R);
    if (!sp) continue;
    let off = Math.abs(((a - fa + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    const score = -1.2 * sp.spread - 2.2 * Math.max(0, off - BEAR_SPREAD) - off * 0.25 - Math.abs(dist - HOLD_BEST_M) / 900 + 0.1 * rnd();
    const cand = { dir, yaw, h: sp.h, base: sp.lo, dist, east, north, spread: sp.spread, flat: true };
    if (sp.spread <= SITE_SPREAD_MAX) { if (score > bestScore) { bestScore = score; best = cand; } }
    else if (score > bestWetScore) { bestWetScore = score; bestWet = cand; }
  }
  if (best) return best;
  if (bestWet) { bestWet.flat = false; return bestWet; }
  return null;
}

// The Hollow Cairn: away from the waystation, 0.7-1.4 km from the Hold, dry.
export function chooseCairn(o) {
  const R = o.R, rnd = rng((o.seed >>> 0) ^ 0xca124);
  const awayW = eastNorth(o.hold, o.waystation, R);
  const wa = Math.atan2(-awayW.east, -awayW.north);       // bearing from the Hold away from the waystation
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < (o.tries || 48); i++) {
    const a = wa + (rnd() - 0.5) * Math.PI * 1.2;
    const dist = CAIRN_MIN_M + rnd() * (CAIRN_MAX_M - CAIRN_MIN_M);
    const east = Math.sin(a) * dist, north = Math.cos(a) * dist;
    const dir = offsetDir(o.hold, east, north, R);
    const sp = spreadAt(dir, 0, CAIRN_SAMPLES, o.sample, R);
    if (!sp) continue;
    const score = -sp.spread + 0.2 * rnd();
    if (score > bestScore) { bestScore = score; best = { dir, yaw: rnd() * Math.PI * 2, h: sp.h, dist, spread: sp.spread }; }
  }
  return best;
}

// ---------------------------------------------------------------- the layout
// Site frame: x right, z forward (towards the gate and the waystation), m. y over the
// part's base. group: parts of one building share a base (its lowest ground, less
// 5 cm) so the walls line up; 'own' parts sit on their own ground (palisade, props).
// yaw: extra turn (rad) over the Hold's; for a wall, its length runs along local x.
const H = Math.PI / 2;
const P = (prefab, x, z, yaw = 0, o = {}) => ({ prefab, x, z, y: o.y || 0, yaw, group: o.group || 'own', sink: o.sink || 0, key: o.key || null });
export const MOD = (type, tier = 'timber') => `mod_${type}_${tier}`;

export function holdLayout() {
  const L = [];
  // the palisade: 32 m square, 8 pieces a side; an 8 m opening in the front (+z) side
  for (let i = 0; i < 8; i++) {
    const c = -14 + i * 4;
    if (c !== -2 && c !== 2) L.push(P(MOD('palisade'), c, 16, 0, { sink: 0.1 }));
    L.push(P(MOD('palisade'), c, -16, 0, { sink: 0.1 }));
    L.push(P(MOD('palisade'), -16, c, H, { sink: 0.1 }));
    L.push(P(MOD('palisade'), 16, c, H, { sink: 0.1 }));
  }
  // the hall: 8 x 8 m (x -4..4, z -12..-4), timber, a door in front, flat plank roof
  const hall = { group: 'hall' };
  L.push(P(MOD('window'), -2, -4, 0, hall), P(MOD('doorway'), 2, -4, 0, hall), P(MOD('door'), 2, -4, 0, { ...hall, key: 'hallDoor' }));
  L.push(P(MOD('wall'), -2, -12, 0, hall), P(MOD('wall'), 2, -12, 0, hall));
  L.push(P(MOD('window'), -4, -6, H, hall), P(MOD('wall'), -4, -10, H, hall), P(MOD('wall'), 4, -6, H, hall), P(MOD('window'), 4, -10, H, hall));
  for (const [x, z] of [[-2, -6], [2, -6], [-2, -10], [2, -10]]) L.push(P(MOD('floor'), x, z, 0, { ...hall, y: 3 }));
  // the store: 4 x 4 m (x -12..-8, z 0..4), the door towards the yard (+x)
  const store = { group: 'store' };
  L.push(P(MOD('doorway'), -8, 2, H, store), P(MOD('wall'), -12, 2, H, store), P(MOD('wall'), -10, 0, 0, store), P(MOD('wall'), -10, 4, 0, store));
  L.push(P(MOD('floor'), -10, 2, 0, { ...store, y: 3 }));
  // the archive: 4 x 8 m of ashlar (x 8..12, z -6..2), the door towards the yard (-x)
  const arch = { group: 'archive' };
  L.push(P(MOD('doorway', 'stone'), 8, 0, H, arch), P(MOD('window', 'stone'), 8, -4, H, arch));
  L.push(P(MOD('wall', 'stone'), 12, 0, H, arch), P(MOD('wall', 'stone'), 12, -4, H, arch));
  L.push(P(MOD('wall', 'stone'), 10, 2, 0, arch), P(MOD('wall', 'stone'), 10, -6, 0, arch));
  L.push(P(MOD('floor', 'stone'), 10, 0, 0, { ...arch, y: 3 }), P(MOD('floor', 'stone'), 10, -4, 0, { ...arch, y: 3 }));
  // the lookout: four posts, a deck at 3 m and a breastwork (x -14..-10, z -14..-10)
  const tower = { group: 'tower' };
  for (const [x, z] of [[-14, -14], [-10, -14], [-14, -10], [-10, -10]]) L.push(P(MOD('pillar'), x, z, 0, tower));
  L.push(P(MOD('floor'), -12, -12, 0, { ...tower, y: 3 }));
  L.push(P(MOD('half_wall'), -12, -14, 0, { ...tower, y: 3 }), P(MOD('half_wall'), -12, -10, 0, { ...tower, y: 3 }), P(MOD('half_wall'), -14, -12, H, { ...tower, y: 3 }), P(MOD('half_wall'), -10, -12, H, { ...tower, y: 3 }));
  L.push(P('iron_lantern', -12, -12, 0, { ...tower, y: 3 }));
  // the yard
  L.push(P('stone_well', 0, 4, 0.3, { sink: 0.1 }));
  L.push(P('FIRE', 5, 8, 0.7, { sink: 0.04, key: 'fire' }));
  L.push(P('smithy_forge', -6, 9, H, { sink: 0.05 }));
  L.push(P('wooden_crate', -7, 4.5, 0.2, { sink: 0.06 }), P('wooden_crate', -7.2, 5.6, 0.9, { sink: 0.06 }), P('wooden_crate', -12.6, 5.2, 0.1, { sink: 0.06 }));
  L.push(P('iron_lantern', -4.6, 17, 0), P('iron_lantern', 4.6, 17, 0));
  L.push(P('founder_seal', 0, -14.6, 0, { sink: 0.12 }));
  return L;
}
// the footprint of each building (site frame, m) for its shared base
export const GROUP_SAMPLES = {
  hall: [[-4, -4], [4, -4], [-4, -12], [4, -12], [0, -8]],
  store: [[-12, 0], [-8, 0], [-12, 4], [-8, 4]],
  archive: [[8, -6], [12, -6], [8, 2], [12, 2]],
  tower: [[-14, -14], [-10, -14], [-14, -10], [-10, -10]],
};

// Where the people of the Hold stand (site frame m), and the cairn's.
export const POSTS = {
  captain: { site: 'hold', at: [3.2, -1.8], face: [0, 6] },
  quartermaster: { site: 'hold', at: [-6.4, 2.4], face: [0, 2] },
  scribe: { site: 'hold', at: [6.6, -0.4], face: [0, 0] },
  wenna: { site: 'hold', at: [6.8, 9.6], face: [5, 8] },
  guard1: { site: 'hold', at: [-4.2, 18.4], face: [-4, 30] },
  guard2: { site: 'hold', at: [4.2, 18.4], face: [4, 30] },
  merrow: { site: 'cairn', at: [0, 2.4], face: [0, 0] },
  aldo: { site: 'cairn', at: [1.8, -1.2], face: [0, 0] },
  aldo_home: { site: 'hold', at: [8.4, 10.6], face: [5, 8] },
};
export const CAIRN_LAYOUT = [
  P('ritual_altar', 0, 0, 0, { sink: 0.08 }),
  P('eldritch_monolith', 0, -3.2, 0, { sink: 0.3 }),
  P('ruin_arch', -3.4, 1.2, 1.1, { sink: 0.15 }),
];

// site frame (x, z) -> unit direction on the moon
export function siteDir(site, x, z, R) {
  const en = localToEN(x, z, site.yaw);
  return offsetDir(site.dir, en.east, en.north, R);
}
export { hashStr };
