import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import type { BilanRestauration, ChangementVersion, VersionProjet } from '../shared/api';
import { journaliser } from './journal';

/**
 * Versions du projet (points de retour), sans git.
 * `<projet>/.logiciel/versions/` :
 *   - `index.json` : liste des versions (plus ancienne d'abord) ;
 *   - `m/<id>.json` : manifeste d'une version (chemin relatif → empreinte sha1) ;
 *   - `o/<2 car.>/<sha1>.gz` : contenu des fichiers, rangé une seule fois par empreinte (gzip).
 * Tout est synchrone : deux opérations ne peuvent pas se mélanger.
 */

/** Versions gardées (les versions publiées sur Roblox le sont toujours en plus). */
const MAX_VERSIONS = 50;
/** Fichiers plus gros : pas suivis (modèles, places…). */
const TAILLE_MAX = 2 * 1024 * 1024;
const MAX_FICHIERS = 5000;
/** Moment de calme après des modifications faites hors d'un tour d'agent, avant de créer une version. */
const DELAI_CALME = 60_000;

const DOSSIERS_IGNORES = new Set(['node_modules', 'packages', 'devpackages', 'serverpackages']);
/** Dossiers générés à la racine d'un projet roblox-ts. */
const RACINES_IGNOREES = new Set(['out', 'include']);
const FICHIERS_IGNORES = /(\.tmp|\.log|~)$|^(thumbs\.db|desktop\.ini)$/i;

type Manifeste = Record<string, string>;
interface InfoFichier {
  taille: number;
  date: number;
  h: string;
}

const dossierVersions = (projet: string) => path.join(projet, '.logiciel', 'versions');
const fichierIndex = (projet: string) => path.join(dossierVersions(projet), 'index.json');
const fichierManifeste = (projet: string, id: string) => path.join(dossierVersions(projet), 'm', `${id}.json`);
const fichierObjet = (projet: string, h: string) => path.join(dossierVersions(projet), 'o', h.slice(0, 2), `${h}.gz`);
const cle = (projet: string) => path.resolve(projet).toLowerCase();

/** Empreintes déjà calculées (taille + date inchangées → pas besoin de relire le fichier). */
const caches = new Map<string, Map<string, InfoFichier>>();

function ecrireJson(f: string, donnees: unknown): void {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(donnees), 'utf8');
  fs.renameSync(tmp, f);
}

function lireIndex(projet: string): VersionProjet[] {
  try {
    const l = JSON.parse(fs.readFileSync(fichierIndex(projet), 'utf8')) as VersionProjet[];
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

function lireManifeste(projet: string, id: string): Manifeste {
  try {
    return JSON.parse(fs.readFileSync(fichierManifeste(projet, id), 'utf8')) as Manifeste;
  } catch {
    throw new Error('Cette version est abîmée ou a été effacée.');
  }
}

function lireObjet(projet: string, h: string): Buffer {
  const f = fichierObjet(projet, h);
  if (!fs.existsSync(f)) throw new Error('Un fichier de cette version manque dans l’historique.');
  return zlib.gunzipSync(fs.readFileSync(f));
}

/** Ce chemin relatif (avec « / » ou « \ ») fait-il partie des fichiers suivis ? */
export function estSuivi(rel: string): boolean {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return false;
  if (RACINES_IGNOREES.has(parts[0].toLowerCase())) return false;
  for (const p of parts) if (p.startsWith('.') || DOSSIERS_IGNORES.has(p.toLowerCase())) return false;
  return !FICHIERS_IGNORES.test(parts[parts.length - 1]);
}

/** Chemin absolu d'un chemin relatif d'un manifeste, toujours dans le projet. */
function absolu(projet: string, rel: string): string {
  const base = path.resolve(projet);
  const abs = path.resolve(base, rel);
  if (!abs.toLowerCase().startsWith(base.toLowerCase() + path.sep)) throw new Error(`Chemin refusé : ${rel}`);
  return abs;
}

/** État actuel du projet : fichiers suivis → empreinte. */
function manifesteActuel(projet: string): Manifeste {
  const base = path.resolve(projet);
  let cache = caches.get(cle(projet));
  if (!cache) caches.set(cle(projet), (cache = new Map()));
  const vus = new Set<string>();
  const m: Manifeste = {};
  const pile = [''];
  let n = 0;
  while (pile.length) {
    const rel = pile.pop()!;
    let entrees: fs.Dirent[];
    try {
      entrees = fs.readdirSync(path.join(base, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entrees) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!estSuivi(r)) continue;
      if (e.isDirectory()) {
        pile.push(r);
        continue;
      }
      if (!e.isFile()) continue;
      const abs = path.join(base, r);
      let st: fs.Stats;
      try {
        st = fs.statSync(abs);
      } catch {
        continue;
      }
      if (st.size > TAILLE_MAX) continue;
      if (++n > MAX_FICHIERS) {
        journaliser('main', 'versions', `${projet} : plus de ${MAX_FICHIERS} fichiers, les suivants ne sont pas suivis`);
        return m;
      }
      vus.add(r);
      const connu = cache.get(r);
      if (connu && connu.taille === st.size && connu.date === st.mtimeMs) {
        m[r] = connu.h;
        continue;
      }
      try {
        const h = crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex');
        cache.set(r, { taille: st.size, date: st.mtimeMs, h });
        m[r] = h;
      } catch {
        /* fichier verrouillé ou disparu entre-temps */
      }
    }
  }
  for (const r of cache.keys()) if (!vus.has(r)) cache.delete(r);
  return m;
}

function comparer(avant: Manifeste, apres: Manifeste): ChangementVersion[] {
  const l: ChangementVersion[] = [];
  for (const [r, h] of Object.entries(apres)) {
    if (!(r in avant)) l.push({ chemin: r, etat: 'ajoute' });
    else if (avant[r] !== h) l.push({ chemin: r, etat: 'modifie' });
  }
  for (const r of Object.keys(avant)) if (!(r in apres)) l.push({ chemin: r, etat: 'supprime' });
  return l.sort((a, b) => a.chemin.localeCompare(b.chemin, 'fr'));
}

/** Titre d'une version sans titre : les fichiers changés. */
function titreAuto(changements: ChangementVersion[]): string {
  const noms = [...new Set(changements.map((c) => c.chemin.split('/').pop()!))];
  if (!noms.length) return 'Modifications';
  const montres = noms.slice(0, 3).join(', ');
  return noms.length > 3 ? `${montres} +${noms.length - 3}` : montres;
}

/** Retire les vieilles versions (au-delà de MAX_VERSIONS, sauf publiées) et les contenus qui ne servent plus. */
function menage(projet: string, index: VersionProjet[]): VersionProjet[] {
  const normales = index.filter((v) => !v.publiee);
  const enTrop = new Set(normales.slice(0, Math.max(0, normales.length - MAX_VERSIONS)).map((v) => v.id));
  if (!enTrop.size) return index;
  const reste = index.filter((v) => !enTrop.has(v.id));
  for (const id of enTrop) fs.rmSync(fichierManifeste(projet, id), { force: true });
  const utiles = new Set<string>();
  for (const v of reste) {
    try {
      for (const h of Object.values(lireManifeste(projet, v.id))) utiles.add(h);
    } catch {
      /* manifeste abîmé : ses contenus ne protègent rien */
    }
  }
  const dossierObjets = path.join(dossierVersions(projet), 'o');
  for (const sous of fs.existsSync(dossierObjets) ? fs.readdirSync(dossierObjets) : []) {
    const d = path.join(dossierObjets, sous);
    for (const f of fs.readdirSync(d)) if (!utiles.has(f.replace(/\.gz$/, ''))) fs.rmSync(path.join(d, f), { force: true });
  }
  return reste;
}

export interface InfosNouvelleVersion {
  titre?: string;
  auteur?: string;
  type: VersionProjet['type'];
  publiee?: boolean;
}

/**
 * Crée une version de l'état actuel. Renvoie null si rien n'a changé depuis la dernière
 * (sauf `forcer` : restauration, publication).
 */
export function creerVersion(projet: string, infos: InfosNouvelleVersion, forcer = false): VersionProjet | null {
  const index = lireIndex(projet);
  const derniere = index[index.length - 1];
  const avant = derniere ? lireManifeste(projet, derniere.id) : {};
  const actuel = manifesteActuel(projet);
  const changements = comparer(avant, actuel);
  if (!changements.length && !forcer) return null;
  if (!Object.keys(actuel).length && !derniere) return null; // projet vide : rien à garder

  // Contenus pas encore rangés.
  const base = path.resolve(projet);
  for (const [r, h] of Object.entries(actuel)) {
    const f = fichierObjet(projet, h);
    if (fs.existsSync(f)) continue;
    let contenu: Buffer;
    try {
      contenu = fs.readFileSync(path.join(base, r));
    } catch {
      delete actuel[r]; // disparu entre-temps
      continue;
    }
    if (crypto.createHash('sha1').update(contenu).digest('hex') !== h) {
      // Changé entre la lecture et maintenant : on range la nouvelle version du fichier.
      const h2 = crypto.createHash('sha1').update(contenu).digest('hex');
      actuel[r] = h2;
      const f2 = fichierObjet(projet, h2);
      fs.mkdirSync(path.dirname(f2), { recursive: true });
      fs.writeFileSync(f2, zlib.gzipSync(contenu));
      continue;
    }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, zlib.gzipSync(contenu));
  }

  const compte = (e: ChangementVersion['etat']) => changements.filter((c) => c.etat === e).length;
  const v: VersionProjet = {
    id: `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
    date: new Date().toISOString(),
    titre: (infos.titre?.replace(/\s+/g, ' ').trim() || titreAuto(changements)).slice(0, 120),
    ...(infos.auteur ? { auteur: infos.auteur } : {}),
    type: infos.type,
    fichiers: Object.keys(actuel).length,
    ajoutes: compte('ajoute'),
    modifies: compte('modifie'),
    supprimes: compte('supprime'),
    ...(infos.publiee ? { publiee: true } : {}),
  };
  ecrireJson(fichierManifeste(projet, v.id), actuel);
  ecrireJson(fichierIndex(projet), menage(projet, [...index, v]));
  return v;
}

/** Versions, la plus récente d'abord. */
export function listerVersions(projet: string): VersionProjet[] {
  return lireIndex(projet).reverse();
}

function trouver(projet: string, id: string): { index: VersionProjet[]; i: number } {
  const index = lireIndex(projet);
  const i = index.findIndex((v) => v.id === id);
  if (i < 0) throw new Error('Cette version n’existe plus.');
  return { index, i };
}

/** Fichiers changés par une version, par rapport à celle d'avant. */
export function changementsVersion(projet: string, id: string): ChangementVersion[] {
  const { index, i } = trouver(projet, id);
  return comparer(i > 0 ? lireManifeste(projet, index[i - 1].id) : {}, lireManifeste(projet, id));
}

const estBinaire = (b: Buffer) => b.subarray(0, 8000).includes(0);

/** Contenu d'un fichier juste avant et juste après une version. */
export function contenuVersion(projet: string, id: string, rel: string): { avant: string | null; apres: string | null; binaire?: boolean } {
  const { index, i } = trouver(projet, id);
  const lire = (m: Manifeste) => (m[rel] ? lireObjet(projet, m[rel]) : null);
  const avant = lire(i > 0 ? lireManifeste(projet, index[i - 1].id) : {});
  const apres = lire(lireManifeste(projet, id));
  if ((avant && estBinaire(avant)) || (apres && estBinaire(apres))) return { avant: null, apres: null, binaire: true };
  return { avant: avant?.toString('utf8') ?? null, apres: apres?.toString('utf8') ?? null };
}

/** Ce que la restauration changerait dans le projet. */
export function apercuRestauration(projet: string, id: string): BilanRestauration {
  trouver(projet, id);
  const cible = lireManifeste(projet, id);
  const actuel = manifesteActuel(projet);
  const bilan: BilanRestauration = { modifies: [], recrees: [], supprimes: [] };
  for (const [r, h] of Object.entries(cible)) {
    if (!(r in actuel)) bilan.recrees.push(r);
    else if (actuel[r] !== h) bilan.modifies.push(r);
  }
  for (const r of Object.keys(actuel)) if (!(r in cible)) bilan.supprimes.push(r);
  for (const l of Object.values(bilan)) (l as string[]).sort((a, b) => a.localeCompare(b, 'fr'));
  return bilan;
}

/**
 * Remet le projet comme dans une version : fichiers modifiés et supprimés remis, fichiers créés depuis supprimés.
 * L'état actuel est d'abord gardé dans une version (« Avant le retour en arrière ») : on peut toujours revenir.
 */
export function restaurerVersion(projet: string, id: string): BilanRestauration {
  const { index, i } = trouver(projet, id);
  const v = index[i];
  creerVersion(projet, { titre: 'Avant le retour en arrière', auteur: 'Toi', type: 'avantRestauration' });
  const cible = lireManifeste(projet, id);
  const bilan = apercuRestauration(projet, id);
  // Tout lire avant d'écrire quoi que ce soit (un contenu manquant ne doit pas laisser le projet à moitié remis).
  const aEcrire = [...bilan.modifies, ...bilan.recrees].map((r) => ({ abs: absolu(projet, r), contenu: lireObjet(projet, cible[r]) }));
  for (const { abs, contenu } of aEcrire) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, contenu);
  }
  const base = path.resolve(projet);
  for (const r of bilan.supprimes) {
    const abs = absolu(projet, r);
    fs.rmSync(abs, { force: true });
    // Dossiers devenus vides.
    for (let d = path.dirname(abs); d.length > base.length; d = path.dirname(d)) {
      try {
        if (fs.readdirSync(d).length) break;
        fs.rmdirSync(d);
      } catch {
        break;
      }
    }
  }
  creerVersion(projet, { titre: `Retour à « ${v.titre} »`, auteur: 'Toi', type: 'restauration' }, true);
  return bilan;
}

// ---------- versions automatiques ----------

const minuteurs = new Map<string, { projet: string; t: NodeJS.Timeout }>();

/**
 * Des fichiers ont changé sur le disque : une version sera créée après un moment de calme,
 * mais pas pendant qu'un agent du projet travaille (sa version est créée à la fin de son tour).
 */
export function signalerChangements(projet: string, chemins: string[], occupe: () => boolean, creee: (v: VersionProjet) => void): void {
  const base = path.resolve(projet);
  if (!chemins.some((c) => estSuivi(path.relative(base, c)) && !path.relative(base, c).startsWith('..'))) return;
  const k = cle(projet);
  clearTimeout(minuteurs.get(k)?.t);
  const lancer = (delai: number) => {
    const t = setTimeout(() => {
      if (occupe()) return lancer(20_000);
      minuteurs.delete(k);
      try {
        const v = creerVersion(projet, { type: 'auto' });
        if (v) creee(v);
      } catch (e) {
        journaliser('main', 'versions', `${projet} : ${(e as Error).message}`);
      }
    }, delai);
    minuteurs.set(k, { projet, t });
  };
  lancer(DELAI_CALME);
}

/** Projet fermé (ou Lupo qui quitte) : la version en attente est créée tout de suite. */
export function viderAttente(projet?: string): void {
  for (const [k, m] of [...minuteurs]) {
    if (projet && k !== cle(projet)) continue;
    clearTimeout(m.t);
    minuteurs.delete(k);
    try {
      creerVersion(m.projet, { type: 'auto' });
    } catch (e) {
      journaliser('main', 'versions', `${m.projet} : ${(e as Error).message}`);
    }
    if (projet) caches.delete(k);
  }
}
