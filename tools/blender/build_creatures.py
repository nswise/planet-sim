# Build 6 seamless, skeletal-rigged, animated dark-fantasy & cosmic-horror GLB creatures in Blender 5.3.
# Uses full-volume anatomical blockouts fused with Blender Voxel Remesh + Smooth + Decimate
# so every torso, shoulder, neck, head, cloak, and limb blends organically with ZERO gaps.
#
# Run: E:\Blender\blender.exe --background --python tools/blender/build_creatures.py

import bpy
import bmesh
import math
import os
import json
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'creatures')
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24


def obj_deselect_all():
    for o in list(bpy.context.selected_objects):
        o.select_set(False)


def make_material(name, base_rgba=(0.4, 0.4, 0.4, 1.0), roughness=0.75, metallic=0.0,
                  emission_rgba=None, emission_strength=0.0, use_vcol=True):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = base_rgba
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission_rgba and emission_strength > 0:
        bsdf.inputs['Emission Color'].default_value = emission_rgba
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if use_vcol:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def add_ellipsoid(name, center, radii, rot=(0, 0, 0), segs=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    rot_m = Euler(rot, 'XYZ').to_matrix().to_4x4()
    rx, ry, rz = radii
    c = Vector(center)
    for v in bm.verts:
        p = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        v.co = (rot_m @ p) + c
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def add_tube(name, points_radii, rings=12, scale_xy=(1.0, 1.0), cap_ends=True):
    """Smooth tapered organic tube along [(pos, radius), ...], optional (sx, sy) oval cross-section."""
    bm = bmesh.new()
    loops = []
    n = len(points_radii)
    prev_t = None
    for i, (pt, rad) in enumerate(points_radii):
        p = Vector(pt)
        if i == 0:
            t = (Vector(points_radii[1][0]) - p).normalized()
        elif i == n - 1:
            t = (p - Vector(points_radii[i - 1][0])).normalized()
        else:
            t = (Vector(points_radii[i + 1][0]) - Vector(points_radii[i - 1][0])).normalized()
        if t.length < 1e-6:
            t = prev_t or Vector((0, 0, 1))
        prev_t = t
        up = Vector((0, 0, 1)) if abs(t.z) < 0.92 else Vector((1, 0, 0))
        u = t.cross(up).normalized()
        v = t.cross(u).normalized()
        ring = []
        for k in range(rings):
            ang = 2 * math.pi * k / rings
            pos = p + (u * (math.cos(ang) * scale_xy[0]) + v * (math.sin(ang) * scale_xy[1])) * rad
            ring.append(bm.verts.new(pos))
        loops.append(ring)

    for i in range(n - 1):
        r0, r1 = loops[i], loops[i + 1]
        for k in range(rings):
            k2 = (k + 1) % rings
            bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
    if cap_ends and loops:
        bm.faces.new(list(reversed(loops[0])))
        bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def add_cloak_skirt(name, z_profile, segs=22, fold_amp=0.018):
    """Build a continuous draped cloak / tunic / shroud skirt with soft vertical cloth folds.
    z_profile: list of (z, rx, ry, y_offset) from top to bottom.
    """
    bm = bmesh.new()
    loops = []
    for i, (z, rx, ry, yoff) in enumerate(z_profile):
        t = i / max(1, len(z_profile) - 1)
        ring = []
        for k in range(segs):
            ang = 2 * math.pi * k / segs
            fold = 1.0 + fold_amp * (0.25 + 0.75 * t) * (math.sin(ang * 5.0 + t * 1.2) + 0.5 * math.cos(ang * 9.0))
            x = math.cos(ang) * rx * fold
            y = math.sin(ang) * ry * fold + yoff
            ring.append(bm.verts.new((x, y, z)))
        loops.append(ring)
    for i in range(len(loops) - 1):
        r0, r1 = loops[i], loops[i + 1]
        for k in range(segs):
            k2 = (k + 1) % segs
            bm.faces.new((r0[k], r1[k], r1[k2], r0[k2]))
    bm.faces.new(loops[0])
    bm.faces.new(list(reversed(loops[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def add_feather_sheet(name, p_root, p_tip, chord_root, chord_tip, segs=7, droop=0.04, side=1):
    bm = bmesh.new()
    rows = []
    root = Vector(p_root)
    tip = Vector(p_tip)
    for i in range(segs + 1):
        t = i / segs
        c = root.lerp(tip, t)
        c.z += math.sin(t * math.pi) * 0.03 - (t * t) * droop
        ch = chord_root * (1 - t) + chord_tip * t
        le = c + Vector((0, -ch * 0.28, 0.008 * (1 - t)))
        mid = c + Vector((0, ch * 0.16, 0.022 * (1 - t * 0.6)))
        te = c + Vector((0, ch * 0.72 + (0.025 if i % 2 else 0.0), -0.012))
        rows.append((bm.verts.new(le), bm.verts.new(mid), bm.verts.new(te)))
    for i in range(segs):
        a0, a1, a2 = rows[i]
        b0, b1, b2 = rows[i + 1]
        if side >= 0:
            bm.faces.new((a0, b0, b1, a1))
            bm.faces.new((a1, b1, b2, a2))
        else:
            bm.faces.new((a0, a1, b1, b0))
            bm.faces.new((a1, a2, b2, b1))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.014)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def join_objects(objs, name):
    obj_deselect_all()
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = name
    obj_deselect_all()
    return res


def voxel_fuse(objs, name, voxel_size=0.026, smooth_iters=5, target_tris=2200):
    """Join overlapping anatomical parts and fuse them into ONE seamless sculpted mesh."""
    m = join_objects(objs, name)
    bpy.context.view_layer.objects.active = m
    m.select_set(True)

    rem = m.modifiers.new('VoxelFuse', 'REMESH')
    rem.mode = 'VOXEL'
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)

    sm = m.modifiers.new('SmoothSculpt', 'SMOOTH')
    sm.factor = 0.52
    sm.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=sm.name)

    cur_tris = sum(len(p.vertices) - 2 for p in m.data.polygons)
    if cur_tris > target_tris:
        dec = m.modifiers.new('Optimize', 'DECIMATE')
        dec.ratio = max(0.06, min(0.95, target_tris / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    for poly in m.data.polygons:
        poly.use_smooth = True
    obj_deselect_all()
    return m


def paint_vertex_colors(mesh_obj, color_fn):
    me = mesh_obj.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    col_attr = me.color_attributes['Col']
    verts = me.vertices
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = verts[me.loops[li].vertex_index]
            r, g, b = color_fn(v.co, v.normal)
            col_attr.data[li].color = (
                max(0.0, min(1.0, r)),
                max(0.0, min(1.0, g)),
                max(0.0, min(1.0, b)),
                1.0,
            )


def build_armature(name, bones_spec):
    arm_data = bpy.data.armatures.new(name + '_arm')
    arm_obj = bpy.data.objects.new(name + '_rig', arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')

    ebones = {}
    for b in bones_spec:
        eb = arm_data.edit_bones.new(b['name'])
        eb.head = Vector(b['head'])
        eb.tail = Vector(b['tail'])
        if b.get('parent'):
            eb.parent = ebones[b['parent']]
        ebones[b['name']] = eb

    bpy.ops.object.mode_set(mode='OBJECT')
    obj_deselect_all()
    return arm_obj


def pt_seg_dist(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-10:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length


def bind_capsule_weights(mesh_obj, arm_obj, bones_spec, power=3.2):
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm_obj

    vgroups = {}
    segs = []
    for b in bones_spec:
        vg = mesh_obj.vertex_groups.new(name=b['name'])
        vgroups[b['name']] = vg
        segs.append((
            b['name'],
            Vector(b['head']),
            Vector(b['tail']),
            b.get('w_rad', 0.18),
            b.get('w_bias', 1.0),
            b.get('side_lock', 0),
        ))

    for v in mesh_obj.data.vertices:
        p = v.co
        scored = []
        for bname, a, b_end, rad, bias, slock in segs:
            if slock != 0 and p.x * slock < -0.015:
                continue
            d = pt_seg_dist(p, a, b_end)
            w = bias / ((d / max(rad, 0.02)) ** power + 0.012)
            scored.append((w, bname))
        scored.sort(reverse=True)
        top = scored[:4]
        tot = sum(w for w, _ in top) or 1.0
        for w, bname in top:
            nw = w / tot
            if nw > 0.005:
                vgroups[bname].add([v.index], nw, 'REPLACE')


def add_action(arm_obj, action_name, n_frames, pose_fn):
    action = bpy.data.actions.new(name=action_name)
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = action
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'
    for f in range(n_frames + 1):
        t = f / n_frames
        for pb in arm_obj.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
        pose_fn(arm_obj.pose.bones, t)
        for pb in arm_obj.pose.bones:
            pb.keyframe_insert(data_path='rotation_euler', frame=f + 1)
            if pb.location.length > 1e-6:
                pb.keyframe_insert(data_path='location', frame=f + 1)
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, 1, action)
    strip.action_frame_end = n_frames + 1
    arm_obj.animation_data.action = None


def export_creature(out_name, objects):
    obj_deselect_all()
    for o in objects:
        o.select_set(True)
    path = os.path.join(OUT_DIR, out_name + '.glb')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_nla_strips=True,
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_normals=True,
        export_materials='EXPORT',
    )
    sz = os.path.getsize(path) / 1024.0
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects if o.type == 'MESH')
    print(f'  exported {out_name}.glb ({sz:.1f} KB, {tris} tris)')
    return path


# ==============================================================================
# 1. RAVEN (1.12 m wingspan, sleek dark crow/raven)
# ==============================================================================
def build_raven():
    reset_scene()
    body_parts = [
        add_ellipsoid('rb1', (0, 0.0, 0.0), (0.085, 0.19, 0.082)),
        add_ellipsoid('rb2', (0, -0.17, 0.045), (0.062, 0.095, 0.065), rot=(0.35, 0, 0)),
        add_ellipsoid('rb3', (0, -0.25, 0.088), (0.052, 0.068, 0.054)),
        add_ellipsoid('rb4', (0, 0.15, 0.005), (0.060, 0.12, 0.045)),
    ]
    body = voxel_fuse(body_parts, 'raven_body', voxel_size=0.014, smooth_iters=4, target_tris=800)
    beak = add_tube('beak', [
        ((0, -0.28, 0.088), 0.025),
        ((0, -0.35, 0.080), 0.015),
        ((0, -0.41, 0.062), 0.004),
    ], rings=7)
    wing_l = add_feather_sheet('wing_l', (-0.06, -0.06, 0.02), (-0.58, 0.03, 0.03), 0.23, 0.065, segs=7, droop=0.03, side=-1)
    wing_r = add_feather_sheet('wing_r', (0.06, -0.06, 0.02), (0.58, 0.03, 0.03), 0.23, 0.065, segs=7, droop=0.03, side=1)
    tail = add_feather_sheet('tail', (-0.09, 0.18, 0.01), (0.09, 0.18, 0.01), 0.24, 0.24, segs=4, droop=-0.01, side=1)
    mesh = join_objects([body, beak, wing_l, wing_r, tail], 'Raven')

    def raven_col(p, n):
        if p.y < -0.30:
            return (0.14, 0.13, 0.12)
        irid = 0.03 * max(0.0, n.z)
        v = 0.052 + irid + 0.02 * abs(p.x)
        return (v * 0.90, v * 0.95, v * 1.18)

    paint_vertex_colors(mesh, raven_col)
    mesh.data.materials.append(make_material('RavenPlumage', roughness=0.52))

    bones = [
        {'name': 'root', 'head': (0, 0.04, 0.0), 'tail': (0, -0.18, 0.04), 'parent': None, 'w_rad': 0.14},
        {'name': 'head', 'head': (0, -0.18, 0.04), 'tail': (0, -0.38, 0.07), 'parent': 'root', 'w_rad': 0.08},
        {'name': 'tail', 'head': (0, 0.10, 0.0), 'tail': (0, 0.38, 0.01), 'parent': 'root', 'w_rad': 0.12},
        {'name': 'wing_l_in', 'head': (-0.06, -0.03, 0.02), 'tail': (-0.29, 0.0, 0.03), 'parent': 'root', 'w_rad': 0.13, 'side_lock': -1},
        {'name': 'wing_l_out', 'head': (-0.29, 0.0, 0.03), 'tail': (-0.58, 0.04, 0.01), 'parent': 'wing_l_in', 'w_rad': 0.15, 'side_lock': -1},
        {'name': 'wing_r_in', 'head': (0.06, -0.03, 0.02), 'tail': (0.29, 0.0, 0.03), 'parent': 'root', 'w_rad': 0.13, 'side_lock': 1},
        {'name': 'wing_r_out', 'head': (0.29, 0.0, 0.03), 'tail': (0.58, 0.04, 0.01), 'parent': 'wing_r_in', 'w_rad': 0.15, 'side_lock': 1},
    ]
    arm = build_armature('raven', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.6)

    def fly_pose(pb, t):
        a = t * 2 * math.pi
        flap = math.sin(a)
        lag = math.sin(a - 0.85)
        pb['root'].location.z = -0.035 * flap
        pb['root'].rotation_euler.x = 0.08 * math.cos(a)
        pb['wing_l_in'].rotation_euler.y = -0.68 * flap
        pb['wing_r_in'].rotation_euler.y = 0.68 * flap
        pb['wing_l_out'].rotation_euler.y = -0.52 * lag
        pb['wing_r_out'].rotation_euler.y = 0.52 * lag
        pb['tail'].rotation_euler.x = -0.14 * flap

    def glide_pose(pb, t):
        a = t * 2 * math.pi
        s = math.sin(a)
        pb['wing_l_in'].rotation_euler.y = -0.10 - 0.04 * s
        pb['wing_r_in'].rotation_euler.y = 0.10 + 0.04 * s
        pb['wing_l_out'].rotation_euler.y = 0.08 * s
        pb['wing_r_out'].rotation_euler.y = -0.08 * s
        pb['tail'].rotation_euler.x = 0.06 * s

    add_action(arm, 'Fly', 18, fly_pose)
    add_action(arm, 'Glide', 32, glide_pose)
    export_creature('raven', [arm, mesh])


# ==============================================================================
# 2. WOODLAND STAG (Full muscular red-deer anatomy fused seamlessly + branching antlers)
# ==============================================================================
def build_stag():
    reset_scene()
    parts = [
        # Muscular chest, ribcage, loins & rounded haunches
        add_ellipsoid('chest', (0, -0.32, 1.08), (0.21, 0.31, 0.27)),
        add_ellipsoid('barrel', (0, 0.04, 1.07), (0.19, 0.36, 0.24)),
        add_ellipsoid('haunch', (0, 0.36, 1.10), (0.21, 0.28, 0.25)),
        # Full arched neck seamlessly bridged from chest to skull
        add_tube('neck', [
            ((0, -0.36, 1.12), 0.16),
            ((0, -0.52, 1.32), 0.125),
            ((0, -0.66, 1.54), 0.095),
            ((0, -0.74, 1.66), 0.088),
        ], rings=12, scale_xy=(0.82, 1.08)),
        # Sculpted skull & tapered muzzle
        add_ellipsoid('head', (0, -0.78, 1.68), (0.085, 0.135, 0.092)),
        add_tube('muzzle', [
            ((0, -0.82, 1.66), 0.072),
            ((0, -0.96, 1.61), 0.048),
            ((0, -1.02, 1.60), 0.036),
        ], rings=10, scale_xy=(0.88, 0.85)),
        # Short deer tail
        add_tube('tail', [((0, 0.56, 1.12), 0.055), ((0, 0.64, 1.02), 0.038), ((0, 0.67, 0.93), 0.015)], rings=8),
    ]
    # Muscular shoulders, thighs & slender articulated deer legs
    for sx, sy, tag in [(-0.16, -0.34, 'fl'), (0.16, -0.34, 'fr'), (-0.17, 0.36, 'bl'), (0.17, 0.36, 'br')]:
        is_back = sy > 0
        parts.append(add_ellipsoid('joint_' + tag, (sx * 0.85, sy, 0.96), (0.11, 0.15 if is_back else 0.13, 0.18)))
        parts.append(add_tube('leg_' + tag, [
            ((sx, sy, 0.98), 0.095 if is_back else 0.088),
            ((sx, sy + (0.09 if is_back else -0.02), 0.68), 0.058),
            ((sx, sy + (0.13 if is_back else -0.03), 0.44), 0.040),
            ((sx, sy + (0.04 if is_back else -0.01), 0.08), 0.032),
            ((sx, sy - 0.02, 0.0), 0.042),
        ], rings=10))

    body = voxel_fuse(parts, 'stag_fused', voxel_size=0.026, smooth_iters=5, target_tris=2400)

    # Add crisp ears & majestic branching antlers after voxel fusion
    details = [body]
    for s in (-1, 1):
        details.append(add_tube(f'ear_{s}', [
            ((s * 0.065, -0.72, 1.72), 0.022),
            ((s * 0.15, -0.69, 1.80), 0.030),
            ((s * 0.22, -0.67, 1.86), 0.008),
        ], rings=7))
        details.append(add_tube(f'antler_m_{s}', [
            ((s * 0.045, -0.75, 1.74), 0.022),
            ((s * 0.15, -0.72, 1.94), 0.017),
            ((s * 0.28, -0.68, 2.12), 0.013),
            ((s * 0.35, -0.75, 2.28), 0.007),
        ], rings=6))
        details.append(add_tube(f'antler_1_{s}', [((s * 0.12, -0.73, 1.89), 0.014), ((s * 0.17, -0.86, 2.00), 0.006)], rings=5))
        details.append(add_tube(f'antler_2_{s}', [((s * 0.23, -0.70, 2.05), 0.013), ((s * 0.23, -0.84, 2.19), 0.005)], rings=5))
        details.append(add_tube(f'antler_3_{s}', [((s * 0.30, -0.70, 2.16), 0.011), ((s * 0.42, -0.63, 2.26), 0.005)], rings=5))

    mesh = join_objects(details, 'Stag')

    def stag_col(p, n):
        if p.z > 1.75 and abs(p.x) > 0.03 and p.y > -0.92:
            return (0.60, 0.54, 0.44)  # bone antlers
        if p.z < 0.09 or p.y < -0.98:
            return (0.09, 0.08, 0.07)  # dark hooves & nose
        belly = max(0.0, min(1.0, (1.02 - p.z) * 1.4)) * (0.65 if n.z < 0.1 else 0.1)
        rump = 0.24 if (p.y > 0.48 and p.z > 0.90) else 0.0
        neck_dark = 0.06 if (p.y < -0.35 and p.z > 1.10 and p.z < 1.55) else 0.0
        r = 0.30 - neck_dark + belly * 0.18 + rump
        g = 0.21 - neck_dark * 0.8 + belly * 0.16 + rump * 0.9
        b = 0.13 - neck_dark * 0.5 + belly * 0.12 + rump * 0.8
        return (r, g, b)

    paint_vertex_colors(mesh, stag_col)
    mesh.data.materials.append(make_material('StagCoat', roughness=0.84))

    bones = [
        {'name': 'pelvis', 'head': (0, 0.22, 1.07), 'tail': (0, -0.05, 1.07), 'parent': None, 'w_rad': 0.30},
        {'name': 'chest', 'head': (0, -0.05, 1.07), 'tail': (0, -0.42, 1.12), 'parent': 'pelvis', 'w_rad': 0.30},
        {'name': 'neck', 'head': (0, -0.42, 1.15), 'tail': (0, -0.70, 1.58), 'parent': 'chest', 'w_rad': 0.20},
        {'name': 'head', 'head': (0, -0.70, 1.58), 'tail': (0, -0.98, 1.78), 'parent': 'neck', 'w_rad': 0.34},
        {'name': 'fl_u', 'head': (-0.16, -0.34, 1.00), 'tail': (-0.16, -0.35, 0.52), 'parent': 'chest', 'w_rad': 0.13, 'side_lock': -1},
        {'name': 'fl_l', 'head': (-0.16, -0.35, 0.52), 'tail': (-0.16, -0.35, 0.02), 'parent': 'fl_u', 'w_rad': 0.10, 'side_lock': -1},
        {'name': 'fr_u', 'head': (0.16, -0.34, 1.00), 'tail': (0.16, -0.35, 0.52), 'parent': 'chest', 'w_rad': 0.13, 'side_lock': 1},
        {'name': 'fr_l', 'head': (0.16, -0.35, 0.52), 'tail': (0.16, -0.35, 0.02), 'parent': 'fr_u', 'w_rad': 0.10, 'side_lock': 1},
        {'name': 'bl_u', 'head': (-0.17, 0.36, 1.00), 'tail': (-0.17, 0.44, 0.52), 'parent': 'pelvis', 'w_rad': 0.14, 'side_lock': -1},
        {'name': 'bl_l', 'head': (-0.17, 0.44, 0.52), 'tail': (-0.17, 0.38, 0.02), 'parent': 'bl_u', 'w_rad': 0.10, 'side_lock': -1},
        {'name': 'br_u', 'head': (0.17, 0.36, 1.00), 'tail': (0.17, 0.44, 0.52), 'parent': 'pelvis', 'w_rad': 0.14, 'side_lock': 1},
        {'name': 'br_l', 'head': (0.17, 0.44, 0.52), 'tail': (0.17, 0.38, 0.02), 'parent': 'br_u', 'w_rad': 0.10, 'side_lock': 1},
    ]
    arm = build_armature('stag', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.4)

    def idle_pose(pb, t):
        a = t * 2 * math.pi
        pb['neck'].rotation_euler.x = 0.10 + 0.14 * math.sin(a)
        pb['head'].rotation_euler.z = 0.18 * math.sin(a * 0.5)

    def walk_pose(pb, t):
        a = t * 2 * math.pi
        pb['pelvis'].location.z = 0.025 * abs(math.sin(a))
        pb['fl_u'].rotation_euler.x = 0.35 * math.sin(a)
        pb['fl_l'].rotation_euler.x = max(0.0, -0.42 * math.cos(a))
        pb['fr_u'].rotation_euler.x = 0.35 * math.sin(a + math.pi)
        pb['fr_l'].rotation_euler.x = max(0.0, -0.42 * math.cos(a + math.pi))
        pb['bl_u'].rotation_euler.x = 0.33 * math.sin(a + math.pi * 0.75)
        pb['bl_l'].rotation_euler.x = max(0.0, 0.36 * math.cos(a + math.pi * 0.75))
        pb['br_u'].rotation_euler.x = 0.33 * math.sin(a - math.pi * 0.25)
        pb['br_l'].rotation_euler.x = max(0.0, 0.36 * math.cos(a - math.pi * 0.25))
        pb['neck'].rotation_euler.x = 0.05 * math.sin(a * 2)

    def run_pose(pb, t):
        a = t * 2 * math.pi
        pb['pelvis'].location.z = 0.08 * math.sin(a)
        pb['pelvis'].rotation_euler.x = 0.14 * math.cos(a)
        pb['chest'].rotation_euler.x = -0.14 * math.cos(a)
        pb['fl_u'].rotation_euler.x = 0.72 * math.sin(a)
        pb['fl_l'].rotation_euler.x = max(0.0, -0.65 * math.cos(a))
        pb['fr_u'].rotation_euler.x = 0.72 * math.sin(a + 0.4)
        pb['fr_l'].rotation_euler.x = max(0.0, -0.65 * math.cos(a + 0.4))
        pb['bl_u'].rotation_euler.x = 0.74 * math.sin(a + math.pi)
        pb['bl_l'].rotation_euler.x = max(0.0, 0.56 * math.cos(a + math.pi))
        pb['br_u'].rotation_euler.x = 0.74 * math.sin(a + math.pi + 0.4)
        pb['br_l'].rotation_euler.x = max(0.0, 0.56 * math.cos(a + math.pi + 0.4))
        pb['neck'].rotation_euler.x = 0.16 + 0.08 * math.sin(a)

    add_action(arm, 'Idle', 48, idle_pose)
    add_action(arm, 'Walk', 24, walk_pose)
    add_action(arm, 'Run', 16, run_pose)
    export_creature('stag', [arm, mesh])


# ==============================================================================
# 3. TIMBER WOLF (Thick furred ruff, muscular chest/haunches, snout, bushy tail)
# ==============================================================================
def build_wolf():
    reset_scene()
    parts = [
        add_ellipsoid('wchest', (0, -0.25, 0.64), (0.18, 0.26, 0.22)),  # deep chest & ruff
        add_ellipsoid('wmid', (0, 0.06, 0.62), (0.15, 0.27, 0.18)),
        add_ellipsoid('whaunch', (0, 0.34, 0.63), (0.16, 0.22, 0.20)),
        add_ellipsoid('wruff', (0, -0.44, 0.73), (0.145, 0.17, 0.165)),
        add_ellipsoid('whead', (0, -0.58, 0.79), (0.105, 0.135, 0.105)),
        add_tube('wmuzzle', [
            ((0, -0.62, 0.77), 0.072),
            ((0, -0.76, 0.74), 0.044),
            ((0, -0.82, 0.73), 0.032),
        ], rings=10, scale_xy=(0.9, 0.85)),
        add_tube('wtail', [
            ((0, 0.45, 0.64), 0.056),
            ((0, 0.60, 0.56), 0.072),
            ((0, 0.76, 0.44), 0.058),
            ((0, 0.88, 0.34), 0.022),
        ], rings=10),
    ]
    for sx, sy, tag in [(-0.13, -0.26, 'fl'), (0.13, -0.26, 'fr'), (-0.13, 0.32, 'bl'), (0.13, 0.32, 'br')]:
        is_back = sy > 0
        parts.append(add_ellipsoid('wsh_' + tag, (sx * 0.85, sy, 0.55), (0.085, 0.11, 0.14)))
        parts.append(add_tube('wleg_' + tag, [
            ((sx, sy, 0.58), 0.082 if is_back else 0.075),
            ((sx, sy + (0.08 if is_back else -0.02), 0.34), 0.054),
            ((sx, sy + (0.04 if is_back else -0.02), 0.08), 0.036),
            ((sx, sy - 0.03, 0.0), 0.045),
        ], rings=10))
    for s in (-1, 1):
        parts.append(add_tube(f'wear_{s}', [
            ((s * 0.068, -0.55, 0.85), 0.034),
            ((s * 0.088, -0.54, 0.94), 0.020),
            ((s * 0.095, -0.53, 0.99), 0.008),
        ], rings=7))

    mesh = voxel_fuse(parts, 'Wolf', voxel_size=0.020, smooth_iters=4, target_tris=2200)

    def wolf_col(p, n):
        if p.y < -0.78:
            return (0.05, 0.05, 0.05)  # black nose
        # Amber eyes glinting subtly on sides of skull
        if -0.68 < p.y < -0.62 and 0.78 < p.z < 0.84 and 0.055 < abs(p.x) < 0.095:
            return (0.78, 0.58, 0.16)
        dark_back = max(0.0, n.z) * 0.55
        pale = max(0.0, min(1.0, (0.58 - p.z) * 2.1)) * 0.18
        v = 0.30 - dark_back * 0.16 + pale
        return (v * 0.95, v * 0.97, v * 1.03)

    paint_vertex_colors(mesh, wolf_col)
    mesh.data.materials.append(make_material('WolfFur', roughness=0.86))

    bones = [
        {'name': 'pelvis', 'head': (0, 0.18, 0.62), 'tail': (0, -0.06, 0.63), 'parent': None, 'w_rad': 0.24},
        {'name': 'chest', 'head': (0, -0.06, 0.63), 'tail': (0, -0.40, 0.68), 'parent': 'pelvis', 'w_rad': 0.26},
        {'name': 'head', 'head': (0, -0.42, 0.72), 'tail': (0, -0.82, 0.78), 'parent': 'chest', 'w_rad': 0.22},
        {'name': 'tail', 'head': (0, 0.44, 0.63), 'tail': (0, 0.88, 0.34), 'parent': 'pelvis', 'w_rad': 0.15},
        {'name': 'fl', 'head': (-0.13, -0.26, 0.58), 'tail': (-0.13, -0.27, 0.02), 'parent': 'chest', 'w_rad': 0.11, 'side_lock': -1},
        {'name': 'fr', 'head': (0.13, -0.26, 0.58), 'tail': (0.13, -0.27, 0.02), 'parent': 'chest', 'w_rad': 0.11, 'side_lock': 1},
        {'name': 'bl', 'head': (-0.13, 0.32, 0.58), 'tail': (-0.13, 0.32, 0.02), 'parent': 'pelvis', 'w_rad': 0.11, 'side_lock': -1},
        {'name': 'br', 'head': (0.13, 0.32, 0.58), 'tail': (0.13, 0.32, 0.02), 'parent': 'pelvis', 'w_rad': 0.11, 'side_lock': 1},
    ]
    arm = build_armature('wolf', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.4)

    def idle_pose(pb, t):
        a = t * 2 * math.pi
        pb['chest'].rotation_euler.x = 0.03 * math.sin(a)
        pb['head'].rotation_euler.z = 0.14 * math.sin(a)
        pb['tail'].rotation_euler.z = 0.18 * math.sin(a * 2)

    def walk_pose(pb, t):
        a = t * 2 * math.pi
        pb['pelvis'].location.z = 0.02 * abs(math.sin(a))
        pb['fl'].rotation_euler.x = 0.42 * math.sin(a)
        pb['fr'].rotation_euler.x = 0.42 * math.sin(a + math.pi)
        pb['bl'].rotation_euler.x = 0.40 * math.sin(a + math.pi * 0.8)
        pb['br'].rotation_euler.x = 0.40 * math.sin(a - math.pi * 0.2)
        pb['head'].rotation_euler.x = 0.10 + 0.04 * math.sin(a * 2)
        pb['tail'].rotation_euler.z = 0.14 * math.sin(a)

    def run_pose(pb, t):
        a = t * 2 * math.pi
        pb['pelvis'].location.z = 0.065 * math.sin(a)
        pb['pelvis'].rotation_euler.x = 0.18 * math.cos(a)
        pb['chest'].rotation_euler.x = -0.18 * math.cos(a)
        pb['fl'].rotation_euler.x = 0.78 * math.sin(a)
        pb['fr'].rotation_euler.x = 0.78 * math.sin(a + 0.35)
        pb['bl'].rotation_euler.x = 0.78 * math.sin(a + math.pi)
        pb['br'].rotation_euler.x = 0.78 * math.sin(a + math.pi + 0.35)
        pb['tail'].rotation_euler.x = 0.22 * math.cos(a)

    add_action(arm, 'Idle', 40, idle_pose)
    add_action(arm, 'Walk', 22, walk_pose)
    add_action(arm, 'Run', 14, run_pose)
    export_creature('wolf', [arm, mesh])


# ==============================================================================
# 4. RIVER TROUT (0.56 m sleek silvery olive fish)
# ==============================================================================
def build_trout():
    reset_scene()
    body = add_tube('trout_body', [
        ((0, -0.28, 0.0), 0.015),
        ((0, -0.20, 0.0), 0.048),
        ((0, -0.06, 0.0), 0.068),
        ((0, 0.10, 0.0), 0.052),
        ((0, 0.22, 0.0), 0.022),
        ((0, 0.28, 0.0), 0.012),
    ], rings=10, scale_xy=(0.56, 1.18))

    bm = bmesh.new()
    v0 = bm.verts.new((0, 0.24, 0.015))
    v1 = bm.verts.new((0, 0.24, -0.015))
    v2 = bm.verts.new((0, 0.38, 0.095))
    v3 = bm.verts.new((0, 0.34, 0.0))
    v4 = bm.verts.new((0, 0.38, -0.095))
    bm.faces.new((v0, v2, v3, v1))
    bm.faces.new((v1, v3, v4))
    d0 = bm.verts.new((0, -0.05, 0.065))
    d1 = bm.verts.new((0, 0.08, 0.052))
    d2 = bm.verts.new((0, 0.11, 0.125))
    d3 = bm.verts.new((0, -0.01, 0.115))
    bm.faces.new((d0, d1, d2, d3))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.008)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    fme = bpy.data.meshes.new('fins')
    bm.to_mesh(fme)
    bm.free()
    fins = bpy.data.objects.new('fins', fme)
    bpy.context.collection.objects.link(fins)

    mesh = join_objects([body, fins], 'Trout')

    def trout_col(p, n):
        top = max(0.0, min(1.0, (p.z + 0.05) / 0.12))
        return (0.18 * top + 0.54 * (1 - top), 0.26 * top + 0.58 * (1 - top), 0.20 * top + 0.56 * (1 - top))

    paint_vertex_colors(mesh, trout_col)
    mesh.data.materials.append(make_material('TroutScales', roughness=0.28, metallic=0.22))

    bones = [
        {'name': 'head', 'head': (0, -0.08, 0), 'tail': (0, -0.28, 0), 'parent': None, 'w_rad': 0.12},
        {'name': 'mid', 'head': (0, -0.08, 0), 'tail': (0, 0.14, 0), 'parent': 'head', 'w_rad': 0.12},
        {'name': 'tail', 'head': (0, 0.14, 0), 'tail': (0, 0.38, 0), 'parent': 'mid', 'w_rad': 0.12},
    ]
    arm = build_armature('trout', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.2)

    def swim_pose(pb, t):
        a = t * 2 * math.pi
        pb['head'].rotation_euler.z = 0.09 * math.sin(a)
        pb['mid'].rotation_euler.z = 0.24 * math.sin(a - 0.8)
        pb['tail'].rotation_euler.z = 0.44 * math.sin(a - 1.7)

    add_action(arm, 'Swim', 16, swim_pose)
    export_creature('trout', [arm, mesh])


# ==============================================================================
# 5. HOODED PILGRIM (1.78 m continuous cloaked dark-fantasy human NPC with pack & staff)
# ==============================================================================
def build_pilgrim():
    reset_scene()
    parts = [
        # Draped full travelling robe & wool cloak skirt with natural folds
        add_cloak_skirt('robe', [
            (1.46, 0.24, 0.17, 0.01),   # broad mantle shoulders
            (1.32, 0.26, 0.19, 0.02),   # draped cowl chest
            (1.06, 0.19, 0.15, 0.02),   # belted waist
            (0.84, 0.23, 0.19, 0.03),   # flared coat hips
            (0.42, 0.27, 0.23, 0.04),   # long weathered coat hem
        ], segs=22, fold_amp=0.055),
        # Shoulder mantle & heavy travelling pack on back
        add_ellipsoid('mantle', (0, 0.02, 1.41), (0.27, 0.19, 0.13)),
        add_ellipsoid('pack', (0, 0.21, 1.24), (0.17, 0.12, 0.22)),
        # Seamless neck + deep pointed hood + shadowed face inside
        add_ellipsoid('neck', (0, 0.0, 1.50), (0.10, 0.10, 0.10)),
        add_ellipsoid('hood', (0, 0.03, 1.66), (0.145, 0.175, 0.165), rot=(0.15, 0, 0)),
        add_ellipsoid('hood_tip', (0, 0.18, 1.61), (0.075, 0.12, 0.085), rot=(-0.45, 0, 0)),
        add_ellipsoid('face', (0, -0.07, 1.63), (0.085, 0.095, 0.105)),
    ]
    # Boots peeking cleanly beneath the coat hem + sleeved arms
    for s, tag in ((-1, 'l'), (1, 'r')):
        parts.append(add_tube('pleg_' + tag, [
            ((s * 0.11, 0.01, 0.65), 0.088),
            ((s * 0.11, 0.00, 0.36), 0.068),
            ((s * 0.11, 0.01, 0.10), 0.058),
            ((s * 0.11, -0.06, 0.02), 0.060),
        ], rings=10))
        parts.append(add_tube('parm_' + tag, [
            ((s * 0.24, 0.0, 1.40), 0.088),
            ((s * 0.28, -0.04, 1.12), 0.074),
            ((s * 0.26, -0.15 if s > 0 else -0.06, 0.88), 0.056),
        ], rings=10))

    body = voxel_fuse(parts, 'pilgrim_fused', voxel_size=0.024, smooth_iters=5, target_tris=2400)

    # Gnarled walking staff held firmly in right hand (joined crisp after voxel fuse)
    staff = add_tube('staff', [
        ((0.28, -0.19, 0.01), 0.020),
        ((0.27, -0.18, 0.90), 0.024),
        ((0.26, -0.19, 1.68), 0.023),
        ((0.23, -0.23, 1.90), 0.030),
        ((0.28, -0.21, 1.99), 0.015),
    ], rings=8)
    mesh = join_objects([body, staff], 'Pilgrim')

    def pilgrim_col(p, n):
        if p.x > 0.21 and p.y < -0.15:
            return (0.25, 0.17, 0.11)  # weathered oak staff
        # Shadowed face under hood
        if 1.54 < p.z < 1.71 and p.y < -0.11 and abs(p.x) < 0.095:
            return (0.42, 0.32, 0.26)
        # Leather backpack on back
        if p.y > 0.15 and 1.00 < p.z < 1.46 and abs(p.x) < 0.19:
            return (0.24, 0.16, 0.10)
        # Dark leather boots & waist belt
        if p.z < 0.34 or (1.02 < p.z < 1.10 and p.y < 0.15):
            return (0.12, 0.09, 0.07)
        # Weathered moss-charcoal hood/mantle & russet-taupe travelling coat
        fold = 0.025 * math.sin(p.x * 24 + p.z * 7)
        if p.z > 1.30:
            return (0.13 + fold, 0.16 + fold, 0.17 + fold)
        return (0.22 + fold, 0.18 + fold, 0.15 + fold)

    paint_vertex_colors(mesh, pilgrim_col)
    mesh.data.materials.append(make_material('PilgrimWool', roughness=0.90))

    bones = [
        {'name': 'hips', 'head': (0, 0, 0.88), 'tail': (0, 0, 1.15), 'parent': None, 'w_rad': 0.28},
        {'name': 'spine', 'head': (0, 0, 1.15), 'tail': (0, 0, 1.50), 'parent': 'hips', 'w_rad': 0.30},
        {'name': 'head', 'head': (0, 0, 1.50), 'tail': (0, 0.0, 1.82), 'parent': 'spine', 'w_rad': 0.22},
        {'name': 'arm_l', 'head': (-0.23, 0, 1.40), 'tail': (-0.26, -0.06, 0.86), 'parent': 'spine', 'w_rad': 0.14, 'side_lock': -1},
        {'name': 'arm_r', 'head': (0.23, 0, 1.40), 'tail': (0.27, -0.18, 0.86), 'parent': 'spine', 'w_rad': 0.19, 'side_lock': 1},
        {'name': 'leg_l', 'head': (-0.11, 0, 0.82), 'tail': (-0.11, 0, 0.02), 'parent': 'hips', 'w_rad': 0.16, 'side_lock': -1},
        {'name': 'leg_r', 'head': (0.11, 0, 0.82), 'tail': (0.11, 0, 0.02), 'parent': 'hips', 'w_rad': 0.16, 'side_lock': 1},
    ]
    arm = build_armature('pilgrim', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.4)

    def idle_pose(pb, t):
        a = t * 2 * math.pi
        pb['spine'].rotation_euler.x = 0.022 * math.sin(a)
        pb['head'].rotation_euler.z = 0.16 * math.sin(a * 0.5)
        pb['arm_l'].rotation_euler.x = 0.04 * math.sin(a)

    def walk_pose(pb, t):
        a = t * 2 * math.pi
        pb['hips'].location.z = 0.03 * abs(math.sin(a))
        pb['hips'].rotation_euler.y = 0.04 * math.sin(a)
        pb['leg_l'].rotation_euler.x = 0.38 * math.sin(a)
        pb['leg_r'].rotation_euler.x = -0.38 * math.sin(a)
        pb['arm_l'].rotation_euler.x = -0.30 * math.sin(a)
        pb['arm_r'].rotation_euler.x = 0.20 * math.sin(a)
        pb['spine'].rotation_euler.z = 0.05 * math.sin(a)

    add_action(arm, 'Idle', 48, idle_pose)
    add_action(arm, 'Walk', 26, walk_pose)
    export_creature('pilgrim', [arm, mesh])


# ==============================================================================
# 6. CHOIR STALKER (2.75 m tall gaunt cosmic-horror entity with bone crown & tattered shroud)
# ==============================================================================
def build_choir_stalker():
    reset_scene()
    parts = [
        # Continuous gaunt arched spine, ribcage, tattered waist-shroud & long bowed neck
        add_tube('spine_core', [
            ((0, 0.02, 1.32), 0.15),
            ((0, 0.00, 1.62), 0.14),
            ((0, -0.05, 1.95), 0.20),
            ((0, -0.14, 2.22), 0.14),
            ((0, -0.24, 2.40), 0.09),
        ], rings=12, scale_xy=(1.25, 0.88)),
        add_ellipsoid('ribcage', (0, -0.06, 1.92), (0.26, 0.18, 0.28)),
        add_ellipsoid('shoulders', (0, -0.08, 2.08), (0.34, 0.17, 0.14)),
        # Tattered dark shroud draping from waist down between its long stalking legs
        add_cloak_skirt('shroud', [
            (1.52, 0.18, 0.15, 0.02),
            (1.22, 0.22, 0.18, 0.05),
            (0.82, 0.26, 0.22, 0.09),
        ], segs=18, fold_amp=0.14),
        # Elongated pale bone mask-skull
        add_ellipsoid('skull', (0, -0.27, 2.48), (0.115, 0.155, 0.215), rot=(0.24, 0, 0)),
    ]
    for s, tag in ((-1, 'l'), (1, 'r')):
        # Long digitigrade stalking legs fused into pelvis
        parts.append(add_tube('sleg_' + tag, [
            ((s * 0.15, 0.02, 1.38), 0.105),
            ((s * 0.19, -0.10, 0.85), 0.068),
            ((s * 0.17, 0.12, 0.42), 0.050),
            ((s * 0.16, -0.02, 0.02), 0.044),
        ], rings=10))
        # Unnaturally long clawed arms fused smoothly into hunched shoulders
        parts.append(add_tube('sarm_' + tag, [
            ((s * 0.28, -0.08, 2.06), 0.095),
            ((s * 0.37, -0.02, 1.44), 0.060),
            ((s * 0.33, -0.18, 0.82), 0.042),
            ((s * 0.29, -0.27, 0.56), 0.020),
        ], rings=10))

    body = voxel_fuse(parts, 'stalker_fused', voxel_size=0.028, smooth_iters=5, target_tris=2500)

    # Crisp pale tuning-fork crown horns & dorsal spines added after voxel fuse
    details = [body]
    for s in (-1, 1):
        details.append(add_tube(f'shorn_{s}', [
            ((s * 0.075, -0.25, 2.60), 0.028),
            ((s * 0.18, -0.18, 2.86), 0.020),
            ((s * 0.13, -0.05, 3.10), 0.008),
        ], rings=7))
    for i in range(4):
        z = 1.66 + i * 0.15
        details.append(add_tube(f'dspine_{i}', [
            ((0, 0.06 - i * 0.03, z), 0.026),
            ((0, 0.26 - i * 0.02, z + 0.12), 0.013),
            ((0, 0.38, z + 0.20), 0.004),
        ], rings=5))

    mesh = join_objects(details, 'ChoirStalker')

    def stalker_col(p, n):
        # Eerie glowing violet sensory cleft down its featureless pale skull
        if p.z > 2.34 and p.z < 2.62 and p.y < -0.35 and abs(p.x) < 0.042:
            return (0.76, 0.48, 1.0)
        # Bleached bone skull & horns
        if p.z > 2.28:
            return (0.62, 0.60, 0.57)
        # Shadowed claws, feet & tattered hem
        if p.z < 0.90:
            return (0.07, 0.07, 0.10)
        rib = 0.045 * math.sin(p.z * 34.0)
        return (0.12 + rib, 0.11 + rib, 0.16 + rib)

    paint_vertex_colors(mesh, stalker_col)
    mesh.data.materials.append(make_material('StalkerFlesh', roughness=0.72,
                                             emission_rgba=(0.18, 0.08, 0.36, 1.0), emission_strength=0.025))

    bones = [
        {'name': 'hips', 'head': (0, 0.02, 1.36), 'tail': (0, -0.02, 1.70), 'parent': None, 'w_rad': 0.26},
        {'name': 'chest', 'head': (0, -0.02, 1.70), 'tail': (0, -0.16, 2.22), 'parent': 'hips', 'w_rad': 0.30},
        {'name': 'head', 'head': (0, -0.16, 2.22), 'tail': (0, -0.26, 3.05), 'parent': 'chest', 'w_rad': 0.26},
        {'name': 'arm_l', 'head': (-0.28, -0.08, 2.06), 'tail': (-0.31, -0.22, 0.56), 'parent': 'chest', 'w_rad': 0.17, 'side_lock': -1},
        {'name': 'arm_r', 'head': (0.28, -0.08, 2.06), 'tail': (0.31, -0.22, 0.56), 'parent': 'chest', 'w_rad': 0.17, 'side_lock': 1},
        {'name': 'leg_l', 'head': (-0.15, 0.02, 1.36), 'tail': (-0.16, 0.0, 0.02), 'parent': 'hips', 'w_rad': 0.18, 'side_lock': -1},
        {'name': 'leg_r', 'head': (0.15, 0.02, 1.36), 'tail': (0.16, 0.0, 0.02), 'parent': 'hips', 'w_rad': 0.18, 'side_lock': 1},
    ]
    arm = build_armature('choir_stalker', bones)
    bind_capsule_weights(mesh, arm, bones, power=3.4)

    def idle_pose(pb, t):
        a = t * 2 * math.pi
        pb['chest'].rotation_euler.y = 0.08 * math.sin(a)
        pb['chest'].rotation_euler.x = 0.06 * math.sin(a * 2)
        pb['head'].rotation_euler.y = -0.18 * math.sin(a)
        pb['arm_l'].rotation_euler.x = 0.10 * math.sin(a)
        pb['arm_r'].rotation_euler.x = -0.10 * math.sin(a)

    def walk_pose(pb, t):
        a = t * 2 * math.pi
        pb['hips'].location.z = 0.06 * abs(math.sin(a))
        pb['chest'].rotation_euler.x = 0.12 + 0.06 * math.sin(a * 2)
        pb['chest'].rotation_euler.y = 0.10 * math.sin(a)
        pb['head'].rotation_euler.y = -0.16 * math.sin(a)
        pb['leg_l'].rotation_euler.x = 0.48 * math.sin(a)
        pb['leg_r'].rotation_euler.x = -0.48 * math.sin(a)
        pb['arm_l'].rotation_euler.x = -0.38 * math.sin(a)
        pb['arm_r'].rotation_euler.x = 0.38 * math.sin(a)

    add_action(arm, 'Idle', 54, idle_pose)
    add_action(arm, 'Walk', 30, walk_pose)
    export_creature('choir_stalker', [arm, mesh])


print('Building 6 seamless voxel-sculpted rigged creatures in Blender 5.3...')
build_raven()
build_stag()
build_wolf()
build_trout()
build_pilgrim()
build_choir_stalker()

manifest = [
    {'id': 'raven', 'name': 'Raven', 'kind': 'air', 'height': 0.25, 'radius': 0.55},
    {'id': 'stag', 'name': 'Woodland Stag', 'kind': 'land', 'height': 1.85, 'radius': 0.65},
    {'id': 'wolf', 'name': 'Timber Wolf', 'kind': 'land', 'height': 0.92, 'radius': 0.48},
    {'id': 'trout', 'name': 'River Trout', 'kind': 'water', 'height': 0.18, 'radius': 0.30},
    {'id': 'pilgrim', 'name': 'Hooded Pilgrim', 'kind': 'npc', 'height': 1.78, 'radius': 0.42},
    {'id': 'choir_stalker', 'name': 'Choir Stalker', 'kind': 'horror', 'height': 2.75, 'radius': 0.55},
]
with open(os.path.join(OUT_DIR, 'manifest.json'), 'w') as f:
    json.dump(manifest, f, indent=2)
print('Done!')
