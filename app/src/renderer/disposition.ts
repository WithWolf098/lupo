import { useCallback, useEffect, useRef, useState } from 'react';
import { DISPOSITION_DEFAUT, type Disposition } from '../shared/api';
import { changerPrefs, lirePrefs, usePrefs } from './prefs';

/**
 * Disposition de l'espace de travail (tailles des zones, panneaux ouverts), commune à tous les projets
 * et gardée dans les préférences (`reglages.json`).
 *
 * On garde ici la dernière disposition envoyée : deux changements rapprochés (ex. deux panneaux fermés
 * avant la réponse du processus principal) ne s'écrasent pas l'un l'autre.
 */
let courante: Disposition | null = null;

export function sauverDisposition(m: Partial<Disposition>) {
  courante = { ...(courante ?? lirePrefs().disposition), ...m };
  void changerPrefs({ disposition: courante }).catch(() => {});
}

/** Disposition d'origine (Réglages → Système → « Réinitialiser ») : à enregistrer dans les préférences. */
export function dispositionOrigine() {
  courante = null;
  return DISPOSITION_DEFAUT;
}

/**
 * Un réglage de la disposition : valeur affichée, changement local (ex. pendant un glisser, sans rien écrire)
 * et `enregistrer` (au relâchement de la souris, ou au clic sur un bouton).
 * Si la valeur enregistrée change ailleurs (autre projet, réinitialisation), elle est reprise ici.
 */
export function useDispo<K extends keyof Disposition>(cle: K) {
  const enregistree = usePrefs().disposition[cle];
  const [valeur, setValeur] = useState<Disposition[K]>(enregistree);
  // Valeur à jour tout de suite (un relâchement de souris peut arriver avant le rendu de React).
  const ref = useRef(valeur);
  const changer = useCallback((f: Disposition[K] | ((v: Disposition[K]) => Disposition[K])) => {
    ref.current = typeof f === 'function' ? (f as (v: Disposition[K]) => Disposition[K])(ref.current) : f;
    setValeur(ref.current);
  }, []);
  useEffect(() => changer(enregistree), [enregistree, changer]);
  const enregistrer = useCallback(
    (v?: Disposition[K]) => {
      if (v !== undefined) changer(v);
      sauverDisposition({ [cle]: ref.current } as Partial<Disposition>);
    },
    [cle, changer],
  );
  return [valeur, changer, enregistrer] as const;
}
