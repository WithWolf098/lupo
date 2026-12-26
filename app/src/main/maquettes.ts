// Maquettes : avant de créer une interface ou un modèle 3D, une IA d'images (ChatGPT d'abord) dessine ce que
// l'utilisateur décrit (écran complet, ou planche de 4 vues). L'agent s'en sert de modèle ; l'image ne va jamais dans le jeu.
// Rangées dans `.logiciel/maquettes/<id>.png` + `<id>.json` (description et corrections).
import { ipcMain, nativeImage } from 'electron';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { DemandeMaquette, GenreJeu, Maquette, TypeInspiration } from '../shared/api';
import { clesGenerationReglages } from './creerAsset';
import { envoyer, etat, projetOuvert } from './etat';
import { type ClesGeneration, NOMS_SERVICES_IMAGE, genererImage, serviceImageParDefaut } from './generateurs';
import { styleValide } from './styles3d';

interface FicheMaquette {
  type: TypeInspiration;
  description: string;
  corrections: string[];
}

const dossier = (projet: string) => path.join(projet, '.logiciel', 'maquettes');

/** Chemin de l'image d'une maquette (undefined si l'id est invalide ou l'image disparue). */
export function cheminMaquette(projet: string, id: string): string | undefined {
  if (!/^[0-9a-f]{8}$/.test(id)) return undefined;
  const f = path.join(dossier(projet), `${id}.png`);
  return fs.existsSync(f) ? f : undefined;
}

function lireFiche(projet: string, id: string): FicheMaquette | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(dossier(projet), `${id}.json`), 'utf8')) as FicheMaquette;
  } catch {
    return undefined;
  }
}

/** Service qui dessinera les maquettes (nom affiché), ou null si aucune IA d'images n'est active. */
export function serviceMaquette(cles: ClesGeneration = clesGenerationReglages()): string | null {
  if (!cles.chatgpt && !cles.openai && !cles.gemini) return null;
  return NOMS_SERVICES_IMAGE[serviceImageParDefaut(cles, {})];
}

/** Aperçu léger pour la carte du chat (l'original reste sur le disque). */
function apercu(png: Buffer): string {
  const im = nativeImage.createFromBuffer(png);
  const { width } = im.getSize();
  return `data:image/jpeg;base64,${(width > 1200 ? im.resize({ width: 1200, quality: 'best' }) : im).toJPEG(88).toString('base64')}`;
}

/** Dessine une maquette, ou corrige celle de `depuis` avec `correction`. */
export async function creerMaquette(projet: string, d: DemandeMaquette, signal?: AbortSignal, progression?: (t: string) => void): Promise<Maquette> {
  const cles = clesGenerationReglages();
  if (!serviceMaquette(cles)) throw new Error('Aucune IA d’images active : active ChatGPT, OpenAI ou Gemini dans Réglages → Services.');
  const type: TypeInspiration = d.type === 'modele3d' ? 'modele3d' : 'interface';
  const correction = String(d.correction ?? '').trim().slice(0, 2000);
  const source = correction && d.depuis ? cheminMaquette(projet, d.depuis) : undefined;
  if (correction && !source) throw new Error('La maquette à corriger est introuvable : refais-en une.');
  const ancienne = source ? lireFiche(projet, d.depuis!) : undefined;
  const description = (ancienne?.description ?? String(d.description ?? '')).trim().slice(0, 4000);
  if (!description) throw new Error('Décris ce que tu veux voir.');
  const corrections = [...(ancienne?.corrections ?? []), ...(correction ? [correction] : [])];
  // OpenAI par clé ne part pas d'une image : la maquette est redessinée avec toutes les corrections.
  const service = serviceImageParDefaut(cles, {});
  const depuisImage = !!source && service !== 'openai';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupo-maquette-'));
  try {
    const r = await genererImage(
      cles,
      {
        projet: tmp,
        nom: 'maquette',
        description: depuisImage ? correction : [description, ...corrections].join('\n'),
        format: type === 'interface' ? 'miniature' : 'paysage',
        transparent: false,
        nombre: 1,
        service,
        reference: depuisImage ? source : undefined,
        prompt: { projet, usage: type === 'interface' ? 'maquette' : 'planche', forme: styleValide(d.style) ? d.style : undefined },
      },
      signal,
      progression,
    );
    if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    const png = fs.readFileSync(r.fichiers[0]);
    const id = randomUUID().slice(0, 8);
    fs.mkdirSync(dossier(projet), { recursive: true });
    fs.writeFileSync(path.join(dossier(projet), `${id}.png`), png);
    fs.writeFileSync(path.join(dossier(projet), `${id}.json`), JSON.stringify({ type, description, corrections } satisfies FicheMaquette, null, 2), 'utf8');
    return { id, image: apercu(png) };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Ce que l'agent reçoit quand l'utilisateur a choisi « Utiliser cette maquette » (outil chercher_exemples). */
export function texteMaquette(projet: string, type: TypeInspiration, objet: string, id: string): string {
  const f = cheminMaquette(projet, id);
  if (!f) return `La maquette est introuvable : crée « ${objet} » de zéro.`;
  const fiche = lireFiche(projet, id);
  const l = [`L'utilisateur a fait dessiner une MAQUETTE de « ${objet} » par une IA d'images et l'a validée. Image : ${f} — REGARDE-LA (outil Read) avant de commencer.`];
  if (fiche) l.push(`Sa description : ${[fiche.description, ...fiche.corrections.map((c) => `Correction : ${c}`)].join('\n')}`);
  l.push("La maquette montre le résultat voulu (formes, proportions, disposition, couleurs) : reste le plus fidèle possible. Elle sert SEULEMENT de modèle : ne la mets jamais dans le jeu, ni entière ni découpée. Si elle contredit la description de l'utilisateur, la description gagne.");
  if (type === 'interface')
    l.push(
      "1. Redessine-la dans l'onglet Images avec retoucher_image (skill lupo:images-interface) : un calque nommé par élément, cadres / boutons / textes en natif. Les textes de la maquette peuvent être mal écrits ou inventés : mets les vrais textes et prix du jeu.",
      "2. Icônes et décors détaillés (coffre, personnage, pioche…) : ne les imite pas avec des formes. Reprends d'abord ceux qui existent (projet, bibliothèque) ; sinon generer_image, une image par icône, transparent=true, brut=true, reference=<image de la maquette> (sauf avec le service openai, qui ne prend pas d'image de départ : décris l'icône et son style), description en anglais du genre « From the attached UI mockup, draw only the chest icon, same style and colors, single isolated subject, centered, transparent background, no text ». Pose chaque icône dans son calque. Si deux icônes sont pareilles, une seule image.",
      '3. image_vers_ecran, puis voir_ecran : compare côte à côte avec la maquette (disposition, tailles, couleurs, contrastes) et corrige le document, 3 passages au plus. Dis à l’utilisateur ce qui reste différent.',
    );
  else
    l.push(
      "1. La planche montre le MÊME objet sous 4 vues (face, côté, dos, trois quarts). Si elles se contredisent, la vue de FACE gagne, puis le côté. Note les proportions (largeur / hauteur / profondeur) et les couleurs avant le premier script.",
      '2. Modélise dans Blender (skill lupo:modelisation-blender : brief, budget de triangles) : grandes formes d’abord, détails ensuite. Ne donne pas la planche à generer_modele (il ferait 4 objets) et ne t’en sers pas de texture.',
      '3. Fais des rendus sous les mêmes angles, compare-les à la planche et corrige, 3 passages au plus. Dis à l’utilisateur ce qui reste différent.',
    );
  return l.join('\n');
}

/** Générations en cours, par carte (la demande de l'agent). */
const enCours = new Map<string, AbortController>();

export function brancherIpcMaquettes(): void {
  ipcMain.handle('maquette:creer', async (_e, chemin: string, demande: string, d: DemandeMaquette) => {
    const projet = projetOuvert(chemin);
    enCours.get(demande)?.abort();
    const arret = new AbortController();
    enCours.set(demande, arret);
    try {
      return await creerMaquette(projet, d, arret.signal, (t) => envoyer('maquette:etape', demande, t));
    } finally {
      if (enCours.get(demande) === arret) enCours.delete(demande);
    }
  });
  ipcMain.handle('maquette:arreter', (_e, demande: string) => enCours.get(demande)?.abort());
  ipcMain.handle('maquette:garder', (_e, chemin: string, id: string, o: { nom: string; type: TypeInspiration; genre: GenreJeu | null }) => {
    const image = cheminMaquette(projetOuvert(chemin), id);
    if (!image) throw new Error('La maquette est introuvable.');
    etat.inspirations.ajouter({ nom: String(o.nom).slice(0, 80), type: o.type, genre: o.genre ?? 'Autre', image, tags: ['maquette'] });
  });
}
