"""Build tree assets. Usage:
    "E:\\Blender\\blender.exe" -b --factory-startup --python tools/blender/build_trees.py -- oak spruce
    (no species name = all species; add 'nopreview' to skip the preview sheet,
     'noimpostor' to skip the impostor atlas)

Per species <sp>, writes into assets/flora/<sp>/:
    <sp>.glb                 6 trees (forest_1..3, open_1..3) x 2 LODs, textures embedded
    <sp>_impostor_c.png      LOD2 impostor atlas, colour + alpha (rows = trees, 8 side views + top)
    <sp>_impostor_n.png      LOD2 impostor atlas, normals (cell camera space)
    <sp>.json                sizes, triangle counts, card and impostor layout
    bark_c.jpg, bark_n.jpg, <sp>_leaf_c.png, <sp>_leaf_n.jpg  (the textures, also inside the GLB)
and a preview sheet tools/blender/previews/<sp>.png
"""
import sys, os, json, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from lib import util, cards, treegen, treemesh, bark, render
from species import SPECIES

FORMS = ('forest', 'open')
FORCE_CARDS = 'recards' in util.args_after_dashes()
VARIANTS = 3


def params(sp, form, v):
    S = SPECIES[sp]
    P = dict(S['base'])
    P.update(S[form])
    P['form'] = form
    P['engine'] = S['engine']
    rng = np.random.default_rng(1000 * (list(SPECIES).index(sp) + 1) + 10 * FORMS.index(form) + v)
    if v > 0:
        P['H'] *= rng.uniform(0.9, 1.08)
        if 'crown_r' in P:
            P['crown_r'] *= rng.uniform(0.86, 1.12)
        if 'crown_base' in P:
            P['crown_base'] = min(0.85, max(0.0, P['crown_base'] + rng.uniform(-0.05, 0.05)))
        P['dbh'] *= rng.uniform(0.9, 1.1)
    return P, rng


def shadow_alpha(cm, out, sp):
    """<sp>_leaf_s.png: the cards' alpha blurred and filled, for shadow maps, so needle
    sprays and leaf gaps cast soft solid shade instead of stripes. Grey = alpha."""
    a = util.load_np(cm['color'])[..., 3]
    A = a.shape[0]
    s = np.zeros_like(a)
    for c in cm['cells']:
        u0, v0, u1, v1 = c['uv']
        x0, y0, x1, y1 = int(u0 * A), int(v0 * A), int(u1 * A), int(v1 * A)
        cell = a[y0:y1, x0:x1].copy()
        r = max(2, (x1 - x0) // 48)
        for _ in range(3):
            for ax in (0, 1):
                k = np.cumsum(np.pad(cell, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode='edge'), axis=ax)
                n = cell.shape[ax]
                cell = (np.take(k, range(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(k, range(0, n), axis=ax)) / (2 * r + 1)
        s[y0:y1, x0:x1] = np.clip(cell * 1.8, 0, 1)
    g = np.stack([s, s, s, np.ones_like(s)], -1)
    cm['shadow'] = util.save_np(g[..., :3], os.path.join(out, sp + '_leaf_s.png'))


def grow(P, rng):
    if P['engine'] == 'conifer':
        T = treegen.conifer(P, rng)
    elif P['engine'] == 'palm':
        T = treegen.palm(P, rng)
    else:
        T = treegen.broadleaf(P, rng)
        if P.get('prop_roots'):
            treegen.prop_roots(T, P, rng)
        if P.get('weeping'):
            treegen.weeping(T, P, rng)
    return T


def build_species(sp, do_preview=True, do_impostor=True):
    t0 = time.time()
    S = SPECIES[sp]
    out = os.path.join(util.FLORA, sp)
    os.makedirs(out, exist_ok=True)
    # 1. foliage card atlas (its own scene)
    cj = os.path.join(util.WORK, sp + '_cards.json')
    if os.path.exists(cj) and not FORCE_CARDS and os.path.exists(os.path.join(out, sp + '_leaf_c.png')):
        cm = json.load(open(cj))
    else:
        cm = cards.bake_atlas(sp, S['cards'], out, seed=list(SPECIES).index(sp) + 1)
        json.dump(cm, open(cj, 'w'), default=float)
    util.log(sp, 'cards done %.0fs' % (time.time() - t0))
    shadow_alpha(cm, out, sp)
    # 2. bark
    util.reset()
    if S['bark'] == 'birch':
        bc, bn = bark.birch(out)
    else:
        bc, bn = bark.polyhaven(S['bark'], out)
    mat_bark = util.pbr_material(sp + '_bark', bc, bn, alpha=False, rough=0.9)
    mat_leaf = util.pbr_material(sp + '_leaf', cm['color'], cm['normal'], alpha=True, rough=0.7)
    # 3. trees
    objs = {}
    meta = dict(species=sp, name=S['name'], engine=S['engine'], trees=[], cards=cm['cells'],
                textures=dict(bark_c='bark_c.jpg', bark_n='bark_n.jpg', leaf_c=os.path.basename(cm['color']),
                              leaf_n=os.path.basename(cm['normal']), leaf_s=os.path.basename(cm['shadow'])),
                bark_source=S['bark'], card_source=S['cards'].get('leafset', 'modelled in Blender (' + S['cards']['kind'] + ')'))
    for form in FORMS:
        for v in range(VARIANTS):
            P, rng = params(sp, form, v)
            T = grow(P, rng)
            entry = dict(id=f'{form}_{v + 1}', form=form, variant=v + 1, height=0, crown_radius=0, lods={})
            for lod in (0, 1):
                acc = treemesh.build(T, cm['cells'], np.random.default_rng(v * 7 + lod), lod, S['budget'][f'lod{lod}'])
                V, N, UV, UV2, COL, F, MI = acc.arrays()
                name = f'{sp}_{form}_{v + 1}_lod{lod}'
                me = util.make_mesh(name, V, F, uvs=UV, uv2=UV2, colors=COL, normals=N, mat_index=MI,
                                    materials=[mat_bark, mat_leaf])
                ob = util.link_object(name, me)
                objs[(form, v, lod)] = ob
                tris = util.tri_count(me)
                wood_t = sum(len(f) - 2 for f, m in zip(F, MI) if m == 0)
                entry['lods'][f'lod{lod}'] = dict(node=name, triangles=tris, bark_triangles=wood_t,
                                                  foliage_triangles=tris - wood_t)
                if lod == 0:
                    entry['height'] = round(float(V[:, 2].max()), 2)
                    entry['crown_radius'] = round(float(np.sqrt((V[:, :2] ** 2).sum(1)).max()), 2)
                    entry['dbh'] = round(P['dbh'], 2)
            meta['trees'].append(entry)
            util.log(sp, form, v + 1, 'H %.1f R %.1f' % (entry['height'], entry['crown_radius']),
                     {k: x['triangles'] for k, x in entry['lods'].items()})
    # 4. export GLB (all trees, both LODs, at the origin)
    glb = util.export_glb(os.path.join(out, sp + '.glb'), list(objs.values()))
    meta['glb'] = os.path.relpath(glb, util.REPO).replace('\\', '/')
    meta['glb_bytes'] = os.path.getsize(glb)
    util.log(sp, 'glb %.1f MB' % (meta['glb_bytes'] / 1e6))
    # 5. impostors
    if do_impostor:
        rows = [objs[(f, v, 0)] for f in FORMS for v in range(VARIANTS)]
        ic = os.path.join(out, sp + '_impostor_c.png')
        inn = os.path.join(out, sp + '_impostor_n.png')
        frames = render.impostor_atlas(rows, (bc, bn, cm['color'], cm['normal']), ic, inn)
        for fr in frames:
            S_, St = fr['side'], fr['top']
            fr['side_box'] = [-S_ / 2, 0.0, S_ / 2, S_]      # cell covers x (right) and y (up) in metres, base at y=0
            fr['top_box'] = [-St / 2, -St / 2, St / 2, St / 2]  # top view: x east, y north, centred on the trunk
        meta['impostor'] = dict(color=os.path.basename(ic), normal=os.path.basename(inn), cell_px=256,
                                layout='row r (from the top of the image) = row_ids[r]; column c<8 = side view with the camera '
                                       'at azimuth c*45 deg (c=0 looks from -Y towards +Y, Blender axes, i.e. from +Z in glTF), '
                                       'column 8 = view from straight above. Normal map in the cell camera frame '
                                       '(x right, y up, z towards the viewer), 0..1 encoded.',
                                columns=render.VIEWS + 1, rows=len(rows),
                                row_ids=[f'{f}_{v + 1}' for f in FORMS for v in range(VARIANTS)], frames=frames)
        util.log(sp, 'impostors done %.0fs' % (time.time() - t0))
    with open(os.path.join(out, sp + '.json'), 'w') as fh:
        json.dump(meta, fh, indent=1, default=float)
    # 6. preview sheet
    if do_preview:
        preview(sp, objs, meta, (bc, bn, cm['color'], cm['normal']))
    util.log(sp, 'done in %.0fs' % (time.time() - t0))
    return meta


def preview(sp, objs, meta, tex):
    """Sheet: row 1 front view of the 6 trees with a 1.8 m person next to each; row 2 the
    same from three-quarter above; row 3 close-ups from a walker's eye (1.7 m), forest and
    open tree; row 4 LOD0 / LOD1 / impostor of open_1 at the same size."""
    for m in bpy.data.materials:
        if m.name.endswith('_leaf') and m.node_tree and 'BaseTex' in m.node_tree.nodes:
            util.add_render_extras(m, translucent=0.25)
        elif m.name.endswith('_bark') and m.node_tree and 'BaseTex' in m.node_tree.nodes:
            util.add_render_extras(m, translucent=0.0)
    for o in objs.values():
        o.hide_render = True
    render.preview_scene()
    trees = [(f, v) for f in FORMS for v in range(VARIANTS)]
    widths = [2 * max(e['crown_radius'], 1.0) for e in meta['trees']]
    gap = max(widths) * 0.15 + 1
    xs = []
    x = 0
    for w in widths:
        xs.append(x + w / 2)
        x += w + gap
    total = x - gap
    Hmax = max(e['height'] for e in meta['trees'])
    placed = []
    for (f, v), cx in zip(trees, xs):
        ob = objs[(f, v, 0)].copy()
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (cx - total / 2, 0, 0)
        ob.hide_render = False
        placed.append(ob)
        render.human(cx - total / 2 + 1.6, -1.2)
    panels = []
    W = 1800
    # row 1: front, long lens from far away
    aspect = max(total * 1.08, 1) / (Hmax * 1.12)
    h1 = int(min(900, max(380, W / aspect)))
    dist = max(total, Hmax) * 6
    cam = render.persp_camera((0, -dist, Hmax * 0.5), (0, 0, Hmax * 0.5), lens=50)
    cam.data.type = 'ORTHO'
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.ortho_scale = max(total * 1.06, Hmax * 1.1 * W / h1)
    cam.location = (0, -dist, Hmax * 0.5)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    panels.append(util.load_np(render.render_preview(os.path.join(util.WORK, f'pv_{sp}_front.png'), (W, h1))))
    cam.data.type = 'PERSP'
    cam.data.lens = 36 * dist / (max(total, Hmax * W / h1) * 1.2)
    # row 2: three-quarter from above (orthographic, so all trees fit)
    az = math.radians(30)
    el = math.radians(20)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = max(total * 1.0, Hmax * 1.4 * W / h1)
    cam.location = (math.sin(az) * dist * math.cos(el), -math.cos(az) * dist * math.cos(el), Hmax * 0.35 + dist * math.sin(el))
    util.look_at(cam, (0, 0, Hmax * 0.35))
    panels.append(util.load_np(render.render_preview(os.path.join(util.WORK, f'pv_{sp}_34.png'), (W, h1))))
    cam.data.type = 'PERSP'
    # row 3: walker's-eye close-ups of forest_1 and open_1
    for ob in placed:
        ob.hide_render = True
    closes = []
    for i, (f, v) in enumerate([('forest', 0), ('open', 0)]):
        ob = placed[trees.index((f, v))]
        ob.hide_render = False
        e = meta['trees'][trees.index((f, v))]
        c = ob.location
        dd = max(e['crown_radius'] * 1.1, 4.0) + 2.0
        cam.location = (c.x + dd * 0.35, c.y - dd, 1.7)
        util.look_at(cam, (c.x, c.y, min(e['height'] * 0.45, 1.7 + dd * 0.9)))
        cam.data.lens = 18
        closes.append(util.load_np(render.render_preview(os.path.join(util.WORK, f'pv_{sp}_close{i}.png'), (W // 2, 600))))
        ob.hide_render = True
    panels.append(np.concatenate(closes, 1))
    # row 4: LOD comparison of open_1 (LOD0, LOD1 at the same scale; impostor from the atlas)
    e = meta['trees'][3]
    lods = []
    for lod in (0, 1):
        ob = objs[('open', 0, lod)]
        ob.hide_render = False
        ob.location = (0, 0, 0)
        S_ = max(e['height'], 2 * e['crown_radius']) * 1.05
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = S_
        cam.location = (0, -S_ * 4, S_ / 2)
        cam.rotation_euler = (math.pi / 2, 0, 0)
        lods.append(util.load_np(render.render_preview(os.path.join(util.WORK, f'pv_{sp}_lod{lod}.png'), (600, 600), samples=24)))
        ob.hide_render = True
    imp_path = os.path.join(util.FLORA, sp, sp + '_impostor_c.png')
    if os.path.exists(imp_path):
        A = util.load_np(imp_path)
        cell = 256
        rows = A.shape[0] // cell
        r = 3
        y0 = (rows - 1 - r) * cell
        im = A[y0:y0 + cell, 0:cell]
        im = np.kron(im, np.ones((2, 2, 1)))  # 512
        bgc = np.array([0.6, 0.68, 0.8])
        rgb = im[..., :3] * im[..., 3:4] + bgc * (1 - im[..., 3:4])
        pad = np.ones((600, 600, 3)) * bgc
        pad[44:556, 44:556] = rgb
        lods.append(np.concatenate([pad, np.ones((600, 600, 1))], 2))
    panels.append(np.concatenate(lods, 1))
    # compose
    Wmax = max(p.shape[1] for p in panels)
    rows_ = []
    for p in panels[::-1]:  # images are bottom-up
        if p.shape[1] < Wmax:
            p = np.concatenate([p, np.ones((p.shape[0], Wmax - p.shape[1], p.shape[2]), np.float32) * 0.15], 1)
        rows_.append(p[..., :3])
        rows_.append(np.ones((6, Wmax, 3), np.float32) * 0.1)
    sheet = np.concatenate(rows_[:-1], 0)
    path = os.path.join(util.PREVIEWS, sp + '.png')
    util.save_np(sheet, path)
    util.log('preview', path)


if __name__ == '__main__':
    a = util.args_after_dashes()
    names = [x for x in a if x in SPECIES] or list(SPECIES)
    for sp in names:
        build_species(sp, do_preview='nopreview' not in a, do_impostor='noimpostor' not in a)
