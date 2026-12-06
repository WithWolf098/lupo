// Scénarios de test rejouables (fichiers `Tests/<nom>.scenario.json` du projet) : les actions d'un
// vrai joueur simulées dans Studio (touches, clics, texte tapé, déplacement), des vérifications côté
// serveur ou client, un ou plusieurs joueurs, un appareil simulé (téléphone, tablette, console).
// Ce fichier lit et vérifie un scénario, et le traduit pour le plugin Lupo (étapes simples + un
// module Luau avec le code des vérifications). Le déroulé est dans ressources/plugin-studio/Lupo.luau.
import fs from 'node:fs';
import path from 'node:path';
import { sansAccents } from '../shared/texte';
import { ecrireJson, lireJson } from './fichiersJson';

export const DOSSIER_TESTS = 'Tests';
export const EXTENSION_SCENARIO = '.scenario.json';

export type TypeEtape = 'attendre' | 'touche' | 'clic' | 'taper' | 'aller' | 'code' | 'verifier' | 'attendre_que' | 'audit';

/** Étape telle que le plugin la reçoit. */
export interface EtapeScenario {
  i: number;
  type: TypeEtape;
  joueur: number;
  nom?: string;
  cote?: 'serveur' | 'client';
  [cle: string]: unknown;
}

export interface ScenarioPret {
  nom: string;
  fichier?: string;
  joueurs: number;
  appareil?: string;
  orientation?: 'paysage' | 'portrait';
  duree?: number;
  attente?: number;
  etapes: EtapeScenario[];
  /** Module Luau `return { [i] = function(lupo) … end }` (étapes code / verifier / attendre_que). */
  codeScenario?: string;
  /** Texte court de chaque étape, pour le compte rendu (index = i - 1). */
  libelles: string[];
}

/** Noms simples → appareils du simulateur de Studio (StudioDeviceSimulatorService). */
const APPAREILS: Record<string, string> = {
  telephone: 'iphone_14',
  iphone: 'iphone_14',
  android: 'samsung_galaxy_a16',
  petit_telephone: 'iphone_7',
  grand_telephone: 'iphone_16_pro_max',
  tablette: 'ipad_10th_generation',
  ipad: 'ipad_10th_generation',
  console: 'xbox',
  xbox: 'xbox',
  playstation: 'ps5',
  pc: 'average_windows',
  ordinateur: 'average_windows',
  mac: 'average_macbook',
  casque: 'meta_quest_3',
};

export function appareilStudio(nom: string | undefined): string | undefined {
  if (!nom?.trim()) return undefined;
  const cle = sansAccents(nom.trim().toLowerCase()).replace(/[\s-]+/g, '_');
  return APPAREILS[cle] ?? nom.trim();
}

const TOUCHES: Record<string, string> = {
  espace: 'Space',
  space: 'Space',
  saut: 'Space',
  entree: 'Return',
  enter: 'Return',
  return: 'Return',
  maj: 'LeftShift',
  shift: 'LeftShift',
  ctrl: 'LeftControl',
  control: 'LeftControl',
  alt: 'LeftAlt',
  tab: 'Tab',
  echap: 'Escape',
  escape: 'Escape',
  esc: 'Escape',
  haut: 'Up',
  up: 'Up',
  bas: 'Down',
  down: 'Down',
  gauche: 'Left',
  left: 'Left',
  droite: 'Right',
  right: 'Right',
  retour: 'Backspace',
  backspace: 'Backspace',
  suppr: 'Delete',
  delete: 'Delete',
  '0': 'Zero',
  '1': 'One',
  '2': 'Two',
  '3': 'Three',
  '4': 'Four',
  '5': 'Five',
  '6': 'Six',
  '7': 'Seven',
  '8': 'Eight',
  '9': 'Nine',
};

/** « w », « espace », « Maj » → nom de Enum.KeyCode (le plugin refuse les noms inconnus). */
export function nomTouche(t: string): string {
  const k = String(t).trim();
  const alias = TOUCHES[sansAccents(k.toLowerCase())];
  if (alias) return alias;
  if (/^[a-z]$/i.test(k) || /^f\d{1,2}$/i.test(k)) return k.toUpperCase();
  return k;
}

const nombre = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const texte = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);
const court = (t: string, n = 80) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function position(v: unknown, taille: number): number[] | undefined {
  if (!Array.isArray(v) || v.length !== taille || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return undefined;
  return v as number[];
}

/** Vérifie et traduit un scénario (objet JSON) ; erreur lisible par l'agent sinon. */
export function preparerScenario(brut: unknown, fichier?: string): ScenarioPret {
  const ici = fichier ? ` (${fichier})` : '';
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) throw new Error(`Scénario illisible${ici} : il faut un objet JSON avec « etapes ».`);
  const s = brut as Record<string, unknown>;
  const joueurs = Math.round(nombre(s.joueurs) ?? 1);
  if (joueurs < 1 || joueurs > 4) throw new Error(`Scénario${ici} : « joueurs » va de 1 à 4.`);
  if (!Array.isArray(s.etapes) || s.etapes.length === 0) throw new Error(`Scénario${ici} : « etapes » doit être une liste non vide.`);
  if (s.etapes.length > 200) throw new Error(`Scénario${ici} : 200 étapes au maximum.`);
  const orientation =
    s.orientation === 'portrait' ? 'portrait' : s.orientation === undefined || s.orientation === 'paysage' ? (s.orientation as 'paysage' | undefined) : null;
  if (orientation === null) throw new Error(`Scénario${ici} : « orientation » vaut « paysage » ou « portrait ».`);

  const etapes: EtapeScenario[] = [];
  const libelles: string[] = [];
  const fonctions: string[] = [];
  s.etapes.forEach((brute, index) => {
    const i = index + 1;
    const ou = `Étape ${i}${ici}`;
    if (!brute || typeof brute !== 'object' || Array.isArray(brute)) throw new Error(`${ou} : il faut un objet, ex. { "touche": "W", "pendant": 1 }.`);
    const e = brute as Record<string, unknown>;
    const joueur = Math.round(nombre(e.joueur) ?? 1);
    if (joueur < 1 || joueur > joueurs)
      throw new Error(`${ou} : « joueur » ${joueur} n'existe pas (le scénario a ${joueurs} joueur(s) : mets « joueurs » plus haut).`);
    const nom = texte(e.nom);
    const base = { i, joueur, ...(nom ? { nom: court(nom, 80) } : {}) };
    const qui = joueurs > 1 ? `[joueur ${joueur}] ` : '';
    const cote = e.cote === 'client' ? 'client' : e.cote === undefined || e.cote === 'serveur' ? 'serveur' : null;
    if (cote === null) throw new Error(`${ou} : « cote » vaut « serveur » ou « client ».`);

    let etape: EtapeScenario;
    let libelle: string;
    // « attendre » est aussi une option du clic (attente de l'objet) : testé en dernier.
    if (e.touche !== undefined || e.touches !== undefined) {
      const liste = ([] as unknown[])
        .concat(e.touches ?? e.touche)
        .map((t) => nomTouche(String(t)))
        .filter(Boolean);
      if (!liste.length || liste.length > 6) throw new Error(`${ou} : « touche » = un nom (« W ») ou « touches » = une liste (["LeftShift", "W"]).`);
      const pendant = Math.min(30, Math.max(0, nombre(e.pendant) ?? nombre(e.duree) ?? 0.1));
      const fois = Math.min(50, Math.max(1, Math.round(nombre(e.fois) ?? 1)));
      etape = { ...base, type: 'touche', touches: liste, pendant, fois };
      libelle = `${qui}touche ${liste.join('+')}${fois > 1 ? ` ×${fois}` : ''}${pendant > 0.15 ? ` pendant ${pendant} s` : ''}`;
    } else if (e.clic !== undefined) {
      const cible = texte(e.clic) ?? position(e.clic, 2);
      if (!cible)
        throw new Error(
          `${ou} : « clic » = chemin d'un objet de l'interface (« Boutique.Acheter », depuis PlayerGui) ou position à l'écran [x, y] (0 à 1 = fraction de l'écran, sinon pixels).`,
        );
      const bouton = e.bouton === 'droit' || e.bouton === 'milieu' ? e.bouton : 'gauche';
      etape = { ...base, type: 'clic', cible, bouton, attendre: Math.min(60, Math.max(0, nombre(e.attendre) ?? nombre(e.delai) ?? 5)) };
      libelle = `${qui}clic${bouton !== 'gauche' ? ` ${bouton}` : ''} ${typeof cible === 'string' ? `« ${cible} »` : `à [${cible.join(', ')}]`}`;
    } else if (e.taper !== undefined) {
      if (typeof e.taper !== 'string') throw new Error(`${ou} : « taper » = le texte à taper.`);
      const dans = texte(e.dans);
      etape = {
        ...base,
        type: 'taper',
        texte: e.taper.slice(0, 500),
        dans,
        entree: e.entree === true,
        attendre: Math.min(60, Math.max(0, nombre(e.delai) ?? 5)),
      };
      libelle = `${qui}taper « ${court(e.taper, 40)} »${dans ? ` dans « ${dans} »` : ''}${e.entree === true ? ' + Entrée' : ''}`;
    } else if (e.aller !== undefined) {
      const vers = texte(e.aller) ?? position(e.aller, 3);
      if (!vers) throw new Error(`${ou} : « aller » = [x, y, z] ou chemin d'un objet du jeu (« Workspace.Boutique.Comptoir »).`);
      etape = { ...base, type: 'aller', vers, delai: Math.min(60, Math.max(1, nombre(e.delai) ?? 10)) };
      libelle = `${qui}aller ${typeof vers === 'string' ? `vers « ${vers} »` : `à [${vers.join(', ')}]`}`;
    } else if (e.verifier !== undefined || e.attendre_que !== undefined) {
      const expression = texte(e.verifier) ?? texte(e.attendre_que);
      if (!expression) throw new Error(`${ou} : « verifier » / « attendre_que » = une expression Luau, ex. "lupo.joueur(1).leaderstats.Pieces.Value >= 10".`);
      const type = e.verifier !== undefined ? 'verifier' : 'attendre_que';
      etape = {
        ...base,
        type,
        cote,
        expression: court(expression, 200),
        message: texte(e.message)?.slice(0, 300),
        ...(type === 'attendre_que' ? { delai: Math.min(120, Math.max(0, nombre(e.delai) ?? 10)) } : {}),
      };
      fonctions.push(`\t[${i}] = function(lupo)\n\t\treturn (${expression})\n\tend,`);
      libelle = `${cote === 'client' ? qui : ''}${type === 'verifier' ? 'vérifier' : 'attendre que'} « ${court(expression, 70)} »${cote === 'client' ? ' (client)' : ''}`;
    } else if (e.code !== undefined) {
      const code = texte(e.code);
      if (!code) throw new Error(`${ou} : « code » = du Luau (lupo.verifier, lupo.joueur(1)…).`);
      etape = { ...base, type: 'code', cote };
      fonctions.push(`\t[${i}] = function(lupo)\n${code}\n\tend,`);
      libelle = `${cote === 'client' ? qui : ''}code ${cote}${nom ? '' : ` « ${court(code.replace(/\s+/g, ' '), 50)} »`}`;
    } else if (e.audit_interface === true || e.audit === true) {
      etape = { ...base, type: 'audit' };
      libelle = `${qui}examiner l'interface`;
    } else if (typeof e.attendre === 'number') {
      const secondes = Math.min(120, Math.max(0, e.attendre));
      etape = { ...base, type: 'attendre', secondes };
      libelle = `attendre ${secondes} s`;
    } else {
      throw new Error(
        `${ou} : action inconnue (${Object.keys(e).join(', ') || 'vide'}). Actions : attendre, touche / touches, clic, taper, aller, verifier, attendre_que, code, audit_interface.`,
      );
    }
    etapes.push(etape);
    libelles.push(nom ? `${nom} — ${libelle}` : libelle);
  });

  const nom = texte(s.nom) ?? (fichier ? path.basename(fichier, EXTENSION_SCENARIO) : 'Scénario');
  return {
    nom: court(nom, 100),
    fichier,
    joueurs,
    appareil: appareilStudio(texte(s.appareil)),
    orientation,
    duree: nombre(s.duree),
    attente: nombre(s.attente),
    etapes,
    libelles,
    codeScenario: fonctions.length
      ? `-- Code du scénario « ${court(nom, 60).replace(/[\r\n]/g, ' ')} » (posé par Lupo le temps du test)\nreturn {\n${fonctions.join('\n')}\n}\n`
      : undefined,
  };
}

/** Durée raisonnable d'un scénario (s) : ses attentes et actions + une marge. */
export function dureeEstimee(sc: ScenarioPret): number {
  let t = 20;
  for (const e of sc.etapes) {
    if (e.type === 'attendre') t += Number(e.secondes) || 0;
    else if (e.type === 'touche') t += (Number(e.pendant) || 0.1) * (Number(e.fois) || 1) + 0.5;
    else if (e.type === 'aller' || e.type === 'attendre_que') t += Number(e.delai) || 10;
    else t += 2;
  }
  return Math.min(300, Math.ceil(t));
}

/** Chemin d'un scénario : « achat » → Tests/achat.scenario.json ; toujours dans le projet. */
export function cheminScenario(projet: string, ref: string): string {
  let r = ref.trim().replace(/\\/g, '/');
  if (!r.includes('/') && !r.endsWith('.json')) r = `${DOSSIER_TESTS}/${r}${EXTENSION_SCENARIO}`;
  const complet = path.resolve(projet, r);
  const rel = path.relative(projet, complet);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Le scénario doit être dans le projet : ${ref}`);
  return complet;
}

export function relatif(projet: string, chemin: string): string {
  return path.relative(projet, chemin).replace(/\\/g, '/');
}

export function lireScenario(projet: string, ref: string): { brut: unknown; fichier: string } {
  const chemin = cheminScenario(projet, ref);
  const fichier = relatif(projet, chemin);
  if (!fs.existsSync(chemin)) {
    const liste = listerScenarios(projet);
    throw new Error(
      `Scénario introuvable : ${fichier}.${liste.length ? ` Scénarios du projet : ${liste.join(', ')}` : ` Aucun scénario dans ${DOSSIER_TESTS}/.`}`,
    );
  }
  try {
    return { brut: JSON.parse(fs.readFileSync(chemin, 'utf8').replace(/^﻿/, '')), fichier };
  } catch (e) {
    throw new Error(`${fichier} n'est pas un JSON valide : ${(e as Error).message}`);
  }
}

/** Scénarios du dossier Tests/ (et ses sous-dossiers), chemins relatifs au projet. */
export function listerScenarios(projet: string): string[] {
  const racine = path.join(projet, DOSSIER_TESTS);
  const liste: string[] = [];
  const parcourir = (dossier: string, profondeur: number) => {
    let entrees: fs.Dirent[] = [];
    try {
      entrees = fs.readdirSync(dossier, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entrees) {
      const p = path.join(dossier, e.name);
      if (e.isDirectory() && profondeur < 3 && !e.name.startsWith('.')) parcourir(p, profondeur + 1);
      else if (e.isFile() && e.name.endsWith(EXTENSION_SCENARIO)) liste.push(relatif(projet, p));
    }
  };
  parcourir(racine, 0);
  return liste.sort();
}

/** Enregistre un scénario donné en entier par l'agent ; renvoie son chemin relatif. */
export function enregistrerScenario(projet: string, brut: unknown, ou: string | true): string {
  const sc = brut as { nom?: unknown };
  const base =
    typeof ou === 'string' && ou.trim()
      ? ou
      : sansAccents(String(sc.nom ?? 'scenario'))
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 60) || 'scenario';
  let chemin = cheminScenario(projet, base);
  if (!chemin.endsWith('.json')) chemin += EXTENSION_SCENARIO;
  ecrireJson(chemin, brut, { finLigne: true });
  return relatif(projet, chemin);
}

/** Le scénario demandé (objet, chemin ou « tous ») contient-il du code Luau ? (→ autorisation). */
export function scenarioAvecCode(valeur: unknown, projet: string): boolean {
  const aDuCode = (brut: unknown) =>
    !!brut &&
    typeof brut === 'object' &&
    Array.isArray((brut as { etapes?: unknown }).etapes) &&
    (brut as { etapes: unknown[] }).etapes.some((e) => !!e && typeof e === 'object' && ['code', 'verifier', 'attendre_que'].some((k) => k in (e as object)));
  if (valeur === undefined || valeur === null) return false;
  if (typeof valeur !== 'string') return aDuCode(valeur);
  try {
    const refs = estTous(valeur) ? listerScenarios(projet) : [valeur];
    return refs.some((r) => aDuCode(lireScenario(projet, r).brut));
  } catch {
    return false; // illisible : le test échouera avant de lancer quoi que ce soit
  }
}

export const estTous = (v: unknown) => typeof v === 'string' && ['tous', 'tout', 'all', '*'].includes(v.trim().toLowerCase());

// ---------- derniers résultats (.logiciel/tests.json) ----------

export interface ResultatScenario {
  date: string;
  reussi: boolean;
  message: string;
  duree?: number;
}

export function noterResultat(projet: string, fichier: string, r: ResultatScenario): void {
  const f = path.join(projet, '.logiciel', 'tests.json');
  const tout = lireJson<Record<string, ResultatScenario>>(f, {}); // premier résultat : vide
  tout[fichier] = r;
  try {
    ecrireJson(f, tout);
  } catch {
    // sans importance
  }
}

export function derniersResultats(projet: string): Record<string, ResultatScenario> {
  return lireJson<Record<string, ResultatScenario>>(path.join(projet, '.logiciel', 'tests.json'), {});
}
