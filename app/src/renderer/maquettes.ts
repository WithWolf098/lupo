// Maquettes en cours (carte des exemples du chat) : gardées ici, par demande de l'agent, pour ne pas les perdre
// quand la carte disparaît de l'écran (autre onglet, autre projet) pendant que ChatGPT dessine.
import { useSyncExternalStore } from 'react';
import type { DemandeMaquette, Maquette } from '../shared/api';
import { api, messageErreur } from './api';

export interface EtatMaquette {
  /** Texte modifié par l'utilisateur dans la carte. */
  description?: string;
  /** Versions faites, dans l'ordre. */
  versions: Maquette[];
  /** Version affichée. */
  vue: number;
  enCours: boolean;
  etape?: string;
  erreur?: string;
}

const VIDE: EtatMaquette = { versions: [], vue: 0, enCours: false };
const etats = new Map<string, EtatMaquette>();
const abonnes = new Set<() => void>();
let ecoute = false;

export function changerMaquette(demande: string, c: Partial<EtatMaquette>): void {
  etats.set(demande, { ...(etats.get(demande) ?? VIDE), ...c });
  for (const f of abonnes) f();
}

export function useMaquette(demande: string): EtatMaquette {
  return useSyncExternalStore(
    (f) => {
      abonnes.add(f);
      return () => abonnes.delete(f);
    },
    () => etats.get(demande) ?? VIDE,
  );
}

export async function dessinerMaquette(projet: string, demande: string, d: DemandeMaquette): Promise<void> {
  if (etats.get(demande)?.enCours) return;
  if (!ecoute) {
    ecoute = true;
    api.surEtapeMaquette((id, etape) => etats.get(id)?.enCours && changerMaquette(id, { etape }));
  }
  changerMaquette(demande, { enCours: true, etape: undefined, erreur: undefined });
  try {
    const m = await api.creerMaquette(projet, demande, d);
    const e = etats.get(demande);
    if (!e) return; // carte fermée entre-temps
    changerMaquette(demande, { enCours: false, versions: [...e.versions, m], vue: e.versions.length });
  } catch (e) {
    if (!etats.has(demande)) return;
    const message = messageErreur(e);
    changerMaquette(demande, { enCours: false, erreur: /Arrêté par l’utilisateur/.test(String((e as Error)?.message)) ? undefined : message });
  }
}

/** Carte répondue ou annulée : arrête le dessin en cours et oublie les images. */
export function fermerMaquette(demande: string): void {
  if (etats.get(demande)?.enCours) void api.arreterMaquette(demande);
  etats.delete(demande);
  for (const f of abonnes) f();
}
