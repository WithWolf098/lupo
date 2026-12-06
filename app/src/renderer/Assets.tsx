import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AssetProjet, DemandeCreation, EtatRevision, Projet, Recette, ReponseAsset, RevisionAsset, TypeAssetProjet } from '../shared/api';
import { demandeDeRevision } from '../shared/recettes';
import { FenetreGarderRecette, ListeRecettes, useRecettes } from './Recettes';
import { magasinDe } from './agents';
import { api, messageErreur } from './api';
import { agentPourDemande } from './TableauJeu';
import { Apercu3D } from './Apercu3D';
import { ApercuAnimation } from './ApercuAnimation';
import { ApercuEcran } from './ApercuEcran';
import { FenetreCreer } from './CreerAsset';
import { t, langueActuelle } from './i18n';
import {
  IBoite,
  ICopier,
  ICorbeille,
  ICube,
  IDossier,
  IEcran,
  IEtincelle,
  IImage,
  ILivre,
  IMusique,
  INuageEnvoi,
  IPersonnage,
  IRestaurer,
  IRetour,
  ISon,
  IStop,
} from './icones';

const ETATS: Record<EtatRevision, string> = {
  en_cours: 'En cours',
  brouillon: 'Brouillon',
  a_valider: 'À valider',
  valide: 'Validé',
  refuse: 'Refusé',
  echec: 'Échec',
};

const TYPES: { id: TypeAssetProjet; nom: string; icone: (p: { width: number; height: number }) => ReactNode }[] = [
  { id: 'modele', nom: '3D', icone: (p) => <ICube {...p} /> },
  { id: 'image', nom: 'Images', icone: (p) => <IImage {...p} /> },
  { id: 'son', nom: 'Sons', icone: (p) => <ISon {...p} /> },
  { id: 'musique', nom: 'Musiques', icone: (p) => <IMusique {...p} /> },
  { id: 'animation', nom: 'Animations', icone: (p) => <IPersonnage {...p} /> },
  { id: 'interface', nom: 'Interfaces', icone: (p) => <IEcran {...p} /> },
];
const NOM_TYPE: Record<TypeAssetProjet, string> = {
  modele: 'Modèle 3D',
  image: 'Image',
  son: 'Son',
  musique: 'Musique',
  animation: 'Animation',
  interface: 'Interface',
};
const PUBLIABLE: TypeAssetProjet[] = ['modele', 'image', 'son', 'musique'];
const OUTILS: Record<string, string> = {
  meshy: 'Meshy (3D)',
  elevenlabs: 'ElevenLabs',
  openai: 'OpenAI Images',
  gemini: 'Google Gemini',
  chatgpt: 'ChatGPT (abonnement)',
  image: 'Génération d’image',
  fichier: 'Fichier fait par l’agent',
};

const derniere = (a: AssetProjet) => a.revisions[a.revisions.length - 1];
const etatAsset = (a: AssetProjet): EtatRevision => derniere(a)?.etat ?? 'brouillon';
const absolu = (projet: string, rel: string) => `${projet}\\${rel.replace(/\//g, '\\')}`;

function quand(iso: string): string {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t('à l’instant');
  if (s < 3600) return t('il y a {n} min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('il y a {n} h', { n: Math.floor(s / 3600) });
  return d.toLocaleDateString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Les copies des révisions ne changent jamais : leurs data URL peuvent rester en mémoire.
const cacheMedia = new Map<string, Promise<string | null>>();
function useMedia(projet: string, rel: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!rel) return;
    const k = `${projet}|${rel}`;
    let p = cacheMedia.get(k);
    if (!p) {
      p = api.mediaAsset(projet, rel).catch(() => null);
      cacheMedia.set(k, p);
    }
    let vivant = true;
    void p.then((u) => vivant && setUrl(u));
    return () => {
      vivant = false;
    };
  }, [projet, rel]);
  return url;
}

/** Liste des assets d'un projet, tenue à jour (aussi utilisée par `Espace` pour le badge « à valider »). */
export function useAssetsProjet(projet: string): AssetProjet[] | null {
  const [liste, setListe] = useState<AssetProjet[] | null>(null);
  const charger = useCallback(() => {
    void api
      .listerAssetsProjet(projet)
      .then(setListe)
      .catch(() => setListe([]));
  }, [projet]);
  useEffect(charger, [charger]);
  useEffect(() => api.surAssetsProjet((p) => p === projet && charger()), [projet, charger]);
  return liste;
}

export const aValider = (a: AssetProjet) => etatAsset(a) === 'a_valider';

type FiltreRoblox = 'tous' | 'oui' | 'non';
/** Sur Roblox ou pas : seulement pour les assets qu'on peut y publier (modèle, image, son, musique). */
const publiable = (a: AssetProjet) => PUBLIABLE.includes(a.type);
const surRoblox = (a: AssetProjet) => !!a.roblox;

function Pastille({ etat }: { etat: EtatRevision }) {
  return <span className={`pastille-asset etat-${etat}`}>{t(ETATS[etat])}</span>;
}

function Vignette({ projet, a, rev }: { projet: string; a: AssetProjet; rev?: RevisionAsset }) {
  const url = useMedia(projet, rev?.miniature);
  const t = TYPES.find((x) => x.id === a.type);
  if (url) return <img src={url} alt="" draggable={false} />;
  return <span className="vignette-icone">{t?.icone({ width: 30, height: 30 })}</span>;
}

/** Section « Assets » d'un projet : grille par type + page d'un asset (aperçu, demande, actions, révisions). */
export function Assets({ projet, demande, onMessage }: { projet: Projet; demande: { id: string; n: number } | null; onMessage: (m: string) => void }) {
  const liste = useAssetsProjet(projet.chemin);
  const [filtre, setFiltre] = useState<TypeAssetProjet | 'tout'>('tout');
  const [seulementAValider, setSeulementAValider] = useState(false);
  const [roblox, setRoblox] = useState<FiltreRoblox>('tous');
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [erreurSuppression, setErreurSuppression] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(null);
  // Fenêtre « Créer » : null = fermée ; sinon la demande de départ (vide = nouvel asset, avec `asset` = nouvelle version).
  const [creer, setCreer] = useState<DemandeCreation | 'nouveau' | null>(null);
  // « Utiliser » une recette : la fenêtre Créer s'ouvre avec elle.
  const [recetteCreer, setRecetteCreer] = useState<Recette | undefined>(undefined);
  // Sous-onglet « Recettes » (consignes gardées, communes à tous les projets).
  const [vueRecettes, setVueRecettes] = useState(false);
  const recettes = useRecettes();

  // « Voir dans Assets » (carte du chat) : ouvre la page de l'asset.
  useEffect(() => {
    if (demande) setOuvert(demande.id);
  }, [demande]);

  const fenetre = creer && (
    <FenetreCreer
      projet={projet.chemin}
      assets={liste}
      depart={creer === 'nouveau' ? undefined : creer}
      recetteDepart={recetteCreer}
      onFermer={() => {
        setCreer(null);
        setRecetteCreer(undefined);
      }}
      onCree={(id) => {
        setCreer(null);
        setRecetteCreer(undefined);
        setVueRecettes(false);
        setOuvert(id);
      }}
    />
  );

  const asset = ouvert ? liste?.find((a) => a.id === ouvert) : undefined;
  if (asset)
    return (
      <>
        <PageAsset
          key={asset.id}
          projet={projet.chemin}
          a={asset}
          onRetour={() => setOuvert(null)}
          onMessage={onMessage}
          onNouvelleVersion={(d) => setCreer({ ...d, asset: asset.id, nom: asset.nom })}
          onRecetteGardee={(rc) => onMessage(t('Recette « {nom} » gardée : Assets → Recettes', { nom: rc.nom }))}
        />
        {fenetre}
      </>
    );

  const presents = TYPES.filter((ty) => liste?.some((a) => a.type === ty.id));
  const nbAValider = liste?.filter(aValider).length ?? 0;
  const publiables = (liste ?? []).filter(publiable);
  const nbSurRoblox = publiables.filter(surRoblox).length;
  const nbPasSurRoblox = publiables.length - nbSurRoblox;
  const visibles = (liste ?? [])
    .filter(
      (a) =>
        (filtre === 'tout' || a.type === filtre) &&
        (!seulementAValider || aValider(a)) &&
        (roblox === 'tous' || (publiable(a) && surRoblox(a) === (roblox === 'oui'))),
    )
    .sort((x, y) => (aValider(y) ? 1 : 0) - (aValider(x) ? 1 : 0) || y.modifie.localeCompare(x.modifie));

  return (
    <div className="assets">
      <div className="assets-barre">
        <button
          className="bouton-creer"
          onClick={() => setCreer('nouveau')}
          title={t('Créer toi-même une miniature, une icône, une image, un modèle 3D, un bruitage ou une musique')}
        >
          <IEtincelle width={13} height={13} /> {t('Créer')}
        </button>
        <nav className="assets-onglets">
          <button
            className={filtre === 'tout' && !vueRecettes ? 'actif' : ''}
            onClick={() => {
              setFiltre('tout');
              setVueRecettes(false);
            }}
          >
            {t('Tout')} <em>{liste?.length ?? 0}</em>
          </button>
          {presents.map((ty) => (
            <button
              key={ty.id}
              className={filtre === ty.id && !vueRecettes ? 'actif' : ''}
              onClick={() => {
                setFiltre(ty.id);
                setVueRecettes(false);
              }}
            >
              {ty.icone({ width: 14, height: 14 })} {t(ty.nom)}
            </button>
          ))}
          <button
            className={`onglet-recettes ${vueRecettes ? 'actif' : ''}`}
            onClick={() => setVueRecettes(true)}
            title={t('Tes consignes gardées, réutilisables dans tous tes jeux')}
          >
            <ILivre width={14} height={14} /> {t('Recettes')} <em>{recettes?.length ?? 0}</em>
          </button>
        </nav>
        <span className="pousse" />
        {!vueRecettes && (
          <>
            <button
              className={`filtre-a-valider ${roblox === 'oui' ? 'allume' : ''}`}
              onClick={() => setRoblox((v) => (v === 'oui' ? 'tous' : 'oui'))}
              title={t('Ne montrer que les assets déjà publiés sur Roblox')}
            >
              <span className="point point-roblox" /> {t('Sur Roblox')} <em>{nbSurRoblox}</em>
            </button>
            <button
              className={`filtre-a-valider ${roblox === 'non' ? 'allume' : ''}`}
              onClick={() => setRoblox((v) => (v === 'non' ? 'tous' : 'non'))}
              title={t('Ne montrer que les assets pas encore publiés sur Roblox')}
            >
              <span className="point" /> {t('Pas sur Roblox')} <em>{nbPasSurRoblox}</em>
            </button>
            <button
              className={`filtre-a-valider ${seulementAValider ? 'allume' : ''} ${nbAValider ? 'attend' : ''}`}
              onClick={() => setSeulementAValider((v) => !v)}
              title={t('Ne montrer que les assets qui attendent ta réponse')}
            >
              <span className="point" /> {t('À valider')} <em>{nbAValider}</em>
            </button>
          </>
        )}
      </div>

      {vueRecettes ? (
        <ListeRecettes
          projet={projet.chemin}
          onUtiliser={(rc) => {
            setRecetteCreer(rc);
            setCreer('nouveau');
          }}
          onVoirAsset={(id) => {
            setVueRecettes(false);
            setOuvert(id);
          }}
        />
      ) : liste && !liste.length ? (
        <div className="assets-vide">
          <IBoite width={40} height={40} />
          <strong>{t('Aucun asset pour l’instant')}</strong>
          <p>
            {t(
              'Quand un agent crée un modèle 3D, une image, un son ou une animation, il apparaît ici avec toutes ses révisions. L’agent te demande de le valider :',
            )}{' '}
            <b>{t('rien ne part sur Roblox avant que tu cliques « Accepter »')}</b>.
          </p>
          <button className="bouton-creer" onClick={() => setCreer('nouveau')}>
            <IEtincelle width={13} height={13} /> {t('Créer moi-même')}
          </button>
        </div>
      ) : (
        <div className="assets-grille">
          {visibles.map((a) => {
            const r = derniere(a);
            const ancienne = !!a.roblox && !!a.courante && a.roblox.revision < a.courante;
            return (
              <div key={a.id} className="carte-asset-cadre" onMouseLeave={() => aSupprimer === a.id && setASupprimer(null)}>
                <button className={`carte-asset etat-${etatAsset(a)}`} onClick={() => setOuvert(a.id)}>
                  <span className="carte-asset-image">
                    <Vignette projet={projet.chemin} a={a} rev={r?.miniature ? r : a.revisions.find((x) => x.n === a.courante)} />
                    {a.roblox ? (
                      <span
                        className={`marque-roblox ${ancienne ? 'ancienne' : ''} ${a.roblox.moderation && a.roblox.moderation !== 'ok' ? a.roblox.moderation : ''}`}
                        title={
                          a.roblox.moderation === 'refusee'
                            ? t('Refusé par la modération de Roblox : ne s’affichera pas en jeu.')
                            : a.roblox.moderation === 'verification'
                              ? t('Roblox vérifie encore cet asset : il peut rester invisible en jeu quelques minutes.')
                              : ancienne
                                ? t('Publié sur Roblox : {id} (une révision plus récente n’est pas publiée)', { id: a.roblox.id })
                                : t('Publié sur Roblox : {id}', { id: a.roblox.id })
                        }
                      >
                        {a.roblox.moderation === 'refusee'
                          ? t('Refusé par Roblox')
                          : a.roblox.moderation === 'verification'
                            ? t('Roblox · vérification')
                            : ancienne
                              ? t('Roblox · ancienne')
                              : 'Roblox'}
                      </span>
                    ) : (
                      publiable(a) && (
                        <span className="marque-roblox absente" title={t('Pas publié sur Roblox')}>
                          {t('Pas sur Roblox')}
                        </span>
                      )
                    )}
                  </span>
                  <span className="carte-asset-nom" title={a.nom}>
                    {a.nom}
                  </span>
                  <span className="carte-asset-infos">
                    <Pastille etat={etatAsset(a)} />
                    <span className="attenue">
                      {t(NOM_TYPE[a.type])}
                      {a.revisions.length > 1 ? ` · ${t('{n} révisions', { n: a.revisions.length })}` : ''}
                    </span>
                  </span>
                </button>
                <button
                  className={`carte-asset-supprimer ${aSupprimer === a.id ? 'confirme' : ''}`}
                  title={t('Supprime l’asset et toutes ses révisions (le fichier de travail reste dans le projet)')}
                  onClick={() => {
                    if (aSupprimer !== a.id) return setASupprimer(a.id);
                    setASupprimer(null);
                    api.supprimerAssetProjet(projet.chemin, a.id).catch((e: Error) => setErreurSuppression(e.message));
                  }}
                >
                  <ICorbeille width={13} height={13} /> {aSupprimer === a.id && t('Confirmer')}
                </button>
              </div>
            );
          })}
          {liste && !visibles.length && <p className="aide">{t('Rien dans ce filtre.')}</p>}
          {erreurSuppression && <p className="aide erreur">{erreurSuppression}</p>}
        </div>
      )}
      {fenetre}
    </div>
  );
}

function Apercu({ projet, a, rev }: { projet: string; a: AssetProjet; rev: RevisionAsset }) {
  const media = useMedia(
    projet,
    a.type === 'image' || a.type === 'son' || a.type === 'musique' ? rev.fichier : a.type === 'interface' ? rev.miniature : undefined,
  );
  if (rev.etat === 'en_cours')
    return (
      <div className="apercu-asset-vide">
        <span className="tourne">✻</span> {t('Fabrication en cours…')}
      </div>
    );
  if (rev.etat === 'echec' || !rev.fichier) return <div className="apercu-asset-vide erreur">{rev.erreur ?? t('Pas de fichier pour cette révision.')}</div>;
  if (a.type === 'modele') return <Apercu3D key={rev.fichier} source={{ chemin: absolu(projet, rev.fichier) }} />;
  if (a.type === 'animation') {
    // Dernière révision : le fichier de travail (« Mettre en jeu » y écrit l'id Roblox, que l'agent relit).
    const estDerniere = rev.n === derniere(a)?.n;
    const chemin = estDerniere && rev.original ? absolu(projet, rev.original) : absolu(projet, rev.fichier);
    return <ApercuAnimation key={chemin} chemin={chemin} />;
  }
  if (a.type === 'interface') {
    // Dernière révision : le vrai fichier de l'écran (Alt + clic y écrit les réglages, l'agent le branche tel quel).
    const estDerniere = rev.n === derniere(a)?.n;
    const chemin = estDerniere && rev.original ? absolu(projet, rev.original) : absolu(projet, rev.fichier);
    // Assez de place : l'aperçu jouable ; colonne étroite : la miniature, qui ouvre l'écran en grand.
    return (
      <div className="apercu-asset-interface">
        <div className="interface-jouable">
          <ApercuEcran key={chemin} chemin={chemin} projet={projet} />
        </div>
        <button
          className="interface-miniature"
          title={t('Ouvre l’écran au centre de Lupo : clique les boutons, Alt + clic pour les régler')}
          onClick={() => window.dispatchEvent(new CustomEvent('lupo:ouvrir-fichier', { detail: { projet, chemin } }))}
        >
          {media ? <img src={media} alt="" /> : <IEcran width={40} height={40} />}
          <span>{t('Essayer en grand')}</span>
        </button>
      </div>
    );
  }
  if (a.type === 'image')
    return <div className="apercu-asset-image">{media ? <img src={media} alt="" /> : <span className="aide">{t('Chargement…')}</span>}</div>;
  return (
    <div className="apercu-asset-son">
      {a.type === 'musique' ? <IMusique width={56} height={56} /> : <ISon width={56} height={56} />}
      {media ? <audio controls src={media} /> : <span className="aide">{t('Chargement…')}</span>}
    </div>
  );
}

function PageAsset({
  projet,
  a,
  onRetour,
  onMessage,
  onNouvelleVersion,
  onRecetteGardee,
}: {
  projet: string;
  a: AssetProjet;
  onRetour: () => void;
  onMessage: (m: string) => void;
  onNouvelleVersion: (d: DemandeCreation) => void;
  onRecetteGardee: (r: Recette) => void;
}) {
  const dern = derniere(a);
  const [vue, setVue] = useState<number>(dern?.n ?? a.courante);
  const [refaire, setRefaire] = useState(false);
  const [remarque, setRemarque] = useState('');
  const [travail, setTravail] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const [confirmer, setConfirmer] = useState(false);
  const [garderRecette, setGarderRecette] = useState(false);
  // Variantes lancées ensemble (« Comparer ») : affichées côte à côte tant que l'utilisateur ne regarde pas une seule version.
  const variantes = dern?.groupe ? a.revisions.filter((r) => r.groupe === dern.groupe) : [];
  const [comparer, setComparer] = useState(true);
  const enComparaison = comparer && variantes.length > 1;

  // Une nouvelle révision arrive : on la montre.
  useEffect(() => {
    if (dern) setVue(dern.n);
  }, [dern?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => api.surEtapeAsset((p, id, texte) => p === projet && id === a.id && setTravail(texte || null)), [projet, a.id]);
  // Dernière demande « Créer » de cet asset (pour « Nouvelle version »).
  const derniereCreation = [...a.revisions].reverse().find((r) => r.creation)?.creation;

  const rev = a.revisions.find((r) => r.n === vue) ?? dern;
  const courante = a.revisions.find((r) => r.n === a.courante);
  const demandeOuverte = dern?.etat === 'a_valider' ? dern : undefined;
  // En comparaison, la recette se garde depuis la version choisie (courante), sinon depuis la révision regardée.
  const revRecette = enComparaison ? courante : rev;
  const recettePossible = !!revRecette && revRecette.etat === 'valide' && !!demandeDeRevision(a, revRecette);

  async function agir(texte: string, f: () => Promise<unknown>) {
    setTravail(texte);
    setErreur('');
    try {
      await f();
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setTravail(null);
    }
  }
  const repondre = (r: ReponseAsset) =>
    agir(r.decision === 'accepter' ? t('Validation…') : t('Envoi de la remarque…'), async () => {
      const d = demandeOuverte!;
      await api.repondreAsset(projet, a.id, d.n, r);
      // Interface acceptée alors qu'aucun agent n'attend (Lupo relancé…) : un agent la branche dans le jeu.
      if (r.decision === 'accepter' && a.type === 'interface' && !d.ouverte) {
        const m = magasinDe(projet);
        const id = agentPourDemande(projet);
        m.activer(id);
        await m.envoyer(
          id,
          `J'ai accepté l'interface « ${a.nom} »${d.original ? ` (${d.original})` : ''}. Branche-la dans le jeu : module BoutonsLupo du skill lupo:apercus pour les sons / animations / menus des attributs Lupo*, puis les vraies actions des boutons. Écris le code dans le langage du projet (Luau s'il n'y a pas de tsconfig.json, sinon TypeScript). Ne change pas son apparence.`,
          {},
          { visible: t('Branche l’interface « {nom} » dans le jeu.', { nom: a.nom }) },
        );
      }
      setRefaire(false);
      setRemarque('');
    });

  return (
    <div className="page-asset">
      <div className="page-asset-tete">
        <button className="bouton-icone" onClick={onRetour} title={t('Retour à tous les assets')}>
          <IRetour width={16} height={16} />
        </button>
        <strong className="page-asset-nom" title={a.nom}>
          {a.nom}
        </strong>
        <span className="attenue">{t(NOM_TYPE[a.type])}</span>
        <Pastille etat={etatAsset(a)} />
        {variantes.length > 1 && (
          <button className="bouton" onClick={() => setComparer((v) => !v)} title={t('Les versions lancées ensemble, côte à côte')}>
            {enComparaison ? t('Voir une seule version') : t('Comparer les {n} versions', { n: variantes.length })}
          </button>
        )}
        {a.roblox && (
          <span
            className="marque-roblox grande"
            title={a.roblox.image ? t('Image {image} (Decal {id})', { image: a.roblox.image, id: a.roblox.id }) : undefined}
          >
            Roblox · {a.roblox.image ?? a.roblox.id}
          </span>
        )}
        {a.roblox?.moderation === 'refusee' && (
          <span className="marque-roblox grande refusee" title={t('Refusé par la modération de Roblox : ne s’affichera pas en jeu.')}>
            {t('Refusé par Roblox')}
          </span>
        )}
        {a.roblox?.moderation === 'verification' && (
          <span className="marque-roblox grande verification" title={t('Roblox vérifie encore cet asset : il peut rester invisible en jeu quelques minutes.')}>
            {t('En vérification')}
          </span>
        )}
      </div>
      <div className="page-asset-corps">
        <div className="page-asset-apercu">
          {enComparaison ? (
            <div className="comparer-variantes">
              {variantes.map((r) => (
                <div key={r.n} className={`variante ${r.n === a.courante ? 'choisie' : ''}`}>
                  <div className="variante-tete">
                    <strong>{t('Version {l}', { l: r.variante ?? String(r.n) })}</strong>
                    {r.n === a.courante ? <em className="courante">{t('choisie')}</em> : r.etat !== 'valide' && <Pastille etat={r.etat} />}
                  </div>
                  <div className="variante-apercu">
                    {a.type === 'modele' && r.etat === 'valide' ? (
                      <span className="carte-asset-image">
                        <Vignette projet={projet} a={a} rev={r} />
                      </span>
                    ) : (
                      <Apercu projet={projet} a={a} rev={r} />
                    )}
                  </div>
                  {r.prompt && (
                    <p className="variante-consigne" title={r.prompt}>
                      {r.prompt}
                    </p>
                  )}
                  <div className="actions">
                    <button
                      className="bouton"
                      onClick={() => {
                        setVue(r.n);
                        setComparer(false);
                      }}
                    >
                      {t('Voir en grand')}
                    </button>
                    <button
                      className="bouton principal"
                      disabled={!!travail || r.etat !== 'valide' || r.n === a.courante}
                      onClick={() => {
                        setVue(r.n);
                        void agir(t('Choix de la version…'), () => api.restaurerAsset(projet, a.id, r.n));
                      }}
                      title={t('Cette version devient celle de l’asset (les agents la reprendront)')}
                    >
                      {r.n === a.courante ? t('Choisie') : t('Choisir')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            rev && <Apercu projet={projet} a={a} rev={rev} />
          )}
        </div>
        <aside className="page-asset-cote">
          {demandeOuverte && (
            <section className="cote-bloc demande-asset">
              <h4>{t('Demande ouverte')}</h4>
              {demandeOuverte.message && <p>{demandeOuverte.message}</p>}
              <span className="aide">
                {t('Révision {n}', { n: demandeOuverte.n })}
                {demandeOuverte.qui ? ` · ${demandeOuverte.qui}` : ''}
                {!demandeOuverte.ouverte && ` · ${t('plus aucun agent n’attend cette réponse (Lupo relancé ou agent arrêté)')}`}
              </span>
              {refaire ? (
                <>
                  <textarea autoFocus rows={3} value={remarque} placeholder={t('Ce qu’il faut changer…')} onChange={(e) => setRemarque(e.target.value)} />
                  <div className="actions">
                    <button className="bouton" onClick={() => setRefaire(false)}>
                      {t('Annuler')}
                    </button>
                    <button className="bouton principal" disabled={!!travail} onClick={() => void repondre({ decision: 'refaire', remarque })}>
                      {t('Envoyer')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="actions">
                  <button
                    className="bouton"
                    disabled={!!travail || !demandeOuverte.ouverte}
                    onClick={() => setRefaire(true)}
                    title={demandeOuverte.ouverte ? t('L’agent fera une nouvelle révision') : t('Aucun agent n’attend : demande-lui directement de refaire')}
                  >
                    {t('Refaire')}
                  </button>
                  <button className="bouton principal" disabled={!!travail} onClick={() => void repondre({ decision: 'accepter' })}>
                    {PUBLIABLE.includes(a.type) ? t('Accepter et publier') : t('Accepter')}
                  </button>
                </div>
              )}
            </section>
          )}
          {dern?.etat === 'brouillon' && (
            <section className="cote-bloc">
              <h4>{t('Brouillon')}</h4>
              <span className="aide">
                {t('L’agent ne l’a pas encore soumis : il le fera avec une demande de validation (un brouillon ne s’accepte pas, il se supprime).')}
              </span>
            </section>
          )}

          <section className="cote-bloc">
            <h4>{t('Actions')}</h4>
            {(travail || erreur || a.erreurRoblox) && (
              <div className={`message-asset ${erreur || (!travail && a.erreurRoblox) ? 'erreur' : ''}`}>
                {travail ? `✻ ${travail}` : erreur || t('Validé, mais la publication sur Roblox a échoué : {erreur}', { erreur: a.erreurRoblox ?? '' })}
              </div>
            )}
            <div className="actions-asset">
              {dern?.etat === 'en_cours' && dern.qui === 'Toi' && (
                <button
                  className="bouton danger"
                  onClick={() => void api.annulerCreation(projet, a.id)}
                  title={t('Arrêter la fabrication (les crédits déjà utilisés ne sont pas rendus)')}
                >
                  <IStop width={12} height={12} /> {t('Arrêter la fabrication')}
                </button>
              )}
              {recettePossible && (
                <button
                  className="bouton"
                  onClick={() => setGarderRecette(true)}
                  title={t('Garde la consigne de la révision {n} comme modèle pour tous tes jeux (seul le sujet changera)', { n: revRecette!.n })}
                >
                  <ILivre width={13} height={13} /> {t('Garder la recette')}
                </button>
              )}
              {derniereCreation && dern?.etat !== 'en_cours' && !demandeOuverte && (
                <button
                  className="bouton"
                  onClick={() => onNouvelleVersion(derniereCreation)}
                  title={t('Refaire avec une autre consigne : une nouvelle révision de cet asset')}
                >
                  <IEtincelle width={13} height={13} /> {t('Nouvelle version')}
                </button>
              )}
              {PUBLIABLE.includes(a.type) && courante?.etat === 'valide' && !(a.roblox && a.roblox.revision === courante.n) && (
                <button
                  className="bouton principal"
                  disabled={!!travail}
                  onClick={() => void agir(t('Publication sur Roblox…'), () => api.publierAsset(projet, a.id))}
                >
                  <INuageEnvoi width={14} height={14} /> {t('Publier sur Roblox')}
                </button>
              )}
              {a.roblox && (
                <button
                  className="bouton"
                  onClick={() => {
                    const id = a.roblox!.image ?? a.roblox!.id;
                    void api.copier(id).then(() => onMessage(t('Id copié : {id}', { id })));
                  }}
                >
                  <ICopier width={14} height={14} /> {a.type === 'image' ? t('Copier l’id de l’image') : t('Copier l’id Roblox')}
                </button>
              )}
              {a.type === 'image' && a.roblox && !a.roblox.image && (
                <span className="aide">
                  {t('Id de l’image pas retrouvé{note} : l’id du Decal ({id}) ne marche pas dans une ImageLabel.', {
                    note: a.roblox.note ? ` (${a.roblox.note})` : '',
                    id: a.roblox.id,
                  })}
                </span>
              )}
              {a.type === 'interface' && rev?.fichier && (
                <button
                  className="bouton principal"
                  title={t('Ouvre l’écran au centre de Lupo : clique les boutons, Alt + clic pour les régler')}
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent('lupo:ouvrir-fichier', {
                        detail: { projet, chemin: absolu(projet, rev.n === derniere(a)?.n && rev.original ? rev.original : rev.fichier!) },
                      }),
                    )
                  }
                >
                  <IEcran width={14} height={14} /> {t('Essayer en grand')}
                </button>
              )}
              {rev?.fichier && (
                <button className="bouton" onClick={() => void api.afficherDansExplorateur(absolu(projet, rev.original ?? rev.fichier!))}>
                  <IDossier width={14} height={14} /> {t('Afficher le fichier')}
                </button>
              )}
              {confirmer ? (
                <button
                  className="bouton danger"
                  onClick={() =>
                    void agir(t('Suppression…'), async () => {
                      await api.supprimerAssetProjet(projet, a.id);
                      onRetour();
                    })
                  }
                >
                  <ICorbeille width={14} height={14} /> {t('Confirmer la suppression')}
                </button>
              ) : (
                <button
                  className="bouton"
                  onClick={() => setConfirmer(true)}
                  title={t('Supprime l’asset et toutes ses révisions (le fichier de travail reste dans le projet)')}
                >
                  <ICorbeille width={14} height={14} /> {t('Supprimer')}
                </button>
              )}
            </div>
            {a.type === 'animation' && <span className="aide">{t('Une animation se publie avec « Mettre en jeu » sous l’aperçu.')}</span>}
          </section>

          {rev && (
            <section className="cote-bloc">
              <h4>{t('Provenance · révision {n}', { n: rev.n })}</h4>
              <dl className="provenance">
                {rev.qui && (
                  <>
                    <dt>{t('Qui')}</dt>
                    <dd>{rev.qui}</dd>
                  </>
                )}
                {rev.outil && (
                  <>
                    <dt>{t('Fabrication')}</dt>
                    <dd>{OUTILS[rev.outil] ? t(OUTILS[rev.outil]) : rev.outil}</dd>
                  </>
                )}
                <dt>{t('Quand')}</dt>
                <dd>{quand(rev.date)}</dd>
                {rev.prompt && (
                  <>
                    <dt>{t('Consigne')}</dt>
                    <dd className="consigne">{rev.prompt}</dd>
                  </>
                )}
                {rev.promptEnvoye && (
                  <>
                    <dt title={t('La consigne réécrite par Lupo (anglais, direction artistique du jeu) avant l’envoi au service')}>{t('Prompt envoyé')}</dt>
                    <dd className="consigne">{rev.promptEnvoye}</dd>
                  </>
                )}
                {rev.remarque && (
                  <>
                    <dt>{t('Ta remarque')}</dt>
                    <dd>« {rev.remarque} »</dd>
                  </>
                )}
              </dl>
            </section>
          )}

          {garderRecette && revRecette && (
            <FenetreGarderRecette
              projet={projet}
              asset={a.id}
              revision={revRecette.n}
              onFermer={() => setGarderRecette(false)}
              onGardee={(rc) => {
                setGarderRecette(false);
                onRecetteGardee(rc);
              }}
            />
          )}
          <section className="cote-bloc">
            <h4>{t('Révisions')}</h4>
            <div className="liste-revisions">
              {[...a.revisions].reverse().map((r) => (
                <div key={r.n} className={`ligne-revision ${r.n === vue ? 'vue' : ''}`}>
                  <button className="ligne-revision-bouton" onClick={() => setVue(r.n)}>
                    <span className="mini">
                      <Vignette projet={projet} a={a} rev={r} />
                    </span>
                    <span className="ligne-revision-texte">
                      <strong>
                        {t('Révision {n}', { n: r.n })}
                        {r.variante ? ` · ${r.variante}` : ''}
                      </strong>
                      <span className="attenue">{quand(r.date)}</span>
                    </span>
                    {r.n === a.courante && <em className="courante">{t('courante')}</em>}
                    <Pastille etat={r.etat} />
                  </button>
                  {r.n === vue && r.n !== a.courante && r.fichier && r.etat === 'valide' && (
                    <button
                      className="bouton restaurer"
                      disabled={!!travail}
                      onClick={() => void agir(t('Restauration…'), () => api.restaurerAsset(projet, a.id, r.n))}
                      title={t('Les agents reprendront cette révision')}
                    >
                      <IRestaurer width={13} height={13} /> {t('Restaurer')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
