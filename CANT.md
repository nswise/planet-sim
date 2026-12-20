# **Talveno — Magic System GDD: The Cant of the Nail**

# **Overview**

The Cant of the Nail treats magic as a borrowed grammar rather than a skill tree. Drawing on Morrowind's modular spellcrafting, Mage: The Ascension's Spheres and Paradox, and combinatorial sentence-based spell design, every spell on Talveno is an assembled Verse spoken in the Choir's own tongue.

Instead of tracing glyphs by hand, mastery comes from syntax, restraint, and material grounding: saying the most with the fewest syllables, keeping effects physically plausible under Ithrax's gaze, and using Talveno's metals to muffle the echo before the Choir hears you.

# **1\. The Four Voices & Founder Punctuation**

Every Noun in the lexicon belongs to one of the Four Voices (Spheres), plus a fifth silent set left behind by the dead Founders.

| Voice / Sphere | Domain of Reality | Existing Engine Systems Controlled | Resonance Signature |
| :---- | :---- | :---- | :---- |
| Ithrax (The Eye) | Sight, Light, Space, Foresight | Lighting, Gloam Lens ore veins, fog/visibility, projectile trajectories, blinking/warping, creature gaze cones | Cold violet glare; compasses twitch toward the Eye |
| Oumbra (The Hollow Mother) | Storm, Heat, Wind, Kinetic Force | Wind & gusts, rain/snow melt, wildfires (K), lightning, bodies.js impulse & thrown boulders | Crackling ozone; flames burn bruised violet |
| Saal (The Drowned Bell) | Earth, Weight, Sound, Water | 0.5m voxel digging/raising, material hardness, rivers/tides, gravity/buoyancy, soundscape (U) & tidal quakes | Sub-audible bone hum; standing water ripples |
| The Unnamed (Forbidden) | Flesh, Mind, Beasts, Unmaking | Stamina/bleeding, animal AI (ravens, stags, wolves), dread/calm, severing wards or horrors | Instant audio ducking; whispering chorus |
| Founder Seals (Punctuation) | Binding, Muting, Triggers | World Builder altars, wards, delayed traps, reducing gloam.heard leakage | Warm red-gold sparks; crisp metallic chime |

# **2\. The Magic Grammar (Syntax Over Skill Trees)**

A spell is a structured sentence assembled from Words slotted into a Verse bar (at a Ritual Altar, in the Grimoire, or quick-swapped on the fly).

* Clause Grammar: \[VERB\] \+ \[VOICE NOUN\] \+ \[VECTOR\] \+ \[MARKS...\]  
* Chained Grammar: \[CLAUSE 1\] \+ \[LINK\] \+ \[CLAUSE 2\] (Clause 2 inherits Clause 1's Vector unless overridden)

## **Structural Roles**

* Verbs (Action): What reality does (PULL, PUSH, WAKE, HUSH, SHAPE, REND, SEE, VEIL, BIND, SEVER).  
* Voice Nouns (Domain): What reality is made of, divided across Ithrax, Oumbra, Saal, and The Unnamed.  
* Vectors (Delivery): SELF (caster), TOUCH (melee/held tool/voxel face), BOLT (ballistic projectile obeying bodies.js), RING (radial pulse), FIELD (persistent dome/zone), ANCHOR (etched into a standing stone, door, or altar).  
* Marks (Magnitude, Geometry & Efficiency): DEEP (higher power/hardness tier), WIDE (larger radius), LONG (extended duration), SWIFT (faster cast/velocity), SOFT (Founder Seal that halves gloam.heard noise at the cost of power).  
* Links (Chaining Clauses): AND (simultaneous execution), THEN (triggers Clause 2 on hit or expiration), WHEN (Founder Seal turning any Verse into a conditional ward or trap).

# **3\. Coincidental vs. Vulgar Magic: The Eye as Paradox**

On Talveno, Ithrax is the Witness, hooking directly into eyeGaze(t), gloam.heard, shelter muffling, and the Wink. Every Verse computes an Audibility Score:

```
audibility = baseWordCost * vulgarityMultiplier * exposureMultiplier * materialDamping
```

| Casting Style | Definition | Example on Talveno | Audibility Multiplier |
| :---- | :---- | :---- | :---- |
| Coincidental (Subtle) | Nudges an existing physical state or tool; looks like luck, weather, or skill. | WAKE \+ EMBER on an existing campfire; PUSH \+ STONE on a boulder poised on a slope; REND \+ STONE while swinging a pickaxe. | 0.25x |
| Borderline | Accelerates or redirects natural forces without creating them from nothing. | PULL \+ WIND during a gale to glide off a cliff; HUSH \+ WATER over a campsite; SEE \+ VEIN via Gloam Lens. | 1.0x |
| Vulgar (Loud) | Creates energy/matter out of nothing, defies gravity, or speaks the Unnamed Voice. | Conjuring fire in a dry cave; levitating straight upward; raising a 6m stone wall from flat ground; naming the Fourth Voice. | 3.0x \- 6.0x |

## **Environmental Exposure Modifiers**

* Watched Hemisphere (Open Giantshine, Eye Open): 1.5x Gloam regeneration, 2.0x Audibility. Vulgar spells leave a brief violet afterimage visible to roaming Choir Stalkers.  
* Indoors / Karst Caves / Under Heavy Storm Clouds: 0.5x Audibility (reuses existing shelter-muffling check). Caves are natural sanctuaries for quiet spellcraft until Saal hums through the bedrock.  
* The Far Side: 0.15x Audibility (Ithrax cannot see you), but ambient Gloam is thin and stale — casters must haul charged Gloamstone batteries or burn Blood Amber to fuel large Verses.  
* During the Wink (3-hour Blood Eclipse): 3.0x spell power and free range boosts, zero Coincidental protection (everything counts as Vulgar), and wards lose half their Anchor strength.

## **Escalating Choir Backlash (Paradox Stages)**

> Where Heard lives now: `gloam.heard` (gloamFx.heard) is an alias of the one Heard meter in `src/engine/heard.js`, shared with the Gloam rites (GloamWell.attention) and saved per planet (`planet-sim-heard-<fp>`). A Verse's Audibility goes in through it; its fade, the Wink's spike and the stage effects are in BODY.md.

* Unheard to Murmur: Lantern flame flickers violet; minimap Gloam needle twitches; distant sub-audible hum in the soundscape.  
* Hum: Nearby campfires shift violet and spread faster; puddles ripple against the wind; wildlife (stags/ravens) bolt from the caster.  
* Heard: Localized tidal micro-quake knocks loose boulders; phantom Eye reflections appear in wet surfaces; Choir Stalkers begin pathing toward your last loud Verse's coordinates.  
* The Eye Turns: A brief localized storm cell forms directly overhead; Oumbra's lightning strikes your tallest nearby structure or metal gear; an unscheduled Ringfall locks onto your region — and whatever crawls out of the crater knows your voice.

# **4\. Six Concrete Verses in Action (Engine Integration)**

| Player Goal | Assembled Verse | Engine Hooks Triggered | Coincidental Trick to Stay Quiet |
| :---- | :---- | :---- | :---- |
| Tunneling / Mining | REND STONE TOUCH DEEP THEN PULL VEIN SELF | Cuts 0.5m voxels bypassing hardness tiers, then draws dropped MineralId nuggets into inventory radius. | Cast through an iron/star-iron pickaxe swing underground (0.25x \* 0.5x cave shelter). |
| Wind-Gliding Traversal | WAKE WIND SELF LONG AND HUSH WEIGHT SELF | Modifies player downward gravity \+ adds directional lift vector aligned with current global wind direction. | Jump off an obsidian cliff during high wind gusts instead of levitating from flat ground. |
| Camp Defense Ward | ANCHOR WHEN SEE DREAD RING THEN WAKE LIGHT DEEP AND PUSH FORCE | Attached to a World Builder ritual altar or castle door; triggers blinding flash \+ knockback impulse on creature entry. | Anchor into an Orichalcum inlaid threshold so it stays silent until tripped. |
| Wildfire Suppression | PULL WATER WIDE THEN HUSH EMBER RING | Evaporates nearby puddles/river moisture into mist, extinguishing spreading wildfire (K) cells and cooling terrain. | Cast standing beside a river or in rain — zero vulgarity penalty. |
| Artillery Ambush | SHAPE STONE ANCHOR THEN PUSH FORCE BOLT SWIFT | Packs loose soil/scree into a dense bodies.js boulder and fires it downslope, bowling through trees/enemies. | Trigger on an existing loose boulder at the top of a hill instead of forming one from nothing. |
| Forbidden Beast-Truce | HUSH DREAD RING LONG (Unnamed Voice) | Overrides Timber Wolf / Stag flee-and-aggro AI states so beasts ignore or follow the caster. | Always Vulgar (Unnamed Voice); cast only on the Far Side or through a Drowned Silver focus to blunt backlash. |

# **5\. Materials, Cadence & Rituals (Player Skill & Build Identity)**

## **Metallurgical Focuses (5 Mythical Ores)**

* Orichalcum (Founder Blood): Silencer. Reduces gloam.heard generation by 40-60%; essential for casting under the Eye.  
* Star-Iron (Shattered Ossuar): Amplifier. Increases DEEP magnitude and lets Verses damage Choir horrors and cut obsidian/basalt cleanly.  
* Gloamstone: Battery. Stores ambient Gloam harvested on the Watched Hemisphere so you can cast on the Far Side.  
* Blood Amber: Catalyst. Lets you add one extra LINK clause to a spoken Verse without needing a Ritual Altar.  
* Drowned Silver: Stabilizer. Prevents Saal tremors and Unnamed backlash from misfiring or warping your own stamina/sanity.

## **Spoken Cant vs. Inscribed Rituals**

* Spoken (On-the-Fly): Limited to 1-2 clauses. Fast, slotted into hotkeys, audible to the Choir.  
* Grimoire Pages / Scrolls: Composed safely at a desk or campfire. Pre-binding a Verse costs ink \+ mineral dust upfront so casting in panic has zero syntax-fumble risk.  
* World Builder Ritual Altars: Standing stones and modular altars allow 3-5+ linked clauses, permanent ANCHOR wards, and weather/geology-scale workings.

## **World-Discovery Progression (Zero Skill Trees)**

Players begin knowing 8 Starter Words (PULL, PUSH, WAKE, HUSH, LIGHT, STONE, SELF, TOUCH). The remaining 32 Words are physical discoveries: rubbing charcoal over crumbling Founder monoliths, studying cooling Ringfall craters, trading with Far Side hermits, or enduring high gloam.heard long enough to transcribe a forbidden syllable from the Choir's whispers.

# **6\. Engine Compilation Model (JSON Pipeline)**

Each word defines four properties: voice, baseGloamCost, baseAudibility, and a pure-function transform on the compiled action object.

Example compiled Verse payload:

```
{
  "name": "Quarryman's Whisper",
  "focus": "orichalcum_pick",
  "clauses": [
    {
      "verb": "REND",
      "voice": "SAAL",
      "noun": "STONE",
      "vector": "TOUCH",
      "marks": ["DEEP", "SOFT"]
    },
    {
      "link": "THEN",
      "verb": "PULL",
      "voice": "ITHRAX",
      "noun": "VEIN",
      "vector": "RING",
      "marks": ["WIDE"]
    }
  ],
  "compiled": {
    "gloamCost": 18,
    "vulgarity": "COINCIDENTAL",
    "audibilityDelta": 2.4,
    "idiomMatch": null,
    "simHooks": ["voxel.carveSphere(r=1.5, hardnessTier=4)", "mineral.magnetizeDrops(r=6.0)"]
  }
}
```

# **7\. The 40-Word Starter Lexicon**

Words marked with (Starter) are known from minute one (8 total); the remaining 32 are unlocked through exploration.

## **Verbs (10 Words) — What Reality Does**

| \# | Word | Gloam | Base Audibility | Engine Function | Discovery Source |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 1 | PULL (Starter) | 4 | 2 | Radial inward impulse, gather drops/fluids, draw wind or debris (bodies.js) | Starter |
| 2 | PUSH (Starter) | 4 | 2 | Outward impulse, knockback, hurl boulders, part fog/water (bodies.js) | Starter |
| 3 | WAKE (Starter) | 5 | 3 | Amplify an active state (stoke fire, boost wind/light, heighten tremors/senses) | Starter |
| 4 | HUSH (Starter) | 5 | 1 | Dampen, cool, calm, or suppress (quench fire, mute U audio, soothe aggro) | Starter |
| 5 | SHAPE | 8 | 4 | Additive/sculpting matter (0.5m voxel raise/flatten, freeze bridges, form mounds) | Founder standing stone |
| 6 | REND | 8 | 5 | Subtractive fracture (0.5m voxel carve, fell trees, crack ore veins/armor) | Karst cave carving |
| 7 | SEE | 6 | 2 | Reveal hidden data layers (Gloam Lens veins, pierce fog/Wink, trace paths) | Watched watchtower ruin |
| 8 | VEIL | 7 | 1 | Obscure light, mask footprints/scent, spoof eyeGaze(t) and Stalker cones | Far Side hermit |
| 9 | BIND | 9 | 3 | Tether, lock, seal, or attach a spell/effect to a target, door (E), or altar | Ruined Founder chapel |
| 10 | SEVER | 10 | 4 | Break active wards, cut Choir tethers, dispel hazards, strip creature states | Choir Stalker encounter |

## **Voice Nouns — Ithrax (The Eye: Sight, Light, Space, Foresight)**

| \# | Word | Gloam | Base Audibility | Engine Hook | Discovery Source |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 11 | LIGHT (Starter) | 3 | 2 | Lanterns, giantshine glare, witchlight orbs, shadows, blinding flashes | Starter |
| 12 | VEIN | 6 | 2 | All 33 MineralId ores, metal gear, crystalline outcrops, buried Gloam pools | Mining first Star-Iron/Orichalcum |
| 13 | PATH | 9 | 4 | Distance, ballistic arcs, sightlines, short blinks, compass/Waypoint bearings | Standing-stone road marker |
| 14 | OMEN | 10 | 5 | Foresight overlays: onRingfall impact arcs, Wink countdown, Stalker patrol paths | Surviving a Wink outdoors |

## **Voice Nouns — Oumbra (The Hollow Mother: Heat, Wind, Storm, Kinetic Force)**

| \# | Word | Gloam | Base Audibility | Engine Hook | Discovery Source |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 15 | EMBER | 5 | 3 | Campfires, spreading wildfires (K), snowmelt, drying wet ground, forge heat | Geothermal vent shrine |
| 16 | WIND | 5 | 2 | Global wind/gusts, gliding lift, smoke drift, directional push on sails/projectiles | High obsidian ridge cairn |
| 17 | STORM | 11 | 6 | Lightning, aurora magnetic charge, Ringfall sky pull, barometric pressure | Struck tree / Ringfall crater |
| 18 | FORCE | 7 | 4 | Pure kinetic energy, bodies.js throw velocity, shockwaves, impact damage | Shattered monolith debris |

## **Voice Nouns — Saal (The Drowned Bell: Earth, Water, Gravity, Sound)**

| \# | Word | Gloam | Base Audibility | Engine Hook | Discovery Source |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 19 | STONE (Starter) | 5 | 2 | 0.5m voxels (soil, basalt, obsidian), material hardness tiers, masonry/timber | Starter |
| 20 | WATER | 5 | 2 | Downhill rivers, rain puddles, snow accumulation, polar sea ice, tidal surges | River delta ruin |
| 21 | WEIGHT | 8 | 4 | Local gravity (0.8g override), pack load, buoyancy, boot footprint depth | Basalt column overhang |
| 22 | BELL | 6 | 3 | Procedural soundscape (U), footsteps, thunder, echoes, local tidal quakes | Experiencing a tidal quake |

## **Voice Nouns — The Unnamed (Forbidden: Flesh, Mind, Beasts, Unmaking)**

Rule: Any clause containing an Unnamed Noun is automatically Vulgar (3x-6x Audibility) under open sky unless cast on the Far Side or stabilized with Drowned Silver.

| \# | Word | Gloam | Base Audibility | Engine Hook | Discovery Source |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 23 | FLESH | 9 | 6 | Stamina, bleeding, hypothermia/heat, physical endurance, wound mending | Whispered at Murmur tier |
| 24 | DREAD | 10 | 7 | Fear, aggro overrides, sanity strain, Stalker gaze lock and Choir attention | Whispered at Hum tier |
| 25 | BEAST | 8 | 5 | Fauna AI (Ravens, Stags, Wolves, Trout), sensory sharing, pack pacification | Hooded Pilgrim shrine |
| 26 | HOLLOW | 14 | 9 | Void pockets, unmaking matter, harming Choir Stalkers, shattering Founder seals | Whispered at Heard tier |

## **Vectors (6 Words) — Delivery & Geometry**

| \# | Word | Cost Mult | Audibility Mult | Behavior |
| :---- | :---- | :---- | :---- | :---- |
| 27 | SELF (Starter) | 1.0x | 0.8x | Applies to the caster, worn armor, lantern (L), or held tool |
| 28 | TOUCH (Starter) | 1.0x | 0.9x | Melee reach (2.5m), targeted voxel face, tree trunk, or hinged door (E) |
| 29 | BOLT | 1.3x | 1.4x | Ballistic projectile using bodies.js gravity, wind drift, and impact hitbox |
| 30 | RING | 1.5x | 1.6x | Instant radial pulse (4m base radius) around caster or impact point |
| 31 | FIELD | 1.8x | 1.8x | Persistent 3D zone (5m dome, 15s base) interacting continuously with world state |
| 32 | ANCHOR | 2.0x | 0.5x (dormant) | Etches the Verse onto a World Builder altar, wall, door, or standing stone until triggered |

## **Marks (5 Words) — Magnitude & Founder Punctuation**

| \# | Word | Cost Mult | Audibility Mult | Effect |
| :---- | :---- | :---- | :---- | :---- |
| 33 | DEEP | 1.6x | 1.5x | \+1 Power & Hardness tier (cracks basalt/obsidian, staggers Stalkers, resists Wink decay) |
| 34 | WIDE | 1.5x | 1.4x | Doubles radius/brush width of RING, FIELD, or voxel REND/SHAPE edits |
| 35 | LONG | 1.4x | 1.2x | Triples duration of active buffs, FIELD zones, or VEIL/HUSH effects |
| 36 | SWIFT | 1.3x | 1.3x | Halves cast time, doubles BOLT muzzle velocity, flattens ballistic drop |
| 37 | SOFT (Founder Seal) | 1.2x | 0.45x | Cuts gloam.heard leakage by more than half and stops fire/light from turning violet, at \-35% raw power |

## **Links (3 Words) — Multi-Clause Syntax**

| \# | Word | Cost Add | Audibility Mult | Execution Rule |
| :---- | :---- | :---- | :---- | :---- |
| 38 | AND | \+4 | 1.35x | Executes Clause 1 and Clause 2 simultaneously (spoken max: 2 clauses; Blood Amber adds \+1) |
| 39 | THEN | \+3 | 1.15x | Fires Clause 2 at Clause 1's target point on hit or expiration |
| 40 | WHEN (Founder Seal) | \+5 | 0.7x | Conditional trigger (\[EFFECT\] WHEN \[CONDITION\]): holds Clause 1 dormant on an ANCHOR or FIELD until Clause 2 detects a creature, weather shift, or the Wink |

# **8\. The 15 Hidden True Idioms**

The game never lists these in a spellbook. Each idiom is strictly valid under the 40-word grammar, but when compiled together its words resonate into an emergent simulation behavior.

## **A. Voxels, Earth & Traversal**

## **1\. Quarry Blast**

* Verse: REND STONE TOUCH THEN PUSH FORCE  
* Emergent Effect: Fractures a 3m voxel face and converts the excavated rock directly into a directional spray of live bodies.js boulders that shatter timber, bowl over Wolves, and knock back Choir Stalkers.  
* Coincidental Trick: Cast mid-swing with a pickaxe inside a cave (0.25x tool grounding \* 0.5x cave shelter).  
* Discovery Clue: Half-collapsed strip-mine shafts in granite arcs with fanned boulder tracks leading outward.

## **2\. Founder's Span**

* Verse: SHAPE STONE TOUCH AND WAKE PATH LONG  
* Emergent Effect: Continuously extrudes a walkable 1.5m-wide 0.5m-voxel causeway ahead of your boots as you sprint across ravines or rivers, pulling soil/stone weight straight from your Pack (I) or adjacent cliff walls.  
* Coincidental Trick: Always Vulgar under open sky; safe only inside deep karst caverns or on the Far Side.  
* Discovery Clue: Broken sky-bridges spanning obsidian chasms with a single glowing Founder seam still intact.

## **3\. Root-Fell**

* Verse: WAKE WEIGHT TOUCH THEN REND STONE  
* Emergent Effect: Momentarily triples the downward mass of a standing tree or overhanging voxel ledge while snapping its base — cleanly dropping a solid walkable fallen log across a river in your exact facing direction, or triggering a rockslide to seal a cave tunnel behind you.  
* Coincidental Trick: Cast during high wind gusts or a natural tidal quake (0.25x Audibility).  
* Discovery Clue: Timber-cutter camp notes describing trees that fell uphill without an axe mark.

## **4\. Dry-Well Siphon**

* Verse: PULL WATER RING WIDE THEN SHAPE STONE  
* Emergent Effect: Vacuums rain puddles, mud, and shallow river water out of a basin and bakes the damp clay/soil beneath into dry, high-hardness foundation stone — erasing muddy boot footprints and waterproofing dug-out basements.  
* Coincidental Trick: Borderline (1.0x) during dry daylight; Coincidental (0.25x) beside a geothermal vent.  
* Discovery Clue: Bone-dry circular hollows preserved in the middle of monsoon floodplains.

## **B. Weather, Fire & Survival**

## **5\. Hearth-Ward**

* Verse: WAKE EMBER RING SOFT  
* Emergent Effect: Projects a warm, non-violet microclimate around a campfire or shelter: melts accumulating snow off World Builder roofs, evaporates nearby puddles, staves off cold during the Wink, and holds fire-shy Timber Wolves outside the ring without attracting Ithrax's gaze.  
* Coincidental Trick: Cast directly onto an already burning campfire or lantern (0.25x Audibility).  
* Discovery Clue: Warm snow-free rings found around abandoned Hooded Pilgrim bivouacs.

## **6\. Glacier-Step**

* Verse: HUSH WATER TOUCH SWIFT  
* Emergent Effect: Flash-freezes rivers, rain puddles, or tidal surf into buoyant, walkable ice plates directly ahead of your stride (and traps swimming River Trout beneath clear ice). Plates crack audibly if your Pack (I) weight is heavy.  
* Coincidental Trick: Coincidental (0.25x) in snowy or sub-zero biomes; Vulgar (3.0x) on warm tropical rivers.  
* Discovery Clue: Polar sea-ice engravings left by Far Side exiles.

## **7\. Gale-Sled**

* Verse: HUSH WEIGHT SELF AND WAKE WIND  
* Emergent Effect: Drops caster gravity from 0.8g to 0.2g and couples your velocity vector to Talveno's live global wind layer, turning volcanic ridges into long-distance hang-gliding launchpads.  
* Coincidental Trick: Leap off a cliff during an active gust or monsoon (0.5x Borderline) rather than lifting off flat ground (4.0x Vulgar).  
* Discovery Clue: Torn cloth pennants tied to high basalt pinnacles pointing downwind.

## **8\. Ash-Quench**

* Verse: PULL WATER FIELD THEN HUSH EMBER  
* Emergent Effect: Strips moisture from rain, snow, or rivers to spawn a dense low-lying fog bank that extinguishes spreading wildfires (K) — including stubborn violet Gloam-fires — and temporarily occludes eyeGaze(t) overhead.  
* Coincidental Trick: Cast beside a river, shoreline, or during rainfall (0.25x Audibility).  
* Discovery Clue: Charred woodland boundaries where violet fire stopped in a razor-sharp circle.

## **C. Minerals, Ringfall & Metallurgy**

## **9\. Star-Call**

* Verse: PULL VEIN FIELD DEEP AND WAKE STORM  
* Emergent Effect: Functions only on the Watched Hemisphere under open sky. Hooks into onRingfall to drag a fist-sized fragment out of Ossuar's overhead rings onto your target FIELD — carving a smoking impact crater packed with harvestable Star-Iron (and violently spiking gloam.heard).  
* Coincidental Trick: None — always Extreme Vulgar (6.0x). Casting it during an existing Ringfall shower halves the Audibility penalty by blending into the natural barrage.  
* Discovery Clue: Scorched stone circles where every compass needle points straight down into a slag pit.

## **10\. Founder's Ear**

* Verse: WAKE BELL TOUCH THEN SEE VEIN WIDE  
* Emergent Effect: Sends a seismic Saal ping through the bedrock that multiplies your Gloam Lens depth and radius by 4x, rendering subsurface MineralId strata by acoustic density — exposing deep Orichalcum tidal seams, buried caves, and underground streams.  
* Coincidental Trick: Cast on the impact frame of a pickaxe strike (0.25x Audibility to Ithrax — though omitting SOFT still nudges Saal's tremor counter).  
* Discovery Clue: Resonant tuning notches cut into ancient mine pillars.

## **11\. Cold-Forge**

* Verse: WAKE EMBER TOUCH AND SHAPE VEIN  
* Emergent Effect: Induces flameless magnetic eddy-heat inside raw ore or metallic objects — letting you field-smelt iron, copper, and Star-Iron without a smoky campfire, repair tool durability on the road, or superheat a hostile NPC's metal weapon until they drop it.  
* Coincidental Trick: Coincidental (0.25x) when cast at an active forge; Borderline (1.0x) in the open.  
* Discovery Clue: Uncharred crucibles full of cleanly cast Orichalcum ingots found in freezing Far Side caves.

## **D. Choir Stalkers, Stealth & Cosmic Horror**

## **12\. Dead-Air Shroud**

* Verse: HUSH BELL SELF LONG  
* Emergent Effect: Zeroes your procedural soundscape output (U) — silencing boot footsteps, pickaxe hits, tree falls, and door creaks (E) — while softening snow/mud footprint impressions so Choir Stalkers and Timber Wolves cannot track you acoustically.  
* Coincidental Trick: Always quiet (0.5x Audibility), but holding it active while sprinting drains Gloam rapidly.  
* Discovery Clue: Carved into the lintel of a sunken Far Side monastery where even the wind makes no sound.

## **13\. Blind the Pupil**

* Verse: VEIL LIGHT SELF AND HUSH DREAD  
* Emergent Effect: Wraps you in a heat-haze refraction that breaks giantshine glare and masks your gloam.heard aura for 20s, allowing you to slip straight across a Choir Stalker's gaze cone or sprint across open Watched plains during the Wink without drawing a lock.  
* Coincidental Trick: Uses the Unnamed noun DREAD, making it Vulgar (3.0x) unless cast through a Drowned Silver focus — in which case it drops to silent cover.  
* Discovery Clue: Scratched onto a cracked mirror carried by a dead Pilgrim on the border of the Watched Hemisphere.

## **14\. Nail-Drive (Ward of the Dead Gods)**

* Verse: BIND HOLLOW ANCHOR DEEP WHEN SEE DREAD RING  
* Emergent Effect: Etched into a World Builder Ritual Altar, castle door (E), or standing stone inlaid with Orichalcum or Star-Iron. Sleeps silently until a Choir Stalker crosses the ring, then erupts in red-gold Founder light — physically pinning the Stalker in place and severing its link to Ithrax so mundane steel can kill it.  
* Coincidental Trick: Dormant ANCHOR emits 0 Audibility until tripped; requires refreshing after surviving a Wink.  
* Discovery Clue: Intact doorway thresholds in Founder ruins surrounded by piles of petrified Stalker ash.

## **15\. Borrowed Eyes (The Raven's Omen)**

* Verse: BIND BEAST BOLT AND SEE OMEN LONG  
* Emergent Effect: Transfers your camera into the nearest soaring Raven for 15s with an active foresight overlay highlighting Ringfall drop zones, Choir Stalker patrol routes, and distant settlements. Price: Uses the Unnamed voice — when you snap back to your body, Ithrax knows your exact coordinates, and every Raven in render distance briefly lands and stares at you with violet eyes.  
* Coincidental Trick: None (always Vulgar on the Watched Hemisphere; safe only if cast from under a cave mouth or roofed tower).  
* Discovery Clue: Whispered directly into the player's audio channel (U) if you stand still while a flock of Ravens circles overhead at Hum corruption or higher.


# **9\. Costs and Discovery**

Code: `src/engine/cantcost.js` (pure, `tests/cantcost.test.mjs`), applied by `cantfx.js` at cast time; the body's share is paid by `body.js`, creatures react through one hook in `creatures.js`, the mode comes from `survival.js`. The Cant above is unchanged: these are costs and reasons to travel, not new rules of grammar.

## The body pays (Survival only)

Every spoken Verse takes warmth out of the speaker's core and leaves them tired, by its Gloam cost and its own loudness (its Audibility before the place's exposure, so the same Verse costs the same body under the Eye and on the Far Side):

```
units   = gloamCost x (1 + ln(1 + loudness))
core   -= 0.25 kJ x units / 260 kJ per K      (BODY.md: 75 kg, 3.47 kJ/kg/K)
fatigue += 1.1 kJ x units / 72 kJ per point   (BODY.md: pts/h = (M - 150 W) / 20)
```

| Verse | Core | Fatigue |
| :---- | :---- | :---- |
| WAKE LIGHT SELF (starter, Coincidental) | -0.013 C | +0.2 |
| Quarryman's Whisper (REND STONE TOUCH DEEP) | -0.07 C | +1.1 |
| Gale-Sled (Vulgar) | -0.14 C | +2.2 |
| Star-Call (Extreme Vulgar) | -0.38 C (like ~9 min in 10 C water) | +6 (some five minutes of hard running) |

Creative costs nothing. **When the body is spent** the Verse still goes off, but the Cant never takes the core below 35.0 C or Fatigue past 100: whatever share of the cost the body cannot pay, the Verse loses (down to a quarter of its strength). The toast says so: "cold: the Verse comes out thin", or below 60 % "your voice cracks: too cold / worn to carry the Verse". No dice: rest by a fire and the full Verse comes back.

## The Verse draws the local Gloam (both modes)

A Verse draws 0.6 x its Gloam cost (0.35 with a Gloamstone focus) from the local Gloam well (gloam.js: 30 units x the local strength, refilling in 45 s) and from **stored Gloam**. Local Gloam counts at `strength / 0.45` (at most 1): typical Watched ground (~0.55) is full; the Far Side (~0.12-0.2) gives 30-45 %. Stored Gloam always counts in full. Where the local Gloam is thinner than full the store is spent first; elsewhere it only tops up a drained well. **Strength = what the Verse got / what it needed, never below 20 %.** It scales the Verse's power (durations, pushes), its radius (`0.55 + 0.45 x strength`), the Quarry Blast's boulders and Star-Call's iron. Spamming Verses in one spot drains the well, so they thin out there too. The Audibility is not reduced: a weak Verse is heard as loudly.

**The store**: raw gloamstone in the pack holds up to 60 units (60 x (1 - e^-kg): a handful of crystal ~38), the crafted Gloamstone Focus 30 more. It charges quietly from thick Gloam (0.25 units/s at strength >= 0.55, nothing below 0.3), so you charge it on the Watched Hemisphere and carry it to the Far Side; it is saved per planet (`planet-sim-gloamstore-<fp>`). Lose the stone and you lose its charge.

The grimoire (C) shows the local Gloam, what a Verse speaks at here, the stored charge and the words known (one marked line under the preview). The Gloam meter at the bottom of the HUD still shows the local strength.

## Others hear you cast (both modes)

At cast time (no per-frame scans), every creature and person in the living world is checked once against two radii:
- **ears**: the Verse as a voice of 50 dB(A) for loudness 1, +10 dB per tenfold (speech ~50-60 dB at 1 m, raised ~70, a shout ~80-88: Pearsons et al. 1977), falling off as the inverse square to 30 dB of still woods (45 dB in a gale): **10 m x sqrt(loudness)**, 4..220 m. A starter verse: 10 m; Gale-Sled: 57 m; Star-Call: 143 m;
- **the Choir's ear** (horrors only): 15 m x sqrt(Audibility), 6..260 m, so they hear far under the Eye and little on the Far Side.

| Who | Reaction (for 6 + 2 sqrt(loudness) s, at most 40 s) |
| :---- | :---- |
| Animals (ravens, stags, wolves, trout) | flee |
| People (pilgrims, wardens, scribes, races) | stop and turn to watch you; a loud **Vulgar** Verse within a third of the radius makes them flee |
| Monsters (orcs, trolls, wights...) | stop and watch you |
| Horrors | walk to where the Verse was spoken (a watched Choir Stalker still freezes) |

**Hook for factions**: `cant.onVerseHeard(fn)` (returns an unsubscribe). `fn(ev)` gets `{ comp, pos, loud, radius, horrorR, heard: [{ agent, reaction, dist }] }` before the reactions are applied and may change any `reaction` ('flee', 'wary', 'drawn', or null to ignore). `cant.lastHeardBy` keeps the last event.

## Discovery

**Creative** keeps all 40 words (sandbox). **Survival** is Discovery: the 8 starter words, plus every word already found (switching modes never wipes them); in Survival the grimoire's mode button cannot open all 40. For now words are found by:
- speaking any Verse beside the thing: **EMBER** by a fire, **WIND** in a gale (10 m/s+), **WATER** by water or snow, **ANCHOR** at a Ritual Altar;
- the Choir's whispers (as the lexicon says): **FLESH** at A Murmur, **DREAD** at The Hum, **HOLLOW** at Heard;
- carrying a mined mythical ore (star-iron, orichalcum, gloamstone, blood amber, drowned silver): **VEIN**.

**Hook for hand-made sources (step 2)**: `cant.discoverWord(word, source)` learns a word (returns true if it was new, toasts it with the source, saves it, and calls `cant.onWordDiscovered(word, source)` if set). Founder monoliths, ruins and hermits should call it.

# **10\. How casting feels now (aim, look, sound)**

Code: `src/engine/cantcast.js` (aim and the casting flow), `cantaim.js` (pure aim maths and the kind tables, `tests/cantfeel.test.mjs`), `spellstyle.js` (who a Verse looks and sounds like: each Voice's palette, glyph, motion and timbre), `spellcore.js` (what every cast draws, pure), `spellpools.js` (ground marks and trails), `spellatlas.js` (the sprite atlas), `cantparticles.js` (the particle pool), `cantvisual.js` (puts it all on the GPU), `cantsound.js` (WebAudio synthesis). Tests: `tests/spellfx.test.mjs`. `cantfx.js` still decides what a Verse does; costs, the Heard meter, Audibility and strength are unchanged.

## The casting flow (no new key)

| Input | What it does |
| :---- | :---- |
| **X** | Readies the active Verse: a centre crosshair in its Voice's colour, the line *Verse ready: \<name\>* with where it will land, a glowing hand with the Cant's rune turning in it, a held hum. |
| **X** again, or **left click** | Speaks it where the preview shows. While a Verse is readied, left click does not dig, build or strike. |
| **Right click** (or Escape) | Lets it go unspoken. It costs nothing. |
| Grimoire (C) **Speak Verse** button | Closes the grimoire and readies the Verse (it no longer fires blind). |

Opening the grimoire or build mode lets a readied Verse go. If the aim can't be used (out of range, or no ground under the crosshair), the release is refused with the reason and the Verse stays readied. Move closer and speak again. Refused releases cost nothing.

## Why it was hard to aim

Every Verse used to land on a fixed point 6 m along the view (18 m for BOLT). That point dropped to the ground only if it was already below it. Looking level, the effect landed in mid-air 6 m ahead. There was no preview, so nothing showed where the Verse would go.

## The aim

The view ray is tested against the ground every frame with a ray-march of the height function (`marchHeight`: about 20-30 height samples, with bisection at the crossing). Every second frame it is also tested against the real chunk meshes and placed buildings (dug pits, overhangs, caves, walls), the same way digging aims, and against loose boulders as spheres. Where the meshes disagree with the height field, the meshes win. Each Verse gets one of five aim shapes:

| Shape | Verses | Preview | Range |
| :---- | :---- | :---- | :---- |
| Self | SELF vector, SEE, WAKE BELL, Gale-Sled, Dead-Air, Blind the Pupil, Founder's Span/Ear, Cold-Forge, Borrowed Eyes | ring at your feet at the effect's radius (an arrow for SELF pushes, which throw you) | — |
| Area | everything aimed at a place: REND/SHAPE STONE, HUSH EMBER, WATER, LIGHT (not SELF), the Unnamed, STORM, wards, most idioms | ring on the ground at the **real radius**, following the ground; red when out of range | TOUCH 6.5 m (lexicon), RING 18 m, FIELD 24 m, ANCHOR 10 m, Star-Call 40 m |
| Cone | PUSH/PULL FORCE, WIND, STONE (not SELF), Quarry Blast | flat cone from the hand, 18° half-angle (WIDE 30°) | TOUCH 8 m, RING 12, FIELD 14 (WIDE ×1.4) |
| Line | WAKE EMBER, WAKE WEIGHT, Root-Fell | line from the hand to the point; snaps to the tree trunk you look at | TOUCH 6.5 m, felling 12-14 m |
| Arc | BOLT vector | the bolt's real ballistic arc and a ring where it comes down | flights under 4 s |

The ring's radius is the radius the effect actually uses. These are the very numbers `cantfx.js` passes to the terrain, fire and creatures, via `verseRadius`/`effectRadius`, including the Verse's present strength. A thin Gloam well shrinks the ring before you speak, and the ready line says *thin Gloam 60 %* or *the Gloam well is dry: 20 %*.

**Effects land where the preview showed.** Area and line Verses send a streak from the hand to the point at the speed of their Voice (Ithrax's lance 70 m/s, Oumbra 48, Founder 44, the Unnamed 38, Saal's heavy streak 30; SWIFT ×1.5), never under 0.12 s or over 0.6 s, so the flight reads. A BOLT flies the arc it showed: 38 m/s, a strong sling cast (sling stones leave at about 30-45 m/s), doubled by SWIFT, falling under the moon's 7.8 m/s² (`physics.js gravityAt`). It changes the world where it comes down. Pushes run down the cone at once. Star-Call's star falls out of the sky for 0.9 s. The Verse is paid when spoken and the world changes when it arrives.

## What changed in what Verses do (aim and bugs, not rules)

- **Pushes and pulls hit what is in the cone.** Boulders and stones (bodies.js) get an impulse of 4,000 N s × power. A strong human shove is about 300 N s, so the Cant hits like a dozen people: a 0.8 m granite boulder (~720 kg) leaves at about 5.5 m/s, and light stones are capped at 14 m/s. Creatures in the cone are knocked back up to 2.5 m and flee. A **SELF** push or pull still throws you. Before this, every PUSH FORCE/WIND threw *you*, whatever its Vector.
- **PUSH STONE with nothing loose in the cone** tears a boulder out of the aimed ground and hurls it. The **Quarry Blast** boulders leave the carved face along your aim. Both used to call `props.dropBoulder(position, velocity)`, but that call takes a radius, so no proper boulder ever appeared.
- **HUSH EMBER and Ash-Quench put fires out.** They called `fire.extinguishNear`, which does not exist, so they did nothing. Now burning cells within the radius are soaked, the way rain does it in `fire.js`. If they had only just caught, they are left scorched instead of burnt. Fire on its way into the radius is stopped.
- **WAKE EMBER** lights the exact point or trunk you aim at, through the fire system's own `ignite`. **WAKE LIGHT** (not SELF) hangs its witchlight where you aimed. **STORM** brings its bolt down at the aimed point, using the fire system's own strike: it hits the tallest fuel near the point, and only now and then starts a fire.

## The look of each kind (SPELL LOOKS, slice 1)

**Every Verse wears its Voice.** The kind of effect decides the *shape*; the Voice decides the colour, the glyph, the motion and the sound. A SOFT seal turns any Verse into Founder work, and wards are always Founder work (a ward is a seal).

| Voice | Colours | Glyph | Motion |
| :---- | :---- | :---- | :---- |
| Ithrax, the Eye | pale blue-white, cold | an almond eye in a ring | thin, quick lines (sparks stretched long), a ring running out, the Eye opening on the ground |
| Oumbra, the Hollow Mother | violet with a sick green | branching like lightning | crawling motes that wander outward, a twitching streak, branching fire on the ground |
| Saal, the Drowned Bell | deep teal and bronze | three rings | slow and heavy: a streak that eases in, slow rings rolling out through the ground one after another |
| The Unnamed | a dark core with magenta and cyan edges | a jagged rip | wrong: colours split into twins, everything flickers, a dark knot that should not be there, the view inverts for a blink |
| Founder Seals | warm red-gold | a nail through a ring, twelve ticks, two squares | crisp sparks and a seal pressed into the ground |

| Kind | Shape |
| :---- | :---- |
| Push | two shock rings running out on the ground, a flash, sparks thrown along the aim, dust kicked up along the cone |
| Pull | a ring closing in, streaks converging on the pull's centre (on you, for a cone), dust dragged along |
| Fire | embers rising and shrinking, flame tongues, smoke, a pale heat shimmer, a scorch left on the ground |
| Quench | cold mist spreading low, steam rising, rime on the ground |
| Light | a bloom and the Voice's glyph opening round the witchlight orb, motes circling it |
| Veil / Hush | dark smoke and motes swirling inward, a closing ring, a dome |
| Stone | rock chips thrown spinning and falling back, dust boiling up, a crack decal left on the ground |
| Water / Ice | ice shards thrown, cold mist, a frost ring and rime |
| Wind | pale streaks spiralling up round the centre |
| Bell | rings rolling out through the ground (three for Saal), dust jumping, a faint crack |
| Sight | the Eye opening on the ground, a slow second ring, motes rising |
| Storm | branching lightning from 70 m up (a core and a glow that flicker out), a flash, a scorch |
| Ward | Founder sparks, a turning Founder seal and a counter-turning rune on the ground, a banded dome |
| The Unnamed (beast) | shards drawn into the centre, dark smoke, the Choir's tear |
| Star-Call | a star falling out of the sky with a long trail, two shock rings, a crater crack and scorch, a big flash and a brief whitening of the view |
| **Any Vulgar Verse** | the Choir's violet tear (a flickering rip in the air) leaking violet shards, and a blink of inversion when close |

The Marks scale it. WIDE is larger (ring ×1.6, ×1.3 particles, wider trails). SWIFT is faster (×1.7 speed, ×0.7 life, a ×1.5 quicker flight). DEEP is denser (+45 % particles per extra tier). SOFT is muted (×0.45 opacity, Founder gold, no flash, a seal glyph). A thin Verse is thinner and fainter.

**Casting.** A readied Verse shows the hand glowing in its Voice's colour, the Cant's rune turning in it and the Voice's own glyph turning the other way inside, with motes curling off the fingers; the crosshair and preview take the same colour. Speaking bursts sparks from the fingers along the aim, flashes the Voice's glyph open, and sends a glowing head with a ribbon trail to the target.

**How it is built** (`spellcore.js`, drawn by `cantvisual.js`). Everything comes from parts made once at start; a cast never makes a material, a light, a mesh or a texture, and nothing grows however much you cast:
- **One sprite atlas**: 16 shapes drawn procedurally at start into one 1024 px canvas (spark, ember, mote, smoke, ring, rune, shard, the five Voice glyphs, scorch, crack, frost, glow). No image files.
- **Glow particles**: 2,048 instanced quads, additive, one draw call, with the 48 flares (the hand, orbs, flying heads, blooms, the tear) in the same buffers. Each particle has a sprite, a size and a colour at birth and at death, a spin, a stretch along its motion and a flicker.
- **Smoke particles**: 1,024 instanced quads, alpha-blended, one draw call (dust, smoke, mist, rock chips, the Unnamed's dark).
- **Ground marks**: 48 glowing (rings, ripples, glyphs) and 24 dark (scorch, crack, frost), two draw calls, each fading in its own time (a crack stays 20 s, a star's crater 40 s).
- **Trails**: 12 ribbons of 32 points, one draw call, for whatever flies and for lightning.
- **Domes** (3), and three **light markers** (the impact flash, the newest witchlight, the readied hand) that the light pool (`lightpool.js`) copies into its fixed lights. No light is ever added or removed.
- **The view tint** for storms, stars and the Unnamed is a page layer, not a draw.
- **Shaders are compiled at load** (`renderer.compile`), and the atlas is uploaded then too, so the first cast does not stall.

What it replaced (audit of the feel-pass version): one round soft dot for every particle (two `THREE.Points`), plus 47 separately pooled meshes and sprites, each with its own material (10 rings, 3 domes, 3 seals, 4 cracks, 3 tears, 4 blooms, 4 heads, 6 orbs of two sprites each, 2 lightning ribbons, the hand and its rune), each its own draw call while alive: 49 materials in all, now 13 (with the aim preview's five). Every impact allocated vectors, closures and list entries, each strike new arrays, and every frame filtered the orb list (an allocation and a search per frame). No shader was compiled before the first cast, and the shared light was made at the first flash, so the first cast hitched.

## The sound of each kind

Each cast has three layers, synthesised on the soundscape's own WebAudio context with no files: **cast** at the hand, **travel** following what flies, **impact** where it lands. The kind gives the body of the sound (thumps, filtered noise sweeps, crackles, struck-bell partials 1 : 2.76 : 5.40 : 8.93); the **Voice** adds its timbre:

| Voice | Timbre |
| :---- | :---- |
| Ithrax | *glass*: two sines 4.5 Hz apart, the cold beating of a wet rim, high |
| Oumbra | *growl*: a saw rising a fifth through a band-pass that opens like a throat, with ozone crackle |
| Saal | *hum*: a sub-bass sine and its octave ("bone hum") under a low struck bell, with a deep room tail |
| The Unnamed | *whisper*: noise through two sliding vocal formants (F1 500→800 Hz, F2 2400→1100 Hz), stuttering, and a reversed swell that stops dead |
| Founder | *chime*: short, bright inharmonic metal partials, a struck bar |

The readied Verse holds a quiet hum in its Voice's pitch (Ithrax a beating high tone, Oumbra a low filtered saw, Saal a 55 Hz sine, the Unnamed a shuddering one, Founder a soft triangle). Every sound is **placed in the world** with a panner in the listener's frame (updated each frame), so it comes from where the spell is, and fades with distance (inverse law from 4 m); a flight's sound moves with it. A shared synthetic room (one convolver, made at the first cast) gives each Voice its own amount of tail (Saal most). Loudness follows the Verse's own loudness, its Audibility before the place's exposure, the number the body cost uses. A SOFT-sealed Verse is at ×0.35 and muffled. A **Vulgar** Verse sounds wrong: its tones go 38 cents flat, and a layer of detuned saws through a 37 Hz ring modulator slides down a fourth and cuts off instead of fading. Everything goes through the master gain, so U mutes it. The Voice chime (`playCantVoice`) still plays when you speak.

## Feedback

- **HUD**: when the Verse arrives, the toast says what it did, for example *a 2.7 m hollow is torn open*, *a boulder, a creature thrown back (3.8 m/s)*, *fire takes* or *2 burning patches go out*. A pushed boulder is followed until it stops: *Push: the boulder rolls 6.2 m*. When it does nothing, the toast says so: *the air shoves, but nothing loose is in reach*, *the Verse rings out, but nothing here answers it*.
- **Fizzles**: *Out of range: that ground is 33 m away, this Verse reaches 6.5 m*, *Aim at the ground*, *the bolt would not come down*, *The Verse falls apart: \<reason\>* (an invalid Verse), *the Gloam well here is dry: the Verse comes out at 20 %*.
- **Camera kick**: a short jolt on pushes (stronger for WIDE and Quarry Blast), the Bell's quake, storms and Star-Call. It is softened by distance and halved for SOFT.

## Cost

Measured in node with the real modules, with no GPU. Aiming costs 0.04-0.11 ms a frame with the real height function. The spell parts: three casts alive (about 350 parts) step in about 0.08 ms a frame; both particle pools full with every mark and trail alive (about 3,200 parts) in about 0.22 ms. One impact spawns 60-300 parts (a Vulgar Star-Call is the worst) in under 0.1 ms. Drawing is at most five draw calls for all spell effects (plus a dome while a ward or veil stands, and the aim preview while aiming); uploads cover only the live part of each buffer. `window.__castFeel.hudLine()` gives the live cost in the browser; it is counted in F3's *cant* line.

**Not seen on screen yet**: all of this was built and tested without a browser or GPU. Colours, sizes, the atlas shapes, the hand's position, sound levels, the room's tail and the kick strength may want tuning by eye and ear. Heat haze is faked with pale shimmer puffs, not a real distortion. BOLT flights have gravity but no wind drift yet.
