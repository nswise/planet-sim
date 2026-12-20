# RPG layer, part A: items, armour, random loot, crafting currencies, stats

The item layer that progression (part B) and modular buildings (part C) build on.
Everything here is ours: names, affixes, rarities, currencies and looks are
original and set on Talveno (LORE.md). The idea of the loot is the familiar one
from action RPGs (rarity tiers, random affixes from pools gated by item level,
fixed uniques, crafting currencies); nothing is copied from any game.

## Files

| File | What it is |
| --- | --- |
| `src/engine/stats.js` | Pure. The one registry of the player's modifiers (`stats`), the stat keys, and the small helpers each hook calls. |
| `src/engine/itemtables.js` | Pure data: slots, armour materials and masses, bases, rarities, affixes, relics, drawbacks, the creatures' blows, currencies, and `GAME`, the one table of game numbers. |
| `src/engine/itemmath.js` | Pure. Rolling, naming, what an item gives (`itemMods`), salvage, currencies, the tooltip text, comparison, save/load of one item. |
| `src/engine/lootmath.js` | Pure. Item level, drop chances, what a kill or a buried cache gives (`LOOT_GAME`: the loot's game numbers). |
| `src/engine/itemcraft.js` | Pure. Tanning, armour/shield/cloak/focus/jewellery recipes, the six currency recipes, crafting stations, crafted rolls. |
| `src/engine/gear.js` | Pure (optional storage). The store: carried items, the eleven slots, items on the ground, old-pack migration, saving. |
| `src/engine/items.js` | Browser. `installItems(...)`: the Gear section of the pack drawer, loot, ground markers, E, the buried cache, and the wrappers that apply the stats. |
| `tests/items.test.mjs`, `tests/stats.test.mjs` | 21 node tests. |
| `tools/perf/smoke-items.mjs` | Runs main.js's frame loop in node and plays the item layer through (Survival, crafting, E, loot, a blow on plate, a currency, salvage) and times the item frame. |

## Controls (no new key)

- **I**, the pack drawer: a **Gear** section at the top (fold it with ▾).
  - The eleven slots (main hand, off hand, head, body, hands, legs, feet, cloak, two rings, a charm). Click a worn item to take it off.
  - **Carried**: click an item to wear it; hover for the tooltip (base figures, affixes, mass, level, a relic's lore, and what changes against what you wear in that slot, green better, red worse). **▸** opens the item: Wear/Take off, **Salvage** (what it gives is listed), **Drop**, and every crafting currency you hold.
  - The stats line: armour cut / point / blunt (J) and every other non-zero stat.
  - **Armoury** (folded at first): armour, shields, cloaks, foci, rings and charms, filtered by material, with the station you are at.
  - Creative: a **Conjure** row makes one item of each rarity (level 30).
- **E** takes an item lying on the ground (looked at, or the nearest within 2.6 m of your feet) before anything else E does (talking, searching, resting, foraging). The dead are searched with E as before: their gear is in what they carry.
- **Key 1** takes up the weapon in your main hand (choosing a weapon in the old drawer list now puts it in the main hand).
- Looking at an item on the ground shows its name under the crosshair in its rarity's colour; each lies under a small spinning rhombus and a faint beam of that colour (up to 30 within 90 m).

## The item model

    { uid, base, ilvl, rarity, affixes: [{ id, t (tier), v, strong? }], drawback?: { id, v }, quality (0-20 %), name, relic? }

- **Bases** (76): the 12 weapons keep weaponmath.js's ids and recipes (an old pack's weapon ids become plain items, once); armour by slot and material (generated from the material and class tables); shields and Cant foci in the off hand; cloaks; Founder seal-rings and Nail charms.
- **Item level** (1-60) gates the affix tiers: a tier rolls only at or above its minimum level; among the allowed tiers the choice is even, the value is uniform in the tier's range. No affix and no stat twice on one item.
- **Quality** (0-20 %) raises the base's own figures (armour, shield block; a weapon's blow as `melee_dmg_pct` / `ranged_dmg_pct`). Crafting stations give 0-10 %, Founder Dust raises it.
- **Names**: marked items read prefix + base + suffix ("Whetted Iron Seax of the Flicker"); storied items get a name of their own from two parts and the base's noun ("Tidewatch Hauberk"); Choir-touched items are "Whispering ...", "Bruised ..."; relics have their own.

### Slots

`main, off, head, body, hands, legs, feet, cloak, ring1, ring2, amulet`. A shield only blocks with a one-handed weapon (a spear or axe in two hands cannot use it; it is then just carried).

### Rarities (original names; colours read on the drawers' dark blue-grey)

| Rarity | Colour | Affixes |
| --- | --- | --- |
| Plain | `#cfc8b8` parchment | none |
| Marked | `#8fd3a0` sage | 1-2 (at most one prefix, one suffix) |
| Storied | `#7fb4f2` pale blue | 3-5 (up to three prefixes, three suffixes) |
| Founder Relic | `#eda65a` red-gold | fixed mods, a name, one line of lore (13 of them) |
| Choir-touched | `#cf9fff` Gloam violet | what it had, plus one strong affix (1.5x its top tier's best, whatever the level) and one drawback. Nothing changes it after, except Founder Dust. |

Drawbacks: the Choir hears you through it (+4..10 Heard an hour), your Verses ring louder below (+15..30 % audibility), it drinks a little of you (-0.5..-1.5 Health an hour), it is always cold (-0.1..-0.25 clo), it weighs on more than the body (+6..12 % fatigue).

### Armour: materials, masses and protection

Armour `A` (J) of an edge is **the blow energy it halves**: a blow of energy E
comes through as E x E / (E + A), so the Health it takes is scaled by E / (E + A)
(`stats.js armourHp`). A piece gives A x the share of blows that land on its
region (`GAME.COVER`: head 0.12, body 0.38, hands 0.07, legs 0.3, feet 0.05; the
rest is face, neck and gaps). `armour` adds to every edge. Sources: Royal Armouries
notes and A. Williams, *The Knight and the Blast Furnace* (2003) for masses and
arrow tests (a bodkin needs ~80-120 J through mail over padding, far more through
1.5-2 mm of hardened plate; both pass blunt trauma readily); ASHRAE 55 garment
tables for warmth. Body piece masses: mail hauberk 10.5 kg (9-12), gambeson 3.5 kg
(2.5-4), steel breastplate 7.5 kg (6-8); a full steel harness (helm, breastplate,
gauntlets, leg harness, sabatons) 18.2 kg (15-25).

| Material | Class | A cut / point / blunt (J) | Body piece kg | Drops from ilvl | Virtue |
| --- | --- | --- | --- | --- | --- |
| Rawhide (hide) | soft | 25 / 15 / 12 | 3 | 1 | - |
| Leather (leather) | soft | 35 / 20 / 15 | 2.85 | 3 | - |
| Linen (gambeson) | padded | 60 / 45 / 70 | 3.5 | 5 | - |
| Iron (mail) | mail | 500 / 90 / 20 | 10.5 | 12 | - |
| Iron (lamellar) | scale | 400 / 160 / 45 | 11 | 16 | - |
| Steel (plate) | plate | 1500 / 600 / 80 | 7.5 | 24 | - |
| Star-iron (stariron) | plate | 1600 / 700 / 90 | 7.88 | 34 | horror_ward_pct 8 |
| Orichalcum (orichalcum) | scale | 700 / 300 / 60 | 8.8 | 38 | cant_power_pct 6, horror_ward_pct 6 |
| Drowned-silver (dsilver) | mail | 500 / 120 / 25 | 11.03 | 36 | horror_ward_pct 14 |
| Amber-lacquered (amber) | soft | 120 / 80 / 40 | 3.3 | 34 | health_regen 1 |
| Gloamstone (gloamstone) | scale | 450 / 200 / 50 | 11 | 40 | cant_power_pct 8, gloam_draw_pct -6 |

Classes and pieces: soft (cap, jerkin, gloves, leggings, boots), padded (coif,
gambeson, mitts, chausses), mail (coif, hauberk, mittens, chausses), scale
(lamellar helm, coat, splinted gauntlets and leggings), plate (helm, breastplate,
gauntlets, leg harness, sabatons). Warmth: a body piece adds its material's clo
(hide and leather 0.15, gambeson 0.3, metal ~0), other slots a share of it.

What it means (full sets, worn whole): an orc's cut (160 J) comes through full
plate at ~10 %, a wolf's bite (50 J) at ~8 %, a troll's hammer (600 J blunt) at
~88 %: plate turns blades, not a troll. A mail hauberk alone lets ~40 % of a Warden's cut through;
a hide jerkin hardly slows it. **Mass counts**: worn gear is in the pack's load
(`pack.totalKg`), so the walking cost (Pandolf) and Fatigue feel plate's 18 kg.

The creatures' blows (`itemtables.js ATTACK_BLOWS`, game figures set against
weaponmath.js's arm model): wolf 50 J point, goblin 33 J point (HOSDB stab), scout
43 J point, spider 45 J point, warden 140 J cut, elf and wight 120 J cut, orc 160 J
cut, dwarf 250 J blunt, troll 600 J blunt, Stalker 300 J cut, Mi-Go 220 J cut,
Star-Spawn 800 J blunt, Shoggoth 1,500 J blunt; folk 30-100 J blunt.

### Shields, foci, cloaks, rings, charms

Round shield 4.5 kg (Viking-age reconstructions 3.5-5.5 kg; blocks 50 %), iron
buckler 1.2 kg (32 %), heater shield 3 kg (48 %, +15 J vs points). Cant foci: Bone
Tally (+4 % Cant power), Iron Tuning Bar (+8 %), Gloamstone Lodestar (+14 %, -8 %
Gloam drawn). Cloaks: Hide Cloak 2.5 kg (+0.8 clo, the existing one), Oiled Leather
Cape (+0.5 clo), Quilted Mantle (+0.7 clo). Rings 8-12 g, charms 20-30 g.

## Affixes

| Affix | Type | Stat | Goes on | Tiers (min item level: range, name) |
| --- | --- | --- | --- | --- |
| keen | prefix | melee_dmg_pct | melee | 1: 5..10 *Keen*; 10: 11..18 *Whetted*; 20: 19..28 *Ward-tempered*; 32: 29..40 *Founder-forged* |
| taut | prefix | ranged_dmg_pct | ranged | 1: 5..10 *Taut*; 10: 11..18 *True-strung*; 22: 19..30 *Far-singing* |
| kindled | prefix | fire_dmg_flat | melee | 6: 10..25 *Smouldering*; 16: 26..50 *Kindled*; 30: 51..90 *Forge-hearted* |
| quick | suffix | attack_speed_pct | weapon | 1: 3..6 *of the Quick Hand*; 12: 7..11 *of the Flicker*; 26: 12..16 *of Deep Lightning* |
| seam | suffix | crit_chance | weapon, jewel | 4: 2..4 *of the Seam*; 14: 5..8 *of the Found Gap*; 28: 9..12 *of the Eye's Blind Spot* |
| warding | suffix | horror_dmg_pct | weapon | 8: 10..20 *of Warding*; 20: 21..35 *of the Nail*; 34: 36..55 *of Ossuar's Grief* |
| thick | prefix | armour | armour, shield | 1: 8..20 *Thick*; 10: 21..45 *Riveted*; 22: 46..80 *Bulwark*; 36: 81..120 *Seal-bound* |
| wadded | prefix | armour_blunt | armour | 4: 10..25 *Wadded*; 16: 26..50 *Deep-wadded*; 30: 51..80 *Cushioned* |
| lined | prefix | cold_clo | armour, cloak | 1: 0.05..0.12 *Lined*; 10: 0.13..0.25 *Fur-lined*; 24: 0.26..0.4 *Hearth-woven* |
| strapped | prefix | carry_kg | body, cloak | 4: 2..4 *Strapped*; 18: 5..8 *Laden-wise* |
| hale | suffix | max_health | armour, jewel, cloak | 1: 3..6 *of Hale Blood*; 12: 7..12 *of the Long Watch*; 26: 13..20 *of Iron Bones* |
| mending | suffix | health_regen | armour, jewel | 6: 0.5..1.5 *of Mending*; 18: 1.6..3 *of the Warm Hearth*; 32: 3.1..5 *of Founder's Blood* |
| ease | suffix | fatigue_pct | armour, cloak, jewel | 4: -6..-3 *of Ease*; 16: -11..-7 *of the Road*; 30: -17..-12 *of the Untiring* |
| wayfarer | suffix | move_speed_pct | feet, legs | 8: 2..4 *of the Wayfarer*; 22: 5..7 *of the Pathfinder* |
| boss | suffix | block_pct | shield | 1: 3..6 *of the Boss*; 14: 7..12 *of the Iron Rim* |
| seal | suffix | horror_ward_pct | armour, shield, amulet | 14: 3..6 *of the Seal*; 30: 7..12 *of the Unbroken Ward* |
| hushed | prefix | audibility_pct | cloak, feet, amulet, focus | 6: -10..-5 *Hushed*; 18: -18..-11 *Muffled*; 32: -28..-19 *Unheard* |
| forgetting | suffix | heard_fade_pct | head, jewel, focus | 8: 10..20 *of Forgetting*; 24: 21..35 *of the Far Side* |
| voiced | prefix | cant_power_pct | focus, jewel, head | 1: 4..8 *Voiced*; 12: 9..15 *Resonant*; 28: 16..24 *Nail-tongued* |
| bell | suffix | cant_power_pct_SAAL | focus, jewel | 10: 8..15 *of the Drowned Bell*; 30: 16..25 *of the Bell Below* |
| mother | suffix | cant_power_pct_OUMBRA | focus, jewel | 10: 8..15 *of the Hollow Mother*; 30: 16..25 *of Oumbra's Storm* |
| eye | suffix | cant_power_pct_ITHRAX | focus, jewel | 10: 8..15 *of the Eye*; 30: 16..25 *of the Unblinking* |
| thrift | suffix | gloam_draw_pct | focus, jewel | 8: -10..-5 *of Thrift*; 24: -18..-11 *of the Thin Wind* |
| delver | prefix | dig_speed_pct | hands, ring | 1: 5..10 *Delver's*; 14: 11..18 *Deep-delver's* |
| woodwise | prefix | fell_speed_pct | hands, ring | 1: 5..10 *Woodwise*; 14: 11..18 *Forester's* |

## Founder relics

| Relic | Base | Mods | Lore |
| --- | --- | --- | --- |
| Last Seal of Hollowgate | Iron Seal-ring | heard_fade_pct +40, cant_power_pct +10 | Worn by the last keeper of a ward that failed. It still remembers how to close. |
| Ossuar's Splinter | Star-iron Sword | horror_dmg_pct +60, crit_chance +6 | Ringfall from the First Moon, beaten into an edge. It is cold, and it is angry. |
| The Drowned Clapper | Wooden Club | melee_dmg_pct +45, cant_power_pct_SAAL +20 | Hauled from a flooded chapel. When it strikes, something far below answers. |
| Torc of Founder-Blood | Blood-amber Nail Charm | max_health +20, health_regen +5 | Red-gold, warm against the throat, warmer when you bleed. |
| The Quiet Mantle | Quilted Mantle | audibility_pct -35, cold_clo +0.3 | Quilted by Scribes who learned that the Choir listens to footsteps too. |
| Eye-shut Visor | Steel Helm | heard_fade_pct +30, armour +40 | Its slit was cut to face away from the giant. It always does. |
| Boots of the Long Road | Leather Boots | move_speed_pct +8, fatigue_pct -15 | A Warden walked these from the Nail to the Far Side and back, twice. |
| Lodestar of the First Lamp | Gloamstone Lodestar | cant_power_pct +25, gloam_draw_pct -20 | The Founders lit their roads with these. Most went dark when they died. |
| The Nail-kept Shield | Heater Shield | block_pct +15, armour +60, horror_ward_pct +15 | Its boss is a shard of the Nail. It has turned worse things than blades. |
| Gambeson of the Seventh Watch | Linen Gambeson | armour +30, cold_clo +0.4, max_health +10 | Seven Wardens died in it. The eighth lived, and kept the stitching. |
| Ringfall Gauntlets | Star-iron Gauntlets | armour +40, melee_dmg_pct +12, dig_speed_pct +20 | Hammered from a single fallen stone, still pitted from the sky. |
| The Founders' Last Word | Drowned-silver Nail Charm | cant_power_pct +20, audibility_pct -15 | A Nail charm with one word cut into it. Nobody living can read it aloud. |
| Ring of the Hollow Daughter | Orichalcum Seal-ring | cant_power_pct_OUMBRA +30, fire_dmg_flat +30 | Taken from a woman who came down the aurora and did not say from where. |

## Loot

Most kills give materials (weaponmath.js `LOOT`, unchanged); a piece of gear is
an event, a relic rare (`lootmath.js LOOT_GAME`).

- **Item level** = the creature's (wolf 4, folk 3-8, scouts 10, Wardens 14, orcs 18,
  Heard Cantors 20, spiders 22, wights 24, trolls 32, horrors 36-50) + 1 per 2 km
  from the Warden waystation (up to +8) + up to +8 as the local Gloam goes from 0.4
  to 1.
- **Gear drop chance per kill**: wolf 2 % (something in its gut, on the ground),
  folk 4-8 %, scouts and elves 10 %, Wardens 12 %, dwarves 14 %, Heard Cantors 14 %,
  goblins 8 %, orcs 12 %, wights 15 %, trolls 25 %, horrors 20-40 % (they come apart:
  it lies on the ground in the reek). Deer, ravens and fish carry nothing.
- **Rarity** of a drop: plain 58, marked 28, storied 9, relic 1 (item level 18 and
  up), Choir-touched 4; horrors and Heard Cantors x5 Choir-touched.
- What a kind carries: Wardens, scouts, dwarves armour and weapons first; Scribes
  and Cantors foci and jewellery; horrors mostly jewellery.
- **The buried cache**: digging deeper than 3 m in Founder ground (local Gloam
  >= 0.6, or orichalcum coming up in the spoil) gives a 0.4 % chance per scoop
  (x3 with orichalcum), once per hole: one or two old storied or marked pieces, or
  a relic (20 %), at the level of a wight's loot, laid at your feet.

## Crafting

Recipes join crafting.js's (`ITEM_RECIPES`); the armoury (63 pieces) has its own
list in the Gear section, the rest stay in the workbench.

- **Tanning**: Ground bark (8 kg timber -> 1 kg of tanbark, stone knife, 30 min),
  Tan leather (1.4 kg hide + 1 kg bark, by a fire, 180 min -> 1 kg leather).
  Tanbark holds ~10-12 % tannin; tanners used about a hide's weight of bark; a
  wet hide loses ~30 % becoming leather; months in the pits, compressed here.
- **Armour**: hide and leather need a stone knife; gambesons linen (from salvaging
  padded gear: flax is not grown yet); mail 1.3 kg of iron per kg (ring wire
  waste), lamellar iron and a little leather, plate 1.4 kg of steel per kg (scale
  and trimming), all **at a forge**; the mythical tiers need their ores (so the pick
  tiers that mine them) and gloamstone needs Warded Gauntlets. Time ~20-40 min per
  kg (a hauberk 315 min).
- **Stations** make better pieces (`GAME.STATION`): by hand plain 85 / marked 15;
  fire pit 70 / 27 / 3 storied, quality 0-3 %; hearth 60 / 33 / 7, 2-6 %, +4 levels;
  forge or furnace 45 / 40 / 15, 5-10 %, +8 levels. `craft_ilvl`, `craft_quality`
  and `craft_rarity_pct` (part B: Smithing and feats) add levels, quality and
  better odds (itemcraft.js `craftShift`).
- **The forge**: forge work needs a placed prefab whose id matches
  `forge|furnace|smithy|anvil` within 6 m: the **Smithy Forge** (World Builder,
  B → Props; part B added it, see "Progression" below). In Survival it costs
  2.7 t stone, 580 kg mortar, 115 kg timber and 82 kg iron (the anvil).
- Crafted weapons roll too (weapons can be made again for a new roll). A new piece
  is worn at once if its slot is empty.

### Crafting currencies (pack items, kind `currency`)

| Currency | Made from | Does |
| --- | --- | --- |
| Mark of Binding | 30 g ward-ash, 20 g iron (stone knife, 10 min) | adds one affix (plain -> marked, a full marked -> storied) |
| Tempering Oil | 20 g ward-ash, 0.3 kg raw meat rendered (fire, 20 min) | rerolls the values of its affixes |
| Unmaking Salt | 60 g ward-ash, 0.2 kg rock salt (15 min) | rerolls all its affixes, keeping its rarity |
| Gall Seal | 20 g choir-gall, 50 g gloamstone (Warded Gauntlets, 30 min) | makes it Choir-touched; **+60 on the Heard meter** |
| Founder Dust x5 | 0.1 kg orichalcum ground (30 min); also from salvage | raises its quality by 1-4 % (to 20 %), on anything |
| Drowned Scour | 50 g drowned silver, 10 g ward-ash (fire, 15 min) | scours one affix away |

Relics and Choir-touched items take only Founder Dust. Use them from the item's ▸.

### Salvage

Part of the base's material (mail 60 % of its mass back as iron, plate 60 % as
steel, leather 50 %, weapons 30-60 % of their metal or wood), plus ward-ash
(10 g per affix, 15 g on storied items; 40 g from a relic), Founder Dust (30 g
from a relic, 5-20 g from the mythical metals) and choir-gall (20 g from a
Choir-touched item).

## Stats (stats.js)

Sources register with `stats.set(id, { key: value })`: items.js uses `'gear'`.
Part B: register `'attr'`, `'skills'`, `'feats'` the same way; `stats.get(key)`
is the sum; `stats.onChange(fn)`. '%' keys are percentage points on a multiplier
(never below x0.1).

| Key | Unit | Where it is applied |
| --- | --- | --- |
| melee_dmg_pct | % | weapons.js landBlow: blow energy (`blowMul`) |
| ranged_dmg_pct | % | weapons.js arrowsStep: arrow energy on impact |
| fire_dmg_flat | J | weapons.js landBlow: a second strike of flame (fire is a bane to horrors) |
| horror_dmg_pct | % | weapons.js landBlow: against horrors |
| attack_speed_pct | % | weapons.js pre(): wind-up, recovery, draw (x0.5..x2) |
| crit_chance | % | weapons.js landBlow: a clean blow lands fully at x1.5 |
| armour, armour_cut, armour_pierce, armour_blunt | J | weapons.js minds.onBite: `armourHp` with the attacker's `ATTACK_BLOWS` |
| horror_ward_pct | % | the same: a horror's blow loses this share first (at most 80 %) |
| shield_block, block_pct | % | weapons.js minds.onBite: `blockShare` (shield with one-handed weapons, plus points) |
| cold_clo | clo | items.js wraps body.state.step: added to the clothing |
| max_health | pts | items.js wraps body.hurt: hurts x 100 / (100 + it): a bigger pool on the same 0-100 bar |
| health_regen | pts per game hour | items.js wraps body.state.step (negative drains) |
| fatigue_pct | % | items.js wraps body.state.step: fatigue gained from effort (not yet a blow's own cost) |
| carry_kg | kg | body.state.step: load you do not feel walking; pack.js `carryComfortKg()` (drawer line) |
| move_speed_pct | % | main.js walking speed (one marked line) |
| dig_speed_pct, fell_speed_pct | % | digrates.js `addDigBuff('rpg-stats', ...)` (items.js, on every change) |
| cant_power_pct, cant_power_pct_ITHRAX / OUMBRA / SAAL / UNNAMED | % | cantfx.js castActive: `comp.powerMult` (by the Verse's primary voice) |
| gloam_draw_pct | % | cantfx.js castActive: the Gloam a Verse needs |
| audibility_pct | % | cantfx.js castActive: the Verse's audibility (the Heard meter, who hears) |
| heard_fade_pct | % | items.js wraps heard.js heardMeter.step: a shorter half-life |
| heard_per_hour | /h | the same: Heard added per real hour (the Choir's ear drawback) |
| craft_ilvl | levels | items.js: crafted items' level |

### Hooks outside the new files (all marked `RPG STATS hook` or `RPG ITEMS hook`)

- `main.js`: the import line (installItems, statMul), `installItems({...})` right after `installFactions(...)`, and `* statMul('move_speed_pct')` on the walking speed line.
- `weapons.js`: imports; landBlow (blowMul, fire); pre() (attack speed); arrowsStep (ranged); onBite (blockShare, armourHp); searching the dead (`W.takeItem` for gear).
- `cantfx.js`: import; audibility, Gloam drawn, power (three lines).
- `crafting.js`: import; `...ITEM_SOURCES`, `...ITEM_LABELS`, `...ITEM_RECIPES`.
- `pack.js`: import; `carryComfortKg()`; `gearKg` returns `this.itemsKg()` when items.js set it (every item's mass; tools still weigh nothing).
- `digging2.js`: the comfortable load uses `carryComfortKg()` (import and two lines).
- `survival.js`: import; the workbench skips armoury recipes (`r.group`) and lets items be made again.

## Saves

`planet-sim-items-<fp>-survival` and `...-creative` (version 1): carried items,
slots, items on the ground (30 at most), and whether the old pack was migrated.
Bad JSON, a newer version, unknown bases, relics or affixes, slots that do not fit:
dropped or loaded as empty, never thrown. Old packs keep working: their weapon ids
and Hide Cloak become plain items once (the cloak stays worn); pack.js's own save
is unchanged (it still lists the weapon ids you carry, so an older build reads it).

## Survival and Creative

- **Survival**: loot drops, crafting takes materials, time and stations,
  currencies are spent, a Gall Seal raises the Heard meter.
- **Creative**: its own gear (saved apart, so Survival is never polluted), crafting
  free and at once (as forge work), currencies free and unlimited, a Gall Seal
  costs no Heard, a Conjure row for each rarity; nothing drops (nothing attacks
  you there either). Stats apply in both modes.

## Costs (measured in node; no browser here)

- The item frame (markers for 30 items on the ground, the look test every call:
  worst case): **6.8 µs** (`tools/perf/smoke-items.mjs`, the real main.js loop in
  node). With the look test at 10 Hz as in play, less. Its share shows in the F3
  profiler under `body` (items.js runs inside body.update); `__items.perf()` reads
  its smoothed share in the browser.
- Stat reads in hot paths are a cached object read (`stats.get`); the hooks on blows,
  bites and casts run per event, not per frame. The drawer's Gear section is rebuilt
  only while the drawer is open.
- Smoke runs: `tools/perf/smoke-main.mjs` 0 errors; `tools/perf/smoke-items.mjs`
  0 errors, all checks ok.

## Not done / limits

- Not seen on screen: built and bundled, never run in a browser. The drawer's
  layout at 256 px, the tooltip's place (left of the drawer), the markers' size and
  the colours want a look.
- Linen only comes from salvage (no flax). Leather needs hide from butchering.
- fatigue_pct scales the body's effort, not yet the fatigue a single blow costs
  (weapons.js spendFatigue).
- Armour is averaged over the body (coverage x protection), not rolled per hit
  location; worn armour does not slow blows or swimming beyond its mass.
- Items on the ground are kept per mode, 30 at most; they do not fall or roll.
- The weapons drawer list (weapons.js) still shows one button per weapon kind; the
  Gear section is where instances are chosen.
- Rings and charms have no look on the body; armour has no look on the view model.


# RPG layer, part B: character progression, skills and feats

A level, four attributes, eleven skills that grow by use, and 36 feats, fed by
what you do on Talveno. Names, feats and flavour are ours. Everything that is a
game number (not a measurement) is in `progmath.js`: the `PROG` table and the
`XP`, `ATTRS`, `SKILLS` and `FEATS` tables under it.

## Files

| File | What it is |
| --- | --- |
| `src/engine/progmath.js` | Pure. The level curve, the experience table and diminishing returns, attributes, skills, feats, the character sheet (`Sheet`), saves. |
| `src/engine/progression.js` | Browser. `installProgression(...)`: the hooks that feed the sheet, the Character section of the pack drawer, the HUD line, unlearning with a Scribe, the stats sources. |
| `src/engine/worldobjects.js` | The **Smithy Forge** prefab (`smithy_forge`, one marked block): the forge station. |
| `tests/progression.test.mjs` | 10 node tests. |
| `tools/perf/smoke-progression.mjs` | Runs main.js's frame loop in node and plays it through (a kill, a craft, a scoop, a level, attributes, a feat, Creative's own sheet) and times the frame. |

## Controls (no new key)

- **I**, the pack drawer: a **Character** section at the top (fold it with ▾):
  level, experience to the next level and its bar; the four attributes with **+**
  when points are free (hover: what a point gives); the skills with their ranks
  (hover: what the rank gives; a weapon skill counts only while that kind of
  weapon is in hand, the others are dimmed); the feats you hold (hover: the line
  and what it gives; **✕** asks to unlearn it); the **feat picker** when a feat is
  due (six branch buttons, each feat with what it gives and what it still needs).
  A red line names heavy gear you lack Sinew for.
- A short line over the HUD tells of experience ("+140 xp · heard cantor"), rank-ups
  ("Mining 23"), feats and level-ups (with a toast saying what is free to spend).
  Hidden with the HUD (H).
- **E** on a Scribe who trusts you (standing trusted or sworn), after pressing ✕ on
  a feat: you pay and forget it (below). Comes before every other E use; the prompt
  says so.
- Creative: a **grant** row (+1 level, +10 to every skill, reset the sheet).

## Experience (`XP`)

| Act | XP |
| --- | --- |
| Slaying | raven, trout 2 · stag 8 · wolf 25 · goblin 30 · pilgrim, villager 12 · traveller 15 · scribe 35 · scout 45 · warden, elf 70 · dwarf 90 · orc 110 · Heard Cantor 140 · giant spider 160 · wight 200 · troll 450 · Choir stalker 600 · Mi-Go 700 · Star-Spawn 1,400 · Shoggoth 2,800 |
| The first Heard Cantor you bring down | +200 (once) |
| Turning a Cantor's offer away (walking off) | 250, each Cantor once |
| A Cant word, first time | 120 (a forbidden word 60) |
| A recipe, first craft | 15 + 1.2 per minute it takes (at most 300): a Stone Knife ~25, a mail hauberk 300 |
| An ore, the first of its kind | common (iron, copper, sulfides, salt, coal, sulphur) 60 · precious (tidal crystal, gold, placer gold, silver, jet, cinnabar) 140 · mythical (orichalcum, star-iron, gloamstone, blood amber, drowned silver) 350 |
| A whole night on the Watched side, alive | 300 + 40 × level (at least one game hour of night, 60 % of it on the Watched side, no collapse; counted at dawn, in game time) |
| A modular piece placed (Survival) | 3 × tier weight (wattle 1, timber 1.5, iron-bound 2, stone 3, Founder 4), diminishing per piece kind |
| A new closed modular room under a roof (you stand in it: shelter ≥ 0.95 with cover) | 150 × tier weight, once per 6 m spot |
| A Founder relic | first of each 500, again 80 |
| A tree felled | 6, diminishing |

Folk and Wardens give experience too; the factions remember (factions.js is unchanged).

**Diminishing returns.** Every repeated act has a key (`slay:wolf`, `fell`,
`buildxp:wall`, ...). Its recent count fades with a half-life of 2 h of play; the
n-th recent repeat pays 1 / (1 + n / 3) (the 12th wolf in a row ~25 %). And a foe
more than 5 levels below you (its loot level: wolf 4, troll 32, horrors 36-50)
pays 12 % less per level beyond, down to 5 %: at level 25 a wolf is worth 1-2 xp.
Firsts (words, recipes, ores, relics, rooms, nights, offers) are never diminished.

## The level curve

From level L to L + 1: 40 × L^1.8 xp. Level 2 at 40 xp, level 10 at 7,789, 20 at
58,444, 30 at 186,332, the cap **40 at 421,997**. At a mid-game ~2,500 xp an
hour that is a long play (well over a hundred hours). The fixed firsts (all 40
words, all 107 recipes, every ore and relic) give ~25k; nights, rooms and refused
offers add more, slaying the rest.

- **Attribute points**: one a level and one more every 5th level (47 by level 40), at most 30 in one attribute.
- **Feats**: one at levels 3, 6, ... 39 (13 of the 36).

## Attributes (source `'attr'`)

| Attribute | Per point |
| --- | --- |
| **Sinew** (arm and back) | +1.5 % melee blow, +0.5 kg carried unfelt |
| **Poise** (balance, eye, steady hand) | +0.6 % attack speed, +1.5 % ranged, +0.3 % clean blow |
| **Grit** (cold, dark, going on) | +1.5 Health, +0.01 clo, −0.6 % fatigue |
| **Voice** (the Cant) | +1.2 % Cant power, −0.6 % Gloam drawn |

**Heavy gear asks for Sinew** (a soft requirement: the item model has no
requirement field and refusing to let someone put on a hauberk is not how bodies
work). Mail, scale and plate ask Sinew by their mass (0.9 / 1.0 / 1.2 per kg: a
mail hauberk 9, a breastplate 9), weapons of 1.9 kg and up (kg − 1) × 5 (the
Woodcutter Axe 7). Each point you lack over all worn pieces (at most 20) costs
−1.5 % attack speed and +2 % fatigue (stats, source 'attr'); the drawer says which
pieces.

## Skills (source `'skills'`, whole ranks)

Each grows 0-100 with use: a unit of use at rank r gives 1 / (1 + r / 25)² points
(0 → 50 in ~220 fair units, 0 → 100 in ~1,030), times the challenge.

| Skill | Grows by | At rank 100 (linear in rank) |
| --- | --- | --- |
| Blades (knife, seax, sword) | hitting (1 unit) and killing (+3) with one | +20 % melee, +8 % attack speed, +5 % clean blow, while held |
| Hafts and spears (axe, spear, club, pick, shovel) | the same, braced spears too | +20 % melee, +8 % block, +4 % attack speed, while held |
| Bows and slings | arrows, sling stones and thrown stones that hit | +25 % ranged, +10 % draw and attack speed, while held |
| Fists | bare hands | +40 % melee, +10 % attack speed, while bare-handed |
| The Cant (one skill, not one per Voice: the Cant is one tongue whatever Voice a Verse is spoken in, and gear already favours single Voices) | each Verse cast (1 + 0.5 per extra clause; the same Verse over and over diminishes) and Verses that strike | +15 % Cant power, −10 % Gloam drawn |
| Warding (Founder Seals) | Verses with SOFT, the Founder Seal mark (1.5); striking horrors | +12 % ward against horrors, +20 % forgetting, −10 % audibility |
| Smithing and crafting | every finished craft (0.5 + 0.08 per minute of work) | +6 craft levels, +5 % quality, +30 % craft luck |
| Mining | every scoop or chip (0.3 + 1.2 × the rock's hardness) | +25 % digging |
| Woodcraft | felling a tree (3) | +25 % felling |
| Foraging and hunting | each foraged find (1), each kg butchered (0.4) | +30 % foraged and butchered yield |
| Building | each piece placed in Survival (1, diminishing per prefab) | +15 % of a piece's materials saved |

**Challenge** in combat: a foe of loot level d tests a weapon skill up to 2.5 d:
challenge = 0.25 + (2.5 d − rank) / 40, between 0.05 and 1.5 (a wolf teaches
a master of Blades next to nothing; a troll still teaches at 80).

**Crafting skill and crafted items**: `craft_quality` adds to the station's quality
roll (at most 20 %); `craft_rarity_pct` p shifts the station's rarity weights:
plain × (1 − p/200), marked × (1 + p/100), storied × (1 + p/50) (at p = 30, a
forge's 45 / 40 / 15 becomes ~38 / 52 / 24). `craft_ilvl` adds levels (items.js already
used it).

New stat keys (stats.js): `craft_quality`, `craft_rarity_pct` (itemcraft.js
craftedItem), `forage_pct` (progression.js: foraged finds and butchered meat and
hide), `build_save_pct` (progression.js: after a piece is paid in Survival, that share of its
receipt comes back and the receipt shrinks, so taking it down later refunds what was really used).

## Feats (source `'feats'`)

Every feat has a cost beside its gain. Gated by level, attributes, skills and
feats already taken in the branch; some exclude each other.

| Branch | Feat | Needs | Gives / costs |
| --- | --- | --- | --- |
| Warden discipline | Low Voice | Voice 3 | −15 % audibility, −5 % Cant power |
| | Seal-hand | Warding 15 | +10 % ward, +20 J armour, −3 % attack speed |
| | Unbound Tongue | Voice 6, Warding 20 | a 35 % chance a Warden's binding of your voice breaks at once; −10 % forgetting |
| | Shield-wall | Sinew 5, Hafts 15 | +10 % block, −4 % attack speed |
| | Ash and Iron | level 15, Warding 30 | +20 % against horrors, +15 J fire, −8 % Cant power |
| | The Long Forgetting | Warding 40, 2 Warden feats; not with Answered | +35 % forgetting, −10 % Cant power |
| Scribe learning | Marginalia | Voice 2, Cant 10 | learn a Cant word now; +3 % audibility |
| | Thrifty Breath | Voice 4 | −15 % Gloam drawn, −5 % Cant power |
| | Cold Ink | Voice 6, Cant 25 | +12 % Cant power, +10 % audibility |
| | Second Reading | Voice 8, Cant 35, 1 Scribe feat | another word; +4 % Cant power, −5 % melee |
| | Scribe's Patience | Smithing 20 | +3 % craft quality, +15 % craft luck, −4 % attack speed |
| | The Index of Voices | Voice 12, Cant 50 | +8 % each of the Eye, the Hollow Mother, the Drowned Bell; +5 % Gloam drawn |
| The hunter | Wind-Reader | Foraging 10 | +15 % yield, +5 % ranged, −4 % melee |
| | Steady Draw | Poise 5, Bows 20; not with Quick Loose | +15 % ranged, −5 % attack speed |
| | Quick Loose | Poise 8, Bows 25; not with Steady Draw | +10 % attack speed, −5 % ranged |
| | Butcher's Eye | Foraging 25 | +25 % yield, +3 % clean blow, +3 % fatigue |
| | Light Foot | Poise 6 | +6 % pace, −4 kg carry |
| | Knife-work | Poise 4, Blades 20 | +5 % clean blow, +6 % melee, −10 J armour |
| The smith | Hammer-wise | Smithing 15 | +3 craft levels, +2 % quality, −3 % attack speed |
| | Bellows-lung | Grit 5, Smithing 20 | −6 % fatigue, +2 % quality, −0.05 clo |
| | Thrifty Hand | Smithing 25 | currency recipes give half again; −1 craft level |
| | Temper-reader | Smithing 40, 1 smith feat | +40 % craft luck, −2 % quality |
| | Delver's Back | Sinew 5, Mining 20 | +15 % digging, +5 kg carry, −2 % pace |
| | Forester's Swing | Sinew 4, Woodcraft 20 | +20 % felling, +4 % melee, −3 % attack speed |
| Hearth and road | Plumb and Line | Building 15 | +12 % building thrift, −2 % attack speed |
| | Strong Back | Sinew 6 | +8 kg carry, −2 % pace |
| | Hearth-keeper | Grit 4, Building 25 | +0.2 clo, +1.5 Health an hour, −2 % pace |
| | Mason's Hands | Building 35, Mining 15 | +8 % thrift, +8 % digging, −3 % attack speed |
| | Night Watch | Grit 6 | +0.15 clo, −6 % fatigue, −3 % attack speed |
| | Iron Constitution | level 12, Grit 10 | +12 Health, −2 % pace |
| Choir-touched (the Heard notice: factions event `stage_hum` or `stage_heard` when taken) | A Voice Below Yours | Voice 5 | +20 % Cant power; +4 Heard an hour |
| | Bruised Hearing | level 6 | +8 % clean blow, +10 % melee; +3 Heard an hour, −15 % forgetting |
| | The Hum in the Bone | Grit 4 | +15 Health, +2 an hour; +5 Heard an hour, −0.1 clo |
| | Tide-dark Tongue | Cant 30, 1 Choir feat | learn a forbidden word, +30 % the forbidden voice; +20 % audibility |
| | Gloam-drinker | Voice 10 | −25 % Gloam drawn; +6 Heard an hour |
| | Answered | level 24, 2 Choir feats; not with The Long Forgetting | +35 % Cant power, +25 % against horrors; +10 Heard an hour, +15 % audibility |

Special hooks (all existing): words through `cant.discoverWord` (Scribe-taught
words from the lexicon, never forbidden ones; the forbidden one from
factionmath.js `FORBIDDEN`); the binding is factions.js `FX.bound` (set to 0 on a
lucky break); the Heard's notice is `FX.apply(event)`; the Heard meter's cost is
the existing `heard_per_hour` stat (items.js applies it). Words learned stay
when a feat is unlearned.

**Unlearning.** Press ✕ on a feat, then E on a Scribe whose faction trusts you
(within 3.5 m; at once if one already stands by you). The price: 1 kg of ore or
worked metal, else 1.5 kg of food; once a game day (60.35 h); a feat another one
rests on (the branch counts) cannot go first. The pick comes back. Creative: ✕
sets a feat aside at once, free.

## The Smithy Forge (B → Props)

A blacksmith's side-blast hearth (1.3 × 1.0 m of rubble masonry at 0.75 m working
height with a dressed rim, a back wall and short stack, a firepot of glowing coals
fed by an iron tuyere), double-chambered bellows on a timber frame with a lever,
and an anvil of ~70 kg on a hardwood block (working anvils weigh 50-150 kg). Built
from the World Builder's own looks, so `tools/measure-prefabs.mjs` measures it and
`buildcost.js` prices it: **2.7 t stone, 580 kg mortar, 115 kg timber, 82 kg iron**
(the coals are fuel: `ADJUST.smithy_forge` leaves them out; the bellows' leather
is drawn and priced as timber). Its id matches itemcraft.js `FORGE_PREFAB` (forge
work, station tier 3, within 6 m) and crafting.js `HEAT_PREFAB` (it is a fire: heat
for crafting, warmth, rest). Its glow is one PointLight, taken into the fixed light
pool like every other fire.

## Survival and Creative

- **Survival**: everything above is gained by doing. Its sheet is its own.
- **Creative**: its own sheet (saved apart, so Survival is never polluted);
  nothing is gained; the grant row; feats set aside freely. The sheet's stats apply
  in both modes, as gear's do.

## Saves

`planet-sim-prog-v1-<fp>-survival` and `...-creative` (version 1): xp, attributes,
skills, feats, the firsts (words, recipes, ores, relics, rooms; 300 keys at most,
200 rooms), recent repeats, play time, the day of the last unlearning, nights.
Loaded defensively: bad JSON, a newer version, wrong types, unknown skills or
feats, more attribute points or feats than the level gives, a feat whose needs
are not met: dropped or reset, never thrown. Saved every 5 s when changed and on
a planet or mode switch.

## Hooks outside the new files (marked `RPG PROGRESSION hook`)

- `main.js`: the import line and `installProgression({...})` right after `installModular(...)`.
- `stats.js`: four new keys (`craft_quality`, `craft_rarity_pct`, `forage_pct`, `build_save_pct`).
- `itemcraft.js`: imports `statGet`; `craftedItem` takes a fifth argument `craft` (read from the stats by default) and `craftShift`.
- `worldobjects.js`: `buildSmithyForge` and the `smithy_forge` prefab (marked blocks); `buildcost.js`: `ADJUST.smithy_forge`; `buildcost.table.js` regenerated (only the new piece added).
- Everything else wraps methods on the instances (progression.js header lists them).

## Costs (measured in node; no browser here)

- The progression frame: **0.8 µs** a frame on average (its 4 Hz work: held
  weapon, gear, the night, rooms, the Heard's offers), **1.5 µs** when every call
  does the 4 Hz work (`tools/perf/smoke-progression.mjs`, the real main.js loop in
  node). It runs inside body.update, so its share shows in the F3 profiler under
  `body`; `__progression.perf()` reads it in the browser.
- Hooks on kills, hurts, casts, crafts, scoops, fells and placing run per event.
  Stats are rebuilt only on a whole-rank change, a point, a feat, a gear change
  that changes the Sinew shortfall, or a change of weapon kind in hand.
- Smoke runs: `tools/perf/smoke-main.mjs` 0 errors; `tools/perf/smoke-progression.mjs` 0 errors, all checks ok.

## Not done / limits

- Not seen on screen: built and bundled, never run in a browser. The Character
  section's layout at the drawer's width, the feat picker's length and the HUD
  line's place want a look; so does the Smithy Forge (proportions, the glow).
- Gear has no hard attribute requirement (soft: Sinew shortfall costs), see above.
- Rooms are counted where you stand in one (shelter ≥ 0.95 with a roof), not
  when the last piece closes it; old non-modular rooms do not count (a modular piece must be within 10 m).
- Hurts and kills are credited to you (every `strike` in weapons.js is the player's).
- The Warden discipline's binding chance and the feat words are applied in the
  browser glue (not in node tests); the rest is tested in `tests/progression.test.mjs`.
- No respec beyond unlearning feats: attribute points stay where you put them.

# Callings (a starting weapon for every calling)

The owner, after playing: "Can all the classes start with a kind of weapon at
least?" There are no classes; the nearest thing is the six feat branches. A
calling is what you were before you came down the river: chosen once when a
Survival run starts, one per branch, each starting with one early weapon (and
its ammunition) so nobody starts unarmed. Everything else is still earned.

## Files

- `src/engine/callings.js` (pure, tested in `tests/callings.test.mjs`): the
  table, the kit, the grant, the saves, `CALLING_GAME` (the game numbers).
- `src/engine/callingsui.js`: the picker, the grant into the main hand, the line
  in the Character section. `tools/perf/smoke-callings.mjs` plays it in node.

## The callings

| Branch | Calling | Starts with | Skill |
| --- | --- | --- | --- |
| Warden discipline | Seal-sworn | Fire-hardened Spear | +5 Hafts and spears |
| Scribe learning | Margin-reader | Stone Knife | +5 Blades |
| The hunter | Fell-tracker | Self Bow, 12 flint arrows (0.36 kg) | +5 Bows and slings |
| The smith | Ash-hand | Wooden Club | +5 Hafts and spears |
| Hearth and road | Roadwright | Sling, 8 sling stones (~2 kg) | +5 Bows and slings |
| Choir-touched | Wink-born | Stone Knife | +5 Blades |

- The weapon is a plain item of its base's own item level (1-4: stone and wood,
  no forge), worn in the main hand: key 1 takes it up. No other bonus: no
  affix, attribute, feat or stat beyond the weapon's own and the five skill
  ranks (`CALLING_GAME.SKILL_RANKS`).
- The Stone Axe is not offered: it is also the felling tool the first hour asks
  you to make, and owning one would tick that step.
- Ammunition (measurements, `weaponmath.js`): an arrow ~30 g (`ARROW_KG`);
  a sling stone of 2.8 cm radius in granite, ~0.25 kg (`SLING`). Twelve arrows
  is half a sheaf of 24; eight stones a pouch (game numbers). Arrows go to the
  pack item `arrows`; sling stones to `sling stones` (kind `rubble`, which the
  sling takes stones from, as T does).

## Choosing (no new key)

When a Survival run has started on a planet and no calling is saved for it
(saves from before callings included), a panel shows over the game 1.5 s
later: six buttons (name, weapon, one line; the hover adds the skill). It frees
the cursor once; the first hour goes on behind it. ✕ closes it and keeps the
Warden's oath (Seal-sworn), so the player still has a weapon. With a full gear
store (60 items) the weapon is dropped at your feet instead (E takes it).
The Character section of the pack drawer (I) shows "Calling: …".

## Falls, new runs, Creative, saves

- Falls drop half the pack's materials, never gear: the weapon stays and is not
  granted again. A weapon you lose, drop or salvage is not regranted.
- A new Survival run (the body's run starting afresh, the trail rations given:
  `body.run.applyKit` returns `gaveFood`) forgets the calling: the picker shows again.
- Creative: no picker and no calling (it already has everything).
- Saved per planet and mode: `planet-sim-calling-v1-<fp>-survival` →
  `{ v, id, granted, t }`. A missing, broken, unknown or newer save loads as
  "not chosen" and never throws.

## Hooks outside the new files (marked `CALLINGS hook`)

- `main.js`: one import and one install line after `installProgression`.
- `progression.js` `render()`: one line asks `window.__callings.line()`.
- Wrapped on the instances: `body.update` (a 4 Hz check), `body.run.applyKit`.

## Costs and limits

- Measured in node (`tools/perf/smoke-callings.mjs`): 0.18 µs a frame on
  average, 0.31 µs on a 4 Hz check; nothing per frame otherwise.
- Not seen on screen: the panel's size and place over the game want a look.
