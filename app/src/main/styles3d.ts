// Styles 3D : un style par projet (<projet>/.logiciel/style3d.json) pour que tous les modèles du jeu se ressemblent.
// Règles données à Claude (bouton Créer et agents) + vignettes de la carte de choix (ressources/styles3d/<style>.png).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { lireJson, ecrireJson } from './fichiersJson';
import { DESCRIPTIONS_STYLES_3D, NOMS_STYLES_3D, STYLES_3D, type ChoixStyle3D, type OptionStyle3D, type Style3D } from '../shared/api';

export const styleValide = (s: unknown): s is Style3D => typeof s === 'string' && (STYLES_3D as readonly string[]).includes(s);

const fichierStyle = (projet: string) => path.join(projet, '.logiciel', 'style3d.json');

/** Style noté pour le projet, ou null s'il n'a pas encore été choisi. */
export function styleDuProjet(projet: string): Style3D | null {
  const s = lireJson<{ style?: string }>(fichierStyle(projet), {}).style;
  return styleValide(s) ? s : null;
}

export function definirStyleProjet(projet: string, style: string): Style3D {
  if (!styleValide(style)) throw new Error(`Style inconnu : ${style}. Styles possibles : ${STYLES_3D.join(', ')}.`);
  ecrireJson(fichierStyle(projet), { style });
  return style;
}

/** Règles en une ligne (consignes des agents, texte de la carte). */
export const REGLES_COURTES: Record<Style3D, string> = {
  studs:
    'blocs à arêtes vives, plots carrés en relief sur les grandes faces (module studs : studs.materiau + studs.uv), petites pièces lisses (studs.lisse), un seul matériau par pièce, jamais de plots en géométrie ; Parts de la map : outil materiau_studs puis MaterialVariant "Studs"',
  lowpoly: 'formes simples à facettes, ombrage plat, biseau 0 ou 1 segment, cylindres de 6 à 12 côtés, couleurs unies',
  voxel: 'uniquement des cubes sur une grille (module voxels : voxels.construire), voxel de 0,25 stud pour un prop, palette de 4 à 8 couleurs avec des nuances',
  blocky: 'blocs lisses façon pièces Roblox : biseau léger (0,04 à 0,08, 2 segments), ombrage lisse à arêtes vives, plastique uni, sans plots ni texture',
  cartoon: 'formes rondes et gonflées, proportions exagérées, gros biseaux (0,15 à 0,35, 4 à 5 segments), ombrage lisse, couleurs vives',
};

/** Règles complètes pour le script Blender du bouton Créer (Claude n'a pas le skill sous la main). */
export const REGLES_COMPLETES: Record<Style3D, string> = {
  studs: `STYLE STUDS (le look Roblox classique) :
- Le modèle est fait de blocs (boîtes, prismes simples) à arêtes vives : pas de biseau, pas de rondeurs, pas de sphères.
- Les grandes faces portent des plots carrés en relief (1 plot = 1 stud), fournis par le module studs : \`import studs\`.
  - \`mat = studs.materiau('Wood', '#8a5a34')\` pour toute pièce de 1 stud d'épaisseur ou plus ; \`studs.lisse('Gold', '#e8b931')\` (ou \`studs.lisse(nom, hexa, metal=1.0)\`) pour les petites pièces et les détails, sans plots.
  - Après avoir placé et dimensionné chaque objet à plots (sommets déjà à leur place), appelle \`studs.uv(obj)\` : sinon la tuile est étirée.
  - UN SEUL matériau par objet : Roblox ne garde qu'une image par pièce (sinon Lupo cuit tout en une texture et le relief des plots est perdu). Serrure, coins dorés, bandes = objets séparés.
- Dimensions en studs entiers ou demi-studs de préférence (les plots tombent juste). Jamais de plots en géométrie (cylindres ou cubes posés sur les faces).
- Couleurs franches, 3 à 6. Budget : un bloc = 12 triangles, reste très bas (50 à 600 pour un prop).`,
  lowpoly: `STYLE LOW POLY :
- Formes simples à facettes visibles, ombrage plat, biseau 0 ou 1 segment (0,02 à 0,1 stud), cylindres de 6 à 12 côtés.
- Couleurs unies (Principled BSDF), 3 à 6, sans texture.`,
  voxel: `STYLE VOXEL (pixel art en 3D) :
- Tout le modèle est une grille de cubes de couleur, rien d'autre. Utilise le module voxels : \`import voxels\`.
- Chaque pièce = un dictionnaire {(x, y, z): 'Couleur'} en entiers (remplis des volumes avec des boucles ; symétrie gauche-droite en reprenant x et -x-1), puis \`voxels.construire('Body', vox, palette, taille=0.25, pivot=None)\`. palette = {'Couleur': '#rrggbb'} (clés en anglais : elles deviennent les noms des matériaux). pivot = origine d'une pièce mobile en coordonnées de grille (charnière d'un couvercle…).
- Taille du voxel : 0,25 stud pour un prop (12 à 24 voxels de large), 0,5 pour un gros décor ou un bâtiment.
- Palette de 4 à 8 couleurs avec 2 ou 3 nuances d'une même teinte (lignes de planches, bords plus foncés, reflets) : c'est ce qui donne le relief.
- Posé au sol : rangée z = 0 en bas. Centré : x de -L/2 à L/2 - 1 (même chose en y). L'avant vers -Y.
- voxels.construire fusionne déjà les faces : pas besoin d'optimiser ; le module garantit un maillage fermé.`,
  blocky: `STYLE BLOCKY (pièces Roblox modernes, lisses) :
- Boîtes, cylindres et coins simples, comme assemblés avec des pièces Roblox ; silhouette nette.
- Biseau léger : modificateur Bevel 0,04 à 0,08 stud, 2 segments. Ombrage lisse avec arêtes vives (obj.data.shade_smooth() puis obj.data.set_sharp_from_angle(angle=math.radians(30))).
- Couleurs vives unies, rugosité 0,3 à 0,4 (plastique). Pas de plots, pas de texture, pas de facettes visibles.`,
  cartoon: `STYLE CARTOON (formes rondes et gonflées) :
- Proportions exagérées : pièces importantes plus grosses, base large, détails peu nombreux mais gros.
- Gros biseaux (modificateur Bevel 0,15 à 0,35 stud, 4 à 5 segments), ombrage lisse (obj.data.shade_smooth()), cylindres de 16 à 24 côtés.
- Couleurs vives et saturées (pas de gris terne), 3 à 6, sans texture. Budget un peu plus haut : 600 à 3000 triangles pour un prop.`,
};

/** Ce que l'agent reçoit sur le style après la carte des exemples (modèle 3D). */
export function texteStyle(style: Style3D, o: { ceModele?: boolean; avecExemple?: boolean; garderExemple?: boolean }): string {
  const nom = NOMS_STYLES_3D[style];
  if (o.avecExemple && o.garderExemple) return `Style 3D : pour ce modèle, garde le style de l'exemple (pas le style du jeu, ${nom}).`;
  return [
    `Style 3D : ${nom}${o.ceModele ? ' (pour ce modèle seulement, le style du jeu ne change pas)' : ' (style du jeu)'}.`,
    o.avecExemple
      ? "Refais l'exemple dans ce style (il passe avant le style de l'exemple) : garde sa silhouette, ses proportions, ses pièces et ses couleurs, mais applique les règles du style."
      : '',
    `Règles : ${REGLES_COURTES[style]}.`,
    `Détails et modules Python (voxels.py, studs.py, dans le dossier du skill) : skill lupo:modelisation-blender, fichier references/styles.md, section « ${nom} ».`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Ligne des consignes de chaque agent. */
export function consigneStyle(style: Style3D | null, outilStyle: string): string {
  return style
    ? `Style 3D du jeu : ${NOMS_STYLES_3D[style]} — ${REGLES_COURTES[style]}. Tout modèle 3D du jeu suit ce style (détails : skill lupo:modelisation-blender, references/styles.md) ; ${outilStyle} pour le changer si l'utilisateur le demande.`
    : `Style 3D du jeu : pas encore choisi. La carte de chercher_exemples le demande au premier modèle 3D ; si l'utilisateur le dit dans le chat, note-le avec ${outilStyle}.`;
}

let cacheVignettes: OptionStyle3D[] | null = null;

/** Les styles avec leur vignette (data URL), dans l'ordre de la carte. */
export function optionsStyles(dossierVignettes: string): OptionStyle3D[] {
  if (cacheVignettes) return cacheVignettes;
  cacheVignettes = STYLES_3D.map((id) => {
    let image: string | undefined;
    try {
      image = `data:image/png;base64,${fs.readFileSync(path.join(dossierVignettes, `${id}.png`)).toString('base64')}`;
    } catch {
      /* vignette absente : la carte montre une icône */
    }
    return { id, nom: NOMS_STYLES_3D[id], description: DESCRIPTIONS_STYLES_3D[id], image };
  });
  return cacheVignettes;
}

/**
 * MaterialVariant « Studs » pour les Parts de la map (style Studs) : tuile blanche à plot carré arrondi + normal map
 * (ressources/styles3d/studs_couleur.png, studs_normal.png), teintée par la couleur de la Part, 1 plot = 1 stud.
 * Les 2 images sont envoyées sur Roblox (une fois par projet : cache des envois d'images), puis
 * `MaterialService.Studs` est écrit dans le projet (la synchro le pose dans chaque place). Vérifié dans Studio le 2026-11-29.
 */
export async function preparerMateriauStuds(
  dossierStyles: string,
  envoyerImage: (octets: Uint8Array, nom: string) => Promise<string>,
  ecrire: (nom: string, json: string) => string,
): Promise<string> {
  const couleur = await envoyerImage(fs.readFileSync(path.join(dossierStyles, 'studs_couleur.png')), 'StudsCouleur');
  const normal = await envoyerImage(fs.readFileSync(path.join(dossierStyles, 'studs_normal.png')), 'StudsNormal');
  const relatif = ecrire(
    'Studs',
    `${JSON.stringify(
      { className: 'MaterialVariant', properties: { BaseMaterial: 'Plastic', ColorMap: couleur, NormalMap: normal, StudsPerTile: 1 } },
      null,
      2,
    )}\n`,
  );
  return [
    `MaterialVariant « Studs » prêt : ${relatif} (MaterialService.Studs, posé dans chaque place par la synchro ; Studio met quelques secondes à charger les images).`,
    'Sur chaque Part de la map en style Studs : Material = Enum.Material.Plastic, MaterialVariant = "Studs", Color = la couleur voulue (la tuile est teintée par Part.Color).',
    '1 plot = 1 stud, aligné sur la Part : tailles en studs entiers (ou demi-studs) pour que les plots tombent juste. Toutes les faces portent des plots.',
    'Look rétro avec des plots seulement sur le dessus : pas de MaterialVariant, mais TopSurface = Enum.SurfaceType.Studs (Roblox les affiche encore, plus petits).',
    'Pas pour les MeshParts (modèles Blender) : ils ont déjà leurs plots dans leur texture (module studs).',
  ].join('\n');
}

/** Style à appliquer après la réponse de la carte : enregistre le style du jeu si besoin, renvoie le texte pour l'agent. */
export function appliquerChoixStyle(projet: string, choix: ChoixStyle3D | undefined, avecExemple: boolean): string {
  const actuel = styleDuProjet(projet);
  const style = choix && styleValide(choix.style) ? choix.style : actuel;
  if (!style) return '';
  if (choix && !choix.ceModele && style !== actuel) definirStyleProjet(projet, style);
  return texteStyle(style, { ceModele: !!choix?.ceModele && style !== actuel, avecExemple, garderExemple: choix?.garderExemple });
}
