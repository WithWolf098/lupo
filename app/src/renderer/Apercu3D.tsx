import Choix from './Choix';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { reglagesModeleVides } from '../shared/api';
import type {
  DecalageModele,
  InfosEnvoiRoblox,
  InfosModele,
  OptionsEnvoiRoblox,
  ReglagesModele,
  ResultatEnvoiRoblox,
  SourceModele,
  StudioRoblox,
} from '../shared/api';
import { api, messageErreur } from './api';
import { t, tn } from './i18n';
import { IAppareil, ICible, ICoche, ICube, IExterne, IFilDeFer, INuageEnvoi, ISol, ISync, ITelecharger, IX } from './icones';
import { PanneauModele } from './PanneauModele';

/** Une pièce nommée du modèle (= un objet Blender), dans l'ordre de l'arbre. */
export interface PieceModele {
  nom: string;
  profondeur: number;
  maillage: boolean; // contient de la géométrie
  os: boolean; // os d'un squelette
}
export interface MateriauModele {
  nom: string;
  couleur: string; // couleur d'origine « #rrggbb »
  texture: boolean; // la couleur choisie teinte la texture
}
export interface ClipModele {
  nom: string;
  duree: number;
  pistes: { nom: string; temps: number[] }[]; // une ligne par pièce animée
}
export interface MesuresModele {
  triangles: number;
  parPiece: { nom: string; triangles: number }[];
  taille: [number, number, number]; // largeur × hauteur × profondeur (studs)
  bas: number; // hauteur du point le plus bas
  pieces: number;
  materiaux: number;
}
export type ModeGizmo = 'choisir' | 'deplacer' | 'tourner' | 'echelle';

interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
}
const copiePose = (o: THREE.Object3D): Pose => ({ p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
const DEG = Math.PI / 180;

/** Rotation du décalage : Euler « XYZ » en degrés, comme dans le script d'export de Blender. */
const quatDecalage = (r?: [number, number, number]) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler((r?.[0] ?? 0) * DEG, (r?.[1] ?? 0) * DEG, (r?.[2] ?? 0) * DEG, 'XYZ'));
const arrondi = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Même angle que la miniature de Blender : trois quarts avant-droit, un peu au-dessus (axes glTF, Y en haut). */
const DIRECTION_VUE = new THREE.Vector3(0.75, 0.7, 1.25).normalize();

/** Boîte à cadrer : sans les « fonds » (sol ou décor plat bien plus grand que le modèle), comme la miniature Blender. */
function boiteUtile(racine: THREE.Object3D): THREE.Box3 {
  const plates: THREE.Box3[] = [];
  const solides = new THREE.Box3();
  racine.updateWorldMatrix(true, true);
  racine.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    if (b.isEmpty()) return;
    const t = b.getSize(new THREE.Vector3());
    if (Math.min(t.x, t.y, t.z) < 0.02 * Math.max(t.x, t.y, t.z, 1e-6)) plates.push(b);
    else solides.union(b);
  });
  if (solides.isEmpty()) return new THREE.Box3().setFromObject(racine);
  const diag = solides.getSize(new THREE.Vector3()).length();
  for (const b of plates) if (b.getSize(new THREE.Vector3()).length() <= 3 * diag) solides.union(b);
  return solides;
}

/** La scène three.js : chargement d'un GLB, caméra orbitale, grille. Rendu seulement quand quelque chose bouge. */
export class Visionneuse {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  private controls: OrbitControls;
  private horloge = new THREE.Timer();
  private observateur: ResizeObserver;
  private modele?: THREE.Object3D;
  private grille?: THREE.GridHelper;
  private mixer?: THREE.AnimationMixer;
  private raf = 0;
  private besoin = true;
  anime = true;
  private vitesse = 1;
  private fil = false;
  private grilleVisible = true;

  // Réglages à la main (onglets Apparence / Positions) : pièces nommées, matériaux, animations.
  private pieces = new Map<string, { obj: THREE.Object3D; base: Pose; anim?: Pose }>();
  private listePieces: PieceModele[] = [];
  private materiaux = new Map<string, { mats: THREE.MeshStandardMaterial[]; orig: THREE.Color; texture: boolean }>();
  private clips: THREE.AnimationClip[] = [];
  private actions: THREE.AnimationAction[] = [];
  private clipActif = 0;
  private reglages: ReglagesModele = {};
  private aRemettre = new Set<string>();
  private selection: string | null = null;
  private boiteSel?: THREE.BoxHelper;
  private gizmo: TransformControls;
  private mode: ModeGizmo = 'choisir';
  surSelection?: (nom: string | null) => void;
  surDecalage?: (nom: string, d: DecalageModele) => void;

  constructor(private conteneur: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    conteneur.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.8;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x1b1814, 0.7));
    const soleil = new THREE.DirectionalLight(0xffffff, 1.6);
    soleil.position.set(3, 6, 4);
    this.scene.add(soleil);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.addEventListener('change', () => (this.besoin = true));
    this.controls.addEventListener('start', () => (this.touchee = true));

    // Gizmo des pièces (déplacer / tourner / échelle).
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSpace('local');
    this.gizmo.setSize(0.8);
    this.gizmo.addEventListener('change', () => (this.besoin = true));
    this.gizmo.addEventListener('dragging-changed', (e) => (this.controls.enabled = !(e as unknown as { value: boolean }).value));
    this.gizmo.addEventListener('objectChange', () => this.decalageDuGizmo());
    this.scene.add(this.gizmo.getHelper());

    // Clic (sans glisser) dans la vue : choisir une pièce.
    let depart: { x: number; y: number } | null = null;
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => (depart = e.button === 0 ? { x: e.clientX, y: e.clientY } : null));
    canvas.addEventListener('pointerup', (e) => {
      if (!depart || !this.choixActif || this.gizmo.dragging) return;
      const loin = Math.hypot(e.clientX - depart.x, e.clientY - depart.y) > 4;
      depart = null;
      if (!loin) this.choisirAuPoint(e.clientX, e.clientY);
    });

    this.observateur = new ResizeObserver(() => this.redim());
    this.observateur.observe(conteneur);
    this.redim();

    const boucle = (t?: number) => {
      this.raf = requestAnimationFrame(boucle);
      this.horloge.update(t);
      const dt = Math.min(this.horloge.getDelta(), 0.1);
      const bouge = this.controls.update(dt);
      if (this.mixer && this.anime && !this.gizmo.dragging) {
        this.poser(dt);
        this.besoin = true;
      }
      if (bouge || this.besoin) {
        this.renderer.render(this.scene, this.camera);
        this.besoin = false;
      }
    };
    boucle();
  }

  private redim(): void {
    const w = Math.max(1, this.conteneur.clientWidth);
    const h = Math.max(1, this.conteneur.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Le panneau du bas cache une partie de la vue : le centre de l'image remonte au milieu de la partie libre.
    const marge = Math.min(this.margeBas, h * 0.6);
    if (marge > 0) this.camera.setViewOffset(w, h, 0, marge / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.besoin = true;
  }

  private margeBas = 0;
  private touchee = false; // l'utilisateur a bougé la caméra depuis le dernier cadrage

  setMargeBas(px: number): void {
    if (Math.abs(px - this.margeBas) < 2) return;
    this.margeBas = px;
    this.redim();
    if (!this.touchee && this.dejaCadre) this.cadrer();
  }

  /**
   * Un sol plat (horizontal) au niveau de la grille, ou un peu au-dessus, qui en couvre au moins la moitié dans
   * les deux sens : la grille serait cachée dessous (ou clignoterait à travers).
   */
  private solSurLaGrille(racine: THREE.Object3D, grille: THREE.GridHelper, cote: number, hauteur: number): boolean {
    const { x: cx, y, z: cz } = grille.position;
    const eps = Math.max(cote * 0.002, 1e-3);
    const demi = cote / 2;
    let cache = false;
    racine.traverse((o) => {
      if (cache || !(o as THREE.Mesh).isMesh) return;
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) return;
      const t = b.getSize(new THREE.Vector3());
      if (t.y >= 0.02 * Math.max(t.x, t.z, 1e-6)) return; // pas plat à l'horizontale
      if (b.max.y < y - eps || b.min.y > y + Math.max(eps, hauteur * 0.25)) return; // pas au niveau de la grille
      const couvreX = Math.min(b.max.x, cx + demi) - Math.max(b.min.x, cx - demi);
      const couvreZ = Math.min(b.max.z, cz + demi) - Math.max(b.min.z, cz - demi);
      if (couvreX >= cote * 0.5 && couvreZ >= cote * 0.5) cache = true;
    });
    return cache;
  }

  /** Charge le modèle ; `sol` = un sol du modèle cache la grille (elle est alors masquée). */
  setVitesse(v: number) {
    this.vitesse = v;
    if (this.mixer) this.mixer.timeScale = v;
  }

  /** Un modèle a déjà été cadré : une mise à jour peut garder la vue. */
  private dejaCadre = false;

  async charger(glb: Uint8Array, garderVue: boolean): Promise<{ animations: number; sol: boolean }> {
    // Le fichier peut changer pendant le tout premier chargement (ex. copie d'une révision) : la mise à jour
    // remplace alors ce chargement, et il n'y a encore aucune vue à garder → on cadre quand même.
    if (!this.dejaCadre) garderVue = false;
    const tampon = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
    const gltf = await new GLTFLoader().parseAsync(tampon, '');
    this.vider();
    this.modele = gltf.scene;
    this.scene.add(gltf.scene);
    this.recenser(gltf.scene);
    this.clips = gltf.animations;
    if (gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(gltf.scene);
      this.mixer.timeScale = this.vitesse;
      this.actions = gltf.animations.map((a) => this.mixer!.clipAction(a));
      this.clipActif = Math.min(this.clipActif, this.clips.length - 1);
      this.actions[this.clipActif].play();
    }
    this.appliquerFil();
    this.appliquerReglages();

    // Grille au pied du modèle, à sa mesure.
    const boite = boiteUtile(gltf.scene);
    const taille = boite.isEmpty() ? new THREE.Vector3(2, 2, 2) : boite.getSize(new THREE.Vector3());
    const cote = Math.max(2, Math.ceil(Math.max(taille.x, taille.z) * 2.5));
    this.grille = new THREE.GridHelper(cote, Math.min(cote, 60), 0x4a4239, 0x2b2621);
    this.grille.position.set(
      boite.isEmpty() ? 0 : (boite.min.x + boite.max.x) / 2,
      boite.isEmpty() ? 0 : boite.min.y,
      boite.isEmpty() ? 0 : (boite.min.z + boite.max.z) / 2,
    );
    const sol = this.solSurLaGrille(gltf.scene, this.grille, cote, taille.y);
    if (!garderVue) this.grilleVisible = !sol; // nouveau modèle : choix automatique (le bouton peut la remettre)
    this.grille.visible = this.grilleVisible;
    this.scene.add(this.grille);

    if (!garderVue) this.cadrer();
    this.besoin = true;
    return { animations: gltf.animations.length, sol };
  }

  cadrer(): void {
    if (!this.modele) return;
    const boite = boiteUtile(this.modele);
    if (boite.isEmpty()) return;
    this.dejaCadre = true;
    this.touchee = false;
    const centre = boite.getCenter(new THREE.Vector3());
    // Recul juste suffisant pour voir les 8 coins de la boîte, en largeur comme en hauteur (hors panneau du bas).
    const h = Math.max(1, this.conteneur.clientHeight);
    const tv0 = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const tv = tv0 * (1 - Math.min(this.margeBas, h * 0.6) / h);
    const th = tv0 * this.camera.aspect;
    const avant = DIRECTION_VUE.clone().negate();
    const droite = new THREE.Vector3().crossVectors(avant, new THREE.Vector3(0, 1, 0)).normalize();
    const haut = new THREE.Vector3().crossVectors(droite, avant);
    let besoin = 0.01;
    for (const x of [boite.min.x, boite.max.x])
      for (const y of [boite.min.y, boite.max.y])
        for (const z of [boite.min.z, boite.max.z]) {
          const v = new THREE.Vector3(x, y, z).sub(centre);
          const p = v.dot(avant);
          besoin = Math.max(besoin, Math.abs(v.dot(droite)) / th - p, Math.abs(v.dot(haut)) / tv - p);
        }
    const distance = besoin * 1.12;
    this.camera.position.copy(centre).addScaledVector(DIRECTION_VUE, distance);
    this.camera.near = distance / 200;
    this.camera.far = distance * 50;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(centre);
    this.controls.maxDistance = distance * 8;
    this.controls.update();
    this.besoin = true;
  }

  setFil(v: boolean): void {
    this.fil = v;
    this.appliquerFil();
    this.besoin = true;
  }

  setGrille(v: boolean): void {
    this.grilleVisible = v;
    if (this.grille) this.grille.visible = v;
    this.besoin = true;
  }

  private appliquerFil(): void {
    this.modele?.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) (mat as THREE.MeshStandardMaterial).wireframe = this.fil;
    });
  }

  // ---------- Pièces, matériaux, animations ----------

  /** Pièces nommées (nœuds glTF = objets Blender, sans les os) et matériaux nommés du modèle. */
  private recenser(racine: THREE.Object3D): void {
    this.pieces.clear();
    this.listePieces = [];
    this.materiaux.clear();
    const parcourir = (o: THREE.Object3D, profondeur: number) => {
      let p = profondeur;
      const nom = o.userData?.name;
      if (o !== racine && typeof nom === 'string' && nom && !this.pieces.has(nom)) {
        const os = (o as THREE.Bone).isBone === true;
        let maillage = false;
        if (!os) o.traverse((x) => (maillage ||= (x as THREE.Mesh).isMesh === true));
        this.pieces.set(nom, { obj: o, base: copiePose(o) });
        this.listePieces.push({ nom, profondeur, maillage, os });
        p = profondeur + 1;
      }
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh)
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const mat = m as THREE.MeshStandardMaterial;
          // Un matériau cuit pour l'aperçu (shader cartoon) est une copie « X.001 » : son vrai nom est dans les extras.
          const cle = (typeof mat?.userData?.lupo_nom === 'string' && mat.userData.lupo_nom) || mat?.name;
          if (!cle || !mat.color) continue;
          const e = this.materiaux.get(cle);
          if (e) {
            if (!e.mats.includes(mat)) e.mats.push(mat);
          } else this.materiaux.set(cle, { mats: [mat], orig: mat.color.clone(), texture: !!mat.map });
        }
      for (const c of o.children) parcourir(c, p);
    };
    parcourir(racine, 0);
    if (this.selection && !this.pieces.has(this.selection)) this.choisir(null);
    // Squelette dessiné quand on peut choisir les pièces (onglet Positions).
    if (this.squelette) {
      this.scene.remove(this.squelette);
      this.squelette.dispose();
      this.squelette = undefined;
    }
    if (this.listePieces.some((p) => p.os)) {
      this.squelette = new THREE.SkeletonHelper(racine);
      const css = getComputedStyle(document.documentElement);
      this.squelette.setColors(
        new THREE.Color(css.getPropertyValue('--texte').trim() || '#ede6dc'),
        new THREE.Color(css.getPropertyValue('--accent').trim() || '#4cc97f'),
      );
      const m = this.squelette.material as THREE.LineBasicMaterial;
      m.depthTest = false;
      m.transparent = true;
      m.opacity = 0.75;
      this.squelette.renderOrder = 9;
      this.squelette.visible = this.choixActif;
      this.scene.add(this.squelette);
    }
  }

  private squelette?: THREE.SkeletonHelper;
  private _choixActif = false;
  /** Clic dans la vue pour choisir une pièce (onglet Positions ouvert) ; montre aussi le squelette. */
  get choixActif(): boolean {
    return this._choixActif;
  }
  set choixActif(v: boolean) {
    this._choixActif = v;
    if (this.squelette) this.squelette.visible = v;
    this.besoin = true;
  }

  /**
   * Pour les os décalés : déplacement dans la scène entre la pose de repos d'origine et la nouvelle (matrice
   * three.js, axes glTF, sans la taille du modèle). Écrit dans le fichier pour que Blender le refasse à l'export.
   */
  mondeDesOs(r: ReglagesModele): Record<string, number[]> | undefined {
    const modele = this.modele;
    const os = Object.keys(r.decalages ?? {}).filter((n) => (this.pieces.get(n)?.obj as THREE.Bone | undefined)?.isBone);
    if (!modele || !os.length) return undefined;
    const sauve = this.reglages;
    const releve = () => {
      this.poseDeRepos();
      modele.updateWorldMatrix(true, true);
      const inv = modele.matrixWorld.clone().invert();
      return os.map((n) => inv.clone().multiply(this.pieces.get(n)!.obj.matrixWorld));
    };
    try {
      this.reglages = { ...r, decalages: {} };
      const avant = releve();
      this.reglages = r;
      const apres = releve();
      return Object.fromEntries(os.map((n, i) => [n, apres[i].multiply(avant[i].invert()).elements.map((v) => arrondi(v, 6))]));
    } finally {
      this.reglages = sauve;
      for (const p of this.pieces.values()) {
        p.obj.position.copy(p.base.p);
        p.obj.quaternion.copy(p.base.q);
        p.obj.scale.copy(p.base.s);
      }
      this.poser(0);
    }
  }

  arbre(): PieceModele[] {
    return this.listePieces;
  }

  listeMateriaux(): MateriauModele[] {
    return [...this.materiaux].map(([nom, m]) => ({ nom, couleur: `#${m.orig.getHexString()}`, texture: m.texture }));
  }

  listeClips(): ClipModele[] {
    return this.clips.map((c) => {
      const parNoeud = new Map<string, Set<number>>();
      for (const piste of c.tracks) {
        const noeud = THREE.PropertyBinding.parseTrackName(piste.name).nodeName;
        const obj = this.modele?.getObjectByName(noeud);
        const nom = (typeof obj?.userData?.name === 'string' && obj.userData.name) || noeud;
        const s = parNoeud.get(nom) ?? new Set<number>();
        for (const t of piste.times) s.add(Math.round(t * 1000) / 1000);
        parNoeud.set(nom, s);
      }
      return { nom: c.name || t('Animation'), duree: c.duration, pistes: [...parNoeud].map(([nom, s]) => ({ nom, temps: [...s].sort((a, b) => a - b) })) };
    });
  }

  /** Réglages de l'utilisateur : taille, couleurs, pièces masquées, décalages. */
  setReglages(r: ReglagesModele): void {
    this.reglages = r;
    this.appliquerReglages();
  }

  private appliquerReglages(): void {
    if (!this.modele) return;
    const r = this.reglages;
    this.modele.scale.setScalar(r.taille ?? 1);
    const caches = new Set(r.caches ?? []);
    for (const [nom, p] of this.pieces) p.obj.visible = !caches.has(nom);
    for (const [nom, m] of this.materiaux) {
      const c = r.couleurs?.[nom];
      for (const mat of m.mats) {
        if (c) mat.color.set(c);
        else mat.color.copy(m.orig);
      }
    }
    if (this.selection && caches.has(this.selection)) this.gizmo.detach();
    else this.attacherGizmo();
    this.poser(0);
    this.besoin = true;
  }

  /**
   * Pose de chaque pièce = pose d'origine (ou de l'animation) + son décalage. Les pièces décalées sont d'abord remises
   * à leur pose d'origine, l'animation repose ensuite celles qu'elle anime, puis les décalages s'ajoutent.
   */
  private poser(dt: number): void {
    const decalages = this.reglages.decalages ?? {};
    const touchees = new Set([...this.aRemettre, ...Object.keys(decalages)]);
    if (this.selection) touchees.add(this.selection);
    for (const nom of touchees) {
      const p = this.pieces.get(nom);
      if (!p) continue;
      p.obj.position.copy(p.base.p);
      p.obj.quaternion.copy(p.base.q);
      p.obj.scale.copy(p.base.s);
    }
    this.mixer?.update(dt);
    for (const nom of touchees) {
      const p = this.pieces.get(nom);
      if (!p) continue;
      p.anim = copiePose(p.obj);
      const d = decalages[nom];
      if (!d) continue;
      if (d.p) p.obj.position.add(new THREE.Vector3(...d.p));
      if (d.r) p.obj.quaternion.multiply(quatDecalage(d.r));
      if (d.s) p.obj.scale.multiply(new THREE.Vector3(...d.s));
    }
    this.aRemettre = new Set(Object.keys(decalages));
    this.boiteSel?.update();
  }

  /** Le gizmo a bougé la pièce choisie : son décalage = sa pose − la pose d'origine (ou de l'animation). */
  private decalageDuGizmo(): void {
    const nom = this.selection;
    const p = nom ? this.pieces.get(nom) : undefined;
    if (!nom || !p) return;
    const ref = p.anim ?? p.base;
    const dp = p.obj.position.clone().sub(ref.p);
    const dq = ref.q.clone().invert().multiply(p.obj.quaternion);
    const e = new THREE.Euler().setFromQuaternion(dq, 'XYZ');
    const ds = new THREE.Vector3(p.obj.scale.x / (ref.s.x || 1), p.obj.scale.y / (ref.s.y || 1), p.obj.scale.z / (ref.s.z || 1));
    const d: DecalageModele = {};
    if (dp.lengthSq() > 1e-12) d.p = [arrondi(dp.x, 4), arrondi(dp.y, 4), arrondi(dp.z, 4)];
    const r: [number, number, number] = [arrondi(e.x / DEG, 2), arrondi(e.y / DEG, 2), arrondi(e.z / DEG, 2)];
    if (r.some((v) => v !== 0)) d.r = r;
    const s: [number, number, number] = [arrondi(ds.x, 4), arrondi(ds.y, 4), arrondi(ds.z, 4)];
    if (s.some((v) => v !== 1)) d.s = s;
    this.boiteSel?.update();
    this.surDecalage?.(nom, d);
  }

  choisir(nom: string | null): void {
    this.selection = nom && this.pieces.has(nom) ? nom : null;
    if (this.boiteSel) {
      this.scene.remove(this.boiteSel);
      this.boiteSel.dispose();
      this.boiteSel = undefined;
    }
    const p = this.selection ? this.pieces.get(this.selection) : undefined;
    if (p && !(p.obj as THREE.Bone).isBone) {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4cc97f';
      this.boiteSel = new THREE.BoxHelper(p.obj, new THREE.Color(accent));
      (this.boiteSel.material as THREE.LineBasicMaterial).depthTest = false;
      this.boiteSel.renderOrder = 10;
      this.scene.add(this.boiteSel);
    }
    this.attacherGizmo();
    this.besoin = true;
  }

  setMode(m: ModeGizmo): void {
    this.mode = m;
    this.attacherGizmo();
  }

  private attacherGizmo(): void {
    const p = this.selection ? this.pieces.get(this.selection) : undefined;
    if (!p || this.mode === 'choisir' || !p.obj.visible) {
      this.gizmo.detach();
    } else {
      this.gizmo.setMode(this.mode === 'deplacer' ? 'translate' : this.mode === 'tourner' ? 'rotate' : 'scale');
      this.gizmo.attach(p.obj);
    }
    this.besoin = true;
  }

  private choisirAuPoint(x: number, y: number): void {
    if (!this.modele) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    const visibles: THREE.Object3D[] = [];
    this.modele.traverseVisible((o) => (o as THREE.Mesh).isMesh && visibles.push(o));
    const hit = ray.intersectObjects(visibles, false)[0];
    const touche = hit?.object;
    let o: THREE.Object3D | null = touche ?? null;
    // Personnage avec squelette : l'os qui pèse le plus sur le triangle touché.
    const peau = touche as THREE.SkinnedMesh | undefined;
    if (peau?.isSkinnedMesh && hit?.face) {
      const idx = peau.geometry.attributes.skinIndex;
      const poids = peau.geometry.attributes.skinWeight;
      if (idx && poids) {
        const total = new Map<number, number>();
        for (const v of [hit.face.a, hit.face.b, hit.face.c])
          for (let k = 0; k < 4; k++) total.set(idx.getComponent(v, k), (total.get(idx.getComponent(v, k)) ?? 0) + poids.getComponent(v, k));
        const meilleur = [...total].sort((a, b) => b[1] - a[1])[0]?.[0];
        const os = meilleur !== undefined ? peau.skeleton.bones[meilleur] : undefined;
        if (os && typeof os.userData?.name === 'string' && this.pieces.get(os.userData.name)?.obj === os) o = os;
      }
    }
    while (o && !(typeof o.userData?.name === 'string' && this.pieces.get(o.userData.name)?.obj === o)) o = o.parent;
    const nom = o ? (o.userData.name as string) : null;
    this.choisir(nom);
    this.surSelection?.(nom);
  }

  // ---------- Lecture des animations ----------

  jouerClip(i: number): void {
    if (!this.mixer || !this.actions[i]) return;
    this.mixer.stopAllAction();
    for (const p of this.pieces.values()) {
      p.obj.position.copy(p.base.p);
      p.obj.quaternion.copy(p.base.q);
      p.obj.scale.copy(p.base.s);
    }
    this.clipActif = i;
    this.actions[i].reset().play();
    this.poser(0);
    this.besoin = true;
  }

  clip(): number {
    return this.clipActif;
  }

  temps(): number {
    return this.actions[this.clipActif]?.time ?? 0;
  }

  setTemps(t: number): void {
    const a = this.actions[this.clipActif];
    if (!a) return;
    a.time = Math.max(0, Math.min(t, a.getClip().duration));
    this.poser(0);
    this.besoin = true;
  }

  // ---------- Infos, capture, export ----------

  /** Pose d'origine + décalages (sans l'animation) : pour mesurer et exporter. `poser(0)` remet l'animation. */
  private poseDeRepos(): void {
    const decalages = this.reglages.decalages ?? {};
    for (const [nom, p] of this.pieces) {
      p.obj.position.copy(p.base.p);
      p.obj.quaternion.copy(p.base.q);
      p.obj.scale.copy(p.base.s);
      const d = decalages[nom];
      if (d?.p) p.obj.position.add(new THREE.Vector3(...d.p));
      if (d?.r) p.obj.quaternion.multiply(quatDecalage(d.r));
      if (d?.s) p.obj.scale.multiply(new THREE.Vector3(...d.s));
    }
  }

  mesures(): MesuresModele | null {
    if (!this.modele) return null;
    this.poseDeRepos();
    try {
      return this.mesurer();
    } finally {
      for (const p of this.pieces.values()) {
        p.obj.position.copy(p.base.p);
        p.obj.quaternion.copy(p.base.q);
        p.obj.scale.copy(p.base.s);
      }
      this.poser(0);
      this.besoin = true;
    }
  }

  private mesurer(): MesuresModele | null {
    if (!this.modele) return null;
    this.modele.updateWorldMatrix(true, true);
    const boite = new THREE.Box3();
    const b = new THREE.Box3();
    const parPiece = new Map<string, number>();
    let triangles = 0;
    let pieces = 0;
    const mats = new Set<string>();
    const proprietaire = (o: THREE.Object3D) => {
      let x: THREE.Object3D | null = o;
      while (x && !(typeof x.userData?.name === 'string' && this.pieces.get(x.userData.name)?.obj === x)) x = x.parent;
      return x ? (x.userData.name as string) : o.name || '?';
    };
    this.modele.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      const n = Math.round((g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3);
      triangles += n;
      const nom = proprietaire(mesh);
      if (!parPiece.has(nom)) pieces++;
      parPiece.set(nom, (parPiece.get(nom) ?? 0) + n);
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mats.add(m?.name || m?.uuid);
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox && !g.boundingBox.isEmpty()) boite.union(b.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld));
    });
    const taille = boite.isEmpty() ? new THREE.Vector3() : boite.getSize(new THREE.Vector3());
    return {
      triangles,
      parPiece: [...parPiece].map(([nom, triangles]) => ({ nom, triangles })).sort((a, b) => b.triangles - a.triangles),
      taille: [taille.x, taille.y, taille.z],
      bas: boite.isEmpty() ? 0 : boite.min.y,
      pieces,
      materiaux: mats.size,
    };
  }

  /** Image PNG de la vue (fond transparent, sans grille ni sélection). */
  capturer(): string {
    const avant = { grille: this.grille?.visible, boite: this.boiteSel?.visible, gizmo: this.gizmo.getHelper().visible };
    if (this.grille) this.grille.visible = false;
    if (this.boiteSel) this.boiteSel.visible = false;
    this.gizmo.getHelper().visible = false;
    // Sans le décalage du panneau du bas : le modèle au centre de l'image.
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.redim();
    if (this.grille) this.grille.visible = !!avant.grille;
    if (this.boiteSel) this.boiteSel.visible = !!avant.boite;
    this.gizmo.getHelper().visible = !!avant.gizmo;
    this.besoin = true;
    return url;
  }

  /** GLB avec les réglages (taille, couleurs, pièces masquées, positions) et les animations. */
  async exporterGlb(): Promise<ArrayBuffer> {
    if (!this.modele) throw new Error(t('Aucun modèle chargé.'));
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    // Pose d'origine + décalages (pas l'image en cours de l'animation).
    const tps = this.temps();
    this.mixer?.stopAllAction();
    for (const p of this.pieces.values()) p.anim = undefined;
    this.poseDeRepos();
    try {
      const res = await new GLTFExporter().parseAsync(this.modele, { binary: true, onlyVisible: true, animations: this.clips });
      return res as ArrayBuffer;
    } finally {
      this.actions[this.clipActif]?.play();
      this.setTemps(tps);
    }
  }

  private vider(): void {
    this.mixer?.stopAllAction();
    this.mixer = undefined;
    this.actions = [];
    this.clips = [];
    this.gizmo.detach();
    for (const h of [this.boiteSel, this.squelette]) {
      if (!h) continue;
      this.scene.remove(h);
      h.dispose();
    }
    this.boiteSel = this.squelette = undefined;
    this.aRemettre.clear();
    for (const o of [this.modele, this.grille]) {
      if (!o) continue;
      this.scene.remove(o);
      o.traverse((x) => {
        const mesh = x as THREE.Mesh;
        mesh.geometry?.dispose();
        const m = mesh.material;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      });
    }
    this.modele = this.grille = undefined;
  }

  detruire(): void {
    cancelAnimationFrame(this.raf);
    this.observateur.disconnect();
    this.horloge.dispose();
    this.vider();
    this.gizmo.dispose();
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

type Envoi = { etat: 'cours'; texte: string } | { etat: 'ok'; res: ResultatEnvoiRoblox } | { etat: 'erreur'; message: string };
type Insertion = { etat: 'cours' | 'ok' | 'erreur'; texte: string };

const lirePref = (k: string, defaut: boolean) => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? defaut : v === '1';
  } catch {
    return defaut;
  }
};
const ecrirePref = (k: string, v: boolean) => {
  try {
    localStorage.setItem(k, v ? '1' : '0');
  } catch {
    /* stockage indisponible */
  }
};

/** Fenêtre d'envoi vers Roblox : pour qui, nouveau modèle ou mise à jour, insertion dans Studio. */
function PanneauEnvoi({
  source,
  scene,
  onEnvoyer,
  onFermer,
}: {
  source: SourceModele;
  scene?: string;
  onEnvoyer: (o: OptionsEnvoiRoblox, studio: StudioRoblox | null) => void;
  onFermer: () => void;
}) {
  const [infos, setInfos] = useState<InfosEnvoiRoblox | null>(null);
  const [erreur, setErreur] = useState('');
  const [studios, setStudios] = useState<StudioRoblox[] | null>(null);
  const [erreurStudio, setErreurStudio] = useState('');
  const [pourGroupe, setPourGroupe] = useState(() => lirePref('lupo.envoi.groupe', false));
  const [mettreAJour, setMettreAJour] = useState(true);
  const [inserer, setInserer] = useState(() => lirePref('lupo.envoi.inserer', false));
  const [studio, setStudio] = useState('');
  const boite = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api.infosEnvoiRoblox(source, scene).then(setInfos, (e) => setErreur(messageErreur(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  const chercherStudios = useCallback(() => {
    setStudios(null);
    setErreurStudio('');
    api.studiosRoblox().then(
      (l) => {
        setStudios(l);
        setStudio((s) => (l.some((x) => x.id === s) ? s : ((l.find((x) => x.mode !== 'Play') ?? l[0])?.id ?? '')));
      },
      (e) => {
        setStudios([]);
        setErreurStudio(messageErreur(e));
      },
    );
  }, []);
  useEffect(() => {
    if (inserer && studios === null) chercherStudios();
  }, [inserer, studios, chercherStudios]);

  // Clic ailleurs ou Échap : on ferme.
  useEffect(() => {
    const clic = (e: PointerEvent) => {
      if (boite.current && !boite.current.contains(e.target as Node) && !(e.target as Element).closest?.('[data-envoi-roblox]')) onFermer();
    };
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('pointerdown', clic);
    window.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('pointerdown', clic);
      window.removeEventListener('keydown', touche);
    };
  }, [onFermer]);

  const groupe = infos?.groupe;
  const vers = pourGroupe && groupe ? 'groupe' : 'compte';
  const precedent = infos?.precedent[vers];
  const cleOk = vers === 'groupe' || !!infos?.cleDefinie;
  const choixStudio = studios?.find((s) => s.id === studio) ?? null;
  const pret = !!infos && cleOk && (!inserer || !!choixStudio);

  return (
    <div className="panneau-envoi" ref={boite}>
      <div className="panneau-envoi-titre">{t('Envoyer vers Roblox')}</div>
      {erreur && <p className="panneau-envoi-note erreur">{erreur}</p>}
      {!infos && !erreur && <p className="panneau-envoi-note">{t('Chargement…')}</p>}
      {infos && (
        <>
          <div className="panneau-envoi-groupe">
            <span className="panneau-envoi-label">{t('Pour')}</span>
            <div className="segments">
              <button
                className={vers === 'compte' ? 'actif' : ''}
                onClick={() => {
                  setPourGroupe(false);
                  ecrirePref('lupo.envoi.groupe', false);
                }}
              >
                {t('Mon compte')}
              </button>
              <button
                className={vers === 'groupe' ? 'actif' : ''}
                disabled={!groupe}
                title={groupe ? t('Groupe {id}', { id: groupe.id }) : t('Aucun groupe : Réglages → Roblox : envoi pour un groupe')}
                onClick={() => {
                  setPourGroupe(true);
                  ecrirePref('lupo.envoi.groupe', true);
                }}
              >
                {groupe ? (groupe.nom ?? t('Groupe {id}', { id: groupe.id })) : t('Groupe')}
              </button>
            </div>
          </div>
          {!cleOk && <p className="panneau-envoi-note erreur">{t('Pas de clé Roblox : Réglages → Modèles 3D → Roblox Open Cloud.')}</p>}

          {precedent ? (
            <div className="panneau-envoi-choix">
              <label className={mettreAJour ? 'actif' : ''}>
                <input type="radio" checked={mettreAJour} onChange={() => setMettreAJour(true)} />
                <span>
                  {t('Mettre à jour le modèle déjà envoyé')}
                  <small>
                    {t('Même id')} <code>{precedent}</code> {t(': les copies dans tes jeux suivent (nouvelle version).')}
                  </small>
                </span>
              </label>
              <label className={!mettreAJour ? 'actif' : ''}>
                <input type="radio" checked={!mettreAJour} onChange={() => setMettreAJour(false)} />
                <span>
                  {t('Créer un nouveau modèle')}
                  <small>{t('Un nouvel id, l’ancien modèle reste tel quel.')}</small>
                </span>
              </label>
            </div>
          ) : (
            <p className="panneau-envoi-note">
              {vers === 'groupe'
                ? t('Premier envoi de ce modèle pour ce groupe : Roblox lui donnera un id.')
                : t('Premier envoi de ce modèle : Roblox lui donnera un id.')}
            </p>
          )}

          <label className="panneau-envoi-case">
            <input
              type="checkbox"
              checked={inserer}
              onChange={(e) => {
                setInserer(e.target.checked);
                ecrirePref('lupo.envoi.inserer', e.target.checked);
              }}
            />
            <span>{t('Insérer ensuite dans Roblox Studio')}</span>
          </label>
          {inserer && (
            <div className="panneau-envoi-studio">
              {studios === null ? (
                <span className="attenue">{t('Recherche des Studio ouverts…')}</span>
              ) : studios.length ? (
                <Choix value={studio} onChange={(e) => setStudio(e.target.value)}>
                  {studios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nom}
                      {s.mode === 'Play' ? t(' (en test)') : ''}
                    </option>
                  ))}
                </Choix>
              ) : (
                <span className={erreurStudio ? 'erreur' : 'attenue'}>{erreurStudio || t('Aucun Studio connecté à Lupo (ouvre une place dans Studio).')}</span>
              )}
              <button className="bouton-icone" title={t('Chercher à nouveau')} onClick={chercherStudios}>
                <ISync width={14} height={14} />
              </button>
            </div>
          )}
        </>
      )}
      <div className="panneau-envoi-actions">
        <span className="attenue petit">{t('Les shaders cartoon sont cuits en texture.')}</span>
        <span className="pousse" />
        <button
          className="bouton principal"
          disabled={!pret}
          onClick={() => onEnvoyer({ pourGroupe: vers === 'groupe', mettreAJour: !!precedent && mettreAJour }, inserer ? choixStudio : null)}
        >
          {precedent && mettreAJour ? t('Mettre à jour') : t('Envoyer')}
        </button>
      </div>
    </div>
  );
}

interface Resultat {
  infos: InfosModele | null;
  miniature?: string;
  avertissement?: string;
  animations: number;
}

/** Aperçu 3D d'un modèle : Blender le prépare sans fenêtre, three.js l'affiche. */
export function Apercu3D({ source }: { source: SourceModele }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const vis = useRef<Visionneuse | null>(null);
  const demande = useRef(0);
  const [etat, setEtat] = useState<'chargement' | 'pret' | 'erreur'>('chargement');
  const [erreur, setErreur] = useState('');
  const [miseAJour, setMiseAJour] = useState(false);
  const [erreurMaj, setErreurMaj] = useState('');
  const [res, setRes] = useState<Resultat | null>(null);
  const [scene, setScene] = useState<string | undefined>();
  const [vue, setVue] = useState<'3d' | 'rendu'>('3d');
  const [fil, setFil] = useState(false);
  const [grille, setGrille] = useState(true);
  const [sol, setSol] = useState(false); // un sol du modèle cache la grille
  const [envoi, setEnvoi] = useState<Envoi | null>(null);
  const [panneau, setPanneau] = useState(false);
  const [insertion, setInsertion] = useState<Insertion | null>(null);
  const [dernierStudio, setDernierStudio] = useState<StudioRoblox | null>(null);
  const [debut, setDebut] = useState(() => Date.now());
  const [, tic] = useState(0);
  // Réglages à la main (`<modèle>.lupo.json`) et ce que le panneau affiche du modèle chargé.
  const [reglages, setReglagesEtat] = useState<ReglagesModele>({});
  const [fichierReglages, setFichierReglages] = useState('');
  const [chargement, setChargement] = useState(0); // +1 à chaque modèle chargé (le panneau relit l'arbre)
  const [note, setNote] = useState<{ texte: string; erreur?: boolean } | null>(null);
  const ecrit = useRef(''); // dernier contenu écrit (pour ignorer l'écho du disque)
  const attenteEcriture = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const chemin = 'chemin' in source ? source.chemin : null;
  const cle = chemin ?? `asset:${'asset' in source ? source.asset : ''}`;
  const nomModele =
    (chemin ?? '')
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.[^.]+$/, '') || t('Modèle');

  useEffect(() => {
    const v = new Visionneuse(conteneur.current!);
    vis.current = v;
    return () => {
      v.detruire();
      vis.current = null;
    };
  }, []);

  const charger = useCallback(
    async (garderVue: boolean) => {
      const n = ++demande.current;
      if (garderVue) setMiseAJour(true);
      else {
        setEtat('chargement');
        setDebut(Date.now());
      }
      try {
        const [r, rg] = await Promise.all([
          api.apercu3D(chemin ? { chemin } : source, scene),
          api.reglagesModele(chemin ? { chemin } : source, scene).catch(() => ({ reglages: {} as ReglagesModele, fichier: '' })),
        ]);
        if (n !== demande.current || !vis.current) return;
        if (!garderVue) {
          ecrit.current = JSON.stringify(rg.reglages);
          setReglagesEtat(rg.reglages);
          setFichierReglages(rg.fichier);
          vis.current.setReglages(rg.reglages);
        }
        const { animations, sol } = await vis.current.charger(r.glb, garderVue);
        setChargement((c) => c + 1);
        setRes({ infos: r.infos, miniature: r.miniature, avertissement: r.avertissement, animations });
        setSol(sol);
        if (!garderVue) setGrille(!sol);
        setEtat('pret');
        setErreurMaj('');
        if (!r.miniature) setVue('3d');
      } catch (e) {
        if (n !== demande.current) return;
        // Pendant une mise à jour (fichier en cours d'écriture…), on garde l'ancien modèle affiché.
        if (garderVue) setErreurMaj(messageErreur(e));
        else {
          setErreur(messageErreur(e));
          setEtat('erreur');
        }
      } finally {
        if (n === demande.current) setMiseAJour(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cle, scene],
  );

  useEffect(() => void charger(false), [charger]);

  // Le fichier change sur le disque (Blender ou un agent l'a enregistré) : l'aperçu suit, sans bouger la caméra.
  // Les réglages changés par quelqu'un d'autre (un agent) sont relus.
  useEffect(() => {
    if (!chemin) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    let tr: ReturnType<typeof setTimeout> | undefined;
    const off = api.surFichiersChanges((liste) => {
      if (liste.some((c) => c.toLowerCase() === chemin.toLowerCase())) {
        clearTimeout(t);
        t = setTimeout(() => void charger(true), 700);
      }
      if (fichierReglages && liste.some((c) => c.toLowerCase() === fichierReglages.toLowerCase())) {
        clearTimeout(tr);
        tr = setTimeout(() => {
          void api.reglagesModele({ chemin }, scene).then((rg) => {
            const texte = JSON.stringify(rg.reglages);
            if (texte === ecrit.current || attenteEcriture.current) return;
            ecrit.current = texte;
            setReglagesEtat(rg.reglages);
            vis.current?.setReglages(rg.reglages);
          });
        }, 300);
      }
    });
    return () => {
      clearTimeout(t);
      clearTimeout(tr);
      off();
    };
  }, [chemin, charger, fichierReglages, scene]);

  /** Ce qui part dans le fichier : les réglages + le déplacement des os calculé ici (Blender en a besoin). */
  const avecOs = (r: ReglagesModele): ReglagesModele => {
    const { osMonde: _ancien, ...reste } = r;
    const m = vis.current?.mondeDesOs(reste);
    return m ? { ...reste, osMonde: m } : reste;
  };

  /** Change les réglages : affichés tout de suite, écrits sur le disque un peu après. */
  const changerReglages = useCallback(
    (f: (r: ReglagesModele) => ReglagesModele) => {
      setReglagesEtat((avant) => {
        const r = f(avant);
        vis.current?.setReglages(r);
        clearTimeout(attenteEcriture.current);
        attenteEcriture.current = setTimeout(() => {
          attenteEcriture.current = undefined;
          ecrit.current = JSON.stringify(r);
          api.ecrireReglagesModele(chemin ? { chemin } : source, scene, avecOs(r)).catch((e) => setNote({ texte: messageErreur(e), erreur: true }));
        }, 400);
        return r;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cle, scene],
  );
  useEffect(() => () => clearTimeout(attenteEcriture.current), []);

  // Hauteur du panneau du bas → le cadrage garde le modèle au-dessus.
  const pied = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pied.current;
    if (!el) return;
    const o = new ResizeObserver(() => vis.current?.setMargeBas(el.offsetHeight + 10));
    o.observe(el);
    return () => {
      o.disconnect();
      vis.current?.setMargeBas(0);
    };
  }, [etat]);

  async function capturer() {
    const v = vis.current;
    if (!v) return;
    try {
      const png = v.capturer().split(',')[1];
      const f = await api.exporterModele(chemin ? { chemin } : source, `${nomModele} - capture`, 'png', png);
      if (f) setNote({ texte: t('Capture enregistrée : {chemin}', { chemin: f }) });
    } catch (e) {
      setNote({ texte: messageErreur(e), erreur: true });
    }
  }

  async function exporterGlb() {
    const v = vis.current;
    if (!v) return;
    try {
      const octets = new Uint8Array(await v.exporterGlb());
      let bin = '';
      for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
      const f = await api.exporterModele(chemin ? { chemin } : source, nomModele, 'glb', btoa(bin));
      if (f) setNote({ texte: t('Modèle exporté (avec tes réglages) : {chemin}', { chemin: f }) });
    } catch (e) {
      setNote({ texte: messageErreur(e), erreur: true });
    }
  }

  // Étapes de l'envoi vers Roblox (export Blender, envoi, traitement par Roblox).
  useEffect(
    () =>
      api.surEtapeRoblox((c, texte) => {
        if (c === cle) setEnvoi((e) => (e?.etat === 'cours' ? { etat: 'cours', texte } : e));
      }),
    [cle],
  );
  useEffect(() => {
    setEnvoi(null);
    setInsertion(null);
    setPanneau(false);
    setNote(null);
  }, [cle]);

  async function envoyerVersRoblox(options: OptionsEnvoiRoblox, studio: StudioRoblox | null) {
    setPanneau(false);
    setInsertion(null);
    setEnvoi({ etat: 'cours', texte: t('Préparation…') });
    let res: ResultatEnvoiRoblox;
    try {
      // Réglages réécrits juste avant (Blender les lit à l'export ; le déplacement des os est recalculé ici).
      if (attenteEcriture.current || !reglagesModeleVides(reglages)) {
        clearTimeout(attenteEcriture.current);
        attenteEcriture.current = undefined;
        ecrit.current = JSON.stringify(reglages);
        await api.ecrireReglagesModele(chemin ? { chemin } : source, scene, avecOs(reglages));
      }
      // Scène choisie dans la liste seulement (sinon : celle du fichier).
      res = await api.envoyerVersRoblox(chemin ? { chemin } : source, scene, options);
      setEnvoi({ etat: 'ok', res });
    } catch (e) {
      setEnvoi({ etat: 'erreur', message: messageErreur(e) });
      return;
    }
    if (studio) await insererDansStudio(studio, res);
  }

  async function insererDansStudio(studio: StudioRoblox | null, res: ResultatEnvoiRoblox) {
    const nom =
      res.fbx
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.fbx$/i, '') || 'Modele';
    let s = studio;
    setInsertion({ etat: 'cours', texte: t('Insertion dans Studio…') });
    try {
      if (!s) {
        const l = await api.studiosRoblox();
        s = l.find((x) => x.mode !== 'Play') ?? l[0] ?? null;
        if (!s) throw new Error(t('Aucun Roblox Studio connecté à Lupo (ouvre une place dans Studio).'));
      }
      setDernierStudio(s);
      await api.insererDansStudio(s.id, res.assetId, nom);
      setInsertion({ etat: 'ok', texte: t('Inséré dans {nom}', { nom: s.nom }) });
    } catch (e) {
      setInsertion({ etat: 'erreur', texte: messageErreur(e) });
    }
  }

  // Compteur de secondes pendant que Blender travaille.
  useEffect(() => {
    if (etat !== 'chargement' && !miseAJour) return;
    const t = setInterval(() => tic((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [etat, miseAJour]);

  const infos = res?.infos;
  const secondes = Math.round((Date.now() - debut) / 1000);

  return (
    <div className="apercu3d">
      <div ref={conteneur} className={`apercu-scene ${vue === 'rendu' ? 'cachee' : ''}`} />
      {vue === 'rendu' && res?.miniature && (
        <div className="apercu-rendu">
          <img src={res.miniature} alt={t('Rendu Blender')} />
        </div>
      )}

      {etat === 'pret' && (
        <>
          <div className="apercu-haut">
            <span
              className="modele-nom"
              title={
                reglagesModeleVides(reglages)
                  ? t('Modèle')
                  : t('Tes réglages sont gardés dans {fichier} et partent avec l’envoi vers Roblox.', { fichier: fichierReglages.split(/[\\/]/).pop() ?? '' })
              }
            >
              <ICube width={14} height={14} />
              <strong>{nomModele}</strong>
              {!reglagesModeleVides(reglages) && <span className="modele-modifie">{t('modifié')}</span>}
            </span>
            {infos && infos.scenes.length > 1 && (
              <Choix value={infos.scene} onChange={(e) => setScene(e.target.value)} title={t('Scène du fichier .blend')}>
                {infos.scenes.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Choix>
            )}
            <span className="pousse" />
            <div className="segments">
              <button className={vue === '3d' ? 'actif' : ''} onClick={() => setVue('3d')}>
                {t('Vue 3D')}
              </button>
              <button
                className={vue === 'rendu' ? 'actif' : ''}
                disabled={!res?.miniature}
                onClick={() => setVue('rendu')}
                title={res?.miniature ? t('Image rendue par Blender (vraies couleurs)') : t('Pas de rendu Blender')}
              >
                {t('Rendu Blender')}
              </button>
            </div>
            <div className="apercu-outils">
              <button className="bouton-icone" title={t('Recentrer')} disabled={vue !== '3d'} onClick={() => vis.current?.cadrer()}>
                <ICible width={16} height={16} />
              </button>
              <button
                className={`bouton-icone ${fil ? 'allume' : ''}`}
                title={t('Fil de fer')}
                disabled={vue !== '3d'}
                onClick={() => {
                  setFil(!fil);
                  vis.current?.setFil(!fil);
                }}
              >
                <IFilDeFer width={16} height={16} />
              </button>
              <button
                className={`bouton-icone ${grille ? 'allume' : ''}`}
                title={sol && !grille ? t('Grille (masquée : le sol du modèle la cache)') : t('Grille')}
                disabled={vue !== '3d'}
                onClick={() => {
                  setGrille(!grille);
                  vis.current?.setGrille(!grille);
                }}
              >
                <ISol width={16} height={16} />
              </button>
              <button className="bouton-icone" title={t('Capture de la vue (PNG, fond transparent)')} disabled={vue !== '3d'} onClick={() => void capturer()}>
                <IAppareil width={16} height={16} />
              </button>
              <button className="bouton-icone" title={t('Refaire l’aperçu')} onClick={() => void charger(true)}>
                <ISync width={15} height={15} />
              </button>
              <button
                className="bouton-icone"
                title={t('Ouvrir dans Blender (avec sa fenêtre)')}
                onClick={() => api.ouvrirDansBlender(chemin ? { chemin } : source).catch((e) => setErreurMaj(messageErreur(e)))}
              >
                <IExterne width={15} height={15} />
              </button>
              <button
                data-envoi-roblox
                className={`bouton-icone ${panneau ? 'allume' : ''}`}
                title={t('Envoyer vers Roblox (export FBX + envoi, mise à jour, insertion dans Studio)')}
                disabled={envoi?.etat === 'cours'}
                onClick={() => setPanneau(!panneau)}
              >
                <INuageEnvoi width={16} height={16} />
              </button>
            </div>
            <button
              className="bouton-exporter-modele"
              title={t('Exporter en .glb avec tes réglages (le 3D Importer de Studio le lit)')}
              onClick={() => void exporterGlb()}
            >
              <ITelecharger width={14} height={14} /> {t('Exporter')}
            </button>
          </div>

          {panneau && (
            <PanneauEnvoi
              source={chemin ? { chemin } : source}
              scene={scene}
              onEnvoyer={(o, s) => void envoyerVersRoblox(o, s)}
              onFermer={() => setPanneau(false)}
            />
          )}

          <div className="apercu-pied" ref={pied}>
            {envoi?.etat === 'ok' && (
              <div className="apercu-message ok">
                <ICoche width={14} height={14} />
                <span>
                  <strong>{envoi.res.misAJour ? t('Modèle mis à jour sur Roblox') : t('Envoyé sur Roblox')}</strong>
                  {envoi.res.groupe && <> {t('pour {nom}', { nom: envoi.res.groupe.nom ?? t('le groupe {id}', { id: envoi.res.groupe.id }) })}</>} · id{' '}
                  <code>{envoi.res.assetId}</code>
                  {envoi.res.objets > 0 && <> · {tn(envoi.res.objets, '{n} objet', '{n} objets')}</>}
                  {envoi.res.cuits.length > 0 && (
                    <span className="attenue" title={envoi.res.cuits.join(', ')}>
                      {' '}
                      · {tn(envoi.res.cuits.length, '{n} cuit en texture', '{n} cuits en texture')}
                    </span>
                  )}
                  {envoi.res.exclus.length > 0 && (
                    <span className="attenue">
                      {' '}
                      · {t('décor non envoyé :')} {envoi.res.exclus.join(', ')}
                    </span>
                  )}
                  {envoi.res.avertissements.length > 0 && (
                    <span className="attente-texte" title={envoi.res.avertissements.join('\n')}>
                      {' '}
                      · {envoi.res.avertissements[0]}
                    </span>
                  )}
                  {insertion && (
                    <span className={`ligne-insertion ${insertion.etat}`} title={insertion.texte}>
                      {insertion.etat === 'cours' ? '✻ ' : insertion.etat === 'ok' ? '✓ ' : ''}
                      {insertion.texte}
                    </span>
                  )}
                  <span className="attenue chemin-fbx" title={envoi.res.fbx}>
                    {envoi.res.fbx}
                  </span>
                </span>
                <button
                  className="bouton"
                  disabled={insertion?.etat === 'cours'}
                  onClick={() => void insererDansStudio(dernierStudio, envoi.res)}
                  title={t('Insère le modèle dans la place ouverte de Roblox Studio')}
                >
                  {t('Insérer dans Studio')}
                </button>
                <button className="bouton" onClick={() => void api.copier(`rbxassetid://${envoi.res.assetId}`)}>
                  {t('Copier l’id')}
                </button>
                <button
                  className="bouton-icone"
                  title={t('Fermer')}
                  onClick={() => {
                    setEnvoi(null);
                    setInsertion(null);
                  }}
                >
                  <IX width={13} height={13} />
                </button>
              </div>
            )}
            {envoi?.etat === 'erreur' && (
              <div className="apercu-message erreur">
                <span>{envoi.message}</span>
                <button className="bouton-icone" title={t('Fermer')} onClick={() => setEnvoi(null)}>
                  <IX width={13} height={13} />
                </button>
              </div>
            )}

            <div className="apercu-bas">
              {envoi?.etat === 'cours' ? (
                <span className="apercu-maj">
                  <span className="etoile">✻</span> {envoi.texte}
                </span>
              ) : miseAJour ? (
                <span className="apercu-maj">
                  <span className="etoile">✻</span> {t('Blender met l’aperçu à jour…')} {secondes > 0 && `${secondes} s`}
                </span>
              ) : erreurMaj ? (
                <span className="apercu-maj erreur" title={erreurMaj}>
                  {erreurMaj}
                </span>
              ) : note ? (
                <span className={`apercu-maj ${note.erreur ? 'erreur' : ''}`} title={note.texte} onClick={() => setNote(null)}>
                  {note.texte}
                </span>
              ) : res?.avertissement ? (
                <span className="apercu-maj attente" title={res.avertissement}>
                  {t('Affiché sans Blender :')} {res.avertissement}
                </span>
              ) : null}
            </div>
            {vis.current && (
              <PanneauModele vis={vis.current} chargement={chargement} reglages={reglages} changer={changerReglages} infosBlender={infos ?? null} />
            )}
          </div>
        </>
      )}

      {etat === 'chargement' && (
        <div className="apercu-centre">
          <span className="ligne-activite">
            <span className="etoile">✻</span> {t('Blender prépare l’aperçu…')} <span className="attenue">{secondes} s</span>
          </span>
          <span className="aide">{t('Blender tourne en arrière-plan, sans fenêtre. La première fois prend quelques secondes.')}</span>
        </div>
      )}
      {etat === 'erreur' && (
        <div className="apercu-centre">
          <p className="erreur-texte">{erreur}</p>
          <button className="bouton" onClick={() => void charger(false)}>
            {t('Réessayer')}
          </button>
        </div>
      )}
    </div>
  );
}
