import type { Langue } from '../shared/api';
import { EN } from './en';

/**
 * Langue de l'interface. Les textes sont écrits en français dans le code : `t('Réglages')`.
 * En anglais, la traduction vient de `en.ts` (clé = le texte français exact) ; un texte sans traduction reste en français.
 * Variables : `t('Fermer « {nom} » ?', { nom })`.
 */
let langue: Langue = 'fr';

export function definirLangue(l: Langue): void {
  langue = l;
  document.documentElement.lang = l;
}

export const langueActuelle = () => langue;

export function t(fr: string, vars?: Record<string, string | number>): string {
  const s = langue === 'en' ? (EN[fr] ?? fr) : fr;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Pluriel simple : t1 si n vaut 1, sinon tn (les deux passés à t, avec {n}). */
export const tn = (n: number, un: string, plusieurs: string, vars?: Record<string, string | number>) => t(n === 1 ? un : plusieurs, { n, ...vars });
