# Rocks

Pebbles, stones, boulders, great boulders and sea stacks on the full-size moon.
Before this, rock existed only as a ground texture.

Files:
- `src/engine/rockplace.js`: where rocks lie. It runs in the background workers, right after each chunk of ground is built.
- `src/engine/rocks.js`: the rock shapes, their material, and drawing them.
- `assets/textures/rocks/`: six photo textures with normal maps (Poly Haven, CC0; see CREDITS.md).
- Hooks: one in `worker.js` and a few marked `ROCKS hook` lines in `lod.js`.

## Sizes and distances

| Class | Sizes | One possible rock every | Placed on chunks up to | Drawn within |
|---|---|---|---|---|
| Pebble patches (gravel) | pebbles 2–12 cm, 7–20 to a patch about 45 cm across | 0.45 m | level 0 (1 m voxels) | ~32 m |
| Stones and cobbles | 8–45 cm | 1 m | level 1 | ~170 m |
| Boulders | 0.5–3 m | 4 m | level 3 | ~900 m (chunks reach ~770 m) |
| Great boulders, erratics, sea stacks | 3–14 m (stacks 6–20 m wide, ~3× as tall) | 24 m | level 6 | as far as placed (~6 km) |

Each class has its own fixed lattice over the cube faces of the moon, worked out from the seed alone.
So the same rock is always in the same spot, whichever chunk or level of detail asks for it.
Rocks shrink away at the edge of their range instead of popping.

Each rock shape exists at 4 levels of detail: 1280, 320, 80 and 20 triangles.
The level is picked by how big the rock looks from where you stand.
Pebble patches use about 80, 20 and fewer triangles per pebble, by distance.

The instance lists are rebuilt only when the shown chunks change or you move 4 m.
Big near rocks cast sun shadows; pebbles do not.

The HUD has its own line under the page's HUD (`#rockhud`).
It shows the rocks drawn by class, their triangles, and draw calls.

## What puts rocks where (rockplace.js, `causes()`)

Each cause gives a number from 0 to 1 at a spot. The chance of each size class is a mix of them, clumped by noise into fields and drifts.

- **Talus and scree:** below cliffs (the steepest climb within ~24 m uphill) and on steep broken slopes.
  - Fresh angular blocks; layered rock breaks into slabs.
  - Big blocks roll farthest, to the foot of the fan.
  - Nothing stays on sheer faces (slopes over ~55°).
- **Boulder fields:** frost-shattered ground that is high, cold and above the trees, and mountain belts near or below freezing. Blocks, shards and split rocks.
- **Glaciers of the ice ages** (map `glac` and `glacier`): moraine boulders in the troughs and cirques, and erratics where the ice reached. They are rounded, some split in two by frost, and some are of a rock foreign to the place.
- **Rivers** (the river's own water level from `heightWater`):
  - rounded cobbles of every rock from upstream in the riverbed (seen through the water);
  - gravel bars in patches just above the water along the banks;
  - big boulders in steep torrents.
- **Lakes:** a band of stones at the shoreline.
- **Sea coasts:**
  - pebble beaches on cool coasts, on hard-rock coasts, and in some regions;
  - rocky shores of fallen blocks, worn round at the waterline;
  - sea stacks: pillars a few metres offshore where the land rises over 25 m within 60 m.
- **Deserts:** stony pavement (reg) in parts of the deserts, plus scattered stones. Most are darkened by desert varnish.
- **Volcanoes** (map `vol`, `vnear`): rough basalt lava blocks and scoria, spindle-shaped bombs near the crater, and cinders on the lava plain.
- **Lone rocks** in meadows and woods where the soil is thin (slopes, hills, mountains, layered uplands), half buried.
  - Almost none on deep-soil plains: a tiny base chance.
  - Mossy in wet mild climates, with lichen crusts in cold or dry ones.
- **Snow:** deep lying snow buries pebbles and stones; bigger rocks get snow on their tops.

### Rock kind (`kindAt()`)

The kind sets the colour and the photo texture.
- Near a volcano: basalt.
- In flat-bedded regions (map `layer`): the hard bed above, so the blocks match the cliff they fell from.
  - Sandstone or red sandstone in dry warm lands, limestone otherwise, a little slate.
  - Beds are `LAYER` (25 m) thick, shifted by `layerShift`, with hard beds given by `hardBed()` in `planet.js`.
- High mountains (above about 700–1,800 m, as the ground colours in `ground.js`): dark slate and schist, which break into thin plates.
- In mountain belts: granite, some slate and limestone.
- Elsewhere, regional provinces a few hundred km across: granite, limestone, sandstone, a little basalt.

River cobbles and beach pebbles use a smooth water-worn texture and mix rocks from upstream.

### The design pack's rock types (PACK.md)

- **Basalt columns.** Basalt below a cliff (talus), on rocky basalt shores, and below lava cliffs breaks into six-sided column pieces: toppled long pieces lying on a flat side, and short upright stubs.
- **Obsidian.** Glassy black shards, where the cones' lava is youngest (chunkgen's `aGeo.x` 0.8–1, the same number the ground colours use), in tongues. Only on bare rock or scree, never on soil or under plants. The shine is a sun glint and a sheen of sky at grazing angles.
- **Slate and schist slabs.** On high mountains; frost and talus there give thin plates.
- **Ash-covered stones on the ash steppes.** On dry ground across volcanic belts (`aGeo.x` 0.02–0.12, away from the cones), stones are half buried and carry a grey-ochre ash coat on their tops. In the record, an ash coat is a negative `R_SNOW`.

### Minerals (landforms' `MineralId`)

When landforms gives `shape.mineralAt(x, y, z)` (a world point in metres from the moon's centre) and `shape.mineralNames[id]`:
- each rock reads the mineral 1.5 m under where it lies, and keeps it in `R_MINERAL`;
- the rock's kind follows the mineral's name (basalt, obsidian, slate, schist, granite, limestone, sandstone, red...), except for rocks carried from elsewhere (river, beach, glacier);
- ores and crystals keep the host rock's look, with the ore's id kept for digging and pickup.

Until then `R_MINERAL` is -1 and the kind comes from the rules above.

Lying snow on the ground (chunkgen's `bio.y`) buries most gravel and stones, and puts snow on the tops of the rest.

## Shapes (rocks.js)

There are 18 rock shapes. Each is cut from a ball by flat fracture planes, rounded at the edges by weathering, and roughened by noise:
- block, long block, wedge, weathered corestone;
- cobble, rounded boulder, lumpy boulder;
- thin slab, thick slab;
- boulder split by frost, tall split boulder;
- shard, scoria (rough lava), volcanic bomb;
- sea stack (with wave-cut notches), flat-topped block;
- basalt column piece (lying), basalt column stub (upright).

There are also 6 pebble patches: rounded or angular, each fine, medium or coarse.

ORES: a 19th shape, a cluster of six-sided crystals with pointed tips (id 18; the pebble patches
moved up to 19–24, keeping their old looks), is used by the ore outcrops: rock records of kind
`OUTCROP_KIND` (9) that `rockplace.js` places over ore bodies and in ringfall craters on the
finest chunks, and that can be chipped away in dig mode (`RESOURCES.md` "Outcrops").

Rocks sink into the ground by 12–60% of their height, more on slopes.
Their up follows the ground's slope (70%) and is a little tipped at random.
A darker soil line shows where they meet the ground.

## Kept for later: picking up, moving, breaking (not done yet)

Every rock keeps its record (`PER` = 17 numbers, `R_*` constants in rockplace.js):
- shape;
- contact point on the ground (chunk-local);
- size in metres;
- kind and texture;
- turn and up direction;
- moss, snow and sink;
- class;
- `R_ID`, a lattice id (24 bits of the cell hash);
- `R_MINERAL`, landforms' MineralId (-1 until landforms has minerals).

`node.rocks.rec` holds the raw records.
`terrain.rocks.near(terrain.shown, point, radius)` lists the rocks near a point, nearest first, with id, kind, mineral, size and centre.

## Rock models (from the BLENDER session)

Sculpted rock models replace the formula shapes, shape by shape, when they exist. Shapes with no model keep the formula ones. The contract:
- `assets/rocks/registry.json`: `{ "format": "rocks-v1", "shapes": { "<shape>": ["<file>.glb", ...] } }`.
  - Shape names: block, block_long, wedge, corestone, cobble, round, lumpy, slab, slab_thick, split, split_tall, shard, scoria, bomb, stack, table, column, column_stub.
  - Only the first file of each list is used for now; more are for variants later.
- Each GLB:
  - Meshes named with `lod0` … `lod3` in the name (about 1,500 / 400 / 100 / 24 triangles). Missing levels use the nearest one.
  - Transforms applied, +Y up, the rock roughly centred on the origin, lying as it would rest on flat ground.
  - Any size: it is scaled to 2 units across.
  - Plain float positions with 16- or 32-bit indices: no Draco or meshopt compression. Normals are worked out here.
  - No materials or textures needed: all rocks use one material, with photo textures wrapped round from three sides and tinted by rock kind. An optional `COLOR_0` (baked ambient occlusion, floats) darkens crevices.
- `node tools/pack-rocks.mjs` packs them into `build/rocks/rocks.js`. It should run in `npm run build:world` (to be added there by whoever owns `package.json`). The page loads it as a script, so it also works as a plain file. With no registry, nothing is written and the formula shapes are drawn.
- When the models arrive, the rocks already lying are placed again by the new shapes' heights. The HUD's rock line then says how many shapes come from Blender.

Plans for when the world becomes diggable and destructible:
- A picked-up or moved rock should be stored by (class, face cell, id) in the save. Placement then skips it, and a moved rock is drawn from the save instead.
- Boulders as physics objects:
  - Mass = density (granite 2.7, basalt 3.0, sandstone 2.3, limestone 2.6 t/m³) × the volume of the shape × size³.
  - The convex hull of the LOD 3 mesh (20 triangles) makes a cheap collision shape.
- Digging under a boulder should wake it, so it rolls or settles.
- Breaking a boulder could spawn smaller rocks of the same kind: blocks into shards, slabs into smaller slabs.

## Gothic profiles (gothic.js)

Dark-fantasy landforms carved into the ground itself (not placed rocks), in `src/engine/gothic.js`, called from `PlanetShape.heightWater()` in `planet.js`.
One switch: `GOTHIC` in `planet.js` (default on); a shape can also set `shape.gothic = null`.
Each profile is a pure function of the world position, the column's map fields and the height so far, so chunks and workers agree and there are no seams.
Fine parts fade out by `minWave`, so far chunks only get the broad shapes.

| Profile | Where | Shape | Material |
|---|---|---|---|
| Basalt columns | basalt (shield volcanoes, lava plains) and volcanism > 0.3, dry ground | hexagonal prisms 0.6–2 m wide, flat tops at 4 levels, step 0.2–1.5 m per 40 m flow; drawn up to `minWave` 6 m | basalt |
| Obsidian ridges | young cone tops (age < 0.5, upper third, not the crater) | sharp-crested ridges ~45 m apart, 4–13 m high; scalloped (conchoidal) dishes 2.4 m across | obsidian (top 40 m) |
| Slate and schist terraces | slate/schist country with ≥ ~1.5 km of mountain relief, above the valley floors | benches 5–12 m apart with steep risers, folded beds | slate/schist as before |
| Ash steppes | volcanism 0.05–0.3, away from the mountains | 80% of the hills above the valley floor buried; low wind ripples | ash cover |
| Peat bogs | cool (−4 to 9 °C), wet (moisture > 0.62), low (< 800 m) hollows | flat sheet 0.45 m over the valley floor, moss hummocks, round pools of level water | peat cover |

Gothic materials reach `shape.mineralAt()`; `chunkgen.js` still asks `minerals.js` directly for dug faces, so those show the older answer there.
Basalt columns are a height field: they make column tops and short faces, not colonnades on cliffs (that would need caves.js-style overhangs).
The "big relief" for terraces is the mountain weight's possible relief, not a measured slope.

## Ideas not done

- Several model variants per shape (the registry already allows lists).
- Rocks on cliff ledges, and rockfall over time.
- Curvature of the river (true inside bends) for gravel bars. Bars are now patches along the banks.
- Desert pavement and gravel bars as a ground texture (look specialist), under the 3D pebbles.
- Wet darkening of rocks at the waterline, and seaweed on rocks in the tidal zone.
- Cave entrances and boulder chokes (landforms).
