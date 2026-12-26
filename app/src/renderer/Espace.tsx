import { useCallback, useEffect, useRef, useState } from 'react';
import { BORNES_DISPOSITION, type Equipe, type PanneauCompagnon, type Projet } from '../shared/api';
import { useDispo } from './disposition';
import { BarrePerso, personnaliserBarre, type ElementBarre } from './BarrePerso';
import { api } from './api';
import { Explorateur } from './Explorateur';
import { Editeur, type Revele } from './Editeur';
import { PanneauTerminaux, type OngletTerminal } from './Terminaux';
import { Bibliotheque } from './Bibliotheque';
import { GrilleAgents, PLACES_VIDES, SEUIL_FOCUS, placer, suivantEnAttente } from './GrilleAgents';
import { Carte } from './Carte';
import { Sons } from './Sons';
import { Images } from './Images';
import { Notes } from './Notes';
import { ProjetContexte, etatDe, magasinDe, useAgents } from './agents';
import { activerVerifTs } from './verifTs';
import {
  IBibli,
  IBoite,
  ICarte,
  ICode,
  IDiffuser,
  IDossier,
  IEtincelle,
  IFleche,
  IFocus,
  IGlobe,
  IGrille,
  IBulle,
  IHistorique,
  IImage,
  ILecture,
  ILoupe,
  IManette,
  INote,
  ISon,
  IStats,
  IPause,
  IPlus,
  IStop,
  ITerminal,
} from './icones';
import { TableauJeu } from './TableauJeu';
import { Statistiques } from './Statistiques';
import { confierDemande, prendreDemande, prendreOuvertureStats } from './demandesAgent';
import { FenetreEquipe, MenuEquipes, equipeDesAgents, equipeVide } from './Equipes';
import { JeuRoblox } from './JeuRoblox';
import { Versions } from './Versions';
import { VoyantStudio } from './VoyantStudio';
import { JaugesUsage } from './JaugesUsage';
import { BoutonSynchro } from './BoutonSynchro';
import { Assets, aValider, useAssetsProjet } from './Assets';
import { ouvrirPalette, useCommandes, useFournisseurFichiers } from './commandes';
import { t, tn, langueActuelle } from './i18n';

type Section = 'jeu' | 'stats' | 'agents' | 'assets' | 'sons' | 'images' | 'carte';

/** Poignée de redimensionnement : renvoie le déplacement en pixels pendant le glisser, puis `onFin` au relâchement. */
function Separateur({ sens, onDelta, onFin }: { sens: 'v' | 'h'; onDelta: (d: number) => void; onFin?: () => void }) {
  return (
    <div
      className={`separateur ${sens}`}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // pointeur déjà relâché : le glisser se termine au prochain pointerup
        }
        let dernier = sens === 'v' ? e.clientX : e.clientY;
        const bouger = (ev: PointerEvent) => {
          const pos = sens === 'v' ? ev.clientX : ev.clientY;
          onDelta(pos - dernier);
          dernier = pos;
        };
        const fin = () => {
          el.removeEventListener('pointermove', bouger);
          el.removeEventListener('pointerup', fin);
          el.removeEventListener('pointercancel', fin);
          onFin?.();
        };
        el.addEventListener('pointermove', bouger);
        el.addEventListener('pointerup', fin);
        el.addEventListener('pointercancel', fin);
      }}
    />
  );
}

const borner = (v: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, v));

/**
 * Espace d'un projet ouvert. Tous les projets ouverts restent montés (cachés quand `visible` est faux) :
 * fichiers, terminaux et conversations sont conservés quand on change d'onglet.
 */
export function Espace({ projet, visible }: { projet: Projet; visible: boolean }) {
  const magasin = magasinDe(projet.chemin);
  const { agents, actif: agentActif, pause, diffusion } = useAgents(projet.chemin);
  const [section, setSection] = useState<Section>('agents');
  // Disposition (tailles, panneaux ouverts) : gardée d'un lancement à l'autre, commune à tous les projets.
  // Les clics de l'utilisateur l'enregistrent ; une ouverture automatique (fichier montré par un agent…) non.
  const [compagnon, , enregistrerCompagnon] = useDispo('compagnon');
  // Panneau « Fichiers » (arbre + éditeur + aperçus) : s'ouvre à côté de n'importe quelle section.
  const [fichiersOuverts, setFichiersOuverts, enregistrerFichiers] = useDispo('fichiers');
  const [explorateur, , enregistrerExplorateur] = useDispo('arbre');
  const [largLateral, setLargLateral, finLateral] = useDispo('largArbre');
  const [largFichiers, setLargFichiers, finFichiers] = useDispo('largFichiers');
  const [largCompagnon, setLargCompagnon, finCompagnon] = useDispo('largCompagnon');
  const [hautTerm, setHautTerm, finTerm] = useDispo('hautTerminal');
  // Section Agents : grille ou mode Focus, chats en grand, chat agrandi.
  const [affichage, , enregistrerAffichage] = useDispo('affichageAgents');
  const [agrandi, setAgrandi] = useState(false);
  const [placesGardees, setPlaces] = useState(PLACES_VIDES);
  const places = placer(
    placesGardees,
    agents.map((a) => a.id),
    agentActif,
  );
  if (places !== placesGardees) setPlaces(places);
  const basculerAffichage = () => {
    setAgrandi(false);
    enregistrerAffichage(affichage === 'focus' ? 'grille' : 'focus');
  };
  const basculerAgrandi = () => {
    setSection('agents');
    if (agents.length > 1) setAgrandi(section !== 'agents' || !agrandi);
  };
  const allerAuSuivant = () => {
    const a = suivantEnAttente(agents, agentActif);
    if (!a) return;
    magasin.activer(a.id);
    setSection('agents');
  };
  // L'arbre laisse toujours au moins 240 px à l'éditeur dans le panneau Fichiers.
  const maxArbre = Math.max(BORNES_DISPOSITION.largArbre[0], Math.min(BORNES_DISPOSITION.largArbre[1], largFichiers - 240));
  const largArbreAffichee = Math.min(largLateral, maxArbre);
  const basculerFichiers = () => enregistrerFichiers(!fichiersOuverts);
  const basculerArbre = () => {
    enregistrerFichiers(true);
    enregistrerExplorateur(!(fichiersOuverts && explorateur));
  };
  const basculerCompagnon = (c: PanneauCompagnon) => enregistrerCompagnon(compagnon === c ? null : c);

  const [onglets, setOnglets] = useState<string[]>([]);
  const [actif, setActif] = useState<string | null>(null);

  const [terminaux, setTerminaux] = useState<OngletTerminal[]>([]);
  const [termActif, setTermActif] = useState<string | null>(null);
  const [termOuvert, setTermOuvert] = useState(false);
  const compteur = useRef(1);
  const [toast, setToast] = useState<string | null>(null);

  // Projet visible : l'éditeur vérifie son TypeScript (types @rbxts du projet).
  useEffect(() => {
    if (visible) activerVerifTs(projet.chemin);
  }, [visible, projet.chemin]);

  // Projet ouvert : modèle par défaut et mode de connexion des agents.
  useEffect(() => {
    void api.lireReglages().then((r) => magasin.configurer(r.modele, r.auth === 'cle'));
  }, [magasin]);

  const [revele, setRevele] = useState<Revele | null>(null);

  const ouvrirFichier = useCallback((chemin: string, ligne?: number) => {
    setFichiersOuverts(true);
    setOnglets((o) => (o.includes(chemin) ? o : [...o, chemin]));
    setActif(chemin);
    if (ligne) setRevele({ chemin, ligne, n: Date.now() });
  }, []);

  // Onglet Assets : badge « à valider » + « Voir dans Assets » depuis la carte du chat.
  const assetsProjet = useAssetsProjet(projet.chemin);
  const nbAValider = assetsProjet?.filter(aValider).length ?? 0;
  const [assetDemande, setAssetDemande] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ projet: string; id: string }>).detail;
      if (d?.projet !== projet.chemin) return;
      setSection('assets');
      setAssetDemande({ id: d.id, n: Date.now() });
    };
    window.addEventListener('lupo:asset', f);
    return () => window.removeEventListener('lupo:asset', f);
  }, [projet.chemin]);
  // La demande ne sert qu'une fois : sinon, à chaque retour dans Assets, la page de cet asset se rouvrait au lieu de la liste.
  useEffect(() => {
    if (section !== 'assets') setAssetDemande(null);
  }, [section]);

  // Demande venue d'ailleurs (Radar → « Faire un plan pour surfer la vague ») : un agent libre la reçoit, section Agents.
  useEffect(() => {
    const prendre = () => {
      const demande = prendreDemande(projet.chemin);
      if (!demande) return;
      const m = magasinDe(projet.chemin);
      void m.pret.then(() => {
        confierDemande(projet.chemin, demande.texte, demande.dest);
        setSection('agents');
      });
    };
    prendre();
    const f = (e: Event) => (e as CustomEvent<{ projet: string }>).detail?.projet === projet.chemin && prendre();
    window.addEventListener('lupo:demande', f);
    return () => window.removeEventListener('lupo:demande', f);
  }, [projet.chemin]);

  // Clic sur une notification de baisse des statistiques : section Statistiques.
  useEffect(() => {
    if (prendreOuvertureStats(projet.chemin)) setSection('stats');
    const f = (e: Event) => (e as CustomEvent<{ projet: string }>).detail?.projet === projet.chemin && prendreOuvertureStats(projet.chemin) && setSection('stats');
    window.addEventListener('lupo:stats', f);
    return () => window.removeEventListener('lupo:stats', f);
  }, [projet.chemin]);

  // Clic sur une notification d'agent de ce projet : section Agents (l'agent est déjà choisi par le magasin).
  useEffect(() => {
    const f = (e: Event) => (e as CustomEvent<{ projet: string }>).detail?.projet === projet.chemin && setSection('agents');
    window.addEventListener('lupo:agent', f);
    return () => window.removeEventListener('lupo:agent', f);
  }, [projet.chemin]);

  // « Essayer en grand » (onglet Assets) : le fichier s'ouvre dans un onglet du centre.
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ projet: string; chemin: string }>).detail;
      if (d?.projet === projet.chemin) ouvrirFichier(d.chemin);
    };
    window.addEventListener('lupo:ouvrir-fichier', f);
    return () => window.removeEventListener('lupo:ouvrir-fichier', f);
  }, [ouvrirFichier, projet.chemin]);

  // Un agent montre un modèle 3D (outil montrer_modele) : l'aperçu s'ouvre dans un onglet.
  useEffect(() => api.surMontrerModele((p, chemin) => p === projet.chemin && ouvrirFichier(chemin)), [ouvrirFichier, projet.chemin]);

  function fermerOnglet(chemin: string) {
    const reste = onglets.filter((x) => x !== chemin);
    setOnglets(reste);
    if (actif === chemin) setActif(reste[reste.length - 1] ?? null);
    // Dernier onglet fermé et pas d'arbre affiché : le panneau vide se referme tout seul.
    if (!reste.length && !explorateur) enregistrerFichiers(false);
  }

  const ouvrirTerminal = useCallback(
    (t: Omit<OngletTerminal, 'id'> & { id?: string }) => {
      // Identifiant unique pour tous les projets ouverts (préfixé par le chemin du projet).
      const id = `${projet.chemin}|${t.id ?? `term-${compteur.current++}`}`;
      setTermOuvert(true);
      setTerminaux((liste) => (liste.some((x) => x.id === id) ? liste : [...liste, { ...t, id }]));
      setTermActif(id);
    },
    [projet.chemin],
  );

  const nouveauPowerShell = useCallback(() => ouvrirTerminal({ titre: `PowerShell ${compteur.current}` }), [ouvrirTerminal]);
  const basculerTerminal = () => (terminaux.length ? setTermOuvert((v) => !v) : nouveauPowerShell());

  function fermerTerminal(id: string) {
    api.fermerTerminal(id);
    setTerminaux((liste) => {
      const reste = liste.filter((x) => x.id !== id);
      if (termActif === id) setTermActif(reste[reste.length - 1]?.id ?? null);
      if (!reste.length) setTermOuvert(false);
      return reste;
    });
  }

  const [menuAgents, setMenuAgents] = useState(false);
  const menuAgentsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuAgents) return;
    const hors = (e: MouseEvent) => {
      if (!menuAgentsRef.current?.contains(e.target as Node)) setMenuAgents(false);
    };
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAgents(false);
    window.addEventListener('mousedown', hors);
    window.addEventListener('keydown', echap);
    return () => {
      window.removeEventListener('mousedown', hors);
      window.removeEventListener('keydown', echap);
    };
  }, [menuAgents]);

  function ajouterAgent() {
    magasin.ajouter();
    setSection('agents');
  }

  // Menu ouvert : les équipes enregistrées.
  const [equipes, setEquipes] = useState<Equipe[] | null>(null);
  useEffect(() => {
    if (!menuAgents) return;
    let vivant = true;
    void api
      .lireReglages()
      .then((r) => vivant && setEquipes(r.equipes))
      .catch(() => {});
    return () => {
      vivant = false;
    };
  }, [menuAgents]);

  // Équipe en cours de création / modification (fenêtre).
  const [edition, setEdition] = useState<{ equipe: Equipe; existe: boolean } | null>(null);
  async function enregistrerEquipes(liste: Equipe[]) {
    const r = await api.ecrireReglages({ equipes: liste });
    setEquipes(r.equipes);
  }
  function editerEquipe(equipe: Equipe | null, existe = false) {
    setMenuAgents(false);
    setEdition({ equipe: equipe ?? equipeVide(), existe });
  }

  function lancerEquipe(e: Equipe) {
    setMenuAgents(false);
    magasin.lancerEquipe(e);
    setSection('agents');
    setToast(t('Équipe « {nom} » lancée : {agents}.', { nom: e.nom, agents: tn(e.membres.length, '{n} agent', '{n} agents') }));
  }

  function mettreEnPause() {
    const n = magasin.mettreEnPause();
    if (n) setToast(n > 1 ? t('{n} agents mis en pause.', { n }) : t('Agent mis en pause.'));
  }

  // Raccourcis : Ctrl+` (terminal), Ctrl+B (panneau Fichiers) — seulement pour le projet affiché
  useEffect(() => {
    if (!visible) return;
    const touche = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey) return;
      if (e.key === '`' || e.key === 'ù') {
        e.preventDefault();
        if (!terminaux.length) nouveauPowerShell();
        else setTermOuvert((v) => !v);
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        enregistrerFichiers(!fichiersOuverts);
      }
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [visible, terminaux.length, nouveauPowerShell, fichiersOuverts, enregistrerFichiers]);

  // Raccourcis du projet affiché : Ctrl+Maj+A (agent), Ctrl+Maj+G / J (sections), Ctrl+Maj+E (suivant qui attend), Ctrl+Maj+F (agrandir).
  useEffect(() => {
    if (!visible) return;
    const touche = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a') ajouterAgent();
      else if (k === 'g') setSection('agents');
      else if (k === 'j') setSection('jeu');
      else if (k === 'e') allerAuSuivant();
      else if (k === 'f') basculerAgrandi();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  });

  // Menu Ctrl+K : commandes et fichiers du projet affiché.
  useFournisseurFichiers(visible, projet.chemin, (c) => ouvrirFichier(c));
  useCommandes(`espace:${projet.chemin}`, visible, () => [
    { id: 'section-agents', titre: t('Section Agents'), groupe: projet.nom, raccourci: 'Ctrl+Maj+G', action: () => setSection('agents') },
    { id: 'section-jeu', titre: t('Section Jeu (tableau de bord)'), groupe: projet.nom, raccourci: 'Ctrl+Maj+J', action: () => setSection('jeu') },
    {
      id: 'section-stats',
      titre: t('Section Statistiques'),
      groupe: projet.nom,
      mots: 'analytics rétention joueurs chiffres diagnostic',
      action: () => setSection('stats'),
    },
    { id: 'section-assets', titre: t('Section Assets'), groupe: projet.nom, action: () => setSection('assets') },
    { id: 'section-images', titre: t('Section Images'), groupe: projet.nom, mots: 'éditeur image photoshop icône miniature dessin', action: () => setSection('images') },
    { id: 'section-sons', titre: t('Section Sons'), groupe: projet.nom, mots: 'effets sonores bruitages audio', action: () => setSection('sons') },
    { id: 'section-carte', titre: t('Section Carte'), groupe: projet.nom, action: () => setSection('carte') },
    { id: 'notes', titre: t('Panneau Notes'), groupe: projet.nom, action: () => enregistrerCompagnon('notes') },
    { id: 'bibli', titre: t('Panneau Bibliothèque'), groupe: projet.nom, action: () => enregistrerCompagnon('bibli') },
    { id: 'versions', titre: t('Panneau Versions'), groupe: projet.nom, action: () => enregistrerCompagnon('versions') },
    { id: 'roblox', titre: t('Panneau Roblox'), groupe: projet.nom, action: () => enregistrerCompagnon('roblox') },
    { id: 'agent', titre: t('Ajouter un agent Claude'), groupe: projet.nom, raccourci: 'Ctrl+Maj+A', action: () => ajouterAgent() },
    { id: 'suivant', titre: t('Aller à l’agent suivant qui t’attend'), groupe: projet.nom, raccourci: 'Ctrl+Maj+E', action: allerAuSuivant },
    { id: 'agrandir', titre: t('Agrandir / réduire le chat actif'), groupe: projet.nom, raccourci: 'Ctrl+Maj+F', action: basculerAgrandi },
    {
      id: 'affichage-agents',
      titre: affichage === 'focus' ? t('Chats : passer en grille') : t('Chats : passer en mode Focus'),
      groupe: projet.nom,
      mots: 'focus grille agents disposition',
      action: basculerAffichage,
    },
    { id: 'terminal', titre: t('Nouveau terminal PowerShell'), groupe: projet.nom, action: nouveauPowerShell },
    { id: 'fichiers', titre: t('Afficher / cacher les fichiers'), groupe: projet.nom, raccourci: 'Ctrl+B', action: basculerFichiers },
    { id: 'arbre', titre: t('Afficher / cacher l’arbre des fichiers'), groupe: projet.nom, action: basculerArbre },
    {
      id: 'barre-projet',
      titre: t('Personnaliser la barre du projet'),
      groupe: t('Lupo'),
      mots: 'boutons ranger masquer barre outils',
      action: () => personnaliserBarre('projet'),
    },
    { id: 'pause', titre: t('Mettre en pause tous les agents'), groupe: projet.nom, action: mettreEnPause },
    { id: 'stop', titre: t('Arrêter tous les agents'), groupe: projet.nom, action: () => magasin.toutArreter() },
  ]);

  const auTravail = agents.some((a) => a.enCours);
  const enAttente = agents.filter((a) => etatDe(a) === 'attente').length;

  const panneauCompagnon = compagnon && (
    <>
      <Separateur sens="v" onDelta={(d) => setLargCompagnon((l) => borner(l - d, BORNES_DISPOSITION.largCompagnon))} onFin={() => finCompagnon()} />
      <aside className="zone-compagnon" style={{ width: largCompagnon }}>
        {compagnon === 'bibli' && <Bibliotheque projet={projet} onMessage={setToast} />}
        {compagnon === 'notes' && <Notes projet={projet} onOuvrirFichier={ouvrirFichier} onMessage={setToast} />}
        {compagnon === 'versions' && <Versions projet={projet} onMessage={setToast} />}
        {compagnon === 'roblox' && <JeuRoblox projet={projet} onAller={() => setSection('agents')} />}
      </aside>
    </>
  );

  // Boutons de la barre du projet (ordre, place et boutons masqués choisis par l'utilisateur : BarrePerso).
  const ic = (I: (p: React.SVGProps<SVGSVGElement>) => React.ReactNode) => <I width={16} height={16} />;
  const section_ = (id: Section, I: Parameters<typeof ic>[0], libelle: string, title?: string, badge?: React.ReactNode) => ({
    libelle,
    icone: ic(I),
    rendu: () => (
      <button className={`onglet-section ${section === id ? 'actif' : ''}`} onClick={() => setSection(id)} title={title ?? libelle}>
        {ic(I)} <span className="libelle-onglet">{libelle}</span>
        {badge}
      </button>
    ),
  });
  const compagnon_ = (id: PanneauCompagnon, I: Parameters<typeof ic>[0], libelle: string) => ({
    libelle,
    icone: ic(I),
    rendu: () => (
      <button className={`onglet-compagnon ${compagnon === id ? 'actif' : ''}`} onClick={() => basculerCompagnon(id)} title={libelle}>
        {ic(I)} <span className="libelle-onglet">{libelle}</span>
      </button>
    ),
  });
  const elementsBarre: Record<string, ElementBarre> = {
    agents: section_(
      'agents',
      IGrille,
      t('Agents'),
      undefined,
      <span className={`badge ${enAttente ? 'attente' : auTravail ? 'travail' : ''}`}>{agents.length}</span>,
    ),
    jeu: section_('jeu', IManette, t('Jeu'), t('Tableau de bord du jeu : Studio, tests, map, agents, assets, versions')),
    stats: section_('stats', IStats, t('Statistiques'), t('Chiffres du jeu publié : joueurs, retour des joueurs, durée des parties, problème à corriger')),
    assets: section_(
      'assets',
      IBoite,
      'Assets',
      t('Assets du jeu : états, révisions, validation avant Roblox'),
      nbAValider > 0 && (
        <span className="badge attente" title={t('{n} à valider', { n: nbAValider })}>
          {nbAValider}
        </span>
      ),
    ),
    sons: section_('sons', ISon, t('Sons'), t('Effets sonores du jeu : écouter, régler, ajouter')),
    images: section_('images', IImage, t('Images'), t('Éditeur d’images : icônes, miniatures, textures, interface')),
    carte: section_('carte', ICarte, t('Carte')),
    fichiers: {
      libelle: t('Fichiers'),
      icone: ic(ICode),
      rendu: () => (
        <button
          className={`onglet-compagnon ${fichiersOuverts ? 'actif' : ''}`}
          onClick={basculerFichiers}
          title={t('Fichiers du projet, éditeur et aperçus (Ctrl+B)')}
        >
          {ic(ICode)} <span className="libelle-onglet">{t('Fichiers')}</span>
          {onglets.length > 0 && !fichiersOuverts && <span className="badge">{onglets.length}</span>}
        </button>
      ),
    },
    notes: compagnon_('notes', INote, t('Notes')),
    bibli: compagnon_('bibli', IBibli, t('Bibliothèque')),
    versions: compagnon_('versions', IHistorique, t('Versions')),
    roblox: compagnon_('roblox', IGlobe, 'Roblox'),
    trait: { libelle: t('Séparateur'), icone: <span className="trait" />, rendu: () => <span className="trait" /> },
    suivant: {
      libelle: t('Suivant qui t’attend'),
      icone: <IFleche width={13} height={13} style={{ transform: 'rotate(90deg)' }} />,
      rendu: () =>
        agents.length > 1 &&
        enAttente > 0 && (
          <button className="bouton-pilule suivant" onClick={allerAuSuivant} title={t('Aller à l’agent suivant qui t’attend (Ctrl+Maj+E)')}>
            {tn(enAttente, '{n} t’attend', '{n} t’attendent')} <IFleche width={13} height={13} style={{ transform: 'rotate(90deg)' }} />
          </button>
        ),
    },
    affichage: {
      libelle: t('Focus / Grille'),
      icone: ic(IFocus),
      rendu: () =>
        section === 'agents' &&
        agents.length >= SEUIL_FOCUS && (
          <button
            className="onglet-compagnon"
            onClick={basculerAffichage}
            title={affichage === 'focus' ? t('Mode Focus. Cliquer pour voir tous les chats en grille') : t('Grille. Cliquer pour le mode Focus : grands chats et petites cartes')}
          >
            {affichage === 'focus' ? ic(IFocus) : ic(IGrille)}
          </button>
        ),
    },
    'ajout-agent': {
      libelle: t('Ajouter un agent'),
      icone: <IEtincelle width={15} height={15} />,
      rendu: () => (
        <div className="menu-agents-ancre" ref={menuAgentsRef}>
          <button className="bouton-agent" onClick={() => setMenuAgents((v) => !v)} title={t('Ajouter un agent')}>
            <IEtincelle width={17} height={17} />
            <span className="plus">
              <IPlus width={9} height={9} strokeWidth={3} />
            </span>
          </button>
          {menuAgents && (
            <div className="menu-agents">
              <div className="menu-agents-titre">{t('Agents (ajout en un clic)')}</div>
              <button
                className="menu-agents-ligne"
                onClick={() => {
                  setMenuAgents(false);
                  ajouterAgent();
                }}
              >
                <ITerminal width={14} height={14} />
                <span>{t('Ajouter {nom}', { nom: 'Claude' })}</span>
              </button>
              <button
                className="menu-agents-ligne ia-chatgpt"
                title={t('Conseiller : game design, équilibrage, interfaces. Il lit le projet, sans modifier le jeu.')}
                onClick={() => {
                  setMenuAgents(false);
                  magasin.ajouterChatgpt();
                  setSection('agents');
                }}
              >
                <IBulle width={14} height={14} />
                <span>{t('Ajouter {nom}', { nom: 'ChatGPT' })}</span>
              </button>
              <MenuEquipes
                equipes={equipes}
                onLancer={lancerEquipe}
                onPlusieurs={(n) => {
                  setMenuAgents(false);
                  magasin.lancerPlusieurs(n);
                  setSection('agents');
                }}
                onEditer={(e) => editerEquipe(e, true)}
                onNouvelle={() => editerEquipe(null)}
                onDepuisAgents={() => editerEquipe(equipeDesAgents(agents))}
              />
            </div>
          )}
        </div>
      ),
    },
    diffuser: {
      libelle: t('Diffuser'),
      icone: <IDiffuser width={13} height={13} />,
      rendu: () =>
        (agents.length > 1 || diffusion) && (
          <button
            className={`bouton-pilule diffuser ${diffusion ? 'allume' : ''}`}
            onClick={() => magasin.basculerDiffusion()}
            title={
              diffusion
                ? t('Arrêter de diffuser : chaque agent retrouve sa propre saisie')
                : t('Diffuser les frappes : ce que tu tapes s’écrit dans tous les agents, Entrée l’envoie à tous')
            }
          >
            <IDiffuser width={13} height={13} /> {t('Diffuser')}
          </button>
        ),
    },
    pause: {
      libelle: t('Pause'),
      icone: <IPause width={11} height={11} />,
      rendu: () =>
        pause && !auTravail ? (
          <button
            className="bouton-pilule accent"
            onClick={() => magasin.reprendrePause()}
            title={t('Relancer les agents mis en pause, là où ils s’étaient arrêtés')}
          >
            <ILecture width={11} height={11} /> {t('Reprendre')}
          </button>
        ) : (
          <button
            className="bouton-pilule"
            disabled={!auTravail}
            onClick={mettreEnPause}
            title={t('Mettre en pause tous les agents (ils reprendront là où ils se sont arrêtés)')}
          >
            <IPause width={11} height={11} /> {t('Pause')}
          </button>
        ),
    },
    stop: {
      libelle: t('Stop'),
      icone: <IStop width={11} height={11} />,
      rendu: () => (
        <button className="bouton-pilule stop" disabled={!auTravail} onClick={() => magasin.toutArreter()} title={t('Arrêter tous les agents')}>
          <IStop width={11} height={11} /> {t('Stop')}
        </button>
      ),
    },
    terminal: {
      libelle: t('Terminal'),
      icone: ic(ITerminal),
      rendu: () => (
        <button className={`onglet-compagnon ${termOuvert && terminaux.length ? 'actif' : ''}`} onClick={basculerTerminal} title={t('Terminal (Ctrl+`)')}>
          {ic(ITerminal)} <span className="libelle-onglet">{t('Terminal')}</span>
        </button>
      ),
    },
    arbre: {
      libelle: t('Arbre des fichiers'),
      icone: ic(IDossier),
      rendu: () => (
        <button
          className={`onglet-compagnon ${fichiersOuverts && explorateur ? 'actif' : ''}`}
          onClick={basculerArbre}
          title={t('Afficher / cacher l’arbre des fichiers')}
        >
          {ic(IDossier)} <span className="libelle-onglet">{t('Arbre')}</span>
        </button>
      ),
    },
    'fichier-rapide': {
      libelle: t('Ouvrir un fichier'),
      icone: ic(ILoupe),
      rendu: () => (
        <button className="onglet-compagnon" onClick={() => ouvrirPalette('fichiers')} title={t('Ouvrir un fichier du projet (Ctrl+P)')}>
          {ic(ILoupe)} <span className="libelle-onglet">{t('Ouvrir un fichier')}</span>
        </button>
      ),
    },
  };

  return (
    <ProjetContexte.Provider value={projet.chemin}>
      <div className="espace" style={visible ? undefined : { display: 'none' }}>
        <div className="barre-projet">
          <BarrePerso barre="projet" elements={elementsBarre} actif={visible} />
        </div>

        {pause && (
          <div className="bandeau-pause">
            <IPause width={13} height={13} />
            <span>
              {pause.trouvee ? <strong>{t('Session en pause trouvée')}</strong> : <strong>{t('Agents en pause')}</strong>}
              {' · '}
              {pause.agents.map((n) => `#${n}`).join(', ')}
              {pause.trouvee && pause.date && !isNaN(Date.parse(pause.date)) && (
                <span className="attenue">
                  {' '}
                  · {t('mise en pause le')}{' '}
                  {new Date(pause.date).toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </span>
            <span className="pousse" />
            <button className="bouton principal" onClick={() => magasin.reprendrePause()}>
              <ILecture width={11} height={11} /> {pause.agents.length > 1 ? t('Tout reprendre') : t('Reprendre')}
            </button>
            <button className="bouton" onClick={() => magasin.ignorerPause()} title={t('Laisser les agents arrêtés (chacun garde son bouton « Reprendre »)')}>
              {t('Ignorer')}
            </button>
          </div>
        )}

        <div className="corps-colonne">
          <div className="corps">
            {fichiersOuverts && (
              <>
                <div className="zone-fichiers" style={{ width: largFichiers }}>
                  {explorateur && (
                    <>
                      <aside className="lateral" style={{ width: largArbreAffichee }}>
                        <Explorateur racine={projet.chemin} nom={projet.nom} actif={actif} onOuvrir={ouvrirFichier} />
                      </aside>
                      <Separateur
                        sens="v"
                        onDelta={(d) => setLargLateral((l) => borner(Math.min(l, maxArbre) + d, [BORNES_DISPOSITION.largArbre[0], maxArbre]))}
                        onFin={() => finLateral()}
                      />
                    </>
                  )}
                  <section className="centre">
                    <div className="zone-editeur">
                      <Editeur onglets={onglets} actif={actif} onActif={setActif} onFermer={fermerOnglet} revele={revele} />
                    </div>
                  </section>
                </div>
                <Separateur sens="v" onDelta={(d) => setLargFichiers((l) => borner(l + d, BORNES_DISPOSITION.largFichiers))} onFin={() => finFichiers()} />
              </>
            )}
            {section === 'jeu' && (
              <section className="zone-jeu">
                <TableauJeu
                  projet={projet}
                  rafraichir={compagnon}
                  onAller={(a) => ('section' in a ? setSection(a.section) : enregistrerCompagnon(a.compagnon))}
                />
              </section>
            )}
            {section === 'stats' && (
              <section className="zone-jeu">
                <Statistiques projet={projet} onAller={(a) => ('section' in a ? setSection(a.section) : enregistrerCompagnon(a.compagnon))} />
              </section>
            )}
            {section === 'assets' && (
              <section className="zone-assets">
                <Assets projet={projet} demande={assetDemande} onMessage={setToast} />
              </section>
            )}
            {section === 'sons' && (
              <section className="zone-sons">
                <Sons projet={projet} onOuvrir={ouvrirFichier} onMessage={setToast} onAller={() => setSection('agents')} />
              </section>
            )}
            {section === 'images' && (
              <section className="zone-images">
                <Images projet={projet} onMessage={setToast} />
              </section>
            )}
            {section === 'carte' && (
              <section className="zone-carte">
                <Carte projet={projet} onOuvrir={ouvrirFichier} onMessage={setToast} />
              </section>
            )}
            {section === 'agents' && (
              <GrilleAgents
                projet={projet}
                visible={visible}
                affichage={affichage}
                places={places}
                onPlaces={setPlaces}
                agrandi={agrandi}
                onAgrandir={setAgrandi}
                onOuvrirFichier={ouvrirFichier}
              />
            )}

            {/* Toujours au même endroit de l'arbre : le panneau garde son état quand on change de section. */}
            {panneauCompagnon}
          </div>
          {termOuvert && terminaux.length > 0 && (
            <>
              <Separateur sens="h" onDelta={(d) => setHautTerm((h) => borner(h - d, BORNES_DISPOSITION.hautTerminal))} onFin={() => finTerm()} />
              <div className="zone-terminal" style={{ height: hautTerm }}>
                <PanneauTerminaux
                  projet={projet.chemin}
                  terminaux={terminaux}
                  actif={termActif}
                  onActif={setTermActif}
                  onFermer={fermerTerminal}
                  onNouveau={nouveauPowerShell}
                  onMasquer={() => setTermOuvert(false)}
                  onErreur={(m) => setToast(m)}
                />
              </div>
            </>
          )}
        </div>

        {/* Trois zones : les jauges restent au centre tant que la gauche tient dans sa moitié, sinon elles se poussent (jamais par-dessus). */}
        <footer className="barre-etat">
          <span className="barre-etat-gauche">
            <BoutonSynchro projet={projet} />
            <button onClick={basculerTerminal} title={t('Terminal (Ctrl+`)')}>
              <ITerminal width={13} height={13} /> {t('Terminal')}
            </button>
            <VoyantStudio projet={projet} rafraichir={compagnon} />
          </span>
          <JaugesUsage chatgpt={agents.find((a) => a.id === agentActif)?.fournisseur === 'chatgpt'} />
          <span className="barre-etat-droite">
            <span className="attenue" title={projet.chemin}>
              {projet.chemin}
            </span>
          </span>
        </footer>

        {toast && (
          <div className="toast" onClick={() => setToast(null)} onAnimationEnd={() => setToast(null)}>
            {toast}
          </div>
        )}

        {edition && (
          <FenetreEquipe
            depart={edition.equipe}
            existe={edition.existe}
            onAnnuler={() => setEdition(null)}
            onEnregistrer={async (e) => {
              const liste = (await api.lireReglages()).equipes;
              await enregistrerEquipes(edition.existe ? liste.map((x) => (x.id === e.id ? e : x)) : [...liste, e]);
              setEdition(null);
              setToast(t('Équipe « {nom} » enregistrée (menu ➕).', { nom: e.nom }));
            }}
            onSupprimer={async () => {
              const liste = (await api.lireReglages()).equipes;
              await enregistrerEquipes(liste.filter((x) => x.id !== edition.equipe.id));
              setEdition(null);
            }}
          />
        )}
      </div>
    </ProjetContexte.Provider>
  );
}
