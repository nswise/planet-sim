# Blender asset scripts

Everything in `assets/flora/<species>/`, `assets/flora/small/` and `assets/rocks/` is made by these scripts, run in
Blender 5.3 without its window. Nothing is hand-edited, so any asset can be rebuilt.

Blender is installed at `E:\Blender\blender.exe`. All commands are run from the project folder (`planet-sim`).

## 1. Download the free photo sources (once)

```powershell
& "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/fetch_sources.py
```

Downloads into `tools/blender/_sources/` (not stored in git):
- ambientCG leaf photo sets (`LeafSet…`, CC0): single leaves with colour, cut-out and relief maps;
- Poly Haven bark scans (CC0): colour and normal maps.

## 2. Build the trees

```powershell
& "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/build_trees.py -- oak spruce
```

No species name = all 17. Extra words: `recards` (re-bake the foliage cards), `noimpostor`, `nopreview`.
About 3–7 minutes per species on the RTX 4060 Ti. For each species it:

1. **Bakes the foliage cards** (`lib/cards.py`): builds small twigs in Blender and photographs them from above into a
   1024 px atlas (colour+alpha, normal map) and a blurred shadow-alpha map.
   - Broadleaf twigs use real leaf photos (ambientCG), tinted to the species' colour.
   - Conifer needle sprays (spruce bottle-brush, fir flat sprays, pine needle-pairs, larch rosettes), palm fronds and acacia
     pinnae are modelled needle by needle and leaflet by leaflet.
2. **Prepares the bark** (`lib/bark.py`): Poly Haven scan resized to 1024 px, or procedural silver birch bark.
3. **Grows 6 trees** (`lib/treegen.py`): 3 seeded variants × 2 growth forms (forest-grown, open-grown).
   - Conifers grow by whorls along a straight leader.
   - Broadleaf trees grow by *space colonisation* into a crown shape, with branch thickness from the pipe model.
   - Palms: a curved stem and a crown of arched fronds.
   - Extras: buttress roots (emergent), stilt and drop roots (mangrove), weeping curtains (willow), dead stubs on forest boles.
4. **Meshes them** (`lib/treemesh.py`): LOD0 (≤ 20k triangles) and LOD1 (≤ 3k), bark tubes with root flare, folded
   foliage cards, ambient occlusion in vertex colours, wind-sway data in a second UV set.
5. **Exports** `assets/flora/<sp>/<sp>.glb` and `<sp>.json`.
6. **Renders the impostor atlas** (`lib/render.py`): 8 side views + 1 top view per tree, colour and normals.
7. **Renders the preview sheet** `tools/blender/previews/<sp>.png`: front view, three-quarter view, close-ups at
   eye height and the LOD comparison, with a 1.8 m person for scale.

The species table (heights, crown shapes, leaf sources, colours) is `species.py`.

## 3. Catalogue

```powershell
& "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/catalogue.py
```

Rewrites `ASSETS.md` (sizes, triangle counts, sources, loading contract) and points `assets/flora/registry.json`
at the species built here.

## Older scripts

`flora_common.py`, `flora_cards.py`, `flora_trees.py`, `flora_small.py` were the plants agent's first Blender trees
(format `plants-v0`, files in `assets/flora/trees/`, `foliage_*`, `impostors.*`, `small.glb`). The game still uses them
as placeholders for kinds not yet rebuilt here. They will be removed once every kind has a `blender-v1` model.

## Folders

- `lib/`: shared code. `_sources/`: downloads. `_work/`: scratch renders and logs. `previews/`: preview sheets (kept in git).
