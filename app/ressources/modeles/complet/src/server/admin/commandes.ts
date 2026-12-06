//@system Admin/Console — commandes de la console admin (F2)

// Ajouter une commande : un objet de plus dans COMMANDES (nom en minuscules, sans accent).
// `executer` reçoit l'auteur et les mots tapés après le nom ; renvoie reussi("…") ou rate("…").

import { PROFIL_DEFAUT, estChampNombre } from "shared/profil";
import { idPlace, listePlaces, placeActuelle } from "shared/places";
import { Sauvegarde } from "../donnees/Sauvegarde";
import { Resultat, humanoide, nombre, noms, racine, rate, reussi, trouverJoueurs } from "./outils";

const Players = game.GetService("Players");
const TeleportService = game.GetService("TeleportService");
const RunService = game.GetService("RunService");
const HttpService = game.GetService("HttpService");

export interface Commande {
	nom: string;
	alias?: string[];
	/** Exemple d'utilisation, affiché par « aide ». */
	usage: string;
	aide: string;
	executer: (auteur: Player, args: string[]) => Resultat;
}

const cibles = trouverJoueurs;
const personne = () => rate("Aucun joueur ne correspond (« moi », « tous », « autres » ou le début d'un nom).");

const champsNombres = () => {
	const l: string[] = [];
	for (const [k] of pairs(PROFIL_DEFAUT as unknown as Record<string, unknown>)) if (estChampNombre(k)) l.push(k);
	l.sort();
	return l.join(", ");
};

export const COMMANDES: Commande[] = [
	{
		nom: "joueurs",
		usage: "joueurs",
		aide: "Liste les joueurs du serveur",
		executer: () => {
			const l = Players.GetPlayers().map((j) => {
				const p = Sauvegarde.obtenir(j);
				return `${j.Name} (${j.UserId})${p ? ` · ${p.pieces} pièces · niveau ${p.niveau}` : " · chargement…"}`;
			});
			return reussi(l.size() > 0 ? l.join("\n") : "Personne.");
		},
	},
	{
		nom: "profil",
		usage: "profil [joueur]",
		aide: "Affiche les données sauvegardées d'un joueur",
		executer: (auteur, args) => {
			const c = cibles(args[0], auteur);
			if (c.size() === 0) return personne();
			const lignes: string[] = [];
			for (const j of c) {
				const p = Sauvegarde.obtenir(j);
				const etat = Sauvegarde.estSauvegarde(j) ? "" : " (NON sauvegardé)";
				lignes.push(p ? `${j.Name}${etat} : ${HttpService.JSONEncode(p)}` : `${j.Name} : pas encore chargé`);
			}
			return reussi(lignes.join("\n"));
		},
	},
	{
		nom: "donner",
		usage: "donner <joueur> <champ> <nombre>",
		aide: "Ajoute (ou retire, si négatif) un nombre à une donnée : donner moi pieces 100",
		executer: (auteur, args) => {
			const [qui, champ, texte] = [args[0], args[1], args[2]];
			const n = nombre(texte);
			if (champ === undefined || n === undefined) return rate("Utilisation : donner <joueur> <champ> <nombre>");
			if (!estChampNombre(champ)) return rate(`Champ inconnu « ${champ} ». Champs possibles : ${champsNombres()}`);
			const c = cibles(qui, auteur);
			if (c.size() === 0) return personne();
			for (const j of c) Sauvegarde.modifier(j, (p) => (p[champ] += n));
			return reussi(`${champ} ${n >= 0 ? "+" : ""}${n} pour ${noms(c)}`);
		},
	},
	{
		nom: "definir",
		alias: ["set"],
		usage: "definir <joueur> <champ> <nombre>",
		aide: "Change une donnée : definir Bob niveau 10",
		executer: (auteur, args) => {
			const [qui, champ, texte] = [args[0], args[1], args[2]];
			const n = nombre(texte);
			if (champ === undefined || n === undefined) return rate("Utilisation : definir <joueur> <champ> <nombre>");
			if (!estChampNombre(champ)) return rate(`Champ inconnu « ${champ} ». Champs possibles : ${champsNombres()}`);
			const c = cibles(qui, auteur);
			if (c.size() === 0) return personne();
			for (const j of c) Sauvegarde.modifier(j, (p) => (p[champ] = n));
			return reussi(`${champ} = ${n} pour ${noms(c)}`);
		},
	},
	{
		nom: "objet",
		usage: 'objet <joueur> <nom de l\'objet>',
		aide: "Ajoute un objet à l'inventaire : objet moi \"Épée de feu\"",
		executer: (auteur, args) => {
			const nomObjet = args[1];
			if (nomObjet === undefined) return rate("Utilisation : objet <joueur> <nom de l'objet>");
			const c = cibles(args[0], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) Sauvegarde.modifier(j, (p) => p.inventaire.push(nomObjet));
			return reussi(`« ${nomObjet} » ajouté à l'inventaire de ${noms(c)}`);
		},
	},
	{
		nom: "reinitialiser",
		alias: ["reset"],
		usage: "reinitialiser <joueur> confirmer",
		aide: "Remet les données d'un joueur à zéro (le mot « confirmer » est obligatoire)",
		executer: (auteur, args) => {
			if (args[1] !== "confirmer") return rate(`Ajoute « confirmer » : reinitialiser ${args[0] ?? "<joueur>"} confirmer`);
			const c = cibles(args[0], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) Sauvegarde.reinitialiser(j);
			return reussi(`Données remises à zéro pour ${noms(c)}`);
		},
	},
	{
		nom: "sauver",
		usage: "sauver [joueur]",
		aide: "Sauvegarde tout de suite (sinon : toutes les 60 s et au départ)",
		executer: (auteur, args) => {
			const c = cibles(args[0] ?? "tous", auteur);
			if (c.size() === 0) return personne();
			const rates = c.filter((j) => !Sauvegarde.sauverMaintenant(j));
			if (rates.size() > 0) return rate(`Pas sauvegardé : ${noms(rates)} (dans Studio, l'accès aux API doit être activé).`);
			return reussi(`Sauvegardé : ${noms(c)}`);
		},
	},
	{
		nom: "vitesse",
		usage: "vitesse <nombre> [joueur]",
		aide: "Vitesse de marche (16 par défaut)",
		executer: (auteur, args) => {
			const n = nombre(args[0]);
			if (n === undefined) return rate("Utilisation : vitesse <nombre> [joueur]");
			const c = cibles(args[1], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) {
				const h = humanoide(j);
				if (h) h.WalkSpeed = n;
			}
			return reussi(`Vitesse ${n} pour ${noms(c)}`);
		},
	},
	{
		nom: "saut",
		usage: "saut <nombre> [joueur]",
		aide: "Puissance de saut (50 par défaut)",
		executer: (auteur, args) => {
			const n = nombre(args[0]);
			if (n === undefined) return rate("Utilisation : saut <nombre> [joueur]");
			const c = cibles(args[1], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) {
				const h = humanoide(j);
				if (h) {
					h.UseJumpPower = true;
					h.JumpPower = n;
				}
			}
			return reussi(`Saut ${n} pour ${noms(c)}`);
		},
	},
	{
		nom: "soigner",
		usage: "soigner [joueur]",
		aide: "Remet la vie au maximum",
		executer: (auteur, args) => {
			const c = cibles(args[0], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) {
				const h = humanoide(j);
				if (h) h.Health = h.MaxHealth;
			}
			return reussi(`Soigné : ${noms(c)}`);
		},
	},
	{
		nom: "tuer",
		usage: "tuer [joueur]",
		aide: "Fait réapparaître le joueur",
		executer: (auteur, args) => {
			const c = cibles(args[0], auteur);
			if (c.size() === 0) return personne();
			for (const j of c) {
				const h = humanoide(j);
				if (h) h.Health = 0;
			}
			return reussi(`Éliminé : ${noms(c)}`);
		},
	},
	{
		nom: "tp",
		usage: "tp <joueur> [vers qui]",
		aide: "« tp Bob » : toi vers Bob ; « tp tous moi » : tout le monde vers toi",
		executer: (auteur, args) => {
			const [qui, vers] = args.size() >= 2 ? [args[0], args[1]] : ["moi", args[0]];
			if (vers === undefined) return rate("Utilisation : tp <joueur> [vers qui]");
			const destination = trouverJoueurs(vers, auteur)[0];
			const arrivee = destination ? racine(destination) : undefined;
			if (!arrivee) return rate(`« ${vers} » n'a pas de personnage.`);
			const c = cibles(qui, auteur);
			if (c.size() === 0) return personne();
			let i = 0;
			for (const j of c) {
				if (j === destination) continue;
				const r = racine(j);
				if (r) r.CFrame = arrivee.CFrame.mul(new CFrame(3 * (i % 4) - 4.5, 0, 4 + 3 * math.floor(i / 4)));
				i++;
			}
			return reussi(`${noms(c)} → ${destination!.Name}`);
		},
	},
	{
		nom: "expulser",
		alias: ["kick"],
		usage: "expulser <joueur> [raison]",
		aide: "Expulse un joueur du serveur",
		executer: (auteur, args) => {
			if (args[0] === undefined) return rate("Utilisation : expulser <joueur> [raison]");
			const c = cibles(args[0], auteur).filter((j) => j !== auteur);
			if (c.size() === 0) return rate("Personne à expulser (tu ne peux pas t'expulser toi-même).");
			const raison = args.size() > 1 ? args.filter((_, i) => i > 0).join(" ") : "Kicked by an admin.";
			for (const j of c) j.Kick(raison);
			return reussi(`Expulsé : ${noms(c)}`);
		},
	},
	{
		nom: "places",
		usage: "places",
		aide: "Liste les places du jeu",
		executer: () => {
			const l: string[] = [];
			const ici = placeActuelle();
			for (const [nom, id] of pairs(listePlaces().places)) l.push(`${nom}${id > 0 ? ` (${id})` : " (pas encore reliée)"}${nom === ici ? " ← ici" : ""}`);
			return reussi(l.size() > 0 ? l.join("\n") : "Ce jeu n'a qu'une place.");
		},
	},
	{
		nom: "place",
		usage: "place <nom> [joueur]",
		aide: "Téléporte vers une autre place du jeu : place Donjon tous",
		executer: (auteur, args) => {
			if (args[0] === undefined) return rate("Utilisation : place <nom> [joueur]");
			const id = idPlace(args[0]);
			if (id === undefined) return rate(`Place inconnue ou pas reliée : « ${args[0]} ». Tape « places ».`);
			if (RunService.IsStudio()) return rate("La téléportation ne marche pas dans Studio : essaie dans le vrai jeu.");
			const c = cibles(args[1], auteur);
			if (c.size() === 0) return personne();
			// Sauvegarde d'abord : la place d'arrivée lira les données à jour.
			for (const j of c) Sauvegarde.sauverMaintenant(j);
			const [ok, erreur] = pcall(() => TeleportService.TeleportAsync(id, c));
			return ok ? reussi(`Téléportation de ${noms(c)} vers ${args[0]}…`) : rate(`Téléportation impossible : ${erreur}`);
		},
	},
];
