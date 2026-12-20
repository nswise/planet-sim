# The first hour (Warden waystation)

Step 2 of the design roadmap: a small handmade place near the default Survival
start that teaches the first hour of Survival in the world's own voice, plus a
quiet checklist. Code: `src/engine/firsthour.js` (wiring), `src/engine/firsthourmath.js`
(pure parts, tested), `src/engine/firsthour.text.js` (every line of text).
Tests: `tests/firsthour.test.mjs`.

## The site

- **Where.** Once per planet, the first time the game runs on it, `chooseSite`
  searches 48 seeded candidates (seed = FNV hash of the planet fingerprint) on a
  ring 40-120 m from the river-bank spawn (`riverSpawn(shape, map, 28, -16)`,
  the same call the Survival start uses). It rejects spots that are wet (water
  surface within 0.6 m of the ground) or under sea level, and scores by
  flatness of the 4 m shelter footprint (9 samples), flatness of the wider
  site, and closeness to 70 m. If nothing is flat enough it takes the flattest
  dry candidate. The result (direction, yaw, ground height) is saved per
  planet, so the site never moves, even if terrain code changes later.
- **What.** Placed as authored objects in `worldObjects` with ids starting
  `fh:` and `inst.authored = true`:
  - a ruined shelter: `stone_wall` back wall, two `stone_pillar`s, a
    `pitched_roof` at 3 m (its box collider is wide enough to count as cover
    for the Wink and the body's shelter);
  - a cold hearth `warden_ash_ring` under the roof (ring of stones, ash, three
    half-burnt logs);
  - the Warden's cache, a `wooden_crate`;
  - a `ruin_arch` and the Founder Seal `founder_seal` (a leaning slab with a
    red-gold disc) a few metres off;
  - three pages (small paper quads) on the wall, the crate and the arch.
  The shelter pieces share one base (the lowest ground under the footprint,
  less 5 cm) so the walls line up; the others sit on their own ground, sunk a
  little.
- **Protected.** The builder cannot delete, undo or clear them (a status line
  says so), they are left out of `exportScene` (so never in the player's save),
  are not charged or refunded in Survival, and Clear all puts the site back.
  Note: the builder's "N placed" count includes them.
- **Creative.** The site is placed too (it is part of the world), the hearth
  lights for free, the seal still teaches its word, the cache says it is for
  Survival; there is no checklist.

**The Survival start.** Bare hands, a stone pick and two trail rations, plus
one early weapon from the calling chosen in the picker that shows a moment
after the start (RPG.md "Callings"; closing it keeps the Warden's spear). The
calling never gives a Stone Axe, so the checklist's axe stays to be made.

## Interactions (E, before the body's rest and forage)

| Thing | Survival | Notes |
| --- | --- | --- |
| Cold hearth | needs 0.5 kg of timber from the pack; it becomes a lit fire pit (`stone_fire_pit` GLB when the props are loaded, else `warden_fire_pit`), and `body.run.setHearth` makes it the first place you wake after a fall | lit fire pits match `HEAT_PREFAB`, so rest by the fire and hot crafting work there like at any fire pit |
| Warden's cache | once: a trail ration (0.5 kg food), 2 kg timber, 2 kg flint stones — enough with the hearth's wood for the stone axe (1.5 kg stone + 0.8 kg timber) | |
| Founder Seal | `cant.discoverWord('SOFT', 'founder-seal')`; the toast shows the word's description; reading again shows the seal's text | SOFT is not a starter word |
| Pages | a short note card (2-4 sentences); it fades after 16 s or when you walk 6 m away | |

The prompt (`#fhPrompt`) names the thing you look at; it replaces the body's
prompt while shown.

## The checklist (Survival only)

`#firstHour`, top right. Items and the events that tick them:

| Objective | Event |
| --- | --- |
| Light the hearth | `hearth-lit` (relighting the waystation hearth) |
| Eat something | `ate` (wraps `body.state.eat`) |
| Craft a stone axe | `crafted:stone_axe` (wraps `survival.crafter.produce`), or owning one |
| Read the Founder Seal | `seal-read` (chained `cant.onWordDiscovered`, source `founder-seal`) |
| Shelter from the Wink, or sleep by a fire | `wink-sheltered` (WinkWatch: under cover for 60 % of a Wink at least 10 min long), or `rested` (6 game hours of rest) |

One toast per tick, queued 3.4 s apart. The list hides when all are done
(with a closing toast) or when you click "hide"; it also hides while the
builder, inventory or weather drawers are open. Everything is saved per planet
in localStorage under `planet-sim-firsthour-<fingerprint>`.

No per-frame scans of the world: the frame (run right after `body.update`)
advances the Wink watch, checks the drawers, and finds the looked-at thing at
4 Hz among seven fixed points. Measured in node beside the site: about 0.9 µs a
frame.

## Editing the text

All words are in `src/engine/firsthour.text.js`: the site name, the three
notes (title, prompt, text), the seal, the cache, the hearth, the checklist
labels and done lines, the Wink toasts. Keep notes to 2-4 sentences. The
layout (where each piece and page sits, in metres in the site's own frame:
+x right, +z towards the back wall) is `SITE_PARTS` and `INTERACTABLES` in
`firsthourmath.js`; the cache contents are `CACHE_ITEMS`; the seal's word is
`SEAL_WORD`. Changing the layout does not move a site already saved; use
`__firstHour.resetPlanet()` in the console to forget a planet's first hour.

## Hooks for later handmade content

- `window.__firstHour` (`F`): `placeSite()`, `interact(key)`, `siteInfo()`,
  `fire(event)` (feeds the checklist), `showNote(title, text)`,
  `isAuthored(inst)`, `resetPlanet()`, `perfMs`.
- Ids starting `fh:` are authored: protected from the builder and left out of
  the save. A later handmade place can reuse the same pattern (place with
  `{ save: false, id: 'fh:...' }`), or the wrappers can be widened to another
  prefix.
- `chooseSite({ spawn, seed, sample, R })` is generic: give it any anchor
  direction and a ground/water sampler.
- `ObjectiveBook` and `EVENT_TICKS` take new objective ids and events.

## Not done / limits

- The optional outcrop or tree by the site was skipped.
- Creatures, Cant effects (EMBER) and the fire-pit sound key on the
  `stone_fire_pit` id: before the GLB props load, the fallback
  `warden_fire_pit` warms and rests like a fire pit but has no sound; it is
  swapped for the GLB when the props are ready.
- Not seen on screen: placement, looks, the HUD layout and the note card were
  checked only by tests in node.
