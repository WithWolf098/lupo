//@system Interface/GameFeel — ressenti des actions côté joueur : secousse, recul et FOV de caméra, hit-stop, pop, flash

// Module CLIENT (src/client/GameFeel.ts). Rien ici ne touche au serveur ni aux règles du jeu : que du ressenti.
// La caméra : « appliquer la différence » — on retire le décalage de l'image précédente avant le script caméra
// de Roblox, puis on ajoute le nouveau après. Les secousses s'empilent sans se battre avec la caméra du jeu.

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

// ---------- Réglages ----------
const SECOUSSE_ANGLE_MAX = 7; // degrés, à trauma = 1
const SECOUSSE_DEPLACEMENT_MAX = 0.5; // studs, à trauma = 1
const SECOUSSE_VITESSE = 18; // vitesse du bruit (plus haut = tremblement plus nerveux)
const TRAUMA_PERTE_PAR_SECONDE = 1.1;

// ---------- Ressort (recul de caméra) ----------
class Ressort {
	position = 0;
	vitesse = 0;
	constructor(
		private raideur = 220,
		private amortissement = 22,
	) {}
	avancer(dt: number) {
		// Petits pas fixes : un grand pas (téléphone à 15 images/s) ferait osciller le ressort sans fin.
		let reste = math.min(dt, 0.25);
		while (reste > 0) {
			const pas = math.min(reste, 1 / 240);
			const force = -this.raideur * this.position - this.amortissement * this.vitesse;
			this.vitesse += force * pas;
			this.position += this.vitesse * pas;
			reste -= pas;
		}
	}
}

let trauma = 0;
const reculVertical = new Ressort();
const reculLateral = new Ressort();
let fovDecalage = 0;
let fovDebut = 0;
let fovDuree = 0;
let fovForce = 0;

let decalagePose = new CFrame();
let derniereCFrame: CFrame | undefined;
let fovPose = 0;
let dernierFov: number | undefined;
let branche = false;

function brancherCamera() {
	if (branche) return;
	branche = true;
	const priorite = Enum.RenderPriority.Camera.Value;

	// Avant le script caméra : retirer ce qu'on a ajouté à l'image précédente (si personne n'a remplacé la caméra entre-temps).
	RunService.BindToRenderStep("LupoGameFeelAvant", priorite - 1, () => {
		const camera = Workspace.CurrentCamera;
		if (!camera) return;
		if (derniereCFrame !== undefined && camera.CFrame === derniereCFrame) camera.CFrame = camera.CFrame.mul(decalagePose.Inverse());
		if (dernierFov !== undefined && camera.FieldOfView === dernierFov) camera.FieldOfView -= fovPose;
		derniereCFrame = undefined;
		dernierFov = undefined;
	});

	// Après le script caméra : ajouter le décalage de cette image.
	RunService.BindToRenderStep("LupoGameFeelApres", priorite + 1, (dt) => {
		const camera = Workspace.CurrentCamera;
		if (!camera) return;
		trauma = math.max(0, trauma - TRAUMA_PERTE_PAR_SECONDE * dt);
		reculVertical.avancer(dt);
		reculLateral.avancer(dt);

		const t = os.clock() * SECOUSSE_VITESSE;
		const force = trauma * trauma; // au carré : les petits coups restent doux, les gros secouent vraiment
		const bruit = (graine: number) => math.noise(graine, t) * 2;
		const angle = math.rad(SECOUSSE_ANGLE_MAX) * force;
		const depl = SECOUSSE_DEPLACEMENT_MAX * force;

		decalagePose = new CFrame(bruit(1) * depl, bruit(2) * depl, 0).mul(
			CFrame.Angles(bruit(3) * angle + math.rad(reculVertical.position), bruit(4) * angle + math.rad(reculLateral.position), bruit(5) * angle * 0.5),
		);
		camera.CFrame = camera.CFrame.mul(decalagePose);
		derniereCFrame = camera.CFrame;

		// Coup de FOV : monte d'un coup, revient en douceur.
		if (fovDuree > 0) {
			const x = math.clamp((os.clock() - fovDebut) / fovDuree, 0, 1);
			fovDecalage = fovForce * (1 - x) * (1 - x);
			if (x >= 1) fovDuree = 0;
		} else fovDecalage = 0;
		fovPose = fovDecalage;
		camera.FieldOfView += fovPose;
		dernierFov = camera.FieldOfView;
	});
}

/** Secoue la caméra. `force` 0..1 s'ajoute au trauma en cours (0.2 = petit choc, 0.5 = gros coup, 0.9 = explosion proche). */
export function secouer(force = 0.35) {
	brancherCamera();
	trauma = math.min(1, trauma + force);
}

/** Secousse selon la distance : pleine force à `rayon` studs ou moins, rien au-delà de `rayon * 4`. */
export function secouerDepuis(position: Vector3, force = 0.6, rayon = 10) {
	const camera = Workspace.CurrentCamera;
	if (!camera) return;
	const d = camera.CFrame.Position.sub(position).Magnitude;
	const k = 1 - math.clamp((d - rayon) / (rayon * 3), 0, 1);
	if (k > 0) secouer(force * k);
}

/** Recul de caméra (tir, coup donné) : vers le haut de `degres`, petit écart aléatoire sur le côté, retour par ressort. */
export function recul(degres = 1.5) {
	brancherCamera();
	reculVertical.vitesse += degres * 25;
	reculLateral.vitesse += (math.random() - 0.5) * degres * 15;
}

/** Coup de FOV : la vue s'élargit (+) ou se resserre (−) puis revient (dash, coup critique, boost). */
export function coupFov(delta = 6, duree = 0.3) {
	brancherCamera();
	fovForce = delta;
	fovDebut = os.clock();
	fovDuree = duree;
}

// ---------- Hit-stop ----------
const vitessesAvantArret = new Map<AnimationTrack, number>();
let finArret = 0;

/**
 * Hit-stop : fige les animations de ces personnages pendant `duree` secondes (0.06–0.12 ; plus = paraît laggy).
 * Effet local au client. Par défaut : le personnage du joueur. Ajouter la cible touchée pour un vrai « choc ».
 */
export function hitStop(duree = 0.08, personnages?: Array<Model | undefined>) {
	const liste = personnages ?? [Players.LocalPlayer.Character];
	for (const perso of liste) {
		const animator = perso?.FindFirstChildWhichIsA("Animator", true);
		if (!animator) continue;
		for (const piste of animator.GetPlayingAnimationTracks()) {
			if (!vitessesAvantArret.has(piste)) vitessesAvantArret.set(piste, piste.Speed);
			piste.AdjustSpeed(0);
		}
	}
	const fin = os.clock() + duree;
	if (fin <= finArret) return;
	finArret = fin;
	task.delay(duree, () => {
		if (os.clock() < finArret - 1e-3) return; // un autre hit-stop a prolongé l'arrêt
		for (const [piste, vitesse] of vitessesAvantArret) if (piste.IsPlaying) piste.AdjustSpeed(vitesse);
		vitessesAvantArret.clear();
	});
}

// ---------- Pop (grossit puis revient) ----------
// Taille de départ gardée pendant un pop : un nouveau pop sur le même objet repart d'elle (il ne grossit pas pour toujours).
const tailleDeBase = new Map<Instance, number | Vector3>();
const popsEnCours = new Map<Instance, RBXScriptConnection>();

function bosse(x: number, force: number) {
	// monte vite, redescend un peu sous la taille normale, se pose
	return 1 + force * math.sin(x * math.pi) * (1 - x * 0.35) - force * 0.25 * math.sin(x * math.pi * 2) * x;
}

/** Pop : un bouton, un texte, un objet ou un modèle grossit de `force` (0.15 = +15 %) puis revient, en `duree` secondes. */
export function pop(objet: GuiObject | Model | BasePart, force = 0.15, duree = 0.25) {
	let cle: Instance;
	let appliquer: (s: number) => void;
	if (objet.IsA("GuiObject")) {
		const echelle = objet.FindFirstChildOfClass("UIScale") ?? new Instance("UIScale", objet);
		if (!tailleDeBase.has(echelle)) tailleDeBase.set(echelle, echelle.Scale);
		const base = tailleDeBase.get(echelle) as number;
		cle = echelle;
		appliquer = (s) => (echelle.Scale = base * s);
	} else if (objet.IsA("Model")) {
		const modele = objet;
		if (!tailleDeBase.has(modele)) tailleDeBase.set(modele, modele.GetScale());
		const base = tailleDeBase.get(modele) as number;
		cle = modele;
		appliquer = (s) => modele.ScaleTo(base * s);
	} else {
		const piece = objet;
		if (!tailleDeBase.has(piece)) tailleDeBase.set(piece, piece.Size);
		const base = tailleDeBase.get(piece) as Vector3;
		cle = piece;
		appliquer = (s) => (piece.Size = base.mul(s));
	}
	popsEnCours.get(cle)?.Disconnect();
	const debut = os.clock();
	const lien = RunService.RenderStepped.Connect(() => {
		const x = math.clamp((os.clock() - debut) / duree, 0, 1);
		const fini = x >= 1 || !cle.Parent;
		if (cle.Parent) appliquer(fini ? 1 : bosse(x, force));
		if (fini) {
			lien.Disconnect();
			popsEnCours.delete(cle);
			tailleDeBase.delete(cle);
		}
	});
	popsEnCours.set(cle, lien);
}

// ---------- Flash (touché) ----------
/** Flash : la cible devient blanche (ou `couleur`) une fraction de seconde. Max ~31 Highlight à l'écran : effet bref seulement. */
export function flash(cible: Model | BasePart, couleur = new Color3(1, 1, 1), duree = 0.15) {
	const surbrillance = new Instance("Highlight");
	surbrillance.FillColor = couleur;
	surbrillance.OutlineTransparency = 1;
	surbrillance.FillTransparency = 0.1;
	surbrillance.DepthMode = Enum.HighlightDepthMode.Occluded;
	surbrillance.Adornee = cible;
	surbrillance.Parent = cible;
	TweenService.Create(surbrillance, new TweenInfo(duree, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { FillTransparency: 1 }).Play();
	task.delay(duree, () => surbrillance.Destroy());
}

// ---------- Recettes prêtes ----------
export type ForceImpact = "leger" | "moyen" | "fort";

/**
 * Impact complet côté joueur qui frappe ou qui est touché : secousse + hit-stop + flash de la cible (+ FOV si fort).
 * Les particules et le son restent au module Effets / Sons du projet (à jouer au même moment).
 */
export function impact(force: ForceImpact = "moyen", cible?: Model) {
	const r = force === "leger" ? { s: 0.15, h: 0.05 } : force === "moyen" ? { s: 0.3, h: 0.08 } : { s: 0.55, h: 0.12 };
	secouer(r.s);
	hitStop(r.h, [Players.LocalPlayer.Character, cible]);
	if (cible) flash(cible);
	if (force === "fort") coupFov(5, 0.25);
}
