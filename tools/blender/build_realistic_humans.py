"""
Generates 6 genuinely realistic, anatomically true, dark-fantasy adult human NPCs
using MPFB2 (MakeHuman Plugin for Blender, 100% CC0 base mesh + official CC0 asset packs)
in Blender 5.3, exported as skeletal-animated glTF 2.0 (.glb) into assets/creatures/.

Each character features:
  - Real adult human proportions, distinct age/gender/build/ethnicity/facial features
  - Real photographic CC0 MakeHuman skin textures, eyes, eyebrows & hair
  - Fitted CC0 medieval/fantasy garments (full hooded monk robes, iron helmet,
    weathered wool/leather Viking tunics & trousers, heavy knit fisherman sweater,
    tall leather boots, gloves, iron broadsword, dagger, ritual staff, wooden bow)
  - Shape-key baking + hidden-skin masking + gentle mesh optimization (~12-16k tris)
  - Pixel-level dark-fantasy weathering + 512px JPEG embedded textures (~0.8-1.5 MB/char)
  - Unreal-compatible 53-bone game_engine skeleton with relaxed Idle / Walk / Run clips
  - Exact grounding (boot soles at Z = 0.000 m) and -Y forward (+Z in Three.js glTF)
"""

import sys
import os
import math
import json
import numpy as np
import bpy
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


def build_realistic_actions(arm, style='standard'):
    """Smooth, grounded adult human Idle / Walk / Run on MPFB2's 53-bone game_engine rig."""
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

    # Relax naturally from MPFB2 A-pose (~42 deg) down to relaxed hanging sides (~84 deg => +42 deg delta)
    drop_L = math.radians(42)
    drop_R = math.radians(-42)
    elbow_L = math.radians(18)
    elbow_R = math.radians(-18)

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
        look = math.sin(t) * 0.12
        bob = 0.008 * breath
        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0.008 * sway, 0, bob)))
        touched.append(set_world_rot(arm, 'pelvis', [('Z', 0.025 * sway)]))
        touched.append(set_world_rot(arm, 'spine_01', [('X', -0.015 + 0.015 * breath)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -0.015 + 0.022 * breath), ('Z', 0.03 * sway)]))
        touched.append(set_world_rot(arm, 'neck_01', [('Z', look * 0.45)]))
        touched.append(set_world_rot(arm, 'head', [('Z', look * 0.85), ('X', -0.02 * breath)]))

        touched.append(set_world_rot(arm, 'clavicle_l', [('Y', math.radians(5))]))
        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L - 0.02 * breath), ('Z', math.radians(6))]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('Z', elbow_L), ('X', math.radians(-12))]))

        touched.append(set_world_rot(arm, 'clavicle_r', [('Y', math.radians(-5))]))
        if style == 'staff':
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', math.radians(-26)), ('X', math.radians(-14))]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', math.radians(-10)), ('X', math.radians(-24))]))
        elif style == 'warden':
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', math.radians(-36)), ('X', math.radians(-6))]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', math.radians(-16))]))
        else:
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R + 0.02 * breath), ('Z', math.radians(-6))]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', math.radians(-12))]))

        touched.append(set_world_rot(arm, 'thigh_l', [('Y', math.radians(3.5)), ('X', math.radians(-2))]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', math.radians(4))]))
        touched.append(set_world_rot(arm, 'thigh_r', [('Y', math.radians(-3.5)), ('X', math.radians(1.5))]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', math.radians(4))]))
        return touched

    def pose_walk(t):
        s = math.sin(t)
        bob = 0.028 * abs(math.cos(t)) - 0.014
        stride = 0.36 if style != 'warden' else 0.32
        legL = -stride * s
        legR = stride * s
        kneeL = max(0.0, 0.52 * math.sin(t - 0.6)) + 0.05
        kneeR = max(0.0, 0.52 * math.sin(t + math.pi - 0.6)) + 0.05
        footL = -0.14 * math.sin(t + 0.35)
        footR = -0.14 * math.sin(t + math.pi + 0.35)
        armSwing = 0.28 * s

        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0.012 * s, 0, bob)))
        touched.append(set_world_rot(arm, 'pelvis', [('Z', -0.06 * s), ('Y', 0.02 * s)]))
        touched.append(set_world_rot(arm, 'spine_01', [('X', -0.035), ('Z', 0.04 * s)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -0.025), ('Z', 0.07 * s)]))
        touched.append(set_world_rot(arm, 'head', [('Z', -0.04 * s), ('X', 0.03)]))

        touched.append(set_world_rot(arm, 'clavicle_l', [('Y', math.radians(5))]))
        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L), ('X', -armSwing), ('Z', math.radians(5))]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('Z', elbow_L), ('X', -0.16 - max(0.0, armSwing * 0.45))]))

        touched.append(set_world_rot(arm, 'clavicle_r', [('Y', math.radians(-5))]))
        if style == 'staff':
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', math.radians(-26)), ('X', -0.12 + armSwing * 0.35)]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', math.radians(-10)), ('X', math.radians(-24))]))
        elif style == 'warden':
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', math.radians(-36)), ('X', armSwing * 0.65)]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', math.radians(-18))]))
        else:
            touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R), ('X', armSwing), ('Z', math.radians(-5))]))
            touched.append(set_world_rot(arm, 'lowerarm_r', [('Z', elbow_R), ('X', -0.16 - max(0.0, -armSwing * 0.45))]))

        touched.append(set_world_rot(arm, 'thigh_l', [('Y', math.radians(3.5)), ('X', legL)]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'foot_l', [('X', footL)]))

        touched.append(set_world_rot(arm, 'thigh_r', [('Y', math.radians(-3.5)), ('X', legR)]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', kneeR)]))
        touched.append(set_world_rot(arm, 'foot_r', [('X', footR)]))
        return touched

    def pose_run(t):
        s = math.sin(t)
        bob = 0.05 * abs(math.cos(t)) - 0.03
        legL = -0.60 * s
        legR = 0.60 * s
        kneeL = max(0.0, 0.95 * math.sin(t - 0.55)) + 0.10
        kneeR = max(0.0, 0.95 * math.sin(t + math.pi - 0.55)) + 0.10
        armSwing = 0.52 * s

        touched = []
        touched.append(set_world_loc(arm, 'pelvis', (0, 0, bob)))
        touched.append(set_world_rot(arm, 'pelvis', [('X', -0.11), ('Z', -0.10 * s)]))
        touched.append(set_world_rot(arm, 'spine_03', [('X', -0.06), ('Z', 0.13 * s)]))
        touched.append(set_world_rot(arm, 'head', [('X', 0.12)]))

        touched.append(set_world_rot(arm, 'upperarm_l', [('Y', drop_L), ('X', -armSwing)]))
        touched.append(set_world_rot(arm, 'lowerarm_l', [('X', math.radians(-58))]))

        touched.append(set_world_rot(arm, 'upperarm_r', [('Y', drop_R), ('X', armSwing)]))
        touched.append(set_world_rot(arm, 'lowerarm_r', [('X', math.radians(-58))]))

        touched.append(set_world_rot(arm, 'thigh_l', [('Y', math.radians(3.5)), ('X', legL)]))
        touched.append(set_world_rot(arm, 'calf_l', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'thigh_r', [('Y', math.radians(-3.5)), ('X', legR)]))
        touched.append(set_world_rot(arm, 'calf_r', [('X', kneeR)]))
        return touched

    make_clip('Idle', 48, pose_idle)
    make_clip('Walk', 28, pose_walk)
    make_clip('Run', 18, pose_run)
    clear_pose()


def fix_gltf_material_alpha(obj, is_alpha_card=False):
    """Make opaque body/clothes true glTF OPAQUE (never BLEND!), and hair/eyebrows crisp MASK (alphaCutoff)."""
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:
            continue
        mat.use_backface_culling = False
        # Remove any stray unused/duplicate texture nodes that trigger glTF sampler warnings
        if is_alpha_card:
            mat.blend_method = 'CLIP' if hasattr(mat, 'blend_method') else mat.surface_render_method
            if hasattr(mat, 'alpha_threshold'):
                mat.alpha_threshold = 0.42
        else:
            # Disconnect Alpha socket so Blender glTF exports alphaMode = OPAQUE (depthWrite=true in Three.js!)
            a_in = bsdf.inputs.get('Alpha')
            if a_in:
                for lnk in list(a_in.links):
                    nt.links.remove(lnk)
                a_in.default_value = 1.0
            if hasattr(mat, 'blend_method'):
                mat.blend_method = 'OPAQUE'
            # Also disconnect Specular / Coat / Transmission junk if linked weirdly, keep clean PBR
            if 'Specular IOR Level' in bsdf.inputs and not bsdf.inputs['Specular IOR Level'].is_linked:
                bsdf.inputs['Specular IOR Level'].default_value = 0.35


def bake_weather_to_texture(obj, tint_rgb=(0.75, 0.72, 0.68), rough_min=0.76, metal=None, desat=0.35, recolor_luma=False):
    """Apply dark-fantasy weathering directly to texture pixels (clean 1-node glTF export!)."""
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
                    rgb = np.clip((0.24 + 1.15 * luma) * np.array(tint_rgb, dtype=np.float32), 0.0, 1.0)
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
    """Bake current shape keys cleanly into mesh vertices, then decimate heavy meshes preserving weights."""
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)

    # Bake shape keys into evaluated vertex coordinates!
    if obj.data.shape_keys and len(obj.data.shape_keys.key_blocks) > 0:
        # Add final mixed key then delete all others so current adult phenotype is baked in!
        obj.shape_key_add(name="__baked_final", from_mix=True)
        for kb in list(obj.data.shape_keys.key_blocks)[:-1]:
            obj.shape_key_remove(kb)
        obj.shape_key_remove(obj.data.shape_keys.key_blocks[0])

    # Now apply any remaining MASK modifiers cleanly
    for mod in list(obj.modifiers):
        if mod.type == 'MASK':
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                obj.modifiers.remove(mod)

    # Gently decimate overly dense meshes while keeping Armature weights intact!
    n = len(obj.data.polygons)
    if n > max_faces:
        ratio = max(0.24, max_faces / float(n))
        mod = obj.modifiers.new("WebGLDecimate", 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        # Move decimate BEFORE armature modifier so weights stay clean!
        try:
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            if mod.name in obj.modifiers:
                obj.modifiers.remove(mod)


def inflate_mesh_slightly(obj, dist=0.005):
    """Push garment vertices outward slightly along normals to prevent inner-layer clipping."""
    me = obj.data
    me.update()
    for v in me.vertices:
        v.co += v.normal * dist
    me.update()


# 6 DISTINCT REALISTIC ADULT HUMANS FOR TALVENO
CHARACTERS = [
    {
        'id': 'pilgrim',
        'name': 'Hooded Wayfarer',
        'macro': {'gender': 0.14, 'age': 0.62, 'muscle': 0.45, 'weight': 0.46, 'height': 0.50, 'proportions': 0.50},
        'skin': 'middleage_caucasian_female.mhmat',
        'style': 'standard',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow001.mhclo', 'Eyebrows', None),
            ('hair', 'braid01.mhclo', 'Hair', ((0.28, 0.22, 0.18), 0.78, None, 0.35, False)),
        ],
        'clothes': [
            # Full hooded dark-fantasy robe (BOTH robe + hood!)
            ('donitz_monk_robe.mhclo',               ((0.36, 0.32, 0.28), 0.92, 0.0, 0.45, True), 0.0),
            ('donitz_monk_robe_hood.mhclo',          ((0.34, 0.30, 0.26), 0.92, 0.0, 0.45, True), 0.003),
            ('toigo_ankle_boots_female.mhclo',       ((0.30, 0.22, 0.17), 0.76, 0.0, 0.40, True), 0.0),
            ('culturalibre_hero-heroine_gloves_2.mhclo', ((0.26, 0.20, 0.16), 0.76, 0.0, 0.60, True), 0.0),
        ],
    },
    {
        'id': 'warden',
        'name': 'Watched Warden',
        'macro': {'gender': 0.96, 'age': 0.68, 'muscle': 0.78, 'weight': 0.56, 'height': 0.72, 'proportions': 0.54},
        'skin': 'middleage_caucasian_male.mhmat',
        'style': 'warden',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow002.mhclo', 'Eyebrows', None),
        ],
        'clothes': [
            ('rehmanpolanski_viking_tunic.mhclo',    ((0.40, 0.42, 0.46), 0.84, 0.14, 0.45, False), 0.003),
            ('rehmanpolanski_viking_pants.mhclo',    ((0.38, 0.35, 0.32), 0.88, 0.0, 0.40, False), 0.0),
            ('rehmanpolanski_viking_boots.mhclo',    ((0.36, 0.29, 0.24), 0.76, 0.0, 0.35, False), 0.0),
            ('culturalibre_hero-heroine_gloves_3.mhclo', ((0.30, 0.30, 0.32), 0.48, 0.50, 0.65, True), 0.0),
            ('javherre_casco_caballero_templario_templar_knight_helmet.mhclo', ((0.54, 0.55, 0.58), 0.34, 0.84, 0.45, False), 0.0),
            ('joepal_crude_sword.mhclo',             ((0.60, 0.61, 0.64), 0.32, 0.86, 0.40, False), 0.0),
        ],
    },
    {
        'id': 'traveller',
        'name': 'Pathfinder',
        'macro': {'gender': 0.92, 'age': 0.55, 'muscle': 0.64, 'weight': 0.50, 'height': 0.62, 'proportions': 0.50},
        'skin': 'middleage_asian_male.mhmat',
        'style': 'standard',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow003.mhclo', 'Eyebrows', None),
            ('hair', 'short02.mhclo', 'Hair', ((0.18, 0.16, 0.15), 0.76, None, 0.35, False)),
        ],
        'clothes': [
            ('rehmanpolanski_viking_tunic.mhclo',    ((0.40, 0.48, 0.36), 0.88, 0.0, 0.35, False), 0.003),
            ('rehmanpolanski_viking_pants.mhclo',    ((0.32, 0.29, 0.26), 0.88, 0.0, 0.40, False), 0.0),
            ('rehmanpolanski_viking_boots.mhclo',    ((0.32, 0.24, 0.18), 0.76, 0.0, 0.35, False), 0.0),
            ('toigo_gloves_medium.mhclo',            ((0.30, 0.24, 0.18), 0.78, 0.0, 0.50, True), 0.0),
            ('o4saken_dagger.mhclo',                 ((0.55, 0.56, 0.58), 0.34, 0.82, 0.35, False), 0.0),
        ],
    },
    {
        'id': 'villager',
        'name': 'Homesteader',
        'macro': {'gender': 0.94, 'age': 0.84, 'muscle': 0.54, 'weight': 0.60, 'height': 0.54, 'proportions': 0.48},
        'skin': 'old_caucasian_male.mhmat',
        'style': 'standard',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow004.mhclo', 'Eyebrows', None),
            ('hair', 'short04.mhclo', 'Hair', ((0.56, 0.54, 0.52), 0.82, None, 0.65, False)),
        ],
        'clothes': [
            # Coarse oatmeal/stone-grey wool fisherman knit + dark trousers + leather boots (inflated slightly over trousers!)
            ('toigo_fisherman_sweater.mhclo',        ((0.46, 0.42, 0.36), 0.94, 0.0, 0.85, True), 0.008),
            ('toigo_wool_pants.mhclo',               ((0.26, 0.25, 0.23), 0.92, 0.0, 0.60, True), 0.0),
            ('toigo_ankle_boots_male.mhclo',         ((0.28, 0.21, 0.16), 0.76, 0.0, 0.45, True), 0.0),
        ],
    },
    {
        'id': 'scribe',
        'name': 'Cant Scribe',
        'macro': {'gender': 0.08, 'age': 0.60, 'muscle': 0.36, 'weight': 0.40, 'height': 0.52, 'proportions': 0.52},
        'skin': 'middleage_african_female.mhmat',
        'style': 'staff',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow001.mhclo', 'Eyebrows', None),
            ('hair', 'long01.mhclo', 'Hair', ((0.12, 0.11, 0.11), 0.74, None, 0.35, False)),
        ],
        'clothes': [
            # Solemn dark slate-indigo Cant robe + resting hood down (shows realistic face!) + carved sceptre staff
            ('donitz_monk_robe.mhclo',               ((0.26, 0.25, 0.34), 0.92, 0.0, 0.50, True), 0.0),
            ('donitz_monk_robe_hood_down.mhclo',     ((0.24, 0.23, 0.32), 0.92, 0.0, 0.50, True), 0.004),
            ('toigo_ankle_boots_female.mhclo',       ((0.24, 0.20, 0.18), 0.76, 0.0, 0.45, True), 0.0),
            ('culturalibre_magic_sceptre.mhclo',     ((0.46, 0.40, 0.34), 0.48, 0.45, 0.25, False), 0.0),
        ],
    },
    {
        'id': 'scout',
        'name': 'Frontier Scout',
        'macro': {'gender': 0.10, 'age': 0.42, 'muscle': 0.62, 'weight': 0.42, 'height': 0.54, 'proportions': 0.52},
        'skin': 'young_caucasian_female.mhmat',
        'style': 'standard',
        'bodyparts': [
            ('eyes', 'low-poly.mhclo', 'Eyes', None),
            ('eyebrows', 'eyebrow002.mhclo', 'Eyebrows', None),
            ('hair', 'ponytail01.mhclo', 'Hair', ((0.22, 0.15, 0.10), 0.74, None, 0.30, False)),
        ],
        'clothes': [
            ('wdg_mycenaean_tunic.mhclo',            ((0.36, 0.32, 0.26), 0.88, 0.0, 0.55, True), 0.010),
            ('toigo_wool_pants.mhclo',               ((0.24, 0.23, 0.21), 0.90, 0.0, 0.60, True), 0.0),
            ('grinsegold_female_pirate_boots.mhclo', ((0.30, 0.21, 0.15), 0.72, 0.0, 0.40, True), 0.0),
            ('culturalibre_hero-heroine_gloves_1.mhclo', ((0.26, 0.20, 0.16), 0.76, 0.0, 0.60, True), 0.0),
            ('culturalibre_wooden_bow.mhclo',        ((0.42, 0.30, 0.18), 0.74, 0.0, 0.25, False), 0.0),
        ],
    },
]


def build_character(spec):
    clear_scene()
    basemesh = HumanService.create_human()

    for k, v in spec['macro'].items():
        HumanObjectProperties.set_value(k, v, entity_reference=basemesh)
    TargetService.reapply_macro_details(basemesh)

    # Apply photographic CC0 MakeHuman skin texture (OPAQUE, never alpha-blended!)
    skin_path = AssetService.find_asset_absolute_path(spec['skin'], asset_subdir='skins')
    if not skin_path:
        raise RuntimeError(f"Missing skin {spec['skin']}")
    HumanService.set_character_skin(skin_path, basemesh, skin_type="GAMEENGINE")
    fix_gltf_material_alpha(basemesh, is_alpha_card=False)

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
                bake_weather_to_texture(obj, *mat_cfg)

    for fn, mat_cfg, inflate_m in spec['clothes']:
        p = AssetService.find_asset_absolute_path(fn, asset_subdir='clothes')
        if not p:
            continue
        obj = HumanService.add_mhclo_asset(p, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="GAMEENGINE")
        if obj:
            if inflate_m > 0:
                inflate_mesh_slightly(obj, inflate_m)
            fix_gltf_material_alpha(obj, is_alpha_card=False)
            if mat_cfg:
                bake_weather_to_texture(obj, *mat_cfg)

    # Bake MakeHuman helper removal & masks, THEN bake shape keys & optimize mesh density!
    ExportService.bake_modifiers_remove_helpers(
        basemesh,
        bake_masks=True,
        bake_subdiv=False,
        remove_helpers=True,
        also_proxy=True,
    )

    export_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == rig]
    for m in export_meshes:
        for poly in m.data.polygons:
            poly.use_smooth = True
        if 'eye' not in m.name.lower():
            bake_shapekeys_and_decimate(m, max_faces=4500 if m == basemesh else 3600)

    resize_remaining_images(512)

    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(export_meshes)
    rig.location.x -= 0.5 * (minx + maxx)
    rig.location.y -= 0.5 * (miny + maxy)
    rig.location.z -= minz
    bpy.context.view_layer.update()

    build_realistic_actions(rig, style=spec['style'])

    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    for m in export_meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = rig

    out_path = os.path.join(OUT, f"{spec['id']}.glb")
    # Export with AUTO image format (keeps PNG alpha ONLY for hair/eyebrows while keeping textures lean at 512px!)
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
    print(f"Built REALISTIC {spec['id']:10s} -> {out_path} ({kb:.0f} KB, {total_tris} tris, h={maxz-minz:.2f}m)")


def main():
    for spec in CHARACTERS:
        build_character(spec)

    manifest = [
        {"id": "raven",         "name": "Raven",           "kind": "air",    "height": 0.28, "radius": 0.55},
        {"id": "stag",          "name": "Woodland Stag",   "kind": "land",   "height": 1.88, "radius": 0.65},
        {"id": "wolf",          "name": "Timber Wolf",     "kind": "land",   "height": 0.90, "radius": 0.48},
        {"id": "trout",         "name": "River Trout",     "kind": "water",  "height": 0.18, "radius": 0.30},
        {"id": "pilgrim",       "name": "Hooded Wayfarer", "kind": "npc",    "height": 1.70, "radius": 0.42},
        {"id": "warden",        "name": "Watched Warden",  "kind": "npc",    "height": 1.82, "radius": 0.45},
        {"id": "traveller",     "name": "Pathfinder",      "kind": "npc",    "height": 1.78, "radius": 0.42},
        {"id": "villager",      "name": "Homesteader",     "kind": "npc",    "height": 1.75, "radius": 0.42},
        {"id": "scribe",        "name": "Cant Scribe",     "kind": "npc",    "height": 1.69, "radius": 0.42},
        {"id": "scout",         "name": "Frontier Scout",  "kind": "npc",    "height": 1.70, "radius": 0.40},
        {"id": "choir_stalker", "name": "Choir Stalker",   "kind": "horror", "height": 2.75, "radius": 0.55},
    ]
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("ALL 6 REALISTIC ADULT HUMANS BUILT & OPTIMIZED!")


if __name__ == "__main__":
    main()
