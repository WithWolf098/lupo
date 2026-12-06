# Style « Studs » de Lupo : plots carrés à coins arrondis en relief, 1 plot = 1 stud.
#   import studs
#   bois = studs.materiau('Wood', '#8a5a34')   # tuile teintée + relief (normal map) ; à mettre sur les grandes faces
#   dore = studs.lisse('Gold', '#e8b931')      # couleur unie sans plots : petites pièces (moins de 1 stud), détails
#   ob.data.materials.append(bois)
#   studs.uv(ob)                               # APRÈS avoir placé / mis à l'échelle l'objet : 1 tuile = 1 stud
# Chaque couleur a sa propre image déjà teintée, branchée directement sur Base Color : l'export de Lupo la
# transmet telle quelle (un mélange couleur × image serait cuit en texture et perdrait le relief).
# Les images sont emballées dans le .blend (pack) et exportées avec le modèle.
import bpy
import bmesh
import numpy as np

N = 128  # pixels par tuile
_normal = None


def lineaire(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _relief():
    """Hauteur, normale (OpenGL, y vers le haut) et occlusion de la rainure d'une tuile."""
    t = (np.arange(N) + 0.5) / N - 0.5
    x, y = np.meshgrid(t, t)  # les pixels de Blender partent du bas : y vers le haut
    demi, rayon, biseau = 0.34, 0.10, 0.05
    qx, qy = np.abs(x) - demi + rayon, np.abs(y) - demi + rayon
    d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rayon
    s = np.clip(-d / biseau, 0, 1)
    h = s * s * (3 - 2 * s)
    gy, gx = np.gradient(h * 0.06, 1.0 / N)  # relief de 0,06 stud
    n = np.dstack([-gx, -gy, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    rainure = np.exp(-((d + 0.004) / 0.03) ** 2) * (d > -0.03)
    return n, rainure


def _image(nom, px, non_couleur):
    im = bpy.data.images.get(nom)
    if im is None:
        im = bpy.data.images.new(nom, N, N, alpha=False)
    if non_couleur:
        im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(px.astype(np.float32).ravel())
    im.pack()
    return im


def _image_normale():
    global _normal
    if _normal is not None and _normal.name in bpy.data.images:
        return _normal
    n, _ = _relief()
    px = np.dstack([n * 0.5 + 0.5, np.ones((N, N))])
    _normal = _image('StudsNormal', px, True)
    return _normal


def _couleur(hexa):
    h = hexa.lstrip('#')
    return [max(lineaire(int(h[i:i + 2], 16) / 255), 0.02) for i in (0, 2, 4)]


def materiau(nom, hexa, rugosite=0.55):
    """Matériau à plots : image de la couleur (rainure plus sombre, petit éclairage cuit pour rester lisible
    même sans relief) + normal map du plot."""
    m = bpy.data.materials.get(nom)
    if m is not None:
        return m
    n, rainure = _relief()
    lumiere = np.clip(-n[..., 0] * 0.5 + n[..., 1] * 0.5, -1, 1)  # éclairé d'en haut à gauche
    teinte = np.clip(1.0 - 0.14 * rainure + 0.10 * lumiere, 0, 1)
    c = _couleur(hexa)
    srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 0), 1 / 2.4) - 0.055)
    px = np.dstack([srgb(teinte * c[0]), srgb(teinte * c[1]), srgb(teinte * c[2]), np.ones((N, N))])
    im = _image('Studs_' + nom, px, False)
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rugosite
    tc = nt.nodes.new('ShaderNodeTexImage')
    tc.image = im
    tc.location = (-500, 250)
    tn = nt.nodes.new('ShaderNodeTexImage')
    tn.image = _image_normale()
    tn.location = (-500, -100)
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.location = (-200, -100)
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    m.diffuse_color = (c[0], c[1], c[2], 1)
    return m


def lisse(nom, hexa, metal=0.0, rugosite=0.45):
    """Matériau à couleur unie, sans plots (petites pièces, détails, métal)."""
    m = bpy.data.materials.get(nom)
    if m is not None:
        return m
    c = _couleur(hexa)
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (c[0], c[1], c[2], 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rugosite
    m.diffuse_color = (c[0], c[1], c[2], 1)
    return m


def uv(ob, echelle=1.0):
    """UV « 1 tuile = 1 stud » par projection de chaque face sur son axe principal, en coordonnées du monde.
    À appeler après avoir placé et mis à l'échelle l'objet (les modificateurs ne sont pas pris en compte)."""
    bpy.context.view_layer.update()
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    couche = bm.loops.layers.uv.active or bm.loops.layers.uv.new('UVMap')
    mw = ob.matrix_world
    rot = mw.to_3x3()
    for f in bm.faces:
        nrm = rot @ f.normal
        ax = max(range(3), key=lambda i: abs(nrm[i]))
        a, b = [i for i in range(3) if i != ax]
        for lp in f.loops:
            p = mw @ lp.vert.co
            lp[couche].uv = (p[a] / echelle, p[b] / echelle)
    bm.to_mesh(me)
    bm.free()
    return ob
