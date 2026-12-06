// Inspirations : exemples d'interfaces et de modèles 3D rangés par genre de jeu (sans Electron : testable avec Node seul).
// Dossier `Inspirations/` à côté de `Bibliotheque/` : un sous-dossier par genre, un index `inspirations.json`.
// Une capture sert de référence (l'agent la refait) ; un exemple « mon jeu » garde en plus les vrais fichiers.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { lireJson, ecrireJson } from './fichiersJson';
import { sansAccents } from '../shared/texte';
import { GENRES_JEU, type GenreJeu, type Inspiration, type TypeInspiration } from '../shared/api';

export const TYPES_INSPIRATION: TypeInspiration[] = ['interface', 'modele3d', 'autre'];

const EXTENSIONS_IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export interface OptionsInspiration {
  nom: string;
  type: TypeInspiration;
  genre: GenreJeu;
  /** Capture (chemin absolu) : copiée dans le dossier du genre. */
  image: string;
  tags?: string[];
  note?: string;
  /** Exemple venu d'un de mes jeux : projet + fichiers réels (chemins absolus dans le projet) copiés avec l'exemple. */
  monJeu?: { projet: string; fichiers: string[]; asset?: string; nomProjet?: string };
}

/** Résultat d'une recherche pour l'agent : le genre du jeu d'abord, puis le reste. */
export interface ResultatRecherche {
  genre: GenreJeu | null;
  duGenre: Inspiration[];
  autres: Inspiration[];
  parGenre: Record<string, number>;
}

function genreValide(g: string): g is GenreJeu {
  return (GENRES_JEU as readonly string[]).includes(g);
}

/** Nom de dossier sûr pour un genre (les genres sont une liste fixe, mais on ne fait jamais confiance à une entrée). */
function dossierGenre(g: string): GenreJeu {
  return genreValide(g) ? g : 'Autre';
}

export class Inspirations {
  readonly dossier: string;
  readonly indexPath: string;

  constructor(racine: string) {
    this.dossier = path.join(racine, 'Inspirations');
    this.indexPath = path.join(this.dossier, 'inspirations.json');
  }

  assurer(): void {
    for (const g of GENRES_JEU) fs.mkdirSync(path.join(this.dossier, g), { recursive: true });
    if (!fs.existsSync(this.indexPath)) this.ecrire([]);
  }

  lire(): Inspiration[] {
    if (!fs.existsSync(this.indexPath)) return [];
    // Une erreur de lecture est remontée : on ne réécrit jamais un index illisible (ça effacerait tout).
    return JSON.parse(fs.readFileSync(this.indexPath, 'utf8').replace(/^\u{FEFF}/u, '')).items as Inspiration[];
  }

  private ecrire(items: Inspiration[]): void {
    fs.mkdirSync(this.dossier, { recursive: true });
    const tmp = this.indexPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2), 'utf8');
    fs.renameSync(tmp, this.indexPath);
  }

  absolu(relatif: string): string {
    const abs = path.resolve(this.dossier, relatif);
    if (abs !== this.dossier && !abs.startsWith(this.dossier + path.sep)) throw new Error('Chemin hors du dossier Inspirations.');
    return abs;
  }

  ajouter(o: OptionsInspiration): Inspiration {
    if (!EXTENSIONS_IMAGE.has(path.extname(o.image).toLowerCase())) throw new Error('La capture doit être une image (png, jpg, webp).');
    if (!fs.existsSync(o.image)) throw new Error(`Capture introuvable : ${o.image}`);
    const nom = o.nom.trim();
    if (!nom) throw new Error('Il faut un nom.');
    if (!TYPES_INSPIRATION.includes(o.type)) throw new Error(`Type inconnu : ${o.type}`);

    const id = randomUUID().slice(0, 8);
    const genre = dossierGenre(o.genre);
    const imageRel = path.join(genre, id + path.extname(o.image).toLowerCase());
    fs.copyFileSync(o.image, this.absolu(imageRel));

    let fichiers: Inspiration['fichiers'];
    if (o.monJeu?.fichiers.length) {
      const racineProjet = path.resolve(o.monJeu.projet);
      const dossierFichiers = path.join(genre, id + '_fichiers');
      fichiers = [];
      for (const f of o.monJeu.fichiers) {
        const abs = path.resolve(f);
        const rel = path.relative(racineProjet, abs);
        if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Fichier hors du projet : ${f}`);
        if (!fs.existsSync(abs)) throw new Error(`Fichier introuvable : ${f}`);
        const cible = this.absolu(path.join(dossierFichiers, rel));
        fs.mkdirSync(path.dirname(cible), { recursive: true });
        fs.copyFileSync(abs, cible);
        fichiers.push(path.join(dossierFichiers, rel).replace(/\\/g, '/'));
      }
    }

    const item: Inspiration = {
      id,
      nom,
      type: o.type,
      genre,
      tags: (o.tags ?? []).map((t) => t.trim()).filter(Boolean),
      note: o.note?.trim() || undefined,
      image: imageRel.replace(/\\/g, '/'),
      source: o.monJeu
        ? { sorte: 'monjeu', projet: o.monJeu.nomProjet ?? path.basename(o.monJeu.projet), chemin: path.resolve(o.monJeu.projet), asset: o.monJeu.asset }
        : { sorte: 'capture' },
      fichiers,
      creeLe: new Date().toISOString(),
    };
    const items = this.lire();
    items.unshift(item);
    this.ecrire(items);
    return item;
  }

  /** Nom, étiquettes, note, genre (le fichier suit le genre : image + dossier des fichiers déplacés). */
  modifier(id: string, patch: Partial<Pick<Inspiration, 'nom' | 'tags' | 'note' | 'genre' | 'type'>>): Inspiration {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) throw new Error(`Inspiration introuvable : ${id}`);
    if (patch.nom !== undefined) {
      if (!patch.nom.trim()) throw new Error('Il faut un nom.');
      a.nom = patch.nom.trim();
    }
    if (patch.tags) a.tags = patch.tags.map((t) => t.trim()).filter(Boolean);
    if (patch.note !== undefined) a.note = patch.note.trim() || undefined;
    if (patch.type && TYPES_INSPIRATION.includes(patch.type)) a.type = patch.type;
    if (patch.genre && patch.genre !== a.genre) {
      const vers = dossierGenre(patch.genre);
      const ancien = a.genre;
      const bouge = (rel: string) => rel.replace(new RegExp(`^${ancien}/`), `${vers}/`);
      const nouvelleImage = bouge(a.image);
      fs.renameSync(this.absolu(a.image), this.absolu(nouvelleImage));
      if (a.fichiers?.length) {
        const ancienDossier = this.absolu(`${ancien}/${a.id}_fichiers`);
        if (fs.existsSync(ancienDossier)) fs.renameSync(ancienDossier, this.absolu(`${vers}/${a.id}_fichiers`));
        a.fichiers = a.fichiers.map(bouge);
      }
      a.image = nouvelleImage;
      a.genre = vers;
    }
    this.ecrire(items);
    return a;
  }

  supprimer(id: string): void {
    const items = this.lire();
    const a = items.find((x) => x.id === id);
    if (!a) return;
    fs.rmSync(this.absolu(a.image), { force: true });
    if (a.fichiers?.length) fs.rmSync(this.absolu(`${a.genre}/${a.id}_fichiers`), { recursive: true, force: true });
    this.ecrire(items.filter((x) => x.id !== id));
  }

  /**
   * Recherche pour l'agent : les exemples du genre du jeu d'abord (`duGenre`), puis les autres (`autres`).
   * `type` et `texte` (mots du nom / des étiquettes / de la note, sans accents) filtrent les deux listes.
   */
  chercher(o: { genre?: string | null; type?: TypeInspiration; texte?: string }): ResultatRecherche {
    const genre = o.genre && genreValide(o.genre) ? o.genre : null;
    const mots = sansAccents(o.texte ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const tous = this.lire().filter((x) => !o.type || x.type === o.type);
    const parGenre: Record<string, number> = {};
    for (const x of tous) parGenre[x.genre] = (parGenre[x.genre] ?? 0) + 1;
    const garde = (x: Inspiration) => {
      if (!mots.length) return true;
      const meule = sansAccents([x.nom, x.note ?? '', ...x.tags].join(' ')).toLowerCase();
      return mots.every((m) => meule.includes(m));
    };
    const filtres = tous.filter(garde);
    return {
      genre,
      duGenre: genre ? filtres.filter((x) => x.genre === genre) : [],
      autres: filtres.filter((x) => x.genre !== genre),
      parGenre,
    };
  }
}

// ---------- Genre du jeu (un par projet : <projet>/.logiciel/genre.json) ----------

const fichierGenre = (projet: string) => path.join(projet, '.logiciel', 'genre.json');

/** Genre noté pour le projet, ou null s'il n'a pas encore été déduit. */
export function genreDuProjet(projet: string): GenreJeu | null {
  const g = lireJson<{ genre?: string }>(fichierGenre(projet), {}).genre;
  return g && genreValide(g) ? g : null;
}

export function definirGenreProjet(projet: string, genre: string): GenreJeu {
  if (!genreValide(genre)) throw new Error(`Genre inconnu : ${genre}. Genres possibles : ${GENRES_JEU.join(', ')}.`);
  ecrireJson(fichierGenre(projet), { genre });
  return genre;
}

/** Texte pour l'agent : ce que `chercher_exemples` renvoie. */
export function texteRecherche(r: ResultatRecherche, absolu: (rel: string) => string): string {
  const ligne = (x: Inspiration) =>
    `- ${x.id} · « ${x.nom} » · ${x.type === 'interface' ? 'interface' : x.type === 'modele3d' ? 'modèle 3D' : 'autre'} · ${x.genre}` +
    `${x.tags.length ? ` · ${x.tags.join(', ')}` : ''}${x.source.sorte === 'monjeu' ? ` · mon jeu (${x.source.projet}, fichiers réels gardés)` : ' · capture'}` +
    `${x.note ? ` · ${x.note}` : ''}\n  image : ${absolu(x.image)}`;
  const sections: string[] = [];
  if (r.genre) sections.push(`Genre du jeu : ${r.genre}. Exemples de ce genre (${r.duGenre.length}) :\n${r.duGenre.length ? r.duGenre.map(ligne).join('\n') : '(aucun)'}`);
  else sections.push("Genre du jeu : pas encore défini (déduis-le de l'idée de l'utilisateur et note-le avec definir_genre).");
  const autresParGenre = Object.entries(r.parGenre)
    .filter(([g]) => g !== r.genre)
    .map(([g, n]) => `${g} ${n}`)
    .join(', ');
  sections.push(`Autres genres : ${r.autres.length} exemple(s)${autresParGenre ? ` (${autresParGenre})` : ''}.${r.autres.length ? `\n${r.autres.map(ligne).join('\n')}` : ''}`);
  return sections.join('\n\n');
}
