//@system Données/Sauvegarde — le profil du joueur côté client (pour l'interface)

// Le serveur envoie le profil à chaque changement. Lecture seule : seul le serveur le modifie.
//   ProfilClient.surChangement((p) => (etiquette.Text = `${p.pieces} pièces`));

import { Profil } from "shared/profil";
import { remoteEvent } from "shared/remotes";

let actuel: Profil | undefined;
const ecouteurs: ((profil: Readonly<Profil>) => void)[] = [];

remoteEvent("ProfilMisAJour").OnClientEvent.Connect((profil: unknown) => {
	if (!typeIs(profil, "table")) return;
	actuel = profil as Profil;
	for (const f of ecouteurs) task.spawn(f, actuel);
});

export namespace ProfilClient {
	/** Dernier profil reçu (undefined tant que le serveur ne l'a pas chargé). */
	export function obtenir(): Readonly<Profil> | undefined {
		return actuel;
	}

	/** Appelé tout de suite si le profil est déjà là, puis à chaque changement. */
	export function surChangement(f: (profil: Readonly<Profil>) => void): void {
		ecouteurs.push(f);
		if (actuel) task.spawn(f, actuel);
	}
}
