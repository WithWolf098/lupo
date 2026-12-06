---
name: ressenti-de-jeu
description: Ressenti des actions (« game feel », « juice ») d'un jeu Roblox en roblox-ts — secousse de caméra qui s'empile (trauma), recul de caméra, coup de FOV, hit-stop (gel d'animation sur l'impact), pop (bouton / objet qui grossit puis revient), flash blanc du touché, recette d'impact complète. Module prêt GameFeel.ts à copier. À charger dès qu'on fait un combat, un tir, un coup, une explosion, un ramassage, un achat, un niveau gagné, ou qu'on demande un jeu « plus nerveux / plus satisfaisant / moins mou / plus juicy ».
---

# Ressenti de jeu (roblox-ts)

Un coup qui « fait mal » ne vient pas de l'animation seule : c'est **plusieurs petits retours en même temps**, chacun avec son rôle. Ce skill donne le module qui fait la partie caméra / temps / taille ; les particules restent au skill lupo:effets-visuels, les sons au module de sons du projet.

| Retour | Ce qu'il dit au joueur | Fonction |
|---|---|---|
| Flash blanc | « touché » | `flash(cible)` |
| Hit-stop (60–120 ms) | « ce coup compte » | `hitStop(duree, [moi, cible])` |
| Secousse | « à quel point c'est fort » | `secouer(force)` / `secouerDepuis(position)` |
| Recul de caméra | « j'ai tiré / frappé » | `recul(degres)` |
| Coup de FOV | vitesse, puissance (dash, critique) | `coupFov(delta)` |
| Pop | « ça a réagi » (bouton, pièce ramassée, chiffre) | `pop(objet)` |
| Particules + son | « où » | Effets / Sons du projet |

## Installer
1. Copie `GameFeel.ts` (à côté de ce SKILL.md) dans **`src/client/GameFeel.ts`**. Il est **client seulement** (caméra, joueur local).
2. Importe ce qu'il faut : `import { impact, secouer, pop } from "client/GameFeel";` (chemin selon le `baseUrl` du projet, sinon relatif : `"./GameFeel"`).
3. Le serveur ne l'appelle jamais : il valide le coup et prévient (`RemoteEvent`), chaque client joue le ressenti. Le joueur qui frappe le joue **tout de suite** sur son client (pas d'attente du serveur), les autres quand le serveur les prévient.

## Utiliser
```ts
import { impact, secouerDepuis, recul, pop, coupFov } from "client/GameFeel";

// Coup au corps à corps qui touche (côté client de l'attaquant, au moment de l'impact) :
impact("moyen", cibleModel);           // secousse + hit-stop des deux + flash de la cible
Effets.jouer("Impact", point);         // particules (skill effets-visuels)
jouerSon("Coup");

// Explosion : chaque client secoue selon sa distance
secouerDepuis(position, 0.7, 12);

// Arme à feu : petit recul à chaque tir
recul(1.2);

// Ramassage / achat : l'icône du HUD saute
pop(compteurDePieces, 0.2);

// Dash
coupFov(8, 0.35);
```
- **Moment** : sur l'image d'impact, pas au début du geste. Si l'attaque est une animation, mets un marqueur `Impact` dans le `.anim.json` et appelle le ressenti dans `piste.GetMarkerReachedSignal("Impact")`.
- **Doser** : `impact("leger")` pour les coups répétés (sinon c'est fatigant), `"fort"` pour le coup final, le critique, le boss. Une secousse > 0.5 sur chaque coup donne mal au cœur.
- `hitStop` fige les animations seulement (pas la physique ni le serveur) ; mets aussi la cible pour que les deux s'arrêtent ensemble.
- `pop` marche sur un GuiObject (via un `UIScale`), un Model (`ScaleTo`) ou une pièce (`Size`). Pour un objet ancré seulement (un Model qui bouge en physique ne se redimensionne pas bien).
- `flash` crée un `Highlight` bref : Roblox en affiche ~31 au maximum en même temps, donc pas sur 50 ennemis touchés à la fois (flash du plus proche seulement).

## Réglages (en haut du module)
- `SECOUSSE_ANGLE_MAX`, `SECOUSSE_DEPLACEMENT_MAX` : force à trauma = 1. La force réelle = trauma² (les petits coups restent doux).
- `TRAUMA_PERTE_PAR_SECONDE` : vitesse de retour au calme.
- La caméra « applique la différence » (retire son décalage avant le script caméra de Roblox, l'ajoute après) : elle marche avec la caméra normale, une caméra Scriptable ou une cinématique, et ne dérive pas.

## Autres trucs sans animateur
- Chiffre de dégât qui saute (`BillboardGui` + `pop` + tween vers le haut qui s'efface).
- Recul de l'ennemi touché : petite impulsion (`ApplyImpulse` côté serveur pour un PNJ) + `reactionCoup` du skill lupo:animation-procedurale.
- Ralenti du dernier ennemi : `hitStop` plus long (0.3 s) + `coupFov(-6)`, rare.
- Interface : `pop` sur le bouton cliqué, compteur qui défile au lieu de sauter.

## Vérifier
- Compile avec `npx rbxtsc`, puis dans Studio : `rafale` (outil Lupo) pendant un coup pour voir la secousse et le flash ; joue toi-même le coup en playtest si possible.
- Liste : ressenti sur le client seulement ; déclenché au marqueur / à l'impact ; forces différentes entre coup normal et gros coup ; rien ne reste (Highlight détruit, UIScale revenu à 1).
