import { api } from './api';
import { monaco, uriDe } from './monaco';

/**
 * Vérification du TypeScript (roblox-ts) dans Monaco : on donne au moteur TypeScript de l'éditeur
 * les déclarations `@rbxts/*` et les sources du projet visible, avec les options de roblox-ts.
 * Un seul projet à la fois (sinon les types globaux de Roblox seraient déclarés deux fois).
 */

const ts = monaco.typescript;
const defauts = ts.typescriptDefaults;

/** Clé d'un fichier pour le moteur TypeScript : la même forme que l'adresse des modèles Monaco. */
const cle = (chemin: string) => monaco.Uri.parse(uriDe(chemin)).toString();

// Avant qu'un projet roblox-ts soit chargé : seulement les erreurs de syntaxe.
defauts.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });

let projetActif: string | null = null;
let chargement = 0;
/** Sources du projet actif (clé → texte) : mises à jour une par une quand un fichier change. */
let sources = new Map<string, string>();
let srcDossier = '';
let minuteur: number | undefined;

async function charger(projet: string) {
  const n = ++chargement;
  let t;
  try {
    t = await api.typesTs(projet);
  } catch {
    return;
  }
  if (n !== chargement || projet !== projetActif) return;
  if (!t.typescript || !t.nodeModules) {
    // Pas un projet roblox-ts, ou `npm install` pas encore fait : seulement la syntaxe (sinon tout serait en rouge).
    sources = new Map();
    srcDossier = '';
    defauts.setExtraLibs([]);
    defauts.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
    return;
  }
  const paths: Record<string, string[]> = {};
  for (const [nom, fichier] of Object.entries(t.paquets)) paths[nom] = [cle(fichier)];
  if (t.rbxts) paths['@rbxts/*'] = [cle(t.rbxts) + '/*'];
  defauts.setCompilerOptions({
    // Les mêmes options que le tsconfig.json des projets roblox-ts (templates.ts).
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    downlevelIteration: true,
    experimentalDecorators: true,
    jsx: ts.JsxEmit.React,
    jsxFactory: 'React.createElement',
    jsxFragmentFactory: 'React.Fragment',
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    moduleDetection: 3, // force : chaque fichier est un module
    noLib: true, // la « bibliothèque standard » vient de @rbxts/compiler-types
    resolveJsonModule: true,
    strict: true,
    target: ts.ScriptTarget.ESNext,
    baseUrl: t.baseUrl ? cle(t.baseUrl) : undefined,
    paths,
    noEmit: true,
  });
  sources = new Map(t.sources.map((s) => [cle(s.chemin), s.texte]));
  srcDossier = t.baseUrl ? t.baseUrl.toLowerCase() : '';
  defauts.setExtraLibs([
    ...t.libs.map((l) => ({ content: l.texte, filePath: cle(l.chemin) })),
    ...[...sources].map(([filePath, content]) => ({ filePath, content })),
  ]);
  defauts.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
}

/** À appeler quand un projet devient visible (null = Accueil). */
export function activerVerifTs(projet: string | null) {
  if (projet === projetActif) return;
  projetActif = projet;
  if (projet) void charger(projet);
}

// Fichiers changés sur le disque : une source → mise à jour d'un seul fichier ; paquets ou tsconfig → tout recharger.
api.surFichiersChanges((chemins) => {
  const projet = projetActif;
  if (!projet) return;
  const base = projet.toLowerCase().replace(/[\\/]+$/, '') + '\\';
  const changees: string[] = [];
  for (const c of chemins) {
    const bas = c.toLowerCase();
    if (!bas.startsWith(base)) continue;
    const relatif = bas.slice(base.length);
    if (relatif === 'tsconfig.json' || relatif === 'package.json' || relatif === 'package-lock.json') {
      // Regroupe les rafales (npm install écrit plusieurs fois).
      window.clearTimeout(minuteur);
      minuteur = window.setTimeout(() => {
        if (projetActif === projet) void charger(projet);
      }, 1500);
      return;
    }
    if (srcDossier && bas.startsWith(srcDossier + '\\') && /\.tsx?$/.test(bas)) changees.push(c);
  }
  if (changees.length) void majSources(projet, changees);
});

async function majSources(projet: string, chemins: string[]) {
  for (const c of chemins) {
    let texte: string | undefined;
    try {
      const r = await api.lireFichier(c);
      if (!('binaire' in r)) texte = r.texte;
    } catch {
      /* fichier supprimé */
    }
    if (projetActif !== projet) return;
    const k = cle(c);
    if (sources.get(k) === texte) continue;
    // addExtraLib ne change que ce fichier (setExtraLibs ferait relire au moteur les ~10 Mo de types Roblox).
    if (texte === undefined) {
      sources.delete(k);
      defauts.addExtraLib('', k).dispose(); // retire le fichier
    } else {
      sources.set(k, texte);
      defauts.addExtraLib(texte, k);
    }
  }
}
