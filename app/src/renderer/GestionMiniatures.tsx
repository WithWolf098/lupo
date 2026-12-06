import { useEffect, useState } from 'react';
import type { MiniatureAccueil, MiniaturesJeu, MiniatureStat } from '../shared/pubs';
import { ROTATION_MAX } from '../shared/pubs';
import { api, messageErreur } from './api';
import { IExterne } from './icones';
import { langueActuelle, t } from './i18n';

const locale = () => (langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
const nombre = (x: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(x);
const pct = (x: number) => `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x * 100)} %`;

function Vignette({ src }: { src?: string }) {
  return <div className="pb-image">{src ? <img src={src} alt={t('Miniature')} loading="lazy" /> : <span>{t('Pas d’image')}</span>}</div>;
}

/** Étiquette d'une miniature de la page d'accueil. */
function etiquette(m: MiniatureAccueil, gagnante: boolean): { texte: string; classe: string } {
  if (m.moderation === 'refusee') return { texte: t('Refusée par Roblox'), classe: 'pire' };
  if (m.moderation === 'verification') return { texte: t('En vérification'), classe: 'neutre' };
  if (gagnante && m.dansRotation) return { texte: t('Choisie par Roblox'), classe: 'meilleure' };
  return m.dansRotation ? { texte: t('Dans la rotation'), classe: 'meilleure' } : { texte: t('Hors rotation'), classe: 'neutre' };
}

/**
 * Miniatures du jeu, modifiables depuis Lupo : page d'accueil (rotation de 5, avec les chiffres) et page du jeu (ordre).
 * Sans accès (clé sans permission) : cartes en lecture seule avec les chiffres.
 */
export function GestionMiniatures({ projet, stats, gagnante, note }: { projet: string; stats: MiniatureStat[]; gagnante?: string; note: string }) {
  const [m, setM] = useState<MiniaturesJeu | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    void api
      .lireMiniatures(projet)
      .then((r) => vivant && setM(r))
      .catch((e) => vivant && setErreur(messageErreur(e)));
    return () => {
      vivant = false;
    };
  }, [projet]);

  const faire = (quoi: string, action: () => Promise<MiniaturesJeu | null>) => {
    setErreur(null);
    setInfo(null);
    setOccupe(quoi);
    void action()
      .then((r) => r && setM(r))
      .catch((e) => setErreur(messageErreur(e)))
      .finally(() => setOccupe(null));
  };

  const parAsset = new Map(stats.map((s) => [s.id, s]));
  const rotation = (m?.accueil ?? []).filter((x) => x.dansRotation).map((x) => x.id);

  const ajouter = (ou: 'accueil' | 'page') =>
    faire(`ajout-${ou}`, async () => {
      const r = await api.ajouterMiniature(projet, ou);
      if (!r) return null;
      if (r.pleine) setInfo(t('Image envoyée, mais la rotation a déjà {n} miniatures : retires-en une puis « Remettre ».', { n: ROTATION_MAX }));
      else if (ou === 'accueil') setInfo(t('Image envoyée : Roblox la vérifie avant de la montrer (quelques minutes).'));
      return r.miniatures;
    });

  const statsDe = (assetId: string) => {
    const s = parAsset.get(assetId);
    if (!s) return <span>{t('Pas encore de chiffres')}</span>;
    return (
      <>
        <span>
          <b>{nombre(s.impressions)}</b> {t('impressions')}
        </span>
        <span>
          <b>{nombre(s.parties)}</b> {t('parties')}
          {s.taux != null && s.impressions > 0 && <> · {pct(s.taux)}</>}
        </span>
      </>
    );
  };

  // Accueil : liste de Roblox si lisible, sinon les chiffres seuls (lecture seule).
  const accueilLisible = m && !m.erreurAccueil;
  const cartesAccueil = accueilLisible
    ? m.accueil.map((x) => {
        const e = etiquette(x, x.assetId === gagnante);
        const peutRetirer = x.dansRotation && rotation.length > 1;
        const peutRemettre = !x.dansRotation && x.moderation === 'ok' && rotation.length < ROTATION_MAX;
        const aConfirmer = confirmer === x.id;
        return (
          <div key={x.id} className={`pb-mini ${x.dansRotation ? '' : 'hors'}`}>
            <Vignette src={x.image} />
            <div className="pb-mini-texte">
              <span className={`pb-marque ${e.classe}`}>{e.texte}</span>
              {statsDe(x.assetId)}
            </div>
            {(peutRetirer || peutRemettre || !x.dansRotation) && (
              <div className="pb-mini-actions" onMouseLeave={() => aConfirmer && setConfirmer(null)}>
                {(peutRetirer || peutRemettre) && (
                  <button
                    className="bouton petit"
                    disabled={!!occupe}
                    onClick={() =>
                      faire('rotation', () => api.reglerRotationMiniatures(projet, peutRetirer ? rotation.filter((id) => id !== x.id) : [...rotation, x.id]))
                    }
                  >
                    {peutRetirer ? t('Retirer de la rotation') : t('Remettre')}
                  </button>
                )}
                {!x.dansRotation && (
                  <button
                    className={`bouton petit ${aConfirmer ? 'danger' : ''}`}
                    disabled={!!occupe}
                    onClick={() => {
                      if (!aConfirmer) return setConfirmer(x.id);
                      setConfirmer(null);
                      faire('supprimer', () => api.supprimerMiniature(projet, x.id));
                    }}
                  >
                    {aConfirmer ? t('Confirmer') : t('Supprimer')}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })
    : stats.map((s) => (
        <div key={s.id} className="pb-mini">
          <Vignette src={s.image} />
          <div className="pb-mini-texte">
            {s.id === gagnante && <span className="pb-marque meilleure">{t('Choisie par Roblox')}</span>}
            {statsDe(s.id)}
          </div>
        </div>
      ));

  const page = m?.page ?? [];
  const deplacer = (i: number, d: -1 | 1) => {
    const ids = page.map((p) => p.assetId);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    faire('page', () => api.reglerPageMiniatures(projet, ids));
  };

  const bandeauAcces = (texte: string) => (
    <p className="st-bandeau" title={texte}>
      {texte}{' '}
      <a href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
        <IExterne width={11} height={11} /> {t('Ouvrir mes clés API')}
      </a>
    </p>
  );

  return (
    <>
      {erreur && (
        <p className="st-bandeau erreur" title={erreur}>
          {erreur}
        </p>
      )}
      {info && <p className="st-note pb-info">{info}</p>}

      <h4 className="pb-sous-titre">
        {t('Page d’accueil de Roblox')}
        {accueilLisible && <span className="st-note">{t('{n} sur {max} dans la rotation', { n: rotation.length, max: ROTATION_MAX })}</span>}
      </h4>
      {m?.erreurAccueil && bandeauAcces(m.erreurAccueil)}
      <div className="pb-minis">
        {cartesAccueil}
        {accueilLisible && (
          <button className="pb-ajouter" disabled={!!occupe} onClick={() => ajouter('accueil')}>
            <span className="plus">+</span>
            {occupe === 'ajout-accueil' ? t('Envoi à Roblox…') : t('Ajouter une miniature')}
            <span className="st-note">{t('PNG ou JPG, 16:9 (1920×1080)')}</span>
          </button>
        )}
      </div>
      {!cartesAccueil.length && !accueilLisible && <p className="st-vide">{t('Aucune miniature mesurée.')}</p>}
      <p className="st-note">{note}</p>

      <h4 className="pb-sous-titre">
        {t('Page du jeu')}
        <span className="st-note">{t('Dans l’ordre affiché sur la page de ton jeu')}</span>
      </h4>
      {m?.erreurPage && bandeauAcces(m.erreurPage)}
      {!m && !erreur && <p className="st-vide">{t('Chargement…')}</p>}
      {m && !m.erreurPage && (
        <div className="pb-minis">
          {page.map((p, i) => (
            <div key={p.assetId} className="pb-mini">
              <Vignette src={p.image} />
              <div className="pb-mini-actions">
                <span className="pb-rang">{i + 1}</span>
                <button className="bouton petit" disabled={!!occupe || i === 0} onClick={() => deplacer(i, -1)} title={t('Plus tôt')} aria-label={t('Plus tôt')}>
                  ←
                </button>
                <button
                  className="bouton petit"
                  disabled={!!occupe || i === page.length - 1}
                  onClick={() => deplacer(i, 1)}
                  title={t('Plus tard')}
                  aria-label={t('Plus tard')}
                >
                  →
                </button>
                <button
                  className="bouton petit"
                  disabled={!!occupe || page.length <= 1}
                  onClick={() => faire('page', () => api.reglerPageMiniatures(projet, page.filter((_, j) => j !== i).map((x) => x.assetId)))}
                >
                  {t('Retirer')}
                </button>
              </div>
            </div>
          ))}
          <button className="pb-ajouter" disabled={!!occupe} onClick={() => ajouter('page')}>
            <span className="plus">+</span>
            {occupe === 'ajout-page' ? t('Envoi à Roblox…') : t('Ajouter une image')}
            <span className="st-note">{t('PNG ou JPG, 16:9 (1920×1080)')}</span>
          </button>
        </div>
      )}
    </>
  );
}
