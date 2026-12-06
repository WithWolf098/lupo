// Statistiques d'un jeu publié : API « Analytics Query » de Roblox (Open Cloud), lue avec la clé du compte.
// Cache dans `<projet>/.logiciel/stats.json`. Sans Electron : testable avec Node (la clé est passée en paramètre).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CleSerie, EntonnoirStat, EtatStats, EvenementStat, MonnaieStat, PartStat, PlateformeStat, PointStat, RepereStat, StatsJeu, VersionStat } from '../shared/stats';
import { JOUR_MS, decaler, jourDe, reperesJournal } from '../shared/stats';
import { ecrireJson, lireJson } from './fichiersJson';
import { lireJeu, publicationsDesPlaces } from './placeRoblox';
import { listerVersions } from './versions';

const BASE = 'https://apis.roblox.com/analytics-query-api/';
/** Jours relevés (séries par jour) et jours des répartitions / de la performance (Roblox garde 28 jours de performance). */
export const JOURS_SERIES = 90;
const JOURS_REPARTITION = 28;
/** Un relevé de moins de 6 h est réutilisé. */
export const FRAICHEUR_MS = 6 * 3_600_000;

const fichierStats = (projet: string) => path.join(projet, '.logiciel', 'stats.json');

export function lireStatsCache(projet: string): StatsJeu | null {
  return lireJson<StatsJeu | null>(fichierStats(projet), null);
}

export function ecrireStatsCache(projet: string, s: StatsJeu): void {
  ecrireJson(fichierStats(projet), s);
}

/** Refus de Roblox, avec un texte pour l'utilisateur. `permission` = la clé n'a pas le droit de lire les statistiques de ce jeu. */
export class ErreurStats extends Error {
  constructor(
    message: string,
    readonly permission = false,
  ) {
    super(message);
  }
}

export const MESSAGE_PERMISSION =
  'Ta clé Roblox n’a pas le droit de lire les statistiques de ce jeu. Sur create.roblox.com → Clés API → ta clé : ajoute « universe.analytics » (lecture) et choisis ton jeu (ou tous), puis enregistre.';

interface ValeurApi {
  breakdowns?: { dimension: string; value: string; displayValue?: string }[];
  dataPoints?: { time: string; value: number; status?: string }[];
}

/** Valeur d'une dimension (« dimension-values ») : `displayValue` = nom lisible (étape d'entonnoir, place…). */
interface ValeurDimension {
  value: string;
  displayValue?: string;
}

interface Demande {
  metric: string;
  granularity: 'OneDay' | 'None';
  breakdown?: string[];
  filter?: { dimension: string; values: string[]; operation: 'In' }[];
  limit?: number;
  startTime: string;
  endTime: string;
}

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function appel(cle: string, url: string, corps?: unknown): Promise<{ statut: number; json: Record<string, unknown> }> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: corps ? 'POST' : 'GET',
      headers: { 'x-api-key': cle, 'Content-Type': 'application/json' },
      body: corps ? JSON.stringify(corps) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ErreurStats('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  let json: Record<string, unknown> = {};
  try {
    json = (await r.json()) as Record<string, unknown>;
  } catch {
    /* corps vide */
  }
  return { statut: r.status, json };
}

/** Une requête : réponse directe ou opération à suivre (202 → `path` jusqu'à `done`). Réessaie après un « trop de requêtes ». */
async function requete(cle: string, univers: string, point: 'metrics' | 'dimension-values', d: unknown): Promise<{ values?: unknown[] }> {
  for (let essai = 0; ; essai++) {
    let r = await appel(cle, `${BASE}v1/universes/${univers}/${point}`, d);
    for (let i = 0; i < 30 && r.statut < 300 && r.json.done === false && typeof r.json.path === 'string'; i++) {
      await pause(1500);
      r = await appel(cle, BASE + r.json.path);
    }
    const err = (r.json.error ?? {}) as { code?: number; message?: string };
    if (r.statut === 429 && err.code !== 3000 && essai < 3) {
      await pause(8000 * (essai + 1));
      continue;
    }
    if (r.statut === 401 || r.statut === 403) throw new ErreurStats(MESSAGE_PERMISSION, true);
    if (r.statut >= 300 || err.message) throw new ErreurStats(String(err.message ?? r.json.message ?? `code ${r.statut}`).slice(0, 200));
    return (r.json.response ?? {}) as { values?: unknown[] };
  }
}

export async function requeteMetrique(cle: string, univers: string, d: Demande): Promise<ValeurApi[]> {
  return ((await requete(cle, univers, 'metrics', d)).values ?? []) as ValeurApi[];
}

/** Valeurs connues d'une dimension pour une métrique (noms d'entonnoirs, d'événements, de monnaies…). */
async function valeursDimension(cle: string, univers: string, metric: string, dimension: string, periode: { startTime: string; endTime: string }): Promise<ValeurDimension[]> {
  const v = ((await requete(cle, univers, 'dimension-values', { metric, dimensions: [dimension], ...periode })).values ?? []) as {
    dimension?: string;
    values?: ValeurDimension[];
  }[];
  return (v.find((x) => x.dimension === dimension)?.values ?? []).filter((x) => x.value !== '');
}

const statut = (s?: string): PointStat['s'] => (s === 'Projected' ? 'estime' : s === 'NotStatisticallySignificant' ? 'peu' : undefined);

function serieDe(v: ValeurApi | undefined, echelle = 1): PointStat[] {
  return (v?.dataPoints ?? [])
    .filter((p) => Number.isFinite(p.value))
    .map((p) => {
      const s = statut(p.status);
      return { t: String(p.time).slice(0, 10), v: p.value * echelle, ...(s ? { s } : {}) };
    })
    .sort((a, b) => (a.t < b.t ? -1 : 1));
}

/** Les rétentions arrivent en % ou en fraction selon les métriques : tout est ramené à 0..1. */
function enFraction(s: PointStat[]): PointStat[] {
  return s.some((p) => p.v > 1) ? s.map((p) => ({ ...p, v: p.v / 100 })) : s;
}

const valeurDe = (values: ValeurApi[], dimension: string, valeur: string) =>
  values.find((v) => v.breakdowns?.some((b) => b.dimension === dimension && b.value === valeur));

const total = (v: ValeurApi) => (v.dataPoints ?? []).reduce((a, p) => a + (Number.isFinite(p.value) ? p.value : 0), 0);

/** Relève tous les chiffres du jeu chez Roblox (≈ 20 requêtes). Un chiffre refusé est noté dans `indisponibles`, le reste continue. */
export async function releverStats(
  cle: string,
  jeu: { universeId: string; placeId?: string; nom?: string },
  progression: (fait: number, total: number) => void = () => {},
): Promise<StatsJeu> {
  const u = jeu.universeId;
  const demain = jourDe(Date.now() + JOUR_MS);
  const debut = decaler(demain, -JOURS_SERIES);
  const debutRep = decaler(demain, -JOURS_REPARTITION);
  const periode = { startTime: `${debut}T00:00:00Z`, endTime: `${demain}T00:00:00Z` };
  const periodeRep = { startTime: `${debutRep}T00:00:00Z`, endTime: `${demain}T00:00:00Z` };
  const st: StatsJeu = {
    universeId: u,
    nom: jeu.nom,
    date: new Date().toISOString(),
    debut,
    fin: decaler(demain, -1),
    series: {},
    plateformes: [],
    sources: [],
    pays: [],
    indisponibles: {},
  };

  const taches: [string, () => Promise<void>][] = [];
  const jour = (metric: string, extra: Partial<Demande> = {}) => requeteMetrique(cle, u, { metric, granularity: 'OneDay', ...periode, ...extra });
  const simple = (cleSerie: CleSerie, metric: string, retentionEnFraction = false) =>
    taches.push([
      metric,
      async () => {
        const s = serieDe((await jour(metric))[0]);
        st.series[cleSerie] = retentionEnFraction ? enFraction(s) : s;
      },
    ]);

  taches.push([
    'DailyActiveUsers',
    async () => {
      const v = await jour('DailyActiveUsers', { breakdown: ['IsNewUser'] });
      const nouveaux = serieDe(valeurDe(v, 'IsNewUser', 'New'));
      const revenants = serieDe(valeurDe(v, 'IsNewUser', 'Returning'));
      const parJour = new Map<string, number>();
      for (const p of [...nouveaux, ...revenants]) parJour.set(p.t, (parJour.get(p.t) ?? 0) + p.v);
      st.series.nouveaux = nouveaux;
      st.series.revenants = revenants;
      st.series.actifs = [...parJour].sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, v]) => ({ t, v }));
    },
  ]);
  simple('j1', 'ForwardD1Retention', true);
  simple('j7', 'ForwardD7Retention', true);
  simple('j30', 'ForwardD30Retention', true);
  simple('session', 'AverageSessionLengthMinutes');
  simple('tempsParJoueur', 'AveragePlayTimeMinutesPerDAU');
  simple('impressions', 'UniqueUsersWithImpressions');
  simple('clics', 'UniqueUsersWithClicks');
  simple('parties', 'UniqueUsersWithPlaySessions');
  simple('payeurs', 'PayingUsers');
  simple('robux', 'DailyRevenue');

  // Plateformes : part des joueurs, durée des parties, J1 (pondéré par les nouveaux joueurs de chaque plateforme), FPS.
  const plateformes = new Map<string, PlateformeStat>();
  const pf = (nom: string) => plateformes.get(nom) ?? (plateformes.set(nom, { nom }).get(nom) as PlateformeStat);
  const rep = (metric: string, dimension: string, extra: Partial<Demande> = {}) =>
    requeteMetrique(cle, u, { metric, granularity: 'None', breakdown: [dimension], ...periodeRep, ...extra });
  const nomDe = (v: ValeurApi, d: string) => v.breakdowns?.find((b) => b.dimension === d)?.value ?? '?';
  taches.push([
    'DailyActiveUsers par Platform',
    async () => {
      const v = await rep('DailyActiveUsers', 'Platform');
      const tout = v.reduce((a, x) => a + total(x), 0);
      if (tout > 0) for (const x of v) pf(nomDe(x, 'Platform')).part = total(x) / tout;
    },
  ]);
  taches.push([
    'AverageSessionLengthMinutes par Platform',
    async () => {
      for (const x of await rep('AverageSessionLengthMinutes', 'Platform')) pf(nomDe(x, 'Platform')).session = x.dataPoints?.[0]?.value;
    },
  ]);
  taches.push([
    'ForwardD1Retention par Platform',
    async () => {
      const j1 = await requeteMetrique(cle, u, { metric: 'ForwardD1Retention', granularity: 'OneDay', breakdown: ['Platform'], ...periodeRep });
      let poids: ValeurApi[] = [];
      try {
        poids = await requeteMetrique(cle, u, {
          metric: 'DailyActiveUsers',
          granularity: 'OneDay',
          breakdown: ['Platform'],
          filter: [{ dimension: 'IsNewUser', values: ['New'], operation: 'In' }],
          ...periodeRep,
        });
      } catch {
        /* sans poids : moyenne simple des jours */
      }
      for (const x of j1) {
        const nom = nomDe(x, 'Platform');
        const s = enFraction(serieDe(x)).filter((p) => p.s !== 'estime');
        if (!s.length) continue;
        const w = new Map(serieDe(poids.find((p) => nomDe(p, 'Platform') === nom)).map((p) => [p.t, p.v]));
        let n = 0;
        let somme = 0;
        for (const p of s) {
          const k = w.get(p.t) ?? 0;
          n += k;
          somme += p.v * k;
        }
        const o = pf(nom);
        if (n > 0) {
          o.j1 = somme / n;
          o.nouveaux = n;
        } else o.j1 = s.reduce((a, p) => a + p.v, 0) / s.length;
      }
    },
  ]);
  taches.push([
    'ClientFpsAvg par Platform',
    async () => {
      const v = await requeteMetrique(cle, u, { metric: 'ClientFpsAvg', granularity: 'OneDay', breakdown: ['Platform'], ...periodeRep });
      for (const x of v) {
        const s = serieDe(x);
        if (s.length) pf(nomDe(x, 'Platform')).fps = s.reduce((a, p) => a + p.v, 0) / s.length;
      }
    },
  ]);
  const parts = (v: ValeurApi[], d: string): PartStat[] =>
    v.map((x) => ({ nom: nomDe(x, d), v: total(x) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  taches.push(['UniqueUsersWithPlaySessions par AcquisitionSource', async () => void (st.sources = parts(await rep('UniqueUsersWithPlaySessions', 'AcquisitionSource'), 'AcquisitionSource'))]);
  taches.push(['DailyActiveUsers par Country', async () => void (st.pays = parts(await rep('DailyActiveUsers', 'Country', { limit: 8 }), 'Country').slice(0, 8))]);
  // Performance (28 jours chez Roblox).
  taches.push([
    'ClientCrashRate15m',
    async () => void (st.series.plantages = serieDe((await requeteMetrique(cle, u, { metric: 'ClientCrashRate15m', granularity: 'OneDay', ...periodeRep }))[0])),
  ]);
  taches.push([
    'OomUnexpectedExits',
    async () => void (st.series.oom = serieDe((await requeteMetrique(cle, u, { metric: 'OomUnexpectedExits', granularity: 'OneDay', ...periodeRep }))[0])),
  ]);
  // Performance par version de la place de départ (Roblox exige la place avec la version).
  taches.push([
    'performance par version',
    async () => {
      const lieu: Partial<Demande> = jeu.placeId
        ? { breakdown: ['PlaceVersion'], filter: [{ dimension: 'Place', values: [jeu.placeId], operation: 'In' }] }
        : { breakdown: ['Place', 'PlaceVersion'] };
      const parVersion = new Map<number, { jours: Set<string>; fps: number[]; plantages: number[]; oom: number; pics: number[] }>();
      const lire = async (metric: string, ranger: (o: { fps: number[]; plantages: number[]; oom: number; pics: number[] }, p: PointStat) => void) => {
        for (const x of await requeteMetrique(cle, u, { metric, granularity: 'OneDay', ...lieu, ...periodeRep })) {
          const n = Number(nomDe(x, 'PlaceVersion'));
          if (!Number.isFinite(n)) continue;
          const o = parVersion.get(n) ?? (parVersion.set(n, { jours: new Set(), fps: [], plantages: [], oom: 0, pics: [] }).get(n) as NonNullable<ReturnType<typeof parVersion.get>>);
          for (const p of serieDe(x)) {
            o.jours.add(p.t);
            ranger(o, p);
          }
        }
      };
      const moy = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : undefined);
      await lire('ClientFpsAvg', (o, p) => o.fps.push(p.v));
      await lire('ClientCrashRate15m', (o, p) => o.plantages.push(p.v));
      // Facultatifs : sans eux, le tableau garde les images/s et les plantages.
      await lire('OomUnexpectedExits', (o, p) => (o.oom += p.v)).catch(() => {});
      await lire('PeakConcurrentPlayers', (o, p) => o.pics.push(p.v)).catch(() => {});
      st.versions = [...parVersion]
        .sort(([a], [b]) => a - b)
        .map(([version, o]): VersionStat => {
          const jours = [...o.jours].sort();
          return { version, debut: jours[0], fin: jours[jours.length - 1], jours: jours.length, fps: moy(o.fps), plantages: moy(o.plantages), oom: o.oom, pic: moy(o.pics) };
        })
        .filter((v) => v.jours > 0);
    },
  ]);

  // Ce que le jeu envoie lui-même (AnalyticsService) : entonnoirs, économie, événements perso. Rien envoyé → listes vides.
  const filtre = (dimension: string, valeur: string) => ({ dimension, values: [valeur], operation: 'In' as const });
  taches.push([
    'entonnoirs (AnalyticsService)',
    async () => {
      const l: EntonnoirStat[] = [];
      for (const e of (await valeursDimension(cle, u, 'FunnelUserTotalCount', 'FunnelName', periodeRep)).slice(0, 4)) {
        const v = await requeteMetrique(cle, u, { metric: 'FunnelUserTotalCount', granularity: 'None', breakdown: ['FunnelStep'], filter: [filtre('FunnelName', e.value)], ...periodeRep });
        const etapes = v
          .map((x) => {
            const b = x.breakdowns?.find((d) => d.dimension === 'FunnelStep');
            return { etape: b?.value ?? '?', nom: b?.displayValue || `Étape ${b?.value ?? '?'}`, joueurs: total(x) };
          })
          .sort((a, b) => (Number(a.etape) || 0) - (Number(b.etape) || 0) || (a.etape < b.etape ? -1 : 1));
        if (etapes.length) l.push({ nom: e.displayValue || e.value, etapes });
      }
      st.entonnoirs = l;
    },
  ]);
  taches.push([
    'économie (AnalyticsService)',
    async () => {
      const l: MonnaieStat[] = [];
      for (const m of (await valeursDimension(cle, u, 'EconomyTransactionAmount', 'CurrencyType', periodeRep)).slice(0, 3)) {
        const f = filtre('CurrencyType', m.value);
        const v = await requeteMetrique(cle, u, { metric: 'EconomyTransactionAmount', granularity: 'None', breakdown: ['FlowType', 'TransactionType'], filter: [f], ...periodeRep });
        const raisons = v
          .map((x) => ({ flux: nomDe(x, 'FlowType') === 'Sink' ? ('Sink' as const) : ('Source' as const), nom: nomDe(x, 'TransactionType'), v: Math.abs(total(x)) }))
          .filter((x) => x.v > 0)
          .sort((a, b) => b.v - a.v);
        let achats: PartStat[] = [];
        try {
          achats = parts(
            await requeteMetrique(cle, u, { metric: 'EconomyTransactionAmount', granularity: 'None', breakdown: ['ItemSku'], filter: [f, filtre('FlowType', 'Sink')], limit: 8, ...periodeRep }),
            'ItemSku',
          )
            .map((x) => ({ ...x, v: Math.abs(x.v) }))
            .filter((x) => x.nom && x.nom !== '?');
        } catch {
          /* objets inconnus : seulement les raisons */
        }
        const somme = (flux: 'Source' | 'Sink') => raisons.filter((x) => x.flux === flux).reduce((a, x) => a + x.v, 0);
        l.push({ nom: m.displayValue || m.value, gagne: somme('Source'), depense: somme('Sink'), raisons, achats });
      }
      st.economie = l;
    },
  ]);
  taches.push([
    'événements perso (AnalyticsService)',
    async () => {
      const l: EvenementStat[] = [];
      for (const e of (await valeursDimension(cle, u, 'CustomEventCount', 'CustomEventName', periodeRep)).slice(0, 8)) {
        const f = filtre('CustomEventName', e.value);
        const v = await requeteMetrique(cle, u, { metric: 'CustomEventCount', granularity: 'None', breakdown: ['CustomField1'], filter: [f], ...periodeRep });
        const champs = parts(v, 'CustomField1');
        let joueurs: number | undefined;
        try {
          const w = await requeteMetrique(cle, u, { metric: 'CustomEventCountUser', granularity: 'None', filter: [f], ...periodeRep });
          joueurs = w.reduce((a, x) => a + total(x), 0);
        } catch {
          /* sans le nombre de joueurs */
        }
        l.push({ nom: e.displayValue || e.value, fois: champs.reduce((a, x) => a + x.v, 0), joueurs, champs: champs.filter((x) => x.nom && x.nom !== '?').slice(0, 6) });
      }
      st.evenements = l.sort((a, b) => b.fois - a.fois);
    },
  ]);
  if (jeu.placeId)
    taches.push([
      'publication',
      async () => {
        const p = (await publicationsDesPlaces([jeu.placeId!]))[jeu.placeId!];
        if (p?.publiee && p.date) st.majRoblox = p.date;
      },
    ]);

  let fait = 0;
  let refus = 0;
  progression(0, taches.length);
  for (const [nom, f] of taches) {
    try {
      await f();
    } catch (e) {
      // La clé n'a pas le droit de lire ce jeu : inutile de continuer (toutes les requêtes seraient refusées).
      if (e instanceof ErreurStats && e.permission) throw e;
      st.indisponibles[nom] = (e as Error).message;
      refus++;
    }
    progression(++fait, taches.length);
  }
  if (refus === taches.length) throw new ErreurStats(`Roblox a refusé tous les chiffres : ${Object.values(st.indisponibles)[0]}`);
  // Roblox n'envoie pas les jours sans joueurs : les comptes sont complétés à 0 jusqu'au dernier jour connu.
  for (const c of ['actifs', 'nouveaux', 'revenants', 'impressions', 'clics', 'parties', 'payeurs', 'robux'] as const) {
    const s = st.series[c];
    if (!s?.length) continue;
    const parJour = new Map(s.map((p) => [p.t, p]));
    const plein: PointStat[] = [];
    for (let j = debut; j <= s[s.length - 1].t; j = decaler(j, 1)) plein.push(parJour.get(j) ?? { t: j, v: 0 });
    st.series[c] = plein;
  }
  st.plateformes = [...plateformes.values()].sort((a, b) => (b.part ?? 0) - (a.part ?? 0));
  return st;
}

/** Dates à marquer : versions publiées depuis Lupo, corrections du journal de diagnostic, dernière publication vue chez Roblox. */
export function reperesProjet(projet: string, st: StatsJeu | null): RepereStat[] {
  const r: RepereStat[] = [];
  try {
    for (const v of listerVersions(projet)) if (v.publiee) r.push({ date: v.date.slice(0, 10), titre: v.titre, type: 'publication' });
  } catch {
    /* pas de versions */
  }
  try {
    r.push(...reperesJournal(fs.readFileSync(path.join(projet, 'Diagnostic', 'journal.md'), 'utf8')));
  } catch {
    /* pas de journal */
  }
  // Chaque nouvelle version vue chez Roblox (sauf celles déjà jouées le premier jour des chiffres, en ligne avant) : premier jour où des joueurs l'ont lancée.
  // Une version publiée depuis Lupo le même jour (ou la veille) garde son titre, avec le numéro de version en plus.
  const versions = st?.versions ?? [];
  const premierJour = versions.reduce((m, v) => (v.debut < m ? v.debut : m), '9999');
  for (const v of versions.filter((x) => x.debut > premierJour)) {
    const lupo = r.find((x) => x.type === 'publication' && (x.date === v.debut || x.date === decaler(v.debut, -1)));
    if (lupo) lupo.titre = `${lupo.titre} (version ${v.version})`;
    else r.push({ date: v.debut, titre: `Version ${v.version} en ligne`, type: 'version' });
  }
  const maj = st?.majRoblox?.slice(0, 10);
  if (maj && !r.some((x) => (x.type === 'publication' || x.type === 'version') && (x.date === maj || x.date === decaler(maj, 1))))
    r.push({ date: maj, titre: 'Publication sur Roblox', type: 'roblox' });

  // Un repère par jour et par type, du plus ancien au plus récent.
  const vus = new Set<string>();
  return r
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .filter((x) => {
      const k = `${x.date}|${x.type}`;
      return !vus.has(k) && !!vus.add(k);
    });
}

/** État de l'onglet Statistiques sans réseau (cache). */
export function etatStatsCache(projet: string, cleDefinie: boolean): EtatStats {
  const jeu = lireJeu(projet);
  const stats = jeu ? lireStatsCache(projet) : null;
  const memeJeu = stats && stats.universeId === jeu?.universeId ? stats : null;
  return {
    manque: !jeu ? 'jeu' : !cleDefinie ? 'cle' : null,
    jeu: jeu ? { nom: jeu.nom, universeId: jeu.universeId, placeId: jeu.placeId } : undefined,
    stats: memeJeu,
    reperes: reperesProjet(projet, memeJeu),
  };
}
