import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CoupDeCoeur, CoupsDeCoeurRadar, CreateurRadar, Langue, LigneRadar } from '../shared/api';
import { demanderHaiku } from './claude';
import { binaireClaude, envClaude } from './compteClaude';
import type { RadarDistant } from './radarClient';

/**
 * Onglet « Coup de cœur » du Radar : top 50 des jeux sur lesquels surfer.
 * 1. Note automatique sur les chiffres du radar : monte vite en étant encore petit, peu de concurrence.
 *    Exclus d'office : pics de bots (> 60 %), moins de 100 ou plus de 20 000 joueurs, jeux des grands studios.
 * 2. Haiku lit le nom et la description des 100 meilleurs, garde les 50 plus intéressants
 *    (en tenant compte de « facile à refaire avec un agent ») et écrit une phrase pour chacun.
 * Calculé au plus une fois par jour, dans Lupo (compte / clé de l'utilisateur), gardé dans `coups-de-coeur.json`.
 */

const JOUR = 86_400_000;
const CANDIDATS = 100;
const TOP = 50;
const JOUEURS_MIN = 100;
const JOUEURS_MAX = 20_000;
/** Plus vieux que ça (h) : recalculé à l'ouverture de l'onglet. */
const FRAIS_H = 20;

interface Fichier {
  le: number;
  langue: Langue;
  candidats: number;
  jeux: { id: number; rang: number; raison: string; facilite: CoupDeCoeur['facilite'] }[];
}

/** Grand studio : 3 succès ou plus, ou un autre jeu déjà vu à 50 000 joueurs. */
const grandStudio = (c: CreateurRadar | undefined) => !!c && (c.succes >= 3 || c.record >= 50_000);

const borne = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

/** Note automatique (plus haut = meilleur coup de cœur) ; null = pas candidat. */
export function noteCoupDeCoeur(l: LigneRadar, maintenant: number): number | null {
  if (l.bots > 60 || l.joueurs < JOUEURS_MIN || l.joueurs > JOUEURS_MAX) return null;
  // Il faut un signe que ça monte.
  const monte = (l.croissance !== null && l.croissance > 0) || (l.elan !== null && l.elan >= 1.2) || (l.percer !== null && l.percer >= 10);
  if (!monte) return null;
  let n = 0;
  n += (l.percer ?? 0) * 2;
  if (l.croissance !== null) n += borne(l.croissance, -50, 300) / 10;
  if (l.elan !== null) n += (borne(l.elan, 0, 5) - 1) * 8;
  // Concurrence : peu de jeux semblables, et un n°1 qui ne prend pas toute la place.
  if (l.semblables !== null) n += l.semblables < 5 ? 10 : l.semblables < 20 ? 6 : l.semblables < 50 ? 2 : l.semblables >= 100 ? -6 : 0;
  if (l.partN1 !== null) n += l.partN1 >= 0.8 && (l.semblables ?? 0) > 0 ? -8 : l.partN1 < 0.5 ? 4 : 0;
  // Encore jeune = la vague commence.
  const jours = l.cree ? (maintenant - l.cree) / JOUR : 9999;
  n += jours < 30 ? 6 : jours < 90 ? 3 : jours > 365 ? -4 : 0;
  if (l.likes !== null) n += l.likes < 70 ? -5 : l.likes >= 85 ? 3 : 0;
  if (l.sponsorise) n -= 5; // ses joueurs viennent en partie de la pub
  return n;
}

/** Les meilleurs candidats d'après la note automatique. */
export function candidatsCoupDeCoeur(lignes: LigneRadar[], createurs: CreateurRadar[], nombre = CANDIDATS): LigneRadar[] {
  const parCle = new Map(createurs.map((c) => [c.cle, c]));
  const t = Date.now();
  return lignes
    .filter((l) => !grandStudio(parCle.get(l.createurCle)))
    .map((l) => ({ l, n: noteCoupDeCoeur(l, t) }))
    .filter((x): x is { l: LigneRadar; n: number } => x.n !== null)
    .sort((a, b) => b.n - a.n)
    .slice(0, nombre)
    .map((x) => x.l);
}

const SYSTEME =
  'Tu es un expert du marché des jeux Roblox. Tu aides un petit créateur (qui code avec un agent IA, seul ou presque) à choisir les jeux sur lesquels « surfer la vague » : sortir vite son propre jeu dans la même tendance, avec une vraie différence. Tu réponds uniquement en JSON.';

function question(jeux: { l: LigneRadar; description: string }[], langue: Langue): string {
  const t = Date.now();
  const lignes = jeux.map(({ l, description }) => ({
    id: l.id,
    nom: l.nom,
    genre: l.genre || undefined,
    joueurs: l.joueurs,
    age_jours: l.cree ? Math.round((t - l.cree) / JOUR) : undefined,
    croissance_7j: l.croissance !== null ? Math.round(l.croissance) : undefined,
    elan: l.elan !== null ? Math.round(l.elan * 10) / 10 : undefined,
    jeux_semblables: l.semblables ?? undefined,
    part_du_n1: l.partN1 !== null ? Math.round(l.partN1 * 100) : undefined,
    jaime_pct: l.likes !== null ? Math.round(l.likes) : undefined,
    description: description || undefined,
  }));
  return `Voici ${jeux.length} jeux Roblox repérés par un radar (déjà filtrés : en hausse, entre ${JOUEURS_MIN} et ${JOUEURS_MAX} joueurs, pas de grand studio, pas de bots probables).

${JSON.stringify(lignes)}

Choisis les ${TOP} meilleurs pour surfer la vague. Un bon choix :
- monte vite en étant encore petit (la vague commence, elle n'est pas passée) ;
- a peu de concurrence (peu de jeux semblables, ou un n°1 qui ne prend pas toute la place) ;
- est facile à refaire avec un agent IA : concept simple et clair (simulateur, obby, tycoon, clicker, jeu de manche court…), pas un gros jeu qui demande beaucoup de contenu, de 3D sur mesure ou de joueurs en même temps.
Écarte les jeux dont le concept repose sur une licence ou une marque (anime, film, youtuber), les copies sans idée, et ceux dont le nom ou la description ne disent rien d'utile si les chiffres ne compensent pas.

Réponds avec un tableau JSON de ${TOP} objets, du meilleur au moins bon, sans texte autour :
[{"id": 123, "facilite": "facile" | "moyen" | "dur", "raison": "une phrase de 140 caractères au plus"}]
La raison dit concrètement pourquoi ce jeu est une bonne vague (ce qui plaît, ce qui monte, la place à prendre)${langue === 'en' ? ' et est écrite en anglais' : ' et est écrite en français simple'}.`;
}

/** Lit le tableau JSON de la réponse de Haiku (tolère un bloc ```json ou du texte autour). */
function lireReponse(texte: string, connus: Set<number>): Fichier['jeux'] {
  const debut = texte.indexOf('[');
  const fin = texte.lastIndexOf(']');
  if (debut < 0 || fin < debut) throw new Error('Haiku n’a pas renvoyé de liste.');
  const brut = JSON.parse(texte.slice(debut, fin + 1)) as unknown;
  if (!Array.isArray(brut)) throw new Error('Haiku n’a pas renvoyé de liste.');
  const vus = new Set<number>();
  const res: Fichier['jeux'] = [];
  for (const x of brut as { id?: unknown; facilite?: unknown; raison?: unknown }[]) {
    const id = Number(x?.id);
    if (!connus.has(id) || vus.has(id)) continue; // id inventé ou en double
    vus.add(id);
    const facilite = x.facilite === 'facile' || x.facilite === 'dur' ? x.facilite : 'moyen';
    res.push({ id, rang: res.length + 1, facilite, raison: String(x.raison ?? '').trim().slice(0, 200) });
    if (res.length >= TOP) break;
  }
  if (res.length < 10) throw new Error('Haiku a renvoyé trop peu de jeux.');
  return res;
}

export class CoupsDeCoeur {
  private enCours: Promise<CoupsDeCoeurRadar> | null = null;
  private readonly fichier: string;

  constructor(
    private readonly dossier: string,
    private readonly radar: () => RadarDistant,
  ) {
    this.fichier = path.join(dossier, 'coups-de-coeur.json');
  }

  private lireFichier(): Fichier | null {
    try {
      const f = JSON.parse(fs.readFileSync(this.fichier, 'utf8')) as Fichier;
      return Array.isArray(f?.jeux) ? f : null;
    } catch {
      return null;
    }
  }

  /** Le top avec les chiffres les plus récents de chaque jeu (un jeu que le radar ne connaît plus est retiré). */
  private async versRadar(f: Fichier): Promise<CoupsDeCoeurRadar> {
    const parId = new Map((await this.radar().lignes(f.jeux.map((j) => j.id))).map((l) => [l.id, l]));
    const jeux = f.jeux.flatMap((j) => {
      const ligne = parId.get(j.id);
      return ligne ? [{ ligne, rang: j.rang, raison: j.raison, facilite: j.facilite }] : [];
    });
    return { le: f.le, langue: f.langue, candidats: f.candidats, jeux };
  }

  async lire(mode: 'lire' | 'si-vieux' | 'forcer', langue: Langue): Promise<CoupsDeCoeurRadar | null> {
    const f = this.lireFichier();
    const frais = !!f && f.langue === langue && Date.now() - f.le < FRAIS_H * 3_600_000;
    if (mode === 'lire' || (mode === 'si-vieux' && frais)) return f ? this.versRadar(f) : null;
    this.enCours ??= this.calculer(langue).finally(() => {
      this.enCours = null;
    });
    return this.enCours;
  }

  private async calculer(langue: Langue): Promise<CoupsDeCoeurRadar> {
    const radar = this.radar();
    const candidats = candidatsCoupDeCoeur(await radar.liste(), await radar.createurs());
    if (candidats.length < 10)
      throw new Error('Pas encore assez de jeux qui montent dans le radar : il lui faut quelques jours de relevés. Réessaie plus tard.');
    // Descriptions publiques (gratuit) : aide Haiku à juger le concept.
    const descriptions = new Map<number, string>();
    try {
      for (const d of await radar.detailsEnDirect(candidats.map((l) => l.id)))
        descriptions.set(d.id, (d.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300));
    } catch {
      /* sans description : Haiku juge sur le nom et les chiffres */
    }
    const { texte } = await demanderHaiku({
      cwd: this.dossier,
      env: envClaude(),
      binaire: binaireClaude(),
      systeme: SYSTEME,
      question: question(
        candidats.map((l) => ({ l, description: descriptions.get(l.id) ?? '' })),
        langue,
      ),
    });
    const jeux = lireReponse(texte, new Set(candidats.map((l) => l.id)));
    const f: Fichier = { le: Date.now(), langue, candidats: candidats.length, jeux };
    fs.writeFileSync(this.fichier, JSON.stringify(f));
    return this.versRadar(f);
  }
}
