//@system Social/Jeux reliés — liste de mes jeux reliés (bonus ami, bonus « a joué à un de mes jeux », téléportation)

// La liste vient de `listeJeuxRelies.json` (à côté de ce fichier), tenue à jour par Lupo
// (panneau Roblox → « Mes jeux reliés ») : ne pas la modifier à la main.
// Sans ce fichier (ou si ce jeu n'y est pas), tout est éteint : aucun bonus, liste vide.

const ReplicatedStorage = game.GetService("ReplicatedStorage");

export interface JeuRelie {
	nom: string;
	/** Place de départ du jeu (destination de la téléportation). */
	placeId: number;
	universeId: number;
	/** Badge « a joué {minutes} min » de ce jeu (0 = pas encore créé). */
	badge: number;
}

export interface ListeJeuxRelies {
	jeux: JeuRelie[];
	/** % gagné quand un ami Roblox est dans le même serveur. */
	bonusAmi: number;
	/** % gagné pour toujours après {minutes} min cumulées dans un des jeux de la liste. */
	bonusJeux: number;
	minutes: number;
}

/** Attributs posés par le serveur sur chaque joueur (lisibles par le client pour l'interface). */
export const ATTRIBUTS = {
	/** true = un ami est dans le serveur. */
	ami: "BonusAmi",
	/** true = a gagné le badge d'un des jeux reliés. */
	jeux: "BonusJeux",
	/** Bonus total en % (0, 5, 10, 15…). */
	pourcentage: "BonusPourcentage",
} as const;

const VIDE: ListeJeuxRelies = { jeux: [], bonusAmi: 5, bonusJeux: 10, minutes: 60 };
let cache: ListeJeuxRelies | undefined;

/** Toute la liste (vide si Lupo ne l'a pas encore écrite). */
export function listeJeuxRelies(): ListeJeuxRelies {
	if (cache) return cache;
	const module = ReplicatedStorage.FindFirstChild("TS")?.FindFirstChild("listeJeuxRelies");
	if (module && module.IsA("ModuleScript")) {
		const [ok, contenu] = pcall(require, module);
		if (ok && typeIs(contenu, "table")) {
			const c = contenu as Partial<ListeJeuxRelies>;
			const jeux: JeuRelie[] = [];
			for (const j of c.jeux ?? []) {
				if (typeIs(j.placeId, "number") && typeIs(j.universeId, "number"))
					jeux.push({ nom: tostring(j.nom ?? "?"), placeId: j.placeId, universeId: j.universeId, badge: typeIs(j.badge, "number") ? j.badge : 0 });
			}
			cache = {
				jeux,
				bonusAmi: typeIs(c.bonusAmi, "number") ? c.bonusAmi : VIDE.bonusAmi,
				bonusJeux: typeIs(c.bonusJeux, "number") ? c.bonusJeux : VIDE.bonusJeux,
				minutes: typeIs(c.minutes, "number") ? c.minutes : VIDE.minutes,
			};
			return cache;
		}
	}
	cache = VIDE;
	return cache;
}

/** Ce jeu dans la liste (undefined : pas relié, ou place pas publiée — ex. place locale dans Studio). */
export function jeuActuel(): JeuRelie | undefined {
	return listeJeuxRelies().jeux.find((j) => j.universeId === game.GameId);
}

/** Les jeux reliés sont actifs dans ce jeu. */
export function jeuxReliesActifs(): boolean {
	return jeuActuel() !== undefined;
}

/** Image de l'icône du jeu, pour un ImageLabel. */
export function iconeJeu(jeu: JeuRelie, taille: 150 | 420 = 150): string {
	return `rbxthumb://type=GameIcon&id=${jeu.universeId}&w=${taille}&h=${taille}`;
}
