import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ecrireJson } from './fichiersJson';

// Même format que outils/bibli.mjs (l'outil que Claude utilise en ligne de commande).
export type TypeAsset = 'modele' | 'image' | 'son' | 'musique' | 'script' | 'autre';

export const DOSSIERS: Record<TypeAsset, string> = {
  modele: 'Modeles',
  image: 'Images',
  son: 'Sons',
  musique: 'Musiques',
  script: 'Scripts',
  autre: 'Autres',
};

const EXTENSIONS: Record<string, TypeAsset> = {
  '.fbx': 'modele',
  '.obj': 'modele',
  '.glb': 'modele',
  '.gltf': 'modele',
  '.blend': 'modele',
  '.rbxm': 'modele',
  '.rbxmx': 'modele',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.tga': 'image',
  '.bmp': 'image',
  '.mp3': 'son',
  '.ogg': 'son',
  '.wav': 'son',
  '.flac': 'son',
  '.luau': 'script',
  '.lua': 'script',
};

export interface Asset {
  id: string;
  nom: string;
  type: TypeAsset;
  fichier: string; // relatif au dossier Bibliotheque
  miniature?: string; // relatif au dossier Bibliotheque
  tags: string[];
  source?: string;
  robloxId?: string;
  creeLe: string;
  utiliseDans: string[];
}

export interface OptionsAjout {
  nom?: string;
  type?: TypeAsset;
  tags?: string[];
  source?: string;
  miniature?: string;
  robloxId?: string;
}

export function typeDepuisExtension(fichier: string): TypeAsset {
  return EXTENSIONS[path.extname(fichier).toLowerCase()] ?? 'autre';
}

function cheminLibre(dossier: string, nomFichier: string): string {
  const ext = path.extname(nomFichier);
  const base = path.basename(nomFichier, ext);
  let cible = path.join(dossier, nomFichier);
  for (let i = 2; fs.existsSync(cible); i++) cible = path.join(dossier, `${base}-${i}${ext}`);
  return cible;
}

export class Bibliotheque {
  readonly dossier: string;
  readonly indexPath: string;

  constructor(racine: string) {
    this.dossier = path.join(racine, 'Bibliotheque');
    this.indexPath = path.join(this.dossier, 'bibliotheque.json');
  }

  assurer(): void {
    for (const d of [...Object.values(DOSSIERS), 'Miniatures']) fs.mkdirSync(path.join(this.dossier, d), { recursive: true });
    if (!fs.existsSync(this.indexPath)) this.ecrire([]);
  }

  lire(): Asset[] {
    if (!fs.existsSync(this.indexPath)) return [];
    // Une erreur de lecture est remontée : on ne réécrit jamais un index illisible (ça effacerait tout).
    return JSON.parse(fs.readFileSync(this.indexPath, 'utf8')).items as Asset[];
  }

  private ecrire(items: Asset[]): void {
    const tmp = this.indexPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2), 'utf8');
    fs.renameSync(tmp, this.indexPath);
  }

  /** Inscrit dans l'index les fichiers posés à la main dans les dossiers de la bibliothèque. Renvoie le nombre ajouté. */
  synchroniser(): number {
    const items = this.lire();
    const cle = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    const connus = new Set(items.map((a) => cle(a.fichier)));
    const nouveaux: Asset[] = [];
    for (const [type, dossier] of Object.entries(DOSSIERS) as [TypeAsset, string][]) {
      const abs = path.join(this.dossier, dossier);
      if (!fs.existsSync(abs)) continue;
      for (const f of fs.readdirSync(abs, { withFileTypes: true })) {
        if (!f.isFile() || f.name.startsWith('.')) continue;
        const rel = path.join(dossier, f.name);
        if (connus.has(cle(rel))) continue;
        // Le dossier donne le type (Images/ → image), sauf Autres/ où l'extension décide.
        const t: TypeAsset = type === 'autre' ? typeDepuisExtension(f.name) : type;
        nouveaux.push({
          id: randomUUID().slice(0, 8),
          nom: path.basename(f.name, path.extname(f.name)),
          type: t,
          fichier: rel,
          tags: [],
          source: 'dossier',
          creeLe: fs.statSync(path.join(abs, f.name)).mtime.toISOString(),
          utiliseDans: [],
        });
      }
    }
    if (nouveaux.length) this.ecrire([...nouveaux, ...items]);
    return nouveaux.length;
  }

  absolu(relatif: string): string {
    return path.join(this.dossier, relatif);
  }

  ajouter(source: string, opts: OptionsAjout = {}): Asset {
    const type = opts.type ?? typeDepuisExtension(source);
    const cible = cheminLibre(path.join(this.dossier, DOSSIERS[type]), path.basename(source));
    fs.copyFileSync(source, cible);

    const id = randomUUID().slice(0, 8);
    // Miniature : celle donnée, sinon une image du même nom posée à côté du modèle (rendu Blender).
    let miniature: string | undefined;
    const voisine = ['.png', '.jpg', '.webp']
      .map((e) => path.join(path.dirname(source), path.basename(source, path.extname(source)) + e))
      .find((p) => p !== source && fs.existsSync(p));
    const srcMini = opts.miniature ?? (type !== 'image' ? voisine : undefined);
    if (srcMini && fs.existsSync(srcMini)) {
      const dest = path.join(this.dossier, 'Miniatures', id + path.extname(srcMini));
      fs.copyFileSync(srcMini, dest);
      miniature = path.relative(this.dossier, dest);
    }

    const asset: Asset = {
      id,
      nom: opts.nom?.trim() || path.basename(source, path.extname(source)),
      type,
      fichier: path.relative(this.dossier, cible),
      miniature,
      tags: (opts.tags ?? []).map((t) => t.trim()).filter(Boolean),
      source: opts.source,
      robloxId: opts.robloxId,
      creeLe: new Date().toISOString(),
      utiliseDans: [],
    };
    const items = this.lire();
    items.unshift(asset);
    this.ecrire(items);
    return asset;
  }

  modifier(id: string, patch: Partial<Pick<Asset, 'nom' | 'tags' | 'robloxId'>>): void {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) throw new Error(`Asset introuvable : ${id}`);
    Object.assign(a, patch);
    this.ecrire(items);
  }

  /** Remplace le fichier d'un asset (même chemin) : nouvelle version faite par l'éditeur d'images. */
  remplacerFichier(id: string, source: string, patch: Partial<Pick<Asset, 'nom' | 'tags' | 'source'>> = {}): Asset {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) throw new Error(`Asset introuvable : ${id}`);
    fs.copyFileSync(source, this.absolu(a.fichier));
    Object.assign(a, patch);
    this.ecrire(items);
    return a;
  }

  /** Copie une image comme miniature de l'asset (rendu Blender par exemple). */
  poserMiniature(id: string, image: string): void {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) return;
    const dest = path.join(this.dossier, 'Miniatures', id + path.extname(image));
    fs.copyFileSync(image, dest);
    a.miniature = path.relative(this.dossier, dest);
    this.ecrire(items);
  }

  supprimer(id: string): void {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) return;
    for (const rel of [a.fichier, a.miniature]) {
      if (rel && fs.existsSync(this.absolu(rel))) fs.unlinkSync(this.absolu(rel));
    }
    this.ecrire(items.filter((x) => x.id !== id));
  }

  /**
   * Un fichier du projet vient d'être publié sur Roblox (onglet Assets, « Accepter ») : s'il a été copié depuis la
   * bibliothèque (assets/assets.json) et n'a pas changé depuis, l'id Roblox est noté dans la bibliothèque et le manifeste.
   * `original` = chemin relatif au projet du fichier de travail ; `publie` = fichier réellement envoyé.
   * Renvoie le nom de l'asset de la bibliothèque mis à jour, ou null.
   */
  noterIdRoblox(projet: string, original: string, publie: string, robloxId: string): string | null {
    const manifestePath = path.join(projet, 'assets', 'assets.json');
    if (!fs.existsSync(manifestePath)) return null;
    const norme = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    const manifeste = JSON.parse(fs.readFileSync(manifestePath, 'utf8')) as { items: { id: string; fichier: string; robloxId?: string }[] };
    const m = manifeste.items?.find((x) => norme(x.fichier) === norme(original));
    if (!m) return null;
    const items = this.lire();
    const a = items.find((x) => x.id === m.id);
    if (!a || !fs.existsSync(this.absolu(a.fichier)) || !fs.existsSync(publie)) return null;
    // Fichier modifié par l'agent depuis la copie : ce n'est plus l'asset de la bibliothèque.
    if (!fs.readFileSync(this.absolu(a.fichier)).equals(fs.readFileSync(publie))) return null;
    a.robloxId = robloxId;
    this.ecrire(items);
    m.robloxId = robloxId;
    ecrireJson(manifestePath, manifeste);
    return a.nom;
  }

  /** Copie l'asset dans <projet>/assets/<Type>/ et l'inscrit dans assets/assets.json. */
  copierVersProjet(id: string, projet: string): string {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) throw new Error(`Asset introuvable : ${id}`);

    const dossier = path.join(projet, 'assets', DOSSIERS[a.type]);
    fs.mkdirSync(dossier, { recursive: true });
    const cible = path.join(dossier, path.basename(a.fichier));
    fs.copyFileSync(this.absolu(a.fichier), cible);

    const manifestePath = path.join(projet, 'assets', 'assets.json');
    const manifeste = fs.existsSync(manifestePath) ? JSON.parse(fs.readFileSync(manifestePath, 'utf8')) : { items: [] };
    manifeste.items = (manifeste.items as { id: string }[]).filter((x) => x.id !== a.id);
    manifeste.items.push({
      id: a.id,
      nom: a.nom,
      type: a.type,
      fichier: path.relative(projet, cible).replace(/\\/g, '/'),
      robloxId: a.robloxId,
    });
    ecrireJson(manifestePath, manifeste);

    if (!a.utiliseDans.some((p) => path.resolve(p).toLowerCase() === path.resolve(projet).toLowerCase())) {
      a.utiliseDans.push(projet);
      this.ecrire(items);
    }
    return cible;
  }
}
