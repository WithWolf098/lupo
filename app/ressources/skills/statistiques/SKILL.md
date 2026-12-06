---
name: statistiques
description: POSER LES MESURES dans le code d'un jeu Roblox en roblox-ts avec AnalyticsService (économie, entonnoirs dont l'arrivée des nouveaux joueurs, progression, événements personnalisés) et savoir ce que montre le tableau de bord de Creator Hub. À charger pour ajouter du suivi, mesurer une boutique ou un tutoriel, ou avant de publier un jeu. Pour LIRE des chiffres déjà là et trouver pourquoi les joueurs partent : lupo:diagnostic.
---

# Statistiques (roblox-ts, AnalyticsService)

**Principe : peu d'événements, bien nommés, envoyés par le serveur, après que l'action a réussi.** Les données arrivent dans Creator Hub → le jeu → Analytics (graphiques avec jusqu'à 24 h de retard ; « View Events » presque en direct ; gardées 90 jours).

## Règles
- **Serveur seulement** (`AnalyticsService` ne marche pas depuis le client) et **jeu publié** : rien n'est compté dans Studio (les appels ne plantent pas, ils sont ignorés).
- Journaliser **après** la réussite (achat terminé, quête rendue), jamais à la tentative.
- Un seul module serveur `src/server/stats/Stats.ts` qui enveloppe les appels (dans un `pcall`) : le reste du jeu appelle `Stats.gain(...)`, `Stats.etape(...)`. On peut tout couper ou corriger à un seul endroit.
- **Noms stables et peu nombreux**, variantes dans les champs : `Planter` + champ `plante = "carotte"`, pas `PlanterCarotte`, `PlanterNavet`… Un nom d'événement qui change = nouvelle courbe, l'historique est cassé.
- Limites de Roblox : 100 événements personnalisés par jeu, 3 champs personnalisés par événement, ~8 000 combinaisons de valeurs avant regroupement en « Other » ; 10 monnaies pour l'économie ; 10 entonnoirs de 100 étapes ; débit total ≈ 120 + 20 × joueurs connectés par minute (au-delà, perdus). **Regrouper** : un événement de valeur 10 plutôt que 10 événements de valeur 1 ; jamais dans une boucle par image.
- Jamais de données personnelles (nom, texte tapé) dans un champ.

## Les 5 types d'événements
```ts
//@system Données/Statistiques — envoie les mesures du jeu à Roblox (AnalyticsService)

const AnalyticsService = game.GetService("AnalyticsService");

function envoyer(f: () => void) {
	const [ok, err] = pcall(f);
	if (!ok) warn(`[Stats] ${err}`);
}

export namespace Stats {
	/** Économie : monnaie GAGNÉE (source). `raison` = une valeur de Enum.AnalyticsEconomyTransactionType (Gameplay, Shop, IAP, TimedReward, Onboarding, ContextualPurchase) ou un nom court. */
	export function gain(joueur: Player, monnaie: string, montant: number, solde: number, raison: string, objet?: string) {
		envoyer(() => AnalyticsService.LogEconomyEvent(joueur, Enum.AnalyticsEconomyFlowType.Source, monnaie, montant, solde, raison, objet));
	}
	/** Économie : monnaie DÉPENSÉE (puits). */
	export function depense(joueur: Player, monnaie: string, montant: number, solde: number, raison: string, objet?: string) {
		envoyer(() => AnalyticsService.LogEconomyEvent(joueur, Enum.AnalyticsEconomyFlowType.Sink, monnaie, montant, solde, raison, objet));
	}
	/** Arrivée d'un nouveau joueur : étapes numérotées 1, 2, 3… (UNE seule fois par joueur et par étape). */
	export function premiersPas(joueur: Player, etape: number, nom: string) {
		envoyer(() => AnalyticsService.LogOnboardingFunnelStepEvent(joueur, etape, nom));
	}
	/** Entonnoir répété (boutique ouverte → objet choisi → acheté). `session` = id commun aux étapes d'un même passage. */
	export function etape(joueur: Player, entonnoir: string, session: string, etape: number, nom: string) {
		envoyer(() => AnalyticsService.LogFunnelStepEvent(joueur, entonnoir, session, etape, nom));
	}
	/** Progression : niveau / monde commencé, réussi, raté. */
	export function progression(joueur: Player, chemin: string, statut: Enum.AnalyticsProgressionType, niveau: number, nom?: string) {
		envoyer(() => AnalyticsService.LogProgressionEvent(joueur, chemin, statut, niveau, nom));
	}
	/** Événement personnalisé (compteur ou valeur), avec au plus 3 champs. */
	export function evenement(joueur: Player, nom: string, valeur = 1, champs?: [string?, string?, string?]) {
		const c: Record<string, string> = {};
		if (champs?.[0] !== undefined) c[Enum.AnalyticsCustomFieldKeys.CustomField01.Name] = champs[0];
		if (champs?.[1] !== undefined) c[Enum.AnalyticsCustomFieldKeys.CustomField02.Name] = champs[1];
		if (champs?.[2] !== undefined) c[Enum.AnalyticsCustomFieldKeys.CustomField03.Name] = champs[2];
		envoyer(() => AnalyticsService.LogCustomEvent(joueur, nom, valeur, c));
	}
}
```
Si le compilateur refuse une signature (types `@rbxts` différents), lire la déclaration dans `node_modules/@rbxts/types` et s'y conformer, sans `as any`.

## Quoi mesurer en premier (proposer ce plan à l'utilisateur)
1. **Premiers pas** (le plus important : c'est là que la plupart des joueurs partent) : 1 Arrivée → 2 Personnage contrôlé → 3 Première action (premier clic, premier coup) → 4 Première récompense → 5 Premier achat en jeu → 6 Deuxième zone / niveau 2. Garder les étapes déjà envoyées dans le profil (`etapesAccueil: number[]`) pour ne pas les renvoyer à chaque visite.
2. **Économie** : chaque gain et dépense de la monnaie principale, avec `raison` (Gameplay, Shop, TimedReward…) et `objet` (ce qu'on achète). Branché dans LA fonction qui donne / retire la monnaie (voir lupo:equilibrage), pas éparpillé.
3. **Boutique** : entonnoir Ouverte → Objet regardé → Achat lancé → Achat réussi (l'étape 4 dans `ProcessReceipt`, après `PurchaseGranted`, voir lupo:monetisation).
4. **Progression** : début / réussite / échec de chaque niveau, boss, manche.
5. Quelques événements personnalisés pour les questions précises de l'utilisateur (« combien utilisent le dash ? »).

## Lire les résultats (expliquer simplement à l'utilisateur)
- **Rétention J1 / J7** : part des nouveaux joueurs qui reviennent le lendemain / une semaine après. Creator Hub compare avec des jeux semblables (centiles) ; repères chiffrés et lecture : lupo:diagnostic.
- **Temps de session**, **joueurs simultanés**, **conversion des payeurs** (part des joueurs qui achètent), **ARPDAU** (Robux moyens par joueur actif et par jour).
- Entonnoir : regarder l'étape où la chute est la plus forte → c'est là qu'il faut améliorer (tutoriel trop long, bouton pas vu, premier palier trop cher).
- Pour comparer deux versions d'un réglage : outil **Experiments** de Creator Hub (conditions : lupo:diagnostic).
- Pour analyser les chiffres, trouver ce qui fait partir les joueurs et le corriger : charger **lupo:diagnostic**.

## Liste de contrôle
- [ ] Un seul module `Stats`, appelé côté serveur, après réussite, dans des `pcall`.
- [ ] Noms d'événements fixes (variantes dans les champs), aucun nom de joueur ni texte libre.
- [ ] Premiers pas envoyés une seule fois par joueur et par étape.
- [ ] Pas d'appel dans une boucle rapide ; regroupement des petites valeurs.
- [ ] L'utilisateur sait que rien n'apparaît avant la publication (et jusqu'à 24 h de retard).
