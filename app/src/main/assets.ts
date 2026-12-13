// Assets du projet (onglet Assets) : chaque asset a des révisions avec un état (en cours, brouillon, à valider, validé,
// refusé, échec). Un agent soumet une révision avec l'outil demander_validation et attend la réponse de l'utilisateur
// (Accepter / Refaire). Rien ne part sur Roblox sans « Accepter » (ou « Publier » sur un asset validé).
// Index : <projet>/.logiciel/assets.json ; copies des révisions : <projet>/.logiciel/assets/<id>/r<n>.<ext>.
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AssetProjet, DemandeCreation, EtatModeration, EvenementClaude, ReponseAsset, RevisionAsset, TypeAssetProjet } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { lireJson } from './fichiersJson';

/** Ce que main.ts fournit : prévenir l'interface, publier sur Roblox, faire une miniature. */
export interface BranchementAssets {
  signaler: (projet: string) => void;
  /** Publie une révision ; renvoie l'id Roblox (+ id de l'image pour une image), ou null s'il n'y a pas de clé Roblox. */
  publier: (
    projet: string,
    asset: AssetProjet,
    rev: RevisionAsset,
    etape: (texte: string) => void,
  ) => Promise<{ id: string; image?: string; note?: string } | null>;
  /** Miniature PNG d'un modèle 3D (Blender) : chemin d'un fichier temporaire, ou undefined. */
  miniature: (fichier: string) => Promise<string | undefined>;
  /** Image locale → data URL (vignette de la carte du chat). */
  vignette: (fichier: string) => string | undefined;
  /** Rendu d'un écran `.model.json` sur un téléphone simulé (dessiné par l'interface) : chemin d'une image, ou undefined. */
  vignetteEcran?: (projet: string, fichier: string) => Promise<string | undefined>;
  /** Modération Roblox d'un asset publié (undefined = pas de clé ou état illisible). */
  moderation?: (asset: AssetProjet) => Promise<EtatModeration | undefined>;
  /** Un asset vient d'être refusé par Roblox (notification). */
  refuse?: (projet: string, nom: string) => void;
}

let b: BranchementAssets | undefined;
export const brancherAssets = (x: BranchementAssets) => (b = x);

/** Une demande de validation ouverte : l'outil de l'agent attend `resoudre`. */
interface Attente {
  projet: string;
  id: string;
  n: number;
  resoudre: (texte: string) => void;
  emettre: (ev: EvenementClaude) => void;
}
const attentes = new Map<string, Attente>();
/** Fabrications en cours (`projet|id|n`) : une révision « en cours » absente d'ici a été interrompue. */
const fabrications = new Set<string>();

const cle = (p: string) => path.resolve(p).toLowerCase();
const indexDe = (projet: string) => path.join(projet, '.logiciel', 'assets.json');
const dossierDe = (projet: string, id: string) => path.join(projet, '.logiciel', 'assets', id);
const rel = (projet: string, f: string) => path.relative(projet, f).split(path.sep).join('/');
const abs = (projet: string, r: string) => path.join(projet, ...r.split('/'));
const maintenant = () => new Date().toISOString();
const PUBLIABLES: TypeAssetProjet[] = ['modele', 'image', 'son', 'musique'];

export const estPubliable = (t: TypeAssetProjet) => PUBLIABLES.includes(t);

/** Type d'un fichier d'après son extension (undefined = pas un asset). */
export function typeDuFichier(f: string): TypeAssetProjet | undefined {
  const n = f.toLowerCase();
  if (n.endsWith('.anim.json')) return 'animation';
  if (n.endsWith('.model.json')) return estInterface(f) ? 'interface' : undefined;
  const ext = path.extname(n);
  if (['.glb', '.gltf', '.fbx', '.obj', '.blend'].includes(ext)) return 'modele';
  if (['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tga'].includes(ext)) return 'image';
  if (['.mp3', '.ogg', '.wav', '.flac'].includes(ext)) return 'son';
  return;
}

const extension = (f: string) => (/\.anim\.json$/i.test(f) ? '.anim.json' : /\.model\.json$/i.test(f) ? '.model.json' : path.extname(f).toLowerCase());

/** Écran Roblox (`.model.json` dont la racine est un ScreenGui, une Frame… ou un dossier de ScreenGui). */
function estInterface(f: string): boolean {
  try {
    const r = JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, unknown>;
    const c = String(r.className ?? r.ClassName ?? '');
    const enfants = (r.children ?? r.Children) as Record<string, unknown>[] | undefined;
    return (
      /^(ScreenGui|SurfaceGui|BillboardGui|Frame|TextLabel|TextButton|ImageLabel|ImageButton|ScrollingFrame|CanvasGroup)$/.test(c) ||
      (c === 'Folder' &&
        Array.isArray(enfants) &&
        enfants.some((e) => /^(ScreenGui|SurfaceGui|BillboardGui)$/.test(String(e?.className ?? e?.ClassName ?? ''))))
    );
  } catch {
    return false;
  }
}

/** Langage du jeu : TypeScript (roblox-ts) s'il y a un tsconfig.json, sinon Luau. */
const langageDe = (projet: string) => (fs.existsSync(path.join(projet, 'tsconfig.json')) ? 'TypeScript (roblox-ts)' : 'Luau');

/** Ce que l'agent doit faire quand l'utilisateur accepte une interface. */
export function consigneBrancherInterface(projet: string, nom: string, fichier: string | undefined): string {
  const langage = langageDe(projet);
  return (
    `BRANCHE MAINTENANT l'interface « ${nom} »${fichier ? ` (${fichier})` : ''} dans le jeu, en ${langage}` +
    (langage === 'Luau' ? ' (le projet est déjà en Luau : continue en Luau)' : '') +
    " : 1) l'écran doit arriver dans StarterGui (ou être cloné dans PlayerGui) ; 2) ajoute le module BoutonsLupo du skill lupo:apercus (sons, animations et menus des attributs Lupo*, exactement comme l'aperçu) et lance-le pour cet écran ; 3) branche les vraies actions des boutons (achat, etc.) côté client + serveur sécurisé ; 4) vérifie que ça compile et, si Studio est ouvert, essaie les boutons. Ne change pas l'apparence acceptée sans demander."
  );
}

function lire(projet: string): AssetProjet[] {
  const liste = lireJson<AssetProjet[]>(indexDe(projet), []);
  if (!Array.isArray(liste)) return [];
  // Une fabrication coupée (Lupo fermé pendant une génération) devient un échec.
  let corrige = false;
  for (const a of liste)
    for (const r of a.revisions)
      if (r.etat === 'en_cours' && !fabrications.has(`${cle(projet)}|${a.id}|${r.n}`)) {
        r.etat = 'echec';
        r.erreur = 'Interrompu (Lupo fermé ou agent arrêté pendant la fabrication).';
        corrige = true;
      }
  if (corrige) ecrire(projet, liste, false);
  return liste;
}

function ecrire(projet: string, liste: AssetProjet[], prevenir = true): void {
  const f = indexDe(projet);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(liste, null, 2), 'utf8');
  fs.renameSync(f + '.tmp', f);
  if (prevenir) b?.signaler(projet);
}

/** Lit, modifie un asset, écrit. */
function changer(projet: string, id: string, f: (a: AssetProjet, liste: AssetProjet[]) => void): AssetProjet {
  const liste = lire(projet);
  const a = liste.find((x) => x.id === id);
  if (!a) throw new Error('Cet asset n’existe plus.');
  f(a, liste);
  a.modifie = maintenant();
  ecrire(projet, liste);
  return avecEtatDesDemandes(a);
}

function avecEtatDesDemandes(a: AssetProjet): AssetProjet {
  return { ...a, revisions: a.revisions.map((r) => ({ ...r, ouverte: r.etat === 'a_valider' && !!r.demande && attentes.has(r.demande) })) };
}

export function listerAssetsProjet(projet: string): AssetProjet[] {
  const liste = lire(projet);
  // Lupo relancé pendant une vérification de Roblox : le suivi reprend.
  for (const a of liste) if (a.roblox?.moderation === 'verification') suivreModeration(projet, a.id);
  return liste.map(avecEtatDesDemandes);
}

// ---------- Modération de Roblox ----------
// Une image publiée peut rester « en vérification » quelques minutes, ou être refusée : elle ne s'affiche alors pas
// en jeu, alors que les aperçus de Lupo (copie locale) la montrent. L'état est lu après la publication, puis suivi.

const suivis = new Set<string>();
const PAS_MODERATION = 60_000;
const TOURS_MODERATION = 30; // 30 min

/** Lit l'état chez Roblox, le note dans l'asset ; prévient si l'asset vient d'être refusé. */
async function lireModeration(projet: string, id: string): Promise<EtatModeration | undefined> {
  const a = lire(projet).find((x) => x.id === id);
  if (!a?.roblox || !b?.moderation) return;
  const m = await b.moderation(a).catch(() => undefined);
  if (!m || m === a.roblox.moderation) return m;
  const publie = a.roblox.id;
  changer(projet, id, (x) => {
    if (x.roblox?.id === publie) x.roblox.moderation = m;
  });
  if (m === 'refusee') b.refuse?.(projet, a.nom);
  return m;
}

/** Relit l'état toutes les minutes tant que Roblox vérifie encore (30 min au plus). */
function suivreModeration(projet: string, id: string): void {
  const k = `${cle(projet)}|${id}`;
  if (suivis.has(k)) return;
  suivis.add(k);
  let tours = 0;
  const tour = async () => {
    tours++;
    const m = await lireModeration(projet, id).catch(() => undefined);
    if ((m === 'verification' || m === undefined) && tours < TOURS_MODERATION) {
      setTimeout(() => void tour(), PAS_MODERATION).unref?.();
      return;
    }
    suivis.delete(k);
  };
  setTimeout(() => void tour(), PAS_MODERATION).unref?.();
}

/** Avertissements pour les ids Roblox (images d'un effet ou d'un écran) que Roblox vérifie encore ou a refusés. */
export function avertissementsModeration(projet: string, ids: string[]): string[] {
  const chiffres = new Set(ids.map((i) => i.match(/\d{5,}/)?.[0]).filter(Boolean) as string[]);
  if (!chiffres.size) return [];
  const res: string[] = [];
  for (const a of lire(projet)) {
    const r = a.roblox;
    if (!r?.moderation || r.moderation === 'ok') continue;
    const id = [r.image, r.id].find((x) => x && chiffres.has(x));
    if (!id) continue;
    res.push(
      r.moderation === 'refusee'
        ? `⚠ Image « ${a.nom} » (rbxassetid://${id}) REFUSÉE par la modération de Roblox : invisible en jeu (cet aperçu la montre quand même, copie locale). Refais-la.`
        : `Image « ${a.nom} » (rbxassetid://${id}) encore en vérification chez Roblox : elle peut rester invisible en jeu quelques minutes (cet aperçu montre la copie locale).`,
    );
  }
  return res;
}

/** Phrase pour l'agent selon l'état de modération (vide si accepté ou inconnu). */
function texteModeration(m: EtatModeration | undefined, quoi: string): string {
  if (m === 'refusee')
    return ` ⚠ REFUSÉ par la modération de Roblox : ${quoi} ne s'affichera pas en jeu (les aperçus de Lupo la montrent quand même, copie locale). Ne l'utilise pas : dis-le à l'utilisateur et propose de la refaire autrement.`;
  if (m === 'verification')
    return ` Roblox vérifie encore ${quoi} (modération) : en jeu, elle peut rester invisible quelques minutes. Lupo suit la vérification et l'onglet Assets affichera « Refusée » si Roblox la refuse.`;
  return '';
}

function nouvelId(liste: AssetProjet[], nom: string): string {
  const base =
    sansAccents(nom)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30) || 'asset';
  let id = base;
  for (let i = 2; liste.some((a) => a.id === id); i++) id = `${base}-${i}`;
  return id;
}

/** Nouvelle révision (d'un asset existant si `asset` est connu, sinon d'un nouvel asset). */
function ajouterRevision(
  projet: string,
  o: { asset?: string; nom: string; type: TypeAssetProjet },
  rev: Omit<RevisionAsset, 'n' | 'date'>,
): { id: string; n: number } {
  const liste = lire(projet);
  let a = o.asset ? liste.find((x) => x.id === o.asset) : undefined;
  if (!a) {
    a = { id: nouvelId(liste, o.nom), nom: o.nom.trim() || 'Asset', type: o.type, cree: maintenant(), modifie: maintenant(), courante: 0, revisions: [] };
    liste.push(a);
  }
  const n = Math.max(0, ...a.revisions.map((r) => r.n)) + 1;
  a.revisions.push({ ...rev, n, date: maintenant() });
  a.modifie = maintenant();
  ecrire(projet, liste);
  return { id: a.id, n };
}

const TEXTURES_CITEES = /[\w\-. /\\()]+\.(?:png|jpe?g|tga|bmp|webp|tiff?|mtl|bin)/gi;

/**
 * Un modèle (FBX, OBJ, glTF, .blend non compressé) cite ses textures par leur nom : copié seul, il les perd (Blender les
 * cherche à côté de la copie). On copie donc les fichiers cités à côté de la copie, au même chemin relatif.
 */
function copierTextures(source: string, dossier: string, vus = new Set<string>()): void {
  try {
    const ext = path.extname(source).toLowerCase();
    if (!['.fbx', '.obj', '.gltf', '.blend', '.mtl'].includes(ext)) return;
    const texte = fs.readFileSync(source).toString('latin1');
    if (ext === '.blend' && !texte.startsWith('BLENDER')) return; // .blend compressé : illisible ici
    for (const m of texte.matchAll(TEXTURES_CITEES)) {
      const cite = m[0].trim().replace(/^\/\//, '');
      const relatif = path.isAbsolute(cite) ? path.basename(cite) : path.normalize(cite);
      if (!relatif || relatif.startsWith('..') || path.isAbsolute(relatif)) continue;
      const trouve = [path.resolve(path.dirname(source), cite), path.resolve(path.dirname(source), path.basename(cite))].find(
        (f) => fs.existsSync(f) && fs.statSync(f).isFile() && fs.statSync(f).size < 60 * 1024 * 1024,
      );
      if (!trouve || vus.has(trouve.toLowerCase())) continue;
      vus.add(trouve.toLowerCase());
      const dest = path.join(dossier, relatif);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(trouve, dest);
      if (path.extname(trouve).toLowerCase() === '.mtl') copierTextures(trouve, path.dirname(dest), vus);
    }
  } catch {
    /* une texture de moins ne doit pas empêcher de garder le modèle */
  }
}

/** Copie le fichier produit dans le dossier de l'asset (l'historique ne bouge plus, même si l'agent réécrit le fichier). */
function garder(projet: string, id: string, n: number, fichier: string, miniature?: string): Partial<RevisionAsset> {
  const dossier = dossierDe(projet, id);
  fs.mkdirSync(dossier, { recursive: true });
  const copie = path.join(dossier, `r${n}${extension(fichier)}`);
  fs.copyFileSync(fichier, copie);
  if (typeDuFichier(fichier) === 'modele') copierTextures(fichier, dossier);
  const r: Partial<RevisionAsset> = { fichier: rel(projet, copie) };
  if (
    path
      .resolve(fichier)
      .toLowerCase()
      .startsWith(cle(projet) + path.sep)
  )
    r.original = rel(projet, fichier);
  if (miniature && fs.existsSync(miniature)) {
    const m = path.join(dossier, `r${n}.png`);
    fs.copyFileSync(miniature, m);
    r.miniature = rel(projet, m);
  } else if (typeDuFichier(fichier) === 'image') r.miniature = r.fichier;
  return r;
}

/** Modèle sans miniature : Blender en rend une en arrière-plan. */
function completerMiniature(projet: string, id: string, n: number, fichier: string): void {
  if (!b || typeDuFichier(fichier) !== 'modele') return;
  void b
    .miniature(fichier)
    .then((m) => {
      if (!m || !fs.existsSync(m)) return;
      const dest = path.join(dossierDe(projet, id), `r${n}.png`);
      fs.copyFileSync(m, dest);
      changer(projet, id, (a) => {
        const r = a.revisions.find((x) => x.n === n);
        if (r && !r.miniature) r.miniature = rel(projet, dest);
      });
    })
    .catch(() => {});
}

// ---------- Côté agents ----------

/** Début d'une génération : la révision apparaît tout de suite « en cours » dans l'onglet Assets. */
export function debutFabrication(
  projet: string,
  o: {
    asset?: string;
    nom: string;
    type: TypeAssetProjet;
    outil: string;
    prompt?: string;
    qui?: string;
    creation?: DemandeCreation;
    groupe?: string;
    variante?: string;
  },
): { id: string; n: number } {
  const r = ajouterRevision(projet, o, {
    etat: 'en_cours',
    outil: o.outil,
    prompt: o.prompt?.slice(0, 2000),
    qui: o.qui,
    ...(o.creation ? { creation: o.creation } : {}),
    ...(o.groupe ? { groupe: o.groupe, variante: o.variante } : {}),
  });
  fabrications.add(`${cle(projet)}|${r.id}|${r.n}`);
  return r;
}

/** Fin d'une génération : fichier gardé, révision en « brouillon » (ou « échec »). */
export function finFabrication(
  projet: string,
  id: string,
  n: number,
  r: { fichier: string; miniature?: string; promptEnvoye?: string } | { erreur: string },
): void {
  let pourMiniature: string | undefined;
  // Retirée des fabrications APRÈS l'écriture : sinon la relecture de la liste la croit « interrompue ».
  try {
    changer(projet, id, (a) => {
      const rev = a.revisions.find((x) => x.n === n);
      if (!rev) return;
      if ('erreur' in r) {
        rev.etat = 'echec';
        rev.erreur = r.erreur.slice(0, 500);
        return;
      }
      Object.assign(rev, garder(projet, id, n, r.fichier, r.miniature));
      if (r.promptEnvoye) rev.promptEnvoye = r.promptEnvoye.slice(0, 2000);
      rev.etat = 'brouillon';
      delete rev.erreur;
      if (!rev.miniature) pourMiniature = rev.fichier;
    });
  } finally {
    fabrications.delete(`${cle(projet)}|${id}|${n}`);
  }
  if (pourMiniature) completerMiniature(projet, id, n, abs(projet, pourMiniature));
}

/**
 * Bouton « Créer » : ce que l'utilisateur fabrique lui-même est directement validé (et devient la révision courante).
 * Variante (« Comparer ») : courante seulement s'il n'y en a pas encore ; l'utilisateur choisit ensuite la meilleure.
 */
export function marquerValide(projet: string, id: string, n: number): void {
  changer(projet, id, (a) => {
    const r = a.revisions.find((x) => x.n === n);
    if (!r || r.etat !== 'brouillon') return;
    r.etat = 'valide';
    if (!r.groupe || !a.courante) a.courante = n;
  });
}

/** Variantes : la description écrite par Haiku remplace celle de départ (consigne affichée, « Garder la recette »). */
export function changerConsigne(projet: string, id: string, n: number, texte: string): void {
  changer(projet, id, (a) => {
    const r = a.revisions.find((x) => x.n === n);
    if (!r) return;
    r.prompt = texte.slice(0, 2000);
    if (r.creation) r.creation = { ...r.creation, description: texte.slice(0, 2000) };
  });
}

/** Fichier fait par l'agent lui-même (Blender, animation…) : nouvelle révision en brouillon. */
function depuisFichier(projet: string, o: { asset?: string; fichier: string; nom?: string; type?: TypeAssetProjet; qui?: string }): { id: string; n: number } {
  const f = path.resolve(projet, o.fichier);
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`Fichier introuvable : ${f}`);
  // Sans id donné : le même fichier du projet est déjà un asset → on reprend celui-là (pas de doublon).
  const existant = o.asset ? lire(projet).find((x) => x.id === o.asset) : assetDuFichier(projet, f);
  const derniere = existant?.revisions[existant.revisions.length - 1];
  if (existant && derniere?.etat === 'brouillon' && !derniere.demande) {
    rafraichirBrouillon(projet, existant.id, derniere.n, f);
    return { id: existant.id, n: derniere.n };
  }
  const type = existant?.type ?? o.type ?? typeDuFichier(f);
  if (!type) throw new Error('Type d’asset inconnu : précise « type » (modele, image, son, musique, animation, interface).');
  const nom =
    o.nom?.trim() ||
    existant?.nom ||
    path
      .basename(f)
      .replace(/\.anim\.json$/i, '')
      .replace(/\.model\.json$/i, '')
      .replace(/\.[^.]+$/, '');
  const r = ajouterRevision(projet, { asset: existant?.id, nom, type }, { etat: 'brouillon', outil: 'fichier', qui: o.qui });
  let pourMiniature: string | undefined;
  changer(projet, r.id, (a) => {
    const rev = a.revisions.find((x) => x.n === r.n)!;
    Object.assign(rev, garder(projet, r.id, r.n, f));
    if (!rev.miniature) pourMiniature = rev.fichier;
  });
  if (pourMiniature) completerMiniature(projet, r.id, r.n, abs(projet, pourMiniature));
  return r;
}

/** Asset dont une révision vient de ce fichier du projet (même chemin). */
function assetDuFichier(projet: string, f: string): AssetProjet | undefined {
  const r = rel(projet, f).toLowerCase();
  return lire(projet).find((a) => a.revisions.some((x) => x.original?.toLowerCase() === r));
}

/** Le fichier a changé : la révision en brouillon est remplacée sur place (pas de nouvelle révision à chaque retouche). */
function rafraichirBrouillon(projet: string, id: string, n: number, f: string): void {
  changer(projet, id, (a) => {
    const rev = a.revisions.find((x) => x.n === n);
    if (!rev) return;
    delete rev.miniature;
    Object.assign(rev, garder(projet, id, n, f));
    rev.date = maintenant();
  });
  completerMiniature(projet, id, n, path.join(dossierDe(projet, id), `r${n}${extension(f)}`));
}

const empreinte = (f: string) => createHash('sha1').update(fs.readFileSync(f)).digest('hex');

/**
 * Outil montrer_modele : un modèle 3D que l'agent montre entre dans l'onglet Assets en « brouillon » (nouveau, ou mis à jour
 * s'il a changé). Rien ne part sur Roblox : la validation reste demandée avant l'envoi.
 */
export function inscrireModele(projet: string, fichier: string, qui?: string): void {
  const f = path.resolve(fichier);
  if (typeDuFichier(f) !== 'modele' || !fs.existsSync(f) || !f.toLowerCase().startsWith(cle(projet) + path.sep)) return;
  if (f.toLowerCase().includes(`${path.sep}.logiciel${path.sep}`)) return; // les copies de Lupo
  const a = assetDuFichier(projet, f);
  const derniere = a?.revisions[a.revisions.length - 1];
  if (!a || !derniere) {
    depuisFichier(projet, { fichier: f, type: 'modele', qui });
    return;
  }
  if (derniere.etat === 'en_cours' || (derniere.etat === 'a_valider' && derniere.demande)) return;
  const copie = derniere.fichier ? abs(projet, derniere.fichier) : undefined;
  if (copie && fs.existsSync(copie) && fs.statSync(copie).size === fs.statSync(f).size && empreinte(copie) === empreinte(f)) {
    copierTextures(f, dossierDe(projet, a.id)); // inchangé : seulement les textures qui manqueraient à une ancienne copie
    return;
  }
  depuisFichier(projet, { asset: a.id, fichier: f, qui });
}

export interface DemandeValidation {
  asset?: string;
  fichier?: string;
  nom?: string;
  type?: TypeAssetProjet;
  message?: string;
  /** Écran `.model.json` à jouer dans la carte du chat (asset qui ne se juge pas en image fixe : icône animée…). */
  apercu?: string;
}

/**
 * Outil demander_validation : la révision passe « à valider », une carte s'affiche dans le chat et l'onglet Assets,
 * et l'agent attend la réponse (pas de délai : la demande ne périme pas).
 */
export async function demanderValidation(
  projet: string,
  o: DemandeValidation,
  ctx: { signal: AbortSignal; emettre: (ev: EvenementClaude) => void; qui?: string },
): Promise<string> {
  let apercuDonne: string | undefined;
  if (o.apercu?.trim()) {
    apercuDonne = path.resolve(projet, o.apercu.trim());
    if (!/\.model\.json$/i.test(apercuDonne) || !fs.existsSync(apercuDonne)) throw new Error(`« apercu » doit être un écran .model.json existant du projet : ${apercuDonne}`);
  }
  let id: string;
  let n: number;
  if (o.fichier?.trim()) {
    ({ id, n } = depuisFichier(projet, { asset: o.asset, fichier: o.fichier.trim(), nom: o.nom, type: o.type, qui: ctx.qui }));
  } else if (o.asset) {
    const a = lire(projet).find((x) => x.id === o.asset);
    if (!a) throw new Error(`Asset « ${o.asset} » inconnu. Les ids sont dans .logiciel/assets.json (ou donne « fichier »).`);
    const r = a.revisions[a.revisions.length - 1];
    if (!r) throw new Error('Cet asset n’a aucune révision.');
    if (r.etat === 'en_cours') throw new Error('La dernière révision est encore en fabrication.');
    if (r.etat === 'echec') throw new Error(`La dernière révision a échoué (${r.erreur ?? 'erreur'}) : refais-la avant de demander la validation.`);
    if (r.etat === 'valide')
      return Promise.resolve(
        `La révision ${r.n} de « ${a.nom} » est déjà validée${a.roblox ? ` (Roblox : rbxassetid://${a.roblox.image ?? a.roblox.id})` : ''}.`,
      );
    if (r.etat === 'refuse')
      throw new Error(`La révision ${r.n} a été refusée${r.remarque ? ` (« ${r.remarque} »)` : ''} : fais d'abord une nouvelle révision (asset="${a.id}").`);
    if (r.etat === 'a_valider' && r.demande && attentes.has(r.demande)) throw new Error('Une demande de validation est déjà ouverte pour cet asset.');
    id = a.id;
    n = r.n;
  } else {
    throw new Error('Donne « asset » (id d’un asset déjà créé par un outil de génération) ou « fichier » (un fichier du projet).');
  }

  // Interface : miniature = l'écran dessiné sur un téléphone simulé.
  const avant = lire(projet).find((x) => x.id === id);
  const revAvant = avant?.revisions.find((y) => y.n === n);
  if (avant?.type === 'interface' && revAvant?.fichier && !revAvant.miniature && b?.vignetteEcran) {
    const m = await b.vignetteEcran(projet, abs(projet, revAvant.fichier)).catch(() => undefined);
    if (m && fs.existsSync(m)) {
      const dest = path.join(dossierDe(projet, id), `r${n}.png`);
      fs.copyFileSync(m, dest);
      changer(projet, id, (x) => {
        const r = x.revisions.find((y) => y.n === n);
        if (r) r.miniature = rel(projet, dest);
      });
    }
  }

  const demande = randomUUID();
  const a = changer(projet, id, (x) => {
    const r = x.revisions.find((y) => y.n === n)!;
    r.etat = 'a_valider';
    r.demande = demande;
    if (o.message?.trim()) r.message = o.message.trim().slice(0, 1000);
  });
  const rev = a.revisions.find((y) => y.n === n)!;
  const image = rev.miniature ? b?.vignette(abs(projet, rev.miniature)) : undefined;
  // Aperçu jouable dans la carte : l'écran soumis (interface) ou l'écran donné par l'agent (« apercu »).
  const ecran = apercuDonne ?? (a.type === 'interface' && (rev.original || rev.fichier) ? abs(projet, (rev.original ?? rev.fichier)!) : undefined);
  ctx.emettre({ t: 'validation', demande, asset: id, revision: n, nom: a.nom, type: a.type, message: rev.message, image, ecran });

  return new Promise((resoudre) => {
    attentes.set(demande, { projet, id, n, resoudre, emettre: ctx.emettre });
    b?.signaler(projet); // « ouverte » a changé
    ctx.signal.addEventListener('abort', () => {
      if (!attentes.delete(demande)) return;
      ctx.emettre({ t: 'validationRepondue', demande, statut: 'Annulé' });
      b?.signaler(projet);
      resoudre('Demande annulée (agent arrêté). L’asset reste « à valider » dans l’onglet Assets.');
    });
  });
}

/** Ferme la demande ouverte d'une révision (réponse à l'agent + statut de la carte du chat). */
function fermerDemande(rev: RevisionAsset | undefined, texte: string, statut: string): void {
  if (!rev?.demande) return;
  const at = attentes.get(rev.demande);
  if (!at) return;
  attentes.delete(rev.demande);
  at.emettre({ t: 'validationRepondue', demande: rev.demande, statut });
  at.resoudre(texte);
}

// ---------- Côté utilisateur ----------

async function publierRevision(projet: string, id: string, n: number): Promise<{ texte: string; asset: AssetProjet }> {
  const a = lire(projet).find((x) => x.id === id);
  const rev = a?.revisions.find((x) => x.n === n);
  if (!a || !rev) throw new Error('Cet asset n’existe plus.');
  if (a.type === 'interface') return { asset: avecEtatDesDemandes(a), texte: consigneBrancherInterface(projet, a.nom, rev.original) };
  if (!estPubliable(a.type)) {
    return {
      asset: avecEtatDesDemandes(a),
      texte: 'Animation : l’utilisateur la publie avec « Mettre en jeu » dans l’aperçu (l’id Roblox sera écrit dans le fichier .anim.json).',
    };
  }
  if (!b) throw new Error('Publication indisponible.');
  try {
    const p = await b.publier(projet, a, rev, (t) => envoyerEtape(projet, id, t));
    if (p === null) {
      const asset = changer(projet, id, (x) => delete x.erreurRoblox);
      return { asset, texte: 'Pas publié sur Roblox : aucune clé Roblox Open Cloud dans les Réglages (l’utilisateur pourra cliquer « Publier » plus tard).' };
    }
    changer(projet, id, (x) => {
      x.roblox = { id: p.id, revision: n, date: maintenant(), ...(p.image ? { image: p.image } : {}), ...(p.note ? { note: p.note.slice(0, 300) } : {}) };
      delete x.erreurRoblox;
    });
    // Modération : lue tout de suite (souvent « en vérification »), puis suivie.
    const m = await lireModeration(projet, id).catch(() => undefined);
    if (m !== 'ok' && m !== 'refusee') suivreModeration(projet, id);
    const asset = avecEtatDesDemandes(lire(projet).find((x) => x.id === id) ?? a);
    const quoi = a.type === 'image' ? "l'image" : a.type === 'modele' ? 'le modèle' : 'le son';
    if (a.type === 'image')
      return {
        asset,
        texte:
          (p.image
            ? `Publié sur Roblox : image rbxassetid://${p.image} (à mettre dans ImageLabel.Image, ImageButton.Image, Decal.Texture, ParticleEmitter.Texture… ; l'id du Decal, ${p.id}, ne marche PAS dans une ImageLabel).`
            : `Publié sur Roblox comme Decal ${p.id}, mais l'id de l'image n'a pas été retrouvé (${p.note ?? 'raison inconnue'}). L'id du Decal ne marche PAS dans une ImageLabel : dans Studio, InsertService:LoadAsset(${p.id}) puis lis la Texture du Decal pour avoir l'id de l'image.`) +
          texteModeration(m, quoi),
      };
    return { asset, texte: `Publié sur Roblox : rbxassetid://${p.id}.${texteModeration(m, quoi)}` };
  } catch (e) {
    const m = (e as Error).message;
    const asset = changer(projet, id, (x) => (x.erreurRoblox = m.slice(0, 500)));
    return { asset, texte: `Validé, mais la publication sur Roblox a échoué : ${m} (l’utilisateur peut réessayer avec « Publier »).` };
  }
}

let envoyerEtape: (projet: string, id: string, texte: string) => void = () => {};
export const brancherEtapes = (f: typeof envoyerEtape) => (envoyerEtape = f);

export async function repondreAsset(projet: string, id: string, n: number, r: ReponseAsset): Promise<AssetProjet> {
  const a = lire(projet).find((x) => x.id === id);
  const rev = a?.revisions.find((x) => x.n === n);
  if (!a || !rev) throw new Error('Cet asset n’existe plus.');
  if (rev.etat !== 'a_valider') throw new Error('Cette révision n’attend plus de réponse.');

  if (r.decision === 'refaire') {
    const remarque = r.remarque.trim().slice(0, 1000);
    const asset = changer(projet, id, (x) => {
      const y = x.revisions.find((z) => z.n === n)!;
      y.etat = 'refuse';
      if (remarque) y.remarque = remarque;
    });
    fermerDemande(
      rev,
      `L'utilisateur demande de REFAIRE la révision ${n} de « ${a.nom} »${remarque ? ` : « ${remarque} »` : ' (sans remarque)'}.\n` +
        `Fais une nouvelle révision du même asset : relance l'outil de génération avec asset="${id}", ou modifie le fichier puis demander_validation(asset="${id}", fichier=…). Puis redemande la validation.`,
      remarque ? `Refaire : ${remarque}` : 'Refaire',
    );
    return asset;
  }

  changer(projet, id, (x) => {
    const y = x.revisions.find((z) => z.n === n)!;
    y.etat = 'valide';
    x.courante = n;
  });
  const p = await publierRevision(projet, id, n);
  const r2 = p.asset.roblox;
  fermerDemande(
    rev,
    `L'utilisateur a ACCEPTÉ la révision ${n} de « ${a.nom} ». ${p.texte}`,
    r2?.revision === n ? `Accepté · rbxassetid://${r2.image ?? r2.id}` : 'Accepté',
  );
  return p.asset;
}

/** Bouton « Publier » : révision courante validée → Roblox (nouvelle tentative, sans redemander l'accord). */
export async function publierAsset(projet: string, id: string): Promise<AssetProjet> {
  const a = lire(projet).find((x) => x.id === id);
  if (!a) throw new Error('Cet asset n’existe plus.');
  const rev = a.revisions.find((x) => x.n === a.courante);
  if (!rev || rev.etat !== 'valide') throw new Error('Aucune révision validée à publier : accepte d’abord une révision.');
  if (!rev.fichier) throw new Error('Fichier de la révision introuvable.');
  const p = await publierRevision(projet, id, rev.n);
  if (p.asset.erreurRoblox) throw new Error(p.asset.erreurRoblox);
  if (!p.asset.roblox || p.asset.roblox.revision !== rev.n) throw new Error(p.texte);
  return p.asset;
}

export function restaurerAsset(projet: string, id: string, n: number): AssetProjet {
  return changer(projet, id, (a) => {
    const r = a.revisions.find((x) => x.n === n);
    if (!r?.fichier || r.etat !== 'valide') throw new Error('Seule une révision validée peut redevenir la révision courante.');
    a.courante = n;
  });
}

export function supprimerAssetProjet(projet: string, id: string): void {
  const liste = lire(projet);
  const a = liste.find((x) => x.id === id);
  if (!a) return;
  for (const r of a.revisions) fermerDemande(r, `Demande annulée : l'utilisateur a supprimé l'asset « ${a.nom} ». Ne l'utilise pas.`, 'Supprimé');
  ecrire(
    projet,
    liste.filter((x) => x.id !== id),
  );
  fs.rmSync(dossierDe(projet, id), { recursive: true, force: true });
}

/** Projet fermé : ses demandes ouvertes sont annulées (les agents sont arrêtés de toute façon). */
export function oublierAssetsProjet(projet: string): void {
  for (const [d, at] of attentes) if (cle(at.projet) === cle(projet)) attentes.delete(d);
}
