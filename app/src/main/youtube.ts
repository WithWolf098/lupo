/**
 * Outil `videos_youtube` des agents : vidéos YouTube sur un jeu ou un thème Roblox, par des voies officielles.
 * - API YouTube Data v3 (clé du service « YouTube ») : recherche, chiffres des vidéos, description, commentaires.
 * - Gemini (clé du service « Google Gemini ») : regarde une vidéo publique par son lien et répond en texte court
 *   (pourquoi le jeu plaît, boucle, critiques…) : l'agent reçoit un résumé, pas des heures de transcription.
 * Réponses en texte court pour l'agent (skill analyser-idee). Sans Electron : testable avec Node.
 */

import type { VideosTheme, VideoYoutube } from '../shared/api';

const API = 'https://www.googleapis.com/youtube/v3';

export interface ArgsYoutube {
  action: 'chercher' | 'video' | 'regarder';
  texte?: string;
  ordre?: 'pertinence' | 'vues' | 'recentes';
  jours?: number;
  nombre?: number;
  langue?: string;
  video?: string;
  commentaires?: number;
  question?: string;
  minutes?: number;
}

interface VideoApi {
  id: string;
  snippet?: { title?: string; channelTitle?: string; publishedAt?: string; description?: string; tags?: string[]; categoryId?: string };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
}

const borne = (v: number | undefined, min: number, max: number, defaut: number) => Math.min(max, Math.max(min, Math.round(Number(v) || defaut)));

const nombre = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1).replace('.0', '')} Md`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1).replace('.0', '')} M`
      : n >= 1e4
        ? `${Math.round(n / 1e3)} k`
        : n >= 1e3
          ? `${(n / 1e3).toFixed(1).replace('.0', '')} k`
          : String(n);

/** « PT1H2M3S » → « 1 h 02 », « 12 min », « 45 s ». */
function duree(iso?: string): string {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso ?? '');
  if (!m) return '?';
  const [h, mn, s] = [Number(m[1] ?? 0), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  if (h) return `${h} h ${String(mn).padStart(2, '0')}`;
  if (mn) return `${mn} min`;
  return `${s} s`;
}

const joursDepuis = (date?: string) => (date ? Math.max(0, (Date.now() - new Date(date).getTime()) / 86400000) : NaN);

function age(date?: string): string {
  const j = joursDepuis(date);
  if (!Number.isFinite(j)) return '?';
  if (j < 1) return 'aujourd’hui';
  if (j < 60) return `${Math.floor(j)} j`;
  if (j < 730) return `${Math.floor(j / 30)} mois`;
  return `${Math.floor(j / 365)} ans`;
}

/** Id d'une vidéo depuis un id, un lien watch / youtu.be / shorts / embed. */
export function idVideo(texte: string): string {
  const t = String(texte ?? '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = /(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/.exec(t);
  if (!m) throw new Error(`« ${t} » n’est pas un id ni un lien de vidéo YouTube.`);
  return m[1];
}

/** Appel à l'API YouTube Data, erreurs traduites en phrases utiles. */
async function appel<T>(cle: string, chemin: string, params: Record<string, string>): Promise<T> {
  const q = new URLSearchParams({ ...params, key: cle });
  let r: Response;
  try {
    r = await fetch(`${API}/${chemin}?${q}`, { signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error(`YouTube ne répond pas (connexion internet ?) : ${(e as Error).message}`);
  }
  if (r.ok) return (await r.json()) as T;
  const j = (await r.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } } | null;
  const raisons = [...(j?.error?.errors ?? []), ...(j?.error?.details ?? [])].map((e) => e.reason ?? '').join(' ');
  const err = new Error(
    /quotaExceeded|dailyLimitExceeded/.test(raisons)
      ? 'YouTube : quota du jour atteint (10 000 unités par jour ; une recherche en coûte 100, une fiche de vidéo 2). Il revient demain vers 9 h (minuit, heure du Pacifique).'
      : /accessNotConfigured|SERVICE_DISABLED/.test(raisons)
        ? 'YouTube : l’API « YouTube Data API v3 » n’est pas activée dans le projet Google Cloud de la clé. Active-la dans la console Google Cloud (APIs et services → Bibliothèque), puis réessaie.'
        : /keyInvalid|API_KEY_INVALID/.test(raisons) || r.status === 400
          ? `YouTube refuse la clé (${j?.error?.message ?? r.status}). Vérifie-la dans Réglages → Services → YouTube.`
          : `YouTube : ${j?.error?.message ?? `erreur ${r.status}`}`,
  ) as Error & { raison?: string };
  err.raison = raisons;
  throw err;
}

async function fiches(cle: string, ids: string[]): Promise<VideoApi[]> {
  if (!ids.length) return [];
  const j = await appel<{ items?: VideoApi[] }>(cle, 'videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: '50' });
  return j.items ?? [];
}

function ligneVideo(v: VideoApi, i?: number): string {
  const vues = Number(v.statistics?.viewCount ?? 0);
  const j = Math.max(1, joursDepuis(v.snippet?.publishedAt));
  const parJour = vues / j;
  const jaime = v.statistics?.likeCount ? ` · ${nombre(Number(v.statistics.likeCount))} j’aime` : '';
  const coms = v.statistics?.commentCount ? ` · ${nombre(Number(v.statistics.commentCount))} comm.` : '';
  return `${i !== undefined ? `${i + 1}. ` : ''}« ${v.snippet?.title ?? '?'} » — ${v.snippet?.channelTitle ?? '?'} · ${age(v.snippet?.publishedAt)} · ${duree(v.contentDetails?.duration)} · ${nombre(vues)} vues (${nombre(Math.round(parJour))}/jour)${jaime}${coms} · id ${v.id}`;
}

async function chercher(cle: string, a: ArgsYoutube): Promise<string> {
  let texte = String(a.texte ?? '').trim();
  if (!texte) throw new Error('« chercher » : donne des mots-clés (ex. « steal a chicken »).');
  if (!/roblox/i.test(texte)) texte = `roblox ${texte}`;
  const jours = borne(a.jours, 1, 3650, 60);
  const n = borne(a.nombre, 5, 25, 12);
  const ordre = a.ordre === 'vues' ? 'viewCount' : a.ordre === 'recentes' ? 'date' : 'relevance';
  const params: Record<string, string> = {
    part: 'id',
    type: 'video',
    q: texte.slice(0, 200),
    order: ordre,
    maxResults: String(n),
    publishedAfter: new Date(Date.now() - jours * 86400000).toISOString(),
    safeSearch: 'none',
  };
  if (a.langue !== 'toutes') params.relevanceLanguage = (a.langue || 'en').slice(0, 5);
  const r = await appel<{ items?: { id?: { videoId?: string } }[]; pageInfo?: { totalResults?: number } }>(cle, 'search', params);
  const ids = (r.items ?? []).map((x) => x.id?.videoId).filter((x): x is string => !!x);
  if (!ids.length) return `Aucune vidéo pour « ${texte} » sur les ${jours} derniers jours. Essaie d’autres mots (en anglais), ou plus de jours.`;
  const vids = await fiches(cle, ids);
  const parId = new Map(vids.map((v) => [v.id, v]));
  const liste = ids.map((id) => parId.get(id)).filter((v): v is VideoApi => !!v);
  const total = liste.reduce((s, v) => s + Number(v.statistics?.viewCount ?? 0), 0);
  const tri = ordre === 'viewCount' ? 'les plus vues' : ordre === 'date' ? 'les plus récentes' : 'les plus pertinentes';
  return [
    `Vidéos YouTube « ${texte} » (${tri}, ${jours} derniers jours, ${liste.length} vidéos, ${nombre(total)} vues au total ; « /jour » = vues ÷ âge, repère l’élan) :`,
    ...liste.map((v, i) => ligneVideo(v, i)),
    '',
    'Suite : « video » sur 2-3 vidéos (description + commentaires des spectateurs), « regarder » sur la plus vue ou la plus récente qui monte (résumé par Gemini : pourquoi le jeu plaît).',
  ].join('\n');
}

async function video(cle: string, a: ArgsYoutube): Promise<string> {
  const id = idVideo(a.video ?? '');
  const [v] = await fiches(cle, [id]);
  if (!v) return `Vidéo ${id} introuvable (privée ou supprimée).`;
  const desc = (v.snippet?.description ?? '').replace(/\n{3,}/g, '\n\n').trim();
  const lignes = [ligneVideo(v), `Lien : https://www.youtube.com/watch?v=${id}`];
  if (v.snippet?.tags?.length) lignes.push(`Tags : ${v.snippet.tags.slice(0, 15).join(', ')}`);
  if (desc) lignes.push('', 'Description :', desc.length > 1500 ? `${desc.slice(0, 1500)}…` : desc);
  const n = borne(a.commentaires, 0, 100, 30);
  if (n > 0) {
    try {
      const c = await appel<{
        items?: { snippet?: { totalReplyCount?: number; topLevelComment?: { snippet?: { textDisplay?: string; likeCount?: number } } } }[];
      }>(cle, 'commentThreads', {
        part: 'snippet',
        videoId: id,
        order: 'relevance',
        maxResults: String(n),
        textFormat: 'plainText',
      });
      const coms = (c.items ?? [])
        .map((x) => ({
          texte: (x.snippet?.topLevelComment?.snippet?.textDisplay ?? '').replace(/\s+/g, ' ').trim(),
          jaime: x.snippet?.topLevelComment?.snippet?.likeCount ?? 0,
          rep: x.snippet?.totalReplyCount ?? 0,
        }))
        .filter((x) => x.texte);
      lignes.push('', `Commentaires les plus pertinents (${coms.length}, ce que les spectateurs aiment / reprochent) :`);
      for (const k of coms)
        lignes.push(`- [${nombre(k.jaime)} j’aime${k.rep ? `, ${k.rep} rép.` : ''}] ${k.texte.length > 280 ? `${k.texte.slice(0, 280)}…` : k.texte}`);
    } catch (e) {
      lignes.push(
        '',
        /commentsDisabled/.test((e as { raison?: string }).raison ?? '')
          ? 'Commentaires désactivés sur cette vidéo.'
          : `Commentaires illisibles : ${(e as Error).message}`,
      );
    }
  }
  return lignes.join('\n');
}

const MODELES_GEMINI_VIDEO = ['gemini-3-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

const CONSIGNE_REGARDER = `Tu regardes une vidéo YouTube sur un jeu Roblox pour un créateur de jeux qui cherche une niche. Réponds en français, en texte court et concret (pas d'introduction), avec ces parties :
1. Le jeu montré (nom, genre) et la vidéo (gameplay, tuto, réaction, mise à jour…).
2. La boucle de jeu : ce que le joueur refait sans cesse, en une ou deux lignes.
3. Le hook : ce qui accroche en quelques secondes.
4. Pourquoi les joueurs aiment ce jeu : les moments qui font réagir le vidéaste, récompenses, social, « flex », hasard, progression.
5. Ce qui est critiqué ou manque (bugs, ennui, pay-to-win, contenu qui s'épuise).
6. Monétisation vue (game pass, objets payants, codes).
7. Pistes de différence pour un nouveau jeu qui surfe sur cette tendance (2 ou 3, une ligne chacune).
Ne devine pas : si un point n'apparaît pas dans la vidéo, écris « pas vu ».`;

async function regarder(cleGemini: string | undefined, cleYoutube: string | undefined, a: ArgsYoutube): Promise<string> {
  if (!cleGemini)
    throw new Error(
      '« regarder » utilise Gemini : active « Gemini pour les vidéos (gratuit) » dans Réglages → Services (clé d’un projet AI Studio sans facturation).',
    );
  const id = idVideo(a.video ?? '');
  const minutes = borne(a.minutes, 1, 40, 15);
  // Titre + tags de la vidéo (1 unité YouTube) : sans eux, Gemini devine parfois mal le nom du jeu.
  let contexte = '';
  if (cleYoutube) {
    try {
      const [v] = await fiches(cleYoutube, [id]);
      if (v?.snippet?.title)
        contexte = `\n\nTitre de la vidéo : « ${v.snippet.title} »${v.snippet.tags?.length ? ` · tags : ${v.snippet.tags.slice(0, 8).join(', ')}` : ''}. Le nom du jeu vient de là, pas d'une supposition.`;
    } catch {
      /* sans titre : Gemini devine depuis la vidéo */
    }
  }
  const consigne = CONSIGNE_REGARDER + contexte + (a.question?.trim() ? `\n\nEn plus, réponds à cette question du créateur : ${a.question.trim()}` : '');
  let derniere = '';
  for (const model of MODELES_GEMINI_VIDEO) {
    let r: Response;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': cleGemini, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { file_data: { file_uri: `https://www.youtube.com/watch?v=${id}` }, video_metadata: { end_offset: `${minutes * 60}s` } },
                { text: consigne },
              ],
            },
          ],
          generationConfig: { mediaResolution: 'MEDIA_RESOLUTION_LOW', maxOutputTokens: 2000, temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(180000),
      });
    } catch (e) {
      throw new Error(`Gemini ne répond pas (connexion internet ?) : ${(e as Error).message}`);
    }
    const j = (await r.json().catch(() => null)) as {
      error?: { message?: string };
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    } | null;
    if (!r.ok) {
      const msg = j?.error?.message ?? `erreur ${r.status}`;
      if ((r.status === 404 || r.status === 400) && /model|not found|not supported|does not exist/i.test(msg) && !/video|file_uri|youtube/i.test(msg)) {
        derniere = msg;
        continue;
      }
      if (/credits? (are )?depleted|prepay|billing|insufficient/i.test(msg))
        throw new Error(
          'Gemini : plus de crédits sur la clé (crédits prépayés épuisés). Recharge-les sur ai.studio/projects, ou active « Gemini pour les vidéos (gratuit) » dans Réglages → Services avec la clé d’un projet AI Studio SANS facturation (~8 h de vidéo YouTube par jour). Continue l’analyse sans « regarder » (commentaires avec « video »).',
        );
      if (r.status === 401 || r.status === 403) throw new Error(`Gemini refuse la clé (${msg}). Vérifie-la dans Réglages → Services.`);
      if (r.status === 429) throw new Error(`Gemini : limite atteinte pour le moment (${msg}). Réessaie un peu plus tard.`);
      throw new Error(`Gemini n’a pas pu regarder la vidéo ${id} (privée, trop longue ou non autorisée ?) : ${msg}`);
    }
    const texte = (j?.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    if (!texte) return `Gemini n’a rien répondu pour la vidéo ${id} (raison : ${j?.candidates?.[0]?.finishReason ?? 'inconnue'}).`;
    const jetons = j?.usageMetadata?.promptTokenCount;
    return `Vidéo https://www.youtube.com/watch?v=${id} regardée par Gemini (${model}, ${minutes} premières minutes${jetons ? `, ${nombre(jetons)} jetons lus` : ''}) :\n\n${texte}`;
  }
  throw new Error(`Aucun modèle Gemini disponible pour regarder la vidéo (${derniere}).`);
}

// ---------- Élan YouTube d'un thème (fiche d'un thème du Radar) ----------

/** Fenêtre des vidéos récentes (jours) : 7 derniers jours comparés aux 7 d'avant. */
const JOURS_RECENTES = 14;
/** Fenêtre des vidéos populaires (jours). */
const JOURS_POPULAIRES = 30;

function versVideo(v: VideoApi): VideoYoutube {
  const publie = new Date(v.snippet?.publishedAt ?? 0).getTime();
  const vues = Number(v.statistics?.viewCount ?? 0);
  return {
    id: v.id,
    titre: v.snippet?.title ?? '?',
    chaine: v.snippet?.channelTitle ?? '?',
    publie,
    vues,
    parJour: Math.round(vues / Math.max(1, (Date.now() - publie) / 86400000)),
    duree: duree(v.contentDetails?.duration),
  };
}

/** Version des relevés : un relevé d'une version plus ancienne (sans tri des vidéos hors sujet) est refait. */
export const VERSION_ELAN = 2;

/** Texte comparable : minuscules, sans accents ni emojis ni ponctuation, mots séparés par une espace. */
function normal(s: string): string {
  return ` ${s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;
}

/** Mots des titres Roblox qui ne disent rien du jeu (« [UPDATE 3] », « 2X », « NEW »…). */
const MOTS_VIDES = new Set(['update', 'upd', 'new', 'event', 'beta', 'alpha', 'release', 'roblox', 'x2', '2x', '3x', 'free', 'sale', 'part', 'season']);

/**
 * Noms reconnaissables des jeux du thème, pour savoir si une vidéo parle vraiment d'un de ces jeux : sans « [UPDATE] »,
 * « (NEW) », emojis ; aussi le morceau avant « | », « : » ou « - » (« Ragdoll Alley: Physics Mayhem » → « ragdoll alley »).
 * Un nom égal aux mots du thème (« Tower Defense ») ou trop court ne prouve rien : écarté.
 */
function nomsDeJeux(jeux: string[], theme: string): { cle: string; nom: string }[] {
  const t = normal(theme).trim();
  const vus = new Map<string, string>();
  for (const brut of jeux) {
    const sans = brut.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ');
    for (const morceau of [sans, sans.split(/[|:\-–—]/)[0]]) {
      const mots = normal(morceau)
        .trim()
        .split(' ')
        .filter((m) => m && !MOTS_VIDES.has(m));
      const cle = mots.join(' ');
      if (cle.length < 6 || cle === t || mots.length < 2) continue;
      if (!vus.has(cle)) vus.set(cle, morceau.replace(/\s+/g, ' ').trim());
    }
  }
  return [...vus].map(([cle, nom]) => ({ cle, nom }));
}

/**
 * Chiffres YouTube d'un thème, sans regarder aucune vidéo : 2 recherches (vidéos des 14 derniers jours par date, et les
 * plus vues des 30 derniers jours) + leurs fiches ≈ 202 unités sur les 10 000 du jour.
 * Vidéos gardées (le reste est hors sujet : « l'histoire d'une tour jamais utilisée ») : celles qui citent un jeu du
 * thème (titre, tags ou début de description), ou qui ont tous les mots du thème dans le titre ET la catégorie « Jeux
 * vidéo » de YouTube (les histoires animées sont en « Film et animation »). Chiffres comptés sur les vidéos gardées.
 */
export async function elanYoutube(cle: string, mots: string, jeux: string[] = []): Promise<Omit<VideosTheme, 'cle'>> {
  // Plusieurs mots : expression exacte (« roblox "tower defense" »), sinon YouTube les prend un par un.
  const theme = mots
    .replace(/roblox/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const q = (theme.includes(' ') ? `roblox "${theme}"` : `roblox ${theme}`).slice(0, 200);
  const depuis = (j: number) => new Date(Date.now() - j * 86400000).toISOString();
  type Rech = { items?: { id?: { videoId?: string } }[] };
  const ids = (r: Rech) => (r.items ?? []).map((x) => x.id?.videoId).filter((x): x is string => !!x);
  // Toutes langues : une vague peut partir d'un pays (thaï, indonésien…) avant l'anglais.
  const [rec, pop] = await Promise.all([
    appel<Rech>(cle, 'search', { part: 'id', type: 'video', q, order: 'date', maxResults: '50', publishedAfter: depuis(JOURS_RECENTES), safeSearch: 'none' }),
    appel<Rech>(cle, 'search', {
      part: 'id',
      type: 'video',
      q,
      order: 'viewCount',
      maxResults: '15',
      publishedAfter: depuis(JOURS_POPULAIRES),
      safeSearch: 'none',
    }),
  ]);
  const idsRec = ids(rec);
  const tous = [...new Set([...idsRec, ...ids(pop)])];
  const lots: string[][] = [];
  for (let i = 0; i < tous.length; i += 50) lots.push(tous.slice(i, i + 50));
  const noms = nomsDeJeux(jeux, theme);
  const motsTheme = normal(theme).trim().split(' ').filter(Boolean);
  const lues = (await Promise.all(lots.map((l) => fiches(cle, l)))).flat();
  const parId = new Map<string, VideoYoutube>();
  let horsSujet = 0;
  for (const v of lues) {
    const titre = normal(v.snippet?.title ?? '');
    const texte = normal(`${v.snippet?.title ?? ''} ${(v.snippet?.tags ?? []).join(' ')} ${(v.snippet?.description ?? '').slice(0, 600)}`);
    const jeu = noms.find((n) => texte.includes(` ${n.cle} `));
    const motsDansTitre = motsTheme.every((m) => titre.includes(` ${m} `));
    if (!jeu && !(motsDansTitre && v.snippet?.categoryId === '20')) {
      horsSujet++;
      continue;
    }
    parId.set(v.id, { ...versVideo(v), ...(jeu ? { jeu: jeu.nom } : {}) });
  }
  const recentes = idsRec.map((id) => parId.get(id)).filter((v): v is VideoYoutube => !!v);
  const maintenant = Date.now();
  const semaine = 7 * 86400000;
  const n7 = recentes.filter((v) => maintenant - v.publie < semaine).length;
  const avant = recentes.length - n7;
  // 50 résultats = la recherche est pleine : on ne voit que les plus récentes, le rythme se lit sur la période couverte.
  const plein = idsRec.length >= 50;
  const datesRec = idsRec.map((id) => lues.find((v) => v.id === id)?.snippet?.publishedAt).filter((d): d is string => !!d);
  const plusVieille = Math.min(...datesRec.map((d) => new Date(d).getTime()), maintenant);
  const joursCouverts = plein ? Math.max(0.5, (maintenant - plusVieille) / 86400000) : JOURS_RECENTES;
  // Recherche pleine : pas de comparaison semaine / semaine possible, on juge le rythme des vidéos gardées.
  const tendance: VideosTheme['tendance'] = plein
    ? recentes.length / joursCouverts >= 3
      ? 'forte'
      : 'stable'
    : recentes.length < 4
      ? 'calme'
      : n7 >= 1.5 * Math.max(1, avant)
        ? 'monte'
        : n7 <= 0.6 * avant
          ? 'baisse'
          : 'stable';
  return {
    version: VERSION_ELAN,
    mots: q,
    releve: maintenant,
    videos: [...parId.values()].sort((a, b) => b.parJour - a.parJour).slice(0, 12),
    recentes: recentes.length,
    plein,
    joursCouverts: Math.round(joursCouverts * 10) / 10,
    n7,
    avant,
    // Toutes les vidéos gardées (récentes + les plus vues) : quand la recherche est pleine, les récentes n'ont que quelques heures.
    vues7: [...parId.values()].filter((v) => maintenant - v.publie < semaine).reduce((s, v) => s + v.vues, 0),
    chaines: new Set(recentes.map((v) => v.chaine)).size,
    horsSujet,
    tendance,
  };
}

/** Résumé Gemini d'une vidéo (bouton « Pourquoi ça plaît ? » de la fiche d'un thème) : 10 premières minutes. */
export function resumerVideo(cles: { youtube?: string; gemini?: string }, id: string): Promise<string> {
  return regarder(cles.gemini, cles.youtube, { action: 'regarder', video: id, minutes: 10 });
}

/** Point d'entrée de l'outil. `cleYoutube` : service « YouTube » ; `cleGemini` : service « Google Gemini ». */
export async function videosYoutube(cles: { youtube?: string; gemini?: string }, a: ArgsYoutube): Promise<string> {
  if (a.action === 'regarder') return regarder(cles.gemini, cles.youtube, a);
  if (!cles.youtube)
    throw new Error(
      'Pour chercher des vidéos : active « YouTube » dans Réglages → Services et colle ta clé (gratuite, console Google Cloud, API « YouTube Data API v3 » activée).',
    );
  return a.action === 'video' ? video(cles.youtube, a) : chercher(cles.youtube, a);
}
