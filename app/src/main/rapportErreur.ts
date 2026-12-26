import { app } from 'electron';
import * as os from 'node:os';
import { masquerCles } from './clesSecretes';
import { lireJournal } from './journal';
import { dechiffrer, lireReglagesFichier } from './reglages';

/**
 * Rapport d'erreur envoyé au créateur : Lupo l'envoie à un petit relais (`relais-rapports/`, Worker Cloudflare)
 * qui le transmet au salon Discord privé. L'adresse du webhook Discord n'est JAMAIS dans ce code
 * (le dépôt est public) : elle reste en secret dans le relais.
 * À remplir une fois, après `npx wrangler deploy` : l'adresse du relais (voir relais-rapports/README.md).
 */
const URL_RELAIS = 'https://lupo-relais.lupo-alexy.workers.dev';

const ENTREES_MAX = 30;
const PAUSE_MS = 30_000; // un seul envoi toutes les 30 s (anti-spam)
let dernierEnvoi = 0;

/** Toutes les clés enregistrées dans Lupo (services désactivés compris) : effacées telles quelles du rapport. */
function clesEnregistrees(): string[] {
  const r = lireReglagesFichier();
  const chiffrees = [r.cleApi, r.robloxGroupe?.cle, ...Object.values(r.services ?? {}).map((s) => s?.cle)].map((c) => dechiffrer(c));
  // Serveurs MCP : variables et en-têtes assez longs pour être une clé (pas « true », « production »…).
  const mcp = (r.prefs?.serveursMcp ?? []).flatMap((s) => [...Object.values(s.env ?? {}), ...Object.values(s.entetes ?? {})]).filter((v) => String(v).length >= 16);
  return [...chiffrees, ...mcp].filter((c): c is string => typeof c === 'string' && c.length >= 8);
}

/** Retire ce qui est personnel : dossier utilisateur Windows, clés API, jetons. */
export function nettoyer(texte: string): string {
  const accueil = os.homedir();
  const echappe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let propre = texte;
  for (const cle of clesEnregistrees()) propre = propre.replaceAll(cle, '<clé>');
  return masquerCles(propre)
    .replace(new RegExp(echappe(accueil).replace(/\\\\/g, '[\\\\/]'), 'gi'), '~')
    .replace(new RegExp(echappe(os.userInfo().username), 'gi'), '<utilisateur>')
    .replace(/\b(?:sk-|sk_|msy_|AIza|gh[pousr]_|github_pat_)[\w-]{16,}/g, '<clé>')
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, '<jeton>')
    .replace(/(webhooks\/\d+\/)[\w-]+/g, '$1<clé>')
    .replace(/Bearer\s+[\w.~+/=-]+/gi, 'Bearer <jeton>')
    .replace(/(x-api-key["':=\s]+)[\w+/=-]+/gi, '$1<clé>');
}

export function construireRapport(): string {
  const entrees = lireJournal(ENTREES_MAX);
  const tete = [
    `Lupo ${app.getVersion()}`,
    `Windows ${os.release()} (${os.arch()})`,
    `Langue : ${app.getLocale()}`,
    `Envoyé le ${new Date().toISOString()}`,
    '',
  ].join('\n');
  const corps = entrees.length
    ? entrees.map((e) => `${e.date} [${e.source}] [${e.niveau}] ${e.message}`).join('\n\n')
    : '(journal vide)';
  return nettoyer(tete + corps);
}

/** Envoie le rapport ; renvoie un texte d'erreur si ça échoue, null si c'est parti. */
export async function envoyerRapport(): Promise<string | null> {
  if (!URL_RELAIS) return 'L’envoi de rapports n’est pas encore configuré dans cette version.';
  if (Date.now() - dernierEnvoi < PAUSE_MS) return 'Rapport déjà envoyé, attends quelques secondes.';
  try {
    const r = await fetch(URL_RELAIS, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Lupo-Version': app.getVersion() },
      body: construireRapport(),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return r.status === 429 ? 'Trop de rapports, attends une minute.' : `Envoi refusé (${r.status}).`;
    dernierEnvoi = Date.now();
    return null;
  } catch (e) {
    return `Envoi impossible : ${e instanceof Error ? e.message : String(e)}`;
  }
}
