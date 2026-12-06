---
name: animations-personnage
description: Créer une animation de personnage Roblox (coucou, marche, attaque, saut, danse, emote…) en JSON que l'utilisateur voit tout de suite, en 3D, dans Lupo (mannequin R15 ou R6, lecture, ralenti, image par image), puis l'utiliser dans le jeu après le clic « Mettre en jeu » (rbxassetid). À utiliser dès qu'on demande une animation du corps d'un personnage, avant tout autre outil.
---

# Animations de personnage

Tu écris l'animation dans un fichier **`Animations/<Nom>.anim.json`** du projet, puis tu l'ouvres avec **`montrer_modele`** (donne le chemin du fichier). L'utilisateur la voit en boucle sur un mannequin 3D, avec lecture/pause, vitesses (1×, 0.5×, 0.25×, 0.1×), barre de temps image par image (30 images/s) et trajectoires des mains et des pieds. **L'aperçu se met à jour tout seul à chaque enregistrement** : corrige le fichier selon ses remarques, sans rouvrir.

**Pour voir toi-même l'animation, utilise `voir_animation`** (même fichier) : tu reçois une planche d'images du mannequin à plusieurs instants (caméra fixe, grille = sol, 1 case = 1 stud) et des mesures en texte (hauteur du bassin, des mains et des pieds, passage sous le sol, raccord de la boucle). `montrer_modele` ne te renvoie aucune image : c'est pour l'utilisateur.

Les effets, les sons et la caméra ne sont pas dans ce format (animation du corps seulement). L'aperçu reproduit Roblox (mêmes rigs, mêmes easings, mesurés dans Studio).

Un mouvement qui dépend du jeu en direct (se pencher selon la vitesse, être repoussé du côté du coup, tête qui suit le joueur, aile qui bat) ne s'écrit pas en `.anim.json` : skill lupo:animation-procedurale (code, par-dessus l'animation, rien à publier). Pour le ressenti de l'impact d'une attaque (secousse, hit-stop, flash) : skill lupo:ressenti-de-jeu, appelé au marqueur `Impact`.

## Mettre en jeu

Quand l'utilisateur est content, **c'est lui** qui clique sur **« Mettre en jeu »** dans l'aperçu (tu ne peux pas publier toi-même). Lupo fabrique la vraie animation Roblox, la publie sur son compte (ou son groupe), puis écrit dans le fichier :

```json
"roblox": { "assetId": "1234567890", "envoyeLe": "…", "empreinte": "…" }
```

- Relis le fichier pour trouver l'`assetId`, puis joue l'animation dans le code du jeu (roblox-ts) :
  ```ts
  const animation = new Instance("Animation");
  animation.AnimationId = "rbxassetid://1234567890";
  const animator = humanoid.FindFirstChildOfClass("Animator") ?? new Instance("Animator", humanoid);
  const piste = animator.LoadAnimation(animation);
  piste.Play();
  ```
  Charge la piste une seule fois et garde-la (ne pas rappeler `LoadAnimation` à chaque clic). Un `marqueur` de keyframe se capte avec `piste.GetMarkerReachedSignal("Nom")`.
- Ne modifie jamais le champ `roblox` toi-même. Si tu changes l'animation après publication, l'aperçu indique « modifiée depuis » : demande à l'utilisateur de cliquer à nouveau sur « Mettre en jeu » (nouvel id), puis remplace l'ancien id dans le code.
- L'animation ne se joue dans un jeu publié que si elle appartient au propriétaire du jeu (le même compte, ou le même groupe).
- `priorite` (facultatif) : `Core`, `Idle`, `Movement`, `Action` (défaut), `Action2`…`Action4`. Une animation de priorité plus haute passe devant celles du personnage (marche, repos).

## Format

```json
{
  "nom": "Coucou",
  "rig": "R15",
  "boucle": true,
  "duree": 2,
  "keyframes": [
    { "t": 0,   "poses": { "RightUpperArm": { "rot": [0, 0, 0] } } },
    { "t": 0.4, "poses": { "RightUpperArm": { "rot": [0, 0, 160], "easing": "Cubic", "sens": "Out" } } },
    { "t": 2,   "poses": { "RightUpperArm": { "rot": [0, 0, 0] } } }
  ]
}
```

- `rig` : `"R15"` (par défaut) ou `"R6"` (seulement si le jeu utilise R6).
- `duree` en secondes (par défaut : le `t` du dernier keyframe). `boucle` : `true` pour marche, course, repos ; `false` pour un coup, un saut.
- Chaque keyframe : `t` (secondes) + `poses`. Une pose porte le **nom de la pièce déplacée** (voir plus bas). `rot` = `[x, y, z]` en **degrés** (0 = position de repos), `pos` = `[x, y, z]` en studs (rarement utile, surtout pour le bassin : `LowerTorso` en R15, `Torso` en R6).
- Une pièce absente d'un keyframe n'y est pas imposée : elle continue entre ses keyframes voisins. Avant son premier keyframe et après son dernier, elle reste figée à cette pose.
- Pour une **boucle sans saut**, le dernier keyframe (`t` = `duree`) reprend les poses du premier.
- `easing` : `Linear` (défaut), `Cubic`, `Elastic`, `Bounce`, `Constant`. `sens` : `In`, `Out`, `InOut`. Comme dans Roblox, il règle le mouvement **qui part de ce keyframe vers le suivant** (pas celui qui y arrive). Les noms sont ceux de Roblox, qui ne suivent pas toujours l'usage :
  - `Cubic` + `InOut` : départ et arrivée en douceur (mouvement naturel, le plus utile) ;
  - `Cubic` + `In` : **part vite et freine** (coup, geste qui se pose) ; `Cubic` + `Out` : part lentement et accélère (élan, chute) ;
  - `Elastic` + `Out` : dépasse puis revient en vibrant ; `Bounce` + `Out` : rebondit à l'arrivée ;
  - `Constant` + `Out` : reste figé jusqu'au keyframe suivant puis saute (pose « clac ») ; `Constant` + `In` : saute tout de suite.

## Pièces

**R15** : `LowerTorso` (bassin), `UpperTorso`, `Head`, `LeftUpperArm`, `LeftLowerArm`, `LeftHand`, `RightUpperArm`, `RightLowerArm`, `RightHand`, `LeftUpperLeg`, `LeftLowerLeg`, `LeftFoot`, `RightUpperLeg`, `RightLowerLeg`, `RightFoot`.
**R6** : `Torso`, `Head`, `Left Arm`, `Right Arm`, `Left Leg`, `Right Leg` (avec les espaces).

Un nom inconnu affiche une erreur dans l'aperçu, avec la liste des noms possibles.

## Sens des rotations (le personnage regarde vers l'AVANT)

Rotation de +60° autour de chaque axe, mesurée dans Lupo :

**R15** (même chose pour la partie haute et basse d'un membre) :
- Bras et jambes : `X+` = le bout part vers **l'avant** ; `X−` vers l'arrière. `Z` écarte : bras/jambe **droit(e)** `Z+` = vers l'extérieur, **gauche** `Z+` = vers l'intérieur (donc `Z−` pour écarter le côté gauche). `Y` = vrille du membre.
- Coude, genou : plier = `X+` pour le coude (l'avant-bras monte vers l'avant), `X−` pour le genou (le mollet part vers l'arrière).
- `UpperTorso`, `LowerTorso`, `Head` : `X+` = se penche vers l'**arrière**, `X−` = vers l'avant ; `Z+` = penche à droite du personnage (côté `Right`) ; `Y` = tourne sur lui-même.

**R6** (les axes sont tournés, ne pas supposer comme en R15) :
- Bras et jambes : `Z+` = **avant** pour le droit, **arrière** pour le gauche (donc `Z` de signe contraire pour balancer les deux côtés dans le même sens) ; `X−` = écarte le bras ou la jambe sur le côté (`X+` le ramène vers le corps), pareil à gauche et à droite ; `Y` = vrille.
- `Torso`, `Head` : `X+` = penche vers l'**avant**, `Y+` = penche sur le côté, `Z+` = tourne sur lui-même.

En cas de doute, **regarde avec `voir_animation`** (de face pour un bras qui monte, de profil pour avant/arrière) : essaie, regarde, corrige.

## Méthode

1. Garder le geste lisible : 3 à 8 keyframes pour un geste, plus pour un cycle de marche ; 2 à 4 pièces qui bougent d'abord, puis du détail (tête, torse qui accompagne, mains).
2. Anticipation, geste, retour : un petit mouvement contraire avant le geste, un temps d'arrêt à la fin.
3. Marche / course : bras opposés aux jambes, bassin (`pos` y) qui monte et descend deux fois par cycle, boucle de 0,6 à 1 s.
4. Après chaque jet : **`voir_animation`** (8 images ; de profil pour un saut ou un coup), vérifie que le geste se lit, que rien ne traverse le corps ni le sol (« plus bas » < 0 = sous le sol), que le timing est bon ; pour un instant précis (impact, sommet), repasse avec `temps`. Corrige, revérifie, puis seulement ouvre l'aperçu pour l'utilisateur avec `montrer_modele`. Ne dis jamais « c'est bon » sans l'avoir regardée.
