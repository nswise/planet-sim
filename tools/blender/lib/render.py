"""Impostor atlases (LOD2) and preview sheets, rendered with Cycles."""
import bpy, os, math
import numpy as np
from mathutils import Vector
from . import util
from .util import _sock

VIEWS = 8  # side views round the tree, then one view from straight above


# ------------------------------------------------------------------ impostor materials

def _bake_mats(bark_c, bark_n, leaf_c, leaf_n):
    out = {}
    for mode in ('albedo', 'normal'):
        out[('bark', mode)] = util.bake_material('bark', color_path=bark_c, normal_path=bark_n, alpha=False, mode=mode, use_vc=True)
        out[('leaf', mode)] = util.bake_material('leaf', color_path=leaf_c, normal_path=leaf_n, alpha=True, mode=mode, use_vc=True)
    return out


def impostor_atlas(objs_rows, mats_paths, out_c, out_n, cell=256, ss=2):
    """objs_rows: list of mesh objects (one per atlas row, at the origin).
    Each row: VIEWS side views (azimuth k*45 deg, camera looking at the tree horizontally)
    then a top view. Returns per-row framing (side cell size S in metres, top cell size)."""
    sc = bpy.context.scene
    bark_c, bark_n, leaf_c, leaf_n = mats_paths
    M = _bake_mats(bark_c, bark_n, leaf_c, leaf_n)
    cols = VIEWS + 1
    rows = len(objs_rows)
    A_c = np.zeros((rows * cell, cols * cell, 4), np.float32)
    A_n = np.zeros((rows * cell, cols * cell, 4), np.float32)
    cam = util.ortho_camera('ImpCam')
    frames = []
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.hide_render = True
    for ri, ob in enumerate(objs_rows):
        ob.hide_render = False
        co = np.empty(len(ob.data.vertices) * 3, np.float32)
        ob.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        rxy = np.sqrt((co[:, :2] ** 2).sum(1)).max()
        zmax = co[:, 2].max()
        S = max(zmax, 2 * rxy) * 1.02
        St = 2 * rxy * 1.02
        frames.append(dict(side=float(S), top=float(St), height=float(zmax), radius=float(rxy)))
        orig = [s.material for s in ob.material_slots]
        for mode in ('albedo', 'normal'):
            for si, s in enumerate(ob.material_slots):
                s.material = M[('bark' if si == 0 else 'leaf', mode)]
            util.cycles(samples=16, res=(cell * ss, cell * ss), transparent=True, raw=(mode == 'normal'))
            sc.cycles.transparent_max_bounces = 64
            for v in range(cols):
                if v < VIEWS:
                    az = 2 * math.pi * v / VIEWS
                    cam.data.ortho_scale = S
                    d = Vector((math.sin(az), -math.cos(az), 0))  # camera position direction
                    cam.location = d * (S * 3) + Vector((0, 0, S / 2))
                    cam.rotation_euler = (math.pi / 2, 0, az)
                else:
                    cam.data.ortho_scale = St
                    cam.location = (0, 0, zmax + 50)
                    cam.rotation_euler = (0, 0, 0)
                p = util.render_to(os.path.join(util.WORK, f'imp_{ri}_{v}_{mode}.png'))
                img = util.load_np(p)
                a = img[..., 3:4]
                ds = util.downsample(np.concatenate([img[..., :3] * a, a], 2), ss)
                al = ds[..., 3:4]
                rgb = ds[..., :3] / np.maximum(al, 1e-5)
                if mode == 'normal':
                    nv = rgb * 2 - 1
                    nv /= np.linalg.norm(nv, axis=2, keepdims=True) + 1e-6
                    rgb = nv * 0.5 + 0.5
                al = np.clip((al - 0.1) / 0.5, 0, 1)
                tgt = A_c if mode == 'albedo' else A_n
                y0 = (rows - 1 - ri) * cell  # row 0 at the top of the image (rows stored bottom-up)
                tgt[y0:y0 + cell, v * cell:(v + 1) * cell] = np.concatenate([rgb, al], 2)
        for si, s in enumerate(ob.material_slots):
            s.material = orig[si]
        ob.hide_render = True
    A_c = util.dilate(A_c, iters=16)
    A_n2 = util.dilate(A_n, iters=16)
    A_n2[..., 3] = A_c[..., 3]
    util.save_np(A_c, out_c)
    util.save_np(A_n2, out_n)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.hide_render = False
    return frames


# ------------------------------------------------------------------ preview

def human(x, y, coll=None):
    """1.8 m human silhouette (simple shapes), dark grey."""
    m = bpy.data.materials.get('human') or bpy.data.materials.new('human')
    m.diffuse_color = (0.05, 0.05, 0.06, 1)
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.04, 0.04, 0.05, 1)
    parts = []
    for (px, pz, r, h) in ((-0.1, 0.42, 0.075, 0.84), (0.1, 0.42, 0.075, 0.84), (0, 1.13, 0.17, 0.6),
                           (-0.25, 1.12, 0.05, 0.62), (0.25, 1.12, 0.05, 0.62)):
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(x + px, y, pz), vertices=10)
        parts.append(bpy.context.active_object)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.115, location=(x, y, 1.685), segments=12, ring_count=8)
    parts.append(bpy.context.active_object)
    for p in parts:
        p.data.materials.append(m)
    return parts


def preview_scene(sun_dir=(-0.5, -0.6, 0.75), ground=True, ground_size=400):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('W')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    sky = nt.nodes.new('ShaderNodeTexGradient')
    # simple sky: gradient from horizon to zenith
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.75, 0.82, 0.92, 1)
    ramp.color_ramp.elements[1].color = (0.30, 0.45, 0.75, 1)
    nt.links.new(sep.outputs['Z'], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 4.0
    sun.angle = math.radians(1.5)
    so = bpy.data.objects.new('Sun', sun)
    sc.collection.objects.link(so)
    so.rotation_euler = Vector(sun_dir).to_track_quat('Z', 'Y').to_euler()
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=ground_size, location=(0, 0, 0))
        g = bpy.context.active_object
        gm = bpy.data.materials.new('ground')
        gm.use_nodes = True
        gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.16, 0.17, 0.10, 1)
        gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
        g.data.materials.append(gm)
    return sc


def persp_camera(loc, target, lens=50, name='PCam'):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    cam.clip_start = 0.1
    cam.clip_end = 5000
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    util.look_at(ob, target)
    bpy.context.scene.camera = ob
    return ob


def render_preview(path, res, samples=48):
    sc = util.cycles(samples=samples, res=res, transparent=False, denoise=True)
    sc.view_settings.view_transform = 'AgX'
    sc.cycles.transparent_max_bounces = 64
    sc.cycles.max_bounces = 6
    return util.render_to(path)


def label(text, loc, size=1.0, coll=None):
    cu = bpy.data.curves.new('lbl', 'FONT')
    cu.body = text
    cu.size = size
    cu.align_x = 'CENTER'
    ob = bpy.data.objects.new('lbl', cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (math.pi / 2, 0, 0)
    m = bpy.data.materials.get('lblm') or bpy.data.materials.new('lblm')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
    cu.materials.append(m)
    return ob
