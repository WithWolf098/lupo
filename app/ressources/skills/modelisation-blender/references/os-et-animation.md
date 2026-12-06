# Os, poids et animation (créature, mécanisme)

## D'abord : faut-il des os ?
- **Pièces rigides** (porte, coffre, tourelle, roue, robot en morceaux) : PAS d'os. Une pièce par partie mobile, origine sur l'axe (voir SKILL.md), et le jeu les fait bouger (Motor6D / TweenService côté Roblox, skill lupo:animation-procedurale).
- **Personnage humain** qui joue les animations de Roblox : rig R6 / R15 de Roblox (skill lupo:animations-personnage pour les animations). Pas d'armature maison.
- **Créature souple** (queue, tentacules, corps qui plie) : armature dans Blender.

## Pets : choisir un gabarit
Un pet qui suit le joueur est souvent **sans os** : pièces rigides (corps, tête, ailes, queue) que le jeu fait flotter, rebondir et tourner (skill lupo:animation-procedurale). C'est le plus léger et le plus sûr. Des os seulement si le corps doit **plier** (serpent, poisson, tentacules) ou si l'utilisateur veut une vraie marche.

| Gabarit | Pour | Os (noms à garder) | Déplacement |
|---|---|---|---|
| **Rebond** | slime, blob, œuf vivant, boule | aucun : le jeu écrase / étire | rebond |
| **Quadrupède** | chat, chien, dragon au sol | `Root`, `Hips`, `Spine_01`, `Chest`, `Neck`, `Head`, `Leg_FL_01`/`_02`, `Leg_FR_01`/`_02`, `Leg_BL_01`/`_02`, `Leg_BR_01`/`_02`, `Tail_01`…`_03` | marche |
| **Bipède** | ours debout, robot, petit humanoïde | `Root`, `Hips`, `Spine_01`, `Chest`, `Neck`, `Head`, `Arm_L_01`/`_02`, `Arm_R_01`/`_02`, `Leg_L_01`/`_02`, `Leg_R_01`/`_02` | marche |
| **Oiseau** | oiseau, chauve-souris, dragon volant | `Root`, `Body`, `Neck`, `Head`, `Wing_L_01`/`_02`, `Wing_R_01`/`_02`, `Tail_01` (pattes : 1 os chacune ou aucun) | vol (battements) |
| **Poisson** | poisson, requin, dauphin | `Root`, chaîne `Body_01`…`_04` de la tête à la queue, `Fin_L`, `Fin_R`, `TailFin` | nage (vague le long de la chaîne) |
| **Serpent** | serpent, ver, dragon chinois | `Root`, `Head`, chaîne `Spine_01`…`_08` | ondulation |
| **Méduse / calmar** | méduse, pieuvre, calmar | `Root`, `Bell` (ou `Body`), 4 à 8 chaînes `Tentacle_A_01`…`_03` | pulsation |

- Dis le gabarit dans le brief (ligne « Os »), avec la raison si ce n'est pas « sans os ».
- Clips d'un pet : `<Nom>_Idle` (2 s, 60 images, boucle) et un déplacement `<Nom>_Walk` / `_Fly` / `_Swim` / `_Slither` (boucle de 1 à 2 s, sur place). Battement d'ailes et ondulation : décaler la même rotation de quelques images d'un os au suivant de la chaîne (effet de vague).
- **Dans Roblox** (à vérifier au premier essai) : un FBX avec os arrive en MeshPart avec des `Bone` ; les clips importés doivent être **publiés par le même propriétaire que le jeu** (compte ou groupe), sinon Roblox ne les joue pas. Lupo ne publie pas encore les clips d'un FBX tout seul : dire à l'utilisateur de les publier depuis Studio (Animation Editor → Publish to Roblox), ou préférer le pet sans os.

## Armature
- Nom : `Armature_<Nom>`. Os en anglais : `Root`, `Spine_01`, `Neck`, `Head`, `Tail_01`…, côtés en suffixe `_L` / `_R`.
- Un seul os racine (`Root`) au sol, sous le centre du modèle. Chaîne simple : pas d'os inutiles (Roblox : moins d'os = plus léger).
- Roll des os à 0 pour l'axe de pliage (sinon l'os tourne de travers).
- Pas d'échelle sur les os dans la pose de repos, et **jamais de clé d'échelle** sur un os.
- Modificateur Armature **en premier** dans la pile du maillage.

## Poids
- Poids automatiques (`bpy.ops.object.parent_set(type='ARMATURE_AUTO')`) seulement comme point de départ ; ou poids calculés par distance avec une zone de fondu (0,25 à 0,3 de la longueur de l'os, en douceur).
- **4 os au plus par sommet**, poids normalisés (somme 1). Jamais de passage net 1 / 0 au milieu d'un pli : fondu sur quelques boucles.
- Assez de boucles aux articulations (3 autour d'un coude ou d'un genou), sinon le pli s'écrase.
- Tester : pose de repos, membres levés au maximum, accroupi, cou tourné. Regarde chaque pose avec `verifier_modele.py --rendus` (pose appliquée temporairement).

## Animation
- 30 images / s. Marche 24–32 images, course 16–24, attente (idle) 60–120 en boucle.
- Poses clés de marche : contact (0 et 12), descente (3 et 15), passage (6 et 18), montée (9 et 21) sur un cycle de 24.
- Bloquer d'abord en interpolation constante, puis passer en Bézier. Pas d'interpolation linéaire sur un mouvement vivant.
- Boucle : la dernière image = la première (couture invisible). Sur place (pas d'avancée de `Root`) sauf demande.
- Une action par mouvement, nommée `<Nom>_<Action>` (`Wolf_Walk`), poussée dans une piste NLA ; une seule active à l'export.
