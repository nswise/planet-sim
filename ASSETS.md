# Plant assets: catalogue and loading contract

Who does what:
- The **BLENDER** session makes every plant model. Its scripts live in `tools/blender/` and its output goes to `assets/flora/`.
- The **PLANTS** session loads those models, places them by climate, switches their detail with distance, draws them instanced and gives them shadows.
- This file is the agreement between the two. PLANTS wrote the loading contract; BLENDER adds the catalogue of what exists.

## 1. The registry: `assets/flora/registry.json`

The game finds plant models only through this file. Swapping a model means editing this file and running `npm run build:world`. No code changes.

```json
{
  "version": 1,
  "shared": { "plants-v0": { "foliage": "...json", "foliage_c": "...png", "foliage_n": "...png", "foliage_s": "...png",
                             "bark": { "<name>": ["<colour>.jpg", "<normal>.jpg"] } } },
  "trees": {
    "<kind>": { "format": "blender-v1", "dir": "assets/flora/oak", "glb": "oak.glb", "meta": "oak.json" },
    "<kind>": { "format": "plants-v0", "glb": "assets/flora/trees/spruce.glb", "H": 26, "tile": "spruce", "bark": "bark_brown_02" }
  },
  "small": { "format": "plants-v0", "glb": "assets/flora/small.glb", "tiles": { "<plant>": "<sheet tile>" } }
}
```

- **`<kind>`** is the `kind` of a tree species in `src/floraData.js`. Every species of that kind uses the model. The kinds are: spruce, fir, larch, pine, broadleaf (oak), beech, maple, birch, willow, redwood, cypress, olive, juniper, jungle, emergent, treefern, acacia, baobab, mangrove, palm, cactus, shrub, dwarf.
- A kind **with no entry** keeps the trees grown in code (`src/vegetation.js`). Those are the placeholders.
- **Paths** are relative to the project. With `dir` set, `glb` and `meta` are relative to `dir`.
- **The build** (`tools/pack-flora.mjs`) wraps each entry into `build/flora/<id>.js`, so the page works from a plain file. The game loads a kind's pack the first time a tree of that kind is in sight.

## 2. Formats

**`blender-v1`** (the BLENDER session's models):
- **Nodes.** `<sp>_<forest|open>_<variant>_lod<0|1>`. Each node has a material named `*_bark` (wood) and one named `*_leaf` (alpha-tested cards).
- **Geometry.** Metres, Y up, base at the origin, real height.
- **Textures.** Embedded: base colour (with alpha on leaves) and normal map.
- **COLOR_0.** Ambient occlusion, multiplied in.
- **TEXCOORD_1.** (flexibility 0 trunk … 1 twig tip, phase 0…1). It drives the wind.
- **Colour.** Foliage and bark keep the species' **real colour**. The game multiplies in a per-tree tint of about 1 (± 10 %).
- **`meta` json.** `trees[]` with `id`, `form`, `height`, `crown_radius`, and the node names under `lods`.
- **Growth forms.** The game's middle form uses the `forest` trees.

**`plants-v0`** (the first models, from PLANTS' scripts, now superseded):
- **Nodes.** `<forest|mid|open>_lod<0|1>_<bark|leaf>`, with no materials.
- **Leaves.** Cards use a tile of the shared foliage sheet. The game tints them with the species' colour.

## 3. Distances and budgets (per tree)

| Range from the eye | What is drawn | Most in view | Triangles per tree |
|---|---|---|---|
| 0–22 m | lod0: full model, casts shadows | ~60 | ≤ 20,000 |
| 22–50 m | lod1: lighter model, casts shadows | ~400 | ≤ 3,000 |
| 50 m–a few km | two crossed pictures, taken in the game from lod0 when the kind loads | thousands | 4 |
| small plants, to 85 m | one mesh per plant | ~6,000 | ≤ 200 |

**Memory budget.**
- **Geometry.** Each loaded kind costs about 2–8 MB, from all its variants and LODs. A region shows 3–8 kinds, so plan on **≤ 60 MB of plant geometry**.
- **Textures.** Per kind: one bark set and one leaf set at 1K, which is ≤ 16 MB with mipmaps.
- **Pictures.** The far-tree atlas is 4096 × 2048, about 45 MB with mipmaps.
- **Instancing.** One draw per kind, form and LOD; the instance matrices are rebuilt only after the eye moves 6 m.

**Shadows.** Leaves cast shadows through `MeshDepthMaterial` with the leaf texture's alpha (alphaTest 0.5). A filled shadow mask per card cell (`*_leaf_s.png`, alpha) is welcome: then needles cast no stripes.

## 4. Biome rules (how a species is chosen: `src/engine/placement.js`, `src/floraData.js`)

- **Climate.** Each species has a temperature and moisture range (`T`, `M`), ground types and a density.
  - The lattice puts a tree every 5 m.
  - Canopy cover, clearings and edges come from the seed.
  - Trees are crowded or open-grown according to cover. Crowded trees are tall, narrow and self-pruned; open-grown trees are wide and low-branched.
- **Under a closed canopy.** Saplings, ferns, moss, bilberry and fallen logs. The tropical floor is dark leaf litter.
- **Edges.** Banks and shores get reeds, cattails and lilies. The sea gets seagrass and kelp.
- **No trees** on snow or above the tree line. Dwarf shrubs grow near the tree line.
- **PACK flora (now in the game).** Until the Blender models exist, each borrows the model of the kind in brackets, drawn bigger (`TYPES[].grow`). Registry kinds the Blender side can fill:
  - `gnarled-oak` (broadleaf), `gnarled-pine` (pine): old giants, about half of the trees inside the mega-forests. Mega-forests are seed patches tens of kilometres across, in temperate climates (about −4 to 20 °C, moist).
  - Highland pine: from about 1,300 m and up to the tree line, pines stand apart, wind-shaped and open-grown.
  - `date` (palm): date palms at desert oases warmer than 14 °C. `poplar` (birch): poplars along banks.
  - Peat bog: cool, wet, flat (slope under about 13°), low ground (under 1,500 m), in seed patches. There are no trees except a few stunted birches and pines. Small plants: `Sphagnum` (moss, green, ochre or red), `Cotton grass` (grass with white heads), heather.
  - Tide line: `Wrack` (brown seaweed) from about 2 m below to 1.6 m above mean sea level. Under water it stands up and sways. When the tide leaves it, it lies flat (plants.js follows the weather's `tideLevel`).
  - Glowing life: `Glowcap` (small toadstools) and `Glow moss` on shaded forest floors, and `Glow kelp`. They are rare on the Watched side and common deep in the Far Side (`farSide(x)`: 0 for x > 0.15, 1 for x < −0.45, where x is the unit direction's X; the giant is over +X).
    - The glow is a pale ghostly light (`uGlow`). It comes up from dusk (sunlight under about 1,600 lux) and in a blood-eclipse.
    - Each plant's glow strength is the brightness of its colour.
    - Blender `_e.png` masks can later say which parts glow (`leaf_e` / `bark_e` in `<sp>.json` textures; the packer already ships them).
- **Wind.** Plants bend with the weather's wind at the viewer (`sampleLocalEnvironment(pos).wind`, read about twice a second, eased over seconds). Strength follows speed (capped for gales). Gusts follow the gust/speed ratio.
- **Still to come:** sea-cave flora (it needs cave floors from caves.js); vent communities (once landforms adds vents).

## 5. `HabitatQuery(pos)`: for fauna (read-only, now in the game)

`import { HabitatQuery } from './plants.js'` or `window.__habitat(pos)`. `pos` is in metres from the moon's centre, `{x, y, z}`. It returns null until the world map is built. It is computed from the same rules as plant placement (`habitatAt` in placement.js), so there is no state to keep in step. It returns:

```
{ biome,        // 'temperate forest', 'taiga', 'rainforest', 'peat bog', 'old mega-forest',
                // 'highland pine wood', 'tidal flats', 'kelp forest', 'cliff', 'desert', ...
                // ('river bank: ...' near rivers and lakes)
  cover,        // 0..1 share of ground under tree crowns
  food,         // 0..1 plant food for grazers and browsers
  shelter,      // 0..1 places to hide and den (canopy, giants, broken ground, banks)
  hazard,       // 0..1 danger of the ground itself: cliffs, deep water, bog, tide, cold, heat, Far Side
  dominant,     // commonest tree name, or null
  flora,        // a few names of what grows there
  water,        // 'none', 'sea', 'fresh', 'river or lake near', 'sea near'
  depth,        // m of water (0 on land)
  alt, slope,   // m above sea level; degrees
  temperature, moisture, farSide, glow }   // °C mean; 0..1; 0..1; 0..1 glowing life there
```
Weather, time of day and creatures are not included; ask `sampleLocalEnvironment` for those.

<!-- BLENDER CATALOGUE START -->
## Catalogue of the Blender-made models (written by tools/blender/catalogue.py)

Built by the scripts in `tools/blender/` (see its README.md for how to rebuild). Sizes are real, in metres. Triangle counts are per tree.

### Trees

Each species file `assets/flora/<sp>/<sp>.glb` holds 6 trees: 3 seeded variants of the **forest** form (crowded: tall, narrow crown, bare self-pruned bole with dead stubs) and 3 of the **open** form (open-grown: wide, branching low). Each tree has LOD0 (near) and LOD1 (middle). LOD2 is the impostor atlas `<sp>_impostor_c.png` / `_n.png`.

| Species | Kind (floraData) | Tree | Height | Crown radius | Trunk ⌀ (1.3 m) | LOD0 tris (bark + foliage) | LOD1 tris | GLB size | Bark | Foliage |
|---|---|---|---|---|---|---|---|---|---|---|
| Norway spruce (Picea abies) | spruce | forest_1 | 33.6 m | 2.7 m | 0.46 m | 15964 (6536 + 9428) | 1478 | 9.1 MB | tree_bark_03 (Poly Haven CC0) | modelled in Blender (needle) |
|  |  | forest_2 | 34.0 m | 2.4 m | 0.49 m | 14564 (5796 + 8768) | 1486 |  |  |  |
|  |  | forest_3 | 32.6 m | 2.6 m | 0.45 m | 14459 (5863 + 8596) | 1512 |  |  |  |
|  |  | open_1 | 25.9 m | 3.6 m | 0.62 m | 17469 (6341 + 11128) | 1390 |  |  |  |
|  |  | open_2 | 24.6 m | 3.6 m | 0.57 m | 17744 (6616 + 11128) | 1392 |  |  |  |
|  |  | open_3 | 24.0 m | 3.8 m | 0.66 m | 16360 (5256 + 11104) | 1388 |  |  |  |
| Silver fir (Abies alba) | fir | forest_1 | 35.5 m | 3.5 m | 0.55 m | 16423 (5963 + 10460) | 1442 | 9.5 MB | tree_bark_03 (Poly Haven CC0) | modelled in Blender (needle) |
|  |  | forest_2 | 34.7 m | 3.3 m | 0.60 m | 14013 (5105 + 8908) | 1482 |  |  |  |
|  |  | forest_3 | 37.7 m | 4.1 m | 0.51 m | 17545 (6505 + 11040) | 1484 |  |  |  |
|  |  | open_1 | 26.3 m | 5.2 m | 0.75 m | 16251 (5139 + 11112) | 1396 |  |  |  |
|  |  | open_2 | 27.6 m | 4.9 m | 0.71 m | 17610 (6506 + 11104) | 1388 |  |  |  |
|  |  | open_3 | 25.3 m | 4.7 m | 0.72 m | 17855 (6851 + 11004) | 1396 |  |  |  |
| Scots pine (Pinus sylvestris) | pine | forest_1 | 28.1 m | 4.0 m | 0.40 m | 8005 (2433 + 5572) | 1662 | 7.9 MB | pine_bark (Poly Haven CC0) | modelled in Blender (needle) |
|  |  | forest_2 | 29.9 m | 4.2 m | 0.42 m | 9259 (2675 + 6584) | 1610 |  |  |  |
|  |  | forest_3 | 26.0 m | 4.0 m | 0.39 m | 7008 (2200 + 4808) | 1618 |  |  |  |
|  |  | open_1 | 19.7 m | 7.7 m | 0.60 m | 17326 (6666 + 10660) | 1860 |  |  |  |
|  |  | open_2 | 20.3 m | 7.9 m | 0.61 m | 17635 (6603 + 11032) | 1951 |  |  |  |
|  |  | open_3 | 18.5 m | 7.1 m | 0.59 m | 14206 (5610 + 8596) | 1788 |  |  |  |
| European larch (Larix decidua) | larch | forest_1 | 32.5 m | 2.6 m | 0.50 m | 10480 (4240 + 6240) | 1570 | 8.5 MB | knotted_pine_bark (Poly Haven CC0) | modelled in Blender (needle) |
|  |  | forest_2 | 29.7 m | 2.8 m | 0.46 m | 10836 (4372 + 6464) | 1594 |  |  |  |
|  |  | forest_3 | 32.7 m | 2.7 m | 0.47 m | 12705 (5049 + 7656) | 1532 |  |  |  |
|  |  | open_1 | 24.5 m | 3.3 m | 0.70 m | 17225 (6181 + 11044) | 1412 |  |  |  |
|  |  | open_2 | 21.7 m | 3.3 m | 0.72 m | 17817 (6769 + 11048) | 1416 |  |  |  |
|  |  | open_3 | 25.8 m | 3.3 m | 0.64 m | 17958 (6962 + 10996) | 1402 |  |  |  |
| Pedunculate oak (Quercus robur) | broadleaf | forest_1 | 30.7 m | 9.5 m | 0.70 m | 15429 (4629 + 10800) | 1644 | 8.9 MB | jolcham_oak_bark_01 (Poly Haven CC0) | LeafSet016 (ambientCG CC0) |
|  |  | forest_2 | 29.3 m | 9.6 m | 0.71 m | 17476 (6676 + 10800) | 1633 |  |  |  |
|  |  | forest_3 | 30.2 m | 9.5 m | 0.65 m | 16436 (5636 + 10800) | 1658 |  |  |  |
|  |  | open_1 | 22.7 m | 14.1 m | 1.25 m | 16198 (5398 + 10800) | 2057 |  |  |  |
|  |  | open_2 | 22.7 m | 13.5 m | 1.17 m | 16946 (6146 + 10800) | 1988 |  |  |  |
|  |  | open_3 | 23.4 m | 15.5 m | 1.24 m | 17053 (6253 + 10800) | 1892 |  |  |  |
| European beech (Fagus sylvatica) | beech | forest_1 | 35.7 m | 7.7 m | 0.60 m | 14662 (3862 + 10800) | 1557 | 8.6 MB | japanese_zelkova_bark (Poly Haven CC0) | LeafSet014 (ambientCG CC0) |
|  |  | forest_2 | 37.7 m | 7.7 m | 0.58 m | 14894 (4094 + 10800) | 1535 |  |  |  |
|  |  | forest_3 | 36.4 m | 7.2 m | 0.61 m | 14628 (3828 + 10800) | 1557 |  |  |  |
|  |  | open_1 | 25.4 m | 12.2 m | 1.00 m | 17488 (6688 + 10800) | 1807 |  |  |  |
|  |  | open_2 | 26.6 m | 12.7 m | 0.91 m | 17492 (6692 + 10800) | 1751 |  |  |  |
|  |  | open_3 | 26.6 m | 12.4 m | 0.97 m | 17724 (6924 + 10800) | 1990 |  |  |  |
| Silver birch (Betula pendula) | birch | forest_1 | 22.3 m | 4.3 m | 0.28 m | 12463 (1663 + 10800) | 1524 | 7.9 MB | procedural | LeafSet004 (ambientCG CC0) |
|  |  | forest_2 | 23.4 m | 4.3 m | 0.28 m | 12549 (1749 + 10800) | 1524 |  |  |  |
|  |  | forest_3 | 22.2 m | 4.7 m | 0.29 m | 12619 (1819 + 10800) | 1524 |  |  |  |
|  |  | open_1 | 17.4 m | 6.3 m | 0.42 m | 14242 (3442 + 10800) | 1440 |  |  |  |
|  |  | open_2 | 18.4 m | 6.1 m | 0.41 m | 15096 (4296 + 10800) | 1452 |  |  |  |
|  |  | open_3 | 17.7 m | 6.5 m | 0.39 m | 13638 (2838 + 10800) | 1452 |  |  |  |
| Sycamore maple (Acer pseudoplatanus) | maple | forest_1 | 28.8 m | 6.8 m | 0.55 m | 14201 (3401 + 10800) | 1501 | 8.6 MB | trident_maple_bark (Poly Haven CC0) | LeafSet010 (ambientCG CC0) |
|  |  | forest_2 | 29.1 m | 6.7 m | 0.59 m | 13761 (2961 + 10800) | 1525 |  |  |  |
|  |  | forest_3 | 26.0 m | 7.1 m | 0.53 m | 13871 (3071 + 10800) | 1513 |  |  |  |
|  |  | open_1 | 20.7 m | 10.0 m | 0.90 m | 17412 (6612 + 10800) | 1767 |  |  |  |
|  |  | open_2 | 21.8 m | 10.4 m | 0.93 m | 16976 (6176 + 10800) | 1687 |  |  |  |
|  |  | open_3 | 19.1 m | 11.1 m | 0.96 m | 17192 (6392 + 10800) | 1711 |  |  |  |
| White willow (Salix alba) / weeping willow when open-grown | willow | forest_1 | 22.4 m | 7.2 m | 0.70 m | 10491 (3291 + 7200) | 1626 | 7.5 MB | bark_willow (Poly Haven CC0) | LeafSet013 (ambientCG CC0) |
|  |  | forest_2 | 22.6 m | 7.2 m | 0.75 m | 10637 (3437 + 7200) | 1582 |  |  |  |
|  |  | forest_3 | 23.8 m | 6.4 m | 0.73 m | 10056 (2856 + 7200) | 1598 |  |  |  |
|  |  | open_1 | 15.6 m | 10.0 m | 0.85 m | 15674 (4754 + 10920) | 1517 |  |  |  |
|  |  | open_2 | 14.8 m | 8.9 m | 0.92 m | 15153 (4253 + 10900) | 1520 |  |  |  |
|  |  | open_3 | 15.5 m | 10.2 m | 0.91 m | 16818 (5914 + 10904) | 1554 |  |  |  |
| Black poplar (Populus nigra) | poplar | forest_1 | 30.6 m | 4.9 m | 0.60 m | 8799 (1599 + 7200) | 1614 | 6.5 MB | bark_willow_02 (Poly Haven CC0) | LeafSet023 (ambientCG CC0) |
|  |  | forest_2 | 31.2 m | 5.0 m | 0.58 m | 9006 (1806 + 7200) | 1626 |  |  |  |
|  |  | forest_3 | 30.8 m | 4.7 m | 0.54 m | 8701 (1501 + 7200) | 1626 |  |  |  |
|  |  | open_1 | 27.4 m | 9.7 m | 1.20 m | 12974 (5774 + 7200) | 1671 |  |  |  |
|  |  | open_2 | 27.1 m | 10.5 m | 1.13 m | 13825 (6625 + 7200) | 1730 |  |  |  |
|  |  | open_3 | 24.9 m | 9.0 m | 1.10 m | 11649 (4449 + 7200) | 1641 |  |  |  |
| Rainforest emergent (kapok-like, Ceiba pentandra) | emergent | forest_1 | 55.8 m | 15.7 m | 1.60 m | 17587 (6787 + 10800) | 2051 | 8.7 MB | bark_bluegum (Poly Haven CC0) | LeafSet018 (ambientCG CC0) |
|  |  | forest_2 | 59.7 m | 15.1 m | 1.53 m | 17603 (6803 + 10800) | 2011 |  |  |  |
|  |  | forest_3 | 55.8 m | 14.0 m | 1.53 m | 17084 (6284 + 10800) | 2055 |  |  |  |
|  |  | open_1 | 39.1 m | 19.4 m | 1.90 m | 16650 (5850 + 10800) | 2086 |  |  |  |
|  |  | open_2 | 35.2 m | 20.2 m | 1.76 m | 16277 (5477 + 10800) | 1848 |  |  |  |
|  |  | open_3 | 41.1 m | 18.1 m | 1.83 m | 17681 (6881 + 10800) | 2062 |  |  |  |
| Coconut palm (Cocos nucifera) | palm | forest_1 | 27.8 m | 6.3 m | 0.30 m | 1800 (456 + 1344) | 388 | 2.1 MB | palm_bark (Poly Haven CC0) | modelled in Blender (palm) |
|  |  | forest_2 | 26.7 m | 6.2 m | 0.31 m | 1800 (456 + 1344) | 388 |  |  |  |
|  |  | forest_3 | 25.5 m | 6.6 m | 0.29 m | 1848 (504 + 1344) | 388 |  |  |  |
|  |  | open_1 | 18.2 m | 7.3 m | 0.34 m | 1704 (360 + 1344) | 352 |  |  |  |
|  |  | open_2 | 17.4 m | 7.8 m | 0.36 m | 1656 (312 + 1344) | 340 |  |  |  |
|  |  | open_3 | 19.1 m | 8.7 m | 0.37 m | 1704 (360 + 1344) | 352 |  |  |  |
| Date palm (Phoenix dactylifera) | date | forest_1 | 24.9 m | 5.1 m | 0.42 m | 2280 (360 + 1920) | 484 | 1.8 MB | palm_tree_bark (Poly Haven CC0) | modelled in Blender (palm) |
|  |  | forest_2 | 23.0 m | 4.9 m | 0.46 m | 2280 (360 + 1920) | 484 |  |  |  |
|  |  | forest_3 | 24.1 m | 5.2 m | 0.40 m | 2424 (504 + 1920) | 484 |  |  |  |
|  |  | open_1 | 16.0 m | 4.9 m | 0.50 m | 2232 (312 + 1920) | 448 |  |  |  |
|  |  | open_2 | 15.6 m | 5.2 m | 0.49 m | 2208 (288 + 1920) | 448 |  |  |  |
|  |  | open_3 | 15.8 m | 4.9 m | 0.53 m | 2208 (288 + 1920) | 448 |  |  |  |
| Umbrella thorn acacia (Vachellia tortilis) | acacia | forest_1 | 10.6 m | 4.4 m | 0.32 m | 9468 (2268 + 7200) | 1586 | 6.2 MB | bark_brown_01 (Poly Haven CC0) | modelled in Blender (acacia) |
|  |  | forest_2 | 10.9 m | 4.8 m | 0.35 m | 9655 (2455 + 7200) | 1566 |  |  |  |
|  |  | forest_3 | 9.6 m | 4.4 m | 0.31 m | 9286 (2086 + 7200) | 1534 |  |  |  |
|  |  | open_1 | 8.4 m | 7.3 m | 0.45 m | 12288 (5088 + 7200) | 1587 |  |  |  |
|  |  | open_2 | 8.7 m | 7.1 m | 0.43 m | 12554 (5354 + 7200) | 1616 |  |  |  |
|  |  | open_3 | 8.4 m | 8.1 m | 0.44 m | 13210 (6010 + 7200) | 1609 |  |  |  |
| African baobab (Adansonia digitata) | baobab | forest_1 | 22.4 m | 9.8 m | 2.00 m | 10544 (6144 + 4400) | 1906 | 5.8 MB | japanese_sycamore (Poly Haven CC0) | LeafSet018 (ambientCG CC0) |
|  |  | forest_2 | 24.0 m | 9.3 m | 2.11 m | 9893 (5493 + 4400) | 1871 |  |  |  |
|  |  | forest_3 | 21.7 m | 10.5 m | 1.92 m | 10529 (6129 + 4400) | 1897 |  |  |  |
|  |  | open_1 | 18.4 m | 11.7 m | 2.20 m | 10740 (6340 + 4400) | 1943 |  |  |  |
|  |  | open_2 | 16.6 m | 11.1 m | 2.10 m | 10994 (6594 + 4400) | 1858 |  |  |  |
|  |  | open_3 | 19.3 m | 11.4 m | 2.12 m | 10505 (6105 + 4400) | 1879 |  |  |  |
| Red mangrove (Rhizophora) | mangrove | forest_1 | 14.1 m | 4.1 m | 0.30 m | 10030 (2830 + 7200) | 1586 | 6.6 MB | bark_brown_01 (Poly Haven CC0) | LeafSet022 (ambientCG CC0) |
|  |  | forest_2 | 13.6 m | 4.4 m | 0.27 m | 10348 (3148 + 7200) | 1601 |  |  |  |
|  |  | forest_3 | 13.7 m | 3.7 m | 0.28 m | 9937 (2737 + 7200) | 1554 |  |  |  |
|  |  | open_1 | 8.1 m | 5.6 m | 0.32 m | 12226 (5026 + 7200) | 1554 |  |  |  |
|  |  | open_2 | 8.4 m | 5.8 m | 0.31 m | 12811 (5611 + 7200) | 1562 |  |  |  |
|  |  | open_3 | 8.4 m | 4.9 m | 0.29 m | 12025 (4825 + 7200) | 1542 |  |  |  |
| Woodland and scrub shrub (hazel / hawthorn) | shrub | forest_1 | 2.8 m | 1.8 m | 0.06 m | 6864 (2064 + 4800) | 758 | 4.8 MB | bark_brown_02 (Poly Haven CC0) | LeafSet014 (ambientCG CC0) |
|  |  | forest_2 | 2.7 m | 1.9 m | 0.06 m | 7182 (2382 + 4800) | 875 |  |  |  |
|  |  | forest_3 | 2.9 m | 1.6 m | 0.06 m | 7254 (2454 + 4800) | 881 |  |  |  |
|  |  | open_1 | 2.1 m | 2.1 m | 0.07 m | 6606 (1806 + 4800) | 788 |  |  |  |
|  |  | open_2 | 1.9 m | 1.9 m | 0.07 m | 7212 (2412 + 4800) | 776 |  |  |  |
|  |  | open_3 | 2.1 m | 2.0 m | 0.06 m | 7032 (2232 + 4800) | 722 |  |  |  |
| Tree-line dwarf shrub (dwarf birch / willow scrub) | dwarf | forest_1 | 1.2 m | 0.9 m | 0.03 m | 5160 (760 + 4400) | 636 | 4.0 MB | bark_brown_02 (Poly Haven CC0) | LeafSet001 (ambientCG CC0) |
|  |  | forest_2 | 1.2 m | 0.9 m | 0.03 m | 5333 (933 + 4400) | 636 |  |  |  |
|  |  | forest_3 | 1.2 m | 0.8 m | 0.03 m | 5246 (846 + 4400) | 636 |  |  |  |
|  |  | open_1 | 0.8 m | 1.3 m | 0.04 m | 5362 (962 + 4400) | 636 |  |  |  |
|  |  | open_2 | 0.7 m | 1.2 m | 0.03 m | 5345 (945 + 4400) | 636 |  |  |  |
|  |  | open_3 | 0.7 m | 1.3 m | 0.03 m | 5524 (1124 + 4400) | 636 |  |  |  |

Preview sheets: `tools/blender/previews/<sp>.png` (row 1 front view with a 1.8 m person by each tree; row 2 three-quarter view; row 3 close-ups from a walker's eye, forest tree left, open tree right; row 4 LOD0, LOD1 and the impostor of open_1).


### Details of `blender-v1` from the Blender side (adds to the contract above)


**GLB** (`<dir>/<glb>`), glTF 2.0 binary, textures embedded:
- Metres, **Y up**, origin at the base of the trunk on the ground (the stem goes 0.4 m below 0 so it never floats on slopes).
- Nodes `<sp>_<form>_<v>_lod<0|1>`, form `forest` or `open`, v = 1..3. All nodes sit at the origin.
- Each node's mesh has two primitives/materials: `<sp>_bark` (opaque, bark colour + normal map, repeating UVs)
  and `<sp>_leaf` (foliage cards/fronds: `alphaMode MASK`, double-sided, colour+alpha and normal map from the card atlas).
- `COLOR_0`: ambient occlusion (0.35..1, darker inside and under the crown). Multiply into the base colour (three.js does it by itself).
- `TEXCOORD_1` ("Sway"): x = flexibility (0 trunk … 1 twig tip), y = phase 0..1. For wind.
- Foliage normals are bent outward from the crown (soft, volume-like lighting). Don't recompute normals.

**`<sp>.json`**: `trees[]` with `id`, `form`, `variant`, `height`, `crown_radius`, `dbh`, and `lods.lod0/lod1` with
`node`, `triangles`, `bark_triangles`, `foliage_triangles`; `cards[]` = atlas cells (`uv` [u0,v0,u1,v1] in Blender/OpenGL
UV space, `size` [w,h] metres at true leaf size, `variant`); `textures` (file names in the same folder); `impostor`.

**Shadow alpha** `<sp>_leaf_s.png`: the foliage alpha blurred and filled (grey = alpha, same UVs as the leaf texture).
Use it for the shadow pass so needles and leaf gaps cast soft solid shade instead of stripes.

**Impostors (LOD2)** `<sp>_impostor_c.png` (colour + alpha, AO included) and `_n.png` (normals):
- 256 px cells; one row per tree in the order of `impostor.row_ids` (row 0 at the top of the image);
- 9 columns: 8 side views (column c = camera at azimuth c·45° round the tree, looking horizontally), then 1 view from straight above;
- `impostor.frames[r].side_box` = the world rectangle a side cell shows: [x0, y0, x1, y1] metres, x across, y up, base of the trunk at (0, 0);
  `top_box` = the same for the top view (x, horizontal y), centred on the trunk;
- normals are in the cell's camera frame (x right, y up, z towards the viewer), encoded 0..1.

**Budgets** (see section 3): LOD0 ≤ 20k triangles (< 22 m), LOD1 ≤ 3k (22–50 m), impostor beyond.

**Glow** (fungi, moss, kelp of the design pack): an extra grey emission mask `<name>_e.png` in the same UVs; the engine lights it at night.

<!-- BLENDER CATALOGUE END -->
