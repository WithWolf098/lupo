# Cuisson des matériaux (bake Cycles) partagée par export_roblox.py et apercu.py, lancés par Blender sans fenêtre.
# Les shaders cartoon (Diffuse → Shader vers RVB → rampe → Émission…) sont cuits dans une texture que le FBX / glTF savent transmettre.
import bpy
import math
import os
from mathutils import Vector

# ---------- Matériaux : ce que le FBX sait transmettre à Roblox ----------
# Le FBX ne garde qu'une couleur de base ou une texture branchée sur un Principled. Les shaders cartoon
# (Diffuse → Shader vers RVB → rampe → Émission, Fresnel…) sont « cuits » (bake Cycles) dans une texture.

TAILLE_TEXTURE = 1024
LUMIERE_DEFAUT = Vector((0.35, -0.45, 0.82)).normalized()  # sans lampe dans la scène : haut, avant-droit
LUMIERE = LUMIERE_DEFAUT


def regler_lumiere(scene):
    """Les shaders cartoon réagissent à la lampe de la scène : le bake utilise sa direction (soleil : son orientation ;
    autre lampe : de la scène vers la lampe). Sans lampe visible, direction par défaut."""
    global LUMIERE
    LUMIERE = LUMIERE_DEFAUT
    lampes = [o for o in scene.objects if o.type == 'LIGHT' and o.visible_get() and o.data.energy > 0]
    if not lampes:
        return
    lampes.sort(key=lambda o: (o.data.type != 'SUN', -o.data.energy))
    lampe = lampes[0]
    if lampe.data.type == 'SUN':
        d = lampe.matrix_world.to_quaternion() @ Vector((0, 0, 1))  # le soleil éclaire vers -Z local : la lumière vient de +Z
    else:
        centre = Vector((0, 0, 0))
        meshes = [o for o in scene.objects if o.type == 'MESH' and o.visible_get()]
        if meshes:
            centre = sum((o.matrix_world.translation for o in meshes), Vector((0, 0, 0))) / len(meshes)
        d = lampe.matrix_world.translation - centre
    if d.length > 1e-6:
        LUMIERE = d.normalized()


def sortie_active(nt):
    sorties = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial']
    return next((n for n in sorties if n.is_active_output), sorties[0] if sorties else None)


def source(socket):
    return socket.links[0].from_socket if socket.is_linked else None


def couleur_constante(socket):
    """Couleur d'une entrée si elle ne varie pas sur la surface (non branchée ou nœud RGB), sinon None."""
    s = source(socket)
    if s is None:
        v = socket.default_value
        return tuple(v) if hasattr(v, '__len__') else (v, v, v, 1.0)
    if s.node.bl_idname == 'ShaderNodeRGB':
        return tuple(s.node.outputs[0].default_value)
    return None


def analyser(m):
    """('simple', None) : le FBX le transmet tel quel ; ('plat', (couleur, opacité)) : une couleur unie ;
    ('texture', nœud image) : une image posée telle quelle ; ('cuire', None) : à cuire dans une texture."""
    nt = m.node_tree if m else None
    if not nt:
        return 'simple', None
    sortie = sortie_active(nt)
    if not sortie or not sortie.inputs['Surface'].is_linked:
        return 'simple', None
    n = sortie.inputs['Surface'].links[0].from_node
    opacite = 1.0
    if n.bl_idname == 'ShaderNodeMixShader' and not n.inputs[0].is_linked:
        a, b = (source(n.inputs[i]) for i in (1, 2))
        fac = n.inputs[0].default_value
        if a and a.node.bl_idname == 'ShaderNodeBsdfTransparent' and b:
            n, opacite = b.node, fac
        elif b and b.node.bl_idname == 'ShaderNodeBsdfTransparent' and a:
            n, opacite = a.node, 1 - fac
    entree = {'ShaderNodeBsdfPrincipled': 'Base Color', 'ShaderNodeEmission': 'Color', 'ShaderNodeBsdfDiffuse': 'Color'}.get(n.bl_idname)
    if not entree:
        return 'cuire', None
    c = n.inputs[entree]
    if n.bl_idname == 'ShaderNodeBsdfPrincipled' and opacite == 1.0:
        s = source(c)
        if s is None or s.node.bl_idname == 'ShaderNodeTexImage':
            return 'simple', None
    const = couleur_constante(c)
    if const is not None:
        return 'plat', (const, opacite)
    s = source(c)
    if s.node.bl_idname == 'ShaderNodeTexImage' and s.name == 'Color' and s.node.image and not s.node.inputs['Vector'].is_linked:
        return 'texture', s.node
    return 'cuire', None


def principled_simple(m, couleur=None, image=None, opacite=1.0, uv=None):
    """Remplace le matériau par un Principled mat (couleur ou image) : ce que Roblox comprend."""
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    sortie = nt.nodes.new('ShaderNodeOutputMaterial')
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    p.inputs['Roughness'].default_value = 1.0
    nt.links.new(p.outputs[0], sortie.inputs['Surface'])
    if image is not None:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image
        if uv:
            u = nt.nodes.new('ShaderNodeUVMap')
            u.uv_map = uv
            nt.links.new(u.outputs[0], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
    elif couleur is not None:
        p.inputs['Base Color'].default_value = couleur
    p.inputs['Alpha'].default_value = opacite
    if opacite < 1.0:
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass


def remplacer_shader_vers_rvb(nt):
    """Cycles ne sait pas faire « Shader vers RVB » : on le remplace par un éclairage imaginaire
    (couleur du Diffuse × max(0, normale · lumière)), ce qui garde les bandes de couleur des rampes."""
    for n in [x for x in nt.nodes if x.bl_idname == 'ShaderNodeShaderToRGB']:
        couleur = (1, 1, 1, 1)
        lien_couleur = None
        s = source(n.inputs[0])
        if s and s.node.bl_idname in ('ShaderNodeBsdfDiffuse', 'ShaderNodeBsdfPrincipled'):
            c = s.node.inputs['Color' if s.node.bl_idname == 'ShaderNodeBsdfDiffuse' else 'Base Color']
            lien_couleur = source(c)
            couleur = tuple(c.default_value)
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        dot = nt.nodes.new('ShaderNodeVectorMath')
        dot.operation = 'DOT_PRODUCT'
        dot.inputs[1].default_value = LUMIERE
        nt.links.new(geo.outputs['Normal'], dot.inputs[0])
        maxi = nt.nodes.new('ShaderNodeMath')
        maxi.operation = 'MAXIMUM'
        maxi.inputs[1].default_value = 0.0
        nt.links.new(dot.outputs['Value'], maxi.inputs[0])
        mul = nt.nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        if lien_couleur:
            nt.links.new(lien_couleur, mul.inputs['A'])
        else:
            mul.inputs['A'].default_value = couleur
        nt.links.new(maxi.outputs[0], mul.inputs['B'])
        sortie_couleur = mul.outputs['Result']
        for l in list(n.outputs['Color'].links):
            nt.links.new(sortie_couleur, l.to_socket)
        for l in list(n.outputs['Alpha'].links):
            nt.links.remove(l)


def couleur_du_shader(nt, s, profondeur=0):
    """Prise « couleur » équivalente à une sortie de shader (pour cuire la couleur sans l'éclairage de la scène)."""
    if s is None or profondeur > 12:
        return None, (0.5, 0.5, 0.5, 1)
    n = s.node
    entree = {'ShaderNodeBsdfPrincipled': 'Base Color', 'ShaderNodeEmission': 'Color', 'ShaderNodeBsdfDiffuse': 'Color',
              'ShaderNodeBsdfToon': 'Color', 'ShaderNodeBackground': 'Color', 'ShaderNodeBsdfGlossy': 'Color'}.get(n.bl_idname)
    if entree:
        c = n.inputs[entree]
        return source(c), tuple(c.default_value)
    if n.bl_idname in ('ShaderNodeMixShader', 'ShaderNodeAddShader'):
        a, b = (source(n.inputs[i]) for i in ((1, 2) if n.bl_idname == 'ShaderNodeMixShader' else (0, 1)))
        # Un côté transparent : on garde la couleur de l'autre (l'opacité est traitée à part).
        if a and a.node.bl_idname == 'ShaderNodeBsdfTransparent':
            return couleur_du_shader(nt, b, profondeur + 1)
        if b and b.node.bl_idname == 'ShaderNodeBsdfTransparent':
            return couleur_du_shader(nt, a, profondeur + 1)
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MIX' if n.bl_idname == 'ShaderNodeMixShader' else 'ADD'
        if n.bl_idname == 'ShaderNodeMixShader':
            if n.inputs[0].is_linked:
                nt.links.new(source(n.inputs[0]), mix.inputs['Factor'])
            else:
                mix.inputs['Factor'].default_value = n.inputs[0].default_value
        else:
            mix.inputs['Factor'].default_value = 1.0
        for cote, s2 in (('A', a), ('B', b)):
            lien, valeur = couleur_du_shader(nt, s2, profondeur + 1)
            if lien:
                nt.links.new(lien, mix.inputs[cote])
            else:
                mix.inputs[cote].default_value = valeur
        return mix.outputs['Result'], None
    return None, (0.5, 0.5, 0.5, 1)


def preparer_cuisson(m, image, uv):
    """Branche la couleur du matériau sur une Émission (le bake EMIT la recopie telle quelle) + nœud image cible."""
    nt = m.node_tree
    remplacer_shader_vers_rvb(nt)
    sortie = sortie_active(nt)
    lien, valeur = couleur_du_shader(nt, source(sortie.inputs['Surface']))
    teinte = m.get('lupo_teinte')  # couleur choisie dans l'aperçu de Lupo : multipliée avant la cuisson
    if teinte:
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        next(x for x in mix.inputs if x.name == 'Factor' and x.type == 'VALUE').default_value = 1.0
        a = next(x for x in mix.inputs if x.name == 'A' and x.type == 'RGBA')
        b = next(x for x in mix.inputs if x.name == 'B' and x.type == 'RGBA')
        if lien:
            nt.links.new(lien, a)
        else:
            a.default_value = valeur
        b.default_value = (teinte[0], teinte[1], teinte[2], 1.0)
        lien = next(x for x in mix.outputs if x.type == 'RGBA')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    if lien:
        nt.links.new(lien, em.inputs['Color'])
    else:
        em.inputs['Color'].default_value = valeur
    nt.links.new(em.outputs[0], sortie.inputs['Surface'])
    u = nt.nodes.new('ShaderNodeUVMap')
    u.uv_map = uv
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = image
    nt.links.new(u.outputs[0], t.inputs['Vector'])
    for n in nt.nodes:
        n.select = False
    t.select = True
    nt.nodes.active = t


def deplier_uv(ob, nom):
    """Nouvelle carte UV sans chevauchement (Smart UV Project) pour recevoir la texture cuite."""
    uv = ob.data.uv_layers.new(name=nom)
    nom = uv.name  # la référence devient invalide après le mode édition : on ne garde que le nom
    ob.data.uv_layers.active = uv
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
    bpy.ops.object.mode_set(mode='OBJECT')
    return nom


def couleur_unie(m):
    """Couleur (linéaire) d'un matériau à couleur unie opaque, sinon None. Roblox ignore ces couleurs dans un FBX
    (constaté le 2026-11-29 : pièce grise par défaut) : elles passent par la palette."""
    genre, val = analyser(m)
    if genre == 'plat':
        return tuple(val[0][:3]) if val[1] >= 1.0 else None
    if genre != 'simple' or not m or not m.node_tree:
        return None
    sortie = sortie_active(m.node_tree)
    if not sortie or not sortie.inputs['Surface'].is_linked:
        return None  # sans nœuds : le FBX garde la couleur d'affichage, rien à faire de mieux
    n = sortie.inputs['Surface'].links[0].from_node
    if n.bl_idname != 'ShaderNodeBsdfPrincipled' or n.inputs['Base Color'].is_linked or n.inputs['Alpha'].default_value < 1.0:
        return None
    return tuple(n.inputs['Base Color'].default_value[:3])


def image_du_materiau(m):
    """Image branchée sur la couleur de base (Principled) ou posée telle quelle, sinon None."""
    genre, val = analyser(m)
    if genre == 'texture':
        return val.image
    if genre != 'simple' or not m or not m.node_tree:
        return None
    sortie = sortie_active(m.node_tree)
    if not sortie or not sortie.inputs['Surface'].is_linked:
        return None
    n = sortie.inputs['Surface'].links[0].from_node
    if n.bl_idname != 'ShaderNodeBsdfPrincipled':
        return None
    s = source(n.inputs['Base Color'])
    return s.node.image if s and s.node.bl_idname == 'ShaderNodeTexImage' else None


CASE_PALETTE = 8  # pixels par couleur


def srgb(c):
    return c * 12.92 if c <= 0.0031308 else 1.055 * (max(c, 0.0) ** (1 / 2.4)) - 0.055


def poser_palette(objets, dossier_textures):
    """Couleurs unies → une image palette (une case par couleur) + UV de chaque face au centre de sa case.
    Les faces texturées gardent leurs UV. Les modificateurs (biseaux…) sont appliqués avant, sinon les faces
    ajoutées mélangeraient deux cases. Renvoie les noms des objets touchés."""
    couleurs, faces = {}, []
    for ob in objets:
        if ob.type != 'MESH':
            continue
        unies = {i: couleur_unie(s.material) for i, s in enumerate(ob.material_slots) if s.material}
        unies = {i: c for i, c in unies.items() if c is not None}
        if not unies:
            continue
        for c in unies.values():
            couleurs.setdefault(tuple(round(v, 4) for v in c), len(couleurs))
        faces.append((ob, unies))
    if not faces:
        return []
    cote = 1
    while cote * cote < len(couleurs):
        cote *= 2
    taille = cote * CASE_PALETTE
    im = bpy.data.images.new('LupoPalette', taille, taille, alpha=False)
    px = [1.0] * (taille * taille * 4)
    for c, k in couleurs.items():
        cx, cy = k % cote, k // cote
        rgb = [srgb(v) for v in c]
        for y in range(cy * CASE_PALETTE, (cy + 1) * CASE_PALETTE):
            for x in range(cx * CASE_PALETTE, (cx + 1) * CASE_PALETTE):
                i = (y * taille + x) * 4
                px[i:i + 3] = rgb
    im.pixels.foreach_set(px)
    os.makedirs(dossier_textures, exist_ok=True)
    im.filepath_raw = os.path.join(dossier_textures, 'LupoPalette.png')
    im.file_format = 'PNG'
    im.save()
    mat = bpy.data.materials.new('LupoPalette')
    mat.use_nodes = True
    principled_simple(mat, image=im)

    deps = bpy.context.evaluated_depsgraph_get()
    touches = []
    for ob, unies in faces:
        if any(m.type == 'ARMATURE' for m in ob.modifiers):
            ob.data = ob.data.copy()  # rig : modificateurs gardés (déformation au moment de l'export)
        else:
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
            ob.modifiers.clear()
            ob.data = me
        me = ob.data
        if not me.uv_layers:
            me.uv_layers.new(name='UVMap')
        uv = me.uv_layers[0].data  # Roblox lit la première carte UV
        slots = list(ob.material_slots)
        if mat.name not in [m.name for m in me.materials if m]:
            me.materials.append(mat)
        ip = [i for i, m in enumerate(me.materials) if m and m.name == mat.name][0]
        for p in me.polygons:
            c = unies.get(p.material_index) if p.material_index < len(slots) else None
            if c is None:
                continue
            k = couleurs[tuple(round(v, 4) for v in c)]
            u = ((k % cote) + 0.5) / cote
            v = ((k // cote) + 0.5) / cote
            for li in p.loop_indices:
                uv[li].uv = (u, v)
            p.material_index = ip
        # Matériaux qui n'ont plus de faces retirés (Roblox ferait une pièce vide ou un avertissement par matériau).
        utilises = sorted({p.material_index for p in me.polygons})
        if len(utilises) < len(me.materials):
            garder = [me.materials[i] for i in utilises]
            nouveau = {ancien: n for n, ancien in enumerate(utilises)}
            index = [nouveau[p.material_index] for p in me.polygons]
            me.materials.clear()
            for m in garder:
                me.materials.append(m)
            for p, i in zip(me.polygons, index):
                p.material_index = i
        touches.append(ob.name)
    return touches


def cuire_materiaux(objets, dossier_textures, scene):
    """Prépare les matériaux pour Roblox. Renvoie (objets cuits, avertissements)."""
    cuits, avertissements = [], []
    plats = {}
    a_cuire = []
    for ob in objets:
        if ob.type != 'MESH':
            continue
        etats = [(s, analyser(s.material)) for s in ob.material_slots if s.material]
        # Roblox ne garde qu'UNE image par pièce (SurfaceAppearance ou TextureID, constaté le 2026-11-29) :
        # une image + un autre matériau sur le même maillage → tout est cuit dans une seule texture.
        images = {im.name for im in (image_du_materiau(s.material) for s, _ in etats) if im}
        autres = [s for s, _ in etats if not image_du_materiau(s.material)]
        melange = bool(images) and (len(images) > 1 or bool(autres))
        if melange or any(e[1][0] == 'cuire' for e in etats):
            try:
                cuire_objet(ob, scene, dossier_textures)
                cuits.append(ob.name)
                if melange:
                    avertissements.append(
                        "%s : plusieurs matériaux dont une image, cuits en une seule texture (Roblox n'en garde qu'une par pièce ; "
                        'relief / normal map perdu). Pour le garder : un seul matériau par pièce.' % ob.name
                    )
                continue
            except Exception as e:  # le bake a raté : on garde au moins une couleur unie
                avertissements.append('%s : cuisson impossible (%s)' % (ob.name, e))
        a_cuire.append((ob, etats))
    # Couleurs unies (aussi celles laissées par une cuisson ratée) → palette, avant les autres conversions.
    try:
        poser_palette([ob for ob, _ in a_cuire], dossier_textures)
    except Exception as e:
        avertissements.append('palette des couleurs unies impossible (%s) : couleurs perdues chez Roblox' % e)
    for ob, etats in a_cuire:
        etats = [(s, analyser(s.material)) for s in ob.material_slots if s.material]
        for s, (genre, val) in etats:
            if genre == 'plat' and s.material.name not in plats:
                plats[s.material.name] = True
                principled_simple(s.material, couleur=val[0], opacite=val[1])
            elif genre == 'texture' and s.material.name not in plats:
                plats[s.material.name] = True
                principled_simple(s.material, image=val.image)
            elif genre == 'cuire' and s.material.name not in plats:
                plats[s.material.name] = True
                principled_simple(s.material, couleur=(0.6, 0.6, 0.6, 1))
    return cuits, avertissements


def cuire_objet(ob, scene, dossier_textures):
    # Copies propres à cet objet (maillage et matériaux) : le fichier n'est jamais sauvegardé.
    ob.data = ob.data.copy()
    for s in ob.material_slots:
        if s.material:
            copie = s.material.copy()
            copie['lupo_nom'] = s.material.get('lupo_nom', s.material.name)  # vrai nom (la copie s'appelle « X.001 »)
            s.material = copie
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.hide_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    uv = deplier_uv(ob, 'LupoBake')

    image = bpy.data.images.new('Lupo_' + ob.name, TAILLE_TEXTURE, TAILLE_TEXTURE, alpha=False)
    opacites = {}
    for s in ob.material_slots:
        if s.material:
            genre, val = analyser(s.material)
            opacites[s.material.name] = val[1] if genre == 'plat' else 1.0
            preparer_cuisson(s.material, image, uv)

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 4
    scene.render.bake.margin = 8
    bpy.ops.object.bake(type='EMIT', margin=8, use_clear=True)

    os.makedirs(dossier_textures, exist_ok=True)
    fichier = os.path.join(dossier_textures, ''.join(c if c.isalnum() or c in '-_' else '_' for c in ob.name) + '.png')
    image.filepath_raw = fichier
    image.file_format = 'PNG'
    image.save()

    for s in ob.material_slots:
        if s.material:
            principled_simple(s.material, image=image, opacite=opacites.get(s.material.name, 1.0))
    # Roblox lit la première carte UV : on ne garde que celle de la texture cuite.
    for nom in [l.name for l in ob.data.uv_layers if l.name != uv]:
        ob.data.uv_layers.remove(ob.data.uv_layers[nom])
