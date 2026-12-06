import { app, ipcMain } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EtatMiseAJour } from '../shared/api';
import { NOM, envoyer, etat, fermerSession, terminaux } from './etat';

/**
 * Mises à jour (electron-updater, GitHub Releases) vérifiées au lancement.
 * Une nouvelle version est téléchargée tout de suite (l'interface affiche une barre de progression),
 * puis installée et relancée automatiquement. « Continuer sans attendre » → installée à la fermeture.
 * Actif seulement dans la version INSTALLÉE (pas le dossier win-unpacked) avec resources/app-update.yml.
 * Mode test : LOGICIEL_TEST_MAJ=1 simule un téléchargement (rien n'est installé).
 */
let etatMaj: EtatMiseAJour = { etat: 'aucune' };
let majReportee = false;

function changerEtatMaj(e: EtatMiseAJour): void {
  etatMaj = e;
  envoyer('maj:etat', e);
}

export function verifierMisesAJour(): void {
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('maj:etat', () => etatMaj);
  ipcMain.on('maj:reporter', () => {
    majReportee = true;
    changerEtatMaj({ etat: 'aucune' });
  });

  if (process.env.LOGICIEL_TEST_MAJ) return simulerMiseAJour();
  if (!app.isPackaged || process.env.LOGICIEL_CAPTURE) return;
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  if (!fs.existsSync(path.join(path.dirname(process.execPath), `Uninstall ${NOM}.exe`))) return; // version portable
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-available', (info) => {
      if (!majReportee) changerEtatMaj({ etat: 'telechargement', version: info.version, pourcent: 0, recu: 0, total: 0 });
    });
    autoUpdater.on('download-progress', (p) => {
      if (majReportee || etatMaj.etat !== 'telechargement') return;
      changerEtatMaj({ ...etatMaj, pourcent: p.percent, recu: p.transferred, total: p.total });
    });
    autoUpdater.on('update-downloaded', (info) => {
      if (majReportee) return; // s'installera à la fermeture
      changerEtatMaj({ etat: 'installation', version: info.version });
      setTimeout(() => {
        fermerSession();
        terminaux.toutFermer();
        etat.fermetureAutorisee = true; // la mise à jour ne doit pas être bloquée par la vérification des fichiers
        autoUpdater.quitAndInstall(true, true); // sans fenêtre d'installeur, puis relance
      }, 1200);
    });
    autoUpdater.on('error', (e) => {
      console.error('[maj]', e.message);
      if (etatMaj.etat !== 'aucune') changerEtatMaj({ etat: 'aucune' }); // on n'empêche jamais d'utiliser le logiciel
    });
    void autoUpdater.checkForUpdates().catch((e: Error) => console.error('[maj]', e.message));
  } catch (e) {
    console.error('[maj]', (e as Error).message);
  }
}

function simulerMiseAJour(): void {
  const total = 260 * 1024 * 1024;
  let pourcent = 0;
  const minuteur = setInterval(() => {
    if (majReportee) return clearInterval(minuteur);
    pourcent = Math.min(100, pourcent + 7);
    if (pourcent < 100) return changerEtatMaj({ etat: 'telechargement', version: '9.9.9', pourcent, recu: (total * pourcent) / 100, total });
    clearInterval(minuteur);
    changerEtatMaj({ etat: 'installation', version: '9.9.9' });
    setTimeout(() => changerEtatMaj({ etat: 'aucune' }), 2500);
  }, 400);
}
