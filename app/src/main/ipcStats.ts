// Onglet Statistiques, outil `stats_jeu` des agents, et vérification régulière des baisses (notification).
import { ipcMain } from 'electron';
import type { BaisseStat, EtatStats, StatsJeu } from '../shared/stats';
import { baisses, jourDe, msDe, JOUR_MS } from '../shared/stats';
import { FRAICHEUR_MS, ErreurStats, ecrireStatsCache, etatStatsCache, lireStatsCache, releverStats, reperesProjet } from './statsJeu';
import { texteStats, type DemandeStatsAgent } from './statsAgent';
import { lireJeu } from './placeRoblox';
import { cleRobloxCompte } from './reglages';
import { envoyer, etat } from './etat';
import { journaliser } from './journal';

/** Alerte envoyée à l'interface (qui la traduit et affiche la notification). */
export interface AlerteStats {
  projet: string;
  nom: string;
  baisses: BaisseStat[];
}

const enCours = new Map<string, Promise<StatsJeu>>();
const progression = new Map<string, string>();
const erreurs = new Map<string, { texte: string; permission: boolean }>();

/** Relève les chiffres (un seul relevé à la fois par projet). Garde le cache si le relevé échoue. */
function relever(projet: string): Promise<StatsJeu> {
  const deja = enCours.get(projet);
  if (deja) return deja;
  const p = (async () => {
    const jeu = lireJeu(projet);
    if (!jeu?.universeId) throw new ErreurStats('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
    const cle = cleRobloxCompte();
    if (!cle) throw new ErreurStats('Pour lire les statistiques : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
    const ancien = lireStatsCache(projet);
    try {
      const st = await releverStats(cle, jeu, (fait, total) => {
        progression.set(projet, `${fait}/${total}`);
        envoyer('stats:progression', projet, `${fait}/${total}`);
      });
      if (ancien && ancien.universeId === st.universeId && ancien.alertes) st.alertes = ancien.alertes;
      ecrireStatsCache(projet, st);
      erreurs.delete(projet);
      verifierBaisses(projet, st);
      return st;
    } catch (e) {
      erreurs.set(projet, { texte: (e as Error).message, permission: e instanceof ErreurStats && e.permission });
      throw e;
    } finally {
      progression.delete(projet);
      enCours.delete(projet);
      envoyer('stats:progression', projet, null);
    }
  })();
  enCours.set(projet, p);
  return p;
}

const perime = (st: StatsJeu | null, age = FRAICHEUR_MS) => !st || Date.now() - Date.parse(st.date) > age;

function etatDe(projet: string): EtatStats {
  const e = etatStatsCache(projet, !!cleRobloxCompte());
  const err = erreurs.get(projet);
  if (err?.permission && !e.manque) e.manque = 'permission';
  if (err) e.erreur = err.texte;
  const pr = progression.get(projet);
  if (pr) e.enCours = pr;
  return e;
}

/** Baisse nette des joueurs ou du J1 → une notification, au plus une par semaine et par chiffre. */
function verifierBaisses(projet: string, st: StatsJeu) {
  const aujourdhui = jourDe(Date.now());
  const vues = st.alertes ?? {};
  const neuves = baisses(st).filter((b) => !vues[b.cle] || Date.now() - msDe(vues[b.cle]) >= 7 * JOUR_MS);
  if (!neuves.length) return;
  for (const b of neuves) vues[b.cle] = aujourdhui;
  st.alertes = vues;
  ecrireStatsCache(projet, st);
  const nom = etat.registre?.lire().find((p) => p.chemin === projet)?.nom ?? st.nom ?? '';
  envoyer('stats:alertes', { projet, nom, baisses: neuves } satisfies AlerteStats);
}

/** Texte de l'outil `stats_jeu` : relève si le cache a plus de 6 h. */
export async function statsPourAgent(projet: string, d: DemandeStatsAgent & { actualiser?: boolean }): Promise<string> {
  let st = lireStatsCache(projet);
  const jeu = lireJeu(projet);
  if (!jeu) throw new Error('Ce projet n’est relié à aucun jeu Roblox : demande à l’utilisateur de le relier (panneau Roblox de Lupo), ou utilise les chiffres de Creator Hub.');
  if (st?.universeId !== jeu.universeId) st = null;
  if (d.actualiser || perime(st)) {
    try {
      st = await relever(projet);
    } catch (e) {
      if (!st) throw e;
      // Relevé impossible : on donne le dernier connu, en le disant.
      return `⚠ Relevé impossible (${(e as Error).message}) : chiffres du ${st.date.slice(0, 10)}.\n\n${texteStats(st, reperesProjet(projet, st), d)}`;
    }
  }
  return texteStats(st!, reperesProjet(projet, st), d);
}

let minuterie: NodeJS.Timeout | undefined;

/** Toutes les 12 h (première fois 3 min après le lancement) : chiffres des jeux reliés relevés s'ils ont plus de 12 h, puis baisses vérifiées. */
async function tour() {
  if (!cleRobloxCompte()) return;
  const projets = etat.registre?.lire().filter((p) => p.existe) ?? [];
  for (const p of projets) {
    if (!lireJeu(p.chemin)?.universeId) continue;
    const st = lireStatsCache(p.chemin);
    if (!perime(st, 12 * 3_600_000)) continue;
    try {
      await relever(p.chemin);
    } catch (e) {
      // Refus de Roblox (jeu privé, clé sans droit…) : déjà affiché dans l'onglet Statistiques, pas dans le journal à chaque lancement.
      if (!(e instanceof ErreurStats)) journaliser('main', 'avertissement', `Statistiques de ${p.nom} : ${(e as Error).message}`);
    }
  }
}

export function brancherIpcStats(): void {
  const h = ipcMain.handle.bind(ipcMain);
  h('stats:etat', (_e, projet: string) => etatDe(String(projet)));
  h('stats:relever', async (_e, projet: string, forcer?: boolean) => {
    const p = String(projet);
    if (forcer || perime(lireStatsCache(p))) await relever(p).catch(() => {});
    return etatDe(p);
  });

  const test = process.env.LOGICIEL_TEST_STATS;
  if (process.env.LOGICIEL_CAPTURE && !test) return;
  const lancer = () => void tour().catch((e) => journaliser('main', 'avertissement', `Statistiques : ${(e as Error).message}`));
  minuterie = setTimeout(
    function suivant() {
      lancer();
      minuterie = setTimeout(suivant, 12 * 3_600_000);
    },
    test ? Number(test) || 0 : 3 * 60_000,
  );
}

export function arreterStats(): void {
  clearTimeout(minuterie);
}
