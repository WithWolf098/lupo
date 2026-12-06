// Changer les miniatures d'un jeu publié depuis Lupo.
// - Page d'accueil : API « Thumbnail Personalization » (expérimentale, scope universe.thumbnail), rotation de 5 au plus.
// - Page du jeu : API Assets sur la place (`previews`, scope asset), liste ordonnée.
// Sans Electron : testable avec Node (la clé est passée en paramètre).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { MiniatureAccueil, MiniaturesJeu } from '../shared/pubs';
import { ROTATION_MAX } from '../shared/pubs';
import { images } from './pubsJeu';
import { envoyerModeleRoblox } from './roblox';

const API = 'https://apis.roblox.com';
const perso = (u: string) => `${API}/thumbnail-personalization-api/v1/universes/${u}`;
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export const MESSAGE_SCOPE_ACCUEIL =
  'Ta clé Roblox ne peut pas gérer les miniatures de la page d’accueil. Sur create.roblox.com → Clés API → ta clé : ajoute « universe.thumbnail » (lecture + écriture) et choisis ton jeu, puis enregistre.';
export const MESSAGE_SCOPE_PAGE =
  'Ta clé Roblox ne peut pas changer les images de la page du jeu. Sur create.roblox.com → Clés API → ta clé : ajoute « asset » (lecture + écriture), puis enregistre.';

async function appel(cle: string, url: string, init: RequestInit = {}): Promise<{ statut: number; json: unknown; texte: string }> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: { 'x-api-key': cle, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  const texte = await r.text();
  let json: unknown = null;
  try {
    json = JSON.parse(texte);
  } catch {
    /* pas du JSON */
  }
  return { statut: r.status, json, texte };
}

function messageDe(r: { statut: number; json: unknown; texte: string }, scope: string): string {
  if (r.statut === 401 || r.statut === 403) return scope;
  const j = (r.json ?? {}) as { message?: string; errors?: { message?: string }[] };
  return String(j.errors?.[0]?.message ?? j.message ?? (r.texte.slice(0, 160) || `code ${r.statut}`));
}

interface ConfigApi {
  id: string;
  thumbnails?: { homepageThumbnailId: string }[];
}
interface MiniatureApi {
  homepageThumbnailId: string;
  assetId: number | string;
  moderationStatus?: string;
}

async function listeAccueil(cle: string, u: string): Promise<MiniatureApi[]> {
  const tout: MiniatureApi[] = [];
  let curseur = '';
  for (let i = 0; i < 10; i++) {
    const r = await appel(cle, `${perso(u)}/thumbnails?limit=50${curseur ? `&nextCursor=${encodeURIComponent(curseur)}` : ''}`);
    if (r.statut !== 200) throw new Error(messageDe(r, MESSAGE_SCOPE_ACCUEIL));
    const j = r.json as { homepageThumbnails?: MiniatureApi[]; nextCursor?: string };
    tout.push(...(j.homepageThumbnails ?? []));
    curseur = j.nextCursor ?? '';
    if (!curseur) break;
  }
  return tout;
}

async function configActive(cle: string, u: string): Promise<ConfigApi | null> {
  const r = await appel(cle, `${perso(u)}/personalization?status=Active&limit=1`);
  if (r.statut !== 200) throw new Error(messageDe(r, MESSAGE_SCOPE_ACCUEIL));
  return (r.json as { personalizedConfigs?: ConfigApi[] }).personalizedConfigs?.[0] ?? null;
}

async function lirePage(cle: string, placeId: string): Promise<string[]> {
  const r = await appel(cle, `${API}/assets/v1/assets/${placeId}?readMask=previews`);
  if (r.statut !== 200) throw new Error(messageDe(r, MESSAGE_SCOPE_PAGE));
  return ((r.json as { previews?: { asset?: string }[] }).previews ?? []).map((p) => String(p.asset ?? '').replace(/^assets\//, '')).filter((x) => /^\d+$/.test(x));
}

const moderation = (s?: string): MiniatureAccueil['moderation'] => (s === 'Rejected' ? 'refusee' : s === 'Approved' ? 'ok' : 'verification');

/** Les deux listes. Une liste refusée n'empêche pas l'autre (`erreurAccueil` / `erreurPage`). */
export async function lireMiniatures(cle: string, universeId: string, placeId?: string): Promise<MiniaturesJeu> {
  const res: MiniaturesJeu = { accueil: [], page: [] };
  await Promise.all([
    (async () => {
      try {
        const [liste, cfg] = await Promise.all([listeAccueil(cle, universeId), configActive(cle, universeId)]);
        const actifs = new Set((cfg?.thumbnails ?? []).map((t) => t.homepageThumbnailId));
        res.accueil = liste.map((m) => ({
          id: m.homepageThumbnailId,
          assetId: String(m.assetId),
          dansRotation: actifs.has(m.homepageThumbnailId),
          moderation: moderation(m.moderationStatus),
        }));
        // Dans la rotation d'abord, en gardant l'ordre de Roblox.
        res.accueil.sort((a, b) => Number(b.dansRotation) - Number(a.dansRotation));
      } catch (e) {
        res.erreurAccueil = (e as Error).message;
      }
    })(),
    (async () => {
      if (!placeId) return void (res.erreurPage = 'Numéro de place inconnu : relie le projet à son jeu (panneau Roblox).');
      try {
        res.page = (await lirePage(cle, placeId)).map((assetId) => ({ assetId }));
      } catch (e) {
        res.erreurPage = (e as Error).message;
      }
    })(),
  ]);
  const img = await images([...res.accueil.map((m) => m.assetId), ...res.page.map((p) => p.assetId)], '768x432');
  for (const m of res.accueil) m.image = img.get(m.assetId);
  for (const p of res.page) p.image = img.get(p.assetId);
  return res;
}

/** Remplace la rotation de la page d'accueil (les stats de la rotation actuelle sont gardées : « update », pas « create »). */
export async function reglerRotation(cle: string, universeId: string, ids: string[]): Promise<void> {
  const propres = [...new Set(ids)].slice(0, ROTATION_MAX);
  if (!propres.length) throw new Error('Garde au moins une miniature dans la rotation.');
  const cfg = await configActive(cle, universeId);
  const r = cfg
    ? await appel(cle, `${perso(universeId)}/personalization/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cfg.id, homepageThumbnailIds: propres }),
      })
    : await appel(cle, `${perso(universeId)}/personalization/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ homepageThumbnailIds: propres }),
      });
  if (r.statut < 200 || r.statut >= 300) throw new Error(messageDe(r, MESSAGE_SCOPE_ACCUEIL));
}

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/**
 * Envoie une image comme miniature de la page d'accueil, attend que Roblox l'ait reçue, puis l'ajoute à la rotation
 * s'il reste de la place. Renvoie `pleine` si la rotation avait déjà 5 miniatures (l'image est envoyée mais hors rotation).
 */
export async function ajouterAccueil(cle: string, universeId: string, fichier: string): Promise<{ pleine: boolean }> {
  const ext = path.extname(fichier).toLowerCase();
  if (!MIME[ext]) throw new Error('Image PNG ou JPG seulement.');
  if (fs.statSync(fichier).size > 20 * 1024 * 1024) throw new Error('Image trop lourde (20 Mo au plus).');
  const form = new FormData();
  form.append('files', new Blob([fs.readFileSync(fichier)], { type: MIME[ext] }), path.basename(fichier));
  const r = await appel(cle, `${perso(universeId)}/thumbnails/uploads`, { method: 'POST', body: form });
  if (r.statut < 200 || r.statut >= 300) throw new Error(messageDe(r, MESSAGE_SCOPE_ACCUEIL));
  const op = Object.values((r.json as { fileToOperationIdDict?: Record<string, string> }).fileToOperationIdDict ?? {})[0];
  if (!op) throw new Error('Roblox n’a pas accepté l’image.');
  // Statut de l'envoi (vérifié le 2026-11-30) : uploadStatus 1 = en cours, 2 = fini ; l'id de la miniature est dans le dictionnaire.
  let neuve: string | undefined;
  for (let i = 0; i < 40; i++) {
    await pause(2000);
    const s = await appel(cle, `${perso(universeId)}/thumbnails/uploads/status?operationIds=${encodeURIComponent(op)}`);
    if (s.statut !== 200) continue;
    const j = s.json as { uploadStatus?: number; uploadThumbnailStatusDict?: Record<string, { homepageThumbnailId?: string }> };
    neuve = j.uploadThumbnailStatusDict?.[op]?.homepageThumbnailId;
    if (j.uploadStatus === 2) break;
  }
  if (!neuve)
    throw new Error('Roblox n’a pas gardé l’image. Utilise une image en 16:9 assez grande (1920×1080 conseillé), puis réessaie.');
  const cfg = await configActive(cle, universeId);
  const actifs = (cfg?.thumbnails ?? []).map((t) => t.homepageThumbnailId);
  if (actifs.length >= ROTATION_MAX) return { pleine: true };
  // Encore en vérification chez Roblox : l'ajout à la rotation peut être refusé, l'image reste alors hors rotation.
  try {
    await reglerRotation(cle, universeId, [...actifs, neuve]);
  } catch {
    /* on la remettra plus tard (« Remettre dans la rotation ») */
  }
  return { pleine: false };
}

/** Supprime une miniature de la page d'accueil (seulement hors rotation). */
export async function supprimerAccueil(cle: string, universeId: string, id: string): Promise<void> {
  const cfg = await configActive(cle, universeId);
  if ((cfg?.thumbnails ?? []).some((t) => t.homepageThumbnailId === id)) throw new Error('Retire d’abord cette miniature de la rotation.');
  const r = await appel(cle, `${perso(universeId)}/thumbnails?homepageThumbnailIds=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.statut < 200 || r.statut >= 300) throw new Error(messageDe(r, MESSAGE_SCOPE_ACCUEIL));
}

/** Remplace la liste ordonnée des images de la page du jeu. */
export async function reglerPage(cle: string, placeId: string, assetIds: string[]): Promise<void> {
  const propres = assetIds.filter((x) => /^\d+$/.test(x));
  if (!propres.length) throw new Error('Garde au moins une image sur la page du jeu.');
  const form = new FormData();
  form.append('request', JSON.stringify({ assetId: placeId, previews: propres.map((id) => ({ asset: `assets/${id}` })) }));
  const r = await appel(cle, `${API}/assets/v1/assets/${placeId}?updateMask=previews`, { method: 'PATCH', body: form });
  if (r.statut < 200 || r.statut >= 300) throw new Error(messageDe(r, MESSAGE_SCOPE_PAGE));
}

/** Envoie une image (asset « Image ») puis l'ajoute à la fin de la page du jeu. */
export async function ajouterPage(cle: string, placeId: string, fichier: string, etape: (t: string) => void = () => {}): Promise<void> {
  const ext = path.extname(fichier).toLowerCase();
  if (!MIME[ext]) throw new Error('Image PNG ou JPG seulement.');
  const id = await envoyerModeleRoblox(cle, fichier, path.basename(fichier, ext), etape, { genre: 'Image' });
  const liste = await lirePage(cle, placeId);
  // L'image vient d'être créée : Roblox peut la refuser quelques secondes (modération). On réessaie un peu.
  let derniere: Error | null = null;
  for (let i = 0; i < 6; i++) {
    try {
      return await reglerPage(cle, placeId, [...liste, id]);
    } catch (e) {
      derniere = e as Error;
      if (derniere.message === MESSAGE_SCOPE_PAGE) throw derniere;
      await pause(5000);
    }
  }
  throw derniere!;
}
