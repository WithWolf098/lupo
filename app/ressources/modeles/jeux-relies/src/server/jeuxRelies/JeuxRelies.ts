//@system Social/Jeux reliés — bonus ami, badge « a joué {minutes} min », bonus des jeux reliés, téléportation vers mes autres jeux

// Fonctionnement (tout est décidé ici, côté serveur) :
// - bonus ami : +bonusAmi % tant qu'au moins un ami Roblox du joueur est dans ce serveur ;
// - badge : après {minutes} min cumulées dans CE jeu, le joueur reçoit le badge de ce jeu (pour toujours) ;
// - bonus des jeux : +bonusJeux % pour toujours si le joueur a le badge d'UN des jeux reliés (celui-ci compris).
//   Roblox laisse vérifier le badge d'un autre jeu seulement pour un joueur qui vient d'arriver : on vérifie à l'arrivée ;
// - les deux s'additionnent (ex. 5 + 10 = 15 %). Résultat posé en attributs sur le joueur (voir ATTRIBUTS).
//
// Utilisation (côté serveur) :
//   JeuxRelies.demarrer({ tempsDeJeu: (j) => Sauvegarde.obtenir(j)?.tempsDeJeu }); // secondes cumulées, toutes parties
//   const gain = math.floor(10 * JeuxRelies.multiplicateur(joueur));                 // 10 → 11 avec +15 %
//   JeuxRelies.simuler(joueur, { ami: true, jeux: true });                           // Studio seulement (tests)
//
// Dans Studio : pas de badge donné ni de téléportation (Roblox l'interdit) ; la sortie l'indique.

import { ATTRIBUTS, jeuActuel, listeJeuxRelies } from "shared/jeuxRelies";

const Players = game.GetService("Players");
const BadgeService = game.GetService("BadgeService");
const TeleportService = game.GetService("TeleportService");
const RunService = game.GetService("RunService");
const ReplicatedStorage = game.GetService("ReplicatedStorage");

export interface BonusJoueur {
	ami: boolean;
	jeux: boolean;
	/** Total en % (ex. 15). */
	pourcentage: number;
}

interface Etat {
	ami: boolean;
	jeux: boolean;
	/** A le badge de CE jeu (plus besoin de compter ses minutes). */
	aMonBadge: boolean;
}

const PAUSE_BADGE = 30;
const PAUSE_TELEPORT = 3;

const etats = new Map<Player, Etat>();
const simulations = new Map<Player, Partial<Pick<Etat, "ami" | "jeux">>>();
/** Paires d'amis présentes dans le serveur : "petitId_grandId". */
const paires = new Set<string>();
const derniereTeleport = new Map<Player, number>();
const ecouteurs: ((joueur: Player, bonus: BonusJoueur) => void)[] = [];
let tempsDeJeu: ((joueur: Player) => number | undefined) | undefined;
let demarre = false;

/** Certains types roblox-ts attendent un « User » (type sans constructeur) au lieu d'un nombre : même valeur. */
const idUtilisateur = (id: number) => id as never;

const cle = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);

function bonusDe(joueur: Player): BonusJoueur {
	const e = etats.get(joueur);
	const s = simulations.get(joueur);
	const ami = s?.ami ?? e?.ami ?? false;
	const jeux = s?.jeux ?? e?.jeux ?? false;
	const l = listeJeuxRelies();
	return { ami, jeux, pourcentage: (ami ? l.bonusAmi : 0) + (jeux ? l.bonusJeux : 0) };
}

function appliquer(joueur: Player): void {
	if (!joueur.Parent) return;
	const b = bonusDe(joueur);
	const avant = joueur.GetAttribute(ATTRIBUTS.pourcentage);
	joueur.SetAttribute(ATTRIBUTS.ami, b.ami);
	joueur.SetAttribute(ATTRIBUTS.jeux, b.jeux);
	joueur.SetAttribute(ATTRIBUTS.pourcentage, b.pourcentage);
	if (avant !== b.pourcentage) for (const f of ecouteurs) task.spawn(f, joueur, b);
}

// ---------- bonus ami ----------

function sontAmis(a: Player, b: Player): boolean {
	if (a.UserId <= 0 || b.UserId <= 0) return false; // joueurs de test de Studio
	const [ok, r] = pcall(() => a.IsFriendsWith(idUtilisateur(b.UserId)));
	return ok && r === true;
}

function recalculerAmis(): void {
	const joueurs = Players.GetPlayers();
	for (const j of joueurs) {
		const e = etats.get(j);
		if (!e) continue;
		const ami = joueurs.some((o) => o !== j && paires.has(cle(j.UserId, o.UserId)));
		if (ami !== e.ami) {
			e.ami = ami;
			appliquer(j);
		}
	}
}

function chercherAmis(joueur: Player): void {
	for (const o of Players.GetPlayers()) {
		if (o !== joueur && sontAmis(joueur, o)) paires.add(cle(joueur.UserId, o.UserId));
	}
	recalculerAmis();
}

// ---------- badges ----------

/** true / false, ou undefined si Roblox n'a pas répondu (à réessayer). */
function aUnBadge(joueur: Player, badges: number[]): boolean | undefined {
	let repondu = false;
	for (let i = 0; i < badges.size(); i += 10) {
		const paquet: number[] = [];
		for (let k = i; k < math.min(i + 10, badges.size()); k++) paquet.push(badges[k]);
		const [ok, possedes] = pcall(() => BadgeService.CheckUserBadgesAsync(idUtilisateur(joueur.UserId), paquet));
		if (ok) {
			repondu = true;
			if (possedes.size() > 0) return true;
			continue;
		}
		for (const b of paquet) {
			const [ok2, a] = pcall(() => BadgeService.UserHasBadgeAsync(joueur.UserId, b));
			if (ok2) {
				repondu = true;
				if (a) return true;
			}
		}
	}
	return repondu ? false : undefined;
}

function verifierBadges(joueur: Player): void {
	if (joueur.UserId <= 0) return;
	const badges = listeJeuxRelies()
		.jeux.map((j) => j.badge)
		.filter((b) => b > 0);
	if (badges.size() === 0) return;
	const monBadge = jeuActuel()?.badge ?? 0;
	for (let essai = 1; essai <= 3 && joueur.Parent; essai++) {
		const r = aUnBadge(joueur, badges);
		if (r !== undefined) {
			const e = etats.get(joueur);
			if (!e) return;
			if (r) {
				e.jeux = true;
				if (monBadge > 0) {
					const [ok, a] = pcall(() => BadgeService.UserHasBadgeAsync(joueur.UserId, monBadge));
					e.aMonBadge = ok && a === true;
				}
			}
			appliquer(joueur);
			return;
		}
		task.wait(10 * essai);
	}
	warn(`[Jeux reliés] Badges de ${joueur.Name} pas vérifiés (Roblox ne répond pas) : pas de bonus des jeux pour cette partie.`);
}

const prevenusStudio = new Set<Player>();

function donnerBadgeSiTemps(joueur: Player): void {
	const e = etats.get(joueur);
	const monBadge = jeuActuel()?.badge ?? 0;
	if (!e || e.aMonBadge || monBadge <= 0) return;
	const secondes = tempsDeJeu ? tempsDeJeu(joueur) : undefined;
	if (secondes === undefined || secondes < listeJeuxRelies().minutes * 60) return;
	if (RunService.IsStudio()) {
		if (!prevenusStudio.has(joueur)) {
			prevenusStudio.add(joueur);
			print(`[Jeux reliés] ${joueur.Name} a ${math.floor(secondes / 60)} min : le badge ${monBadge} serait donné (impossible dans Studio). Bonus des jeux activé pour ce test.`);
		}
		e.aMonBadge = true;
		e.jeux = true;
		appliquer(joueur);
		return;
	}
	const [ok, donne] = pcall(() => BadgeService.AwardBadge(joueur.UserId, monBadge));
	if (ok && donne) {
		e.aMonBadge = true;
		e.jeux = true;
		appliquer(joueur);
	} else if (!ok) warn(`[Jeux reliés] Badge ${monBadge} pas donné à ${joueur.Name} : ${donne}`);
}

// ---------- téléportation ----------

function dossierRemotes(): Folder {
	const existant = ReplicatedStorage.FindFirstChild("JeuxRelies");
	if (existant && existant.IsA("Folder")) return existant;
	const d = new Instance("Folder");
	d.Name = "JeuxRelies";
	d.Parent = ReplicatedStorage;
	return d;
}

function remote(nom: "Aller" | "Echec"): RemoteEvent {
	const d = dossierRemotes();
	const existant = d.FindFirstChild(nom);
	if (existant && existant.IsA("RemoteEvent")) return existant;
	const r = new Instance("RemoteEvent");
	r.Name = nom;
	r.Parent = d;
	return r;
}

function brancherTeleport(): void {
	const aller = remote("Aller");
	const echec = remote("Echec");
	aller.OnServerEvent.Connect((joueur, placeId) => {
		if (!typeIs(placeId, "number")) return;
		const jeu = listeJeuxRelies().jeux.find((j) => j.placeId === placeId);
		if (!jeu || jeu.universeId === game.GameId) return;
		const maintenant = os.clock();
		if (maintenant - (derniereTeleport.get(joueur) ?? -math.huge) < PAUSE_TELEPORT) return;
		derniereTeleport.set(joueur, maintenant);
		if (RunService.IsStudio()) {
			print(`[Jeux reliés] Téléportation de ${joueur.Name} vers « ${jeu.nom} » (${jeu.placeId}) : impossible dans Studio.`);
			echec.FireClient(joueur, "studio");
			return;
		}
		const [ok, err] = pcall(() => TeleportService.TeleportAsync(jeu.placeId, [joueur]));
		if (!ok) {
			warn(`[Jeux reliés] Téléportation vers ${jeu.placeId} ratée : ${err}`);
			echec.FireClient(joueur, "erreur");
		}
	});
	TeleportService.TeleportInitFailed.Connect((joueur) => echec.FireClient(joueur, "erreur"));
}

// ---------- arrivée / départ ----------

function arrivee(joueur: Player): void {
	etats.set(joueur, { ami: false, jeux: false, aMonBadge: false });
	appliquer(joueur);
	task.spawn(chercherAmis, joueur);
	task.spawn(verifierBadges, joueur);
}

function depart(joueur: Player): void {
	etats.delete(joueur);
	simulations.delete(joueur);
	derniereTeleport.delete(joueur);
	prevenusStudio.delete(joueur);
	for (const k of [...paires]) {
		const [a, b] = k.split("_");
		if (tonumber(a) === joueur.UserId || tonumber(b) === joueur.UserId) paires.delete(k);
	}
	recalculerAmis();
}

export namespace JeuxRelies {
	/**
	 * À appeler une fois au démarrage du serveur. `tempsDeJeu` = secondes de jeu CUMULÉES du joueur
	 * (toutes parties, sauvegardées) ; sans elle, le badge n'est jamais donné.
	 * Ne fait rien si ce jeu n'est pas dans la liste des jeux reliés.
	 */
	export function demarrer(options?: { tempsDeJeu?: (joueur: Player) => number | undefined }): void {
		if (demarre) return;
		demarre = true;
		dossierRemotes(); // le client l'attend même quand c'est éteint
		remote("Aller");
		remote("Echec");
		if (!jeuActuel()) {
			if (listeJeuxRelies().jeux.size() > 0)
				print("[Jeux reliés] Éteint ici : ce jeu n'est pas dans la liste (place pas publiée, ou pas reliée dans Lupo).");
			return;
		}
		tempsDeJeu = options?.tempsDeJeu;
		if (!tempsDeJeu) warn("[Jeux reliés] Pas de tempsDeJeu : le badge de ce jeu ne sera jamais donné.");
		brancherTeleport();
		Players.PlayerAdded.Connect(arrivee);
		Players.PlayerRemoving.Connect(depart);
		for (const j of Players.GetPlayers()) arrivee(j);
		task.spawn(() => {
			for (;;) {
				task.wait(PAUSE_BADGE);
				for (const j of Players.GetPlayers()) task.spawn(donnerBadgeSiTemps, j);
			}
		});
	}

	/** Bonus actuel du joueur. */
	export function bonus(joueur: Player): BonusJoueur {
		return bonusDe(joueur);
	}

	/** Multiplicateur à appliquer aux gains (1.15 pour +15 %). */
	export function multiplicateur(joueur: Player): number {
		return 1 + bonusDe(joueur).pourcentage / 100;
	}

	/** Appelé quand le bonus d'un joueur change (ami arrivé / parti, badge trouvé ou gagné). */
	export function surChangement(f: (joueur: Player, bonus: BonusJoueur) => void): void {
		ecouteurs.push(f);
	}

	/** Studio seulement : force le bonus ami et / ou des jeux pour tester (undefined = valeur réelle). */
	export function simuler(joueur: Player, bonus: { ami?: boolean; jeux?: boolean }): void {
		if (!RunService.IsStudio()) return;
		simulations.set(joueur, bonus);
		appliquer(joueur);
	}
}
