// Erreurs de scripts des vrais joueurs (Error Report de Roblox), lues avec la clé du compte (scope `universe.analytics:read`).
// 1) Analytics Query : métrique `ErrorCount` par `MessageHash` = nombre de fois par erreur ;
// 2) `universe-performance-raqi` log-details = message, trace, client / serveur, plateforme, première version.
// Cache dans `<projet>/.logiciel/erreurs.json`. Sans Electron : testable avec Node (la clé est passée en paramètre).
import * as path from 'node:path';
import type { ErreurJoueurs, ErreursJeu, RetraitErreur } from '../shared/stats';
import { JOUR_MS, jourDe } from '../shared/stats';
import { ecrireJson, lireJson } from './fichiersJson';
import { ErreurStats, MESSAGE_PERMISSION, requeteMetrique } from './statsJeu';

const DETAILS = 'https://apis.roblox.com/universe-performance-raqi/v1/events/logging/universe/';
/** Jours lus (Roblox garde 28 jours). */
export const JOURS_ERREURS = 7;
/** Erreurs détaillées au plus (les plus fréquentes). */
const MAX_ERREURS = 30;
/** Un relevé de moins de 30 min est réutilisé. */
export const FRAICHEUR_ERREURS_MS = 30 * 60_000;

const fichier = (projet: string) => path.join(projet, '.logiciel', 'erreurs.json');

export function lireErreursCache(projet: string): ErreursJeu | null {
  return lireJson<ErreursJeu | null>(fichier(projet), null);
}

export function ecrireErreursCache(projet: string, e: ErreursJeu): void {
  ecrireJson(fichier(projet), e);
}

// Erreurs retirées de la liste : fichier à part, pour qu'un relevé en cours n'écrase pas un retrait.
type Retraits = Record<string, RetraitErreur>;
const fichierRetraits = (projet: string) => path.join(projet, '.logiciel', 'erreurs-retirees.json');

export function lireRetraits(projet: string): Retraits {
  return lireJson<Retraits>(fichierRetraits(projet), {});
}

/** Retire des erreurs de la liste (`retrait` = null : les y remet). */
export function noterRetraits(projet: string, ids: string[], retrait: RetraitErreur | null): void {
  const r = lireRetraits(projet);
  for (const id of ids) {
    if (retrait) r[id] = retrait;
    else delete r[id];
  }
  ecrireJson(fichierRetraits(projet), r);
}

/** Le jeu vient d'être publié : les corrections en attente sont en ligne. */
export function noterPublication(projet: string): void {
  const r = lireRetraits(projet);
  const attente = Object.values(r).filter((x) => x.raison === 'corrigee' && !x.publieeLe && !x.revenueLe);
  if (!attente.length) return;
  for (const x of attente) x.publieeLe = new Date().toISOString();
  ecrireJson(fichierRetraits(projet), r);
}

/** Sans publication notée, une erreur « corrigée » encore vue après ce délai revient dans la liste. */
const DELAI_SANS_PUBLICATION = 7;

/**
 * Premier jour (UTC) où une erreur corrigée ne devrait plus arriver : au moins 12 h après la publication
 * (temps que les anciens serveurs ferment), sinon 7 jours après le retrait.
 */
export function jourVerification(r: RetraitErreur): string {
  const ms = r.publieeLe ? Date.parse(r.publieeLe) + JOUR_MS / 2 : Date.parse(r.date) + DELAI_SANS_PUBLICATION * JOUR_MS;
  return jourDe(ms + JOUR_MS - 1);
}

/** Erreurs corrigées encore vues chez les joueurs après la correction (ids) : elles doivent revenir dans la liste. */
export async function erreursRevenues(cle: string, univers: string, retraits: Retraits, vues: ErreurJoueurs[]): Promise<string[]> {
  const aujourdhui = jourDe(Date.now());
  const parJour = new Map<string, string[]>();
  for (const { id } of vues) {
    const r = retraits[id];
    if (r?.raison !== 'corrigee' || r.revenueLe) continue;
    const jour = jourVerification(r);
    if (jour <= aujourdhui) parJour.set(jour, [...(parJour.get(jour) ?? []), id]);
  }
  const plusVieux = jourDe(Date.now() - (JOURS_ERREURS - 1) * JOUR_MS);
  const revenues: string[] = [];
  for (const [jour, ids] of parJour) {
    const valeurs = await requeteMetrique(cle, univers, {
      metric: 'ErrorCount',
      granularity: 'None',
      breakdown: ['MessageHash'],
      limit: 100,
      startTime: `${jour < plusVieux ? plusVieux : jour}T00:00:00Z`,
      endTime: `${jourDe(Date.now() + JOUR_MS)}T00:00:00Z`,
    });
    for (const v of valeurs) {
      const id = v.breakdowns?.find((b) => b.dimension === 'MessageHash')?.value;
      if (id && ids.includes(id) && (v.dataPoints ?? []).some((p) => p.value > 0)) revenues.push(id);
    }
  }
  return revenues;
}

interface DetailApi {
  id?: string;
  logSeverity?: string;
  logSource?: string;
  os?: string;
  platform?: string;
  message?: string;
  stacktrace?: string;
  firstSeenUtc?: string | null;
  firstSeenPlaceVersion?: number | null;
}

/** Détails de quelques erreurs (paramètre `messageHashIds` répété). `placeId` = la réponse donne aussi la première version de cette place. */
async function details(cle: string, univers: string, ids: string[], periode: { startTime: string; endTime: string }, placeId?: string): Promise<DetailApi[]> {
  const tous: DetailApi[] = [];
  for (let i = 0; i < ids.length; i += 25) {
    const q = new URLSearchParams();
    for (const id of ids.slice(i, i + 25)) q.append('messageHashIds', id);
    q.set('startTime', periode.startTime);
    q.set('endTime', periode.endTime);
    if (placeId) q.set('placeId', placeId);
    let r: Response;
    try {
      r = await fetch(`${DETAILS}${univers}/log-details?${q}`, { headers: { 'x-api-key': cle }, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ErreurStats('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
    }
    if (r.status === 401 || r.status === 403) throw new ErreurStats(MESSAGE_PERMISSION, true);
    const json = (await r.json().catch(() => ({}))) as { values?: DetailApi[]; message?: string; error?: { message?: string } };
    if (!r.ok) throw new ErreurStats(String(json.error?.message ?? json.message ?? `code ${r.status}`).slice(0, 200));
    tous.push(...(json.values ?? []));
  }
  return tous;
}

/** Relève les erreurs des 7 derniers jours. `ancien` = relevé d'avant (repère les erreurs nouvelles). */
export async function releverErreurs(cle: string, jeu: { universeId: string; placeId?: string }, ancien: ErreursJeu | null): Promise<ErreursJeu> {
  const u = jeu.universeId;
  const demain = jourDe(Date.now() + JOUR_MS);
  const periode = { startTime: `${jourDe(Date.now() - (JOURS_ERREURS - 1) * JOUR_MS)}T00:00:00Z`, endTime: `${demain}T00:00:00Z` };

  const valeurs = await requeteMetrique(cle, u, { metric: 'ErrorCount', granularity: 'None', breakdown: ['MessageHash'], limit: 100, ...periode });
  const comptes = valeurs
    .map((v) => ({
      id: v.breakdowns?.find((b) => b.dimension === 'MessageHash')?.value ?? '',
      fois: (v.dataPoints ?? []).reduce((a, p) => a + (Number.isFinite(p.value) ? p.value : 0), 0),
    }))
    .filter((c) => c.id && c.fois > 0)
    .sort((a, b) => b.fois - a.fois)
    .slice(0, MAX_ERREURS);

  const ids = comptes.map((c) => c.id);
  const infos = new Map<string, DetailApi>();
  if (ids.length) {
    for (const d of await details(cle, u, ids, periode)) if (d.id) infos.set(d.id, d);
    // Première version de la place de départ (seulement pour les erreurs vues dans cette place).
    if (jeu.placeId)
      try {
        for (const d of await details(cle, u, ids, periode, jeu.placeId)) {
          const x = d.id ? infos.get(d.id) : undefined;
          if (x && d.firstSeenPlaceVersion != null) x.firstSeenPlaceVersion = d.firstSeenPlaceVersion;
        }
      } catch {
        /* détail en plus : sans lui, la liste reste utile */
      }
  }

  const maintenant = new Date().toISOString();
  const memeJeu = ancien?.universeId === u;
  const vues: Record<string, string> = memeJeu ? { ...ancien!.vues } : {};
  const erreurs: ErreurJoueurs[] = comptes.map((c) => {
    const d = infos.get(c.id);
    const nouvelle = memeJeu && !vues[c.id];
    vues[c.id] ??= maintenant;
    return {
      id: c.id,
      fois: Math.round(c.fois),
      message: (d?.message ?? '').trim() || '(message non fourni par Roblox)',
      ...(d?.stacktrace ? { trace: d.stacktrace.trim() } : {}),
      ...(d?.logSource ? { source: d.logSource } : {}),
      ...(d?.platform ? { plateforme: d.platform } : {}),
      ...(d?.os ? { os: d.os } : {}),
      ...(d?.logSeverity ? { gravite: d.logSeverity } : {}),
      ...(d?.firstSeenUtc ? { premiereVue: d.firstSeenUtc } : {}),
      ...(d?.firstSeenPlaceVersion != null ? { premiereVersion: d.firstSeenPlaceVersion } : {}),
      ...(nouvelle ? { nouvelle } : {}),
    };
  });
  // On garde les 500 erreurs vues le plus récemment.
  const gardees = Object.entries(vues)
    .sort((a, b) => (a[1] < b[1] ? 1 : -1))
    .slice(0, 500);
  return { date: maintenant, universeId: u, jours: JOURS_ERREURS, erreurs, vues: Object.fromEntries(gardees) };
}
