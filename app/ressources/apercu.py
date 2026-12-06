# Aperçu 3D — lancé par Logiciel Roblox avec Blender sans fenêtre.
#   blender -b [fichier.blend] --factory-startup -Y --python apercu.py -- --sortie <dossier> [--entree <fichier>] [--scene <nom>] [--sans-rendu]
# Produit dans <dossier> : modele.glb (vue 3D), miniature.png (rendu), infos.json.
# Ne sauvegarde JAMAIS le fichier ouvert.
import bpy
import json
import math
import os
import sys
import time
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
debut = time.time()


def lire_args():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'sortie': None, 'entree': None, 'scene': None, 'rendu': True}
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--sans-rendu':
            o['rendu'] = False
        elif a in ('--sortie', '--entree', '--scene') and i + 1 < len(args):
            o[a[2:]] = args[i + 1]
            i += 1
        i += 1
    return o


def importer(fichier):
    """Fichier autre que .blend : scène vide puis import selon l'extension."""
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
    """En mode sans fenêtre, on ne peut pas changer de scène active : on retire les autres (rien n'est sauvegardé)."""
    if not nom or nom not in bpy.data.scenes or bpy.context.scene.name == nom:
        return
    garder = bpy.data.scenes[nom]
    for sc in list(bpy.data.scenes):
        if sc != garder:
            bpy.data.scenes.remove(sc)


TYPES_VISIBLES = {'MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'CURVES'}


def objets_visibles(scene):
    return [ob for ob in scene.objects if ob.type in TYPES_VISIBLES and ob.visible_get()]


def boite(objets):
    """Boîte englobante dans le monde (coins des bound_box)."""
    mini = Vector((math.inf,) * 3)
    maxi = Vector((-math.inf,) * 3)
    for ob in objets:
        for c in ob.bound_box:
            p = ob.matrix_world @ Vector(c)
            mini = Vector(map(min, mini, p))
            maxi = Vector(map(max, maxi, p))
    if mini.x == math.inf:
        return Vector((-1, -1, 0)), Vector((1, 1, 2))
    return mini, maxi


def objets_cadres(objets):
    """Objets à cadrer : sans les « fonds » (sol ou décor plat bien plus grand que le modèle)."""
    def dims(ob):
        mini, maxi = boite([ob])
        return maxi - mini
    plats, solides = [], []
    for ob in objets:
        d = dims(ob)
        (plats if min(d) < 0.02 * max(max(d), 1e-6) else solides).append(ob)
    if not solides:
        return objets
    mini, maxi = boite(solides)
    diag = (maxi - mini).length
    return solides + [ob for ob in plats if dims(ob).length <= 3 * diag]


def compter_triangles(objets):
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for ob in objets:
        try:
            ev = ob.evaluated_get(dg)
            me = ev.to_mesh()
        except Exception:
            continue
        if me:
            me.calc_loop_triangles()
            total += len(me.loop_triangles)
            ev.to_mesh_clear()
    return total


def couleur_fixe(socket):
    """Couleur représentative d'une entrée branchée sur un montage que le glTF ne sait pas exporter
    (rampe de couleurs d'un shader cartoon, nœud RGB…). None = laisser tel quel (texture image…)."""
    n = socket.links[0].from_node
    if n.bl_idname == 'ShaderNodeValToRGB':
        return tuple(n.color_ramp.evaluate(0.65))
    if n.bl_idname == 'ShaderNodeRGB':
        return tuple(n.outputs[0].default_value)
    return None


def aplatir_couleurs(nt):
    """Shaders cartoon (Émission ← rampe ← Shader vers RVB…) : on remplace la chaîne par sa couleur principale."""
    entrees = {'ShaderNodeEmission': ['Color'], 'ShaderNodeBsdfPrincipled': ['Base Color', 'Emission Color'], 'ShaderNodeBsdfDiffuse': ['Color']}
    for n in nt.nodes:
        for nom in entrees.get(n.bl_idname, []):
            s = n.inputs.get(nom)
            if not s or not s.links:
                continue
            c = couleur_fixe(s)
            if c is not None:
                nt.links.remove(s.links[0])
                s.default_value = c


def adapter_materiaux():
    """Le glTF ne connaît pas « Mix(Transparent, Émission) » (auras, effets cartoon) : on le remplace par un
    Principled émissif avec la même opacité, pour que la vue 3D garde la transparence. Rien n'est sauvegardé."""
    for m in bpy.data.materials:
        nt = m.node_tree
        if not nt:
            continue
        aplatir_couleurs(nt)
        sorties =[n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial']
        sortie = next((n for n in sorties if n.is_active_output), sorties[0] if sorties else None)
        if not sortie or not sortie.inputs['Surface'].links:
            continue
        mix = sortie.inputs['Surface'].links[0].from_node
        if mix.bl_idname != 'ShaderNodeMixShader' or mix.inputs[0].links:
            continue
        fac = mix.inputs[0].default_value
        n1 = mix.inputs[1].links[0].from_node if mix.inputs[1].links else None
        n2 = mix.inputs[2].links[0].from_node if mix.inputs[2].links else None
        if n1 and n1.bl_idname == 'ShaderNodeBsdfTransparent':
            autre, opacite = n2, fac
        elif n2 and n2.bl_idname == 'ShaderNodeBsdfTransparent':
            autre, opacite = n1, 1 - fac
        else:
            continue
        if autre is None:
            continue
        if autre.bl_idname == 'ShaderNodeBsdfPrincipled':
            autre.inputs['Alpha'].default_value = opacite
            nt.links.new(autre.outputs[0], sortie.inputs['Surface'])
        elif autre.bl_idname == 'ShaderNodeEmission':
            p = nt.nodes.new('ShaderNodeBsdfPrincipled')
            p.inputs['Base Color'].default_value = (0, 0, 0, 1)
            couleur = autre.inputs['Color']
            if couleur.links:
                nt.links.new(couleur.links[0].from_socket, p.inputs['Emission Color'])
            else:
                p.inputs['Emission Color'].default_value = couleur.default_value
            p.inputs['Emission Strength'].default_value = autre.inputs['Strength'].default_value
            p.inputs['Alpha'].default_value = opacite
            nt.links.new(p.outputs[0], sortie.inputs['Surface'])
        else:
            continue
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            try:
                m.blend_method = 'BLEND'
            except Exception:
                pass


def exporter_glb(chemin):
    # export_extras : le vrai nom des matériaux cuits (« lupo_nom ») arrive dans three.js (userData).
    base = dict(filepath=chemin, export_format='GLB', use_visible=True, export_apply=True, export_yup=True, export_extras=True)
    try:
        bpy.ops.export_scene.gltf(**base, export_animations=True, export_cameras=False, export_lights=False)
    except TypeError:
        bpy.ops.export_scene.gltf(**base)


def rendre(scene, objets, chemin):
    objets = objets_cadres(objets)
    mini, maxi = boite(objets)
    centre = (mini + maxi) / 2
    rayon = max((maxi - mini).length / 2, 0.01)

    # Les objets cachés dans la vue ne doivent pas apparaître au rendu (comme dans le GLB).
    for ob in scene.objects:
        if ob.type in TYPES_VISIBLES:
            ob.hide_render = not ob.visible_get()

    cam_data = bpy.data.cameras.new('ApercuCam')
    cam_data.lens = 50
    cam = bpy.data.objects.new('ApercuCam', cam_data)
    scene.collection.objects.link(cam)
    direction = Vector((0.75, -1.25, 0.7)).normalized()  # trois quarts avant-droit, un peu au-dessus
    fov = cam_data.angle
    distance = rayon / math.sin(fov / 2) * 1.02
    cam.location = centre + direction * distance
    cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_start = max(distance / 1000, 0.001)
    cam_data.clip_end = distance * 10 + rayon * 4
    scene.camera = cam
    # Cadrage serré : la caméra recule juste assez pour voir tous les coins des objets (image carrée).
    avant = -direction
    droite = avant.cross(Vector((0, 0, 1))).normalized()
    haut = droite.cross(avant).normalized()
    t = math.tan(fov / 2)
    besoin = 0.0
    for ob in objets:
        for c in ob.bound_box:
            v = ob.matrix_world @ Vector(c) - centre
            z = v.dot(avant)
            besoin = max(besoin, abs(v.dot(droite)) / t - z, abs(v.dot(haut)) / t - z)
    if besoin > 0:
        cam.location = centre + direction * besoin * 1.06

    soleil_data = bpy.data.lights.new('ApercuSoleil', 'SUN')
    soleil_data.energy = 3.0
    soleil = bpy.data.objects.new('ApercuSoleil', soleil_data)
    scene.collection.objects.link(soleil)
    soleil.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))

    if scene.world is None:
        monde = bpy.data.worlds.new('ApercuMonde')
        monde.use_nodes = True
        fond = monde.node_tree.nodes.get('Background')
        if fond:
            fond.inputs[0].default_value = (0.45, 0.43, 0.40, 1)
            fond.inputs[1].default_value = 0.7
        scene.world = monde

    r = scene.render
    r.resolution_x = r.resolution_y = 512
    r.resolution_percentage = 100
    r.film_transparent = True
    r.use_compositing = False
    r.use_sequencer = False
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    r.filepath = chemin
    try:
        scene.view_settings.view_transform = 'Standard'  # couleurs fidèles (style cartoon)
        scene.view_settings.look = 'None'
    except Exception:
        pass

    moteurs = ['BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH']
    derniere = None
    for m in moteurs:
        try:
            r.engine = m
        except TypeError:
            continue
        try:
            if m.startswith('BLENDER_EEVEE'):
                try:
                    scene.eevee.taa_render_samples = 16
                except Exception:
                    pass
            else:
                scene.display.shading.light = 'STUDIO'
                scene.display.shading.color_type = 'MATERIAL'
                scene.display.shading.show_backface_culling = True
            bpy.ops.render.render(write_still=True)
            if os.path.exists(chemin):
                return m
        except Exception as e:
            derniere = e
    raise RuntimeError('Rendu impossible : %s' % derniere)


def principal():
    o = lire_args()
    if not o['sortie']:
        raise RuntimeError('--sortie manquant')
    os.makedirs(o['sortie'], exist_ok=True)
    if o['entree']:
        importer(o['entree'])
    scenes = [s.name for s in bpy.data.scenes]
    choisir_scene(o['scene'])

    scene = bpy.context.scene
    objets = objets_visibles(scene)
    mini, maxi = boite(objets_cadres(objets))
    infos = {
        'scene': scene.name,
        'objets': len(objets),
        'triangles': compter_triangles(objets),
        'taille': [round(v, 3) for v in (maxi - mini)],
        'animations': len(bpy.data.actions),
        'moteur': None,
    }

    # Le rendu d'abord (matériaux d'origine), puis l'export pour la vue 3D (matériaux adaptés au glTF).
    if o['rendu'] and objets:
        try:
            infos['moteur'] = rendre(scene, objets, os.path.join(o['sortie'], 'miniature.png'))
        except Exception as e:
            infos['erreurRendu'] = str(e)
        for nom in ('ApercuCam', 'ApercuSoleil'):
            ob = bpy.data.objects.get(nom)
            if ob:
                bpy.data.objects.remove(ob, do_unlink=True)
    # Shaders cartoon (rampes, Shader vers RVB…) : cuits en texture avec la lumière de la scène, sinon le glTF les aplatit.
    if objets:
        try:
            from cuisson import analyser, cuire_objet, regler_lumiere
            regler_lumiere(scene)
            dossier_textures = os.path.join(o['sortie'], 'textures')
            infos['cuits'] = []
            for ob in objets:
                if ob.type == 'MESH' and any(analyser(s.material)[0] == 'cuire' for s in ob.material_slots if s.material):
                    try:
                        cuire_objet(ob, scene, dossier_textures)
                        infos['cuits'].append(ob.name)
                    except Exception as e:
                        infos.setdefault('erreursCuisson', []).append('%s : %s' % (ob.name, e))
        except Exception as e:
            infos['erreursCuisson'] = [str(e)]
    adapter_materiaux()
    exporter_glb(os.path.join(o['sortie'], 'modele.glb'))
    infos['duree'] = round(time.time() - debut, 2)
    infos['scenes'] = scenes
    with open(os.path.join(o['sortie'], 'infos.json'), 'w', encoding='utf-8') as f:
        json.dump(infos, f, ensure_ascii=False)
    print('APERCU_OK', json.dumps(infos, ensure_ascii=False))


try:
    principal()
except Exception as e:
    print('APERCU_ERREUR', e)
    sys.exit(1)
