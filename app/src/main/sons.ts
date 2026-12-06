// Onglet Sons : fichier `listeSons.json` du jeu (actions → sons possibles), sons Roblox téléchargés pour les écouter,
// recherche dans le Creator Store et envoi d'un son du PC sur Roblox.
//
// Format : `FichierSons` (shared/api.ts). Le jeu lit ce fichier par un module :
//   - TypeScript : `src/shared/listeSons.json` + `src/shared/sons.ts` (`jouerSon("Nom")`), copié du modèle « complet » ;
//   - Luau : le `$path` de default.project.json qui finit par `listeSons.json` (sinon le dossier de ReplicatedStorage).
import { app, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ActionSon, Asset, CreationSon, EtatSons, FichierSons, RefSonLocal, SonCreatorStore, SonFreesound, SonOuvert, UsageSon, VarianteSon } from '../shared/api';
import { parcourir } from './carte';
import { ressource } from './chemins';
import { envoyer, etat, projetOuvert } from './etat';
import { lireJson } from './fichiersJson';
import { cleRobloxCompte, cleRobloxPour, dechiffrer, lireReglagesFichier } from './reglages';
import { envoyerModeleRoblox } from './roblox';

const NOM_FICHIER = 'listeSons.json';
const EXTENSIONS_SON = ['mp3', 'ogg', 'wav', 'flac'];
const estScript = (n: string) => /\.(luau|lua|tsx?)$/i.test(n) && !/\.d\.ts$/i.test(n);

// ---------- Où est le fichier ----------

const estTs = (projet: string) => fs.existsSync(path.join(projet, 'tsconfig.json'));

/** Dossiers générés d'un projet TypeScript : du Luau compilé, à ne pas lire. */
function ignorerGeneres(projet: string): (p: string) => boolean {
  if (!estTs(projet)) return () => false;
  const g = [path.join(projet, 'out'), path.join(projet, 'include')].map((p) => p.toLowerCase());
  return (p) => g.includes(p.toLowerCase());
}

/** Chemin relatif (avec /) de `listeSons.json`, ou null si Lupo ne sait pas où le ranger. */
export function fichierSons(projet: string): string | null {
  if (estTs(projet)) return `src/shared/${NOM_FICHIER}`;
  const arbre = lireJson<{ tree?: Record<string, unknown> } | null>(path.join(projet, 'default.project.json'), null)?.tree;
  if (!arbre) return null;
  // 1) Déjà rangé quelque part dans le projet.
  let trouve: string | null = null;
  const fouiller = (n: unknown) => {
    if (trouve || !n || typeof n !== 'object') return;
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      if (k === '$path' && typeof v === 'string' && v.replace(/\\/g, '/').toLowerCase().endsWith('/' + NOM_FICHIER.toLowerCase())) trouve = v;
      else if (!k.startsWith('$')) fouiller(v);
    }
  };
  fouiller(arbre);
  if (trouve) return (trouve as string).replace(/\\/g, '/');
  // 2) Dossier de ReplicatedStorage (le serveur et les clients le voient).
  const rs = arbre.ReplicatedStorage as Record<string, unknown> | undefined;
  const p = rs?.$path;
  if (typeof p === 'string' && fs.existsSync(path.join(projet, p)) && fs.statSync(path.join(projet, p)).isDirectory()) return `${p.replace(/\\/g, '/').replace(/\/$/, '')}/${NOM_FICHIER}`;
  return null;
}

// ---------- Lecture / écriture ----------

const nombre = (v: unknown, defaut: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : defaut);
const texte = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Id Roblox propre (`rbxassetid://123`) ; accepte un nombre, un lien du Creator Store… */
export function idSon(v: unknown): string | null {
  const m = /(\d{4,})/.exec(String(v ?? ''));
  return m ? `rbxassetid://${m[1]}` : null;
}

function varianteDe(v: unknown): VarianteSon | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = idSon(o.id);
  if (!id) return null;
  const nom = texte(o.nom, 120);
  const s: VarianteSon = { id, ...(nom ? { nom } : {}), volume: nombre(o.volume, 0.5, 0, 10), vitesse: nombre(o.vitesse, 1, 0.05, 10) };
  const debut = nombre(o.debut, 0, 0, 3600);
  const fin = nombre(o.fin, 0, 0, 3600);
  if (debut > 0) s.debut = round(debut);
  if (fin > debut) s.fin = round(fin);
  const chance = nombre(o.chance, 1, 0, 1000);
  if (chance !== 1) s.chance = round(chance);
  return s;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Nettoie un fichier (venu de l'interface ou du disque) : valeurs bornées, champs inconnus retirés. */
export function nettoyerSons(brut: unknown): FichierSons {
  const actions: Record<string, ActionSon> = {};
  const src = brut && typeof brut === 'object' ? (brut as { actions?: unknown }).actions : null;
  if (src && typeof src === 'object') {
    for (const [nom, v] of Object.entries(src as Record<string, unknown>)) {
      const n = nom.trim().slice(0, 60);
      if (!n || !v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      // Ordre des champs = ordre dans le fichier (lisible : description d'abord, sons à la fin).
      const a = {} as ActionSon;
      const d = texte(o.description, 300);
      if (d) a.description = d;
      const c = texte(o.categorie, 60);
      if (c) a.categorie = c;
      const variation = nombre(o.variation, 0, 0, 0.9);
      if (variation > 0) a.variation = round(variation);
      const limite = nombre(o.limite, 0, 0, 120);
      if (limite > 0) a.limite = round(limite);
      const g = texte(o.groupeLimite, 60);
      if (g && a.limite) a.groupeLimite = g;
      a.sons = (Array.isArray(o.sons) ? o.sons : []).map(varianteDe).filter((x): x is VarianteSon => !!x).slice(0, 50);
      actions[n] = a;
    }
  }
  return { version: 1, actions };
}

/** Le jeu semble déjà jouer des sons à lui (plusieurs ids rbxassetid ou SoundId dans le code). */
function sonsDansLeCode(projet: string): boolean {
  let n = 0;
  for (const f of parcourir(path.join(projet, 'src'), estScript, 2000, ignorerGeneres(projet))) {
    if (/[\\/]sons\.ts$/i.test(f)) continue;
    try {
      if (fs.statSync(f).size > 512 * 1024) continue;
      const t = fs.readFileSync(f, 'utf8');
      if (/SoundId|Instance\.new\(\s*["']Sound["']/.test(t)) n += (t.match(/rbxassetid:\/\/\d+|\b\d{9,}\b/g) ?? []).length;
    } catch {
      /* fichier illisible */
    }
    if (n >= 3) return true;
  }
  return false;
}

export function etatSons(projet: string): EtatSons {
  const rel = fichierSons(projet);
  const typescript = estTs(projet);
  if (!rel) return { fichier: null, existe: false, typescript, sons: null, sonsDansLeCode: sonsDansLeCode(projet) };
  const f = path.join(projet, ...rel.split('/'));
  if (!fs.existsSync(f)) return { fichier: rel, existe: false, typescript, sons: null, sonsDansLeCode: sonsDansLeCode(projet) };
  try {
    const brut = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\u{FEFF}/u, '')) as unknown;
    return { fichier: rel, existe: true, typescript, sons: nettoyerSons(brut), sonsDansLeCode: false };
  } catch (e) {
    return { fichier: rel, existe: true, typescript, sons: null, sonsDansLeCode: false, erreur: `${rel} est illisible : ${(e as Error).message}` };
  }
}

export function ecrireSons(projet: string, brut: unknown): void {
  const rel = fichierSons(projet);
  if (!rel) throw new Error('Lupo ne sait pas où ranger les sons de ce jeu.');
  const f = path.join(projet, ...rel.split('/'));
  // Fichier cassé à la main ou par un agent : on ne l'écrase pas sans le dire.
  if (fs.existsSync(f)) {
    try {
      JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\u{FEFF}/u, ''));
    } catch {
      throw new Error(`${rel} est illisible : corrige-le avant de modifier les sons.`);
    }
  }
  const contenu = JSON.stringify(nettoyerSons(brut), null, '\t') + '\n';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, contenu, 'utf8');
  fs.renameSync(tmp, f);
}

/** Projet TypeScript : crée `listeSons.json` (vide) + `sons.ts` (module du modèle « complet »). */
export function preparerSons(projet: string): EtatSons {
  if (!estTs(projet)) throw new Error('La préparation automatique est réservée aux jeux en TypeScript : demande-la à un agent.');
  const dossier = path.join(projet, 'src', 'shared');
  fs.mkdirSync(dossier, { recursive: true });
  const module = path.join(dossier, 'sons.ts');
  if (!fs.existsSync(module)) fs.copyFileSync(ressource(path.join('modeles', 'complet', 'src', 'shared', 'sons.ts')), module);
  const f = path.join(dossier, NOM_FICHIER);
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify({ version: 1, actions: {} }, null, '\t') + '\n', 'utf8');
  return etatSons(projet);
}

/** Où le code joue chaque action : lignes qui contiennent "Nom" (ou 'Nom'). */
export function usagesSons(projet: string, noms: string[]): Record<string, UsageSon[]> {
  const r: Record<string, UsageSon[]> = {};
  const voulus = noms.filter((n) => typeof n === 'string' && n.length > 0).slice(0, 500);
  if (!voulus.length) return r;
  for (const n of voulus) r[n] = [];
  const exp = new RegExp(`["'\`](${voulus.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})["'\`]`, 'g');
  for (const f of parcourir(path.join(projet, 'src'), estScript, 4000, ignorerGeneres(projet))) {
    let t: string;
    try {
      if (fs.statSync(f).size > 1024 * 1024) continue;
      t = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    if (!exp.test(t)) continue;
    exp.lastIndex = 0;
    const lignes = t.split(/\r?\n/);
    for (let i = 0; i < lignes.length; i++) {
      // Lignes de définition dans un ancien tableau de sons (Nom = { ids = … }) : pas un usage.
      if (/^\s*(--|\/\/)/.test(lignes[i])) continue;
      for (const m of lignes[i].matchAll(exp)) {
        const l = r[m[1]];
        if (l && l.length < 20 && !l.some((u) => u.fichier === f && u.ligne === i + 1)) l.push({ fichier: f, ligne: i + 1 });
      }
    }
  }
  return r;
}

// ---------- Sons Roblox : téléchargement + cache ----------

const dossierCache = () => path.join(app.getPath('userData'), 'sons-roblox');
const enCours = new Map<string, Promise<Uint8Array>>();

function dansCache(num: string): string | null {
  try {
    const f = fs.readdirSync(dossierCache()).find((n) => n.split('.')[0] === num);
    return f ? path.join(dossierCache(), f) : null;
  } catch {
    return null;
  }
}

export function sonRoblox(brut: string): Promise<Uint8Array> {
  const id = idSon(brut);
  if (!id) return Promise.reject(new Error('Id de son invalide.'));
  const num = id.slice('rbxassetid://'.length);
  const f = dansCache(num);
  if (f) return Promise.resolve(new Uint8Array(fs.readFileSync(f)));
  let p = enCours.get(num);
  if (!p) {
    p = telecharger(num).finally(() => enCours.delete(num));
    enCours.set(num, p);
  }
  return p;
}

async function telecharger(num: string): Promise<Uint8Array> {
  const cle = cleRobloxCompte();
  if (!cle) throw new Error('Pour écouter les sons Roblox : Réglages → Services → active « Roblox Open Cloud » et colle ta clé.');
  const rep = await fetch(`https://apis.roblox.com/asset-delivery-api/v1/assetId/${num}`, {
    headers: { 'x-api-key': cle },
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!rep) throw new Error('Roblox ne répond pas (connexion ?).');
  const corps = (await rep.json().catch(() => ({}))) as { location?: string; errors?: { message?: string }[] };
  if (rep.status === 401 || rep.status === 403) throw new Error('Ta clé Roblox doit avoir la permission « legacy-asset:manage » pour écouter les sons.');
  if (!rep.ok || !corps.location) throw new Error(`Son ${num} introuvable sur Roblox (${corps.errors?.[0]?.message ?? `code ${rep.status}`}).`);
  const f = await fetch(corps.location, { signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!f?.ok) throw new Error('Téléchargement du son raté.');
  const octets = Buffer.from(await f.arrayBuffer());
  const debut = octets.subarray(0, 4).toString('latin1');
  const ext = debut === 'OggS' ? 'ogg' : debut === 'RIFF' ? 'wav' : debut === 'fLaC' ? 'flac' : 'mp3';
  fs.mkdirSync(dossierCache(), { recursive: true });
  fs.writeFileSync(path.join(dossierCache(), `${num}.${ext}`), octets);
  return new Uint8Array(octets);
}

// ---------- Creator Store ----------

export async function chercherSonsRoblox(texteRecherche: string, page?: string): Promise<{ sons: SonCreatorStore[]; suite?: string }> {
  const q = new URLSearchParams({ searchCategoryType: 'Audio', query: String(texteRecherche ?? '').slice(0, 100), maxPageSize: '30' });
  if (page) q.set('pageToken', String(page));
  const rep = await fetch(`https://apis.roblox.com/toolbox-service/v2/assets:search?${q}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!rep) throw new Error('Le Creator Store ne répond pas (connexion ?).');
  if (!rep.ok) throw new Error(`Recherche refusée par Roblox (code ${rep.status}).`);
  type Brut = { asset?: { id?: number | string; title?: string; name?: string; artist?: string; durationSeconds?: number; audioType?: string }; creator?: { name?: string } };
  const c = (await rep.json()) as { creatorStoreAssets?: Brut[]; nextPageToken?: string };
  const sons = (c.creatorStoreAssets ?? [])
    .map((x): SonCreatorStore | null => {
      const a = x.asset;
      if (!a?.id) return null;
      return { id: `rbxassetid://${a.id}`, titre: a.title || a.name || `Son ${a.id}`, artiste: a.artist || x.creator?.name, duree: a.durationSeconds, genre: a.audioType };
    })
    .filter((x): x is SonCreatorStore => !!x);
  return { sons, suite: c.nextPageToken || undefined };
}

// ---------- Son du PC → Roblox ----------

export async function envoyerSonPc(etape: (texte: string) => void): Promise<{ id: string; nom: string } | null> {
  const { cle } = cleRobloxPour(false, 'envoyer');
  const c = await dialog.showOpenDialog(etat.fenetre!, {
    title: 'Choisis un son à envoyer sur Roblox',
    filters: [{ name: 'Sons', extensions: EXTENSIONS_SON }],
    properties: ['openFile'],
  });
  const f = c.filePaths[0];
  if (c.canceled || !f) return null;
  const ext = path.extname(f).slice(1).toLowerCase();
  if (!EXTENSIONS_SON.includes(ext)) throw new Error(`Roblox accepte seulement : ${EXTENSIONS_SON.join(', ')}.`);
  const nom = path.basename(f, path.extname(f)).slice(0, 50);
  const num = await envoyerModeleRoblox(cle, f, nom, etape, { genre: 'Audio' });
  // Écoute tout de suite, même si Roblox n'a pas encore fini de vérifier le son.
  try {
    fs.mkdirSync(dossierCache(), { recursive: true });
    fs.copyFileSync(f, path.join(dossierCache(), `${num}.${ext}`));
  } catch {
    /* le son sera téléchargé plus tard */
  }
  return { id: `rbxassetid://${num}`, nom };
}

// ---------- Découpeur : ouvrir un son ----------

const EXTENSIONS_OUVRIR = ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'aac', 'opus', 'webm'];
const MAX_OUVRIR = 60 * 1024 * 1024;

function lireOctets(f: string): Uint8Array {
  if (fs.statSync(f).size > MAX_OUVRIR) throw new Error('Son trop lourd (60 Mo maximum).');
  return new Uint8Array(fs.readFileSync(f));
}

export async function choisirSonPc(): Promise<SonOuvert | null> {
  const c = await dialog.showOpenDialog(etat.fenetre!, {
    title: 'Choisis un son à découper',
    filters: [{ name: 'Sons', extensions: EXTENSIONS_OUVRIR }],
    properties: ['openFile'],
  });
  const f = c.filePaths[0];
  if (c.canceled || !f) return null;
  return { nom: path.basename(f, path.extname(f)), octets: lireOctets(f) };
}

export function lireSonLocal(ref: RefSonLocal): SonOuvert {
  if (ref && 'bibli' in ref) {
    const a = etat.bibli.lire().find((x) => x.id === String(ref.bibli));
    if (!a) throw new Error('Son introuvable dans la Bibliothèque.');
    return { nom: a.nom, octets: lireOctets(etat.bibli.absolu(a.fichier)) };
  }
  const projet = projetOuvert(ref?.projet);
  const f = path.resolve(projet, String(ref.relatif));
  if (!f.toLowerCase().startsWith(path.resolve(projet).toLowerCase() + path.sep)) throw new Error('Accès refusé.');
  return { nom: path.basename(f, path.extname(f)), octets: lireOctets(f) };
}

// ---------- Freesound (clé du service « Freesound » ; seulement CC0 et CC-BY : jeux Roblox = commerciaux) ----------

function cleFreesound(): string {
  const s = lireReglagesFichier().services?.freesound;
  const cle = s?.actif ? dechiffrer(s.cle) : undefined;
  if (!cle) throw new Error('Pour chercher sur Freesound : Réglages → Services → active « Freesound » et colle ta clé (gratuite).');
  return cle;
}

function licenceDe(url: string): 'cc0' | 'by' | null {
  const u = url.toLowerCase();
  if (u.includes('publicdomain/zero')) return 'cc0';
  if (/licenses\/by\/\d/.test(u)) return 'by';
  return null; // NC, Sampling+… : pas pour un jeu qui rapporte des Robux
}

export async function chercherFreesound(texteRecherche: string, page = 1): Promise<{ sons: SonFreesound[]; total: number; suite?: number }> {
  const cle = cleFreesound();
  const q = new URLSearchParams({
    query: String(texteRecherche ?? '').slice(0, 100),
    page: String(Math.max(1, Math.floor(Number(page) || 1))),
    page_size: '30',
    fields: 'id,name,username,duration,license,previews,url',
    filter: 'license:("Creative Commons 0" OR "Attribution")',
  });
  const appel = () =>
    fetch(`https://freesound.org/apiv2/search/text/?${q}`, { headers: { Authorization: `Token ${cle}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  let rep = await appel();
  // Filtre de licences refusé : on cherche sans, les licences sont triées plus bas.
  if (rep?.status === 400) {
    q.delete('filter');
    rep = await appel();
  }
  if (!rep) throw new Error('Freesound ne répond pas (connexion ?).');
  if (rep.status === 401 || rep.status === 403) throw new Error('Clé Freesound refusée : vérifie-la dans Réglages → Services.');
  if (!rep.ok) throw new Error(`Recherche refusée par Freesound (code ${rep.status}).`);
  type Brut = { id: number; name?: string; username?: string; duration?: number; license?: string; previews?: Record<string, string>; url?: string };
  const c = (await rep.json()) as { count?: number; next?: string | null; results?: Brut[] };
  const sons = (c.results ?? [])
    .map((r): SonFreesound | null => {
      const licence = licenceDe(r.license ?? '');
      const apercu = r.previews?.['preview-hq-mp3'] ?? r.previews?.['preview-lq-mp3'];
      if (!licence || !apercu) return null;
      return { id: r.id, nom: (r.name ?? `Son ${r.id}`).replace(/\.(wav|mp3|ogg|flac|aiff?)$/i, ''), auteur: r.username ?? '?', duree: r.duration ?? 0, licence, apercu, page: r.url ?? `https://freesound.org/s/${r.id}/` };
    })
    .filter((x): x is SonFreesound => !!x);
  return { sons, total: c.count ?? sons.length, suite: c.next ? Number(page) + 1 : undefined };
}

export async function apercuFreesound(id: number, url: string): Promise<Uint8Array> {
  const n = Math.floor(Number(id));
  const u = new URL(String(url));
  if (u.protocol !== 'https:' || !/(^|\.)freesound\.org$/i.test(u.hostname)) throw new Error('Adresse Freesound invalide.');
  const dossier = path.join(app.getPath('userData'), 'sons-freesound');
  const f = path.join(dossier, `${n}.mp3`);
  if (fs.existsSync(f)) return new Uint8Array(fs.readFileSync(f));
  const rep = await fetch(u, { signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!rep?.ok) throw new Error('Téléchargement de l’aperçu Freesound raté.');
  const octets = Buffer.from(await rep.arrayBuffer());
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(f, octets);
  return new Uint8Array(octets);
}

// ---------- Découpeur : ranger le morceau ----------

export async function creerSonBibli(d: CreationSon): Promise<{ asset: Asset; robloxId?: string; erreurRoblox?: string }> {
  const nom = String(d?.nom ?? '').trim().replace(/[<>:"/\|?*\u0000-\u001f]/g, '').slice(0, 60) || 'Son découpé';
  const octets = Buffer.from(d.octets);
  if (octets.subarray(0, 4).toString('latin1') !== 'RIFF') throw new Error('Morceau invalide.');
  if (octets.length > 20 * 1024 * 1024) throw new Error('Morceau trop long (20 Mo maximum pour Roblox) : garde une zone plus courte.');
  const tmp = path.join(os.tmpdir(), `lupo-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tmp, { recursive: true });
  const fichier = path.join(tmp, `${nom}.wav`);
  try {
    fs.writeFileSync(fichier, octets);
    let asset = etat.bibli.ajouter(fichier, {
      nom,
      type: 'son',
      source: String(d.source ?? '').slice(0, 300) || 'découpeur',
      tags: (Array.isArray(d.tags) ? d.tags : []).map(String).slice(0, 10),
    });
    envoyer('bibli:change');
    if (!d.roblox) return { asset };
    try {
      const { cle } = cleRobloxPour(false, 'envoyer');
      const num = await envoyerModeleRoblox(cle, fichier, nom, (t) => envoyer('sons:etape', t), { genre: 'Audio' });
      etat.bibli.modifier(asset.id, { robloxId: num });
      asset = { ...asset, robloxId: num };
      try {
        fs.mkdirSync(dossierCache(), { recursive: true });
        fs.copyFileSync(fichier, path.join(dossierCache(), `${num}.wav`));
      } catch {
        /* sera téléchargé plus tard */
      }
      envoyer('bibli:change');
      return { asset, robloxId: `rbxassetid://${num}` };
    } catch (e) {
      return { asset, erreurRoblox: (e as Error).message };
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------- Fenêtre « Ajouter un son » : un son Freesound tel quel → Bibliothèque + Roblox ----------

export async function ajouterFreesound(s: SonFreesound): Promise<{ id: string; nom: string }> {
  const { cle } = cleRobloxPour(false, 'envoyer'); // avant de télécharger : erreur claire sans clé Roblox
  const licence = s?.licence === 'cc0' ? 'cc0' : s?.licence === 'by' ? 'by' : null;
  if (!licence) throw new Error('Licence Freesound non prise en charge.');
  envoyer('sons:etape', 'Téléchargement depuis Freesound…');
  const octets = await apercuFreesound(Number(s.id), String(s.apercu));
  const nom = String(s.nom ?? '').trim().replace(/[<>:"/\|?*\u0000-\u001f]/g, '').slice(0, 50) || `Freesound ${s.id}`;
  const tmp = path.join(os.tmpdir(), `lupo-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tmp, { recursive: true });
  const fichier = path.join(tmp, `${nom}.mp3`);
  try {
    fs.writeFileSync(fichier, octets);
    const auteur = String(s.auteur ?? '?').slice(0, 60);
    const asset = etat.bibli.ajouter(fichier, {
      nom,
      type: 'son',
      source: `Freesound #${Math.floor(Number(s.id))} · ${auteur} · ${licence === 'cc0' ? 'CC0' : 'CC-BY (citer l’auteur)'} · ${String(s.page ?? '').slice(0, 200)}`,
      tags: ['freesound', ...(licence === 'by' ? [`auteur ${auteur}`] : [])],
    });
    envoyer('bibli:change');
    const num = await envoyerModeleRoblox(cle, fichier, nom, (t) => envoyer('sons:etape', t), { genre: 'Audio' });
    etat.bibli.modifier(asset.id, { robloxId: num });
    envoyer('bibli:change');
    try {
      fs.mkdirSync(dossierCache(), { recursive: true });
      fs.copyFileSync(fichier, path.join(dossierCache(), `${num}.mp3`));
    } catch {
      /* sera téléchargé plus tard */
    }
    return { id: `rbxassetid://${num}`, nom };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
