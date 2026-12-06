// Plusieurs places dans un même projet (lobby, niveaux…), projets roblox-ts seulement.
//
// - Liste : `src/shared/listePlaces.json` ({ depart, places: { Nom: placeId } }, 0 = pas encore reliée) ; le jeu la lit
//   aussi (module `shared/places.ts`, téléportation).
// - Code : `src/server`, `src/client`, `src/shared` vont dans TOUTES les places ; `src/places/<Nom>/server|client`
//   seulement dans la place <Nom>.
// - default.project.json décrit toutes les places (`ServerScriptService.Places.<Nom>`, `StarterPlayerScripts.Places.<Nom>`)
//   pour que roblox-ts calcule les chemins des imports ; la synchro (synchroCode.ts) n'envoie à chaque Studio que le
//   dossier de sa place (les chemins sont les mêmes dans chaque place).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { InfosPlaces, PlaceDuJeuProjet, PlaceProjet } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { lireJeu, lireProjetRojo, listerPlacesDuJeu } from './placeRoblox';

const fichierListe = (projet: string) => path.join(projet, 'src', 'shared', 'listePlaces.json');
const fichierProjet = (projet: string) => path.join(projet, 'default.project.json');
export const NOM_CONTENEUR = 'Places';

interface ListePlaces {
  depart?: string;
  places: Record<string, number>;
}

/** Nom de place valide : sert de nom de dossier, d'objet Roblox et de chemin d'import. */
export function verifierNomPlace(nom: string): string {
  const n = nom.trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(n))
    throw new Error('Nom de place : lettres sans accents, chiffres et _ seulement, en commençant par une lettre (ex. Lobby, Donjon2).');
  return n;
}

function lireListe(projet: string): ListePlaces | null {
  const o = lireJson<Partial<ListePlaces> | null>(fichierListe(projet), null);
  if (!o || typeof o !== 'object' || !o.places || typeof o.places !== 'object') return null;
  const places: Record<string, number> = {};
  for (const [k, v] of Object.entries(o.places)) places[k] = Number(v) || 0;
  return { depart: typeof o.depart === 'string' ? o.depart : undefined, places };
}

function ecrireListe(projet: string, l: ListePlaces): void {
  const depart = l.depart && l.depart in l.places ? l.depart : Object.keys(l.places)[0];
  ecrireJson(fichierListe(projet), { depart, places: l.places }, { finLigne: true });
}

/** Places du projet (null = une seule place, mode habituel). */
export function lirePlaces(projet: string): PlaceProjet[] | null {
  const l = lireListe(projet);
  if (!l) return null;
  const noms = Object.keys(l.places);
  const depart = l.depart && noms.includes(l.depart) ? l.depart : noms[0];
  return noms.map((nom) => ({ nom, placeId: l.places[nom] > 0 ? String(l.places[nom]) : '0', depart: nom === depart }));
}

export function infosPlaces(projet: string): InfosPlaces {
  return { typescript: fs.existsSync(path.join(projet, 'tsconfig.json')), places: lirePlaces(projet) };
}

// ---------- default.project.json ----------

type Def = Record<string, unknown>;

function modifierProjetRojo(projet: string, changer: (tree: Def) => void): void {
  const f = fichierProjet(projet);
  if (!fs.existsSync(f)) throw new Error('Ce projet n’a pas de fichier default.project.json.');
  const p = lireProjetRojo(f) as unknown as Def;
  const tree = p.tree as Def;
  changer(tree);
  ecrireJson(f, p, { finLigne: true });
}

/** Nœud enfant (créé s'il manque). */
function noeud(parent: Def, nom: string, defaut: Def): Def {
  if (!parent[nom] || typeof parent[nom] !== 'object') parent[nom] = { ...defaut };
  return parent[nom] as Def;
}

/** Les deux conteneurs `Places` (serveur, client) du projet Rojo. */
function conteneurs(tree: Def): { serveur: Def; client: Def } {
  const sss = noeud(tree, 'ServerScriptService', { $className: 'ServerScriptService', $ignoreUnknownInstances: true });
  const sp = noeud(tree, 'StarterPlayer', { $className: 'StarterPlayer', $ignoreUnknownInstances: true });
  const sps = noeud(sp, 'StarterPlayerScripts', { $className: 'StarterPlayerScripts', $ignoreUnknownInstances: true });
  // $ignoreUnknownInstances: false → les dossiers des autres places (restés d'avant) sont retirés de Studio.
  const def = { $className: 'Folder', $ignoreUnknownInstances: false };
  return { serveur: noeud(sss, NOM_CONTENEUR, def), client: noeud(sps, NOM_CONTENEUR, def) };
}

function ajouterAuProjetRojo(projet: string, nom: string): void {
  modifierProjetRojo(projet, (tree) => {
    const c = conteneurs(tree);
    c.serveur[nom] = { $path: `out/places/${nom}/server` };
    c.client[nom] = { $path: `out/places/${nom}/client` };
  });
}

function retirerDuProjetRojo(projet: string, nom: string): void {
  modifierProjetRojo(projet, (tree) => {
    const c = conteneurs(tree);
    delete c.serveur[nom];
    delete c.client[nom];
  });
}

// ---------- fichiers ----------

function ecrireSiAbsent(f: string, contenu: string): void {
  if (fs.existsSync(f)) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, contenu, 'utf8');
}

/** Dossiers de départ d'une place (un script serveur et un client : roblox-ts ne crée que les dossiers non vides). */
function creerDossiers(projet: string, nom: string): void {
  const d = path.join(projet, 'src', 'places', nom);
  ecrireSiAbsent(
    path.join(d, 'server', `${nom}.server.ts`),
    `//@system Monde/${nom} — démarrage de la place ${nom} (serveur)\n// Code de la place « ${nom} » seulement. Le code commun à toutes les places est dans src/server.\n\nprint("[${nom}] Serveur de la place prêt");\n`,
  );
  ecrireSiAbsent(
    path.join(d, 'client', `${nom}.client.ts`),
    `//@system Monde/${nom} — démarrage de la place ${nom} (joueur)\n// Code de la place « ${nom} » seulement. Le code commun à toutes les places est dans src/client.\n\nprint("[${nom}] Client de la place prêt");\n`,
  );
}

const SECTION_CLAUDE = `
## Plusieurs places (lobby, niveaux…)

- Liste des places : \`src/shared/listePlaces.json\` (tenue par Lupo, panneau « Roblox » → Places : ne pas la modifier à la main). Numéro 0 = place pas encore reliée à Roblox.
- \`src/server/\`, \`src/client/\`, \`src/shared/\` : code de **toutes** les places.
- \`src/places/<Nom>/server/\` et \`src/places/<Nom>/client/\` : code de la place <Nom> **seulement** (dans Studio : \`ServerScriptService.Places.<Nom>\`, \`StarterPlayerScripts.Places.<Nom>\`).
- La synchro envoie à chaque Studio le code de sa place (choisie dans le menu « Synchro » de Lupo). La map de chaque place se construit dans sa propre place Studio.
- Les outils \`studio_*\` visent le Studio de la place donnée par le paramètre \`place\` (sinon le premier Studio relié).
- Téléporter : \`TeleportService.TeleportAsync(idPlace("Donjon")!, [joueur])\` avec \`import { idPlace, placeActuelle } from "shared/places"\` (serveur seulement ; ne marche pas dans Studio). Sauvegarder les données du joueur avant (voir \`Sauvegarde.sauverMaintenant\` si le projet l'a).
- Les données sauvegardées (DataStore) sont communes à toutes les places du jeu.
- La map construite dans un Studio n'existe que dans ce Studio tant qu'elle n'est pas publiée. Pour que la téléportation marche en ligne, l'utilisateur doit **publier chaque place séparément** (Fichier → Publier sur Roblox dans le Studio de cette place), et le jeu doit être **public** (sinon « place is restricted », erreur 773). Le rappeler à la fin, avec la liste des places modifiées.
`;

function ajouterSectionClaude(projet: string): void {
  const f = path.join(projet, 'CLAUDE.md');
  try {
    const t = fs.readFileSync(f, 'utf8');
    if (t.includes('## Plusieurs places')) return;
    fs.writeFileSync(f, t.replace(/\s*$/, '\n') + SECTION_CLAUDE, 'utf8');
  } catch {
    /* pas de CLAUDE.md */
  }
}

/** `shared/places.ts` (liste des places + téléportation) : copié du modèle complet s'il manque. */
function ajouterModulePlaces(projet: string): void {
  const f = path.join(projet, 'src', 'shared', 'places.ts');
  if (fs.existsSync(f)) return;
  try {
    ecrireSiAbsent(f, fs.readFileSync(ressource(path.join('modeles', 'complet', 'src', 'shared', 'places.ts')), 'utf8'));
  } catch {
    /* modèle introuvable : le projet marche sans */
  }
}

// ---------- commandes ----------

function exigerTypeScript(projet: string): void {
  if (!fs.existsSync(path.join(projet, 'tsconfig.json'))) throw new Error('Plusieurs places : seulement pour les projets en TypeScript (roblox-ts).');
}

/**
 * Passe le projet en « plusieurs places » : la place actuelle prend le nom donné (place de départ, reliée au jeu
 * du projet s'il y en a un). Le code existant (src/server, src/client, src/shared) devient le code commun.
 */
export function activerPlaces(projet: string, nomActuelle: string): InfosPlaces {
  exigerTypeScript(projet);
  const nom = verifierNomPlace(nomActuelle);
  if (lireListe(projet)) throw new Error('Ce projet a déjà plusieurs places.');
  ajouterAuProjetRojo(projet, nom);
  creerDossiers(projet, nom);
  ajouterModulePlaces(projet);
  ajouterSectionClaude(projet);
  // Map déjà récupérée (une seule place) → c'est celle de cette place : carte/<Nom>/.
  const carte = path.join(projet, 'carte');
  for (const f of ['carte.rbxl', 'carte.json', 'carte.ancienne.rbxl']) {
    const src = path.join(carte, f);
    if (!fs.existsSync(src)) continue;
    fs.mkdirSync(path.join(carte, nom), { recursive: true });
    fs.renameSync(src, path.join(carte, nom, f));
  }
  ecrireListe(projet, { depart: nom, places: { [nom]: Number(lireJeu(projet)?.placeId ?? 0) || 0 } });
  return infosPlaces(projet);
}

/** `placeId` : place Roblox déjà créée (trouvée par « Chercher les places du jeu »). */
export function ajouterPlace(projet: string, nomPlace: string, placeId?: string): InfosPlaces {
  exigerTypeScript(projet);
  const nom = verifierNomPlace(nomPlace);
  const l = lireListe(projet);
  if (!l) throw new Error('Passe d’abord le projet en « plusieurs places ».');
  if (Object.keys(l.places).some((n) => n.toLowerCase() === nom.toLowerCase())) throw new Error(`La place « ${nom} » existe déjà.`);
  ajouterAuProjetRojo(projet, nom);
  creerDossiers(projet, nom);
  const n = Number(placeId) || 0;
  if (n > 0) for (const k of Object.keys(l.places)) if (l.places[k] === n) l.places[k] = 0;
  l.places[nom] = n;
  ecrireListe(projet, l);
  return infosPlaces(projet);
}

/** Nom de place valide tiré du nom donné sur Roblox (« Donjon de glace » → DonjonDeGlace), unique dans le projet. */
export function nomDepuisRoblox(nomRoblox: string, existants: string[]): string {
  const mots = sansAccents(nomRoblox)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  let base = mots
    .map((m) => m[0].toUpperCase() + m.slice(1))
    .join('')
    .slice(0, 36);
  if (!/^[A-Za-z]/.test(base)) base = `Place${base}`.slice(0, 36);
  const pris = new Set(existants.map((e) => e.toLowerCase()));
  let nom = base;
  for (let i = 2; pris.has(nom.toLowerCase()); i++) nom = `${base}${i}`;
  return nom;
}

/** Places du jeu relié sur Roblox, avec la place du projet qui leur correspond (ou un nom proposé). */
export async function placesDuJeu(projet: string): Promise<PlaceDuJeuProjet[]> {
  const jeu = lireJeu(projet);
  if (!jeu) throw new Error('Relie d’abord le projet à son jeu (plus haut dans ce panneau).');
  const liste = await listerPlacesDuJeu(jeu.universeId);
  if (!liste) throw new Error('Roblox ne donne pas la liste des places de ce jeu (jeu privé ?). Colle le lien de chaque place avec « Relier ».');
  const places = lirePlaces(projet) ?? [];
  const noms = places.map((p) => p.nom);
  return liste.map((r) => {
    const deja = places.find((p) => p.placeId === r.id);
    if (deja) return { id: r.id, nom: r.nom, placeProjet: deja.nom };
    const suggestion = nomDepuisRoblox(r.nom, noms);
    noms.push(suggestion);
    return { id: r.id, nom: r.nom, suggestion };
  });
}

/** Retire une place : de la liste, du projet Rojo, et supprime son code (`src/places/<Nom>`, récupérable dans Versions). */
export function retirerPlace(projet: string, nom: string): InfosPlaces {
  const l = lireListe(projet);
  if (!l || !(nom in l.places)) throw new Error(`Place « ${nom} » introuvable.`);
  if (Object.keys(l.places).length <= 1) throw new Error('Il faut garder au moins une place.');
  delete l.places[nom];
  if (l.depart === nom) l.depart = Object.keys(l.places)[0];
  retirerDuProjetRojo(projet, nom);
  ecrireListe(projet, l);
  // Sous Windows, un dossier surveillé (compilateur, Lupo) peut refuser d'être supprimé un court instant : on réessaie.
  const restes: string[] = [];
  for (const d of [path.join(projet, 'src', 'places', nom), path.join(projet, 'out', 'places', nom)]) {
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    } catch {
      restes.push(path.relative(projet, d));
    }
  }
  if (restes.length)
    throw new Error(`Place « ${nom} » retirée, mais ce dossier n’a pas pu être supprimé (fichier ouvert ?) : ${restes.join(', ')}. Supprime-le à la main.`);
  return infosPlaces(projet);
}

export function definirDepart(projet: string, nom: string): InfosPlaces {
  const l = lireListe(projet);
  if (!l || !(nom in l.places)) throw new Error(`Place « ${nom} » introuvable.`);
  l.depart = nom;
  ecrireListe(projet, l);
  return infosPlaces(projet);
}

/** Numéro de place Roblox d'un lien (page du jeu, lien Studio) ou d'un simple numéro. */
export function numeroDePlace(texte: string): string | undefined {
  const t = texte.trim();
  return /games\/(\d+)/.exec(t)?.[1] ?? /placeId=(\d+)/i.exec(t)?.[1] ?? /places\/(\d+)/.exec(t)?.[1] ?? (/^\d+$/.test(t) ? t : undefined);
}

/**
 * Relie une place du projet à une place Roblox (`placeId` '0' = la délier). Vérifie qu'elle est dans le même
 * jeu que le projet (s'il est relié). Le numéro est retiré des autres places du projet.
 */
export async function relierPlace(projet: string, nom: string, texte: string): Promise<InfosPlaces> {
  const l = lireListe(projet);
  if (!l || !(nom in l.places)) throw new Error(`Place « ${nom} » introuvable.`);
  const id = texte.trim() === '0' ? '0' : numeroDePlace(texte);
  if (!id) throw new Error('Colle le lien de la place (roblox.com/games/…) ou son numéro.');
  if (id !== '0') {
    const jeu = lireJeu(projet);
    if (jeu) {
      let universeId: string | undefined;
      try {
        const r = await fetch(`https://apis.roblox.com/universes/v1/places/${id}/universe`, { signal: AbortSignal.timeout(12000) });
        const c = (await r.json().catch(() => ({}))) as { universeId?: number | string };
        if (r.ok && c.universeId != null) universeId = String(c.universeId);
      } catch {
        /* hors ligne : on fait confiance */
      }
      // Pas de réponse claire (hors ligne…) : on accepte ; une place d'un autre jeu est refusée.
      if (universeId !== undefined && universeId !== jeu.universeId) {
        throw new Error(
          `La place ${id} est dans un autre jeu que « ${jeu.nom ?? jeu.universeId} ». Crée-la dans ce jeu (Studio → Gestionnaire de ressources → Places).`,
        );
      }
    }
  }
  return enregistrerNumero(projet, nom, id);
}

/** Écrit le numéro d'une place (sans vérification : vient d'un Studio connecté). */
export function enregistrerNumero(projet: string, nom: string, placeId: string): InfosPlaces {
  const l = lireListe(projet);
  if (!l || !(nom in l.places)) throw new Error(`Place « ${nom} » introuvable.`);
  const n = Number(placeId) || 0;
  if (n > 0) for (const k of Object.keys(l.places)) if (l.places[k] === n) l.places[k] = 0;
  l.places[nom] = n;
  ecrireListe(projet, l);
  return infosPlaces(projet);
}
