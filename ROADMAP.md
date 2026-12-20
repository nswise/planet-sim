# ROADMAP to 8 January 2027

Each slice is merged into main only when its tests pass and the game builds, so the
web build (GitHub Pages) always has the latest playable version. GAME.md is the design.

## Slice 1: it feels like a game (20 to 23 December)
- Combat that reads: hits land under the crosshair, creatures flinch, are knocked
  back, stagger and die visibly; they walk on dug terrain and fall into holes; spells
  hit creatures under the same rules as weapons.
- Spells: second look-and-cost pass; nothing allocates per frame; every Verse's effect
  is visible at a distance.
- Title screen, main menu (New game with the calling choice, Continue, Settings,
  Credits), and the intro sequence.
- Interface v1: one style for HUD, pack, character and map; compass bar; settings.
- Music v1: title theme, ambient beds by time of day and place, combat sting.

## Slice 2: a story to follow (24 to 27 December)
- Quest and journal system, dialogue panels for named NPCs, map and compass markers.
- Act 1: the waystation, Stillwater Hold, the first Keystone.
- Dungeon system v1: room templates, seeded layout, carved into the voxel terrain,
  traps, keys and seals, a boss. The first Keystone as its showcase.

## Slice 3: a moon worth crossing (28 December to 1 January)
- Provinces: names, danger tiers, settlements, landmarks, dungeons for the whole moon.
- Founder Roads: waystation network and journeys with events.
- Acts 2 and 3 placed: the other four Keystones, Far Side settlements, the Nailhead.
- Bounties, rumours, ringfall events on the map.

## Slice 4: it looks the part (2 to 5 January)
- CC0 models for creatures, people, weapons; first-person hands and weapons.
- Lighting and post-processing pass; sound effects pass; more music.
- Interface polish, accessibility (text size, key rebinding).

## Slice 5: the ending (6 to 8 January)
- The Nailhead dungeon and the four endings; credits.
- Balance, bugs, performance on the target PC (RTX 4060 Ti), release notes.
