"""Optimize all 18 Poly Haven CC0 3D RPG models in Blender 5.3 for real-time WebGL2.

Run headless:
    node tools/blender/fetch_polyhaven_props.mjs
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/build_props.py

Outputs:
    assets/props/<id>.glb      (grounded at Y=0, centred X/Z, <=5k tris, 512px JPEG PBR)
    assets/props/registry.json (metadata + exact tight hitbox colliders for worldobjects.js)
"""
import os, json
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC_DIR = os.path.join(ROOT, 'tools', 'blender', '_sources', 'polyhaven_props')
OUT_DIR = os.path.join(ROOT, 'assets', 'props')
os.makedirs(OUT_DIR, exist_ok=True)

MAX_TRIS = 4800
MAX_TEX = 512


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def process_prop(item):
    pid = item['id']
    gltf_path = os.path.join(SRC_DIR, pid, f'{pid}.gltf')
    if not os.path.isfile(gltf_path):
        print(f'  SKIP missing: {pid}')
        return None

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons) > 0]
    if not meshes:
        return None

    # Compute combined world bounding box (Blender Z-up)
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    for o in meshes:
        for corner in o.bound_box:
            w = o.matrix_world @ Vector(corner)
            min_x = min(min_x, w.x); max_x = max(max_x, w.x)
            min_y = min(min_y, w.y); max_y = max(max_y, w.y)
            min_z = min(min_z, w.z); max_z = max(max_z, w.z)

    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)
    # Shift root objects so the prop is centred on X/Y and sits flush on Z=0
    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= min_z
    bpy.context.view_layer.update()

    # Decimate heavy meshes gently while keeping UVs & sharp materials intact
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    if total_tris > MAX_TRIS:
        ratio = max(0.08, MAX_TRIS / float(total_tris))
        for o in meshes:
            t = sum(len(p.vertices) - 2 for p in o.data.polygons)
            if t > 400:
                mod = o.modifiers.new('Dec', 'DECIMATE')
                mod.decimate_type = 'COLLAPSE'
                mod.ratio = ratio
                mod.delimit = {'UV', 'MATERIAL'}
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.modifier_apply(modifier=mod.name)

    # Downscale images to <=512px for sleek fast-loading GLBs
    for img in bpy.data.images:
        if img.size[0] > MAX_TEX or img.size[1] > MAX_TEX:
            s = MAX_TEX / float(max(img.size[0], img.size[1]))
            nw = max(16, int(round(img.size[0] * s)))
            nh = max(16, int(round(img.size[1] * s)))
            try:
                img.scale(nw, nh)
            except Exception:
                pass

    # Recompute exact tight bounds in glTF Y-up space:
    # Blender (X, Y, Z) -> glTF (X, Z, -Y)
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    for o in meshes:
        for corner in o.bound_box:
            w = o.matrix_world @ Vector(corner)
            gx, gy, gz = w.x, w.z, -w.y
            min_x = min(min_x, gx); max_x = max(max_x, gx)
            min_y = min(min_y, gy); max_y = max(max_y, gy)
            min_z = min(min_z, gz); max_z = max(max_z, gz)

    out_glb = os.path.join(OUT_DIR, f'{pid}.glb')
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_image_format='JPEG',
        export_image_quality=80,
    )
    final_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    sz_kb = os.path.getsize(out_glb) / 1024.0
    print(f'  {pid:28s} -> {sz_kb:6.1f} KB  tris:{final_tris:5d}  size:({max_x-min_x:.2f}x{max_y-min_y:.2f}x{max_z-min_z:.2f} m)')

    entry = {
        'id': pid,
        'name': item['name'],
        'category': item.get('category', 'Props'),
        'file': f'{pid}.glb',
        'clearRadius': item.get('clearRadius', round(max(max_x - min_x, max_z - min_z) * 0.55, 2)),
        'colliders': [{
            'type': 'box',
            'min': [round(min_x, 3), round(max(0.0, min_y), 3), round(min_z, 3)],
            'max': [round(max_x, 3), round(max_y, 3), round(max_z, 3)],
            'walkable': bool(item.get('walkable', False)),
        }],
    }
    if 'light' in item:
        entry['light'] = item['light']
    return entry


def build_all():
    import sys
    force = '--force' in sys.argv
    manifest = json.load(open(os.path.join(SRC_DIR, 'manifest.json'), encoding='utf-8'))
    reg_path = os.path.join(OUT_DIR, 'registry.json')
    prev = {}
    if not force and os.path.isfile(reg_path):
        try:
            for rec in json.load(open(reg_path, encoding='utf-8')).get('props', []):
                prev[rec['id']] = rec
        except Exception:
            pass
    out = {'format': 'props-v1', 'props': []}
    for item in manifest:
        pid = item['id']
        out_glb = os.path.join(OUT_DIR, f'{pid}.glb')
        if not force and pid in prev and os.path.isfile(out_glb):
            print(f'  {pid:28s} -> cached')
            out['props'].append(prev[pid])
            continue
        rec = process_prop(item)
        if rec:
            out['props'].append(rec)
    with open(reg_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2)
    print(f'Wrote {len(out["props"])} optimized Poly Haven 3D props to {reg_path}')


if __name__ == '__main__':
    build_all()
