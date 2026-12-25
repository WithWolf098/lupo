// Statistiques d'un jeu publié (API Analytics de Roblox) : types et calculs partagés par l'onglet Statistiques,
// l'outil `stats_jeu` des agents et les notifications de baisse. Aucun accès réseau ici.

/** Un jour d'une série. `t` = jour UTC « AAAA-MM-JJ ». `s` : « estime » = chiffre provisoire de Roblox, « peu » = pas significatif. */
export interface PointStat {
  t: string;
  v: number;
  s?: 'estime' | 'peu';
}

export type CleSerie =
  | 'actifs'
  | 'nouveaux'
  | 'revenants'
  | 'j1'
  | 'j7'
  | 'j30'
  | 'session'
  | 'tempsParJoueur'
  | 'impressions'
  | 'clics'
  | 'parties'
  | 'payeurs'
  | 'robux'
  | 'plantages'
  | 'oom';

export interface PlateformeStat {
  /** Computer, Phone, Tablet, Console, VR, Web… (nom donné par Roblox). */
  nom: string;
  /** Part des joueurs actifs (0..1). */
  part?: number;
  /** Durée moyenne d'une partie (minutes). */
  session?: number;
  /** Retour J1 (0..1) et nouveaux joueurs qui le mesurent. */
  j1?: number;
  nouveaux?: number;
  /** Images par seconde (moyenne). */
  fps?: number;
}

export interface PartStat {
  nom: string;
  v: number;
}

/** Une version de la place de départ vue chez Roblox (dimension `PlaceVersion`, 28 derniers jours). */
export interface VersionStat {
  version: number;
  /** Premier et dernier jour où des joueurs l'ont lancée. */
  debut: string;
  fin: string;
  jours: number;
  /** Images par seconde (moyenne des jours), plantages pour 15 min de jeu (moyenne), sorties mémoire (total). */
  fps?: number;
  plantages?: number;
  oom?: number;
  /** Joueurs en même temps au plus fort (moyenne des pics de chaque jour) : dit si la version a été assez jouée pour juger. */
  pic?: number;
}

/** Entonnoir envoyé par le jeu (`AnalyticsService:LogFunnelStepEvent` / `LogOnboardingFunnelStepEvent`). */
export interface EntonnoirStat {
  nom: string;
  /** Étapes dans l'ordre, joueurs passés par chacune. */
  etapes: { etape: string; nom: string; joueurs: number }[];
}

/** Monnaie du jeu (`AnalyticsService:LogEconomyEvent`) : gagnée (Source), dépensée (Sink), par raison et par objet acheté. */
export interface MonnaieStat {
  nom: string;
  gagne: number;
  depense: number;
  raisons: { flux: 'Source' | 'Sink'; nom: string; v: number }[];
  /** Objets achetés avec la monnaie (montant dépensé). */
  achats: PartStat[];
}

/** Événement perso (`AnalyticsService:LogCustomEvent`). */
export interface EvenementStat {
  nom: string;
  fois: number;
  joueurs?: number;
  /** Valeurs les plus fréquentes du 1er champ perso. */
  champs: PartStat[];
}

/** Une date à marquer sur les courbes : version publiée (Lupo), correction notée dans Diagnostic/journal.md, mise à jour vue chez Roblox. */
export interface RepereStat {
  date: string;
  titre: string;
  /** `version` = nouvelle version vue chez Roblox (premier jour où des joueurs l'ont lancée). */
  type: 'publication' | 'correction' | 'roblox' | 'version';
}

/** Chiffres d'un jeu relevés chez Roblox, gardés dans `<projet>/.logiciel/stats.json`. */
export interface StatsJeu {
  universeId: string;
  nom?: string;
  /** Moment du relevé (ISO). */
  date: string;
  /** Jours demandés (inclus). */
  debut: string;
  fin: string;
  series: Partial<Record<CleSerie, PointStat[]>>;
  plateformes: PlateformeStat[];
  sources: PartStat[];
  pays: PartStat[];
  /** Chiffres refusés par Roblox (nom → raison courte). */
  indisponibles: Record<string, string>;
  /** Dernière publication vue chez Roblox (place de départ). */
  majRoblox?: string;
  /** Performance par version de la place de départ (de la plus ancienne à la plus récente). */
  versions?: VersionStat[];
  /** Ce que le jeu envoie lui-même avec AnalyticsService (28 derniers jours). */
  entonnoirs?: EntonnoirStat[];
  economie?: MonnaieStat[];
  evenements?: EvenementStat[];
  /** Dates des dernières alertes de baisse envoyées (clé → jour). */
  alertes?: Record<string, string>;
}

/** Réponse de l'onglet Statistiques. */
export interface EtatStats {
  /** Pourquoi il n'y a pas de chiffres (sinon null). */
  manque: null | 'jeu' | 'cle' | 'permission';
  jeu?: { nom?: string; universeId: string; placeId: string };
  stats: StatsJeu | null;
  reperes: RepereStat[];
  /** Relevé en cours (progression « 3/20 »). */
  enCours?: string;
  /** Dernière erreur de relevé (texte français). */
  erreur?: string;
}

/** Une erreur de script vue chez les vrais joueurs (Error Report de Roblox), regroupée par Roblox (même message). */
export interface ErreurJoueurs {
  /** « Message hash » de Roblox : identifie l'erreur. */
  id: string;
  /** Nombre de fois sur la période. */
  fois: number;
  message: string;
  trace?: string;
  /** 'Server' | 'Client' (tel que donné par Roblox). */
  source?: string;
  plateforme?: string;
  os?: string;
  gravite?: string;
  /** Première fois vue par Roblox (ISO). */
  premiereVue?: string;
  /** Première version de la place de départ où elle est apparue. */
  premiereVersion?: number;
  /** Vue pour la première fois par Lupo à ce relevé (pas au tout premier relevé du jeu). */
  nouvelle?: boolean;
  /** Corrigée puis retirée, mais encore vue après la publication : elle est revenue dans la liste. */
  revenue?: boolean;
}

/** Pourquoi une erreur a quitté la liste : corrigée dans le code, sans gravité, ou retirée par l'utilisateur. */
export type RaisonRetrait = 'corrigee' | 'rien' | 'main';

/** Erreur retirée de la liste (`<projet>/.logiciel/erreurs-retirees.json`, par id). */
export interface RetraitErreur {
  date: string;
  raison: RaisonRetrait;
  /** Explication de l'agent (une phrase). */
  note?: string;
  /** Première publication après la correction (ISO). */
  publieeLe?: string;
  /** Encore vue chez les joueurs après la correction : de retour dans la liste depuis cette date. */
  revenueLe?: string;
}

/** Erreurs gardées dans `<projet>/.logiciel/erreurs.json`. */
export interface ErreursJeu {
  date: string;
  universeId: string;
  /** Jours couverts (Roblox garde 28 jours). */
  jours: number;
  erreurs: ErreurJoueurs[];
  /** Erreurs déjà vues par Lupo (id → première fois, ISO) : sert à repérer les nouvelles. */
  vues: Record<string, string>;
}

/** Réponse du bloc « Erreurs des joueurs ». */
export interface EtatErreurs {
  manque: null | 'jeu' | 'cle' | 'permission';
  /** Sans les erreurs retirées. */
  erreurs: ErreursJeu | null;
  /** Erreurs retirées encore présentes dans le relevé de Roblox. */
  retirees: (ErreurJoueurs & { retrait: RetraitErreur })[];
  enCours?: boolean;
  erreur?: string;
}

export const JOUR_MS = 86_400_000;
export const jourDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const msDe = (jour: string) => Date.parse(`${jour}T00:00:00Z`);
export const decaler = (jour: string, n: number) => jourDe(msDe(jour) + n * JOUR_MS);

/** Points de `s` dans [debut, fin] (jours inclus). */
export function entre(s: PointStat[] | undefined, debut: string, fin: string): PointStat[] {
  return (s ?? []).filter((p) => p.t >= debut && p.t <= fin);
}

/** Dernier jour présent dans une série (chaîne vide si vide). */
export const dernierJour = (s: PointStat[] | undefined) => (s?.length ? s[s.length - 1].t : '');

export function somme(s: PointStat[]): number {
  return s.reduce((a, p) => a + p.v, 0);
}

/** Moyenne de `s`, pondérée par les valeurs du même jour dans `poids` s'il est donné (jours sans poids ignorés). */
export function moyenne(s: PointStat[], poids?: PointStat[]): number | null {
  if (!s.length) return null;
  if (!poids) return somme(s) / s.length;
  const p = new Map(poids.map((x) => [x.t, x.v]));
  let total = 0;
  let n = 0;
  for (const x of s) {
    const w = p.get(x.t) ?? 0;
    total += x.v * w;
    n += w;
  }
  return n > 0 ? total / n : somme(s) / s.length;
}

/** Un pourcentage mesuré : valeur (0..1), joueurs qui le mesurent (null = inconnu), marge à 95 % (0..1). */
export interface Mesure {
  p: number;
  n: number | null;
  marge: number | null;
}

/** Variance d'un pourcentage avec la correction d'Agresti-Coull (+2 réussites, +2 échecs) : jamais nulle, même à 0 %. */
const variance = (p: number, n: number) => {
  const q = (p * n + 2) / (n + 4);
  return (q * (1 - q)) / (n + 4);
};
export const marge = (p: number, n: number) => (n > 0 ? 1.96 * Math.sqrt(variance(p, n)) : 1);
/** En dessous, un groupe ne permet aucune conclusion (avant / après, plateformes). */
export const GROUPE_MIN = 30;

/**
 * Retour J1 / J7 / J30 sur [debut, fin], pondéré par les nouveaux joueurs de chaque jour (cohorte = jour de la 1re partie).
 * Les jours « estimés » par Roblox sont ignorés. null si aucun jour mesuré.
 */
export function retention(st: StatsJeu, cle: 'j1' | 'j7' | 'j30', debut: string, fin: string): Mesure | null {
  const pts = entre(st.series[cle], debut, fin).filter((p) => p.s !== 'estime');
  if (!pts.length) return null;
  const nouveaux = st.series.nouveaux;
  if (!nouveaux?.length) {
    const p = somme(pts) / pts.length;
    return { p, n: null, marge: null };
  }
  const parJour = new Map(nouveaux.map((x) => [x.t, x.v]));
  let n = 0;
  let revenus = 0;
  for (const x of pts) {
    const w = parJour.get(x.t) ?? 0;
    n += w;
    revenus += x.v * w;
  }
  if (n <= 0) return null;
  const p = revenus / n;
  return { p, n, marge: marge(p, n) };
}

/** Comparaison de deux pourcentages (avant / après, téléphone / ordinateur). */
export interface Ecart {
  ecart: number;
  marge: number | null;
  /** « mieux » / « moins » seulement si l'écart dépasse la marge. */
  verdict: 'mieux' | 'moins' | 'incertain';
}

export function comparer(avant: Mesure, apres: Mesure): Ecart {
  const ecart = apres.p - avant.p;
  if (avant.n == null || apres.n == null || avant.n <= 0 || apres.n <= 0) return { ecart, marge: null, verdict: 'incertain' };
  const m = 1.96 * Math.sqrt(variance(avant.p, avant.n) + variance(apres.p, apres.n));
  const assez = avant.n >= GROUPE_MIN && apres.n >= GROUPE_MIN;
  return { ecart, marge: m, verdict: !assez || Math.abs(ecart) <= m ? 'incertain' : ecart > 0 ? 'mieux' : 'moins' };
}

/** Joueurs nécessaires par période pour voir un écart de `d` (0..1) sur un pourcentage `p`. */
export const joueursPour = (p: number, d: number) => Math.ceil((16 * p * (1 - p)) / (d * d));

export type Couleur = 'vert' | 'orange' | 'rouge' | 'gris';

/** Repères (GameAnalytics, > 500 jeux Roblox) : sous `fragile` = rouge, sous `mediane` = orange, sinon vert. `top` = top 1 %. */
export const REPERES = {
  j1: { fragile: 0.08, mediane: 0.1, top: 0.22 },
  j7: { fragile: 0.01, mediane: 0.016, top: 0.091 },
  j30: { fragile: 0.003, mediane: 0.005, top: 0.047 },
  /** Durée d'une partie (minutes) : 0-6 fragile, 7-18 moyen, ≥ 19 comme les « hits ». */
  session: { fragile: 7, mediane: 7, top: 19 },
} as const;

/** Nouveaux joueurs minimum pour donner une couleur à une rétention. */
export const NOUVEAUX_MIN = 50;

export function couleurDe(cle: keyof typeof REPERES, v: number | null | undefined, n?: number | null): Couleur {
  if (v == null || !Number.isFinite(v)) return 'gris';
  if (cle !== 'session' && n != null && n < NOUVEAUX_MIN) return 'gris';
  const r = REPERES[cle];
  if (cle === 'session') return v < r.fragile ? 'rouge' : v < r.top ? 'orange' : 'vert';
  return v < r.fragile ? 'rouge' : v < r.mediane ? 'orange' : 'vert';
}

/** Résumé d'une période (les `jours` derniers jours connus). */
export interface ResumeStats {
  debut: string;
  fin: string;
  jours: number;
  actifs: number | null;
  nouveaux: number;
  revenants: number;
  /** Nouveaux / (nouveaux + revenants). */
  partNouveaux: number | null;
  j1: Mesure | null;
  j7: Mesure | null;
  j30: Mesure | null;
  session: number | null;
  tempsParJoueur: number | null;
  impressions: number;
  clics: number;
  parties: number;
  payeurs: number;
  robux: number;
  /** Plantages pour 15 min de jeu (moyenne), sorties mémoire (total). */
  plantages: number | null;
  oom: number;
}

/** Dernier jour où Roblox a des joueurs actifs (les chiffres arrivent avec ~3 jours de retard). */
export function finDesDonnees(st: StatsJeu): string {
  return dernierJour(st.series.actifs) || dernierJour(st.series.parties) || st.fin;
}

export function resumer(st: StatsJeu, jours: number, fin = finDesDonnees(st)): ResumeStats {
  const debut = decaler(fin, -(jours - 1));
  const s = (c: CleSerie) => entre(st.series[c], debut, fin);
  const nouveaux = somme(s('nouveaux'));
  const revenants = somme(s('revenants'));
  const actifs = s('actifs');
  return {
    debut,
    fin,
    jours,
    actifs: actifs.length ? somme(actifs) / jours : null,
    nouveaux,
    revenants,
    partNouveaux: nouveaux + revenants > 0 ? nouveaux / (nouveaux + revenants) : null,
    j1: retention(st, 'j1', debut, fin),
    j7: retention(st, 'j7', debut, fin),
    j30: retention(st, 'j30', debut, fin),
    session: moyenne(s('session'), actifs),
    tempsParJoueur: moyenne(s('tempsParJoueur'), actifs),
    impressions: somme(s('impressions')),
    clics: somme(s('clics')),
    parties: somme(s('parties')),
    payeurs: somme(s('payeurs')),
    robux: somme(s('robux')),
    plantages: moyenne(s('plantages')),
    oom: somme(s('oom')),
  };
}

/** Avant / après une date (publication, correction) : `jours` jours de chaque côté, cohortes d'arrivée. */
export interface AvantApres {
  date: string;
  jours: number;
  avant: { debut: string; fin: string; j1: Mesure | null; actifs: number | null; session: number | null; nouveaux: number };
  apres: { debut: string; fin: string; j1: Mesure | null; actifs: number | null; session: number | null; nouveaux: number };
  j1: Ecart | null;
  /** Jours « après » encore attendus pour avoir `jours` jours de J1. */
  attendre: number;
}

export function avantApres(st: StatsJeu, date: string, jours = 14): AvantApres {
  const finJ1 = dernierJour((st.series.j1 ?? []).filter((p) => p.s !== 'estime')) || finDesDonnees(st);
  const fenetre = (debut: string, fin: string) => {
    const s = (c: CleSerie) => entre(st.series[c], debut, fin);
    const actifs = s('actifs');
    const nb = Math.max(1, Math.round((msDe(fin) - msDe(debut)) / JOUR_MS) + 1);
    return {
      debut,
      fin,
      j1: retention(st, 'j1', debut, fin),
      actifs: actifs.length ? somme(actifs) / nb : null,
      session: moyenne(s('session'), actifs),
      nouveaux: somme(s('nouveaux')),
    };
  };
  const avant = fenetre(decaler(date, -jours), decaler(date, -1));
  const finApres = [decaler(date, jours - 1), finDesDonnees(st)].sort()[0];
  const apres = fenetre(date, finApres < date ? date : finApres);
  const j1 = avant.j1 && apres.j1 ? comparer(avant.j1, apres.j1) : null;
  const cible = decaler(date, jours - 1);
  const attendre = finJ1 >= cible ? 0 : Math.round((msDe(cible) - msDe(finJ1)) / JOUR_MS);
  return { date, jours, avant, apres, j1, attendre };
}

/** Une baisse qui mérite une notification. */
export interface BaisseStat {
  cle: 'actifs' | 'j1';
  avant: number;
  apres: number;
}

/** Joueurs par jour : 7 derniers jours contre les 7 d'avant (−30 % ou plus, ≥ 10 joueurs avant). J1 : 14 contre 14, baisse sûre d'au moins 3 points. */
export function baisses(st: StatsJeu): BaisseStat[] {
  const r: BaisseStat[] = [];
  const fin = finDesDonnees(st);
  const a = resumer(st, 7, decaler(fin, -7));
  const b = resumer(st, 7, fin);
  if (a.actifs != null && b.actifs != null && a.actifs >= 10 && b.actifs <= a.actifs * 0.7) r.push({ cle: 'actifs', avant: a.actifs, apres: b.actifs });
  const finJ1 = dernierJour((st.series.j1 ?? []).filter((p) => p.s !== 'estime'));
  if (finJ1) {
    const j1a = retention(st, 'j1', decaler(finJ1, -27), decaler(finJ1, -14));
    const j1b = retention(st, 'j1', decaler(finJ1, -13), finJ1);
    if (j1a && j1b) {
      const e = comparer(j1a, j1b);
      if (e.verdict === 'moins' && e.ecart <= -0.03) r.push({ cle: 'j1', avant: j1a.p, apres: j1b.p });
    }
  }
  return r;
}

/** L'étape d'un entonnoir qui perd le plus de joueurs (part perdue entre l'étape d'avant et elle). */
export interface Fuite {
  entonnoir: string;
  de: string;
  a: string;
  /** Rang de l'étape (1 = première). */
  rang: number;
  avant: number;
  apres: number;
  perte: number;
  /** Part des joueurs du début qui arrivent à la dernière étape. */
  finissent: number;
}

/** Plus grosse fuite d'un entonnoir (au moins 10 joueurs à l'étape d'avant), sinon null. */
export function plusGrosseFuite(e: EntonnoirStat): Fuite | null {
  const et = e.etapes;
  if (et.length < 2 || !et[0].joueurs) return null;
  let f: Fuite | null = null;
  for (let i = 1; i < et.length; i++) {
    const avant = et[i - 1].joueurs;
    if (avant < 10) continue;
    const perte = Math.max(0, 1 - et[i].joueurs / avant);
    if (!f || perte > f.perte)
      f = { entonnoir: e.nom, de: et[i - 1].nom, a: et[i].nom, rang: i + 1, avant, apres: et[i].joueurs, perte, finissent: et[et.length - 1].joueurs / et[0].joueurs };
  }
  return f;
}

/** L'entonnoir le plus utilisé (le plus de joueurs à la 1re étape) et sa plus grosse fuite. */
export function fuitePrincipale(st: StatsJeu): Fuite | null {
  const e = [...(st.entonnoirs ?? [])].sort((a, b) => (b.etapes[0]?.joueurs ?? 0) - (a.etapes[0]?.joueurs ?? 0))[0];
  return e ? plusGrosseFuite(e) : null;
}

/** Dernière version comparée à la précédente (images/s, plantages). */
export interface EcartVersion {
  derniere: VersionStat;
  precedente: VersionStat;
  /** Variation relative des images/s (−0,3 = 30 % de moins). */
  fps: number | null;
  /** Écart des plantages pour 15 min de jeu. */
  plantages: number | null;
  /** « pire » si la dernière version est nettement moins bonne, « mieux » si nettement meilleure. */
  verdict: 'pire' | 'mieux' | 'pareil' | 'incertain';
  raison?: 'fps' | 'plantages';
}

/** Versions jouées (avec au moins un chiffre), la plus récente en dernier. */
export const versionsJouees = (st: StatsJeu) => (st.versions ?? []).filter((v) => v.fps != null || v.plantages != null);

export function comparerDernieresVersions(st: StatsJeu): EcartVersion | null {
  const v = versionsJouees(st);
  if (v.length < 2) return null;
  const derniere = v[v.length - 1];
  const precedente = v[v.length - 2];
  const fps = derniere.fps != null && precedente.fps ? derniere.fps / precedente.fps - 1 : null;
  const plantages = derniere.plantages != null && precedente.plantages != null ? derniere.plantages - precedente.plantages : null;
  // Un seul jour de jeu d'un côté : trop peu pour juger.
  if (derniere.jours < 2 || precedente.jours < 2) return { derniere, precedente, fps, plantages, verdict: 'incertain' };
  if (plantages != null && derniere.plantages! >= 0.01 && derniere.plantages! >= precedente.plantages! * 2)
    return { derniere, precedente, fps, plantages, verdict: 'pire', raison: 'plantages' };
  if (fps != null && fps <= -0.2 && precedente.fps! >= 20) return { derniere, precedente, fps, plantages, verdict: 'pire', raison: 'fps' };
  if ((fps != null && fps >= 0.2) || (plantages != null && precedente.plantages! >= 0.01 && derniere.plantages! <= precedente.plantages! / 2))
    return { derniere, precedente, fps, plantages, verdict: 'mieux' };
  return { derniere, precedente, fps, plantages, verdict: 'pareil' };
}

/** Le premier problème dans l'ordre du skill diagnostic (technique → découverte → J1 → J7 → J30 → argent). */
export interface ProblemeStat {
  etape: 'donnees' | 'mobile' | 'version' | 'technique' | 'j1' | 'j7' | 'j30' | 'argent' | 'aucun';
  /** Valeurs utiles au texte (déjà arrondies par l'appelant). */
  valeurs: Record<string, number | string>;
}

const PLATEFORMES_MOBILES = new Set(['Phone', 'Tablet']);

export function premierProbleme(st: StatsJeu, r: ResumeStats): ProblemeStat {
  if (r.nouveaux < NOUVEAUX_MIN) return { etape: 'donnees', valeurs: { nouveaux: r.nouveaux, besoin: NOUVEAUX_MIN } };
  // Technique : parties beaucoup plus courtes (ou J1 nettement plus bas) sur téléphone / tablette que sur ordinateur.
  const pc = st.plateformes.find((p) => p.nom === 'Computer');
  const mobiles = st.plateformes.filter((p) => PLATEFORMES_MOBILES.has(p.nom) && (p.part ?? 0) >= 0.15);
  for (const m of mobiles) {
    if (pc?.session && m.session && pc.session >= 3 && m.session < pc.session * 0.6)
      return { etape: 'mobile', valeurs: { plateforme: m.nom, session: m.session, sessionPc: pc.session, part: m.part ?? 0 } };
    if (pc?.j1 != null && m.j1 != null && pc.nouveaux && m.nouveaux && m.j1 < (pc.j1 * 2) / 3) {
      const e = comparer({ p: pc.j1, n: pc.nouveaux, marge: null }, { p: m.j1, n: m.nouveaux, marge: null });
      if (e.verdict === 'moins') return { etape: 'mobile', valeurs: { plateforme: m.nom, j1: m.j1, j1Pc: pc.j1, part: m.part ?? 0 } };
    }
  }
  const ev = comparerDernieresVersions(st);
  if (ev?.verdict === 'pire') {
    const champ = ev.raison === 'fps' ? 'fps' : 'plantages';
    return {
      etape: 'version',
      valeurs: { version: ev.derniere.version, precedente: ev.precedente.version, raison: champ, avant: ev.precedente[champ] ?? 0, apres: ev.derniere[champ] ?? 0 },
    };
  }
  if (r.oom > 0 && r.actifs && r.oom / (r.actifs * r.jours) > 0.02) return { etape: 'technique', valeurs: { oom: r.oom } };
  if (r.j1 && couleurDe('j1', r.j1.p, r.j1.n) === 'rouge') {
    // Le jeu mesure ses premiers pas : la plus grosse fuite dit où regarder.
    const f = fuitePrincipale(st);
    return { etape: 'j1', valeurs: { j1: r.j1.p, n: r.j1.n ?? 0, ...(f && f.perte >= 0.2 ? { fuite: f.a, perte: f.perte, entonnoir: f.entonnoir } : {}) } };
  }

  if (r.j1 && r.j7 && couleurDe('j1', r.j1.p, r.j1.n) !== 'rouge' && couleurDe('j7', r.j7.p, r.j7.n) === 'rouge')
    return { etape: 'j7', valeurs: { j1: r.j1.p, j7: r.j7.p } };
  if (r.j7 && r.j30 && couleurDe('j7', r.j7.p, r.j7.n) !== 'rouge' && couleurDe('j30', r.j30.p, r.j30.n) === 'rouge')
    return { etape: 'j30', valeurs: { j7: r.j7.p, j30: r.j30.p } };
  if (r.actifs != null && r.actifs >= 30 && r.payeurs === 0) return { etape: 'argent', valeurs: { actifs: r.actifs } };
  const f = fuitePrincipale(st);
  return { etape: 'aucun', valeurs: f && f.perte >= 0.2 ? { fuite: f.a, perte: f.perte, entonnoir: f.entonnoir } : {} };
}

/** Repères du journal de diagnostic : titres « ## 2026-11-22 — Quoi ». */
export function reperesJournal(texte: string): RepereStat[] {
  const r: RepereStat[] = [];
  for (const m of texte.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})\s*[—–-]+\s*(.+)$/gm)) r.push({ date: m[1], titre: m[2].trim().slice(0, 120), type: 'correction' });
  return r;
}
