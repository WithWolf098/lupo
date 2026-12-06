import { useSyncExternalStore } from 'react';
import { PREFERENCES_DEFAUT, type Preferences } from '../shared/api';
import { api } from './api';
import { appliquerTheme } from './theme';
import { definirLangue } from './i18n';

/** Préférences de l'utilisateur, partagées par toute l'interface (éditeur, terminal, agents). */
let prefs: Preferences = PREFERENCES_DEFAUT;
const abonnes = new Set<() => void>();

export const lirePrefs = () => prefs;

export function definirPrefs(p: Preferences) {
  if (p === prefs) return;
  prefs = p;
  appliquerTheme(p.theme);
  definirLangue(p.langue);
  for (const f of abonnes) f();
}

/** Change des préférences et les applique tout de suite (thème, langue…). */
export async function changerPrefs(m: Partial<Preferences>): Promise<Preferences> {
  const r = await api.reglerPrefs(m);
  definirPrefs(r.prefs);
  return r.prefs;
}

export const usePrefs = () =>
  useSyncExternalStore((f) => {
    abonnes.add(f);
    return () => abonnes.delete(f);
  }, lirePrefs);

void api.lireReglages().then((r) => definirPrefs(r.prefs));
