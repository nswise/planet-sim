# Tree models for the new engine, grown here in Blender and exported as GLB:
#   assets/flora/trees/<species>.glb   meshes '<form>_<lod>_bark' and '<form>_<lod>_leaf'
#       form: forest (crowded: tall, narrow crown high up, dead stubs below),
#             mid, open (open-grown: wide crown down low)
#       lod0: full model, leaf cards on every twig; lod1: lighter (fewer, bigger cards, no twigs)
#   assets/flora/bark/<name>_c.jpg, _n.jpg   CC0 bark photos (Poly Haven), 512 px
#   assets/flora/impostors.png + .json       pictures of every tree, front and side, for far trees
# Real sizes in metres, Y up once exported. Leaf cards take their picture from
# the foliage sheet (flora_cards.py: run that first).
# Run: "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/flora_trees.py [-- spruce oak ...]

import bpy, os, sys, math, random, json
import numpy as np
from mathutils import Vector, Matrix, Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flora_common import *

TREES = os.path.join(OUT, 'trees')
BARKS = os.path.join(OUT, 'bark')
os.makedirs(TREES, exist_ok=True); os.makedirs(BARKS, exist_ok=True)
UP = Vector((0, 0, 1))
FORMS = {'forest': -1.0, 'mid': 0.0, 'open': 1.0}


def hexrgb(h):
    return ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)


# The species. H: height in metres (as floraData.js, 2 m blocks); crown: crown
# length / height for (forest, open); R: crown radius in metres (forest, open);
# card: leaf card length (m); bark: Poly Haven texture; habit: how it grows.
SP = {
    'spruce':   dict(H=26, habit='cone', tile='spruce', crown=(0.42, 0.92), R=(1.9, 3.4), card=1.15, bark='bark_brown_02', dbh=0.016, whorl=0.42, pitch=(-0.32, 0.35), leaf=0x24492f, barkc=0x5a4233),
    'fir':      dict(H=28, habit='cone', tile='fir', crown=(0.45, 0.92), R=(1.6, 2.9), card=1.1, bark='bark_platanus', dbh=0.015, whorl=0.48, pitch=(-0.12, 0.4), leaf=0x2a5236, barkc=0x6a5a4e),
    'larch':    dict(H=22, habit='cone', tile='larch', crown=(0.4, 0.85), R=(1.8, 3.2), card=1.0, bark='pine_bark', dbh=0.016, whorl=0.55, pitch=(-0.2, 0.3), leaf=0x6f9a3e, barkc=0x6e4a34, sparse=0.7),
    'pine':     dict(H=24, habit='pine', tile='pine', crown=(0.3, 0.65), R=(2.4, 4.5), card=1.0, bark='pine_bark', dbh=0.017, whorl=0.7, pitch=(0.15, 0.55), leaf=0x34603a, barkc=0x7a5236),
    'broadleaf': dict(H=22, habit='round', tile='oak', crown=(0.5, 0.78), R=(4.0, 9.0), card=1.3, bark='bark_brown_02', dbh=0.025, spread=0.95, leaf=0x3f7a2a, barkc=0x5e4a3c),
    'beech':    dict(H=26, habit='round', tile='broad', crown=(0.45, 0.8), R=(3.8, 8.0), card=1.25, bark='bark_platanus', dbh=0.02, spread=0.7, leaf=0x4a8a2c, barkc=0x8a8578),
    'birch':    dict(H=18, habit='birch', tile='small', crown=(0.5, 0.8), R=(2.0, 3.6), card=0.8, bark='bark_platanus', dbh=0.013, leaf=0x6e9e3a, barkc=0xd8d2c4),
    'willow':   dict(H=16, habit='weep', tile='willow', crown=(0.7, 0.85), R=(4.0, 7.0), card=1.3, bark='bark_willow', dbh=0.03, leaf=0x7a9a48, barkc=0x5c4c3c),
    'acacia':   dict(H=12, habit='umbrella', tile='acacia', crown=(0.35, 0.45), R=(4.0, 6.5), card=1.2, bark='fever_tree_bark', dbh=0.025, leaf=0x7a8f2e, barkc=0x5d4a3a),
    'baobab':   dict(H=22, habit='baobab', tile='broad', crown=(0.35, 0.4), R=(5.0, 8.0), card=0.9, bark='bark_platanus', dbh=0.1, leaf=0x6a8a3a, barkc=0x8a7a6a, sparse=0.45),
    'mangrove': dict(H=12, habit='mangrove', tile='bigleaf', crown=(0.55, 0.7), R=(3.0, 4.5), card=0.85, bark='bark_brown_02', dbh=0.02, leaf=0x2f6a2c, barkc=0x5a4a3c),
    'palm':     dict(H=18, habit='palm', tile='palm', crown=(0.2, 0.2), R=(4.0, 4.5), card=4.6, bark='palm_bark', dbh=0.012, leaf=0x3d8f3a, barkc=0x8a7a62),
}


# ---------------------------------------------------------------- skeleton
class Limb:
    """A branch: points along it and their radii; lv 0 = trunk."""
    def __init__(self, pts, rad, lv):
        self.pts, self.rad, self.lv = pts, rad, lv


class Tree:
    def __init__(self):
        self.limbs = []   # Limb
        self.cards = []   # (pos, dir, side normal hint, length, tile, roll)

    def limb(self, pts, rad, lv):
        L = Limb(pts, rad, lv); self.limbs.append(L); return L

    def card(self, p, d, length, tile, up=None, droop=0.15):
        self.cards.append((Vector(p), Vector(d).normalized(), length, tile, Vector(up) if up else None, droop))


def curve(p0, d, length, n, sag=0.0, rise=0.0, wob=0.0, rnd=None):
    """Points along a gently bending limb: sag pulls the far end down, rise up."""
    pts = []
    d = Vector(d).normalized()
    for k in range(n + 1):
        s = k / n
        p = Vector(p0) + d * (length * s)
        p.z += (rise - sag) * length * s * s
        if wob and rnd and 0 < k < n:
            p += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * wob * length / n
        pts.append(p)
    return pts


def taper(r0, r1, n, flare=0.0):
    return [r1 + (r0 - r1) * (1 - k / n) ** 1.1 + (flare * r0 * math.exp(-k / n * 25) if flare else 0) for k in range(n + 1)]


def out_dir(yaw, pitch):
    return Vector((math.cos(yaw) * math.cos(pitch), math.sin(yaw) * math.cos(pitch), math.sin(pitch)))


def side_of(d):
    s = d.cross(UP)
    return s.normalized() if s.length > 1e-4 else Vector((1, 0, 0))


def leaves_along(T, pts, tile, card, rnd, start=0.2, step=0.45, fan=0.7, tip=True, hang=0.0, dens=1.0):
    """Leaf cards along a limb: alternately left and right, swept forward."""
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
    if total < 1e-3:
        return
    acc, i, s, k = 0.0, 0, start * total, 0
    seglen = [(pts[j + 1] - pts[j]).length for j in range(len(pts) - 1)]
    while s < total:
        while i < len(seglen) - 1 and acc + seglen[i] < s:
            acc += seglen[i]; i += 1
        f = (s - acc) / max(seglen[i], 1e-6)
        p = pts[i].lerp(pts[i + 1], min(1, f))
        d = (pts[i + 1] - pts[i]).normalized()
        if rnd.random() < dens:
            side = side_of(d) * (1 if k % 2 else -1)
            dd = (d + side * fan * rnd.uniform(0.6, 1.3)).normalized()
            dd.z -= hang
            T.card(p, dd, card * rnd.uniform(0.8, 1.15), tile)
        k += 1
        s += step * rnd.uniform(0.7, 1.3)
    if tip:
        T.card(pts[-2].lerp(pts[-1], 0.6), (pts[-1] - pts[-2]), card * 1.05, tile)


# ---------------------------------------------------------------- habits
def grow(name, form, seed):
    sp = SP[name]
    rnd = random.Random(seed)
    T = Tree()
    H = sp['H']
    f = (form + 1) / 2                       # 0 forest .. 1 open
    crown = sp['crown'][0] + (sp['crown'][1] - sp['crown'][0]) * f
    R = sp['R'][0] + (sp['R'][1] - sp['R'][0]) * f
    r0 = H * sp['dbh'] * (0.8 + 0.45 * f)    # open-grown trunks are thicker
    cb = H * (1 - crown)                     # where the live crown starts
    tile, card = sp['tile'], sp['card']
    habit = sp['habit']
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.012 * H

    def trunk(top, n=14, flare=0.6, rtop=0.04):
        pts = [Vector((0, 0, 0)) + lean * (k / n) ** 2 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.03 * H / n * (0 < k < n) + Vector((0, 0, top * k / n)) for k in range(n + 1)]
        return T.limb(pts, taper(r0, rtop, n, flare), 0)

    def at(tr, z):
        """A point on the trunk at height z, with its radius."""
        k = min(len(tr.pts) - 2, int(z / tr.pts[-1].z * (len(tr.pts) - 1)))
        a, b = tr.pts[k], tr.pts[k + 1]
        t = (z - a.z) / max(b.z - a.z, 1e-6)
        return a.lerp(b, max(0, min(1, t))), tr.rad[k] + (tr.rad[k + 1] - tr.rad[k]) * t

    def stubs(tr, z0, z1, step=0.6):
        z = z0
        while z < z1:
            p, r = at(tr, z)
            for _ in range(rnd.randint(1, 3)):
                yaw = rnd.uniform(0, 6.283)
                L = rnd.uniform(0.15, 0.7) * (0.4 + 0.6 * (z - z0) / max(z1 - z0, 1))
                d = out_dir(yaw, rnd.uniform(-0.5, 0.1))
                T.limb([p + d * r * 0.8, p + d * (r + L)], [0.035, 0.012], 3)
            z += step * rnd.uniform(0.6, 1.5)

    if habit in ('cone', 'pine'):
        tr = trunk(H, 16, 0.7, 0.03)
        if form < 0.5:
            stubs(tr, 1.5, cb, 0.5 if form < 0 else 0.9)
        z = cb
        g = rnd.uniform(0, 6.28)
        while z < H - 0.4:
            rel = (H - z) / (H - cb)                     # 1 at the crown base, 0 at the top
            if habit == 'cone':
                Lmax = R * (0.18 + 0.82 * rel ** 0.9) if name != 'fir' else R * (0.12 + 0.88 * rel ** 1.05)
            else:  # pine: rounded, flattening crown; branches longest two thirds up
                Lmax = R * (0.25 + 0.75 * math.sin(math.pi * min(1, 0.15 + 0.85 * rel) ** 0.8))
            p, rt = at(tr, z)
            nb = rnd.randint(4, 6) if habit == 'cone' else rnd.randint(3, 5)
            for b in range(nb):
                g += 2.39996 + rnd.uniform(-0.3, 0.3)
                L = Lmax * rnd.uniform(0.8, 1.1)
                pitch = sp['pitch'][1] + (sp['pitch'][0] - sp['pitch'][1]) * rel + rnd.uniform(-0.1, 0.1)
                d = out_dir(g, pitch)
                n = 5
                sag = 0.18 if habit == 'cone' else 0.05
                pts = curve(p + d * rt * 0.7, d, L, n, sag=sag * rel, rise=0.08 * (1 - rel) + (0.12 if habit == 'pine' else 0.04), wob=0.08, rnd=rnd)
                rb = max(0.025, min(rt * 0.55, 0.012 * L + 0.02))
                T.limb(pts, taper(rb, 0.008, n), 1)
                dens = sp.get('sparse', 1.0)
                if habit == 'cone':
                    leaves_along(T, pts, tile, card * (0.75 + 0.35 * min(1, L / 2)), rnd, start=0.12, step=0.42 * card, fan=0.8, dens=dens)
                    # side shoots: the flat, layered sprays of a spruce or fir branch
                    for s in range(int(L / 0.9)):
                        q = pts[0].lerp(pts[-1], rnd.uniform(0.3, 0.9))
                        sd = (d + side_of(d) * rnd.choice((-1, 1)) * rnd.uniform(0.7, 1.2)).normalized()
                        sl = min(1.2, L * 0.35) * rnd.uniform(0.7, 1.0)
                        sp2 = curve(q, sd, sl, 2, sag=0.15)
                        T.limb(sp2, [0.012, 0.005, 0.003], 2)
                        leaves_along(T, sp2, tile, card * 0.8, rnd, start=0.3, step=0.5 * card, fan=0.6, dens=dens)
                else:
                    # pine: bare branch, needle tufts on twigs out at its end
                    for s in range(rnd.randint(3, 5)):
                        q = pts[0].lerp(pts[-1], rnd.uniform(0.45, 0.95))
                        sd = (d + side_of(d) * rnd.uniform(-1.2, 1.2) + UP * rnd.uniform(0.0, 0.6)).normalized()
                        sl = min(1.4, L * 0.4) * rnd.uniform(0.6, 1.0)
                        sp2 = curve(q, sd, sl, 2, rise=0.15)
                        T.limb(sp2, [0.02, 0.012, 0.006], 2)
                        leaves_along(T, sp2, tile, card, rnd, start=0.55, step=0.4, fan=1.0)
                    leaves_along(T, pts, tile, card, rnd, start=0.7, step=0.45, fan=1.0)
            z += sp['whorl'] * rnd.uniform(0.75, 1.25) * (0.8 if habit == 'pine' and rel < 0.3 else 1)
        # the leader
        top = tr.pts[-1]
        for k in range(6):
            T.card(top - Vector((0, 0, 0.25 * k)), out_dir(rnd.uniform(0, 6.28), 1.1), card * 0.8, tile)
        return T

    if habit == 'palm':
        n = 18
        bend = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * H * rnd.uniform(0.06, 0.14)
        pts = [Vector((0, 0, H * 0.94 * k / n)) + bend * (k / n) ** 1.8 for k in range(n + 1)]
        T.limb(pts, [r0 * 1.6 * math.exp(-k / n * 12) + r0 * (1 - 0.25 * k / n) for k in range(n + 1)], 0)
        top = pts[-1]
        nf = 16 + int(6 * f)
        for k in range(nf):
            yaw = k * 2.39996
            up = 1.1 - 1.4 * (k / nf) + rnd.uniform(-0.15, 0.15)     # young fronds stand up, old ones droop
            d = out_dir(yaw, up)
            L = card * rnd.uniform(0.85, 1.1)
            fp = curve(top, d, L, 5, sag=0.55 if up < 0.6 else 0.25)
            T.limb(fp, [0.06, 0.04, 0.03, 0.02, 0.015, 0.01], 2)
            T.cards.append(('frond', fp, L, tile))
        return T

    # broadleaf habits: a trunk to the crown, then limbs that fork toward the
    # crown's edge; leaves on the outer twigs
    cz = cb + (H - cb) * 0.5
    ch = (H - cb) * 0.5
    if habit == 'umbrella':
        cz, ch = H * 0.82, (H - cb) * 0.35
    env = lambda p: (p.x * p.x + p.y * p.y) / (R * R) + ((p.z - cz) / ch) ** 2

    def clamp(p0, d, L):
        """Shorten a limb so it ends inside the crown."""
        for _ in range(12):
            if env(p0 + d * L) <= 1.0:
                return L
            L *= 0.85
        return L

    def cluster(p, d, n):
        """A spray of leafy twigs round a shoot's end, turned outward and to the light."""
        out = Vector((p.x, p.y, (p.z - cz) * 0.6))
        out = out.normalized() if out.length > 0.1 else UP
        for k in range(n):
            q = p + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 1))) * card * 0.45
            dd = (out * 0.8 + d * 0.5 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.5, 1)))).normalized()
            if habit == 'umbrella':
                dd.z *= 0.3
            T.card(q - dd * card * 0.3, dd, card * rnd.uniform(0.85, 1.2), tile)

    def shell(n, flat=False):
        """Leafy twigs filling the outer shell of the crown, each grown from the
        nearest branch: a crown is a full dome of leaves, not a few tufts."""
        anchors = [(p, L.lv) for L in T.limbs if L.lv >= 2 for p in L.pts[1:]]
        if not anchors:
            return
        A = np.array([tuple(a[0]) for a in anchors], np.float32)
        for k in range(n):
            u = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
            if flat:
                u.z = abs(u.z) * 0.25
            if u.z < -0.35:
                u.z = -u.z * 0.5              # few leaves under the crown, where it is dark
            rr = rnd.uniform(0.72, 1.0)
            q = Vector((u.x * R * rr, u.y * R * rr, cz + u.z * ch * rr))
            i = int(np.argmin(((A - np.array(tuple(q), np.float32)) ** 2).sum(1)))
            a = Vector(A[i])
            if (q - a).length > 3.5:
                q = a + (q - a).normalized() * 3.5
            T.limb([a, a.lerp(q, 0.5) + Vector((0, 0, 0.15)), q], [0.025, 0.016, 0.008], 4)
            cluster(q, (q - a).normalized() if (q - a).length > 0.1 else UP, rnd.randint(4, 6))

    def fork(p0, d, L, r, lv, maxlv):
        L = clamp(p0, d, L)
        n = max(2, int(L / 0.9)) if lv < 2 else 2
        pts = curve(p0, d, L, n, sag=(0.1 if habit != 'weep' else 0.0) * lv * 0.4,
                    rise=(0.12 if lv == 1 else 0.05) * (0 if habit == 'weep' and lv >= 2 else 1), wob=0.15, rnd=rnd)
        T.limb(pts, taper(r, max(0.006, r * 0.35), n), lv)
        if lv >= maxlv:
            if habit == 'weep':
                # willow: long shoots that hang down from the limb's end
                for k in range(rnd.randint(3, 6)):
                    q = pts[-1] + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.6
                    hl = rnd.uniform(0.35, 0.65) * (q.z - 1.0)
                    hp = [q + Vector((0, 0, 0.2)), q + Vector((d.x * 0.4, d.y * 0.4, -hl * 0.4)), q + Vector((d.x * 0.6, d.y * 0.6, -hl))]
                    T.limb(hp, [0.01, 0.006, 0.003], lv + 1)
                    for j in range(int(hl / 0.7) + 1):
                        pp = hp[1].lerp(hp[2], j / max(1, int(hl / 0.7)))
                        T.card(pp, Vector((d.x, d.y, -1.6)), card, tile)
            else:
                leaves_along(T, pts, tile, card, rnd, start=0.1, step=0.36 * card / sp['card'] * (1.4 if habit == 'umbrella' else 1), fan=0.9,
                             dens=sp.get('sparse', 1.0))
                cluster(pts[-1], d, int(7 * sp.get('sparse', 1.0)))
            return
        kids = 2 if lv == 0 else rnd.randint(3, 5) if lv == 1 else rnd.randint(3, 4)
        for k in range(kids):
            s = rnd.uniform(0.35, 0.95)
            q = pts[0].lerp(pts[-1], s)
            a = rnd.uniform(0, 6.28)
            perp = (side_of(d) * math.cos(a) + d.cross(side_of(d)) * math.sin(a)).normalized()
            spread = sp.get('spread', 0.8)
            nd = (d + perp * spread * rnd.uniform(0.7, 1.3)).normalized()
            out = Vector((q.x, q.y, 0))
            if out.length > 0.1:
                nd = (nd + out.normalized() * 0.35).normalized()       # toward the light at the edge
            if habit == 'umbrella':
                nd.z *= 0.35; nd.normalize()
            fork(q, nd, L * rnd.uniform(0.5, 0.68), r * 0.55, lv + 1, maxlv)
        # leaves along the limb's outer part too
        if lv == maxlv - 1 and habit not in ('weep',):
            leaves_along(T, pts, tile, card, rnd, start=0.45 if lv == maxlv - 1 else 0.7, step=0.45 * card, fan=1.0, dens=0.8 * sp.get('sparse', 1.0))

    maxlv = 4 if habit == 'round' else 3
    if habit == 'birch':
        tr = trunk(H * 0.97, 16, 0.4, 0.02)
        if form < 0.5:
            stubs(tr, 1.2, cb, 0.8)
        z = cb
        while z < H - 0.6:
            rel = (H - z) / (H - cb)
            p, rt = at(tr, z)
            d = out_dir(rnd.uniform(0, 6.28), 0.75 - 0.6 * rel)
            L = R * (0.35 + 0.8 * math.sin(math.pi * min(1, 0.2 + 0.8 * rel)))
            pts = curve(p + d * rt, d, L, 4, sag=0.3, rise=0.1, wob=0.1, rnd=rnd)
            T.limb(pts, taper(min(rt * 0.5, 0.06), 0.006, 4), 1)
            for k in range(rnd.randint(2, 4)):     # hanging twigs
                q = pts[0].lerp(pts[-1], rnd.uniform(0.4, 1.0))
                tw = curve(q, (d + Vector((0, 0, -0.9))).normalized(), rnd.uniform(0.6, 1.4), 2)
                T.limb(tw, [0.01, 0.005, 0.003], 2)
                leaves_along(T, tw, tile, card, rnd, start=0.1, step=0.3, fan=0.8)
            leaves_along(T, pts, tile, card, rnd, start=0.3, step=0.4, fan=0.9)
            z += rnd.uniform(0.35, 0.6)
        for k in range(5):
            T.card(tr.pts[-1] - Vector((0, 0, 0.3 * k)), out_dir(rnd.uniform(0, 6.28), 0.9), card, tile)
        return T

    if habit == 'baobab':
        n = 10
        pts = [Vector((0, 0, cb * 1.08 * k / n)) for k in range(n + 1)]
        T.limb(pts, [r0 * (1.15 - 0.35 * (k / n) ** 2) for k in range(n + 1)], 0)
        top = pts[-1]
        for k in range(rnd.randint(6, 9)):
            d = out_dir(rnd.uniform(0, 6.28), rnd.uniform(0.35, 0.8))
            fork(top + d * r0 * 0.5 - Vector((0, 0, r0 * 0.3)), d, R * 0.75, r0 * 0.28, 1, 3)
        shell(int((R * R + 2 * R * ch) * 0.35 / card ** 2))
        return T

    if habit == 'mangrove':
        tr = trunk(cb + 1.0, 8, 0.0, r0 * 0.5)
        tr.pts = [p + Vector((0, 0, 1.6)) for p in tr.pts]           # lifted on its roots
        for k in range(rnd.randint(7, 11)):
            a = rnd.uniform(0, 6.28)
            z0 = rnd.uniform(1.4, 2.8)
            out = Vector((math.cos(a), math.sin(a), 0))
            rr = rnd.uniform(1.4, 2.8)
            pts = [Vector((0, 0, z0)) + out * r0 * 0.6, Vector((0, 0, z0 + 0.3)) + out * rr * 0.5, out * rr + Vector((0, 0, 0.6)), out * rr * 1.1 + Vector((0, 0, -0.3))]
            T.limb(pts, [r0 * 0.3, r0 * 0.22, r0 * 0.17, r0 * 0.15], 1)
        top = tr.pts[-1]
        for k in range(4):
            d = (out_dir(k * 1.57 + rnd.uniform(-0.3, 0.3), 0.6)).normalized()
            fork(top, d, R * 0.9, r0 * 0.45, 1, 3)
        shell(int((R * R + 2 * R * ch) * 0.8 / card ** 2))
        return T

    # round (oak, beech), weep (willow), umbrella (acacia)
    split = cb + (0.15 if habit == 'umbrella' else 0.25) * (H - cb) * (1 - f)
    tr = trunk(split, 8, 0.6, r0 * 0.6)
    if form < 0.5 and habit == 'round':
        stubs(tr, 1.5, split * 0.95, 1.0)
    top = tr.pts[-1]
    nl = {'round': rnd.randint(3, 4), 'weep': rnd.randint(3, 5), 'umbrella': rnd.randint(3, 4)}[habit]
    for k in range(nl):
        yaw = k * 6.283 / nl + rnd.uniform(-0.4, 0.4)
        tilt = {'round': 0.95 - 0.45 * f, 'weep': 0.9, 'umbrella': 0.75}[habit]
        d = out_dir(yaw, tilt + rnd.uniform(-0.15, 0.15))
        L = (H - split) * (0.75 if habit != 'umbrella' else 0.95) + R * 0.35
        fork(top, d, L, r0 * 0.55, 1, maxlv)
    # a leader on up through the middle (oak and beech)
    if habit == 'round':
        fork(top, Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), 1)), (H - split) * 0.95, r0 * 0.5, 1, maxlv)
    if habit in ('round', 'umbrella'):
        area = R * R + 2 * R * ch                        # roughly the crown's outer surface / pi
        shell(int(area * (0.9 if habit == 'round' else 0.6) / card ** 2), habit == 'umbrella')
    return T


# ---------------------------------------------------------------- meshes
def bark_mesh(T, lod):
    verts, faces, uvs = [], [], []
    for L in T.limbs:
        if lod == 1 and (L.lv >= 2 and max(L.rad) < 0.05 or L.lv >= 3):
            continue
        r_max = max(L.rad)
        sides = (12 if r_max > 0.3 else 8 if r_max > 0.12 else 5 if r_max > 0.05 else 3)
        if lod == 1:
            sides = max(3, sides // 2 + 1)
        pts = L.pts
        if lod == 1 and len(pts) > 4:
            keep = list(range(0, len(pts), 2))
            if keep[-1] != len(pts) - 1:
                keep.append(len(pts) - 1)
            pts = [pts[i] for i in keep]; rad = [L.rad[i] for i in keep]
        else:
            rad = L.rad
        # the bark photo wraps round the limb a whole number of times
        wraps = max(1, round(2 * math.pi * r_max / 0.9))
        base = len(verts)
        n0 = None; vacc = 0.0
        for k, p in enumerate(pts):
            d = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
            if n0 is None:
                n0 = side_of(d).cross(d).normalized() if abs(d.z) < 0.99 else Vector((1, 0, 0))
            else:
                n0 = (n0 - d * n0.dot(d)).normalized()      # carried along, no twist
            b = d.cross(n0)
            if k:
                vacc += (p - pts[k - 1]).length / 1.4
            for s in range(sides + 1):
                a = s / sides * 2 * math.pi
                verts.append(tuple(p + (n0 * math.cos(a) + b * math.sin(a)) * rad[k]))
                uvs.append((s / sides * wraps, vacc))
        for k in range(len(pts) - 1):
            for s in range(sides):
                a = base + k * (sides + 1) + s
                faces.append((a, a + sides + 1, a + sides + 2, a + 1))
    return verts, faces, uvs, None


def leaf_mesh(T, lod, centre):
    """Leaf cards: each a bent quad strip textured with one tile of the foliage sheet.
    Normals lean outward from the crown's middle, so a crown shades as one soft mass."""
    verts, faces, uvs, norms = [], [], [], []
    rnd = random.Random(5)
    cards = T.cards
    if lod == 1:
        cards = [c for i, c in enumerate(cards) if i % 2 == 0]
    grow_ = 1.0 if lod == 0 else 1.4
    for c in cards:
        if c[0] == 'frond':
            _, fp, L, tile = c
            u0, v0 = tile_uv(tile)
            W = L * 0.42
            base = len(verts)
            for k, p in enumerate(fp):
                s = k / (len(fp) - 1)
                d = (fp[min(k + 1, len(fp) - 1)] - fp[max(k - 1, 0)]).normalized()
                side = side_of(d)
                nrm = d.cross(side).normalized()
                if nrm.z < 0:
                    nrm = -nrm
                for j, t in enumerate((-0.5, 0.0, 0.5)):
                    q = p + side * (t * W) - nrm * abs(t) * W * 0.35        # leaflets droop to the sides
                    verts.append(tuple(q))
                    uvs.append((u0 + s / N, 1 - (v0 + (0.5 - t) / N)))
                    norms.append(tuple((nrm + (q - centre).normalized() * 0.5).normalized()))
            for k in range(len(fp) - 1):
                for j in range(2):
                    a = base + k * 3 + j
                    faces.append((a, a + 3, a + 4, a + 1))
            continue
        p, d, L, tile, up, droop = c
        L *= grow_
        u0, v0 = tile_uv(tile)
        side = side_of(d)
        nrm = d.cross(side).normalized()
        if nrm.z < 0:
            nrm = -nrm
        # turn the card about its own axis a little, some a lot, so the crown
        # reads full from the side as well as from below
        roll = rnd.uniform(-0.5, 0.5) if rnd.random() < 0.7 else rnd.choice((-1, 1)) * rnd.uniform(0.9, 1.4)
        q = Quaternion(d, roll)
        side = q @ side; nrm = q @ nrm
        W = L * 0.62
        nx = 3 if lod == 0 else 2
        base = len(verts)
        for k in range(nx + 1):
            s = k / nx
            for t in (-0.5, 0.5):
                v = p + d * (L * s) + side * (t * W) - UP * (droop * L * s * s)
                verts.append(tuple(v))
                # glTF puts v from the top; Blender's from the bottom
                uvs.append((u0 + s / N, 1 - (v0 + (t + 0.5) / N)))
                norms.append(tuple((nrm * 0.45 + (v - centre).normalized() * 0.75).normalized()))
        for k in range(nx):
            a = base + k * 2
            faces.append((a, a + 2, a + 3, a + 1))
    return verts, faces, uvs, norms


def make_obj(name, data, mat=None):
    verts, faces, uvs, norms = data
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new(name='UVMap')
    lu = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', lu)
    uva = np.asarray(uvs, np.float32)[lu]
    uvl.data.foreach_set('uv', uva.ravel())
    if norms is not None:
        me.normals_split_custom_set_from_vertices(norms)
    else:
        me.shade_smooth()
    if mat:
        me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------- materials (for the pictures only; the game uses its own)
def bark_material(name, tex, tint):
    m = bpy.data.materials.new('bark_' + name)
    m.use_nodes = True
    nt = m.node_tree; Nn = nt.nodes; Ln = nt.links
    bsdf = Nn['Principled BSDF']
    ti = Nn.new('ShaderNodeTexImage'); ti.image = load_image(tex['c'])
    mul = Nn.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    Ln.new(ti.outputs['Color'], mul.inputs[6])
    mul.inputs[7].default_value = (*[math.sqrt(srgb_to_lin(v)) * 1.5 for v in tint], 1)
    Ln.new(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.9
    return m


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def leaf_material(name, sheet, tint, mean):
    m = bpy.data.materials.new('leaf_' + name)
    m.use_nodes = True
    nt = m.node_tree; Nn = nt.nodes; Ln = nt.links
    out = Nn['Material Output']; bsdf = Nn['Principled BSDF']
    ti = Nn.new('ShaderNodeTexImage'); ti.image = sheet; ti.interpolation = 'Closest'
    mul = Nn.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    Ln.new(ti.outputs['Color'], mul.inputs[6])
    lin = [srgb_to_lin(v) for v in tint]
    mul.inputs[7].default_value = (*[min(4, l / max(mm, 1e-3)) for l, mm in zip(lin, mean)], 1)
    Ln.new(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.8
    # a hard edge, like the game's alpha test
    gt = Nn.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.4
    Ln.new(ti.outputs['Alpha'], gt.inputs[0])
    Ln.new(gt.outputs[0], bsdf.inputs['Alpha'])
    # light through the leaves
    try:
        bsdf.inputs['Transmission Weight'].default_value = 0.0
        bsdf.inputs['Subsurface Weight'].default_value = 0.0
    except KeyError:
        pass
    return m


# ---------------------------------------------------------------- export
def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_materials='NONE',
                              export_texcoords=True, export_normals=True, export_yup=True, export_apply=True,
                              export_animations=False, export_skins=False, export_morph=False)


def tri_count(objs):
    t = 0
    for o in objs:
        for p in o.data.polygons:
            t += len(p.vertices) - 2
    return t


IMP = 256          # picture size for far trees
EL = 0.3           # pictures are taken a little from above (radians), as the game's own


def picture_setup():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 2
    sc.cycles.transparent_max_bounces = 48
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = IMP
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('sky'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.85
    sc.world = w
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 1.6
    so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
    so.rotation_euler = (0.5, 0.25, 0.4)
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
    sc.camera = co
    return co


def picture(co, objs, yaw, path):
    """A picture of a tree seen from the side (yaw), a little from above.
    Returns its frame on the card: (x0, x1, yb, yt) in metres."""
    co_ = []
    for o in objs:
        a = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', a)
        co_.append(a.reshape(-1, 3))
    P = np.concatenate(co_)
    W = 2 * float(np.abs(P[:, :2]).max())
    Ht = float(P[:, 2].max())
    cosE, sinE = math.cos(EL), math.sin(EL)
    vis = Ht * cosE + W * sinE
    S = max(W, vis) * 1.04
    bottom = -W * 0.5 * sinE - 0.02 * S
    # the camera looks toward the tree from direction yaw, tipped down by EL;
    # the frame's middle sits at height (bottom + S/2) on the picture plane
    d = Vector((math.cos(yaw) * cosE, math.sin(yaw) * cosE, sinE))
    up = Vector((-math.cos(yaw) * sinE, -math.sin(yaw) * sinE, cosE))
    centre = up * (bottom + S / 2)
    co.data.ortho_scale = S
    co.location = centre + d * 200
    co.data.clip_end = 500
    co.rotation_mode = 'QUATERNION'
    co.rotation_quaternion = (-d).to_track_quat('-Z', 'Y')
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return (-S / 2, S / 2, bottom / cosE, (bottom + S) / cosE)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    names = argv or list(SP)
    reset_scene()
    sheet_path = os.path.join(OUT, 'foliage_c.png')
    meta = json.load(open(os.path.join(OUT, 'foliage.json')))
    co = picture_setup()
    sheet = load_image(sheet_path)
    sheet.alpha_mode = 'STRAIGHT'
    tmp = os.path.join(SRC, 'imp'); os.makedirs(tmp, exist_ok=True)
    barks = {}
    index = {}
    pics = []
    for name in names:
        sp = SP[name]
        if sp['bark'] not in barks:
            ph = polyhaven(sp['bark'])
            for k in ('c', 'n'):
                dst = os.path.join(BARKS, f"{sp['bark']}_{k}.jpg")
                if not os.path.exists(dst):
                    resize_jpg(ph[k], dst, 512, k == 'n')
            barks[sp['bark']] = ph
        bm = bark_material(name, barks[sp['bark']], hexrgb(sp['barkc']))
        lm = leaf_material(name, sheet, hexrgb(sp['leaf']), meta['mean'][sp['tile']])
        objs_all = []
        info = {'H': sp['H'], 'bark': sp['bark'], 'tile': sp['tile'], 'forms': {}}
        for fname, form in FORMS.items():
            T = grow(name, form, hash((name, fname)) & 0xffff)
            crown_mid = Vector((0, 0, sp['H'] * (1 - 0.5 * (sp['crown'][0] + (sp['crown'][1] - sp['crown'][0]) * (form + 1) / 2))))
            objs = []
            tris = {}
            for lod in (0, 1):
                b = make_obj(f'{fname}_lod{lod}_bark', bark_mesh(T, lod), bm)
                l = make_obj(f'{fname}_lod{lod}_leaf', leaf_mesh(T, lod, crown_mid), lm)
                objs += [b, l]
                tris[f'lod{lod}'] = tri_count([b, l])
            objs_all += objs
            # pictures from the front and from the side, of the full model
            lod0 = [o for o in objs if '_lod0_' in o.name]
            for o in objs:
                o.hide_render = o not in lod0
            frames = []
            for view, yaw in (('front', -math.pi / 2), ('side', 0.0)):
                p = os.path.join(tmp, f'{name}_{fname}_{view}.png')
                frames.append(picture(co, lod0, yaw, p))
                pics.append((name, fname, view, p))
            if os.environ.get('FLORA_BIG'):      # a large picture, for checking by eye
                sc = bpy.context.scene
                sc.render.resolution_x = sc.render.resolution_y = 900
                picture(co, objs[:2], -math.pi / 2, os.path.join(tmp, f'{name}_{fname}_big.png'))
                sc.render.resolution_x = sc.render.resolution_y = IMP
            for o in objs:
                o.hide_render = True
            info['forms'][fname] = {'tris': tris, 'frame': [round(v, 3) for v in frames[0]], 'frame_side': [round(v, 3) for v in frames[1]]}
            print('tree', name, fname, tris, 'cards', len(T.cards))
        export(os.path.join(TREES, f'{name}.glb'), objs_all)
        for o in objs_all:
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        index[name] = info
    # the pictures, in one atlas
    old = {}
    ip = os.path.join(OUT, 'impostors.json')
    if argv and os.path.exists(ip):
        old = json.load(open(ip))
    allpics = {}
    for s, inf in old.get('trees', {}).items():
        for fname in inf['forms']:
            for view in ('front', 'side'):
                allpics[(s, fname, view)] = os.path.join(tmp, f'{s}_{fname}_{view}.png')
    for (s, fname, view, p) in pics:
        allpics[(s, fname, view)] = p
    trees = dict(old.get('trees', {})); trees.update(index)
    keys = sorted(allpics)
    cols = 12
    rows = (len(keys) + cols - 1) // cols
    A = np.zeros((rows * IMP, cols * IMP, 4), np.float32)
    for i, k in enumerate(keys):
        img = image_np(allpics[k])
        a = img[..., 3:4]
        rgb = np.where(a > 1e-3, img[..., :3] / np.maximum(a, 1e-3), 0)
        # colour spread into the clear parts, so blurred edges keep it far away
        mean = rgb[a[..., 0] > 0.5].mean(axis=0) if (a > 0.5).any() else np.zeros(3)
        rgb = np.where(a > 1e-3, rgb, mean)
        c, r = i % cols, i // cols
        y0 = (rows - 1 - r) * IMP
        A[y0:y0 + IMP, c * IMP:(c + 1) * IMP, :3] = rgb
        A[y0:y0 + IMP, c * IMP:(c + 1) * IMP, 3] = a[..., 0]
        s, fname, view = k
        trees[s]['forms'][fname]['tile_' + view] = [c, r]
    save_np(A, os.path.join(OUT, 'impostors.png'))
    json.dump({'cols': cols, 'rows': rows, 'el': EL, 'trees': trees}, open(ip, 'w'), indent=1)
    print('done trees', len(keys), 'pictures')


if __name__ == '__main__':
    main()
