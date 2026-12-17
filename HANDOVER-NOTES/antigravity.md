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

6. **Seamless ocean & terrain LOD, smooth tree crossfade, asset hitboxes, and modular world builder (RPG foundation)**
   - **Eliminated white ocean & terrain seams (`water.js`, `weatherhook.js`, `lod.js`):**
     - Replaced non-periodic ocean wave frequencies with exact integer multiples of `2*PI/4096` (`TEX_P`) across all 3 axes and smoothly faded wave vertex displacement over `160..680 m` (`wCamDist`) so 4,096 m chunk wraps and coarse ocean chunks stay 100% watertight even in 7.6 m storm seas.
     - Replaced recursive LOD traversal in `lod.js` with strict breadth-first 2:1 balance enforcement (`shownSet` guard + `forceSplit`) so no 4:1 cracks ever form while streaming or in orbit, pre-populated `wantMask` on queued initial chunks, and prioritized visible seam remeshes alongside nearby refinement.
   - **Eliminated tree pop-in (`foliage.js`, `floraAssets.js`, `plants.js`):**
     - Added GPU screen-door Bayer 4x4 distance crossfade (`addDistanceFade`) across a 30 m overlap band (`75..105 m`) between 3D tree models and complementary 2D billboard cards, expanded 3D tree range (`NEAR0=38 m`, `NEAR=105 m`), and tightened rebuild step (`MOVE=2.5 m`, 60 ms).
   - **Added full-sphere asset hitboxes (`collision.js`, `main.js`):**
     - Implemented 2-pass planet-tangent player capsule collision (`PLAYER_R=0.42 m`, `STEP_UP=0.58 m`) against nearby tree trunks, stones/boulders/great rocks (walkable tops + smooth side sliding), and placed modular structures (walls, walkable stairs/floors/foundations, open doorways, and ceilings).
   - **Added Modular World Assembly & Placement System (`worldobjects.js`, `world.html`, `main.js`):**
     - Created a full-sphere modular building & RPG scene system with right-handed local gravity alignment (`tangentFrame`), socket-to-socket snapping (`findSnap`), footprint plant/rock clearing (`clearZones`), IndexedDB auto-persistence per planet fingerprint, portable JSON Export/Import, external Blender/Poly Haven GLB prefab registration (`registerPrefab`), and an in-world **World Builder (`B`)** drawer with 15 built-in gothic/cosmic-horror pieces & composite prefabs (`Gothic Cottage`, `Stone Watchtower`, `Monolith Ritual Ring`, modular foundations, cascading hillside stairs, timber/stone/doorway/window walls, slate roofs, pillars, eldritch monoliths, glowing iron lanterns, village wells, wooden crates).
   - Connected GitHub remote `https://github.com/nswise/planet-sim` (`origin/main`) and pushed.

7. **Blender + Rocks + Poly Haven specialist milestone (18 sculpted `rocks-v1` GLBs + Poly Haven architectural PBR pack)**
   - Built `tools/blender/fetch_polyhaven_rocks.mjs` and upgraded `tools/blender/build_rocks.py` to import **16 real CC0 Poly Haven photogrammetry 3D rock scans** (`boulder_01`, `rock_07`, `rock_09`, `namaqualand_boulder_02..06`, `moon_rock_01..07`, `stone_01`) + 2 bevelled hexagonal basalt columns (`column`, `column_stub`), all smooth-shaded with shared indexed vertices (`use_smooth=True`, UV-stripped, watertight LODs `1400/380/96/26`, `build/rocks/rocks.js` 1.1 MB).
   - Fixed triplanar swirl streaking in `src/engine/rocks.js` (`vROff` now computed from `instanceColor` in the vertex shader instead of AO-modulated `vColor`), eliminating concentric per-triangle streaks when vertex AO (`COLOR_0`) is present.
   - Upgraded `readGlb` in `src/engine/rocks.js` to decode uint16/uint8 normalized `COLOR_0` as well as float32 so Blender's baked vertex AO always renders; `pack-rocks.mjs` now packs all 18 models into `build/rocks/rocks.js` (4.4 MB) and `#rockhud` confirms `18 Blender shapes`.
   - Built `tools/fetch-polyhaven-structures.mjs` and downloaded 4 CC0 **Poly Haven** 1K architectural PBR texture pairs (`medieval_blocks_03`, `dark_wood`, `roof_slates_02`, `plastered_wall_02`) into `assets/textures/structures/`, credited them in `CREDITS.md`, and wired them into `src/engine/worldobjects.js`.

8. **Poly Haven 3D RPG Prop & Structure Pack (`assets/props/`, `props-v1`, 18 models — zero conflict with `claude/unigine-design-port`)**
   - Built `tools/blender/fetch_polyhaven_props.mjs`, `tools/blender/build_props.py`, and `tools/pack-props.mjs` to download, ground (`Y = 0`), optimize (`<= 4.8k` tris, 512 px JPEG PBR), auto-hitbox, and lazy-pack **18 real CC0 Poly Haven 3D dark-fantasy/cosmic-horror RPG models** (`gothic_statue`, `large_castle_door`, `large_iron_gate`, `modular_wooden_pier`, `stone_fire_pit`, `street_lamp_01`, `Lantern_01`, `vintage_oil_lamp`, `brass_candleholders`, `treasure_chest`, `wine_barrel_01`, `wooden_crate_01`, `GothicCabinet_01`, `WoodenTable_01`, `WoodenChair_01`, `wooden_bookshelf_worn`, `vintage_grandfather_clock_01`, `dead_tree_trunk`) into `assets/props/` and `build/props/` (10.7 MB total, 0 KB startup cost — loaded on demand over `file://`).
   - Wired lazy `<script>` loading (`__propPack`) and automatic warm `PointLight` emitters (fire pit, street lamp, lanterns, candles) into `src/engine/worldobjects.js` and credited all 18 models in `CREDITS.md`. Note: `node tools/pack-props.mjs` should be added to `package.json` `build:world` right after merging `claude/unigine-design-port`.

9. **Iteration 1 (post-merge polish with `claude/unigine-design-port`):**
   - **Restored 0 uphill river junctions (`tectonics.js`, `mapcache.js` v10):** Excluded inland lakes (`lake[i] > -1e8`) from fjord carving so rivers entering inland lakes never drop below the lake surface. `node tools/qa/run.mjs terrain --quick` now passes **7 pass, 2 warn, 0 fail** (0 rises across all 33,829 stretches & junctions).
   - **Fixed oval white-rimmed donut artifacts visible at 6 km (`landforms/relief.js`):** Replaced `prof(t) = 1 - (1-t)^2.5` (which put a vertical cliff ring around every 2.6 km noise peak) with an organic smooth-footed craggy monadnock profile (`4.4 km` warped spacing) and replaced closed noise-contour fault loops in `tiltedBlocks` with open linear strike planes + gentle noise warp. Visually verified clean natural mountain/valley plains at 6 km.
   - **Dry wadi ribbon skip (`riverribbons.js`):** Ribbons now skip dry desert wadis matching `dry-desert.js` aridity & discharge rules.
   - **Local tidal quakes wired (`weatherhook.js`):** Passes `[U.x, U.y, U.z]` observer direction into `W.events.update` and applies a subtle decaying camera ground-tremor shake on local `M >= 3` tidal quakes.
   - **Added `MineralId.SALT` (id 21, append-only) & gothic dug faces (`minerals.js`, `dry-util.js`, `dry-desert.js`, `chunkgen.js`, `tests/landforms-drylands.test.mjs`):** Salt flats now report `SALT` instead of `CLAY`, and dug faces expose volcanic/basalt/obsidian rock, pale salt/ice, and cyan-tinted tidal crystal. All 73 unit tests pass.

10. **Iteration 2 (Interactive Bare-Hand Digging, River Bridges, Gothic Ruins, Flickering Lights & Custom Blueprints):**
   - **Interactive Slow Bare-Hand Digging (`main.js`, `world.html`):** Added `V` key / `Dig (V)` toggle + bottom-center `#digbar` HUD progress bar and toast. Raycasts `<= 6.5 m` onto nearby terrain (`NEAR_LEVEL`), queries `mineralAt` & `MINERALS[mn].hardness` for realistic slow bare-hand dig duration (`1.2 + hardness * 4.4` s), carves persistent `ModifyTerrain` hollows (Left-click or `F`) or packs earthen mounds (Right-click or `R`), and tallies excavated materials into `window.__inventory`.
   - **Ground-Pad Flattening (`Pad: ON/OFF` in World Builder):** Optional toggle that grades a flat building pad (`ModifyTerrain` box subtract above + fill below) when placing structures on uneven hills.
   - **New Dark-Fantasy / RPG Modular Prefabs (`worldobjects.js`):** Added `stone_bridge` (10×3.2 m arched gothic stone bridge with deep river piers & walkable deck colliders), `timber_bridge` (8×2.8 m walkable plank footbridge), `ruin_arch` (4.2×4.0 m walkable gothic pointed archway), and `ritual_altar` (obsidian altar with glowing eldritch runes & turquoise `PointLight`).
   - **Live Flickering Lights (`worldobjects.js`):** Fire pits, lanterns, candles, and eldritch altars now softly flicker in `worldObjects.update(cam)` within 80 m.
   - **Custom Blueprint Grouping (`worldobjects.js`, `main.js`, `world.html`):** Added `Save Group` (`saveGroupAsBlueprint`) to capture any multi-piece cluster within 28 m as a reusable composite blueprint saved in `localStorage` (`planet-sim-blueprints`).
   - Visually verified in headless Edge (RTX GPU): real 0.5 m dug pit (`2.95 m³ soil`), packed mound (`1.07 m³`), arched stone bridge, gothic ruin arch, glowing ritual altar, fire pit glow, and blueprint grouping (`bpParts: 4`). All 73 tests pass.

## What is still open / next in Iteration 3

1. **Iteration 3 (in progress):**
   - Polar sea ice shader transition for freezing high-latitude oceans.
   - Live geothermal geyser steam plumes & hot-spring mist driven by `dry-thermal.js` + `events.js`.
   - Cave & roofed building interior ambient darkening so fire pits, lanterns, and eldritch altars shine dramatically.
   - Wave 2 Poly Haven CC0 3D dark-fantasy/horror props (chandeliers, wall sconces, hanging cages, ladders, shields, ancient tomes, barrels, stools, tree stumps).
2. **Later:**
   - Remaining Blender broadleaf/small undergrowth species (`willow`, `poplar`, `acacia`, `baobab`, `mangrove`, `cactus`, `small.glb`).
   - Full browser QA gate (`node tools/qa/browser-probe.mjs all --gpu`).
