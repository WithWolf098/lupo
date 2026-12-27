import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Note de suivi du jeu (`Notes/Suivi du jeu.md`) : où en est le jeu, ce qui reste, les décisions prises.
 * Les agents la tiennent à jour ; chaque nouvelle session la reçoit dans ses consignes (début seulement si elle est longue).
 */

export const NOTE_SUIVI = 'Suivi du jeu.md';
export const MAX_CONSIGNES = 5000;

export const MODELE_SUIVI = (nom: string) => `# Suivi de ${nom}

> Tenu à jour par les agents à la fin de chaque tour important. Relu par chaque nouvel agent.

## Où on en est
- Rien de construit pour l'instant.

## En cours / à faire
- [ ] Décrire le jeu en une phrase

## Décisions prises
-
`;

/** Texte ajouté aux consignes d'une nouvelle session. */
export function suiviPourConsignes(projet: string): string {
  let texte = '';
  try {
    texte = fs.readFileSync(path.join(projet, 'Notes', NOTE_SUIVI), 'utf8').trim();
  } catch {
    return `\n\nSuivi du jeu : la note Notes/${NOTE_SUIVI} n'existe pas encore. Crée-la à la fin du premier tour où tu construis ou décides quelque chose (sections « Où on en est », « En cours / à faire », « Décisions prises »).`;
  }
  const coupe = texte.length > MAX_CONSIGNES;
  if (coupe) texte = texte.slice(0, MAX_CONSIGNES);
  return `\n\nSuivi du jeu (note Notes/${NOTE_SUIVI}, relue au début de chaque conversation${coupe ? ' ; seulement le début : lis la suite si tu en as besoin' : ''}) :\n<suivi>\n${texte}\n</suivi>`;
}
