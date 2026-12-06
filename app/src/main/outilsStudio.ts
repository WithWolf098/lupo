// Outils Studio des agents (étape 4 du plugin) : arbre du jeu, sortie (logs), code exécuté dans
// Studio, playtest avec verdict « réussi » / « raté ». Tout passe par le plugin Lupo
// (commandes `arbre`, `logs`, `code`, `playtest` de ressources/plugin-studio/Lupo.luau).
import { randomUUID } from 'node:crypto';
import type { StudioConnecte } from '../shared/api';
import { choisirStudio } from './captureStudio';
import { type LigneLog, envoyerAuStudio, partieEnCours } from './pluginStudio';
import {
  DOSSIER_TESTS,
  EXTENSION_SCENARIO,
  type ScenarioPret,
  appareilStudio,
  dureeEstimee,
  enregistrerScenario,
  estTous,
  lireScenario,
  listerScenarios,
  noterResultat,
  preparerScenario,
} from './scenarios';
import { etatSynchro } from './synchroCode';
import { noterBilan } from './bilanJeu';
import { pause } from './outils';

/** Studio du projet, avec un plugin à jour (sinon une erreur lisible par l'agent). */
function studioPret(projet: string, place?: string): StudioConnecte {
  const s = choisirStudio(projet, place);
  if (!s)
    throw new Error(
      "Roblox Studio n'est pas connecté à Lupo. Demande à l'utilisateur d'ouvrir la place du jeu dans Studio (le plugin Lupo se connecte tout seul).",
    );
  if (!s.aJour) throw new Error("Le plugin Lupo de ce Studio est ancien (Lupo a été mis à jour) : demande à l'utilisateur de redémarrer Studio.");
  return s;
}

function erreurDe(r: Record<string, unknown>): Error {
  const e = Array.isArray(r.erreurs) ? (r.erreurs as unknown[]).map(String).join('\n') : '';
  return new Error(e || String(r.erreur ?? 'Studio a renvoyé une erreur.'));
}

const ICONES: Record<LigneLog['n'], string> = { sortie: '', info: 'ℹ ', avert: '⚠ ', erreur: '⛔ ' };

// ---------- arbre ----------

export interface OptionsArbre {
  chemin?: string;
  profondeur?: number;
  details?: boolean;
  max?: number;
  place?: string;
}

export async function arbreStudio(projet: string, o: OptionsArbre): Promise<string> {
  const s = studioPret(projet, o.place);
  const r = await envoyerAuStudio(s.session, 'arbre', { chemin: o.chemin, profondeur: o.profondeur, details: o.details, max: o.max });
  if (!r.ok) throw erreurDe(r);
  const lignes = (r.lignes as string[]) ?? [];
  const fin = r.coupe ? `\n… coupé à ${r.objets} objets : précise un « chemin » ou baisse la « profondeur ».` : '';
  return `Arbre de « ${s.nom} »${o.chemin ? ` depuis ${o.chemin}` : ''} (« (+N enfants) » = pas déplié, « ×N » = N objets identiques) :\n${lignes.join('\n')}${fin}`;
}

// ---------- logs ----------

export interface OptionsLogs {
  niveau?: 'tout' | 'avertissements' | 'erreurs';
  nombre?: number;
  filtre?: string;
  place?: string;
}

const heure = (t: number) => new Date(t * 1000).toLocaleTimeString('fr-FR');

export async function logsStudio(projet: string, o: OptionsLogs): Promise<string> {
  const s = studioPret(projet, o.place);
  const demande = { niveau: o.niveau ?? 'tout', nombre: o.nombre, filtre: o.filtre };
  const pour = `${o.niveau && o.niveau !== 'tout' ? ` (niveau ${o.niveau})` : ''}${o.filtre ? ` pour « ${o.filtre} »` : ''}`;

  // Pendant un Play lancé par l'utilisateur, la sortie utile est celle de la partie (serveur + client),
  // pas celle du mode édition : la copie serveur du plugin la lit et demande celle du client.
  const partie = partieEnCours(s);
  if (partie) {
    try {
      const r = await envoyerAuStudio(partie, 'logs', demande, 20_000);
      if (r.ok) {
        const serveur = ((r.lignes as LigneLog[]) ?? []).map((l) => ({ ...l, c: false }));
        const client = Array.isArray(r.client) ? (r.client as LigneLog[]).map((l) => ({ ...l, c: true })) : null;
        const max = Math.min(400, Math.max(1, o.nombre ?? 60));
        // Tri stable par l'heure : à heure égale, l'ordre de chaque sortie est gardé.
        const lignes = [...serveur, ...(client ?? [])].sort((a, b) => a.t - b.t).slice(-max);
        const sansClient = client ? '' : '\n(Sortie du client indisponible : pas de joueur dans la partie, ou le client ne répond pas.)';
        if (!lignes.length) return `Partie (Play) en cours : rien dans la sortie${pour}.${sansClient}`;
        return `Sortie de la partie (Play) en cours dans Studio, serveur + client (${lignes.length} dernière(s) ligne(s)) :\n${lignes
          .map((l) => `[${heure(l.t)} ${l.c ? 'client' : 'serveur'}] ${ICONES[l.n]}${l.m}`)
          .join('\n')}${sansClient}`;
      }
    } catch {
      // Partie finie entre-temps : sortie du mode édition.
    }
  }

  const r = await envoyerAuStudio(s.session, 'logs', demande);
  if (!r.ok) throw erreurDe(r);
  const lignes = (r.lignes as LigneLog[]) ?? [];
  if (!lignes.length) return `Rien dans la sortie de Studio${pour}.`;
  return `Sortie de Studio (${lignes.length} dernière(s) ligne(s) sur ${r.total}, mode édition ; la sortie d'un playtest est dans le résultat de studio_playtest) :\n${lignes.map((l) => `[${heure(l.t)}] ${ICONES[l.n]}${l.m}`).join('\n')}`;
}

// ---------- code ----------

export async function codeStudio(projet: string, code: string, delai?: number, place?: string): Promise<string> {
  const s = studioPret(projet, place);
  const d = Math.min(300, Math.max(1, delai ?? 30));
  const r = await envoyerAuStudio(s.session, 'code', { code, delai: d }, (d + 30) * 1000);
  if (r.erreurs) throw erreurDe(r);
  const sortie = (r.sortie as string[]) ?? [];
  const retour = (r.retour as string[]) ?? [];
  const parties = [
    r.ok ? `Code exécuté dans Studio (${Number(r.duree ?? 0).toFixed(2)} s). L'utilisateur peut l'annuler avec Ctrl+Z.` : `Erreur :\n${r.erreur}`,
  ];
  // Le code tourne dans la place d'édition : pendant un Play, la partie ouverte ne le voit pas.
  if (partieEnCours(s))
    parties.push(
      '⚠ Une partie (Play) est en cours dans Studio : ce code a changé la place d’édition (gardé), pas la partie ouverte. Il faut arrêter puis relancer le Play pour le voir.',
    );
  if (sortie.length) parties.push(`Sortie :\n${sortie.join('\n')}`);
  if (retour.length) parties.push(`Renvoie : ${retour.join(', ')}`);
  if (!r.ok) throw new Error(parties.join('\n\n'));
  return parties.join('\n\n');
}

// ---------- vérification de la map ----------

export const VERIFS_MAP = [
  'faces',
  'fentes',
  'doublons',
  'flottantes',
  'articulations',
  'apparitions',
  'perdues',
  'collisions',
  'passages',
  'trous',
  'marches',
  'portes',
  'performance',
] as const;
export type VerifMap = (typeof VERIFS_MAP)[number];

export interface OptionsVerifMap {
  cible?: string;
  verifications?: VerifMap[];
  /** Écart maximum entre deux faces pour qu'elles scintillent (studs, défaut 0,02). */
  tolerance?: number;
  /** Écart maximum signalé pour une pièce qui flotte près d'une autre (studs, défaut 3). */
  ecartMax?: number;
  selectionner?: boolean;
  place?: string;
}

type Pos = [number, number, number];
interface Superposee {
  a: string;
  b: string;
  petite: string;
  faces: string[];
  aire: number;
  ecart: number;
  double: boolean;
  pos: Pos;
}
interface Flottante {
  nom: string;
  pieces: number;
  ecart: number;
  direction: string;
  voisin: string;
  pos: Pos;
}
interface Articulation {
  nom: string;
  classe: string;
  probleme: string;
}
interface Libre {
  nom: string;
  pieces: number;
  pos: Pos;
}
interface Apparition {
  nom: string;
  probleme: string;
  pos: Pos;
}
interface Doublon {
  noms: string[];
  nombre: number;
  memeAspect: boolean;
  pos: Pos;
}
interface Perdue {
  nom: string;
  pieces: number;
  probleme: string;
  pos: Pos;
}
interface Collision {
  nom: string;
  type: 'bloque' | 'sol' | 'mur';
  taille: Pos;
  pos: Pos;
}
interface Passage {
  type: 'plafond' | 'etroit' | 'marche';
  valeur: number;
  aire: number;
  pos: Pos;
  zone: Pos;
}
interface Trou {
  taille: [number, number];
  aire: number;
  pos: Pos;
}
interface Marches {
  nom: string;
  marches: number;
  probleme: string;
  pos: Pos;
}
interface Fente {
  a: string;
  b: string;
  type: 'joint' | 'fente';
  ecart: number;
  longueur: number;
  epaisseur: number;
  pos: Pos;
}
interface Porte {
  hauteur: number;
  largeur: number;
  aire: number;
  pos: Pos;
}
interface Deplacements {
  pas: number;
  depart: 'spawn' | 'bord' | 'zone';
  spawns: number;
  praticable: number;
  colonnes: number;
}
interface Exemples {
  total: number;
  exemples: { nom: string; nombre: number }[];
}
interface Perf {
  ombres?: Exemples;
  minuscules?: Exemples;
  precise?: Exemples;
  decor?: Exemples;
  toucher?: Exemples;
  gros?: { nom: string; pieces: number }[];
  lumieres?: { total: number; zones: { pos: Pos; nombre: number }[] };
}

const FACES: Record<string, string> = { Top: 'dessus', Bottom: 'dessous', Front: 'avant', Back: 'arrière', Left: 'gauche', Right: 'droite' };
const pos = (p: Pos) => `(${p.map((x) => Number(x.toFixed(1))).join(', ')})`;
const studs = (x: number) => `${Number(x.toFixed(x < 0.1 ? 3 : 2)).toLocaleString('fr-FR')} stud${x >= 2 ? 's' : ''}`;
const MAX_LIGNES = 30;

function liste<T>(titre: string, total: number, elements: T[], ligne: (e: T) => string, conseil: string): string {
  const lignes = elements.slice(0, MAX_LIGNES).map((e) => `- ${ligne(e)}`);
  const reste = total - lignes.length;
  return `${titre} : ${total}\n${lignes.join('\n')}${reste > 0 ? `\n- … et ${reste} autre(s)` : ''}\n→ ${conseil}`;
}

export async function verifierMapStudio(projet: string, o: OptionsVerifMap): Promise<string> {
  const s = studioPret(projet, o.place);
  const r = await envoyerAuStudio(
    s.session,
    'verifier_map',
    {
      cible: o.cible,
      verifications: o.verifications?.length ? o.verifications : undefined,
      tolerance: o.tolerance,
      ecartMax: o.ecartMax,
      selectionner: o.selectionner,
    },
    150_000,
  );
  if (!r.ok) throw erreurDe(r);
  const st = (r.stats ?? {}) as {
    pieces?: number;
    voisins?: number;
    sansForme?: number;
    faces?: number;
    articulations?: number;
    superposeesTotal?: number;
    flottantesTotal?: number;
    libresTotal?: number;
    doublonsTotal?: number;
    perduesTotal?: number;
    collisionsTotal?: number;
    collisionsTypes?: { bloque: number; sol: number; mur: number };
    passagesTotal?: number;
    trousTotal?: number;
    marchesTotal?: number;
    fentesTotal?: number;
    portesTotal?: number;
  };
  const fen = (r.fentes as Fente[]) ?? [];
  const por = (r.portes as Porte[]) ?? [];
  const nFen = st.fentesTotal ?? fen.length;
  const nPor = st.portesTotal ?? por.length;
  const pas_ = (r.passages as Passage[]) ?? [];
  const tro = (r.trous as Trou[]) ?? [];
  const mar = (r.marches as Marches[]) ?? [];
  const depl = (r.deplacements as Deplacements | null) ?? null;
  const nPas = st.passagesTotal ?? pas_.length;
  const nTro = st.trousTotal ?? tro.length;
  const nMar = st.marchesTotal ?? mar.length;
  const quoi = new Set<string>((r.verifications as string[]) ?? VERIFS_MAP);
  const dbl = (r.doublons as Doublon[]) ?? [];
  const per = (r.perdues as Perdue[]) ?? [];
  const col = (r.collisions as Collision[]) ?? [];
  const perf = (r.perf as Perf | null) ?? null;
  const nDbl = st.doublonsTotal ?? dbl.length;
  const nPer = st.perduesTotal ?? per.length;
  const nCol = st.collisionsTotal ?? col.length;
  const app = (r.apparitions as Apparition[]) ?? [];
  const sup = (r.superposees as Superposee[]) ?? [];
  const flo = (r.flottantes as Flottante[]) ?? [];
  const art = (r.articulations as Articulation[]) ?? [];
  const lib = (r.libres as Libre[]) ?? [];
  const nSup = st.superposeesTotal ?? sup.length;
  const nFlo = st.flottantesTotal ?? flo.length;
  const nArt = Number(r.articulationsTotal ?? art.length);
  const nLib = st.libresTotal ?? lib.length;

  const parties: string[] = [];
  const resume = [
    quoi.has('faces') && `${nSup} paire(s) de faces superposées`,
    quoi.has('fentes') && `${nFen} fente(s) de lumière`,
    quoi.has('flottantes') && `${nFlo} objet(s) qui flottent`,
    quoi.has('articulations') && `${nArt} articulation(s) à revoir, ${nLib} groupe(s) de pièces libres`,
    quoi.has('apparitions') && `${app.length} problème(s) de point d'apparition`,
    quoi.has('doublons') && `${nDbl} pièce(s) en double`,
    quoi.has('perdues') && `${nPer} pièce(s) perdue(s)`,
    quoi.has('collisions') && `${nCol} collision(s) à vérifier`,
    quoi.has('passages') && depl && `${nPas} passage(s) bloquant(s)`,
    quoi.has('trous') && depl && `${nTro} trou(s) dans le sol`,
    quoi.has('marches') && `${nMar} escalier(s) à revoir`,
    quoi.has('portes') && depl && `${nPor} porte(s) / passage(s) trop bas`,
  ].filter(Boolean);
  const total =
    (quoi.has('faces') ? nSup : 0) +
    (quoi.has('fentes') ? nFen : 0) +
    (quoi.has('portes') ? nPor : 0) +
    (quoi.has('flottantes') ? nFlo : 0) +
    (quoi.has('articulations') ? nArt + nLib : 0) +
    (quoi.has('apparitions') ? app.length : 0) +
    (quoi.has('doublons') ? nDbl : 0) +
    (quoi.has('perdues') ? nPer : 0) +
    (quoi.has('collisions') ? nCol : 0) +
    (quoi.has('passages') ? nPas : 0) +
    (quoi.has('trous') ? nTro : 0) +
    (quoi.has('marches') ? nMar : 0);
  const voisins = st.voisins ? ` + ${st.voisins.toLocaleString('fr-FR')} voisine(s) autour (sol, SpawnLocation…)` : '';
  parties.push(
    `Vérification de la map « ${s.nom} » (${r.racine}) — ${(st.pieces ?? 0).toLocaleString('fr-FR')} pièce(s)${voisins}, ${Number(r.duree ?? 0).toFixed(1)} s\n` +
      (total ? `⚠ ${resume.join(' · ')}` : `✅ Aucun problème trouvé (${resume.join(' · ')}).`),
  );

  if (quoi.has('doublons') && nDbl) {
    parties.push(
      liste(
        'Pièces en double (même place, même taille, même orientation : code de construction lancé deux fois ?)',
        nDbl,
        dbl,
        (e) =>
          `${e.noms.join(' = ')}${e.nombre > e.noms.length ? ` (+${e.nombre - e.noms.length})` : ''} : ${e.nombre} exemplaires${e.memeAspect ? '' : ' d’aspect différent (scintillement)'} — vers ${pos(e.pos)}`,
        'garder un seul exemplaire et supprimer les autres ; si elles viennent d’un code lancé plusieurs fois, vérifier qu’il ne recrée pas tout à chaque passage. Revérifier ensuite.',
      ),
    );
  }

  if (quoi.has('faces') && nSup) {
    parties.push(
      liste(
        'Faces superposées (elles scintillent en jeu : « z-fighting »)',
        nSup,
        sup,
        (e) =>
          e.double
            ? `${e.a} ↔ ${e.b} : pièces en double (${e.faces.length} faces confondues) — vers ${pos(e.pos)}`
            : `${e.a} ↔ ${e.b} : face${e.faces.length > 1 ? 's' : ''} ${[...new Set(e.faces.map((f) => FACES[f] ?? f))].join(', ')} ${e.ecart < 0.001 ? 'au même niveau' : `à ${studs(e.ecart)} l'une de l'autre`}, ${e.aire.toLocaleString('fr-FR')} stud² en commun — vers ${pos(e.pos)} (plus petite : ${e.petite.split('.').pop()})`,
        "décaler la plus petite des deux de 0,02 à 0,05 stud vers l'extérieur de la face (ou l'agrandir / la réduire pour que les faces ne soient plus dans le même plan) ; une pièce en double se supprime. Revérifier ensuite.",
      ),
    );
  }
  const ignorees = [
    Number(r.identiques) > 0 && `${r.identiques} entre pièces de même couleur et même matière (invisibles en jeu)`,
    Number((st as { cachees?: number }).cachees) > 0 &&
      `${(st as { cachees?: number }).cachees} cachée(s) contre une autre surface (ex. dessous posé sur le sol)`,
  ].filter(Boolean);
  if (quoi.has('faces') && ignorees.length) parties.push(`(Superpositions ignorées : ${ignorees.join(' ; ')}.)`);

  if (quoi.has('fentes') && nFen) {
    parties.push(
      liste(
        'Fentes de lumière (murs, sols, plafonds posés bout à bout sans se recouvrir : un trait clair passe au joint)',
        nFen,
        fen,
        (e) =>
          `${e.a} ↔ ${e.b} : ${e.type === 'fente' ? `fente de ${studs(e.ecart)}` : 'joint à fleur, sans recouvrement'} sur ${studs(e.longueur)} de long (épaisseur ${studs(e.epaisseur)}) — vers ${pos(e.pos)}`,
        "enfoncer l'une dans l'autre de 0,1 à 0,3 stud (allonger le panneau de 0,1 à 0,3 stud vers l'autre pièce) ET faire différer leurs tailles de 0,0001 stud (ex. épaisseur 1 et 1,0001), pour que les faces ne tombent jamais pile dans le même plan. Si les deux pièces n'ont pas la même couleur / matière, la partie enfoncée doit plutôt être 0,02 à 0,05 stud plus fine que l'autre (sinon les faces qui se recouvrent scintillent). Revérifier ensuite.",
      ),
    );
  }

  if (quoi.has('flottantes') && nFlo) {
    parties.push(
      liste(
        `Objets qui flottent (à moins de ${studs(Number(r.ecartMax ?? 3))} d'un autre, sans le toucher)`,
        nFlo,
        flo,
        (e) => `${e.nom} : ${studs(e.ecart)} ${e.direction} ${e.voisin} — vers ${pos(e.pos)}`,
        "si ce n'est pas voulu, le poser contre son voisin (écart ramené à 0). Si c'est voulu (objet qui plane, décor suspendu), mettre l'attribut LupoIgnorer = true sur l'objet pour qu'il ne soit plus signalé.",
      ),
    );
  }

  if (quoi.has('articulations') && nArt) {
    parties.push(
      liste(
        'Articulations à revoir (Weld, Motor6D, WeldConstraint, contraintes)',
        nArt,
        art,
        (e) => `${e.nom} [${e.classe}] : ${e.probleme}`,
        'remplir Part0/Part1 ou Attachment0/1, recaler C0/C1 sur la position voulue, ou désancrer la pièce qui doit bouger.',
      ),
    );
  }
  if (quoi.has('articulations') && nLib) {
    parties.push(
      liste(
        'Pièces libres (ni ancrées, ni soudées à une pièce ancrée : la physique les fera tomber ou bouger au lancement)',
        nLib,
        lib,
        (e) => `${e.nom} — vers ${pos(e.pos)}`,
        "normal pour un objet qu'on pousse ou un véhicule ; sinon Anchored = true (ou une WeldConstraint vers une pièce ancrée).",
      ),
    );
  }

  if (quoi.has('apparitions') && app.length) {
    parties.push(
      liste(
        "Points d'apparition (SpawnLocation)",
        app.length,
        app,
        (e) => `${e.nom} : ${e.probleme} — vers ${pos(e.pos)}`,
        'déplacer la construction (ou la SpawnLocation) pour que la SpawnLocation soit dégagée, posée sur le sol, avec 5 studs libres au-dessus ; ou la supprimer si le jeu en a une autre.',
      ),
    );
  }

  if (quoi.has('perdues') && nPer) {
    parties.push(
      liste(
        'Pièces perdues (très loin du reste, ou sous la hauteur où les pièces sont détruites)',
        nPer,
        per,
        (e) => `${e.nom} : ${e.probleme} — vers ${pos(e.pos)}`,
        'souvent une position calculée de travers (signe, demi-taille, repère local / monde) : la remettre à sa place ou la supprimer. Si c’est voulu (point de caméra, zone cachée), attribut LupoIgnorer = true.',
      ),
    );
  }

  if (quoi.has('collisions') && nCol) {
    const t = st.collisionsTypes;
    const detail = t
      ? ` (${[t.bloque && `${t.bloque} invisible(s) qui bloquent`, t.sol && `${t.sol} sol(s) traversable(s)`, t.mur && `${t.mur} mur(s) traversable(s)`].filter(Boolean).join(', ')})`
      : '';
    const QUOI: Record<Collision['type'], string> = {
      bloque: 'invisible (Transparency ≈ 1) mais solide (CanCollide) : bloque les joueurs sans qu’ils la voient',
      sol: 'sol visible mais traversable (CanCollide = false, rien de solide dessous) : les joueurs passent au travers',
      mur: 'mur visible mais traversable (CanCollide = false) : les joueurs passent au travers',
    };
    parties.push(
      liste(
        `Collisions à vérifier${detail} — souvent voulu, à juger`,
        nCol,
        col,
        (e) => `${e.nom} [${e.taille.map((x) => Number(x.toFixed(1))).join(' × ')}] : ${QUOI[e.type]} — vers ${pos(e.pos)}`,
        'si ce n’est pas voulu : CanCollide = false pour une pièce invisible (ou la supprimer), CanCollide = true pour un sol / mur. Mur de bordure invisible, porte ou décor traversable voulus : attribut LupoIgnorer = true.',
      ),
    );
  }

  if (quoi.has('passages') && nPas) {
    const QUOI = (e: Passage) =>
      e.type === 'plafond'
        ? `passage trop bas (${studs(e.valeur)} libres au-dessus du sol : le torse d’un personnage cogne en dessous de 4)`
        : e.type === 'etroit'
          ? `passage trop étroit (${studs(e.valeur)} de large, il faut 1,9 stud pour le corps)`
          : `marche de ${studs(e.valeur)} (un saut atteint environ 9 studs)`;
    parties.push(
      liste(
        'Passages qui bloquent (une zone où l’on pourrait marcher n’est accessible que par là) — à juger',
        nPas,
        pas_,
        (e) => `${QUOI(e)} vers ${pos(e.pos)} : zone de ${e.aire.toLocaleString('fr-FR')} stud² derrière (vers ${pos(e.zone)}) inaccessible`,
        'élargir le passage (3 studs ou plus), le rehausser (au moins 5,5 studs : la tête traverse le plafond en dessous de 5) ou ajouter une marche / un escalier / une rampe. Si la zone ne doit pas être atteinte (décor, coulisses), rien à faire.',
      ),
    );
  }

  if (quoi.has('trous') && nTro) {
    parties.push(
      liste(
        'Trous dans le sol (rien dessous : le joueur tombe dans le vide)',
        nTro,
        tro,
        (e) =>
          `trou de ${e.taille.map((x) => Number(x.toFixed(1)).toLocaleString('fr-FR')).join(' × ')} studs (${e.aire.toLocaleString('fr-FR')} stud²) — vers ${pos(e.pos)}`,
        'boucher le trou avec une pièce de sol (souvent un écart dans un calcul de position entre deux dalles) ; si c’est un piège voulu, le laisser.',
      ),
    );
  }

  if (quoi.has('marches') && nMar) {
    parties.push(
      liste(
        'Escaliers à revoir',
        nMar,
        mar,
        (e) => `${e.nom} (${e.marches} marches) : ${e.probleme} — vers ${pos(e.pos)}`,
        'même hauteur et même profondeur pour toutes les marches, 2 studs de haut au plus (1 stud est confortable) ; ou une rampe (WedgePart) invisible par-dessus pour monter en douceur.',
      ),
    );
  }

  if (quoi.has('portes') && nPor) {
    parties.push(
      liste(
        'Portes et passages trop bas pour l’échelle du personnage (environ 5 studs de haut) — à juger',
        nPor,
        por,
        (e) =>
          `${studs(e.hauteur)} libres au-dessus du sol, ${studs(e.largeur)} de large${e.largeur < 3 ? ' (étroit aussi)' : ''} — vers ${pos(e.pos)}`,
        'une porte ou un couloir fait au moins 7 à 8 studs de haut et 4 studs de large ; en dessous, ça paraît écrasé et la caméra frotte. Rehausser le linteau / le plafond. Si c’est voulu (trappe, conduit, cachette d’enfant), laisser.',
      ),
    );
  }

  if (quoi.has('performance') && perf) {
    const ex = (e: Exemples) => (e.exemples.length ? ` (surtout ${e.exemples.map((x) => `${x.nom} : ${x.nombre}`).join(', ')})` : '');
    const conseils = [
      perf.ombres &&
        `${perf.ombres.total} petites pièces (< 1 stud) projettent une ombre${ex(perf.ombres)} : CastShadow = false (ombres invisibles à cette taille, coût réel).`,
      perf.minuscules &&
        `${perf.minuscules.total} pièce(s) minuscule(s) (< 0,1 stud)${ex(perf.minuscules)} : presque invisibles, sans doute inutiles → supprimer.`,
      perf.gros?.length &&
        `Modèle(s) de plus de 1 000 pièces : ${perf.gros.map((g) => `${g.nom} (${g.pieces.toLocaleString('fr-FR')})`).join(', ')} → regrouper en MeshPart / Union, ou réduire les détails.`,
      perf.lumieres &&
        `Lumières avec ombres (Shadows) trop serrées : ${perf.lumieres.zones.map((z) => `${z.nombre} dans 60 studs vers ${pos(z.pos)}`).join(', ')} → Shadows = false sur la plupart (ou moins de lumières).`,
      perf.precise &&
        `${perf.precise.total} MeshPart / Union en CollisionFidelity = PreciseConvexDecomposition${ex(perf.precise)} : coûteux → Default ou Hull sauf besoin de collisions précises.`,
      perf.decor &&
        `${perf.decor.total} MeshPart / Union de décor (CanCollide = false) avec une collision détaillée${ex(perf.decor)} → CollisionFidelity = Box.`,
      perf.toucher &&
        `${perf.toucher.total} pièces traversables avec CanTouch = true${ex(perf.toucher)} → CanTouch = false sur le décor, après avoir vérifié qu’aucun script n’utilise .Touched dessus.`,
    ].filter(Boolean);
    if (conseils.length) parties.push(`Conseils de performance (suggestions, pas des erreurs) :\n${conseils.map((c) => `- ${c}`).join('\n')}`);
  }

  const limites: string[] = [];
  if (quoi.has('faces') && st.sansForme) limites.push(`${st.sansForme} MeshPart / Union / sphère / treillis : faces non vérifiées (forme exacte inconnue)`);
  if (quoi.has('flottantes')) limites.push('contacts calculés avec la boîte des MeshPart / Union (approché)');
  if ((quoi.has('passages') || quoi.has('trous') || quoi.has('portes')) && depl) {
    limites.push(
      `déplacements devinés sur une grille de ${studs(depl.pas)} (${depl.colonnes.toLocaleString('fr-FR')} colonnes), ${depl.depart === 'spawn' ? `depuis ${depl.spawns > 1 ? 'les SpawnLocation' : 'la SpawnLocation'}` : depl.depart === 'bord' ? 'depuis le bord de la zone (pas de SpawnLocation dedans)' : 'depuis sa plus grande zone praticable (pas de SpawnLocation ni de sol autour)'}, ${depl.praticable.toLocaleString('fr-FR')} stud² praticables ; personnage R15 par défaut (mesuré : passage 1,9, marche 2,2, plafond 4, saut ≈ 9), sous le terrain et l’eau pas regardé${depl.pas > 1 ? ' — grille grossière : passer une « cible » plus petite pour les passages étroits' : ''}`,
    );
  }
  limites.push('personnages (Humanoid), outils, accessoires et objets avec l’attribut LupoIgnorer = true ignorés');
  parties.push(`Limites : ${limites.join(' ; ')}.`);
  if (r.coupe) parties.push('⚠ Vérification coupée (trop longue) : passe une « cible » plus petite (ex. « Workspace.Carte.Maison »).');
  if (r.selection !== undefined && r.selection !== null) parties.push(`${r.selection} objet(s) en cause sélectionnés dans Studio.`);
  noterBilan(projet, 'carte', {
    date: new Date().toISOString(),
    problemes: total,
    resume: resume.join(' · '),
    place: s.nom,
    cible: o.cible || undefined,
    coupe: !!r.coupe || undefined,
  });
  return parties.join('\n\n');
}

// ---------- playtest ----------

export interface OptionsPlaytest {
  code?: string;
  mode?: 'joueur' | 'serveur';
  duree?: number;
  attente?: number;
  /** Une erreur dans la sortie (serveur ou client) rend le test « raté » (défaut : oui). */
  echecSiErreur?: boolean;
  /** Nombre de joueurs (1 à 4) : au-delà de 1, Studio ouvre une fenêtre par joueur. */
  joueurs?: number;
  /** Appareil simulé : « telephone », « tablette », « console »… ou un id du simulateur de Studio. */
  appareil?: string;
  orientation?: 'paysage' | 'portrait';
  /** Scénario : chemin d'un fichier (Tests/x.scenario.json, ou « x »), « tous », ou le scénario lui-même. */
  scenario?: string | Record<string, unknown>;
  /** Enregistre le scénario donné en entier dans Tests/ (true = nom tiré du scénario, ou un chemin). */
  enregistrer?: boolean | string;
  /** Examiner l'interface de chaque joueur à la fin (automatique avec un appareil simulé). */
  audit?: boolean;
  /** Tests de Lupo seulement (route studio:outil, jamais pour les agents) : lance la partie sans les
   *  arguments du test, comme une copie de test qui ne répondrait pas → vérifie l'abandon du test. */
  simulerBlocage?: boolean;
  /** Projet à plusieurs places : le Studio de cette place. */
  place?: string;
}

/** Messages du moteur sur des assets non téléchargés (pas des erreurs du code du jeu). */
const BRUIT_ASSETS =
  /MeshContentProvider failed|^ContentId: .* failed due to|^Failed to load (animation|sound)|^Image https?:\/\/\S+ failed to load|^Asset .* failed to load|could not fetch/i;

/** Attend que le dernier code soit compilé et envoyé (20 s max) ; renvoie une phrase sur l'état du code. */
async function codeAJour(projet: string, session: string): Promise<string> {
  await pause(700); // la synchro attend 250 ms après l'écriture de out/
  const fin = Date.now() + 20_000;
  for (;;) {
    const e = etatSynchro(projet);
    const lien = e.studios.find((x) => x.session === session);
    const occupe = e.compilation === 'encours' || lien?.etat === 'envoi';
    if (!occupe || Date.now() > fin) {
      if (!e.actif) return 'Synchro du code arrêtée : Studio teste le code qu’il a déjà.';
      if (e.compilation === 'erreurs')
        return `⚠ Le code ne compile pas (${e.erreurs ?? '?'} erreur(s)) : Studio teste l'ANCIENNE version. Corrige d'abord la compilation.`;
      if (!lien) return '⚠ Ce Studio n’est pas relié à la synchro du projet : il teste le code qu’il a déjà.';
      if (lien.etat === 'conflit' || lien.etat === 'erreur') return `⚠ Synchro : ${lien.message ?? lien.etat} — Studio n'a peut-être pas le dernier code.`;
      if (occupe) return '⚠ La compilation ou la synchro n’était pas finie au bout de 20 s.';
      return 'Code : Studio a la dernière version compilée.';
    }
    await pause(300);
  }
}

let file: Promise<unknown> = Promise.resolve();

/** Un playtest à la fois (deux agents ne lancent pas deux parties en même temps). */
export function playtestStudio(projet: string, o: OptionsPlaytest): Promise<{ texte: string; reussi: boolean }> {
  const suite = file.then(() => (estTous(o.scenario) ? tousLesScenarios(projet, o) : playtest(projet, o)));
  file = suite.catch(() => {});
  // Onglet « Jeu » : dernier verdict (pas les erreurs de lancement, ex. Studio absent).
  void suite.then(
    (r) => {
      if (o.simulerBlocage) return;
      const scenario = typeof o.scenario === 'string' ? o.scenario : o.scenario ? String(o.scenario.nom ?? 'scénario') : undefined;
      noterBilan(projet, 'playtest', {
        date: new Date().toISOString(),
        reussi: r.reussi,
        resume: r.texte
          .split('\n')[0]
          .replace(/^(✅ RÉUSSI|❌ RATÉ)( — )?/, '')
          .trim(),
        scenario,
      });
    },
    () => {},
  );
  return suite;
}

/** Rejoue tous les scénarios de Tests/ l'un après l'autre : résumé + détail de ceux qui ratent. */
async function tousLesScenarios(projet: string, o: OptionsPlaytest): Promise<{ texte: string; reussi: boolean }> {
  const liste = listerScenarios(projet);
  if (!liste.length) throw new Error(`Aucun scénario dans ${DOSSIER_TESTS}/ (fichiers *${EXTENSION_SCENARIO}).`);
  const lignes: string[] = [];
  const details: string[] = [];
  let reussis = 0;
  for (const fichier of liste) {
    try {
      const r = await playtest(projet, { ...o, scenario: fichier, enregistrer: undefined });
      if (r.reussi) reussis++;
      else details.push(`——— ${fichier} ———\n${r.texte}`);
      lignes.push(`${r.reussi ? '✅' : '❌'} ${fichier} — ${r.texte.split('\n')[0].replace(/^(✅ RÉUSSI|❌ RATÉ) — /, '')}`);
    } catch (e) {
      lignes.push(`❌ ${fichier} — ${(e as Error).message.split('\n')[0]}`);
      details.push(`——— ${fichier} ———\n${(e as Error).message}`);
    }
  }
  const reussi = reussis === liste.length;
  const enTete = `${reussi ? '✅ RÉUSSI' : '❌ RATÉ'} — ${reussis}/${liste.length} scénario(s) réussi(s)`;
  return { reussi, texte: [enTete, ...lignes, ...(details.length ? ['', ...details] : [])].join('\n') };
}

const nb = (x: number | undefined, unite = '') => (x === undefined ? '?' : `${Math.round(x).toLocaleString('fr-FR')}${unite}`);

interface Serie {
  moy: number;
  min: number;
  max: number;
  debut: number;
  fin: number;
}
interface Mesures {
  images?: Serie;
  pire?: number;
  memoire?: Serie;
  objets?: Serie;
  reseau?: Serie;
  dessins?: Serie;
  triangles?: Serie;
  ping?: Serie;
}
interface InfosClient {
  vue?: [number, number];
  tactile?: boolean;
  clavier?: boolean;
  souris?: boolean;
  manette?: boolean;
  tele?: boolean;
}
interface Client {
  joueur: number;
  nom?: string;
  infos?: InfosClient;
  mesures?: Mesures;
  audit?: { problemes?: string[]; total?: number; boutons?: number };
}

/** Une ligne de mesures de vitesse (serveur ou client) + les alertes qui en sortent. */
function ligneMesures(qui: string, m: Mesures | undefined, client: boolean, alertes: string[]): string | undefined {
  if (!m) return undefined;
  const p: string[] = [];
  if (m.images) p.push(`${nb(m.images.moy)} images/s (min ${nb(m.images.min)})`);
  if (m.pire !== undefined) p.push(`pire image ${nb(m.pire, ' ms')}`);
  if (m.memoire) p.push(`mémoire ${nb(m.memoire.debut)} → ${nb(m.memoire.fin, ' Mo')}`);
  if (m.objets) p.push(`objets ${nb(m.objets.debut)} → ${nb(m.objets.fin)}`);
  if (client && m.dessins) p.push(`dessins ${nb(m.dessins.moy)} (max ${nb(m.dessins.max)})`);
  if (client && m.triangles) p.push(`triangles ${nb(m.triangles.max / 1000)} k`);
  if (m.reseau) p.push(`${client ? 'réception' : 'envoi'} ${nb(m.reseau.moy)} ko/s (max ${nb(m.reseau.max)})`);
  if (!p.length) return undefined;
  // Alertes : seulement ce qui se voit vraiment en jeu.
  if (client && m.images && m.images.moy < 25) {
    // Studio ralentit lui-même l'affichage d'une fenêtre qui n'est pas au premier plan (~15 images/s).
    alertes.push(
      `${qui} : ${nb(m.images.moy)} images/s en moyenne — si Studio n'était pas au premier plan, il bride lui-même son affichage : demander à l'utilisateur de garder Studio devant pendant le test pour une vraie mesure`,
    );
  } else if (m.images && m.images.min < (client ? 30 : 45)) alertes.push(`${qui} : chute à ${nb(m.images.min)} images/s`);
  if (m.pire !== undefined && m.pire > 250) alertes.push(`${qui} : une image a pris ${nb(m.pire, ' ms')} (à-coup visible)`);
  if (m.objets && m.objets.fin - m.objets.debut > Math.max(500, m.objets.debut * 0.2))
    alertes.push(`${qui} : ${nb(m.objets.fin - m.objets.debut)} objets de plus à la fin (objets jamais détruits ?)`);
  if (m.reseau && m.reseau.moy > 50) alertes.push(`${qui} : réseau chargé (${nb(m.reseau.moy)} ko/s en moyenne ; viser moins de 50)`);
  if (client && m.dessins && m.dessins.max > 3000) alertes.push(`${qui} : ${nb(m.dessins.max)} dessins par image (lourd sur téléphone)`);
  return `${qui} : ${p.join(' · ')}`;
}

function texteAppareil(appareil: string | undefined, orientation: string | undefined, infos: InfosClient | undefined): string {
  const quoi: string[] = [];
  if (infos?.vue) quoi.push(`écran ${infos.vue[0]}×${infos.vue[1]}`);
  if (infos) {
    const entrees = [infos.tactile && 'tactile', infos.clavier && 'clavier', infos.souris && 'souris', infos.manette && 'manette'].filter(Boolean);
    if (entrees.length) quoi.push(entrees.join('/'));
  }
  if (!appareil) return quoi.length ? `PC (${quoi.join(', ')})` : 'PC';
  return `appareil ${appareil}${orientation === 'portrait' ? ' en portrait' : ''}${quoi.length ? ` (${quoi.join(', ')})` : ''}`;
}

async function playtest(projet: string, o: OptionsPlaytest): Promise<{ texte: string; reussi: boolean }> {
  const s = studioPret(projet, o.place);
  const mode = o.mode ?? 'joueur';
  const aCode = !!o.code?.trim();

  // Scénario : fichier du projet ou donné en entier (enregistrable).
  let sc: ScenarioPret | undefined;
  let enregistre = '';
  if (o.scenario !== undefined && o.scenario !== null && o.scenario !== '') {
    const lu = typeof o.scenario === 'string' ? lireScenario(projet, o.scenario) : { brut: o.scenario, fichier: undefined };
    sc = preparerScenario(lu.brut, lu.fichier);
    if (aCode) throw new Error('Donne soit « code », soit « scenario » (mets ton code dans une étape { "code": "…" } du scénario).');
    if (mode === 'serveur') throw new Error('Un scénario a besoin de joueurs : enlève mode = « serveur ».');
    if (o.enregistrer && typeof o.scenario !== 'string') {
      enregistre = enregistrerScenario(projet, o.scenario, o.enregistrer);
      sc.fichier = enregistre;
    }
  }
  const joueurs = Math.round(Math.min(4, Math.max(1, o.joueurs ?? sc?.joueurs ?? 1)));
  if (sc && joueurs < sc.joueurs) throw new Error(`Ce scénario a besoin de ${sc.joueurs} joueurs.`);
  const appareil = appareilStudio(o.appareil) ?? sc?.appareil;
  const orientation = o.orientation ?? sc?.orientation;
  if (mode === 'serveur' && (joueurs > 1 || appareil))
    throw new Error('« joueurs » et « appareil » demandent le mode « joueur » (le mode « serveur » n’a pas de joueur).');
  const duree = Math.min(300, Math.max(1, o.duree ?? sc?.duree ?? (sc ? dureeEstimee(sc) : aCode ? 30 : 5)));
  const attente = Math.min(30, Math.max(0, o.attente ?? sc?.attente ?? (joueurs > 1 ? 3 : 1)));
  const audit = !!appareil || o.audit === true;
  const etatCode = await codeAJour(projet, s.session);
  const test = randomUUID();
  // Démarrage d'une partie : jusqu'à ~1 min sur un gros jeu (plus avec plusieurs fenêtres de joueurs).
  // Le plugin abandonne un test sans verdict à duree + attente + 75 s (+45 s à plusieurs) : son
  // message arrive avant ce délai-ci.
  const marge = 90 + (joueurs > 1 ? 45 : 0);
  const r = await envoyerAuStudio(
    s.session,
    'playtest',
    {
      test,
      code: o.code,
      mode,
      duree,
      attente,
      joueurs,
      appareil,
      orientation,
      audit,
      scenario: sc?.etapes,
      codeScenario: sc?.codeScenario,
      blocage: o.simulerBlocage === true,
    },
    (duree + attente + marge) * 1000,
  );
  if (!r.ok) {
    const err = erreurDe(r);
    if (joueurs > 1 && /sans verdict/.test(err.message)) {
      err.message += ` Avec ${joueurs} joueurs, Studio ouvre une fenêtre par joueur : prévenir l'utilisateur de ne pas les fermer pendant le test (elles se ferment toutes seules à la fin) et de se reconnecter à son compte Roblox si une fenêtre le demande. Si elles se ferment sans lui, lui demander d'essayer « Test → Clients et serveurs » à la main dans Studio.`;
    }
    throw err;
  }
  const t = (r.test ?? {}) as {
    statut?: string;
    message?: string;
    explicite?: boolean;
    logs?: (LigneLog & { j?: number })[];
    duree?: number;
    etapes?: { i: number; ok?: boolean; message?: string; t?: number; duree?: number }[];
    mesures?: Mesures;
    clients?: Client[];
  };
  // La sortie des clients arrive mêlée à celle du serveur (marquée c), par le RemoteEvent du test.
  const brut = (t.logs ?? []).map((l) => ({ ...l, c: !!l.c })).sort((a, b) => a.t - b.t);
  // Assets que Studio n'arrive pas à télécharger (réseau, asset privé) : pas une erreur du code du jeu.
  const bruit = brut.filter((l) => l.n !== 'sortie' && BRUIT_ASSETS.test(l.m));
  const tout = brut.filter((l) => !bruit.includes(l));
  const erreurs = tout.filter((l) => l.n === 'erreur');
  const avert = tout.filter((l) => l.n === 'avert').length;

  let reussi = t.statut === 'reussi';
  let message = t.message ?? '';
  if (reussi && erreurs.length && o.echecSiErreur !== false) {
    reussi = false;
    message = `${erreurs.length} erreur(s) dans la sortie du jeu${message ? ` (le test disait : ${message})` : ''}`;
  }
  const resultats = t.etapes ?? [];
  const faites = resultats.filter((e) => e.ok).length;
  if (!message) {
    const tourne = erreurs.length ? `le jeu a tourné ${duree} s (erreurs ignorées à ta demande)` : `aucune erreur pendant ${duree} s`;
    message = reussi
      ? sc
        ? `scénario « ${sc.nom} » : ${faites}/${sc.etapes.length} étapes`
        : aCode
          ? 'le test est allé au bout'
          : tourne
      : t.statut === 'temps'
        ? 'temps écoulé'
        : 'raté';
  } else if (sc && reussi) {
    message = `scénario « ${sc.nom} » : ${message}`;
  }

  const clients = t.clients ?? [];
  const enTete = `${reussi ? '✅ RÉUSSI' : '❌ RATÉ'} — ${message}`;
  const modeTexte = mode === 'serveur' ? 'serveur seul' : joueurs > 1 ? `${joueurs} joueurs (serveur + ${joueurs} clients)` : 'joueur (serveur + client)';
  const infos = `Mode ${modeTexte}${mode === 'joueur' ? ` · ${texteAppareil(appareil, orientation, clients[0]?.infos)}` : ''} · ${t.duree ?? '?'} s · ${erreurs.length} erreur(s), ${avert} avertissement(s)`;
  const parties = [enTete, infos, etatCode];

  // Étapes du scénario : ce qui s'est passé à chacune (temps depuis le lancement, durée).
  if (sc) {
    const lignesEtapes = sc.etapes.map((e, k) => {
      const res = resultats.find((x) => x.i === e.i);
      const libelle = `${e.i}. ${sc.libelles[k]}`;
      if (!res) return `⏭ ${libelle} (pas jouée)`;
      const quand = res.duree !== undefined ? ` (${res.duree.toFixed(1)} s)` : '';
      return `${res.ok ? '✅' : '❌'} ${libelle}${res.message && res.message !== 'attendu' ? ` → ${res.message}` : ''}${quand}`;
    });
    parties.push(`Étapes${sc.fichier ? ` (${sc.fichier})` : ''} :\n${lignesEtapes.join('\n')}`);
  }

  // Mesures de vitesse (dans Studio, sur ce PC : un vrai téléphone sera plus lent).
  const alertes: string[] = [];
  const lignesMesures = [
    ligneMesures('Serveur', t.mesures, false, alertes),
    ...clients.map((c) => ligneMesures(joueurs > 1 ? `Joueur ${c.joueur}` : 'Client', c.mesures, true, alertes)),
  ].filter(Boolean);
  if (lignesMesures.length) {
    parties.push(
      `Mesures (dans Studio, sur ce PC${appareil ? ' : un vrai téléphone sera plus lent' : ''}) :\n${lignesMesures.join('\n')}${alertes.length ? `\n⚠ ${alertes.join('\n⚠ ')}` : ''}`,
    );
  }

  // Interface vue par chaque joueur (appareil simulé ou audit demandé).
  for (const c of clients) {
    if (!c.audit) continue;
    const qui = joueurs > 1 ? ` du joueur ${c.joueur}` : '';
    const pb = c.audit.problemes ?? [];
    parties.push(
      pb.length
        ? `Interface${qui} (${appareil ?? 'PC'}) : ${c.audit.total ?? pb.length} problème(s)\n- ${pb.join('\n- ')}${(c.audit.total ?? 0) > pb.length ? `\n- … et ${(c.audit.total ?? 0) - pb.length} autre(s)` : ''}`
        : `Interface${qui} (${appareil ?? 'PC'}) : aucun problème vu (${c.audit.boutons ?? 0} bouton(s) affiché(s)).`,
    );
  }

  // Sortie : toutes les erreurs, puis le reste jusqu'à 150 lignes.
  const garder = new Set(erreurs);
  for (const l of tout) if (garder.size < 150) garder.add(l);
  const qui = (l: { c: boolean; j?: number }) => (l.c ? (joueurs > 1 ? ` client ${l.j ?? '?'}` : ' client') : '');
  const lignes = tout.filter((l) => garder.has(l)).map((l) => `[${l.t.toFixed(1)}s${qui(l)}] ${ICONES[l.n]}${l.m}`);
  const coupe = tout.length > lignes.length ? `\n… ${tout.length - lignes.length} ligne(s) non montrées.` : '';
  const assets = bruit.length
    ? `\n(${bruit.length} message(s) de chargement d'assets ignorés : Studio n'a pas pu télécharger certains modèles, sons ou animations — réseau ou asset privé, pas une erreur du code.)`
    : '';
  parties.push((lignes.length ? `Sortie du jeu :\n${lignes.join('\n')}${coupe}` : 'Sortie du jeu : rien.') + assets);
  if (enregistre) parties.push(`Scénario enregistré : ${enregistre} (à rejouer avec scenario = « ${enregistre} », ou « tous »).`);
  if (sc?.fichier) noterResultat(projet, sc.fichier, { date: new Date().toISOString(), reussi, message, duree: t.duree });
  return { reussi, texte: parties.join('\n') };
}
