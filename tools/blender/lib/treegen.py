"""Tree skeletons: branches (polylines with radii) and foliage card placements.

Three growth engines:
  - conifer(): whorled excurrent trees (spruce, fir, pine, larch): a straight leader with
    whorls of branches whose length follows a crown profile; secondary shoots; needle-spray cards.
  - broadleaf(): space colonisation (Runions et al. 2007): attraction points fill a crown
    envelope, branches grow towards them; radii from the pipe model (da Vinci rule).
    Used for oak, beech, birch, maple, willow, poplar, emergent, acacia, baobab, mangrove, shrubs.
  - palm(): a single (curved) stem with a crown of arched fronds.

Growth form: P['form'] in {'forest', 'open'}: forest trees are tall and narrow with a high
crown base and dead stubs on a bare, self-pruned bole; open-grown trees are wide and low-branched.
All sizes in metres, Z up, origin at the base of the trunk (ground level)."""
import math
import numpy as np
from mathutils import kdtree

UP = np.array([0.0, 0.0, 1.0])


def norm(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def rot(v, axis, ang):
    axis = norm(axis)
    c, s = math.cos(ang), math.sin(ang)
    return v * c + np.cross(axis, v) * s + axis * np.dot(axis, v) * (1 - c)


class Branch:
    __slots__ = ('pts', 'rad', 'level', 'parent', 'kind', 'phase', 'flex0')

    def __init__(self, pts, rad, level, parent=-1, kind='wood'):
        self.pts = np.asarray(pts, np.float64)
        self.rad = np.asarray(rad, np.float64)
        self.level = level
        self.parent = parent
        self.kind = kind  # wood | trunk | root | dead
        self.phase = 0.0
        self.flex0 = 0.0


class Tree:
    def __init__(self, P):
        self.P = P
        self.branches = []
        self.leaves = []  # dicts: p, d (card up/V axis), n (card normal), size, cell
        self.H = P['H']
        self.crown_r = P.get('crown_r', 3.0)
        self.crown_c = np.array([0, 0, self.H * 0.7])
        self.crown_ax = np.array([self.crown_r, self.crown_r, self.H * 0.3])

    def add(self, b):
        self.branches.append(b)
        return len(self.branches) - 1

    def leaf(self, p, d, n, size, cell=-1, hang=False):
        self.leaves.append(dict(p=np.asarray(p, float), d=norm(np.asarray(d, float)), n=norm(np.asarray(n, float)),
                                size=size, cell=cell, hang=hang))


# ------------------------------------------------------------------ shared pieces

def trunk_radius_fn(P, H):
    """Radius of the stem at height z: taper with a root flare."""
    dbh = P['dbh']
    ex = P.get('taper', 0.75)
    flare = P.get('flare', 0.5)

    top = P.get('top_frac', 0.0)

    def raw(z):
        return max(max(1 - z / H, 0.0) ** ex, top) * (1 + flare * math.exp(-max(z, 0) / P.get('flare_h', 0.7)))

    k = dbh / 2 / raw(1.3)
    prof = P.get('trunk_profile')  # optional list of (z/H, multiplier) for bottle trunks

    def r(z):
        m = 1.0
        if prof:
            zs = [a for a, _ in prof]
            ms = [b for _, b in prof]
            m = float(np.interp(z / H, zs, ms))
        return max(k * raw(z) * m, P.get('tip_r', 0.01))

    return r


def stem_path(H, rng, lean=0.0, wander=0.02, nseg=24, z0=-0.4, curve=0.0, lean_az=None):
    """Points of a stem from below ground to height H."""
    az = rng.uniform(0, 2 * math.pi) if lean_az is None else lean_az
    ldir = np.array([math.cos(az), math.sin(az), 0])
    pts = []
    off = np.zeros(3)
    for i in range(nseg + 1):
        t = i / nseg
        z = z0 + (H - z0) * t
        off = off + rng.normal(0, wander, 3) * np.array([1, 1, 0]) * (H / nseg)
        p = np.array([0, 0, z]) + off * min(t * 4, 1) + ldir * (lean * z + curve * H * t * t)
        pts.append(p)
    return np.array(pts)


def dead_stubs(tree, trunk_idx, z_lo, z_hi, n, rng, r_trunk, length=(0.15, 0.9)):
    """Dead, broken-off lower branches on a self-pruned bole."""
    tp = tree.branches[trunk_idx].pts
    for _ in range(n):
        z = rng.uniform(z_lo, z_hi)
        i = np.searchsorted(tp[:, 2], z)
        i = min(max(i, 1), len(tp) - 1)
        base = tp[i - 1] + (tp[i] - tp[i - 1]) * ((z - tp[i - 1][2]) / max(tp[i][2] - tp[i - 1][2], 1e-6))
        az = rng.uniform(0, 2 * math.pi)
        d = norm(np.array([math.cos(az), math.sin(az), rng.uniform(-0.6, 0.2)]))
        L = rng.uniform(*length) * (0.5 + 0.5 * (z - z_lo) / max(z_hi - z_lo, 1e-3))
        r0 = min(0.012 + L * 0.03, r_trunk(z) * 0.3)
        pts = [base, base + d * L * 0.5 + np.array([0, 0, -0.04 * L]), base + d * L]
        tree.add(Branch(pts, [r0, r0 * 0.7, r0 * 0.4], 1, trunk_idx, 'dead'))


# ------------------------------------------------------------------ conifers

def conifer(P, rng):
    T = Tree(P)
    H = P['H']
    form = P['form']
    cb = P['crown_base'] * H
    R = P['crown_r']
    T.crown_r = R
    T.crown_c = np.array([0, 0, (cb + H) / 2])
    T.crown_ax = np.array([R, R, (H - cb) / 2])
    rfn = trunk_radius_fn(P, H)
    stem = stem_path(H, rng, lean=P.get('lean', 0.004) * rng.uniform(-1, 1), wander=P.get('wander', 0.01), nseg=30)
    trunk = T.add(Branch(stem, [rfn(p[2]) for p in stem], 0, -1, 'trunk'))
    style = P['style']
    if form == 'forest':
        dead_stubs(T, trunk, 1.5, cb, int(P.get('stubs', 30)), rng, rfn)

    def profile(t):  # t=0 top .. 1 crown base; returns branch length / R
        sh = P.get('profile', 'cone')
        if sh == 'cone':
            return min(1.0, t ** P.get('cone_exp', 0.9) * P.get('cone_k', 1.05))
        if sh == 'dome':  # pine: rounded, flat-topped crowns
            return max(0.05, math.sqrt(max(0.0, 1 - (1 - min(t * 1.25, 1.0)) ** 2)))
        return t

    z = H - P.get('whorl_gap', 0.5) * 0.6
    whorl = 0
    gap = P.get('whorl_gap', 0.5)
    while z > cb:
        t = (H - z) / (H - cb)
        nb = P.get('per_whorl', 5) + (P.get('interwhorl', 0) if t > 0.1 else 0)
        az0 = rng.uniform(0, 2 * math.pi)
        for k in range(nb):
            if rng.random() < P.get('skip', 0.1) * (1 + t):
                continue
            zz = z - (rng.uniform(0, gap * 0.8) if k >= P.get('per_whorl', 5) else rng.uniform(0, gap * 0.15))
            if zz < cb:
                continue
            tt = (H - zz) / (H - cb)
            L = R * profile(tt) * rng.uniform(0.8, 1.15)
            if style == 'pine' and form == 'open':
                L *= rng.uniform(0.6, 1.25)
            if L < 0.15:
                continue
            az = az0 + 2 * math.pi * k / nb + rng.normal(0, 0.35)
            ang = math.radians(np.interp(tt, [0, 1], P['angle']) + rng.normal(0, 6))  # from vertical
            d = np.array([math.sin(ang) * math.cos(az), math.sin(ang) * math.sin(az), math.cos(ang)])
            si = np.searchsorted(stem[:, 2], zz)
            si = min(max(si, 1), len(stem) - 1)
            base = stem[si - 1] + (stem[si] - stem[si - 1]) * ((zz - stem[si - 1][2]) / max(stem[si][2] - stem[si - 1][2], 1e-6))
            _conifer_branch(T, P, rng, base, d, L, tt, trunk, rfn(zz))
        z -= gap * rng.uniform(0.85, 1.15)
        whorl += 1
    # leader tip sprays
    top = stem[-1]
    for k in range(3):
        T.leaf(top - np.array([0, 0, 0.25 * k]), norm(np.array([0, 0, 1]) + rng.normal(0, 0.15, 3)),
               norm(np.array([math.cos(k * 2.1), math.sin(k * 2.1), 0])), P['card'] * (0.9 - 0.15 * k))
    return T


def _conifer_branch(T, P, rng, base, d, L, tt, trunk, r_trunk):
    nseg = max(3, int(L / 0.3))
    step = L / nseg
    pts = [base]
    dd = d.copy()
    droop = P.get('droop', 0.3) * (0.5 + tt)
    up = P.get('upturn', 0.4)
    for i in range(nseg):
        s = (i + 1) / nseg
        dd = norm(dd + np.array([0, 0, -droop * step]) + np.array([0, 0, up * step * s ** 3]) + rng.normal(0, 0.05, 3))
        pts.append(pts[-1] + dd * step)
    pts = np.array(pts)
    r0 = min(P.get('branch_r', 0.022) * (L / 2.0) ** 0.8 + 0.008, r_trunk * 0.45)
    rad = [r0 * (1 - 0.85 * i / nseg) for i in range(nseg + 1)]
    bi = T.add(Branch(pts, rad, 1, trunk))
    style = P['style']
    card = P['card']
    # card normal: up-ish (sprays lie flat), rolled per style
    roll = math.radians(P.get('card_roll', 25))

    def spray(p, dirv, sz):
        side = norm(np.cross(dirv, UP))
        if np.linalg.norm(side) < 1e-6:
            side = np.array([1, 0, 0])
        n = norm(np.cross(side, dirv))
        if n[2] < 0:
            n = -n
        n = rot(n, dirv, rng.normal(0, roll))
        T.leaf(p, dirv, n, sz, hang=(style == 'brush' and rng.random() < P.get('hang', 0.0)))

    # secondary shoots
    seg_len = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg_len)])
    n2 = int(L * P.get('sec_per_m', 3))
    for k in range(n2):
        s = P.get('sec_start', 0.15) + (0.9 - P.get('sec_start', 0.15)) * (k + rng.random()) / max(n2, 1)
        x = s * cum[-1]
        i = min(np.searchsorted(cum, x) - 1, nseg - 1)
        i = max(i, 0)
        p = pts[i] + (pts[i + 1] - pts[i]) * ((x - cum[i]) / max(seg_len[i], 1e-9))
        bd = norm(pts[i + 1] - pts[i])
        sd = 1 if k % 2 else -1
        hor = norm(np.cross(bd, UP)) * sd
        a2 = math.radians(P.get('sec_angle', 55))
        d2 = norm(bd * math.cos(a2) + hor * math.sin(a2) + np.array([0, 0, -P.get('sec_droop', 0.1)]))
        l2 = min(P.get('sec_len', 0.6) * (1 - s * 0.6) * rng.uniform(0.7, 1.2), L * 0.6)
        if style == 'brush' and P.get('hang', 0) > 0 and rng.random() < P['hang']:
            # comb spruce: hanging curtains of shoots
            d2 = norm(d2 * 0.4 + np.array([0, 0, -1]))
            l2 *= 1.4
        e = p + d2 * l2
        T.add(Branch([p, (p + e) / 2 + np.array([0, 0, -0.02 * l2]), e], [rad[i] * 0.35, rad[i] * 0.25, 0.004], 2, bi))
        nc = max(1, int(round(l2 / (card * P.get('card_gap', 0.6)))))
        for c in range(nc):
            f = (c + 0.3) / nc
            spray(p + d2 * l2 * f * 0.6, norm(d2 + rng.normal(0, 0.15, 3)), card * rng.uniform(0.75, 1.0))
    # sprays along the primary branch (outer part) and at its tip
    nc = max(1, int(L / (card * P.get('card_gap', 0.6))))
    for c in range(nc):
        s = 0.35 + 0.65 * c / nc
        x = s * cum[-1]
        i = min(max(np.searchsorted(cum, x) - 1, 0), nseg - 1)
        p = pts[i] + (pts[i + 1] - pts[i]) * ((x - cum[i]) / max(seg_len[i], 1e-9))
        spray(p, norm(pts[i + 1] - pts[i] + rng.normal(0, 0.1, 3)), card * rng.uniform(0.85, 1.05))
    spray(pts[-1] - norm(pts[-1] - pts[-2]) * card * 0.55, norm(pts[-1] - pts[-2]), card)


# ------------------------------------------------------------------ envelopes

def envelope_points(P, n, rng):
    """Attraction points inside the crown envelope. Returns (pts, centre, half-axes)."""
    H = P['H']
    hb = P['crown_base'] * H
    R = P['crown_r']
    shape = P.get('envelope', 'ellipsoid')
    out = []
    zc = (hb + H) / 2
    hz = (H - hb) / 2
    tries = 0
    while len(out) < n and tries < n * 200:
        tries += 1
        q = rng.uniform(-1, 1, 3)
        x, y, z = q
        rr = x * x + y * y
        if shape == 'ellipsoid':
            # egg: wider low or high by 'egg' (-1..1)
            w = 1 + P.get('egg', 0.0) * z
            ok = rr / (w * w) + z * z <= 1
        elif shape == 'umbrella':  # flat top, thin layer (acacia)
            ok = rr <= 1 and z >= -1 and z <= 1 - 1.2 * rr ** 2 + 0.2 and z >= 1 - 2.2 * (1 - rr) - 1.2
        elif shape == 'dome':  # flattened half-ellipsoid (emergents, baobab)
            ok = rr + max(z, 0) ** 2 <= 1 and z >= -0.3 + 0.9 * rr * 0
            ok = ok and z >= -1 + 1.3 * (1 - rr)
        elif shape == 'column':  # narrow cylinder with rounded ends (poplars)
            ok = rr <= 1 and (abs(z) < 0.6 or rr + ((abs(z) - 0.6) / 0.4) ** 2 <= 1)
        elif shape == 'cone':
            ok = math.sqrt(rr) <= (1 - z) / 2
        else:
            ok = rr + z * z <= 1
        if not ok:
            continue
        # bias towards the outer shell (leaves live near the surface)
        shell = P.get('shell', 0.5)
        dist = math.sqrt(rr + z * z)
        if rng.random() > (1 - shell) + shell * dist ** 2:
            continue
        out.append([x * R, y * R, zc + z * hz])
    return np.array(out), np.array([0, 0, zc]), np.array([R, R, hz])


# ------------------------------------------------------------------ broadleaf: space colonisation

def broadleaf(P, rng):
    T = Tree(P)
    H = P['H']
    hb = P['crown_base'] * H
    R = P['crown_r']
    form = P['form']
    step = P.get('step', max(0.25, min(0.7, (H + R) / 45)))
    attr, cc, cax = envelope_points(P, P.get('n_attr', 1600), rng)
    T.crown_c, T.crown_ax, T.crown_r = cc, cax, R
    di = P.get('di', 0.45) * max(R, (H - hb) / 2)
    dk = P.get('dk', 1.6) * step

    # nodes: pos, parent, growth eligibility
    pos = []
    par = []
    grow_ok = []
    kind = []

    def addn(p, pr, ok=True, k='wood'):
        pos.append(np.asarray(p, float))
        par.append(pr)
        grow_ok.append(ok)
        kind.append(k)
        return len(pos) - 1

    # the stem(s)
    stems = P.get('stems', 1)
    lean = P.get('lean', 0.02)
    trunk_top = []
    excurrent = P.get('excurrent', 0.0)  # 0: decurrent (stem ends at crown base); 1: leader to the top
    for s in range(stems):
        az = 2 * math.pi * s / stems + rng.uniform(-0.4, 0.4)
        sl = lean * rng.uniform(0.5, 1.5) + (P.get('stem_spread', 0.25) if stems > 1 else 0)
        top_z = hb + (H - hb) * excurrent * 0.85
        if stems > 1:
            top_z *= rng.uniform(0.85, 1.05)
        n = max(3, int((top_z + 0.4) / step))
        prev = addn([0, 0, -0.4] if stems == 1 else [math.cos(az) * 0.05, math.sin(az) * 0.05, -0.3], -1, False, 'trunk')
        off = np.zeros(3)
        dirxy = np.array([math.cos(az), math.sin(az), 0])
        for i in range(1, n + 1):
            z = -0.4 + (top_z + 0.4) * i / n
            off = off + rng.normal(0, P.get('wander', 0.03), 3) * np.array([1, 1, 0]) * step
            p = np.array([0, 0, z]) + off + dirxy * sl * max(z, 0) * (1 + P.get('stem_curve', 0) * z / H)
            prev = addn(p, prev, z >= hb * P.get('sprout_from', 0.97), 'trunk')
        trunk_top.append(prev)
    # pre-grown leaders (big limbs) from the stem top
    for k in range(P.get('leaders', 0)):
        base = trunk_top[k % len(trunk_top)]
        az = 2 * math.pi * k / P['leaders'] + rng.uniform(-0.4, 0.4)
        el = math.radians(P.get('leader_angle', 35) + rng.normal(0, 8))
        d = np.array([math.sin(el) * math.cos(az), math.sin(el) * math.sin(az), math.cos(el)])
        Ll = P.get('leader_len', 0.35) * (H - hb) * rng.uniform(0.8, 1.2)
        prev = base
        for i in range(max(2, int(Ll / step))):
            d = norm(d + rng.normal(0, P.get('tortuosity', 0.15), 3) * 0.5 + np.array([0, 0, P.get('leader_up', 0.0)]))
            prev = addn(pos[prev] + d * step, prev, True)

    tropism = np.array([0, 0, P.get('tropism', 0.0)])
    tort = P.get('tortuosity', 0.15)
    attr = list(map(np.asarray, attr))
    alive = np.ones(len(attr), bool)
    for it in range(P.get('iters', 160)):
        kd = kdtree.KDTree(len(pos))
        for i, p in enumerate(pos):
            if grow_ok[i]:
                kd.insert(p, i)
        kd.balance()
        infl = {}
        for ai in np.nonzero(alive)[0]:
            a = attr[ai]
            co, idx, dist = kd.find(a)
            if idx is None:
                continue
            if dist < dk:
                alive[ai] = False
                continue
            if dist < di:
                infl.setdefault(idx, []).append(norm(a - pos[idx]))
        if not infl:
            break
        grew = 0
        for idx, dirs in infl.items():
            d = norm(np.sum(dirs, axis=0))
            d = norm(d + tropism + rng.normal(0, tort, 3))
            np_ = pos[idx] + d * step
            # don't duplicate an existing child
            if kd.find_range(np_, step * 0.45):
                continue
            addn(np_, idx, True)
            grew += 1
        if grew == 0:
            break
    pos = np.array(pos)
    par = np.array(par)
    n = len(pos)
    children = [[] for _ in range(n)]
    for i in range(n):
        if par[i] >= 0:
            children[par[i]].append(i)
    # pipe model radii, exponent fitted so the stem matches the dbh
    tip_r = P.get('tip_r', 0.006)
    order = np.argsort([0] * n, kind='stable')  # children always have higher index than parents
    want = P['dbh'] / 2

    def radii(e):
        r = np.full(n, tip_r)
        for i in range(n - 1, -1, -1):
            if children[i]:
                r[i] = sum(r[c] ** e for c in children[i]) ** (1 / e)
        return r

    # node at ~1.3 m on the (first) stem
    stem_nodes = [i for i in range(n) if kind[i] == 'trunk']
    i13 = min(stem_nodes, key=lambda i: abs(pos[i][2] - 1.3))
    lo, hi = 1.6, 3.6
    for _ in range(24):
        e = (lo + hi) / 2
        r = radii(e)
        if r[i13] * (stems ** 0.5 if stems > 1 else 1) > want:
            lo = e
        else:
            hi = e
    r = radii((lo + hi) / 2)
    if P.get('force_dbh') and r[i13] < want * 0.95:
        # very thick stems (baobab): the pipe model cannot reach them; swell the stem itself
        f = want / r[i13]
        for i in stem_nodes:
            r[i] *= f
    # root flare and optional bottle profile on the stems
    for i in stem_nodes:
        z = pos[i][2]
        r[i] *= 1 + P.get('flare', 0.4) * math.exp(-max(z, 0) / P.get('flare_h', 0.6))
        prof = P.get('trunk_profile')
        if prof:
            r[i] *= float(np.interp(z / H, [a for a, _ in prof], [b for _, b in prof]))
    # chains: follow the thickest child
    T.H = H
    branch_of = np.full(n, -1)

    def chain_from(start, parent_branch, level):
        stack = [(start, parent_branch, level)]
        while stack:
            s, pb, lv = stack.pop()
            seq = [s]
            cur = s
            while children[cur]:
                cs = sorted(children[cur], key=lambda c: -r[c])
                for c in cs[1:]:
                    stack.append((c, None, lv + 1))  # parent filled below
                cur = cs[0]
                seq.append(cur)
            pts = [pos[i] for i in seq]
            rad = [r[i] for i in seq]
            if par[s] >= 0:
                pts = [pos[par[s]]] + pts
                rad = [r[s] * 1.0] + rad
                pbi = branch_of[par[s]]
            else:
                pbi = -1
            k = 'trunk' if kind[s] == 'trunk' else 'wood'
            b = Branch(_smooth(np.array(pts), P.get('smooth', 2)), rad, lv if k != 'trunk' else 0, pbi, k)
            bi = T.add(b)
            for i in seq:
                branch_of[i] = bi
    roots = [i for i in range(n) if par[i] < 0]
    for s in roots:
        chain_from(s, -1, 0)
    # leaves: on small nodes
    leaf_r = P.get('leaf_r', 0.02)
    card = P['card']
    cand = [i for i in range(n) if r[i] <= leaf_r and kind[i] != 'trunk' and pos[i][2] > hb * 0.5]
    target = P.get('cards', 1800)
    if cand:
        # prefer the outer shell of the crown, where the light is
        cn = np.array([np.linalg.norm((pos[i] - cc) / cax) for i in cand])
        w = np.clip(cn, 0.2, 1.2) ** P.get('card_shell', 2.0)
        w = w / w.sum()
        clump = P.get('clump', 2)
        picks = np.repeat(rng.choice(len(cand), size=max(1, target // clump), replace=True, p=w), clump)
        for k in picks:
            i = cand[k]
            p = pos[i] + rng.normal(0, step * 0.3, 3)
            g = norm(pos[i] - pos[par[i]]) if par[i] >= 0 else UP
            out = norm((p - cc) / np.maximum(cax, 1e-3))
            d = norm(g * 0.5 + out * 0.5 + rng.normal(0, 0.35, 3) + np.array([0, 0, -P.get('card_droop', 0.0)]))
            side = norm(np.cross(d, UP))
            nn = norm(np.cross(side, d))
            if nn[2] < 0:
                nn = -nn
            nn = norm(nn * (1 - P.get('card_out', 0.4)) + out * P.get('card_out', 0.4))
            nn = norm(nn - d * np.dot(nn, d))
            T.leaf(p - d * card * 0.2, d, nn, card * rng.uniform(0.8, 1.15))
    if form == 'forest' and P.get('stubs', 12) > 0:
        r13 = lambda z: r[i13]
        dead_stubs(T, 0, 1.5, hb * 0.95, int(P.get('stubs', 12)), rng, r13, length=(0.1, 0.6))
    return T


def _smooth(pts, iters):
    p = pts.copy()
    for _ in range(iters):
        if len(p) < 3:
            break
        p[1:-1] = p[1:-1] * 0.5 + (p[:-2] + p[2:]) * 0.25
    return p


# ------------------------------------------------------------------ extras

def prop_roots(T, P, rng):
    """Mangrove stilt roots: arcs from the stem down into the mud."""
    trunk = T.branches[0]
    n = P.get('prop_roots', 12)
    for k in range(n):
        z0 = rng.uniform(0.6, P.get('prop_h', 2.5))
        az = 2 * math.pi * k / n + rng.normal(0, 0.3)
        dist = rng.uniform(1.0, 1.0 + z0 * 1.2)
        start = np.array([0, 0, z0])
        end = np.array([math.cos(az) * dist, math.sin(az) * dist, -0.3])
        mid = (start + end) / 2 + np.array([math.cos(az), math.sin(az), 0]) * dist * 0.15 + np.array([0, 0, z0 * 0.45])
        pts = [(1 - t) ** 2 * start + 2 * (1 - t) * t * mid + t * t * end for t in np.linspace(0, 1, 9)]
        r0 = P.get('root_r', 0.05) * rng.uniform(0.7, 1.2)
        T.add(Branch(pts, np.linspace(r0, r0 * 0.75, 9), 1, 0, 'root'))
        if rng.random() < 0.5:
            # a secondary root forking off near the arch
            s = pts[3]
            e2 = end + np.array([math.cos(az + 0.6), math.sin(az + 0.6), 0]) * rng.uniform(0.4, 1.0)
            m2 = (s + e2) / 2 + np.array([0, 0, 0.4])
            p2 = [(1 - t) ** 2 * s + 2 * (1 - t) * t * m2 + t * t * e2 for t in np.linspace(0, 1, 6)]
            T.add(Branch(p2, np.linspace(r0 * 0.6, r0 * 0.5, 6), 2, 0, 'root'))
    # drop roots from the lower limbs
    for k in range(P.get('drop_roots', 6)):
        a = rng.uniform(0, 2 * math.pi)
        rr = rng.uniform(0.3, 0.8) * T.crown_r
        top = rng.uniform(0.45, 0.7) * T.H
        pts = [np.array([math.cos(a) * rr, math.sin(a) * rr, z]) for z in np.linspace(top, -0.2, 6)]
        T.add(Branch(pts, np.linspace(0.012, 0.018, 6), 2, 0, 'root'))


def weeping(T, P, rng):
    """Weeping willow: curtains of pendant shoots from the outer crown down towards the ground."""
    card = P['card']
    hang = []
    for b in T.branches:
        if b.kind != 'wood':
            continue
        for p, r in zip(b.pts, b.rad):
            if r < P.get('weep_r', 0.03) and p[2] > T.H * 0.35:
                hang.append(p)
    hang = np.array(hang)
    if len(hang) == 0:
        return
    sel = rng.choice(len(hang), size=min(len(hang), P.get('strands', 220)), replace=False)
    c = T.crown_c
    for i in sel:
        p = hang[i]
        out = norm((p - c) * np.array([1, 1, 0]))
        drop = min(p[2] - 0.6, rng.uniform(0.45, 0.9) * P.get('weep_len', 6.0))
        if drop < 1.0:
            continue
        nc = max(1, int(drop / (card * 0.9)))
        q = p.copy()
        for k in range(nc):
            d = norm(np.array([0, 0, -1]) + out * 0.15 + rng.normal(0, 0.08, 3))
            # the card's +V points down the strand; texture is a pendant shoot
            T.leaf(q, d, out, card * rng.uniform(0.9, 1.1), cell=-2, hang=True)
            q = q + d * card * 0.85 + out * 0.08


def palm(P, rng):
    T = Tree(P)
    H = P['H']
    form = P['form']
    rfn = trunk_radius_fn(P, H)
    lean = P.get('lean', 0.0) * rng.uniform(0.6, 1.2)
    stem = stem_path(H, rng, lean=lean, wander=P.get('wander', 0.01), nseg=26, curve=P.get('curve', 0.0) * rng.uniform(0.6, 1.3))
    T.add(Branch(stem, [rfn(max(p[2], 0)) for p in stem], 0, -1, 'trunk'))
    top = stem[-1]
    axis = norm(stem[-1] - stem[-3])
    nf = P.get('fronds', 26)
    fl = P['frond_len']
    T.crown_c = top
    T.crown_r = fl * 0.8
    T.crown_ax = np.array([fl * 0.8, fl * 0.8, fl * 0.5])
    for k in range(nf):
        az = k * 2.39996 + rng.normal(0, 0.1)
        age = k / nf  # 0 young (upright) .. 1 old (drooping)
        el = math.radians(np.interp(age, [0, 1], P.get('frond_el', [15, 105])) + rng.normal(0, 6))
        d0 = np.array([math.sin(el) * math.cos(az), math.sin(el) * math.sin(az), math.cos(el)])
        L = fl * rng.uniform(0.85, 1.08) * (0.7 if age < 0.12 else 1)
        dead = age > P.get('dead_after', 1.1)
        T.leaves.append(dict(frond=True, base=top + d0 * 0.1 - axis * 0.15 * age, d0=d0, L=L, age=age,
                             sag=P.get('frond_sag', 0.5) * (0.6 + age) * (1.6 if dead else 1),
                             dead=dead, twist=rng.normal(0, 0.2)))
    if P.get('nuts', 0):
        for k in range(P['nuts']):
            az = rng.uniform(0, 2 * math.pi)
            p = top - axis * rng.uniform(0.2, 0.6) + np.array([math.cos(az), math.sin(az), 0]) * rng.uniform(0.25, 0.45)
            T.leaves.append(dict(nut=True, p=p, r=rng.uniform(0.11, 0.14)))
    return T
