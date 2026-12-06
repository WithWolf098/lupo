//@system Données/Sauvegarde — forme des données gardées pour chaque joueur

/**
 * Données sauvegardées de chaque joueur (DataStore), les mêmes dans toutes les places du jeu.
 *
 * Ajouter une donnée : l'ajouter dans `Profil` ET dans `PROFIL_DEFAUT` (les joueurs déjà venus la reçoivent toute seule).
 * Renommer un champ déjà en jeu, changer son type ou le regrouper avec d'autres : OBLIGATOIREMENT par une migration
 * (`VERSION_PROFIL` plus bas), sinon les sauvegardes existantes perdent la valeur sans prévenir.
 */
export interface Profil {
	pieces: number;
	niveau: number;
	experience: number;
	/** Noms des objets possédés. */
	inventaire: string[];
	/** Secondes passées en jeu, toutes parties confondues. */
	tempsDeJeu: number;
	/** Nombre d'arrivées dans le jeu. */
	visites: number;
}

export const PROFIL_DEFAUT: Profil = {
	pieces: 0,
	niveau: 1,
	experience: 0,
	inventaire: [],
	tempsDeJeu: 0,
	visites: 0,
};

/**
 * Version de la forme du profil. Pour changer la forme d'un champ déjà en jeu :
 * 1. ajouter une étape `[n]: (d) => { … }` dans `MIGRATIONS` : elle passe une sauvegarde de la version n à la version n + 1 ;
 * 2. passer `VERSION_PROFIL` à n + 1 (jamais revenir en arrière, jamais retirer une ancienne étape).
 * Au chargement, une sauvegarde ancienne passe par chaque étape, l'une après l'autre, sur une copie. Si une étape manque
 * ou plante, ou si la sauvegarde vient d'une version plus récente du jeu (serveur pas encore mis à jour), le joueur est
 * expulsé avec « reviens dans un instant » et sa sauvegarde n'est PAS touchée.
 * Une étape ne doit jamais attendre (ni task.wait, ni appel à Roblox) : elle tourne dans UpdateAsync.
 * Ajouter un simple champ n'a PAS besoin de migration (voir plus haut).
 */
export const VERSION_PROFIL = 1;

export const MIGRATIONS: { [version: number]: (donnees: Record<string, unknown>) => void } = {
	// Exemple, version 1 → 2 : le champ « argent » devient « pieces ».
	// [1]: (d) => {
	// 	d.pieces = d.argent;
	// 	d.argent = undefined;
	// },
};

/** Noms des champs qui sont des nombres (la console admin peut les changer). */
export type ChampNombre = { [K in keyof Profil]: Profil[K] extends number ? K : never }[keyof Profil];

export function estChampNombre(nom: string): nom is ChampNombre {
	return typeIs((PROFIL_DEFAUT as unknown as Record<string, unknown>)[nom], "number");
}

/** Copie profonde (tableaux et tables) : le profil par défaut ne doit jamais être modifié. */
export function copier<T>(valeur: T): T {
	if (!typeIs(valeur, "table")) return valeur;
	const copie: Record<string | number, unknown> = {};
	for (const [k, v] of pairs(valeur as unknown as Record<string | number, unknown>)) copie[k] = copier(v);
	return copie as unknown as T;
}
