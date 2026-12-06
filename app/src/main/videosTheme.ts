/**
 * Élan YouTube des thèmes du Radar : relevés gardés 12 h dans `<radar>/videos.json` (une recherche coûte 100 unités sur les
 * 10 000 du jour), avec les résumés Gemini déjà faits. Rien n'est cherché tout seul : seulement quand la fiche d'un thème le
 * demande (bouton, ou thème suivi ouvert).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ReponseVideosTheme, VideosTheme } from '../shared/api';
import { clesServicesEnv, lireReglagesFichier } from './reglages';
import { VERSION_ELAN, elanYoutube, resumerVideo } from './youtube';

const FRAICHEUR_MS = 12 * 3_600_000;
/** Relevés plus vieux que ça : effacés du fichier. */
const OUBLI_MS = 30 * 86_400_000;
const RESUMES_MAX = 200;

interface Fichier {
  themes: Record<string, VideosTheme>;
  resumes: Record<string, string>;
}

const cleDe = (cle: string) => cle.trim().toLowerCase();

function cles() {
  const env = clesServicesEnv(lireReglagesFichier());
  return { youtube: env.YOUTUBE_API_KEY || undefined, gemini: env.GEMINI_VIDEO_API_KEY || env.GEMINI_API_KEY || undefined };
}

export class VideosThemes {
  private enCours = new Map<string, Promise<VideosTheme>>();

  constructor(private dossier: string) {}

  private get chemin() {
    return path.join(this.dossier, 'videos.json');
  }

  private lire(): Fichier {
    try {
      const f = JSON.parse(fs.readFileSync(this.chemin, 'utf8')) as Partial<Fichier>;
      return { themes: f.themes ?? {}, resumes: f.resumes ?? {} };
    } catch {
      return { themes: {}, resumes: {} };
    }
  }

  private ecrire(f: Fichier) {
    const limite = Date.now() - OUBLI_MS;
    for (const [k, v] of Object.entries(f.themes)) if (v.releve < limite) delete f.themes[k];
    const ids = Object.keys(f.resumes);
    for (const id of ids.slice(0, Math.max(0, ids.length - RESUMES_MAX))) delete f.resumes[id];
    fs.mkdirSync(this.dossier, { recursive: true });
    fs.writeFileSync(this.chemin, JSON.stringify(f));
  }

  /** Résumés gardés pour les vidéos de ce relevé. */
  private resumesDe(f: Fichier, v: VideosTheme | null): Record<string, string> {
    const r: Record<string, string> = {};
    for (const x of v?.videos ?? []) if (f.resumes[x.id]) r[x.id] = f.resumes[x.id];
    return r;
  }

  async lireOuChercher(cle: string, chercher?: 'si-vieux' | 'forcer', jeux: string[] = []): Promise<ReponseVideosTheme> {
    const k = cles();
    const f = this.lire();
    let donnees: VideosTheme | null = f.themes[cleDe(cle)] ?? null;
    // Relevé d'avant le tri des vidéos hors sujet : comme s'il n'existait pas.
    if (donnees && donnees.version !== VERSION_ELAN) donnees = null;
    const vieux = !donnees || Date.now() - donnees.releve > FRAICHEUR_MS;
    if (chercher && k.youtube && (chercher === 'forcer' || vieux)) {
      let p = this.enCours.get(cleDe(cle));
      if (!p) {
        p = elanYoutube(k.youtube, cle, jeux).then((d) => ({ ...d, cle }));
        this.enCours.set(cleDe(cle), p);
      }
      try {
        donnees = await p;
      } finally {
        this.enCours.delete(cleDe(cle));
      }
      const g = this.lire();
      g.themes[cleDe(cle)] = donnees;
      this.ecrire(g);
    }
    return { cleYoutube: !!k.youtube, cleGemini: !!k.gemini, donnees, resumes: this.resumesDe(f, donnees) };
  }

  async resumer(video: string): Promise<string> {
    const f = this.lire();
    if (f.resumes[video]) return f.resumes[video];
    // Sans la ligne d'en-tête pour l'agent (« Vidéo https://… regardée par Gemini (modèle, …) : »).
    const texte = (await resumerVideo(cles(), video)).replace(/^Vidéo https:\S+ regardée par Gemini[^\n]*\n+/, '').trim();
    const g = this.lire();
    g.resumes[video] = texte;
    this.ecrire(g);
    return texte;
  }
}
