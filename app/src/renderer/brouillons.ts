/**
 * Ce qui est en train d'être écrit dans la saisie d'un agent (texte + pièces jointes), gardé hors de React :
 * quand on change de section, le panneau de l'agent disparaît, mais son brouillon reste là pour le retour.
 * Sert aussi à poser un texte dans la saisie d'un agent sans l'envoyer (ex. l'id d'un son).
 */
import type { AssetGlisse, ImageJointe } from '../shared/api';

export interface ImageBrouillon extends ImageJointe {
  id: string;
  nom: string;
}

export interface Brouillon {
  saisie: string;
  images: ImageBrouillon[];
  fichiers: string[];
  assets: AssetGlisse[];
}

const vide = (): Brouillon => ({ saisie: '', images: [], fichiers: [], assets: [] });
const gardes = new Map<string, Brouillon>();

export const cleBrouillon = (projet: string, agent: string) => `${projet}|${agent}`;

export function lireBrouillon(cle: string): Brouillon {
  return gardes.get(cle) ?? vide();
}

export function ecrireBrouillonAgent(cle: string, b: Brouillon): void {
  if (!b.saisie && !b.images.length && !b.fichiers.length && !b.assets.length) gardes.delete(cle);
  else gardes.set(cle, b);
}

/** Ajoute un texte à la suite de la saisie de l'agent (sans l'envoyer) ; le panneau déjà affiché est prévenu. */
export function ajouterAuBrouillon(cle: string, texte: string): void {
  const b = lireBrouillon(cle);
  const s = b.saisie;
  const saisie = s.trim() ? `${s.replace(/\s+$/, '')}${/\n$/.test(s) ? '' : ' '}${texte}` : texte;
  ecrireBrouillonAgent(cle, { ...b, saisie });
  window.dispatchEvent(new CustomEvent('lupo:brouillon', { detail: { cle } }));
}
