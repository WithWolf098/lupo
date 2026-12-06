---
name: equilibrage
description: Régler les chiffres d'un jeu Roblox (prix, gains, XP, niveaux, rebirths, chances de loot) avec des formules simples dans un seul fichier, puis SIMULER la progression d'un joueur type avec Node pour voir combien de temps prend chaque palier avant de toucher au jeu. À charger dès qu'on parle de prix, de courbe d'XP, d'économie, de monnaie, d'améliorations, de rebirth / prestige, de raretés, de taux de drop, ou quand le jeu est « trop dur », « trop facile », « trop lent », « trop rapide », bloquant (soft-lock), ou qu'on règle le rythme des 10 premières minutes ou le tutoriel.
---

# Équilibrage (roblox-ts + simulation)

**Principe : on ne règle pas les chiffres au hasard dans le code, on les simule.** Toutes les valeurs dans un seul fichier, une simulation qui joue à la place du joueur, un tableau de temps que l'utilisateur lit et valide.

## 1. Un seul fichier de chiffres : `src/shared/equilibrage.ts`
Le jeu l'importe (`import { coutAmelioration } from "shared/equilibrage"`) **et** la simulation Node aussi. Pour que Node puisse le lire tel quel :
- **aucun `import`**, aucun service Roblox, aucun `math.*` ni `Math.*` : seulement `+ - * / % **`, des constantes, des fonctions, `type` / `interface` ;
- arrondi vers le bas : `x - (x % 1)` (nombres positifs) ; pas d'`enum`, pas de `namespace` ;
- pas de `.length` / `.size()` ni de méthodes de chaînes (différents entre roblox-ts et Node) : parcourir avec `for…of` ;
- noms interdits par roblox-ts : `table`, `string`, `math`, `game`, `script`… (noms de Luau).
```ts
//@system Économie/Équilibrage — tous les chiffres du jeu (prix, gains, XP, rebirths, chances)

/** Coût de la n-ième amélioration (n = 0 pour la première). Croissance 1,07–1,15 = jeu idle, 1,5–2 = paliers rares. */
export const AMELIORATION = { base: 15, croissance: 1.15, gainParNiveau: 1 };
export function coutAmelioration(n: number): number {
	const x = AMELIORATION.base * AMELIORATION.croissance ** n;
	return x - (x % 1);
}

/** XP pour passer du niveau n au niveau n+1 : polynomiale (douce, lisible). */
export function xpPourNiveau(n: number): number {
	const x = 50 * n ** 1.8;
	return x - (x % 1);
}

/** Rebirth : coût qui grimpe, multiplicateur permanent qui s'additionne (évite l'explosion). */
export const REBIRTH = { coutBase: 1e6, croissance: 3, bonusParRebirth: 0.5 };
export const coutRebirth = (r: number) => REBIRTH.coutBase * REBIRTH.croissance ** r;
export const multiplicateur = (r: number) => 1 + REBIRTH.bonusParRebirth * r;

/** Table de loot pondérée : poids relatifs (pas besoin que le total fasse 100). */
export const OEUF_BASE = [
	{ id: "chat", poids: 60 },
	{ id: "chien", poids: 30 },
	{ id: "dragon", poids: 9 },
	{ id: "licorne", poids: 1 },
];
/** `hasard` entre 0 et 1 (le serveur passe `math.random()`, la simulation `Math.random()`). */
export function tirer<T extends { poids: number }>(liste: readonly T[], hasard: number): T {
	let total = 0;
	for (const e of liste) total += e.poids;
	let r = hasard * total;
	let dernier = liste[0];
	for (const e of liste) {
		dernier = e;
		r -= e.poids;
		if (r < 0) return e;
	}
	return dernier;
}
```
Chances affichées aux joueurs = `poids / total × 100` (obligatoire si le tirage est payant, voir lupo:monetisation). Le tirage se fait sur le serveur.

**Calculateur de chances** (œufs, coffres, tirages) : à lancer avant de montrer une table à l'utilisateur et après chaque changement de poids.
```
node "<dossier de ce skill>/chances.mjs" src/shared/equilibrage.ts OEUF_BASE --prix 250 --gain-minute 40 --chance 2 --sur licorne,huge
```
- Donne pour chaque objet : % à afficher aux joueurs (assez de décimales pour qu'aucun objet possible ne montre 0 %), « 1 sur N », tirages pour l'avoir avec 50 / 90 / 99 % de chances, coût moyen (`--prix`) et temps moyen (`--gain-minute` : monnaie gagnée par minute). Le temps sort dans l'unité du gain donné : gain d'un **vrai joueur** (chiffre de l'utilisateur, statistiques) → temps de vrai joueur ; gain lu dans ta simulation (joueur parfait) → multiplier le temps par 3 à 5.
- Le gain est **fixe** : les bonus qui l'augmentent en route (pets équipés, améliorations, rebirths) ne sont pas comptés, donc le temps affiché est un **pire cas**. Si ces bonus existent, le dire et mesurer le vrai temps avec la simulation (partie 2, une boucle de tirages par graine).
- L'avertissement `MODULE_TYPELESS_PACKAGE_JSON` est sans gravité (comme pour `simuler.mjs`).
- `--chance k --sur a,b` : nouvelle table avec un bonus « chance ×k » sur ces objets (les % changent pour **tous** les objets : ce sont ces % qu'il faut afficher quand le bonus est actif) ; `--json` pour lire le résultat dans un script.
- Repère pour l'utilisateur : « 1 sur 100 » = 63 % de chances seulement en 100 tirages ; il en faut ~460 pour 99 %. Un objet star à « 1 sur 1 000 » avec un œuf à 250 pièces et 40 pièces / min = ~4 jours de jeu simulé : dire si c'est voulu (objet de prestige) ou un mur.

## 2. Simuler : `Equilibrage/simuler.mjs`
Un script **.mjs** hors de `src/` (le compilateur roblox-ts ne le voit pas) qui importe le fichier TypeScript directement — Node 22.18+ lit le TypeScript tout seul :
```js
import { coutAmelioration, AMELIORATION, coutRebirth, multiplicateur } from "../src/shared/equilibrage.ts";

// Joueur type : 1 clic/s de base, achète toujours l'amélioration dès qu'il peut (stratégie « gourmande »).
const PAS = 1; // seconde simulée
let t = 0, argent = 0, niveau = 0, rebirths = 0;
const jalons = [];
const noter = (quoi) => jalons.push({ quoi, minutes: +(t / 60).toFixed(1) });

while (t < 4 * 3600) { // 4 h de jeu
	const gain = (1 + niveau * AMELIORATION.gainParNiveau) * multiplicateur(rebirths);
	argent += gain * PAS;
	while (argent >= coutAmelioration(niveau)) {
		argent -= coutAmelioration(niveau);
		niveau++;
		if ([1, 10, 25, 50, 100].includes(niveau)) noter(`amélioration ${niveau}`);
	}
	if (argent >= coutRebirth(rebirths)) { rebirths++; argent = 0; niveau = 0; noter(`rebirth ${rebirths}`); }
	t += PAS;
}
console.table(jalons);
```
Lancer avec `node Equilibrage/simuler.mjs` (dossier du projet ; l'avertissement `MODULE_TYPELESS_PACKAGE_JSON` est sans gravité : ne pas ajouter `"type": "module"` au package.json). Montrer le tableau à l'utilisateur **avant** de changer le jeu. Pour comparer deux réglages, faire varier une constante dans la simulation (copie locale) et afficher les deux tableaux côte à côte.

Repères (à adapter au genre, à dire à l'utilisateur comme des repères, pas des lois) :
- premier achat en **moins d'une minute** ; plusieurs paliers dans les 10 premières minutes (le joueur doit sentir qu'il avance tout de suite). Si le premier objet voulu coûte plus (ex. œuf à 500 pièces pour 50 pièces / min = 10 min), proposer à l'utilisateur une solution au lieu de laisser le trou : petit achat avant (amélioration, outil), pièces de départ, ou premier œuf moins cher ;
- simulation à tirages (œufs, coffres) : avancer **d'achat en achat** (temps pour atteindre le prix suivant = manque ÷ gain actuel), pas seconde par seconde (trop lent sur 300 graines) ;
- premier rebirth vers **20 à 60 min** de jeu actif ; chaque rebirth suivant un peu plus long, jamais un mur soudain (temps entre deux paliers qui double d'un coup = problème) ;
- un objet « légendaire » à 1 % sort en moyenne en 100 tirages : calculer le temps de jeu que ça représente ;
- les achats Robux font gagner du temps (x2 = deux fois plus vite), ils ne rendent pas le reste du jeu inutile.

Repères de rythme (venant de RoClicks, jeux de clics / collection ; à adapter, pas des lois) :
- **1re victoire ~4 min**, **1re zone 10 à 15 min**, **tier 2 à 20–35 min**, **tier 3 à 50–70 min** ;
- **lull** = bloc de ~5 min sans aucun achat possible : à éviter (ajouter un petit palier, une quête ou un bonus au milieu) ; la simulation doit afficher le plus long intervalle entre deux achats ;
- **upgrade vs copie** : comparer le coût d'un upgrade au coût d'une copie de plus (un exemplaire en plus de l'objet). Un upgrade à 223× le coût pour 5,5× la production est mauvais : personne ne le prendra. Faire sortir ce rapport (coût ÷ gain) pour chaque achat dans la simulation, et viser un rapport qui monte doucement ;
- **les simulations flattent** : le joueur simulé ne s'arrête jamais, n'hésite pas, ne se trompe pas. Un vrai joueur est **3 à 5× plus lent** : multiplier les temps simulés par 3–5 avant de les comparer aux repères (tous les repères de cette section sont des temps de vrai joueur) ;
- **balayage de soft-lock** : lancer la simulation sur ~300 graines de hasard (loot, événements) et vérifier qu'aucune ne finit bloquée (plus rien à gagner ni à acheter, ressource obligatoire introuvable). Montrer le pire cas, pas seulement la moyenne.

### Prestige, rebirth et combat (repères)
- **Pas de prestige pour +10 %** : le joueur perd sa progression, il faut un gain qui se voit (×2 ou une nouveauté), sinon il ne le fait pas ou le regrette.
- Écrire **explicitement** dans le code ce qui survit au prestige (un objet `Account` : monnaie premium, passes, succès, réglages) et ce qui est remis à zéro : tout champ du joueur est dans l'une des deux listes, rien d'« oublié ».
- **Le premier combat est imperdable** (ennemi faible ou joueur renforcé) : le joueur apprend les règles en gagnant.

## 3. Économie : sources et puits
- Lister les **sources** (clics, quêtes, ventes, récompenses quotidiennes, achats Robux) et les **puits** (améliorations, rebirths, consommables, cosmétiques). Sans puits, la monnaie s'accumule et perd son sens (inflation).
- Toute récompense passe par le serveur et une seule fonction (`donner(joueur, montant, raison)`) : facile à mesurer (lupo:statistiques, `LogEconomyEvent`) et à régler.
- Gains hors ligne / récompenses quotidiennes : plafonner (ex. 8 h maximum).

## 4. Grands nombres
- Les nombres de Roblox sont des doubles : entiers exacts jusqu'à ~9 × 10^15 (2^53), au-delà la précision se perd (les petits gains ne s'ajoutent plus). Jusqu'à ~1e300 ça reste utilisable pour un simulateur si on accepte l'arrondi.
- Affichage : `1,2K`, `3,4M`, `5,6B`, `7,8T`, puis `1,2e15` ; une fonction `abreger(n)` dans `src/shared/` (côté jeu, `math.floor` permis car elle n'est pas dans le fichier simulé).
- Au-delà de 1e300 : stocker mantisse + exposant (`{ m: 1.5, e: 412 }`) — à éviter sauf vrai besoin.
- Jamais de NaN ni d'infini dans une sauvegarde (vérifier avant d'écrire).

## 5. Audit des 10 premières minutes et tutoriel
À faire avant de régler la suite (c'est là que se joue la rétention). Repères (RoClicks, pas des lois) :
- **moins de 5 nombres** au HUD pendant les 10 premières minutes (le reste apparaît quand il sert) ;
- **aucune attente de plus de 15 s** sans action possible ;
- **0 invitation d'achat Robux** pendant ces 10 minutes : boutons Robux cachés **jusqu'à 10 min après la fin du tutoriel** (voir lupo:monetisation) ;
- noter dans le tableau de simulation l'heure du 1er achat, du 1er palier et de chaque attente.

Le tutoriel est une **machine à étapes côté serveur** (pas une suite de fenêtres côté client) :
- une étape en cours par joueur, gardée dans sa sauvegarde ; le client affiche l'étape donnée par le serveur ;
- les **actions faites en avance comptent** : si le joueur a déjà acheté l'objet, l'étape « achète l'objet » est validée tout de suite ;
- **objectifs absolus** (« avoir 3 améliorations »), jamais relatifs (« en acheter 3 de plus ») ;
- achat payant dans le tutoriel : `paid[id]` mémorise l'achat déjà fait, jamais redemandé ;
- phrases de 6 mots au plus (voir lupo:interfaces) ; le joueur peut passer le tutoriel.

## 6. Tester en vrai
- Console admin F2 du modèle « Jeu complet » (`donner`, changer un champ) pour sauter aux paliers et vérifier les prix dans le jeu.
- Après publication : pour trancher entre deux réglages, tests A/B **Experiments** de Creator Hub (conditions et durée : lupo:diagnostic).

## Liste de contrôle
- [ ] Tous les chiffres dans `src/shared/equilibrage.ts` (aucun prix en dur ailleurs).
- [ ] `node Equilibrage/simuler.mjs` tourne et le tableau a été montré à l'utilisateur.
- [ ] Pas de mur (temps entre paliers qui saute d'un coup), premier achat < 1 min.
- [ ] Tirages sur le serveur, chances calculées depuis les poids ; `chances.mjs` lancé et le tableau (%, tirages, temps moyen) montré à l'utilisateur.
- [ ] Balayage de ~300 graines sans soft-lock, aucun lull de 5 min, jalons comptés pour un joueur 3–5× plus lent.
- [ ] 10 premières minutes auditées (< 5 nombres, attente < 15 s, 0 invitation Robux) ; tutoriel serveur à objectifs absolus.
