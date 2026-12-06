import type { AlerteRadar, RecapRadar } from '../shared/api';
import { api } from './api';
import { notifierBureau } from './notifier';
import { lirePrefs } from './prefs';
import { langueActuelle, t } from './i18n';

/**
 * Alertes du radar (un favori qui monte) → notification Lupo, même quand Lupo est au premier plan.
 * Un clic ouvre l'onglet Radar : sur la fiche du jeu (une seule alerte de jeu) ou sur la vue Favoris.
 */

export interface OuvertureRadar {
  vue: 'favoris' | 'createurs' | 'recap' | 'themes';
  jeu?: number;
  /** Fiche d'un thème à ouvrir (alerte « ton thème monte »). */
  theme?: string;
}

/** Demande d'ouverture gardée pour l'écran Radar s'il n'est pas encore affiché. */
let enAttente: OuvertureRadar | null = null;

export function prendreOuvertureRadar(): OuvertureRadar | null {
  const o = enAttente;
  enAttente = null;
  return o;
}

function demanderOuverture(o: OuvertureRadar) {
  enAttente = o;
  window.dispatchEvent(new CustomEvent('lupo:radar', { detail: o }));
}

const nf = (max = 0) => new Intl.NumberFormat(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: max });
/** « ×1,5 » (une décimale au plus). */
export const fois = (r: number) => `×${nf(1).format(r)}`;

/** Petit repère à côté d'une alerte (liste des alertes du radar). */
export function badgeAlerte(a: AlerteRadar): string {
  if (a.sorte === 'regulier') return t('3 j de hausse');
  if (a.sorte === 'nouveau') return t('nouveau jeu');
  if (a.sorte === 'depasse') return t('passe devant');
  if (a.sorte === 'themeMonte') return `+${nf().format(a.ratio)} %`;
  return fois(a.ratio);
}

export function texteAlerte(a: AlerteRadar): { titre: string; texte: string } {
  if (a.sorte === 'nouveau') return { titre: t('Nouveau jeu de {studio}', { studio: a.auteur ?? '?' }), texte: a.nom };
  if (a.sorte === 'depasse')
    return {
      titre: t('« {concurrent} » passe devant « {jeu} »', { concurrent: a.auteur ?? '?', jeu: a.nom }),
      texte: t('{n} joueurs (toi : {m})', { n: nf().format(a.joueurs), m: nf().format(Math.round(a.joueurs / Math.max(0.01, a.ratio))) }),
    };
  if (a.sorte === 'themeMonte')
    return {
      titre: t('Ton thème « {mot} » monte', { mot: a.auteur ?? '?' }),
      texte: t('+{p} % en 7 jours · {n} joueurs', { p: nf().format(a.ratio), n: nf().format(a.joueurs) }),
    };
  const titre = a.type === 'theme' ? t('Thème « {mot} »', { mot: a.nom }) : a.nom;
  const joueurs = t('{n} joueurs', { n: nf().format(a.joueurs) });
  const quoi = a.sorte === 'regulier' ? t('Monte depuis 3 jours de suite') : t('{x} depuis l’étoile', { x: fois(a.ratio) });
  return { titre, texte: `${quoi} · ${joueurs}` };
}

/** « 14 h » / « 3 j » : durée d'une absence. */
export function dureeAbsence(depuis: number, jusqua = Date.now()): string {
  const h = Math.max(1, Math.round((jusqua - depuis) / 3_600_000));
  return h < 48 ? t('{n} h', { n: h }) : t('{n} j', { n: Math.round(h / 24) });
}

/** Un favori a « bougé » : palier franchi, 3 jours de hausse, ou ±10 % depuis ton départ. */
export const aBouge = (f: RecapRadar['favoris'][number]) => !!f.palier || !!f.regulier || (!!f.avant && Math.abs(f.apres / f.avant - 1) >= 0.1);

export function texteRecap(r: RecapRadar): { titre: string; texte: string } {
  const bouges = r.favoris.filter(aBouge).length;
  const montent = r.jeunes.length + r.nouveaux.length;
  const studios = r.studios.reduce((n, s) => n + s.jeux.length, 0);
  const morceaux = [
    bouges ? (bouges === 1 ? t('1 favori a bougé') : t('{n} favoris ont bougé', { n: bouges })) : '',
    studios ? (studios === 1 ? t('1 jeu de tes studios') : t('{n} jeux de tes studios', { n: studios })) : '',
    montent ? (montent === 1 ? t('1 jeu monte') : t('{n} jeux montent', { n: montent })) : '',
    r.themes.length ? (r.themes.length === 1 ? t('1 thème monte') : t('{n} thèmes montent', { n: r.themes.length })) : '',
  ].filter(Boolean);
  return { titre: t('Pendant ton absence ({duree})', { duree: dureeAbsence(r.depuis, r.le) }), texte: morceaux.join(' · ') || t('Rien de neuf') };
}

/** À brancher une fois (App) ; ouvrir() affiche l'onglet Radar. */
export function ecouterAlertesRadar(ouvrir: () => void): () => void {
  // Récap après une absence : une seule notification, le clic ouvre la vue « Depuis ta dernière visite ».
  const finRecap = api.surRecapRadar((r) => {
    if (!lirePrefs().notifications) return;
    const { titre, texte } = texteRecap(r);
    void notifierBureau(titre, texte).then((clic) => {
      if (!clic) return;
      ouvrir();
      demanderOuverture({ vue: 'recap' });
    });
  });
  const finAlertes = api.surAlertesRadar((alertes) => {
    if (!alertes.length || !lirePrefs().notifications) return;
    const seule = alertes.length === 1 ? alertes[0] : null;
    const { titre, texte } = seule
      ? texteAlerte(seule)
      : { titre: t('Radar : {n} nouvelles', { n: alertes.length }), texte: alertes.map((a) => a.nom).join(' · ') };
    void notifierBureau(titre, texte).then((clic) => {
      if (!clic) return;
      ouvrir();
      if (seule?.sorte === 'themeMonte' && seule.auteur) return demanderOuverture({ vue: 'themes', theme: seule.auteur });
      const jeu = seule?.jeu ?? (seule?.type === 'jeu' ? Number(seule.cle) : undefined);
      demanderOuverture({ vue: seule?.sorte === 'nouveau' ? 'createurs' : 'favoris', jeu });
    });
  });
  return () => {
    finRecap();
    finAlertes();
  };
}
