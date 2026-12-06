// Outils de génération donnés aux agents : modèles 3D (Meshy), sons / musiques / voix (ElevenLabs), images (OpenAI, Gemini).
// Les fichiers sont écrits dans le projet ; les clés viennent des variables d'environnement des agents (services actifs).
import { nativeImage, net } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { sansAccents } from '../shared/texte';

export interface ClesGeneration {
  meshy?: string;
  elevenlabs?: string;
  openai?: string;
  gemini?: string;
}

export const clesDepuisEnv = (env: Record<string, string | undefined>): ClesGeneration => ({
  meshy: env.MESHY_API_KEY || undefined,
  elevenlabs: env.ELEVENLABS_API_KEY || undefined,
  openai: env.OPENAI_API_KEY || undefined,
  gemini: env.GEMINI_API_KEY || undefined,
});

/** Une image renvoyée à l'agent pour qu'il la voie (réduite). */
export interface ImageVue {
  data: string; // base64
  mimeType: string;
}

export interface Resultat {
  fichiers: string[];
  texte: string;
  images: ImageVue[];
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
    const r = await requete('Meshy', `${MESHY}/v2/text-to-3d`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ mode: 'preview', prompt: d.description!.trim().slice(0, 800), should_remesh: true, target_polycount: polygones }),
      signal,
    });
    const idApercu = ((await r.json()) as { result: string }).result;
    tache = await suivreMeshy(cle, `${MESHY}/v2/text-to-3d/${idApercu}`, signal, (p) => progression(`Meshy (forme) : ${p} %`));
    if (d.textures) {
      const r2 = await requete('Meshy', `${MESHY}/v2/text-to-3d`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ mode: 'refine', preview_task_id: idApercu, texture_prompt: d.description!.trim().slice(0, 800) }),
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
    texte: `Modèle 3D créé : ${glb}${fichiers[1] ? `\nMiniature : ${fichiers[1]}` : ''}\nMontre-le à l'utilisateur avec l'outil montrer_modele.`,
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
}

const ELEVEN = 'https://api.elevenlabs.io/v1';
/** Voix par défaut (voix « premade » d'ElevenLabs, disponible sur tous les comptes). */
const VOIX_DEFAUT = 'JBFqnCBsd6RMkjVDRZzb';

export async function genererSon(cle: string, d: DemandeSon, signal?: AbortSignal): Promise<Resultat> {
  const texte = d.description.trim();
  if (!texte) throw new Error('Décris le son (ou, pour une voix, le texte à dire).');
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
    texte: `${d.type === 'musique' ? 'Musique' : d.type === 'voix' ? 'Voix' : 'Effet sonore'} créé : ${mp3}`,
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
  service?: 'openai' | 'gemini';
  reference?: string; // image de départ (chemin local), Gemini seulement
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
        prompt:
          rogne
            ? `${d.description}\n\n(Wide 16:9 thumbnail composition: the top and bottom 10% of the image will be cropped, keep every subject and all text well inside the central band.)`
            : d.description,
        n: d.nombre,
        size, output_format: 'png', ...(d.transparent ? { background: 'transparent' } : {}) }),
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

export async function genererImage(cles: ClesGeneration, d: DemandeImage, signal?: AbortSignal): Promise<Resultat> {
  if (!d.description.trim()) throw new Error('Décris l’image à créer.');
  d.nombre = Math.min(4, Math.max(1, Math.round(d.nombre || 1)));
  let service = d.service;
  if (!service) service = d.reference ? (cles.gemini ? 'gemini' : 'openai') : d.transparent && cles.openai ? 'openai' : cles.gemini ? 'gemini' : 'openai';
  const cle = cles[service];
  if (!cle) throw new Error(`${service === 'openai' ? 'OpenAI Images' : 'Google Gemini'} n’est pas activé dans Réglages → Services.`);
  if (service === 'openai' && d.reference) throw new Error('Image de départ : possible seulement avec Gemini.');
  const octets = service === 'openai' ? await imagesOpenAI(cle, d, signal) : await imagesGemini(cle, d, signal);
  if (!octets.length) throw new Error('Aucune image reçue.');
  const base = nomFichier(d.nom, 'image');
  const fichiers: string[] = [];
  const images: ImageVue[] = [];
  for (const o of octets) {
    // Gemini renvoie souvent du JPEG : on enregistre toujours en PNG.
    let png = o;
    if (o[0] !== 0x89) {
      const im = nativeImage.createFromBuffer(o);
      if (!im.isEmpty()) png = im.toPNG();
    }
    if (d.format === 'miniature') png = enMiniature(png);
    const f = cheminLibre(path.join(d.projet, 'Images'), base, '.png');
    fs.writeFileSync(f, png);
    fichiers.push(f);
    const v = apercuPourAgent(png);
    if (v) images.push(v);
  }
  const transparence = d.transparent && service === 'gemini' ? '\nGemini ne fait pas de fond transparent : le sujet est sur un fond uni.' : '';
  return {
    fichiers,
    images,
    texte: `${fichiers.length > 1 ? `${fichiers.length} images créées` : 'Image créée'} (${service === 'openai' ? 'OpenAI' : 'Gemini'}) :\n${fichiers.join('\n')}${fichiers.length > 1 ? '\nFais choisir l’utilisateur avec proposer_assets (option image = chemin).' : ''}${transparence}`,
  };
}
