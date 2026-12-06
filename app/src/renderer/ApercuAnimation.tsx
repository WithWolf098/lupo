import Choix from './Choix';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { ICible, ICoche, ILecture, INuageEnvoi, IPause, ISol, IX } from './icones';
import { empreinte, lireAnimation, versRoblox, type AnimationLupo } from './animationRoblox';
import { Mannequin, eclairer } from './mannequin';

type EtatEnvoi =
  | { etat: 'choix'; groupe: { id: string; nom?: string } }
  | { etat: 'cours'; texte: string }
  | { etat: 'ok'; texte: string }
  | { etat: 'erreur'; texte: string };

/** Images par seconde de la barre « image par image » (celle de l'éditeur d'animations de Roblox). */
const IPS = 30;
/** Devant du personnage = -Z (Roblox) : on le regarde de face, un peu de côté et au-dessus. */
const DIRECTION_VUE = new THREE.Vector3(0.7, 0.4, -1.2).normalize();

/** La scène : un mannequin arrondi sans visage (bande sombre pour le regard) qui rejoue une animation. */
class VisionneuseAnimation {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.05, 500);
  private controls: OrbitControls;
  private observateur: ResizeObserver;
  private raf = 0;
  private besoin = true;
  private dernier = 0;
  private grille = new THREE.GridHelper(12, 12, 0x4a4239, 0x2b2621);
  private mannequin = new Mannequin();

  anim?: AnimationLupo;
  temps = 0;
  enLecture = true;
  vitesse = 1;
  /** Appelé à chaque image jouée (barre de temps) et en fin d'animation sans boucle. */
  surTemps: (t: number, fini: boolean) => void = () => {};

  constructor(private conteneur: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    conteneur.appendChild(this.renderer.domElement);

    eclairer(this.scene, this.renderer);
    this.scene.add(this.grille, this.mannequin.groupe, this.mannequin.trajets);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02; // la caméra reste au-dessus du sol
    this.controls.minDistance = 2;
    this.controls.maxDistance = 60;
    this.controls.addEventListener('change', () => (this.besoin = true));
    this.renderer.domElement.addEventListener('dblclick', this.recentrer);

    this.observateur = new ResizeObserver(() => this.redim());
    this.observateur.observe(conteneur);
    this.redim();
    this.cadrer();

    const boucle = (ms: number) => {
      this.raf = requestAnimationFrame(boucle);
      const dt = Math.min((ms - this.dernier) / 1000, 0.1);
      this.dernier = ms;
      const bouge = this.controls.update(dt);
      if (this.enLecture && this.anim) {
        const duree = this.anim.duree ?? 1;
        let t = this.temps + dt * this.vitesse;
        let fini = false;
        if (t >= duree) {
          if (this.anim.boucle) t %= duree;
          else {
            t = duree;
            fini = true;
            this.enLecture = false;
          }
        }
        this.temps = t;
        this.appliquer();
        this.surTemps(t, fini);
      }
      if (bouge || this.besoin) {
        this.renderer.render(this.scene, this.camera);
        this.besoin = false;
      }
    };
    this.raf = requestAnimationFrame(boucle);
  }

  private redim(): void {
    const w = Math.max(1, this.conteneur.clientWidth);
    const h = Math.max(1, this.conteneur.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.besoin = true;
  }

  private recentrer = () => this.cadrer();

  cadrer(): void {
    const haut = this.mannequin.squelette?.type === 'R6' ? 5 : 5.3;
    const cible = new THREE.Vector3(0, haut / 2, 0);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const distance = Math.max((haut * 0.75) / tv, ((haut * 0.75) / (tv * Math.min(this.camera.aspect, 1.6))) * 0.62);
    this.camera.position.copy(cible).addScaledVector(DIRECTION_VUE, distance * 1.1);
    this.controls.target.copy(cible);
    this.controls.update();
    this.besoin = true;
  }

  setGrille(v: boolean): void {
    this.grille.visible = v;
    this.besoin = true;
  }

  setTrajets(v: boolean): void {
    this.mannequin.trajets.visible = v;
    this.besoin = true;
  }

  /** Charge (ou recharge) une animation ; `garderTemps` = on ne revient pas au début. */
  charger(anim: AnimationLupo, garderTemps: boolean): void {
    if (this.mannequin.squelette?.type !== anim.rig) {
      this.mannequin.construire(anim.rig);
      this.cadrer();
    }
    this.anim = anim;
    const duree = anim.duree ?? 1;
    this.temps = garderTemps ? Math.min(this.temps, duree) : 0;
    this.mannequin.calculerTrajets(anim);
    this.appliquer();
  }

  /** Pose le mannequin à l'instant `temps`. */
  appliquer(): void {
    if (!this.anim) return;
    this.mannequin.poser(this.anim, this.temps);
    this.besoin = true;
  }

  detruire(): void {
    cancelAnimationFrame(this.raf);
    this.observateur.disconnect();
    this.renderer.domElement.removeEventListener('dblclick', this.recentrer);
    this.mannequin.vider();
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

const VITESSES = [1, 0.5, 0.25, 0.1];
const secondes = (t: number) => `${t.toFixed(2).replace('.', ',')} s`;

/** Aperçu d'une animation de personnage (`.anim.json`) : mannequin R6/R15, lecture, vitesses, image par image. */
export function ApercuAnimation({ chemin }: { chemin: string }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const vis = useRef<VisionneuseAnimation | null>(null);
  const [anim, setAnim] = useState<AnimationLupo | null>(null);
  const [erreur, setErreur] = useState('');
  const [temps, setTemps] = useState(0);
  const [lecture, setLecture] = useState(true);
  const [vitesse, setVitesse] = useState(1);
  const [grille, setGrille] = useState(true);
  const [trajets, setTrajets] = useState(false);
  const [envoi, setEnvoi] = useState<EtatEnvoi | null>(null);
  const [copie, setCopie] = useState(false);
  const premier = useRef(true);

  // Étapes de la publication (fabrication par Lune, envoi, traitement par Roblox).
  useEffect(
    () =>
      api.surEtapeRoblox((c, texte) => {
        if (c === chemin) setEnvoi((e) => (e?.etat === 'cours' ? { etat: 'cours', texte } : e));
      }),
    [chemin],
  );

  async function mettreEnJeu(pourGroupe: boolean | null) {
    if (!anim) return;
    if (pourGroupe === null) {
      const infos = await api.infosAnimationRoblox();
      if (!infos.cleDefinie && !infos.groupe) {
        setEnvoi({
          etat: 'erreur',
          texte: t('Pour publier sur Roblox : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API (permission « Assets » en écriture).'),
        });
        return;
      }
      if (infos.groupe) {
        setEnvoi({ etat: 'choix', groupe: infos.groupe });
        return;
      }
      pourGroupe = false;
    }
    setEnvoi({ etat: 'cours', texte: t('Préparation…') });
    try {
      const donnees = versRoblox(anim);
      const r = await api.mettreAnimationEnJeu(chemin, donnees, empreinte(donnees), pourGroupe);
      setEnvoi({
        etat: 'ok',
        texte: t('Publiée sur Roblox{pour} · rbxassetid://{id} (noté dans le fichier pour l’agent)', {
          pour: r.groupe ? ' ' + t('pour {nom}', { nom: r.groupe.nom ?? t('le groupe {id}', { id: r.groupe.id }) }) : '',
          id: r.assetId,
        }),
      });
    } catch (e) {
      setEnvoi({ etat: 'erreur', texte: messageErreur(e) });
    }
  }

  function copierId(id: string) {
    void navigator.clipboard.writeText(`rbxassetid://${id}`);
    setCopie(true);
    setTimeout(() => setCopie(false), 1500);
  }

  useEffect(() => {
    const v = new VisionneuseAnimation(conteneur.current!);
    v.surTemps = (t, fini) => {
      setTemps(t);
      if (fini) setLecture(false);
    };
    vis.current = v;
    return () => {
      v.detruire();
      vis.current = null;
    };
  }, []);

  // Lit le fichier, et le relit quand il change sur le disque (l'agent le réécrit) sans revenir au début.
  useEffect(() => {
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const lire = async () => {
      const mien = ++n;
      try {
        const r = await api.lireFichier(chemin);
        if (mien !== n) return;
        if ('binaire' in r) throw new Error(t('Fichier binaire.'));
        const res = lireAnimation(r.texte);
        if ('erreur' in res) {
          setErreur(res.erreur);
          return;
        }
        setErreur('');
        setAnim(res.animation);
        vis.current?.charger(res.animation, !premier.current);
        if (premier.current) {
          premier.current = false;
          setTemps(0);
        }
      } catch (e) {
        if (mien === n) setErreur(messageErreur(e));
      }
    };
    premier.current = true;
    void lire();
    const off = api.surFichiersChanges((liste) => {
      if (!liste.some((c) => c.toLowerCase() === chemin.toLowerCase())) return;
      clearTimeout(minuteur);
      minuteur = setTimeout(() => void lire(), 300);
    });
    return () => {
      clearTimeout(minuteur);
      off();
    };
  }, [chemin]);

  const duree = anim?.duree ?? 1;
  const nbImages = Math.max(1, Math.round(duree * IPS));
  const image = Math.min(nbImages, Math.round(temps * IPS) + 1);

  function aller(t: number) {
    const v = vis.current;
    if (!v) return;
    v.temps = Math.min(Math.max(t, 0), duree);
    v.appliquer();
    setTemps(v.temps);
  }
  function basculer(l: boolean) {
    const v = vis.current;
    if (!v) return;
    if (l && !v.anim?.boucle && v.temps >= duree) v.temps = 0; // relancer une animation finie
    v.enLecture = l;
    setLecture(l);
  }
  function pas(d: number) {
    basculer(false);
    // Reste sur une image entière (arrondie), pour que « précédente / suivante » soit prévisible.
    aller((Math.round(temps * IPS) + d) / IPS);
  }

  return (
    <div className="apercu3d apercu-anim">
      <div ref={conteneur} className="apercu-scene" />

      <div className="apercu-haut">
        {anim && (
          <span className="anim-titre">
            {anim.nom ?? t('Animation')}{' '}
            <span className="attenue">
              · {anim.rig} · {secondes(duree)}
              {anim.boucle ? t(' · en boucle') : ''}
            </span>
          </span>
        )}
        <span className="pousse" />
        <div className="apercu-outils">
          <button className="bouton-icone" title={t('Recentrer (double-clic sur la scène)')} onClick={() => vis.current?.cadrer()}>
            <ICible width={16} height={16} />
          </button>
          <button
            className={`bouton-icone ${grille ? 'allume' : ''}`}
            title={t('Grille')}
            onClick={() => {
              setGrille(!grille);
              vis.current?.setGrille(!grille);
            }}
          >
            <ISol width={16} height={16} />
          </button>
          <button
            className={`bouton-icone texte-outil ${trajets ? 'allume' : ''}`}
            title={t('Trace le chemin des mains et des pieds')}
            onClick={() => {
              setTrajets(!trajets);
              vis.current?.setTrajets(!trajets);
            }}
          >
            {t('Trajectoires')}
          </button>
          <Choix
            className="apercu-vitesse"
            title={t('Vitesse de lecture')}
            value={vitesse}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVitesse(v);
              if (vis.current) vis.current.vitesse = v;
            }}
          >
            {VITESSES.map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </Choix>
        </div>
        {anim && (
          <button
            className="bouton principal bouton-en-jeu"
            disabled={envoi?.etat === 'cours'}
            title={t("Fabrique la vraie animation Roblox et la publie sur ton compte (Open Cloud). Son id est noté dans le fichier pour l'agent.")}
            onClick={() => void mettreEnJeu(null)}
          >
            <INuageEnvoi width={15} height={15} />
            {anim.roblox && anim.roblox.empreinte === empreinte(versRoblox(anim)) ? t('Republier') : t('Mettre en jeu')}
          </button>
        )}
      </div>

      {erreur && (
        <div className="apercu-message erreur">
          <span>{erreur}</span>
        </div>
      )}

      {!erreur && envoi && (
        <div className={`apercu-message ${envoi.etat === 'erreur' ? 'erreur' : envoi.etat === 'ok' ? 'ok' : ''}`}>
          {envoi.etat === 'ok' && <ICoche width={14} height={14} />}
          {envoi.etat === 'choix' ? (
            <>
              <span>{t('Publier l’animation pour qui ? Elle doit appartenir au propriétaire du jeu.')}</span>
              <button className="bouton" onClick={() => void mettreEnJeu(false)}>
                {t('Mon compte')}
              </button>
              <button className="bouton" onClick={() => void mettreEnJeu(true)}>
                {envoi.groupe.nom ?? t('Groupe {id}', { id: envoi.groupe.id })}
              </button>
            </>
          ) : (
            <span>{envoi.etat === 'cours' ? `✻ ${envoi.texte}` : envoi.texte}</span>
          )}
          {envoi.etat !== 'cours' && (
            <button className="bouton-icone" title={t('Fermer')} onClick={() => setEnvoi(null)}>
              <IX width={12} height={12} />
            </button>
          )}
        </div>
      )}

      {!erreur && !envoi && anim?.roblox && (
        <div className="apercu-message ok">
          <ICoche width={14} height={14} />
          <span>
            <strong>{t('En jeu')}</strong> · <code>rbxassetid://{anim.roblox.assetId}</code>
            {anim.roblox.empreinte !== empreinte(versRoblox(anim)) && (
              <span className="attente-texte"> {t('· modifiée depuis : clique « Mettre en jeu » pour publier la nouvelle version')}</span>
            )}
          </span>
          <button className="bouton" onClick={() => copierId(anim.roblox!.assetId)}>
            {copie ? t('Copié') : t('Copier l’id')}
          </button>
        </div>
      )}

      {anim && (
        <div className="anim-barre">
          <button className="bouton-icone" title={t('Image précédente')} onClick={() => pas(-1)}>
            ‹
          </button>
          <button className="bouton-icone" title={lecture ? t('Pause') : t('Lecture')} onClick={() => basculer(!lecture)}>
            {lecture ? <IPause width={15} height={15} /> : <ILecture width={15} height={15} />}
          </button>
          <button className="bouton-icone" title={t('Image suivante')} onClick={() => pas(1)}>
            ›
          </button>
          <div className="anim-piste">
            {anim.keyframes.map((k, i) => (
              <span
                key={i}
                className="anim-cle"
                title={k.marqueur ?? t('Keyframe à {t}', { t: secondes(k.t) })}
                style={{ left: `${Math.min(100, (k.t / duree) * 100)}%` }}
              />
            ))}
            <input
              type="range"
              min={0}
              max={duree}
              step={1 / IPS}
              value={temps}
              aria-label={t("Position dans l'animation")}
              onChange={(e) => {
                basculer(false);
                aller(Number(e.target.value));
              }}
            />
          </div>
          <span className="anim-temps">
            {secondes(temps)} · {t('image {i}/{n}', { i: image, n: nbImages })}
          </span>
        </div>
      )}
    </div>
  );
}
