---
name: cinematiques
description: Cinématiques d'un jeu Roblox en roblox-ts — caméra Scriptable animée (TweenService, chemins courbes), bandes noires, contrôles coupés, bouton « Passer », synchronisation sons / animations / effets, déclenchement par zone ou par événement, et remise en état garantie à la fin (caméra, contrôles, interface). À charger dès qu'on demande une intro, une arrivée de boss, une scène de fin, un tour de la map, une caméra qui montre une porte qui s'ouvre, ou toute séquence où la caméra est pilotée. Chaque cinématique s'écrit d'abord en .cine.json et se regarde avec voir_cinematique (outil de Lupo, marche Studio fermé) : voir aussi lupo:apercus.
---

# Cinématiques (roblox-ts)

**Deux étapes** : 1) écrire la cinématique en `Cinematiques/<Nom>.cine.json`, la regarder avec `voir_cinematique`, la faire valider (format : skill lupo:apercus) ; 2) la jouer dans le jeu avec le lecteur client ci-dessous, **avec les mêmes clés** (temps, positions, cibles, easing).

Toujours passer par le `.cine.json`, même pour une petite scène : `voir_cinematique` est un outil de Lupo, **pas un outil Studio** (il marche Studio fermé). Positions inconnues (map pas encore faite) : décor en formes simples autour de (0, 0, 0) ou de la SpawnLocation, et le dire à l'utilisateur.

**Vraie échelle** : le `.cine.json` utilise les positions et tailles du jeu, en studs. Un grand acteur reçoit `hauteur` (boss de 104 studs → `"hauteur": 104`) ; jamais de scène réduite avec un multiplicateur dans le code (`CINE_SCALE`). Chaque acteur a sa forme (`type` : traineau, voiture, bateau, avion, animal, objet) ou son vrai modèle (`modele`) : détails dans lupo:apercus.

## Mise en scène (ce qui rend une cinématique lisible)
- **Un sujet par plan** : le joueur doit comprendre l'image en un coup d'œil. Un plan = 1,5 à 4 s.
- **Enchaînement type** : plan large qui situe (où on est, qui arrive) → plans plus serrés sur l'action → gros plan pour la révélation ou l'émotion → recul final qui rend la main au joueur.
- **Couper pendant un mouvement** (le saut, l'impact), pas dans un moment vide.
- **Règle des 180°** : garde la caméra du même côté de la direction du mouvement (ou de la ligne entre deux acteurs) d'un plan à l'autre ; sinon l'acteur a l'air de faire demi-tour.
- **Angle** : contre-plongée (caméra basse qui regarde vers le haut) = puissant, menaçant (boss) ; plongée = petit, en danger.
- **Cadre** : sujet sur un tiers de l'image plutôt qu'au centre ; laisse de l'espace devant un acteur qui avance (il entre dans le cadre, il n'en sort pas).
- **FOV** : 70 = vue normale de Roblox ; 40-55 = gros plan, tension ; 80 et plus = vitesse. Un seul mouvement de caméra à la fois (travelling OU zoom OU rotation).
- Vérifie avec `voir_cinematique` : chaque image doit montrer clairement le `plan` annoncé.

## Règles
- **Une cinématique se joue sur le client.** Le serveur décide *quand* (boss qui apparaît, quête finie) et envoie `FireClient(joueur, "ArriveeBoss")` (ou `FireAllClients`). Il ne touche jamais à la caméra.
- Pendant qu'elle joue, le serveur continue : rendre le joueur invulnérable / figer les ennemis côté serveur si la scène dure (sinon il meurt pendant le film).
- **Tout remettre à la fin, quoi qu'il arrive** (fin normale, bouton Passer, mort, erreur) : caméra `Custom` + `CameraSubject` = Humanoid + `FieldOfView` d'avant, contrôles réactivés, interface et CoreGui comme avant, bandes retirées. D'où le `try/finally`.
- Toujours un bouton **Passer** (sauf intro de moins de 5 s), et **une seule fois** par joueur pour une scène d'histoire (garder les scènes vues dans le profil : `vues: string[]`).
- Courte : 5 à 15 s. Un joueur Roblox veut jouer.

## Le lecteur : `src/client/cinematiques/Cinematique.ts`
```ts
//@system Interface/Cinématiques — joue une cinématique (caméra, bandes, contrôles) puis remet tout

const Players = game.GetService("Players");
const TweenService = game.GetService("TweenService");
const StarterGui = game.GetService("StarterGui");
const Workspace = game.GetService("Workspace");

export interface Cle {
	t: number; // secondes depuis le début
	position: Vector3;
	cible: Vector3;
	fov?: number;
	style?: Enum.EasingStyle;
	sens?: Enum.EasingDirection;
	coupe?: boolean; // saut franc au lieu d'un mouvement
}

interface Controles { Enable(): void; Disable(): void }
function controles(): Controles | undefined {
	const scripts = Players.LocalPlayer.WaitForChild("PlayerScripts");
	const module = scripts.FindFirstChild("PlayerModule");
	if (!module?.IsA("ModuleScript")) return undefined;
	const pm = require(module) as { GetControls(): Controles };
	return pm.GetControls();
}

let enCours = false;
let passer = false;
export const passerCinematique = () => (passer = true);

/** Joue les clés de caméra ; `pendant(t)` est appelé à chaque image (effets, sons, animations synchronisés). */
export function jouer(cles: Cle[], pendant?: (t: number) => void): void {
	if (enCours || cles.size() === 0) return;
	enCours = true;
	passer = false;
	const camera = Workspace.CurrentCamera!;
	const avant = { type: camera.CameraType, fov: camera.FieldOfView, sujet: camera.CameraSubject };
	const ctrl = controles();
	const coreAvant = StarterGui.GetCoreGuiEnabled(Enum.CoreGuiType.All);
	let tween: Tween | undefined;
	try {
		ctrl?.Disable();
		StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.All, false);
		camera.CameraType = Enum.CameraType.Scriptable;
		camera.CFrame = CFrame.lookAt(cles[0].position, cles[0].cible);
		if (cles[0].fov !== undefined) camera.FieldOfView = cles[0].fov;
		const debut = os.clock();
		for (let i = 1; i < cles.size() && !passer; i++) {
			const c = cles[i];
			const duree = c.t - cles[i - 1].t;
			const but = CFrame.lookAt(c.position, c.cible);
			if (c.coupe || duree <= 0) {
				camera.CFrame = but;
				if (c.fov !== undefined) camera.FieldOfView = c.fov;
			} else {
				const info = new TweenInfo(duree, c.style ?? Enum.EasingStyle.Sine, c.sens ?? Enum.EasingDirection.InOut);
				tween = TweenService.Create(camera, info, c.fov !== undefined ? { CFrame: but, FieldOfView: c.fov } : { CFrame: but });
				tween.Play();
			}
			while (!passer && os.clock() - debut < c.t) {
				pendant?.(os.clock() - debut);
				task.wait();
			}
		}
	} finally {
		tween?.Cancel();
		camera.CameraType = avant.type === Enum.CameraType.Scriptable ? Enum.CameraType.Custom : avant.type;
		camera.CameraSubject = Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid") ?? avant.sujet;
		camera.FieldOfView = avant.fov;
		StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.All, coreAvant);
		ctrl?.Enable();
		enCours = false;
	}
}
```
- Convertir le `.cine.json` : chaque clé de `camera` → une `Cle` (`style: Enum.EasingStyle[c.style]` s'écrit en roblox-ts avec une table de correspondance, ex. `{ Sine: Enum.EasingStyle.Sine, Quad: … }`). Garder les clés dans un module `src/client/cinematiques/<Nom>.ts` (données) appelé par le lecteur.
- **Bandes noires** et bouton **Passer** : un petit ScreenGui (`IgnoreGuiInset` / `ScreenInsets = None`, `DisplayOrder` élevé) avec deux Frames noirs qui glissent (Tween de `Size` 0 → 0,12 en hauteur) ; le bouton appelle `passerCinematique()`. Le cacher dans le `finally` aussi. Dessiner l'écran (bandes + bouton) dans l'éditeur d'images puis `image_vers_ecran` (lupo:images-interface) ; le code ne fait que les animer.
- Masquer le HUD du jeu (vos propres ScreenGui) pendant la scène : `Enabled = false` puis remettre la valeur d'avant.

## Chemins courbes (survol, tour de la map)
Un tween va en ligne droite. Pour une courbe : évaluer une **Bézier** ou une **Catmull-Rom** à chaque image dans `RenderStepped` (`camera.CFrame = CFrame.lookAt(point(t), cible(t))`), avec un easing appliqué à `t` (`TweenService.GetValue(alpha, style, sens)`). Garder la cible qui bouge doucement aussi (sinon la caméra « vise » en saccades).

## Faire bouger les acteurs (traîneau, véhicule, boss qui arrive)
Mêmes règles que l'aperçu, pour que le jeu montre ce qui a été validé : ligne droite entre deux clés du `trajet` (même temps), l'acteur regarde où il va (devant = -Z = LookVector), les véhicules penchent dans les pentes ; arrêté, il reprend sa `rotation`.
```ts
export interface CleTrajet { t: number; position: Vector3 } // position = point au sol sous l'acteur

/** Pose un Model (Anchored, pivot au centre) sur son trajet à l'instant t. `repos` = rotation (degrés) quand il est arrêté. */
export function poserSurTrajet(modele: Model, trajet: CleTrajet[], t: number, vehicule: boolean, repos = 0) {
	const demiHauteur = modele.GetExtentsSize().Y / 2;
	let b = trajet.findIndex((k) => k.t > t);
	const fini = b === -1;
	if (fini) b = trajet.size() - 1;
	const a = math.max(0, b - 1);
	const ka = trajet[a];
	const kb = trajet[b];
	const x = a === b || kb.t <= ka.t ? (fini ? 1 : 0) : math.clamp((t - ka.t) / (kb.t - ka.t), 0, 1);
	const pos = ka.position.Lerp(kb.position, x).add(new Vector3(0, demiHauteur, 0));
	const dir = kb.position.sub(ka.position);
	const horiz = new Vector3(dir.X, 0, dir.Z);
	const bouge = a !== b && !fini && t >= trajet[0].t && horiz.Magnitude > 1e-3 && horiz.Magnitude > math.abs(dir.Y) * 0.25;
	if (bouge) modele.PivotTo(CFrame.lookAt(pos, pos.add(vehicule ? dir : horiz)));
	else modele.PivotTo(new CFrame(pos).mul(CFrame.Angles(0, math.rad(repos), 0)));
}
```
- **Acteur de décor** (traîneau qui passe, véhicule) : le client clone le modèle (ReplicatedStorage), l'ancre, appelle `poserSurTrajet` dans `pendant(t)` du lecteur, et le détruit dans le `finally`. Si le modèle ne regarde pas vers -Z, ajoute la même `rotationModele` que dans le `.cine.json` (`.mul(CFrame.Angles(0, math.rad(rotationModele), 0))`).
- **Acteur du jeu** (boss qui va combattre) : le serveur le fait apparaître à sa position finale à la fin de la scène ; pendant la scène, le client montre une copie locale qui suit le trajet, puis la retire.
- **Ralenti / arrêt sur image** : l'acteur avance au temps de la scène (ralenti), pas au temps du film : garde un temps de scène qui avance à la `vitesse` du ralenti (0 pendant un arrêt).

## Synchroniser
- **Effets** : `pendant(t)` déclenche `Effets.jouer(...)` (lupo:effets-visuels) quand `t` passe un marqueur (garder un drapeau « déjà joué »).
- **Animations** de personnages : `animator.LoadAnimation(anim).Play()` au bon temps ; ou des marqueurs dans l'animation (`track.GetMarkerReachedSignal("Impact")`).
- **Sons** : `sound.Play()` au marqueur ; pour une musique calée sur toute la scène, lancer la musique au début et lire `sound.TimePosition` plutôt que l'horloge.
- **Ralenti / arrêt sur image** : ralentir les animations (`track.AdjustSpeed(0.3)`) et les effets (`ParticleEmitter.TimeScale`), jamais la caméra.
- Secousse : petit décalage aléatoire ajouté au CFrame pendant 0,3–0,5 s, qui diminue — ou `secouer(force)` du module GameFeel (skill lupo:ressenti-de-jeu), qui marche aussi en caméra Scriptable.

## Déclencher
- **Par zone** : le serveur détecte l'entrée (pièce invisible `CanCollide = false`, `Touched` + vérification que c'est un personnage de joueur, ou boucle de distance), vérifie que la scène n'a pas déjà été vue (`profil.vues`), puis `FireClient`.
- **Par événement** : boss qui apparaît, porte qui s'ouvre (le serveur ouvre la porte ; le client montre la caméra pendant ce temps).
- À plusieurs joueurs : une scène vue par tous (arrivée du boss) se lance pour tous en même temps (`FireAllClients` avec l'heure de départ `Workspace.GetServerTimeNow()` pour rester calés).

## Liste de contrôle
- [ ] `.cine.json` regardé avec `voir_cinematique` et validé avant le code ; vraie échelle, chaque acteur avec sa forme ou son vrai modèle.
- [ ] Acteurs du jeu posés avec `poserSurTrajet` (mêmes trajets que le fichier), copies locales retirées à la fin.
- [ ] Caméra pilotée seulement par le client ; serveur = déclencheur.
- [ ] `finally` remet caméra, FOV, contrôles, CoreGui, HUD, bandes.
- [ ] Bouton Passer ; scène d'histoire jouée une seule fois (profil).
- [ ] Testé : playtest + Passer au milieu + mort pendant la scène → le joueur peut rejouer normalement.
