import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { estAnimation, estCinematique, estMecanique, estModele3D, estModeleJson } from '../shared/api';
import type { DemandeRenduApercu, OptionsPlancheAnimation, ResultatPlancheAnimation } from '../shared/api';
import { ranger as rangerCaptures } from './captureStudio';
import { avertissementsModeration, inscrireModele } from './assets';
import { dansProjet, envoyer, etat } from './etat';
import { journaliser } from './journal';

/** Outil montrer_modele des agents : ouvre l'aperçu 3D d'un fichier du projet. */
export function montrerModele(projet: string, fichier: string, qui?: string): string {
  try {
    const abs = dansProjet(path.resolve(projet, fichier));
    if (!fs.existsSync(abs)) return `Fichier introuvable : ${abs}`;
    // Un modèle montré entre dans l'onglet Assets (brouillon), avec ses textures.
    if (estModele3D(abs)) {
      try {
        inscrireModele(projet, abs, qui);
      } catch (e) {
        journaliser('main', 'avertissement', `Assets : modèle ${path.basename(abs)} pas inscrit (${(e as Error).message})`);
      }
    }
    const ecran = estEcranFichier(abs);
    const effet = !ecran && estModeleJson(abs);
    if (!estModele3D(abs) && !estAnimation(abs) && !ecran && !effet && !estCinematique(abs) && !estMecanique(abs))
      return 'Formats acceptés : .blend, .fbx, .obj, .glb, .gltf, .anim.json (animation), .model.json (écran ou effet), .cine.json (cinématique), .meca.json (mécanique jouable).';
    envoyer('apercu:montrer', projet, abs);
    if (ecran)
      return `Aperçu de l'écran ouvert pour ${path.basename(abs)} (téléphone / tablette / ordinateur simulés, au choix de l'utilisateur). Il se met à jour à chaque enregistrement. Pour le regarder toi-même et lire les points à vérifier : voir_ecran.`;
    if (effet)
      return `Aperçu de l'effet ouvert pour ${path.basename(abs)} (particules, rayons, traînées, lumières simulés). Il se met à jour à chaque enregistrement. Pour le regarder toi-même : voir_effet.`;
    if (estCinematique(abs))
      return `Aperçu de la cinématique ouvert pour ${path.basename(abs)} (vue « Film » 16:9 et vue libre). Il se met à jour à chaque enregistrement. Pour la regarder toi-même : voir_cinematique.`;
    if (estMecanique(abs))
      return `Mécanique ouverte pour ${path.basename(abs)} : l'utilisateur peut la jouer au clavier (clic dans la vue, ZQSD/WASD, Espace, touches des actions). Elle se met à jour à chaque enregistrement. Demande-lui ce qu'il en pense.`;
    return estAnimation(abs)
      ? `Aperçu de l'animation ouvert pour ${path.basename(abs)} (mannequin 3D, lecture, image par image). Il se met à jour tout seul à chaque enregistrement du fichier. Si l'aperçu affiche une erreur de format, l'utilisateur la voit : relis le skill animations-personnage. Tu ne vois pas cet aperçu : pour regarder l'animation toi-même, utilise voir_animation.`
      : `Aperçu 3D ouvert pour ${path.basename(abs)}. Il se met à jour tout seul à chaque enregistrement du fichier.`;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Dessins demandés à l'interface (planches d'animation, rendus d'aperçus) qui attendent leur réponse, par id. */
const dessinsEnAttente = new Map<string, (r: ResultatPlancheAnimation) => void>();
ipcMain.on('animation:planche-reponse', (_e, id: string, r: ResultatPlancheAnimation) => dessinsEnAttente.get(id)?.(r));
ipcMain.on('apercu:rendu-reponse', (_e, id: string, r: ResultatPlancheAnimation) => dessinsEnAttente.get(id)?.(r));

/**
 * Demande un dessin à l'interface (canal `canal`, même moteur three.js que les aperçus) et attend sa réponse `delai` ms
 * au plus. L'image est enregistrée comme les captures de Studio : le chat affiche la vignette de ce que l'agent a vu.
 */
async function dessinerParInterface(canal: string, donnees: unknown[], delai: number, projet: string, prefixe: string): Promise<ResultatPlancheAnimation> {
  const id = randomUUID();
  const r = await new Promise<ResultatPlancheAnimation>((ok) => {
    const minuteur = setTimeout(() => {
      dessinsEnAttente.delete(id);
      ok({ texte: `L’interface de Lupo n’a pas répondu (${delai / 1000} s).`, erreur: true });
    }, delai);
    dessinsEnAttente.set(id, (x) => {
      clearTimeout(minuteur);
      dessinsEnAttente.delete(id);
      ok(x);
    });
    envoyer(canal, id, ...donnees);
  });
  if (!r.image) return r;
  const dossier = path.join(projet, '.logiciel', 'captures');
  fs.mkdirSync(dossier, { recursive: true });
  const date = new Date();
  const sortie = path.join(dossier, `${prefixe}-${date.toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${date.getMilliseconds()}.jpg`);
  fs.writeFileSync(sortie, Buffer.from(r.image, 'base64'));
  rangerCaptures(dossier);
  return { ...r, texte: `${r.texte}\nImage enregistrée : ${sortie}` };
}

/** Outil voir_animation des agents : l'interface dessine la planche (three.js), Lupo l'enregistre pour le chat. */
export async function voirAnimation(projet: string, fichier: string, o: OptionsPlancheAnimation): Promise<ResultatPlancheAnimation> {
  const abs = dansProjet(path.resolve(projet, fichier));
  if (!fs.existsSync(abs)) return { texte: `Fichier introuvable : ${abs}`, erreur: true };
  if (!estAnimation(abs)) return { texte: 'voir_animation lit seulement les animations de personnage (.anim.json).', erreur: true };
  if (!etat.fenetre) return { texte: 'La fenêtre de Lupo est fermée.', erreur: true };
  return dessinerParInterface('animation:planche', [fs.readFileSync(abs, 'utf8'), o], 30_000, projet, 'animation');
}

/** Outils voir_ecran / voir_effet / voir_cinematique : l'interface dessine (même moteur que les aperçus), Lupo enregistre l'image. */
export async function rendreApercu(
  genre: DemandeRenduApercu['genre'],
  projet: string,
  fichier: string,
  options: Record<string, unknown>,
  verifier: (abs: string) => string | null,
): Promise<ResultatPlancheAnimation> {
  let abs: string;
  try {
    abs = dansProjet(path.resolve(projet, fichier));
  } catch (e) {
    return { texte: (e as Error).message, erreur: true };
  }
  if (!fs.existsSync(abs)) return { texte: `Fichier introuvable : ${abs}`, erreur: true };
  const refus = verifier(abs);
  if (refus) return { texte: refus, erreur: true };
  if (!etat.fenetre) return { texte: 'La fenêtre de Lupo est fermée.', erreur: true };
  const demande: DemandeRenduApercu = { genre, projet, fichier: abs, texte: fs.readFileSync(abs, 'utf8'), options };
  const r = await dessinerParInterface('apercu:rendu', [demande], 40_000, projet, genre);
  // Images que Roblox vérifie encore ou a refusées : l'aperçu montre la copie locale, le jeu ne les affichera pas.
  const alertes = avertissementsModeration(projet, demande.texte.match(/rbxassetid:\/\/\d+/g) ?? []);
  return alertes.length ? { ...r, texte: `${r.texte}\n${alertes.join('\n')}` } : r;
}

/** Miniature d'un écran (onglet Assets, carte de validation) : un téléphone, sans les commandes tactiles. */
export async function vignetteEcran(projet: string, fichier: string): Promise<string | undefined> {
  const r = await rendreApercu('ecran', projet, fichier, { appareils: ['telephone'], tactile: false }, () => null);
  return /Image enregistrée : (.+\.jpg)/.exec(r.texte)?.[1]?.trim();
}

/** Le fichier est-il une interface Roblox (`.model.json` dont la racine est un ScreenGui, une Frame…) ? */
export function estEcranFichier(abs: string): boolean {
  if (!estModeleJson(abs)) return false;
  try {
    const r = JSON.parse(fs.readFileSync(abs, 'utf8')) as Record<string, unknown>;
    const c = String(r.className ?? r.ClassName ?? '');
    const enfants = (r.children ?? r.Children) as Record<string, unknown>[] | undefined;
    return (
      /^(ScreenGui|SurfaceGui|BillboardGui|Frame|TextLabel|TextButton|TextBox|ImageLabel|ImageButton|ScrollingFrame|CanvasGroup)$/.test(c) ||
      (c === 'Folder' &&
        Array.isArray(enfants) &&
        enfants.some((e) => /^(ScreenGui|SurfaceGui|BillboardGui)$/.test(String(e?.className ?? e?.ClassName ?? ''))))
    );
  } catch {
    return false;
  }
}
