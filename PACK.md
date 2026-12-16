# Design pack: what it asks, what we have, who does it

The user's *Engine-Neutral Planet Simulator Prompt Pack* (dark medieval fantasy / cosmic
horror) is the reference design for this project. Every specialist reads this file. Where
the pack says **Locked**, it wins. Where this project departs from it, the departure is
listed under "Declared departures".

## Our stack (the pack's `[INSERT ENGINE]`)
- **Engine and language:** a custom engine in the browser, using three.js (WebGL2) and
  JavaScript ES modules, built with esbuild. Web workers do the heavy work. Entry points
  are `world.html` and `src/engine/`.
- **Budget:** 60 FPS, at most 4 ms a frame of main-thread time for planet systems, at most
  5 GB of VRAM. The target machine has 8 cores, an 8 GB GPU and 16 GB of RAM.
- **Precision:** a floating origin. The camera sits at 0,0,0 and chunk groups are
  positioned relative to it. World positions are held in JS doubles (64-bit). No float32
  position may be more than 10 km from the render anchor.

## Locked physics, now set in `src/environment.js` (coordinator, done)
| Item | Pack | Now |
|---|---|---|
| Radius | 3,390 km | 3,390 km (was 5,097) |
| Gravity | 7.8 m/s² | 7.8 (density 8.2, a stated liberty) |
| Giant | Saturn-mass, ringed, 355,000 km, at 1 AU | yes: 58,232 km radius, 18.9° of sky |
| Solar day | 2.515 Earth days | 60.35 h (59.94 h orbit) |
| Eclipses | about 3.2 h, every cycle | 3.13 h every cycle (`ECLIPSE_HOURS`) |
| Rings | about 42° across, ±12° rocking | `RING_*` constants, 12° tilt |
| Tidal heat | about 2 W/m², strongest on equatorial and bulge corridors | `TIDAL_HEAT_W_M2` (the map layer is still to do) |
| Tide | about 3 m open ocean, with bay resonance | `TIDE_OCEAN_M` (the simulation is still to do) |
| Giant-lit nights | about 1,350 lux on the Watched side | `GIANTLIGHT_LUX` |
| Watched Hemisphere | centred on +X | +X is the sub-giant point |

## Declared departures (flagged, not hidden)
1. **Seasons.** The pack puts the moon's orbit in the giant's orbital plane, which strictly
   means no seasons. In this project the user asked for monsoon and typhoon *seasons*, so
   the moon keeps a 26.7° spin tilt (`TILT_DEG`, a fantasy liberty). As a result, near the
   Watched/Far Side divide (within about 27°), the giant can dip below the horizon for part
   of each cycle. Set `TILT_DEG = 0` for the strict pack reading.
2. **Map resolution.** The pack asks for 4096² elevation and 1024² for the other layers on
   each of the six cube faces, baked offline. This project builds each seed's world in the
   browser, in about 20 s, at 256² nodes per face (about 21 km apart). 4096² per face is
   100 million nodes and does not fit a browser build. The plan:
   - go to 1024² for elevation using a worker pool;
   - keep the other layers at 256–512²;
   - add 3D detail at run time;
   - later, an optional offline baker (Node) writes the pack's binary container.
3. **Meshing.** We use surface nets with skirts. The pack asks for Transvoxel or Dual
   Contouring with crack-free transition cells. Skirts hide cracks but are a workaround,
   and the voxel specialist is replacing them.
4. **Finest voxel.** Our finest voxel is 1 m; the pack asks for 0.5 m. A 21st octree level
   is planned by the voxel specialist.

## Gaps and owners
| Pack item | Status | Owner |
|---|---|---|
| Floating origin, 64-bit world positions | done | — |
| Cube-sphere addressing, seam-free neighbours | partial: map grid yes, chunk octree is cartesian | voxel |
| Pole-safe first-person controller (parallel transport) | to verify | QA, then voxel |
| Orbital clock and direction solver; eclipses; Watched vs Far Side queries | partial: sun only | sky (weather agent) |
| Plates, rifts, arcs, volcanoes | done | landforms |
| Tidal-heating layer, hydrothermal vents, earthquake rate and magnitude maps | quake map only | landforms |
| Vector rivers (centreline, width, depth, bed, canyon envelope) and SDF carve query | partial: segment lookup | landforms |
| Mineral strata and ore (basalt, obsidian, slate/schist, iron, copper, sulfides, tidal crystals), `MineralId` | rock layers only | landforms |
| 3D overhangs, caves, arches | in progress | landforms |
| Gothic profiles: hexagonal basalt columns, obsidian ridges, slate cliffs, ash steppes, peat bogs | missing | landforms (shape), look (material) |
| Crack-free LOD (Transvoxel/DC), 0.5 m near the player | missing | voxel |
| `ModifyTerrain(center, radius, op, fill)`; persistent region files with a planet fingerprint; removed volume per `MineralId` | missing | voxel |
| Spherical water meshes ready for tide and wave displacement | partial | voxel (mesh), sky (displacement) |
| Ringed giant with bands, storm eyes, sub-cloud lightning, rocking rings | missing | sky (weather agent) |
| Blood-eclipses (disc overlap, red twilight, cooling, wind) | missing | sky |
| Auroras (sodium-amber, crimson-violet, pulsing) on the Watched side | missing | sky |
| Per-hemisphere exposure (1,350 lux nights vs pitch black) | missing | sky and look |
| Weather grid in planet-frame 3D tangent winds, Coriolis, tracked cyclones | done (coarse global grid) | weather |
| Eclipse cooling and geothermal heat in the weather | missing | weather |
| Tides: 3 m plus bay resonance plus storm surge | missing | weather/sky |
| `sampleLocalEnvironment(pos)`, and event listeners for eclipse, cyclone, seismic, volcanic | partial | weather |
| Biome asset registry (biome to mesh/LOD paths; placeholders swappable) | partial (`ASSETS.md`) | plants and blender |
| Gnarled pine and oak mega-forests, peat-bog flora, kelp, vent communities | partial | plants, blender |
| Wind bending from local wind | missing | plants |
| Pale bioluminescence (fungi, moss, kelp) at night and in eclipses | missing | plants, blender |
| Intertidal and sea-cave flora reacting to tide | missing | plants |
| Underwater visibility, caustics, vent plumes | missing | look |
| `HabitatQuery(pos)` read-only fauna hook | missing | plants |
| Dark medieval palette (cold, wet, highland; charcoal, ochre, indigo; mist valleys) | missing | look |
| QA and performance gate (precision, seams, flat-world assumptions, budgets) | new | qa |

## Workflow rules from the pack (all agents)
- **Data first.** Write the handoff contract first: data structures, file formats and
  function signatures, at the top of your module or in your .md. Then write the code.
- **No toy demos.** No flat-world built-in sky, water or terrain assumptions. Flag engine
  limits instead of quietly working around them.
- **Out of scope for now:** fauna, NPCs, combat, survival UI and crafting. Read-only hooks
  only.
