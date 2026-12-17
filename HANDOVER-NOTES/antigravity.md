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

11. **Iteration 3 (Polar Sea Ice, Live Geothermal Geyser Plumes, Cave/Interior Darkening & Wave 2 Poly Haven 3D Props):**
   - **Polar Sea Ice (`materials.js`, `water.js`, `weatherhook.js`):** Added seamless 3-octave warped 3D noise sea ice floes & meandering open-water leads in the water fragment shader (`|lat| >= 65°` ocean / `>= 71°` high-polar lakes; rivers stay flowing), reduced specular glare on frozen pack ice, and damped ocean wave displacement under solid polar sea ice. Visually verified crisp organic Arctic pack ice & open leads at `70° N` with zero seams or moiré.
   - **Live Geothermal Geyser Steam Plumes & Hot-Spring Mist (`geysermath.js`, `geysers.js`, `weatherhook.js`, `tests/geysers.test.mjs`):** Added deterministic vent discovery matching `dry-thermal.js` (`HOT_C = 2400 m`) and a lightweight 320-particle floating-origin steam plume system rendering periodic boiling geyser eruptions (`48–90 s` cycles), wide travertine hot-spring mist, pale sulphur fumarole wisps, and warm-ground ambient haze drifting downwind along local `U`. Added 2 pure unit tests (75/75 `npm test` pass).
   - **Cave & Roofed Interior Ambient Darkening (`collision.js`, `main.js`):** Added overhead shelter detection (`sheltered` under building roofs up to 14 m high and `ceilR` under cave overhangs) with smooth ambient/sunlight attenuation (`caveShade`, `indoorShade`) and exterior-blended eye adaptation so caves and dark-fantasy interiors feel authentically shadowy while fire pits, lanterns, candles, and eldritch altars dramatically light the room.
   - **Wave 2 Poly Haven CC0 3D RPG Props (`tools/blender/fetch_polyhaven_props.mjs`, `build_props.py`, `assets/props/`, `CREDITS.md`):** Expanded the lazy-loaded `props-v1` library from 18 to **32 real CC0 Poly Haven 3D models** (`Chandelier_01`, `industrial_wall_sconce`, `wooden_lantern_01`, `caged_hanging_light`, `wooden_ladder`, `painted_wooden_bench`, `wooden_bucket_01`, `wooden_axe`, `kite_shield`, `book_encyclopedia_set_01`, `tree_stump_01`, `wicker_basket_01`, `ceramic_vase_01`, `wooden_stool_01`), all grounded, decimated in Blender 5.3, auto-hitboxed, credited in `CREDITS.md`, and packed into `build/props/` (16.8 MB total, 0 KB startup cost). Visually verified at twilight alongside flickering lanterns, fire pit, and eldritch altar.
   - All 75 `npm test` tests pass and `node tools/qa/run.mjs terrain --quick` passes **7 pass, 2 warn, 0 fail** (0 uphill river stretches/junctions).

12. **Iteration 4 (Dynamic Snow Pile-Up, Rain Puddles & Ripples, Dynamic Footprints, and Tumbling Felled/Undermined Trees):**
   - **Dynamic Snow Accumulation & Melt (`materials.js`, `ground.js`, `weatherhook.js`):** Added live `atmosphere.weather` uniform (`wetness`, `puddleLevel`, `snowAccum`, `rainRate`). Snow smoothly piles up while falling (blanketing hollows, forest floors, and slopes) and melts back when temperatures warm above freezing; HUD reports fresh snow depth in cm (`#snow=1` previews snowfall immediately).
   - **Gathering Rain Puddles & Live Ripples (`ground.js`, `weatherhook.js`):** Rainfall darkens and wets terrain, then gathers glossy sky-reflecting rainwater pools in flat depressions & micro-hollows with animated concentric expanding raindrop ripples whenever rain is falling (`#rain=1` previews rain + puddles immediately).
   - **Dynamic Boot Footprints (`footprints.js`, `realismmath.js`, `main.js`):** Alternating Left/Right boot-sole tread decals stamped cleanly along local ground normals on snow, wet mud, sand, and soft soil (plus 7 trailing wet bootprints after wading through shallow water/puddles), skipping dry solid rock and dry wooden/stone structures, fading over time and faster under heavy snow/rain.
   - **Tumbling / Falling Trees (`fallingtrees.js`, `realismmath.js`, `plants.js`, `collision.js`, `main.js`):** Standing trees now detach cleanly from the instanced forest (`felledZones`) and tumble under full-sphere planet gravity (`7.8 m/s²`) with ground-slope impact bounce & camera thump — triggered BOTH when **digging under a tree's roots** (`ModifyTerrain('subtract')`) AND when **felling directly** in Dig/Harvest mode (`V`, leaving a cut stump and awarding Timber). Felled trees persist per planet fingerprint.
   - Added `tests/realism.test.mjs` (77/77 `npm test` pass) and visually verified snow accumulation, snow & mud footprints, rain puddles with ripples, and live undermined tree tumbling in headless Edge (RTX GPU).

13. **Iteration 5 (Full-Sphere Compass Minimap, Handheld Lantern, RPG Tool Tiers & Inventory, and Interactive Hinged Doors):**
   - **Full-Sphere Compass Minimap (`minimap.js`, `world.html`, `main.js`):** Added a bottom-right circular compass minimap (`M` toggle, `-`/`+` zoom across `180 m`, `650 m`, `2.4 km`) rendered in local planet tangent space (`E, N, U`, pole-safe!) showing terrain relief hillshade, oceans, rivers, lakes, snowlines, placed buildings/bridges, geothermal vents, felled trees, and player compass heading + view cone.
   - **Handheld Player Lantern (`L` key / `Lantern (L)` button in `main.js`, `world.html`):** Toggleable warm flickering player-carried `PointLight` with subtle walking bob for exploring dark caves, roofed gothic halls, and pitch-black Far Side nights.
   - **RPG Tool Tiers & Inventory Drawer (`I` key / `1–4` hotkeys in `main.js`, `world.html`):** Added 4 selectable tools — **Bare Hands (`1`)**, **Iron Shovel (`2`, 3.4× soft ground)**, **Stone Pickaxe (`3`, 3.2× hard rock/minerals)**, and **Woodcutter Axe (`4`, 3.6× tree felling)** — plus a live **Tools & Pack** drawer showing gathered Timber, Soil, Granite, Salt, etc.
   - **Interactive Hinged Doors (`E` key in `worldobjects.js`, `collision.js`, `main.js`, `world.html`):** Added dark-timber iron-strapped hinged door leaves to `doorway_wall` (used in `cottage_small`, `watchtower`, and modular doorways) plus swingable `large_castle_door` & `large_iron_gate` with smooth opening/closing animation (`-96°`), dynamic open/closed collision toggle, and bottom-center `"Press E to open / close ..."` prompt.
   - Visually verified all 4 systems together in headless Edge (RTX GPU) (`verify_iter5_minimap_lantern_doors.png`). All 77 unit tests pass (`0 fail`).

14. **Tree Felling, 0.5 m LOD Tree Lookup & Undermined-Tree Fixes:**
   - **Critical 0.5 m LOD Plant Parent Lookup (`lod.js`, `plants.js`, `fallingtrees.js`, `collision.js`, `main.js`):** Because 0.5 m chunks (`n.l === 0`) host their trees on their 1 m parent chunks (`plantShow`, NOT `terrain.shown`), exposed `terrain.plantShown` (and assigned `plants.shown = show`) and switched `fallingTrees.findAimedTree`, `fallingTrees.findTreesNear`, and `collision.js` tree-trunk hitboxes to scan `terrain.plantShown`. Also extended `findAimedTree` reach to `6.5 m` (`hOnTrunk` `-2.5..12 m`) matching digging range. Verified live at full 0.5 m detail (`1231 chunks shown · 0 waiting · 115 finest chunks`): axe targeting locks onto nearby tree trunks (`hitFound: true`), single 0.72 m root digs immediately topple trees sideways (`angleDeg: 80`), and tree-trunk hitboxes remain solid at 0.5 m detail.
   - **Exact 1:1 Cut Stump Sizing & Bark/Growth-Ring Look (`fallingtrees.js`):** Measured the true trunk cut-line radius directly from each tree's bark geometry (`y = 0.18..1.05`) instead of using the wide aim-assist radius, and replaced the oversized flat brown disc with a bark-textured cylinder (cloning the tree's real bark material) topped with a procedural concentric growth-ring cut-wood cap. Also fixed height double-scaling so tall redwoods tumble at realistic speed and offset the falling trunk cleanly past the stump top.
   - **Fixed Undermined Trees Staying Upright / Dropping Straight Down Holes (`fallingtrees.js`, `plants.js`, `collision.js`, `main.js`):** Snapshotted nearby standing trees *before* `ModifyTerrain('subtract')` runs, expanded root-ring drop & horizontal cut checks (`<= rad + 0.95 m` or root-ring drop `>= 0.20 m`), and changed `felledZones` suppression in `plants.js` and `collision.js` from a 0.9 m 3D sphere to a horizontal column match (`r = 1.25 m`, `|radial| < 18 m`) so remeshed dug craters never respawn an upright tree at the bottom of a pit.

15. **GPU Verification of Claude Duet's Wave (`9b9e6fc`) + Ground Sky Clouds Fix:**
   - **Verified Claude duet's `claude/craft-physics-stream` live on RTX GPU (zero WebGL/shader errors!):**
     - Merged `origin/claude/craft-physics-stream` cleanly (`165/165` unit tests pass).
     - Tested **Ithrax the Giant** (`giant.js`, `giantlook.js`, `starfield.js`, `ringfall.js`) in full night (`verify_gpu_giant_night.png`) and total blood-eclipse Wink (`verify_gpu_giant_wink.png`): Eye of Ithrax with dark pupil & ochre iris, churning dark bands, bone rings & shadows, blazing crimson-gold Wink eclipse halo, crisp 5,000-star field, aurora, Gloam meter & motes all compiled and rendered cleanly at `0.1 ms` main-thread cost with zero warnings.
   - **Fixed Invisible Ground Sky Clouds (`src/engine/clouds.js`):**
     - Root cause: macro planetary noise scale (`f0 = 8..12`) created `~300 km` wide cells, so from ground altitude (`< 20 km`), the visible sky dome spanned only `0.03` noise units — leaving the sky completely empty blue in partly-cloudy weather (`sMid=0.22`) or flat uniform haze, further washed out by full sea-level `apHaze`.
     - Added a seamless sky-scale ground detail noise layer (`fLocal = 240 / 140 / 95`) blended smoothly below `90 km` altitude (`groundF`), perceptual coverage thresholds, horizon melt (`horizFade`), sunlit silver linings, giant-lit night tint, and blood-eclipse red tint while keeping the orbital cloud view (`alt > 90 km`) 100% preserved. Visually verified both ground sky clouds (`verify_gpu_sky_clouds.png`) and orbit (`verify_gpu_orbit_clouds.png`).

16. **Iteration 6 (Procedural Web Audio Soundscape):**
   - **Real-time Web Audio Synthesis (`audiomath.js`, `audio.js`, `tests/audio.test.mjs`, `footprints.js`, `fallingtrees.js`, `world.html`, `main.js`):** Zero external audio files required; unlocks cleanly on first click/key with `Sound (U)` mute toggle.
   - **Continuous Ambient Layers:** Wind howl scaled by `here.speed` & gusts, rain patter (silenced on snowfall), ocean/river surf rush, warm crackling hearth/wildfire spark pops, and faint low Gloam harmonic hum when magic winds pool — all routed through a smooth low-pass shelter filter (`16 kHz` outdoors -> `1.1 kHz` inside cottages -> `460 Hz` in caves -> `260 Hz` underwater).
   - **Event SFX:** Surface-matched footsteps (`snow` crunch, `mud` squelch, `sand`, `soil`, `wet`, `wood`, `rock` on every stride), automatic rolling thunder on lightning flashes, heavy tree-fall impact crash, wooden hinged door creaks + iron latch, and tool-matched dig/chop/Earth-Rite hits. All 167 unit tests pass.

17. **Iteration 7 (Expandable Full-Planet World Map & Waypoints, Fallen-Log Collision, and Snow/Rain on Modular Structures):**
   - **Expandable Full-Planet World Map (`src/engine/worldmap.js`, `minimap.js`, `world.html`, `main.js`):** Press `Tab` or click the circular minimap to open an equirectangular 720×360 global planet map baked once per seed with oceans, polar sea ice, hillshaded continents, biome tinting, major rivers, dashed Watched/Far Side boundaries, Eye of Ithrax zenith ring, placed structures, live player heading beacon, and saved custom **Waypoint Pins** (`localStorage` per planet fingerprint). Click anywhere on the map or `"Pin Here"` to add waypoints (shown on both the world map and clamped to the circular minimap compass rim), and **Shift+Click** or click `Go` in the sidebar to **Fast Travel** anywhere on the moon. Verified East-right orientation matches `E = N × U` and the 3D world 1:1.
   - **Fallen-Tree Trunk Collision (`src/engine/collision.js`, `main.js`):** Passed `fallingTrees` into `resolveAssetCollisions` and added tapered segment-cylinder collision for settled fallen trunks so players collide solidly with fallen logs and can smoothly step up onto and walk across them.
   - **Snow Accumulation & Rain Wetness on Modular Structures (`src/engine/worldobjects.js`):** Added `addStructureWeather(mat)` shader hook using `atmosphere.weather` (`uWeather.z` fresh snow, `uWeather.x` rain wetness) and `atmosphere.a` (local planet up `U`) right after `#include <map_fragment>` across stone, dark stone, obsidian, timber, planks, plaster, and slate — so cottage roofs, porch stairs, stone bridges, and ruin arches blanket naturally in snow and darken with wet sheen during rain.
   - Verified live on RTX GPU (`verify_iter7_roof_snow.png`, `verify_iter7_worldmap.png`): zero WebGL/console errors, snow blankets roofs/bridges cleanly, fast travel jumped 1,821.5 km cleanly, and **167/167 `npm test`** tests pass.

18. **Iteration 8 (The Living Moon — Blender 5.3 Rigged & Animated Wildlife, Fantasy Humans & Cosmic-Horror Creatures):**
   - **6 Seamless Voxel-Sculpted Skeletal-Rigged GLBs (`tools/blender/build_creatures.py`, `assets/creatures/*.glb`, `tools/pack-creatures.mjs`, `package.json`):**
     - Built in Blender 5.3 via anatomical blockout -> Voxel Remesh fusion -> Smooth -> Decimate -> deterministic 4-influence capsule Armature skinning + cyclic NLA animations (`build/creatures/*.js`, 663 KB total, 0 KB startup cost — lazy-loaded over `file://`):
       1. **`raven.glb`** (1.12 m wingspan, `Fly` + `Glide` clips).
       2. **`stag.glb`** (branching antlers, `Idle` + `Walk` + `Run` clips).
       3. **`wolf.glb`** (thick furred ruff, amber eyes, bushy tail, `Idle` + `Walk` + `Run` clips).
       4. **`trout.glb`** (silvery river/coastal fish, 3-bone sinusoidal `Swim` clip).
       5. **`pilgrim.glb`** (1.78 m hooded dark-fantasy human NPC with wool cloak, leather pack & wooden staff, `Idle` + `Walk` clips).
       6. **`choir_stalker.glb`** (2.75 m tall gaunt cosmic-horror entity with bleached-bone skull, tuning-fork horns & tattered shroud, `Idle` + `Walk` clips).
   - **Full-Sphere Living World Engine (`src/engine/creaturemath.js`, `src/engine/creatures.js`, `tests/creatures.test.mjs`):**
     - Pole-safe parallel-transported tangent heading (`transportHeading`, floating origin) with smooth terrain/slope/water grounding and `SkeletonUtils.clone` + `THREE.AnimationMixer` crossfade.
     - Biome, time-of-day, settlement & Gloam-aware spawning: ravens overhead, stags in temperate woods (bolting if crowded), timber wolves in boreal/highland zones (shy of campfires, circling cautiously), trout in rivers & shallow coasts, hooded pilgrims drawn to villages/cottages (stopping & turning to greet when approached), and **Choir Stalkers** emerging at night, in high Gloam, on the Far Side, during blood eclipses, or when the Choir hears magic — freezing uncannily when watched and creeping closer when unwatched!
   - **World Builder `Living` Tab, Audio Calls & Minimap (`main.js`, `audio.js`, `minimap.js`):**
     - Added a `Living` category to World Builder (`B`) to place persistent living Pilgrims, Stags, Wolves, Ravens, Trout, or Choir Stalkers directly into towns/scenes.
     - Added procedural creature audio calls (`playCreatureCall`: double raven caw, distant wolf howl, eerie harmonic Choir whisper) and subtle live creature radar dots on the circular minimap.
   - Verified live on RTX GPU (`verify_iter8_day_wildlife.png`, `verify_iter8_night_horror.png`): zero WebGL/console errors, all **169/169 `npm test`** tests pass.

## Handover Brief for Claude Duet (2026-12-17, post-Iteration 8)

### Baseline & Invariants to Preserve
- **Branch:** `origin/main` (clean working tree, `npm test` = **169/169 pass**, `node tools/qa/run.mjs terrain --quick` = **7 pass, 2 warn, 0 fail** with **0 uphill river stretches/junctions**).
- **Build command:** `npm run build:world` (bundles `world-worker.txt`, `world.js`, flora, 18 Blender/Poly Haven rocks, 32 lazy-loaded Poly Haven 3D RPG props in `build/props/`, and **6 lazy-loaded skeletal-rigged creatures** in `build/creatures/`). Remember `build/` is gitignored.
- **Key architectural gotchas:**
  1. **`terrain.plantShown` vs `terrain.shown` (`lod.js`, `plants.js`):** When `0.5 m` chunks (`n.l === 0`) are active around the player, their `node.plants` is `null` — trees live on their `1 m` parent chunks in `terrain.plantShown` (and `terrain.plants.shown`). Any code querying nearby trees MUST scan `terrain.plantShown`, NOT `terrain.shown`.
  2. **`NEAR_LEVEL` (`lod.js`):** Always import `NEAR_LEVEL` (3 at `0.5 m`, 2 at `1 m`) instead of hardcoding `n.l <= 2`.
  3. **`MAP_VERSION = 10` (`mapcache.js`):** Bump again if changing map layers.
  4. **Right-handed `tangentFrame` (`worldobjects.js`) & Map Orientation (`worldmap.js`):** `outZ = outRight × outU` (`det = +1`) and `E = N × U` points toward decreasing `lon`, so `worldmap.js` maps `lon` from `+180` (left) to `-180` (right) to match the 3D view and compass minimap 1:1.
  5. **`atmosphere.weather` (`materials.js`, `ground.js`, `worldobjects.js`, `weatherhook.js`):** Shared `Float32Array(4)` = `[wetness, puddleLevel, snowAccum, rainRate]`. `#rain=1`, `#snow=1`, and `window.__setSurfaceWeather(...)` allow instant testing.
  6. **Column-based `felledZones` (`fallingtrees.js`, `plants.js`, `collision.js`):** Felled/undermined trees are suppressed across a vertical column (`r = 1.25 m`, `|radial| < 18 m`) so deep dug pits never respawn upright trees at the bottom.
  7. **Thin hooks in `main.js`:** Keep new systems in dedicated `src/engine/*.js` modules with minimal wiring in `main.js` to keep merges conflict-free.

### Prioritized Next Tasks for Claude Duet

1. **Survival vs Creative Building Mode & Fallen-Log Harvesting (`src/engine/worldobjects.js`, `digging2.js`, `pack.js`, `main.js`)**
   - Keep **Creative Mode** (free unlimited building) as the default toggle in World Builder, and add a **Survival Mode** toggle where modular pieces/prefabs cost gathered `wood`, `rock`/`granite`, `soil`, etc. from `dig.pack` (with clear cost tags on palette buttons).
   - Add **fallen-tree bucking/harvesting**: aiming at a settled fallen log in Dig/Fell mode (`V`) with the Axe bucks it into extra timber logs in `dig.pack` and clears the log.

2. **Dynamic Ambient Wildlife & Cosmic-Horror Atmosphere (`src/engine/wildlife.js`, `src/engine/audio.js`)**
   - Subtle distant wheeling birds / shorebirds by day, fireflies or pale spore-motes in deep woods at night, and subtle acoustic whispers / low choral harmonics when the Choir hears high-Gloam rites (`gloamFx.last.heard`).

3. **Full Browser QA & Performance Pass (`tools/qa/browser-probe.mjs`)**
   - Run `node tools/qa/browser-probe.mjs all --gpu` to verify pole-crossing parallel transport, float32 precision far from origin, VRAM budget (`<= 5 GB`), and 60 FPS main-thread frame time (`<= 4 ms`).
   - Optionally tighten the 2 remaining `terrain --quick` warnings (cube-face edge slope crease & coarse river section sampling) without breaking `0 fail` or `0 uphill rivers`.

4. **Remaining Blender Flora & Undergrowth (`tools/blender/`, `assets/flora/`)**
   - Upgrade remaining broadleaf species (`willow`, `poplar`, `acacia`, `baobab`, `mangrove`, `cactus`) and `small.glb` undergrowth to `blender-v1` (Blender 5.3 is installed at `E:\Blender\blender.exe` on local Windows — leave Blender exports for Antigravity if running in cloud/Linux).
