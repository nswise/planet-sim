# VOXEL.md: the voxel engine's handoff contract

Owner: the voxel specialist (Agent 04 of the design pack). Files: `src/engine/mesher.js`,
`src/engine/field.js`, `src/engine/edits.js`, `src/engine/cubesphere.js`,
`src/engine/water.js`, the streaming parts of `src/engine/lod.js`, and the marked
VOXEL hooks in `chunkgen.js`, `worker.js` and `main.js`.

This file is written before the code (the pack's "data first" rule). Where the code and
this file disagree, the file is the reference: fix the code, or update this file and say so.

---

## 1. Chunk addressing

### 1.1 The 3D chunk octree (terrain meshes)
- A cartesian octree over the cube `[-ROOT/2, ROOT/2)³` around the moon's centre.
  `ROOT = 2^24 m = 16,777,216 m`, which covers the 3,390 km moon with room to spare.
- **Level `l` = 0 … 20.** At level `l`:
  - the voxel is `v(l) = 0.5 · 2^l` m: 0.5 m at level 0, 1 m at level 1, … 524 km at level 20;
  - a chunk is 32 voxels on a side: `L(l) = 32 · v(l) = 16 · 2^l` m;
  - the chunk at integer address `(x, y, z)` has its lowest corner at
    `-ROOT/2 + (x, y, z) · L(l)`.
- **3D key:** the string `"l:x:y:z"`, as `keyOf()` in `lod.js` builds it. The key is stable
  across sessions, and edits and caches may use it.
- **Numeric 3D key** (`cubesphere.js` `chunkKey3`):
  `((l · 2^21 + x) · 2^21 + y) · 2^21 + z` does not fit in a double at the top levels, so
  the numeric form is a BigInt. Use the string form unless you need sorting.
- **Region** (the unit of the save files): a 256 m cube, the same as a level-4 chunk.
  Region key: `"rx,ry,rz"`, with `rx = floor((x + ROOT/2) / 256)`.

### 1.2 The 2D cube-sphere grid (map layers, tiles)
- **Faces** 0–5 = +X, −X, +Y, −Y, +Z, −Z. Each face holds gnomonic coordinates `(s, t)` in
  `[-1, 1]`. For a direction `d` on face `f` with main axis `a` and sign `σ`:
  - `s = d[b] / |d[a]|` and `t = d[c] / |d[a]|`;
  - `(a, b, c)` is `(0,1,2)`, `(1,2,0)` or `(2,0,1)`, the same rotation as `chunkgen.js`
    and `caves.js`.
- **2D tile key:** `"f/l/i/j"`. At tile level `l` a face is `2^l × 2^l` tiles, and tile
  `(i, j)` covers `s ∈ [-1 + 2i/2^l, -1 + 2(i+1)/2^l)`, and the same for `t`.
- **Map grid node** `(f, i, j)` at resolution `N` nodes a side: `s = -1 + 2(i + 0.5)/N`
  (cell centres).
- **Seam-free neighbours:**
  - `cubesphere.js` `neighbour2D(f, i, j, di, dj, N)` steps across face edges and returns
    the node on the neighbouring face with its index orientation fixed up;
  - `wrapDir(f, s, t)` maps any `(s, t)` outside `[-1, 1]` back onto the right face.
  - A walk across a cube edge is the same in both directions: neighbour2D of the result,
    stepping back, gives the starting node.
  - Corners (3 faces meet) give the 3 real neighbours; the 4th diagonal does not exist and
    comes back as `null`.
- **The height lattice** (section 2.2) uses the same faces and coordinates.

### 1.3 The 0.5 m level and the 1 m fallback
- Walkable ground is meshed from **0.5 m voxels**: level 0 is 0.5 m (16 m chunks), level 1
  is 1 m (32 m chunks). `ROOT` stays `2^24` m, so the tree has 21 levels (`lod.js` `LEVELS`).
- **Where:** a 1 m chunk splits into eight 0.5 m chunks when its box is nearer than
  `1.75 × 32 = 56 m` to the camera; the coarser levels split exactly as before (the split
  factor is counted with 1 m voxels at level 0, `edits.js` `octree().splitAt`), so 0.5 m
  chunks reach about 56–80 m from the camera. Standing on smooth ground that is about 140
  shown chunks of 0.5 m (about 18 % more chunks on screen than the 1 m tree); rough or dug
  ground can raise it, up to about 500 in the worst case.
- **Transitions:** the usual 2:1 rule and 26-bit masks (section 3). A 1 m chunk next to a
  split 1 m neighbour refines its border cells to 0.5 m; the 0.5 m chunks never have a finer
  neighbour (their mask is all `0`). `edits.js` `finerMask()` builds the mask; the tests mesh
  a 1 m chunk beside eight 0.5 m chunks and check the seam is closed.
- **Fallback switch:** `#voxel=1` (or `?voxel=1`) in the page's address gives the old 1 m
  tree (20 levels); anything else gives 0.5 m. `lod.js` exports `FINEST_VOXEL_M`.
- **Budgets:** at most 6 new 0.5 m chunk builds start per frame (rebuilds after a dig go at
  once); at most 768 chunks of 0.5 m stay cached (those off screen are dropped first), and
  the whole cache gets room for 5,600 nodes instead of 5,000. A 0.5 m chunk with ground is
  about 2,000 triangles and 100–150 KB of vertex data, so the level adds roughly 15–20 MB of
  GPU memory and as much on the JS heap.
- **Plants:** `placement.js` plants per 1 m chunk, so a 0.5 m chunk is built with
  `plants: false` and its 1 m parent (kept, hidden) hosts the plants; rocks are placed on
  the 0.5 m chunks themselves. A dig rebuilds the hidden parent too, so its plants follow.
- **Walking height:** `terrain.groundHeight` reads the height at the finest mesh's detail
  (`minWave = 2 × finest voxel`).

---

## 2. The SDF pipeline (the order the field is built in)

**Sign convention:** the field `f(p)` is the **fullness**: metres inside the solid ground,
positive in rock and negative in air or water. It is the negated SDF. Water has its own
field `fw(p)`, which is positive under the water surface.

### 2.1 Detail
Every lattice sample point `p` has a **detail** `d(p)` in metres: the size of the smallest
dual cell that has `p` as a corner (section 3.2). The field at `p` is always evaluated at
that detail, so every chunk that asks for `p` gets the same number. This is what makes the
seams exact.

### 2.2 Pipeline, in order
1. **Height and water level, from the planet-fixed lattice** (`field.js`):
   - `H(p, d)` and `W(p, d)` are bilinear on the gnomonic lattice of the cube face that
     holds `p`;
   - the lattice spacing in face units is `Δ = 2^-k`, with `k = floor(log2(R / d)) + 1`,
     about `d/2 … d` m on the ground;
   - each lattice node is `PlanetShape.heightWater(dir, minWave = 2d)`, cached in tiles of
     32 × 32 nodes that outlive the chunk (about 10 MB per worker, oldest dropped first; see
     "Fast flight" below);
   - the lattice is fixed to the planet, not to the chunk, so neighbours interpolate the
     same nodes.
2. **Base fullness:** `f0 = R + H − |p|`.
3. **Landforms' 3D terms** (`caves.js` `caveFull`): these may only lower `f` (they take rock
   away). Called as now, from `chunkgen.js`.
4. **Edits** (`edits.js`), applied in the order they were made (op id):
   - subtract: `f = min(f, sdfShape(p))`;
   - add: `f = max(f, −sdfShape(p))`;
   - an op is applied at a sample only if the shape is at least half the sample's detail
     (`size ≥ d/2`) and `|p − c| < size + 8d`, so a 1 m hole never moves a 16 km vertex;
   - edits never change `H`: the "original ground" stays known, for minerals and for
     regrowth later.
5. **Water:** `fw = R + W − |p|`. It is meshed only where the ground is below the water
   (the dual cell's centre has `H < W`). Water vertices are then moved radially onto the
   exact level sphere `R + W`, so the sea is a true sphere.

### 2.3 MineralId
`MineralId` is a small integer:

| Id | Mineral |
|---|---|
| 0 | air |
| 1 | soil |
| 2 | sand |
| 3 | gravel |
| 4 | rock (generic) |
| 5–255 | reserved for landforms (basalt, obsidian, slate, schist, iron, copper, sulfides, tidal crystals …) |

- `field.js` `mineralAt(shape, x, y, z)` returns `shape.mineralAt(x, y, z)` if landforms has
  added that method.
- Until then it uses the default rule, by depth below the *original* ground and the
  surface type:
  - sand: beach, desert or seabed, the first 3 m;
  - soil: the first 0.8 m;
  - gravel: 0.8–2.5 m, or right at the surface on scree;
  - rock: below that, or right at the surface on cliffs.
- `MINERAL_NAMES` in `edits.js` holds the names, and landforms extends it.
- DIG (current state): the live table is `minerals.js` `MineralId`/`MINERALS` (ids 0–21 from
  landforms, 22–28 the resources in `RESOURCES.md`: coal, gold-bearing quartz, placer gold
  gravel, silver-lead ore, sulphur, jet, cinnabar; ORES: 29–33 the mythical ores, orichalcum,
  star-iron, gloamstone, blood amber, drowned silver). It is append-only: never renumber. Every
  id has a dug-face look in `minerals.js` `DUG_LOOK` (`dugLook(id)` falls back to plain rock).

---

## 3. Meshing (`mesher.js`)

### 3.1 Method
- **Octree dual contouring (surface-nets vertex placement) with a restricted 2:1 octree.**
  - Every chunk is 32³ voxels.
  - Leaves that touch, by face, edge or corner, differ by at most one level.
  - `lod.js` enforces this by its split rule: split when `dist < k(l) · L(l)`, with `k ≥ √3`
    and `k` never shrinking with level. With that rule the balance is a theorem, not a pass.
- **No skirts.**

### 3.2 Dual cells
- A chunk's base cell is one voxel (`2h`, where `h` is half a voxel).
- A base cell is **split** into 8 half-voxel cells if its closed box touches a finer leaf
  chunk.
- Chunks finer than this one are already at half a voxel. Across a level change, the cells
  on both sides of the boundary are therefore the same size.
- This is the coarse side doing the transition, as in Transvoxel: the coarse chunk refines
  its boundary layer.

### 3.3 Which chunk emits which polygon
- Every *minimal edge* with a sign change gives one polygon, joining the vertices of the
  leaf cells around it: a quad, or a triangle where one coarse cell fills two quadrants.
- The edge is emitted only by the chunk whose half-open box holds
  `edge midpoint + ε(1,1,1)`.
- Every chunk works out the same cells and the same samples, so the union of all chunks is
  one closed surface. There are no cracks by construction.

### 3.4 What a mesh depends on
A chunk's mesh depends on its own field and on **26 bits**: which of its 26 neighbours
(by face, edge or corner) is finer. The mask is a 26-character string of `0`/`1`, in the
order `dz, dy, dx` from −1 to 1, skipping the centre. When the mask changes, `lod.js`
rebuilds that chunk, keeping the old mesh on screen until the new one is ready, and switches
to a new set of chunks only when every chunk in it is ready.

### 3.5 Vertex layout
Positions are float32, in metres from the chunk's lowest corner, so they stay small for
the floating origin.

**Ground mesh** (`res.ground`):

| attribute | type | meaning |
|---|---|---|
| `pos` | f32×3 | position |
| `nrm` | f32×3 | normal |
| `col` | f32×3 | climate ground colour (linear) |
| `mat` → `aMat` | f32×4 | soil, sand, gravel, rock weights. On dug faces, the dug mineral |
| `bio` → `aBio` | f32×4 | grass, snow, moisture, temperature. Grass and snow are 0 on dug faces |
| `tex` → `aTex` | f32×3 | world position mod 4096 m, for textures |
| `geo` → `aGeo` | f32×4 | LOOK's: volcanic, layered, wet, 1 − hollow |
| `idx` | u32 | triangles |

**Water mesh** (`res.water`):

| attribute | type | meaning |
|---|---|---|
| `pos` | f32×3 | position, exactly on the level sphere |
| `nrm` | f32×3 | normal = local up |
| `wat` → `aWater` | f32×4 | kind (0 sea, 1 lake, 2 river), depth to the bed in m (capped at 500), water level in m, how far a sea vertex lies from the coast in m (capped at 5000; 0 for lakes and rivers) |
| `tex` → `aTex` | f32×3 | world position mod 4096 m, for wave phase |
| `idx` | u32 | triangles |

### 3.6 The water displacement hook (`water.js`)
```js
import { setWaterDisplacement } from './water.js';
setWaterDisplacement({
  glsl: `float waterDisplace(vec3 up, vec3 wp, vec4 w) { return uTide * step(w.x, 0.5); }`,
  uniforms: { uTide: { value: 0 } },
});
```
- `up` is the unit local up, `wp` is `aTex` (world position mod 4096 m), and `w` is `aWater`.
- The function returns metres along `up`. The water shader moves each vertex by
  `up · waterDisplace(...)`.
- The default returns 0.
- The coordinator's distance-opacity block in `materials.js` is kept: this hook chains onto
  the material's `onBeforeCompile`.

---

## 4. Edits and the save format

### 4.1 Op record
Each op is one `Float64Array(12)`:

| index | field |
|---|---|
| 0 | id (increasing; the order ops apply in) |
| 1 | time (ms since 1970) |
| 2 | shape: 0 sphere, 1 box |
| 3 | op: 0 subtract, 1 add |
| 4–6 | centre `cx, cy, cz` (m from the moon's centre) |
| 7–9 | sphere: radius, 0, 0 · box: half-sizes east, up, north (m), in the local frame at the centre |
| 10 | fill MineralId (for add) |
| 11 | reserved (0) |

The local frame at the centre `c`:
- `U = c/|c|`;
- `N = normalize(Y − U·U.y)`, or `X − U·U.x` at the poles;
- `E = U × N`.

This is the same frame as `main.js`.

### 4.2 Region files (IndexedDB)
- Database `moon-edits`, version 1, object store `regions`.
- Key: `"<fingerprint>|<rx>,<ry>,<rz>"`.
  - The fingerprint is `"<seed>|m<MAP_VERSION>|r<R in m>"`.
  - A new map version or a new radius therefore starts a clean set of edits, and the old
    one stays on disk.
- **Fingerprint guard (locked decision F10, "climate re-bake before any saves"):** on load,
  `loadOpsGuarded(fp)` reads every region saved for the same seed. Only ops of the current
  fingerprint are applied. If digs were saved under another map version or radius of this
  seed, they are **not applied and not deleted**, and `terrain.edits.mismatch()` returns
  `{ stored, current, reason: 'map' | 'radius', message, regions, others }`, with the message
  "Saved digs were made for a different version of this planet (map v6; this planet is now
  map v7); they are kept but not applied." The HUD can poll `mismatch()`, subscribe with
  `terrain.edits.onMismatch(cb)`, or listen for the `moon-edits-mismatch` event on `window`
  (`event.detail` is the same object). Other seeds are other planets and are ignored.
- Value: `{ v: 1, ops: Float64Array(12·n) }`, the ops that touch that region.
  - An op that crosses region borders is stored in every region it touches.
  - The loader keeps one copy per id.
- Loading: when a seed is set, every region with that fingerprint is read. That is
  fine for thousands of ops; paging by distance comes later.

### 4.3 Public API
Main thread, `lod.js` `Terrain` and `edits.js`:
```js
// Dig (subtract) or build (add) a sphere or a box. Returns when the volume is measured;
// the affected chunks at every level of detail where the change shows are rebuilt at once,
// at the front of the queue.
terrain.modifyTerrain(center, radius, op = 'subtract', fill = 0, shape = 'sphere')
  // center: {x,y,z} m from the moon's centre; radius: m (sphere), or {x,y,z} half-sizes (box)
  // → Promise<{ id, removed: { [MineralId]: m³ }, removedByName: { soil: m³, … }, added: m³ }>
ModifyTerrain(center, radius, op, fill)   // the same, on the active terrain (edits.js)

terrain.groundHeight(x, y, z)             // now takes digging into account (top of the solid)
terrain.edits.ops                         // Float64Array of all ops, read-only
terrain.edits.mismatch()                  // null, or the F10 guard's { stored, current, reason, message }
terrain.edits.onMismatch(cb)              // cb(mismatch) now and on change; returns an unsubscribe
```
- A dig rebuilds every cached chunk `opAffectsChunk()` says it changes, at every level: the
  op's size must be at least half the chunk's finest detail (its voxel, or half its voxel when
  it has a finer neighbour) and it must lie within `bound + 10 × voxel` of the chunk's box. So a
  0.3 m dig rebuilds the 0.5 m chunks and the 1 m chunk whose border cells are 0.5 m.

Workers, `worker.js` messages:

| message | effect |
|---|---|
| `{ type: 'edits', gen, ops }` | the full list, sent when a seed is set |
| `{ type: 'edit', gen, op }` | one more op |
| `{ type: 'measure', id, op }` | replies `{ type: 'measured', id, removed: Float64Array(256), added }`, in m³ per MineralId |
| `{ type: 'build', key, gen, ox, oy, oz, s, mask, place, plants }` | `mask` is the 26-bit finer-neighbour string. `place: false` skips plant and rock placement (a rebuild for a new mask). `plants: false` skips plants only (0.5 m chunks, section 1.3) |

### 4.4 Volume measure
- The removed volume is integrated over the op's box on a grid of `min(0.1 m, size/8)`
  steps (at most 64³ samples).
- Each sample uses the finest-detail field.
- Occupancy is `clamp(0.5 + f/step, 0, 1)`, and the same smooth edge is used for the op's
  shape.
- The result agrees with the rebuilt mesh to about 1 %.
- DIG: the mineral of each block of samples comes from `shape.mineralAt` when the shape has
  it (river bars, placer gold, salt flats, gothic covers), else from `minerals.js` `mineralAt`.

### 4.5 Interactive digging in real time (DIG: `digging2.js`, `digrates.js`, `pack.js`)
Dig mode (V) in `main.js` is a thin hook into `digging2.js` `DigController`:
- **Rates are real** (`digrates.js`, m³/h for one average adult, from ILO labour-based works
  norms and construction handbooks, ported from the old engine's `src/digging.js`): bare hands
  sand/ash 0.25, peat 0.15, soil 0.06, clay and gravel 0.03, rock 0; iron shovel sand 0.85,
  soil 0.6, clay 0.45, gravel 0.35, crumbly rock only; stone pickaxe rock at
  `0.2 × (1 − hardness)` (granite 0.03, coal and shale 0.14). Tool 5, the Earth Rite, is a
  placeholder for spells: the best mundane rate × 40. `setDigSpeedMultiplier(x)` and
  `addDigBuff(id, { dig, fell, seconds })` scale every rate (spells, potions, better tools).
- **The hole grows continuously**: holding F or the left mouse adds the rate × time as work
  (m³). Under the spot first aimed at, the hole is a chain of nested spheres, radius
  `0.3 + 0.5 d` (at most 0.75 m) with the bottom at depth `d`; each time the work covers the
  next step (at least 4 cm deeper, at most 25 cm, never more often than every 0.35 s), one
  subtract op is sent. The worker's measure (4.4) says what really came out: that volume is
  paid for (the pace follows it, also on slopes) and goes into the pack. A 1 m pit is about 20
  ops, not hundreds. Holes past 25 cm go through `modifyTerrainWithPhysics`, so digging under
  roots still topples trees.
- **Packing earth** (R / right mouse) builds a mound the same way (upward spheres, up to 1.2 m),
  at the shovelling-sand rate, using soil, sand, gravel, clay, peat or ash from the pack; the
  op's `fill` is that earth's MineralId.
- **Felling** needs an axe (or the Earth Rite): 10 min for a 30 cm trunk, scaled by the cut
  area (diameter²); trunk diameter from the tree's height and scale (the stump rule of
  `fallingtrees.js`). Work on each tree is kept while you look away (not saved).
- The first ~15 cm of a hole barely shows: the ground is meshed from 0.5 m voxels. The HUD shows
  the tool, the mineral, the real rate (L/min), the depth and the time to the next scoop.
- **ORES: pick tiers.** Rock needs a pick of at least its tier (`digrates.js` `MIN_TIER`:
  ordinary rock 1, tidal crystal and gloamstone 2, star-iron 3, orichalcum 4); too weak a pick
  digs nothing and the HUD says which pick is needed. Key 3 takes the pick chosen in the pack
  drawer. Gloamstone dug without Warded Gauntlets is removed from the ground but crumbles away
  (no yield, a warning). See `RESOURCES.md` "Mining equipment".
- **ORES: outcrops are not voxels.** An ore outcrop is a rock record (`rockplace.js`, kind
  `OUTCROP_KIND`), so chipping one sends no terrain op: `digging2.js` aims at it with a
  ray-sphere test (before trees and the ground), its work goes into a ledger of how much of
  each outcrop is left (`outcrops.js`, saved per planet), and `rocks.js` shrinks or drops it.

---

## 5. Budgets and flagged limits
- Main thread: LOD selection and mask building take under 1.5 ms a frame. All field
  sampling and meshing runs in the workers. The 0.5 m level adds about 140 nodes to the
  walk (under 10 % more time in it) and at most 6 new chunk uploads a frame from it
  (section 1.3).
- Seams are exact wherever the field is a pure function of position. Landforms'
  `caveFull` is still worked out per chunk (corner blends, per-chunk face grid), so small
  seams can remain inside cave areas, in chunks of 4 m voxels or less. This is flagged to
  landforms.
- Ground height for walking (`groundHeight`) reads the analytic height plus the edits, not
  caves.

---

## 6. Fast flight (streaming at speed)

Added for fast flight and, later, speed spells and levitation. Code: `stream.js` (pure rules,
tested in `tests/stream.test.mjs`), the STREAM-marked parts of `lod.js` and `field.js`.
`main.js` is unchanged: `Terrain.update(cam, frame)` works out the speed itself.

**What changed**
- **Speed.** `Terrain.update` estimates the camera's velocity from its successive positions
  (`stream.js` `Motion`: smoothed over 0.25 s; a teleport, a jump that fits neither the
  smoothed nor the last measured velocity, is skipped; a stall over 0.5 s resets it).
- **Finest level by speed.** A chunk of level `l - 1` is on screen only inside its parent's
  split radius `splitAt(l) · size(l)`; at speed `v` it stays there about radius / v. Levels
  whose chunks would be gone in under `DWELL_S = 2 s` are not built (`minSplitLevel`; a finer
  level comes back below 0.8 × its cut-off speed). With the 0.5 m tree: 0.5 m chunks up to
  28 m/s, 1 m up to 56 m/s, 2 m up to 112 m/s, 4 m up to 224 m/s, 8 m up to 448 m/s.
  Walking, running and flying low with Shift (5–20 m/s) keep the 0.5 m level; budgets for
  walking (`FINEST_PER_FRAME`, `MAX_FINEST`, `MAX_NODES`) are unchanged.
- **No holes.** Below the speed's level a chunk splits only if it is not built itself and
  its children already are (they stay on screen until it is); forced 2:1 splits still
  happen. A coarser chunk stays on screen until all its finer children are built, as before.
- **Look-ahead.** Chunks are chosen (split) and queued by their distance to the camera's
  path over the next `AHEAD_S = 1.5 s` (the nearest of camera, midway and the point ahead;
  at most 200 km ahead), so the ground in front is built before the player gets there.
- **Queue order.** Distance to that path in chunk sizes (nearest first, coarse before fine,
  as before); at speed, chunks wholly behind the camera count up to 3× farther. Chunks no
  longer wanted drop out of the queue each frame, as before.
- **Height cache across chunks** (`field.js`): lattice nodes are kept per worker in tiles of
  32 × 32 nodes (`TILE_MAX = 640`, ~10 MB) instead of per chunk. Stacked chunks over steep
  ground, neighbours and finer neighbours' transition faces read many of the same nodes.
  A node depends only on itself, so the output is identical (checked: a neighbourhood of
  chunks at every size, 2,891 output arrays, every vertex, plant and rock equal).
- **Worker affinity.** `dispatch` gives a worker, among the next `workers + 2` chunks in the
  queue, the first one touching (same level) a chunk it built lately, so its cache holds most
  of the nodes. A dig's rebuild still goes first.
- **More workers.** `workerCount`: cores − 2 on 8+ cores, at most 8 (each holds its own
  ~60 MB world map); cores − 1 (2..6) on smaller machines, as before.
- **Cheaper LOD walk** (main thread): a chunk's finer-neighbour mask is kept from the last
  frame unless a same-level neighbour's split changed (checked against fresh masks: 2 million
  masks, none different); child links and shell tests are kept on the node; `parentBlocked`
  looks at each neighbouring parent once.

**Measured** (node, on the build machine; `tools/perf/chunk-bench.mjs`,
`tools/perf/flight-sim.mjs`; the flight sim runs the real `Terrain` and real chunk builds
with simulated time and 6 simulated workers, each with its own cache, flying 30 m above the
ground from the start area; "base" = this branch before these changes, "old main" = the
engine before the landforms; ranges are over repeated runs):

| | base | now |
|---|---|---|
| Hover at the start until all is built (≈5,450 builds), simulated s | 46.9–56.6 | 36.8–43.0 |
| Mean build during flight, ms | 46–57 | 27–36 |
| Ground under the camera at the speed's level, 40 / 150 / 400 m/s | 51 / 67–74 / 56 % | 100 / 100 / 99 % |
| 300 m ahead at that level, 150 m/s | 7–15 % | 100 % |
| Queue length during flight | 417–479 | 179–258 |
| LOD walk and queue on the main thread during 150 m/s flight, ms a frame | 8.3 | 3.3 |

At 150 m/s old main built finer than this (mean level 2.0 under the camera, queue 395); the
speed rule here builds the 4 m level there on purpose. A shorter `DWELL_S` keeps finer levels to
higher speeds but the workers no longer keep up: at 1.2 s, 150 m/s was at its (2 m) level
only 85 % of the time under the camera, and 40 m/s 53 %; at 1.6 s, 30 m/s 68 %.

No holes (nothing drawn under the camera or 300 m ahead) in any run. Walking speed (5 m/s)
keeps the 0.5 m level under the camera 100 % of the time, as before.

One chunk built alone with an empty cache (best of 6, ms, ground + plants + rocks):

| place | size | old main | base | now |
|---|---|---|---|---|
| start | 0.5 m | 40 | 50 | 48 |
| start | 1 m | 44 | 61 | 56 |
| start | 8 m | 31 | 50 | 46 |
| north | 0.5 m | 20 | 49 | 25 |
| north | 1 m | 23 | 48 | 28 |
| desert | 0.5 m | 25 | 56 | 35 |
| desert | 1 m | 29 | 62 | 41 |
| desert | 64 m | 45 | 84 | 58 |

Sea chunks (equator, coast) take 19–32 ms. So a chunk built alone in a new place is still
1.2–1.5× old main on land (the landforms
cost per column: `heightWater` 6.9 µs on land against 3.5 µs before them); in streaming,
where a worker's next chunk is next to its last, the cache takes about a third off (a
neighbourhood of chunks: 35.0 s → 23.3 s of build time). The times in `worker-smoke-warm.mjs` (the worker bundle
run in a `vm` context) are 3–5× these, because globals are slow in a `vm` context, and its
"warm" runs now hit the cache.

**Not seen on screen**: all of this was measured in node, without a browser or a GPU. Things
to look at in the browser: the switch to coarser ground when speeding up past 28 m/s (the
0.5 m level goes; it comes back below 22 m/s), and the HUD's chunk counts while flying fast.
`terrain.stats` now also has `speed` (m/s), `finestBuilt` (the finest level built at that
speed) and `workers`.

