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
| Isolated peak, inselberg | Hard rock left standing after the land around it wore away | To do |
| Volcano: cone, shield, caldera, crater lake | Hotspots and plate edges | Done (new engine: cones on arcs and rifts, shields and island chains on hotspots, summit craters, calderas, crater lakes) |
| Plateau, tableland | Uplifted flat rock layers | Done (new engine: layered uplands with flat benches on the hard beds) |
| Mesa, butte | Plateau broken down by erosion, flat cap of hard rock | Done (new engine: hills in layered rock wear into flat-topped mesas and buttes) |
| Escarpment | Long step between two levels, fault or erosion | Partial (cliffs of hard beds, tens of metres; big fault scarps to do) |
| Ridge, arête, saddle, pass | Erosion between valleys; glaciers sharpen them | Partial |
| Cirque, horn (glacial peaks) | Glaciers carving mountain heads | Partial (new engine: a cirque with a steep back wall at every glaciated river head, most with a tarn; horns where cirques meet to do) |
| Hills, rolling hills, foothills | Low-level noise, old worn mountains | Now |

## 2. Valleys and cuts
| Feature | How it forms | Status |
|---|---|---|
| River valley (V-shaped) | Rivers cutting down | Done (new engine; steeper in mountains) |
| Glacial valley (U-shaped), fjord | Glaciers, then flooded by the sea | Done (new engine: ice-age glaciers where the ground rose over the snowline; U-shaped, straighter valleys; fjords hundreds of metres deep where they reach the sea. Hanging side valleys to do) |
| Canyon, gorge | River cutting through rising or layered rock | Done (new engine: canyons with stepped walls in layered rock; gorges below waterfalls) |
| Ravine, gully | Small, steep stream cuts | To do |
| Rift valley, graben | Plates pulling apart | Done (new engine, on land where plates part) |
| Basin, endorheic lake basin | Low ground with no outlet to the sea | Done (new engine: basins fill into lakes) |
| Floodplain, river terraces | Rivers spreading sediment | Partial (flood plains done; terraces to do) |

## 3. Cliffs and rock faces
| Feature | How it forms | Status |
|---|---|---|
| Inland cliff, rock face | Hard rock layers, faults | Done (new engine: hard beds stand as cliffs) |
| Sea cliff | Waves undercutting the coast | To do |
| Overhang | Soft rock eroded under hard rock (needs voxels: we have them) | To do (the rock hardness is already a 3D formula, ready for it) |
| Natural arch, sea stack | Erosion through a thin rock wall | To do |
| Hoodoo, rock pillar | Hard caps protecting soft columns | To do |
| Boulder fields, scree and talus slopes | Rock falling from cliffs | Partial (loose gravel) |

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
| Stream, river, delta, meanders, oxbow lake | Rain running downhill to the sea | Partial (new engine: river networks, meanders and deltas; oxbows to do) |
| Waterfall, cascade, rapids | River crossing a step of hard rock | Done (new engine: falls over hard beds with gorges and plunge pools; rapids on fairly steep rivers) |
| Lake (mountain, glacial, crater, oxbow) | Water filling a basin | Partial (new engine: basin lakes, crater and caldera lakes, tarns in cirques; ribbon lakes and oxbow lakes to do) |
| Marsh, swamp, bog, peat | Flat, wet, badly drained ground | To do |
| Hot spring, geyser | Groundwater heated by volcanoes | To do |
| Oasis | Spring in a desert | To do |

## 6. Coasts and the sea
| Feature | How it forms | Status |
|---|---|---|
| Beach | Sand left by waves | Now |
| Bay, cove, cape, headland, peninsula | Sea eroding soft and hard rock unevenly | Partial |
| Lagoon, sandbar, spit, barrier island | Sand carried along the coast | To do |
| Estuary, delta | River mouths | Partial (new engine: deltas with fans of channels; river mouths below sea level flood as estuaries) |
| Coral reef, atoll | Warm shallow seas | To do |
| Island, archipelago | Seafloor peaks, volcanoes | Done (new engine: volcanic island arcs, hotspot island chains, seamounts) |
| Continental shelf, slope, ocean trench, mid-ocean ridge | Plates | Done (new engine; island arcs too) |

## 7. Ice and cold
| Feature | How it forms | Status |
|---|---|---|
| Glacier, ice cap, ice sheet | Snow building up | Partial (snow cover only) |
| Moraine, erratic boulders | Rock carried by glaciers | To do |
| Sea ice, icebergs | Frozen sea | To do |
| Permafrost, frost polygons | Freezing ground | To do |

## 8. Dry lands
| Feature | How it forms | Status |
|---|---|---|
| Sand dunes (crescent, linear, star) | Wind | To do |
| Rocky desert, desert pavement | Wind blowing the sand away | Partial |
| Salt flat, dry lake | A lake evaporating | To do |
| Wadi, dry riverbed | Rare floods | To do |
| Badlands | Soft layered rock with no plants | To do |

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

### Map layers added (`tectonics.js`; per map node, cube-sphere grid)
| Layer | Type | Meaning |
|---|---|---|
| `tidal` | Float32 | tidal heat flow, W/m² (mean about 2; strongest on the equator and the +X / −X bulge corridors) |
| `quakeRate` | Float32 | quakes of magnitude ≥ 4 per year per 10,000 km² (plate edges plus tidal flexing) |
| `quakeMax` | Float32 | the largest magnitude expected in 1,000 years |
| `vents` | Float64 records | deep-sea hydrothermal vents: `x, y, z, heat (MW), depth (m), chimneys` |
| `geotherm` | Float32 | 0..1, hot ground: steaming valleys (weather reads it for mist) |
| `ash` | Float32 | 0..1, ash fall downwind of volcanoes |
The existing `quake` (plate edges, 0..1) stays; `quakeRate`/`quakeMax` add the tidal part to it.

### Gothic profiles (`ProfileId`)
`0 NONE, 1 BASALT_COLUMNS, 2 OBSIDIAN_RIDGE, 3 SLATE_CLIFF, 4 ASH_STEPPE, 5 PEAT_BOG,
6 GEOTHERMAL_VALLEY`. The shapes are in the height and fullness fields. The look specialist
gets them per vertex through one block in `chunkgen.js` marked `LANDFORMS`: an attribute
**`aLand`** = `(ProfileId, weight, MineralId, 0)`.

### Vector rivers (`rivers.js`)
`riverGraph(map)` returns:
- `nodes`, a Float64Array of records: `x, y, z` (unit direction), `bed` (m), `level` (m),
  `width` (m), `depth` (m), `canyonHalfWidth` (m), `canyonDepth` (m), `flow`;
- `edges`, an Int32Array of `(from, to)` pairs, pointing downstream;
- `splines(edgeIndex)`: the centreline as a Catmull-Rom curve through the meander points,
  the same curve that `heightWater` carves.

`level` never rises downstream, along any edge (proved by the water scan, `ENGINE.md`).

### Map resolution
- Elevation goes to **1024² per face**, built by a worker pool: `map.hiN = 1024`,
  `map.hiHeight` (Float32, 6 × 1024²).
- The other layers stay at 256².
- First build budget: about 30 s. It is cached as now.
