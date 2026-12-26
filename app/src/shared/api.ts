// Contrat entre le processus principal (Node) et l'interface (React).
import type { BaisseStat, ErreurJoueurs, EtatErreurs, EtatStats } from './stats';
import type { BilanRoutage, ResultatRoutage } from './routage';
import type { EtatPubs, MiniaturesJeu } from './pubs';
import type { DatePrevue, DescriptionJeu, EtatAnnonces, RappelAnnonce } from './annonces';

export type TypeAsset = 'modele' | 'image' | 'son' | 'musique' | 'script' | 'autre';

/** Une entrée du journal d'erreurs (`journal.log`). `source` = main | interface. */
export interface EntreeJournal {
  date: string;
  source: string;
  niveau: string;
  message: string;
}

export interface Asset {
  id: string;
  nom: string;
  type: TypeAsset;
  fichier: string;
  miniature?: string;
  tags: string[];
  source?: string;
  robloxId?: string;
  creeLe: string;
  utiliseDans: string[];
}

// ---------- Inspirations (exemples d'interfaces et de modèles 3D rangés par genre de jeu) ----------

export const GENRES_JEU = ['Simulateur', 'Action', 'Tycoon', 'Obstacle', 'Combat', 'RPG', 'Horreur', 'Autre'] as const;
export type GenreJeu = (typeof GENRES_JEU)[number];
export type TypeInspiration = 'interface' | 'modele3d' | 'autre';

export interface Inspiration {
  id: string;
  nom: string;
  type: TypeInspiration;
  genre: GenreJeu;
  tags: string[];
  note?: string;
  /** Capture, relative au dossier Inspirations. */
  image: string;
  /** « capture » = référence d'un autre jeu (l'agent la refait) ; « monjeu » = vrais fichiers gardés (copie exacte possible). */
  source: { sorte: 'capture' } | { sorte: 'monjeu'; projet: string; chemin?: string; asset?: string };
  /** Fichiers réels d'un exemple « monjeu », relatifs au dossier Inspirations. */
  fichiers?: string[];
  creeLe: string;
}

/** Exemple proposé par l'agent avant de créer (carte « exemples » du chat). */
/** D'où vient un exemple (petits onglets de la carte) : onglet Images, Assets d'un de mes jeux, Inspirations. */
export type SourceExemple = 'images' | 'assets' | 'inspirations';
export interface OptionExemple {
  /** Id de l'Inspiration, `jeu:…` (asset d'un de mes jeux) ou `img:…` (document de l'onglet Images). */
  id: string;
  source: SourceExemple;
  nom: string;
  genre: GenreJeu | null;
  /** Vignette en data URL. */
  image?: string;
  /** Nom du jeu d'où vient l'exemple (vrais fichiers gardés). */
  monJeu?: string;
  note?: string;
}
/** « maquette » : `exemple` = id d'une maquette dessinée par une IA d'images (voir `Maquette`). */
export type ModeExemple = 'copier' | 'modifier' | 'reutiliser' | 'maquette' | 'aucun';

/** Maquette à dessiner avant de créer : écran complet (interface) ou planche de 4 vues (modèle 3D). */
export interface DemandeMaquette {
  type: TypeInspiration;
  description: string;
  /** Modèle 3D : style choisi sur la carte (sinon celui du jeu). */
  style?: Style3D;
  /** Corriger la maquette `depuis` : seulement ce qui change. */
  correction?: string;
  depuis?: string;
}
export interface Maquette {
  id: string;
  /** Aperçu en data URL. */
  image: string;
}

// ---------- Styles 3D (un par projet : tous les modèles du jeu se ressemblent) ----------

/** Dans l'ordre de la carte : Studs d'abord (le plus courant sur Roblox, proposé par défaut). */
export const STYLES_3D = ['studs', 'lowpoly', 'voxel', 'blocky', 'cartoon'] as const;
export type Style3D = (typeof STYLES_3D)[number];
export const NOMS_STYLES_3D: Record<Style3D, string> = { studs: 'Studs', lowpoly: 'Low poly', voxel: 'Voxel', blocky: 'Blocky', cartoon: 'Cartoon' };
/** Une ligne pour l'utilisateur (infobulle de la vignette). */
export const DESCRIPTIONS_STYLES_3D: Record<Style3D, string> = {
  studs: 'Blocs à plots carrés en relief, le look Roblox classique',
  lowpoly: 'Formes simples à facettes, couleurs unies',
  voxel: 'Petits cubes de couleur, comme du pixel art en 3D',
  blocky: 'Blocs lisses aux bords arrondis, plastique façon Roblox',
  cartoon: 'Formes rondes et gonflées, couleurs vives',
};
/** Vignette d'un style dans la carte de choix (même coffre rendu dans chaque style). */
export interface OptionStyle3D {
  id: Style3D;
  nom: string;
  description: string;
  /** Data URL de la vignette. */
  image?: string;
}

// ---------- Direction artistique (DA) du jeu : forme (style 3D) + thème, pour TOUT ce qui se voit ----------

/** DA du projet : forme dans `.logiciel/style3d.json`, le reste dans `.logiciel/da.json`. Complète = forme + thème. */
export interface DaJeu {
  forme: Style3D | null;
  theme: string | null;
  /** 3 à 6 couleurs #rrggbb (dominante, secondaire, accent, sombre, clair). Vide = l'agent la choisit. */
  palette: string[];
  /** Une ou deux phrases : matières, lumière, motifs, police, créatures. */
  ambiance?: string;
  /** Écarts voulus par l'utilisateur (« interface futuriste malgré le moyen-âge »). */
  ecarts?: string;
}
/** Proposition de l'agent sur la carte (« Surfer la vague » : d'après le jeu qui monte). */
export interface PropositionDa {
  forme?: Style3D;
  theme?: string;
  palette?: string[];
  ambiance?: string;
  raison?: string;
}
/** Thèmes proposés en pastilles sur la carte (le texte libre reste possible). */
export const THEMES_DA: { nom: string; palette: string[]; ambiance: string }[] = [
  // Ordre des couleurs = rôles : dominante, secondaire, accent, sombre, clair, (en plus).
  {
    nom: 'Moyen-âge',
    palette: ['#7a5232', '#8f9198', '#a83232', '#2b2622', '#e8d9b5', '#d9a83a'],
    ambiance: 'bois, pierre, fer forgé, bannières et blasons ; lumière chaude de torches ; police Oswald ou Luckiest Guy ; chevaliers, squelettes, dragons',
  },
  {
    nom: 'Fantasy',
    palette: ['#5b3fa8', '#3fa86b', '#e8c45a', '#241a3a', '#f2ecff', '#4fc3e8'],
    ambiance: 'cristaux, runes lumineuses, champignons géants, bois clair ; ciel coloré ; police Fredoka One ; fées, slimes, golems',
  },
  {
    nom: 'Futuriste',
    palette: ['#2b3040', '#20e0ff', '#ff3dd1', '#14161f', '#e8f0ff'],
    ambiance: 'métal sombre, verre, bandes lumineuses néon ; nuit ou intérieur ; police Montserrat ou Oswald ; robots, drones',
  },
  {
    nom: 'Espace',
    palette: ['#3a3f6b', '#7fe3ff', '#ff9a3c', '#0d1030', '#f2f2f7'],
    ambiance: 'coques de vaisseau, planètes, cratères ; ciel étoilé ; police Montserrat ; aliens, astronautes',
  },
  {
    nom: 'Bonbons',
    palette: ['#ff7eb6', '#7ed6ff', '#ffe066', '#8a3a6a', '#fff4fa', '#9dff8a'],
    ambiance: "sucre d'orge, guimauve, glaçage brillant ; lumière douce et vive ; police Fredoka One ; bonbons vivants, oursons",
  },
  {
    nom: 'Horreur',
    palette: ['#3d4a3f', '#5a5f66', '#8a1c1c', '#1b1d1f', '#c9b98a'],
    ambiance: 'bois pourri, brouillard épais, lumières rares qui grésillent ; nuit ; police Creepster ; monstres, ombres',
  },
  {
    nom: 'Pirates',
    palette: ['#8a5a34', '#1f6f8b', '#e8c45a', '#2a1f1a', '#f2e3c2'],
    ambiance: 'bois de navire, cordages, sable, coffres ; soleil et mer turquoise ; police Luckiest Guy ; pirates, requins, crabes',
  },
  {
    nom: 'Nature',
    palette: ['#4f9a3a', '#8a6a42', '#f2d04a', '#2e4a2a', '#eaf5d8', '#7fc8e8'],
    ambiance: 'herbe, arbres, rochers, rivières ; lumière de jour douce ; police Nunito ou Fredoka One ; animaux',
  },
];

/** Interface ou modèle 3D fait dans un de mes jeux (onglet Assets), proposé tout seul dans les Inspirations. */
export interface CreationMonJeu {
  projet: string;
  projetNom: string;
  asset: string;
  nom: string;
  type: TypeInspiration;
  /** Vignette en data URL (absente si l'asset n'a pas encore d'image). */
  vignette?: string;
  /** Genre noté pour ce jeu (null = pas encore déduit). */
  genre: GenreJeu | null;
  /** Id de l'Inspiration déjà faite à partir de cet asset. */
  inspiration?: string;
}

// ---------- Assets du projet (onglet Assets : états, révisions, validation avant Roblox) ----------

export type TypeAssetProjet = 'modele' | 'image' | 'son' | 'musique' | 'animation' | 'interface';

/**
 * en_cours = fabrication en route ; brouillon = produit, jamais soumis (se supprime, ne s'accepte pas) ;
 * a_valider = l'agent attend Accepter / Refaire ; valide = accepté ; refuse = « Refaire » demandé (gardé dans l'historique) ;
 * echec = problème technique (jamais un refus).
 */
export type EtatRevision = 'en_cours' | 'brouillon' | 'a_valider' | 'valide' | 'refuse' | 'echec';

export interface RevisionAsset {
  n: number;
  date: string; // ISO
  etat: EtatRevision;
  /** Copie gardée pour l'historique, relative au projet (`.logiciel/assets/<id>/r<n>.<ext>`). */
  fichier?: string;
  /** Fichier de travail d'où vient la révision (relatif au projet). */
  original?: string;
  miniature?: string; // relative au projet
  qui?: string; // « Claude #2 »
  outil?: string; // meshy, elevenlabs, openai, gemini, fichier…
  prompt?: string;
  /** Prompt réellement envoyé au service quand Lupo l'a amélioré (anglais, DA du jeu). */
  promptEnvoye?: string;
  /** Ce que l'agent dit en demandant la validation. */
  message?: string;
  /** « Refaire » : ce qu'il faut changer. */
  remarque?: string;
  erreur?: string;
  /** Id de la demande de validation (a_valider). */
  demande?: string;
  /** Calculé à la lecture : un agent attend vraiment la réponse (sinon Lupo a été relancé ou l'agent arrêté). */
  ouverte?: boolean;
  /** Demande qui a fabriqué la révision (bouton « Créer » ou outil d'un agent) : pour « Nouvelle version » et « Garder la recette ». */
  creation?: DemandeCreation;
  /** Variantes lancées ensemble (« Comparer ») : même groupe, lettre A, B, C. */
  groupe?: string;
  variante?: string;
}

export interface AssetProjet {
  id: string;
  nom: string;
  type: TypeAssetProjet;
  cree: string;
  modifie: string;
  /** Révision « courante » = la validée en service (0 = aucune encore ; « Restaurer » remet une autre révision validée). */
  courante: number;
  revisions: RevisionAsset[];
  /**
   * Dernière publication sur Roblox. Image : `id` = le Decal, `image` = l'id de l'image elle-même (le seul qui marche
   * dans ImageLabel.Image / Decal.Texture) ; `note` = pourquoi il n'a pas été retrouvé.
   */
  roblox?: {
    id: string;
    revision: number;
    date: string;
    image?: string;
    note?: string;
    /** Modération de Roblox (lue après la publication, puis suivie tant qu'elle est « en vérification »). */
    moderation?: EtatModeration;
  };
  /** Dernière publication ratée (bouton Publier pour réessayer). */
  erreurRoblox?: string;
}

export type ReponseAsset = { decision: 'accepter' } | { decision: 'refaire'; remarque: string };

/** État de modération d'un asset publié chez Roblox. */
export type EtatModeration = 'verification' | 'ok' | 'refusee';

// ---------- Onglet Sons (fichier `listeSons.json` du jeu) ----------

/** Un son possible d'une action. À chaque lecture, un son est tiré au hasard selon sa `chance`. */
export interface VarianteSon {
  /** `rbxassetid://123…` (texte : un grand nombre perdrait des chiffres en Luau). */
  id: string;
  /** Nom affiché (titre du Creator Store, nom du fichier…). */
  nom?: string;
  /** Sound.Volume de Roblox (0 à 10 ; 0,5 = valeur de base de Roblox). */
  volume: number;
  /** Sound.PlaybackSpeed (1 = normal ; change aussi la hauteur). */
  vitesse: number;
  /** Morceau gardé, en secondes du son d'origine (PlaybackRegion). `fin` absent ou 0 = jusqu'au bout. */
  debut?: number;
  fin?: number;
  /** Poids du tirage (1 par défaut) : 3 sort trois fois plus souvent que 1. */
  chance?: number;
}

/** Une action du jeu qui fait un bruit (ex. « OuvrirMenu »). Le code la joue par son nom. */
export interface ActionSon {
  description?: string;
  categorie?: string;
  /** Hauteur changée au hasard à chaque lecture (0,05 = ± 5 %). */
  variation?: number;
  /** Au plus N lectures par seconde (0 ou absent = pas de limite). */
  limite?: number;
  /** Limite partagée entre plusieurs actions (même nom = même compteur). */
  groupeLimite?: string;
  sons: VarianteSon[];
}

export interface FichierSons {
  version: 1;
  actions: Record<string, ActionSon>;
}

/** Ce que l'onglet Sons sait du projet. */
export interface EtatSons {
  /** Chemin relatif du fichier (`src/shared/listeSons.json`…) ; null = Lupo ne sait pas où le ranger. */
  fichier: string | null;
  existe: boolean;
  typescript: boolean;
  sons: FichierSons | null;
  /** Fichier illisible (JSON cassé) : on ne l'écrase pas. */
  erreur?: string;
  /** Le jeu semble déjà avoir ses propres sons (ids rbxassetid dans le code) : la reprise passe par un agent. */
  sonsDansLeCode: boolean;
}

/** Radar Roblox : état des relevés (faits seulement quand Lupo est ouvert). */
export interface EtatRadar {
  /** Faux = mis en pause par l'utilisateur. */
  actif: boolean;
  /** Étape en cours (« Recherche de nouveaux jeux… »), null = au repos. */
  enCours: string | null;
  /** Avancement de l'étape en cours (0 à 1). */
  avance?: number;
  /** Avancement de tout le relevé (0 à 1), estimé. */
  progres?: number;
  /** Vrai jusqu'à la fin du premier relevé depuis l'ouverture de Lupo. */
  lancement?: boolean;
  jeuxSuivis: number;
  jeuxConnus: number;
  /** Fin du dernier relevé (ms). */
  dernierReleve?: number;
  /** Prochain relevé prévu (ms). */
  prochainReleve?: number;
  /** Premier relevé jamais fait (ms) : âge de l'historique. */
  premierReleve?: number;
  /** Dernier relevé du serveur Lupo (données partagées, faites même Lupo fermé), ms. */
  serveurLe?: number;
  erreur?: string;
}

/** Un jeu du récap « Depuis ta dernière visite » : joueurs à ton départ (null = pas encore sorti / pas relevé) et maintenant. */
export interface RecapJeuRadar {
  id: number;
  nom: string;
  createur: string;
  icone?: string;
  cree: number;
  avant: number | null;
  apres: number;
}

/** Récap calculé au premier relevé après une absence de Lupo (3 h ou plus). */
export interface RecapRadar {
  /** Dernière fois que Lupo était ouvert (ms). */
  depuis: number;
  /** Moment du récap (ms). */
  le: number;
  favoris: {
    type: 'jeu' | 'theme';
    cle: string;
    nom: string;
    icone?: string;
    avant: number | null;
    apres: number;
    /** Joueurs maintenant ÷ joueurs à l'étoile. */
    ratioEtoile: number;
    /** Palier (×1,5, ×2…) franchi pendant l'absence. */
    palier?: number;
    /** Monte depuis 3 jours de suite. */
    regulier?: boolean;
  }[];
  /** Studios suivis qui ont sorti des jeux pendant l'absence. */
  studios: { cle: string; nom: string; jeux: { id: number; nom: string }[] }[];
  /** Jeux de moins de 4 mois qui ont le plus monté (en %). */
  jeunes: RecapJeuRadar[];
  /** Jeux sortis pendant l'absence qui ont déjà des joueurs. */
  nouveaux: RecapJeuRadar[];
  /** Jeux de 5 000 joueurs ou plus qui ont encore monté. */
  gros: RecapJeuRadar[];
  /** `aussi` : thèmes fondus dans celui-ci (la plupart de leurs joueurs jouent aux mêmes jeux). */
  themes: { cle: string; jeux: number; avant: number; apres: number; icones: string[]; aussi?: string[] }[];
}

/** Un jeu du radar, avec ses indicateurs calculés après chaque relevé. */
export interface LigneRadar {
  id: number;
  placeId: number;
  nom: string;
  createur: string;
  genre: string;
  joueurs: number;
  visites: number;
  favoris: number;
  /** Pourcentage de « J'aime » (null = pas de votes connus). */
  likes: number | null;
  votes: number;
  /** Création et dernière mise à jour (ms). */
  cree: number;
  maj: number;
  icone?: string;
  /** Vu en publicité sponsorisée dans les 7 derniers jours. */
  sponsorise: boolean;
  /** Studio ou joueur créateur : « Group:123 » / « User:456 » (vide si inconnu). */
  createurCle: string;
  /** Plus haut nombre de joueurs vu. */
  record: number;
  /** Jours complets avec assez de relevés pour compter. */
  joursValides: number;
  /** Croissance (%) : 3 derniers jours complets contre les jours −10 à −4 (null = trop tôt). */
  croissance: number | null;
  /** Croissance moyenne par jour (%) sur les jours complets récents (null = trop tôt). */
  pente: number | null;
  /** Jours de hausse de suite. */
  joursHausse: number;
  /** Visites par heure ces dernières heures ÷ moyenne depuis la création (null = pas assez de relevés). */
  elan: number | null;
  /** Pic de la dernière journée complète ÷ sa médiane (pic de pub / bots si élevé). */
  pic: number | null;
  /** Jeux semblables trouvés par la recherche Roblox (null = pas encore cherché). */
  semblables: number | null;
  /** Part des joueurs du n°1 parmi ce jeu et ses semblables (0 à 1). */
  partN1: number | null;
  /** Estimation « va percer » en % (barème, null = trop tôt : moins de 3 jours relevés). */
  percer: number | null;
  /** Raisons du barème : « code:points » (croissance:+3, likesBas:-3…). */
  percerRaisons: string[];
  /** Estimation « pic de bots / artificiel » en % (0-30 faible, 30-60 suspect, > 60 probable). */
  bots: number;
  /** Signaux suspects (plat, votes, escalier, jeuneGros, favoris, chute, inconnu, pub). */
  botsRaisons: string[];
}

/** Un jeu du top « Coup de cœur » du Radar (choisi une fois par jour : note automatique puis Haiku). */
export interface CoupDeCoeur {
  /** Chiffres du jeu au moment où on lit le top (relevé le plus récent). */
  ligne: LigneRadar;
  rang: number;
  /** Pourquoi ce jeu, en une phrase (écrite par Haiku). */
  raison: string;
  /** À quel point il est simple à refaire avec un agent Lupo. */
  facilite: 'facile' | 'moyen' | 'dur';
}

export interface CoupsDeCoeurRadar {
  /** Calculé le (ms). */
  le: number;
  langue: Langue;
  /** Candidats passés à Haiku (après la note automatique). */
  candidats: number;
  jeux: CoupDeCoeur[];
}

/** Fiche d'un jeu du radar. */
export interface DetailRadar {
  id: number;
  /** Relevés récents : [instant (ms), joueurs]. */
  releves: [number, number][];
  /** Jours plus anciens résumés : [jour (ms, minuit), médiane, max]. */
  jours: [number, number, number][];
  semblables: { id: number; placeId: number; nom: string; joueurs: number }[];
  /** Mots du titre (sans mots vides) : thèmes qu'on peut mettre en favori. */
  mots: string[];
}

/** Thème (mot-clé) en favori : tous les jeux qui ont ces mots dans le titre. */
export interface ThemeRadar {
  mot: string;
  /** Instant de référence (ms) : ajout du favori, après la première recherche du thème. */
  ajoute: number;
  /** Joueurs du thème à l'ajout. */
  base: number;
  /** Joueurs aujourd'hui : jeux déjà connus à l'ajout + jeux créés depuis. */
  joueurs: number;
  jeux: number;
  /** Jeux du thème créés depuis l'ajout. */
  nouveaux: number;
  /** joueurs ÷ base (base comptée au moins 20). */
  ratio: number;
}

/** Un favori a franchi un palier (×1,5, ×2…), monte depuis 3 jours de suite, ou un studio suivi a sorti un jeu. */
export interface AlerteRadar {
  t: number;
  /** 'mien' = un de tes jeux (projet relié à un jeu Roblox). */
  type: 'jeu' | 'theme' | 'createur' | 'mien';
  /** Id du jeu (aussi pour 'mien'), mots du thème, ou studio (« Group:123 »). */
  cle: string;
  /** Nom du jeu (pour un studio : le nouveau jeu ; pour 'mien' : ton jeu), ou mots du thème. */
  nom: string;
  /** 'depasse' = un concurrent direct passe devant ton jeu ; 'themeMonte' = un thème de ton titre monte. */
  sorte: 'palier' | 'regulier' | 'nouveau' | 'depasse' | 'themeMonte';
  /** Palier (×), ou concurrent / toi pour 'depasse', ou croissance 7 j (%) pour 'themeMonte'. */
  ratio: number;
  /** Joueurs du jeu, du thème, ou du concurrent ('depasse'). */
  joueurs: number;
  /** « nouveau » : id du nouveau jeu et nom du studio ; 'depasse' : id et nom du concurrent ; 'themeMonte' : `auteur` = le thème. */
  jeu?: number;
  auteur?: string;
}

/** Un thème (1 mot du titre, ou 2 mots qui se suivent) : tous les jeux suivis qui l'ont, additionnés. */
export interface ThemeTendance {
  /** Mots du thème, dans l'ordre d'un titre (« tower defense »). */
  cle: string;
  jeux: number;
  joueurs: number;
  /** Jeux créés ces 30 derniers jours, et leur part des joueurs du thème (0 à 1). */
  jeunes: number;
  partJeunes: number;
  /** Joueurs maintenant ÷ même heure hier (%), jeux comparables seulement (null = trop tôt). */
  croissance24: number | null;
  /** 3 derniers jours complets ÷ jours −10 à −4 (%), jeux comparables seulement (null = trop tôt). */
  croissance7: number | null;
  /** Visites par heure ces dernières heures ÷ moyenne depuis la création, pour tout le thème. */
  elan: number | null;
  n1: { id: number; nom: string; joueurs: number; icone?: string };
  /** Part des joueurs du thème qui jouent au n°1 (0 à 1). */
  partN1: number;
  /** Icônes des 3 plus gros jeux. */
  icones: string[];
  /** En favori (thème suivi). */
  suivi: boolean;
  /** Thèmes fondus dans celui-ci (la plupart de leurs joueurs jouent aux mêmes jeux : « letter » dans « thai »). */
  aussi?: string[];
}

export interface DetailThemeRadar {
  cle: string;
  mots: string[];
  /** Ids des jeux du thème, du plus gros au plus petit (200 au plus). */
  jeux: number[];
  /** Joueurs du thème à chaque relevé : [instant (ms), joueurs]. */
  courbe: [number, number][];
  /** Jeux comptés dans la courbe (ceux connus depuis le début de l'historique, ou nés depuis). */
  jeuxCourbe: number;
}

/** Une vidéo YouTube (fiche d'un thème du Radar). */
export interface VideoYoutube {
  id: string;
  titre: string;
  chaine: string;
  /** Date de publication (ms). */
  publie: number;
  vues: number;
  /** Vues ÷ âge en jours : repère l'élan. */
  parJour: number;
  /** « 12 min », « 1 h 02 ». */
  duree: string;
  /** Jeu du thème cité par la vidéo (titre, tags ou description). */
  jeu?: string;
}

/** Élan YouTube d'un thème : chiffres lus sur YouTube, aucune vidéo regardée. */
export interface VideosTheme {
  cle: string;
  /** 2 = vidéos hors sujet écartées (un relevé plus ancien est refait). */
  version?: number;
  /** Recherche faite (« roblox tower defense »). */
  mots: string;
  /** Instant du relevé (ms) : gardé 12 h. */
  releve: number;
  /** Les plus vues par jour (vidéos récentes + les plus vues du mois), 12 au plus. */
  videos: VideoYoutube[];
  /** Vidéos des 14 derniers jours trouvées (50 au plus). */
  recentes: number;
  /** 50 résultats : il y en a plus, `joursCouverts` dit sur combien de jours elles tiennent. */
  plein: boolean;
  joursCouverts: number;
  /** Vidéos des 7 derniers jours / des 7 jours d'avant (si pas `plein`). */
  n7: number;
  avant: number;
  /** Vues des vidéos des 7 derniers jours. */
  vues7: number;
  /** Chaînes différentes parmi les vidéos récentes. */
  chaines: number;
  /** Vidéos trouvées mais écartées : ne citent aucun jeu du thème (ni ses mots dans le titre en catégorie Jeux vidéo). */
  horsSujet?: number;
  tendance: 'forte' | 'monte' | 'stable' | 'baisse' | 'calme';
}

export interface ReponseVideosTheme {
  /** Service « YouTube » actif dans Réglages → Services. */
  cleYoutube: boolean;
  /** Une clé Gemini (vidéos ou normale) : bouton « Pourquoi ça plaît ? ». */
  cleGemini: boolean;
  /** Dernier relevé gardé (null = jamais cherché). */
  donnees: VideosTheme | null;
  /** Résumés Gemini déjà faits : id de vidéo → texte. */
  resumes: Record<string, string>;
}

/** Un studio (groupe Roblox) ou un joueur créateur. */
export interface CreateurRadar {
  /** « Group:123 » / « User:456 ». */
  cle: string;
  id: number;
  type: 'Group' | 'User';
  nom: string;
  /** Jeux connus du radar. */
  jeux: number;
  /** Jeux vus à 1 000 joueurs ou plus, ou à 10 M de visites. */
  succes: number;
  /** Joueurs en ce moment (tous ses jeux). */
  joueurs: number;
  /** Plus haut nombre de joueurs vu sur un de ses jeux. */
  record: number;
  visites: number;
  meilleur: { id: number; nom: string; joueurs: number; icone?: string };
  /** Son jeu le plus récent (date de création). */
  dernier: { id: number; nom: string; cree: number } | null;
  /** Jeux créés ces 30 derniers jours. */
  nouveaux: number;
  suivi: boolean;
}

export interface DetailCreateurRadar {
  cle: string;
  /** Ses jeux connus, les plus récents d'abord (100 au plus). */
  jeux: LigneRadar[];
  /** La liste n'a pas pu être relue sur Roblox. */
  erreur?: string;
}

export interface ReglagesAlertesRadar {
  /** Faux = notifications du radar coupées (les favoris restent). */
  actives: boolean;
  /** Premier palier qui prévient (1,5, 2 ou 3 fois les joueurs de l'ajout). */
  seuil: number;
}

export interface FavorisRadar {
  jeux: { id: number; ajoute: number; base: number; ratio: number }[];
  themes: ThemeRadar[];
  /** Studios suivis : nouveaux = jeux créés depuis l'ajout. */
  createurs: { cle: string; nom: string; ajoute: number; nouveaux: number }[];
  /** 30 dernières alertes, la plus récente en premier. */
  alertes: AlerteRadar[];
  reglages: ReglagesAlertesRadar;
}

/** Résultat de recherche dans les sons du Creator Store. */
export interface SonCreatorStore {
  id: string;
  titre: string;
  artiste?: string;
  duree?: number;
  /** « SoundEffect », « Music »… */
  genre?: string;
}

/** Résultat de recherche Freesound (licences libres seulement : CC0 ou CC-BY). */
export interface SonFreesound {
  id: number;
  nom: string;
  auteur: string;
  duree: number;
  /** 'cc0' = libre ; 'by' = citer l'auteur. */
  licence: 'cc0' | 'by';
  /** Aperçu mp3 haute qualité (public). */
  apercu: string;
  page: string;
}

/** Son ouvert dans le découpeur (octets du fichier d'origine). */
export interface SonOuvert {
  nom: string;
  octets: Uint8Array;
}

/** Où trouver un son déjà sur le PC : Bibliothèque (id) ou fichier d'un projet ouvert. */
export type RefSonLocal = { bibli: string } | { projet: string; relatif: string };

/** Découpeur : morceau à ranger dans la Bibliothèque (WAV fait par l'interface). */
export interface CreationSon {
  nom: string;
  octets: Uint8Array;
  /** D'où vient le son (« Freesound #123 · auteur · CC-BY », « fichier.mp3 »…). */
  source: string;
  tags: string[];
  /** Envoyer aussi sur Roblox (clé du compte) → robloxId. */
  roblox: boolean;
}

// ---------- Onglet Images (éditeur d'images) ----------

/** Image enregistrée avec ses calques (`<projet>/.logiciel/images/<id>.json`), pour la retoucher plus tard. */
export interface InfoDocImage {
  id: string;
  nom: string;
  largeur: number;
  hauteur: number;
  /** Date ISO de la dernière modification. */
  maj: string;
  /** Petite image (data URL) pour la liste. */
  miniature?: string;
  /** Asset de la Bibliothèque fabriqué depuis ce document (mis à jour au prochain « Enregistrer »). */
  bibli?: string;
  robloxId?: string;
}

/** Image à ouvrir dans l'éditeur. */
export type RefImage = { bibli: string } | { projet: string; relatif: string } | { pc: true };
export interface ImageOuverte {
  nom: string;
  octets: Uint8Array;
  /** Pour la Bibliothèque : d'où vient l'image. */
  origine: string;
}

/** « Enregistrer » de l'éditeur : PNG final → Bibliothèque (+ Roblox si demandé). */
export interface CreationImage {
  projet: string;
  doc: string;
  nom: string;
  octets: Uint8Array;
  source: string;
  tags: string[];
  roblox: boolean;
}
export interface ResultatCreationImage {
  asset: Asset;
  /** `rbxassetid://` de l'image (utilisable dans une ImageLabel). */
  robloxId?: string;
  erreurRoblox?: string;
}

/** Modèles de retrait du fond (téléchargés au premier usage). */
export type QualiteDetourage = 'rapide' | 'haute';

/** Outil retoucher_image des agents : ce que l'interface doit fabriquer. */
export interface DemandeRetouche {
  projet: string;
  /** Image de départ (data URL), ou rien pour une toile neuve. */
  entree?: string;
  nomEntree?: string;
  /** Document Lupo existant (JSON) à reprendre. */
  doc?: string;
  nouvelle?: { largeur: number; hauteur: number; fond?: string };
  operations: Record<string, unknown>[];
  /** Images ajoutées par les opérations « image » (chemin → data URL). */
  fichiers: Record<string, string>;
  /** Outil image_vers_ecran : nom de l'écran Roblox à écrire (calques envoyés sur Roblox + .model.json dans StarterGui). */
  ecran?: string;
}
export interface ResultatRetouche {
  texte: string;
  erreur?: boolean;
  /** PNG final (base64). */
  png?: string;
  /** Document avec ses calques (JSON). */
  doc?: string;
  largeur?: number;
  hauteur?: number;
  /** Aperçu pour l'agent (JPEG base64). */
  apercu?: string;
  /** Planche des états des boutons (normal, survol, appuyé…) côte à côte, s'il y en a (JPEG base64). */
  apercuEtats?: string;
}

/** Endroit du code qui joue une action (pour « Utilisé dans »). */
export interface UsageSon {
  fichier: string;
  ligne: number;
}

/** Bouton « Créer » de l'onglet Assets : fabrication à la main, sans agent (le résultat est directement validé). */
export type OutilCreation = 'miniature' | 'icone' | 'image' | 'modele' | 'bruitage' | 'musique';

export interface DemandeCreation {
  outil: OutilCreation;
  nom: string;
  description: string;
  /** Nouvelle révision de cet asset (« Nouvelle version ») au lieu d'un nouvel asset. */
  asset?: string;
  // Images
  format?: 'carre' | 'paysage' | 'portrait';
  transparent?: boolean;
  /** IA choisie : images 'openai' | 'gemini' | 'chatgpt', 3D 'meshy' | 'blender' (Claude écrit un script Blender). Absente = automatique. */
  service?: 'openai' | 'gemini' | 'chatgpt' | 'meshy' | 'blender';
  /** 3D par Blender : style du modèle (par défaut celui du projet). */
  style?: Style3D;
  // 3D (Meshy)
  image?: string; // image de départ, relative au projet
  textures?: boolean;
  polygones?: number;
  // Sons (ElevenLabs)
  duree?: number;
  instrumental?: boolean;
  /** Recette utilisée (id), pour la compter. */
  recette?: string;
  /** « Comparer » : 2 ou 3 variantes de la description lancées côte à côte (Haiku écrit les autres). */
  variantes?: number;
}

/** Réglages d'une demande gardés dans une recette (pas le nom, la description ni l'image de départ). */
export type ReglagesRecette = Pick<DemandeCreation, 'format' | 'transparent' | 'style' | 'textures' | 'polygones' | 'duree' | 'instrumental'>;

/**
 * Recette : une consigne qui a bien marché, gardée pour tous les projets (`userData/recettes.json`).
 * La direction artistique n'y est pas : elle est ajoutée au moment de l'utilisation, d'après le projet.
 */
export interface Recette {
  id: string;
  nom: string;
  outil: OutilCreation;
  /** Description avec {sujet} = ce qui change à chaque fois. */
  prompt: string;
  service?: DemandeCreation['service'];
  reglages: ReglagesRecette;
  /** Asset d'où vient la recette ; `image` = vignette copiée dans userData/recettes/. */
  exemple?: { projet: string; nomProjet: string; asset: string; revision: number; image?: string };
  cree: string;
  modifie?: string;
  utilisations?: number;
}

/** Services de génération activés (clé enregistrée) pour le bouton « Créer ». */
export interface OutilsCreation {
  meshy: boolean;
  elevenlabs: boolean;
  openai: boolean;
  gemini: boolean;
  /** Images avec l'abonnement ChatGPT (par Codex). */
  chatgpt: boolean;
  /** Blender trouvé sur le PC (la 3D « Blender » : Claude écrit le script, Blender modélise). */
  blender: boolean;
}

export interface Projet {
  nom: string;
  chemin: string;
  creeLe: string;
  ouvertLe?: string;
  existe?: boolean;
  /** Projet roblox-ts (a un tsconfig.json) : calculé à la lecture, jamais enregistré. */
  typescript?: boolean;
  /** Accueil, mode « Éditer » : épinglé dans « Favoris ». */
  favori?: boolean;
  /** Accueil : emoji, ou image `data:` (128 px) choisie sur l'ordinateur. Sinon les 2 premières lettres. */
  icone?: string;
  /** Accueil : couleur de fond de la carte (#rrggbb). */
  couleur?: string;
  /** Accueil : place choisie à la main (0 = premier). Sans `ordre` : avant les autres, par date d'ouverture. */
  ordre?: number;
}

/** Ce que le mode « Éditer » de l'Accueil peut changer sur un projet ('' ou false = retirer). */
export type ApparenceProjet = Partial<Pick<Projet, 'nom' | 'favori' | 'icone' | 'couleur'>>;

export interface Entree {
  nom: string;
  chemin: string;
  dossier: boolean;
}

export type ModePermission = 'default' | 'acceptEdits' | 'plan' | 'auto';
/**
 * 'abonnement' = le Claude Code officiel installé sur ce PC, connecté par l'utilisateur lui-même à son abonnement
 * (Lupo ne touche jamais au jeton de connexion, comme VibeStarter). 'cle' = clé API Anthropic.
 */
export type ModeAuth = 'abonnement' | 'cle';

export interface Reglages {
  auth: ModeAuth;
  cleApiDefinie: boolean;
  modele: string; // '' = par défaut
  racine: string; // dossier de stockage (bibliothèque, liste des projets, outils)
  assistantFini: boolean;
  services: Partial<Record<IdService, EtatService>>;
  onglets: Onglets;
  /** blender.exe choisi à la main (sinon : détection automatique). */
  blenderManuel?: string;
  /** Groupe Roblox pour lequel envoyer les modèles (sa clé est gardée à part, chiffrée). */
  robloxGroupe?: { id: string; nom?: string };
  /** Skills de Lupo donnés aux agents (fiches de savoir-faire), avec leur état. */
  skills: InfoSkill[];
  /** Nom du son de notification choisi par l'utilisateur, null = son de base de Lupo. */
  sonNotification: string | null;
  prefs: Preferences;
  /** Équipes d'agents enregistrées (EQUIPES_DEFAUT tant que rien n'est enregistré). */
  equipes: Equipe[];
}

/** Notification Lupo : couleurs du thème actuel (nom de variable CSS sans `--` → couleur #hex). */
export interface DemandeNotification {
  titre: string;
  texte: string;
  couleurs?: Record<string, string>;
}

/** Préférences simples de l'utilisateur (onglets Agents, Éditeur, Système des Réglages). */
export interface Preferences {
  /** Mode d'autorisation des nouveaux agents. */
  modeDefaut: ModePermission;
  /** Consignes ajoutées à tous les nouveaux agents (comme un CLAUDE.md global). */
  instructions: string;
  /** Notification Windows quand un agent a fini ou attend une réponse (si Lupo n'est pas au premier plan). */
  notifications: boolean;
  /** Volume du son des notifications (0 = muet, 1 = plein volume ; 0,5 par défaut). */
  volumeNotification: number;
  /** Discord : « Joue à Lupo » sur le profil (Discord doit être ouvert sur le PC). */
  discord: boolean;
  policeEditeur: number;
  policeTerminal: number;
  retourLigne: boolean;
  minimap: boolean;
  /** Enregistre le fichier tout seul une seconde après la dernière frappe. */
  sauvegardeAuto: boolean;
  /** Taille de l'interface (1 = 100 %). */
  zoom: number;
  /** Thème de couleurs de l'interface. */
  theme: IdTheme;
  /** Langue de l'interface (et des réponses des agents). */
  langue: Langue;
  /** Textes tout prêts à insérer dans le chat (bouton du chat, menu Ctrl+K). */
  textes: TexteTout[];
  /** Conversations d'agents effacées après ce nombre de jours sans activité (0 = jamais). */
  nettoyageJours: number;
  /** Outils ajoutés par l'utilisateur pour les agents (serveurs MCP). */
  serveursMcp: ServeurMcp[];
  /** Dictée vocale (bouton micro du chat). */
  dictee: ReglageDictee;
  /** Disposition de l'espace de travail (tailles et panneaux ouverts), gardée d'un lancement à l'autre. */
  disposition: Disposition;
  /** Clé API : budget Claude par mois en dollars (0 = aucun) ; sert de maximum à la jauge de dépense. */
  budgetMois: number;
  /** Images, 3D Meshy, sons : Haiku réécrit la demande en un prompt structuré (anglais, DA du jeu) avant l'envoi. */
  ameliorerPrompts: boolean;
  /** Choix automatique : questions générales → réponse rapide sans outils ; le reste → agent, avec un effort adapté au message (ChatGPT : l'effort seulement). */
  routageAuto: boolean;
  /** Modèle de la voie rapide. */
  voieLegere: 'sonnet' | 'haiku';
}

/** Panneau ouvert à droite de l'espace d'un projet. */
export type PanneauCompagnon = 'bibli' | 'notes' | 'versions' | 'roblox';

/** Section Agents, dès 3 chats : 1 ou 2 grands chats + cartes (focus), ou tous à parts égales (grille). */
export type AffichageAgents = 'focus' | 'grille';

/** Disposition de l'espace de travail, commune à tous les projets. Tailles en pixels. */
export interface Disposition {
  /** Panneau Fichiers (arbre + éditeur). */
  largFichiers: number;
  /** Arbre des fichiers, dans le panneau Fichiers. */
  largArbre: number;
  /** Panneau de droite (Notes, Bibliothèque, Versions, Roblox). */
  largCompagnon: number;
  hautTerminal: number;
  /** Panneau Fichiers ouvert. */
  fichiers: boolean;
  /** Arbre des fichiers affiché. */
  arbre: boolean;
  compagnon: PanneauCompagnon | null;
  affichageAgents: AffichageAgents;
  /** Boutons de la barre du projet (null = disposition d'origine). */
  barreProjet: ReglageBarre | null;
  /** Boutons de la barre du haut, à droite (null = disposition d'origine). */
  barreTitre: ReglageBarre | null;
}

/** Boutons d'une barre d'outils personnalisée : ordre à gauche, à droite, et boutons masqués. */
export interface ReglageBarre {
  gauche: string[];
  droite: string[];
  masques: string[];
}

export type IdBarre = 'projet' | 'titre';

/**
 * Boutons connus de chaque barre, à leur place d'origine. `options` : disponibles mais masqués au départ.
 * Ajouter un bouton ici suffit : il apparaît à sa place d'origine même chez qui a déjà personnalisé sa barre.
 */
export const BARRES: Record<IdBarre, { gauche: string[]; droite: string[]; options: string[] }> = {
  projet: {
    gauche: ['agents', 'jeu', 'stats', 'assets', 'sons', 'images', 'carte'],
    droite: ['fichiers', 'notes', 'bibli', 'versions', 'roblox', 'trait', 'suivant', 'affichage', 'ajout-agent', 'diffuser', 'pause', 'stop'],
    options: ['terminal', 'arbre', 'fichier-rapide'],
  },
  titre: {
    gauche: [],
    droite: ['rechercher', 'documentation', 'journal'],
    options: ['nouveau-projet', 'raccourcis'],
  },
};

/** Barre complète et valide : boutons inconnus ou en double retirés, nouveaux boutons ajoutés à leur place d'origine. */
export function resoudreBarre(id: IdBarre, r: unknown): ReglageBarre {
  const def = BARRES[id];
  const o = (r && typeof r === 'object' ? r : null) as Partial<Record<keyof ReglageBarre, unknown>> | null;
  if (!o) return { gauche: [...def.gauche], droite: [...def.droite], masques: [...def.options] };
  const connus = new Set([...def.gauche, ...def.droite, ...def.options]);
  const vus = new Set<string>();
  const garder = (l: unknown) => (Array.isArray(l) ? l : []).filter((x): x is string => typeof x === 'string' && connus.has(x) && !vus.has(x) && !!vus.add(x));
  const b = { gauche: garder(o.gauche), droite: garder(o.droite), masques: garder(o.masques) };
  for (const x of def.gauche) if (!vus.has(x)) b.gauche.push(x);
  for (const x of def.droite) if (!vus.has(x)) b.droite.push(x);
  for (const x of def.options) if (!vus.has(x)) b.masques.push(x);
  return b;
}

export const DISPOSITION_DEFAUT: Disposition = {
  largFichiers: 720,
  largArbre: 240,
  largCompagnon: 330,
  hautTerminal: 240,
  fichiers: false,
  arbre: true,
  compagnon: null,
  affichageAgents: 'focus',
  barreProjet: null,
  barreTitre: null,
};

/** Limites des tailles (min, max), vérifiées à l'enregistrement et pendant le glisser. */
export const BORNES_DISPOSITION = {
  largFichiers: [420, 1600],
  largArbre: [160, 500],
  largCompagnon: [260, 600],
  hautTerminal: [120, 700],
} as const satisfies Partial<Record<keyof Disposition, readonly [number, number]>>;

export type IdTheme = 'lupo' | 'nuit' | 'graphite' | 'prune' | 'foret';
export type Langue = 'fr' | 'en';

export const THEMES: { id: IdTheme; nom: string; aide: string; couleurs: [string, string, string] /* fond, panneau, accent */ }[] = [
  { id: 'lupo', nom: 'Lupo', aide: 'Noir chaud et vert (par défaut)', couleurs: ['#0f0d0b', '#1b1814', '#4cc97f'] },
  { id: 'nuit', nom: 'Nuit', aide: 'Bleu nuit et bleu ciel', couleurs: ['#0b0e14', '#161b26', '#5aa9f0'] },
  { id: 'graphite', nom: 'Graphite', aide: 'Gris neutre et vert', couleurs: ['#0e0e0f', '#1a1a1c', '#4cc97f'] },
  { id: 'prune', nom: 'Prune', aide: 'Violet sombre et rose, comme le logo', couleurs: ['#100c14', '#1d1724', '#c78bf0'] },
  { id: 'foret', nom: 'Forêt', aide: 'Vert sombre et or', couleurs: ['#0b100d', '#151d18', '#e3b341'] },
];

/** Un texte tout prêt (ex. « Vérifie avec un playtest »). */
export interface TexteTout {
  id: string;
  titre: string;
  texte: string;
}

/**
 * Serveur MCP ajouté par l'utilisateur : soit un programme lancé sur le PC (`commande` + `args`),
 * soit une adresse web (`url`). Donné à tous les nouveaux agents s'il est actif.
 */
export interface ServeurMcp {
  id: string;
  /** Nom court, sans espaces (préfixe des outils : mcp__<nom>__…). */
  nom: string;
  actif: boolean;
  type: 'commande' | 'web';
  commande?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  /** En-têtes HTTP (ex. Authorization) pour une adresse web. */
  entetes?: Record<string, string>;
}

export type MoteurDictee = 'local' | 'openai' | 'elevenlabs';
export interface ReglageDictee {
  moteur: MoteurDictee;
  /** Modèle Whisper du moteur local : base (rapide, 142 Mo) ou small (meilleur, 466 Mo). */
  modele: 'base' | 'small';
}

/** État du moteur de dictée local (Whisper sur ce PC). */
export interface EtatDictee {
  programme: boolean;
  modeles: { base: boolean; small: boolean };
  /** Téléchargement en cours (texte + pourcentage), null sinon. */
  telechargement: { texte: string; pourcent: number } | null;
}

export const TEXTES_DEFAUT: TexteTout[] = [
  {
    id: 'playtest',
    titre: 'Vérifie avec un playtest',
    texte: 'Quand tu as fini, lance un playtest dans Studio pour vérifier que tout marche, et corrige ce qui ne va pas.',
  },
  { id: 'explique', titre: 'Explique simplement', texte: 'Explique-moi ce que tu as changé, simplement, comme à un débutant.' },
  { id: 'plan', titre: 'Plan d’abord', texte: 'Avant de coder, propose-moi un plan court et attends mon accord.' },
];

export const PREFERENCES_DEFAUT: Preferences = {
  modeDefaut: 'default',
  instructions: '',
  notifications: true,
  volumeNotification: 0.5,
  discord: true,
  policeEditeur: 13.5,
  policeTerminal: 13,
  retourLigne: false,
  minimap: false,
  sauvegardeAuto: false,
  zoom: 1,
  theme: 'lupo',
  langue: 'fr',
  textes: TEXTES_DEFAUT,
  nettoyageJours: 0,
  serveursMcp: [],
  dictee: { moteur: 'local', modele: 'base' },
  disposition: DISPOSITION_DEFAUT,
  budgetMois: 0,
  ameliorerPrompts: true,
  routageAuto: true,
  voieLegere: 'sonnet',
};

export interface InfoSkill {
  id: string;
  titre: string;
  resume: string;
  /** Donné aux agents Claude. */
  actif: boolean;
  /** Donné à ChatGPT (réglage à part) ; absent = ne sert pas à un conseiller. */
  chatgpt?: boolean;
  /** Skill écrit pour l'utilisateur (« En faire un skill » sur une recette), gardé dans userData/skills-perso. */
  perso?: boolean;
  /** Recette d'où vient le skill perso. */
  recette?: string;
}

/** Skill perso à relire / modifier avant de le garder (SKILL.md complet, frontmatter compris). */
export interface PropositionSkill {
  /** Id du skill (dossier) : présent si le skill existe déjà. */
  id?: string;
  titre: string;
  resume: string;
  contenu: string;
  recette?: string;
}

/** Projets ouverts en onglets (dans l'ordre) et celui affiché : rouverts au lancement. */
export interface Onglets {
  ouverts: string[];
  affiche: string | null;
}

/** Une conversation d'agent enregistrée (`<projet>/.logiciel/conversations/<id>.json`). */
export interface Conversation {
  id: string;
  titre: string;
  cree: string; // date ISO
  modifie: string; // date ISO
  sessionId: string | null; // session Claude à reprendre
  mode: ModePermission;
  modele: string;
  effort: string;
  elements: unknown[]; // éléments du fil (type `Element` de l'interface)
  coupee?: boolean; // Claude répondait encore à la dernière écriture (Lupo fermé ou planté) : la réponse a été coupée
  contexte?: ContexteConversation; // remplissage mesuré à la fin du dernier tour
  fourche?: string; // « Repartir d'ici » : la session reprend jusqu'à ce message (uuid), dans une copie
  fournisseur?: Fournisseur; // `sessionId` est alors une conversation Codex, pas une session Claude
}

/**
 * Remplissage d'une conversation, mesuré à la fin de chaque tour : sert au bandeau
 * « conversation longue / cache froid » et à l'estimation des coûts.
 */
export interface ContexteConversation {
  /** Ce que Claude relit à chaque requête (consignes + outils + fil). */
  tokens: number;
  /** Taille de la fenêtre du modèle. */
  max: number;
  /** Consignes + outils seuls : ce que coûte déjà une conversation neuve. */
  base: number;
  /** Claude résume la conversation tout seul à partir de… (tokens). */
  seuilAuto?: number;
  /** Modèle principal du dernier tour. */
  modele: string;
  /** Requêtes par tour en moyenne (chaque appel d'outil relit toute la conversation). */
  requetes: number;
  /** Cache d'une heure (écriture ×2) ; faux = 5 min (×1,25). */
  ttl1h: boolean;
  /** Estimé depuis le texte du fil (ancienne conversation, jamais mesurée). */
  estime?: boolean;
}

/**
 * Consigne de la fiche de passation (nouvelle conversation qui reprend le travail sans l'historique).
 * Donnée à l'agent lui-même (cache chaud) ou à Haiku avec le texte de la conversation (cache froid).
 */
export const CONSIGNE_FICHE = `Écris une fiche de passation : une nouvelle conversation va reprendre ce travail sans voir l'historique, seulement ta fiche. N'utilise aucun outil et ne modifie rien. Réponds uniquement avec la fiche, en Markdown, dans la langue de la conversation, avec ces parties :
## Objectif
## Ce qui est fait
## Décisions (et pourquoi)
## Fichiers importants (chemin exact + rôle ; ceux modifiés ou en cours)
## Où on en est
## Prochaines étapes
## À ne pas refaire (erreurs rencontrées, pistes abandonnées)
## Demande en cours de l'utilisateur
Sois précis : noms exacts des fichiers, fonctions, valeurs, commandes. Mieux vaut un détail de trop qu'un oubli. Entre 300 et 900 mots.`;

/** Ligne du menu Historique. */
export interface InfoConversation {
  id: string;
  titre: string;
  modifie: string;
  messages: number;
  extrait?: string; // recherche : passage qui contient les mots cherchés
  fournisseur?: Fournisseur;
}

/** Agents ouverts dans un projet, pour les rouvrir au prochain lancement. */
export interface ConversationsOuvertes {
  /** `type` : ChatGPT (un Lupo d'avant ignore l'entrée au lieu de l'ouvrir avec Claude). */
  agents: { numero: number; conversation: string | null; role?: RoleAgent; type?: Fournisseur }[];
  actif: number;
  /** Agents mis en pause (bouton Pause, ou « Mettre en pause et quitter ») : proposés à la reprise au prochain lancement. */
  pause?: { agents: number[]; date: string };
}

/** Agent d'un projet fermé, pour choisir à qui envoyer une demande avant de l'ouvrir. */
export interface ApercuAgent {
  numero: number;
  titre: string;
  fournisseur?: Fournisseur;
}

/** Rôle d'un agent dans une équipe (ajouté à ses consignes au début de sa session). */
export interface RoleAgent {
  nom: string; // court : « Gameplay », « Testeur »…
  consigne?: string;
}

/** Membre d'une équipe d'agents : un Claude, avec ou sans rôle. */
export interface MembreEquipe {
  role?: RoleAgent;
}

/** Équipe d'agents enregistrée (Réglages : `equipes`), lancée en un clic depuis le menu ➕. */
export interface Equipe {
  id: string;
  nom: string;
  membres: MembreEquipe[];
}

/** Équipes proposées tant que l'utilisateur n'a rien enregistré. */
export const EQUIPES_DEFAUT: Equipe[] = [
  {
    id: 'gameplay-interface',
    nom: 'Gameplay + Interface',
    membres: [
      {
        role: {
          nom: 'Gameplay',
          consigne: 'Tu t’occupes de la logique du jeu côté serveur et partagé (src/server, src/shared). Ne touche pas aux interfaces joueur.',
        },
      },
      {
        role: {
          nom: 'Interface',
          consigne:
            'Tu t’occupes uniquement des interfaces joueur côté client (src/client) : écrans, boutons, HUD. La logique serveur est le travail de l’agent Gameplay.',
        },
      },
    ],
  },
  {
    id: 'trio',
    nom: 'Trio complet',
    membres: [
      {
        role: {
          nom: 'Gameplay',
          consigne: 'Tu t’occupes de la logique du jeu côté serveur et partagé (src/server, src/shared). Ne touche pas aux interfaces joueur.',
        },
      },
      {
        role: {
          nom: 'Interface',
          consigne:
            'Tu t’occupes uniquement des interfaces joueur côté client (src/client) : écrans, boutons, HUD. La logique serveur est le travail de l’agent Gameplay.',
        },
      },
      {
        role: {
          nom: 'Testeur',
          consigne:
            'Tu n’écris pas de nouvelles fonctions : tu vérifies le travail des autres agents (compilation, playtest dans Studio, captures) et tu signales chaque problème avec précision (fichier, ligne, ce qui se passe).',
        },
      },
    ],
  },
];

// ---------- Services externes (assistant de premier lancement) ----------

export type IdService = 'blender' | 'studio' | 'roblox' | 'meshy' | 'elevenlabs' | 'freesound' | 'openai' | 'chatgpt' | 'gemini' | 'youtube' | 'geminiVideo';
export type CategorieService = 'ia' | 'modele' | 'son' | 'image' | 'recherche';

export interface InfoService {
  id: IdService;
  categorie: CategorieService;
  nom: string;
  description: string;
  /** 'cle' = clé API à coller ; 'local' = logiciel installé sur ce PC ; 'codex' = compte ChatGPT par Codex ; 'bientot' = pas encore branché. */
  connexion: 'cle' | 'local' | 'codex' | 'bientot';
  lienCle?: string;
  recommande?: boolean;
}

export const SERVICES: InfoService[] = [
  {
    id: 'blender',
    categorie: 'modele',
    nom: 'Blender',
    description: 'Gratuit, sur ce PC. Modélise et exporte vers Roblox, en arrière-plan.',
    connexion: 'local',
    recommande: true,
  },
  {
    id: 'studio',
    categorie: 'modele',
    nom: 'Roblox Studio',
    description: 'Les agents lisent et modifient la place ouverte (outils MCP de Studio).',
    connexion: 'local',
    recommande: true,
  },
  {
    id: 'roblox',
    categorie: 'modele',
    nom: 'Roblox Open Cloud',
    description:
      'Envoie tes modèles et tes animations sur ton compte Roblox en un clic, depuis l’aperçu. Clé avec la permission « Assets » (lecture + écriture).',
    connexion: 'cle',
    lienCle: 'https://create.roblox.com/dashboard/credentials',
  },
  {
    id: 'meshy',
    categorie: 'modele',
    nom: 'Meshy',
    description: 'Génère des modèles 3D à partir d’un texte ou d’une image. Payant à l’usage.',
    connexion: 'cle',
    lienCle: 'https://www.meshy.ai/settings/api',
  },
  {
    id: 'elevenlabs',
    categorie: 'son',
    nom: 'ElevenLabs',
    description: 'Effets sonores, voix et musiques générés à partir d’un texte.',
    connexion: 'cle',
    lienCle: 'https://elevenlabs.io/app/settings/api-keys',
    recommande: true,
  },
  {
    id: 'freesound',
    categorie: 'son',
    nom: 'Freesound',
    description: 'Des centaines de milliers de bruitages gratuits à chercher et découper dans l’onglet Sons (clé gratuite, compte Freesound).',
    connexion: 'cle',
    lienCle: 'https://freesound.org/apiv2/apply',
  },
  {
    id: 'openai',
    categorie: 'image',
    nom: 'OpenAI Images',
    description: 'Icônes, interfaces, textures et miniatures (gpt-image).',
    connexion: 'cle',
    lienCle: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'chatgpt',
    categorie: 'image',
    nom: 'ChatGPT (abonnement)',
    description:
      'Les mêmes images (gpt-image) avec ton abonnement ChatGPT Plus ou plus, sans payer à l’image. Lupo passe par Codex, l’outil officiel d’OpenAI ; ta connexion reste dans Codex. Plus lent : 1 à quelques minutes par image.',
    connexion: 'codex',
  },
  {
    id: 'gemini',
    categorie: 'image',
    nom: 'Google Gemini',
    description: 'Images rapides et peu chères (Imagen / Gemini).',
    connexion: 'cle',
    lienCle: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'youtube',
    categorie: 'recherche',
    nom: 'YouTube',
    description:
      'Les agents cherchent les vidéos Roblox d’un thème (vues, élan, commentaires) quand ils analysent une idée ou surfent la vague. Clé gratuite : console Google Cloud, API « YouTube Data API v3 » activée. Avec « Gemini pour les vidéos » actif, ils font aussi regarder une vidéo.',
    connexion: 'cle',
    lienCle: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
  },
  {
    id: 'geminiVideo',
    categorie: 'recherche',
    nom: 'Gemini pour les vidéos (gratuit)',
    description:
      'Gemini regarde les vidéos YouTube pour les agents (pourquoi un jeu plaît). Mets ici la clé d’un projet AI Studio SANS facturation : gratuite (~8 h de vidéo par jour). Sans elle, la clé « Google Gemini » (payante) sert.',
    connexion: 'cle',
    lienCle: 'https://aistudio.google.com/app/apikey',
  },
];

export interface EtatService {
  actif: boolean;
  cleDefinie: boolean;
}

/** Ce qui est trouvé sur ce PC. */
export interface Detections {
  blender?: string; // chemin de blender.exe
  studio: boolean;
  /** claude.exe officiel installé sur ce PC (installeur d'Anthropic ou npm). */
  claudeOfficiel?: string;
  /** Ce Claude Code est connecté à un compte Claude (fichier de connexion présent). */
  claudeConnecte: boolean;
  /** node.exe trouvé (obligatoire pour compiler les jeux TypeScript avec roblox-ts). */
  node?: string;
  /** Codex (OpenAI) installé sur ce PC : sert aux images avec l'abonnement ChatGPT. */
  codex?: string;
  /** Connexion de Codex : compte ChatGPT, clé API, ou aucune. */
  codexConnexion?: 'chatgpt' | 'cle' | 'non';
}

export interface ResultatTest {
  ok: boolean;
  message: string;
}

// ---------- Aperçu 3D (Blender sans fenêtre) ----------

export const EXTENSIONS_APERCU = ['blend', 'fbx', 'obj', 'glb', 'gltf'];
export const estModele3D = (f: string) => EXTENSIONS_APERCU.includes(f.split('.').pop()?.toLowerCase() ?? '');
/** Animation de personnage écrite par un agent (`Mon_animation.anim.json`) : aperçu sur un mannequin R6 / R15. */
export const estAnimation = (f: string) => f.toLowerCase().endsWith('.anim.json');

/** Angles de la planche d'une animation (outil voir_animation). Le personnage regarde vers -Z. */
export const VUES_ANIMATION = ['trois_quarts', 'face', 'profil', 'profil_gauche', 'dos', 'dessus'] as const;
export type VueAnimation = (typeof VUES_ANIMATION)[number];

/** Outil voir_animation : la planche d'images que l'interface dessine pour un agent. */
export interface OptionsPlancheAnimation {
  /** Nombre d'images réparties sur la durée (2 à 16). */
  images?: number;
  /** Instants précis en secondes (remplace `images`). */
  temps?: number[];
  /** Un ou plusieurs angles (une rangée par angle). */
  vues?: VueAnimation[];
  trajectoires?: boolean;
}
export interface ResultatPlancheAnimation {
  texte: string;
  /** JPEG en base64 (absent si l'animation n'a pas pu être lue). */
  image?: string;
  erreur?: boolean;
}

/** Outils voir_ecran / voir_effet / voir_cinematique : ce que l'interface doit dessiner pour l'agent. */
export interface DemandeRenduApercu {
  genre: 'ecran' | 'effet' | 'cinematique' | 'animation_ui';
  projet: string;
  fichier: string;
  texte: string;
  options: Record<string, unknown>;
}

/** Écran Roblox (`.model.json` d'une interface) ; le contenu est vérifié à l'ouverture. */
export const estModeleJson = (f: string) => f.toLowerCase().endsWith('.model.json');
/** Cinématique (`.cine.json`) et mécanique jouable (`.meca.json`). */
export const estCinematique = (f: string) => f.toLowerCase().endsWith('.cine.json');
export const estMecanique = (f: string) => f.toLowerCase().endsWith('.meca.json');

/** Un modèle à afficher : fichier du projet ouvert, ou asset de la bibliothèque. */
export type SourceModele = { chemin: string } | { asset: string };

/** Ce que Blender a mesuré (dimensions en unités Blender, X × Y × Z). */
export interface InfosModele {
  scene: string;
  scenes: string[];
  objets: number;
  triangles: number;
  taille: [number, number, number];
  animations: number;
  moteur: string | null;
  duree: number;
  erreurRendu?: string;
}

/**
 * Décalage d'une pièce (onglet Positions de l'aperçu 3D), par rapport au modèle d'origine, axes glTF (Y en haut) :
 * `p` ajouté à la position (repère du parent, en studs), `r` = rotation en degrés (X puis Y puis Z, autour de la
 * pièce, après la sienne), `s` = multiplie l'échelle.
 */
export interface DecalageModele {
  p?: [number, number, number];
  r?: [number, number, number];
  s?: [number, number, number];
}

/**
 * Réglages faits à la main dans l'aperçu 3D (fichier `<modèle>.lupo.json` à côté du modèle, une entrée par scène).
 * Affichés par three.js et appliqués par Blender à l'export vers Roblox. Clés = noms des objets / matériaux.
 */
export interface ReglagesModele {
  taille?: number; // échelle de tout le modèle
  couleurs?: Record<string, string>; // matériau → « #rrggbb » (teinte si le matériau a une texture)
  caches?: string[]; // objets masqués (pas exportés)
  decalages?: Record<string, DecalageModele>;
  /**
   * Calculé par Lupo à l'écriture (jamais à la main) : pour chaque **os** décalé, le déplacement dans la scène
   * (matrice 4×4 three.js, colonnes d'abord, axes glTF) entre sa pose de repos d'origine et la nouvelle. Blender s'en
   * sert à l'export (les os n'ont pas les mêmes axes dans three.js et dans Blender).
   */
  osMonde?: Record<string, number[]>;
}

export const reglagesModeleVides = (r: ReglagesModele | null | undefined) =>
  !r || ((r.taille ?? 1) === 1 && !Object.keys(r.couleurs ?? {}).length && !(r.caches ?? []).length && !Object.keys(r.decalages ?? {}).length);

export interface ResultatApercu {
  glb: Uint8Array;
  miniature?: string; // data URL du rendu Blender
  infos: InfosModele | null;
  /** Le GLB est affiché tel quel, mais Blender n'a pas pu le préparer (absent, erreur…). */
  avertissement?: string;
}

/** Modèle envoyé sur Roblox (FBX exporté par Blender puis Open Cloud). */
export interface ResultatEnvoiRoblox {
  assetId: string;
  fbx: string; // chemin du FBX envoyé
  objets: number;
  triangles: number;
  exclus: string[]; // « fonds » non exportés (sol géant…)
  cuits: string[]; // objets dont les shaders cartoon ont été cuits en texture
  avertissements: string[];
  misAJour: boolean; // nouvelle version d'un modèle déjà envoyé (même id)
  groupe?: { id: string; nom?: string }; // envoyé pour ce groupe
}

/** Ce que la fenêtre d'envoi doit savoir : groupe réglé, modèles déjà envoyés pour ce fichier. */
export interface InfosEnvoiRoblox {
  cleDefinie: boolean;
  groupe?: { id: string; nom?: string };
  /** Id du dernier envoi de ce fichier (et de cette scène), sur le compte et pour le groupe. */
  precedent: { compte?: string; groupe?: string };
}

export interface OptionsEnvoiRoblox {
  pourGroupe: boolean;
  /** Mettre à jour le modèle déjà envoyé (sinon : nouveau modèle). */
  mettreAJour: boolean;
}

/** Un Roblox Studio connecté à Lupo (plugin Lupo) ; id = session du plugin. */
export interface StudioRoblox {
  id: string;
  nom: string;
  mode?: string;
}

// ---------- Carte du jeu (étiquettes dans le code) ----------

/** Une étiquette `--@system Catégorie/Nom — description` trouvée dans un script. */
export interface EtiquetteSysteme {
  categorie: string;
  nom: string;
  description?: string;
  fichier: string; // chemin absolu
  ligne: number; // 1 = première ligne
}

/** De quoi vérifier le TypeScript d'un projet roblox-ts dans l'éditeur (`typesTs`). */
export interface TypesProjet {
  /** Le projet a un tsconfig.json. */
  typescript: boolean;
  /** Fichiers `.d.ts` des paquets `node_modules/@rbxts/*`. */
  libs: { chemin: string; texte: string }[];
  /** Nom du paquet (`@rbxts/services`) → son fichier de types. */
  paquets: Record<string, string>;
  /** Fichiers `.ts`/`.tsx` du dossier source (pour les `import` entre fichiers). */
  sources: { chemin: string; texte: string }[];
  baseUrl?: string;
  /** Dossier `node_modules/@rbxts` (pour les imports `@rbxts/x/sous-chemin`). */
  rbxts?: string;
  /** Les paquets sont installés (`npm install` fait). */
  nodeModules?: boolean;
}

export interface CarteJeu {
  nom: string; // nom du jeu
  systemes: EtiquetteSysteme[];
  /** Scripts Luau sans aucune étiquette (chemins absolus). */
  aClasser: string[];
  /** `require` trouvés dans le code : le script `de` utilise le script `vers` (chemins absolus, devinés par le nom du module). */
  dependances: { de: string; vers: string }[];
}

/** Une note qui correspond à une recherche, avec quelques lignes trouvées. */
export interface ResultatNote extends InfoNote {
  /** Le nom de la note correspond. */
  parNom: boolean;
  extraits: { ligne: number; texte: string }[];
}

// ---------- Notes (dossier Notes/ du projet) ----------

export interface InfoNote {
  chemin: string; // absolu
  nom: string; // sans « .md »
  dossier: string; // sous-dossier dans Notes/ ('' = racine)
}

/** Image jointe à un message : octets en base64 (sans le préfixe « data: »). */
export interface ImageJointe {
  media: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  donnees: string;
}

/** Type de glisser-déposer d'un asset de la bibliothèque vers le chat (contenu = `AssetGlisse` en JSON). */
export const MIME_ASSET = 'application/x-lupo-asset';

/** Ce qu'emporte un asset glissé de la bibliothèque vers un message. */
export interface AssetGlisse {
  id: string;
  nom: string;
  type: TypeAsset;
  /** Fichier (ou miniature) relatif à la bibliothèque, pour la vignette de la pastille. */
  vignette?: string;
  robloxId?: string;
}

/** Asset de la bibliothèque joint à un message, déjà copié dans le projet. */
export interface AssetJoint {
  nom: string;
  type: TypeAsset;
  /** Chemin relatif au projet. */
  chemin: string;
  robloxId?: string;
}

export interface Question {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

/** Qui répond dans une conversation (absent = Claude). */
export type Fournisseur = 'chatgpt';

/** Compte ChatGPT de Lupo ; `codex` = l'outil d'OpenAI est installé sur ce PC. */
export interface EtatChatgpt {
  codex: boolean;
  connecte: boolean;
  email?: string;
}

export interface ModeleChatgpt {
  id: string;
  nom: string;
  aide: string;
  efforts: string[];
  /** Effort du modèle quand rien n'est choisi. */
  effortDefaut?: string;
}

/** Limite de l'abonnement ChatGPT : % utilisé, durée de la fenêtre (min), date de remise à zéro (ms, 0 = inconnue). */
export interface QuotaChatgpt {
  pourcent: number;
  minutes: number;
  retour: number;
}

/** Événements simplifiés envoyés au chat. */
export type EvenementClaude =
  | { t: 'init'; sessionId: string; modele: string; mcp: { nom: string; etat: string }[]; commandes?: string[] }
  | { t: 'commandes'; liste: { nom: string; description: string }[] }
  | { t: 'texteDebut'; cle: string }
  | { t: 'delta'; cle: string; texte: string }
  | { t: 'texteComplet'; cle: string; texte: string }
  | { t: 'outil'; id: string; nom: string; entree: Record<string, unknown> }
  | { t: 'resultat'; id: string; contenu: string; erreur: boolean }
  /** Avancement d'un outil long (génération Meshy…) : s'applique au dernier outil en cours. */
  | { t: 'progression'; texte: string }
  | { t: 'permission'; demande: string; outil: string; entree: Record<string, unknown>; sessionPossible: boolean }
  | { t: 'question'; demande: string; questions: Question[] }
  | { t: 'choix'; demande: string; question: string; options: { nom: string; image?: string }[] }
  /** Outil chercher_exemples : l'utilisateur choisit un exemple (genre du jeu d'abord) et comment s'en servir. */
  | {
      t: 'exemples';
      demande: string;
      type: TypeInspiration;
      objet: string;
      genre: GenreJeu | null;
      duGenre: OptionExemple[];
      autres: OptionExemple[];
      /** Modèle 3D : style noté pour le projet (null = pas encore choisi : la carte le demande) et les vignettes. */
      style?: Style3D | null;
      styles?: OptionStyle3D[];
      /** IA d'images qui dessinera une maquette (« ChatGPT »…) ; null = aucune active (bouton grisé). */
      maquette?: string | null;
    }
  /** Outil choisir_da : direction artistique du jeu (forme + thème), avant la 1re création visuelle. */
  | { t: 'da'; demande: string; pour: string; da: DaJeu; proposition?: PropositionDa; styles: OptionStyle3D[] }
  /** Demande de validation d'un asset (outil demander_validation) : réponse dans le chat ou l'onglet Assets. */
  | { t: 'validation'; demande: string; asset: string; revision: number; nom: string; type: TypeAssetProjet; message?: string; image?: string; ecran?: string }
  | { t: 'validationRepondue'; demande: string; statut: string }
  | { t: 'demandeFermee'; demande: string }
  | { t: 'fin'; sessionId: string; coutUsd: number; dureeMs: number; erreur?: string; arrete?: boolean; suite?: boolean } // suite : un message envoyé pendant le tour lance un autre tour
  /** Remplissage de la conversation, mesuré juste après la fin d'un tour. */
  | { t: 'contexte'; contexte: ContexteConversation }
  /** Claude a résumé la conversation (tout seul, ou /compact). */
  | { t: 'compacte'; avant: number; auto: boolean }
  /** Identifiant (uuid) du message de Claude qui contient ces textes (`cle` commence par `message:`). */
  | { t: 'repere'; message: string; uuid: string }
  /** ChatGPT : part déjà utilisée des limites de l'abonnement (quand Codex la donne). */
  | { t: 'quota'; fenetres: QuotaChatgpt[] }
  | { t: 'erreur'; message: string }
  | { t: 'arrete' };

export type ReponsePermission =
  | { demande: string; decision: 'autoriser' | 'autoriserSession' | 'refuser' }
  | { demande: string; decision: 'repondre'; reponses: Record<string, string> }
  | { demande: string; decision: 'choisir'; index: number | null } // null = « Générer une autre »
  | { demande: string; decision: 'exemple'; exemple: string | null; mode: ModeExemple; details?: string; style?: ChoixStyle3D }
  | { demande: string; decision: 'da'; forme: Style3D; theme: string; palette?: string[]; ambiance?: string; ecarts?: string };

/** Style choisi sur la carte des exemples (modèle 3D). */
export interface ChoixStyle3D {
  style: Style3D;
  /** Seulement pour ce modèle (le style du jeu ne change pas). */
  ceModele?: boolean;
  /** Avec un exemple : garder le style de l'exemple au lieu de le refaire dans ce style. */
  garderExemple?: boolean;
}

// ---------- Mises à jour (vérifiées au lancement) ----------

export type EtatMiseAJour =
  | { etat: 'aucune' }
  | { etat: 'telechargement'; version: string; pourcent: number; recu: number; total: number }
  | { etat: 'installation'; version: string };

// ---------- Jeu Roblox du projet (map + publication) ----------

/** Jeu relié au projet (`<projet>/.logiciel/roblox.json`). */
export interface JeuRoblox {
  placeId: string;
  universeId: string;
  nom?: string;
}

/** Un jeu de « Mes jeux reliés » (un projet de l'utilisateur relié à son jeu Roblox). */
export interface JeuRelieInfo {
  projet: string;
  nom: string;
  /** Place de départ (destination des téléportations) ; '' = projet pas encore relié à un jeu Roblox. */
  placeId: string;
  universeId: string;
  /** Badge « a joué N min » de ce jeu (absent = pas encore créé : ce jeu ne donne pas le bonus). */
  badge?: string;
  badgeNom?: string;
  /** Le projet affiché. */
  actuel?: boolean;
}

/** Panneau Roblox → « Mes jeux reliés » pour un projet. */
export interface EtatJeuxRelies {
  relie: boolean;
  typescript: boolean;
  /** Le projet est relié à son jeu Roblox (obligatoire pour participer). */
  jeuRoblox: boolean;
  universeId?: string;
  badge?: string;
  badgeNom?: string;
  /** Les 3 fichiers de code sont dans le projet. */
  codePresent: boolean;
  /** Tous les jeux reliés, celui-ci compris (`actuel`). */
  jeux: JeuRelieInfo[];
  bonusAmi: number;
  bonusJeux: number;
  minutes: number;
}

/** Une place d'un projet à plusieurs places (`src/shared/listePlaces.json`). */
export interface PlaceProjet {
  nom: string;
  /** Numéro de la place sur Roblox ('0' = pas encore reliée). */
  placeId: string;
  /** Place de départ du jeu (celle où arrivent les joueurs). */
  depart: boolean;
}

/** Une place du jeu sur Roblox (« Chercher les places du jeu »). */
export interface PlaceDuJeuProjet {
  id: string;
  /** Nom donné sur Roblox. */
  nom: string;
  /** Place du projet déjà reliée à celle-ci. */
  placeProjet?: string;
  /** Sinon : nom de place proposé pour l'ajouter au projet. */
  suggestion?: string;
}

/** Une place a-t-elle déjà été publiée sur Roblox ? (date = dernière publication, ISO) */
export interface PublicationPlace {
  publiee: boolean;
  date?: string;
}

/** Contrôle avant publication (fenêtre « Publier ») : un point par sujet. */
export type IdControle = 'maturite' | 'chat' | 'hasard' | 'textures' | 'manette' | 'remotes' | 'cles' | 'pieges';

export interface PointControle {
  id: IdControle;
  /** ok = rien à faire ; attention = à vérifier ; probleme = à corriger ; inconnu = Lupo n'a pas pu regarder. */
  etat: 'ok' | 'attention' | 'probleme' | 'inconnu';
  /** Cas précis (l'interface écrit la phrase) : 'nonRempli', 'clavierSeul'… */
  cas: string;
  valeurs?: Record<string, string | number>;
  /** Endroits du code concernés : « src/server/x.ts:12 — montant ». */
  endroits?: string[];
  lien?: string;
}

export interface EtatControle {
  date: string;
  /** Studio relié a répondu au relevé (chat, champs de texte, images). */
  studio: boolean;
  /** Fichiers de code lus. */
  fichiers: number;
  points: PointControle[];
}

export interface InfosPlaces {
  /** Plusieurs places possibles seulement en TypeScript. */
  typescript: boolean;
  /** null = une seule place (mode habituel). */
  places: PlaceProjet[] | null;
}

/** Modèles de nouveau projet (`templates.ts`). */
export type ModeleNouveauProjet = 'complet' | 'typescript';

/** Map récupérée depuis Roblox (`<projet>/carte/carte.rbxl` + `carte.json`). */
export interface CarteRoblox {
  date: string; // ISO
  placeId: string;
  services: Record<string, number>; // nombre d'objets par service
  total: number;
}

// ---------- Versions du projet ----------

/**
 * Un point de retour du projet (`.logiciel/versions/`). Créé tout seul : fin du tour d'un agent, modifications
 * faites ailleurs (après un moment de calme), avant / après une restauration, publication sur Roblox.
 */
export interface VersionProjet {
  id: string;
  date: string; // ISO
  titre: string;
  /** « Claude #2 », « Toi »… (absent = modifications sans auteur connu). */
  auteur?: string;
  type: 'auto' | 'agent' | 'avantRestauration' | 'restauration' | 'publication';
  /** Nombre de fichiers suivis dans cette version. */
  fichiers: number;
  /** Changements par rapport à la version d'avant. */
  ajoutes: number;
  modifies: number;
  supprimes: number;
  /** Publiée sur Roblox (plume) : jamais effacée par le ménage des vieilles versions. */
  publiee?: boolean;
}

export interface ChangementVersion {
  chemin: string; // relatif au projet, avec des « / »
  etat: 'ajoute' | 'modifie' | 'supprime';
}

/** Ce que ferait (ou a fait) une restauration : chemins relatifs. */
export interface BilanRestauration {
  modifies: string[];
  recrees: string[];
  supprimes: string[];
}

// ---------- Plugin Studio de Lupo ----------

/** Une fenêtre Roblox Studio reliée à Lupo par le plugin. */
export interface StudioConnecte {
  session: string;
  placeId: string; // '0' = place pas encore publiée
  gameId: string;
  nom: string;
  version: string;
  /** Faux : Studio est resté ouvert pendant une mise à jour du plugin → à redémarrer. */
  aJour: boolean;
  /** Code de Lupo changé à la main dans ce Studio (50 premiers), et leur nombre total. */
  manuels?: ChangementManuel[];
  manuelsTotal?: number;
}

/** Un objet du code de Lupo changé à la main dans Studio (signalé par le plugin). */
export interface ChangementManuel {
  /** Chemin dans Studio, ex. « ServerScriptService.TS.main ». */
  chemin: string;
  /** modifie = source changée ; supprime = retiré ; ajoute = posé dans un dossier du code (sera supprimé à la prochaine synchro complète) ; renomme = nom changé (remis par une synchro complète). */
  type: 'modifie' | 'supprime' | 'ajoute' | 'renomme';
  /** renomme : le nom donné à la main dans Studio. */
  nouveauNom?: string;
}

/** Une jauge d'usage : pourcentage utilisé (0–100) et moment de remise à zéro (ms, ou null). */
export interface JaugeUsage {
  pct: number;
  reset: number | null;
}
export interface UsageClaude {
  cinqHeures: JaugeUsage | null;
  semaine: JaugeUsage | null;
  /** Lecture ratée : chiffres gardés de ce moment (ms), ou 0 si on n'a encore jamais rien lu. Absent = chiffres frais. */
  ancien?: number;
  /** Clé API : dépense notée par Lupo (dollars, prix de l'API), à la place des jauges d'abonnement. */
  depense?: DepenseClaude;
}
/** Demande du bouton « Générer » de l'éditeur d'images. */
export interface GenerationEditeur {
  description: string;
  format: 'carre' | 'paysage' | 'portrait';
  transparent: boolean;
  nombre: number;
  service?: 'openai' | 'gemini' | 'chatgpt';
  /** PNG du calque choisi, comme image de départ (Gemini ou ChatGPT). */
  reference?: Uint8Array;
}

export interface DepenseClaude {
  jour: number;
  mois: number;
  /** Budget par mois (0 = aucun). */
  budget: number;
}

export interface EtatStudio {
  /** Plugin présent dans le dossier Plugins de Studio. */
  installe: boolean;
  erreur?: string;
  version: string;
  studios: StudioConnecte[];
}

/** Qui pilote Studio pour un projet (un agent à la fois) et qui attend son tour (ids d'agents, dans l'ordre). */
export interface ReservationStudio {
  pilote: string | null;
  attente: string[];
}

/** Un Studio qui reçoit le code d'un projet. */
export interface StudioSynchro {
  session: string;
  nom: string;
  placeId: string;
  /**
   * attente = rien envoyé encore ; envoi = en cours ; ok = Studio a le dernier code ; erreur = voir message ;
   * conflit = la place contient le code d'un autre projet (rien n'a été touché, il faut confirmer).
   */
  etat: 'attente' | 'envoi' | 'ok' | 'erreur' | 'conflit';
  message?: string;
  /** Projet à plusieurs places : la place dont ce Studio reçoit le code. */
  place?: string;
  /** Vrai : place choisie d'office (place de départ), pas reconnue par son numéro ni choisie à la main. */
  placeDevinee?: boolean;
  /** Heure (ms) du dernier envoi réussi. */
  derniere?: number;
  /** Code de Lupo changé à la main dans ce Studio (« Tout renvoyer » le remet). */
  manuels?: ChangementManuel[];
  manuelsTotal?: number;
}

/** Synchro du code d'un projet vers Roblox Studio (remplace Rojo). */
export interface EtatSynchro {
  actif: boolean;
  /** État du compilateur TypeScript (lu dans le terminal « TypeScript »). */
  compilation: 'inconnue' | 'encours' | 'ok' | 'erreurs';
  erreurs?: number;
  /** Premières lignes des erreurs du compilateur. */
  details?: string;
  /** Problème de lecture du projet (default.project.json…). */
  probleme?: string;
  /** Nombre de scripts envoyés. */
  scripts: number;
  studios: StudioSynchro[];
  /** Projet à plusieurs places : leurs noms (choix de la place de chaque Studio). */
  places?: string[];
  /** Jeu relié au projet : un Studio ouvert sur une autre place de ce jeu peut recevoir une place. */
  universeId?: string;
}

/** Onglet « Jeu » : dernier playtest (agent ou bouton « Rejouer les tests »). */
export interface BilanTest {
  date: string; // ISO
  reussi: boolean;
  /** Première ligne du compte rendu, sans « ✅ RÉUSSI — ». */
  resume: string;
  /** Scénario rejoué (« tous », chemin) ; absent = test avec du code. */
  scenario?: string;
}

/** Onglet « Jeu » : dernière vérification de la map. */
export interface BilanCarte {
  date: string; // ISO
  problemes: number;
  /** « 2 paire(s) de faces superposées · 0 objet(s) qui flottent · … » */
  resume: string;
  /** Nom de la place vérifiée (Studio). */
  place: string;
  cible?: string;
  coupe?: boolean;
}

export interface BilanJeu {
  playtest?: BilanTest;
  carte?: BilanCarte;
  /** Scénarios de Tests/ avec leur dernier résultat. */
  scenarios: { fichier: string; reussi?: boolean; date?: string; message?: string }[];
}

export interface Api {
  plateforme: string;
  /** Numéro de version de Lupo (package.json). */
  version(): Promise<string>;
  // Mise à jour au lancement
  etatMiseAJour(): Promise<EtatMiseAJour>;
  surMiseAJour(cb: (e: EtatMiseAJour) => void): () => void;
  /** « Continuer sans attendre » : la mise à jour s'installera à la fermeture. */
  reporterMiseAJour(): void;
  /** L'utilisateur veut fermer Lupo : l'interface vérifie les fichiers non enregistrés, puis appelle `quitter()`. */
  surDemandeFermeture(cb: () => void): () => void;
  /** Ferme vraiment Lupo (après vérification). */
  quitter(): void;
  // Projets
  listeProjets(): Promise<Projet[]>;
  choisirDossier(defaut?: string): Promise<string | null>;
  creerProjet(nom: string, parent: string, modele?: ModeleNouveauProjet): Promise<Projet>;
  ajouterProjetExistant(): Promise<Projet | null>;
  retirerProjet(chemin: string): Promise<void>;
  /** Accueil, clic droit : affiche le dossier du projet dans l'Explorateur Windows. */
  afficherProjet(chemin: string): Promise<void>;
  /** Accueil, mode « Éditer » : favori, icône, couleur. */
  modifierProjet(chemin: string, changements: ApparenceProjet): Promise<void>;
  /** Accueil, mode « Éditer » : nouvel ordre des cartes (chemins dans l'ordre voulu). */
  rangerProjets(chemins: string[]): Promise<void>;
  /** Choisit une image sur l'ordinateur → `data:` PNG 128 px au carré (null si annulé). */
  choisirIconeProjet(): Promise<string | null>;
  /** Ouvre un projet (plusieurs peuvent l'être en même temps). */
  ouvrirProjet(chemin: string): Promise<Projet>;
  /** Ferme un projet : ses agents, ses terminaux et la surveillance de ses fichiers. */
  fermerProjet(chemin: string): Promise<void>;
  /** Titre de la fenêtre (projet affiché, ou null = Accueil). */
  titreFenetre(nom: string | null): Promise<void>;
  dossierParDefaut(): Promise<string>;
  // Fichiers (limités aux projets ouverts)
  lireDossier(chemin: string): Promise<Entree[]>;
  /** Tous les fichiers du projet (chemins absolus), pour la recherche du menu Ctrl+K. */
  tousLesFichiers(projet: string): Promise<string[]>;
  lireFichier(chemin: string): Promise<{ texte: string } | { binaire: true }>;
  ecrireFichier(chemin: string, texte: string): Promise<void>;
  afficherDansExplorateur(chemin: string): Promise<void>;
  surFichiersChanges(cb: (chemins: string[]) => void): () => void;
  // Bibliothèque
  listeAssets(): Promise<Asset[]>;
  importerAssets(): Promise<number>;
  ajouterAssetAuProjet(id: string, projet: string): Promise<string>;
  modifierAsset(id: string, patch: Partial<Pick<Asset, 'nom' | 'tags' | 'robloxId'>>): Promise<void>;
  supprimerAsset(id: string): Promise<boolean>;
  afficherAsset(id: string): Promise<void>;
  copier(texte: string): Promise<void>;
  surBibliothequeChangee(cb: () => void): () => void;
  // Inspirations
  listeInspirations(): Promise<Inspiration[]>;
  /** Ajoute une capture (fenêtre de choix du fichier si `image` est omis). Renvoie null si annulé. */
  ajouterInspiration(o: {
    nom: string;
    type: TypeInspiration;
    genre: GenreJeu;
    /** Chemin d'une image du disque ; sinon `donnees` (image collée, data URL) ; sinon fenêtre de choix. */
    image?: string;
    donnees?: string;
    tags?: string[];
    note?: string;
  }): Promise<Inspiration | null>;
  /** Interfaces et modèles 3D faits dans mes jeux (tous les projets connus). */
  creationsMesJeux(): Promise<CreationMonJeu[]>;
  /** Range une création d'un de mes jeux dans les Inspirations (vrais fichiers gardés). */
  ajouterCreationMonJeu(projet: string, asset: string, genre: GenreJeu): Promise<Inspiration>;
  modifierInspiration(id: string, patch: Partial<Pick<Inspiration, 'nom' | 'tags' | 'note' | 'genre' | 'type'>>): Promise<Inspiration>;
  supprimerInspiration(id: string): Promise<boolean>;
  afficherInspiration(id: string): Promise<void>;
  /** Genre du jeu du projet (null = pas encore déduit). */
  genreDuProjet(projet: string): Promise<GenreJeu | null>;
  definirGenreProjet(projet: string, genre: GenreJeu): Promise<GenreJeu>;
  /** Style 3D du projet (null = pas encore choisi). */
  styleDuProjet(projet: string): Promise<Style3D | null>;
  definirStyleProjet(projet: string, style: Style3D): Promise<Style3D>;
  /** Les styles 3D avec leur vignette, dans l'ordre de la carte. */
  optionsStyles3D(): Promise<OptionStyle3D[]>;
  surInspirationsChangees(cb: () => void): () => void;
  // Aperçu 3D
  apercu3D(source: SourceModele, scene?: string): Promise<ResultatApercu>;
  ouvrirDansBlender(source: SourceModele): Promise<void>;
  /** Exporte en FBX (à côté du fichier, dossier `<nom>_export`) puis envoie sur Roblox. Étapes : `surEtapeRoblox`. */
  envoyerVersRoblox(source: SourceModele, scene: string | undefined, options: OptionsEnvoiRoblox): Promise<ResultatEnvoiRoblox>;
  infosEnvoiRoblox(source: SourceModele, scene?: string): Promise<InfosEnvoiRoblox>;
  /** Réglages faits à la main dans l'aperçu (`<modèle>.lupo.json`) ; `fichier` = chemin de ce fichier. */
  reglagesModele(source: SourceModele, scene?: string): Promise<{ reglages: ReglagesModele; fichier: string }>;
  ecrireReglagesModele(source: SourceModele, scene: string | undefined, reglages: ReglagesModele): Promise<void>;
  /** Enregistre une capture ou un export du modèle (fenêtre « Enregistrer sous », dossier du modèle). */
  exporterModele(source: SourceModele, nom: string, extension: string, base64: string): Promise<string | null>;
  surEtapeRoblox(cb: (fichier: string, texte: string) => void): () => void;
  /** Clé Roblox présente + groupe réglé (pour le bouton « Mettre en jeu » d'une animation). */
  infosAnimationRoblox(): Promise<{ cleDefinie: boolean; groupe?: { id: string; nom?: string } }>;
  /** Image d'un id Roblox pour les aperçus (data URL, null si introuvable). */
  imageRoblox(projet: string, id: string): Promise<string | null>;
  /** Texture livrée avec Roblox Studio (`rbxasset://textures/…`) ; les `.dds` sont à décoder (renderer/dds.ts). */
  textureStudio(adresse: string): Promise<{ type: 'png' | 'jpg' | 'dds'; base64: string } | null>;
  /**
   * « Mettre en jeu » : fabrique la vraie animation Roblox (KeyframeSequence .rbxm, par Lune) depuis `donnees`
   * (`versRoblox` de l'interface), la publie par Open Cloud (type Animation) et écrit `roblox` dans le fichier.
   * Étapes : `surEtapeRoblox` (clé = chemin).
   */
  mettreAnimationEnJeu(
    chemin: string,
    donnees: unknown,
    empreinte: string,
    pourGroupe: boolean,
  ): Promise<{ assetId: string; groupe?: { id: string; nom?: string } }>;
  /** Groupe Roblox pour les envois (clé créée dans le groupe). null = l'oublier. */
  reglerGroupeRoblox(g: { id: string; cle: string } | null): Promise<Reglages>;
  /** Studio ouverts, puis insertion d'un modèle dans la place ouverte. */
  studiosRoblox(): Promise<StudioRoblox[]>;
  insererDansStudio(studioId: string, assetId: string, nom: string): Promise<string>;
  /** Plugin Lupo dans Studio : installé ? quels Studios sont connectés ? */
  etatStudio(): Promise<EtatStudio>;
  surEtatStudio(cb: (e: EtatStudio) => void): () => void;
  /** Réservation de Studio : l'agent qui le pilote et la file d'attente des autres. */
  reservationStudio(projet: string): Promise<ReservationStudio>;
  surReservationStudio(cb: (projet: string, e: ReservationStudio) => void): () => void;
  /** Photographie la vue 3D du Studio du projet (mêmes options que les outils studio_capture / studio_rafale). */
  capturerStudio(
    projet: string,
    options: { cible?: string; vues?: string[]; recul?: number; images?: number; duree?: number; delai?: number; garderVue?: boolean; code?: string },
  ): Promise<{ fichier: string; texte: string }>;
  /** Outils Studio des agents (studio_arbre / studio_logs / studio_code / studio_playtest) → texte rendu à l'agent. */
  outilStudio(projet: string, nom: 'arbre' | 'logs' | 'code' | 'playtest' | 'verifier_map', options: Record<string, unknown>): Promise<string>;
  /** Onglet « Jeu » : derniers résultats des tests et de la vérification de la map. */
  bilanJeu(projet: string): Promise<BilanJeu>;
  surBilanJeu(cb: (projet: string) => void): () => void;
  /** Image d'un projet ouvert → data URL (null si trop grosse ou pas une image). */
  imageProjet(chemin: string): Promise<string | null>;
  /** Synchro du code vers Studio : démarrer / arrêter, choisir les Studios, tout renvoyer. */
  etatSynchro(projet: string): Promise<EtatSynchro>;
  demarrerSynchro(projet: string): Promise<EtatSynchro>;
  arreterSynchro(projet: string): Promise<EtatSynchro>;
  /** `forcer` : remplacer le code d'un autre projet présent dans cette place (après confirmation). */
  lierStudioSynchro(projet: string, session: string, lier: boolean, forcer?: boolean): Promise<EtatSynchro>;
  renvoyerSynchro(projet: string): Promise<EtatSynchro>;
  surEtatSynchro(cb: (projet: string, e: EtatSynchro) => void): () => void;
  /** Projet à plusieurs places : ce Studio reçoit le code de la place `place` (son numéro est retenu pour la suite). */
  choisirPlaceStudio(projet: string, session: string, place: string): Promise<EtatSynchro>;
  // Plusieurs places dans le projet
  infosPlaces(projet: string): Promise<InfosPlaces>;
  /** Passe en « plusieurs places » ; la place actuelle prend le nom `nomActuelle`. */
  activerPlaces(projet: string, nomActuelle: string): Promise<InfosPlaces>;
  /** `placeId` : place déjà créée sur Roblox (trouvée par `placesDuJeu`). */
  ajouterPlace(projet: string, nom: string, placeId?: string): Promise<InfosPlaces>;
  /** Places du jeu relié sur Roblox (créées dans Studio → Gestionnaire de ressources). */
  placesDuJeu(projet: string): Promise<PlaceDuJeuProjet[]>;
  retirerPlace(projet: string, nom: string): Promise<InfosPlaces>;
  definirPlaceDepart(projet: string, nom: string): Promise<InfosPlaces>;
  /** `texte` = lien ou numéro de la place Roblox ('0' = délier). */
  relierPlace(projet: string, nom: string, texte: string): Promise<InfosPlaces>;
  /** Le jeu relié est-il public et actif ? null = pas de jeu relié ou Roblox ne répond pas. */
  accesJeu(projet: string): Promise<{ public: boolean; actif: boolean } | null>;
  /** Dernière publication de chaque place reliée (clé = numéro de place ; absente = Roblox n'a pas répondu). */
  publicationsPlaces(projet: string): Promise<Record<string, PublicationPlace>>;
  /** Contrôle avant publication : maturité, chat, tirages payants, textures, manette, remotes. */
  controlePublication(projet: string): Promise<EtatControle>;
  /** Un agent demande de montrer un modèle (outil montrer_modele). */
  surMontrerModele(cb: (projet: string, chemin: string) => void): () => void;
  /** Un agent veut voir une animation (outil voir_animation) : l'interface dessine la planche et répond. */
  surDemandePlancheAnimation(cb: (id: string, texte: string, options: OptionsPlancheAnimation) => void): () => void;
  repondrePlancheAnimation(id: string, r: ResultatPlancheAnimation): void;
  /** Un agent veut voir un écran / un effet / une cinématique : l'interface dessine et répond. */
  surDemandeRenduApercu(cb: (id: string, d: DemandeRenduApercu) => void): () => void;
  repondreRenduApercu(id: string, r: ResultatPlancheAnimation): void;
  // Jeu Roblox du projet
  /** `place` : projet à plusieurs places, la map de cette place (sinon la place de départ). */
  infosJeuRoblox(projet: string, place?: string): Promise<{ jeu: JeuRoblox | null; carte: CarteRoblox | null; cleDefinie: boolean }>;
  /** `texte` = lien du jeu ou numéro de place ; null = délier. */
  relierJeuRoblox(projet: string, texte: string | null): Promise<JeuRoblox | null>;
  /** Mes jeux reliés (bonus ami / bonus entre mes jeux / téléportation). */
  etatJeuxRelies(projet: string): Promise<EtatJeuxRelies>;
  definirJeuRelie(projet: string, actif: boolean): Promise<EtatJeuxRelies>;
  /** Lien ou numéro du badge « a joué N min » ; '' = l'oublier. */
  definirBadgeJeuRelie(projet: string, texte: string): Promise<EtatJeuxRelies>;
  /** Télécharge la dernière place sauvegardée et en garde la map (sans le code). Étapes : `surEtapeJeuRoblox`. */
  recupererCarteRoblox(projet: string, place?: string): Promise<CarteRoblox>;
  surEtapeJeuRoblox(cb: (projet: string, texte: string) => void): () => void;
  // Versions du projet (points de retour)
  listerVersions(projet: string): Promise<VersionProjet[]>;
  /** Crée une version maintenant (null = rien n'a changé depuis la dernière). */
  creerVersion(projet: string, titre: string, auteur?: string, type?: 'auto' | 'agent'): Promise<VersionProjet | null>;
  /** Fichiers changés par cette version (par rapport à celle d'avant). */
  changementsVersion(projet: string, id: string): Promise<ChangementVersion[]>;
  /** Contenu d'un fichier avant / après cette version (null = absent ; binaire = pas affichable). */
  contenuVersion(projet: string, id: string, chemin: string): Promise<{ avant: string | null; apres: string | null; binaire?: boolean }>;
  /** Ce que la restauration changerait dans le projet (rien n'est touché). */
  apercuRestauration(projet: string, id: string): Promise<BilanRestauration>;
  /** Remet le projet comme dans cette version (l'état actuel est d'abord gardé dans une version). */
  restaurerVersion(projet: string, id: string): Promise<BilanRestauration>;
  /** « J'ai publié » (publication faite dans Studio) : version marquée d'une plume, jamais effacée. */
  marquerPubliee(projet: string, note?: string): Promise<VersionProjet>;
  /** La liste des versions d'un projet a changé. */
  surVersions(cb: (projet: string) => void): () => void;
  // Assets du projet (onglet Assets)
  listerAssetsProjet(projet: string): Promise<AssetProjet[]>;
  /** Accepter (puis publication sur Roblox si possible) ou Refaire une révision « à valider ». */
  repondreAsset(projet: string, id: string, revision: number, r: ReponseAsset): Promise<AssetProjet>;
  /** Publie la révision courante (validée) sur Roblox. Étapes : `surEtapeAsset`. */
  publierAsset(projet: string, id: string): Promise<AssetProjet>;
  /** Rend une révision « courante ». */
  restaurerAsset(projet: string, id: string, revision: number): Promise<AssetProjet>;
  /** Supprime l'asset et ses copies (une demande ouverte est annulée). */
  supprimerAssetProjet(projet: string, id: string): Promise<void>;
  /** Fichier d'une révision (image, son) en data URL ; null s'il est trop gros ou absent. */
  mediaAsset(projet: string, relatif: string): Promise<string | null>;
  /** Bouton « Créer » : quels générateurs sont branchés. */
  outilsCreation(): Promise<OutilsCreation>;
  /** Lance une fabrication à la main ; l'asset apparaît tout de suite « en cours » (avancement : `surEtapeAsset`). */
  creerAsset(projet: string, d: DemandeCreation): Promise<{ id: string; n: number }>;
  /** Arrête une fabrication lancée avec « Créer ». */
  annulerCreation(projet: string, id: string): Promise<void>;
  // Recettes (consignes gardées, communes à tous les projets)
  listerRecettes(): Promise<Recette[]>;
  /** « Garder la recette » : Haiku propose un nom et la consigne avec {sujet} (rien n'est encore gardé). */
  preparerRecette(projet: string, asset: string, revision: number): Promise<{ nom: string; prompt: string; outil: OutilCreation }>;
  garderRecette(projet: string, asset: string, revision: number, r: { nom: string; prompt: string }): Promise<Recette>;
  modifierRecette(id: string, r: { nom?: string; prompt?: string }): Promise<Recette>;
  supprimerRecette(id: string): Promise<void>;
  /** Vignette de l'exemple en data URL (null = pas d'image). */
  imageRecette(id: string): Promise<string | null>;
  surRecettes(cb: () => void): () => void;
  // Skills perso (« En faire un skill » sur une recette ; communs à tous les projets, jamais dans un projet)
  listerSkills(): Promise<InfoSkill[]>;
  /** Sonnet écrit le skill d'une recette (rien n'est gardé) ; un skill déjà fait pour cette recette est réécrit. */
  ecrireSkillRecette(projet: string, recette: string): Promise<PropositionSkill>;
  arreterSkillRecette(): Promise<void>;
  lireSkillPerso(id: string): Promise<PropositionSkill>;
  /** Garde le skill (remplace celui de même id) ; vaut pour les nouveaux agents. Renvoie son id. */
  garderSkillPerso(p: PropositionSkill): Promise<string>;
  supprimerSkillPerso(id: string): Promise<Reglages>;
  surSkills(cb: () => void): () => void;
  surAssetsProjet(cb: (projet: string) => void): () => void;
  /** Un asset publié vient d'être refusé par la modération de Roblox. */
  surModerationAsset(cb: (m: { projet: string; nom: string; etat: EtatModeration }) => void): () => void;
  surEtapeAsset(cb: (projet: string, id: string, texte: string) => void): () => void;
  // Onglet Sons
  etatSons(projet: string): Promise<EtatSons>;
  /** Écrit `listeSons.json` (le jeu le reçoit à la synchro suivante). */
  ecrireSons(projet: string, sons: FichierSons): Promise<void>;
  /** Crée `listeSons.json` + le module qui joue les sons (projets TypeScript). */
  preparerSons(projet: string): Promise<EtatSons>;
  /** Où le code joue chaque action (nom → endroits). */
  usagesSons(projet: string, noms: string[]): Promise<Record<string, UsageSon[]>>;
  /** Contenu d'un son Roblox (téléchargé avec la clé Roblox, gardé en cache). */
  sonRoblox(id: string): Promise<Uint8Array>;
  /** Recherche dans les sons gratuits du Creator Store. */
  chercherSonsRoblox(texte: string, page?: string): Promise<{ sons: SonCreatorStore[]; suite?: string }>;
  /** Choisit un fichier son du PC et l'envoie sur Roblox (avancement : `surEtapeSon`). null = annulé. */
  envoyerSonPc(): Promise<{ id: string; nom: string } | null>;
  surEtapeSon(cb: (texte: string) => void): () => void;
  // Découpeur de sons
  /** Choisit un son sur le PC (null = annulé). */
  choisirSonPc(): Promise<SonOuvert | null>;
  lireSonLocal(ref: RefSonLocal): Promise<SonOuvert>;
  /** Recherche Freesound (clé du service « Freesound »). `page` commence à 1. */
  chercherFreesound(texte: string, page?: number): Promise<{ sons: SonFreesound[]; total: number; suite?: number }>;
  /** Aperçu mp3 d'un son Freesound (gardé en cache). */
  apercuFreesound(id: number, url: string): Promise<Uint8Array>;
  /** Range le morceau dans la Bibliothèque (+ envoi sur Roblox si demandé). */
  creerSonBibli(d: CreationSon): Promise<{ asset: Asset; robloxId?: string; erreurRoblox?: string }>;
  /** « Ajouter un son » : son Freesound tel quel → Bibliothèque + envoi sur Roblox (avancement : surEtapeSon). */
  ajouterFreesound(s: SonFreesound): Promise<{ id: string; nom: string }>;
  // Onglet Images
  listeDocsImage(projet: string): Promise<InfoDocImage[]>;
  lireDocImage(projet: string, id: string): Promise<string>;
  /** Enregistre le document (calques) ; `infos` sans id = nouveau document. Renvoie l'id. */
  ecrireDocImage(projet: string, id: string | null, doc: string, infos: Omit<InfoDocImage, 'id' | 'maj'>): Promise<string>;
  supprimerDocImage(projet: string, id: string): Promise<void>;
  /** Couleurs du projet (null = pas encore de palette). */
  paletteImages(projet: string): Promise<string[] | null>;
  ecrirePaletteImages(projet: string, couleurs: string[]): Promise<void>;
  /** Image du PC (fenêtre), de la Bibliothèque ou d'un projet ouvert ; null = annulé. */
  lireImage(ref: RefImage): Promise<ImageOuverte | null>;
  /** PNG final → Bibliothèque (remplace l'asset du document s'il existe) + envoi sur Roblox (étapes : surEtapeImage). */
  creerImageBibli(d: CreationImage): Promise<ResultatCreationImage>;
  /** Plusieurs PNG dans un dossier choisi (export multi-tailles) ; null = annulé, sinon le dossier. */
  exporterImages(fichiers: { nom: string; octets: Uint8Array }[]): Promise<string | null>;
  /** Image d'un calque envoyée sur Roblox pour un écran (cache par empreinte) → « rbxassetid://… ». */
  envoyerImageEcran(projet: string, octets: Uint8Array, nom: string): Promise<string>;
  /** Écrit l'écran dans StarterGui (fichier + default.project.json) → chemin relatif. */
  ecrireEcranRoblox(projet: string, nom: string, json: string): Promise<string>;
  surEtapeImage(cb: (texte: string) => void): () => void;
  /** Un agent a créé ou modifié une image d'un projet (onglet Images à rafraîchir). */
  surDocsImage(cb: (projet: string) => void): () => void;
  /** Le modèle de retrait du fond est-il déjà sur le PC ? */
  modeleDetourage(qualite: QualiteDetourage): Promise<{ present: boolean; taille: number }>;
  /** Télécharge le modèle s'il manque (avancement : surTelechargementModele), puis renvoie son adresse `bibli://ia/…`. */
  preparerModeleDetourage(qualite: QualiteDetourage): Promise<string>;
  /** Détourage haute qualité dans le processus principal (onnxruntime-node) : tenseur 1×3×n×n normalisé → sortie brute. */
  detourerNatif(entree: Float32Array, n: number): Promise<{ donnees: Float32Array; dims: number[] }>;
  /** Agrandit ×4 une image RGB (3 octets / pixel, 1024 px de côté au plus) avec Real-ESRGAN. */
  agrandirImage(rgb: Uint8Array, l: number, h: number): Promise<Uint8Array>;
  /** Carte des exemples : dessine une maquette (`demande` = celle de l'agent, pour l'avancement et l'arrêt). */
  creerMaquette(projet: string, demande: string, d: DemandeMaquette): Promise<Maquette>;
  arreterMaquette(demande: string): Promise<void>;
  /** Range la maquette dans les Inspirations. */
  garderMaquette(projet: string, id: string, o: { nom: string; type: TypeInspiration; genre: GenreJeu | null }): Promise<void>;
  surEtapeMaquette(cb: (demande: string, texte: string) => void): () => void;
  /** Bouton « Générer » de l'éditeur d'images : data URL PNG des images faites + prompt envoyé s'il a été amélioré. */
  genererImageEditeur(projet: string, d: GenerationEditeur): Promise<{ images: string[]; prompt?: string }>;
  surTelechargementModele(cb: (qualite: QualiteDetourage, recu: number, total: number) => void): () => void;
  /** Un agent veut retoucher une image : l'interface fabrique et répond. */
  surDemandeRetouche(cb: (id: string, d: DemandeRetouche) => void): () => void;
  repondreRetouche(id: string, r: ResultatRetouche): void;
  // Carte du jeu et notes (projet = chemin du projet ouvert concerné)
  lireCarte(projet: string): Promise<CarteJeu>;
  /** Déclarations `@rbxts` + sources du projet, pour que l'éditeur vérifie le TypeScript. */
  typesTs(projet: string): Promise<TypesProjet>;
  listeNotes(projet: string): Promise<InfoNote[]>;
  chercherNotes(projet: string, texte: string): Promise<ResultatNote[]>;
  /** Crée `Notes/<nom>.md` (ou renvoie la note si elle existe déjà). */
  creerNote(projet: string, nom: string): Promise<string>;
  /** Image d'une note (`![[x.png]]`) en data URL, ou null si elle est introuvable dans le projet. */
  imageNote(projet: string, note: string, ref: string): Promise<string | null>;
  /** Fenêtre « Enregistrer sous » puis écriture ; renvoie le chemin choisi, ou null si annulé. `base64` = contenu binaire. */
  exporter(projet: string, nom: string, extension: string, contenu: string, base64: boolean): Promise<string | null>;
  // Terminaux (id unique pour tous les projets ouverts)
  creerTerminal(id: string, opts: { projet: string; commande?: 'rojo' | 'typescript' | 'claude'; sessionId?: string }): Promise<void>;
  ecrireTerminal(id: string, donnees: string): void;
  redimTerminal(id: string, cols: number, lignes: number): void;
  fermerTerminal(id: string): void;
  surTerminal(cb: (id: string, donnees: string) => void): () => void;
  surFinTerminal(cb: (id: string, code: number) => void): () => void;
  // Claude (plusieurs agents en parallèle, identifiés par projet + `agent`)
  /** `role` : consignes d'équipe de cet agent (prises en compte seulement quand sa session démarre). */
  /** `fourche` : avec `reprendre`, la nouvelle session repart d'une copie coupée à ce message (uuid). */
  envoyerClaude(
    projet: string,
    agent: string,
    texte: string,
    mode: ModePermission,
    modele: string,
    reprendre?: string,
    effort?: string,
    images?: ImageJointe[],
    role?: string,
    fourche?: string,
  ): Promise<void>;
  /** Fiche de passation écrite par Haiku à partir du texte d'une conversation (cache froid : bien moins cher que de la relire). */
  redigerFiche(projet: string, transcription: string): Promise<{ texte: string; coutUsd: number }>;
  /** Enregistre une fiche de passation dans `<projet>/.logiciel/passations/<id>.md` ; renvoie le chemin. */
  ecrireFiche(projet: string, id: string, texte: string): Promise<string>;
  /** Chemin d'un fichier choisi ou glissé dans l'interface ('' s'il n'est pas sur le disque, ex. image collée). */
  cheminDuFichier(fichier: File): string;
  interrompreClaude(projet: string, agent: string): Promise<void>;
  fermerAgent(projet: string, agent: string): Promise<void>;
  changerMode(projet: string, agent: string, mode: ModePermission): Promise<void>;
  changerModele(projet: string, agent: string, modele: string): Promise<void>;
  changerEffort(projet: string, agent: string, effort: string): Promise<void>;
  /** Choix automatique : route un message tapé dans le chat (règles, Haiku si flou) ; réponse rapide si c'est une discussion. */
  routerMessage(projet: string, agent: string, m: { texte: string; historique: string; jointes: boolean; dernierAgent?: string }): Promise<ResultatRoutage>;
  /** Bouton Stop pendant le routage. */
  annulerRoutage(projet: string, agent: string): Promise<void>;
  /** « Passer à l'agent complet » sous une réponse rapide (noté dans le journal du routage). */
  noterCorrectionRoutage(texte: string): Promise<void>;
  /** Bilan du journal du routage (Réglages → Agents). */
  bilanRoutage(jours?: number): Promise<BilanRoutage>;
  repondrePermission(projet: string, agent: string, r: ReponsePermission): void;
  // ChatGPT (conseiller, lecture seule) : ses réponses arrivent par `surClaude`, comme celles de Claude
  etatChatgpt(): Promise<EtatChatgpt>;
  /** Ouvre le navigateur et attend la fin de la connexion. */
  connecterChatgpt(): Promise<EtatChatgpt>;
  annulerConnexionChatgpt(): Promise<void>;
  /** Faux : effacé de ce PC, mais OpenAI n'a pas confirmé. */
  deconnecterChatgpt(): Promise<boolean>;
  modelesChatgpt(): Promise<ModeleChatgpt[]>;
  /** Limites de l'abonnement, lues par le Codex de ce PC ; null = Codex absent, pas connecté ou sur un autre compte. */
  quotaChatgpt(): Promise<QuotaChatgpt[] | null>;
  envoyerChatgpt(
    projet: string,
    agent: string,
    texte: string,
    o: { modele?: string; effort?: string; reprendre?: string; images?: ImageJointe[]; role?: string },
  ): Promise<void>;
  interrompreChatgpt(projet: string, agent: string): Promise<void>;
  surCompteChatgpt(cb: (e: EtatChatgpt) => void): () => void;
  surClaude(cb: (projet: string, agent: string, ev: EvenementClaude) => void): () => void;
  // Historique des conversations (enregistré dans le projet)
  listeConversations(projet: string): Promise<InfoConversation[]>;
  lireConversation(projet: string, id: string): Promise<Conversation>;
  ecrireConversation(projet: string, c: Conversation): Promise<void>;
  supprimerConversation(projet: string, id: string): Promise<void>;
  /** Change le titre d'une conversation sans la faire remonter dans la liste. */
  renommerConversation(projet: string, id: string, titre: string): Promise<void>;
  /** Conversations dont le titre ou le texte contient tous les mots (sans tenir compte des accents). */
  chercherConversations(projet: string, texte: string): Promise<InfoConversation[]>;
  conversationsOuvertes(projet: string): Promise<ConversationsOuvertes | null>;
  /** Agents qui seront rouverts dans un projet connu de Lupo, même fermé (lecture seule). */
  apercuAgents(projet: string): Promise<{ agents: ApercuAgent[]; actif: number }>;
  ecrireConversationsOuvertes(projet: string, o: ConversationsOuvertes): Promise<void>;
  /** Écrit une ligne dans le journal d'erreurs (`%APPDATA%\Lupo\journal.log`). */
  journaliser(niveau: string, message: string): void;
  /** Ouvre journal.log ; renvoie un texte d'erreur si l'ouverture échoue. */
  ouvrirJournal(): Promise<string | null>;
  /** Entrées du journal, la plus récente d'abord. */
  lireJournal(): Promise<EntreeJournal[]>;
  /** Efface le journal (et l'ancien). */
  viderJournal(): Promise<void>;
  /** Envoie les dernières entrées du journal (nettoyées) au créateur ; renvoie un texte d'erreur si ça échoue. */
  envoyerRapport(): Promise<string | null>;
  /** Appelé à chaque nouvelle ligne du journal (main ou interface). */
  surNouvelleErreur(cb: () => void): () => void;
  // Réglages
  lireReglages(): Promise<Reglages>;
  ecrireReglages(r: { auth?: ModeAuth; cleApi?: string; modele?: string; assistantFini?: boolean; onglets?: Onglets; equipes?: Equipe[] }): Promise<Reglages>;
  changerRacine(dossier: string): Promise<Reglages>;
  /** 'choisir' = fenêtre pour désigner blender.exe ; 'auto' = revenir à la détection automatique. */
  reglerBlender(mode: 'choisir' | 'auto'): Promise<Reglages>;
  /** Active ou désactive un skill (pris en compte par les nouveaux agents). */
  /** `pour` absent = agents Claude. */
  reglerSkill(id: string, actif: boolean, pour?: 'chatgpt'): Promise<Reglages>;
  /** Mémoire des agents pour tous les projets (« souviens-toi que… »), une phrase par souvenir. */
  memoireGlobale(): Promise<string[]>;
  /** Remplace la mémoire de tous les projets ; renvoie la liste nettoyée (sans doublons). */
  ecrireMemoireGlobale(lignes: string[]): Promise<string[]>;
  reglerService(id: IdService, m: { actif?: boolean; cle?: string }): Promise<Reglages>;
  /** Teste une clé (celle donnée, sinon celle enregistrée). 'anthropic' = clé Claude. */
  testerService(id: IdService | 'anthropic', cle?: string): Promise<ResultatTest>;
  detecter(): Promise<Detections>;
  /** Ouvre une fenêtre PowerShell qui installe Claude Code (source officielle) ou lance sa connexion. */
  /** Fenêtre PowerShell : installer / connecter Claude Code, ou installer Node.js ('node'). */
  preparerClaude(action: 'installer' | 'connecter' | 'node'): Promise<void>;
  /** Déconnecte Claude Code du compte actuel (pour se reconnecter avec un autre). */
  deconnecterClaude(): Promise<void>;
  /** Fenêtre PowerShell : installer Codex (OpenAI) ou le connecter au compte ChatGPT (images avec l'abonnement). */
  preparerCodex(action: 'installer' | 'connecter'): Promise<void>;
  deconnecterCodex(): Promise<void>;
  /** Usage de l'abonnement Claude (5 h + semaine) ; `null` si indisponible (clé API, hors ligne, pas connecté). */
  usageClaude(): Promise<UsageClaude | null>;
  /** Nouveaux chiffres d'usage reçus pendant un tour d'agent : relire `usageClaude`. */
  surUsageClaude(cb: () => void): () => void;
  /** Change une ou plusieurs préférences. */
  reglerPrefs(p: Partial<Preferences>): Promise<Reglages>;
  /** Notification Lupo (petite fenêtre en bas à droite + son) ; vrai si l'utilisateur a cliqué dessus. */
  notifier(n: DemandeNotification): Promise<boolean>;
  /** Choisir un autre son de notification (fenêtre de choix) ou revenir au son de base. */
  changerSonNotification(mode: 'choisir' | 'base'): Promise<Reglages>;
  // Radar Roblox
  etatRadar(): Promise<EtatRadar>;
  surEtatRadar(cb: (e: EtatRadar) => void): () => void;
  /** Jeux suivis avec leurs indicateurs (filtres et tris faits par l'interface). */
  listeRadar(): Promise<LigneRadar[]>;
  detailRadar(id: number): Promise<DetailRadar>;
  /** Relevé tout de suite (sans attendre la demi-heure). */
  releverRadar(): Promise<void>;
  pauseRadar(pause: boolean): Promise<EtatRadar>;
  /** Jeux et thèmes en favori, alertes récentes, réglages des alertes. */
  favorisRadar(): Promise<FavorisRadar>;
  /** Ajoute (actif) ou retire un favori : un jeu (cle = id) ou un thème (cle = mot-clé). */
  favoriRadar(type: 'jeu' | 'theme' | 'createur', cle: string, actif: boolean): Promise<FavorisRadar>;
  /** Thèmes des jeux suivis (recalculés après chaque relevé). */
  themesRadar(): Promise<ThemeTendance[]>;
  /**
   * Top 50 « Coup de cœur ». 'lire' = le dernier calculé (null si aucun) ; 'si-vieux' = le recalcule s'il a plus de 20 h
   * (ou une autre langue) ; 'forcer' = le recalcule. Le calcul demande ~30 s à Haiku.
   */
  coupsDeCoeurRadar(mode: 'lire' | 'si-vieux' | 'forcer', langue: Langue): Promise<CoupsDeCoeurRadar | null>;
  detailThemeRadar(cle: string): Promise<DetailThemeRadar>;
  /** Élan YouTube d'un thème : `chercher` = relire sur YouTube si le relevé gardé a plus de 12 h (`forcer` : tout de suite) ; `jeux` = noms des plus gros jeux du thème (pour garder les vidéos qui en parlent vraiment). */
  videosThemeRadar(cle: string, chercher?: 'si-vieux' | 'forcer', jeux?: string[]): Promise<ReponseVideosTheme>;
  /** Résumé Gemini d'une vidéo (« Pourquoi ça plaît ? »), gardé avec les vidéos du thème. */
  resumerVideoRadar(cle: string, video: string): Promise<string>;
  /** Studios et joueurs créateurs connus du radar. */
  createursRadar(): Promise<CreateurRadar[]>;
  /** Jeux d'un studio (sa liste est relue sur Roblox si elle a plus de 6 h). */
  detailCreateurRadar(cle: string): Promise<DetailCreateurRadar>;
  reglerAlertesRadar(r: Partial<ReglagesAlertesRadar>): Promise<FavorisRadar>;
  /** Nouvelles alertes (un favori qui monte), après un relevé. */
  surAlertesRadar(cb: (a: AlerteRadar[]) => void): () => void;
  /** Dernier récap « Depuis ta dernière visite » (null si jamais calculé). */
  recapRadar(): Promise<RecapRadar | null>;
  /** Récap calculé au premier relevé après une absence de 3 h ou plus. */
  surRecapRadar(cb: (r: RecapRadar) => void): () => void;
  // Statistiques du jeu publié (API Analytics de Roblox)
  /** Chiffres gardés (sans réseau), repères, relevé en cours, dernière erreur. */
  etatStats(projet: string): Promise<EtatStats>;
  /** Relève chez Roblox si les chiffres ont plus de 6 h (ou `forcer`), puis renvoie l'état. */
  releverStats(projet: string, forcer?: boolean): Promise<EtatStats>;
  /** Progression d'un relevé (« 3/20 », null à la fin). */
  surProgressionStats(cb: (projet: string, texte: string | null) => void): () => void;
  /** Baisse nette des joueurs ou du retour J1 (au plus une fois par semaine et par chiffre). */
  surAlertesStats(cb: (a: { projet: string; nom: string; baisses: BaisseStat[] }) => void): () => void;
  /** Pubs sponsorisées et miniatures gardées (sans réseau). */
  etatPubs(projet: string): Promise<EtatPubs>;
  /** Relève les pubs et miniatures chez Roblox si elles ont plus de 6 h (ou `forcer`). */
  releverPubs(projet: string, forcer?: boolean): Promise<EtatPubs>;
  /** Miniatures du jeu chez Roblox : page d'accueil (rotation) et page du jeu (liste ordonnée). */
  lireMiniatures(projet: string): Promise<MiniaturesJeu>;
  /** Remplace la rotation de la page d'accueil (ids `homepageThumbnailId`, 5 au plus). */
  reglerRotationMiniatures(projet: string, ids: string[]): Promise<MiniaturesJeu>;
  /** Remplace la liste ordonnée des images de la page du jeu (ids d'images). */
  reglerPageMiniatures(projet: string, ids: string[]): Promise<MiniaturesJeu>;
  /** Supprime une miniature de la page d'accueil (hors rotation seulement). */
  supprimerMiniature(projet: string, id: string): Promise<MiniaturesJeu>;
  /** Choisit une image (fenêtre de Windows), l'envoie et l'ajoute. null = annulé ; `pleine` = rotation déjà à 5. */
  ajouterMiniature(projet: string, ou: 'accueil' | 'page'): Promise<{ pleine: boolean; miniatures: MiniaturesJeu } | null>;
  // Erreurs des vrais joueurs (Error Report de Roblox) et serveurs
  /** Erreurs gardées (sans réseau), relevé en cours, dernière erreur. */
  etatErreurs(projet: string): Promise<EtatErreurs>;
  /** Relève chez Roblox si les erreurs ont plus de 30 min (ou `forcer`), puis renvoie l'état. */
  releverErreurs(projet: string, forcer?: boolean): Promise<EtatErreurs>;
  /** Retire une erreur de la liste (`retirer` = true) ou l'y remet. */
  retirerErreur(projet: string, id: string, retirer: boolean): Promise<EtatErreurs>;
  /** Un relevé commence ou finit (aussi ceux faits en fond), ou une erreur est retirée / remise. */
  surChangementErreurs(cb: (projet: string) => void): () => void;
  /** Erreurs nouvelles chez les joueurs (pas encore vues par Lupo). */
  surAlertesErreurs(cb: (a: { projet: string; nom: string; erreurs: ErreurJoueurs[] }) => void): () => void;
  /** Redémarre en douceur (10 min) les serveurs restés sur une ancienne version (clé avec « universe » en écriture). */
  redemarrerServeurs(projet: string): Promise<void>;
  // Annonces (onglet Statistiques → Annonces) : « Quoi de neuf », description du jeu, calendrier
  etatAnnonces(projet: string): Promise<EtatAnnonces>;
  /** Crée (sans `id`) ou modifie un « Quoi de neuf ». */
  enregistrerNoteAnnonce(projet: string, note: { id?: string; titre: string; lignes: string[] }): Promise<{ id: string; etat: EtatAnnonces }>;
  supprimerNoteAnnonce(projet: string, id: string): Promise<EtatAnnonces>;
  /** Efface le brouillon écrit par un agent (`.logiciel/nouveautes-brouillon.json`). */
  oublierBrouillonAnnonce(projet: string): Promise<EtatAnnonces>;
  /** Écrit la note dans `src/shared/nouveautes.json` (fenêtre « Nouveautés » du jeu, code posé au besoin). */
  mettreAnnonceEnJeu(projet: string, id: string): Promise<EtatAnnonces>;
  retirerAnnonceDuJeu(projet: string): Promise<EtatAnnonces>;
  /** Description actuelle du jeu (API publique) et place de départ. */
  descriptionJeu(projet: string): Promise<DescriptionJeu>;
  /** Remplace la description (Open Cloud, « universe.place » en écriture). */
  envoyerDescriptionJeu(projet: string, d: { description: string; placeId: string; bloc: string; note?: string }): Promise<EtatAnnonces>;
  ecrirePrevuesAnnonces(projet: string, prevues: DatePrevue[]): Promise<EtatAnnonces>;
  /** Rappel d'une date prévue (la veille, le jour même). */
  surRappelAnnonce(cb: (r: RappelAnnonce) => void): () => void;
  // Dictée vocale
  /** Moteur local (Whisper) : programme et modèles présents, téléchargement en cours. */
  etatDictee(): Promise<EtatDictee>;
  /** Télécharge le programme Whisper et le modèle choisi (progression par surEtatDictee). */
  installerDictee(modele: 'base' | 'small'): Promise<EtatDictee>;
  surEtatDictee(cb: (e: EtatDictee) => void): () => void;
  /** Transforme un enregistrement (WAV 16 kHz mono) en texte, avec le moteur des Réglages. */
  transcrire(wav: Uint8Array): Promise<string>;
}
