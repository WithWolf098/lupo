//@system Monde/Places — les places du jeu (lobby, niveaux…) et la téléportation entre elles

// La liste vient de `listePlaces.json` (à côté de ce fichier), tenue à jour par Lupo (panneau Roblox → Places).
// Sans ce fichier, le jeu n'a qu'une place.

const ReplicatedStorage = game.GetService("ReplicatedStorage");

interface ListePlaces {
	depart?: string;
	places: Record<string, number>;
}

let cache: ListePlaces | undefined;

/** Toutes les places du jeu : nom → numéro de la place sur Roblox (0 = pas encore reliée). */
export function listePlaces(): ListePlaces {
	if (cache) return cache;
	const module = ReplicatedStorage.FindFirstChild("TS")?.FindFirstChild("listePlaces");
	if (module && module.IsA("ModuleScript")) {
		const [ok, contenu] = pcall(require, module);
		if (ok && typeIs(contenu, "table")) {
			const c = contenu as Partial<ListePlaces>;
			cache = { depart: c.depart, places: c.places ?? {} };
			return cache;
		}
	}
	cache = { places: {} };
	return cache;
}

/** Numéro Roblox d'une place (undefined si elle n'existe pas ou n'est pas encore reliée). */
export function idPlace(nom: string): number | undefined {
	for (const [n, id] of pairs(listePlaces().places)) {
		if (n.lower() === nom.lower()) return id > 0 ? id : undefined;
	}
	return undefined;
}

/** Nom de la place où tourne ce serveur (undefined si inconnue, ex. place pas encore publiée). */
export function placeActuelle(): string | undefined {
	for (const [n, id] of pairs(listePlaces().places)) {
		if (id === game.PlaceId) return n;
	}
	return undefined;
}
