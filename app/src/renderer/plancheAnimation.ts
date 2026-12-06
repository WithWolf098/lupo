/**
 * Outil voir_animation des agents : l'interface rejoue l'animation hors de l'écran sur le même mannequin que
 * l'aperçu, et renvoie une planche d'images numérotées (caméra fixe, cadrée sur tout le mouvement) + des mesures
 * en texte (hauteur du bassin, des mains, des pieds, passage sous le sol, raccord de la boucle).
 */
import * as THREE from 'three';
import { VUES_ANIMATION, type OptionsPlancheAnimation, type ResultatPlancheAnimation, type VueAnimation } from '../shared/api';
import { echantillonner, lireAnimation, pointsSuivis, type AnimationLupo, type Squelette } from './animationRoblox';
import { Mannequin, eclairer } from './mannequin';

const LARGEUR = 300;
const HAUTEUR = 360;
const ECART = 4;
const MAX_IMAGES = 16;
const FOND = 0x1b1814;

/** Position de la caméra par rapport au personnage (il regarde vers -Z, sa droite est +X). */
const DIRECTIONS: Record<VueAnimation, [number, number, number]> = {
  trois_quarts: [0.7, 0.4, -1.2],
  face: [0, 0.18, -1],
  profil: [1, 0.15, 0],
  profil_gauche: [-1, 0.15, 0],
  dos: [0, 0.2, 1],
  dessus: [0, 1, -0.3],
};
const SENS: Record<VueAnimation, string> = {
  trois_quarts: 'de trois quarts avant (sa droite est à gauche de l’image)',
  face: 'de face (sa droite est à gauche de l’image, comme dans un miroir)',
  profil: 'de son côté droit (il regarde vers la droite de l’image)',
  profil_gauche: 'de son côté gauche (il regarde vers la gauche de l’image)',
  dos: 'de dos (sa droite est à droite de l’image)',
  dessus: 'du dessus (son avant est en bas de l’image, sa droite à gauche)',
};
const NOMS_POINTS = ['main G', 'main D', 'pied G', 'pied D'];

const nb = (x: number, d = 2) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(d).replace('.', ',').replace(/^-/, '−');
const signe = (x: number) => `${x > 0.005 ? '+' : ''}${nb(x)}`;
const sec = (t: number) => `${nb(t)} s`;

/** Mesures du mannequin à un instant (hauteurs au-dessus du sol, en studs). */
interface Mesure {
  bassin: number;
  points: number[];
  bas: number;
  centres: Map<string, THREE.Vector3>;
}

class Mesureur {
  private suivis;
  private bassinRepos: number;
  private nomBassin: string;
  private coins: THREE.Vector3[] = [];

  constructor(
    private sq: Squelette,
    private hauteurAuSol: number,
  ) {
    this.suivis = pointsSuivis(sq.type);
    this.nomBassin = sq.type === 'R15' ? 'LowerTorso' : 'Torso';
    this.bassinRepos = sq.poser(new Map()).get(this.nomBassin)!.elements[13];
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) this.coins.push(new THREE.Vector3(sx, sy, sz));
  }

  /** Coins des pièces visibles (pour le cadrage) et mesures. */
  mesurer(anim: AnimationLupo, t: number, coins?: THREE.Vector3[]): Mesure {
    const monde = this.sq.poser(echantillonner(anim, t));
    let bas = Infinity;
    const centres = new Map<string, THREE.Vector3>();
    for (const p of this.sq.pieces) {
      const m = monde.get(p.nom);
      if (!m || p.invisible) continue;
      centres.set(p.nom, new THREE.Vector3().setFromMatrixPosition(m));
      for (const c of this.coins) {
        const v = c.clone().multiply(p.taille).applyMatrix4(m);
        v.y += this.hauteurAuSol;
        bas = Math.min(bas, v.y);
        coins?.push(v);
      }
    }
    return {
      bassin: monde.get(this.nomBassin)!.elements[13] - this.bassinRepos,
      points: this.suivis.map((s) => s.local.clone().applyMatrix4(monde.get(s.piece)!).y + this.hauteurAuSol),
      bas,
      centres,
    };
  }

  /** Points suivis (mains, pieds) en coordonnées monde. */
  points(anim: AnimationLupo, t: number): THREE.Vector3[] {
    const monde = this.sq.poser(echantillonner(anim, t));
    return this.suivis.map((s) => s.local.clone().applyMatrix4(monde.get(s.piece)!));
  }
}

/** Place la caméra dans la direction `dir` pour que tous les points tiennent dans l'image. */
function cadrer(camera: THREE.PerspectiveCamera, points: THREE.Vector3[], dir: THREE.Vector3): void {
  const boite = new THREE.Box3().setFromPoints(points).expandByPoint(new THREE.Vector3(0, 0, 0));
  const centre = boite.getCenter(new THREE.Vector3());
  camera.position.copy(centre).add(dir);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  const u = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const v = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const w = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2); // vers la caméra
  // Recentrer sur l'étendue vue de la caméra (la boîte peut être décentrée dans cette direction).
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) {
    const r = p.clone().sub(centre);
    x0 = Math.min(x0, r.dot(u));
    x1 = Math.max(x1, r.dot(u));
    y0 = Math.min(y0, r.dot(v));
    y1 = Math.max(y1, r.dot(v));
  }
  centre.addScaledVector(u, (x0 + x1) / 2).addScaledVector(v, (y0 + y1) / 2);
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const th = tv * camera.aspect;
  let d = 2;
  for (const p of points) {
    const r = p.clone().sub(centre);
    const z = r.dot(w);
    d = Math.max(d, z + Math.abs(r.dot(u)) / th, z + Math.abs(r.dot(v)) / tv);
  }
  camera.position.copy(centre).addScaledVector(w, d * 1.08);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
}

function colonnesPour(n: number): number {
  if (n <= 4) return n;
  return n === 5 || n === 6 || n === 9 ? 3 : 4;
}

function etiquette(ctx: CanvasRenderingContext2D, x: number, y: number, texte: string, couleur: string): void {
  ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
  const l = ctx.measureText(texte).width + 12;
  ctx.fillStyle = 'rgba(15, 13, 11, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y, l, 22, 6);
  ctx.fill();
  ctx.fillStyle = couleur;
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, x + 6, y + 11.5);
}

export async function rendrePlanche(texte: string, o: OptionsPlancheAnimation): Promise<ResultatPlancheAnimation> {
  const lu = lireAnimation(texte);
  if ('erreur' in lu) return { texte: `Animation illisible : ${lu.erreur}`, erreur: true };
  const anim = lu.animation;
  const duree = anim.duree ?? 1;

  // Les instants.
  let temps: number[];
  if (o.temps?.length) {
    temps = o.temps.filter((t) => typeof t === 'number' && isFinite(t)).map((t) => Math.min(Math.max(t, 0), duree));
  } else {
    const n = Math.min(Math.max(Math.round(o.images ?? 8), 2), MAX_IMAGES);
    temps = Array.from({ length: n }, (_, i) => (anim.boucle ? (duree * i) / n : (duree * i) / (n - 1)));
  }
  const vues = [...new Set((o.vues ?? []).filter((v) => VUES_ANIMATION.includes(v)))];
  if (!vues.length) vues.push('trois_quarts');
  temps = temps.slice(0, Math.max(1, Math.floor(MAX_IMAGES / vues.length)));
  if (!temps.length) return { texte: '« temps » ne contient aucun nombre.', erreur: true };

  // La scène hors de l'écran.
  const mannequin = new Mannequin();
  mannequin.construire(anim.rig, 0.24);
  const sq = mannequin.squelette!;
  const mesureur = new Mesureur(sq, mannequin.hauteurAuSol);

  // Tout le mouvement, 60 fois par seconde : cadrage commun et mesures globales.
  const coins: THREE.Vector3[] = [];
  const pas = 1 / 60;
  const fin = { ...anim, boucle: false };
  let hautBassin = { v: -Infinity, t: 0 };
  let plusBas = { v: Infinity, t: 0 };
  let rapide = { v: 0, t: 0, i: 0 };
  let avant: THREE.Vector3[] | undefined;
  for (let t = 0; t <= duree + 1e-6; t += pas) {
    const m = mesureur.mesurer(fin, t, coins);
    if (m.bassin > hautBassin.v) hautBassin = { v: m.bassin, t };
    if (m.bas < plusBas.v) plusBas = { v: m.bas, t };
    const pts = mesureur.points(fin, t);
    if (avant)
      pts.forEach((p, i) => {
        const vitesse = p.distanceTo(avant![i]) / pas;
        if (vitesse > rapide.v) rapide = { v: vitesse, t, i };
      });
    avant = pts;
  }

  // Raccord de la boucle : la fin doit retomber sur le début.
  let raccord = 0;
  if (anim.boucle) {
    const a = mesureur.mesurer(fin, 0).centres;
    const b = mesureur.mesurer(fin, duree).centres;
    for (const [nom, p] of a) raccord = Math.max(raccord, p.distanceTo(b.get(nom)!));
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const scene = new THREE.Scene();
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(LARGEUR, HAUTEUR, false);
    renderer.setClearColor(FOND, 1);
    eclairer(scene, renderer);
    const boite = new THREE.Box3().setFromPoints(coins);
    const etendue = Math.max(Math.abs(boite.min.x), Math.abs(boite.max.x), Math.abs(boite.min.z), Math.abs(boite.max.z));
    const taille = Math.max(12, 2 * Math.ceil(etendue + 3));
    const grille = new THREE.GridHelper(taille, taille, 0x5a5046, 0x342e28);
    scene.add(grille, mannequin.groupe, mannequin.trajets);
    if (o.trajectoires) {
      mannequin.calculerTrajets(anim);
      mannequin.trajets.visible = true;
    }
    const camera = new THREE.PerspectiveCamera(38, LARGEUR / HAUTEUR, 0.05, 500);

    const colonnes = colonnesPour(temps.length);
    const rangees = Math.ceil(temps.length / colonnes);
    const planche = document.createElement('canvas');
    planche.width = colonnes * LARGEUR + (colonnes - 1) * ECART;
    planche.height = vues.length * rangees * HAUTEUR + (vues.length * rangees - 1) * ECART;
    const ctx = planche.getContext('2d')!;
    ctx.fillStyle = '#0f0d0b';
    ctx.fillRect(0, 0, planche.width, planche.height);

    const marqueurDe = (t: number) => anim.keyframes.find((k) => k.marqueur && Math.abs(k.t - t) < 0.5 / 30)?.marqueur;
    let numero = 0;
    vues.forEach((vue, iv) => {
      cadrer(camera, coins, new THREE.Vector3(...DIRECTIONS[vue]).normalize());
      temps.forEach((t, i) => {
        mannequin.poser(anim, t);
        renderer.render(scene, camera);
        const x = (i % colonnes) * (LARGEUR + ECART);
        const y = (iv * rangees + Math.floor(i / colonnes)) * (HAUTEUR + ECART);
        ctx.drawImage(renderer.domElement, x, y);
        etiquette(ctx, x + 8, y + 8, `${++numero} · ${sec(t)}`, '#ede6dc');
        if (vues.length > 1 && i === 0) etiquette(ctx, x + 8, y + HAUTEUR - 30, vue.replace('_', ' '), '#a59a8c');
        const mq = marqueurDe(t);
        if (mq) etiquette(ctx, x + LARGEUR - 8 - ctx.measureText(`◆ ${mq}`).width - 12, y + 8, `◆ ${mq}`, '#6fdc9b');
      });
    });
    const image = planche.toDataURL('image/jpeg', 0.86).split(',')[1];

    // Le texte pour l'agent.
    const lignes: string[] = [];
    lignes.push(`Animation « ${anim.nom ?? 'sans nom'} » (${anim.rig}, ${sec(duree)}, ${anim.boucle ? 'en boucle' : 'sans boucle'}).`);
    lignes.push(
      `Planche de ${numero} image(s) (${planche.width}×${planche.height}), numérotées de gauche à droite puis de haut en bas${vues.length > 1 ? ', une rangée par vue' : ''} : ` +
        vues.map((v) => `vue ${SENS[v]}`).join(' ; ') +
        '.',
    );
    lignes.push(
      'Caméra fixe d’une image à l’autre (cadrée sur tout le mouvement) ; grille = sol, 1 case = 1 stud. Points de couleur : bleu = main gauche, orange = main droite, vert = pied gauche, jaune = pied droit.' +
        (o.trajectoires ? ' Lignes = chemin de ces points sur toute l’animation.' : ''),
    );
    lignes.push('Mesures à chaque image (hauteur au-dessus du sol en studs ; bassin = décalage par rapport au repos) :');
    temps.forEach((t, i) => {
      const m = mesureur.mesurer(anim, t);
      lignes.push(
        `${i + 1} · ${sec(t)} : bassin ${signe(m.bassin)} · ${m.points.map((h, k) => `${NOMS_POINTS[k]} ${nb(h)}`).join(' · ')} · plus bas ${nb(m.bas)}`,
      );
    });
    const global = [`bassin le plus haut ${signe(hautBassin.v)} à ${sec(hautBassin.t)}`, `point le plus bas ${nb(plusBas.v)} à ${sec(plusBas.t)}`];
    if (rapide.v > 0.5) global.push(`point le plus rapide : ${NOMS_POINTS[rapide.i]}, ${nb(rapide.v, 0)} studs/s vers ${sec(rapide.t)}`);
    lignes.push(`Sur toute l’animation : ${global.join(' ; ')}.`);
    if (plusBas.v < -0.05)
      lignes.push(`⚠ Le corps passe sous le sol (jusqu’à ${nb(-plusBas.v)} stud vers ${sec(plusBas.t)}) : dans le jeu, cette partie s’enfonce dans le sol.`);
    if (anim.boucle && raccord > 0.25)
      lignes.push(
        `⚠ Boucle : la pose de fin (${sec(duree)}) ne retombe pas sur celle du début (écart jusqu’à ${nb(raccord)} stud) → saut visible à chaque tour. Le dernier keyframe doit reprendre les poses du premier.`,
      );
    const marqueurs = anim.keyframes.filter((k) => k.marqueur);
    if (marqueurs.length) lignes.push(`Marqueurs : ${marqueurs.map((k) => `« ${k.marqueur} » à ${sec(k.t)}`).join(', ')}.`);
    return { texte: lignes.join('\n'), image };
  } finally {
    mannequin.vider();
    scene.traverse((x) => {
      const l = x as THREE.Line; // grille et trajectoires (le mannequin est déjà vidé)
      l.geometry?.dispose();
      (l.material as THREE.Material | undefined)?.dispose?.();
    });
    scene.environment?.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // Chromium limite le nombre de contextes WebGL ouverts
  }
}
