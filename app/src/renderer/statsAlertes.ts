import type { BaisseStat, ErreurJoueurs } from '../shared/stats';
import { langueActuelle, t } from './i18n';

/** Texte de la notification « un chiffre de ton jeu baisse » (une ligne, détails dans l'onglet Statistiques). */
export function texteAlerteStats(a: { nom: string; baisses: BaisseStat[] }): { titre: string; texte: string } {
  const nf = new Intl.NumberFormat(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: 1 });
  const morceaux = a.baisses.map((b) =>
    b.cle === 'actifs'
      ? t('Joueurs par jour : {a} → {b}', { a: nf.format(b.avant), b: nf.format(b.apres) })
      : t('Retour J1 : {a} % → {b} %', { a: nf.format(b.avant * 100), b: nf.format(b.apres * 100) }),
  );
  return { titre: t('{nom} : un chiffre baisse', { nom: a.nom }), texte: morceaux.join(' · ') };
}

/** Texte de la notification « nouvelle erreur chez les joueurs » : le début du message de la plus fréquente. */
export function texteAlerteErreurs(a: { nom: string; erreurs: ErreurJoueurs[] }): { titre: string; texte: string } {
  const n = a.erreurs.length;
  const message = (a.erreurs[0]?.message.split('\n')[0] ?? '').slice(0, 110);
  if (n === 1 && a.erreurs[0].revenue) return { titre: t('{nom} : une erreur corrigée est revenue', { nom: a.nom }), texte: message };
  return {
    titre: n > 1 ? t('{nom} : {n} nouvelles erreurs chez les joueurs', { nom: a.nom, n }) : t('{nom} : nouvelle erreur chez les joueurs', { nom: a.nom }),
    texte: message,
  };
}
