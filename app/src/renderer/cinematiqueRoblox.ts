/**
 * Cinématiques (`.cine.json`) : caméra par images clés (mêmes courbes que TweenService), plans (coupes), ralentis,
 * arrêts sur image, fondus, bandes de cinéma, secousses, décor en formes simples, personnages (mannequins qui suivent
 * un trajet en jouant une `.anim.json`) et effets `.model.json` déclenchés à un instant.
 * Deux temps : le temps du FILM (barre de temps, caméra) et le temps de la SCÈNE (personnages, effets), que les
 * ralentis et les arrêts sur image ralentissent ou figent.
 */
import * as THREE from 'three';
import { lireAnimation, type AnimationLupo } from './animationRoblox';
import { Mannequin } from './mannequin';
import { SceneEffet, chargerTextures, lireEffet, texturesDe } from './effetRoblox';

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
    rig?: 'R6' | 'R15';
    couleur?: V3;
    position?: V3;
    rotation?: number;
    animation?: string;
    debut?: number;
    trajet?: { t: number; position: V3 }[];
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

export class SceneCinematique {
  readonly groupe = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 2000);
  private persos: { def: NonNullable<Cinematique['personnages']>[number]; m: Mannequin; anim?: AnimationLupo }[] = [];
  private effets: { def: NonNullable<Cinematique['effets']>[number]; e: SceneEffet; local: number }[] = [];
  avertissements: string[] = [];
  private dernierS = 0;

  constructor(readonly c: Cinematique) {
    // Sol repoussé en profondeur : un décor posé à y = 0 (sol d'arène) passe devant sans scintiller.
    const sol = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: couleur3(c.sol, 0x4d6b3a), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }),
    );
    sol.rotation.x = -Math.PI / 2;
    sol.position.y = -0.02;
    this.groupe.add(sol);
    const grille = new THREE.GridHelper(400, 100, 0x000000, 0x000000);
    const mg = grille.material as THREE.Material;
    mg.opacity = 0.08;
    mg.transparent = true;
    mg.polygonOffset = true;
    mg.polygonOffsetFactor = 2;
    mg.polygonOffsetUnits = 2;
    grille.position.y = -0.01;
    this.groupe.add(grille);
    for (const d of c.decor ?? []) {
      if (!estV3(d.position)) continue;
      const t = d.taille ?? [4, 4, 4];
      const geo =
        d.forme === 'boule'
          ? new THREE.SphereGeometry(t[0] / 2, 24, 16)
          : d.forme === 'cylindre'
            ? new THREE.CylinderGeometry(t[0] / 2, t[0] / 2, t[1], 24)
            : new THREE.BoxGeometry(...t);
      const col = couleur3(d.couleur, 0xa3a2a5);
      const tr = d.transparence ?? 0;
      const mat = d.neon
        ? new THREE.MeshBasicMaterial({ color: col.multiplyScalar(1.5), transparent: tr > 0, opacity: 1 - tr })
        : new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, transparent: tr > 0, opacity: 1 - tr });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(v3(d.position));
      if (d.rotation) m.rotation.set(...(d.rotation.map((x) => THREE.MathUtils.degToRad(x)) as V3), 'YXZ');
      this.groupe.add(m);
    }
  }

  /** Charge les personnages (animations) et les effets (fichiers du projet). */
  async charger(projet: string, lire: (chemin: string) => Promise<string | null>): Promise<void> {
    const abs = (f: string) => (/^[a-z]:[\\/]/i.test(f) ? f : `${projet}\\${f.replace(/\//g, '\\')}`);
    for (const def of this.c.personnages ?? []) {
      const m = new Mannequin();
      m.construire(def.rig ?? 'R15');
      const col = couleur3(def.couleur, 0xe9dfcd);
      m.groupe.traverse((x) => {
        const mesh = x as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (mesh.isMesh && mat?.color && mat.color.getHex() === 0xe9dfcd) {
          mesh.material = mat.clone();
          (mesh.material as THREE.MeshStandardMaterial).color.copy(col);
        }
      });
      let anim: AnimationLupo | undefined;
      if (def.animation) {
        const t = await lire(abs(def.animation));
        const r = t ? lireAnimation(t) : null;
        if (r && 'animation' in r) anim = r.animation;
        else this.avertissements.push(`Animation de « ${def.nom} » illisible ou introuvable (${def.animation}).`);
      }
      const conteneur = new THREE.Group();
      conteneur.add(m.groupe);
      this.groupe.add(conteneur);
      this.persos.push({ def, m, anim });
    }
    for (const def of this.c.effets ?? []) {
      const t = await lire(abs(def.fichier));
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

  /** Met la scène à l'instant f du film. */
  poser(f: number): void {
    const c = this.c;
    const s = tempsScene(c, f);
    for (const p of this.persos) {
      const d = p.def;
      const conteneur = p.m.groupe.parent!;
      let pos = v3(d.position ?? [0, 0, 0]);
      let lacet = THREE.MathUtils.degToRad(d.rotation ?? 0);
      const tr = d.trajet && d.trajet.length ? [...d.trajet].sort((a, b) => a.t - b.t) : null;
      if (tr) {
        const i = tr.findIndex((k) => k.t > s);
        const a = tr[Math.max(0, (i === -1 ? tr.length : i) - 1)];
        const b = tr[i === -1 ? tr.length - 1 : i];
        const x = a === b ? 0 : (s - a.t) / Math.max(1e-6, b.t - a.t);
        pos = v3(a.position).lerp(v3(b.position), Math.min(1, Math.max(0, x)));
        const dir = v3(b.position).sub(v3(a.position));
        if (a !== b && dir.lengthSq() > 1e-4 && x > 0 && x < 1) lacet = Math.atan2(-dir.x, -dir.z); // le mannequin regarde vers -Z
      }
      conteneur.position.copy(pos);
      conteneur.rotation.y = lacet;
      const ta = Math.max(0, s - (d.debut ?? 0));
      const anim = p.anim ?? { rig: d.rig ?? 'R15', keyframes: [{ t: 0, poses: {} }] };
      const duree = anim.duree ?? 1;
      p.m.poser(anim, anim.boucle ? ta % duree : Math.min(ta, duree));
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

  /**
   * Ce qui gêne la caméra du film à l'instant posé : caméra dans un bloc du décor, ou collée à un personnage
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
    for (const p of this.persos) {
      const centre = p.m.groupe.parent!.position.clone().add(new THREE.Vector3(0, 2.6, 0));
      const dist = cam.distanceTo(centre);
      const devant = centre.clone().project(this.camera).z < 1;
      if (dist < 2.8 && devant) r.push(`la caméra est à ${dist.toFixed(1).replace('.', ',')} stud de « ${p.def.nom} » (il cache l'image)`);
    }
    return r;
  }

  get tempsSceneActuel(): number {
    return this.dernierS;
  }

  /** Trajet de la caméra (ligne) pour la vue libre et la vue de dessus. */
  trajetCamera(): THREE.Vector3[] {
    const r: THREE.Vector3[] = [];
    for (let f = 0; f <= this.c.duree + 1e-6; f += this.c.duree / 200) r.push(cameraA(this.c, f).pos);
    return r;
  }

  /** Boîte de toute la scène (décor, personnages, caméra). */
  boite(): THREE.Box3 {
    const b = new THREE.Box3();
    for (const d of this.c.decor ?? []) if (estV3(d.position)) b.expandByPoint(v3(d.position));
    for (const p of this.c.personnages ?? []) {
      if (p.position) b.expandByPoint(v3(p.position));
      for (const k of p.trajet ?? []) b.expandByPoint(v3(k.position));
    }
    for (const p of this.trajetCamera()) b.expandByPoint(p);
    for (const k of this.c.camera) if (k.cible) b.expandByPoint(v3(k.cible));
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 4, 10));
    return b.expandByScalar(2);
  }

  liberer(): void {
    for (const p of this.persos) p.m.vider();
    for (const x of this.effets) x.e.liberer();
    this.groupe.traverse((x) => {
      const m = x as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
  }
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
  g.addColorStop(1, `#${base.clone().lerp(new THREE.Color(0xffffff), 0.55).getHexString()}`);
  x.fillStyle = g;
  x.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
