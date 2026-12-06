//@system Social/Jeux reliés — côté joueur : liste de mes jeux, bonus affiché, bouton « y aller »

// Lecture seule : le serveur décide du bonus (attributs du joueur) et fait la téléportation.
//   JeuxReliesClient.jeux()                      // liste pour la fenêtre « My games » (ce jeu marqué `actuel`)
//   JeuxReliesClient.surBonus((b) => …)          // b.pourcentage : 0, 5, 10, 15…
//   JeuxReliesClient.aller(jeu.placeId)          // téléportation (refusée dans Studio)
//   JeuxReliesClient.surEchec((raison) => …)     // "studio" | "erreur" → petit message au joueur

import { ATTRIBUTS, JeuRelie, iconeJeu, jeuxReliesActifs, listeJeuxRelies } from "shared/jeuxRelies";

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");

export interface JeuAffiche extends JeuRelie {
	/** Le joueur est dans ce jeu. */
	actuel: boolean;
	/** Image de l'icône, pour un ImageLabel. */
	icone: string;
}

export interface BonusAffiche {
	ami: boolean;
	jeux: boolean;
	pourcentage: number;
}

const joueur = Players.LocalPlayer;

function remote(nom: "Aller" | "Echec"): RemoteEvent | undefined {
	const d = ReplicatedStorage.WaitForChild("JeuxRelies", 10);
	const r = d?.WaitForChild(nom, 10);
	return r && r.IsA("RemoteEvent") ? r : undefined;
}

function lireBonus(): BonusAffiche {
	return {
		ami: joueur.GetAttribute(ATTRIBUTS.ami) === true,
		jeux: joueur.GetAttribute(ATTRIBUTS.jeux) === true,
		pourcentage: (joueur.GetAttribute(ATTRIBUTS.pourcentage) as number | undefined) ?? 0,
	};
}

export namespace JeuxReliesClient {
	/** Les jeux reliés sont actifs ici (sinon : cacher le bouton « My games » et le bonus). */
	export function actifs(): boolean {
		return jeuxReliesActifs();
	}

	/** Tous les jeux reliés, ce jeu compris (`actuel`). */
	export function jeux(): JeuAffiche[] {
		return listeJeuxRelies().jeux.map((j) => ({ ...j, actuel: j.universeId === game.GameId, icone: iconeJeu(j) }));
	}

	/** Chiffres à afficher (« +5 % with a friend », « +10 % for 60 min in one of our games »). */
	export function regles(): { bonusAmi: number; bonusJeux: number; minutes: number } {
		const l = listeJeuxRelies();
		return { bonusAmi: l.bonusAmi, bonusJeux: l.bonusJeux, minutes: l.minutes };
	}

	export function bonus(): BonusAffiche {
		return lireBonus();
	}

	/** Appelé tout de suite, puis à chaque changement du bonus. */
	export function surBonus(f: (b: BonusAffiche) => void): void {
		task.spawn(f, lireBonus());
		joueur.GetAttributeChangedSignal(ATTRIBUTS.pourcentage).Connect(() => f(lireBonus()));
	}

	/** Demande au serveur d'aller dans ce jeu. */
	export function aller(placeId: number): void {
		remote("Aller")?.FireServer(placeId);
	}

	/** Téléportation refusée : "studio" (impossible dans Studio) ou "erreur" (Roblox a refusé, réessayer). */
	export function surEchec(f: (raison: string) => void): void {
		task.spawn(() => remote("Echec")?.OnClientEvent.Connect((raison: unknown) => f(tostring(raison))));
	}
}
