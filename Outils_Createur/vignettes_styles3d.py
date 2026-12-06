# Vignettes des styles 3D de Lupo : le même coffre dans chaque style, rendu Eevee, fond transparent.
# Outil du créateur (pas livré) ; les PNG vont dans app/ressources/styles3d/<style>.png.
#   blender -b --factory-startup -Y --python vignettes_styles3d.py -- <dossier skill modelisation-blender> <dossier sortie> [style]
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
SKILL, SORTIE = ARGS[0], ARGS[1]
SEUL = ARGS[2] if len(ARGS) > 2 else None
sys.path.insert(0, SKILL)
import voxels  # noqa: E402
import studs  # noqa: E402

os.makedirs(SORTIE, exist_ok=True)


def vider():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for x in list(coll):
            coll.remove(x)


def lin(h):
    h = h.lstrip('#')
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(int(h[0:2], 16) / 255), f(int(h[2:4], 16) / 255), f(int(h[4:6], 16) / 255), 1)


def uni(nom, hexa, rough=0.6, metal=0.0):
    m = bpy.data.materials.get(nom) or bpy.data.materials.new(nom)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(hexa)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def lier(nom, bm, mat, lisse=False):
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = lisse
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def boite(nom, centre, taille, mat, biseau=0.0, segments=1, lisse=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * taille[0] + centre[0], v.co.y * taille[1] + centre[1], v.co.z * taille[2] + centre[2]))
    ob = lier(nom, bm, mat, lisse)
    if biseau:
        mo = ob.modifiers.new('Bevel', 'BEVEL')
        mo.width, mo.segments = biseau, segments
        if lisse:
            mo.harden_normals = False
    return ob


def arche(nom, x0, x1, y0, y1, z0, hauteur, cotes, mat, lisse=False):
    """Couvercle bombé : demi-ellipse dans le plan y-z, tirée de x0 à x1."""
    bm = bmesh.new()
    cy, ry = (y0 + y1) / 2, (y1 - y0) / 2
    prof = [(cy + ry * math.cos(math.pi * i / cotes), z0 + hauteur * math.sin(math.pi * i / cotes)) for i in range(cotes + 1)]
    g = [bm.verts.new((x0, y, z)) for y, z in prof]
    d = [bm.verts.new((x1, y, z)) for y, z in prof]
    bm.faces.new(g)
    bm.faces.new(d)
    for i in range(cotes):
        bm.faces.new([g[i], g[i + 1], d[i + 1], d[i]])
    bm.faces.new([g[-1], g[0], d[0], d[-1]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return lier(nom, bm, mat, lisse)


# ---------- Les 5 coffres ----------
def coffre_studs():
    bois, bois2 = studs.materiau('Wood', '#8a5a34'), studs.materiau('WoodDark', '#6b4426')
    dore, fer = studs.lisse('Gold', '#e8b931'), studs.lisse('Iron', '#3a3430')
    for ob in (boite('Body', (0, 0, 1.0), (4, 2.5, 2), bois), boite('Lid', (0, 0, 2.5), (4.2, 2.7, 1), bois2)):
        studs.uv(ob)
    for sx in (-1, 1):
        for sy in (-1, 1):
            boite('Corner', (sx * 1.9, sy * 1.15, 1.0), (0.4, 0.4, 2.0), dore)
    boite('Band', (0, -1.27, 2.05), (4.1, 0.2, 0.2), dore)
    boite('Lock', (0, -1.4, 2.0), (0.8, 0.3, 1.0), dore)
    boite('Keyhole', (0, -1.56, 1.85), (0.2, 0.05, 0.3), fer)


def coffre_lowpoly():
    bois, bois2 = uni('Wood', '#8a5a34', 0.8), uni('WoodDark', '#6b4426', 0.8)
    dore, fer = uni('Gold', '#e8b931', 0.35, 1.0), uni('Iron', '#3a3430', 0.6)
    boite('Body', (0, 0, 1.0), (4, 2.5, 2), bois, biseau=0.05)
    arche('Lid', -2.05, 2.05, -1.3, 1.3, 1.95, 1.1, 6, bois2)
    for x in (-1.3, 1.3):
        boite('Strap', (x, 0, 1.0), (0.3, 2.6, 2.0), fer)
        arche('StrapLid', x - 0.15, x + 0.15, -1.36, 1.36, 1.95, 1.16, 6, fer)
    boite('Rim', (0, 0, 1.95), (4.15, 2.65, 0.2), dore, biseau=0.03)
    boite('Lock', (0, -1.35, 1.85), (0.7, 0.25, 0.8), dore, biseau=0.04)
    boite('Keyhole', (0, -1.49, 1.75), (0.18, 0.05, 0.28), fer)


def coffre_voxel():
    pal = {'WoodDark': '#5b3a22', 'Wood': '#8a5a34', 'WoodLight': '#a8703f', 'Gold': '#e8b931', 'GoldDark': '#b07f1a', 'Iron': '#2b2622'}
    X0, X1, Y0, Y1, H = -8, 7, -5, 4, 7
    coins, sangles = {X0, X1}, {-5, 4}
    corps, couv, serr = {}, {}, {}
    for x in range(X0, X1 + 1):
        for y in range(Y0, Y1 + 1):
            for z in range(H):
                if (x in coins and y in (Y0, Y1)) or (z == 0 and (x in coins or y in (Y0, Y1))):
                    c = 'GoldDark' if z == 0 else 'Gold'
                elif x in sangles:
                    c = 'Iron'
                elif z == H - 1:
                    c = 'GoldDark'
                elif z % 3 == 0:
                    c = 'WoodDark'
                else:
                    c = 'Wood' if (z // 3 + x // 5) % 2 == 0 else 'WoodLight'
                corps[(x, y, z)] = c
    for y in range(Y0, Y1 + 1):
        t = (y + 0.5) / 5
        h = 2 + round(3 * math.sqrt(max(0.0, 1 - t * t)))
        for x in range(X0, X1 + 1):
            for dz in range(h):
                if dz == 0:
                    c = 'Gold' if (x in coins or y in (Y0, Y1)) else 'GoldDark'
                elif x in coins:
                    c = 'Gold' if (y in (Y0, Y1) or dz == h - 1) else 'WoodDark'
                elif x in sangles:
                    c = 'Iron'
                else:
                    c = 'WoodLight' if y % 2 == 0 else 'Wood'
                couv[(x, y, H + dz)] = c
    for x in (-2, -1, 0, 1):
        for z in range(4, 9):
            serr[(x, Y0 - 1, z)] = 'Iron' if (x in (-1, 0) and z == 5) else ('GoldDark' if (x in (-2, 1) or z in (4, 8)) else 'Gold')
    voxels.construire('Body', corps, pal)
    voxels.construire('Lid', couv, pal, pivot=(0, Y1 + 1, H))
    voxels.construire('Lock', serr, pal)


def coffre_blocky():
    bois, bois2 = uni('Wood', '#a0673a', 0.35), uni('WoodDark', '#7c4a28', 0.35)
    dore, fer = uni('Gold', '#f2c230', 0.3), uni('Iron', '#2f2f35', 0.4)
    boite('Body', (0, 0, 1.0), (4, 2.5, 2), bois, biseau=0.06, segments=2, lisse=True)
    boite('Lid', (0, 0, 2.5), (4.2, 2.7, 1), bois2, biseau=0.06, segments=2, lisse=True)
    for sx in (-1, 1):
        for sy in (-1, 1):
            boite('Corner', (sx * 1.9, sy * 1.15, 1.0), (0.42, 0.42, 2.04), dore, biseau=0.05, segments=2, lisse=True)
    boite('Lock', (0, -1.4, 2.0), (0.8, 0.3, 1.0), dore, biseau=0.05, segments=2, lisse=True)
    boite('Keyhole', (0, -1.56, 1.85), (0.2, 0.05, 0.3), fer)


def coffre_cartoon():
    bois, bois2 = uni('Wood', '#c27a3f', 0.7), uni('WoodDark', '#9a5427', 0.7)
    dore, fer = uni('Gold', '#ffcf3a', 0.4), uni('Iron', '#3b2a4a', 0.5)
    boite('Body', (0, 0, 1.0), (4, 2.6, 2), bois, biseau=0.35, segments=5, lisse=True)
    lid = arche('Lid', -2.1, 2.1, -1.4, 1.4, 1.9, 1.4, 16, bois2, lisse=True)
    mo = lid.modifiers.new('Bevel', 'BEVEL')
    mo.width, mo.segments = 0.2, 4
    for x in (-1.25, 1.25):
        b = arche('StrapLid', x - 0.22, x + 0.22, -1.48, 1.48, 1.9, 1.48, 16, dore, lisse=True)
        m2 = b.modifiers.new('Bevel', 'BEVEL')
        m2.width, m2.segments = 0.08, 3
        boite('Strap', (x, 0, 1.0), (0.44, 2.75, 2.0), dore, biseau=0.15, segments=4, lisse=True)
    boite('Lock', (0, -1.45, 1.8), (1.0, 0.4, 1.1), dore, biseau=0.25, segments=5, lisse=True)
    boite('Keyhole', (0, -1.66, 1.7), (0.22, 0.05, 0.36), fer, biseau=0.06, segments=3, lisse=True)


COFFRES = {'studs': coffre_studs, 'lowpoly': coffre_lowpoly, 'voxel': coffre_voxel, 'blocky': coffre_blocky, 'cartoon': coffre_cartoon}


def rendre(chemin):
    sc = bpy.context.scene
    for moteur in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = moteur
            break
        except Exception:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 480, 360
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    try:
        sc.view_settings.view_transform = 'Standard'
    except Exception:
        pass
    sc.world = bpy.data.worlds.new('Monde')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.62, 0.66, 0.74, 1)
    bg.inputs['Strength'].default_value = 0.8
    sol = bpy.data.lights.new('Soleil', 'SUN')
    sol.energy, sol.angle = 3.2, math.radians(4)
    so = bpy.data.objects.new('Soleil', sol)
    sc.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
    cd = bpy.data.cameras.new('Cam')
    cd.lens = 50
    cam = bpy.data.objects.new('Cam', cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    pos, cible = Vector((5.0, -6.7, 4.4)), Vector((0, -0.1, 1.4))
    cam.location = pos
    cam.rotation_euler = (cible - pos).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = chemin
    bpy.ops.render.render(write_still=True)


for nom, f in COFFRES.items():
    if SEUL and nom != SEUL:
        continue
    vider()
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    f()
    rendre(os.path.join(SORTIE, nom + '.png'))
    print('VIGNETTE_OK', nom)
