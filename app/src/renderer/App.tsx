import { useCallback, useEffect, useRef, useState } from 'react';
import type { EtatMiseAJour, Onglets, Projet } from '../shared/api';
import { api, messageErreur, nomDe } from './api';
import { Accueil, NouveauProjet } from './Accueil';
import { Espace } from './Espace';
import { Reglages } from './Reglages';
import { Assistant } from './Assistant';
import { Documentation } from './Documentation';
import { Journal } from './Journal';
import { IAccueil, IAlerte, IAmpoule, IBulle, IDossier, IListe, ILivre, ILoupe, IPlus, IRadar, IReglages, ITerminal, IX } from './icones';
import { Radar } from './Radar';
import { Inspirations } from './Inspirations';
import { ecouterAlertesRadar } from './radarAlertes';
import { ChargementRadarLancement } from './ChargementRadar';
import { demanderAgent, ouvrirStats, type Destination } from './demandesAgent';
import { texteAlerteErreurs, texteAlerteStats } from './statsAlertes';
import { notifierBureau } from './notifier';
import { BarrePerso, personnaliserBarre, type ElementBarre } from './BarrePerso';
import logo from './logo.png';
import { agentsAuTravail, enAttente, etatDe, magasinDe, oublierMagasin, toutEnregistrer, toutMettreEnPause, useAgents } from './agents';
import { LIBELLES_ETAT } from './Chat';
import { enregistrer, monaco, nonEnregistres, nonEnregistresDe } from './monaco';
import { FenetreRaccourcis, Palette } from './Palette';
import { useCommandes, type Commande } from './commandes';
import { t, tn } from './i18n';
import { changerPrefs, usePrefs } from './prefs';
import { THEMES } from '../shared/api';
import type { PageReglages } from './Reglages';

/** Fermeture en attente : un projet, ou tout Lupo (`projet` absent). */
interface Fermeture {
  projet?: Projet;
  fichiers: string[];
}

/** Fenêtre avant de fermer un projet (ou Lupo) quand des fichiers ne sont pas enregistrés. */
function FichiersNonEnregistres({
  projet,
  fichiers,
  ouverts,
  onAnnuler,
  onFermer,
}: Fermeture & { ouverts: Projet[]; onAnnuler: () => void; onFermer: (sauver: boolean) => Promise<void> }) {
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !enCours && onAnnuler();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [enCours, onAnnuler]);
  const agir = async (sauver: boolean) => {
    setEnCours(true);
    await onFermer(sauver);
    setEnCours(false);
  };
  const un = fichiers.length === 1;
  /** Dossier du fichier dans son projet (précédé du nom du projet quand on ferme tout Lupo). */
  const ou = (c: string) => {
    const p = projet ?? ouverts.find((x) => c.toLowerCase().startsWith(x.chemin.toLowerCase() + '\\'));
    if (!p) return '';
    const dossier = c.slice(p.chemin.length + 1, -nomDe(c).length - 1);
    return projet ? dossier : [p.nom, dossier].filter(Boolean).join(' › ');
  };
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !enCours && onAnnuler()}>
      <div className="modale non-enregistres" role="alertdialog" aria-labelledby="titre-non-enregistres">
        <h2 id="titre-non-enregistres">{projet ? t('Fermer « {nom} » ?', { nom: projet.nom }) : t('Quitter Lupo ?')}</h2>
        <p className="aide">
          {tn(fichiers.length, 'Ce fichier a des modifications non enregistrées :', 'Ces {n} fichiers ont des modifications non enregistrées :')}
        </p>
        <ul className="liste-non-enregistres">
          {fichiers.map((c) => (
            <li key={c} title={c}>
              <span className="point-modifie" />
              {nomDe(c)}
              <span className="chemin-relatif">{ou(c)}</span>
            </li>
          ))}
        </ul>
        <div className="modale-actions">
          <button className="bouton danger" disabled={enCours} onClick={() => void agir(false)}>
            {t('Ne pas enregistrer')}
          </button>
          <span className="pousse" />
          <button className="bouton" disabled={enCours} onClick={onAnnuler}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={enCours} autoFocus onClick={() => void agir(true)}>
            {enCours
              ? t('Enregistrement…')
              : t(un ? (projet ? 'Enregistrer et fermer' : 'Enregistrer et quitter') : projet ? 'Tout enregistrer et fermer' : 'Tout enregistrer et quitter')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fenêtre avant de quitter Lupo quand des agents travaillent encore. */
function AgentsAuTravail({
  ouverts,
  onAnnuler,
  onAttendre,
  onQuitter,
}: {
  ouverts: Projet[];
  onAnnuler: () => void;
  onAttendre: () => void;
  onQuitter: () => void;
}) {
  const [liste, setListe] = useState(agentsAuTravail);
  const [pause, setPause] = useState(false); // « Mettre en pause et quitter » : on attend que les agents s'arrêtent
  // La liste se met à jour : un agent qui finit disparaît ; s'il n'en reste plus, on quitte.
  useEffect(() => {
    const t = setInterval(() => {
      const l = agentsAuTravail();
      if (!l.length) onAttendre();
      else setListe(l);
    }, 500);
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onAnnuler();
    window.addEventListener('keydown', echap);
    return () => {
      clearInterval(t);
      window.removeEventListener('keydown', echap);
    };
  }, [onAnnuler, onAttendre]);
  // Mise en pause : si un agent ne s'arrête pas dans les 8 s, on quitte quand même (sa réponse sera « coupée »).
  useEffect(() => {
    if (!pause) return;
    const t = setTimeout(onQuitter, 8000);
    return () => clearTimeout(t);
  }, [pause, onQuitter]);
  const un = liste.length === 1;
  const plusieursProjets = new Set(liste.map((a) => a.projet)).size > 1 || ouverts.length > 1;
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onAnnuler()}>
      <div className="modale non-enregistres" role="alertdialog" aria-labelledby="titre-agents-travail">
        <h2 id="titre-agents-travail">{t('Quitter Lupo ?')}</h2>
        <p className="aide">{tn(liste.length, 'Un agent travaille encore :', '{n} agents travaillent encore :')}</p>
        <ul className="liste-non-enregistres">
          {liste.map((a) => (
            <li key={`${a.projet}|${a.numero}`}>
              <span className={`point-travail ${a.attente ? 'attente' : ''}`} />
              {a.nom}
              <span className="chemin-relatif">
                {[plusieursProjets ? nomDe(a.projet) : '', a.attente ? t('attend ta réponse') : t('répond')].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
        <p className="aide">
          {t(
            un
              ? 'Si tu quittes maintenant, sa réponse sera coupée. « Mettre en pause et quitter » l’arrête proprement : au prochain lancement, Lupo proposera de tout reprendre.'
              : 'Si tu quittes maintenant, leurs réponses seront coupées. « Mettre en pause et quitter » les arrête proprement : au prochain lancement, Lupo proposera de tout reprendre.',
          )}
        </p>
        <div className="modale-actions">
          <button className="bouton danger" disabled={pause} onClick={onQuitter}>
            {t('Quitter maintenant')}
          </button>
          <span className="pousse" />
          <button className="bouton" disabled={pause} onClick={onAnnuler}>
            {t('Annuler')}
          </button>
          <button
            className="bouton"
            disabled={pause}
            onClick={() => {
              setPause(true);
              toutMettreEnPause(); // les agents s'arrêtent en quelques instants : la liste se vide et on quitte
            }}
          >
            {pause ? t('Mise en pause…') : t('Mettre en pause et quitter')}
          </button>
          <button className="bouton principal" autoFocus disabled={pause} onClick={onAttendre}>
            {t(un ? 'Quitter quand il aura fini' : 'Quitter quand ils auront fini')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Onglet d'un projet ouvert : avatar entouré d'un anneau d'état, petits compteurs et croix pour le fermer. */
function OngletProjet({
  projet,
  actif,
  glisse,
  onAfficher,
  onFermer,
  onGlisser,
}: {
  projet: Projet;
  actif: boolean;
  glisse: boolean;
  onAfficher: () => void;
  onFermer: () => void;
  onGlisser: (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const { agents } = useAgents(projet.chemin);
  const attente = agents.filter(enAttente).length;
  const etat = attente ? 'attente' : agents.some((a) => a.enCours) ? 'travail' : agents.some((a) => etatDe(a) === 'erreur') ? 'erreur' : 'pret';
  return (
    <div
      role="tab"
      data-chemin={projet.chemin}
      className={`onglet-titre onglet-projet ${actif ? 'actif' : ''} ${glisse ? 'glisse' : ''}`}
      title={`${projet.nom} : ${t(LIBELLES_ETAT[etat])}`}
      onPointerDown={onGlisser}
      onClick={onAfficher}
      onAuxClick={(e) => e.button === 1 && onFermer()}
    >
      <span className={`avatar-projet ${etat}`}>{projet.nom.slice(0, 1).toUpperCase()}</span>
      <span className="nom-onglet">{projet.nom}</span>
      <span className="compteur agents" title={t('Agents')}>
        <ITerminal width={12} height={12} />
        {agents.length}
      </span>
      {attente > 0 && (
        <span className="compteur attente" title={t('Réponses attendues')}>
          <IBulle width={12} height={12} />
          {attente}
        </span>
      )}
      <button
        className="fermer-projet"
        title={t('Fermer le projet')}
        onClick={(e) => {
          e.stopPropagation();
          onFermer();
        }}
      >
        <IX width={12} height={12} />
      </button>
    </div>
  );
}

/** Bouton « + » à droite des onglets : ouvre vite un projet récent, un dossier ou un nouveau projet. */
function MenuOuvrir({ ouverts, onOuvrir, onNouveau }: { ouverts: Projet[]; onOuvrir: (chemin: string) => void; onNouveau: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [projets, setProjets] = useState<Projet[]>([]);
  const ancre = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    void api.listeProjets().then(setProjets);
    const hors = (e: MouseEvent) => !ancre.current?.contains(e.target as Node) && setOuvert(false);
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
    window.addEventListener('mousedown', hors);
    window.addEventListener('keydown', echap);
    return () => {
      window.removeEventListener('mousedown', hors);
      window.removeEventListener('keydown', echap);
    };
  }, [ouvert]);

  const recents = projets.filter((p) => p.existe && !ouverts.some((o) => o.chemin === p.chemin)).slice(0, 8);

  async function dossier() {
    setOuvert(false);
    const p = await api.ajouterProjetExistant();
    if (p) onOuvrir(p.chemin);
  }

  return (
    <div className="menu-ouvrir-ancre" ref={ancre}>
      <button className={`bouton-ouvrir ${ouvert ? 'actif' : ''}`} title={t('Ouvrir un projet')} onClick={() => setOuvert((v) => !v)}>
        <IPlus width={14} height={14} />
      </button>
      {ouvert && (
        <div className="menu-agents menu-ouvrir">
          <div className="menu-agents-titre">{t('Ouvrir un projet')}</div>
          {recents.map((p) => (
            <button
              key={p.chemin}
              className="menu-agents-ligne"
              title={p.chemin}
              onClick={() => {
                setOuvert(false);
                onOuvrir(p.chemin);
              }}
            >
              <span className="avatar-mini">{p.nom.slice(0, 1).toUpperCase()}</span>
              <span className="nom-onglet">{p.nom}</span>
            </button>
          ))}
          {projets.length > 0 && !recents.length && <div className="menu-ouvrir-vide">{t('Tous tes projets sont déjà ouverts.')}</div>}
          <div className="menu-ouvrir-trait" />
          <button className="menu-agents-ligne" onClick={dossier}>
            <IDossier width={14} height={14} />
            <span>{t('Ouvrir un dossier…')}</span>
          </button>
          <button
            className="menu-agents-ligne"
            onClick={() => {
              setOuvert(false);
              onNouveau();
            }}
          >
            <IPlus width={14} height={14} />
            <span>{t('Nouveau projet…')}</span>
          </button>
        </div>
      )}
    </div>
  );
}

const mo = (o: number) => (o / 1024 / 1024).toFixed(0);

/** Écran de mise à jour au lancement : barre de progression, puis Lupo se relance tout seul. */
function MiseAJour() {
  const [e, setE] = useState<EtatMiseAJour>({ etat: 'aucune' });
  useEffect(() => {
    void api.etatMiseAJour().then(setE);
    return api.surMiseAJour(setE);
  }, []);
  if (e.etat === 'aucune') return null;
  const pourcent = e.etat === 'installation' ? 100 : Math.round(e.pourcent);
  return (
    <div className="voile maj-voile">
      <div className="modale maj">
        <img className="maj-logo" src={logo} alt="" width={44} height={44} />
        <h2>{e.etat === 'installation' ? t('Installation…') : t('Mise à jour de Lupo')}</h2>
        <p className="maj-texte">
          {e.etat === 'installation'
            ? t('La version {version} s’installe. Lupo va se fermer puis se relancer tout seul dans quelques secondes : inutile de cliquer sur son icône.', {
                version: e.version,
              })
            : t('Téléchargement de la version {version}.', { version: e.version })}
        </p>
        <div className="maj-barre" role="progressbar" aria-valuenow={pourcent} aria-valuemin={0} aria-valuemax={100}>
          <div className="maj-rempli" style={{ width: `${pourcent}%` }} />
        </div>
        <div className="maj-chiffres">
          <span>{pourcent} %</span>
          {e.etat === 'telechargement' && e.total > 0 && (
            <span>
              {mo(e.recu)} / {mo(e.total)} Mo
            </span>
          )}
        </div>
        {e.etat === 'telechargement' && (
          <button className="maj-plus-tard" onClick={() => api.reporterMiseAJour()}>
            {t('Continuer sans attendre')} <span>{t('(installée à la fermeture)')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function App() {
  const [ouverts, setOuverts] = useState<Projet[]>([]); // projets ouverts, dans l'ordre des onglets
  const [affiche, setAffiche] = useState<string | null>(null); // chemin du projet affiché, null = Accueil
  const [creation, setCreation] = useState(false);
  const [reglages, setReglages] = useState<PageReglages | false>(false); // page ouverte, false = fermés
  const [palette, setPalette] = useState<{ mode?: 'fichiers' | 'textes' } | null>(null);
  const [raccourcis, setRaccourcis] = useState(false);
  const [documentation, setDocumentation] = useState(false);
  // Sans projet affiché : Accueil, Radar Roblox ou Inspirations.
  const [pageGlobale, setPageGlobale] = useState<'accueil' | 'radar' | 'inspirations'>('accueil');
  const radar = pageGlobale === 'radar';
  const setRadar = (v: boolean) => setPageGlobale(v ? 'radar' : 'accueil');
  const planRadar = useRef<{ texte: string; dest: Destination } | null>(null); // demande « surfer la vague » qui attend la création d'un projet
  const [journal, setJournal] = useState(false);
  const prefs = usePrefs(); // la langue et le thème redessinent toute l'interface
  const [erreur, setErreur] = useState<string | null>(null);
  const [assistant, setAssistant] = useState<boolean | null>(null); // null = on ne sait pas encore
  const [aFermer, setAFermer] = useState<Fermeture | null>(null); // fermeture en attente (fichiers non enregistrés)

  const [erreurNeuve, setErreurNeuve] = useState(false); // erreur journalisée pas encore vue → bouton rouge qui clignote
  useEffect(() => api.surNouvelleErreur(() => setErreurNeuve(true)), []);
  // Radar : un favori qui monte → notification ; clic → onglet Radar.
  useEffect(() => ecouterAlertesRadar(() => (setAffiche(null), setRadar(true))), []);
  // Statistiques : un chiffre du jeu publié baisse → notification ; clic → projet ouvert sur l'onglet Statistiques.
  const ouvrirRef = useRef<(chemin: string) => Promise<void>>(async () => {});
  useEffect(
    () =>
      api.surAlertesStats(async (a) => {
        const { titre, texte } = texteAlerteStats(a);
        if (!(await notifierBureau(titre, texte))) return;
        setReglages(false);
        setRadar(false);
        await ouvrirRef.current(a.projet);
        ouvrirStats(a.projet);
      }),
    [],
  );
  // Nouvelle erreur de script chez les vrais joueurs → notification ; clic → onglet Statistiques (bloc « Erreurs des joueurs »).
  useEffect(
    () =>
      api.surAlertesErreurs(async (a) => {
        const { titre, texte } = texteAlerteErreurs(a);
        if (!(await notifierBureau(titre, texte))) return;
        setReglages(false);
        setRadar(false);
        await ouvrirRef.current(a.projet);
        ouvrirStats(a.projet);
      }),
    [],
  );

  // Asset publié refusé par la modération de Roblox → notification ; clic → le projet.
  useEffect(
    () =>
      api.surModerationAsset(async (m) => {
        if (!(await notifierBureau(t('Refusé par Roblox'), t('« {nom} » ne s’affichera pas en jeu (modération).', { nom: m.nom })))) return;
        setReglages(false);
        setRadar(false);
        await ouvrirRef.current(m.projet);
      }),
    [],
  );

  // Date prévue dans le calendrier (Statistiques → Annonces) : rappel la veille et le jour même ; clic → onglet Annonces.
  useEffect(
    () =>
      api.surRappelAnnonce(async (r) => {
        const titre = r.quand === 'veille' ? t('Demain : {titre}', { titre: r.titre }) : t('Aujourd’hui : {titre}', { titre: r.titre });
        if (!(await notifierBureau(titre, r.nom))) return;
        setReglages(false);
        setRadar(false);
        await ouvrirRef.current(r.projet);
        ouvrirStats(r.projet, 'annonces');
      }),
    [],
  );

  // Quitter Lupo pendant que des agents travaillent : 'demande' = fenêtre affichée, 'attente' = on quittera quand ils auront fini.
  const [quitter, setQuitter] = useState<'demande' | 'attente' | null>(null);

  /** Croix de la fenêtre (ou Alt+F4) : on prévient si des agents travaillent, puis s'il reste des fichiers non enregistrés. */
  const quitterLupo = useCallback((verifierAgents: boolean) => {
    if (verifierAgents && agentsAuTravail().length) return setQuitter('demande');
    setQuitter(null);
    const fichiers = [...nonEnregistres];
    if (fichiers.length) setAFermer({ fichiers });
    else {
      toutEnregistrer();
      api.quitter();
    }
  }, []);
  useEffect(() => api.surDemandeFermeture(() => quitterLupo(true)), [quitterLupo]);

  // « Quitter quand ils auront fini » : on surveille les agents, la fenêtre reste utilisable en attendant.
  useEffect(() => {
    if (quitter !== 'attente') return;
    const t = setInterval(() => !agentsAuTravail().length && quitterLupo(false), 500);
    return () => clearInterval(t);
  }, [quitter, quitterLupo]);
  const annulerQuitter = useCallback(() => setQuitter(null), []);
  const attendreQuitter = useCallback(() => setQuitter('attente'), []);
  const quitterMaintenant = useCallback(() => quitterLupo(false), [quitterLupo]);

  const [onglets, setOnglets] = useState<Onglets | null>(null); // onglets du dernier lancement, à rouvrir
  const [restaure, setRestaure] = useState(false); // vrai une fois les onglets rouverts : on peut sauver
  const [glisse, setGlisse] = useState<string | null>(null); // onglet en train d'être déplacé
  const nav = useRef<HTMLElement>(null);

  useEffect(
    () =>
      void api.lireReglages().then((r) => {
        setAssistant(!r.assistantFini);
        setOnglets(r.onglets);
      }),
    [],
  );

  // Au lancement : on rouvre les projets du dernier lancement, dans le même ordre.
  useEffect(() => {
    if (assistant !== false || !onglets || restaure) return;
    let annule = false;
    void (async () => {
      const liste: Projet[] = [];
      for (const chemin of onglets.ouverts) {
        try {
          liste.push(await api.ouvrirProjet(chemin));
        } catch {
          // dossier supprimé ou déplacé : on l'oublie
        }
      }
      if (annule) return;
      setOuverts((l) => [...liste, ...l.filter((p) => !liste.some((x) => x.chemin === p.chemin))]);
      setAffiche((a) => a ?? (liste.some((p) => p.chemin === onglets.affiche) ? onglets.affiche : null));
      setRestaure(true);
    })();
    return () => {
      annule = true;
    };
  }, [assistant, onglets, restaure]);

  // Les onglets sont sauvés à chaque changement (ordre, ouverture, fermeture, projet affiché).
  useEffect(() => {
    if (!restaure) return;
    void api.ecrireReglages({ onglets: { ouverts: ouverts.map((p) => p.chemin), affiche } });
  }, [restaure, ouverts, affiche]);

  // Onglets qui défilent (fenêtre étroite) : l'onglet affiché reste visible.
  useEffect(() => {
    nav.current?.querySelector('.onglet-titre.actif')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [affiche, pageGlobale, ouverts.length]);

  /** Glisser un onglet pour le déplacer : il change de place dès que le pointeur passe le milieu d'un voisin. */
  function glisser(chemin: string, e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.fermer-projet')) return;
    const departX = e.clientX;
    let actif = false;
    const bouger = (ev: PointerEvent) => {
      if (!actif) {
        if (Math.abs(ev.clientX - departX) < 5) return;
        actif = true;
        setGlisse(chemin);
        setAffiche(chemin);
      }
      const autres = [...(nav.current?.querySelectorAll<HTMLElement>('.onglet-projet') ?? [])].filter((o) => o.dataset.chemin !== chemin);
      const place = autres.filter((o) => {
        const r = o.getBoundingClientRect();
        return r.left + r.width / 2 < ev.clientX;
      }).length;
      setOuverts((l) => {
        const i = l.findIndex((p) => p.chemin === chemin);
        if (i < 0 || i === place) return l;
        const reste = l.filter((p) => p.chemin !== chemin);
        return [...reste.slice(0, place), l[i], ...reste.slice(place)];
      });
    };
    const lacher = () => {
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      window.removeEventListener('pointercancel', lacher);
      if (actif) setGlisse(null);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    window.addEventListener('pointercancel', lacher);
  }

  const projetAffiche = ouverts.find((p) => p.chemin === affiche) ?? null;
  useEffect(() => void api.titreFenetre(projetAffiche?.nom ?? null), [projetAffiche?.nom]);

  // Menu Ctrl+K ouvert depuis un bouton (événement `lupo:palette`).
  useEffect(() => {
    const f = (e: Event) => setPalette({ mode: (e as CustomEvent<'fichiers' | 'textes' | undefined>).detail });
    window.addEventListener('lupo:palette', f);
    return () => window.removeEventListener('lupo:palette', f);
  }, []);

  // Clic sur une notification d'agent : on affiche son projet (Espace passe sur la section Agents).
  useEffect(() => {
    const f = (e: Event) => {
      const projet = (e as CustomEvent<{ projet: string }>).detail?.projet;
      if (projet && etatRef.current.ouverts.some((p) => p.chemin === projet)) {
        setReglages(false);
        setAffiche(projet);
      }
    };
    window.addEventListener('lupo:agent', f);
    return () => window.removeEventListener('lupo:agent', f);
  }, []);

  // Raccourcis valables partout. En phase de capture : passent avant l'éditeur (Ctrl+K est une touche de Monaco).
  const etatRef = useRef({ ouverts, affiche });
  etatRef.current = { ouverts, affiche };
  useEffect(() => {
    if (assistant !== false) return;
    const touche = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const dansEditeur = !!(e.target as HTMLElement | null)?.closest?.('.monaco-editor');
      const { ouverts: l, affiche: a } = etatRef.current;
      const aller = (chemin: string | null) => setAffiche(chemin);
      let fait = true;
      if (k === 'k' && !e.shiftKey) setPalette((p) => (p ? null : {}));
      else if (k === 'p' && !e.shiftKey) setPalette({ mode: 'fichiers' });
      else if (k === ',') setReglages((r) => (r ? false : 'apparence'));
      else if ((k === '/' || e.code === 'Slash') && !dansEditeur)
        setRaccourcis(true); // dans l'éditeur, Ctrl+/ commente la ligne
      else if (k === 'tab') {
        const tous = [null, ...l.map((p) => p.chemin)];
        const i = tous.indexOf(a);
        aller(tous[(i + (e.shiftKey ? -1 : 1) + tous.length) % tous.length]);
      } else if (/^[0-9]$/.test(e.key) && !e.shiftKey) {
        const n = Number(e.key);
        if (n === 0) aller(null);
        else if (l[n - 1]) aller(l[n - 1].chemin);
      } else if (k === 'n' && !e.shiftKey && !dansEditeur) setCreation(true);
      else fait = false;
      if (fait) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [assistant]);

  // Commandes de l'App dans le menu Ctrl+K.
  useCommandes('app', assistant === false, () => {
    const l: Commande[] = [
      { id: 'reglages', titre: t('Ouvrir les réglages'), groupe: t('Lupo'), raccourci: 'Ctrl+,', action: () => setReglages('apparence') },
      ...(
        [
          ['apparence', 'Apparence et confort', 'thème langue taille zoom notifications son'],
          ['espace', 'Espace de travail', 'éditeur police terminal disposition raccourcis'],
          ['dictee', 'Dictée vocale', 'micro voix whisper'],
          ['agents', 'Connexion et agents', 'claude node autorisations conversations'],
          ['consignes', 'Consignes et mémoire', 'mémoire consignes textes'],
          ['outils', 'Outils et skills', 'mcp outils skills'],
          ['services', 'Clés et génération', 'clés meshy elevenlabs openai gemini'],
          ['roblox', 'Roblox', 'studio groupe'],
          ['programmes', 'Programmes', 'blender agents'],
          ['stockage', 'Stockage', 'dossier'],
        ] as const
      ).map(([page, nom, mots]) => ({
        id: `reglages-${page}`,
        titre: `${t('Réglages')} : ${t(nom)}`,
        groupe: t('Réglages'),
        mots,
        action: () => setReglages(page),
      })),
      { id: 'documentation', titre: t('Documentation'), groupe: t('Lupo'), mots: 'aide docs guide help', action: () => setDocumentation(true) },
      { id: 'raccourcis', titre: t('Raccourcis clavier'), groupe: t('Lupo'), raccourci: 'Ctrl+/', action: () => setRaccourcis(true) },
      {
        id: 'barre-titre',
        titre: t('Personnaliser la barre du haut'),
        groupe: t('Lupo'),
        mots: 'boutons ranger masquer barre outils',
        action: () => personnaliserBarre('titre'),
      },
      { id: 'accueil', titre: t('Aller à l’accueil'), groupe: t('Lupo'), raccourci: 'Ctrl+0', action: () => (setAffiche(null), setRadar(false)) },
      {
        id: 'radar',
        titre: t('Ouvrir le radar Roblox'),
        groupe: t('Lupo'),
        mots: 'tendances niches jeux marché trending',
        action: () => (setAffiche(null), setRadar(true)),
      },
      {
        id: 'inspirations',
        titre: t('Ouvrir les Inspirations'),
        groupe: t('Lupo'),
        mots: 'exemples captures interfaces modèles boutique menu inspiration',
        action: () => (setAffiche(null), setPageGlobale('inspirations')),
      },
      { id: 'nouveau', titre: t('Nouveau projet…'), groupe: t('Lupo'), raccourci: 'Ctrl+N', action: () => setCreation(true) },
      {
        id: 'dossier',
        titre: t('Ouvrir un dossier…'),
        groupe: t('Lupo'),
        action: () => void api.ajouterProjetExistant().then((p) => p && void ouvrir(p.chemin)),
      },
      { id: 'journal', titre: t('Ouvrir le journal d’erreurs'), groupe: t('Lupo'), action: () => (setErreurNeuve(false), setJournal(true)) },
      {
        id: 'langue',
        titre: prefs.langue === 'fr' ? 'Switch to English' : 'Passer en français',
        groupe: t('Lupo'),
        mots: 'langue language anglais english',
        action: () => void changerPrefs({ langue: prefs.langue === 'fr' ? 'en' : 'fr' }),
      },
      ...THEMES.map((th) => ({
        id: `theme-${th.id}`,
        titre: t('Thème : {nom}', { nom: t(th.nom) }),
        groupe: t('Thème'),
        mots: 'couleurs theme',
        action: () => void changerPrefs({ theme: th.id }),
      })),
      ...ouverts.map((p, i) => ({
        id: `onglet-${p.chemin}`,
        titre: t('Aller au projet {nom}', { nom: p.nom }),
        groupe: t('Projets ouverts'),
        raccourci: i < 9 ? `Ctrl+${i + 1}` : undefined,
        action: () => setAffiche(p.chemin),
      })),
    ];
    if (projetAffiche)
      l.push({
        id: 'fermer-projet',
        titre: t('Fermer le projet {nom}', { nom: projetAffiche.nom }),
        groupe: t('Projet'),
        action: () => void fermer(projetAffiche),
      });
    return l;
  });

  ouvrirRef.current = ouvrir;
  async function ouvrir(chemin: string) {
    if (ouverts.some((p) => p.chemin === chemin)) return setAffiche(chemin);
    try {
      const p = await api.ouvrirProjet(chemin);
      setOuverts((l) => (l.some((x) => x.chemin === p.chemin) ? l : [...l, p]));
      setAffiche(p.chemin);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  async function fermer(p: Projet) {
    const auTravail = magasinDe(p.chemin).agents.some((a) => a.enCours);
    if (
      auTravail &&
      !confirm(
        t('Des agents travaillent encore dans « {nom} ».\nFermer le projet coupe leur réponse (tu pourras la reprendre en rouvrant le projet). Continuer ?', {
          nom: p.nom,
        }),
      )
    )
      return;
    const fichiers = nonEnregistresDe(p.chemin);
    if (fichiers.length) {
      setAffiche(p.chemin); // on montre le projet concerné derrière la fenêtre
      setAFermer({ projet: p, fichiers });
      return;
    }
    await fermerVraiment(p);
  }

  async function fermerVraiment(p: Projet) {
    const i = ouverts.findIndex((x) => x.chemin === p.chemin);
    const reste = ouverts.filter((x) => x.chemin !== p.chemin);
    setOuverts(reste);
    if (affiche === p.chemin) setAffiche((reste[i - 1] ?? reste[i])?.chemin ?? null);
    oublierMagasin(p.chemin);
    // Les fichiers de ce projet ouverts dans l'éditeur sont oubliés.
    const base = p.chemin.toLowerCase() + '\\';
    for (const m of monaco.editor.getModels()) if (m.uri.fsPath.toLowerCase().startsWith(base)) m.dispose();
    try {
      await api.fermerProjet(p.chemin);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  async function toutFermer() {
    for (const p of ouverts) {
      oublierMagasin(p.chemin);
      await api.fermerProjet(p.chemin).catch(() => undefined);
    }
    setOuverts([]);
    setAffiche(null);
  }

  // Boutons de la barre du haut (à droite, avant les Réglages qui restent toujours là) : BarrePerso.
  const elementsTitre: Record<string, ElementBarre> = {
    rechercher: {
      libelle: t('Rechercher…'),
      icone: <ILoupe width={14} height={14} />,
      rendu: () => (
        <button className="bouton-palette sans-drag" title={t('Menu des commandes (Ctrl+K)')} onClick={() => setPalette({})}>
          <ILoupe width={14} height={14} />
          <span className="libelle-barre">{t('Rechercher…')}</span>
          <kbd>Ctrl K</kbd>
        </button>
      ),
    },
    documentation: {
      libelle: t('Documentation'),
      icone: <ILivre width={14} height={14} />,
      rendu: () => (
        <button className="bouton-doc sans-drag" title={t('Documentation')} onClick={() => setDocumentation(true)}>
          <ILivre width={15} height={15} />
          <span className="libelle-barre">{t('Documentation')}</span>
        </button>
      ),
    },
    journal: {
      libelle: t('Journal d’erreurs'),
      icone: <IAlerte width={14} height={14} />,
      rendu: () => (
        <button
          className={`bouton-icone sans-drag bouton-journal${erreurNeuve ? ' neuve' : ''}`}
          title={erreurNeuve ? t('Une erreur est arrivée : ouvrir le journal') : t('Journal d’erreurs')}
          onClick={() => {
            setErreurNeuve(false);
            setJournal(true);
          }}
        >
          <IAlerte />
        </button>
      ),
    },
    'nouveau-projet': {
      libelle: t('Nouveau projet'),
      icone: <IPlus width={14} height={14} />,
      rendu: () => (
        <button className="bouton-icone sans-drag" title={t('Nouveau projet (Ctrl+N)')} onClick={() => setCreation(true)}>
          <IPlus width={16} height={16} />
        </button>
      ),
    },
    raccourcis: {
      libelle: t('Raccourcis clavier'),
      icone: <IListe width={14} height={14} />,
      rendu: () => (
        <button className="bouton-icone sans-drag" title={t('Raccourcis clavier (Ctrl+/)')} onClick={() => setRaccourcis(true)}>
          <IListe width={16} height={16} />
        </button>
      ),
    },
  };

  return (
    <div className="app">
      <header className="barre-titre">
        <div className="marque">
          <img className="logo" src={logo} alt="" width={20} height={20} />
          <span>Lupo</span>
        </div>
        {assistant === false && (
          <>
            <nav
              className={`onglets-titre ${glisse ? 'en-glisse' : ''}`}
              ref={nav}
              // Trop d'onglets pour la largeur : la molette les fait défiler de côté.
              onWheel={(e) => {
                if (nav.current && !e.shiftKey) nav.current.scrollLeft += e.deltaY;
              }}
            >
              <button
                className={`onglet-titre ${affiche || pageGlobale !== 'accueil' ? '' : 'actif'}`}
                title={t('Accueil')}
                onClick={() => {
                  setAffiche(null);
                  setRadar(false);
                  setReglages(false);
                }}
              >
                <IAccueil width={15} height={15} /> <span className="libelle-barre">{t('Accueil')}</span>
              </button>
              <button
                className={`onglet-titre ${!affiche && radar ? 'actif' : ''}`}
                title={t('Radar Roblox : les jeux qui montent et les niches à saisir')}
                onClick={() => {
                  setAffiche(null);
                  setRadar(true);
                  setReglages(false);
                }}
              >
                <IRadar width={15} height={15} />
              </button>
              <button
                className={`onglet-titre ${!affiche && pageGlobale === 'inspirations' ? 'actif' : ''}`}
                title={t('Inspirations : tes exemples d’interfaces et de modèles 3D, rangés par genre')}
                onClick={() => {
                  setAffiche(null);
                  setPageGlobale('inspirations');
                  setReglages(false);
                }}
              >
                <IAmpoule width={15} height={15} />
              </button>
              {ouverts.map((p) => (
                <OngletProjet
                  key={p.chemin}
                  projet={p}
                  actif={p.chemin === affiche}
                  glisse={p.chemin === glisse}
                  onAfficher={() => {
                    setAffiche(p.chemin);
                    setReglages(false);
                  }}
                  onFermer={() => void fermer(p)}
                  onGlisser={(e) => glisser(p.chemin, e)}
                />
              ))}
            </nav>
            {/* Hors du <nav> (qui coupe ce qui dépasse) pour que son menu s'affiche en entier. */}
            <MenuOuvrir ouverts={ouverts} onOuvrir={ouvrir} onNouveau={() => setCreation(true)} />
          </>
        )}
        <div className="espace-drag" />
        {assistant === false && <BarrePerso barre="titre" elements={elementsTitre} actif />}
        {assistant === false && (
          <button
            className={`bouton-icone sans-drag ${reglages ? 'allume' : ''}`}
            title={t('Réglages (Ctrl+,)')}
            onClick={() => setReglages((r) => (r ? false : 'apparence'))}
          >
            <IReglages />
          </button>
        )}
      </header>

      {assistant === null ? null : assistant ? (
        <Assistant onFini={() => setAssistant(false)} />
      ) : (
        <>
          {/* Tous les projets ouverts restent montés : on retrouve fichiers, terminaux et agents en revenant. */}
          {ouverts.map((p) => (
            <Espace key={p.chemin} projet={p} visible={p.chemin === affiche} />
          ))}
          {!projetAffiche &&
            (pageGlobale === 'inspirations' ? (
              <Inspirations />
            ) : radar ? (
              <Radar
                onPlan={(projet, texte, dest) => {
                  if (projet) {
                    void ouvrir(projet).then(() => demanderAgent(projet, texte, dest));
                  } else {
                    planRadar.current = { texte, dest };
                    setCreation(true);
                  }
                }}
              />
            ) : (
              <Accueil onOuvrir={ouvrir} />
            ))}
          {!projetAffiche && !radar && <ChargementRadarLancement />}
        </>
      )}

      {creation && (
        <NouveauProjet
          onFermer={() => {
            setCreation(false);
            planRadar.current = null;
          }}
          onCree={(p) => {
            setCreation(false);
            void ouvrir(p.chemin);
            // Projet créé depuis le Radar (« surfer la vague ») : sa demande part à l'agent.
            if (planRadar.current) demanderAgent(p.chemin, planRadar.current.texte, planRadar.current.dest);
            planRadar.current = null;
          }}
        />
      )}
      {palette && <Palette mode={palette.mode} onFermer={() => setPalette(null)} />}
      {raccourcis && <FenetreRaccourcis onFermer={() => setRaccourcis(false)} />}
      {documentation && <Documentation onFermer={() => setDocumentation(false)} />}
      {journal && <Journal onFermer={() => setJournal(false)} />}
      {reglages && (
        <Reglages
          pageDepart={reglages}
          onRaccourcis={() => setRaccourcis(true)}
          onFermer={() => setReglages(false)}
          onRelancerAssistant={() => {
            setReglages(false);
            void toutFermer();
            setAssistant(true);
          }}
        />
      )}
      {aFermer && (
        <FichiersNonEnregistres
          {...aFermer}
          ouverts={ouverts}
          onAnnuler={() => setAFermer(null)}
          onFermer={async (sauver) => {
            const { projet, fichiers } = aFermer;
            if (sauver) {
              try {
                await enregistrer(fichiers, (c, t) => api.ecrireFichier(c, t));
              } catch (e) {
                setErreur(t('Enregistrement impossible : {erreur}', { erreur: messageErreur(e) }));
                return; // on garde la fenêtre ouverte : rien n'est perdu
              }
            }
            setAFermer(null);
            if (projet) await fermerVraiment(projet);
            else {
              toutEnregistrer();
              api.quitter();
            }
          }}
        />
      )}
      {quitter === 'demande' && <AgentsAuTravail ouverts={ouverts} onAnnuler={annulerQuitter} onAttendre={attendreQuitter} onQuitter={quitterMaintenant} />}
      {quitter === 'attente' && (
        <div className="bandeau-quitter" role="status">
          <span className="point-travail" />
          {t('Lupo se fermera dès que les agents auront fini.')}
          <button className="bouton" onClick={annulerQuitter}>
            {t('Ne pas quitter')}
          </button>
        </div>
      )}
      <MiseAJour />
      {erreur && (
        <div className="toast erreur" onClick={() => setErreur(null)}>
          {erreur}
        </div>
      )}
    </div>
  );
}
