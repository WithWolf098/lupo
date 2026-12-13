/**
 * Formes des acteurs d'une cinématique (`personnages[].type`) : un traîneau, une voiture, un bateau, un avion, un
 * animal ou un objet en formes simples, au lieu d'un mannequin pour tout. Chaque forme a le bas à y = 0, le devant
 * vers -Z (comme le LookVector de Roblox) et une hauteur connue, pour la mettre à l'échelle (`hauteur` en studs).
 * Un vrai modèle (`modele` : .blend, .glb…) remplace la forme une fois chargé (1 unité Blender = 1 stud).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type TypeActeur = 'personnage' | 'traineau' | 'voiture' | 'bateau' | 'avion' | 'animal' | 'objet';

const ALIAS: Record<string, TypeActeur> = {
  personnage: 'personnage',
  boss: 'personnage',
  pnj: 'personnage',
  joueur: 'personnage',
  humain: 'personnage',
  traineau: 'traineau',
  luge: 'traineau',
  voiture: 'voiture',
  vehicule: 'voiture',
  camion: 'voiture',
  kart: 'voiture',
  bateau: 'bateau',
  navire: 'bateau',
  avion: 'avion',
  vaisseau: 'avion',
  animal: 'animal',
  creature: 'animal',
  monstre: 'animal',
  objet: 'objet',
  caisse: 'objet',
};

/** Type lu dans le fichier (accents et majuscules ignorés) ; inconnu → objet. */
export function typeActeur(t: unknown): TypeActeur {
  if (typeof t !== 'string' || !t.trim()) return 'personnage';
  const k = t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
  return ALIAS[k] ?? 'objet';
}

const mat = (couleur: THREE.ColorRepresentation, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.55, metalness: 0, ...o });

function piece(g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}
const boite = (l: number, h: number, p: number, r = 0.12) => new RoundedBoxGeometry(l, h, p, 2, Math.min(r, l / 2, h / 2, p / 2));

function traineau(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const corps = mat(c);
  const fonce = mat(c.clone().multiplyScalar(0.62));
  const metal = mat(0xd8c27a, { metalness: 0.7, roughness: 0.3 });
  const creme = mat(0xf1e8d6);
  // Patins : tube qui remonte et s'enroule à l'avant.
  for (const x of [-1.6, 1.6]) {
    const courbe = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.18, 3.6),
      new THREE.Vector3(x, 0.18, 0),
      new THREE.Vector3(x, 0.2, -3.1),
      new THREE.Vector3(x, 0.75, -4.15),
      new THREE.Vector3(x, 1.65, -4.2),
      new THREE.Vector3(x, 1.85, -3.7),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(courbe, 40, 0.17, 8), metal));
    for (const z of [-2.2, 0.2, 2.6]) piece(g, new THREE.CylinderGeometry(0.11, 0.11, 0.9, 8), metal, x, 0.62, z);
  }
  piece(g, boite(3.7, 1.5, 6.2, 0.3), corps, 0, 1.8, 0.3); // caisse
  piece(g, boite(3.9, 0.22, 6.4, 0.1), metal, 0, 2.6, 0.3); // liseré doré
  piece(g, boite(3.7, 1.9, 0.6, 0.25), fonce, 0, 3.0, 3.1); // dossier
  piece(g, boite(3.3, 0.35, 2.2, 0.15), creme, 0, 2.62, 1.7); // banquette
  piece(g, boite(3.7, 1.1, 0.6, 0.25), corps, 0, 2.95, -2.55); // avant
  return g;
}

function voiture(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const corps = mat(c, { roughness: 0.35 });
  const vitre = mat(0x2a3440, { roughness: 0.15, metalness: 0.2 });
  const pneu = mat(0x1c1a18, { roughness: 0.9 });
  const jante = mat(0xcfcfd4, { metalness: 0.6, roughness: 0.3 });
  piece(g, boite(4.4, 1.5, 8.6, 0.45), corps, 0, 1.45, 0);
  piece(g, boite(3.8, 1.25, 4.2, 0.4), vitre, 0, 2.75, 0.5);
  piece(g, boite(3.9, 0.25, 3.8, 0.1), corps, 0, 3.4, 0.6);
  for (const x of [-2.1, 2.1])
    for (const z of [-2.8, 2.9]) {
      const roue = piece(g, new THREE.CylinderGeometry(0.85, 0.85, 0.6, 20), pneu, x, 0.85, z);
      roue.rotation.z = Math.PI / 2;
      const moyeu = piece(g, new THREE.CylinderGeometry(0.4, 0.4, 0.64, 12), jante, x, 0.85, z);
      moyeu.rotation.z = Math.PI / 2;
    }
  const phare = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const feu = new THREE.MeshBasicMaterial({ color: 0xd8333a });
  for (const x of [-1.45, 1.45]) {
    piece(g, boite(0.9, 0.35, 0.1, 0.05), phare, x, 1.7, -4.32);
    piece(g, boite(0.8, 0.3, 0.1, 0.05), feu, x, 1.75, 4.32);
  }
  return g;
}

function bateau(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  // Coque vue de dessus (proue vers -Z), extrudée vers le haut.
  const f = new THREE.Shape();
  f.moveTo(0, 6.5);
  f.quadraticCurveTo(2.6, 3, 2.5, -1);
  f.lineTo(2.2, -4.5);
  f.lineTo(-2.2, -4.5);
  f.lineTo(-2.5, -1);
  f.quadraticCurveTo(-2.6, 3, 0, 6.5);
  const coque = new THREE.ExtrudeGeometry(f, { depth: 2, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2 });
  coque.rotateX(-Math.PI / 2); // (x, y, z) → (x, z, -y) : la proue passe à -Z, l'épaisseur vers le haut
  piece(g, coque, mat(c), 0, 0.2, 0);
  const pont = new THREE.ShapeGeometry(f);
  pont.rotateX(-Math.PI / 2);
  pont.scale(0.92, 1, 0.92);
  piece(g, pont, mat(0xb98a5a, { roughness: 0.8 }), 0, 2.45, 0);
  piece(g, boite(2.6, 1.4, 2.4, 0.2), mat(0xf1e8d6), 0, 3.1, 2.2); // cabine
  piece(g, new THREE.CylinderGeometry(0.14, 0.18, 8, 10), mat(0x6b4a30), 0, 6.4, -0.5); // mât
  const voile = new THREE.Shape();
  voile.moveTo(0, 0);
  voile.lineTo(0, 6.6);
  voile.lineTo(3.8, 0);
  const v = new THREE.ShapeGeometry(voile);
  v.rotateY(-Math.PI / 2); // dans le plan Y-Z, vers l'arrière
  piece(g, v, mat(0xf4efe4, { side: THREE.DoubleSide, roughness: 0.9 }), 0, 3.9, -0.4);
  return g;
}

function avion(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const corps = mat(c, { roughness: 0.4 });
  const clair = mat(0xf1e8d6, { roughness: 0.45 });
  const fuselage = piece(g, new THREE.CapsuleGeometry(1, 8, 6, 16), corps, 0, 1.8, 0);
  fuselage.rotation.x = Math.PI / 2;
  piece(g, boite(12, 0.28, 2.6, 0.12), clair, 0, 1.6, 0.2); // ailes
  piece(g, boite(4.4, 0.22, 1.3, 0.1), clair, 0, 2.2, 4.6); // empennage
  piece(g, boite(0.28, 2.1, 1.7, 0.1), corps, 0, 3.0, 4.6); // dérive
  const cockpit = piece(g, new THREE.SphereGeometry(0.8, 16, 10), mat(0x2a3440, { roughness: 0.15 }), 0, 2.5, -2.4);
  cockpit.scale.set(0.9, 0.7, 1.6);
  const helice = piece(g, boite(3, 0.3, 0.12, 0.06), mat(0x2b2621), 0, 1.8, -5.1);
  helice.rotation.z = 0.4;
  for (const x of [-1.3, 1.3]) piece(g, new THREE.CylinderGeometry(0.35, 0.35, 0.3, 12), mat(0x1c1a18), x, 0.35, -1.5).rotation.z = Math.PI / 2;
  return g;
}

function animal(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const corps = mat(c, { roughness: 0.75 });
  const fonce = mat(c.clone().multiplyScalar(0.6), { roughness: 0.75 });
  const tronc = piece(g, new THREE.CapsuleGeometry(1.05, 2.4, 6, 16), corps, 0, 2.55, 0.2);
  tronc.rotation.x = Math.PI / 2;
  for (const x of [-0.65, 0.65]) for (const z of [-1.3, 1.6]) piece(g, new THREE.CylinderGeometry(0.3, 0.26, 1.9, 10), fonce, x, 0.95, z);
  const cou = piece(g, new THREE.CylinderGeometry(0.5, 0.6, 1.4, 12), corps, 0, 3.35, -1.75);
  cou.rotation.x = -0.6;
  piece(g, boite(1.2, 1.1, 1.5, 0.35), corps, 0, 3.95, -2.45); // tête
  const regard = new THREE.MeshStandardMaterial({ color: 0x23201c, roughness: 0.4 });
  piece(g, boite(1.0, 0.22, 0.12, 0.05), regard, 0, 4.1, -3.2);
  for (const x of [-0.4, 0.4]) piece(g, new THREE.ConeGeometry(0.2, 0.55, 8), fonce, x, 4.7, -2.3);
  const queue = piece(g, new THREE.CylinderGeometry(0.1, 0.16, 1.4, 8), fonce, 0, 2.9, 2.6);
  queue.rotation.x = 0.9;
  return g;
}

function objet(c: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  piece(g, boite(4, 4, 4, 0.4), mat(c), 0, 2, 0);
  piece(g, boite(2.8, 0.4, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: 0x23201c, roughness: 0.4 }), 0, 2.6, -2.02); // repère du devant
  return g;
}

/** Forme simple d'un acteur (pas le mannequin : voir Mannequin). Bas à y = 0, devant vers -Z. */
export function formeActeur(type: Exclude<TypeActeur, 'personnage'>, couleur: THREE.Color): THREE.Group {
  const g =
    type === 'traineau'
      ? traineau(couleur)
      : type === 'voiture'
        ? voiture(couleur)
        : type === 'bateau'
          ? bateau(couleur)
          : type === 'avion'
            ? avion(couleur)
            : type === 'animal'
              ? animal(couleur)
              : objet(couleur);
  ombres(g);
  return g;
}

export function ombres(o: THREE.Object3D): void {
  o.traverse((x) => {
    if ((x as THREE.Mesh).isMesh) {
      x.castShadow = true;
      x.receiveShadow = true;
    }
  });
}

/** Vrai modèle (GLB rendu par Blender) : posé au sol, centré en X / Z. */
export async function modeleActeur(glb: Uint8Array): Promise<THREE.Group> {
  const tampon = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(tampon, '');
  const g = new THREE.Group();
  g.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(gltf.scene);
  if (!b.isEmpty()) {
    const centre = b.getCenter(new THREE.Vector3());
    gltf.scene.position.set(-centre.x, -b.min.y, -centre.z);
  }
  ombres(g);
  return g;
}
