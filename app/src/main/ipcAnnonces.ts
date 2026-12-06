// Routes de l'onglet Statistiques → Annonces + rappels des dates prévues (notification la veille et le jour même).
import { ipcMain } from 'electron';
import type { DatePrevue, RappelAnnonce } from '../shared/annonces';
import {
  aDesAnnonces,
  ecrirePrevues,
  enregistrerNote,
  envoyerDescription,
  etatAnnonces,
  lireDescription,
  mettreEnJeu,
  oublierBrouillon,
  rappelsDus,
  retirerDuJeu,
  supprimerNote,
} from './annonces';
import { cleRobloxCompte } from './reglages';
import { envoyer, etat, projetOuvert } from './etat';
import { journaliser } from './journal';

function tour(): void {
  for (const p of etat.registre?.lire().filter((x) => x.existe) ?? []) {
    if (!aDesAnnonces(p.chemin)) continue;
    try {
      for (const r of rappelsDus(p.chemin)) envoyer('annonces:rappel', { projet: p.chemin, nom: p.nom, ...r } satisfies RappelAnnonce);
    } catch (e) {
      journaliser('main', 'avertissement', `Rappels des annonces de ${p.nom} : ${(e as Error).message}`);
    }
  }
}

let minuterie: NodeJS.Timeout | undefined;

export function brancherIpcAnnonces(): void {
  const h = ipcMain.handle.bind(ipcMain);
  const etatDe = (p: string) => etatAnnonces(p, !!cleRobloxCompte());
  h('annonces:etat', (_e, chemin: string) => etatDe(projetOuvert(chemin)));
  h('annonces:note', (_e, chemin: string, n: { id?: string; titre: string; lignes: string[] }) => {
    const p = projetOuvert(chemin);
    const id = enregistrerNote(p, { id: typeof n?.id === 'string' ? n.id : undefined, titre: String(n?.titre ?? ''), lignes: Array.isArray(n?.lignes) ? n.lignes : [] });
    return { id, etat: etatDe(p) };
  });
  h('annonces:supprimerNote', (_e, chemin: string, id: string) => {
    const p = projetOuvert(chemin);
    supprimerNote(p, String(id));
    return etatDe(p);
  });
  h('annonces:oublierBrouillon', (_e, chemin: string) => {
    const p = projetOuvert(chemin);
    oublierBrouillon(p);
    return etatDe(p);
  });
  h('annonces:mettreEnJeu', (_e, chemin: string, id: string) => {
    const p = projetOuvert(chemin);
    mettreEnJeu(p, String(id));
    return etatDe(p);
  });
  h('annonces:retirerDuJeu', (_e, chemin: string) => {
    const p = projetOuvert(chemin);
    retirerDuJeu(p);
    return etatDe(p);
  });
  h('annonces:description', (_e, chemin: string) => lireDescription(projetOuvert(chemin)));
  h('annonces:envoyerDescription', async (_e, chemin: string, d: { description: string; placeId: string; bloc: string; note?: string }) => {
    const p = projetOuvert(chemin);
    const cle = cleRobloxCompte();
    if (!cle) throw new Error('Pour changer la description : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
    await envoyerDescription(p, cle, d);
    journaliser('main', 'info', 'Description du jeu mise à jour (Quoi de neuf).');
    return etatDe(p);
  });
  h('annonces:prevues', (_e, chemin: string, prevues: DatePrevue[]) => {
    const p = projetOuvert(chemin);
    ecrirePrevues(p, prevues);
    return etatDe(p);
  });

  const test = process.env.LOGICIEL_TEST_RAPPELS;
  if (process.env.LOGICIEL_CAPTURE && !test) return;
  minuterie = setTimeout(
    function suivant() {
      try {
        tour();
      } catch (e) {
        journaliser('main', 'avertissement', `Rappels des annonces : ${(e as Error).message}`);
      }
      minuterie = setTimeout(suivant, 30 * 60_000);
    },
    test ? Number(test) || 0 : 60_000,
  );
}

export function arreterAnnonces(): void {
  clearTimeout(minuterie);
}
