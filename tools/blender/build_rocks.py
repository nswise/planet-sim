"""Build all 18 sculpted geological rock shapes (rocks-v1) in Blender 5.3 using real
CC0 Poly Haven photogrammetry 3D rock scans (+ bevelled hexagonal basalt columns).

Run headless:
    node tools/blender/fetch_polyhaven_rocks.mjs
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/build_rocks.py

Outputs:
    assets/rocks/<shape>.glb   (4 smooth-shaded shared-vertex LOD meshes:
                                lod0 ~1400, lod1 ~380, lod2 ~96, lod3 ~26 tris,
                                with gentle crevice AO in COLOR_0)
    assets/rocks/registry.json (format: rocks-v1, consumed by tools/pack-rocks.mjs & rocks.js)
"""
import os, sys, math, json, random
import bpy
import bmesh
from mathutils import Vector, Matrix, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC_DIR = os.path.join(ROOT, 'tools', 'blender', '_sources', 'polyhaven_rocks')
OUT_DIR = os.path.join(ROOT, 'assets', 'rocks')
os.makedirs(OUT_DIR, exist_ok=True)

SHAPES = [
    'block', 'block_long', 'wedge', 'corestone',
    'cobble', 'round', 'lumpy', 'slab', 'slab_thick',
    'split', 'split_tall', 'shard', 'scoria', 'bomb',
    'stack', 'table', 'column', 'column_stub',
]
LOD_TRIS = [1400, 380, 96, 26]

# Optional gentle proportion adjustments so specific geological roles (slab, stack, cobble)
# match ROCKS.md silhouettes while preserving 100% real photogrammetry surface detail.
PROPORTION_TWEAK = {
    'slab': (1.0, 1.0, 0.42),
    'slab_thick': (1.0, 1.0, 0.68),
    'cobble': (1.0, 0.86, 0.62),
    'stack': (1.0, 1.0, 2.35),
    'split_tall': (1.0, 1.0, 1.45),
    'block_long': (1.35, 1.0, 0.85),
    'bomb': (1.35, 0.72, 0.72),
}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(mesh):
    n = len(mesh.polygons)
    if n > 0:
        mesh.polygons.foreach_set('use_smooth', [True] * n)
    mesh.update()


def import_polyhaven_scan(ph_id, shape_name):
    gltf_path = os.path.join(SRC_DIR, ph_id, f'{ph_id}.gltf')
    if not os.path.isfile(gltf_path):
        return None
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons) > 20]
    if not meshes:
        return None

    # Pick the largest single mesh (or join if it's a single rock made of parts)
    meshes.sort(key=lambda o: len(o.data.polygons), reverse=True)
    main = meshes[0]
    for o in meshes[1:]:
        bpy.data.objects.remove(o, do_unlink=True)
    for o in list(bpy.context.scene.objects):
        if o != main:
            bpy.data.objects.remove(o, do_unlink=True)

    # Bake world transform into mesh geometry
    bm = bmesh.new()
    bm.from_mesh(main.data)
    bm.transform(main.matrix_world)
    main.matrix_world = Matrix.Identity(4)

    # Weld split UV/seam vertices so decimation & smooth normals stay watertight!
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)

    # Close any open ground-contact bottom hole in photogrammetry scans
    boundary_edges = [e for e in bm.edges if e.is_boundary]
    if boundary_edges:
        bmesh.ops.holes_fill(bm, edges=boundary_edges, sides=0)

    # Apply subtle geological proportion tweak if specified
    if shape_name in PROPORTION_TWEAK:
        sx, sy, sz = PROPORTION_TWEAK[shape_name]
        for v in bm.verts:
            v.co.x *= sx; v.co.y *= sy; v.co.z *= sz

    # Recentre around origin and normalize horizontal width to 2.0 m
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    xm, ym, zm = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys)), 0.5 * (min(zs) + max(zs))
    sc = 2.0 / max(max(xs) - min(xs), max(ys) - min(ys), 1e-4)
    for v in bm.verts:
        v.co.x = (v.co.x - xm) * sc
        v.co.y = (v.co.y - ym) * sc
        v.co.z = (v.co.z - zm) * sc

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)

    # Pre-decimate very dense 8K photogrammetry scans (>20k tris) cleanly to ~8k first
    mesh = bpy.data.meshes.new(shape_name + '_hi')
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)

    bpy.data.objects.remove(main, do_unlink=True)
    obj = bpy.data.objects.new(shape_name + '_hi', mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def build_basalt_column(shape_name, seed):
    """Crisp weathered hexagonal basalt column piece (lying) or upright stub."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    planes = []
    if shape_name == 'column':
        for i in range(6):
            a = -math.pi / 2 + (i / 6.0) * math.tau + rng.uniform(-0.04, 0.04)
            planes.append((Vector((rng.uniform(-0.02, 0.02), math.sin(a), math.cos(a))).normalized(), rng.uniform(0.39, 0.43)))
        for sx in (1.0, -1.0):
            planes.append((Vector((sx, rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22))).normalized(), rng.uniform(0.88, 0.98)))
    else:
        turn = rng.uniform(0, math.tau)
        for i in range(6):
            a = turn + (i / 6.0) * math.tau + rng.uniform(-0.04, 0.04)
            planes.append((Vector((math.cos(a), math.sin(a), rng.uniform(-0.02, 0.02))).normalized(), rng.uniform(0.60, 0.65)))
        planes.append((Vector((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), 1.0)).normalized(), rng.uniform(0.55, 0.70)))
        planes.append((Vector((0, 0, -1)), 0.72))

    k = 0.022
    off = Vector((seed * 1.37, seed * 2.19, seed * 0.73))
    for v in bm.verts:
        d = v.co.normalized()
        rs = [h / d.dot(n) if d.dot(n) > 1e-3 else 1e9 for n, h in planes]
        rmin = min(rs)
        r = min(1.5, rmin - k * math.log(max(sum(math.exp(-(ri - rmin) / k) for ri in rs), 1e-9)))
        p = d * r
        rl = p.length or 1.0
        p += (p / rl) * (0.016 * noise.noise(p * 3.0 + off) + 0.008 * noise.noise(p * 8.0 + off))
        v.co = p

    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]
    xm, ym = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    sc = 2.0 / max(max(xs) - min(xs), max(ys) - min(ys), 1e-4)
    for v in bm.verts:
        v.co.x = (v.co.x - xm) * sc; v.co.y = (v.co.y - ym) * sc; v.co.z = v.co.z * sc

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(shape_name + '_hi')
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(shape_name + '_hi', mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def bake_vertex_ao(mesh):
    """Gentle crevice AO (0.65..1.0) in COLOR_0 so cracks read naturally without darkening faces."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    zs = [v.co.z for v in bm.verts]
    z0, z1 = min(zs), max(zs)
    dz = max(z1 - z0, 1e-4)

    ao_per_vert = []
    for v in bm.verts:
        conc = 0.0
        cnt = 0
        for e in v.link_edges:
            o = e.other_vert(v)
            dv = o.co - v.co
            l = dv.length
            if l > 1e-5:
                conc += (dv / l).dot(v.normal)
                cnt += 1
        avg_conc = conc / max(cnt, 1)
        h_frac = (v.co.z - z0) / dz
        up_ao = 0.84 + 0.16 * (0.5 + 0.5 * v.normal.z)
        h_ao = 0.84 + 0.16 * min(1.0, h_frac * 1.4)
        crev = max(0.72, min(1.05, 0.98 - avg_conc * 0.45))
        ao = max(0.62, min(1.0, crev * up_ao * h_ao))
        ao_per_vert.append(ao)
    bm.free()

    for attr in list(mesh.color_attributes):
        mesh.color_attributes.remove(attr)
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
        mod.ratio = max(0.001, target_tris / float(cur_tris))
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # Weld + triangulate + SMOOTH SHADING so glTF exports shared indexed vertices!
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    # Strip UV layers (rocks.js uses triplanar projection, stripping UVs prevents seam vertex splits!)
    for uv in list(obj.data.uv_layers):
        obj.data.uv_layers.remove(uv)
    set_smooth(obj.data)
    bake_vertex_ao(obj.data)
    return obj


def remesh_manifold(obj, voxel_size=0.042):
    """Make a non-manifold photogrammetry scan 100% watertight so LOD decimation reaches 26 tris."""
    mod = obj.modifiers.new('Remesh', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel_size
    mod.use_smooth_shade = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(obj.data)


def build_all():
    ph_map = {}
    map_path = os.path.join(SRC_DIR, 'map.json')
    if os.path.isfile(map_path):
        ph_map = json.load(open(map_path, encoding='utf-8'))

    only = set()
    if '--only' in sys.argv:
        i = sys.argv.index('--only')
        only = set(sys.argv[i + 1].split(','))

    registry = {'format': 'rocks-v1', 'shapes': {}}
    for idx, name in enumerate(SHAPES):
        registry['shapes'][name] = [f'{name}.glb']
        if only and name not in only:
            continue
        clear_scene()
        ph_id = ph_map.get(name)
        hi = import_polyhaven_scan(ph_id, name) if ph_id else None
        src_label = f'PolyHaven:{ph_id}' if hi else 'Blender:basalt'
        if hi is None:
            hi = build_basalt_column(name, seed=7919 * (idx + 1))

        # Check if decimation to lod3 gets stuck on non-manifold geometry; if so, voxel-remesh hi once
        test_l3 = make_lod(hi, 3, LOD_TRIS[3], name)
        if len(test_l3.data.polygons) > 120:
            bpy.data.objects.remove(test_l3, do_unlink=True)
            remesh_manifold(hi, 0.042)
            lods = [make_lod(hi, li, tris, name) for li, tris in enumerate(LOD_TRIS)]
        else:
            lods = [make_lod(hi, li, tris, name) for li, tris in enumerate(LOD_TRIS[:3])] + [test_l3]
        bpy.data.objects.remove(hi, do_unlink=True)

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
            export_texcoords=False,
            export_attributes=True,
            export_materials='NONE',
        )
        tri_counts = [len(o.data.polygons) for o in lods]
        vert_counts = [len(o.data.vertices) for o in lods]
        sz_kb = os.path.getsize(out_glb) / 1024.0
        print(f'  {name:12s} ({src_label:32s}) -> {sz_kb:5.1f} KB  tris:{tri_counts} verts:{vert_counts}')

    reg_path = os.path.join(OUT_DIR, 'registry.json')
    with open(reg_path, 'w', encoding='utf-8') as f:
        json.dump(registry, f, indent=2)
    print(f'Wrote {len(SHAPES)} smooth photogrammetry/sculpted rocks to {reg_path}')


if __name__ == '__main__':
    build_all()
