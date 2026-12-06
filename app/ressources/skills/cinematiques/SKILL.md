---
name: cinematiques
description: Cinématiques d'un jeu Roblox en roblox-ts — caméra Scriptable animée (TweenService, chemins courbes), bandes noires, contrôles coupés, bouton « Passer », synchronisation sons / animations / effets, déclenchement par zone ou par événement, et remise en état garantie à la fin (caméra, contrôles, interface). À charger dès qu'on demande une intro, une arrivée de boss, une scène de fin, un tour de la map, une caméra qui montre une porte qui s'ouvre, ou toute séquence où la caméra est pilotée. Chaque cinématique s'écrit d'abord en .cine.json et se regarde avec voir_cinematique (outil de Lupo, marche Studio fermé) : voir aussi lupo:apercus.
---

# Cinématiques (roblox-ts)

**Deux étapes** : 1) écrire la cinématique en `Cinematiques/<Nom>.cine.json`, la regarder avec `voir_cinematique`, la faire valider (format : skill lupo:apercus) ; 2) la jouer dans le jeu avec le lecteur client ci-dessous, **avec les mêmes clés** (temps, positions, cibles, easing).

Toujours passer par le `.cine.json`, même pour une petite scène : `voir_cinematique` est un outil de Lupo, **pas un outil Studio** (il marche Studio fermé). Positions inconnues (map pas encore faite) : décor en formes simples autour de (0, 0, 0) ou de la SpawnLocation, et le dire à l'utilisateur.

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
- [ ] `.cine.json` regardé avec `voir_cinematique` et validé avant le code.
- [ ] Caméra pilotée seulement par le client ; serveur = déclencheur.
- [ ] `finally` remet caméra, FOV, contrôles, CoreGui, HUD, bandes.
- [ ] Bouton Passer ; scène d'histoire jouée une seule fois (profil).
- [ ] Testé : playtest + Passer au milieu + mort pendant la scène → le joueur peut rejouer normalement.
