---
name: modeles-de-jeux
description: Plans de départ pour les genres Roblox courants en roblox-ts — simulateur (clics, améliorations, renaissances), obby (étapes, checkpoints), tycoon (terrain, droppers, boutons d'achat), jeu de pets (œufs, rareté, équipement) et jeu à manches (lobby, entracte, partie). À utiliser quand l'utilisateur veut commencer un nouveau jeu de ce type ou ajouter un de ces systèmes classiques.
---

# Modèles de jeux

Chaque modèle donne la liste des systèmes, les fichiers, les données sauvegardées et une **première version jouable**. Toujours : présenter le plan (skill `planifier`), sécuriser côté serveur (skill `serveur-securise`), faire l'interface avec le skill `interfaces`, vérifier (skill `verification`). Mettre tous les chiffres (prix, gains, durées, chances) dans `src/shared/config.ts` pour pouvoir équilibrer sans toucher au code.

Détails par genre : [references/genres.md](references/genres.md).

## Choisir
| Genre | Boucle du joueur | Premier jalon jouable |
|---|---|---|
| Simulateur | cliquer → gagner → améliorer → renaître | bouton qui donne de la monnaie + 1 amélioration + sauvegarde |
| Obby | sauter → atteindre le checkpoint → étape suivante | 5 étapes, checkpoints sauvegardés, parties mortelles |
| Tycoon | réclamer un terrain → les machines produisent → acheter la suite | 1 terrain, 1 dropper, 1 collecteur, 3 boutons d'achat |
| Pets | ouvrir un œuf → obtenir un pet → l'équiper → bonus | 1 œuf, 3 raretés, inventaire, 1 pet équipé qui multiplie les gains |
| Manches | lobby → entracte → partie → récompense → retour | boucle de manche complète sur 1 carte, minimum de joueurs |

## Règles communes
- Une étiquette `//@system Catégorie/Nom` par fichier (ex. `Économie/Monnaie`, `Progression/Améliorations`, `Monde/Étapes`, `Objets/Pets`, `Interface/HUD`).
- Les tirages au hasard (œufs, butins) se font **sur le serveur**, avec `new Random()` et des poids lus dans la config.
- Les classements (`leaderstats`) sont créés par le serveur ; pour un classement global, `OrderedDataStore`.
- Monétisation optionnelle (Game Pass ×2, Developer Products) seulement si l'utilisateur la demande, via `ProcessReceipt`.
- Commencer petit : le premier jalon doit être jouable en une session de travail, puis on ajoute.
- **`Workspace.StreamingEnabled`** (activé par défaut dans les nouvelles places) : le client ne reçoit que la map proche de lui, et les objets lointains arrivent plus tard. Pour un obby, un parcours ou une petite map où le client touche des objets de la map (pièces, plateformes qui bougent, checkpoints, zones), c'est un piège : `WaitForChild` sans fin, pièces invisibles, plateformes absentes. Petite map → le **désactiver** (`studio_code` : `workspace.StreamingEnabled = false`, dans **chaque** place) et le dire à l'utilisateur. Grande map → le garder, mettre `ModelStreamingMode = Persistent` sur les modèles dont le client a besoin partout, et ne jamais supposer côté client qu'une pièce de la map est déjà là.
- **Plusieurs places** (niveaux, lobby) : la téléportation (`TeleportService`) ne marche que dans le jeu en ligne. Dans Studio, afficher un message à la place. Pour qu'elle marche, l'utilisateur doit **publier chaque place séparément** (Fichier → Publier sur Roblox dans le Studio de cette place : publier la place de départ ne publie pas les autres), et le jeu doit être **public** (sinon Roblox répond « place is restricted », erreur 773). Le rappeler dans le résumé de fin, avec la liste des places à publier.
