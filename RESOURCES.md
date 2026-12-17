# RESOURCES.md: what can be dug, where it lies, and why

Code: `src/engine/minerals.js` (`MineralId`, `MINERALS`, `mineralAt`, `DUG_LOOK`),
`src/engine/planet.js` (placer gold on river bars), `src/engine/pack.js` (what each becomes in
the pack), `src/engine/digrates.js` (how fast it comes out). Tests: `tests/dig.test.mjs`. ORES (the
mythical ores, outcrops and mining equipment below): `src/engine/outcrops.js`,
`src/engine/rockplace.js` (outcrop placement), `src/engine/rocks.js` (drawing),
`src/engine/digging2.js` (chipping), `src/engine/gloamlens.js`; tests `tests/ores.test.mjs`.

`MineralId` is append-only: ids 0–21 are the ground and rocks from landforms; the resources
below are 22–28, and the mythical ores 29–33. Never renumber or reorder them (saved digs and
packs store the ids).

`mineralAt` runs for every voxel the workers measure and every dug-face vertex, so each rule is
a cheap test (a bed index hash, the vein noise already computed, one or two extra noise calls
only where the rule can apply). Measured on 40,000 samples (Talveno, 128-node map, node 22):
about 4.1 µs per call before the resources, 4.2–4.3 µs after (+3–4 %). With the mythical ores
(ORES, 4-core machine shared with other builds, so noisy): 4.3–4.6 µs before, 4.7–5.0 µs after
(about +8 %): one hash for star-iron in the top 7 m, a few multiplications for Gloam, and one
extra noise only where orichalcum or gloamstone can occur.

## The resources

| Id | Name | Hardness | Density kg/m³ | Where | Why there |
|---|---|---|---|---|---|
| 22 | coal | 0.3 | 1,350 | Seams 0.5–2.5 m thick in about one soft (shale) bed in five, in layered country, in basins a few hundred km across; the seams pinch and swell | Coal measures: cycles of sandstone, shale and coal laid down in old swamp forests. Worked seams are typically 0.6–3 m thick |
| 23 | gold-bearing quartz | 0.85 | 2,700 | Thin quartz reefs through granite, slate and schist, only in some districts (about 0.2 % of hard-rock samples) | Orogenic gold: hot fluids from deep in mountain belts deposit quartz and gold in cracks |
| 24 | placer gold gravel | 0.14 | 2,000 | The lower half of the gravel in river beds and on river bars, in rivers in or below mountain belts, in patches tens of metres long (~0.5 % of river-bed gravel) | Gold is about 19 times as dense as water, so rivers drop it at the bottom of their gravel, near bedrock ("pay streaks"), downstream of the reefs it weathers out of. Panned automatically as it is dug: gravel plus gold dust at 8 g/m³ (a rich pay streak; ordinary workable gravels run 0.2–1 g/m³) |
| 25 | silver-lead ore | 0.55 | 5,000 | Pods on the cooler fringe of the copper and sulfide veins round volcanic roots and hot tidal vents | Silver comes mostly with lead as argentiferous galena, which forms further from the heat source than copper |
| 26 | sulphur | 0.2 | 2,070 | The top 12 m round volcanic summits (inner 30 % of a volcano's radius), commoner nearer the crater | Native sulphur crystallises where volcanic gas (H₂S, SO₂) vents and cools at fumaroles |
| 27 | jet | 0.25 | 1,300 | Small lenses inside the coal seams | Jet is fossilised driftwood, a hard black lignite; it polishes to a glossy black (mourning jewellery) |
| 28 | cinnabar | 0.4 | 3,500 | Rare pods along the volcanic veins, only in the top 90 m | Mercury ore forms where hot springs cool near the surface (epithermal deposits) |

## Mythical ores (ORES)

Five ores from the moon's lore (`LORE.md` sections 4–6), placed by the same rules as the real
ones: each sits where a real ore of its kind would, and its rarity is measured (shares of
underground samples at 3–90 m on the 128-node test map, `tests/ores.test.mjs`).

| Id | Name | Hardness | Density kg/m³ | Where | Why there (lore and the real geology it borrows) |
|---|---|---|---|---|---|
| 29 | orichalcum | 0.7 | 6,000 | The thinnest, deepest veins: only below 30 m and only where the tidal heat is over 2.2 × the moon's mean (~8 % of the surface), richer with depth to 160 m and hotter ground, in pods along the vein. About 1 in 1,000 samples of the hot deep ground; never crops out | The Founders' blood, red-gold and warm, "found only deep along the tidal corridors where the heart is under the most strain". Real deep, hot ("hypothermal") veins form nearest the heat source, deepest in an ore field |
| 30 | star-iron | 0.9 | 7,000 | Nodules in the loose cover and the top of the rock in and round small ringfall craters (2–7 m across, at most 7 m deep, thinning out through the ejecta to 1.6 crater radii), on dry land. Craters lie on their own 420 m lattice (one possible crater a cell, where its point falls within 25 m of the surface): 12 % of those cells hold one on the Far Side, rising to 62 % under the giant, so the Watched Hemisphere has about 5 × as many | Ringfall: nickel-iron from Ossuar's bones. Real iron meteorites are 7,800–7,900 kg/m³ (kamacite and taenite); the Sikhote-Alin fall (1947) left over 100 craters up to 26 m across, with iron fragments in and round them. Counted as meteoric iron in the pack. Iron meteorites are notoriously tough to cut |
| 31 | gloamstone | 0.65 | 2,900 | Crystal clusters (geode pockets) wherever Gloam pools: round volcanic vents, at the high latitudes (from ~57°, full by ~66°, where the auroral ovals meet the ground, as Earth's ovals do at ~65–70° magnetic), in the hottest tidal corridors, much more on the Watched Hemisphere. About 0.3 % of samples overall (iron ore is ~0.55 %) | Crystallised Gloam, violet shading to sickly green, glowing faintly (seen at night and in caves). The habit is quartz's (six-sided prisms in vugs); the density between quartz 2,650 and fluorite 3,180 |
| 32 | blood amber | 0.15 | 1,080 | Small nodules in the shallower coal seams (above 120 m), apart from the jet lenses | Fossil resin of the old swamp forests; real amber (1,050–1,100 kg/m³, Mohs 2–2.5) comes with young coals and lignite |
| 33 | drowned silver | 0.35 | 4,200 | The richest cinnabar pods in the top 50 m | Native quicksilver (mercury, 13,534 kg/m³) pooled in beads in cinnabar's cavities, as at Almadén and New Almaden; the ore is cinnabar with mercury in it |

Dug, they show on the face (`DUG_LOOK`): orichalcum red-gold with a metal sheen, star-iron dark
metal with rust, blood amber dark red-orange, drowned silver bright silver on red, and
gloamstone violet-green and glassy, glowing faintly. Gloamstone's colour travels to `ground.js`
as a fourth tint, a negative red in the vertex colour (the ore tints are `1 + weight`, so the
two never mix up).

## Outcrops (ORES)

Where ore reaches the surface it shows (`outcrops.js`, placed by `rockplace.js` in the workers):
a banded iron outcrop, a malachite-green copper stain, a rusty gossan over sulfides, a quartz
reef with gold in it, a galena vein, a cinnabar pod, a slab of coal or a piece of jet fallen
from a seam, a sulphur crust, a tidal crystal cluster, a gloamstone cluster glowing faintly, a
blood amber nodule, a drowned silver pod, and the rusty star-iron lumps lying in the floors of
the ringfall craters (3–7 a crater, with a ring of 5–10 ejecta blocks of the broken rock round
the rim). Orichalcum lies too deep to crop out.

- **Where:** one possible outcrop every 11 m (their own lattice), on dry ground that is not a
  sheer face, where `mineralAt` finds an outcrop ore 0.9, 2.5, 6 or 14 m under the ground (the
  weathered top of an ore body), and at the foot of a cliff or in a river cut 1.2–30 m under
  (blocks come down from the beds higher up). About 0.9 outcrops a 32 m chunk on land on
  average, clustered where the ore is. Only on the finest chunks (0.5–2 m voxels, the nearest
  ~150 m): they are boulders a metre across. Deterministic per chunk (tested).
- **Seams on cliffs:** on the finest chunks a natural cliff or river cut shows the ore behind it
  (coal bands black in the shale, ore stains), the same tints as a dug face.
- **Looks** (`rocks.js`): veined boulders are grey host rock crossed by bands of the ore's
  colour with a weathering stain round them; solid lumps are the ore itself (star-iron with a
  rust rind); crystal clusters are a new shape, six-sided prisms with pointed tips, glowing
  (gloamstone violet at the foot to green at the tips, slowly pulsing; tidal crystal teal and
  dimmer). Metal and glass ores glint.
- **Mining:** in dig mode (V), aim at an outcrop with a pick (3) or the Earth Rite and hold the
  left mouse (or F). An outcrop has free faces on every side, so it breaks up about 3 × faster
  than the same rock dug in place (hand-cobbing, breaking ore with hammer and pick to sort it,
  ran about 1–2 t per worker a shift). Each chip is 4 % of the outcrop (at least a litre); its
  ore share goes in the pack (gold reefs 60 %, coal 90 %, star-iron all of it; the waste rock is
  knocked off and left) and the outcrop shrinks; worked out, it is gone. How much is left of
  each worked outcrop is saved per planet in `localStorage` (`planet-sim-outcrops-<fingerprint>`),
  like felled trees.

## Mining equipment (ORES)

Picks have tiers (`digrates.js` `PICKS`, `MIN_TIER`):

| Tier | Pick | × on rock | Breaks |
|---|---|---|---|
| 0 | bare hands | – | loose ground only |
| 1 | Stone Pickaxe | 1 | ordinary rock and ores |
| 2 | Iron Pickaxe | 1.25 | also tidal crystal and gloamstone |
| 3 | Steel Pick | 1.5 | also star-iron |
| 4 | Star-iron Pick | 1.75 | also orichalcum |
| 5 | Orichalcum-edged Pick | 2.2 | everything |

The rate on rock stays `0.2 × (1 − hardness)` m³/h for the Stone Pickaxe; a better pick cuts a
little faster (our own estimate, not a measured figure: a harder edge keeps its point and loses
less time to blunting and re-dressing). So star-iron (0.9) comes out at 0.03 m³/h with a steel
pick (0.5 L/min), orichalcum (0.7) at 0.105 m³/h with a star-iron pick. Too weak a pick and the
HUD says what is needed ("Needs a star-iron pick or better to break orichalcum"). The Earth Rite
breaks any tier.

- **Warded Gauntlets:** raw gloamstone cannot be handled without them. Dug or chipped without
  them it crumbles away (a warning, no yield).
- **Gloam Lens:** a diviner's glass (`gloamlens.js`). On, it shows points of light for the ore
  under the ground within ~16 m (a grid of samples at 1.5, 4 and 8 m deep, seen through the
  ground, coloured by ore) and the outcrops within ~45 m. It works outside dig mode too. Cost:
  ~0.1 ms a frame (30 `mineralAt` samples a frame while a sweep runs; a new sweep after 3 m or
  2 s; one draw call).
- **The lantern** is the existing L.
- **Owning equipment:** the pack keeps the equipment owned (saved per planet). The starter set
  is bare hands, the iron shovel, the stone and iron pickaxes, the axe and the Earth Rite.
  Crafting is not built yet; to try the rest, open the page with `#kit=all` (or
  `#kit=steel_pick,gauntlets`), or call `__moon.dig.grant('stariron_pick')` (`'all'` for
  everything). Keys 1–5 are unchanged: key 3 takes the pick chosen in the pack drawer (I),
  which lists the picks (unowned ones dimmed) and the special kit.

## What they look like when dug

`DUG_LOOK` in `minerals.js` gives every MineralId a dug-face look, read by `chunkgen.js`:
coal and jet are black (like basalt), gold quartz pale with a yellow tint, placer gravel gravel
with a yellow glint, galena lead grey, sulphur yellow, cinnabar vermilion. The tints travel to
`ground.js` in the vertex colour as `1 + weight` (plain ground stays below 1, so nothing else
changes).

## What they become in the pack (`pack.js`)

By mass, volume × density: loose ground as earth (soil, sand, gravel, clay, peat, volcanic ash,
ice), bedrock as rubble ("granite rubble"), ore as ore (coal, iron ore, gold-bearing quartz…),
placer gravel as gravel plus gold dust, felled trees as logs (stem volume = 0.45 × basal area ×
height, air-dry wood 450–700 kg/m³). A person carries about 25–40 kg comfortably; the pack
says when it holds more than 35 kg (leaving piles on the ground is not modelled yet).

## How fast they come out (`digrates.js`)

Rock needs the Stone Pickaxe: `0.2 × (1 − hardness)` m³/h. So coal and jet about 0.14–0.15 m³/h
(a 19th-century hewer cut roughly 1–2 t of coal a shift), sulphur 0.16, cinnabar 0.12,
silver-lead ore 0.09, gold quartz 0.03 (the hardest). Placer gravel digs like gravel (shovel
0.35 m³/h). The Earth Rite (tool 5) is ×40.
