import { useEffect, useState } from 'react';
import type { DepenseClaude, JaugeUsage, UsageClaude } from '../shared/api';
import { api } from './api';
import { langueActuelle, t } from './i18n';

/** Durée restante avant la remise à zéro : « 2 h 15 », « 35 min », « 3 j 4 h ». */
function dans(reset: number | null): string {
  if (!reset) return '';
  const min = Math.max(0, Math.round((reset - Date.now()) / 60000));
  if (min >= 1440) return t('{j} j {h} h', { j: Math.floor(min / 1440), h: Math.floor((min % 1440) / 60) });
  if (min >= 60) return t('{h} h {m}', { h: Math.floor(min / 60), m: String(min % 60).padStart(2, '0') });
  return t('{m} min', { m: min });
}

/** « il y a 12 min », « il y a 3 h », « il y a 2 j ». */
function ilYa(le: number): string {
  const min = Math.max(1, Math.round((Date.now() - le) / 60000));
  if (min >= 1440) return t('il y a {n} j', { n: Math.floor(min / 1440) });
  if (min >= 60) return t('il y a {n} h', { n: Math.floor(min / 60) });
  return t('il y a {n} min', { n: min });
}

function Jauge({ nom, j, ancien }: { nom: string; j: JaugeUsage | null; ancien?: number }) {
  const pct = j ? Math.round(j.pct) : 0;
  const niveau = j ? (pct >= 90 ? 'rouge' : pct >= 75 ? 'orange' : '') : 'inconnue';
  const reset = j ? dans(j.reset) : '';
  const lignes = [j ? `${nom} : ${t('{p} % utilisé', { p: pct })}` : `${nom} : ${t('pas encore lu')}`];
  if (reset) lignes.push(t('Remise à zéro dans {d}', { d: reset }));
  if (ancien !== undefined) {
    if (ancien > 0) lignes.push(t('Chiffres lus {quand}', { quand: ilYa(ancien) }));
    lignes.push(t('Se met à jour au prochain message d’un agent (connexion Claude à renouveler ou service occupé).'));
  }
  return (
    <span className={`jauge-usage ${niveau}`} title={lignes.join('\n')}>
      <span className="jauge-nom">{nom}</span>
      <span className="jauge-piste">
        <span className="jauge-rempli" style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%` }} />
      </span>
      <span className="jauge-pct">{j ? `${pct} %` : '—'}</span>
    </span>
  );
}

/** « 0,42 $ » / « $0.42 » (centimes, ou 3 décimales sous 1 centime). */
export function dollars(usd: number): string {
  const en = langueActuelle() === 'en';
  const n = usd.toLocaleString(en ? 'en-US' : 'fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: usd > 0 && usd < 0.01 ? 3 : 2 });
  return en ? `$${n}` : `${n} $`;
}

/** Clé API : dépense du jour et du mois (prix de l'API) ; barre du mois si un budget est réglé. */
function Depense({ d }: { d: DepenseClaude }) {
  const pct = d.budget > 0 ? Math.min(100, (d.mois / d.budget) * 100) : 0;
  const niveau = d.budget > 0 ? (pct >= 90 ? 'rouge' : pct >= 75 ? 'orange' : '') : '';
  const titre = [
    t('Dépense Claude (clé API), au prix de l’API'),
    t('Aujourd’hui : {d}', { d: dollars(d.jour) }),
    t('Ce mois-ci : {d}', { d: dollars(d.mois) }),
    d.budget > 0
      ? t('Budget du mois : {d} ({p} % utilisé)', { d: dollars(d.budget), p: Math.round((d.mois / d.budget) * 100) })
      : t('Aucun budget réglé (Réglages → Connexion et agents)'),
  ].join('\n');
  return (
    <span className="jauges-usage">
      <span className="jauge-usage" title={titre}>
        <span className="jauge-nom">{t('Aujourd’hui')}</span>
        <span className="jauge-pct">{dollars(d.jour)}</span>
      </span>
      <span className={`jauge-usage ${niveau}`} title={titre}>
        <span className="jauge-nom">{t('Mois')}</span>
        {d.budget > 0 && (
          <span className="jauge-piste">
            <span className="jauge-rempli" style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%` }} />
          </span>
        )}
        <span className="jauge-pct">{d.budget > 0 ? `${dollars(d.mois)} / ${dollars(d.budget)}` : dollars(d.mois)}</span>
      </span>
    </span>
  );
}

/** Jauges d'usage de l'abonnement Claude (5 h + semaine), ou dépense en clé API, au centre de la barre du bas. Cachées si indisponibles. */
export function JaugesUsage() {
  const [usage, setUsage] = useState<UsageClaude | null>(null);
  const depense = !!usage?.depense;

  useEffect(() => {
    let vivant = true;
    const lire = () =>
      void api
        .usageClaude()
        .then((u) => vivant && u && setUsage(u))
        .catch(() => {
          /* on garde les derniers chiffres affichés */
        });
    lire();
    // La dépense est lue dans un fichier local : plus souvent (elle change à chaque fin de tour).
    const id = setInterval(lire, depense ? 15_000 : 120_000);
    window.addEventListener('focus', lire);
    return () => {
      vivant = false;
      clearInterval(id);
      window.removeEventListener('focus', lire);
    };
  }, [depense]);

  if (usage?.depense) return <Depense d={usage.depense} />;
  // Toujours affichées : « — » tant que rien n'a été lu, chiffres gardés (un peu pâles) si la lecture échoue.
  const ancien = usage ? usage.ancien : 0;
  return (
    <span className={`jauges-usage${ancien !== undefined ? ' ancien' : ''}`}>
      {(usage?.cinqHeures || !usage?.semaine) && <Jauge nom={t('5 h')} j={usage?.cinqHeures ?? null} ancien={ancien} />}
      <Jauge nom={t('Semaine')} j={usage?.semaine ?? null} ancien={ancien} />
    </span>
  );
}
