---
name: roblox-ts
description: Règles et pièges du TypeScript compilé en Luau par roblox-ts (rbxtsc) pour les jeux Roblox de Lupo — ce qui n'existe pas par rapport au JavaScript, constructeurs Roblox, vérification de types, services, typage de l'arbre du jeu, paquets @rbxts, interop Luau. À utiliser avant d'écrire ou de corriger n'importe quel fichier .ts/.tsx d'un projet qui a un tsconfig.json.
---

# roblox-ts : écrire du TypeScript qui compile pour Roblox

roblox-ts n'est **pas** du JavaScript : c'est TypeScript transformé en Luau. Beaucoup d'API du web n'existent pas. Toujours vérifier avec `npx rbxtsc` (et `npm install` d'abord si `node_modules/` manque).

## Structure d'un projet Lupo
- `src/server/` → ServerScriptService, `src/client/` → StarterPlayerScripts, `src/shared/` → ReplicatedStorage (import `"shared/…"`).
- Projet à plusieurs places (`src/shared/listePlaces.json` existe) : `src/places/<Nom>/server|client` = code de cette place seulement (Studio : `ServerScriptService.Places.<Nom>`, `StarterPlayerScripts.Places.<Nom>`) ; le reste va dans toutes les places. Ne jamais modifier `listePlaces.json` ni les nœuds `Places` de `default.project.json` à la main (Lupo les tient à jour).
- `nom.server.ts` = Script, `nom.client.ts` = LocalScript, `nom.ts` = ModuleScript.
- `out/` et `include/` sont générés : ne jamais les modifier.
- Première ligne de chaque fichier : `//@system Catégorie/Nom — description` (carte du jeu de Lupo).

## Ce qui n'existe pas (et quoi utiliser)
| JavaScript | roblox-ts |
|---|---|
| `null` | `undefined` (ex. `part.Parent = undefined`) |
| `==`, `!=` | `===`, `!==` uniquement |
| `any` | refusé par le compilateur → `unknown` puis `typeIs` |
| `typeof x === "number"` (valeur) | `typeIs(x, "number")` (réduit le type) ; `typeOf(x)` donne le nom sans réduire |
| `console.log` | `print`, `warn`, `error` |
| `setTimeout`, `setInterval` | `task.delay(s, fn)`, `task.spawn(fn)`, `task.wait(s)` |
| `JSON.parse/stringify` | `HttpService.JSONDecode/JSONEncode` |
| `Object.keys/values/entries/assign` | `for (const [k, v] of pairs(obj))`, ou une `Map` |
| `arr.length`, `str.length`, `map.size` | `arr.size()`, `str.size()`, `map.size()` |
| `str.toUpperCase()` | `str.upper()` / `str.lower()` (noms Luau) ; `split` marche |
| `Date`, `fetch`, `window`, `document` | `os.time()`, `os.clock()`, `DateTime`, `HttpService` (serveur) |

- Les tableaux sont indexés **à partir de 0** côté TypeScript (le compilateur ajoute 1). Ne pas mélanger avec des tables Luau indexées à 1 venues de l'API sans y penser.
- `filter`, `map`, `reduce`, `find`, `some`, `every`, `includes`, `forEach` existent sur les tableaux.
- La vérité suit les règles JS : `0`, `""` et `NaN` sont faux (attention avec `if (argent)` quand argent vaut 0).
- `async/await` existe (Promise intégrée au runtime) mais pour du code Roblox simple, préférer les fonctions qui attendent (`task.wait`, `WaitForChild`) ; ne pas mélanger les deux dans le même système.

## Types Roblox
- Constructeurs : `new Vector3(1, 2, 3)`, `new CFrame(...)`, `new UDim2(0, 100, 0, 50)`, `new Color3(1, 0, 0)` ou `Color3.fromRGB(...)`, `new Instance("Part")`.
- **Pas d'opérateurs** sur les types maths : `a + b` ne marche pas sur Vector3/CFrame/UDim2/Color3 → `a.add(b)`, `a.sub(b)`, `a.mul(2)`, `a.div(2)`, `cf.mul(autreCf)`.
- Méthodes Roblox appelées avec un point : `part.FindFirstChild("X")`, `Players.GetPlayers()` (compilé en `:`).
- `classIs(inst, "Script")` = classe exacte ; `inst.IsA("BasePart")` accepte les sous-classes (le plus courant).
- Plusieurs valeurs de retour Luau = `LuaTuple` : `const [ok, resultat] = pcall(() => …)`. Pour en renvoyer : `return $tuple(a, b)` (ex. la fonction d'`UpdateAsync` renvoie `$tuple(nouvelleValeur)`). Une seule valeur d'un LuaTuple : `store.GetAsync(cle)[0]`.
- « N'importe quelle valeur sauf nil » = type `defined` ; un tableau de valeurs inconnues = `defined[]` (`unknown[]` bloque `filter`/`map`).
- `new Map<K, V>()` (`get`, `set`, `has`, `delete`), `new Set<T>()` (`add`, `has`).

## Services et arbre du jeu
- `import { Players, ReplicatedStorage, RunService, TweenService } from "@rbxts/services";` (installer `@rbxts/services` avec npm si absent).
- `Workspace.Carte` → erreur « Property does not exist ». Deux solutions :
  1. Chercher et vérifier : `const carte = Workspace.FindFirstChild("Carte"); if (!carte?.IsA("Model")) return;`
  2. Décrire l'arbre dans `src/services.d.ts` (fichier **ambiant** : aucun `import`/`export`) :
     ```ts
     interface Workspace extends Instance {
     	Carte: Model & { Depart: SpawnLocation };
     }
     ```
     À faire seulement pour ce qui existe vraiment dans le jeu (sinon erreur à l'exécution, pas à la compilation).
- Côté client, ce qui vient du serveur arrive en retard : `WaitForChild("Nom", 10)` (avec délai) et gérer le cas `undefined`.

## Données venant d'ailleurs (réseau, DataStore, attributs)
- Toujours typées `unknown`, puis vérifiées : `if (!typeIs(id, "string")) return;`.
- Nombre sûr : `typeIs(n, "number") && n === n && math.abs(n) !== math.huge` (refuse NaN et l'infini).
- Objets complexes : paquet `@rbxts/t` (`t.interface({ id: t.string, quantite: t.number })`) comme garde de type.
- Pour les objets littéraux de réglages, préférer `satisfies` à une annotation (garde les valeurs exactes) : `export const PRIX = { epee: 100 } as const satisfies Record<string, number>;`

## Paquets @rbxts
- Chercher le paquet sur npm avant de l'installer ; ne jamais inventer un nom.
- Courants : `@rbxts/services`, `@rbxts/t`, `@rbxts/react` + `@rbxts/react-roblox` (interfaces), `@rbxts/janitor` ou `@rbxts/trove` (nettoyage des connexions).
- Après installation, rien d'autre à faire : `include/` et `node_modules/@rbxts` sont envoyés dans Studio par la synchro de Lupo.

## Utiliser du Luau existant
- Fichier `.d.ts` à côté du `.luau` portant le même nom (pour un dossier : `init.luau` + `index.d.ts`).
- Module qui renvoie une table : `interface M { … } declare const M: M; export = M;`.
- Fonction fléchée = appel `.` ; méthode = appel `:` ; forcer avec `this: void`.

## Erreurs fréquentes du compilateur
- « Using values of type any is not supported » → typer correctement (`unknown` + `typeIs`).
- « Operator == is not supported » → `===`.
- « … does not exist on type Workspace » → voir *Services et arbre du jeu*.
- « Cannot find module "shared/…" » → vérifier le chemin depuis `src/` et l'extension.
- « Cannot use identifier reserved for compiler internal usage » / « reserved Luau keyword » → renommer la variable ou le paramètre. Ne jamais appeler une variable comme une bibliothèque ou un mot-clé de Luau : `table`, `type`, `string`, `math`, `task`, `game`, `script`, `end`, `local`, `nil`, `not`, `then`, `until`, `repeat`, `elseif`, `function`.
- « Cannot find name 'workspace' » → `game.GetService("Workspace")` (ou `Workspace` de `@rbxts/services`).
- Paramètre attendu de type `User` (API récentes, ex. `UserOwnsGamePassAsync`) → passer `joueur.User`, pas `joueur.UserId`.
- Ne jamais faire taire une erreur avec `as unknown as`, `// @ts-ignore` ou `// @ts-expect-error`.
