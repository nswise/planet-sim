"""Download the free (CC0) photo sources the asset scripts use.

Run once, with Blender's own Python (no other install needed):
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/fetch_sources.py

Everything lands in tools/blender/_sources/ (not committed; re-downloadable).
Already-downloaded files are skipped.

Sources (all CC0, credited in CREDITS.md):
  - ambientCG (https://ambientcg.com): LeafSet photo atlases (single leaves, colour + opacity + normal).
  - Poly Haven (https://polyhaven.com): tileable bark photo scans (colour + OpenGL normal).
"""
import os, json, zipfile, io, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '_sources')
UA = {'User-Agent': 'planet-sim-asset-fetch'}

# ambientCG LeafSet id -> what it is used for
LEAFSETS = {
    'LeafSet001': 'small elliptic leaves (dwarf shrub, saplings)',
    'LeafSet004': 'heart/triangular leaves (birch)',
    'LeafSet010': 'maple leaves',
    'LeafSet013': 'narrow lance leaves (willow)',
    'LeafSet014': 'oval serrate leaves (beech)',
    'LeafSet016': 'lobed oak leaves',
    'LeafSet018': 'broad glossy leaves (rainforest, baobab)',
    'LeafSet022': 'leathery elliptic leaves (mangrove)',
    'LeafSet023': 'pointed heart leaves (poplar)',
    'LeafSet024': 'rounded leaves (shrubs)',
}

# Poly Haven texture id -> use
BARKS = {
    'pine_bark': 'pine, larch',
    'tree_bark_03': 'spruce, fir',
    'knotted_pine_bark': 'larch (old)',
    'jolcham_oak_bark_01': 'oak',
    'japanese_zelkova_bark': 'beech (smooth grey)',
    'trident_maple_bark': 'maple',
    'bark_willow': 'willow',
    'bark_willow_02': 'poplar',
    'bark_bluegum': 'rainforest emergent',
    'palm_bark': 'coconut palm',
    'palm_tree_bark': 'date palm',
    'bark_brown_01': 'acacia, mangrove',
    'japanese_sycamore': 'baobab',
    'bark_brown_02': 'dwarf shrub, logs',
}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()


def get_leafset(aid, res='1K-PNG'):
    d = os.path.join(OUT, 'ambientcg', aid)
    if os.path.isdir(d) and os.listdir(d):
        return
    os.makedirs(d, exist_ok=True)
    print('ambientCG', aid)
    z = zipfile.ZipFile(io.BytesIO(fetch('https://ambientcg.com/get?file=%s_%s.zip' % (aid, res))))
    for n in z.namelist():
        if n.lower().endswith(('.png', '.jpg')) and '/' not in n and '..' not in n:
            open(os.path.join(d, n), 'wb').write(z.read(n))


def get_polyhaven(pid, res='2k'):
    d = os.path.join(OUT, 'polyhaven', pid)
    if os.path.isdir(d) and len(os.listdir(d)) >= 2:
        return
    os.makedirs(d, exist_ok=True)
    print('Poly Haven', pid)
    files = json.loads(fetch('https://api.polyhaven.com/files/' + pid))
    for key, name in (('Diffuse', 'color.jpg'), ('nor_gl', 'normal.jpg'), ('Rough', 'rough.jpg')):
        if key in files:
            url = files[key][res]['jpg']['url']
            open(os.path.join(d, name), 'wb').write(fetch(url))


if __name__ == '__main__':
    for a in LEAFSETS:
        get_leafset(a)
    for p in BARKS:
        get_polyhaven(p)
    print('sources ready in', OUT)
