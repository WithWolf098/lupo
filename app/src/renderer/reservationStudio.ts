// Réservation de Studio vue par l'interface : quel agent pilote Studio, qui attend son tour.
import { useSyncExternalStore } from 'react';
import type { ReservationStudio } from '../shared/api';
import { api } from './api';

const VIDE: ReservationStudio = { pilote: null, attente: [] };
const etats = new Map<string, ReservationStudio>();
const abonnes = new Set<() => void>();
// Le main envoie le chemin résolu (barres « \ ») : un projet noté avec « / » doit tomber sur la même clé.
const cle = (p: string) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const demandes = new Set<string>();
let branche = false;

function abonner(fn: () => void): () => void {
  if (!branche) {
    branche = true;
    api.surReservationStudio((projet, e) => {
      etats.set(cle(projet), e);
      abonnes.forEach((f) => f());
    });
  }
  abonnes.add(fn);
  return () => abonnes.delete(fn);
}

export function useReservationStudio(projet: string): ReservationStudio {
  const k = cle(projet);
  if (!demandes.has(k)) {
    demandes.add(k);
    void api
      .reservationStudio(projet)
      .then((e) => {
        if (!etats.has(k)) {
          etats.set(k, e);
          abonnes.forEach((f) => f());
        }
      })
      .catch(() => demandes.delete(k));
  }
  return useSyncExternalStore(abonner, () => etats.get(k) ?? VIDE);
}
