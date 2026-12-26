// Clés secrètes (API, cookie, webhook…) : jamais dans le code d'un jeu, jamais dans un rapport d'erreur.
// Sans Electron : testable avec Node. Le code de Lupo lui-même est gardé par `outils/secrets.mjs` (mêmes formats) : tenir les deux à jour.

const MOTIFS: readonly (readonly [nom: string, re: RegExp])[] = [
  // « eyJhbGciOi » en base64, selon sa position : toutes les clés Open Cloud récentes le contiennent.
  ['clé Roblox Open Cloud', /[A-Za-z0-9+/=]*(?:ZXlKaGJHY2lPa|V5SmhiR2NpT2|leUpoYkdjaU9p)[A-Za-z0-9+/=]{20,}/],
  ['cookie de compte Roblox', /_\|WARNING:-DO-NOT-SHARE[^\s"'`]{10,}/],
  ['clé Claude / OpenAI', /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}/],
  ['clé ElevenLabs', /(?<![A-Za-z0-9])sk_[a-f0-9]{40,}/],
  ['clé Meshy', /(?<![A-Za-z0-9])msy_[A-Za-z0-9]{20,}/],
  ['clé Google', /AIza[0-9A-Za-z_-]{30,}/],
  ['jeton GitHub', /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})/],
  // Aussi par un relais (« webhook.lewisakura.moe »…), courant dans les jeux Roblox.
  ['webhook Discord', /\/api\/(?:v\d+\/)?webhooks\/\d{10,}\/[A-Za-z0-9_-]{20,}/],
  ['jeton de bot Discord', /(?<![A-Za-z0-9])[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/],
  ['jeton de connexion', /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
];

/** Clés trouvées dans un texte (nom + position), sans jamais renvoyer la clé. */
export function trouverCles(texte: string): { nom: string; index: number }[] {
  const l: { nom: string; index: number }[] = [];
  for (const [nom, re] of MOTIFS) for (const m of texte.matchAll(new RegExp(re, 'g'))) l.push({ nom, index: m.index });
  return l.sort((a, b) => a.index - b.index);
}

/** Remplace chaque clé reconnue par « <clé> ». */
export const masquerCles = (texte: string): string => MOTIFS.reduce((t, [, re]) => t.replace(new RegExp(re, 'g'), '<clé>'), texte);

/** Outils surveillés (`matcher` du hook PreToolUse). */
export const OUTILS_ECRITURE = 'Write|Edit|MultiEdit|Bash|PowerShell|mcp__logiciel__studio_(code|rafale|playtest)';

/** Un agent veut écrire une clé dans le jeu → le refus qu'il reçoit ; null = rien à dire. */
export function refusCle(outil: string, entree: Record<string, unknown>): string | null {
  const texte = (x: unknown) => (typeof x === 'string' ? x : '');
  let ecrit: string;
  if (outil === 'Bash' || outil === 'PowerShell') {
    ecrit = texte(entree.command);
    if (!/\.(tsx?|luau?|jsonc?)\b/i.test(ecrit)) return null; // la commande ne touche pas au code
  } else if (outil.startsWith('mcp__')) ecrit = texte(entree.code) + JSON.stringify(entree.scenario ?? '');
  else {
    if (/(^|[\\/])\.env[^\\/]*$/i.test(texte(entree.file_path))) return null; // fait pour ça, jamais envoyé dans le jeu
    // Edit : seulement le nouveau texte (l'ancien contient la clé quand l'agent la retire).
    const edits = Array.isArray(entree.edits) ? (entree.edits as { new_string?: unknown }[]).map((e) => texte(e?.new_string)) : [];
    ecrit = [texte(entree.content), texte(entree.new_string), ...edits].join('\n');
  }
  const cle = trouverCles(ecrit)[0];
  if (!cle) return null;
  return `Refusé par Lupo : ce texte contient une clé secrète (${cle.nom}). Une clé écrite dans le jeu peut être lue par les joueurs (code client ou partagé) ou par ceux qui ont une copie du projet.
Écris quand même le code, sans la clé : HttpService.GetSecret("nom_du_secret") (HttpService:GetSecret en Luau), dans un script SERVEUR seulement. L'utilisateur range la clé lui-même dans les « Secrets » de l'expérience (Creator Hub) ; pour tester dans Studio : paramètres de l'expérience → Sécurité → secrets locaux.
N'essaie pas de contourner (clé coupée en morceaux, encodée, écrite par une commande). Dis à l'utilisateur en une ligne que tu n'as pas mis la clé dans le code et ce qu'il doit ranger dans les Secrets.`;
}
