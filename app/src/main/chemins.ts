// Où trouver les fichiers livrés avec le logiciel, en développement comme une fois installé.
//   développement : app/ressources, ../outils, app/node_modules
//   installé      : resources/ressources, resources/outils, resources/app.asar.unpacked/node_modules
import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Dossier `app/` (dist/node/main → ../../..). Une fois installé : resources/app.asar. */
const dossierApp = () => path.join(__dirname, '..', '..', '..');

/** Un fichier lu ou lancé par un autre programme ne peut pas être dans l'archive asar. */
const horsAsar = (p: string) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

/** Script livré avec l'app (ex. apercu.py, lu par Blender). */
export const ressource = (nom: string) => (app.isPackaged ? path.join(process.resourcesPath, 'ressources', nom) : path.join(dossierApp(), 'ressources', nom));

/** Outil livré avec l'app (rojo.exe, bibli.mjs). */
export const outil = (nom: string) => (app.isPackaged ? path.join(process.resourcesPath, 'outils', nom) : path.join(dossierApp(), '..', 'outils', nom));

/** Fichier d'un module npm qui doit être lancé comme programme (claude.exe). */
export const moduleNpm = (...p: string[]) => horsAsar(path.join(dossierApp(), 'node_modules', ...p));

/** Icône de la fenêtre et de la barre des tâches (donnée explicitement : sinon Windows peut montrer celle d'Electron). */
export const iconeFenetre = () => ressource('icone-fenetre.png');

/** Commande `bibli.cmd` utilisée par les agents : bibli.mjs lancé par le logiciel lui-même (pas besoin d'installer Node). */
export const commandeBibli = () => path.join(app.getPath('userData'), 'outils', 'bibli.cmd');

/** (Ré)écrit bibli.cmd : chemin du logiciel, du script et du dossier de stockage actuel. */
export function ecrireCommandeBibli(racine: string): void {
  const f = commandeBibli();
  const contenu = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    'set "ELECTRON_RUN_AS_NODE=1"',
    `if not defined LOGICIEL_RACINE set "LOGICIEL_RACINE=${racine}"`,
    `"${process.execPath}" "${outil('bibli.mjs')}" %*`,
    '',
  ].join('\r\n');
  try {
    if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === contenu) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, contenu, 'utf8');
  } catch (e) {
    console.error('[logiciel] bibli.cmd :', (e as Error).message);
  }
}
