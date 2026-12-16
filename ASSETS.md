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
