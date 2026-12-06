import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type { EtatDictee, Langue, MoteurDictee } from '../shared/api';
import { journaliser } from './journal';

/**
 * Dictée vocale (bouton micro du chat).
 * - Moteur « local » : Whisper (whisper.cpp, licence MIT) sur ce PC, sans clé ni Internet une fois téléchargé.
 *   Programme et modèle sont téléchargés à la demande dans `%APPDATA%\Lupo\dictee\` (pas dans l'installeur).
 * - Moteurs « openai » / « elevenlabs » : l'enregistrement est envoyé au service avec la clé des Réglages.
 */

/** Version figée de whisper.cpp (Windows x64, CPU) : on sait qu'elle marche. */
const ZIP_WHISPER = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip';
const MODELES = {
  base: { url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin', taille: 147_951_465 },
  small: { url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin', taille: 487_601_967 },
} as const;

const dossier = () => path.join(app.getPath('userData'), 'dictee');
const dossierBin = () => path.join(dossier(), 'bin');
const exe = () => path.join(dossierBin(), 'whisper-cli.exe');
const fichierModele = (m: 'base' | 'small') => path.join(dossier(), `ggml-${m}.bin`);

let telechargement: EtatDictee['telechargement'] = null;
let enCours: Promise<EtatDictee> | null = null;
const abonnes = new Set<(e: EtatDictee) => void>();

export function surEtatDictee(f: (e: EtatDictee) => void): void {
  abonnes.add(f);
}

export function etatDictee(): EtatDictee {
  return {
    programme: fs.existsSync(exe()),
    modeles: { base: fs.existsSync(fichierModele('base')), small: fs.existsSync(fichierModele('small')) },
    telechargement,
  };
}

function signaler(texte: string | null, pourcent = 0): void {
  telechargement = texte === null ? null : { texte, pourcent };
  const e = etatDictee();
  for (const f of abonnes) f(e);
}

/** Télécharge `url` dans `dest` (via un fichier .part), en signalant la progression. */
async function telecharger(url: string, dest: string, texte: string, tailleConnue?: number): Promise<void> {
  const rep = await fetch(url, { redirect: 'follow' });
  if (!rep.ok || !rep.body) throw new Error(`Téléchargement impossible (${rep.status}) : ${url}`);
  const total = Number(rep.headers.get('content-length')) || tailleConnue || 0;
  const part = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const sortie = fs.createWriteStream(part);
  let recu = 0;
  let dernier = 0;
  try {
    const lecteur = rep.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      recu += value.length;
      if (!sortie.write(value)) await new Promise((r) => sortie.once('drain', r));
      const p = total ? Math.min(99, Math.floor((recu / total) * 100)) : 0;
      if (p !== dernier) signaler(texte, (dernier = p));
    }
    await new Promise<void>((ok, ko) => sortie.end((e?: Error | null) => (e ? ko(e) : ok())));
  } catch (e) {
    sortie.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  fs.renameSync(part, dest);
}

/** Lance un programme et renvoie sa sortie (erreur lisible si le code de sortie n'est pas 0). */
function lancer(fichier: string, args: string[], cwd?: string, delai = 120_000): Promise<string> {
  return new Promise((ok, ko) => {
    execFile(fichier, args, { cwd, windowsHide: true, timeout: delai, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (e, sortie, erreurs) => {
      if (e) ko(new Error(`${path.basename(fichier)} : ${(erreurs || e.message).toString().trim().split('\n').slice(-3).join(' ')}`));
      else ok(sortie);
    });
  });
}

async function installerProgramme(): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupo-whisper-'));
  try {
    const zip = path.join(tmp, 'whisper.zip');
    await telecharger(ZIP_WHISPER, zip, 'Téléchargement du programme de dictée…');
    signaler('Installation du programme de dictée…', 99);
    // tar.exe (fourni avec Windows 10/11) sait ouvrir les .zip.
    await lancer(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp]);
    const source = [path.join(tmp, 'Release'), tmp].find((d) => fs.existsSync(path.join(d, 'whisper-cli.exe')));
    if (!source) throw new Error('whisper-cli.exe introuvable dans le téléchargement.');
    fs.mkdirSync(dossierBin(), { recursive: true });
    // Seulement ce qui sert : le programme, whisper.dll et les ggml*.dll (variantes du processeur choisies au lancement).
    for (const f of fs.readdirSync(source)) {
      if (f === 'whisper-cli.exe' || /^(whisper|ggml[\w-]*)\.dll$/i.test(f)) fs.copyFileSync(path.join(source, f), path.join(dossierBin(), f));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Télécharge ce qui manque (programme, modèle). Un seul téléchargement à la fois. */
export function installerDictee(modele: 'base' | 'small'): Promise<EtatDictee> {
  if (enCours) return enCours;
  enCours = (async () => {
    try {
      if (!fs.existsSync(exe())) await installerProgramme();
      if (!fs.existsSync(fichierModele(modele))) {
        const m = MODELES[modele];
        await telecharger(m.url, fichierModele(modele), `Téléchargement du modèle de voix (${Math.round(m.taille / 1e6)} Mo)…`, m.taille);
      }
      signaler(null);
      return etatDictee();
    } catch (e) {
      signaler(null);
      journaliser('main', 'dictee', `installation : ${(e as Error).message}`);
      throw e;
    } finally {
      enCours = null;
    }
  })();
  return enCours;
}

async function transcrireLocal(wav: string, modele: 'base' | 'small', langue: Langue): Promise<string> {
  // Le modèle choisi s'il est là, sinon l'autre (ex. small choisi mais seul base téléchargé).
  const m = fs.existsSync(fichierModele(modele)) ? modele : modele === 'base' ? 'small' : 'base';
  if (!fs.existsSync(exe()) || !fs.existsSync(fichierModele(m)))
    throw new Error('La dictée sur ce PC n’est pas encore installée : Réglages → Agents → Dictée vocale.');
  const fils = String(Math.max(2, Math.min(8, os.cpus().length - 1)));
  const sortie = await new Promise<string>((ok, ko) => {
    const p = spawn(exe(), ['-m', fichierModele(m), '-f', wav, '-l', langue, '-nt', '-np', '-t', fils], { cwd: dossierBin(), windowsHide: true });
    const morceaux: Buffer[] = [];
    let erreurs = '';
    p.stdout.on('data', (d: Buffer) => morceaux.push(d));
    p.stderr.on('data', (d: Buffer) => (erreurs = (erreurs + d.toString()).slice(-2000)));
    const t = setTimeout(() => p.kill(), 180_000);
    p.on('error', (e) => {
      clearTimeout(t);
      ko(e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) ok(Buffer.concat(morceaux).toString('utf8'));
      else ko(new Error(`Whisper s’est arrêté (code ${code}) : ${erreurs.trim().split('\n').slice(-2).join(' ')}`));
    });
  });
  return nettoyer(sortie);
}

/** Retire les marques de Whisper ([BLANK_AUDIO], (musique)…) et les espaces en trop. */
function nettoyer(t: string): string {
  return t
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/^\s*[([][^)\]]{1,30}[)\]]\s*$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function transcrireOpenAI(wav: Buffer, cle: string, langue: Langue): Promise<string> {
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'dictee.wav');
  f.append('model', 'gpt-4o-mini-transcribe');
  f.append('language', langue);
  const rep = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${cle}` }, body: f });
  const j = (await rep.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
  if (!rep.ok) throw new Error(`OpenAI : ${j.error?.message ?? rep.status}`);
  return nettoyer(j.text ?? '');
}

async function transcrireElevenLabs(wav: Buffer, cle: string, langue: Langue): Promise<string> {
  let derniere = '';
  for (const modele of ['scribe_v2', 'scribe_v1']) {
    const f = new FormData();
    f.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'dictee.wav');
    f.append('model_id', modele);
    f.append('language_code', langue);
    f.append('tag_audio_events', 'false');
    const rep = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': cle }, body: f });
    const j = (await rep.json().catch(() => ({}))) as { text?: string; detail?: { message?: string } | string };
    if (rep.ok) return nettoyer(j.text ?? '');
    derniere = typeof j.detail === 'string' ? j.detail : (j.detail?.message ?? String(rep.status));
    if (rep.status === 401) break; // clé refusée : inutile d'essayer l'autre modèle
  }
  throw new Error(`ElevenLabs : ${derniere}`);
}

/** Enregistrement WAV (16 kHz mono) → texte. `cle` = clé du service pour openai / elevenlabs. */
export async function transcrire(donnees: Uint8Array, o: { moteur: MoteurDictee; modele: 'base' | 'small'; langue: Langue; cle?: string }): Promise<string> {
  const wav = Buffer.from(donnees);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Enregistrement illisible.');
  if (wav.length > 24 * 1024 * 1024) throw new Error('Enregistrement trop long (12 minutes au plus).');
  if (o.moteur !== 'local') {
    if (!o.cle) throw new Error(`Pas de clé ${o.moteur === 'openai' ? 'OpenAI' : 'ElevenLabs'} active : Réglages → Services, ou choisis la dictée sur ce PC.`);
    return o.moteur === 'openai' ? transcrireOpenAI(wav, o.cle, o.langue) : transcrireElevenLabs(wav, o.cle, o.langue);
  }
  const f = path.join(os.tmpdir(), `lupo-dictee-${process.pid}-${Date.now()}.wav`);
  fs.writeFileSync(f, wav);
  try {
    return await transcrireLocal(f, o.modele, o.langue);
  } finally {
    fs.rmSync(f, { force: true });
  }
}
