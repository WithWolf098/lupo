//@system Sons/Effets sonores — les sons du jeu, réglés dans l'onglet Sons de Lupo

// Les sons viennent de `listeSons.json` (à côté de ce fichier), tenu par Lupo (onglet Sons : écoute, volume, vitesse,
// morceau gardé, plusieurs sons tirés au hasard…). Ne pas écrire d'id de son ailleurs dans le code.
//   jouerSon("OuvrirMenu")                    → son « 2D », entendu partout
//   jouerSon("Coup", { parent: piece })       → son dans un objet (3D, plus fort de près)
//   jouerSon("Coup", { volume: 0.5 })         → plus doux cette fois-ci (multiplie le volume réglé)
// Une action absente du fichier ne joue rien (avertissement dans la sortie) : ajoute-la dans l'onglet Sons.

const ReplicatedStorage = game.GetService("ReplicatedStorage");
const SoundService = game.GetService("SoundService");
const RunService = game.GetService("RunService");
const ContentProvider = game.GetService("ContentProvider");

interface VarianteSon {
	id: string;
	volume?: number;
	vitesse?: number;
	debut?: number;
	fin?: number;
	chance?: number;
}

interface ActionSon {
	variation?: number;
	limite?: number;
	groupeLimite?: string;
	sons: VarianteSon[];
}

export interface OptionsSon {
	/** Objet qui porte le son (BasePart, Attachment…) : son en 3D. Par défaut : SoundService (2D). */
	parent?: Instance;
	/** Multiplie le volume réglé dans Lupo. */
	volume?: number;
	/** Multiplie la vitesse réglée dans Lupo. */
	vitesse?: number;
}

let actions: Record<string, ActionSon> | undefined;

function lireActions(): Record<string, ActionSon> {
	if (actions) return actions;
	const module = ReplicatedStorage.FindFirstChild("TS")?.FindFirstChild("listeSons");
	if (module && module.IsA("ModuleScript")) {
		const [ok, contenu] = pcall(require, module);
		if (ok && typeIs(contenu, "table")) {
			actions = (contenu as { actions?: Record<string, ActionSon> }).actions ?? {};
			return actions;
		}
	}
	actions = {};
	return actions;
}

/** Groupe de tous les effets (côté joueur) : son volume suit le réglage « effets sonores » du joueur. */
let groupe: SoundGroup | undefined;
export function groupeEffets(): SoundGroup | undefined {
	if (!RunService.IsClient()) return undefined;
	if (groupe && groupe.Parent) return groupe;
	const g = SoundService.FindFirstChild("Effets");
	if (g && g.IsA("SoundGroup")) groupe = g;
	else {
		groupe = new Instance("SoundGroup");
		groupe.Name = "Effets";
		groupe.Parent = SoundService;
	}
	return groupe;
}

/** Volume de tous les effets pour ce joueur (0 à 1), ex. depuis un menu Réglages. */
export function reglerVolumeEffets(volume: number) {
	const g = groupeEffets();
	if (g) g.Volume = math.clamp(volume, 0, 1);
}

function tirer(sons: VarianteSon[]): VarianteSon {
	let total = 0;
	for (const v of sons) total += math.max(v.chance ?? 1, 0);
	if (total <= 0) return sons[0];
	let r = math.random() * total;
	for (const v of sons) {
		r -= math.max(v.chance ?? 1, 0);
		if (r <= 0) return v;
	}
	return sons[sons.size() - 1];
}

const derniers = new Map<string, number[]>();
const inconnues = new Set<string>();

/** Joue l'action `nom` de listeSons.json. Renvoie le Sound joué (ou undefined : action inconnue, vide ou limitée). */
export function jouerSon(nom: string, options?: OptionsSon): Sound | undefined {
	const a = lireActions()[nom];
	if (!a) {
		if (!inconnues.has(nom)) {
			inconnues.add(nom);
			warn(`[sons] action « ${nom} » absente de listeSons.json (ajoute-la dans l'onglet Sons de Lupo)`);
		}
		return undefined;
	}
	if (a.sons.size() === 0) return undefined;

	// Limite par seconde (partagée si groupeLimite)
	if (a.limite !== undefined && a.limite > 0) {
		const cle = a.groupeLimite ?? nom;
		const maintenant = os.clock();
		const liste = (derniers.get(cle) ?? []).filter((t) => maintenant - t < 1);
		if (liste.size() >= a.limite) return undefined;
		liste.push(maintenant);
		derniers.set(cle, liste);
	}

	const v = tirer(a.sons);
	const s = new Instance("Sound");
	s.Name = nom;
	s.SoundId = v.id;
	s.Volume = (v.volume ?? 0.5) * (options?.volume ?? 1);
	const variation = a.variation ?? 0;
	s.PlaybackSpeed = (v.vitesse ?? 1) * (options?.vitesse ?? 1) * (1 + (math.random() * 2 - 1) * variation);
	const debut = v.debut ?? 0;
	if (v.fin !== undefined && v.fin > debut) {
		s.PlaybackRegionsEnabled = true;
		s.PlaybackRegion = new NumberRange(debut, v.fin);
	} else if (debut > 0) {
		s.TimePosition = debut;
	}
	const g = groupeEffets();
	if (g) s.SoundGroup = g;
	s.Parent = options?.parent ?? SoundService;
	s.Play();
	s.Ended.Once(() => s.Destroy());
	task.delay(60, () => {
		if (s.Parent) s.Destroy();
	});
	return s;
}

/** Charge tous les sons à l'avance (côté joueur), pour que le premier clic ne soit pas muet. */
let precharges = false;
export function prechargerSons() {
	if (precharges || !RunService.IsClient()) return;
	precharges = true;
	const liste: Sound[] = [];
	for (const [, a] of pairs(lireActions())) {
		for (const v of a.sons) {
			const s = new Instance("Sound");
			s.SoundId = v.id;
			liste.push(s);
		}
	}
	task.spawn(() => {
		pcall(() => ContentProvider.PreloadAsync(liste));
		for (const s of liste) s.Destroy();
	});
}

if (RunService.IsClient()) prechargerSons();
