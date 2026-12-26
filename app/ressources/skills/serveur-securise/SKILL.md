---
name: serveur-securise
description: Gameplay Roblox sûr côté serveur en roblox-ts — RemoteEvents validés, limites de débit, anti-triche, achats (ProcessReceipt), dégâts calculés par le serveur, texte filtré, et sauvegardes DataStore sans perte (retries, UpdateAsync, BindToClose). À utiliser dès que le code touche à l'argent, l'inventaire, les achats, les dégâts, les récompenses, le réseau client/serveur ou la sauvegarde des joueurs.
---

# Gameplay serveur sûr (roblox-ts)

**Règle d'or : le client ment.** Tout ce qui a de la valeur (monnaie, inventaire, niveau, dégâts, achats, récompenses, permissions) est décidé et stocké par le **serveur**. Le client envoie seulement une **intention** (« je veux acheter l'objet `epee` »), jamais un résultat (« j'ai maintenant 500 pièces », « j'ai fait 80 dégâts », « ça coûte 0 »).

## Les événements réseau
- Créer les remotes **côté serveur**, dans un dossier `ReplicatedStorage.Remotes`. Le client les attend avec `WaitForChild`. Modèle : [references/remotes.md](references/remotes.md).
- Avant d'ajouter un remote, chercher ceux qui existent déjà (`OnServerEvent`, `OnServerInvoke`, `FireClient`) et réutiliser le même dossier.
- Arguments reçus par `OnServerEvent` : **tous typés `unknown`** (le premier paramètre est le joueur, fourni par Roblox).
- Ordre des vérifications, du moins cher au plus cher, et sortie dès qu'une échoue :
  1. débit (le joueur n'envoie pas trop vite) ;
  2. type (`typeIs`) et forme ;
  3. nombres : pas NaN (`n !== n`), pas l'infini, dans la plage permise, entiers si besoin (`math.floor(n) === n`) ;
  4. valeur autorisée (l'id existe dans les réglages du serveur) ;
  5. instance : bonne classe (`IsA`), bon endroit (`IsDescendantOf`), appartient au joueur ;
  6. règles du jeu : assez d'argent, distance (`(a.sub(b)).Magnitude`), temps de recharge, état (vivant, dans la bonne zone).
- Dans un handler qui attend (`task.wait`, DataStore…), **réserver** le temps de recharge avant la première attente, sinon deux messages passent en même temps.
- `RemoteEvent` pour tout ce qui compte. `UnreliableRemoteEvent` seulement pour des effets remplaçables (visée, particules), moins de 1000 octets, jamais pour l'argent ou les dégâts.
- `RemoteFunction` : le client peut l'appeler, mais le serveur **ne doit jamais** appeler `InvokeClient` (blocage possible) → `FireClient` + un événement de réponse.
- Envoyer des ids, pas des objets ou des tables énormes. Les fonctions et métatables ne passent pas le réseau.
- `ProximityPrompt.Triggered`, `ClickDetector.MouseClick`, `DragDetector` : ce sont aussi des entrées du joueur → mêmes vérifications (distance, état).

## Limite de débit (par joueur et par action)
```ts
const dernierAppel = new Map<Player, number>();
export function tropRapide(joueur: Player, delaiSecondes: number): boolean {
	const maintenant = os.clock();
	if (maintenant - (dernierAppel.get(joueur) ?? 0) < delaiSecondes) return true;
	dernierAppel.set(joueur, maintenant);
	return false;
}
Players.PlayerRemoving.Connect((j) => dernierAppel.delete(j));
```
Une `Map` par action. Toujours vider l'état du joueur dans `PlayerRemoving`.

## Combat et dégâts
- Le serveur calcule les dégâts à partir de **ses** réglages (arme équipée côté serveur).
- Tir : le client envoie la direction ; le serveur refait son propre raycast depuis la position du personnage. Ne jamais accepter la cible ou le point d'impact fournis par le client.
- Anti-triche de déplacement : tolérance large (environ ×1,5), écrire dans les logs avant de punir, ne jamais expulser sur un seul signe.

## Achats Robux
Tout le détail (un seul `ProcessReceipt`, sauvegarde avant `PurchaseGranted`, `PurchaseId` gardés, Game Passes, « Delivering… ») est dans **lupo:monetisation** : le charger dès qu'il y a un achat. Ici, la seule règle : le client ne prouve jamais un achat (`PromptPurchaseFinished` côté client ne compte pas).

## Texte écrit par les joueurs
- Tout texte affiché à d'autres joueurs (nom d'animal, panneau, message) passe par `TextService.FilterStringAsync` (serveur, `pcall`), puis `GetNonChatStringForBroadcastAsync()` (public) ou `GetNonChatStringForUserAsync(id)` (un joueur). En cas d'échec : ne rien afficher, jamais le texte brut.
- Jamais `RichText` sur du texte écrit par un joueur.

## Sauvegarde des joueurs (DataStore)
**Si le projet a déjà `src/server/donnees/Sauvegarde.ts`** (modèle « Jeu complet » de Lupo, avec verrou de session) : l'utiliser (`Sauvegarde.modifier`, champs dans `src/shared/profil.ts`), ne pas en écrire une autre.
Sinon, modèle complet : [references/donnees.md](references/donnees.md). L'essentiel :
- Clé `joueur_<UserId>` (jamais le nom). Chaque appel dans un `pcall`, avec 3 essais et une attente qui double.
- **Si le chargement échoue, ne jamais créer un profil vide qui écraserait la vraie sauvegarde** : marquer le joueur « non chargé », ne pas sauvegarder, le prévenir (ou l'expulser avec un message).
- `nil` au chargement = nouveau joueur → copie du profil par défaut.
- Écrire avec `UpdateAsync` (la fonction ne doit ni attendre, ni avoir d'effet de bord : elle peut tourner deux fois).
- Sauvegarder à la sortie (`PlayerRemoving`), toutes les 60 s, et dans `game.BindToClose` (Roblox coupe le serveur à 30 s : sauvegardes en parallèle avec `task.spawn`, attendre leur fin **25 s au plus**).
- Seules les valeurs JSON se sauvegardent : convertir Vector3, CFrame, Color3 ; jamais d'Instance. Refuser NaN et l'infini.
- En Studio : « Enable Studio Access to API Services » doit être activé (sinon erreur `StudioAccessToApisNotAllowed`), et Studio écrit dans les **vraies** données du jeu publié.
- Pour un jeu sérieux (plusieurs serveurs, échanges entre joueurs), un **verrou de session** est nécessaire (voir references/donnees.md) ou une bibliothèque éprouvée comme ProfileStore (vérifier sur npm qu'une version @rbxts existe avant de l'installer).

### Sauvegarde robuste : les valeurs de Lupo
Le modèle « Jeu complet » (`Sauvegarde.ts`) fait déjà tout ce qui suit : **ne pas le réécrire**. Pour un projet sans ce modèle, reprendre les mêmes valeurs : bail de **300 s** (5 min) renouvelé par la sauvegarde automatique **toutes les 60 s** ; environ 15 s d'essais pour prendre le verrou puis **expulsion, jamais de vol** ; `BindToClose` jusqu'à **25 s** ; sauvegarde ratée réessayée après 15 s, 30 s, 60 s puis toutes les 90 s ; départ = 5 essais puis réessais en fond (un joueur qui revient sur le même serveur attend jusqu'à 30 s) ; NaN / infini remis à la dernière valeur sauvegardée. (Le `SessionStore` de RoClicks prend un bail de 180 s : les deux marchent tant que la sauvegarde automatique est bien plus fréquente que le bail.)
- **Verrou dans la même clé que les données.** Le verrou (id de session + heure de fin du bail) est écrit **dans la valeur sauvegardée**, par le même `UpdateAsync` que les données : une seule écriture = pas de moment où les données sont posées mais le verrou oublié, ni l'inverse. Passé le délai d'attente, ne pas voler le verrou : expulser le joueur avec un message (règle « Si le chargement échoue » plus haut : jamais de données par défaut). L'identifiant de session : un GUID, car `game.JobId` est vide en Studio (voir references/donnees.md).
- **Échecs de sauvegarde : attente qui grandit** (valeurs ci-dessus) au lieu de marteler le DataStore ; revenir à la première attente après une réussite.
- **Planifier AVANT d'écrire.** Fixer l'heure de la prochaine sauvegarde (`prochaine = os.clock() + intervalle`) **avant** d'appeler le DataStore, pas après. Sinon un appel qui échoue ou qui reste bloqué empêche de jamais replanifier, et la boucle de sauvegarde s'arrête pour ce joueur.
- **Une erreur 502 n'est PAS « DataStore désactivé ».** Un message `502` (ou « API Services rejected request ») est une panne passagère de Roblox : **réessayer** avec l'attente ci-dessus, ne jamais couper les sauvegardes pour le reste de la partie. Seul « accès aux API désactivé » (Studio sans « Enable Studio Access to API Services », erreur `StudioAccessToApisNotAllowed` / 403) veut dire désactivé.
- **`BindToClose` : attendre que tout finisse, 25 s au plus.** Lancer les sauvegardes en parallèle (`task.spawn`), compter celles qui restent, et attendre en boucle (`task.wait(0.1)`) jusqu'à ce qu'il n'en reste aucune **ou** que 25 s soient passées (Roblox coupe le serveur à 30 s : ne pas viser pile 30). Sans attente, la fonction se termine et Roblox ferme le serveur avant la fin des écritures.
- **DataStore factice pour les tests.** Faire passer la sauvegarde par une petite interface (`obtenir`, `modifier`) pour pouvoir y brancher un faux DataStore en mémoire (une `Map<string, unknown>`) : pas de quota, pas de vraies données touchées, et on peut simuler des pannes (échec 502 à la demande, lenteur) pour vérifier retry, backoff, kick et `BindToClose`. À utiliser dans Studio pour tester ; jamais le faux store en production. (Idée : Lupo n'en fournit pas encore ; à écrire dans le projet si on veut ces tests.)
- **Versions du profil (migrations).** Ajouter un champ = juste une valeur par défaut. Mais **renommer un champ, changer son type ou le restructurer** fait perdre l'ancienne valeur sans prévenir. Dans le modèle « Jeu complet » : ajouter une étape `[n]: (d) => { … }` dans `MIGRATIONS` (`src/shared/profil.ts`) et passer `VERSION_PROFIL` à n + 1 ; tout le reste est déjà fait. Sans ce modèle : écrire `version` à côté des données dans la même valeur, migrer étape par étape **sur une copie**, chaque étape dans un `pcall`. Si la sauvegarde est **plus récente** que le code (un vieux serveur pendant une mise à jour), si une étape manque ou plante : **ne rien écrire**, expulser avec « reviens plus tard, rien n'est perdu ». Ne jamais retirer une ancienne étape : un joueur absent depuis des mois passe par toutes.
- **Reçus d'achat** : Lupo garde les 100 derniers `PurchaseId` (lupo:monetisation). Les garder « à vie » (table `id → true`, clé séparée, taille surveillée : une valeur fait 4 Mo au plus) seulement pour un jeu qui vend énormément de petits achats.

## Liste de contrôle avant de dire que c'est fini
- [ ] Aucune valeur importante modifiée par le client.
- [ ] Chaque `OnServerEvent` vérifie débit, types, plages, règles.
- [ ] Aucun secret (clé API, webhook) écrit dans le code, même côté serveur (Lupo refuse l'écriture) : `HttpService.GetSecret("nom")` côté serveur, la valeur rangée par l'utilisateur dans les Secrets de l'expérience (Creator Hub ; pour Studio : secrets locaux, paramètres de l'expérience → Sécurité). Un secret ne s'affiche pas et n'existe pas côté client.
- [ ] Sauvegarde : chargement raté ≠ profil vide ; `BindToClose` présent et qui attend la fin des écritures ; prochaine sauvegarde planifiée avant l'écriture ; une erreur 502 se réessaie (elle ne coupe pas les sauvegardes) ; un champ renommé ou dont le type a changé a sa migration (`VERSION_PROFIL` augmentée) ; si on garde tous les reçus d'achat, la taille est surveillée.
- [ ] Achats dans `ProcessReceipt`, sans double don.
- [ ] État du joueur nettoyé dans `PlayerRemoving`.
