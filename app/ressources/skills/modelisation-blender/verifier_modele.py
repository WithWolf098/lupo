# Contrôle d'un modèle 3D pour Roblox (skill lupo:modelisation-blender). Aussi utilisé par modeliser.py (bouton « Créer »).
#   "%BLENDER_EXE%" -b <modele.blend> --factory-startup -Y --python verifier_modele.py -- [--rendus <dossier>] [--budget 10000]
#   "%BLENDER_EXE%" -b --factory-startup -Y --python verifier_modele.py -- --entree <modele.glb|.fbx|.obj> [--rendus <dossier>]
# Affiche une ligne « VERIF_OK {json} » : triangles, taille en studs, problèmes à corriger, remarques.
# Avec --rendus : planche.png (2 × 2 : face, côté droit, trois-quarts, dessus) pour regarder le modèle. Ne sauvegarde JAMAIS le fichier.
import json
import math
import os
import re
import sys

import bmesh
import bpy
from mathutils import Vector

LIMITE_ROBLOX = 20000  # triangles par maillage : au-delà, Roblox refuse le MeshPart
BUDGET = 10000  # triangles pour tout le modèle (règle de Lupo)
TYPES = {'MESH', 'CURVE', 'SURFACE', 'META', 'FONT'}
NOM_PAR_DEFAUT = re.compile(r'^(Cube|Cylinder|Sphere|Icosphere|Plane|Cone|Torus|Circle|Grid|Suzanne|Mesh|Object|Material|Text|BezierCurve)(\.\d+)?$')


def lire_args():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'entree': None, 'rendus': None, 'budget': None}
    i = 0
    while i < len(args):
        if args[i] in ('--entree', '--rendus', '--budget') and i + 1 < len(args):
            o[args[i][2:]] = args[i + 1]
            i += 1
        i += 1
    return o


def objets_visibles(scene=None):
    scene = scene or bpy.context.scene
    return [ob for ob in scene.objects if ob.type in TYPES and ob.visible_get() and not ob.hide_render]


def mesurer(ob, deps):
    """Mesures d'un objet après ses modificateurs, en coordonnées du monde (studs)."""
    bm = bmesh.new()
    try:
        bm.from_object(ob, deps)
    except Exception:
        bm.free()
        return None
    bm.transform(ob.matrix_world)
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    m = {'nom': ob.name, 'triangles': sum(len(f.verts) - 2 for f in bm.faces)}
    if bm.verts:
        xs = [v.co for v in bm.verts]
        m['mini'] = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
        m['maxi'] = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    m['faces_nulles'] = sum(1 for f in bm.faces if f.calc_area() < 1e-8)
    m['sommets_isoles'] = sum(1 for v in bm.verts if not v.link_faces)
    try:
        m['doublons'] = len(bmesh.ops.find_doubles(bm, verts=bm.verts, dist=0.0001)['targetmap'])
    except Exception:
        m['doublons'] = 0
    # Trous comptés sur une copie soudée : un GLB / FBX importé dédouble les sommets à chaque arête vive
    # (ombrage plat, changement de matériau) sans qu'il y ait de vrai trou.
    if m['doublons']:
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0001)
        bm.verts.ensure_lookup_table()
        bm.verts.index_update()
    ouvertes = multiples = 0
    for e in bm.edges:
        k = len(e.link_faces)
        if k == 1:
            ouvertes += 1
        elif k > 2:
            multiples += 1
    m['aretes_ouvertes'] = ouvertes
    m['aretes_multiples'] = multiples
    # Morceaux séparés (îlots de faces).
    vus = set()
    morceaux = 0
    for v in bm.verts:
        if v.index in vus or not v.link_faces:
            continue
        morceaux += 1
        pile = [v]
        vus.add(v.index)
        while pile:
            u = pile.pop()
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in vus:
                    vus.add(w.index)
                    pile.append(w)
    m['morceaux'] = morceaux
    # Volume signé (seulement pour un maillage fermé) : négatif = normales tournées vers l'intérieur.
    if bm.faces and ouvertes == 0 and multiples == 0:
        vol = 0.0
        for f in bm.faces:
            p = [v.co for v in f.verts]
            for i in range(1, len(p) - 1):
                vol += p[0].dot(p[i].cross(p[i + 1])) / 6.0
        m['volume'] = vol
    bm.free()
    return m


def boites_se_touchent(a, b, marge):
    return all(a['mini'][i] - marge <= b['maxi'][i] and b['mini'][i] - marge <= a['maxi'][i] for i in range(3))


def verifier(objets=None, budget=BUDGET):
    """Contrôle les objets visibles. Renvoie un dict : problemes (à corriger), remarques (à juger), mesures."""
    objets = objets if objets is not None else objets_visibles()
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    mes = [m for m in (mesurer(ob, deps) for ob in objets) if m and 'mini' in m]
    problemes, remarques = [], []
    if not mes:
        return {'objets': 0, 'triangles': 0, 'taille': [0, 0, 0], 'problemes': ['aucun objet visible avec des faces'], 'remarques': []}

    total = sum(m['triangles'] for m in mes)
    mini = Vector((min(m['mini'].x for m in mes), min(m['mini'].y for m in mes), min(m['mini'].z for m in mes)))
    maxi = Vector((max(m['maxi'].x for m in mes), max(m['maxi'].y for m in mes), max(m['maxi'].z for m in mes)))
    taille = maxi - mini
    grand = max(max(taille), 1e-6)

    trop = [m for m in mes if m['triangles'] > LIMITE_ROBLOX]
    if trop:
        problemes.append('trop de triangles pour Roblox (plus de %d par maillage) : %s' % (LIMITE_ROBLOX, ', '.join('%s (%d)' % (m['nom'], m['triangles']) for m in trop[:3])))
    if total > budget:
        gros = sorted(mes, key=lambda m: -m['triangles'])[:3]
        problemes.append('budget dépassé : %d triangles pour %d prévus (les plus lourds : %s)' % (total, budget, ', '.join('%s %d' % (m['nom'], m['triangles']) for m in gros)))

    # Sol et centrage : le modèle est posé sur z = 0 et centré en x / y.
    if mini.z < -0.05:
        problemes.append('le modèle descend sous le sol de %.2f studs (bas à z = %.2f, il doit être à 0)' % (-mini.z, mini.z))
    elif mini.z > 0.05:
        problemes.append('le modèle flotte à %.2f studs au-dessus du sol (bas à z = %.2f, il doit être à 0)' % (mini.z, mini.z))
    centre = (mini + maxi) / 2
    if max(abs(centre.x), abs(centre.y)) > max(0.1, 0.1 * grand):
        remarques.append('modèle pas centré en x / y (centre à %.2f, %.2f)' % (centre.x, centre.y))
    if grand < 0.3 or grand > 500:
        remarques.append('échelle étonnante : %.2f studs au plus grand (un personnage Roblox fait environ 5 studs)' % grand)

    # Pièces qui flottent : ni posées au sol, ni reliées (même de loin) à une pièce qui touche le sol.
    if len(mes) > 1:
        marge = 0.02 + 0.005 * grand
        relies = {i for i, m in enumerate(mes) if m['mini'].z <= mini.z + marge}
        pile = list(relies)
        while pile:
            a = mes[pile.pop()]
            for j, b in enumerate(mes):
                if j not in relies and boites_se_touchent(a, b, marge):
                    relies.add(j)
                    pile.append(j)
        seules = [mes[i]['nom'] for i in range(len(mes)) if i not in relies]
        if seules:
            problemes.append('pièces qui flottent (ne touchent rien) : %s ; enfonce-les un peu dans la pièce qui les porte (sauf effet voulu : halo, étincelle)' % ', '.join(seules[:6]))

    for m in mes:
        d = m['maxi'] - m['mini']
        plat = min(d) < 0.02 * max(max(d), 1e-6)
        if m.get('volume', 0) < 0:
            problemes.append('%s : normales tournées vers l\'intérieur (le maillage paraîtra creux ou invisible dans Roblox) : recalcule-les vers l\'extérieur' % m['nom'])
        if m['aretes_ouvertes'] and not plat:
            problemes.append('%s : %d arêtes ouvertes (trou : on voit à travers par derrière dans Roblox) ; bouche-le ou utilise Solidify' % (m['nom'], m['aretes_ouvertes']))
        if m['aretes_multiples']:
            remarques.append('%s : %d arêtes partagées par plus de 2 faces (faces en double ou pièces collées)' % (m['nom'], m['aretes_multiples']))
        if m['doublons']:
            remarques.append('%s : %d sommets en double (fusionner par distance 0,0001)' % (m['nom'], m['doublons']))
        if m['faces_nulles']:
            remarques.append('%s : %d faces de surface nulle' % (m['nom'], m['faces_nulles']))
        if m['sommets_isoles']:
            remarques.append('%s : %d sommets ou arêtes sans face (inutiles)' % (m['nom'], m['sommets_isoles']))

    for ob in objets:
        if any(s < 0 for s in ob.scale):
            problemes.append('%s : échelle négative (retourne les normales à l\'export) : applique l\'échelle' % ob.name)
    defaut = [ob.name for ob in objets if NOM_PAR_DEFAUT.match(ob.name)]
    if defaut:
        remarques.append('noms par défaut (à renommer en anglais, ils deviennent les pièces dans Roblox) : %s' % ', '.join(defaut[:6]))
    sans_mat = [ob.name for ob in objets if ob.type == 'MESH' and not any(s.material for s in ob.material_slots)]
    if sans_mat:
        remarques.append('sans matériau (gris dans Roblox) : %s' % ', '.join(sans_mat[:6]))
    mats = {s.material.name for ob in objets for s in ob.material_slots if s.material}
    if len(mats) > 8:
        remarques.append('%d matériaux (8 au plus conseillés : regroupe les couleurs proches)' % len(mats))

    return {
        'objets': len(mes),
        'triangles': total,
        'taille': [round(v, 2) for v in taille],
        'problemes': problemes,
        'remarques': remarques,
        'pieces': [{'nom': m['nom'], 'triangles': m['triangles']} for m in sorted(mes, key=lambda m: -m['triangles'])[:12]],
    }


# ---------- Planche de rendus (face, côté, trois-quarts, dessus) ----------

VUES = [('face', Vector((0, -1, 0))), ('cote', Vector((1, 0, 0))), ('trois_quarts', Vector((0.75, -1.0, 0.6))), ('dessus', Vector((0, -0.0001, 1)))]


def couleur_de_base(m):
    if not m.node_tree:
        return None
    for n in m.node_tree.nodes:
        if n.bl_idname == 'ShaderNodeBsdfPrincipled':
            c = n.inputs.get('Base Color')
            if c is not None and not c.is_linked:
                return tuple(c.default_value)
    return None


def a_des_textures(objets):
    for ob in objets:
        for s in ob.material_slots:
            m = s.material
            if m and m.node_tree and any(n.bl_idname == 'ShaderNodeTexImage' and n.image for n in m.node_tree.nodes):
                return True
    return False


def rendre_planche(objets, dossier, cote=448):
    import numpy as np

    os.makedirs(dossier, exist_ok=True)
    scene = bpy.context.scene
    mes = [(ob, [ob.matrix_world @ Vector(c) for c in ob.bound_box]) for ob in objets]
    coins = [p for _, ps in mes for p in ps]
    mini = Vector((min(p.x for p in coins), min(p.y for p in coins), min(p.z for p in coins)))
    maxi = Vector((max(p.x for p in coins), max(p.y for p in coins), max(p.z for p in coins)))
    centre = (mini + maxi) / 2
    rayon = max((maxi - mini).length / 2, 0.05)

    for ob in scene.objects:
        if ob.type in TYPES:
            ob.hide_render = ob not in objets
    for m in bpy.data.materials:  # le moteur Workbench lit la couleur d'affichage, pas le Principled
        c = couleur_de_base(m)
        if c:
            m.diffuse_color = c

    cam_data = bpy.data.cameras.new('VerifCam')
    cam_data.type = 'ORTHO'
    cam = bpy.data.objects.new('VerifCam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    r = scene.render
    r.engine = 'BLENDER_WORKBENCH'
    r.resolution_x = r.resolution_y = cote
    r.resolution_percentage = 100
    r.film_transparent = False
    r.use_compositing = False
    r.use_sequencer = False
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGB'
    sh = scene.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'TEXTURE' if a_des_textures(objets) else 'MATERIAL'
    sh.show_backface_culling = True  # un trou ou des normales inversées se voient
    sh.show_object_outline = True
    if scene.world is None:  # le rendu Workbench prend la couleur du monde comme fond
        scene.world = bpy.data.worlds.new('VerifMonde')
    scene.world.color = (0.42, 0.42, 0.45)
    try:
        scene.view_settings.view_transform = 'Standard'
        scene.view_settings.look = 'None'
    except Exception:
        pass

    images = []
    for nom, d in VUES:
        d = d.normalized()
        avant = -d
        droite = avant.cross(Vector((0, 0, 1)))
        droite = droite.normalized() if droite.length > 1e-6 else Vector((1, 0, 0))
        haut = droite.cross(avant).normalized()
        large = max(max(abs((p - centre).dot(droite)), abs((p - centre).dot(haut))) for p in coins)
        cam_data.ortho_scale = max(large * 2 * 1.1, 0.1)
        cam.location = centre + d * rayon * 4
        cam.rotation_euler = avant.to_track_quat('-Z', 'Y').to_euler()
        cam_data.clip_start = 0.01
        cam_data.clip_end = rayon * 10
        chemin = os.path.join(dossier, 'vue_%s.png' % nom)
        r.filepath = chemin
        bpy.ops.render.render(write_still=True)
        images.append(chemin)

    # Assemblage 2 × 2 : face | côté / trois-quarts | dessus.
    tuiles = []
    for chemin in images:
        im = bpy.data.images.load(chemin)
        px = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        tuiles.append(px.reshape(im.size[1], im.size[0], 4))
        bpy.data.images.remove(im)
    # Les pixels de Blender partent du bas de l'image : la rangée du bas (trois-quarts, dessus) vient en premier.
    rangee_bas = np.concatenate([tuiles[2], tuiles[3]], axis=1)
    rangee_haut = np.concatenate([tuiles[0], tuiles[1]], axis=1)
    planche = np.concatenate([rangee_bas, rangee_haut], axis=0)
    planche[cote - 1:cote + 1, :, :3] = 0.1
    planche[:, cote - 1:cote + 1, :3] = 0.1
    img = bpy.data.images.new('VerifPlanche', planche.shape[1], planche.shape[0])
    img.pixels.foreach_set(planche.ravel())
    sortie = os.path.join(dossier, 'planche.png')
    img.filepath_raw = sortie
    img.file_format = 'PNG'
    img.save()
    return {'planche': sortie, 'vues': images, 'ordre': 'en haut : face (depuis -Y), côté droit (depuis +X) ; en bas : trois-quarts, dessus'}


def importer(fichier):
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    ext = os.path.splitext(fichier)[1].lower()
    if ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=fichier)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=fichier)
    elif ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=fichier)
    else:
        raise RuntimeError('format non pris en charge : ' + ext)


def principal():
    o = lire_args()
    if o['entree']:
        importer(o['entree'])
    objets = objets_visibles()
    if not objets:
        raise RuntimeError('aucun objet visible dans le fichier')
    res = verifier(objets, int(o['budget']) if o['budget'] else BUDGET)
    if o['rendus']:
        try:
            res['rendus'] = rendre_planche(objets, os.path.abspath(o['rendus']))
        except Exception as e:
            res['rendus'] = {'erreur': str(e)}
    print('VERIF_OK ' + json.dumps(res, ensure_ascii=False))
    sys.stdout.flush()


if __name__ == '__main__':
    try:
        principal()
    except Exception as e:
        print('VERIF_ERREUR ' + str(e))
        sys.stdout.flush()
        sys.exit(1)
