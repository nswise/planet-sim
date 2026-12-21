# Quests, the journal, conversations and act 1 (slice 2)

GAME.md section 2 (act 1) made playable: a quest system with a journal, a tracker
and markers, conversations with named people, Stillwater Hold, and the act-1 chain
to the first Keystone with three side quests. No new key.

## Files
- `src/engine/questmath.js`: the pure core (tested in node): the `QuestBook`
  (quests, stages, objectives, branching, failure, rewards, the Codex, saves),
  conditions (`checkCond`), the dialogue rules (`openNode`, `repliesOf`,
  `chooseReply`), `validateQuests`, the text helpers.
- `src/engine/quests.data.js`: act 1 as data: `QUESTS`, `NPCS`, `DIALOGUES`, `CODEX`.
- `src/engine/quests.text.js`: every word, English and French side by side.
- `src/engine/holdmath.js`: where Stillwater Hold and the Hollow Cairn go, their
  layout, and where people stand (pure, tested).
- `src/engine/quests.js`: the browser side: the book per planet and mode, the
  game's events in, rewards out, placing the Hold, the named people, talking,
  markers. `src/engine/questui.js`: the tracker, the conversation panel, the journal.
- Tests: `tests/quests.test.mjs` (also runs quests.js in node with the real
  WorldObjects, firsthour.js and body.js and drives the act-1 chain by fake events).

## Playing it
- **E** on a named person (Captain Isra Venn, Maud Callow the quartermaster, Scribe
  Teodric Hale, Wenna Sloe, and later Aldo Sloe and Cantor Merrow) opens a
  conversation: their name and calling in their faction's colour, what they say,
  two to four answers. Click an answer, or press **1-4** (only while the panel is
  open); **Escape** leaves; walking more than 7 m away ends it. Anyone else keeps
  the one line factions.js gives them. A faction that hunts you does not talk: its
  people fight or run as before.
- **The tracker** under the compass shows the followed task and what to do now,
  with the distance when it points at a place. It hides with the settings' tracker
  HUD part (the same switch as the first-hour list), with H, and behind menus.
- **Markers**: gold diamonds on the compass bar (the followed task bright, others
  dim, at most four) and on the world map (Tab) with their distance.
- **The journal**: pause menu > Journal, or the Journal button at the bottom of the
  pack drawer (I). Tasks (under way, behind you; the current step, its objectives,
  a short log of what happened, Follow to choose the tracked task) and the Codex
  (lore unlocked by discovering things, grouped: the world, its people, places, and
  each dungeon found). Escape or Close shuts it.
- **Language**: everything follows the front end's story-text language setting
  (English / Français), and switches at once.
- **Creative**: quests run the same; experience is Survival only (progression.js),
  items into the pack are Survival only, standing, words and gear still come; the
  hunt needs no hides and Maud trades only in Survival.

## Act 1
1. **The Cold Hearth** (starts by itself): the first hour's steps are its stage:
   relight the hearth and read the Founder Seal (eating, the stone axe and the Wink
   are shown as optional, ticked from the first-hour checklist). A waybill under the
   Warden's cache names Stillwater Hold.
2. **Stillwater** (starts after the Cold Hearth, or when you first come within
   160 m of the Hold): reach the Hold, meet Captain Venn. Fails if she dies.
3. **The Breached Keystone** (Venn's offer): ask Scribe Hale (he gives the Founder
   word ANCHOR and the way), find keystone_1, go in, put down what keeps it, then
   **relight it** (Wardens +15, folk +5, the word WHEN, a storied item) or **take its
   heart**, then bring the heart to Venn (Wardens +6, Scribes -6, a heater shield)
   or to Hale (Scribes +15, Wardens -10, the word DEEP, a tuning bar). Flags
   `keystone1_relit`, `heart_to_wardens`, `heart_to_scribes`, `act1_done` remember it.
4. **The Long Road** (act 2's door, opened by the Keystone's end): Hale's charts of
   the Founder Roads and the other four Keystones; then "find the second Keystone"
   (flag `keystone2_found`, for slice 3 to set).

Side quests:
- **The Hum at the Cairn** (Wenna Sloe at the fire): her brother Aldo followed a
  Heard Cantor to the Hollow Cairn. Talk to Merrow: fight (kill Merrow), bargain
  (speak one loud Verse at the cairn: Heard +6, and the Choir hears it), or, at The
  Hum or above, "I hear it too" (Merrow lets him go and leaves). Killing Merrow
  outright also frees him. Then Aldo, then Wenna (her mother's Nail charm). Fails if
  Aldo or Wenna dies.
- **Lights in the Barrow** (Maud, only offered when the dungeon system is there):
  discover any `barrow_*`, kill its boss or take its relic, tell Maud.
- **Hides Before the Long Night** (Maud): kill two of wolf, goblin, orc, giant
  spider or troll, carry 2 kg of hide (Survival), hand it to Maud (an oiled cape).
- Maud also trades: 1 kg of hide for a trail ration, 1 kg of ore for six flint arrows.

**ACTS (slice 3):** acts 2 and 3 and the three faction chains are in `acts.data.js` /
`acts.text.js`, merged into these tables; their places are `story:<id>` (acts.js,
`window.__story`: the Keystones, their contacts' camps, the Last Archive, the hermit,
the Heard host, the Nailhead, the shaft). ACTS.md is the story.

## Stillwater Hold and the Hollow Cairn
Placed once per planet (seed: the planet fingerprint; saved in
`talveno-quests-sites-v1-<fp>`, so it never moves), **1.5 to 3 km from the starting
waystation** (`firstHour.siteInfo().dir`), on dry land (every sample's water surface
at least 0.6 m under the ground and the ground above sea level), as flat as the
ground allows over the 40 m site (spread at most 3.2 m; else the flattest dry spot),
leaning towards the bearing away from the sub-Ithrax point (the way to the Far Side,
where the contract puts keystone_1). The gate faces the waystation.

Layout (holdmath.js `holdLayout`, site frame x right, z towards the gate): a timber
palisade 32 m square with an 8 m opening (30 modular pieces, each on its own
ground), the captain's hall (8 x 8 m, timber, a door, flat plank roof), the store
(4 x 4 m), the Scribe's archive (4 x 8 m, ashlar), a lookout (posts, deck at 3 m,
breastwork, a lantern), a well, a lit fire pit (rest and warmth work there as at any
fire pit), a forge, crates, lanterns at the gate and a Founder seal by the back wall.
78 objects with the cairn. Buildings share a base (their lowest ground less 5 cm)
so the walls line up. The Hollow Cairn (an altar, a monolith, an arch) is 0.7-1.4 km
from the Hold, away from the waystation.

They are placed through `worldObjects.place(..., { save: false, id: 'fh:q:...' })`,
eight a frame: never charged, never in the player's save (firsthour.js filters
`fh:` ids out of `exportScene`), the builder cannot delete them (a status line says
why) and undo skips them. If something clears them (Clear all), they come back.

The people: spawned persistent (`livingWorld.spawn(..., { persistent: true })`)
when you are within 450 m of their post, put away beyond 700 m, walked back to their
post when they wander more than 4 m (their mind's `home` mode), put back if more
than 40 m off while you are not looking (30 m away), turned towards you when you are
close or talking. A named person who dies stays dead (saved); quests that need them
fail. Merrow (a Heard Cantor) is left to factions.js's own cult behaviour. Aldo goes
home to the Hold once freed.

## The data format (to add a quest)
A quest in `QUESTS`:
```js
my_quest: {
  id: 'my_quest', kind: 'side' | 'main', act: 1,
  title: 'q.my_quest.title', summary: 'q.my_quest.summary', giver: 'quartermaster',   // giver: an NPCS id (journal shows "from ...")
  autoStart: <condition>,            // optional: starts itself when this holds
  start: 'first',
  stages: {
    first: {
      text: 'q.my_quest.first',      // the journal's line for this step
      need: 'all' | 'any' | 2,       // default 'all' (of the objectives that are not optional)
      objectives: [ { id, type, text, ...params, optional?, hidden?, when?, place?, log?, onDone? } ],
      onEnter: [effects], onDone: [effects], rewards: [effects], log: 'key', failIf: [conditions],
      next: 'second' | { objId: 'stage', 'objId=option': 'stage', default: 'stage' },
    },
    win: { end: 'done', rewards: [...] }, lose: { end: 'fail' },
  },
  rewards: [effects],                // on completion
  failIf: [ { npcDead: 'wenna', log: 'my_quest.log.wennaDead' } ],
}
```
Objective types (events come from the game, states are checked four times a second):

| type | params | done when |
|---|---|---|
| go | place, r (m) | you are within r of the place |
| talk | npc, topic? | a conversation with that person (any, or the reply that fires that topic) |
| kill | species (id, list, 'prefix*') or npc, count? | you kill it (livingWorld.onCreatureKilled) |
| collect | item (pack id) or kind, kg | you carry that much |
| craft | recipe | you make it (survival.crafter.produce) |
| dungeon | ev (discovered, entered, room_cleared, boss_killed, relic_taken, keystone_relit, left), dungeon (id or 'barrow_*') | the dungeon system says so |
| verse | cls ('loud', 'seal', 'plain')?, word?, near? (a place: spoken within 80 m of it) | you speak such a Verse (cant.onVerseHeard) |
| heard | tier (0-4) | the Choir stage is at least that |
| choose | choice, options? | a dialogue reply made that choice (the value picks the branch) |
| flag | flag | a world flag (`fh.lit`, `fh.seal`, `fh.cache`, `fh.note.<id>`, `fh.eat`, `fh.axe`, `fh.wink`) or a quest flag |
| standing | faction, min?, max? | your tier with that faction |
| event | event | a named game event (`word` when a word is learned) |

Places: `waystation`, `hold`, `cairn`, `npc:<id>`, `dungeon:<id>` (or `dungeon:barrow_*`,
the nearest one). An objective points the markers at `place`, or at its person or
dungeon.

Conditions (`when`, `autoStart`, `failIf`, dialogue): `{ quest, state, stage }`,
`{ flag }`, `{ notFlag }`, `{ standing: { faction, min, max } }`, `{ heard: { min, max } }`,
`{ calling }`, `{ has: { id | kind, kg } }`, `{ mode }`, `{ dungeons: true }`,
`{ choice, option }`, `{ npcDead }`, `{ npcAlive }`, `{ all: [] }`, `{ any: [] }`,
`{ not: {} }`, or a list (all of them). Anything unknown is false.

Effects (lists): `{ start }`, `{ flag }`, `{ unflag }`, `{ codex }`, `{ log, a }`,
`{ choose: { id, option } }`, `{ event: {...} }`, `{ fail }`, `{ track }` run in the
book; `{ xp }`, `{ item: { id, name, kind, kg } }`, `{ gear: { base | rarity, ilvl } }`,
`{ standing: { faction: delta } }`, `{ word }`, `{ take: { id | kind, kg } }`,
`{ toast: key }`, `{ provoke: npc }` go to the game (quests.js runs them through
progression, the pack, items.give, factions, cant.discoverWord). Any effect may carry
`when`.

A person in `NPCS`: `{ species, post (holdmath.js POSTS), faction, dialogue, name, role,
when?, moveTo?: { when, post } }`. A conversation in `DIALOGUES`: `{ npc, start: [{ when?,
node }] (the first that holds; the last has no condition), nodes: { id: { lines: [keys],
replies: [{ text, when?, effects?, next? }] } } }`; one to four replies, one always shown,
no `next` ends it. `{dist:<place>}` in a line becomes "2.1 km to the north-west". The
meeting itself fires `{ type: 'talk', npc }` (after the opening node is chosen); a reply
fires a topic with `{ event: { type: 'talk', npc, topic } }`.

Text: add every key to `quests.text.js` with `en` and `fr` (`{0}` arguments the same in
both). Default log keys: `<quest>.log.start`, `.done`, `.fail`. The tests check every key
has both languages, every reply leads somewhere, every reward names something real.

## For other modules
- `window.__quests`: `start(id)`, `state(id)` ('none', 'active', 'done', 'failed'),
  `stage(id)`, `onEvent(fn)` (fn({ type: 'started' | 'stage' | 'objective' | 'done' |
  'failed' | 'codex', id, stage, objective, entry }); returns an unsubscribe),
  `event(ev)` (push a game event in: `{ type: 'kill', species, npc }`, `{ type:
  'dungeon', ev, id }`, `{ type: 'talk', npc, topic }`, ...), `openJournal()`,
  `compassMarks()`, `siteInfo()` (the Hold's and the cairn's places), `talk(npcId)`,
  `reply(i)`, `dialog()`, `perf()`, `resetPlanet()`, `book` (the QuestBook).
- The dungeons (slice 2 contract): read guarded from `window.__dungeons` (`list`, `get`,
  `onEvent`), checked every second, so it works whichever is installed first.
- factions.js asks `FX.talkHook(agent)` first in its talk (named people open a
  conversation), `FX.promptHook(agent)` for the prompt, and gives `FX.applyDeltas(deltas)`.

## Changes outside the new files (marked "QUESTS hook")
- `main.js`: one import, one install line after the front end's.
- `factions.js`: three lines (talkHook, promptHook, applyDeltas).
- `ui/frontend.js`: Escape asks `__quests.takeEscape()` first; a conversation or the
  journal counts as a panel that keeps the mouse (no pause); a Journal button in the
  pause menu.
- `ui/hud.js` and `ui/compass.js`: quest markers on the compass bar (gold).
- `world.html`: the QUESTS style block.
- `tools/perf/smoke-main.mjs`: a QUESTS block (walks into the Hold, prints the cost).

## Costs
In node (real clock, the main-loop smoke run beside the Hold with its six people):
about 3 µs a frame on average, 0.16 ms at most on its 4 Hz tick. Placing the Hold:
eight pieces a frame for about ten frames, once per planet. Nothing per frame
allocates; the tracker and markers are rebuilt four times a second, the journal only
while open and changed.

## Not done / limits
- Not seen on screen (no browser here): the Hold's look (walls, floors used as flat
  roofs, the door), the panels, the tracker's place under the compass, the markers.
- The dungeon events come from the dungeon builder (another branch); until it is
  merged the Keystone waits at "find the first Keystone" and the barrow task is not
  offered. Tested with a stand-in.
- Named people are spawned only near you, so a quest giver far away is not simulated.
- The Hold's buildings use flat timber roofs (floors on the walls): sloped roofs and
  gables were left out to be sure the pieces meet without seeing them.
- The pause-menu button is labelled from the quest text (English or French).
- The settings' "tracker" HUD switch still reads "First-hour tracker"; it hides both.
