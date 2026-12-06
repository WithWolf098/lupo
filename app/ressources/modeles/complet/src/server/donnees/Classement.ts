//@system Données/Classement — pièces et niveau affichés dans la liste des joueurs

import { Config } from "shared/config";
import { Profil } from "shared/profil";
import { Sauvegarde } from "./Sauvegarde";

/** Colonnes du classement : nom affiché aux joueurs (en anglais) → champ du profil. */
const COLONNES: [string, keyof Profil][] = [
	["Coins", "pieces"],
	["Level", "niveau"],
];

function afficher(joueur: Player, profil: Readonly<Profil>): void {
	let dossier = joueur.FindFirstChild("leaderstats");
	if (!dossier) {
		dossier = new Instance("Folder");
		dossier.Name = "leaderstats";
		dossier.Parent = joueur;
	}
	for (const [nom, champ] of COLONNES) {
		const valeur = profil[champ];
		if (!typeIs(valeur, "number")) continue;
		let v = dossier.FindFirstChild(nom) as IntValue | undefined;
		if (!v) {
			v = new Instance("IntValue");
			v.Name = nom;
			v.Parent = dossier;
		}
		v.Value = valeur;
	}
}

export namespace Classement {
	export function demarrer(): void {
		if (!Config.Classement) return;
		Sauvegarde.surChargement(afficher);
		Sauvegarde.surChangement(afficher);
	}
}
