---
name: animation-procedurale
description: Animation procédurale en roblox-ts — mouvements calculés par le code à chaque image, par-dessus les animations Roblox, sans asset à publier — personnage qui se penche en courant, réaction à un coup (haut du corps et tête repoussés puis ressort), oscillations (ailes, queue, objet qui flotte, respiration), regard qui suit une cible et main / pied posé sur un point avec IKControl. Module prêt Procedural.ts à copier. À charger pour un personnage « raide », une réaction aux coups, un PNJ qui regarde le joueur, un familier / créature qui bouge tout seul, ou quand une animation .anim.json ne suffit pas (mouvement qui dépend du jeu en temps réel).
---

# Animation procédurale (roblox-ts)

**Deux sortes d'animations** dans un jeu Lupo :
- **Gestes écrits à l'avance** (coucou, attaque, danse) → skill lupo:animations-personnage (`.anim.json`, vus dans Lupo, publiés par « Mettre en jeu »).
- **Mouvements qui dépendent du jeu en direct** (pencher selon la vitesse, repoussé du côté du coup, tête vers le joueur le plus proche, aile qui bat plus vite en volant) → **ce skill**, calculés par le code à chaque image, sans rien publier.

Les deux s'additionnent : le module ajoute ses décalages **par-dessus** l'animation en cours.

## Installer
1. Copie `Procedural.ts` (à côté de ce SKILL.md) dans **`src/client/Procedural.ts`**. Il est **client seulement**.
2. `Transform` des articulations ne se réplique pas : chaque client calcule le mouvement des personnages qu'il voit. Pour que tout le monde voie le joueur se pencher, branche-le sur **tous** les personnages dans chaque client :
```ts
import { pencherEnCourant } from "client/Procedural";
const Players = game.GetService("Players");

function brancher(perso: Model) {
	perso.WaitForChild("HumanoidRootPart");
	const arreter = pencherEnCourant(perso, 1);
	perso.Destroying.Connect(arreter);
}
function suivre(joueur: Player) {
	if (joueur.Character) brancher(joueur.Character);
	joueur.CharacterAdded.Connect(brancher);
}
Players.GetPlayers().forEach(suivre);
Players.PlayerAdded.Connect(suivre);
```
Les PNJ : même chose sur leurs modèles (dossier `Workspace.PNJ`, `ChildAdded`).

## Fonctions
| Fonction | Effet |
|---|---|
| `pencherEnCourant(perso, force)` | se penche en avant en courant, dans le virage en tournant (ressort : pas de saccade) |
| `reactionCoup(perso, direction, force)` | haut du corps + tête repoussés dans le sens du coup puis reviennent (force 1 ≈ 18° de face, 14° de côté) ; à appeler sur chaque client quand le serveur annonce le coup |
| `osciller(motor, axe, amplitude°, frequence, decalage)` | balancement sinus : ailes (`decalage` 0 et 0.5), queue, antenne, respiration (`taille`, 2°, 0.3 Hz) |
| `regarder(perso, cible, poids)` | IKControl LookAt : tête et torse suivent une pièce / un Attachment ; `Destroy()` pour arrêter |
| `poser(perso, "RightHand", "RightUpperArm", cible)` | IKControl Position : main sur une poignée, un volant ; pied sur une marche |
| `couche(joint, (dt) => CFrame)` | brique de base : ton propre mouvement sur n'importe quelle articulation |
| `articulation(perso, "taille" \| "cou" \| "racine" \| "epauleDroite"…)` | trouve l'articulation, en R15 comme en R6 |
| `Ressort` | ressort amorti 3D (`cible`, `pousser`, `avancer(dt)`) pour un mouvement qui suit en souplesse |

Exemple, PNJ marchand qui regarde le joueur proche :
```ts
const ik = regarder(marchand, joueurLocal.Character!.WaitForChild("Head") as BasePart, 0.6);
// loin : ik.Weight = 0 (tween) plutôt que Destroy, pour revenir en douceur
```

Exemple, mouvement fait main (queue qui bat plus vite quand le familier court) :
```ts
let t = 0;
couche(queueMotor, (dt) => {
	const v = familier.PrimaryPart!.AssemblyLinearVelocity.Magnitude;
	t += dt * (1 + v / 8);
	return CFrame.Angles(0, math.rad(25) * math.sin(t * 6), 0);
});
```

## Règles
- **Articulations** : les R15 actuels de Roblox n'ont plus de `Motor6D` mais des **`AnimationConstraint`** (mêmes noms : `Root`, `Waist`, `Neck`, `RightShoulder`…) ; le R6 garde ses `Motor6D`. Le type `Joint` du module accepte les deux : ne cherche jamais `FindFirstChildOfClass("Motor6D")` sur un R15, utilise `articulation(...)`.
- **Toujours passer par `couche`** (ou les fonctions du module) : il écrit `Transform` au bon moment (`PreSimulation`, après l'Animator) et « applique la différence », donc ça marche avec ou sans animation qui joue et plusieurs couches s'empilent. Ne pas écrire `C0` / `C1` à chaque image (réplication, ça casse les animations).
- **Lisser** : toute valeur qui vient du jeu (vitesse, direction) passe par un `Ressort` ou un `math.lerp`, sinon ça tremble.
- **Petits angles** : 5–15° suffisent. Au-delà, ça se voit comme un bug.
- **R6** : axes tournés (voir commentaire du module). Les fonctions prêtes gèrent R6 (sens vérifiés dans Studio en R15 et R6) ; pour une `couche` faite main sur un R6, regarde le résultat.
- **IKControl** : il écrase l'animation entre `ChainRoot` et `EndEffector` quand `Weight` = 1. Pour un regard discret, `Weight` 0.5–0.7. Fais varier `Weight` (tween) pour l'activer / le couper, plutôt que de le créer / détruire à chaque fois.
- Créatures / objets sans Motor6D (pièce qui flotte, coffre qui respire) : un simple `RenderStepped` qui change le `CFrame` d'un objet ancré, côté client, suffit (sin pour flotter, tween pour pulser).
- Performance : quelques couches par personnage proche ; couper (`arreter()`) pour les personnages loin de la caméra (> 150 studs) dans un grand serveur.

## Vérifier
- `npx rbxtsc`, puis dans Studio : playtest + `rafale` (outil Lupo) pendant la course / le coup, vue de profil pour pencher avant/arrière, de face pour le côté. Vérifie le sens (penché **vers** l'avant en courant, repoussé **dans le sens** du coup), corrige le signe si besoin.
- Rien ne reste quand le personnage meurt ou réapparaît (les couches s'arrêtent avec `Destroying`).
