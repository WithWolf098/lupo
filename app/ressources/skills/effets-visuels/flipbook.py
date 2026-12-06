# Planches d'images animées (flipbooks) pour les ParticleEmitter de Roblox, rendues par Blender sans fenêtre.
#
# En ligne de commande (effet tout prêt) :
#   "$BLENDER_EXE" -b --factory-startup --python flipbook.py -- --effet fumee --sortie Effets/Fumee.png
#       --effet   fumee | explosion | nuage_cartoon        --grille 4 (4×4) ou 8x4 (8 colonnes × 4 rangées)
#       --case 256 (pixels par image)   --graine 3   --couleur "#ff8a2a" (nuage_cartoon)   --fondu 3   --echantillons 24
#
# Dans ton propre script (effet sur mesure) :
#   import sys; sys.path.append(r"<dossier de ce skill>"); import flipbook as fb
#   fb.scene(colonnes=4, rangees=4, case=256)     # scène vide, caméra orthographique, fond transparent
#   ...construis l'effet autour de l'origine, dans un cube de ±1 (la caméra voit ±1,1), animé des images 1 à N...
#   fb.rendre_planche("Effets/MonEffet.png")      # rend, assemble, contrôle ; affiche FLIPBOOK_OK {...}
#
# L'image se lit comme Roblox : de gauche à droite, puis de haut en bas. Chaque image finit transparente sur ses
# bords (sinon l'effet est coupé net en jeu) et les dernières images s'effacent (fin sans « pop »).
# Une 2e image <nom>_verif.png montre la planche sur un damier : regarde-la avec Read.
import json
import math
import os
import shutil
import sys
import tempfile

import bpy
import numpy as np

COTES_PERMIS = (8, 16, 32, 64, 128, 256, 512, 1024)
_cfg = {"colonnes": 4, "rangees": 4, "case": 256}


# ---------- Scène ----------

def _noeuds(id_):
    """Active les nœuds avant Blender 5 (depuis 5.0 ils sont toujours actifs et use_nodes est déprécié)."""
    if bpy.app.version < (5, 0, 0):
        id_.use_nodes = True

def scene(colonnes=4, rangees=4, case=256, echantillons=24, cadre=2.2):
    """Vide la scène et la prépare : N = colonnes × rangées images, caméra orthographique face à l'effet (depuis -Y),
    fond transparent, couleurs fidèles (Standard). L'effet doit tenir dans ±1 autour de l'origine."""
    if colonnes * case > 1024 or rangees * case > 1024:
        raise ValueError(f"planche de {colonnes * case}×{rangees * case} px : 1024 au plus de chaque côté chez Roblox")
    _cfg.update(colonnes=colonnes, rangees=rangees, case=case)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = echantillons
    sc.cycles.use_denoising = True
    sc.cycles.volume_step_rate = 2.0
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = case
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.frame_start, sc.frame_end = 1, colonnes * rangees
    # Monde : lumière d'ambiance douce (ne se voit pas : le fond reste transparent).
    monde = bpy.data.worlds.new("Monde")
    _noeuds(monde)
    fond = monde.node_tree.nodes.get("Background")
    fond.inputs["Color"].default_value = (1, 1, 1, 1)
    fond.inputs["Strength"].default_value = 0.7
    sc.world = monde
    # Caméra orthographique devant l'effet.
    cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = cadre
    cam.location = (0, -10, 0)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # Soleil en haut à gauche, devant : du relief sur la fumée.
    soleil = bpy.data.objects.new("Soleil", bpy.data.lights.new("Soleil", "SUN"))
    soleil.data.energy = 4.0
    soleil.rotation_euler = (math.radians(50), math.radians(-35), math.radians(-20))
    sc.collection.objects.link(soleil)
    return sc


def nombre_images():
    return _cfg["colonnes"] * _cfg["rangees"]


def animer(entree_ou_objet, cles, chemin="default_value", interpolation="LINEAR"):
    """Pose des images clés : cles = [(image, valeur), ...]. Marche sur une entrée de nœud ou toute propriété."""
    for image, valeur in cles:
        setattr(entree_ou_objet, chemin, valeur)
        entree_ou_objet.keyframe_insert(chemin, frame=image)
    anim = entree_ou_objet.id_data.animation_data
    if anim and anim.action:
        cible = entree_ou_objet.path_from_id(chemin)
        for courbe in _courbes(anim.action):
            if courbe.data_path == cible:
                for k in courbe.keyframe_points:
                    k.interpolation = interpolation


def _courbes(action):
    """F-curves d'une action (Blender 4.4+ : couches / canaux ; avant : action.fcurves)."""
    if hasattr(action, "fcurves") and len(getattr(action, "fcurves", [])):
        return list(action.fcurves)
    res = []
    for couche in getattr(action, "layers", []):
        for bande in couche.strips:
            for sac in getattr(bande, "channelbags", []):
                res.extend(sac.fcurves)
    return res


def lineaire(hexa):
    """'#rrggbb' sRGB → couleur linéaire (r, g, b, 1) pour default_value."""
    h = hexa.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


# ---------- Volume animé (fumée, explosion) ----------

def _volume(nom, graine):
    """Cube ±1 avec un volume procédural : densité = bruit 4D + boule de rayon R, moins un seuil, × force.
    Renvoie (objet, nœuds, entrées à animer : rayon, temps, seuil, force)."""
    me = bpy.data.meshes.new(nom)
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new(nom)
    _noeuds(mat)
    nt = mat.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    L = nt.links.new
    sortie = N("ShaderNodeOutputMaterial")
    vol = N("ShaderNodeVolumePrincipled")
    L(vol.outputs["Volume"], sortie.inputs["Volume"])
    coord = N("ShaderNodeTexCoord")
    valeur = lambda v: (lambda n: (n.outputs[0].__setattr__("default_value", v), n)[1])(N("ShaderNodeValue"))
    rayon, temps, seuil, force = valeur(0.5), valeur(float(graine)), valeur(0.0), valeur(1.0)
    # Bruit 4D (W = temps qui avance) : la fumée bouillonne d'une image à l'autre.
    bruit = N("ShaderNodeTexNoise")
    bruit.noise_dimensions = "4D"
    bruit.inputs["Scale"].default_value = 1.7
    bruit.inputs["Detail"].default_value = 5.0
    bruit.inputs["Roughness"].default_value = 0.55
    L(coord.outputs["Object"], bruit.inputs["Vector"])
    L(temps.outputs[0], bruit.inputs["W"])
    longueur = N("ShaderNodeVectorMath")
    longueur.operation = "LENGTH"
    L(coord.outputs["Object"], longueur.inputs[0])
    m = lambda op, a, b: _math(nt, op, a, b)
    boule = m("SUBTRACT", 1.0, m("DIVIDE", longueur.outputs["Value"], rayon.outputs[0]))  # 1 au centre, 0 au bord
    melange = m("ADD", boule, m("MULTIPLY", m("SUBTRACT", bruit.outputs["Fac"], 0.5), 1.6))
    forme = m("MAXIMUM", m("SUBTRACT", melange, seuil.outputs[0]), 0.0)  # 0 dehors, ~1 au cœur
    dens = m("MULTIPLY", forme, force.outputs[0])
    L(dens, vol.inputs["Density"])
    ob.data.materials.append(mat)
    return ob, nt, vol, forme, {"rayon": rayon.outputs[0], "temps": temps.outputs[0],
                               "seuil": seuil.outputs[0], "force": force.outputs[0]}


def _math(nt, op, a, b):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def fumee(graine=1, densite=14.0):
    """Bouffée de fumée blanche (à teinter avec Color dans Roblox) : grandit, se déchire, s'efface."""
    n = nombre_images()
    ob, nt, vol, dens, e = _volume("Fumee", graine)
    vol.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1)
    animer(e["rayon"], [(1, 0.5), (n, 1.15)], interpolation="SINE")
    animer(e["temps"], [(1, graine), (n, graine + 1.2)])
    animer(e["seuil"], [(1, 0.0), (int(n * 0.45), 0.08), (n, 0.5)])
    animer(e["force"], [(1, densite), (n, densite * 0.5)])
    return ob


def explosion(graine=1, densite=18.0):
    """Boule de feu orange qui gonfle puis devient fumée sombre (couleurs cuites : Color blanc dans Roblox)."""
    n = nombre_images()
    ob, nt, vol, forme, e = _volume("Explosion", graine)
    vol.inputs["Color"].default_value = (0.2, 0.19, 0.18, 1)
    # « Température » = forme + bruit fin : des bourgeons chauds séparés par des creux sombres (du relief),
    # au lieu d'une boule orange uniforme. Couleur ET force de l'émission en dépendent.
    m = lambda op, a, b: _math(nt, op, a, b)
    fin = nt.nodes.new("ShaderNodeTexNoise")
    fin.noise_dimensions = "4D"
    fin.inputs["Scale"].default_value = 4.0
    fin.inputs["Detail"].default_value = 6.0
    fin.inputs["Roughness"].default_value = 0.6
    nt.links.new(nt.nodes.new("ShaderNodeTexCoord").outputs["Object"], fin.inputs["Vector"])
    nt.links.new(e["temps"], fin.inputs["W"])
    chaleur = m("MAXIMUM", m("ADD", m("MULTIPLY", forme, 0.8), m("MULTIPLY", m("SUBTRACT", fin.outputs["Fac"], 0.5), 1.6)), 0.0)
    rampe = nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(chaleur, rampe.inputs["Fac"])
    els = rampe.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0.04, 0.004, 0.0, 1)
    els[1].position, els[1].color = 1.0, (1.0, 0.9, 0.55, 1)
    for pos, coul in ((0.22, (0.55, 0.05, 0.0, 1)), (0.45, (1.0, 0.3, 0.02, 1)), (0.7, (1.0, 0.65, 0.12, 1))):
        els.new(pos).color = coul
    nt.links.new(rampe.outputs["Color"], vol.inputs["Emission Color"])
    feu = nt.nodes.new("ShaderNodeValue")
    nt.links.new(m("MULTIPLY", feu.outputs[0], m("MULTIPLY", chaleur, 1.6)), vol.inputs["Emission Strength"])
    animer(feu.outputs[0], [(1, 14.0), (max(2, int(n * 0.3)), 7.0), (max(3, int(n * 0.5)), 2.0),
                            (max(4, int(n * 0.7)), 0.35), (max(5, int(n * 0.9)), 0.0), (n, 0.0)])
    animer(e["rayon"], [(1, 0.3), (max(2, int(n * 0.35)), 0.9), (n, 1.15)], interpolation="SINE")
    animer(e["temps"], [(1, graine), (n, graine + 1.5)])
    animer(e["seuil"], [(1, 0.0), (int(n * 0.5), 0.1), (n, 0.5)])
    animer(e["force"], [(1, densite), (n, densite * 0.8)])
    return ob


# ---------- Nuage cartoon (formes pleines, ombrage en aplats) ----------

def _materiau_cartoon(couleur):
    """Aplats façon dessin animé sans lumière : 2 tons selon la normale (marche dans Cycles)."""
    mat = bpy.data.materials.new("Cartoon")
    _noeuds(mat)
    nt = mat.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    pt = nt.nodes.new("ShaderNodeVectorMath")
    pt.operation = "DOT_PRODUCT"
    pt.inputs[1].default_value = (-0.45, -0.55, 0.7)  # lumière venant d'en haut à gauche, devant
    nt.links.new(geo.outputs["Normal"], pt.inputs[0])
    rampe = nt.nodes.new("ShaderNodeValToRGB")
    rampe.color_ramp.interpolation = "CONSTANT"
    c = lineaire(couleur)
    ombre = tuple(x * 0.55 for x in c[:3]) + (1,)
    els = rampe.color_ramp.elements
    els[0].position, els[0].color = 0.0, ombre
    els[1].position, els[1].color = 0.25, c
    nt.links.new(pt.outputs["Value"], rampe.inputs["Fac"])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(rampe.outputs["Color"], em.inputs["Color"])
    sortie = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs["Emission"], sortie.inputs["Surface"])
    return mat


def nuage_cartoon(graine=1, couleur="#ffffff", boules=7):
    """Bouffée « anime » : boules pleines qui jaillissent, grossissent puis rétrécissent jusqu'à disparaître."""
    import random
    rnd = random.Random(graine)
    n = nombre_images()
    mat = _materiau_cartoon(couleur)
    for i in range(boules):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)
        ob = bpy.context.active_object
        ob.name = f"Boule{i}"
        ob.data.materials.append(mat)
        ob.data.shade_smooth()
        ang = rnd.uniform(0, math.tau)
        dist = rnd.uniform(0.15, 0.5) if i else 0.0
        fin = (math.cos(ang) * dist, rnd.uniform(-0.2, 0.2), math.sin(ang) * dist * 0.8 + 0.05)
        taille = rnd.uniform(0.22, 0.36) if i else 0.42
        pic = max(2, int(n * rnd.uniform(0.2, 0.35)))
        reste = taille * (0.18 if i == 0 else rnd.uniform(0.0, 0.1))  # la boule du centre reste visible jusqu'au bout
        animer(ob, [(1, (0.0, 0.0, 0.0)), (pic, fin), (n, (fin[0] * 1.25, fin[1], fin[2] * 1.25 + 0.15))],
               chemin="location", interpolation="SINE")
        animer(ob, [(1, (taille * 0.3,) * 3), (pic, (taille,) * 3), (n, (reste,) * 3)],
               chemin="scale", interpolation="SINE")
    return None


# ---------- Rendu, assemblage, contrôle ----------

def _lire_png(chemin):
    im = bpy.data.images.load(chemin, check_existing=False)
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(h, w, 4)[::-1]  # Blender part du bas : on remet le haut en premier


def _ecrire_png(tableau, chemin):
    h, w = tableau.shape[:2]
    im = bpy.data.images.new(os.path.basename(chemin), width=w, height=h, alpha=True)
    im.pixels.foreach_set(np.ascontiguousarray(tableau[::-1]).ravel())
    im.filepath_raw = chemin
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


def _masque_bords(case, marge):
    """1 au milieu, 0 sur le pourtour : l'alpha s'annule avant le bord de chaque image."""
    t = (np.arange(case) + 0.5) / case
    d = np.minimum(t, 1 - t) / max(marge, 1e-6)
    v = np.clip(d, 0, 1)
    v = v * v * (3 - 2 * v)
    return np.outer(v, v)


def rendre_planche(sortie, fondu=3, marge=0.06, garder_images=False):
    """Rend les N images, les met en grille, efface les bords et la fin, contrôle et écrit la planche PNG.
    Affiche « FLIPBOOK_OK {json} » (problèmes à corriger, remarques à juger, réglages Roblox à reprendre)."""
    sc = bpy.context.scene
    col, rang, case = _cfg["colonnes"], _cfg["rangees"], _cfg["case"]
    n = col * rang
    sortie = os.path.abspath(sortie)
    os.makedirs(os.path.dirname(sortie), exist_ok=True)
    dossier = tempfile.mkdtemp(prefix="flipbook_")
    images = []
    try:
        for i in range(n):
            sc.frame_set(sc.frame_start + i)
            sc.render.filepath = os.path.join(dossier, f"img_{i:03d}.png")
            bpy.ops.render.render(write_still=True)
            images.append(_lire_png(sc.render.filepath))
    finally:
        if garder_images:
            print("Images rendues :", dossier)
        else:
            shutil.rmtree(dossier, ignore_errors=True)

    masque = _masque_bords(case, marge)
    planche = np.zeros((rang * case, col * case, 4), dtype=np.float32)
    problemes, remarques, couverture = [], [], []
    for i, im in enumerate(images):
        im = im.copy()
        if marge > 0:
            im[..., 3] *= masque
        if fondu and i >= n - fondu:
            im[..., 3] *= 1 - (i - (n - fondu) + 1) / (fondu + 1)
        a = im[..., 3]
        couverture.append(round(float((a > 0.05).mean()), 3))
        if float(a.max()) < 0.03:
            problemes.append(f"image {i + 1} vide (un trou qui clignote en jeu)")
        bord = max(float(a[:2].max()), float(a[-2:].max()), float(a[:, :2].max()), float(a[:, -2:].max()))
        if bord > 0.02:
            problemes.append(f"image {i + 1} touche son bord (alpha {bord:.2f}) : effet coupé net en jeu")
        r, c = divmod(i, col)
        planche[r * case:(r + 1) * case, c * case:(c + 1) * case] = im
    if max(couverture) < 0.04:
        problemes.append("effet minuscule dans ses images : agrandis-le (il doit remplir le cadre ±1)")
    if max(couverture) > 0.85:
        remarques.append("effet qui remplit presque tout le cadre : il risque d'être carré en jeu")
    opacite = [float(im[..., 3].mean()) for im in (planche[r * case:(r + 1) * case, c * case:(c + 1) * case]
                                                  for r, c in (divmod(i, col) for i in range(n)))]
    if n >= 4 and opacite[-1] > 0.7 * max(opacite):
        remarques.append("la dernière image est presque aussi opaque que la plus forte : la fin ne s'efface pas (pop en jeu)")
    _ecrire_png(planche, sortie)

    # Planche de contrôle : sur un damier, pour voir la transparence.
    yy, xx = np.indices(planche.shape[:2])
    t = (yy // 16 + xx // 16) % 2
    damier = np.where(t[..., None] == 1, 0.30, 0.18).astype(np.float32)
    a = planche[..., 3:4]
    verif = np.concatenate([planche[..., :3] * a + damier * (1 - a), np.ones_like(a)], axis=2)
    for k in range(1, col):
        verif[:, k * case - 1, :3] = (0.9, 0.3, 0.3)
    for k in range(1, rang):
        verif[k * case - 1, :, :3] = (0.9, 0.3, 0.3)
    base, ext = os.path.splitext(sortie)
    _ecrire_png(verif, base + "_verif" + ext)

    if col * case not in COTES_PERMIS or rang * case not in COTES_PERMIS:
        remarques.append("côtés hors 8/16/…/1024 px : Roblox redimensionne")
    if col == rang and col in (2, 4, 8):
        disposition = {"FlipbookLayout": f"Grid{col}x{col}"}
    else:
        disposition = {"FlipbookLayout": "Custom", "FlipbookSizeX": col, "FlipbookSizeY": rang}
    resultat = {
        "planche": sortie, "verif": base + "_verif" + ext, "taille": [col * case, rang * case],
        "images": n, "problemes": problemes, "remarques": remarques, "couverture": couverture,
        "roblox": dict(disposition, FlipbookMode="OneShot",
                       FlipbookFramerate=min(30, n), note="OneShot = toute la planche sur la vie de la particule"),
    }
    print("FLIPBOOK_OK " + json.dumps(resultat, ensure_ascii=False))
    return resultat


# ---------- Ligne de commande ----------

def _grille(texte):
    if "x" in texte.lower():
        a, b = texte.lower().split("x")
        return int(a), int(b)
    return int(texte), int(texte)


def _principal():
    import argparse
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="flipbook.py")
    p.add_argument("--effet", choices=["fumee", "explosion", "nuage_cartoon"], required=True)
    p.add_argument("--sortie", required=True)
    p.add_argument("--grille", default="4")
    p.add_argument("--case", type=int, default=256)
    p.add_argument("--graine", type=int, default=1)
    p.add_argument("--couleur", default="#ffffff")
    p.add_argument("--fondu", type=int, default=3)
    p.add_argument("--echantillons", type=int, default=24)
    a = p.parse_args(argv)
    col, rang = _grille(a.grille)
    scene(col, rang, a.case, a.echantillons)
    if a.effet == "fumee":
        fumee(a.graine)
    elif a.effet == "explosion":
        explosion(a.graine)
    else:
        nuage_cartoon(a.graine, a.couleur)
    rendre_planche(a.sortie, fondu=a.fondu)


if __name__ == "__main__":
    _principal()
