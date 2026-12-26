import { type BrowserWindow, dialog } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Bibliotheque } from './library';
import type { Inspirations } from './inspirations';
import type { Blender } from './blender';
import type { Registre } from './registre';
import type { SessionClaude } from './claude';
import type { SessionChatgpt } from './chatgpt';
import { Terminaux } from './terminaux';
import { libererStudio } from './reservationStudio';
import { oublierFichiersAgent } from './fichiersAgents';

export const NOM = 'Lupo';

/** État partagé du processus principal (rempli au lancement par main.ts). */
export const etat = {
  fenetre: null as BrowserWindow | null,
  bibli: undefined as unknown as Bibliotheque,
  inspirations: undefined as unknown as Inspirations,
  registre: undefined as unknown as Registre,
  blender: undefined as unknown as Blender,
  cheminBlender: undefined as string | undefined,
  /** Plugin « lupo » avec les skills activés (reconstruit au lancement et quand on change un interrupteur). */
  pluginSkills: undefined as string | undefined,
  /** La fenêtre peut se fermer sans demander à l'interface (après vérification, mise à jour, mode test). */
  fermetureAutorisee: false,
};

/** Projets ouverts (plusieurs à la fois, un onglet chacun) : clé normalisée → surveillant des fichiers. */
export const projetsOuverts = new Map<string, fs.FSWatcher>();
export const sessions = new Map<string, SessionClaude>(); // un Claude par agent et par projet (clé = cleSession)
/** Conversations ChatGPT, à part : un changement de réglage de Claude ne les coupe pas. */
export const sessionsChatgpt = new Map<string, SessionChatgpt>();
/** Agents en plein tour (clé = cleSession) : pas de version automatique pendant ce temps. */
export const agentsOccupes = new Set<string>();
export const terminaux = new Terminaux();
export const projetDuTerminal = new Map<string, string>(); // id du terminal → clé du projet

export const envoyer = (canal: string, ...args: unknown[]) => etat.fenetre?.webContents.send(canal, ...args);

/** Où enregistrer un export : fenêtre « Enregistrer sous » (null = annulé) ; en mode test, dossier LOGICIEL_EXPORT sans fenêtre. */
export async function choisirSortie(defaut: string, extension: string): Promise<string | null> {
  if (process.env.LOGICIEL_EXPORT) return path.join(process.env.LOGICIEL_EXPORT, path.basename(defaut));
  const r = await dialog.showSaveDialog(etat.fenetre!, {
    title: 'Exporter',
    defaultPath: defaut,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  return r.canceled || !r.filePath ? null : r.filePath;
}

/** Clé d'un projet : chemin complet en minuscules (Windows ne distingue pas les majuscules). */
export const cleProjet = (p: string) => path.resolve(p).toLowerCase();
export const cleSession = (projet: string, agent: string) => `${cleProjet(projet)}|${agent}`;

/** Le projet doit être ouvert (sinon l'interface n'a rien à y faire). */
export function projetOuvert(p: string | undefined): string {
  if (!p || !projetsOuverts.has(cleProjet(p))) throw new Error('Ce projet n’est pas ouvert');
  return path.resolve(p);
}

/** Un chemin situé dans l'un des projets ouverts. */
export function dansProjet(p: string): string {
  const abs = path.resolve(p);
  const a = abs.toLowerCase();
  for (const base of projetsOuverts.keys()) {
    if (a === base || a.startsWith(base + path.sep)) return abs;
  }
  throw new Error('Accès refusé hors des projets ouverts');
}

/** Ferme des conversations : toutes, celles d'un projet, ou un seul agent d'un projet. */
export function fermerSession(projet?: string, agent?: string): void {
  const prefixe = projet ? (agent ? cleSession(projet, agent) : cleProjet(projet) + '|') : '';
  for (const [id, s] of sessions) {
    if (agent ? id !== prefixe : !id.startsWith(prefixe)) continue;
    s.fermer();
    sessions.delete(id);
    agentsOccupes.delete(id);
    const i = id.lastIndexOf('|');
    libererStudio(id.slice(0, i), id.slice(i + 1));
    oublierFichiersAgent(id.slice(0, i), id.slice(i + 1));
  }
  if (!projet) return;
  for (const [id, s] of sessionsChatgpt) {
    if (agent ? id !== prefixe : !id.startsWith(prefixe)) continue;
    s.fermer();
    sessionsChatgpt.delete(id);
  }
}

/** Un agent de ce projet est-il en plein tour ? */
export const projetOccupe = (projet: string) => [...agentsOccupes].some((k) => k.startsWith(cleProjet(projet) + '|'));

export const TYPES_IMAGE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** Image locale → data URL (vignettes des choix d'assets). */
export function imageEnDataUrl(chemin: string): string | undefined {
  const type = TYPES_IMAGE[path.extname(chemin).toLowerCase()];
  if (!type || !fs.existsSync(chemin) || fs.statSync(chemin).size > 4 * 1024 * 1024) return;
  return `data:${type};base64,${fs.readFileSync(chemin).toString('base64')}`;
}
