# Styles 3D du jeu

Chaque projet a **un** style 3D (noté par Lupo dans `.logiciel/style3d.json`, rappelé dans tes consignes) : c'est la **forme** de la direction artistique (DA) du jeu, et tous les modèles du jeu la suivent, pour que le jeu reste cohérent. Elle est choisie avec le thème sur la carte de `choisir_da` avant la première création visuelle, ou changée avec `definir_da` si l'utilisateur le demande. Les couleurs du modèle viennent de la palette de la DA (nuances permises) et ses détails du thème (bois et fer en moyen-âge, métal et bandes lumineuses en futuriste). Un modèle « pour ce modèle seulement » peut avoir un autre style : suis ce que dit la réponse de `chercher_exemples`.

Les règles d'un style **passent avant** celles du SKILL.md (biseaux, ombrage, matériaux). Le reste du skill s'applique toujours : brief, pièces nommées en anglais, rien ne flotte, posé au sol, avant vers -Y, contrôle et planche.

**Modules Python** (dans le dossier de ce skill) : ajoute en tête du script
```python
import sys
sys.path.insert(0, r"<dossier de ce skill>")
import voxels   # style Voxel
import studs    # style Studs
```
(Le bouton « Créer » de Lupo les trouve déjà tout seul.)

**Refaire un exemple dans un style** : garde la silhouette, les proportions, les pièces et les couleurs de l'exemple, mais construis-le avec les règles du style (une épée réaliste en Voxel = la même épée en cubes ; un coffre low poly en Studs = des blocs à plots).

## Studs
Le look Roblox classique : blocs à arêtes vives, plots carrés à coins arrondis en relief sur les grandes faces.
- Formes : boîtes et prismes simples, **pas de biseau, pas de rondeurs, pas de sphères**. Dimensions en studs entiers ou demi-studs de préférence (les plots tombent juste).
- Plots = **texture + normal map**, jamais de géométrie : `mat = studs.materiau('Wood', '#8a5a34')` (une image déjà teintée par couleur ; l'export de Lupo la garde telle quelle).
- Petites pièces (moins de 1 stud d'épaisseur), détails, métal : `studs.lisse('Gold', '#e8b931')` ou `studs.lisse('Steel', '#9aa3ad', metal=1.0)`, sans plots (des plots coupés font brouillon).
- **Après** avoir placé et dimensionné chaque objet à plots (sommets à leur place, échelle appliquée) : `studs.uv(obj)`. Sans ça la tuile est étirée. Les modificateurs ne sont pas pris en compte : applique-les avant si la forme change.
- **Un seul matériau par objet** : Roblox ne garde qu'une image par MeshPart. Un objet qui mélange bois à plots + or (ou deux bois à plots) est cuit par Lupo en une seule texture : couleurs justes, mais **relief perdu** (avertissement à l'export). Serrure, coins dorés, bandes = objets séparés.
- Budget très bas (un bloc = 12 triangles) : 50 à 600 pour un prop.
- Limite : la couleur d'une pièce à plots est dans son image ; pour la changer, refais le matériau avec la nouvelle couleur (le panneau Apparence de Lupo ne peut pas la teinter).
- Vérifié dans Studio (2026-11-29) : le FBX garde l'image et la normal map (SurfaceAppearance), 1 plot = 1 stud, relief visible. Les textures mettent quelques secondes à s'afficher après l'insertion.

**Parts de la map** (sol, murs, plateformes faits dans Studio, pas dans Blender) : appelle une fois l'outil `materiau_studs` (MaterialVariant « Studs » dans MaterialService, même tuile), puis sur chaque Part : `Material = Plastic`, `MaterialVariant = "Studs"`, `Color` = la couleur voulue (la tuile est teintée par la couleur de la Part). Tailles en studs entiers. Toutes les faces portent des plots ; pour des plots seulement sur le dessus (look rétro, plus petits), `TopSurface = Enum.SurfaceType.Studs` sans MaterialVariant marche encore.

## Low poly
- Formes simples à facettes visibles, ombrage plat, biseau 0 ou 1 segment (0,02 à 0,1 stud), cylindres de 6 à 12 côtés.
- Couleurs unies (Principled BSDF), 3 à 6, sans texture. C'est le style par défaut du SKILL.md.

## Voxel
Pixel art en 3D : uniquement des cubes de couleur sur une grille.
- Chaque pièce = un dictionnaire `{(x, y, z): 'Couleur'}` en entiers, puis `voxels.construire('Body', vox, palette, taille=0.25, pivot=None)`.
  - `palette = {'Wood': '#8a5a34', ...}` : clés en anglais, elles deviennent les noms des matériaux.
  - `pivot` = origine d'une pièce mobile en coordonnées de grille (charnière d'un couvercle : `(0, Y1 + 1, hauteur_du_corps)`).
  - Le module ne garde que les faces visibles, soude les sommets (maillage fermé) et fusionne les faces plates de même couleur (un coffre de 16 × 11 × 12 voxels : environ 560 triangles).
- Remplis des volumes avec des boucles ; symétrie gauche-droite en reprenant x et `-x - 1`. Formes arrondies : teste `x² + y² <= r²` sur le centre de chaque voxel.
- Taille du voxel : 0,25 stud pour un prop (12 à 24 voxels de large), 0,5 pour un gros décor ou un bâtiment. Même taille pour tous les modèles du jeu.
- Palette de 4 à 8 couleurs avec 2 ou 3 nuances d'une même teinte (lignes de planches, bords plus foncés, reflets) : c'est ce qui donne le relief. Pas de dégradé fin.
- Posé au sol : rangée z = 0 en bas. Centré : x de `-L/2` à `L/2 - 1` (même chose en y). L'avant vers -Y.

## Blocky
Pièces Roblox modernes, lisses.
- Boîtes, cylindres et coins simples, comme assemblés avec des pièces Roblox ; silhouette nette.
- Biseau léger : modificateur Bevel 0,04 à 0,08 stud, 2 segments. Ombrage lisse à arêtes vives : `obj.data.shade_smooth()` puis `obj.data.set_sharp_from_angle(angle=math.radians(30))`.
- Couleurs vives unies, rugosité 0,3 à 0,4 (plastique). Pas de plots, pas de texture, pas de facettes visibles.

## Cartoon
Formes rondes et gonflées.
- Proportions exagérées : pièces importantes plus grosses, base large, peu de détails mais gros.
- Gros biseaux (Bevel 0,15 à 0,35 stud, 4 à 5 segments), ombrage lisse, cylindres de 16 à 24 côtés.
- Couleurs vives et saturées (pas de gris terne), 3 à 6, sans texture. Budget un peu plus haut : 600 à 3 000 triangles pour un prop.
