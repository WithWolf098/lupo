//@system Gameplay/AnimationProcedurale — mouvements calculés par le code par-dessus les animations : pencher en courant, réaction aux coups, oscillations, regard

// Module CLIENT (src/client/Procedural.ts). Chaque client calcule ces mouvements pour les personnages qu'il voit
// (Transform ne se réplique pas) : brancher aussi les autres joueurs si tout le monde doit les voir.
// Articulations : Motor6D (R6, rigs classiques) ou AnimationConstraint (R15 actuels de Roblox, vu en 2026-11).
//
// Règle de Roblox : l'Animator écrit Transform à chaque image AVANT RunService.PreSimulation, mais
// seulement si une animation joue. On « applique la différence » : on retire notre décalage de l'image précédente
// (s'il est encore là) puis on ajoute le nouveau, donc ça marche avec ou sans animation et plusieurs couches s'empilent.

const RunService = game.GetService("RunService");

// ---------- Ressort 3D ----------
/** Ressort amorti : `cible` attire `position`. Raideur haute = rapide ; amortissement bas = rebondit. */
export class Ressort {
	position = Vector3.zero;
	vitesse = Vector3.zero;
	cible = Vector3.zero;
	constructor(
		public raideur = 120,
		public amortissement = 14,
	) {}
	pousser(impulsion: Vector3) {
		this.vitesse = this.vitesse.add(impulsion);
	}
	avancer(dt: number) {
		// Petits pas fixes : un grand pas (téléphone à 15 images/s) ferait osciller le ressort sans fin.
		let reste = math.min(dt, 0.25);
		while (reste > 0) {
			const pas = math.min(reste, 1 / 240);
			const force = this.cible.sub(this.position).mul(this.raideur).sub(this.vitesse.mul(this.amortissement));
			this.vitesse = this.vitesse.add(force.mul(pas));
			this.position = this.position.add(this.vitesse.mul(pas));
			reste -= pas;
		}
		return this.position;
	}
}

// ---------- Couches sur une articulation ----------
/** Une articulation animable : Motor6D (classique) ou AnimationConstraint (rigs R15 « Avatar Joint Upgrade »). */
export type Joint = Motor6D | AnimationConstraint;
type Calcul = (dt: number) => CFrame;
interface Articulation {
	calculs: Set<Calcul>;
	pose: CFrame; // décalage ajouté à l'image précédente
	ecrit?: CFrame; // Transform juste après notre écriture
}
const articulations = new Map<Joint, Articulation>();
let lienImage: RBXScriptConnection | undefined;

function surChaqueImage(dt: number) {
	for (const [motor, a] of articulations) {
		if (!motor.Parent || a.calculs.size() === 0) {
			// Retirer notre dernier décalage avant d'oublier l'articulation.
			if (motor.Parent && a.ecrit !== undefined && motor.Transform === a.ecrit) motor.Transform = motor.Transform.mul(a.pose.Inverse());
			articulations.delete(motor);
			continue;
		}
		// L'Animator n'a pas réécrit Transform (aucune animation sur ce joint) : on retire notre ancien décalage.
		const base = a.ecrit !== undefined && motor.Transform === a.ecrit ? motor.Transform.mul(a.pose.Inverse()) : motor.Transform;
		let total = new CFrame();
		for (const calcul of a.calculs) total = total.mul(calcul(dt));
		a.pose = total;
		motor.Transform = base.mul(total);
		a.ecrit = motor.Transform;
	}
	if (articulations.size() === 0 && lienImage) {
		lienImage.Disconnect();
		lienImage = undefined;
	}
}

/**
 * Ajoute une couche de mouvement sur une articulation. `calcul(dt)` renvoie un décalage (CFrame) à chaque image,
 * dans le repère du joint (rotations surtout : CFrame.Angles). Renvoie une fonction pour retirer la couche.
 */
export function couche(motor: Joint, calcul: Calcul): () => void {
	let a = articulations.get(motor);
	if (!a) {
		a = { calculs: new Set(), pose: new CFrame() };
		articulations.set(motor, a);
	}
	a.calculs.add(calcul);
	if (!lienImage) lienImage = RunService.PreSimulation.Connect(surChaqueImage);
	const articulation = a;
	return () => articulation.calculs.delete(calcul);
}

// ---------- Trouver les articulations (R15 et R6) ----------
export type NomArticulation = "racine" | "taille" | "cou" | "epauleDroite" | "epauleGauche" | "hancheDroite" | "hancheGauche";

const CHEMINS: Record<NomArticulation, { r15: [string, string]; r6: [string, string] }> = {
	racine: { r15: ["LowerTorso", "Root"], r6: ["HumanoidRootPart", "RootJoint"] },
	taille: { r15: ["UpperTorso", "Waist"], r6: ["HumanoidRootPart", "RootJoint"] },
	cou: { r15: ["Head", "Neck"], r6: ["Torso", "Neck"] },
	epauleDroite: { r15: ["RightUpperArm", "RightShoulder"], r6: ["Torso", "Right Shoulder"] },
	epauleGauche: { r15: ["LeftUpperArm", "LeftShoulder"], r6: ["Torso", "Left Shoulder"] },
	hancheDroite: { r15: ["RightUpperLeg", "RightHip"], r6: ["Torso", "Right Hip"] },
	hancheGauche: { r15: ["LeftUpperLeg", "LeftHip"], r6: ["Torso", "Left Hip"] },
};

const estJoint = (o: Instance | undefined): o is Joint => o !== undefined && (o.IsA("Motor6D") || o.IsA("AnimationConstraint"));

/** L'articulation (Motor6D ou AnimationConstraint) d'un personnage R15 ou R6, ou undefined. */
export function articulation(personnage: Model, nom: NomArticulation): Joint | undefined {
	const r6 = personnage.FindFirstChild("Torso") !== undefined;
	const [piece, joint] = r6 ? CHEMINS[nom].r6 : CHEMINS[nom].r15;
	const ici = personnage.FindFirstChild(piece)?.FindFirstChild(joint);
	if (estJoint(ici)) return ici;
	for (const d of personnage.GetDescendants()) if (d.Name === joint && estJoint(d)) return d;
	return undefined;
}

// Attention : en R6 les axes des joints sont tournés (RootJoint : X = avant/arrière, Y = côté, Z = vrille, comme dans
// l'aperçu .anim.json). Les fonctions ci-dessous gèrent R15 et R6 ; pour une couche faite main, regarde avec une rafale.

// ---------- Recettes ----------

/**
 * Le personnage se penche dans le sens de sa course (avant en accélérant, sur le côté en tournant).
 * `force` 1 = environ 8° à pleine vitesse. Renvoie une fonction pour arrêter.
 */
export function pencherEnCourant(personnage: Model, force = 1): () => void {
	const humanoide = personnage.FindFirstChildOfClass("Humanoid");
	const racine = personnage.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	const joint = articulation(personnage, "racine");
	if (!humanoide || !racine || !joint) return () => {};
	const r6 = joint.Name === "RootJoint";
	const ressort = new Ressort(60, 12);
	let vitesseAvant = Vector3.zero;
	return couche(joint, (dt) => {
		const vitesse = racine.AssemblyLinearVelocity.mul(new Vector3(1, 0, 1));
		const acceleration = vitesse.sub(vitesseAvant).div(math.max(dt, 1e-3));
		vitesseAvant = vitesse;
		const relatif = racine.CFrame.VectorToObjectSpace(vitesse.div(math.max(humanoide.WalkSpeed, 1)));
		const virage = racine.CFrame.VectorToObjectSpace(acceleration).X / 60;
		// avant = −Z local ; pencher en avant = rotation X négative (R15)
		ressort.cible = new Vector3(math.clamp(relatif.Z, -1, 1) * 8 * force, 0, math.clamp(-virage, -1, 1) * 6 * force);
		const p = ressort.avancer(dt);
		return r6 ? CFrame.Angles(math.rad(-p.X), math.rad(p.Z), 0) : CFrame.Angles(math.rad(p.X), 0, math.rad(p.Z));
	});
}

const reactions = new Map<Model, { taille: Ressort; cou: Ressort }>();

/**
 * Réaction à un coup sans animation : le haut du corps et la tête partent dans le sens du coup puis reviennent.
 * `direction` = sens du coup dans le monde (de l'attaquant vers la cible). `force` 1 = coup normal, 2 = gros coup.
 */
export function reactionCoup(personnage: Model, direction: Vector3, force = 1) {
	const racine = personnage.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	const taille = articulation(personnage, "taille");
	const cou = articulation(personnage, "cou");
	if (!racine || !taille) return;
	let r = reactions.get(personnage);
	if (!r) {
		const etat = { taille: new Ressort(150, 11), cou: new Ressort(180, 10) };
		r = etat;
		reactions.set(personnage, etat);
		const r6 = taille.Name === "RootJoint";
		const versCFrame = (p: Vector3) => (r6 ? CFrame.Angles(math.rad(-p.X), math.rad(p.Z), 0) : CFrame.Angles(math.rad(p.X), 0, math.rad(p.Z)));
		const retirer: Array<() => void> = [couche(taille, (dt) => versCFrame(etat.taille.avancer(dt)))];
		if (cou) retirer.push(couche(cou, (dt) => versCFrame(etat.cou.avancer(dt))));
		personnage.Destroying.Connect(() => {
			for (const f of retirer) f();
			reactions.delete(personnage);
		});
	}
	const aPlat = direction.mul(new Vector3(1, 0, 1));
	if (aPlat.Magnitude < 1e-3) return; // direction verticale ou nulle
	const relatif = racine.CFrame.VectorToObjectSpace(aPlat.Unit);
	// coup venant de face (relatif.Z > 0 = poussé vers l'arrière) → se penche en arrière (X+ en R15)
	const impulsion = new Vector3(relatif.Z * 400, 0, -relatif.X * 320).mul(force);
	r.taille.pousser(impulsion);
	r.cou.pousser(impulsion.mul(1.3));
}

/**
 * Oscillation régulière (ailes, queue, antenne, objet qui flotte, respiration) : rotation sinus autour de `axe`
 * (dans le repère du joint) de `amplitude` degrés, `frequence` fois par seconde. `decalage` en tours (0..1) pour
 * désynchroniser deux pièces (aile gauche / droite : 0 et 0.5).
 */
export function osciller(motor: Joint, axe: Vector3, amplitude = 10, frequence = 1, decalage = 0): () => void {
	const unite = axe.Unit;
	let t = decalage / math.max(frequence, 1e-3);
	return couche(motor, (dt) => {
		t += dt;
		return CFrame.fromAxisAngle(unite, math.rad(amplitude) * math.sin(t * frequence * math.pi * 2));
	});
}

/**
 * Regard : la tête (et un peu le torse) suit une cible, avec IKControl (calcul de Roblox, limites naturelles).
 * `cible` = une pièce ou un Attachment ; `poids` 0..1 (0.6 = regard discret). Renvoie l'IKControl (Destroy pour arrêter).
 */
export function regarder(personnage: Model, cible: BasePart | Attachment, poids = 0.7): IKControl | undefined {
	const humanoide = personnage.FindFirstChildOfClass("Humanoid");
	const tete = personnage.FindFirstChild("Head") as BasePart | undefined;
	const torse = (personnage.FindFirstChild("UpperTorso") ?? personnage.FindFirstChild("Torso")) as BasePart | undefined;
	if (!humanoide || !tete || !torse) return undefined;
	const ik = new Instance("IKControl");
	ik.Name = "LupoRegard";
	ik.Type = Enum.IKControlType.LookAt;
	ik.ChainRoot = torse;
	ik.EndEffector = tete;
	ik.Target = cible;
	ik.Weight = poids;
	ik.SmoothTime = 0.12;
	ik.Priority = 1;
	ik.Parent = humanoide;
	return ik;
}

/**
 * Main ou pied posé sur un point (main sur une poignée, pied sur une marche) avec IKControl de type Position.
 * `bout` = la pièce qui touche (RightHand, LeftFoot…), `depart` = début de la chaîne (RightUpperArm, LeftUpperLeg…).
 */
export function poser(personnage: Model, bout: string, depart: string, cible: BasePart | Attachment, poids = 1): IKControl | undefined {
	const humanoide = personnage.FindFirstChildOfClass("Humanoid");
	const fin = personnage.FindFirstChild(bout) as BasePart | undefined;
	const debut = personnage.FindFirstChild(depart) as BasePart | undefined;
	if (!humanoide || !fin || !debut) return undefined;
	const ik = new Instance("IKControl");
	ik.Name = `LupoPoser_${bout}`;
	ik.Type = Enum.IKControlType.Position;
	ik.ChainRoot = debut;
	ik.EndEffector = fin;
	ik.Target = cible;
	ik.Weight = poids;
	ik.SmoothTime = 0.05;
	ik.Parent = humanoide;
	return ik;
}
