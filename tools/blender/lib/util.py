"""Shared helpers for the asset scripts: scene reset, Cycles setup, image <-> numpy,
materials, mesh building and glTF export. Runs inside Blender 5.x."""
import bpy, bmesh, os, math, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER_DIR = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(BLENDER_DIR))
SOURCES = os.path.join(BLENDER_DIR, '_sources')
WORK = os.path.join(BLENDER_DIR, '_work')
PREVIEWS = os.path.join(BLENDER_DIR, 'previews')
FLORA = os.path.join(REPO, 'assets', 'flora')
ROCKS = os.path.join(REPO, 'assets', 'rocks')
for d in (WORK, PREVIEWS, FLORA, ROCKS):
    os.makedirs(d, exist_ok=True)


def log(*a):
    print('[asset]', *a, flush=True)


def args_after_dashes():
    import sys
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


# ------------------------------------------------------------------ scene

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    return sc


_gpu_ready = False


def cycles(samples=16, res=(512, 512), transparent=True, raw=False, denoise=False):
    """Set the scene up for a Cycles GPU render. raw=True writes linear values untouched
    (for normal maps); otherwise 'Standard' sRGB view (for colour)."""
    global _gpu_ready
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    if not _gpu_ready:
        for t in ('OPTIX', 'CUDA'):
            try:
                prefs.compute_device_type = t
                prefs.get_devices()
                if any(d.type != 'CPU' for d in prefs.devices):
                    break
            except Exception:
                pass
        for d in prefs.devices:
            d.use = d.type != 'CPU'
        _gpu_ready = True
    sc.cycles.device = 'GPU' if any(d.use for d in prefs.devices) else 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = denoise
    sc.render.filter_size = 1.0
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.cycles.transparent_max_bounces = 64
    sc.render.dither_intensity = 0.0
    sc.view_settings.view_transform = 'Raw' if raw else 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0
    sc.view_settings.gamma = 1
    s = sc.render.image_settings
    s.file_format = 'PNG'
    s.color_mode = 'RGBA' if transparent else 'RGB'
    s.color_depth = '8'
    s.compression = 15
    return sc


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def ortho_camera(name='Cam', scale=1.0, loc=(0, 0, 10), rot=(0, 0, 0)):
    cam = bpy.data.cameras.new(name)
    cam.type = 'ORTHO'
    cam.ortho_scale = scale
    cam.clip_start = 0.01
    cam.clip_end = 2000
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    bpy.context.scene.camera = ob
    return ob


def look_at(ob, target, up=(0, 0, 1)):
    from mathutils import Vector
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


# ------------------------------------------------------------------ images

def load_np(path, linear=False):
    """Image file -> float32 array (h, w, 4), rows bottom-up like Blender.
    For 8-bit files the values are the stored (sRGB-encoded) values /255."""
    img = bpy.data.images.load(path, check_existing=False)
    if not linear:
        img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)


def save_np(arr, path, fmt=None, quality=90):
    """float array (h, w, 3|4) in 0..1, bottom-up -> file. Values are written as they are."""
    h, w = arr.shape[:2]
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    fmt = fmt or {'.png': 'PNG', '.jpg': 'JPEG', '.webp': 'WEBP'}[os.path.splitext(path)[1].lower()]
    img = bpy.data.images.new('tmp_save', w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    sc = bpy.context.scene
    st = sc.render.image_settings
    old = (st.file_format, st.color_mode, st.quality, st.color_depth)
    st.file_format = fmt
    st.color_mode = 'RGBA' if fmt != 'JPEG' else 'RGB'
    st.color_depth = '8'
    st.quality = quality
    img.save_render(path, scene=sc)
    st.file_format, st.color_mode, st.quality, st.color_depth = old
    bpy.data.images.remove(img)
    return path


def srgb_to_lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(np.asarray(c, np.float32), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def hexrgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float32) / 255.0


def dilate(rgba, iters=24, thresh=0.5):
    """Bleed colour of opaque pixels into transparent ones, so mipmaps and filtering
    do not pull in black fringes. Alpha is kept."""
    rgb = rgba[..., :3].copy()
    known = rgba[..., 3] > thresh * 0.5
    for _ in range(iters):
        if known.all():
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            k = np.roll(np.roll(known, dy, 0), dx, 1)
            c = np.roll(np.roll(rgb, dy, 0), dx, 1)
            acc += c * k[..., None]
            cnt += k
        new = (~known) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]
        known = known | new
    if not known.all():
        mean = rgb[known].mean(0) if known.any() else np.array([0.5, 0.5, 0.5])
        rgb[~known] = mean
    out = rgba.copy()
    out[..., :3] = rgb
    return out


def downsample(a, f):
    h, w = a.shape[:2]
    return a[:h - h % f, :w - w % f].reshape(h // f, f, w // f, f, -1).mean((1, 3))


# ------------------------------------------------------------------ mesh

def make_mesh(name, verts, faces, uvs=None, uv2=None, colors=None, normals=None, mat_index=None, materials=()):
    """verts (n,3); faces list of index tuples; uvs per *vertex* (n,2) (loops take the vertex uv);
    colors per vertex (n,3); normals per vertex (n,3) as custom split normals."""
    me = bpy.data.meshes.new(name)
    verts = np.asarray(verts, np.float32)
    me.vertices.add(len(verts))
    me.vertices.foreach_set('co', verts.ravel())
    loop_tot = np.array([len(f) for f in faces], np.int32)
    loop_start = np.concatenate([[0], np.cumsum(loop_tot)[:-1]]).astype(np.int32)
    loop_vi = np.fromiter((i for f in faces for i in f), np.int32, int(loop_tot.sum()))
    me.loops.add(len(loop_vi))
    me.loops.foreach_set('vertex_index', loop_vi)
    me.polygons.add(len(faces))
    me.polygons.foreach_set('loop_start', loop_start)
    me.polygons.foreach_set('loop_total', loop_tot)
    if mat_index is not None:
        me.polygons.foreach_set('material_index', np.asarray(mat_index, np.int32))
    for m in materials:
        me.materials.append(m)
    me.update(calc_edges=True)
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        uvl.data.foreach_set('uv', np.asarray(uvs, np.float32)[loop_vi].ravel())
    if uv2 is not None:
        uvl = me.uv_layers.new(name='Sway')
        uvl.data.foreach_set('uv', np.asarray(uv2, np.float32)[loop_vi].ravel())
    if colors is not None:
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        c = np.ones((len(verts), 4), np.float32)
        c[:, :3] = colors
        ca.data.foreach_set('color', c.ravel())
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = 0
    me.shade_smooth()
    if normals is not None:
        n = np.asarray(normals, np.float32)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        me.normals_split_custom_set_from_vertices(n.tolist())
    me.validate(clean_customdata=False)
    return me


def link_object(name, me, coll=None):
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


# ------------------------------------------------------------------ materials

def _sock(node, name, typ, out=False):
    """Pick the socket of a Mix node by name *and* type (Mix has A/B for float, vector, colour)."""
    socks = node.outputs if out else node.inputs
    for sk in socks:
        if sk.name == name and sk.type == typ:
            return sk
    raise KeyError(name + '/' + typ)


def image(path, non_color=False):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    return img


def pbr_material(name, color_path, normal_path=None, alpha=False, rough=0.85, translucent=0.0, emission_bake=False,
                 normal_strength=1.0):
    """Principled material the glTF exporter understands: base colour (+alpha clip), normal map.
    The vertex colour (ambient occlusion) is multiplied in for renders but the exporter writes
    the plain texture; the vertex colour goes out as COLOR_0 and three.js multiplies it in."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = rough
    nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image(color_path)
    tex.name = 'BaseTex'
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if alpha:
        rnd = nt.nodes.new('ShaderNodeMath')
        rnd.operation = 'ROUND'
        nt.links.new(tex.outputs['Alpha'], rnd.inputs[0])
        nt.links.new(rnd.outputs[0], bsdf.inputs['Alpha'])
        try:
            m.surface_render_method = 'DITHERED'
        except Exception:
            pass
        m.use_backface_culling = False
    if normal_path:
        nt_ = nt.nodes.new('ShaderNodeTexImage')
        nt_.image = image(normal_path, non_color=True)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(nt_.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def add_render_extras(m, translucent=0.0, use_vc=True):
    """For preview renders only: multiply vertex colour into base colour and add a little
    leaf translucency. Call after export (or on a copy) so the exporter sees a plain material."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tex = nt.nodes['BaseTex']
    if use_vc:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        mul = nt.nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        nt.links.new(tex.outputs['Color'], _sock(mul, 'A', 'RGBA'))
        nt.links.new(vc.outputs['Color'], _sock(mul, 'B', 'RGBA'))
        nt.links.new(_sock(mul, 'Result', 'RGBA', out=True), bsdf.inputs['Base Color'])
    if translucent > 0:
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
        src = bsdf.inputs['Base Color'].links[0].from_socket
        nt.links.new(src, tr.inputs['Color'])
        if bsdf.inputs['Normal'].links:
            nt.links.new(bsdf.inputs['Normal'].links[0].from_socket, tr.inputs['Normal'])
        mix = nt.nodes.new('ShaderNodeMixShader')
        mix.inputs[0].default_value = translucent
        nt.links.new(bsdf.outputs[0], mix.inputs[1])
        nt.links.new(tr.outputs[0], mix.inputs[2])
        if bsdf.inputs['Alpha'].links:
            # keep the cut-out: mix with transparent by alpha
            tp = nt.nodes.new('ShaderNodeBsdfTransparent')
            mix2 = nt.nodes.new('ShaderNodeMixShader')
            nt.links.new(bsdf.inputs['Alpha'].links[0].from_socket, mix2.inputs[0])
            nt.links.new(tp.outputs[0], mix2.inputs[1])
            nt.links.new(mix.outputs[0], mix2.inputs[2])
            nt.links.new(mix2.outputs[0], out.inputs['Surface'])
        else:
            nt.links.new(mix.outputs[0], out.inputs['Surface'])


def bake_material(name, color_path=None, color_attr=None, normal_path=None, alpha=True, mode='albedo',
                  base_rgb=(0.5, 0.5, 0.5), use_vc=False):
    """Emission material for 'baking' by rendering: mode 'albedo' emits the base colour,
    mode 'normal' emits the shading normal in camera space mapped to 0..1."""
    m = bpy.data.materials.new(name + '_' + mode)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    alpha_sock = None
    col_sock = None
    if color_path:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = image(color_path)
        col_sock = tex.outputs['Color']
        if alpha:
            rnd = nt.nodes.new('ShaderNodeMath')
            rnd.operation = 'ROUND'
            L(tex.outputs['Alpha'], rnd.inputs[0])
            alpha_sock = rnd.outputs[0]
    elif color_attr:
        at = nt.nodes.new('ShaderNodeAttribute')
        at.attribute_name = color_attr
        col_sock = at.outputs['Color']
    else:
        rgb = nt.nodes.new('ShaderNodeRGB')
        rgb.outputs[0].default_value = (*base_rgb, 1)
        col_sock = rgb.outputs[0]
    if use_vc and col_sock is not None:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        mul = nt.nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        L(col_sock, _sock(mul, 'A', 'RGBA'))
        L(vc.outputs['Color'], _sock(mul, 'B', 'RGBA'))
        col_sock = _sock(mul, 'Result', 'RGBA', out=True)
    if mode == 'albedo':
        L(col_sock, em.inputs['Color'])
    else:
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        nsock = geo.outputs['Normal']
        if normal_path:
            nti = nt.nodes.new('ShaderNodeTexImage')
            nti.image = image(normal_path, non_color=True)
            nm = nt.nodes.new('ShaderNodeNormalMap')
            L(nti.outputs['Color'], nm.inputs['Color'])
            nsock = nm.outputs['Normal']
        # flip to the side facing the camera
        neg = nt.nodes.new('ShaderNodeVectorMath')
        neg.operation = 'SCALE'
        neg.inputs['Scale'].default_value = -1
        L(nsock, neg.inputs[0])
        mixv = nt.nodes.new('ShaderNodeMix')
        mixv.data_type = 'VECTOR'
        L(geo.outputs['Backfacing'], mixv.inputs['Factor'])
        L(nsock, _sock(mixv, 'A', 'VECTOR'))
        L(neg.outputs[0], _sock(mixv, 'B', 'VECTOR'))
        vt = nt.nodes.new('ShaderNodeVectorTransform')
        vt.vector_type = 'NORMAL'
        vt.convert_from = 'WORLD'
        vt.convert_to = 'CAMERA'
        L(_sock(mixv, 'Result', 'VECTOR', out=True), vt.inputs[0])
        # camera space: x right, y up, z towards the viewer = tangent space of a card
        # Blender camera space looks down -Z, so +Z faces the camera already.
        mad = nt.nodes.new('ShaderNodeVectorMath')
        mad.operation = 'MULTIPLY_ADD'
        mad.inputs[1].default_value = (0.5, 0.5, -0.5)
        mad.inputs[2].default_value = (0.5, 0.5, 0.5)
        L(vt.outputs[0], mad.inputs[0])
        L(mad.outputs[0], em.inputs['Color'])
    if alpha_sock is not None:
        tp = nt.nodes.new('ShaderNodeBsdfTransparent')
        mix = nt.nodes.new('ShaderNodeMixShader')
        L(alpha_sock, mix.inputs[0])
        L(tp.outputs[0], mix.inputs[1])
        L(em.outputs[0], mix.inputs[2])
        L(mix.outputs[0], out.inputs['Surface'])
    else:
        L(em.outputs[0], out.inputs['Surface'])
    return m


# ------------------------------------------------------------------ export

def export_glb(path, objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True,
              export_apply=False, export_texcoords=True, export_normals=True,
              export_tangents=False, export_materials='EXPORT', export_cameras=False,
              export_lights=False, export_extras=False, export_image_format='AUTO')
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    return path
