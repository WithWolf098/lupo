import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { api, messageErreur } from './api';
import { ICode, IRestaurer } from './icones';
import { Mannequin, eclairer } from './mannequin';
import { SceneEffet, chargerTextures, lireEffet, texturesDe } from './effetRoblox';
import { Personnage, animationsDe, codeTouche, lireMecanique, type ActionMeca, type EtatPerso, type Mecanique } from './mecaniqueRoblox';
import type { AnimationLupo } from './animationRoblox';
import { cielDegrade } from './cinematiqueRoblox';
import { t } from './i18n';

interface EffetJoue {
  e: SceneEffet;
  age: number;
  fin: number;
  /** Projectile : vitesse dans le monde. */
  v?: THREE.Vector3;
  pos: THREE.Vector3;
  lacet: number;
}

const NOMS_ETATS: Record<EtatPerso, string> = { repos: 'Debout', marche: 'Marche', course: 'Course', saut: 'Saut', chute: 'Chute' };

class Jeu {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private observateur: ResizeObserver;
  private raf = 0;
  private dernier = 0;
  private mannequin = new Mannequin();
  private conteneurPerso = new THREE.Group();
  private decor = new THREE.Group();
  perso?: Personnage;
  meca?: Mecanique;
  private base?: Record<EtatPerso, AnimationLupo>;
  private animsActions = new Map<string, AnimationLupo>();
  private effetsModeles = new Map<string, { racine: ReturnType<typeof lireEffet>; tex: Map<string, THREE.Texture | null> }>();
  private joues: EffetJoue[] = [];
  private touches = new Set<string>();
  private action?: { a: ActionMeca; anim?: AnimationLupo; debut: number };
  recharges = new Map<string, number>();
  temps = 0;
  lacetCam = 0;
  tangageCam = 0.35;
  distance = 14;
  private glisse?: { x: number; y: number };
  actif = false;
  surEtat: (etat: string, vitesse: number, recharges: Map<string, number>, temps: number) => void = () => {};
  surFocus: (v: boolean) => void = () => {};

  constructor(private conteneur: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const el = this.renderer.domElement;
    el.tabIndex = 0;
    conteneur.appendChild(el);
    eclairer(this.scene, this.renderer);
    this.scene.background = cielDegrade();
    const sol = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x5b7d45, roughness: 0.95 }));
    sol.rotation.x = -Math.PI / 2;
    const grille = new THREE.GridHelper(600, 150, 0x000000, 0x000000);
    (grille.material as THREE.Material).transparent = true;
    (grille.material as THREE.Material).opacity = 0.12;
    grille.position.y = 0.01;
    this.conteneurPerso.add(this.mannequin.groupe);
    this.scene.add(sol, grille, this.decor, this.conteneurPerso);

    el.addEventListener('focus', () => {
      this.actif = true;
      this.surFocus(true);
    });
    el.addEventListener('blur', () => {
      this.actif = false;
      this.touches.clear();
      this.surFocus(false);
    });
    el.addEventListener('keydown', this.bas);
    el.addEventListener('keyup', this.haut);
    el.addEventListener('mousedown', this.souris);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', this.molette, { passive: false });
    window.addEventListener('mousemove', this.bouge);
    window.addEventListener('mouseup', this.lache);

    this.observateur = new ResizeObserver(() => this.redim());
    this.observateur.observe(conteneur);
    this.redim();
    const boucle = (ms: number) => {
      this.raf = requestAnimationFrame(boucle);
      const dt = Math.min((ms - this.dernier) / 1000, 0.05);
      this.dernier = ms;
      this.pas(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(boucle);
  }

  private redim(): void {
    const w = Math.max(1, this.conteneur.clientWidth);
    const h = Math.max(1, this.conteneur.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private bas = (e: KeyboardEvent) => {
    if (e.code === 'Escape') {
      this.renderer.domElement.blur();
      return;
    }
    e.preventDefault();
    if (e.repeat) return;
    this.touches.add(e.code);
    this.essayerAction(e.code);
  };
  private haut = (e: KeyboardEvent) => this.touches.delete(e.code);
  private souris = (e: MouseEvent) => {
    this.renderer.domElement.focus();
    if (e.button === 2 || e.button === 1) this.glisse = { x: e.clientX, y: e.clientY };
    else if (e.button === 0) this.essayerAction('Clic');
  };
  private bouge = (e: MouseEvent) => {
    if (!this.glisse) return;
    this.lacetCam -= (e.clientX - this.glisse.x) * 0.006;
    this.tangageCam = Math.min(1.35, Math.max(-0.2, this.tangageCam + (e.clientY - this.glisse.y) * 0.005));
    this.glisse = { x: e.clientX, y: e.clientY };
  };
  private lache = () => (this.glisse = undefined);
  private molette = (e: WheelEvent) => {
    e.preventDefault();
    this.distance = Math.min(60, Math.max(4, this.distance * (1 + Math.sign(e.deltaY) * 0.1)));
  };

  private essayerAction(code: string): void {
    const p = this.perso;
    const a = this.meca?.actions?.find((x) => codeTouche(x.touche) === code);
    if (!p || !a) return;
    if ((this.recharges.get(a.nom) ?? 0) > this.temps) return;
    this.recharges.set(a.nom, this.temps + (a.recharge ?? 0));
    const anim = this.animsActions.get(a.nom);
    this.action = { a, anim, debut: this.temps };
    p.lancerElan(a, this.temps);
    const m = p.repere();
    if (a.effet) this.jouerEffet(a.effet, (a.decalage ?? [0, 0, 0]) as [number, number, number], m, p.lacet);
    if (a.projectile) {
      const d = a.projectile.decalage ?? a.decalage ?? [0, 2.5, -2];
      const j = this.jouerEffet(a.projectile.effet, d as [number, number, number], m, p.lacet);
      if (j) {
        j.v = new THREE.Vector3(0, 0, -a.projectile.vitesse).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.lacet);
        j.fin = a.projectile.duree;
      }
    }
  }

  private jouerEffet(f: string, decalage: [number, number, number], repere: THREE.Matrix4, lacet: number): EffetJoue | undefined {
    const modele = this.effetsModeles.get(f);
    if (!modele || 'erreur' in modele.racine) return;
    const e = new SceneEffet(modele.racine.racine, modele.tex);
    e.mouvement = false;
    const pos = new THREE.Vector3(...decalage).applyMatrix4(repere);
    e.setOrigine(new THREE.Matrix4().makeRotationY(lacet).setPosition(pos));
    this.scene.add(e.groupe);
    const j: EffetJoue = { e, age: 0, fin: Math.max(1, e.cycle), pos, lacet };
    this.joues.push(j);
    return j;
  }

  private pas(dt: number): void {
    const p = this.perso;
    if (!p || !this.base) return;
    this.temps += dt;
    const t = this.touches;
    const sprintCode = codeTouche(this.meca?.sprint?.touche ?? 'Shift');
    const entrees = {
      avant: (t.has('KeyW') || t.has('ArrowUp') ? 1 : 0) - (t.has('KeyS') || t.has('ArrowDown') ? 1 : 0),
      cote: (t.has('KeyD') || t.has('ArrowRight') ? 1 : 0) - (t.has('KeyA') || t.has('ArrowLeft') ? 1 : 0),
      saut: t.has('Space'),
      sprint: t.has(sprintCode) || (sprintCode === 'ShiftLeft' && t.has('ShiftRight')),
    };
    p.avancer(dt, entrees, this.lacetCam, this.temps);
    this.conteneurPerso.position.copy(p.pos);
    this.conteneurPerso.rotation.y = p.lacet;
    // Animation : action en cours, sinon celle de l'état.
    let anim = this.base[p.etat];
    let ta = p.tempsEtat;
    if (this.action) {
      const fin = this.action.anim ? (this.action.anim.duree ?? 1) : 0.25;
      if (this.temps - this.action.debut > fin) this.action = undefined;
      else if (this.action.anim) {
        anim = this.action.anim;
        ta = this.temps - this.action.debut;
      }
    }
    const duree = anim.duree ?? 1;
    this.mannequin.poser(anim, anim.boucle ? ta % duree : Math.min(ta, duree));
    // Effets joués (les projectiles avancent).
    for (const j of this.joues) {
      j.age += dt;
      if (j.v) {
        j.pos.addScaledVector(j.v, dt);
        j.e.setOrigine(new THREE.Matrix4().makeRotationY(j.lacet).setPosition(j.pos));
      }
      j.e.avancer(dt);
      j.e.dessiner(this.camera);
    }
    for (const j of this.joues.filter((x) => x.age > x.fin + (x.v ? 1.5 : 0))) {
      this.scene.remove(j.e.groupe);
      j.e.liberer();
    }
    this.joues = this.joues.filter((x) => x.age <= x.fin + (x.v ? 1.5 : 0));
    // Caméra qui suit, derrière et au-dessus.
    const cible = p.pos.clone().add(new THREE.Vector3(0, 4, 0));
    const off = new THREE.Vector3(0, 0, this.distance)
      .applyAxisAngle(new THREE.Vector3(1, 0, 0), -this.tangageCam)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lacetCam);
    this.camera.position.copy(cible).add(off);
    this.camera.lookAt(cible);
    this.surEtat(this.action ? `Action : ${this.action.a.nom}` : NOMS_ETATS[p.etat], Math.hypot(p.vit.x, p.vit.z), this.recharges, this.temps);
  }

  async charger(m: Mecanique, projet: string, lire: (f: string) => Promise<string | null>, avert: string[]): Promise<void> {
    this.meca = m;
    this.mannequin.construire(m.rig ?? 'R15');
    const anims = await animationsDe(m, lire, avert);
    this.base = anims.base;
    this.animsActions = anims.actions;
    this.effetsModeles.clear();
    const abs = (f: string) => (/^[a-z]:[\\/]/i.test(f) ? f : `${projet}\\${f.replace(/\//g, '\\')}`);
    for (const f of new Set((m.actions ?? []).flatMap((a) => [a.effet, a.projectile?.effet]).filter((x): x is string => !!x))) {
      const t = await lire(abs(f));
      const racine = t ? lireEffet(t, f) : { erreur: 'introuvable' };
      if ('erreur' in racine) {
        avert.push(`Effet ${f} illisible ou introuvable.`);
        continue;
      }
      const tex = new Map<string, THREE.Texture | null>();
      await chargerTextures(texturesDe(racine.racine), projet, tex);
      this.effetsModeles.set(f, { racine, tex });
    }
    for (const o of [...this.decor.children]) {
      this.decor.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    }
    for (const d of m.decor ?? []) {
      const c = d.couleur
        ? new THREE.Color(...((d.couleur.some((x) => x > 1) ? d.couleur.map((x) => x / 255) : d.couleur) as [number, number, number]))
        : new THREE.Color(0xa3a2a5);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...(d.taille ?? [4, 1, 4])), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
      mesh.position.set(...d.position);
      this.decor.add(mesh);
    }
    const ancien = this.perso;
    this.perso = new Personnage(m);
    if (ancien) this.perso.pos.copy(ancien.pos);
  }

  recommencer(): void {
    this.perso?.reinitialiser();
    this.recharges.clear();
    this.lacetCam = 0;
    for (const j of this.joues) {
      this.scene.remove(j.e.groupe);
      j.e.liberer();
    }
    this.joues = [];
  }

  detruire(): void {
    cancelAnimationFrame(this.raf);
    this.observateur.disconnect();
    window.removeEventListener('mousemove', this.bouge);
    window.removeEventListener('mouseup', this.lache);
    for (const j of this.joues) j.e.liberer();
    this.mannequin.vider();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

const nomTouche = (t: string) => (t.length === 1 ? t.toUpperCase() : t);

/** Mécanique jouable au clavier (`.meca.json`). */
export function ApercuMecanique({ chemin, projet, onTexte }: { chemin: string; projet: string; onTexte?: () => void }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const jeu = useRef<Jeu | null>(null);
  const [meca, setMeca] = useState<Mecanique | null>(null);
  const [erreur, setErreur] = useState('');
  const [avert, setAvert] = useState<string[]>([]);
  const [focus, setFocus] = useState(false);
  const [etat, setEtat] = useState({ texte: 'Debout', vitesse: 0, attentes: {} as Record<string, number> });

  useEffect(() => {
    const j = new Jeu(conteneur.current!);
    let dernier = 0;
    j.surEtat = (texte, vitesse, recharges, temps) => {
      const now = performance.now();
      if (now - dernier < 100) return;
      dernier = now;
      const attentes: Record<string, number> = {};
      for (const [n, fin] of recharges) if (fin > temps) attentes[n] = fin - temps;
      setEtat({ texte, vitesse, attentes });
    };
    j.surFocus = setFocus;
    jeu.current = j;
    return () => {
      j.detruire();
      jeu.current = null;
    };
  }, []);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const lire = async () => {
      const mien = ++n;
      try {
        const r = await api.lireFichier(chemin);
        if (mien !== n) return;
        if ('binaire' in r) throw new Error('Fichier binaire.');
        const res = lireMecanique(r.texte);
        if ('erreur' in res) {
          setErreur(res.erreur);
          return;
        }
        const av: string[] = [];
        await jeu.current?.charger(
          res.meca,
          projet,
          async (f) => {
            try {
              const x = await api.lireFichier(f);
              return 'binaire' in x ? null : x.texte;
            } catch {
              return null;
            }
          },
          av,
        );
        if (mien !== n) return;
        setMeca(res.meca);
        setAvert(av);
        setErreur('');
      } catch (e) {
        if (mien === n) setErreur(messageErreur(e));
      }
    };
    void lire();
    const off = api.surFichiersChanges((liste) => {
      if (!liste.some((c) => c.toLowerCase() === chemin.toLowerCase())) return;
      clearTimeout(t);
      t = setTimeout(() => void lire(), 300);
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, [chemin, projet]);

  return (
    <div className="apercu3d apercu-meca">
      <div ref={conteneur} className="apercu-scene" />
      {!focus && meca && (
        <button className="meca-invite" onClick={() => (conteneur.current?.querySelector('canvas') as HTMLCanvasElement | null)?.focus()}>
          {t('Clique ici pour jouer')}
          <span>{t('ZQSD / WASD ou flèches · Espace sauter · clic droit glissé : caméra · Échap pour rendre la main')}</span>
        </button>
      )}
      <div className="apercu-haut">
        {meca && (
          <span className="anim-titre">
            {meca.nom ?? t('Mécanique')}{' '}
            <span className="attenue">
              · {meca.rig ?? 'R15'} · {t('vitesse {n}', { n: meca.vitesse ?? 16 })}
              {meca.sautsEnLAir ? ` · ${t('{n} sauts', { n: meca.sautsEnLAir + 1 })}` : ''}
            </span>
          </span>
        )}
        <span className="pousse" />
        <div className="apercu-outils">
          <button className="bouton-icone texte-outil" title={t('Remet le personnage au départ')} onClick={() => jeu.current?.recommencer()}>
            <IRestaurer width={14} height={14} /> {t('Recommencer')}
          </button>
          {onTexte && (
            <button className="bouton-icone" title={t('Voir le fichier en texte')} onClick={onTexte}>
              <ICode width={16} height={16} />
            </button>
          )}
        </div>
      </div>

      {meca && (
        <div className="meca-legende">
          <span>
            <kbd>{t('Espace')}</kbd> {t('Sauter')}
            {meca.sautsEnLAir ? ` (×${meca.sautsEnLAir + 1})` : ''}
          </span>
          {meca.sprint && (
            <span>
              <kbd>{nomTouche(meca.sprint.touche ?? t('Maj'))}</kbd> {t('Courir')}
            </span>
          )}
          {(meca.actions ?? []).map((a) => (
            <span key={a.nom} className={etat.attentes[a.nom] ? 'recharge' : ''}>
              <kbd>{nomTouche(a.touche)}</kbd> {a.nom}
              {etat.attentes[a.nom] ? ` · ${etat.attentes[a.nom].toFixed(1).replace('.', ',')} s` : ''}
            </span>
          ))}
        </div>
      )}

      {erreur && (
        <div className="apercu-message erreur">
          <span>{meca ? t('La nouvelle version a une erreur ({erreur}). La dernière version lisible reste jouable.', { erreur }) : erreur}</span>
        </div>
      )}
      {!erreur && avert.length > 0 && (
        <div className="apercu-message liste-problemes">
          <span>
            {avert.map((a, i) => (
              <span key={i} className="ligne-probleme">
                {a}
              </span>
            ))}
          </span>
          <button className="bouton-icone" title={t('Fermer')} onClick={() => setAvert([])}>
            ×
          </button>
        </div>
      )}
      <div className="apercu-bas">
        <span className="apercu-maj">
          {etat.texte.startsWith('Action : ') ? t('Action : {nom}', { nom: etat.texte.slice(9) }) : t(etat.texte)} ·{' '}
          {t('{n} studs/s', { n: etat.vitesse.toFixed(0) })}
        </span>
        <span className="apercu-infos">{t('≈ Aperçu approché · sol nu, sans carte ni autres joueurs')}</span>
      </div>
    </div>
  );
}
