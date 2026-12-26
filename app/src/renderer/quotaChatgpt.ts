// Dernières limites de l'abonnement ChatGPT (données par le Codex de ce PC), communes à tous les chats
// et gardées après une relance : la barre du bas les montre quand un chat ChatGPT est actif.
import { useSyncExternalStore } from 'react';
import type { QuotaChatgpt } from '../shared/api';
import { api } from './api';

export interface QuotaGarde {
  le: number;
  fenetres: QuotaChatgpt[];
}

const CLE = 'lupo.chatgpt.quota';
const abonnes = new Set<() => void>();

function lire(): QuotaGarde | null {
  try {
    const q = JSON.parse(localStorage.getItem(CLE) ?? 'null') as QuotaGarde | null;
    return q && Array.isArray(q.fenetres) ? q : null;
  } catch {
    return null;
  }
}
let garde = lire();

function changer(q: QuotaGarde | null) {
  garde = q;
  if (q) localStorage.setItem(CLE, JSON.stringify(q));
  else localStorage.removeItem(CLE);
  abonnes.forEach((f) => f());
}

export const noterQuotaChatgpt = (fenetres: QuotaChatgpt[]) => changer({ le: Date.now(), fenetres });

/** Redemande les chiffres. Lecture ratée (hors ligne…) : on garde les derniers. */
export function relireQuotaChatgpt(): void {
  api.quotaChatgpt().then(
    (fenetres) => (fenetres ? noterQuotaChatgpt(fenetres) : garde && changer(null)),
    (e) => console.warn('[chatgpt] limites :', e),
  );
}

// Déconnecté : le prochain compte peut être un autre.
api.surCompteChatgpt((e) => {
  if (e.connecte) relireQuotaChatgpt();
  else if (garde) changer(null);
});

const abonner = (f: () => void) => {
  abonnes.add(f);
  return () => abonnes.delete(f);
};
export const useQuotaChatgpt = () => useSyncExternalStore(abonner, () => garde);
