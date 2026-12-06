// La place Roblox du projet : jeu relié, et map (ce qui est fait dans Studio) séparée du code.
//
// Problème : envoyer une place sur Roblox remplace TOUT. Le code est dans les fichiers du projet,
// mais la map n'existe que dans Studio. Solution :
//   1. récupérer la dernière place sauvegardée (Open Cloud « asset delivery ») ;
//   2. Lune (outils/lune.exe + ressources/place.luau) en retire le code géré par Rojo → `<projet>/carte/carte.rbxl` ;
//   3. pour sauvegarder / publier : carte.rbxl + code actuel (`rojo build`) → place complète.
// (`rojo syncback` refuse deux objets du même nom directement dans un service, d'où Lune.)
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CarteRoblox, JeuRoblox, PublicationPlace } from '../shared/api';
import { outil, ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { reparerPaquetsRobloxTs } from './templates';

const API = 'https://apis.roblox.com';

const fichierJeu = (projet: string) => path.join(projet, '.logiciel', 'roblox.json');
/** Projet à plusieurs places : une map par place (`carte/<Nom>/`). */
const dossierCarte = (projet: string, place?: string) => (place ? path.join(projet, 'carte', place) : path.join(projet, 'carte'));
const fichierCarte = (projet: string, place?: string) => path.join(dossierCarte(projet, place), 'carte.rbxl');
const fichierInfosCarte = (projet: string, place?: string) => path.join(dossierCarte(projet, place), 'carte.json');
const dossierTravail = (projet: string, place?: string) => (place ? path.join(projet, '.logiciel', 'place', place) : path.join(projet, '.logiciel', 'place'));

export function lireJeu(projet: string): JeuRoblox | null {
  return lireJson<JeuRoblox | null>(fichierJeu(projet), null) ?? null;
}

export function lireCarteRoblox(projet: string, place?: string): CarteRoblox | null {
  if (!fs.existsSync(fichierCarte(projet, place))) return null;
  return lireJson<CarteRoblox | null>(fichierInfosCarte(projet, place), null) ?? null;
}

/** Relie le projet à un jeu Roblox : lien de la page du jeu, lien Studio ou simple numéro de place. */
export async function relierJeu(projet: string, texte: string): Promise<JeuRoblox> {
  const t = texte.trim();
  const id = /games\/(\d+)/.exec(t)?.[1] ?? /placeId=(\d+)/i.exec(t)?.[1] ?? /places\/(\d+)/.exec(t)?.[1] ?? (/^\d+$/.test(t) ? t : undefined);
  if (!id) throw new Error('Colle le lien de la page du jeu (roblox.com/games/…) ou le numéro de la place.');
  let universeId: string;
  try {
    const r = await fetch(`${API}/universes/v1/places/${id}/universe`, { signal: AbortSignal.timeout(12000) });
    const c = (await r.json().catch(() => ({}))) as { universeId?: number | string };
    if (!r.ok || c.universeId == null) throw new Error('inconnu');
    universeId = String(c.universeId);
  } catch {
    throw new Error(`Roblox ne trouve pas la place ${id}. Vérifie le lien (et ta connexion internet).`);
  }
  let nom: string | undefined;
  try {
    const r = await fetch(`https://games.roblox.com/v1/games?universeIds=${universeId}`, { signal: AbortSignal.timeout(10000) });
    const c = (await r.json()) as { data?: { name?: string }[] };
    nom = c.data?.[0]?.name;
  } catch {
    /* le nom n'est qu'un plus */
  }
  // Jeu privé : games.roblox.com répond « [TITLE UNAVAILABLE] » → nom de la place (liste publique du jeu).
  if (!nom || /^\[.*UNAVAILABLE.*\]$/i.test(nom)) nom = (await listerPlacesDuJeu(universeId))?.find((p) => p.id === id)?.nom;
  const jeu: JeuRoblox = { placeId: id, universeId, nom };
  ecrireJson(fichierJeu(projet), jeu);
  return jeu;
}

export function oublierJeu(projet: string): void {
  fs.rmSync(fichierJeu(projet), { force: true });
}

// ---------- outils (rojo, lune, rbxtsc) ----------

function lancer(exe: string, args: string[], cwd: string, delai = 180_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { cwd, timeout: delai, windowsHide: true, maxBuffer: 20 * 1024 * 1024, shell: exe.endsWith('.cmd') }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${String(stdout)}\n${String(stderr)}`.trim() || err.message));
      else resolve(String(stdout));
    });
  });
}

/** Lit un fichier .project.json (Rojo accepte les commentaires). */
export function lireProjetRojo(f: string): { tree: Record<string, unknown>; globIgnorePaths?: unknown } {
  const brut = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(brut);
  } catch {
    // Retire les commentaires // et /* */ hors des chaînes.
    const sans = brut.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_tout, chaine: string | undefined) => chaine ?? '');
    return JSON.parse(sans.replace(/,(\s*[}\]])/g, '$1'));
  }
}

interface Op {
  chemin: string[];
  mode: 'remplacer' | 'enfants';
  garder?: boolean;
}

/**
 * Projet à plusieurs places : copie de default.project.json avec seulement le dossier `Places.<place>`
 * (chemins `$path` rendus absolus) → le code de cette place seule, comme la synchro l'envoie.
 */
export function projetDePlace(projet: string, place: string, dossier: string): string {
  const p = lireProjetRojo(path.join(projet, 'default.project.json')) as unknown as Record<string, unknown>;
  const parcourir = (n: Record<string, unknown>, nom: string) => {
    if (typeof n.$path === 'string') n.$path = path.resolve(projet, n.$path);
    for (const [k, v] of Object.entries(n)) {
      if (k.startsWith('$') || !v || typeof v !== 'object') continue;
      if (nom === 'Places' && typeof n.$path !== 'string' && k !== place) delete n[k];
      else parcourir(v as Record<string, unknown>, k);
    }
  };
  parcourir(p.tree as Record<string, unknown>, '');
  const f = path.join(dossier, 'code.project.json');
  ecrireJson(f, p);
  return f;
}

/** Les parties du jeu qui viennent du code (nœuds `$path` du fichier projet). */
function opsDuCode(f: string): Op[] {
  if (!fs.existsSync(f)) throw new Error('Ce projet n’a pas de fichier default.project.json (Rojo).');
  const ops: Op[] = [];
  const parcourir = (noeud: Record<string, unknown>, chemin: string[]) => {
    for (const [nom, enfant] of Object.entries(noeud)) {
      if (nom.startsWith('$') || !enfant || typeof enfant !== 'object') continue;
      const n = enfant as Record<string, unknown>;
      const c = [...chemin, nom];
      if (typeof n.$path === 'string') {
        if (c.length === 1) ops.push({ chemin: c, mode: 'enfants', garder: n.$ignoreUnknownInstances === true });
        else ops.push({ chemin: c, mode: 'remplacer' });
      } else parcourir(n, c);
    }
  };
  parcourir(lireProjetRojo(f).tree, []);
  return ops;
}

/** Le code actuel du projet (de la place `place` s'il y en a plusieurs), seul, dans une place (`rojo build`). Compile d'abord le TypeScript. */
async function construireCode(projet: string, etape: (t: string) => void, place?: string): Promise<{ code: string; ops: string }> {
  const travail = dossierTravail(projet, place);
  fs.mkdirSync(travail, { recursive: true });
  if (fs.existsSync(path.join(projet, 'tsconfig.json'))) {
    etape('Compilation du TypeScript…');
    if (reparerPaquetsRobloxTs(projet)) await lancer('npm.cmd', ['install'], projet, 300_000);
    try {
      await lancer('npx.cmd', ['rbxtsc'], projet);
    } catch (e) {
      throw new Error(`Le TypeScript ne compile pas : corrige les erreurs d’abord.\n${(e as Error).message.slice(0, 1500)}`);
    }
  }
  etape('Assemblage du code (Rojo)…');
  const code = path.join(travail, 'code.rbxl');
  const fichierProjet = place ? projetDePlace(projet, place, travail) : path.join(projet, 'default.project.json');
  try {
    await lancer(outil('rojo.exe'), ['build', fichierProjet, '-o', code], projet);
  } catch (e) {
    throw new Error(`Rojo n’arrive pas à assembler le code.\n${(e as Error).message.slice(0, 1500)}`);
  }
  const ops = path.join(travail, 'ops.json');
  fs.writeFileSync(ops, JSON.stringify(opsDuCode(fichierProjet)), 'utf8');
  return { code, ops };
}

interface ResultatLune {
  services: Record<string, number>;
  total: number;
  ajoutes: number;
}

async function lune(mode: 'extraire' | 'assembler', entree: string, code: string, ops: string, sortie: string, cwd: string): Promise<ResultatLune> {
  let sortieTexte: string;
  try {
    sortieTexte = await lancer(outil('lune.exe'), ['run', ressource('place.luau'), mode, entree, code, ops, sortie], cwd);
  } catch (e) {
    const m = (e as Error).message;
    throw new Error(`Lecture de la place impossible : ${(/ERREUR (.*)/.exec(m)?.[1] ?? m).slice(0, 800)}`);
  }
  const ligne = /RESULTAT (.*)/.exec(sortieTexte)?.[1];
  if (!ligne) throw new Error('Lune n’a pas renvoyé de résultat.');
  return JSON.parse(ligne) as ResultatLune;
}

// ---------- téléchargement de la place ----------

async function telechargerPlace(cle: string, placeId: string, dest: string): Promise<void> {
  let rep: Response;
  try {
    rep = await fetch(`${API}/asset-delivery-api/v1/assetId/${placeId}`, { headers: { 'x-api-key': cle }, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  const corps = (await rep.json().catch(() => ({}))) as { location?: string; errors?: { message?: string }[]; message?: string };
  if (!rep.ok || !corps.location) {
    const detail = corps.errors?.[0]?.message ?? corps.message ?? `code ${rep.status}`;
    if (/not authorized to access asset/i.test(detail))
      throw new Error('Roblox refuse de donner cette place : le jeu n’appartient pas au compte de la clé (ou à son groupe). Vérifie le lien du jeu.');
    if (rep.status === 401 || rep.status === 403)
      throw new Error(
        `Roblox refuse le téléchargement de la place : la clé doit avoir la permission « legacy-asset:manage » (create.roblox.com → Clés API), et le jeu doit appartenir au compte de la clé. (${detail})`,
      );
    throw new Error(`Roblox n’a pas donné la place : ${detail}`);
  }
  const fichier = await fetch(corps.location, { signal: AbortSignal.timeout(180_000) }).catch(() => null);
  if (!fichier?.ok) throw new Error('Le téléchargement de la place a échoué. Réessaie.');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await fichier.arrayBuffer()));
}

/**
 * Récupère la map depuis Roblox : dernière version sauvegardée de la place (Ctrl+S dans Studio),
 * sans le code du projet → `carte/carte.rbxl`. L'ancienne carte est gardée dans `carte/carte.ancienne.rbxl`.
 */
export async function recupererCarte(
  projet: string,
  cle: string | undefined,
  etape: (t: string) => void,
  place?: { nom: string; placeId: string },
): Promise<CarteRoblox> {
  const jeu = lireJeu(projet);
  if (!jeu) throw new Error('Relie d’abord le projet à son jeu Roblox.');
  if (!cle) throw new Error('Pour parler à Roblox : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.');
  if (place && place.placeId === '0')
    throw new Error(`La place « ${place.nom} » n’est pas encore reliée à une place Roblox (panneau Roblox → Places → Relier).`);
  const nom = place?.nom;
  const placeId = place?.placeId ?? jeu.placeId;
  const travail = dossierTravail(projet, nom);
  fs.mkdirSync(travail, { recursive: true });
  const fichierPlace = path.join(travail, 'place-roblox.rbxl');
  etape(`Téléchargement de la place${nom ? ` ${nom}` : ''} depuis Roblox…`);
  await telechargerPlace(cle, placeId, fichierPlace);
  const { code, ops } = await construireCode(projet, etape, nom);
  etape('Séparation de la map et du code…');
  const neuve = path.join(travail, 'carte.rbxl');
  const r = await lune('extraire', fichierPlace, code, ops, neuve, projet);
  fs.mkdirSync(dossierCarte(projet, nom), { recursive: true });
  if (fs.existsSync(fichierCarte(projet, nom))) fs.copyFileSync(fichierCarte(projet, nom), path.join(dossierCarte(projet, nom), 'carte.ancienne.rbxl'));
  fs.copyFileSync(neuve, fichierCarte(projet, nom));
  const infos: CarteRoblox = { date: new Date().toISOString(), placeId, services: r.services, total: r.total };
  ecrireJson(fichierInfosCarte(projet, nom), infos);
  return infos;
}

/** Une place d'un jeu Roblox (liste publique de develop.roblox.com). */
export interface PlaceDuJeu {
  id: string;
  nom: string;
}

/**
 * Le jeu est-il public et actif ? (develop.roblox.com, public, même pour un jeu privé.) null si Roblox ne répond pas.
 * Jeu privé : Roblox refuse de téléporter vers ses autres places (« place is restricted », erreur 773).
 */
export async function accesDuJeu(universeId: string): Promise<{ public: boolean; actif: boolean } | null> {
  try {
    const r = await fetch(`https://develop.roblox.com/v1/universes/${universeId}`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) return null;
    const c = (await r.json()) as { privacyType?: string; isActive?: boolean };
    return { public: c.privacyType === 'Public', actif: c.isActive !== false };
  } catch {
    return null;
  }
}

/**
 * Dernière publication de chaque place (economy.roblox.com, public, sans clé ; marche aussi pour un jeu privé).
 * Une place créée dans le Gestionnaire de ressources a `Updated` ≈ `Created` (0,3 s d'écart mesuré) tant que
 * personne ne l'a publiée ; chaque publication avance `Updated`. Absente du résultat = Roblox n'a pas répondu.
 * Limite : renommer la place sur le Creator Hub avance peut-être aussi `Updated` (« publiée » à tort).
 */
export async function publicationsDesPlaces(ids: string[]): Promise<Record<string, PublicationPlace>> {
  const r: Record<string, PublicationPlace> = {};
  await Promise.all(
    ids.map(async (id) => {
      try {
        const rep = await fetch(`https://economy.roblox.com/v2/assets/${id}/details`, { signal: AbortSignal.timeout(12000) });
        if (!rep.ok) return;
        const c = (await rep.json()) as { Created?: string; Updated?: string };
        const cree = Date.parse(c.Created ?? '');
        const maj = Date.parse(c.Updated ?? '');
        if (!Number.isFinite(cree) || !Number.isFinite(maj)) return;
        r[id] = maj - cree < 60_000 ? { publiee: false } : { publiee: true, date: new Date(maj).toISOString() };
      } catch {
        /* hors ligne : inconnu */
      }
    }),
  );
  return r;
}

/** Places du jeu relié, d'après Roblox (null si Roblox ne les donne pas, ex. jeu privé). */
export async function listerPlacesDuJeu(universeId: string): Promise<PlaceDuJeu[] | null> {
  const l: PlaceDuJeu[] = [];
  let curseur = '';
  for (let page = 0; page < 5; page++) {
    let c: { data?: { id: number; name: string }[]; nextPageCursor?: string | null };
    try {
      const r = await fetch(
        `https://develop.roblox.com/v1/universes/${universeId}/places?sortOrder=Asc&limit=100${curseur ? `&cursor=${encodeURIComponent(curseur)}` : ''}`,
        { signal: AbortSignal.timeout(12000) },
      );
      if (!r.ok) return l.length ? l : null;
      c = (await r.json()) as typeof c;
    } catch {
      return l.length ? l : null;
    }
    for (const p of c.data ?? []) l.push({ id: String(p.id), nom: p.name });
    if (!c.nextPageCursor) break;
    curseur = c.nextPageCursor;
  }
  return l;
}
