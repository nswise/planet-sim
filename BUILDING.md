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

## Modular building
Snap-together pieces in five tiers: build a hut, a hall, a tower or a wall line
piece by piece. In Survival each piece is paid from the pack like any other
World Builder piece (the costs above), must be held up by something, and drops
what it held when it is taken away.

### Using it (World Builder, B → Modular)
- The Modular tab shows the old pieces and the 21 modular pieces of the chosen
  **tier**. The tier row above the palette switches the tier (the selected piece
  follows). Each button shows its cost, as before.
- **Snapping**: the ghost snaps to the nearest free socket of a placed piece
  within 2.6 m of where you aim. Snapped pieces turn in 90° steps (fences,
  palisades and gates 45°), the one nearest the yaw you ask for: Q / E turn
  15°, Shift+Q / Shift+E 45°, the wheel 15°. A floor or roof laid on a wall top
  goes to the side you stand on (it builds over your head).
- **Free placement** as before: R (or the Snap button) turns snapping off; roofs
  placed free turn in 45° steps.
- **Ghost colours**: green free, blue snapped, gold "upgrade", amber "would not
  stand in Survival" (Creative only), red blocked (the place is taken, or
  nothing holds it up in Survival). The line under the tier row says why and
  shows the piece's support.
- F / left click places, X / right click takes down, Ctrl+Z undoes (as before).
  Doors, shutters and gates open and close with E like the old doorway.
- **Upgrading**: pick a higher tier and place the same piece on a placed one (the
  ghost turns gold), or aim at a piece and press **Upgrade aimed piece** (one
  tier up). The piece is swapped in place (same id, same place in the undo
  order). In Survival you pay the difference: the old piece's materials come
  back in full and the new cost is taken, so what the tiers share is reused;
  if the pack falls short nothing changes. No downgrades.
- **Repairing**: structures take no damage in the game yet, so there is nothing to
  repair (no damage system was added).

### The module and the sockets
- **4 m bays, 3 m storeys.** The old foundation, walls and roof are already 4 m
  wide and 3 m high, so the new pieces snap onto old ones; 4 m is also close to
  the traditional timber-frame bay (~16 ft, 4.9 m) and a comfortable joist span.
  A foundation's deck is 0.5 m above its base; a floor's top is at the wall top.
- Roofs rise 3 m over a bay (36.9°; slate wants 25° or more, old roofs are
  30–50°); stairs rise 3 m over 4 m (12 steps of 25 × 33 cm); ramps 1.5 m over
  4 m (20.6°).
- Each piece has sockets in its own frame (`src/engine/modular.js` PIECES):
  slab edges (`fe`), slab corners (`fv`) and middles (`fc`); wall bottoms, tops and
  ends (`wb`, `wt`, `ws`); pillar bottoms and tops (`pb`, `pt`); beam ends (`be`);
  stair and ramp edges; roof eaves, ridges and sides (`re`, `rr`, `rs`, `pk`);
  gable bottoms (`gb`); fence-line ends and bottoms (`ls`, `lb`); door and
  window openings (`do`, `wo`). `PAIRS` says which sockets join and how support
  passes through the join.

| piece | sits on |
|---|---|
| Foundation (square, 4 × 4 m), Triangle foundation (4 m sides) | the ground (base within 1.25 m of it), or the edge of another foundation |
| Floor | wall or beam tops, pillar tops (corners), another floor's edge |
| Wall, Half wall, Doorway, Window wall | a foundation or floor edge, or the top of a wall |
| Door, Shutters | a doorway / window wall's opening |
| Pillar | a foundation or floor corner, the ground, another pillar |
| Beam | pillar tops (floors and roofs can rest on it like a wall top) |
| Stairs (3 m), Ramp (1.5 m) | a foundation or floor middle, a slab edge, the ground; ramps chain |
| Roof slope, Roof corner (hip), Roof ridge (one-bay peak) | wall or beam tops; slopes join at the ridge and side by side |
| Half gable (4 × 3 m), Gable end (4 × 1.5 m) | a wall top, under a slope's side or a ridge's end |
| Fence, Palisade, Gate | the ground (they follow it), each other's ends, a slab edge |

### Tiers
Looks are the World Builder's own materials, so they are measured and priced
like every other piece (`tools/measure-prefabs.mjs`, `buildcost.js`).

| tier | walls | roof | wall t | vert | span | walls stack | floors reach past a wall |
|---|---|---|---|---|---|---|---|
| Wattle-and-daub | woven panels daubed with clay in a timber frame, on stone piers | timber shingle | 0.20 m | 0.20 | 0.40 | 4 | 1 bay |
| Timber | 50 mm boards on a timber frame | timber shingle | 0.16 m | 0.12 | 0.30 | 8 | 2 bays |
| Iron-bound timber | boards with iron bands (~6 mm) | slate | 0.18 m | 0.08 | 0.22 | 12 | 3 bays |
| Stone (ashlar) | dressed stone on a dark plinth | slate | 0.45 m | 0.04 | 0.18 | 24 | 5 bays |
| Founder (rune-stone) | dark stone keyed with gloamstone runes that glow | dark stone slabs | 0.50 m | 0.02 | 0.10 | 49 | 9 bays |

The Founder tier is the dead Founders' own way of building (LORE.md): it is paid
in dark stone (obsidian, basalt) and a little gloamstone for the runes.

### Support (Survival)
- Every placed piece has a support value from 0 to 1 (`modular.js` ModGraph).
  Pieces standing on the ground are 1; so is every old, pre-modular piece, so old
  saves never fall.
- Support flows **up** through carrying joins (a wall on a foundation edge, a floor
  on a wall top, a roof eave on a wall), losing the receiving piece's tier `vert`,
  and **sideways** through side-by-side joins (floor to floor, roof to roof,
  foundation to foundation, wall end to wall end), losing its `span`. Doors and
  shutters take their opening's support. What rests on a piece never holds it up.
- A piece needs support above 0 to be placed. `vert` and `span` are game numbers,
  not measurements (one marked table, `TIERS` in `modular.js`); they make weaker
  tiers stand lower and reach less far: timber spans less than stone.
- **Taking a piece away** (X, right click, undo) recomputes support: every piece
  that loses it falls as debris (each rides a `bodies.js` physics body with the
  piece's own mesh, then crumbles away after a few seconds; up to 24 at once),
  and half of its materials come back to the pack as salvage (`SALVAGE`). The
  piece you took down itself refunds as before (80 %, undo 100 %).
- A foundation snapped out over a drop (its base more than 1.25 m above the
  ground) hangs off its neighbour, loses `span`, and falls with it.

### Creative
Free, as all building is in Creative. Support is not required (a piece that
would not stand in Survival shows amber and can still be placed), nothing
collapses, upgrades are free and keep whatever the piece paid before. Pieces
placed unsupported in Creative stay up after switching to Survival: only pieces
that lose their support because of a removal fall.

### Shelter
Under a modular roof or floor, the body's shelter (`body.js`, wind, wetting,
the Heard's exposure) is the room's enclosure (`modular.js` roomShelter): eight
level rays at chest height look for walls within 16 m, one ray up for cover.
A roof alone gives 0.5 (dry: `bodymath.js` treats shelter ≥ 0.5 as out of the
rain; half the wind), a closed room 1 (a doorway counts 0.75 of a wall, a window
0.9, a half wall 0.5, a palisade 0.85, a fence 0.2). Walls alone, with no roof,
leave the old rule in charge, and so does the old Slate Roof piece (any roof
over you counts as full shelter, as before). The indoor
darkening (main.js indoorShade) works for modular roofs as for old ones.

### Costs of a sample hut
One bay (4 × 4 m): a foundation, two walls, a window wall, a doorway with its
door, a roof ridge and two gable ends (`tests/modular.test.mjs` builds it by
snapping and checks it stands and shelters you fully).

| tier | cost |
|---|---|
| Wattle-and-daub | 7.8 t daub (clay) · 4.4 t timber · 1.1 t stone · 9 kg glass · 3 kg iron |
| Timber | 5.1 t timber · 9 kg glass · 3 kg iron |
| Stone (ashlar) | 72 t stone · 16 t mortar · 1.2 t slate · 569 kg timber · 20 kg iron · 9 kg glass |

Some single pieces (timber / stone): foundation 1.6 t timber / 23 t stone ·
5.0 t mortar; wall 555 kg timber / 12 t stone · 2.6 t mortar; floor 726 kg
timber / 5.4 t stone · 1.2 t mortar; roof slope 624 kg timber / 1.1 t slate ·
358 kg timber; palisade 1.6 t timber / 13 t stone · 2.9 t mortar; door 111 kg
timber. Founder wall: 16 t dark stone · 1.3 t stone · 3 kg gloamstone.

### Saves
- `worldobjects.js` saves each piece per planet as before (prefab id
  `mod_<piece>_<tier>`, place, yaw); old saves load unchanged.
- Which ground pieces hang off a neighbour is saved beside it in
  `planet-sim-modular-v1-<fp>` (versioned, read defensively: missing or broken
  means "on the ground", so nothing falls after a bad save).
- The chosen tier is remembered (`planet-sim-modular-tier`).
- Blueprints that hold modular pieces are laid piece by piece (each one is then
  a normal piece); in Survival the whole blueprint must be affordable first.

### Performance
- Placed static pieces are drawn **instanced**: one InstancedMesh per piece kind
  and 2 km region, one draw call per material in it, however many are placed.
  A 12 × 12 bay hall of 432 pieces is 4 draw calls (about 3,500 as separate
  meshes). Each placed piece keeps an invisible stand-in so the aim ray, the
  Cant and deleting still find it. Doors, shutters and gates are drawn as their
  own meshes (their leaf swings).
- Measured in node on that hall (tests/modular.test.mjs): snapping the ghost
  0.4 ms a frame in build mode; worldObjects.update with the instanced drawing
  0.05 ms a frame; the shelter test 0.9 ms four times a second; on each place or
  removal a support rebuild of ~12 ms and an instancing refresh of ~2.5 ms (one
  frame). Not measured: GPU time and draw calls in a real browser.

### Files and hooks
- `src/engine/modular.js` (pure rules: module, tiers, pieces, sockets, joins,
  support, snapping, placement check, shelter, upgrade payment, save sidecar),
  `src/engine/modularpieces.js` (the looks and colliders), `src/engine/modularbuild.js`
  (the glue), `tests/modular.test.mjs`.
- `worldobjects.js`: the pieces are added to PREFABS (one marked line), the
  shared looks are exported, and the weather-on-structures shader turns its
  normals by the instance matrix for instanced pieces.
- `tools/measure-prefabs.mjs` takes the enclosed volume of closed prisms
  (gables, triangle decks, hip roof panels).
- `main.js`: the import and one install line (marked MODULAR BUILDING). Everything
  else wraps methods on the instances: worldObjects findSnap, setGhost, place,
  remove, clearAll, loadForPlanet, update; props.update (debris);
  body.update (shelter). The drawer section is added from modularbuild.js; no
  HTML or CSS file was changed.
