"""
Builds the upgraded dark-fantasy CC0 Human NPC cast (6 distinct archetypes)
and upgraded CC0 Wildlife (Woodland Stag, Timber Wolf, Raven) into
assets/creatures/*.glb with:
  - Cohesive dark-fantasy PBR material palettes (linear-space dark wool, leather, iron, brass)
  - Properly gripped medieval props (broadsword, oak staff, woodcutter axe, recurve bow)
  - Smooth world-space biomechanical Idle / Walk / Run skeletal animation clips
    (bone-roll-invariant so all Quaternius men & women rigs animate identically)
  - Exact orientation (-Y forward in Blender => +Z forward in Three.js glTF)
  - Exact grounding (boot soles / paws / hooves at Z = 0.000 m, realistic heights)
"""

import bpy
import math
import os
import json
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RAW = os.path.join(ROOT, "tools", "cache", "creatures_raw")
OUT = os.path.join(ROOT, "assets", "creatures")
os.makedirs(OUT, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def remove_dummy_icospheres():
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.parent is None and o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)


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
            xs.append(w.x)
            ys.append(w.y)
            zs.append(w.z)
        eo.to_mesh_clear()
    if not xs:
        return (0, 0), (0, 0), (0, 0)
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


def set_world_rot(arm, bone_name, rotations):
    """Apply world-space (axis, angle_rad) rotations relative to bone rest pose.
    Completely invariant to local bone roll."""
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
    # Convert world-space delta to bone's local space (taking armature scale into account!)
    M_rest = arm.matrix_world.to_3x3() @ pb.bone.matrix_local.to_3x3()
    pb.location = M_rest.inverted() @ Vector(delta_world)
    return pb


def tune_material(mat, base_rgb=None, rough=0.82, metal=0.0, spec=0.35):
    if not mat.node_tree:
        return
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return
    if base_rgb is not None:
        for link in list(bsdf.inputs['Base Color'].links):
            mat.node_tree.links.remove(link)
        bsdf.inputs['Base Color'].default_value = (base_rgb[0], base_rgb[1], base_rgb[2], 1.0)
    if 'Roughness' in bsdf.inputs:
        bsdf.inputs['Roughness'].default_value = rough
    if 'Metallic' in bsdf.inputs:
        bsdf.inputs['Metallic'].default_value = metal
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = spec


def ensure_nla(arm, action):
    if not arm.animation_data:
        arm.animation_data_create()
    track = arm.animation_data.nla_tracks.new()
    track.name = action.name
    start = int(action.frame_range[0])
    strip = track.strips.new(action.name, start, action)
    strip.name = action.name
    arm.animation_data.action = None


def build_human_actions(arm, style='standard', weapon_hand=None):
    """Create smooth, natural, looping Idle / Walk / Run actions for Quaternius human rig."""
    if not arm.animation_data:
        arm.animation_data_create()

    def key_all(frame, bones_touched):
        for pb in bones_touched:
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            pb.keyframe_insert(data_path="location", frame=frame)

    def clear_pose():
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)

    arm_drop_L = math.radians(73)
    arm_drop_R = math.radians(73) if not weapon_hand else math.radians(66)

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
        look = math.sin(t) * 0.14
        bob = 0.010 * breath

        touched = []
        touched.append(set_world_loc(arm, 'Hips', (0.012 * sway, 0, bob)))
        touched.append(set_world_rot(arm, 'Hips', [('Z', 0.03 * sway), ('Y', 0.012 * sway)]))
        touched.append(set_world_rot(arm, 'Abdomen', [('X', -0.02 + 0.018 * breath)]))
        touched.append(set_world_rot(arm, 'Chest', [('X', -0.02 + 0.025 * breath), ('Z', 0.035 * sway)]))
        touched.append(set_world_rot(arm, 'Neck', [('Z', look * 0.4)]))
        touched.append(set_world_rot(arm, 'Head', [('Z', look), ('X', -0.025 * breath)]))

        touched.append(set_world_rot(arm, 'Shoulder.L', [('Y', math.radians(5))]))
        touched.append(set_world_rot(arm, 'UpperArm.L', [
            ('Y', arm_drop_L - 0.025 * breath),
            ('Z', math.radians(-8)),
        ]))
        touched.append(set_world_rot(arm, 'LowerArm.L', [('Z', math.radians(-18 - 3 * breath))]))

        touched.append(set_world_rot(arm, 'Shoulder.R', [('Y', math.radians(-5))]))
        if weapon_hand == 'staff':
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', math.radians(-54)),
                ('Z', math.radians(22)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(52))]))
        elif weapon_hand in ('sword', 'axe'):
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', math.radians(-64)),
                ('Z', math.radians(12)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(28))]))
        elif weapon_hand == 'bow':
            touched.append(set_world_rot(arm, 'UpperArm.L', [
                ('Y', math.radians(66)),
                ('Z', math.radians(-14)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.L', [('Z', math.radians(-30))]))
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', -arm_drop_R + 0.025 * breath),
                ('Z', math.radians(8)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(18))]))
        else:
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', -arm_drop_R + 0.025 * breath),
                ('Z', math.radians(8)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(18 + 3 * breath))]))

        touched.append(set_world_rot(arm, 'UpperLeg.L', [('X', math.radians(-3)), ('Y', math.radians(-2))]))
        touched.append(set_world_rot(arm, 'LowerLeg.L', [('X', math.radians(6))]))
        touched.append(set_world_rot(arm, 'UpperLeg.R', [('X', math.radians(2)), ('Y', math.radians(2))]))
        touched.append(set_world_rot(arm, 'LowerLeg.R', [('X', math.radians(5))]))
        return touched

    def pose_walk(t):
        s = math.sin(t)
        bob = 0.032 * abs(math.cos(t)) - 0.018

        stride = 0.42 if style != 'warden' else 0.36
        legL = -stride * s
        legR = stride * s
        kneeL = max(0.0, 0.56 * math.sin(t - 0.65)) + 0.06
        kneeR = max(0.0, 0.56 * math.sin(t + math.pi - 0.65)) + 0.06
        footL = -0.16 * math.sin(t + 0.4)
        footR = -0.16 * math.sin(t + math.pi + 0.4)
        armSwing = 0.34 * s

        touched = []
        touched.append(set_world_loc(arm, 'Hips', (0.015 * s, 0, bob)))
        touched.append(set_world_rot(arm, 'Hips', [('Z', -0.07 * s), ('Y', 0.025 * s)]))
        touched.append(set_world_rot(arm, 'Abdomen', [('X', -0.045), ('Z', 0.05 * s)]))
        touched.append(set_world_rot(arm, 'Chest', [('X', -0.035), ('Z', 0.09 * s)]))
        touched.append(set_world_rot(arm, 'Head', [('Z', -0.05 * s), ('X', 0.035)]))

        touched.append(set_world_rot(arm, 'Shoulder.L', [('Y', math.radians(5))]))
        touched.append(set_world_rot(arm, 'UpperArm.L', [
            ('Y', arm_drop_L),
            ('X', -armSwing * (0.55 if weapon_hand == 'bow' else 1.0)),
            ('Z', math.radians(-8)),
        ]))
        touched.append(set_world_rot(arm, 'LowerArm.L', [
            ('Z', math.radians(-22) - max(0.0, armSwing * 0.5)),
        ]))

        touched.append(set_world_rot(arm, 'Shoulder.R', [('Y', math.radians(-5))]))
        if weapon_hand == 'staff':
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', math.radians(-54)),
                ('X', armSwing * 0.40),
                ('Z', math.radians(20)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(48))]))
        elif weapon_hand in ('sword', 'axe'):
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', math.radians(-64)),
                ('X', armSwing * 0.50),
                ('Z', math.radians(12)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(26))]))
        else:
            touched.append(set_world_rot(arm, 'UpperArm.R', [
                ('Y', -arm_drop_R),
                ('X', armSwing),
                ('Z', math.radians(8)),
            ]))
            touched.append(set_world_rot(arm, 'LowerArm.R', [
                ('Z', math.radians(22) + max(0.0, -armSwing * 0.5)),
            ]))

        touched.append(set_world_rot(arm, 'UpperLeg.L', [('X', legL)]))
        touched.append(set_world_rot(arm, 'LowerLeg.L', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'Foot.L', [('X', footL)]))

        touched.append(set_world_rot(arm, 'UpperLeg.R', [('X', legR)]))
        touched.append(set_world_rot(arm, 'LowerLeg.R', [('X', kneeR)]))
        touched.append(set_world_rot(arm, 'Foot.R', [('X', footR)]))
        return touched

    def pose_run(t):
        s = math.sin(t)
        bob = 0.055 * abs(math.cos(t)) - 0.035
        legL = -0.66 * s
        legR = 0.66 * s
        kneeL = max(0.0, 1.02 * math.sin(t - 0.55)) + 0.10
        kneeR = max(0.0, 1.02 * math.sin(t + math.pi - 0.55)) + 0.10
        armSwing = 0.60 * s

        touched = []
        touched.append(set_world_loc(arm, 'Hips', (0, 0, bob)))
        touched.append(set_world_rot(arm, 'Hips', [('X', -0.14), ('Z', -0.12 * s)]))
        touched.append(set_world_rot(arm, 'Chest', [('X', -0.08), ('Z', 0.15 * s)]))
        touched.append(set_world_rot(arm, 'Head', [('X', 0.14)]))

        touched.append(set_world_rot(arm, 'UpperArm.L', [('Y', math.radians(70)), ('X', -armSwing)]))
        touched.append(set_world_rot(arm, 'LowerArm.L', [('Z', math.radians(-58))]))

        touched.append(set_world_rot(arm, 'UpperArm.R', [('Y', math.radians(-68)), ('X', armSwing * (0.55 if weapon_hand else 1.0))]))
        touched.append(set_world_rot(arm, 'LowerArm.R', [('Z', math.radians(54 if not weapon_hand else 40))]))

        touched.append(set_world_rot(arm, 'UpperLeg.L', [('X', legL)]))
        touched.append(set_world_rot(arm, 'LowerLeg.L', [('X', kneeL)]))
        touched.append(set_world_rot(arm, 'UpperLeg.R', [('X', legR)]))
        touched.append(set_world_rot(arm, 'LowerLeg.R', [('X', kneeR)]))
        return touched

    make_clip('Idle', 48, pose_idle)
    make_clip('Walk', 28, pose_walk)
    make_clip('Run', 18, pose_run)
    clear_pose()


def attach_prop_world(arm, prop_file, bone_name, target_len=1.0, grip_frac=0.18, world_rot_deg=(0, 0, 0), world_offset=(0, 0, 0), dark_rgb=None, metal=0.65, rough=0.38):
    """Place a prop in exact world space at the target bone's palm/back, then bone-parent with keep_transform."""
    if not prop_file or not os.path.exists(prop_file):
        return
    bone = arm.data.bones.get(bone_name)
    if not bone:
        return

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=prop_file)
    added = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in added if o.type == 'MESH' and not o.name.startswith('Icosphere')]
    if not meshes:
        return

    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    prop_obj = bpy.context.view_layer.objects.active
    for o in added:
        if o != prop_obj and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)

    prop_obj.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Normalize prop: scale so longest dimension = target_len, pivot at grip_frac along Z
    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds([prop_obj])
    span = max(maxx - minx, maxy - miny, maxz - minz, 0.01)
    sf = target_len / span
    cx = 0.5 * (minx + maxx)
    cy = 0.5 * (miny + maxy)
    grip_z = minz + grip_frac * (maxz - minz)
    for v in prop_obj.data.vertices:
        v.co.x = (v.co.x - cx) * sf
        v.co.y = (v.co.y - cy) * sf
        v.co.z = (v.co.z - grip_z) * sf
    prop_obj.data.update()

    for mat in prop_obj.data.materials:
        if mat:
            tune_material(mat, base_rgb=dark_rgb, rough=rough, metal=metal, spec=0.45)

    # Place exact grip point at bone head (palm) + world_offset
    anchor_world = arm.matrix_world @ bone.head_local
    prop_obj.location = anchor_world + Vector(world_offset)
    prop_obj.rotation_euler = tuple(math.radians(a) for a in world_rot_deg)
    bpy.context.view_layer.update()

    # Use Blender's exact keep_transform BONE parenting (handles armature 100x scale automatically!)
    bpy.ops.object.select_all(action='DESELECT')
    prop_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    arm.data.bones.active = bone
    bpy.ops.object.parent_set(type='BONE', keep_transform=True)


# Dark-fantasy PBR palettes (note: Blender Principled BSDF colors are LINEAR RGB,
# so dark moody fabric is ~0.02-0.08 linear, mid leather ~0.06-0.16 linear!)
HUMAN_SPECS = [
    {
        'id': 'pilgrim',
        'name': 'Hooded Wayfarer',
        'src': 'human_pilgrim.glb',
        'height': 1.72,
        'style': 'standard',
        'weapon': None,
        'materials': {
            'Black':      ((0.025, 0.025, 0.030), 0.88, 0.0),
            'DarkBrown':  ((0.065, 0.038, 0.022), 0.80, 0.0),
            'Brown':      ((0.105, 0.055, 0.028), 0.78, 0.0),
            'LightBrown': ((0.160, 0.090, 0.048), 0.76, 0.0),
            'Metal':      ((0.28, 0.30, 0.33), 0.34, 0.86),
            'Gold':       ((0.38, 0.27, 0.10), 0.36, 0.82),
            'White':      ((0.55, 0.54, 0.50), 0.82, 0.0),
            'Skin':       ((0.46, 0.28, 0.20), 0.58, 0.0),
        },
    },
    {
        'id': 'warden',
        'name': 'Watched Warden',
        'src': 'human_warden.glb',
        'height': 1.84,
        'style': 'warden',
        'weapon': {
            'type': 'sword',
            'file': 'prop_sword.glb',
            'bone': 'Hand.R',
            'len': 0.98,
            'grip': 0.16,
            # In T-pose Right hand extends toward -X; blade along -Y (forward once arm lowers to -Z!)
            'rot': (90, 0, 0),
            'offset': (-0.04, -0.02, -0.02),
            'rgb': (0.30, 0.32, 0.36),
            'metal': 0.90,
            'rough': 0.28,
        },
        'materials': {
            'Blue':       ((0.035, 0.055, 0.095), 0.88, 0.0),  # deep slate-navy surcoat
            'Metal':      ((0.26, 0.29, 0.33), 0.32, 0.88),    # dark brushed steel plate
            'Metal_Dark': ((0.09, 0.10, 0.12), 0.38, 0.86),    # gunmetal iron
            'Gold':       ((0.34, 0.24, 0.09), 0.38, 0.84),    # tarnished bronze circlet/trim
            'DarkBrown':  ((0.065, 0.038, 0.022), 0.82, 0.0),
            'Beige':      ((0.26, 0.20, 0.14), 0.86, 0.0),
            'Hair_White': ((0.48, 0.47, 0.45), 0.78, 0.0),
            'Skin':       ((0.42, 0.25, 0.17), 0.60, 0.0),
        },
    },
    {
        'id': 'traveller',
        'name': 'Pathfinder',
        'src': 'human_traveller.glb',
        'height': 1.79,
        'style': 'standard',
        'weapon': None,
        'materials': {
            'Green':      ((0.045, 0.075, 0.040), 0.88, 0.0),  # weathered dark pine tunic
            'LightGreen': ((0.095, 0.110, 0.062), 0.86, 0.0),  # moss linen
            'Brown':      ((0.095, 0.055, 0.028), 0.80, 0.0),  # weathered leather pack
            'Brown2':     ((0.060, 0.035, 0.018), 0.82, 0.0),
            'Grey':       ((0.12, 0.12, 0.11), 0.86, 0.0),
            'Black':      ((0.030, 0.030, 0.032), 0.84, 0.0),
            'Gold':       ((0.36, 0.25, 0.10), 0.38, 0.80),
            'Hair':       ((0.065, 0.035, 0.018), 0.76, 0.0),
            'Eyebrows':   ((0.055, 0.030, 0.015), 0.80, 0.0),
            'Skin':       ((0.44, 0.27, 0.18), 0.58, 0.0),
        },
    },
    {
        'id': 'villager',
        'name': 'Homesteader',
        'src': 'human_villager.glb',
        'height': 1.76,
        'style': 'standard',
        'weapon': {
            'type': 'axe',
            'file': 'prop_axe.glb',
            'bone': 'Hand.R',
            'len': 0.66,
            'grip': 0.22,
            'rot': (90, 0, 0),
            'offset': (-0.04, -0.02, -0.02),
            'rgb': (0.14, 0.11, 0.08),
            'metal': 0.45,
            'rough': 0.55,
        },
        'materials': {
            'LightBlue':  ((0.060, 0.072, 0.095), 0.88, 0.0),  # dark indigo work trousers
            'Red':        ((0.160, 0.038, 0.028), 0.88, 0.0),  # faded oxblood shirt
            'Beige':      ((0.28, 0.21, 0.12), 0.86, 0.0),     # weathered straw hat
            'Brown':      ((0.10, 0.055, 0.028), 0.82, 0.0),
            'Brown2':     ((0.060, 0.035, 0.018), 0.84, 0.0),
            'Eyebrows':   ((0.060, 0.035, 0.018), 0.80, 0.0),
            'Skin':       ((0.43, 0.26, 0.18), 0.60, 0.0),
        },
    },
    {
        'id': 'scribe',
        'name': 'Cant Scribe',
        'src': 'human_scribe.glb',
        'height': 1.70,
        'style': 'standard',
        'weapon': {
            'type': 'staff',
            'file': 'prop_staff.glb',
            'bone': 'Hand.R',
            'len': 1.65,
            'grip': 0.52,
            # Staff sits perpendicular to forearm in T-pose -> vertical walking staff when arm lowers!
            'rot': (0, 90, 0),
            'offset': (-0.05, -0.03, 0.0),
            'rgb': (0.10, 0.065, 0.040),
            'metal': 0.18,
            'rough': 0.72,
        },
        'materials': {
            'Purple':     ((0.032, 0.024, 0.048), 0.88, 0.0),  # sombre obsidian-gloam robes!
            'Gold':       ((0.36, 0.26, 0.10), 0.36, 0.84),    # tarnished brass Cant clasps
            'Brown':      ((0.075, 0.042, 0.024), 0.82, 0.0),
            'Brown2':     ((0.042, 0.025, 0.015), 0.84, 0.0),
            'Hair_Black': ((0.018, 0.018, 0.022), 0.72, 0.0),
            'Skin':       ((0.48, 0.32, 0.24), 0.56, 0.0),
        },
    },
    {
        'id': 'scout',
        'name': 'Frontier Scout',
        'src': 'human_scout.glb',
        'height': 1.69,
        'style': 'standard',
        'weapon': {
            'type': 'bow',
            'file': 'prop_bow.glb',
            'bone': 'Hand.L',
            'len': 1.08,
            'grip': 0.50,
            'rot': (0, 90, 0),
            'offset': (0.04, -0.03, 0.0),
            'rgb': (0.12, 0.075, 0.038),
            'metal': 0.06,
            'rough': 0.76,
        },
        'materials': {
            'Green':      ((0.045, 0.065, 0.042), 0.88, 0.0),
            'LightGreen': ((0.110, 0.105, 0.075), 0.86, 0.0),
            'Brown':      ((0.095, 0.055, 0.028), 0.80, 0.0),
            'Brown2':     ((0.055, 0.032, 0.018), 0.82, 0.0),
            'Brown_02':   ((0.075, 0.044, 0.024), 0.80, 0.0),
            'White':      ((0.38, 0.35, 0.30), 0.86, 0.0),
            'Gold':       ((0.34, 0.24, 0.10), 0.38, 0.80),
            'Hair_Brown': ((0.075, 0.040, 0.020), 0.76, 0.0),
            'Skin':       ((0.45, 0.28, 0.20), 0.58, 0.0),
        },
    },
]


def build_human(spec):
    clear_scene()
    src_path = os.path.join(RAW, spec['src'])
    bpy.ops.import_scene.gltf(filepath=src_path)
    remove_dummy_icospheres()
    bpy.context.view_layer.update()

    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
    if not arm or not meshes:
        raise RuntimeError(f"Missing armature/mesh in {src_path}")

    # Ensure every human faces -Y in Blender (+Z forward in glTF):
    # On a -Y-facing human, Hand.R is on the -X side. If Hand.R is on +X, flip 180 deg!
    hr = arm.data.bones.get('Hand.R')
    if hr:
        hr_w = arm.matrix_world @ hr.head_local
        hl_w = arm.matrix_world @ arm.data.bones['Hand.L'].head_local
        if hr_w.x > hl_w.x:
            arm.rotation_euler.z += math.pi
            bpy.context.view_layer.update()

    # Apply dark-fantasy PBR materials
    for mat in bpy.data.materials:
        key = mat.name.split('.')[0]
        if key in spec['materials']:
            rgb, rough, metal = spec['materials'][key]
            tune_material(mat, rgb, rough, metal)
        elif 'Eye' in key:
            tune_material(mat, (0.02, 0.02, 0.025), 0.16, 0.0, 0.7)
        else:
            tune_material(mat, None, 0.82, 0.0)

    for m in meshes:
        for p in m.data.polygons:
            p.use_smooth = True

    # Normalize scale & ground exact boot soles to Z = 0.000 BEFORE attaching weapon & building animations!
    (_, _), (_, _), (minz, maxz) = mesh_world_bounds(meshes)
    raw_h = max(maxz - minz, 0.01)
    scale_fac = spec['height'] / raw_h
    arm.scale = (arm.scale.x * scale_fac, arm.scale.y * scale_fac, arm.scale.z * scale_fac)
    bpy.context.view_layer.update()
    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(meshes)
    arm.location.x -= 0.5 * (minx + maxx)
    arm.location.y -= 0.5 * (miny + maxy)
    arm.location.z -= minz
    bpy.context.view_layer.update()

    # Attach optional medieval held gear cleanly in world space right in the palm!
    wp = spec.get('weapon')
    if wp:
        attach_prop_world(
            arm,
            os.path.join(RAW, wp['file']),
            wp['bone'],
            target_len=wp['len'],
            grip_frac=wp['grip'],
            world_rot_deg=wp['rot'],
            world_offset=wp['offset'],
            dark_rgb=wp['rgb'],
            metal=wp['metal'],
            rough=wp['rough'],
        )

    # Build Idle / Walk / Run skeletal animations on the normalized, grounded armature
    build_human_actions(arm, style=spec['style'], weapon_hand=wp['type'] if wp else None)

    out_path = os.path.join(OUT, f"{spec['id']}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_apply=False,
        export_materials='EXPORT',
    )
    kb = os.path.getsize(out_path) / 1024
    print(f"Built human {spec['id']:10s} -> {out_path} ({kb:.0f} KB, h={spec['height']:.2f}m)")


def build_quaternius_animal(cid, src_name, target_h, mat_tuning):
    clear_scene()
    src_path = os.path.join(RAW, src_name)
    bpy.ops.import_scene.gltf(filepath=src_path)
    remove_dummy_icospheres()
    bpy.context.view_layer.update()

    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]

    # Keep ONLY Idle, Walk, Run (from Gallop)
    keep_map = {}
    for act in list(bpy.data.actions):
        low = act.name.lower()
        if low.endswith('|idle') and 'Idle' not in keep_map:
            keep_map['Idle'] = act
        elif low.endswith('|walk') and 'Walk' not in keep_map:
            keep_map['Walk'] = act
        elif low.endswith('|gallop') and 'Run' not in keep_map:
            keep_map['Run'] = act

    if arm.animation_data:
        arm.animation_data.action = None
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
    for act in list(bpy.data.actions):
        if act not in keep_map.values():
            bpy.data.actions.remove(act)
    for new_name, act in keep_map.items():
        act.name = new_name
        act.use_fake_user = True
        ensure_nla(arm, act)

    for m in meshes:
        for p in m.data.polygons:
            p.use_smooth = True
    for mat in bpy.data.materials:
        if mat.name in mat_tuning:
            rgb, rough, metal = mat_tuning[mat.name]
            tune_material(mat, rgb, rough, metal)
        else:
            tune_material(mat, None, 0.86, 0.0)

    # Scale & ground using a clean parent root empty so bone-parented parts (e.g. Stag_Horns) scale identically!
    (_, _), (_, _), (minz, maxz) = mesh_world_bounds(meshes)
    raw_h = max(maxz - minz, 0.01)
    sf = target_h / raw_h
    root = bpy.data.objects.new(f"{cid}_root", None)
    bpy.context.scene.collection.objects.link(root)
    arm.parent = root
    root.scale = (sf, sf, sf)
    bpy.context.view_layer.update()
    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(meshes)
    root.location.x -= 0.5 * (minx + maxx)
    root.location.y -= 0.5 * (miny + maxy)
    root.location.z -= minz
    bpy.context.view_layer.update()

    out_path = os.path.join(OUT, f"{cid}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials='EXPORT',
    )
    kb = os.path.getsize(out_path) / 1024
    print(f"Built fauna {cid:10s} -> {out_path} ({kb:.0f} KB, h={target_h:.2f}m, clips={list(keep_map.keys())})")


def build_raven():
    """Upgrade Raven using Mesh2Motion CC0 55-bone bird + real Flap & Glide animations."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, 'fauna_bird.glb'))
    remove_dummy_icospheres()
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
    if not arm or not meshes:
        raise RuntimeError("Missing bird armature/mesh")

    for clip_name, fname in [('Fly', 'fauna_bird_flap.glb'), ('Glide', 'fauna_bird_glide.glb')]:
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
        tune_material(mat, (0.018, 0.020, 0.028), rough=0.42, metal=0.14, spec=0.55)

    for m in meshes:
        for p in m.data.polygons:
            p.use_smooth = True

    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(meshes)
    span = max(maxx - minx, 0.01)
    sf = 1.22 / span
    root = bpy.data.objects.new("raven_root", None)
    bpy.context.scene.collection.objects.link(root)
    arm.parent = root
    root.scale = (sf, sf, sf)
    bpy.context.view_layer.update()
    (minx, maxx), (miny, maxy), (minz, maxz) = mesh_world_bounds(meshes)
    root.location.x -= 0.5 * (minx + maxx)
    root.location.y -= 0.5 * (miny + maxy)
    root.location.z -= 0.5 * (minz + maxz)
    bpy.context.view_layer.update()

    out_path = os.path.join(OUT, 'raven.glb')
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials='EXPORT',
    )
    kb = os.path.getsize(out_path) / 1024
    print(f"Built fauna raven      -> {out_path} ({kb:.0f} KB, span=1.22m)")


def main():
    for spec in HUMAN_SPECS:
        build_human(spec)

    build_quaternius_animal('stag', 'fauna_stag.glb', 1.88, {
        'Material':     ((0.18, 0.11, 0.06), 0.86, 0.0),
        'Material.001': ((0.12, 0.07, 0.04), 0.88, 0.0),
        'Material.003': ((0.42, 0.36, 0.28), 0.88, 0.0),
        'Material.010': ((0.03, 0.03, 0.02), 0.40, 0.0),
        'Material.011': ((0.28, 0.20, 0.12), 0.78, 0.0),
    })

    build_quaternius_animal('wolf', 'fauna_wolf.glb', 0.90, {
        'Main':       ((0.12, 0.13, 0.14), 0.88, 0.0),
        'Main_Light': ((0.32, 0.31, 0.29), 0.88, 0.0),
        'Eyes_Black': ((0.70, 0.48, 0.08), 0.16, 0.0),
        'Nose':       ((0.02, 0.02, 0.02), 0.35, 0.0),
    })

    build_raven()

    manifest = [
        {"id": "raven",         "name": "Raven",           "kind": "air",    "height": 0.28, "radius": 0.55},
        {"id": "stag",          "name": "Woodland Stag",   "kind": "land",   "height": 1.88, "radius": 0.65},
        {"id": "wolf",          "name": "Timber Wolf",     "kind": "land",   "height": 0.90, "radius": 0.48},
        {"id": "trout",         "name": "River Trout",     "kind": "water",  "height": 0.18, "radius": 0.30},
        {"id": "pilgrim",       "name": "Hooded Wayfarer", "kind": "npc",    "height": 1.72, "radius": 0.42},
        {"id": "warden",        "name": "Watched Warden",  "kind": "npc",    "height": 1.84, "radius": 0.45},
        {"id": "traveller",     "name": "Pathfinder",      "kind": "npc",    "height": 1.79, "radius": 0.42},
        {"id": "villager",      "name": "Homesteader",     "kind": "npc",    "height": 1.76, "radius": 0.42},
        {"id": "scribe",        "name": "Cant Scribe",     "kind": "npc",    "height": 1.70, "radius": 0.42},
        {"id": "scout",         "name": "Frontier Scout",  "kind": "npc",    "height": 1.69, "radius": 0.40},
        {"id": "choir_stalker", "name": "Choir Stalker",   "kind": "horror", "height": 2.75, "radius": 0.55},
    ]
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Wrote manifest.json ({len(manifest)} living models)")


if __name__ == "__main__":
    main()
