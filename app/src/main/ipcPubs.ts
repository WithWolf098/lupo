// Onglet Statistiques → Pubs : pubs sponsorisées et miniatures du jeu publié.
import { dialog, ipcMain } from 'electron';
import type { EtatPubs, PubsJeu } from '../shared/pubs';
import { ecrirePubsCache, images, lirePubsCache, releverPubs, textePubs } from './pubsJeu';
import { ajouterAccueil, ajouterPage, lireMiniatures, reglerPage, reglerRotation, supprimerAccueil } from './miniaturesJeu';
import { etat } from './etat';
import { ErreurStats, FRAICHEUR_MS } from './statsJeu';
import { lireJeu } from './placeRoblox';
import { cleRobloxCompte } from './reglages';

const enCours = new Map<string, Promise<PubsJeu>>();
const erreurs = new Map<string, { texte: string; permission: boolean }>();

function relever(projet: string): Promise<PubsJeu> {
  const deja = enCours.get(projet);
  if (deja) return deja;
  const p = (async () => {
    const jeu = lireJeu(projet);
    const cle = cleRobloxCompte();
    if (!jeu?.universeId || !cle) throw new ErreurStats('Pas de jeu relié ou pas de clé Roblox.');
    try {
      const r = await releverPubs(cle, jeu.universeId);
      ecrirePubsCache(projet, r);
      erreurs.delete(projet);
      return r;
    } catch (e) {
      erreurs.set(projet, { texte: (e as Error).message, permission: e instanceof ErreurStats && e.permission });
      throw e;
    } finally {
      enCours.delete(projet);
    }
  })();
  enCours.set(projet, p);
  return p;
}

function etatDe(projet: string): EtatPubs {
  const jeu = lireJeu(projet);
  let pubs = lirePubsCache(projet);
  if (pubs && pubs.universeId !== jeu?.universeId) pubs = null;
  const e: EtatPubs = { pubs };
  if (!jeu?.universeId) e.manque = 'jeu';
  else if (!cleRobloxCompte()) e.manque = 'cle';
  const err = erreurs.get(projet);
  if (err?.permission && !e.manque) e.manque = 'permission';
  if (err) e.erreur = err.texte;
  if (enCours.has(projet)) e.enCours = true;
  return e;
}

const perime = (p: PubsJeu | null) => !p || Date.now() - Date.parse(p.date) > FRAICHEUR_MS;

/** Pour un agent : les chiffres en texte, ou une image du relevé (seulement celles de ce jeu). */
export async function pubsPourAgent(projet: string, image?: string): Promise<{ texte: string; image?: string }> {
  jeuEtCle(projet);
  let p = etatDe(projet).pubs;
  let avis = '';
  if (perime(p)) {
    try {
      p = await relever(projet);
    } catch (e) {
      if (!p) throw e;
      avis = `⚠ Relevé impossible (${(e as Error).message}) : derniers chiffres connus.\n`;
    }
  }
  if (!p) throw new Error('Aucun relevé.');
  if (!image) return { texte: avis + textePubs(p) };
  if (![...p.miniatures.map((m) => m.id), ...p.pubs.map((x) => x.imageId)].includes(image)) throw new Error(`Aucune image « ${image} » dans ce relevé : relis la liste.`);
  const url = (await images([image], '768x432')).get(image); // les adresses gardées dans le relevé expirent
  if (!url) throw new Error('Roblox ne donne pas cette image (en modération, supprimée ou réseau coupé).');
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Image illisible (${r.status}).`);
  return { texte: `Image ${image}`, image: `data:image/png;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}` };
}

/** Jeu relié + clé, ou erreur lisible. */
function jeuEtCle(projet: string): { cle: string; universeId: string; placeId?: string } {
  const jeu = lireJeu(projet);
  if (!jeu?.universeId) throw new Error('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
  const cle = cleRobloxCompte();
  if (!cle) throw new Error('Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
  return { cle, universeId: jeu.universeId, placeId: jeu.placeId };
}

export function brancherIpcPubs(): void {
  // Changer les miniatures (page d'accueil + page du jeu).
  ipcMain.handle('miniatures:lire', (_e, projet: string) => {
    const j = jeuEtCle(String(projet));
    return lireMiniatures(j.cle, j.universeId, j.placeId);
  });
  ipcMain.handle('miniatures:rotation', async (_e, projet: string, ids: string[]) => {
    const j = jeuEtCle(String(projet));
    await reglerRotation(j.cle, j.universeId, (ids ?? []).map(String));
    return lireMiniatures(j.cle, j.universeId, j.placeId);
  });
  ipcMain.handle('miniatures:supprimer', async (_e, projet: string, id: string) => {
    const j = jeuEtCle(String(projet));
    await supprimerAccueil(j.cle, j.universeId, String(id));
    return lireMiniatures(j.cle, j.universeId, j.placeId);
  });
  ipcMain.handle('miniatures:page', async (_e, projet: string, ids: string[]) => {
    const j = jeuEtCle(String(projet));
    if (!j.placeId) throw new Error('Numéro de place inconnu : relie le projet à son jeu (panneau Roblox).');
    await reglerPage(j.cle, j.placeId, (ids ?? []).map(String));
    return lireMiniatures(j.cle, j.universeId, j.placeId);
  });
  ipcMain.handle('miniatures:ajouter', async (_e, projet: string, ou: 'accueil' | 'page') => {
    const p = String(projet);
    const j = jeuEtCle(p);
    const c = await dialog.showOpenDialog(etat.fenetre!, {
      title: ou === 'accueil' ? 'Miniature pour la page d’accueil (16:9)' : 'Image pour la page du jeu (16:9)',
      defaultPath: p,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }],
      properties: ['openFile'],
    });
    const f = c.filePaths[0];
    if (c.canceled || !f) return null;
    let pleine = false;
    if (ou === 'accueil') pleine = (await ajouterAccueil(j.cle, j.universeId, f)).pleine;
    else {
      if (!j.placeId) throw new Error('Numéro de place inconnu : relie le projet à son jeu (panneau Roblox).');
      await ajouterPage(j.cle, j.placeId, f);
    }
    return { pleine, miniatures: await lireMiniatures(j.cle, j.universeId, j.placeId) };
  });

  ipcMain.handle('pubs:etat', (_e, projet: string) => etatDe(String(projet)));
  ipcMain.handle('pubs:relever', async (_e, projet: string, forcer?: boolean) => {
    const p = String(projet);
    const e = etatDe(p);
    if (e.manque === 'jeu' || e.manque === 'cle') return e;
    if (forcer || perime(e.pubs)) await relever(p).catch(() => {});
    return etatDe(p);
  });
}
