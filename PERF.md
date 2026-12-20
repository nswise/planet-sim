# PERF: why the game felt slow, and what was changed (feel pass, part 1)

The owner's play-test of main (8-core CPU, RTX 4060 Ti 8 GB, 16 GB, Windows,
Chrome): "the game is quite slow". This round adds no game systems. It finds the
biggest costs, fixes the ones that can be fixed without changing the look, and
adds a profiler so the next play-test gives real numbers.

There was no browser or GPU here. Every figure below says whether it was
**measured** (in node, on this sandbox's CPU, with the real engine modules and
real chunks: `tools/perf/`) or **reasoned** (from the code and from how GPUs and
three.js work). Node on this sandbox is probably slower than Chrome on the
owner's PC, so read measured milliseconds as relative sizes, not as his frame
times.

## The profiler (read this first after the next play-test)

Press **F3** (the Info panel). Under the terrain lines there are three new lines:

- `perf: frame 16.7 ms (worst 40) · js 9.1 ms · gpu 7.3 ms (shadow frames 8.9, others 6.0)`:
  the average frame over the last second, the worst frame in it, the frame's own
  JavaScript, and the GPU's time for the draw (Chrome's `EXT_disjoint_timer_query_webgl2`;
  `gpu n/a` if the browser does not give it). "Shadow frames" are frames that redrew
  the sun's shadow map; the difference with "others" is the shadow pass's cost.
- `js ms: move 0.3 · terrain 2.1 · world 0.2 · ...`: milliseconds per frame for each
  system (any over 0.05 ms), averaged over the last second, in the order the frame
  runs them: move (walking physics, raycasts, collisions), terrain (streaming,
  plants, rocks, river ribbons), world (builder, placed objects, falling trees,
  props, lantern), minimap, dig, weather, fire, foot(prints), sky (light and
  sky uniforms), sound, shadow, gloam, cant, body (body, first hour, creature
  hunt hooks), creatures, render (the CPU side of `renderer.render`: scene graph,
  culling, sorting, draw calls), hud.
- `830 draws · 1900k tris · 2400 geo · 60 tex · 45 shaders · shadow 30/s · depth rev · lights 2/4 of 7`:
  `renderer.info` (draw calls, triangles, geometries, textures, shader programs),
  shadow redraws per second, the depth buffer in use (`rev` or `log`), and the
  light pool (lights in use / pool size / light markers in the scene).

In the console, `__moon.perf()` returns the same as an object (with each system's
worst frame too). Useful places to read it: standing still in a settled spot;
walking; flying fast low; from orbit; at night in a town with lanterns.

Cost of the profiler: one `performance.now()` per system per frame, no allocation
in the frame; the panel's text is made 4 times a second. Chrome rounds
`performance.now()` to 0.1 ms on normal pages, so single frames are coarse but
one-second averages are good to about 0.01 ms.

## Settings (page address, the project's existing pattern: `world.html#...`)

| Setting | Default | What it does |
|---|---|---|
| `#depth=log` | reversed float depth where supported | the old logarithmic depth buffer, drawn straight to the canvas (fallback if fix 1 shows any problem) |
| `#lights=N` | 4 | size of the point-light pool (0 to 8), fix 5 |
| `#fps=N` | 0 (display rate) | caps the frame rate, e.g. `#fps=72` on a 144 Hz monitor that the GPU cannot keep up with (a divisor of the refresh rate gives even frames) |

## What was found and changed

Ordered by expected gain. "Visible difference" is what the owner might notice.

| # | What | Why it cost | The change | Measured or expected gain | Visible difference |
|---|---|---|---|---|---|
| 1 | Logarithmic depth buffer (`renderer.js` options in main.js) | It writes `gl_FragDepth` in every fragment shader, which turns off the GPU's early depth test for the whole scene. The ground shader is huge (up to 17 photo layers, three projections, near/far/detail/micro sizes: dozens of texture reads per pixel), and with no early test it ran in full for every hidden pixel too: hills behind hills, ground under grass, trees and rocks, then thrown away. | `renderpipe.js`: reversed 32-bit float depth (three.js r187 `reversedDepthBuffer`, needs `EXT_clip_control`). The canvas's own depth buffer is 24-bit fixed point, where reversing gains nothing, so the scene is drawn into an off-screen target with a float depth buffer and 4x MSAA (as the canvas had), then copied to the screen in one full-screen pass. The target is tagged so three.js writes exactly what it writes to the canvas (sRGB-encoded 8-bit colour, blended the same way). The two "sky" shaders that pin vertices to the far plane and test depth (aurora.js, ringfall.js) put z = 0 there in reversed mode. Falls back to the old way by itself when the extension is missing; `#depth=log` forces it. | **Reasoned**, likely the largest GPU gain: the ground's fragment work drops to about one shaded layer per pixel where there was overdraw (often 1.5x to 3x from the ground, more under vegetation). Depth precision (**computed**, `depthStep` in perfmath.js, tested): reversed float keeps ~1.2e-7 of the distance at every range: 0.24 mm at 2 km, 1.2 cm at 100 km, better than the log buffer (2 mm at 2 km). Extra cost: one full-screen copy (~0.1 ms on this GPU class, reasoned) and the off-screen target (about 40 MB at 1080p). | None intended. If anything looks wrong (black screen, sky over the ground, flickering shores), try `#depth=log` and report it. Footprints' polygon offset now works (it was ignored with the log buffer). |
| 2 | Sun shadow map redrawn every frame in flight (main.js) | The comment said "every 2nd frame or immediately when moving fast", but the condition `!walking` made it every frame whenever flying. The reason was real: the world moves around the camera, and three.js only recomputes the shadow matrix when it redraws the map, so on skipped frames every shadow slid by one frame's step (8 cm at a walk, metres in flight). | `shadowcache.js`: on frames without a redraw, the last shadow matrix is moved by the camera's step since then (exact for everything that stands still; `translateAfter`, tested). The map is redrawn 30 times a second walking or flying, at once when the camera has gone 12% of the box's half-width (the box is centred ahead of you) or the sun has turned 2 mrad (1 h/s time), and on the first frames. | **Reasoned**: halves the shadow pass in flight (every frame to every 2nd); walking cost unchanged. The profiler's "shadow frames" vs "others" GPU figures show the pass's own cost. | Walking: the shadows' 30 Hz shimmer while moving (sliding by a step every other frame) is gone. Moving creatures' and falling trees' shadows still update 30 times a second, as before. |
| 3 | Walking raycasts (main.js `slideAgainstCliffWalls`, `meshFloorAndCeil`) | 4 to 6 rays a frame through `THREE.Raycaster`, which tests every triangle of every near ground chunk (a few thousand each) through several Vector3 calls per triangle. | `walkcast.js` `WalkRay`: same interface and answers, but each chunk's triangles are bucketed once (the `TriGrid` the thrown stones already use, meshcontact.js, ~0.4 ms per chunk once) and a ray only tests the buckets along its path, nearest first. main.js only swaps `new THREE.Raycaster()` for `new WalkRay()`. | **Measured** (node, 1500 frames walking at 5 m/s over real chunks): 1.4 to 1.9 ms/frame -> 0.04 to 0.07 ms/frame; 6000 of 6000 rays gave the same distance (to 1 mm) and normal as three.js. | None. |
| 4 | Minimap terrain bake (minimap.js) | Each time you moved 14% of its range (25 m at the default 180 m zoom: every 5 s at a walk, constantly in flight) and on every dig hit, it sampled ~6,000 ground heights in one go. | The bake now runs a few rows at a time in `bakeStep()`, ~1 ms a frame (main.js calls it every frame); the old picture stays until the new one is complete (about a second at a walk). | **Measured**: a 58 ms average stall (worst 194 ms) -> about 1.0 ms a frame while a bake runs (99th percentile 3 ms); finishing a bake (colours, vents, upload) 0.8 ms. | The minimap's picture refreshes about a second after the trigger instead of at once (it slides smoothly meanwhile, as before). |
| 5 | Point lights (lantern, fire, built lanterns and fire pits, Cant witchlights) | Every point light in the scene is computed for every lit pixel, near or not, on or off (the lantern at intensity 0, the two wildfire lights after the first fire). And three.js compiles a new version of every lit shader (the ground, rocks, plants, creatures, buildings) for each new number of lights: placing a lantern or casting a witchlight at a new count froze the game while Chrome turned the shaders into Direct3D ones (slow on Windows). | `lightpool.js`: every PointLight the game makes becomes a hidden marker (found by watching `Object3D.add`, so no module had to change), and a fixed pool of 4 point lights takes the place of the nearest lit markers each frame (same colour, intensity, range and decay), fading over 0.35 s when the nearest set changes. The light count never changes, so nothing is recompiled. `#lights=N` sets the pool. | **Reasoned**: no more shader-compile freezes from lights (they can be hundreds of ms on Windows), and a bounded per-pixel cost in a lit town at night. In an empty world before the first fire it is 3 more (unused, zero-intensity) lights than before: a few percent of the ground shader's cost. | Only when more than 4 lights are lit near you: the farther ones stop lighting the ground (their flames still glow). Raise `#lights=` if a town at night needs more. |
| 6 | Plants and rocks rebuilding their instance lists (plants.js, rocks.js) | Each change of the shown chunks rebuilt all plant lists (at most every 60 ms) and all rock lists (every 120 ms). While chunks stream in (all the time when you move) that was up to 16 + 8 rebuilds a second. | `perfmath.js` `nearSig` / `rebuildDue`: a change among chunks within 120 m (plants) / 160 m (rocks) of you, a move of 4.5 / 6 m, or an asked-for rebuild still rebuilds as before; a change only farther away waits up to 450 / 500 ms, so one rebuild covers many arrivals. | **Measured** (25 s walking at 5 m/s on a 60 frames/s game clock): one rebuild costs 9 ms (plants, worst 35) and 7 ms (rocks, worst 29); plants rebuilt 48 times instead of 66, rocks 56 instead of 61 (the old rule counted on the same walk). Most of what is left comes from walking itself (every 4.5 / 6 m, for the near/far model swap) and from the fine chunks that keep arriving round you. | Trees' far cards and boulders on a newly arrived far chunk appear up to half a second later. Near plants and rocks: unchanged. |
| 7 | The octree walk in terrain streaming (lod.js `update`) | The whole chunk octree was walked every frame (strings for keys, sets, distance tests: ~2.5 ms a frame in node), even standing still. | The walk is skipped on frames where nothing it depends on changed: no chunk built, dropped or dug since the last walk, the camera within 0.25 m of the last walk, the same finest level, and never more than 3 frames in a row. Those frames only move the shown chunks with the camera (and run plants, rocks, ribbons and the worker queue). The walk counts its own steps for its "used" and "forced split" marks, so those keep their meaning. | **Measured** walking at 5 m/s while chunks stream in: 52% of frames skip the walk; terrain streaming median 4.6 -> 3.5 ms/frame (same run otherwise). Standing still in a settled area: 3 frames in 4 skip it (reasoned from the rule). Flying: no change (the camera moves more than 0.25 m a frame). | None (a new chunk can show one frame later). |
| 8 | Hidden tab | requestAnimationFrame already stops in a hidden tab, and is held to the display's refresh, so the game never drew at an unbounded rate. But each finished chunk at once started the next in the workers' queue, so up to 8 cores kept building ground nobody could see. | `pagecare.js`: the terrain is told when the page is hidden (lod.js starts no new chunk) and when it is back. `#fps=N` adds an optional cap. | **Reasoned**: no CPU use from chunk building in a hidden tab once the chunks in flight finish. | None. |
| 9 | three.js's per-frame matrix pass (inside `renderer.render`) | Every object's matrix is recomputed every frame, hidden ones included; 785 of the 1886 chunk groups are cached but hidden, and each chunk mesh recomposed an identity matrix of its own. | lod.js: the chunk root skips hidden groups (they are updated again when shown, which is when lod.js sets their place); chunk meshes have `matrixAutoUpdate = false` (their group carries the place). Nothing reads a hidden chunk's matrix (all raycasts take shown chunks only). | **Measured**: `scene.updateMatrixWorld` 3.3-3.5 -> 1.9 ms/frame (node, 4076 objects). | None. |

### Bench numbers (node, this sandbox, `tools/perf/bench.mjs`)

Ground built round the default start (riverside, 28 N 16 W): 1231 chunks shown,
2.74 M ground and water triangles in the shown set, 28,800 plant and rock
instances, 4079 objects in the scene graph (1886 chunk groups, 785 of them cached
but hidden). Then 1500 frames walking north at 5 m/s with chunks arriving as
from the workers (0.5 a frame).

| Per frame, page thread | Before | After |
|---|---|---|
| terrain streaming (`terrain.update`), median | 4.6 ms (1.5 of it ribbons still building) | 3.5 ms (same conditions); 2.8 ms with the ribbons finished, 95th percentile 11.8 -> 7.9 ms |
| river ribbons, first ~28 s after a map loads | 1.5-2.1 ms | same (see "not changed"), then 0.13 ms |
| walking raycasts | 1.4-1.9 ms | 0.04-0.07 ms |
| minimap, a frame that rebakes | 58 ms (worst 194) | ~1 ms a frame for ~1 s |
| plants / rocks rebuilds in a 25 s walk | 66 / 61 (9 / 7 ms each) | 48 / 56 |
| `scene.updateMatrixWorld` (three.js, inside render) | 3.3-3.5 ms | 1.9 ms |
| taking in a finished chunk (geometry, plants, rocks) | 0.16 ms each | same |

The figures marked "game clock" ran the engine on a simulated 60 frames/s clock
(`performance.now` advancing 16.7 ms a frame) so that its own time-based gates
behave as in the game, while the measurements used the real clock. (Under that
clock the ribbons' 1.5 ms budget never runs out, so they all build in one long
first frame: that frame is the "worst" in the raw output and is not a real stall.)

`tools/perf/smoke-main.mjs` runs main.js's own frame loop in node (stand-in
renderer, in-process workers) through loading, walking with the lantern lit and
flying up, in both depth modes: no errors, 2 draws a frame in `rev` mode (scene +
copy) and 1 in `log`, the shadow map redrawn ~30 times a second walking and
flying (15 at `#fps=30`), the lantern taken by the light pool, and the F3 lines
present. It cannot show the picture.

Chunk building in the workers (`/home/claude/scripts/worker-smoke.mjs`): 100 to
1200 ms per chunk of ~2000 vertices; the first chunk at a new place is the
slowest. 6 workers on this 4-core sandbox, `min(8, cores - 2)` on the owner's PC
(8 workers if Chrome reports 16 logical cores).

## Found but not changed (next candidates)

- **Draw calls** (reasoned): each shown chunk is its own mesh (ground, and water
  where there is some): ~1100-1250 shown chunks, of which perhaps a third are in
  view, plus plants, rocks, ribbons, creatures, buildings, and the shadow pass
  again. three.js spends several microseconds of CPU per draw, so the `render`
  system in the profiler may well be the biggest JavaScript cost. If it is, the
  next lever is merging far chunks (e.g. `BatchedMesh` per level) or fewer, larger
  far chunks. This changes the streaming code (VOXEL/STREAM owners).
- **Plants and rocks rebuilds** (measured 9 and 7 ms each, worst 35 and 29):
  still a hitch about twice a second while walking. Each rebuild walks every plant
  and rock of every shown chunk, far ones included, though only the near ones'
  model/card choice changes with a few metres of walking. Keeping the far chunks'
  part of the lists between rebuilds (or rebuilding over several frames into a
  second set of buffers) would remove most of it. A larger change in plants.js
  and rocks.js than this round allowed.
- **River ribbons** (measured): build the far ribbons for the whole moon at
  1.5 ms a frame for the first ~28 s after a map loads (162 tiles), then cost
  0.13 ms. A smaller budget would spread it over longer.
- **Cant** (not touched, another builder's area): each witchlight orb made a new
  PointLight; with the light pool this no longer recompiles shaders. Each cast also
  makes new materials (`new THREE.MeshBasicMaterial` per pulse and orb), which
  compiles a program the first time each kind is seen; worth sharing materials there.
- **Pixel ratio**: capped at 1.5 already; on a 1.25 or 1.5 Windows display scale
  the frame has 1.56x or 2.25x the pixels of 1.0. Not changed (look).
- **Creatures** (reasoned from the code): skinned meshes with distance LOD
  (hidden beyond 125 m, shadows within 46 m, half-rate animation beyond 36 m);
  fine unless the profiler says otherwise.

## Files

New: `src/engine/perf.js` (profiler), `src/engine/perfmath.js` (pure maths, tested),
`src/engine/renderpipe.js`, `src/engine/shadowcache.js`, `src/engine/walkcast.js`,
`src/engine/lightpool.js`, `src/engine/pagecare.js`, `tests/perf.test.mjs`,
`tools/perf/` (node benches: `bench.mjs`, `bench-minimap.mjs`, `bench-ribbons.mjs`,
`stubs.mjs`; build and run lines at the top of each).

Changed outside them, each in a marked `PERF hook` line or block: main.js
(imports; renderer options; light pool; shadow cache; `WalkRay`; profiler laps
after each system; the light pool and shadow redraw before the draw; the render
call; the minimap's bake step; the F3 panel line; `__moon.perf`), lod.js
(`paused`, the lazy walk, the chunk root's matrix pass, chunk meshes'
`matrixAutoUpdate`), digging2.js (its ground aim uses `WalkRay`), minimap.js (progressive bake), plants.js and rocks.js
(rebuild timing), aurora.js and ringfall.js (far-plane z in reversed mode).
`tools/perf/` also holds `three-shim.mjs` and `smoke-main.mjs` (the node run of
main.js).
