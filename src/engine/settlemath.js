// ATLAS (slice 3): the settlements of the atlas, planned (pure, tested in node:
// tests/atlas.test.mjs). atlas.js builds them near the player from these plans,
// as quests.js builds Stillwater Hold from holdmath.js: modular pieces
// (modular.js, timber and stone) and props (worldobjects.js) placed as authored
// objects, never the player's, never saved with their builds.
//
// Kinds:
//   - village (folk): three or four timber huts of 4 x 4 m, a well, a fire, a
//     trader's stall, a notice board, a fence or two;
//   - archive (the Scribes): an ashlar hall of 8 x 4 m, lanterns, crates of
//     scrolls, a fire, the board;
//   - shrine (the Heard): an altar before a monolith, a ruined arch, lanterns, a
//     fire, the board (the cult pins its own notices);
//   - camp (hunters): two lean-tos, a fire, a hide rack of crates, the board;
//   - waystation: the Warden waystation shell (firsthourmath.js SITE_PARTS: a
//     stone shelter, a cold hearth, a crate and a ruin arch).
// Real sizes: a one-room peasant house of 4 x 4 m to 5 x 8 m is typical of the
// medieval longhouse and cottage (single bay ~4 m); the modular pieces are 4 m.
//
// Each plan also lists its folk (names from the region's names, faction by kind,
// a trader in each), where they stand, and the board, trader and fire spots.
// chooseSpot picks a dry, flat spot within a few hundred metres of the place.

import { offsetDir, localToEN, rng, hashStr, SITE_PARTS, SHELTER_SAMPLES } from './firsthourmath.js';
import { PEOPLE } from './atlas.text.js';

const H = Math.PI / 2;
const P = (prefab, x, z, yaw = 0, o = {}) => ({ prefab, x, z, y: o.y || 0, yaw, group: o.group || 'own', sink: o.sink || 0, key: o.key || null });
export const MOD = (type, tier = 'timber') => `mod_${type}_${tier}`;
export const BOARD_PREFAB = 'atlas_board';     // registered by atlas.js (a post and a plank board)
export const FIRE = 'FIRE';                    // stone_fire_pit where the crafting prefabs are in, else warden_fire_pit

// a 4 x 4 m hut centred at (cx, cz), its door facing +z turned by `turn` (multiples of pi/2)
function hut(L, g, cx, cz, turn, tier = 'timber') {
  const rot = (x, z) => [cx + x * Math.cos(turn) + z * Math.sin(turn), cz - x * Math.sin(turn) + z * Math.cos(turn)];
  const add = (type, x, z, yaw, o = {}) => { const [px, pz] = rot(x, z); L.push(P(MOD(type, tier), px, pz, yaw + turn, { group: g, ...o })); };
  add('doorway', 0, 2, 0); add('wall', 0, -2, 0); add('window', -2, 0, H); add('wall', 2, 0, H);
  add('floor', 0, 0, 0, { y: 3 });
}
export const FOOTPRINT = { village: 17, archive: 11, shrine: 9, camp: 9, waystation: 8 };

export function layoutOf(kind, seed = 0) {
  const r = rng(hashStr(`layout|${kind}|${seed}`));
  const L = [], spots = {};
  if (kind === 'village') {
    const huts = [[-9, -7, 0], [8, -8, 0], [-10, 7, H], [9, 7, -H]];
    const n = 3 + (r() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) hut(L, `hut${i}`, huts[i][0], huts[i][1], huts[i][2]);
    L.push(P('stone_well', 0, -1, 0.3, { sink: 0.1 }));
    L.push(P(FIRE, 3, 4, 0.7, { sink: 0.04, key: 'fire' }));
    L.push(P('wooden_crate', 12.6, -1.4, 0.2, { sink: 0.06 }), P('wooden_crate', 13.2, -0.2, 0.9, { sink: 0.06 }), P('wooden_crate', 12.4, 1.0, 0.4, { sink: 0.06 }));
    L.push(P('iron_lantern', 11.2, 1.8, 0), P('iron_lantern', -2.4, 9.5, 0));
    for (const [x, z, y] of [[-15, -2, H], [-15, 2, H], [15, -4, H]]) L.push(P(MOD('fence'), x, z, y, { sink: 0.05 }));
    spots.board = [-3.6, 9.6, 0.15]; spots.trader = [11.4, 0.2, -H]; spots.fire = [3, 4];
    spots.folk = [[1.2, 6], [-6, 2.5], [6, -3.5], [-2, -6], [4.6, 1.2]];
  } else if (kind === 'archive') {
    const g = 'hall';
    L.push(P(MOD('doorway', 'stone'), 0, 2, 0, { group: g }), P(MOD('window', 'stone'), -4, 2, 0, { group: g }), P(MOD('window', 'stone'), 4, 2, 0, { group: g }));
    L.push(P(MOD('wall', 'stone'), -4, -2, 0, { group: g }), P(MOD('wall', 'stone'), 4, -2, 0, { group: g }), P(MOD('wall', 'stone'), 0, -2, 0, { group: g }));
    L.push(P(MOD('wall', 'stone'), -6, 0, H, { group: g }), P(MOD('wall', 'stone'), 6, 0, H, { group: g }));
    for (const x of [-4, 0, 4]) L.push(P(MOD('floor', 'stone'), x, 0, 0, { group: g, y: 3 }));
    L.push(P('iron_lantern', -1.8, 3.2, 0), P('iron_lantern', 1.8, 3.2, 0));
    L.push(P('wooden_crate', -4.5, -0.6, 0.1, { sink: 0.06, group: g }), P('wooden_crate', -4.4, 0.6, 0.5, { sink: 0.06, group: g }), P('wooden_crate', 4.6, -0.5, 1.2, { sink: 0.06, group: g }));
    L.push(P(FIRE, 0, 8, 0.4, { sink: 0.04, key: 'fire' }));
    L.push(P('ruin_arch', -7.5, 7.5, 0.6, { sink: 0.15 }));
    spots.board = [3.4, 4.6, 0]; spots.trader = [-1.6, 0.2, 0]; spots.fire = [0, 8];
    spots.folk = [[2.6, -0.3], [-2.4, 6.6], [3.0, 7.2]];
  } else if (kind === 'shrine') {
    L.push(P('ritual_altar', 0, 0, 0, { sink: 0.08 }), P('eldritch_monolith', 0, -3.4, 0, { sink: 0.3 }));
    L.push(P('ruin_arch', -4, 1.6, 1.1, { sink: 0.15 }), P('ruin_arch', 4.2, 1.2, -1.0, { sink: 0.15 }));
    L.push(P('iron_lantern', -2.2, -2.2, 0), P('iron_lantern', 2.2, -2.2, 0));
    L.push(P(FIRE, 0, 6.5, 0.2, { sink: 0.04, key: 'fire' }));
    L.push(P('wooden_crate', 5.6, 5.2, 0.3, { sink: 0.06 }));
    spots.board = [-5.2, 5.4, 0.5]; spots.trader = [5.2, 4.2, -0.6]; spots.fire = [0, 6.5];
    spots.folk = [[0, 2.4], [-2.6, 4.8], [2.8, 7.4]];
  } else if (kind === 'camp') {
    for (const [x, z, t] of [[-4, -3, 0.3], [4.5, -2.5, -0.4]]) {
      L.push(P(MOD('half_wall'), x, z, t, { sink: 0.05 }));
      L.push(P(MOD('floor'), x + Math.sin(t) * 1.2, z + Math.cos(t) * 1.2, t, { y: 1.6 }));
    }
    L.push(P(FIRE, 0, 2, 0.6, { sink: 0.04, key: 'fire' }));
    L.push(P('wooden_crate', 6.2, 3.4, 0.4, { sink: 0.06 }), P('wooden_crate', 6.6, 4.5, 1.3, { sink: 0.06 }), P('iron_lantern', -1.4, -4.2, 0));
    spots.board = [-6, 3.6, 0.8]; spots.trader = [5.4, 4.6, -0.8]; spots.fire = [0, 2];
    spots.folk = [[-1.8, 3.4], [2, 0.4], [-3, 0]];
  } else if (kind === 'waystation') {
    for (const p of SITE_PARTS) if (p.key !== 'seal') L.push(P(p.key === 'hearth' ? 'HEARTH' : p.prefab, p.x, p.z, p.yaw || 0, { y: p.y, group: p.group === 'shelter' ? 'shelter' : 'own', sink: p.sink || 0, key: p.key }));
    spots.hearth = [0, 0.45]; spots.folk = [];
  }
  return { kind, items: L, spots };
}
// the footprint of each building (site frame m) for its shared base, by group name
export function groupSamples(plan) {
  const out = {};
  for (const it of plan.items) {
    if (it.group === 'own') continue;
    (out[it.group] || (out[it.group] = [])).push([it.x, it.z]);
  }
  if (out.shelter) out.shelter = SHELTER_SAMPLES.map((s) => s.slice());
  return out;
}

// The folk of a settlement: [{ id, role, species, name, at: [x, z], face: [x, z] }]
const SPECIES = {
  village: { trader: 'villager', elder: 'villager', folk: ['villager', 'villager', 'pilgrim', 'traveller'] },
  archive: { trader: 'scribe', elder: 'scribe', folk: ['scribe', 'pilgrim'] },
  shrine: { trader: 'heard_cantor', elder: 'heard_cantor', folk: ['heard_cantor', 'pilgrim'] },
  camp: { trader: 'scout', elder: 'scout', folk: ['scout', 'traveller'] },
};
export function folkOf(placeId, kind, region, seed = 0) {
  const S = SPECIES[kind];
  if (!S) return [];
  const plan = layoutOf(kind, seed);
  const r = rng(hashStr(`folk|${placeId}|${seed}`));
  const names = (PEOPLE[region] || PEOPLE.watched).slice();
  const takeName = () => { const i = Math.floor(r() * names.length); return names.splice(i, 1)[0] || 'Someone'; };
  const out = [];
  const tr = plan.spots.trader;
  out.push({ id: `${placeId}:trader`, role: 'trader', species: S.trader, name: takeName(), at: [tr[0], tr[1]], face: [tr[0] + Math.sin(tr[2]) * -2, tr[1] - Math.cos(tr[2]) * 2] });
  const n = kind === 'village' ? 2 + Math.floor(r() * 3) : 1 + Math.floor(r() * 2);
  const fire = plan.spots.fire || [0, 0];
  for (let k = 0; k < n && k < plan.spots.folk.length; k++) {
    const at = plan.spots.folk[k];
    out.push({ id: `${placeId}:f${k}`, role: k === 0 ? 'elder' : 'folk', species: k === 0 ? S.elder : S.folk[Math.floor(r() * S.folk.length)], name: takeName(), at: at.slice(), face: fire.slice() });
  }
  return out;
}

// A dry, flat spot for a footprint of radius `rad` m within `searchM` of unit direction dir.
// o: { dir, seed, sample(x, y, z) -> [ground m, water m], R, rad, searchM, tries }.
// Returns { dir, yaw, spread, base } (base: the lowest ground) or null when all is water.
const DRY = 0.6;
export function chooseSpot(o) {
  const r = rng((o.seed >>> 0) ^ 0x9e3779b9), R = o.R, rad = o.rad || 10, tries = o.tries || 24, searchM = o.searchM || 300;
  const ring = [[0, 0]];
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; ring.push([Math.cos(a) * rad, Math.sin(a) * rad]); }
  let best = null;
  for (let t = 0; t < tries; t++) {
    const a = r() * Math.PI * 2, dist = t === 0 ? 0 : searchM * Math.sqrt(r());
    const c = t === 0 ? o.dir : offsetDir(o.dir, Math.sin(a) * dist, Math.cos(a) * dist, R);
    const yaw = r() * Math.PI * 2;
    let lo = Infinity, hi = -Infinity, ok = true;
    for (const [x, z] of ring) {
      const en = localToEN(x, z, yaw);
      const p = x || z ? offsetDir(c, en.east, en.north, R) : c;
      const s = o.sample(p[0], p[1], p[2]);
      if (!Number.isFinite(s[0]) || s[0] < 0.5 || (Number.isFinite(s[1]) && s[1] > s[0] - DRY)) { ok = false; break; }
      if (s[0] < lo) lo = s[0]; if (s[0] > hi) hi = s[0];
    }
    if (!ok) continue;
    const score = (hi - lo) + dist / 400;
    if (!best || score < best.score) best = { dir: c, yaw, spread: hi - lo, base: lo, score };
    if (best.spread < 0.6 && t > 6) break;
  }
  return best;
}
// site frame (x, z) -> unit direction
export function siteDir(site, x, z, R) {
  const en = localToEN(x, z, site.yaw);
  return offsetDir(site.dir, en.east, en.north, R);
}
