/**
 * Cinématiques (`.cine.json`) : caméra par images clés (mêmes courbes que TweenService), plans (coupes), ralentis,
 * arrêts sur image, fondus, bandes de cinéma, secousses, décor en formes simples sur une Baseplate, acteurs qui suivent
 * un trajet (mannequin qui joue une `.anim.json`, forme simple selon `type` ou vrai modèle, à la taille voulue) et
 * effets `.model.json` déclenchés à un instant. Repères (bouton) : trajectoires, flèches du regard, silhouette de joueur.
 * Deux temps : le temps du FILM (barre de temps, caméra) et le temps de la SCÈNE (personnages, effets), que les
 * ralentis et les arrêts sur image ralentissent ou figent.
 */
import * as THREE from 'three';
import { lireAnimation, type AnimationLupo } from './animationRoblox';
import { Mannequin } from './mannequin';
import { SceneEffet, chargerTextures, lireEffet, texturesDe } from './effetRoblox';
import { formeActeur, modeleActeur, ombres, typeActeur, type TypeActeur } from './acteursCine';

export type V3 = [number, number, number];
export interface CleCamera {
  t: number;
  position: V3;
  /** Point regardé (sinon : rotation en degrés). */
  cible?: V3;
  rotation?: V3;
  fov?: number;
  /** Mouvement pour ARRIVER à cette clé (EasingStyle / EasingDirection de TweenService). */
  style?: string;
  sens?: string;
  /** Coupe franche : la caméra saute ici sans mouvement (nouveau plan). */
  coupe?: boolean;
  plan?: string;
}
export interface Cinematique {
  nom?: string;
  duree: number;
  camera: CleCamera[];
  decor?: {
    nom?: string;
    forme?: 'bloc' | 'boule' | 'cylindre';
    position: V3;
    taille?: V3;
    rotation?: V3;
    couleur?: V3;
    neon?: boolean;
    transparence?: number;
  }[];
  personnages?: {
    nom: string;
    /** Forme : personnage (mannequin, défaut), traineau, voiture, bateau, avion, animal, objet (voir acteursCine). */
    type?: string;
    rig?: 'R6' | 'R15';
    couleur?: V3;
    position?: V3;
    rotation?: number;
    animation?: string;
    debut?: number;
    trajet?: { t: number; position: V3 }[];
    /** Hauteur voulue en studs (sinon : taille normale de la forme, ou du modèle). */
    hauteur?: number;
    echelle?: number;
    /** Vrai modèle du projet (.blend, .glb, .gltf, .fbx, .obj) à la place de la forme ; `scene` = scène du .blend. */
    modele?: string;
    scene?: string;
    /** Tourne seulement la forme ou le modèle (degrés, autour de Y), si son devant n'est pas vers -Z. */
    rotationModele?: number;
  }[];
  effets?: { fichier: string; position?: V3; t: number }[];
  ralentis?: { debut: number; fin: number; vitesse: number }[];
  arrets?: { t: number; duree: number }[];
  fondus?: { debut: number; fin: number; vers?: 'noir' | 'blanc'; depuis?: boolean }[];
  secousses?: { t: number; duree: number; force?: number }[];
  marqueurs?: { t: number; nom: string }[];
  bandes?: boolean;
  /** Couleur du sol et du ciel (facultatif). */
  sol?: V3;
  ciel?: V3;
}

const estV3 = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

export function lireCinematique(texte: string): { cine: Cinematique; avertissements: string[] } | { erreur: string } {
  let c: Cinematique;
  try {
    c = JSON.parse(texte) as Cinematique;
  } catch (e) {
    return { erreur: `JSON invalide : ${(e as Error).message}` };
  }
  if (!c || typeof c !== 'object') return { erreur: 'Le fichier doit contenir un objet { "duree": …, "camera": [ … ] }.' };
  if (!Array.isArray(c.camera) || !c.camera.length)
    return { erreur: 'Il faut au moins une clé de caméra : "camera": [{ "t": 0, "position": [x, y, z], "cible": [x, y, z] }].' };
  const av: string[] = [];
  for (const [i, k] of c.camera.entries()) {
    if (typeof k.t !== 'number' || !estV3(k.position)) return { erreur: `Clé de caméra n° ${i + 1} : il faut "t" (secondes) et "position" [x, y, z].` };
    if (!estV3(k.cible) && !estV3(k.rotation)) av.push(`Clé de caméra à ${k.t} s : ni "cible" ni "rotation", elle regarde droit devant (-Z).`);
  }
  c.camera = [...c.camera].sort((a, b) => a.t - b.t);
  c.duree = typeof c.duree === 'number' && c.duree > 0 ? c.duree : Math.max(1, c.camera[c.camera.length - 1].t);
  return { cine: c, avertissements: av };
}

// ---------- Courbes de TweenService ----------

function courbeIn(style: string, t: number): number {
  switch (style) {
    case 'Linear':
      return t;
    case 'Quad':
      return t * t;
    case 'Cubic':
      return t * t * t;
    case 'Quart':
      return t ** 4;
    case 'Quint':
      return t ** 5;
    case 'Exponential':
      return t === 0 ? 0 : 2 ** (10 * t - 10);
    case 'Circular':
      return 1 - Math.sqrt(1 - t * t);
    case 'Back':
      return 2.70158 * t ** 3 - 1.70158 * t * t;
    case 'Elastic':
      return t === 0 || t === 1 ? t : -(2 ** (10 * t - 10)) * Math.sin(((t * 10 - 10.75) * 2 * Math.PI) / 3);
    case 'Bounce':
      return 1 - rebond(1 - t);
    default: // Sine (défaut de TweenInfo… Quad en vrai, mais Sine est le plus courant en cinématique)
      return 1 - Math.cos((t * Math.PI) / 2);
  }
}
function rebond(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}
export function adoucirTween(style = 'Sine', sens = 'InOut', t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (sens === 'In') return courbeIn(style, x);
  if (sens === 'Out') return 1 - courbeIn(style, 1 - x);
  return x < 0.5 ? courbeIn(style, x * 2) / 2 : 1 - courbeIn(style, (1 - x) * 2) / 2;
}

// ---------- Temps ----------

/** Vitesse de la scène à l'instant du film (1 normal, < 1 ralenti, 0 arrêt sur image). */
function vitesseScene(c: Cinematique, f: number): number {
  for (const a of c.arrets ?? []) if (f >= a.t && f < a.t + a.duree) return 0;
  for (const r of c.ralentis ?? []) if (f >= r.debut && f < r.fin) return Math.max(0, r.vitesse);
  return 1;
}
/** Temps de la scène pour un instant du film (intégrale de la vitesse). */
export function tempsScene(c: Cinematique, f: number): number {
  const bornes = new Set<number>([0, f]);
  for (const a of c.arrets ?? []) bornes.add(a.t).add(a.t + a.duree);
  for (const r of c.ralentis ?? []) bornes.add(r.debut).add(r.fin);
  const l = [...bornes].filter((x) => x >= 0 && x <= f).sort((a, b) => a - b);
  let s = 0;
  for (let i = 0; i < l.length - 1; i++) s += (l[i + 1] - l[i]) * vitesseScene(c, (l[i] + l[i + 1]) / 2);
  return s;
}

/** Plan en cours (nom) et début de chaque plan (pour la barre de temps). */
export function plans(c: Cinematique): { t: number; nom: string }[] {
  const r: { t: number; nom: string }[] = [];
  c.camera.forEach((k, i) => {
    if (i === 0 || k.coupe) r.push({ t: i === 0 ? 0 : k.t, nom: k.plan ?? `Plan ${r.length + 1}` });
  });
  return r;
}

const v3 = (a: V3) => new THREE.Vector3(...a);

/** Caméra du film à l'instant f : position, orientation, champ de vision. */
export function cameraA(c: Cinematique, f: number): { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number } {
  const ks = c.camera;
  const orient = (k: CleCamera) => {
    const pos = v3(k.position);
    if (k.cible) {
      const m = new THREE.Matrix4().lookAt(pos, v3(k.cible), new THREE.Vector3(0, 1, 0));
      return new THREE.Quaternion().setFromRotationMatrix(m);
    }
    const r = k.rotation ?? [0, 0, 0];
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(...(r.map((x) => THREE.MathUtils.degToRad(x)) as V3), 'YXZ'));
  };
  let i = ks.findIndex((k) => k.t > f);
  if (i === -1) i = ks.length;
  const a = ks[Math.max(0, i - 1)];
  const b = ks[Math.min(ks.length - 1, i)];
  if (i === 0 || i >= ks.length || b.coupe || a === b) return { pos: v3(a.position), quat: orient(a), fov: a.fov ?? 70 };
  const x = adoucirTween(b.style, b.sens, (f - a.t) / Math.max(1e-6, b.t - a.t));
  // Avec deux cibles, on interpole la cible (rotation plus naturelle qu'un slerp des orientations).
  const pos = v3(a.position).lerp(v3(b.position), x);
  let quat: THREE.Quaternion;
  if (a.cible && b.cible)
    quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, v3(a.cible).lerp(v3(b.cible), x), new THREE.Vector3(0, 1, 0)));
  else quat = orient(a).slerp(orient(b), x);
  return { pos, quat, fov: (a.fov ?? 70) + ((b.fov ?? 70) - (a.fov ?? 70)) * x };
}

/** Voile de fondu (0 = rien, 1 = tout noir / blanc). */
export function fondu(c: Cinematique, f: number): { force: number; couleur: string } {
  for (const x of c.fondus ?? []) {
    if (f < x.debut || f > x.fin) continue;
    const p = (f - x.debut) / Math.max(1e-6, x.fin - x.debut);
    return { force: x.depuis ? 1 - p : p, couleur: x.vers === 'blanc' ? '#ffffff' : '#000000' };
  }
  return { force: 0, couleur: '#000' };
}

function secousse(c: Cinematique, f: number): THREE.Vector3 {
  const v = new THREE.Vector3();
  for (const s of c.secousses ?? []) {
    if (f < s.t || f > s.t + s.duree) continue;
    const k = (s.force ?? 0.5) * (1 - (f - s.t) / s.duree);
    v.add(new THREE.Vector3(Math.sin(f * 83) * k, Math.sin(f * 61 + 1) * k, Math.sin(f * 47 + 2) * k * 0.5));
  }
  return v;
}

// ---------- La scène ----------

const couleur3 = (c: V3 | undefined, d: number) => (c ? new THREE.Color(...(c.some((x) => x > 1) ? (c.map((x) => x / 255) as V3) : c)) : new THREE.Color(d));

/** Couleur d'un acteur pour ses repères (trajectoire, étiquette, flèche). */
const COULEURS_REPERES = ['#4cc97f', '#eb9a45', '#6aa8ff', '#c78bff', '#f2d16b', '#ff7b8a'];
/** Taille d'un joueur R15 (studs), pour la silhouette repère à côté des grands acteurs. */
const HAUTEUR_JOUEUR = 5.2;

type DefActeur = NonNullable<Cinematique['personnages']>[number];
interface Acteur {
  def: DefActeur;
  type: TypeActeur;
  /** Position et direction (lacet, tangage). */
  conteneur: THREE.Group;
  /** Échelle et `rotationModele`. */
  pivot: THREE.Group;
  forme: THREE.Object3D;
  /** Hauteur et rayon de la forme avant mise à l'échelle. */
  base: { hauteur: number; rayon: number };
  hauteur: number;
  rayon: number;
  m?: Mannequin;
  anim?: AnimationLupo;
  couleur: string;
  fleche: THREE.Group;
  fantome?: THREE.Group;
  trajet: { t: number; position: V3 }[] | null;
  estModele?: boolean;
}

function mesurer(o: THREE.Object3D): { hauteur: number; rayon: number } {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  if (b.isEmpty()) return { hauteur: 1, rayon: 0.5 };
  const t = b.getSize(new THREE.Vector3());
  return { hauteur: Math.max(0.05, b.max.y), rayon: Math.max(t.x, t.z) / 2 };
}

/** Flèche plate de longueur 1 vers -Z (direction du regard), à mettre à l'échelle. */
function flechePlate(couleur: string): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.9, fog: false });
  const tige = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.62), m);
  tige.position.z = -0.31;
  const pointe = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.38, 3), m);
  pointe.geometry.rotateX(-Math.PI / 2);
  pointe.scale.y = 0.15;
  pointe.position.z = -0.8;
  g.add(tige, pointe);
  g.visible = false;
  return g;
}

/** Baseplate de Roblox : tuiles de 16 studs, cases de 4 studs. */
function texturePlaque(base: THREE.Color): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const x = cv.getContext('2d')!;
  x.fillStyle = `#${base.getHexString()}`;
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = 'rgba(255,255,255,0.09)';
  for (const p of [64, 128, 192]) {
    x.fillRect(p - 1, 0, 2, 256);
    x.fillRect(0, p - 1, 256, 2);
  }
  x.fillStyle = 'rgba(255,255,255,0.2)';
  x.fillRect(0, 0, 3, 256);
  x.fillRect(0, 0, 256, 3);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

export class SceneCinematique {
  readonly groupe = new THREE.Group();
  /** Trajectoires et silhouettes de joueur (bouton « Repères »). */
  readonly reperes = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 6000);
  private acteurs: Acteur[] = [];
  private effets: { def: NonNullable<Cinematique['effets']>[number]; e: SceneEffet; local: number }[] = [];
  avertissements: string[] = [];
  private dernierS = 0;
  private projet = '';
  /** Distances du brouillard (début, fin), à la mesure de la scène. */
  readonly brouillard: { proche: number; loin: number };
  /** Longueur d'un tiret des trajectoires (studs), à la mesure de la scène. */
  readonly tiret: number;

  constructor(readonly c: Cinematique) {
    const diag = this.boite().getSize(new THREE.Vector3()).length();
    const demi = Math.max(1024, diag * 4);
    this.brouillard = { loin: demi * 0.95, proche: Math.min(diag * 1.2 + 40, demi * 0.45) };
    this.tiret = Math.max(0.5, diag / 120);
    // Sol repoussé en profondeur : un décor posé à y = 0 (sol d'arène) passe devant sans scintiller.
    const tex = texturePlaque(couleur3(c.sol, 0x62666b));
    tex.repeat.set((demi * 2) / 16, (demi * 2) / 16);
    const sol = new THREE.Mesh(
      new THREE.PlaneGeometry(demi * 2, demi * 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }),
    );
    sol.rotation.x = -Math.PI / 2;
    sol.position.y = -0.02;
    sol.receiveShadow = true;
    this.groupe.add(sol);
    for (const d of c.decor ?? []) {
      if (!estV3(d.position)) continue;
      const t = d.taille ?? [4, 4, 4];
      const geo =
        d.forme === 'boule'
          ? new THREE.SphereGeometry(t[0] / 2, 24, 16)
          : d.forme === 'cylindre'
            ? new THREE.CylinderGeometry(t[0] / 2, t[0] / 2, t[1], 32)
            : new THREE.BoxGeometry(...t);
      const col = couleur3(d.couleur, 0xa3a2a5);
      const tr = d.transparence ?? 0;
      const mat = d.neon
        ? new THREE.MeshBasicMaterial({ color: col.multiplyScalar(1.5), transparent: tr > 0, opacity: 1 - tr })
        : new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, transparent: tr > 0, opacity: 1 - tr });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(v3(d.position));
      if (d.rotation) m.rotation.set(...(d.rotation.map((x) => THREE.MathUtils.degToRad(x)) as V3), 'YXZ');
      m.castShadow = !d.neon && tr < 0.5;
      m.receiveShadow = true;
      this.groupe.add(m);
    }
    this.reperes.visible = false;
    this.groupe.add(this.reperes);
  }

  private abs(f: string): string {
    return /^[a-z]:[\\/]/i.test(f) ? f : `${this.projet}\\${f.replace(/\//g, '\\')}`;
  }

  /** Charge les acteurs (formes, animations) et les effets (fichiers du projet). Les vrais modèles : `chargerModeles`. */
  async charger(projet: string, lire: (chemin: string) => Promise<string | null>): Promise<void> {
    this.projet = projet;
    for (const [i, def] of (this.c.personnages ?? []).entries()) {
      const type = typeActeur(def.type);
      const col = couleur3(def.couleur, type === 'personnage' ? 0xe9dfcd : 0xb8453a);
      let forme: THREE.Object3D;
      let m: Mannequin | undefined;
      if (type === 'personnage') {
        m = new Mannequin();
        m.construire(def.rig ?? 'R15');
        m.groupe.traverse((x) => {
          const mesh = x as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (mesh.isMesh && mat?.color && mat.color.getHex() === 0xe9dfcd) {
            mesh.material = mat.clone();
            (mesh.material as THREE.MeshStandardMaterial).color.copy(col);
          }
        });
        m.poser({ rig: def.rig ?? 'R15', keyframes: [{ t: 0, poses: {} }] }, 0);
        ombres(m.groupe);
        forme = m.groupe;
      } else forme = formeActeur(type, col);
      let anim: AnimationLupo | undefined;
      if (def.animation && m) {
        const t = await lire(this.abs(def.animation));
        const r = t ? lireAnimation(t) : null;
        if (r && 'animation' in r) anim = r.animation;
        else this.avertissements.push(`Animation de « ${def.nom} » illisible ou introuvable (${def.animation}).`);
      }
      const conteneur = new THREE.Group();
      const pivot = new THREE.Group();
      pivot.add(forme);
      conteneur.add(pivot);
      const couleur = COULEURS_REPERES[i % COULEURS_REPERES.length];
      const fleche = flechePlate(couleur);
      conteneur.add(fleche);
      this.groupe.add(conteneur);
      const trajet = def.trajet?.length ? [...def.trajet].filter((k) => estV3(k.position)).sort((a, b) => a.t - b.t) : null;
      const a: Acteur = { def, type, conteneur, pivot, forme, base: mesurer(forme), hauteur: 1, rayon: 1, m, anim, couleur, fleche, trajet };
      this.regler(a);
      this.acteurs.push(a);
      if (trajet && trajet.length > 1) {
        const pts = trajet.map((k) => v3(k.position));
        const ligne = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineDashedMaterial({ color: couleur, dashSize: this.tiret, gapSize: this.tiret * 0.6, transparent: true, opacity: 0.9, fog: false }),
        );
        ligne.computeLineDistances();
        const cles = new THREE.Points(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.PointsMaterial({ color: couleur, size: 5, sizeAttenuation: false, fog: false }),
        );
        this.reperes.add(ligne, cles);
      }
    }
    for (const def of this.c.effets ?? []) {
      const t = await lire(this.abs(def.fichier));
      const r = t ? lireEffet(t, def.fichier) : null;
      if (!r || 'erreur' in r) {
        this.avertissements.push(`Effet illisible ou introuvable (${def.fichier}).`);
        continue;
      }
      const tex = new Map<string, THREE.Texture | null>();
      await chargerTextures(texturesDe(r.racine), projet, tex);
      const e = new SceneEffet(r.racine, tex);
      e.mouvement = false;
      e.setOrigine(new THREE.Matrix4().makeTranslation(...(def.position ?? [0, 3, 0])));
      e.groupe.visible = false;
      this.groupe.add(e.groupe);
      this.effets.push({ def, e, local: 0 });
    }
  }

  /** Remplace les formes par les vrais modèles (`modele`) ; `lireModele` rend le GLB (Blender pour un .blend). */
  async chargerModeles(lireModele: (chemin: string, scene?: string) => Promise<Uint8Array>): Promise<void> {
    for (const a of this.acteurs) {
      if (!a.def.modele) continue;
      try {
        const g = await modeleActeur(await lireModele(this.abs(a.def.modele), a.def.scene));
        a.pivot.remove(a.forme);
        if (a.m) a.m.vider();
        else liberer(a.forme);
        a.m = undefined;
        a.forme = g;
        a.estModele = true;
        a.base = mesurer(g);
        a.pivot.add(g);
        this.regler(a);
      } catch (e) {
        this.avertissements.push(`Modèle de « ${a.def.nom} » pas chargé (${a.def.modele}) : ${(e as Error).message}`);
      }
    }
  }

  /** Échelle (hauteur voulue, échelle), flèche et silhouette de joueur d'un acteur. */
  private regler(a: Acteur): void {
    const d = a.def;
    const k = (typeof d.hauteur === 'number' && d.hauteur > 0 ? d.hauteur / a.base.hauteur : 1) * (typeof d.echelle === 'number' && d.echelle > 0 ? d.echelle : 1);
    a.pivot.scale.setScalar(k);
    a.pivot.rotation.y = THREE.MathUtils.degToRad(d.rotationModele ?? 0);
    a.hauteur = a.base.hauteur * k;
    a.rayon = a.base.rayon * k;
    a.fleche.scale.setScalar(THREE.MathUtils.clamp(Math.max(a.rayon * 1.6, a.hauteur * 0.6), 2.5, 60));
    a.fleche.position.y = 0.06;
    if (a.hauteur >= HAUTEUR_JOUEUR * 4 && !a.fantome) {
      const f = new Mannequin();
      f.construire('R15');
      f.poser({ rig: 'R15', keyframes: [{ t: 0, poses: {} }] }, 0);
      const verre = new THREE.MeshStandardMaterial({ color: 0xf1e8d6, transparent: true, opacity: 0.45, roughness: 0.6, depthWrite: false });
      f.groupe.traverse((x) => {
        if ((x as THREE.Mesh).isMesh) (x as THREE.Mesh).material = verre;
      });
      const g = new THREE.Group();
      g.add(f.groupe);
      g.scale.setScalar(HAUTEUR_JOUEUR / Math.max(0.1, mesurer(f.groupe).hauteur));
      a.fantome = g;
      this.reperes.add(g);
    } else if (a.fantome && a.hauteur < HAUTEUR_JOUEUR * 4) {
      this.reperes.remove(a.fantome);
      liberer(a.fantome);
      a.fantome = undefined;
    }
  }

  /** Affiche ou cache les repères (trajectoires, flèches du regard, silhouettes de joueur). */
  afficherReperes(oui: boolean): void {
    this.reperes.visible = oui;
    for (const a of this.acteurs) a.fleche.visible = oui;
  }

  /** Met la scène à l'instant f du film. */
  poser(f: number): void {
    const c = this.c;
    const s = tempsScene(c, f);
    for (const a of this.acteurs) {
      const d = a.def;
      let pos = v3(d.position ?? [0, 0, 0]);
      let lacet = THREE.MathUtils.degToRad(d.rotation ?? 0);
      let tangage = 0;
      const tr = a.trajet;
      if (tr) {
        const i = tr.findIndex((k) => k.t > s);
        const ia = Math.max(0, (i === -1 ? tr.length : i) - 1);
        const ib = i === -1 ? tr.length - 1 : i;
        const A = tr[ia];
        const B = tr[ib];
        const x = ia === ib ? 0 : THREE.MathUtils.clamp((s - A.t) / Math.max(1e-6, B.t - A.t), 0, 1);
        pos = v3(A.position).lerp(v3(B.position), x);
        if (ia !== ib) {
          // En mouvement : l'acteur regarde où il va (le devant est -Z) ; les véhicules suivent aussi la pente.
          const dir = v3(B.position).sub(v3(A.position));
          const horiz = Math.hypot(dir.x, dir.z);
          if (horiz > 1e-3 && horiz > Math.abs(dir.y) * 0.25) lacet = Math.atan2(-dir.x, -dir.z);
          if (a.type !== 'personnage' && a.type !== 'animal' && dir.lengthSq() > 1e-6)
            tangage = THREE.MathUtils.clamp(Math.atan2(dir.y, Math.max(horiz, 1e-6)), -1.1, 1.1);
        }
      }
      a.conteneur.position.copy(pos);
      a.conteneur.rotation.set(tangage, lacet, 0, 'YXZ');
      if (a.m) {
        const ta = Math.max(0, s - (d.debut ?? 0));
        const anim = a.anim ?? { rig: d.rig ?? 'R15', keyframes: [{ t: 0, poses: {} }] };
        const duree = anim.duree ?? 1;
        a.m.poser(anim, anim.boucle ? ta % duree : Math.min(ta, duree));
      }
      // Silhouette de joueur posée au sol à côté du grand acteur, pour juger l'échelle.
      a.fantome?.position.set(pos.x + a.rayon + 2.5, 0, pos.z);
    }
    // Effets : rejoués depuis leur départ (même hasard), seulement après leur instant.
    for (const x of this.effets) {
      const local = s - x.def.t;
      x.e.groupe.visible = local >= 0;
      if (local < 0) continue;
      if (local < x.local || local - x.local > 0.5) {
        x.e.reinitialiser();
        x.local = 0;
      }
      x.e.avancer(local - x.local);
      x.local = local;
    }
    this.dernierS = s;
    const cam = cameraA(c, f);
    this.camera.position.copy(cam.pos).add(secousse(c, f));
    this.camera.quaternion.copy(cam.quat);
    this.camera.fov = cam.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    for (const x of this.effets) x.e.dessiner(this.camera);
  }

  /** Redessine les effets face à une autre caméra (vue libre). */
  dessinerEffets(camera: THREE.Camera): void {
    for (const x of this.effets) x.e.dessiner(camera);
  }

  /** Où écrire le nom de chaque acteur (au-dessus de lui), à l'instant posé. */
  ancres(): { nom: string; couleur: string; pos: THREE.Vector3; petit?: boolean }[] {
    this.groupe.updateMatrixWorld(true);
    const r: { nom: string; couleur: string; pos: THREE.Vector3; petit?: boolean }[] = [];
    for (const a of this.acteurs) {
      r.push({ nom: a.def.nom, couleur: a.couleur, pos: a.conteneur.localToWorld(new THREE.Vector3(0, a.hauteur + Math.max(0.6, a.hauteur * 0.08), 0)) });
      if (a.fantome) r.push({ nom: 'Joueur (R15)', couleur: '#f1e8d6', pos: a.fantome.position.clone().add(new THREE.Vector3(0, HAUTEUR_JOUEUR + 0.8, 0)), petit: true });
    }
    return r;
  }

  /**
   * Ce qui gêne la caméra du film à l'instant posé : caméra dans un bloc du décor, ou collée à un acteur
   * (il cache l'image). Vide si rien.
   */
  genes(): string[] {
    const r: string[] = [];
    const cam = this.camera.position;
    for (const d of this.c.decor ?? []) {
      if (!estV3(d.position)) continue;
      const t = d.taille ?? [4, 4, 4];
      const b = new THREE.Box3().setFromCenterAndSize(v3(d.position), v3(t));
      if (d.forme !== 'boule' && b.containsPoint(cam)) r.push(`la caméra est dans « ${d.nom ?? 'un bloc'} »`);
      if (d.forme === 'boule' && cam.distanceTo(v3(d.position)) < t[0] / 2) r.push(`la caméra est dans « ${d.nom ?? 'une boule'} »`);
    }
    for (const a of this.acteurs) {
      const centre = a.conteneur.position.clone().add(new THREE.Vector3(0, a.hauteur / 2, 0));
      const dist = cam.distanceTo(centre);
      const devant = centre.clone().project(this.camera).z < 1;
      if (dist < Math.max(a.hauteur * 0.54, a.rayon * 1.1) && devant)
        r.push(`la caméra est à ${dist.toFixed(1).replace('.', ',')} stud de « ${a.def.nom} » (il cache l'image)`);
    }
    return r;
  }

  get tempsSceneActuel(): number {
    return this.dernierS;
  }

  /** Taille de chaque acteur (studs), pour le texte des agents. */
  tailles(): string[] {
    return this.acteurs.map((a) => `${a.def.nom} : ${a.estModele ? 'vrai modèle' : a.type}, ${a.hauteur.toFixed(1).replace('.', ',')} studs de haut`);
  }

  /** Trajet de la caméra (ligne) pour la vue libre et la vue de dessus. */
  trajetCamera(): THREE.Vector3[] {
    const r: THREE.Vector3[] = [];
    for (let f = 0; f <= this.c.duree + 1e-6; f += this.c.duree / 200) r.push(cameraA(this.c, f).pos);
    return r;
  }

  /** Boîte de toute la scène (décor, acteurs, et la caméra si `avecCamera`). */
  boite(avecCamera = true): THREE.Box3 {
    const b = new THREE.Box3();
    for (const d of this.c.decor ?? []) if (estV3(d.position)) b.expandByPoint(v3(d.position));
    for (const p of this.c.personnages ?? []) {
      const h = this.acteurs?.find((a) => a.def === p)?.hauteur ?? 5;
      for (const q of [...(estV3(p.position) ? [p.position] : []), ...(p.trajet ?? []).map((k) => k.position).filter(estV3)]) {
        b.expandByPoint(v3(q));
        b.expandByPoint(v3(q).add(new THREE.Vector3(0, h, 0)));
      }
    }
    if (avecCamera) {
      for (const p of this.trajetCamera()) b.expandByPoint(p);
      for (const k of this.c.camera) if (k.cible) b.expandByPoint(v3(k.cible));
    }
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 4, 10));
    return b.expandByScalar(2);
  }

  liberer(): void {
    for (const a of this.acteurs) a.m?.vider();
    for (const x of this.effets) x.e.liberer();
    liberer(this.groupe);
  }
}

function liberer(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of ([] as (THREE.Material | undefined)[]).concat(m.material as THREE.Material | THREE.Material[] | undefined)) {
      (mat as THREE.MeshStandardMaterial | undefined)?.map?.dispose();
      mat?.dispose?.();
    }
  });
}

/** Couleur de l'horizon (bas du ciel), aussi celle du brouillard. */
export function couleurHorizon(c?: V3): THREE.Color {
  return couleur3(c, 0x86b8e6).lerp(new THREE.Color(0xffffff), 0.55);
}

/** Ciel en dégradé (fond de la scène). */
export function cielDegrade(c?: V3): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = 2;
  cv.height = 256;
  const x = cv.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 256);
  const base = couleur3(c, 0x86b8e6);
  g.addColorStop(0, `#${base.clone().multiplyScalar(0.75).getHexString()}`);
  g.addColorStop(1, `#${couleurHorizon(c).getHexString()}`);
  x.fillStyle = g;
  x.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ciel, brouillard et ombres du soleil (celui d'`eclairer`) à la mesure de la scène. */
export function ambianceCine(scene: THREE.Scene, soleil: THREE.DirectionalLight, sc: SceneCinematique): void {
  (scene.background as THREE.Texture | null)?.dispose?.();
  scene.background = cielDegrade(sc.c.ciel);
  scene.fog = new THREE.Fog(couleurHorizon(sc.c.ciel), sc.brouillard.proche, sc.brouillard.loin);
  const b = sc.boite(false);
  const centre = b.getCenter(new THREE.Vector3());
  const r = Math.max(8, b.getSize(new THREE.Vector3()).length() / 2);
  soleil.castShadow = true;
  soleil.shadow.mapSize.set(2048, 2048);
  soleil.position.copy(centre).addScaledVector(new THREE.Vector3(-3, 8, -5).normalize(), r * 2);
  soleil.target.position.copy(centre);
  scene.add(soleil.target);
  const cam = soleil.shadow.camera;
  cam.left = cam.bottom = -r;
  cam.right = cam.top = r;
  cam.near = 0.1;
  cam.far = r * 4;
  cam.updateProjectionMatrix();
  soleil.shadow.bias = -0.0004;
  soleil.shadow.normalBias = Math.max(0.02, r / 1500);
}
