// Outils de génération donnés aux agents : modèles 3D (Meshy), sons / musiques / voix (ElevenLabs), images (OpenAI, Gemini).
// Les fichiers sont écrits dans le projet ; les clés viennent des variables d'environnement des agents (services actifs).
import { nativeImage, net } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Style3D } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { imagesCodex } from './codex';
import { retirerFondPng } from './images'; // images.ts importe aussi ce fichier : utilisé seulement dans des fonctions
import { ameliorerPrompt, lignePromptEnvoye, type PromptEnvoye, type UsageImage } from './prompts';
import { VARIABLE_CHATGPT } from './services';

/** Amélioration du prompt (prompts.ts) : projet de la DA (défaut : celui de la demande), usage, ou `brut` = tel quel. */
export interface OptionsPrompt {
  projet?: string;
  usage?: UsageImage;
  /** Style 3D à la place de celui du jeu. */
  forme?: Style3D;
  brut?: boolean;
}

export interface ClesGeneration {
  meshy?: string;
  elevenlabs?: string;
  openai?: string;
  gemini?: string;
  /** '1' = images avec l'abonnement ChatGPT (par Codex, sans clé). */
  chatgpt?: string;
}

export const clesDepuisEnv = (env: Record<string, string | undefined>): ClesGeneration => ({
  meshy: env.MESHY_API_KEY || undefined,
  elevenlabs: env.ELEVENLABS_API_KEY || undefined,
  openai: env.OPENAI_API_KEY || undefined,
  gemini: env.GEMINI_API_KEY || undefined,
  chatgpt: env[VARIABLE_CHATGPT] || undefined,
});

export type ServiceImage = 'openai' | 'gemini' | 'chatgpt';
export const NOMS_SERVICES_IMAGE: Record<ServiceImage, string> = { openai: 'OpenAI', gemini: 'Gemini', chatgpt: 'ChatGPT' };

/** Service d'images pris quand rien n'est choisi : l'abonnement ChatGPT d'abord (rien à payer par image). */
export function serviceImageParDefaut(cles: ClesGeneration, o: { transparent?: boolean; reference?: boolean }): ServiceImage {
  if (o.reference) return cles.chatgpt ? 'chatgpt' : cles.gemini ? 'gemini' : 'chatgpt';
  if (cles.chatgpt) return 'chatgpt';
  return o.transparent && cles.openai ? 'openai' : cles.gemini ? 'gemini' : 'openai';
}

/** Une image renvoyée à l'agent pour qu'il la voie (réduite). */
export interface ImageVue {
  data: string; // base64
  mimeType: string;
}

export interface Resultat {
  fichiers: string[];
  texte: string;
  images: ImageVue[];
  /** Prompt réellement envoyé (amélioré ou tel quel). */
  prompt?: PromptEnvoye;
}

// ---------- Utilitaires ----------

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** Nom de fichier sûr (sans accents ni caractères interdits). */
export function nomFichier(nom: string, defaut: string): string {
  const n = sansAccents(nom)
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return n || defaut;
}

function cheminLibre(dossier: string, base: string, ext: string): string {
  fs.mkdirSync(dossier, { recursive: true });
  let cible = path.join(dossier, base + ext);
  for (let i = 2; fs.existsSync(cible); i++) cible = path.join(dossier, `${base}-${i}${ext}`);
  return cible;
}

const attendre = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, ko) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      ko(new Error('Arrêté par l’utilisateur.'));
    });
  });

async function lireErreur(r: Response): Promise<string> {
  const t = await r.text().catch(() => '');
  try {
    const j = JSON.parse(t);
    const m = j?.error?.message ?? j?.detail?.message ?? j?.detail ?? j?.message ?? j?.error;
    if (m) return typeof m === 'string' ? m : JSON.stringify(m);
  } catch {
    /* pas du JSON */
  }
  return t.slice(0, 300) || `code ${r.status}`;
}

async function requete(service: string, url: string, init: RequestInit & { signal?: AbortSignal }): Promise<Response> {
  let r: Response;
  try {
    r = await net.fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    throw new Error(`${service} ne répond pas (connexion internet ?) : ${(e as Error).message}`);
  }
  if (r.ok) return r;
  const m = await lireErreur(r);
  if (r.status === 401 || r.status === 403) throw new Error(`${service} refuse la clé (${m}). Vérifie-la dans Réglages → Services.`);
  if (r.status === 402) throw new Error(`${service} : crédits insuffisants (${m}).`);
  if (r.status === 429) throw new Error(`${service} : limite atteinte pour le moment (${m}). Réessaie un peu plus tard.`);
  const err = new Error(`${service} : ${m}`) as Error & { status?: number };
  err.status = r.status;
  throw err;
}

async function telecharger(url: string, fichier: string, signal?: AbortSignal): Promise<void> {
  const r = await requete('Téléchargement', url, { signal });
  fs.writeFileSync(fichier, Buffer.from(await r.arrayBuffer()));
}

/** Image réduite (512 px max) pour que l'agent voie le résultat sans gaspiller de place. */
function apercuPourAgent(octets: Buffer): ImageVue | undefined {
  try {
    let im = nativeImage.createFromBuffer(octets);
    if (im.isEmpty()) return;
    const { width, height } = im.getSize();
    if (Math.max(width, height) > 512) im = width >= height ? im.resize({ width: 512, quality: 'good' }) : im.resize({ height: 512, quality: 'good' });
    return { data: im.toPNG().toString('base64'), mimeType: 'image/png' };
  } catch {
    return;
  }
}

/** Image d'entrée (chemin local ou URL) → data URI / base64. */
function lireImageLocale(source: string, projet: string): { mime: string; base64: string } {
  const abs = path.resolve(projet, source);
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) throw new Error('Image de départ : formats acceptés .png, .jpg, .jpeg, .webp.');
  if (!fs.existsSync(abs)) throw new Error(`Image de départ introuvable : ${abs}`);
  if (fs.statSync(abs).size > 20 * 1024 * 1024) throw new Error('Image de départ trop lourde (20 Mo maximum).');
  return { mime, base64: fs.readFileSync(abs).toString('base64') };
}

// ---------- Meshy : modèles 3D ----------

export interface DemandeModele {
  projet: string;
  nom: string;
  description?: string;
  image?: string; // chemin local ou URL
  textures: boolean;
  polygones: number;
  prompt?: OptionsPrompt;
}

interface TacheMeshy {
  status: string;
  progress?: number;
  model_urls?: Record<string, string>;
  thumbnail_url?: string;
  task_error?: { message?: string } | null;
}

const MESHY = 'https://api.meshy.ai/openapi';

async function suivreMeshy(cle: string, url: string, signal: AbortSignal | undefined, progression: (p: number) => void): Promise<TacheMeshy> {
  const debut = Date.now();
  for (;;) {
    const r = await requete('Meshy', url, { headers: { Authorization: `Bearer ${cle}` }, signal });
    const t = (await r.json()) as TacheMeshy;
    if (t.status === 'SUCCEEDED') return t;
    if (t.status === 'FAILED' || t.status === 'CANCELED')
      throw new Error(`Meshy : génération ${t.status === 'FAILED' ? 'ratée' : 'annulée'}${t.task_error?.message ? ` (${t.task_error.message})` : ''}.`);
    progression(t.progress ?? 0);
    if (Date.now() - debut > 20 * 60 * 1000) throw new Error('Meshy : toujours pas fini après 20 minutes, abandon.');
    await attendre(5000, signal);
  }
}

export async function genererModele(cle: string, d: DemandeModele, signal?: AbortSignal, progression: (texte: string) => void = () => {}): Promise<Resultat> {
  if (!d.description?.trim() && !d.image?.trim()) throw new Error('Donne une description ou une image de départ.');
  const json = { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' };
  const polygones = Math.round(Math.min(20000, Math.max(500, d.polygones || 8000)));
  let tache: TacheMeshy;
  let envoye: PromptEnvoye | undefined;

  if (d.image?.trim()) {
    const src = d.image.trim();
    const image_url = /^https?:\/\//i.test(src)
      ? src
      : (() => {
          const i = lireImageLocale(src, d.projet);
          return `data:${i.mime};base64,${i.base64}`;
        })();
    const r = await requete('Meshy', `${MESHY}/v1/image-to-3d`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ image_url, should_texture: d.textures, should_remesh: true, target_polycount: polygones }),
      signal,
    });
    const id = ((await r.json()) as { result: string }).result;
    tache = await suivreMeshy(cle, `${MESHY}/v1/image-to-3d/${id}`, signal, (p) => progression(`Meshy (image → 3D) : ${p} %`));
  } else {
    progression('Lupo améliore le prompt…');
    envoye = await ameliorerPrompt(d.description!.trim(), { genre: 'modele', projet: d.prompt?.projet ?? d.projet }, { brut: d.prompt?.brut, signal });
    const prompt = envoye.prompt.slice(0, 800);
    progression('Meshy démarre…');
    const r = await requete('Meshy', `${MESHY}/v2/text-to-3d`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ mode: 'preview', prompt, should_remesh: true, target_polycount: polygones }),
      signal,
    });
    const idApercu = ((await r.json()) as { result: string }).result;
    tache = await suivreMeshy(cle, `${MESHY}/v2/text-to-3d/${idApercu}`, signal, (p) => progression(`Meshy (forme) : ${p} %`));
    if (d.textures) {
      const r2 = await requete('Meshy', `${MESHY}/v2/text-to-3d`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ mode: 'refine', preview_task_id: idApercu, texture_prompt: prompt }),
        signal,
      });
      const idTexture = ((await r2.json()) as { result: string }).result;
      tache = await suivreMeshy(cle, `${MESHY}/v2/text-to-3d/${idTexture}`, signal, (p) => progression(`Meshy (textures) : ${p} %`));
    }
  }

  const urlGlb = tache.model_urls?.glb;
  if (!urlGlb) throw new Error('Meshy n’a pas renvoyé de fichier GLB.');
  const base = nomFichier(d.nom, 'modele_meshy');
  const glb = cheminLibre(path.join(d.projet, 'Modeles'), base, '.glb');
  await telecharger(urlGlb, glb, signal);
  const fichiers = [glb];
  const images: ImageVue[] = [];
  if (tache.thumbnail_url) {
    try {
      const png = glb.replace(/\.glb$/i, '.png');
      await telecharger(tache.thumbnail_url, png, signal);
      fichiers.push(png);
      const v = apercuPourAgent(fs.readFileSync(png));
      if (v) images.push(v);
    } catch {
      /* miniature facultative */
    }
  }
  return {
    fichiers,
    images,
    prompt: envoye,
    texte: `Modèle 3D créé : ${glb}${fichiers[1] ? `\nMiniature : ${fichiers[1]}` : ''}\nMontre-le à l'utilisateur avec l'outil montrer_modele.${envoye ? lignePromptEnvoye(envoye) : ''}`,
  };
}

// ---------- ElevenLabs : effets sonores, musiques, voix ----------

export interface DemandeSon {
  projet: string;
  nom: string;
  type: 'effet' | 'musique' | 'voix';
  description: string; // effet / musique : ce qu'on entend ; voix : le texte à dire
  duree?: number; // secondes
  instrumental?: boolean;
  voix?: string; // id de voix ElevenLabs
  prompt?: OptionsPrompt;
}

const ELEVEN = 'https://api.elevenlabs.io/v1';
/** Voix par défaut (voix « premade » d'ElevenLabs, disponible sur tous les comptes). */
const VOIX_DEFAUT = 'JBFqnCBsd6RMkjVDRZzb';

export async function genererSon(cle: string, d: DemandeSon, signal?: AbortSignal, progression: (texte: string) => void = () => {}): Promise<Resultat> {
  if (!d.description.trim()) throw new Error('Décris le son (ou, pour une voix, le texte à dire).');
  // Une voix lit le texte exact : jamais réécrit.
  let envoye: PromptEnvoye | undefined;
  if (d.type !== 'voix') {
    progression('Lupo améliore le prompt…');
    envoye = await ameliorerPrompt(
      d.description.trim(),
      { genre: d.type === 'musique' ? 'musique' : 'effet', projet: d.prompt?.projet ?? d.projet, duree: d.duree, instrumental: d.instrumental },
      { brut: d.prompt?.brut, signal },
    );
  }
  const texte = envoye?.prompt ?? d.description.trim();
  progression(`ElevenLabs compose ${d.type === 'musique' ? 'la musique' : d.type === 'voix' ? 'la voix' : 'le son'}…`);
  const headers = { 'xi-api-key': cle, 'Content-Type': 'application/json', Accept: 'audio/mpeg' };
  let r: Response;
  let dossier = 'Sons';
  if (d.type === 'musique') {
    dossier = 'Musiques';
    const ms = Math.round(Math.min(300, Math.max(5, d.duree ?? 60)) * 1000);
    r = await requete('ElevenLabs', `${ELEVEN}/music?output_format=mp3_44100_128`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt: texte.slice(0, 2000), music_length_ms: ms, ...(d.instrumental !== false ? { force_instrumental: true } : {}) }),
      signal,
    });
  } else if (d.type === 'voix') {
    r = await requete('ElevenLabs', `${ELEVEN}/text-to-speech/${encodeURIComponent(d.voix?.trim() || VOIX_DEFAUT)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: texte.slice(0, 5000), model_id: 'eleven_multilingual_v2' }),
      signal,
    });
  } else {
    const duree = d.duree ? Math.min(30, Math.max(0.5, d.duree)) : undefined;
    r = await requete('ElevenLabs', `${ELEVEN}/sound-generation?output_format=mp3_44100_128`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: texte.slice(0, 1000), ...(duree ? { duration_seconds: duree } : {}), prompt_influence: 0.4 }),
      signal,
    });
  }
  const mp3 = cheminLibre(path.join(d.projet, dossier), nomFichier(d.nom, d.type === 'musique' ? 'musique' : 'son'), '.mp3');
  fs.writeFileSync(mp3, Buffer.from(await r.arrayBuffer()));
  return {
    fichiers: [mp3],
    images: [],
    prompt: envoye,
    texte: `${d.type === 'musique' ? 'Musique' : d.type === 'voix' ? 'Voix' : 'Effet sonore'} créé : ${mp3}${envoye ? lignePromptEnvoye(envoye) : ''}`,
  };
}

// ---------- Images : OpenAI (gpt-image) ou Gemini ----------

export interface DemandeImage {
  projet: string;
  nom: string;
  description: string;
  /** `miniature` = 16:9 en 1920×1080 (miniatures Roblox : plus petit, Roblox garde l'envoi sans jamais créer la miniature). */
  format: 'carre' | 'paysage' | 'portrait' | 'miniature';
  transparent: boolean;
  nombre: number;
  service?: ServiceImage;
  reference?: string; // image de départ (chemin local), Gemini ou ChatGPT
  prompt?: OptionsPrompt;
}

const MODELES_OPENAI = ['gpt-image-2', 'gpt-image-1.5', 'gpt-image-1'];
const MODELES_GEMINI = ['gemini-3.1-flash-image', 'gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'];

/** Essaie les modèles dans l'ordre : on passe au suivant seulement si le modèle n'existe pas (ou plus). */
async function essayerModeles<T>(modeles: string[], f: (m: string) => Promise<T>): Promise<T> {
  let derniere: unknown;
  for (const m of modeles) {
    try {
      return await f(m);
    } catch (e) {
      const s = (e as { status?: number }).status;
      const msg = (e as Error).message.toLowerCase();
      if ((s === 404 || s === 400) && /model|not found|not supported|does not exist/.test(msg)) {
        derniere = e;
        continue;
      }
      throw e;
    }
  }
  throw derniere;
}

async function imagesOpenAI(cle: string, d: DemandeImage, signal?: AbortSignal): Promise<Buffer[]> {
  // gpt-image-2 accepte du vrai 16:9 (2048×1152, mis en 1920×1080 par enMiniature). Les anciens modèles n'ont
  // que le 1536×1024 (3:2) : la miniature est alors recadrée au centre.
  const taille = (model: string) => {
    if (d.format === 'miniature' && model === 'gpt-image-2') return '2048x1152';
    return d.format === 'paysage' || d.format === 'miniature' ? '1536x1024' : d.format === 'portrait' ? '1024x1536' : '1024x1024';
  };
  return essayerModeles(MODELES_OPENAI, async (model) => {
    const size = taille(model);
    const rogne = d.format === 'miniature' && size === '1536x1024';
    const r = await requete('OpenAI', 'https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt: rogne
          ? `${d.description}\n\n(Wide 16:9 thumbnail composition: the top and bottom 10% of the image will be cropped, keep every subject and all text well inside the central band.)`
          : d.description,
        n: d.nombre,
        size,
        output_format: 'png',
        ...(d.transparent ? { background: 'transparent' } : {}),
      }),
      signal,
    });
    const j = (await r.json()) as { data?: { b64_json?: string }[] };
    return (j.data ?? []).filter((x) => x.b64_json).map((x) => Buffer.from(x.b64_json!, 'base64'));
  });
}

async function imagesGemini(cle: string, d: DemandeImage, signal?: AbortSignal): Promise<Buffer[]> {
  const ratio = d.format === 'miniature' ? '16:9' : d.format === 'paysage' ? '3:2' : d.format === 'portrait' ? '2:3' : '1:1';
  const ref = d.reference?.trim() ? lireImageLocale(d.reference.trim(), d.projet) : undefined;
  const consigne = d.transparent ? `${d.description}\n(Sujet isolé sur un fond uni très simple, facile à détourer.)` : d.description;
  const une = (model: string) =>
    requete('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': cle, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: consigne }, ...(ref ? [{ inline_data: { mime_type: ref.mime, data: ref.base64 } }] : [])] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: ratio } },
      }),
      signal,
    }).then(async (r) => {
      const j = (await r.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string }; inline_data?: { data?: string } }[] } }[] };
      const parts = j.candidates?.[0]?.content?.parts ?? [];
      const b = parts.map((p) => p.inlineData?.data ?? p.inline_data?.data).find(Boolean);
      if (!b) throw new Error('Gemini n’a pas renvoyé d’image (demande refusée ou trop vague ?).');
      return Buffer.from(b, 'base64');
    });
  return essayerModeles(MODELES_GEMINI, async (model) => {
    const premiere = await une(model); // la première dit si le modèle existe
    const autres = await Promise.all(Array.from({ length: d.nombre - 1 }, () => une(model)));
    return [premiere, ...autres];
  });
}

/** Recadre au centre en 16:9 puis met en 1920×1080 (taille des miniatures Roblox). */
export function enMiniature(png: Buffer): Buffer {
  const im = nativeImage.createFromBuffer(png);
  if (im.isEmpty()) return png;
  const { width: w, height: h } = im.getSize();
  let cw = w;
  let ch = Math.round((w * 9) / 16);
  if (ch > h) {
    ch = h;
    cw = Math.round((h * 16) / 9);
  }
  return im
    .crop({ x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), width: cw, height: ch })
    .resize({ width: 1920, height: 1080, quality: 'best' })
    .toPNG();
}

/** Le fond est transparent : au moins 3 coins sur 4 le sont (un sujet peut toucher un coin). */
export function fondTransparent(png: Buffer): boolean {
  try {
    const im = nativeImage.createFromBuffer(png);
    const { width: w, height: h } = im.getSize();
    const bgra = im.toBitmap();
    if (!w || !h || bgra.length < w * h * 4) return true;
    const coins = [0, w - 1, (h - 1) * w, h * w - 1];
    return coins.filter((i) => bgra[i * 4 + 3] < 250).length >= 3;
  } catch {
    return true;
  }
}

export async function genererImage(
  cles: ClesGeneration,
  d: DemandeImage,
  signal?: AbortSignal,
  progression: (texte: string) => void = () => {},
): Promise<Resultat> {
  if (!d.description.trim()) throw new Error('Décris l’image à créer.');
  d.nombre = Math.min(4, Math.max(1, Math.round(d.nombre || 1)));
  const service = d.service ?? serviceImageParDefaut(cles, { transparent: d.transparent, reference: !!d.reference });
  const cle = cles[service];
  if (!cle)
    throw new Error(
      service === 'chatgpt'
        ? 'ChatGPT (abonnement) n’est pas activé dans Réglages → Services.'
        : `${service === 'openai' ? 'OpenAI Images' : 'Google Gemini'} n’est pas activé dans Réglages → Services.`,
    );
  if (service === 'openai' && d.reference) throw new Error('Image de départ : possible avec Gemini ou ChatGPT, pas avec OpenAI (clé API).');
  if (service === 'chatgpt' && d.reference) lireImageLocale(d.reference, d.projet); // format, présence, taille
  // Le prompt est amélioré ici, avant les 3 services (ChatGPT est lent et use le quota : viser juste dès le 1er essai).
  progression('Lupo améliore le prompt…');
  const envoye = await ameliorerPrompt(
    d.description.trim(),
    {
      genre: d.reference ? 'retouche' : 'image',
      projet: d.prompt?.projet ?? d.projet,
      usage: d.format === 'miniature' && d.prompt?.usage !== 'maquette' ? 'miniature' : d.prompt?.usage,
      forme: d.prompt?.forme,
      format: d.format,
      transparent: d.transparent,
    },
    { brut: d.prompt?.brut, signal },
  );
  d = { ...d, description: envoye.prompt };
  progression(`${NOMS_SERVICES_IMAGE[service]} dessine l’image…`);
  // Mode test : LOGICIEL_TEST_IMAGE_FAUSSE=<chemin d'un PNG> → ChatGPT rend ce PNG sans appeler Codex (quota gardé ;
  // l'amélioration du prompt et la réponse à l'agent restent les vraies).
  const fausse = process.env.LOGICIEL_CAPTURE && service === 'chatgpt' ? process.env.LOGICIEL_TEST_IMAGE_FAUSSE : undefined;
  const octets = fausse
    ? Array.from({ length: d.nombre }, () => fs.readFileSync(fausse))
    : service === 'openai'
      ? await imagesOpenAI(cle, d, signal)
      : service === 'gemini'
        ? await imagesGemini(cle, d, signal)
        : await imagesCodex(
            {
              description: d.description,
              format: d.format,
              maquette: d.prompt?.usage === 'maquette',
              transparent: d.transparent,
              nombre: d.nombre,
              reference: d.reference && path.resolve(d.projet, d.reference),
            },
            signal,
            progression,
          );
  if (!octets.length) throw new Error('Aucune image reçue.');
  const base = nomFichier(d.nom, 'image');
  const fichiers: string[] = [];
  const images: ImageVue[] = [];
  let detourees = 0;
  let echecDetourage = '';
  for (const o of octets) {
    // Gemini renvoie souvent du JPEG : on enregistre toujours en PNG.
    let png = o;
    if (o[0] !== 0x89) {
      const im = nativeImage.createFromBuffer(o);
      if (!im.isEmpty()) png = im.toPNG();
    }
    // Fond demandé transparent mais rendu opaque (Gemini toujours, ChatGPT parfois) : Lupo le retire lui-même.
    if (d.transparent && !fondTransparent(png)) {
      if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
      try {
        png = await retirerFondPng(png, progression);
        detourees++;
      } catch (e) {
        echecDetourage = (e as Error).message;
      }
    }
    if (d.format === 'miniature') png = enMiniature(png);
    const f = cheminLibre(path.join(d.projet, 'Images'), base, '.png');
    fs.writeFileSync(f, png);
    fichiers.push(f);
    const v = apercuPourAgent(png);
    if (v) images.push(v);
  }
  const transparence = echecDetourage
    ? `\n${NOMS_SERVICES_IMAGE[service]} a rendu un fond opaque et le détourage automatique a raté (${echecDetourage}) : le fond est resté. L’utilisateur peut le retirer dans l’éditeur d’images.`
    : detourees
      ? `\n${NOMS_SERVICES_IMAGE[service]} avait rendu un fond opaque : Lupo l’a retiré automatiquement (détourage IA). Vérifie les bords sur l’aperçu.`
      : '';
  return {
    fichiers,
    images,
    prompt: envoye,
    texte: `${fichiers.length > 1 ? `${fichiers.length} images créées` : 'Image créée'} (${NOMS_SERVICES_IMAGE[service]}) :\n${fichiers.join('\n')}${fichiers.length > 1 ? '\nFais choisir l’utilisateur avec proposer_assets (option image = chemin).' : ''}${transparence}${fausse ? '\n(Mode test de Lupo : image factice, ne la refais pas.)' : ''}${lignePromptEnvoye(envoye)}`,
  };
}
