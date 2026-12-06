// Onglet Images (éditeur d'images) : documents à calques du projet, ouverture d'images, rangement dans la
// Bibliothèque (+ Roblox), export multi-tailles, modèles de retrait du fond, outil retoucher_image des agents.
import { app, dialog, ipcMain, nativeImage } from 'electron';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
  CreationImage,
  DemandeRetouche,
  GenerationEditeur,
  ImageOuverte,
  InfoDocImage,
  QualiteDetourage,
  RefImage,
  ResultatCreationImage,
  ResultatRetouche,
} from '../shared/api';
import { clesGenerationReglages, imageDuDecalBinaire } from './creerAsset';
import { genererImage } from './generateurs';
import { TYPES_IMAGE, dansProjet, envoyer, etat, projetOuvert } from './etat';
import { ecrireJson } from './fichiersJson';
import { cleRobloxPour } from './reglages';
import { envoyerModeleRoblox, idImageDuDecal } from './roblox';
import { ranger as rangerCaptures } from './captureStudio';

const EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
const nomPropre = (n: unknown, defaut: string) =>
  String(n ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .slice(0, 60) || defaut;
const idValide = (id: unknown) => {
  const s = String(id ?? '');
  if (!/^[a-z0-9-]{4,40}$/i.test(s)) throw new Error('Document invalide.');
  return s;
};

// ---------- Documents à calques ----------

const dossierDocs = (projet: string) => path.join(projet, '.logiciel', 'images');

export function listeDocs(projet: string): InfoDocImage[] {
  const d = dossierDocs(projetOuvert(projet));
  if (!fs.existsSync(d)) return [];
  const docs: InfoDocImage[] = [];
  for (const f of fs.readdirSync(d)) {
    if (!f.endsWith('.info.json')) continue;
    try {
      docs.push(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as InfoDocImage);
    } catch {
      /* fichier abîmé : ignoré */
    }
  }
  return docs.sort((a, b) => b.maj.localeCompare(a.maj));
}

export function lireDoc(projet: string, id: string): string {
  const f = path.join(dossierDocs(projetOuvert(projet)), `${idValide(id)}.json`);
  if (!fs.existsSync(f)) throw new Error('Image introuvable (supprimée ?).');
  return fs.readFileSync(f, 'utf8');
}

export function ecrireDoc(projet: string, id: string | null, doc: string, infos: Omit<InfoDocImage, 'id' | 'maj'>): string {
  const d = dossierDocs(projetOuvert(projet));
  fs.mkdirSync(d, { recursive: true });
  const vrai = id ? idValide(id) : randomUUID().slice(0, 8);
  if (typeof doc !== 'string' || doc.length > 200 * 1024 * 1024) throw new Error('Document trop gros.');
  JSON.parse(doc); // jamais un document illisible sur le disque
  const tmp = path.join(d, `${vrai}.json.tmp`);
  fs.writeFileSync(tmp, doc, 'utf8');
  fs.renameSync(tmp, path.join(d, `${vrai}.json`));
  const info: InfoDocImage = {
    id: vrai,
    nom: nomPropre(infos?.nom, 'Image'),
    largeur: Math.round(Number(infos?.largeur) || 0),
    hauteur: Math.round(Number(infos?.hauteur) || 0),
    maj: new Date().toISOString(),
    miniature: typeof infos?.miniature === 'string' && infos.miniature.length < 400_000 ? infos.miniature : undefined,
    bibli: infos?.bibli ? String(infos.bibli) : undefined,
    robloxId: infos?.robloxId ? String(infos.robloxId) : undefined,
  };
  ecrireJson(path.join(d, `${vrai}.info.json`), info);
  return vrai;
}

export function supprimerDoc(projet: string, id: string): void {
  const d = dossierDocs(projetOuvert(projet));
  const v = idValide(id);
  for (const f of [`${v}.json`, `${v}.info.json`]) fs.rmSync(path.join(d, f), { force: true });
}

function patchInfo(projet: string, id: string, patch: Partial<InfoDocImage>): void {
  const f = path.join(dossierDocs(projet), `${idValide(id)}.info.json`);
  if (!fs.existsSync(f)) return;
  const info = JSON.parse(fs.readFileSync(f, 'utf8')) as InfoDocImage;
  ecrireJson(f, { ...info, ...patch });
}

// ---------- Palette du projet ----------

export function lirePalette(projet: string): string[] | null {
  const f = path.join(projetOuvert(projet), '.logiciel', 'palette.json');
  if (!fs.existsSync(f)) return null;
  try {
    const l = (JSON.parse(fs.readFileSync(f, 'utf8')) as { couleurs?: unknown }).couleurs;
    return Array.isArray(l) ? l.map(String).slice(0, 40) : null;
  } catch {
    return null;
  }
}

export function ecrirePalette(projet: string, couleurs: string[]): void {
  const d = path.join(projetOuvert(projet), '.logiciel');
  fs.mkdirSync(d, { recursive: true });
  ecrireJson(path.join(d, 'palette.json'), {
    couleurs: (Array.isArray(couleurs) ? couleurs : [])
      .map(String)
      .filter((c) => c.length < 40)
      .slice(0, 40),
  });
}

// ---------- Ouvrir une image ----------

function lireOctets(f: string): Uint8Array {
  if (fs.statSync(f).size > 60 * 1024 * 1024) throw new Error('Image trop lourde (60 Mo maximum).');
  return new Uint8Array(fs.readFileSync(f));
}

export async function lireImage(ref: RefImage): Promise<ImageOuverte | null> {
  if (ref && 'pc' in ref) {
    const c = await dialog.showOpenDialog(etat.fenetre!, {
      title: 'Choisis une image',
      filters: [{ name: 'Images', extensions: EXTENSIONS }],
      properties: ['openFile'],
    });
    const f = c.filePaths[0];
    if (c.canceled || !f) return null;
    return { nom: path.basename(f, path.extname(f)), octets: lireOctets(f), origine: path.basename(f) };
  }
  if (ref && 'bibli' in ref) {
    const a = etat.bibli.lire().find((x) => x.id === String(ref.bibli));
    if (!a) throw new Error('Image introuvable dans la Bibliothèque.');
    return { nom: a.nom, octets: lireOctets(etat.bibli.absolu(a.fichier)), origine: `Bibliothèque : ${a.nom}` };
  }
  const projet = projetOuvert(ref?.projet);
  const f = path.resolve(projet, String(ref.relatif));
  if (!f.toLowerCase().startsWith(path.resolve(projet).toLowerCase() + path.sep)) throw new Error('Accès refusé.');
  return { nom: path.basename(f, path.extname(f)), octets: lireOctets(f), origine: path.relative(projet, f).replace(/\\/g, '/') };
}

// ---------- Ranger dans la Bibliothèque (+ Roblox) ----------

const estPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

export async function creerImageBibli(d: CreationImage): Promise<ResultatCreationImage> {
  const projet = projetOuvert(d?.projet);
  const nom = nomPropre(d?.nom, 'Image');
  const octets = Buffer.from(d.octets);
  if (!estPng(octets)) throw new Error('Image invalide.');
  if (octets.length > 20 * 1024 * 1024) throw new Error('Image trop lourde pour Roblox (20 Mo maximum) : réduis sa taille.');
  const cleRoblox = d.roblox ? cleRobloxPour(false, 'envoyer').cle : null; // erreur claire avant tout
  const tmp = path.join(os.tmpdir(), `lupo-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tmp, { recursive: true });
  const fichier = path.join(tmp, `${nom}.png`);
  try {
    fs.writeFileSync(fichier, octets);
    const tags = (Array.isArray(d.tags) ? d.tags : []).map(String).slice(0, 10);
    const source = String(d.source ?? '').slice(0, 300) || 'éditeur d’images';
    const docId = d.doc ? idValide(d.doc) : null;
    const ancien = docId ? listeDocs(projet).find((x) => x.id === docId)?.bibli : undefined;
    let asset =
      ancien && etat.bibli.lire().some((a) => a.id === ancien)
        ? etat.bibli.remplacerFichier(ancien, fichier, { nom, tags, source })
        : etat.bibli.ajouter(fichier, { nom, type: 'image', source, tags });
    if (docId) patchInfo(projet, docId, { bibli: asset.id });
    envoyer('bibli:change');
    if (!cleRoblox) return { asset };
    try {
      const decal = await envoyerModeleRoblox(cleRoblox, fichier, nom, (t) => envoyer('images:etape', t), { genre: 'Decal' });
      envoyer('images:etape', 'Recherche de l’id de l’image…');
      // L'id du Decal ne marche pas dans une ImageLabel : on retrouve celui de l'image.
      const image = await idImageDuDecal(cleRoblox, decal, imageDuDecalBinaire).catch(() => decal);
      etat.bibli.modifier(asset.id, { robloxId: image });
      asset = { ...asset, robloxId: image };
      if (docId) patchInfo(projet, docId, { robloxId: image });
      envoyer('bibli:change');
      return { asset, robloxId: `rbxassetid://${image}` };
    } catch (e) {
      return { asset, erreurRoblox: (e as Error).message };
    } finally {
      envoyer('images:etape', '');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------- Export vers un écran Roblox (.model.json) ----------

/**
 * Image d'un calque envoyée sur Roblox (Decal → id de l'image). Même PNG déjà envoyé = même id, sans renvoi
 * (cache `.logiciel/images/envois-roblox.json`, empreinte SHA-256).
 */
export async function envoyerImageEcran(projetBrut: string, octetsBruts: Uint8Array, nomBrut: string): Promise<string> {
  const projet = projetOuvert(projetBrut);
  const octets = Buffer.from(octetsBruts);
  if (!estPng(octets)) throw new Error('Image invalide.');
  if (octets.length > 20 * 1024 * 1024) throw new Error('Calque trop lourd pour Roblox (20 Mo maximum).');
  const empreinte = createHash('sha256').update(octets).digest('hex');
  const fCache = path.join(dossierDocs(projet), 'envois-roblox.json');
  let cache: Record<string, string> = {};
  try {
    cache = JSON.parse(fs.readFileSync(fCache, 'utf8')) as Record<string, string>;
  } catch {
    /* pas encore de cache */
  }
  if (cache[empreinte]) return `rbxassetid://${cache[empreinte]}`;
  // Mode test sans clé Roblox (Lupo isolé + vrai agent) : faux id, rien n'est envoyé ni gardé en cache.
  if (process.env.LOGICIEL_TEST_ENVOI_FAUX) return 'rbxassetid://0';
  const cle = cleRobloxPour(false, 'envoyer').cle;
  const nom = nomPropre(nomBrut, 'Calque');
  const tmp = path.join(os.tmpdir(), `lupo-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const fichier = path.join(tmp, `${nom}.png`);
    fs.writeFileSync(fichier, octets);
    const decal = await envoyerModeleRoblox(cle, fichier, nom, () => {}, { genre: 'Decal' });
    const image = await idImageDuDecal(cle, decal, imageDuDecalBinaire).catch(() => decal);
    cache[empreinte] = String(image);
    fs.mkdirSync(path.dirname(fCache), { recursive: true });
    ecrireJson(fCache, cache);
    return `rbxassetid://${image}`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

type ArbreProjet = { tree?: Record<string, Record<string, unknown> | undefined> };

/**
 * Déclare `<service>.<nom>` → `relatif` dans default.project.json, en touchant le moins possible au texte
 * (insertion d'une ligne) ; si l'insertion donne un JSON faux, le fichier est réécrit proprement.
 */
function declarerDansService(fProjet: string, service: string, nom: string, relatif: string): void {
  const texte = fs.readFileSync(fProjet, 'utf8');
  const p = JSON.parse(texte) as ArbreProjet;
  const sg = p.tree?.[service];
  if (sg && (sg[nom] as { $path?: string } | undefined)?.$path === relatif) return;
  const entree = `"${nom}": { "$path": "${relatif}" }`;
  const ok = (t: string) => {
    try {
      const q = JSON.parse(t) as ArbreProjet;
      return (q.tree?.[service]?.[nom] as { $path?: string } | undefined)?.$path === relatif;
    } catch {
      return false;
    }
  };
  let nouveau = '';
  if (sg) nouveau = texte.replace(new RegExp(`("${service}"\\s*:\\s*\\{)(\\s*)`), (_m, a: string, esp: string) => `${a}${esp}${entree},${esp}`);
  else nouveau = texte.replace(/("tree"\s*:\s*\{)(\s*)/, (_m, a: string, esp: string) => `${a}${esp}"${service}": {${esp}  ${entree}${esp}},${esp}`);
  if (!ok(nouveau)) {
    p.tree ??= {};
    p.tree[service] = { ...(p.tree[service] ?? {}), [nom]: { $path: relatif } };
    nouveau = `${JSON.stringify(p, null, 2)}\n`;
  }
  fs.writeFileSync(fProjet, nouveau, 'utf8');
}

/**
 * Écrit un objet `.model.json` dans un service du projet (la synchro le pose dans chaque place) : dans le dossier
 * relié au service s'il y en a un, sinon `src/<Service>/<Nom>.model.json` déclaré dans default.project.json (le reste
 * du service dans la place n'est pas touché). Remplacé s'il existe. Renvoie le chemin relatif.
 */
export function ecrireDansService(projetBrut: string, service: string, nom: string, json: string): string {
  const projet = projetOuvert(projetBrut);
  if (!/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(String(nom))) throw new Error('Nom invalide.');
  if (typeof json !== 'string' || json.length > 5 * 1024 * 1024) throw new Error('Objet trop gros.');
  JSON.parse(json);
  const fProjet = path.join(projet, 'default.project.json');
  if (!fs.existsSync(fProjet)) throw new Error('Ce projet n’a pas de fichier default.project.json.');
  let p: ArbreProjet;
  try {
    p = JSON.parse(fs.readFileSync(fProjet, 'utf8')) as ArbreProjet;
  } catch {
    throw new Error('default.project.json illisible : corrige-le d’abord.');
  }
  const cheminSg = p.tree?.[service]?.$path;
  const dossierSg = typeof cheminSg === 'string' ? path.resolve(projet, cheminSg) : null;
  const dansDossier = !!dossierSg && fs.existsSync(dossierSg) && fs.statSync(dossierSg).isDirectory();
  const relatif = dansDossier ? path.relative(projet, path.join(dossierSg, `${nom}.model.json`)).replace(/\\/g, '/') : `src/${service}/${nom}.model.json`;
  const f = dansProjet(path.resolve(projet, relatif));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, json, 'utf8');
  if (!dansDossier) declarerDansService(fProjet, service, nom, relatif);
  return relatif;
}

/** Écran dans StarterGui (Roblox le montre alors tout seul aux joueurs). */
export const ecrireEcranRoblox = (projet: string, nom: string, json: string): string => ecrireDansService(projet, 'StarterGui', nom, json);

export async function exporterImages(fichiers: { nom: string; octets: Uint8Array }[]): Promise<string | null> {
  if (!Array.isArray(fichiers) || !fichiers.length || fichiers.length > 20) throw new Error('Rien à exporter.');
  let dossier = process.env.LOGICIEL_EXPORT;
  if (!dossier) {
    const c = await dialog.showOpenDialog(etat.fenetre!, { title: 'Dossier où enregistrer les images', properties: ['openDirectory', 'createDirectory'] });
    if (c.canceled || !c.filePaths[0]) return null;
    dossier = c.filePaths[0];
  }
  for (const f of fichiers) {
    const b = Buffer.from(f.octets);
    if (!estPng(b)) throw new Error('Image invalide.');
    fs.writeFileSync(path.join(dossier, `${nomPropre(f.nom, 'image')}.png`), b);
  }
  return dossier;
}

// ---------- Modèles de retrait du fond (téléchargés au premier usage) ----------

/** Licences compatibles avec un logiciel vendu : U²-Net (Apache-2.0), BiRefNet (MIT). */
const MODELES: Record<QualiteDetourage, { fichier: string; url: string; taille: number }> = {
  rapide: { fichier: 'u2netp.onnx', url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx', taille: 4_574_861 },
  haute: { fichier: 'birefnet-lite.onnx', url: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/main/onnx/model.onnx', taille: 224_000_000 },
};
const dossierIa = () => path.join(app.getPath('userData'), 'modeles-ia');

/** Fichier d'un modèle téléchargé (pour bibli://ia/…), null s'il manque. */
export function cheminModeleIa(nom: string): string | null {
  const m = Object.values(MODELES).find((x) => x.fichier === nom);
  if (!m) return null;
  const f = path.join(dossierIa(), m.fichier);
  return fs.existsSync(f) ? f : null;
}

export function infosModele(q: QualiteDetourage): { present: boolean; taille: number } {
  const m = MODELES[q === 'haute' ? 'haute' : 'rapide'];
  return { present: fs.existsSync(path.join(dossierIa(), m.fichier)), taille: m.taille };
}

const telechargements = new Map<QualiteDetourage, Promise<string>>();

export function preparerModele(qualite: QualiteDetourage): Promise<string> {
  const q: QualiteDetourage = qualite === 'haute' ? 'haute' : 'rapide';
  const m = MODELES[q];
  const adresse = `bibli://ia/${m.fichier}`;
  if (fs.existsSync(path.join(dossierIa(), m.fichier))) return Promise.resolve(adresse);
  const deja = telechargements.get(q);
  if (deja) return deja;
  const p = (async () => {
    fs.mkdirSync(dossierIa(), { recursive: true });
    const part = path.join(dossierIa(), `${m.fichier}.part`);
    const rep = await fetch(m.url, { redirect: 'follow' }).catch(() => null);
    if (!rep?.ok || !rep.body) throw new Error('Téléchargement du modèle raté (connexion ?).');
    const total = Number(rep.headers.get('content-length')) || m.taille;
    const sortie = fs.createWriteStream(part);
    let recu = 0;
    let dernier = 0;
    try {
      for await (const morceau of rep.body as unknown as AsyncIterable<Uint8Array>) {
        recu += morceau.length;
        if (!sortie.write(morceau)) await new Promise((r) => sortie.once('drain', r));
        if (Date.now() - dernier > 200) {
          dernier = Date.now();
          envoyer('images:telechargement', q, recu, total);
        }
      }
      await new Promise<void>((ok, ko) => sortie.end((e?: Error | null) => (e ? ko(e) : ok())));
    } catch (e) {
      sortie.destroy();
      fs.rmSync(part, { force: true });
      throw new Error(`Téléchargement du modèle coupé : ${(e as Error).message}`);
    }
    if (recu < 1_000_000) {
      fs.rmSync(part, { force: true });
      throw new Error('Modèle téléchargé incomplet.');
    }
    fs.renameSync(part, path.join(dossierIa(), m.fichier));
    envoyer('images:telechargement', q, total, total);
    return adresse;
  })().finally(() => telechargements.delete(q));
  telechargements.set(q, p);
  return p;
}

// ---------- Détourage haute qualité en natif (onnxruntime-node) ----------
// BiRefNet (entrée fixe 1024 px) ne tourne ni en WebGPU ni en wasm dans l'interface (limites de tampons, mémoire 32 bits) :
// il tourne ici, sur le processeur. Pas de carte graphique (DirectML) : le calcul la monopolise et fige tout le PC.
// Seulement la moitié des cœurs, pour que le PC reste utilisable pendant le calcul.

interface TenseurNode {
  data: Float32Array;
  dims: readonly number[];
}
interface SessionNode {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(entrees: Record<string, unknown>): Promise<Record<string, TenseurNode>>;
}
interface OrtNode {
  InferenceSession: { create(chemin: string, o: object): Promise<SessionNode> };
  Tensor: new (type: 'float32', d: Float32Array, dims: number[]) => unknown;
}
let ortNode: OrtNode | null = null;
let sessionNative: Promise<SessionNode> | null = null;

function session(): Promise<SessionNode> {
  sessionNative ??= (async () => {
    ortNode ??= require('onnxruntime-node') as OrtNode;
    const fichier = path.join(dossierIa(), MODELES.haute.fichier);
    if (!fs.existsSync(fichier)) throw new Error('Modèle haute qualité absent : télécharge-le d’abord.');
    const coeurs = Math.max(1, Math.floor(os.cpus().length / 2));
    return ortNode.InferenceSession.create(fichier, {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: coeurs,
      interOpNumThreads: 1,
    });
  })();
  sessionNative.catch(() => {
    sessionNative = null;
  });
  return sessionNative;
}

/** Lance BiRefNet sur un tenseur 1×3×n×n déjà normalisé ; renvoie la sortie brute (1×1×h×w). */
export async function detourerNatif(entree: Float32Array, n: number): Promise<{ donnees: Float32Array; dims: number[] }> {
  const s = await session();
  const sortie = await s.run({ [s.inputNames[0]]: new ortNode!.Tensor('float32', entree, [1, 3, n, n]) });
  const t = sortie[s.outputNames[0]];
  return { donnees: new Float32Array(t.data), dims: t.dims.map(Number) };
}

/**
 * Retire le fond d'un PNG sans l'interface (BiRefNet, comme « Retirer le fond » haute qualité de l'éditeur) :
 * pour les images demandées sur fond transparent qu'une IA a rendues opaques. Télécharge le modèle au premier usage.
 * Les bitmaps d'Electron sont en BGRA prémultiplié : le masque multiplie les 4 canaux.
 */
export async function retirerFondPng(png: Buffer, etape: (texte: string) => void = () => {}): Promise<Buffer> {
  if (!infosModele('haute').present) etape('Téléchargement du modèle de détourage (224 Mo, une seule fois)…');
  await preparerModele('haute');
  etape('Lupo retire le fond…');
  const im = nativeImage.createFromBuffer(png);
  if (im.isEmpty()) throw new Error('Image illisible.');
  const { width: w, height: h } = im.getSize();
  const n = 1024;
  const petit = im.resize({ width: n, height: n, quality: 'best' }).toBitmap();
  const moyenne = [0.485, 0.456, 0.406];
  const ecart = [0.229, 0.224, 0.225];
  const entree = new Float32Array(3 * n * n);
  for (let i = 0; i < n * n; i++) {
    const a = petit[i * 4 + 3] / 255;
    const rgb = [petit[i * 4 + 2], petit[i * 4 + 1], petit[i * 4]];
    for (let k = 0; k < 3; k++) entree[k * n * n + i] = ((rgb[k] + 255 * (1 - a)) / 255 - moyenne[k]) / ecart[k]; // transparent vu comme blanc
  }
  const { donnees: v, dims } = await detourerNatif(entree, n);
  const mh = Number(dims[dims.length - 2]);
  const mw = Number(dims[dims.length - 1]);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < mw * mh; i++) {
    if (v[i] < min) min = v[i];
    if (v[i] > max) max = v[i];
  }
  const sigmoide = min < -0.01 || max > 1.01;
  const m = Buffer.alloc(mw * mh * 4);
  for (let i = 0; i < mw * mh; i++) {
    const a = Math.round(Math.min(1, Math.max(0, sigmoide ? 1 / (1 + Math.exp(-v[i])) : v[i])) * 255);
    m[i * 4] = m[i * 4 + 1] = m[i * 4 + 2] = a;
    m[i * 4 + 3] = 255;
  }
  const masque = nativeImage.createFromBitmap(m, { width: mw, height: mh }).resize({ width: w, height: h, quality: 'best' }).toBitmap();
  const px = im.toBitmap();
  for (let i = 0; i < w * h; i++) {
    const f = masque[i * 4] / 255;
    for (let k = 0; k < 4; k++) px[i * 4 + k] = Math.round(px[i * 4 + k] * f);
  }
  return nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG();
}

// ---------- Agrandir une image (Real-ESRGAN General x4v3, BSD-3, export ONNX de Qualcomm AI Hub) ----------
// Entrée fixe 1×3×128×128 (RGB 0–1) → 1×3×512×512 : l'image est découpée en tuiles qui se chevauchent un peu.

const ESRGAN = {
  url: 'https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/real_esrgan_general_x4v3/releases/v0.67.0/real_esrgan_general_x4v3-onnx-float.zip',
  dossier: 'esrgan-x4v3',
  onnx: 'real_esrgan_general_x4v3-onnx-float/real_esrgan_general_x4v3_onnx/real_esrgan_general_x4v3.onnx',
};
let sessionEsrgan: Promise<SessionNode> | null = null;

async function modeleEsrgan(): Promise<string> {
  const dossier = path.join(dossierIa(), ESRGAN.dossier);
  const onnx = path.join(dossier, ESRGAN.onnx);
  if (fs.existsSync(onnx)) return onnx;
  fs.mkdirSync(dossier, { recursive: true });
  const zip = path.join(dossier, 'modele.zip');
  const rep = await fetch(ESRGAN.url, { redirect: 'follow' }).catch(() => null);
  if (!rep?.ok) throw new Error('Téléchargement du modèle d’agrandissement raté (connexion ?).');
  const octets = Buffer.from(await rep.arrayBuffer());
  if (octets.length < 1_000_000) throw new Error('Modèle d’agrandissement téléchargé incomplet.');
  fs.writeFileSync(zip, octets);
  // tar.exe de Windows sait ouvrir les .zip (comme pour la dictée).
  await new Promise<void>((ok, ko) =>
    execFile('tar.exe', ['-xf', zip, '-C', dossier], { windowsHide: true }, (e) =>
      e ? ko(new Error(`Modèle d’agrandissement illisible : ${e.message}`)) : ok(),
    ),
  );
  fs.rmSync(zip, { force: true });
  if (!fs.existsSync(onnx)) throw new Error('Modèle d’agrandissement introuvable après le téléchargement.');
  return onnx;
}

function sessionAgrandir(): Promise<SessionNode> {
  sessionEsrgan ??= (async () => {
    ortNode ??= require('onnxruntime-node') as OrtNode;
    const fichier = await modeleEsrgan();
    const coeurs = Math.max(1, Math.floor(os.cpus().length / 2));
    return ortNode.InferenceSession.create(fichier, {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: coeurs,
      interOpNumThreads: 1,
    });
  })();
  sessionEsrgan.catch(() => {
    sessionEsrgan = null;
  });
  return sessionEsrgan;
}

/** Agrandit ×4 une image RGB (3 octets par pixel, l × h ≤ 1024 × 1024) ; renvoie du RGB 4l × 4h. */
export async function agrandirNatif(rgb: Uint8Array, l: number, h: number): Promise<Uint8Array> {
  if (!(l >= 1 && h >= 1 && l <= 1024 && h <= 1024 && rgb.length === l * h * 3))
    throw new Error('Image trop grande pour l’agrandir (1024 px de côté au plus).');
  const s = await sessionAgrandir();
  const T = 128;
  const M = 8; // chevauchement : les bords des tuiles (moins bons) ne sont pas gardés
  const pas = T - 2 * M;
  const L = l * 4;
  const out = new Uint8Array(L * h * 4 * 3);
  const tuile = new Float32Array(3 * T * T);
  const n = T * T;
  for (let ty = 0; ty < h; ty += pas) {
    for (let tx = 0; tx < l; tx += pas) {
      const ox = l >= T ? Math.min(Math.max(0, tx - M), l - T) : 0;
      const oy = h >= T ? Math.min(Math.max(0, ty - M), h - T) : 0;
      for (let y = 0; y < T; y++) {
        const sy = Math.min(h - 1, oy + y); // image plus petite que la tuile : bord répété
        for (let x = 0; x < T; x++) {
          const sx = Math.min(l - 1, ox + x);
          const i = (sy * l + sx) * 3;
          const k = y * T + x;
          tuile[k] = rgb[i] / 255;
          tuile[n + k] = rgb[i + 1] / 255;
          tuile[2 * n + k] = rgb[i + 2] / 255;
        }
      }
      const r = await s.run({ [s.inputNames[0]]: new ortNode!.Tensor('float32', tuile, [1, 3, T, T]) });
      const d = r[s.outputNames[0]].data;
      const N = 4 * T * 4 * T;
      const x1 = Math.min(l, tx + pas);
      const y1 = Math.min(h, ty + pas);
      for (let y = ty * 4; y < y1 * 4; y++) {
        const ly = y - oy * 4;
        for (let x = tx * 4; x < x1 * 4; x++) {
          const k = ly * 4 * T + (x - ox * 4);
          const o = (y * L + x) * 3;
          out[o] = Math.max(0, Math.min(255, Math.round(d[k] * 255)));
          out[o + 1] = Math.max(0, Math.min(255, Math.round(d[N + k] * 255)));
          out[o + 2] = Math.max(0, Math.min(255, Math.round(d[2 * N + k] * 255)));
        }
      }
    }
  }
  return out;
}

// ---------- Outil retoucher_image des agents ----------

const retouchesEnAttente = new Map<string, (r: ResultatRetouche) => void>();
ipcMain.on('images:retouche-reponse', (_e, id: string, r: ResultatRetouche) => retouchesEnAttente.get(id)?.(r));

function imageEnData(abs: string): string {
  const type = TYPES_IMAGE[path.extname(abs).toLowerCase()];
  if (!type) throw new Error(`Format d'image non pris en charge : ${path.basename(abs)} (PNG, JPG, WEBP, GIF).`);
  if (!fs.existsSync(abs)) throw new Error(`Image introuvable : ${abs}`);
  if (fs.statSync(abs).size > 40 * 1024 * 1024) throw new Error(`Image trop lourde : ${path.basename(abs)}`);
  return `data:${type};base64,${fs.readFileSync(abs).toString('base64')}`;
}

/** L'éditeur d'images de l'interface fait le travail (même moteur que l'onglet Images). */
function demanderInterface(demande: DemandeRetouche): Promise<ResultatRetouche> {
  const id = randomUUID();
  return new Promise<ResultatRetouche>((ok) => {
    const minuteur = setTimeout(() => {
      retouchesEnAttente.delete(id);
      ok({ texte: 'L’interface de Lupo n’a pas répondu (5 min).', erreur: true });
    }, 300_000);
    retouchesEnAttente.set(id, (x) => {
      clearTimeout(minuteur);
      retouchesEnAttente.delete(id);
      ok(x);
    });
    envoyer('images:retouche', id, demande);
  });
}

/**
 * Outil image_vers_ecran des agents : un document de l'onglet Images devient un écran Roblox (`.model.json` dans
 * StarterGui), comme le bouton « Écran Roblox » de l'éditeur. Les calques qui ne sont pas des objets Roblox natifs
 * sont envoyés sur Roblox en images (clé Roblox du projet).
 */
export async function imageVersEcran(projet: string, a: { document: string; nom: string }): Promise<ResultatRetouche> {
  try {
    if (!etat.fenetre) return { texte: 'La fenêtre de Lupo est fermée.', erreur: true };
    if (!a.document) return { texte: 'Donne « document » : l’id d’une image de l’onglet Images (donné par retoucher_image).', erreur: true };
    return await demanderInterface({ projet, doc: lireDoc(projet, a.document), operations: [], fichiers: {}, ecran: String(a.nom ?? '') || 'Ecran' });
  } catch (e) {
    return { texte: (e as Error).message, erreur: true };
  }
}

export interface ArgsRetouche {
  entree?: string;
  document?: string;
  /** Avec « document » : partir de ce document sans le modifier (le résultat est un nouveau document). */
  copier?: boolean;
  nouvelle?: { largeur: number; hauteur: number; fond?: string };
  operations: Record<string, unknown>[];
  sortie: string;
  nom?: string;
}

export async function retoucherImage(projet: string, a: ArgsRetouche): Promise<ResultatRetouche & { fichier?: string }> {
  try {
    if (!etat.fenetre) return { texte: 'La fenêtre de Lupo est fermée.', erreur: true };
    const sortie = dansProjet(path.resolve(projet, String(a.sortie ?? '')));
    if (path.extname(sortie).toLowerCase() !== '.png') return { texte: '« sortie » doit être un fichier .png du projet.', erreur: true };
    const sources = [a.entree ? 1 : 0, a.document ? 1 : 0, a.nouvelle ? 1 : 0].reduce((x, y) => x + y, 0);
    if (sources !== 1)
      return {
        texte: 'Donne exactement une source : « entree » (image), « document » (id d’une image de l’onglet Images) ou « nouvelle » (toile vide).',
        erreur: true,
      };
    const demande: DemandeRetouche = { projet, operations: Array.isArray(a.operations) ? a.operations.slice(0, 80) : [], fichiers: {} };
    if (a.entree) {
      const abs = dansProjet(path.resolve(projet, a.entree));
      demande.entree = imageEnData(abs);
      demande.nomEntree = path.basename(abs, path.extname(abs));
    }
    if (a.document) demande.doc = lireDoc(projet, a.document);
    if (a.nouvelle) demande.nouvelle = a.nouvelle;
    for (const op of demande.operations) {
      if (op?.op === 'image' && typeof op.fichier === 'string' && !demande.fichiers[op.fichier])
        demande.fichiers[op.fichier] = imageEnData(dansProjet(path.resolve(projet, op.fichier)));
      // Instance de composant : images remplacées ({ NomDuCalque: "Images/x.png" }).
      if (op?.op === 'instance' && op.images && typeof op.images === 'object')
        for (const f of Object.values(op.images as Record<string, unknown>))
          if (typeof f === 'string' && !demande.fichiers[f]) demande.fichiers[f] = imageEnData(dansProjet(path.resolve(projet, f)));
    }
    const r = await demanderInterface(demande);
    if (r.erreur || !r.png || !r.doc) return r;
    fs.mkdirSync(path.dirname(sortie), { recursive: true });
    fs.writeFileSync(sortie, Buffer.from(r.png, 'base64'));
    const nom = nomPropre(a.nom, path.basename(sortie, '.png'));
    // « copier » : le document repris sert de modèle, le résultat devient un nouveau document (série d'icônes).
    const docId = ecrireDoc(projet, a.document && !a.copier ? a.document : null, r.doc, {
      nom,
      largeur: r.largeur ?? 0,
      hauteur: r.hauteur ?? 0,
      miniature: r.apercu ? `data:image/jpeg;base64,${r.apercu}` : undefined,
    });
    envoyer('images:docs', projet);
    // L'aperçu est rangé comme les captures : le chat montre la vignette de ce que l'agent a fait.
    let texteApercu = '';
    if (r.apercu) {
      const dossier = path.join(projet, '.logiciel', 'captures');
      fs.mkdirSync(dossier, { recursive: true });
      const f = path.join(dossier, `image-${Date.now()}.jpg`);
      fs.writeFileSync(f, Buffer.from(r.apercu, 'base64'));
      texteApercu = `\nAperçu : ${f}`;
      if (r.apercuEtats) {
        const fe = path.join(dossier, `image-${Date.now()}-etats.jpg`);
        fs.writeFileSync(fe, Buffer.from(r.apercuEtats, 'base64'));
        texteApercu += `\nAperçu des états : ${fe}`;
      }
      rangerCaptures(dossier);
    }
    return {
      ...r,
      png: undefined,
      doc: undefined,
      fichier: sortie,
      texte: `${r.texte}\nImage enregistrée : ${sortie} (${r.largeur}×${r.hauteur}). Calques gardés dans l’onglet Images (document « ${docId} », l’utilisateur peut la retoucher).${texteApercu}`,
    };
  } catch (e) {
    return { texte: (e as Error).message, erreur: true };
  }
}

// ---------- Routes ----------

export function brancherIpcImages(): void {
  const h = ipcMain.handle.bind(ipcMain);
  h('images:liste', (_e, projet: string) => listeDocs(projet));
  h('images:lire', (_e, projet: string, id: string) => lireDoc(projet, id));
  h('images:ecrire', (_e, projet: string, id: string | null, doc: string, infos: Omit<InfoDocImage, 'id' | 'maj'>) => ecrireDoc(projet, id, doc, infos));
  h('images:supprimer', (_e, projet: string, id: string) => supprimerDoc(projet, id));
  h('images:palette', (_e, projet: string) => lirePalette(projet));
  h('images:ecrirePalette', (_e, projet: string, c: string[]) => ecrirePalette(projet, c));
  h('images:lireImage', (_e, ref: RefImage) => lireImage(ref));
  h('images:creerBibli', (_e, d: CreationImage) => creerImageBibli(d));
  h('images:exporter', (_e, f: { nom: string; octets: Uint8Array }[]) => exporterImages(f));
  h('images:envoyerCalque', (_e, projet: string, octets: Uint8Array, nom: string) => envoyerImageEcran(projet, octets, nom));
  h('images:ecrireEcran', (_e, projet: string, nom: string, json: string) => ecrireEcranRoblox(projet, nom, json));
  h('images:modele', (_e, q: QualiteDetourage) => infosModele(q));
  h('images:preparerModele', (_e, q: QualiteDetourage) => preparerModele(q));
  h('images:detourerNatif', (_e, entree: Float32Array, n: number) => detourerNatif(entree, n));
  h('images:agrandir', (_e, rgb: Uint8Array, l: number, hauteur: number) => agrandirNatif(rgb, l, hauteur));
  h('images:generer', (_e, projet: string, d: GenerationEditeur) => genererPourEditeur(projetOuvert(projet), d));
}

/**
 * Bouton « Générer » de l'éditeur d'images : OpenAI / Gemini (clés des Réglages) ou ChatGPT (abonnement, par Codex),
 * image(s) faites dans un dossier temporaire puis rendues en data URL (rien n'est écrit dans le projet).
 * `reference` = PNG d'un calque (Gemini ou ChatGPT).
 */
async function genererPourEditeur(projet: string, d: GenerationEditeur): Promise<{ images: string[]; prompt?: string }> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupo-generer-'));
  try {
    let reference: string | undefined;
    if (d.reference?.length) {
      reference = path.join(tmp, 'reference.png');
      fs.writeFileSync(reference, Buffer.from(d.reference));
    }
    const r = await genererImage(clesGenerationReglages(), {
      projet: tmp,
      nom: 'generee',
      description: String(d.description ?? '').slice(0, 4000),
      format: (['carre', 'paysage', 'portrait'] as const).find((f) => f === d.format) ?? 'carre',
      transparent: !!d.transparent,
      nombre: Math.min(4, Math.max(1, Math.round(d.nombre || 1))),
      service: d.service === 'openai' || d.service === 'gemini' || d.service === 'chatgpt' ? d.service : undefined,
      reference,
      // Images faites dans un dossier temporaire : la DA vient du vrai projet.
      prompt: { projet },
    });
    return {
      images: r.fichiers.map((f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`),
      prompt: r.prompt?.ameliore ? r.prompt.prompt : undefined,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
