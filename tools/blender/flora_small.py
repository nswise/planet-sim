# Small plants for the new engine, as GLB (assets/flora/small.glb), one mesh each:
#   grass, fern, reeds, lily, kelp, seagrass, bilberry
# Leaf cards from the foliage sheet (flora_cards.py), like the trees. Sizes are
# real (metres); the game fits each to its plant's own size anyway.
# Run: "E:\Blender\blender.exe" -b --factory-startup --python tools/blender/flora_small.py

import bpy, os, sys, math, random
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flora_common import *
from flora_trees import Tree, leaf_mesh, bark_mesh, make_obj, export, out_dir, curve, UP


def tuft(T, rnd, tile, n, L, spread, lean, droop):
    """Cards rising from one spot: blades or fronds."""
    for k in range(n):
        yaw = k * 2.39996 + rnd.uniform(-0.3, 0.3)
        pitch = math.pi / 2 - spread * rnd.uniform(0.5, 1.0) - lean
        d = out_dir(yaw, pitch)
        T.card(Vector((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), 0)), d, L * rnd.uniform(0.75, 1.15), tile, droop=droop)


def plant(name, rnd):
    T = Tree()
    if name == 'grass':
        tuft(T, rnd, 'grass', 9, 0.55, 0.5, 0.0, 0.25)
    elif name == 'fern':
        # fronds arching out from the crown of the root, young ones upright
        for k in range(9):
            yaw = k * 2.39996
            up = 0.95 - 0.5 * (k / 9) + rnd.uniform(-0.1, 0.1)
            T.card(Vector((0, 0, 0.02)), out_dir(yaw, up), rnd.uniform(0.8, 1.05), 'fern', droop=0.55)
    elif name == 'reeds':
        tuft(T, rnd, 'reed', 12, 1.9, 0.25, 0.0, 0.05)
    elif name == 'seagrass':
        tuft(T, rnd, 'reed', 10, 0.7, 0.35, 0.0, 0.2)
    elif name == 'lily':
        for k in range(5):
            a = k * 2.39996
            r = rnd.uniform(0.1, 0.55)
            p = Vector((math.cos(a) * r, math.sin(a) * r, 0.0))
            L = rnd.uniform(0.3, 0.45)
            T.card(p - out_dir(a + 1.0, 0) * L * 0.5, out_dir(a + 1.0, 0.0), L, 'lily', droop=0.0)
    elif name == 'kelp':
        # long blades floating up in a loose bunch
        for k in range(5):
            yaw = k * 1.3
            T.card(Vector((rnd.uniform(-0.1, 0.1), rnd.uniform(-0.1, 0.1), 0)), out_dir(yaw, 1.35), rnd.uniform(2.4, 3.2), 'kelp', droop=-0.05)
    elif name == 'bilberry':
        # a low shrub: wiry stems, small leaves in sprays
        for k in range(7):
            d = out_dir(k * 2.39996, rnd.uniform(0.7, 1.1))
            pts = curve(Vector((0, 0, 0)), d, rnd.uniform(0.25, 0.4), 3, sag=0.2)
            T.limb(pts, [0.006, 0.005, 0.004, 0.003], 2)
            for j in range(4):
                q = pts[0].lerp(pts[-1], 0.3 + 0.7 * j / 3)
                T.card(q, (d + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.3))).normalized(), 0.16, 'small', droop=0.1)
    return T


def main():
    reset_scene()
    rnd = random.Random(3)
    objs = []
    for name in ('grass', 'fern', 'reeds', 'lily', 'kelp', 'seagrass', 'bilberry'):
        T = plant(name, rnd)
        # (the stems of the bilberry are hidden in its leaves: only the leaves are kept)
        objs.append(make_obj(f'{name}_leaf', leaf_mesh(T, 0, Vector((0, 0, 0.3)))))
        print('small', name, sum(len(p.vertices) - 2 for p in objs[-1].data.polygons), 'triangles')
    export(os.path.join(OUT, 'small.glb'), objs)
    print('done small plants')


main()
