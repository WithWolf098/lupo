import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import { sansAccents } from '../shared/texte';

/**
 * Mémoire des agents (« souviens-toi que… »). Deux notes Markdown, une ligne « - » par souvenir :
 * - projet  : <projet>/Notes/Mémoire des agents.md (visible et modifiable dans le panneau Notes) ;
 * - partout : %APPDATA%\Lupo\memoire.md (Réglages → Agents).
 * Les agents écrivent avec les outils retenir / oublier ; chaque nouvelle session reçoit les deux listes dans ses consignes.
 */

export type PorteeMemoire = 'projet' | 'partout';

const NOM_NOTE = 'Mémoire des agents.md';
const MAX_SOUVENIR = 400;
const MAX_SOUVENIRS = 80;

const fichierProjet = (projet: string) => path.join(projet, 'Notes', NOM_NOTE);
const fichierGlobal = () => path.join(app.getPath('userData'), 'memoire.md');
const fichierDe = (portee: PorteeMemoire, projet: string) => (portee === 'partout' ? fichierGlobal() : fichierProjet(projet));

const ENTETE: Record<PorteeMemoire, string> = {
  projet:
    '# Mémoire des agents\n\nCe que tu as demandé aux agents de retenir pour **ce projet** (« souviens-toi que… »). ' +
    'Tu peux modifier ou effacer une ligne : chaque nouvel agent relit cette note.\n',
  partout:
    '# Mémoire des agents (tous les projets)\n\nCe que tu as demandé aux agents de retenir dans **tous tes projets**. ' +
    'Modifiable dans Lupo : Réglages → Agents.\n',
};

/** « - texte *(2026-11-17)* » → « texte ». */
function lignesDe(texte: string): string[] {
  return texte
    .split(/\r?\n/)
    .filter((l) => /^\s*[-*]\s+\S/.test(l))
    .map((l) =>
      l
        .replace(/^\s*[-*]\s+/, '')
        .replace(/\s*\*\(\d{4}-\d{2}-\d{2}\)\*\s*$/, '')
        .trim(),
    )
    .filter(Boolean);
}

/** Lignes brutes du fichier (avec leur date), pour les réécrire sans rien perdre. */
function lire(portee: PorteeMemoire, projet: string): string {
  try {
    return fs.readFileSync(fichierDe(portee, projet), 'utf8');
  } catch {
    return '';
  }
}

export function lireMemoire(portee: PorteeMemoire, projet = ''): string[] {
  return lignesDe(lire(portee, projet));
}

/** Sans accents ni majuscules ni ponctuation, pour comparer. */
const plier = (s: string) =>
  sansAccents(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function ecrire(portee: PorteeMemoire, projet: string, souvenirs: { texte: string; date: string }[]): void {
  const f = fichierDe(portee, projet);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const corps = souvenirs.map((s) => `- ${s.texte}${s.date ? ` *(${s.date})*` : ''}`).join('\n');
  fs.writeFileSync(f, `${ENTETE[portee]}\n${corps}${corps ? '\n' : ''}`, 'utf8');
}

/** Souvenirs avec leur date (lue dans le fichier). */
function souvenirsDe(portee: PorteeMemoire, projet: string): { texte: string; date: string }[] {
  return lire(portee, projet)
    .split(/\r?\n/)
    .filter((l) => /^\s*[-*]\s+\S/.test(l))
    .map((l) => {
      const date = /\*\((\d{4}-\d{2}-\d{2})\)\*\s*$/.exec(l)?.[1] ?? '';
      return { texte: lignesDe(l)[0] ?? '', date };
    })
    .filter((s) => s.texte);
}

/** Outil retenir : ajoute un souvenir (une phrase), sans doublon. Renvoie le texte pour l'agent. */
export function retenir(portee: PorteeMemoire, projet: string, texte: string): string {
  const t = texte.replace(/\s+/g, ' ').trim().slice(0, MAX_SOUVENIR);
  if (!t) throw new Error('Rien à retenir : donne une phrase.');
  const liste = souvenirsDe(portee, projet);
  if (liste.some((s) => plier(s.texte) === plier(t))) return `Déjà dans la mémoire (${portee === 'partout' ? 'tous les projets' : 'ce projet'}) : « ${t} ».`;
  if (liste.length >= MAX_SOUVENIRS)
    throw new Error(`La mémoire est pleine (${MAX_SOUVENIRS} souvenirs). Propose à l'utilisateur d'en oublier (outil oublier) ou regroupe-les.`);
  liste.push({ texte: t, date: new Date().toISOString().slice(0, 10) });
  ecrire(portee, projet, liste);
  return portee === 'partout'
    ? `Retenu pour tous les projets : « ${t} ». (Réglages → Agents pour le revoir.) Les agents déjà ouverts le sauront à leur prochaine conversation.`
    : `Retenu pour ce projet : « ${t} ». (Note « Mémoire des agents » du panneau Notes.) Les agents déjà ouverts le sauront à leur prochaine conversation.`;
}

/** Outil oublier : retire les souvenirs qui contiennent le texte donné. */
export function oublier(portee: PorteeMemoire, projet: string, texte: string): string {
  const cle = plier(texte);
  const liste = souvenirsDe(portee, projet);
  if (!cle) throw new Error('Dis quoi oublier (quelques mots du souvenir).');
  const gardes = liste.filter((s) => !plier(s.texte).includes(cle));
  if (gardes.length === liste.length) {
    return `Aucun souvenir ne contient « ${texte} » (${portee === 'partout' ? 'tous les projets' : 'ce projet'}). Souvenirs actuels :\n${liste.map((s) => `- ${s.texte}`).join('\n') || '(aucun)'}`;
  }
  ecrire(portee, projet, gardes);
  const partis = liste.filter((s) => !gardes.includes(s)).map((s) => `- ${s.texte}`);
  return `Oublié :\n${partis.join('\n')}`;
}

/** Réglages → Agents : remplace toute la mémoire globale (les dates des souvenirs gardés sont conservées). */
export function ecrireMemoireGlobale(lignes: string[]): string[] {
  const avant = new Map(souvenirsDe('partout', '').map((s) => [plier(s.texte), s.date]));
  const vus = new Set<string>();
  const liste = lignes
    .map((l) => l.replace(/\s+/g, ' ').trim().slice(0, MAX_SOUVENIR))
    .filter((l) => l && !vus.has(plier(l)) && vus.add(plier(l)))
    .slice(0, MAX_SOUVENIRS)
    .map((texte) => ({ texte, date: avant.get(plier(texte)) ?? new Date().toISOString().slice(0, 10) }));
  ecrire('partout', '', liste);
  return liste.map((s) => s.texte);
}

/** Texte ajouté aux consignes d'une nouvelle session (vide s'il n'y a aucun souvenir). */
export function memoirePourConsignes(projet: string): string {
  const partout = lireMemoire('partout');
  const ici = lireMemoire('projet', projet);
  if (!partout.length && !ici.length) return '';
  const bloc = (titre: string, l: string[]) => (l.length ? `\n${titre} :\n${l.map((s) => `- ${s}`).join('\n')}` : '');
  return (
    `\n\nMémoire : ce que l'utilisateur t'a demandé de retenir (à respecter, sauf s'il dit le contraire maintenant) :` +
    bloc('Dans tous ses projets', partout) +
    bloc('Dans ce projet', ici)
  );
}
