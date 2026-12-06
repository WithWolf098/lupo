import { useEffect, useRef } from 'react';

/**
 * Commandes du menu Ctrl+K. Chaque partie de l'interface déclare les siennes tant qu'elle est affichée
 * (`useCommandes`) : l'App (projets, réglages…), l'espace du projet visible (sections, agents, fichiers…).
 */
export interface Commande {
  id: string;
  titre: string;
  /** Groupe affiché à droite (« Projet », « Réglages »…). */
  groupe: string;
  /** Raccourci affiché (« Ctrl+, »). */
  raccourci?: string;
  /** Mots en plus pour la recherche. */
  mots?: string;
  action: () => void;
}

const sources = new Map<string, () => Commande[]>();

export function toutesCommandes(): Commande[] {
  return [...sources.values()].flatMap((f) => {
    try {
      return f();
    } catch {
      return [];
    }
  });
}

/** Déclare des commandes tant que le composant est monté (et `actif` vrai). La liste est relue à chaque ouverture du menu. */
export function useCommandes(cle: string, actif: boolean, f: () => Commande[]): void {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!actif) return;
    sources.set(cle, () => ref.current());
    return () => {
      sources.delete(cle);
    };
  }, [cle, actif]);
}

/** Ouvre le menu Ctrl+K (aussi depuis un bouton). `mode` 'fichiers' = recherche de fichiers seulement. */
export const ouvrirPalette = (mode?: 'fichiers' | 'textes') => window.dispatchEvent(new CustomEvent('lupo:palette', { detail: mode }));

/** Fichier à ouvrir dans le projet visible (menu Ctrl+K). */
export interface FournisseurFichiers {
  projet: string;
  ouvrir: (chemin: string) => void;
}
let fichiers: FournisseurFichiers | null = null;
export const fournisseurFichiers = () => fichiers;
export function useFournisseurFichiers(actif: boolean, projet: string, ouvrir: (c: string) => void): void {
  const ref = useRef(ouvrir);
  ref.current = ouvrir;
  useEffect(() => {
    if (!actif) return;
    const f = { projet, ouvrir: (c: string) => ref.current(c) };
    fichiers = f;
    return () => {
      if (fichiers === f) fichiers = null;
    };
  }, [actif, projet]);
}

/** Insère un texte dans la saisie du chat actif (textes tout prêts, depuis Ctrl+K). */
export const insererDansChat = (texte: string) => window.dispatchEvent(new CustomEvent('lupo:inserer', { detail: texte }));
