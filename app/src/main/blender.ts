// Blender sans fenêtre : prépare l'aperçu 3D d'un modèle (GLB pour three.js + miniature rendue + infos).
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { InfosModele } from '../shared/api';
import { trouverBlender } from './services';
import { ressource } from './chemins';

const VERSION_SCRIPT = '6'; // à changer quand apercu.py change : les anciens aperçus sont refaits
const DELAI_MAX = 3 * 60 * 1000;

export interface Preparation {
  dossier: string;
  glb: string;
  miniature?: string;
  infos: InfosModele;
}

export interface InfosExport {
  objets: number;
  exclus: string[]; // « fonds » laissés de côté (sol géant…)
  triangles: number;
  taille: [number, number, number];
  cuits?: string[]; // objets dont les shaders ont été cuits dans une texture
  avertissements?: string[];
}

/** Résultat de modeliser.py : le contrôle (verifier_modele.py) peut manquer si le script de contrôle n'a pas pu tourner. */
export interface InfosModelisation {
  objets: number;
  triangles: number;
  taille?: [number, number, number];
  problemes?: string[]; // défauts à corriger (budget, sol, trous, normales, pièces qui flottent…)
  remarques?: string[]; // à juger (doublons, noms par défaut…)
}

interface Tache {
  priorite: number;
  lancer: () => Promise<void>;
}

export class Blender {
  private exe?: Promise<string | undefined>;
  private file: Tache[] = [];
  private occupe = false;
  private enCours = new Map<string, Promise<Preparation>>();
  private dernier = new Map<string, string>(); // fichier+scène → dossier de cache le plus récent

  constructor(private readonly cache: string) {
    this.nettoyer();
  }

  chemin(): Promise<string | undefined> {
    return (this.exe ??= trouverBlender());
  }

  /** Re-cherche Blender (après installation par exemple). */
  oublier(): void {
    this.exe = undefined;
  }

  /**
   * Prépare l'aperçu (ou le reprend du cache si le fichier n'a pas changé).
   * priorite : 1 = l'utilisateur regarde, 0 = miniature en arrière-plan.
   */
  async preparer(fichier: string, scene?: string, priorite = 1): Promise<Preparation> {
    const st = fs.statSync(fichier);
    const cle = createHash('sha1')
      .update([path.resolve(fichier).toLowerCase(), st.mtimeMs, st.size, scene ?? '', VERSION_SCRIPT].join('|'))
      .digest('hex')
      .slice(0, 16);
    const dossier = path.join(this.cache, cle);
    const deja = this.lireResultat(dossier);
    if (deja) return deja;

    let p = this.enCours.get(cle);
    if (!p) {
      p = this.enFile(priorite, () => this.lancer(fichier, dossier, scene)).finally(() => this.enCours.delete(cle));
      this.enCours.set(cle, p);
      // L'ancien aperçu de ce fichier ne sert plus.
      const id = `${path.resolve(fichier).toLowerCase()}|${scene ?? ''}`;
      void p.then(
        () => {
          const ancien = this.dernier.get(id);
          if (ancien && ancien !== dossier) fs.rm(ancien, { recursive: true, force: true }, () => {});
          this.dernier.set(id, dossier);
        },
        () => {},
      );
    }
    return p;
  }

  /** Ouvre le fichier dans Blender avec sa fenêtre (pour le retoucher à la main). */
  async ouvrir(fichier: string): Promise<void> {
    const exe = await this.chemin();
    if (!exe) throw new Error(MESSAGE_ABSENT);
    spawn(exe, [fichier], { detached: true, stdio: 'ignore' }).unref();
  }

  private lireResultat(dossier: string): Preparation | undefined {
    const glb = path.join(dossier, 'modele.glb');
    const fInfos = path.join(dossier, 'infos.json');
    if (!fs.existsSync(glb) || !fs.existsSync(fInfos)) return;
    try {
      const infos = JSON.parse(fs.readFileSync(fInfos, 'utf8')) as InfosModele;
      const mini = path.join(dossier, 'miniature.png');
      return { dossier, glb, miniature: fs.existsSync(mini) ? mini : undefined, infos };
    } catch {
      return;
    }
  }

  private enFile<T>(priorite: number, travail: () => Promise<T>): Promise<T> {
    return new Promise<T>((resoudre, rejeter) => {
      this.file.push({ priorite, lancer: () => travail().then(resoudre, rejeter) });
      this.suivante();
    });
  }

  /** Un seul Blender à la fois (il prend beaucoup de mémoire) ; les demandes de l'utilisateur passent avant les miniatures. */
  private suivante(): void {
    if (this.occupe || !this.file.length) return;
    this.file.sort((a, b) => b.priorite - a.priorite);
    const t = this.file.shift()!;
    this.occupe = true;
    void t.lancer().finally(() => {
      this.occupe = false;
      this.suivante();
    });
  }

  /** Exporte le modèle en FBX réglé pour Roblox (script export_roblox.py). Passe avant les miniatures. */
  exporterFbx(fichier: string, sortie: string, scene?: string, reglages?: string): Promise<InfosExport> {
    return this.enFile(1, async () => {
      const texte = await this.executer(
        'export_roblox.py',
        'EXPORT_ERREUR',
        fichier,
        ['--sortie', sortie, ...(reglages ? ['--reglages', reglages] : [])],
        scene,
      );
      const ligne = /EXPORT_OK (.+)/.exec(texte)?.[1];
      if (!ligne || !fs.existsSync(sortie)) throw new Error(`Blender n’a pas produit le FBX. ${texte.trim().split(/\r?\n/).slice(-2).join(' ')}`);
      return JSON.parse(ligne) as InfosExport;
    });
  }

  private async lancer(fichier: string, dossier: string, scene?: string): Promise<Preparation> {
    fs.rmSync(dossier, { recursive: true, force: true });
    fs.mkdirSync(dossier, { recursive: true });
    const sortie = await this.executer('apercu.py', 'APERCU_ERREUR', fichier, ['--sortie', dossier], scene);
    const r = this.lireResultat(dossier);
    if (!r) throw new Error(`Blender n’a pas produit l’aperçu. ${sortie.trim().split(/\r?\n/).slice(-2).join(' ')}`);
    return r;
  }

  /** Lance Blender sans fenêtre avec un script de `ressources/` ; renvoie ce qu'il a écrit. */
  /**
   * Bouton « Créer » (IA Blender) : exécute un script bpy écrit par Claude dans une scène vide et exporte le résultat
   * en .glb (+ .blend à côté). Passe avant les miniatures.
   */
  modeliser(script: string, sortie: string, signal?: AbortSignal): Promise<InfosModelisation> {
    return this.enFile(1, async () => {
      if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
      const texte = await this.executer('modeliser.py', 'MODELISER_ERREUR', undefined, ['--script', script, '--sortie', sortie], undefined, signal);
      const ligne = /MODELISER_OK (.+)/.exec(texte)?.[1];
      if (!ligne || !fs.existsSync(sortie)) throw new Error(`Blender n’a pas produit le modèle. ${texte.trim().split(/\r?\n/).slice(-2).join(' ')}`);
      return JSON.parse(ligne) as InfosModelisation;
    });
  }

  private async executer(
    nomScript: string,
    marqueErreur: string,
    fichier: string | undefined,
    options: string[],
    scene?: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const exe = await this.chemin();
    if (!exe) throw new Error(MESSAGE_ABSENT);
    const blend = !!fichier && path.extname(fichier).toLowerCase() === '.blend';
    // --factory-startup : sans les modules de l'utilisateur ; -Y : aucun script du fichier ne s'exécute tout seul.
    const args = [
      '-b',
      ...(blend && fichier ? [fichier] : []),
      '--factory-startup',
      '-Y',
      '--python-exit-code',
      '1',
      '--python',
      ressource(nomScript),
      '--',
      ...options,
    ];
    if (fichier && !blend) args.push('--entree', fichier);
    if (scene) args.push('--scene', scene);

    return new Promise<string>((resoudre, rejeter) => {
      execFile(exe, args, { windowsHide: true, timeout: DELAI_MAX, maxBuffer: 32 * 1024 * 1024, signal }, (err, stdout, stderr) => {
        const texte = `${stdout}\n${stderr}`;
        if (!err) return resoudre(texte);
        const msg = new RegExp(`${marqueErreur} (.+)`).exec(texte)?.[1];
        if (signal?.aborted) rejeter(new Error('Arrêté par l’utilisateur.'));
        else if (err.killed) rejeter(new Error('Blender a mis trop de temps (plus de 3 minutes).'));
        else rejeter(new Error(msg ? `Blender : ${msg}` : `Blender s’est arrêté (code ${err.code}). ${texte.trim().split(/\r?\n/).slice(-3).join(' ')}`));
      });
    });
  }

  /** Supprime les aperçus de plus de 14 jours. */
  private nettoyer(): void {
    try {
      fs.mkdirSync(this.cache, { recursive: true });
      const limite = Date.now() - 14 * 24 * 3600 * 1000;
      for (const d of fs.readdirSync(this.cache)) {
        const p = path.join(this.cache, d);
        if (fs.statSync(p).mtimeMs < limite) fs.rmSync(p, { recursive: true, force: true });
      }
    } catch {
      /* rien de grave */
    }
  }
}

const MESSAGE_ABSENT = 'Blender est introuvable sur ce PC. Installe-le (gratuit, blender.org), ou indique où il est dans les Réglages.';
