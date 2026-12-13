// Côté jeu du moteur d'animation : lit les attributs « LupoClips » d'un écran et joue les clips sur les vraies instances.
// Ce fichier est collé APRÈS src/shared/moteurAnim.ts par generer.mjs (l'import ci-dessous est retiré à ce moment-là).
import { type Clip, creerMoteur, type LibMaths, type Lecture, type ValeurProp } from "../src/shared/moteurAnim";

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
