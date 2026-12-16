"""Write ASSETS.md (catalogue + loading contract) and point assets/flora/registry.json at the
Blender-built species. Plain Python 3 (Blender's own Python works too):
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/catalogue.py
Only the registry entries of species built here are changed; everything else is kept."""
import os, json, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
FLORA = os.path.join(REPO, 'assets', 'flora')
ROCKS = os.path.join(REPO, 'assets', 'rocks')
sys.path.insert(0, HERE)
from species import SPECIES

# our species id -> the game's tree 'kind' (src/floraData.js)
KIND = {'oak': 'broadleaf', 'coconut': 'palm', 'dwarfshrub': 'dwarf', 'emergent': 'emergent'}

BARK_CREDIT = 'Poly Haven'


def load(sp):
    p = os.path.join(FLORA, sp, sp + '.json')
    return json.load(open(p)) if os.path.exists(p) else None


def mb(n):
    return '%.1f MB' % (n / 1e6)


def main():
    metas = {sp: load(sp) for sp in SPECIES}
    built = {sp: m for sp, m in metas.items() if m}
    # ---- registry
    rp = os.path.join(FLORA, 'registry.json')
    reg = json.load(open(rp)) if os.path.exists(rp) else dict(version=1, trees={})
    for sp, m in built.items():
        kind = KIND.get(sp, sp)
        reg.setdefault('trees', {})[kind] = dict(format='blender-v1', dir='assets/flora/' + sp, glb=sp + '.glb',
                                                 meta=sp + '.json', species=m['name'])
    small_p = os.path.join(FLORA, 'small', 'small.json')
    if os.path.exists(small_p):
        sm = json.load(open(small_p))
        reg.setdefault('small', {})
        for name, e in sm.get('plants', {}).items():
            reg['small'][name] = dict(format='blender-v1', dir='assets/flora/small', glb=e['glb'], meta='small.json',
                                      node=e['node'])
    json.dump(reg, open(rp, 'w'), indent=1)
    # ---- ASSETS.md
    L = []
    w = L.append
    w(START)
    w('## Catalogue of the Blender-made models (written by tools/blender/catalogue.py)\n')
    w('Built by the scripts in `tools/blender/` (see its README.md for how to rebuild). '
      'Sizes are real, in metres. Triangle counts are per tree.\n')
    w('### Trees\n')
    w('Each species file `assets/flora/<sp>/<sp>.glb` holds 6 trees: 3 seeded variants of the '
      '**forest** form (crowded: tall, narrow crown, bare self-pruned bole with dead stubs) and 3 of the '
      '**open** form (open-grown: wide, branching low). Each tree has LOD0 (near) and LOD1 (middle). '
      'LOD2 is the impostor atlas `<sp>_impostor_c.png` / `_n.png`.\n')
    w('| Species | Kind (floraData) | Tree | Height | Crown radius | Trunk ⌀ (1.3 m) | LOD0 tris (bark + foliage) | LOD1 tris | GLB size | Bark | Foliage |')
    w('|---|---|---|---|---|---|---|---|---|---|---|')
    for sp, m in built.items():
        for i, t in enumerate(m['trees']):
            l0, l1 = t['lods']['lod0'], t['lods']['lod1']
            w('| %s | %s | %s | %.1f m | %.1f m | %.2f m | %d (%d + %d) | %d | %s | %s | %s |' % (
                m['name'] if i == 0 else '', KIND.get(sp, sp) if i == 0 else '', t['id'], t['height'],
                t['crown_radius'], t.get('dbh', 0), l0['triangles'], l0['bark_triangles'], l0['foliage_triangles'],
                l1['triangles'], mb(m['glb_bytes']) if i == 0 else '',
                (m.get('bark_source', '') + ' (Poly Haven CC0)' if m.get('bark_source') != 'birch' else 'procedural')
                if i == 0 else '', (m.get('card_source', '') + (' (ambientCG CC0)' if 'LeafSet' in m.get('card_source', '') else ''))
                if i == 0 else ''))
    missing = [sp for sp in SPECIES if sp not in built]
    if missing:
        w('\nNot built yet: ' + ', '.join(missing) + '.\n')
    w('\nPreview sheets: `tools/blender/previews/<sp>.png` (row 1 front view with a 1.8 m person by each tree; '
      'row 2 three-quarter view; row 3 close-ups from a walker\'s eye, forest tree left, open tree right; '
      'row 4 LOD0, LOD1 and the impostor of open_1).\n')
    small = json.load(open(small_p)) if os.path.exists(small_p) else None
    if small:
        w('### Undergrowth, water plants, logs\n')
        w('`assets/flora/small/<group>.glb`; one node per plant (`<name>_lod0`, `<name>_lod1`). ')
        w('| Plant | Node | Size (w × h) | LOD0 tris | LOD1 tris | Source |')
        w('|---|---|---|---|---|---|')
        for name, e in small['plants'].items():
            w('| %s | %s | %.2f × %.2f m | %d | %d | %s |' % (e['label'], e['node'], e['width'], e['height'], e['lod0'],
                                                         e['lod1'], e['source']))
    rj = os.path.join(ROCKS, 'rocks.json')
    if os.path.exists(rj):
        r = json.load(open(rj))
        w('\n### Rocks\n')
        w('`assets/rocks/rocks.glb`: neutral grey rocks (the engine tints them by rock type); '
          'baked normal map `rocks_n.png` carries the sculpted detail of the high-poly sculpt.\n')
        w('| Rock | Node | Size (x × y × z) | LOD0 tris | LOD1 tris | LOD2 tris |')
        w('|---|---|---|---|---|---|')
        for e in r['rocks']:
            w('| %s | %s | %.2f × %.2f × %.2f m | %d | %d | %d |' % (e['label'], e['id'], *e['size'], *e['tris']))
    w(CONTRACT)
    w(END)
    ap = os.path.join(REPO, 'ASSETS.md')
    old = open(ap, encoding='utf8').read() if os.path.exists(ap) else '# Assets\n'
    block = '\n'.join(L) + '\n'
    if START in old and END in old:
        new = old[:old.index(START)] + block + old[old.index(END) + len(END) + 1:]
    else:
        new = old.rstrip('\n') + '\n\n' + block
    open(ap, 'w', encoding='utf8').write(new)
    print('ASSETS.md and registry.json written;', len(built), 'species')


START = '<!-- BLENDER CATALOGUE START -->'
END = '<!-- BLENDER CATALOGUE END -->'

CONTRACT = r'''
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
'''

if __name__ == '__main__':
    main()
