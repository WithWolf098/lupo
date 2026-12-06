// Roblox Open Cloud : envoi d'un modèle FBX ou d'une animation (.rbxm) sur le compte de l'utilisateur (clé API créée sur create.roblox.com).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EtatModeration } from '../shared/api';
import { pause } from './outils';

const API = 'https://apis.roblox.com';
const ATTENTE_MAX = 90_000; // Roblox traite le modèle après l'envoi

export interface CleRoblox {
  userId: string; // compte qui a créé la clé
  groupId?: string; // clé créée dans un groupe (si Roblox le dit)
  envoiPossible: boolean; // permission « asset » en écriture
}

async function lireJson(rep: Response): Promise<Record<string, unknown>> {
  try {
    return (await rep.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function messageRoblox(rep: Response, corps: Record<string, unknown>): string {
  const detail = String(corps.message ?? corps.errors ?? '').slice(0, 300);
  if (rep.status === 401) return 'Clé Roblox refusée. Vérifie qu’elle est complète et active (Réglages → Roblox Open Cloud).';
  if (rep.status === 403)
    return `Roblox refuse l’envoi : la clé n’a pas la permission « Assets » en écriture, ou ton adresse IP n’est pas autorisée sur la clé.${detail ? ` (${detail})` : ''}`;
  if (rep.status === 429) return 'Trop d’envois d’affilée : Roblox demande d’attendre un peu. Réessaie dans une minute.';
  return `Roblox a répondu « ${detail || `code ${rep.status}`} ».`;
}

/** Qui possède la clé et ce qu'elle peut faire (point d'accès « introspect » de Roblox). */
export async function examinerCleRoblox(cle: string): Promise<CleRoblox> {
  let rep: Response;
  try {
    rep = await fetch(`${API}/api-keys/v1/introspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: cle }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  const corps = await lireJson(rep);
  if (!rep.ok)
    throw new Error(rep.status === 400 || rep.status === 401 ? 'Clé refusée par Roblox. Vérifie qu’elle est complète et active.' : messageRoblox(rep, corps));
  if (corps.enabled === false || corps.expired === true) throw new Error('Cette clé Roblox est désactivée ou expirée.');
  const userId = corps.authorizedUserId != null ? String(corps.authorizedUserId) : '';
  const groupId = corps.authorizedGroupId != null ? String(corps.authorizedGroupId) : corps.groupId != null ? String(corps.groupId) : undefined;
  if (!userId && !groupId) throw new Error('Roblox n’a pas indiqué à quel compte appartient la clé.');
  const scopes = JSON.stringify(corps.scopes ?? []).toLowerCase();
  return { userId, groupId, envoiPossible: scopes.includes('asset') && scopes.includes('write') };
}

/** Nom public d'un groupe Roblox (undefined s'il n'existe pas ou si Roblox ne répond pas). */
export async function nomGroupeRoblox(groupId: string): Promise<string | undefined> {
  try {
    const r = await fetch(`https://groups.roblox.com/v1/groups/${encodeURIComponent(groupId)}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return;
    const c = await lireJson(r);
    return typeof c.name === 'string' ? c.name : undefined;
  } catch {
    return;
  }
}

/**
 * Image publique d'un asset Roblox (aperçu des écrans) : miniature 420×420 de l'API publique des miniatures.
 * Seul l'id de l'asset est envoyé. null = pas d'image (asset inconnu, modéré, réseau coupé).
 */
export async function miniatureAssetRoblox(id: string): Promise<Buffer | null> {
  if (!/^\d+$/.test(id)) return null;
  try {
    for (let essai = 0; essai < 3; essai++) {
      const r = await fetch(`https://thumbnails.roblox.com/v1/assets?assetIds=${id}&returnPolicy=PlaceHolder&size=420x420&format=Png&isCircular=false`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return null;
      const c = await lireJson(r);
      const d = Array.isArray(c.data) ? (c.data[0] as { state?: string; imageUrl?: string } | undefined) : undefined;
      if (d?.state === 'Pending') {
        await pause(1500);
        continue;
      }
      if (d?.state !== 'Completed' || !d.imageUrl) return null;
      const img = await fetch(d.imageUrl, { signal: AbortSignal.timeout(15000) });
      return img.ok ? Buffer.from(await img.arrayBuffer()) : null;
    }
  } catch {
    /* réseau coupé */
  }
  return null;
}

/**
 * Un Decal envoyé par Open Cloud a un id qui NE MARCHE PAS dans ImageLabel.Image (vérifié dans Studio) : il faut l'id de
 * l'image qu'il contient. On télécharge le Decal (asset delivery, permission « legacy-asset:manage ») et on lit sa Texture.
 * `lireBinaire` : lecture d'un fichier .rbxm binaire (Lune) quand l'id n'est pas lisible tel quel.
 */
export async function idImageDuDecal(cle: string, decalId: string, lireBinaire: (octets: Buffer) => Promise<string | undefined>): Promise<string> {
  let derniere = '';
  for (let essai = 0; essai < 8; essai++) {
    if (essai) await pause(4000); // le Decal peut mettre quelques secondes à être prêt
    const rep = await fetch(`${API}/asset-delivery-api/v1/assetId/${encodeURIComponent(decalId)}`, {
      headers: { 'x-api-key': cle },
      signal: AbortSignal.timeout(20000),
    }).catch(() => null);
    if (!rep) {
      derniere = 'pas de réponse de Roblox';
      continue;
    }
    const corps = (await rep.json().catch(() => ({}))) as { location?: string; errors?: { message?: string }[]; message?: string };
    if (!rep.ok || !corps.location) {
      derniere = corps.errors?.[0]?.message ?? corps.message ?? `code ${rep.status}`;
      if (rep.status === 401 || rep.status === 403)
        throw new Error(`la clé Roblox doit avoir la permission « legacy-asset:manage » pour retrouver l'id de l'image (${derniere})`);
      continue;
    }
    const f = await fetch(corps.location, { signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!f?.ok) {
      derniere = 'téléchargement du Decal raté';
      continue;
    }
    const octets = Buffer.from(await f.arrayBuffer());
    const texte = octets.toString('latin1');
    const m = /(?:rbxassetid:\/\/|[?&]id=)(\d{5,})/i.exec(texte);
    if (m && m[1] !== decalId) return m[1];
    const b = await lireBinaire(octets).catch(() => undefined);
    if (b && b !== decalId) return b;
    derniere = 'id de l’image introuvable dans le Decal';
  }
  throw new Error(derniere || 'id de l’image introuvable');
}

/**
 * Envoie un FBX comme « Model » et attend que Roblox l'ait traité. Renvoie l'identifiant de l'asset.
 * `remplacer` : id d'un modèle déjà envoyé → nouvelle version de ce modèle (même id) au lieu d'un nouveau modèle.
 */
export async function envoyerModeleRoblox(
  cle: string,
  fbx: string,
  nom: string,
  etape: (texte: string) => void,
  options: { groupId?: string; remplacer?: string; animation?: boolean; genre?: 'Audio' | 'Decal' | 'Image' } = {},
): Promise<string> {
  const genre = options.genre ?? (options.animation ? 'Animation' : 'Model');
  const quoi = genre === 'Animation' ? 'l’animation' : genre === 'Audio' ? 'le son' : genre === 'Decal' || genre === 'Image' ? 'l’image' : 'le modèle';
  const ext = path.extname(fbx).toLowerCase();
  const mime =
    genre === 'Animation'
      ? 'model/x-rbxm'
      : genre === 'Audio'
        ? ({ '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac' }[ext] ?? 'audio/mpeg')
        : genre === 'Decal' || genre === 'Image'
          ? ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.bmp': 'image/bmp', '.tga': 'image/tga' }[ext] ?? 'image/png')
          : 'model/fbx';
  if (fs.statSync(fbx).size > 20 * 1024 * 1024) throw new Error(`Fichier trop lourd pour Roblox (20 Mo maximum par envoi).`);
  const k = await examinerCleRoblox(cle);
  if (!k.envoiPossible) throw new Error('La clé Roblox n’a pas la permission « Assets » (lecture + écriture). Ajoute-la sur create.roblox.com.');

  etape(options.remplacer ? `Mise à jour de ${quoi} sur Roblox…` : 'Envoi à Roblox…');
  const form = new FormData();
  const creator = options.groupId ? { groupId: options.groupId } : k.userId ? { userId: k.userId } : { groupId: k.groupId! };
  form.append(
    'request',
    JSON.stringify(
      options.remplacer
        ? { assetId: options.remplacer }
        : { assetType: genre, displayName: nom.slice(0, 50), description: 'Envoyé depuis Lupo', creationContext: { creator } },
    ),
  );
  form.append('fileContent', new Blob([fs.readFileSync(fbx)], { type: mime }), path.basename(fbx));
  let rep: Response;
  try {
    rep = options.remplacer
      ? await fetch(`${API}/assets/v1/assets/${encodeURIComponent(options.remplacer)}`, {
          method: 'PATCH',
          headers: { 'x-api-key': cle },
          body: form,
          signal: AbortSignal.timeout(120_000),
        })
      : await fetch(`${API}/assets/v1/assets`, { method: 'POST', headers: { 'x-api-key': cle }, body: form, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new Error('L’envoi à Roblox n’a pas abouti. Vérifie ta connexion internet, puis réessaie.');
  }
  let op = await lireJson(rep);
  if (!rep.ok) {
    if (options.remplacer && (rep.status === 404 || rep.status === 403))
      throw new Error(
        `Impossible de mettre à jour le modèle ${options.remplacer} (supprimé, ou il n’appartient pas au compte de cette clé). Envoie-le comme nouveau modèle.`,
      );
    if (options.groupId && (rep.status === 403 || rep.status === 400))
      throw new Error(
        `Roblox refuse l’envoi pour le groupe ${options.groupId}. La clé doit être créée dans le groupe (create.roblox.com → choisir le groupe → Clés API), avec la permission « Assets » en écriture. ${messageRoblox(rep, op)}`,
      );
    throw new Error(messageRoblox(rep, op));
  }

  etape(`Roblox prépare ${quoi}…`);
  const id = String(
    op.operationId ??
      String(op.path ?? '')
        .split('/')
        .pop() ??
      '',
  );
  const fin = Date.now() + ATTENTE_MAX;
  while (!op.done) {
    if (!id || Date.now() > fin)
      throw new Error(`Roblox met longtemps à traiter ${quoi}. Il apparaîtra sans doute dans tes créations (create.roblox.com) d’ici quelques minutes.`);
    await pause(1500);
    const r = await fetch(`${API}/assets/v1/operations/${encodeURIComponent(id)}`, { headers: { 'x-api-key': cle }, signal: AbortSignal.timeout(15000) }).catch(
      () => null,
    );
    if (!r) continue;
    const c = await lireJson(r);
    if (!r.ok) throw new Error(messageRoblox(r, c));
    op = c;
  }
  const erreur = op.error as { message?: string } | undefined;
  if (erreur) throw new Error(`Roblox a refusé ${quoi} : ${erreur.message ?? 'erreur inconnue'}`);
  const assetId = (op.response as { assetId?: string | number } | undefined)?.assetId ?? options.remplacer;
  if (!assetId) throw new Error(`Roblox n’a pas renvoyé l’identifiant de ${quoi}.`);
  return String(assetId);
}

/**
 * Modération d'un asset publié (`GET assets/v1/assets/{id}?readMask=moderationResult`, permission « Assets » en lecture).
 * `brut` = l'état tel que Roblox le donne (Reviewing / Rejected / Approved), undefined si illisible.
 */
export async function moderationAssetRoblox(cle: string, assetId: string): Promise<{ etat?: EtatModeration; brut?: string }> {
  if (!/^\d+$/.test(assetId)) return {};
  const r = await fetch(`${API}/assets/v1/assets/${assetId}?readMask=moderationResult`, {
    headers: { 'x-api-key': cle },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r?.ok) return {};
  const c = await lireJson(r);
  const brut = String((c.moderationResult as { moderationState?: unknown } | undefined)?.moderationState ?? '');
  if (!brut) return {};
  const etat: EtatModeration | undefined = /reject/i.test(brut)
    ? 'refusee'
    : /approv/i.test(brut)
      ? 'ok'
      : /review|pending/i.test(brut)
        ? 'verification'
        : undefined;
  return { etat, brut };
}

export const MESSAGE_PERMISSION_SERVEURS =
  'Ta clé Roblox n’a pas le droit de redémarrer les serveurs. Sur create.roblox.com → Clés API → ta clé : ajoute « universe » (écriture) et choisis ton jeu, puis enregistre.';

/**
 * Redémarre les serveurs restés sur une ancienne version (Open Cloud `:restartServers`, scope `universe:write`).
 * En douceur : plus aucun joueur n'y est envoyé, ils ferment au plus tard après `minutes`.
 */
export async function redemarrerServeursRoblox(cle: string, universeId: string, minutes = 10): Promise<void> {
  if (!/^\d+$/.test(universeId)) throw new Error('Numéro de jeu invalide.');
  let r: Response;
  try {
    r = await fetch(`https://apis.roblox.com/cloud/v2/universes/${universeId}:restartServers`, {
      method: 'POST',
      headers: { 'x-api-key': cle, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bleedOffServers: true, bleedOffDurationMinutes: Math.min(60, Math.max(1, Math.round(minutes))) }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  if (r.ok) return;
  if (r.status === 401 || r.status === 403) throw new Error(MESSAGE_PERMISSION_SERVEURS);
  if (r.status === 429) throw new Error('Roblox demande d’attendre un peu : réessaie dans une minute.');
  const json = (await r.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
  throw new Error(`Roblox a refusé le redémarrage : ${String(json.message ?? json.error?.message ?? `code ${r.status}`).slice(0, 200)}`);
}
