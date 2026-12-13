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
