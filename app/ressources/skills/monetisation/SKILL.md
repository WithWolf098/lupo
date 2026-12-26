---
name: monetisation
description: Gagner des Robux proprement dans un jeu Roblox en roblox-ts — Game Passes, Developer Products (ProcessReceipt sans double don ni achat perdu), boutique, prix régionaux, objets aléatoires payants (probabilités affichées, PolicyService), publicités récompensées, Premium, double achat (état « Delivering… »), récompenses de likes interdites, éthique pour un public d'enfants. À charger dès qu'on parle de Robux, boutique payante, Game Pass, produit, VIP, x2, achat, pack de pièces, coffre payant, gacha, pub ou monétisation.
---

# Monétisation (roblox-ts)

**Règle d'or : le serveur donne, jamais le client.** Le client ouvre la fenêtre d'achat ; seul le serveur décide de ce qui est donné, après la confirmation de Roblox. Charge aussi lupo:serveur-securise (remotes, sauvegarde) et lupo:interfaces (boutique).

## Quoi vendre (choisir avec l'utilisateur)
| Type | Pour quoi | Achat |
|---|---|---|
| **Game Pass** | avantage permanent (VIP, x2 pièces, zone, outil) | une fois, à vie |
| **Developer Product** | consommable (pack de pièces, résurrection, boost 15 min, tirage) | autant de fois qu'on veut |
| **Abonnement** (Subscriptions) | avantage mensuel renouvelé | chaque mois |
| **Creator Rewards** (remplace les Premium Payouts) | rien à vendre : 5 Robux par jour et par « Active Spender » (au moins 9,99 $ dépensés sur Roblox en 60 jours) qui joue 10 min, si le jeu est l'un des 3 premiers qu'il lance ce jour-là | — |
| **Roblox Plus** | rien à vendre : l'abonné paie 10 à 20 % moins cher, Roblox couvre la remise (le créateur touche pareil) ; prime si l'abonnement est pris depuis le jeu (`PromptRobloxSubscriptionPurchase`) | — |
| **Publicités récompensées** | une récompense contre une vidéo (seulement si le jeu y a droit) | — |

Les ids des passes / produits viennent de Creator Hub (create.roblox.com → le jeu → Monétisation). **Ne jamais inventer un id** : demander à l'utilisateur, ou mettre `0` avec un `// À REMPLIR` et le dire. Tous les ids et prix dans un seul fichier `src/shared/boutique.ts` :
```ts
export const PASSES = { vip: 0, doublePieces: 0 } as const; // À REMPLIR : ids des Game Passes
export const PRODUITS = {
	pieces1000: { id: 0, pieces: 1000 }, // À REMPLIR
	pieces5000: { id: 0, pieces: 5500 }, // +10 % offerts sur le gros pack
} as const;
```

## Developer Products : `ProcessReceipt` (le point le plus dangereux)
- **Un seul** `MarketplaceService.ProcessReceipt` dans tout le jeu (le dernier assigné gagne : les autres achats seraient perdus). Avant d'en écrire un, chercher `ProcessReceipt` dans `src/`.
- Ordre : profil chargé ? → achat déjà traité ? → donner + noter le `PurchaseId` → **sauvegarder** → `PurchaseGranted`. Au moindre doute : `NotProcessedYet` (Roblox réessaiera, y compris à la prochaine connexion du joueur).
- Garder les `PurchaseId` traités **dans le profil sauvegardé** (pas dans une variable) pour ne jamais donner deux fois.

Avec le modèle « Jeu complet » de Lupo (`src/server/donnees/Sauvegarde.ts`, verrou de session) : ajouter `achats: string[]` dans `Profil` et `PROFIL_DEFAUT` (`src/shared/profil.ts`), puis :
```ts
//@system Boutique/Achats — donne les Developer Products achetés (ProcessReceipt)
import { Sauvegarde } from "server/donnees/Sauvegarde";
import { PRODUITS } from "shared/boutique";
import type { Profil } from "shared/profil";

const MarketplaceService = game.GetService("MarketplaceService");
const Players = game.GetService("Players");

/** Ce que donne chaque produit (id → effet sur le profil). */
const EFFETS = new Map<number, (p: Profil) => void>();
EFFETS.set(PRODUITS.pieces1000.id, (p) => (p.pieces += PRODUITS.pieces1000.pieces));
EFFETS.set(PRODUITS.pieces5000.id, (p) => (p.pieces += PRODUITS.pieces5000.pieces));

MarketplaceService.ProcessReceipt = (recu) => {
	const joueur = Players.GetPlayerByUserId(recu.PlayerId);
	const effet = EFFETS.get(recu.ProductId);
	if (!joueur || !effet) return Enum.ProductPurchaseDecision.NotProcessedYet;
	const profil = Sauvegarde.obtenir(joueur);
	if (!profil) return Enum.ProductPurchaseDecision.NotProcessedYet; // pas encore chargé
	const id = tostring(recu.PurchaseId);
	if (profil.achats.includes(id)) return Enum.ProductPurchaseDecision.PurchaseGranted; // déjà donné
	Sauvegarde.modifier(joueur, (p) => {
		effet(p);
		p.achats.push(id);
		while (p.achats.size() > 100) p.achats.shift(); // garder les 100 derniers
	});
	// Pas sauvegardé = ni le don ni l'id ne sont écrits : Roblox redemandera, sans double don.
	if (!Sauvegarde.sauverMaintenant(joueur)) return Enum.ProductPurchaseDecision.NotProcessedYet;
	return Enum.ProductPurchaseDecision.PurchaseGranted;
};
```
Sans ce modèle : même logique avec la sauvegarde du projet (`UpdateAsync`, voir references de lupo:serveur-securise). Dans Studio sans « Enable Studio Access to API Services », `sauverMaintenant` renvoie faux : l'achat de test reste « non traité » (normal, le dire à l'utilisateur).

## Game Passes
- Vérifier au chargement du joueur avec `MarketplaceService.UserOwnsGamePassAsync(joueur.User, id)` dans un `pcall` (types `@rbxts` récents : le premier paramètre est un `User` = `joueur.User` ; avec des types plus anciens c'est `joueur.UserId` : suivre ce que le compilateur demande) (échec = « ne possède pas » pour l'instant, réessayer plus tard), garder le résultat en cache `Map<Player, Set<number>>`, vider dans `PlayerRemoving`.
- Achat pendant la partie : côté **serveur**, `MarketplaceService.PromptGamePassPurchaseFinished.Connect((joueur, id, achete) => …)` → si `achete`, ajouter au cache et appliquer l'avantage tout de suite (sans attendre une reconnexion).
- Un avantage de pass s'applique au moment de l'utiliser (`possede(joueur, PASSES.vip)` côté serveur), pas une fois pour toutes dans une valeur que le client pourrait toucher.
- **Le créateur du jeu possède d'office tous ses passes** (`UserOwnsGamePassAsync` répond vrai pour lui, même sans achat). Sans précaution, l'utilisateur ne peut plus tester son jeu *sans* les avantages. Prévoir dans Studio seulement (`RunService.IsStudio()`) un moyen de les cacher le temps de la partie de test : commande de la console admin F2 (ex. `amelioration tout moi retirer`) ou attribut sur le joueur lu par `possede`. Dans les scénarios de test, commencer par tout retirer, puis donner seulement ce qu'on teste.

### Créer les passes soi-même (clé Roblox de Lupo)
Si l'utilisateur a enregistré une clé Roblox dans Lupo, elle est dans la variable d'environnement `ROBLOX_API_KEY` (ne jamais l'afficher ni l'écrire dans un fichier). Le numéro du jeu (`universeId`) est dans `.logiciel/roblox.json`. Proposer les passes (nom, prix) et les créer **une fois que l'utilisateur est d'accord** : ils sont publics tout de suite.
- Lister : `GET https://apis.roblox.com/game-passes/v1/universes/{universeId}/game-passes?pageSize=50`, en-tête `x-api-key` → `{ gamePasses: [...] }`. Toujours lister d'abord, pour ne pas créer un pass en double.
- Créer : `POST` sur la même adresse, corps **multipart/form-data** avec `name`, `description`, `price`, `isForSale` (`true`) → la réponse donne l'id. En PowerShell : `System.Net.Http.HttpClient` + `MultipartFormDataContent` (`Invoke-RestMethod -Form` n'existe pas dans PowerShell 5.1).
- Une erreur 401/403 veut dire que la clé n'a pas le droit « game-passes » sur ce jeu : le dire à l'utilisateur (Creator Hub → Open Cloud → clé API → ajouter ce droit).
- Mettre les ids dans `src/shared/boutique.ts`, puis vérifier le prix avec `GetProductInfo`. Sans image, le pass a l'image par défaut : proposer d'en générer une (payant).
- **Developer Products : idée, pas encore dans Lupo.** RoClicks a un script `devproducts.py` qui crée les Developer Products par Open Cloud (clé API gardée **hors du projet**, jamais dans le dépôt). Lupo ne le fait pas : ici seuls les Game Passes se créent avec la clé ; les Developer Products se créent dans Creator Hub (Monétisation → Developer Products) et l'utilisateur donne les ids.

## Ouvrir la fenêtre d'achat (client)
- `MarketplaceService.PromptProductPurchase(joueur, id)` / `PromptGamePassPurchase(joueur, id)` depuis le client, au clic d'un bouton (sauf les produits liés aux tirages payants : ouverts par le serveur, voir « Objets aléatoires payants »).
- `PromptProductPurchaseFinished` côté client ne sert qu'à l'interface (fermer un chargement) : **ne prouve rien**.
- **Prix** : ne pas écrire le prix en dur dans l'interface. Le lire avec `MarketplaceService.GetProductInfo(id, Enum.InfoType.Product)` (ou `Enum.InfoType.GamePass`) dans un `pcall` → `PriceInRobux` : Roblox applique des **prix régionaux** (prix différents selon le pays), le texte doit suivre. Mettre en cache.
- **Tester un vrai achat** : la fenêtre d'achat ne s'est pas affichée pendant un `studio_playtest` (essai du 2026-12-02). Demander plutôt à l'utilisateur de lancer **Play (F5)** lui-même et de cliquer « Acheter » : dans Studio c'est un achat test, gratuit, qui déclenche le vrai `ProcessReceipt` (`CurrencySpent` = 0). Il faut une place publiée et un produit de ce jeu. Ensuite, lire le résultat avec `studio_logs` (`print` posés dans le code).

### Double achat et « Delivering… » (repères tirés de RoClicks)
- **Ne pas compter sur l'ordre des événements** : RoClicks dit que `PromptProductPurchaseFinished` arrive **avant** `ProcessReceipt` ; dans un achat test de Studio, c'était l'inverse (reçu ~2 s avant la fermeture de la fenêtre). L'ordre n'est donc pas garanti, et la livraison (sauvegarde du profil) peut encore prendre du temps après. Si l'interface affiche « Merci ! » ou rouvre le bouton à ce moment, le joueur voit l'ancien solde, croit que l'achat a échoué et rachète. Après la fermeture de la fenêtre : garder le bouton **désactivé** avec « Delivering… » (livraison en cours), et ne l'enlever que quand le **serveur** confirme (un `RemoteEvent` envoyé par le serveur **après** la sauvegarde dans `ProcessReceipt`, ou le solde qui a bougé). Mettre un délai de sécurité pour ne pas bloquer le bouton pour toujours.
- **Un 2e prompt trop tôt est refusé** : d'après RoClicks, Roblox refuse d'ouvrir une 2e fenêtre d'achat pour le même produit pendant environ 60 s après la première (repère, pas une règle documentée : ne pas compter dessus ; c'est le « Delivering… » qui protège le joueur).
- **Déjà le droit ?** Pour un avantage qui ne s'achète qu'une fois (pass, objet unique vendu comme produit), vérifier côté serveur **avant** d'ouvrir la fenêtre (`UserOwnsGamePassAsync`, ou l'objet est déjà dans le profil) et ne pas proposer l'achat. Si un double achat est arrivé quand même (reçu pour un droit déjà possédé), **compenser** : donner l'équivalent (pièces, monnaie du jeu) ou prolonger la durée, jamais empocher sans rien donner ; et toujours renvoyer `PurchaseGranted` (le reçu est consommé).

## Objets aléatoires payants (coffres, œufs, gacha, tirages)
Règles de Roblox (obligatoires) dès qu'un tirage se paie en Robux **ou** avec quelque chose acheté en Robux (clé, ticket, monnaie achetable). Comptent aussi : amélioration ou fusion qui peut rater, potion à durée au hasard, bonus de chance, « pity », **rafraîchissement payant d'une boutique au hasard**, suite d'achats qui finit par un objet au hasard « offert » :
- Afficher les **probabilités en %** de chaque objet (total 100 %) **avant** l'achat, dans la fenêtre du coffre. Liste trop longue : bouton « Details » ou « Info » **écrit en toutes lettres** (une icône (i) seule ne suffit pas). « Pity » : dire au bout de combien d'achats les chances changent, ou afficher les chances à jour avant chaque achat.
- Un objet qui change les chances (« chance x2 ») affiche son effet chiffré ; si un objet ne peut sortir qu'une fois, mettre les % à jour.
- Vérifier `PolicyService.GetPolicyInfoForPlayerAsync(joueur)` (serveur, `pcall`) : si `ArePaidRandomItemsRestricted` est vrai, **pas de tirage payant** pour ce joueur (bouton grisé « indisponible dans ton pays »). Sinon le jeu peut devenir interdit aux mineurs de certains pays. Même idée pour les échanges payants : `IsPaidItemTradingAllowed`.
- **Inconnu = restreint.** Lire la règle à l'arrivée du joueur (3 essais, attente 2 s puis 4 s) et la poser en attribut du joueur (`TiragesPayantsRestreints`, écrit par le serveur seulement). Tant que l'attribut n'est pas posé, ou si les 3 essais ratent : **traiter le joueur comme restreint** (`joueur.GetAttribute(...) !== false`). Jamais « autorisé par défaut ».
- **Ce qu'un joueur restreint ne peut pas acheter** : les packs de monnaie en Robux si cette monnaie sert aux tirages, les raccourcis « ouvrir pour X R$ », les passes qui changent les chances. Les objets réservés à un pass sont **retirés de ses tirages**, même s'il possède déjà le pass. Sa monnaie n'est alors que gagnée en jouant : ses tirages ne sont plus des tirages payants et restent permis.
- **Bloquer AVANT l'achat, pas après.** Pour ces produits, le bouton envoie une demande au serveur (remote), qui vérifie l'attribut puis ouvre lui-même la fenêtre avec `MarketplaceService.PromptProductPurchase(joueur, id)` (marche côté serveur ; vérifié dans Studio : la fenêtre s'ouvre chez le joueur et `PromptProductPurchaseFinished` arrive quand même **au client**, l'interface peut donc s'en servir comme pour un achat ouvert par le client). Le client cache aussi le bouton, mais ce n'est que de l'affichage. Si un reçu arrive quand même (tricheur qui ouvre la fenêtre lui-même) : **le livrer** et le noter avec `warn`. Ne jamais répondre `NotProcessedYet` pour toujours : Roblox a déjà pris les Robux.
- Le tirage se fait sur le serveur (table pondérée de lupo:equilibrage, dans `src/shared/`), jamais sur le client.
- **Les % affichés viennent de la même table que le tirage.** Dans le jeu, calculer les % depuis cette table partagée, avec les mêmes filtres que le tirage (objets de pass retirés, groupe sans objet exclu du total, bonus de chance appliqué) : jamais des % recopiés à la main, qui finissent toujours par être faux après un équilibrage. `chances.mjs` (lupo:equilibrage) sert à vérifier et à montrer le tableau à l'utilisateur ; les deux doivent donner les mêmes chiffres.
- Rappeler à l'utilisateur de répondre **« oui » aux objets aléatoires payants** dans le questionnaire Maturity & Compliance (Creator Dashboard). Un agent ne peut pas le faire à sa place.

## Publicités récompensées, abonnements, Premium
- Pubs : réservées aux jeux éligibles (âge du public, audience). Ne les coder que si l'utilisateur confirme que son jeu y a accès ; récompense donnée par le serveur, **jamais tirée au hasard** (interdit par les règles de pub de Roblox). Conditions de Roblox : 2 000 visiteurs uniques par mois au moins, et la récompense est un Developer Product normalement vendu en Robux.
- Abonnements : avantage vérifié côté serveur à chaque arrivée (l'abonnement peut s'arrêter).
- Premium : ne plus bâtir d'offre dessus, Roblox Plus prend sa place (`MembershipType.Premium` ne repère que les abonnés Premium). Garder les joueurs longtemps rapporte via Creator Rewards (tableau du haut).

## Bonne boutique (et honnête : beaucoup de joueurs sont des enfants)
- Un clic = une intention claire ; Roblox affiche sa propre confirmation. Jamais de fausse urgence (« plus que 2 min ! » qui repart), de prix cachés, de culpabilisation, ni de bouton d'achat à l'endroit où l'on clique souvent en jouant.
- Prix en Robux toujours visible, ce qu'on reçoit écrit en clair (« 1 000 pièces »), packs dégressifs simples (le plus gros offre un bonus).
- **Ne jamais récompenser les likes ni les favoris** (« like le jeu pour 100 pièces ») : cela viole les règles de Roblox (aucune récompense en échange d'un like, d'un favori ou d'un abonnement (Follow) au jeu). Ne pas le coder, même si l'utilisateur le demande : lui expliquer pourquoi et proposer autre chose (cadeau de bienvenue, récompense de série de jours, événement).
- Le jeu doit rester agréable sans payer : on achète du temps ou du style, pas la victoire contre les autres joueurs.
- Premier achat pas cher et utile (ex. 25–50 Robux), passes de 100 à 500 Robux en général.
- **Pas d'invitation d'achat Robux pendant les 10 premières minutes** (repère RoClicks) : boutons Robux et fenêtres d'offre cachés jusqu'à 10 min après la fin du tutoriel ; ensuite la boutique est visible depuis l'écran principal et l'achat proposé au moment où il sert (lupo:diagnostic, « 0 payeur »).
- Créer les passes : avec la clé Roblox de Lupo (voir « Créer les passes soi-même »), sinon dans Creator Hub (Monétisation → Passes). Developer Products : Creator Hub.

## Liste de contrôle
- [ ] Un seul `ProcessReceipt`, profil chargé vérifié, `PurchaseId` gardé dans la sauvegarde, sauvegarde avant `PurchaseGranted`.
- [ ] Aucun avantage donné par un événement client.
- [ ] Ids dans `src/shared/boutique.ts`, les `0` à remplir signalés à l'utilisateur.
- [ ] Prix lus avec `GetProductInfo` (prix régionaux).
- [ ] Tirages payants : % affichés calculés depuis la table du tirage ; `ArePaidRandomItemsRestricted` respecté avec inconnu = restreint ; produits liés aux tirages ouverts par le serveur ; questionnaire Maturity & Compliance rappelé.
- [ ] Bouton d'achat désactivé avec « Delivering… » jusqu'à la confirmation du serveur ; pas de re-vente d'un droit déjà possédé (sinon compensation) ; aucune récompense pour un like / favori.
- [ ] Test : achat d'essai dans Studio (gratuit) → l'objet arrive une fois, et une seule.
- [ ] Le créateur peut tester sans ses passes (retrait en Studio).
