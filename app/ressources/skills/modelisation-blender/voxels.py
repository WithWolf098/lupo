# Style « Voxel » de Lupo : une grille de cubes -> un maillage Blender propre.
#   import voxels
#   voxels.construire('Body', {(x, y, z): 'Wood', ...}, {'Wood': '#8a5a34', ...}, taille=0.25, pivot=None)
# - voxels : positions entières -> clé de couleur ; palette : clé -> '#rrggbb' (la clé devient le nom du matériau).
# - Ne garde que les faces visibles, soude les sommets (maillage fermé, sans trou), puis fusionne les faces plates
#   de même couleur (environ 4 à 5 fois moins de triangles).
# - pivot : origine de l'objet (charnière, axe…) en coordonnées de grille, ex. (0, 5, 7).
# - Un objet par pièce : appelle construire() une fois par pièce (corps, couvercle…).
import bpy
import bmesh
from mathutils import Matrix

FACES = [
    ((1, 0, 0), [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)]),
    ((-1, 0, 0), [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)]),
    ((0, 1, 0), [(0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)]),
    ((0, -1, 0), [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)]),
    ((0, 0, 1), [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]),
    ((0, 0, -1), [(0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)]),
]


def lineaire(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def materiau(cle, hexa):
    """Matériau à couleur unie (un par clé de palette, partagé entre les pièces)."""
    m = bpy.data.materials.get(cle)
    if m is not None:
        return m
    h = hexa.lstrip('#')
    r, g, b = (max(lineaire(int(h[i:i + 2], 16) / 255), 0.02) for i in (0, 2, 4))
    m = bpy.data.materials.new(cle)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (r, g, b, 1)
    bsdf.inputs['Roughness'].default_value = 0.8
    m.diffuse_color = (r, g, b, 1)
    return m


def construire(nom, voxels, palette, taille=0.25, pivot=None, fusion=True):
    if not voxels:
        raise ValueError('voxels.construire(%r) : aucun voxel' % nom)
    manque = sorted({c for c in voxels.values() if c not in palette})
    if manque:
        raise ValueError('voxels.construire(%r) : couleurs absentes de la palette : %s' % (nom, ', '.join(map(str, manque))))
    cles = sorted(set(voxels.values()))
    index = {c: i for i, c in enumerate(cles)}
    bm = bmesh.new()
    sommets = {}

    def sommet(p):
        v = sommets.get(p)
        if v is None:
            v = bm.verts.new((p[0] * taille, p[1] * taille, p[2] * taille))
            sommets[p] = v
        return v

    for (x, y, z), c in voxels.items():
        for (dx, dy, dz), coins in FACES:
            if (x + dx, y + dy, z + dz) in voxels:
                continue
            f = bm.faces.new([sommet((x + a, y + b, z + d)) for a, b, d in coins])
            f.material_index = index[c]
            f.smooth = False
    bm.normal_update()  # sans normales, dissolve_limit ne voit pas que les faces sont à plat
    if fusion:
        bmesh.ops.dissolve_limit(bm, angle_limit=0.001, verts=bm.verts[:], edges=bm.edges[:], delimit={'MATERIAL'})
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    for c in cles:
        me.materials.append(materiau(c, palette[c]))
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    if pivot is not None:
        p = tuple(v * taille for v in pivot)
        me.transform(Matrix.Translation((-p[0], -p[1], -p[2])))
        ob.location = p
    return ob
