---
name: modelisation-blender
description: Modéliser un objet 3D pour Roblox avec Blender (bpy, sans fenêtre) — style 3D du jeu (Studs, Low poly, Voxel, Blocky, Cartoon ; modules voxels.py et studs.py), brief avant de commencer (taille en studs, budget de triangles, pièces mobiles et pivots), budgets low poly, construction pièce par pièce sans pièce qui flotte, couleurs unies, pièges de l'API bpy 4.2 à 5.x, contrôle automatique du modèle (verifier_modele.py : triangles, sol, trous, normales, pièces flottantes) et planche de rendus face / côté / trois-quarts / dessus pour le regarder soi-même, budgets des jeux de collection (pet, œuf), variantes de rareté Gold / Diamond / Shadow / Rainbow / Neon (raretes.py), gabarits d'os des pets (quadrupède, oiseau, poisson, serpent…). À charger AVANT d'écrire un script Blender qui crée ou modifie un modèle (prop, arme, meuble, bâtiment, véhicule, créature, pet, œuf, décor), ou pour corriger un modèle qui a l'air faux.
---

# Modélisation Blender pour Roblox

Blender tourne sans fenêtre (`"$BLENDER_EXE" -b --python script.py`). Les `.blend` vont dans `Modeles/` du projet. Lupo s'occupe de l'export vers Roblox (FBX, shaders cartoon cuits en texture, couleurs unies passées dans une petite image palette car Roblox ignore les couleurs d'un FBX, 1 unité = 1 stud ; Roblox ne garde qu'une image par pièce : un objet qui mélange une texture et autre chose est cuit en une seule texture) : garde un `.blend` propre, n'applique pas les modificateurs toi-même sauf besoin.

## 1. Le brief, avant le premier script
Écris ces lignes dans ta réponse (et en commentaire en tête du script) :
```
Objet : <quoi> — rôle : héros (vu de près) / normal / décor
Taille : <L × l × h> studs (perso Roblox ≈ 5 de haut, porte ≥ 7–8 de haut et 4 de large)
Budget : <N> triangles (tableau ci-dessous), <N> matériaux
Pièces : <liste> ; mobiles : <pièce → pivot (charnière, axe de roue, épaule…)>
Os : aucun / pièces rigides animées par le jeu / armature (créature, personnage) → references/os-et-animation.md
Couleurs : 3 à 6 couleurs en hexadécimal
```
**Modèle complexe** (personnage, créature, véhicule, bâtiment, 5 pièces ou plus) : montre le brief et attends l'accord avant de modéliser. **Objet simple** : écris le brief et continue.

## 2. Budgets low poly (triangles)
| Objet | Triangles |
|---|---|
| petit objet (pièce, potion, outil) | 50–500 |
| meuble, prop normal | 200–1 500 |
| prop héros (arme principale, coffre vu de près) | 1 000–3 000 |
| module de décor (mur, rocher, arbre) | 100–800 |
| personnage, créature | 1 000–5 000 |
| véhicule | 2 000–8 000 |

Plafond Lupo : **10 000 pour tout le modèle**. Roblox refuse un maillage de plus de **20 000**. Matériaux : 1 à 3 pour un prop, 8 au plus. Ne dépasse jamais un budget « juste un peu » : simplifie.

**Jeux de collection** (simulateur de pets, œufs, tycoon) : beaucoup d'exemplaires à l'écran en même temps (chaque joueur suit 3 à 8 pets), donc budgets plus serrés. Repères (plafonds du générateur Proppo, à prendre comme maxima, pas comme cible) :
| Type | Triangles | Texture (si texture) | Taille par défaut |
|---|---|---|---|
| pet qui suit le joueur | 4 000 (jeu surtout mobile : **2 000**) | 512 px | ~3 studs de haut |
| œuf | 1 500 | 512 px | ~3,5 studs de haut |
| objet tenu (outil, épée, gemme) | 3 000 | 512 px | — |
| prop de décor / dropper de tycoon | 6 000 | 1024 px | — |
| personnage (PNJ, boss) | 10 000 | 1024 px | — |

Le pivot d'un pet ou d'un œuf est **en bas au centre** (posé au sol, voir 3.5) : le jeu le place au sol sans calcul. Variantes Gold / Diamond / Shadow / Rainbow / Neon d'un même pet : section 5.

## 3. Construire
1. **Silhouette d'abord** (grandes formes), puis formes secondaires, puis petits détails. Pas de détail avant que la silhouette soit juste.
2. **Pièce par pièce**, chaque pièce = un objet nommé en anglais (`Blade`, `Handle`, `Wheel_FL`) : jamais `Cube.001`. Les noms deviennent les pièces dans Roblox et dans l'aperçu de Lupo.
3. **Rien ne flotte** : une pièce qui en touche une autre s'y enfonce de 0,05 à 0,3 stud. Chaînes (queue, câble, colonne) : segments qui se chevauchent d'environ 0,3 stud, angle régulier.
4. **Pièce mobile = objet séparé**, origine sur son axe de rotation (charnière de porte, centre de roue, base du couvercle). Décide « pièce rigide ou os » avant de fusionner quoi que ce soit.
5. **Modèle entier** : posé sur le sol (bas à z = 0), centré en x / y, l'avant tourné vers **-Y** (vue de face de Blender).
6. **Style low poly** : pas de subdivision, biseau à 0 ou 1 segment (0,02 à 0,1 stud), ombrage plat par défaut, peu de segments (cylindre 8 à 16 côtés, 24 pour un objet héros rond), faces plates fusionnées.
7. **Ordre des modificateurs** : Mirror → Array → Solidify → Boolean → Bevel → Weighted Normal. Garde-les actifs (Lupo les applique à l'export). Booléen : solveur EXACT, découpeur un peu plus grand (×1,01) que le trou voulu, supprime ou cache le découpeur.
8. **Couleurs** : Principled BSDF à couleur unie, un matériau partagé par couleur (nommé en anglais : `Wood`, `Gold`). Jamais de noir pur (au moins 0,02). **Seule la couleur arrive dans Roblox** (ni métal, ni rugosité, ni émission) : Metallic et Emission ne servent qu'à l'aperçu. Une pièce qui doit briller dans le jeu = **son propre matériau** (pièce séparée), pour que le jeu puisse lui donner `Material = Neon`, une `PointLight` ou des particules (lupo:effets-visuels).
9. **Pas de studs en géométrie** : les studs (plots Lego) d'une brique, d'une dalle ou d'un sol sont une texture / une normal map dans Roblox, jamais des cylindres. N'en modélise pas : ils coûtent des triangles pour rien. **Si l'utilisateur demande les plots** : dis-lui en une ligne qu'une texture de plots est plus légère (surtout s'il y aura beaucoup de briques), puis fais ce qu'il choisit. Plots en 3D voulus (un objet seul, vu de près) : cylindres de 8 à 12 côtés enfoncés de 0,05 stud, fusionnés en un seul objet.
10. **Ce qui fait « fait par une IA »** : évite les sphères posées partout (yeux, boutons, articulations, boules d'énergie) et les bandes néon (liserés émissifs le long des arêtes). Préfère des formes taillées (biseau, facettes) ; un liseré qui brille n'est pas un décor par défaut, seulement s'il a un rôle (voir 8).
11. **Palette tirée d'une référence** : si l'utilisateur donne une image de référence, mesure les couleurs dessus (pipette, ou lecture des pixels dominants de l'image) au lieu de les inventer, puis écris les 3 à 6 hexadécimaux dans le brief. Sans image, choisis-les à la main comme avant.
12. **Idée optionnelle, volume sans lumière** : cuire l'ambient occlusion (AO) dans une texture ou une couleur de sommet assombrit les creux et donne du relief même sans éclairage. À n'essayer que pour un prop héros ; Lupo n'en cuit pas lui-même (à l'export il ne cuit que les shaders cartoon, en émission), donc ne le promets pas dans l'export sans l'avoir testé.

**Style 3D du jeu** (Studs, Low poly, Voxel, Blocky, Cartoon : rappelé dans tes consignes) : ses règles passent avant les points 1 à 12 ci-dessus. Lis [references/styles.md](references/styles.md) avant de modéliser ; modules `voxels.py` et `studs.py` dans ce dossier.

Pièges de l'API bpy (Blender 4.2 à 5.x) : [references/pieges-bpy.md](references/pieges-bpy.md). Lis-le avant ton premier script.
Os, poids et animation d'une créature ou d'un mécanisme : [references/os-et-animation.md](references/os-et-animation.md).

## 4. Vérifier (obligatoire avant de dire que c'est fini)
```
"$BLENDER_EXE" -b Modeles/<nom>.blend --factory-startup -Y --python "<dossier de ce skill>/verifier_modele.py" -- --rendus Modeles/<nom>_verif
```
(`--entree fichier.glb` à la place du `.blend` pour un GLB / FBX / OBJ ; `--budget 3000` pour ton budget du brief.)
- La ligne `VERIF_OK {...}` donne : triangles, taille en studs, **problemes** (à corriger : budget, sol, pièces qui flottent, trous, normales inversées, échelle négative) et **remarques** (à juger : doublons, noms par défaut, pièces sans matériau…).
- `--rendus` fabrique `planche.png` : en haut face et côté droit, en bas trois-quarts et dessus (vue orthographique, faces arrière cachées : un trou ou des normales inversées se voient). **Regarde-la avec Read.**
- Boucle : liste au plus **5 écarts** (dans l'ordre : proportions, silhouette, pièces qui flottent ou se traversent, couleurs, détails), corrige, refais la vérification. **3 passes au plus**, puis montre ce que tu as.
- Verdict à donner à l'utilisateur, en une ligne : **prêt**, **prêt avec remarques** (lesquelles), ou **à refaire** (pourquoi). Jamais « prêt » sans avoir regardé la planche, ni avec un problème restant (sauf accord de l'utilisateur).
- Puis `montrer_modele` (aperçu 3D dans Lupo + entrée dans l'onglet Assets) et `demander_validation` avant de l'utiliser dans le jeu.

## 5. Variantes de rareté (pets, œufs, objets à collectionner)
Le même modèle en **Gold, Diamond, Shadow, Rainbow, Neon** : même maillage, mêmes pièces et mêmes os, seules les couleurs changent. Ne remodélise jamais une variante.
```
"$BLENDER_EXE" -b Modeles/<nom>.blend --factory-startup -Y --python "<dossier de ce skill>/raretes.py" -- --raretes Gold,Rainbow --garder Eyes,Mouth
```
- Sans `--raretes` : les 5. `--garder` : matériaux à ne pas toucher (yeux, bouche : un pet doré garde ses yeux noirs ; le nom du matériau contient le mot).
- Écrit `<nom>_Gold.blend`, `<nom>_Rainbow.blend`… à côté du modèle (l'original n'est pas modifié) ; la ligne `RARETES_OK [...]` liste les fichiers et les matériaux recolorés. Recolore les couleurs unies et les textures branchées sur Base Color (style Studs, modèles Meshy).
- Gold / Diamond / Shadow : la clarté de chaque couleur choisit sa teinte dans un dégradé (les contrastes clair / foncé restent). Rainbow : une teinte par matériau. Neon : couleurs saturées à fond.
- ⚠ Deux couleurs de **même clarté** mais de teintes différentes (nez rose sur fourrure orange, intérieur d'oreille) donnent la **même** couleur en Gold / Diamond / Shadow : le détail disparaît. Sur la planche, si un petit détail se fond dans le corps, relance avec ce matériau dans `--garder` (ex. `--garder Eyes,Nose`).
- **Seule la couleur part chez Roblox** (l'export ne garde ni le métal ni l'émission) : l'éclat d'un Gold, la lueur d'un Neon ou un arc-en-ciel qui défile se font **dans le jeu** (particules, `Highlight`, `PointLight` : skill lupo:effets-visuels).
- Ensuite pour chaque variante : vérification (section 4, planche regardée), `montrer_modele`, `demander_validation`.

## Pièges de l'import dans Roblox (repères RoClicks, à vérifier)
- **Orientation d'un glTF / GLB** : RoClicks signale qu'un glTF importé dans Roblox arrive tourné de 180° sur Y. Lupo exporte en **FBX** (`axis_forward='-Z'`, `axis_up='Y'`) et `export_roblox.py` ne compense aucun 180° : tout modèle (`.blend`, ou GLB du bouton « Créer ») passe par ce FBX avant Roblox. Le point ne concerne donc qu'un GLB envoyé à Roblox sans passer par Lupo : à vérifier au premier import. Regarde de quel côté est l'avant du modèle importé avant de dire qu'il est bon.
- **EditableMesh** (maillage fabriqué par script, pas importé) : créé côté **serveur**, il apparaît en **boîtes blanches** chez les clients, et en playtest la mémoire est partagée entre serveur et client. À connaître : pour un modèle fixe, importe le fichier (FBX) au lieu de fabriquer un EditableMesh ; si tu en utilises un, teste-le avec un 2e joueur (Lupo ne le vérifie pas) et garde 20 000 triangles au plus.

## Modifier un modèle existant
Ouvre le `.blend` existant (`"$BLENDER_EXE" -b Modeles/x.blend --python modif.py`, puis `bpy.ops.wm.save_mainfile()`) au lieu de tout refaire. Inspecte d'abord (objets, tailles, matériaux) avant de changer quoi que ce soit.
