# CREATURES: creatures that react to you (step 3)

Step 3 of the roadmap. Antigravity's living world (`creatures.js`,
`creaturemath.js`: species, models, spawning, the old wander/idle rules) is kept;
on top of it every creature now has **senses**, an **awareness** that rises and
fades, a **species personality** that decides what it does about you, and
**consequences**: wolves bite, stones hurt, a kill leaves a carcass you can
butcher for meat and a hide, and a hide makes a cloak that keeps you warmer.

Code:
- `src/engine/creaturesense.js` (pure): sight, hearing, smell.
- `src/engine/creaturemind.js` (pure): awareness, the species' choices, the
  `onCreatureAlert` hook, hunting numbers, carcasses saved per planet.
- `src/engine/creaturehunt.js` (browser): feeds the minds from the running world
  (noise, light, weather, wind, fires, the body), thrown stones and boulders,
  carcasses, butchering, the night pack.
- `src/engine/creatures.js`: asks the mind for a behaviour (after the Cant's
  Verse alarm, before the old `chooseBehavior`), draws carcasses lying down.
- Tests: `tests/creatures3.test.mjs`.

No new key. E butchers a carcass; T and P (stones, boulders) hunt.

## 1. Senses (`creaturesense.js`)

Each kind has a profile (`SENSES`):

| Kind | Field of view | Sees a moving / still person (day) | Night keeps | Hearing | Smell: downwind / calm / upwind |
| --- | --- | --- | --- | --- | --- |
| Stag (deer) | 310 deg | 150 / 35 m | 70 % | +6 dB | 260 / 40 / 5 m |
| Wolf | 250 deg | 130 / 45 m | 85 % | +10 dB | 300 / 60 / 8 m |
| Raven | 300 deg | 120 / 90 m | 20 % | 0 | none (by eye) |
| Trout | (Snell's window) | 6 / 3.5 m | 40 % | footfalls through the bank | none |
| People, elves, dwarves | 190 deg | 90 / 60 m | 30 % | 0 | none |
| Monsters | 200 deg | 85 / 45 m | 75 % | +4 dB | 70 / 15 / 3 m |
| Horrors | all round | 70 / 55 m | 100 % | +6 dB, **+6 dB per Heard stage** | none |

- **Sight** = the moving or still range x (night share + (1 - night share) x
  daylight), capped at 0.7 x the weather's visibility (fog, rain, snow, blowing
  snow: `weatherState().fx.fog`), inside the field of view (measured in the
  tangent plane around the creature's heading). **A light you carry** (the
  lantern, or standing by a fire) shows at night from up to 140 m (250 m for a
  fire), more for horrors as the Choir listens.
- **Hearing**: your noise (dB(A) at 1 m) against the background:
  radius = 10^((L + ear - ambient) / 20), at most 250 m (inverse-square
  spreading, as `cantcost.js` uses for Verses). Background 30 dB in still woods,
  +1.5 dB per m/s of wind over 2 m/s (45-48 dB in a gale), + up to 10 dB of rain.

  | You | dB(A) at 1 m |
  | --- | --- |
  | standing still | 20 |
  | walking (leaf litter) | 45 |
  | running | 60 |
  | swimming | 50 |
  | a fire crackling beside you | 50 |
  | digging (spade, pick) | 86 |
  | felling, bucking (axe) | 92 |
  | a stone or boulder landing | 60 + 10 log10(E / 1 J) on rock, -12 dB on soft ground (a fist stone at 20 m/s: ~82 dB) |
  | a spoken Verse | `cantcost.js` (unchanged) |

  A walker is heard ~6 m off by a person, ~11 m by a deer, ~18 m by a wolf; a
  runner ~30 / 63 / 100 m; an axe all over the valley. A gale hides your feet.
- **Smell** follows the wind (`weatherState().here` u, v): with c the cosine
  between "you -> the creature" and the wind's travel, range = calm + (downwind -
  calm) x c^2 downwind (a narrow plume), falling to the upwind figure straight
  upwind; calm air (< 0.5 m/s) gives the calm figure all round; strong winds
  (> 10 m/s) tear the plume (down to 60 %), rain damps it (70 %). **A stag
  downwind winds you at 250 m; from upwind you can walk to within a few metres
  of one if it does not see or hear you.**
- `perceive()` gives each sense 0..1 (1.6 x (1 - distance / range), capped) and
  their total (the strongest plus a quarter of the others) and the cause.

Sources for the figures (rounded, and capped to the ~150 m the living world
lives in): deer vision and hearing - Jacobs et al. 1994 and later work on
dichromatic ungulate vision, tapetum lucidum, wide lateral fields of view;
deer scent reports from wildlife agencies (several hundred metres downwind);
wolves - Mech & Boitani (eds), *Wolves: Behavior, Ecology and Conservation*,
2003 (smell 1.5-2.5 km downwind, hearing howls km off); noise levels - our
estimates from published sound-level measurements (footsteps 40-50 dB,
chopping 90-100 dB near the user); Pearsons et al. 1977 for voice (cantcost.js).

## 2. Awareness (`creaturemind.js`)

Each creature keeps `agent.mind`. About 4 times a second (staggered, each at
its own moment) it senses you and steps its **awareness level** (0..1):
+ senses total x the kind's gain per second; - 0.05 per second when nothing is
noticed (full to nothing in ~20 s). States, with a little hysteresis on the way down:

| State | Level | What it looks like |
| --- | --- | --- |
| unaware | < 0.15 | its old wander / idle (the old by-distance spook is gone: the senses decide) |
| curious | >= 0.15 | stops, turns to face you (Idle clip, head towards you) |
| alert | >= 0.45 | the species' choice (below) |
| react | >= 0.80 | the species' strong choice |

It remembers where it last noticed you for 30 s (`mind.lastKnown`), and what it
fears (`mind.threat`, `mind.fearUntil`). Between thinks a creature only turns
its chosen mode into a steering behaviour, so the cost is tiny.

Being **struck** puts it straight into react. **Impacts** (a stone landing, a
boulder rolling) are heard by the same rule: wildlife bolt from where it landed
(throw a stone past a deer and it moves away from the stone), people nearby take
it as hostile.

## 3. Species

- **Stag**: trusts its nose above all: a clear whiff (smell > 0.3) and it bolts
  at once for 10-16 s. Curious: stops and stares. Alert: stares, or slips away at
  a walk inside 45 m. React: runs from where it last noticed you. **Herd alarm**:
  a stag that bolts sends every stag within 60 m after it.
- **Wolf**: boldness (`wolfBoldness`) = 0.2 by day / 0.55 at night, +0.3 in the
  Wink, +0.1 per packmate within 70 m, +0.3 if you are weak (Health < 40 or
  Warmth < 30, Survival), -0.15 under a roof (+0.05 in the open), -0.2 if you carry
  a light at night, -0.2 with people beside you, +0.05 per bluff you let pass.
  Alert or reacting: < 0.3 keeps its distance (stares, slips away inside 40 m);
  >= 0.3 **shadows you** at 22-38 m (walks in, circles if closer, watches);
  >= 0.55 **tests you**: a bluff charge to 7 m, a turn away, a wait, again;
  >= 0.85 with you weak, in Survival, outside a fire's ring: **attacks**: runs in,
  bites (9-15 Health, through `body.hurt`), backs off 4 s, comes again (hit and
  run, as wolves worry large prey). It will not come within 12 m of a fire pit or
  hearth, 20 m of a burning cell, or 8 m of a carried light at night (it runs from
  the fire). **A stone that hits a wolf** sends it running for 20 s, and the
  pack within 40 m breaks off for 8 s. At night a pack that takes up your trail
  howls (every 90 s at most). Packs: at night a lone wolf's packmates come in (to
  3, 4 in the Wink). Wolf attacks on people are rare in reality (Linnell et al.
  2002, *The fear of wolves*, NINA: most involved rabies, habituation or
  provocation); ours are the wolves of a hostile moon. Creative: they still
  shadow and test you, never attack or bite.
- **Raven**: a sentinel. When it sees you it **caws** (the existing raven call)
  and every creature and person within 90 m becomes at least half aware of you,
  looking your way; it then circles over you for ~15 s. Ravens gather and circle
  over a carcass or one of your collapse piles within 260 m.
- **Trout**: scatter from footfalls on the bank (11 m running, 6 m walking) and
  from a shadow over the water (3.5 m standing still in daylight).
- **People** (pilgrims, wardens, travellers, villagers, scribes, scouts, elves,
  dwarves): curious, they stop and watch; alert within 22 m they stand and face
  you (greet at a distance); an **aggressive posture** (sprinting straight at
  them inside 25 m, stones thrown within 35 m in the last 10 s, a stone landing
  within 12 m, being struck) makes them back away for ~10 s. They cannot be hurt.
  **Factions** (FACTIONS.md): wardens, scribes and the Heard Cantors (the cult,
  `heard_cantor`) belong to factions, the rest are "folk"; each meets you by your
  standing with them, which witnessed kills, blows and loud Verses change.
- **Monsters** (orcs, goblins, trolls, wights, crypt spiders): each guards the
  ground where it appeared (30 m): aware of you inside it, they **threaten**:
  stalk to 9 m and circle; outside it they watch, and go back home beyond 45 m.
  Struck: goblins and spiders run, the others threaten for 10 s. Goblins and
  spiders still shy from fire. They fight back and can hurt you since the weapons branch (WEAPONS.md).
- **Horrors**: tied to the Heard meter's stage (`choirStage`): at The Murmur and
  up they hear +6 dB per stage, and a light you carry draws them from 40 m per
  stage; once aware they walk to where they last noticed you. Unheard, they keep
  Antigravity's rules. **The Choir Stalker still freezes while you watch it**,
  and still flees the sun.
- **The Cant**: a Verse's alarm (`cantcost.js verseAlarmBehavior`, `cant.onVerseHeard`)
  still comes first, unchanged.

## 4. Hunting (Survival; Creative works too, without harm to you)

**Hits**: every frame each awake stone or boulder moving > 3 m/s is tested
against each creature's body (a column: stag 1.5 m tall, wolf 0.85 m, people
1.8 m...; birds and fish around their centre; radius from the species' spec).
A hit takes impact energy / `killJ` of its life and the body glances off.

| Game | Live weight | killJ | Meat | Hide |
| --- | --- | --- | --- | --- |
| Stag | 120 kg (red deer stag 90-190; Scottish hill stags ~100-120) | 1,400 J | 35 % (~42 kg) | ~7 kg |
| Wolf | 40 kg (grey wolves 30-50) | 700 J | 33 % (~13 kg) | ~2.5 kg |
| Raven | 1.2 kg | 25 J | | |
| Trout | 1.0 kg | 15 J | 55 % | |

Weights scale with the creature's size (mass x scale^3). A fist stone thrown at
~20 m/s carries ~140 J: it **kills a raven or a trout outright**, takes ~1/8 of
a stag's life and ~1/5 of a wolf's (and sends both running). A wounded animal
below half its life **limps** (x0.6 speed). A rolling granite boulder (P; 0.8 m
across ~720 kg at 3 m/s ~3 kJ) kills a stag. People, monsters and horrors can
now be hurt and killed too, by weapons and by stones (WEAPONS.md).

**The horror rule** (WEAPONS.md): Choir Stalkers, Star-Spawn, Mi-Go and Shoggoths are truly hurt only by fire, star-iron, orichalcum, drowned silver (and the Cant); iron, steel, wood and stone only stagger them (x0.05).

**Carcasses**: a kill lies on its side where it fell (birds drop to the ground,
fish float up). Saved per planet (`localStorage planet-sim-carcass-<fp>`, up to
12), put back in the world within 150 m of you. Meat keeps fresh ~24 game hours at
15 C, then spoils over ~48 more; the rate doubles per 10 C warmer (Q10 ~2) and
stops below -2 C. Ravens circle over carcasses; at night wolves come to eat
(0.05 kg/s each; a wolf can eat ~9 kg in a meal), and a carcass at night draws a
pack of two from 70-100 m if none is near.

**Butchering (E within 2.8 m of your feet)**: one cut per press:

| Tool | Time | Meat | Hide |
| --- | --- | --- | --- |
| Stone Knife | 30 s | 8 kg a cut | yes (first cut) |
| Stone Axe / Woodcutter Axe | 45 s | x0.9 | yes |
| Bare hands | 120 s | x0.6 | no: needs an edge |

Small game takes a quarter of the time and gives all at once. Moving away cancels
the cut. Real field dressing, skinning and quartering of a deer takes an
experienced hunter ~45-90 min with a good knife: compressed, as crafting is.
Spoilt meat is left behind.

**Food** (`bodymath.js FOODS`): raw meat 1,200 kcal/kg, roast meat 1,580
(USDA FoodData Central: deer, raw 120 kcal/100 g, roasted 158). Raw meat counts
75 % (cooking raises the net energy of meat: Carmody et al. 2011, PNAS), and 8 %
of raw portions upset the gut (-5 Health, +12 Fatigue).

**Crafting** (`crafting.js`):
- Stone Knife: 0.4 kg stone, 6 min (a knapped flake).
- Hide Cloak: 3 kg hide, needs the Stone Knife, 40 min. **+0.8 clo** over the
  usual 1.8 (ISO 9920 / ASHRAE 55 garment tables: a heavy coat or cloak 0.6-0.9
  clo), worn automatically once made; wet, it loses insulation like the rest.
  In 0 C wind it cuts dry heat loss by ~20 %.
- Roast meat: 0.35 kg raw meat -> 0.27 kg roast (~30 % water lost), by a fire, 6 min.

The knife and the cloak are kit (`digrates.js HUNT_GEAR`, in `EQUIPMENT`, not in
`GEAR`), listed under the pack ("Worn and carried").

## 5. Hooks

- **`livingWorld.onCreatureAlert(fn)`** (returns an unsubscribe): `fn(ev)` when a
  creature becomes alert or reacting, or takes up a strong reaction (flee,
  attack, back off, threaten) or is struck. `ev = { agent, from, to, cause
  ('sight' | 'sound' | 'scent' | 'struck'), dist, player, reaction }`. A handler
  may set `ev.reaction` to another mode (`'stare'`, `'slip'`, `'flee'`,
  `'follow'`, `'test'`, `'attack'`, `'greet'`, `'backoff'`, `'threaten'`,
  `'drawn'`, ...) or null for the default; the choice holds for 8 s.
  `livingWorld.minds.lastAlert` keeps the last. For factions (step 4).
- `cant.onVerseHeard` (cantfx.js) is untouched and still runs first.
- `livingWorld.minds`: `onCall(id, dist)` (alarm calls through the Soundscape),
  `onBite(agent, hp)`, `onKill(agent, info)`, `hit(agent, { m, v, from })`.
- `body.hurt(pts, msg, fatigue)` (Survival only, nothing in Creative),
  `body.extraPrompt(pos)` (the butcher prompt), `body.eat` is what the Eat buttons call.
- `bodymath.js`: `heatBalance` reads `env.clo` (default 1.8); `wornClo(gear)`.
- main.js: one import and one install line, marked `CREATURES hook`; no frame line.
- Debug: `__creatures` (`perf()`, `ledger`, `minds`).

## 5b. The real ground (COMBAT, slice 1: `creatureground.js`)

Creatures used to stand on the analytic height map, which ignores every dig,
mound and building: they walked over dug holes as if the ground were still
there. Now walkers (land animals, people, monsters, horrors; not birds or fish)
stand on the same ground meshes the player walks on:

- **The floor**: a ray straight down through the near ground chunks (the
  player's bucketed raycaster, walkcast.js `WalkRay`, its own instance) from
  just above the highest ledge the creature could step onto, plus placed
  structures (worldobjects.js colliders: a walkable top within the step carries
  it, anything else is a wall). Where no near chunk covers the spot it falls
  back to the height map.
- **Steps and pits**: each species has a step (combatmath.js `BODIES`: a wolf
  0.6 m, people 0.55-0.6 m, an orc 0.8 m, a stag 0.9 m, a troll 1.2 m, horrors
  up to 1.5 m). A ledge higher than its step, or a ground face steeper than the
  player may walk (~56 deg), is a wall: it turns away. A creature walking off
  an edge, or standing where a hole is dug, **falls** under the moon's gravity
  (physics.js `gravityAt`) and lands; past 6 m/s at landing (~2.3 m of fall)
  the fall hurts it (½ M (v² − 6²)). A pit deeper than its step holds it, so
  pit traps work.
- **Knockback** from blows and Verses: a skid across the ground, slowed by
  friction (0.75 g) and stopped by walls; a shove with an upward part throws
  it into the air.
- **Giving way**: a creature stops at both bodies' radii from you and is pushed
  out if you walk into it.
- **Cost by rate**: within 45 m of you a creature looks at the ground every
  5 cm it moves (and every 0.3 s standing, to notice a hole dug under it); out
  to 100 m every 12 cm (every second standing); beyond, the height map. While
  you fly high, creatures use the height map as before.

## 6. Cost

Measured in node (`tests/creatures3.test.mjs`): all the minds for 30 creatures
(senses, awareness, choices at ~4 Hz each, behaviours every frame) **~0.02 ms a
frame**; the stone/boulder hit test with 64 bodies in flight x 30 creatures
~0.007 ms. The 4 Hz refresh scans placed objects and burning cells once.
`__creatures.perf().ms` shows this module's own share in the browser. **Not
measured in a browser; not seen on screen** (no browser here).

## Not done / partial

- No line-of-sight test: trees and hills do not hide you yet (fog, night and
  the field of view do).
- No head or ear animation: "curious" is shown by stopping and facing you.
- Meat in the pack does not spoil (carcasses do).
- No stag alarm sound (no sample exists): the herd's flight is the signal.
- People and monsters do no harm and cannot be harmed; factions are step 4 (now FACTIONS.md).
  (Since step 4 and weapons they can; COMBAT slice 1 shows every hit, WEAPONS.md.)
- The real ground (5b) is not seen on screen. A body that slips a few cm into a
  wall between two looks may stand there a moment before it steps back out.
  Creatures have no horizontal collision with rock walls beyond the floor test
  (their bodies can brush into a cliff face by their radius).
