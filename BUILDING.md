# Building, gathering and crafting (Creative / Survival)

## Modes
- **Creative** (the default): building, crafting and throwing are free, as before.
  `#kit=all` still grants every tool.
- **Survival**: what you build and craft comes out of your pack (I).
- The mode switch is in the World Builder drawer (B) and the pack drawer (I).
  The mode is saved per planet (`planet-sim-mode-<fp>`).

## Building costs (Survival)
- Each prefab, modular piece and blueprint costs pack materials. The cost is
  its solid volume times real-ish densities (`src/engine/buildcost.js`).
- Built-in pieces are measured from their real geometry (boxes, cylinders and
  roof boards) by `node tools/measure-prefabs.mjs`. That script writes
  `buildcost.table.js`, and the tests fail if the table goes stale.
- Composite buildings and saved blueprints cost the sum of their parts
  (each part × scale³).
- GLB props (`assets/props/registry.json`) cost their collider volume.
  A rule by name says what they are made of and how much of the box is solid.
- Each palette button shows the cost on a small line. Its tooltip shows each
  material, what you have, and what you are short of. Pieces you can't
  afford are greyed out. Placing one you can't afford is refused, and the
  status line says what is missing.
- Place takes the materials. Delete (X) gives back 80 %, undo (Ctrl+Z)
  gives back 100 %, and Clear all gives back 80 %. What each placed piece
  paid is saved per planet (`planet-sim-receipts-<fp>`). Pieces placed in
  Creative give nothing back.

| material | density kg/m³ | paid with (pack items, in order) |
|---|---|---|
| timber | 550 | timber |
| stone | 2,600 | loose stones (`* stones`), then any rubble |
| dark stone | 2,600 | obsidian, basalt, any rubble |
| slate | 2,750 | slate, schist/shale, sandstone/limestone rubble |
| mortar/daub (earth) | 1,700 | clay, sand, ash, soil, gravel |
| iron fittings | 7,850 | iron, steel (worked metal, from the workbench) |
| glass | 2,500 | glass, tidal crystal, gold-bearing quartz |
| crystal (rune glow) | 2,650 | gloamstone, tidal crystal, gold-bearing quartz, glass |

- How each look splits into materials is set in `LOOKS` in `buildcost.js`.
  For example, ashlar is 75 % stone and 25 % mortar, and plaster is
  wattle-and-daub, mostly clay.
- `ADJUST` corrects solid blocks drawn as boxes (a foundation is about half
  rubble core) and fittings drawn too thick.
- To make everything cheaper or dearer, change `COST_SCALE` (1 = real figures).

Some measured costs:

| piece | cost |
|---|---|
| Stone Foundation | 40 t stone · 8.8 t mortar |
| Gothic Stone Wall | 12 t stone · 2.7 t mortar |
| Timber Wall | 3.9 t daub · 1.9 t stone · 970 kg timber |
| Slate Roof | 1.3 t slate · 619 kg timber |
| Wooden Crate | 218 kg timber |
| Timber Footbridge | 3.5 t timber |
| Gothic Cottage | 56 t stone · 24 t mortar · 4.0 t timber · 1.3 t slate · iron, glass |
| Stone Watchtower | 157 t stone · 43 t mortar · 2.5 t timber · iron |
| Stone Fire Pit | 733 kg stone |

## Gathering
- **Bucking**: in dig mode (V), aim at a settled fallen trunk with the
  Woodcutter Axe (or the Earth Rite) and hold left mouse or F. The log is
  cut into 3 m lengths in real time. Each cut takes about 90 s on a 30 cm
  section, scaling with the area of the section, so a 30 cm, 15 m oak takes
  about 4 min to buck against 10 min to fell (`harvestmath.js`).
- When bucking ends, the log is gone and the stump stays. The tree stays
  felled across reloads (fallingtrees.js felled zones).
- A tree felled with the axe already paid out its stem logs, so bucking it
  gives the limb wood (15 % of the stem's mass for conifers, 30 % for
  broadleaves). A tree felled by the Cant gives the whole tree.
- **Stones**: E picks up what you look at (when no door is in reach; doors keep
  E first). That can be a loose stone or a pebble patch on the ground (not
  ore outcrops), or a thrown stone lying in the world. Its real mass goes
  into the pack as `<rock> stones`. Stones over 23 kg can't be lifted (the
  NIOSH one-person lifting limit).
- A stone's mass is an ellipsoid, size × 0.75 size × size, 90 % full, times the
  density of its rock. A 20 cm granite stone is about 7.6 kg.
- Picked-up rocks stay gone, saved per planet (`planet-sim-picked-<fp>`).
- **Throwing (T)**: in Survival, T throws only if the pack holds a stone, and
  one stone's mass (0.72 kg) is taken. Pick the stone up again to get it back.
  Creative throws are unlimited.

## Crafting (pack drawer, I)
- Inputs are taken when a job starts. Cancel gives them all back. The product
  is given when the job is done.
- Jobs run in real time, with a progress bar. The job in hand is saved per
  planet (`planet-sim-craft-<fp>`) and products live in the pack.
- 🔥 jobs (hot work) only progress within 6 m of a placed fire pit or hearth.
  They also burn fuel, counted as charcoal: coal 1, air-dry peat 0.45,
  timber 0.2 (an earth kiln makes 15–25 % charcoal).
- Creative: free and at once.

| recipe | in | time |
|---|---|---|
| Smelt iron (bloomery) → 1 kg iron | 5 kg iron ore + 6 kg fuel 🔥 | 120 min |
| Steel → 1 kg | 1.2 kg iron + 3 fuel 🔥 | 60 min |
| Forest glass → 1 kg | 0.6 kg sand + 60 kg timber (for the ash) + 4 fuel 🔥 | 90 min |
| Stone Pickaxe | 3 kg stone + 1.5 kg timber | 20 min |
| Iron Pickaxe | 2.5 kg iron + 1.5 kg timber + 2 fuel 🔥 | 60 min |
| Steel Pick | 2.5 kg steel + 1.5 kg timber + 2 fuel 🔥 | 75 min |
| Star-iron Pick | 3 kg star-iron + 1.5 kg timber + 3 fuel 🔥 | 90 min |
| Orichalcum-edged Pick | 2.2 kg steel + 0.6 kg orichalcum + 1.5 kg timber + 3 fuel 🔥 | 120 min |
| Woodcutter Axe | 1.5 kg iron + 1 kg timber + 1.5 fuel 🔥 | 45 min |
| Iron Shovel | 2 kg iron + 1.2 kg timber + 1.5 fuel 🔥 | 40 min |
| Warded Gauntlets | 1.5 kg iron + 0.2 kg drowned silver + 1 fuel 🔥 | 90 min |
| Gloam Lens | 0.3 kg glass + 0.2 kg tidal crystal + 0.2 kg iron + 1 fuel 🔥 | 60 min |
| Orichalcum Focus | 0.5 kg orichalcum + 0.2 kg timber + 1 fuel 🔥 | 40 min |
| Star-Iron Focus | 0.6 kg star-iron + 1.5 fuel 🔥 | 45 min |
| Gloamstone Focus | 0.5 kg gloamstone (needs Warded Gauntlets) | 60 min |
| Blood Amber Focus | 0.3 kg blood amber | 25 min |
| Drowned Silver Focus | 0.8 kg drowned silver + 1 fuel 🔥 | 40 min |

- The Ore Focuses (CANT.md) are pack items. In Survival, a Verse whose focus
  you have not crafted is spoken without it, with a toast saying so.
- `survival.crafter` and `setCraftSpeedMultiplier(x)` (crafting.js) are there
  for spells and testing.

## Hooks
- `src/engine/main.js` has three marked lines:
  - the import;
  - `const survival = installSurvival({...})`, right after the Cant is made,
    together with `window.__survival = survival`;
  - `else survival.pickup(pos, F)` on E when no door is in reach.
- Everything else wraps methods on the existing instances:
  - worldObjects: place, remove, undo, clearAll;
  - dig: step, stepFell, renderDrawer;
  - fallingTrees: fellTree, clear;
  - props: throwStone;
  - cant: castActive.
- The UI (mode switches, palette cost lines, workbench, pickup prompt) is
  added from survival.js and harvest.js. No HTML or CSS file was changed.
- Files: `survival.js`, `buildcost.js` (+ the generated `buildcost.table.js`),
  `crafting.js`, `harvest.js`, `harvestmath.js`, `tools/measure-prefabs.mjs`,
  `tests/survival.test.mjs`.
