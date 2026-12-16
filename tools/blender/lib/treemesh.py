"""Tree skeleton -> meshes (LOD0 detailed, LOD1 light), with
  - bark tubes (root flare, buttress fins, UVs tiling the bark photo),
  - folded foliage cards (or palm fronds) using the species' card atlas,
  - COLOR_0 = ambient occlusion (darker inside the crown and under it),
  - TEXCOORD_1 ('Sway') = (flexibility 0 trunk..1 twig tip, phase 0..1) for wind in the engine,
  - foliage normals bent outward from the crown so crowns light softly like a volume."""
import math
import numpy as np
from .treegen import norm, rot, UP

BARK, LEAF = 0, 1


class Acc:
    def __init__(self):
        self.v, self.n, self.uv, self.uv2, self.col, self.f, self.mi = [], [], [], [], [], [], []
        self.nv = 0

    def add(self, V, N, UV, UV2, faces, mat, col=None):
        V = np.asarray(V, np.float32)
        self.v.append(V)
        self.n.append(np.asarray(N, np.float32))
        self.uv.append(np.asarray(UV, np.float32))
        self.uv2.append(np.asarray(UV2, np.float32))
        self.col.append(np.ones((len(V), 3), np.float32) if col is None else np.asarray(col, np.float32))
        for f in faces:
            self.f.append(tuple(i + self.nv for i in f))
            self.mi.append(mat)
        self.nv += len(V)

    def arrays(self):
        cat = lambda L, k: np.concatenate(L) if L else np.zeros((0, k), np.float32)
        return cat(self.v, 3), cat(self.n, 3), cat(self.uv, 2), cat(self.uv2, 2), cat(self.col, 3), self.f, self.mi

    def tris(self):
        return sum(len(f) - 2 for f in self.f)


# ------------------------------------------------------------------ bark

def _simplify(pts, rad, ang_tol, max_len):
    keep = [0]
    for i in range(1, len(pts) - 1):
        a = pts[i] - pts[keep[-1]]
        b = pts[i + 1] - pts[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        if la < 1e-6:
            continue
        ang = math.degrees(math.acos(max(-1, min(1, np.dot(a, b) / (la * lb + 1e-12)))))
        if ang > ang_tol or la > max_len:
            keep.append(i)
    keep.append(len(pts) - 1)
    return pts[keep], rad[keep]


def _sides(r, lod, trunk_sides):
    if lod == 0:
        return trunk_sides if r > 0.2 else 9 if r > 0.1 else 7 if r > 0.05 else 5 if r > 0.022 else 4 if r > 0.012 else 3
    return max(5, trunk_sides // 2) if r > 0.2 else 5 if r > 0.08 else 4 if r > 0.04 else 3


def tube(acc, pts, rad, sides, tile, flex_fn, phase, lobes=None, close_tip=True, rng=None):
    """Generalised cylinder along pts. lobes(z, theta) -> radius multiplier (flare, buttresses)."""
    n = len(pts)
    if n < 2:
        return
    tang = np.array([norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]) for i in range(n)])
    # parallel transport frame
    ref = np.array([1.0, 0, 0]) if abs(tang[0][2]) > 0.9 else np.array([0, 0, 1.0])
    a = norm(np.cross(tang[0], ref))
    frames = []
    for i in range(n):
        if i > 0:
            a = a - tang[i] * np.dot(a, tang[i])
            a = norm(a)
        b = np.cross(tang[i], a)
        frames.append((a, b))
    rep = max(1, int(round(2 * math.pi * rad[0] / tile)))
    seglen = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    V, N, UV, UV2 = [], [], [], []
    th = np.linspace(0, 2 * math.pi, sides + 1)
    tip = close_tip and rad[-1] < 0.05
    rows = n - 1 if tip else n
    for i in range(rows):
        a, b = frames[i]
        for j in range(sides + 1):
            t = th[j]
            dirv = a * math.cos(t) + b * math.sin(t)
            rr = rad[i]
            if lobes is not None:
                rr *= lobes(pts[i][2], t)
            V.append(pts[i] + dirv * rr)
            N.append(dirv)
            UV.append((j / sides * rep, seglen[i] / tile))
            UV2.append((flex_fn(pts[i]), phase))
    faces = []
    k = sides + 1
    for i in range(rows - 1):
        for j in range(sides):
            q = i * k + j
            faces.append((q, q + 1, q + k + 1, q + k))
    if tip:
        base = len(V)
        for j in range(sides):
            V.append(pts[-1])
            N.append(tang[-1])
            UV.append(((j + 0.5) / sides * rep, seglen[-1] / tile))
            UV2.append((flex_fn(pts[-1]), phase))
        q0 = (rows - 1) * k
        for j in range(sides):
            faces.append((q0 + j, q0 + j + 1, base + j))
    acc.add(V, N, UV, UV2, faces, BARK)


def wood(acc, tree, lod, r_min, tile, flex_fn, rng):
    P = tree.P
    trunk_sides = P.get('trunk_sides', 12)
    if lod == 1:
        trunk_sides = P.get('trunk_sides_lod1', max(6, trunk_sides // 2))
    nb = P.get('buttress', 0)
    bh = P.get('buttress_h', 2.5)
    phi = rng.uniform(0, 2 * math.pi)
    lobe_n = P.get('lobes', 5)
    lobe_a = P.get('lobe_amp', 0.18)

    def lobes(z, t):
        m = 1 + lobe_a * math.exp(-max(z, 0) / 0.8) * (0.5 + 0.5 * math.cos(lobe_n * (t - phi))) ** 2
        if nb:
            m += P.get('buttress_amp', 3.0) * math.exp(-max(z, 0) / bh) * (0.5 + 0.5 * math.cos(nb * (t - phi))) ** 10
        return m

    for bi, b in enumerate(tree.branches):
        if b.rad[0] < r_min:
            continue
        pts, rad = b.pts, b.rad
        # cut where the branch becomes thinner than r_min (keep one point past it as the tip)
        cut = len(rad)
        for i in range(len(rad)):
            if rad[i] < r_min * 0.6:
                cut = i + 1
                break
        pts, rad = pts[:cut], rad[:cut]
        if len(pts) < 2:
            continue
        if lod == 0:
            pts, rad = _simplify(pts, rad, 7, max(0.5, rad[0] * 6))
        else:
            pts, rad = _simplify(pts, rad, 22, max(1.5, rad[0] * 10))
        if b.kind == 'trunk' and lod == 0 and (nb or lobe_a):
            # extra rings near the ground for the flare/buttresses
            z = pts[:, 2]
            extra = []
            for i in range(len(pts) - 1):
                extra.append((pts[i], rad[i]))
                if z[i] < bh * 1.5 + 1:
                    for f in (0.33, 0.66):
                        extra.append((pts[i] * (1 - f) + pts[i + 1] * f, rad[i] * (1 - f) + rad[i + 1] * f))
            extra.append((pts[-1], rad[-1]))
            pts = np.array([e[0] for e in extra])
            rad = np.array([e[1] for e in extra])
        sides = trunk_sides if b.kind == 'trunk' else _sides(rad[0], lod, trunk_sides)
        tube(acc, pts, rad, sides, tile, flex_fn, (bi * 0.618) % 1,
             lobes=lobes if b.kind == 'trunk' else None, close_tip=b.kind != 'trunk' or True, rng=rng)


# ------------------------------------------------------------------ foliage

def cards(acc, tree, lod, cells, rng, keep=1.0, scale=1.0, fold=20.0):
    """Foliage cards. cells: list of dicts with uv [u0,v0,u1,v1], size [W,H], variant."""
    normal_cells = [i for i, c in enumerate(cells) if c['variant'] in ('normal', 'tip')] or list(range(len(cells)))
    pend_cells = [i for i, c in enumerate(cells) if c['variant'] == 'pendant'] or normal_cells
    blend = tree.P.get('normal_blend', 0.6)
    cc, cax = tree.crown_c, np.maximum(tree.crown_ax, 0.3)
    conifer = tree.P.get('engine') == 'conifer'
    f = math.radians(fold)
    for li, L in enumerate(tree.leaves):
        if 'frond' in L or 'nut' in L:
            continue
        if keep < 1 and rng.random() > keep:
            continue
        ci = L['cell']
        if ci == -1:
            ci = normal_cells[rng.integers(len(normal_cells))]
        elif ci == -2:
            ci = pend_cells[rng.integers(len(pend_cells))]
        c = cells[ci]
        u0, v0, u1, v1 = c['uv']
        W, H = c['size']
        h = L['size'] * scale
        w = W / H * h
        p, d, n = L['p'], L['d'], L['n']
        side = norm(np.cross(d, n))
        top = p + d * h
        if lod == 0:
            ew = side * w * 0.5 * math.cos(f)
            lift = n * w * 0.5 * math.sin(f)
            V = [p - ew + lift, p, p + ew + lift, top - ew + lift, top, top + ew + lift]
            UV = [(u0, v0), ((u0 + u1) / 2, v0), (u1, v0), (u0, v1), ((u0 + u1) / 2, v1), (u1, v1)]
            faces = [(0, 1, 4, 3), (1, 2, 5, 4)]
        else:
            ew = side * w * 0.5
            V = [p - ew, p + ew, top + ew, top - ew]
            UV = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            faces = [(0, 1, 2, 3)]
        V = np.array(V)
        # bent normals: card normal blended with the crown's outward direction
        if conifer:
            rad = V * np.array([1, 1, 0])
            out = norm(norm(rad + 1e-4) + np.array([0, 0, 0.45]))
        else:
            out = norm((V - cc) / cax)
        b = blend if not L.get('hang') else blend * 0.8
        N = norm(n[None, :] * (1 - b) + out * b)
        flexv = min(1.0, np.linalg.norm(p[:2]) / max(tree.crown_r, 0.5)) * 0.7 + 0.3
        UV2 = [(flexv, (li * 0.381) % 1)] * len(V)
        acc.add(V, N, UV, UV2, faces, LEAF)


def fronds(acc, tree, lod, cells, rng):
    green = [i for i, c in enumerate(cells) if c['variant'] != 'dead'] or [0]
    dead = [i for i, c in enumerate(cells) if c['variant'] == 'dead'] or green
    P = tree.P
    fold = math.radians(P.get('frond_fold', -30))
    nseg = 12 if lod == 0 else 5
    for li, L in enumerate(tree.leaves):
        if 'frond' not in L:
            continue
        ci = (dead if L['dead'] else green)[rng.integers(len(dead if L['dead'] else green))]
        c = cells[ci]
        u0, v0, u1, v1 = c['uv']
        Wc, Hc = c['size']
        w = Wc / Hc * L['L']
        d = L['d0'].copy()
        p = L['base'].copy()
        step = L['L'] / nseg
        side = norm(np.cross(d, UP))
        if np.linalg.norm(side) < 1e-6:
            side = np.array([1.0, 0, 0])
        V, N, UV, UV2 = [], [], [], []
        across = (-0.5, 0, 0.5) if lod == 0 else (-0.5, 0.5)
        for i in range(nseg + 1):
            s = i / nseg
            nrm = norm(np.cross(side, d))
            sd = rot(side, d, L['twist'] * s)
            # fronds sag more towards the tip; pinnae shorten near the tip in the texture already
            for a in across:
                e = sd * a * w * math.cos(fold) + nrm * abs(a) * w * math.sin(fold) * 2 * 0.5
                V.append(p + e)
                N.append(norm(nrm * 0.5 + norm(p + e - tree.crown_c) * 0.5))
                UV.append((u0 + (a + 0.5) * (u1 - u0), v0 + s * (v1 - v0)))
                UV2.append((0.4 + 0.6 * s, (li * 0.381) % 1))
            d = norm(d + np.array([0, 0, -L['sag'] * step / L['L'] * 2.2]))
            p = p + d * step
        k = len(across)
        faces = []
        for i in range(nseg):
            for j in range(k - 1):
                q = i * k + j
                faces.append((q, q + 1, q + k + 1, q + k))
        acc.add(V, N, UV, UV2, faces, LEAF)


# ------------------------------------------------------------------ ambient occlusion

def ambient_occlusion(acc, tree):
    V, Nn, UV, UV2, col, F, MI = acc.arrays()
    leaf_v = np.zeros(len(V), bool)
    for f, m in zip(F, MI):
        if m == LEAF:
            leaf_v[list(f)] = True
    pts = V[leaf_v]
    if len(pts) == 0:
        return
    # density grid of foliage, blurred: local density (sphere-ish) and the column above (sky occlusion)
    R = 0.28 * max(tree.crown_r, tree.crown_ax[2]) + 0.6
    cell = max(0.08, R / 4)
    lo_ = np.minimum(V.min(0), pts.min(0)) - cell
    hi_ = np.maximum(V.max(0), pts.max(0)) + cell
    dims = np.ceil((hi_ - lo_) / cell).astype(int) + 1
    D = np.zeros(dims, np.float32)
    ij = ((pts - lo_) / cell).astype(int)
    np.add.at(D, (ij[:, 0], ij[:, 1], ij[:, 2]), 1)

    def box(a, r, ax):
        c = np.cumsum(np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in range(3)]), axis=ax)
        n = a.shape[ax]
        sl1 = [slice(None)] * 3
        sl0 = [slice(None)] * 3
        sl1[ax] = slice(2 * r + 1, 2 * r + 1 + n)
        sl0[ax] = slice(0, n)
        return c[tuple(sl1)] - c[tuple(sl0)]

    r = 4
    S = box(box(box(D, r, 0), r, 1), r, 2)
    Cxy = box(box(D, 2, 0), 2, 1)
    Cup = np.flip(np.cumsum(np.flip(Cxy, 2), 2), 2)  # foliage above each cell
    vij = np.clip(((V - lo_) / cell).astype(int), 0, dims - 1)
    cs = S[vij[:, 0], vij[:, 1], vij[:, 2]]
    cc = Cup[vij[:, 0], vij[:, 1], np.minimum(vij[:, 2] + 1, dims[2] - 1)]
    ms = np.percentile(cs[leaf_v], 95) + 1
    mc = np.percentile(cc, 95) + 1
    ao = 0.6 * (1 - np.clip(cs / ms, 0, 1)) + 0.4 * (1 - np.clip(cc / mc, 0, 1))
    lo = tree.P.get('ao_min', 0.38)
    ao = lo + (1 - lo) * ao
    # lower crown a little darker, very top fully lit
    z = V[:, 2] / max(tree.H, 1)
    ao *= 0.88 + 0.12 * np.clip(z * 1.3, 0, 1)
    out = []
    i = 0
    for c in acc.col:
        out.append(np.repeat(ao[i:i + len(c), None], 3, 1).astype(np.float32))
        i += len(c)
    acc.col = out


# ------------------------------------------------------------------ build

def build(tree, cells, rng, lod, budget):
    """Returns an Acc with both materials. budget: dict wood=tris, leaf=tris."""
    P = tree.P
    tile = P.get('bark_tile', 1.2)
    H = tree.H
    R = max(tree.crown_r, 0.5)

    def flex_fn(p):
        rxy = math.hypot(p[0], p[1])
        return float(min(1.0, (rxy / R) ** 1.3 + 0.12 * (max(p[2], 0) / H) ** 2))

    leaf_acc = Acc()
    if P.get('engine') == 'palm':
        fronds(leaf_acc, tree, lod, cells, rng)
    else:
        n_cards = sum(1 for L in tree.leaves if 'frond' not in L and 'nut' not in L)
        per = 4 if lod == 0 else 2
        keep = min(1.0, budget['leaf'] / max(n_cards * per, 1))
        scale = 1.0 / math.sqrt(max(keep, 1e-3)) ** (0.85 if lod == 0 else 0.9)
        cards(leaf_acc, tree, lod, cells, np.random.default_rng(7 + lod), keep=keep, scale=min(scale, 2.4),
              fold=P.get('card_fold', 20))
    r_min = P.get('r_min', 0.012) if lod == 0 else P.get('r_min_lod1', 0.06)
    for _ in range(30):
        wacc = Acc()
        wood(wacc, tree, lod, r_min, tile, flex_fn, np.random.default_rng(3))
        if wacc.tris() <= budget['wood']:
            break
        r_min *= 1.2
    acc = Acc()
    for A in (wacc, leaf_acc):
        for k in range(len(A.v)):
            pass
    # merge
    acc.v, acc.n, acc.uv, acc.uv2, acc.col = wacc.v + leaf_acc.v, wacc.n + leaf_acc.n, wacc.uv + leaf_acc.uv, wacc.uv2 + leaf_acc.uv2, wacc.col + leaf_acc.col
    acc.f = list(wacc.f) + [tuple(i + wacc.nv for i in f) for f in leaf_acc.f]
    acc.mi = list(wacc.mi) + list(leaf_acc.mi)
    acc.nv = wacc.nv + leaf_acc.nv
    ambient_occlusion(acc, tree)
    acc.r_min = r_min
    return acc
