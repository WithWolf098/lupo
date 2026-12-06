# Planches animées (flipbooks) rendues par Blender

Une planche = plusieurs images d'une animation (fumée qui gonfle, boule de feu, bouffée cartoon) rangées en grille dans un seul PNG. Le ParticleEmitter les joue l'une après l'autre : bien plus vivant qu'une texture fixe qui grossit. Il faut `BLENDER_EXE` (Blender installé, voir tes consignes).

## Quand en faire une
- **Oui** : fumée ou explosion « héros » (coup final, boss, explosion de baril), nuage cartoon d'un jeu au style dessin animé, effet qui revient souvent et doit être beau.
- **Non** : une étincelle, un flash, un anneau, une lueur → textures livrées avec Roblox (skill lupo:apercus) ; c'est gratuit, sans publication.
- Une planche ne remplace pas les couches de l'effet (flash, étincelles, anneau…) : elle remplace seulement la texture **d'une** couche, souvent le corps (fumée, boule de feu).

## Effets tout prêts (une commande, ~1 à 2 min)
```
"$BLENDER_EXE" -b --factory-startup --python "<dossier de ce skill>/flipbook.py" -- --effet fumee --sortie Planches/Fumee.png
```
| `--effet` | Résultat | Dans Roblox |
|---|---|---|
| `fumee` | bouffée blanche douce qui gonfle, se déchire, s'efface | `Color` = teinte voulue (grise, bleutée, verte…), `LightEmission` 0 |
| `explosion` | boule de feu jaune → orange → rouge, puis fumée sombre | `Color` **blanc** (couleurs déjà dans l'image), `LightEmission` 0 à 0,3 |
| `nuage_cartoon` | boules pleines en 2 tons qui jaillissent puis rétrécissent (style anime) | `--couleur "#hex"` pour la couleur ; `Color` blanc ; `LightEmission` 0 |

Options : `--grille 4` (4×4 = 16 images) ou `--grille 8x4` (32 images, 8 colonnes × 4 rangées) · `--case 256` (pixels par image ; colonnes × case ≤ 1024) · `--graine 2` (autre forme : fais 2 ou 3 graines et garde la plus belle) · `--fondu 3` (dernières images effacées) · `--echantillons 24`.

Repères : 4×4 en 256 px pour un effet courant ; 8×4 en 128 px pour une animation plus fluide mais moins détaillée (effet petit à l'écran) ; 8×8 en 128 px seulement pour un gros effet rare.

## Effet sur mesure (ton propre script)
```python
import sys; sys.path.append(r"<dossier de ce skill>"); import flipbook as fb
fb.scene(colonnes=4, rangees=4, case=256)       # vide la scène ; caméra orthographique depuis -Y, fond transparent
# ... construis l'effet autour de l'origine, dans le cube ±1 (la caméra voit ±1,1) ...
# ... anime-le des images 1 à fb.nombre_images() : fb.animer(objet, [(1, (0,0,0)), (16, (1,1,1))], chemin="scale")
#     ou une entrée de nœud : fb.animer(noeud.inputs["Strength"], [(1, 5.0), (16, 0.0)])
fb.rendre_planche("Planches/MonEffet.png")
```
- Tu peux réutiliser les fonctions toutes prêtes (`fb.fumee(graine)`, `fb.explosion(graine)`, `fb.nuage_cartoon(graine, "#hex")`) puis changer leurs nœuds avant `rendre_planche`.
- Lumière : la scène a un soleil en haut à gauche et une ambiance douce. Matières lumineuses : nœud Emission.
- Rendu Cycles sur le processeur (marche sans carte graphique, environ 3 à 6 s par image en 256 px pour un volume).

## Contrôle (obligatoire avant de publier)
La commande affiche `FLIPBOOK_OK {...}` :
- **problemes** (à corriger) : image vide (trou qui clignote en jeu), effet qui touche le bord de son image (coupé net en jeu), effet minuscule ;
- **remarques** (à juger) : effet qui remplit tout le cadre, fin plus grosse que le début ;
- **roblox** : les réglages à recopier (`FlipbookLayout`, `FlipbookSizeX` / `FlipbookSizeY` pour une grille non carrée, `FlipbookMode`, `FlipbookFramerate`).

Regarde **`<nom>_verif.png`** avec Read (la planche sur un damier, cases séparées par des traits) : l'animation doit se lire dans l'ordre de gauche à droite puis de haut en bas, sans saut brutal entre deux images voisines, et finir presque effacée. Corrige (graine, durée, taille) au plus 3 fois, puis montre ce que tu as.

Ce que `rendre_planche` fait déjà tout seul : l'alpha s'annule sur le pourtour de chaque image (`marge=0.06`) et les `fondu` dernières images s'effacent peu à peu. Ne refais pas ce travail dans ton script.

## Publier et brancher
1. `demander_validation(fichier="Planches/Fumee.png", message="Planche de fumée 4×4 pour l'explosion")` : après « Accepter », Lupo la publie et te donne son `rbxassetid`.
2. Dans le `.model.json` de l'effet, sur l'émetteur concerné :
```json
"Texture": "rbxassetid://<id>",
"FlipbookLayout": "Grid4x4",
"FlipbookMode": "OneShot",
"Lifetime": [0.9, 1.3]
```
   Grille non carrée : `"FlipbookLayout": "Custom", "FlipbookSizeX": 8, "FlipbookSizeY": 4`. `voir_effet` affiche la planche publiée.
3. Modes : `OneShot` = toute la planche une fois sur la vie de la particule (explosion, bouffée : **le bon choix par défaut**) ; `Loop` = en boucle à `FlipbookFramerate` images par seconde (30 au plus ; feu de camp, seulement si la planche boucle)  ; `PingPong` = aller-retour ; `Random` : rarement utile.
4. Avec `OneShot`, garde une courbe de `Transparency` qui finit à 1 sur l'émetteur : la planche s'efface déjà, la courbe évite tout « pop » restant. `Rotation` au hasard (`[0, 360]`) pour que deux bouffées ne se ressemblent pas (une couche noire jumelle, si tu en fais une, recopie cette même plage de `Rotation`).
5. **La planche `explosion` contient déjà sa fumée** (feu → fumée sombre qui s'efface). Une couche de fumée en plus ne doit **pas** la cacher : elle part après (`EmitDelay` ≥ 0,4 s), reste plus petite que la boule de feu au début et assez transparente (`Transparency` ≥ 0,6 au départ). Vu dans le vrai Studio : 12 bouffées sombres de 9 à 32 studs à `Transparency` 0,35, parties en même temps que le feu, ont fait un mur noir devant une boule de feu pourtant très belle seule. `voir_effet` dessine maintenant sur le ciel de jour de Studio (option `fond`), où ce défaut se voit : regarde que la boule reste visible sur les images du milieu.
6. **Planche invisible dans Studio** (aucune particule, alors que l'aperçu de Lupo la montre : il lit la copie locale de l'onglet Assets) : regarde ce que Lupo t'a dit à la publication et le texte de `voir_effet` (« encore en vérification chez Roblox » / « REFUSÉE »). Si Roblox vérifie encore, attends quelques minutes ; si elle est refusée, refais-la. **Acceptée mais invisible** : Studio a sans doute demandé l'image juste après la publication, avant qu'elle soit prête, et garde cet échec en mémoire jusqu'à sa fermeture (vu en essai : redémarrer Studio l'a fait apparaître). Demande à l'utilisateur de fermer et rouvrir Studio au lieu de changer les réglages de l'émetteur. `ContentProvider:PreloadAsync` n'est pas un bon test (il répond « Failure » même pour des images qui s'affichent).
7. `voir_effet` (deux planches, comme pour tout effet) montre la planche publiée sur ses particules : regarde que la boule de feu reste lisible au milieu des autres couches. Une planche ne remplace pas ce regard : `_verif.png` montre l'animation seule, pas l'effet assemblé.

## Règles Roblox (à respecter si tu fais une planche autrement)
- Côtés de l'image : 8, 16, 32, 64, 128, 256, 512 ou 1024 px (1024 au plus) ; grilles 2×2, 4×4, 8×8, ou `Custom` de 1 à 64 par côté.
- Aucune case vide ; l'alpha à 0 avant le bord de chaque case (sinon un trait ou une coupure visible).
- PNG transparent, couleurs « Standard » (pas AgX : couleurs ternies).
- Fumée et poussière **blanches** dans l'image (teintées par `Color` dans Roblox) ; seules les planches qui ont plusieurs couleurs (feu) les gardent dans l'image.
