---
name: jeux-relies
description: Brancher « Mes jeux reliés » dans un jeu Roblox roblox-ts — bonus ami (+5 % quand un ami Roblox est dans le même serveur), badge « a joué 60 min » et bonus des jeux (+10 % pour toujours dans tous les jeux de l'utilisateur dès qu'un de leurs badges est gagné), les deux additionnés, et fenêtre « My games » qui liste les autres jeux et y téléporte. À charger quand l'utilisateur parle de jeux reliés, de bonus d'ami, de bonus entre ses jeux, de « My games », de promo croisée, ou quand Lupo demande de brancher les jeux reliés.
---

# Mes jeux reliés (roblox-ts)

**Lupo a déjà tout préparé** quand l'utilisateur coche « Mes jeux reliés » (panneau Roblox) : la liste et le code sont dans le projet. Ton travail : **brancher** le bonus sur les gains, dessiner la fenêtre, vérifier. Ne réécris pas ces modules.

| Fichier | Rôle | Toucher ? |
|---|---|---|
| `src/shared/listeJeuxRelies.json` | Liste des jeux (nom, place de départ, univers, badge) + chiffres (5 / 10 / 60) | **Jamais** (Lupo la réécrit dans tous les jeux reliés) |
| `src/shared/jeuxRelies.ts` | Lecture de la liste, `ATTRIBUTS`, `iconeJeu` | Non |
| `src/server/jeuxRelies/JeuxRelies.ts` | Bonus ami, badges, bonus des jeux, téléportation | Non (sauf bug) |
| `src/client/jeuxRelies.ts` | `JeuxReliesClient` : liste, bonus, `aller` | Non |

Règles fixées par l'utilisateur : bonus ami **+5 %** si au moins un ami est dans le serveur ; badge du jeu après **60 min cumulées** (toutes parties) dans ce jeu ; **+10 % pour toujours** si le joueur a le badge d'un des jeux de la liste (**ce jeu compris**) ; les deux **s'additionnent** (15 % maximum) ; le bonus s'applique en général à **l'argent** gagné (demande à l'utilisateur s'il veut autre chose, ex. XP).

## 1. Démarrer le serveur
Dans `src/server/main.server.ts`, après `Sauvegarde.demarrer()` :
```ts
import { JeuxRelies } from "./jeuxRelies/JeuxRelies";
JeuxRelies.demarrer({ tempsDeJeu: (j) => Sauvegarde.obtenir(j)?.tempsDeJeu }); // secondes cumulées, sauvegardées
```
Le modèle « Jeu complet » a déjà `tempsDeJeu` dans le profil (mis à jour à chaque sauvegarde, toutes les 60 s). Projet sans ce champ : ajoute-le au profil sauvegardé (jamais un compteur en mémoire seulement : il doit survivre aux parties). Sans `tempsDeJeu`, le badge n'est jamais donné.

## 2. Appliquer le bonus aux gains (serveur seulement)
À CHAQUE endroit où le joueur gagne de l'argent (clic, vente, récompense, dropper…), jamais pour les achats en Robux ni les remboursements :
```ts
const gain = math.floor(base * JeuxRelies.multiplicateur(joueur)); // 1.15 avec +15 %
Sauvegarde.modifier(joueur, (p) => (p.pieces += gain));
```
Cherche tous les gains (`pieces +=`, `Config.Gain…`) et passe-les par une seule fonction (ex. `donnerPieces(joueur, base)`) pour ne pas en oublier. Petits gains : `math.floor` peut manger le bonus (1 × 1.15 = 1) ; garde un reste décimal par joueur ou arrondis au-dessus si l'utilisateur préfère.

## 3. Fenêtre « My games » + bonus affiché (skill lupo:images-interface)
- Dessine-la dans l'éditeur d'images (jamais d'interface en code) : un **bouton** discret « My games » (HUD), une **fenêtre** avec titre, une ligne de règles, une zone qui défile avec **UNE carte modèle** (icône `ImageLabel`, nom, bouton « Play »), un bouton fermer (`LupoFerme`). Textes en anglais (skill lupo:jeu-en-anglais), ex. « +5% cash with a friend here », « +10% cash forever after 60 min in any of our games ».
- Une **pastille de bonus** près de l'argent : « +15% » (cachée à 0 %).
- Code client : cacher le bouton si `!JeuxReliesClient.actifs()`. Remplir la liste en clonant la carte pour chaque jeu de `JeuxReliesClient.jeux()` : `icone.Image = jeu.icone`, nom, et pour le jeu actuel « You are here » à la place de Play. Clic Play → `JeuxReliesClient.aller(jeu.placeId)` (désactiver le bouton 3 s). `JeuxReliesClient.surBonus((b) => …)` pour la pastille. `JeuxReliesClient.surEchec((r) => …)` : petit message (« Teleport failed, try again »).
- Chiffres : `JeuxReliesClient.regles()` (bonusAmi, bonusJeux, minutes) au lieu de les écrire en dur.

## 4. Vérifier (skill lupo:verification)
- Compile (`npx rbxtsc`), puis playtest. Dans Studio : pas de badge donné ni de téléportation (Roblox l'interdit) ; la sortie l'écrit (« [Jeux reliés] … impossible dans Studio »). Les joueurs de test ne sont jamais amis.
- Pour tester le bonus : `studio_code` côté serveur pendant un Play → `JeuxRelies.simuler(joueur, { ami: true, jeux: true })` puis vérifier l'attribut `BonusPourcentage` = 15 et un gain × 1.15 ; et la fenêtre avec `studio_capture`.
- « Éteint ici : ce jeu n'est pas dans la liste » dans la sortie = place locale non publiée, ou jeu pas relié dans Lupo : normal hors ligne.

## À dire à l'utilisateur à la fin
- Chaque jeu doit avoir **son badge** (Creator Hub → le jeu → Badges ; 5 gratuits par jour, puis 100 Robux) et son lien collé dans Lupo (panneau Roblox → Mes jeux reliés). Sans badge, ce jeu ne donne pas le bonus.
- **Publier chaque jeu relié** après le branchement (et après l'ajout d'un nouveau jeu à la liste : Lupo met la liste à jour partout, mais elle n'est en ligne qu'après publication).
- Si la téléportation échoue en ligne : cocher « Allow Third Party Teleports » (paramètres du jeu → Sécurité) dans les deux jeux.
- Ne jamais récompenser un « j'aime » ou un favori (Roblox le refuse, d'après les créateurs). Aucune règle trouvée n'interdit le bonus d'ami ni le bonus entre ses propres jeux.
