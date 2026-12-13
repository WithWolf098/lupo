---
name: apercus
description: Montrer avant Studio un écran d'interface (téléphone / tablette / ordinateur simulés), un effet visuel (particules, rayons, traînées, lumières), une cinématique (caméra, plans, ralentis) ou une mécanique jouable au clavier (dash, double saut, attaque…). À charger dès qu'on demande un effet, une cinématique ou une mécanique de déplacement / d'action, AVANT d'écrire le code du jeu ; pour un écran (menu, boutique, HUD), après le dessin de lupo:images-interface : voir_ecran, attributs Lupo* des boutons, validation, module BoutonsLupo.
---

# Aperçus avant Studio

Quatre formats que Lupo affiche tout de suite (onglet qui se met à jour à chaque enregistrement) :

| Quoi | Fichier | Tu le vois avec | L'utilisateur le voit avec |
|---|---|---|---|
| Écran d'interface | `src/StarterGui/<Nom>.model.json` (écrit par `image_vers_ecran`) | `voir_ecran` | `montrer_modele` |
| Effet visuel | `src/shared/Effets/<Nom>.model.json` | `voir_effet` | `montrer_modele` |
| Cinématique | `Cinematiques/<Nom>.cine.json` | `voir_cinematique` | `montrer_modele` |
| Mécanique jouable | `Mecaniques/<Nom>.meca.json` | (rien : il la joue) | `montrer_modele` |

Ordre de travail : écrire le fichier → le regarder toi-même (`voir_…`) et corriger les points signalés → `montrer_modele` → demander l'avis → seulement après accord, brancher dans le jeu (TypeScript ; Luau seulement pour un ancien projet déjà en Luau). Pour un **écran**, l'avis se demande avec `demander_validation` (voir « Écran interactif » plus bas). Les aperçus sont approchés (polices, rendu) : jamais garantis identiques à Roblox.

## 1. Écrans (`.model.json`, format de la synchro de Lupo)

**Règle : un écran se DESSINE, il ne s'écrit pas.** Fenêtres, menus, boutiques, HUD : dessine-les dans l'éditeur d'images (`retoucher_image`) puis transforme le dessin en écran avec `image_vers_ecran` — méthode complète dans le skill `lupo:images-interface`. N'écris pas un écran à la main, ni avec un script qui génère le JSON, ni en React. Ce qui suit sert à **lire** l'écran exporté et à le **retoucher** : attributs `Lupo*` des boutons, `Visible`, petites corrections.

Le fichier EST l'interface du jeu : la synchro l'envoie tel quel dans Studio. Racine = `ScreenGui` (ou un `Folder` de plusieurs ScreenGui).

```json
{
  "ClassName": "ScreenGui",
  "Properties": { "ResetOnSpawn": false, "ZIndexBehavior": "Sibling" },
  "Children": [
    { "Name": "Boutique", "ClassName": "Frame",
      "Properties": { "AnchorPoint": [0.5, 0.5], "Position": [[0.5, 0], [0.5, 0]], "Size": [[0.6, 0], [0.7, 0]], "BackgroundColor3": [0.16, 0.13, 0.22], "Visible": false },
      "Children": [
        { "Name": "Coin", "ClassName": "UICorner", "Properties": { "CornerRadius": [0, 16] } },
        { "Name": "Max", "ClassName": "UISizeConstraint", "Properties": { "MaxSize": [720, 460] } },
        { "Name": "Titre", "ClassName": "TextLabel", "Properties": { "Size": [[1, 0], [0, 40]], "BackgroundTransparency": 1, "Text": "SHOP", "TextScaled": true, "TextColor3": [1, 1, 1],
          "FontFace": { "Font": { "family": "rbxasset://fonts/families/FredokaOne.json", "weight": "Regular", "style": "Normal" } } } }
      ] }
  ]
}
```

- Valeurs : UDim2 `[[échelle, décalage], [échelle, décalage]]`, Color3 `[r, g, b]` de 0 à 1, Vector2 `[x, y]`, UDim `[échelle, décalage]`, énumérations par leur nom (`"Center"`), ColorSequence `{ "ColorSequence": { "keypoints": [{ "time": 0, "color": [1,1,1] }, …] } }`, NumberSequence pareil avec `"value"` et `"envelope"`.
- Gérés : Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame (CanvasSize, AutomaticCanvasSize), CanvasGroup ; UICorner, UIStroke, UIGradient, UIPadding, UIListLayout (Wraps), UIGridLayout, UIAspectRatioConstraint, UISizeConstraint, UITextSizeConstraint, UIScale ; AutomaticSize, RichText (`<b> <i> <u> <font color size> <br>`), ScreenInsets / IgnoreGuiInset, DisplayOrder, ZIndex. Pas dessinés : ViewportFrame, VideoFrame.
- Images : `rbxassetid://<id>`. Une image publiée depuis l'onglet Assets est affichée en pleine qualité, sinon Lupo prend la miniature publique de Roblox. Fais générer et publier l'icône d'abord, puis mets son id.
- `voir_ecran` dessine l'écran sur téléphone et ordinateur (option `appareils`, ex. `["iphonese", "ipad", "hd"]`), avec le joystick, le bouton de saut et la barre de Roblox, et liste les problèmes : hors écran, sous le bouton de saut ou le joystick, sous la barre, dans l'encoche, texte qui déborde ou < 9 pt, bouton < 44 pt sur téléphone / tablette. Corrige-les tous (en général : `Scale` plutôt qu'offset, `UISizeConstraint`, `TextScaled` + `UITextSizeConstraint`, boutons de droite remontés au-dessus du saut). Un menu `Visible: false` se voit avec `afficher: ["Boutique"]`.
- Brancher : le ScreenGui est dans `StarterGui` (Roblox le copie tout seul dans le `PlayerGui` de chaque joueur) ; le code client le retrouve dans `PlayerGui` et gère les boutons (`Activated`), en suivant le skill lupo:interfaces.

### Écran interactif : sons, animations, menus (attributs Lupo*)

L'aperçu de l'utilisateur est **jouable** : un clic sur un bouton joue son son, son animation, et ouvre / ferme les menus. Tout se règle par des **attributs** du bouton (clé `"attributes"` à côté de `"properties"`) ; l'utilisateur peut aussi les changer lui-même (Alt + clic sur un bouton → panneau à droite). Mets-les sur CHAQUE bouton :

```json
{ "Name": "BoutonBoutique", "ClassName": "TextButton",
  "Properties": { "Text": "Boutique", "Size": [[0, 200], [0, 56]] },
  "attributes": { "LupoSon": "Clic", "LupoAnim": "rebond", "LupoSurvol": "grossit", "LupoOuvre": "Boutique" } }
```

| Attribut | Valeurs |
|---|---|
| `LupoSon` | nom d'une action de l'onglet Sons (`listeSons.json`, ex. `"Clic"`) **ou** id `"rbxassetid://123"` |
| `LupoVolume` | volume d'un son donné par id (défaut 0,5) |
| `LupoAnim` | au clic : `enfonce` (petit bouton, onglet) · `rebond` (bouton principal, achat) · `grossit` · `tremble` (refus, erreur) |
| `LupoAnimDuree` / `LupoAnimForce` | secondes (défauts 0,15 / 0,45 / 0,2 / 0,3) ; force 1 = normal, 0 à 3 |
| `LupoSurvol` | au survol (souris) : `grossit` · `eclaircit` |
| `LupoOuvre` / `LupoFerme` | cadre à montrer / cacher : son nom, ou un chemin `"Menu/Boutique"` ; `LupoFerme: "parent"` = la fenêtre qui contient le bouton, c.-à-d. son cadre posé directement dans le ScreenGui, même si le X est dans un bandeau (bouton X) |
| `LupoEtat` | état choisi par le code du jeu : `"desactive"` (ne réagit plus) ou `"selectionne"` ; absent = normal. Dans le fichier = état au départ |
| `LupoEtatVisuel` | sur un **enfant** du bouton (`Visible: false`) : aspect dessiné pour `survol`, `appuye`, `desactive` ou `selectionne` (fait par l'éditeur d'images, op `etat_bouton`). Montré à la place du reste du bouton ; ordre désactivé > appuyé > survol > sélectionné |

- Sons : préfère une action de l'onglet Sons (l'utilisateur la change pour tout le jeu d'un coup). S'il n'y en a pas encore, crée-la dans `listeSons.json` (skill / outils de l'onglet Sons) ou mets un id Roblox d'un son libre du Creator Store.
- `voir_ecran` liste ce que fait chaque bouton et signale un `LupoOuvre` / `LupoFerme` introuvable. Un menu caché se montre avec `afficher`.
- **Faire valider une interface** : après `voir_ecran` sans problème, `demander_validation(fichier="…/<Nom>.model.json", message="…")` (type `interface`, deviné tout seul). L'utilisateur l'essaie dans l'onglet Assets (aperçu jouable), la règle avec Alt + clic, puis Accepter / Refaire. Relis le fichier après sa réponse : il a pu changer des sons, animations, couleurs ou textes.
- **Après « Accepter »** : branche-la dans le jeu, en TypeScript (**Luau** seulement pour un ancien projet sans `tsconfig.json`) :
  1. copie le module à côté de ce SKILL.md : `BoutonsLupo.ts` → `src/shared/BoutonsLupo.ts`, ou `BoutonsLupo.luau` → un ModuleScript de ReplicatedStorage ; il rejoue exactement l'aperçu (mêmes formules) ;
  2. côté client, une fois l'écran dans PlayerGui : `brancherBoutons(ecran, (nom) => jouerSon(nom))` (TS, `jouerSon` de `shared/sons`) ou `BoutonsLupo.brancher(ecran, jouerSonParNom)` (Luau) ;
  3. branche les vraies actions (acheter, équiper…) sur `Activated`, avec le serveur qui vérifie (skill lupo:serveur-securise) ; garde les attributs Lupo* dans le fichier.
  4. si l'écran a des attributs `LupoClips` : copie aussi `AnimLupo.ts` → `src/shared/AnimLupo.ts` (ou `AnimLupo.luau` → ModuleScript de ReplicatedStorage) et appelle `brancherAnimations(ecran)` côté client.

### Animations d'interface (`LupoClips`) : tout ce qui bouge, vu dans l'aperçu AVANT Roblox

Icône arc-en-ciel, « x2 » qui bondit, fenêtre qui apparaît, titre écrit lettre par lettre, compteur qui monte, bouton qui grossit au survol : c'est l'attribut **`LupoClips`** (texte JSON, une liste de clips) sur l'objet qui porte l'animation.

**Comment faire** :
1. **Plan d'abord** quand l'écran reçoit plusieurs animations et que l'utilisateur ne les a pas toutes décrites : propose la liste en une fois (objet → effet → quand, ex. « Pastille → arc-en-ciel en boucle ; X2 → petits bonds ; Fenêtre → pop à l'ouverture ; Acheter → grossit au survol + brillance ») et attends son accord. Une demande précise (« fais bondir le x2 ») se fait directement.
2. **`animer_ui`** pose les animations : de préférence avec des **motifs** (`pop`, `glisse`, `fondu`, `bond`, `flotte`, `pulse`, `coeur`, `tourne`, `balance`, `tremble`, `arcenciel`, `brillance`, `survol`, `clic`, `machine`, `compteur`, et **lettre par lettre** `vague`, `lettres`, `arcenciel_lettres` ; réglables avec `duree`, `delai`, `pause`, `force`, `cible`, `decalage`… ; `parLettre: true` anime n'importe quel motif lettre par lettre, ex. `tremble`) ; `clips` (format ci-dessous) pour le reste. Il vérifie tout avant d'écrire et crée ce que demandent `arcenciel` (UIGradient, ou calque « Reflet » sur une image) et `brillance` (enfant « Brillance »). Ne modifie pas LupoClips à la main.
3. **`voir_animation_ui`** : planche d'images à plusieurs instants + mesures (boucle qui saute, ressort qui bouge encore, objet qui sort de l'écran) ; `survol` / `clic` + `a` pour voir ces clips-là. Corrige, puis `demander_validation` (l'utilisateur la voit jouer dans la carte du chat, avec pause, rejouer et curseur de temps).

Format des clips (pour `clips` d'`animer_ui`) : L'aperçu (et la carte de validation du chat) les joue en vrai ; le module **`AnimLupo`** les rejoue dans le jeu avec le même moteur (mêmes formules, vérifiées identiques). N'écris pas de tween à la main pour ces effets.

```json
"attributes": { "LupoClips": "[{\"quand\":\"boucle\",\"allerRetour\":true,\"pistes\":[{\"cible\":\"X2\",\"prop\":\"Position\",\"ajout\":true,\"cles\":[[0,[0,0,0,0]],[0.35,[0,0,0,-10],\"Sine.Out\"]]}]}]" }
```

- **Clip** : `quand` = `ouverture` (une fois quand l'objet devient visible : écran chargé, menu ouvert) · `boucle` (sans fin) · `survol` (joue à l'entrée de la souris, revient en arrière à la sortie) · `clic` (bouton) ; `delai` (s), `repete` (nombre de répétitions, -1 = sans fin), `allerRetour`, `pause` (s entre deux tours), `pistes`.
- **Piste** : `cible` (`"."` = l'objet, `"Icone"`, `"Menu/Titre"`, `"Boutons/*"` = tous ses objets d'interface, ordre LayoutOrder puis nom) ; `prop` ; `cles` = `[temps, valeur, courbe]` (la courbe est celle du segment qui ARRIVE à la clé ; défaut `Quad.Out`) ; `ajout: true` = valeurs ajoutées à la valeur du fichier (bonds, secousses) ; `decalage` (s) = cascade entre les cibles de `*`.
- **Propriétés** : toute propriété nombre / UDim2 `[sx, ox, sy, oy]` / Vector2 / couleur `[r, g, b]` / texte / booléen (`Position`, `Size`, `Rotation`, `AnchorPoint`, `BackgroundTransparency`, `ImageTransparency`, `TextTransparency`, `BackgroundColor3`, `ImageColor3`, `TextColor3`, `Visible`, `Text`…) ; sous-objets `UIScale.Scale` (UIScale créé s'il manque : grossir / pop-in sans bouger la mise en page), `UIGradient.Offset` / `UIGradient.Rotation` (le UIGradient doit exister), `UIStroke.Thickness` / `UIStroke.Transparency` / `UIStroke.Color`, `UICorner.CornerRadius`.
- **Lettre par lettre** : `"parLettre": true` sur une piste dont la cible est un TextLabel / TextButton : le texte est découpé en une étiquette par lettre (même police, couleurs, contour et dégradé ; placée exactement là où Roblox dessine le texte) et chaque lettre devient une cible, avec `decalage` entre elles (vague : `Position` + `ajout` + `allerRetour` ; couleurs : `TextColor3` ; pop : `UIScale.Scale`). Conditions : une seule ligne, `TextSize` fixe (pas TextScaled), pas de RichText.
- **Texte** : `MaxVisibleGraphemes` de 0 au nombre de lettres = machine à écrire ; `prop: "Compteur"` + `format` (`entier`, `milliers` → 1,234,567, `court` → 1.2M) + `prefixe` / `suffixe` = nombre qui monte (écrit dans `Text`).
- **Courbes** : `Linear`, `Constant` (saut), `<Style>.<In|Out|InOut>` avec Style = Sine, Quad, Cubic, Quart, Quint, Exponential, Circular, Back (dépasse puis revient), Bounce, Elastic ; ressort `["Ressort", fréquence Hz, amortissement]` (0,3-0,5 = rebondit, 1 = sans rebond).
- **Recettes** : pop-in = `UIScale.Scale` 0 → 1 en 0,4 s `Back.Out` ; bond en boucle = `Position` avec `ajout` 0 → -10 px `Sine.Out` + `allerRetour` ; arc-en-ciel = UIGradient aux couleurs de l'arc-en-ciel (1re = dernière) + `UIGradient.Rotation` 0 → 360 en 2 s `Linear`, `boucle` — sur un objet **blanc** (le dégradé se multiplie avec la couleur) ; sur une **icône colorée** (pièce dorée…), mets le dégradé sur un **calque** : enfant ImageLabel « Reflet » avec la même image, `Size` [[1,0],[1,0]], `ImageTransparency` 0,35, son UIGradient et son clip (les détails de l'icône restent visibles ; vérifié dans Studio). Directement sur l'icône = couleurs plus vives mais l'or disparaît ; brillance = UIGradient en `Transparency` sur une bande + `UIGradient.Offset` [-1,0] → [1,0] avec `pause` ; survol = `UIScale.Scale` 1 → 1,08 avec un ressort.
- Une erreur de format s'affiche dans l'aperçu (« Animations : … ») et dans la sortie du jeu : corrige-la avant `demander_validation`.

## 2. Effets (`.model.json`, format de la synchro de Lupo)

Racine = une `Part` (souvent `Transparency: 1`, `Anchored`, `CanCollide: false`) ou un `Attachment`, avec ParticleEmitter, Beam, Trail, PointLight / SpotLight, Fire, Smoke, Sparkles.

- ParticleEmitter : Rate, Lifetime `[min, max]`, Speed `[min, max]`, SpreadAngle `[x, y]`, EmissionDirection, Shape / ShapeStyle / ShapeInOut, Acceleration `[x, y, z]`, Drag, Size / Transparency / Squash (NumberSequence), Color (ColorSequence), LightEmission (1 = lumineux additif), Brightness, Rotation / RotSpeed, Orientation (`VelocityParallel` pour des étincelles allongées), FlipbookLayout / Mode / Framerate, Texture, TimeScale.
- Effet déclenché (impact, explosion) : `"Enabled": false` + attributs `"Attributes": { "EmitCount": 40, "EmitDelay": 0 }` sur chaque émetteur (`"Attributes"` ou `"attributes"` : les deux marchent) ; l'aperçu les relance en boucle et avec le bouton « Déclencher ». En jeu, le code fait `emitter.Emit(emitter.GetAttribute("EmitCount"))` après le délai.
- Beam / Trail : deux Attachment. Donne un `"id"` à chaque Attachment et mets sur le Beam les attributs `"Rojo_Target_Attachment0": "<id>"` et `"Rojo_Target_Attachment1": "<id>"` (c'est ainsi que la synchro remplit les propriétés Ref). Beam : Width0/1, CurveSize0/1, Segments, Color, Transparency, TextureSpeed. Trail : Lifetime, WidthScale ; l'aperçu fait balayer l'effet en arc pour le montrer.
- Textures : `rbxassetid://…` (même règle que les images d'écran), ou **les textures livrées avec Roblox** (marchent dans tous les jeux, sans rien publier, et l'aperçu les affiche) : `rbxasset://textures/particles/<nom>` avec
  - `sparkles_main.dds` : étoile scintillante à rayons (c'est la texture par défaut d'un ParticleEmitter sans Texture) ;
  - `smoke_main.dds` : nuage de fumée blanc doux (poussière, fumée, vapeur : à teinter avec Color) ;
  - `explosion01_smoke_main.dds` : nuage plus dense et gris (fumée d'explosion) ;
  - `fire_main.dds` : flammes / braises orangées ; `fire_sparks_main.dds` : petites braises éparses (avec LightEmission) ;
  - `explosion01_core_main.dds` : boule de feu orange (cœur d'explosion) ;
  - `explosion01_implosion_main.dds` : lueur ronde blanche très douce (flash, halo, orbe) ;
  - `explosion01_shockwave_main.dds` : **anneau** (onde de choc : Size qui grandit, Orientation `VelocityPerpendicular` avec une vitesse vers le haut pour le coucher à plat ; `Speed` 0,001 pour qu'il reste sur place : à 0, Roblox ne l'affiche pas) ;
  - `forcefield_glow_main.dds` : disque bleuté très léger ; `forcefield_vortex_main.dds` : cercle tourbillon avec points (portail, bouclier) ;
  - `SquareParticle.png` : carré blanc plein (pixels, confettis).
  Sans texture du tout, Roblox (et l'aperçu) prend `sparkles_main.dds`. Pour une forme qui n'existe pas ici (éclair, cœur, symbole…), fais générer une image puis publie-la (onglet Assets).
- `voir_effet` : planche à plusieurs instants (grille = 1 stud), nombre de particules, étendue en studs. Vise une taille cohérente avec un personnage (~5 studs) et peu de particules (< 300 en même temps pour un effet courant, téléphones compris).
- Brancher : l'effet est dans ReplicatedStorage ; le code le clone à l'endroit voulu (souvent côté client pour les effets purement visuels), déclenche les EmitCount puis le détruit (`Debris`).

## 3. Cinématiques (`.cine.json`)

```json
{
  "nom": "Arrivée du boss", "duree": 7, "bandes": true,
  "decor": [ { "nom": "Porte", "forme": "bloc", "position": [0, 6, -18], "taille": [10, 12, 2], "couleur": [60, 40, 30] } ],
  "personnages": [ { "nom": "Héros", "rig": "R15", "couleur": [76, 201, 127], "animation": "Animations/Marche.anim.json",
                     "trajet": [ { "t": 0, "position": [0, 0, 12] }, { "t": 2.5, "position": [0, 0, 4] } ] },
                   { "nom": "Boss", "hauteur": 40, "couleur": [200, 40, 50], "position": [0, 0, -14], "rotation": 180 },
                   { "nom": "Traîneau", "type": "traineau", "modele": "Modeles/Traineau.blend", "rotationModele": 180,
                     "trajet": [ { "t": 0, "position": [120, 60, -40] }, { "t": 3, "position": [0, 0, -30] } ] } ],
  "effets": [ { "fichier": "src/shared/Effets/Impact.model.json", "position": [0, 2, -12], "t": 4 } ],
  "camera": [
    { "t": 0, "position": [10, 4, 22], "cible": [0, 3, 10], "fov": 60, "plan": "Le héros arrive" },
    { "t": 3, "position": [4, 3, 10], "cible": [0, 4, 4], "style": "Sine", "sens": "InOut" },
    { "t": 3.2, "position": [0, 6, 2], "cible": [0, 6, -14], "coupe": true, "plan": "Le boss" }
  ],
  "ralentis": [ { "debut": 4, "fin": 5, "vitesse": 0.3 } ],
  "arrets": [ { "t": 5.2, "duree": 0.4 } ],
  "secousses": [ { "t": 4, "duree": 0.5, "force": 0.4 } ],
  "fondus": [ { "debut": 0, "fin": 0.6, "depuis": true }, { "debut": 6.4, "fin": 7, "vers": "noir" } ],
  "marqueurs": [ { "t": 4, "nom": "Impact" } ]
}
```

- Coordonnées en studs, Y en haut, le devant est -Z. `style` / `sens` = EasingStyle / EasingDirection de TweenService pour ARRIVER à la clé ; `coupe: true` = saut franc (nouveau plan). Ralentis et arrêts ralentissent la scène (personnages, effets), pas la caméra.
- **Toujours la vraie échelle du jeu** (positions, tailles, secousses en studs du jeu). Ne réduis jamais toute la scène pour qu'un grand acteur ait la taille du mannequin : donne-lui `hauteur`. Le sol de l'aperçu est une Baseplate (cases de 4 studs) et une silhouette de joueur R15 apparaît à côté des acteurs très grands : l'échelle doit y être juste.
- **Acteurs** (`personnages`) — `position` / `trajet` = le point au sol sous l'acteur ; il regarde où il va (sinon `rotation`, degrés autour de Y) :
  - `type` : `personnage` (défaut : mannequin R6/R15 qui joue `animation`), `traineau`, `voiture`, `bateau`, `avion`, `animal`, `objet` (cube, pour tout le reste). Choisis la forme la plus proche : un traîneau n'est jamais un mannequin. Les véhicules (traineau, voiture, bateau, avion) penchent aussi dans les montées et descentes.
  - `hauteur` (studs) : taille voulue (boss de 104 studs → `"hauteur": 104`) ; `echelle` multiplie la taille.
  - `modele` : le vrai modèle du projet (`.blend`, `.glb`, `.gltf`, `.fbx`, `.obj` ; 1 unité Blender = 1 stud ; `scene` = scène du .blend) à la place de la forme, dès qu'il existe. Le `type` reste la forme affichée pendant le chargement. Si le modèle ne regarde pas dans le sens de la flèche de l'aperçu (souvent le cas d'un .blend) : `rotationModele` (degrés, souvent 180).
  - Un acteur monté sur un autre (pilote sur son traîneau) : même `trajet` avec un décalage en Y.
- Décor = formes simples : `bloc` (taille `[x, y, z]`, position = centre), `boule` (taille `[diamètre, …]`), `cylindre` toujours debout (taille `[diamètre, hauteur, diamètre]`) ; un sol d'arène se pose dessus (centre à y = demi-hauteur). Elles représentent la vraie map ; positions reprises de la map (studio_arbre / studio_code) quand elle existe.
- `voir_cinematique` : images de la caméra du film + vue de dessus du trajet + taille de chaque acteur. Vérifie le cadrage (sujet lisible, pas de caméra dans un mur) et l'échelle. L'aperçu sert à juger la lisibilité (cadrage, rythme, qui va où, échelle), pas le rendu final : textures et matériaux se regardent dans Studio.
- L'utilisateur voit en plus des **repères** (bouton « Repères ») : noms des acteurs, flèche du regard, trajectoires en pointillés, hors-champ assombri autour du cadre 16:9. Des `nom` courts et clairs (« Mecha-Santa », pas une phrase).
- Brancher : un module client TypeScript qui prend la caméra (`CameraType.Scriptable`), enchaîne des `TweenService:Create(camera, TweenInfo(durée, Enum.EasingStyle[style], Enum.EasingDirection[sens]), { CFrame: CFrame.lookAt(position, cible), FieldOfView: fov })`, coupe = `camera.CFrame = …` direct, puis rend la caméra (`CameraType.Custom`) et les contrôles à la fin. Mêmes clés que le fichier.

## 4. Mécaniques jouables (`.meca.json`)

```json
{
  "nom": "Dash et double saut", "rig": "R15", "vitesse": 16, "saut": 7.2, "sautsEnLAir": 1,
  "sprint": { "touche": "Shift", "vitesse": 26 },
  "animations": { "marche": "Animations/Marche.anim.json" },
  "actions": [
    { "touche": "E", "nom": "Dash", "recharge": 1.2, "elan": { "vitesse": 70, "duree": 0.18 }, "effet": "src/shared/Effets/Poussiere.model.json" },
    { "touche": "F", "nom": "Boule de feu", "recharge": 2, "animation": "Animations/Lancer.anim.json",
      "projectile": { "effet": "src/shared/Effets/Feu.model.json", "vitesse": 40, "duree": 1.2, "decalage": [0, 2.5, -2] } }
  ],
  "decor": [ { "position": [0, 1, -12], "taille": [8, 2, 8] } ]
}
```

- L'utilisateur clique dans la vue et joue : ZQSD / WASD ou flèches, Espace (maintenu = sauts enchaînés), clic droit glissé = caméra, molette = zoom. Touches d'action : une lettre, un chiffre, `Shift`, `Clic`.
- `vitesse` = WalkSpeed, `saut` = JumpHeight (ou `puissanceSaut` = JumpPower), gravité 196,2. Élan : `direction` `avant` (défaut), `haut`, `arriere`. Animations absentes = mouvements simples par défaut.
- Tu ne la vois pas : décris ce qu'il faut essayer (« appuie sur E en courant »), puis demande son avis.
- Brancher : un script client (UserInputService / ContextActionService pour les touches, aussi un bouton tactile pour le téléphone) + vérification côté serveur de tout ce qui touche aux autres joueurs (dégâts, recharge), avec les mêmes valeurs que le fichier.
