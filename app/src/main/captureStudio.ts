// Captures de Roblox Studio pour les agents (outils studio_capture et studio_rafale).
//
// Un plugin Roblox ne peut pas photographier l'écran : c'est Lupo qui photographie la fenêtre de
// Studio, avec un petit assistant PowerShell (ressources/capture.ps1, PrintWindow) lancé une fois
// puis gardé ouvert. Le plugin, lui, cadre la caméra, cache la sélection et pose 4 carrés magenta
// aux coins de la vue 3D : Lupo les cherche sur une première photo pour savoir où découper.
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StudioConnecte } from '../shared/api';
import { ressource } from './chemins';
import { journaliser } from './journal';
import { pause } from './outils';
import { lireJeu } from './placeRoblox';
import { lirePlaces } from './placesProjet';
import { envoyerAuStudio, etatStudio, partieEnCours } from './pluginStudio';
import { etatSynchro } from './synchroCode';

export const VUES = ['face', 'dos', 'gauche', 'droite', 'dessus', 'trois_quarts'] as const;
export type Vue = (typeof VUES)[number];

export interface OptionsCapture {
  /** Chemin d'un objet (« Workspace.Carte.Tour ») : la caméra le cadre. */
  cible?: string;
  /** Angles de la cible (plusieurs = une image par angle dans la planche). */
  vues?: Vue[];
  /** Recul de la caméra (1 = l'objet remplit l'image, 2 = deux fois plus loin). */
  recul?: number;
  /** Rafale : nombre d'images prises sur `duree` secondes. */
  images?: number;
  duree?: number;
  /** Attente (s) avant la première image. */
  delai?: number;
  /** Laisser la caméra sur la cible après la capture (sinon elle revient où elle était). */
  garderVue?: boolean;
  /** Rafale seulement (mode édition) : Luau lancé au début de la rafale (animation, tween…), place
   *  remise comme avant à la fin (enregistrement annulé). */
  code?: string;
  /** Projet à plusieurs places : le Studio de cette place. */
  place?: string;
}

/** Résultat de la rafale avec code, renvoyé par le plugin (étape « arreter »). */
interface FinRafale {
  sortie?: string[];
  erreur?: string;
  encore?: boolean;
  interrompue?: string;
  horsCadre?: number;
  reculConseille?: number;
}

const virgule = (n: number, d = 1) => n.toFixed(d).replace('.', ',');

function texteFinRafale(f: FinRafale | undefined, delai: number): string[] {
  if (!f) return ['⚠ Le résultat du code n’est pas revenu (la place a quand même été remise comme avant).'];
  const l = ['Code lancé au début de la rafale ; la place a été remise comme avant à la fin (rien n’est gardé).'];
  if (f.interrompue) l.push(`⚠ Rafale coupée avant la fin (${f.interrompue}) : les dernières images peuvent montrer la place remise.`);
  if (f.erreur) l.push(`⛔ Erreur dans le code :\n${f.erreur}`);
  if (f.encore) l.push('Le code tournait encore à la fin de la rafale (arrêté).');
  if (f.sortie?.length) l.push(`Sortie du code :\n${f.sortie.join('\n')}`);
  if (f.horsCadre !== undefined) {
    const t = Math.max(0, f.horsCadre - delai);
    l.push(`⚠ La cible est sortie de l’image (vers ${virgule(t)} s) : relance avec recul = ${f.reculConseille ?? 2} pour la voir en entier.`);
  }
  return l;
}

export interface ResultatCapture {
  texte: string;
  fichier: string;
  /** JPEG en base64. */
  image: string;
}

const LARGEUR_MAX = 1568; // au-delà, Claude réduit l'image de toute façon
const HAUTEUR_PLANCHE = 1250;
const GARDER = 30; // captures gardées dans .logiciel/captures

// ---------- l'assistant PowerShell ----------

interface Aide {
  proc: ChildProcess;
  pret: Promise<void>;
  attente: Map<number, { ok: (r: Record<string, unknown>) => void; ko: (e: Error) => void }>;
}

let aide: Aide | null = null;
let compteur = 0;

function lancerAide(): Aide {
  const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ressource('capture.ps1')], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const a: Aide = { proc, pret: Promise.resolve(), attente: new Map() };
  let tampon = '';
  let erreurs = '';
  let signalerPret: () => void = () => {};
  let echecDemarrage: (e: Error) => void = () => {};
  a.pret = new Promise((ok, ko) => {
    signalerPret = ok;
    echecDemarrage = ko;
  });
  proc.stdout!.setEncoding('utf8');
  proc.stdout!.on('data', (d: string) => {
    tampon += d;
    let i: number;
    while ((i = tampon.indexOf('\n')) >= 0) {
      const ligne = tampon.slice(0, i).trim();
      tampon = tampon.slice(i + 1);
      if (!ligne) continue;
      try {
        const r = JSON.parse(ligne) as Record<string, unknown>;
        if (r.pret) {
          signalerPret();
          continue;
        }
        const w = a.attente.get(Number(r.id));
        if (!w) continue;
        a.attente.delete(Number(r.id));
        if (r.ok) w.ok(r);
        else w.ko(new Error(String(r.erreur ?? 'erreur inconnue')));
      } catch {
        // ligne parasite (avertissement PowerShell) : ignorée
      }
    }
  });
  proc.stderr!.setEncoding('utf8');
  proc.stderr!.on('data', (d: string) => (erreurs = (erreurs + d).slice(-2000)));
  const fin = (e: Error) => {
    if (aide === a) aide = null;
    echecDemarrage(e);
    for (const w of a.attente.values()) w.ko(e);
    a.attente.clear();
  };
  proc.on('error', (e) => fin(new Error(`Assistant de capture : ${e.message}`)));
  proc.on('exit', (code) => {
    if (code) journaliser('main', 'capture', `assistant arrêté (code ${code}) : ${erreurs.trim()}`);
    fin(new Error(`L'assistant de capture s'est arrêté${erreurs.trim() ? ` : ${erreurs.trim().split('\n')[0]}` : ''}.`));
  });
  return a;
}

/** JSON sans caractères non ASCII (PowerShell 5.1 lit l'entrée dans la page de code du système). */
const jsonAscii = (o: unknown) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

async function demander(op: string, donnees: Record<string, unknown> = {}, delai = 20_000): Promise<Record<string, unknown>> {
  aide ??= lancerAide();
  const a = aide;
  await a.pret;
  const id = ++compteur;
  return new Promise((ok, ko) => {
    const minuteur = setTimeout(() => {
      a.attente.delete(id);
      ko(new Error('L’assistant de capture ne répond plus.'));
    }, delai);
    a.attente.set(id, {
      ok: (r) => (clearTimeout(minuteur), ok(r)),
      ko: (e) => (clearTimeout(minuteur), ko(e)),
    });
    a.proc.stdin!.write(`${jsonAscii({ ...donnees, id, op })}\n`);
  });
}

/** À la fermeture de Lupo. */
export function arreterCapture(): void {
  aide?.proc.kill();
  aide = null;
}

// ---------- quel Studio ? ----------

/**
 * Studio relié au projet (synchro), sinon celui de la place du jeu relié, sinon le seul ouvert.
 * `place` (projet à plusieurs places) : le Studio de cette place, ou une erreur s'il n'est pas ouvert.
 */
export function choisirStudio(projet?: string, place?: string): StudioConnecte | null {
  const studios = etatStudio().studios;
  if (projet && place?.trim()) {
    const p = place.trim().toLowerCase();
    const places = lirePlaces(projet);
    if (!places) throw new Error(`Ce projet n'a qu'une place : retire le paramètre « place ».`);
    const connue = places.find((x) => x.nom.toLowerCase() === p);
    if (!connue) throw new Error(`Place « ${place} » inconnue. Places du projet : ${places.map((x) => x.nom).join(', ')}.`);
    const lien = etatSynchro(projet).studios.find((s) => s.place === connue.nom);
    const st =
      (lien && studios.find((s) => s.session === lien.session)) ?? (connue.placeId !== '0' ? studios.find((s) => s.placeId === connue.placeId) : undefined);
    if (st) return st;
    throw new Error(
      `Aucun Studio n'est ouvert sur la place « ${connue.nom} ». Demande à l'utilisateur de l'ouvrir dans Studio (puis de la choisir dans le menu « Synchro » de Lupo si Lupo ne la reconnaît pas).`,
    );
  }
  if (projet) {
    const lies = new Set(etatSynchro(projet).studios.map((s) => s.session));
    const relie = studios.find((s) => lies.has(s.session));
    if (relie) return relie;
    const placeJeu = lireJeu(projet)?.placeId;
    const duJeu = placeJeu ? studios.find((s) => s.placeId === placeJeu) : undefined;
    if (duJeu) return duJeu;
  }
  if (studios.length === 1) return studios[0];
  if (studios.length > 1) {
    throw new Error(
      `Plusieurs Studios sont ouverts (${studios.map((s) => `« ${s.nom} »`).join(', ')}) et aucun n'est relié à ce projet. Demande à l'utilisateur de relier le bon avec le bouton « Synchro » de Lupo, ou de fermer les autres.`,
    );
  }
  return null; // pas de plugin connecté : on photographie quand même la fenêtre s'il n'y en a qu'une
}

/** Fenêtres de Studio possibles, la plus probable d'abord (le titre montre le nom de l'expérience, pas toujours celui de la place). */
async function fenetresCandidates(studio: StudioConnecte | null): Promise<{ h: number; titre: string; score: number }[]> {
  const r = await demander('fenetres');
  const fenetres = ((r.fenetres as string[]) ?? []).map((l) => {
    const [h, ...titre] = l.split('\t');
    return { h: Number(h), titre: titre.join('\t') };
  });
  if (!fenetres.length) throw new Error("Roblox Studio n'est pas ouvert. Demande à l'utilisateur d'ouvrir la place du jeu dans Studio.");
  const score = (t: string) => (studio && t.startsWith(`${studio.nom} - `) ? 2 : studio && t.includes(studio.nom) ? 1 : 0);
  return fenetres.map((f) => ({ ...f, score: score(f.titre) })).sort((a, b) => b.score - a.score);
}

// ---------- capture ----------

const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Zone de la vue 3D, par fenêtre et par taille de fenêtre (resservie quand la marque est invisible, ex. pendant un test). */
const zones = new Map<string, number[]>();

/** Nombre de colonnes : les plus grandes images possibles sans dépasser la hauteur voulue. */
function colonnesPour(n: number, rapport: number): number {
  for (let c = 1; c <= n; c++) {
    const largeur = (LARGEUR_MAX - (c - 1) * 4) / c;
    if (Math.ceil(n / c) * (largeur / rapport) <= HAUTEUR_PLANCHE) return c;
  }
  return n;
}

/** Garde seulement les captures les plus récentes (aussi pour les planches d'animation). */
export function ranger(dossier: string): void {
  try {
    const l = fs
      .readdirSync(dossier)
      .filter((f) => f.endsWith('.jpg'))
      .map((f) => ({ f, t: fs.statSync(path.join(dossier, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const { f } of l.slice(GARDER)) fs.rmSync(path.join(dossier, f), { force: true });
  } catch {
    // sans importance
  }
}

let file: Promise<unknown> = Promise.resolve();

/** Une capture à la fois (deux agents ne se disputent pas la caméra). */
export function capturerStudio(projet: string | undefined, o: OptionsCapture, dossier: string): Promise<ResultatCapture> {
  const suite = file.then(() => capturer(projet, o, dossier));
  file = suite.catch(() => {});
  return suite;
}

async function capturer(projet: string | undefined, o: OptionsCapture, dossier: string): Promise<ResultatCapture> {
  const studio = choisirStudio(projet, o.place);
  const plugin = !!studio?.aJour;
  if (o.cible && !studio)
    throw new Error("Le plugin Lupo n'est pas connecté à Studio : impossible de cadrer une cible. Une capture sans cible reste possible.");
  if (o.cible && !plugin)
    throw new Error(
      "Le plugin Lupo de ce Studio est ancien (Lupo a été mis à jour) : demande à l'utilisateur de redémarrer Studio. Une capture sans cible reste possible.",
    );
  // Pendant un Play, la vue affichée est celle de la partie : c'est sa copie du plugin qui cadre.
  const partie = plugin ? partieEnCours(studio!) : undefined;
  const sessionCapture = partie ?? studio?.session ?? '';

  const vues = o.cible ? (o.vues?.length ? o.vues.slice(0, 6) : ['trois_quarts' as Vue]) : [];
  const rafale = vues.length <= 1 && (o.images ?? 1) > 1;
  const n = rafale ? borner(Math.round(o.images ?? 8), 2, 16) : Math.max(1, vues.length);
  const duree = borner(o.duree ?? 2, 0.2, 10);
  const intervalle = rafale ? Math.max(60, Math.round((duree * 1000) / (n - 1))) : 0;
  const code = rafale && o.code?.trim() ? o.code : undefined;
  if (code) {
    if (!plugin)
      throw new Error(
        !studio
          ? "Le plugin Lupo n'est pas connecté à Studio : impossible de lancer le code de la rafale."
          : "Le plugin Lupo de ce Studio est ancien (Lupo a été mis à jour) : demande à l'utilisateur de redémarrer Studio.",
      );
    if (partie)
      throw new Error(
        "Une partie (Play) est en cours dans Studio : l'option « code » ne marche qu'en mode édition. Prends la rafale sans code (l'action doit se déclencher dans la partie), ou demande à l'utilisateur d'arrêter le Play.",
      );
  }
  // Avec du code, ça bouge : un peu plus de recul par défaut (la cible est vérifiée pendant la rafale).
  const recul = o.recul ?? (code && o.cible ? 1.5 : undefined);

  let candidats = await fenetresCandidates(studio);
  // Sans le plugin, pas de marque pour reconnaître la fenêtre : il faut en être sûr autrement.
  if (!plugin && candidats.length > 1) {
    if (!candidats[0].score)
      throw new Error(
        `Plusieurs Studios sont ouverts (${candidats.map((f) => `« ${f.titre} »`).join(', ')}) : impossible de savoir lequel photographier sans le plugin Lupo.`,
      );
    candidats = candidats.slice(0, 1);
  }
  // Une fenêtre réduite ne se dessine plus : remise à l'écran sans prendre la main (puis re-réduite à la fin).
  const reduites: number[] = [];
  for (const f of candidats) if ((await demander('montrer', { h: f.h })).reduite) reduites.push(f.h);
  if (reduites.length) await pause(700); // le temps que Studio se redessine
  const avertissements: string[] = [];
  let cadre: string | undefined;
  let commence = false;
  try {
    // 1. Le plugin cadre et pose la marque ; Lupo repère la vue 3D (et la bonne fenêtre s'il y a plusieurs Studios).
    if (plugin) {
      const r = await envoyerAuStudio(sessionCapture, 'capture', { etape: 'debut', cible: o.cible, vue: vues[0], recul }, 20_000);
      commence = true;
      if (!r.ok) throw new Error(((r.erreurs as string[]) ?? []).join('\n') || 'Le plugin a refusé la capture.');
      cadre = r.cible as string | undefined;
    }
    let h = candidats[0].h;
    let m: number[] = [];
    for (const f of candidats) {
      m = (await demander('marque', { h: f.h })).zone as number[];
      h = f.h;
      if (m.length === 6) break;
    }
    if (m.length !== 6 && candidats.length > 1) {
      throw new Error(
        `Plusieurs Studios sont ouverts et la vue de « ${studio!.nom} » n'a pas été trouvée (test Play en cours ?). Demande à l'utilisateur de fermer les autres Studios.`,
      );
    }
    for (const r of reduites.filter((x) => x !== h)) await demander('reduire', { h: r }).catch(() => {});
    const etaitReduite = reduites.includes(h);
    reduites.length = 0;
    if (etaitReduite) reduites.push(h);
    const cleZone = `${h}:${m.at(-2)}x${m.at(-1)}`;
    let zone = m.length === 6 ? m : zones.get(cleZone);
    if (m.length === 6) zones.set(cleZone, m);
    if (!zone) {
      zone = [0, 0, 0, 0];
      avertissements.push(
        !studio
          ? 'Plugin Lupo non connecté : fenêtre entière.'
          : !plugin
            ? 'Plugin Lupo pas à jour dans ce Studio (il faut redémarrer Studio) : fenêtre entière.'
            : 'Vue 3D non repérée (test en cours ?) : fenêtre entière.',
      );
    }
    if (plugin) await envoyerAuStudio(sessionCapture, 'capture', { etape: 'sans_marque' }, 20_000);

    // 2. Les photos.
    const rapport = zone[2] && zone[3] ? zone[2] / zone[3] : Number(m.at(-2)) / Number(m.at(-1));
    const colonnes = n === 1 ? 1 : colonnesPour(n, rapport);
    const largeur = n === 1 ? LARGEUR_MAX : Math.floor((LARGEUR_MAX - (colonnes - 1) * 4) / colonnes);
    const prise = { h, x: zone[0], y: zone[1], l: zone[2], t: zone[3], largeur };
    const delai = o.delai ? borner(o.delai, 0, 10) : 0;
    let finRafale: string[] = [];
    if (code) {
      const r = await envoyerAuStudio(sessionCapture, 'capture', { etape: 'lancer', code, surveiller: !!cadre }, 20_000);
      if (!r.ok) throw new Error(((r.erreurs as string[]) ?? []).join('\n') || 'Le plugin a refusé de lancer le code.');
    }
    if (delai) await pause(delai * 1000);
    const etiquettes: string[] = [];
    if (rafale) {
      await demander('capturer', { ...prise, n, intervalle }, 30_000 + n * intervalle);
      for (let i = 0; i < n; i++) etiquettes.push(`${i + 1} · ${((i * intervalle) / 1000).toFixed(2).replace('.', ',')} s`);
      if (code) {
        const r = await envoyerAuStudio(sessionCapture, 'capture', { etape: 'arreter' }, 20_000);
        finRafale = texteFinRafale(r.rafale as FinRafale | undefined, delai);
      }
    } else {
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          const r = await envoyerAuStudio(sessionCapture, 'capture', { etape: 'vue', cible: o.cible, vue: vues[i], recul }, 20_000);
          if (!r.ok) avertissements.push(...((r.erreurs as string[]) ?? []));
        }
        await demander('capturer', { ...prise, n: 1, intervalle: 0 });
        etiquettes.push(n > 1 ? `${i + 1} · ${vues[i].replace('_', ' ')}` : '');
      }
    }

    // 3. La planche.
    fs.mkdirSync(dossier, { recursive: true });
    const date = new Date();
    const nom = `${rafale ? 'rafale' : 'capture'}-${date.toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${date.getMilliseconds()}.jpg`;
    const fichier = path.join(dossier, nom);
    const taille = (await demander('planche', { fichier, colonnes, etiquettes })).taille as number[];
    ranger(dossier);

    const quoi = rafale
      ? `Rafale de ${n} images sur ${((intervalle * (n - 1)) / 1000).toFixed(1).replace('.', ',')} s (une toutes les ${intervalle} ms), numérotées de gauche à droite puis de haut en bas : ${etiquettes.map((e) => e.replace(' · ', ' = ')).join(', ')}.`
      : n > 1
        ? `${n} vues (${vues.join(', ')}).`
        : 'Capture de la vue 3D.';
    return {
      texte: [
        quoi,
        partie
          ? cadre
            ? `Partie (Play) en cours : cible cadrée (${cadre}), puis caméra rendue au joueur.`
            : 'Partie (Play) en cours : vue actuelle de la partie (sans cadrage).'
          : cadre
            ? `Cible cadrée : ${cadre}${o.garderVue ? ' (caméra laissée sur la cible)' : ' (caméra remise où elle était)'}.`
            : 'Vue actuelle de Studio (sans cadrage).',
        studio ? `Studio : « ${studio.nom} ».` : '',
        ...finRafale,
        ...avertissements,
        `Image enregistrée : ${fichier} (${taille[0]}×${taille[1]})`,
      ]
        .filter(Boolean)
        .join('\n'),
      fichier,
      image: fs.readFileSync(fichier).toString('base64'),
    };
  } catch (e) {
    await demander('vider').catch(() => {});
    throw e;
  } finally {
    if (commence) await envoyerAuStudio(sessionCapture, 'capture', { etape: 'fin', garder: !!o.garderVue }, 20_000).catch(() => {});
    for (const h of reduites) await demander('reduire', { h }).catch(() => {});
  }
}
