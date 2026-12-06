# Lupo

Logiciel de bureau (Electron + React + TypeScript) pour créer des jeux Roblox avec l'IA : projets, éditeur de code, terminal, bibliothèque d'assets partagée, assistant IA, plugin Studio, radar des jeux.

Versions prêtes à installer : [lupo-releases](https://github.com/WithWolf098/lupo-releases/releases).

## Compiler

```sh
cd app
npm install
npm run build   # compile
npm start       # lance le logiciel
npm run dossier # version portable dans app/release/win-unpacked
```

Lancer depuis un terminal où `ELECTRON_RUN_AS_NODE` est vide.

## Dossiers

- `app/src/main/` : processus principal (projets, fichiers, terminaux, moteur IA).
- `app/src/renderer/` : l'interface.
- `app/src/shared/api.ts` : le contrat entre les deux.
- `app/ressources/` : skills, modèles de jeux, plugin Studio.
- `outils/bibli.mjs` : la bibliothèque d'assets en ligne de commande. Rojo et Lune (`outils/*.exe`) sont à télécharger à part.

## Clés

Aucune clé n'est fournie : chaque utilisateur entre sa propre clé API dans les réglages.

## Licence

MIT, voir [LICENSE](LICENSE).
