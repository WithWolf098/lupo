import { app } from 'electron';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { estAnimation, estModele3D, reglagesModeleVides } from '../shared/api';
import type { DecalageModele, InfosEnvoiRoblox, OptionsEnvoiRoblox, ReglagesModele, ResultatApercu, ResultatEnvoiRoblox, SourceModele } from '../shared/api';
import type { InfosExport } from './blender';
import { envoyerModeleRoblox, miniatureAssetRoblox } from './roblox';
import { contenuStudio } from './services';
import { listerAssetsProjet } from './assets';
import { outil, ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { journaliser } from './journal';
import { cleRobloxCompte, cleRobloxPour, lireReglagesFichier } from './reglages';
import { dansProjet, envoyer, etat, imageEnDataUrl, projetsOuverts } from './etat';

// ---------- Aperçu 3D ----------

/** Fichier d'un modèle : dans le projet ouvert, ou dans la bibliothèque. */
export function fichierModele(source: SourceModele): { fichier: string; asset?: string } {
  if ('asset' in source) {
    const a = etat.bibli.lire().find((x) => x.id === source.asset);
    if (!a) throw new Error('Cet asset n’est plus dans la bibliothèque.');
    return { fichier: etat.bibli.absolu(a.fichier), asset: a.id };
  }
  return { fichier: dansProjet(source.chemin) };
}

export async function apercu(source: SourceModele, scene?: string): Promise<ResultatApercu> {
  const { fichier, asset } = fichierModele(source);
  if (!estModele3D(fichier)) throw new Error('Ce fichier n’est pas un modèle 3D (formats : .blend, .fbx, .obj, .glb, .gltf).');
  if (!fs.existsSync(fichier)) throw new Error('Fichier introuvable.');
  const glbDirect = path.extname(fichier).toLowerCase() === '.glb';
  try {
    const p = await etat.blender.preparer(fichier, scene);
    if (asset && p.miniature && !etat.bibli.lire().find((x) => x.id === asset)?.miniature) etat.bibli.poserMiniature(asset, p.miniature);
    return { glb: fs.readFileSync(glbDirect ? fichier : p.glb), miniature: p.miniature && imageEnDataUrl(p.miniature), infos: p.infos };
  } catch (e) {
    // Un .glb s'affiche même sans Blender (sans rendu ni mesures).
    if (glbDirect) return { glb: fs.readFileSync(fichier), infos: null, avertissement: (e as Error).message };
    throw e;
  }
}

/**
 * Export vers Roblox en un clic : Blender exporte un FBX réglé pour Roblox (à côté du fichier, dans `<nom>_export`),
 * puis Open Cloud l'envoie sur le compte de la clé. Un .fbx est envoyé tel quel.
 */
// Modèles déjà envoyés : %APPDATA%\Lupo\roblox-envois.json, clé = fichier (minuscules) | scène.
interface EnvoiConnu {
  compte?: string;
  groupes?: Record<string, string>; // id du groupe → id de l'asset
}
const fichierEnvois = () => path.join(app.getPath('userData'), 'roblox-envois.json');
const cleEnvoi = (fichier: string, scene?: string) => `${path.resolve(fichier).toLowerCase()}|${scene ?? ''}`;

const lireEnvois = () => lireJson<Record<string, EnvoiConnu>>(fichierEnvois(), {});

function envoiConnu(fichier: string, scene: string | undefined, asset?: string): EnvoiConnu {
  const e = { ...lireEnvois()[cleEnvoi(fichier, scene)] };
  // Un asset de la bibliothèque a déjà son id Roblox (envoyé avant, ou saisi à la main).
  if (!e.compte && asset && !scene) e.compte = etat.bibli.lire().find((x) => x.id === asset)?.robloxId;
  return e;
}

function noterEnvoi(fichier: string, scene: string | undefined, assetId: string, groupe?: string): void {
  const tout = lireEnvois();
  const k = cleEnvoi(fichier, scene);
  const e = (tout[k] ??= {});
  if (groupe) (e.groupes ??= {})[groupe] = assetId;
  else e.compte = assetId;
  try {
    ecrireJson(fichierEnvois(), tout);
  } catch (err) {
    journaliser('main', 'erreur', `roblox-envois.json : ${(err as Error).message}`);
  }
}

export function infosEnvoiRoblox(source: SourceModele, scene?: string): InfosEnvoiRoblox {
  const { fichier, asset } = fichierModele(source);
  const r = lireReglagesFichier();
  const g = r.robloxGroupe;
  const e = envoiConnu(fichier, scene, asset);
  return {
    cleDefinie: !!cleRobloxCompte(),
    groupe: g && { id: g.id, nom: g.nom },
    precedent: { compte: e.compte, groupe: g ? e.groupes?.[g.id] : undefined },
  };
}

// Réglages faits à la main dans l'aperçu 3D : `<modèle>.lupo.json`, { version: 1, scenes: { "<scène>" | "": ReglagesModele } }.
const fichierReglagesModele = (fichier: string) => `${fichier}.lupo.json`;

function lireToutReglagesModele(fichier: string): Record<string, ReglagesModele> {
  const j = lireJson<{ scenes?: Record<string, ReglagesModele> } | null>(fichierReglagesModele(fichier), null);
  return j && typeof j.scenes === 'object' && j.scenes ? j.scenes : {};
}

const nombreFini = (v: unknown, defaut: number) => (typeof v === 'number' && Number.isFinite(v) ? v : defaut);
const triplet = (v: unknown, defaut: number): [number, number, number] | undefined =>
  Array.isArray(v) && v.length === 3 ? [nombreFini(v[0], defaut), nombreFini(v[1], defaut), nombreFini(v[2], defaut)] : undefined;

/** Garde seulement ce qui est valide (le fichier peut avoir été écrit par un agent ou à la main). */
function nettoyerReglagesModele(r: unknown): ReglagesModele {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
  const res: ReglagesModele = {};
  const taille = nombreFini(o.taille, 1);
  if (taille > 0 && taille !== 1) res.taille = Math.min(100, taille);
  const couleurs: Record<string, string> = {};
  for (const [k, v] of Object.entries((o.couleurs as Record<string, unknown>) ?? {}))
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) couleurs[k] = v.toLowerCase();
  if (Object.keys(couleurs).length) res.couleurs = couleurs;
  const caches = Array.isArray(o.caches) ? [...new Set(o.caches.filter((x): x is string => typeof x === 'string' && !!x))] : [];
  if (caches.length) res.caches = caches;
  const decalages: Record<string, DecalageModele> = {};
  for (const [k, v] of Object.entries((o.decalages as Record<string, unknown>) ?? {})) {
    const d = (v ?? {}) as Record<string, unknown>;
    const p = triplet(d.p, 0),
      rr = triplet(d.r, 0),
      s = triplet(d.s, 1);
    const x: DecalageModele = {};
    if (p && p.some((n) => n !== 0)) x.p = p;
    if (rr && rr.some((n) => n !== 0)) x.r = rr;
    if (s && s.some((n) => n !== 1)) x.s = s;
    if (Object.keys(x).length) decalages[k] = x;
  }
  if (Object.keys(decalages).length) res.decalages = decalages;
  const osMonde: Record<string, number[]> = {};
  for (const [k, v] of Object.entries((o.osMonde as Record<string, unknown>) ?? {}))
    if (decalages[k] && Array.isArray(v) && v.length === 16 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) osMonde[k] = v as number[];
  if (Object.keys(osMonde).length) res.osMonde = osMonde;
  return res;
}

export function reglagesModele(source: SourceModele, scene?: string): { reglages: ReglagesModele; fichier: string } {
  const { fichier } = fichierModele(source);
  return { reglages: nettoyerReglagesModele(lireToutReglagesModele(fichier)[scene ?? '']), fichier: fichierReglagesModele(fichier) };
}

export function ecrireReglagesModele(source: SourceModele, scene: string | undefined, r: ReglagesModele): void {
  const { fichier } = fichierModele(source);
  if (!estModele3D(fichier)) throw new Error('Ce fichier n’est pas un modèle 3D.');
  const tout = lireToutReglagesModele(fichier);
  const propre = nettoyerReglagesModele(r);
  if (reglagesModeleVides(propre)) delete tout[scene ?? ''];
  else tout[scene ?? ''] = propre;
  const f = fichierReglagesModele(fichier);
  if (!Object.keys(tout).length) fs.rmSync(f, { force: true });
  else ecrireJson(f, { version: 1, scenes: tout });
}

export async function envoyerVersRoblox(source: SourceModele, scene: string | undefined, options: OptionsEnvoiRoblox): Promise<ResultatEnvoiRoblox> {
  const { fichier, asset } = fichierModele(source);
  if (!estModele3D(fichier)) throw new Error('Ce fichier n’est pas un modèle 3D.');
  if (!fs.existsSync(fichier)) throw new Error('Fichier introuvable.');
  const { cle, groupe: g } = cleRobloxPour(!!options?.pourGroupe, 'envoyer');
  const connu = envoiConnu(fichier, scene, asset);
  const remplacer = options?.mettreAJour ? (g ? connu.groupes?.[g.id] : connu.compte) : undefined;

  const etape = (texte: string) => envoyer('apercu:roblox-etape', 'chemin' in source ? source.chemin : `asset:${source.asset}`, texte);
  const ext = path.extname(fichier).toLowerCase();
  const base = path.basename(fichier, ext);
  const nom = scene ? `${base}_${scene}` : base;
  let fbx = fichier;
  let infos: InfosExport = { objets: 0, triangles: 0, exclus: [], taille: [0, 0, 0] };
  // Réglages de l'aperçu (taille, couleurs, pièces masquées, positions) : Blender les applique avant d'exporter.
  const reglages = reglagesModele(source, scene).reglages;
  const avecReglages = !reglagesModeleVides(reglages);
  if (ext !== '.fbx' || avecReglages) {
    const dossier = asset ? path.join(app.getPath('userData'), 'exports') : path.join(path.dirname(fichier), `${base}_export`);
    fbx = path.join(dossier, `${nom.replace(/[<>:"/\\|?*]/g, '_')}.fbx`);
    if (path.resolve(fbx).toLowerCase() === path.resolve(fichier).toLowerCase()) fbx = fbx.replace(/\.fbx$/i, '_lupo.fbx');
    let json: string | undefined;
    if (avecReglages) {
      json = path.join(os.tmpdir(), `lupo-reglages-${randomUUID()}.json`);
      fs.writeFileSync(json, JSON.stringify(reglages), 'utf8');
    }
    etape(avecReglages ? 'Blender applique tes réglages et exporte le FBX…' : 'Blender exporte le FBX (et cuit les shaders cartoon)…');
    try {
      infos = await etat.blender.exporterFbx(fichier, fbx, scene, json);
    } finally {
      if (json) fs.rmSync(json, { force: true });
    }
  }
  const assetId = await envoyerModeleRoblox(cle, fbx, nom, etape, { groupId: g?.id, remplacer });
  noterEnvoi(fichier, scene, assetId, g?.id);
  if (asset && !g && !scene) etat.bibli.modifier(asset, { robloxId: assetId });
  return {
    assetId,
    fbx,
    objets: infos.objets,
    triangles: infos.triangles,
    exclus: infos.exclus,
    cuits: infos.cuits ?? [],
    avertissements: infos.avertissements ?? [],
    misAJour: !!remplacer,
    groupe: g,
  };
}

/** « Mettre en jeu » une animation : Lune fabrique le .rbxm (KeyframeSequence), Open Cloud le publie, l'id va dans le fichier. */
export async function mettreAnimationEnJeu(
  chemin: string,
  donnees: unknown,
  empreinte: string,
  pourGroupe: boolean,
): Promise<{ assetId: string; groupe?: { id: string; nom?: string } }> {
  const fichier = dansProjet(chemin);
  if (!estAnimation(fichier) || !fs.existsSync(fichier)) throw new Error('Animation introuvable.');
  const { cle, groupe: g } = cleRobloxPour(pourGroupe, 'publier');
  const etape = (texte: string) => envoyer('apercu:roblox-etape', chemin, texte);

  // 1. Le fichier .rbxm (dans le dossier caché du projet).
  const projet = [...projetsOuverts.keys()].find((p) => fichier.toLowerCase().startsWith(p + path.sep)) ?? path.dirname(fichier); // Windows : majuscules sans importance
  const base = path
    .basename(fichier)
    .replace(/\.anim\.json$/i, '')
    .replace(/[<>:"/\\|?*]/g, '_');
  const dossier = path.join(projet, '.logiciel', 'animations');
  fs.mkdirSync(dossier, { recursive: true });
  const json = path.join(dossier, `${base}.json`);
  const rbxm = path.join(dossier, `${base}.rbxm`);
  fs.writeFileSync(json, JSON.stringify(donnees));
  etape('Fabrication de l’animation Roblox…');
  await new Promise<string>((res, rej) =>
    execFile(outil('lune.exe'), ['run', ressource('animation.luau'), json, rbxm], { windowsHide: true, timeout: 60_000 }, (err, stdout) => {
      const ligne = String(stdout).trim().split(/\r?\n/).pop() ?? '';
      if (ligne === 'OK') res(ligne);
      else rej(new Error(`Lune n’a pas pu fabriquer l’animation : ${ligne.replace(/^ERREUR /, '') || (err as Error | null)?.message || 'erreur inconnue'}`));
    }),
  );

  // 2. Publication (toujours une nouvelle animation : Roblox ne remplace pas une animation existante).
  const nom = (donnees as { nom?: string }).nom || base;
  const assetId = await envoyerModeleRoblox(cle, rbxm, nom, etape, { groupId: g?.id, animation: true });

  // 3. L'id est noté dans le fichier (l'agent et l'aperçu le lisent).
  try {
    const obj = JSON.parse(fs.readFileSync(fichier, 'utf8')) as Record<string, unknown>;
    obj.roblox = { assetId, envoyeLe: new Date().toISOString(), ...(g ? { groupe: g.id } : {}), empreinte };
    fs.writeFileSync(fichier, JSON.stringify(obj, null, 2) + '\n');
  } catch (e) {
    journaliser('main', 'erreur', `animation ${fichier} : id ${assetId} non écrit (${(e as Error).message})`);
  }
  return { assetId, groupe: g };
}

const miniaturesEnCours = new Set<string>();
export const miniaturesRatees = new Set<string>();

/** Les modèles de la bibliothèque sans miniature en reçoivent une, rendue par Blender en arrière-plan. */
export async function completerMiniatures(): Promise<void> {
  if (!etat.blender || !(await etat.blender.chemin())) return;
  let items;
  try {
    items = etat.bibli.lire();
  } catch {
    return;
  }
  for (const a of items) {
    if (a.type !== 'modele' || a.miniature || !estModele3D(a.fichier) || miniaturesEnCours.has(a.id) || miniaturesRatees.has(a.id)) continue;
    miniaturesEnCours.add(a.id);
    etat.blender
      .preparer(etat.bibli.absolu(a.fichier), undefined, 0)
      .then((p) => {
        if (!p.miniature) throw new Error('pas de rendu');
        etat.bibli.poserMiniature(a.id, p.miniature);
      })
      .catch(() => miniaturesRatees.add(a.id))
      .finally(() => miniaturesEnCours.delete(a.id));
  }
}

const imagesRoblox = new Map<string, Promise<string | null>>();

/**
 * Image d'un id Roblox pour les aperçus (data URL) : d'abord une image publiée depuis l'onglet Assets du projet
 * (fichier local, pleine qualité), sinon la miniature publique de Roblox (gardée en mémoire).
 */
export async function imageRoblox(projet: string, id: string): Promise<string | null> {
  const types: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' };
  try {
    const a = listerAssetsProjet(projet).find((x) => x.type === 'image' && (x.roblox?.image === id || x.roblox?.id === id));
    const rev = a && (a.revisions.find((r) => r.n === a.roblox?.revision) ?? a.revisions.find((r) => r.n === a.courante));
    const rel = rev?.fichier ?? rev?.original;
    if (rel) {
      const f = path.join(projet, ...rel.split('/'));
      const type = types[path.extname(f).toLowerCase()];
      if (type && fs.existsSync(f)) return `data:${type};base64,${fs.readFileSync(f).toString('base64')}`;
    }
  } catch {
    /* registre illisible : on passe à Roblox */
  }
  let p = imagesRoblox.get(id);
  if (!p) {
    p = miniatureAssetRoblox(id).then((b) => (b ? `data:image/png;base64,${b.toString('base64')}` : null));
    imagesRoblox.set(id, p);
    void p.then((r) => r === null && setTimeout(() => imagesRoblox.delete(id), 60_000));
  }
  return p;
}

/**
 * Texture livrée avec Roblox (`rbxasset://textures/…`), lue dans le dossier de Studio : `{ type, base64 }`
 * (les `.dds` sont décodés par l'interface). Seulement des images sous content/textures. null si introuvable.
 */
export function textureStudio(adresse: string): { type: 'png' | 'jpg' | 'dds'; base64: string } | null {
  const m = /^rbxasset:\/\/(textures\/[\w\-./@]+\.(png|jpe?g|dds))$/i.exec(adresse.trim());
  const contenu = contenuStudio();
  if (!m || !contenu || m[1].includes('..')) return null;
  const f = path.join(contenu, ...m[1].split('/'));
  if (!f.toLowerCase().startsWith(path.join(contenu, 'textures').toLowerCase() + path.sep) || !fs.existsSync(f)) return null;
  const ext = m[2].toLowerCase();
  return { type: ext === 'dds' ? 'dds' : ext === 'png' ? 'png' : 'jpg', base64: fs.readFileSync(f).toString('base64') };
}
