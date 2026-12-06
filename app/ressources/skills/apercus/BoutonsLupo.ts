// BoutonsLupo : joue dans le jeu ce que l'aperçu interactif de Lupo montre, d'après les attributs des boutons :
//   LupoSon       nom d'une action de listeSons.json (« Clic ») ou id Roblox (« rbxassetid://123 »)
//   LupoVolume    volume d'un son donné par id (0,5 par défaut)
//   LupoAnim      animation au clic : enfonce | rebond | grossit | tremble
//   LupoAnimDuree durée en secondes (défaut selon l'animation) ; LupoAnimForce : 1 = normal
//   LupoSurvol    animation au survol : grossit | eclaircit
//   LupoOuvre     cadre à montrer (nom ou chemin « Menu/Boutique ») ; LupoFerme : cadre à cacher (« parent » = la fenêtre du bouton, posée directement dans l'écran)
//   LupoEtat      posé par le code du jeu : « desactive » (gris, ne réagit plus) ou « selectionne » ; absent = normal
// États dessinés (éditeur d'images de Lupo) : les enfants du bouton qui ont l'attribut LupoEtatVisuel (survol, appuye,
// desactive, selectionne) sont cachés ; le bon est montré À LA PLACE du reste du bouton. Ordre : désactivé > appuyé >
// survol > sélectionné ; un état sans calque passe au suivant. Désactiver : bouton.SetAttribute("LupoEtat", "desactive")
// (ou bouton.Interactable = false, qui bloque aussi les clics du jeu).
// Les formules sont exactement celles de l'aperçu (interactionsEcran.ts de Lupo). Côté CLIENT seulement.
//
// Utilisation (LocalScript) :
//   import { brancherBoutons } from "shared/BoutonsLupo";
//   import { jouerSon } from "shared/sons"; // si le projet a l'onglet Sons
//   brancherBoutons(ecran, (nom) => jouerSon(nom));
// La vraie action d'un bouton (acheter…) se branche à part, sur son Activated.
import { RunService, SoundService, UserInputService } from "@rbxts/services";

const DUREES: Record<string, number> = { enfonce: 0.15, rebond: 0.45, grossit: 0.2, tremble: 0.3 };
const DUREE_SURVOL = 0.12;

function nombre(o: Instance, nom: string, defaut: number, min: number, max: number): number {
	const v = o.GetAttribute(nom);
	return typeIs(v, "number") ? math.clamp(v, min, max) : defaut;
}
function texte(o: Instance, nom: string): string | undefined {
	const v = o.GetAttribute(nom);
	return typeIs(v, "string") && v !== "" ? v : undefined;
}

const sortieDouce = (x: number) => 1 - (1 - x) * (1 - x);

/** Échelle et décalage d'une animation de clic au temps t (secondes) ; undefined = finie. */
function effetClic(anim: string, t: number, duree: number, f: number): [number, number] | undefined {
	if (t >= duree) return undefined;
	const x = math.max(0, t / duree);
	if (anim === "enfonce") return [1 - 0.08 * f * (x < 0.35 ? sortieDouce(x / 0.35) : 1 - sortieDouce((x - 0.35) / 0.65)), 0];
	if (anim === "rebond") return [1 - 0.12 * f * math.cos(x * math.pi * 3) * (1 - x), 0];
	if (anim === "grossit") return [1 + 0.12 * f * math.sin(x * math.pi), 0];
	if (anim === "tremble") return [1, 6 * f * math.sin(x * math.pi * 8) * (1 - x)];
	return undefined;
}

function montrer(o: Instance, visible: boolean) {
	if (o.IsA("GuiObject")) o.Visible = visible;
	else if (o.IsA("LayerCollector")) o.Enabled = visible;
}

/** Cadre visé par LupoOuvre / LupoFerme. */
function trouver(racine: Instance, cible: string, bouton: Instance): Instance | undefined {
	if (cible.lower() === "parent") {
		// « parent » = la fenêtre du bouton : son ancêtre posé directement dans l'écran (pas le bandeau du titre).
		let x = bouton.Parent;
		while (x) {
			if (x.IsA("LayerCollector")) return x;
			if (x.IsA("GuiObject") && (!x.Parent || x.Parent.IsA("LayerCollector") || x.Parent.IsA("Folder"))) return x;
			x = x.Parent;
		}
		return undefined;
	}
	const morceaux: string[] = [];
	for (const [m] of cible.gmatch("[^/%.]+")) morceaux.push(m as string);
	const dernier = morceaux[morceaux.size() - 1];
	let premier: Instance | undefined;
	for (const o of racine.GetDescendants()) {
		if (o.Name !== dernier || o === bouton) continue;
		premier = premier ?? o;
		let x: Instance | undefined = o;
		let ok = true;
		for (let i = morceaux.size() - 1; i >= 0; i--) {
			if (!x || x.Name !== morceaux[i]) {
				ok = false;
				break;
			}
			x = x.Parent;
		}
		if (ok) return o;
	}
	return premier;
}

const sons = new Map<string, Sound>();
function jouerId(id: string, volume: number) {
	let s = sons.get(id);
	if (!s) {
		s = new Instance("Sound");
		s.SoundId = `rbxassetid://${id}`;
		s.Parent = SoundService;
		sons.set(id, s);
	}
	s.Volume = volume;
	SoundService.PlayLocalSound(s);
}

/** États dessinés : montre le bon calque d'état à la place du reste du bouton. Renvoie « désactivé ? ». */
function brancherEtats(bouton: GuiButton): () => boolean {
	const desactive = () => !bouton.Interactable || (texte(bouton, "LupoEtat") ?? "").lower() === "desactive";
	const etats = new Map<string, GuiObject>();
	for (const c of bouton.GetChildren()) {
		const v = c.GetAttribute("LupoEtatVisuel");
		if (c.IsA("GuiObject") && typeIs(v, "string") && !etats.has(v.lower())) etats.set(v.lower(), c);
	}
	if (etats.size() === 0) return desactive;
	const estEtat = (c: Instance) => typeIs(c.GetAttribute("LupoEtatVisuel"), "string");
	let survole = false;
	let appuye = false;
	let montre: GuiObject | undefined;
	let caches: GuiObject[] = [];

	const maj = () => {
		const ordre: string[] = [];
		if (desactive()) ordre.push("desactive");
		else {
			if (appuye) ordre.push("appuye", "survol");
			else if (survole) ordre.push("survol");
			if ((texte(bouton, "LupoEtat") ?? "").lower() === "selectionne") ordre.push("selectionne");
		}
		let cible: GuiObject | undefined;
		for (const e of ordre) {
			cible = etats.get(e);
			if (cible) break;
		}
		if (cible === montre) return;
		if (montre) montre.Visible = false;
		for (const c of caches) c.Visible = true;
		caches = [];
		montre = cible;
		if (cible) {
			for (const c of bouton.GetChildren())
				if (c.IsA("GuiObject") && c.Visible && !estEtat(c)) {
					c.Visible = false;
					caches.push(c);
				}
			cible.Visible = true;
		}
	};
	bouton.MouseEnter.Connect(() => {
		survole = true;
		maj();
	});
	bouton.MouseLeave.Connect(() => {
		survole = false;
		appuye = false;
		maj();
	});
	bouton.MouseButton1Down.Connect(() => {
		appuye = true;
		maj();
	});
	UserInputService.InputEnded.Connect((i) => {
		if (appuye && (i.UserInputType === Enum.UserInputType.MouseButton1 || i.UserInputType === Enum.UserInputType.Touch)) {
			appuye = false;
			// Au doigt, pas de « quitter » : le survol s'arrête avec l'appui.
			if (i.UserInputType === Enum.UserInputType.Touch) survole = false;
			maj();
		}
	});
	bouton.GetAttributeChangedSignal("LupoEtat").Connect(maj);
	bouton.GetPropertyChangedSignal("Interactable").Connect(maj);
	maj();
	return desactive;
}

function brancher(bouton: GuiButton, racine: Instance, jouerAction?: (nom: string) => void) {
	const desactive = brancherEtats(bouton);
	let echelle = bouton.FindFirstChildOfClass("UIScale");
	const echelleBase = echelle ? echelle.Scale : 1;
	let positionBase = bouton.Position;
	let couleurBase = bouton.BackgroundColor3;
	let debutClic: number | undefined;
	let survol = { debut: 0, entre: false, depart: 0 };
	let boucle: RBXScriptConnection | undefined;

	const avancementSurvol = (maintenant: number) => {
		const p = math.min(1, (maintenant - survol.debut) / DUREE_SURVOL);
		return survol.entre ? survol.depart + (1 - survol.depart) * p : survol.depart * (1 - p);
	};

	const image = () => {
		const maintenant = os.clock();
		const force = nombre(bouton, "LupoAnimForce", 1, 0, 3);
		const anim = (texte(bouton, "LupoAnim") ?? "").lower();
		const duree = nombre(bouton, "LupoAnimDuree", DUREES[anim] ?? 0.2, 0.05, 3);
		const typeSurvol = (texte(bouton, "LupoSurvol") ?? "").lower();
		let s = 1;
		let dx = 0;
		let eclat = 0;
		let actif = false;
		const p = avancementSurvol(maintenant);
		if (typeSurvol === "grossit") s *= 1 + 0.05 * force * p;
		else if (typeSurvol === "eclaircit") eclat = 0.18 * force * p;
		if (maintenant - survol.debut < DUREE_SURVOL) actif = true;
		if (debutClic !== undefined) {
			const e = effetClic(anim, maintenant - debutClic, duree, force);
			if (e) {
				s *= e[0];
				dx = e[1];
				actif = true;
			} else debutClic = undefined;
		}
		if (s !== 1 && !echelle) {
			echelle = new Instance("UIScale");
			echelle.Parent = bouton;
		}
		if (echelle) echelle.Scale = echelleBase * s;
		// Position et couleur touchées seulement par les animations qui en ont besoin (le jeu peut les changer).
		if (anim === "tremble") bouton.Position = positionBase.add(UDim2.fromOffset(dx, 0));
		if (typeSurvol === "eclaircit") bouton.BackgroundColor3 = couleurBase.Lerp(new Color3(1, 1, 1), math.min(1, eclat));
		if (!actif && boucle) {
			boucle.Disconnect();
			boucle = undefined;
		}
	};
	const animer = () => {
		if (!boucle) boucle = RunService.RenderStepped.Connect(image);
	};
	const changerSurvol = (entre: boolean) => {
		const maintenant = os.clock();
		if (entre && avancementSurvol(maintenant) === 0) couleurBase = bouton.BackgroundColor3;
		survol = { debut: maintenant, entre, depart: avancementSurvol(maintenant) };
		animer();
	};

	bouton.MouseEnter.Connect(() => {
		if (!desactive()) changerSurvol(true);
	});
	bouton.MouseLeave.Connect(() => changerSurvol(false));
	bouton.Activated.Connect(() => {
		if (desactive()) return; // désactivé : ni animation, ni son, ni menu
		if (debutClic === undefined) positionBase = bouton.Position;
		debutClic = os.clock();
		animer();
		const son = texte(bouton, "LupoSon");
		if (son !== undefined) {
			const [id] = son.match("^rbxassetid://(%d+)$");
			const [chiffres] = son.match("^(%d+)$");
			const vraiId = (id ?? chiffres) as string | undefined;
			if (vraiId !== undefined) jouerId(vraiId, nombre(bouton, "LupoVolume", 0.5, 0, 10));
			else if (jouerAction) jouerAction(son);
		}
		const ferme = texte(bouton, "LupoFerme");
		const ouvre = texte(bouton, "LupoOuvre");
		if (ferme !== undefined) {
			const c = trouver(racine, ferme, bouton);
			if (c) montrer(c, false);
			else warn(`BoutonsLupo : « ${bouton.Name} » ne trouve pas « ${ferme} »`);
		}
		if (ouvre !== undefined) {
			const c = trouver(racine, ouvre, bouton);
			if (c) montrer(c, true);
			else warn(`BoutonsLupo : « ${bouton.Name} » ne trouve pas « ${ouvre} »`);
		}
	});
}

/** Branche tous les boutons de l'écran (ScreenGui déjà dans PlayerGui). `jouerAction` joue un son de listeSons.json par son nom. */
export function brancherBoutons(racine: Instance, jouerAction?: (nom: string) => void) {
	const liste = racine.GetDescendants();
	liste.push(racine);
	for (const o of liste) if (o.IsA("GuiButton")) brancher(o, racine, jouerAction);
}
