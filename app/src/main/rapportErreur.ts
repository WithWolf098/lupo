import { app } from 'electron';
import * as os from 'node:os';
import { lireJournal } from './journal';

/**
 * Rapport d'erreur envoyé au créateur : un salon Discord privé via un webhook.
 * À remplir une fois : Discord → salon privé → Réglages → Intégrations → Webhooks → copier l'URL.
 * Si l'URL fuite : la supprimer dans Discord et en créer une autre (ça ne donne aucun accès de lecture).
 */
const URL_WEBHOOK = 'https://discord.com/api/webhooks/1576745985336418314/igQkBpIV2EAm2LQaCJnRyfbhdT5KTPwX54yF8E3YO-s8sg0rY6HNUwxjgySXNWRBEHyK';

const ENTREES_MAX = 30;
const PAUSE_MS = 30_000; // un seul envoi toutes les 30 s (anti-spam)
let dernierEnvoi = 0;

/** Retire ce qui est personnel : dossier utilisateur Windows, clés API, jetons. */
export function nettoyer(texte: string): string {
  const accueil = os.homedir();
  const echappe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return texte
    .replace(new RegExp(echappe(accueil).replace(/\\\\/g, '[\\\\/]'), 'gi'), '~')
    .replace(new RegExp(echappe(os.userInfo().username), 'gi'), '<utilisateur>')
    .replace(/sk-ant-[\w-]+/g, '<clé>')
    .replace(/Bearer\s+[\w.~+/=-]+/gi, 'Bearer <jeton>')
    .replace(/(x-api-key["':=\s]+)[\w-]+/gi, '$1<clé>');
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
  if (!URL_WEBHOOK) return 'L’envoi de rapports n’est pas encore configuré dans cette version.';
  if (Date.now() - dernierEnvoi < PAUSE_MS) return 'Rapport déjà envoyé, attends quelques secondes.';
  try {
    const form = new FormData();
    form.append('content', `Rapport d'erreur Lupo ${app.getVersion()}`);
    form.append('files[0]', new Blob([construireRapport()], { type: 'text/plain' }), 'rapport.txt');
    const r = await fetch(URL_WEBHOOK, { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return `Envoi refusé (${r.status}).`;
    dernierEnvoi = Date.now();
    return null;
  } catch (e) {
    return `Envoi impossible : ${e instanceof Error ? e.message : String(e)}`;
  }
}
