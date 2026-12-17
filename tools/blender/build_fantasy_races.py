"""
Generates 6 genuinely realistic dark-fantasy races & humanoid monsters using MPFB2
(MakeHuman Plugin for Blender, 100% CC0 base mesh + official CC0 asset packs) in Blender 5.3:
  1. elf    — Pale / Wood Elf (1.90 m, tall lean anatomy, long pointed ears, recurve bow)
  2. dwarf  — Ironhold Dwarf (1.36 m, stocky barrel-chested, sculpted braided beard, warrior helm, iron warhammer)
  3. orc    — Ironjaw Orc / Ork (2.10 m, massive brutal musculature, heavy jaw, sculpted ivory tusks, olive-ash skin, broadsword)
  4. goblin — Deep-Crag Goblin (1.14 m, gaunt hunched predator, oversized pointed ears, mottled cave skin, dagger)
  5. troll  — Crag Troll / Cave Ogre (2.68 m, towering stone-hided brute, craggy hide, heavy tusks, warhammer)
  6. wight  — Barrow Wight / Draugr (1.80 m, desiccated frost-necrotic warrior, skull helm, glowing pale eyes, rusted sword)

All outputs are skeletal-rigged glTF 2.0 (.glb) in assets/creatures/ with Idle / Walk / Run clips,
exact Z = 0.000 grounding, -Y forward (+Z in Three.js), OPAQUE skin/clothes, and MASK hair/eyebrows.
"""

import sys
import os
import math
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MPFB_SRC = os.path.join(ROOT, "tools", "cache", "mpfb2", "src")
MPFB_DATA = os.path.join(ROOT, "tools", "cache", "mpfb2_data")
MPFB_HOME = os.path.join(ROOT, "tools", "cache", "mpfb2_home")
OUT = os.path.join(ROOT, "assets", "creatures")
os.makedirs(MPFB_HOME, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

sys.path.insert(0, MPFB_SRC)
bpy.utils.extension_path_user = lambda pkg, path="", create=False: os.path.join(MPFB_HOME, path) if path else MPFB_HOME

import mpfb
_PREFS = {
    "mpfb_user_data": MPFB_HOME,
    "mpfb_second_root": MPFB_DATA,
    "mpfb_shelf_label": "MPFB",
    "mpfb_exr_export": False,
    "mpfb_load_clothes_as_group": False,
    "mh_auto_user_data": False,
    "mh_user_data": "",
}
mpfb.get_preference = lambda name: _PREFS.get(name, None)
mpfb.register()

from mpfb.services.locationservice import LocationService
from mpfb.services.assetservice import AssetService
from mpfb.services.humanservice import HumanService
from mpfb.services.targetservice import TargetService
from mpfb.services.exportservice import ExportService
from mpfb.entities.objectproperties import HumanObjectProperties

LocationService._user_data = MPFB_DATA
LocationService._second_root = MPFB_DATA
AssetService.update_all_asset_lists()
TARGETS_ROOT = LocationService.get_mpfb_data("targets")


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for act in list(bpy.data.actions):
        act.use_fake_user = False
        bpy.data.actions.remove(act)
    for col in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def mesh_world_bounds(objs):
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    xs, ys, zs = [], [], []
    for o in objs:
        if o.type != 'MESH':
            continue
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        mw = eo.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
        eo.to_mesh_clear()
    if not xs:
        return (0, 0), (0, 0), (0, 0)
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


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


def fix_gltf_material_alpha(obj, is_alpha_card=False):
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:
            continue
        mat.use_backface_culling = False
        if is_alpha_card:
            if hasattr(mat, 'blend_method'):
                mat.blend_method = 'CLIP'
            if hasattr(mat, 'alpha_threshold'):
                mat.alpha_threshold = 0.42
        else:
            a_in = bsdf.inputs.get('Alpha')
            if a_in:
                for lnk in list(a_in.links):
                    nt.links.remove(lnk)
                a_in.default_value = 1.0
            if hasattr(mat, 'blend_method'):
                mat.blend_method = 'OPAQUE'
            if 'Specular IOR Level' in bsdf.inputs and not bsdf.inputs['Specular IOR Level'].is_linked:
                bsdf.inputs['Specular IOR Level'].default_value = 0.35


def bake_texture_pigment(obj, tint_rgb=(0.8, 0.78, 0.74), rough_min=0.72, metal=None, desat=0.25, recolor_luma=False, emit_rgb=None, emit_strength=0.0):
    """Pigment photographic skin or cloth textures directly in pixel space (zero shader-graph glTF warnings)."""
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:
            continue
        if 'Roughness' in bsdf.inputs and not bsdf.inputs['Roughness'].is_linked:
            bsdf.inputs['Roughness'].default_value = max(bsdf.inputs['Roughness'].default_value, rough_min)
        if metal is not None and 'Metallic' in bsdf.inputs and not bsdf.inputs['Metallic'].is_linked:
            bsdf.inputs['Metallic'].default_value = metal
        if emit_rgb is not None and 'Emission Color' in bsdf.inputs:
            bsdf.inputs['Emission Color'].default_value = (emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0)
            if 'Emission Strength' in bsdf.inputs:
                bsdf.inputs['Emission Strength'].default_value = emit_strength

        bc_in = bsdf.inputs['Base Color']
        if bc_in.is_linked:
            tex_node = bc_in.links[0].from_node
            if tex_node.type == 'TEX_IMAGE' and tex_node.image and tex_node.image.size[0] > 0:
                img = tex_node.image.copy()
                tex_node.image = img
                w, h = img.size[0], img.size[1]
                if max(w, h) > 512:
                    sc = 512.0 / max(w, h)
                    img.scale(max(64, int(round(w * sc))), max(64, int(round(h * sc))))
                px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
                rgb = px[:, :3]
                luma = (0.299 * rgb[:, 0] + 0.587 * rgb[:, 1] + 0.114 * rgb[:, 2])[:, None]
                if recolor_luma:
                    rgb = np.clip((0.18 + 1.15 * luma) * np.array(tint_rgb, dtype=np.float32), 0.0, 1.0)
                else:
                    rgb = rgb * (1.0 - desat) + luma * desat
                    rgb = np.clip(rgb * np.array(tint_rgb, dtype=np.float32), 0.0, 1.0)
                px[:, :3] = rgb
                img.pixels.foreach_set(px.ravel())
                img.pack()
        else:
            c = bc_in.default_value
            bc_in.default_value = (c[0] * tint_rgb[0], c[1] * tint_rgb[1], c[2] * tint_rgb[2], c[3])


def resize_remaining_images(max_dim=512):
    for img in bpy.data.images:
        if not img or img.size[0] == 0:
            continue
        w, h = img.size[0], img.size[1]
        if max(w, h) > max_dim:
            sc = max_dim / max(w, h)
            try:
                img.scale(max(64, int(round(w * sc))), max(64, int(round(h * sc))))
                img.pack()
            except Exception:
                pass


def bake_shapekeys_and_decimate(obj, max_faces=4200):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)

    if obj.data.shape_keys and len(obj.data.shape_keys.key_blocks) > 0:
        obj.shape_key_add(name="__baked_final", from_mix=True)
        for kb in list(obj.data.shape_keys.key_blocks)[:-1]:
            obj.shape_key_remove(kb)
        obj.shape_key_remove(obj.data.shape_keys.key_blocks[0])

    for mod in list(obj.modifiers):
        if mod.type == 'MASK':
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                obj.modifiers.remove(mod)

    n = len(obj.data.polygons)
    if n > max_faces:
        ratio = max(0.24, max_faces / float(n))
        mod = obj.modifiers.new("WebGLDecimate", 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        try:
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            if mod.name in obj.modifiers:
                obj.modifiers.remove(mod)


def inflate_mesh_slightly(obj, dist=0.005):
    me = obj.data
    me.update()
    for v in me.vertices:
        v.co += v.normal * dist
    me.update()


def make_pbr_mat(name, rgb, rough=0.78, metal=0.0, emit_rgb=None, emit_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit_rgb is not None:
        bsdf.inputs["Emission Color"].default_value = (emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    mat.use_backface_culling = False
    return mat


def attach_mesh_to_head_bone(rig, obj):
    """Skin-attach a sculpted beard or tusks cleanly to the 'head' bone so they follow every animation."""
    vg = obj.vertex_groups.new(name="head")
    vg.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
    obj.parent = rig
    mod = obj.modifiers.new("Armature", 'ARMATURE')
    mod.object = rig


def create_dwarven_beard(rig):
    """Sculpt a thick, layered braided dwarven beard & moustache resting cleanly on the dwarf's jaw."""
    hb = rig.data.bones.get("head")
    head_pos = rig.matrix_world @ hb.head_local
    # Chin lies slightly forward (-Y) and slightly below head bone origin
    chin = head_pos + Vector((0.0, -0.095, -0.025))

    bm = bmesh.new()
    # Full layered beard strands (central thick braid + 2 flanking side braids + moustache + jaw fullness)
    strands = [
        # (x_off, y_off, z_top, length, rad_top, rad_bot, twist)
        ( 0.000, -0.015,  0.005, 0.30, 0.056, 0.018, 0.0),
        (-0.042,  0.005,  0.025, 0.25, 0.042, 0.014, -0.02),
        ( 0.042,  0.005,  0.025, 0.25, 0.042, 0.014,  0.02),
        (-0.068,  0.032,  0.055, 0.19, 0.030, 0.010, -0.01),
        ( 0.068,  0.032,  0.055, 0.19, 0.030, 0.010,  0.01),
    ]
    for sx, sy, sz, length, r0, r1, sway in strands:
        segs = 10
        rings = []
        for i in range(segs + 1):
            t = i / segs
            z = chin.z + sz - t * length
            # Natural forward curve over chest + braid pinch ripples
            braid_w = 1.0 + 0.16 * math.sin(t * math.pi * 7.0)
            r = (r0 * (1.0 - t) + r1 * t) * braid_w
            cx = chin.x + sx + sway * math.sin(t * math.pi)
            cy = chin.y + sy - 0.024 * math.sin(t * math.pi * 0.85)
            ring = []
            for k in range(10):
                a = k * (2 * math.pi / 10)
                v = bm.verts.new((cx + math.cos(a) * r, cy + math.sin(a) * r * 0.72, z))
                ring.append(v)
            rings.append(ring)
        for i in range(segs):
            for k in range(10):
                nk = (k + 1) % 10
                bm.faces.new((rings[i][k], rings[i][nk], rings[i+1][nk], rings[i+1][k]))
        bm.faces.new(rings[-1])

    # Sweeping handlebar moustache over upper lip
    for side in (-1, 1):
        rings = []
        for i in range(7):
            t = i / 6.0
            r = 0.018 * (1.0 - 0.65 * t)
            cx = chin.x + side * (0.005 + 0.078 * t)
            cy = chin.y - 0.026 + 0.028 * (t ** 1.6)
            cz = chin.z + 0.048 - 0.038 * (t ** 1.5)
            ring = []
            for k in range(8):
                a = k * (2 * math.pi / 8)
                ring.append(bm.verts.new((cx, cy + math.cos(a) * r, cz + math.sin(a) * r)))
            rings.append(ring)
        for i in range(6):
            for k in range(8):
                nk = (k + 1) % 8
                bm.faces.new((rings[i][k], rings[i][nk], rings[i+1][nk], rings[i+1][k]))

    me = bpy.data.meshes.new("DwarfBeard")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new("DwarfBeard", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(make_pbr_mat("DwarfBeardMat", (0.20, 0.11, 0.055), rough=0.84, metal=0.0))
    attach_mesh_to_head_bone(rig, obj)
    return obj


def create_orc_tusks(rig, scale=1.0):
    """Sculpt a pair of curved yellowed ivory lower-jaw tusks attached cleanly to the head bone."""
    hb = rig.data.bones.get("head")
    head_pos = rig.matrix_world @ hb.head_local
    mouth = head_pos + Vector((0.0, -0.105 * scale, 0.006 * scale))

    bm = bmesh.new()
    for side in (-1, 1):
        rings = []
        segs = 8
        for i in range(segs + 1):
            t = i / segs
            r = (0.0105 * (1.0 - 0.85 * t)) * scale
            cx = mouth.x + side * (0.024 + 0.015 * t) * scale
            cy = mouth.y - (0.016 * math.sin(t * math.pi * 0.75)) * scale
            cz = mouth.z + (0.048 * (t ** 1.1)) * scale
            ring = []
            for k in range(8):
                a = k * (2 * math.pi / 8)
                ring.append(bm.verts.new((cx + math.cos(a) * r, cy + math.sin(a) * r, cz)))
            rings.append(ring)
        for i in range(segs):
            for k in range(8):
                nk = (k + 1) % 8
                bm.faces.new((rings[i][k], rings[i][nk], rings[i+1][nk], rings[i+1][k]))
        bm.faces.new(rings[-1])

    me = bpy.data.meshes.new("OrcTusks")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new("OrcTusks", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(make_pbr_mat("IvoryTuskMat", (0.68, 0.62, 0.46), rough=0.42, metal=0.0))
    attach_mesh_to_head_bone(rig, obj)
    return obj


def build_race_actions(arm, style='standard'):
    """Build Idle / Walk / Run tailored to each race's distinctive physical carriage."""
    if not arm.animation_data:
        arm.animation_data_create()

    def clear_pose():
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)

    def key_all(frame, bones):
        for pb in bones:
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            pb.keyframe_insert(data_path="location", frame=frame)

    hunch = 0.0
    arm_drop = 40.0
    knee_base = 4.0
    stride_mul = 1.0
    if style == 'goblin':
        hunch = 0.36   # crouched predatory spine!
        arm_drop = 28.0
        knee_base = 24.0
        stride_mul = 1.15
    elif style in ('orc', 'troll'):
        hunch = 0.16   # hulking aggressive forward lean
        arm_drop = 30.0
        knee_base = 10.0
        stride_mul = 0.90
    elif style == 'wight':
        hunch = 0.14   # eerie grave-stoop
        arm_drop = 34.0
        knee_base = 8.0
        stride_mul = 0.78
    elif style == 'dwarf':
        arm_drop = 34.0
        stride_mul = 0.92

    drop_L = math.radians(arm_drop)
    drop_R = math.radians(-arm_drop)
    elbow_L = math.radians(16)
    elbow_R = math.radians(-16)

    def make_clip(name, n_frames, fn):
        act = bpy.data.actions.new(name=name)
        arm.animation_data.action = act
        for f in range(n_frames + 1):
            t = (f / n_frames) * 2.0 * math.pi
            clear_pose()
            touched = fn(t)
            key_all(f + 1, [b for b in touched if b])
        act.use_fake_user = True
        ensure_nla(arm, act)
        return act

    def pose_idle(t):
        breath = math.sin(t)
        sway = math.sin(t)
        look = math.sin(t) * (0.20 if style == 'goblin' else 0.12)
        crouch_drop = -0.10 if style == 'goblin' else (-0.02 if style in ('orc', 'troll') else 0.0)
        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0.010 * sway, 0, crouch_drop + 0.010 * breath)))
        touched.append(set_world_rot(arm, 'pelvis', [('X', -hunch * 0.45), ('Z', 0.03 * sway)]))
        touched.append(set_world_rot(arm, 'spine_01', [('X', -hunch * 0.5 + 0.02 * breath)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -hunch * 0.4 + 0.03 * breath), ('Z', 0.04 * sway)]))
        touched.append(set_world_rot(arm, 'neck_01', [('X', hunch * 0.65), ('Z', look * 0.45)]))
        touched.append(set_world_rot(arm, 'head', [('X', hunch * 0.55 - 0.02 * breath), ('Z', look)]))

        touched.append(set_world_rot(arm, 'clavicle_l', [('Y', math.radians(4))]))
        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L - 0.02 * breath), ('X', -hunch * 0.35)]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('Z', elbow_L), ('X', math.radians(-18 if style != 'goblin' else -42))]))

        touched.append(set_world_rot(arm, 'clavicle_r', [('Y', math.radians(-4))]))
        touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R + 0.02 * breath), ('X', -hunch * 0.35)]))
        touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', math.radians(-18 if style != 'goblin' else -42))]))

        touched.append(set_world_rot(arm, 'thigh_l', [('Y', math.radians(3)), ('X', -math.radians(knee_base * 0.65))]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', math.radians(knee_base * 1.2))]))
        touched.append(set_world_rot(arm, 'thigh_r', [('Y', math.radians(-3)), ('X', -math.radians(knee_base * 0.55))]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', math.radians(knee_base * 1.1))]))
        return touched

    def pose_walk(t):
        s = math.sin(t)
        crouch_drop = -0.10 if style == 'goblin' else 0.0
        bob = crouch_drop + 0.030 * abs(math.cos(t)) - 0.015
        stride = 0.36 * stride_mul
        legL = -stride * s - math.radians(knee_base * 0.4)
        legR = stride * s - math.radians(knee_base * 0.4)
        kneeL = max(0.0, 0.55 * math.sin(t - 0.6)) + math.radians(knee_base)
        kneeR = max(0.0, 0.55 * math.sin(t + math.pi - 0.6)) + math.radians(knee_base)
        armSwing = 0.30 * s

        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0.015 * s, 0, bob)))
        touched.append(set_world_rot(arm, 'pelvis', [('X', -hunch * 0.45), ('Z', -0.07 * s)]))
        touched.append(set_world_rot(arm, 'spine_01', [('X', -hunch * 0.5 - 0.03), ('Z', 0.05 * s)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -hunch * 0.4 - 0.02), ('Z', 0.09 * s)]))
        touched.append(set_world_rot(arm, 'head', [('X', hunch * 0.85 + 0.03), ('Z', -0.05 * s)]))

        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L), ('X', -armSwing - hunch * 0.25)]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('Z', elbow_L), ('X', -0.22 - max(0.0, armSwing * 0.45))]))
        touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R), ('X', armSwing - hunch * 0.25)]))
        touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', -0.22 - max(0.0, -armSwing * 0.45))]))

        touched.append(set_world_rot(arm, 'thigh_l', [('Y', math.radians(3)), ('X', legL)]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'thigh_r', [('Y', math.radians(-3)), ('X', legR)]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', kneeR)]))
        return touched

    def pose_run(t):
        s = math.sin(t)
        bob = 0.05 * abs(math.cos(t)) - 0.03
        legL = -0.62 * s
        legR = 0.62 * s
        kneeL = max(0.0, 0.98 * math.sin(t - 0.55)) + math.radians(knee_base)
        kneeR = max(0.0, 0.98 * math.sin(t + math.pi - 0.55)) + math.radians(knee_base)
        armSwing = 0.56 * s

        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0, 0, bob)))
        touched.append(set_world_rot(arm, 'pelvis', [('X', -0.14 - hunch * 0.4), ('Z', -0.10 * s)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -0.08 - hunch * 0.3), ('Z', 0.14 * s)]))
        touched.append(set_world_rot(arm, 'head', [('X', 0.16 + hunch * 0.6)]))
        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L), ('X', -armSwing)]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('X', math.radians(-58))]))
        touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R), ('X', armSwing)]))
        touched.append(set_world_rot(arm, 'lowerarm_r', [('X', math.radians(-58))]))
        touched.append(set_world_rot(arm, 'thigh_l', [('X', legL)]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'thigh_r', [('X', legR)]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', kneeR)]))
        return touched

    make_clip('Idle', 48, pose_idle)
    make_clip('Walk', 28, pose_walk)
    make_clip('Run', 18, pose_run)
    clear_pose()


RACES = [
    {
        'id': 'elf',
        'name': 'Pale Elf',
        'target_height': 1.90,
        'width_scale': 0.94,
        'macro': {'gender': 0.35, 'age': 0.36, 'muscle': 0.50, 'weight': 0.34, 'height': 0.92, 'proportions': 0.62},
        'targets': [
            ('ears/l-ear-shape-pointed.target.gz', 1.35),
            ('ears/r-ear-shape-pointed.target.gz', 1.35),
            ('ears/l-ear-scale-incr.target.gz', 0.85),
            ('ears/r-ear-scale-incr.target.gz', 0.85),
            ('ears/l-ear-wing-incr.target.gz', 0.65),
            ('ears/r-ear-wing-incr.target.gz', 0.65),
            ('chin/chin-triangle.target.gz', 0.65),
        ],
        'skin': 'young_caucasian_female.mhmat',
        'skin_pigment': ((1.02, 1.04, 1.08), 0.56, 0.0, 0.30, False, None, 0.0),
        'style': 'standard',
        'beard': False,
        'tusks': 0.0,
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow001.mhclo', 'Eyebrows', None),
            ('hair', 'long01.mhclo', 'Hair', ((0.78, 0.80, 0.84), 0.72, None, 0.75, True)),
        ],
        'clothes': [
            ('rehmanpolanski_viking_tunic.mhclo',    ((0.44, 0.56, 0.46), 0.86, 0.05, 0.30, False), 0.003),
            ('toigo_wool_pants.mhclo',               ((0.36, 0.38, 0.35), 0.88, 0.0, 0.45, True), 0.0),
            ('grinsegold_female_pirate_boots.mhclo', ((0.42, 0.32, 0.24), 0.72, 0.0, 0.35, True), 0.0),
            ('culturalibre_hero-heroine_gloves_1.mhclo', ((0.38, 0.32, 0.26), 0.74, 0.0, 0.50, True), 0.0),
            ('culturalibre_wooden_bow.mhclo',        ((0.55, 0.42, 0.28), 0.72, 0.0, 0.20, False), 0.0),
        ],
    },
    {
        'id': 'dwarf',
        'name': 'Ironhold Dwarf',
        'target_height': 1.36,
        'width_scale': 1.24,  # stocky broad-shouldered dwarven build!
        'macro': {'gender': 1.0, 'age': 0.76, 'muscle': 0.90, 'weight': 0.74, 'height': 0.05, 'proportions': 0.18},
        'targets': [
            ('chin/chin-width-incr.target.gz', 0.70),
            ('chin/chin-bones-incr.target.gz', 0.70),
        ],
        'skin': 'old_caucasian_male.mhmat',
        'skin_pigment': ((1.04, 0.94, 0.88), 0.62, 0.0, 0.10, False, None, 0.0),
        'style': 'dwarf',
        'beard': True,
        'tusks': 0.0,
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow004.mhclo', 'Eyebrows', None),
        ],
        'clothes': [
            ('rehmanpolanski_viking_tunic.mhclo',    ((0.54, 0.46, 0.40), 0.78, 0.28, 0.35, False), 0.004),
            ('rehmanpolanski_viking_pants.mhclo',    ((0.40, 0.36, 0.32), 0.88, 0.0, 0.35, False), 0.0),
            ('rehmanpolanski_viking_boots.mhclo',    ((0.42, 0.32, 0.24), 0.74, 0.0, 0.30, False), 0.0),
            ('culturalibre_hero-heroine_gloves_3.mhclo', ((0.40, 0.40, 0.42), 0.45, 0.65, 0.60, True), 0.0),
            ('culturalibre_warrior_helmet.mhclo',    ((0.64, 0.62, 0.60), 0.34, 0.85, 0.40, False), 0.0),
            ('culturalibre_war_hammer.mhclo',        ((0.60, 0.58, 0.56), 0.36, 0.82, 0.35, False), 0.0),
        ],
    },
    {
        'id': 'orc',
        'name': 'Ironjaw Orc',
        'target_height': 2.10,
        'width_scale': 1.15,
        'macro': {'gender': 1.0, 'age': 0.64, 'muscle': 1.0, 'weight': 0.68, 'height': 1.0, 'proportions': 0.42},
        'targets': [
            ('ears/l-ear-shape-pointed.target.gz', 1.15),
            ('ears/r-ear-shape-pointed.target.gz', 1.15),
            ('ears/l-ear-scale-incr.target.gz', 0.65),
            ('ears/r-ear-scale-incr.target.gz', 0.65),
            ('chin/chin-prognathism-incr.target.gz', 1.25),
            ('chin/chin-width-incr.target.gz', 1.10),
            ('chin/chin-jaw-drop-incr.target.gz', 0.85),
            ('chin/chin-bones-incr.target.gz', 1.00),
        ],
        'skin': 'middleage_african_male.mhmat',
        # Realistic mottled dark olive-ash war-scarred orc skin (retaining real skin pores & musculature!)
        'skin_pigment': ((0.46, 0.58, 0.38), 0.68, 0.0, 0.72, True, None, 0.0),
        'style': 'orc',
        'beard': False,
        'tusks': 1.15,
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', ((0.95, 0.55, 0.14), 0.20, 0.0, 0.0, False)),
            ('eyebrows', 'eyebrow004.mhclo', 'Eyebrows', None),
        ],
        'clothes': [
            ('rehmanpolanski_viking_tunic.mhclo',    ((0.46, 0.38, 0.32), 0.86, 0.15, 0.40, False), 0.004),
            ('rehmanpolanski_viking_pants.mhclo',    ((0.36, 0.32, 0.28), 0.88, 0.0, 0.40, False), 0.0),
            ('rehmanpolanski_viking_boots.mhclo',    ((0.38, 0.28, 0.22), 0.78, 0.0, 0.35, False), 0.0),
            ('culturalibre_hero-heroine_gloves_3.mhclo', ((0.36, 0.34, 0.32), 0.50, 0.55, 0.60, True), 0.0),
            ('joepal_crude_sword.mhclo',             ((0.64, 0.64, 0.66), 0.34, 0.86, 0.35, False), 0.0),
        ],
    },
    {
        'id': 'goblin',
        'name': 'Crag Goblin',
        'target_height': 1.16,
        'width_scale': 0.92,
        'macro': {'gender': 0.90, 'age': 0.72, 'muscle': 0.35, 'weight': 0.14, 'height': 0.0, 'proportions': 0.35},
        'targets': [
            ('ears/l-ear-shape-pointed.target.gz', 1.50),
            ('ears/r-ear-shape-pointed.target.gz', 1.50),
            ('ears/l-ear-scale-incr.target.gz', 1.45),
            ('ears/r-ear-scale-incr.target.gz', 1.45),
            ('ears/l-ear-flap-incr.target.gz', 1.10),
            ('ears/r-ear-flap-incr.target.gz', 1.10),
            ('chin/chin-triangle.target.gz', 1.10),
            ('chin/chin-prominent-incr.target.gz', 0.85),
        ],
        'skin': 'old_caucasian_male.mhmat',
        # Mottled pale mossy cave-goblin skin
        'skin_pigment': ((0.52, 0.62, 0.44), 0.72, 0.0, 0.70, True, None, 0.0),
        'style': 'goblin',
        'beard': False,
        'tusks': 0.55,
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', ((0.95, 0.82, 0.18), 0.20, 0.0, 0.0, False)),
            ('eyebrows', 'eyebrow003.mhclo', 'Eyebrows', None),
        ],
        'clothes': [
            ('wdg_mycenaean_tunic.mhclo',            ((0.44, 0.36, 0.28), 0.92, 0.0, 0.55, True), 0.008),
            ('toigo_wool_pants.mhclo',               ((0.32, 0.30, 0.26), 0.92, 0.0, 0.55, True), 0.0),
            ('toigo_ankle_boots_male.mhclo',         ((0.36, 0.28, 0.22), 0.80, 0.0, 0.45, True), 0.0),
            ('o4saken_dagger.mhclo',                 ((0.62, 0.64, 0.66), 0.34, 0.84, 0.35, False), 0.0),
        ],
    },
    {
        'id': 'troll',
        'name': 'Crag Troll',
        'target_height': 2.68,
        'width_scale': 1.28,
        'macro': {'gender': 1.0, 'age': 0.82, 'muscle': 1.0, 'weight': 0.95, 'height': 1.0, 'proportions': 0.32},
        'targets': [
            ('ears/l-ear-shape-pointed.target.gz', 0.95),
            ('ears/r-ear-shape-pointed.target.gz', 0.95),
            ('ears/l-ear-scale-incr.target.gz', 0.90),
            ('ears/r-ear-scale-incr.target.gz', 0.90),
            ('chin/chin-prognathism-incr.target.gz', 1.40),
            ('chin/chin-width-incr.target.gz', 1.30),
            ('chin/chin-jaw-drop-incr.target.gz', 1.05),
        ],
        'skin': 'old_african_male.mhmat',
        # Craggy weathered basalt-moss hide!
        'skin_pigment': ((0.44, 0.47, 0.43), 0.88, 0.0, 0.82, True, None, 0.0),
        'style': 'troll',
        'beard': False,
        'tusks': 1.45,
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', ((0.95, 0.42, 0.08), 0.22, 0.0, 0.0, False)),
        ],
        'clothes': [
            ('rehmanpolanski_viking_pants.mhclo',    ((0.40, 0.34, 0.28), 0.92, 0.0, 0.50, False), 0.004),
            ('culturalibre_war_hammer.mhclo',        ((0.52, 0.48, 0.44), 0.55, 0.65, 0.45, False), 0.0),
        ],
    },
    {
        'id': 'wight',
        'name': 'Barrow Wight',
        'target_height': 1.84,
        'width_scale': 0.92,
        'macro': {'gender': 0.95, 'age': 1.0, 'muscle': 0.22, 'weight': 0.06, 'height': 0.72, 'proportions': 0.58},
        'targets': [
            ('chin/chin-bones-incr.target.gz', 0.95),
            ('chin/chin-jaw-drop-incr.target.gz', 0.65),
        ],
        'skin': 'old_caucasian_male.mhmat',
        # Frost-grey desiccated undead flesh
        'skin_pigment': ((0.52, 0.58, 0.62), 0.76, 0.0, 0.85, True, None, 0.0),
        'style': 'wight',
        'beard': False,
        'tusks': 0.0,
        'bodyparts': [
            # Glowing pale cold-blue barrow-wight eyes!
            ('eyes', 'low-poly.mhclo', 'Eyes', ((0.45, 0.85, 1.0), 0.15, 0.0, 0.0, True, (0.35, 0.78, 1.0), 3.2)),
        ],
        'clothes': [
            ('donitz_monk_robe.mhclo',               ((0.30, 0.32, 0.36), 0.92, 0.0, 0.60, True), 0.0),
            ('culturalibre_skull_helmet.mhclo',      ((0.56, 0.58, 0.62), 0.44, 0.72, 0.50, False), 0.0),
            ('toigo_ankle_boots_male.mhclo',         ((0.28, 0.26, 0.24), 0.80, 0.0, 0.50, True), 0.0),
            ('culturalibre_hero-heroine_gloves_3.mhclo', ((0.34, 0.36, 0.40), 0.46, 0.62, 0.60, True), 0.0),
            ('joepal_crude_sword.mhclo',             ((0.54, 0.56, 0.60), 0.42, 0.80, 0.45, False), 0.0),
        ],
    },
]


def build_race(spec):
    clear_scene()
    basemesh = HumanService.create_human()

    for k, v in spec['macro'].items():
        HumanObjectProperties.set_value(k, v, entity_reference=basemesh)
    TargetService.reapply_macro_details(basemesh)

    # Apply anatomical fantasy race morph targets (pointed ears, heavy orc jaw, sharp goblin chin)
    for rel, weight in spec.get('targets', []):
        tpath = os.path.join(TARGETS_ROOT, *rel.split('/'))
        if os.path.exists(tpath):
            TargetService.load_target(basemesh, tpath, weight=weight)
        else:
            print(f"  [warn] missing target {tpath}")

    skin_path = AssetService.find_asset_absolute_path(spec['skin'], asset_subdir='skins')
    HumanService.set_character_skin(skin_path, basemesh, skin_type="GAMEENGINE")
    fix_gltf_material_alpha(basemesh, is_alpha_card=False)
    if spec.get('skin_pigment'):
        bake_texture_pigment(basemesh, *spec['skin_pigment'])

    rig = HumanService.add_builtin_rig(basemesh, "game_engine")

    for subdir, fn, atype, mat_cfg in spec['bodyparts']:
        p = AssetService.find_asset_absolute_path(fn, asset_subdir=subdir)
        if not p:
            continue
        obj = HumanService.add_mhclo_asset(p, basemesh, asset_type=atype, subdiv_levels=0, material_type="GAMEENGINE")
        if obj:
            is_card = atype in ('Hair', 'Eyebrows', 'Eyelashes')
            fix_gltf_material_alpha(obj, is_alpha_card=is_card)
            if mat_cfg:
                bake_texture_pigment(obj, *mat_cfg)

    for fn, mat_cfg, inflate_m in spec['clothes']:
        p = AssetService.find_asset_absolute_path(fn, asset_subdir='clothes')
        if not p:
            print(f"  [warn] missing clothes/{fn}")
            continue
        obj = HumanService.add_mhclo_asset(p, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="GAMEENGINE")
        if obj:
            if inflate_m > 0:
                inflate_mesh_slightly(obj, inflate_m)
            fix_gltf_material_alpha(obj, is_alpha_card=False)
            if mat_cfg:
                bake_texture_pigment(obj, *mat_cfg)

    ExportService.bake_modifiers_remove_helpers(
        basemesh,
        bake_masks=True,
        bake_subdiv=False,
        remove_helpers=True,
        also_proxy=True,
    )

    if spec.get('beard'):
        create_dwarven_beard(rig)
    if spec.get('tusks', 0) > 0:
        create_orc_tusks(rig, scale=spec['tusks'])

    export_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == rig]
    for m in export_meshes:
        for poly in m.data.polygons:
            poly.use_smooth = True
        if 'eye' not in m.name.lower() and m.name not in ('DwarfBeard', 'OrcTusks'):
            bake_shapekeys_and_decimate(m, max_faces=4400 if m == basemesh else 3400)

    resize_remaining_images(512)

    # Apply race stature (height & stockiness/slenderness) and exact Z = 0 grounding!
    (_, _), (_, _), (minz, maxz) = mesh_world_bounds(export_meshes)
    raw_h = max(maxz - minz, 0.01)
    h_sc = spec['target_height'] / raw_h
    w_sc = h_sc * spec.get('width_scale', 1.0)
    rig.scale = (w_sc, w_sc, h_sc)
    bpy.context.view_layer.update()
    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(export_meshes)
    rig.location.x -= 0.5 * (minx + maxx)
    rig.location.y -= 0.5 * (miny + maxy)
    rig.location.z -= minz
    bpy.context.view_layer.update()

    build_race_actions(rig, style=spec['style'])

    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    for m in export_meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = rig

    out_path = os.path.join(OUT, f"{spec['id']}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    total_tris = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in export_meshes)
    kb = os.path.getsize(out_path) / 1024
    print(f"Built RACE/MONSTER {spec['id']:10s} -> {out_path} ({kb:.0f} KB, {total_tris} tris, h={maxz-minz:.2f}m)")


def main():
    for spec in RACES:
        build_race(spec)
    print("ALL 6 REALISTIC FANTASY RACES & MONSTERS BUILT!")


if __name__ == "__main__":
    main()
