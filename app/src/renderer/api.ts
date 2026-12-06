import type { Api } from '../shared/api';
import { t } from './i18n';

declare global {
  interface Window {
    api: Api;
  }
}

export const api = window.api;

export const nomDe = (chemin: string) => chemin.split(/[\\/]/).pop() ?? chemin;

export function messageErreur(e: unknown): string {
  // Les erreurs IPC arrivent sous la forme « Error invoking remote method 'x': Error: message »
  // Messages du processus principal : traduits s'ils sont dans en.ts (texte exact), sinon gardés en français.
  return t(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
}
