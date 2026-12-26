import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { app } from 'electron';
import type { JaugeUsage, UsageClaude } from '../shared/api';
import { lireDepense } from './depenseClaude';
import { envoyer } from './etat';
import { lireReglagesFichier } from './reglages';

/**
 * Usage de l'abonnement Claude (les jauges de « /usage » : 5 heures et semaine).
 * Lecture seule : on demande à Anthropic avec la connexion de Claude Code ; Lupo ne la modifie jamais
 * (si le jeton est périmé, Claude Code le renouvelle à sa prochaine utilisation).
 * Service non documenté par Anthropic. Si la lecture échoue (jeton périmé, hors ligne, trop de demandes),
 * on renvoie les derniers chiffres lus (`ancien` = leur date), gardés dans `userData/usageClaude.json`
 * pour survivre à une relance : la barre ne disparaît plus.
 * Pendant qu'un agent travaille, `noterLimites` reçoit les chiffres joints aux réponses de Claude : la jauge suit sans attendre.
 */
let memo: { le: number; valeur: UsageClaude } | undefined;
/** Après un échec, pas de nouvelle demande avant ce moment (évite d'insister sur un « trop de demandes »). */
let pasAvant = 0;

const fichier = () => path.join(app.getPath('userData'), 'usageClaude.json');

function jeton(): string | undefined {
  try {
    const dossier = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
    const j = JSON.parse(fs.readFileSync(path.join(dossier, '.credentials.json'), 'utf8')) as { claudeAiOauth?: { accessToken?: string; expiresAt?: number } };
    const o = j.claudeAiOauth;
    if (!o?.accessToken || (o.expiresAt && o.expiresAt < Date.now())) return undefined;
    return o.accessToken;
  } catch {
    return undefined;
  }
}

type Fenetre = { utilization?: number | null; resets_at?: string | null } | null | undefined;

function fenetre(f: Fenetre): JaugeUsage | null {
  if (!f || typeof f.utilization !== 'number') return null;
  const reset = f.resets_at ? Date.parse(f.resets_at) : NaN;
  return { pct: Math.max(0, Math.min(100, f.utilization)), reset: Number.isFinite(reset) ? reset : null };
}

/** Derniers chiffres lus avec succès (mémoire, sinon fichier). */
function dernier(): { le: number; valeur: UsageClaude } | undefined {
  if (memo) return memo;
  try {
    const j = JSON.parse(fs.readFileSync(fichier(), 'utf8')) as { le?: number; valeur?: UsageClaude };
    if (typeof j.le === 'number' && j.valeur && (j.valeur.cinqHeures || j.valeur.semaine)) memo = { le: j.le, valeur: j.valeur };
  } catch {
    /* pas encore de chiffres gardés */
  }
  return memo;
}

function garder(valeur: UsageClaude): void {
  memo = { le: Date.now(), valeur };
  try {
    const t = `${fichier()}.tmp`;
    fs.writeFileSync(t, JSON.stringify(memo));
    fs.renameSync(t, fichier());
  } catch {
    /* tant pis : la mémoire suffit jusqu'à la relance */
  }
}

/** Une fenêtre dont la remise à zéro est passée repart de 0 %. */
function aJour(j: JaugeUsage | null): JaugeUsage | null {
  if (!j || !j.reset || j.reset > Date.now()) return j;
  return { pct: 0, reset: null };
}

/** Chiffres gardés, marqués anciens ; jauges vides (« — ») si on n'a jamais rien lu. */
function secours(): UsageClaude {
  const d = dernier();
  if (!d) return { cinqHeures: null, semaine: null, ancien: 0 };
  return { cinqHeures: aJour(d.valeur.cinqHeures), semaine: aJour(d.valeur.semaine), ancien: d.le };
}

type FenetreDirecte = { utilization?: number; resetsAt?: number; status?: string } | undefined;
/** Ce que Lupo lit dans un `rate_limit_event` (`unifiedWindows` n'est pas dans les types du SDK : tout est facultatif). */
export interface InfoLimites {
  status?: string;
  rateLimitType?: string;
  resetsAt?: number;
  unifiedWindows?: { five_hour?: FenetreDirecte; seven_day?: FenetreDirecte };
}

/** Jauge mise à jour par un événement : part de 0 à 1, secondes Unix. Refusée = 100 %. */
function fusionner(avant: JaugeUsage | null, f: FenetreDirecte, refusee: boolean): JaugeUsage | null {
  const reset = f?.resetsAt ? f.resetsAt * 1000 : (avant?.reset ?? null);
  if (refusee || f?.status === 'rejected') return { pct: 100, reset };
  if (typeof f?.utilization !== 'number') return avant;
  const pct = Math.max(0, Math.min(100, f.utilization * 100));
  // Même fenêtre : l'événement arrondit autrement que le service (24 / 25 %) → la jauge ne recule pas.
  const meme = !!avant?.reset && !!reset && Math.abs(avant.reset - reset) < 300_000;
  return { pct: meme && avant ? Math.max(avant.pct, pct) : pct, reset };
}

/** Chiffres reçus de Claude pendant un tour (`rate_limit_event`) : gardés, et l'interface est prévenue. */
export function noterLimites(info: InfoLimites): void {
  if (lireReglagesFichier().auth === 'cle') return;
  const w = info.unifiedWindows;
  const refus = (type: string) => info.status === 'rejected' && info.rateLimitType === type;
  if (!w?.five_hour && !w?.seven_day && !refus('five_hour') && !refus('seven_day')) return;
  const d = dernier()?.valeur;
  const lire = (type: 'five_hour' | 'seven_day', avant: JaugeUsage | null) =>
    fusionner(aJour(avant), w?.[type] ?? (refus(type) ? { resetsAt: info.resetsAt } : undefined), refus(type));
  garder({ cinqHeures: lire('five_hour', d?.cinqHeures ?? null), semaine: lire('seven_day', d?.semaine ?? null) });
  envoyer('claude:usageChange');
}

export async function lireUsageClaude(): Promise<UsageClaude | null> {
  // Clé API : pas de limites d'abonnement → la dépense notée par Lupo.
  if (lireReglagesFichier().auth === 'cle') return { cinqHeures: null, semaine: null, depense: lireDepense() };
  const d = dernier();
  if (d && Date.now() - d.le < 45_000) return d.valeur;
  if (Date.now() < pasAvant) return secours();
  const t = jeton();
  if (!t) return secours(); // jeton périmé : Claude Code le renouvelle au prochain message d'un agent
  try {
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: `Bearer ${t}`, 'anthropic-beta': 'oauth-2025-04-20', Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) {
      const j = (await r.json()) as { five_hour?: Fenetre; seven_day?: Fenetre };
      const valeur = { cinqHeures: fenetre(j.five_hour), semaine: fenetre(j.seven_day) };
      if (valeur.cinqHeures || valeur.semaine) {
        garder(valeur);
        return valeur;
      }
    } else {
      const attente = Number(r.headers.get('retry-after'));
      pasAvant = Date.now() + (Number.isFinite(attente) && attente > 0 ? Math.min(attente, 1800) * 1000 : r.status === 429 ? 300_000 : 60_000);
    }
  } catch {
    pasAvant = Date.now() + 60_000; // hors ligne : on réessaie dans une minute
  }
  return secours();
}
