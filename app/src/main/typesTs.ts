import fs from 'node:fs';
import path from 'node:path';
import type { TypesProjet } from '../shared/api';

/** Taille max de toutes les déclarations envoyées à l'éditeur (les types Roblox font ~10 Mo). */
const MAX_TOTAL = 60 * 1024 * 1024;
const MAX_FICHIER = 8 * 1024 * 1024;

/** Lit un tsconfig.json (qui peut contenir des commentaires et des virgules en trop). */
function lireTsconfig(projet: string): Record<string, unknown> | undefined {
  try {
    const brut = fs.readFileSync(path.join(projet, 'tsconfig.json'), 'utf8');
    const sansCommentaires = brut.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_m, s) => s ?? '');
    const options = JSON.parse(sansCommentaires.replace(/,(\s*[}\]])/g, '$1')).compilerOptions;
    return typeof options === 'object' && options ? options : {};
  } catch {
    return undefined;
  }
}

/** Tous les fichiers d'un dossier qui passent le filtre (sans `node_modules` ni dossiers cachés). */
function parcourir(dossier: string, garder: (nom: string) => boolean, sortie: string[]): void {
  let entrees: fs.Dirent[];
  try {
    entrees = fs.readdirSync(dossier, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entrees) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) parcourir(p, garder, sortie);
    else if (e.isFile() && garder(e.name)) sortie.push(p);
  }
}

/** Fichier de types d'un paquet (`types` / `typings` du package.json, sinon index.d.ts). */
function entreeTypes(dossier: string): string | undefined {
  let types: unknown;
  try {
    const pj = JSON.parse(fs.readFileSync(path.join(dossier, 'package.json'), 'utf8'));
    types = pj.types ?? pj.typings;
  } catch {
    /* pas de package.json lisible */
  }
  const candidats = typeof types === 'string' ? [types, types + '.d.ts', path.join(types, 'index.d.ts')] : ['index.d.ts'];
  for (const c of candidats) {
    const p = path.resolve(dossier, c);
    if (p.endsWith('.d.ts') && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
}

/**
 * Ce qu'il faut à l'éditeur pour vérifier le TypeScript d'un projet roblox-ts :
 * les déclarations des paquets `@rbxts/*`, les sources de `src/` et le nom → fichier de chaque paquet.
 */
export function lireTypesTs(projet: string): TypesProjet {
  const options = lireTsconfig(projet);
  if (!options) return { typescript: false, libs: [], paquets: {}, sources: [] };

  const scopes = path.join(projet, 'node_modules', '@rbxts');

  const racineSrc = path.join(projet, typeof options.rootDir === 'string' ? options.rootDir : 'src');
  const cheminsSrc: string[] = [];
  parcourir(racineSrc, (n) => /\.tsx?$/i.test(n), cheminsSrc);
  const sources: { chemin: string; texte: string }[] = [];
  for (const f of cheminsSrc) {
    try {
      if (fs.statSync(f).size <= 2 * 1024 * 1024) sources.push({ chemin: f, texte: fs.readFileSync(f, 'utf8') });
    } catch {
      /* fichier disparu entre-temps */
    }
  }

  // Comme `typeRoots: ["node_modules/@rbxts"]` : l'entrée de chaque paquet est chargée d'office.
  const paquets: Record<string, string> = {};
  const departs: string[] = [];
  if (fs.existsSync(scopes)) {
    for (const e of fs.readdirSync(scopes, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const entree = entreeTypes(path.join(scopes, e.name));
      if (entree) {
        paquets['@rbxts/' + e.name] = entree;
        departs.push(entree);
      }
    }
  }

  // Puis seulement les fichiers atteints (références, imports). Tout charger ferait entrer les fichiers optionnels
  // (ex. `@rbxts/services/plugin.d.ts`, réservé aux plugins), qui changent les types de tout le projet.
  const libs: { chemin: string; texte: string }[] = [];
  const vus = new Set<string>();
  let total = 0;
  const file = [...departs];
  for (const s of sources) for (const d of dependances(s.texte, s.chemin, scopes)) file.push(d);
  while (file.length) {
    const f = file.pop()!;
    const k = f.toLowerCase();
    if (vus.has(k)) continue;
    vus.add(k);
    try {
      const taille = fs.statSync(f).size;
      if (taille > MAX_FICHIER || total + taille > MAX_TOTAL) continue;
      const texte = fs.readFileSync(f, 'utf8');
      libs.push({ chemin: f, texte });
      total += taille;
      file.push(...dependances(texte, f, scopes));
    } catch {
      /* fichier disparu entre-temps */
    }
  }

  return {
    typescript: true,
    libs,
    paquets,
    sources,
    baseUrl: path.join(projet, typeof options.baseUrl === 'string' ? options.baseUrl : 'src'),
    rbxts: scopes,
    nodeModules: fs.existsSync(path.join(scopes, 'compiler-types')),
  };
}

/** Un fichier de déclarations : `x.d.ts`, `x` (déjà complet) ou `x/index.d.ts`. */
function fichierDts(base: string): string | undefined {
  for (const c of [base, base + '.d.ts', path.join(base, 'index.d.ts')]) {
    if (c.endsWith('.d.ts') && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
}

/** `@rbxts/x` ou `@rbxts/x/sous/chemin` → fichier de déclarations. */
function moduleRbxts(nom: string, scopes: string): string | undefined {
  const m = /^@rbxts\/([^/]+)(?:\/(.+))?$/.exec(nom);
  if (!m) return;
  const dossier = path.join(scopes, m[1]);
  if (!m[2]) return entreeTypes(dossier);
  const sous = path.join(dossier, m[2]);
  return fichierDts(sous) ?? (fs.existsSync(path.join(sous, 'package.json')) ? entreeTypes(sous) : undefined);
}

/** Fichiers de déclarations dont dépend un fichier (`/// <reference>`, `import`, `export … from`). */
function dependances(texte: string, fichier: string, scopes: string): string[] {
  const sortie: string[] = [];
  const dossier = path.dirname(fichier);
  for (const m of texte.matchAll(/\/\/\/\s*<reference\s+(path|types)\s*=\s*["']([^"']+)["']/g)) {
    const r = m[1] === 'path' ? fichierDts(path.resolve(dossier, m[2])) : moduleRbxts(m[2], scopes);
    if (r) sortie.push(r);
  }
  for (const m of texte.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g)) {
    const nom = m[1];
    const r = nom.startsWith('.') ? (fichier.endsWith('.d.ts') ? fichierDts(path.resolve(dossier, nom)) : undefined) : moduleRbxts(nom, scopes);
    if (r) sortie.push(r);
  }
  return sortie;
}
