import { api } from './api';

const VARIABLES = ['fond', 'panneau', 'panneau-2', 'survol', 'bord', 'bord-fort', 'texte', 'attenue', 'accent'];

/** Notification Lupo aux couleurs du thème actuel, avec le son des Réglages. Vrai si l'utilisateur a cliqué dessus. */
export function notifierBureau(titre: string, texte: string): Promise<boolean> {
  const style = getComputedStyle(document.documentElement);
  const couleurs: Record<string, string> = {};
  for (const v of VARIABLES) {
    const c = style.getPropertyValue(`--${v}`).trim();
    if (c) couleurs[v] = c;
  }
  return api.notifier({ titre, texte, couleurs }).catch(() => false);
}
