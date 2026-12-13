/**
 * Le mannequin 3D des animations de personnage, partagé par l'aperçu (ApercuAnimation) et par la planche que
 * voient les agents (plancheAnimation) : même rendu dans les deux.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Squelette, echantillonner, pointsSuivis, type AnimationLupo, type TypeRig } from './animationRoblox';

/** Lumières et reflets doux de l'aperçu ; rend le soleil (pour y régler des ombres). */
export function eclairer(scene: THREE.Scene, renderer: THREE.WebGLRenderer): THREE.DirectionalLight {
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.8;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x1b1814, 0.7));
  const soleil = new THREE.DirectionalLight(0xffffff, 1.6);
  soleil.position.set(-3, 8, -5);
  scene.add(soleil);
  return soleil;
}

/** Mannequin arrondi sans visage (bande sombre pour le regard), points de couleur au bout des mains et des pieds. */
export class Mannequin {
  /** Les pièces, posées pour que le bas du mannequin au repos touche le sol (y = 0). */
  readonly groupe = new THREE.Group();
  /** Chemins des mains et des pieds sur toute la durée (« Trajectoires »). */
  readonly trajets = new THREE.Group();
  squelette?: Squelette;
  hauteurAuSol = 0;

  constructor() {
    this.trajets.visible = false; // cachées tant que « Trajectoires » n'est pas allumé
  }
  private pieces = new Map<string, THREE.Mesh>();
  private marqueurs: { mesh: THREE.Mesh; piece: string; local: THREE.Vector3 }[] = [];

  /** `rayonPoints` : taille des points de couleur (plus gros sur la planche des agents, en petites images). */
  construire(rig: TypeRig, rayonPoints = 0.11): void {
    this.vider();
    const sq = new Squelette(rig);
    this.squelette = sq;
    this.hauteurAuSol = sq.hauteurAuSol();
    this.groupe.position.y = this.hauteurAuSol;
    const crème = new THREE.MeshStandardMaterial({ color: 0xe9dfcd, roughness: 0.62, metalness: 0 });
    const tete = new THREE.MeshStandardMaterial({ color: 0xf2e9d8, roughness: 0.55, metalness: 0 });
    const regard = new THREE.MeshStandardMaterial({ color: 0x23201c, roughness: 0.4 });
    for (const p of sq.pieces) {
      if (p.invisible) continue;
      let mesh: THREE.Mesh;
      if (p.tete) {
        // Tête ronde : sphère à la taille de la pièce (R6 : le maillage de tête de Roblox est ~1,25 stud).
        const d = rig === 'R6' ? 1.25 : (p.taille.x + p.taille.y + p.taille.z) / 3;
        mesh = new THREE.Mesh(new THREE.SphereGeometry(d / 2, 32, 20), tete);
        const bande = new THREE.Mesh(new RoundedBoxGeometry(d * 0.78, d * 0.2, d * 0.1, 2, d * 0.04), regard);
        bande.position.set(0, d * 0.06, -d * 0.46);
        mesh.add(bande);
      } else {
        const r = Math.min(p.taille.x, p.taille.y, p.taille.z) * 0.3;
        mesh = new THREE.Mesh(new RoundedBoxGeometry(p.taille.x, p.taille.y, p.taille.z, 3, r), crème);
      }
      mesh.matrixAutoUpdate = false;
      this.groupe.add(mesh);
      this.pieces.set(p.nom, mesh);
    }
    for (const s of pointsSuivis(rig)) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(rayonPoints, 12, 8), new THREE.MeshBasicMaterial({ color: s.couleur }));
      mesh.matrixAutoUpdate = false;
      this.groupe.add(mesh);
      this.marqueurs.push({ mesh, piece: s.piece, local: s.local });
    }
  }

  /** Pose le mannequin à l'instant `t` de l'animation. */
  poser(anim: AnimationLupo, t: number): void {
    if (!this.squelette) return;
    const monde = this.squelette.poser(echantillonner(anim, t));
    for (const [nom, mesh] of this.pieces) {
      const m = monde.get(nom);
      if (m) mesh.matrix.copy(m);
    }
    for (const k of this.marqueurs) {
      const m = monde.get(k.piece);
      if (m) k.mesh.matrix.makeTranslation(...k.local.clone().applyMatrix4(m).toArray());
    }
  }

  /** Trace le chemin des mains et des pieds sur toute la durée. */
  calculerTrajets(anim: AnimationLupo): void {
    for (const l of [...this.trajets.children]) {
      this.trajets.remove(l);
      (l as THREE.Line).geometry.dispose();
      ((l as THREE.Line).material as THREE.Material).dispose();
    }
    if (!this.squelette) return;
    const duree = anim.duree ?? 1;
    const pas = 1 / 60;
    const suivis = pointsSuivis(this.squelette.type);
    const points: THREE.Vector3[][] = suivis.map(() => []);
    for (let t = 0; t <= duree + 1e-6; t += pas) {
      const monde = this.squelette.poser(echantillonner({ ...anim, boucle: false }, t));
      suivis.forEach((s, i) => {
        const m = monde.get(s.piece);
        if (m) points[i].push(s.local.clone().applyMatrix4(m));
      });
    }
    suivis.forEach((s, i) => {
      const ligne = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points[i]),
        new THREE.LineBasicMaterial({ color: s.couleur, transparent: true, opacity: 0.85 }),
      );
      this.trajets.add(ligne);
    });
    this.trajets.position.y = this.hauteurAuSol;
  }

  vider(): void {
    for (const o of [...this.groupe.children]) {
      this.groupe.remove(o);
      o.traverse((x) => {
        const m = x as THREE.Mesh;
        m.geometry?.dispose();
        if (m.isMesh && m !== o) (m.material as THREE.Material).dispose?.();
      });
    }
    this.pieces.clear();
    this.marqueurs = [];
  }
}
