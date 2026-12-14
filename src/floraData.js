// The 23 plant species, as plain data: shared by the old engine (flora.js)
// and the full-size moon (src/engine/placement.js, which runs in background
// workers and so cannot load the 3D code). Heights here are full size.

import { DIRT, SAND } from './materials.js';

// Modelled on Earth's forest types (boreal taiga, temperate broadleaf,
// temperate rainforest, Mediterranean, tropical rain and dry forest,
// savanna, mangrove, desert, tundra). H: mature height in blocks (2 m);
// trees run a little taller than on Earth in the lighter gravity.
export const BASE_SPECIES = [
  // boreal taiga
  { name: 'Spruce', T: [-12, 7], M: [0.35, 1], ground: [DIRT], density: 0.8, grow: 0.04, seed: 0.08, kind: 'spruce', H: 13, bark: 0x5a4233, leaf: 0x24492f },
  { name: 'Fir', T: [-8, 9], M: [0.5, 1], ground: [DIRT], density: 0.6, grow: 0.04, seed: 0.07, kind: 'fir', H: 14, bark: 0x6a5a4e, leaf: 0x2a5236 },
  { name: 'Larch', T: [-16, 3], M: [0.3, 1], ground: [DIRT], density: 0.5, grow: 0.05, seed: 0.07, kind: 'larch', H: 11, bark: 0x6e4a34, leaf: 0x6f9a3e, deciduous: true },
  { name: 'Birch', T: [-10, 13], M: [0.35, 1], ground: [DIRT], density: 0.45, grow: 0.08, seed: 0.1, kind: 'birch', H: 9, bark: 0xd8d2c4, leaf: 0x6e9e3a, deciduous: true },
  // temperate broadleaf
  { name: 'Oak', T: [5, 19], M: [0.45, 1], ground: [DIRT], density: 0.7, grow: 0.04, seed: 0.06, kind: 'broadleaf', H: 11, bark: 0x5e4a3c, leaf: 0x3f7a2a, deciduous: true },
  { name: 'Beech', T: [5, 15], M: [0.55, 1], ground: [DIRT], density: 0.6, grow: 0.04, seed: 0.06, kind: 'beech', H: 13, bark: 0x8a8578, leaf: 0x4a8a2c, deciduous: true },
  { name: 'Maple', T: [3, 16], M: [0.5, 1], ground: [DIRT], density: 0.45, grow: 0.05, seed: 0.08, kind: 'maple', H: 11, bark: 0x6a5a4a, leaf: 0x4a8430, deciduous: true },
  { name: 'Willow', T: [2, 22], M: [0.78, 1], ground: [DIRT], density: 0.25, grow: 0.07, seed: 0.05, kind: 'willow', H: 8, bark: 0x5c4c3c, leaf: 0x7a9a48, deciduous: true },
  // temperate rainforest
  { name: 'Redwood', T: [8, 17], M: [0.8, 1], ground: [DIRT], density: 0.5, grow: 0.03, seed: 0.04, kind: 'redwood', H: 26, bark: 0x7a3e26, leaf: 0x2c5a32 },
  // Mediterranean and dry woodland
  { name: 'Pine', T: [-6, 21], M: [0.25, 0.8], ground: [DIRT, SAND], density: 0.6, grow: 0.05, seed: 0.08, kind: 'pine', H: 12, bark: 0x7a5236, leaf: 0x34603a },
  { name: 'Cypress', T: [11, 22], M: [0.2, 0.55], ground: [DIRT], density: 0.3, grow: 0.04, seed: 0.05, kind: 'cypress', H: 10, bark: 0x6a5040, leaf: 0x2e4f30 },
  { name: 'Olive', T: [13, 23], M: [0.2, 0.5], ground: [DIRT], density: 0.45, grow: 0.03, seed: 0.05, kind: 'olive', H: 4.5, bark: 0x6e665a, leaf: 0x7f8f5e },
  { name: 'Juniper', T: [-5, 18], M: [0.13, 0.4], ground: [DIRT, SAND], density: 0.35, grow: 0.03, seed: 0.05, kind: 'juniper', H: 3, bark: 0x6a5040, leaf: 0x4a6a48 },
  // tropical rainforest
  { name: 'Jungle tree', T: [19, 40], M: [0.65, 1], ground: [DIRT], density: 0.9, grow: 0.07, seed: 0.1, kind: 'jungle', H: 16, bark: 0x7a6a58, leaf: 0x2a7a2a },
  { name: 'Emergent', T: [21, 40], M: [0.75, 1], ground: [DIRT], density: 0.25, grow: 0.04, seed: 0.04, kind: 'emergent', H: 28, bark: 0x9a8e7a, leaf: 0x357f2e },
  { name: 'Tree fern', T: [14, 32], M: [0.75, 1], ground: [DIRT], density: 0.4, grow: 0.08, seed: 0.08, kind: 'treefern', H: 4, bark: 0x4a3a2c, leaf: 0x4f9a36 },
  // tropical dry forest and savanna
  { name: 'Acacia', T: [18, 40], M: [0.25, 0.62], ground: [DIRT], density: 0.22, grow: 0.05, seed: 0.05, kind: 'acacia', H: 6, bark: 0x5d4a3a, leaf: 0x7a8f2e },
  { name: 'Baobab', T: [21, 40], M: [0.22, 0.5], ground: [DIRT], density: 0.06, grow: 0.02, seed: 0.02, kind: 'baobab', H: 11, bark: 0x8a7a6a, leaf: 0x6a8a3a, deciduous: true },
  // coasts
  { name: 'Mangrove', T: [21, 40], M: [0.5, 1], ground: [SAND], density: 0.4, grow: 0.06, seed: 0.07, kind: 'mangrove', H: 6, bark: 0x5a4a3c, leaf: 0x2f6a2c, coast: true },
  { name: 'Palm', T: [20, 40], M: [0.25, 1], ground: [SAND], density: 0.35, grow: 0.06, seed: 0.06, kind: 'palm', H: 9, bark: 0x8a7a62, leaf: 0x3d8f3a },
  // deserts, scrub, tundra
  { name: 'Cactus', T: [13, 45], M: [0, 0.3], ground: [SAND, DIRT], density: 0.1, grow: 0.03, seed: 0.04, kind: 'cactus', H: 3, bark: 0x5c8a48, leaf: 0x4c8a3a },
  { name: 'Shrub', T: [-8, 33], M: [0.15, 1], ground: [DIRT], density: 0.3, grow: 0.12, seed: 0.12, kind: 'shrub', H: 1, bark: 0x5a4636, leaf: 0x5d7d3a },
  { name: 'Dwarf willow', T: [-22, -4], M: [0.2, 1], ground: [DIRT, SAND], density: 0.5, grow: 0.06, seed: 0.1, kind: 'dwarf', H: 0.35, bark: 0x5a4636, leaf: 0x6f7f40, deciduous: true },
];

// How well a species fits a yearly-average temperature T (°C) and moisture M (0..1): 0..1.
export function fitness(sp, T, M) {
  const dT = T < sp.T[0] ? sp.T[0] - T : T > sp.T[1] ? T - sp.T[1] : 0;
  const dM = M < sp.M[0] ? sp.M[0] - M : M > sp.M[1] ? M - sp.M[1] : 0;
  return Math.max(0, 1 - dT / 5 - dM / 0.12);
}
