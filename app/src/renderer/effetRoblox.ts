/**
 * Aperçu des effets visuels Roblox écrits en `.model.json` (format Rojo, envoyé tel quel dans Studio par la synchro) :
 * ParticleEmitter, Beam, Trail, PointLight / SpotLight, Fire / Smoke / Sparkles, posés sur des Part ou des Attachment.
 * Simulation façon Roblox (Rate, Lifetime, Speed, SpreadAngle, Acceleration, Drag, séquences de taille / couleur /
 * transparence, LightEmission, Flipbook, EmitCount) dans une scène three.js. Tirages au hasard rejouables (graine fixe),
 * pour que la planche de l'agent et l'aperçu montrent la même chose. Rendu approché, jamais garanti identique.
 */
import * as THREE from 'three';
import {
  TEXTURE_PARTICULE_DEFAUT,
  booleenRoblox as booleen,
  chaineRoblox as chaine,
  chargerSourceImage,
  cleImage,
  couleurRoblox as couleur,
  estObjet,
  evaluer,
  expliciteRoblox,
  nombreRoblox as nombre,
  seqCouleurs,
  seqNombres,
  valeurRoblox as valeur,
  vec2Roblox as vec2,
} from './ecranRoblox';

/** Texture utilisée par Roblox quand l'objet n'en précise pas (anciens effets : leur propre texture). */
function textureParDefaut(o: ObjetEffet): string | undefined {
  if (o.classe === 'ParticleEmitter') return TEXTURE_PARTICULE_DEFAUT;
  if (o.classe === 'Fire') return 'rbxasset://textures/particles/fire_main.dds';
  if (o.classe === 'Smoke') return 'rbxasset://textures/particles/smoke_main.dds';
  if (o.classe === 'Sparkles') return 'rbxasset://textures/particles/sparkles_main.dds';
}
/** Clé de la texture d'un objet (celle du fichier, sinon celle de Roblox par défaut). */
const cleTexture = (o: ObjetEffet) => {
  const src = chaine(o.p.Texture, '');
  return src ? cleImage(src) : textureParDefaut(o);
};

export const CLASSES_EFFET = ['ParticleEmitter', 'Beam', 'Trail', 'PointLight', 'SpotLight', 'SurfaceLight', 'Fire', 'Smoke', 'Sparkles'];

export interface ObjetEffet {
  id: string;
  classe: string;
  nom: string;
  p: Record<string, unknown>;
  at: Record<string, unknown>;
  /** `id` Rojo (cible des propriétés Ref : Attachment0 / Attachment1). */
  ref?: string;
  enfants: ObjetEffet[];
  parent?: ObjetEffet;
}

/** Un `.model.json` qui contient au moins un effet (et pas une interface). */
export function estEffetJson(texte: string): boolean {
  return new RegExp(`"(ClassName|className)"\\s*:\\s*"(${CLASSES_EFFET.join('|')})"`).test(texte);
}

export function lireEffet(texte: string, nomFichier: string): { racine: ObjetEffet } | { erreur: string } {
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch (e) {
    return { erreur: `JSON invalide : ${(e as Error).message}` };
  }
  if (!estObjet(brut)) return { erreur: 'Le fichier doit contenir un objet { "ClassName": "Part", … }.' };
  const convertir = (o: Record<string, unknown>, nom: string, id: string, parent: ObjetEffet | undefined, prof: number): ObjetEffet => {
    const n: ObjetEffet = { id, classe: String(o.className ?? o.ClassName ?? 'Folder'), nom, p: {}, at: {}, enfants: [], parent };
    const props = o.properties ?? o.Properties;
    if (estObjet(props)) n.p = props;
    const at = o.attributes ?? o.Attributes;
    if (estObjet(at)) n.at = at;
    const ref = o.id ?? o.$id;
    if (typeof ref === 'string') n.ref = ref;
    const enfants = o.children ?? o.Children;
    if (Array.isArray(enfants) && prof < 64)
      enfants.forEach((e, i) => {
        if (estObjet(e)) n.enfants.push(convertir(e, String(e.name ?? e.Name ?? e.className ?? e.ClassName ?? 'Instance'), `${id}/${i}`, n, prof + 1));
      });
    return n;
  };
  const nom = nomFichier.replace(/^.*[\\/]/, '').replace(/\.model\.json$/i, '');
  return { racine: convertir(brut, String(brut.name ?? brut.Name ?? nom), '0', undefined, 0) };
}

const parcourir = (n: ObjetEffet, f: (o: ObjetEffet) => void) => {
  f(n);
  n.enfants.forEach((e) => parcourir(e, f));
};

/** Les images utilisées (Texture des émetteurs, rayons, traînées, ou texture par défaut de Roblox). */
export function texturesDe(racine: ObjetEffet): string[] {
  const ids = new Set<string>();
  parcourir(racine, (o) => {
    if (!CLASSES_EFFET.includes(o.classe)) return;
    const id = cleTexture(o);
    if (id) ids.add(id);
  });
  return [...ids];
}

// ---------- Valeurs ----------

function vec3(v: unknown, d: [number, number, number]): [number, number, number] {
  const x = valeur(v);
  return Array.isArray(x) && x.length >= 3 ? [Number(x[0]) || 0, Number(x[1]) || 0, Number(x[2]) || 0] : d;
}
function plage(v: unknown, d: [number, number]): [number, number] {
  const x = valeur(v);
  if (typeof x === 'number') return [x, x];
  if (Array.isArray(x) && x.length) return [Number(x[0]) || 0, Number(x[1] ?? x[0]) || 0];
  return d;
}
function enumNom(v: unknown, noms: string[], d: string): string {
  const x = valeur(v);
  if (typeof x === 'string') return x.replace(/^Enum\.\w+\./, '');
  if (typeof x === 'number') return noms[x] ?? d;
  return d;
}

/** Grille d'une planche (flipbook) : Grid2x2 / 4x4 / 8x8, ou Custom avec FlipbookSizeX / Y (1 à 64). */
function grilleFlipbook(p: Record<string, unknown>): [number, number] {
  const disposition = enumNom(p.FlipbookLayout, ['None', 'Grid2x2', 'Grid4x4', 'Grid8x8', 'Custom'], 'None');
  if (disposition === 'Custom') {
    const cote = (v: unknown) => Math.min(64, Math.max(1, Math.round(nombre(v, 1))));
    return [cote(p.FlipbookSizeX), cote(p.FlipbookSizeY)];
  }
  const g = ({ Grid2x2: 2, Grid4x4: 4, Grid8x8: 8 } as Record<string, number>)[disposition] ?? 1;
  return [g, g];
}

/** CFrame local d'une Part / d'un Attachment (CFrame, sinon Position + Orientation en degrés, ordre Y-X-Z de Roblox). */
function cframe(o: ObjetEffet): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const e = expliciteRoblox(o.p.CFrame);
  const cf = e ? e[1] : o.p.CFrame;
  if (Array.isArray(cf) && cf.length === 12) {
    const c = cf.map(Number);
    m.set(c[3], c[4], c[5], c[0], c[6], c[7], c[8], c[1], c[9], c[10], c[11], c[2], 0, 0, 0, 1);
    return m;
  }
  if (estObjet(cf) && Array.isArray(cf.position)) {
    const p = (cf.position as number[]).map(Number);
    const r = (
      Array.isArray(cf.orientation)
        ? cf.orientation
        : [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ]
    ) as number[][];
    m.set(r[0][0], r[0][1], r[0][2], p[0], r[1][0], r[1][1], r[1][2], p[1], r[2][0], r[2][1], r[2][2], p[2], 0, 0, 0, 1);
    return m;
  }
  const [x, y, z] = vec3(o.p.Position, [0, 0, 0]);
  const [rx, ry, rz] = vec3(o.p.Orientation, [0, 0, 0]);
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(THREE.MathUtils.degToRad(rx), THREE.MathUtils.degToRad(ry), THREE.MathUtils.degToRad(rz), 'YXZ'),
  );
  return m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

// ---------- Hasard rejouable ----------

function graine(n: number) {
  let a = n >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Textures ----------

/** Texture par défaut des particules : point doux (celle de Roblox est une étincelle). */
function texturePoint(): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const x = cv.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Texture par défaut des rayons et traînées : blanc uni (sans Texture, Roblox les dessine pleins). */
function textureBande(): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4;
  const x = cv.getContext('2d')!;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 4, 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

const VERTEX = /* glsl */ `
attribute vec4 aCouleur;
attribute vec4 aUv;
varying vec4 vCouleur;
varying vec2 vUv;
void main() {
  vCouleur = aCouleur;
  vUv = aUv.xy + uv * aUv.zw;
  #ifdef USE_INSTANCING
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  #endif
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D carte;
uniform float lumiere;
uniform vec2 defile;
varying vec4 vCouleur;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(carte, vUv + defile);
  float a = t.a * vCouleur.a;
  gl_FragColor = vec4(t.rgb * vCouleur.rgb * a, a * (1.0 - lumiere));
}`;

/** Matière des particules / rayons : LightEmission 0 = mélange normal, 1 = additif (comme Roblox). */
function matiere(carte: THREE.Texture, lumiere: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { carte: { value: carte }, lumiere: { value: Math.min(1, Math.max(0, lumiere)) }, defile: { value: new THREE.Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// ---------- Émetteurs ----------

type Seq<T> = { t: number; v: T }[];
type RVB = [number, number, number];
const melangeN = (a: number, b: number, f: number) => a + (b - a) * f;
const melangeC = (a: RVB, b: RVB, f: number): RVB => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
interface SeqEnv {
  s: Seq<number>;
  e: Seq<number>;
}
function seqEnveloppe(v: unknown, d: number): SeqEnv {
  const s = seqNombres(v) ?? [
    { t: 0, v: d },
    { t: 1, v: d },
  ];
  // Enveloppes (hasard autour de la valeur) : lues à part.
  const x = valeur(v);
  const liste = estObjet(x) ? (x.keypoints ?? x.Keypoints) : x;
  const e: Seq<number> = Array.isArray(liste)
    ? liste.filter(estObjet).map((k) => ({ t: Number(k.time ?? 0) || 0, v: Number(k.envelope ?? k.Envelope ?? 0) || 0 }))
    : [];
  return {
    s,
    e: e.length
      ? e.sort((a, b) => a.t - b.t)
      : [
          { t: 0, v: 0 },
          { t: 1, v: 0 },
        ],
  };
}

interface Particule {
  pos: THREE.Vector3;
  vit: THREE.Vector3;
  age: number;
  vie: number;
  rt: number; // hasard taille
  rtr: number; // hasard transparence
  rot: number;
  vrot: number;
  image0: number;
  ips: number;
}

const DIRECTIONS: Record<string, [number, number, number]> = {
  Top: [0, 1, 0],
  Bottom: [0, -1, 0],
  Front: [0, 0, -1],
  Back: [0, 0, 1],
  Right: [1, 0, 0],
  Left: [-1, 0, 0],
};
const MAX_PARTICULES = 4000;

interface Reglages {
  rate: number;
  vie: [number, number];
  vitesse: [number, number];
  spread: [number, number];
  acc: THREE.Vector3;
  drag: number;
  taille: SeqEnv;
  transp: SeqEnv;
  couleur: Seq<RVB>;
  lumiere: number;
  eclat: number;
  rot: [number, number];
  vrot: [number, number];
  direction: THREE.Vector3;
  forme: string;
  style: string;
  sens: string;
  orientation: string;
  ecrase?: Seq<number>;
  /** Colonnes × rangées de la planche (flipbook) ; [1, 1] = pas de planche. */
  grille: [number, number];
  modeImages: string;
  ips: [number, number];
  departHasard: boolean;
  fige: boolean;
  echelleTemps: number;
  actif: boolean;
  emission: number;
  delai: number;
}

/** Réglages d'un ParticleEmitter, ou d'un Fire / Smoke / Sparkles (anciens effets) traduits en émetteur. */
function reglagesDe(o: ObjetEffet): Reglages {
  const p = o.p;
  const base: Reglages = {
    rate: nombre(p.Rate, 20),
    vie: plage(p.Lifetime, [5, 10]),
    vitesse: plage(p.Speed, [5, 5]),
    spread: vec2(p.SpreadAngle, [0, 0]),
    acc: new THREE.Vector3(...vec3(p.Acceleration, [0, 0, 0])),
    drag: nombre(p.Drag, 0),
    taille: seqEnveloppe(p.Size, 1),
    transp: seqEnveloppe(p.Transparency, 0),
    couleur: seqCouleurs(p.Color) ?? [
      { t: 0, v: [1, 1, 1] },
      { t: 1, v: [1, 1, 1] },
    ],
    lumiere: nombre(p.LightEmission, 0),
    eclat: nombre(p.Brightness, 1),
    rot: plage(p.Rotation, [0, 0]),
    vrot: plage(p.RotSpeed, [0, 0]),
    direction: new THREE.Vector3(...(DIRECTIONS[enumNom(p.EmissionDirection, ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'], 'Top')] ?? DIRECTIONS.Top)),
    forme: enumNom(p.Shape, ['Box', 'Sphere', 'Cylinder', 'Disc'], 'Box'),
    style: enumNom(p.ShapeStyle, ['Volume', 'Surface'], 'Volume'),
    sens: enumNom(p.ShapeInOut, ['Outward', 'Inward', 'InAndOut'], 'Outward'),
    orientation: enumNom(p.Orientation, ['FacingCamera', 'FacingCameraWorldUp', 'VelocityParallel', 'VelocityPerpendicular'], 'FacingCamera'),
    ecrase: seqNombres(p.Squash),
    grille: grilleFlipbook(p),
    modeImages: enumNom(p.FlipbookMode, ['Loop', 'OneShot', 'PingPong', 'Random'], 'Loop'),
    ips: plage(p.FlipbookFramerate, [1, 1]),
    departHasard: booleen(p.FlipbookStartRandom, false),
    fige: booleen(p.LockedToPart, false),
    echelleTemps: nombre(p.TimeScale, 1),
    actif: booleen(p.Enabled, true),
    emission: Math.max(0, Math.round(nombre(o.at.EmitCount ?? o.at.Emit ?? o.at.EmitAmount, 0))),
    delai: Math.max(0, nombre(o.at.EmitDelay, 0)),
  };
  if (o.classe === 'Fire') {
    const t = nombre(p.Size, 5);
    const c1 = couleur(p.Color, [236 / 255, 139 / 255, 70 / 255]);
    const c2 = couleur(p.SecondaryColor, [139 / 255, 80 / 255, 55 / 255]);
    Object.assign(base, {
      rate: 65,
      vie: [0.7, 1.2],
      vitesse: [1, 3],
      spread: [20, 20],
      acc: new THREE.Vector3(0, nombre(p.Heat, 9), 0),
      taille: {
        s: [
          { t: 0, v: t * 0.5 },
          { t: 1, v: t * 0.1 },
        ],
        e: [
          { t: 0, v: t * 0.1 },
          { t: 1, v: 0 },
        ],
      },
      transp: {
        s: [
          { t: 0, v: 0.2 },
          { t: 1, v: 1 },
        ],
        e: [
          { t: 0, v: 0 },
          { t: 1, v: 0 },
        ],
      },
      couleur: [
        { t: 0, v: c1 },
        { t: 1, v: c2 },
      ],
      lumiere: 0.8,
      actif: booleen(p.Enabled, true),
    });
  } else if (o.classe === 'Smoke') {
    const c = couleur(p.Color, [1, 1, 1]);
    const t = nombre(p.Size, 1);
    Object.assign(base, {
      rate: 20,
      vie: [4, 6],
      vitesse: [nombre(p.RiseVelocity, 1), nombre(p.RiseVelocity, 1)],
      spread: [25, 25],
      taille: {
        s: [
          { t: 0, v: t },
          { t: 1, v: t * 3 },
        ],
        e: [
          { t: 0, v: 0 },
          { t: 1, v: 0 },
        ],
      },
      transp: {
        s: [
          { t: 0, v: 1 - nombre(p.Opacity, 0.5) },
          { t: 1, v: 1 },
        ],
        e: [
          { t: 0, v: 0 },
          { t: 1, v: 0 },
        ],
      },
      couleur: [
        { t: 0, v: c },
        { t: 1, v: c },
      ],
      lumiere: 0,
    });
  } else if (o.classe === 'Sparkles') {
    const c = couleur(p.SparkleColor, [144 / 255, 25 / 255, 1]);
    Object.assign(base, {
      rate: 15,
      vie: [1, 1.5],
      vitesse: [2, 4],
      spread: [180, 180],
      taille: {
        s: [
          { t: 0, v: 0.3 },
          { t: 1, v: 0 },
        ],
        e: [
          { t: 0, v: 0 },
          { t: 1, v: 0 },
        ],
      },
      couleur: [
        { t: 0, v: c },
        { t: 1, v: c },
      ],
      lumiere: 1,
    });
  }
  return base;
}

/** Repère monde d'un objet : produit des CFrame des Part / Attachment au-dessus de lui. */
function repere(o: ObjetEffet | undefined, racine: THREE.Matrix4): THREE.Matrix4 {
  const chaine: ObjetEffet[] = [];
  for (let x = o; x; x = x.parent) if (x.classe.endsWith('Part') || x.classe === 'Attachment' || x.classe === 'Bone') chaine.unshift(x);
  const m = racine.clone();
  for (const x of chaine) m.multiply(cframe(x));
  return m;
}
const estPiece = (o?: ObjetEffet) =>
  !!o && (o.classe === 'Part' || o.classe === 'MeshPart' || o.classe === 'WedgePart' || o.classe === 'SpawnLocation' || o.classe === 'TrussPart');

class Emetteur {
  particules: Particule[] = [];
  mesh: THREE.InstancedMesh;
  private cumul = 0;
  private couleurs: THREE.InstancedBufferAttribute;
  private uvs: THREE.InstancedBufferAttribute;
  visible = true;
  maxVivantes = 0;
  declenchements: number[] = [];

  constructor(
    readonly o: ObjetEffet,
    readonly r: Reglages,
    private repereMonde: () => THREE.Matrix4,
    carte: THREE.Texture,
    private hasard: () => number,
  ) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.couleurs = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICULES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.uvs = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICULES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCouleur', this.couleurs);
    geo.setAttribute('aUv', this.uvs);
    this.mesh = new THREE.InstancedMesh(geo, matiere(carte, r.lumiere), MAX_PARTICULES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Zone d'émission : la Part parente (taille), sinon un point. */
  private naitre(): void {
    if (this.particules.length >= MAX_PARTICULES) return;
    const r = this.r;
    const h = this.hasard;
    const m = this.repereMonde();
    const piece = estPiece(this.o.parent) ? this.o.parent! : undefined;
    const t = piece ? vec3(piece.p.Size, [4, 1, 2]) : [0, 0, 0];
    const local = new THREE.Vector3();
    let normale: THREE.Vector3 | null = null;
    if (piece) {
      if (r.forme === 'Box') {
        if (r.style === 'Surface') {
          const d = r.direction;
          local.set((h() - 0.5) * t[0], (h() - 0.5) * t[1], (h() - 0.5) * t[2]);
          if (d.x) local.x = (d.x * t[0]) / 2;
          if (d.y) local.y = (d.y * t[1]) / 2;
          if (d.z) local.z = (d.z * t[2]) / 2;
        } else local.set((h() - 0.5) * t[0], (h() - 0.5) * t[1], (h() - 0.5) * t[2]);
      } else {
        // Sphère / cylindre / disque : direction au hasard, vitesse vers l'extérieur.
        const u = h() * Math.PI * 2;
        const v = r.forme === 'Sphere' ? Math.acos(2 * h() - 1) : Math.PI / 2;
        const dir = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
        const k = r.style === 'Surface' ? 1 : Math.cbrt(h());
        local.set((dir.x * t[0] * k) / 2, r.forme === 'Cylinder' ? (h() - 0.5) * t[1] : (dir.y * t[1] * k) / 2, (dir.z * t[2] * k) / 2);
        normale = dir;
      }
    }
    const pos = local.applyMatrix4(m);
    // Direction : face choisie (ou vers l'extérieur), écartée au hasard de SpreadAngle.
    const rot = new THREE.Matrix4().extractRotation(m);
    let dir = (normale ?? r.direction.clone()).clone();
    if (normale && r.sens === 'Inward') dir.negate();
    if (normale && r.sens === 'InAndOut' && h() < 0.5) dir.negate();
    const ax = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(dir, ax).normalize();
    const w = new THREE.Vector3().crossVectors(dir, u).normalize();
    const a1 = THREE.MathUtils.degToRad((h() * 2 - 1) * r.spread[0]);
    const a2 = THREE.MathUtils.degToRad((h() * 2 - 1) * r.spread[1]);
    dir.applyAxisAngle(u, a1).applyAxisAngle(w, a2);
    dir = dir.applyMatrix4(rot).normalize();
    const vitesse = r.vitesse[0] + h() * (r.vitesse[1] - r.vitesse[0]);
    const nb = r.grille[0] * r.grille[1];
    this.particules.push({
      pos,
      vit: dir.multiplyScalar(vitesse),
      age: 0,
      vie: Math.max(0.01, r.vie[0] + h() * (r.vie[1] - r.vie[0])),
      rt: h() * 2 - 1,
      rtr: h() * 2 - 1,
      rot: r.rot[0] + h() * (r.rot[1] - r.rot[0]),
      vrot: r.vrot[0] + h() * (r.vrot[1] - r.vrot[0]),
      image0: r.departHasard || r.modeImages === 'Random' ? Math.floor(h() * nb) : 0,
      ips: r.ips[0] + h() * (r.ips[1] - r.ips[0]),
    });
  }

  emettre(n: number): void {
    for (let i = 0; i < n; i++) this.naitre();
  }

  avancer(dt: number, temps: number): void {
    const r = this.r;
    const d = dt * r.echelleTemps;
    if (r.actif && r.rate > 0) {
      this.cumul += r.rate * d;
      while (this.cumul >= 1) {
        this.naitre();
        this.cumul -= 1;
      }
    }
    // Déclenchements en attente (EmitCount) : partent dès que leur instant est atteint.
    if (this.declenchements.some((t) => t <= temps + 1e-9)) {
      for (const t of this.declenchements) if (t <= temps + 1e-9) this.emettre(r.emission);
      this.declenchements = this.declenchements.filter((t) => t > temps + 1e-9);
    }
    const freinage = r.drag ? 2 ** (-r.drag * d) : 1;
    let j = 0;
    for (const p of this.particules) {
      p.age += d;
      if (p.age >= p.vie) continue;
      p.vit.addScaledVector(r.acc, d).multiplyScalar(freinage);
      p.pos.addScaledVector(p.vit, d);
      p.rot += p.vrot * d;
      this.particules[j++] = p;
    }
    this.particules.length = j;
    this.maxVivantes = Math.max(this.maxVivantes, j);
  }

  /** Taille actuelle (studs) d'une particule. */
  taille(p: Particule): number {
    const f = p.age / p.vie;
    return Math.max(0, evaluer(this.r.taille.s, f, melangeN) + evaluer(this.r.taille.e, f, melangeN) * p.rt);
  }

  dessiner(camera: THREE.Camera): void {
    const r = this.r;
    const n = this.visible ? this.particules.length : 0;
    const qCam = camera.quaternion;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qz = new THREE.Quaternion();
    const echelle = new THREE.Vector3();
    const z = new THREE.Vector3(0, 0, 1);
    const versCam = new THREE.Vector3();
    const [gx, gy] = r.grille;
    const nb = gx * gy;
    for (let i = 0; i < n; i++) {
      const p = this.particules[i];
      const f = p.age / p.vie;
      const s = this.taille(p);
      const sq = r.ecrase ? evaluer(r.ecrase, f, melangeN) : 0;
      echelle.set(s / Math.max(0.1, 1 + sq), s * (1 + sq), 1);
      if (r.orientation === 'VelocityParallel' || r.orientation === 'VelocityPerpendicular') {
        const v = p.vit.lengthSq() > 1e-6 ? p.vit.clone().normalize() : new THREE.Vector3(0, 1, 0);
        if (r.orientation === 'VelocityPerpendicular') q.setFromUnitVectors(z, v);
        else {
          versCam.copy(camera.position).sub(p.pos).normalize();
          const x = new THREE.Vector3().crossVectors(v, versCam).normalize();
          const zz = new THREE.Vector3().crossVectors(x, v).normalize();
          q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, v, zz));
        }
      } else if (r.orientation === 'FacingCameraWorldUp') {
        const e = new THREE.Euler().setFromQuaternion(qCam, 'YXZ');
        q.setFromEuler(new THREE.Euler(0, e.y, 0));
      } else q.copy(qCam);
      qz.setFromAxisAngle(z, THREE.MathUtils.degToRad(-p.rot));
      q.multiply(qz);
      m.compose(p.pos, q, echelle);
      this.mesh.setMatrixAt(i, m);
      const c = evaluer(r.couleur, f, melangeC);
      const tr = Math.min(1, Math.max(0, evaluer(r.transp.s, f, melangeN) + evaluer(r.transp.e, f, melangeN) * p.rtr));
      const e = Math.min(r.eclat, 4);
      this.couleurs.setXYZW(i, c[0] * e, c[1] * e, c[2] * e, 1 - tr);
      // Flipbook : image actuelle dans la grille.
      let image = 0;
      if (nb > 1) {
        const k = Math.floor(p.age * p.ips);
        if (r.modeImages === 'OneShot') image = Math.min(nb - 1, Math.floor(f * nb));
        else if (r.modeImages === 'PingPong') {
          const c2 = (p.image0 + k) % (2 * nb - 2 || 1);
          image = c2 < nb ? c2 : 2 * nb - 2 - c2;
        } else if (r.modeImages === 'Random') image = p.image0;
        else image = (p.image0 + k) % nb;
      }
      // Ordre de Roblox : de gauche à droite, puis de haut en bas.
      this.uvs.setXYZW(i, (image % gx) / gx, 1 - (Math.floor(image / gx) + 1) / gy, 1 / gx, 1 / gy);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.couleurs.needsUpdate = true;
    this.uvs.needsUpdate = true;
  }

  vider(): void {
    this.particules = [];
    this.cumul = 0;
  }
}

// ---------- Rayons (Beam) et traînées (Trail) ----------

/** Ruban face à la caméra entre une suite de points (géométrie refaite à chaque image). */
class Ruban {
  mesh: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  constructor(carte: THREE.Texture, lumiere: number) {
    this.mesh = new THREE.Mesh(this.geo, matiere(carte, lumiere));
    this.mesh.frustumCulled = false;
  }
  /** points : centre, largeur, couleur (rgb + alpha), u (texture). */
  poser(points: { p: THREE.Vector3; l: number; c: [number, number, number, number]; u: number; cote?: THREE.Vector3 }[], camera: THREE.Camera): void {
    const n = points.length;
    const pos = new Float32Array(n * 6);
    const col = new Float32Array(n * 8);
    const uv = new Float32Array(n * 4);
    const uvo = new Float32Array(n * 8);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = points[Math.max(0, i - 1)].p;
      const b = points[Math.min(n - 1, i + 1)].p;
      const t = b.clone().sub(a).normalize();
      const vc = camera.position.clone().sub(points[i].p).normalize();
      const cote = points[i].cote ?? new THREE.Vector3().crossVectors(t, vc).normalize();
      const h = points[i].l / 2;
      const p1 = points[i].p.clone().addScaledVector(cote, h);
      const p2 = points[i].p.clone().addScaledVector(cote, -h);
      pos.set([p1.x, p1.y, p1.z, p2.x, p2.y, p2.z], i * 6);
      col.set([...points[i].c, ...points[i].c], i * 8);
      uv.set([points[i].u, 1, points[i].u, 0], i * 4);
      uvo.set([0, 0, 1, 1, 0, 0, 1, 1], i * 8);
      if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('aCouleur', new THREE.BufferAttribute(col, 4));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setAttribute('aUv', new THREE.BufferAttribute(uvo, 4));
    this.geo.setIndex(idx);
  }
  vider(): void {
    this.geo.setIndex([]);
  }
}

/** Les deux attachements d'un Beam / Trail : propriétés Ref (attributs Rojo_Target_Attachment0/1 → id), sinon les deux premiers trouvés. */
function attachements(o: ObjetEffet, racine: ObjetEffet): [ObjetEffet | undefined, ObjetEffet | undefined] {
  const tous: ObjetEffet[] = [];
  parcourir(racine, (x) => x.classe === 'Attachment' && tous.push(x));
  const cible = (k: string) => {
    const id = o.at[`Rojo_Target_${k}`];
    return typeof id === 'string' ? tous.find((a) => a.ref === id) : undefined;
  };
  const freres = o.parent ? o.parent.enfants.filter((x) => x.classe === 'Attachment') : [];
  const parNom = (re: RegExp) => tous.find((a) => re.test(a.nom));
  return [cible('Attachment0') ?? parNom(/(^|[^0-9])0$/) ?? freres[0] ?? tous[0], cible('Attachment1') ?? parNom(/(^|[^0-9])1$/) ?? freres[1] ?? tous[1]];
}

// ---------- La scène de l'effet ----------

export interface StatsEffet {
  emetteurs: { nom: string; classe: string; max: number; actif: boolean; emission: number }[];
  rayons: number;
  trainees: number;
  lumieres: number;
  avertissements: string[];
}

export class SceneEffet {
  readonly groupe = new THREE.Group();
  temps = 0;
  /** Les pièces (Part) bougent en rond pour montrer les traînées. */
  mouvement = false;
  emetteurs: Emetteur[] = [];
  private rayons: { o: ObjetEffet; ruban: Ruban; a0?: ObjetEffet; a1?: ObjetEffet }[] = [];
  private trainees: { o: ObjetEffet; ruban: Ruban; a0?: ObjetEffet; a1?: ObjetEffet; histo: { a: THREE.Vector3; b: THREE.Vector3; t: number }[] }[] = [];
  private lumieres: { o: ObjetEffet; l: THREE.Light; halo: THREE.Sprite }[] = [];
  private pieces: { o: ObjetEffet; mesh: THREE.Object3D }[] = [];
  private textures: THREE.Texture[] = [];
  private hasard: () => number;
  private origine = new THREE.Matrix4();
  readonly cycle: number;
  avertissements: string[] = [];

  constructor(
    readonly racine: ObjetEffet,
    images: Map<string, THREE.Texture | null>,
    graineHasard = 7,
  ) {
    this.hasard = graine(graineHasard);
    const point = texturePoint();
    const bande = textureBande();
    this.textures.push(point, bande);
    const textureDe = (o: ObjetEffet, defaut: THREE.Texture) => {
      const src = chaine(o.p.Texture, '');
      const cle = cleTexture(o);
      const t = cle ? images.get(cle) : undefined;
      if (t) return t;
      if (src)
        this.avertissements.push(
          /^rbxasset:\/\//i.test(src)
            ? `Texture de « ${o.nom} » introuvable dans Roblox Studio (${src}) : vérifie le nom, ou Studio n'est pas installé.`
            : `Texture de « ${o.nom} » introuvable (${src}) : point doux à la place.`,
        );
      return defaut;
    };
    // L'effet est posé à 3 studs au-dessus du sol si sa racine n'a pas de position (attachement, dossier…).
    if (!estPiece(racine)) this.origine.makeTranslation(0, 3, 0);
    else {
      const [x, , z] = vec3(racine.p.Position, [0, 0, 0]);
      this.origine.makeTranslation(-x, 0, -z);
    }

    let dureeMax = 0;
    parcourir(racine, (o) => {
      if (estPiece(o)) {
        const t = vec3(o.p.Size, [4, 1, 2]);
        const forme = enumNom(o.p.Shape, ['Ball', 'Block', 'Cylinder', 'Wedge', 'CornerWedge'], 'Block');
        const geo =
          forme === 'Ball'
            ? new THREE.SphereGeometry(Math.min(...t) / 2, 24, 16)
            : forme === 'Cylinder'
              ? new THREE.CylinderGeometry(Math.min(t[1], t[2]) / 2, Math.min(t[1], t[2]) / 2, t[0], 24).rotateZ(Math.PI / 2)
              : new THREE.BoxGeometry(...t);
        const tr = nombre(o.p.Transparency, 0);
        const c = couleur(o.p.Color, [163 / 255, 162 / 255, 165 / 255]);
        const neon = enumNom(o.p.Material, [], 'Plastic') === 'Neon';
        let mesh: THREE.Object3D;
        if (tr >= 0.99) {
          // Pièce invisible (porte-effet) : contour discret pour la situer.
          mesh = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x958c80, transparent: true, opacity: 0.25 }));
        } else {
          const mat = neon
            ? new THREE.MeshBasicMaterial({ color: new THREE.Color(...c).multiplyScalar(1.6), transparent: tr > 0, opacity: 1 - tr })
            : new THREE.MeshStandardMaterial({ color: new THREE.Color(...c), roughness: 0.6, transparent: tr > 0, opacity: 1 - tr });
          mesh = new THREE.Mesh(geo, mat);
        }
        mesh.matrixAutoUpdate = false;
        this.groupe.add(mesh);
        this.pieces.push({ o, mesh });
      } else if (o.classe === 'ParticleEmitter' || o.classe === 'Fire' || o.classe === 'Smoke' || o.classe === 'Sparkles') {
        const r = reglagesDe(o);
        const e = new Emetteur(
          o,
          r,
          () => this.repere(o.parent),
          textureDe(o, point),
          () => this.hasard(),
        );
        if (r.emission > 0) e.declenchements.push(r.delai);
        if (!r.actif && r.emission === 0)
          this.avertissements.push(
            `« ${o.nom} » : Enabled = false et pas d'attribut EmitCount → rien ne sort dans l'aperçu (en jeu, il faut :Emit(n) dans le code).`,
          );
        if (r.rate > 400) this.avertissements.push(`« ${o.nom} » : Rate ${r.rate} par seconde, c'est beaucoup (performances sur téléphone).`);
        dureeMax = Math.max(dureeMax, r.delai + r.vie[1]);
        this.emetteurs.push(e);
        this.groupe.add(e.mesh);
      } else if (o.classe === 'Beam') {
        const [a0, a1] = attachements(o, racine);
        if (!a0 || !a1) this.avertissements.push(`Beam « ${o.nom} » : il lui faut deux Attachment (Attachment0 / Attachment1).`);
        const ruban = new Ruban(textureDe(o, bande), nombre(o.p.LightEmission, 0));
        this.rayons.push({ o, ruban, a0, a1 });
        this.groupe.add(ruban.mesh);
      } else if (o.classe === 'Trail') {
        const [a0, a1] = attachements(o, racine);
        if (!a0 || !a1) this.avertissements.push(`Trail « ${o.nom} » : il lui faut deux Attachment (Attachment0 / Attachment1).`);
        const ruban = new Ruban(textureDe(o, bande), nombre(o.p.LightEmission, 0));
        this.trainees.push({ o, ruban, a0, a1, histo: [] });
        this.groupe.add(ruban.mesh);
        this.mouvement = true;
      } else if (o.classe === 'PointLight' || o.classe === 'SpotLight' || o.classe === 'SurfaceLight') {
        const c = new THREE.Color(...couleur(o.p.Color, [1, 1, 1]));
        const portee = nombre(o.p.Range, o.classe === 'PointLight' ? 8 : 16);
        const eclat = nombre(o.p.Brightness, 1);
        const l =
          o.classe === 'PointLight'
            ? new THREE.PointLight(c, eclat * 6, portee, 1.2)
            : new THREE.SpotLight(c, eclat * 6, portee, THREE.MathUtils.degToRad(nombre(o.p.Angle, 90) / 2), 0.4, 1.2);
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: point,
            color: c,
            transparent: true,
            opacity: Math.min(0.6, 0.15 * eclat),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        halo.scale.setScalar(Math.min(portee, 10) * 0.5);
        this.groupe.add(l, halo);
        if (l instanceof THREE.SpotLight) this.groupe.add(l.target);
        this.lumieres.push({ o, l, halo });
      }
    });
    this.cycle = Math.max(1.5, Math.min(12, dureeMax + 0.4));
    this.placer();
  }

  /** Pose l'effet ailleurs (cinématique) : `m` remplace le placement automatique. */
  setOrigine(m: THREE.Matrix4): void {
    this.origine.copy(m);
    // Une Part racine garde sa position dans le fichier : on l'annule pour que `m` place la racine elle-même.
    if (estPiece(this.racine))
      this.origine.multiply(new THREE.Matrix4().makeTranslation(...(vec3(this.racine.p.Position, [0, 0, 0]).map((x) => -x) as [number, number, number])));
    this.placer();
  }

  /** Repère monde d'un objet (avec le mouvement de démonstration). */
  repere(o: ObjetEffet | undefined): THREE.Matrix4 {
    const m = this.origine.clone();
    if (this.mouvement) {
      // Balayage en arc de cercle, comme un coup d'épée.
      const a = Math.sin(this.temps * 2.6) * 1.3;
      m.multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -2.5));
    }
    return repere(o, m);
  }

  private placer(): void {
    for (const p of this.pieces) p.mesh.matrix.copy(this.repere(p.o));
    for (const l of this.lumieres) {
      const m = this.repere(l.o.parent);
      const pos = new THREE.Vector3().setFromMatrixPosition(m);
      l.l.position.copy(pos);
      l.halo.position.copy(pos);
      if (l.l instanceof THREE.SpotLight) {
        const face = DIRECTIONS[enumNom(l.o.p.Face, ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'], 'Front')] ?? DIRECTIONS.Front;
        l.l.target.position.copy(new THREE.Vector3(...face).applyMatrix4(m));
      }
    }
  }

  /** Repart de zéro (déclenchements compris). */
  reinitialiser(): void {
    this.temps = 0;
    this.hasard = graine(7);
    for (const e of this.emetteurs) {
      e.vider();
      e.maxVivantes = 0;
      e.declenchements = e.r.emission > 0 ? [e.r.delai] : [];
    }
    for (const t of this.trainees) t.histo = [];
  }

  /** Relance les émissions EmitCount maintenant (bouton « Déclencher »). */
  declencher(): void {
    for (const e of this.emetteurs) if (e.r.emission > 0) e.declenchements.push(this.temps + e.r.delai);
  }

  avancer(dt: number): void {
    // Pas fixes : même résultat quel que soit le nombre d'images par seconde.
    const pas = 1 / 60;
    let reste = dt;
    while (reste > 1e-6) {
      const d = Math.min(pas, reste);
      this.temps += d;
      for (const e of this.emetteurs) e.avancer(d, this.temps);
      for (const t of this.trainees) {
        if (!t.a0 || !t.a1) continue;
        const a = new THREE.Vector3().setFromMatrixPosition(this.repere(t.a0));
        const b = new THREE.Vector3().setFromMatrixPosition(this.repere(t.a1));
        t.histo.push({ a, b, t: this.temps });
        const vie = nombre(t.o.p.Lifetime, 2);
        while (t.histo.length && this.temps - t.histo[0].t > vie) t.histo.shift();
      }
      reste -= d;
    }
    this.placer();
  }

  dessiner(camera: THREE.Camera): void {
    for (const e of this.emetteurs) e.dessiner(camera);
    for (const r of this.rayons) {
      if (!r.a0 || !r.a1) continue;
      const o = r.o;
      const m0 = this.repere(r.a0);
      const m1 = this.repere(r.a1);
      const p0 = new THREE.Vector3().setFromMatrixPosition(m0);
      const p3 = new THREE.Vector3().setFromMatrixPosition(m1);
      const x0 = new THREE.Vector3().setFromMatrixColumn(m0, 0).normalize();
      const x1 = new THREE.Vector3().setFromMatrixColumn(m1, 0).normalize();
      const p1 = p0.clone().addScaledVector(x0, nombre(o.p.CurveSize0, 0));
      const p2 = p3.clone().addScaledVector(x1, -nombre(o.p.CurveSize1, 0));
      const segs = Math.max(1, Math.min(100, Math.round(nombre(o.p.Segments, 10))));
      const coul = seqCouleurs(o.p.Color) ?? [
        { t: 0, v: [1, 1, 1] as RVB },
        { t: 1, v: [1, 1, 1] as RVB },
      ];
      const transp = seqNombres(o.p.Transparency) ?? [
        { t: 0, v: 0.5 },
        { t: 1, v: 0.5 },
      ];
      const w0 = nombre(o.p.Width0, 1);
      const w1 = nombre(o.p.Width1, 1);
      const eclat = Math.min(4, nombre(o.p.Brightness, 1));
      const longueurTexture = Math.max(0.01, nombre(o.p.TextureLength, 1));
      const mode = enumNom(o.p.TextureMode, ['Stretch', 'Wrap', 'Static'], 'Stretch');
      const points = [];
      let dist = 0;
      let prec = p0.clone();
      const courbe = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = courbe.getPoint(t);
        dist += p.distanceTo(prec);
        prec = p;
        const c = evaluer(coul, t, melangeC);
        points.push({
          p,
          l: w0 + (w1 - w0) * t,
          c: [c[0] * eclat, c[1] * eclat, c[2] * eclat, 1 - evaluer(transp, t, melangeN)] as [number, number, number, number],
          u: mode === 'Stretch' ? t * longueurTexture : dist / longueurTexture,
        });
      }
      r.ruban.poser(points, camera);
      (r.ruban.mesh.material as THREE.ShaderMaterial).uniforms.defile.value.set(-this.temps * nombre(o.p.TextureSpeed, 1), 0);
    }
    for (const t of this.trainees) {
      if (t.histo.length < 2) {
        t.ruban.vider();
        continue;
      }
      const o = t.o;
      const vie = nombre(o.p.Lifetime, 2);
      const coul = seqCouleurs(o.p.Color) ?? [
        { t: 0, v: [1, 1, 1] as RVB },
        { t: 1, v: [1, 1, 1] as RVB },
      ];
      const transp = seqNombres(o.p.Transparency) ?? [
        { t: 0, v: 0.5 },
        { t: 1, v: 0.5 },
      ];
      const echelle = seqNombres(o.p.WidthScale) ?? [
        { t: 0, v: 1 },
        { t: 1, v: 1 },
      ];
      const eclat = Math.min(4, nombre(o.p.Brightness, 1));
      const points = t.histo.map((h, i) => {
        const f = Math.min(1, (this.temps - h.t) / vie);
        const c = evaluer(coul, f, melangeC);
        const centre = h.a.clone().add(h.b).multiplyScalar(0.5);
        const cote = h.b.clone().sub(h.a);
        const l = cote.length() * evaluer(echelle, f, melangeN);
        return {
          p: centre,
          l,
          cote: cote.normalize(),
          c: [c[0] * eclat, c[1] * eclat, c[2] * eclat, 1 - evaluer(transp, f, melangeN)] as [number, number, number, number],
          u: i / Math.max(1, t.histo.length - 1),
        };
      });
      t.ruban.poser(points.reverse(), camera);
    }
  }

  private boitePiece(o: THREE.Object3D): THREE.Box3 {
    const geo = (o as THREE.Mesh).geometry;
    const pos = geo?.getAttribute('position') as THREE.BufferAttribute | undefined;
    return pos
      ? new THREE.Box3().setFromBufferAttribute(pos).applyMatrix4(o.matrix)
      : new THREE.Box3().expandByPoint(new THREE.Vector3().setFromMatrixPosition(o.matrix));
  }

  /** Boîte de ce qui est visible maintenant (pièces, particules, rayons). */
  boite(): THREE.Box3 {
    const b = new THREE.Box3();
    for (const p of this.pieces) b.union(this.boitePiece(p.mesh));
    for (const e of this.emetteurs)
      for (const p of e.particules) {
        const s = e.taille(p) / 2;
        b.expandByPoint(p.pos.clone().addScalar(s)).expandByPoint(p.pos.clone().addScalar(-s));
      }
    for (const r of this.rayons)
      if (r.a0 && r.a1)
        b.expandByPoint(new THREE.Vector3().setFromMatrixPosition(this.repere(r.a0))).expandByPoint(
          new THREE.Vector3().setFromMatrixPosition(this.repere(r.a1)),
        );
    for (const t of this.trainees) for (const h of t.histo) b.expandByPoint(h.a).expandByPoint(h.b);
    for (const l of this.lumieres) b.expandByPoint(l.l.position);
    return b;
  }

  /** Simule tout l'effet hors écran pour connaître son étendue (cadrage de la caméra). */
  etendue(duree = this.cycle): THREE.Box3 {
    // Pièces, rayons, traînées en entier ; particules sans les 3 % les plus lointaines (quelques étincelles
    // perdues ne doivent pas rapetisser tout l'effet à l'image).
    const b = new THREE.Box3();
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    this.reinitialiser();
    for (let t = 0; t < duree; t += 0.1) {
      this.avancer(0.1);
      for (const p of this.pieces) b.union(this.boitePiece(p.mesh));
      for (const r of this.rayons)
        if (r.a0 && r.a1)
          b.expandByPoint(new THREE.Vector3().setFromMatrixPosition(this.repere(r.a0))).expandByPoint(
            new THREE.Vector3().setFromMatrixPosition(this.repere(r.a1)),
          );
      for (const tr of this.trainees) for (const h of tr.histo) b.expandByPoint(h.a).expandByPoint(h.b);
      for (const e of this.emetteurs)
        for (const p of e.particules) {
          const s = e.taille(p) / 2;
          xs.push(p.pos.x - s, p.pos.x + s);
          ys.push(p.pos.y - s, p.pos.y + s);
          zs.push(p.pos.z - s, p.pos.z + s);
        }
    }
    if (xs.length) {
      const q = (l: number[], f: number) => l.sort((a, c) => a - c)[Math.min(l.length - 1, Math.max(0, Math.floor(f * l.length)))];
      b.expandByPoint(new THREE.Vector3(q(xs, 0.03), q(ys, 0.03), q(zs, 0.03))).expandByPoint(new THREE.Vector3(q(xs, 0.97), q(ys, 0.97), q(zs, 0.97)));
    }
    this.reinitialiser();
    this.placer();
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(0, 3, 0), new THREE.Vector3(4, 4, 4));
    return b;
  }

  stats(): StatsEffet {
    return {
      emetteurs: this.emetteurs.map((e) => ({ nom: e.o.nom, classe: e.o.classe, max: e.maxVivantes, actif: e.r.actif, emission: e.r.emission })),
      rayons: this.rayons.length,
      trainees: this.trainees.length,
      lumieres: this.lumieres.length,
      avertissements: this.avertissements,
    };
  }

  liberer(): void {
    this.groupe.traverse((x) => {
      const m = x as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      mat?.dispose?.();
    });
    for (const t of this.textures) t.dispose();
  }
}

/** Charge les textures (ids Roblox ou textures de Studio) en textures three.js. */
export async function chargerTextures(ids: string[], projet: string, deja: Map<string, THREE.Texture | null>): Promise<void> {
  await Promise.all(
    ids
      .filter((id) => !deja.has(id))
      .map(async (id) => {
        const src = await chargerSourceImage(id, projet);
        if (!src) return deja.set(id, null);
        const t = src instanceof HTMLCanvasElement ? new THREE.CanvasTexture(src) : new THREE.Texture(src as HTMLImageElement);
        t.needsUpdate = true;
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        deja.set(id, t);
      }),
  );
}

/** Fond de la scène d'un effet. « ciel » = ciel de jour de Studio (bleu clair → blanc à l'horizon), là où une couche
 *  sombre se voit comme en jeu ; « sombre » cache une fumée noire qui ferait un mur devant l'effet. */
export type FondEffet = 'ciel' | 'sombre' | 'gris' | 'clair';
let cielStudio: THREE.Texture | undefined;
export function fondEffet(f: FondEffet): THREE.Color | THREE.Texture {
  if (f === 'ciel') {
    if (!cielStudio) {
      const cv = document.createElement('canvas');
      cv.width = 2;
      cv.height = 256;
      const g = cv.getContext('2d')!;
      const d = g.createLinearGradient(0, 0, 0, 256);
      d.addColorStop(0, '#6fa6d6');
      d.addColorStop(0.6, '#b6d3ea');
      d.addColorStop(1, '#dfe8ee');
      g.fillStyle = d;
      g.fillRect(0, 0, 2, 256);
      cielStudio = new THREE.CanvasTexture(cv);
      cielStudio.colorSpace = THREE.SRGBColorSpace;
    }
    return cielStudio;
  }
  return new THREE.Color({ sombre: 0x16130f, gris: 0x5a5a5a, clair: 0xd9d4cc }[f]);
}

/** Caméra placée pour voir toute la boîte, de trois quarts et un peu au-dessus. */
export function cadrerCamera(camera: THREE.PerspectiveCamera, b: THREE.Box3, direction = new THREE.Vector3(0.75, 0.45, 1)): THREE.Vector3 {
  const centre = b.getCenter(new THREE.Vector3());
  const rayon = Math.max(1.5, b.getSize(new THREE.Vector3()).length() / 2);
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const d = (rayon / Math.min(tv, tv * camera.aspect)) * 1.1;
  camera.position.copy(centre).addScaledVector(direction.clone().normalize(), d);
  camera.lookAt(centre);
  camera.near = Math.max(0.05, d / 200);
  camera.far = d * 20 + 100;
  camera.updateProjectionMatrix();
  return centre;
}
