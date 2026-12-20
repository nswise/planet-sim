# TALVENO: game bible

This is the design that every system, quest and asset answers to. LORE.md stays the
background of the world; this file decides what the player does with it. ROADMAP.md
splits it into playable slices up to 8 January 2027.

## 1. The pitch

A first-person survival RPG on a full-size iron moon. Talveno is a Founder-forged nail
driven into the sky to pin down the Choir that lives inside the gas giant Ithrax. The
nail is failing. You wake at a dead Warden waystation on the Watched side, under the
Eye, with one weapon and no memory of the road that brought you here. The Choir is
calling every speaker of the Cant to the **Nailhead**, the place on the far side of
the moon where the Founders drove the nail. So are you. The whole game is that
journey: about 10,600 km, half the circumference of the moon, from the sub-Ithrax
plains where the Eye never sets to the dark Far Side where it has never been seen.

Three verbs carry it: **survive** (body, cold, food, the Heard meter), **travel**
(the moon is real-sized, and crossing it is the game), **choose** (what to do with the
nail when you get there).

## 2. Story

### The player
Who you are is the game's first mystery. The Wardens find a stranger asleep at a
waystation whose ward-hearth had been cold for a generation. You carry a calling
(PR 14: Seal-sworn, Margin-reader, Fell-tracker, Ash-hand, Roadwright, Wink-born),
the Cant's eight starter words, and a voice the Choir already knows. The truth,
revealed in act 3: you are a **Bearer**. The Founders left the nail with a way to be
re-driven or drawn, and it answers only to a voice the Choir has heard. Every
Verse you speak makes you more useful to the Choir and more able to finish the
Founders' work. That is the design of the Heard meter, made into a story.

### Three acts
1. **The Watched Side (the Eye's country).** Learn to live, fight and speak. The Wardens
   of Stillwater Hold send you to relight the first **Keystone**: one of five Founder
   sanctums placed around the moon that hold the nail in its socket. You find it already
   breached by the Heard. Climax: the first Keystone dungeon and its warden-turned-Heard.
2. **The Long Road.** The remaining Keystones lie along the tidal corridors and at a
   pole, thousands of kilometres apart. Each sits in its own region, has its own
   faction trouble and its own dungeon, and reveals part of the truth (the Founders were
   jailers as much as saviours; Ossuar, the First Moon, was a nail too, and its Bearer
   chose to draw it). Order is free; danger grows with distance from the start.
3. **The Far Side.** No giantshine, thin Gloam, the coldest nights. Hermits, the last
   Scribe archive, and the Heard's great host marching to the Nailhead. The final
   dungeon descends the Nailhead's shaft.

### The ending: what to do with the nail
At the bottom of the shaft the player chooses, and the game remembers how they played
(standing with the factions, the Heard meter, Keystones relit or broken):
- **Re-drive the nail** (Wardens): the seal holds for another age, and the Bearer is
  sealed into it, as the Founders were. Bittersweet and complete.
- **Hush the Choir** (Scribes): speak the Unnamed's name, the forbidden word that the
  whole Cant has been leading to. The Choir sleeps; the Gloam goes thin across the
  moon; magic dies with it. Needs the Keystone lore and enough of the Cant.
- **Draw the nail** (the Heard): Talveno begins its long fall into Ithrax, and what
  is beneath the bands rises. The Choir-touched ending: horrific, earned, final.
- A hidden fourth, if the player relit all five Keystones without the Heard meter ever
  reaching Heard: **carry it**. The Bearer takes the nail's burden into themself
  and walks back out. Post-game continues on a stable moon.

## 3. The world is the size it is

Radius 3,390 km. Circumference about 21,300 km. Walking pace (5 km/h) would take
over two months of real time to cross, so the size must be **felt, not walked**.

- **Distance is danger and reward.** Item level, creature strength and loot rarity
  rise with angular distance from the starting waystation and with local Gloam
  (lootmath.js already reads both). The far side is endgame, by geography.
- **Provinces.** The moon is divided into about 60 named provinces generated from the
  existing terrain data (biome, latitude, Watched or Far, tidal corridor or not),
  each with a name, a danger tier, a few landmarks, a settlement or two and one or
  more dungeons. Hand-written content (main quest places, named NPCs) sits on top of
  procedural content; procedural content fills every province so that wherever the
  player lands there is something to find within a short walk.
- **The Founder Roads.** The way to cross the moon. Waystations stand at road nodes
  every few hundred kilometres. Relighting a waystation's ward-hearth adds it to your
  road network. Travelling between two lit waystations is a **journey**: game time
  passes at walking pace (days or weeks), food is eaten, and the journey can be
  interrupted by events (ambushes, ringfall, the Wink, a Heard procession, a lost
  traveller) that drop the player into the world. Short of that, the player walks,
  climbs, swims and uses the Cant (Gale-Sled, levitation) between nodes.
- **Landmarks you can see.** The Eye on the Watched side; Founder spires that stand
  above the horizon at each Keystone; the ring arc; the aurora lines at the poles;
  on the Far Side the Nailhead's pillar of dark light, visible from 1,000 km away.
- **Things that happen across the whole moon.** Ringfall drops star-iron craters
  somewhere every few game days (shown on the map once seen); the Wink sweeps the
  Watched side; the Heard's host moves along the roads towards the Nailhead as the
  game goes on.

## 4. Why to keep moving

- The main quest: five Keystones, then the Nailhead.
- **Words of the Cant.** 32 words to discover, spread by region and found in Scribe
  archives, Founder monoliths, ringfall craters, Heard scraps and dungeons. New words
  are the most important power curve in the game.
- **Ores by belt.** Mythical ores sit along the tidal corridors and the poles
  (outcrops.js); the best gear is made where the moon is most dangerous.
- **Relics.** The 13 Founder relics are placed: each lies in a specific dungeon or
  region, with a rumour about where.
- **Factions.** Each faction has a chain of tasks that moves the player across regions
  and changes what the ending allows.
- **Bounties and rumours.** Procedural tasks from settlement boards and talk: hunt
  this, clear that barrow, escort this pilgrim, recover this cache. Each names a place.

## 5. Dungeons

Underground spaces carved into the voxel terrain, so they are part of the same world
(dig in, dig out, cave-ins are real). Kinds:
- **Barrows** (small, everywhere): folk graves, wights, a little loot.
- **Founder vaults**: geometric halls of dark stone and gloamstone runes; puzzles with
  seals and words; the Keystones are the five great ones.
- **Ringfall pits**: fresh craters that open into star-iron caverns; Oumbra's things.
- **Heard catacombs**: cult shrines under settlements; casters, captives, scraps.
- **Lava tubes and tidal rifts** along the corridors: natural caves, hot, deep, ores.
Each is built from hand-made room templates joined by a seeded layout, with a boss
room, a reward room, traps, locked doors (keys, seals, words), and a way back out.

## 6. Moment to moment

- **Combat** must read: every hit lands where the crosshair is, every hit shows
  (flinch, knockback, blood or ichor, sound), creatures stagger, fall, slide into
  holes you dug and burn in fire. Spells hit creatures with the same rules as weapons.
- **The Cant** is the signature: aimed, readable, distinct per Voice, and dangerous to
  use because the Choir hears it.
- **Survival** stays honest but forgiving on Normal; a Hardcore setting keeps today's
  realism.

## 7. Presentation

- **Title screen** over Ithrax and the moon, with the game's name, New game, Continue,
  Settings, Credits.
- **Intro**: about 60 seconds in engine: from the rings down to the waystation, with
  narration text (and voice later if a free voice is possible).
- **Interface**: one visual language everywhere: black iron and old parchment,
  thin gold rules, Founder red-gold for the important, Gloam violet for the Cant. A
  compass bar with markers, compact body meters, a quest tracker, a journal, and a
  settings screen (graphics quality, sound, controls).
- **Music**: an original score made in the browser (WebAudio synthesis), so it is
  licence-free: a theme for the title, ambient beds per region and time of day, combat
  stings, the Wink, dungeons, the Far Side. CC0 recordings where they help.
- **Models**: CC0 sources only (credited in CREDITS.md): replace the weakest creature,
  people and weapon models first; first-person hands and weapons in view.

## 8. Rules for content

- Original names, writing and looks. Ideas from the genre are fine; copying named
  things from other games is not.
- Free-to-use assets only (CC0 or similar), credited.
- Every slice leaves main playable, tested and published.
