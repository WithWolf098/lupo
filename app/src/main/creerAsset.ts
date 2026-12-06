import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AssetProjet, DemandeCreation, OutilCreation, RevisionAsset, Style3D, TypeAssetProjet } from '../shared/api';
import type { InfosModelisation } from './blender';
import { ecrireScriptBlender } from './claude';
import { styleDuProjet, styleValide } from './styles3d';
import { envoyerModeleRoblox, idImageDuDecal } from './roblox';
import { debutFabrication, finFabrication, marquerValide } from './assets';
import { type ClesGeneration, type Resultat, clesDepuisEnv, genererImage, genererModele, genererSon, nomFichier } from './generateurs';
import { outil, ressource } from './chemins';
import { journaliser } from './journal';
import { cleRobloxCompte, clesServicesEnv, lireReglagesFichier } from './reglages';
import { binaireClaude, envClaude } from './compteClaude';
import { cleProjet, envoyer, etat } from './etat';

// ---------- Bouton « Créer » de l'onglet Assets (sans agent) ----------

/** Clés des générateurs activés dans les Réglages (comme celles données aux agents). */
export const clesGenerationReglages = (): ClesGeneration => clesDepuisEnv(clesServicesEnv(lireReglagesFichier()));

/** Fabrications lancées avec « Créer » (clé `projet|id`) : « Arrêter » les coupe. */
export const creations = new Map<string, AbortController>();

const STYLE_CREATION: Partial<Record<OutilCreation, string>> = {
  icone: 'Style : icône de jeu vidéo Roblox, un seul sujet centré, contours nets, couleurs vives, lisible en tout petit, sans texte.',
  miniature: 'Style : miniature (vignette) de jeu Roblox, scène accrocheuse et colorée, cadrage large, personnages expressifs, sans texte.',
};

export function creerAssetManuel(projet: string, d: DemandeCreation): { id: string; n: number } {
  const cles = clesGenerationReglages();
  const nom =
    String(d.nom ?? '')
      .trim()
      .slice(0, 60) || 'Asset';
  const description = String(d.description ?? '')
    .trim()
    .slice(0, 2000);
  const image = d.outil === 'modele' && d.image ? String(d.image) : undefined;
  if (!description && !image) throw new Error('Décris ce que tu veux créer.');
  const type: TypeAssetProjet = d.outil === 'modele' ? 'modele' : d.outil === 'bruitage' ? 'son' : d.outil === 'musique' ? 'musique' : 'image';
  // 3D : Meshy (clé) ou Blender (Claude écrit le script) ; sans choix, Meshy s'il est activé.
  const avecBlender = type === 'modele' && (d.service === 'blender' || (d.service !== 'meshy' && !cles.meshy));
  if (avecBlender) {
    if (image) throw new Error('Blender part d’un texte : choisis Meshy pour une image de départ.');
    if (!description) throw new Error('Décris le modèle à fabriquer.');
  } else if (type === 'modele' && !cles.meshy) throw new Error('Pour la 3D avec Meshy : active Meshy dans Réglages → Services.');
  if ((type === 'son' || type === 'musique') && !cles.elevenlabs) throw new Error('Pour les sons : active ElevenLabs dans Réglages → Services.');
  if (type === 'image' && !cles.openai && !cles.gemini) throw new Error('Pour les images : active OpenAI Images ou Google Gemini dans Réglages → Services.');
  const transparent = d.outil === 'icone' || (d.outil === 'image' && !!d.transparent);
  const choixImage = d.service === 'openai' || d.service === 'gemini' ? d.service : undefined;
  const service: 'openai' | 'gemini' | undefined =
    type !== 'image' ? undefined : choixImage && cles[choixImage] ? choixImage : transparent && cles.openai ? 'openai' : cles.gemini ? 'gemini' : 'openai';
  const outil = type === 'modele' ? (avecBlender ? 'blender' : 'meshy') : type === 'image' ? service! : 'elevenlabs';
  const demande: DemandeCreation = { ...d, nom, description, ...(type === 'modele' ? { service: avecBlender ? 'blender' : 'meshy' } : {}) };
  const { id, n } = debutFabrication(projet, {
    asset: d.asset,
    nom,
    type,
    outil,
    prompt: description || `Image de départ : ${image}`,
    qui: 'Toi',
    creation: demande,
  });

  const k = `${cleProjet(projet)}|${id}`;
  const arret = new AbortController();
  creations.set(k, arret);
  const etape = (t: string) => envoyer('assets:etape', projet, id, t);
  void (async () => {
    try {
      let r: Resultat;
      if (avecBlender) {
        r = await modeliserAvecBlender(projet, nom, description, styleValide(d.style) ? d.style : (styleDuProjet(projet) ?? undefined), arret.signal, etape);
      } else if (type === 'modele') {
        etape('Meshy démarre…');
        r = await genererModele(
          cles.meshy!,
          { projet, nom, description: description || undefined, image, textures: d.textures !== false, polygones: Number(d.polygones) || 8000 },
          arret.signal,
          etape,
        );
      } else if (type === 'image') {
        etape(`${service === 'openai' ? 'OpenAI' : 'Gemini'} dessine l’image…`);
        const style = STYLE_CREATION[d.outil];
        const format = d.outil === 'icone' ? 'carre' : d.outil === 'miniature' ? 'miniature' : (d.format ?? 'carre');
        r = await genererImage(
          cles,
          { projet, nom, description: style ? `${description}\n${style}` : description, format, transparent, nombre: 1, service },
          arret.signal,
        );
      } else {
        etape(`ElevenLabs compose ${type === 'musique' ? 'la musique' : 'le bruitage'}…`);
        r = await genererSon(
          cles.elevenlabs!,
          {
            projet,
            nom,
            type: type === 'musique' ? 'musique' : 'effet',
            description,
            duree: d.duree ? Number(d.duree) : undefined,
            instrumental: d.instrumental !== false,
          },
          arret.signal,
        );
      }
      finFabrication(projet, id, n, { fichier: r.fichiers[0], miniature: type === 'modele' ? r.fichiers[1] : undefined });
      marquerValide(projet, id, n);
    } catch (e) {
      finFabrication(projet, id, n, { erreur: (e as Error).message });
    } finally {
      creations.delete(k);
      etape('');
    }
  })();
  return { id, n };
}

/**
 * 3D « Blender » : Claude (Sonnet) écrit un script bpy, Blender sans fenêtre l'exécute et exporte le .glb dans Modeles/.
 * Si le script plante, Claude le corrige (2 essais de plus). Si le modèle est fabriqué mais que le contrôle
 * (verifier_modele.py : budget, sol, trous, normales, pièces qui flottent) trouve des défauts, Claude le corrige
 * une fois ; si cette correction plante, le premier modèle est gardé. Le script final est gardé à côté (.py) avec un .blend.
 */
async function modeliserAvecBlender(
  projet: string,
  nom: string,
  description: string,
  style: Style3D | undefined,
  signal: AbortSignal,
  etape: (t: string) => void,
): Promise<Resultat> {
  if (!(await etat.blender.chemin())) throw new Error('Blender est introuvable sur ce PC : installe-le (blender.org) ou indique son chemin dans les Réglages.');
  const dossier = path.join(projet, 'Modeles');
  fs.mkdirSync(dossier, { recursive: true });
  const base = nomFichier(nom, 'modele_blender');
  let glb = path.join(dossier, `${base}.glb`);
  for (let i = 2; fs.existsSync(glb); i++) glb = path.join(dossier, `${base}-${i}.glb`);
  const fichierScript = glb.replace(/\.glb$/i, '.py');
  const resultat = (infos: InfosModelisation): Resultat => {
    const taille = infos.taille ? `, ${infos.taille.join(' × ')} studs` : '';
    const reste = infos.problemes?.length ? `\nÀ vérifier : ${infos.problemes.join(' ; ')}` : '';
    return { fichiers: [glb], images: [], texte: `Modèle Blender : ${infos.objets} objet(s), ${infos.triangles} triangles${taille}.${reste}` };
  };
  let precedent: { script: string; erreur?: string; problemes?: string[] } | undefined;
  let premier: { script: string; infos: InfosModelisation } | undefined; // modèle réussi mais avec des défauts
  let plantages = 0;
  while (plantages < 3) {
    etape(!precedent ? 'Claude écrit le script Blender…' : precedent.problemes ? 'Claude corrige les défauts trouvés…' : `Claude corrige le script (essai ${plantages + 1}/3)…`);
    const { script } = await ecrireScriptBlender({ cwd: projet, env: envClaude(), binaire: binaireClaude(), description, style, precedent, signal });
    fs.writeFileSync(fichierScript, script);
    etape('Blender modélise…');
    try {
      const infos = await etat.blender.modeliser(fichierScript, glb, signal);
      if (premier || !infos.problemes?.length) return resultat(infos);
      // Pas de ligne dans le journal : toute ligne allume l'alerte rouge, et une correction est normale.
      premier = { script, infos };
      precedent = { script, problemes: infos.problemes };
    } catch (e) {
      if (signal.aborted) throw new Error('Arrêté par l’utilisateur.');
      const erreur = (e as Error).message.slice(0, 1500);
      journaliser('main', 'avertissement', `Créer (Blender), essai raté : ${erreur}`);
      if (premier) {
        // La correction a planté avant l'export : le .glb et le .blend du premier modèle sont intacts.
        fs.writeFileSync(fichierScript, premier.script);
        return resultat(premier.infos);
      }
      precedent = { script, erreur };
      plantages++;
    }
  }
  throw new Error(`Blender n’a pas réussi à fabriquer le modèle après 3 essais. ${precedent?.erreur ?? ''}`.trim());
}

/** Id de l'image d'un Decal téléchargé en .rbxm binaire (lu par Lune). */
export async function imageDuDecalBinaire(octets: Buffer): Promise<string | undefined> {
  const f = path.join(os.tmpdir(), `lupo-decal-${randomUUID()}.rbxm`);
  fs.writeFileSync(f, octets);
  try {
    return await new Promise<string | undefined>((res) =>
      execFile(outil('lune.exe'), ['run', ressource('decal.luau'), f], { windowsHide: true, timeout: 30_000 }, (_err, stdout) => {
        const m = /IMAGE (\d+)/.exec(String(stdout));
        res(m?.[1]);
      }),
    );
  } finally {
    fs.rmSync(f, { force: true });
  }
}

/** Onglet Assets : publie une révision validée (modèle → FBX par Blender, image → Decal, son → Audio). null = pas de clé. */
export async function publierRevisionRoblox(
  projet: string,
  a: AssetProjet,
  rev: RevisionAsset,
  etape: (texte: string) => void,
): Promise<{ id: string; image?: string; note?: string } | null> {
  const cle = cleRobloxCompte();
  if (!cle) return null;
  if (!rev.fichier) throw new Error('Fichier de la révision introuvable.');
  const fichier = path.join(projet, ...rev.fichier.split('/'));
  if (!fs.existsSync(fichier)) throw new Error('Fichier de la révision introuvable (supprimé ?).');
  if (a.type === 'image') {
    const id = await envoyerModeleRoblox(cle, fichier, a.nom, etape, { genre: 'Decal' });
    // L'id du Decal ne marche pas dans une ImageLabel : on retrouve celui de l'image.
    etape('Recherche de l’id de l’image…');
    try {
      return { id, image: await idImageDuDecal(cle, id, imageDuDecalBinaire) };
    } catch (e) {
      return { id, note: (e as Error).message };
    }
  }
  if (a.type !== 'modele') return { id: await envoyerModeleRoblox(cle, fichier, a.nom, etape, { genre: 'Audio' }) };
  let fbx = fichier;
  if (path.extname(fichier).toLowerCase() !== '.fbx') {
    fbx = path.join(path.dirname(fichier), `r${rev.n}_export`, `${a.id}.fbx`);
    etape('Blender exporte le FBX (et cuit les shaders cartoon)…');
    await etat.blender.exporterFbx(fichier, fbx);
  }
  // Déjà publié : nouvelle version du même modèle (même id) ; si Roblox refuse, nouveau modèle.
  if (a.roblox?.id) {
    try {
      return { id: await envoyerModeleRoblox(cle, fbx, a.nom, etape, { remplacer: a.roblox.id }) };
    } catch (e) {
      if (!/Impossible de mettre à jour/.test((e as Error).message)) throw e;
    }
  }
  return { id: await envoyerModeleRoblox(cle, fbx, a.nom, etape) };
}
