# Handover notes: Claude, fast flight, real-time digging, resources, props, fire (2026-12-17)

Written for Antigravity. This work lives on the branch `claude/craft-physics-stream`
(a draft pull request into `main`, based on `main` at `8bbeb99`). Your digging,
tools drawer, felling, puddle shader and everything else from iterations 1-5 is kept;
the parts below extend them. Not seen in a browser yet: please take your usual
orbit / flying / walking screenshots and fix whatever looks wrong.

Checks: `npm test` 131/131, 90 modules parse and resolve, both esbuild steps build,
worker smoke 35 chunks / 0 problems. `MAP_VERSION` stays 10. `terrain.plantShown`
is used for trees everywhere new code looks for them.

## 1. Fast flight (`src/engine/stream.js`, `lod.js`, `field.js`, VOXEL.md section 6)
- Speed is estimated inside `Terrain.update` (no main.js change). Finest level built
  by speed: 0.5 m up to 28 m/s (back below 22), 1 m to 56, 2 m to 112, 4 m to 224,
  8 m to 448 m/s. Chunks are queued by distance to the path 1.5 s ahead; chunks
  behind count up to 3x farther. Coarse chunks split only once children are built,
  so no holes. Workers: cores-2 on 8+ cores, max 8.
- `field.js` keeps height-lattice nodes in a per-worker tile cache (bit-identical output).
- Measured in node: ground under the camera at the right level 100 % at 40-400 m/s
  (was 51-74 %); LOD walk 8.3 -> 3.3 ms/frame at 150 m/s. A single cold land chunk is
  still 1.2-1.5x the pre-landform engine.
- Tools: `tools/perf/chunk-bench.mjs`, `tools/perf/flight-sim.mjs`.

## 2. Real-time digging (`digrates.js`, `digging2.js`, `pack.js`, VOXEL.md 4.5)
- Your V mode, F/R, mouse and 1-4 tools stay; the main.js dig block is now a thin
  "DIG hook" calling `DigController`. Rates are real (ILO/handbook m3/h): hands
  0.25 m3/h loose, 0.06 soil, no rock; shovel 0.85 / 0.6; pickaxe on rock
  0.2 x (1 - hardness). The hole grows by small nested edits (max one per 350 ms).
- Felling with an axe: 10 min for a 30 cm trunk, scaled by diameter squared; bare
  hands cannot fell.
- Key 5 "Earth Rite": placeholder magic, x40. Hooks for spells/potions:
  `setDigSpeedMultiplier`, `addDigBuff`, `removeDigBuff` (also `window.__moon.dig`).
- The pack is in kg, saved per planet in localStorage (`planet-sim-pack-<fp>`),
  35 kg comfortable load. This covers part of your task 3 (persist the inventory).

## 3. Resources (`minerals.js`, RESOURCES.md)
New MineralIds (append-only): COAL 22, GOLD 23 (gold-bearing quartz veins in
granite/slate/schist districts), PLACER_GOLD 24 (river and lake gravel), SILVER 25,
SULPHUR 26 (vents), JET 27 (coal beds), CINNABAR 28. `DUG_LOOK` gives every id a
dug-face look; `ground.js` adds an ore tint. mineralAt cost +3-4 %.

## 4. Thrown and rolling props (`bodies.js`, `meshcontact.js`, `bodiesview.js`, PHYSICS-PROPS.md)
- T: tap to toss a stone, hold to charge a lob (up to ~24 m/s) with an arc preview.
  P: drops a 0.6-1 m granite boulder ahead to roll downhill.
- Spheres under radial g(r), air drag, wind, buoyancy, per-mineral bounce/friction/
  rolling resistance, 120 Hz sub-steps, sleeping. API `spawnBody`, `spawnProjectile`
  (`onHit`), `window.__props`. Not yet: logs/boxes, collision with placed structures.

## 5. Fire and puddles (`fire.js`, `firemath.js`, `puddles.js`, `puddlemath.js`, `groundoverlay.js`, WEATHER.md)
- K lights the plant or ground at the crosshair. `ignite(pos)` and
  `strikeLightning(pos)` for later spells, torches, storms. Rothermel spread with
  Anderson fuel models on 2 m cells, wind, slope, fuel moisture; rain puts it out;
  lightning in thunderstorms. Burnt cells saved per planet (`planet-sim-burnt-<fp>`):
  charred trunks, dark ground. Felled logs and timber buildings don't burn yet.
- Puddles now fill the real hollows (dug pits too) on a 48 x 48 m grid around you,
  with soak-in by ground type and evaporation; your noise puddles stay outside it.

## Keys now in use
G B V L I M E, 1-5, T, P, K, wheel, -/+. Your next-task list is unchanged; we are
continuing with mythical ores, magic winds, the gas giant's story and look, then
your list (audio, world map, survival mode, log collision, QA).

## 6. Second wave: lore, mythical ores, Gloam winds, the Watcher (same branch)
- `LORE.md`: first draft of the world's story (Ithrax the Watcher, the Choir, the
  Founders, Ossuar's rings, Gloam). Names are placeholders for the owner.
- Mythical ores (`outcrops.js`, `gloamlens.js`, minerals.js, RESOURCES.md): ORICHALCUM 29,
  STAR_IRON 30, GLOAMSTONE 31, BLOOD_AMBER 32, DROWNED_SILVER 33. Ore outcrops above
  ground (veined boulders, star-iron lumps in ringfall craters, glowing gloamstone crystal
  clusters, seams on cliffs) minable in dig mode with a pick; saved per planet
  (`planet-sim-outcrops-<fp>`). Pick tiers stone < iron < steel < star-iron < orichalcum,
  Warded Gauntlets for gloamstone, Gloam Lens shows veins. Debug: `#kit=all`,
  `window.__moon.dig.grant(id)`. rockplace.js: outcrop kind 9, CRYSTAL shape 18, pebble
  patches moved to 19-24 (same seeds). Shader cache keys bumped (moon-ground-6, moon-rock-3).
- Gloam (`gloam.js`, `gloamfx.js`, GLOAM.md): magic-wind strength from hemisphere, aurora
  oval, tidal corridors, vents, caves and the Wink; flows down the giant's dipole field
  lines. Violet to green-gold motes and ribbons, a faint vignette when strong, violet fire,
  a compass needle toward the Eye, `#gloamMeter` HUD and a "Gloam effects" toggle. The
  Earth Rite now follows local Gloam (x10 to x60) and draws from a pool; an "attention"
  count is saved (`planet-sim-gloam-<fp>`) for a later corruption mechanic.
- The giant (`giant.js` rewritten, `giantlook.js`, `starfield.js`, `ringfall.js`, GIANT.md):
  the Eye of Ithrax (a dark round storm that keeps turning to face the moon and closes
  in the Wink), darker churning bands, deep lightning, hinted shapes under the haze,
  bone-coloured rings with gaps and spokes, a deeper Wink with red ground light
  (`winkGround`), 5,000 stars, ringfall meteors with an `onRingfall` hook. Quality knob
  `#giantq=0|1|2`. Never compiled on a GPU here: please check it first.
- Checks after merging: `npm test` 165/165, 97 modules, both esbuild steps, worker smoke OK.

## 7. Survival mode, bucking, stone pickup, crafting (branch claude/survival-crafting, Dec 18)

Antigravity's iterations 6–14 already did audio, the world map and pins, fallen-log collision and weather on structures, so this branch takes task 1 of the Dec 18 handover brief plus the crafting half of milestone 2. Details in BUILDING.md.

- **Creative / Survival** switch at the top of the World Builder (B) and pack (I) drawers, saved per planet. Survival building costs come from measured piece volumes (`tools/measure-prefabs.mjs` writes `src/engine/buildcost.table.js`; a test fails if it is stale) times real densities in `buildcost.js` (one tunable table, `COST_SCALE` knob = 1). Place takes, delete (X) refunds 80 %, undo 100 %.
- **Bucking** (harvest.js): V mode + axe on a settled fallen trunk, ~90 s per 30 cm cut, one cut per 3 m; adds limb wood (axe-felled trees already paid their stem at felling) or the whole tree (Cant-felled).
- **Stone pickup**: E when no door is in reach picks up loose stones, pebble patches and thrown stones by real mass (limit 23 kg); picked rocks stay gone per planet. In Survival, T needs a stone in the pack.
- **Crafting** (crafting.js): 17 recipes in the pack drawer (smelting, picks, axe, shovel, gauntlets, lens, the five Ore Focuses). Hot work needs a placed fire pit within 6 m and runs in real time. In Survival a Cant verse whose focus isn't crafted casts with focus `none`.
- **main.js**: 5 lines (import, install after `new CantSystem`, `window.__survival`, E-key pickup after the door check). Everything else wraps instance methods.
- **Open**: nothing seen on screen yet; the starter kit still owns the basic tools in Survival; terracing, scene import and summoning are still free in Survival; there is no built-in hearth prefab (the Stone Fire Pit is the heat source).

## 8. Body and one Heard meter (branch claude/body-heard, PR #4, Dec 18)
- `heard.js` is the one Choir-attention meter, saved per planet (`planet-sim-heard-<fp>`). `gloamFx.heard` and `GloamWell.attention` both read and write it (old attention migrated). Stages come from `choirStage` in cant.js. Fades faster sheltered or by fire; the Wink adds to it under open sky.
- `body.js` / `bodymath.js` (Survival only): Health, Warmth (core-temperature heat balance), Wet, Fatigue, Hunger, fall damage, rest at a fire pit with E (sets respawn), collapse with a recoverable pile. BODY.md explains the figures. main.js: 4 marked BODY lines.

## 9. Cant costs and Discovery (branch claude/cant-costs, PR #5, Dec 18)
- `cantcost.js` (pure): body cost of a Verse, local Gloam strength, hearing radius. Paid through `cant.bodyCost` (set by body.js, Survival only).
- Survival is Discovery mode (8 starter words) via `cant.setMode` from survival.js; Creative keeps all 40. Add word sources with `cant.discoverWord(word, source)`; listen with `cant.onWordDiscovered`.
- Verse strength scales with the local Gloam; new GloamStore (raw gloamstone + Gloamstone Focus). Creatures react at cast time; factions can hook `cant.onVerseHeard(fn)`. CANT.md section 9.

## 10. The first hour (branch claude/first-hour, PR #6, Dec 18)
- `firsthour.js`, `firsthourmath.js`, `firsthour.text.js` (all text, easy to edit), FIRSTHOUR.md. A Warden waystation placed once per planet 40-120 m from the river-bank spawn: cold hearth (first respawn), cache, Founder Seal (teaches SOFT), three pages, and a Survival-only checklist.
- Authored objects use `fh:` ids: the builder can't delete or undo them and they are not saved as player builds. New prefabs `warden_ash_ring`, `warden_fire_pit`, `founder_seal` (category 'Authored'); buildcost.table.js regenerated.
- main.js: 2 marked FIRST HOUR lines. Nothing in sections 8-10 has been seen in a browser yet.

## 11. Creatures that react to you (branch claude/reactive-creatures, Dec 18)
- `creaturesense.js` (pure): sight (range and field of view per species, worse at night, in fog and in the Wink), hearing (player noise in dB, inverse-square falloff, wind and rain mask it), smell carried by the wind. Checked at 4 Hz per creature, staggered.
- `creaturemind.js` (pure): awareness unaware -> curious -> alert -> react, with decay and a 30 s memory; species behaviour (stag herds flee, wolf packs follow, test and bite the weak but fear fire and stone hits, raven sentinels, trout scatter, people watch or back off, monsters guard territory, horrors follow the Heard stage); hunting maths and the carcass ledger (saved per planet as `planet-sim-carcass-<fp>`).
- `creaturehunt.js`: glue. Stones and boulders hurt creatures; stag and wolf carcasses are butchered with E (stone knife, axe or hands) for meat and hide. New recipes Stone Knife, Hide Cloak (0.8 clo), Roast Meat. `body.hurt` added (Survival only). Hook: `livingWorld.onCreatureAlert(fn)`. CREATURES.md has every figure and its source.
- main.js: 2 marked CREATURES lines. No line-of-sight blocking yet. Not seen in a browser.

## 12. Weapons (branch claude/weapons, Dec 18)
- `weaponmath.js` (pure, 12 tests) and `weapons.js` (browser). 12 weapons from fire-hardened spear, club, sling and self bow up to steel, star-iron, orichalcum and drowned-silver blades; recipes appended to crafting.js, gear appended to digrates.js EQUIPMENT, weapon mass counted by pack.js.
- Controls, no new keys: 1 takes up the chosen weapon (again: fists), left click strikes (hold and release for bow and sling), right click blocks or braces. E searches the dead.
- Creatures have life and fight back (Survival only); armed people turn hostile when attacked. Horrors are truly hurt only by fire, star-iron, orichalcum and drowned silver. Hooks `livingWorld.onCreatureHurt(fn)` and `onCreatureKilled(fn)` for factions. WEAPONS.md has the figures.
- main.js: 2 marked WEAPONS lines. Not seen in a browser.

## 13. People and the three factions (branch claude/factions, stacked on claude/weapons)

Step 4 of the roadmap. FACTIONS.md is the full design; here is what another contributor needs.

- Files: `src/engine/factionmath.js` (pure rules, tests/factions.test.mjs), `src/engine/factions.text.js` (all lines), `src/engine/factions.js` (browser side, `installFactions(...)`), FACTIONS.md. New species `heard_cantor` in creaturemath.js (wears the pilgrim model with its own tint via `spec.model`/`spec.tint`).
- Factions: Wardens (warden), Scribes (scribe), the Heard (heard_cantor), and every other person as one shared "folk". Standing -100..100 per faction, saved per planet in `planet-sim-factions-<fp>`, named tiers hunted/hostile/wary/neutral/trusted/sworn, drifting 5 points a game day back to 0 except at hunted.
- Acts count only through witnesses within 60 m (less at night and in the Wink); news lands after 60 s unless every witness dies first. Distance only, no line of sight yet.
- Wardens: a loud Verse within a third of its radius turns an armed Warden hostile; a fighting Warden binds your voice for 25 s (`cant.castActive` is wrapped). The Heard: rare spawns on the Watched side, more as the Heard meter rises, none while Unheard; they walk to your loudest recent Verse, make one recruitment offer at The Hum (E accepts, a forbidden word), and otherwise cast a shove (Cant `applyBoost`) or kindling (`fire.ignite`) every 6-10 s, which raises your Heard meter and draws horrors. Dead Cantors may carry a scrap that teaches a forbidden word.
- Talking: E on a person within 3 m, after every other E use except foraging (body.js calls `body.beforeForage`). Trusted Scribes teach a word for 0.5 kg ore or food; trusted Wardens give a ration or arrows once a game day. A hunted player is refused the waystation's cache and hearth; a new player is neutral, so the first hour is unchanged.
- Hooks used: `cant.onVerseHeard`, `livingWorld.onCreatureAlert`, `onCreatureHurt`, `onCreatureKilled`, the Heard meter. weapons.js got `W.sidesWith` (who answers a cry for help). factions.js reaches weapons through `window.__weapons` because main.js does not keep installWeapons' return value.
- main.js: two marked FACTIONS lines (import, and `installFactions({...})` right after `installWeapons(...)`).
- Not yet seen on screen. Scribe lessons and per-person gifts are remembered for the session only; the Wardens' daily gift is saved.

## 14. RPG part A: items, armour, random loot, crafting currencies, stats (branch claude/rpg)

The item layer for the owner's RPG ask; progression (part B) and modular buildings (part C) build on it. RPG.md is the full design with every table.

- Files: `stats.js` (the one stats registry and the helpers the hooks call), `itemtables.js` (slots, 76 bases, armour materials with real masses and protection, rarities, 25 affixes in tiers, 13 Founder relics, Choir drawbacks, the creatures' blow energies, `GAME`), `itemmath.js` (rolls, names, mods, salvage, currencies, tooltips, item save/load), `lootmath.js` (item level, drops, the buried cache), `itemcraft.js` (tanning, 63 armoury recipes, six currencies, stations), `gear.js` (carried, worn, ground; per planet and mode; old-pack migration), `items.js` (browser glue). Tests: `tests/items.test.mjs`, `tests/stats.test.mjs`; smoke: `tools/perf/smoke-items.mjs`.
- Stats: `stats.set(sourceId, { key: value })`, `stats.get(key)`, `stats.onChange(fn)`. items.js registers `'gear'`; part B should register its own ids. The key list and where each is applied are in RPG.md "Stats"; every place has a line marked `RPG STATS hook`.
- Armour: A (J) per edge is the blow energy it halves (hp x E / (E + A)), shared out by how much of the body a piece covers; creature blows have an edge and energy (`ATTACK_BLOWS`). Worn gear counts in the pack's load (`pack.itemsKg`).
- Weapons are items with their old ids (pack.gear keeps the ids of carried weapons in step, so key 1/4 and recipe `needs` work); key 1 takes the main-hand weapon; old packs' weapons and Hide Cloak become plain items once.
- Loot extends the search-the-dead flow (gear goes into `agent.loot` with `inst`; weapons.js takes it through `W.takeItem`); horrors and animals leave it on the ground; E takes ground items before anything else; digging deep in Founder ground can turn up a rare cache.
- No new key. UI: the Gear section and the Armoury list in the pack drawer (I). Creative keeps its own gear, crafting and currencies free, a Conjure row.
- main.js: three marked lines (import, `installItems({...})` after `installFactions`, `* statMul('move_speed_pct')` on the walking speed). Other files touched with marked lines: weapons.js, cantfx.js, crafting.js, pack.js, digging2.js, survival.js.
- Forge recipes need a prefab matching `forge|furnace|smithy|anvil` within 6 m (itemcraft.js `hasForgePrefab`, `stationTier`): part B added the Smithy Forge (section 15). Not yet seen on screen.

## 15. RPG part B: character progression, skills and feats (branch claude/rpg)

RPG.md part B is the full design with every table; here is what another contributor needs.

- Files: `src/engine/progmath.js` (pure: level curve, XP table, diminishing returns, attributes, skills, 36 feats, the `Sheet`, saves), `src/engine/progression.js` (browser: `installProgression(...)`, the hooks, the Character section, the HUD line, unlearning), `tests/progression.test.mjs` (10 tests), `tools/perf/smoke-progression.mjs` (plays it through in the real frame loop and times it).
- Level 1-40 from experience: 40 × L^1.8 per level, 422k xp to the cap. Experience from slaying by danger, first words / recipes / ores / relics, a Watched-side night survived (game time), modular pieces and rooms, Heard Cantors (first kill, offers refused). Repeats of one act fade (2 h half-life of play, 1 / (1 + n / 3)); foes over 5 levels below you pay less (down to 5 %). Firsts never diminish.
- Attributes Sinew, Poise, Grit, Voice (a point a level, one more every 5th) feed stats source `'attr'`. Heavy gear asks for Sinew softly: the shortfall costs attack speed and adds fatigue (no hard requirement; the item model has no field for it).
- Eleven skills 0-100 grow by use and challenge (source `'skills'`, whole ranks; weapon skills only while that kind is held). One Cant skill (the Cant is one tongue). Smithing feeds crafted items through new stat keys `craft_quality` and `craft_rarity_pct` (itemcraft.js craftedItem reads them); `forage_pct` and `build_save_pct` are applied in progression.js.
- Feats: one at levels 3, 6 ... 39 from 36 in six branches (Warden discipline, Scribe learning, the hunter, the smith, hearth and road, Choir-touched), each with a cost; source `'feats'`; specials: learn a word / a forbidden word (cant.discoverWord), a second chance to break a Warden's binding (factions `FX.bound`), currency recipes give half again; Choir-touched feats raise the Heard meter (`heard_per_hour`) and fire a factions event (`FX.apply('stage_hum' | 'stage_heard')`). A trusted Scribe unlearns one for 1 kg ore or 1.5 kg food, once a game day (✕ in the drawer, then E on the Scribe).
- No new key. UI: the Character section at the top of the pack drawer (I); a line over the HUD for xp, rank-ups and levels. Creative: its own sheet, no gains, a grant row.
- Saves: `planet-sim-prog-v1-<fp>-survival|creative`, read defensively.
- The **Smithy Forge** (`smithy_forge`, B → Props): stone hearth, bellows, anvil; 2.7 t stone, 580 kg mortar, 115 kg timber, 82 kg iron through measure-prefabs and buildcost (`ADJUST.smithy_forge` leaves out the coals); matches `FORGE_PREFAB` and `HEAT_PREFAB`. buildcost.table.js regenerated (only the new piece added).
- Hooks: main.js two marked lines (import; `installProgression({...})` right after `installModular`). Marked lines in stats.js (four keys), itemcraft.js (craftedItem's fifth argument), worldobjects.js (the forge), buildcost.js (its ADJUST). Everything else wraps instances: livingWorld.onCreatureHurt/Killed, cant.castActive and onWordDiscovered, survival.crafter.produce, pack.addMineral/addRemoved/_add, fallingTrees.fellTree, worldObjects.place, the items store's add/takeGround (window.__items.gear), survival.pickup, body.extraPrompt, body.update, dig.renderDrawer. Reads window.__factions, window.__modular (room shelter), window.__items.
- Costs: 0.8 µs a frame on average, 1.5 µs worst case (node). Not seen on screen.

## 16. The RPG layer in one page (items, buildings, progression)

For a contributor picking up the owner's RPG ask ("character progression, skills, feats, random loot, crafting, weapons, armours, modular buildings"):

- **One stats registry** (`stats.js`): every modifier goes through `stats.set(sourceId, { key: value })`; `stats.get(key)` is the sum. Sources: `'gear'` (items.js), `'attr'`, `'skills'`, `'feats'` (progression.js). Each place a stat acts has a line marked `RPG STATS hook` (weapons, the Cant, the body, the pack, digging, crafting); RPG.md "Stats" lists every key and where it is applied. Add a stat: a key in STAT_DEFS, then one marked line where it acts.
- **Items** (part A, RPG.md part A): 76 bases (the 12 weapons keep their ids), armour by material with real masses and protection (A = the blow energy it halves), rarities Plain / Marked / Storied / Founder Relic / Choir-touched, 25 tiered affixes gated by item level, 13 relics, six crafting currencies, salvage, loot on the dead and in Founder ground, the Gear and Armoury sections of the pack drawer. Files: itemtables, itemmath, lootmath, itemcraft, gear, items.
- **Modular buildings** (part C, BUILDING.md "Modular building"): 21 snap-together pieces on a 4 m / 3 m module in five tiers (wattle to Founder rune-stone), sockets and snapping, support that flows up and sideways and collapses when taken away (Survival), upgrades in place, room shelter for the body, instanced drawing. Files: modular, modularpieces, modularbuild. The Smithy Forge (part B) is a normal prefab beside them.
- **Progression** (part B, RPG.md part B): level, attributes, skills, feats as above. Files: progmath, progression.
- **Survival vs Creative**: gains, loot, costs and collapse in Survival; Creative keeps separate gear and a separate sheet, everything free, with Conjure (items) and grant (progression) rows.
- **Saves**: per planet (and per mode for gear and the sheet), versioned keys `planet-sim-items-…`, `planet-sim-modular-v1-…`, `planet-sim-prog-v1-…`, all read defensively.
- **Tests and smoke**: tests/items, stats, modular, progression (node --test); tools/perf/smoke-main, smoke-items, smoke-progression run the real frame loop in node.
- **Not yet seen in a browser**: none of the RPG layer has been on screen; the drawers' layout, the item markers, the modular ghosts and the forge want a look first.

