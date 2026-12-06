# Modélisation par Blender — lancé par Lupo (bouton « Créer » de l'onglet Assets, IA « Blender »).
#   blender -b --factory-startup -Y --python modeliser.py -- --script <script.py> --sortie <modele.glb>
# Vide la scène, exécute le script écrit par Claude, puis exporte tous les objets visibles en .glb
# (et garde un .blend à côté pour le retoucher à la main).
import bpy
import json
import os
import sys
import traceback

# Contrôle du modèle : le même script que celui du skill modelisation-blender des agents.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'skills', 'modelisation-blender'))
try:
    from verifier_modele import verifier
except Exception as e:  # le contrôle est un bonus : sans lui, le modèle est quand même exporté
    verifier = None
    print('MODELISER_AVERT contrôle indisponible : %s' % e)


def lire_args():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'script': None, 'sortie': None}
    for i, a in enumerate(args[:-1]):
        if a in ('--script', '--sortie'):
            o[a[2:]] = args[i + 1]
    return o


def vider():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)


TYPES = {'MESH', 'CURVE', 'SURFACE', 'META', 'FONT'}


def main():
    o = lire_args()
    if not o['script'] or not o['sortie']:
        raise RuntimeError('arguments --script et --sortie obligatoires')
    vider()
    with open(o['script'], encoding='utf-8-sig') as f:
        code = f.read()
    try:
        exec(compile(code, 'script_claude.py', 'exec'), {'__name__': '__main__', 'bpy': bpy})
    except Exception:
        lignes = traceback.format_exc().strip().splitlines()
        print('MODELISER_ERREUR ' + ' | '.join(lignes[-4:]))
        sys.stdout.flush()
        sys.exit(1)
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    objets = [ob for ob in bpy.context.scene.objects if ob.type in TYPES and not ob.hide_get() and not ob.hide_render]
    if not objets:
        print('MODELISER_ERREUR le script n’a créé aucun objet visible')
        sys.stdout.flush()
        sys.exit(1)
    controle = None
    if verifier:
        try:
            controle = verifier(objets)
        except Exception:
            print('MODELISER_AVERT contrôle raté : ' + ' | '.join(traceback.format_exc().strip().splitlines()[-2:]))
    if controle:
        triangles = controle['triangles']
    else:
        triangles = 0
        deps = bpy.context.evaluated_depsgraph_get()
        for ob in objets:
            if ob.type == 'MESH':
                me = ob.evaluated_get(deps).to_mesh()
                me.calc_loop_triangles()
                triangles += len(me.loop_triangles)
                ob.evaluated_get(deps).to_mesh_clear()
    bpy.ops.export_scene.gltf(filepath=o['sortie'], export_format='GLB', use_visible=True, export_apply=True)
    try:
        bpy.ops.wm.save_as_mainfile(filepath=o['sortie'][:-4] + '.blend', compress=True)
    except Exception:
        pass  # le .blend est un bonus
    infos = {'objets': len(objets), 'triangles': triangles}
    if controle:
        infos.update({'taille': controle['taille'], 'problemes': controle['problemes'], 'remarques': controle['remarques']})
    print('MODELISER_OK ' + json.dumps(infos))
    sys.stdout.flush()


try:
    main()
except SystemExit:
    raise
except Exception as e:
    print('MODELISER_ERREUR ' + str(e))
    sys.stdout.flush()
    sys.exit(1)
