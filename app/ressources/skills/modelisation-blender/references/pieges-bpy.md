# Pièges de l'API bpy (Blender 4.2 à 5.x, sans fenêtre)

## Contexte
- Sans fenêtre (`-b`), pas d'opérateur qui demande une vue 3D (`view3d.*`, sculpt, sélection à la souris). Préfère `bpy.data`, `bmesh` et les modificateurs ; `bpy.ops.mesh.primitive_*` marchent.
- Un opérateur agit sur l'objet **actif** et la **sélection** : règle-les avant chaque appel (`bpy.context.view_layer.objects.active = ob`, `ob.select_set(True)`), ou utilise `with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):`.
- Un objet créé par `bpy.data.objects.new` n'apparaît que lié à une collection : `bpy.context.scene.collection.objects.link(ob)`.
- Maillage partagé (`ob.data.users > 1`) : le modifier change toutes les copies. `ob.data = ob.data.copy()` d'abord.

## Positions et mesures
- `obj.location` n'est PAS la position des sommets. Mesure avec `ob.matrix_world @ v.co` (ou `ob.matrix_world @ Vector(c) for c in ob.bound_box`).
- `bpy.context.view_layer.update()` avant de lire `matrix_world` après un changement (sinon ancienne valeur).
- Normale dans le monde : `ob.matrix_world.to_3x3().inverted().transposed() @ n`, jamais `matrix_world @ n`.
- Poser le pivot d'une pièce sans opérateur :
```python
from mathutils import Matrix, Vector
def poser_pivot(ob, point_monde):
    bpy.context.view_layer.update()
    local = ob.matrix_world.inverted() @ Vector(point_monde)
    ob.data.transform(Matrix.Translation(-local))
    ob.matrix_world = ob.matrix_world @ Matrix.Translation(local)
```
- Poser au sol et centrer tout le modèle : calcule la boîte de tous les objets (coins `bound_box` dans le monde), puis décale les objets racines de `(-cx, -cy, -zmin)`.

## Ombrage
- Low poly = ombrage plat (rien à faire). Pour une pièce ronde lisse : `ob.data.shade_smooth()` puis `ob.data.set_sharp_from_angle(angle=math.radians(30))`. N'utilise pas `bpy.ops.object.shade_smooth()` sur un maillage fait en bmesh (il laisse l'attribut `sharp_face` : stries).
- « Auto Smooth » n'existe plus depuis Blender 4.1 (`mesh.use_auto_smooth` → erreur).

## bmesh
- `bmesh.ops.create_cylinder` n'existe pas : `bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r, radius2=r, depth=h)`.
- Toujours finir par `bm.to_mesh(me); bm.free()` (sinon tout est perdu). En mode édition : `bmesh.from_edit_mesh` + `bmesh.update_edit_mesh`.
- Nettoyage : `bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)` puis `bmesh.ops.recalc_face_normals(bm, faces=bm.faces)`.

## Matériaux (Principled BSDF)
- Entrées renommées en 4.x : `Emission Color` (+ `Emission Strength`), `Transmission Weight`, `Coat Weight`, `Specular IOR Level`, `Subsurface Weight`. Accède-y par nom avec `n.inputs.get('…')` pour rester compatible.
- `ShaderNodeMixRGB` est déprécié : `ShaderNodeMix` avec `data_type = 'RGBA'` ; entrées par nom et type (`Factor` VALUE, `A` / `B` RGBA), sortie RGBA.
- `material.blend_method` est remplacé par `material.surface_render_method` ('DITHERED' ou 'BLENDED').
- Les couleurs de `default_value` sont **linéaires** : depuis un hexadécimal sRGB, `c/12.92 si c <= 0.04045 sinon ((c+0.055)/1.055)**2.4`.
- Style Low poly : couleurs unies, pas de texture d'image (Lupo les passe dans une petite image palette à l'export). Les textures servent aux styles qui en ont besoin (Studs) ou à un modèle texturé voulu (Meshy, prop héros).

## Modificateurs
- Bevel : `mod.width`, `mod.segments = 1`, `mod.limit_method = 'ANGLE'`. Weighted Normal juste après (option `keep_sharp = True`).
- Boolean : `mod.solver = 'EXACT'`, `mod.object = decoupeur`, puis `decoupeur.hide_set(True); decoupeur.hide_render = True` (ou supprime-le après application). Les deux maillages doivent être fermés.
- Appliquer : `with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]): bpy.ops.object.modifier_apply(modifier=mod.name)`.
- Échelle : `bpy.ops.object.transform_apply(scale=True)` avant un Bevel ou un Boolean (sinon biseaux déformés). Jamais d'échelle négative (normales retournées à l'export) : utilise Mirror.

## Rendu
- Moteur EEVEE : `'BLENDER_EEVEE'` en 4.2+ et 5.x (`'BLENDER_EEVEE_NEXT'` seulement en 4.2-4.4 : essaie l'un puis l'autre). Le plus simple pour regarder : `verifier_modele.py --rendus` (Workbench).
- Couleurs : `view_transform = 'Standard'` pour des couleurs fidèles (AgX les ternit, Filmic n'existe plus).
- Écran noir : caméra dans le maillage ou aucune lumière.
