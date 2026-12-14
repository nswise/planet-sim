// How fast a person on foot can dig, from real labour figures.
//
// One block of the world is 2 m wide (the walker is 0.9 blocks = 1.8 m tall),
// so one block holds 8 m3 of ground. Digging uses the world clock: rates are in
// cubic metres per game hour, and the speed buttons (Normal = 1 game hour per
// second) speed it up or slow it down with everything else.
//
// Sources (rates at a steady all-day pace, digging and throwing the earth
// aside, average adult man with pick and shovel):
// - ILO labour-based works productivity norms: soft soil about 5-6 m3 per
//   worker-day, firm soil 3.5-4.5, very hard or stony soil 2-3, rock about 0.8
//   (flagged by the ILO itself as probably too high for hard rock).
// - Construction manpower handbooks: about 0.76 m3/h for loam or sand,
//   0.61 m3/h for clay or heavy soil.
// - Women: no study measures digging by sex directly. Maximal work capacity
//   is about 30-40% lower on average (mostly body size, Ergonomics 1988) and
//   heavy lifting strength 49-63% of men's (IRSST). We use 70% of the man's
//   rate as the average; real people vary more than that gap.
// - Bare hands: no study; our own estimate. Loose sand can be scooped, soil
//   only scraped, stone not at all.

import { AIR, STONE, DIRT, SAND, GRAVEL, WATER, CORE } from './materials.js';
import { sculpt } from './tools.js';

import { METERS_PER_BLOCK } from './environment.js';
export { METERS_PER_BLOCK };
export const BLOCK_M3 = METERS_PER_BLOCK ** 3;
// The ground surface sits where density crosses 127.5 and density changes by
// about 127 per block of depth, so 127 density units are one block of ground.
const UNITS_PER_BLOCK = 127;

// m3 per game hour, average man
const RATE = {
  shovel: { [SAND]: 0.85, [DIRT]: 0.6, [GRAVEL]: 0.35, [STONE]: 0.08 },
  hands: { [SAND]: 0.25, [DIRT]: 0.06, [GRAVEL]: 0.03, [STONE]: 0 },
};
export const BODY = { man: 1, woman: 0.7 };
export const DIGGERS = [['Man', 'man'], ['Woman', 'woman']];
export const IMPLEMENTS = [['Pick & shovel', 'shovel'], ['Bare hands', 'hands']];

export function digRate(mat, body, tool) {
  if (mat === WATER) return 4; // bailing loose water
  return (RATE[tool][mat] || 0) * BODY[body];
}

// Game hours to dig out one whole block of this material (Infinity if impossible).
export function hoursPerBlock(mat, body, tool) {
  const r = digRate(mat, body, tool);
  return r > 0 ? BLOCK_M3 / r : Infinity;
}

// A person digs for hours game hours around a point (grid coordinates).
// The work is shared over the ground inside rad; each cell gives way at the
// rate its own material allows, so a pocket of sand in stone goes first.
// Returns the m3 of ground removed.
export function digBy(w, gx, gy, gz, rad, hours, body, tool) {
  if (hours <= 0) return 0;
  const N = w.N, vox = w.vox, dens = w.dens, ri = Math.ceil(rad);
  const cx = Math.floor(gx), cy = Math.floor(gy), cz = Math.floor(gz);
  const cells = [];
  let total = 0;
  for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
    const X = cx + dx, Y = cy + dy, Z = cz + dz;
    if (X < 1 || Y < 1 || Z < 1 || X >= N - 1 || Y >= N - 1 || Z >= N - 1) continue;
    const dist = Math.hypot(X + 0.5 - gx, Y + 0.5 - gy, Z + 0.5 - gz);
    if (dist > rad) continue;
    const i = X + N * (Y + N * Z), m = vox[i];
    if (m === AIR || m === CORE) continue;
    const wgt = 1 - dist / rad;
    cells.push(i, wgt);
    total += wgt;
  }
  let removed = 0;
  for (let k = 0; k < cells.length; k += 2) {
    const i = cells[k], m = vox[i];
    const share = (hours * cells[k + 1]) / total;
    const blocks = (digRate(m, body, tool) * share) / BLOCK_M3;
    if (blocks <= 0) continue;
    if (m === WATER) { if (Math.random() < blocks * 4) w.set(i, AIR); continue; }
    const nd = dens[i] - blocks * UNITS_PER_BLOCK;
    removed += Math.min(blocks, (dens[i] - 64) / UNITS_PER_BLOCK) * BLOCK_M3;
    if (nd < 128) w.set(i, AIR, nd);
    else w.setDensity(i, nd);
  }
  return removed;
}

// Heaping up loose material goes at the pace of shovelling loose sand.
// Returns the m3 added.
export function raiseBy(w, gx, gy, gz, rad, hours, body, tool, mat) {
  if (hours <= 0) return 0;
  const blocks = (digRate(SAND, body, tool) * hours) / BLOCK_M3;
  if (mat === WATER) {
    // pouring water from a bucket: about 1 m3 an hour
    sculpt(w, gx, gy, gz, rad, (hours * 1) / BLOCK_M3 / 4, 'raise', WATER);
    return hours;
  }
  // spread the volume over the brush: sum of weights for a sphere of radius rad
  let total = 0;
  const ri = Math.ceil(rad);
  for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
    const d = Math.hypot(dx + 0.5 - (gx % 1), dy + 0.5 - (gy % 1), dz + 0.5 - (gz % 1));
    if (d <= rad) total += 1 - d / rad;
  }
  if (total <= 0) return 0;
  sculpt(w, gx, gy, gz, rad, (blocks / total) * (UNITS_PER_BLOCK / 255), 'raise', mat);
  return blocks * BLOCK_M3;
}
