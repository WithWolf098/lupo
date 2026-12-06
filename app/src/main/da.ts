// Direction artistique (DA) du jeu : forme (style 3D, `.logiciel/style3d.json`) + thème, palette, ambiance, écarts voulus
// (`.logiciel/da.json`). Elle vaut pour TOUT ce qui se voit (map, interfaces, modèles, monstres, icônes, miniatures) et
// passe avant les skills. Choisie sur la carte de l'outil choisir_da à la 1re création visuelle (les outils refusent avant).
import * as path from 'node:path';
import { lireJson, ecrireJson } from './fichiersJson';
import { definirStyleProjet, REGLES_COURTES, styleDuProjet, styleValide } from './styles3d';
import { NOMS_STYLES_3D, type DaJeu, type Style3D } from '../shared/api';

const fichierDa = (projet: string) => path.join(projet, '.logiciel', 'da.json');
type DaFichier = { theme?: string; palette?: string[]; ambiance?: string; ecarts?: string };

const HEXA = /^#[0-9a-f]{6}$/i;
const nettoyer = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const palettePropre = (p: unknown): string[] => (Array.isArray(p) ? p.filter((c): c is string => typeof c === 'string' && HEXA.test(c.trim())).map((c) => c.trim().toLowerCase()).slice(0, 6) : []);

export function daDuProjet(projet: string): DaJeu {
  const f = lireJson<DaFichier>(fichierDa(projet), {});
  return {
    forme: styleDuProjet(projet),
    theme: nettoyer(f.theme, 120) || null,
    palette: palettePropre(f.palette),
    ambiance: nettoyer(f.ambiance, 600) || undefined,
    ecarts: nettoyer(f.ecarts, 600) || undefined,
  };
}

export const daComplete = (d: DaJeu) => !!d.forme && !!d.theme;

/** Change seulement les champs donnés (texte vide = effacé ; palette [] = effacée). */
export function modifierDa(projet: string, c: { forme?: string; theme?: string; palette?: string[]; ambiance?: string; ecarts?: string }): DaJeu {
  if (c.forme !== undefined) {
    if (!styleValide(c.forme)) throw new Error(`Forme inconnue : ${c.forme}.`);
    definirStyleProjet(projet, c.forme);
  }
  const f = lireJson<DaFichier>(fichierDa(projet), {});
  if (c.theme !== undefined) f.theme = nettoyer(c.theme, 120) || undefined;
  if (c.palette !== undefined) {
    const p = palettePropre(c.palette);
    if (c.palette.length && !p.length) throw new Error('Palette : couleurs au format #rrggbb.');
    f.palette = p.length ? p : undefined;
  }
  if (c.ambiance !== undefined) f.ambiance = nettoyer(c.ambiance, 600) || undefined;
  if (c.ecarts !== undefined) f.ecarts = nettoyer(c.ecarts, 600) || undefined;
  ecrireJson(fichierDa(projet), f);
  return daDuProjet(projet);
}

/** Ce que la forme veut dire pour la map et les interfaces (les modèles 3D : REGLES_COURTES + skill Blender). */
export const REGLES_FORME: Record<Style3D, { map: string; interface: string }> = {
  studs: {
    map: 'Parts à arêtes vives en studs entiers, MaterialVariant « Studs » sur les grandes surfaces (outil materiau_studs), peu ou pas de Terrain en relief',
    interface: 'cadres rectangulaires à coins droits ou à peine arrondis (0 à 8 px), contour épais plus foncé (6 à 10 px), relief de bloc (bande du bas plus sombre), police épaisse (Fredoka One, Luckiest Guy)',
  },
  lowpoly: {
    map: 'rochers, arbres et reliefs à facettes (cônes, prismes), SmoothPlastic, couleurs unies, lumière douce avec un léger brouillard (Atmosphere)',
    interface: 'coins coupés en biseau (polygones), aplats sans dégradé ou presque, contour fin, police nette (Montserrat, Nunito)',
  },
  voxel: {
    map: 'tout sur une grille de cubes (Parts cubiques de même taille, ex. 4 studs), pentes en escaliers de blocs, pas de Terrain lisse',
    interface: 'pixel art : bords en escalier, aucun coin arrondi, aplats avec 2 nuances par couleur, police Press Start 2P pour les titres',
  },
  blocky: {
    map: 'Parts lisses (SmoothPlastic), chanfreins par WedgeParts, couleurs vives unies, sans plots ni texture',
    interface: 'coins arrondis moyens (12 à 20 px), léger dégradé vertical façon plastique (haut plus clair), contour sombre moyen, police Fredoka One',
  },
  cartoon: {
    map: 'formes rondes (cylindres, boules, modèles arrondis), couleurs saturées, lumière vive',
    interface: 'très arrondi (24 px et plus, pilules), gros contour sombre (8 à 12 px), ombre portée franche, boutons qui rebondissent, police Luckiest Guy ou Bangers',
  },
};

const ROLES = ['dominante', 'secondaire', 'accent', 'sombre', 'clair', 'en plus'];

/** La DA complète, en lignes (consignes des agents, réponse de la carte). */
export function texteDa(d: DaJeu, outilChanger: string, outilNoter: string): string {
  if (!d.forme || !d.theme) return '';
  const r = REGLES_FORME[d.forme];
  return [
    `Direction artistique (DA) du jeu : ${NOMS_STYLES_3D[d.forme]} · « ${d.theme} ». Elle PASSE AVANT les skills : un skill dit COMMENT faire, la DA dit À QUOI ÇA RESSEMBLE (ex. le skill d'interfaces dit « pas de néon », une DA néon gagne).`,
    `- Forme ${NOMS_STYLES_3D[d.forme]} : modèles 3D, personnages, monstres = ${REGLES_COURTES[d.forme]} ; map = ${r.map} ; interfaces = ${r.interface}.`,
    `- Thème « ${d.theme} »${d.ambiance ? ` : ${d.ambiance}` : ''}.`,
    d.palette.length
      ? `- Palette : ${d.palette.map((c, i) => `${c} (${ROLES[i]})`).join(', ')}. Couleurs de la map, des cadres d'interface, des modèles et des effets tirées de là (nuances permises) ; les couleurs de sens des boutons (vert acheter, rouge fermer…) restent, accordées à la palette.`
      : `- Palette : pas encore notée. Choisis 5 couleurs pour ce thème (dominante, secondaire, accent, sombre, clair) et une ligne d'ambiance (matières, lumière, police, créatures), note-les avec ${outilNoter}(palette, ambiance) et montre-les en une ligne.`,
    d.ecarts ? `- Écarts voulus par l'utilisateur (respecte-les) : ${d.ecarts}.` : '',
    `Applique-la à TOUT ce qui se voit : map (matériaux, couleurs, Lighting, Atmosphere, ciel), interfaces (cadres, boutons, police, icônes), modèles 3D, personnages et monstres, effets, icônes, miniatures. Si une demande jure avec la DA sans être un écart noté (interface futuriste dans un jeu moyen-âge), dis-le en une ligne et demande si c'est voulu ; si oui, note l'écart avec ${outilNoter}(ecarts). Changer la DA à la demande de l'utilisateur : ${outilChanger} (carte pré-remplie) ou ${outilNoter} s'il dit exactement quoi.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Ligne des consignes de chaque agent. */
export function consigneDa(d: DaJeu, outilChanger: string, outilNoter: string): string {
  if (daComplete(d)) return texteDa(d, outilChanger, outilNoter);
  return `Direction artistique (DA) du jeu : pas encore choisie${d.forme ? ` (forme ${NOMS_STYLES_3D[d.forme]} déjà notée, thème manquant)` : ''}. AVANT la première création visuelle (map, décor, interface, icône, modèle 3D, personnage, monstre, miniature), appelle ${outilChanger} : l'utilisateur choisit la forme et le thème sur une carte, et tout le jeu les suivra. Les outils de création refusent tant que ce n'est pas fait. Si le jeu reprend un jeu existant (« Surfer la vague », « comme X »), remplis « proposition » d'après le look de ce jeu (son image, ses vidéos).`;
}

/** Refus des outils de création tant que la DA n'est pas complète (null = OK). */
export function refusDa(d: DaJeu, outilChanger: string): string | null {
  if (daComplete(d)) return null;
  return `REFUSÉ par Lupo : la direction artistique du jeu n'est pas encore choisie${d.forme ? ' (thème manquant)' : ''}. Appelle d'abord ${outilChanger}(pour="<ce que tu vas créer>") : l'utilisateur choisit la forme et le thème, puis recommence.`;
}
