---
name: mises-a-jour
description: Faire vivre un jeu Roblox publié — choisir la prochaine mise à jour, le rythme, un événement limité dans le temps ou de saison, le calendrier, l'annonce aux joueurs, les notifications — et mesurer si ça a fait revenir du monde. À charger pour « quoi ajouter maintenant ? », « idée de mise à jour », « event de Noël / d'été / Halloween », « comment faire revenir mes joueurs », « annonce de mise à jour », « notifications », « à quel rythme publier ? ».
---

# Mises à jour et événements

**Principe : une mise à jour répond à un problème mesuré ou prolonge ce que les joueurs aiment déjà.** Elle ne répare pas un début de jeu raté : si le retour du lendemain (J1) est fragile, commencer par `lupo:diagnostic`.

## 1. Partir du jeu
Lire avant de proposer : `stats_jeu` (retour J1 / J7 / J30, durée, baisses après les versions publiées), `erreurs_joueurs`, les notes et la mémoire du projet (idées déjà refusées), le code des systèmes existants. Puis demander **si on ne le sait pas** : combien d'heures par semaine l'utilisateur peut y mettre, et seul ou à plusieurs.

| Ce qui va mal ou manque | Mise à jour utile |
|---|---|
| Plantages, bugs, lenteur | Correctifs, **avant** tout contenu |
| J1 bas | Le début du jeu, pas du contenu de fin |
| J1 correct, J7 bas | Objectifs de la semaine, contenu dans les systèmes existants |
| J7 correct, J30 bas | Fin de jeu, collection, échange, classement, groupes |
| Joueurs fidèles qui n'achètent pas | Offre et moment (`lupo:monetisation`), pas plus de contenu |
| Tout est stable | Prolonger la boucle principale, puis un nouveau système |

Trop peu de joueurs pour conclure : le dire, et choisir une petite mise à jour qui améliore la première session.

## 2. Les quatre sortes de mises à jour (doc Roblox)
- **Contenu régulier** : dans les systèmes **qui existent déjà** (pet, arme, carte, quête). Peu de code, peu de risques.
- **Grosse mise à jour** : un nouveau système permanent (échange, guildes, classement, passe de saison). Des semaines à des mois.
- **Confort** : interface, réglages, vitesse. Petit travail, souvent très apprécié.
- **Correctifs**, classés par gravité × joueurs touchés ÷ temps à corriger.

Tout ajout doit se rattacher à la **boucle principale** (ce qu'on fait minute après minute). Sinon, l'abandonner ou le relier.

**Rythme** : la doc de Roblox donne des petites mises à jour toutes les 2 à 4 semaines, des grosses tous les 2 à 3 mois ; certains studios font chaque semaine. Prendre celui que l'utilisateur **peut tenir six mois**. Annoncer moins et tenir. Garder une mise à jour prête d'avance avant de promettre une date.

## 3. Concevoir un événement
1. **But unique** : faire revenir les anciens, amener des nouveaux, ou occuper les fidèles. Un seul.
2. **Thème** en une phrase, qui va avec le jeu.
3. **Activité** : la boucle existante avec une différence visible (ingrédient, ennemi, zone, règle).
4. **Récompense** : un objet voulu, gagnable **en jouant**. Dire s'il reviendra un jour. Jamais une fausse rareté.
5. **Effort demandé** : calculer pour un joueur normal (ex. 20 min par jour, 4 jours sur 7), pas pour le plus assidu. Un jour manqué ne fait pas tout perdre. Un nouveau joueur peut y participer.
6. **Durée** : 7 à 30 jours est la fourchette que Roblox conseille pour ses événements mis en avant. Au-dessous, beaucoup de joueurs ne le voient pas.
7. **Économie** : ce que l'événement donne ne doit pas casser les prix du jeu (`lupo:equilibrage`). Une monnaie d'événement a une fin prévue : la convertir ou l'annoncer.
8. **Après** : ce qui reste, ce qui s'enlève, et ce qui arrive aux objets non réclamés.

Techniquement, demander à Claude : dates lues par le **serveur** (heure UTC), activation sans republier, fin propre, et un moyen de tester avant la date.

Refuser : compte à rebours mensonger, récompense qui n'existe qu'en payant sous pression, tirage payant sans les règles de `lupo:monetisation`, récompense contre un like ou un favori.

## 4. Prévenir les joueurs (règles de Roblox)
| Outil | Limites | Bon usage |
|---|---|---|
| **Événement** (Creator Hub → Engagement → Events & Updates) | 10 en cours ou à venir | Bouton « Notify Me », miniature **différente** de celles du jeu, titre et description exacts |
| **Annonce de mise à jour** | 60 caractères, 1 tous les 3 jours | Une nouveauté précise. « Bug fixes » n'intéresse personne |
| **Notification du jeu** | 13 ans et plus, joueurs qui ont accepté ; 1 par joueur et par jour ; jeu à 100 visites au moins ; arrivée non garantie | Personnelle et utile tout de suite : « You're 2 races away from completing the weekly challenge! » |
| **Mise en avant hors de Roblox** (« Submit for Featuring ») | Proposer 7 jours avant le début, ne plus modifier ensuite | Événement limité ou grosse mise à jour ; choix fait par Roblox |

- **Trending Events** (Charts) : événement public commencé depuis moins de 7 jours, avec 1 000 inscrits au moins. Un petit jeu ne doit pas compter dessus.
- Notifications interdites : publicité déguisée, fausse urgence, faux cadeau, piège à l'achat. Ne jamais obliger à les activer pour jouer. La demande d'autorisation se montre après un bon moment (niveau gagné), pas à l'arrivée ; pas plus d'une fois tous les 30 jours.
- Tous ces textes sont en **anglais** (`lupo:jeu-en-anglais`). Compter les caractères de l'annonce avant de la donner.
- Nouvelles miniatures avec une grosse mise à jour : `lupo:miniatures-et-pubs`.

## 5. Mesurer
Avant de publier, écrire **un** chiffre à regarder et la date où le lire :
- Faire revenir → joueurs revenants par jour, pendant puis **2 semaines après**.
- Amener des nouveaux → nouveaux joueurs, et surtout **leur** J1 et J7.
- Occuper les fidèles → jours de jeu et durée par joueur.

Un pic pendant l'événement est normal ; ce qui compte, c'est le niveau où le jeu **redescend**. Comparer des semaines entières (`stats_jeu` avec `depuis`) et signaler ce qui brouille la lecture : vacances, week-end, pub lancée en même temps, changement de mesure chez Roblox. Un avant / après montre un changement, pas sa cause. Test A/B de Roblox (Experiments) : 14 à 60 jours, à partir d'environ 1 000 joueurs par jour.

Seuil d'arrêt décidé d'avance : ce qui fera refaire, corriger ou abandonner ce type de mise à jour.

## 6. Ce que tu rends
1. **La prochaine mise à jour** : le problème visé (chiffre à l'appui ou « supposition »), le contenu, ce qu'on ne fait **pas**.
2. **Calendrier court** : 3 lignes au plus (prochaine, suivante, grosse), adapté au temps disponible.
3. **Annonce** en anglais, 60 caractères au plus, et le titre de l'événement s'il y en a un.
4. **Mesure** : chiffre, date, seuil.
5. **Demande pour celui qui code** : fichiers ou systèmes touchés, valeurs exactes, comment vérifier.

Proposer une option recommandée et une plus petite. Pas dix idées sans choix.
