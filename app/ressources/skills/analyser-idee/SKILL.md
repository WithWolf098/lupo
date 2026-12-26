---
name: analyser-idee
description: À charger quand l'utilisateur veut juger une idée de jeu Roblox, un nom de jeu ou une copie d'un jeu à la mode (« est-ce que mon idée peut marcher ? », « trouve-moi un nom », « Steal a … avec des … », « fais un plan pour surfer la vague » depuis le radar de Lupo), ou demande quelles niches montent. Donne une fiche idée appuyée sur les vraies données (outils marche_roblox et videos_youtube) : concurrents, pourquoi les joueurs aiment le jeu, part du n°1, phase de la tendance, « pourquoi quitter l'original ? », 3 alternatives, noms notés, puis un plan pour sortir vite une version qui a une vraie différence.
---

# Analyser une idée de jeu

But : dire franchement à l'utilisateur si son idée a une place sur Roblox, **avec des chiffres**, et lui proposer mieux si ce n'est pas le cas. Ne jamais deviner le marché : tout chiffre vient de `marche_roblox`.

## 1. Comprendre l'idée (sans question si c'est clair)
Écrire en 3 lignes :
- **Le hook** : une phrase qu'un joueur comprend en voyant l'icône (« Vole des œufs aux autres et fais-les éclore »).
- **La boucle** : ce que le joueur refait sans cesse (récolter → vendre → améliorer…).
- **La tendance d'origine** : le jeu ou le genre dont elle vient (« Steal a Brainrot », « tsunami », « grow a … »).
Si l'idée vient du radar (message « surfer la vague » avec un id de jeu) : `marche_roblox` action `jeu` sur cet id d'abord.
Si elle vient d'un **thème** du radar (message « surfer la vague » sur un thème, avec ses jeux phares) : `marche_roblox` action `chercher` avec les mots du thème, puis `jeu` sur le n°1 et sur le jeune jeu qui monte le plus.

## 2. Mesurer le marché
1. `marche_roblox` action `chercher` avec **2 ou 3 jeux de mots-clés en anglais**, comme les joueurs les taperaient : le genre (« steal a »), le thème (« chicken »), les deux (« steal a chicken »).
2. `marche_roblox` action `tendances` (avec le thème si utile) : jeunes jeux qui montent ; sans thème, aussi les **thèmes qui montent** (jeux additionnés) ; thèmes suivis par l'utilisateur.
3. `marche_roblox` action `jeu` sur le n°1 et sur 1 ou 2 jeunes concurrents qui montent (courbe, estimations).

Lire les résultats ainsi :
- **Concentration** : le n°1 a plus de 80 % des joueurs → marché verrouillé, une copie n'a presque aucune chance (sur ~105 « Steal a ___ », l'original garde ~92 % des joueurs). 50-80 % → il faut une vraie différence. Moins de 50 % → marché ouvert, vérifier qu'il y a assez de joueurs au total.
- **Phase** de la tendance, d'après la courbe et la croissance du radar : **montée** (jeunes jeux en hausse, élan > 1) = le bon moment, aller vite ; **pic** (le n°1 ne monte plus, beaucoup de copies récentes) = trop tard pour une copie ; **déclin** (croissance négative, J'aime en baisse) = seulement si on apporte ce qui manque. Un hit monte en 1 à 4 semaines, reste ~3 mois, puis perd 5 à 15 % par mois.
- **Copies** : nombre de jeux de moins de 60 jours avec les mêmes mots, et combien dépassent 100 joueurs.
- Les estimations « va percer » et « bots » du radar sont des **barèmes de départ, pas des mesures** : le dire. Un pic suspect (bots) ne prouve pas une demande.
- L'historique du radar est parfois court (quelques jours) : le dire quand la croissance est « trop tôt ».

## 2 bis. Comprendre pourquoi ça plaît (vidéos YouTube)
Les chiffres disent **combien** de joueurs, les vidéos disent **pourquoi**. Avec `videos_youtube` :
1. Action `chercher` avec le nom du n°1 ou les mots du thème (en anglais), ordre `vues` sur 30-60 jours. Noter le nombre de vidéos récentes et leurs **vues par jour** : beaucoup de vidéos jeunes qui font des vues = la tendance monte aussi côté YouTube (signal en avance sur les joueurs). Peu de vidéos ou des vues en chute = déjà passé.
2. Action `video` sur 2 ou 3 vidéos (la plus vue, une récente qui monte) : les **commentaires** disent ce que les spectateurs aiment (« le moment où… », « j'adore quand… ») et ce qui manque (« si seulement… », bugs, pay-to-win). C'est la meilleure source pour la question de l'étape 3.
3. Action `regarder` sur **une seule** vidéo, la plus parlante (gameplay plutôt que réaction), si Google Gemini est actif : boucle, hook, moments qui font réagir, critiques, monétisation. Une deuxième seulement si la première n'a pas répondu (chaque vidéo coûte quelques centimes).
Si l'outil répond qu'une clé manque : continuer sans, et le dire en une ligne (« vidéos YouTube : active YouTube dans Réglages → Services »).
Ne pas recopier les vidéos : en tirer 3 à 5 **raisons du succès** et 2 ou 3 **manques** que les joueurs signalent. Un manque répété dans les commentaires est la meilleure différence possible.

## 3. La question qui tranche : « pourquoi un joueur quitterait l'original ? »
Répondre honnêtement en une phrase, en s'appuyant sur les manques vus à l'étape 2 bis. Si la seule réponse est **le thème** (des poules au lieu des œufs, une autre skin), la réponse est **non** : le dire clairement, sans enrober.
Ce qui marche sur Roblox (exemples réels) : le **remix** = une boucle éprouvée ailleurs + traduction Roblox (3D, social, « flex ») — Grow a Garden (ferme + voisins + vol), Dress to Impress (mode + vote). Les dérivés de Brainrot qui ont percé ont **changé la mécanique** (Escape Tsunami For Brainrots : course, ~140 k joueurs ; Swing Obby for Brainrots ~60 k). Fish It a dépassé Fisch quand l'original a déçu. Genres durs sur Roblox : MOBA, stratégie / 4X.

## 4. Trois alternatives
Matrice **tendance × mécanique × thème** : garder la tendance qui monte, changer **au moins 2 des 3**. Proposer exactement 3 pistes, une par façon de faire :
1. **Changer la mécanique** (même thème à la mode, autre façon de jouer : course, obby, défense, coop…).
2. **Croiser 2 genres** qui marchent (ex. tycoon + vol, pêche + collection).
3. **Autre public ou appareil** (plus jeune, joueurs sur téléphone, sessions de 5 minutes, jeu à deux).
Pour chacune : hook en une phrase, ce qui la rend différente, et une recherche `marche_roblox` `chercher` rapide pour vérifier qu'elle n'est pas déjà prise.
Le hook doit se comprendre **sur la miniature sans texte**.

## 5. Noms
- Proposer 12 à 20 noms, puis les vérifier avec `marche_roblox` action `noms` (20 au plus par appel).
- Règles : court (moins de ~25 caractères), anglais simple, contient le mot-clé du genre que les joueurs cherchent, pas d'homonyme populaire (un titre identique qui a des joueurs = refusé), pas de mot risqué (Roblox, Blox, Robux, hack, admin : interdits ou refusés). La recherche Roblox lit le titre et ~160 premiers caractères de la description ; le filtre de noms de Roblox est imprévisible : tester le nom dans Studio.
- Donner les 5 meilleurs avec une note sur 10 et la raison en une ligne.

## 6. La fiche idée
Écrire `Notes/Idees/<Nom court>.md` dans le projet (le dossier s'ouvre dans le panneau Notes de Lupo), en français simple :
```
# <Nom de l'idée> — <date>
Verdict : 🟢 foncer / 🟡 seulement avec la différence ci-dessous / 🔴 abandonner (en une phrase)
Hook · Boucle · Tendance d'origine
Marché : tableau des 5-8 concurrents (joueurs, part, âge, J'aime, croissance)
Concentration · Phase · Copies récentes
Pourquoi les joueurs aiment (3-5 raisons, d'après les vidéos) · Ce qui manque (2-3, d'après les commentaires)
Pourquoi quitter l'original ? <réponse>
Risques (3 au plus)
3 alternatives (hook + différence)
Noms : top 5 notés
Sources : recherches marche_roblox faites (mots-clés, date), vidéos YouTube lues ou regardées (titres + liens)
```
Dans le chat : seulement le verdict, le tableau court et la question « quelle piste on garde ? » (proposer_assets n'est pas utile ici : une question avec des choix suffit).

## 7. Le plan pour sortir vite
Une fois la piste choisie par l'utilisateur, charger `lupo:planifier` et présenter un plan **court** orienté vitesse (une tendance qui monte ne dure que quelques semaines) :
- **Version 1 jouable** (3 à 5 étapes) : seulement la boucle et **la différence**, rien d'autre. Le reste (rebirth, raids, quêtes) attend que le jeu tienne ses joueurs — ces ajouts ne changent rien à une copie.
- **Test rapide** : playtest restreint ou test public limité, puis lire la rétention (skill `lupo:diagnostic`). Pas de gros budget de pub tant que J1 (joueurs qui reviennent le lendemain) n'est pas au moins dans la médiane (≈ 10 %, repères de `lupo:diagnostic`) avec assez de joueurs pour conclure ; une petite campagne pour amener des testeurs est possible avant (`lupo:miniatures-et-pubs`).
- **Icône et miniature** qui montrent le hook sans texte (`lupo:miniatures-et-pubs`) ; nom choisi à l'étape 5.
- Rappeler que le radar suit déjà le thème si l'utilisateur l'ajoute en favori (onglet Radar → vue Favoris → « Suivre un thème »).

## Ton
Direct et chaleureux : un 🔴 bien argumenté vaut mieux qu'un projet de trois semaines sans joueurs. Toujours finir par une piste qui peut marcher.
