# Engine review: a full-size world

## Why a new engine

The first engine keeps the whole planet in memory as one block of voxels, 160 cells across. That limits it to a toy globe a few hundred metres round.

The moon in our physics (environment.js) is 5,097 km in radius, bigger than Mars, so we need a different way of storing the world.

## The idea

**The seed is the world.** The ground is not stored. It is a formula: give it a seed and any point on the planet, and it says whether that point is rock, soil, air or water. The formula is computed only where the player can see.

**Detail by distance.** Near the player the ground is built from 1-metre voxels, smoothed (no cubes). The voxels double in size with every step of distance: 2 m, 4 m, 8 m … up to hundreds of kilometres for the far side of the planet. This is an *octree*: each piece of the world, called a chunk, splits into 8 smaller ones as you approach. Every chunk is always 32 × 32 × 32 voxels, so the work per chunk stays the same at any size.

**Helpers.** The chunks are computed in background threads (web workers), so the game doesn't stutter while you walk or fly.

**Floating origin.** Numbers on a computer graphics card lose precision far from the centre of the scene. So the camera always stays at the centre, and the world is moved around it. That is how you can stand on a 5,000 km planet and still see each pebble steady.

**Changes are saved per chunk.** Digging, building and landslides are stored as small differences on top of the formula. Only the places someone touched take memory.

## Stages of the formula (milestones)

1. **Streaming planet (milestone 1).** Done when you can fly from orbit to the ground and walk anywhere on the moon.
   - Octree chunks, workers, smooth surface, floating origin.
   - Sea, sky colour, photo textures.
   - Continents, mountain ranges, hills and fine detail down to 1 m, from noise.
2. **Real landforms.**
   - **Started (src/engine/tectonics.js).** The seed's world map: about 400,000 points about 29 km apart, worked out by one worker when the page opens (about 15 s).
     - **Done:** 11 to 17 tectonic plates, each drifting its own way.
       - Where plates collide: mountain ranges (continent against continent), or a trench with a range behind it (ocean against continent), or a trench with an island arc behind it (ocean against ocean).
       - Where plates part: mid-ocean ridges at sea, rift valleys with raised shoulders on land.
     - **Done:** erosion. Over 70 rounds, the plates lift the land and rivers wear it down until the two balance (stream-power erosion, Braun & Willett 2013), plus slow creep on slopes.
     - **Done:** rivers and lakes.
       - Rain from the climate gathers downhill into river networks, with a flow in m³/s for every point.
       - Basins with no outlet fill into lakes.
       - In 3D, rivers wind (meanders) and carve flat flood plains with channels in them. Their width and depth come from their flow (Leopold's hydraulic geometry). Valleys get wider where the relief around them is steeper.
       - River and lake water have their own surface above sea level, and you can swim in them.
     - The map's height is the valley floor; hills and peaks from the noise only rise above it, so rivers always run in the lowest ground.
     - Still to do: waterfalls where a river drops over a step, deltas, springs, volcanoes on hotspots and arcs, and saving the map so the 15 s happens only once per seed.   - Rock layers (hard and soft) shape cliffs, mesas, canyons and overhangs.
   - Erosion on a global map gives river networks, valleys, lakes, deltas, waterfalls and springs.
   - Glaciers carve U-valleys and fjords near the poles and on high peaks.
   - 3D terms in the formula make caves, grottoes, arches, sinkholes and lava tubes.
   - The checklist is LANDFORMS.md.
3. **Digging and physics on the new ground.**
   - Per-chunk edits.
   - The realistic digging rates (digging.js).
   - Falling sand and gravel.
   - Water flowing locally.
4. **Climate, biomes, plants and weather.**
   - Sea and freshwater life: MARINE.md and FRESHWATER.md (river zones, bank forests, water plants by depth, lakes, wetlands, water colours).
   - Move the climate model, the 23 tree species and the grass onto the full-size planet.
   - Trees go back to real height.
   - Weather gets pressure and three layers of air. The checklist is WEATHER.md.
5. **Sky.** The gas giant, eclipses, the atmosphere seen from orbit, and the clouds as real layers.

The old engine stays in the project (index.html) until the new one does everything it does. The new one is world.html.
