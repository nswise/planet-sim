# ACTS: the story of acts 2 and 3 (slice 3)

GAME.md section 2 gives the shape (five Keystones, the Far Side, the Nailhead, four
endings); LORE.md the world. This file is the story bible for what comes after the
first Keystone: who you meet, where, what each place reveals, and how the game
remembers it. Then how it is built. All text is in English and French
(`src/engine/acts.text.js`); the French follows act 1's words: Clef, relais,
Gardiens, Scribes, les Entendus, Chantre, Verset, la Pénombre (Gloam), le Veilleur,
la Mère Creuse, la Cloche Noyée, la Face cachée, la Tête du Clou, Porte-Clou.

## The spine

You were a child who heard the hum. The Wardens' oldest order laid you asleep at a
**cradle-hearth**, a waystation kept by wards, to wake when the Nail failed. The
Nail can be driven home or drawn only by a voice the Choir has heard, and the
Founders' own voices it never heard: they sang it under. So every Verse you speak
makes the Nail more yours, and makes you more the Choir's. You were made to
forget the road so the Choir could not read it out of you on the way.

Act 2 is four Keystones, each cut against one voice of the Choir, each holding a
piece of that truth. Act 3 crosses to the Far Side, where the last Scribes, a man
who did this once before and the Heard's great host are all waiting at the
Nailhead. The shaft stays sealed until slice 5.

## Act 2: The Long Road ("The Four Keystones", `act2`)

Opens when Scribe Hale hands you the Founder Roads' charts (act 1's `longroad`).
The four Keystone quests start together and can be done in any order; reaching
any one of them closes the Long Road (`keystone2_found`). Each runs: reach the
local contact's camp (or find the vault alone), talk or go down, put down the
boss, **relight the Keystone or take its heart**, then learn its truth and tell
the contact (or just climb out if they are dead).

| Keystone | Where (nominal, snapped to land) | Voice | Contact | Boss | Seal | Truth revealed | Relic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Saal's Rift** (`keystone_2`) | lat -1, lon 23: lowlands on the sub-Ithrax ocean, on the equator under the Eye (the tidal corridor) | Saal, the Drowned Bell | **Ottilie Brack**, a rift-diver who salvages the old ringers' bronze; her Jory died ringing the shore bell | **the Tollmass**, that rings where the bell hung (a shoggoth, 0.8 x): every 9 s (6 s when hurt) it tolls, warned 1.4 s ahead: feet off the floor or 14 m away, or 8-13 Health and the Heard meter +2 | HUSH + BELL ("hush the bell and the bell lets you by") | **The Tally of the Bound**: the Founders' own gaoler's record. They did not find the Choir under the bands; they carried it there and nailed the door with a moon | the Drowned Clapper |
| **Oumbra's Fall** (`keystone_3`) | lat 6, lon -74: the crater country of the west where ringfall comes down | Oumbra, the Hollow Mother | **Haskel Tunn**, a dwarf prospector who digs star-iron (and once cracked a lump to find it hollow and warm) | **the Brood-Mother** (a giant spider, 2 x): calls her young every 14 s (8 s), and splits open at 3/4, 1/2 and 1/4 of her life, two more each time | BIND + STONE | **Vessa's Testament**, scratched on Ossuar's own iron: the First Moon was a nail too, and its Bearer, Vessa, drew it out of pity for the starving brood. Ossuar broke; its bones are the rings. "I would do it again. I would do it differently." | Ring of the Hollow Daughter |
| **Ithrax's Crown** (`keystone_4`) | lat 82, lon 40: the north pole, where the aurora lines come down to the ice | Ithrax, the Watcher | **Sister Ilse Varr** of the Pole Watch (nine once; the cold took five, the Crown three) | **the Unblinking** (a choir stalker, 1.4 x): within 24 m its gaze feeds the Heard meter (0.4 a second, 1.5 when hurt); every 10 s (6 s) it steps to 3.2 m from you | VEIL + LIGHT ("hide your light from the Eye, and the door forgets you"); the sight puzzle: the ice throws a lit lamp back, so its cut words read only with your lantern out (L) | **The Cradles**: the last mirror shows you asleep by a cold hearth years before you woke, a Warden laying a cloak over you. Some waystations were never abandoned. The Watcher has known your voice all along | Eye-shut Visor |
| **The Hollow Shelf** (`keystone_5`) | lat -48, lon 125: the Far Side's southern edge, where the fourth voice is closest | the Unnamed | **Anselm Rook**, a Scribe who keeps a vow of silence and writes on a slate | **the one without a name** (a wight, 1.5 x, 3 x life): every Verse within 40 m heals it (a loud one 25 %, any other 8 %); HUSH stills it for 10 s and then every blow tells in full; HOLLOW, the nearest word the Cant has to its name, makes it whole | HUSH + SOFT, and only a quiet Verse (a loud one is refused) | **The Blank in the Wall**: the whole Cant cut round the empty hall, and one word cut out again. The Unnamed is the rest between the Choir's notes, its own silence; its name is the Cant's last word, and spoken at the Nailhead it would hush the Choir, the Gloam and every Verse for good | The Founders' Last Word |

Each Keystone's two seal words are cut on two walls somewhere before the seal
(the deepest side rooms first); one Verse holding both opens it. The contact can
tell you the words as a rhyme, the Codex keeps them. The Tollmass and the
Unblinking are horrors: plain iron does a twentieth, so Ottilie and Ilse tell you
to bring fire, star-iron or a Verse.

Rewards: relit: Wardens +10, folk +4, the Heard -6; taken: the Heard +12,
Wardens -12 (on top of dungeons.js's own +15 / -30 and so on), 2,200 experience
and a storied piece (ilvl 28-37). When all four are done: "What the Keystones
Say" in the Codex, 3,000 experience, and act 3 begins.

## Act 3: The Far Side (`far_side`, then `the_shaft`)

Starts after the four Keystones, or as soon as you walk within 150 km of the
Last Archive. Past the limb the Eye goes under the horizon behind you: no
giantshine, the darkest nights, thin and stale Gloam.

1. **The Last Archive** (lat 12, lon 172, 850 km from the Nailhead, its pillar on
   the horizon from the roof): a stone hall of the Scribes holding what they
   carried out of the Watched lands before the Heard burned the rest.
   **Archivist Seraphine Dole** tells you of the Nailhead, the Wardens' vigil
   there (forty years unrelieved) and the Heard host camped across the road, and
   sends you to the one man who reached the shaft.
2. **Corwen's Hut** (lat -7, lon 172): **Corwen** woke by a cold hearth sixty
   years ago, walked the Long Road (two Keystones relit, one broken), stood at the
   seal and watched it open its eye for him, and could not choose. He tells you
   what you are: a **Bearer**, and why you forgot the road. "Don't make my choice.
   Make yours."
3. **The Heard host** (15-35 km from the Nailhead, on the side towards the
   Archive): thousands camped round an altar under two monoliths, humming one
   note. **Hierophant Idris Vael**: the Founders lied; the Choir was a people put
   in a hole; let it sing. They fight you unless they know you (you took a
   Keystone's heart for the Heard, or swore to them) and you have not sworn
   against them.
4. **The Nailhead** (the Far Side's centre): a pillar of dark light standing up
   out of the plain, seen from about 1,150 km; a ring of sixteen Founder stones
   84 m across, warm ground inside; outside it, the vigil of the Last Lamp:
   **Lamp-Marshal Garrow Penn** and two Wardens, three left of twenty.
5. **The Sealed Shaft**: a ring of black stone and a seal with a gold eye, warm on
   the coldest night. Stand on it: it is shut. It opens when the Nail calls you
   down (slice 5 sets `shaft_open`); the quest waits there.

## The factions' chains (three each; the last is an oath, and only one oath)

- **Wardens**: *Hearths on the Long Road* (relight two waystations of the Founder
  Roads, or a later Keystone; tell Ilse or Penn), *The Turned Lamps* (Ilse: put
  down four Cantors who were Wardens once; the word LONG), *The Last Lamp* (Penn,
  once the Turned are down and the Wardens trust you: the nail stays in, whatever
  it costs, and whoever drives it does not come back up).
- **Scribes**: *What the Walls Say* (read two inscriptions in the later
  Keystones; Rook or Dole), *The Cut Word* (Rook teaches a Verse so soft the Shelf
  does not hear it, by his fire; the word OMEN), *The Last Margin* (Dole, once the
  lesson is learned and the Scribes trust you: the last word, spoken well, and the
  Cant fading from every mouth).
- **The Heard**: *The Hum Answers* (at The Hum or above: Ide Marr, Cantor, sister
  of the Turned Lamp of the first Keystone, by Haskel's camp; speak one loud
  Verse), *Open Doors* (take any later Keystone's heart; Ide or Vael; the word
  DREAD; the Host knows you), *The Host Marches* (Vael: swear to the song: when the
  shaft opens, you open it for them).

Swearing one oath (`sided_with` = wardens, scribes or heard) closes the other
two: their offers go, and an oath quest started otherwise fails.

## The ledger (what the ending reads; storymath.js `ledger`, kept by acts.js)

In the quest book: flags `keystone1_relit` / `ks1_plundered` and `ks2_relit` ...
`ks5_plundered`, `heard_ever` (the Heard meter reached Heard once), choices
`relit_count`, `plundered_count`, `sided_with`, and the endings it allows as
flags `ending_redrive`, `ending_hush`, `ending_draw`, `ending_carry`:

- **Re-drive the nail** (Wardens): not sworn to the Heard, and one Keystone relit
  or sworn to the Wardens.
- **Hush the Choir** (Scribes): not sworn to the Heard, the Hollow Shelf done, at
  least three of the four truths in the Codex and 16 words of the Cant.
- **Draw the nail** (the Heard): sworn to them, or three hearts taken, or ever
  Heard.
- **Carry it** (the hidden fourth): all five Keystones relit and never Heard.

## The people (where they stand)

| Person | Where | Faction | Species (for now) |
| --- | --- | --- | --- |
| Ottilie Brack | Saal's Rift, the diver's camp | folk | villager |
| Haskel Tunn | Oumbra's Fall, the prospector's camp (with his forge) | folk | dwarf |
| Ide Marr | a little apart from Haskel's fire (gone once you are sworn against the Heard) | Heard | Cantor |
| Sister Ilse Varr | Ithrax's Crown, the Pole Watch's tower | Wardens | warden |
| Anselm Rook | the Hollow Shelf, a Scribe's cell beside a Founder seal | Scribes | scribe |
| Archivist Seraphine Dole, a copyist | the Last Archive | Scribes | scribe |
| Corwen | his hut | folk | traveller |
| Hierophant Idris Vael and three of the Host | the Heard host's camp | Heard | Cantor |
| Lamp-Marshal Garrow Penn and a Warden | the vigil at the Nailhead | Wardens | warden |

## How it is built

### Files
- `src/engine/storyplaces.js` (shared with the atlas and the roads): the
  nominal places, their snapKm and clearKm. Nominal points were checked against
  the default world's baked map (plates, erosion, rivers: the ground the game
  really has), so each snaps within its clearKm there.
- `src/engine/storymath.js` (pure): snapping (`snapPlace`: dry, flat sites in
  widening bands, deterministic per planet), the derived sites (`deriveSites`:
  each Keystone's contact 0.3-0.7 km off, the settlements' frames facing the
  Nailhead, the Heard host 15-35 km out), the settlements' layouts and posts, and
  `ledger`.
- `src/engine/keystonemath.js` (pure): the four Keystone kinds (templates,
  pools, spawns, bosses with patterns, seals of two words, relics, themes),
  `bossStep` / `bossHears` / `bossTakesFull`, `opensSealEdge`. dungeonmath.js
  merges them (a marked ACTS block); keystone_1 and the barrows are unchanged.
- `src/engine/acts.data.js`, `src/engine/acts.text.js`: the quests, people,
  conversations and Codex of acts 2 and 3 (QUESTS.md format), EN and FR.
- `src/engine/acts.js`: the browser side (below). `window.__story`.
- Tests: `tests/acts.test.mjs`; smoke run: `tools/perf/smoke-acts.mjs`.

### acts.js in the game
- Snaps the story's places once per planet, one a frame (each a few ms; about
  50 ms in all on the default world in node), then the sites; saved in
  `talveno-story-v1-<fp>`.
- Gives the four later Keystones to dungeons.js (`__dungeons.addSites(fp, sites)`,
  op-id slots 9002-9005): carved within ~300 m, furnished within 350 m, their
  spires seen from 60 km, like the first.
- Builds the settlements near you (within 900 m; gone beyond 1.4 km), six pieces
  a frame, from the game's prefabs (ids `fh:s:`, `authored`: not in your save,
  the builder cannot remove them, undo skips them). The shaft's seal is its own
  authored prefab (a disc you can stand on). quests.js spawns the people at their
  posts (STORY_POSTS merged into holdmath.js POSTS) as at Stillwater.
- The pillar: two cylinders (a dark core, an additive violet fringe; alpha fading
  up the height), 200 km tall, no fog, drawn within 1,300 km of the Nailhead,
  radius 0.0018 x distance (3 px wide on a 1080p screen at any range), the core
  hidden when you stand in it.
- Once a second: the Keystone quests catch up with what their dungeons already
  saw; the ledger; world flags `near_archive`, `roads_lit_2` (window.__roads,
  guarded, read every 5 s), `far_side`; the Heard host turns on you (Survival,
  within 35 m) unless it knows you.
- `window.__story`: `places()`, `place(id)` ({ id, name, kind, voice, dir, km,
  dry, flat }), `site(name)`, `pos(id)` (a Keystone's dungeon entrance once there),
  `placesNear(pos, r)`, `flags()`, `ledger()`, `ready()`, `perf()`, `goTo(id)`.

### Changes outside the new files (all marked ACTS)
- `main.js`: one import, one install line after the quests'.
- `quests.data.js`, `quests.text.js`: one block each merging the acts' tables.
- `quests.js`: four hook lines (story sites for the posts, `story:` places, the
  story's world flags, story places near a Verse).
- `dungeonmath.js`: the merge block, two-word seals in the generator and checks.
- `dungeons.js`: every Keystone kind (was `=== 'keystone'`), `addSites`, rune and
  spire colours per Voice, each Voice's rooms dressed (ice mirrors, star-iron
  crystals and egg sacs, the bronze bell, the Cant in bands round the empty hall),
  two-word and quiet seals, the four bosses' patterns, the Unnamed hearing Verses,
  each Voice's relic in its reliquary, each heart and Keystone its own name, the
  Crown's inscriptions read only with the lantern out (`readsInDark`, main.js's
  lantern through `window.__moon.lighting()`, guarded).
- `dungeons.text.js`: the names, bosses and lines of Keystones 2-5, EN and FR.

## Not done / limits
- Nothing here has been seen on a screen (no browser): the pillar, the dressed
  rooms, the settlements, the seal.
- The bosses are existing creatures under new names and patterns; the toll and
  the gaze speak through toasts and the body's harm, not their own sound or light.
- The Heard host's march along the roads, ringfall and journeys belong to the
  roads (ROADS); the host camp here is fixed by the Nailhead.
- The shaft opens in slice 5 (`shaft_open`); the endings themselves are slice 5.
- People stand at their posts only when you are near (as at Stillwater).
