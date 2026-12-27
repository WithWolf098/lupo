import * as fs from 'node:fs';
import * as path from 'node:path';
import { sansAccents } from '../shared/texte';
import { MAX_CONSIGNES, MODELE_SUIVI, NOTE_SUIVI } from './suivi';

/**
 * Notes de conception (`Notes/Conception/<Thème>.md`) : les décisions détaillées du jeu, une note par thème
 * (tours, économie, vagues…). La mémoire des agents reste courte et renvoie vers elles. Claude les écrit comme des
 * fichiers ; ChatGPT passe par `ecrireConception` (outil noter_conception), son seul accès en écriture aux notes :
 * ce dossier, et `Notes/Suivi du jeu.md` (note « Suivi du jeu »).
 * Tout texte retiré (ici ou dans la mémoire) est gardé dans `Notes/Archives/`. Sans Electron (testable en Node).
 */

export const DOSSIER_CONCEPTION = 'Conception';
export const DOSSIER_ARCHIVES = 'Archives';
const NOTE_ARCHIVE = 'Décisions remplacées.md';
const MAX_NOTES = 40;
const MAX_TEXTE = 20_000;
const MAX_NOTE = 200_000;

/** Sans accents ni majuscules ni ponctuation, pour comparer. */
export const plier = (s: string) =>
  sansAccents(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const enLf = (s: string) => s.replace(/\r\n?/g, '\n');

/** Sous-dossier de Notes/, créé si besoin ; refuse un lien qui mènerait hors du projet. */
function dossierNotes(projet: string, nom: string): string {
  const d = path.join(projet, 'Notes', nom);
  fs.mkdirSync(d, { recursive: true });
  const rel = path.relative(fs.realpathSync(projet), fs.realpathSync(d));
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Le dossier Notes/${nom} mène hors du projet : écriture refusée.`);
  return d;
}

/** Ajoute à un fichier d'archive le texte retiré, avec sa date et sa provenance. */
export function archiverDans(fichier: string, source: string, texte: string): void {
  if (!fs.existsSync(fichier)) {
    fs.writeFileSync(
      fichier,
      '# Décisions remplacées\n\n> Anciennes valeurs, gardées pour mémoire. **Ne plus les utiliser** : les bonnes sont dans la mémoire des agents et les notes de conception.\n',
      'utf8',
    );
  }
  fs.appendFileSync(fichier, `\n**Retiré le ${aujourdhui()} de « ${source} »**\n\n${enLf(texte).trim()}\n`, 'utf8');
}

export function archiver(projet: string, source: string, texte: string): void {
  archiverDans(path.join(dossierNotes(projet, DOSSIER_ARCHIVES), NOTE_ARCHIVE), source, texte);
}

/** Notes de conception du projet et leurs parties (titres « ## »). */
export function notesConception(projet: string): { nom: string; parties: string[] }[] {
  const d = path.join(projet, 'Notes', DOSSIER_CONCEPTION);
  let noms: string[];
  try {
    noms = fs
      .readdirSync(d, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.md$/i.test(e.name))
      .map((e) => e.name);
  } catch {
    return [];
  }
  return noms
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((n) => {
      let parties: string[] = [];
      try {
        parties = [...fs.readFileSync(path.join(d, n), 'utf8').matchAll(/^##[ \t]+(.+?)[ \t]*\r?$/gm)].map((m) => m[1]);
      } catch {
        /* illisible : le nom suffit */
      }
      return { nom: n.replace(/\.md$/i, ''), parties };
    });
}

/** Liste des notes, ajoutée aux consignes d'une nouvelle session (leur contenu se lit au besoin). */
export function conceptionPourConsignes(projet: string): string {
  const l = notesConception(projet).slice(0, MAX_NOTES);
  if (!l.length) return '';
  return (
    `\n\nNotes de conception (Notes/${DOSSIER_CONCEPTION}/) : les décisions détaillées du jeu, par thème. Lis celle du sujet AVANT d'en parler, de concevoir ou de coder ; ses valeurs font foi :\n` +
    l.map((n) => `- ${n.nom}.md${n.parties.length ? ` (${n.parties.slice(0, 12).join(', ')})` : ''}`).join('\n')
  );
}

const NOM_SUIVI = NOTE_SUIVI.replace(/\.md$/i, '');

/** La note demandée est-elle le suivi du jeu (`Notes/Suivi du jeu.md`) ? */
export const estSuivi = (note: string) => plier(note.replace(/^.*[\\/]/, '').replace(/\.md$/i, '')) === plier(NOM_SUIVI);

/** Nom de fichier sûr : un seul niveau, sans caractère interdit par Windows. */
function nomPropre(note: string): string {
  const nom = note
    .trim()
    .replace(/^Notes[\\/]+/i, '')
    .replace(new RegExp(`^${DOSSIER_CONCEPTION}[\\\\/]+`, 'i'), '')
    .replace(/\.md$/i, '')
    .trim();
  if (/[\\/]/.test(nom)) throw new Error('« note » : un nom de thème simple, sans dossier (ex. « Économie »).');
  const propre = nom
    .replace(/[<>:"|?*\u0000-\u001f]/g, '')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 60)
    .trim();
  if (!plier(propre)) throw new Error('Donne le nom de la note (un thème, ex. « Économie »).');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(propre)) throw new Error(`« ${propre} » est un nom réservé par Windows : choisis-en un autre.`);
  return propre;
}

/** Ajoute `texte` après `avant` : à la suite d'une liste ou d'un tableau, sinon nouveau paragraphe. */
function ajouterApres(avant: string, texte: string): string {
  const a = avant
    .trimEnd()
    .replace(/\n[ \t]*-$/, '\n')
    .trimEnd(); // puce vide laissée par le modèle : remplacée
  const fin = a.slice(a.lastIndexOf('\n') + 1).trimStart()[0];
  const suite = (fin === '-' || fin === '|') && texte[0] === fin;
  return `${a}${suite ? '\n' : '\n\n'}${texte}\n`;
}

function ajouterDansPartie(contenu: string, partie: string, texte: string): string {
  const titre = partie
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const lignes = contenu.split('\n');
  const debut = lignes.findIndex((l) => /^##\s/.test(l) && plier(l) === plier(titre));
  if (debut < 0) return ajouterApres(contenu, `## ${titre}\n\n${texte}`);
  let fin = lignes.findIndex((l, i) => i > debut && /^##?\s/.test(l));
  if (fin < 0) fin = lignes.length;
  const apres = lignes.slice(fin).join('\n');
  return ajouterApres(lignes.slice(0, fin).join('\n'), texte) + (apres ? `\n${apres}` : '');
}

export interface EcritureConception {
  /** Thème = nom de la note, créée si elle n'existe pas ; « Suivi du jeu » = la note de suivi. */
  note: string;
  /** Texte à écrire (Markdown) ; vide avec `remplace` = retirer. */
  texte: string;
  /** Passage exact à remplacer ; absent = ajouter. */
  remplace?: string;
  /** Titre « ## » où ajouter ; créé s'il manque. */
  partie?: string;
}

/** Crée, complète ou corrige une note de conception ou le suivi du jeu. Renvoie le texte pour l'agent. */
export function ecrireConception(projet: string, e: EcritureConception): string {
  const suivi = estSuivi(e.note);
  const demande = suivi ? NOM_SUIVI : nomPropre(e.note);
  const texte = enLf(e.texte).trim();
  const remplace = enLf(e.remplace ?? '').trim();
  if (!texte && !remplace) throw new Error('Rien à écrire : donne « texte », ou « remplace » pour retirer un passage.');
  if (texte.length > MAX_TEXTE) throw new Error(`Texte trop long (${MAX_TEXTE} caractères au plus) : écris en plusieurs fois.`);

  const existantes = notesConception(projet);
  const nom = suivi ? NOM_SUIVI : existantes.find((n) => plier(n.nom) === plier(demande))?.nom;
  if (!nom) {
    if (remplace) throw new Error(`La note « ${demande} » n'existe pas. Notes : ${existantes.map((n) => n.nom).join(', ') || '(aucune)'}.`);
    if (existantes.length >= MAX_NOTES) throw new Error(`Déjà ${MAX_NOTES} notes de conception : complète une note existante.`);
  }
  const vrai = nom ?? demande;
  const f = path.join(dossierNotes(projet, suivi ? '' : DOSSIER_CONCEPTION), `${vrai}.md`);
  const rel = suivi ? `Notes/${NOTE_SUIVI}` : `Notes/${DOSSIER_CONCEPTION}/${vrai}.md`;
  const avant = nom && fs.existsSync(f) ? enLf(fs.readFileSync(f, 'utf8')) : suivi ? MODELE_SUIVI(path.basename(projet)) : `# ${vrai}\n`;

  let apres: string;
  if (remplace) {
    const i = avant.indexOf(remplace);
    if (i < 0) throw new Error(`Passage introuvable dans ${rel} : relis la note et recopie le texte exact, sans les numéros de ligne.`);
    if (avant.indexOf(remplace, i + 1) >= 0) throw new Error(`Ce passage est plusieurs fois dans ${rel} : recopie-en plus long pour n'en viser qu'un.`);
    let fin = i + remplace.length;
    // Ligne entière retirée : ne pas laisser de ligne vide au milieu d'une liste ou d'un tableau.
    if (!texte && (i === 0 || avant[i - 1] === '\n') && avant[fin] === '\n') fin++;
    apres = avant.slice(0, i) + texte + avant.slice(fin);
  } else {
    // Une note neuve peut arriver avec son propre titre « # ».
    const corps = nom ? texte : texte.replace(/^#[ \t]+.*\n*/, '');
    apres = !corps ? avant : e.partie?.trim() ? ajouterDansPartie(avant, e.partie, corps) : ajouterApres(avant, corps);
  }
  if (apres.length > MAX_NOTE) throw new Error(`${rel} serait trop longue : crée une autre note pour une partie du sujet.`);
  if (remplace) archiver(projet, suivi ? vrai : `${DOSSIER_CONCEPTION}/${vrai}`, remplace);
  fs.writeFileSync(f, apres, 'utf8');
  if (!nom) return `Note créée : ${rel}.`;
  const long =
    suivi && apres.trim().length > MAX_CONSIGNES
      ? ` ⚠ Suivi trop long (${apres.trim().length} caractères) : les agents n'en reçoivent que les ${MAX_CONSIGNES} premiers. Retire ce qui est vieux et mets le détail dans les notes de conception.`
      : '';
  if (!remplace) return `Ajouté dans ${rel}.${long}`;
  return `${texte ? 'Remplacé' : 'Retiré'} dans ${rel} (l'ancien texte est dans Notes/${DOSSIER_ARCHIVES}/${NOTE_ARCHIVE}).${long}`;
}
