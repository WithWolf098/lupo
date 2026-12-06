---
name: planifier
description: OBLIGATOIRE avant d'écrire le moindre fichier pour un nouveau système ou une nouvelle fonction de jeu Roblox (boutique, inventaire, quêtes, manches/rounds, combat, pets, classement, tutoriel, nouveau genre de jeu…) — présenter un plan court et attendre l'accord de l'utilisateur. À charger dès qu'une demande ajoute quelque chose qui touche plusieurs fichiers ou mélange serveur, client et interface. Inutile pour une petite retouche ou une correction de bug ciblée.
---

# Planifier avant de coder

Pour une petite retouche (un bug, un texte, une valeur), coder directement. Pour un **gros système**, présenter d'abord un plan court et attendre l'accord de l'utilisateur.

## Avant le plan
- Lire `Notes/Suivi du jeu.md` (décisions déjà prises : ne pas reposer les mêmes questions), `Notes/Architecture.md` et la carte des systèmes (étiquettes `//@system` dans `src/`) pour réutiliser ce qui existe au lieu de le refaire.
- Repérer les modules partagés déjà présents (`src/shared/`), les données sauvegardées, les événements réseau existants.
- Si une information manque vraiment (ex. « la boutique vend des pets ou des outils ? »), poser **une** question, avec des choix.

## Le plan (en français simple, court)
1. **Ce que le joueur verra** : 3 à 5 phrases sur l'expérience (pas de jargon).
2. **Les fichiers** : liste des fichiers créés ou modifiés, avec leur rôle en une ligne.
   - `src/server/…` : la logique qui décide (argent, achats, dégâts, récompenses).
   - `src/client/…` : l'affichage et les entrées du joueur.
   - `src/shared/…` : réglages (prix, durées, listes d'objets) et définitions des événements réseau.
3. **Le réseau** : chaque RemoteEvent/RemoteFunction, qui l'envoie, ce qu'il contient, ce que le serveur vérifie.
4. **Les données sauvegardées** : ce qui est ajouté au profil du joueur, valeur par défaut.
5. **Les étapes** : 3 à 6 étapes testables une par une (chaque étape compile et se vérifie seule).
6. **Les choix ouverts** : ce que l'utilisateur doit trancher (prix, équilibrage, style), avec une proposition par défaut.
7. **Les chiffres** (si le système a des prix, gains, XP, chances, durées) : dire qu'ils seront d'abord simulés (skill `equilibrage`) avant d'être branchés dans le jeu.

## Gros chantier : des phases avec ton accord
Pour un nouveau jeu ou plusieurs systèmes d'un coup, découper le plan en **phases** de 1 à 3 étapes (ex. 1. boucle de base jouable, 2. économie, 3. interface, 4. finitions). À la fin de chaque phase :
- montrer le résultat (playtest RÉUSSI, capture, tableau de simulation) en 3 à 5 lignes : ce qui marche, ce qui reste ;
- mettre à jour `Notes/Suivi du jeu.md` (phase finie, phase suivante) ;
- **attendre l'accord de l'utilisateur avant la phase suivante** (il peut vouloir changer de direction). Ne pas enchaîner toutes les phases d'un coup.

## Économie : simuler avant de coder
Si le système fait gagner ou dépenser quelque chose, charger `lupo:equilibrage` **avant** d'écrire le code du système : poser les chiffres dans `src/shared/equilibrage.ts`, lancer la simulation, montrer le tableau des temps (premier achat, chaque palier, rebirth) et le faire valider. Le code du jeu ne lit ensuite que ce fichier.

## Ensuite
- Une fois le plan accepté, charger les skills utiles **avant** d'écrire : `roblox-ts` (toujours), `serveur-securise` (argent, achats, réseau, sauvegarde), `images-interface` + `interfaces` (écrans, menus), `modeles-de-jeux` (genre classique), `jeu-en-anglais` (tout texte vu par les joueurs).
- Coder étape par étape, dans l'ordre : shared (réglages, types) → serveur → client → interface.
- Après chaque étape : compiler et vérifier (skill `verification`).
- Si le plan doit changer en cours de route, le dire avant de dévier.
- À la fin : mettre à jour `Notes/Architecture.md`, `Notes/Suivi du jeu.md` et les étiquettes `//@system`.

## Plusieurs agents sur le même jeu (repères RoClicks, adaptés à Lupo)
Lupo n'a pas tout ce que décrit RoClicks (voir la fin de cette section) ; la plupart de ces règles sont des habitudes de travail, pas des protections du logiciel.
- **Découper par jeux de fichiers, pas par type de bug** : « toi l'interface (`src/client/ui/…`), toi la boutique (serveur + son événement réseau) » plutôt que « toi tous les bugs de texte, toi tous les bugs de réseau » (deux agents finiraient dans les mêmes fichiers). Écrire dans le plan qui possède quoi.
- **Un fichier, un propriétaire** : chacun garde ses fichiers (ceux de son rôle). Lupo te signale au début d'un message les fichiers qu'un autre agent est en train de modifier : n'y touche pas. Si la correction demande de toucher le fichier d'un autre agent, ne pas le modifier. Écrire dans le compte rendu « Needs another owner : `<fichier>`, <ce qu'il faut changer et pourquoi> » et laisser l'autre agent (ou l'utilisateur) le faire.
- **Un seul écrivain dans Studio à la fois** : Lupo réserve déjà Studio à un agent pour `studio_code`, `studio_playtest` et les captures (les autres attendent leur tour, 10 min au plus) ; `studio_arbre`, la sortie et `studio_verifier_map` ne font que lire et restent libres. La synchro du code, elle, n'est pas réservée : ne pas modifier dans Studio, à la main ou par `studio_code`, un script ou un modèle que la synchro gère.
- **Ne jamais annuler un réglage du collaborateur** (éclairage, `Atmosphere`, `Bloom`, ciel, `StarterPlayer`…) sans demander, même s'il gêne ton essai : le dire et proposer. Avant de choisir un `Brightness` d'effet, lire les valeurs réelles du `BloomEffect` de la place (`studio_arbre` / `studio_code`), pas celles que tu supposes.
- **Le compte rendu dit aussi ce qui n'a PAS été vérifié** (voir `lupo:verification`, section 4). Si une leçon sort d'une correction de l'utilisateur, l'enregistrer avec `retenir` (option `lecon`).

**Ce que Lupo fait / ne fait pas (vérifié dans le code, 2026-11-27)** : il signale les fichiers en cours chez un autre agent (`fichiersAgents.ts`) ; il **réserve Studio** à un agent à la fois (code, playtest, captures : `reservationStudio.ts`), rendu à la fin de son tour ou après 3 min sans action, jamais pendant une action (= le verrou « périmé mais jamais volé » de RoClicks, avec 3 min au lieu de 300 s) ; la synchro s'arrête sur un « conflit » de place qu'il faut confirmer (bouton « Synchro »). Il n'utilise **pas** de dossier de stage (le code part directement au plugin), et il compare les sources des scripts telles quelles, **sans** ramener `\r\n` à `\n`. Ne pas dire qu'il fait plus.
