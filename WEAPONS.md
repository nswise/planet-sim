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
for stones.

### What a blow meets (COMBAT, slice 1: combatmath.js)

Each species has a **hit volume**: one or two capsules laid out like its drawn
model (a wolf is a 1 m trunk at shoulder height plus a head forward; a stag a
trunk and a neck; people an upright capsule of their height; a spider a body
and a leg span; a mi-go a body and its wings), sized from the GLB models
themselves (`node tools/combat/measure-creatures.mjs` skins each model in its
rest pose and prints its bounds: wolf 0.95 x 0.38 x 1.97 m, stag 1.89 m, troll
2.68 m, star-spawn 3.44 m...). Capsules follow the creature's heading and scale.

- **Melee**: the view from your eye is tested against those capsules. A body
  counts if its skin is within the weapon's reach plus the creature's radius
  (plus 0.2-0.35 m of slack: a swing sweeps an arc) along the view, or its
  axis is within that across the ground (you stoop into a blow at a low
  body). Nothing under the crosshair: a swing still catches a body within
  28 deg of it (a fist 22, a thrust 10). The body under the crosshair **at the
  click** is remembered, and if the target has moved on during the wind-up it
  is still struck when the blow lands while within reach + 0.6 m and 55 deg of
  your view. A blow that meets nothing makes a swish.
- **Arrows and sling stones** are swept along their path each frame against
  the capsules; thrown stones and boulders too (they used to be tested at one
  point per frame, so a 30 m/s stone could pass through a wolf between frames).

### Why hits missed before (the owner's "mobs can't be hit")

Measured on the old code (old weaponmath.js against the measured models):
1. **Timing**: the target was looked up when the blow landed, after the wind-up
   (0.15-0.7 s). A wolf attacking comes in at 7.4 m/s, bites from 2.2 m and runs
   at once (hit and run), so by the time the blow landed it was 2-4 m away.
2. **Shapes**: every creature was a vertical column at its feet. Upright people
   were fine, but a wolf or stag facing you (the attacking case) is a 2 m long
   body: aimed at a head-on wolf's head 2.5 m away, the old test hit 0% (knife)
   and 50% (fists) of aims on the drawn body; now 89% and 84% (the rest are aims
   at its rump, beyond reach).
3. **Stones** were tested at one point per frame (see above).
4. **Nothing showed**: a hit only changed a small line of HUD text. The creature
   did not flinch, bleed, stagger or move, so a hit looked like a miss.
5. Creatures did not give way to you and could stand inside you (out of the
   view's reach); they now stop at both bodies' radii.

### What a hit shows (combat.js, combatfx.js, combatsound.js)

Every hurt (blows, arrows, stones, boulders, fire, falls and the Cant) goes
through `strike()` and then `onCreatureHurt`, where combat.js shows it:

- **Knockback** by the blow's impulse: a blow of energy E from a moving mass m
  (the weapon plus ~2.5 kg of arm, the "effective mass" of a strike) carries
  p = sqrt(2 m E); the body moves dv = p / M, times 3 so it reads on screen
  (`KNOCK.FEEL`), capped at 5 m/s. The same sword cut moves a 40 kg wolf ~2.6 m/s
  and a 420 kg troll ~0.25 m/s. Arrows and stones give m v.
- **Flinch**: the body leans away from the blow on a damped spring (bigger
  harm, bigger lean; heavy bodies sway less), and shakes while it **staggers**
  (a hit taking over 22% of its life, or a shove over 1.4 m/s: 0.6 s; over 40%:
  1.1 s; it stands still meanwhile).
- **Tint**: a 0.14 s flash (red for blood, violet-black for ichor, green for a
  spider's hemolymph, grey for a wight's ash, brown for splinters).
- **Burst**: up to 36 particles of the same, thrown along the blow, falling
  under the moon's gravity and lying a moment where they land (one pooled
  draw call of 512 particles).
- **Sound**: a synthesized thump (flesh), a wet low slide (ichor), a dry crack
  (splinters) or a hiss (ash), quieter with distance; for your own blows a
  short "damage dealt" tick (two notes on a kill).
- **HUD**: a hit marker on the crosshair (red on a kill), and the name and a
  health bar above any hostile or lately struck creature within 32 m in front
  of you (four at most; styles in world.html's COMBAT block).

**Death**: the body topples away from the killing blow over ~0.6-1.1 s (a rod
falling from its feet: 1.7 sqrt(h/g)); long bodies (wolves, stags, spiders)
fall on their side. It lies on the real ground, lifted by its half-width, and
E still searches it. A horror topples, sinks into the ground over 2.4 s leaking
ichor, and is gone.

### The Cant on creatures

cantfx.js calls `onCreatures` (combat.js) once a Verse lands. Each clause that
reaches a creature (combatmath `clauseOnCreatures`, areas: a cone from your
hand, a spot at the aimed point, a wide area, or around you) acts through the
same `strike()`:

| Clause | On creatures |
|---|---|
| PUSH / WAKE WIND or FORCE | thrown along the aim (the props' law: 4,000 N s x power, dv = J / M, up to 16 m/s), stagger |
| PULL WIND or FORCE | dragged toward you, no faster than reaches your feet |
| PUSH / PULL STONE | 250 J blunt and the shove |
| REND / SEVER STONE | 1,100 J where the ground tears; SHAPE STONE 1,400 J and a throw upward |
| WAKE / PUSH / SHAPE EMBER | 200 J of fire and **burning**: ~350 J a second for 6 s, it panics and runs, creatures within 10 m flee, bodies pressed against it catch |
| HUSH / PULL EMBER | puts burning creatures out |
| STORM | 3,200 J of fire at the bolt, stagger, a short burn |
| WAKE BELL | everything within 22 m staggers and flees |
| WAKE / SHAPE LIGHT | horrors only: they stagger |
| HUSH / SHAPE WATER | the ice plate takes their footing (stagger) |
| REND / SEVER / PUSH FLESH | 1,300 J cut; HUSH FLESH a 2 s stagger |
| HUSH BEAST, DREAD or HOLLOW | **hushed** for 8 s: it stands still for up to 4 s; a Heard cantor cannot cast |
| PUSH / SEVER BEAST or DREAD | they flee (SEVER: 900 J to horrors) |
| HOLLOW (REND...) | 1,600 J, double on horrors |
| Idioms | Quarry Blast 1,200 J; Star Call 9,000 J of fire and a throw; Ash Quench puts them out; Glacier Step staggers |

Harm falls to half at the area's edge and scales with the Verse's power. The
Cant is a bane to horrors (it hurts them fully). Energies are game numbers set
against the creatures' health (a wolf ~700 J, a person ~800, a troll 5,000).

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
'boulder' | 'fire' | 'fall' | 'cant'), weapon (id or null), from {x,y,z}, blow (the strike's own
fields: J, p, dv, dir, at), reaction ('flee' |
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

- **COMBAT (slice 1)**, measured in node on the game's own frame loop with the
  real ground meshes (`tools/perf/smoke-combat.mjs`, 8 creatures within 15 m):
  the creatures' real ground adds **~0.06 ms a frame** to the living world's
  step (0.46 vs 0.40 ms with it off; 2-6 floor rays a frame); the combat
  module's own frame (bursts, marker, three health bars) **~5 µs**. In the
  browser, F3 shows `combat` (reactions, bursts, bars, statuses) and
  `__combat.perf()` gives `{ ms, groundMs, rays, particles }`; the ground's
  own share is counted under `creatures` in F3. A hit costs a burst (no
  allocation), a few audio nodes and a strike.
- The same smoke run checks, with the real meshes: creatures spawned near you
  stand on the mesh ground; a 2.2 m pit dug under a wolf drops it 2.20 m and
  it is still in after 6 s of wandering; a sword cut and a REND STONE show
  their flinch, knockback and bursts; a killed villager topples and keeps its
  loot; 0 frame errors.

## Not done / limits

- Not seen on screen: built and bundled, never run in a browser. The view
  model's placement and the feel of timings need a look.
- Arrows that miss are lost (no recovery); no feathers or fletching in the recipe.
- COMBAT (slice 1) not seen on screen: the flinch, tint, bursts, topple, hit
  marker, health bars and sounds are built and tested in node only. The tint
  swaps materials for 0.14 s (twins made once per material): the first hit on
  each species may cost a shader compile; please watch for a hitch.
- No animation clips for hits or deaths exist in the models: the flinch is a
  lean of the whole body, the death a topple of the frozen pose.
- No line-of-sight test for a blow (a creature behind a thin wall within reach
  can be hit).
- Every creature's attack reuses the wolf's bite range (2.2 m) and rhythm
  (2.5 s); trolls and spiders don't yet have their own reach.
- The dead (people and monsters) are kept as long as the living world keeps
  them; they are not saved and go when it despawns them with distance.
- Factions do not yet remember a killing beyond the 60 m cry and the hostility
  timers: that is for step 4, through the hooks above.
