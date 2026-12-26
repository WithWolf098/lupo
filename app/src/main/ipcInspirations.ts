// Routes IPC des Inspirations (exemples d'interfaces et de modèles 3D par genre de jeu).
import { app, dialog, ipcMain, nativeImage, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AssetProjet, CreationMonJeu, GenreJeu, InfoDocImage, Inspiration, OptionExemple, RevisionAsset, TypeInspiration } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { Inspirations, definirGenreProjet, genreDuProjet } from './inspirations';
import { listerAssetsProjet } from './assets';
import { envoyer, etat, imageEnDataUrl, projetOuvert } from './etat';
import { memeChemin } from './registre';
import { definirStyleProjet, optionsStyles, styleDuProjet } from './styles3d';
import { ressource } from './chemins';

let surveillant: fs.FSWatcher | undefined;

// Les images des Assets (icônes de Game Pass, boutons…) comptent comme des interfaces.
const TYPES_MES_JEUX: Partial<Record<AssetProjet['type'], TypeInspiration>> = { interface: 'interface', image: 'interface', modele: 'modele3d' };

/** Révision à reprendre : la validée en service, sinon la dernière qui a un fichier. */
function revisionDe(a: AssetProjet): RevisionAsset | undefined {
  const utilisables = a.revisions.filter((r) => r.fichier && r.etat !== 'echec' && r.etat !== 'en_cours');
  return utilisables.find((r) => r.n === a.courante) ?? utilisables.at(-1);
}

/** Création d'un de mes jeux avec ses chemins (miniature, fichiers réels), pour l'écran et pour les agents. */
interface Creation extends Omit<CreationMonJeu, 'vignette'> {
  miniature?: string;
  fichiers: string[];
}

function creations(): Creation[] {
  const deja = new Map<string, string>();
  for (const x of etat.inspirations.lire())
    if (x.source.sorte === 'monjeu' && x.source.chemin && x.source.asset) deja.set(`${x.source.chemin.toLowerCase()}|${x.source.asset}`, x.id);
  const liste: Creation[] = [];
  for (const p of etat.registre.lire()) {
    if (!fs.existsSync(p.chemin)) continue;
    let assets: AssetProjet[];
    try {
      assets = listerAssetsProjet(p.chemin);
    } catch {
      continue;
    }
    const genre = genreDuProjet(p.chemin);
    for (const a of assets) {
      const type = TYPES_MES_JEUX[a.type];
      const r = revisionDe(a);
      if (!type || !r) continue;
      const miniature = r.miniature ? path.join(p.chemin, r.miniature) : undefined;
      liste.push({
        projet: p.chemin,
        projetNom: p.nom,
        asset: a.id,
        nom: a.nom,
        type,
        miniature: miniature && fs.existsSync(miniature) ? miniature : undefined,
        fichiers: [r.original, r.fichier]
          .filter((f): f is string => !!f)
          .map((f) => path.join(p.chemin, f))
          .filter((f, i, l) => fs.existsSync(f) && l.indexOf(f) === i),
        genre,
        inspiration: deja.get(`${path.resolve(p.chemin).toLowerCase()}|${a.id}`),
      });
    }
  }
  return liste;
}

/** Exemples envoyés à la carte, au plus, par source (onglet Images, Assets, Inspirations). */
const MAX_PAR_SOURCE = 80;

/** Petite vignette pour la carte : les images des Assets sont en taille réelle, trop lourdes à envoyer par dizaines. */
function vignetteLegere(fichier: string): string | undefined {
  const img = nativeImage.createFromPath(fichier);
  if (img.isEmpty()) return imageEnDataUrl(fichier);
  const { width, height } = img.getSize();
  if (Math.max(width, height) <= 256) return img.toDataURL();
  return img.resize(width >= height ? { width: 256 } : { height: 256 }).toDataURL();
}

/** Interfaces et modèles 3D de tous les projets connus (les dossiers disparus sont ignorés). */
export function creationsMesJeux(): CreationMonJeu[] {
  return creations().map(({ miniature, fichiers: _f, ...c }) => ({ ...c, vignette: miniature ? vignetteLegere(miniature) : undefined }));
}

/** Un exemple tel que l'agent le reçoit : vignette pour la carte, chemins pour le regarder et le reprendre. */
export interface ExempleAgent extends OptionExemple {
  imageChemin?: string;
  fichiers: string[];
  tags: string[];
  /** Document à calques de l'onglet Images (id + projet où il est rangé). */
  document?: { id: string; projet: string };
}

const dossierDocsImages = (projet: string) => path.join(projet, '.logiciel', 'images');

/** Vignette d'un document de l'onglet Images écrite en fichier, pour que l'agent puisse la regarder (Read). */
function vignetteEnFichier(dataUrl: string | undefined, cle: string): string | undefined {
  const m = dataUrl ? /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl) : null;
  if (!m) return;
  const d = path.join(app.getPath('temp'), 'lupo-exemples');
  const f = path.join(d, `${cle.replace(/[^a-z0-9-]/gi, '_')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  if (!fs.existsSync(f)) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(f, Buffer.from(m[2], 'base64'));
  }
  return f;
}

/** Documents de l'onglet Images de tous les projets connus (exemples d'interface : icônes, boutons, cadres…). */
function docsImagesMesJeux(): ExempleAgent[] {
  const liste: { maj: string; ex: ExempleAgent }[] = [];
  for (const p of etat.registre.lire()) {
    const d = dossierDocsImages(p.chemin);
    if (!fs.existsSync(d)) continue;
    const genre = genreDuProjet(p.chemin);
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith('.info.json')) continue;
      let info: InfoDocImage;
      try {
        info = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as InfoDocImage;
      } catch {
        continue;
      }
      if (!info.id || !fs.existsSync(path.join(d, `${info.id}.json`))) continue;
      liste.push({
        maj: info.maj ?? '',
        ex: {
          id: `img:${p.chemin}|${info.id}`,
          source: 'images',
          nom: info.nom,
          genre,
          image: info.miniature,
          imageChemin: vignetteEnFichier(info.miniature, `${info.id}-${info.maj}`),
          monJeu: p.nom,
          tags: [],
          fichiers: [],
          document: { id: info.id, projet: p.chemin },
        },
      });
    }
  }
  // Les plus récents d'abord
  return liste.sort((a, b) => b.maj.localeCompare(a.maj)).map((x) => x.ex);
}

/** Document d'un autre jeu choisi comme exemple : copié dans ce projet (nouvel id) pour que retoucher_image le reprenne. */
export function importerDocExemple(projet: string, ex: ExempleAgent): ExempleAgent {
  if (!ex.document || memeChemin(ex.document.projet, projet)) return ex;
  const src = dossierDocsImages(ex.document.projet);
  const dest = dossierDocsImages(projet);
  const id = randomUUID().slice(0, 8);
  fs.mkdirSync(dest, { recursive: true });
  fs.copyFileSync(path.join(src, `${ex.document.id}.json`), path.join(dest, `${id}.json`));
  const info = JSON.parse(fs.readFileSync(path.join(src, `${ex.document.id}.info.json`), 'utf8')) as InfoDocImage;
  const { bibli: _b, robloxId: _r, ...reste } = info;
  fs.writeFileSync(path.join(dest, `${id}.info.json`), JSON.stringify({ ...reste, id, maj: new Date().toISOString() }, null, 2), 'utf8');
  return { ...ex, document: { id, projet } };
}

/**
 * Exemples pour l'outil chercher_exemples : Inspirations du type demandé (genre du jeu d'abord) + créations de mes jeux
 * pas encore rangées (genre de leur jeu) + onglet Images. `texte` met en premier ceux dont le nom, les étiquettes ou la
 * note contiennent ces mots, sans cacher les autres : l'utilisateur fouille lui-même avec les onglets de la carte.
 */
export function exemplesPourAgent(projet: string, type: TypeInspiration, texte?: string): { genre: GenreJeu | null; duGenre: ExempleAgent[]; autres: ExempleAgent[] } {
  const genre = genreDuProjet(projet);
  const r = etat.inspirations.chercher({ genre, type });
  const depuisInspi = (x: Inspiration): ExempleAgent => {
    const abs = etat.inspirations.absolu(x.image);
    return {
      id: x.id,
      source: 'inspirations',
      nom: x.nom,
      genre: x.genre,
      image: imageEnDataUrl(abs),
      imageChemin: abs,
      monJeu: x.source.sorte === 'monjeu' ? x.source.projet : undefined,
      note: x.note,
      tags: x.tags,
      fichiers: (x.fichiers ?? []).map((f) => etat.inspirations.absolu(f)),
    };
  };
  const mots = sansAccents(texte ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const jeux: ExempleAgent[] = creations()
    .filter((c) => c.type === type && !c.inspiration)
    .map((c) => ({
      id: `jeu:${c.projet}|${c.asset}`,
      source: 'assets',
      nom: c.nom,
      genre: c.genre,
      imageChemin: c.miniature,
      monJeu: c.projetNom,
      tags: [],
      fichiers: c.fichiers,
    }));
  // Onglet Images : ceux de ce jeu d'abord (même style), puis ceux des autres jeux rangés par genre.
  const docs = type === 'interface' ? docsImagesMesJeux() : [];
  const duJeu = docs.filter((x) => x.document && memeChemin(x.document.projet, projet));
  const ailleurs = docs.filter((x) => !duJeu.includes(x));
  const correspond = (x: ExempleAgent) => {
    const meule = sansAccents([x.nom, x.monJeu ?? '', x.note ?? '', ...x.tags].join(' ')).toLowerCase();
    return mots.every((m) => meule.includes(m));
  };
  const trier = (l: ExempleAgent[]) => (mots.length ? [...l.filter(correspond), ...l.filter((x) => !correspond(x))] : l);
  // Limite par source : beaucoup d'images ne doivent pas faire disparaître les Assets ou les Inspirations.
  const compte = { images: 0, assets: 0, inspirations: 0 };
  const garder = (l: ExempleAgent[]) =>
    trier(l)
      .filter((x) => ++compte[x.source] <= MAX_PAR_SOURCE)
      .map((x) => (x.source === 'assets' && x.imageChemin ? { ...x, image: vignetteLegere(x.imageChemin) } : x));
  const duGenre = garder([...duJeu, ...r.duGenre.map(depuisInspi), ...jeux.filter((j) => genre && j.genre === genre), ...ailleurs.filter((d) => genre && d.genre === genre)]);
  const autres = garder([...r.autres.map(depuisInspi), ...jeux.filter((j) => !genre || j.genre !== genre), ...ailleurs.filter((d) => !genre || d.genre !== genre)]);
  return { genre, duGenre, autres };
}

/** Range une création d'un de mes jeux dans les Inspirations : vignette = capture, fichiers réels copiés. */
export function ajouterCreationMonJeu(projet: string, assetId: string, genre: GenreJeu): Inspiration {
  const p = etat.registre.lire().find((x) => memeChemin(x.chemin, projet));
  if (!p) throw new Error('Ce projet n’est plus dans la liste.');
  const a = listerAssetsProjet(p.chemin).find((x) => x.id === assetId);
  const type = a && TYPES_MES_JEUX[a.type];
  const r = a && revisionDe(a);
  if (!a || !type || !r) throw new Error('Cet asset n’existe plus.');
  if (!r.miniature || !fs.existsSync(path.join(p.chemin, r.miniature)))
    throw new Error('Pas encore d’image pour cet asset : ouvre-le une fois dans l’onglet Assets du projet.');
  const fichiers = [r.original, r.fichier]
    .filter((f): f is string => !!f)
    .map((f) => path.join(p.chemin, f))
    .filter((f, i, l) => fs.existsSync(f) && l.indexOf(f) === i);
  return etat.inspirations.ajouter({
    nom: a.nom,
    type,
    genre,
    image: path.join(p.chemin, r.miniature),
    tags: [],
    monJeu: { projet: p.chemin, fichiers, asset: a.id, nomProjet: p.nom },
  });
}

/** Image collée (data URL) → fichier temporaire. */
function imageCollee(donnees: string): string {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(donnees);
  if (!m) throw new Error('Image collée illisible (png, jpg ou webp seulement).');
  const f = path.join(app.getPath('temp'), `lupo-inspiration-${Date.now()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  fs.writeFileSync(f, Buffer.from(m[2], 'base64'));
  return f;
}

/** (Re)charge le dossier Inspirations du stockage (appelé par `chargerStockage`). */
export function chargerInspirations(racine: string): void {
  etat.inspirations = new Inspirations(racine);
  etat.inspirations.assurer();
  surveillant?.close();
  let delai: NodeJS.Timeout | undefined;
  surveillant = fs.watch(etat.inspirations.dossier, { recursive: true }, (_e, nom) => {
    if (String(nom ?? '').endsWith('.tmp')) return;
    clearTimeout(delai);
    delai = setTimeout(() => envoyer('inspi:change'), 150);
  });
}

export function brancherIpcInspirations(): void {
  const h = ipcMain.handle.bind(ipcMain);
  h('inspi:liste', () => etat.inspirations.lire());
  h(
    'inspi:ajouter',
    async (
      _e,
      o: { nom: string; type: TypeInspiration; genre: GenreJeu; image?: string; donnees?: string; tags?: string[]; note?: string },
    ): Promise<Inspiration | null> => {
      if (o.donnees) {
        const tmp = imageCollee(o.donnees);
        try {
          return etat.inspirations.ajouter({ ...o, image: tmp });
        } finally {
          fs.rmSync(tmp, { force: true });
        }
      }
      let image = o.image;
      if (!image) {
        const r = await dialog.showOpenDialog(etat.fenetre!, {
          title: 'Choisir une capture',
          properties: ['openFile'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        });
        if (r.canceled || !r.filePaths[0]) return null;
        image = r.filePaths[0];
      }
      return etat.inspirations.ajouter({ ...o, image });
    },
  );
  h('inspi:mesJeux', () => creationsMesJeux());
  h('inspi:ajouterMonJeu', (_e, projet: string, asset: string, genre: GenreJeu) => ajouterCreationMonJeu(projet, asset, genre));
  h('inspi:modifier',(_e, id: string, patch) => etat.inspirations.modifier(id, patch));
  h('inspi:supprimer', async (_e, id: string) => {
    const a = etat.inspirations.lire().find((x) => x.id === id);
    if (!a) return false;
    if (!process.env.LOGICIEL_CAPTURE) {
      const c = await dialog.showMessageBox(etat.fenetre!, {
        type: 'warning',
        message: `Supprimer « ${a.nom} » des Inspirations ?`,
        buttons: ['Supprimer', 'Annuler'],
        cancelId: 1,
        defaultId: 1,
      });
      if (c.response !== 0) return false;
    }
    etat.inspirations.supprimer(id);
    return true;
  });
  h('inspi:afficher', (_e, id: string) => {
    const a = etat.inspirations.lire().find((x) => x.id === id);
    if (a) shell.showItemInFolder(etat.inspirations.absolu(a.image));
  });
  h('inspi:genreProjet', (_e, chemin: string) => genreDuProjet(projetOuvert(chemin)));
  h('inspi:definirGenre', (_e, chemin: string, genre: GenreJeu) => definirGenreProjet(projetOuvert(chemin), genre));
  h('style3d:projet', (_e, chemin: string) => styleDuProjet(projetOuvert(chemin)));
  h('style3d:definir', (_e, chemin: string, style: string) => definirStyleProjet(projetOuvert(chemin), style));
  h('style3d:options', () => optionsStyles(ressource('styles3d')));
}
