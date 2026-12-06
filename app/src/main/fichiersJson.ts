// Lecture / écriture de fichiers JSON (utilisé par plusieurs modules du process principal).
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Lit un fichier JSON (BOM retiré) ; renvoie `defaut` si le fichier manque ou est illisible. */
export function lireJson<T>(fichier: string, defaut: T): T {
  try {
    return JSON.parse(fs.readFileSync(fichier, 'utf8').replace(/^\u{FEFF}/u, '')) as T;
  } catch {
    return defaut;
  }
}

/** Écrit un fichier JSON indenté (dossier créé au besoin) ; `finLigne` ajoute un « \n » final. */
export function ecrireJson(fichier: string, valeur: unknown, options?: { finLigne?: boolean }): void {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, JSON.stringify(valeur, null, 2) + (options?.finLigne ? '\n' : ''), 'utf8');
}
