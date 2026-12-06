---
name: jeu-en-anglais
description: Tout ce que les joueurs voient dans un jeu Roblox est écrit en anglais (interface, boutons, messages, noms d'objets, classement, notifications, panneaux, dialogues, voix, textes dans les images, nom et description du jeu, Game Passes), même quand l'utilisateur demande en français. À charger dès qu'on écrit ou modifie un texte visible par les joueurs : interface, boutique, menu, tutoriel, message, notification, nom d'objet / de pet / de zone, quête, dialogue, panneau, image avec du texte, voix, Game Pass, badge, description du jeu.
---

# Jeu en anglais

**Règle : tout texte vu par les joueurs est en anglais.** Un jeu en anglais touche bien plus de joueurs, et Roblox traduit automatiquement l'anglais vers les autres langues (dont le français). Avec l'utilisateur, tu continues à parler **français**.

L'utilisateur demande souvent en français (« ajoute un bouton Acheter ») : tu écris le texte en anglais (`Buy`) et tu lui dis en une ligne ce que ça veut dire si ce n'est pas évident (« bouton **Buy** (Acheter) »).

**Exception :** si l'utilisateur demande explicitement un jeu (ou un texte) en français ou dans une autre langue, fais-le. Si c'est pour tout le jeu, propose de le retenir (outil `retenir`, portée projet).

## Ce qui doit être en anglais (vu par les joueurs)
- Interface : `Text`, `PlaceholderText` des TextLabel / TextButton / TextBox, titres de fenêtres, infobulles, écrans de chargement, tutoriel.
- Noms affichés : **colonnes de `leaderstats`** (le nom de l'IntValue s'affiche : `Coins`, `Level`, pas `Pièces`), **`Tool.Name`** (affiché dans le sac à dos), équipes (`Team.Name`), `Humanoid.DisplayName` des PNJ, objets / pets / zones / quêtes montrés au joueur.
- Messages : `joueur.Kick("…")`, notifications (`StarterGui.SetCore("SendNotification")`), messages système du chat, textes des `ProximityPrompt` (`ActionText`, `ObjectText`), `BillboardGui` et `SurfaceGui` (panneaux dans le monde).
- Dialogues, sous-titres, cinématiques ; **voix générées** (texte et voix en anglais).
- **Images** : icônes, miniatures, panneaux avec du texte → texte en anglais dans la demande de génération (mieux : pas de texte dans l'image, il se traduit mal et vieillit vite).
- Sur Roblox : **nom et description du jeu**, noms et descriptions des **Game Passes**, Developer Products, badges, noms des assets publiés.

## Ce qui reste comme dans le projet (pas vu par les joueurs)
- Noms de variables, fonctions, fichiers, commentaires, ligne `//@system … — description en français` : on garde la convention du projet (souvent en français).
- `print` / `warn` destinés au créateur, console admin F2 (seul le créateur et ses admins la voient).
- Noms des scénarios de test, notes, plans. Mais un scénario qui lit un texte du jeu utilise le texte anglais (`leaderstats.Coins.Value`).

## Bien écrire
- Anglais simple, court et naturel, celui des jeux Roblox, pas une traduction mot à mot :

| Français | Anglais | | Français | Anglais |
|---|---|---|---|---|
| Pièces | Coins | | Boutique | Shop |
| Niveau | Level | | Acheter / Équiper | Buy / Equip |
| Renaissance | Rebirth | | Possédé | Owned |
| Améliorations | Upgrades | | Récupérer | Claim |
| Récompenses quotidiennes | Daily Rewards | | Pas assez de pièces ! | Not enough coins! |
| Œuf / Coffre | Egg / Chest | | Fermer | Close |
| Familier | Pet | | Jouer | Play |
| Inventaire | Inventory | | Réglages | Settings |
| Vitesse / Saut | Speed / Jump | | Bientôt disponible | Coming soon |
| Quête | Quest | | Victoire / Défaite | You win! / You lose! |

- Boutons : 1 à 2 mots, majuscule au début (`Buy`, `Daily Rewards`). Phrases avec ponctuation anglaise : pas d'espace avant `!` `?` `:`.
- Nombres : `1,000` ou `1K`, `1.5M` (virgule pour les milliers, point pour les décimales), jamais `1 000` ou `1,5`. Pluriels : `1 coin`, `2 coins`.
- Pas de « tu » maladroit traduit : impératif court (`Collect 10 coins`, `Press E to open`).
- Phrases entières plutôt que des morceaux collés (`"You got " + n + " coins"` se traduit mal) : préférer `string.format("+%d Coins", n)` ou une phrase complète par cas.
- Regrouper les textes réutilisés dans un fichier (ex. `src/shared/texts.ts`) quand il y en a beaucoup : plus facile à relire et à corriger.

## Traduction automatique de Roblox
Dire à l'utilisateur, une fois, quand le jeu approche de la publication : Creator Hub → le jeu → **Localization** → langue source **English**, puis activer la capture automatique des textes et la **traduction automatique**. Les joueurs francophones (et les autres) voient alors le jeu dans leur langue.

## Ancien projet avec des textes en français
Ne traduis pas tout le jeu sans qu'on te le demande. Les textes que tu ajoutes ou modifies sont en anglais ; signale en une ligne qu'il reste des textes en français et propose de les traduire (liste courte des fichiers concernés).

## Vérifier avant de dire « c'est fini »
- Chercher les textes français restants dans `src/` : chaînes avec des accents (`[éèêàâùûôîçœ]`) ou des mots français courants (`Acheter`, `Pièces`, `Niveau`, `Fermer`, `Tu `…) dans des `Text`, `Name` affichés, `Kick`, notifications. Les commentaires et les logs ne comptent pas.
- Sur une capture (`studio_capture`, `voir_ecran`) : relire chaque texte visible.
