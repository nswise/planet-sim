# The Founder Roads (slice 3)

The moon is 3,390 km round: the Founders crossed it on stone roads between warded
hearths. This part of slice 3 gives the game those roads, the waystations you relight
along them, journeys with their days and dangers, the world's own events (ringfall,
the Heard's host on the march) and the notices on settlement boards. GAME.md sections
3-4 are the design; this file is how it works.

## Files
- `src/engine/roadmath.js`: the pure core (no three.js, no browser): the graph, paths,
  journey days / food / danger, the day's events, ringfall craters, the host's march,
  bounties and the quests they become, the cache of the network, the save. Tested in
  `tests/roads.test.mjs`.
- `src/engine/roads.js`: the browser half: building the network a slice a frame, the
  worn track and road-stones near you, hearths, the waystation's map, the journey
  screen, events in the world (ambushes, craters), boards, rumours, `window.__roads`.
- `src/engine/roads.text.js`: every line, English and French. Bounty words (which
  carry place names) are `BOUNTY_TEXT` in roadmath.js.
- `tools/perf/smoke-roads.mjs`: the smoke run in the real frame loop (below).
- Hooks outside these files, all in marked "ROADS hook" blocks: `main.js` (one import,
  one install line), `world.html` (one CSS block, the front end's tokens only),
  `ground.js` + `groundoverlay.js` (the worn-track overlay texture, beside the burn
  and puddle overlays), `quests.js` (`registerQuest`, `placeHooks`, `labelHooks`,
  `loadHooks`), `musicscore.js` (the `journey` cue). No new key.

## The network
- **Nodes**: the waystations of `window.__atlas.places({ kind: 'waystation' })` (the
  starting one is `waystation_start`), then the story places of `storyplaces.js`
  (Keystones 2-5 and the Nailhead). With no atlas (or before it is ready) a fallback
  lattice of waystations every ~300 km on land stands in, and the network is rebuilt
  when the atlas comes.
- **Roads**: near neighbours (at most 560 km apart) joined by the relative-neighbourhood
  rule (no road a-b where some c is nearer to both), so each waystation has a handful
  of roads and none cross a third. Each road's land is sampled every 12 km
  (`terrain.groundWater`): a road whose longest stretch over water is more than 45 km
  is dropped; one with less water is a **causeway** (slower going: 20 km a day).
  Pieces left apart are joined by their cheapest links (water counts four times):
  those over water are causeways too. The result is one network.
- **Spurs**: each story place joins its two nearest waystations (land first). Spurs are
  how the Keystones and the Nailhead hang off the network; journeys do not use them
  (you walk the last stretch).
- Built a slice a frame (2 ms budget; each road's land check yields every 8 samples, so the
  longest slice measured 2.55 ms in node), then
  cached per planet in localStorage (`talveno-roadnet-v1-<fp>`, checked against a
  signature of the nodes, so a changed atlas rebuilds it). 673 nodes and 731 roads in
  the smoke run, 251 ms of slices in all.

## Near you
- **The worn track**: a 768 m ground overlay (256 x 256 texels of 3 m) around you, redrawn
  when you have moved 110 m (0.2-1.4 ms in node): packed bare earth along each road's great
  circle, with a few metres of meander so it reads as a track and not a ruled line,
  faded under snow and rock (ground.js). Spurs have no track (the last stretch is yours).
- **Road-stones**: a dark Founder post 1.3 m high every 2 km, 2.2 m beside the road, within
  1.6 km of you (one instanced mesh, at most 48), so a road can be followed on foot.
- **Hearths**: the starting one is firsthour.js's. An atlas waystation's ward-hearth is
  the atlas's (`hearth(id)`, else a `warden_ash_ring` found within 40 m); with neither,
  roads.js puts its own cold ring down when you come within 600 m.

## Lighting a waystation
E on a cold hearth with 0.5 kg of dry wood (`HEARTH_FUEL_KG`; free in Creative) relights
it: it joins your network, you wake there after a fall (Survival: `body.run.setHearth`,
at the atlas's `respawnAt(id)` when it has one) and it becomes a lit fire pit, which
creatures keep away from and the body rests by (creaturehunt.js, body.js): resting there
is safe-ish. The starting waystation joins when firsthour.js's hearth is lit. Lit
hearths, roads walked and the rest are saved per planet (`talveno-roads-v1-<fp>`).

## The waystation's map and journeys
E on a lit hearth (or the "Roads from ..." button on the world map, Tab, when you stand at
a lit waystation) opens the waystation's map: a small map of the roads 900 km round and
the lit waystations you can reach, each with its distance, days on the road, food and
danger, and the cold hearths one or two roads away.

**What you may journey to**: a lit waystation, along roads whose two ends are both lit,
or along roads you have walked (from one waystation to the next on foot, or on an
earlier journey). A road counts as walked when you covered at least 60 % of its length
since the last waystation (walking, riding or flying low); a jump of more than 1.5 km in a
quarter second (a teleport, a journey's drop, flight faster than 6 km/s) starts that count
again. So a cold hearth can be reached by journey only back along a road
you walked to it.

**Days**: 30 km a day on a road (5 km/h, the usual planning pace and Naismith's flat
rate, for six hours of walking with halts; a Roman legion's normal day was 20 Roman miles,
29.6 km, Vegetius I.9), 20 km a day on a causeway.
**Food**: Pandolf et al. (1977) load-carriage energy, M = 1.5 W + 2.0 (W + L)(L/W)^2 +
eta (W + L)(1.5 V^2 + 0.35 V G), with the moving terms scaled by g / 9.81 (7.8 m/s^2),
eta 1.1 on a dirt road and 1.2 on a causeway, plus 8 h of sleep at 0.95 met and the
rest of the day in camp at 1.2 met. That is about 3,400 kcal a day with a 10 kg pack,
shown as kg of trail ration (3,600 kcal/kg). The 200 km road out of the start in the
smoke run: 7 days, 6.6 kg of food.
**Danger**: the province tier (atlas `provinceAt(dir).tier`) where each day's march
ends, raised by up to 2 where the Heard's host is within 140 km.

**The journey screen**: the road passes a day every 1.25 s; the game clock moves a day
(the sky turns with it, through `body.timeSkip`); in Survival the pack's food is eaten,
richest first, keeping the food bar up, never below 15 (the "hungry" warning, not
"starving"), and the day's walk tires you to at most 80 (under "worn out"); the music
plays its `journey` cue (D Aeolian at 56 a minute, a plucked string on every half beat:
a walker's cadence). Nothing can hurt you on the screen. "Stop here" leaves the road at
the last day's camp. Arriving puts you a step from the destination's hearth, and the
roads you took count as walked.

**Each day may roll an event** (chance 16 % + 3.5 % a tier, at most 62 %, +18 % near the
host; seeded by the journey and the day, so a journey replays the same), weighted by the
region crossed:
| Event | Weight | What happens |
| --- | --- | --- |
| Ambush by beasts | 2 + 0.45 x tier | species by tier (wolves by the start; trolls, spiders, wights further; Choir stalkers, Mi-Go on the Far Side); **Fight** drops you in the world at that spot with 2-4 of them (one troll or star-spawn alone) |
| Ambush by the Heard | 0.4 + 0.15 x tier, + up to 5 near the host | 2-4 Cantors, the same |
| Ringfall | 1.4 x Watched share | a fresh crater 40-160 m off the road: go to it (dropped beside it) or walk on |
| A lost traveller | 1.6 + 0.8 near settlements | share 0.5 kg of food (folk +3) or point the way (25 XP) or walk on |
| The Wink | 3.2 x Watched share x 0.4 (one eclipse per 60.4 h solar day) | you camp it out: your core cools to 35.6-36.4 C (cold, short of the freezing warning) and the Heard meter takes 18 |
| A Heard procession | 0.3, + up to 6 near the host | you watch it pass; the host is marked on your map |
| A carter | 1.2 + 1.6 near settlements (x 0.35 past tier 6) | trade 1 kg of ore, hide or metal for food (Survival), or ask for news (a crater nearby, or where the host was seen) |

After an event that drops you in the world, the world map (Tab) has "Take up the road
to ..." once no enemy is within 30 m; walk more than 3 km from that spot and the journey
is over.

## World events
- **Ringfall craters**: a seeded schedule per planet, one every 2-5 game days somewhere
  on land on the Watched side (x > 0.12, under Ithrax), 6-14 m across, a fifth as deep as
  wide (Melosh 1989, simple craters), with 2-10 kg of star-iron in 3-6 lumps (nickel-iron
  meteorites of 0.1-5 kg are the usual finds in small craters). The newest 14 are kept.
  A crater is marked on the world map once seen (within 6 km) or heard of (a rumour, a
  carter's news). Within 650 m it is carved into the voxel ground (a subtracting sphere,
  through the same edit pipeline as digging, under the dungeons' op ids) and its lumps lie
  in the bowl: E takes one into the pack as star-iron (`pack.addMineral`; Survival). What is
  taken is saved. Journey craters (the Ringfall event) are kept too (the last 8).
- **The Heard's host**: from the waystation nearest its muster point (lat 6, lon -96, where
  the Watched side meets the Far Side) along the roads to the Nailhead, setting out on the
  sixth game day at 16 km a day (slower than a walker: Engels 1978 puts Alexander's army at
  about 19 km a day; this is a host of pilgrims and carts). Where it is within 140 km, danger
  is higher and Heard ambushes and processions far likelier. It shows on the world map once
  seen or heard of.
- **The clock**: the roads keep their own game hours since your first visit (real time,
  resting by a fire at the body's rest rate, and the journeys' days).

## Bounties and rumours
- **Boards**: every atlas settlement (village, archive, shrine, camp) has a notice board
  (the atlas builds it; E on it is ours) and every waystation a Wardens' board (we put it
  4.5 m from the hearth). A board posts 3 notices, the same for 6 game days, then new ones,
  made from what lies within 80 km (atlas places, waystations):
  **clear** a dungeon (its boss), **hunt** a marked beast (by tier) at a lair 2-14 km out,
  recover a Warden's **cache**, **escort** a pilgrim to a waystation, shrine or village,
  follow a lost **relic**'s rumour to a landmark, shrine, archive or dungeon.
  Each names its place and reward (XP 60 + 35 x tier + 4 x km, gear of item level
  8 + 3 x tier, standing with the board's faction).
- **Taking one** (at most 4 under way) makes it a quest: `window.__quests.registerQuest(def,
  text)` (QUESTS.md format, `bounty: true`, act 0, side), started and tracked, with its
  places `roads:<placeId>` resolved by our place hook so the compass and map markers work.
  The marked beast (a 1.25 x `persistent` creature named `bounty:<id>`), the cache (a crate)
  and the pilgrim (who follows you; their death fails the notice) are spawned when you come
  near. Done: go back to the board. Taken notices are saved with the roads and registered
  again before the quest book loads.
- **Rumours**: folk (factions `folk`, not the named people) have a road rumour about one day in
  two: a board's task nearby, a fallen crater (now marked on your map), where the host was
  seen, a cold hearth to relight, or a word about keeping to the stones.

## The contract: `window.__roads`
- `network()` -> `{ source: 'atlas' | 'fallback', nodes: [{ id, kind: 'waystation' | 'story',
  name, dir, lit }], edges: [{ id, a, b, km, seaKm, kind: 'road' | 'causeway' | 'spur', walked }] }`
  or null while it builds.
- `lit(id)`, `light(id, free = true)`, `journey(fromId, toId)` -> `{ ok, km, days, rationKg,
  dangerMax, path }` or `{ ok: false, reason }`, `travel(fromId, toId)` (starts one),
  `state()`, `answer(choice)`, `resume()`, `stop()`, `arrive()`, `suspended()`.
- `onEvent(fn)`: `network_ready`, `lit`, `road_walked`, `journey_start`, `journey_day`,
  `journey_event`, `journey_suspended`, `journey_abandoned`, `arrived`, `crater_seen`,
  `star_iron`, `bounty_accepted`. Returns an unsubscribe function.
- `craters()`, `host()`, `region(dir)`, `day()`, `bounties(settlementId)`, `accept(bountyId)`,
  `accepted()`, `boardFor(settlementId)` (plain notes `{ id, title, text, taken, done }` for
  the atlas's own board panel), `openBoard(id)`, `openMap(id)`, `rumour()`, `perf()`.
- Debugging: `setHost({ startDay, kmDay })`, `resetPlanet()`, `targets()`, `interact()`.

### What the roads read from the atlas (all guarded)
`places()` / `places({ kind: 'waystation' })`, `place(id)`, `provinceAt(dir)` (`tier`,
`watched`, `name`, `biome`), and where present `hearth(id)`, `respawnAt(id)`,
`setHearthLit(id, lit)` and `boardAt(id)` (`{ x, y, z }` of the board at eye height). Until the
atlas offers `boardAt`, the roads look for its board among its built items. The atlas reads
`__roads.lit(id)` for how to show a hearth and leaves E on hearths to the roads when we are
here.

## The smoke run
```
npx esbuild tools/perf/smoke-roads.mjs --bundle --platform=node --format=esm \
  --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
  --loader:.txt=text --outfile=/tmp/smoke-roads.mjs --log-level=error && node /tmp/smoke-roads.mjs
```
With a stand-in atlas (waystations round the start, two villages, a dungeon), in the real frame
loop: the network builds, the first hearth is lit (firsthour.js), a neighbour is lit, its map
opens from E, a journey runs with an event forced every day (ambushes fought in the world, the
journey taken up again), arrival at the destination, a crater's star-iron taken, a road walked
fast (stones, the worn track), a bounty taken from a village board as a quest; 0 errors.

Measured (node, real clock, last run): the roads' frame 0.002-0.04 ms on average; 0.38 ms at
most while moving 25 m a frame (a track redraw, once per 110 m, 0.33 ms at most); 2.0 ms at
most on the journey screen's frames (a day's turn, an event's jump into the world); network
build slices 2.55 ms at most (251 ms in all, once per planet, then cached); one-off E actions
(opening the map: 12 journey plans) up to 2.5-4 ms in earlier runs.

## Not done yet / for later
- The board, the map and the journey screen are DOM panels; nothing here was seen in a
  browser by the builder (node only).
- Craters' star-iron is loose lumps taken with E (meteorites lie loose), not the worker-placed
  outcrops that dig mode chips.
- Escorted pilgrims follow by being set beside you when they fall far behind.
- A causeway is drawn as an ordinary track; there is no stone causeway mesh over the water.
