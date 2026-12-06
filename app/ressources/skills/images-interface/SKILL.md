---
name: images-interface
description: LA façon de faire toute interface Roblox dans Lupo — boutique, menu, HUD, fenêtre, inventaire, liste qui défile, icônes — dessinée dans l'éditeur d'images de Lupo comme dans Figma (retoucher_image) puis transformée en vrai écran Roblox (image_vers_ecran). À charger pour toute demande d'interface, avant d'écrire la moindre ligne de code d'interface.
---

# Les interfaces se dessinent dans l'éditeur d'images

**Règle (choix de l'utilisateur) : l'apparence d'une interface se fait TOUJOURS dans l'éditeur d'images, jamais en code.** Pas de `.model.json` écrit à la main ou par un script, pas de cadres créés en TypeScript, pas de React pour dessiner. L'utilisateur retrouve ton dessin dans l'onglet Images et peut le retoucher lui-même.

Le code ne fait que **brancher** l'écran dessiné : retrouver les objets par leur nom, changer les textes qui bougent (prix, argent, minuteur), montrer / cacher, réagir aux clics, cloner une carte modèle si la liste change en cours de partie.

| Besoin | Comment |
|---|---|
| Écran (menu, boutique, HUD, victoire…) | **A. Maquette → écran** : tout le dessin dans un document, puis `image_vers_ecran` |
| Liste qui défile (boutique de 8 pioches, inventaire) | **A** + un groupe **`Defilement…`** masqué par un rectangle (voir plus bas) |
| Liste qui change en jeu (inventaire du joueur) | **A** avec UNE carte modèle dans la zone qui défile ; le code la clone (aucun style en code) |
| Icônes, illustrations (pioche, pièce, potion) | Un document par icône, puis posée dans l'écran avec l'op `image` |
| Bouton / cadre qui s'étire, utilisé ailleurs que dans un écran dessiné | **B. 9-slice** |

## Règles qui comptent

- **Toile = écran 1920×1080.** L'écran exporté fait sur l'écran du joueur la même part qu'un dessin de cette taille sur 1920×1080 (il garde ses proportions). Un téléphone en paysage ≈ 850 pt de large : **tout est environ 2,3 fois plus petit qu'à 1920**. Donc sur la toile : boutons d'au moins **100 px** de haut, texte d'au moins **32 px**, marges de 24 à 48 px. Une fenêtre fait souvent 1000 à 1400 px de large.
- **Nomme chaque calque** (`nom`), en PascalCase sans accent ni espace : ce nom devient le nom de l'objet Roblox que le code cherche (`Titre`, `BoutonAcheter1`, `Prix1`, `IconeFermer`). Noms uniques. Les opérations de mise en page visent les calques par ce nom.
- **Bouton = nom qui commence par `Bouton`** (ou `Button`, `Btn`) : le calque devient un `TextButton` / `ImageButton` (événement `Activated`). Un **groupe** `BoutonAcheter1` (fond + icône + texte) devient un seul bouton cliquable en entier.
- **Préfère le natif** : rectangles (coins arrondis, dégradé linéaire, contour), cercles, textes et groupes deviennent de vrais objets Roblox (légers, nets à toutes les tailles, texte modifiable par le code et traduisible). Deviennent des **images envoyées sur Roblox** : étoiles / polygones, ombres, flou, masques, modes de fusion, ellipses pas rondes, images. Garde ces effets pour ce qui en vaut la peine (icône, décor), pas pour chaque bouton.
- Textes qui changent en jeu (prix, argent, minuteur) : **toujours un calque texte natif**, jamais dans une image.
- Polices : celles de l'outil (Luckiest Guy, Fredoka One, Bangers… — les mêmes existent dans Roblox). Style : la **direction artistique du jeu** (forme, thème, palette : dans tes consignes) passe en premier ; puis le skill `lupo:interfaces` (palette courte, une police, espacements multiples de 4, pas de néon sauf si la DA le veut).

## A. Maquette → écran Roblox

1. `retoucher_image` avec `nouvelle` (taille de la fenêtre, fond transparent), `sortie: "Images/Ecrans/Boutique.png"`.
   - Pose les éléments : `forme` / `texte` / `image`, avec `nom`.
   - **Liste de cartes (boutique, inventaire) = composant + disposition auto** :
     1. Une carte : `FondCarte` (rectangle, nom qui commence par `Fond`), `Icone`, `Nom`, `Prix`, `BoutonAcheter` → `grouper` en `Carte`, puis `{ "op": "disposition", "calque": "Carte", "sens": "colonne", "espace": 12, "marge": 20 }` (le fond s'adapte au contenu).
     2. `{ "op": "composant", "calque": "Carte" }`, puis une `instance` par article : `{ "op": "instance", "composant": "Carte", "nom": "Carte2", "textes": { "Nom": "Pioche en or", "Prix": "250" }, "images": { "Icone": "Images/Icones/PiocheOr.png" } }`.
     3. `grouper` le fond de la liste (`FondListe`, tout en bas) + les cartes en `Liste`, puis `disposition` `ligne` (ou `grille` + `colonnes`) : tout se range seul, et reste rangé après chaque opération.
     4. Pour changer le style de toutes les cartes : `modifier` un calque du **composant** (`Prix`, `FondCarte`…) → toutes les instances suivent, en gardant leurs textes / images. Les calques des instances ont les mêmes noms que ceux du composant : « Prix » vise celui du composant ; pour une instance, opération `instance` avec `calque: "Carte2"`.
     Dans l'écran Roblox, un groupe disposé devient un Frame avec `UIListLayout` / `UIGridLayout` (avec un fond : `Liste.FondListe` + `Liste.Contenu` qui contient la disposition et les cartes) : le code peut **cloner une carte** dans `Contenu`, elle se range seule (`LayoutOrder`).
   - Sans composant : `dupliquer` → `Offre2`, `Offre3` (enfants renommés tout seuls, `Prix1` → `Prix2`), puis `distribuer` / `aligner`. Dupliquer un composant ou une instance donne une instance.
   - `aligner` avec `sur: "toile"` + `marge` pour coller un bouton fermer en haut à droite.
   - **États d'un bouton** (variantes de Figma) : `{ "op": "etat_bouton", "calque": "BoutonAcheter", "etat": "survol" }` (aussi `appuye`, `desactive`, `selectionne`) ajoute un calque « État Survol » = copie du bouton déjà un peu changée (plus clair / plus sombre et plus petit / gris / liseré doré). Caché sur l'aperçu principal, mais `retoucher_image` renvoie une **2e image** : chaque bouton à états, normal + chaque état côte à côte (vérifie que chaque état se distingue et reste lisible). Retouche-le par chemin : `{ "op": "modifier", "calque": "BoutonAcheter/État Survol/FondAcheter", "couleur": "#…" }`. Sur une carte en composant, mets les états sur le bouton **du composant** (les instances suivent). Utile surtout : `desactive` (achat trop cher) et `selectionne` (onglet ouvert) ; survol / appui seulement si l'animation `LupoAnim` / `LupoSurvol` ne suffit pas.
   - `masque` : une image dans un rond / un rectangle arrondi (`forme` = le calque qui découpe).
   - `modifier` pour corriger (position = centre, taille, ordre, couleur, texte).
2. Lis la liste des calques renvoyée (centre et taille de chacun) et regarde l'aperçu. Corrige avec `document: "<id>"` (l'id est dans le résultat) : le document est repris, pas refait.
3. `image_vers_ecran(document, nom: "Boutique")` → `src/StarterGui/Boutique.model.json` (ou le dossier de StarterGui du projet), déclaré dans default.project.json. L'utilisateur doit l'autoriser (images envoyées sur Roblox avec sa clé). Un écran du même nom est **remplacé**.
4. `voir_ecran` sur ce fichier (téléphone + ordinateur) : boutons trop petits, texte illisible, objets cachés par le joystick → corrige le document et ré-exporte.
5. Ensuite, dans le `.model.json` : ajoute les attributs `Lupo*` des boutons (sons, animations, ouvrir / fermer — skill `lupo:apercus`) et `Visible: false` sur les fenêtres fermées au départ. **Une ré-exportation efface ces ajouts** : exporte d'abord, retouche le fichier à la fin.
6. Code : le ScreenGui s'appelle `Boutique`, son cadre `Cadre`, puis les calques et groupes dans le même ordre (`Boutique.Cadre.Offres.Offre1.BoutonAcheter1`). Branche `Activated`, mets les vrais prix dans les textes, le serveur vérifie (skill `lupo:serveur-securise`). Boutons avec états : branche le module `BoutonsLupo` (skill `lupo:apercus`), puis `bouton.SetAttribute("LupoEtat", "desactive")` quand l'achat est impossible (enlève-le avec `undefined` / `nil`), `"selectionne"` pour l'onglet ouvert. Les calques d'état sont des enfants du bouton : ne les cherche pas avec `FindFirstChild("FondAcheter")` (prends l'aspect normal, ou le chemin complet).

Effets : `contour` et `ombre` acceptent une **liste** (ex. titre `contour: [{ "taille": 6, "couleur": "#ffffff" }, { "taille": 8, "couleur": "#111111" }]`, `ombre: [ombre portée, lueur]`) ; plusieurs contours ou ombres = calque envoyé en image. Image trop petite ou floue (icône générée en 256 px) : `{ "op": "agrandir", "facteur": 4 }` (IA, plus net). Style « dessin plat » : `{ "op": "vectoriser", "couleurs": 24 }`.

Limites : hors des groupes disposés, positions figées en proportions. Survol / appui : l'animation des attributs `Lupo*` (ou un Tween) suffit en général ; un aspect dessiné seulement par `etat_bouton` (plus haut). Les calques cachés ne sont pas exportés.

## Zone qui défile (`Defilement…`)

Un **groupe dont le nom commence par `Defilement`** (ou `Scroll`) et qui a un **masque rectangle** devient un `ScrollingFrame` : le rectangle = la partie visible, tout ce qui dépasse à droite ou en bas se fait défiler (molette, doigt) avec une **barre de défilement** visible (12 px, claire).
1. Dessine TOUS les éléments à la suite, même hors de la toile (ex. 8 colonnes de 300 px avec 24 px d'écart = 2 568 px de large dans une fenêtre de 1 400 px) : `dupliquer` + `distribuer` avec `espace`.
2. `grouper` les éléments → `DefilementPioches`.
3. Une `forme` rectangle (couleur quelconque, elle ne se voit pas) qui couvre la zone visible, nommée `ZoneVisible`, puis `{ "op": "masque", "calque": "DefilementPioches", "forme": "ZoneVisible" }`. Le rectangle doit commencer au bord gauche / haut du contenu (ce qui est à gauche ou au-dessus ne se verrait jamais) et rester droit.
4. Laisse ~20 px libres en bas (ou à droite) de la zone pour la barre.
L'aperçu de `retoucher_image` montre la position de départ ; la liste des calques donne la taille du contenu. Liste qui change en jeu : une seule carte modèle dans la zone ; le code la clone et met `CanvasSize` à jour.

## Icônes et illustrations dans un écran

**Une série se fait en deux temps** (8 pioches, 5 monnaies, 4 onglets…) :
1. Dessine **une seule** icône (la plus représentative, ex. la pioche en fer), regarde l'aperçu, puis `demander_validation` sur CE seul PNG, avec un message qui dit que les autres suivront dans le même style. Ne fabrique pas encore les autres.
2. « Refaire » → corrige ce modèle et redemande. « Accepter » → fais toutes les autres à partir de ce modèle (`document: "<id du modèle>"` + `copier: true` → nouveau document à chaque fois, le modèle reste intact ; `modifier` pour changer seulement les couleurs / le détail qui distingue ; nouvelle `sortie` à chaque fois), puis montre la série entière en une fois.
Même chose pour les colonnes ou cartes d'un écran : finis et fais valider une colonne avant de la `dupliquer`.

Dessine chaque icône dans **son propre document** (512×512, fond transparent : formes + `angle`, `contour`, `ombre`, ou une `entree` dont tu retires le fond), `sortie: "Images/Icones/PiocheFer.png"`. Puis dans l'écran : `{ "op": "image", "fichier": "Images/Icones/PiocheFer.png", "nom": "IconePiocheFer", "x": …, "y": …, "largeur": 200 }`. À l'export, chaque image est envoyée une seule fois sur Roblox (même PNG = même id). Une série d'icônes : même taille, même contour, même ombre, même angle.

## B. Pièces détachées (9-slice)

**Fond de bouton ou de fenêtre qui s'étire (9-slice)** : les coins gardent leur forme, les bords et le centre s'étirent, une seule image sert pour toutes les tailles.
1. `retoucher_image` : toile carrée (128 à 256 px), un `rectangle` qui remplit la toile (coins arrondis, contour, dégradé…), puis `{ "op": "slice", "gauche": 40, "haut": 40 }` — bord = rayon des coins + épaisseur du contour + 2 px. Rien de détaillé au milieu (il s'étire).
2. Le résultat donne le `SliceCenter` (ex. `Rect.new(40, 40, 216, 216)`).
3. `demander_validation` sur le PNG → après « Accepter », l'id Roblox de l'image.
4. Dans le code : `ImageLabel` / `ImageButton` avec `Image = "rbxassetid://<id>"`, `ScaleType = Slice`, `SliceCenter = new Rect(40, 40, 216, 216)`, `BackgroundTransparency = 1`. `SliceScale` réduit les coins sur petit écran (0,5 à 1).

**Icônes envoyées seules** (Game Pass, badge) : 512×512, sujet centré avec ~10 % de marge, puis `demander_validation` sur le PNG.

## Exemple (fenêtre de boutique)

```json
{ "nouvelle": { "largeur": 1200, "hauteur": 760 }, "sortie": "Images/Ecrans/Boutique.png", "nom": "Boutique", "operations": [
  { "op": "forme", "forme": "rectangle", "nom": "Fond", "x": 600, "y": 380, "largeur": 1180, "hauteur": 740, "rayon": 40, "couleur": "#1d1a16", "contour": { "taille": 6, "couleur": "#f3e9d2" } },
  { "op": "texte", "nom": "Titre", "texte": "SHOP", "y": 90, "taille": 84, "couleur": "#ffd84a" },
  { "op": "aligner", "calques": ["Titre"], "mode": "centre_h" },
  { "op": "forme", "forme": "rectangle", "nom": "BoutonFermer", "x": 0, "y": 0, "largeur": 96, "hauteur": 96, "rayon": 24, "couleur": "#e8604b" },
  { "op": "aligner", "calques": ["BoutonFermer"], "mode": "droite", "sur": "toile", "marge": 40 },
  { "op": "aligner", "calques": ["BoutonFermer"], "mode": "haut", "sur": "toile", "marge": 40 },
  { "op": "forme", "forme": "rectangle", "nom": "Carte1", "x": 250, "y": 420, "largeur": 320, "hauteur": 440, "rayon": 28, "couleur": "#2b2620" },
  { "op": "texte", "nom": "Prix1", "texte": "100", "x": 250, "y": 520, "taille": 48, "couleur": "#4cc97f" },
  { "op": "forme", "forme": "rectangle", "nom": "FondAcheter1", "x": 250, "y": 590, "largeur": 260, "hauteur": 100, "rayon": 24, "couleur": "#4cc97f" },
  { "op": "texte", "nom": "TexteAcheter1", "texte": "BUY", "x": 250, "y": 590, "taille": 44, "couleur": "#10231a" },
  { "op": "grouper", "calques": ["FondAcheter1", "TexteAcheter1"], "nom": "BoutonAcheter1" },
  { "op": "grouper", "calques": ["Carte1", "Prix1", "BoutonAcheter1"], "nom": "Offre1" },
  { "op": "dupliquer", "calque": "Offre1", "nom": "Offre2" },
  { "op": "dupliquer", "calque": "Offre1", "nom": "Offre3" },
  { "op": "distribuer", "calques": ["Offre1", "Offre2", "Offre3"], "axe": "horizontal", "espace": 40 },
  { "op": "grouper", "calques": ["Offre1", "Offre2", "Offre3"], "nom": "Offres" },
  { "op": "aligner", "calques": ["Offres"], "mode": "centre_h" }
] }
```
Puis `image_vers_ecran(document: "<id>", nom: "Boutique")`, `voir_ecran`, attributs `Lupo*`, code.
