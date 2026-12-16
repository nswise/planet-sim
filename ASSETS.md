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
- **Still to come (PACK):**
  - gnarled pine and oak mega-forests, and highland pine;
  - peat bog: sphagnum, cotton grass, stunted birch;
  - intertidal and sea-cave flora;
  - vent communities;
  - glowing fungi, moss and kelp.

## 5. `HabitatQuery(pos)`: for fauna (planned, read-only)

This will return, for a point:
- `biome`
- `cover` (0–1 canopy)
- `food` (edible plant mass, 0–1)
- `shelter` (0–1)
- `hazard` (0–1)
- `dominant` (species names)

It will be computed from the same rules as placement. There is no state to keep in step.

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
| Pedunculate oak (Quercus robur) | broadleaf | forest_1 | 30.8 m | 9.0 m | 0.70 m | 15390 (4590 + 10800) | 1644 | 8.5 MB |  (Poly Haven CC0) |  |
|  |  | forest_2 | 29.3 m | 9.4 m | 0.71 m | 17470 (6670 + 10800) | 1633 |  |  |  |
|  |  | forest_3 | 30.1 m | 9.2 m | 0.65 m | 16430 (5630 + 10800) | 1658 |  |  |  |
|  |  | open_1 | 22.6 m | 14.1 m | 1.25 m | 16198 (5398 + 10800) | 2057 |  |  |  |
|  |  | open_2 | 22.5 m | 13.2 m | 1.17 m | 16946 (6146 + 10800) | 1988 |  |  |  |
|  |  | open_3 | 23.4 m | 15.6 m | 1.24 m | 17053 (6253 + 10800) | 1892 |  |  |  |

Not built yet: fir, pine, larch, beech, birch, maple, willow, poplar, emergent, coconut, date, acacia, baobab, mangrove, dwarfshrub.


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
