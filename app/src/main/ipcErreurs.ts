// Bloc « Erreurs des joueurs » (onglet Statistiques), vérification régulière (notification d'une nouvelle erreur)
// et bouton « Redémarrer les serveurs » après une publication.
import { ipcMain } from 'electron';
import type { ErreurJoueurs, ErreursJeu, EtatErreurs } from '../shared/stats';
import { FRAICHEUR_ERREURS_MS, ecrireErreursCache, lireErreursCache, releverErreurs } from './erreursJeu';
import { ErreurStats } from './statsJeu';
import { lireJeu } from './placeRoblox';
import { lirePlaces } from './placesProjet';
import { redemarrerServeursRoblox } from './roblox';
import { cleRobloxCompte } from './reglages';
import { envoyer, etat, projetOuvert } from './etat';
import { journaliser } from './journal';

/** Alerte envoyée à l'interface (qui la traduit et affiche la notification). */
export interface AlerteErreurs {
  projet: string;
  nom: string;
  erreurs: ErreurJoueurs[];
}

const enCours = new Map<string, Promise<ErreursJeu>>();
const echecs = new Map<string, { texte: string; permission: boolean }>();

/** Place de départ : celle de la liste des places, sinon celle du jeu relié. */
function placeDepart(projet: string, placeJeu: string): string | undefined {
  const places = lirePlaces(projet);
  const id = places ? (places.find((p) => p.depart) ?? places[0])?.placeId : placeJeu;
  return id && id !== '0' ? id : undefined;
}

function relever(projet: string): Promise<ErreursJeu> {
  const deja = enCours.get(projet);
  if (deja) return deja;
  const p = (async () => {
    const jeu = lireJeu(projet);
    if (!jeu?.universeId) throw new ErreurStats('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
    const cle = cleRobloxCompte();
    if (!cle) throw new ErreurStats('Pour lire les erreurs : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
    envoyer('erreurs:change', projet);
    try {
      const e = await releverErreurs(cle, { universeId: jeu.universeId, placeId: placeDepart(projet, jeu.placeId) }, lireErreursCache(projet));
      ecrireErreursCache(projet, e);
      echecs.delete(projet);
      const neuves = e.erreurs.filter((x) => x.nouvelle);
      if (neuves.length) {
        const nom = etat.registre?.lire().find((x) => x.chemin === projet)?.nom ?? jeu.nom ?? '';
        envoyer('erreurs:alertes', { projet, nom, erreurs: neuves } satisfies AlerteErreurs);
      }
      return e;
    } catch (e) {
      echecs.set(projet, { texte: (e as Error).message, permission: e instanceof ErreurStats && e.permission });
      throw e;
    } finally {
      enCours.delete(projet);
      envoyer('erreurs:change', projet);
    }
  })();
  enCours.set(projet, p);
  return p;
}

function etatDe(projet: string): EtatErreurs {
  const jeu = lireJeu(projet);
  let e = lireErreursCache(projet);
  if (e && e.universeId !== jeu?.universeId) e = null;
  const echec = echecs.get(projet);
  const manque = !jeu?.universeId ? 'jeu' : !cleRobloxCompte() ? 'cle' : echec?.permission ? 'permission' : null;
  return { manque, erreurs: e, ...(enCours.has(projet) ? { enCours: true } : {}), ...(echec ? { erreur: echec.texte } : {}) };
}

const perime = (e: ErreursJeu | null, age = FRAICHEUR_ERREURS_MS) => !e || Date.now() - Date.parse(e.date) > age;

/** Toutes les 30 min : erreurs des jeux reliés (une notification par erreur nouvelle). */
async function tour() {
  if (!cleRobloxCompte()) return;
  for (const p of etat.registre?.lire().filter((x) => x.existe) ?? []) {
    if (!lireJeu(p.chemin)?.universeId || !perime(lireErreursCache(p.chemin), 25 * 60_000)) continue;
    try {
      await relever(p.chemin);
    } catch (e) {
      if (!(e instanceof ErreurStats)) journaliser('main', 'avertissement', `Erreurs des joueurs de ${p.nom} : ${(e as Error).message}`);
    }
  }
}

const apres = new Map<string, NodeJS.Timeout[]>();

/** Après une publication : erreurs relues 20 min puis 1 h plus tard (les nouveaux serveurs ont eu des joueurs). */
export function surveillerApresPublication(projet: string): void {
  if (process.env.LOGICIEL_CAPTURE && !process.env.LOGICIEL_TEST_ERREURS) return;
  for (const m of apres.get(projet) ?? []) clearTimeout(m);
  apres.set(
    projet,
    [20, 60].map((min) => setTimeout(() => void relever(projet).catch(() => {}), min * 60_000)),
  );
}

let minuterie: NodeJS.Timeout | undefined;

export function brancherIpcErreurs(): void {
  const h = ipcMain.handle.bind(ipcMain);
  // Le chemin tel que l'interface le connaît (les événements `erreurs:change` le comparent à `projet.chemin`).
  const ouvert = (chemin: string) => (projetOuvert(chemin), String(chemin));
  h('erreurs:etat', (_e, chemin: string) => etatDe(ouvert(chemin)));
  h('erreurs:relever', async (_e, chemin: string, forcer?: boolean) => {
    const p = ouvert(chemin);
    if (forcer || perime(lireErreursCache(p))) await relever(p).catch(() => {});
    return etatDe(p);
  });
  h('jeu:redemarrerServeurs', async (_e, chemin: string) => {
    const p = projetOuvert(chemin);
    const jeu = lireJeu(p);
    if (!jeu?.universeId) throw new Error('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
    const cle = cleRobloxCompte();
    if (!cle) throw new Error('Pour redémarrer les serveurs : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
    await redemarrerServeursRoblox(cle, jeu.universeId, 10);
    journaliser('main', 'info', `Serveurs de ${jeu.nom ?? jeu.universeId} redémarrés en douceur (10 min).`);
  });

  const test = process.env.LOGICIEL_TEST_ERREURS;
  if (process.env.LOGICIEL_CAPTURE && !test) return;
  const lancer = () => void tour().catch((e) => journaliser('main', 'avertissement', `Erreurs des joueurs : ${(e as Error).message}`));
  minuterie = setTimeout(
    function suivant() {
      lancer();
      minuterie = setTimeout(suivant, 30 * 60_000);
    },
    test ? Number(test) || 0 : 4 * 60_000,
  );
}

export function arreterErreurs(): void {
  clearTimeout(minuterie);
  for (const l of apres.values()) for (const m of l) clearTimeout(m);
}
