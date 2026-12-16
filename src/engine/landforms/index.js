// LANDFORMS: real-world features added on top of the plates, rivers and deltas
// (LANDFORMS.md). planet.js calls applyLandforms() once per column in
// heightWater(), after rivers, deltas and the layered cliffs, before the gothic
// basalt columns. Each module edits ctx in place and must return at once where
// its features cannot be (cheap masks first): this runs for every lattice node.
//
// ctx (in): shape (PlanetShape: noise nX/nH/nD, moisture(x,y,z), temperature(y,h)),
//   map (tectonics output, may lack fields on old maps), node (nearest map node),
//   x, y, z (unit direction), minWave (smallest feature size wanted, m: skip
//   detail below it), base (map height, m), mnt (0..1 mountains), glac (0..1 ice-age
//   glacier), layered (0..1 layered rock), chan (1 in a river channel), floorLev
//   (nearby river or lake level, -1e9 if none), riv: {bd, hw, w, depth, edge}
//   (nearest river: distance to its line, half width, water level, depth, flood
//   plain edge; bd = 1e9 if none).
// ctx (in/out): h (ground height, m above sea level), wl (water surface, m;
//   0 = sea level), cover (MineralId for loose cover, -1 = keep), rock
//   (MineralId for bedrock near the top, -1 = keep), rockDepth (m).
// Keep every feature deterministic and a function of position only (no chunk
// state), so chunks meet without seams.
import { coast } from './coast.js';
import { relief } from './relief.js';
import { drylandsAndIce } from './drylands.js';

export const LANDFORMS = true;
export function makeLandformCtx() {
  return { shape: null, map: null, node: 0, x: 0, y: 0, z: 0, minWave: 1, base: 0, mnt: 0, glac: 0, layered: 0,
    chan: 0, floorLev: -1e9, riv: { bd: 1e9, hw: 0, w: -1e9, depth: 0, edge: 0 },
    h: 0, wl: 0, cover: -1, rock: -1, rockDepth: 0 };
}
export function applyLandforms(ctx) {
  relief(ctx);         // mountains, cliffs, gullies, scree (relief.js)
  drylandsAndIce(ctx); // dunes, salt flats, wadis, badlands, glaciers, moraines, permafrost, hot springs (drylands.js)
  coast(ctx);          // sea cliffs, stacks, spits, lagoons, barrier islands, reefs (coast.js)
}
