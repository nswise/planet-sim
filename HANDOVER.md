# Handover: planet simulator (for Google Antigravity)

Written 2026-12-17 by the Claude coordinator, which is pausing while its weekly quota refills. Read this whole file before changing anything. Then read `PACK.md` and the per-area notes in `HANDOVER-NOTES/` (each specialist wrote one when it stopped; a missing note means that specialist stopped before writing it).

> **New (2026-12-17, Claude):** the physics, tidal heat, weather, 0.5 m voxels and landforms
> (rivers seen from afar, deltas, coasts, relief, deserts, glaciers) are on the branch
> `claude/unigine-design-port`. Read `HANDOVER-NOTES/claude-design-port.md` before
> touching `planet.js`, `lod.js`, `main.js` or `src/engine/landforms/`. It has not been
> built or seen on screen yet: please build and screenshot it first.

## 1. Who you are working for

- **Owner:** the owner is not a programmer. They want to make an RPG, and this simulator will become its world.
  - Explain results plainly, with pictures (screenshots), not code talk.
- **Standing instruction from the owner:** "Do not ask me for anything, for any confirmation, just implement."
  - Make sensible choices yourself and report what you did.
- **Free resources:** free/CC0 resources (Poly Haven, ambientCG, and similar) may be downloaded without asking.
  - Credit each one in `CREDITS.md`.
- **What not to copy:** never copy assets, textures, names or the look of existing games. Skyrim texture packs were already refused for this reason.
- **Licensing:** the game is freeware, not sold. Non-commercial licences with credit are acceptable; CC0 is preferred.
- **Realism matters to the owner.**
  - Water must never run uphill in any seed. This is solved by construction in commit `de7e1d6`; keep it that way.
  - Trees follow real growth forms: crowded forest trees are tall and narrow with bare self-pruned trunks; open-grown trees are wide and branch low.
  - Bare-hand digging is slow. Faster digging will come later from tools and magic.
- **Recent complaints still being fixed:**
  - "Bland", especially up close.
  - Trees and plants looked crude ("Thomson T07").
  - Black hatching in shadows.
  - No boulders, rocks or gravel.
  - Missing caves, arches and overhangs.

## 2. What the project is

A browser planet simulator: a voxel-based, seed-generated, full-size moon with plates, erosion, rivers, climate, weather, flora and a ringed giant planet in the sky. It is written in plain JavaScript with three.js (WebGL2) and bundled with esbuild. There is no server, and pages open straight from disk (`file://`).

| Path | What it is |
|---|---|
| `world.html` + `build/world.js` | **The current engine** (full-size moon, streamed chunks). Work here. |
| `index.html` + `build/planet.js` | The old small-scale prototype. Leave it alone unless asked. |
| `src/engine/` | All current engine code. |
| `src/environment.js`, `src/climate.js` | Shared physical constants (radius, gravity, day length, giant, tides…). |
| `assets/flora/`, `assets/rocks/`, `assets/textures/` | 3D models and textures. `assets/flora/registry.json` lists tree species. |
| `tools/blender/` | Python scripts run inside Blender to make trees and rocks. Previews are in `tools/blender/previews/`. |
| `tools/qa/` | QA probes (terrain checks, forest finder, browser probe). |
| `tools/cdpshot.mjs` | Headless screenshot tool (see §4). |
| `PACK.md` | **The reference design**, including locked numbers and the gaps-and-owners table. Its numbers win. |
| `ENGINE.md`, `VOXEL.md`, `LANDFORMS.md`, `WEATHER.md`, `FRESHWATER.md`, `MARINE.md`, `ROCKS.md`, `ASSETS.md` | Per-area design docs and checklists. |
| `CREDITS.md` | Credit for every downloaded resource. Keep it complete. |

### Locked physics (from `PACK.md`; already in `src/environment.js`)

- **The moon:** radius 3,390 km; gravity 7.8 m/s².
- **The giant:** Saturn-mass, ringed, at 355,000 km, about 18.9° across in the sky; rings tilted 12°.
- **Day and eclipses:** the solar day is 60.35 h. An eclipse of about 3.1 h happens every cycle.
- **Tides and heat:** ocean tide about 3 m; tidal heat about 2 W/m².
- **Night light:** giant-lit nights are about 1,350 lux on the Watched Hemisphere, which is centred on +X; the Far Side has pitch-black nights.

Declared departures from the pack:
1. Seasons are kept (`TILT_DEG` 26.7), because the owner asked for monsoons.
2. The map is 256² per cube face, not 4096².
3. LOD seams use skirts, not Transvoxel, for now.
4. The finest voxel is 1 m, not 0.5 m.

## 3. Build and run

```powershell
cd C:\Users\lione\Downloads\Game\planet-sim
npm run build:world
```
- **What `npm run build:world` does:** it bundles the worker, then the main engine, then packs flora (`tools/pack-flora.mjs`, which writes about 65 MB to `build/flora/`). It takes about a minute.
- **For the owner:** they double-click **`Play World.bat`**, which builds and then opens `world.html`.
- **Address options** (after `#` in the URL):
  - `seed=Talveno` (the default world);
  - `lat`, `lon` (degrees), `alt` (metres above ground), `yaw`, `pitch`;
  - `hour` (0–60.35); `walk=1`; `lazy=1` (don't stream the whole map first); `workers=0`.
  - Local noon is `hour = (180 - lon) / 360 * 60.35`.
- **Controls:**
  - Click to look around; **WASD** to move; **Space** up or jump; **C** down; **Shift** faster.
  - Mouse wheel changes flying speed; **G** switches between flying and walking; **Esc** releases the mouse.
- **World-map cache:** the world map is cached in IndexedDB. Bump `MAP_VERSION` in `src/engine/mapcache.js` whenever the map generation (`tectonics.js`) or the radius changes, or players will see the old map.

## 4. Testing: always look at the result

Take screenshots headlessly, using Edge with SwiftShader:
```powershell
node tools\cdpshot.mjs "file:///C:/Users/lione/Downloads/Game/planet-sim/world.html#seed=Talveno&lazy=1&lat=12&lon=40&alt=2&pitch=-5&hour=30" C:\full\path\out.png 240 1400 850
```
- **Arguments:** URL, output path (must be a full path), seconds to wait, then width and height.
- **What it prints:** the on-screen HUD text and any page exceptions.
- **Optional probe:** setting the environment variable `PROBE` to a JS expression evaluates it in the page.
- **Live state:** `window.__moon` exposes the engine state.
- **Finding a spot:** `tools/qa/find-forest.js` finds forest locations; `tools/qa/run.mjs` runs the QA checks.

**Check every change from three heights:**
- orbit (`alt` ≈ 3,000,000);
- flying (`alt` ≈ 500–2,000);
- walking (`alt=2`, `walk=1`).

Problems usually show at only one of these.

## 5. How the work was organised

- **One coordinator, several specialists:** each specialist owned an area and its files. All work is on branch `main` in this one folder; there are no worktrees.
- **Committing:** commit only the files you changed, with `git add <files>`, never `git add -A`. Write clear commit messages.
- **Areas:**

| Area | Main files |
|---|---|
| voxel | `chunkgen.js`, `mesher.js`, `lod.js`, `cubesphere.js`, `edits.js`, `field.js`, `worker.js`, `VOXEL.md` |
| landforms | `tectonics.js`, `planet.js`, `caves.js`, `minerals.js`, `mapcache.js`, `LANDFORMS.md`, `FRESHWATER.md` |
| look | `materials.js`, `ground.js`, `sky.js`, shadow/light set-up in `main.js` |
| plants | `plants.js`, `placement.js`, `foliage.js`, `floraAssets.js`, `MARINE.md` |
| rocks | `rocks.js`, `rockplace.js`, `ROCKS.md`, `tools/pack-rocks.mjs` |
| blender | `tools/blender/`, `assets/flora/`, `assets/rocks/`, `ASSETS.md` |
| sky + weather | `weather.js`, `weatherhook.js`, `clouds.js`, `precip.js`, `seasons.js`, `giant.js`, `aurora.js`, `tides.js`, `events.js`, `WEATHER.md` |
| qa | `tools/qa/`, `QA.md` |

- **The pack's working rules (keep them):**
  - Agree interfaces before code.
  - No toy demos: everything works on the real full-size sphere.
  - Flag any flat-world assumption.
  - Fauna is out of scope for now.
  - Every feature must be able to appear in a seeded world.

## 6. State on 2026-12-17

### Committed (`git log`)

| Commit | What it saved |
|---|---|
| `0bc5f12` | The engine: plates, erosion, rivers, hazards |
| `bda2266` | Volcanoes, waterfalls and rapids, rock layers, deltas, springs |
| `2f09b32` | Seasons, a global weather model, clouds, rain and snow |
| `3c0df81` | Glaciers: U-shaped valleys, cirques, fjords |
| `977182e` | Look: rock and grass materials, shadows, aerial perspective, sky |
| `b01ba66` | Plants: forests by climate, banks, sea plants, ground cover |
| `de7e1d6` | Rivers can never run uphill |
| `6ce1a20` | Plants: Blender trees loaded through `assets/flora/registry.json` |
| `d12f7ca` | Blender trees: oak and Norway spruce, two growth forms each, LODs and impostors |
| `4233d92` | Blender trees: 14 more species (first version) |
| `73521c0` | Look: clean soft shadows, rich ground by soil and rock, the pack's light (check these against items 2–3 below) |
| `ad6b8ac` | This handover, `PACK.md`, the pack's physics constants, `Play World.bat`, `tools/cdpshot.mjs` |

### Uncommitted work in the folder at handover

This work was not committed when this file was written; the specialists were told to commit what works before stopping. Run `git status` first.
- **New engine files:** `aurora.js`, `caves.js`, `cubesphere.js`, `edits.js`, `events.js`, `field.js`, `giant.js`, `mesher.js`, `minerals.js`, `rockplace.js`, `rocks.js`, `sky.js`, `tides.js`, `water.js`.
- **New docs:** `PACK.md`, `ROCKS.md`, `VOXEL.md`.
- **New assets and tools:** `assets/flora/fir/`, `assets/textures/rocks/`, `tools/qa/`, `tools/pack-rocks.mjs`.
- **Tree species:** all 16 previewed species are committed (`tools/blender/previews/`), but the 14 newest are a first version, and the plants code may not load all of them yet.
- **Coordinator edits still uncommitted** (they sit in files that also hold specialists' work):
  - `src/engine/chunkgen.js`: water skirts once voxels are 16 m or more.
  - `src/engine/materials.js`: far water fades to opaque; the block is marked "(coordinator)".
  - `src/engine/lod.js`: big chunks split from farther away (`splitAt`).
  - `src/engine/mapcache.js`: `MAP_VERSION` 7.

  Keep them.

**First step for you:**
1. Run `npm run build:world`.
2. Take one orbit, one flying and one walking screenshot.
3. If it works, commit the remaining files as a snapshot ("Handover snapshot: work in progress from the specialists") so nothing is lost.
4. If the build fails, find the broken file with `git diff` and fix it, or set that piece aside.

### Known problems, in priority order (what the owner sees)

1. **Trees and plants up close.**
   - The Blender trees exist, but the oak crown is thin and see-through; it needs denser, clumped foliage.
   - Save and wire the 14 remaining species.
   - Grass and undergrowth must look natural at eye level.
2. **Shadows.**
   - Black hatching or stripes come from foliage shadows: `PCFShadowMap`, a 2048 map, bias -0.0002 in `src/engine/main.js`.
   - Wanted: soft, clean shadows and readable forest interiors (not pitch black).
   - Leaves should cast shadows from the filled `*_leaf_s.png` masks.
3. **Blandness of the ground.**
   - Wanted: more variety in the ground material (soil, litter, moss, pebbles, wet and dry), and rocks, boulders, scree and gravel placed by slope and geology (`rocks.js`, `rockplace.js`).
4. **Caves, arches, overhangs** (`caves.js`): finish them, check they appear in seeds, and keep them walkable.
5. **Orbit view:**
   - Faint dotted seam lines remain between LOD levels.
   - Pink streaks on volcanoes.
   - Real fix: crack-free LOD (Transvoxel or dual contouring) in the voxel area.
6. **Then the gaps table in `PACK.md`** (each row has an owner):
   - Tidal-heat map, vents and quake maps.
   - Minerals with a `MineralId`.
   - Gothic landforms: basalt columns, obsidian ridges, slate cliffs, ash steppes, peat bogs.
   - Digging (`ModifyTerrain`) with saved edits.
   - The giant's storms and lightning; blood-eclipses; amber/crimson auroras.
   - Per-hemisphere night exposure; tides with bay resonance.
   - Wind bending of plants; pale bioluminescence at night.
   - Underwater look; the dark medieval palette.
   - `HabitatQuery` for future fauna.

## 7. Practical notes and traps

- **Blender:** Blender 5.3 is at `E:\Blender\blender.exe`. Run it headless:
  ```
  E:\Blender\blender.exe -b --factory-startup --python tools\blender\<script>.py
  ```
  See `tools/blender/README.md`. Poly Haven CC0 models and textures may be used; credit them.
- **Sphere, not plane:** everything sits on a sphere of 3,390 km. Positions use a floating origin and the depth buffer is logarithmic. "Up" is the normalised position vector, never +Y.
- **Headless rendering:** SwiftShader is slow. Wait 120–240 s per screenshot, and use `lazy=1`.
- **Output size:** `build/flora/` is large, about 65 MB. Don't commit the `build/` output.
- **Shared files:** some files are touched by several areas (`main.js`, `materials.js`, `lod.js`, `chunkgen.js`). Read the current file before editing, and keep the other areas' blocks.
- **The old engine:** `index.html` still exists, but new work goes into `world.html`.

## 8. Handing back to Claude

When Claude returns, it will read `git log` and this file. Please:
- keep commits small and clearly described;
- update §6 here, or add `HANDOVER-NOTES/antigravity.md`, with what you did, what is half-done, and what you would do next.
