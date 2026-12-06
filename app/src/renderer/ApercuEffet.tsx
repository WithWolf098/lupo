import Choix from './Choix';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { api, messageErreur } from './api';
import { IAlerte, ICible, ICode, ILecture, IPause, IPersonnage, IRestaurer, ISol } from './icones';
import { type FondEffet, SceneEffet, cadrerCamera, chargerTextures, fondEffet, lireEffet, texturesDe, type StatsEffet } from './effetRoblox';
import { Mannequin, eclairer } from './mannequin';
import { t, tn } from './i18n';

/** Mannequin debout (pose de repos), pour juger la taille de l'effet. */
export const POSE_REPOS = { rig: 'R15' as const, keyframes: [{ t: 0, poses: {} }] };

class VisionneuseEffet {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
  private controls: OrbitControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private observateur: ResizeObserver;
  private raf = 0;
  private dernier = 0;
  private grille = new THREE.GridHelper(24, 24, 0x4a4239, 0x2b2621);
  private mannequin = new Mannequin();
  effet?: SceneEffet;
  private boiteEffet?: THREE.Box3;
  enLecture = true;
  vitesse = 1;
  boucle = true;
  halo = true;
  surImage: (t: number, vivantes: number) => void = () => {};

  constructor(private conteneur: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    conteneur.appendChild(this.renderer.domElement);
    eclairer(this.scene, this.renderer);
    this.scene.background = fondEffet('sombre');
    this.mannequin.construire('R15');
    this.mannequin.poser(POSE_REPOS, 0);
    this.mannequin.groupe.position.x = -3.2;
    this.mannequin.groupe.visible = false;
    this.scene.add(this.grille, this.mannequin.groupe);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.renderer.domElement.addEventListener('dblclick', this.recentrer);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.observateur = new ResizeObserver(() => this.redim());
    this.observateur.observe(conteneur);
    this.redim();
    const boucle = (ms: number) => {
      this.raf = requestAnimationFrame(boucle);
      const dt = Math.min((ms - this.dernier) / 1000, 0.1);
      this.dernier = ms;
      this.controls.update(dt);
      const e = this.effet;
      if (e) {
        if (this.enLecture) {
          e.avancer(dt * this.vitesse);
          if (this.boucle && e.temps > e.cycle && e.emetteurs.some((x) => x.r.emission > 0 || !x.r.actif)) e.reinitialiser();
        }
        e.dessiner(this.camera);
        this.surImage(
          e.temps,
          e.emetteurs.reduce((s, x) => s + x.particules.length, 0),
        );
      }
      this.bloom.enabled = this.halo;
      this.composer.render();
    };
    this.raf = requestAnimationFrame(boucle);
  }

  private redim(): void {
    const w = Math.max(1, this.conteneur.clientWidth);
    const h = Math.max(1, this.conteneur.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private recentrer = () => this.cadrer();

  cadrer(): void {
    if (!this.boiteEffet) return;
    const b = this.boiteEffet.clone();
    if (this.mannequin.groupe.visible) b.expandByPoint(new THREE.Vector3(-4, 0, 0)).expandByPoint(new THREE.Vector3(-2.5, 5.5, 0));
    this.controls.target.copy(cadrerCamera(this.camera, b));
    this.controls.update();
  }

  charger(effet: SceneEffet, garderVue: boolean): void {
    const ancien = this.effet;
    if (ancien) {
      this.scene.remove(ancien.groupe);
      ancien.liberer();
    }
    this.effet = effet;
    this.boiteEffet = effet.etendue();
    this.scene.add(effet.groupe);
    if (!garderVue) this.cadrer();
  }

  setFond(f: FondEffet): void {
    this.scene.background = fondEffet(f);
  }
  setGrille(v: boolean): void {
    this.grille.visible = v;
  }
  setPersonnage(v: boolean): void {
    this.mannequin.groupe.visible = v;
  }

  detruire(): void {
    cancelAnimationFrame(this.raf);
    this.observateur.disconnect();
    this.renderer.domElement.removeEventListener('dblclick', this.recentrer);
    this.effet?.liberer();
    this.mannequin.vider();
    this.controls.dispose();
    this.composer.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

const VITESSES = [1, 0.5, 0.25, 0.1];

/** Aperçu d'un effet visuel Roblox (`.model.json` avec ParticleEmitter, Beam, Trail, lumières…). */
export function ApercuEffet({ chemin, projet, onTexte }: { chemin: string; projet: string; onTexte?: () => void }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const vis = useRef<VisionneuseEffet | null>(null);
  const textures = useRef(new Map<string, THREE.Texture | null>());
  const [nom, setNom] = useState('');
  const [erreur, setErreur] = useState('');
  const [stats, setStats] = useState<StatsEffet | null>(null);
  const [lecture, setLecture] = useState(true);
  const [vitesse, setVitesse] = useState(1);
  const [halo, setHalo] = useState(true);
  const [grille, setGrille] = useState(true);
  const [personnage, setPersonnage] = useState(false);
  const [fond, setFond] = useState<FondEffet>('sombre');
  const [mouvement, setMouvement] = useState(false);
  const [aDeclencher, setADeclencher] = useState(false);
  const [vu, setVu] = useState({ t: 0, n: 0 });
  const [avert, setAvert] = useState(true);
  const charge = useRef(false);

  useEffect(() => {
    const v = new VisionneuseEffet(conteneur.current!);
    let dernier = 0;
    v.surImage = (t, n) => {
      const now = performance.now();
      if (now - dernier < 200) return;
      dernier = now;
      setVu({ t, n });
    };
    vis.current = v;
    return () => {
      v.detruire();
      vis.current = null;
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
        const res = lireEffet(r.texte, chemin);
        if ('erreur' in res) {
          setErreur(res.erreur);
          return;
        }
        await chargerTextures(texturesDe(res.racine), projet, textures.current);
        if (mien !== n || !vis.current) return;
        const effet = new SceneEffet(res.racine, textures.current);
        vis.current.charger(effet, charge.current);
        charge.current = true;
        setMouvement(effet.mouvement);
        setADeclencher(effet.emetteurs.some((e) => e.r.emission > 0));
        setErreur('');
        setNom(res.racine.nom);
        setStats(effet.stats());
        setAvert(true);
      } catch (e) {
        if (mien === n) setErreur(messageErreur(e));
      }
    };
    charge.current = false;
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

  const v = vis.current;
  const avertissements = stats?.avertissements ?? [];

  return (
    <div className="apercu3d apercu-anim apercu-effet">
      <div ref={conteneur} className="apercu-scene" />
      <div className="apercu-haut">
        {nom && (
          <span className="anim-titre">
            {nom}{' '}
            <span className="attenue">
              · {tn(stats?.emetteurs.length ?? 0, '1 émetteur', '{n} émetteurs')}
              {stats?.rayons ? ` · ${tn(stats.rayons, '1 rayon', '{n} rayons')}` : ''}
              {stats?.trainees ? ` · ${tn(stats.trainees, '1 traînée', '{n} traînées')}` : ''}
              {stats?.lumieres ? ` · ${tn(stats.lumieres, '1 lumière', '{n} lumières')}` : ''}
            </span>
          </span>
        )}
        <span className="pousse" />
        <div className="apercu-outils">
          <button className="bouton-icone" title={t('Recentrer (double-clic sur la scène)')} onClick={() => v?.cadrer()}>
            <ICible width={16} height={16} />
          </button>
          <button
            className={`bouton-icone ${grille ? 'allume' : ''}`}
            title={t('Grille (1 case = 1 stud)')}
            onClick={() => {
              setGrille(!grille);
              v?.setGrille(!grille);
            }}
          >
            <ISol width={16} height={16} />
          </button>
          <button
            className={`bouton-icone ${personnage ? 'allume' : ''}`}
            title={t('Personnage R15 à côté, pour juger la taille')}
            onClick={() => {
              setPersonnage(!personnage);
              v?.setPersonnage(!personnage);
              v?.cadrer();
            }}
          >
            <IPersonnage width={16} height={16} />
          </button>
          <button
            className={`bouton-icone texte-outil ${halo ? 'allume' : ''}`}
            title={t('Halo lumineux (Bloom de Roblox)')}
            onClick={() => {
              setHalo(!halo);
              if (v) v.halo = !halo;
            }}
          >
            {t('Halo')}
          </button>
          <button
            className={`bouton-icone texte-outil ${mouvement ? 'allume' : ''}`}
            title={t("Fait balayer l'effet en arc (pour voir les traînées)")}
            onClick={() => {
              if (!v?.effet) return;
              v.effet.mouvement = !mouvement;
              v.effet.reinitialiser();
              setMouvement(!mouvement);
            }}
          >
            {t('Mouvement')}
          </button>
          <Choix
            className="apercu-vitesse"
            title={t('Fond')}
            value={fond}
            onChange={(e) => {
              const f = e.target.value as FondEffet;
              setFond(f);
              v?.setFond(f);
            }}
          >
            <option value="ciel">{t('Ciel de Studio')}</option>
            <option value="sombre">{t('Fond sombre')}</option>
            <option value="gris">{t('Fond gris')}</option>
            <option value="clair">{t('Fond clair')}</option>
          </Choix>
          {onTexte && (
            <button className="bouton-icone" title={t('Voir le fichier en texte')} onClick={onTexte}>
              <ICode width={16} height={16} />
            </button>
          )}
        </div>
      </div>

      {erreur && (
        <div className="apercu-message erreur">
          <span>{stats ? t('La nouvelle version a une erreur ({erreur}). La dernière version lisible reste affichée.', { erreur }) : erreur}</span>
        </div>
      )}
      {!erreur && avert && avertissements.length > 0 && (
        <div className="apercu-message liste-problemes">
          <span>
            {avertissements.map((a, i) => (
              <span key={i} className="ligne-probleme">
                {a}
              </span>
            ))}
          </span>
          <button className="bouton-icone" title={t('Fermer')} onClick={() => setAvert(false)}>
            ×
          </button>
        </div>
      )}

      <div className="anim-barre">
        <button
          className="bouton-icone"
          title={lecture ? t('Pause') : t('Lecture')}
          onClick={() => {
            if (v) v.enLecture = !lecture;
            setLecture(!lecture);
          }}
        >
          {lecture ? <IPause width={15} height={15} /> : <ILecture width={15} height={15} />}
        </button>
        <button className="bouton-icone" title={t('Rejouer depuis le début')} onClick={() => v?.effet?.reinitialiser()}>
          <IRestaurer width={15} height={15} />
        </button>
        {aDeclencher && (
          <button
            className="bouton principal bouton-declencher"
            title={t('Relance les émissions EmitCount (comme :Emit() en jeu)')}
            onClick={() => v?.effet?.declencher()}
          >
            {t('Déclencher')}
          </button>
        )}
        <Choix
          className="apercu-vitesse"
          title={t('Vitesse')}
          value={vitesse}
          onChange={(e) => {
            const x = Number(e.target.value);
            setVitesse(x);
            if (v) v.vitesse = x;
          }}
        >
          {VITESSES.map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </Choix>
        <span className="pousse" />
        {!avert && avertissements.length > 0 && (
          <button className="bouton-icone texte-attente" title={t('Revoir les remarques')} onClick={() => setAvert(true)}>
            <IAlerte width={14} height={14} />
          </button>
        )}
        <span className="anim-temps">
          ≈ {vu.t.toFixed(1).replace('.', ',')} s · {tn(vu.n, '1 particule', '{n} particules')}
        </span>
      </div>
    </div>
  );
}
