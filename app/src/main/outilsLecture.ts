// Outils de lecture donnés à ChatGPT : seulement les fichiers du projet, jamais d'écriture (ses rares écritures : `outilsDonnees.ts`).
// (La lecture seule de Codex laisserait lire tout le PC : son terminal est coupé et remplacé par ceux-ci.)
import * as fs from 'node:fs';
import * as path from 'node:path';

const IGNORES = new Set(['node_modules', '.git', '.logiciel', 'dist', 'out', 'release', '.vscode']);
const MAX_LISTE = 400;
const MAX_LIGNES = 800;
const MAX_CARACTERES = 60_000;
const MAX_FICHIER = 2 * 1024 * 1024;
const MAX_IMAGE = 6 * 1024 * 1024;
const MAX_RESULTATS = 80;
const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

export interface ResultatLecture {
  texte: string;
  image?: string;
}

const chaine = (v: unknown) => (typeof v === 'string' ? v : '');
const secret = (rel: string) => /(^|[\\/])(\.env[^\\/]*|\.git|\.npmrc|[^\\/]*\.(pem|key|pfx))([\\/]|$)/i.test(rel);

/** Chemin du projet demandé par l'agent → chemin réel ; refuse tout ce qui sort du projet (.., lien, autre disque). */
export async function dansLeProjet(projet: string, demande: string): Promise<string> {
  const racine = await fs.promises.realpath(projet);
  let abs: string;
  try {
    abs = await fs.promises.realpath(path.resolve(racine, demande || '.'));
  } catch {
    throw new Error(`« ${demande} » n'existe pas dans le projet.`);
  }
  const rel = path.relative(racine, abs);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`« ${demande} » est hors du projet : lecture refusée.`);
  if (secret(rel)) throw new Error(`« ${demande} » peut contenir des secrets : lecture refusée.`);
  return abs;
}

/** Fichiers sous `dossier`, sans suivre les liens ni entrer dans les dossiers techniques. */
async function* parcourir(dossier: string): AsyncGenerator<string> {
  let entrees: fs.Dirent[];
  try {
    entrees = await fs.promises.readdir(dossier, { withFileTypes: true });
  } catch {
    return;
  }
  entrees.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entrees) {
    if (e.isFile() && !secret(e.name)) yield path.join(dossier, e.name);
    else if (e.isDirectory() && !IGNORES.has(e.name.toLowerCase())) yield* parcourir(path.join(dossier, e.name));
  }
}

const relatif = (projet: string, f: string) => path.relative(projet, f).replace(/\\/g, '/');

async function lireTexte(f: string): Promise<string | null> {
  const s = await fs.promises.stat(f);
  if (!s.isFile() || s.size > MAX_FICHIER) return null;
  const b = await fs.promises.readFile(f);
  return b.subarray(0, 8000).includes(0) ? null : b.toString('utf8');
}

async function lister(projet: string, a: Record<string, unknown>): Promise<ResultatLecture> {
  const racine = await fs.promises.realpath(projet);
  const base = await dansLeProjet(projet, chaine(a.dossier));
  const l: string[] = [];
  let coupe = false;
  for await (const f of parcourir(base)) {
    if (l.length >= MAX_LISTE) {
      coupe = true;
      break;
    }
    l.push(relatif(racine, f));
  }
  if (!l.length) return { texte: 'Aucun fichier.' };
  return { texte: l.join('\n') + (coupe ? `\n… (liste coupée à ${MAX_LISTE} fichiers : donne un sous-dossier)` : '') };
}

async function lire(projet: string, a: Record<string, unknown>): Promise<ResultatLecture> {
  const f = await dansLeProjet(projet, chaine(a.chemin));
  const texte = await lireTexte(f);
  if (texte === null) throw new Error('Ce n’est pas un fichier texte lisible (dossier, binaire ou plus de 2 Mo).');
  const lignes = texte.split(/\r?\n/);
  const debut = Math.max(1, Math.floor(Number(a.debut) || 1));
  const vues = lignes.slice(debut - 1, debut - 1 + MAX_LIGNES);
  let sortie = vues.map((x, i) => `${debut + i}\t${x}`).join('\n');
  const reste = lignes.length - (debut - 1 + vues.length);
  if (sortie.length > MAX_CARACTERES) sortie = `${sortie.slice(0, MAX_CARACTERES)}\n… (coupé : lignes très longues)`;
  else if (reste > 0) sortie += `\n… (${reste} lignes de plus : relis avec debut=${debut + vues.length})`;
  return { texte: sortie || '(fichier vide)' };
}

async function chercher(projet: string, a: Record<string, unknown>): Promise<ResultatLecture> {
  const cherche = chaine(a.texte).toLowerCase();
  if (!cherche.trim()) throw new Error('Donne le texte à chercher.');
  const racine = await fs.promises.realpath(projet);
  const base = await dansLeProjet(projet, chaine(a.dossier));
  const l: string[] = [];
  const archives = path.join(racine, 'Notes', 'Archives') + path.sep; // anciennes valeurs : seulement si on cherche dedans
  for await (const f of parcourir(base)) {
    if (f.startsWith(archives) && !`${base}${path.sep}`.startsWith(archives)) continue;
    const texte = await lireTexte(f).catch(() => null);
    if (texte === null || !texte.toLowerCase().includes(cherche)) continue;
    const lignes = texte.split(/\r?\n/);
    for (let i = 0; i < lignes.length; i++) {
      if (!lignes[i].toLowerCase().includes(cherche)) continue;
      l.push(`${relatif(racine, f)}:${i + 1}: ${lignes[i].trim().slice(0, 240)}`);
      if (l.length >= MAX_RESULTATS) return { texte: `${l.join('\n')}\n… (coupé à ${MAX_RESULTATS} résultats)` };
    }
  }
  return { texte: l.join('\n') || 'Aucun résultat.' };
}

async function voirImage(projet: string, a: Record<string, unknown>): Promise<ResultatLecture> {
  return { texte: `Image ${chaine(a.chemin)}`, image: await imagePourChatgpt(await dansLeProjet(projet, chaine(a.chemin))) };
}

/** Image en data URL (chemin déjà vérifié). */
export async function imagePourChatgpt(f: string): Promise<string> {
  const type = IMAGES[path.extname(f).toLowerCase()];
  if (!type) throw new Error('Format d’image non géré (png, jpg, webp, gif).');
  if ((await fs.promises.stat(f)).size > MAX_IMAGE) throw new Error('Image trop lourde (6 Mo au plus).');
  return `data:${type};base64,${(await fs.promises.readFile(f)).toString('base64')}`;
}

/** Un outil donné à ChatGPT (fichiers du projet ici, chiffres du jeu dans `outilsDonnees.ts`, le reste dans `outilsConseil.ts`). */
export interface OutilChatgpt {
  description: string;
  /** Champs au format JSON Schema. */
  champs: Record<string, { type: 'string' | 'integer' | 'boolean' | 'array'; description: string; enum?: string[]; items?: { type: 'string' } }>;
  requis: string[];
  faire: (projet: string, a: Record<string, unknown>) => Promise<ResultatLecture>;
  /** Nom et entrée montrés dans le chat (mêmes libellés que pour Claude). */
  montrer: (a: Record<string, unknown>, projet: string) => { nom: string; entree: Record<string, unknown> };
}

const enFichier = (projet: string, a: Record<string, unknown>) => path.resolve(projet, chaine(a.chemin));

export const OUTILS_LECTURE: Record<string, OutilChatgpt> = {
  lister_fichiers: {
    description: 'Liste les fichiers du projet Roblox (chemins relatifs), ou ceux d’un sous-dossier.',
    champs: { dossier: { type: 'string', description: 'Sous-dossier relatif (absent = tout le projet)' } },
    requis: [],
    faire: lister,
    montrer: (a) => ({ nom: 'Glob', entree: { pattern: chaine(a.dossier) || 'tout le projet' } }),
  },
  lire_fichier: {
    description: 'Lit un fichier texte du projet (code, note Markdown, JSON), avec les numéros de ligne.',
    champs: {
      chemin: { type: 'string', description: 'Chemin relatif au projet' },
      debut: { type: 'integer', description: 'Première ligne à lire (1 par défaut)' },
    },
    requis: ['chemin'],
    faire: lire,
    montrer: (a, p) => ({ nom: 'Read', entree: { file_path: enFichier(p, a) } }),
  },
  chercher_texte: {
    description: 'Cherche un texte exact (sans tenir compte des majuscules) dans les fichiers du projet : fichier, ligne et extrait.',
    champs: {
      texte: { type: 'string', description: 'Texte à chercher (pas une expression régulière)' },
      dossier: { type: 'string', description: 'Sous-dossier relatif (absent = tout le projet)' },
    },
    requis: ['texte'],
    faire: chercher,
    montrer: (a) => ({ nom: 'Grep', entree: { pattern: chaine(a.texte) } }),
  },
  voir_image: {
    description: 'Regarde une image du projet (png, jpg, webp, gif).',
    champs: { chemin: { type: 'string', description: 'Chemin relatif au projet' } },
    requis: ['chemin'],
    faire: voirImage,
    montrer: (a, p) => ({ nom: 'Read', entree: { file_path: enFichier(p, a) } }),
  },
};
