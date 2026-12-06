import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EntreeJournal } from '../shared/api';
import { api, messageErreur } from './api';
import { ICoche, IChevron, ICopier, ICorbeille, IExterne, IFleche, IX } from './icones';
import { langueActuelle, t, tn } from './i18n';

/** Niveaux qui sont de vraies erreurs (rouge) ; les autres (synchro, studio, versions…) sont des avertissements (orange). */
const GRAVES = new Set(['erreur', 'plantage', 'promesse rejetée', 'processus arrêté', 'interface arrêtée']);

const LIBELLE_SOURCE: Record<string, string> = { main: 'Lupo', interface: 'Interface' };

const heure = (iso: string) =>
  new Date(iso).toLocaleString(langueActuelle() === 'en' ? 'en-GB' : 'fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const enTexte = (e: EntreeJournal) => `${e.date} [${e.source}] [${e.niveau}] ${e.message}`;

/** Fenêtre « Journal d'erreurs » : les entrées de journal.log, lisibles dans Lupo. */
export function Journal({ onFermer }: { onFermer: () => void }) {
  const [entrees, setEntrees] = useState<EntreeJournal[] | null>(null);
  const [filtre, setFiltre] = useState<string | null>(null); // niveau affiché, null = tout
  const [ouvertes, setOuvertes] = useState<Set<string>>(new Set()); // clés des entrées dépliées (pas l'index : une nouvelle erreur décale la liste)
  const [copie, setCopie] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<'repos' | 'cours' | 'ok'>('repos');

  const charger = useCallback(() => void api.lireJournal().then(setEntrees, (e) => setErreur(messageErreur(e))), []);
  useEffect(() => {
    charger();
    return api.surNouvelleErreur(charger); // nouvelle ligne pendant que la fenêtre est ouverte
  }, [charger]);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);

  const niveaux = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of entrees ?? []) n.set(e.niveau, (n.get(e.niveau) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [entrees]);
  const visibles = useMemo(() => (entrees ?? []).filter((e) => !filtre || e.niveau === filtre), [entrees, filtre]);

  const basculer = (i: string) =>
    setOuvertes((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  const copier = () => {
    void navigator.clipboard.writeText(visibles.map(enTexte).join('\n')).then(() => {
      setCopie(true);
      setTimeout(() => setCopie(false), 1500);
    });
  };
  const vider = () => {
    if (!confirm(t('Effacer tout le journal d’erreurs ?'))) return;
    void api.viderJournal().then(() => {
      setFiltre(null);
      charger();
    });
  };
  const envoyer = () => {
    setEnvoi('cours');
    setErreur(null);
    void api.envoyerRapport().then(
      (e) => {
        if (e) setErreur(t(e));
        setEnvoi(e ? 'repos' : 'ok');
        if (!e) setTimeout(() => setEnvoi('repos'), 3000);
      },
      (e) => (setErreur(messageErreur(e)), setEnvoi('repos')),
    );
  };
  const ouvrirFichier = () => void api.ouvrirJournal().then((e) => e && setErreur(e));

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="journal" role="dialog" aria-labelledby="titre-journal">
        <header className="journal-tete">
          <h2 id="titre-journal">{t('Journal d’erreurs')}</h2>
          {entrees && <span className="attenue petit">{tn(entrees.length, '{n} entrée', '{n} entrées')}</span>}
          <span className="pousse" />
          <button className="bouton" onClick={copier} disabled={!visibles.length}>
            <ICopier width={14} height={14} /> {copie ? t('Copié') : t('Copier')}
          </button>
          <button
            className="bouton"
            onClick={envoyer}
            disabled={!entrees?.length || envoi === 'cours'}
            title={t('Envoie les dernières erreurs au créateur de Lupo pour qu’il les corrige (sans clé ni nom d’utilisateur)')}
          >
            <IFleche width={14} height={14} /> {envoi === 'ok' ? t('Envoyé') : envoi === 'cours' ? t('Envoi…') : t('Envoyer au créateur')}
          </button>
          <button className="bouton" onClick={ouvrirFichier} title={t('Ouvrir journal.log dans l’éditeur de texte de Windows')}>
            <IExterne width={14} height={14} /> {t('Ouvrir le fichier')}
          </button>
          <button className="bouton danger" onClick={vider} disabled={!entrees?.length}>
            <ICorbeille width={14} height={14} /> {t('Vider')}
          </button>
          <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
            <IX width={16} height={16} />
          </button>
        </header>

        {niveaux.length > 1 && (
          <div className="journal-filtres">
            <button className={`journal-filtre${filtre ? '' : ' actif'}`} onClick={() => setFiltre(null)}>
              {t('Tout')} <span>{entrees?.length}</span>
            </button>
            {niveaux.map(([n, nb]) => (
              <button key={n} className={`journal-filtre${filtre === n ? ' actif' : ''}${GRAVES.has(n) ? ' grave' : ''}`} onClick={() => setFiltre(n)}>
                {n} <span>{nb}</span>
              </button>
            ))}
          </div>
        )}
        {erreur && <div className="erreur-texte journal-erreur">{erreur}</div>}

        <div className="journal-liste">
          {entrees === null ? null : !visibles.length ? (
            <div className="journal-vide">
              <ICoche width={28} height={28} />
              <strong>{t('Aucune erreur')}</strong>
              <span className="attenue">{t('Tout va bien : rien n’a été noté dans le journal.')}</span>
            </div>
          ) : (
            visibles.map((e, i) => {
              const premiere = e.message.split('\n')[0];
              const depliable = premiere !== e.message || premiere.length > 110; // pile d'appels ou ligne coupée
              const cle = `${e.date}|${e.niveau}|${premiere.slice(0, 60)}`;
              const ouverte = ouvertes.has(cle) && depliable;
              return (
                <div key={`${cle}|${i}`} className={`journal-entree${GRAVES.has(e.niveau) ? ' grave' : ''}`}>
                  <button className="journal-ligne" onClick={() => depliable && basculer(cle)} aria-expanded={depliable ? ouverte : undefined}>
                    <IChevron width={12} height={12} className={`journal-chevron${depliable ? '' : ' cache'}${ouverte ? ' ouvert' : ''}`} />
                    <time>{heure(e.date)}</time>
                    <span className="journal-niveau">{e.niveau}</span>
                    <span className="journal-source">{t(LIBELLE_SOURCE[e.source] ?? e.source)}</span>
                    <span className="journal-message">{premiere}</span>
                  </button>
                  {ouverte && <pre className="journal-detail">{e.message}</pre>}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
