import { useEffect, useState } from 'react';
import type { ErreurJoueurs, EtatErreurs, RetraitErreur } from '../shared/stats';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { demanderAgent, type Destination } from './demandesAgent';
import { IAlerte, IChevron, ICoche, IEtincelle, IExterne, ISync } from './icones';
import { langueActuelle, t } from './i18n';

const nombre = (x: number) => new Intl.NumberFormat(langueActuelle() === 'en' ? 'en-US' : 'fr-FR').format(x);

function ilYA(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return t('à l’instant');
  if (m < 60) return t('il y a {n} min', { n: m });
  const h = Math.round(m / 60);
  return h < 48 ? t('il y a {n} h', { n: h }) : t('il y a {n} j', { n: Math.round(h / 24) });
}

const NOMS_PLATEFORMES: Record<string, string> = { Computer: 'Ordinateur', Phone: 'Téléphone', Tablet: 'Tablette', Console: 'Console', VR: 'Casque VR' };
const cote = (s?: string) => (s === 'Server' ? t('Serveur') : s === 'Client' ? t('Client') : s);

/** Ce qu'on dit d'une erreur sous son message : où, sur quoi, depuis quand. */
function infos(e: ErreurJoueurs): string {
  return [
    e.gravite === 'Warning' ? t('Avertissement') : '',
    cote(e.source),
    e.plateforme ? (NOMS_PLATEFORMES[e.plateforme] ? t(NOMS_PLATEFORMES[e.plateforme]) : e.plateforme) : '',
    e.premiereVersion != null ? t('depuis la v{n}', { n: e.premiereVersion }) : '',
    e.premiereVue ? t('vue la 1re fois {quand}', { quand: ilYA(e.premiereVue) }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const DEMANDE_ERREUR =
  'Une erreur arrive chez les vrais joueurs de mon jeu publié (Error Report de Roblox) : {n} fois en {j} jours{ou}.\n\nMessage :\n{message}\n\nTrace :\n{trace}\n\nTrouve la cause dans le code du projet et corrige-la sans casser le reste. Vérifie avec un playtest dans Studio si tu peux. Si c’est corrigé, ou si ce n’est rien de grave, retire-la de la liste avec erreurs_joueurs (id {id}) ; sinon laisse-la et dis-moi ce qui bloque. À la fin, dis-moi en une phrase ce qui plantait, puis, si tu as changé le code, rappelle-moi de republier le jeu et de cliquer « Redémarrer les serveurs ».';

function confier(projet: string, e: ErreurJoueurs, jours: number, dest: Destination) {
  const ou = infos({ ...e, premiereVue: undefined });
  demanderAgent(
    projet,
    t(DEMANDE_ERREUR, { id: e.id, n: nombre(e.fois), j: jours, ou: ou ? ` (${ou})` : '', message: e.message, trace: e.trace || t('(pas de trace)') }),
    dest,
  );
}

function Ligne({ e, projet, jours, retirer }: { e: ErreurJoueurs; projet: string; jours: number; retirer: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const premiere = e.message.split('\n')[0];
  return (
    <li className={`er-ligne ${ouvert ? 'ouvert' : ''}`}>
      <button className="er-tete" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} title={e.message}>
        <IChevron width={12} height={12} className="er-chevron" />
        <span className="er-fois">×{nombre(e.fois)}</span>
        <span className="er-texte">
          <span className="er-message">{premiere}</span>
          <span className="er-infos">
            {e.revenue ? (
              <span className="er-nouvelle" title={t('Corrigée, mais encore vue chez les joueurs : correction incomplète, ou jeu pas republié')}>
                {t('Revenue')}
              </span>
            ) : (
              e.nouvelle && <span className="er-nouvelle">{t('Nouvelle')}</span>
            )}
            {infos(e)}
          </span>
        </span>
      </button>
      <BoutonConfier
        chatgpt
        projet={projet}
        className="bouton er-agent"
        defaut="nouvelle"
        onConfier={(dest) => confier(projet, e, jours, dest)}
        title={t('Un nouvel agent cherche la cause et corrige le code')}
      >
        <IEtincelle width={13} height={13} /> {t('Confier à un agent')}
      </BoutonConfier>
      <button className="bouton-icone er-retirer" onClick={retirer} title={t('Retirer de la liste')} aria-label={t('Retirer de la liste')}>
        <ICoche width={14} height={14} />
      </button>
      {ouvert && (
        <pre className="er-trace">
          {e.message}
          {e.trace ? `\n\n${e.trace}` : ''}
        </pre>
      )}
    </li>
  );
}

const RAISONS: Record<RetraitErreur['raison'], string> = { corrigee: 'Corrigée', rien: 'Sans gravité', main: 'Retirée par toi' };

/** Erreur retirée : pourquoi, et « Remettre ». */
function LigneRetiree({ e, remettre }: { e: EtatErreurs['retirees'][number]; remettre: () => void }) {
  return (
    <li className="er-retiree">
      <span className="er-texte" title={e.message}>
        <span className="er-message">{e.message.split('\n')[0]}</span>
        <span className="er-infos" title={e.retrait.note}>
          {[t(RAISONS[e.retrait.raison]), ilYA(e.retrait.date), e.retrait.note].filter(Boolean).join(' · ')}
        </span>
      </span>
      <button className="bouton er-agent" onClick={remettre} title={t('Remettre dans la liste')}>
        {t('Remettre')}
      </button>
    </li>
  );
}

const VISIBLES = 5;

/** Bloc « Erreurs des joueurs » de l'onglet Statistiques (Error Report de Roblox, 7 derniers jours). */
export function ErreursJoueurs({ projet }: { projet: string }) {
  const [etat, setEtat] = useState<EtatErreurs | null>(null);
  const [tout, setTout] = useState(false);
  const [voirRetirees, setVoirRetirees] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    const lire = () => void api.etatErreurs(projet).then((e) => vivant && setEtat(e));
    void api
      .etatErreurs(projet)
      .then((e) => {
        if (!vivant) return;
        setEtat(e);
        if (!e.manque) return api.releverErreurs(projet).then((e2) => vivant && setEtat(e2));
      })
      .catch((e) => vivant && setErreur(messageErreur(e)));
    const fin = api.surChangementErreurs((p) => p === projet && lire());
    return () => {
      vivant = false;
      fin();
    };
  }, [projet]);

  const actualiser = () => {
    setErreur(null);
    void api
      .releverErreurs(projet, true)
      .then(setEtat)
      .catch((e) => setErreur(messageErreur(e)));
  };

  const retirer = (id: string, oui: boolean) => {
    setErreur(null);
    void api
      .retirerErreur(projet, id, oui)
      .then(setEtat)
      .catch((e) => setErreur(messageErreur(e)));
  };

  // Sans jeu relié, ou sans clé et sans erreurs gardées : l'onglet Statistiques explique déjà quoi faire.
  if (etat?.manque === 'jeu' || (etat?.manque === 'cle' && !etat.erreurs)) return null;
  const liste = etat?.erreurs?.erreurs ?? [];
  const retirees = etat?.erreurs ? etat.retirees : [];
  const jours = etat?.erreurs?.jours ?? 7;
  const visibles = tout ? liste : liste.slice(0, VISIBLES);

  let corps;
  if (!etat) corps = <p className="st-vide">{erreur ?? t('Chargement…')}</p>;
  else if (etat.manque === 'permission')
    corps = (
      <div className="er-manque">
        <p className="st-vide">{t('Ta clé Roblox ne peut pas lire les erreurs : ajoute « universe.analytics » (lecture) pour ce jeu, puis Actualiser.')}</p>
        <a className="bouton" href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
          <IExterne width={14} height={14} /> {t('Ouvrir mes clés API')}
        </a>
      </div>
    );
  else if (!etat.erreurs) corps = <p className={`st-vide ${etat.erreur ? 'erreur' : ''}`}>{etat.enCours ? t('Lecture des erreurs chez Roblox…') : (etat.erreur ?? '—')}</p>;
  else if (!liste.length)
    corps = (
      <p className="st-vide er-aucune">
        <span className="tj-etat ton-ok">
          <span className="point" />
          {t('Aucune')}
        </span>
        {retirees.length ? t('Plus aucune erreur à traiter.') : t('Aucune erreur de script chez les joueurs ces {n} derniers jours.', { n: jours })}
      </p>
    );
  else
    corps = (
      <>
        <ul className="er-liste">
          {visibles.map((e) => (
            <Ligne key={e.id} e={e} projet={projet} jours={jours} retirer={() => retirer(e.id, true)} />
          ))}
        </ul>
        {liste.length > VISIBLES && (
          <button className="er-plus" onClick={() => setTout(!tout)}>
            {tout ? t('Moins') : t('Voir les {n} autres', { n: liste.length - VISIBLES })}
          </button>
        )}
      </>
    );

  return (
    <section className="st-bloc er-bloc">
      <h3>
        <IAlerte width={13} height={13} /> {t('Erreurs des joueurs')}
        <span className="er-sous">
          {etat?.erreurs ? t('{n} derniers jours · relevées {quand}', { n: jours, quand: ilYA(etat.erreurs.date) }) : t('{n} derniers jours', { n: jours })}
        </span>
        {etat && !etat.manque && (
          <button className="bouton-icone er-actualiser" onClick={actualiser} disabled={etat.enCours} title={t('Relire les erreurs chez Roblox')}>
            <ISync width={13} height={13} className={etat.enCours ? 'tourne' : undefined} />
          </button>
        )}
      </h3>
      {etat?.erreurs && etat.erreur && <p className="st-bandeau">{t('Dernier relevé impossible : {e}', { e: etat.erreur })}</p>}
      {etat && erreur && <p className="st-bandeau">{erreur}</p>}
      {corps}
      {retirees.length > 0 && (
        <>
          <button className="er-plus er-voir-retirees" onClick={() => setVoirRetirees(!voirRetirees)} aria-expanded={voirRetirees}>
            {voirRetirees ? t('Cacher les erreurs retirées') : t('Erreurs retirées ({n})', { n: retirees.length })}
          </button>
          {voirRetirees && (
            <ul className="er-liste">
              {retirees.map((e) => (
                <LigneRetiree key={e.id} e={e} remettre={() => retirer(e.id, false)} />
              ))}
            </ul>
          )}
        </>
      )}
      <p className="st-note">{t('Erreurs de scripts du jeu publié, regroupées par Roblox (Error Report). Lupo vérifie toutes les 30 min et te prévient d’une nouvelle erreur.')}</p>
    </section>
  );
}
