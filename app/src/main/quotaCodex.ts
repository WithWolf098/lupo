// Limites de l'abonnement ChatGPT (5 h et semaine), demandées au Codex déjà connecté sur ce PC : OpenAI ne les donne pas
// avec « Continuer avec ChatGPT ». Aucun message n'est envoyé au modèle, et Lupo ne lit jamais la connexion de Codex.
// À retirer si Lupo devient payant : OpenAI ne permet pas cette connexion à une appli commerciale.
import { spawn } from 'node:child_process';
import * as os from 'node:os';
import type { QuotaChatgpt } from '../shared/api';
import { envCodex, trouverCodex } from './codex';

type Fenetre = { usedPercent?: number; windowDurationMins?: number | null; resetsAt?: number | null } | null | undefined;

/** `rateLimits` de Codex → fenêtres connues (vide si OpenAI n'a rien donné). */
export function fenetresQuota(brut: unknown): QuotaChatgpt[] {
  const r = (brut ?? {}) as { primary?: Fenetre; secondary?: Fenetre };
  return [r.primary, r.secondary].flatMap((f) =>
    f && typeof f.usedPercent === 'number' ? [{ pourcent: f.usedPercent, minutes: f.windowDurationMins ?? 0, retour: (f.resetsAt ?? 0) * 1000 }] : [],
  );
}

export interface QuotaCodex {
  /** Compte ChatGPT de Codex ; absent = pas connecté avec ChatGPT. */
  email?: string;
  fenetres: QuotaChatgpt[];
}

let enCours: Promise<QuotaCodex> | null = null;

/** Une seule lecture à la fois. Erreur = lecture ratée (hors ligne, trop long), à ne pas confondre avec « pas connecté ». */
export function lireQuotaCodex(): Promise<QuotaCodex> {
  enCours ??= lire().finally(() => (enCours = null));
  return enCours;
}

async function lire(): Promise<QuotaCodex> {
  const env = await envCodex();
  const c = await trouverCodex(env.PATH);
  if (!c) return { fenetres: [] };
  return new Promise((ok, ko) => {
    const p = spawn(c.commande, [...c.prefixe, 'app-server'], { cwd: os.homedir(), env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const finir = (suite: () => void) => {
      clearTimeout(minuteur);
      p.stdin.end(); // Codex s'arrête seul
      setTimeout(() => p.kill(), 2000).unref();
      suite();
    };
    const minuteur = setTimeout(() => finir(() => ko(new Error('Codex ne répond pas.'))), 20_000);
    const envoyer = (m: object) => p.stdin.write(`${JSON.stringify(m)}\n`);
    let email: string | undefined;
    let reste = '';
    const recevoir = (m: { id?: number; result?: Record<string, unknown>; error?: { message?: string } }) => {
      if (m.error && m.id) return finir(() => ko(new Error(m.error?.message ?? 'Erreur de Codex')));
      if (m.id === 1) {
        envoyer({ method: 'initialized' });
        envoyer({ id: 2, method: 'account/read', params: { refreshToken: false } });
      } else if (m.id === 2) {
        const compte = m.result?.account as { type?: string; email?: string } | null | undefined;
        if (compte?.type !== 'chatgpt') return finir(() => ok({ fenetres: [] }));
        email = compte.email;
        envoyer({ id: 3, method: 'account/rateLimits/read' });
      } else if (m.id === 3) finir(() => ok({ email, fenetres: fenetresQuota(m.result?.rateLimits) }));
    };
    p.stdin.on('error', () => {}); // déjà arrêté : traité par « exit »
    p.on('error', (e) => finir(() => ko(e)));
    p.on('exit', () => finir(() => ko(new Error('Codex s’est arrêté.'))));
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d: string) => {
      const lignes = (reste + d).split('\n');
      reste = lignes.pop() ?? '';
      for (const l of lignes) {
        try {
          recevoir(JSON.parse(l));
        } catch {
          /* ligne qui n'est pas un message */
        }
      }
    });
    envoyer({ id: 1, method: 'initialize', params: { clientInfo: { name: 'Lupo', title: 'Lupo', version: '1' } } });
  });
}
