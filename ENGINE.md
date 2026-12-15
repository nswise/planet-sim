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
     - **Done:** the map is saved in the browser (mapcache.js), so the wait happens only once per seed.
     - **Done:** volcanoes (about 600 per world).
       - Steep cones (stratovolcanoes) 30 to 60 km apart along the volcanic arcs behind trenches, and on rifts; summits stop near 6.5 km above the sea.
       - Every cone has a summit crater; about one in five has a wide caldera instead, most of them holding a crater lake.
       - Hotspots: broad shield volcanoes rising from the sea floor as islands, and a chain of older, lower, more worn islands and drowned seamounts trailing away in the direction the plate drifts (sometimes bending). Under a continent, a hotspot makes a wide caldera on a low swell, with older calderas trailing behind.
       - Lava flows make their outlines lobed, and gullies run down their flanks, deeper on old ones.
       - The map gets a low, broad version of each volcano, so rivers flow round them.
     - **Done:** waterfalls and rapids.
       - Where a river is steep, its water goes down in steps: it runs over the top of a hard rock bed, falls to the next one, and runs on. Falls are 25 m to a few hundred metres high; fairly steep rivers get rapids of a few metres instead.
       - Below each fall the river has cut a gorge back into the step, with a plunge pool at its foot.
       - Falls only start high enough above a plain for their gorge to run out before it.
     - **Done:** water never runs uphill, by construction. The map gives every river and lake point a water level that never rises downstream (where rivers or a lake meet, the lowest level wins; ground just above a lake that lies below its surface joins the lake). Between map points the level follows a profile kept between the two ends and never rising. Waterfalls, rapids, fjords and deltas can only lower the water, and lower water always stays lower. Checked on four seeds at the 3,390 km radius (3.4 to 4.3 million river points each): no rise of even 1 cm, lakes flat to 1 cm.
     - **Done:** rock layers. Flat beds 25 m thick, about a third of them hard; they tilt and fold gently over hundreds of km. In layered regions (plateaus and basins, not mountain belts) the soft beds wear back into slopes and the hard ones stand as cliffs: hills become mesas and buttes, valley sides become stepped canyon walls, and valleys are narrower. The hardness is a 3D formula (planet.js hardness()), ready for overhangs and caves.
     - **Done:** deltas where big rivers reach a low coast: flat land a few metres above the sea, built out into it, with the river splitting into a fan of wandering channels.
     - **Done:** springs. Every river starts at a small pool, in a valley head that closes off gradually above it.
     - Fixed: narrow rivers used to vanish in the middle of each map stretch (the straight line between two map points dips below the ground).
     - **Done:** glaciers' work. The map works out where ice-age glaciers filled the valleys (where the ground above a valley rose over the snowline, down to where the air was too warm), only where there was relief to carve. There the valleys are U-shaped (a wide flat floor and steep walls) and straighter; every glaciated river head has a cirque, a bowl with a steep back wall, most with a small lake (a tarn). Where the glaciers reached the sea they scoured fjords several hundred metres below sea level, broad near the sea and narrowing inland; the trough's depth never grows upstream, so water still never runs uphill. About 9% of the land shows glacial work.
     - Not yet: hanging side valleys, moraines, ribbon lakes in over-deepened troughs, today's glaciers as ice (snow cover only).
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
     - **Plants: done (src/engine/placement.js, plants.js).** Each species is chosen from temperature, moisture and height: boreal conifers, temperate broadleaf, rainforest, Mediterranean, savanna with acacias and baobabs, palms on tropical coasts, cacti in deserts, dwarf shrubs near the tree line. Clearings, forest edges and canopy gaps come from the seed. Trees grown in a crowded forest are tall and slim with their lower branches shed; trees alone in the open are shorter, wider and stout.
     - The forest floor follows the light and the climate: ferns, moss and bilberry under closed canopies (moss carpets in the taiga, a dark floor in the rainforest), grass and wildflowers in the open, tall dry grass in savanna, and in deserts small plants only in a tree's shade.
     - Nothing grows in water (but water plants), on steep rock or on beaches (but palms and mangroves).
     - Placed from a fixed lattice in the background workers, chunk by chunk: full models within 50 m; beyond, pictures of those same full models (taken once when the page opens, for each species and growth form) on crossed cards, every tree to about 400 m and fewer, a little wider ones out to about 6 km. Grass and small plants within about 85 m. The HUD's last line counts plants, triangles and draw calls.
     - Still to do: seasons on the plants (autumn colours, bare winter trees, spring flowers before the leaves), lianas and epiphytes in rainforests, fire, and plants that grow and spread over time as in the old engine.
   - Trees go back to real height. **Done** in the new engine (the old one keeps its 40% scale models).
   - Weather gets pressure and three layers of air. The checklist is WEATHER.md.
5. **Sky.** The gas giant, eclipses, the atmosphere seen from orbit, and the clouds as real layers.

The old engine stays in the project (index.html) until the new one does everything it does. The new one is world.html.
