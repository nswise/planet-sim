# Shared helpers for the flora asset scripts (run inside Blender 5.x, headless):
#   "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/flora_cards.py
#   "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/flora_trees.py
# Source photos are CC0 (ambientCG, Poly Haven; see CREDITS.md). They are
# fetched into tools/blender/sources/ on first use (that folder is not kept in git).

import bpy, os, sys, math, zipfile, urllib.request, json
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(HERE, 'sources')
OUT = os.path.join(ROOT, 'assets', 'flora')
os.makedirs(SRC, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

UA = {'User-Agent': 'Mozilla/5.0 (flora build script)'}


def fetch(url, path):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req) as r, open(path, 'wb') as f:
        f.write(r.read())


def acg(asset):
    """An ambientCG atlas (CC0): paths of its 1K colour, opacity and normal maps."""
    d = os.path.join(SRC, asset)
    names = {k: os.path.join(d, f'{asset}_1K-PNG_{k}.png') for k in ('Color', 'Opacity', 'NormalGL')}
    if not all(os.path.exists(p) for p in names.values()):
        os.makedirs(d, exist_ok=True)
        z = os.path.join(SRC, asset + '.zip')
        fetch(f'https://ambientcg.com/get?file={asset}_1K-PNG.zip', z)
        with zipfile.ZipFile(z) as f:
            for n in f.namelist():
                if any(n.endswith(f'_{k}.png') for k in names):
                    with open(os.path.join(d, os.path.basename(n)), 'wb') as o:
                        o.write(f.read(n))
        os.remove(z)
    return names


def polyhaven(asset):
    """A Poly Haven texture (CC0): paths of its 1K colour and OpenGL normal maps."""
    d = os.path.join(SRC, 'ph_' + asset)
    os.makedirs(d, exist_ok=True)
    out = {}
    for key, kind in (('c', 'Diffuse'), ('n', 'nor_gl')):
        p = os.path.join(d, f'{asset}_{key}.jpg')
        if not os.path.exists(p):
            req = urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA)
            info = json.loads(urllib.request.urlopen(req).read())
            fetch(info[kind]['1k']['jpg']['url'], p)
        out[key] = p
    return out


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def load_image(path, non_color=False):
    im = bpy.data.images.load(path, check_existing=True)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    return im


def image_np(path, non_color=False):
    """Pixels as a float array [rows from the bottom, columns, RGBA]."""
    im = load_image(path, non_color)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def save_np(arr, path, non_color=False):
    """Write an RGBA float array (rows from the bottom) as an 8-bit PNG."""
    h, w = arr.shape[:2]
    name = os.path.basename(path)
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    bpy.data.images.remove(im)


def resize_jpg(src, dst, size, non_color=False):
    """A copy of an image scaled to size x size, saved as JPEG."""
    im = load_image(src, non_color)
    im.scale(size, size)
    im.filepath_raw = dst
    im.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = 88
    im.save()
    bpy.data.images.remove(im)


def components(opacity_path, min_px=60):
    """Separate pieces (leaves, sprays) in an atlas's opacity map: their
    bounding boxes in UV (u0, v0, u1, v1), largest first."""
    a = image_np(opacity_path, True)[:, :, 0]
    h, w = a.shape
    f = 4
    m = a[: h // f * f, : w // f * f].reshape(h // f, f, w // f, f).max(axis=(1, 3)) > 0.4
    H, W = m.shape
    lab = np.zeros((H, W), np.int32)
    boxes = []
    for y0 in range(H):
        for x0 in range(W):
            if not m[y0, x0] or lab[y0, x0]:
                continue
            n = len(boxes) + 1
            st = [(y0, x0)]
            lab[y0, x0] = n
            ys, xs, cnt = [y0, y0], [x0, x0], 0
            while st:
                y, x = st.pop()
                cnt += 1
                ys[0] = min(ys[0], y); ys[1] = max(ys[1], y); xs[0] = min(xs[0], x); xs[1] = max(xs[1], x)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < H and 0 <= xx < W and m[yy, xx] and not lab[yy, xx]:
                            lab[yy, xx] = n
                            st.append((yy, xx))
            boxes.append((cnt, (xs[0] / W, ys[0] / H, (xs[1] + 1) / W, (ys[1] + 1) / H)))
    boxes = [b for c, b in sorted(boxes, key=lambda t: -t[0]) if c >= min_px]
    return boxes


# Tiles of the 4 x 4 foliage sheet; (u0, v0) of a tile in glTF/three.js
# texture space (v from the top, textures loaded with flipY = false).
TILES = ['fir', 'spruce', 'pine', 'oak', 'broad', 'small', 'willow', 'acacia',
         'palm', 'fern', 'grass', 'bigleaf', 'lily', 'kelp', 'reed', 'larch']
N = 4


def tile_uv(name):
    t = TILES.index(name)
    return (t % N) / N, (t // N) / N
