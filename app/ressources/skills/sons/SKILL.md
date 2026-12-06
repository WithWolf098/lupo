---
name: sons
description: Sons d'un jeu Roblox en roblox-ts — registre de sons joué par nom côté client (volume, hauteur au hasard, voix simultanées, limite, remplacement), ducking (baisser la musique pendant un son important), niveaux de mastering par catégorie, silence en tête des sons d'interface, musique, stingers, boucles propres, droits d'un audio. À charger dès qu'on ajoute ou règle un son, un clic de bouton, un bruit de pas, une musique, une ambiance, ou qu'on dit « le son est trop fort / trop lent / se répète / ne joue pas ». Complète l'onglet Sons de Lupo (listeSons.json + jouerSon).
---

# Sons (roblox-ts)

Un son se joue **par son nom** (« Clic », « Pièce », « Coup »), jamais par un id écrit dans le code. Le registre de Lupo : `src/shared/listeSons.json` (tenu par l'onglet Sons) + `jouerSon("Nom")` de `src/shared/sons.ts`. S'il manque, le bouton **Préparer les sons** de l'onglet Sons crée les deux fichiers. **Le compléter, ne pas en créer un second.** Ne pas changer les réglages d'une action existante sans demande : l'utilisateur les règle à l'oreille dans l'onglet.

## Le registre : quoi régler par son
| Réglage | Dans `listeSons.json` | Valeur de départ |
|---|---|---|
| niveau | `volume` de chaque son (`Sound.Volume`, 0 à 10, 0,5 = base Roblox) | selon la catégorie (voir mastering) |
| hauteur au hasard (évite l'effet « mitraillette ») | `variation` de l'action : ± cette part de `PlaybackSpeed` (absent = 0) | **0,08** → entre **0,92 et 1,08** |
| limite | `limite` de l'action = au plus **N lectures par seconde** (pas un délai) ; `groupeLimite` partage le compteur entre actions | 8 à 15 pour un son fréquent (pas, tir) |
| voix simultanées | absent de Lupo : voir `jouerAvecVoix` plus bas | 1 à 3 (clic : 1 ; pas : 2) |
| remplacement | absent de Lupo : voir `jouerAvecVoix` | fenêtre de **0,3 s** : un son prioritaire coupe un son plus faible lancé depuis moins de 0,3 s |
- Plusieurs sons dans une action = un tiré au hasard à chaque lecture, selon sa `chance` (plus naturel qu'un seul avec du pitch).
- `jouerSon("Coup", { parent: piece })` joue en 3D ; `{ volume: 0.5 }` et `{ vitesse }` multiplient les réglages. Côté client, chaque son passe dans le `SoundGroup` **`Effets`** (volume réglable par le joueur : `reglerVolumeEffets`).
- **Toujours côté client** : le serveur envoie un nom (« Coup à cette position »), le client joue. Un son qui suit le joueur local (clic, saut) part **tout de suite**, sans attendre le serveur.

Voix et remplacement, autour de `jouerSon` (qui renvoie le `Sound` joué) :
```ts
//@system Sons/Voix — limite de voix et remplacement autour de jouerSon (côté client)
import { jouerSon, OptionsSon } from "shared/sons";

const enCours = new Map<string, Sound[]>();
const debuts = new Map<string, number>();
const FENETRE_REMPLACEMENT = 0.3;

/** Joue `nom` si moins de `voix` copies jouent ; coupe les `plusFaibles` lancés depuis moins de 0,3 s. */
export function jouerAvecVoix(nom: string, voix = 1, plusFaibles: string[] = [], options?: OptionsSon) {
	const actifs = enCours.get(nom) ?? [];
	if (actifs.size() >= voix) return undefined;
	const maintenant = os.clock();
	for (const faible of plusFaibles) {
		if (maintenant - (debuts.get(faible) ?? -math.huge) >= FENETRE_REMPLACEMENT) continue;
		for (const s of [...(enCours.get(faible) ?? [])]) s.Destroy();
	}
	const son = jouerSon(nom, options);
	if (!son) return undefined;
	actifs.push(son);
	enCours.set(nom, actifs);
	debuts.set(nom, maintenant);
	// jouerSon détruit le son à la fin : Destroying couvre fin, remplacement et nettoyage.
	son.Destroying.Once(() => {
		const i = actifs.indexOf(son);
		if (i >= 0) actifs.remove(i);
	});
	return son;
}
```
(`Sound.PlaybackSpeed` change la durée et la hauteur ensemble ; c'est le pitch aléatoire de `variation`.)

## Ducking : baisser la musique sous un son important
Quand un son important joue (victoire, alerte, voix), la musique et l'ambiance baissent, puis remontent doucement : **attaque 80 ms** (descente rapide, le son passe tout de suite), **relâche 700 ms** (remontée lente, pas de « pompage » audible).
```ts
const TweenService = game.GetService("TweenService");

function volumeNormal(groupe: SoundGroup) {
	const v = groupe.GetAttribute("VolumeNormal");
	if (typeIs(v, "number")) return v;
	groupe.SetAttribute("VolumeNormal", groupe.Volume);
	return groupe.Volume;
}

export function duck(groupe: SoundGroup, niveau = 0.4) {
	TweenService.Create(groupe, new TweenInfo(0.08), { Volume: volumeNormal(groupe) * niveau }).Play();
}

export function relacher(groupe: SoundGroup) {
	TweenService.Create(groupe, new TweenInfo(0.7), { Volume: volumeNormal(groupe) }).Play();
}
```
Appeler `duck` quand le son important démarre, `relacher` quand il finit (`Sound.Ended`). Si le joueur change le volume de la musique dans un menu, mettre à jour l'attribut `VolumeNormal`.

## Mastering : niveaux cibles par catégorie
Mesurés sur les fichiers eux-mêmes, avant de les envoyer sur Roblox (dBFS, niveau moyen) :
| Catégorie | Niveau cible |
|---|---|
| Interface (UI) | **−17 dBFS** |
| Effets (SFX) | **−14 dBFS** |
| Ambiance | **−20 dBFS** |
| Musique | **−18 dBFS** |
Ainsi tous les sons d'une catégorie sonnent pareil à `Volume` égal. `Sound.Volume` et `SoundGroup.Volume` sont des multiplicateurs (0 à 10), pas des dB : ne pas y écrire −17. On règle l'équilibre entre catégories par `SoundGroup` (musique et ambiance chacune dans le sien, à côté du groupe `Effets` de Lupo) plutôt que son par son.

## Sons d'interface
- **150 ms de silence au début d'un son = un clic perçu « lent ».** Couper le silence en tête du fichier (ou régler le `debut` du son dans l'onglet Sons, le morceau gardé) : le clic doit sortir à l'instant où le doigt touche.
- Un son de clic par action de même nature (valider, annuler, erreur) : le joueur reconnaît sans regarder.

## Musique
- **Pas de musique aléatoire** : les joueurs la rejettent. Une musique choisie pour chaque lieu ou situation (menu, zone, combat de boss), qui change quand la situation change.
- **Stingers** (courtes phrases : victoire, défaite, niveau gagné) : à mettre **hors du groupe Music**, sinon ils sont baissés avec la musique ou coupés par son crossfade. Les jouer dans le groupe des effets (ou un groupe `Stinger`) et utiliser le ducking ci-dessus.
- **Boucle** : durée = un **nombre entier de mesures** (sinon le saut de reprise s'entend), et un **crossfade de 0,5 s** entre la fin et le début, fait dans le fichier (éditeur audio) : `Looped` ne fond rien. Même durée pour passer d'une musique à l'autre :
```ts
// Crossfade de 0,5 s entre deux musiques d'un même groupe (TweenService : voir ducking).
export function changerMusique(groupe: SoundGroup, ancienne: Sound | undefined, nouvelle: Sound) {
	const cible = nouvelle.Volume;
	nouvelle.Volume = 0;
	nouvelle.Looped = true;
	nouvelle.SoundGroup = groupe;
	nouvelle.Parent = groupe;
	nouvelle.Play();
	const info = new TweenInfo(0.5);
	TweenService.Create(nouvelle, info, { Volume: cible }).Play();
	if (ancienne) {
		const t = TweenService.Create(ancienne, info, { Volume: 0 });
		t.Completed.Once(() => ancienne.Destroy());
		t.Play();
	}
}
```

## Droits d'un audio
**Un audio dont le jeu n'a pas le droit joue en silence**, sans erreur claire. Si « ça ne joue pas » : vérifier d'abord les droits (l'audio doit appartenir à l'utilisateur ou au groupe du jeu, ou être public dans le Creator Store), avant de chercher un bug dans le code. Un son envoyé depuis Lupo (onglet Sons) est déjà au bon propriétaire.

## Liste de contrôle
- [ ] Tous les sons passent par le registre (par nom), aucun id dans le code ; joués côté client.
- [ ] Sons fréquents : `variation` 0,08 (hauteur 0,92–1,08), `limite` par seconde, voix limitées.
- [ ] Niveaux des fichiers : UI −17, SFX −14, ambiance −20, musique −18 dBFS ; chaque catégorie dans son `SoundGroup`.
- [ ] Sons d'interface sans silence en tête (pas de 150 ms perdus).
- [ ] Ducking (80 ms / 700 ms) sous les sons importants ; stingers hors du groupe Music.
- [ ] Musiques choisies par lieu (pas au hasard) ; boucles en mesures entières + crossfade 0,5 s.
- [ ] En cas de silence : droits de l'audio vérifiés.
