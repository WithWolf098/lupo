# Modèle : sauvegarde des joueurs en roblox-ts

Base simple pour un jeu à un serveur à la fois par joueur. Adapter `Profil` au jeu ; ajouter un champ = lui donner une valeur dans `DEFAUT` (les anciens profils sont complétés au chargement).

```ts
//@system Données/Sauvegarde — charge et sauvegarde le profil de chaque joueur
import { DataStoreService, Players } from "@rbxts/services";

export interface Profil {
	pieces: number;
	inventaire: string[];
	achats: string[]; // PurchaseId déjà donnés (ProcessReceipt)
}

const DEFAUT: Profil = { pieces: 0, inventaire: [], achats: [] };
const store = DataStoreService.GetDataStore("Joueurs_v1");
const profils = new Map<Player, Profil>();

const cle = (joueur: Player) => `joueur_${joueur.UserId}`;

/** 3 essais, attente 1 s, 2 s, 4 s. */
function essayer<T>(action: () => T): [boolean, T | string] {
	let erreur = "";
	for (let i = 0; i < 3; i++) {
		const [ok, resultat] = pcall(action);
		if (ok) return [true, resultat];
		erreur = tostring(resultat);
		task.wait(2 ** i);
	}
	return [false, erreur];
}

function completer(brut: unknown): Profil {
	const p: Profil = { pieces: DEFAUT.pieces, inventaire: [], achats: [] };
	if (!typeIs(brut, "table")) return p;
	const d = brut as Partial<Record<keyof Profil, unknown>>;
	if (typeIs(d.pieces, "number") && d.pieces === d.pieces) p.pieces = d.pieces;
	if (typeIs(d.inventaire, "table")) p.inventaire = (d.inventaire as defined[]).filter((x): x is string => typeIs(x, "string"));
	if (typeIs(d.achats, "table"))
		p.achats = (d.achats as defined[]).filter((x): x is string => typeIs(x, "string"));
	return p;
}

function charger(joueur: Player) {
	const [ok, brut] = essayer(() => store.GetAsync(cle(joueur))[0]);
	if (!ok) {
		// Surtout ne PAS créer un profil vide : il écraserait la vraie sauvegarde.
		warn(`Chargement impossible pour ${joueur.Name} : ${brut}`);
		joueur.Kick("Your data could not be loaded. Please rejoin in a moment.");
		return;
	}
	if (joueur.Parent === undefined) return; // parti pendant le chargement
	profils.set(joueur, completer(brut));
	joueur.SetAttribute("DonneesChargees", true);
}

/** Renvoie true si la sauvegarde a réussi (ou s'il n'y avait rien à sauvegarder). */
function sauvegarder(joueur: Player): boolean {
	const profil = profils.get(joueur);
	if (!profil) return true; // jamais chargé → ne rien écrire
	// La fonction d'UpdateAsync renvoie un LuaTuple : $tuple(nouvelleValeur).
	const [ok, erreur] = essayer(() => store.UpdateAsync<Profil, Profil>(cle(joueur), () => $tuple(profil)));
	if (!ok) warn(`Sauvegarde ratée pour ${joueur.Name} : ${erreur}`);
	return ok;
}

export const profilDe = (joueur: Player) => profils.get(joueur);

/** Joueurs dont la sauvegarde de sortie n'est pas finie (UserId). */
const sortiesEnCours = new Set<number>();

Players.PlayerAdded.Connect((joueur) => {
	// Revenu sur ce serveur avant la fin de sa sauvegarde de sortie : attendre, sinon on lirait l'ancienne version.
	let attente = 0;
	while (sortiesEnCours.has(joueur.UserId) && attente < 30) attente += task.wait(0.5);
	charger(joueur);
});
for (const j of Players.GetPlayers()) task.spawn(charger, j);

Players.PlayerRemoving.Connect((joueur) => {
	sortiesEnCours.add(joueur.UserId);
	// Ne pas jeter le profil après un échec : réessayer encore un peu (le serveur tourne toujours).
	for (let i = 0; i < 4 && !sauvegarder(joueur); i++) task.wait(5);
	profils.delete(joueur);
	sortiesEnCours.delete(joueur.UserId);
});

task.spawn(() => {
	while (true) {
		task.wait(60);
		for (const j of Players.GetPlayers()) task.spawn(sauvegarder, j);
	}
});

game.BindToClose(() => {
	let restants = 0;
	for (const j of Players.GetPlayers()) {
		restants++;
		task.spawn(() => {
			sauvegarder(j);
			restants--;
		});
	}
	let ecoule = 0; // task.wait renvoie le temps réellement attendu
	while (restants > 0 && ecoule < 25) ecoule += task.wait(0.2);
});
```

Pièges de typage (vérifiés avec roblox-ts 3) :
- La fonction passée à `UpdateAsync` doit renvoyer `$tuple(valeur)` (ou `$tuple(undefined)` pour annuler l'écriture), avec les types explicites `UpdateAsync<Ancien, Nouveau>`.
- Un tableau de valeurs inconnues se type `defined[]` (pas `unknown[]`, refusé par `filter`/`map`).
- `GetAsync` renvoie plusieurs valeurs : `store.GetAsync(cle)[0]` pour la donnée seule.

## Verrou de session (jeux sérieux)
Le modèle ci-dessus attend la fin de la sauvegarde si le joueur revient sur **le même** serveur. Mais un joueur qui change vite de serveur peut être chargé sur le serveur B avant que le serveur A ait fini de sauvegarder → perte ou duplication.
- Stocker dans le profil `{ session: string; bail: number }`, avec `session = HttpService.GenerateGUID(false)` (pas `game.JobId`, vide en Studio) et `bail = os.time() + 300` (5 min, comme le modèle « Jeu complet » de Lupo ; sauvegarde automatique toutes les 60 s, qui renouvelle le bail).
- Charger avec `UpdateAsync` : si une autre session tient un bail encore valide, ne rien prendre, attendre et réessayer (environ 15 s en tout) ; sinon écrire sa propre session. **Ne jamais voler un bail encore valide** : après le dernier essai, expulser le joueur avec un message (« reconnecte-toi dans un instant »).
- À chaque sauvegarde : renouveler le bail ; à la sauvegarde finale : libérer la session **dans la même écriture**.
- Ou utiliser ProfileStore, qui fait tout cela (vérifier qu'un paquet @rbxts existe et est maintenu avant de l'installer).

## Versions du profil (migrations)
Pour renommer un champ, changer son type ou regrouper des champs sans perdre les sauvegardes existantes. (Le modèle « Jeu complet » le fait déjà : `VERSION_PROFIL` et `MIGRATIONS` dans `src/shared/profil.ts`.)
- Sauvegarder `{ donnees, version }` dans la **même** valeur (absente dans les vieilles sauvegardes = version 1).
- `MIGRATIONS[n]` passe une sauvegarde de n à n + 1. Au chargement, appliquer chaque étape de `version` jusqu'à la version actuelle, **sur une copie**, chacune dans un `pcall`, puis `completer()` comme d'habitude.
- **Ne rien écrire** (`$tuple(undefined)` dans `UpdateAsync`) et expulser le joueur avec un message si la sauvegarde est plus récente que le code (un vieux serveur pendant une mise à jour du jeu), ou si une étape manque ou plante. À la sauvegarde, refuser aussi d'écraser une valeur dont la version est plus récente.
- Une étape ne doit jamais attendre (elle tourne dans `UpdateAsync`). Ne jamais supprimer une ancienne étape.

## Limites à connaître
- Clé et nom de store : 50 caractères ; valeur : environ 4 Mo.
- Trop d'écritures sur une même clé → erreurs de quota : ne pas sauvegarder à chaque changement.
- `GetAsync` garde un cache de 4 s.
- Classements : `OrderedDataStore` (valeurs entières seulement).
