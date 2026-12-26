import { useEffect, useState } from 'react';
import type { Projet } from '../shared/api';
import type { EtatPubs, PubStat } from '../shared/pubs';
import { GestionMiniatures } from './GestionMiniatures';
import { IMPRESSIONS_MIN, extremesPubs, tauxClic } from '../shared/pubs';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { demanderAgent } from './demandesAgent';
import { IEtincelle, IExterne, IGlobe, ISync } from './icones';
import { langueActuelle, t } from './i18n';

type Aller = { section: 'agents' } | { compagnon: 'roblox' | 'versions' };

const locale = () => (langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
const nombre = (x: number, d = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: d }).format(x);
const pct = (x: number, d = 1) => `${new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(x * 100)} %`;
/** Dollars (« 17,03 $ ») ; 3 décimales sous 10 cents (coût par clic). */
const dollars = (x: number) =>
  new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: x < 0.1 ? 3 : 2, maximumFractionDigits: x < 0.1 ? 3 : 2 }).format(x);

const NOMS_STATUTS: Record<string, string> = { ACTIVE: 'Active', PAUSED: 'En pause', REMOVED: 'Retirée', ENDED: 'Terminée', COMPLETED: 'Terminée' };
const nomStatut = (s?: string) => (s ? t(NOMS_STATUTS[s] ?? s.charAt(0) + s.slice(1).toLowerCase()) : '');

const DEMANDE_MINIATURE =
  'Je veux une nouvelle miniature pour mon jeu (format miniature : 16:9, 1920×1080, page d’accueil de Roblox). Onglet Statistiques → Pubs de Lupo : {chiffres}. Propose-moi 2 idées très différentes de celles qui existent (ce qui fait cliquer sur Roblox : un seul sujet clair, gros plan, couleurs vives, peu ou pas de texte), puis fabrique celle que je choisis et demande-moi de la valider.';

const DEMANDE_PUB =
  'Je veux une nouvelle image de pub sponsorisée pour mon jeu. Onglet Statistiques → Pubs de Lupo, 28 derniers jours : {chiffres}. Regarde ce qui marche le mieux, propose-moi 2 idées de pub qui reprennent ce qui fait cliquer, puis fabrique celle que je choisis et demande-moi de la valider.';

function Image({ src, alt }: { src?: string; alt: string }) {
  return <div className="pb-image">{src ? <img src={src} alt={alt} loading="lazy" /> : <span>{t('Pas d’image')}</span>}</div>;
}

function Tuile({ titre, valeur, detail, aide }: { titre: string; valeur: string; detail?: string; aide?: string }) {
  return (
    <div className="st-tuile" title={aide}>
      <div className="st-tuile-tete">
        <span>{titre}</span>
      </div>
      <div className="st-valeur">{valeur}</div>
      {detail && <div className="st-detail">{detail}</div>}
    </div>
  );
}

function LignePub({ p, rang, marque, avecImage }: { p: PubStat; rang: number; marque?: 'meilleure' | 'pire'; avecImage: boolean }) {
  const taux = tauxClic(p);
  return (
    <tr className={marque ? `pb-${marque}` : undefined}>
      {avecImage && (
        <td className="pb-col-image">
          <Image src={p.image} alt={t('Pub {n}', { n: rang })} />
        </td>
      )}
      <td className="pb-col-nom">
        <b>{t('Pub {n}', { n: rang })}</b>
        {marque && <span className={`pb-marque ${marque}`}>{marque === 'meilleure' ? t('Meilleure') : t('La moins bonne')}</span>}
        <span className="pb-sous" title={p.id}>
          {[nomStatut(p.statut), p.campagne].filter(Boolean).join(' · ') || p.id.slice(0, 8)}
        </span>
      </td>
      <td className="num">{nombre(p.impressions)}</td>
      <td className="num">{nombre(p.clics)}</td>
      <td className="num fort" title={p.impressions < IMPRESSIONS_MIN ? t('Moins de {n} impressions : chiffre peu sûr', { n: nombre(IMPRESSIONS_MIN) }) : undefined}>
        {taux != null ? pct(taux, 2) : '—'}
        {p.impressions < IMPRESSIONS_MIN && <span className="pb-peu">*</span>}
      </td>
      <td className="num">{p.depense != null ? dollars(p.depense) : '—'}</td>
      <td className="num">{p.depense != null && p.clics > 0 ? dollars(p.depense / p.clics) : '—'}</td>
    </tr>
  );
}

export function Pubs({ projet, onAller }: { projet: Projet; onAller: (a: Aller) => void }) {
  const [etat, setEtat] = useState<EtatPubs | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const relever = (forcer: boolean) => {
    setErreur(null);
    setEnCours(true);
    return api
      .releverPubs(projet.chemin, forcer)
      .then(setEtat)
      .catch((e) => setErreur(messageErreur(e)))
      .finally(() => setEnCours(false));
  };

  useEffect(() => {
    let vivant = true;
    void api
      .etatPubs(projet.chemin)
      .then((e) => {
        if (!vivant) return;
        setEtat(e);
        if (!e.manque) {
          setEnCours(true);
          return api
            .releverPubs(projet.chemin)
            .then((e2) => vivant && setEtat(e2))
            .finally(() => vivant && setEnCours(false));
        }
      })
      .catch((e) => vivant && setErreur(messageErreur(e)));
    return () => {
      vivant = false;
    };
  }, [projet.chemin]);

  if (!etat) return erreur ? <p className="st-vide erreur">{erreur}</p> : <p className="st-vide">{t('Chargement…')}</p>;

  const d = etat.pubs;
  if (!d) {
    if (etat.manque === 'jeu')
      return (
        <div className="st-manque">
          <IGlobe width={28} height={28} />
          <h2>{t('Relie ce projet à son jeu Roblox')}</h2>
          <button className="bouton principal" onClick={() => onAller({ compagnon: 'roblox' })}>
            {t('Panneau Roblox')}
          </button>
        </div>
      );
    if (etat.manque === 'cle')
      return (
        <div className="st-manque">
          <IGlobe width={28} height={28} />
          <h2>{t('Il faut ta clé Roblox')}</h2>
          <p>{t('Réglages → Services → active « Roblox Open Cloud » et colle ta clé API (avec la permission « universe.analytics » en lecture).')}</p>
        </div>
      );
    if (etat.manque === 'permission')
      return (
        <div className="st-manque">
          <IGlobe width={28} height={28} />
          <h2>{t('Ta clé Roblox ne peut pas lire les statistiques')}</h2>
          <p>{t('Sur create.roblox.com → Clés API → ta clé : ajoute « universe.analytics » (lecture) et choisis ton jeu (ou tous), enregistre, puis Actualiser.')}</p>
          <a className="bouton" href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
            <IExterne width={14} height={14} /> {t('Ouvrir mes clés API')}
          </a>
        </div>
      );
    return enCours ? (
      <p className="st-vide">{t('Lecture des pubs et des miniatures chez Roblox…')}</p>
    ) : (
      <p className="st-vide erreur">{etat.erreur ?? erreur ?? t('Pas de chiffres pour l’instant.')}</p>
    );
  }

  const imp = d.pubs.reduce((a, p) => a + p.impressions, 0);
  const clics = d.pubs.reduce((a, p) => a + p.clics, 0);
  const depense = d.campagnes.length ? d.campagnes.reduce((a, c) => a + c.depense, 0) : d.pubs.reduce((a, p) => a + (p.depense ?? 0), 0);
  const { meilleure, pire } = extremesPubs(d.pubs);
  const rangs = new Map(d.pubs.map((p, i) => [p.id, i + 1]));
  const meilleurePub = d.pubs.find((p) => p.id === meilleure);

  const chiffresPubs = d.pubs
    .slice(0, 8)
    .map((p) => `pub ${rangs.get(p.id)}${p.imageId ? ` (image ${p.imageId})` : ''} : ${p.impressions} impressions, ${p.clics} clics, ${pct(tauxClic(p) ?? 0, 2)}`)
    .join(' ; ');
  const chiffresMini = d.miniatures.length
    ? d.miniatures.map((m) => `image ${m.id} : ${m.impressions} impressions, ${m.parties} parties`).join(' ; ')
    : 'aucune miniature mesurée';

  return (
    <div className="pb">
      <div className="pb-barre">
        <span className="st-note">
          {t('Relevé {quand} · {n} derniers jours', { quand: new Date(d.date).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), n: d.joursPubs })}
        </span>
        <button className="bouton" onClick={() => void relever(true)} disabled={enCours} title={t('Relire les chiffres chez Roblox')}>
          <ISync width={14} height={14} className={enCours ? 'tourne' : undefined} />
          {enCours ? t('Relevé…') : t('Actualiser')}
        </button>
      </div>
      {etat.erreur && <p className="st-bandeau" title={etat.erreur}>{t('Dernier relevé impossible : {e}', { e: etat.erreur })}</p>}

      <div className="st-tuiles">
        <Tuile titre={t('Impressions')} valeur={nombre(imp)} detail={t('{n} pubs', { n: d.pubs.length })} aide={t('Nombre de fois où tes pubs ont été montrées.')} />
        <Tuile titre={t('Clics')} valeur={nombre(clics)} />
        <Tuile
          titre={t('Taux de clic')}
          valeur={imp ? pct(clics / imp, 2) : '—'}
          detail={meilleurePub ? t('meilleure pub : {p}', { p: pct(tauxClic(meilleurePub) ?? 0, 2) }) : undefined}
          aide={t('Clics divisés par impressions.')}
        />
        <Tuile
          titre={t('Dépense')}
          valeur={depense ? dollars(depense) : '—'}
          detail={depense && clics ? t('{c} par clic', { c: dollars(depense / clics) }) : undefined}
          aide={t('Dépense des campagnes sur la période, en dollars (chiffre de Roblox).')}
        />
      </div>

      <section className="st-bloc">
        <div className="pb-titre">
          <h3>{t('Pubs sponsorisées')}</h3>
          {d.pubs.length > 0 && (
            <BoutonConfier chatgpt projet={projet.chemin} className="bouton" onConfier={(dest) => demanderAgent(projet.chemin, t(DEMANDE_PUB, { chiffres: chiffresPubs }), dest)}>
              <IEtincelle width={14} height={14} /> {t('Nouvelle pub avec l’agent')}
            </BoutonConfier>
          )}
        </div>
        {d.sansDetailsPubs && d.pubs.length > 0 && (
          <p
            className="st-bandeau"
            title={t('Sur create.roblox.com → Clés API → ta clé : ajoute « ad.campaign » (lecture), enregistre, puis Actualiser.')}
          >
            {t('Images des pubs cachées : ajoute « ad.campaign » (lecture) à ta clé Roblox.')}{' '}
            <a href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
              {t('Ouvrir mes clés API')}
            </a>
          </p>
        )}
        {d.pubs.length ? (
          <div className="pb-table">
            <table>
              <thead>
                <tr>
                  {!d.sansDetailsPubs && <th />}
                  <th>{t('Pub')}</th>
                  <th className="num">{t('Impressions')}</th>
                  <th className="num">{t('Clics')}</th>
                  <th className="num">{t('Taux de clic')}</th>
                  <th className="num">{t('Dépense')}</th>
                  <th className="num">{t('Par clic')}</th>
                </tr>
              </thead>
              <tbody>
                {d.pubs.map((p) => (
                  <LignePub
                    key={p.id}
                    p={p}
                    rang={rangs.get(p.id)!}
                    marque={p.id === meilleure ? 'meilleure' : p.id === pire ? 'pire' : undefined}
                    avecImage={!d.sansDetailsPubs}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="st-vide">{t('Aucune pub sponsorisée sur les {n} derniers jours.', { n: d.joursPubs })}</p>
        )}
        <p className="st-note">{t('Taux de clic courant sur Roblox : autour de 1 à 2 %. * = moins de {n} impressions, chiffre peu sûr.', { n: nombre(IMPRESSIONS_MIN) })}</p>
      </section>

      <section className="st-bloc">
        <div className="pb-titre">
          <h3>{t('Miniatures')}</h3>
          <BoutonConfier chatgpt projet={projet.chemin} className="bouton" onConfier={(dest) => demanderAgent(projet.chemin, t(DEMANDE_MINIATURE, { chiffres: chiffresMini }), dest)}>
            <IEtincelle width={14} height={14} /> {t('Nouvelle miniature avec l’agent')}
          </BoutonConfier>
        </div>
        <GestionMiniatures
          projet={projet.chemin}
          stats={d.miniatures}
          gagnante={d.gagnante}
          note={t('{n} derniers jours, page d’accueil de Roblox seulement : Roblox montre plus souvent la miniature qui fait le plus jouer. Il ne donne pas les clics par miniature, ni de chiffres pour l’icône.', {
            n: d.joursMiniatures,
          })}
        />
      </section>
    </div>
  );
}
