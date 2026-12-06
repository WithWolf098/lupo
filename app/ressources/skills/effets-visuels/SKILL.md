---
name: effets-visuels
description: Effets visuels (VFX) d'un jeu Roblox en roblox-ts — particules (Emit vs Rate), rayons, traînées, lumières, Highlight, post-effets (Bloom, ColorCorrection, Atmosphere…), effets joués côté client par un module unique, réserve d'objets, budget de performance pour téléphone, planches animées (flipbook : fumée, explosion, nuage cartoon) rendues par Blender avec flipbook.py. À charger dès qu'on demande un impact, une explosion, une aura, une traînée d'épée, un effet de ramassage, de niveau gagné, de coup critique, une ambiance lumineuse, ou un jeu « plus beau / plus juicy ». Chaque effet se fabrique en .model.json et se regarde avec voir_effet (outil de Lupo, marche Studio fermé) : voir aussi lupo:apercus.
---

# Effets visuels (roblox-ts)

**Deux étapes** : 1) fabriquer l'effet en `.model.json` dans `src/shared/Effets/` et le regarder avec `voir_effet` (format et textures : skill lupo:apercus) ; 2) le jouer dans le jeu avec **un seul module client** décrit ici.

**Ne pas construire l'effet en code** (`new Instance("ParticleEmitter")` + propriétés) : le fichier `.model.json` se voit et se règle dans Lupo, pas le code. `voir_effet` est un outil de Lupo, **pas un outil Studio** : il marche même Studio fermé, donc toujours regarder l'effet avant de dire que c'est fini. Même si le projet a déjà des effets écrits en code, chaque **nouvel** effet se fait en `.model.json` (et proposer de convertir les anciens).

## Où joue un effet ?
- **Toujours sur le client.** Le serveur ne crée pas de particules : il dit « effet *Impact* à cette position » à tous (`FireAllClients`) ou à un joueur (`FireClient`), chaque client le joue. Moins de réseau, pas de saccade.
- Un effet qui suit le joueur local (traînée de dash, aura de sa propre attaque) est joué **tout de suite** par son client, sans attendre le serveur (sinon retard visible) ; le serveur prévient seulement les **autres** joueurs.
- Message réseau : un nom d'effet (liste connue, vérifiée) + une position / une instance cible. Pour un effet purement visuel et fréquent, `UnreliableRemoteEvent` convient (perdu = pas grave).

## Le module client : `src/client/effets/Effets.ts`
Les effets arrivent dans `ReplicatedStorage.TS.Effets` (copie de `src/shared/Effets/`).
```ts
//@system Interface/Effets — joue les effets visuels (particules, rayons, lumières) côté client

const ReplicatedStorage = game.GetService("ReplicatedStorage");
const Debris = game.GetService("Debris");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

const dossier = ReplicatedStorage.WaitForChild("TS").WaitForChild("Effets");

/** Joue un effet à un endroit (CFrame) ou accroché à une pièce. Renvoie l'instance (détruite toute seule). */
export function jouer(nom: string, ou: CFrame | BasePart, duree = 3): Instance | undefined {
	const modele = dossier.FindFirstChild(nom);
	if (!modele) {
		warn(`[Effets] effet inconnu : ${nom}`);
		return undefined;
	}
	const effet = modele.Clone();
	if (effet.IsA("BasePart")) {
		effet.Anchored = typeIs(ou, "CFrame");
		effet.CanCollide = false;
		effet.CanQuery = false;
		effet.CanTouch = false;
		if (typeIs(ou, "CFrame")) effet.CFrame = ou;
		else {
			effet.CFrame = ou.CFrame;
			const soudure = new Instance("WeldConstraint");
			soudure.Part0 = effet;
			soudure.Part1 = ou;
			soudure.Parent = effet;
		}
	}
	effet.Parent = Workspace;
	// Émetteurs « déclenchés » (Enabled = false + attributs EmitCount / EmitDelay, comme dans l'aperçu de Lupo).
	for (const d of effet.GetDescendants()) {
		if (!d.IsA("ParticleEmitter") || d.Enabled) continue;
		const nombre = d.GetAttribute("EmitCount");
		const delai = d.GetAttribute("EmitDelay");
		if (!typeIs(nombre, "number")) continue;
		task.delay(typeIs(delai, "number") ? delai : 0, () => d.Emit(nombre));
	}
	// Lumière brève : attribut Fondu (secondes) → Brightness retombe à 0 (l'aperçu de Lupo la montre fixe).
	for (const d of effet.GetDescendants()) {
		const fondu = d.GetAttribute("Fondu");
		if (d.IsA("Light") && typeIs(fondu, "number"))
			TweenService.Create(d, new TweenInfo(fondu, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Brightness: 0 }).Play();
	}
	Debris.AddItem(effet, duree);
	return effet;
}
```
- Racine de l'effet = une `Part` invisible (`Transparency: 1`) pour ce module ; un effet sur une arme ou une main se met plutôt en `Attachment` cloné dans l'Attachment existant de l'arme.
- `duree` ≥ délai le plus long + `Lifetime` max des particules (sinon elles disparaissent d'un coup).
- Effet en boucle (aura, feu de camp) : `Enabled = true` dans le fichier, pas de `Debris` ; pour l'arrêter proprement, passer les émetteurs à `Enabled = false` puis détruire après leur `Lifetime` max.
- Beaucoup d'effets identiques à la seconde (balles, pas) : garder une **réserve** (pool) de clones réutilisés au lieu de `Clone` / `Destroy` à chaque fois.

## Bien régler (ce qui fait un bel effet)
- **Rafale vs continu** : impact, explosion, ramassage = `Emit(n)` (Enabled = false) ; aura, fumée, feu = `Rate`.
- **Fumée ou boule de feu d'un effet important** (explosion, coup final, boss) : une planche animée rendue par Blender rend bien mieux qu'une texture fixe qui grossit (`flipbook.py`, voir « Planches » plus bas). Si `BLENDER_EXE` existe, propose-la.
- **Couches** : un bon impact = un flash bref (grosse particule lumineuse, 0,06–0,1 s) + des étincelles rapides (`Orientation = VelocityParallel`, `Squash` / `Drag`) + un anneau ou de la fumée plus lente. Effet fréquent (coup d'épée, tir) : 3 à 5 émetteurs choisis dans le tableau plus bas ; effet rare (coup final, explosion de boss) : davantage.
- `Squash` **positif** (1 à 2) étire la particule dans le sens de sa vitesse (étincelle, traînée) ; négatif l'aplatit en galette.
- `Size` et `Transparency` en **courbe** (grandit vite puis s'efface) plutôt que constants. `Drag` pour que ça ralentisse naturellement.
- `LightEmission = 1` : lumineux, s'additionne (feu, magie, énergie) ; `0` : matière (fumée, poussière, terre). `LightInfluence = 0` : ignore l'éclairage de la scène (effets magiques visibles la nuit).
- `ZOffset` : passer devant / derrière sans changer la taille. `FlipbookLayout` + `FlipbookMode` : animer une planche d'images (explosion dessinée).
- Couleurs : 2–3 couleurs proches par effet (`ColorSequence`), cohérentes avec la direction artistique du jeu (sa palette et son thème, dans tes consignes). Un effet = une lecture claire en moins d'une demi-seconde.
- Lumière : `PointLight` brève (attribut `Fondu` en secondes : le module `Effets` fait retomber Brightness) sur un gros impact — très efficace, pas chère si elle ne dure pas.
- **Highlight** (contour d'un objet / personnage) : pour un ciblage ou un objet ramassable. Nombre limité à l'écran en même temps (≈ 31) : le réutiliser, ne pas en mettre un par objet de la map.
- Retour d'action (« juice ») : effet + son + petit tremblement de caméra + chiffre de dégât qui saute ; le tout bref. Secousse, hit-stop, flash et pop : module prêt du skill lupo:ressenti-de-jeu (`impact("moyen", cible)`).
- Synchro avec une animation : un marqueur `Impact` dans l'animation (KeyframeMarker) et `track.GetMarkerReachedSignal("Impact")` pour jouer l'effet au bon moment, plutôt qu'un `task.wait` deviné. Déclencher l'effet 0,01 à 0,1 s **avant** que le coup arrive.

## Squelette d'un impact (chiffres de départ, temps depuis l'impact)
Repris d'effets de jeux publiés ; à ajuster au style du jeu, pas à copier tel quel. C'est un **menu** : un effet fréquent n'en prend que 3 à 5 couches.
| Couche | `EmitDelay` | Réglages |
|---|---|---|
| Anticipation (lueur qui se resserre) | avant le coup (effet séparé, joué 0,1–0,6 s plus tôt) | taille 1,5× → 0 |
| Flash | 0 | `Lifetime` 0,06–0,1, `Brightness` élevé, `ZOffset` devant |
| Étoiles / éclats | 0,02 | `EmitCount` 2–6 |
| Étincelles | 0,03 | `Speed` 60–200, `Drag` 8–12, `VelocityParallel` + `Squash` 1–2 |
| Anneau | 0,05 | grandit à 2–3× en 0,2–0,4 s ; coup **au sol** : à plat (`VelocityPerpendicular`, `Speed` **0,001**, à 0 rien ne s'affiche) ; coup **en l'air** (épée sur un ennemi) : `FacingCamera`, toujours lisible |
| Fumée | 0,07 | coup fréquent : 2–4 bouffées, `Lifetime` 0,4–0,8 ; explosion : `Lifetime` 1–1,5, `TimeScale` 0,7 |
| Braises | 0,08 | `Speed` 10–120, `Lifetime` 0,75–2, `Acceleration` Y −15 à −27 |
| Lumière | 0 | `PointLight` Brightness 7–16, Range 7–15, `Shadows` false, attribut `"Fondu": 0.4` (0,3–0,5 s : le module `Effets` la fait retomber) |
- **L'intensité ne fait que baisser** : tout part presque en même temps, mais chaque couche meurt à un moment différent. Le corps (fumée, anneau) survit au flash, sinon l'effet fait « pop » et disparaît.
- **Rien ne part pile ensemble** : décaler les couches de 0,025 à 0,05 s (`EmitDelay`).
- Mouvement « rafale puis suspension » : `Speed` 45–75 avec `Drag` ≈ 16 (les particules jaillissent puis flottent).
- Durées de vie : flash 0,03–0,15 s ; slash / croissant 0,15–0,4 s ; corps d'explosion 0,35–1,2 s ; anneau et débris 0,4–1,4 s ; fumée 1–3 s.
- Slash : un croissant plat 0,2–0,3 s + ~5 points d'étincelles décalés de 0,04 s. Projectile : une tête + 2–3 `Trail` texturés + quelques particules qui s'en détachent. Rayon tenu : 2–3 `Beam` de `TextureSpeed` différents, puis largeur → 0 en 0,5 s.
- **Toujours une texture sur un `Trail`** (sans, il fait ruban plat).

## Couleur et lumière
- Palette d'environ 5 couleurs par effet, dont un accent complémentaire sur ~10 % seulement. **Énergie saturée, matière désaturée** (magie vive, fumée et poussière grises).
- Le blanc pur est réservé aux formes fines (anneau, étoile, cœur du flash) ; partout ailleurs il « brûle » la lecture.
- Seulement si le jeu a des fonds clairs (ciel, neige, sable, murs blancs) : une copie **sombre** d'une couche (même texture, taille, durée, `LightEmission = 0`, couleur presque noire, `ZOffset` derrière) fait ressortir l'effet lumineux.
- `LightEmission = 0` + `Brightness` 5 à 50 : formes nettes façon dessin animé. `LightEmission = 1` + `Brightness` 1 à 6 : halos doux. Regarder le `Bloom` du jeu (seuil par défaut 2) : au-dessus du seuil, la couche se met à briller.
- Taille : ~5 studs pour un effet courant ; un coup parmi beaucoup reste petit, un coup final / une explosion de boss peut être bien plus grand. L'effet doit se lire depuis la caméra du joueur (≈ 12 studs derrière, 5 au-dessus), pas seulement de près.

## Repères chiffrés de RoClicks (4 études d'effets publiés)
**Des repères mesurés sur quatre effets de jeux publiés, pas des lois** : ajuste au style du jeu, regarde le rendu (`voir_effet`), garde ce qui marche. Ce qui est déjà plus haut n'est pas répété.

**Tailles par rôle** : un impact d'un coup parmi beaucoup ≈ 10–13 studs (effet principal) ; une explosion finale 40–275. C'est plus que les ~5 studs donnés plus haut : partir de ~5 et grandir si l'effet ne se lit pas depuis la caméra du joueur. Un impact vu de loin sur un sol clair devient une tache : taille ×2,5 et `Brightness` 12–60.

**Couches noires** (en plus de la copie sombre de « Couleur et lumière ») : ≈ 7 % des émetteurs (10–35 % pour un effet centré sur la valeur plutôt que la couleur), `ZOffset` −1 à −3, taille 1,1 à 4,5× celle de la couche claire. Le jumeau sombre garde la **même** `Rotation` / `RotSpeed` et une durée de vie proche (pas bien plus longue). `LightEmission` 0 = encre, 0,55 = voile, 1 = invisible.

**Blanc** : forme fine (anneau, croissant, étoile) à `Brightness` 1–2, jamais un disque plein. Cœur blanc-chaud : 1–2 couches à `Brightness` 50–150 pendant 0,03–0,1 s seulement.

**Traînée d'étincelle** : `Orientation = VelocityParallel` + `Rotation` −90 pour que la texture suive la direction (selon le sens où la texture est dessinée : vérifier sur la planche) ; avec `Speed` 0 l'orientation ne fait plus rien.

**Temps** (en plus des durées de vie plus haut) :
- la masse d'une explosion (corps, fumée épaisse) peut grandir de 0,25 à 1,35 s **après** l'impact, c'est plus beau que tout à t = 0 ;
- un flash tenu 0,2 s aveugle le lanceur : le garder bref ou le réduire côté joueur local.

**Onde de choc** : un disque `Neon` petit → énorme en ≈ 0,2 s avec `Transparency` 0 → 1 est la couche la plus rentable d'une explosion. Une `Transparency` > 1 dans la courbe fait disparaître la couche **avant** la fin de sa vie. `Color3` > 1 sur un `Decal` le fait « bloomer ».

**Fumée** : teinte-la avec le ciel / la lumière du lieu (bleutée dehors, chaude dans une grotte) ; juge sur les pixels rendus, pas sur la valeur de `Color`.

**Impact frames** : `ColorCorrection` poussé (contraste ou saturation) pendant 1 à 3 images seulement, rare (coup final). La secousse de caméra et le hit-stop sont dans lupo:ressenti-de-jeu (la secousse y retire déjà l'offset de la frame précédente) : ne pas en refaire une ici.

**Beaucoup d'effets à la seconde** (réserve d'objets, voir plus haut) : budget par taille d'effet ≈ petit 70/s, moyen 22/s, gros 9/s ; au-delà, **jeter, ne pas mettre en file** (« drop, don't queue »). Un effet de la réserve garde un **compteur de génération** (+1 à chaque réutilisation) : une `task.delay` / un arrêt programmé vérifie que le compteur n'a pas changé, sinon il coupe l'effet d'un autre.

**Hors partie en cours** : si le module peut tourner en mode édition (aperçu, plugin), mets `Archivable = false` sur ce qu'il crée (dossiers, sons, effets) tant que `RunService.IsRunning()` est faux ; sinon ils se sauvegardent dans le place.

**Planches (flipbook)** : image de 1024 px de large au plus (carrée en grille, 1024×512 en `Custom` 8×4) sans case vide (une case vide = un trou qui clignote dans l'animation) ; `FlipbookLayout` en grille 2×2, 4×4 ou 8×8 (ou `Custom` + `FlipbookSizeX` / `FlipbookSizeY`). **Fumée, explosion ou nuage cartoon animés** : fais-les rendre par Blender avec `flipbook.py` (dans ce dossier) : effets tout prêts en une commande, contrôle automatique, planche à regarder → lis [references/flipbook.md](references/flipbook.md) avant.

**Idée, pas encore dans Lupo** : voir une texture d'effet locale avant de la publier (RoClicks la copie dans `content/textures/vfxpreview/<horodatage>` pour que Studio la lise sans envoi). Aujourd'hui `voir_effet` / `apercus` ne le font pas : une image non publiée n'apparaît pas telle quelle.

## Ambiance (post-effets, dans `Lighting`)
- `Atmosphere` (brume, profondeur), `Bloom` (léger : Intensity ≤ 1, Threshold élevé), `ColorCorrection` (contraste / saturation, teinte d'une zone), `SunRays` (discret), `DepthOfField` (seulement pour un menu ou une cinématique : flou gênant en jeu et coûteux sur téléphone).
- Une zone avec une ambiance différente (grotte, boss) : le client tweene `ColorCorrection` / `Atmosphere` en entrant et remet les valeurs en sortant.
- Réglages de `Lighting` dans le projet : `$properties` du service dans `default.project.json` ou un `.model.json` (voir synchro de Lupo), pas un script qui les écrit au démarrage.

## Performance (téléphones compris)
- Budget : **< 300 particules** vivantes pour un effet courant (≈ `Rate × Lifetime` ou somme des `EmitCount`), quelques milliers au total à l'écran au pire moment.
- Particules grandes et transparentes qui se superposent = lent (surtout plein écran). Préférer moins de particules mieux texturées.
- Pas d'effet en boucle loin du joueur : le désactiver quand le joueur est loin ou quand l'objet est caché.
- Les ombres (`Shadows`) sur des `PointLight` multiples coûtent cher : `Shadows = false` sur les lumières d'effet.
- Tester avec la qualité graphique basse (téléphone) : l'effet doit rester lisible avec moins de particules (Roblox en réduit le nombre tout seul). Pour un gros effet, une variante légère choisie avec `UserSettings().GetService("UserGameSettings").SavedQualityLevel`.
- Chaque émetteur coûte un appel de dessin : 3–5 émetteurs pour un effet fréquent ; un gros effet rare (coup final) peut en avoir beaucoup plus.
- Effets fréquents (tirs, pas) : réserve d'objets. Effets rares : `Clone` à chaque fois suffit.
- Le serveur n'attend jamais l'effet pour appliquer les dégâts.

## Liste de contrôle
- [ ] Effet dans un `.model.json` de `src/shared/Effets/` (pas construit en code), regardé avec `voir_effet`, taille cohérente avec un personnage (~5 studs).
- [ ] Deux planches `voir_effet` : `duree: 0.3, images: 6` (une image toutes les 0,05 s : flash, étincelles, anneau doivent se voir) puis la durée entière (la fumée, et **plus rien** à la fin). Avec la planche par défaut (une image toutes les 0,33 s), un flash de 0,1 s ne se voit jamais.
- [ ] Couches décalées, intensité qui ne fait que baisser, `Trail` texturés.
- [ ] Joué par le client (module `Effets`), le serveur n'envoie qu'un nom + une position.
- [ ] Nettoyé (`Debris` ou arrêt propre), aucune instance laissée dans le Workspace.
- [ ] Budget de particules respecté ; pas de lumière avec ombres pour un effet.
