// Images avec l'abonnement ChatGPT : Lupo lance Codex (l'outil officiel d'OpenAI, installé sur ce PC et connecté
// au compte ChatGPT de l'utilisateur) et lui fait appeler son outil d'images intégré (gpt-image). Lupo ne lit jamais
// la connexion : c'est Codex qui s'en sert. Même principe que le plugin « codex-image-in-cc ».
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathFrais, trouverNode } from './services';

type Env = Record<string, string | undefined>;

/** Programme à lancer pour Codex : codex.exe, ou node + codex.js derrière le raccourci npm codex.cmd. */
interface CommandeCodex {
  commande: string;
  prefixe: string[];
  /** Chemin montré à l'utilisateur. */
  chemin: string;
}

export type ConnexionCodex = 'chatgpt' | 'cle' | 'non';

/** Environnement de Codex : PATH à jour, sans clé OpenAI (sinon il paierait à l'usage au lieu de l'abonnement). */
export async function envCodex(): Promise<Env> {
  const env: Env = { ...process.env, PATH: await pathFrais() };
  for (const n of ['ELECTRON_RUN_AS_NODE', 'OPENAI_API_KEY', 'CODEX_API_KEY']) delete env[n];
  return env;
}

export async function trouverCodex(chemins?: string): Promise<CommandeCodex | undefined> {
  const dossiers = (chemins ?? (await pathFrais())).split(path.delimiter).filter(Boolean);
  for (const d of dossiers) {
    const exe = path.join(d, 'codex.exe');
    if (fs.existsSync(exe)) return { commande: exe, prefixe: [], chemin: exe };
    const cmd = path.join(d, 'codex.cmd');
    if (fs.existsSync(cmd)) {
      // Node refuse de lancer un .cmd sans shell, et le shell relirait les arguments : on lance codex.js avec node.
      const js = path.join(d, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      const node = trouverNode(chemins ?? process.env.PATH ?? '');
      if (fs.existsSync(js) && node) return { commande: node, prefixe: [js], chemin: cmd };
    }
  }
  return undefined;
}

/** `codex login status` : connecté avec ChatGPT, avec une clé API, ou pas connecté. */
export async function connexionCodex(c?: CommandeCodex): Promise<ConnexionCodex> {
  const codex = c ?? (await trouverCodex());
  if (!codex) return 'non';
  const env = await envCodex();
  return new Promise((ok) => {
    execFile(codex.commande, [...codex.prefixe, 'login', 'status'], { env, timeout: 15000, windowsHide: true }, (err, stdout, stderr) => {
      const texte = `${stdout}\n${stderr}`;
      if (err || /not logged in/i.test(texte) || !/logged in/i.test(texte)) ok('non');
      else ok(/api key/i.test(texte) ? 'cle' : 'chatgpt');
    });
  });
}

/** Fenêtre PowerShell séparée : installation officielle de Codex (npm), ou sa connexion au compte ChatGPT. */
export async function preparerCodex(action: 'installer' | 'connecter'): Promise<void> {
  const env = await envCodex();
  let script: string;
  if (action === 'installer') {
    if (!trouverNode(env.PATH)) throw new Error('Codex a besoin de Node.js : installe d’abord Node.js (Réglages → Système).');
    script =
      "$Host.UI.RawUI.WindowTitle = 'Installation de Codex'; " +
      "Write-Host 'Installation de Codex, l''outil officiel d''OpenAI (paquet npm @openai/codex)...' -ForegroundColor Green; " +
      'npm install -g @openai/codex@latest; ' +
      "if ($LASTEXITCODE -eq 0) { Write-Host ''; Write-Host 'Terminé. Ferme cette fenêtre, puis clique sur « Se connecter » dans Lupo.' -ForegroundColor Green } " +
      "else { Write-Host ''; Write-Host 'L''installation a échoué (message ci-dessus).' -ForegroundColor Yellow }";
  } else {
    const c = await trouverCodex(env.PATH);
    if (!c) throw new Error('Codex n’est pas installé sur ce PC.');
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
    script =
      "$Host.UI.RawUI.WindowTitle = 'Connexion à ChatGPT'; " +
      "Write-Host 'Choisis « Sign in with ChatGPT » et connecte-toi avec ton compte ChatGPT (Plus ou plus) dans le navigateur.' -ForegroundColor Green; " +
      "Write-Host 'Une fois connecté, ferme cette fenêtre et reviens dans Lupo.' -ForegroundColor Green; Write-Host ''; " +
      `& ${q(c.commande)} ${[...c.prefixe, 'login'].map(q).join(' ')}`;
  }
  // Même méthode que pour Claude Code : fichier .ps1 + `start` (sinon la fenêtre reste invisible).
  const fichier = path.join(os.tmpdir(), `lupo-codex-${action}.ps1`);
  fs.writeFileSync(fichier, '﻿' + script, 'utf8');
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

export async function deconnecterCodex(): Promise<void> {
  const c = await trouverCodex();
  if (!c) return;
  const env = await envCodex();
  await new Promise<void>((fin) => execFile(c.commande, [...c.prefixe, 'logout'], { env, timeout: 20000, windowsHide: true }, () => fin()));
  if ((await connexionCodex(c)) !== 'non') throw new Error('Impossible de déconnecter Codex. Ferme les fenêtres Codex ouvertes puis réessaie.');
}

// ---------- Génération ----------

export interface DemandeCodex {
  description: string;
  format: 'carre' | 'paysage' | 'portrait' | 'miniature';
  /** Maquette d'interface : le 16:9 n'est pas composé comme une miniature. */
  maquette?: boolean;
  transparent: boolean;
  nombre: number;
  /** Image de départ (chemin absolu). */
  reference?: string;
}

const FORMATS: Record<DemandeCodex['format'], string> = {
  carre: 'square (1:1, 1024x1024)',
  paysage: 'landscape (3:2, 1536x1024)',
  portrait: 'portrait (2:3, 1024x1536)',
  miniature: 'wide landscape 16:9 (2048x1152 if available, otherwise 1536x1024), composed as a video game thumbnail',
};

function consigne(d: DemandeCodex): string {
  const l = [
    'Use the imagegen skill. Built-in image_gen tool path only: do not use the CLI fallback, do not write scripts, do not run shell commands (no OPENAI_API_KEY is available).',
    d.nombre > 1 ? `Generate exactly ${d.nombre} different variations (one image_gen call each).` : 'Generate exactly 1 image.',
    `Size: ${d.maquette ? FORMATS[d.format].replace(/, composed as.*$/, '') : FORMATS[d.format]}.`,
  ];
  if (d.transparent) l.push('Transparent background (PNG with alpha channel): isolated subject, no backdrop, no shadow on the ground.');
  if (d.reference) l.push('The attached image is the starting point: edit or imitate it as the request says.');
  l.push(
    'The tool saves each image by itself: do not copy, move or edit any file.',
    'When done, print exactly one line per image: SAVED: <absolute path of the generated file>',
    '',
    'Image request:',
    d.description,
  );
  return l.join('\n');
}

/** Dossier de Codex (connexion, sessions, images générées). */
const dossierCodex = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

/** Images (png/jpg/webp) modifiées depuis `depuis` (ms), dans `dossier` et ses sous-dossiers. */
function imagesRecentes(dossier: string, depuis: number): string[] {
  const res: { f: string; t: number }[] = [];
  const parcourir = (d: string, prof: number) => {
    let entrees: fs.Dirent[];
    try {
      entrees = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entrees) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) {
        if (prof < 4) parcourir(f, prof + 1);
      } else if (/\.(png|jpe?g|webp)$/i.test(e.name)) {
        try {
          const t = fs.statSync(f).mtimeMs;
          if (t >= depuis) res.push({ f, t });
        } catch {
          /* disparu */
        }
      }
    }
  };
  parcourir(dossier, 0);
  return res.sort((a, b) => a.t - b.t).map((x) => x.f);
}

/** Chemins d'images cités dans un texte (lignes SAVED:, événements JSON de Codex). */
function cheminsCites(texte: string): string[] {
  const vus: string[] = [];
  for (const m of texte.matchAll(/([A-Za-z]:(?:\\\\|\\|\/)[^"\r\n<>|*?]+?\.(?:png|jpe?g|webp))/gi)) {
    const f = path.normalize(m[1].replace(/\\\\/g, '\\'));
    if (!vus.includes(f)) vus.push(f);
  }
  return vus;
}

/** Arrête Codex et tout ce qu'il a lancé. */
function tuer(pid: number | undefined): void {
  if (!pid) return;
  execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
}

const DUREE_MAX = 20 * 60 * 1000;

/** Fait dessiner les images par Codex (abonnement ChatGPT) ; renvoie les octets de chaque image. */
export async function imagesCodex(d: DemandeCodex, signal?: AbortSignal, progression: (texte: string) => void = () => {}): Promise<Buffer[]> {
  const env = await envCodex();
  const c = await trouverCodex(env.PATH);
  if (!c) throw new Error('ChatGPT : Codex n’est pas installé sur ce PC (Réglages → Services → ChatGPT → « Installer Codex »).');
  const connexion = await connexionCodex(c);
  if (connexion === 'non') throw new Error('ChatGPT : Codex n’est pas connecté à ton compte (Réglages → Services → ChatGPT → « Se connecter »).');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupo-chatgpt-'));
  const derniere = path.join(tmp, 'reponse.txt');
  const debut = Date.now() - 2000;
  const args = [
    ...c.prefixe,
    'exec',
    '--json',
    '--color',
    'never',
    '--skip-git-repo-check',
    // Lecture seule : Codex ne peut rien modifier sur le PC ; l'outil d'images enregistre quand même ses fichiers.
    '--sandbox',
    'read-only',
    '-c',
    'approval_policy="never"',
    '-c',
    'model_reasoning_effort="low"',
    '-C',
    tmp,
    '-o',
    derniere,
    ...(d.reference ? ['--image', d.reference] : []),
    '-', // consigne lue sur l'entrée standard : aucun souci de guillemets
  ];

  let sortie = '';
  let erreurs = '';
  const code = await new Promise<number | null>((fin, echec) => {
    const p = spawn(c.commande, args, { cwd: tmp, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const minuteur = setInterval(() => {
      const s = Math.round((Date.now() - debut) / 1000);
      progression(`ChatGPT dessine ${d.nombre > 1 ? `les ${d.nombre} images` : 'l’image'}… ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`);
      if (Date.now() - debut > DUREE_MAX) tuer(p.pid);
    }, 5000);
    const arreter = () => tuer(p.pid);
    signal?.addEventListener('abort', arreter);
    p.stdout.on('data', (b: Buffer) => (sortie = (sortie + b.toString('utf8')).slice(-2_000_000)));
    p.stderr.on('data', (b: Buffer) => (erreurs = (erreurs + b.toString('utf8')).slice(-20_000)));
    p.on('error', (e) => {
      clearInterval(minuteur);
      echec(new Error(`ChatGPT : impossible de lancer Codex (${e.message}).`));
    });
    p.on('close', (code) => {
      clearInterval(minuteur);
      signal?.removeEventListener('abort', arreter);
      fin(code);
    });
    p.stdin.end(consigne(d), 'utf8');
  });

  try {
    if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    let reponse = '';
    try {
      reponse = fs.readFileSync(derniere, 'utf8');
    } catch {
      /* pas de réponse finale */
    }
    // Les images : celles que Codex cite, puis celles apparues dans son dossier d'images (sans doublons).
    const candidats = [
      ...cheminsCites(`${reponse}\n${sortie}`),
      ...imagesRecentes(path.join(dossierCodex(), 'generated_images'), debut),
      ...imagesRecentes(tmp, debut),
    ];
    const vus = new Set<string>();
    const octets: Buffer[] = [];
    for (const f of candidats) {
      if (d.reference && path.resolve(f) === path.resolve(d.reference)) continue;
      let b: Buffer;
      try {
        if (!fs.existsSync(f) || fs.statSync(f).mtimeMs < debut) continue;
        b = fs.readFileSync(f);
      } catch {
        continue;
      }
      const h = createHash('sha1').update(b).digest('hex');
      if (vus.has(h)) continue;
      vus.add(h);
      octets.push(b);
    }
    if (octets.length) return octets.slice(0, d.nombre);
    if (Date.now() - debut > DUREE_MAX) throw new Error('ChatGPT : toujours pas d’image après 20 minutes, abandon.');
    const texte = `${reponse}\n${erreurs}\n${sortie.slice(-4000)}`;
    if (/usage limit|rate limit|quota|too many requests/i.test(texte))
      throw new Error('ChatGPT : limite de ton abonnement atteinte pour le moment. Réessaie plus tard, ou prends un autre service d’images.');
    if (/not logged in|unauthorized|401|login/i.test(texte) && code !== 0)
      throw new Error('ChatGPT : Codex n’est plus connecté à ton compte (Réglages → Services → ChatGPT → « Se connecter »).');
    const detail = (reponse.trim() || erreurs.trim().split(/\r?\n/).slice(-3).join(' ')).slice(0, 300);
    throw new Error(`ChatGPT n’a pas renvoyé d’image${code ? ` (code ${code})` : ''}${detail ? ` : ${detail}` : '.'}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
