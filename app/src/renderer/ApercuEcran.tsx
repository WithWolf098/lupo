import Choix from './Choix';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FichierSons } from '../shared/api';
import { api, messageErreur } from './api';
import { magasinDe, nomAgent } from './agents';
import { modifierEcran, type Modification } from './editionEcran';
import { IAlerte, ICode, IListe, ILecture, IOeil, IPause, IRestaurer, IX } from './icones';
import { InspecteurEcran } from './InspecteurEcran';
import {
  actionsDuClic,
  cheminDe,
  combiner,
  DUREE_SURVOL,
  effetClic,
  effetSurvol,
  estDesactive,
  jouerSonBouton,
  reglagesDe,
  visibilitesEtats,
} from './interactionsEcran';
import { agentPourDemande } from './TableauJeu';
import { animActive, avancerAnim, ecranAnime, evenementAnim, lireAnimations, MOTEUR_ANIM, remettreAnim } from './animEcran';
import { t, tn } from './i18n';
import {
  APPAREILS,
  appareilDe,
  appareilParDefaut,
  chargerImages,
  chargerPolices,
  defilantSous,
  dessinerEcran,
  imagesDe,
  lireEcran,
  objetSous,
  objetEditableSous,
  bordAppareil,
  type EffetVisuel,
  type Appareil,
  type GenreAppareil,
  type NoeudUi,
  type ResultatDessin,
} from './ecranRoblox';

const GENRES: { id: GenreAppareil; nom: string }[] = [
  { id: 'ordinateur', nom: 'Ordinateur' },
  { id: 'telephone', nom: 'Téléphone' },
  { id: 'tablette', nom: 'Tablette' },
];

// Choix gardés d'une ouverture à l'autre (confort seulement : tout marche sans).
const lire = (k: string) => {
  try {
    return localStorage.getItem(`lupo.ecran.${k}`) ?? undefined;
  } catch {
    return undefined;
  }
};
const ecrire = (k: string, v: string) => {
  try {
    localStorage.setItem(`lupo.ecran.${k}`, v);
  } catch {
    /* stockage indisponible */
  }
};

function appareilInitial(): Appareil {
  const genre = (lire('genre') as GenreAppareil | undefined) ?? 'telephone';
  const a = APPAREILS.find((x) => x.id === lire(`appareil.${genre}`) && x.genre === genre);
  return a ?? appareilParDefaut(GENRES.some((g) => g.id === genre) ? genre : 'telephone');
}

/** Aperçu d'un écran Roblox (`.model.json`) dans un téléphone, une tablette ou un ordinateur simulé. */
export function ApercuEcran({ chemin, projet, onTexte }: { chemin: string; projet: string; onTexte?: () => void }) {
  const zone = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [racine, setRacine] = useState<NoeudUi | null>(null);
  const [erreur, setErreur] = useState('');
  const [appareil, setAppareil] = useState<Appareil>(appareilInitial);
  const [tactile, setTactile] = useState(lire('tactile') !== '0');
  const [barre, setBarre] = useState(lire('barre') !== '0');
  const [fond, setFond] = useState<'jeu' | 'gris' | 'clair'>((lire('fond') as 'jeu' | 'gris' | 'clair') ?? 'jeu');
  const [forces, setForces] = useState<Map<string, boolean>>(new Map());
  const [defilement, setDefilement] = useState<Map<string, { x: number; y: number }>>(new Map());
  const [survol, setSurvol] = useState<string>();
  const [appui, setAppui] = useState<string>();
  const [panneau, setPanneau] = useState<'calques' | 'problemes' | null>(null);
  const [resultat, setResultat] = useState<ResultatDessin | null>(null);
  const [taille, setTaille] = useState({ w: 0, h: 0 });
  const [pret, setPret] = useState(0);
  const images = useRef(new Map<string, CanvasImageSource | null>());
  const echelle = useRef(1);
  // Interactions : sons de l'onglet Sons, animations en cours, Alt + clic.
  const [sons, setSons] = useState<FichierSons | null>(null);
  const [effets, setEffets] = useState<Map<string, EffetVisuel>>(new Map());
  const clics = useRef(new Map<string, number>());
  const survols = useRef(new Map<string, { debut: number; entre: boolean; depart: number }>());
  const boucle = useRef(0);
  const [alt, setAlt] = useState(false);
  const [survolEdition, setSurvolEdition] = useState<string>();
  const [choisi, setChoisi] = useState<{ id: string; chemin: string } | null>(null);
  const [note, setNote] = useState('');
  const appuiRef = useRef<string | undefined>(undefined);
  const minuteurNote = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Lecture du fichier, relue quand l'agent le réécrit. Une version cassée garde l'ancienne à l'écran.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const charger = async () => {
      const mien = ++n;
      try {
        const r = await api.lireFichier(chemin);
        if (mien !== n) return;
        if ('binaire' in r) throw new Error('Fichier binaire.');
        const res = lireEcran(r.texte, chemin);
        if ('erreur' in res) {
          setErreur(res.erreur);
          return;
        }
        await chargerPolices(res.racine);
        await chargerImages(imagesDe(res.racine), projet, images.current);
        if (mien !== n) return;
        setErreur('');
        setRacine(res.racine);
        setPret((x) => x + 1);
      } catch (e) {
        if (mien === n) setErreur(messageErreur(e));
      }
    };
    void charger();
    const off = api.surFichiersChanges((liste) => {
      if (!liste.some((c) => c.toLowerCase() === chemin.toLowerCase())) return;
      clearTimeout(t);
      t = setTimeout(() => void charger(), 300);
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, [chemin, projet]);

  // Sons de l'onglet Sons (actions nommées que les boutons peuvent jouer), relus quand le fichier change.
  useEffect(() => {
    let fichier: string | null = null;
    const charger = () =>
      api
        .etatSons(projet)
        .then((e) => {
          fichier = e.fichier;
          setSons(e.sons);
        })
        .catch(() => setSons(null));
    void charger();
    return api.surFichiersChanges((liste) => {
      const f = fichier?.toLowerCase();
      if (f && liste.some((c) => c.replace(/\\/g, '/').toLowerCase().endsWith(f))) void charger();
    });
  }, [projet]);

  // Touche Alt : mode réglage (contour en pointillés sur l'objet survolé). Échap ferme le panneau.
  useEffect(() => {
    const bas = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault();
        setAlt(true);
      }
      if (e.key === 'Escape') setChoisi(null);
    };
    const haut = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault();
        setAlt(false);
        setSurvolEdition(undefined);
      }
    };
    const perdu = () => setAlt(false);
    window.addEventListener('keydown', bas);
    window.addEventListener('keyup', haut);
    window.addEventListener('blur', perdu);
    return () => {
      window.removeEventListener('keydown', bas);
      window.removeEventListener('keyup', haut);
      window.removeEventListener('blur', perdu);
    };
  }, []);

  const noeuds = useMemo(() => {
    const m = new Map<string, NoeudUi>();
    const parcourir = (n: NoeudUi) => {
      m.set(n.id, n);
      n.enfants.forEach(parcourir);
    };
    if (racine) parcourir(racine);
    return m;
  }, [racine]);

  // Objet choisi : retrouvé par son chemin si le fichier a bougé (les ids sont des index d'enfants).
  const noeudChoisi = useMemo(() => {
    if (!choisi) return undefined;
    const n = noeuds.get(choisi.id);
    if (n && cheminDe(n) === choisi.chemin) return n;
    return [...noeuds.values()].find((x) => cheminDe(x) === choisi.chemin) ?? n;
  }, [choisi, noeuds]);

  /** Calcule les animations du moment et relance l'image suivante tant qu'il en reste. */
  const animer = useCallback(() => {
    cancelAnimationFrame(boucle.current);
    const image = () => {
      const now = performance.now() / 1000;
      const m = new Map<string, EffetVisuel>();
      let actif = false;
      for (const id of new Set([...clics.current.keys(), ...survols.current.keys()])) {
        const n = noeuds.get(id);
        if (!n) continue;
        const r = reglagesDe(n);
        let es: EffetVisuel | null = null;
        const s = survols.current.get(id);
        if (s) {
          const p = Math.min(1, (now - s.debut) / DUREE_SURVOL);
          es = effetSurvol(r, s.entre ? s.depart + (1 - s.depart) * p : s.depart * (1 - p));
          if (p < 1) actif = true;
          else if (!s.entre) survols.current.delete(id);
        }
        let ec: EffetVisuel | null = null;
        const c = clics.current.get(id);
        if (c !== undefined) {
          ec = effetClic(r, now - c);
          if (ec) actif = true;
          else clics.current.delete(id);
        }
        const e = combiner(es, ec);
        if (e) m.set(id, e);
      }
      setEffets(m);
      if (actif) boucle.current = requestAnimationFrame(image);
    };
    image();
  }, [noeuds]);
  useEffect(() => () => cancelAnimationFrame(boucle.current), []);

  // ---------- Animations LupoClips (même moteur que le module AnimLupo du jeu) ----------
  const anim = useMemo(() => (racine ? lireAnimations(racine) : null), [racine]);
  const [imageAnim, setImageAnim] = useState(0);
  const boucleAnim = useRef(0);
  const visiblesAnim = useRef(new Set<string>());
  const survolsAnim = useRef(new Set<string>());
  const [pauseAnim, setPauseAnim] = useState(false);
  const pauseRef = useRef(false);
  const tempsAnim = useRef(0);
  /** Longueur du curseur de temps : fin du plus long clip, ou 2 tours des boucles (8 s au plus). */
  const dureeAnim = useMemo(() => {
    if (!anim) return 0;
    let d = 0;
    for (const b of anim.branches) {
      const t = MOTEUR_ANIM.dureeTotale(b.clip, b.nbCibles);
      d = Math.max(d, t >= 0 ? t : b.clip.delai + 2 * (b.clip.duree + b.clip.pause));
    }
    return Math.min(8, Math.max(1, d));
  }, [anim]);

  /** Fait tourner les animations tant qu'il en reste une en cours (une image = un nouveau dessin). */
  const lancerAnim = useCallback(() => {
    if (!anim) return;
    cancelAnimationFrame(boucleAnim.current);
    let avant = performance.now();
    const image = () => {
      const maintenant = performance.now();
      const dt = Math.min(0.1, (maintenant - avant) / 1000);
      avant = maintenant;
      if (pauseRef.current) return;
      tempsAnim.current += dt;
      if (avancerAnim(anim, dt)) setImageAnim((x) => x + 1);
      if (animActive(anim)) boucleAnim.current = requestAnimationFrame(image);
    };
    setImageAnim((x) => x + 1);
    boucleAnim.current = requestAnimationFrame(image);
  }, [anim]);
  useEffect(() => () => cancelAnimationFrame(boucleAnim.current), []);

  useEffect(() => {
    visiblesAnim.current = new Set();
    survolsAnim.current = new Set();
    tempsAnim.current = 0;
    if (anim?.erreurs.length) signaler(t('Animations : {e}', { e: anim.erreurs[0] }));
  }, [anim]);

  // Objet porteur d'animations qui devient visible (écran chargé, menu ouvert) : ses clips « ouverture » / « boucle » partent.
  useEffect(() => {
    if (!anim?.porteurs.size || !racine) return;
    const visible = (n: NoeudUi) => {
      for (let x: NoeudUi | undefined = n; x; x = x.parent) {
        if (x === racine) return true;
        const champ = x.classe === 'ScreenGui' ? 'Enabled' : 'Visible';
        const brut = x.p[champ];
        const v = brut && typeof brut === 'object' && !Array.isArray(brut) ? Object.values(brut)[0] : brut;
        if (!(forces.get(x.id) ?? v !== false)) return false;
      }
      return true;
    };
    const maintenant = new Set<string>();
    let part = false;
    for (const id of anim.porteurs) {
      const n = noeuds.get(id);
      if (!n || !visible(n)) continue;
      maintenant.add(id);
      if (!visiblesAnim.current.has(id) && evenementAnim(anim, id, 'montre')) part = true;
    }
    visiblesAnim.current = maintenant;
    if (part) lancerAnim();
  }, [anim, forces, noeuds, racine, lancerAnim]);

  /** Pause / reprise des animations. */
  function basculerPause() {
    pauseRef.current = !pauseRef.current;
    setPauseAnim(pauseRef.current);
    if (!pauseRef.current && anim) {
      lancerAnim();
    }
  }

  /** Curseur de temps : rejoue depuis le début jusqu'à `t` (pas de 1/60 s, comme le jeu), puis reste en pause. */
  function allerA(t: number) {
    if (!anim) return;
    cancelAnimationFrame(boucleAnim.current);
    pauseRef.current = true;
    setPauseAnim(true);
    remettreAnim(anim);
    for (const id of visiblesAnim.current) evenementAnim(anim, id, 'montre');
    for (let x = 0; x + 1 / 120 < t; x += 1 / 60) avancerAnim(anim, 1 / 60);
    tempsAnim.current = t;
    setImageAnim((x) => x + 1);
  }

  /** Survol pour les clips « survol » : l'objet sous la souris et tous ses parents. */
  function survolAnim(id: string | undefined) {
    if (!anim?.porteurs.size) return;
    const chaine = new Set<string>();
    for (let x = id ? noeuds.get(id) : undefined; x; x = x.parent) if (anim.porteurs.has(x.id)) chaine.add(x.id);
    let part = false;
    for (const p of chaine) if (!survolsAnim.current.has(p) && evenementAnim(anim, p, 'entre')) part = true;
    for (const p of survolsAnim.current) if (!chaine.has(p) && evenementAnim(anim, p, 'sort')) part = true;
    survolsAnim.current = chaine;
    if (part) lancerAnim();
  }

  /** Survol d'un bouton (animation « au survol », qui repart d'où elle en était). */
  function changerSurvol(nouveau: string | undefined) {
    if (nouveau === survol) return;
    const now = performance.now() / 1000;
    const avancement = (id: string) => {
      const s = survols.current.get(id);
      if (!s) return 0;
      const p = Math.min(1, (now - s.debut) / DUREE_SURVOL);
      return s.entre ? s.depart + (1 - s.depart) * p : s.depart * (1 - p);
    };
    if (survol) survols.current.set(survol, { debut: now, entre: false, depart: avancement(survol) });
    if (nouveau) survols.current.set(nouveau, { debut: now, entre: true, depart: avancement(nouveau) });
    setSurvol(nouveau);
    animer();
  }

  /**
   * Alt + clic : un objet dans un bouton (texte, fond d'un bouton dessiné) choisit d'abord le bouton entier (son, animation,
   * état) ; un 2e Alt + clic quand le bouton est déjà choisi va sur l'objet lui-même.
   */
  function cibleEdition(id: string | undefined): NoeudUi | undefined {
    const n = id ? noeuds.get(id) : undefined;
    let bouton: NoeudUi | undefined;
    for (let x = n?.parent; x; x = x.parent) if (x.classe === 'TextButton' || x.classe === 'ImageButton') bouton = x;
    return bouton && noeudChoisi?.id !== bouton.id ? bouton : n;
  }

  function signaler(texte: string) {
    setNote(texte);
    clearTimeout(minuteurNote.current);
    minuteurNote.current = setTimeout(() => setNote(''), 5000);
  }

  /** Clic sur un bouton : animation, son, menu montré / caché. */
  function cliquer(id: string, avecAction = true) {
    const n = noeuds.get(id);
    if (!n || !racine) return;
    if (estDesactive(n)) return; // bouton désactivé : rien ne se passe, comme dans le jeu
    const r = reglagesDe(n);
    clics.current.set(id, performance.now() / 1000);
    animer();
    if (anim && evenementAnim(anim, id, 'clic')) lancerAnim();
    void jouerSonBouton(r, sons).then((err) => err && signaler(err));
    if (!avecAction) return;
    const changements = actionsDuClic(racine, n, r);
    if ((r.ouvre || r.ferme) && !changements.length)
      signaler(t('« {nom} » : menu « {menu} » introuvable dans l’écran.', { nom: n.nom, menu: r.ouvre ?? r.ferme ?? '' }));
    if (changements.length)
      setForces((m) => {
        const x = new Map(m);
        for (const [cible, v] of changements) x.set(cible, v);
        return x;
      });
  }

  function recommencer() {
    // Animations rejouées depuis le début (l'effet de visibilité relance les clips « ouverture » / « boucle »).
    if (anim) {
      remettreAnim(anim);
      visiblesAnim.current = new Set();
      survolsAnim.current = new Set();
      tempsAnim.current = 0;
      pauseRef.current = false;
      setPauseAnim(false);
      setImageAnim((x) => x + 1);
    }
    setForces(new Map());
    setDefilement(new Map());
    clics.current.clear();
    animer();
  }

  /** Écrit une modification du panneau dans le fichier et l'affiche tout de suite. */
  async function modifier(m: Modification) {
    if (!noeudChoisi) return;
    try {
      const r = await api.lireFichier(chemin);
      if ('binaire' in r) return;
      const res = modifierEcran(r.texte, noeudChoisi.id, m);
      if ('erreur' in res) {
        signaler(res.erreur);
        return;
      }
      await api.ecrireFichier(chemin, res.texte);
      const lu = lireEcran(res.texte, chemin);
      if ('racine' in lu) {
        await chargerPolices(lu.racine);
        await chargerImages(imagesDe(lu.racine), projet, images.current);
        setRacine(lu.racine);
      }
    } catch (e) {
      signaler(messageErreur(e));
    }
  }

  /** Demande à un agent de changer cet objet (de préférence celui qui a déjà travaillé sur ce fichier). */
  async function demander(texte: string): Promise<string> {
    if (!noeudChoisi) return '';
    const m = magasinDe(projet);
    const base = chemin.replace(/^.*[\\/]/, '');
    const auteur = m.agents.find((a) => !a.fiche && !a.fournisseur && JSON.stringify(a.elements).includes(base));
    const id = auteur?.id ?? agentPourDemande(projet);
    const relatif = chemin.toLowerCase().startsWith(projet.toLowerCase()) ? chemin.slice(projet.length + 1).replace(/\\/g, '/') : chemin;
    const objet = cheminDe(noeudChoisi) || noeudChoisi.nom;
    await m.envoyer(
      id,
      `Dans l'écran \`${relatif}\`, objet « ${objet} » (${noeudChoisi.classe}) : ${texte}\n(Modifie le .model.json en gardant les attributs Lupo* des boutons, puis vérifie avec voir_ecran.)`,
      {},
      { visible: `« ${noeudChoisi.nom} » : ${texte}` },
    );
    const a = m.agents.find((x) => x.id === id);
    return a ? t('Envoyé à {nom}.', { nom: nomAgent(a) }) : t('Envoyé.');
  }

  useEffect(() => {
    const el = zone.current!;
    const o = new ResizeObserver(() => setTaille({ w: el.clientWidth, h: el.clientHeight }));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  // Dessin
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !racine || !taille.w) return;
    const bord = bordAppareil(appareil, true);
    const lw = appareil.l + bord * 2;
    const lh = appareil.h + bord * 2;
    const f = Math.max(0.1, Math.min((taille.w - 16) / lw, (taille.h - 16) / lh, 1.5));
    echelle.current = f;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.style.width = `${lw * f}px`;
    cv.style.height = `${lh * f}px`;
    cv.width = Math.round(lw * f * dpr);
    cv.height = Math.round(lh * f * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(f * dpr, 0, 0, f * dpr, 0, 0);
    setResultat(
      dessinerEcran(ctx, anim?.branches.length ? ecranAnime(racine, anim) : racine, {
        appareil,
        images: images.current,
        // États des boutons (calques « État … ») par-dessus les menus ouverts / fermés.
        forces: new Map([...forces, ...visibilitesEtats(racine, alt ? undefined : survol, alt ? undefined : appui)]),
        defilement,
        survol: alt ? undefined : survol,
        appui: alt ? undefined : appui,
        tactile,
        barre,
        fond,
        effets,
        contours: { survol: alt ? survolEdition : undefined, choisi: noeudChoisi?.id },
      }),
    );
  }, [racine, appareil, taille, forces, defilement, survol, appui, tactile, barre, fond, pret, effets, alt, survolEdition, noeudChoisi, anim, imageAnim]);

  /** Point de l'écran (en points Roblox) sous la souris. */
  const pointEcran = (e: React.MouseEvent | React.WheelEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const bord = bordAppareil(appareil, true);
    return { x: (e.clientX - r.left) / echelle.current - bord, y: (e.clientY - r.top) / echelle.current - bord };
  };

  // Pour les tests automatiques (LOGICIEL_SCRIPT) : centre d'un objet, en coordonnées de la fenêtre.
  // Seulement l'aperçu affiché (un autre peut rester monté, caché, dans l'onglet Assets).
  if (taille.w > 0)
    (window as unknown as { __lupoEcran?: unknown }).__lupoEcran = {
      centre: (nom: string) => {
        const n = [...noeuds.values()].find((x) => x.nom === nom);
        const z = n && resultat?.objets.find((o) => o.id === n.id)?.zone;
        if (!z || !canvas.current) return null;
        const r = canvas.current.getBoundingClientRect();
        const bord = bordAppareil(appareil, true);
        return { x: r.left + (bord + z.x + z.w / 2) * echelle.current, y: r.top + (bord + z.y + z.h / 2) * echelle.current };
      },
      forces: () => Object.fromEntries([...forces].map(([id, v]) => [noeuds.get(id)?.nom ?? id, v])),
    };

  function choisirGenre(g: GenreAppareil) {
    const a = APPAREILS.find((x) => x.id === lire(`appareil.${g}`) && x.genre === g) ?? appareilParDefaut(g);
    ecrire('genre', g);
    setAppareil(a);
    setDefilement(new Map());
  }
  function choisirAppareil(id: string) {
    const a = appareilDe(id);
    ecrire(`appareil.${a.genre}`, a.id);
    setAppareil(a);
  }

  const problemes = (resultat?.problemes ?? []).filter((p) => p.genre !== 'police');
  const polices = (resultat?.problemes ?? []).filter((p) => p.genre === 'police');

  return (
    <div className={`apercu3d apercu-ecran ${noeudChoisi ? 'avec-inspecteur' : ''}`}>
      <div
        ref={zone}
        className="ecran-scene"
        onMouseLeave={() => {
          changerSurvol(undefined);
          survolAnim(undefined);
          setAppui(undefined);
          setSurvolEdition(undefined);
        }}
      >
        <canvas
          ref={canvas}
          style={{ cursor: alt ? (survolEdition ? 'cell' : 'default') : survol ? 'pointer' : 'default' }}
          onMouseMove={(e) => {
            if (!resultat) return;
            const p = pointEcran(e);
            if (e.altKey !== alt) setAlt(e.altKey);
            if (e.altKey) setSurvolEdition(cibleEdition(objetEditableSous(resultat, p.x, p.y))?.id);
            else {
              changerSurvol(objetSous(resultat, p.x, p.y));
              survolAnim(objetEditableSous(resultat, p.x, p.y));
            }
          }}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            if (e.altKey) {
              e.preventDefault();
              if (!resultat) return;
              const p = pointEcran(e);
              const n = cibleEdition(objetEditableSous(resultat, p.x, p.y));
              setChoisi(n ? { id: n.id, chemin: cheminDe(n) } : null);
              if (n) setPanneau((x) => (x === 'calques' ? null : x));
              return;
            }
            const sous = resultat ? objetSous(resultat, pointEcran(e).x, pointEcran(e).y) : undefined;
            appuiRef.current = sous;
            setAppui(sous);
          }}
          onMouseUp={(e) => {
            const a = appuiRef.current;
            appuiRef.current = undefined;
            const sous = resultat ? objetSous(resultat, pointEcran(e).x, pointEcran(e).y) : undefined;
            if (e.button === 0 && !e.altKey && a && a === sous) cliquer(a);
            setAppui(undefined);
          }}
          onWheel={(e) => {
            if (!resultat) return;
            const p = pointEcran(e);
            const d = defilantSous(resultat, p.x, p.y);
            if (!d) return;
            setDefilement((m) => {
              const n = new Map(m);
              const actuel = n.get(d.id) ?? { x: 0, y: 0 };
              const dx = e.shiftKey ? e.deltaY : e.deltaX;
              const dy = e.shiftKey ? 0 : e.deltaY;
              n.set(d.id, { x: Math.min(d.max.x, Math.max(0, actuel.x + dx * 0.6)), y: Math.min(d.max.y, Math.max(0, actuel.y + dy * 0.6)) });
              return n;
            });
          }}
        />
      </div>

      <div className="apercu-haut">
        {racine && (
          <span className="anim-titre">
            {racine.nom}{' '}
            <span className="attenue">
              · {appareil.l}×{appareil.h} pt
            </span>
          </span>
        )}
        <span className="pousse" />
        <div className="segments">
          {GENRES.map((g) => (
            <button key={g.id} className={appareil.genre === g.id ? 'actif' : ''} onClick={() => choisirGenre(g.id)}>
              {t(g.nom)}
            </button>
          ))}
        </div>
        <Choix value={appareil.id} onChange={(e) => choisirAppareil(e.target.value)} title={t("Modèle d'appareil")}>
          {APPAREILS.filter((a) => a.genre === appareil.genre).map((a) => (
            <option key={a.id} value={a.id}>
              {a.nom}
            </option>
          ))}
        </Choix>
        <div className="apercu-outils">
          {appareil.genre !== 'ordinateur' && (
            <button
              className={`bouton-icone texte-outil ${tactile ? 'allume' : ''}`}
              title={t("Joystick et bouton de saut de Roblox (pour voir ce qu'ils cachent)")}
              onClick={() => {
                setTactile(!tactile);
                ecrire('tactile', tactile ? '0' : '1');
              }}
            >
              {t('Tactile')}
            </button>
          )}
          <button
            className={`bouton-icone texte-outil ${barre ? 'allume' : ''}`}
            title={t('Boutons de Roblox en haut à gauche (menu, chat)')}
            onClick={() => {
              setBarre(!barre);
              ecrire('barre', barre ? '0' : '1');
            }}
          >
            {t('Barre')}
          </button>
          <Choix
            className="apercu-vitesse"
            title={t("Fond derrière l'interface")}
            value={fond}
            onChange={(e) => {
              const v = e.target.value as 'jeu' | 'gris' | 'clair';
              setFond(v);
              ecrire('fond', v);
            }}
          >
            <option value="jeu">{t('Fond jeu')}</option>
            <option value="gris">{t('Fond gris')}</option>
            <option value="clair">{t('Fond clair')}</option>
          </Choix>
          {forces.size > 0 && (
            <button className="bouton-icone" title={t("Recommencer : remettre l'écran comme au départ")} onClick={recommencer}>
              <IRestaurer width={16} height={16} />
            </button>
          )}
          <button
            className={`bouton-icone ${panneau === 'calques' ? 'allume' : ''}`}
            title={t("Calques : montrer ou cacher des parties de l'écran")}
            onClick={() => {
              setPanneau(panneau === 'calques' ? null : 'calques');
              setChoisi(null);
            }}
          >
            <IListe width={16} height={16} />
          </button>
          {onTexte && (
            <button className="bouton-icone" title={t('Voir le fichier en texte')} onClick={onTexte}>
              <ICode width={16} height={16} />
            </button>
          )}
        </div>
      </div>

      {panneau === 'calques' && resultat && (
        <div className="panneau-envoi panneau-calques">
          <div className="panneau-envoi-titre">{t('Calques')}</div>
          {!resultat.calques.length && <p className="panneau-envoi-note">{t('Rien à montrer.')}</p>}
          {resultat.calques.map((c) => (
            <label key={c.id} className="ligne-calque" style={{ paddingLeft: 8 + c.niveau * 16 }}>
              <input
                type="checkbox"
                checked={c.visible}
                onChange={(e) =>
                  setForces((m) => {
                    const n = new Map(m);
                    n.set(c.id, e.target.checked);
                    return n;
                  })
                }
              />
              <IOeil width={13} height={13} />
              <span>{c.nom}</span>
            </label>
          ))}
          {forces.size > 0 && (
            <button className="lien-texte" onClick={() => setForces(new Map())}>
              {t('Revenir à ce que dit le fichier')}
            </button>
          )}
        </div>
      )}

      {noeudChoisi && racine && (
        <InspecteurEcran
          noeud={noeudChoisi}
          racine={racine}
          zone={resultat?.objets.find((o) => o.id === noeudChoisi.id)?.zone}
          problemes={(resultat?.problemes ?? []).filter((p) => p.objet === noeudChoisi.nom && p.genre !== 'police')}
          sons={sons}
          onModifier={(m) => void modifier(m)}
          onEssayer={() => cliquer(noeudChoisi.id, false)}
          onEcouter={() => void jouerSonBouton(reglagesDe(noeudChoisi), sons).then((err) => err && signaler(err))}
          onDemander={demander}
          onFermer={() => setChoisi(null)}
        />
      )}

      {erreur && (
        <div className="apercu-message erreur">
          <span>
            {racine ? t('Aperçu limité : la nouvelle version a une erreur ({erreur}). La dernière version lisible reste affichée.', { erreur }) : erreur}
          </span>
        </div>
      )}

      {!erreur && panneau === 'problemes' && problemes.length > 0 && (
        <div className="apercu-message liste-problemes">
          <span>
            <strong>{t('À vérifier sur {nom}', { nom: appareil.nom })}</strong>
            {problemes.map((p, i) => (
              <span key={i} className="ligne-probleme">
                {p.texte}
              </span>
            ))}
          </span>
          <button className="bouton-icone" title={t('Fermer')} onClick={() => setPanneau(null)}>
            <IX width={12} height={12} />
          </button>
        </div>
      )}

      <div className="apercu-bas">
        {!!anim?.branches.length && (
          <span className="apercu-anim">
            <button className="bouton-icone" title={pauseAnim ? t('Reprendre les animations') : t('Mettre les animations en pause')} onClick={basculerPause}>
              {pauseAnim ? <ILecture width={13} height={13} /> : <IPause width={13} height={13} />}
            </button>
            <button className="bouton-icone" title={t('Rejouer les animations depuis le début')} onClick={recommencer}>
              <IRestaurer width={13} height={13} />
            </button>
            <input
              type="range"
              min={0}
              max={dureeAnim}
              step={0.01}
              value={Math.min(dureeAnim, tempsAnim.current)}
              title={t('Temps : glisse pour voir un instant précis')}
              onChange={(e) => allerA(Number(e.target.value))}
            />
            <span className="apercu-anim-temps">{tempsAnim.current.toFixed(2).replace('.', ',')} s</span>
          </span>
        )}
        {racine &&
          !erreur &&
          (problemes.length ? (
            <button className="apercu-maj attente bouton-problemes" onClick={() => setPanneau(panneau === 'problemes' ? null : 'problemes')}>
              <IAlerte width={12} height={12} /> {tn(problemes.length, '1 point à vérifier', '{n} points à vérifier')}
            </button>
          ) : (
            <span className="apercu-maj">{t('Rien à signaler sur {nom}', { nom: appareil.nom })}</span>
          ))}
        {note ? <span className="apercu-maj attente">{note}</span> : <span className="apercu-astuce">{t('Alt + clic : régler un objet')}</span>}
        <span
          className="apercu-infos"
          title={polices.map((p) => p.texte).join('\n') || t('Rendu calculé par Lupo : proche de Roblox, jamais garanti identique.')}
        >
          {t('≈ Aperçu approché')}
          {polices.length ? ` · ${tn(polices.length, '1 police remplacée', '{n} polices remplacées')}` : ''}
        </span>
      </div>
    </div>
  );
}
