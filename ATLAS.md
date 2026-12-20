# The Atlas (slice 3: "a moon worth crossing")

The whole moon as data, made from the planet seed and the terrain's macro map, so
that every province, settlement, landmark and dungeon has a place, a name and a
danger, even 10,000 km from the start. Nothing is saved but what you found. 3D
content exists only near you: settlements within ~2 km, landmarks while they stand
in your line of sight, dungeons within ~4 km (dungeons.js carves them at ~300 m).
GAME.md sections 3-5 are the design; this file is how it works.

## Files
- `src/engine/atlasmath.js`: the pure half (no three.js, no browser): the sampler,
  provinces, names, tiers, places, spacing, line of sight, `AtlasSave`. Tested in
  `tests/atlas.test.mjs`.
- `src/engine/atlas.text.js`: every word, English and French: syllable sets per
  region, land words and adjectives with French gender and number, place-name
  patterns, people's names per region, descriptions, the UI lines.
- `src/engine/settlemath.js`: the settlement plans (village, archive, shrine, camp,
  waystation), their folk, the dry flat spot (`chooseSpot`). Pure, tested.
- `src/engine/atlaslandmarks.js`: the seven landmark kinds as low-poly meshes with
  their colliders.
- `src/engine/atlas.js`: the browser half: the 3 Hz tick, discovery, the province
  banner, building settlements and waystations near you, the folk, the notice board,
  the trader, the ward-hearth, landmarks, the map and compass layers, `window.__atlas`.
- `src/engine/dungeonmath.js` (block "ATLAS kinds") and `src/engine/dungeons.js`
  ("ATLAS hook" lines): the new dungeon kinds and `register` / `unregister`.
- `tools/perf/smoke-atlas.mjs`: the smoke run on the real game loop.
- Hooks outside these files, all marked "ATLAS hook": `main.js` (one import, one
  install line), `ui/hud.js` (compass marks of known places), `ui/compass.js` (their
  parchment diamond), `dungeons.js`, `dungeons.text.js` (boss names).

## Provinces
- **60 provinces**, a seeded Voronoi on the sphere. 1,800 candidate points (a
  jittered Fibonacci sphere under a random rotation); seeds are chosen by
  farthest-point sampling, land seeds first (the first at the start, lat 28, lon -16),
  30-50 of them by the land share, then sea seeds for the oceans.
- **Borders follow the coasts**: a point belongs to the nearest seed, but a land
  point measures sea seeds 0.12 rad (~400 km) farther, and the other way round, so
  a province is land or sea and its edge runs along the shore where it can. A
  low-frequency warp (unit-vector amplitude 0.06 at frequency 3, 0.02 at 9) bends
  the straight Voronoi edges.
- **Region** (for names and creatures): `pole` above 58 deg, `corridor` where the
  tidal heat pattern is above 1.6 x its mean (tidal.js), `watched` on the side
  that faces Ithrax (x > -0.1), else `far`.
- **Biome summary** from 41 samples per province: sea, ice, tundra, volcanic,
  highland, desert, steppe, wetland, forest, downs.
- **Danger tier 1-10**: 1 + 9 x (arc from the start / half the circumference)^0.85,
  plus up to 1.5 where the Gloam's still part is stronger than at the start; the
  start's province is always 1.
- **Names**: either a root from the region's syllables with a land word
  ("Durforge Downs", "les Coteaux de Durforge") or an adjective and a land word
  ("the Sleepless Holt"). Unique per moon, case-blind. French agrees in gender and
  number (`frAdj`, `frArt`, `frDe`).
- **Description**: biome line + region line + danger line, both languages.

## Places (`kind`)
Per province, data only, all on land at least 30 m above the sea, inside their
province, 6 km apart at least (20 km between settlements), and never within
`clearKm` of a story place (storyplaces.js) or 40 km of the start (except the two
fixed places).

| Kind | How many | Where | Faction |
| --- | --- | --- | --- |
| `waystation` | the roads' nodes: at least 150 km apart, another wherever land lies more than 260 km from every node (one to 24 a province; ~450-600 on the moon) | below 2,600 m, near the middle of the province first | wardens |
| `village` | 1-2 (0-1 on ice and at tier 8+) | low, moist, near a coast; never on hot ground | folk |
| `archive` | 35 % of provinces (a little more on the Far Side) | higher ground | scribes |
| `shrine` | 12 % + 45 % on the Watched side + up to 40 % near the Nailhead | where the Gloam is strongest | heard |
| `camp` | 1-2 (0-1 on ice and desert) | moist ground, forests | folk |
| `landmark` | 2-4, `sub`: monolith, spire, ringfall_crater, giant_bones, drowned_ruin (coasts), petrified_forest (dry land), vent (hot ground) | by sub | - |
| `dungeon` | 2-5, `dungeonKind`: heard_catacomb under 80 % of shrines (250-400 m off), ringfall_pit beside craters, founder_vault near monoliths and spires, lava_tube or tidal_rift on hot ground, barrows to fill | - | - |

Two fixed places: `waystation_start` (the Warden waystation of firsthour.js) and
`stillwater` (Stillwater Hold, quests.js). atlas.js moves them to where the game
actually built them (`moveFixed`, every 2 s) and builds nothing of its own there.

Names: each kind has its patterns ("Brybrook Waystation", "Nyaun Hunters' Camp",
"the Shrine of the Hum at Eldiheim", ...) in both languages; all unique.

Landmark heights (for line of sight; atlaslandmarks.js builds them this tall):
monolith 14 m, spire 60 m, ringfall crater 16 m (the star-iron shard), giant
bones 30 m, drowned ruin 10 m, petrified forest 18 m, vent 120 m (its plume).
Seen from `sqrt(2 R h_eye) + sqrt(2 R h_object)`: a 60 m spire from 23.7 km at
1.8 m eye height, more from a height (no refraction).

## Speed
The atlas is made once per planet on the main thread. Measured in node on this
machine (4 cores, shared with other jobs):
- with the test map (N = 48): 73-125 ms the first time, 56-68 ms again;
- with the game's own map (N = 256): ~70 ms warm, 130-200 ms cold (JIT and other
  load included); the brief's budget is 200 ms. `generateAtlas(seed, sampler,
  { timing: {} })` gives the time of each phase.
- the world map's province raster (240 x 120) is made the first time you open Tab
  (~30k province lookups).

Per frame: only the landmarks' floating-origin positions (a few groups) and up to
6 settlement pieces placed while a settlement is going up. Everything else runs in
a 0.3 s tick (~3.3 Hz): the province, what is in sight, the places within 60 km
(a grid on the sphere), building and taking down. See the smoke run's numbers.

## In the world (atlas.js)
- **Province banner**: "Entering the Brine Steppes · danger 4" with the
  description, in the UI.md tokens, the first time and again after 40 s away; two
  ticks in a row are needed (no flicker on a border). Event `province_entered`.
- **Discovery**: landmarks when in line of sight (your height over their ground
  counts), waystations within 3 km, settlements within 2 km, dungeons when
  dungeons.js finds their mouth (60 m). Saved per planet in localStorage
  (`talveno-atlas-v1|<planet>`: known places, entered provinces, lit hearths).
  Event `place_discovered`.
- **Settlements** within 1.8 km (waystations 1.5 km) are built from modular pieces
  and props on a dry, flat spot within 400 m (`chooseSpot`), as Stillwater Hold is;
  taken down past 2.6 km. Their pieces are authored: not yours to take down, never
  saved with your builds. Within 150 m their folk come out (a trader, an elder and
  others; names from the region; villagers, Scribes, Heard Cantors or scouts by
  kind), kept near their posts. Talking (E, through factions.js's talk hook) opens a
  word with them; the trader swaps 1 kg of hide or 2 kg of timber for a trail
  ration (0.5 kg, as Stillwater's quartermaster), or 1 kg of ore for six flint arrows
  (Survival). The **notice board** (E) shows
  what `window.__roads.boardFor(placeId, { kind, provinceId, tier, name })` (or
  `board(...)`) returns: notes as strings or `{ title, text }`, each a string or `{ en, fr }`, or "Nothing
  pinned here yet." without the roads. The **fire** is a real fire pit (rest at it).
- **Waystations** get the Warden waystation shell (firsthourmath.js SITE_PARTS)
  with a cold ward-hearth. `waystation_found` is fired when one is found. When
  `window.__roads` is there, E on the hearth is theirs (and `__roads.lit(id)` says
  whether it burns); without it, E relights it here as firsthour.js does (0.5 kg of
  dry wood in Survival; it becomes your respawn point) and `hearth_lit` is fired.
- **Landmarks** are drawn while in your line of sight (at most 45 km), solid and
  clearing the flora within 1.2 km, taken down 4 km past their range.
- **Dungeons** within 4 km are registered with dungeons.js (`register`), dropped
  past 7 km unless carved or you are inside. Creatures by the province's tier and
  region (`spawnTable`), chests +2 item levels a tier.
- **World map (Tab)**: province borders and names faintly (brighter, with the
  tier, once entered), the places you know with an icon per kind.
- **Compass**: the four nearest known places within 15 km (landmarks within their
  sight range), a parchment diamond.

## window.__atlas (the slice 3 contract)
- `ready()`
- `provinces()` -> `[{ id, name, tier, biome, watched, region, names, desc, biomeWord, dir, entered }]`
- `provinceAt(dir)` -> the same record (dir: `[x, y, z]` or `{x, y, z}`, any length)
- `province(id)`
- `places(filter)` -> `[{ id, kind, name, names, dir, provinceId, tier, known, faction?, dungeonKind?, sub?, host? }]`;
  filter: `{ kind (string or array), provinceId, dungeonKind, faction, known }`
- `place(id)`
- `onEvent(fn)` -> unsubscribe. Events: `province_entered` `{ id, name, tier, biome, first }`,
  `place_discovered` `{ id, kind, name, sub, dungeonKind, provinceId, how }`,
  `waystation_found` `{ id, name, dir, pos }`, `hearth_lit`, `board_opened`,
  `settlement_built`, `panel`. Also a `talveno:atlas` DOM event with the same detail.
- `known(id)`, `compassMarks()`, `hearth(id)` (the hearth's world position while
  built), `respawnAt(id)`, `setHearthLit(id, lit)` (for the roads), `built()`,
  `landmarks()`, `perf()`, `goTo(id, m)` (debug: stand m metres from a place),
  `resetPlanet()`.

## Tests and the smoke run
- `node --test tests/atlas.test.mjs`: determinism, under 200 ms, 60 provinces
  covering the moon, unique names in both languages, tiers rising with distance,
  places on land and in their province, spacing, story places kept clear,
  waystation spacing (150 km apart, a neighbour within 400 km, one in every land
  province), discovery save/load (defensive), line of sight, the new dungeon kinds
  (solvable, barrows and the Keystone unchanged), settlement plans.
- `tools/perf/smoke-atlas.mjs` (build command in its header): the real game loop in
  node; teleports to a village, a shrine or archive, a Far Side camp and a
  waystation in four provinces, builds each, meets the folk, opens the board,
  relights the hearth, shows three landmarks, carves two dungeons of new kinds, and
  times the atlas's frame and tick.

## Adding things
- A place kind: its patterns in `atlas.text.js` (`PLACE_PATTERNS`, `UI.kinds`), its
  rule in `generateAtlas` step 5b, a plan in `settlemath.js` if it is built.
- A landmark sub: `LANDMARK_KINDS`, `LANDMARK_H`, a weight and a fit in step 5b,
  a builder in `atlaslandmarks.js` (`KIND`, `LANDMARK_RADIUS`).
- A dungeon kind: dungeonmath.js's ATLAS block (template, `KINDS`, `ATLAS_SPAWNS`,
  `BOSSES`), a name in `dungeons.text.js`, a rule in step 5b.
