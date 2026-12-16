# The foliage sheet: each tile is a small 3D twig built here from CC0 photos
# of real leaves and needles (ambientCG PineNeedles001, LeafSet019, LeafSet016,
# LeafSet009, Foliage008) or from modelled leaflets (palm, fern, willow,
# acacia, kelp, lily, reed), rendered from above with Cycles:
#   assets/flora/foliage_c.png  colour (pale: the game tints it per species) and see-through
#   assets/flora/foliage_n.png  relief (tangent-space normals, OpenGL style)
#   assets/flora/foliage_s.png  a filled outline of each tile, for sun shadows
# Every tile is a card: its twig starts at the left edge (u = 0) and grows
# to the right; the card's face is the side seen from above.
# Run: "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/flora_cards.py

import bpy, os, sys, math, random
import numpy as np
from mathutils import Vector, Matrix, Euler
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flora_common import *

TILE = 512


# ---------------------------------------------------------------- materials
def mat_photo(name, src, pass_):
    """A leaf material from an atlas photo: colour or relief, with its see-through."""
    m = bpy.data.materials.new(f'{name}_{pass_}')
    m.use_nodes = True
    nt = m.node_tree; N_ = nt.nodes; L = nt.links
    N_.clear()
    out = N_.new('ShaderNodeOutputMaterial')
    uv = N_.new('ShaderNodeUVMap')
    tc = N_.new('ShaderNodeTexImage'); tc.image = load_image(src['Color'])
    to = N_.new('ShaderNodeTexImage'); to.image = load_image(src['Opacity'], True)
    for t in (tc, to):
        L.new(uv.outputs['UV'], t.inputs['Vector'])
    tr = N_.new('ShaderNodeBsdfTransparent')
    em = N_.new('ShaderNodeEmission')
    mix = N_.new('ShaderNodeMixShader')
    L.new(to.outputs['Color'], mix.inputs['Fac'])
    L.new(tr.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2])
    L.new(mix.outputs[0], out.inputs['Surface'])
    if pass_ == 'c':
        L.new(shade_of(nt, tc.outputs['Color']), em.inputs['Color'])
    else:
        tn = N_.new('ShaderNodeTexImage'); tn.image = load_image(src['NormalGL'], True)
        L.new(uv.outputs['UV'], tn.inputs['Vector'])
        nm = N_.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
        L.new(tn.outputs['Color'], nm.inputs['Color'])
        L.new(encode_normal(nt, nm.outputs['Normal']), em.inputs['Color'])
    return m


def mat_flat(name, rgb, pass_, vary=0.12):
    """A modelled leaf: a plain colour (with the same depth shading), or its normal."""
    m = bpy.data.materials.new(f'{name}_{pass_}')
    m.use_nodes = True
    nt = m.node_tree; N_ = nt.nodes; L = nt.links
    N_.clear()
    out = N_.new('ShaderNodeOutputMaterial')
    em = N_.new('ShaderNodeEmission')
    L.new(em.outputs[0], out.inputs['Surface'])
    if pass_ == 'c':
        col = N_.new('ShaderNodeRGB'); col.outputs[0].default_value = (*rgb, 1)
        # a little colour change from leaf to leaf, lighter toward the tips
        oi = N_.new('ShaderNodeObjectInfo')
        mr = N_.new('ShaderNodeMath'); mr.operation = 'MULTIPLY_ADD'
        mr.inputs[1].default_value = 2 * vary; mr.inputs[2].default_value = 1 - vary
        L.new(oi.outputs['Random'], mr.inputs[0])
        mul = N_.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'
        L.new(col.outputs[0], mul.inputs[0]); L.new(mr.outputs[0], mul.inputs['Scale'])
        L.new(shade_of(nt, mul.outputs[0]), em.inputs['Color'])
    else:
        g = N_.new('ShaderNodeNewGeometry')
        L.new(encode_normal(nt, g.outputs['Normal']), em.inputs['Color'])
    return m


def shade_of(nt, color_socket):
    """Darker the deeper a leaf lies in the twig (farther from the viewer above):
    the card keeps the look of a layered spray."""
    N_ = nt.nodes; L = nt.links
    g = N_.new('ShaderNodeNewGeometry')
    sep = N_.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Position'], sep.inputs[0])
    mr = N_.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -0.12; mr.inputs['From Max'].default_value = 0.1
    mr.inputs['To Min'].default_value = 0.62; mr.inputs['To Max'].default_value = 1.0
    L.new(sep.outputs['Z'], mr.inputs['Value'])
    sc = N_.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'
    L.new(color_socket, sc.inputs[0]); L.new(mr.outputs['Result'], sc.inputs['Scale'])
    return sc.outputs[0]


def encode_normal(nt, vec_socket):
    N_ = nt.nodes; L = nt.links
    ma = N_.new('ShaderNodeVectorMath'); ma.operation = 'MULTIPLY_ADD'
    ma.inputs[1].default_value = (0.5, 0.5, 0.5); ma.inputs[2].default_value = (0.5, 0.5, 0.5)
    L.new(vec_socket, ma.inputs[0])
    return ma.outputs[0]


# ---------------------------------------------------------------- meshes
def leaf_mesh(name, length, width, uvbox, axis='right', bend=0.15, fold=0.1, nx=6, ny=3):
    """A curved leaf (or spray) card: base at the origin, tip along +x,
    uvbox = the piece's box in its atlas; axis: which way the piece points there."""
    u0, v0, u1, v1 = uvbox
    verts, uvs, faces = [], [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            s, t = i / nx, j / ny - 0.5
            x, y = s * length, t * width
            z = -bend * length * s * s + fold * width * abs(t)
            verts.append((x, y, z))
            if axis == 'right':
                uvs.append((u0 + (u1 - u0) * s, v0 + (v1 - v0) * (t + 0.5)))
            elif axis == 'left':  # base at the right of the box
                uvs.append((u1 - (u1 - u0) * s, v0 + (v1 - v0) * (0.5 - t)))
            else:  # 'up': base at the bottom of the box
                uvs.append((u0 + (u1 - u0) * (0.5 - t), v0 + (v1 - v0) * s))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        for li in p.loop_indices:
            uvl.data[li].uv = uvs[me.loops[li].vertex_index]
    me.shade_smooth() if hasattr(me, 'shade_smooth') else None
    return me


def strap_mesh(name, outline, segs=8):
    """A modelled leaf from its half-widths along its length: outline(s) -> (half width, z)."""
    verts, faces = [], []
    for k in range(segs + 1):
        s = k / segs
        w, z = outline(s)
        verts += [(s, -w, z), (s, 0, z + 0.25 * w), (s, w, z)]
    for k in range(segs):
        a = k * 3
        faces += [(a, a + 3, a + 4, a + 1), (a + 1, a + 4, a + 5, a + 2)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    return me


def tube_mesh(name, pts, r0, r1, sides=6):
    verts, faces = [], []
    for k, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(k + 1, len(pts) - 1)]) - Vector(pts[max(k - 1, 0)])).normalized()
        n = d.orthogonal().normalized(); b = d.cross(n)
        r = r0 + (r1 - r0) * k / (len(pts) - 1)
        for s in range(sides):
            a = s / sides * 2 * math.pi
            verts.append(p + (n * math.cos(a) + b * math.sin(a)) * r)
    for k in range(len(pts) - 1):
        for s in range(sides):
            a, b = k * sides + s, k * sides + (s + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    return me


class Card:
    """The objects of one tile, with their colour and normal materials."""
    def __init__(self):
        self.objs = []

    def add(self, me, mats, mtx):
        ob = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.matrix_world = mtx
        ob.data.materials.append(mats['c'])
        self.objs.append((ob, mats))
        return ob

    def set_pass(self, p):
        for ob, mats in self.objs:
            ob.data.materials[0] = mats[p]

    def clear(self):
        for ob, _ in self.objs:
            me = ob.data
            bpy.data.objects.remove(ob)
            if me.users == 0:
                bpy.data.meshes.remove(me)
        self.objs = []


def place(pos, yaw, pitch=0.0, roll=0.0, scale=1.0):
    """A leaf's frame: at pos, pointing yaw (radians, from +x toward +y), tipped
    up/down by pitch, turned about its own axis by roll."""
    return Matrix.Translation(Vector(pos)) @ Euler((roll, -pitch, yaw), 'ZYX').to_matrix().to_4x4() @ Matrix.Scale(scale, 4)


def twig(card, pts, r0, r1, mats):
    card.add(tube_mesh('twig', pts, r0, r1), mats, Matrix.Identity(4))


# ---------------------------------------------------------------- the tiles
def build_tile(name, card, rnd, src, mats_of):
    bark = mats_of('twig', None, (0.30, 0.22, 0.15))
    if name in ('fir', 'spruce', 'larch'):
        # flat sprays along a twig, the side ones swept forward, layered
        sp = src['LeafSet019']
        m = mats_of('sp', sp)
        boxes = sp['boxes'][:3]
        twig(card, [(-0.5, 0, 0), (0.0, 0.01, 0), (0.42, 0.03, -0.02)], 0.008, 0.003, bark)
        n = 9 if name == 'fir' else 13
        for k in range(n):
            t = k / (n - 1)
            x = -0.45 + 0.78 * t
            side = 1 if k % 2 else -1
            L = (0.5 - 0.28 * t) * (0.85 + 0.3 * rnd.random()) * (0.8 if name == 'spruce' else 1)
            ang = side * math.radians(38 + 22 * rnd.random()) * (1 - 0.5 * t)
            b = boxes[rnd.randrange(len(boxes))]
            asp = (b[3] - b[1]) / (b[2] - b[0])
            z = (rnd.random() - 0.5) * 0.08 - (0.04 if name == 'spruce' and k % 3 == 0 else 0)
            card.add(leaf_mesh('spray', L, L * asp * 1.6, b, 'left', bend=0.12, fold=0.15),
                     m, place((x, 0.01 * t, z), ang, rnd.uniform(-0.1, 0.15), rnd.uniform(-0.4, 0.4)))
        b = boxes[0]
        card.add(leaf_mesh('spray', 0.55, 0.55 * (b[3] - b[1]) / (b[2] - b[0]) * 1.6, b, 'left', 0.1, 0.15), m, place((-0.08, 0.01, 0.05), 0.03))
    elif name == 'pine':
        # tufts of long needles at the shoot tips, spread like brushes
        pn = src['PineNeedles001']
        m = mats_of('pn', pn)
        boxes = pn['boxes'][:10]
        shoots = [[(-0.5, 0, 0), (-0.1, 0.0, 0), (0.18, 0.02, 0.02)], [(-0.25, 0, 0), (-0.05, 0.12, 0), (0.08, 0.27, 0.0)], [(-0.2, 0, 0), (0.0, -0.13, 0), (0.1, -0.26, 0.0)]]
        for pts in shoots:
            twig(card, pts, 0.012, 0.006, bark)
            tip, prev = Vector(pts[-1]), Vector(pts[-2])
            d = (tip - prev).normalized()
            base = math.atan2(d.y, d.x)
            for k in range(110):
                f = rnd.random()
                p = prev.lerp(tip, 0.35 + 0.65 * f)
                spread = (rnd.random() - 0.5) * 2.6
                b = boxes[rnd.randrange(len(boxes))]
                asp = (b[3] - b[1]) / (b[2] - b[0])
                L = rnd.uniform(0.2, 0.3)
                card.add(leaf_mesh('ndl', L, L * asp * 1.4, b, 'right', bend=0.05, fold=0.0, nx=4, ny=1), m,
                         place(p, base + spread * 0.75, rnd.uniform(-0.6, 0.6), rnd.uniform(0, 6.28)))
    elif name in ('oak', 'broad', 'small', 'bigleaf'):
        key = 'LeafSet016' if name == 'oak' else 'LeafSet009'
        lf = src[key]
        m = mats_of(key, lf)
        boxes = lf['boxes'][:8]
        n, size = {'oak': (20, 0.24), 'broad': (22, 0.24), 'small': (46, 0.13), 'bigleaf': (9, 0.42)}[name]
        # a forked twig, leaves on short stalks all along it, turned to the light
        main = [(-0.5, 0, 0), (-0.1, 0.02, 0.01), (0.3, 0.06, 0.02)]
        forks = [main, [(-0.2, 0.01, 0), (0.05, 0.2, 0.01)], [(-0.05, 0.03, 0), (0.18, -0.18, 0.01)]]
        for f in forks:
            twig(card, f, 0.01, 0.004, bark)
        for k in range(n):
            f = forks[k % 3] if name != 'bigleaf' else forks[0]
            s = rnd.random()
            a, b2 = Vector(f[0]), Vector(f[-1])
            p = a.lerp(b2, 0.25 + 0.75 * s)
            d = (b2 - a).normalized()
            base = math.atan2(d.y, d.x)
            side = 1 if k % 2 else -1
            yaw = base + side * rnd.uniform(0.4, 1.2)
            b = boxes[rnd.randrange(len(boxes))]
            asp = (b[2] - b[0]) / (b[3] - b[1])     # leaves stand upright in these atlases
            L = size * rnd.uniform(0.8, 1.15)
            card.add(leaf_mesh('leaf', L, L * asp, b, 'up', bend=0.18, fold=0.18), m,
                     place(p + Vector((0, 0, rnd.uniform(-0.06, 0.06))), yaw, rnd.uniform(-0.3, 0.2), rnd.uniform(-0.5, 0.5)))
    elif name == 'willow':
        # long thin hanging shoots with narrow leaves
        m = mats_of('wl', None, (0.55, 0.68, 0.36))
        for st in range(7):
            y0 = -0.35 + 0.7 * st / 6 + rnd.uniform(-0.04, 0.04)
            pts = [(-0.5, y0 * 0.4, 0), (0.0, y0 * 0.8, -0.02), (0.48, y0, -0.05)]
            twig(card, pts, 0.004, 0.002, bark)
            for k in range(26):
                s = rnd.random()
                p = Vector(pts[0]).lerp(Vector(pts[2]), s)
                side = 1 if k % 2 else -1
                me = strap_mesh('wleaf', lambda u: (0.05 * math.sin(math.pi * min(1, u * 1.1)) ** 0.8, -0.03 * u * u))
                card.add(me, m, place(p, side * rnd.uniform(0.3, 0.7), 0, rnd.uniform(-0.4, 0.4), rnd.uniform(0.12, 0.17)))
    elif name == 'acacia':
        # twice-divided leaves: little leaflets on side ribs, in flat sprays
        m = mats_of('ac', None, (0.58, 0.68, 0.38), 0.1)
        twig(card, [(-0.5, 0, 0), (0.45, 0.02, 0)], 0.006, 0.003, bark)
        for k in range(14):
            x = -0.4 + 0.8 * k / 13
            for side in (-1, 1):
                ang = side * rnd.uniform(0.7, 1.1)
                L = 0.3 * (1 - 0.4 * abs(k / 13 - 0.4))
                d = Vector((math.cos(ang), math.sin(ang), 0))
                for j in range(14):
                    p = Vector((x, 0, 0)) + d * (L * (j + 0.5) / 14)
                    for s2 in (-1, 1):
                        me = strap_mesh('lflt', lambda u: (0.3 * math.sin(math.pi * u), 0.0), 3)
                        card.add(me, m, place(p + Vector((0, 0, rnd.uniform(-0.01, 0.01))), ang + s2 * 1.2, 0, 0, 0.035))
    elif name == 'palm':
        # a frond: a midrib along the card, long leaflets angled forward
        m = mats_of('pf', None, (0.55, 0.7, 0.35), 0.08)
        twig(card, [(-0.5, 0, 0), (0.48, 0, 0)], 0.008, 0.002, mats_of('rib', None, (0.62, 0.62, 0.4)))
        for k in range(64):
            x = -0.46 + 0.92 * k / 63
            L = 0.47 * math.sin(math.pi * min(1, 0.12 + 0.95 * (k / 63))) ** 0.6
            for side in (-1, 1):
                me = strap_mesh('pl', lambda u: (0.035 * math.sin(math.pi * min(1, u * 1.05)) ** 0.5, -0.12 * u * u))
                card.add(me, m, place((x, 0, 0), side * rnd.uniform(0.75, 0.95), 0, side * 0.3, L))
    elif name == 'fern':
        # a fern frond: pinnae of rounded lobes along a midrib, shorter at both ends
        m = mats_of('fn', None, (0.5, 0.72, 0.33), 0.06)
        twig(card, [(-0.5, 0, 0), (0.48, 0, 0)], 0.006, 0.002, mats_of('frib', None, (0.45, 0.5, 0.25)))
        for k in range(34):
            x = -0.44 + 0.9 * k / 33
            L = 0.46 * math.sin(math.pi * min(1, 0.15 + 0.9 * (k / 33))) ** 0.7
            for side in (-1, 1):
                me = strap_mesh('pinna', lambda u: (0.11 * (1 - u) * (0.75 + 0.25 * math.cos(u * 40)), -0.05 * u * u), 16)
                card.add(me, m, place((x, 0, 0), side * 1.0, 0, 0, L))
    elif name == 'grass':
        g = src['Foliage008']
        m = mats_of('gr', g)
        card.add(leaf_mesh('grass', 1.0, 1.0, (0, 0, 1, 1), 'right', 0, 0, 1, 1), m, place((-0.5, 0, 0), 0))
    elif name == 'lily':
        m = mats_of('lp', None, (0.38, 0.58, 0.26), 0.05)
        verts, faces = [(0, 0, 0)], []
        for k in range(41):
            a = 0.18 + (2 * math.pi - 0.36) * k / 40
            verts.append((0.46 * math.cos(a), 0.46 * math.sin(a), 0.0))
        for k in range(40):
            faces.append((0, k + 1, k + 2))
        me = bpy.data.meshes.new('pad'); me.from_pydata(verts, [], faces)
        card.add(me, m, Matrix.Identity(4))
        vm = mats_of('lv', None, (0.6, 0.7, 0.4))
        for k in range(14):
            a = 0.25 + (2 * math.pi - 0.5) * k / 13
            twig(card, [(0, 0, 0.002), (0.43 * math.cos(a), 0.43 * math.sin(a), 0.002)], 0.004, 0.002, vm)
    elif name == 'kelp':
        m = mats_of('kp', None, (0.62, 0.52, 0.24), 0.08)
        for k in range(3):
            me = strap_mesh('blade', lambda u: (0.13 * math.sin(math.pi * min(1, 0.1 + u)) ** 0.5 * (1 + 0.15 * math.sin(u * 50)), 0.02 * math.sin(u * 30)), 40)
            card.add(me, m, place((-0.5, (k - 1) * 0.25, k * 0.01), (k - 1) * 0.08, 0, 0, 1.0))
    elif name == 'reed':
        m = mats_of('rd', None, (0.6, 0.66, 0.38), 0.12)
        for k in range(9):
            me = strap_mesh('rb', lambda u: (0.025 * (1 - u) ** 0.6, 0.0), 6)
            card.add(me, m, place((-0.5, (k - 4) * 0.1, k * 0.002), (k - 4) * 0.04, 0, 0, 1.0))


# ---------------------------------------------------------------- render and assemble
def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 12
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.transparent_max_bounces = 64
    sc.cycles.filter_width = 1.0
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = TILE
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 1.0
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
    co.location = (0, 0, 5)
    sc.camera = co
    return sc


def render_to(path, view):
    sc = bpy.context.scene
    sc.view_settings.view_transform = view
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def bleed(rgb, alpha, steps=24):
    """Spread colour into the see-through parts, so blurred edges far away keep it."""
    out = rgb.copy(); filled = alpha > 0.02
    for _ in range(steps):
        acc = np.zeros_like(out); cnt = np.zeros(alpha.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(filled, dy, 0), dx, 1)
            acc += np.roll(np.roll(out, dy, 0), dx, 1) * sh[..., None]
            cnt += sh
        grow = (~filled) & (cnt > 0)
        out[grow] = acc[grow] / cnt[grow][:, None]
        filled = filled | grow
    return out


def main():
    reset_scene()
    setup_render()
    rnd = random.Random(7)
    src = {}
    for a in ('PineNeedles001', 'LeafSet019', 'LeafSet016', 'LeafSet009', 'Foliage008'):
        src[a] = acg(a)
        src[a]['boxes'] = components(src[a]['Opacity'])
        print('source', a, len(src[a]['boxes']), 'pieces')
    cache = {}

    def mats_of(key, s, rgb=None, vary=0.12):
        k = (key, rgb)
        if k not in cache:
            cache[k] = {p: (mat_photo(key, s, p) if s else mat_flat(key, rgb, p, vary)) for p in ('c', 'n')}
        return cache[k]

    tmp = os.path.join(SRC, 'render')
    os.makedirs(tmp, exist_ok=True)
    S = TILE * N
    C = np.zeros((S, S, 4), np.float32)
    Nm = np.zeros((S, S, 4), np.float32); Nm[..., :3] = (0.5, 0.5, 1.0)
    Sh = np.zeros((S, S, 4), np.float32); Sh[..., :3] = 1
    means = {}
    for name in TILES:
        card = Card()
        build_tile(name, card, rnd, src, mats_of)
        if not card.objs:
            continue
        pc, pn = os.path.join(tmp, name + '_c.png'), os.path.join(tmp, name + '_n.png')
        card.set_pass('c'); render_to(pc, 'Standard')
        card.set_pass('n'); render_to(pn, 'Raw')
        card.clear()
        c = image_np(pc); n = image_np(pn, True)
        a = c[..., 3]
        rgb = np.where(a[..., None] > 1e-3, c[..., :3] / np.maximum(a[..., None], 1e-3), 0)  # un-premultiply
        # the tile's average colour (linear light): the game tints each species
        # by its own colour divided by this, keeping the photo's variation
        w = a > 0.5
        lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
        means[name] = [round(float(v), 4) for v in (lin[w].mean(axis=0) if w.any() else np.ones(3))]
        rgb = bleed(rgb, a)
        nrm = np.where(a[..., None] > 1e-3, n[..., :3] / np.maximum(n[..., 3:4], 1e-3), (0.5, 0.5, 1.0))
        nrm = bleed(nrm, a)
        # shadow outline: the see-through grown and smoothed into a blob
        sa = a.copy()
        for _ in range(10):
            sa = np.maximum.reduce([sa, np.roll(sa, 2, 0), np.roll(sa, -2, 0), np.roll(sa, 2, 1), np.roll(sa, -2, 1)])
        for _ in range(4):
            sa = (sa + np.roll(sa, 3, 0) + np.roll(sa, -3, 0) + np.roll(sa, 3, 1) + np.roll(sa, -3, 1)) / 5
        t = TILES.index(name)
        x0 = (t % N) * TILE; y0 = (N - 1 - t // N) * TILE   # rows counted from the bottom
        C[y0:y0 + TILE, x0:x0 + TILE, :3] = rgb; C[y0:y0 + TILE, x0:x0 + TILE, 3] = a
        Nm[y0:y0 + TILE, x0:x0 + TILE, :3] = nrm; Nm[y0:y0 + TILE, x0:x0 + TILE, 3] = 1
        Sh[y0:y0 + TILE, x0:x0 + TILE, 3] = sa
        print('tile', name, 'cover', float((a > 0.5).mean()))
    save_np(C, os.path.join(OUT, 'foliage_c.png'))
    save_np(Nm, os.path.join(OUT, 'foliage_n.png'), True)
    Sh2 = Sh.reshape(S // 4, 4, S // 4, 4, 4).mean(axis=(1, 3))   # the outline needs little detail
    save_np(Sh2, os.path.join(OUT, 'foliage_s.png'), True)
    with open(os.path.join(OUT, 'foliage.json'), 'w') as f:
        json.dump({'tiles': TILES, 'grid': N, 'mean': means}, f, indent=1)
    print('done foliage sheet')


main()
