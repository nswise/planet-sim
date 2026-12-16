"""Foliage card textures: builds small twigs in Blender (photographed CC0 leaves from
ambientCG, or modelled needles, palm fronds and acacia pinnae) and renders them from
above into an atlas: colour+alpha PNG and a tangent-space normal map.

A card's texture cell has the twig's base at the middle of its bottom edge; the twig
grows towards the top of the cell (+V). Each cell's world size (metres) is returned."""
import bpy, os, math
import numpy as np
from . import util
from .util import _sock

V3 = lambda *a: np.array(a, np.float64)


def _norm(v):
    return v / (np.linalg.norm(v) + 1e-12)


def _rot(v, axis, ang):
    """Rodrigues rotation of v about unit axis."""
    axis = _norm(axis)
    c, s = math.cos(ang), math.sin(ang)
    return v * c + np.cross(axis, v) * s + axis * np.dot(axis, v) * (1 - c)


# ------------------------------------------------------------------ leaf cut-outs

_leaf_cache = {}


def leafset(aid, stem_hint=(0, -1)):
    """Prepare an ambientCG LeafSet: RGBA colour file and the list of single leaves
    found in it (centre, unit axis stem->tip, length, width, all in pixels)."""
    if aid in _leaf_cache:
        return _leaf_cache[aid]
    src = os.path.join(util.SOURCES, 'ambientcg', aid)
    files = os.listdir(src)
    f = lambda k: os.path.join(src, next(x for x in files if k in x))
    col = util.load_np(f('_Color'))
    op = util.load_np(f('_Opacity'))[..., 0]
    h, w = op.shape
    rgba = col.copy()
    rgba[..., 3] = op
    rgba = util.dilate(rgba, iters=12)
    rgba_path = os.path.join(util.WORK, aid + '_rgba.png')
    util.save_np(rgba, rgba_path)
    nrm_path = f('_NormalGL')
    # find leaves: label connected components at 1/4 resolution
    F = 4
    small = util.downsample(op[..., None], F)[..., 0] > 0.5
    sh, sw = small.shape
    lab = -np.ones((sh, sw), np.int32)
    comps = []
    for y in range(sh):
        for x in range(sw):
            if small[y, x] and lab[y, x] < 0:
                stack = [(y, x)]
                lab[y, x] = len(comps)
                pix = []
                while stack:
                    cy, cx = stack.pop()
                    pix.append((cy, cx))
                    for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                        if 0 <= ny < sh and 0 <= nx < sw and small[ny, nx] and lab[ny, nx] < 0:
                            lab[ny, nx] = len(comps)
                            stack.append((ny, nx))
                comps.append(np.array(pix, np.float64))
    big = max(len(c) for c in comps)
    hint = _norm(np.array([stem_hint[0], stem_hint[1]], np.float64))
    leaves = []
    for c in comps:
        if len(c) < 0.25 * big:
            continue
        p = c[:, ::-1] * F + F / 2  # (x, y) pixels
        ctr = p.mean(0)
        cov = np.cov((p - ctr).T)
        ev, evec = np.linalg.eigh(cov)
        ax = evec[:, 1]
        if np.dot(ax, -hint) < 0:
            ax = -ax
        perp = np.array([-ax[1], ax[0]])
        t = (p - ctr) @ ax
        s = (p - ctr) @ perp
        L = t.max() - t.min() + 2 * F
        W = s.max() - s.min() + 2 * F
        if W / L < 0.12:
            continue
        ctr = ctr + ax * (t.max() + t.min()) / 2 + perp * (s.max() + s.min()) / 2
        # mean linear colour of this leaf (for tinting)
        leaves.append(dict(ctr=ctr, ax=ax, perp=perp, L=L, W=W))
    m = op > 0.5
    mean_lin = util.srgb_to_lin(col[..., :3][m]).mean(0)
    res = dict(rgba=rgba_path, normal=nrm_path, size=(w, h), leaves=leaves, mean_lin=mean_lin)
    util.log('leafset', aid, len(leaves), 'leaves; mean', np.round(util.lin_to_srgb(mean_lin) * 255))
    _leaf_cache[aid] = res
    return res


# ------------------------------------------------------------------ geometry builders (card space)
# Card space: twig base at origin, twig grows along +Y, camera looks down -Z from +Z.

class Geo:
    """Accumulates ribbons/quads/tubes into flat arrays (one mesh per material)."""

    def __init__(self):
        self.v, self.f, self.uv, self.col = [], [], [], []

    def quad_strip(self, rows, uvs=None, cols=None):
        """rows: list of (k,3) point rows (same k); makes a grid of quads."""
        base = len(self.v)
        nr, k = len(rows), len(rows[0])
        for i, r in enumerate(rows):
            for j, p in enumerate(r):
                self.v.append(p)
                self.uv.append(uvs[i][j] if uvs is not None else (j / max(k - 1, 1), i / max(nr - 1, 1)))
                self.col.append(cols[i][j] if cols is not None else (1, 1, 1))
        for i in range(nr - 1):
            for j in range(k - 1):
                a = base + i * k + j
                self.f.append((a, a + 1, a + k + 1, a + k))

    def ribbon(self, pts, widths, normal, col, col_tip=None):
        """Flat ribbon along pts, facing `normal` (approx.)."""
        rows, cols = [], []
        n = len(pts)
        for i, p in enumerate(pts):
            d = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
            side = _norm(np.cross(d, normal)) * widths[i] * 0.5
            rows.append([p - side, p + side])
            c = col if col_tip is None else tuple(np.array(col) * (1 - i / (n - 1)) + np.array(col_tip) * (i / (n - 1)))
            cols.append([c, c])
        self.quad_strip(rows, cols=cols)

    def tube(self, pts, radii, col, sides=5):
        n = len(pts)
        rows, cols = [], []
        ref = V3(0, 0, 1)
        for i, p in enumerate(pts):
            d = _norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
            a = _norm(np.cross(d, ref))
            if np.linalg.norm(a) < 1e-6:
                a = _norm(np.cross(d, V3(1, 0, 0)))
            b = np.cross(d, a)
            ring = [p + (a * math.cos(2 * math.pi * j / sides) + b * math.sin(2 * math.pi * j / sides)) * radii[i]
                    for j in range(sides + 1)]
            rows.append(ring)
            cols.append([col] * (sides + 1))
        self.quad_strip(rows, cols=cols)

    def mesh(self, name, mat):
        me = util.make_mesh(name, np.array(self.v), self.f, uvs=np.array(self.uv),
                            colors=np.array(self.col, np.float32), materials=[mat])
        return util.link_object(name, me)


def _curve(p0, d0, length, nseg, bend, rng, wander=0.08):
    """A gently curving polyline from p0 heading d0; bend = vector added per unit length."""
    pts = [p0.copy()]
    d = _norm(d0.copy())
    step = length / nseg
    for i in range(nseg):
        d = _norm(d + bend * step + rng.normal(0, wander, 3) * V3(1, 1, 0.3) * step / max(length, 1e-3) * 3)
        pts.append(pts[-1] + d * step)
    return np.array(pts)


def _along(pts, t):
    """point and tangent at fraction t of a polyline."""
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    x = t * cum[-1]
    i = min(np.searchsorted(cum, x, side='right') - 1, len(seg) - 1)
    f = (x - cum[i]) / max(seg[i], 1e-9)
    return pts[i] + (pts[i + 1] - pts[i]) * f, _norm(pts[i + 1] - pts[i]), cum[-1]


# ------------------------------------------------------------------ broadleaf clusters

def broad_cluster(rng, P, ls):
    """Twig with photographed leaves. Returns (leaf Geo with UVs, twig Geo)."""
    leaves = ls['leaves']
    iw, ih = ls['size']
    G = Geo()
    T = Geo()
    twig_col = tuple(util.srgb_to_lin(util.hexrgb(P.get('twig_col', 0x5a4a3a))))
    Lt = P['twig_len'] * rng.uniform(0.85, 1.1)
    main = _curve(V3(0, 0, 0), V3(rng.uniform(-0.12, 0.12), 1, 0), Lt, 8, V3(0, 0, -P.get('droop', 0.0)), rng)
    twigs = [(main, 1.0)]
    nside = P.get('side_twigs', 3)
    for k in range(nside):
        t = 0.08 + 0.68 * (k + rng.uniform(0.1, 0.85)) / max(nside, 1)
        p, d, _ = _along(main, min(t, 0.85))
        side = 1 if k % 2 == 0 else -1
        dd = _rot(d, V3(0, 0, 1), side * math.radians(rng.uniform(28, 56)))
        sl = Lt * rng.uniform(0.36, 0.60) * (1 - t * 0.42)
        s1 = _curve(p, dd, sl, 5, V3(0, 0, -P.get('droop', 0.0)), rng)
        twigs.append((s1, 0.65))
        # secondary branchlets fill out the bough into a real leafy cluster
        if sl > 0.22 and P.get('sub_twigs', True):
            for k2 in range(2):
                t2 = 0.28 + 0.36 * k2 + rng.uniform(-0.05, 0.05)
                p2, d2, _ = _along(s1, t2)
                sd2 = 1 if (k2 + k) % 2 == 0 else -1
                dd2 = _rot(d2, V3(0, 0, 1), sd2 * math.radians(rng.uniform(30, 52)))
                twigs.append((_curve(p2, dd2, sl * rng.uniform(0.38, 0.55), 3, V3(0, 0, -P.get('droop', 0.0)), rng), 0.42))
    r0 = P.get('twig_r', 0.004)
    for pts, w in twigs:
        n = len(pts)
        T.tube(pts, [r0 * w * (1 - 0.7 * i / (n - 1)) for i in range(n)], twig_col, sides=5)

    def add_leaf(base, d, length):
        lf = leaves[rng.integers(len(leaves))]
        aspect = lf['W'] / lf['L']
        width = length * aspect
        nrm = V3(0, 0, 1)
        # lift out of the card plane and roll about the midrib
        d = _norm(d + V3(0, 0, rng.normal(0, P.get('lift', 0.25))))
        side = _norm(np.cross(d, nrm))
        nrm = _norm(np.cross(side, d))
        roll = rng.normal(0, math.radians(P.get('roll', 30)))
        side = _rot(side, d, roll)
        nrm = _rot(nrm, d, roll)
        fold = math.radians(P.get('fold', 12))
        mirror = rng.random() < 0.5
        rows, uvs = [], []
        for t in (0.0, 0.5, 1.0):
            # leaf droops a bit towards its tip
            sag = -nrm * (t * t) * length * P.get('leaf_sag', 0.12)
            c = base + d * length * t + sag
            row, urow = [], []
            for s in (-0.5, 0.0, 0.5):
                lift = abs(s) * 2 * math.sin(fold) * width * 0.5
                p = c + side * s * width * math.cos(fold) + nrm * lift
                row.append(p)
                ss = -s if mirror else s
                px = lf['ctr'] + lf['ax'] * (t - 0.5) * lf['L'] + lf['perp'] * ss * lf['W']
                urow.append((px[0] / iw, px[1] / ih))
            rows.append(row)
            uvs.append(urow)
        var = rng.normal(1.0, P.get('var', 0.1))
        hue = rng.normal(0, 0.04)
        col = (var * (1 + hue), var, var * (1 - hue))
        G.quad_strip(rows, uvs=uvs, cols=[[col] * 3] * 3)

    ll = P['leaf_len']
    arr = P.get('arrange', 'alternate')
    double_alt = P.get('dense_leaves', True) and arr == 'alternate'
    for ti, (pts, w) in enumerate(twigs):
        n_nodes = max(3, int(P.get('leaves_per_twig', 8) * (1.0 if ti == 0 else (0.72 if w > 0.5 else 0.5))))
        for k in range(n_nodes):
            if arr == 'rosette':
                t = 1 - (k / n_nodes) * P.get('rosette_span', 0.3)
            else:
                t = 0.08 + 0.90 * (k + rng.uniform(0, 0.45)) / n_nodes
            p, d, _ = _along(pts, min(t, 1.0))
            if arr in ('opposite', 'rosette', 'palmate'):
                sides = [1, -1]
            elif double_alt:
                sides = [1, -1]
            else:
                sides = [1 if k % 2 == 0 else -1]
            for sd in sides:
                if arr == 'palmate':
                    # petiole then 5-7 leaflets fanned out
                    pd = _rot(d, V3(0, 0, 1), sd * math.radians(rng.uniform(30, 60)))
                    tip = p + pd * ll * 0.6
                    T.tube([p, tip], [r0 * 0.3, r0 * 0.25], twig_col, sides=3)
                    nl = rng.integers(5, 8)
                    for j in range(nl):
                        a = math.radians(-75 + 150 * j / (nl - 1))
                        add_leaf(tip, _rot(pd, V3(0, 0, 1), a), ll * (1 - 0.4 * abs(a) / 1.3) * rng.uniform(0.85, 1.1))
                    continue
                ang = math.radians(P.get('leaf_angle', 50) + rng.normal(0, 14))
                if arr == 'rosette':
                    ang = math.radians(rng.uniform(20, 85))
                dd = _rot(d, V3(0, 0, 1), sd * ang)
                add_leaf(p + dd * ll * 0.04, dd, ll * rng.uniform(0.85, 1.2) * (1 - 0.2 * (1 - t) * (arr == 'alternate')))
        # terminal cluster of 3 leaves
        p, d, _ = _along(pts, 1.0)
        for ta in (-0.45, 0.0, 0.45):
            add_leaf(p, _rot(d, V3(0, 0, 1), ta), ll * rng.uniform(0.82, 1.1))
    return G, T


# ------------------------------------------------------------------ conifer sprays

def conifer_spray(rng, P):
    """Needle spray. style: brush (spruce), flat (fir), pine, larch."""
    N = Geo()
    T = Geo()
    style = P['style']
    twig_col = tuple(util.srgb_to_lin(util.hexrgb(P.get('twig_col', 0x6a4a32))))
    base_col = util.srgb_to_lin(util.hexrgb(P['needle_col']))
    tip_col = util.srgb_to_lin(util.hexrgb(P.get('tip_col', P['needle_col'])))
    L = P['twig_len'] * rng.uniform(0.9, 1.08)
    main = _curve(V3(0, 0, 0), V3(rng.uniform(-0.1, 0.1), 1, 0), L, 10, V3(0, 0, 0), rng, wander=0.05)
    shoots = [(main, 0, 1.0)]
    # side shoots in pairs (first order), and second order on the bigger ones
    n1 = P.get('side', 6)
    for k in range(n1):
        t = 0.08 + 0.8 * k / n1 + rng.uniform(0, 0.05)
        p, d, _ = _along(main, t)
        for sd in (1, -1):
            if rng.random() < P.get('side_skip', 0.1):
                continue
            ang = math.radians(P.get('side_angle', 50) + rng.normal(0, 8))
            dd = _rot(d, V3(0, 0, 1), sd * ang)
            sl = L * (0.55 - 0.42 * t) * rng.uniform(0.8, 1.15)
            s1 = _curve(p, dd, sl, 6, V3(0, 0, 0), rng, wander=0.08)
            shoots.append((s1, 1, 0.6))
            if sl > 0.18 and P.get('second', True):
                for k2 in range(2):
                    t2 = 0.35 + 0.3 * k2
                    p2, d2, _ = _along(s1, t2)
                    dd2 = _rot(d2, V3(0, 0, 1), sd * math.radians(45))
                    shoots.append((_curve(p2, dd2, sl * 0.35, 4, V3(0, 0, 0), rng), 2, 0.4))
    r0 = P.get('twig_r', 0.004)
    nl = P['needle_len']
    nw = P.get('needle_w', 0.0016)
    for pts, order, w in shoots:
        n = len(pts)
        T.tube(pts, [r0 * w * (1 - 0.6 * i / (n - 1)) for i in range(n)], twig_col, sides=4)
        _, _, slen = _along(pts, 1)
        if style == 'larch':
            # spur shoots with rosettes of needles, plus a few single needles at the shoot tip
            nsp = max(2, int(slen / P.get('spur_gap', 0.018)))
            for k in range(nsp):
                t = 0.08 + 0.9 * k / nsp
                p, d, _ = _along(pts, t)
                sd = 1 if k % 2 else -1
                sax = _norm(_rot(d, V3(0, 0, 1), sd * math.radians(70)) + V3(0, 0, 0.5))
                spur = p + sax * 0.004
                for j in range(P.get('rosette', 22)):
                    a = rng.uniform(0, 2 * math.pi)
                    cone = math.radians(rng.uniform(25, 75))
                    perp = _norm(np.cross(sax, V3(0.3, 0.2, 1)))
                    nd = _rot(_rot(sax, perp, cone), sax, a)
                    ln = nl * rng.uniform(0.7, 1.1)
                    pp = np.array([spur, spur + nd * ln * 0.5 + V3(0, 0, -0.002), spur + nd * ln])
                    v = rng.normal(1, 0.08)
                    N.ribbon(pp, [nw, nw * 0.9, nw * 0.3], V3(0, 0, 1), tuple(base_col * v), tuple(tip_col * v))
            continue
        gap = P.get('needle_gap', 0.003)
        count = int(slen / gap)
        start = P.get('bare', 0.0)
        for k in range(count):
            t = start + (1 - start) * (k + rng.random()) / count
            p, d, _ = _along(pts, t)
            if style == 'pine':
                # needle pairs, forward-pointing, all round
                for _j in range(2):
                    az = rng.uniform(0, 2 * math.pi)
                    ang = math.radians(rng.uniform(25, 60))
                    perp = _norm(np.cross(d, V3(0, 0, 1)))
                    nd = _rot(_rot(d, perp, ang), d, az)
                    ln = nl * rng.uniform(0.8, 1.1) * (0.75 + 0.25 * t)
                    bend = V3(0, 0, -0.15) * ln + np.cross(nd, d) * rng.normal(0, 0.1) * ln
                    pp = np.array([p, p + nd * ln * 0.5 + bend * 0.5, p + nd * ln + bend])
                    v = rng.normal(1, 0.08)
                    N.ribbon(pp, [nw, nw, nw * 0.3], V3(0, 0, 1), tuple(base_col * v), tuple(tip_col * v))
                continue
            az = k * 2.39996 + rng.normal(0, 0.3)  # golden angle round the shoot
            if style == 'flat':
                # two-ranked: needles spread left/right in the plane, shorter ones on top
                sd = 1 if k % 2 else -1
                top = rng.random() < 0.3
                ang = math.radians(rng.uniform(55, 85) if not top else rng.uniform(20, 45))
                nd = _rot(d, V3(0, 0, 1), sd * ang)
                nd = _norm(nd + V3(0, 0, 0.35 if top else rng.uniform(-0.05, 0.15)))
                ln = nl * rng.uniform(0.75, 1.05) * (0.6 if top else 1.0)
            else:  # brush (spruce): all round, pointing forward
                ang = math.radians(rng.uniform(40, 70))
                perp = _norm(np.cross(d, V3(0, 0, 1)))
                nd = _rot(_rot(d, perp, ang), d, az)
                # more needles on top (spruce shoots are denser above)
                if nd[2] < -0.3 and rng.random() < 0.5:
                    nd = _norm(nd * V3(1, 1, -1))
                ln = nl * rng.uniform(0.8, 1.1)
            pp = np.array([p, p + nd * ln * 0.55, p + nd * ln])
            tipness = t ** 3 if order == 0 else t ** 2
            v = rng.normal(1, 0.07)
            c0 = base_col * v
            c1 = (base_col * (1 - tipness) + tip_col * tipness) * v
            N.ribbon(pp, [nw, nw, nw * 0.4], _norm(V3(0, 0, 1) + nd * 0.0), tuple(c0), tuple(c1))
    return N, T


# ------------------------------------------------------------------ palm fronds and acacia

def palm_frond(rng, P, dead=False):
    N = Geo()
    T = Geo()
    L = P['frond_len']
    pinna = P['pinna_len']
    rach_col = util.srgb_to_lin(util.hexrgb(0x8a7a52 if not dead else 0x7a6040))
    col = util.srgb_to_lin(util.hexrgb(P['leaf_col'] if not dead else 0x8a6c42))
    tipc = col * (1.08 if not dead else 0.9)
    rach = _curve(V3(0, 0, 0), V3(0, 1, 0), L, 16, V3(0, 0, 0), rng, wander=0.02)
    T.tube(rach, [0.03 * (1 - 0.85 * i / 16) for i in range(17)], tuple(rach_col), sides=5)
    gap = P.get('pinna_gap', 0.035)
    n = int(L * 0.85 / gap)
    for k in range(n):
        t = 0.15 + 0.85 * k / n
        p, d, _ = _along(rach, t)
        prof = math.sin(math.pi * (0.08 + 0.9 * t)) ** 0.6
        for sd in (1, -1):
            if dead and rng.random() < 0.3:
                continue
            ang = math.radians(P.get('pinna_angle', 60) + rng.normal(0, 4))
            nd = _rot(d, V3(0, 0, 1), sd * ang)
            ln = pinna * prof * rng.uniform(0.9, 1.05) * (0.85 if dead else 1)
            # pinnae droop at the tip (seen from above they shorten), V-shaped about the rachis
            droop = P.get('pinna_droop', 0.3) * (1.6 if dead else 1)
            pts = []
            for j in range(4):
                s = j / 3
                pts.append(p + nd * ln * s + V3(0, 0, -droop * ln * s * s) + d * ln * 0.12 * s * s)
            w = P.get('pinna_w', 0.035)
            v = rng.normal(1, 0.06)
            N.ribbon(np.array(pts), [w * 0.4, w, w * 0.8, w * 0.1], _norm(V3(0, 0, 1) + nd * -0.3 * sd * 0),
                     tuple(col * v), tuple(tipc * v))
    return N, T


def acacia_spray(rng, P):
    N = Geo()
    T = Geo()
    col = util.srgb_to_lin(util.hexrgb(P['leaf_col']))
    twig_col = tuple(util.srgb_to_lin(util.hexrgb(0x5a4434)))
    thorn_col = tuple(util.srgb_to_lin(util.hexrgb(0xd8d0c0)))
    L = P['twig_len'] * rng.uniform(0.85, 1.1)
    # zig-zag twig
    pts = [V3(0, 0, 0)]
    d = V3(0, 1, 0)
    nn = 9
    for k in range(nn):
        d = _norm(_rot(V3(0, 1, 0), V3(0, 0, 1), math.radians(18 if k % 2 else -18)) + rng.normal(0, 0.1, 3) * V3(1, 1, 0))
        pts.append(pts[-1] + d * L / nn)
    pts = np.array(pts)
    twigs = [pts]
    for k in range(3):
        p = pts[2 + 2 * k]
        sd = 1 if k % 2 else -1
        dd = _rot(V3(0, 1, 0), V3(0, 0, 1), sd * math.radians(rng.uniform(40, 65)))
        twigs.append(_curve(p, dd, L * rng.uniform(0.3, 0.5), 4, V3(0, 0, 0), rng))
    for tw in twigs:
        n = len(tw)
        T.tube(tw, [0.004 * (1 - 0.6 * i / (n - 1)) for i in range(n)], twig_col, sides=4)
        for i in range(1, n):
            p = tw[i]
            dseg = _norm(tw[i] - tw[i - 1])
            # pair of straight white thorns
            for sd in (1, -1):
                td = _rot(dseg, V3(0, 0, 1), sd * math.radians(70))
                T.tube(np.array([p, p + td * 0.025]), [0.0012, 0.0002], thorn_col, sides=3)
            # cluster of bipinnate leaves on a short shoot
            for j in range(rng.integers(2, 5)):
                ld = _rot(dseg, V3(0, 0, 1), rng.uniform(-2.2, 2.2))
                ll = P.get('leaf_len', 0.035) * rng.uniform(0.7, 1.2)
                npairs = 4
                for q in range(npairs):
                    pp = p + ld * ll * (0.2 + 0.8 * q / npairs)
                    for sd in (1, -1):
                        pd = _rot(ld, V3(0, 0, 1), sd * math.radians(65))
                        pl = ll * 0.45
                        rib = np.array([pp, pp + pd * pl * 0.5, pp + pd * pl])
                        v = rng.normal(1, 0.08)
                        N.ribbon(rib, [0.004, 0.0045, 0.002], V3(0, 0, 1), tuple(col * v), tuple(col * v * 1.05))
    return N, T


# ------------------------------------------------------------------ materials for the card renders

def _leaf_mats(ls, tint):
    """albedo & normal materials for photographed leaves; colour = texture * tint * vertex 'Col'."""
    res = []
    for mode in ('albedo', 'normal'):
        m = bpy.data.materials.new('leaf_' + mode)
        m.use_nodes = True
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        L = nt.links.new
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = util.image(ls['rgba'])
        tex.interpolation = 'Cubic'
        rnd = nt.nodes.new('ShaderNodeMath')
        rnd.operation = 'GREATER_THAN'
        rnd.inputs[1].default_value = 0.5
        L(tex.outputs['Alpha'], rnd.inputs[0])
        em = nt.nodes.new('ShaderNodeEmission')
        if mode == 'albedo':
            k = nt.nodes.new('ShaderNodeRGB')
            k.outputs[0].default_value = (*tint, 1)
            at = nt.nodes.new('ShaderNodeAttribute')
            at.attribute_name = 'Col'
            m1 = nt.nodes.new('ShaderNodeMix')
            m1.data_type = 'RGBA'
            m1.blend_type = 'MULTIPLY'
            m1.inputs['Factor'].default_value = 1
            L(tex.outputs['Color'], _sock(m1, 'A', 'RGBA'))
            L(k.outputs[0], _sock(m1, 'B', 'RGBA'))
            m2 = nt.nodes.new('ShaderNodeMix')
            m2.data_type = 'RGBA'
            m2.blend_type = 'MULTIPLY'
            m2.inputs['Factor'].default_value = 1
            L(_sock(m1, 'Result', 'RGBA', out=True), _sock(m2, 'A', 'RGBA'))
            L(at.outputs['Color'], _sock(m2, 'B', 'RGBA'))
            L(_sock(m2, 'Result', 'RGBA', out=True), em.inputs['Color'])
        else:
            _normal_into(nt, em, ls['normal'])
        tp = nt.nodes.new('ShaderNodeBsdfTransparent')
        mix = nt.nodes.new('ShaderNodeMixShader')
        L(rnd.outputs[0], mix.inputs[0])
        L(tp.outputs[0], mix.inputs[1])
        L(em.outputs[0], mix.inputs[2])
        L(mix.outputs[0], out.inputs['Surface'])
        res.append(m)
    return res


def _normal_into(nt, em, normal_path=None):
    L = nt.links.new
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    nsock = geo.outputs['Normal']
    if normal_path:
        nti = nt.nodes.new('ShaderNodeTexImage')
        nti.image = util.image(normal_path, non_color=True)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        L(nti.outputs['Color'], nm.inputs['Color'])
        nsock = nm.outputs['Normal']
    neg = nt.nodes.new('ShaderNodeVectorMath')
    neg.operation = 'SCALE'
    neg.inputs['Scale'].default_value = -1
    L(nsock, neg.inputs[0])
    mixv = nt.nodes.new('ShaderNodeMix')
    mixv.data_type = 'VECTOR'
    L(geo.outputs['Backfacing'], mixv.inputs['Factor'])
    L(nsock, _sock(mixv, 'A', 'VECTOR'))
    L(neg.outputs[0], _sock(mixv, 'B', 'VECTOR'))
    vt = nt.nodes.new('ShaderNodeVectorTransform')
    vt.vector_type = 'NORMAL'
    vt.convert_from = 'WORLD'
    vt.convert_to = 'CAMERA'
    L(_sock(mixv, 'Result', 'VECTOR', out=True), vt.inputs[0])
    mad = nt.nodes.new('ShaderNodeVectorMath')
    mad.operation = 'MULTIPLY_ADD'
    mad.inputs[1].default_value = (0.5, 0.5, -0.5)
    mad.inputs[2].default_value = (0.5, 0.5, 0.5)
    L(vt.outputs[0], mad.inputs[0])
    L(mad.outputs[0], em.inputs['Color'])


def _attr_mats(name):
    """albedo & normal materials using the vertex colour attribute 'Col' (needles, twigs)."""
    res = []
    for mode in ('albedo', 'normal'):
        m = bpy.data.materials.new(name + '_' + mode)
        m.use_nodes = True
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        em = nt.nodes.new('ShaderNodeEmission')
        if mode == 'albedo':
            at = nt.nodes.new('ShaderNodeAttribute')
            at.attribute_name = 'Col'
            nt.links.new(at.outputs['Color'], em.inputs['Color'])
        else:
            _normal_into(nt, em)
        nt.links.new(em.outputs[0], out.inputs['Surface'])
        res.append(m)
    return res


# ------------------------------------------------------------------ atlas

def _clear_objects():
    for o in list(bpy.data.objects):
        if o.type != 'CAMERA':
            bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


def _extent(objs):
    xs, ys = [], []
    for o in objs:
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        xs.append(np.abs(co[:, 0]).max())
        ys.append(co[:, 1].max())
    return max(xs), max(ys)


def bake_atlas(name, spec, out_dir, seed=1):
    """spec: dict with 'kind' (broad|needle|palm|acacia), parameters, and 'cells':
    list of (x, y, w, h, variant) in atlas pixels (atlas is spec['atlas'] px square).
    Returns metadata: list of cells with uv rect and world size."""
    util.reset()
    A = spec.get('atlas', 1024)
    SS = spec.get('supersample', 2)
    atlas_c = np.zeros((A, A, 4), np.float32)
    atlas_n = np.zeros((A, A, 4), np.float32)
    atlas_n[..., :3] = (0.5, 0.5, 1.0)
    kind = spec['kind']
    P = spec['params']
    cam = util.ortho_camera('CardCam')
    if kind == 'broad':
        ls = leafset(spec['leafset'], spec.get('stem_hint', (0, -1)))
        target = util.srgb_to_lin(util.hexrgb(P['leaf_col']))
        tint = target / np.maximum(ls['mean_lin'], 1e-4)
        leaf_alb, leaf_nrm = _leaf_mats(ls, tuple(tint))
    gen_alb, gen_nrm = _attr_mats('gen')
    cells_meta = []
    for ci, cell in enumerate(spec['cells']):
        x, y, w, h = cell[:4]
        variant = cell[4] if len(cell) > 4 else 'normal'
        rng = np.random.default_rng(seed * 1000 + ci)
        _clear_objects()
        if kind == 'broad':
            PP = dict(P)
            PP.update(spec.get('variants', {}).get(variant, {}))
            G, T = broad_cluster(rng, PP, ls)
            objs = [G.mesh('leaves', leaf_alb), T.mesh('twig', gen_alb)]
            mats = [(objs[0], leaf_alb, leaf_nrm), (objs[1], gen_alb, gen_nrm)]
        else:
            PP = dict(P)
            PP.update(spec.get('variants', {}).get(variant, {}))
            if kind == 'needle':
                N, T = conifer_spray(rng, PP)
            elif kind == 'palm':
                N, T = palm_frond(rng, PP, dead=(variant == 'dead'))
            else:
                N, T = acacia_spray(rng, PP)
            objs = [N.mesh('needles', gen_alb), T.mesh('twig', gen_alb)]
            mats = [(objs[0], gen_alb, gen_nrm), (objs[1], gen_alb, gen_nrm)]
        xm, ym = _extent(objs)
        aspect = w / h
        H = max(ym, 2 * xm / aspect) * 1.03
        W = H * aspect
        cam.data.ortho_scale = max(W, H)
        cam.location = (0, H / 2, 5)
        cam.rotation_euler = (0, 0, 0)
        util.cycles(samples=spec.get('samples', 24), res=(w * SS, h * SS), transparent=True)
        pc = util.render_to(os.path.join(util.WORK, f'{name}_c{ci}.png'))
        for o, ma, mn in mats:
            o.data.materials[0] = mn
        util.cycles(samples=spec.get('samples', 24), res=(w * SS, h * SS), transparent=True, raw=True)
        pn = util.render_to(os.path.join(util.WORK, f'{name}_n{ci}.png'))
        c = util.load_np(pc)
        n = util.load_np(pn)
        if SS > 1:
            # average colour weighted by coverage; alpha = coverage
            a = c[..., 3:4]
            cs = util.downsample(np.concatenate([c[..., :3] * a, a], 2), SS)
            ns = util.downsample(np.concatenate([n[..., :3] * a, a], 2), SS)
            al = cs[..., 3:4]
            c = np.concatenate([cs[..., :3] / np.maximum(al, 1e-5), al], 2)
            n = np.concatenate([ns[..., :3] / np.maximum(al, 1e-5), al], 2)
        lo, hi = spec.get('alpha_boost', (0.0, 1.0))
        a = np.clip((c[..., 3] - lo) / (hi - lo), 0, 1)
        c[..., 3] = a
        n[..., 3] = a
        # renormalise the normals
        nv = n[..., :3] * 2 - 1
        nv /= np.linalg.norm(nv, axis=2, keepdims=True) + 1e-6
        n[..., :3] = nv * 0.5 + 0.5
        # rows bottom-up: cell y is measured from the bottom of the atlas
        atlas_c[y:y + h, x:x + w] = c
        atlas_n[y:y + h, x:x + w] = n
        cells_meta.append(dict(uv=[x / A, y / A, (x + w) / A, (y + h) / A], size=[W, H], variant=variant))
        util.log(name, 'cell', ci, variant, 'size %.2f x %.2f m' % (W, H))
    atlas_c = util.dilate(atlas_c, iters=32)
    nn = util.dilate(atlas_n, iters=32)
    nn[..., 3] = 1
    os.makedirs(out_dir, exist_ok=True)
    cp = util.save_np(atlas_c, os.path.join(out_dir, name + '_leaf_c.png'))
    npth = util.save_np(nn[..., :3], os.path.join(out_dir, name + '_leaf_n.jpg'), quality=92)
    return dict(color=cp, normal=npth, cells=cells_meta)
