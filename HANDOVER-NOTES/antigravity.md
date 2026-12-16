# Handover notes: Antigravity (2026-12-17)

## What was done

1. **Baseline snapshot committed (`da1bd0b`)**
   - Verified `npm run build:world` and captured orbit, flying, and walking baselines.
   - Committed the 60 pending specialist WIP files as a clean snapshot so nothing was lost.

2. **Crack-free 2:1 LOD, digging, MineralId, and live tide/wave water hook (`9766003`)**
   - Wired `lod.js` and `worker.js` to finish the voxel specialist's contract (`VOXEL.md`):
     - Raised `SPLIT` to `1.75` (`>= sqrt(3)`) to guarantee the 2:1 restricted octree invariant.
     - Computed each shown chunk's 26-bit finer-neighbour mask (`maskFor`) from `splitSet`, dispatching seamless background remeshes (`place: false`) whenever a chunk's mask changes while keeping the previous mesh visible until ready.
     - Verified boundary vertex agreement to `<= 0.00001 m` between both same-level and fine-vs-coarse chunks.
     - Wired `edits.js` (`loadOps`, `saveOp`, `ModifyTerrain`, `heightUnderOps`, worker `edits`/`edit`/`measure` messages) for persistent terrain digging/building per planet fingerprint.
     - Attached `aWater` and `aTex` to water geometries in `lod.js`, hooked `installWaterHook` in `materials.js`, and wired live tide + storm surge + wind wave displacement in `weatherhook.js`.
     - Exposed `shape.mineralAt` and `shape.mineralNames` on `PlanetShape` (`planet.js`) so `rockplace.js` reads real `MineralId` values.

3. **Lush Blender trees, new woodland shrub, completed Silver fir, and undergrowth overhaul**
   - Enriched `tools/blender/lib/cards.py` (`broad_cluster`) with secondary branchlets, denser leaf arrangement, and terminal leaf clusters so broadleaf foliage cards form natural, billowing, light-filtering crowns instead of sparse confetti.
   - Tuned `tools/blender/species.py` and rebuilt 8 core species in Blender 5.3: **oak** (now lush and includes `oak_leaf_s.png` shadow mask), **beech**, **birch**, **maple**, **pine**, **emergent**, **fir** (finished `fir.json` and upgraded from `plants-v0` to `blender-v1`), plus added a new **`shrub`** species (hazel/hawthorn, `blender-v1`) replacing the blobby procedural shrubs at eye level.
   - Ran `tools/blender/catalogue.py` (`ASSETS.md` and `assets/flora/registry.json` now list all 18 `blender-v1` species).
   - Added `FALLBACK_GROW` mappings in `placement.js` (`jungle` -> `emergent`, `redwood` -> `fir`, `cypress` -> `spruce`, `olive` -> `broadleaf`, `juniper` -> `shrub`, `treefern` -> `palm`) so no crude `vegetation.js` blobs appear in forests, while automatically deferring once dedicated models are added to `registry.json`.
   - Fixed inverted triangle winding on `fallenLog` in `plants.js` (fallen logs were backface-culled outside and rendered as hollow black silhouettes).
   - Replaced the solid-paddle `plants-v0` fern card with a lacy 3D pinnate fern and replaced faceted icosahedron moss with low organic overlapping moss cushions in `plants.js`.
   - Added a null-guard on `m.bark`/`m.bark1` in `plants.js`.
   - Added `node tools/pack-rocks.mjs` to `npm run build:world` in `package.json`.

4. **Richer close-up ground detail and walkable caves/overhangs**
   - Enhanced `ground.js` close-up detail (`0-55 m`) with stronger 1 m relief plus a 0.5 m micro-scale pass (`0-18 m`), and enriched forest floor leaf litter and moss blending across mild/warm forests.
   - Added local-up mesh raycasting (`meshFloorAndCeil`) for walking mode in `main.js` (with cave ceiling check and fallback to analytic `gH`) so caves, arches, overhangs, and dug holes are genuinely walkable without snapping the player up onto the roof.
   - Verified real karst caves and layered overhangs exist in `Talveno` (e.g. `lat=30.492, lon=8.504` opens directly into a walkable cave 3 m below surface altitude).
   - Exposed `window.__modifyTerrain` and `window.__moon.modifyTerrain`.

5. **Critical playability fixes: worker-leak deadlock, inverted controls, and ground launch**
   - Fixed a critical worker-leak bug in `src/engine/lod.js` where `while (this.idle.length && this.dispatch(this.idle.pop()))` permanently dropped idle workers whenever `want.length < this.idle.length` (e.g. starting in orbit), freezing the world at 8 coarse orbit chunks (`0 building · 31 waiting`) with a flat blurry sphere miles beneath the height floor.
   - Fixed `n.remesh` truthiness checks (`n.remesh === true` instead of `n.remesh`, since `'building'` is truthy), guarded duplicate idle pushes across seed changes, and prioritized chunk streaming by angular proximity (`dist / size`) so the ground directly under the player refines to 1 m detail first (~5 s).
   - Fixed inverted horizontal controls in `src/engine/main.js` (`E.crossVectors(N, U)` instead of `U × N`, matching screen-right `Rt = F × U` so mouse right/left and A/D/Arrows all align).
   - Updated default launch (`world.html` with no URL hash) to start on sunlit, hilly ground in Walking mode (`alt = 2 m`) with local afternoon sun, improved `Walk (G)` to settle smoothly onto ground from any flying height, improved `Somewhere on land` to choose sunlit land, and tightened `meshFloorAndCeil` (`+0.8 m`, `near = 0.01`) for smooth walking over slopes and chunk refinements.
   - Verified end-to-end in headless Edge (RTX GPU): bare `world.html` loads 1 m ground detail in 5 s and finishes all 1,068 chunks (`0 building · 0 waiting`, 6/6 idle workers, 198k plants, 5.1k rocks), W/A/S/D and mouse look directions match screen axes, and cold-boot orbit (`#alt=3500000`) settles cleanly at 279 chunks (`0 building · 0 waiting`).

## What is still open / suggested next steps

1. **Remaining Blender species & small plants**
   - Rebuild the remaining broadleaf species (`willow`, `poplar`, `acacia`, `baobab`, `mangrove`, `dwarfshrub`) with the new denser `cards.py` recipe if desired, and add dedicated models for `jungle`, `redwood`, `cypress`, `olive`, `juniper`, `treefern`, and `cactus`.
   - Build `blender-v1` sculpted rock models into `assets/rocks/` (`ROCKS.md` contract) — `pack-rocks.mjs` is already wired into `npm run build:world`.
   - Build `blender-v1` small undergrowth models (ferns, grass, bilberry, reeds, fallen logs) to replace `plants-v0` `small.glb`.

2. **Remaining `PACK.md` gaps**
   - **Landforms (`tectonics.js`, `LANDFORMS.md`):** add `tidal`, `quakeRate`, `quakeMax`, `vents`, `geotherm`, `ash` map layers (bump `MAP_VERSION` in `mapcache.js` when adding these!), gothic landform profiles (`aLand`: basalt columns, obsidian ridges, slate cliffs, ash steppes, peat bogs, geothermal valleys), and vector river splines (`rivers.js`).
   - **Digging UI & tools:** `ModifyTerrain` is wired and persisted in IndexedDB, but needs player-facing slow bare-hand digging interaction (click/hold with progress, rock pickup).
   - **Caves:** add cave-wall lighting/ambient darkening and sea-cave flora (`ASSETS.md`), and verify seam continuity on chunks straddling cube edges (`VOXEL.md` §5).
   - **Browser QA gate:** run `node tools/qa/browser-probe.mjs all --gpu` to verify pole-crossing parallel transport, float32 precision, VRAM budget (`<= 5 GB`), and 60 FPS frame-time budget (`<= 4 ms` main-thread planet time).
