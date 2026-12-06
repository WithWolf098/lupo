// Petits outils des commandes admin : trouver des joueurs, leur personnage, lire un nombre.

const Players = game.GetService("Players");

export interface Resultat {
	ok: boolean;
	message: string;
}

export const reussi = (message: string): Resultat => ({ ok: true, message });
export const rate = (message: string): Resultat => ({ ok: false, message });

/**
 * Joueurs désignés par un texte : « moi », « tous », « autres », ou le début d'un nom / pseudo
 * (sans tenir compte des majuscules). Liste vide si personne ne correspond.
 */
export function trouverJoueurs(texte: string | undefined, auteur: Player): Player[] {
	if (texte === undefined || texte === "" || texte.lower() === "moi") return [auteur];
	const t = texte.lower();
	const tous = Players.GetPlayers();
	if (t === "tous") return tous;
	if (t === "autres") return tous.filter((j) => j !== auteur);
	const exact = tous.filter((j) => j.Name.lower() === t || j.DisplayName.lower() === t);
	if (exact.size() > 0) return exact;
	return tous.filter((j) => j.Name.lower().sub(1, t.size()) === t || j.DisplayName.lower().sub(1, t.size()) === t);
}

export function noms(joueurs: Player[]): string {
	return joueurs.map((j) => j.Name).join(", ");
}

export function humanoide(joueur: Player): Humanoid | undefined {
	return joueur.Character?.FindFirstChildOfClass("Humanoid");
}

export function racine(joueur: Player): BasePart | undefined {
	const r = joueur.Character?.FindFirstChild("HumanoidRootPart");
	return r && r.IsA("BasePart") ? r : undefined;
}

export function nombre(texte: string | undefined): number | undefined {
	if (texte === undefined) return undefined;
	return tonumber(texte.gsub(",", ".")[0]);
}

/** Découpe une ligne de commande en mots ; les "guillemets" gardent les espaces. */
export function decouper(ligne: string): string[] {
	const mots: string[] = [];
	let mot = "";
	let guillemets = false;
	let dansMot = false;
	for (const [c] of ligne.gmatch(utf8.charpattern)) {
		const car = c as string;
		if (car === '"') {
			guillemets = !guillemets;
			dansMot = true;
		} else if ((car === " " || car === "\t") && !guillemets) {
			if (dansMot) mots.push(mot);
			mot = "";
			dansMot = false;
		} else {
			mot += car;
			dansMot = true;
		}
	}
	if (dansMot) mots.push(mot);
	return mots;
}
