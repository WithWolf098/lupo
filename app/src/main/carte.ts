// Carte du jeu (étiquettes `--@system` dans les scripts) et notes (dossier Notes/ du projet).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CarteJeu, EtiquetteSysteme, InfoNote, ResultatNote } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { lireJson } from './fichiersJson';

const IGNORES = new Set(['node_modules', 'Packages', 'ServerPackages', 'DevPackages']);
const MAX_FICHIERS = 4000;

/** Fichiers d'un dossier (récursif), sans les dossiers cachés ni les dépendances. */
export function parcourir(dossier: string, garder: (nom: string) => boolean, max = MAX_FICHIERS, ignorer: (p: string) => boolean = () => false): string[] {
  const trouves: string[] = [];
  const pile = [dossier];
  while (pile.length && trouves.length < max) {
    const d = pile.pop()!;
    let entrees: fs.Dirent[];
    try {
      entrees = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entrees) {
      if (e.name.startsWith('.') || IGNORES.has(e.name) || ignorer(path.join(d, e.name))) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) pile.push(p);
      else if (garder(e.name)) trouves.push(p);
    }
  }
  return trouves.sort((a, b) => a.localeCompare(b, 'fr'));
}

// --@system Économie/Boutique — vend des objets contre des pièces (Luau)
// //@system Économie/Boutique — vend des objets contre des pièces (TypeScript)
const ETIQUETTE = /^\s*(?:--+|\/\/+)\s*@system\s+(.+?)\s*$/;

/** Scripts lus par la carte : Luau et TypeScript (sans les fichiers de types .d.ts). */
const estScript = (nom: string) => /\.(luau|lua|tsx?)$/i.test(nom) && !/\.d\.ts$/i.test(nom);
const estTs = (f: string) => /\.tsx?$/i.test(f);

/** « Catégorie/Nom — description » → morceaux. Sans « / », le système va dans « À classer ». */
export function lireEtiquette(texte: string): Pick<EtiquetteSysteme, 'categorie' | 'nom' | 'description'> | null {
  let tete = texte;
  let description: string | undefined;
  const sep = texte.match(/\s+[—–-]\s+|\s*:\s+/);
  if (sep?.index !== undefined) {
    tete = texte.slice(0, sep.index);
    description = texte.slice(sep.index + sep[0].length).trim() || undefined;
  }
  const barre = tete.indexOf('/');
  const categorie = barre >= 0 ? tete.slice(0, barre).trim() : '';
  const nom = (barre >= 0 ? tete.slice(barre + 1) : tete).trim();
  if (!nom) return null;
  return { categorie: categorie || 'À classer', nom, description };
}

function nomDuJeu(projet: string): string {
  const n = lireJson<{ nom?: unknown } | null>(path.join(projet, '.logiciel', 'projet.json'), null)?.nom; // projet ouvert depuis un dossier existant : pas de nom
  if (typeof n === 'string' && n.trim()) return n.trim();
  return path.basename(projet);
}

// ---------- require → liens entre scripts ----------

/** Nom du module tel que Roblox le voit (Rojo) : `Pets.server.luau` → Pets, `Oeufs/init.luau` → Oeufs, `Oeufs/index.ts` → Oeufs. */
function nomModule(fichier: string): string {
  const base = path
    .basename(fichier)
    .replace(/\.(luau|lua|tsx?)$/i, '')
    .replace(/\.(server|client|module)$/i, '');
  return /^(init|index)$/i.test(base) ? path.basename(path.dirname(fichier)) : base;
}

/** Modules importés par un fichier TypeScript : `import { X } from "shared/pets"` → pets (hors paquets @rbxts). */
function modulesImportes(texte: string): string[] {
  const sansCommentaires = texte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`])\/\/[^\n]*/g, '$1');
  const noms = new Set<string>();
  const re = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sansCommentaires))) {
    const chemin = m[1] ?? m[2];
    if (chemin.startsWith('@')) continue;
    let nom = chemin
      .replace(/\/+$/, '')
      .split('/')
      .pop()!
      .replace(/\.(tsx?|luau|lua)$/i, '');
    if (/^(index|init)$/i.test(nom)) nom = chemin.split('/').slice(-2, -1)[0] ?? nom;
    if (nom && nom !== '.' && nom !== '..') noms.add(nom.toLowerCase());
  }
  return [...noms];
}

/** Le texte entre les parenthèses de chaque `require(…)` (hors commentaires). */
function argumentsRequire(texte: string): string[] {
  const sansCommentaires = texte.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, '').replace(/--[^\n]*/g, '');
  const res: string[] = [];
  const re = /\brequire\s*\(/g;
  while (re.exec(sansCommentaires)) {
    let niveau = 1;
    let i = re.lastIndex;
    for (; i < sansCommentaires.length && niveau; i++) {
      if (sansCommentaires[i] === '(') niveau++;
      else if (sansCommentaires[i] === ')') niveau--;
    }
    if (!niveau) res.push(sansCommentaires.slice(re.lastIndex, i - 1).trim());
  }
  return res;
}

const IGNORES_SEGMENTS = new Set(['parent', 'script', 'game', 'workspace']);

/** Dernier nom d'un chemin Roblox : `RS.Shared:WaitForChild("Pets")` → Pets, `"./Pets"` → Pets. */
function dernierNom(expr: string): string | null {
  const chaine = /^["'`]([^"'`]+)["'`]$/.exec(expr);
  if (chaine)
    return (
      chaine[1]
        .split('/')
        .pop()!
        .replace(/\.(luau|lua)$/i, '') || null
    );
  let dernier: { i: number; nom: string } | null = null;
  const re = /\.([A-Za-z_]\w*)|:(?:WaitForChild|FindFirstChild)\(\s*["']([^"']+)["']|\[\s*["']([^"']+)["']\s*\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr))) {
    const nom = m[1] ?? m[2] ?? m[3];
    if (!IGNORES_SEGMENTS.has(nom.toLowerCase())) dernier = { i: m.index, nom };
  }
  return dernier?.nom ?? null;
}

/** Modules demandés par un script (noms, devinés). */
function modulesRequis(texte: string): string[] {
  const noms = new Set<string>();
  for (const arg of argumentsRequire(texte)) {
    let nom = dernierNom(arg);
    if (!nom && /^[A-Za-z_]\w*$/.test(arg)) {
      // require(Pets) avec « local Pets = RS.Modules.Pets » plus haut
      const def = new RegExp(`\\blocal\\s+${arg}\\s*(?::[^=]+)?=\\s*([^\\n;]+)`).exec(texte);
      nom = (def && dernierNom(def[1].trim())) || arg;
    }
    if (nom) noms.add(nom.toLowerCase());
  }
  return [...noms];
}

export function lireCarte(projet: string): CarteJeu {
  const systemes: EtiquetteSysteme[] = [];
  const aClasser: string[] = [];
  const requis = new Map<string, string[]>(); // fichier → modules demandés
  const parNom = new Map<string, string[]>(); // nom du module (minuscules) → fichiers
  // Projet TypeScript (roblox-ts) : out/ et include/ sont du Luau généré, à ne pas compter deux fois.
  const ts = fs.existsSync(path.join(projet, 'tsconfig.json'));
  const generes = ts ? [path.join(projet, 'out'), path.join(projet, 'include')].map((p) => p.toLowerCase()) : [];
  const ignorer = (p: string) => generes.includes(p.toLowerCase());
  for (const f of parcourir(projet, estScript, MAX_FICHIERS, ignorer)) {
    const nom = nomModule(f).toLowerCase();
    parNom.set(nom, [...(parNom.get(nom) ?? []), f]);
    let texte: string;
    try {
      if (fs.statSync(f).size > 1024 * 1024) continue;
      texte = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    let trouve = false;
    const lignes = texte.split(/\r?\n/);
    for (let i = 0; i < lignes.length; i++) {
      const m = ETIQUETTE.exec(lignes[i]);
      const e = m && lireEtiquette(m[1]);
      if (!e) continue;
      systemes.push({ ...e, fichier: f, ligne: i + 1 });
      trouve = true;
    }
    if (!trouve) aClasser.push(f);
    const r = estTs(f) ? modulesImportes(texte) : modulesRequis(texte);
    if (r.length) requis.set(f, r);
  }
  const dependances: CarteJeu['dependances'] = [];
  for (const [de, noms] of requis) {
    for (const n of noms) for (const vers of parNom.get(n) ?? []) if (vers !== de) dependances.push({ de, vers });
  }
  return { nom: nomDuJeu(projet), systemes, aClasser, dependances };
}

// ---------- Notes ----------

const dossierNotes = (projet: string) => path.join(projet, 'Notes');

export function listeNotes(projet: string): InfoNote[] {
  const racine = dossierNotes(projet);
  if (!fs.existsSync(racine)) return [];
  return parcourir(racine, (n) => /\.md$/i.test(n), 2000).map((chemin) => ({
    chemin,
    nom: path.basename(chemin).replace(/\.md$/i, ''),
    dossier: path.relative(racine, path.dirname(chemin)),
  }));
}

/** Sans accents ni majuscules, pour chercher « economie » dans « Économie ». */
const plier = (s: string) => sansAccents(s).toLowerCase();

/** Notes dont le nom ou le texte contient tous les mots cherchés (au plus 60, avec 3 lignes chacune). */
export function chercherNotes(projet: string, texte: string): ResultatNote[] {
  const mots = plier(texte).split(/\s+/).filter(Boolean);
  if (!mots.length) return [];
  const res: ResultatNote[] = [];
  for (const n of listeNotes(projet)) {
    let contenu = '';
    try {
      if (fs.statSync(n.chemin).size <= 2 * 1024 * 1024) contenu = fs.readFileSync(n.chemin, 'utf8');
    } catch {
      continue;
    }
    const nom = plier(`${n.dossier} ${n.nom}`);
    const tout = `${nom}\n${plier(contenu)}`;
    if (!mots.every((m) => tout.includes(m))) continue;
    const extraits: ResultatNote['extraits'] = [];
    const lignes = contenu.split(/\r?\n/);
    for (let i = 0; i < lignes.length && extraits.length < 3; i++) {
      const l = plier(lignes[i]);
      if (mots.some((m) => l.includes(m))) extraits.push({ ligne: i + 1, texte: lignes[i].trim().slice(0, 200) });
    }
    res.push({ ...n, parNom: mots.every((m) => nom.includes(m)), extraits });
  }
  return res.sort((a, b) => Number(b.parNom) - Number(a.parNom) || b.extraits.length - a.extraits.length).slice(0, 60);
}

const TYPES_IMAGE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
};

/**
 * Image d'une note (`![[img.png]]` ou `![](img.png)`) → data URL, ou null si introuvable.
 * Cherche à côté de la note, dans Notes/, à la racine du projet, puis par nom dans tout le projet (comme Obsidian).
 */
export function imageNote(projet: string, note: string, ref: string): string | null {
  let r = ref.trim().replace(/^<|>$/g, '').split('#')[0];
  try {
    r = decodeURIComponent(r);
  } catch {
    /* garde le texte tel quel */
  }
  if (!r || (/^[a-z][a-z0-9+.-]*:/i.test(r) && !/^[a-z]:[\\/]/i.test(r))) return null;
  const type = TYPES_IMAGE[path.extname(r).toLowerCase()];
  if (!type) return null;
  const base = path.resolve(projet);
  const dedans = (p: string) => p.toLowerCase().startsWith(base.toLowerCase() + path.sep);
  const candidats = [path.resolve(path.dirname(note), r), path.join(dossierNotes(projet), r), path.join(projet, r)].map((p) => path.resolve(p));
  let trouve = candidats.find((p) => dedans(p) && fs.existsSync(p) && fs.statSync(p).isFile());
  if (!trouve) {
    const nom = path.basename(r).toLowerCase();
    trouve = parcourir(projet, (n) => n.toLowerCase() === nom, 1)[0];
  }
  if (!trouve || fs.statSync(trouve).size > 12 * 1024 * 1024) return null;
  return `data:${type};base64,${fs.readFileSync(trouve).toString('base64')}`;
}

export function creerNote(projet: string, nom: string): string {
  const propre = nom
    .replace(/\.md$/i, '')
    .replace(/[<>:"|?*\\]/g, '')
    .trim();
  const morceaux = propre
    .split('/')
    .map((m) => m.trim())
    .filter((m) => m && m !== '.' && m !== '..');
  if (!morceaux.length) throw new Error('Donne un nom à la note.');
  const fichier = path.join(dossierNotes(projet), ...morceaux) + '.md';
  if (!fs.existsSync(fichier)) {
    fs.mkdirSync(path.dirname(fichier), { recursive: true });
    fs.writeFileSync(fichier, `# ${morceaux[morceaux.length - 1]}\n\n`, 'utf8');
  }
  return fichier;
}
