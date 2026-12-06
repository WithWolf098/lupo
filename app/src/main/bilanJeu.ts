// Onglet « Jeu » : derniers résultats connus du projet (playtest, vérification de la map, scénarios).
// Gardés dans <projet>/.logiciel/bilan.json pour être revus après une relance de Lupo.
import path from 'node:path';
import type { BilanCarte, BilanJeu, BilanTest } from '../shared/api';
import { ecrireJson, lireJson } from './fichiersJson';
import { derniersResultats, listerScenarios } from './scenarios';

type Fichier = { playtest?: BilanTest; carte?: BilanCarte };

const cheminBilan = (projet: string) => path.join(projet, '.logiciel', 'bilan.json');
let signaler: (projet: string) => void = () => {};

/** `main.ts` : prévenir l'interface quand un résultat change. */
export function brancherBilan(f: (projet: string) => void): void {
  signaler = f;
}

function lire(projet: string): Fichier {
  const b = lireJson<Fichier>(cheminBilan(projet), {});
  return b && typeof b === 'object' ? b : {};
}

export function noterBilan<K extends keyof Fichier>(projet: string, cle: K, valeur: NonNullable<Fichier[K]>): void {
  const b = lire(projet);
  b[cle] = valeur;
  try {
    ecrireJson(cheminBilan(projet), b);
  } catch {
    // sans importance : le tableau de bord n'aura simplement pas ce résultat
  }
  signaler(projet);
}

export function bilanJeu(projet: string): BilanJeu {
  const res = derniersResultats(projet);
  let liste: string[] = [];
  try {
    liste = listerScenarios(projet);
  } catch {
    // pas de dossier Tests/
  }
  const b = lire(projet);
  return {
    playtest: b.playtest,
    carte: b.carte,
    scenarios: liste.map((fichier) => {
      const r = res[fichier];
      return r ? { fichier, reussi: r.reussi, date: r.date, message: r.message } : { fichier };
    }),
  };
}
