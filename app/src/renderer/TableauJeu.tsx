import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { BilanJeu, EtatStudio, EtatSynchro, JeuRoblox, Projet, VersionProjet } from '../shared/api';
import { api, messageErreur } from './api';
import { etatDe, magasinDe, nomAgent, useAgents } from './agents';
import { aValider, useAssetsProjet } from './Assets';
import { BoutonConfier } from './BoutonConfier';
import { confierA, type Destination } from './demandesAgent';
import { IBoite, ICarte, IEtincelle, IFleche, IGrille, IHistorique, ILecture, IManette, IPlume, ISync } from './icones';
import { t, tn, langueActuelle } from './i18n';

/** Où l'onglet « Jeu » peut envoyer l'utilisateur. */
export type AllerVers = { section: 'agents' | 'assets' | 'carte' } | { compagnon: 'versions' | 'roblox' };

type Ton = 'ok' | 'attente' | 'erreur' | 'neutre';

function quand(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t('à l’instant');
  if (s < 3600) return t('il y a {n} min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('il y a {n} h', { n: Math.floor(s / 3600) });
  return d.toLocaleDateString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** « Tests/achat.scenario.json » → « achat ». */
const nomScenario = (f: string) => f.replace(/^Tests\//, '').replace(/\.scenario\.json$/, '');

// ---------- Actions longues (tests, vérification) : gardées hors du composant pour survivre à un changement d'onglet ----------

type Travail = { enCours: boolean; texte?: string; erreur?: boolean };
const travaux = new Map<string, Travail>();
const abonnes = new Set<() => void>();
let version = 0;
const abonner = (f: () => void) => (abonnes.add(f), () => void abonnes.delete(f));
function poser(cle: string, w: Travail) {
  travaux.set(cle, w);
  version++;
  abonnes.forEach((f) => f());
}
function useTravail(cle: string): Travail | undefined {
  useSyncExternalStore(abonner, () => version);
  return travaux.get(cle);
}
async function lancer(cle: string, f: () => Promise<string>) {
  if (travaux.get(cle)?.enCours) return;
  poser(cle, { enCours: true });
  try {
    poser(cle, { enCours: false, texte: await f() });
  } catch (e) {
    poser(cle, { enCours: false, texte: messageErreur(e), erreur: true });
  }
}

export { agentPourDemande } from './demandesAgent';

// ---------- Morceaux d'affichage ----------

function Carte({
  icone,
  titre,
  ton,
  etat,
  children,
  onClick,
}: {
  icone: ReactNode;
  titre: string;
  ton: Ton;
  etat?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <section className={`tj-carte ton-${ton}`}>
      <header className={`tj-carte-tete ${onClick ? 'cliquable' : ''}`} onClick={onClick} title={onClick ? t('Ouvrir') : undefined}>
        {icone}
        <span>{titre}</span>
        <span className="pousse" />
        {etat && (
          <span className={`tj-etat ton-${ton}`}>
            <span className="point" /> {etat}
          </span>
        )}
      </header>
      {children}
    </section>
  );
}

function Detail({ travail }: { travail?: Travail }) {
  const [ouvert, setOuvert] = useState(false);
  if (!travail?.texte) return null;
  return (
    <>
      <button className="tj-lien" onClick={() => setOuvert((v) => !v)}>
        {ouvert ? t('Cacher le compte rendu') : travail.erreur ? t('Voir l’erreur') : t('Voir le compte rendu')}
      </button>
      {ouvert && <pre className={`tj-pre ${travail.erreur ? 'erreur' : ''}`}>{travail.texte}</pre>}
    </>
  );
}

// ---------- Onglet « Jeu » ----------

/**
 * Tableau de bord du jeu : état de Studio et du code, derniers tests, dernière vérification de la map,
 * agents, assets, versions, et une grande saisie qui confie une demande à un agent.
 */
export function TableauJeu({ projet, rafraichir, onAller }: { projet: Projet; rafraichir?: unknown; onAller: (a: AllerVers) => void }) {
  const chemin = projet.chemin;
  const { agents } = useAgents(chemin);
  const assets = useAssetsProjet(chemin);
  const [studio, setStudio] = useState<EtatStudio | null>(null);
  const [synchro, setSynchro] = useState<EtatSynchro | null>(null);
  const [bilan, setBilan] = useState<BilanJeu | null>(null);
  const [versions, setVersions] = useState<VersionProjet[] | null>(null);
  const [jeu, setJeu] = useState<JeuRoblox | null>(null);
  const [demande, setDemande] = useState('');
  const saisie = useRef<HTMLTextAreaElement>(null);
  const tests = useTravail(`${chemin}|tests`);
  const verif = useTravail(`${chemin}|carte`);
  const [, setHorloge] = useState(0);

  useEffect(() => {
    void api
      .etatStudio()
      .then(setStudio)
      .catch(() => {});
    return api.surEtatStudio(setStudio);
  }, []);
  useEffect(() => {
    void api
      .etatSynchro(chemin)
      .then(setSynchro)
      .catch(() => {});
    return api.surEtatSynchro((p, e) => p === chemin && setSynchro(e));
  }, [chemin]);
  useEffect(() => {
    const lire = () =>
      void api
        .bilanJeu(chemin)
        .then(setBilan)
        .catch(() => setBilan({ scenarios: [] }));
    lire();
    const a = api.surBilanJeu((p) => p === chemin && lire());
    // Un scénario ajouté ou retiré dans Tests/ : la liste suit.
    const b = api.surFichiersChanges((c) => c.some((x) => x.startsWith(chemin) && /\.scenario\.json$/i.test(x)) && lire());
    return () => (a(), b());
  }, [chemin]);
  useEffect(() => {
    const lire = () =>
      void api
        .listerVersions(chemin)
        .then(setVersions)
        .catch(() => setVersions([]));
    lire();
    return api.surVersions((p) => p === chemin && lire());
  }, [chemin]);
  useEffect(() => {
    void api
      .infosJeuRoblox(chemin)
      .then((i) => setJeu(i.jeu))
      .catch(() => {});
  }, [chemin, rafraichir]);
  // « il y a 3 min » reste juste.
  useEffect(() => {
    const id = setInterval(() => setHorloge((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  function envoyer(dest: Destination = 'auto') {
    const x = demande.trim();
    if (!x) return;
    confierA(chemin, x, dest);
    setDemande('');
    onAller({ section: 'agents' });
  }
  /** Prépare une demande (l'utilisateur la relit avant d'envoyer). */
  function preparer(texte: string) {
    setDemande(texte);
    setTimeout(() => {
      const z = saisie.current;
      if (!z) return;
      z.focus();
      z.setSelectionRange(z.value.length, z.value.length);
    }, 0);
  }

  // ----- Studio et code -----
  const studios = studio?.studios ?? [];
  const lies = synchro?.studios ?? [];
  const studioDispo = studios.length > 0;
  let tonStudio: Ton = 'neutre';
  let etatStudio = t('Non connecté');
  let titreStudio = t('Studio n’est pas ouvert');
  let detailStudio: ReactNode = t('Ouvre ta place dans Roblox Studio : le plugin Lupo se connecte tout seul.');
  let actionStudio: ReactNode = null;
  const lienPb = lies.find((s) => s.etat === 'conflit' || s.etat === 'erreur');
  const manuels = lies.reduce((n, s) => n + (s.manuelsTotal ?? s.manuels?.length ?? 0), 0);
  if (synchro?.compilation === 'erreurs') {
    tonStudio = 'erreur';
    etatStudio = t('Erreurs');
    titreStudio = t('Le code ne compile pas');
    detailStudio = t('{n} erreur(s) TypeScript : Studio garde l’ancienne version du code.', { n: synchro.erreurs ?? '?' });
    actionStudio = (
      <button className="bouton" onClick={() => preparer(t('Le code ne compile plus (erreurs TypeScript). Corrige toutes les erreurs de compilation.'))}>
        <IEtincelle width={13} height={13} /> {t('Faire corriger')}
      </button>
    );
  } else if (studios.some((s) => !s.aJour)) {
    tonStudio = 'attente';
    etatStudio = t('À redémarrer');
    titreStudio = t('Redémarre Studio');
    detailStudio = t('Lupo a mis à jour son plugin. Ferme et rouvre Roblox Studio pour le charger.');
  } else if (lienPb) {
    tonStudio = lienPb.etat === 'conflit' ? 'attente' : 'erreur';
    etatStudio = lienPb.etat === 'conflit' ? t('À confirmer') : t('Erreur');
    titreStudio = t('Synchro du code bloquée');
    detailStudio = lienPb.message ?? t('Ouvre le bouton Synchro en bas pour voir le détail.');
  } else if (manuels) {
    tonStudio = 'attente';
    etatStudio = t('Changé à la main');
    titreStudio = t('Code modifié dans Studio');
    detailStudio = t('{n} changement(s) faits à la main dans Studio. Le bouton Synchro (en bas) remet le code de Lupo.', { n: manuels });
  } else if (lies.length) {
    tonStudio = 'ok';
    etatStudio = t('Connecté');
    titreStudio = lies.length === 1 ? lies[0].nom : t('{n} Studios reliés', { n: lies.length });
    detailStudio = lies.some((s) => s.etat === 'envoi')
      ? t('Envoi du code en cours…')
      : synchro?.compilation === 'encours'
        ? t('Compilation en cours…')
        : t('Studio a le dernier code · {n} script(s)', { n: synchro?.scripts ?? 0 });
  } else if (studios.length) {
    tonStudio = 'attente';
    etatStudio = t('Pas relié');
    titreStudio = t('Studio ouvert sur une autre place');
    detailStudio = t('Studio a ouvert : {liste}. Choisis la place avec le bouton Synchro en bas.', { liste: studios.map((s) => s.nom).join(', ') });
  }

  // ----- Tests -----
  const scenarios = bilan?.scenarios ?? [];
  const dernierTest = bilan?.playtest;
  const ratés = scenarios.filter((s) => s.reussi === false).length;
  const tonTests: Ton = tests?.enCours
    ? 'neutre'
    : !dernierTest && !scenarios.length
      ? 'neutre'
      : (dernierTest && !dernierTest.reussi) || ratés
        ? 'erreur'
        : 'ok';
  const rejouer = (scenario: string) => void lancer(`${chemin}|tests`, () => api.outilStudio(chemin, 'playtest', { scenario }));

  // ----- Map -----
  const carte = bilan?.carte;
  const tonCarte: Ton = !carte ? 'neutre' : carte.problemes ? 'attente' : 'ok';

  // ----- Agents -----
  const auTravail = agents.filter((a) => a.enCours).length;
  const attendent = agents.filter((a) => etatDe(a) === 'attente').length;
  const tonAgents: Ton = attendent ? 'attente' : auTravail ? 'ok' : 'neutre';

  // ----- Assets -----
  const nbAValider = assets?.filter(aValider).length ?? 0;
  const nbPublies = assets?.filter((a) => a.roblox).length ?? 0;

  // ----- Versions -----
  const derniere = versions?.[versions.length - 1];
  const publiee = versions ? [...versions].reverse().find((v) => v.publiee) : undefined;

  return (
    <div className="tableau-jeu">
      <header className="tj-tete">
        <div className="tj-nom">
          <h1>{jeu?.nom || projet.nom}</h1>
          <p>
            {jeu ? t('Relié à Roblox · place {id}', { id: jeu.placeId }) : t('Pas encore relié à un jeu Roblox')}
            {projet.typescript ? ' · TypeScript' : ''}
          </p>
        </div>
        <span className="pousse" />
        <button className="bouton-pilule" onClick={() => onAller({ compagnon: 'roblox' })}>
          {jeu ? t('Panneau Roblox') : t('Relier à Roblox')}
        </button>
      </header>

      <form
        className="tj-demande"
        onSubmit={(e) => {
          e.preventDefault();
          envoyer();
        }}
      >
        <IEtincelle width={18} height={18} className="tj-demande-icone" />
        <textarea
          ref={saisie}
          rows={2}
          value={demande}
          placeholder={t('Que veux-tu ajouter ou changer dans le jeu ?')}
          onChange={(e) => setDemande(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              envoyer();
            }
          }}
        />
        <BoutonConfier chatgpt submit projet={chemin} disabled={!demande.trim()} title={t('Un agent libre s’en charge (ou un nouveau)')} onConfier={envoyer}>
          {t('Confier à un agent')} <IFleche width={13} height={13} />
        </BoutonConfier>
      </form>

      <div className="tj-grille">
        <Carte icone={<ISync width={14} height={14} />} titre={t('Studio et code')} ton={tonStudio} etat={etatStudio}>
          <div className="tj-titre">{titreStudio}</div>
          <div className="tj-detail">{detailStudio}</div>
          {actionStudio && <div className="tj-actions">{actionStudio}</div>}
        </Carte>

        <Carte
          icone={<ILecture width={13} height={13} />}
          titre={t('Tests')}
          ton={tonTests}
          etat={tests?.enCours ? t('En cours') : dernierTest ? (dernierTest.reussi ? t('Réussi') : t('Raté')) : undefined}
        >
          <div className="tj-titre">
            {tests?.enCours ? (
              <>
                <span className="tourne">✻</span> {t('Tests en cours dans Studio…')}
              </>
            ) : dernierTest ? (
              t('Dernier test {quand}', { quand: quand(dernierTest.date) })
            ) : (
              t('Aucun test lancé')
            )}
          </div>
          {!tests?.enCours && dernierTest?.resume && (
            <div className="tj-detail" title={dernierTest.resume}>
              {dernierTest.resume}
            </div>
          )}
          {scenarios.length > 0 ? (
            <ul className="tj-liste">
              {scenarios.slice(0, 5).map((s) => (
                <li key={s.fichier} title={s.message ? `${s.message}\n${quand(s.date)}` : t('Jamais joué')}>
                  <span className={`point ${s.reussi === undefined ? '' : s.reussi ? 'ok' : 'erreur'}`} />
                  <span className="nom">{nomScenario(s.fichier)}</span>
                  <span className="pousse" />
                  <button className="tj-mini" disabled={!studioDispo || tests?.enCours} onClick={() => rejouer(s.fichier)} title={t('Rejouer ce scénario')}>
                    <ILecture width={10} height={10} />
                  </button>
                </li>
              ))}
              {scenarios.length > 5 && <li className="attenue">{t('… et {n} autre(s)', { n: scenarios.length - 5 })}</li>}
            </ul>
          ) : (
            <div className="tj-detail">{t('Aucun scénario de test dans Tests/. Un agent peut en écrire et les rejouer à chaque changement.')}</div>
          )}
          <Detail travail={tests} />
          <div className="tj-actions">
            {scenarios.length > 0 && (
              <button
                className="bouton"
                disabled={!studioDispo || tests?.enCours}
                onClick={() => rejouer('tous')}
                title={studioDispo ? undefined : t('Ouvre ta place dans Roblox Studio d’abord')}
              >
                <ILecture width={11} height={11} /> {t('Rejouer les tests')}
              </button>
            )}
            <button
              className="bouton"
              onClick={() =>
                preparer(
                  scenarios.length
                    ? ratés
                      ? t('Rejoue les scénarios de test qui ratent (studio_playtest) et corrige le jeu.')
                      : t('Ajoute des scénarios de test (Tests/*.scenario.json) pour les parties du jeu qui n’en ont pas encore, puis rejoue-les.')
                    : t('Écris des scénarios de test (Tests/*.scenario.json) pour les fonctions principales du jeu, puis rejoue-les avec studio_playtest.'),
                )
              }
            >
              <IEtincelle width={13} height={13} /> {ratés ? t('Faire corriger') : t('Écrire des tests')}
            </button>
          </div>
        </Carte>

        <Carte
          icone={<ICarte width={14} height={14} />}
          titre={t('Map')}
          ton={verif?.enCours ? 'neutre' : tonCarte}
          etat={verif?.enCours ? t('En cours') : carte ? (carte.problemes ? tn(carte.problemes, '{n} problème', '{n} problèmes') : t('Propre')) : undefined}
        >
          <div className="tj-titre">
            {verif?.enCours ? (
              <>
                <span className="tourne">✻</span> {t('Vérification de la map…')}
              </>
            ) : carte ? (
              t('Vérifiée {quand} · {place}', { quand: quand(carte.date), place: carte.cible || carte.place })
            ) : (
              t('Jamais vérifiée')
            )}
          </div>
          <div className="tj-detail" title={carte?.resume}>
            {carte ? carte.resume : t('Faces qui scintillent, objets qui flottent, passages trop étroits, trous dans le sol…')}
            {carte?.coupe ? ` · ${t('vérification coupée (map trop grande)')}` : ''}
          </div>
          <Detail travail={verif} />
          <div className="tj-actions">
            <button
              className="bouton"
              disabled={!studioDispo || verif?.enCours}
              title={studioDispo ? undefined : t('Ouvre ta place dans Roblox Studio d’abord')}
              onClick={() => void lancer(`${chemin}|carte`, () => api.outilStudio(chemin, 'verifier_map', {}))}
            >
              <ICarte width={12} height={12} /> {t('Vérifier la map')}
            </button>
            {!!carte?.problemes && (
              <button className="bouton" onClick={() => preparer(t('Lance studio_verifier_map, corrige les problèmes trouvés dans la map, puis revérifie.'))}>
                <IEtincelle width={13} height={13} /> {t('Faire corriger')}
              </button>
            )}
          </div>
        </Carte>

        <Carte
          icone={<IGrille width={14} height={14} />}
          titre={t('Agents')}
          ton={tonAgents}
          etat={attendent ? tn(attendent, '{n} t’attend', '{n} t’attendent') : auTravail ? t('{n} au travail', { n: auTravail }) : t('Libres')}
          onClick={() => onAller({ section: 'agents' })}
        >
          <ul className="tj-liste">
            {agents.slice(0, 4).map((a) => {
              const e = etatDe(a);
              return (
                <li key={a.id} className={`cliquable ${a.fournisseur ? 'ia-chatgpt' : ''}`} onClick={() => (magasinDe(chemin).activer(a.id), onAller({ section: 'agents' }))}>
                  <span className={`point ${e === 'travail' ? 'ok pulse' : e === 'attente' ? 'attente' : e === 'erreur' ? 'erreur' : ''}`} />
                  <span className="nom">{nomAgent(a)}</span>
                  <span className="attenue tronque">{a.titre || t('libre')}</span>
                </li>
              );
            })}
            {agents.length > 4 && <li className="attenue">{t('… et {n} autre(s)', { n: agents.length - 4 })}</li>}
          </ul>
        </Carte>

        <Carte
          icone={<IBoite width={14} height={14} />}
          titre="Assets"
          ton={nbAValider ? 'attente' : 'neutre'}
          etat={nbAValider ? t('{n} à valider', { n: nbAValider }) : undefined}
          onClick={() => onAller({ section: 'assets' })}
        >
          <div className="tj-titre">{assets ? tn(assets.length, '{n} asset', '{n} assets') : '…'}</div>
          <div className="tj-detail">
            {nbAValider ? t('Des assets attendent ton accord avant d’aller sur Roblox.') : t('Modèles 3D, images, sons et musiques du jeu.')}
            {nbPublies ? ` ${t('{n} publié(s) sur Roblox.', { n: nbPublies })}` : ''}
          </div>
          <div className="tj-actions">
            <button className="bouton" onClick={() => onAller({ section: 'assets' })}>
              <IBoite width={12} height={12} /> {nbAValider ? t('Valider') : t('Ouvrir')}
            </button>
          </div>
        </Carte>

        <Carte icone={<IHistorique width={14} height={14} />} titre={t('Versions')} ton="neutre" onClick={() => onAller({ compagnon: 'versions' })}>
          <div className="tj-titre">{derniere ? derniere.titre : t('Aucune version')}</div>
          <div className="tj-detail">
            {derniere ? `${quand(derniere.date)}${derniere.auteur ? ` · ${derniere.auteur}` : ''}` : t('Lupo garde une version après chaque tour d’agent.')}
          </div>
          <div className="tj-detail tj-publiee">
            <IPlume width={12} height={12} /> {publiee ? t('Dernière publication {quand}', { quand: quand(publiee.date) }) : t('Jamais publié depuis Lupo')}
          </div>
          <div className="tj-actions">
            <button className="bouton" onClick={() => onAller({ compagnon: 'versions' })}>
              <IHistorique width={12} height={12} /> {t('Voir les versions')}
            </button>
          </div>
        </Carte>
      </div>
      <p className="tj-pied">
        <IManette width={13} height={13} /> {t('Les résultats viennent aussi des agents : chaque test ou vérification qu’ils lancent apparaît ici.')}
      </p>
    </div>
  );
}
