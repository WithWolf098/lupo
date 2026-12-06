---
name: interfaces
description: Règles d'une bonne interface de jeu Roblox et son BRANCHEMENT en roblox-ts — HUD, menus, boutiques, inventaires, fenêtres, notifications — qui s'adaptent au téléphone, à la tablette, au PC et à la console (zones sûres, manette, tactile), textes utiles, pièges Roblox, animations TweenService, style cohérent sans effet « fait par une IA ». À charger avec lupo:images-interface (qui fait le dessin) pour toute tâche d'interface (ScreenGui, SurfaceGui, BillboardGui) ou d'ergonomie.
---

# Interfaces de jeu (roblox-ts + @rbxts/react)

L'interface **affiche** et **demande** ; elle ne décide jamais (l'argent affiché vient du serveur, un clic sur « Acheter » envoie juste une intention — voir le skill `serveur-securise`).

## Outil
- **L'apparence se dessine, elle ne se code pas.** Menus, boutiques, inventaires, HUD, fenêtres : dessinés dans l'éditeur d'images de Lupo puis changés en écran Roblox (`retoucher_image` → `image_vers_ecran`), voir le skill `lupo:images-interface`. Le code ne fait que **brancher** l'écran dessiné : il le retrouve par les noms des calques dans `PlayerGui`, change les textes qui bougent (prix, argent), montre / cache, clone une carte modèle pour une liste qui change, réagit aux clics (`Activated`). Il ne crée ni cadres, ni couleurs, ni mise en page.
- **React** : seulement si l'utilisateur le demande ou si le projet est déjà en React. Dans ce cas :
- Menus, boutiques, inventaires en React : **@rbxts/react** + **@rbxts/react-roblox** (installer avec npm si absents ; le tsconfig des projets Lupo est déjà réglé pour le JSX). Fichiers `.tsx` dans `src/client/interface/`.
- **Après l'installation**, React a besoin de ses paquets `@rbxts-js` dans Studio : dans `default.project.json`, à côté de `"@rbxts": { "$path": "node_modules/@rbxts" }` (sous `rbxts_include.node_modules`), ajouter `"@rbxts-js": { "$path": "node_modules/@rbxts-js" }`. Une seule ligne suffit : la synchro de Lupo donne à chaque paquet son nom dans Studio (`React`, `ReactRoblox`…). Sans elle, l'interface plante au démarrage (`@rbxts-js is not a valid member`).
- Petit élément isolé (une étiquette au-dessus d'un objet) : `new Instance(...)` suffit.
- Démarrage type (`src/client/interface.client.tsx`) :
  ```tsx
  import React from "@rbxts/react";
  import { createPortal, createRoot } from "@rbxts/react-roblox";
  import { Players } from "@rbxts/services";
  import { App } from "./interface/App";

  const playerGui = Players.LocalPlayer.WaitForChild("PlayerGui") as PlayerGui;
  const root = createRoot(new Instance("Folder"));
  root.render(createPortal(<App />, playerGui));
  ```
- Éléments en minuscules : `<screengui>`, `<frame>`, `<textlabel>`, `<textbutton>`, `<imagelabel>`, `<uicorner>`, `<uistroke>`, `<uipadding>`, `<uilistlayout>`, `<uigridlayout>`, `<uiaspectratioconstraint>`.
- Événements : `Event={{ Activated: () => … }}` ; changements de propriété : `Change={{ AbsoluteSize: (rbx) => … }}`.
- Hooks React habituels (`useState`, `useEffect`, `useMemo`) ; dans `useEffect`, toujours **déconnecter** les connexions dans la fonction de nettoyage (sinon fuites quand on ouvre/ferme 10 fois).
- Un seul `<screengui>` par grande zone (HUD, menus, notifications), avec `ResetOnSpawn={false}`, `ZIndexBehavior={Enum.ZIndexBehavior.Sibling}` et `DisplayOrder` pour l'ordre d'empilement.

## S'adapter à tous les écrans
- Concevoir **d'abord pour le plus petit téléphone en paysage**, puis élargir.
- Tailles et positions en **échelle** (`new UDim2(0.5, 0, 0.1, 0)`), `AnchorPoint` cohérent avec la position (centré : `new Vector2(0.5, 0.5)` + position `0.5`).
- Limiter avec `UISizeConstraint` (taille max sur grand écran) et `UIAspectRatioConstraint` (carrés, cartes) — pas sur les zones de texte.
- Disposition étroite explicite : lire `AbsoluteSize` du ScreenGui et passer en 1 colonne sous ~700 px (ne pas juste tout rétrécir). Pas de `UIScale` global.
- Listes : `UIListLayout`/`UIGridLayout` + `ScrollingFrame` avec `AutomaticCanvasSize={Enum.AutomaticSize.Y}` (jamais de `CanvasSize` fixe). Dans un `ScrollingFrame`, la **hauteur** des lignes / cartes est en pixels (offset), pas en échelle : échelle + `AutomaticCanvasSize` se nourrissent l'une l'autre et la liste s'écrase ou grandit sans fin.
- Petit bouton (X, +, flèche) : un enfant transparent plus grand (≥ 44 px) qui reçoit le clic, car le clic sur un enfant ne déclenche pas le `Activated` du parent.
- Zones sûres : `ScreenInsets={Enum.ScreenInsets.CoreUISafeInsets}` pour ce qui se clique (évite l'encoche et les boutons Roblox) ; `None` seulement pour les fonds plein écran. Garder les boutons du bas loin du joystick et du bouton saut sur mobile.
- Cibles tactiles d'au moins ~44 px de haut ; texte jamais sous ~14 px sur téléphone ; `TextScaled` avec `UITextSizeConstraint` (MaxTextSize) ou tailles fixes testées, une seule règle par zone.

## Manette, clavier, tactile
- Lire `UserInputService.PreferredInput` (`KeyboardAndMouse`, `Gamepad`, `Touch`) pour choisir les indications affichées (touche E, bouton X, « Touche ») ; ne pas décider avec `TouchEnabled`.
- Boutons : l'événement **`Activated`** (marche à la souris, au doigt et à la manette), pas `MouseButton1Click`.
- Ouverture d'un menu à la manette : mettre `GuiService.SelectedObject` sur un bouton sûr (après le rendu) ; à la fermeture le remettre à `undefined`. Fenêtre modale : `SelectionGroup` + `SelectionBehaviorUp/Down/Left/Right = Stop`. Bouton B / Retour = ferme la fenêtre du dessus.
- Raccourcis : `ContextActionService.BindAction` à l'ouverture, `UnbindAction` à la fermeture.
- Toute fenêtre se ferme par les **mêmes** chemins : bouton X, Échap, bouton B de la manette, clic sur le fond assombri. Pendant qu'une fenêtre est ouverte, un clic ne doit pas agir sur le monde derrière.
- Toute action faite au clavier / à la souris existe aussi au doigt (bouton à l'écran).

## Contenu : un HUD calme, des textes utiles
- HUD : seulement l'essentiel en permanence (monnaie, gain par seconde, objectif en cours, vie, 4–5 boutons) ; le reste dans un menu. Montrer les éléments au fur et à mesure que le joueur les débloque.
- Couleurs par sens, les mêmes dans tout le jeu : vert = acheter / valider, rouge = fermer / détruire, or = récompense, neutre pour le reste, gris = possédé ou trop cher (le prix reste lisible, pas tout délavé). Le texte du bouton dit lequel (« OWNED », « TOO EXPENSIVE » : textes des joueurs en anglais, lupo:jeu-en-anglais).
- Un état qui **change en jeu** (trop cher → achetable, verrouillé → débloqué) ne se dessine pas en dur : bouton normal (vert) + état `desactive` dessiné (`etat_bouton`, skill `lupo:images-interface`), et `"LupoEtat": "desactive"` dans le fichier si c'est l'état de départ ; le code change `LupoEtat` quand le solde change.
- Un message d'erreur dit **ce qui bloque et quoi faire** (« Need 120 more coins »), pas « Impossible ».
- Nombres : **une seule** fonction de formatage pour tout le jeu. En entier avec espaces sous 100 000 (« 12 500 »), abrégé au-dessus (« 249K », « 3,4M »), en **tronquant** (249 999 → 249K, jamais 250K) ; une seule fonction pour « n / total ».
- Notifications : courtes (~40 caractères), 4 au plus à l'écran, pas deux fois la même. Tutoriel : phrases de 6 mots au plus.
- Jamais de récompense réclamée toute seule (le joueur appuie sur « Réclamer »), pas de rappel qui revient sans arrêt, pas de pastille « ! » qui ne correspond à rien (elle vient des données).
- Palier plein : le libellé dit « Max for Tier N », pas un bouton mort sans explication. « Next goal » (prochain objectif) est lu dans la config du jeu, jamais écrit en dur dans l'interface.
- Caisses, tirages, roues : le **serveur tire** le résultat, le client ne fait que **rejouer l'animation** (secousse ~1,25 s, puis tour complet ~5 s) ; l'animation ne décide de rien et un joueur qui la saute reçoit quand même le même tirage.
- Une liste se met à jour **sur place** (changer le texte des cartes existantes) au lieu d'être détruite et refaite : une reconstruction avale les clics en cours.
- Aucune valeur d'exemple (« 999 », « Item name ») ne doit rester dans le jeu final.

## Pièges Roblox
- Un id de **Decal** ne s'affiche pas dans `ImageLabel.Image` : il faut l'id de l'**image** (Lupo donne le bon dans la bibliothèque).
- Une image d'un autre propriétaire (pas à toi ni libre) ne s'affiche pas, sans aucune erreur.
- Roblox réduit les images à 1024 px de côté au plus.
- `UIStroke` suit maintenant `UIScale` (il grossit / rétrécit avec lui) : re-mesurer le trait sur les trois tailles d'écran.
- Avec `ZIndexBehavior = Sibling`, un clone ajouté plus tard peut passer derrière : régler son `ZIndex` / `LayoutOrder`.
- Vider un cadre avec `ClearAllChildren()` détruit aussi ses `UIListLayout`, `UICorner`, `UIPadding` : ne détruire que les cartes.
- Un `BillboardGui` coupe ce qui dépasse de sa taille : tout (étiquette, icône, effet de scale) doit tenir dedans, ou agrandir le `BillboardGui`.
- `Highlight` : 31 au plus affichés en même temps (au-delà, les autres ne se voient pas). Ne pas en créer un par objet : en garder un seul que l'on déplace (`Adornee`), ou un seul sur le `Model` / dossier parent (il entoure tous ses enfants).
- Clics sur le monde (rayon depuis la souris ou le doigt) : l'inset de 58 px en haut compte. `Camera:ScreenPointToRay` va avec `input.Position` (sans inset) ; `Camera:ViewportPointToRay` va avec `UserInputService:GetMouseLocation()` (avec inset). Les mélanger décale les clics, et un clic simulé tombe trop haut.
- `UserInputService:GetTouchesInProgress` n'existe pas. Un tap = déplacement de moins de 7 px et durée de moins de 0,5 s (sinon c'est un glissé : ne pas déclencher l'action).

## Animations
- `TweenService.Create(objet, new TweenInfo(0.15, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { … })` ; annuler le tween précédent avant d'en lancer un autre.
- Apparition d'une fenêtre : `CanvasGroup` + `GroupTransparency` (et léger `UIScale` de 0.95 à 1). Courtes : 0,12 à 0,25 s.
- L'état logique ne dépend jamais de la fin d'un tween ; cacher seulement si le tween est vraiment terminé (`Completed` avec `Enum.PlaybackState.Completed`).
- Si `GuiService.ReducedMotionEnabled` : pas de mouvement, juste un fondu court.
- Obsolètes à ne pas utiliser : `TweenPosition`, `TweenSize`, `Draggable` (→ `UIDragDetector`), `FontSize` (→ `TextSize`).

## Style : propre, pas « fait par une IA »
- **La direction artistique (DA) du jeu passe avant cette section** (forme + thème + palette, dans tes consignes) : coins, contours, police et couleurs viennent d'elle. Ce qui suit dit comment rester propre à l'intérieur de la DA.
- Une palette courte tirée de celle de la DA, définie une fois dans `src/client/interface/theme.ts` (fond, surface, texte, texte atténué, une couleur d'accent, succès, danger) et réutilisée partout ; pas de couleurs en dur dispersées.
- Une seule police (celle que la DA suggère, sinon `Font.fromEnum(Enum.Font.GothamBold)` ou `new Font("rbxasset://fonts/families/…")`), deux ou trois tailles seulement.
- Espacements multiples de 4 : 4, 8, 12, 16, 24. Coins arrondis identiques partout (le rayon que donne la forme de la DA ; sinon `UICorner` 8 ou 12).
- À éviter (sauf si la DA le demande, ex. néon pour un thème futuriste) : lueurs néon, dégradés arc-en-ciel, cartes dans des cartes, ombres partout, emojis à la place d'icônes, texte qui déborde, dix boutons de couleurs différentes.
- Variantes de bouton : principal (accent), secondaire, discret, danger. Chaque bouton a un état survol, appuyé, désactivé et « en cours ».
- Icônes : images uploadées sur Roblox (bibliothèque Lupo), mêmes dimensions et même style pour toute la série.
- Le look (fenêtres, boutons 9-slice, icônes) vient toujours de l'éditeur d'images : skill `lupo:images-interface`.
- Ne jamais mettre `RichText` sur du texte écrit par un joueur.
- Remarque : si un jour un écran vient d'une maquette HTML, `TextSize` ≈ taille CSS × 1,215. Lupo ne passe pas par là (l'écran se dessine dans l'éditeur d'images) : ce n'est pas une règle de conception.

## Vérifier
- Tester au minimum : PC, téléphone paysage, téléphone portrait, tablette, console (Device Simulator de Studio + émulateur de manette).
- Avec `voir_ecran`, au moins trois tailles : petit téléphone paysage (`iphonese`), portable (`portable`, ~1366×768) et grand écran (`fullhd`).
- Chaque état d'un élément existe et se lit : normal, survol, appuyé, verrouillé, trop cher, possédé, vide, plein, erreur, et le **texte le plus long** (nom d'objet, prix énorme).
- Ouvrir / fermer chaque fenêtre 10 fois : pas de doublon ni de fuite.
- Clics rapides : 4 clics sur « Acheter » = 4 achats (ou un refus clair), jamais un clic perdu ni un double achat.
- Capture d'écran et relecture (skill `verification`).
