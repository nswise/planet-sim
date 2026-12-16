"""Build all 18 sculpted geological rock shapes (rocks-v1) in Blender 5.3.

Run headless:
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/build_rocks.py

Outputs:
    assets/rocks/<shape>.glb   (4 meshes: lod0 ~1500 tris, lod1 ~400, lod2 ~100, lod3 ~24,
                                with baked crevice ambient occlusion in COLOR_0)
    assets/rocks/registry.json (format: rocks-v1, consumed by tools/pack-rocks.mjs & rocks.js)
"""
import os, sys, math, json, random
import bpy
import bmesh
from mathutils import Vector, Matrix, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'rocks')
os.makedirs(OUT_DIR, exist_ok=True)

SHAPES = [
    'block', 'block_long', 'wedge', 'corestone',
    'cobble', 'round', 'lumpy', 'slab', 'slab_thick',
    'split', 'split_tall', 'shard', 'scoria', 'bomb',
    'stack', 'table', 'column', 'column_stub',
]
LOD_TRIS = [1400, 380, 96, 26]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def plane_cut_bmesh(bm, planes, k=0.05):
    """Sculpt angular fracture planes with soft weathering bevels (smooth-min)."""
    for v in bm.verts:
        d = v.co.normalized()
        rs = []
        rmin = 1e9
        for n, h in planes:
            c = d.dot(n)
            ri = h / c if c > 1e-3 else 1e9
            rs.append(ri)
            if ri < rmin:
                rmin = ri
        s = 0.0
        for ri in rs:
            s += math.exp(-(ri - rmin) / max(k, 1e-4))
        r = min(1.65, rmin - k * math.log(max(s, 1e-9)))
        v.co = d * r


def rand_unit(rng):
    z = rng.uniform(-1.0, 1.0)
    a = rng.uniform(0.0, math.tau)
    r = math.sqrt(max(0.0, 1.0 - z * z))
    return Vector((r * math.cos(a), r * math.sin(a), z))


def build_base_rock(name, seed):
    rng = random.Random(seed)
    bm = bmesh.new()
    # High-res subdivided icosphere (~5120 tris) for crisp fracture ridges before decimation
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)

    planes = []
    k = 0.035
    scale = Vector((1.0, 1.0, 1.0))  # Blender Z is up!
    amp1, freq1 = 0.055, 2.1
    amp2, freq2 = 0.018, 6.8
    ridge_amp = 0.03
    strat_amp = 0.0
    flat_base = 0.5
    split_cfg = None
    notches = None
    spindle = False

    def add_box(jit, h0, h1):
        rx = rng.uniform(-jit, jit)
        rz = rng.uniform(0, math.tau)
        rot = Matrix.Rotation(rz, 3, 'Z') @ Matrix.Rotation(rx, 3, 'X')
        for axis in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
            n = (rot @ Vector(axis) + Vector((rng.uniform(-jit, jit) * 0.4, rng.uniform(-jit, jit) * 0.4, rng.uniform(-jit, jit) * 0.4))).normalized()
            planes.append((n, rng.uniform(h0, h1)))

    def add_cuts(cnt, h0, h1):
        for _ in range(cnt):
            planes.append((rand_unit(rng), rng.uniform(h0, h1)))

    if name == 'block':
        add_box(0.28, 0.64, 0.86); add_cuts(6, 0.78, 0.98); k = 0.025; ridge_amp = 0.045
    elif name == 'block_long':
        add_box(0.24, 0.62, 0.84); add_cuts(5, 0.76, 0.96); k = 0.025; scale = Vector((1.65, 0.85, 0.74)); ridge_amp = 0.04
    elif name == 'wedge':
        add_box(0.25, 0.62, 0.86); planes.append((Vector((0.56, 0.08, 0.82)).normalized(), 0.44))
        add_cuts(4, 0.78, 0.98); k = 0.025; scale = Vector((1.22, 0.92, 0.98)); ridge_amp = 0.04
    elif name == 'corestone':
        add_box(0.35, 0.64, 0.82); add_cuts(5, 0.76, 0.95); k = 0.14; scale = Vector((1.14, 1.0, 0.84)); amp1 = 0.075
    elif name == 'cobble':
        add_cuts(4, 0.84, 0.98); k = 0.28; scale = Vector((1.05, 0.80, 0.50)); amp1 = 0.032; amp2 = 0.006; ridge_amp = 0.0
    elif name == 'round':
        add_cuts(5, 0.76, 0.94); k = 0.22; scale = Vector((1.04, 0.92, 0.78)); amp1 = 0.07; ridge_amp = 0.01
    elif name == 'lumpy':
        add_cuts(4, 0.80, 0.96); k = 0.18; scale = Vector((1.02, 0.95, 0.82)); amp1 = 0.16; freq1 = 1.65; amp2 = 0.035
    elif name == 'slab':
        add_box(0.14, 0.64, 0.90); add_cuts(6, 0.76, 0.95); k = 0.018; scale = Vector((1.18, 1.02, 0.25)); strat_amp = 0.03; amp1 = 0.03
    elif name == 'slab_thick':
        add_box(0.18, 0.62, 0.86); add_cuts(5, 0.76, 0.95); k = 0.022; scale = Vector((1.12, 0.96, 0.50)); strat_amp = 0.04
    elif name == 'split':
        add_box(0.34, 0.65, 0.82); add_cuts(4, 0.78, 0.95); k = 0.11; scale = Vector((1.10, 1.0, 0.84))
        split_cfg = (Vector((0.94, 0.30, 0.10)).normalized(), 0.055, 0.48, 0.055)
    elif name == 'split_tall':
        add_box(0.28, 0.65, 0.82); add_cuts(4, 0.78, 0.95); k = 0.09; scale = Vector((0.86, 0.82, 1.38))
        split_cfg = (Vector((0.90, 0.42, -0.05)).normalized(), 0.048, 0.52, 0.048)
    elif name == 'shard':
        add_cuts(14, 0.54, 0.88); k = 0.012; scale = Vector((1.12, 0.90, 0.78)); amp1 = 0.024; ridge_amp = 0.055
    elif name == 'scoria':
        add_cuts(11, 0.58, 0.90); k = 0.04; scale = Vector((1.02, 0.92, 0.76)); amp1 = 0.11; freq1 = 3.1; amp2 = 0.065; freq2 = 10.5
    elif name == 'bomb':
        spindle = True; scale = Vector((1.05, 0.54, 0.50)); amp1 = 0.045; amp2 = 0.03; freq2 = 9.0
    elif name == 'stack':
        turn = rng.uniform(0, math.tau)
        for i in range(6):
            a = turn + (i / 6.0) * math.tau + rng.uniform(-0.22, 0.22)
            planes.append((Vector((math.cos(a), math.sin(a), rng.uniform(-0.08, 0.08))).normalized(), rng.uniform(0.74, 0.96)))
        planes.append((Vector((0.0, 0.12, 0.99)).normalized(), 0.90))
        planes.append((Vector((0.0, 0.0, -1.0)), 0.95))
        k = 0.025; scale = Vector((1.0, 0.95, 3.15)); strat_amp = 0.05; flat_base = 0.0
        notches = [(-0.82, 0.055, 0.20), (-0.34, 0.028, 0.08), (0.18, 0.028, 0.08)]
    elif name == 'table':
        add_box(0.12, 0.65, 0.90); planes.append((Vector((0, 0, 1)), 0.42)); add_cuts(4, 0.80, 0.98)
        k = 0.025; scale = Vector((1.24, 1.06, 0.70)); strat_amp = 0.035
    elif name == 'column':
        for i in range(6):
            a = -math.pi / 2 + (i / 6.0) * math.tau + rng.uniform(-0.05, 0.05)
            planes.append((Vector((rng.uniform(-0.03, 0.03), math.sin(a), math.cos(a))).normalized(), rng.uniform(0.39, 0.44)))
        for sx in (1.0, -1.0):
            planes.append((Vector((sx, rng.uniform(-0.28, 0.28), rng.uniform(-0.28, 0.28))).normalized(), rng.uniform(0.88, 1.0)))
        k = 0.010; amp1 = 0.014; amp2 = 0.008; ridge_amp = 0.01; flat_base = 0.0
    elif name == 'column_stub':
        turn = rng.uniform(0, math.tau)
        for i in range(6):
            a = turn + (i / 6.0) * math.tau + rng.uniform(-0.05, 0.05)
            planes.append((Vector((math.cos(a), math.sin(a), rng.uniform(-0.03, 0.03))).normalized(), rng.uniform(0.60, 0.66)))
        planes.append((Vector((rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22), 1.0)).normalized(), rng.uniform(0.54, 0.72)))
        planes.append((Vector((0, 0, -1)), 0.74))
        k = 0.010; amp1 = 0.014; amp2 = 0.008; ridge_amp = 0.01; flat_base = 0.0

    if planes and not spindle:
        plane_cut_bmesh(bm, planes, k=k)

    off1 = Vector((seed * 1.37, seed * 2.19, seed * 0.73))
    off2 = Vector((seed * 3.11 + 17.0, seed * 1.43, seed * 2.89))

    for v in bm.verts:
        p = v.co.copy()
        if spindle:
            d = p.normalized()
            t = abs(d.x)
            p.x = d.x * (1.0 + 0.52 * t * t)
            taper = 1.0 - 0.56 * t * t
            p.y = d.y * taper
            p.z = d.z * taper
            tw = d.x * 0.92
            c, s = math.cos(tw), math.sin(tw)
            p.y, p.z = p.y * c - p.z * s, p.y * s + p.z * c
        p.x *= scale.x; p.y *= scale.y; p.z *= scale.z

        # Multi-octave geological weathering + ridged fracture creases + strata ledges
        rl = p.length or 1.0
        n1 = noise.noise(p * freq1 + off1)
        n2 = noise.noise(p * freq2 + off2)
        rd = (1.0 - abs(noise.noise(p * (freq1 * 1.35) + off2))) ** 2 - 0.35
        st = math.sin(p.z * 14.0 + n1 * 2.0) * strat_amp if strat_amp > 0 else 0.0
        disp = amp1 * n1 + amp2 * n2 + ridge_amp * rd + st
        p += (p / rl) * disp

        if split_cfg is not None:
            sn, sw, sd, sgap = split_cfg
            proj = p.dot(sn)
            g = math.exp(-((proj / sw) ** 2)) * sd
            rr = p.length or 1.0
            p *= max(0.30, 1.0 - g / rr)
            p += sn * (math.copysign(sgap, proj) if proj != 0 else sgap)

        if notches:
            for ny, nw, nd in notches:
                zn = p.z / max(scale.z, 1e-4)
                g = 1.0 - nd * math.exp(-(((zn - ny) / nw) ** 2))
                p.x *= g; p.y *= g

        if flat_base > 0 and p.z < 0:
            p.z *= 1.0 - 0.36 * flat_base * min(1.0, -p.z)

        v.co = p

    # Recentre X/Y and normalize horizontal diameter to 2.0 m
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    xm, ym = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    sc = 2.0 / max(max(xs) - min(xs), max(ys) - min(ys), 1e-4)
    for v in bm.verts:
        v.co.x = (v.co.x - xm) * sc
        v.co.y = (v.co.y - ym) * sc
        v.co.z = v.co.z * sc

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()

    # Bake geometric crevice Ambient Occlusion into COLOR_0 (darkens cracks, undersides & fracture grooves!)
    mesh = bpy.data.meshes.new(name + '_hi')
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name + '_hi', mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def bake_vertex_ao(mesh):
    """Fast deterministic curvature + overhang crevice AO stored in COLOR_0 (float)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    zs = [v.co.z for v in bm.verts]
    z0, z1 = min(zs), max(zs)
    dz = max(z1 - z0, 1e-4)

    ao_per_vert = []
    for v in bm.verts:
        # Concavity from neighbour dot product with vertex normal (crevices < 0 -> dark!)
        conc = 0.0
        cnt = 0
        for e in v.link_edges:
            o = e.other_vert(v)
            dv = (o.co - v.co)
            l = dv.length
            if l > 1e-5:
                conc += (dv / l).dot(v.normal)
                cnt += 1
        avg_conc = conc / max(cnt, 1)  # >0 means concave pocket/crack, <0 means convex ridge
        h_frac = (v.co.z - z0) / dz
        up_ao = 0.72 + 0.28 * (0.5 + 0.5 * v.normal.z)
        h_ao = 0.76 + 0.24 * min(1.0, h_frac * 1.4)
        crev = max(0.42, min(1.10, 0.96 - avg_conc * 0.95))
        ao = max(0.35, min(1.0, crev * up_ao * h_ao))
        ao_per_vert.append(ao)
    bm.free()

    if 'Col' in mesh.color_attributes:
        mesh.color_attributes.remove(mesh.color_attributes['Col'])
    ca = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    for i, ao in enumerate(ao_per_vert):
        ca.data[i].color = (ao, ao, ao, 1.0)


def make_lod(hi_obj, lod_idx, target_tris, base_name):
    mesh = hi_obj.data.copy()
    obj = bpy.data.objects.new(f'{base_name}_lod{lod_idx}', mesh)
    obj.data.name = f'{base_name}_lod{lod_idx}'
    bpy.context.collection.objects.link(obj)
    cur_tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
    if cur_tris > target_tris:
        mod = obj.modifiers.new('Dec', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = max(0.005, target_tris / float(cur_tris))
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # Triangulate cleanly
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    bake_vertex_ao(obj.data)
    return obj


def build_all():
    registry = {'format': 'rocks-v1', 'shapes': {}}
    for idx, name in enumerate(SHAPES):
        clear_scene()
        hi = build_base_rock(name, seed=7919 * (idx + 1))
        lods = []
        for li, tris in enumerate(LOD_TRIS):
            lods.append(make_lod(hi, li, tris, name))
        bpy.data.objects.remove(hi, do_unlink=True)

        # Select only LOD meshes and export single GLB per shape
        bpy.ops.object.select_all(action='DESELECT')
        for o in lods:
            o.select_set(True)
        out_glb = os.path.join(OUT_DIR, f'{name}.glb')
        bpy.ops.export_scene.gltf(
            filepath=out_glb,
            export_format='GLB',
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_normals=True,
            export_attributes=True,
            export_materials='NONE',
        )
        tri_counts = [len(o.data.polygons) for o in lods]
        sz_kb = os.path.getsize(out_glb) / 1024.0
        print(f'  {name:12s} -> {sz_kb:5.1f} KB  LOD tris: {tri_counts}')
        registry['shapes'][name] = [f'{name}.glb']

    reg_path = os.path.join(OUT_DIR, 'registry.json')
    with open(reg_path, 'w', encoding='utf-8') as f:
        json.dump(registry, f, indent=2)
    print(f'Wrote {len(SHAPES)} sculpted Blender rocks to {reg_path}')


if __name__ == '__main__':
    build_all()
