// AnimLupo : joue dans le jeu les animations « LupoClips » de l'aperçu de Lupo (même moteur, mêmes formules).
// Généré par Lupo depuis son moteur d'animation : NE PAS MODIFIER À LA MAIN (une nouvelle copie remplace l'ancienne).
// Côté CLIENT, une fois l'écran dans PlayerGui :
//   TypeScript : import { brancherAnimations } from "shared/AnimLupo"; brancherAnimations(ecran);
//   Luau       : require(ReplicatedStorage.AnimLupo).brancherAnimations(ecran)
// Renvoie une fonction qui arrête les animations. Les erreurs de format s'affichent dans la sortie (warn).

// Moteur d'animation d'interface de Lupo : UNE seule source pour l'aperçu (canvas) et le jeu (roblox-ts → Luau).
// Une animation est une fonction pure du temps : on peut la jouer, la rejouer, la figer à n'importe quel instant.
//
// ⚠ Ce fichier est compilé par roblox-ts (outils/generer-anim.mjs) : pas de Math, typeof, .length, Array.isArray,
// Object.keys, Map / Set, spread, null, ni d'import. Les maths et les tests de type viennent de `L` (fourni par chaque côté).
//
// Format (attribut « LupoClips » d'un objet de l'écran, texte JSON) : liste de clips
//   { "quand": "ouverture" | "boucle" | "survol" | "clic",
//     "delai": 0, "repete": 0 (-1 = sans fin ; « boucle » = -1 par défaut), "allerRetour": false, "pause": 0,
//     "pistes": [ { "cible": "." | "Icone" | "Menu/Bouton" | "Boutons/*", "prop": "Rotation" | "UIScale.Scale" | …,
//                   "cles": [[temps, valeur], [temps, valeur, "Quad.Out"], …], "ajout": false, "decalage": 0,
//                   "parLettre": false (texte découpé en lettres, une cible par lettre),
//                   "format": "milliers" (prop « Compteur » seulement), "prefixe": "", "suffixe": "" } ] }

export interface LibMaths {
	sin: (x: number) => number;
	cos: (x: number) => number;
	sqrt: (x: number) => number;
	exp: (x: number) => number;
	pow: (a: number, b: number) => number;
	floor: (x: number) => number;
	abs: (x: number) => number;
	pi: number;
	estNombre: (v: unknown) => v is number;
	estTexte: (v: unknown) => v is string;
	estBooleen: (v: unknown) => v is boolean;
	/** Tableau JSON (un tableau vide compte comme tableau). */
	estTableau: (v: unknown) => v is unknown[];
	/** Objet JSON (pas un tableau). */
	estObjet: (v: unknown) => v is Record<string, unknown>;
	taille: (t: unknown[]) => number;
	/** Entier → texte (« 1234 »). */
	enTexte: (n: number) => string;
}

export interface Ease {
	style: string;
	direction: string;
	/** Ressort : fréquence (Hz) et amortissement (1 = sans rebond). */
	freq: number;
	amort: number;
}

export interface Cle {
	t: number;
	/** Valeur numérique (nombre, UDim2, couleur… à plat) ; undefined = valeur « en escalier » (texte, booléen). */
	v: number[] | undefined;
	brut: unknown;
	/** Courbe du segment qui ARRIVE à cette clé. */
	ease: Ease;
}

export interface Piste {
	cible: string;
	prop: string;
	cles: Cle[];
	ajout: boolean;
	decalage: number;
	/** Texte découpé en une étiquette par lettre : chaque lettre est une cible (avec `decalage` entre elles). */
	parLettre: boolean;
	format: string;
	prefixe: string;
	suffixe: string;
}

export interface Clip {
	nom: string;
	quand: string;
	delai: number;
	repete: number;
	allerRetour: boolean;
	pause: number;
	duree: number;
	pistes: Piste[];
}

export interface Lecture {
	t: number;
	sens: number;
	actif: boolean;
}

export interface ValeurProp {
	/** Propriété réelle à poser (« Compteur » devient « Text »). */
	prop: string;
	nombres: number[] | undefined;
	brut: unknown;
	ajout: boolean;
}

export const STYLES_EASE = ["Linear", "Sine", "Quad", "Cubic", "Quart", "Quint", "Exponential", "Circular", "Back", "Bounce", "Elastic"];
export const DIRECTIONS_EASE = ["In", "Out", "InOut"];
export const QUAND = ["ouverture", "boucle", "survol", "clic"];
export const FORMATS = ["entier", "milliers", "court"];

export function creerMoteur(L: LibMaths) {
	const LINEAIRE: Ease = { style: "Linear", direction: "Out", freq: 0, amort: 1 };
	const DEFAUT: Ease = { style: "Quad", direction: "Out", freq: 0, amort: 1 };

	// ---------- Courbes (comme TweenService:GetValue, vérifié dans Studio : écart < 1e-4) ----------

	const C1 = 1.70158;
	const C3 = C1 + 1;
	// Elastic de Roblox : période 0,3 / 0,975 (= 4/13), décalage = période / 4 (mesuré sur TweenService:GetValue dans Studio,
	// écart < 1e-6 ; la période 0,3 d’easings.net s’écartait de 0,025).
	const PERIODE_ELASTIQUE = 0.3 / 0.975;

	const rebondSortie = (x: number): number => {
		const n1 = 7.5625;
		const d1 = 2.75;
		if (x < 1 / d1) return n1 * x * x;
		if (x < 2 / d1) {
			const y = x - 1.5 / d1;
			return n1 * y * y + 0.75;
		}
		if (x < 2.5 / d1) {
			const y = x - 2.25 / d1;
			return n1 * y * y + 0.9375;
		}
		const y = x - 2.625 / d1;
		return n1 * y * y + 0.984375;
	};

	/** Courbe « In » d'un style, x entre 0 et 1. */
	const entree = (style: string, x: number): number => {
		if (style === "Sine") return 1 - L.cos((x * L.pi) / 2);
		if (style === "Quad") return x * x;
		if (style === "Cubic") return x * x * x;
		if (style === "Quart") return x * x * x * x;
		if (style === "Quint") return x * x * x * x * x;
		if (style === "Exponential") return x <= 0 ? 0 : L.pow(2, 10 * x - 10);
		if (style === "Circular") return 1 - L.sqrt(L.abs(1 - x * x));
		if (style === "Back") return C3 * x * x * x - C1 * x * x;
		if (style === "Bounce") return 1 - rebondSortie(1 - x);
		if (style === "Elastic") {
			if (x <= 0) return 0;
			if (x >= 1) return 1;
			return -L.pow(2, 10 * x - 10) * L.sin(((x - 1 - PERIODE_ELASTIQUE / 4) * 2 * L.pi) / PERIODE_ELASTIQUE);
		}
		return x;
	};

	/** Ressort amorti (solution exacte) : avancement de 0 à 1 après `s` secondes. */
	const ressort = (freq: number, amort: number, s: number): number => {
		const w = 2 * L.pi * freq;
		const z = amort;
		if (z < 1) {
			const a = w * L.sqrt(1 - z * z);
			return 1 - L.exp(-z * w * s) * (L.cos(a * s) + ((z * w) / a) * L.sin(a * s));
		}
		if (z === 1) return 1 - (1 + w * s) * L.exp(-w * s);
		const r = w * L.sqrt(z * z - 1);
		const z1 = -z * w + r;
		const z2 = -z * w - r;
		const c1 = -z2 / (z1 - z2);
		return 1 - (c1 * L.exp(z1 * s) + (1 - c1) * L.exp(z2 * s));
	};

	/** Avancement 0..1 d'un segment : `x` = part du segment, `s` = secondes écoulées dans le segment. */
	const courbe = (e: Ease, x: number, s: number): number => {
		if (e.style === "Ressort") return ressort(e.freq, e.amort, s);
		if (e.style === "Constant") return x >= 1 ? 1 : 0;
		if (e.style === "Linear") return x;
		if (e.direction === "In") return entree(e.style, x);
		if (e.direction === "Out") return 1 - entree(e.style, 1 - x);
		return x < 0.5 ? entree(e.style, 2 * x) / 2 : 1 - entree(e.style, 2 - 2 * x) / 2;
	};

	// ---------- Lecture et vérification du JSON ----------

	// v === v écarte NaN (roblox-ts n'a pas Number.isNaN).
	// biome-ignore lint/suspicious/noSelfCompare: test de NaN
	const nombreOu = (v: unknown, d: number): number => (L.estNombre(v) && v === v ? v : d);

	/** « Quad.Out », « Bounce » (= Out), « Linear », « Constant » ou ["Ressort", fréquence, amortissement]. */
	const lireEase = (v: unknown, erreurs: string[], ou: string): Ease => {
		if (v === undefined) return DEFAUT;
		if (L.estTableau(v)) {
			if (L.taille(v) >= 1 && v[0] === "Ressort") {
				const freq = nombreOu(v[1], 4);
				const amort = nombreOu(v[2], 0.5);
				if (freq <= 0 || amort <= 0) erreurs.push(ou + ' : ressort ["Ressort", fréquence > 0, amortissement > 0].');
				return { style: "Ressort", direction: "Out", freq: freq > 0 ? freq : 4, amort: amort > 0 ? amort : 0.5 };
			}
			erreurs.push(ou + ' : courbe inconnue (tableau) ; seul ["Ressort", fréquence, amortissement] est un tableau.');
			return DEFAUT;
		}
		if (!L.estTexte(v)) {
			erreurs.push(ou + " : la courbe doit être un texte comme « Quad.Out ».");
			return DEFAUT;
		}
		if (v === "Linear") return LINEAIRE;
		if (v === "Constant") return { style: "Constant", direction: "Out", freq: 0, amort: 1 };
		for (const s of STYLES_EASE) {
			if (v === s) return { style: s, direction: "Out", freq: 0, amort: 1 };
			for (const d of DIRECTIONS_EASE) if (v === s + "." + d) return { style: s, direction: d, freq: 0, amort: 1 };
		}
		erreurs.push(ou + " : courbe « " + v + " » inconnue (ex. Linear, Sine.InOut, Quad.Out, Back.Out, Bounce.Out, Elastic.Out, Constant).");
		return DEFAUT;
	};

	/** Nombre, tableau de nombres ou tableau de tableaux (UDim2 [[0,10],[0.5,0]]) → nombres à plat. */
	const aPlat = (v: unknown): number[] | undefined => {
		if (L.estNombre(v)) return [v];
		if (!L.estTableau(v)) return undefined;
		const sortie: number[] = [];
		for (const x of v) {
			if (L.estNombre(x)) sortie.push(x);
			else if (L.estTableau(x)) {
				for (const y of x) {
					if (!L.estNombre(y)) return undefined;
					sortie.push(y);
				}
			} else return undefined;
		}
		return sortie;
	};

	const lirePiste = (o: unknown, ou: string, erreurs: string[]): Piste | undefined => {
		if (!L.estObjet(o)) {
			erreurs.push(ou + " : une piste est un objet { cible, prop, cles }.");
			return undefined;
		}
		const cible = L.estTexte(o.cible) ? o.cible : ".";
		const prop = o.prop;
		if (!L.estTexte(prop) || prop === "") {
			erreurs.push(ou + " : « prop » manque (ex. « Rotation », « UIScale.Scale », « UIGradient.Offset »).");
			return undefined;
		}
		const lieu = ou + " (" + prop + ")";
		if (!L.estTableau(o.cles) || L.taille(o.cles) < 2) {
			erreurs.push(lieu + " : « cles » doit avoir au moins 2 clés [temps, valeur].");
			return undefined;
		}
		const cles: Cle[] = [];
		let taille = -1;
		let avant = -1;
		for (const c of o.cles) {
			if (!L.estTableau(c) || L.taille(c) < 2 || !L.estNombre(c[0])) {
				erreurs.push(lieu + " : chaque clé est [temps, valeur] ou [temps, valeur, courbe].");
				return undefined;
			}
			const t = c[0];
			if (t < 0 || t < avant) {
				erreurs.push(lieu + " : les temps des clés doivent être positifs et croissants.");
				return undefined;
			}
			avant = t;
			const v = aPlat(c[1]);
			const n = v ? L.taille(v) : 0;
			if (taille === -1) taille = n;
			else if (n !== taille) {
				erreurs.push(lieu + " : toutes les clés doivent avoir le même genre de valeur (même nombre de composantes).");
				return undefined;
			}
			if (!v && !L.estTexte(c[1]) && !L.estBooleen(c[1])) {
				erreurs.push(lieu + " : valeur non reconnue (nombre, tableau de nombres, texte ou booléen).");
				return undefined;
			}
			cles.push({ t, v, brut: c[1], ease: lireEase(c[2], erreurs, lieu) });
		}
		const format = L.estTexte(o.format) ? o.format : "entier";
		if (prop === "Compteur") {
			let connu = false;
			for (const f of FORMATS) if (f === format) connu = true;
			if (!connu) erreurs.push(lieu + " : format « " + format + " » inconnu (entier, milliers, court).");
			if (taille !== 1) erreurs.push(lieu + " : un compteur anime un seul nombre.");
		}
		const decalage = nombreOu(o.decalage, 0);
		return {
			cible,
			prop,
			cles,
			ajout: o.ajout === true,
			decalage: decalage > 0 ? decalage : 0,
			parLettre: o.parLettre === true,
			format,
			prefixe: L.estTexte(o.prefixe) ? o.prefixe : "",
			suffixe: L.estTexte(o.suffixe) ? o.suffixe : "",
		};
	};

	/** Lit et vérifie les clips d'un attribut LupoClips (déjà décodé du JSON). */
	const compiler = (json: unknown, ou: string): { clips: Clip[]; erreurs: string[] } => {
		const erreurs: string[] = [];
		const clips: Clip[] = [];
		let liste: unknown = json;
		if (L.estObjet(json)) liste = L.estTableau(json.clips) ? json.clips : [json];
		if (!L.estTableau(liste)) {
			erreurs.push(ou + " : LupoClips doit être une liste de clips.");
			return { clips, erreurs };
		}
		let i = 0;
		for (const o of liste) {
			i += 1;
			const lieu = ou + " clip " + L.enTexte(i);
			if (!L.estObjet(o)) {
				erreurs.push(lieu + " : un clip est un objet { quand, pistes }.");
				continue;
			}
			const quand = L.estTexte(o.quand) ? o.quand : "ouverture";
			let connu = false;
			for (const q of QUAND) if (q === quand) connu = true;
			if (!connu) erreurs.push(lieu + " : « quand » = ouverture, boucle, survol ou clic (pas « " + quand + " »).");
			const pistes: Piste[] = [];
			if (!L.estTableau(o.pistes) || L.taille(o.pistes) === 0) erreurs.push(lieu + " : « pistes » manque.");
			else {
				let j = 0;
				for (const p of o.pistes) {
					j += 1;
					const lu = lirePiste(p, lieu + " piste " + L.enTexte(j), erreurs);
					if (lu) pistes.push(lu);
				}
			}
			let duree = 0;
			for (const p of pistes) {
				const der = p.cles[L.taille(p.cles) - 1].t;
				if (der > duree) duree = der;
			}
			const repete = L.floor(nombreOu(o.repete, quand === "boucle" ? -1 : 0));
			clips.push({
				nom: L.estTexte(o.nom) ? o.nom : "clip " + L.enTexte(i),
				quand,
				delai: nombreOu(o.delai, 0) > 0 ? nombreOu(o.delai, 0) : 0,
				repete: repete < 0 ? -1 : repete,
				allerRetour: o.allerRetour === true,
				pause: nombreOu(o.pause, 0) > 0 ? nombreOu(o.pause, 0) : 0,
				duree,
				pistes,
			});
		}
		return { clips, erreurs };
	};

	// ---------- Temps ----------

	/** Temps dans le cycle (0..durée) au temps `t` depuis le départ du clip ; tient compte du délai, des répétitions, de l'aller-retour. */
	const tempsCycle = (c: Clip, t: number): number => {
		const tc = t - c.delai;
		if (tc <= 0 || c.duree <= 0) return 0;
		const cycle = c.duree + c.pause;
		let n = L.floor(tc / cycle);
		let u = tc - n * cycle;
		if (c.repete >= 0 && n > c.repete) {
			n = c.repete;
			u = c.duree;
		}
		if (u > c.duree) u = c.duree;
		if (c.allerRetour && n - 2 * L.floor(n / 2) === 1) u = c.duree - u;
		return u;
	};

	/** Durée totale (délai compris, décalage des cibles compris) ; -1 = sans fin. */
	const dureeTotale = (c: Clip, nbCibles: number): number => {
		if (c.repete < 0) return -1;
		let decalage = 0;
		for (const p of c.pistes) {
			const d = p.decalage * (nbCibles > 1 ? nbCibles - 1 : 0);
			if (d > decalage) decalage = d;
		}
		return c.delai + (c.repete + 1) * c.duree + c.repete * c.pause + decalage;
	};

	// ---------- Valeurs ----------

	const formaterCompteur = (v: number, format: string): string => {
		const n = L.floor(v + 1e-9);
		const signe = n < 0 ? "-" : "";
		const a = n < 0 ? -n : n;
		if (format === "court" && a >= 1000) {
			const unites = ["K", "M", "B", "T"];
			let x = a / 1000;
			let i = 0;
			while (x >= 1000 && i < 3) {
				x /= 1000;
				i += 1;
			}
			const dixiemes = L.floor(x * 10 + 1e-9);
			const entier = L.floor(dixiemes / 10);
			const reste = dixiemes - entier * 10;
			return signe + L.enTexte(entier) + (reste > 0 && entier < 100 ? "." + L.enTexte(reste) : "") + unites[i];
		}
		if (format === "milliers" || format === "court") {
			let texte = "";
			let x = a;
			while (x >= 1000) {
				const g = x - L.floor(x / 1000) * 1000;
				x = L.floor(x / 1000);
				texte = "," + (g < 10 ? "00" : g < 100 ? "0" : "") + L.enTexte(g) + texte;
			}
			return signe + L.enTexte(x) + texte;
		}
		return signe + L.enTexte(a);
	};

	/** Valeur d'une piste au temps `u` du cycle. */
	const valeurA = (p: Piste, u: number): ValeurProp => {
		const cles = p.cles;
		const n = L.taille(cles);
		let i = 0;
		while (i < n - 1 && cles[i + 1].t <= u) i += 1;
		const a = cles[i];
		let nombres = a.v;
		let brut = a.brut;
		if (i < n - 1 && u > a.t) {
			const b = cles[i + 1];
			const duree = b.t - a.t;
			const x = duree > 0 ? (u - a.t) / duree : 1;
			const k = courbe(b.ease, x, u - a.t);
			if (a.v && b.v) {
				const sortie: number[] = [];
				for (let j = 0; j < L.taille(a.v); j++) sortie.push(a.v[j] + (b.v[j] - a.v[j]) * k);
				nombres = sortie;
			} else if (x >= 1) brut = b.brut;
		}
		if (p.prop === "Compteur" && nombres)
			return { prop: "Text", nombres: undefined, brut: p.prefixe + formaterCompteur(nombres[0], p.format) + p.suffixe, ajout: false };
		if (p.prop === "MaxVisibleGraphemes" && nombres) return { prop: p.prop, nombres: [L.floor(nombres[0] + 1e-9)], brut, ajout: p.ajout };
		return { prop: p.prop, nombres, brut, ajout: p.ajout };
	};

	/** Valeur d'une piste pour la cible n° `index` (décalage en cascade), `t` = secondes depuis le départ du clip. */
	const valeurPiste = (c: Clip, p: Piste, t: number, index: number): ValeurProp => valeurA(p, tempsCycle(c, t - p.decalage * index));

	// ---------- Lecture (déclencheurs) ----------

	const nouvelleLecture = (): Lecture => ({ t: 0, sens: 1, actif: false });

	/** Événement reçu par un clip : « montre » (objet visible), « entre » / « sort » (survol), « clic ». */
	const evenement = (c: Clip, l: Lecture, ev: string) => {
		if (ev === "montre" && (c.quand === "ouverture" || c.quand === "boucle")) {
			l.t = 0;
			l.sens = 1;
			l.actif = true;
		} else if (ev === "entre" && c.quand === "survol") {
			l.sens = 1;
			l.actif = true;
		} else if (ev === "sort" && c.quand === "survol") {
			l.sens = -1;
			l.actif = true;
		} else if (ev === "clic" && c.quand === "clic") {
			l.t = 0;
			l.sens = 1;
			l.actif = true;
		}
	};

	/** Avance une lecture de `dt` secondes ; renvoie true si elle a bougé (il faut reposer les valeurs). */
	const avancer = (c: Clip, l: Lecture, dt: number, nbCibles: number): boolean => {
		if (!l.actif) return false;
		const fin = dureeTotale(c, nbCibles);
		l.t += dt * l.sens;
		if (l.sens < 0 && l.t <= 0) {
			l.t = 0;
			l.actif = false;
		} else if (l.sens > 0 && fin >= 0 && l.t >= fin) {
			l.t = fin;
			l.actif = false;
		} else if (l.sens < 0 && fin >= 0 && l.t > fin) l.t = fin;
		return true;
	};

	return { compiler, courbe, lireEase, tempsCycle, dureeTotale, valeurA, valeurPiste, formaterCompteur, nouvelleLecture, evenement, avancer };
}

export type MoteurAnim = ReturnType<typeof creerMoteur>;

// Côté jeu du moteur d'animation : lit les attributs « LupoClips » d'un écran et joue les clips sur les vraies instances.
// Ce fichier est collé APRÈS src/shared/moteurAnim.ts par generer.mjs (l'import ci-dessous est retiré à ce moment-là).

const RunService = game.GetService("RunService");
const HttpService = game.GetService("HttpService");
const TextService = game.GetService("TextService");

const estTableauLua = (v: unknown): v is unknown[] => {
	if (!typeIs(v, "table")) return false;
	if ((v as unknown[])[0] !== undefined) return true;
	for (const [_] of pairs(v as object)) return false;
	return true;
};

const LUA: LibMaths = {
	sin: math.sin,
	cos: math.cos,
	sqrt: math.sqrt,
	exp: math.exp,
	pow: (a, b) => a ** b,
	floor: math.floor,
	abs: math.abs,
	pi: math.pi,
	estNombre: (v): v is number => typeIs(v, "number"),
	estTexte: (v): v is string => typeIs(v, "string"),
	estBooleen: (v): v is boolean => typeIs(v, "boolean"),
	estTableau: estTableauLua,
	estObjet: (v): v is Record<string, unknown> => typeIs(v, "table") && !estTableauLua(v),
	taille: (t) => t.size(),
	enTexte: (n) => tostring(n),
};

const MOTEUR = creerMoteur(LUA);

interface ClipBranche {
	clip: Clip;
	lecture: Lecture;
	demarre: boolean;
	/** Cibles de chaque piste (même ordre que clip.pistes). */
	cibles: Instance[][];
	nbCibles: number;
	porteur: Instance;
}

type Proprietes = Record<string, unknown>;

/** Cibles d'une piste : « . » = l'objet lui-même, « A/B », « Boutons/* » = tous les objets d'interface de Boutons. */
function trouverCibles(porteur: Instance, chemin: string): Instance[] {
	let courants: Instance[] = [porteur];
	for (const morceau of chemin.split("/")) {
		if (morceau === "" || morceau === ".") continue;
		const suivants: Instance[] = [];
		for (const c of courants) {
			if (morceau === "*") {
				const enfants = c.GetChildren().filter((e) => e.IsA("GuiObject"));
				enfants.sort((a, b) => {
					const la = (a as GuiObject).LayoutOrder;
					const lb = (b as GuiObject).LayoutOrder;
					return la !== lb ? la < lb : a.Name < b.Name;
				});
				for (const e of enfants) suivants.push(e);
			} else {
				const e = c.FindFirstChild(morceau);
				if (e) suivants.push(e);
			}
		}
		courants = suivants;
	}
	return courants;
}

/** UIStroke en mode Contextual (contour des lettres). */
const contourDuTexte = (e: Instance): e is UIStroke => e.IsA("UIStroke") && e.ApplyStrokeMode === Enum.ApplyStrokeMode.Contextual;

/**
 * Pistes parLettre : découpe le texte en une étiquette par lettre (même police, taille, couleurs), placée au début mesuré
 * du texte (TextService : crénage gardé) selon l'alignement ; contour et dégradé recopiés ; le texte d'origine est caché.
 * Même calcul que l'aperçu de Lupo (animEcran.ts). Une seule fois par texte.
 */
function decouperLettres(t: Instance, ou: string): Instance[] {
	if (!t.IsA("TextLabel") && !t.IsA("TextButton")) {
		warn(`AnimLupo : ${ou} : parLettre demande un TextLabel ou un TextButton.`);
		return [];
	}
	const deja: Instance[] = [];
	for (const c of t.GetChildren()) if (typeIs(c.GetAttribute("LupoLettre"), "number")) deja.push(c);
	if (deja.size() > 0) {
		deja.sort((a, b) => (a.GetAttribute("LupoLettre") as number) < (b.GetAttribute("LupoLettre") as number));
		return deja;
	}
	if (t.TextScaled) {
		warn(`AnimLupo : ${ou} : « ${t.Name} » a TextScaled ; mets une taille fixe (TextSize) pour animer lettre par lettre.`);
		return [];
	}
	const lettres: string[] = [];
	for (const [a, b] of utf8.graphemes(t.Text)) lettres.push(t.Text.sub(a, b));
	if (lettres.size() === 0) return [];
	// Texte d'origine caché tout de suite (la mesure peut prendre quelques images) : pas de flash du texte entier.
	const transparence = t.TextTransparency;
	t.TextTransparency = 1;
	// Écran tout juste créé : pas encore mis en page (TextBounds = 0) → une image plus tard.
	if (t.TextBounds.X <= 0) RunService.RenderStepped.Wait();
	const largeurReelle = t.TextBounds.X;
	const recopies = t.GetChildren().filter((e) => contourDuTexte(e) || e.IsA("UIGradient"));
	for (const e of t.GetChildren()) if (contourDuTexte(e)) e.Enabled = false;
	const params = new Instance("GetTextBoundsParams");
	params.Font = t.FontFace;
	params.Size = t.TextSize;
	params.Width = 100000;
	const debuts: number[] = [];
	let debut = "";
	for (const g of lettres) {
		debut += g;
		params.Text = debut;
		const [ok, taille] = pcall(() => TextService.GetTextBoundsAsync(params));
		debuts.push(ok ? taille.X : 0);
	}
	// Calé sur la largeur que Roblox dessine vraiment (TextBounds), un peu différente de la mesure de TextService.
	const mesuree = debuts[debuts.size() - 1];
	const k = largeurReelle > 0 && mesuree > 0 ? largeurReelle / mesuree : 1;
	for (let i = 0; i < debuts.size(); i++) debuts[i] *= k;
	const largeur = debuts[debuts.size() - 1];
	const hauteur = t.TextSize * t.LineHeight;
	const ax = t.TextXAlignment === Enum.TextXAlignment.Left ? 0 : t.TextXAlignment === Enum.TextXAlignment.Right ? 1 : 0.5;
	const ay = t.TextYAlignment === Enum.TextYAlignment.Top ? 0 : t.TextYAlignment === Enum.TextYAlignment.Bottom ? 1 : 0.5;
	const sortie: Instance[] = [];
	lettres.forEach((g, i) => {
		const avant = i > 0 ? debuts[i - 1] : 0;
		const l = new Instance("TextLabel");
		l.Name = `LupoLettre${i + 1}`;
		l.Text = g;
		l.FontFace = t.FontFace;
		l.TextSize = t.TextSize;
		l.LineHeight = t.LineHeight;
		l.TextColor3 = t.TextColor3;
		l.TextTransparency = transparence;
		l.TextStrokeColor3 = t.TextStrokeColor3;
		l.TextStrokeTransparency = t.TextStrokeTransparency;
		l.ZIndex = t.ZIndex;
		l.BackgroundTransparency = 1;
		l.Position = new UDim2(ax, avant - ax * largeur, ay, -ay * hauteur);
		l.Size = UDim2.fromOffset(debuts[i] - avant, hauteur);
		for (const e of recopies) e.Clone().Parent = l;
		l.SetAttribute("LupoLettre", i + 1);
		l.Parent = t;
		sortie.push(l);
	});
	for (const l of sortie) for (const e of l.GetChildren()) if (contourDuTexte(e)) e.Enabled = true;
	return sortie;
}

/** Objet qui porte la propriété : « UIScale.Scale » → l'UIScale de la cible (créé s'il manque), sinon la cible. */
function porteurPropriete(cible: Instance, prop: string): [Instance | undefined, string] {
	const morceaux = prop.split(".");
	if (morceaux.size() < 2) return [cible, prop];
	const classe = morceaux[0];
	let sous = cible.FindFirstChildWhichIsA(classe as keyof Instances);
	if (!sous && classe === "UIScale") {
		sous = new Instance("UIScale");
		sous.Parent = cible;
	}
	return [sous, morceaux[1]];
}

const lire = (o: Instance, champ: string): unknown => {
	const [ok, v] = pcall(() => (o as unknown as Proprietes)[champ]);
	return ok ? v : undefined;
};

/** Valeur Roblox à partir des nombres du moteur, du même type que la valeur d'origine (`base`). */
function convertir(base: unknown, v: ValeurProp, courant: unknown): unknown {
	const n = v.nombres;
	if (!n) return v.brut;
	const ref = v.ajout ? courant : undefined;
	const t = typeOf(base);
	if (t === "number") return (ref !== undefined ? (ref as number) : 0) + n[0];
	if (t === "UDim2" && n.size() >= 4) {
		const r = ref as UDim2 | undefined;
		return r
			? new UDim2(r.X.Scale + n[0], r.X.Offset + n[1], r.Y.Scale + n[2], r.Y.Offset + n[3])
			: new UDim2(n[0], n[1], n[2], n[3]);
	}
	if (t === "UDim" && n.size() >= 2) {
		const r = ref as UDim | undefined;
		return r ? new UDim(r.Scale + n[0], r.Offset + n[1]) : new UDim(n[0], n[1]);
	}
	if (t === "Vector2" && n.size() >= 2) {
		const r = ref as Vector2 | undefined;
		return r ? new Vector2(r.X + n[0], r.Y + n[1]) : new Vector2(n[0], n[1]);
	}
	if (t === "Color3" && n.size() >= 3) {
		const k = n[0] > 1 || n[1] > 1 || n[2] > 1 ? 255 : 1;
		const r = ref as Color3 | undefined;
		const c = (i: number, x: number) => math.clamp((r ? x : 0) + n[i] / k, 0, 1);
		return r ? new Color3(c(0, r.R), c(1, r.G), c(2, r.B)) : new Color3(c(0, 0), c(1, 0), c(2, 0));
	}
	return undefined;
}

/**
 * Branche toutes les animations LupoClips d'un écran (déjà dans PlayerGui). Côté CLIENT seulement.
 * Renvoie une fonction qui arrête tout. Les erreurs de format sont affichées une fois dans la sortie (warn).
 */
export function brancherAnimations(ecran: Instance): () => void {
	const branches: ClipBranche[] = [];
	const bases = new Map<Instance, Map<string, unknown>>();
	const connexions: RBXScriptConnection[] = [];

	const baseDe = (o: Instance, champ: string): unknown => {
		let m = bases.get(o);
		if (!m) {
			m = new Map();
			bases.set(o, m);
		}
		if (!m.has(champ)) m.set(champ, lire(o, champ));
		return m.get(champ);
	};

	/** Recalcule toutes les valeurs (clips démarrés), additionne les « ajout », pose chaque propriété une fois. */
	const appliquer = () => {
		const valeurs = new Map<Instance, Map<string, unknown>>();
		for (const b of branches) {
			if (!b.demarre) continue;
			b.clip.pistes.forEach((p, i) => {
				b.cibles[i].forEach((cible, index) => {
					const v = MOTEUR.valeurPiste(b.clip, p, b.lecture.t, index);
					const [objet, champ] = porteurPropriete(cible, v.prop);
					if (!objet) return;
					const base = baseDe(objet, champ);
					let m = valeurs.get(objet);
					if (!m) {
						m = new Map();
						valeurs.set(objet, m);
					}
					const courant = m.has(champ) ? m.get(champ) : base;
					const x = convertir(base, v, courant);
					if (x !== undefined) m.set(champ, x);
				});
			});
		}
		for (const [objet, m] of valeurs)
			for (const [champ, x] of m) pcall(() => ((objet as unknown as Proprietes)[champ] = x));
	};

	const evenement = (porteur: Instance, ev: string) => {
		let change = false;
		for (const b of branches) {
			if (b.cibles.size() === 0 || b.porteur !== porteur) continue;
			const avant = b.lecture.actif;
			MOTEUR.evenement(b.clip, b.lecture, ev);
			if (b.lecture.actif && !avant) b.demarre = true;
			if (b.lecture.actif) change = true;
		}
		if (change) appliquer();
	};

	const brancher = (porteur: Instance) => {
		const texte = porteur.GetAttribute("LupoClips");
		if (!typeIs(texte, "string")) return;
		const [ok, json] = pcall(() => HttpService.JSONDecode(texte));
		if (!ok) {
			warn(`AnimLupo : LupoClips de ${porteur.GetFullName()} n'est pas un JSON valide.`);
			return;
		}
		const lu = MOTEUR.compiler(json, porteur.GetFullName());
		for (const e of lu.erreurs) warn(`AnimLupo : ${e}`);
		for (const clip of lu.clips) {
			const cibles = clip.pistes.map((p) => {
				const c = trouverCibles(porteur, p.cible);
				if (!p.parLettre) return c;
				const lettres: Instance[] = [];
				for (const t of c) for (const l of decouperLettres(t, `${porteur.GetFullName()} (${p.prop})`)) lettres.push(l);
				return lettres;
			});
			let nb = 0;
			for (const c of cibles) if (c.size() > nb) nb = c.size();
			branches.push({ clip, lecture: MOTEUR.nouvelleLecture(), demarre: false, cibles, nbCibles: nb, porteur });
		}
		if (porteur.IsA("GuiObject")) {
			connexions.push(porteur.MouseEnter.Connect(() => evenement(porteur, "entre")));
			connexions.push(porteur.MouseLeave.Connect(() => evenement(porteur, "sort")));
			connexions.push(
				porteur.GetPropertyChangedSignal("Visible").Connect(() => {
					if (porteur.Visible) evenement(porteur, "montre");
				}),
			);
		}
		if (porteur.IsA("LayerCollector"))
			connexions.push(
				porteur.GetPropertyChangedSignal("Enabled").Connect(() => {
					if (porteur.Enabled) evenement(porteur, "montre");
				}),
			);
		if (porteur.IsA("GuiButton")) connexions.push(porteur.Activated.Connect(() => evenement(porteur, "clic")));
		evenement(porteur, "montre");
	};

	if (ecran.GetAttribute("LupoClips") !== undefined) brancher(ecran);
	for (const o of ecran.GetDescendants()) if (o.GetAttribute("LupoClips") !== undefined) brancher(o);

	connexions.push(
		RunService.RenderStepped.Connect((dt) => {
			let bouge = false;
			for (const b of branches) if (MOTEUR.avancer(b.clip, b.lecture, dt, b.nbCibles)) bouge = true;
			if (bouge) appliquer();
		}),
	);

	return () => {
		for (const c of connexions) c.Disconnect();
	};
}
