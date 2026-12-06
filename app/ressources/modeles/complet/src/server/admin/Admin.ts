//@system Admin/Console — qui est admin, et exécution des commandes envoyées par la console (F2)

import { remoteFunction } from "shared/remotes";
import { COMMANDES, Commande } from "./commandes";
import { Resultat, decouper, rate, reussi } from "./outils";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");

/**
 * Admins en plus du propriétaire du jeu (numéros des comptes Roblox, ex. 123456789).
 * Sont déjà admins : le créateur du jeu, les rangs ≥ 254 du groupe propriétaire, et tout le monde dans Studio.
 */
const ADMINS: number[] = [];

/** Au plus N commandes par fenêtre de 10 s et par joueur (contre les boucles d'un client modifié). */
const LIMITE = 20;

const cacheAdmin = new Map<Player, boolean>();
const compteurs = new Map<Player, { debut: number; n: number }>();

export function estAdmin(joueur: Player): boolean {
	const connu = cacheAdmin.get(joueur);
	if (connu !== undefined) return connu;
	let admin = RunService.IsStudio() || ADMINS.includes(joueur.UserId);
	if (!admin && game.CreatorType === Enum.CreatorType.User) admin = joueur.UserId === game.CreatorId;
	if (!admin && game.CreatorType === Enum.CreatorType.Group) {
		const [ok, rang] = pcall(() => joueur.GetRankInGroup(game.CreatorId));
		admin = ok && rang >= 254;
	}
	cacheAdmin.set(joueur, admin);
	return admin;
}

function trouver(nom: string): Commande | undefined {
	const n = nom.lower();
	return COMMANDES.find((c) => c.nom === n || (c.alias?.includes(n) ?? false));
}

function aide(nom: string | undefined): Resultat {
	if (nom !== undefined) {
		const c = trouver(nom);
		return c ? reussi(`${c.usage}\n${c.aide}`) : rate(`Commande inconnue « ${nom} ».`);
	}
	const lignes = COMMANDES.map((c) => `${c.usage}  —  ${c.aide}`);
	return reussi(`Commandes (joueur = moi, tous, autres ou début d'un nom) :\n${lignes.join("\n")}`);
}

function executer(joueur: Player, ligne: unknown): Resultat {
	if (!estAdmin(joueur)) return rate("Tu n'es pas admin.");
	if (!typeIs(ligne, "string") || ligne.size() > 500) return rate("Commande invalide.");
	const maintenant = os.clock();
	const c = compteurs.get(joueur);
	if (!c || maintenant - c.debut > 10) compteurs.set(joueur, { debut: maintenant, n: 1 });
	else if (++c.n > LIMITE) return rate("Trop de commandes d'un coup : attends quelques secondes.");

	const mots = decouper(ligne);
	const nom = mots.shift();
	if (nom === undefined) return rate("Tape « aide » pour la liste des commandes.");
	if (nom.lower() === "aide" || nom.lower() === "help") return aide(mots[0]);
	const commande = trouver(nom);
	if (!commande) return rate(`Commande inconnue « ${nom} ». Tape « aide ».`);
	const [ok, resultat] = pcall(() => commande.executer(joueur, mots));
	print(`[Admin] ${joueur.Name} : ${ligne}`);
	if (!ok) {
		warn(`[Admin] Erreur dans « ${commande.nom} » : ${resultat}`);
		return rate(`Erreur dans la commande : ${resultat}`);
	}
	return resultat;
}

export namespace Admin {
	export function demarrer(): void {
		remoteFunction("EstAdmin").OnServerInvoke = (joueur) => estAdmin(joueur);
		remoteFunction("CommandeAdmin").OnServerInvoke = (joueur, ligne) => executer(joueur, ligne);
		Players.PlayerRemoving.Connect((j) => {
			cacheAdmin.delete(j);
			compteurs.delete(j);
		});
	}
}
