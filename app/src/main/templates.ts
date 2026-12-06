import * as fs from 'node:fs';
import * as path from 'node:path';
import { sansAccents } from '../shared/texte';
import { commandeBibli, ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { MODELE_SUIVI, NOTE_SUIVI } from './suivi';

export interface ModeleProjet {
  id: string;
  label: string;
  description: string;
  fichiers: (nom: string, racine: string) => Record<string, string>;
}

const json = (o: unknown) => JSON.stringify(o, null, 2) + '\n';

/** Versions forcées pour roblox-ts : yargs 17.7.3 (juin 2026) annonce un index.cjs absent → « Cannot find module …yargs\index.cjs », rbxtsc ne démarre plus. */
export const OVERRIDES_ROBLOX_TS: Record<string, string> = { yargs: '17.7.2' };

/**
 * Projet roblox-ts : ajoute `OVERRIDES_ROBLOX_TS` à son package.json s'ils n'y sont pas (projets créés avant le correctif),
 * et dit s'il faut lancer `npm install` (roblox-ts pas installé, ou yargs cassé déjà installé).
 */
export function reparerPaquetsRobloxTs(projet: string): boolean {
  const fichier = path.join(projet, 'package.json');
  try {
    const paquet = JSON.parse(fs.readFileSync(fichier, 'utf8'));
    if (paquet.devDependencies?.['roblox-ts'] || paquet.dependencies?.['roblox-ts']) {
      const manque = Object.keys(OVERRIDES_ROBLOX_TS).filter((nom) => paquet.overrides?.[nom] === undefined);
      if (manque.length) {
        paquet.overrides = { ...paquet.overrides, ...Object.fromEntries(manque.map((nom) => [nom, OVERRIDES_ROBLOX_TS[nom]])) };
        fs.writeFileSync(fichier, json(paquet));
      }
    }
  } catch {
    // package.json absent ou illisible : npm dira lui-même ce qui ne va pas
  }
  const modules = path.join(projet, 'node_modules');
  if (!fs.existsSync(path.join(modules, 'roblox-ts'))) return true;
  return [path.join(modules, 'yargs'), path.join(modules, 'roblox-ts', 'node_modules', 'yargs')].some((dossier) => {
    try {
      const { version } = JSON.parse(fs.readFileSync(path.join(dossier, 'package.json'), 'utf8'));
      return version === '17.7.3' && !fs.existsSync(path.join(dossier, 'index.cjs'));
    } catch {
      return false;
    }
  });
}

/** Règle Studio du CLAUDE.md des projets (outils du plugin Lupo ; plus de MCP officiel de Roblox). */
const OUTILS_STUDIO = `- Regarder et tester Studio avec les outils de Lupo : \`studio_arbre\` (ce qu'il y a dans le jeu), \`studio_logs\` (la sortie), \`studio_capture\` / \`studio_rafale\` (images de la vue 3D), \`studio_code\` (Luau dans la place, pour la map seulement), \`studio_verifier_map\` (faces superposées qui scintillent, fentes de lumière, objets qui flottent, articulations cassées, portes trop basses : à lancer après chaque construction ; en construisant, enfoncer les murs / sols / plafonds l'un dans l'autre de 0,1 à 0,3 stud et faire différer leurs tailles de 0,0001),\`studio_playtest\` (partie de test RÉUSSI / RATÉ ; scénarios rejouables dans \`Tests/\` qui jouent comme un vrai joueur, 2 à 4 joueurs, téléphone simulé, mesures de vitesse).`;
const REGLES_STUDIO = `- Le code vit dans \`src/\`. Écrire le code du jeu **uniquement** dans \`src/\`, jamais directement dans Studio.
${OUTILS_STUDIO}`;

/**
 * Projets créés avant le plugin Lupo : retire le serveur `Roblox_Studio` (MCP officiel) de `.mcp.json`
 * et met à jour les règles du CLAUDE.md. Sans effet si c'est déjà fait ; les autres serveurs restent.
 */
export function retirerMcpOfficiel(projet: string): void {
  const mcp = path.join(projet, '.mcp.json');
  // Pas de .mcp.json, ou illisible : on n'y touche pas.
  const o = lireJson<{ mcpServers?: Record<string, unknown> } | null>(mcp, null);
  if (o?.mcpServers && 'Roblox_Studio' in o.mcpServers) {
    delete o.mcpServers.Roblox_Studio;
    try {
      ecrireJson(mcp, o, { finLigne: true });
    } catch {
      /* écriture impossible : on n'y touche pas */
    }
  }
  const claude = path.join(projet, 'CLAUDE.md');
  try {
    const t = fs.readFileSync(claude, 'utf8');
    const r = t
      .split('\n')
      .map((l) => {
        const fin = l.endsWith('\r') ? '\r' : '';
        if (l.includes('via le MCP Roblox_Studio')) return OUTILS_STUDIO + fin;
        return l.replace('directement dans Studio via le MCP.', 'directement dans Studio.').replace('(Blender, MCP Roblox, ', '(Blender, ');
      })
      .join('\n');
    if (r !== t) fs.writeFileSync(claude, r);
  } catch {
    /* pas de CLAUDE.md */
  }
}

/** Nom valide pour npm : minuscules, sans accents ni espaces. */
function nomPaquet(nom: string): string {
  const n = sansAccents(nom)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+|-+$/g, '');
  return n || 'jeu-roblox';
}

function base(nom: string, racine: string): Record<string, string> {
  const date = new Date().toISOString().slice(0, 10);
  const bibli = `"${commandeBibli()}"`; // bibli.cmd : lance bibli.mjs avec le logiciel (Node pas nécessaire)

  return {
    '.logiciel/projet.json': json({ nom, modele: 'typescript', langage: 'typescript', creeLe: new Date().toISOString(), version: 2 }),

    // roblox-ts : le code TypeScript de src/ est compilé en Luau dans out/ (et include/ pour le runtime), que Lupo envoie dans Studio (synchroCode.ts).
    'package.json': json({
      name: nomPaquet(nom),
      version: '1.0.0',
      private: true,
      scripts: { build: 'rbxtsc', watch: 'rbxtsc -w' },
      devDependencies: {
        '@rbxts/compiler-types': '^3.0.0-types.0',
        '@rbxts/types': '^1.0.962',
        'roblox-ts': '^3.0.0',
        typescript: '=5.5.3',
      },
      // yargs 17.7.3 (juin 2026) annonce un index.cjs absent → rbxtsc plante au démarrage.
      overrides: OVERRIDES_ROBLOX_TS,
    }),

    'tsconfig.json': json({
      compilerOptions: {
        allowSyntheticDefaultImports: true,
        downlevelIteration: true,
        jsx: 'react',
        jsxFactory: 'React.createElement',
        jsxFragmentFactory: 'React.Fragment',
        module: 'commonjs',
        moduleResolution: 'Node',
        noLib: true,
        resolveJsonModule: true,
        experimentalDecorators: true,
        forceConsistentCasingInFileNames: true,
        moduleDetection: 'force',
        strict: true,
        target: 'ESNext',
        typeRoots: ['node_modules/@rbxts'],
        rootDir: 'src',
        outDir: 'out',
        baseUrl: 'src',
        incremental: true,
        tsBuildInfoFile: 'out/tsconfig.tsbuildinfo',
      },
    }),

    'default.project.json': json({
      name: nom,
      globIgnorePaths: ['**/package.json', '**/tsconfig.json'],
      tree: {
        $className: 'DataModel',
        ReplicatedStorage: {
          $className: 'ReplicatedStorage',
          $ignoreUnknownInstances: true,
          rbxts_include: {
            $path: 'include',
            node_modules: { $className: 'Folder', '@rbxts': { $path: 'node_modules/@rbxts' } },
          },
          TS: { $path: 'out/shared' },
        },
        ServerScriptService: {
          $className: 'ServerScriptService',
          $ignoreUnknownInstances: true,
          TS: { $path: 'out/server' },
        },
        StarterPlayer: {
          $className: 'StarterPlayer',
          $ignoreUnknownInstances: true,
          StarterPlayerScripts: {
            $className: 'StarterPlayerScripts',
            $ignoreUnknownInstances: true,
            TS: { $path: 'out/client' },
          },
        },
      },
    }),

    'src/shared/config.ts': `// Réglages partagés entre le serveur et les clients.
export const Config = {
\tNomDuJeu: ${JSON.stringify(nom)},
};
`,

    'src/server/main.server.ts': `//@system Données/Démarrage — prépare le serveur au lancement du jeu
import { Config } from "shared/config";

print(\`[\${Config.NomDuJeu}] Serveur prêt\`);
`,

    'src/client/main.client.ts': `//@system Données/Démarrage — prépare le joueur à son arrivée
import { Config } from "shared/config";

print(\`[\${Config.NomDuJeu}] Client prêt\`);
`,

    'assets/assets.json': json({ items: [] }),

    '.mcp.json': json({
      mcpServers: {
        figma: { type: 'http', url: 'https://mcp.figma.com/mcp' },
      },
    }),

    '.gitignore': `*.rbxl\n*.rbxlx\n*.lock\nsourcemap.json\nnode_modules/\nout/\ninclude/\n`,

    'Notes/Accueil.md': `# ${nom}

Créé le ${date}.

- [[Suivi du jeu]] : où on en est, ce qui reste, les décisions
- [[Architecture]] : les systèmes du jeu
- [[Idées]] : ce qu'on veut ajouter

## À faire

- [ ] Décrire le jeu en une phrase
- [ ] Choisir les premiers systèmes
`,

    'Notes/Architecture.md': `# Architecture de ${nom}

> Mis à jour par Claude après chaque changement de système.

## Systèmes

_Aucun système pour l'instant._
`,

    [`Notes/${NOTE_SUIVI}`]: MODELE_SUIVI(nom),

    'Notes/Idées.md': `# Idées

-
`,

    'CLAUDE.md': `# ${nom}

Jeu Roblox créé avec Lupo le ${date}.

## Langage : TypeScript uniquement (roblox-ts)

- Tout le code du jeu s'écrit en **TypeScript** avec [roblox-ts](https://roblox-ts.com). **Jamais de Luau écrit à la main.**
- \`src/server/\` → ServerScriptService, \`src/client/\` → StarterPlayerScripts, \`src/shared/\` → ReplicatedStorage (importé par \`"shared/…"\`).
- Scripts : \`nom.server.ts\` (serveur), \`nom.client.ts\` (client) ; un fichier \`nom.ts\` sans suffixe est un module (ModuleScript).
- \`out/\` et \`include/\` sont **générés** par le compilateur (\`rbxtsc\`) : ne jamais les modifier.
- Types et API Roblox : paquets \`@rbxts/…\` (\`@rbxts/services\` pour \`Players\`, \`ReplicatedStorage\`… ; l'installer avec \`npm install @rbxts/services\` si besoin).
- Pas de \`null\` (utiliser \`undefined\`), pas de \`any\`. Tableaux indexés à partir de 0 côté TypeScript.
- Si \`node_modules/\` manque : \`npm install\`. Pour vérifier que le code compile : \`npx rbxtsc\`.

## Règles de travail

${REGLES_STUDIO}
- Synchro automatique : à l'ouverture du projet, Lupo compile le TypeScript en continu (\`rbxtsc -w\`, caché) et envoie le code compilé dans Studio (plugin Lupo). État et erreurs : bouton « Synchro » en bas de Lupo. Ne pas lancer un deuxième \`rbxtsc -w\` (\`npx rbxtsc\` une fois pour vérifier, c'est bien).
- Si le bouton indique « autre projet dans Studio » : la place ouverte contient le code d'un autre projet, rien n'a été touché. Ne jamais forcer : c'est à l'utilisateur de choisir.
- Seul le code qui **compile** arrive dans Studio : tant qu'il reste une erreur TypeScript, Studio garde l'ancienne version.
- Un fichier ajouté, modifié ou supprimé dans \`src/\` est ajouté, modifié ou supprimé dans Studio (dossiers \`TS\` et \`rbxts_include\` seulement ; la map n'est jamais touchée).
- Sens unique : un script modifié directement dans Studio est écrasé à la synchro suivante.

## Bibliothèque d'assets (partagée entre tous les projets)

Dossier : \`${path.join(racine, 'Bibliotheque')}\`. Index : \`bibliotheque.json\`.

- **Avant** de générer un modèle, une image ou un son, chercher s'il existe déjà :
  \`${bibli} chercher <mots>\`
- **Après** avoir généré un asset (Blender, Meshy, ElevenLabs…), l'ajouter :
  \`${bibli} ajouter <fichier> --nom "Nom lisible" --type modele|image|son|musique|script|autre --tags tag1,tag2 --source blender [--miniature rendu.png] [--roblox-id 123]\`
  Pour un modèle Blender, rendre une miniature PNG et la passer avec \`--miniature\`.
- Pour l'utiliser dans ce projet (copie dans \`assets/\` + inscription dans \`assets/assets.json\`) :
  \`${bibli} projet <id> "<chemin de ce projet>"\`
- Quand un asset est uploadé sur Roblox, enregistrer son ID : \`${bibli} id-roblox <id> <assetId>\`

## Carte du jeu

Le logiciel dessine la carte du jeu à partir d'étiquettes dans le code. En première ligne de chaque fichier \`.ts\` :
\`//@system Catégorie/Nom — courte description\`
Catégories conseillées : Économie, Progression, Monde, Gameplay, Objets, Récompenses, Social, Boutique, Interface, Sons, Données. Un système réparti sur plusieurs scripts garde exactement le même \`Catégorie/Nom\`.

## Notes

\`Notes/\` s'affiche dans le panneau Notes du logiciel (compatible Obsidian : liens \`[[Nom]]\`, cases \`- [ ]\`). Après chaque changement de système, mettre à jour \`Notes/Architecture.md\` en français simple. À la fin de chaque tour important, mettre à jour \`Notes/${NOTE_SUIVI}\` (où on en est, à faire, décisions).
`,
  };
}

/** Fichiers d'un modèle livré avec Lupo (`ressources/modeles/<dossier>`), `{{NOM}}` remplacé par le nom du jeu. */
function fichiersLivres(dossier: string, nom: string): Record<string, string> {
  const racineModele = ressource(path.join('modeles', dossier));
  const nomEchappe = JSON.stringify(nom).slice(1, -1);
  const r: Record<string, string> = {};
  const parcourir = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) parcourir(f);
      else r[path.relative(racineModele, f).replace(/\\/g, '/')] = fs.readFileSync(f, 'utf8').split('{{NOM}}').join(nomEchappe);
    }
  };
  parcourir(racineModele);
  return r;
}

const SECTION_COMPLET = `
## Modèle de départ : sauvegarde du joueur + console admin

- **Sauvegarde du joueur** : \`src/server/donnees/Sauvegarde.ts\` (forme des données : \`src/shared/profil.ts\`). DataStore avec verrou de session (sûr pendant une téléportation entre places), sauvegarde toutes les 60 s, au départ du joueur et à la fermeture du serveur. Toujours passer par \`Sauvegarde.modifier(joueur, (p) => …)\` pour changer une donnée (jamais un autre DataStore pour les données du joueur). Nouvelle donnée : l'ajouter dans \`Profil\` **et** dans \`PROFIL_DEFAUT\`. Renommer un champ déjà en jeu, changer son type ou le restructurer : **toujours par une migration** (\`MIGRATIONS\` + \`VERSION_PROFIL\` dans \`src/shared/profil.ts\`), sinon les joueurs perdent la valeur. Côté client : \`ProfilClient\` (\`src/client/profil.ts\`, lecture seule).
- Dans Studio, la sauvegarde demande « Enable Studio Access to API Services » (Paramètres du jeu → Sécurité) ; sans ça le jeu marche avec un profil neuf non sauvegardé (avertissement dans la sortie) : le dire à l'utilisateur s'il veut tester la sauvegarde.
- **Console admin** : touche **F2** en jeu (admins : créateur du jeu, rangs ≥ 254 du groupe propriétaire, liste \`ADMINS\` de \`src/server/admin/Admin.ts\`, et tout le monde dans Studio). Commandes dans \`src/server/admin/commandes.ts\` (aide, joueurs, profil, donner, definir, objet, reinitialiser, sauver, vitesse, saut, soigner, tuer, tp, expulser, places, place). Pour chaque nouveau système, ajouter les commandes utiles pour le tester (donner un objet, passer un niveau…). Le serveur revérifie les droits à chaque commande.
- **Remotes** : \`src/shared/remotes.ts\` (ajouter le nom dans \`EVENEMENTS\` ou \`FONCTIONS\`, puis \`remoteEvent("Nom")\` / \`remoteFunction("Nom")\` des deux côtés). Toujours vérifier côté serveur ce qu'un client envoie.
- **Classement** (pièces, niveau dans la liste des joueurs) : \`src/server/donnees/Classement.ts\`, désactivable par \`Config.Classement\`.
- **Places** : \`src/shared/places.ts\` (\`idPlace\`, \`placeActuelle\`, \`listePlaces\`) lit la liste des places du jeu quand le projet en a plusieurs.
- **Sons** : tous les effets sonores sont dans \`src/shared/listeSons.json\` (onglet Sons de Lupo : l'utilisateur les écoute et les règle). Jouer : \`jouerSon("Nom")\` de \`src/shared/sons.ts\` (\`{ parent: piece }\` pour un son en 3D). Jamais d'id de son écrit ailleurs dans le code.
`;

const ARCHITECTURE_COMPLET = (nom: string) => `# Architecture de ${nom}

> Mis à jour par Claude après chaque changement de système.

## Systèmes

- **Sauvegarde** (\`src/server/donnees/Sauvegarde.ts\`) : charge le profil de chaque joueur à son arrivée, le sauvegarde toutes les 60 s, à son départ et à la fermeture du serveur. Les données sont décrites dans \`src/shared/profil.ts\`.
- **Classement** (\`src/server/donnees/Classement.ts\`) : pièces et niveau dans la liste des joueurs.
- **Console admin** (\`src/server/admin/\`, \`src/client/admin/ConsoleAdmin.ts\`) : touche F2 en jeu pour les admins (créateur du jeu, et tout le monde dans Studio). Tape « aide » pour la liste des commandes.
- **Remotes** (\`src/shared/remotes.ts\`) : liaisons entre le serveur et les joueurs.
- **Sons** (\`src/shared/sons.ts\` + \`listeSons.json\`) : effets sonores du jeu, réglés dans l'onglet Sons de Lupo.
`;

function complet(nom: string, racine: string): Record<string, string> {
  const b = base(nom, racine);
  return {
    ...b,
    ...fichiersLivres('complet', nom),
    '.logiciel/projet.json': json({ ...JSON.parse(b['.logiciel/projet.json']), modele: 'complet' }),
    'Notes/Architecture.md': ARCHITECTURE_COMPLET(nom),
    'CLAUDE.md': b['CLAUDE.md'].replace(/\s*$/, '\n') + SECTION_COMPLET,
  };
}

export const MODELES: ModeleProjet[] = [
  {
    id: 'complet',
    label: 'Jeu complet (TypeScript)',
    description: 'sauvegarde du joueur, console admin (F2), classement, remotes, places',
    fichiers: complet,
  },
  {
    id: 'typescript',
    label: 'Base vide (TypeScript)',
    description: 'roblox-ts + synchro Studio + scripts serveur/client + notes + assets',
    fichiers: base,
  },
];
