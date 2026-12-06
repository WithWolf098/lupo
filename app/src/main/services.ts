// Services externes : détection de ce qui est installé sur ce PC + test des clés API.
import { net } from 'electron';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { Detections, IdService, ResultatTest } from '../shared/api';
import { examinerCleRoblox } from './roblox';

/** Variable d'environnement donnée aux agents quand le service est actif. */
export const VARIABLES_ENV: Partial<Record<IdService, string>> = {
  meshy: 'MESHY_API_KEY',
  elevenlabs: 'ELEVENLABS_API_KEY',
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  roblox: 'ROBLOX_API_KEY',
  youtube: 'YOUTUBE_API_KEY',
  geminiVideo: 'GEMINI_VIDEO_API_KEY',
};

/** Variable donnée aux agents quand le service « ChatGPT (abonnement) » est actif (pas de clé : Codex a sa connexion). */
export const VARIABLE_CHATGPT = 'LUPO_CHATGPT_IMAGES';

const execFileP = promisify(execFile);

function sousDossiers(dossier: string): string[] {
  try {
    return fs
      .readdirSync(dossier, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dossier, d.name));
  } catch {
    return [];
  }
}

async function reg(args: string[]): Promise<string> {
  try {
    return (await execFileP('reg', args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch {
    return '';
  }
}

/** Dossiers d'installation connus de Windows (programmes installés) + programme qui ouvre les .blend. */
async function cheminsBlenderRegistre(): Promise<string[]> {
  const racines = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];
  const sorties = await Promise.all([
    ...racines.map((r) => reg(['query', r, '/s', '/v', 'InstallLocation'])),
    reg(['query', 'HKCR\\blendfile\\shell\\open\\command', '/ve']),
  ]);
  const chemins: string[] = [];
  for (const ligne of sorties.join('\n').split(/\r?\n/)) {
    const m = /REG_(?:EXPAND_)?SZ\s+(.+)$/.exec(ligne.trim());
    if (!m) continue;
    const v = m[1].trim();
    const exe = /"?([^"]*blender\.exe)"?/i.exec(v);
    if (exe) chemins.push(exe[1]);
    else if (/blender/i.test(v)) chemins.push(path.join(v, 'blender.exe'));
  }
  return chemins;
}

/** Chemin de blender.exe choisi à la main dans les Réglages (passe avant la détection automatique). */
let blenderManuel: string | undefined;
export function definirBlenderManuel(chemin: string | undefined): void {
  blenderManuel = chemin;
}

export async function trouverBlender(): Promise<string | undefined> {
  if (blenderManuel && fs.existsSync(blenderManuel)) return blenderManuel;
  const bases = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((p) => path.join(p!, 'Blender Foundation'));
  const candidats = [...bases.flatMap(sousDossiers).map((d) => path.join(d, 'blender.exe')), ...(await cheminsBlenderRegistre())];
  const trouves = [...new Set(candidats)].filter((f) => fs.existsSync(f));
  // « Blender 4.2 », « Blender 4.5 »… : la version la plus récente en dernier
  return trouves.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
}

/**
 * Dossier `content` de la version de Studio la plus récente (textures livrées avec Roblox : `rbxasset://…`).
 * undefined si Studio n'est pas installé.
 */
export function contenuStudio(): string | undefined {
  const bases = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Roblox', 'Versions'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Roblox', 'Versions'),
  ];
  const candidats = bases
    .filter(Boolean)
    .flatMap((b) => sousDossiers(b as string))
    .filter((d) => fs.existsSync(path.join(d, 'RobloxStudioBeta.exe')) && fs.existsSync(path.join(d, 'content', 'textures')))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return candidats[0] && path.join(candidats[0], 'content');
}

function studioInstalle(): boolean {
  const bases = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Roblox', 'Versions'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Roblox', 'Versions'),
  ];
  return bases
    .filter(Boolean)
    .flatMap((b) => sousDossiers(b as string))
    .some((d) => fs.existsSync(path.join(d, 'RobloxStudioBeta.exe')));
}

/**
 * PATH à jour : celui de Lupo date de son lancement, alors qu'un installeur (Node.js…) vient peut-être
 * d'ajouter son dossier. On relit le PATH de Windows (système + utilisateur) et on garde aussi l'ancien.
 */
export async function pathFrais(): Promise<string> {
  const lire = async (cle: string) => /\s+REG_(?:EXPAND_)?SZ\s+(.*)$/m.exec(await reg(['query', cle, '/v', 'Path']))?.[1]?.trim() ?? '';
  const [systeme, utilisateur] = await Promise.all([lire('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), lire('HKCU\\Environment')]);
  const developper = (s: string) => s.replace(/%([^%]+)%/g, (m, v) => process.env[v] ?? m);
  const extra = [
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm'),
    path.join(os.homedir(), '.local', 'bin'),
  ];
  const tous = [...developper(systeme).split(';'), ...developper(utilisateur).split(';'), ...(process.env.PATH ?? '').split(path.delimiter), ...extra];
  const vus = new Set<string>();
  return tous.filter((d): d is string => !!d && !vus.has(d.toLowerCase()) && !!vus.add(d.toLowerCase())).join(path.delimiter);
}

/**
 * claude.exe officiel déjà installé par l'utilisateur (jamais celui embarqué dans Lupo) :
 * installeur d'Anthropic (~/.local/bin), PATH, paquet npm, puis l'extension VS Code d'Anthropic.
 */
export function trouverClaudeOfficiel(): string | undefined {
  const maison = os.homedir();
  const candidats = [path.join(maison, '.local', 'bin', 'claude.exe')];
  for (const d of (process.env.PATH ?? '').split(path.delimiter)) if (d) candidats.push(path.join(d, 'claude.exe'));
  if (process.env.APPDATA) {
    const npm = path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai');
    candidats.push(path.join(npm, 'claude-code', 'bin', 'claude.exe'), path.join(npm, 'claude-code-win32-x64', 'claude.exe'));
  }
  // Extension VS Code « anthropic.claude-code-<version>-win32-x64 » : la plus récente.
  const extensions = sousDossiers(path.join(maison, '.vscode', 'extensions'))
    .filter((d) => /anthropic\.claude-code-/i.test(path.basename(d)))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const d of extensions) candidats.push(path.join(d, 'resources', 'native-binary', 'claude.exe'));
  return candidats.find((f) => fs.existsSync(f));
}

/** Claude Code est connecté à un compte Claude (abonnement) : son fichier de connexion existe. */
export function claudeConnecte(): boolean {
  const dossier = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return fs.existsSync(path.join(dossier, '.credentials.json'));
}

/** node.exe sur le PATH (à jour) ou dans le dossier d'installation standard. */
export function trouverNode(chemins = process.env.PATH ?? ''): string | undefined {
  const standard = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((p) => path.join(p!, 'nodejs', 'node.exe'));
  for (const d of chemins.split(path.delimiter)) {
    const f = d && path.join(d, 'node.exe');
    if (f && fs.existsSync(f)) return f;
  }
  return standard.find((f) => fs.existsSync(f));
}

/**
 * Relit le PATH de Windows et le donne à Lupo : un programme installé après son lancement (Node.js…)
 * marche alors dans les terminaux et le compilateur sans relancer Lupo. Ajoute aussi le dossier de Node.js s'il manque.
 */
export async function rafraichirPath(): Promise<string> {
  let chemins = await pathFrais();
  const node = trouverNode(chemins);
  if (node && !chemins.toLowerCase().split(path.delimiter).includes(path.dirname(node).toLowerCase()))
    chemins = `${path.dirname(node)}${path.delimiter}${chemins}`;
  process.env.PATH = chemins;
  return chemins;
}

export async function detecter(): Promise<Detections> {
  const chemins = await rafraichirPath();
  return {
    blender: await trouverBlender(),
    studio: studioInstalle(),
    claudeOfficiel: trouverClaudeOfficiel(),
    claudeConnecte: claudeConnecte(),
    node: trouverNode(chemins),
  };
}

/** Requête de test : quelle URL appeler et avec quels en-têtes. */
function requeteTest(id: IdService | 'anthropic', cle: string): { url: string; headers: Record<string, string> } | undefined {
  switch (id) {
    case 'anthropic':
      return { url: 'https://api.anthropic.com/v1/models?limit=1', headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01' } };
    case 'openai':
      return { url: 'https://api.openai.com/v1/models', headers: { Authorization: `Bearer ${cle}` } };
    case 'gemini':
    case 'geminiVideo':
      return { url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', headers: { 'x-goog-api-key': cle } };
    case 'elevenlabs':
      return { url: 'https://api.elevenlabs.io/v1/user', headers: { 'xi-api-key': cle } };
    case 'freesound':
      return { url: 'https://freesound.org/apiv2/search/text/?query=coin&page_size=1&fields=id', headers: { Authorization: `Token ${cle}` } };
    case 'meshy':
      return { url: 'https://api.meshy.ai/openapi/v1/balance', headers: { Authorization: `Bearer ${cle}` } };
    case 'youtube':
      return { url: `https://www.googleapis.com/youtube/v3/videos?part=id&id=dQw4w9WgXcQ&key=${encodeURIComponent(cle)}`, headers: {} };
  }
}

export async function testerCle(id: IdService | 'anthropic', cle: string): Promise<ResultatTest> {
  if (id === 'roblox') {
    try {
      const k = await examinerCleRoblox(cle.trim());
      if (!k.envoiPossible)
        return { ok: false, message: 'Clé valide, mais sans la permission « Assets » (lecture + écriture). Ajoute-la sur create.roblox.com, puis réessaie.' };
      return { ok: true, message: `Clé valide : les modèles seront envoyés sur le compte n° ${k.userId}.` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
  const req = requeteTest(id, cle.trim());
  if (!req) return { ok: false, message: 'Ce service ne se teste pas avec une clé.' };
  let rep: Response;
  try {
    rep = await net.fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(12000) });
  } catch {
    return { ok: false, message: 'Pas de réponse du service. Vérifie ta connexion internet, puis réessaie.' };
  }
  if (rep.ok) return { ok: true, message: 'Clé valide : connecté.' };
  if (rep.status === 429) return { ok: true, message: 'Clé valide (limite d’utilisation atteinte pour le moment).' };
  if (id === 'youtube' && rep.status === 403) {
    const corps = await rep.text().catch(() => '');
    if (/quotaExceeded|dailyLimitExceeded/.test(corps)) return { ok: true, message: 'Clé valide (quota du jour atteint pour le moment).' };
    if (/accessNotConfigured|SERVICE_DISABLED/.test(corps))
      return {
        ok: false,
        message:
          'Clé reconnue, mais l’API « YouTube Data API v3 » n’est pas activée dans son projet Google Cloud. Active-la (APIs et services → Bibliothèque), puis réessaie.',
      };
  }
  if (rep.status === 401 || rep.status === 403 || ((id === 'gemini' || id === 'geminiVideo' || id === 'youtube') && rep.status === 400)) {
    const plus = id === 'elevenlabs' ? ' Si ta clé est restreinte, autorise « User : Read ».' : '';
    return { ok: false, message: `Clé refusée par le service. Vérifie qu’elle est complète et active.${plus}` };
  }
  return { ok: false, message: `Réponse inattendue du service (code ${rep.status}). Réessaie plus tard.` };
}
