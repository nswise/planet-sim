"""Bark textures: CC0 Poly Haven scans resized to 1024 px (colour + OpenGL normal), or
procedural (birch) made here with numpy."""
import os, math
import numpy as np
import bpy
from . import util


def _resize(src, dst, size, non_color=False):
    img = bpy.data.images.load(src, check_existing=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    else:
        img.colorspace_settings.name = 'Non-Color'  # keep stored values as they are
    img.scale(size, size)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    util.save_np(a.reshape(h, w, 4)[..., :3], dst, quality=88)
    return dst


def polyhaven(pid, out_dir, size=1024, tint=None):
    src = os.path.join(util.SOURCES, 'polyhaven', pid)
    os.makedirs(out_dir, exist_ok=True)
    c = os.path.join(out_dir, 'bark_c.jpg')
    n = os.path.join(out_dir, 'bark_n.jpg')
    _resize(os.path.join(src, 'color.jpg'), c, size)
    _resize(os.path.join(src, 'normal.jpg'), n, size, non_color=True)
    if tint is not None:
        a = util.load_np(c)
        lin = util.srgb_to_lin(a[..., :3]) * np.asarray(tint, np.float32)
        util.save_np(util.lin_to_srgb(lin), c, quality=88)
    return c, n


def _noise(shape, scale, rng, octaves=4):
    h, w = shape
    out = np.zeros(shape, np.float32)
    amp = 1.0
    tot = 0
    for o in range(octaves):
        sy, sx = max(2, int(h / scale * 2 ** o)), max(2, int(w / scale * 2 ** o))
        g = rng.random((sy + 1, sx + 1)).astype(np.float32)
        g[-1, :] = g[0, :]
        g[:, -1] = g[:, 0]
        yy = np.linspace(0, sy, h, endpoint=False)
        xx = np.linspace(0, sx, w, endpoint=False)
        y0, x0 = yy.astype(int), xx.astype(int)
        fy, fx = (yy - y0)[:, None], (xx - x0)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a = g[y0][:, x0]
        b = g[y0][:, x0 + 1]
        c = g[y0 + 1][:, x0]
        d = g[y0 + 1][:, x0 + 1]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy)
        tot += amp
        amp *= 0.5
    return out / tot


def birch(out_dir, size=1024, seed=5):
    """Silver birch: chalky white with grey patches, dark horizontal lenticels and black
    diamond scars; papery peeling bands. Tiles in both directions."""
    rng = np.random.default_rng(seed)
    h = w = size
    base = np.array([0.86, 0.85, 0.80], np.float32)
    n1 = _noise((h, w), 180, rng)
    n2 = _noise((h, w), 40, rng)
    col = base[None, None, :] * (0.88 + 0.16 * n1[..., None]) * (0.95 + 0.08 * n2[..., None])
    height = 0.5 + 0.1 * n2
    # grey-pink patches
    patch = np.clip((_noise((h, w), 260, rng) - 0.55) * 4, 0, 1)
    col = col * (1 - patch[..., None] * 0.25) + np.array([0.70, 0.66, 0.62]) * patch[..., None] * 0.25
    # lenticels: short dark horizontal dashes (rows = along the trunk)
    for _ in range(900):
        y = rng.integers(0, h)
        x = rng.integers(0, w)
        L = int(rng.uniform(8, 70))
        t = int(rng.uniform(2, 5))
        dark = rng.uniform(0.15, 0.45)
        ys = np.arange(y, y + t) % h
        xs = np.arange(x, x + L) % w
        prof = np.sin(np.linspace(0, math.pi, L)) ** 0.5
        col[np.ix_(ys, xs)] = col[np.ix_(ys, xs)] * (1 - (1 - dark) * prof[None, :, None])
        height[np.ix_(ys, xs)] -= 0.25 * prof[None, :]
    # black diamond scars around old branch stubs
    for _ in range(10):
        cy, cx = rng.integers(0, h), rng.integers(0, w)
        r = int(rng.uniform(20, 55))
        yy, xx = np.mgrid[-r:r, -r:r]
        m = (np.abs(yy) / r + np.abs(xx) / (r * 1.6)) < 1
        m = m & (rng.random(m.shape) > 0.15)
        ys = (cy + yy) % h
        xs = (cx + xx) % w
        col[ys[m], xs[m]] = col[ys[m], xs[m]] * 0.12 + np.array([0.04, 0.035, 0.03])
        height[ys[m], xs[m]] -= 0.35
    # peeling horizontal bands
    for _ in range(25):
        y = rng.integers(0, h)
        t = int(rng.uniform(2, 6))
        x = rng.integers(0, w)
        L = int(rng.uniform(60, 300))
        ys = np.arange(y, y + t) % h
        xs = np.arange(x, x + L) % w
        col[np.ix_(ys, xs)] *= np.array([0.92, 0.85, 0.75])
        height[np.ix_(ys, xs)] += 0.15
    os.makedirs(out_dir, exist_ok=True)
    srgb = util.lin_to_srgb(np.clip(col, 0, 1) ** 2.2) if False else np.clip(col, 0, 1)
    c = util.save_np(srgb[::-1], os.path.join(out_dir, 'bark_c.jpg'), quality=88)
    gy, gx = np.gradient(height)
    nv = np.stack([-gx * 6, -gy * 6, np.ones_like(gx)], -1)
    nv /= np.linalg.norm(nv, axis=2, keepdims=True)
    n = util.save_np((nv * 0.5 + 0.5)[::-1], os.path.join(out_dir, 'bark_n.jpg'), quality=90)
    return c, n
