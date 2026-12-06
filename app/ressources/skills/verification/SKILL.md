---
name: verification
description: Vérifier qu'un changement marche vraiment avant de dire « c'est fini » dans un jeu Roblox roblox-ts — compilation rbxtsc, playtest dans Studio avec verdict RÉUSSI/RATÉ (outil studio_playtest de Lupo), scénarios rejouables qui simulent touches, clics et texte tapé (Tests/*.scenario.json), 2 à 4 joueurs, téléphone simulé, mesures de vitesse, lecture de la sortie, capture d'écran, correction. À utiliser à la fin de chaque tâche qui modifie le code ou le jeu.
---

# Vérifier avant de dire « c'est fini »

Ne jamais annoncer qu'une fonction marche sans l'avoir vérifiée. Si une étape est impossible (Studio fermé, plugin Lupo pas connecté), le dire clairement à l'utilisateur au lieu de faire comme si c'était testé.

## 1. Ça compile
- `npm install` si `node_modules/` manque, puis `npx rbxtsc` à la racine du projet.
- Zéro erreur exigée. Lire chaque erreur et corriger la cause, pas le symptôme : pas de `as unknown as X`, pas de `// @ts-ignore`, pas de `any` pour faire taire le compilateur.
- Ne jamais toucher `out/` ni `include/` (générés).

## 2. Ça tourne dans Studio (outils Studio de Lupo)
1. La synchro de Lupo envoie le code tout seul après chaque compilation réussie ; `studio_playtest` attend qu'elle ait fini et dit si Studio a la dernière version. S'il répond que le Studio n'est pas relié ou qu'il y a un conflit : demander à l'utilisateur ce qu'affiche le bouton « Synchro » en bas de Lupo (c'est à lui de choisir la bonne place ; ne jamais forcer).
2. Au besoin, vérifier avec `studio_arbre` que les scripts compilés sont là (ex. chemin « ServerScriptService.TS »).
3. Lancer `studio_playtest` :
   - sans `code` : le jeu tourne quelques secondes, RATÉ s'il y a une erreur (serveur ou client) ;
   - avec un `code` de test qui vérifie la demande, ex. `local j = lupo.joueur() local ls = j:WaitForChild("leaderstats", 5) lupo.verifier(ls and ls:FindFirstChild("Coins"), "pas de Coins")`. `lupo.personnage()` donne le Character ; `mode = "serveur"` pour une logique qui n'a pas besoin de joueur (plus rapide).
4. RATÉ = pas fini. Lire la sortie : remonter la pile d'appel vers le fichier `.ts` d'origine (le nom du script Luau = le nom du fichier `.ts`), corriger, recompiler, relancer le playtest.
5. Toute ligne `⛔` ou `⚠` liée au code touché = pas fini, même si le verdict est RÉUSSI. Les messages de chargement d'assets ignorés (réseau) ne comptent pas.
6. Pour une interface ou un effet visuel : `studio_capture` (ou `studio_rafale` pour une animation) et regarder vraiment l'image (texte coupé, boutons hors écran, superpositions). En mode édition, rien ne bouge seul : `studio_rafale` avec `code` qui déclenche l'animation / le tween / l'effet (la place est remise comme avant après).

## 2 ter. La map est propre (outil studio_verifier_map)
Après avoir construit ou modifié la map ou un modèle dans Studio (avec `studio_code`, un `.rbxm`, un `.model.json`…), lancer `studio_verifier_map` avec `cible` = ce qui a été construit (ex. « Workspace.Carte.Maison »), puis corriger et relancer jusqu'à ce qu'il ne reste rien (ou seulement ce qui est voulu) :
- **Faces superposées** (scintillement, « z-fighting ») : deux faces dans le même plan, ex. un tapis dont le dessus est au niveau du sol. Décaler la plus petite pièce de 0,02 à 0,05 stud vers l'extérieur de la face, ou changer sa taille pour que les faces ne soient plus confondues. Une pièce en double se supprime. En construisant, éviter le problème dès le départ : un objet posé SUR un autre a sa face du bas exactement sur la face du haut de l'autre (c'est bien), mais un objet posé DANS un autre ne doit jamais avoir une face au même niveau que la sienne.
- **Fentes de lumière** : murs, sols, plafonds posés bout à bout sans se recouvrir (joint à fleur) ou séparés d'une fente fine (jusqu'à 0,5 stud) : un trait de lumière passe au joint (coin de deux murs, bas d'un mur sur le sol, haut d'un mur sous le plafond). **Règle de construction** : enfoncer l'une dans l'autre de **0,1 à 0,3 stud** ET faire **différer leurs tailles de 0,0001 stud** (ex. murs de 1 et de 1,0001 d'épaisseur), pour qu'aucune face ne tombe pile dans le plan d'une autre. Si les deux pièces n'ont pas la même couleur / matière, la partie enfoncée doit plutôt être 0,02 à 0,05 stud plus fine que l'autre (sinon les faces qui se recouvrent scintillent). Appliquer la règle dès la construction, pas seulement après la vérification.
- **Objets qui flottent** : écart de quelques centièmes à quelques studs avec le sol ou le voisin (souvent une erreur de demi-taille dans un calcul de position). Le reposer exactement (position Y = haut du support + taille Y / 2). Si c'est voulu (pièce qui plane, lampe suspendue…), mettre l'attribut `LupoIgnorer = true` sur l'objet.
- **Articulations** : Part0/Part1 ou Attachment0/1 vides, C0/C1 décalés (la pièce saute au lancement), charnière entre deux pièces ancrées (rien ne bouge). **Pièces libres** : ni ancrées ni soudées à du fixe → elles tombent au lancement ; un décor doit être `Anchored = true`.
- **Points d'apparition** : une SpawnLocation enfouie dans une construction ou recouverte (moins de 5 studs libres au-dessus) → les joueurs apparaissent coincés. Avant de construire, regarder ce qu'il y a déjà dans le Workspace (`studio_arbre`) : le modèle « Baseplate » de Studio a une SpawnLocation au centre (0, 0,5, 0). Construire à côté, ou la déplacer exprès.
- **Pièces en double** : même place, même taille, même orientation (souvent un code de construction lancé deux fois). Garder un seul exemplaire ; vérifier que le code ne recrée pas tout à chaque passage.
- **Pièces perdues** : un petit groupe à des centaines de studs du reste, ou sous `workspace.FallenPartsDestroyHeight` (détruit au lancement). Presque toujours une position de travers (signe, demi-taille, repère local au lieu du monde) : la remettre en place.
- **Collisions à juger** : pièce invisible mais solide (elle bloque sans qu'on la voie) ; grand sol ou mur visible avec `CanCollide = false` (on passe au travers). Souvent un oubli, parfois voulu (mur de bordure invisible, décor) : décider, et mettre `LupoIgnorer = true` sur ce qui est voulu.
- **Passages qui bloquent** : l'outil devine où un personnage R15 peut marcher depuis la SpawnLocation (sinon depuis le bord de la zone vérifiée). Il signale une zone où l'on pourrait marcher mais qu'on n'atteint que par un passage trop étroit (moins de 1,9 stud), trop bas (moins de 4 studs libres : le torse cogne) ou une marche trop haute (plus de 9 studs, même en sautant). Élargir (3 studs ou plus), rehausser (au moins 5,5 studs : en dessous de 5, la tête traverse le plafond), ajouter un escalier ou une rampe ; si la zone est un décor qu'on ne doit pas atteindre, laisser.
- **Trous dans le sol** : rien dessous jusqu'au vide, au milieu du sol praticable (souvent un écart entre deux dalles dans un calcul de position). Boucher, sauf piège voulu.
- **Escaliers** : marches de plus de 2,2 studs (il faut sauter) ou de hauteur / profondeur irrégulière (le joueur trébuche). Toutes les marches pareilles, 1 stud de haut c'est confortable ; ou une rampe invisible (WedgePart) par-dessus.
- **Portes et passages trop bas** (échelle humaine) : le personnage mesure environ 5 studs ; une porte ou un couloir de moins de 7 studs de haut paraît écrasé et la caméra frotte. Construire les portes à **7–8 studs de haut et 4 studs de large** au moins. Laisser si c'est voulu (trappe, conduit, cachette).
- **Conseils de performance** : simples suggestions, pas des erreurs (ombres des petites pièces, pièces minuscules, modèles de plus de 1 000 pièces, lumières avec ombres trop serrées, `CollisionFidelity`, `CanTouch` sur le décor). Les appliquer quand c'est sans risque ; avant de mettre `CanTouch = false`, vérifier qu'aucun script n'utilise `.Touched` sur ces pièces.
- Avec une `cible`, les pièces voisines (sol, SpawnLocation, murs autour) comptent aussi : un tapis posé au niveau d'un sol existant est signalé.
- `selectionner: true` sélectionne les objets en cause dans Studio quand il faut les montrer à l'utilisateur ; `studio_capture` avec `cible` = un chemin du rapport pour voir le problème.
- Limites : les faces des MeshPart / Union ne sont pas vérifiées (forme inconnue), et leurs contacts sont approchés par leur boîte.

## 2 bis. Jouer comme un vrai joueur : scénarios (outil studio_playtest, option `scenario`)
Pour tout ce qui passe par les mains du joueur (boutons, menus, touches, saisie de texte, déplacement), écrire un **scénario** au lieu de tout vérifier côté serveur : Lupo simule de vraies entrées dans le client (comme au clavier, à la souris ou au doigt), donc un bouton caché, trop petit ou mal branché fait rater le test.

```json
{
  "nom": "Achat d'une épée",
  "joueurs": 1,
  "etapes": [
    { "attendre_que": "lupo.joueur(1):FindFirstChild('leaderstats') ~= nil", "delai": 10 },
    { "touche": "W", "pendant": 1.5 },
    { "touches": ["LeftShift", "W"], "pendant": 1 },
    { "aller": "Workspace.Boutique.Comptoir" },
    { "touche": "E", "nom": "Ouvrir la boutique" },
    { "clic": "Boutique.Cadre.Epee.Acheter" },
    { "attendre_que": "lupo.joueur(1).leaderstats.Coins.Value == 50", "delai": 3, "message": "l'épée n'a pas été payée" },
    { "verifier": "lupo.gui('Boutique.Cadre').Visible == false", "cote": "client" },
    { "taper": "salut", "dans": "Chat.Saisie", "entree": true },
    { "audit_interface": true }
  ]
}
```

- **Actions** : `touche` (nom de `Enum.KeyCode` : W, Space, LeftShift, E, One… ; `pendant` = maintenue N s, `fois`), `touches` (plusieurs en même temps), `clic` (chemin depuis PlayerGui, ou juste le nom ; ou `[x, y]` = position à l'écran, 0 à 1 = fraction ; `"bouton": "droit"`), `taper` (+ `dans` = la TextBox, `entree`), `aller` (`[x, y, z]` ou chemin d'un objet du jeu ; marche avec Humanoid:MoveTo), `attendre` (secondes).
- **Vérifications** : `verifier` (expression Luau vraie tout de suite), `attendre_que` (vraie avant `delai` s), `code` (Luau libre avec `lupo.verifier`). Côté serveur par défaut ; `"cote": "client"` = dans le client du joueur (`lupo.gui("Boutique.Cadre")` = son interface, `lupo.joueur()` = lui).
- Chaque étape : `"joueur": 2` (qui la fait), `"nom"` (lisible dans le compte rendu). La première étape ratée arrête le scénario : le compte rendu dit pourquoi (« caché par Voile », « Activated jamais déclenché », « bloqué à 12 studs du but »…).
- **Plusieurs joueurs** : `"joueurs": 2` (jusqu'à 4) pour l'échange, le combat, le classement, ce qu'un joueur voit de l'autre. Plus long à démarrer : Studio ouvre une fenêtre par joueur. Prévenir l'utilisateur AVANT : ne pas les fermer (elles se ferment toutes seules à la fin), et se reconnecter à son compte Roblox si une fenêtre le demande.
- **Téléphone / tablette / console** : `appareil` (« telephone », « android », « petit_telephone », « tablette », « console », ou un id du simulateur de Studio) + `orientation`. Les clics deviennent des touchers ; l'interface est examinée à la fin (dépasse de l'écran, texte coupé, bouton caché ou trop petit pour un doigt). Toute interface doit passer sur « telephone » ET « pc ».
- **Rejouer** : `enregistrer: true` range le scénario dans `Tests/<nom>.scenario.json` ; ensuite `scenario: "Tests/achat.scenario.json"` (ou `"achat"`) le rejoue, et `scenario: "tous"` rejoue tous les scénarios du projet. Après un gros changement, rejouer « tous » avant de dire que c'est fini : c'est ce qui attrape ce qu'on a cassé sans le vouloir.
- Le même pouvoir existe dans un `code` de test : `lupo.touche(1, "W", 1.5)`, `lupo.clic(2, "Boutique.Acheter")`, `lupo.taper(1, "salut", "Chat.Saisie", true)`, `lupo.aller(1, {10, 3, 0})` (RATÉ si l'action échoue).

**Mesures de vitesse** (dans chaque résultat) : images par seconde du serveur et des clients, pire image, mémoire, objets, réseau, dessins. Regarder les lignes `⚠` : chute sous 30 images/s, à-coup de plus de 250 ms, objets qui s'accumulent (jamais détruits), réseau au-dessus de 50 ko/s. Ce sont des mesures dans Studio sur le PC : un vrai téléphone est plus lent, donc un ⚠ ici est sérieux.

## 2 quater. Ce que Lupo contrôle tout seul, et ce qu'il faut regarder soi-même (repères RoClicks, à confirmer en test)
RoClicks passe chaque interface dans un balayage de propriétés (`PropertySweep`) sur 3 tailles : 844×390, 1366×768, 1920×1080. Lupo n'a pas ce balayage tel quel. Voici ce qui est couvert (vérifié dans le code de Lupo) et ce qui ne l'est pas. Ne jamais dire « contrôlé » pour une ligne « à regarder ».

| Contrôle (nom RoClicks) | Dans Lupo | Quoi faire |
|---|---|---|
| Texte qui ne rentre pas (`TEXT_NOFIT`) | Oui : `voir_ecran` (« le texte déborde de sa boîte », « trop petit ») ; scénario avec `appareil` ou `audit_interface` en partie (« texte coupé », pas pour `TextScaled`) | Essayer le texte le plus long. |
| Cible tactile trop petite (`TAP_SMALL`, RoClicks : < 48 px) | Oui : `voir_ecran` avertit sous 44 pt sur téléphone / tablette, la partie sous 44 px (appareil tactile simulé seulement) | Entre 44 et 48 px, pas d'avertissement : viser 48 pour les boutons principaux (repère RoClicks ; le minimum de `interfaces` reste 44). |
| Rogné (`CLIPPED`) | Oui : `voir_ecran` et la partie signalent un bouton ou un texte « rogné par » un parent `ClipsDescendants` (pas dans une `ScrollingFrame`, qui défile) | Une image ou un cadre décoratif coupé n'est pas signalé (souvent voulu, ex. barre de progression) : regarder l'image. |
| Chevauchement (`OVERLAP`) | Partiel : un bouton ou une `TextBox` caché par un autre bouton (« est caché par »), ou sous le joystick / la barre de Roblox | Texte sur texte, image sur image : à l'œil. |
| Image qui ne charge pas (`IMG_NOT_LOADED`) | Partiel : `voir_ecran` dit « image introuvable » (id ou fichier non résolu dans l'aperçu). Aucun test réel dans une partie | Dans un scénario, une étape `code` avec `"cote": "client"` qui lit `IsLoaded` des `ImageLabel` (à essayer ; le `code` simple de `studio_playtest` tourne côté serveur) ; id de Decal ≠ id d'image (voir `interfaces`). |
| `BillboardGui` (`BILLBOARD`) | Non : aucun avertissement de rognage | Vérifier que tout tient dans sa `Size` (voir `interfaces`). |
| 3 tailles | Oui, au choix : `voir_ecran` avec `appareils` (4 au plus par appel) : `iphonese` (667×375, le plus petit, conseillé par `interfaces`) ou `iphone14` (844×390, la taille de RoClicks), `portable` (1366×768), `fullhd` (1920×1080) | Les trois au moins avant de dire « fini » (`iphonese` + `iphone14` si la place est juste). |

Autres pièges de vérification (chiffres de RoClicks) :
- **Studio pas au premier plan** : il bride son affichage à 15 images/s exactement, ce qui fausse toutes les mesures de vitesse. Lupo le devine déjà (avertissement si le client fait moins de 25 images/s en moyenne) ; en cas de doute, demander à l'utilisateur de garder Studio devant et relancer.
- **Captures** : RoClicks note que ses captures en 2× ont du magenta et qu'un `BillboardGui` n'y est jamais rendu. Lupo photographie la fenêtre de Studio (une autre méthode ; ses 4 carrés magenta ne servent qu'à repérer la vue 3D et sont retirés avant la photo). Un `BillboardGui` visible ou non dans une capture de Lupo : pas testé. Ne pas conclure qu'il est cassé parce qu'il manque sur l'image : le vérifier par un `code` de test.
- **Caméra** : pour cadrer, Lupo règle déjà `CFrame` ET `Focus` (Studio tourne la caméra vers son `Focus`). Il attend 0,15 s que Studio dessine ; RoClicks attend 0,4 s. Si l'image ne montre pas encore le changement, passer `delai` à `studio_capture` (0 à 10 s), par exemple 0,4.
- **Mode édition** : d'après RoClicks, `PreSimulation` et `Stepped` ne tournent pas, `Heartbeat` oui (Lupo s'appuie sur `Heartbeat` pour faire avancer les animations d'une rafale). Un code de rafale ou de `studio_code` qui attend `PreSimulation` ne fera rien : utiliser `Heartbeat`, ou vérifier en partie (`studio_playtest`). Pas testé par Lupo pour `PreSimulation`.
- **`require` en cache** : en édition, Studio garde le résultat du premier `require` d'un module même après une synchro. Déjà traité par Lupo depuis le 2026-11-27 (`requireFrais`) pour le code lancé par ses outils : les modules sont relus depuis leur `Source` à chaque exécution. Rien à faire de plus.

## 3. Ça fait ce qui était demandé
- Reprendre la demande de l'utilisateur point par point et vérifier chacun (pas seulement « aucune erreur ») : un `lupo.verifier` par point quand c'est possible.
- Penser aux cas limites : joueur qui quitte au milieu, deux joueurs en même temps, valeur à zéro, achat sans assez d'argent, respawn.
- Pour les données : vérifier que la sauvegarde se recharge (en Studio, les DataStores demandent « Enable Studio Access to API Services » dans les réglages du jeu ; sinon le dire). Attention : en Studio, c'est la **vraie** base de données du jeu publié.

## 4. Le compte rendu
- Dire ce qui a été vérifié et comment (« compilé sans erreur, playtest RÉUSSI : le joueur reçoit bien 10 Coins, la sortie est propre »).
- Dire ce qui n'a PAS pu être vérifié, et pourquoi.
- Si un bug reste, le dire avec le message d'erreur exact.

## 5. Ranger
- Retirer les `print` de débogage ajoutés pendant le test.
- Mettre à jour l'étiquette `//@system` et `Notes/Architecture.md` si un système a changé.
