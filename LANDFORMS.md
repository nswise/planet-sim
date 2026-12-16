# Natural features of Earth: the list for the world engine

This is the checklist for the engine review. **Every feature below must be able to appear in one seeded world.** The seed decides where each one goes, and the same seed always gives the same world.

Status:
- **Now**: the current engine already makes it.
- **Partial**: a rough form exists.
- **To do**: not yet.

"How it forms" says which process in the generator makes it. Real landforms come from a few processes: plates pushing, water and ice carving, rock dissolving, volcanoes, wind, and the sea. A generator that runs those processes gets most features for free. A generator that only stamps shapes does not.

## 1. Mountains and high ground
| Feature | How it forms | Status |
|---|---|---|
| Mountain range (fold mountains) | Plates collide; long ridges along the collision line | Done (new engine: plates, then erosion) |
| Isolated peak, inselberg | Hard rock left standing after the land around it wore away | Done (landforms/relief.js: granite domes on plains) |
| Volcano: cone, shield, caldera, crater lake | Hotspots and plate edges | Done (new engine: cones on arcs and rifts, shields and island chains on hotspots, summit craters, calderas, crater lakes) |
| Plateau, tableland | Uplifted flat rock layers | Done (new engine: layered uplands with flat benches on the hard beds) |
| Mesa, butte | Plateau broken down by erosion, flat cap of hard rock | Done (new engine: hills in layered rock wear into flat-topped mesas and buttes) |
| Escarpment | Long step between two levels, fault or erosion | Done (hard-bed cliffs; landforms/relief.js adds fault scarps along plate edges and tilted-block escarpments) |
| Ridge, arête, saddle, pass | Erosion between valleys; glaciers sharpen them | Done (landforms/relief.js: knife-edge arêtes where glaciated heads meet) |
| Cirque, horn (glacial peaks) | Glaciers carving mountain heads | Done (cirques with tarns; landforms/relief.js sharpens horns where cirques meet) |
| Hills, rolling hills, foothills | Low-level noise, old worn mountains | Now |

## 2. Valleys and cuts
| Feature | How it forms | Status |
|---|---|---|
| River valley (V-shaped) | Rivers cutting down | Done (new engine; steeper in mountains) |
| Glacial valley (U-shaped), fjord | Glaciers, then flooded by the sea | Done (U-shaped valleys and fjords. Hanging valleys partial: landforms/relief.js cuts dry notches 150 m up the trough walls; mapped tributaries don't hang yet) |
| Canyon, gorge | River cutting through rising or layered rock | Done (new engine: canyons with stepped walls in layered rock; gorges below waterfalls) |
| Ravine, gully | Small, steep stream cuts | Done (landforms/relief.js; they don't yet follow the downslope direction) |
| Rift valley, graben | Plates pulling apart | Done (new engine, on land where plates part) |
| Basin, endorheic lake basin | Low ground with no outlet to the sea | Done (new engine: basins fill into lakes) |
| Floodplain, river terraces | Rivers spreading sediment | Done (planet.js: flood plains, terraces, alluvial fans at mountain fronts) |

## 3. Cliffs and rock faces
| Feature | How it forms | Status |
|---|---|---|
| Inland cliff, rock face | Hard rock layers, faults | Done (new engine: hard beds stand as cliffs) |
| Sea cliff | Waves undercutting the coast | Done (landforms/coast.js: cliffs and wave-cut platforms; caves.js cuts notches and sea caves into them) |
| Overhang | Soft rock eroded under hard rock (needs voxels: we have them) | To do (the rock hardness is already a 3D formula, ready for it) |
| Natural arch, sea stack | Erosion through a thin rock wall | Done (arches in caves.js; stacks in landforms/coast.js) |
| Hoodoo, rock pillar | Hard caps protecting soft columns | Done (landforms/relief.js) |
| Boulder fields, scree and talus slopes | Rock falling from cliffs | Done (landforms/relief.js: scree slopes at the foot of fault scarps and cirque walls; elsewhere gravel cover and boulder fields as cover only) |

## 4. Underground (voxels make all of these diggable)
| Feature | How it forms | Status |
|---|---|---|
| Grotto, cave, cavern | Water dissolving limestone | To do |
| Cave systems with chambers and passages | Same, along cracks in the rock | To do |
| Sinkhole, doline | Cave roof collapsing | To do |
| Underground river and lake | Water running through caves | To do |
| Lava tube | Flowing lava crusting over | To do |
| Stalactites and stalagmites (small details) | Dripping mineral water | To do (detail models) |
| Ore veins and mineral layers | Rock strata | Partial (hard and soft rock beds; ores to do) |

## 5. Water on land
| Feature | How it forms | Status |
|---|---|---|
| Spring | Groundwater meeting the surface, often at the foot of a slope or a cliff | Done (new engine: every river starts at a spring pool in a valley head) |
| Stream, river, delta, meanders, oxbow lake | Rain running downhill to the sea | Done (river networks drawn at every distance with far-field ribbons; 94 deltas; oxbow lakes, meander scars, braided reaches) |
| Waterfall, cascade, rapids | River crossing a step of hard rock | Done (new engine: falls over hard beds with gorges and plunge pools; rapids on fairly steep rivers) |
| Lake (mountain, glacial, crater, oxbow) | Water filling a basin | Partial (basin, crater, caldera, cirque and oxbow lakes; ribbon lakes to do) |
| Marsh, swamp, bog, peat | Flat, wet, badly drained ground | To do |
| Hot spring, geyser | Groundwater heated by volcanoes | Partial (landforms/dry-thermal.js: hot-spring terraces, geyser cones, fumaroles on volcanic or tidally heated land; eruptions and steam to do) |
| Oasis | Spring in a desert | Done (landforms/dry-desert.js) |

## 6. Coasts and the sea
| Feature | How it forms | Status |
|---|---|---|
| Beach | Sand left by waves | Now |
| Bay, cove, cape, headland, peninsula | Sea eroding soft and hard rock unevenly | Done (landforms/coast.js: hard headlands, soft bays, beaches with berms, mudflats) |
| Lagoon, sandbar, spit, barrier island | Sand carried along the coast | Done (landforms/coast.js; spits partial, some ring drowned islets) |
| Estuary, delta | River mouths | Done (94 deltas of 4–11 channels, 552 funnel estuaries with mudflats) |
| Coral reef, atoll | Warm shallow seas | Done (landforms/coast-reef.js: fringing and barrier reefs, 145 atolls on tropical seamounts) |
| Island, archipelago | Seafloor peaks, volcanoes | Done (new engine: volcanic island arcs, hotspot island chains, seamounts) |
| Continental shelf, slope, ocean trench, mid-ocean ridge | Plates | Done (new engine; island arcs too) |

## 7. Ice and cold
| Feature | How it forms | Status |
|---|---|---|
| Glacier, ice cap, ice sheet | Snow building up | Done (landforms/ice-glacier.js: ice sheets, valley glaciers, summit caps, crevasses; rivers stay open between valley glaciers) |
| Moraine, erratic boulders | Rock carried by glaciers | Done (landforms/ice-glacier.js) |
| Sea ice, icebergs | Frozen sea | To do (needs the water shader: polar seas below about -2 °C) |
| Permafrost, frost polygons | Freezing ground | Done (landforms/ice-glacier.js) |

## 8. Dry lands
| Feature | How it forms | Status |
|---|---|---|
| Sand dunes (crescent, linear, star) | Wind | Done (landforms/dry-desert.js: barchan, transverse, linear and star dunes, sand seas) |
| Rocky desert, desert pavement | Wind blowing the sand away | Done (landforms/dry-desert.js) |
| Salt flat, dry lake | A lake evaporating | Done (landforms/dry-desert.js; crust uses CLAY until a SALT mineral id is added) |
| Wadi, dry riverbed | Rare floods | Done (landforms/dry-desert.js; the far river ribbons still draw water on them) |
| Badlands | Soft layered rock with no plants | Done (landforms/dry-desert.js) |

## What this means for the engine review

The current globe is one solid block of voxels, 160 blocks across. Most of the list cannot fit in it: a canyon or a river system needs kilometres of room. The new engine has to:

1. **Size.** Be planet-sized, at least Mars (radius 3,390 km; our moon is 5,097 km). The world is described by the seed and generated on the fly around the player in chunks. Only nearby ground is voxels; the distance is drawn as a lighter-weight surface.
2. **Processes.** Build the planet in stages, from the seed:
   1. plates
   2. heights
   3. rock layers
   4. climate
   5. rivers, lakes and glaciers carving the ground (erosion)
   6. caves
   7. coasts
   8. details

   The stages decide where every feature in this list goes.
3. **Shape.** Keep the smooth surface (no cubes) everywhere, with finer voxels near the player so cliffs, overhangs and caves look natural instead of blocky.

## Handoff contract (landforms → voxel, look, plants, weather)

Written first, as the pack asks. Every function here is **pure**: it takes a direction or a
position, reads only the seed's world map (immutable once built), and returns the same
answer in any worker, on any run. Positions are metres from the planet's centre, in
doubles; directions are unit vectors. `R` = 3,390,000 m (`planet.js`).

### Fields the voxel engine calls (thread-safe; one `PlanetShape` per worker)
| Call | Returns | File |
|---|---|---|
| `shape.heightWater(ux, uy, uz, minWave, out)` | `out[0]` ground altitude (m), `out[1]` water level (m; 0 = sea) | `planet.js` (now) |
| `prepareCaves(shape, ox, oy, oz, s, size, HG, WG, G, grid, hMin, hMax)` | `null` (most chunks) or a context for the chunk | `caves.js` (now) |
| `caveFull(C, px, py, pz, v)` | the fullness `v` (m under the ground; negative = air) with caves, overhangs, notches and arches cut in | `caves.js` (now) |
| `riverSDF(shape, x, y, z)` | signed distance (m) to the river channel's carved volume: negative inside (water or air the river cut) | `rivers.js` (to do) |
| `mineralAt(shape, x, y, z)` | a `MineralId` (small integer, table below) | `minerals.js` (to do) |
| `landProfileAt(shape, ux, uy, uz, alt)` | `{ id: ProfileId, w: 0..1 }`: which gothic profile shapes the ground here, and how strongly | `profiles.js` (to do) |

The world map is built once per seed (`buildWorldMap` in `tectonics.js`), cached in
IndexedDB under `MAP_VERSION` (`mapcache.js`), and shared read-only by all workers.

### `MineralId` (`minerals.js`)
`0 AIR, 1 SOIL, 2 SAND, 3 GRAVEL, 4 CLAY, 5 LIMESTONE, 6 SANDSTONE, 7 SHALE, 8 GRANITE,
9 BASALT, 10 OBSIDIAN, 11 SLATE, 12 SCHIST, 13 IRON_ORE, 14 COPPER_ORE, 15 SULFIDES,
16 TIDAL_CRYSTAL, 17 ICE, 18 PEAT, 19 ASH, 20 TUFF`.

A table, `MINERALS[id] = { name, hardness (0..1, for digging), density (kg/m³) }`, sits
beside it. Ores follow the geology: iron in old banded beds, copper and sulfides around
volcanic roots and vents, tidal crystals in the heat corridors, obsidian on young
silica-rich lava, basalt on shields and in the vent fields, slate and schist where plates
collided.

### Map layers added (`tectonics.js`; per map node, cube-sphere grid; `MAP_VERSION` 8)
| Layer | Type | Meaning |
|---|---|---|
| `tidal` | Float32 | time-averaged tidal heat flux, W/m². Equatorial corridor (e-folding 16° of latitude) plus bulges round the sub-giant (+X) and anti-giant (−X) points (e-folding 32°), blended with 25% of an eccentricity tide ((1 + 3x²)/2), up to ×2 on weak plate boundaries (rifts, ridges, transforms); area mean exactly 2.0 (`TIDAL_HEAT_W_M2`). About 7 at the bulges, 3.6 on the far equator, 0.6 at the poles, ~10 where a rift crosses a bulge |
| `tidalHeat` | — | the same array as `tidal`, under the name `weather.js` reads for ground warmth |
| `tidalActivity` | number | A = clamp(√(mean / 0.3), 0.25, 4) ≈ 2.58 |
| `vent` | Float32 | 0..1 hydrothermal vent likelihood; only sea floor deeper than 200 m; ridges and volcanic ground, stronger with tidal heat and A |
| `quakeRate` | Float32 | expected quakes of M ≥ 5 per year per 10⁴ km²: plate edges (0.6 × `quake`²) plus a tidal term (0.012 · A · heat / mean). About 1,100 a year over the moon |
| `quakeMax` | Float32 | maximum credible magnitude (Mw): subduction up to 9, continental collision 8.5, transforms 7.5, rifts 7, ridges 6.5 (falling to 5.5 away from the edge), or the tidal term 6.2 + 0.5 log₂ A (≤ 6.88), whichever is larger |
The existing `quake` (plate edges, 0..1) and `volc` (0..1) stay. Volcanism now follows the
tides: `volc` rises where the heat is above the mean (a tidal term up to 0.6 on the hot
bulges, most on weak boundaries) and volcanoes are placed min(A, 2.5) times as often (about
twice as many as before). The pure maths is in `tidal.js` (`tidalHeatAt`, `tidalField`,
`tidalActivity`, `tidalMaxMagnitude`, `sampleGR`, `rateAbove`, `poissonCount`).
`events.js` draws quakes as a Poisson process from `quakeRate`, sizes by Gutenberg-Richter
(b = 1) truncated at `quakeMax`: M ≥ 4.5 over the whole moon, and M ≥ 3 within 150 km of
the player once `events.setObserver(x, y, z)` (or `update(t, model, [x, y, z])`) is called.
Not done yet: discrete `vents` records, `geotherm`, `ash`.

### Gothic profiles (`ProfileId`)
`0 NONE, 1 BASALT_COLUMNS, 2 OBSIDIAN_RIDGE, 3 SLATE_CLIFF, 4 ASH_STEPPE, 5 PEAT_BOG,
6 GEOTHERMAL_VALLEY`. The shapes are in the height and fullness fields. The look specialist
gets them per vertex through one block in `chunkgen.js` marked `LANDFORMS`: an attribute
**`aLand`** = `(ProfileId, weight, MineralId, 0)`.

### Vector rivers (`rivers.js`)
`new RiverNetwork(map)` is a read-only query over the map's rivers (`flow`, `rec`, `wlev`, `rfloor`):
- `nearest(dir)` → `{ distanceM, widthM, depthM, bedAltM, canyonDepthM, canyonHalfWidthM, levelM, flow }`
  or `null`. Width = 3.0 Q^0.5, depth = 0.35 Q^0.4 (Q in m³/s); the canyon depth is how far the
  lower side, 8 km across, stands above the banks (≤ 1,500 m).
- `carveAltitude(dir)`: the carved profile's altitude (m), `+Infinity` more than 2 km past the rim.
- `riverProfile(attrs, d)`: hc = width/2, bank = bed + depth, rim = bank + canyonDepth,
  hf = hc + 0.3 (hw − hc): parabolic channel to hc, flat floor to hf, cosine S-curve wall to the
  rim at hw, then slope 2. Continuous and never decreasing in d.

`planet.js` does not call it yet; the plan is `h = min(h, carveAltitude(dir))` on land, with the
meandered direction it already uses. `level` never rises downstream (`ENGINE.md`). The
`riverGraph` / spline export is still to do.

### Map resolution
- Elevation goes to **1024² per face**, built by a worker pool: `map.hiN = 1024`,
  `map.hiHeight` (Float32, 6 × 1024²).
- The other layers stay at 256².
- First build budget: about 30 s. It is cached as now.
