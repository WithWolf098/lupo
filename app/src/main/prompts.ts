// Améliorateur de prompts : avant l'appel à un service de génération (images, Meshy, sons), Haiku réécrit la demande
// en un prompt structuré, en anglais, avec la direction artistique du jeu et l'usage de l'asset (icône, miniature…).
// Gabarits écrits pour Lupo d'après la méthode du dépôt prompt-master (MIT, © 2026 Nidhin Joseph Nelson) : décrire
// sujet → décor → style → couleurs et lumière → cadrage → ce qu'il faut éviter ; pour une retouche, seulement le changement.
// Jamais bloquant : si l'amélioration est coupée, échoue ou tarde, la demande part telle quelle (avec la ligne de DA).
import { demanderHaiku } from './claude';
import { binaireClaude, envClaude } from './compteClaude';
import { daDuProjet, REGLES_FORME } from './da';
import { genreDuProjet } from './inspirations';
import { lireReglagesFichier, prefsDe } from './reglages';
import type { Style3D } from '../shared/api';

export type GenrePrompt = 'image' | 'retouche' | 'modele' | 'effet' | 'musique';
/** À quoi sert l'image (change le cadrage et les règles). */
export type UsageImage = 'icone' | 'miniature' | 'interface' | 'texture' | 'image' | 'maquette' | 'planche';

export interface ContextePrompt {
  genre: GenrePrompt;
  /** Dossier du projet : DA, forme, genre du jeu. */
  projet?: string;
  usage?: UsageImage;
  /** Style 3D à la place de celui du jeu (choisi pour ce modèle). */
  forme?: Style3D;
  format?: 'carre' | 'paysage' | 'portrait' | 'miniature';
  transparent?: boolean;
  /** Effet / musique : durée voulue (s). */
  duree?: number;
  instrumental?: boolean;
}

export interface PromptEnvoye {
  /** Ce qui part vraiment au service. */
  prompt: string;
  /** true = réécrit par Haiku. */
  ameliore: boolean;
  /** Pourquoi il n'a pas été amélioré (coupé, échec…). */
  note?: string;
}

/** Longueur maximale du prompt réécrit (au-delà : Haiku a dérapé, on garde la demande). */
const MAX: Record<GenrePrompt, number> = { image: 1600, retouche: 1200, modele: 750, effet: 450, musique: 900 };
const DELAI_MS = 45_000;

/** La forme du jeu en mots pour un générateur d'images (en anglais). */
const FORME_IMAGE: Record<Style3D, string> = {
  studs: 'classic Roblox look: chunky blocky shapes with sharp edges, square raised studs on large flat surfaces, glossy plastic',
  lowpoly: 'low poly 3D: simple faceted shapes, flat shading, solid colors, no texture noise',
  voxel: 'voxel art: everything built from small cubes, stepped edges, two shades per color',
  blocky: 'blocky Roblox style: smooth plastic blocks with bevelled edges, bright solid colors, no studs',
  cartoon: 'cartoon 3D: rounded chunky shapes, saturated colors, soft glossy shading',
};
const FORME_MESHY: Record<Style3D, string> = {
  studs: 'blocky Roblox style, sharp edges, chunky simple shapes',
  lowpoly: 'low poly, flat shaded, faceted, simple shapes',
  voxel: 'voxel style, made of cubes',
  blocky: 'blocky Roblox style, smooth plastic, bevelled edges',
  cartoon: 'stylized cartoon, rounded chunky shapes',
};

const USAGES: Record<UsageImage, string> = {
  icone:
    'GAME ICON: one single subject, centered, filling about 80% of the square, slight 3/4 view, thick clean silhouette, strong contrast and simple shapes so it stays readable at 64 px, no background scenery, no text.',
  miniature:
    'GAME THUMBNAIL (16:9): one clear focal point (main character or key object) big in the frame, expressive action, bright high-contrast colors, simple readable background, every important subject inside the central band (edges may be cropped), no text unless the request gives the exact words.',
  interface:
    'GAME UI ELEMENT (button, frame, panel, bar): flat front view without perspective, clean crisp edges, empty space where the game will draw its own text, no letters or numbers.',
  texture: 'SEAMLESS TEXTURE: tileable on all four edges, flat top-down view, even lighting with no cast shadows, no objects, no perspective, no text.',
  image: 'Game art for a Roblox game.',
  maquette:
    'UI MOCKUP of one Roblox game screen, used as a reference to rebuild it as real UI: straight front view of the screen, no perspective, no device frame, no hands. The requested window, menu or HUD is fully visible and large, over a simple dimmed game background. Clean flat panels with clear edges, aligned grid, even spacing, big buttons, few elements, each icon separate from the others and not overlapping. Short readable labels are wanted: keep the exact texts of the request, never list text under "Avoid".',
  planche:
    '3D MODEL REFERENCE SHEET, used to model the object in Blender: the SAME single object shown 4 times in a 2x2 grid: front view (top left), side view (top right), back view (bottom left), three-quarter view (bottom right). Front, side and back are straight orthographic views at the same scale and aligned; identical shapes, proportions, parts and colors in the 4 views. Plain light grey background, even neutral lighting, flat solid colors, clear silhouettes, simple shapes that can be modeled with few polygons. The object only: no scenery, no cast shadow, no text, no labels, no arrows. This replaces any other framing rule.',
};

const SYSTEME = `You rewrite requests into prompts for generative tools used to make assets of a Roblox game. You answer with the final prompt only: no preamble, no quotes around it, no markdown, no explanation.
Rules for every prompt:
- Write in English, even when the request is in another language. Exception: text that must appear in the asset stays exactly as given, in double quotes.
- Keep EVERY concrete detail of the request (subject, counts, colors, positions, names, exact text). Never add a new subject, character or story element.
- The art direction sets the general look; it never changes a shape, size, proportion or count given in the request (a "narrow neck" stays narrow even in a "chunky" style).
- Turn vague words into concrete ones ("cool" → what makes it cool: shape, color, light).
- Use the game context (art direction, palette, genre) when it fits; when the request explicitly asks for something else, the request wins.
- Never write two instructions that contradict each other (e.g. "no shadow" and "drop shadow", "soft shading" and "flat colors"): when the request and a default or the context disagree, keep only the request's.
- Name colors in words ("deep teal", "warm sand yellow"). The final prompt contains no "#" hex code: generators do not read them.
- The palette colors painted parts, accents, clothing, UI and light. Natural materials (wood, stone, metal, gold, skin, fur, foliage, water) keep their natural color, only nudged toward the palette. The mood and materials of the theme describe the world: give them to the setting, not to every object.
- If the request is already a precise prompt in English, change little: add only what is missing.
- Every sentence must carry information. No filler adjectives ("masterpiece", "8k", "best quality").`;

const GABARITS: Record<GenrePrompt, string> = {
  image: `TARGET: image generator that understands natural language (gpt-image or Gemini). Write 3 to 7 plain sentences, in this order:
1. The subject and what it is doing (pose, expression, action).
2. The setting or background (or "isolated on a plain background" when a transparent background is needed).
3. The art style and material feel (from the game's art direction).
4. The colors (use the palette when it fits) and the lighting and mood.
5. Framing and composition for the usage and aspect ratio.
6. A last sentence starting with "Avoid:" listing what must not appear (by default: text, letters, watermark, signature, blurry details, cropped subject; add "extra limbs" only for a character or creature; drop "text" if text is wanted). It never lists something the request asks for.`,
  retouche: `TARGET: image editing with an attached reference image. You cannot see the image: never describe its content. Describe ONLY the change. Format:
Edit the attached image.
Keep exactly the same: <the generic list of what the request does not change, e.g. "the subject's identity and silhouette, pose, framing, art style, lighting and background">.
Change: <the requested change, concrete>.
Amount of change: <subtle | moderate | significant>.
Avoid: <what must not appear>.`,
  modele: `TARGET: Meshy text-to-3D (also used as the texture prompt). One line of comma-separated descriptors, 60 words at most, in this order: the object, "game asset", the style from the art direction, the main shapes and parts, materials and colors, then "single object, centered, no base, no ground, no background". For a character or creature add "A-pose, symmetrical, full body". No scene, no lighting words, no camera words.`,
  effet: `TARGET: ElevenLabs sound effect generator. One or two short sentences, 250 characters at most: what makes the sound and the action, the material, the character of the sound (short, punchy, bright, heavy, airy…), then "video game sound effect, clean, no music, no voice". No story.`,
  musique: `TARGET: ElevenLabs music generator. 2 to 4 sentences, 500 characters at most: genre, mood, tempo in BPM, main instruments, structure. Background music of a game: "seamless loop, steady energy, no sudden ending". Respect the instrumental setting given in the context.`,
};

/** Amélioration activée dans Réglages → Agents (oui par défaut). */
export const ameliorationActive = (): boolean => prefsDe(lireReglagesFichier()).ameliorerPrompts;

/** Ligne de DA ajoutée à la demande quand elle part sans amélioration (comme avant l'améliorateur). */
export function ligneDaSimple(projet: string | undefined): string {
  if (!projet) return '';
  const da = daDuProjet(projet);
  return da.theme ? `Thème du jeu : ${da.theme}${da.palette.length ? ` ; couleurs du jeu ${da.palette.join(', ')} (nuances permises)` : ''}.` : '';
}

/** Contexte du jeu et de la demande, pour Haiku. */
export function texteContexte(c: ContextePrompt): string {
  const l: string[] = [];
  // Retouche : l'image de départ porte déjà le style ; la DA ferait décrire une image que Haiku ne voit pas.
  if (c.projet && c.genre !== 'retouche') {
    const da = daDuProjet(c.projet);
    const forme = c.forme ?? da.forme;
    if (forme) {
      if (c.genre === 'modele') l.push(`Art direction (shape): ${FORME_MESHY[forme]}.`);
      else if (c.genre === 'image') {
        l.push(`Art direction (shape): ${FORME_IMAGE[forme]}.`);
        if (c.usage === 'interface' || c.usage === 'maquette') l.push(`UI style of the game: ${REGLES_FORME[forme].interface}.`);
      }
    }
    if (da.theme) l.push(`Game theme: ${da.theme}.`);
    if (da.ambiance && c.genre !== 'modele') l.push(`Mood and materials: ${da.ambiance}.`);
    if (da.palette.length && c.genre !== 'effet' && c.genre !== 'musique') l.push(`Palette (main colors, shades allowed): ${da.palette.join(', ')}.`);
    if (da.ecarts) l.push(`Deviations wanted by the user: ${da.ecarts}.`);
    const g = genreDuProjet(c.projet);
    if (g && g !== 'Autre') l.push(`Game genre: ${g}.`);
  }
  if (c.genre === 'image' || c.genre === 'retouche') {
    l.push(`Usage: ${USAGES[c.usage ?? 'image']}`);
    if (c.format) l.push(`Aspect ratio: ${{ carre: 'square 1:1', paysage: 'landscape 3:2', portrait: 'portrait 2:3', miniature: 'wide 16:9' }[c.format]}.`);
    if (c.transparent)
      l.push('Transparent background wanted: isolated subject on a plain background, no backdrop, no ground or floor (a drop shadow under the subject only if the request asks for one).');
  }
  if (c.genre === 'effet' && c.duree) l.push(`Length: about ${c.duree} s.`);
  if (c.genre === 'musique') {
    if (c.duree) l.push(`Length: about ${c.duree} s.`);
    l.push(c.instrumental === false ? 'Vocals allowed.' : 'Instrumental only, no vocals.');
  }
  return l.join('\n');
}

/** Message complet envoyé à Haiku. */
export function questionHaiku(texte: string, c: ContextePrompt): string {
  const ctx = texteContexte(c);
  return `${GABARITS[c.genre]}\n\n${ctx ? `<context>\n${ctx}\n</context>\n\n` : ''}<request>\n${texte}\n</request>\n\nWrite the prompt.`;
}

/** Nettoie la réponse de Haiku (bloc de code, guillemets, « Prompt: »). Vide = inutilisable. */
export function nettoyerReponse(r: string, genre: GenrePrompt): string {
  let s = r.trim();
  const bloc = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(s);
  if (bloc) s = bloc[1].trim();
  s = s.replace(/^(final )?prompt\s*:\s*/i, '').trim();
  if (/^["“].*["”]$/s.test(s) && !/["“]/.test(s.slice(1, -1))) s = s.slice(1, -1).trim();
  // Codes hexadécimaux restés malgré la consigne : « teal (#2a9d8f) » → « teal ».
  s = s.replace(/\s*\([^()]*#[0-9a-f]{6}[^()]*\)/gi, '');
  if (s.length < 12 || s.length > MAX[genre]) return '';
  return s;
}

/**
 * Prompt réellement envoyé au service. `brut` (ou réglage coupé) = la demande telle quelle + la ligne de DA.
 * Ne lève jamais d'erreur, sauf si l'utilisateur arrête la génération.
 */
export async function ameliorerPrompt(texte: string, c: ContextePrompt, o: { brut?: boolean; signal?: AbortSignal } = {}): Promise<PromptEnvoye> {
  const da = c.genre === 'image' || c.genre === 'modele' ? ligneDaSimple(c.projet) : '';
  // Maquette / planche : sans leurs règles, l'image ne sert à rien → ajoutées même quand la demande part telle quelle.
  const regles = c.genre === 'image' && (c.usage === 'maquette' || c.usage === 'planche') ? texteContexte(c) : '';
  const telQuel = (note?: string): PromptEnvoye => ({ prompt: [texte, da && !texte.includes(da) ? da : '', regles].filter(Boolean).join('\n'), ameliore: false, note });
  if (!texte.trim()) return telQuel();
  if (o.brut) return telQuel('envoyé tel quel (brut)');
  if (!ameliorationActive()) return telQuel('amélioration coupée dans les Réglages');
  const arret = new AbortController();
  const surArret = () => arret.abort();
  o.signal?.addEventListener('abort', surArret);
  const minuteur = setTimeout(() => arret.abort(), DELAI_MS);
  try {
    const { texte: rep } = await demanderHaiku({
      cwd: c.projet ?? process.cwd(),
      env: envClaude(),
      binaire: binaireClaude(),
      systeme: SYSTEME,
      question: questionHaiku(texte.slice(0, 4000), c),
      signal: arret.signal,
    });
    const p = nettoyerReponse(rep, c.genre);
    return p ? { prompt: p, ameliore: true } : telQuel('réponse de Haiku inutilisable');
  } catch (e) {
    if (o.signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    console.error('[prompts]', (e as Error).message);
    return telQuel(arret.signal.aborted ? 'Haiku trop lent' : 'Haiku indisponible');
  } finally {
    clearTimeout(minuteur);
    o.signal?.removeEventListener('abort', surArret);
  }
}

/** Ligne ajoutée au texte du résultat (les agents voient ce qui est vraiment parti). */
export function lignePromptEnvoye(p: PromptEnvoye): string {
  return p.ameliore ? `\nPrompt envoyé (amélioré par Lupo) : ${p.prompt}` : p.note ? `\nPrompt envoyé tel quel (${p.note}).` : '';
}
