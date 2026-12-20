# Weapons and fighting

Craftable weapons you can use, and creatures that can be fought: animals,
people, monsters and the horrors. Code: `src/engine/weaponmath.js` (pure combat
maths, tested in `tests/weapons.test.mjs`) and `src/engine/weapons.js` (the
browser side: input, the held weapon, arrows, reactions, the creatures' blows).
`main.js` has two marked lines (`// WEAPONS hook (see weapons.js)`): one import
and one install call. No new key.

## Controls

| Input | What it does |
| --- | --- |
| **1** | Takes up your weapon (the one chosen in the pack drawer, I; at first the best you own, then the last one made). **1** again: bare hands. Fists are a weapon too. |
| **2 / 3 / 4** | Shovel, pick, axe, as before. Any of them can also be swung at a creature (see "Tools as weapons"). |
| **Left click** | With the pointer locked, walking, not in build (B) or dig (V) mode: a **swing** or **thrust**. It lands after a short wind-up (0.15-0.45 s), then you recover. |
| **Left held, then released** | **Bow**: draw (full in 0.9 s), release to loose. **Sling**: whirl (full in 1.2 s, two or three turns), release to loose. |
| **Right held** | **Block** with a melee weapon (spears **brace**). With a bow or sling drawn: let the draw down. |
| **E** | Over a dead person or monster: search the body (see "The dead"). |
| **I** | The pack drawer lists your weapons; click one to take it up, as key 1 does. |

A small HUD line (bottom centre) shows the held weapon, its state (ready,
winding, drawn %, blocking), arrows left, and the creature you last hit. A
simple view model in the lower right shows the weapon: spears and swords thrust
or swing, the bow bends and the nocked arrow draws back, the sling's pouch whirls.

In **Survival** blows cost Fatigue, arrows and sling stones come out of the pack,
and creatures can hurt you. In **Creative** nothing attacks you and ammunition is free.

## The weapons

Blow energy is the work an arm puts into one blow, shared with the weapon by
mass (see "How a blow is scored"). Blows to kill: average, a blow landing at 0.8
of full effect (a bow at 0.85, a sling at 1).

| Weapon | Kind | kg | Reach | Blow | Edge | Wolf | Stag | Villager | Warden (mail) | Orc | Troll | Choir Stalker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stone Knife | 1-hand thrust | 0.15 | 1.2 m | 33 J | point, stone | 2 | 4 | 2 | 3 | 5 | 18 | 111 |
| Stone Axe | 2-hand swing | 1.6 | 1.6 m | 143 J | chop, stone | 2 | 3 | 2 | 4 | 6 | 20 | 103 |
| Fire-hardened Spear | 2-hand thrust | 1.6 | 2.6 m | 79 J | point, wood | 1 | 2 | 2 | 2 | 3 | 12 | 67 |
| Wooden Club | 2-hand swing | 1.5 | 1.5 m | 139 J | blunt | 7 | 13 | 8 | 10 | 17 | 57 | 451 |
| Sling | 0.25 kg stone | 0.1 | range | 221 J | blunt | 4 | 7 | 4 | 5 | 9 | 28 | 227 |
| Self Bow | 30 g arrow | 0.7 | range | 38 J | arrow, flint | 2 | 3 | 2 | 2 | 4 | 12 | 74 |
| Iron Spear | 2-hand thrust | 2.0 | 2.7 m | 81 J | point, iron | 1 | 2 | 1 | 2 | 2 | 7 | 43 |
| Iron Seax | 1-hand swing | 0.6 | 1.4 m | 47 J | cut, iron | 4 | 7 | 4 | 8 | 12 | 44 | 249 |
| Steel Sword | 1-hand swing | 1.2 | 1.8 m | 70 J | cut, steel | 3 | 5 | 3 | 5 | 7 | 23 | 149 |
| Star-iron Sword | 1-hand swing | 1.3 | 1.8 m | 73 J | cut, star-iron | 2 | 4 | 3 | 4 | 7 | 21 | **7** |
| Orichalcum-edged Axe | 2-hand swing | 1.9 | 1.7 m | 153 J | chop, orichalcum | 2 | 3 | 2 | 2 | 4 | 11 | **4** |
| Drowned-silver Spear | 2-hand thrust | 2.1 | 2.7 m | 82 J | point, drowned silver | 1 | 2 | 1 | 1 | 2 | 6 | **3** |

Spears are the strongest weapons for their weight, as they were in history.
Swords trade hitting power for speed (0.7 s a blow against 1.0 s for an axe),
reach, one hand and the best block (60 % of a blow stopped). The club is easy to
make and weak. The knife and the stone axe were already in the game (their
recipes are unchanged); they now also fight.

### Recipes

All take place in the crafting drawer (K) as the other recipes do; hot work
needs a fire pit or forge within 6 m. Times are game minutes, compressed as all
crafting is.

| Recipe | Takes | Needs | Time |
| --- | --- | --- | --- |
| Fire-hardened Spear | 2.5 kg timber, 0.3 kg fuel | Stone Knife, a fire | 25 min |
| Wooden Club | 2.5 kg timber | Stone Knife | 15 min |
| Sling | 0.2 kg hide | Stone Knife | 20 min |
| Self Bow | 2 kg timber, 0.1 kg hide (the string) | Stone Knife | 90 min |
| Arrows x6 (flint) | 0.4 kg timber, 0.1 kg stone | Stone Knife | 30 min |
| Arrows x6 (iron) | 0.4 kg timber, 0.08 kg iron, 0.3 kg fuel | a fire | 25 min |
| Iron Spear | 0.6 kg iron, 2 kg timber, 1 kg fuel | a fire | 40 min |
| Iron Seax | 0.8 kg iron, 0.1 kg timber, 1 kg fuel | a fire | 45 min |
| Steel Sword | 1.6 kg steel, 0.2 kg timber, 3 kg fuel | a fire | 120 min |
| Star-iron Sword | 2 kg star-iron, 0.2 kg timber, 3 kg fuel | a fire | 150 min |
| Orichalcum-edged Axe | 1.4 kg steel, 0.3 kg orichalcum, 1 kg timber, 3 kg fuel | a fire | 150 min |
| Drowned-silver Spear | 0.4 kg steel, 0.3 kg drowned silver, 2 kg timber, 1.5 kg fuel | a fire | 90 min |
| (existing) Stone Knife | 0.4 kg stone | | 6 min |
| (existing) Stone Axe | 1.5 kg stone, 0.8 kg timber | | 15 min |

Weapons are pack equipment (`digrates.js EQUIPMENT`), saved with the pack, and
their mass counts in your load (`pack.js gearKg`, so in the walking cost and the
35 kg comfort limit). Arrows are pack items (30 g each; 33 g iron); each shot
spends one, iron ones first. A sling stone is a 0.25 kg granite stone from the
pack, taken as T takes a throwing stone.

### Figures and sources

- **Blow energy.** One blow puts ~250 J of work into a two-handed swing, ~140 J
  one-handed, ~100 J into a two-handed thrust, ~60 J one-handed (our game
  figures, in line with measured sword and bat swings of 100-250 J). In a swing
  the weapon gets the share m / (m + 1.2 kg) (the hand's effective moving mass;
  0.7 kg for a fist), so a heavy weapon carries more. A thrust is a push: the
  body drives on through the point, so half the work arrives whatever the
  weapon weighs. A one-handed knife stab then carries ~33 J: the UK Home Office
  stab-resistant armour standard (HOSDB 2007) tests at 24, 33 and 43 J because
  people stab that hard.
- **Edges.** A point concentrates energy on a small area and a cut opens a wound
  where a blunt blow only bruises: game multipliers point x20, arrow x25, cut x6,
  chop x5, blunt x1. Bowhunters take deer with ~40-60 J arrows; a rifle for deer
  needs ~1,400 J of bullet: the ~25x between them is the arrow's multiplier.
  Material sharpness: wood x0.6, stone x0.85, iron x0.9, steel x1, star-iron x1.05,
  orichalcum x1.1, drowned silver x0.95.
- **Health** (`HEALTH`, J of blunt energy that kills outright). Animals keep the
  hunting loop's figures (stag 1,400, wolf 700, raven 25, trout 15). People ~800
  (a 75 kg person; scribes 750, wardens 900, dwarves 1,100), goblins 450, orcs
  1,800, wights 1,400, giant spiders 1,600, trolls 5,000; horrors 2,500 (Stalker),
  2,600 (Mi-Go), 9,000 (Star-Spawn), 12,000 (Shoggoth). Mass grows as size^3, and
  so does health.
- **Armour.** Wardens wear mail over padding (cuts x0.5, points x0.7), dwarves
  plate and mail (x0.45, x0.65), scouts boiled leather, orcs hide and iron scraps,
  trolls a hide like bark, wights are dry bone (points pass between the ribs,
  blunt blows break them: blunt x1.1), spiders chitin. A better metal gets
  through more of the armour: steel 30 % of it, star-iron 35 %, orichalcum 45 %.
- **Weapon masses.** Hafted stone axes ~1 kg head and 0.6 kg haft; the
  Schöningen spears (Lower Saxony, ~300,000 years old) are 1.8-2.5 m of spruce
  and pine; early medieval spears 2-2.5 m with 0.2-0.5 kg heads; seaxes 0.3-0.75 m
  single-edged, 0.4-0.8 kg; swords of the period ~1.0-1.4 kg.
- **The self bow.** A 45 lbf (200 N) bow drawn 28 in (0.71 m) stores ~50 J; with
  a 30 g arrow such bows are ~75 % efficient: ~37 J, **~50 m/s** (self bows shoot
  45-55 m/s). The draw force grows about linearly with the draw, so the speed
  grows in proportion to it (half a draw: ~25 m/s). The arrow flies on the
  bodies.js physics (gravity, drag on its 6 mm radius); a miss is lost.
- **The sling.** Published sling trials give ~30-45 m/s for 50-250 g stones
  (experienced slingers up to ~50). A 0.25 kg stone leaves at up to **~42 m/s
  (~220 J)**, against ~31 m/s (~120 J) for the same stone thrown by hand.
  Lighter stones go a little faster (speed ~ mass^-1/4, 20-50 m/s).
- **Effort.** Combat drills run ~10 met (Compendium of Physical Activities,
  Ainsworth et al. 2011). A blow costs that work above the sustainable 150 W over
  its swing time, in body.js Fatigue points (1 point = 20 W for an hour): about
  0.01 of 100 per blow (0.02 for a bow or sling, which you hold drawn), more for
  heavy weapons. Ten minutes of steady fighting costs ~8 points, as hard work does
  in body.js. A block costs a quarter of a blow. Above 60 Fatigue your blows
  weaken (down to 70 % at 100).

## How a blow is scored

The share of a creature's life one hit takes:

    harm = J x edge x sharpness x armour x land / killJ

`land` is how squarely it lands: 0.6-1 for a melee blow, 0.7-1 for an arrow, 1
for stones. A blow reaches the nearest creature whose body column (the hunting
loop's heights and radii: people 1.8 m, wolves 0.85 m...; birds and fish around
their centre) passes within 0.35 m of the line from your eye along your view,
out to the weapon's reach plus the creature's radius. Look down to hit a wolf.
An arrow tests its path each frame against every body, as stones do. Stones and
boulders thrown or rolled (T, P) now go through the same scoring (blunt, their
full energy), so the hunting loop's numbers are unchanged for animals and people
can be hurt by stones too.

## Creatures that fight

Every creature now has health (`agent.hp`, 1 down to 0) from its species and size.

**Hit reactions** use the step-3 minds (awareness, threat, the forced moods):

- **People** struck run (back off) and **cry out**: everyone within 60 m becomes
  aware of you. In Survival the armed ones (wardens, scouts, dwarves, elves)
  turn on you for 90 s, the one you struck too while it has more than a third of
  its life; the unarmed flee (12-15 s). Badly hurt, even a warden runs. In
  Creative they only flee.
- **Monsters** fight back (Survival) for 60 s; goblins and spiders run when
  below half their life. Unprovoked, in Survival, a monster that is threatening
  you attacks once you come within 5 m, and goblins and spiders on the hunt at
  night attack within 12 m.
- **Wolves** fight back only when bold (a pack, the night: creaturemind.js
  `wolfBoldness`) and above 40 % of their life; otherwise they run. They keep
  their hit-and-run: after a bite, 4 s of retreat.
- **Deer, ravens, fish** run, and limp below half their life (as before).
- **Horrors**: see the horror rule. Struck, they stagger (1.2 s for a mundane
  blow, 0.6 s for a bane one), then come on. In Survival a horror the Choir has
  drawn to you (Heard stage 2 and up) attacks within 6 m. **The Choir Stalker still
  freezes while you watch it**, even when hostile. Badly hurt by a bane weapon,
  a horror flees.

Hostility lapses when you get more than 90 m away.

**Their blows** (Survival only; Creative: nothing hurts you): a creature in
attack mode closes to bite range (2.2 m) and strikes every 2.5 s
(creaturemind.js's wolf attack, now for every kind), taking Health:

| Attacker | Health | | Attacker | Health |
| --- | --- | --- | --- | --- |
| Wolf | 9-15 (unchanged) | | Warden | 10-16 |
| Goblin | 5-9 | | Scout | 8-13 |
| Orc | 12-20 | | Dwarf | 12-18 |
| Troll | 22-32 | | Elf | 8-14 |
| Wight | 10-16, +8 Fatigue (its cold) | | Wayfarer, homesteader, scribe, pathfinder | 3-9 |
| Giant spider | 8-13, +6 Fatigue | | Choir Stalker | 14-22, +6 Fatigue |
| Mi-Go | 12-18, +6 Fatigue | | Star-Spawn | 25-35, +10 Fatigue |
| Shoggoth | 30-40, +12 Fatigue | | | |

**Blocking** (right mouse held, the attacker in front of you, within ~73° of
your view) stops the weapon's block share of the blow: fists 15 %, knife 25 %,
axes 35-45 %, club and spears 45-50 %, swords 60 %. Bows and slings cannot block.
**Bracing**: a spear held braced when a creature strikes also drives into it
with twice a thrust's energy.

## The horror rule

Choir Stalkers, Star-Spawn, Mi-Go and Shoggoths are not flesh as we know it.
Only **fire, star-iron, orichalcum and drowned silver** (and, by design, the
Cant) truly hurt them. Wood, stone, iron and steel do 5 % of their effect and
only stagger them. The first time you strike one with an ordinary weapon a
message says so (shown once per browser, `localStorage planet-sim-horror-rule`).
A horror standing within 2.5 m of a burning fire cell (fire.js) takes ~600 J of
flame a second, bane damage: a Stalker driven into a grass fire dies in a few
seconds. A slain horror does not lie there: it comes apart and is gone.

## The dead

Killing a person is possible and grim: the body falls and stays; the first time,
"You have killed a person. Their kind will remember it." Those within 60 m heard
it. **E** over the body searches it; what people and monsters carry is modest:
a trail ration, a little wrought iron from a blade or tools, a hide, mushrooms.
No fantasy gear. People and monsters cannot be butchered; animals are, as
before (creaturehunt.js carcasses, meat and hide). Horrors leave nothing.

## Hooks for factions (step 4)

    const off = livingWorld.onCreatureHurt((ev) => { ... });   // returns an unsubscribe function
    livingWorld.onCreatureKilled((ev) => { ... });

`onCreatureHurt` event: `{ agent, id, kind, harm, hpLeft, ordinary (a horror
struck with mundane stuff), source ('melee' | 'arrow' | 'brace' | 'thrown' |
'boulder' | 'fire'), weapon (id or null), from {x,y,z}, reaction ('flee' |
'attack' | 'threaten' | 'drawn'), called (people who heard the cry) }`.

`onCreatureKilled` event: `{ agent, id, kind, source, weapon, person (true for
people), loot }`. Animals fire it too (after creaturehunt.js lays the carcass).

Also on `window.__weapons` for the console: `strike(agent, {J, edge, mat})`,
`held()`, `perf()`.

## Costs

- **Node** (`tests/weapons.test.mjs`): the per-frame combat work with 30
  creatures and 16 arrows in flight (the arrows' sweeps, the forcing loop, the
  4 Hz escalation and fire tests, a blow's target and wound now and then):
  **~3.6 µs a frame**, against the 0.3 ms budget.
- **Browser**: `__weapons.perf().ms` gives this module's own smoothed share of
  each frame (it excludes the living world's own step). The view model is at
  most 7 small meshes plus one instanced mesh for arrows; the HUD line updates
  at 10 Hz. Not measured in a browser here (no browser in the build
  environment): please read `__weapons.perf()` on your PC.

## Not done / limits

- Not seen on screen: built and bundled, never run in a browser. The view
  model's placement and the feel of timings need a look.
- Arrows that miss are lost (no recovery); no feathers or fletching in the recipe.
- The Cant counts as a bane in the maths (`mat: 'cant'`), but no spell calls
  `strike()` yet.
- No line-of-sight test for a blow (a creature behind a thin wall within reach
  can be hit).
- Every creature's attack reuses the wolf's bite range (2.2 m) and rhythm
  (2.5 s); trolls and spiders don't yet have their own reach.
- The dead (people and monsters) are kept as long as the living world keeps
  them; they are not saved and go when it despawns them with distance.
- Factions do not yet remember a killing beyond the 60 m cry and the hostility
  timers: that is for step 4, through the hooks above.
