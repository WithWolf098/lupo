import Choix from './Choix';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AlerteRadar,
  CoupDeCoeur,
  CoupsDeCoeurRadar,
  CreateurRadar,
  DetailCreateurRadar,
  DetailRadar,
  DetailThemeRadar,
  EtatRadar,
  FavorisRadar,
  LigneRadar,
  Projet,
  RecapJeuRadar,
  RecapRadar,
  ReglagesAlertesRadar,
  ReponseVideosTheme,
  ThemeTendance,
  VideosTheme,
} from '../shared/api';
import { api, messageErreur } from './api';
import { useChatgptPret } from './Chatgpt';
import type { Destination } from './demandesAgent';
import { Destinations, DestinationsNouveauProjet } from './Destinations';
import { IChevron, ICloche, IEquipe, IEtincelle, IEtoile, IExterne, ILoupe, IPause, ILecture, IPlus, IRetour, ISync, IX } from './icones';
import { langueActuelle, t } from './i18n';
import { ChargementRadar } from './ChargementRadar';
import { aBouge, badgeAlerte, dureeAbsence, fois, prendreOuvertureRadar, texteAlerte, type OuvertureRadar } from './radarAlertes';

/**
 * Radar Roblox : jeux publics relevés toutes les 30 minutes (quand Lupo est ouvert).
 * Vues : niches qui montent, thèmes qui montent (jeux additionnés par mot du titre), studios, plus gros, favoris, tous.
 * Filtres et tris faits ici ; fiche d'un jeu, d'un thème ou d'un studio à droite.
 * Favoris : étoile sur un jeu, un thème ou un studio ; le radar prévient quand ils montent (ou quand un studio sort un jeu).
 */

type VueJeux = 'gros' | 'niches' | 'favoris' | 'tous';
type Vue = VueJeux | 'themes' | 'createurs' | 'recap' | 'coeur';
type Basculer = (type: 'jeu' | 'theme' | 'createur', cle: string, actif: boolean) => void;
type Colonne = 'nom' | 'joueurs' | 'croissance' | 'elan' | 'percer' | 'bots' | 'semblables' | 'age' | 'likes' | 'visites';
type ColTheme = 'nom' | 'jeux' | 'joueurs' | 'c24' | 'c7' | 'elan' | 'jeunes' | 'n1';
type ColCreateur = 'nom' | 'succes' | 'jeux' | 'joueurs' | 'record' | 'nouveaux' | 'dernier';
/** Fiche à droite autre qu'un jeu. */
type Autre = { sorte: 'theme' | 'createur'; cle: string };

interface FiltresThemes {
  texte: string;
  jeuxMin: string;
  joueursMin: string;
  /** Jeux de moins de 30 jours dans le thème : au moins N (0 = peu importe). */
  jeunesMin: number;
  /** Cacher les thèmes portés par un seul jeu (n°1 > 80 % des joueurs). */
  cacherUnSeul: boolean;
  tri: ColTheme;
  sens: 1 | -1;
}
interface FiltresCreateurs {
  texte: string;
  succesMin: number;
  type: 'tous' | 'Group' | 'User';
  /** Seulement ceux qui ont sorti un jeu ces 30 derniers jours. */
  recents: boolean;
  tri: ColCreateur;
  sens: 1 | -1;
}
const DEFAUT_THEMES: FiltresThemes = { texte: '', jeuxMin: '3', joueursMin: '200', jeunesMin: 0, cacherUnSeul: true, tri: 'c7', sens: -1 };
const DEFAUT_CREATEURS: FiltresCreateurs = { texte: '', succesMin: 2, type: 'tous', recents: false, tri: 'succes', sens: -1 };
const SUCCES_JOUEURS = 1000;
const SUCCES_VISITES = 10_000_000;
const estVueJeux = (v: Vue): v is VueJeux => v !== 'themes' && v !== 'createurs' && v !== 'recap' && v !== 'coeur';
/** Même thème quel que soit l'ordre des mots. */
const cleTheme = (mots: string) => mots.split(' ').sort().join(' ');

interface Filtres {
  joueursMin: string;
  joueursMax: string;
  /** Jeux semblables : « moins de » N, « au moins » N, ou peu importe. */
  semblablesSens: 'tous' | 'moins' | 'plus';
  semblablesN: string;
  ageMax: number; // jours, 0 = peu importe
  croissanceMin: number | null; // %
  likesMin: number; // %
  /** Cacher les jeux dont le pic semble artificiel (bots probables, > 60 %). */
  cacherBots: boolean;
  texte: string;
  tri: Colonne;
  sens: 1 | -1;
}

const JOUR = 86_400_000;

const DEFAUTS: Record<VueJeux, Filtres> = {
  gros: {
    joueursMin: '',
    joueursMax: '',
    semblablesSens: 'tous',
    semblablesN: '20',
    ageMax: 0,
    croissanceMin: null,
    likesMin: 0,
    cacherBots: false,
    texte: '',
    tri: 'joueurs',
    sens: -1,
  },
  niches: {
    joueursMin: '200',
    joueursMax: '5000',
    semblablesSens: 'moins',
    semblablesN: '20',
    ageMax: 60,
    croissanceMin: null,
    likesMin: 0,
    cacherBots: true,
    texte: '',
    tri: 'elan',
    sens: -1,
  },
  favoris: {
    joueursMin: '',
    joueursMax: '',
    semblablesSens: 'tous',
    semblablesN: '20',
    ageMax: 0,
    croissanceMin: null,
    likesMin: 0,
    cacherBots: false,
    texte: '',
    tri: 'joueurs',
    sens: -1,
  },
  tous: {
    joueursMin: '',
    joueursMax: '',
    semblablesSens: 'tous',
    semblablesN: '20',
    ageMax: 0,
    croissanceMin: null,
    likesMin: 0,
    cacherBots: false,
    texte: '',
    tri: 'joueurs',
    sens: -1,
  },
};

function lireLocal<T>(cle: string, defaut: T): T {
  try {
    const v = localStorage.getItem(cle);
    return v ? { ...defaut, ...(JSON.parse(v) as T) } : defaut;
  } catch {
    return defaut;
  }
}

function ecrireLocal(cle: string, v: unknown) {
  try {
    localStorage.setItem(cle, JSON.stringify(v));
  } catch {
    /* stockage plein : tant pis */
  }
}

const nf = () => new Intl.NumberFormat(langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
function nombre(n: number): string {
  return nf().format(Math.round(n));
}
function court(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.0', '')} Md`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.0', '')} M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)} k`;
  return nombre(n);
}
function age(cree: number): string {
  if (!cree) return '—';
  const j = Math.floor((Date.now() - cree) / JOUR);
  if (j < 1) return t('aujourd’hui');
  if (j < 60) return t('{n} j', { n: j });
  if (j < 730) return t('{n} mois', { n: Math.round(j / 30.4) });
  return t('{n} ans', { n: Math.round(j / 365) });
}
function depuis(t0?: number): string {
  if (!t0) return '';
  const min = Math.round((Date.now() - t0) / 60000);
  if (min < 1) return t("à l'instant");
  if (min < 60) return t('il y a {n} min', { n: min });
  const h = Math.round(min / 60);
  return h < 48 ? t('il y a {n} h', { n: h }) : t('il y a {n} j', { n: Math.round(h / 24) });
}

/** Valeur triable d'une colonne (null = toujours en bas). */
function valeur(l: LigneRadar, c: Colonne): number | string | null {
  switch (c) {
    case 'nom':
      return l.nom.toLowerCase();
    case 'joueurs':
      return l.joueurs;
    case 'croissance':
      return l.croissance;
    case 'elan':
      return l.elan;
    case 'semblables':
      return l.semblables;
    case 'age':
      return l.cree ? -l.cree : null; // plus jeune = plus petit âge
    case 'likes':
      return l.likes;
    case 'visites':
      return l.visites;
    case 'percer':
      return l.percer;
    case 'bots':
      return l.bots;
  }
}

function filtrer(lignes: LigneRadar[], f: Filtres): LigneRadar[] {
  const min = Number(f.joueursMin) || 0;
  const max = Number(f.joueursMax) || Number.POSITIVE_INFINITY;
  const n = Number(f.semblablesN) || 0;
  const texte = f.texte.trim().toLowerCase();
  const res = lignes.filter((l) => {
    if (l.joueurs < min || l.joueurs > max) return false;
    // Concurrence pas encore cherchée (« … ») : gardée dans « moins de » (le radar la cherche peu à peu), pas dans « au moins ».
    if (f.semblablesSens === 'plus' && (l.semblables === null || l.semblables < n)) return false;
    if (f.semblablesSens === 'moins' && l.semblables !== null && l.semblables >= n) return false;
    if (f.ageMax && (!l.cree || Date.now() - l.cree > f.ageMax * JOUR)) return false;
    if (f.croissanceMin !== null && (l.croissance === null || l.croissance < f.croissanceMin)) return false;
    if (f.likesMin && (l.likes === null || l.likes < f.likesMin)) return false;
    if (f.cacherBots && l.bots > 60) return false;
    if (texte && !l.nom.toLowerCase().includes(texte) && !l.createur.toLowerCase().includes(texte)) return false;
    return true;
  });
  return res.sort((a, b) => comparer(valeur(a, f.tri), valeur(b, f.tri), f.sens) || b.joueurs - a.joueurs);
}

/** Tri d'une colonne : null toujours en bas. */
function comparer(va: number | string | null, vb: number | string | null, sens: 1 | -1): number {
  if (va === null) return vb === null ? 0 : 1;
  if (vb === null) return -1;
  if (va < vb) return -sens;
  if (va > vb) return sens;
  return 0;
}

function valeurTheme(th: ThemeTendance, c: ColTheme): number | string | null {
  switch (c) {
    case 'nom':
      return th.cle;
    case 'jeux':
      return th.jeux;
    case 'joueurs':
      return th.joueurs;
    case 'c24':
      return th.croissance24;
    case 'c7':
      // Tant que la croissance 7 j manque (radar trop jeune) : 24 h, puis élan, pour que le tri par défaut serve dès le début.
      return th.croissance7 ?? th.croissance24 ?? (th.elan !== null ? (th.elan - 1) * 100 : null);
    case 'elan':
      return th.elan;
    case 'jeunes':
      return th.jeunes;
    case 'n1':
      return th.partN1;
  }
}

/** « · letter, quiz » après un thème : thèmes fondus dedans (mêmes jeux), détail au survol. */
function Fondus({ aussi }: { aussi?: string[] }) {
  if (!aussi?.length) return null;
  return (
    <span title={t('Fondu avec : {mots} (la plupart de leurs joueurs jouent aux mêmes jeux)', { mots: aussi.join(', ') })}>{` · ${aussi.join(', ')}`}</span>
  );
}

function filtrerThemes(themes: ThemeTendance[], f: FiltresThemes): ThemeTendance[] {
  const jeuxMin = Number(f.jeuxMin) || 0;
  const joueursMin = Number(f.joueursMin) || 0;
  const texte = f.texte.trim().toLowerCase();
  return themes
    .filter(
      (th) =>
        th.jeux >= jeuxMin &&
        th.joueurs >= joueursMin &&
        th.jeunes >= f.jeunesMin &&
        !(f.cacherUnSeul && th.partN1 > 0.8) &&
        (!texte || th.cle.includes(texte) || th.n1.nom.toLowerCase().includes(texte) || !!th.aussi?.some((m) => m.includes(texte))),
    )
    .sort((a, b) => comparer(valeurTheme(a, f.tri), valeurTheme(b, f.tri), f.sens) || b.joueurs - a.joueurs);
}

function valeurCreateur(c: CreateurRadar, col: ColCreateur): number | string | null {
  switch (col) {
    case 'nom':
      return c.nom.toLowerCase();
    case 'succes':
      return c.succes;
    case 'jeux':
      return c.jeux;
    case 'joueurs':
      return c.joueurs;
    case 'record':
      return c.record;
    case 'nouveaux':
      return c.nouveaux;
    case 'dernier':
      return c.dernier?.cree ?? null;
  }
}

function filtrerCreateurs(liste: CreateurRadar[], f: FiltresCreateurs): CreateurRadar[] {
  const texte = f.texte.trim().toLowerCase();
  return liste
    .filter(
      (c) =>
        c.succes >= f.succesMin &&
        (f.type === 'tous' || c.type === f.type) &&
        (!f.recents || c.nouveaux > 0) &&
        (!texte || c.nom.toLowerCase().includes(texte) || c.meilleur.nom.toLowerCase().includes(texte)),
    )
    .sort((a, b) => comparer(valeurCreateur(a, f.tri), valeurCreateur(b, f.tri), f.sens) || b.joueurs - a.joueurs);
}

const estSucces = (l: LigneRadar) => Math.max(l.record, l.joueurs) >= SUCCES_JOUEURS || l.visites >= SUCCES_VISITES;
const lienCreateur = (cle: string) => {
  const [type, id] = cle.split(':');
  return type === 'Group' ? `https://www.roblox.com/communities/${id}` : `https://www.roblox.com/users/${id}/profile`;
};

/** projet = chemin d'un projet existant, null = en créer un nouveau. */
type OnPlan = (projet: string | null, texte: string, dest: Destination) => void;

export function Radar({ onPlan }: { onPlan: OnPlan }) {
  const [etat, setEtat] = useState<EtatRadar | null>(null);
  const [lignes, setLignes] = useState<LigneRadar[]>([]);
  const [vue, setVue] = useState<Vue>(() => lireLocal<{ v: Vue }>('lupo.radar.vue', { v: 'niches' }).v);
  const [themes, setThemes] = useState<ThemeTendance[] | null>(null);
  const [createurs, setCreateurs] = useState<CreateurRadar[] | null>(null);
  const [fThemes, setFThemes] = useState<FiltresThemes>(() => lireLocal('lupo.radar.filtres.themes', DEFAUT_THEMES));
  const [fCreateurs, setFCreateurs] = useState<FiltresCreateurs>(() => lireLocal('lupo.radar.filtres.createurs', DEFAUT_CREATEURS));
  /** Fiche d'un thème ou d'un studio (sous la fiche d'un jeu ouverte depuis elle). */
  const [autre, setAutre] = useState<Autre | null>(null);
  /** Jeux d'un studio qui ne sont pas dans la liste (plus relevés de près) : pour ouvrir leur fiche quand même. */
  const [extras, setExtras] = useState<LigneRadar[]>([]);
  const [filtres, setFiltres] = useState<Record<VueJeux, Filtres>>(() => ({
    gros: lireLocal('lupo.radar.filtres.gros', DEFAUTS.gros),
    niches: lireLocal('lupo.radar.filtres.niches', DEFAUTS.niches),
    favoris: lireLocal('lupo.radar.filtres.favoris', DEFAUTS.favoris),
    tous: lireLocal('lupo.radar.filtres.tous', DEFAUTS.tous),
  }));
  const [limite, setLimite] = useState(200);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [favs, setFavs] = useState<FavorisRadar | null>(null);
  /** Dernier récap « Depuis ta dernière visite » (calculé au premier relevé après 3 h d'absence). */
  const [recap, setRecap] = useState<RecapRadar | null>(null);
  const vueJeux: VueJeux = estVueJeux(vue) ? vue : 'tous';
  const f = filtres[vueJeux];

  const charger = useCallback(
    () =>
      api
        .listeRadar()
        .then(setLignes)
        .catch((e) => setErreur(messageErreur(e))),
    [],
  );
  const chargerFavoris = useCallback(
    () =>
      api
        .favorisRadar()
        .then(setFavs)
        .catch((e) => setErreur(messageErreur(e))),
    [],
  );
  const chargerGroupes = useCallback(() => {
    void api.themesRadar().then(setThemes, (e) => setErreur(messageErreur(e)));
    void api.createursRadar().then(setCreateurs, (e) => setErreur(messageErreur(e)));
  }, []);

  useEffect(() => {
    void api.etatRadar().then(setEtat, (e) => setErreur(messageErreur(e)));
    void charger();
    void chargerFavoris();
    chargerGroupes();
    let avant: string | null = null;
    const finEtat = api.surEtatRadar((e) => {
      setEtat(e);
      if (avant && !e.enCours) {
        // un relevé vient de finir
        void charger();
        void chargerFavoris();
        chargerGroupes();
      }
      avant = e.enCours;
    });
    const finAlertes = api.surAlertesRadar(() => void chargerFavoris());
    void api.recapRadar().then((r) => {
      setRecap(r);
      if (!r) setVue((v) => (v === 'recap' ? 'niches' : v));
    });
    const finRecap = api.surRecapRadar(setRecap);
    return () => {
      finEtat();
      finAlertes();
      finRecap();
    };
  }, [charger, chargerFavoris, chargerGroupes]);

  // Clic sur une notification du radar : vue Favoris, fiche du jeu.
  useEffect(() => {
    const appliquer = (o: OuvertureRadar | null) => {
      if (!o) return;
      choisirVue(o.vue);
      setAutre(o.theme ? { sorte: 'theme', cle: o.theme } : null);
      if (o.jeu) setChoisi(o.jeu);
    };
    appliquer(prendreOuvertureRadar());
    const ecoute = () => appliquer(prendreOuvertureRadar());
    window.addEventListener('lupo:radar', ecoute);
    return () => window.removeEventListener('lupo:radar', ecoute);
  }, []);

  const basculer: Basculer = (type, cle, actif) => {
    void api.favoriRadar(type, cle, actif).then(
      (n) => {
        setFavs(n);
        // L'étoile des tableaux Thèmes / Studios suit tout de suite.
        if (type === 'theme') setThemes((l) => l?.map((th) => (cleTheme(th.cle) === cleTheme(cle) ? { ...th, suivi: actif } : th)) ?? l);
        if (type === 'createur') setCreateurs((l) => l?.map((c) => (c.cle === cle ? { ...c, suivi: actif } : c)) ?? l);
      },
      (e) => setErreur(messageErreur(e)),
    );
    // Un thème ajouté est cherché dans Roblox (un studio : sa liste de jeux) : les chiffres se précisent quelques secondes plus tard.
    if (type !== 'jeu' && actif) setTimeout(() => void chargerFavoris(), 20_000);
  };
  const regler = (m: Partial<ReglagesAlertesRadar>) => void api.reglerAlertesRadar(m).then(setFavs, (e) => setErreur(messageErreur(e)));
  const favJeux = useMemo(() => new Map((favs?.jeux ?? []).map((j) => [j.id, j])), [favs]);
  const favThemes = useMemo(() => new Set((favs?.themes ?? []).map((th) => cleTheme(th.mot))), [favs]);
  const favCreateurs = useMemo(() => new Set((favs?.createurs ?? []).map((c) => c.cle)), [favs]);
  /** Fiche d'un thème ou d'un studio à droite (la fiche de jeu ouverte se ferme). */
  const ouvrirAutre = (a: Autre) => {
    setChoisi(null);
    setAutre(a);
  };
  const voirTheme = (mot: string) => ouvrirAutre({ sorte: 'theme', cle: mot });
  /** « Voir tous les jeux » d'un thème : vue Tous filtrée sur ses mots. */
  const listerTheme = (mot: string) => {
    choisirVue('tous');
    setFiltres((tout) => ({ ...tout, tous: { ...DEFAUTS.tous, texte: mot } }));
  };

  // Horloge : « il y a 4 min » / « dans 26 min » se mettent à jour.
  const [, setTic] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTic((x) => x + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  function changer(m: Partial<Filtres>) {
    setFiltres((tout) => {
      const n = { ...tout, [vueJeux]: { ...tout[vueJeux], ...m } };
      ecrireLocal(`lupo.radar.filtres.${vueJeux}`, n[vueJeux]);
      return n;
    });
    setLimite(200);
  }
  function changerThemes(m: Partial<FiltresThemes>) {
    setFThemes((x) => {
      const n = { ...x, ...m };
      ecrireLocal('lupo.radar.filtres.themes', n);
      return n;
    });
    setLimite(200);
  }
  function changerCreateurs(m: Partial<FiltresCreateurs>) {
    setFCreateurs((x) => {
      const n = { ...x, ...m };
      ecrireLocal('lupo.radar.filtres.createurs', n);
      return n;
    });
    setLimite(200);
  }
  /** Texte de recherche de la vue affichée. */
  const texteVue = vue === 'themes' ? fThemes.texte : vue === 'createurs' ? fCreateurs.texte : f.texte;
  const changerTexte = (texte: string) =>
    vue === 'themes' ? changerThemes({ texte }) : vue === 'createurs' ? changerCreateurs({ texte }) : changer({ texte });
  const remettreFiltres = () =>
    vue === 'themes' ? changerThemes(DEFAUT_THEMES) : vue === 'createurs' ? changerCreateurs(DEFAUT_CREATEURS) : changer(DEFAUTS[vueJeux]);
  function choisirVue(v: Vue) {
    setVue(v);
    setLimite(200);
    try {
      localStorage.setItem('lupo.radar.vue', JSON.stringify({ v }));
    } catch {
      /* rien */
    }
  }
  function trier(c: Colonne) {
    changer(f.tri === c ? { sens: f.sens === 1 ? -1 : 1 } : { tri: c, sens: c === 'nom' || c === 'semblables' || c === 'age' ? 1 : -1 });
  }

  const resultat = useMemo(() => filtrer(vue === 'favoris' ? lignes.filter((l) => favJeux.has(l.id)) : lignes, f), [lignes, f, vue, favJeux]);
  const themesFiltres = useMemo(() => (themes ? filtrerThemes(themes, fThemes) : []), [themes, fThemes]);
  const createursFiltres = useMemo(() => (createurs ? filtrerCreateurs(createurs, fCreateurs) : []), [createurs, fCreateurs]);
  const parId = useMemo(() => new Map([...extras, ...lignes].map((l) => [l.id, l])), [lignes, extras]);
  const jeuChoisi = choisi === null ? null : (parId.get(choisi) ?? null);
  /** Derniers jeux des studios à succès (2 succès ou plus), les plus récents d'abord. */
  const sorties = useMemo(() => {
    if (!createurs) return [];
    const aSucces = new Set(createurs.filter((c) => c.succes >= 2).map((c) => c.cle));
    const limiteAge = Date.now() - 30 * JOUR;
    return lignes
      .filter((l) => l.createurCle && aSucces.has(l.createurCle) && l.cree > limiteAge)
      .sort((a, b) => b.cree - a.cree)
      .slice(0, 14);
  }, [lignes, createurs]);
  const nomsCreateurs = useMemo(() => new Map((createurs ?? []).map((c) => [c.cle, c])), [createurs]);
  const compte =
    vue === 'themes'
      ? t('{n} thèmes', { n: nombre(themesFiltres.length) })
      : vue === 'createurs'
        ? t('{n} studios', { n: nombre(createursFiltres.length) })
        : t('{n} jeux', { n: nombre(resultat.length) });
  /** Ouvre la fiche d'un jeu (depuis la fiche d'un thème / studio : la fiche d'avant reste derrière, bouton retour). */
  const ouvrirJeu = (l: LigneRadar) => {
    if (!lignes.some((x) => x.id === l.id)) setExtras((x) => [l, ...x.filter((y) => y.id !== l.id)].slice(0, 200));
    setChoisi(l.id);
  };
  const joursHistorique = etat?.premierReleve ? Math.floor((Date.now() - etat.premierReleve) / JOUR) : 0;
  // Données du serveur Lupo (relevées même Lupo fermé) : à jour si son dernier relevé a moins de 75 min.
  const partage = !!etat?.serveurLe && Date.now() - etat.serveurLe < 75 * 60_000;
  const dernierReleve = Math.max(etat?.dernierReleve ?? 0, etat?.serveurLe ?? 0);

  const entete = (c: Colonne, libelle: string, aide?: string, classe = '') => (
    <th className={`${classe} ${f.tri === c ? 'trie' : ''}`} title={aide}>
      <button onClick={() => trier(c)}>
        {libelle}
        {f.tri === c && <span className="sens">{f.sens === -1 ? '↓' : '↑'}</span>}
      </button>
    </th>
  );
  const enteteTheme = (c: ColTheme, libelle: string, aide?: string, classe = '') => (
    <th className={`${classe} ${fThemes.tri === c ? 'trie' : ''}`} title={aide}>
      <button onClick={() => changerThemes(fThemes.tri === c ? { sens: fThemes.sens === 1 ? -1 : 1 } : { tri: c, sens: c === 'nom' || c === 'n1' ? 1 : -1 })}>
        {libelle}
        {fThemes.tri === c && <span className="sens">{fThemes.sens === -1 ? '↓' : '↑'}</span>}
      </button>
    </th>
  );
  const enteteCreateur = (c: ColCreateur, libelle: string, aide?: string, classe = '') => (
    <th className={`${classe} ${fCreateurs.tri === c ? 'trie' : ''}`} title={aide}>
      <button onClick={() => changerCreateurs(fCreateurs.tri === c ? { sens: fCreateurs.sens === 1 ? -1 : 1 } : { tri: c, sens: c === 'nom' ? 1 : -1 })}>
        {libelle}
        {fCreateurs.tri === c && <span className="sens">{fCreateurs.sens === -1 ? '↓' : '↑'}</span>}
      </button>
    </th>
  );

  return (
    <div className="radar">
      <div className="radar-tete">
        <div>
          <h1>{t('Radar Roblox')}</h1>
          <div className="radar-sous">
            {etat
              ? [
                  t('{n} jeux suivis', { n: nombre(etat.jeuxSuivis) }),
                  joursHistorique ? t('historique : {n} j', { n: joursHistorique }) : t('historique : moins d’un jour'),
                  dernierReleve ? t('relevé {quand}', { quand: depuis(dernierReleve) }) : t('pas encore de relevé'),
                  ...(partage ? [t('même Lupo fermé')] : []),
                ].join(' · ')
              : '…'}
          </div>
        </div>
        <div className="radar-actions">
          {etat?.enCours ? null : etat && !etat.actif ? (
            <span className="pastille-etat attente">
              <span className="point" />
              {t('En pause')}
            </span>
          ) : etat?.prochainReleve ? (
            <span
              className="pastille-etat"
              title={
                partage
                  ? t(
                      'Le serveur Lupo relève les jeux toutes les 30 minutes, même quand Lupo est fermé. Lupo récupère ses chiffres et relève lui-même tes favoris.',
                    )
                  : t('Relevé toutes les 30 minutes, seulement quand Lupo est ouvert.')
              }
            >
              <span className="point" />
              {t('Prochain relevé dans {n} min', { n: Math.max(0, Math.round((etat.prochainReleve - Date.now()) / 60000)) })}
            </span>
          ) : null}
          {etat?.erreur && (
            <span className="pastille-etat erreur" title={etat.erreur}>
              <span className="point" />
              {t('Roblox a refusé une partie du relevé')}
            </span>
          )}
          <button className="bouton" disabled={!!etat?.enCours || !etat?.actif} onClick={() => void api.releverRadar()}>
            <ISync width={14} height={14} />
            {t('Relever maintenant')}
          </button>
          <button
            className="bouton"
            title={etat?.actif ? t('Arrêter les relevés (ils reprennent quand tu veux)') : t('Reprendre les relevés')}
            onClick={() => etat && void api.pauseRadar(etat.actif).then(setEtat)}
          >
            {etat?.actif === false ? <ILecture width={14} height={14} /> : <IPause width={14} height={14} />}
            {etat?.actif === false ? t('Reprendre') : t('Pause')}
          </button>
        </div>
      </div>

      <ChargementRadar etat={etat} />

      {joursHistorique < 3 && (
        <div
          className="radar-info"
          title={t(
            'Roblox ne garde pas l’historique des joueurs : Lupo le construit lui-même, un relevé toutes les 30 minutes quand il est ouvert. La croissance sur 7 jours compare les 3 derniers jours complets aux jours −10 à −4. L’élan compare les visites de ces dernières heures à la moyenne depuis la création du jeu.',
          )}
        >
          {t('Le radar démarre : la croissance sur 7 jours apparaît après quelques jours de relevés. En attendant, l’élan montre les jeux qui accélèrent.')}
        </div>
      )}

      <div className="radar-barre">
        <div className="segments">
          {(
            [
              ...(recap ? ([['recap', 'Depuis ta dernière visite', 'Ce qui a bougé pendant que Lupo était fermé']] as const) : []),
              [
                'coeur',
                'Coup de cœur',
                'Top 50 des jeux sur lesquels surfer, choisi une fois par jour : ils montent en étant encore petits, ont peu de concurrence et sont simples à refaire',
              ],
              ['niches', 'Niches qui montent', 'Petits jeux jeunes qui accélèrent, avec peu de concurrents'],
              [
                'themes',
                'Thèmes qui montent',
                'Les jeux regroupés par mot du titre (« tsunami », « tower defense »…) : les thèmes qui grimpent, pas un jeu seul',
              ],
              ['createurs', 'Studios', 'Les studios qui sortent souvent des succès, et leurs nouveaux jeux'],
              ['gros', 'Plus gros jeux', ''],
              ['favoris', 'Favoris', ''],
              ['tous', 'Tous', ''],
            ] as const
          ).map(([v, nom, aide]) => (
            <button key={v} className={vue === v ? 'actif' : ''} title={aide ? t(aide) : undefined} onClick={() => choisirVue(v)}>
              {t(nom)}
            </button>
          ))}
        </div>
        <label className="radar-recherche" style={vue === 'recap' || vue === 'coeur' ? { display: 'none' } : undefined}>
          <ILoupe width={14} height={14} />
          <input
            value={texteVue}
            placeholder={vue === 'themes' ? t('Mot ou jeu…') : vue === 'createurs' ? t('Studio ou jeu…') : t('Nom ou créateur…')}
            onChange={(e) => changerTexte(e.target.value)}
          />
        </label>
        {vue !== 'recap' && vue !== 'coeur' && (
          <>
            <span className="radar-compte">{compte}</span>
            <button className="bouton fantome" onClick={remettreFiltres} title={t('Remettre les filtres de départ de cette vue')}>
              {t('Filtres de départ')}
            </button>
          </>
        )}
      </div>

      {vue === 'favoris' && favs && (
        <PanneauFavoris
          favs={favs}
          onBasculer={basculer}
          onRegler={regler}
          onTheme={voirTheme}
          onCreateur={(cle) => ouvrirAutre({ sorte: 'createur', cle })}
          onJeu={(id) => {
            setAutre(null);
            setChoisi(id);
          }}
        />
      )}

      {vue === 'themes' && (
        <div className="radar-filtres">
          <label title={t('Jeux suivis par le radar qui ont ces mots dans le titre')}>
            {t('Jeux')} ≥
            <input inputMode="numeric" value={fThemes.jeuxMin} onChange={(e) => changerThemes({ jeuxMin: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label title={t('Joueurs connectés en ce moment, tous les jeux du thème')}>
            {t('Joueurs')} ≥
            <input inputMode="numeric" value={fThemes.joueursMin} onChange={(e) => changerThemes({ joueursMin: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label title={t('Des jeux récents dans le thème = d’autres créateurs s’y mettent : la vague commence')}>
            {t('Jeux récents')}
            <Choix value={fThemes.jeunesMin} onChange={(e) => changerThemes({ jeunesMin: Number(e.target.value) })}>
              <option value={0}>{t('peu importe')}</option>
              <option value={1}>{t('au moins 1')}</option>
              <option value={3}>{t('au moins 3')}</option>
              <option value={5}>{t('au moins 5')}</option>
            </Choix>
          </label>
          <label className="case-radar" title={t('Cacher les thèmes où un seul jeu a plus de 80 % des joueurs (c’est ce jeu qui monte, pas le thème)')}>
            <input type="checkbox" checked={fThemes.cacherUnSeul} onChange={(e) => changerThemes({ cacherUnSeul: e.target.checked })} />
            {t('Cacher les thèmes d’un seul jeu')}
          </label>
        </div>
      )}

      {vue === 'createurs' && (
        <div className="radar-filtres">
          <label title={t('Succès = un jeu vu à 1 000 joueurs ou plus, ou à 10 millions de visites')}>
            {t('Succès')}
            <Choix value={fCreateurs.succesMin} onChange={(e) => changerCreateurs({ succesMin: Number(e.target.value) })}>
              <option value={0}>{t('peu importe')}</option>
              <option value={1}>≥ 1</option>
              <option value={2}>≥ 2</option>
              <option value={3}>≥ 3</option>
              <option value={5}>≥ 5</option>
            </Choix>
          </label>
          <label>
            {t('Type')}
            <Choix value={fCreateurs.type} onChange={(e) => changerCreateurs({ type: e.target.value as FiltresCreateurs['type'] })}>
              <option value="tous">{t('tous')}</option>
              <option value="Group">{t('studios (groupes)')}</option>
              <option value="User">{t('joueurs seuls')}</option>
            </Choix>
          </label>
          <label className="case-radar">
            <input type="checkbox" checked={fCreateurs.recents} onChange={(e) => changerCreateurs({ recents: e.target.checked })} />
            {t('A sorti un jeu ce mois-ci')}
          </label>
        </div>
      )}

      {vue === 'createurs' && sorties.length > 0 && (
        <div className="radar-sorties">
          <span
            className="favoris-titre"
            title={t(
              'Jeux créés ces 30 derniers jours par des studios qui ont déjà eu 2 succès ou plus. Les listes de ces studios sont relues toutes les 6 heures.',
            )}
          >
            {t('Nouveaux jeux des studios à succès')}
          </span>
          <div className="sorties-liste">
            {sorties.map((l) => (
              <button
                key={l.id}
                className={`sortie-radar ${choisi === l.id ? 'choisi' : ''}`}
                onClick={() => {
                  setAutre(null);
                  setChoisi(choisi === l.id ? null : l.id);
                }}
              >
                {l.icone ? <img src={l.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
                <span className="sortie-texte">
                  <span className="nom">{l.nom}</span>
                  <span className="createur">{nomsCreateurs.get(l.createurCle)?.nom ?? l.createur}</span>
                  <span className="chiffres">
                    {age(l.cree)} · {t('{n} joueurs', { n: court(l.joueurs) })}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="radar-filtres" style={vue === 'favoris' || !estVueJeux(vue) ? { display: 'none' } : undefined}>
        <label title={t('Joueurs connectés en ce moment')}>
          {t('Joueurs')}
          <input inputMode="numeric" value={f.joueursMin} placeholder="0" onChange={(e) => changer({ joueursMin: e.target.value.replace(/\D/g, '') })} />
          <span>{t('à')}</span>
          <input inputMode="numeric" value={f.joueursMax} placeholder="∞" onChange={(e) => changer({ joueursMax: e.target.value.replace(/\D/g, '') })} />
        </label>
        <label title={t('Jeux trouvés par la recherche Roblox avec les mêmes mots dans le titre')}>
          {t('Semblables')}
          <Choix value={f.semblablesSens} onChange={(e) => changer({ semblablesSens: e.target.value as Filtres['semblablesSens'] })}>
            <option value="tous">{t('peu importe')}</option>
            <option value="moins">{t('moins de')}</option>
            <option value="plus">{t('au moins')}</option>
          </Choix>
          {f.semblablesSens !== 'tous' && (
            <input inputMode="numeric" value={f.semblablesN} onChange={(e) => changer({ semblablesN: e.target.value.replace(/\D/g, '') })} />
          )}
        </label>
        <label>
          {t('Âge')}
          <Choix value={f.ageMax} onChange={(e) => changer({ ageMax: Number(e.target.value) })}>
            <option value={0}>{t('peu importe')}</option>
            <option value={7}>{t('moins de 7 jours')}</option>
            <option value={30}>{t('moins de 30 jours')}</option>
            <option value={60}>{t('moins de 60 jours')}</option>
            <option value={120}>{t('moins de 4 mois')}</option>
            <option value={365}>{t('moins d’un an')}</option>
          </Choix>
        </label>
        <label title={t('Croissance des joueurs sur 7 jours (il faut quelques jours de relevés)')}>
          {t('Croissance')}
          <Choix value={f.croissanceMin ?? ''} onChange={(e) => changer({ croissanceMin: e.target.value === '' ? null : Number(e.target.value) })}>
            <option value="">{t('peu importe')}</option>
            <option value={0}>{t('en hausse')}</option>
            <option value={20}>+20 %</option>
            <option value={50}>+50 %</option>
            <option value={100}>+100 %</option>
          </Choix>
        </label>
        <label>
          {t('J’aime')}
          <Choix value={f.likesMin} onChange={(e) => changer({ likesMin: Number(e.target.value) })}>
            <option value={0}>{t('peu importe')}</option>
            <option value={70}>≥ 70 %</option>
            <option value={85}>≥ 85 %</option>
            <option value={90}>≥ 90 %</option>
          </Choix>
        </label>
        <label className="case-radar" title={t('Cacher les jeux dont les joueurs semblent gonflés (bots probables, plus de 60 %)')}>
          <input type="checkbox" checked={f.cacherBots} onChange={(e) => changer({ cacherBots: e.target.checked })} />
          {t('Cacher les pics suspects')}
        </label>
      </div>

      {erreur && (
        <div className="radar-erreur" onClick={() => setErreur(null)}>
          {erreur}
        </div>
      )}

      <div className="radar-corps">
        <div className="radar-tableau">
          {vue === 'recap' && recap ? (
            <VueRecap
              recap={recap}
              choisi={choisi}
              onJeu={(id) => {
                setAutre(null);
                setChoisi(choisi === id ? null : id);
              }}
              onTheme={voirTheme}
              onCreateur={(cle) => ouvrirAutre({ sorte: 'createur', cle })}
            />
          ) : vue === 'coeur' ? (
            <VueCoeur
              choisi={choisi}
              favoris={favJeux}
              onJeu={(l) => {
                setAutre(null);
                if (choisi === l.id) setChoisi(null);
                else ouvrirJeu(l);
              }}
              onBasculer={basculer}
              onPlan={onPlan}
            />
          ) : vue === 'themes' ? (
            <TableauThemes
              themes={themes}
              liste={themesFiltres.slice(0, limite)}
              choisi={autre?.sorte === 'theme' && !choisi ? autre.cle : null}
              entete={enteteTheme}
              onChoisir={(th) => (autre?.sorte === 'theme' && autre.cle === th.cle && !choisi ? setAutre(null) : ouvrirAutre({ sorte: 'theme', cle: th.cle }))}
              onBasculer={basculer}
            />
          ) : vue === 'createurs' ? (
            <TableauCreateurs
              createurs={createurs}
              liste={createursFiltres.slice(0, limite)}
              choisi={autre?.sorte === 'createur' && !choisi ? autre.cle : null}
              entete={enteteCreateur}
              onChoisir={(c) =>
                autre?.sorte === 'createur' && autre.cle === c.cle && !choisi ? setAutre(null) : ouvrirAutre({ sorte: 'createur', cle: c.cle })
              }
              onBasculer={basculer}
            />
          ) : !lignes.length ? (
            <div className="radar-vide">
              <h2>{etat?.enCours ? t('Premier relevé en cours…') : t('Pas encore de jeux')}</h2>
              <p>{t('Le radar cherche des jeux dans les classements et la recherche de Roblox, puis relève leurs joueurs toutes les 30 minutes.')}</p>
            </div>
          ) : vue === 'favoris' && !favJeux.size ? (
            <div className="radar-vide">
              <h2>{t('Pas encore de jeu en favori')}</h2>
              <p>{t('Clique sur l’étoile d’un jeu : le radar te prévient quand il monte.')}</p>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  {entete('nom', t('Jeu'), undefined, 'col-jeu')}
                  {entete('joueurs', t('Joueurs'), t('Joueurs connectés au dernier relevé'))}
                  {vue === 'favoris' && (
                    <th title={t('Joueurs aujourd’hui ÷ joueurs le jour où tu l’as mis en favori')}>
                      <button disabled>{t('Depuis l’étoile')}</button>
                    </th>
                  )}
                  {entete('croissance', t('7 jours'), t('Croissance : médiane des 3 derniers jours complets contre les jours −10 à −4'))}
                  {entete('elan', t('Élan'), t('Visites par heure ces dernières heures ÷ moyenne depuis la création. Au-dessus de 1 : le jeu accélère.'))}
                  {entete('percer', t('Chances'), t('Estimation « va percer » (barème de départ, pas une mesure). Il faut 3 jours de relevés.'))}
                  {entete('bots', t('Bots ?'), t('Estimation « joueurs gonflés ou pic artificiel » (indice, jamais une preuve)'))}
                  {entete('semblables', t('Semblables'), t('Jeux avec les mêmes mots dans le titre (recherche Roblox, 120 au plus)'))}
                  {entete('age', t('Âge'))}
                  {entete('likes', t('J’aime'))}
                  {entete('visites', t('Visites'))}
                </tr>
              </thead>
              <tbody>
                {resultat.slice(0, limite).map((l) => (
                  <tr
                    key={l.id}
                    className={choisi === l.id ? 'choisi' : ''}
                    onClick={() => {
                      setAutre(null);
                      setChoisi(choisi === l.id ? null : l.id);
                    }}
                  >
                    <td className="col-jeu">
                      <div className="jeu-radar">
                        <Etoile actif={favJeux.has(l.id)} onClick={() => basculer('jeu', String(l.id), !favJeux.has(l.id))} />
                        {l.icone ? <img src={l.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
                        <div>
                          <div className="nom">
                            {l.nom}
                            {l.sponsorise && (
                              <span className="badge-radar pub" title={t('Vu en publicité sponsorisée cette semaine : ses joueurs ne viennent pas tous seuls')}>
                                {t('pub')}
                              </span>
                            )}
                            {l.cree > Date.now() - 7 * JOUR && <span className="badge-radar neuf">{t('nouveau')}</span>}
                          </div>
                          <div className="createur">{[l.createur, l.genre].filter(Boolean).join(' · ')}</div>
                        </div>
                      </div>
                    </td>
                    <td className="nombre">{nombre(l.joueurs)}</td>
                    {vue === 'favoris' && (
                      <td className="nombre" title={t('{n} joueurs à l’ajout', { n: nombre(favJeux.get(l.id)?.base ?? 0) })}>
                        <Ratio r={favJeux.get(l.id)?.ratio ?? 1} />
                      </td>
                    )}
                    <td className="nombre">
                      <Croissance l={l} />
                    </td>
                    <td className="nombre">
                      <Elan elan={l.elan} />
                    </td>
                    <td className="nombre">
                      <Chances l={l} />
                    </td>
                    <td className="nombre">
                      <Bots l={l} />
                    </td>
                    <td
                      className="nombre"
                      title={l.partN1 !== null ? t('Le n°1 de ce groupe a {p} % des joueurs', { p: Math.round(l.partN1 * 100) }) : undefined}
                    >
                      {l.semblables === null ? <span className="attenue">…</span> : l.semblables >= 119 ? '120+' : l.semblables}
                      {l.partN1 !== null && l.partN1 >= 0.8 && l.semblables ? <span className="sature"> {t('saturé')}</span> : null}
                    </td>
                    <td className="nombre">{age(l.cree)}</td>
                    <td className="nombre">{l.likes === null ? '—' : `${Math.round(l.likes)} %`}</td>
                    <td className="nombre">{court(l.visites)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {vue !== 'recap' &&
            vue !== 'coeur' &&
            (vue === 'themes' ? themesFiltres.length : vue === 'createurs' ? createursFiltres.length : resultat.length) > limite && (
              <button className="bouton radar-plus" onClick={() => setLimite((n) => n + 200)}>
                {t('Afficher 200 de plus ({n} au total)', {
                  n: nombre(vue === 'themes' ? themesFiltres.length : vue === 'createurs' ? createursFiltres.length : resultat.length),
                })}
              </button>
            )}
        </div>
        {jeuChoisi ? (
          <FicheJeu
            jeu={jeuChoisi}
            favori={favJeux.has(jeuChoisi.id)}
            themes={favs?.themes.map((x) => x.mot) ?? []}
            studioSuivi={favCreateurs.has(jeuChoisi.createurCle)}
            retour={autre && choisi ? autre : null}
            onRetour={() => setChoisi(null)}
            onCreateur={(cle) => ouvrirAutre({ sorte: 'createur', cle })}
            onBasculer={basculer}
            onPlan={onPlan}
            onFermer={() => {
              setChoisi(null);
              setAutre(null);
            }}
          />
        ) : autre?.sorte === 'theme' ? (
          <FicheTheme
            cle={autre.cle}
            theme={themes?.find((th) => cleTheme(th.cle) === cleTheme(autre.cle))}
            suivi={favThemes.has(cleTheme(autre.cle))}
            depuisEtoile={favs?.themes.find((th) => cleTheme(th.mot) === cleTheme(autre.cle))}
            parId={parId}
            onJeu={ouvrirJeu}
            onVoirTout={() => listerTheme(autre.cle)}
            onBasculer={basculer}
            onPlan={onPlan}
            onFermer={() => setAutre(null)}
          />
        ) : autre?.sorte === 'createur' ? (
          <FicheCreateur
            cle={autre.cle}
            createur={nomsCreateurs.get(autre.cle)}
            suivi={favCreateurs.has(autre.cle)}
            onJeu={ouvrirJeu}
            onBasculer={basculer}
            onFermer={() => setAutre(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

function Croissance({ l }: { l: LigneRadar }) {
  if (l.croissance === null)
    return (
      <span className="attenue" title={t('Il faut au moins 2 jours complets récents et 2 plus anciens (jours −10 à −4).')}>
        {t('trop tôt')}
      </span>
    );
  const c = Math.round(l.croissance);
  const aide = [
    l.pente !== null ? t('{p} % par jour en moyenne', { p: l.pente.toFixed(1) }) : '',
    l.joursHausse ? t('{n} jours de hausse de suite', { n: l.joursHausse }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className={c > 0 ? 'hausse' : c < 0 ? 'baisse' : ''} title={aide || undefined}>
      {c > 0 ? '+' : ''}
      {c} %
    </span>
  );
}

/** Fourchette affichée autour d'une estimation (arrondie à 5 %) : on ne fait pas semblant d'être précis. */
function fourchette(p: number): string {
  const bas = Math.max(1, Math.floor((p * 0.6) / 5) * 5);
  const haut = Math.min(35, Math.max(bas + 5, Math.ceil((p * 1.5) / 5) * 5));
  return `${bas}–${haut} %`;
}

const RAISONS_PERCER: Record<string, string> = {
  croissance: 'Croissance sur 7 jours',
  baisse: 'En baisse',
  pic: 'Pic soudain',
  regulier: 'Montée régulière',
  likes: 'Beaucoup de J’aime',
  likesBas: 'Peu de J’aime',
  favoris: 'Souvent mis en favori',
  majRecente: 'Mis à jour récemment',
  majVieille: 'Pas de mise à jour depuis 30 jours',
  createur: 'Créateur qui a déjà eu un succès',
  elan: 'Accélère en ce moment',
};
const RAISONS_BOTS: Record<string, string> = {
  plat: 'Courbe plate jour et nuit',
  votes: 'Très peu de votes pour ses visites',
  escalier: 'Saut ×3 d’un coup, puis palier',
  jeuneGros: 'Moins de 14 jours et déjà plus de 1 000 joueurs',
  favoris: 'Très peu de favoris',
  chute: 'Chute brutale',
  inconnu: 'Créateur inconnu',
  pub: 'Vu en pub : score divisé par 2',
};
const raisonPercer = (r: string) => {
  const [code, pts] = r.split(':');
  return `${t(RAISONS_PERCER[code] ?? code)} (${pts})`;
};

function Chances({ l }: { l: LigneRadar }) {
  if (l.percer === null) return <span className="attenue">{t('trop tôt')}</span>;
  return (
    <span className={l.percer >= 15 ? 'hausse' : ''} title={l.percerRaisons.map(raisonPercer).join('\n') || undefined}>
      {fourchette(l.percer)}
    </span>
  );
}

function Bots({ l }: { l: LigneRadar }) {
  const p = Math.round(l.bots);
  if (!p) return <span className="attenue">—</span>;
  return (
    <span className={p > 60 ? 'baisse' : p >= 30 ? 'suspect' : 'attenue'} title={l.botsRaisons.map((r) => t(RAISONS_BOTS[r] ?? r)).join('\n')}>
      {p} %
    </span>
  );
}

/** Fin des demandes « Surfer la vague » : la DA proposée d'après le jeu qui monte (outil choisir_da). */
const PHRASE_DA_VAGUE =
  'Quand tu commenceras le visuel (map, interfaces, modèles), propose-moi une direction artistique proche de ce qui plaît dans ce jeu (choisir_da avec une proposition : forme, thème, couleurs) ; je validerai ou changerai.';

/** Demande envoyée à l'agent pour ce jeu (skill analyser-idee + outil marche_roblox). */
function demandeVague(j: LigneRadar): string {
  const chiffres = [
    t('{n} joueurs', { n: nombre(j.joueurs) }),
    t('âge {age}', { age: age(j.cree) }),
    j.croissance !== null ? t('croissance sur 7 jours {c}', { c: `${j.croissance > 0 ? '+' : ''}${Math.round(j.croissance)} %` }) : '',
    j.elan !== null
      ? t('élan ×{e}', { e: new Intl.NumberFormat(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: 1 }).format(j.elan) })
      : '',
    j.semblables !== null ? t('{n} jeux semblables', { n: j.semblables }) : '',
  ].filter(Boolean);
  return (
    t(
      'Charge lupo:analyser-idee. Le radar de Lupo a repéré « {nom} » (id {id} : {chiffres}). Analyse cette tendance avec marche_roblox (phase, concurrents, part du n°1), comprends pourquoi les joueurs l’aiment avec videos_youtube (vidéos du jeu : commentaires, et regarder la plus parlante), fais la fiche idée, puis propose-moi un plan pour sortir vite une version qui a une vraie différence.',
      { nom: j.nom, id: j.id, chiffres: chiffres.join(', ') },
    ) + ` ${t(PHRASE_DA_VAGUE)}`
  );
}

/** Demande envoyée à l'agent pour un thème : ses chiffres et ses jeux phares. */
function demandeTheme(cle: string, th: ThemeTendance | undefined, jeux: LigneRadar[], videos?: VideosTheme | null): string {
  const signe = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x)} %`;
  const chiffres = [
    th ? t('{n} jeux', { n: th.jeux }) : t('{n} jeux', { n: jeux.length }),
    t('{n} joueurs', { n: nombre(th?.joueurs ?? jeux.reduce((s, l) => s + l.joueurs, 0)) }),
    th?.croissance24 != null ? t('24 h {c}', { c: signe(th.croissance24) }) : '',
    th?.croissance7 != null ? t('croissance sur 7 jours {c}', { c: signe(th.croissance7) }) : '',
    th?.elan != null ? t('élan ×{e}', { e: th.elan.toFixed(1) }) : '',
    th ? t('{n} jeux de moins de 30 jours', { n: th.jeunes }) : '',
    th?.aussi?.length ? t('même vague que : {mots}', { mots: th.aussi.join(', ') }) : '',
    videos
      ? t('YouTube : tendance {tend}, {n} vidéos récentes, {v} vues sur 7 jours, vidéo qui monte le plus « {titre} » (id {id})', {
          tend: t((TENDANCES_YT[videos.tendance] ?? TENDANCES_YT.stable).texte).toLowerCase(),
          n: videos.plein ? cinquantePlus(videos.recentes, videos.joursCouverts) : String(videos.recentes),
          v: court(videos.vues7),
          titre: videos.videos[0]?.titre ?? '—',
          id: videos.videos[0]?.id ?? '—',
        })
      : '',
  ].filter(Boolean);
  const phares = jeux
    .slice(0, 5)
    .map((l) => t('{nom} (id {id}, {n} joueurs, {age})', { nom: l.nom, id: l.id, n: nombre(l.joueurs), age: age(l.cree) }))
    .join(' ; ');
  return (
    t(
      'Charge lupo:analyser-idee. Le radar de Lupo a repéré le thème « {mot} » ({chiffres}). Jeux phares : {jeux}. Analyse ce thème avec marche_roblox (chercher avec ces mots, phase, concurrents, part du n°1), comprends pourquoi les joueurs aiment ces jeux avec videos_youtube (vidéos du thème : commentaires, et regarder la plus parlante), fais la fiche idée, puis propose-moi un plan pour sortir vite un jeu de ce thème qui a une vraie différence.',
      { mot: cle, chiffres: chiffres.join(', '), jeux: phares || '—' },
    ) + ` ${t(PHRASE_DA_VAGUE)}`
  );
}

/** « Faire un plan pour surfer la vague » : choisir le projet (ou en créer un), puis Claude ou ChatGPT et la conversation. */
function PlanVague({ demande, aide, onPlan }: { demande: () => string; aide: string; onPlan: OnPlan }) {
  const [ouvert, setOuvert] = useState(false);
  const [projets, setProjets] = useState<Projet[]>([]);
  /** Projet choisi (null = à créer) : la liste montre alors à qui envoyer. */
  const [choisi, setChoisi] = useState<{ chemin: string | null; nom: string } | null>(null);
  const chatgpt = useChatgptPret();
  const ancre = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    setChoisi(null);
    void api.listeProjets().then((l) => setProjets(l.filter((p) => p.existe !== false).slice(0, 8)));
    const hors = (e: MouseEvent) => !ancre.current?.contains(e.target as Node) && setOuvert(false);
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
    window.addEventListener('mousedown', hors);
    window.addEventListener('keydown', echap);
    return () => {
      window.removeEventListener('mousedown', hors);
      window.removeEventListener('keydown', echap);
    };
  }, [ouvert]);
  const envoyer = (projet: string | null, dest: Destination) => {
    setOuvert(false);
    onPlan(projet, demande(), dest);
  };
  return (
    <div className="menu-ouvrir-ancre" ref={ancre}>
      <button className={`bouton principal ${ouvert ? 'actif' : ''}`} title={aide} onClick={() => setOuvert((v) => !v)}>
        <IEtincelle width={14} height={14} />
        {t('Surfer la vague')}
      </button>
      {ouvert && (
        <div className="menu-agents menu-ouvrir menu-vague">
          {choisi ? (
            <>
              <button className="menu-agents-ligne secondaire" title={t('Changer de projet')} onClick={() => setChoisi(null)}>
                <IChevron width={12} height={12} className="vague-retour" />
                <span className="nom-onglet">{choisi.nom}</span>
              </button>
              {choisi.chemin ? (
                <Destinations projet={choisi.chemin} chatgpt={chatgpt} onChoisir={(dest) => envoyer(choisi.chemin, dest)} />
              ) : (
                <DestinationsNouveauProjet onChoisir={(dest) => envoyer(null, dest)} />
              )}
            </>
          ) : (
            <>
              <div className="menu-agents-titre">{t('Dans quel projet ?')}</div>
              <button className="menu-agents-ligne" onClick={() => (chatgpt ? setChoisi({ chemin: null, nom: t('Nouveau projet…') }) : envoyer(null, 'auto'))}>
                <IPlus width={14} height={14} />
                <span>{t('Nouveau projet…')}</span>
              </button>
              {projets.length > 0 && <div className="menu-ouvrir-trait" />}
              {projets.map((p) => (
                <button key={p.chemin} className="menu-agents-ligne" title={p.chemin} onClick={() => setChoisi(p)}>
                  <span className="avatar-mini">{p.nom.slice(0, 1).toUpperCase()}</span>
                  <span className="nom-onglet">{p.nom}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Etoile({ actif, onClick, titre }: { actif: boolean; onClick: () => void; titre?: string }) {
  return (
    <button
      className={`etoile-radar ${actif ? 'actif' : ''}`}
      title={titre ?? (actif ? t('Retirer des favoris') : t('Mettre en favori : le radar te prévient quand il monte'))}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <IEtoile width={15} height={15} />
    </button>
  );
}

/** « +48 % » (vert) / « −12 % » (rouge) entre deux nombres de joueurs ; « ×14 » au-delà de +1 000 %. */
function Variation({ avant, apres }: { avant: number | null; apres: number }) {
  if (!avant) return <span className="attenue">—</span>;
  const r = apres / avant;
  const p = Math.round((r - 1) * 100);
  const texte = r >= 11 ? fois(r) : `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)} %`;
  return <span className={p >= 10 ? 'hausse' : p <= -10 ? 'baisse' : ''}>{texte}</span>;
}

/** Une liste du récap (jeux) : icône, nom, joueurs maintenant, variation (ou âge pour un nouveau jeu). */
function ListeRecap({
  titre,
  aide,
  jeux,
  choisi,
  nouveaux,
  onJeu,
}: {
  titre: string;
  aide: string;
  jeux: RecapJeuRadar[];
  choisi: number | null;
  nouveaux?: boolean;
  onJeu: (id: number) => void;
}) {
  return (
    <section className="recap-bloc">
      <h3 className="favoris-titre" title={aide}>
        {titre}
      </h3>
      {!jeux.length ? (
        <p className="recap-rien">{t('Rien de marquant')}</p>
      ) : (
        jeux.map((j) => (
          <button key={j.id} className={`recap-ligne ${choisi === j.id ? 'choisi' : ''}`} onClick={() => onJeu(j.id)}>
            {j.icone ? <img src={j.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
            <span className="recap-nom">
              <span className="nom">{j.nom}</span>
              <span className="createur">{j.createur}</span>
            </span>
            <span className="recap-chiffres">
              <span className="joueurs">{t('{n} joueurs', { n: court(j.apres) })}</span>
              {nouveaux ? <span className="attenue">{age(j.cree)}</span> : <Variation avant={j.avant} apres={j.apres} />}
            </span>
          </button>
        ))
      )}
    </section>
  );
}

const FACILITES: Record<CoupDeCoeur['facilite'], [string, string]> = {
  facile: ['facile à refaire', 'Concept simple : un agent Lupo peut en sortir une version vite'],
  moyen: ['moyen à refaire', 'Demande un peu plus de contenu ou de systèmes'],
  dur: ['dur à refaire', 'Gros jeu (beaucoup de contenu, de 3D ou de joueurs en même temps)'],
};

/** Demande « Surfer la vague » d'un coup de cœur : celle d'un jeu, plus la raison du choix. */
const demandeCoeur = (c: CoupDeCoeur) => `${demandeVague(c.ligne)} ${t('Le radar l’a mis dans ses coups de cœur : {raison}', { raison: c.raison })}`;

/**
 * Vue « Coup de cœur » : top 50 choisi une fois par jour (note automatique puis Haiku, voir main/coupsDeCoeur.ts).
 * Affiche tout de suite le dernier top, et le recalcule en arrière-plan s'il a plus de 20 h.
 */
function VueCoeur({
  choisi,
  favoris,
  onJeu,
  onBasculer,
  onPlan,
}: {
  choisi: number | null;
  favoris: Map<number, unknown>;
  onJeu: (l: LigneRadar) => void;
  onBasculer: Basculer;
  onPlan: OnPlan;
}) {
  const [top, setTop] = useState<CoupsDeCoeurRadar | null>(null);
  const [lu, setLu] = useState(false);
  const [calcul, setCalcul] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const recalculer = useCallback((mode: 'si-vieux' | 'forcer') => {
    setCalcul(true);
    setErreur(null);
    api
      .coupsDeCoeurRadar(mode, langueActuelle())
      .then(
        (r) => r && setTop(r),
        (e) => setErreur(messageErreur(e)),
      )
      .finally(() => setCalcul(false));
  }, []);
  useEffect(() => {
    let fini = false;
    void api.coupsDeCoeurRadar('lire', langueActuelle()).then(
      (r) => {
        if (fini) return;
        setTop(r);
        setLu(true);
        if (!r || r.langue !== langueActuelle() || Date.now() - r.le > 20 * 3_600_000) recalculer('si-vieux');
      },
      (e) => setErreur(messageErreur(e)),
    );
    return () => {
      fini = true;
    };
  }, [recalculer]);

  if (!lu && !erreur) return <div className="radar-vide">…</div>;
  if (!top?.jeux.length)
    return (
      <div className="radar-vide">
        <h2>{calcul ? t('Lupo choisit tes coups de cœur…') : t('Pas encore de coups de cœur')}</h2>
        <p>
          {calcul
            ? t('Il note les jeux qui montent, puis Haiku lit leur description pour garder les 50 meilleurs. Ça prend environ une minute.')
            : erreur || t('Le top se calcule une fois par jour.')}
        </p>
        {!calcul && (
          <button className="bouton" onClick={() => recalculer('forcer')}>
            <ISync width={14} height={14} />
            {t('Réessayer')}
          </button>
        )}
      </div>
    );
  return (
    <div className="coeur">
      <div className="coeur-tete">
        <span title={t('{n} jeux notés automatiquement, puis Haiku a gardé les {k} meilleurs', { n: top.candidats, k: top.jeux.length })}>
          {calcul ? t('Mise à jour du top…') : t('Top du jour · choisi {quand}', { quand: depuis(top.le) })}
        </span>
        {erreur && (
          <span className="coeur-erreur" title={erreur}>
            {t('La mise à jour a échoué')}
          </span>
        )}
      </div>
      {top.jeux.map((c) => {
        const l = c.ligne;
        const [facile, aideFacile] = FACILITES[c.facilite];
        return (
          <div key={l.id} className={`coeur-ligne ${choisi === l.id ? 'choisi' : ''}`} onClick={() => onJeu(l)}>
            <span className="coeur-rang">{c.rang}</span>
            <Etoile actif={favoris.has(l.id)} onClick={() => onBasculer('jeu', String(l.id), !favoris.has(l.id))} />
            {l.icone ? <img src={l.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
            <div className="coeur-texte">
              <div className="nom">
                {l.nom}
                <span className={`badge-radar facilite-${c.facilite}`} title={t(aideFacile)}>
                  {t(facile)}
                </span>
              </div>
              <div className="coeur-raison">{c.raison}</div>
              <div className="createur">{[l.createur, l.genre].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="coeur-chiffres">
              <span title={t('Joueurs connectés au dernier relevé')}>{t('{n} joueurs', { n: court(l.joueurs) })}</span>
              {/* Croissance 7 j tant qu'elle manque (radar jeune) : l'élan à la place. */}
              {l.croissance === null && l.elan !== null ? (
                <span title={t('Visites par heure ces dernières heures ÷ moyenne depuis la création. Au-dessus de 1 : le jeu accélère.')}>
                  {t('élan')} <Elan elan={l.elan} />
                </span>
              ) : (
                <span title={t('Croissance sur 7 jours')}>
                  <Croissance l={l} />
                </span>
              )}
              <span className="attenue" title={t('Jeux avec les mêmes mots dans le titre (recherche Roblox, 120 au plus)')}>
                {l.semblables === null ? '…' : t('{n} semblables', { n: l.semblables >= 119 ? '120+' : l.semblables })}
              </span>
            </div>
            {/* Le menu « Surfer la vague » ne doit pas ouvrir la fiche. */}
            <div onClick={(e) => e.stopPropagation()}>
              <PlanVague
                demande={() => demandeCoeur(c)}
                aide={t(
                  'Un agent analyse cette tendance (concurrents, phase, alternatives, noms) et te propose un plan pour sortir vite une version différente.',
                )}
                onPlan={onPlan}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Vue « Depuis ta dernière visite » : favoris en avant, puis ce qui a monté pendant que Lupo était fermé. */
function VueRecap({
  recap,
  choisi,
  onJeu,
  onTheme,
  onCreateur,
}: {
  recap: RecapRadar;
  choisi: number | null;
  onJeu: (id: number) => void;
  onTheme: (mot: string) => void;
  onCreateur: (cle: string) => void;
}) {
  const heure = new Date(recap.depuis).toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', {
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
  const bouges = recap.favoris.filter(aBouge);
  const calmes = recap.favoris.filter((f) => !aBouge(f));
  return (
    <div className="recap-radar">
      <div className="recap-tete">
        <h2>{t('Depuis ta dernière visite')}</h2>
        <span className="attenue">
          {t('Lupo fermé {duree} · comparé à {heure} · récap {quand}', { duree: dureeAbsence(recap.depuis, recap.le), heure, quand: depuis(recap.le) })}
        </span>
      </div>

      {recap.favoris.length > 0 && (
        <section className="recap-bloc">
          <h3 className="favoris-titre" title={t('Joueurs maintenant comparés à ceux de ton départ')}>
            {t('Tes favoris')}
          </h3>
          <div className="recap-favoris">
            {[...bouges, ...calmes].map((f) => (
              <button
                key={`${f.type}:${f.cle}`}
                className={`recap-favori ${f.type === 'jeu' && choisi === Number(f.cle) ? 'choisi' : ''} ${aBouge(f) ? '' : 'calme'}`}
                onClick={() => (f.type === 'jeu' ? onJeu(Number(f.cle)) : onTheme(f.cle))}
              >
                {f.type === 'jeu' ? (
                  f.icone ? (
                    <img src={f.icone} alt="" loading="lazy" />
                  ) : (
                    <span className="icone-vide" />
                  )
                ) : (
                  <span className="icone-theme">#</span>
                )}
                <span className="recap-nom">
                  <span className="nom">{f.type === 'theme' ? t('Thème « {mot} »', { mot: f.nom }) : f.nom}</span>
                  <span className="createur">
                    {f.avant !== null ? `${court(f.avant)} → ${court(f.apres)}` : t('{n} joueurs', { n: court(f.apres) })} ·{' '}
                    {t('{x} depuis l’étoile', { x: fois(f.ratioEtoile) })}
                  </span>
                </span>
                <span className="recap-variation">
                  <Variation avant={f.avant} apres={f.apres} />
                  {f.palier ? <span className="badge-radar neuf">{t('{x} atteint', { x: fois(f.palier) })}</span> : null}
                  {f.regulier ? <span className="badge-radar neuf">{t('3 jours de hausse')}</span> : null}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {recap.studios.length > 0 && (
        <section className="recap-bloc">
          <h3 className="favoris-titre">{t('Nouveaux jeux de tes studios')}</h3>
          {recap.studios.map((s) => (
            <div key={s.cle} className="recap-studio">
              <button className="lien-studio" onClick={() => onCreateur(s.cle)}>
                {s.nom}
              </button>
              {s.jeux.map((j) => (
                <button key={j.id} className="mot-radar" onClick={() => onJeu(j.id)}>
                  {j.nom}
                </button>
              ))}
            </div>
          ))}
        </section>
      )}

      <div className="recap-grille">
        <ListeRecap
          titre={t('Jeunes jeux en hausse')}
          aide={t('Jeux de moins de 4 mois, au moins 30 joueurs à ton départ et 100 maintenant, classés par hausse')}
          jeux={recap.jeunes}
          choisi={choisi}
          onJeu={onJeu}
        />
        <ListeRecap
          titre={t('Nouveaux jeux qui décollent')}
          aide={t('Jeux sortis pendant ton absence, déjà à 100 joueurs ou plus')}
          jeux={recap.nouveaux}
          choisi={choisi}
          nouveaux
          onJeu={onJeu}
        />
        <section className="recap-bloc">
          <h3 className="favoris-titre" title={t('Thèmes (mots du titre) dont les joueurs ont le plus monté, sans compter les thèmes portés par un seul jeu')}>
            {t('Thèmes qui montent')}
          </h3>
          {!recap.themes.length ? (
            <p className="recap-rien">{t('Rien de marquant')}</p>
          ) : (
            recap.themes.map((th) => (
              <button key={th.cle} className="recap-ligne" onClick={() => onTheme(th.cle)}>
                <span className="pile-icones">
                  {th.icones.map((i) => (
                    <img key={i} src={i} alt="" loading="lazy" />
                  ))}
                </span>
                <span className="recap-nom">
                  <span className="nom mot-theme">{th.cle}</span>
                  <span className="createur">
                    {t('{n} jeux', { n: th.jeux })}
                    <Fondus aussi={th.aussi} />
                  </span>
                </span>
                <span className="recap-chiffres">
                  <span className="joueurs">{t('{n} joueurs', { n: court(th.apres) })}</span>
                  <Variation avant={th.avant} apres={th.apres} />
                </span>
              </button>
            ))
          )}
        </section>
        <ListeRecap
          titre={t('Gros jeux en hausse')}
          aide={t('Jeux qui avaient déjà 5 000 joueurs ou plus à ton départ, classés par hausse')}
          jeux={recap.gros}
          choisi={choisi}
          onJeu={onJeu}
        />
      </div>
    </div>
  );
}

function Ratio({ r }: { r: number }) {
  return <span className={r >= 1.5 ? 'hausse' : r < 0.8 ? 'baisse' : ''}>{fois(r)}</span>;
}

/** Vue Favoris : thèmes et studios suivis, réglage des alertes, dernières alertes. */
function PanneauFavoris({
  favs,
  onBasculer,
  onRegler,
  onTheme,
  onCreateur,
  onJeu,
}: {
  favs: FavorisRadar;
  onBasculer: Basculer;
  onRegler: (m: Partial<ReglagesAlertesRadar>) => void;
  onTheme: (mot: string) => void;
  onCreateur: (cle: string) => void;
  onJeu: (id: number) => void;
}) {
  const [mot, setMot] = useState('');
  const ouvrirAlerte = (a: AlerteRadar) =>
    a.type === 'mien'
      ? a.sorte === 'themeMonte' && a.auteur
        ? onTheme(a.auteur)
        : onJeu(a.jeu ?? Number(a.cle))
      : a.type === 'jeu'
        ? onJeu(Number(a.cle))
        : a.type === 'createur'
          ? a.jeu
            ? onJeu(a.jeu)
            : onCreateur(a.cle)
          : onTheme(a.cle);
  return (
    <div className="radar-favoris">
      <div className="favoris-ligne">
        <span className="favoris-titre" title={t('Un thème = tous les jeux qui ont ce mot dans le titre (jeux déjà connus + jeux créés depuis).')}>
          {t('Thèmes suivis')}
        </span>
        {favs.themes.map((th) => (
          <span
            key={th.mot}
            className="theme-radar"
            title={t('{j} jeux · {n} joueurs (au départ : {b}) · {neufs} nouveaux jeux depuis', {
              j: th.jeux,
              n: nombre(th.joueurs),
              b: nombre(th.base),
              neufs: th.nouveaux,
            })}
          >
            <button className="theme-nom" onClick={() => onTheme(th.mot)}>
              {th.mot}
            </button>
            <Ratio r={th.ratio} />
            <button className="theme-retirer" title={t('Ne plus suivre')} onClick={() => onBasculer('theme', th.mot, false)}>
              <IX width={11} height={11} />
            </button>
          </span>
        ))}
        <form
          className="theme-ajout"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mot.trim()) return;
            onBasculer('theme', mot, true);
            setMot('');
          }}
        >
          <IPlus width={12} height={12} />
          <input value={mot} placeholder={t('Suivre un thème (ex. tsunami)')} onChange={(e) => setMot(e.target.value)} />
        </form>
        <span className="favoris-reglages">
          <label
            className="case-radar"
            title={t(
              'Notification Lupo quand un favori franchit un palier (confirmé sur 2 relevés) ou monte 3 jours de suite. Les notifications doivent être activées dans les Réglages.',
            )}
          >
            <input type="checkbox" checked={favs.reglages.actives} onChange={(e) => onRegler({ actives: e.target.checked })} />
            {t('Me prévenir')}
          </label>
          <Choix
            value={favs.reglages.seuil}
            disabled={!favs.reglages.actives}
            title={t('Premier palier : joueurs aujourd’hui ÷ joueurs à l’ajout. Ensuite ×2, ×3, ×5, ×10.')}
            onChange={(e) => onRegler({ seuil: Number(e.target.value) })}
          >
            {[1.5, 2, 3].map((s) => (
              <option key={s} value={s}>
                {t('dès {x}', { x: fois(s) })}
              </option>
            ))}
          </Choix>
        </span>
      </div>
      {favs.createurs.length > 0 && (
        <div className="favoris-ligne">
          <span className="favoris-titre" title={t('Le radar relit la liste de jeux de ces studios à chaque relevé et te prévient quand un nouveau jeu sort.')}>
            {t('Studios suivis')}
          </span>
          {favs.createurs.map((c) => (
            <span key={c.cle} className="theme-radar" title={t('{n} jeux créés depuis que tu le suis', { n: c.nouveaux })}>
              <button className="theme-nom" onClick={() => onCreateur(c.cle)}>
                {c.nom}
              </button>
              {c.nouveaux > 0 && <span className="hausse">+{c.nouveaux}</span>}
              <button className="theme-retirer" title={t('Ne plus suivre')} onClick={() => onBasculer('createur', c.cle, false)}>
                <IX width={11} height={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      {favs.alertes.length > 0 && (
        <div className="favoris-ligne alertes-radar">
          <ICloche width={13} height={13} />
          {favs.alertes.slice(0, 4).map((a) => {
            const { titre, texte } = texteAlerte(a);
            return (
              <button key={`${a.t}-${a.type}-${a.cle}`} title={`${titre} · ${texte}`} onClick={() => ouvrirAlerte(a)}>
                {/* Ton jeu : le concurrent ou le thème suffit (« Rival TD · passe devant »), le détail est dans l'infobulle. */}
                <span className="nom">{a.type === 'mien' && a.auteur ? a.auteur : titre}</span>
                <span className="hausse">{badgeAlerte(a)}</span>
                <span className="attenue">{depuis(a.t)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Elan({ elan }: { elan: number | null }) {
  if (elan === null) return <span className="attenue">…</span>;
  return <span className={elan >= 1.3 ? 'hausse' : elan < 0.7 ? 'baisse' : ''}>×{elan < 10 ? elan.toFixed(1) : Math.round(elan)}</span>;
}

/** Fiche à droite : courbe des joueurs, chiffres, jeux semblables. */
function FicheJeu({
  jeu,
  favori,
  themes,
  studioSuivi,
  retour,
  onRetour,
  onCreateur,
  onBasculer,
  onPlan,
  onFermer,
}: {
  jeu: LigneRadar;
  favori: boolean;
  themes: string[];
  studioSuivi: boolean;
  /** Fiche d'où vient ce jeu (thème ou studio) : bouton retour. */
  retour: Autre | null;
  onRetour: () => void;
  onCreateur: (cle: string) => void;
  onBasculer: Basculer;
  onPlan: OnPlan;
  onFermer: () => void;
}) {
  const [detail, setDetail] = useState<DetailRadar | null>(null);
  useEffect(() => {
    setDetail(null);
    void api.detailRadar(jeu.id).then(setDetail, () => setDetail({ id: jeu.id, releves: [], jours: [], semblables: [], mots: [] }));
  }, [jeu.id]);
  const lien = (placeId: number) => `https://www.roblox.com/games/${placeId}`;
  return (
    <aside className="fiche-radar">
      {retour && (
        <button className="fiche-retour" onClick={onRetour}>
          <IRetour width={13} height={13} />
          {retour.sorte === 'theme' ? t('Thème « {mot} »', { mot: retour.cle }) : t('Studio')}
        </button>
      )}
      <div className="fiche-tete">
        {jeu.icone ? <img src={jeu.icone} alt="" /> : <span className="icone-vide" />}
        <div>
          <h2>{jeu.nom}</h2>
          <div className="createur">
            {jeu.createurCle ? (
              <button className="lien-createur" title={t('Voir tous les jeux de ce studio')} onClick={() => onCreateur(jeu.createurCle)}>
                {jeu.createur || t('Studio')}
                {studioSuivi && <IEtoile width={10} height={10} />}
              </button>
            ) : (
              jeu.createur
            )}
            {jeu.genre && ` · ${jeu.genre}`}
          </div>
        </div>
        <Etoile actif={favori} onClick={() => onBasculer('jeu', String(jeu.id), !favori)} />
        <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
          <IX />
        </button>
      </div>
      <div className="fiche-actions">
        <a className="bouton" href={lien(jeu.placeId)} target="_blank" rel="noreferrer">
          <IExterne width={14} height={14} />
          {t('Ouvrir sur Roblox')}
        </a>
        <PlanVague
          demande={() => demandeVague(jeu)}
          aide={t('Un agent analyse cette tendance (concurrents, phase, alternatives, noms) et te propose un plan pour sortir vite une version différente.')}
          onPlan={onPlan}
        />
      </div>
      <Courbe pts={detail && [...detail.jours.map(([j, m]) => [j + JOUR / 2, m] as [number, number]), ...detail.releves]} />
      <dl className="fiche-chiffres">
        <dt>{t('Joueurs')}</dt>
        <dd>{nombre(jeu.joueurs)}</dd>
        <dt>{t('Visites')}</dt>
        <dd>{nombre(jeu.visites)}</dd>
        <dt>{t('Favoris')}</dt>
        <dd>{nombre(jeu.favoris)}</dd>
        <dt>{t('J’aime')}</dt>
        <dd>{jeu.likes === null ? '—' : `${Math.round(jeu.likes)} % (${nombre(jeu.votes)} ${t('votes')})`}</dd>
        <dt>{t('Créé')}</dt>
        <dd>{jeu.cree ? new Date(jeu.cree).toLocaleDateString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR') : '—'}</dd>
        <dt>{t('Mis à jour')}</dt>
        <dd>{jeu.maj ? depuis(jeu.maj) : '—'}</dd>
        <dt>{t('Jours relevés')}</dt>
        <dd>{jeu.joursValides}</dd>
        {jeu.pic !== null && (
          <>
            <dt title={t('Pic de la dernière journée ÷ sa médiane. Au-dessus de 2,5 : pic soudain (pub, vidéo, bots ?)')}>{t('Pic du jour')}</dt>
            <dd className={jeu.pic > 2.5 ? 'baisse' : ''}>×{jeu.pic.toFixed(1)}</dd>
          </>
        )}
      </dl>
      <h3>{t('Estimations')}</h3>
      <div className="fiche-estimations" title={t('Barèmes de départ tirés de la recherche : ils seront ajustés quand Lupo aura observé assez de jeux.')}>
        <div>
          <span>{t('Va percer ?')}</span>
          <strong>{jeu.percer === null ? t('trop tôt') : fourchette(jeu.percer)}</strong>
        </div>
        {jeu.percer === null ? (
          <p className="attenue">{t('Il faut 3 jours complets de relevés.')}</p>
        ) : (
          <ul>
            {jeu.percerRaisons.map((r) => (
              <li key={r}>{raisonPercer(r)}</li>
            ))}
          </ul>
        )}
        <div>
          <span>{t('Pic de bots ?')}</span>
          <strong className={jeu.bots > 60 ? 'baisse' : jeu.bots >= 30 ? 'suspect' : ''}>{Math.round(jeu.bots)} %</strong>
        </div>
        {jeu.botsRaisons.length ? (
          <ul>
            {jeu.botsRaisons.map((r) => (
              <li key={r}>{t(RAISONS_BOTS[r] ?? r)}</li>
            ))}
          </ul>
        ) : (
          <p className="attenue">{t('Aucun signal suspect.')}</p>
        )}
        <p className="attenue">{t('Estimations, pas des mesures.')}</p>
      </div>
      {!!detail?.mots.length && (
        <>
          <h3 title={t('Suivre un mot du titre : le radar additionne tous les jeux qui l’ont et te prévient quand le thème monte.')}>{t('Suivre un thème')}</h3>
          <div className="fiche-mots">
            {detail.mots.slice(0, 8).map((m) => {
              const suivi = themes.includes(m);
              return (
                <button key={m} className={`mot-radar ${suivi ? 'actif' : ''}`} onClick={() => onBasculer('theme', m, !suivi)}>
                  {suivi ? <IEtoile width={11} height={11} /> : <IPlus width={11} height={11} />}
                  {m}
                </button>
              );
            })}
          </div>
        </>
      )}
      <h3>{t('Jeux semblables')}</h3>
      {jeu.semblables === null ? (
        <p className="attenue">{t('Pas encore cherchés (une fois par jour pour les jeunes jeux).')}</p>
      ) : !detail?.semblables.length ? (
        <p className="attenue">{t('Aucun jeu avec les mêmes mots dans le titre.')}</p>
      ) : (
        <ul className="fiche-semblables">
          {detail.semblables.map((s) => (
            <li key={s.id}>
              <a href={lien(s.placeId)} target="_blank" rel="noreferrer">
                {s.nom}
              </a>
              <span>{nombre(s.joueurs)}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

/** Courbe des joueurs (jeu : résumés par jour puis relevés détaillés ; thème : somme de ses jeux à chaque relevé). */
function Courbe({ pts }: { pts: [number, number][] | null }) {
  if (!pts) return <div className="courbe-radar vide">…</div>;
  if (pts.length < 2) return <div className="courbe-radar vide">{t('La courbe apparaît après quelques relevés.')}</div>;
  const L = 300;
  const H = 110;
  const t0 = pts[0][0];
  const t1 = pts.at(-1)![0];
  const max = Math.max(...pts.map((p) => p[1]), 1);
  const x = (tt: number) => ((tt - t0) / Math.max(1, t1 - t0)) * L;
  const y = (v: number) => H - 6 - (v / max) * (H - 14);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  const jours = Math.max(1, Math.round((t1 - t0) / JOUR));
  return (
    <div className="courbe-radar">
      <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none">
        <path d={`${d} L${L},${H} L0,${H} Z`} className="aire" />
        <path d={d} className="trait" />
      </svg>
      <div className="legende">
        <span>{t('max {n}', { n: nombre(max) })}</span>
        <span>{jours <= 1 ? t('dernières heures') : t('{n} derniers jours', { n: jours })}</span>
      </div>
    </div>
  );
}

/** Icônes des plus gros jeux d'un thème, empilées. */
function PileIcones({ icones }: { icones: string[] }) {
  if (!icones.length) return <span className="icone-vide" />;
  return (
    <span className="pile-icones">
      {icones.slice(0, 3).map((src) => (
        <img key={src} src={src} alt="" loading="lazy" />
      ))}
    </span>
  );
}

/** Croissance en % (verte / rouge), « trop tôt » si inconnue. */
function Pourcent({ v, aide }: { v: number | null; aide: string }) {
  if (v === null)
    return (
      <span className="attenue" title={aide}>
        {t('trop tôt')}
      </span>
    );
  const c = Math.round(v);
  return (
    <span className={c > 0 ? 'hausse' : c < 0 ? 'baisse' : ''}>
      {c > 0 ? '+' : ''}
      {c} %
    </span>
  );
}

const AIDE_24H = 'Il faut un relevé à la même heure hier (Lupo ouvert hier à cette heure-ci).';
const AIDE_7J = 'Il faut au moins 2 jours complets récents et 2 plus anciens (jours −10 à −4).';

function TableauThemes({
  themes,
  liste,
  choisi,
  entete,
  onChoisir,
  onBasculer,
}: {
  themes: ThemeTendance[] | null;
  liste: ThemeTendance[];
  choisi: string | null;
  entete: (c: ColTheme, libelle: string, aide?: string, classe?: string) => ReactNode;
  onChoisir: (th: ThemeTendance) => void;
  onBasculer: Basculer;
}) {
  if (!themes) return <div className="radar-vide">…</div>;
  if (!liste.length)
    return (
      <div className="radar-vide">
        <h2>{themes.length ? t('Aucun thème avec ces filtres') : t('Pas encore de thèmes')}</h2>
        <p>{t('Un thème regroupe les jeux suivis qui ont le même mot dans le titre (au moins 3 jeux).')}</p>
      </div>
    );
  return (
    <table>
      <thead>
        <tr>
          {entete('nom', t('Thème'), t('Un mot du titre, ou deux mots qui se suivent (« tower defense »)'), 'col-jeu')}
          {entete('jeux', t('Jeux'), t('Jeux suivis par le radar qui ont ces mots dans le titre'))}
          {entete('joueurs', t('Joueurs'), t('Joueurs connectés en ce moment, tous les jeux du thème'))}
          {entete('c24', t('24 h'), t('Joueurs maintenant ÷ même heure hier, jeux relevés aux deux moments (+ jeux sortis depuis)'))}
          {entete(
            'c7',
            t('7 jours'),
            t(
              '3 derniers jours complets ÷ jours −10 à −4, jeux relevés aux deux périodes (+ jeux sortis depuis). Tant qu’elle manque, le tri prend 24 h puis l’élan.',
            ),
          )}
          {entete('elan', t('Élan'), t('Visites par heure ces dernières heures ÷ moyenne depuis la création, pour tout le thème'))}
          {entete('jeunes', t('Récents'), t('Jeux de moins de 30 jours dans le thème, et leur part des joueurs'))}
          {entete('n1', t('N°1'), t('Part des joueurs du thème qui jouent au plus gros jeu'))}
        </tr>
      </thead>
      <tbody>
        {liste.map((th) => (
          <tr key={th.cle} className={choisi === th.cle ? 'choisi' : ''} onClick={() => onChoisir(th)}>
            <td className="col-jeu">
              <div className="jeu-radar">
                <Etoile
                  actif={th.suivi}
                  titre={th.suivi ? t('Ne plus suivre ce thème') : t('Suivre ce thème : le radar te prévient quand il monte')}
                  onClick={() => onBasculer('theme', th.cle, !th.suivi)}
                />
                <PileIcones icones={th.icones} />
                <div>
                  <div className="nom mot-theme">{th.cle}</div>
                  <div className="createur">
                    {t('n°1 : {nom}', { nom: th.n1.nom })}
                    <Fondus aussi={th.aussi} />
                  </div>
                </div>
              </div>
            </td>
            <td className="nombre">{th.jeux}</td>
            <td className="nombre">{nombre(th.joueurs)}</td>
            <td className="nombre">
              <Pourcent v={th.croissance24} aide={t(AIDE_24H)} />
            </td>
            <td className="nombre">
              <Pourcent v={th.croissance7} aide={t(AIDE_7J)} />
            </td>
            <td className="nombre">
              <Elan elan={th.elan} />
            </td>
            <td
              className="nombre"
              title={t('{n} jeux de moins de 30 jours : {p} % des joueurs du thème', { n: th.jeunes, p: Math.round(th.partJeunes * 100) })}
            >
              {th.jeunes ? (
                <>
                  {th.jeunes} <span className="attenue">· {Math.round(th.partJeunes * 100)} %</span>
                </>
              ) : (
                <span className="attenue">—</span>
              )}
            </td>
            <td className="nombre">
              <span className={th.partN1 > 0.8 ? 'sature' : ''}>{Math.round(th.partN1 * 100)} %</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TableauCreateurs({
  createurs,
  liste,
  choisi,
  entete,
  onChoisir,
  onBasculer,
}: {
  createurs: CreateurRadar[] | null;
  liste: CreateurRadar[];
  choisi: string | null;
  entete: (c: ColCreateur, libelle: string, aide?: string, classe?: string) => ReactNode;
  onChoisir: (c: CreateurRadar) => void;
  onBasculer: Basculer;
}) {
  if (!createurs) return <div className="radar-vide">…</div>;
  if (!liste.length)
    return (
      <div className="radar-vide">
        <h2>{t('Aucun studio avec ces filtres')}</h2>
        <p>{t('Les studios viennent des jeux relevés par le radar : la liste s’allonge à chaque relevé.')}</p>
      </div>
    );
  return (
    <table>
      <thead>
        <tr>
          {entete('nom', t('Studio'), undefined, 'col-jeu')}
          {entete('succes', t('Succès'), t('Jeux vus à 1 000 joueurs ou plus, ou à 10 millions de visites'))}
          {entete('jeux', t('Jeux'), t('Jeux de ce studio connus du radar'))}
          {entete('joueurs', t('Joueurs'), t('Joueurs connectés en ce moment, tous ses jeux'))}
          {entete('record', t('Record'), t('Plus haut nombre de joueurs vu sur un de ses jeux'))}
          {entete('nouveaux', t('Nouveaux'), t('Jeux créés ces 30 derniers jours'))}
          {entete('dernier', t('Dernier jeu'), t('Âge de son jeu le plus récent'))}
        </tr>
      </thead>
      <tbody>
        {liste.map((c) => (
          <tr key={c.cle} className={choisi === c.cle ? 'choisi' : ''} onClick={() => onChoisir(c)}>
            <td className="col-jeu">
              <div className="jeu-radar">
                <Etoile
                  actif={c.suivi}
                  titre={c.suivi ? t('Ne plus suivre ce studio') : t('Suivre ce studio : le radar te prévient quand il sort un jeu')}
                  onClick={() => onBasculer('createur', c.cle, !c.suivi)}
                />
                {c.meilleur.icone ? <img src={c.meilleur.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
                <div>
                  <div className="nom">{c.nom}</div>
                  <div className="createur">{[c.type === 'Group' ? t('Studio') : t('Joueur'), c.meilleur.nom].join(' · ')}</div>
                </div>
              </div>
            </td>
            <td className="nombre">{c.succes ? <strong className={c.succes >= 2 ? 'hausse' : ''}>{c.succes}</strong> : <span className="attenue">0</span>}</td>
            <td className="nombre">{c.jeux}</td>
            <td className="nombre">{nombre(c.joueurs)}</td>
            <td className="nombre">{court(c.record)}</td>
            <td className="nombre">{c.nouveaux ? <span className="hausse">{c.nouveaux}</span> : <span className="attenue">—</span>}</td>
            <td className="nombre" title={c.dernier?.nom}>
              {c.dernier ? age(c.dernier.cree) : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Liste de jeux dans une fiche (thème, studio) : clic = fiche du jeu. */
function ListeJeux({ jeux, info, onJeu }: { jeux: LigneRadar[]; info: (l: LigneRadar) => ReactNode | string; onJeu: (l: LigneRadar) => void }) {
  return (
    <ul className="fiche-jeux">
      {jeux.map((l) => (
        <li key={l.id}>
          <button onClick={() => onJeu(l)} title={l.nom}>
            {l.icone ? <img src={l.icone} alt="" loading="lazy" /> : <span className="icone-vide" />}
            <span className="nom">
              {l.nom}
              {l.cree > Date.now() - 7 * JOUR && <span className="badge-radar neuf">{t('nouveau')}</span>}
            </span>
            <span className="info">{info(l)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const TENDANCES_YT: Record<VideosTheme['tendance'], { texte: string; classe: string; aide: string }> = {
  forte: { texte: 'Très active', classe: 'hausse', aide: '50 vidéos ou plus en moins de 14 jours : on en parle beaucoup.' },
  monte: { texte: 'Monte', classe: 'hausse', aide: 'Au moins 1,5 fois plus de vidéos cette semaine que la semaine d’avant.' },
  stable: { texte: 'Stable', classe: '', aide: 'À peu près autant de vidéos cette semaine que la semaine d’avant.' },
  baisse: { texte: 'Baisse', classe: 'baisse', aide: 'Nettement moins de vidéos cette semaine que la semaine d’avant.' },
  calme: { texte: 'Calme', classe: 'attenue', aide: 'Moins de 4 vidéos en 14 jours.' },
};

/** « 34+ en 17 h » / « 34+ en 3 j » : recherche pleine, vidéos gardées sur la période couverte par les 50 plus récentes. */
function cinquantePlus(n: number, jours: number): string {
  return jours < 1 ? t('{v}+ en {n} h', { v: n, n: Math.max(1, Math.round(jours * 24)) }) : t('{v}+ en {n} j', { v: n, n: Math.round(jours) });
}

/** Résumé Gemini : « **gras** » affiché en gras, le reste tel quel (retours à la ligne gardés par le CSS). */
function TexteGras({ texte }: { texte: string }) {
  // Sans l'en-tête des anciens résumés, et sans les « *italique* » (astérisques seuls).
  const propre = texte.replace(/^Vidéo https:\S+ regardée par Gemini[^\n]*\n+/, '').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
  return <>{propre.split('**').map((m, i) => (i % 2 ? <strong key={i}>{m}</strong> : m))}</>;
}

/**
 * Élan YouTube d'un thème : chiffres lus sur YouTube (aucune vidéo regardée), gardés 12 h. Cherché seulement sur demande,
 * ou tout seul pour un thème suivi. « Pourquoi ça plaît ? » = Gemini regarde une vidéo, seulement au clic.
 */
function VideosDuTheme({
  cle,
  suivi,
  jeux,
  onDonnees,
}: {
  cle: string;
  suivi: boolean;
  /** Noms des plus gros jeux du thème (null tant que la fiche les lit) : la recherche garde les vidéos qui en parlent. */
  jeux: string[] | null;
  onDonnees: (v: VideosTheme | null) => void;
}) {
  const jeuxRef = useRef(jeux);
  jeuxRef.current = jeux;
  const [rep, setRep] = useState<ReponseVideosTheme | null>(null);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState('');
  const [resumes, setResumes] = useState<Record<string, string>>({});
  const [resumeEnCours, setResumeEnCours] = useState<Record<string, boolean>>({});
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [tout, setTout] = useState(false);
  const charger = useCallback(
    (chercher?: 'si-vieux' | 'forcer') => {
      setErreur('');
      if (chercher) setCharge(true);
      api.videosThemeRadar(cle, chercher, jeuxRef.current ?? []).then(
        (r) => {
          setRep(r);
          setResumes((x) => ({ ...r.resumes, ...x }));
          onDonnees(r.donnees);
          setCharge(false);
        },
        (e) => {
          setErreur(messageErreur(e));
          setCharge(false);
        },
      );
    },
    [cle, onDonnees],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: remis à zéro quand le thème change
  useEffect(() => {
    setRep(null);
    setResumes({});
    setOuvert(null);
    setTout(false);
  }, [cle]);
  // Relevé gardé tout de suite ; thème suivi : recherche si le relevé est vieux, une fois les jeux du thème connus.
  const jeuxPrets = jeux !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: relu quand le thème change ou que ses jeux arrivent (pas quand on le suit)
  useEffect(() => {
    charger(suivi && jeuxPrets ? 'si-vieux' : undefined);
  }, [cle, jeuxPrets]);
  const resumer = (id: string) => {
    setOuvert(id);
    if (resumes[id] || resumeEnCours[id]) return;
    setResumeEnCours((x) => ({ ...x, [id]: true }));
    api
      .resumerVideoRadar(cle, id)
      .then(
        (texte) => setResumes((x) => ({ ...x, [id]: texte })),
        (e) => setResumes((x) => ({ ...x, [id]: messageErreur(e) })),
      )
      .finally(() => setResumeEnCours((x) => ({ ...x, [id]: false })));
  };
  const d = rep?.donnees ?? null;
  const tend = d ? (TENDANCES_YT[d.tendance] ?? TENDANCES_YT.stable) : null;
  const AIDE_QUOTA = t('2 recherches YouTube (environ 2 % du quota gratuit du jour), gardées 12 h. Aucune vidéo n’est regardée.');
  return (
    <>
      <h3 className="titre-videos">
        {t('YouTube')}
        {d && rep?.cleYoutube && (
          <button
            className="bouton-icone"
            disabled={charge}
            title={`${t('Relire sur YouTube')} (${depuis(d.releve)}). ${AIDE_QUOTA}`}
            onClick={() => charger('forcer')}
          >
            <ISync width={13} height={13} />
          </button>
        )}
      </h3>
      {erreur && <p className="erreur-texte fiche-note">{erreur}</p>}
      {!rep ? (
        <p className="attenue">…</p>
      ) : charge && !d ? (
        <p className="attenue">{t('Recherche sur YouTube…')}</p>
      ) : !d ? (
        rep.cleYoutube ? (
          <div className="fiche-actions">
            <button className="bouton" title={AIDE_QUOTA} onClick={() => charger('forcer')}>
              <ILecture width={14} height={14} />
              {t('Voir l’élan sur YouTube')}
            </button>
          </div>
        ) : (
          <p className="attenue fiche-note">{t('Active « YouTube » dans Réglages → Services (clé gratuite) pour voir si on parle de ce thème sur YouTube.')}</p>
        )
      ) : (
        <>
          <dl className="fiche-chiffres">
            <dt>{t('Tendance')}</dt>
            <dd className={tend!.classe} title={t(tend!.aide)}>
              {t(tend!.texte)}
            </dd>
            <dt title={t('Vidéos sur ce thème publiées ces 14 derniers jours (recherche « {mots} »)', { mots: d.mots })}>{t('Vidéos récentes')}</dt>
            <dd>{d.plein ? cinquantePlus(d.recentes, d.joursCouverts) : t('{a} cette semaine · {b} avant', { a: d.n7, b: d.avant })}</dd>
            <dt title={t('Vues des vidéos publiées ces 7 derniers jours')}>{t('Vues (7 j)')}</dt>
            <dd>{court(d.vues7)}</dd>
            <dt title={t('Beaucoup de chaînes différentes : la vague ne vient pas d’un seul vidéaste')}>{t('Chaînes')}</dt>
            <dd>{d.chaines}</dd>
          </dl>
          {!!d.horsSujet && (
            <p
              className="attenue fiche-note"
              title={t(
                'Gardées : les vidéos qui citent un jeu du thème (titre, tags, description), ou qui ont les mots du thème dans le titre en catégorie « Jeux vidéo ». Les chiffres ne comptent que celles-là.',
              )}
            >
              {t('{n} vidéos hors sujet écartées', { n: d.horsSujet })}
            </p>
          )}
          {!d.videos.length ? (
            <p className="attenue">{t('Aucune vidéo trouvée.')}</p>
          ) : (
            <ul className="fiche-videos">
              {d.videos.slice(0, tout ? 12 : 5).map((v) => (
                <li key={v.id}>
                  <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" title={v.titre}>
                    <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy" />
                    <span className="texte">
                      <span className="nom">{v.titre}</span>
                      {v.jeu && <span className="jeu-video">{t('Jeu : {nom}', { nom: v.jeu })}</span>}
                      {/* Vues par jour d'abord : si la ligne est coupée, c'est la chaîne qui disparaît. */}
                      <span className="info" title={`${v.chaine} · ${v.duree}`}>
                        <span className="hausse">{t('{n}/j', { n: court(v.parJour) })}</span> · {t('{n} vues', { n: court(v.vues) })} · {age(v.publie)} ·{' '}
                        {v.chaine}
                      </span>
                    </span>
                  </a>
                  {rep.cleGemini && (
                    <button
                      className={`lien-resume ${ouvert === v.id ? 'actif' : ''}`}
                      title={t('Gemini regarde les 10 premières minutes et explique pourquoi le jeu plaît (gratuit avec « Gemini pour les vidéos »).')}
                      onClick={() => (ouvert === v.id ? setOuvert(null) : resumer(v.id))}
                    >
                      <IEtincelle width={12} height={12} />
                      {t('Pourquoi ça plaît ?')}
                    </button>
                  )}
                  {ouvert === v.id && (
                    <div className="resume-video">
                      {resumeEnCours[v.id] ? t('Gemini regarde la vidéo… (jusqu’à une minute)') : <TexteGras texte={resumes[v.id] ?? ''} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {d.videos.length > 5 && (
            <button className="lien-resume" onClick={() => setTout(!tout)}>
              {tout ? t('Moins de vidéos') : t('Voir les {n} vidéos', { n: d.videos.length })}
            </button>
          )}
        </>
      )}
    </>
  );
}

/** Fiche d'un thème : courbe (somme de ses jeux), chiffres, jeux du thème, « Surfer la vague ». */
function FicheTheme({
  cle,
  theme,
  suivi,
  depuisEtoile,
  parId,
  onJeu,
  onVoirTout,
  onBasculer,
  onPlan,
  onFermer,
}: {
  cle: string;
  theme: ThemeTendance | undefined;
  suivi: boolean;
  depuisEtoile: { ratio: number; base: number } | undefined;
  parId: Map<number, LigneRadar>;
  onJeu: (l: LigneRadar) => void;
  onVoirTout: () => void;
  onBasculer: Basculer;
  onPlan: OnPlan;
  onFermer: () => void;
}) {
  const [detail, setDetail] = useState<DetailThemeRadar | null>(null);
  const [videos, setVideos] = useState<VideosTheme | null>(null);
  useEffect(() => {
    setDetail(null);
    setVideos(null);
    void api.detailThemeRadar(cle).then(setDetail, () => setDetail({ cle, mots: [], jeux: [], courbe: [], jeuxCourbe: 0 }));
  }, [cle]);
  const jeux = (detail?.jeux ?? []).map((id) => parId.get(id)).filter((l): l is LigneRadar => !!l);
  const joueurs = theme?.joueurs ?? jeux.reduce((s, l) => s + l.joueurs, 0);
  const icone = theme?.n1.icone ?? jeux[0]?.icone;
  return (
    <aside className="fiche-radar">
      <div className="fiche-tete">
        {icone ? <img src={icone} alt="" /> : <span className="icone-vide" />}
        <div>
          <h2 className="mot-theme">{cle}</h2>
          <div className="createur">
            {t('Thème · {n} jeux', { n: theme?.jeux ?? jeux.length })}
            <Fondus aussi={theme?.aussi} />
          </div>
        </div>
        <Etoile
          actif={suivi}
          titre={suivi ? t('Ne plus suivre ce thème') : t('Suivre ce thème : le radar te prévient quand il monte')}
          onClick={() => onBasculer('theme', cle, !suivi)}
        />
        <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
          <IX />
        </button>
      </div>
      <div className="fiche-actions">
        <button className="bouton" title={t('Vue Tous, filtrée sur ce mot')} onClick={onVoirTout}>
          <ILoupe width={14} height={14} />
          {t('Voir les jeux')}
        </button>
        <PlanVague
          demande={() => demandeTheme(cle, theme, jeux, videos)}
          aide={t(
            'Un agent analyse ce thème (concurrents, phase, part du n°1, alternatives, noms) et te propose un plan pour sortir vite un jeu de ce thème qui a une vraie différence.',
          )}
          onPlan={onPlan}
        />
      </div>
      <Courbe pts={detail && detail.courbe} />
      {detail && detail.jeuxCourbe < jeux.length && (
        <p className="attenue fiche-note">
          {t('Courbe : {n} jeux sur {total} (ceux découverts plus tard n’y sont pas, sinon leur arrivée ferait un faux saut).', {
            n: detail.jeuxCourbe,
            total: jeux.length,
          })}
        </p>
      )}
      <dl className="fiche-chiffres">
        <dt>{t('Joueurs')}</dt>
        <dd>{nombre(joueurs)}</dd>
        <dt title={t('Joueurs maintenant ÷ même heure hier, jeux relevés aux deux moments (+ jeux sortis depuis)')}>{t('24 h')}</dt>
        <dd>
          <Pourcent v={theme?.croissance24 ?? null} aide={t(AIDE_24H)} />
        </dd>
        <dt title={t('3 derniers jours complets ÷ jours −10 à −4')}>{t('7 jours')}</dt>
        <dd>
          <Pourcent v={theme?.croissance7 ?? null} aide={t(AIDE_7J)} />
        </dd>
        <dt>{t('Élan')}</dt>
        <dd>
          <Elan elan={theme?.elan ?? null} />
        </dd>
        {theme && (
          <>
            <dt title={t('Jeux de moins de 30 jours : d’autres créateurs se lancent sur le thème')}>{t('Jeux récents')}</dt>
            <dd>{t('{n} ({p} % des joueurs)', { n: theme.jeunes, p: Math.round(theme.partJeunes * 100) })}</dd>
            <dt>{t('Part du n°1')}</dt>
            <dd className={theme.partN1 > 0.8 ? 'suspect' : ''}>{Math.round(theme.partN1 * 100)} %</dd>
          </>
        )}
        {depuisEtoile && (
          <>
            <dt title={t('{n} joueurs à l’ajout', { n: nombre(depuisEtoile.base) })}>{t('Depuis l’étoile')}</dt>
            <dd>
              <Ratio r={depuisEtoile.ratio} />
            </dd>
          </>
        )}
      </dl>
      <VideosDuTheme cle={cle} suivi={suivi} jeux={detail ? jeux.slice(0, 15).map((l) => l.nom) : null} onDonnees={setVideos} />
      <h3>{t('Jeux du thème')}</h3>
      {!detail ? (
        <p className="attenue">…</p>
      ) : !jeux.length ? (
        <p className="attenue">{t('Aucun jeu suivi n’a ces mots dans le titre.')}</p>
      ) : (
        <ListeJeux
          jeux={jeux.slice(0, 40)}
          onJeu={onJeu}
          info={(l) => (
            <>
              {nombre(l.joueurs)}
              {l.elan !== null && (
                <>
                  {' '}
                  <Elan elan={l.elan} />
                </>
              )}
            </>
          )}
        />
      )}
    </aside>
  );
}

/** Fiche d'un studio : ses chiffres et tous ses jeux connus, les plus récents d'abord. */
function FicheCreateur({
  cle,
  createur,
  suivi,
  onJeu,
  onBasculer,
  onFermer,
}: {
  cle: string;
  createur: CreateurRadar | undefined;
  suivi: boolean;
  onJeu: (l: LigneRadar) => void;
  onBasculer: Basculer;
  onFermer: () => void;
}) {
  const [detail, setDetail] = useState<DetailCreateurRadar | null>(null);
  useEffect(() => {
    setDetail(null);
    void api.detailCreateurRadar(cle).then(setDetail, (e) => setDetail({ cle, jeux: [], erreur: messageErreur(e) }));
  }, [cle]);
  const jeux = detail?.jeux ?? [];
  const nom = createur?.nom || jeux.find((l) => l.createur)?.createur || t('Studio');
  const succes = jeux.filter(estSucces).length;
  const record = Math.max(0, ...jeux.map((l) => Math.max(l.record, l.joueurs)));
  const recents = jeux.filter((l) => l.cree > Date.now() - 30 * JOUR).length;
  const meilleur = [...jeux].sort((a, b) => b.joueurs - a.joueurs)[0];
  const icone = createur?.meilleur.icone ?? meilleur?.icone;
  return (
    <aside className="fiche-radar">
      <div className="fiche-tete">
        {icone ? <img src={icone} alt="" /> : <span className="icone-vide" />}
        <div>
          <h2>{nom}</h2>
          <div className="createur">{cle.startsWith('Group:') ? t('Studio (groupe Roblox)') : t('Joueur créateur')}</div>
        </div>
        <Etoile
          actif={suivi}
          titre={suivi ? t('Ne plus suivre ce studio') : t('Suivre ce studio : le radar te prévient quand il sort un jeu')}
          onClick={() => onBasculer('createur', cle, !suivi)}
        />
        <button className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
          <IX />
        </button>
      </div>
      <div className="fiche-actions">
        <a className="bouton" href={lienCreateur(cle)} target="_blank" rel="noreferrer">
          <IExterne width={14} height={14} />
          {t('Ouvrir sur Roblox')}
        </a>
        <button
          className={`bouton ${suivi ? '' : 'principal'}`}
          title={t('Le radar relit sa liste de jeux à chaque relevé et te prévient quand un nouveau jeu sort.')}
          onClick={() => onBasculer('createur', cle, !suivi)}
        >
          <IEquipe width={14} height={14} />
          {suivi ? t('Studio suivi') : t('Suivre ce studio')}
        </button>
      </div>
      {!detail ? (
        <div className="courbe-radar vide">{t('Lecture de ses jeux sur Roblox…')}</div>
      ) : (
        <dl className="fiche-chiffres">
          <dt>{t('Jeux publics')}</dt>
          <dd>{jeux.length >= 100 ? '100+' : jeux.length}</dd>
          <dt title={t('Jeux vus à 1 000 joueurs ou plus, ou à 10 millions de visites')}>{t('Succès')}</dt>
          <dd className={succes >= 2 ? 'hausse' : ''}>{succes}</dd>
          <dt>{t('Joueurs')}</dt>
          <dd>{nombre(jeux.reduce((s, l) => s + l.joueurs, 0))}</dd>
          <dt title={t('Plus haut nombre de joueurs vu sur un de ses jeux')}>{t('Record')}</dt>
          <dd>{nombre(record)}</dd>
          <dt>{t('Visites')}</dt>
          <dd>{court(jeux.reduce((s, l) => s + l.visites, 0))}</dd>
          <dt>{t('Jeux de moins de 30 jours')}</dt>
          <dd className={recents ? 'hausse' : ''}>{recents}</dd>
        </dl>
      )}
      {detail?.erreur && (
        <p className="attenue fiche-note">{t('Liste pas relue sur Roblox ({e}) : jeux déjà connus du radar seulement.', { e: detail.erreur })}</p>
      )}
      <h3>{t('Ses jeux, les plus récents d’abord')}</h3>
      {detail && !jeux.length ? (
        <p className="attenue">{t('Aucun jeu public trouvé.')}</p>
      ) : (
        <ListeJeux
          jeux={jeux.slice(0, 60)}
          onJeu={onJeu}
          info={(l) => (
            <>
              <span className="attenue">{age(l.cree)}</span> {court(l.joueurs)}
            </>
          )}
        />
      )}
    </aside>
  );
}
