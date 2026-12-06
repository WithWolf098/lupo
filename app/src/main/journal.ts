import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EntreeJournal } from '../shared/api';

/** Journal d'erreurs : `%APPDATA%\Lupo\journal.log` (le main et l'interface y écrivent). */
const TAILLE_MAX = 1024 * 1024; // au-delà : l'ancien devient journal.old.log

export const fichierJournal = () => path.join(app.getPath('userData'), 'journal.log');

function texte(e: unknown): string {
  if (e instanceof Error) return e.stack ?? `${e.name}: ${e.message}`;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

let prevenir: (() => void) | null = null;
/** Appelé à chaque nouvelle ligne (le main s'en sert pour faire clignoter le bouton de l'interface). */
export const surNouvelleLigne = (cb: () => void) => void (prevenir = cb);

/** Ne lève jamais d'erreur : un journal qui plante ne doit pas faire planter le logiciel. */
export function journaliser(source: 'main' | 'interface', niveau: string, message: unknown): void {
  try {
    const f = fichierJournal();
    try {
      if (fs.statSync(f).size > TAILLE_MAX) fs.renameSync(f, f.replace(/\.log$/, '.old.log'));
    } catch {
      /* pas encore de fichier */
    }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    // Fichier qui ne finit pas par un retour à la ligne (coupé, modifié à la main) : on n'y colle pas la nouvelle ligne.
    let avant = '';
    try {
      const d = fs.openSync(f, 'r');
      const taille = fs.fstatSync(d).size;
      const b = Buffer.alloc(1);
      if (taille && fs.readSync(d, b, 0, 1, taille - 1) === 1 && b[0] !== 0x0a) avant = '\n';
      fs.closeSync(d);
    } catch {
      /* pas encore de fichier */
    }
    // Niveau entre crochets : il peut contenir des espaces (« promesse rejetée »), la fenêtre du journal doit le retrouver.
    const ligne = `${new Date().toISOString()} [${source}] [${niveau.replace(/[[\]\n]/g, ' ')}] ${texte(message).slice(0, 8000)}\n`;
    fs.appendFileSync(f, avant + ligne, 'utf8');
    prevenir?.();
  } catch {
    /* ignoré */
  }
}

/** Niveaux de plusieurs mots écrits avant le format `[niveau]` (anciennes lignes). */
const ANCIENS_NIVEAUX = ['promesse rejetée', 'processus arrêté', 'interface arrêtée'];
const DEBUT = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) \[([^\]]+)\] /;

/** Entrées du journal (journal.old.log puis journal.log), la plus récente d'abord, `max` au plus. */
export function lireJournal(max = 400): EntreeJournal[] {
  const f = fichierJournal();
  let brut = '';
  for (const g of [f.replace(/\.log$/, '.old.log'), f]) {
    try {
      brut += fs.readFileSync(g, 'utf8');
    } catch {
      /* absent */
    }
  }
  const entrees: EntreeJournal[] = [];
  for (const ligne of brut.split(/\r?\n/)) {
    const m = DEBUT.exec(ligne);
    if (!m) {
      // suite d'un message sur plusieurs lignes (pile d'appels)
      if (entrees.length && ligne) entrees[entrees.length - 1].message += '\n' + ligne;
      continue;
    }
    let reste = ligne.slice(m[0].length);
    let niveau: string;
    const crochets = /^\[([^\]]*)\] ?/.exec(reste);
    if (crochets) {
      niveau = crochets[1];
      reste = reste.slice(crochets[0].length);
    } else {
      niveau = ANCIENS_NIVEAUX.find((n) => reste.startsWith(n + ' ')) ?? reste.split(' ')[0];
      reste = reste.slice(niveau.length + 1);
    }
    entrees.push({ date: m[1], source: m[2], niveau, message: reste });
  }
  return entrees.slice(-max).reverse();
}

/** Efface journal.log et journal.old.log. */
export function viderJournal(): void {
  const f = fichierJournal();
  for (const g of [f, f.replace(/\.log$/, '.old.log')]) fs.rmSync(g, { force: true });
}

export function brancherJournalMain(): void {
  process.on('uncaughtException', (e) => journaliser('main', 'plantage', e));
  process.on('unhandledRejection', (e) => journaliser('main', 'promesse rejetée', e));
  app.on('child-process-gone', (_e, d) => journaliser('main', 'processus arrêté', `${d.type} ${d.reason} (code ${d.exitCode})`));
}
