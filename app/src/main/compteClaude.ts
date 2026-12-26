import { app } from 'electron';
import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { cheminBinaireClaude } from './claude';
import { commandeBibli } from './chemins';
import { VARIABLES_ENV, claudeConnecte, trouverClaudeOfficiel } from './services';
import { cleApi, lireReglagesFichier, racine } from './reglages';
import { etat, fermerSession } from './etat';

type Env = Record<string, string | undefined>;

const VERSION = app.getVersion();

/**
 * Copie de l'environnement de Lupo sans ELECTRON_RUN_AS_NODE (sinon les programmes Electron lancés démarrent
 * en mode Node) ni les variables `noms`.
 */
function envSans(...noms: string[]): Env {
  const env: Env = { ...process.env };
  for (const n of ['ELECTRON_RUN_AS_NODE', ...noms]) delete env[n];
  return env;
}

export function envClaude(): Env {
  const r = lireReglagesFichier();
  const env: Env = {
    ...envSans('ANTHROPIC_API_KEY', ...Object.values(VARIABLES_ENV)), // aussi celles posées dans Windows par l'utilisateur
    CLAUDE_AGENT_SDK_CLIENT_APP: `lupo/${VERSION}`,
    LOGICIEL_RACINE: racine(), // dossier de stockage (bibliothèque) pour bibli.cmd
    LOGICIEL_BIBLI: commandeBibli(),
  };
  if (r.auth === 'cle') {
    const cle = cleApi(r);
    if (!cle) throw new Error('Aucune clé API enregistrée : ouvre les Réglages (roue dentée) pour l’ajouter.');
    env.ANTHROPIC_API_KEY = cle;
  } else {
    // Abonnement : c'est Claude Code (officiel) qui lit sa propre connexion ; Lupo ne la touche pas.
    delete env.ANTHROPIC_AUTH_TOKEN;
    if (!claudeConnecte()) throw new Error('Claude Code n’est pas connecté à ton compte Claude : ouvre les Réglages (roue dentée) → « Se connecter ».');
  }
  // Jamais les clés des services (Roblox, Meshy, OpenAI…) ici : un agent trompé par une page ou un fichier piégé pourrait les envoyer.
  // Les outils de Lupo s'en servent à sa place (`cles` de `OptionsSession`).
  if (etat.cheminBlender) env.BLENDER_EXE = etat.cheminBlender; // les agents peuvent lancer Blender sans fenêtre
  return env;
}

/** Programme Claude à lancer : celui installé par l'utilisateur (abonnement) ou celui embarqué (clé API). */
export function binaireClaude(): string {
  if (lireReglagesFichier().auth === 'cle') return cheminBinaireClaude();
  const exe = trouverClaudeOfficiel();
  if (!exe) throw new Error('Claude Code n’est pas installé sur ce PC : ouvre les Réglages (roue dentée) → « Installer Claude Code ».');
  return exe;
}

/** Fenêtre PowerShell séparée : installation officielle de Claude Code, ou sa connexion au compte Claude. */
export function preparerClaude(action: 'installer' | 'connecter' | 'node'): void {
  const env = envSans('ANTHROPIC_API_KEY'); // sinon Claude Code prendrait une clé au lieu de l'abonnement
  let script: string;
  if (action === 'node') {
    // winget (livré avec Windows 10/11) installe la version LTS officielle ; sinon, page de téléchargement.
    script =
      "$Host.UI.RawUI.WindowTitle = 'Installation de Node.js'; " +
      "Write-Host 'Installation de Node.js (version LTS officielle, nécessaire pour compiler tes jeux)...' -ForegroundColor Green; " +
      'if (Get-Command winget -ErrorAction SilentlyContinue) { ' +
      'winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements; ' +
      "if ($LASTEXITCODE -eq 0) { Write-Host ''; Write-Host 'Terminé. Ferme cette fenêtre et reviens dans Lupo.' -ForegroundColor Green } " +
      "else { Write-Host 'L''installation automatique a échoué : la page de Node.js va s''ouvrir.' -ForegroundColor Yellow; Start-Process 'https://nodejs.org/' } " +
      '} else { ' +
      "Write-Host 'winget est absent de ce PC : télécharge la version LTS sur la page qui s''ouvre, installe-la, puis reviens dans Lupo.' -ForegroundColor Yellow; Start-Process 'https://nodejs.org/' }";
  } else if (action === 'installer') {
    script =
      "$Host.UI.RawUI.WindowTitle = 'Installation de Claude Code'; " +
      "Write-Host 'Installation de Claude Code depuis le site officiel d''Anthropic...' -ForegroundColor Green; " +
      'irm https://claude.ai/install.ps1 | iex; ' +
      "Write-Host ''; Write-Host 'Terminé. Ferme cette fenêtre, puis clique sur « Se connecter » dans Lupo.' -ForegroundColor Green";
  } else {
    const exe = trouverClaudeOfficiel();
    if (!exe) throw new Error('Claude Code n’est pas installé sur ce PC.');
    script =
      "$Host.UI.RawUI.WindowTitle = 'Connexion à Claude'; " +
      "Write-Host 'Connecte-toi avec ton compte Claude (Pro ou Max). Si rien ne te le propose, tape /login puis Entrée.' -ForegroundColor Green; " +
      "Write-Host 'Une fois connecté, ferme cette fenêtre et reviens dans Lupo.' -ForegroundColor Green; Write-Host ''; " +
      `& '${exe.replace(/'/g, "''")}'`;
  }
  // `detached: true` seul ouvre PowerShell SANS console sous Windows (fenêtre invisible) :
  // on écrit le script dans un fichier et on passe par `start`, qui crée une vraie fenêtre.
  const fichier = path.join(os.tmpdir(), `lupo-claude-${action}.ps1`);
  fs.writeFileSync(fichier, '﻿' + script, 'utf8'); // BOM : accents corrects dans Windows PowerShell 5.1
  const p = spawn('cmd.exe', ['/d', '/c', 'start', '""', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', `"${fichier}"`], {
    cwd: os.homedir(),
    env,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
  p.unref();
}

/** Déconnecte Claude Code du compte actuel (pour en brancher un autre) : `claude auth logout`, puis le fichier de connexion. */
export async function deconnecterClaude(): Promise<void> {
  fermerSession(); // les conversations en cours utilisent l'ancien compte
  const exe = trouverClaudeOfficiel();
  if (exe) {
    await new Promise<void>((fin) => {
      execFile(exe, ['auth', 'logout'], { env: envSans('ANTHROPIC_API_KEY'), timeout: 20000, windowsHide: true }, () => fin());
    });
  }
  const fichier = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), '.credentials.json');
  try {
    fs.rmSync(fichier, { force: true });
  } catch {
    /* verrouillé : la vérification ci-dessous le dira */
  }
  if (claudeConnecte()) throw new Error('Impossible de déconnecter Claude Code. Ferme les fenêtres Claude Code ouvertes puis réessaie.');
}
