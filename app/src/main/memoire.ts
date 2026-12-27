import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import { archiver, archiverDans, plier } from './notesConception';

/**
 * Mémoire des agents (« souviens-toi que… »). Deux notes Markdown, une ligne « - » par souvenir :
 * - projet  : <projet>/Notes/Mémoire des agents.md (visible et modifiable dans le panneau Notes) ;
 * - partout : %APPDATA%\Lupo\memoire.md (Réglages → Agents).
 * Les agents écrivent avec les outils retenir / oublier ; chaque nouvelle session reçoit les deux listes dans ses consignes.
 * Elle reste donc courte : les détails du jeu vont dans les notes de conception (`notesConception.ts`).
 */

export type PorteeMemoire = 'projet' | 'partout';

const NOM_NOTE = 'Mémoire des agents.md';
const MAX_SOUVENIR = 400;
const MAX_SOUVENIRS = 80;
/** À partir d'ici, l'agent est prévenu qu'il faut ranger. */
const PRESQUE_PLEINE = 60;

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

const enListe = (l: { texte: string }[]) => l.map((s) => `- ${s.texte}`).join('\n') || '(aucun)';

/** Le seul souvenir visé par quelques mots (ou par sa phrase entière) ; plusieurs ou aucun = erreur avec la liste, pour préciser. */
function viser(liste: { texte: string; date: string }[], mots: string, portee: PorteeMemoire) {
  const cle = plier(mots);
  if (!cle) throw new Error('Dis quel souvenir (quelques mots de sa phrase).');
  const exacts = liste.filter((s) => plier(s.texte) === cle);
  const trouves = exacts.length ? exacts : liste.filter((s) => plier(s.texte).includes(cle));
  if (trouves.length === 1) return trouves[0];
  if (trouves.length)
    throw new Error(`Rien n'a changé : ${trouves.length} souvenirs contiennent « ${mots} ». Un seul à la fois, donne plus de mots :\n${enListe(trouves)}`);
  throw new Error(
    `Aucun souvenir ne contient « ${mots} » (${portee === 'partout' ? 'tous les projets' : 'ce projet'}). Souvenirs actuels :\n${enListe(liste)}`,
  );
}

/** Garde le souvenir retiré : Notes/Archives du projet, ou memoire-archive.md à côté de la mémoire globale. */
function garder(portee: PorteeMemoire, projet: string, s: { texte: string; date: string }): void {
  const ligne = `- ${s.texte}${s.date ? ` *(${s.date})*` : ''}`;
  if (portee === 'partout') archiverDans(path.join(app.getPath('userData'), 'memoire-archive.md'), 'Mémoire des agents', ligne);
  else archiver(projet, 'Mémoire des agents', ligne);
}

/** Outil retenir : ajoute un souvenir (une phrase), sans doublon, ou remplace celui que désigne `remplace`. Renvoie le texte pour l'agent. */
export function retenir(portee: PorteeMemoire, projet: string, texte: string, remplace?: string): string {
  const t = texte.replace(/\s+/g, ' ').trim().slice(0, MAX_SOUVENIR);
  if (!t) throw new Error('Rien à retenir : donne une phrase.');
  const liste = souvenirsDe(portee, projet);
  if (remplace?.trim()) {
    const ancien = viser(liste, remplace, portee);
    if (ancien.texte === t) return `Déjà dans la mémoire : « ${t} ».`;
    garder(portee, projet, ancien);
    const nouveau = { texte: t, date: new Date().toISOString().slice(0, 10) };
    ecrire(
      portee,
      projet,
      liste.filter((s) => s === ancien || plier(s.texte) !== plier(t)).map((s) => (s === ancien ? nouveau : s)),
    );
    return `Remplacé : « ${ancien.texte} » → « ${t} ». Les agents déjà ouverts le sauront à leur prochaine conversation.`;
  }
  if (liste.some((s) => plier(s.texte) === plier(t))) return `Déjà dans la mémoire (${portee === 'partout' ? 'tous les projets' : 'ce projet'}) : « ${t} ».`;
  if (liste.length >= MAX_SOUVENIRS)
    throw new Error(
      `La mémoire est pleine (${MAX_SOUVENIRS} souvenirs) : rien n'est enregistré. ` +
        (portee === 'partout'
          ? "Propose à l'utilisateur d'en retirer (outil oublier), ou remplace un souvenir dépassé (« remplace »)."
          : "Si la décision en corrige une, remplace-la (« remplace »). Sinon, écris-la dans la note de conception de son thème (Notes/Conception), puis propose à l'utilisateur d'y ranger les souvenirs du même thème et de les retirer d'ici."),
    );
  liste.push({ texte: t, date: new Date().toISOString().slice(0, 10) });
  ecrire(portee, projet, liste);
  const alerte =
    portee === 'projet' && liste.length >= PRESQUE_PLEINE
      ? ` ⚠ Mémoire bientôt pleine (${liste.length} sur ${MAX_SOUVENIRS}) : dis-le à l'utilisateur et propose de ranger les décisions par thème dans Notes/Conception.`
      : '';
  return portee === 'partout'
    ? `Retenu pour tous les projets : « ${t} ». (Réglages → Agents pour le revoir.) Les agents déjà ouverts le sauront à leur prochaine conversation.`
    : `Retenu pour ce projet : « ${t} ». (Note « Mémoire des agents » du panneau Notes.) Les agents déjà ouverts le sauront à leur prochaine conversation.${alerte}`;
}

/** Outil oublier : retire un souvenir, désigné par quelques mots. Un seul à la fois. */
export function oublier(portee: PorteeMemoire, projet: string, texte: string): string {
  const liste = souvenirsDe(portee, projet);
  const parti = viser(liste, texte, portee);
  garder(portee, projet, parti);
  ecrire(
    portee,
    projet,
    liste.filter((s) => s !== parti),
  );
  return `Oublié : « ${parti.texte} ».`;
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
