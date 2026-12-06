// Recettes : consignes de génération qui ont bien marché, gardées pour tous les projets (userData/recettes.json).
// « Garder la recette » (onglet Assets) : Haiku remplace le sujet par {sujet} et propose un nom ; l'utilisateur corrige.
// La DA n'est pas écrite dans la recette : l'améliorateur de prompts (prompts.ts) l'ajoute au moment de l'utilisation.
// « Comparer » : Haiku écrit 1 ou 2 autres versions d'une description, lancées côte à côte (creerAsset.ts).
import { app, nativeImage } from 'electron';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DemandeCreation, OutilCreation, Recette } from '../shared/api';
import { NOMS_OUTILS_RECETTE, SUJET, demandeDeRevision, reglagesDe, remplirRecette, trierRecettes } from '../shared/recettes';
import { listerAssetsProjet } from './assets';
import { demanderHaiku } from './claude';
import { binaireClaude, envClaude } from './compteClaude';
import { envoyer } from './etat';
import type { ClesGeneration } from './generateurs';

const fichier = () => path.join(app.getPath('userData'), 'recettes.json');
const dossierImages = () => path.join(app.getPath('userData'), 'recettes');
const maintenant = () => new Date().toISOString();
const DELAI_MS = 45_000;

export function listerRecettes(): Recette[] {
  try {
    const l = JSON.parse(fs.readFileSync(fichier(), 'utf8')) as unknown;
    return Array.isArray(l) ? trierRecettes(l.filter((r): r is Recette => !!r && typeof r === 'object' && typeof (r as Recette).id === 'string')) : [];
  } catch {
    return [];
  }
}

function ecrire(l: Recette[]): void {
  fs.mkdirSync(path.dirname(fichier()), { recursive: true });
  const tmp = `${fichier()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2));
  fs.renameSync(tmp, fichier());
  envoyer('recettes:change');
}

function changer(id: string, f: (r: Recette) => void): Recette {
  const l = listerRecettes();
  const r = l.find((x) => x.id === id);
  if (!r) throw new Error('Recette introuvable (supprimée ?).');
  f(r);
  ecrire(l);
  return r;
}

/** Révision d'un asset et sa demande réutilisable. */
function source(projet: string, asset: string, n: number) {
  const a = listerAssetsProjet(projet).find((x) => x.id === asset);
  const rev = a?.revisions.find((x) => x.n === n);
  if (!a || !rev) throw new Error('Asset introuvable (supprimé ?).');
  if (rev.etat !== 'valide') throw new Error('Seule une révision validée peut devenir une recette.');
  let d = demandeDeRevision(a, rev);
  if (!d) throw new Error('Cette révision n’a pas de consigne réutilisable (faite depuis une image ou un fichier).');
  // Ancienne image d'agent (sans demande gardée) : la forme du fichier dit si c'était une miniature 16:9.
  if (!rev.creation && d.outil === 'image' && rev.fichier) {
    const { width, height } = nativeImage.createFromPath(path.join(projet, ...rev.fichier.split('/'))).getSize();
    const r = height ? width / height : 1;
    if (r >= 1.6) d = { ...d, outil: 'miniature' };
    else if (r >= 1.2 || r <= 0.8) d = { ...d, format: r > 1 ? 'paysage' : 'portrait' };
  }
  return { a, rev, d };
}

/** Haiku sans outils, coupé après 45 s. Lève une erreur si la réponse ne vient pas. */
async function haiku(projet: string, systeme: string, question: string): Promise<string> {
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), DELAI_MS);
  try {
    const { texte } = await demanderHaiku({ cwd: projet, env: envClaude(), binaire: binaireClaude(), systeme, question, signal: arret.signal });
    return texte;
  } finally {
    clearTimeout(minuteur);
  }
}

/** Premier bloc JSON d'une réponse (objet ou tableau). */
function json<T>(texte: string, ouvrant: '{' | '['): T | null {
  const fermant = ouvrant === '{' ? '}' : ']';
  const i = texte.indexOf(ouvrant);
  const j = texte.lastIndexOf(fermant);
  if (i < 0 || j <= i) return null;
  try {
    return JSON.parse(texte.slice(i, j + 1)) as T;
  } catch {
    return null;
  }
}

const SYSTEME_RECETTE =
  'Tu transformes une consigne de génération (image, modèle 3D, son) qui a donné un bon résultat en recette réutilisable pour d’autres sujets. Réponds uniquement en JSON : {"nom": "…", "modele": "…"}.';

/** Proposition de recette (rien n'est gardé). Si Haiku échoue : la consigne telle quelle, l'utilisateur place {sujet}. */
export async function preparerRecette(projet: string, asset: string, n: number): Promise<{ nom: string; prompt: string; outil: OutilCreation }> {
  const { a, d } = source(projet, asset, n);
  const question = `Type : ${NOMS_OUTILS_RECETTE[d.outil]}
Consigne qui a bien marché :
<consigne>
${d.description.slice(0, 2000)}
</consigne>

Règles :
- « modele » = la même consigne, mot pour mot, où le SUJET (l'objet, le personnage ou la scène précise) est remplacé par ${SUJET}. Garde tout le reste tel quel : style, matière, couleurs, lumière, cadrage, ambiance, contraintes. Même langue que la consigne.
- ${SUJET} une seule fois. Si aucun sujet ne se sépare du reste, mets ${SUJET} au début.
- Retire seulement les détails qui ne valent que pour ce sujet (ex. « avec une lame en feu » pour une épée).
- « nom » = 2 à 5 mots en français qui décrivent le style de la recette, pas le sujet (ex. « Icône cartoon brillante »).`;
  try {
    const r = json<{ nom?: unknown; modele?: unknown }>(await haiku(projet, SYSTEME_RECETTE, question), '{');
    const modele = typeof r?.modele === 'string' ? r.modele.trim() : '';
    const nom = typeof r?.nom === 'string' ? r.nom.trim().slice(0, 60) : '';
    if (modele.length >= 8 && modele.length <= 2500)
      return { nom: nom || a.nom, prompt: modele.includes(SUJET) ? modele : `${SUJET}, ${modele}`, outil: d.outil };
  } catch (e) {
    console.error('[recettes]', (e as Error).message);
  }
  return { nom: a.nom, prompt: d.description, outil: d.outil };
}

/** Vignette de l'exemple (≤ 320 px) copiée à part : la recette survit à l'asset et au projet. */
function copierVignette(projet: string, rel: string | undefined, id: string): string | undefined {
  if (!rel || !/\.(png|jpe?g|webp)$/i.test(rel)) return undefined;
  try {
    let im = nativeImage.createFromPath(path.join(projet, ...rel.split('/')));
    if (im.isEmpty()) return undefined;
    const { width, height } = im.getSize();
    if (Math.max(width, height) > 320) im = im.resize(width >= height ? { width: 320, quality: 'best' } : { height: 320, quality: 'best' });
    fs.mkdirSync(dossierImages(), { recursive: true });
    fs.writeFileSync(path.join(dossierImages(), `${id}.png`), im.toPNG());
    return `${id}.png`;
  } catch {
    return undefined;
  }
}

export function garderRecette(projet: string, asset: string, n: number, o: { nom: string; prompt: string }): Recette {
  const { a, rev, d } = source(projet, asset, n);
  const prompt = String(o.prompt ?? '')
    .trim()
    .slice(0, 2500);
  if (!prompt) throw new Error('La consigne de la recette est vide.');
  const id = randomUUID().slice(0, 8);
  const r: Recette = {
    id,
    nom:
      String(o.nom ?? '')
        .trim()
        .slice(0, 60) || a.nom,
    outil: d.outil,
    prompt,
    ...(d.service ? { service: d.service } : {}),
    reglages: reglagesDe(d),
    exemple: {
      projet,
      nomProjet: path.basename(projet),
      asset: a.id,
      revision: rev.n,
      image: copierVignette(projet, rev.miniature ?? (a.type === 'image' ? rev.fichier : undefined), id),
    },
    cree: maintenant(),
  };
  ecrire([...listerRecettes(), r]);
  return r;
}

export function modifierRecette(id: string, o: { nom?: string; prompt?: string }): Recette {
  return changer(id, (r) => {
    if (o.nom !== undefined) r.nom = String(o.nom).trim().slice(0, 60) || r.nom;
    if (o.prompt !== undefined) {
      const p = String(o.prompt).trim().slice(0, 2500);
      if (!p) throw new Error('La consigne de la recette est vide.');
      r.prompt = p;
    }
    r.modifie = maintenant();
  });
}

export function supprimerRecette(id: string): void {
  const l = listerRecettes();
  const r = l.find((x) => x.id === id);
  if (!r) return;
  ecrire(l.filter((x) => x.id !== id));
  if (r.exemple?.image) fs.rmSync(path.join(dossierImages(), path.basename(r.exemple.image)), { force: true });
}

export function compterUtilisation(id: string | undefined): void {
  if (!id) return;
  try {
    changer(id, (r) => {
      r.utilisations = (r.utilisations ?? 0) + 1;
    });
  } catch {
    /* recette supprimée entre-temps */
  }
}

export function imageRecette(id: string): string | null {
  const r = listerRecettes().find((x) => x.id === id);
  if (!r?.exemple?.image) return null;
  try {
    return `data:image/png;base64,${fs.readFileSync(path.join(dossierImages(), path.basename(r.exemple.image))).toString('base64')}`;
  } catch {
    return null;
  }
}

// ---------- Comparer : variantes d'une description ----------

const SYSTEME_VARIANTES =
  'Tu écris des variantes d’une consigne de génération (image, modèle 3D, son) pour comparer des résultats côte à côte. Réponds uniquement en JSON : un tableau de chaînes.';

/**
 * `nombre` descriptions : la première est celle de l'utilisateur, Haiku écrit les autres.
 * Si Haiku échoue, la même description est répétée (le service donne quand même des résultats différents).
 */
export async function ecrireVariantes(projet: string, d: DemandeCreation, nombre: number, signal?: AbortSignal): Promise<{ textes: string[]; note?: string }> {
  const autres = nombre - 1;
  const repli = (note: string) => ({ textes: Array.from({ length: nombre }, () => d.description), note });
  if (autres < 1) return { textes: [d.description] };
  const son = d.outil === 'bruitage' || d.outil === 'musique';
  const question = `Type : ${NOMS_OUTILS_RECETTE[d.outil]}
Consigne :
<consigne>
${d.description.slice(0, 2000)}
</consigne>

Écris ${autres} autre${autres > 1 ? 's' : ''} version${autres > 1 ? 's' : ''} de cette consigne. Même sujet, même langue, longueur proche. Chaque version prend une direction différente et nette : ${
    son ? 'timbre, rythme, instruments ou ambiance' : 'cadrage, pose, matière, couleurs secondaires, lumière ou ambiance'
  }. Ne change pas le sujet${
    son ? '' : ' ni le style général (cartoon, low poly… : la direction artistique du jeu est ajoutée ensuite), et n’ajoute pas de texte écrit dans l’image'
  }.`;
  try {
    const arret = new AbortController();
    const surArret = () => arret.abort();
    signal?.addEventListener('abort', surArret);
    try {
      const l = json<unknown[]>(await haiku(projet, SYSTEME_VARIANTES, question), '[');
      const textes = (l ?? []).filter((x): x is string => typeof x === 'string' && x.trim().length >= 4).map((x) => x.trim().slice(0, 2000));
      if (textes.length < autres) return repli('variantes pas écrites (réponse de Haiku inutilisable)');
      return { textes: [d.description, ...textes.slice(0, autres)] };
    } finally {
      signal?.removeEventListener('abort', surArret);
    }
  } catch (e) {
    if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    return repli(`variantes pas écrites (${(e as Error).message.slice(0, 80)})`);
  }
}

// ---------- Côté agents (outil « recettes ») ----------

/** Liste pour les consignes des agents (vide = aucune recette). */
export function consignesRecettes(): string {
  const l = listerRecettes().slice(0, 30);
  if (!l.length) return '';
  const lignes = l.map((r) => `- ${r.id} · ${r.nom} · ${NOMS_OUTILS_RECETTE[r.outil]}${r.service ? ` (${r.service})` : ''}`);
  return `\n\nRecettes de l'utilisateur (consignes qui lui ont donné de bons résultats, onglet Assets → Recettes) :\n${lignes.join('\n')}\nAvant de générer une image, un modèle 3D ou un son, si une recette correspond à la demande, prends-la avec mcp__logiciel__recettes(action=utiliser, id, sujet) plutôt que d'écrire ta propre description, et dis-le en une ligne. Le sujet est court (l'objet + les détails donnés par l'utilisateur), dans la langue de la consigne de la recette, sans couleurs, style, cadrage ni détails ajoutés de toi-même : la consigne et Lupo s'en chargent.`;
}

const ligneRecette = (r: Recette) =>
  `- ${r.id} · « ${r.nom} » · ${NOMS_OUTILS_RECETTE[r.outil]}${r.service ? ` · ${r.service}` : ''}${r.utilisations ? ` · utilisée ${r.utilisations} fois` : ''}\n  Consigne : ${r.prompt}`;

export function texteListeRecettes(): string {
  const l = listerRecettes();
  if (!l.length) return 'Aucune recette pour l’instant. L’utilisateur en garde depuis l’onglet Assets (« Garder la recette » sur un asset validé).';
  return `Recettes (${SUJET} = ce qui change à chaque fois) :\n${l.map(ligneRecette).join('\n')}`;
}

/** Description remplie + l'appel d'outil à faire (l'agent garde la main : nom, asset, gardes de la DA). */
export function utiliserRecette(id: string, sujet: string, cles: ClesGeneration): string {
  const r = listerRecettes().find((x) => x.id === id || x.nom.toLowerCase() === id.toLowerCase());
  if (!r) throw new Error(`Recette « ${id} » introuvable.\n${texteListeRecettes()}`);
  if (r.prompt.includes(SUJET) && !sujet.trim()) throw new Error(`Donne « sujet » : ce qui remplace ${SUJET} dans « ${r.prompt} ».`);
  const description = remplirRecette(r.prompt, sujet);
  const g = r.reglages;
  const p: string[] = [`description=${JSON.stringify(description)}`];
  let outil = '';
  if (r.outil === 'icone' || r.outil === 'miniature' || r.outil === 'image') {
    outil = 'mcp__logiciel__generer_image';
    if (r.outil === 'icone') p.push('usage="icone"', 'transparent=true');
    else if (r.outil === 'miniature') p.push('usage="miniature"', 'format="miniature"');
    else {
      if (g.format && g.format !== 'carre') p.push(`format="${g.format}"`);
      if (g.transparent) p.push('transparent=true');
    }
    const s = r.service === 'openai' || r.service === 'gemini' || r.service === 'chatgpt' ? r.service : undefined;
    if (s && cles[s]) p.push(`service="${s}"`);
  } else if (r.outil === 'modele') {
    if (r.service === 'blender' || !cles.meshy) {
      return `Recette « ${r.nom} » (modèle 3D${r.service === 'blender' ? ' fait par Blender' : ''}). Description à suivre :\n${description}\n${
        r.reglages.style ? `Style 3D : ${r.reglages.style}.\n` : ''
      }Fabrique-le comme d'habitude (skill de modélisation Blender, ou bouton Créer de l'onglet Assets pour l'utilisateur).`;
    }
    outil = 'mcp__logiciel__generer_modele';
    if (g.textures === false) p.push('textures=false');
    if (g.polygones) p.push(`polygones=${g.polygones}`);
  } else {
    outil = 'mcp__logiciel__generer_son';
    p.push(`type="${r.outil === 'musique' ? 'musique' : 'effet'}"`);
    if (g.duree) p.push(`duree=${g.duree}`);
    if (r.outil === 'musique' && g.instrumental === false) p.push('instrumental=false');
  }
  compterUtilisation(r.id);
  return `Recette « ${r.nom} ». Appelle maintenant ${outil} avec nom=<nom du fichier> et ${p.join(', ')}. Garde cette description telle quelle${r.outil === 'bruitage' || r.outil === 'musique' ? '' : ' (Lupo y ajoutera la DA du jeu)'}.`;
}
