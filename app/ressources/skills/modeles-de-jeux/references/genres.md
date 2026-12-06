# Détails par genre (roblox-ts)

Chemins relatifs à `src/`. « Profil » = données sauvegardées du joueur (voir le skill `serveur-securise`, references/donnees.md).

## Simulateur
- **Systèmes** : `Économie/Monnaie` (gain par clic, serveur), `Progression/Améliorations` (multiplicateurs achetés), `Progression/Renaissance` (remet la monnaie à 0 contre un bonus permanent), `Interface/HUD`.
- **Fichiers** : `shared/config.ts` (gain de base, prix des améliorations avec croissance, coût de renaissance), `server/economie.server.ts`, `server/ameliorations.ts`, `client/interface/…`.
- **Profil** : `monnaie`, `ameliorations: Record<string, number>` (niveaux), `renaissances`.
- **Sécurité** : le clic envoie juste « clic » ; le serveur limite le débit (ex. 15 par seconde max) et calcule le gain.
- **Prix progressifs** : `math.floor(prixBase * croissance ** niveau)` (croissance ~1,15).
- **Suite** : zones à débloquer, pets (voir plus bas), quêtes du jour.

## Obby
- **Systèmes** : `Monde/Étapes` (dossier `Workspace.Etapes` avec des parties numérotées), `Progression/Checkpoints`, `Gameplay/Pièges` (parties qui tuent, plateformes mobiles), `Interface/HUD` (étape actuelle, bouton « passer » optionnel).
- **Fichiers** : `server/checkpoints.server.ts`, `server/pieges.server.ts`, `shared/config.ts`.
- **Profil** : `etape` (la plus haute atteinte).
- **Logique** : `Touched` sur chaque checkpoint côté serveur ; accepter seulement l'étape `actuelle + 1` (pas de saut d'étapes) ; au respawn, `CharacterAdded` → placer le personnage sur le checkpoint (`PivotTo`).
- **Pièges** : tag `CollectionService` (« Mortel ») plutôt qu'un script par partie ; vérifier que la partie touchée appartient bien à un personnage avec un Humanoid.
- **Suite** : chronomètre, classement du meilleur temps, effets de fin.

## Tycoon
- **Systèmes** : `Monde/Terrains` (réclamer un terrain libre à l'arrivée, le libérer au départ), `Économie/Production` (droppers qui créent des pièces, convoyeur, collecteur qui ajoute la valeur), `Boutique/Boutons` (chaque bouton achète un objet et en fait apparaître d'autres), `Interface/HUD`.
- **Fichiers** : `server/terrains.server.ts`, `server/production.ts`, `server/boutons.ts`, `shared/config.ts` (liste ordonnée des achats : id, prix, prérequis).
- **Profil** : `pieces`, `construits: string[]` (ids des boutons achetés : reconstruire le tycoon au chargement à partir de cette liste ; ne pas l'appeler `achats`, nom déjà pris par les reçus Robux de lupo:monetisation).
- **Objets** : modèles rangés dans `ServerStorage` (copiés à l'achat), pas dans le Workspace.
- **Performance** : limiter le nombre de pièces qui tombent (détruire après X secondes, plafonner par terrain) ; ou calculer le revenu sans pièces physiques.
- **Sécurité** : le bouton se déclenche par contact côté serveur ; vérifier que le joueur est le propriétaire du terrain et a l'argent.

## Jeu de pets
- **Systèmes** : `Objets/Pets` (définitions : id, nom, rareté, multiplicateur), `Récompenses/Œufs` (prix, table de chances), `Objets/Inventaire` (posséder, équiper, supprimer, limite de place), `Monde/Suivi` (le pet suit le joueur, côté client pour la fluidité), `Interface/Inventaire` et `Interface/Ouverture` (animation d'éclosion).
- **Fichiers** : `shared/pets.ts`, `shared/oeufs.ts`, `server/oeufs.server.ts`, `server/inventaire.ts`, `client/suivi.client.ts`, `client/interface/…`.
- **Profil** : `pets: { uid: string; id: string; equipe: boolean }[]` (uid = `HttpService.GenerateGUID(false)`), `placeMax`.
- **Tirage** (serveur) : fonction `tirer(liste, hasard)` et table de poids de lupo:equilibrage (`hasard` = `new Random().NextNumber()`), % vérifiés avec son `chances.mjs`. Le client reçoit le résultat **après** le tirage, puis joue l'animation.
- **Modèles** : budgets, pivot et variantes Gold / Diamond / Shadow / Rainbow / Neon dans lupo:modelisation-blender.
- **Bonus** : multiplicateur total = produit (ou somme) des pets équipés, recalculé par le serveur quand l'équipement change.
- **Échanges entre joueurs** : seulement avec un verrou de session (risque de duplication) — à proposer plus tard.

## Jeu à manches
- **Systèmes** : `Gameplay/Manches` (machine à états : Attente → Entracte → Partie → Fin), `Monde/Cartes` (choix ou vote de carte, copiée depuis `ServerStorage`), `Récompenses/FinDeManche`, `Interface/Statut` (texte « Entracte : 10 s », compte à rebours).
- **Fichiers** : `server/manches.server.ts`, `server/cartes.ts`, `shared/config.ts` (joueurs minimum, durées), `shared/etat.ts` (type de l'état partagé).
- **Diffusion** : le serveur met l'état dans des attributs (`Workspace.SetAttribute("Etat", …)`, `"FinManche"` = `workspace.GetServerTimeNow() + durée`) ; le client calcule le compte à rebours lui-même (pas un message par seconde).
- **Cas limites** : joueur qui part pendant la partie, plus assez de joueurs → retour en attente, joueur qui arrive en cours de partie (spectateur).
- **Nettoyage** : détruire la carte et déconnecter les événements de la manche à chaque fin.
