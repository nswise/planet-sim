# RESOURCES.md: what can be dug, where it lies, and why

Code: `src/engine/minerals.js` (`MineralId`, `MINERALS`, `mineralAt`, `DUG_LOOK`),
`src/engine/planet.js` (placer gold on river bars), `src/engine/pack.js` (what each becomes in
the pack), `src/engine/digrates.js` (how fast it comes out). Tests: `tests/dig.test.mjs`.

`MineralId` is append-only: ids 0–21 are the ground and rocks from landforms; the resources
below are 22–28. Never renumber or reorder them (saved digs and packs store the ids).

`mineralAt` runs for every voxel the workers measure and every dug-face vertex, so each rule is
a cheap test (a bed index hash, the vein noise already computed, one or two extra noise calls
only where the rule can apply). Measured on 40,000 samples (Talveno, 128-node map, node 22):
about 4.1 µs per call before the resources, 4.2–4.3 µs after (+3–4 %).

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

Meteoric iron was considered but left out: the map marks no impact craters yet.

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
