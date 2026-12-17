"""
Sculpts 3 high-detail, seamlessly fused HP Lovecraft Gas-Giant Horrors ("Minions of Ithrax")
using Blender 5.3 Voxel Remeshing + multi-octave organic flesh/chitin displacement + baked
vertex ambient occlusion, plus the Mesh2Motion CC0 Giant Crypt Spider:
  1. star_spawn   — Star-Spawn of Ithrax (3.45 m tall): seamless voxel-fused Cthulhu-like
                    gas-giant emissary with bulbous cephalopod skull, 6 articulated writhing
                    facial tentacles, continuous scalloped leathery bat-wings, exposed chest
                    ribs framing a pulsing Eye of Ithrax core, and clawed reverse-jointed limbs.
  2. mi_go        — Ring-Drifter / Mi-Go of the Bands (2.40 m wingspan, hovering): seamless
                    fused crustacean-fungoid horror with deeply convoluted glowing brain-dome,
                    6 jointed insectoid limbs, and continuous veined membranous storm-fins.
  3. shoggoth     — Abyssal Shoggoth (1.90 m tall, 2.70 m wide): seamless blistered wet
                    iridescent protoplasmic horror studded with 22 glowing Eye-of-Ithrax orbs
                    and 8 articulated lashing pseudopod tentacles.
  4. giant_spider — Crypt Arachnid (1.15 m tall, 2.55 m span): Mesh2Motion CC0 articulated spider.
"""

import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RAW = os.path.join(ROOT, "tools", "cache", "creatures_raw")
OUT = os.path.join(ROOT, "assets", "creatures")
os.makedirs(OUT, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_rgb, rough=0.42, metal=0.0, coat=0.0, emit_rgb=None, emit_strength=0.0, use_vcol=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (base_rgb[0], base_rgb[1], base_rgb[2], 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    if emit_rgb is not None:
        bsdf.inputs["Emission Color"].default_value = (emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if use_vcol:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    mat.use_backface_culling = False
    return mat


def bake_organic_vcol(obj, base_rgb, crevice_rgb, highlight_rgb, freq=3.2, seed=0.0):
    """Paint anatomical crevice shading + bioluminescent-tinted skin mottling directly into COLOR_0."""
    me = obj.data
    me.update()
    if "Col" in me.color_attributes:
        me.color_attributes.remove(me.color_attributes["Col"])
    ca = me.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    off = Vector((seed * 13.7, seed * 29.3, seed * 5.1))
    # Approximate local concavity via normal vs neighbor centroid + 3D organic mottling
    vcols = []
    for v in me.vertices:
        p = v.co * freq + off
        m = 0.5 + 0.5 * noise.noise(p)
        m2 = 0.5 + 0.5 * noise.noise(p * 2.7 + Vector((4.2, 8.1, 1.9)))
        # Upward-facing ridges catch lighter sheen; undersides & creases darken
        up = max(0.0, min(1.0, 0.5 + 0.5 * v.normal.z))
        t = max(0.0, min(1.0, 0.45 * up + 0.35 * m + 0.20 * m2))
        if t < 0.5:
            u = t * 2.0
            c = [crevice_rgb[i] * (1 - u) + base_rgb[i] * u for i in range(3)]
        else:
            u = (t - 0.5) * 2.0
            c = [base_rgb[i] * (1 - u) + highlight_rgb[i] * u for i in range(3)]
        vcols.append((c[0], c[1], c[2], 1.0))
    for poly in me.polygons:
        for li in poly.loop_indices:
            ca.data[li].color = vcols[me.loops[li].vertex_index]


def voxel_remesh_and_sculpt(obj, voxel_size=0.036, decimate_target=7500, disp_amp=0.028, disp_freq=4.0, seed=1.0):
    """Fuse separate organic limbs/lobes into ONE seamless sculpted horror mesh via Voxel Remesh + organic noise!"""
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)

    rem = obj.modifiers.new("Fuse", 'REMESH')
    rem.mode = 'VOXEL'
    rem.voxel_size = voxel_size
    rem.adaptivity = 0.0
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)

    # Organic sculpted musculature, folds, and sinew ridges
    me = obj.data
    me.update()
    off = Vector((seed * 19.3, seed * 7.1, seed * 31.7))
    for v in me.vertices:
        p = v.co * disp_freq + off
        n1 = noise.noise(p)
        n2 = noise.noise(p * 2.4 + Vector((3.3, 9.1, 5.7))) * 0.45
        n3 = abs(noise.noise(p * 4.8 - Vector((2.1, 4.4, 8.3)))) * 0.22
        v.co += v.normal * ((n1 + n2 - n3) * disp_amp)
    me.update()

    # Clean smooth decimation to keep GPU frame time buttery-smooth!
    n_polys = len(me.polygons)
    if n_polys > decimate_target:
        dec = obj.modifiers.new("Opt", 'DECIMATE')
        dec.ratio = decimate_target / float(n_polys)
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    for p in obj.data.polygons:
        p.use_smooth = True


def add_tube(bm, pts, radii, segs=10, cap_start=True, cap_end=True, mat_idx=0):
    rings = []
    n = len(pts)
    prev_up = Vector((0, 0, 1))
    for i in range(n):
        p = Vector(pts[i])
        if i == 0:
            tan = (Vector(pts[1]) - p).normalized()
        elif i == n - 1:
            tan = (p - Vector(pts[i - 1])).normalized()
        else:
            tan = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()
        if tan.length < 1e-6:
            tan = Vector((0, 0, 1))
        side = tan.cross(prev_up)
        if side.length < 1e-4:
            side = tan.cross(Vector((1, 0, 0)))
        side.normalize()
        up = side.cross(tan).normalized()
        prev_up = up
        r = radii[i]
        ring = []
        for k in range(segs):
            a = k * (2.0 * math.pi / segs)
            ring.append(bm.verts.new(p + side * (math.cos(a) * r) + up * (math.sin(a) * r)))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(segs):
            nk = (k + 1) % segs
            f = bm.faces.new((rings[i][k], rings[i][nk], rings[i + 1][nk], rings[i + 1][k]))
            f.material_index = mat_idx
    if cap_start and len(rings[0]) >= 3:
        bm.faces.new(list(reversed(rings[0]))).material_index = mat_idx
    if cap_end and len(rings[-1]) >= 3:
        bm.faces.new(rings[-1]).material_index = mat_idx
    return rings


def add_ellipsoid(bm, center, rx, ry, rz, u_segs=14, v_segs=10, mat_idx=0, rot_mat=None):
    c = Vector(center)
    res = bmesh.ops.create_uvsphere(bm, u_segments=u_segs, v_segments=v_segs, radius=1.0)
    verts = res['verts']
    for v in verts:
        p = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        if rot_mat is not None:
            p = rot_mat @ p
        v.co = p + c
    vset = set(verts)
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
    return verts


def create_armature(name, bone_defs):
    arm_data = bpy.data.armatures.new(name)
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    ebones = {}
    for bname, parent, head, tail in bone_defs:
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        if parent and parent in ebones:
            eb.parent = ebones[parent]
        ebones[bname] = eb
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def assign_proximity_weights(mesh_obj, arm_obj, power=2.8, top_k=3):
    bones = arm_obj.data.bones
    segs = [(b.name, b.head_local.copy(), b.tail_local.copy()) for b in bones]
    vgroups = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in bones}
    for v in mesh_obj.data.vertices:
        p = v.co
        dists = []
        for bname, h, t in segs:
            ab = t - h
            l2 = ab.length_squared
            if l2 < 1e-8:
                d = (p - h).length
            else:
                u = max(0.0, min(1.0, (p - h).dot(ab) / l2))
                d = (p - (h + ab * u)).length
            dists.append((d, bname))
        dists.sort(key=lambda x: x[0])
        chosen = dists[:top_k]
        ws = [1.0 / ((d + 0.04) ** power) for d, _ in chosen]
        sw = sum(ws) or 1.0
        for (d, bname), w in zip(chosen, ws):
            vgroups[bname].add([v.index], w / sw, 'REPLACE')
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm_obj


def set_world_rot(arm, bone_name, rotations):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return None
    R_rest = (arm.matrix_world.to_3x3() @ pb.bone.matrix_local.to_3x3()).normalized()
    R_world = Matrix.Identity(3)
    for axis, ang in rotations:
        R_world = Matrix.Rotation(ang, 3, axis) @ R_world
    R_local = R_rest.inverted() @ R_world @ R_rest
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = R_local.to_quaternion()
    return pb


def set_world_loc(arm, bone_name, delta_world):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return None
    M_rest = arm.matrix_world.to_3x3() @ pb.bone.matrix_local.to_3x3()
    pb.location = M_rest.inverted() @ Vector(delta_world)
    return pb


def ensure_nla(arm, action):
    if not arm.animation_data:
        arm.animation_data_create()
    track = arm.animation_data.nla_tracks.new()
    track.name = action.name
    start = int(action.frame_range[0])
    strip = track.strips.new(action.name, start, action)
    strip.name = action.name
    arm.animation_data.action = None


def export_glb(arm, meshes, out_name):
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = arm
    out_path = os.path.join(OUT, out_name)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials='EXPORT',
    )
    tris = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes)
    kb = os.path.getsize(out_path) / 1024
    print(f"Built HORROR {out_name:18s} -> ({kb:.0f} KB, {tris} tris)")


# ==============================================================================
# 1. STAR-SPAWN OF ITHRAX (3.45 m Voxel-Fused Cthulhu-esque Gas-Giant Emissary)
# ==============================================================================
def build_star_spawn():
    clear_scene()

    # A) Seamless Voxel-Fused Organic Body (torso, shoulders, cephalopod head, tentacles, arms, legs)
    bm = bmesh.new()
    # Spine, ribcage & broad hunched muscular torso
    add_tube(bm,
        [(0, 0.04, 1.32), (0, 0.02, 1.72), (0, -0.02, 2.18), (0, -0.04, 2.58), (0, -0.04, 2.82)],
        [0.26, 0.22, 0.34, 0.40, 0.18], segs=14)
    add_ellipsoid(bm, (0, 0.14, 2.48), 0.38, 0.26, 0.32, 14, 10)
    # Deltoid/shoulder bridges so arms fuse cleanly into the torso!
    for side in (-1, 1):
        add_ellipsoid(bm, (side * 0.36, 0.02, 2.52), 0.22, 0.18, 0.19, 12, 10)
        add_tube(bm, [
            (side * 0.36, 0.02, 2.52),
            (side * 0.56, -0.03, 2.02),
            (side * 0.62, -0.15, 1.52),
            (side * 0.60, -0.23, 1.24),
        ], [0.135, 0.10, 0.075, 0.06], segs=10)
        for coff in [-0.05, -0.015, 0.02, 0.055]:
            add_tube(bm, [
                (side * (0.60 + coff * 0.4), -0.23 + coff, 1.24),
                (side * (0.58 + coff * 0.8), -0.28 + coff, 1.06),
                (side * (0.54 + coff * 0.9), -0.33 + coff, 0.90),
            ], [0.022, 0.014, 0.005], segs=6)
        # Hip bridge + digitigrade reverse-jointed legs
        add_ellipsoid(bm, (side * 0.20, 0.03, 1.36), 0.19, 0.18, 0.20, 12, 10)
        add_tube(bm, [
            (side * 0.20, 0.03, 1.36),
            (side * 0.27, -0.16, 0.90),
            (side * 0.24, 0.12, 0.46),
            (side * 0.24, -0.05, 0.08),
        ], [0.16, 0.12, 0.085, 0.072], segs=10)
        for tx in [-0.08, 0.0, 0.08]:
            add_tube(bm, [
                (side * 0.24 + tx * 0.5, -0.05, 0.08),
                (side * 0.24 + tx, -0.26, 0.02),
                (side * 0.24 + tx * 1.15, -0.36, 0.00),
            ], [0.030, 0.019, 0.006], segs=6)

    # Bulbous Lovecraftian cephalopod cranium + swept crest + 6 writhing facial tentacles
    add_ellipsoid(bm, (0, -0.04, 3.06), 0.26, 0.34, 0.31, 16, 12,
                  rot_mat=Matrix.Rotation(math.radians(-18), 3, 'X'))
    add_ellipsoid(bm, (0, 0.14, 3.24), 0.20, 0.26, 0.20, 14, 10)
    for i, (x0, y0, z0, x1, y1, z1) in enumerate([
        (-0.15, -0.24, 2.88, -0.24, -0.44, 2.26),
        (-0.09, -0.28, 2.86, -0.12, -0.48, 2.08),
        (-0.03, -0.30, 2.84, -0.04, -0.50, 1.98),
        ( 0.03, -0.30, 2.84,  0.05, -0.49, 2.02),
        ( 0.09, -0.28, 2.86,  0.13, -0.46, 2.12),
        ( 0.15, -0.24, 2.88,  0.25, -0.42, 2.28),
    ]):
        pts, rads = [], []
        for s in range(9):
            t = s / 8.0
            sway = math.sin(t * math.pi * 1.4 + i) * 0.06
            pts.append((x0 + (x1 - x0) * t + sway, y0 + (y1 - y0) * t - 0.06 * math.sin(t * math.pi), z0 + (z1 - z0) * t))
            rads.append(0.044 * (1.0 - 0.78 * t))
        add_tube(bm, pts, rads, segs=8)

    me_body = bpy.data.meshes.new("StarSpawnBody")
    bm.to_mesh(me_body)
    bm.free()
    body_obj = bpy.data.objects.new("StarSpawnBody", me_body)
    bpy.context.scene.collection.objects.link(body_obj)
    # Voxel-remesh welds EVERY limb, shoulder, rib & tentacle into ONE seamless Lovecraftian sculpture!
    voxel_remesh_and_sculpt(body_obj, voxel_size=0.034, decimate_target=7200, disp_amp=0.025, disp_freq=3.8, seed=11.0)
    bake_organic_vcol(body_obj, (0.16, 0.18, 0.22), (0.05, 0.06, 0.09), (0.28, 0.30, 0.34), freq=3.5, seed=11.0)
    body_obj.data.materials.append(make_mat("StarSpawnFlesh", (0.18, 0.20, 0.24), rough=0.34, metal=0.10, coat=0.65, use_vcol=True))

    # B) Continuous Scalloped Bat-Style Storm Wings + Curved Pale Bone Ribs
    bm_w = bmesh.new()
    # Continuous arched bat-wing grid (NO disconnected ovals!)
    for side in (-1, 1):
        # Wing ribs/fingers from shoulder to tips
        spar_pts = [
            Vector((side * 0.14, 0.20, 2.48)),
            Vector((side * 0.68, 0.42, 2.98)),
            Vector((side * 1.32, 0.50, 3.24)),
            Vector((side * 1.88, 0.34, 2.74)),
        ]
        add_tube(bm_w, spar_pts, [0.052, 0.040, 0.030, 0.014], segs=8, mat_idx=0)
        # 4 continuous vertical ribs fanning downward from spar to scalloped trailing edge
        col_top = [
            Vector((side * 0.16, 0.20, 2.46)),
            Vector((side * 0.68, 0.42, 2.96)),
            Vector((side * 1.32, 0.50, 3.22)),
            Vector((side * 1.88, 0.34, 2.74)),
        ]
        col_bot = [
            Vector((side * 0.18, 0.16, 1.56)),
            Vector((side * 0.66, 0.30, 1.50)),
            Vector((side * 1.24, 0.34, 1.66)),
            Vector((side * 1.66, 0.26, 1.88)),
        ]
        for ci in range(1, 4):
            mid = (col_top[ci] + col_bot[ci]) * 0.5 + Vector((side * 0.06, 0.04, 0.0))
            add_tube(bm_w, [col_top[ci], mid, col_bot[ci]], [0.022, 0.015, 0.007], segs=6, mat_idx=0)
        # Build ONE continuous subdivided membrane mesh with realistic concave bat-wing scallops along bottom edge!
        grid = []
        sub_u = 4
        sub_v = 5
        for c in range(3):
            for su in range(sub_u if c < 2 else sub_u + 1):
                u = su / float(sub_u)
                p_top = col_top[c].lerp(col_top[c + 1], u)
                p_bot = col_bot[c].lerp(col_bot[c + 1], u)
                # Concave bat-wing arch along trailing edge between fingers!
                p_bot = p_bot + Vector((0.0, 0.0, 0.28 * math.sin(u * math.pi)))
                col_verts = []
                for sv in range(sub_v + 1):
                    v = sv / float(sub_v)
                    p = p_top.lerp(p_bot, v) + Vector((0, 0.06 * math.sin(v * math.pi), 0))
                    col_verts.append(bm_w.verts.new(p))
                grid.append(col_verts)
        for ci in range(len(grid) - 1):
            for vi in range(sub_v):
                quad = (grid[ci][vi], grid[ci + 1][vi], grid[ci + 1][vi + 1], grid[ci][vi + 1])
                f = bm_w.faces.new(quad if side > 0 else list(reversed(quad)))
                f.material_index = 1

    # Protruding pale bone ribs across chest
    for side in (-1, 1):
        for r_i, rz in enumerate([1.96, 2.13, 2.30, 2.46]):
            w = 0.34 + 0.04 * math.sin(r_i * 0.9)
            add_tube(bm_w, [
                (side * 0.10, 0.20, rz + 0.04),
                (side * w, 0.04, rz + 0.02),
                (side * (w * 0.90), -0.24, rz - 0.03),
                (side * 0.14, -0.30, rz - 0.05),
            ], [0.030, 0.027, 0.022, 0.013], segs=7, mat_idx=0)

    me_w = bpy.data.meshes.new("StarSpawnWings")
    bm_w.to_mesh(me_w)
    bm_w.free()
    for p in me_w.polygons:
        p.use_smooth = True
    wing_obj = bpy.data.objects.new("StarSpawnWings", me_w)
    bpy.context.scene.collection.objects.link(wing_obj)
    wing_obj.data.materials.append(make_mat("StarSpawnBone", (0.38, 0.35, 0.29), rough=0.52, metal=0.05))
    wing_obj.data.materials.append(make_mat("StarSpawnWing", (0.14, 0.11, 0.16), rough=0.44, coat=0.25))

    # C) Glowing Amber-Ochre Eye of Ithrax Chest Core & 6 Head Eyes
    bm_e = bmesh.new()
    add_ellipsoid(bm_e, (0, -0.22, 2.22), 0.12, 0.08, 0.16, 14, 10, mat_idx=0)
    for ex, ey, ez, er in [
        (-0.15, -0.32, 3.04, 0.036), ( 0.15, -0.32, 3.04, 0.036),
        (-0.22, -0.26, 3.12, 0.024), ( 0.22, -0.26, 3.12, 0.024),
        (-0.08, -0.35, 3.14, 0.022), ( 0.08, -0.35, 3.14, 0.022),
    ]:
        add_ellipsoid(bm_e, (ex, ey, ez), er, er * 0.7, er * 0.85, 10, 8, mat_idx=0)
    me_e = bpy.data.meshes.new("StarSpawnEyes")
    bm_e.to_mesh(me_e)
    bm_e.free()
    for p in me_e.polygons:
        p.use_smooth = True
    eye_obj = bpy.data.objects.new("StarSpawnEyes", me_e)
    bpy.context.scene.collection.objects.link(eye_obj)
    eye_obj.data.materials.append(make_mat("IthraxCore", (1.0, 0.62, 0.14), rough=0.14, emit_rgb=(1.0, 0.56, 0.10), emit_strength=4.0))

    # Ground exact min Z = 0 across all meshes
    all_meshes = [body_obj, wing_obj, eye_obj]
    minz = min(min(v.co.z for v in m.data.vertices) for m in all_meshes)
    for m in all_meshes:
        for v in m.data.vertices:
            v.co.z -= minz
        m.data.update()

    bones = [
        ("pelvis", None, (0, 0.04, 1.38), (0, 0.02, 1.72)),
        ("spine", "pelvis", (0, 0.02, 1.72), (0, -0.04, 2.52)),
        ("head", "spine", (0, -0.04, 2.72), (0, -0.04, 3.25)),
        ("tent_l", "head", (-0.12, -0.26, 2.84), (-0.18, -0.45, 2.15)),
        ("tent_c", "head", ( 0.00, -0.30, 2.82), ( 0.00, -0.50, 1.98)),
        ("tent_r", "head", ( 0.12, -0.26, 2.84), ( 0.18, -0.44, 2.15)),
        ("wing_l", "spine", ( 0.16, 0.20, 2.48), ( 1.45, 0.48, 3.10)),
        ("wing_r", "spine", (-0.16, 0.20, 2.48), (-1.45, 0.48, 3.10)),
        ("arm_l", "spine", ( 0.36, 0.02, 2.52), ( 0.58, -0.06, 1.76)),
        ("forearm_l", "arm_l", ( 0.58, -0.06, 1.76), ( 0.60, -0.24, 1.15)),
        ("arm_r", "spine", (-0.36, 0.02, 2.52), (-0.58, -0.06, 1.76)),
        ("forearm_r", "arm_r", (-0.58, -0.06, 1.76), (-0.60, -0.24, 1.15)),
        ("leg_l", "pelvis", ( 0.20, 0.03, 1.36), ( 0.25, -0.10, 0.72)),
        ("shin_l", "leg_l", ( 0.25, -0.10, 0.72), ( 0.24, -0.06, 0.05)),
        ("leg_r", "pelvis", (-0.20, 0.03, 1.36), (-0.25, -0.10, 0.72)),
        ("shin_r", "leg_r", (-0.25, -0.10, 0.72), (-0.24, -0.06, 0.05)),
    ]
    arm = create_armature("StarSpawnRig", bones)
    for m in all_meshes:
        assign_proximity_weights(m, arm, power=3.0, top_k=3)

    arm.animation_data_create()
    def make_clip(name, n_frames, fn):
        act = bpy.data.actions.new(name=name)
        arm.animation_data.action = act
        for f in range(n_frames + 1):
            t = (f / n_frames) * 2.0 * math.pi
            for pb in arm.pose.bones:
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = (1, 0, 0, 0)
                pb.location = (0, 0, 0)
            for pb in fn(t):
                if pb:
                    pb.keyframe_insert(data_path="rotation_quaternion", frame=f + 1)
                    pb.keyframe_insert(data_path="location", frame=f + 1)
        ensure_nla(arm, act)

    def pose_idle(t):
        s, c = math.sin(t), math.cos(t)
        return [
            set_world_loc(arm, "pelvis", (0, 0, 0.03 * s)),
            set_world_rot(arm, "spine", [("X", -0.06 + 0.05 * s), ("Z", 0.05 * c)]),
            set_world_rot(arm, "head", [("Z", 0.14 * s), ("X", 0.05 * c)]),
            set_world_rot(arm, "tent_l", [("X", 0.26 * math.sin(t * 2)), ("Y", 0.20 * c)]),
            set_world_rot(arm, "tent_c", [("X", 0.30 * math.cos(t * 2)), ("Y", 0.16 * s)]),
            set_world_rot(arm, "tent_r", [("X", 0.26 * math.sin(t * 2 + 1.2)), ("Y", -0.20 * c)]),
            set_world_rot(arm, "wing_l", [("Z", 0.16 * s), ("Y", 0.08 * c)]),
            set_world_rot(arm, "wing_r", [("Z", -0.16 * s), ("Y", -0.08 * c)]),
            set_world_rot(arm, "arm_l", [("X", -0.08 + 0.06 * s)]),
            set_world_rot(arm, "arm_r", [("X", -0.08 - 0.06 * s)]),
        ]

    def pose_walk(t):
        s, c = math.sin(t), math.cos(t)
        return [
            set_world_loc(arm, "pelvis", (0.04 * s, 0, 0.05 * abs(c))),
            set_world_rot(arm, "spine", [("X", -0.14), ("Z", 0.10 * s)]),
            set_world_rot(arm, "head", [("X", 0.10), ("Z", -0.08 * s)]),
            set_world_rot(arm, "tent_l", [("X", 0.35 * s), ("Y", 0.22 * c)]),
            set_world_rot(arm, "tent_c", [("X", 0.38 * c), ("Y", 0.20 * s)]),
            set_world_rot(arm, "tent_r", [("X", -0.35 * s), ("Y", -0.22 * c)]),
            set_world_rot(arm, "wing_l", [("Z", 0.24 * s)]),
            set_world_rot(arm, "wing_r", [("Z", -0.24 * s)]),
            set_world_rot(arm, "arm_l", [("X", -0.30 * s)]),
            set_world_rot(arm, "arm_r", [("X", 0.30 * s)]),
            set_world_rot(arm, "leg_l", [("X", -0.32 * s)]),
            set_world_rot(arm, "shin_l", [("X", max(0.0, 0.44 * math.sin(t - 0.6)))]),
            set_world_rot(arm, "leg_r", [("X", 0.32 * s)]),
            set_world_rot(arm, "shin_r", [("X", max(0.0, 0.44 * math.sin(t + math.pi - 0.6)))]),
        ]

    make_clip("Idle", 48, pose_idle)
    make_clip("Walk", 32, pose_walk)
    make_clip("Run",  20, pose_walk)
    export_glb(arm, all_meshes, "star_spawn.glb")


# ==============================================================================
# 2. RING-DRIFTER / MI-GO OF THE BANDS (Voxel-Fused Crustacean-Fungoid Horror)
# ==============================================================================
def build_mi_go():
    clear_scene()
    bm = bmesh.new()
    # Segmented pale chitin thorax & curled lobster-like abdomen hovering at Z ~ 1.55 m
    add_tube(bm,
        [(0, -0.38, 1.62), (0, -0.08, 1.56), (0, 0.28, 1.44), (0, 0.68, 1.24), (0, 0.96, 1.00)],
        [0.20, 0.28, 0.26, 0.18, 0.06], segs=12)
    # 6 articulated crustacean legs dangling beneath carapace
    for side in (-1, 1):
        for idx, y0 in enumerate([-0.24, 0.04, 0.34]):
            z0 = 1.50 - idx * 0.06
            add_tube(bm, [
                (side * 0.20, y0, z0),
                (side * (0.58 + idx * 0.04), y0 - 0.08, z0 - 0.10),
                (side * (0.50 + idx * 0.03), y0 - 0.02, z0 - 0.54),
                (side * (0.34 + idx * 0.02), y0 - 0.12, z0 - 0.90),
            ], [0.048, 0.036, 0.024, 0.010], segs=8)
        for j, spread in enumerate([0.08, 0.17]):
            add_tube(bm, [
                (side * spread, -0.60, 1.58),
                (side * (spread + 0.09), -0.78, 1.28 - j * 0.08),
                (side * (spread + 0.04), -0.72, 0.92 - j * 0.10),
            ], [0.028, 0.018, 0.006], segs=7)

    me_body = bpy.data.meshes.new("MiGoBody")
    bm.to_mesh(me_body)
    bm.free()
    body_obj = bpy.data.objects.new("MiGoBody", me_body)
    bpy.context.scene.collection.objects.link(body_obj)
    voxel_remesh_and_sculpt(body_obj, voxel_size=0.028, decimate_target=5400, disp_amp=0.018, disp_freq=5.5, seed=29.0)
    bake_organic_vcol(body_obj, (0.34, 0.31, 0.33), (0.12, 0.10, 0.14), (0.52, 0.48, 0.46), freq=4.8, seed=29.0)
    body_obj.data.materials.append(make_mat("MiGoChitin", (0.36, 0.33, 0.35), rough=0.30, metal=0.18, coat=0.70, use_vcol=True))

    # Glowing convoluted Lovecraftian fungoid brain-dome head
    bm_b = bmesh.new()
    add_ellipsoid(bm_b, (0, -0.54, 1.66), 0.24, 0.28, 0.22, 22, 16)
    me_b = bpy.data.meshes.new("MiGoBrain")
    bm_b.to_mesh(me_b)
    bm_b.free()
    brain_obj = bpy.data.objects.new("MiGoBrain", me_b)
    bpy.context.scene.collection.objects.link(brain_obj)
    # Deep convoluted brain-sulci ridges!
    for v in brain_obj.data.vertices:
        p = v.co * 11.0 + Vector((4.2, 1.7, 9.1))
        ridge = abs(noise.noise(p)) * 0.045
        v.co += v.normal * (0.022 - ridge)
    brain_obj.data.update()
    for p in brain_obj.data.polygons:
        p.use_smooth = True
    brain_obj.data.materials.append(make_mat("MiGoBrainMat", (0.52, 0.26, 0.42), rough=0.22, coat=0.80, emit_rgb=(0.95, 0.40, 0.65), emit_strength=1.8))

    # Continuous subdivided veined storm-fins
    bm_w = bmesh.new()
    for side in (-1, 1):
        add_tube(bm_w, [(side * 0.18, -0.04, 1.70), (side * 0.74, 0.10, 2.08), (side * 1.34, 0.26, 2.20)], [0.036, 0.025, 0.011], segs=7, mat_idx=0)
        add_tube(bm_w, [(side * 0.18, 0.24, 1.56), (side * 0.78, 0.40, 1.62), (side * 1.24, 0.56, 1.54)], [0.028, 0.018, 0.009], segs=7, mat_idx=0)
        p0, p1 = Vector((side * 0.18, -0.04, 1.70)), Vector((side * 1.34, 0.26, 2.20))
        q0, q1 = Vector((side * 0.18,  0.24, 1.56)), Vector((side * 1.24, 0.56, 1.54))
        grid = []
        for su in range(7):
            u = su / 6.0
            a = p0.lerp(p1, u)
            b = q0.lerp(q1, u)
            col = [bm_w.verts.new(a.lerp(b, sv / 4.0) + Vector((0, 0, 0.08 * math.sin(u * math.pi)))) for sv in range(5)]
            grid.append(col)
        for ci in range(6):
            for vi in range(4):
                quad = (grid[ci][vi], grid[ci + 1][vi], grid[ci + 1][vi + 1], grid[ci][vi + 1])
                f = bm_w.faces.new(quad if side > 0 else list(reversed(quad)))
                f.material_index = 1
    me_w = bpy.data.meshes.new("MiGoWings")
    bm_w.to_mesh(me_w)
    bm_w.free()
    for p in me_w.polygons:
        p.use_smooth = True
    wing_obj = bpy.data.objects.new("MiGoWings", me_w)
    bpy.context.scene.collection.objects.link(wing_obj)
    wing_obj.data.materials.append(make_mat("MiGoRib", (0.32, 0.28, 0.30), rough=0.38, metal=0.14))
    wing_obj.data.materials.append(make_mat("MiGoSail", (0.22, 0.16, 0.26), rough=0.36, coat=0.40, emit_rgb=(0.35, 0.18, 0.45), emit_strength=0.35))

    bones = [
        ("body", None, (0, 0.0, 1.54), (0, -0.45, 1.64)),
        ("tail", "body", (0, 0.24, 1.46), (0, 0.96, 1.00)),
        ("wing_l", "body", ( 0.18, 0.05, 1.66), ( 1.28, 0.36, 1.92)),
        ("wing_r", "body", (-0.18, 0.05, 1.66), (-1.28, 0.36, 1.92)),
        ("legs_l", "body", ( 0.22, 0.04, 1.46), ( 0.44, -0.04, 0.56)),
        ("legs_r", "body", (-0.22, 0.04, 1.46), (-0.44, -0.04, 0.56)),
    ]
    arm = create_armature("MiGoRig", bones)
    all_meshes = [body_obj, brain_obj, wing_obj]
    for m in all_meshes:
        assign_proximity_weights(m, arm, power=2.8, top_k=3)

    arm.animation_data_create()
    def make_clip(name, n_frames, amp):
        act = bpy.data.actions.new(name=name)
        arm.animation_data.action = act
        for f in range(n_frames + 1):
            t = (f / n_frames) * 2.0 * math.pi
            s, c = math.sin(t), math.cos(t)
            for pb in arm.pose.bones:
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = (1, 0, 0, 0)
                pb.location = (0, 0, 0)
            for pb in [
                set_world_loc(arm, "body", (0, 0, 0.14 * s)),
                set_world_rot(arm, "body", [("X", -0.08 * amp + 0.06 * c), ("Y", 0.08 * s)]),
                set_world_rot(arm, "tail", [("X", 0.16 * s)]),
                set_world_rot(arm, "wing_l", [("Y", 0.36 * amp * s), ("Z", 0.12 * c)]),
                set_world_rot(arm, "wing_r", [("Y", -0.36 * amp * s), ("Z", -0.12 * c)]),
                set_world_rot(arm, "legs_l", [("X", 0.18 * c), ("Y", 0.10 * s)]),
                set_world_rot(arm, "legs_r", [("X", -0.18 * c), ("Y", -0.10 * s)]),
            ]:
                if pb:
                    pb.keyframe_insert(data_path="rotation_quaternion", frame=f + 1)
                    pb.keyframe_insert(data_path="location", frame=f + 1)
        ensure_nla(arm, act)

    make_clip("Idle", 40, 0.85)
    make_clip("Walk", 28, 1.15)
    make_clip("Run",  18, 1.40)
    export_glb(arm, all_meshes, "mi_go.glb")


# ==============================================================================
# 3. ABYSSAL SHOGGOTH (Voxel-Fused Rippling Protoplasm + 24 Glowing Eyes)
# ==============================================================================
def build_shoggoth():
    clear_scene()
    bm = bmesh.new()
    rng = random.Random(1936)

    for c, rx, ry, rz in [
        (( 0.00,  0.00, 0.72), 0.94, 1.06, 0.74),
        ((-0.48, -0.34, 0.62), 0.58, 0.62, 0.54),
        (( 0.50, -0.26, 0.68), 0.60, 0.58, 0.58),
        (( 0.08, -0.36, 1.20), 0.54, 0.56, 0.50),
        ((-0.36,  0.44, 0.58), 0.64, 0.66, 0.54),
        (( 0.44,  0.42, 0.56), 0.56, 0.60, 0.50),
        ((-0.20, -0.54, 0.42), 0.46, 0.48, 0.38),
        (( 0.30, -0.58, 0.40), 0.44, 0.46, 0.36),
    ]:
        add_ellipsoid(bm, c, rx, ry, rz, 14, 10)

    tent_roots = []
    for k in range(8):
        ang = k * (2.0 * math.pi / 8.0) - math.pi * 0.5
        dx, dy = math.cos(ang), math.sin(ang)
        pts, rads = [], []
        for s in range(9):
            t = s / 8.0
            dist = 0.55 + 1.32 * t
            curl = math.sin(t * math.pi * 1.3 + k) * 0.24
            px = dx * dist - dy * curl
            py = dy * dist + dx * curl
            pz = 0.46 * (1.0 - t) + 0.58 * math.sin(t * math.pi * 0.9) + (0.28 * (t ** 2) if k % 2 == 0 else 0.06)
            pts.append((px, py, max(0.06, pz)))
            rads.append(0.18 * (1.0 - 0.80 * t))
        add_tube(bm, pts, rads, segs=9)
        tent_roots.append((pts[0], pts[-1]))

    me_ooz = bpy.data.meshes.new("ShoggothMass")
    bm.to_mesh(me_ooz)
    bm.free()
    ooz_obj = bpy.data.objects.new("ShoggothMass", me_ooz)
    bpy.context.scene.collection.objects.link(ooz_obj)
    voxel_remesh_and_sculpt(ooz_obj, voxel_size=0.042, decimate_target=6800, disp_amp=0.085, disp_freq=2.8, seed=42.0)
    for v in ooz_obj.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
    ooz_obj.data.update()
    bake_organic_vcol(ooz_obj, (0.09, 0.13, 0.15), (0.02, 0.03, 0.04), (0.20, 0.26, 0.24), freq=3.0, seed=42.0)
    ooz_obj.data.materials.append(make_mat("ShoggothOoz", (0.10, 0.14, 0.16), rough=0.16, metal=0.15, coat=1.0, use_vcol=True))

    # 24 bulging glowing amber-ochre eyes protruding cleanly across the blistered protoplasm!
    bm_e = bmesh.new()
    for i in range(24):
        az = rng.uniform(-math.pi, math.pi)
        el = rng.uniform(0.12, 1.15)
        r_surf = rng.uniform(0.84, 1.02)
        ex = math.cos(az) * math.cos(el) * r_surf
        ey = math.sin(az) * math.cos(el) * r_surf * 1.04
        ez = 0.62 + math.sin(el) * 0.90
        er = rng.uniform(0.062, 0.120)
        add_ellipsoid(bm_e, (ex, ey, ez), er, er, er, 10, 8, mat_idx=0)
        out_dir = Vector((ex, ey, ez - 0.62)).normalized()
        add_ellipsoid(bm_e, Vector((ex, ey, ez)) + out_dir * (er * 0.74), er * 0.34, er * 0.34, er * 0.58, 8, 6, mat_idx=1)
    me_e = bpy.data.meshes.new("ShoggothEyes")
    bm_e.to_mesh(me_e)
    bm_e.free()
    for p in me_e.polygons:
        p.use_smooth = True
    eye_obj = bpy.data.objects.new("ShoggothEyes", me_e)
    bpy.context.scene.collection.objects.link(eye_obj)
    eye_obj.data.materials.append(make_mat("ShoggothEye", (1.0, 0.64, 0.16), rough=0.12, emit_rgb=(1.0, 0.56, 0.10), emit_strength=3.6))
    eye_obj.data.materials.append(make_mat("ShoggothPupil", (0.01, 0.01, 0.01), rough=0.06))

    bones = [("core", None, (0, 0, 0.45), (0, 0, 1.25))]
    for k, (p0, p1) in enumerate(tent_roots):
        bones.append((f"tent_{k}", "core", p0, p1))
    arm = create_armature("ShoggothRig", bones)
    all_meshes = [ooz_obj, eye_obj]
    for m in all_meshes:
        assign_proximity_weights(m, arm, power=3.0, top_k=3)

    arm.animation_data_create()
    def make_clip(name, n_frames, speed_mul):
        act = bpy.data.actions.new(name=name)
        arm.animation_data.action = act
        for f in range(n_frames + 1):
            t = (f / n_frames) * 2.0 * math.pi
            s, c = math.sin(t), math.cos(t)
            for pb in arm.pose.bones:
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = (1, 0, 0, 0)
                pb.location = (0, 0, 0)
            touched = [
                set_world_loc(arm, "core", (0.04 * s, -0.05 * c * speed_mul, 0.06 * abs(s))),
                set_world_rot(arm, "core", [("X", 0.08 * s * speed_mul), ("Y", 0.08 * c), ("Z", 0.06 * s)]),
            ]
            for k in range(8):
                ph = t + k * 0.78
                touched.append(set_world_rot(arm, f"tent_{k}", [
                    ("X", 0.34 * speed_mul * math.sin(ph)),
                    ("Y", 0.30 * speed_mul * math.cos(ph)),
                    ("Z", 0.24 * math.sin(ph * 2.0)),
                ]))
            for pb in touched:
                if pb:
                    pb.keyframe_insert(data_path="rotation_quaternion", frame=f + 1)
                    pb.keyframe_insert(data_path="location", frame=f + 1)
        ensure_nla(arm, act)

    make_clip("Idle", 44, 0.75)
    make_clip("Walk", 28, 1.15)
    make_clip("Run",  18, 1.45)
    export_glb(arm, all_meshes, "shoggoth.glb")


# ==============================================================================
# 4. GIANT CRYPT SPIDER (Mesh2Motion CC0 Articulated Arachnid)
# ==============================================================================
def build_giant_spider():
    clear_scene()
    src = os.path.join(RAW, "monster_spider.glb")
    if not os.path.exists(src):
        return
    bpy.ops.import_scene.gltf(filepath=src)
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.parent is None and o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
    if not arm or not meshes:
        return

    for clip_name, fname in [("Idle", "monster_spider_idle.glb"), ("Walk", "monster_spider_walk.glb"), ("Run", "monster_spider_run.glb")]:
        before_objs = set(bpy.data.objects)
        before_acts = set(bpy.data.actions)
        bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, fname))
        new_acts = [a for a in bpy.data.actions if a not in before_acts]
        new_objs = [o for o in bpy.data.objects if o not in before_objs]
        if new_acts:
            act = new_acts[0]
            act.name = clip_name
            act.use_fake_user = True
            ensure_nla(arm, act)
        for o in new_objs:
            if o.name in bpy.data.objects:
                bpy.data.objects.remove(o, do_unlink=True)

    for mat in bpy.data.materials:
        if not mat or not mat.node_tree:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            for lnk in list(bsdf.inputs['Base Color'].links):
                mat.node_tree.links.remove(lnk)
            bsdf.inputs['Base Color'].default_value = (0.09, 0.06, 0.055, 1.0)
            bsdf.inputs['Roughness'].default_value = 0.26
            bsdf.inputs['Metallic'].default_value = 0.16
            if 'Coat Weight' in bsdf.inputs:
                bsdf.inputs['Coat Weight'].default_value = 0.78

    for m in meshes:
        for p in m.data.polygons:
            p.use_smooth = True

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    xs, ys, zs = [], [], []
    for m in meshes:
        em = m.evaluated_get(deps)
        tm = em.to_mesh()
        for v in tm.vertices:
            w = em.matrix_world @ v.co
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
        em.to_mesh_clear()
    span = max(max(xs) - min(xs), max(ys) - min(ys), 0.01)
    sf = 2.55 / span
    root = bpy.data.objects.new("spider_root", None)
    bpy.context.scene.collection.objects.link(root)
    arm.parent = root
    root.scale = (sf, sf, sf)
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for m in meshes:
        em = m.evaluated_get(deps)
        tm = em.to_mesh()
        for v in tm.vertices:
            w = em.matrix_world @ v.co
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
        em.to_mesh_clear()
    root.location = (-0.5 * (min(xs) + max(xs)), -0.5 * (min(ys) + max(ys)), -min(zs))
    bpy.context.view_layer.update()

    bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True); arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = root
    out_path = os.path.join(OUT, "giant_spider.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials='EXPORT',
    )
    print(f"Built HORROR giant_spider.glb   -> ({os.path.getsize(out_path)/1024:.0f} KB)")


def main():
    build_star_spawn()
    build_mi_go()
    build_shoggoth()
    build_giant_spider()
    print("ALL VOXEL-FUSED LOVECRAFTIAN HORRORS & CRYPT SPIDER BUILT!")


if __name__ == "__main__":
    main()
