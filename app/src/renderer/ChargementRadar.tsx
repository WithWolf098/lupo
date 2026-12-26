import { useEffect, useState } from 'react';
import type { EtatRadar } from '../shared/api';
import { api } from './api';
import { t } from './i18n';

/** Barre « Récupération des données du radar » (rien quand le radar est au repos). L'étape en cours est dans l'infobulle. */
export function ChargementRadar({ etat, flottant }: { etat: EtatRadar | null; flottant?: boolean }) {
  if (!etat?.enCours) return null;
  const pct = Math.round((etat.progres ?? 0) * 100);
  return (
    <div
      className={`chargement-radar ${flottant ? 'flottant' : ''}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={t('Récupération des données du radar')}
      title={`${t(etat.enCours)}\n${t('Le radar travaille en arrière-plan : tu peux continuer à utiliser Lupo.')}`}
    >
      <span className="titre">{t('Récupération des données du radar')}</span>
      <span className="piste">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="pct">{pct} %</span>
    </div>
  );
}

/** Au lancement, hors de l'onglet Radar : seulement pour le premier relevé (pas toutes les 30 minutes). */
export function ChargementRadarLancement() {
  const [etat, setEtat] = useState<EtatRadar | null>(null);
  useEffect(() => {
    void api.etatRadar().then(setEtat, () => {});
    return api.surEtatRadar(setEtat);
  }, []);
  return etat?.lancement ? <ChargementRadar etat={etat} flottant /> : null;
}
