# Handover notes: Claude, design port and landforms (2026-12-17)

Written for Antigravity. This work lives on the branch `claude/unigine-design-port`
(a draft pull request into `main`). It already contains `main` up to `2a76145`
(your Poly Haven rocks and RPG prop pack), so nothing of yours is undone.
Until the owner merges it, `main` does not have any of this.

**Not yet built or seen in a browser.** esbuild was not installed where this was
written, so `npm run build:world` was never run and nothing was looked at on
screen. Please build it, take your usual orbit / flying / walking screenshots
(`tools/cdpshot.mjs`), and fix whatever looks wrong. `npm test` (73 tests, all
pass) and a parse-and-imports check of all 72 modules are the only checks so far.

## 1. Physics and the locked design (`PACK.md` numbers)

- `src/engine/physics.js` (new): gravity g(r) = 7.8 m/s² at the surface, linear
  inside the moon and 1/r² above it; `transportHeading`, `yawHeading`,
  `headingFromYaw`. The camera heading is now carried along the ground (parallel
  transport), so walking over a pole no longer spins or flips the view.
- `src/environment.js`: jump speed 4.0 m/s (about 1.03 m jump).
- `src/engine/main.js`: uses `gravityAt(r)`; time defaults to real time (1×);
  new buttons Pause / Real time / 1 min/s / 1 h/s in `world.html`. Your builder
  mode now takes its yaw from `headingYaw()`, so snapping still works.
- Eclipses: about 3.2 h around local noon at the centre of the Watched
  Hemisphere (comment fixed in `environment.js`; test in `tests/physics.test.mjs`).

## 2. Tidal heat, quakes, vents (`cf749ca`)

- `src/engine/tidal.js` (new), and new map layers in `tectonics.js`: `tidal`
  (alias `tidalHeat`), `vent`, `quakeRate`, `quakeMax`, `tidalActivity`.
  Mean tidal heat 2.0 W/m²: equatorial corridor plus the bulges facing and away
  from the giant.
- `events.js`: quakes now follow Gutenberg-Richter. `setObserver` and
  `update(t, model, [x, y, z])` give local quakes, but **`weatherhook.js` does
  not call them yet**: wiring that up is open.
- `minerals.js`: tidal crystals (id 16) where tidal heat is high.

## 3. Weather and heat (`9d10d01`)

- `src/engine/heat.js` (new). `weather.js`: eclipse cooling with a lag, warm
  glow from the giant, ground warmth from tidal heat and vents, steam fog,
  Coriolis from the real 60 h spin. `sampleLocalEnvironment` returns
  `eclipseCoolingC`, `geothermalWm2`, `geothermalC`, `giantHeatWm2`, `giantHeatC`.
- The slower spin changes the low-level wind pattern. The typhoon belt is still
  tuned for Earth.

## 4. The 0.5 m voxel level (`42902a4`, `e82cb20`)

- `lod.js`: a finer level of 0.5 m voxels near the player (`#voxel=1` turns it
  off), `LEVELS` 21, budgets `FINEST_PER_FRAME` 6, `MAX_FINEST` 768,
  `MAX_NODES` 5600. Plants stay on the 1 m parents.
- `NEAR_LEVEL` is exported from `lod.js`. Your `collision.js` and the walking
  raycast in `main.js` use it instead of a hard-coded `n.l > 2`, because the
  0.5 m level shifted the level numbers. Please use `NEAR_LEVEL` in new code too.
- `edits.js`: a fingerprint guard (F10). Saved digs made on an older map are
  kept but not applied, and `terrain.edits.mismatch()` and the
  `moon-edits-mismatch` event report it. The map version is now **9**, so digs
  saved before this branch will not load on it.
- Open: the `field.js` fallback cache key may collide on the 0.5 m lattice.

## 5. Gothic land profiles (`78452df`)

- `src/engine/gothic.js` (new): basalt columns, obsidian ridges, slate terraces,
  ash steppes, peat bogs; `mineralAt` gives them their own rock. `ROCKS.md`.
- Open: faces dug into them in `chunkgen.js` don't get the gothic rock yet;
  column patterns break at cube-face edges.

## 6. Landforms: what the owner asked for ("no rivers, no deltas, no real geography")

All of it runs inside `PlanetShape.heightWater` (`planet.js`). After plates,
hills, rivers, deltas and layered cliffs, `planet.js` fills a `ctx` and calls
`applyLandforms(ctx)` (`src/engine/landforms/index.js`), which runs
`relief(ctx)`, `drylandsAndIce(ctx)` and `coast(ctx)` in that order. Each may
change `ctx.h` (ground), `ctx.wl` (water), `ctx.cover` / `ctx.rock` /
`ctx.rockDepth` (MineralId overrides). `mineralAt` uses the overrides. Read the
comment at the top of `index.js` before changing the contract.

**Rivers** (`9882593`, `planet.js`, `tectonics.js`, `riverribbons.js`,
`riverribbonmesh.js`, `FRESHWATER.md` §8):
- Before, rivers were carved only on chunks finer than the river, so beyond
  about 100 m there were no rivers at all. Now coarse chunks keep a channel
  with water, and far away rivers are drawn as ribbons (`riverribbonmesh.js`,
  hooked into `lod.js` in 5 lines marked `RIVERS`), at least ~1.5 px wide, big
  rivers boosted so they show from orbit, fading where chunk water takes over.
  **The ribbons have never been seen on screen: check them first** (orbit,
  flying at 5–20 km, walking next to a river; look for z-fighting and floating).
- Locked channel size (width 3·Q^0.5 m, depth 0.35·Q^0.4 m) from `rivers.js`.
- 94 deltas (was 26), 552 estuaries, 62 alluvial fans, oxbow lakes and meander
  scars, braided reaches, river terraces.
- With no `#lat` in the address, the start is now on a dry river bank near
  (28, −16), facing the water.
- Ribbons cost up to 1.5 ms per frame on the main thread while they build.

**Relief** (`ccdce09`, `landforms/relief.js`, `relief-noise.js`): inselbergs,
fault scarps and escarpments, horns and arêtes, hanging valleys (partial: dry
notches 150 m up trough walls), ravines and gullies (random directions, not yet
downslope), hoodoos with hard caps, scree at the angle of repose, boulder fields
(cover only).

**Coasts** (`a7bf69b`, `landforms/coast.js`, `coast-map.js`, `coast-reef.js`,
`coast-noise.js`): sea cliffs with wave-cut platforms (caves.js cuts its notches
and sea caves into them), stacks, headlands and bays, sand beaches with berms,
barrier islands and lagoons, spits (partial), fringing and barrier reefs, 145
atolls in the tropics, mudflats.

**Dry lands, ice, hot ground** (`f33e144`, `landforms/drylands.js`,
`dry-desert.js`, `ice-glacier.js`, `dry-thermal.js`, `dry-util.js`): barchan,
transverse, linear and star dunes and sand seas, desert pavement, salt flats
(CLAY crust: there is no SALT mineral yet), wadis, badlands, oases; ice sheets,
valley glaciers, summit caps, crevasses, moraines, erratics, frost polygons;
hot-spring terraces, geyser cones, fumaroles.
- `ec67f60`: valley glaciers and summit ice keep off river channels, so
  meltwater rivers run between the ice. Only ice sheets (mean below about
  −14 °C) bury streams, and the ribbons skip those stretches.

`LANDFORMS.md` status table is updated.

## 7. Cost

`heightWater` on land: about 6.1 µs near the player (was 4.9), 4.9 µs on far
chunks (was 5.9). Relief is the largest share; precomputing its region masks
per map node would save most of it.

## 8. Open items, roughly in order

1. Build, screenshot, and check rivers/ribbons, coasts, dunes and glaciers on screen.
2. Ribbons still draw water over wadis (dry river beds); they should skip them
   like the ice-sheet stretches.
3. Sea ice (polar seas below about −2 °C) needs the water shader; icebergs too.
4. Geyser eruptions: a cycle per geyser in `events.js`, a water rise and a steam emitter.
5. Call `events.js` local quakes from `weatherhook.js`.
6. Add `SALT` to `MineralId` (append only) for salt flats.
7. Pass the lake level through the landforms `ctx` (dry lands infer it today).
8. Glacier ice covers about 22% of land (Earth ~10%) because this moon is cold;
   tune if it looks too white.
9. The base terrain has a jump of about 72 m in deep water (older, not from this work).
10. Design departures kept on purpose: axial tilt 26.7° (seasons and monsoons),
    map 256² per cube face (the design's 4096/1024 is too big for a browser;
    an offline baker later), +Y north frame.
