// Bloc « Erreurs des joueurs » (onglet Statistiques), vérification régulière (notification d'une nouvelle erreur)
// et bouton « Redémarrer les serveurs » après une publication.
import { ipcMain } from 'electron';
import type { ErreurJoueurs, ErreursJeu, EtatErreurs, RetraitErreur } from '../shared/stats';
import {
  FRAICHEUR_ERREURS_MS,
  ecrireErreursCache,
  erreursRevenues,
  lireErreursCache,
  lireRetraits,
  noterPublication,
  noterRetraits,
  releverErreurs,
} from './erreursJeu';
import { ErreurStats } from './statsJeu';
import { lireJeu } from './placeRoblox';
import { lirePlaces } from './placesProjet';
import { redemarrerServeursRoblox } from './roblox';
import { cleRobloxCompte } from './reglages';
import { cleProjet, envoyer, etat, projetOuvert } from './etat';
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
      neuves.push(...(await remettreRevenues(projet, cle, e)));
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

/** Remet dans la liste les erreurs « corrigées » que les joueurs ont encore. Un échec ici ne gâche pas le relevé. */
async function remettreRevenues(projet: string, cle: string, e: ErreursJeu): Promise<ErreurJoueurs[]> {
  try {
    const ids = await erreursRevenues(cle, e.universeId, lireRetraits(projet), e.erreurs);
    const retraits = lireRetraits(projet); // relu : l'utilisateur a pu changer la liste pendant la requête
    const revenues = ids.filter((id) => retraits[id]?.raison === 'corrigee');
    for (const id of revenues) noterRetraits(projet, [id], { ...retraits[id], revenueLe: new Date().toISOString() });
    return e.erreurs.filter((x) => revenues.includes(x.id)).map((x) => ({ ...x, revenue: true }));
  } catch (err) {
    journaliser('main', 'avertissement', `Erreurs corrigées non revérifiées : ${(err as Error).message}`);
    return [];
  }
}

/** Liste affichée (sans les erreurs retirées) et erreurs retirées. */
function trier(projet: string, e: ErreursJeu): { visibles: ErreurJoueurs[]; retirees: EtatErreurs['retirees'] } {
  const retraits = lireRetraits(projet);
  const visibles: ErreurJoueurs[] = [];
  const retirees: EtatErreurs['retirees'] = [];
  for (const x of e.erreurs) {
    const retrait = retraits[x.id];
    if (!retrait) visibles.push(x);
    else if (retrait.revenueLe) visibles.push({ ...x, revenue: true });
    else retirees.push({ ...x, retrait });
  }
  return { visibles, retirees };
}

/** Outil `erreurs_joueurs` des agents : lire la liste, ou en retirer des erreurs réglées. */
export async function erreursPourAgent(
  projet: string,
  d: { action: 'lister' | 'retirer'; ids?: string[]; raison?: 'corrigee' | 'rien'; note?: string },
): Promise<string> {
  // Le chemin tel que l'interface le connaît (elle le compare à celui de l'événement).
  const chemin = etat.registre?.lire().find((x) => cleProjet(x.chemin) === cleProjet(projet))?.chemin ?? projet;
  if (d.action === 'lister' && perime(lireErreursCache(chemin)))
    await relever(chemin).catch((err) => {
      if (!lireErreursCache(chemin)) throw err; // sinon : le dernier relevé suffit
    });
  const e = etatDe(chemin).erreurs;
  if (!e) throw new Error('Aucun relevé des erreurs des joueurs pour ce projet.');
  if (d.action === 'lister') {
    if (!e.erreurs.length) return `Aucune erreur à traiter chez les joueurs (${e.jours} derniers jours).`;
    return e.erreurs
      .map((x) => {
        const tags = [x.source, x.gravite, x.premiereVersion != null ? `depuis la v${x.premiereVersion}` : '', x.revenue ? 'REVENUE après une correction' : ''].filter(Boolean);
        return `id ${x.id} · ×${x.fois}${tags.length ? ` · ${tags.join(' · ')}` : ''}\n${x.message.slice(0, 500)}${x.trace ? `\nTrace :\n${x.trace.slice(0, 1200)}` : ''}`;
      })
      .join('\n\n');
  }
  const note = d.note?.trim().slice(0, 300);
  if (!d.ids?.length || !d.raison || !note) throw new Error('Pour retirer : donne ids, raison (« corrigee » ou « rien ») et note.');
  const connues = new Set(e.erreurs.map((x) => x.id));
  const ids = d.ids.filter((id) => connues.has(id));
  const inconnues = d.ids.filter((id) => !connues.has(id));
  if (ids.length) {
    noterRetraits(chemin, ids, { date: new Date().toISOString(), raison: d.raison, note } satisfies RetraitErreur);
    envoyer('erreurs:change', chemin);
  }
  if (!ids.length) throw new Error(`Aucune de ces erreurs n’est dans la liste : ${inconnues.join(', ')}. Vérifie les id avec action « lister ».`);
  return [
    `${ids.length} erreur(s) retirée(s) de la liste.`,
    inconnues.length ? `Pas dans la liste (ignorées) : ${inconnues.join(', ')}.` : '',
    d.raison === 'corrigee' ? 'La correction n’arrive chez les joueurs qu’après une publication ; si l’erreur continue ensuite, Lupo la remet dans la liste.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function etatDe(projet: string): EtatErreurs {
  const jeu = lireJeu(projet);
  let e = lireErreursCache(projet);
  if (e && e.universeId !== jeu?.universeId) e = null;
  const echec = echecs.get(projet);
  const manque = !jeu?.universeId ? 'jeu' : !cleRobloxCompte() ? 'cle' : echec?.permission ? 'permission' : null;
  const { visibles, retirees } = e ? trier(projet, e) : { visibles: [], retirees: [] };
  return { manque, erreurs: e && { ...e, erreurs: visibles }, retirees, ...(enCours.has(projet) ? { enCours: true } : {}), ...(echec ? { erreur: echec.texte } : {}) };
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
  noterPublication(projet);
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
  h('erreurs:retirer', (_e, chemin: string, id: string, retirer: boolean) => {
    const p = ouvert(chemin);
    noterRetraits(p, [String(id)], retirer ? { date: new Date().toISOString(), raison: 'main' } : null);
    envoyer('erreurs:change', p);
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
