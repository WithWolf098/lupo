/**
 * Mécaniques jouables au clavier (`.meca.json`) : un personnage (mannequin R6 / R15) qu'on dirige au clavier sur un sol
 * nu (+ quelques blocs), avec les réglages d'un Humanoid (WalkSpeed, JumpHeight, gravité 196,2) et des actions sur
 * une touche (animation, effet `.model.json`, élan, projectile, recharge). Rien n'est exécuté : le fichier décrit,
 * Lupo joue. Rendu approché ; l'agent code ensuite la vraie mécanique en TypeScript.
 */
import * as THREE from 'three';
import { lireAnimation, type AnimationLupo, type TypeRig } from './animationRoblox';
import type { V3 } from './cinematiqueRoblox';

export interface ActionMeca {
  touche: string;
  nom: string;
  animation?: string;
  /** Effet `.model.json` joué à la position du personnage (décalage dans son repère : x droite, y haut, -z devant). */
  effet?: string;
  decalage?: V3;
  /** Secondes avant de pouvoir recommencer. */
  recharge?: number;
  /** Élan : poussée dans une direction pendant `duree` secondes (dash, bond…). */
  elan?: { vitesse: number; duree: number; direction?: 'avant' | 'haut' | 'arriere' };
  /** Projectile : l'effet part droit devant. */
  projectile?: { effet: string; vitesse: number; duree: number; decalage?: V3 };
}
export interface Mecanique {
  nom?: string;
  rig?: TypeRig;
  /** WalkSpeed (studs/s, 16 par défaut). */
  vitesse?: number;
  /** JumpHeight en studs (7,2 par défaut), ou JumpPower avec `puissanceSaut`. */
  saut?: number;
  puissanceSaut?: number;
  gravite?: number;
  sprint?: { touche?: string; vitesse: number };
  /** Sauts supplémentaires en l'air (1 = double saut). */
  sautsEnLAir?: number;
  animations?: { repos?: string; marche?: string; course?: string; saut?: string; chute?: string };
  actions?: ActionMeca[];
  decor?: { nom?: string; position: V3; taille?: V3; couleur?: V3 }[];
}

export function lireMecanique(texte: string): { meca: Mecanique } | { erreur: string } {
  try {
    const m = JSON.parse(texte) as Mecanique;
    if (!m || typeof m !== 'object' || Array.isArray(m)) return { erreur: 'Le fichier doit contenir un objet { "vitesse": 16, "actions": [ … ] }.' };
    for (const [i, a] of (m.actions ?? []).entries())
      if (!a || typeof a.touche !== 'string' || !a.touche) return { erreur: `Action n° ${i + 1} : il faut une "touche" (ex. "E", "F", "Q", "Clic").` };
    return { meca: m };
  } catch (e) {
    return { erreur: `JSON invalide : ${(e as Error).message}` };
  }
}

/** Nom affiché d'une touche, et code clavier physique (ZQSD et WASD sont les mêmes touches). */
export function codeTouche(t: string): string {
  const x = t.trim();
  if (/^[a-z]$/i.test(x)) return `Key${x.toUpperCase()}`;
  if (/^[0-9]$/.test(x)) return `Digit${x}`;
  const m: Record<string, string> = {
    shift: 'ShiftLeft',
    maj: 'ShiftLeft',
    ctrl: 'ControlLeft',
    control: 'ControlLeft',
    tab: 'Tab',
    espace: 'Space',
    space: 'Space',
    clic: 'Clic',
    click: 'Clic',
    mouse1: 'Clic',
    clicdroit: 'ClicDroit',
  };
  return m[x.toLowerCase().replace(/\s/g, '')] ?? x;
}

// ---------- Animations par défaut (si le fichier n'en donne pas) ----------

const k = (t: number, poses: Record<string, [number, number, number]>) => ({
  t,
  poses: Object.fromEntries(Object.entries(poses).map(([n, r]) => [n, { rot: r, easing: 'Cubic' as const, sens: 'InOut' as const }])),
});
function animationsDefaut(rig: TypeRig): Record<'repos' | 'marche' | 'course' | 'saut' | 'chute', AnimationLupo> {
  const bras = rig === 'R6' ? ['Right Arm', 'Left Arm'] : ['RightUpperArm', 'LeftUpperArm'];
  const jambes = rig === 'R6' ? ['Right Leg', 'Left Leg'] : ['RightUpperLeg', 'LeftUpperLeg'];
  const cycle = (a: number, duree: number): AnimationLupo => ({
    rig,
    boucle: true,
    duree,
    keyframes: [
      k(0, { [bras[0]]: [-a, 0, 0], [bras[1]]: [a, 0, 0], [jambes[0]]: [a, 0, 0], [jambes[1]]: [-a, 0, 0] }),
      k(duree / 2, { [bras[0]]: [a, 0, 0], [bras[1]]: [-a, 0, 0], [jambes[0]]: [-a, 0, 0], [jambes[1]]: [a, 0, 0] }),
      k(duree, { [bras[0]]: [-a, 0, 0], [bras[1]]: [a, 0, 0], [jambes[0]]: [a, 0, 0], [jambes[1]]: [-a, 0, 0] }),
    ],
  });
  return {
    repos: {
      rig,
      boucle: true,
      duree: 2,
      keyframes: [
        k(0, { [bras[0]]: [0, 0, 3], [bras[1]]: [0, 0, -3] }),
        k(1, { [bras[0]]: [0, 0, 6], [bras[1]]: [0, 0, -6] }),
        k(2, { [bras[0]]: [0, 0, 3], [bras[1]]: [0, 0, -3] }),
      ],
    },
    marche: cycle(35, 0.8),
    course: cycle(55, 0.55),
    saut: { rig, duree: 0.3, keyframes: [k(0, {}), k(0.3, { [bras[0]]: [0, 0, 150], [bras[1]]: [0, 0, -150], [jambes[0]]: [-15, 0, 0] })] },
    chute: {
      rig,
      boucle: true,
      duree: 1,
      keyframes: [
        k(0, { [bras[0]]: [0, 0, 70], [bras[1]]: [0, 0, -70] }),
        k(0.5, { [bras[0]]: [0, 0, 85], [bras[1]]: [0, 0, -85] }),
        k(1, { [bras[0]]: [0, 0, 70], [bras[1]]: [0, 0, -70] }),
      ],
    },
  };
}

export type EtatPerso = 'repos' | 'marche' | 'course' | 'saut' | 'chute';

/** Charge les animations nommées dans le fichier ; celles qui manquent sont remplacées par les animations par défaut. */
export async function animationsDe(
  m: Mecanique,
  lire: (f: string) => Promise<string | null>,
  avert: string[],
): Promise<{ base: Record<EtatPerso, AnimationLupo>; actions: Map<string, AnimationLupo> }> {
  const rig = m.rig ?? 'R15';
  const base = animationsDefaut(rig);
  const charger = async (f: string, quoi: string) => {
    const t = await lire(f);
    const r = t ? lireAnimation(t) : null;
    if (r && 'animation' in r) {
      if (r.animation.rig !== rig) avert.push(`${quoi} : animation ${r.animation.rig}, personnage ${rig}.`);
      return r.animation;
    }
    avert.push(`${quoi} : animation illisible ou introuvable (${f}), mouvement par défaut à la place.`);
  };
  for (const e of ['repos', 'marche', 'course', 'saut', 'chute'] as EtatPerso[]) {
    const f = m.animations?.[e];
    if (f) base[e] = (await charger(f, `Animation « ${e} »`)) ?? base[e];
  }
  const actions = new Map<string, AnimationLupo>();
  for (const a of m.actions ?? [])
    if (a.animation) {
      const x = await charger(a.animation, `Action « ${a.nom} »`);
      if (x) actions.set(a.nom, x);
    }
  return { base, actions };
}

// ---------- Le personnage ----------

export interface Entrees {
  avant: number;
  cote: number;
  saut: boolean;
  sprint: boolean;
}

export class Personnage {
  pos = new THREE.Vector3();
  vit = new THREE.Vector3();
  lacet = 0;
  auSol = true;
  sautsRestants = 0;
  elan?: { v: THREE.Vector3; fin: number };
  etat: EtatPerso = 'repos';
  tempsEtat = 0;
  private sautAppuye = false;
  readonly boites: THREE.Box3[];

  constructor(readonly m: Mecanique) {
    this.boites = (m.decor ?? []).map((d) =>
      new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...d.position), new THREE.Vector3(...(d.taille ?? [4, 1, 4]))),
    );
    this.reinitialiser();
  }

  get gravite(): number {
    return this.m.gravite ?? 196.2;
  }
  get vitesseSaut(): number {
    if (this.m.puissanceSaut) return this.m.puissanceSaut;
    return Math.sqrt(2 * this.gravite * (this.m.saut ?? 7.2));
  }

  reinitialiser(): void {
    this.pos.set(0, 0, 0);
    this.vit.set(0, 0, 0);
    this.lacet = 0;
    this.auSol = true;
    this.elan = undefined;
    this.sautsRestants = this.m.sautsEnLAir ?? 0;
  }

  private collision(p: THREE.Vector3): THREE.Box3 | undefined {
    const moi = new THREE.Box3(new THREE.Vector3(p.x - 1, p.y + 0.05, p.z - 1), new THREE.Vector3(p.x + 1, p.y + 5, p.z + 1));
    return this.boites.find((b) => b.intersectsBox(moi));
  }
  /** Hauteur du sol sous le personnage (sol ou dessus d'un bloc). */
  private solSous(p: THREE.Vector3): number {
    let h = 0;
    for (const b of this.boites)
      if (p.x + 1 > b.min.x && p.x - 1 < b.max.x && p.z + 1 > b.min.z && p.z - 1 < b.max.z && b.max.y <= p.y + 0.05) h = Math.max(h, b.max.y);
    return h;
  }

  /** Un pas de simulation. `lacetCamera` : direction de la caméra (le déplacement suit la caméra, comme dans Roblox). */
  avancer(dt: number, e: Entrees, lacetCamera: number, temps: number): void {
    const vitesse = e.sprint && this.m.sprint ? this.m.sprint.vitesse : (this.m.vitesse ?? 16);
    const dir = new THREE.Vector3(e.cote, 0, -e.avant);
    if (dir.lengthSq() > 0) dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), lacetCamera);
    if (this.elan && temps < this.elan.fin) {
      this.vit.x = this.elan.v.x;
      this.vit.z = this.elan.v.z;
      if (this.elan.v.y) this.vit.y = this.elan.v.y;
    } else {
      this.elan = undefined;
      this.vit.x = dir.x * vitesse;
      this.vit.z = dir.z * vitesse;
    }
    if (dir.lengthSq() > 0 && !this.elan) {
      const cible = Math.atan2(-dir.x, -dir.z);
      let d = cible - this.lacet;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.lacet += d * Math.min(1, dt * 14);
    }
    // Saut (maintenu = sauts enchaînés au sol ; nouvel appui en l'air = saut en l'air s'il en reste).
    if (e.saut && this.auSol) {
      this.vit.y = this.vitesseSaut;
      this.auSol = false;
    } else if (e.saut && !this.sautAppuye && !this.auSol && this.sautsRestants > 0) {
      this.vit.y = this.vitesseSaut;
      this.sautsRestants--;
    }
    this.sautAppuye = e.saut;
    if (!(this.elan && this.elan.v.y)) this.vit.y -= this.gravite * dt;
    // Déplacement axe par axe, marche de 2 studs franchie, sinon bloqué par les blocs.
    for (const axe of ['x', 'z'] as const) {
      const p = this.pos.clone();
      p[axe] += this.vit[axe] * dt;
      const b = this.collision(p);
      if (!b) this.pos.copy(p);
      else if (this.auSol && b.max.y - this.pos.y <= 2.1) {
        p.y = b.max.y;
        if (!this.collision(p)) this.pos.copy(p);
      }
    }
    const sol = this.solSous(this.pos);
    this.pos.y += this.vit.y * dt;
    const plafond = this.collision(this.pos);
    if (plafond && this.vit.y > 0) {
      this.pos.y = plafond.min.y - 5.05;
      this.vit.y = 0;
    }
    if (this.pos.y <= sol) {
      this.pos.y = sol;
      this.vit.y = 0;
      if (!this.auSol) this.sautsRestants = this.m.sautsEnLAir ?? 0;
      this.auSol = true;
    } else if (this.pos.y > sol + 0.1) this.auSol = false;
    const etat: EtatPerso = !this.auSol
      ? this.vit.y > 0
        ? 'saut'
        : 'chute'
      : Math.hypot(this.vit.x, this.vit.z) < 0.5
        ? 'repos'
        : e.sprint && this.m.sprint
          ? 'course'
          : 'marche';
    if (etat !== this.etat) {
      this.etat = etat;
      this.tempsEtat = 0;
    } else this.tempsEtat += dt;
  }

  /** Lance l'élan d'une action. */
  lancerElan(a: ActionMeca, temps: number): void {
    if (!a.elan) return;
    const avant = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lacet);
    const d = a.elan.direction === 'haut' ? new THREE.Vector3(0, 1, 0) : a.elan.direction === 'arriere' ? avant.negate() : avant;
    this.elan = { v: d.multiplyScalar(a.elan.vitesse), fin: temps + a.elan.duree };
    if (a.elan.direction === 'haut') this.auSol = false;
  }

  /** Repère du personnage (pieds au sol, regard vers -Z tourné de `lacet`). */
  repere(): THREE.Matrix4 {
    return new THREE.Matrix4().makeRotationY(this.lacet).setPosition(this.pos);
  }
}
