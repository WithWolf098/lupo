import Choix from './Choix';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { api, messageErreur } from './api';
import { t, tn } from './i18n';
import { ICode, ILecture, IPause, IRestaurer } from './icones';
import { SceneCinematique, cielDegrade, fondu, lireCinematique, plans, type Cinematique } from './cinematiqueRoblox';
import { cadrerCamera } from './effetRoblox';
import { eclairer } from './mannequin';

type Vue = 'film' | 'libre';

class VisionneuseCine {
  renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private libre = new THREE.PerspectiveCamera(50, 1, 0.1, 3000);
  private controls: OrbitControls;
  private observateur: ResizeObserver;
  private raf = 0;
  private dernier = 0;
  private aide?: THREE.CameraHelper;
  private trajet?: THREE.Line;
  sc?: SceneCinematique;
  vue: Vue = 'film';
  temps = 0;
  enLecture = true;
  vitesse = 1;
  /** Rectangle 16:9 du film dans la vue (pour les bandes et le fondu dessinés en HTML). */
  surImage: (t: number, cadre: { x: number; y: number; w: number; h: number }) => void = () => {};

  constructor(private conteneur: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setScissorTest(true);
    conteneur.appendChild(this.renderer.domElement);
    eclairer(this.scene, this.renderer);
    this.controls = new OrbitControls(this.libre, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.observateur = new ResizeObserver(() => this.redim());
    this.observateur.observe(conteneur);
    this.redim();
    const boucle = (ms: number) => {
      this.raf = requestAnimationFrame(boucle);
      const dt = Math.min((ms - this.dernier) / 1000, 0.1);
      this.dernier = ms;
      const sc = this.sc;
      if (!sc) return;
      if (this.enLecture) {
        this.temps += dt * this.vitesse;
        if (this.temps > sc.c.duree) this.temps = 0;
      }
      sc.poser(this.temps);
      this.dessiner();
    };
    this.raf = requestAnimationFrame(boucle);
  }

  private redim(): void {
    const w = Math.max(1, this.conteneur.clientWidth);
    const h = Math.max(1, this.conteneur.clientHeight);
    this.renderer.setSize(w, h, false);
    this.libre.aspect = w / h;
    this.libre.updateProjectionMatrix();
  }

  private dessiner(): void {
    const sc = this.sc!;
    const w = this.conteneur.clientWidth;
    const h = this.conteneur.clientHeight;
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissor(0, 0, w, h);
    this.renderer.setClearColor(0x0d0b09, 1);
    this.renderer.clear();
    if (this.vue === 'film') {
      const fw = Math.min(w, (h * 16) / 9);
      const fh = (fw * 9) / 16;
      const x = (w - fw) / 2;
      const y = (h - fh) / 2;
      this.renderer.setViewport(x, y, fw, fh);
      this.renderer.setScissor(x, y, fw, fh);
      if (this.aide) this.aide.visible = false;
      if (this.trajet) this.trajet.visible = false;
      this.renderer.render(this.scene, sc.camera);
      this.surImage(this.temps, { x, y, w: fw, h: fh });
    } else {
      this.controls.update();
      if (this.aide) {
        this.aide.visible = true;
        this.aide.update();
      }
      if (this.trajet) this.trajet.visible = true;
      sc.dessinerEffets(this.libre);
      this.renderer.render(this.scene, this.libre);
      sc.dessinerEffets(sc.camera);
      this.surImage(this.temps, { x: 0, y: 0, w: 0, h: 0 });
    }
  }

  charger(sc: SceneCinematique, garderTemps: boolean): void {
    if (this.sc) {
      this.scene.remove(this.sc.groupe);
      this.sc.liberer();
    }
    if (this.aide) {
      this.scene.remove(this.aide);
      this.aide.dispose();
    }
    if (this.trajet) {
      this.scene.remove(this.trajet);
      this.trajet.geometry.dispose();
    }
    this.sc = sc;
    this.scene.background = cielDegrade(sc.c.ciel);
    this.scene.add(sc.groupe);
    this.aide = new THREE.CameraHelper(sc.camera);
    this.trajet = new THREE.Line(new THREE.BufferGeometry().setFromPoints(sc.trajetCamera()), new THREE.LineBasicMaterial({ color: 0xeb9a45 }));
    this.scene.add(this.aide, this.trajet);
    if (!garderTemps) {
      this.temps = 0;
      this.controls.target.copy(cadrerCamera(this.libre, sc.boite(), new THREE.Vector3(0.6, 0.9, 1)));
    } else this.temps = Math.min(this.temps, sc.c.duree);
  }

  detruire(): void {
    cancelAnimationFrame(this.raf);
    this.observateur.disconnect();
    this.sc?.liberer();
    this.controls.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

const VITESSES = [1, 0.5, 0.25];
const sec = (t: number) => `${t.toFixed(2).replace('.', ',')} s`;

/** Aperçu d'une cinématique `.cine.json` : vue « Film » (16:9, caméra du film) ou vue libre autour de l'action. */
export function ApercuCinematique({ chemin, projet, onTexte }: { chemin: string; projet: string; onTexte?: () => void }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const vis = useRef<VisionneuseCine | null>(null);
  const [cine, setCine] = useState<Cinematique | null>(null);
  const [erreur, setErreur] = useState('');
  const [avert, setAvert] = useState<string[]>([]);
  const [vue, setVue] = useState<Vue>('film');
  const [lecture, setLecture] = useState(true);
  const [vitesse, setVitesse] = useState(1);
  const [temps, setTemps] = useState(0);
  const [cadre, setCadre] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const charge = useRef(false);

  useEffect(() => {
    const v = new VisionneuseCine(conteneur.current!);
    let dernier = 0;
    v.surImage = (t, c) => {
      const now = performance.now();
      if (now - dernier < 33) return;
      dernier = now;
      setTemps(t);
      setCadre((a) => (a.x === c.x && a.y === c.y && a.w === c.w && a.h === c.h ? a : c));
    };
    vis.current = v;
    return () => {
      v.detruire();
      vis.current = null;
    };
  }, []);

  useEffect(() => {
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const lire = async () => {
      const mien = ++n;
      try {
        const r = await api.lireFichier(chemin);
        if (mien !== n) return;
        if ('binaire' in r) throw new Error(t('Fichier binaire.'));
        const res = lireCinematique(r.texte);
        if ('erreur' in res) {
          setErreur(res.erreur);
          return;
        }
        const sc = new SceneCinematique(res.cine);
        await sc.charger(projet, async (f) => {
          try {
            const x = await api.lireFichier(f);
            return 'binaire' in x ? null : x.texte;
          } catch {
            return null;
          }
        });
        if (mien !== n || !vis.current) return;
        vis.current.charger(sc, charge.current);
        charge.current = true;
        setCine(res.cine);
        setAvert([...res.avertissements, ...sc.avertissements]);
        setErreur('');
      } catch (e) {
        if (mien === n) setErreur(messageErreur(e));
      }
    };
    charge.current = false;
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
  }, [chemin, projet]);

  const v = vis.current;
  const duree = cine?.duree ?? 1;
  const lesPlans = cine ? plans(cine) : [];
  const planActuel = [...lesPlans].reverse().find((p) => p.t <= temps + 1e-6);
  const voile = cine ? fondu(cine, temps) : { force: 0, couleur: '#000' };
  const pc = (t: number) => `${Math.min(100, Math.max(0, (t / duree) * 100))}%`;
  const aller = (t: number) => {
    if (!v) return;
    v.temps = Math.min(duree, Math.max(0, t));
    v.enLecture = false;
    setLecture(false);
    setTemps(v.temps);
  };

  return (
    <div className="apercu3d apercu-anim apercu-cine">
      <div ref={conteneur} className="apercu-scene" />
      {vue === 'film' && cadre.w > 0 && (
        <div className="cine-cadre" style={{ left: cadre.x, bottom: cadre.y, width: cadre.w, height: cadre.h }}>
          {cine?.bandes && (
            <>
              <span className="cine-bande haut" />
              <span className="cine-bande bas" />
            </>
          )}
          {voile.force > 0 && <span className="cine-voile" style={{ background: voile.couleur, opacity: voile.force }} />}
        </div>
      )}
      <div className="apercu-haut">
        {cine && (
          <span className="anim-titre">
            {cine.nom ?? t('Cinématique')}{' '}
            <span className="attenue">
              · {sec(duree)} · {tn(lesPlans.length, '{n} plan', '{n} plans')}
              {planActuel ? ` · ${planActuel.nom}` : ''}
            </span>
          </span>
        )}
        <span className="pousse" />
        <div className="segments">
          <button
            className={vue === 'film' ? 'actif' : ''}
            title={t('Le film, vu par sa caméra (16:9)')}
            onClick={() => {
              setVue('film');
              if (v) v.vue = 'film';
            }}
          >
            {t('Film')}
          </button>
          <button
            className={vue === 'libre' ? 'actif' : ''}
            title={t("Vue libre autour de l'action : caméra du film et son trajet")}
            onClick={() => {
              setVue('libre');
              if (v) v.vue = 'libre';
            }}
          >
            {t('Vue libre')}
          </button>
        </div>
        {onTexte && (
          <div className="apercu-outils">
            <button className="bouton-icone" title={t('Voir le fichier en texte')} onClick={onTexte}>
              <ICode width={16} height={16} />
            </button>
          </div>
        )}
      </div>

      {erreur && (
        <div className="apercu-message erreur">
          <span>{cine ? t('La nouvelle version a une erreur ({erreur}). La dernière version lisible reste affichée.', { erreur }) : erreur}</span>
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

      {cine && (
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
          <button
            className="bouton-icone"
            title={t('Revenir au début')}
            onClick={() => {
              if (v) v.temps = 0;
            }}
          >
            <IRestaurer width={15} height={15} />
          </button>
          <div className="anim-piste cine-piste">
            {(cine.arrets ?? []).map((a, i) => (
              <span
                key={`a${i}`}
                className="cine-zone arret"
                title={t('Arrêt sur image ({duree})', { duree: sec(a.duree) })}
                style={{ left: pc(a.t), width: `calc(${pc(a.duree)} + 2px)` }}
              />
            ))}
            {(cine.ralentis ?? []).map((r, i) => (
              <span
                key={`r${i}`}
                className="cine-zone ralenti"
                title={t('Ralenti ×{vitesse}', { vitesse: r.vitesse })}
                style={{ left: pc(r.debut), width: pc(r.fin - r.debut) }}
              />
            ))}
            {lesPlans.slice(1).map((p, i) => (
              <span key={`p${i}`} className="cine-coupe" title={p.nom} style={{ left: pc(p.t) }} onClick={() => aller(p.t)} />
            ))}
            {(cine.marqueurs ?? []).map((m, i) => (
              <span key={`m${i}`} className="anim-cle cine-marqueur" title={m.nom} style={{ left: pc(m.t) }} onClick={() => aller(m.t)} />
            ))}
            <input
              type="range"
              min={0}
              max={duree}
              step={1 / 60}
              value={temps}
              aria-label={t('Instant du film')}
              onChange={(e) => aller(Number(e.target.value))}
            />
          </div>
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
          <span className="anim-temps">
            {sec(temps)} / {sec(duree)}
          </span>
        </div>
      )}
    </div>
  );
}
