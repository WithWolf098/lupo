/**
 * Animations de personnage Roblox (R6 / R15) : format JSON simple écrit par les agents, lecture, interpolation et
 * calcul des positions des pièces. Aucune dépendance à React : utilisable seul et testable.
 *
 * Les valeurs viennent d'un relevé fait dans le vrai Studio (`rigs.json` : tailles des pièces, C0 / C1 des
 * Motor6D). Formule d'une articulation (celle de Roblox) : monde(enfant) = monde(parent) · C0 · Transform · C1⁻¹.
 */
import * as THREE from 'three';
import rigsBruts from './rigs.json';

export type TypeRig = 'R6' | 'R15';
export type StyleEasing = 'Linear' | 'Constant' | 'Cubic' | 'Elastic' | 'Bounce';
export type SensEasing = 'In' | 'Out' | 'InOut';

export interface PoseLupo {
  /** Décalage de l'articulation, en studs (Transform.Position). */
  pos?: [number, number, number];
  /** Rotation en degrés, même ordre que `CFrame.Angles(rx, ry, rz)` (axes X, Y, Z). */
  rot?: [number, number, number];
  /** Mouvement pour aller de ce keyframe au SUIVANT (comme `Pose.EasingStyle` de Roblox). */
  easing?: StyleEasing;
  sens?: SensEasing;
}

export interface KeyframeLupo {
  /** Instant en secondes. */
  t: number;
  /** Poses par nom de pièce (celle que l'articulation déplace : `RightUpperArm`, `Head`, `Torso`…). */
  poses: Record<string, PoseLupo>;
  /** Marqueur d'événement (optionnel, affiché sur la barre de temps). */
  marqueur?: string;
}

export interface AnimationLupo {
  nom?: string;
  rig: TypeRig;
  /** Durée en secondes (par défaut : instant du dernier keyframe). */
  duree?: number;
  boucle?: boolean;
  /** Priorité Roblox (une animation de priorité plus haute passe devant) : `Action` par défaut. */
  priorite?: PrioriteAnimation;
  keyframes: KeyframeLupo[];
  /** Écrit par Lupo après « Mettre en jeu » : l'animation publiée sur Roblox. */
  roblox?: EnvoiAnimation;
}

export type PrioriteAnimation = 'Core' | 'Idle' | 'Movement' | 'Action' | 'Action2' | 'Action3' | 'Action4';
const PRIORITES: PrioriteAnimation[] = ['Core', 'Idle', 'Movement', 'Action', 'Action2', 'Action3', 'Action4'];

export interface EnvoiAnimation {
  assetId: string;
  envoyeLe: string;
  /** Groupe propriétaire (sinon : le compte de l'utilisateur). */
  groupe?: string;
  /** Empreinte du contenu envoyé : sert à voir si l'animation a changé depuis. */
  empreinte: string;
}

interface PieceRig {
  n: string;
  s: [number, number, number];
  invisible?: boolean;
  mesh?: { k: string; sc: number[] };
}
interface ArticulationRig {
  n: string;
  p: string;
  c: string;
  c0: number[];
  c1: number[];
}
interface DefRig {
  parts: PieceRig[];
  joints: ArticulationRig[];
}
const RIGS = rigsBruts as unknown as Record<TypeRig, DefRig>;

// ───────────── Validation ─────────────

/** Lit un texte JSON et vérifie la forme ; renvoie l'animation ou un message d'erreur clair. */
export function lireAnimation(texte: string): { animation: AnimationLupo } | { erreur: string } {
  let j: unknown;
  try {
    j = JSON.parse(texte);
  } catch (e) {
    return { erreur: `JSON invalide : ${(e as Error).message}` };
  }
  if (!j || typeof j !== 'object') return { erreur: 'Le fichier doit contenir un objet.' };
  const a = j as Partial<AnimationLupo>;
  if (a.rig !== 'R6' && a.rig !== 'R15') return { erreur: 'Le champ « rig » doit valoir "R6" ou "R15".' };
  if (!Array.isArray(a.keyframes) || a.keyframes.length === 0) return { erreur: 'Il faut au moins un keyframe dans « keyframes ».' };
  const pieces = new Set(RIGS[a.rig].joints.map((x) => x.c));
  for (const [i, k] of a.keyframes.entries()) {
    if (typeof k?.t !== 'number' || !isFinite(k.t) || k.t < 0) return { erreur: `Keyframe ${i + 1} : « t » doit être un nombre de secondes ≥ 0.` };
    if (!k.poses || typeof k.poses !== 'object') return { erreur: `Keyframe ${i + 1} : « poses » manquant.` };
    for (const [nom, p] of Object.entries(k.poses)) {
      if (!pieces.has(nom)) return { erreur: `Keyframe ${i + 1} : pièce « ${nom} » inconnue en ${a.rig}. Pièces possibles : ${[...pieces].join(', ')}.` };
      for (const champ of ['pos', 'rot'] as const) {
        const v = p?.[champ];
        if (v !== undefined && !(Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && isFinite(x))))
          return { erreur: `Keyframe ${i + 1}, ${nom} : « ${champ} » doit être [x, y, z] (nombres).` };
      }
    }
  }
  if (a.priorite !== undefined && !PRIORITES.includes(a.priorite)) return { erreur: `« priorite » doit valoir ${PRIORITES.join(', ')}.` };
  const keyframes = [...a.keyframes].sort((x, y) => x.t - y.t);
  const fin = keyframes[keyframes.length - 1].t;
  const r = a.roblox;
  const roblox = r && typeof r.assetId === 'string' ? r : undefined;
  return {
    animation: { nom: a.nom, rig: a.rig, boucle: a.boucle ?? true, duree: Math.max(a.duree ?? fin, 1e-3), priorite: a.priorite ?? 'Action', keyframes, roblox },
  };
}

// ───────────── Conversion pour Roblox (KeyframeSequence fabriqué par Lune) ─────────────

/** Une Pose de Roblox : `cf` absent = pièce non animée dans ce keyframe (Weight 0, porte ses enfants). */
export interface PoseRoblox {
  n: string;
  cf?: number[];
  e?: StyleEasing;
  s?: SensEasing;
  f?: PoseRoblox[];
}
export interface AnimationPourRoblox {
  nom: string;
  boucle: boolean;
  priorite: PrioriteAnimation;
  keyframes: { t: number; marqueur?: string; poses: PoseRoblox }[];
}

const arrondi6 = (x: number) => Math.round(x * 1e6) / 1e6 || 0;

/** pos + rot (degrés) → composantes d'un CFrame Roblox (x, y, z, R00…R22). */
function composantes(p: PoseLupo): number[] {
  const r = p.rot ?? [0, 0, 0];
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0] * RAD, r[1] * RAD, r[2] * RAD, 'XYZ'));
  const e = m.elements; // colonnes d'abord
  const pos = p.pos ?? [0, 0, 0];
  return [pos[0], pos[1], pos[2], e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]].map(arrondi6);
}

/** L'animation sous la forme que `ressources/animation.luau` (Lune) transforme en KeyframeSequence. */
export function versRoblox(anim: AnimationLupo): AnimationPourRoblox {
  const enfants = new Map<string, string[]>();
  for (const j of RIGS[anim.rig].joints) enfants.set(j.p, [...(enfants.get(j.p) ?? []), j.c]);
  const arbre = (nom: string, poses: Record<string, PoseLupo>): PoseRoblox => {
    const p = poses[nom];
    const o: PoseRoblox = { n: nom };
    if (p) {
      o.cf = composantes(p);
      o.e = p.easing ?? 'Linear';
      o.s = p.sens ?? 'In';
    }
    const f = (enfants.get(nom) ?? []).map((c) => arbre(c, poses));
    if (f.length) o.f = f;
    return o;
  };
  const keyframes = anim.keyframes.map((k) => ({ t: k.t, marqueur: k.marqueur, poses: arbre('HumanoidRootPart', k.poses) }));
  // Roblox prend la durée du dernier keyframe : un keyframe vide à la fin garde la `duree` demandée.
  const duree = anim.duree ?? 0;
  if (duree > keyframes[keyframes.length - 1].t + 1e-6) keyframes.push({ t: duree, marqueur: undefined, poses: arbre('HumanoidRootPart', {}) });
  return { nom: (anim.nom ?? 'Animation').slice(0, 50), boucle: !!anim.boucle, priorite: anim.priorite ?? 'Action', keyframes };
}

/** Empreinte courte du contenu (pour savoir si l'animation a changé depuis son envoi). */
export function empreinte(a: AnimationPourRoblox): string {
  const s = JSON.stringify(a);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

// ───────────── Easing ─────────────

function bounceOut(t: number): number {
  const n = 7.5625,
    d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}
const bounceIn = (t: number) => 1 - bounceOut(1 - t);
const C4 = (2 * Math.PI) / 3;
const C5 = (2 * Math.PI) / 4.5;

/**
 * t ∈ [0,1] → t adouci, **comme les Pose de Roblox** (mesuré dans Studio le 2026-11-16, 15 combinaisons) :
 * - `Constant` : In = saute tout de suite, Out = attend la fin, InOut = saute à la moitié ;
 * - `Cubic` : **inversé** par rapport aux noms habituels (In = part vite et freine, Out = part lentement) ;
 * - `Elastic` : formules habituelles (Penner) ;
 * - `Bounce` : In / Out habituels, mais InOut utilise la courbe In sur sa seconde moitié.
 */
export function adoucir(style: StyleEasing = 'Linear', sens: SensEasing = 'In', t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  switch (style) {
    case 'Linear':
      return t;
    case 'Constant':
      return sens === 'In' ? 1 : sens === 'Out' ? 0 : t < 0.5 ? 0 : 1;
    case 'Cubic':
      if (sens === 'In') return 1 - (1 - t) ** 3;
      if (sens === 'Out') return t * t * t;
      return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    case 'Elastic':
      if (sens === 'In') return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * C4);
      if (sens === 'Out') return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * C4) + 1;
      return t < 0.5 ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * C5)) / 2 : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * C5)) / 2 + 1;
    case 'Bounce':
      if (sens === 'In') return bounceIn(t);
      if (sens === 'Out') return bounceOut(t);
      return t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceIn(2 * t - 1)) / 2;
  }
}

// ───────────── Échantillonnage d'une animation ─────────────

export interface Transformation {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

const RAD = Math.PI / 180;
function versTransformation(p: PoseLupo): Transformation {
  const r = p.rot ?? [0, 0, 0];
  const pos = p.pos ?? [0, 0, 0];
  return {
    pos: new THREE.Vector3(...pos),
    // Ordre 'XYZ' de three.js = matrice Rx·Ry·Rz = CFrame.Angles(rx, ry, rz).
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * RAD, r[1] * RAD, r[2] * RAD, 'XYZ')),
  };
}

/** Easing d'un segment : celui de la pose de DÉPART (mesuré dans Studio : c'est ce que fait Roblox). */
const EASING_DE_L_ARRIVEE = false;

/** Transformation de chaque pièce animée à l'instant `t` (secondes). Les pièces jamais animées sont absentes. */
export function echantillonner(anim: AnimationLupo, t: number): Map<string, Transformation> {
  const duree = anim.duree ?? 1;
  if (anim.boucle) t = ((t % duree) + duree) % duree;
  else t = Math.min(Math.max(t, 0), duree);
  const noms = new Set<string>();
  for (const k of anim.keyframes) for (const n of Object.keys(k.poses)) noms.add(n);
  const sortie = new Map<string, Transformation>();
  for (const nom of noms) {
    const cles = anim.keyframes.filter((k) => k.poses[nom]);
    let avant = cles[0],
      apres = cles[0];
    for (const k of cles) {
      if (k.t <= t) avant = k;
      if (k.t >= t) {
        apres = k;
        break;
      }
      apres = k;
    }
    const a = versTransformation(avant.poses[nom]);
    if (avant === apres || apres.t === avant.t) {
      sortie.set(nom, a);
      continue;
    }
    const b = versTransformation(apres.poses[nom]);
    const pose = EASING_DE_L_ARRIVEE ? apres.poses[nom] : avant.poses[nom];
    const u = adoucir(pose.easing, pose.sens, (t - avant.t) / (apres.t - avant.t));
    sortie.set(nom, { pos: a.pos.clone().lerp(b.pos, u), quat: a.quat.clone().slerp(b.quat, u) });
  }
  return sortie;
}

// ───────────── Squelette ─────────────

function matriceDe(c: number[]): THREE.Matrix4 {
  // GetComponents() de Roblox : x, y, z, R00, R01, R02, R10, R11, R12, R20, R21, R22 (par lignes).
  return new THREE.Matrix4().set(c[3], c[4], c[5], c[0], c[6], c[7], c[8], c[1], c[9], c[10], c[11], c[2], 0, 0, 0, 1);
}

export interface PieceMannequin {
  nom: string;
  taille: THREE.Vector3;
  tete: boolean;
  invisible: boolean;
}

/** Le squelette d'un rig : calcule la position (matrice) de chaque pièce pour des transformations données. */
export class Squelette {
  readonly pieces: PieceMannequin[];
  private ordre: { art: ArticulationRig; c0: THREE.Matrix4; c1inv: THREE.Matrix4 }[];
  readonly racine: string;

  constructor(readonly type: TypeRig) {
    const def = RIGS[type];
    this.pieces = def.parts.map((p) => ({
      nom: p.n,
      taille: new THREE.Vector3(...p.s),
      tete: p.n === 'Head',
      invisible: !!p.invisible,
    }));
    this.racine = 'HumanoidRootPart';
    // Les articulations sont déjà parents d'abord pour R15 ; on trie quand même pour R6.
    const faits = new Set([this.racine]);
    const restantes = [...def.joints];
    this.ordre = [];
    while (restantes.length) {
      const i = restantes.findIndex((j) => faits.has(j.p));
      if (i < 0) throw new Error('Rig : articulation sans parent connu');
      const [j] = restantes.splice(i, 1);
      faits.add(j.c);
      this.ordre.push({ art: j, c0: matriceDe(j.c0), c1inv: matriceDe(j.c1).invert() });
    }
  }

  /** Matrices monde de chaque pièce (racine à l'origine). */
  poser(transformations: Map<string, Transformation>): Map<string, THREE.Matrix4> {
    const monde = new Map<string, THREE.Matrix4>([[this.racine, new THREE.Matrix4()]]);
    const t = new THREE.Matrix4();
    for (const { art, c0, c1inv } of this.ordre) {
      const tr = transformations.get(art.c);
      t.compose(tr?.pos ?? new THREE.Vector3(), tr?.quat ?? new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      const m = new THREE.Matrix4().multiplyMatrices(monde.get(art.p)!, c0).multiply(t).multiply(c1inv);
      monde.set(art.c, m);
    }
    return monde;
  }

  /** Hauteur à ajouter pour que le bas du mannequin au repos touche le sol (y = 0). */
  hauteurAuSol(): number {
    const monde = this.poser(new Map());
    let bas = Infinity;
    for (const p of this.pieces) {
      const m = monde.get(p.nom);
      if (!m || p.invisible) continue;
      bas = Math.min(bas, m.elements[13] - p.taille.y / 2);
    }
    return -bas;
  }
}

/** Points suivis par « Trajectoires » : bout des mains et des pieds (dans le repère de la pièce). */
export function pointsSuivis(type: TypeRig): { piece: string; local: THREE.Vector3; couleur: number }[] {
  const bas = (nom: string, couleur: number) => {
    const p = RIGS[type].parts.find((x) => x.n === nom)!;
    return { piece: nom, local: new THREE.Vector3(0, -p.s[1] / 2, 0), couleur };
  };
  return type === 'R15'
    ? [bas('LeftHand', 0x4ea1ff), bas('RightHand', 0xff7a59), bas('LeftFoot', 0x7bd88f), bas('RightFoot', 0xe5c04a)]
    : [bas('Left Arm', 0x4ea1ff), bas('Right Arm', 0xff7a59), bas('Left Leg', 0x7bd88f), bas('Right Leg', 0xe5c04a)];
}
