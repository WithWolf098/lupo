---
name: diagnostic
description: Analyser les chiffres d'un jeu Roblox publié (rétention J1/J7/J30, durée des parties, départs dans la première minute, entonnoir du tutoriel, plantages, payeurs, miniatures) comme un studio, trouver LE problème qui fait partir les joueurs, le corriger dans le code roblox-ts ou dans Creator Hub, puis vérifier plus tard que la correction a marché. À charger dès qu'on parle de « pourquoi les joueurs partent », « analyse mon jeu », améliorer la rétention, le jeu ne marche pas / ne rapporte rien, peu de joueurs, mauvais chiffres, ou qu'on montre des chiffres ou une capture du tableau Analytics de Creator Hub.
---

# Diagnostic d'un jeu (chiffres → problème → correction → vérification)

**Principe : un seul problème à la fois, le plus en amont d'abord, et jamais de conclusion sans assez de joueurs.** Ce skill sert à LIRE les chiffres et à CORRIGER le jeu ; pour POSER les mesures dans le code (module `Stats`, entonnoirs, économie), charger lupo:statistiques.

## 1. Récupérer les chiffres
**D'abord l'outil `stats_jeu`** (Lupo lit les chiffres chez Roblox avec la clé de l'utilisateur) : résumé de la période avec marges d'erreur et repères, plateformes, sources, pays, images/s et plantages **par version publiée** (dernière contre précédente), ce que le jeu envoie avec AnalyticsService (**entonnoirs et plus grosse fuite**, économie gagné / dépensé / achats, événements perso), premier problème calculé, dates marquées (dont chaque nouvelle version vue chez Roblox) et avant / après. `jours` change la période, `depuis` (« AAAA-MM-JJ ») compare avant / après une date, `parJour: true` donne le tableau jour par jour. L'utilisateur voit les mêmes chiffres dans l'onglet **Statistiques** de Lupo. Le « premier problème » de l'outil est un calcul automatique : le confirmer avec les chiffres et le code.

Si l'outil répond que le projet n'est pas relié, que la clé manque ou n'a pas la permission `universe.analytics`, ou s'il manque un chiffre (entonnoir, économie, événements perso : le jeu ne les envoie pas encore → proposer lupo:statistiques) : les chiffres viennent de **Creator Hub → Creations → le jeu → Analytics** (pages Retention, Engagement, Monetization, Acquisition, Performance, Funnels / Economy / Custom events). L'utilisateur colle les chiffres ou envoie des captures. Demander, dans cet ordre, **sur les 14 à 28 derniers jours** :
1. Joueurs actifs par jour (DAU) et nouveaux joueurs par jour : sans eux, impossible de juger le reste.
2. Rétention **J1, J7, J30** (et le repère « jeux similaires » affiché par Creator Hub s'il y est).
3. Durée moyenne d'une partie et temps de jeu par joueur et par jour.
4. Acquisition : impressions → clics → parties (taux de lancement après avoir vu le jeu).
5. Entonnoir des premiers pas (si lupo:statistiques est en place) : % de joueurs à chaque étape.
6. Performance : plantages, sorties mémoire (OOM), FPS, **par plateforme et par version**.
7. Argent : % de payeurs, revenu moyen par joueur et par payeur, **répartition par pays**.

Lire aussi `Diagnostic/journal.md` à la racine du projet s'il existe : corrections déjà faites et ce qu'il fallait revérifier. S'il manque alors que l'utilisateur parle d'une correction passée : lui demander ce qui a changé et la date de publication (le panneau **Versions** de Lupo montre les versions publiées, marquées d'une plume), et l'écrire dans le journal.

Ne jamais inventer un chiffre manquant : dire lequel manque et où le trouver. Un chiffre marqué « pas significatif » ou « estimé » par Roblox ne sert pas à conclure. Si c'est **le** chiffre qui décide (ex. les plantages par plateforme), le demander avant de corriger ; on peut annoncer la correction prévue « si c'est confirmé ».

## 2. Juger (bon, moyen, mauvais)
Repères (GameAnalytics, plus de 500 jeux Roblox, 2025-2026 ; le repère « jeux similaires » de Creator Hub passe avant) :

| Chiffre | Fragile | Jeu moyen (médiane) | Très bon (top 1 %) |
|---|---|---|---|
| J1 | < 8 % | ≈ 10 % | ≥ 22 % |
| J7 | < 1 % | ≈ 1,6 % | ≥ 9 % |
| J30 | < 0,3 % | ≈ 0,5 % | ≥ 4,7 % |
| Durée médiane d'une partie | 0–6 min | 7–18 min | ≥ 19 min (les « hits ») |

- Creator Hub donne souvent une durée **moyenne** : elle est plus haute que la médiane (quelques très longues parties la tirent). Une moyenne de 4 min veut donc dire une médiane encore plus basse.
- Nouveaux joueurs par jour ÷ joueurs actifs par jour : au-dessus de ~50 %, presque personne ne revient (le jeu vit des nouveaux).
- Parties de moins de 60 s et % de payeurs : pas de repère public fiable. Comparer au repère « jeux similaires » de Creator Hub et à l'évolution du jeu lui-même dans le temps.

Ce que l'algorithme de Roblox regarde (doc officielle « Discovery ») : lancer le jeu après l'avoir vu, **partir vite à la première partie (signal négatif, suivi en deux tranches : moins de 60 s, et 61 à 180 s)**, jours de jeu (J1, J2-7, J8-28), temps de jeu (compté jusqu'à 60 min par jour) ; ensuite le jeu entre amis, les parties qualifiées, les jours avec dépense et les Robux dépensés. Ce sont des moyennes par joueur : un petit jeu où les joueurs restent n'est pas pénalisé. Les joueurs venus des pubs n'y comptent pas.

### Assez de joueurs pour conclure ?
- Marge d'erreur d'un pourcentage `p` mesuré sur `n` joueurs : `±1,96 × √(p(1−p)/n)`. Exemple : J1 = 20 % sur 200 nouveaux joueurs → ±5,5 points (donc « entre 14,5 % et 25,5 % »).
- Joueurs nécessaires **par période** pour voir un écart de `d` points : `n ≈ 16 × p(1−p) / d²`. Avec J1 = 20 % : +10 points → 260 ; +5 → 1 000 ; +2 → 6 400.
- **Comparer deux groupes** (avant / après, téléphone / PC) : marge de l'écart `±1,96 × √(p1(1−p1)/n1 + p2(1−p2)/n2)`. Si l'écart mesuré est plus petit que cette marge, on ne peut pas conclure. Exemple : 15 % sur 70 joueurs contre 22 % sur 65 → écart 7 points, marge ±13 points → pas de conclusion. Demander le nombre de joueurs de chaque groupe (ne pas le deviner).
- Si la marge est plus grande que l'écart qu'on cherche : écrire **« pas assez de données pour conclure »**, et dire combien de nouveaux joueurs il faut encore. C'est une bonne réponse, pas un échec.
- Jeu tout neuf : certaines pages de Creator Hub restent vides tant que le jeu n'a pas eu ~10 joueurs par jour pendant 7 jours (DevForum) ; les rapports IA de Roblox demandent 1 000 joueurs par jour.

## 3. Trouver LE problème
Parcourir **dans cet ordre** et s'arrêter au premier qui va mal (un problème en amont fausse tout ce qui suit) :

| # | Où regarder | Signe | Cause probable |
|---|---|---|---|
| 1 | Technique | Plantages / OOM en hausse, FPS < 30 sur mobile, J1 téléphone sous les 2/3 du J1 PC (écart plus grand que la marge), pic après une mise à jour | Map trop lourde, fuite mémoire, script lourd à chaque image, bug de la dernière version |
| 2 | Découverte | Beaucoup d'impressions, peu de clics ; exposition réduite signalée dans Creator Hub | Miniature par défaut ou peu claire, titre trompeur, jeu trop proche d'un autre |
| 3 | Premières minutes | Beaucoup de parties de moins de 60 s, ou de 61 à 180 s | Promesse de la miniature non tenue, chargement long, rien à faire tout de suite, écran bloquant au spawn |
| 4 | Premiers pas / J1 | J1 bas ; une étape de l'entonnoir perd beaucoup plus que les autres | Tutoriel long ou à lire, objectif flou, première récompense trop tard, étape bloquante ou buggée |
| 5 | J1 → J7 | J1 correct, J7 s'effondre (J7/J1 très bas) | Plus d'objectif à court / moyen terme, contenu vite épuisé, difficulté mal dosée |
| 6 | J7 → J30 | J7 bon, J30 mauvais | Pas de contenu de fin, pas de raison sociale de revenir, pas de mises à jour |
| 7 | Argent | Joueurs fidèles mais 0 ou très peu de payeurs ; payeurs qui n'achètent qu'une fois ; monnaie qui s'accumule | Boutique invisible ou offre trop tard, rien de désirable, pas d'achat répétable, pas assez de puits |

Avant de conclure sur l'argent : regarder **les pays** (certains pays où Roblox envoie beaucoup de joueurs paient très peu ; ce n'est alors pas le jeu). Avant de conclure après une mise à jour : week-end, vacances scolaires, pub lancée, mise en avant par Roblox changent les chiffres sans que le jeu y soit pour rien.

On corrige le premier problème trouvé, mais on **cite en une ligne la fuite suivante** (« à regarder ensuite : l'entonnoir perd 44 % avant la première récompense ») en disant si le premier problème peut l'expliquer en partie.

Puis **lire le code** de l'endroit concerné (tutoriel, boutique, `src/shared/equilibrage.ts`…) pour relier le chiffre à la cause exacte, et dire à l'utilisateur en 3 lignes : le chiffre, la cause probable, la correction proposée (en distinguant ce qui est prouvé par les chiffres de ce qui est une supposition).

## 4. Corriger
Proposer **une correction (deux au maximum)**, celle qui vise la plus grosse fuite. Pour un gros changement, charger lupo:planifier. Renvoyer vers le skill du domaine : lupo:interfaces / lupo:images-interface (écrans), lupo:effets-visuels (récompense), lupo:monetisation (boutique), lupo:equilibrage (chiffres du jeu), lupo:serveur-securise (sauvegarde).

### Technique
- Viser 60 FPS (16,7 ms par image) ; tester sur un téléphone bas de gamme (Studio surestime la mémoire).
- `StreamingEnabled` sur la map (`ModelStreamingBehavior = Improved`), `WaitForChild` côté client.
- Ce que le client n'utilise pas va dans `ServerStorage` (tout `ReplicatedStorage` est chargé par chaque joueur).
- Une tâche lourde est découpée (≈ 5 ms par image, `task.wait()` entre les morceaux) ; `Disconnect()` les connexions inutiles.
- Pas de `ContentProvider:PreloadAsync` sur tout le Workspace (ça rallonge le chargement) : seulement les quelques images / sons du premier écran.
- Bug après une mise à jour : proposer un retour arrière (Creator Hub → Places → Version History → Restore, puis publier et **redémarrer les serveurs**) pendant qu'on corrige.

### Découverte (dans Creator Hub, l'agent prépare, l'utilisateur publie)
- Jamais la miniature par défaut (sinon : aucune recommandation sur l'accueil). 2 à 5 miniatures 1920×1080, fidèles au vrai jeu, l'essentiel loin du bas de l'image ; Roblox teste lui-même laquelle marche le mieux. En garder plusieurs actives et n'en changer qu'avec une grosse mise à jour. Critique d'image, icône, pubs : `lupo:miniatures-et-pubs`.
- Titre et description sans promesse de Robux ni mots-clés sans rapport (Roblox réduit alors l'exposition).

### Première minute et premiers pas (J1)
- Le joueur doit **s'amuser en moins de 5 minutes** (doc Roblox), jouer dès le spawn, et recevoir une première récompense très tôt.
- Tutoriel **joué, pas lu** : déclenché par le jeu (entrer dans une zone, ramasser un objet), phrases courtes, on agit d'abord et on explique après. Pas de long texte ni d'histoire non sautable au début ; ne pas bloquer tout le jeu derrière l'étape 1.
- Montrer le chemin : objectif écrit dans le HUD, traînée (Beam) vers l'objectif, surbrillance (Highlight) sur l'objet à utiliser.
- **Indice seulement pour les joueurs bloqués** (exemple de Roblox : la majorité trouve en moins de 10 s, l'aide apparaît à 11 s pour les autres).
- Finir le tutoriel sur un moment de joie (récompense + effet + son). Revenant : tutoriel sauté (étapes gardées dans le profil).

```ts
//@system Accueil/Aides — traînée vers l'objectif et surbrillance pour les joueurs bloqués (client)

const Players = game.GetService("Players");

/** Traînée du joueur vers `cible`. Renvoie la fonction qui l'enlève. À rappeler après une réapparition (CharacterAdded). */
export function guider(cible: BasePart): () => void {
	const racine = Players.LocalPlayer.Character?.FindFirstChild("HumanoidRootPart");
	if (!racine || !racine.IsA("BasePart")) return () => {};
	const depart = new Instance("Attachment");
	depart.Parent = racine;
	const arrivee = new Instance("Attachment");
	arrivee.Parent = cible;
	const trainee = new Instance("Beam");
	trainee.Attachment0 = depart;
	trainee.Attachment1 = arrivee;
	trainee.FaceCamera = true;
	trainee.Width0 = 1;
	trainee.Width1 = 1;
	trainee.TextureSpeed = 1; // texture de flèches (bibliothèque d'assets) qui défile vers la cible
	trainee.Color = new ColorSequence(Color3.fromRGB(255, 220, 80));
	trainee.Parent = racine;
	return () => {
		trainee.Destroy();
		depart.Destroy();
		arrivee.Destroy();
	};
}

/** Surbrillance sur `cible` si l'étape n'est pas faite au bout de `delai` secondes. Appeler la fonction renvoyée quand l'étape est faite. */
export function aideSiBloque(cible: Model | BasePart, delai = 10): () => void {
	let faite = false;
	let aide: Highlight | undefined;
	task.delay(delai, () => {
		if (faite || !cible.Parent) return;
		aide = new Instance("Highlight");
		aide.FillTransparency = 0.6;
		aide.OutlineColor = Color3.fromRGB(255, 220, 80);
		aide.Parent = cible;
	});
	return () => {
		faite = true;
		aide?.Destroy();
	};
}
```
Pour un bouton d'écran (Highlight ne marche pas sur une interface) : contour qui pulse ou flèche qui rebondit, avec le même délai.

### J1 → J7 et J30
- Toujours un objectif visible **à court** (la minute), **moyen** (la session) et **long terme** (la semaine) : quêtes, paliers, collection.
- J30 bas = surtout **manque de contenu de fin** (doc Roblox) : collection à compléter (Adopt Me : 4 animaux → Neon → Mega-Neon), classements, troc, guildes, tournois, rebirth.
- Rythme tenable : petite mise à jour toutes les 2 à 4 semaines, grosse tous les 2 à 3 mois, un thème par mise à jour (Grow a Garden a abandonné l'événement chaque semaine : trop dur, joueurs lassés). Choisir, annoncer et mesurer une mise à jour ou un événement : `lupo:mises-a-jour`.
- Récompense quotidienne : utile seulement si elle sert le cœur du jeu (un test A/B public n'a montré aucun effet sinon). Série courte (cycle de 7 jours) qui **pardonne un jour raté** :

```ts
// Dans le profil (voir lupo:serveur-securise) : serie: number (défaut 0), serieDernierJour: number (défaut 0)
const JOUR = 24 * 60 * 60;

/** Renvoie le jour de série (1, 2, 3…) à récompenser, ou undefined si déjà récupérée aujourd'hui. Un jour raté est pardonné. */
export function recupererSerie(profil: { serie: number; serieDernierJour: number }): number | undefined {
	const aujourdhui = math.floor(os.time() / JOUR);
	const ecart = aujourdhui - profil.serieDernierJour;
	if (ecart <= 0) return undefined;
	profil.serie = ecart <= 2 ? profil.serie + 1 : 1;
	profil.serieDernierJour = aujourdhui;
	return profil.serie;
}
// Récompense : RECOMPENSES[(serie - 1) % RECOMPENSES.size()] (tableau de 7 dans src/shared/equilibrage.ts)
```

### Argent (détails dans lupo:monetisation)
- 0 payeur : offre de bienvenue petite et utile, boutique visible depuis l'écran principal (mais rien de payant proposé pendant les 10 premières minutes, voir lupo:monetisation), plusieurs prix dont un petit pack de départ, proposer l'achat **au moment où il sert**.
- Payeurs qui n'achètent qu'une fois : Game Passes pour les avantages durables, produits Robux pour le répétable (monnaie, boosts) ; élargir autour des meilleures ventes.
- Monnaie qui s'accumule : ajouter des puits (améliorations au coût croissant, cosmétiques, rebirth) et vérifier avec la simulation de lupo:equilibrage.
- **Interdit ou à refuser même si l'utilisateur le demande** : coffre / œuf payant sans les pourcentages exacts affichés avant l'achat (+ `PolicyService`, voir lupo:monetisation), fausse promo permanente, faux compte à rebours, fausse rareté, pression d'achat sur des enfants.

## 5. Vérifier plus tard
Après la correction, écrire dans `Diagnostic/journal.md` (créer le dossier s'il manque) :
```md
## 2026-11-22 — Tutoriel : aide sur l'étape 3
- Avant : J1 9 % (420 nouveaux joueurs sur 14 j), étape 3 de l'entonnoir : 61 % → 38 %.
- Changé : surbrillance à 10 s sur l'enclos + objectif dans le HUD.
- Mesure ajoutée : aucune (entonnoir déjà en place).
- Revenir voir : quand ≥ 400 nouveaux joueurs sont arrivés après la publication (≈ 14 jours). Comparer l'étape 3 et le J1 des joueurs arrivés après.
```
- Si la mesure qui prouverait l'effet n'existe pas encore, l'ajouter maintenant avec lupo:statistiques.
- Comparer **des joueurs arrivés avant / après** la publication (même durée, 14 jours contre 14 jours), pas un jour contre un jour : `stats_jeu` avec `depuis` = date de publication le fait (verdict « pas assez de données » si l'écart est dans la marge). Le titre `## AAAA-MM-JJ — …` du journal devient une date marquée sur les courbes de l'onglet Statistiques. J1 se lit 2 jours après la fin de la période, J7 8 jours après.
- Ne pas changer autre chose dans la même zone pendant ce temps, sinon on ne saura pas ce qui a marché.
- Tests A/B (Creator Hub → Experiments, `ConfigService`) : seulement pour un jeu à plus de 1 000 joueurs par jour, sur au moins 14 jours.
- Dire à l'utilisateur, à la fin, **quoi publier et quand revenir** avec les chiffres.

## Liste de contrôle
- [ ] Chiffres demandés dans l'ordre ; aucun chiffre inventé ; nombre de joueurs vérifié avant de conclure.
- [ ] Problèmes parcourus dans l'ordre (technique → découverte → première minute → J1 → J7 → J30 → argent), arrêt au premier qui va mal.
- [ ] Code concerné lu avant de proposer ; une correction, deux au maximum.
- [ ] Prouvé par les chiffres et supposition clairement séparés dans l'explication.
- [ ] Aucune pratique d'achat trompeuse.
- [ ] `Diagnostic/journal.md` mis à jour avec la date de retour.
