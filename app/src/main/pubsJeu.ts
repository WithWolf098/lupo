// Pubs sponsorisées et miniatures d'un jeu publié : API Analytics (chiffres) + API Ads (images, statut, campagnes).
// Cache dans `<projet>/.logiciel/pubs.json`. Sans Electron : testable avec Node (la clé est passée en paramètre).
import * as path from 'node:path';
import { IMPRESSIONS_MIN, tauxClic, type CampagneStat, type MiniatureStat, type PubStat, type PubsJeu } from '../shared/pubs';
import { ecrireJson, lireJson } from './fichiersJson';
import { requeteMetrique } from './statsJeu';

const JOURS_PUBS = 28;
const JOURS_MINIATURES = 30;
const ADS = 'https://apis.roblox.com/ads-management/v1/';

const fichierPubs = (projet: string) => path.join(projet, '.logiciel', 'pubs.json');
export const lirePubsCache = (projet: string) => lireJson<PubsJeu | null>(fichierPubs(projet), null);
export const ecrirePubsCache = (projet: string, p: PubsJeu) => ecrireJson(fichierPubs(projet), p);

const periode = (jours: number) => {
  const fin = Date.now();
  return { startTime: new Date(fin - jours * 86_400_000).toISOString(), endTime: new Date(fin).toISOString() };
};

/** Total par valeur d'une dimension (une seule période). Refus de Roblox → map vide (le chiffre manque simplement). */
async function parDimension(cle: string, univers: string, metric: string, dimension: string, jours: number, strict = false): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  try {
    const v = await requeteMetrique(cle, univers, { metric, granularity: 'None', breakdown: [dimension], limit: 100, ...periode(jours) });
    for (const x of v) {
      const id = x.breakdowns?.find((b) => b.dimension === dimension)?.value;
      if (!id) continue;
      m.set(id, (x.dataPoints ?? []).reduce((a, p) => a + (Number(p.value) || 0), 0));
    }
  } catch (e) {
    if (strict) throw e;
  }
  return m;
}

async function getAds(cle: string, chemin: string): Promise<{ statut: number; json: Record<string, unknown> }> {
  try {
    const r = await fetch(ADS + chemin, { headers: { 'x-api-key': cle }, signal: AbortSignal.timeout(20_000) });
    let json: Record<string, unknown> = {};
    try {
      json = (await r.json()) as Record<string, unknown>;
    } catch {
      /* corps vide */
    }
    return { statut: r.status, json };
  } catch {
    return { statut: 0, json: {} };
  }
}

interface Campagne {
  id: string;
  name?: string;
  status?: string;
}
interface Pub {
  id: string;
  creativeAssetId?: string;
  status?: string;
}

/** Toutes les pages d'une liste de l'API Ads. null = refus (clé sans `ad.campaign:read`). */
async function listeAds<T>(cle: string, chemin: string, champ: string): Promise<T[] | null> {
  const tout: T[] = [];
  let jeton = '';
  for (let i = 0; i < 20; i++) {
    const sep = chemin.includes('?') ? '&' : '?';
    const r = await getAds(cle, `${chemin}${sep}maxPageSize=100${jeton ? `&pageToken=${encodeURIComponent(jeton)}` : ''}`);
    if (r.statut < 200 || r.statut >= 300) return i === 0 ? null : tout;
    tout.push(...((r.json[champ] as T[] | undefined) ?? []));
    jeton = typeof r.json.nextPageToken === 'string' ? r.json.nextPageToken : '';
    if (!jeton) break;
  }
  return tout;
}

/** Adresses d'images des assets (API publique des miniatures), par lots de 50. */
export async function images(ids: string[], taille: string): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const propres = [...new Set(ids.filter((id) => /^\d+$/.test(id)))];
  for (let i = 0; i < propres.length; i += 50) {
    try {
      const r = await fetch(
        `https://thumbnails.roblox.com/v1/assets?assetIds=${propres.slice(i, i + 50).join(',')}&returnPolicy=PlaceHolder&size=${taille}&format=Png&isCircular=false`,
        { signal: AbortSignal.timeout(15_000) },
      );
      if (!r.ok) continue;
      const c = (await r.json()) as { data?: { targetId?: number; state?: string; imageUrl?: string }[] };
      for (const d of c.data ?? []) if (d.targetId != null && d.imageUrl && d.state === 'Completed') m.set(String(d.targetId), d.imageUrl);
    } catch {
      /* réseau coupé : pas d'image */
    }
  }
  return m;
}

/** Relève les pubs (28 j) et les miniatures (30 j). Lance `ErreurStats` si Roblox refuse la clé. */
export async function releverPubs(cle: string, universeId: string): Promise<PubsJeu> {
  // 1re requête stricte : un refus de permission remonte (message dans l'onglet).
  const impressions = await parDimension(cle, universeId, 'SponsoredAdsImpressions', 'AdId', JOURS_PUBS, true);
  const [clics, depenseAd, depenseCamp, impMin, partiesMin, tauxMin] = await Promise.all([
    parDimension(cle, universeId, 'SponsoredAdsClicks', 'AdId', JOURS_PUBS),
    parDimension(cle, universeId, 'SponsoredAdsSpendUsd', 'AdId', JOURS_PUBS),
    parDimension(cle, universeId, 'SponsoredAdsSpendUsd', 'CampaignId', JOURS_PUBS),
    parDimension(cle, universeId, 'ThumbnailImpressions', 'ThumbnailAsset', JOURS_MINIATURES),
    parDimension(cle, universeId, 'ThumbnailQualifiedPlays', 'ThumbnailAsset', JOURS_MINIATURES),
    parDimension(cle, universeId, 'ThumbnailQualifiedPTR', 'ThumbnailAsset', JOURS_MINIATURES),
  ]);

  let gagnante: string | undefined;
  try {
    const v = await requeteMetrique(cle, universeId, { metric: 'ThumbnailWinningSegments', granularity: 'None', breakdown: ['ThumbnailAsset'], ...periode(JOURS_MINIATURES) });
    gagnante = v.find((x) => x.breakdowns?.length)?.breakdowns?.find((b) => b.dimension === 'ThumbnailAsset')?.value;
  } catch {
    /* pas de gagnante */
  }

  // Détails des pubs (image, statut, campagne) : optionnels, refus = sansDetailsPubs.
  const campagnes = await listeAds<Campagne>(cle, `campaigns?targetUniverseIds=${universeId}`, 'campaigns');
  const detailPub = new Map<string, Pub & { campagne?: string }>();
  if (campagnes) {
    for (const c of campagnes) {
      const ads = (await listeAds<Pub>(cle, `campaigns/${encodeURIComponent(c.id)}/ads`, 'ads')) ?? [];
      for (const a of ads) detailPub.set(a.id, { ...a, campagne: c.name });
    }
  }

  const ids = new Set([...impressions.keys(), ...clics.keys()]);
  const pubs: PubStat[] = [...ids].map((id) => {
    const d = detailPub.get(id);
    return {
      id,
      impressions: impressions.get(id) ?? 0,
      clics: clics.get(id) ?? 0,
      depense: depenseAd.get(id),
      imageId: d?.creativeAssetId,
      statut: d?.status,
      campagne: d?.campagne,
    };
  });
  pubs.sort((a, b) => b.impressions - a.impressions);

  const nomsCamp = new Map((campagnes ?? []).map((c) => [c.id, c]));
  const listeCamp: CampagneStat[] = [...depenseCamp].map(([id, depense]) => ({ id, depense, nom: nomsCamp.get(id)?.name, statut: nomsCamp.get(id)?.status }));
  listeCamp.sort((a, b) => b.depense - a.depense);

  const idsMin = new Set([...impMin.keys(), ...partiesMin.keys()]);
  const miniatures: MiniatureStat[] = [...idsMin].map((id) => ({
    id,
    impressions: impMin.get(id) ?? 0,
    parties: partiesMin.get(id) ?? 0,
    taux: tauxMin.get(id),
  }));
  miniatures.sort((a, b) => b.impressions - a.impressions || b.parties - a.parties);

  const [imgPubs, imgMin] = await Promise.all([images(pubs.map((p) => p.imageId ?? ''), '420x420'), images(miniatures.map((m) => m.id), '768x432')]);
  for (const p of pubs) if (p.imageId) p.image = imgPubs.get(p.imageId);
  for (const m of miniatures) m.image = imgMin.get(m.id);

  return {
    universeId,
    date: new Date().toISOString(),
    joursPubs: JOURS_PUBS,
    joursMiniatures: JOURS_MINIATURES,
    pubs,
    campagnes: listeCamp,
    miniatures,
    gagnante,
    sansDetailsPubs: !campagnes,
  };
}

const MAX_LIGNES = 25;
const pct = (x: number) => `${(x * 100).toFixed(2).replace('.', ',')} %`;
const dollars = (x: number) => `${x.toFixed(2).replace('.', ',')} $`;

/** Relevé en texte court pour un agent : miniatures de l'accueil, pubs, campagnes. */
export function textePubs(p: PubsJeu): string {
  const l = [`Relevé du ${p.date.slice(0, 16).replace('T', ' ')} (UTC).`];
  l.push(`\nMiniatures, ${p.joursMiniatures} derniers jours, page d'accueil de Roblox seulement (taux qualifié = parties qualifiées / vues, donné par Roblox) :`);
  if (!p.miniatures.length) l.push('aucune vue relevée (miniature par défaut, jeu peu montré, ou chiffre non donné par Roblox).');
  for (const m of p.miniatures.slice(0, MAX_LIGNES))
    l.push(
      `- image ${m.id} : ${m.impressions} vues, ${m.parties} parties qualifiées, taux ${m.taux === undefined ? 'inconnu' : pct(m.taux)}${m.id === p.gagnante ? ', mise en avant par Roblox' : ''}${m.impressions < IMPRESSIONS_MIN ? ' (peu de vues : ne prouve rien)' : ''}`,
    );
  l.push(`\nPubs sponsorisées, ${p.joursPubs} derniers jours :`);
  if (!p.pubs.length) l.push('aucune.');
  for (const x of p.pubs.slice(0, MAX_LIGNES)) {
    const taux = tauxClic(x);
    l.push(
      `- ${x.imageId ? `image ${x.imageId}` : `pub ${x.id} (image inconnue)`}${x.campagne ? `, campagne « ${x.campagne} »` : ''}${x.statut ? `, ${x.statut}` : ''} : ${x.impressions} vues, ${x.clics} clics, taux de clic ${taux === null ? 'inconnu' : pct(taux)}${x.depense === undefined ? '' : `, ${dollars(x.depense)}`}${x.impressions < IMPRESSIONS_MIN ? ' (peu de vues : ne prouve rien)' : ''}`,
    );
  }
  const reste = Math.max(0, p.miniatures.length - MAX_LIGNES) + Math.max(0, p.pubs.length - MAX_LIGNES);
  if (reste) l.push(`… ${reste} lignes de plus, les moins vues.`);
  if (p.campagnes.length) l.push(`\nCampagnes : ${p.campagnes.slice(0, MAX_LIGNES).map((c) => `« ${c.nom ?? c.id} » ${dollars(c.depense)}${c.statut ? ` (${c.statut})` : ''}`).join(' ; ')}.`);
  if (p.sansDetailsPubs) l.push("Images et noms des pubs indisponibles : la clé Roblox n'a pas la permission ad.campaign:read.");
  l.push("\nPas dans ce relevé : l'icône (Roblox ne donne aucun chiffre), les parties, la durée et les gains par campagne (à lire dans Ads Manager).");
  return l.join('\n');
}
