# Variantes de rareté d'un modèle (pets, œufs, objets à collectionner) : même maillage, mêmes os, autres couleurs.
#   "$BLENDER_EXE" -b Modeles/Chat.blend --factory-startup -Y --python "<dossier de ce skill>/raretes.py" -- [--raretes Gold,Diamond] [--garder Eyes,Mouth]
# ou dans un script :
#   import sys; sys.path.insert(0, r"<dossier de ce skill>"); import raretes
#   raretes.fabriquer(raretes=['Gold', 'Rainbow'], garder=['Eyes'])
# Écrit Modeles/Chat_Gold.blend, Chat_Diamond.blend… à côté du fichier ouvert (le .blend d'origine n'est pas modifié).
# Seule la couleur de base change : l'export de Lupo ne garde que la couleur (palette ou texture), pas le métal,
# la rugosité ni l'émission. Brillance, reflets et arc-en-ciel animé se font dans le jeu (skill effets-visuels).
# Couleurs unies (Base Color ou nœud RGB) et textures branchées directement sur Base Color (style Studs, Meshy)
# sont recolorées ; une texture est copiée (le .blend d'origine garde la sienne), la normal map est gardée.
import bpy
import colorsys
import json
import os
import sys

import numpy as np

# Dégradé par rareté : la clarté de chaque couleur (0 = noir, 1 = blanc) choisit sa teinte dans le dégradé,
# ce qui garde les contrastes du modèle (ventre clair, dos foncé…).
DEGRADES = {
    'Gold': ['#6b4300', '#d9a000', '#ffd84a', '#fff6c8'],  # plus clair qu'un « vrai » or : sans métal, l'or foncé paraît olive
    'Diamond': ['#24486b', '#5fb4e6', '#bff0ff', '#ffffff'],
    'Shadow': ['#07040c', '#1e1030', '#4b2a78', '#9a6be0'],
}
TOUTES = ['Gold', 'Diamond', 'Shadow', 'Rainbow', 'Neon']
NEONS = [0.83, 0.5, 0.25, 0.14]  # teintes : magenta, cyan, vert acide, jaune


def _lineaire(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def _hexa(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def _degrade(clarte, arrets):
    """clarte : tableau (N,) entre 0 et 1 → couleurs sRGB (N, 3) interpolées entre les arrêts."""
    pts = np.array([_hexa(a) for a in arrets])
    x = np.clip(clarte, 0, 1) * (len(pts) - 1)
    i = np.minimum(x.astype(int), len(pts) - 2)
    t = (x - i)[:, None]
    return pts[i] * (1 - t) + pts[i + 1] * t


def _clarte(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722])


def transformer(rgb, rarete, rang=0, nombre=1):
    """rgb : (N, 3) en sRGB 0-1 → (N, 3) recoloré. rang / nombre : place du matériau (pour Rainbow)."""
    rgb = np.asarray(rgb, dtype=float).reshape(-1, 3)
    if rarete in DEGRADES:
        L = _clarte(rgb)
        # le blanc s'arrête avant le haut du dégradé (sinon un pet clair devient presque blanc, pas doré)
        return _degrade(0.1 + 0.72 * L, DEGRADES[rarete])
    sortie = np.empty_like(rgb)
    for k, (r, g, b) in enumerate(rgb):
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if rarete == 'Rainbow':
            # une teinte par matériau, réparties sur tout le cercle ; la clarté d'origine est gardée
            h = (rang / max(nombre, 1)) % 1.0
            s, v = 0.75, 0.55 + 0.45 * v
        elif rarete == 'Neon':
            if s < 0.2:  # blanc, gris, beige : pas de vraie teinte → une couleur néon par matériau
                h = NEONS[rang % len(NEONS)]
            s, v = 1.0, 1.0 if v > 0.08 else 0.12  # couleurs saturées à fond, le noir reste sombre
        else:
            raise ValueError('rareté inconnue : %s (choix : %s)' % (rarete, ', '.join(TOUTES)))
        sortie[k] = colorsys.hsv_to_rgb(h, s, v)
    return sortie


def _source(entree):
    return entree.links[0].from_node if entree.is_linked else None


def _entree_couleur(m):
    """Entrée « couleur de base » du matériau (Principled, Emission, Diffuse), ou None."""
    nt = m.node_tree if m else None  # (pas `use_nodes` : dépréciée depuis Blender 5)
    if not nt:
        return None
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeBsdfPrincipled':
            return n.inputs['Base Color']
    for n in nt.nodes:
        if n.bl_idname in ('ShaderNodeEmission', 'ShaderNodeBsdfDiffuse'):
            return n.inputs['Color']
    return None


def _recolorer_image(im, rarete, rang, nombre, suffixe):
    neuve = im.copy()
    neuve.name = im.name + '_' + suffixe
    px = np.empty(len(im.pixels), dtype=np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    lin = im.is_float or im.colorspace_settings.name not in ('sRGB',)
    rgb = _srgb(px[:, :3]) if lin else px[:, :3]
    # une texture a beaucoup de couleurs : on recolore les teintes uniques (rapide) puis on les replace
    uniques, inverse = np.unique(np.round(rgb, 3), axis=0, return_inverse=True)
    neuf = transformer(uniques, rarete, rang, nombre)[inverse.ravel()]
    px[:, :3] = _lineaire(neuf) if lin else neuf
    neuve.pixels.foreach_set(px.ravel())
    neuve.pack()
    return neuve


def recolorer(rarete, garder=()):
    """Recolore tous les matériaux de la scène ouverte. Renvoie une fonction qui remet les couleurs d'origine."""
    garder = {g.lower() for g in garder}
    mats = sorted({s.material for ob in bpy.data.objects if ob.type == 'MESH' for s in ob.material_slots if s.material},
                  key=lambda m: m.name)
    mats = [m for m in mats if not any(g in m.name.lower() for g in garder)]
    annuler = []
    touches = []
    for rang, m in enumerate(mats):
        e = _entree_couleur(m)
        if e is None:
            continue
        s = _source(e)
        if s is None:  # couleur unie dans l'entrée
            ancien = tuple(e.default_value)
            rgb = transformer(_srgb(np.array(ancien[:3])), rarete, rang, len(mats))[0]
            e.default_value = (*_lineaire(rgb), ancien[3])
            annuler.append(lambda e=e, a=ancien: setattr(e, 'default_value', a))
        elif s.bl_idname == 'ShaderNodeRGB':
            sortie = s.outputs[0]
            ancien = tuple(sortie.default_value)
            rgb = transformer(_srgb(np.array(ancien[:3])), rarete, rang, len(mats))[0]
            sortie.default_value = (*_lineaire(rgb), ancien[3])
            annuler.append(lambda o=sortie, a=ancien: setattr(o, 'default_value', a))
        elif s.bl_idname == 'ShaderNodeTexImage' and s.image:
            ancienne = s.image
            s.image = _recolorer_image(ancienne, rarete, rang, len(mats), rarete)
            neuve = s.image
            annuler.append(lambda s=s, a=ancienne, n=neuve: (setattr(s, 'image', a), bpy.data.images.remove(n)))
        else:
            continue
        # couleur de l'aperçu Workbench (planche de verifier_modele.py)
        ancien_vp = tuple(m.diffuse_color)
        annuler.append(lambda m=m, a=ancien_vp: setattr(m, 'diffuse_color', a))
        touches.append(m.name)
    for m in {s.material for ob in bpy.data.objects if ob.type == 'MESH' for s in ob.material_slots if s.material}:
        e = _entree_couleur(m)
        if e is not None and not e.is_linked:
            if m.name not in touches:
                ancien_vp = tuple(m.diffuse_color)
                annuler.append(lambda m=m, a=ancien_vp: setattr(m, 'diffuse_color', a))
            m.diffuse_color = tuple(e.default_value)

    def remettre():
        for f in reversed(annuler):
            f()
    return touches, remettre


def fabriquer(raretes=None, garder=(), dossier=None):
    """Enregistre une copie du .blend ouvert par rareté (<nom>_<Rareté>.blend). Renvoie la liste des fichiers."""
    if not bpy.data.filepath:
        raise RuntimeError('ouvre d\'abord le .blend du modèle (blender -b Modeles/x.blend ...)')
    base = os.path.splitext(bpy.path.basename(bpy.data.filepath))[0]
    dossier = dossier or os.path.dirname(bpy.data.filepath)
    fichiers = []
    for r in raretes or TOUTES:
        touches, remettre = recolorer(r, garder)
        if not touches:
            remettre()
            raise RuntimeError('aucun matériau recolorable (couleur de base unie ou texture sur Base Color)')
        chemin = os.path.join(dossier, '%s_%s.blend' % (base, r))
        bpy.ops.wm.save_as_mainfile(filepath=chemin, copy=True)
        fichiers.append({'rarete': r, 'fichier': chemin, 'materiaux': touches})
        remettre()
    return fichiers


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'raretes': None, 'garder': ''}
    for i, a in enumerate(args[:-1]):
        if a in ('--raretes', '--garder'):
            o[a[2:]] = args[i + 1]
    try:
        r = fabriquer([x.strip() for x in o['raretes'].split(',')] if o['raretes'] else None,
                      [x.strip() for x in o['garder'].split(',') if x.strip()])
        print('RARETES_OK', json.dumps(r, ensure_ascii=False))
    except Exception as e:
        print('RARETES_ERREUR', e)
        sys.exit(1)
