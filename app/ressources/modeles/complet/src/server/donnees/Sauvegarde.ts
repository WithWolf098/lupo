//@system Données/Sauvegarde — charge et sauvegarde les données de chaque joueur (DataStore)

// Fonctionnement :
// - à l'arrivée d'un joueur, son profil est chargé (avec un « verrou » : un seul serveur à la fois s'occupe de lui,
//   même pendant une téléportation d'une place à l'autre du jeu) ;
// - sauvegarde toutes les 60 s, au départ du joueur et à la fermeture du serveur ;
// - une sauvegarde ratée (ex. « 502 », panne passagère de Roblox) est RÉESSAYÉE, jamais abandonnée : 15 s, 30 s, 60 s,
//   puis toutes les 90 s (bien moins que les 5 min du verrou) ; au départ d'un joueur, plusieurs essais d'affilée puis
//   réessais en fond tant que le serveur tourne (s'il revient sur ce serveur entre-temps, il attend la fin) ;
// - une valeur impossible à sauvegarder (NaN, infini…) est remplacée par celle de la dernière sauvegarde réussie ;
// - chaque sauvegarde porte la version du profil (VERSION_PROFIL, shared/profil.ts) : une sauvegarde plus ancienne est
//   mise à jour par les MIGRATIONS ; si c'est impossible (étape manquante ou qui plante, sauvegarde plus récente que ce
//   serveur), le joueur est expulsé et rien n'est écrasé ;
// - dans Studio, il faut autoriser l'accès aux données : Paramètres du jeu → Sécurité → « Enable Studio Access to API Services ».
//   Sinon le jeu marche quand même, avec un profil neuf qui n'est pas sauvegardé.
//
// Utilisation (côté serveur) :
//   const profil = Sauvegarde.obtenir(joueur);           // undefined tant qu'il n'est pas chargé
//   Sauvegarde.modifier(joueur, (p) => (p.pieces += 10)); // modifie + prévient le client + classement
//   Sauvegarde.surChargement((joueur, profil) => { … });

import { MIGRATIONS, PROFIL_DEFAUT, Profil, VERSION_PROFIL, copier } from "shared/profil";
import { remoteEvent } from "shared/remotes";

const Players = game.GetService("Players");
const DataStoreService = game.GetService("DataStoreService");
const HttpService = game.GetService("HttpService");
const RunService = game.GetService("RunService");

/** Changer ce nom repart de zéro pour tout le monde (les anciennes sauvegardes ne sont plus lues). */
const NOM_STORE = "Joueurs_v1";
const SAUVEGARDE_AUTO = 60;
/** Un verrou sans nouvelles depuis ce temps vient d'un serveur arrêté brutalement : on le reprend. */
const VERROU_PERIME = 5 * 60;
/** Essais quand un autre serveur tient encore le joueur (il finit de sauvegarder, ex. pendant une téléportation).
 *  Après le dernier, on ne vole JAMAIS le verrou (deux serveurs écriraient en même temps) : le joueur est expulsé. */
const ESSAIS = 8;
const PAUSE_ESSAI = 2;
/** Attente avant de réessayer une sauvegarde ratée : 15 s, puis le double à chaque échec, au plus 90 s. */
const REESSAI_MIN = 15;
const REESSAI_MAX = 90;
/** Essais d'affilée de la sauvegarde finale d'un joueur (pauses de 2, 4, 8, 8 s) ; ensuite, réessais en fond. */
const ESSAIS_SORTIE = 5;
/** Un joueur qui revient sur ce serveur attend au plus ce temps la fin de sa sauvegarde de sortie. */
const ATTENTE_RETOUR = 30;

/** Identifiant de ce serveur (vide dans Studio : on en tire un). */
const ID_SERVEUR = game.JobId !== "" ? game.JobId : HttpService.GenerateGUID(false);

interface Enregistrement {
	donnees: Profil;
	/** Version du profil à l'écriture (absente dans les sauvegardes d'avant les migrations = version 1). */
	version?: number;
	verrou?: { serveur: string; temps: number };
}

/** Pourquoi une sauvegarde ne peut pas être chargée : venue d'une version plus récente du jeu, ou migration ratée. */
type Refus = "plusRecente" | "migrationRatee";

interface Session {
	profil: Profil;
	/** Faux : pas de sauvegarde possible (Studio sans accès aux données) ou verrou perdu. */
	sauvegarde: boolean;
	arrivee: number;
	/** Chargement raté (Roblox indisponible) : le profil vide ne doit JAMAIS écraser la vraie sauvegarde. */
	rate?: boolean;
	/** Raté parce qu'un autre serveur tient encore le joueur (verrou encore valide après tous les essais). */
	tenuAilleurs?: boolean;
	/** Raté parce que la sauvegarde ne peut pas être mise à la version actuelle du profil. */
	refus?: Refus;
	/** Une écriture est en cours (jamais deux à la fois pour un joueur). */
	enCours: boolean;
	/** Heure (os.clock) de la prochaine sauvegarde automatique, fixée AVANT chaque essai. */
	prochaine: number;
	/** Échecs d'affilée (0 après une réussite). */
	echecs: number;
	/** Copie de la dernière version sauvegardée (ou chargée) : sert à réparer une valeur NaN / infinie. */
	dernierSain: Profil;
}

function nouvelleSession(profil: Profil, sauvegarde: boolean, rate?: boolean, tenuAilleurs?: boolean, refus?: Refus): Session {
	const t = os.clock();
	return { profil, sauvegarde, arrivee: t, rate, tenuAilleurs, refus, enCours: false, prochaine: t + SAUVEGARDE_AUTO, echecs: 0, dernierSain: copier(profil) };
}

const versionDe = (enregistrement: Enregistrement | undefined) => (typeIs(enregistrement?.version, "number") ? enregistrement!.version! : 1);

type Migration = { ok: true; donnees: unknown } | { ok: false; refus: Refus; detail: string };

/** Met une sauvegarde à la version actuelle du profil, étape par étape, sur une COPIE (l'original reste intact si ça rate). */
function migrer(donnees: unknown, version: number): Migration {
	if (version === VERSION_PROFIL || !typeIs(donnees, "table")) return { ok: true, donnees };
	if (version > VERSION_PROFIL)
		return { ok: false, refus: "plusRecente", detail: `sauvegarde en version ${version}, ce serveur ne connaît que la ${VERSION_PROFIL}` };
	const copie = copier(donnees) as Record<string, unknown>;
	for (let v = version; v < VERSION_PROFIL; v++) {
		const etape = MIGRATIONS[v];
		if (etape === undefined) return { ok: false, refus: "migrationRatee", detail: `étape ${v} → ${v + 1} absente de MIGRATIONS (shared/profil.ts)` };
		const [ok, erreur] = pcall(() => etape(copie));
		if (!ok) return { ok: false, refus: "migrationRatee", detail: `l'étape ${v} → ${v + 1} a planté : ${erreur}` };
	}
	return { ok: true, donnees: copie };
}

/** Remplace dans `valeur` tout ce qu'un DataStore refuse (NaN, infini, objet Roblox…) par la valeur au même endroit dans
 *  `reference` (ou la retire). Renvoie le nombre de corrections. Ne copie rien quand tout va bien. */
function reparer(valeur: Record<string | number, unknown>, reference: unknown): number {
	const ref = typeIs(reference, "table") ? (reference as Record<string | number, unknown>) : undefined;
	let n = 0;
	for (const [k, v] of pairs(valeur)) {
		if (typeIs(v, "number")) {
			if (v === v && math.abs(v) !== math.huge) continue;
		} else if (typeIs(v, "string") || typeIs(v, "boolean")) {
			continue;
		} else if (typeIs(v, "table")) {
			n += reparer(v as Record<string | number, unknown>, ref?.[k]);
			continue;
		}
		const remplacement = ref?.[k];
		valeur[k] = typeIs(remplacement, "number") || typeIs(remplacement, "string") || typeIs(remplacement, "boolean") ? remplacement : undefined;
		n += 1;
	}
	return n;
}

const sessions = new Map<Player, Session>();
/** Joueurs partis dont la sauvegarde finale n'a pas encore réussi (clé : UserId) : réessayés en fond. */
const sorties = new Map<number, { joueur: Player; session: Session }>();
const enChargement = new Set<Player>();
const ecouteurs: ((joueur: Player, profil: Profil) => void)[] = [];
const ecouteursChangement: ((joueur: Player, profil: Profil) => void)[] = [];
const profilMisAJour = remoteEvent("ProfilMisAJour");

let store: DataStore | undefined;
{
	const [ok, resultat] = pcall(() => DataStoreService.GetDataStore(NOM_STORE));
	if (ok) store = resultat;
	else warn(`[Sauvegarde] DataStore indisponible : ${resultat}`);
}

const cle = (joueur: Player) => `joueur_${joueur.UserId}`;

/** Ajoute au profil chargé ce qui manque (nouveaux champs ajoutés au jeu depuis sa dernière visite). */
function completer(charge: unknown): Profil {
	const profil = copier(PROFIL_DEFAUT);
	if (!typeIs(charge, "table")) return profil;
	const p = profil as unknown as Record<string, unknown>;
	for (const [k, v] of pairs(charge as Record<string, unknown>)) {
		const defaut = p[k];
		if (defaut === undefined || typeOf(defaut) === typeOf(v)) p[k] = v;
	}
	return profil;
}

function charger(joueur: Player): Session {
	if (!store) return nouvelleSession(copier(PROFIL_DEFAUT), false);
	let tenuAilleurs = false;
	for (let essai = 1; essai <= ESSAIS; essai++) {
		tenuAilleurs = false;
		let profil: Profil | undefined;
		let refus: Extract<Migration, { ok: false }> | undefined;
		const [ok, erreur] = pcall(() =>
			store!.UpdateAsync<Enregistrement, Enregistrement>(cle(joueur), (ancien) => {
				refus = undefined;
				const verrou = ancien?.verrou;
				// Un autre serveur s'occupe encore de ce joueur : on attend qu'il ait sauvegardé (jamais de vol du verrou).
				if (verrou && verrou.serveur !== ID_SERVEUR && os.time() - verrou.temps < VERROU_PERIME) {
					tenuAilleurs = true;
					return $tuple(undefined);
				}
				const migration = migrer(ancien?.donnees, versionDe(ancien));
				if (!migration.ok) {
					// Ne RIEN écrire : la sauvegarde reste telle quelle jusqu'à ce que le jeu sache la lire.
					refus = migration;
					return $tuple(undefined);
				}
				profil = completer(migration.donnees);
				profil.visites += 1;
				return $tuple({ donnees: profil, version: VERSION_PROFIL, verrou: { serveur: ID_SERVEUR, temps: os.time() } }, [joueur.UserId]);
			}),
		);
		if (ok && refus) {
			const r = refus as Extract<Migration, { ok: false }>;
			warn(`[Sauvegarde] Profil de ${joueur.Name} non chargé, sauvegarde laissée intacte : ${r.detail}.`);
			return nouvelleSession(copier(PROFIL_DEFAUT), false, true, false, r.refus);
		}
		if (!ok) {
			const message = tostring(erreur);
			// Accès aux données désactivé dans Studio (ne pas confondre avec « 502: API Services rejected request… »,
			// une panne passagère de Roblox : celle-là, on la réessaie).
			const sansAcces =
				message.find("StudioAccessToApisNotAllowed")[0] !== undefined ||
				(RunService.IsStudio() && message.find("403")[0] !== undefined && message.lower().find("studio")[0] !== undefined);
			if (sansAcces) {
				warn("[Sauvegarde] Dans Studio : Paramètres du jeu → Sécurité → active « Enable Studio Access to API Services » pour sauvegarder. Profil neuf, non sauvegardé.");
				return nouvelleSession(copier(PROFIL_DEFAUT), false);
			}
			warn(`[Sauvegarde] Chargement de ${joueur.Name} raté (essai ${essai}) : ${message}`);
		} else if (profil) {
			return nouvelleSession(profil, true);
		} else if (!tenuAilleurs) {
			break;
		}
		if (!joueur.IsDescendantOf(Players)) break;
		task.wait(PAUSE_ESSAI);
	}
	return nouvelleSession(copier(PROFIL_DEFAUT), false, true, tenuAilleurs);
}

/**
 * Écrit le profil (UN essai). `liberer` : le joueur part, d'autres serveurs pourront le charger.
 * Si une écriture est déjà en cours pour ce joueur : sans `limite` (sauvegarde auto), on n'écrit pas ; avec `limite`
 * (os.clock), on attend qu'elle finisse jusqu'à cette heure. Jamais deux écritures à la fois.
 */
function sauver(joueur: Player, session: Session, liberer: boolean, limite?: number): boolean {
	if (!store || !session.sauvegarde) return false;
	if (session.enCours) {
		if (limite === undefined) return false;
		while (session.enCours && os.clock() < limite) task.wait(0.1);
		if (session.enCours) return false;
	}
	session.enCours = true;
	// Prochaine sauvegarde fixée AVANT d'écrire : une écriture qui bloque longtemps ne décale pas tout.
	session.prochaine = os.clock() + SAUVEGARDE_AUTO;
	const corriges = reparer(session.profil as unknown as Record<string, unknown>, session.dernierSain);
	if (corriges > 0) warn(`[Sauvegarde] ${corriges} valeur(s) impossible(s) à sauvegarder (NaN, infini…) chez ${joueur.Name} : remise(s) à la dernière valeur sauvegardée. Cherche le calcul qui les produit.`);
	const maintenant = os.clock();
	session.profil.tempsDeJeu += math.floor(maintenant - session.arrivee);
	session.arrivee = maintenant;
	let verrouPerdu = false;
	let plusRecente = false;
	const [ok, erreur] = pcall(() =>
		store!.UpdateAsync<Enregistrement, Enregistrement>(cle(joueur), (ancien) => {
			// Un autre serveur a repris le joueur (rare : serveur figé longtemps), ou une version plus récente du jeu a déjà
			// écrit cette sauvegarde → ne pas écraser ses données.
			plusRecente = ancien !== undefined && versionDe(ancien) > VERSION_PROFIL;
			if ((ancien?.verrou && ancien.verrou.serveur !== ID_SERVEUR) || plusRecente) {
				verrouPerdu = true;
				return $tuple(undefined);
			}
			return $tuple(
				{ donnees: session.profil, version: VERSION_PROFIL, verrou: liberer ? undefined : { serveur: ID_SERVEUR, temps: os.time() } },
				[joueur.UserId],
			);
		}),
	);
	session.enCours = false;
	if (ok && !verrouPerdu) {
		session.echecs = 0;
		session.dernierSain = copier(session.profil);
		return true;
	}
	if (!ok) {
		// « 502: API Services rejected request » & co = panne passagère : on réessaie plus tard, sans jamais abandonner.
		session.echecs += 1;
		const pause = math.min(REESSAI_MIN * 2 ** (session.echecs - 1), REESSAI_MAX);
		session.prochaine = os.clock() + pause;
		warn(`[Sauvegarde] Sauvegarde de ${joueur.Name} ratée (échec ${session.echecs}, nouvel essai dans ${pause} s) : ${erreur}`);
	}
	if (verrouPerdu) {
		session.sauvegarde = false;
		if (plusRecente) {
			warn(`[Sauvegarde] Une version plus récente du jeu a écrit la sauvegarde de ${joueur.Name} : ce serveur ne la touche plus.`);
			if (joueur.IsDescendantOf(Players)) joueur.Kick("This server runs an older version of the game. Please rejoin to get the newest one.");
		} else {
			warn(`[Sauvegarde] ${joueur.Name} est maintenant sur un autre serveur : ce serveur ne sauvegarde plus ses données.`);
			if (joueur.IsDescendantOf(Players)) joueur.Kick("Your data is open on another server. Please rejoin the game.");
		}
	}
	return false;
}

/** Plusieurs essais d'affilée (départ, fermeture, après un achat). S'arrête à `limite` (os.clock) ou si le verrou est perdu. */
function sauverAvecEssais(joueur: Player, session: Session, liberer: boolean, limite: number): boolean {
	let pause = 2;
	for (let essai = 1; essai <= ESSAIS_SORTIE; essai++) {
		if (sauver(joueur, session, liberer, limite)) return true;
		if (!session.sauvegarde || essai === ESSAIS_SORTIE || os.clock() + pause >= limite) return false;
		task.wait(pause);
		pause = math.min(pause * 2, 8);
	}
	return false;
}

function prevenir(joueur: Player, profil: Profil): void {
	profilMisAJour.FireClient(joueur, profil);
	for (const f of ecouteursChangement) task.spawn(f, joueur, profil);
}

function arrivee(joueur: Player): void {
	if (sessions.has(joueur) || enChargement.has(joueur)) return;
	enChargement.add(joueur);
	// Revenu sur CE serveur avant la fin de sa sauvegarde de sortie : le verrou est encore le nôtre, on lirait donc une
	// ancienne version. Attendre la fin ; sinon, expulser plutôt que charger des données périmées.
	let attente = 0;
	while (sorties.has(joueur.UserId) && attente < ATTENTE_RETOUR && joueur.IsDescendantOf(Players)) attente += task.wait(0.5);
	if (sorties.has(joueur.UserId)) {
		enChargement.delete(joueur);
		if (joueur.IsDescendantOf(Players)) joueur.Kick("Your progress is still being saved. Please rejoin in a moment: nothing is lost.");
		return;
	}
	const session = charger(joueur);
	enChargement.delete(joueur);
	if (!joueur.IsDescendantOf(Players)) {
		// Parti pendant le chargement : rendre le verrou tout de suite.
		sauverAvecEssais(joueur, session, true, os.clock() + 20);
		return;
	}
	if (session.rate && !RunService.IsStudio()) {
		// Jouer avec un profil vide ferait croire au joueur qu'il a tout perdu : mieux vaut revenir plus tard.
		joueur.Kick(
			session.refus === "plusRecente"
				? "This server runs an older version of the game. Please rejoin to get the newest one: nothing is lost."
				: session.refus === "migrationRatee"
					? "Your data could not be updated to the new version of the game. Please try again later: nothing is lost."
					: session.tenuAilleurs
						? "Your data is still being saved by another server. Please rejoin in a moment: nothing is lost."
						: "Your data could not be loaded (Roblox is not responding). Please rejoin in a moment: nothing is lost.",
		);
		return;
	}
	sessions.set(joueur, session);
	prevenir(joueur, session.profil);
	for (const f of ecouteurs) task.spawn(f, joueur, session.profil);
}

function depart(joueur: Player): void {
	const session = sessions.get(joueur);
	if (!session) return;
	sessions.delete(joueur);
	// Tant que la sauvegarde finale n'a pas réussi, le joueur reste dans `sorties` (réessais en fond, voir `demarrer`).
	sorties.set(joueur.UserId, { joueur, session });
	if (sauverAvecEssais(joueur, session, true, os.clock() + 60) || !session.sauvegarde) sorties.delete(joueur.UserId);
	else warn(`[Sauvegarde] Sauvegarde finale de ${joueur.Name} pas encore réussie : nouveaux essais tant que le serveur tourne.`);
}

export namespace Sauvegarde {
	/** Profil du joueur (undefined tant qu'il n'est pas chargé). Pour le changer, utiliser `modifier`. */
	export function obtenir(joueur: Player): Readonly<Profil> | undefined {
		return sessions.get(joueur)?.profil;
	}

	/** Attend que le profil soit chargé (undefined si le joueur part avant). */
	export function attendre(joueur: Player): Readonly<Profil> | undefined {
		while (!sessions.has(joueur) && joueur.IsDescendantOf(Players)) task.wait(0.1);
		return sessions.get(joueur)?.profil;
	}

	/** Modifie le profil, puis prévient le client et le classement. Renvoie faux si le profil n'est pas chargé. */
	export function modifier(joueur: Player, changement: (profil: Profil) => void): boolean {
		const session = sessions.get(joueur);
		if (!session) return false;
		changement(session.profil);
		prevenir(joueur, session.profil);
		return true;
	}

	/** Remet le profil à zéro (garde le nombre de visites et le temps de jeu). */
	export function reinitialiser(joueur: Player): boolean {
		return modifier(joueur, (p) => {
			const neuf = copier(PROFIL_DEFAUT);
			neuf.visites = p.visites;
			neuf.tempsDeJeu = p.tempsDeJeu;
			for (const [k, v] of pairs(neuf as unknown as Record<string, unknown>)) (p as unknown as Record<string, unknown>)[k] = v;
		});
	}

	/** Le profil est-il vraiment sauvegardé ? (faux dans Studio sans accès aux données) */
	export function estSauvegarde(joueur: Player): boolean {
		return sessions.get(joueur)?.sauvegarde ?? false;
	}

	/** Sauvegarde tout de suite (ex. juste après un achat). */
	export function sauverMaintenant(joueur: Player): boolean {
		const session = sessions.get(joueur);
		return session ? sauverAvecEssais(joueur, session, false, os.clock() + 10) : false;
	}

	/** Appelé une fois par joueur, quand son profil est chargé. */
	export function surChargement(f: (joueur: Player, profil: Readonly<Profil>) => void): void {
		ecouteurs.push(f);
		for (const [joueur, session] of sessions) task.spawn(f, joueur, session.profil);
	}

	/** Appelé après chaque `modifier` (et au chargement). */
	export function surChangement(f: (joueur: Player, profil: Readonly<Profil>) => void): void {
		ecouteursChangement.push(f);
	}

	let demarre = false;
	export function demarrer(): void {
		if (demarre) return;
		demarre = true;
		Players.PlayerAdded.Connect((j) => arrivee(j));
		Players.PlayerRemoving.Connect((j) => depart(j));
		for (const j of Players.GetPlayers()) task.spawn(arrivee, j);

		// Toutes les 5 s : sauvegarder ceux dont l'heure est venue (60 s, ou plus tôt / plus tard après un échec)
		// et réessayer les sauvegardes finales ratées des joueurs partis.
		task.spawn(() => {
			while (true) {
				task.wait(5);
				const t = os.clock();
				for (const [joueur, session] of sessions)
					if (session.sauvegarde && !session.enCours && t >= session.prochaine) task.spawn(sauver, joueur, session, false);
				const enAttente: [number, Player, Session][] = [];
				for (const [id, s] of sorties) enAttente.push([id, s.joueur, s.session]);
				for (const [id, joueur, session] of enAttente) {
					if (session.enCours || t < session.prochaine) continue;
					task.spawn(() => {
						if (sauver(joueur, session, true) || !session.sauvegarde) sorties.delete(id);
					});
				}
			}
		});

		// Fermeture du serveur : sauvegarder tout le monde (avec réessais) avant que Roblox coupe (30 s maximum),
		// y compris les joueurs partis dont la sauvegarde finale n'était pas finie.
		game.BindToClose(() => {
			const limite = os.clock() + 25;
			const aSauver: Session[] = [];
			const joueurs: Player[] = [];
			for (const [joueur, session] of sessions) {
				joueurs.push(joueur);
				aSauver.push(session);
			}
			for (const [, s] of sorties) {
				joueurs.push(s.joueur);
				aSauver.push(s.session);
			}
			sessions.clear();
			let restants = aSauver.size();
			for (let i = 0; i < aSauver.size(); i++) {
				task.spawn(() => {
					if (sauverAvecEssais(joueurs[i], aSauver[i], true, limite)) sorties.delete(joueurs[i].UserId);
					restants -= 1;
				});
			}
			while (restants > 0 && os.clock() < limite) task.wait(0.1);
			if (restants > 0) warn(`[Sauvegarde] Fermeture : ${restants} sauvegarde(s) pas finie(s) à temps.`);
		});
	}
}
