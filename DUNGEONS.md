# Dungeons (slice 2)

Underground places carved into the real voxel ground, so you can dig into them, out
of them and through their walls. GAME.md section 5 is the design; this file is how it
works and how to add more.

## Files
- `src/engine/dungeonmath.js`: the pure planner (no three.js, no browser): room
  templates, kinds, seeded layouts, locks and keys, geometry as voxel boxes, traps,
  creatures, chests, placement, the save. Tested in `tests/dungeons.test.mjs`.
- `src/engine/dungeons.js`: the browser half: carving, furnishing, doors, seals,
  traps, creatures, the boss, the Keystone, the spire, `window.__dungeons`.
- `src/engine/dungeons.text.js`: every line of text, English and French (the front
  end's "language of the story text" setting picks one).
- `tools/perf/smoke-dungeons.mjs`: the smoke run on the real voxel pipeline.
- Hooks outside these files (all in marked blocks): `main.js` (one import, one
  install line, "DUNGEONS hook"), `ui/hud.js` (the compass marks), `world.html`
  (the `#dgPrompt` style, in the front end's tokens).

## Kinds now
| Kind | Where | Size | Who lives there | Locks |
| --- | --- | --- | --- | --- |
| `barrow` (`barrow_1..3`) | 0.5-3 km from the Warden waystation, any direction, 450 m apart | 3-6 rooms, one level, 3.5 m of earth over it | Barrow wights, a crypt spider now and then; the Barrow-Lord (a larger wight) in the last room | a key door 35 %, a HUSH seal 30 % |
| `keystone` (`keystone_1`) | 6-12 km from the waystation towards the Far Side (away from the sub-Ithrax point, +X), on dry, fairly flat land | 12-20 rooms on 3 levels, 6 m of rock over the top | top level: Heard Cantors and the vault's dead they raised (wights); below: Choir stalkers, Mi-Go, rarely a Star-Spawn | two key doors, the Founder seal (BIND), the boss's door |

**ACTS (slice 3):** four more Keystone kinds, one per Voice of the Choir (`keystone_saal`,
`keystone_oumbra`, `keystone_ithrax`, `keystone_hollow`, ids `keystone_2..5`), live in
`keystonemath.js` and are merged into these tables; acts.js places them at the story's
places (`__dungeons.addSites`). Their seals want two words in one Verse (the Hollow
Shelf's a quiet one), their bosses have patterns (a toll, a brood, a gaze, a hunger for
words), and Ithrax's Crown's words read only with the lantern out. ACTS.md has them.

The first Keystone's boss is **Warden-Captain Ysolde Marr, the Turned Lamp**: a
`heard_cantor` at 1.22 x size (killJ x 1.8 by `killJOf`) whose wounds count for
1/2.4 of their worth (so ~4.4 x the life of a Cantor; a blow big enough to kill it
outright still does). factions.js gives it the cult's
Verses (the shove and the kindle) at most 8 s apart; below half health it cries out,
its Verses come at most 3.2 s apart, and it calls the vault's dead (one wight every 15 s, two
every 9 s below half health, at most three up). Its death opens the door to the
Keystone and plays the music's `victory` sting.

At the bottom stands the Keystone: a wheel of dark stone and red-gold metal around a
glowing heart. **E on the ward-lever relights it** (`keystone_relit`: Wardens +15,
Scribes +6, the Heard -12; it turns gold, so does the spire). **E on its heart takes
it** (`relic_taken`: "Heart of the First Keystone", 3.2 kg, in the pack; the Heard
meter +120, to The Hum; the Heard +25, Wardens -30, Scribes -12, folk -5; the light
goes out, the spire turns wine-red). One or the other, never both. A lift in the
Keystone's room (once the boss is dead) takes you up to a hatch near the entrance,
and back down from it afterwards.

A Founder spire (52 m, six-sided obsidian, rune bands, a light at its tip and a faint
beam) stands beside the Keystone's entrance and is drawn from up to 60 km.

## Room templates (`TEMPLATES`, interior metres)
| Template | w x d x h | Notes |
| --- | --- | --- |
| `entry` | 8 x 8 x 4.5 | the Founder way in |
| `corridor` | 3 x 3 x 3.4 | a passage: its doors run from this centre box |
| `crossing` | 5 x 5 x 3.8 | a passage with a rune lamp |
| `pillared` | 10 x 10 x 5 | four stone pillars left standing |
| `crypt` | 7 x 9 x 3.6 | sarcophagi along the long walls |
| `cistern` | 10 x 10 x 4.8 | a basin 0.5 m deep (a person's step is 0.58 m), still dark water |
| `seal` | 8 x 8 x 4.5 | the room before the Founder seal |
| `treasury` | 6 x 6 x 3.4 | 2-3 chests |
| `boss` | 20 x 20 x 8 (2 x 2 cells) | six pillars, four braziers |
| `keystone` | 10 x 10 x 9 | the mechanism on a dais, the lift |
| `stair` | 3.4 m landings | 6.5 m down over 8.6 m (18 steps, ~37 deg), takes 2 x 1 cells on two levels |
| `barrow_hall` | 6 x 7 x 3 | the barrow's way in, one tallow lamp |
| `barrow_passage` | 2.4 x 2.4 x 2.6 | a passage |
| `barrow_crypt` | 5 x 7 x 2.8 | a stone coffin a side |
| `barrow_lord` | 7 x 8 x 3.2 | the Barrow-Lord's grave and its chest |

A template fits (`templateFits`) when it keeps 1 m of rock inside its cells, a slab of
rock between levels, a passage at least as wide as its doors and pillars clear of the
walls. Doorways: Founder 2.6 x 3.2 m, barrow 2.0 x 2.4 m.

## The layout
- A 3D grid: cells 12 m across, levels 6.5 m apart; local frame at the dungeon's
  anchor: x along E = U x N (edits.js `frameAt`), y up, z north.
- A main path from the entry: the kind's room count per level from its pools, then
  (Keystone) the seal room and a stair down; the last level ends with `end` (the
  boss's room, then the Keystone). Then side branches (1-2 rooms deep), then a few
  loops between neighbouring rooms of one level (never through a stair, the boss's
  room, the seal room or a treasury).
- Locks are put on **bridges** of the main path only (doors no loop goes round). Their
  keys, and the seal's word, go into a room reachable with that lock and every later
  one shut (a side room, the deepest first): a key is never behind its own door.
  `solvable()` plays it through; `keysBeforeLocks()` checks the rule.
- The 4 cells south of the entry on the top level stay free for the way in.
- Same kind + seed, same layout (`generateLayout`); a seed that cannot be laid out
  tries the next one (about 0.4 tries on average for the Keystone, none for barrows).

## Carving (the voxel ground)
- Every room, doorway, stair step, ramp step, basin, pit and the lift shaft is one
  **box op** (edits.js), subtract; pillars and the plugs of shut doors are add ops.
  Steps are boxes over their own step and the next ones down (so the union is a
  staircase and every box is long enough, opSize >= 0.5 m, for the 0.5 m and 1 m
  chunks to see it).
- The rooms start under the lowest ground over their footprint, less the cover and
  the tallest room of the top level. The way in climbs from the entry's south wall at
  ~30 deg (0.4 m rise on 0.7 m) until it meets the ground: its mouth is the dungeon's
  `pos` / `entrance`.
- Ops take ids in (0, 1) (`opId`: 1e-3 + dungeon x 1e-4 + k x 1e-8): they apply
  before every dig of the player (ids from 1 up), are never saved, and are carved
  afresh when you come within ~300 m. Your digs into a dungeon are saved as usual and
  stay. A door opened later is a subtract over its plug with a later id of the same
  dungeon (`OP_ID_LATE`). Chunks the ops touch are marked for an immediate rebuild,
  as `modifyTerrain` does.
- Walls show the ground's own rock where it is not furnished (the dug-face look comes
  from `mineralAt`, not from an op's fill).

## Furnishing
Drawn by dungeons.js, merged per material (one draw call per material per dungeon),
in its own materials (the structures' weather shader would lay snow on a crypt floor):
- Founder: dark stone facing on every wall with a rune band at 2.6 m, floors and
  ceilings, obsidian door frames with a rune stone, lined doorways, pillar casings,
  stone steps over the voxel stairs, braziers (iron, coals, a point light), sarcophagi,
  pedestals, inscription plaques, an obsidian gate at the mouth.
- Barrows: earth walls held by timber corner posts and ceiling beams, timber door
  frames, a tallow lamp in the hall and the lord's grave, standing stones and a
  capstone at the mouth.
- Shut doors are slabs (a seal disc, a keyhole plate, or the boss's gold) that sink
  into the floor when they open. Chests have lids that open.
- Point lights go through lightpool.js (the nearest few are lit).
- Things you would bump into (braziers, sarcophagi, chests, pedestals, the dais, the
  lever, the gate, the spire) get an invisible box collider in worldObjects with an
  id `dg:<dungeon>:<thing>`: never saved with your builds, never removed by the
  builder, dropped when the dungeon is far.

## Traps (`TRAPS`, `TRAP_TABLE`)
- **Pressure plate**: a raised stone; step on it and three granite stones (14-20 cm)
  drop from the ceiling as physics bodies (bodiesview.js); still under them ~0.8 s
  later: 8-14 Health (Survival). Once.
- **Gloam vent** (Founder only): a violet crack; after 1.2 s standing in it, +0.8 a
  second on the Heard meter.
- **Pit**: under a false floor in a passage, 1.6 m deep with iron stakes: 6-10 Health.
  A jump (4 m/s at 7.8 m/s2 lifts the feet ~1 m) and the 0.72 m step get you out.
- Never in the entry, a key room or an inscription room. Rolled per room, 28 %
  (barrows) or 45 % (Founder).

## Creatures
Rolled per room (`SPAWNS`, `SPAWN_COUNT`, by kind and level). They come in when you
are in the dungeon (or at its mouth) within 45 m of their room, on your level (or
within 18 m), nearest first, at most 8 awake (the boss and what it calls aside), 3 s
after the carving; they go beyond 85 m. They stand on the real floors
(creatureground.js). In Survival they turn on you within 9 m; Heard Cantors are set
hostile at once (factions.js then fights for them). The dead stay dead (saved per
spawn id); when every creature of a room is dead, `room_cleared`.

## Loot
Chests (`CHESTS`): treasuries 2-3, crypts sometimes, the Barrow-Lord's grave, the
Keystone's reliquary. Survival: 1-2 pieces (folk graves, plus a ration and some
wrought iron), 2 (Founder), 3 (the reliquary), rolled by lootmath.js `rollGear` at
`chestIlvl` (the kind's base 10 or 22, +3 per Keystone level, +1 per 2 km from the
waystation up to +8, up to +8 for thick Gloam: the same rule as kills) and laid at
your feet (E takes them). Creative: chests open and give nothing. The boss carries
one or two better pieces (+4 ilvl) besides what items.js rolls.

## In the dark
No light but runes, braziers and your lantern (L). The cave shade (main.js, the
ceiling ray) feeds the body's shelter and the music: inside, the music director picks
its `dungeon` bed by itself (MUSIC.md: combat > the Wink > dungeon); the cue is not
pinned, because a pinned cue would silence the combat music in a boss fight. While you
are in a dungeon the compass shows **Way out** (the entrance, or the lift when it is
nearer and works); outside, it shows the dungeons you have found (barrows within 4 km,
the Keystone within 40 km).

## `window.__dungeons` (the contract with QUESTS, slice2common.md)
```js
const DG = window.__dungeons;
DG.list();     // [{ id, kind, name, pos: {x,y,z} (the entrance, on the ground), entrance: {x,y,z},
               //    depth (m, entrance to the deepest floor), levels, rooms }]
DG.get('keystone_1');   // the same, plus centre, carved, inside, boss (name), seals,
                        // state: { seen, entered, bossKilled, relit, heartTaken, opened, chests, killed, keys, lift }
const off = DG.onEvent((ev) => { /* ev.type, ev.id, ... */ });
```
Events: `discovered` (within 60 m of the entrance, once, saved), `entered`, `left`
(each time), `room_cleared` (`room`, `tpl`), `boss_killed` (`name`), `relic_taken`
(`relic: 'keystone_heart'`), `keystone_relit`; and besides the contract:
`door_opened` (`edge`, `how`: key, seal, boss), `key_taken`, `word_learned`,
`chest_opened`, `trap`. Every event is also a window event `talveno:dungeon`.
Also: `DG.compassMarks(pos)`, `DG.perf()`, `DG.goTo(id)` (debug: stand at the
entrance), `DG.resetPlanet()` (debug: forget this planet's dungeons).

The ids are fixed: `keystone_1` and `barrow_1..3` (fewer barrows if the land round the
waystation is mostly water).

## Saving
`localStorage['talveno-dungeons-v1|<planet fingerprint>']`: where each dungeon lies
(placed once, from the waystation and the planet seed) and, per dungeon: seen,
entered, doors opened, keys held, chests looted, the dead, inscriptions read, traps
sprung, boss, relit / taken, the lift. Old, bad or odd saves load as blank.

## Adding a dungeon kind
1. Add its templates to `TEMPLATES` (check `templateFits`), its style to `STYLE` if
   new (door size, cover).
2. Add the kind to `KINDS`: `style`, `levels`, `rooms` [min, max], `entry`, `main`
   (room counts per level), `beforeStair`, `end`, `mainPool` per level, `sidePool`,
   `branches`, `branchDepth`, `loopP`, `maxLoops`, `keyLocks`, `keyLockP`, `seal`
   ({ p, word }), `ilvl`, `levelIlvl`, `lift`.
3. Add its creatures to `SPAWNS` (per level), its boss to `BOSSES`, its chests to
   `CHESTS`, its traps to `TRAP_TABLE`.
4. Place it: `placeSites` (or later the provinces of slice 3) returns `{ id, kind, dir, seed }`.
5. Name it in `dungeons.text.js` (both languages), and draw anything special in
   `dungeons.js build()` by template id.
6. Run `npm test` and the smoke run.

## Tests and the smoke run
- `node --test tests/dungeons.test.mjs`: template fit, layout determinism, room counts
  and levels, connectivity and exits, locks (keys before their doors, bridges, the
  seal's word before the seal, the boss guarding the Keystone), geometry (each piece one
  box op the 1 m chunks see; the route from the mouth to the boss stays in carved
  space at knee and head height; cover over the top rooms; the ramp meets the ground;
  steps no higher than a person's), plugs, traps / creatures / chests tables,
  placement, frames, saving, op ids, the Cant at a seal, the text tables.
- `tools/perf/smoke-dungeons.mjs` (build line in its header): the game's frame loop in
  node with the workers in-process; it carves a barrow and the Keystone, builds the
  real 0.5 m chunks along the way from the entrance to the boss and walks it with rays
  (floor under every step, head room, no wall between steps), checks every shut door
  blocks and opens clear, stands in the first room (creatures, the frame), fights the
  boss, relights the Keystone and rides the lift up.

## Known limits
- Nothing here has been seen on a screen yet: the looks (facing, lights, the spire,
  the slabs) want a look in Chrome.
- Under a lake or a river the walk's swim test (main.js) reads the surface water above
  and may make you swim in a room below it; placement keeps the entrance and its
  surroundings dry, but a wide Keystone can reach under water.
- Plants are placed by a ray from above, so a tree may stand in the rock over a
  ceiling (unseen).
- Furnishing one Keystone takes ~25 ms once (node), when you come within 350 m.
