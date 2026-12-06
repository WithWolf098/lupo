// Synchro du code vers Roblox Studio (remplace `rojo serve`).
//
// - Le projet est lu comme Rojo le ferait (default.project.json : `$path`, `$className`, `$properties`,
//   `$attributes`, fichiers .server/.client/.luau, init.*, .json, .txt, .csv, .meta.json, .model.json,
//   .rbxm/.rbxmx, projets imbriqués des paquets npm).
// - Le plugin surveille ce qu'il a reçu : un script du code modifié / supprimé / ajouté à la main dans
//   Studio est signalé (liste `manuels` du Studio, affichée par le bouton Synchro).
// - roblox-ts n'écrit dans out/ que si TOUT compile : surveiller ces dossiers suffit pour
//   n'envoyer que du code qui compile. L'état du compilateur (terminal « TypeScript ») sert
//   seulement à l'affichage.
// - Sens unique : Lupo → Studio. Au branchement d'un Studio, synchro complète (le plugin compare
//   et n'applique que la différence, supprime les scripts en trop dans les dossiers du code) ;
//   ensuite seulement les changements. La map n'est jamais touchée : seuls les dossiers du code
//   (`$path`) sont gérés, et un service entier n'est vidé que si le projet le demande
//   explicitement (`$ignoreUnknownInstances: false`).
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { EtatStudio, EtatSynchro, StudioSynchro } from '../shared/api';
import { outil, ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { journaliser } from './journal';
import { reparerPaquetsRobloxTs } from './templates';
import { lireJeu, lireProjetRojo } from './placeRoblox';
import { NOM_CONTENEUR, enregistrerNumero, lirePlaces } from './placesProjet';
import { ecouterStudio, envoyerAuStudio, etatStudio, fournirModeles, studioConnecte } from './pluginStudio';

// ---------- lecture du projet (façon Rojo) ----------

/** Une instance du code, telle que Studio doit l'avoir. */
interface Noeud {
  nom: string;
  classe: string; // '*' = modèle .rbxm/.rbxmx (la classe vient du fichier)
  source?: string;
  /** StringValue (.txt) : texte ; LocalizationTable (.csv) : entrées en JSON. */
  valeur?: string;
  /** Modèle .rbxm/.rbxmx : empreinte du fichier (le plugin le demande à Lupo s'il ne l'a pas déjà). */
  modele?: string;
  /** Propriétés et attributs au format de Rojo (.meta.json, .model.json, `$properties`). */
  proprietes?: Record<string, unknown>;
  attributs?: Record<string, unknown>;
  /** Propriétés SharedString (impossibles à poser par un plugin) : empreinte d'un petit modèle « de base » qui les contient. */
  base?: string;
  enfants: Noeud[];
  /** Vrai : les enfants inconnus (pas dans le projet) sont gardés. Faux : supprimés. */
  garder: boolean;
  /** Vient d'un `$path` : dossier du code, marqué dans Studio avec l'identifiant du projet. */
  racine?: boolean;
}

/** Une ligne de l'arbre aplati (clé = chemin). */
interface Entree {
  chemin: string[];
  classe: string;
  source?: string;
  valeur?: string;
  modele?: string;
  proprietes?: Record<string, unknown>;
  attributs?: Record<string, unknown>;
  base?: string;
  /** Propriétés + attributs en texte, pour comparer. */
  pa?: string;
  garder: boolean;
}

const SEP = '\u0001';
const SCRIPT = /^(.*?)(\.server|\.client|\.plugin)?\.luau?$/i;

/** Petit cache des fichiers lus (date + taille). */
const cacheFichiers = new Map<string, { date: number; taille: number; texte: string }>();
function lire(f: string): string {
  const st = fs.statSync(f);
  const c = cacheFichiers.get(f);
  if (c && c.date === st.mtimeMs && c.taille === st.size) return c.texte;
  const texte = fs.readFileSync(f, 'utf8').replace(/^﻿/, '');
  cacheFichiers.set(f, { date: st.mtimeMs, taille: st.size, texte });
  if (cacheFichiers.size > 5000) cacheFichiers.delete(cacheFichiers.keys().next().value!);
  return texte;
}

/** JSON → table Luau (fichiers .json = ModuleScript qui renvoie la table). */
function enLuau(v: unknown, retrait = ''): string {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (typeof v === 'boolean') return String(v);
  const r = retrait + '\t';
  if (Array.isArray(v)) return v.length ? `{\n${v.map((x) => r + enLuau(x, r)).join(',\n')},\n${retrait}}` : '{}';
  const cles = Object.entries(v as Record<string, unknown>);
  if (!cles.length) return '{}';
  return `{\n${cles.map(([k, x]) => `${r}${/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : `[${JSON.stringify(k)}]`} = ${enLuau(x, r)}`).join(',\n')},\n${retrait}}`;
}

/** Motif `globIgnorePaths` de Rojo → expression régulière (chemins avec des /). */
function motifGlob(g: string): RegExp {
  let r = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') {
        r += '(?:.*/)?';
        i += 2;
      } else {
        r += '.*';
        i++;
      }
    } else if (c === '*') r += '[^/]*';
    else if (c === '?') r += '[^/]';
    else r += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${r}$`, 'i');
}

interface Contexte {
  racine: string; // dossier du fichier projet (base des globIgnorePaths)
  ignores: RegExp[];
  avertissements: string[];
  profondeurProjets: number;
}

function ignore(ctx: Contexte, f: string): boolean {
  const rel = path.relative(ctx.racine, f).replace(/\\/g, '/');
  return ctx.ignores.some((m) => m.test(rel));
}

function scriptDeFichier(nomFichier: string): { nom: string; classe: string } | null {
  const m = SCRIPT.exec(nomFichier);
  if (!m) return null;
  const suffixe = (m[2] ?? '').toLowerCase();
  return { nom: m[1], classe: suffixe === '.client' ? 'LocalScript' : suffixe ? 'Script' : 'ModuleScript' };
}

const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Ajoute des propriétés / attributs (format de Rojo) à un nœud. `Source` et `Attributes` sont rangés à part. */
function ajouterProprietes(n: Noeud, proprietes: unknown, attributs: unknown): void {
  if (estObjet(proprietes)) {
    for (const [k, v] of Object.entries(proprietes)) {
      if (k === 'Source' && typeof v === 'string') n.source = v;
      else if (k === 'Attributes' && estObjet(v)) n.attributs = { ...n.attributs, ...(estObjet(v.Attributes) ? v.Attributes : v) };
      else (n.proprietes ??= {})[k] = v;
    }
  }
  if (estObjet(attributs)) n.attributs = { ...n.attributs, ...attributs };
}

/**
 * Identifiant Rojo d'une instance (`id` / `$id` des fichiers JSON) : posé en attribut `Rojo_Id`. Une autre
 * instance la vise avec l'attribut `Rojo_Target_<Propriété>` (propriétés « Ref » : PrimaryPart, Value d'un ObjectValue…).
 */
function poserId(n: Noeud, id: unknown): void {
  if (typeof id === 'string' && id) n.attributs = { ...n.attributs, Rojo_Id: id };
}

/** Fichier `.meta.json` de Rojo : propriétés, attributs, ignoreUnknownInstances (et className pour un dossier). */
function appliquerMeta(ctx: Contexte, n: Noeud, f: string, dossier: boolean): void {
  if (!fs.existsSync(f)) return;
  let m: Record<string, unknown>;
  try {
    m = lireProjetRojo(f) as unknown as Record<string, unknown>;
  } catch {
    ctx.avertissements.push(`Fichier meta illisible, ignoré : ${path.relative(ctx.racine, f)}`);
    return;
  }
  if (dossier && typeof m.className === 'string' && n.classe === 'Folder') n.classe = m.className;
  ajouterProprietes(n, m.properties, m.attributes);
  poserId(n, m.id);
  if (typeof m.ignoreUnknownInstances === 'boolean') n.garder = m.ignoreUnknownInstances;
}

/** Fichier `.model.json` de Rojo (className, properties, attributes, children). */
function depuisModeleJson(ctx: Contexte, f: string, nom: string): Noeud | null {
  let racine: unknown;
  try {
    racine = lireProjetRojo(f);
  } catch {
    ctx.avertissements.push(`Modèle JSON illisible, ignoré : ${path.relative(ctx.racine, f)}`);
    return null;
  }
  const convertir = (o: Record<string, unknown>, nomNoeud: string, profondeur: number): Noeud => {
    const classe = String(o.className ?? o.ClassName ?? 'Folder');
    const n: Noeud = { nom: nomNoeud, classe, enfants: [], garder: false };
    ajouterProprietes(n, o.properties ?? o.Properties, o.attributes ?? o.Attributes);
    poserId(n, o.id ?? o.$id);
    const enfants = o.children ?? o.Children;
    if (Array.isArray(enfants) && profondeur < 64) {
      for (const e of enfants)
        if (estObjet(e)) n.enfants.push(convertir(e, String(e.name ?? e.Name ?? e.className ?? e.ClassName ?? 'Instance'), profondeur + 1));
    }
    return n;
  };
  return estObjet(racine) ? convertir(racine, nom, 0) : null;
}

/** Une ligne d'un fichier CSV (guillemets « "" » gérés). */
function lireCsv(texte: string): string[][] {
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let champ = '';
  let guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c !== '"') champ += c;
      else if (texte[i + 1] === '"') {
        champ += '"';
        i++;
      } else guillemets = false;
    } else if (c === '"') guillemets = true;
    else if (c === ',') {
      ligne.push(champ);
      champ = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(champ);
      lignes.push(ligne);
      ligne = [];
      champ = '';
    } else champ += c;
  }
  if (champ || ligne.length) {
    ligne.push(champ);
    lignes.push(ligne);
  }
  return lignes.filter((l) => l.some((x) => x.trim()));
}

/** CSV de traductions (comme Rojo : colonnes Key, Source, Context, Example + une par langue) → entrées d'une LocalizationTable. */
function entreesLocalisation(texte: string): string {
  const [entete, ...lignes] = lireCsv(texte);
  const entrees: Record<string, unknown>[] = [];
  if (!entete) return '[]';
  const fixes = ['Key', 'Source', 'Context', 'Example'];
  for (const l of lignes) {
    const e: Record<string, string> = { Key: '', Source: '', Context: '', Example: '' };
    const valeurs: Record<string, string> = {};
    entete.forEach((col, i) => {
      const c = col.trim();
      const v = l[i] ?? '';
      if (fixes.includes(c)) e[c] = v;
      else if (c && v) valeurs[c] = v;
    });
    if (!e.Key && !e.Source) continue;
    entrees.push({ ...e, Values: valeurs });
  }
  return JSON.stringify(entrees);
}

/** Modèles .rbxm/.rbxmx connus : empreinte → fichier (le plugin les demande par leur empreinte). */
const modelesConnus = new Map<string, string>();
const cacheEmpreintes = new Map<string, { date: number; taille: number; h: string }>();
function empreinte(f: string): string {
  const st = fs.statSync(f);
  const c = cacheEmpreintes.get(f);
  if (c && c.date === st.mtimeMs && c.taille === st.size) return c.h;
  const h = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 20);
  cacheEmpreintes.set(f, { date: st.mtimeMs, taille: st.size, h });
  return h;
}

/** Fichier `<nom>.meta.json` à côté d'un fichier (Rojo), ou `<fichier sans extension>.meta.json`. */
function metaDuFichier(f: string, nomInstance: string): string {
  const dossier = path.dirname(f);
  const a = path.join(dossier, `${nomInstance}.meta.json`);
  if (fs.existsSync(a)) return a;
  return path.join(dossier, `${path.basename(f).replace(/\.[^.]+$/, '')}.meta.json`);
}

/** Un fichier → une instance (ou null si Rojo l'ignorerait). */
function depuisFichier(ctx: Contexte, f: string, nomImpose?: string): Noeud | null {
  const base = path.basename(f);
  const bas = base.toLowerCase();
  if (bas.endsWith('.meta.json')) return null;
  if (bas.endsWith('.project.json')) return depuisProjet(ctx, f, nomImpose ?? base.slice(0, -'.project.json'.length));
  if (bas.endsWith('.model.json')) return depuisModeleJson(ctx, f, nomImpose ?? base.slice(0, -'.model.json'.length));
  if (bas.endsWith('.rbxm') || bas.endsWith('.rbxmx')) {
    const h = empreinte(f);
    modelesConnus.set(h, f);
    return { nom: nomImpose ?? base.replace(/\.rbxmx?$/i, ''), classe: '*', modele: h, enfants: [], garder: true };
  }
  let noeud: Noeud;
  let nomInstance: string;
  if (bas.endsWith('.csv')) {
    nomInstance = base.slice(0, -4);
    noeud = { nom: nomImpose ?? nomInstance, classe: 'LocalizationTable', valeur: entreesLocalisation(lire(f)), enfants: [], garder: false };
  } else if (bas.endsWith('.json')) {
    let source: string;
    try {
      source = `return ${enLuau(JSON.parse(lire(f)))}\n`;
    } catch {
      ctx.avertissements.push(`JSON illisible, ignoré : ${path.relative(ctx.racine, f)}`);
      return null;
    }
    nomInstance = base.slice(0, -5);
    noeud = { nom: nomImpose ?? nomInstance, classe: 'ModuleScript', source, enfants: [], garder: false };
  } else if (bas.endsWith('.txt')) {
    nomInstance = base.slice(0, -4);
    noeud = { nom: nomImpose ?? nomInstance, classe: 'StringValue', valeur: lire(f), enfants: [], garder: false };
  } else {
    const s = scriptDeFichier(base);
    if (!s) return null; // .ts, .d.ts, .md… : Rojo les ignore aussi
    nomInstance = s.nom;
    noeud = { nom: nomImpose ?? s.nom, classe: s.classe, source: lire(f), enfants: [], garder: false };
  }
  appliquerMeta(ctx, noeud, metaDuFichier(f, nomInstance), false);
  return noeud;
}

/**
 * Un dossier → Folder, ou le script `init.*` qu'il contient, ou un projet imbriqué (paquets npm).
 * `trouve` : rencontré en parcourant un dossier (pas visé par un `$path`). Comme Rojo, un projet imbriqué prend alors
 * le `name` de son fichier projet (`@rbxts-js/react-roblox` → `ReactRoblox`, que `@rbxts/react` cherche par ce nom).
 */
function depuisDossier(ctx: Contexte, d: string, nom: string, trouve = false): Noeud | null {
  const projetImbrique = path.join(d, 'default.project.json');
  if (fs.existsSync(projetImbrique)) return depuisProjet(ctx, projetImbrique, nom, trouve);

  const entrees = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  let noeud: Noeud = { nom, classe: 'Folder', enfants: [], garder: false };
  const init = entrees.find((e) => e.isFile() && /^init(\.server|\.client)?\.luau?$/i.test(e.name));
  if (init) {
    const s = scriptDeFichier(init.name)!;
    noeud = { nom, classe: s.classe, source: lire(path.join(d, init.name)), enfants: [], garder: false };
  }
  appliquerMeta(ctx, noeud, path.join(d, 'init.meta.json'), true);
  for (const e of entrees) {
    if (e === init || /^init\.meta\.json$/i.test(e.name) || /^init\./i.test(e.name)) continue;
    const f = path.join(d, e.name);
    if (ignore(ctx, f)) continue;
    const enfant = e.isDirectory() ? depuisDossier(ctx, f, e.name, true) : e.isFile() ? depuisFichier(ctx, f) : null;
    if (enfant) noeud.enfants.push(enfant);
  }
  return noeud;
}

function depuisChemin(ctx: Contexte, p: string, nom: string): Noeud | null {
  if (!fs.existsSync(p)) return null;
  return fs.statSync(p).isDirectory() ? depuisDossier(ctx, p, nom) : depuisFichier(ctx, p, nom);
}

/** Un nœud de l'arbre d'un fichier projet. */
function depuisDefinition(ctx: Contexte, base: string, nom: string, def: Record<string, unknown>, profondeur: number): Noeud | null {
  let noeud: Noeud | null = null;
  const aChemin = typeof def.$path === 'string';
  if (aChemin) {
    const p = path.resolve(base, def.$path as string);
    noeud = depuisChemin(ctx, p, nom);
    if (!noeud) {
      ctx.avertissements.push(`Dossier introuvable (pas encore compilé ?) : ${path.relative(ctx.racine, p)}`);
      return null;
    }
    if (typeof def.$className === 'string' && noeud.classe === 'Folder') noeud.classe = def.$className;
    noeud.racine = true;
  } else {
    const classe = typeof def.$className === 'string' ? def.$className : profondeur === 1 ? nom : 'Folder';
    noeud = { nom, classe, enfants: [], garder: true };
  }
  ajouterProprietes(noeud, def.$properties, def.$attributes);
  poserId(noeud, def.$id);
  // Enfants inconnus : comme Rojo (supprimés sous un `$path`), sauf pour un service entier
  // (on protège la map) à moins que le projet le demande explicitement.
  if (typeof def.$ignoreUnknownInstances === 'boolean')
    noeud.garder = profondeur === 1 && aChemin ? def.$ignoreUnknownInstances !== false : def.$ignoreUnknownInstances;
  else noeud.garder = !aChemin || profondeur === 1;

  for (const [cle, enfant] of Object.entries(def)) {
    if (cle.startsWith('$') || !enfant || typeof enfant !== 'object') continue;
    const n = depuisDefinition(ctx, base, cle, enfant as Record<string, unknown>, profondeur + 1);
    if (!n) continue;
    // Comme Rojo : sous StarterPlayer, ces deux noms désignent les conteneurs de Roblox, pas des dossiers.
    if (
      noeud.classe === 'StarterPlayer' &&
      n.classe === 'Folder' &&
      (cle === 'StarterPlayerScripts' || cle === 'StarterCharacterScripts') &&
      typeof (enfant as Record<string, unknown>).$className !== 'string'
    )
      n.classe = cle;
    const i = noeud.enfants.findIndex((e) => e.nom === cle);
    if (i >= 0) noeud.enfants[i] = n;
    else noeud.enfants.push(n);
  }
  return noeud;
}

/** Un fichier projet imbriqué (paquet npm avec son default.project.json). */
function depuisProjet(ctx: Contexte, f: string, nom: string, nomDuProjet = false): Noeud | null {
  if (ctx.profondeurProjets > 8) return null;
  try {
    const p = lireProjetRojo(f) as ReturnType<typeof lireProjetRojo> & { name?: unknown };
    ctx.profondeurProjets++;
    const n = depuisDefinition(ctx, path.dirname(f), nomDuProjet && typeof p.name === 'string' && p.name ? p.name : nom, p.tree, 2);
    ctx.profondeurProjets--;
    return n;
  } catch (e) {
    ctx.avertissements.push(`Projet illisible : ${path.relative(ctx.racine, f)} (${(e as Error).message})`);
    return null;
  }
}

// ---------- propriétés SharedString ----------
// Un plugin ne peut pas les écrire (MeshPart.PhysicalConfigData…). Lupo fabrique un petit modèle .rbxmx
// avec l'instance et ces seules propriétés (format de Rojo explicite : { "SharedString": "<base64>" }) ;
// le plugin crée l'instance à partir de ce modèle puis pose le reste comme d'habitude.

/** Modèles « de base » : empreinte → XML (converti en binaire par Lune quand le plugin le demande). */
const basesXml = new Map<string, string>();

const echapperXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function xmlBase(classe: string, partages: [string, string][]): string {
  const cles = new Map<string, string>();
  const props = partages.map(([nom, b64]) => {
    const octets = Buffer.from(b64, 'base64');
    const k = crypto.createHash('md5').update(octets).digest('base64');
    cles.set(k, octets.toString('base64'));
    return `<SharedString name="${echapperXml(nom)}">${k}</SharedString>`;
  });
  return (
    `<roblox version="4"><Item class="${echapperXml(classe)}" referent="RBX0"><Properties><string name="Name">${echapperXml(classe)}</string>${props.join('')}</Properties></Item>` +
    `<SharedStrings>${[...cles].map(([k, v]) => `<SharedString md5="${k}">${v}</SharedString>`).join('')}</SharedStrings></roblox>`
  );
}

/** Retire les propriétés SharedString des nœuds et les range dans un modèle de base (champ `base`). */
function extraireBases(ctx: Contexte, n: Noeud, profondeur: number, chemin: string): void {
  const partages = Object.entries(n.proprietes ?? {}).filter(
    (e): e is [string, { SharedString: unknown }] => estObjet(e[1]) && Object.keys(e[1]).length === 1 && 'SharedString' in e[1],
  );
  if (partages.length) {
    for (const [k] of partages) delete n.proprietes![k];
    if (n.proprietes && !Object.keys(n.proprietes).length) delete n.proprietes;
    if (profondeur === 1 || n.classe === '*' || n.source !== undefined) {
      ctx.avertissements.push(`${chemin} : propriété SharedString ignorée (impossible sur un service, un modèle .rbxm ou un script).`);
    } else {
      const xml = xmlBase(
        n.classe,
        partages.map(([k, v]) => [k, String(v.SharedString)]),
      );
      const h = crypto.createHash('sha1').update(xml).digest('hex').slice(0, 20);
      basesXml.set(h, xml);
      n.base = h;
    }
  }
  for (const e of n.enfants) extraireBases(ctx, e, profondeur + 1, `${chemin}.${e.nom}`);
}

/** L'arbre du code du projet : les services (enfants du DataModel) avec ce qu'ils doivent contenir. */
export function lireArbreCode(projet: string): { racines: Noeud[]; avertissements: string[]; dossiers: string[] } {
  const f = path.join(projet, 'default.project.json');
  if (!fs.existsSync(f)) throw new Error('Ce projet n’a pas de fichier default.project.json.');
  const p = lireProjetRojo(f);
  const globs = Array.isArray(p.globIgnorePaths) ? (p.globIgnorePaths as unknown[]).map(String) : [];
  const ctx: Contexte = { racine: projet, ignores: globs.map(motifGlob), avertissements: [], profondeurProjets: 0 };
  const dossiers: string[] = [];
  const chercherChemins = (def: Record<string, unknown>) => {
    if (typeof def.$path === 'string') dossiers.push(path.resolve(projet, def.$path));
    for (const [k, v] of Object.entries(def)) if (!k.startsWith('$') && v && typeof v === 'object') chercherChemins(v as Record<string, unknown>);
  };
  chercherChemins(p.tree);
  const racines: Noeud[] = [];
  for (const [nom, def] of Object.entries(p.tree)) {
    if (nom.startsWith('$') || !def || typeof def !== 'object') continue;
    const n = depuisDefinition(ctx, projet, nom, def as Record<string, unknown>, 1);
    if (n) racines.push(n);
  }
  for (const r of racines) extraireBases(ctx, r, 1, r.nom);
  return { racines, avertissements: ctx.avertissements, dossiers };
}

function aplatir(racines: Noeud[]): Map<string, Entree> {
  const m = new Map<string, Entree>();
  const parcourir = (n: Noeud, parent: string[]) => {
    const chemin = [...parent, n.nom];
    const pa = n.proprietes || n.attributs ? JSON.stringify([n.proprietes ?? null, n.attributs ?? null]) : undefined;
    m.set(chemin.join(SEP), {
      chemin,
      classe: n.classe,
      source: n.source,
      valeur: n.valeur,
      modele: n.modele,
      proprietes: n.proprietes,
      attributs: n.attributs,
      base: n.base,
      pa,
      garder: n.garder,
    });
    for (const e of n.enfants) parcourir(e, chemin);
  };
  for (const r of racines) parcourir(r, []);
  return m;
}

/**
 * Arbre compact pour le plugin (n = nom, c = classe, s = source, v = valeur, m = modèle, pr = propriétés,
 * at = attributs, b = modèle de base (SharedString), e = enfants, x = supprimer les inconnus, r = dossier du code
 * le plus haut : vérifié puis marqué avec l'identifiant du projet).
 */
function compact(n: Noeud, dansRacine = false): Record<string, unknown> {
  const o: Record<string, unknown> = { n: n.nom, c: n.classe };
  if (n.source !== undefined) o.s = n.source;
  if (n.valeur !== undefined) o.v = n.valeur;
  if (n.modele !== undefined) o.m = n.modele;
  if (n.base !== undefined) o.b = n.base;
  if (n.proprietes) o.pr = n.proprietes;
  if (n.attributs) o.at = n.attributs;
  const racine = !!n.racine && !dansRacine;
  if (racine) o.r = true;
  if (n.enfants.length) o.e = n.enfants.map((e) => compact(e, dansRacine || racine));
  if (!n.garder) o.x = true;
  return o;
}

/** Chemins (clés de `aplatir`) des dossiers du code les plus hauts : ceux que le plugin marque `LupoProjet`. */
function clesRacines(racines: Noeud[]): string[] {
  const l: string[] = [];
  const parcourir = (n: Noeud, parent: string[]) => {
    const chemin = [...parent, n.nom];
    if (n.racine) return void l.push(chemin.join(SEP));
    for (const e of n.enfants) parcourir(e, chemin);
  };
  for (const r of racines) parcourir(r, []);
  return l;
}

// ---------- identité du projet (protège les places des autres projets) ----------

/** `.logiciel/synchro.json` : identifiant du projet (marqué dans Studio) + places choisies à la main. */
interface ConfigSynchro {
  id: string;
  places: string[];
}

const fichierConfig = (projet: string) => path.join(projet, '.logiciel', 'synchro.json');

function lireConfig(projet: string): ConfigSynchro {
  const c = lireJson<Partial<ConfigSynchro>>(fichierConfig(projet), {}); // pas encore créé : vide
  const config: ConfigSynchro = {
    id: typeof c.id === 'string' && c.id ? c.id : crypto.randomUUID(),
    places: Array.isArray(c.places) ? c.places.map(String) : [],
  };
  if (config.id !== c.id) ecrireConfig(projet, config);
  return config;
}

function ecrireConfig(projet: string, c: ConfigSynchro): void {
  try {
    ecrireJson(fichierConfig(projet), c, { finLigne: true });
  } catch (e) {
    journaliser('main', 'synchro', `synchro.json : ${(e as Error).message}`);
  }
}

/** Nom lisible du projet (affiché dans Studio si une autre synchro tombe dessus). */
function nomProjet(projet: string): string {
  const nom = lireJson<{ nom?: unknown } | null>(path.join(projet, '.logiciel', 'projet.json'), null)?.nom; // ancien projet : pas de nom
  if (typeof nom === 'string' && nom) return nom;
  return path.basename(projet);
}

/** Changements entre ce que Studio a reçu et le code actuel (parents d'abord, suppressions les plus hautes seulement). */
function differences(avant: Map<string, Entree>, apres: Map<string, Entree>): Record<string, unknown>[] {
  const ecrire: Entree[] = [];
  for (const [k, e] of apres) {
    const a = avant.get(k);
    // Services : toujours là, seulement leurs propriétés (`$properties` du projet, aussi quand elles sont toutes retirées).
    if (e.chemin.length === 1) {
      if ((e.pa ?? '') !== (a?.pa ?? '')) ecrire.push(e);
      continue;
    }
    if (
      !a ||
      a.classe !== e.classe ||
      a.source !== e.source ||
      a.valeur !== e.valeur ||
      a.modele !== e.modele ||
      a.base !== e.base ||
      a.pa !== e.pa ||
      a.garder !== e.garder
    )
      ecrire.push(e);
  }
  ecrire.sort((a, b) => a.chemin.length - b.chemin.length);
  const partis = [...avant.keys()].filter((k) => !apres.has(k));
  const partisSet = new Set(partis);
  const supprimer = partis.filter((k) => {
    const c = k.split(SEP);
    for (let i = 1; i < c.length; i++) if (partisSet.has(c.slice(0, i).join(SEP))) return false;
    return true;
  });
  return [
    ...supprimer.map((k) => ({ o: 'supprimer', p: k.split(SEP) })),
    ...ecrire.map((e) => {
      const op: Record<string, unknown> = { o: 'ecrire', p: e.chemin, c: e.classe };
      if (e.source !== undefined) op.s = e.source;
      if (e.valeur !== undefined) op.v = e.valeur;
      if (e.modele !== undefined) op.m = e.modele;
      if (e.base !== undefined) op.b = e.base;
      // Propriétés / attributs retirés depuis le dernier envoi : le plugin les retrouve tout seul
      // (liste de ce qu'il a posé, gardée sur l'objet) et les remet à leur valeur par défaut.
      if (e.proprietes) op.pr = e.proprietes;
      if (e.attributs) op.at = e.attributs;
      if (!e.garder) op.x = true;
      return op;
    }),
  ];
}

// ---------- état de la synchro, par projet ----------

interface Liaison {
  session: string;
  /** Ce que ce Studio a reçu (null = rien encore → synchro complète). */
  connu: Map<string, Entree> | null;
  /** Projet à plusieurs places : place dont ce Studio a reçu le code. */
  place?: string;
  enCours: boolean;
  aRefaire: boolean;
  /** Remplacer le code d'un autre projet présent dans la place (confirmé par l'utilisateur). */
  forcer: boolean;
  etat: StudioSynchro['etat'];
  message?: string;
  derniere?: number;
}

interface Synchro {
  projet: string;
  config: ConfigSynchro;
  surveillant: fs.FSWatcher | null;
  delai?: NodeJS.Timeout;
  racines: Noeud[];
  plat: Map<string, Entree>;
  dossiers: string[];
  probleme?: string;
  compilation: EtatSynchro['compilation'];
  erreurs?: number;
  details?: string;
  rapport: string[];
  compilateur: ChildProcess | null;
  liaisons: Map<string, Liaison>;
  /** Studios détachés à la main : plus reliés automatiquement (tant qu'ils restent ouverts). */
  refuses: Set<string>;
  /** Projet à plusieurs places : place choisie à la main pour un Studio (session → nom). */
  choixPlaces: Map<string, string>;
  /** Arbre vu par chaque place (seul son dossier `Places.<Nom>`), recalculé après chaque relecture. */
  vues: Map<string, { racines: Noeud[]; plat: Map<string, Entree> }>;
  /** Heures des relances automatiques du compilateur caché (arrêt inattendu). */
  relances?: number[];
}

/** Le code d'une seule place : dans les conteneurs `Places`, seul le dossier de cette place reste. */
function filtrerPlace(racines: Noeud[], place: string): Noeud[] {
  const f = (n: Noeud): Noeud => {
    if (n.racine) return n;
    let enfants = n.enfants.map(f);
    if (n.nom === NOM_CONTENEUR) enfants = enfants.filter((e) => e.nom === place);
    return { ...n, enfants };
  };
  return racines.map(f);
}

/** Place dont un Studio reçoit le code : reconnue par son numéro, choisie à la main, sinon la place de départ. */
function placeDe(s: Synchro, session: string): { nom?: string; devinee: boolean } {
  const places = lirePlaces(s.projet);
  if (!places?.length) return { devinee: false };
  const st = studioConnecte(session);
  const parNumero = st && st.placeId !== '0' ? places.find((p) => p.placeId === st.placeId) : undefined;
  if (parNumero) return { nom: parNumero.nom, devinee: false };
  const choisie = s.choixPlaces.get(session);
  if (choisie && places.some((p) => p.nom === choisie)) return { nom: choisie, devinee: false };
  return { nom: (places.find((p) => p.depart) ?? places[0]).nom, devinee: true };
}

function vuePour(s: Synchro, place: string | undefined): { racines: Noeud[]; plat: Map<string, Entree> } {
  if (!place) return { racines: s.racines, plat: s.plat };
  let v = s.vues.get(place);
  if (!v) {
    const racines = filtrerPlace(s.racines, place);
    v = { racines, plat: aplatir(racines) };
    s.vues.set(place, v);
  }
  return v;
}

const synchros = new Map<string, Synchro>();
const cle = (p: string) => path.resolve(p).toLowerCase();
let prevenirInterface: (projet: string, e: EtatSynchro) => void = () => {};
const tamponCompilateur = new Map<string, string>();

export function brancherSynchro(cb: (projet: string, e: EtatSynchro) => void): void {
  prevenirInterface = cb;
  ecouterStudio(studiosChanges);
  fournirModeles(contenuModele);
}

function compterScripts(plat: Map<string, Entree>): number {
  let n = 0;
  for (const e of plat.values()) if (e.source !== undefined) n++;
  return n;
}

export function etatSynchro(projet: string): EtatSynchro {
  const s = synchros.get(cle(projet));
  if (!s) return { actif: false, compilation: 'inconnue', scripts: 0, studios: [] };
  return {
    actif: true,
    compilation: s.compilation,
    erreurs: s.erreurs,
    details: s.compilation === 'erreurs' ? s.details : undefined,
    probleme: s.probleme,
    scripts: compterScripts(s.plat),
    places: lirePlaces(s.projet)?.map((p) => p.nom),
    universeId: lireJeu(s.projet)?.universeId,
    studios: [...s.liaisons.values()].map((l) => {
      const st = studioConnecte(l.session);
      const place = placeDe(s, l.session);
      return {
        session: l.session,
        nom: st?.nom ?? 'Studio',
        placeId: st?.placeId ?? '0',
        etat: l.etat,
        message: l.message,
        place: place.nom,
        placeDevinee: place.nom ? place.devinee : undefined,
        derniere: l.derniere,
        manuels: st?.manuels?.length ? st.manuels : undefined,
        manuelsTotal: st?.manuels?.length ? st.manuelsTotal : undefined,
      };
    }),
  };
}

const prevenir = (s: Synchro) => prevenirInterface(s.projet, etatSynchro(s.projet));

/** Relit le code du projet. */
function relire(s: Synchro): void {
  try {
    const r = lireArbreCode(s.projet);
    s.racines = r.racines;
    s.plat = aplatir(r.racines);
    s.vues.clear();
    s.dossiers = r.dossiers;
    s.probleme = r.avertissements.length ? r.avertissements.slice(0, 3).join('\n') : undefined;
  } catch (e) {
    s.probleme = (e as Error).message;
  }
}

/** Envoie à un Studio ce qui lui manque (tout, la première fois). */
async function pousser(s: Synchro, l: Liaison): Promise<void> {
  if (l.enCours) {
    l.aRefaire = true;
    return;
  }
  // Place d'un autre projet : on n'y touche plus tant que l'utilisateur n'a pas confirmé.
  if (l.etat === 'conflit' && !l.forcer) return;
  // Projet à plusieurs places : seulement le code de la place de ce Studio. Changement de place → tout renvoyer.
  const place = placeDe(s, l.session).nom;
  const { racines, plat } = vuePour(s, place);
  if (place !== l.place) l.connu = null;
  // Un nouveau dossier du code (ex. `out/server` compilé après la liaison) : synchro complète, pour que le
  // plugin le marque du projet (sinon, au lancement suivant, il passerait pour le code d'un autre projet).
  const connu = l.connu;
  const complet = connu === null || clesRacines(racines).some((k) => !connu.has(k));
  const ops = complet ? null : differences(connu!, plat);
  if (ops && !ops.length) {
    if (l.etat !== 'ok') {
      l.etat = 'ok';
      prevenir(s);
    }
    return;
  }
  l.enCours = true;
  l.etat = 'envoi';
  l.message = undefined;
  prevenir(s);
  try {
    const r = complet
      ? await envoyerAuStudio(l.session, 'synchro', {
          complet: true,
          racines: racines.map((n) => compact(n)),
          projet: { id: s.config.id, nom: nomProjet(s.projet) },
          forcer: l.forcer,
        })
      : await envoyerAuStudio(l.session, 'synchro', { complet: false, ops });
    if (!s.liaisons.has(l.session)) return; // détaché entre-temps
    const erreurs = Array.isArray(r.erreurs) ? (r.erreurs as unknown[]).map(String) : [];
    if (r.conflit && typeof r.conflit === 'object') {
      const c = r.conflit as { nom?: string; dossier?: string };
      l.etat = 'conflit';
      l.connu = null;
      l.message = c.nom
        ? `Cette place contient le code du projet « ${c.nom} » (${c.dossier ?? 'dossier TS'}). Rien n’a été touché.`
        : `Cette place contient déjà des scripts qui ne viennent pas de ce projet (${c.dossier ?? 'dossier TS'}). Rien n’a été touché.`;
      console.log('[synchro]', `${path.basename(s.projet)} → ${studioConnecte(l.session)?.nom ?? 'Studio'} : refusé, ${l.message}`);
    } else if (erreurs.length) {
      l.etat = 'erreur';
      l.message = erreurs.slice(0, 3).join('\n');
      l.connu = null; // la prochaine fois : tout comparer
      journaliser('main', 'synchro', `${path.basename(s.projet)} : ${erreurs.slice(0, 5).join(' | ')}`);
    } else {
      l.etat = 'ok';
      l.forcer = false;
      l.connu = plat;
      l.place = place;
      l.derniere = Date.now();
      // Propriétés impossibles à poser (nom ou valeur inconnus…) : signalées sans bloquer la synchro.
      const avert = Array.isArray(r.avertissements) ? (r.avertissements as unknown[]).map(String) : [];
      l.message = avert.length ? `Avertissements :\n${avert.slice(0, 4).join('\n')}${avert.length > 4 ? `\n(+${avert.length - 4})` : ''}` : undefined;
      const n = (k: string) => Number(r[k] ?? 0);
      console.log(
        '[synchro]',
        `${path.basename(s.projet)} → ${studioConnecte(l.session)?.nom ?? 'Studio'} : ${complet ? 'complète' : `${ops!.length} changement(s)`} (créés ${n('crees')}, modifiés ${n('modifies')}, supprimés ${n('supprimes')})`,
      );
    }
  } catch (e) {
    l.etat = 'erreur';
    l.message = (e as Error).message;
    l.connu = null;
  } finally {
    l.enCours = false;
  }
  prevenir(s);
  if (l.aRefaire && s.liaisons.has(l.session)) {
    l.aRefaire = false;
    void pousser(s, l);
  }
}

function pousserPartout(s: Synchro): void {
  for (const l of s.liaisons.values()) void pousser(s, l);
}

function lier(s: Synchro, session: string, forcer = false): void {
  // Un Studio ne reçoit le code que d'un seul projet.
  for (const autre of synchros.values()) {
    if (autre !== s && autre.liaisons.delete(session)) prevenir(autre);
  }
  const existant = s.liaisons.get(session);
  if (existant) {
    if (forcer) {
      existant.forcer = true;
      existant.connu = null;
      existant.etat = 'attente';
      void pousser(s, existant);
    }
    return;
  }
  const l: Liaison = { session, connu: null, enCours: false, aRefaire: false, forcer, etat: 'attente' };
  s.liaisons.set(session, l);
  void pousser(s, l);
}

/**
 * Relie tout seul les Studios dont on est SÛR qu'ils sont à ce projet :
 * - la place du jeu relié (panneau Roblox) ;
 * - une place choisie à la main auparavant pour ce projet (`.logiciel/synchro.json`) ;
 * - projet pas relié : le seul Studio ouvert, s'il a une place pas encore publiée.
 * Sinon, l'utilisateur choisit dans le menu. Et dans tous les cas le plugin refuse d'écraser
 * le code d'un autre projet (marque `LupoProjet` sur les dossiers du code).
 */
function lierAuto(s: Synchro, e: EtatStudio): void {
  const placeJeu = lireJeu(s.projet)?.placeId;
  // Projet à plusieurs places : chaque place reliée à son numéro Roblox.
  const numeros = new Set((lirePlaces(s.projet) ?? []).map((p) => p.placeId).filter((id) => id !== '0'));
  const libres = e.studios.filter((st) => st.aJour && !s.refuses.has(st.session) && ![...synchros.values()].some((o) => o !== s && o.liaisons.has(st.session)));
  for (const st of libres) {
    if ((placeJeu && st.placeId === placeJeu) || (st.placeId !== '0' && (s.config.places.includes(st.placeId) || numeros.has(st.placeId)))) lier(s, st.session);
  }
  if (!placeJeu && !s.liaisons.size && e.studios.length === 1 && libres.length === 1 && libres[0].placeId === '0') lier(s, libres[0].session);
}

function studiosChanges(e: EtatStudio): void {
  const presents = new Set(e.studios.map((st) => st.session));
  for (const s of synchros.values()) {
    let change = false;
    for (const id of [...s.liaisons.keys()]) {
      if (!presents.has(id)) {
        s.liaisons.delete(id);
        change = true;
      }
    }
    for (const id of [...s.refuses]) if (!presents.has(id)) s.refuses.delete(id);
    const avant = s.liaisons.size;
    lierAuto(s, e);
    // Studio relié : ses changements faits à la main (liste du plugin) peuvent avoir bougé.
    if (change || s.liaisons.size !== avant || s.liaisons.size) prevenir(s);
  }
}

// ---------- modèles .rbxm / .rbxmx (le plugin les demande par leur empreinte) ----------

const modelesBinaires = new Map<string, Buffer>();

/** .rbxmx (XML) → .rbxm binaire avec Lune : le plugin ne lit que le binaire (SerializationService). */
function convertirRbxmx(f: string): Promise<Buffer> {
  const sortie = path.join(os.tmpdir(), `lupo-modele-${process.pid}-${Date.now()}.rbxm`);
  return new Promise((resolve, reject) => {
    execFile(outil('lune.exe'), ['run', ressource('modele.luau'), f, sortie], { windowsHide: true, timeout: 60_000 }, (err, stdout, stderr) => {
      try {
        if (err) throw new Error((/ERREUR (.*)/.exec(`${stdout}`)?.[1] ?? `${stderr || err.message}`).slice(0, 500));
        resolve(fs.readFileSync(sortie));
      } catch (e) {
        reject(e);
      } finally {
        fs.rmSync(sortie, { force: true });
      }
    });
  });
}

/** Contenu binaire d'un modèle du code (null s'il est inconnu ou a changé depuis). */
export async function contenuModele(h: string): Promise<Buffer | null> {
  const xml = basesXml.get(h);
  const f = modelesConnus.get(h);
  if (!xml && (!f || !fs.existsSync(f) || empreinte(f) !== h)) return null;
  let b = modelesBinaires.get(h);
  if (!b) {
    if (xml) {
      // Modèle de base (SharedString) : écrit dans un fichier temporaire pour Lune.
      const tmp = path.join(os.tmpdir(), `lupo-base-${process.pid}-${h}.rbxmx`);
      fs.writeFileSync(tmp, xml, 'utf8');
      try {
        b = await convertirRbxmx(tmp);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    } else b = f!.toLowerCase().endsWith('.rbxmx') ? await convertirRbxmx(f!) : fs.readFileSync(f!);
    modelesBinaires.set(h, b);
    if (modelesBinaires.size > 30) modelesBinaires.delete(modelesBinaires.keys().next().value!);
  }
  return b;
}

function surveiller(s: Synchro): fs.FSWatcher | null {
  try {
    return fs.watch(s.projet, { recursive: true }, (_ev, nom) => {
      if (!nom) return;
      const f = path.join(s.projet, nom);
      const bas = f.toLowerCase();
      const utile = bas.endsWith('.project.json') || s.dossiers.some((d) => bas === d.toLowerCase() || bas.startsWith(d.toLowerCase() + path.sep));
      if (!utile) return;
      clearTimeout(s.delai);
      s.delai = setTimeout(() => {
        relire(s);
        prevenir(s);
        pousserPartout(s);
      }, 250);
    });
  } catch (e) {
    s.probleme = `Surveillance des fichiers impossible : ${(e as Error).message}`;
    return null;
  }
}

// ---------- compilateur roblox-ts caché (rbxtsc -w) ----------

function demarrerCompilateur(s: Synchro): void {
  if (!fs.existsSync(path.join(s.projet, 'tsconfig.json'))) return;
  const installer = reparerPaquetsRobloxTs(s.projet);
  const commande = installer ? 'npm.cmd install --no-audit --no-fund && npx.cmd rbxtsc -w' : 'npx.cmd rbxtsc -w';
  s.compilation = 'encours';
  let p: ChildProcess;
  try {
    p = spawn('cmd.exe', ['/d', '/s', '/c', commande], {
      cwd: s.projet,
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, FORCE_COLOR: '0', NO_COLOR: '1' },
    });
  } catch (e) {
    s.compilation = 'inconnue';
    s.probleme = `Compilateur impossible à lancer : ${(e as Error).message}`;
    return;
  }
  s.compilateur = p;
  let fin = ''; // dernière sortie, pour comprendre un arrêt inattendu
  const lireSortie = (d: Buffer) => {
    const texte = d.toString('utf8');
    // eslint-disable-next-line no-control-regex
    fin = (fin + texte.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1bc/g, '')).slice(-1500);
    sortieCompilateur(s.projet, texte);
  };
  p.stdout?.on('data', lireSortie);
  p.stderr?.on('data', lireSortie);
  p.on('error', (e) => {
    if (s.compilateur !== p) return;
    s.compilateur = null;
    s.compilation = 'inconnue';
    s.probleme = `Compilateur : ${e.message}`;
    prevenir(s);
  });
  p.on('exit', (code) => {
    if (s.compilateur !== p) return; // arrêté par Lupo
    s.compilateur = null;
    s.compilation = 'inconnue';
    // npm a répondu mais a échoué (cache abîmé, réseau…) : Node est bien là, ce n'est pas « Node.js manquant ».
    const npmEchoue = /npm (error|ERR!)/i.test(fin);
    const sansNode = code === 9009 || (code === 1 && !npmEchoue && !fs.existsSync(path.join(s.projet, 'node_modules', 'roblox-ts')));
    // Arrêt inattendu : relancé tout seul (3 fois au plus en 5 min), la fin de sa sortie va dans le journal.
    const maintenant = Date.now();
    s.relances = (s.relances ?? []).filter((h) => maintenant - h < 5 * 60_000);
    const relancer = !sansNode && !npmEchoue && s.relances.length < 3;
    s.probleme = sansNode
      ? 'Node.js est nécessaire pour compiler le TypeScript : Réglages → Agents → Node.js → « Installer Node.js », puis rouvre le projet.'
      : npmEchoue
        ? 'npm a échoué (cache npm abîmé ou réseau ?) : ouvre un terminal, lance « npm cache verify », puis rouvre le projet.'
        : relancer
          ? `Le compilateur TypeScript s’est arrêté (code ${code}) : relance…`
          : `Le compilateur TypeScript s’est arrêté (code ${code}) plusieurs fois. Rouvre le projet pour le relancer.`;
    const derniers = fin.trim().split(/\r?\n/).slice(-12).join('\n');
    journaliser('main', 'synchro', `${path.basename(s.projet)} : ${s.probleme}${derniers ? `\nFin de sa sortie :\n${derniers}` : ''}`);
    if (relancer) {
      s.relances.push(maintenant);
      setTimeout(() => {
        if (synchros.get(cle(s.projet)) !== s || s.compilateur) return; // projet fermé, ou déjà relancé
        s.probleme = undefined;
        demarrerCompilateur(s);
        prevenir(s);
      }, 2000);
    }
    prevenir(s);
  });
}

/** `attendre` : en quittant Lupo, arrêter avant de rendre la main (sinon rbxtsc resterait ouvert). */
function arreterCompilateur(s: Synchro, attendre = false): void {
  const p = s.compilateur;
  s.compilateur = null;
  if (p?.pid) {
    // cmd.exe → npx → node : arrêter tout l'arbre de processus.
    const args = ['/pid', String(p.pid), '/T', '/F'];
    try {
      if (attendre) spawnSync('taskkill', args, { windowsHide: true, timeout: 5000 });
      else spawn('taskkill', args, { windowsHide: true }).on('error', () => {});
    } catch {
      p.kill();
    }
  }
}

// ---------- commandes ----------

export function demarrerSynchro(projet: string): EtatSynchro {
  const k = cle(projet);
  let s = synchros.get(k);
  if (!s) {
    s = {
      projet,
      config: lireConfig(projet),
      surveillant: null,
      racines: [],
      plat: new Map(),
      dossiers: [],
      compilation: fs.existsSync(path.join(projet, 'tsconfig.json')) ? 'inconnue' : 'ok',
      rapport: [],
      compilateur: null,
      liaisons: new Map(),
      refuses: new Set(),
      choixPlaces: new Map(),
      vues: new Map(),
    };
    synchros.set(k, s);
    relire(s);
    s.surveillant = surveiller(s);
    demarrerCompilateur(s);
    lierAuto(s, etatStudio());
    prevenir(s);
  }
  return etatSynchro(projet);
}

export function arreterSynchro(projet: string, attendre = false): EtatSynchro {
  const s = synchros.get(cle(projet));
  if (s) {
    s.surveillant?.close();
    clearTimeout(s.delai);
    arreterCompilateur(s, attendre);
    synchros.delete(cle(projet));
    prevenir(s);
  }
  tamponCompilateur.delete(cle(projet));
  return etatSynchro(projet);
}

export function arreterToutesSynchros(): void {
  for (const s of [...synchros.values()]) arreterSynchro(s.projet, true);
}

/** Relier / détacher un Studio à la main (menu du bouton Synchro). `forcer` : remplacer le code d'un autre projet. */
export function lierStudio(projet: string, session: string, oui: boolean, forcer = false): EtatSynchro {
  if (!synchros.has(cle(projet))) demarrerSynchro(projet);
  const s = synchros.get(cle(projet))!;
  const st = studioConnecte(session);
  if (oui) {
    if (!st) throw new Error('Ce Studio n’est plus connecté.');
    s.refuses.delete(session);
    if (st.placeId !== '0' && !s.config.places.includes(st.placeId)) {
      s.config.places.push(st.placeId);
      ecrireConfig(s.projet, s.config);
    }
    lier(s, session, forcer);
  } else {
    s.liaisons.delete(session);
    s.refuses.add(session);
    if (st && s.config.places.includes(st.placeId)) {
      s.config.places = s.config.places.filter((p) => p !== st.placeId);
      ecrireConfig(s.projet, s.config);
    }
  }
  prevenir(s);
  return etatSynchro(projet);
}

/**
 * Projet à plusieurs places : ce Studio reçoit le code de la place `place`. Si sa place est publiée, son numéro
 * est retenu pour cette place (reconnue toute seule la prochaine fois). Le Studio est relié s'il ne l'était pas.
 */
export function choisirPlaceStudio(projet: string, session: string, place: string): EtatSynchro {
  if (!synchros.has(cle(projet))) demarrerSynchro(projet);
  const s = synchros.get(cle(projet))!;
  const st = studioConnecte(session);
  if (!st) throw new Error('Ce Studio n’est plus connecté.');
  if (!lirePlaces(projet)?.some((p) => p.nom === place)) throw new Error(`Place « ${place} » introuvable.`);
  s.choixPlaces.set(session, place);
  if (st.placeId !== '0') enregistrerNumero(projet, place, st.placeId);
  s.refuses.delete(session);
  const l = s.liaisons.get(session);
  if (l) void pousser(s, l);
  else lier(s, session);
  prevenir(s);
  return etatSynchro(projet);
}

/**
 * La liste des places a changé (panneau Roblox) : relier les Studios reconnus et renvoyer à chacun le code de sa place.
 * `relancer` : redémarrer le compilateur caché (après la suppression d'un dossier, `rbxtsc -w` garde les fichiers
 * disparus en mémoire et affiche « File … not found » jusqu'à sa relance).
 */
export function rafraichirPlaces(projet: string, relancer = false): void {
  const s = synchros.get(cle(projet));
  if (!s) return;
  if (relancer && s.compilateur) {
    arreterCompilateur(s);
    demarrerCompilateur(s);
  }
  relire(s);
  lierAuto(s, etatStudio());
  pousserPartout(s);
  prevenir(s);
}

/** Tout renvoyer (synchro complète) : répare un script modifié ou supprimé dans Studio. */
export function renvoyerSynchro(projet: string): EtatSynchro {
  const s = synchros.get(cle(projet));
  if (s) {
    relire(s);
    for (const l of s.liaisons.values()) {
      if (l.etat === 'conflit') continue; // demande une confirmation à part
      l.connu = null;
    }
    pousserPartout(s);
  }
  return etatSynchro(projet);
}

/** Sortie du compilateur (caché, ou terminal « TypeScript ») : on y lit son état et ses erreurs. */
export function sortieCompilateur(projet: string, donnees: string): void {
  const k = cle(projet);
  const s = synchros.get(k);
  if (!s) return;
  // eslint-disable-next-line no-control-regex
  const texte = ((tamponCompilateur.get(k) ?? '') + donnees).replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1bc/g, '');
  const lignes = texte.split(/\r?\n/);
  tamponCompilateur.set(k, lignes.pop()!.slice(-500));
  for (const ligne of lignes) {
    const fin = /Found (\d+) errors?\. Watching for file changes/.exec(ligne);
    if (fin) {
      s.erreurs = Number(fin[1]);
      s.compilation = s.erreurs ? 'erreurs' : 'ok';
      s.details =
        s.rapport
          .filter((l) => l.trim())
          .slice(0, 8)
          .join('\n') || undefined;
      s.rapport = [];
      prevenir(s);
    } else if (/Starting (incremental )?compilation/.test(ligne)) {
      s.rapport = [];
      if (s.compilation !== 'encours') {
        s.compilation = 'encours';
        prevenir(s);
      }
    } else if (s.rapport.length < 60) {
      s.rapport.push(ligne.replace(/^\[\d\d:\d\d:\d\d\]\s*/, ''));
    }
  }
}
