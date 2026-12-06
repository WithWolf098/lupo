# Export vers Roblox — lancé par Lupo avec Blender sans fenêtre.
#   blender -b [fichier.blend] --factory-startup -Y --python export_roblox.py -- --sortie <fichier.fbx> [--entree <fichier>] [--scene <nom>]
# Exporte les objets visibles en FBX réglé pour Roblox (1 unité Blender = 1 stud, Y en haut, textures incluses).
# Les « fonds » (sol plat bien plus grand que le modèle) ne sont pas exportés. Ne sauvegarde JAMAIS le fichier ouvert.
import bpy
import json
import math
import os
import sys
from mathutils import Matrix, Vector

LIMITE_TRIANGLES = 20000  # par maillage, limite de Roblox


def lire_args():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'sortie': None, 'entree': None, 'scene': None, 'reglages': None}
    i = 0
    while i < len(args):
        if args[i] in ('--sortie', '--entree', '--scene', '--reglages') and i + 1 < len(args):
            o[args[i][2:]] = args[i + 1]
            i += 1
        i += 1
    return o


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
        raise RuntimeError('Format non pris en charge : ' + ext)


def choisir_scene(nom):
    if not nom or nom not in bpy.data.scenes or bpy.context.scene.name == nom:
        return
    garder = bpy.data.scenes[nom]
    for sc in list(bpy.data.scenes):
        if sc != garder:
            bpy.data.scenes.remove(sc)


TYPES_VISIBLES = {'MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'CURVES'}


def boite(objets):
    mini = Vector((math.inf,) * 3)
    maxi = Vector((-math.inf,) * 3)
    for ob in objets:
        for c in ob.bound_box:
            p = ob.matrix_world @ Vector(c)
            mini = Vector(map(min, mini, p))
            maxi = Vector(map(max, maxi, p))
    return mini, maxi


def sans_fonds(objets):
    """Même règle que l'aperçu : un objet plat plus de 3 fois plus grand que le modèle est un décor."""
    def dims(ob):
        mini, maxi = boite([ob])
        return maxi - mini
    plats, solides = [], []
    for ob in objets:
        d = dims(ob)
        (plats if min(d) < 0.02 * max(max(d), 1e-6) else solides).append(ob)
    if not solides:
        return objets, []
    mini, maxi = boite(solides)
    diag = (maxi - mini).length
    gardes = solides + [ob for ob in plats if dims(ob).length <= 3 * diag]
    return gardes, [ob for ob in plats if ob not in gardes]


def triangles(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    try:
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
    except Exception:
        return 0
    if not me:
        return 0
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    ev.to_mesh_clear()
    return n


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cuisson import analyser, cuire_materiaux, regler_lumiere, sortie_active, source


# ---------- Réglages faits dans l'aperçu 3D de Lupo (taille, couleurs, pièces masquées, positions) ----------
# Ils sont exprimés dans les axes glTF de l'aperçu (Y en haut) : glTF (x, y, z) = Blender (x, z, -y).
A_GLTF = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender → glTF


def lineaire(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rotation_gltf(r):
    """Même rotation que three.js (Euler « XYZ » en degrés = Rx · Ry · Rz), convertie dans les axes de Blender."""
    rx, ry, rz = (math.radians(v) for v in r)
    rg = Matrix.Rotation(rx, 3, 'X') @ Matrix.Rotation(ry, 3, 'Y') @ Matrix.Rotation(rz, 3, 'Z')
    return (A_GLTF.transposed() @ rg @ A_GLTF).to_quaternion()


def decaler(ob, d):
    p = d.get('p') or [0, 0, 0]
    r = d.get('r') or [0, 0, 0]
    s = d.get('s') or [1, 1, 1]
    loc, rot, sca = ob.matrix_local.decompose()
    loc = loc + Vector((p[0], -p[2], p[1]))
    rot = rot @ rotation_gltf(r)
    sca = Vector((sca.x * s[0], sca.y * s[2], sca.z * s[1]))
    ob.matrix_local = Matrix.LocRotScale(loc, rot, sca)


def teinter(m, hexa):
    """Couleur choisie dans l'aperçu : couleur de base si elle est unie, sinon multipliée (comme three.js)."""
    rgb = tuple(lineaire(int(hexa[i:i + 2], 16) / 255) for i in (1, 3, 5))
    nt = getattr(m, 'node_tree', None)
    if not nt:
        m.diffuse_color = (*rgb, 1.0)
        return True
    sortie = sortie_active(nt)
    if not sortie or not sortie.inputs['Surface'].is_linked:
        return False
    n = sortie.inputs['Surface'].links[0].from_node
    if n.bl_idname == 'ShaderNodeMixShader':  # transparence : le shader « opaque » du mélange
        autres = [source(n.inputs[i]) for i in (1, 2)]
        autres = [s.node for s in autres if s and s.node.bl_idname != 'ShaderNodeBsdfTransparent']
        if autres:
            n = autres[0]
    entree = {'ShaderNodeBsdfPrincipled': 'Base Color', 'ShaderNodeEmission': 'Color', 'ShaderNodeBsdfDiffuse': 'Color'}.get(n.bl_idname)
    if not entree:
        return False
    c = n.inputs[entree]
    s = source(c)
    if s is None:
        c.default_value = (*rgb, 1.0)
        return True
    if s.node.bl_idname == 'ShaderNodeRGB':
        s.node.outputs[0].default_value = (*rgb, 1.0)
        return True
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    fac = next(x for x in mix.inputs if x.name == 'Factor' and x.type == 'VALUE')
    a = next(x for x in mix.inputs if x.name == 'A' and x.type == 'RGBA')
    b = next(x for x in mix.inputs if x.name == 'B' and x.type == 'RGBA')
    res = next(x for x in mix.outputs if x.type == 'RGBA')
    fac.default_value = 1.0
    b.default_value = (*rgb, 1.0)
    nt.links.new(s, a)
    nt.links.new(res, c)
    return True


def profondeur_os(pb):
    n = 0
    while pb.parent:
        pb = pb.parent
        n += 1
    return n


def appliquer_pose_repos(scene, arm, avert):
    """La pose devient la pose de repos (comme « Appliquer la pose comme repos » de Blender) : les maillages déformés
    sont figés dans la nouvelle pose, puis les os prennent cette pose comme repos."""
    peaux = [o for o in scene.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == arm for m in o.modifiers)]
    bloquees = [o.name for o in peaux if o.data.shape_keys]
    if bloquees:
        avert.append('os non appliqués : maillage avec des formes (shape keys) : ' + ', '.join(bloquees))
        return False
    for ob in peaux:
        ob.data = ob.data.copy()  # maillage peut-être partagé
        for i, mod in enumerate(list(ob.modifiers)):
            if mod.type != 'ARMATURE' or mod.object != arm:
                continue
            nom, groupes, volume = mod.name, mod.use_vertex_groups, mod.use_deform_preserve_volume
            with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
                bpy.ops.object.modifier_apply(modifier=nom)
            neuf = ob.modifiers.new(nom, 'ARMATURE')
            neuf.object = arm
            neuf.use_vertex_groups = groupes
            neuf.use_deform_preserve_volume = volume
            with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
                bpy.ops.object.modifier_move_to_index(modifier=neuf.name, index=i)
    cache = arm.hide_get()
    arm.hide_set(False)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(object=arm, active_object=arm, selected_objects=[arm]):
        bpy.ops.object.mode_set(mode='POSE')
        bpy.ops.pose.armature_apply(selected=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    arm.hide_set(cache)
    return True


def poser_os(scene, os_monde, avert):
    """Os décalés dans l'aperçu : la matrice reçue est le déplacement dans la scène (axes glTF) entre l'ancienne et la
    nouvelle pose de repos de l'os ; on la convertit en axes Blender et on l'applique à l'os, parents d'abord."""
    a4 = A_GLTF.to_4x4()
    par_arm = {}
    for nom, el in os_monde.items():
        arm = next((o for o in scene.objects if o.type == 'ARMATURE' and nom in o.pose.bones), None)
        if not arm:
            avert.append('os introuvable : ' + nom)
            continue
        par_arm.setdefault(arm, []).append((nom, el))
    for arm, liste in par_arm.items():
        ad = arm.animation_data
        sauve = None
        if ad:  # l'animation reposerait les os à chaque mise à jour
            sauve = (ad.action, [(t, t.mute) for t in ad.nla_tracks])
            ad.action = None
            for t in ad.nla_tracks:
                t.mute = True
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix()
        bpy.context.view_layer.update()
        mw = arm.matrix_world.copy()
        mwi = mw.inverted()
        anciens = {pb.name: mw @ pb.matrix for pb in arm.pose.bones}
        for nom, el in sorted(liste, key=lambda x: profondeur_os(arm.pose.bones[x[0]])):
            dg = Matrix((el[0:4], el[4:8], el[8:12], el[12:16])).transposed()  # three.js : colonnes d'abord
            db = a4.transposed() @ dg @ a4
            arm.pose.bones[nom].matrix = mwi @ db @ anciens[nom]
            bpy.context.view_layer.update()
        appliquer_pose_repos(scene, arm, avert)
        if sauve:
            ad.action = sauve[0]
            for t, m in sauve[1]:
                t.mute = m
    bpy.context.view_layer.update()


def appliquer_reglages(scene, chemin):
    with open(chemin, encoding='utf-8') as f:
        r = json.load(f)
    avert = []
    objets = {ob.name: ob for ob in scene.objects}
    for nom in r.get('caches') or []:
        ob = objets.get(nom)
        if not ob:
            avert.append('pièce masquée introuvable : ' + nom)
            continue
        for x in [ob] + list(ob.children_recursive):
            x.hide_set(True)
    # matrix_local est relative au parent : l'ordre des pièces ne compte pas.
    decalages = r.get('decalages') or {}
    os_monde = r.get('osMonde') or {}
    tous_os = {b.name for o in scene.objects if o.type == 'ARMATURE' for b in o.data.bones}
    for nom, d in decalages.items():
        if nom in os_monde:
            continue  # os : plus bas
        if nom in objets:
            decaler(objets[nom], d)
        elif nom in tous_os:
            avert.append('os « %s » : rouvre le modèle dans Lupo pour recalculer son déplacement' % nom)
        else:
            avert.append('pièce déplacée introuvable : ' + nom)
    if os_monde:
        poser_os(scene, os_monde, avert)
    for nom, hexa in (r.get('couleurs') or {}).items():
        m = bpy.data.materials.get(nom)
        if not m:
            avert.append('matériau introuvable : ' + nom)
        elif analyser(m)[0] == 'cuire' or not teinter(m, hexa):
            # Shader cartoon ou spécial : la couleur est multipliée au moment de la cuisson en texture.
            m['lupo_teinte'] = [lineaire(int(hexa[i:i + 2], 16) / 255) for i in (1, 3, 5)]
    k = r.get('taille') or 1
    if k != 1:
        echelle = Matrix.Scale(k, 4)
        for ob in scene.objects:
            if ob.parent is None:
                ob.matrix_world = echelle @ ob.matrix_world
    bpy.context.view_layer.update()
    return avert



def principal():
    o = lire_args()
    if not o['sortie']:
        raise RuntimeError('--sortie manquant')
    if o['entree']:
        importer(o['entree'])
    choisir_scene(o['scene'])
    scene = bpy.context.scene
    avert_reglages = appliquer_reglages(scene, o['reglages']) if o['reglages'] else []

    visibles = [ob for ob in scene.objects if ob.type in TYPES_VISIBLES and ob.visible_get()]
    if not visibles:
        raise RuntimeError('aucun objet visible à exporter')
    gardes, exclus = sans_fonds(visibles)

    tris = {ob.name: triangles(ob) for ob in gardes}
    trop = [n for n, t in tris.items() if t > LIMITE_TRIANGLES]
    if trop:
        raise RuntimeError('trop de triangles pour Roblox (plus de %d par objet) : %s' % (LIMITE_TRIANGLES, ', '.join('%s (%d)' % (n, tris[n]) for n in trop[:3])))

    sortie = os.path.abspath(o['sortie'])
    dossier_textures = os.path.splitext(sortie)[0] + '_textures'
    regler_lumiere(scene)
    cuits, avertissements = cuire_materiaux(gardes, dossier_textures, scene)

    # Les armatures qui animent les objets gardés partent avec eux.
    armatures = {m.object for ob in gardes for m in getattr(ob, 'modifiers', []) if m.type == 'ARMATURE' and m.object}
    for ob in scene.objects:
        ob.select_set(False)
    for ob in list(gardes) + list(armatures):
        ob.select_set(True)
    bpy.context.view_layer.objects.active = gardes[0]

    os.makedirs(os.path.dirname(os.path.abspath(o['sortie'])), exist_ok=True)
    bpy.ops.export_scene.fbx(
        filepath=o['sortie'],
        use_selection=True,
        object_types={'MESH', 'OTHER', 'ARMATURE'},
        apply_scale_options='FBX_SCALE_ALL',  # 1 unité Blender = 1 stud (pas de ×100)
        axis_forward='-Z',
        axis_up='Y',
        use_mesh_modifiers=True,
        mesh_smooth_type='FACE',
        path_mode='COPY',
        embed_textures=True,
        bake_anim=bool(armatures),
    )
    mini, maxi = boite(gardes)
    infos = {
        'objets': len(gardes),
        'exclus': [ob.name for ob in exclus],
        'triangles': sum(tris.values()),
        'taille': [round(v, 3) for v in (maxi - mini)],
        'cuits': cuits,
        'avertissements': avert_reglages + avertissements,
    }
    print('EXPORT_OK', json.dumps(infos, ensure_ascii=False))


try:
    principal()
except Exception as e:
    print('EXPORT_ERREUR', e)
    sys.exit(1)
