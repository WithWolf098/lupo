import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { CarteJeu, Projet } from '../shared/api';
import { sansAccents } from '../shared/texte';
import { api, messageErreur, nomDe } from './api';
import { useAgent, useMagasin } from './agents';
import { ICible, IEtincelle, IExterne, IImage, IX } from './icones';
import { construireCanvas, dessinerPng } from './carteExport';
import type { DonneesCarte } from './carteExport';
import { t, tn } from './i18n';

// ---------- Données : étiquettes → catégories → systèmes ----------

interface Entree {
  fichier: string;
  ligne: number;
}
interface Systeme {
  cle: string;
  nom: string;
  description?: string;
  entrees: Entree[];
}
interface Categorie {
  cle: string;
  titre: string;
  couleur: string;
  systemes: Systeme[];
}

/** Catégories conseillées aux agents : ordre autour du jeu, emoji et couleur. */
const CONNUES: [cle: string, emoji: string, couleur: string][] = [
  ['economie', '🪙', '#e3b341'],
  ['progression', '📈', '#7cc86b'],
  ['monde', '🗺️', '#4fc1b5'],
  ['gameplay', '🎮', '#e8735f'],
  ['objets', '🎒', '#a28be6'],
  ['recompenses', '🎁', '#eb8f4f'],
  ['social', '👥', '#d7799e'],
  ['boutique', '🛒', '#62acf0'],
  ['interface', '🖥️', '#c9a97a'],
  ['sons', '🔊', '#9fb2c8'],
  ['donnees', '💾', '#8fa876'],
  ['code', '🧩', '#8fa876'],
  ['outils', '🛠️', '#8fa876'],
];
const PALETTE = ['#e3b341', '#7cc86b', '#4fc1b5', '#e8735f', '#a28be6', '#eb8f4f', '#d7799e', '#62acf0', '#c9a97a', '#9fb2c8'];
const A_CLASSER = 'a classer';

const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍\p{Extended_Pictographic})*\s*/u;
const normaliser = (s: string) => sansAccents(s.replace(EMOJI, '')).toLowerCase().trim();

/** Titre de catégorie traduit à l'affichage seulement (l'emoji reste, la valeur d'origine n'est pas touchée). */
function titreAff(titre: string): string {
  const m = EMOJI.exec(titre);
  return m ? m[0] + t(titre.slice(m[0].length)) : t(titre);
}

function couleurLibre(cle: string): string {
  let h = 0;
  for (const c of cle) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function regrouper(carte: CarteJeu): Categorie[] {
  const cats = new Map<string, Categorie>();
  for (const e of carte.systemes) {
    const cle = normaliser(e.categorie) || A_CLASSER;
    let c = cats.get(cle);
    if (!c) {
      const connue = CONNUES.find((x) => x[0] === cle);
      const titre = EMOJI.test(e.categorie) ? e.categorie : `${cle === A_CLASSER ? '📥' : (connue?.[1] ?? '📁')} ${e.categorie}`;
      c = { cle, titre, couleur: cle === A_CLASSER ? '#958c80' : (connue?.[2] ?? couleurLibre(cle)), systemes: [] };
      cats.set(cle, c);
    }
    const cleSys = `${cle}/${normaliser(e.nom)}`;
    let s = c.systemes.find((x) => x.cle === cleSys);
    if (!s) c.systemes.push((s = { cle: cleSys, nom: e.nom, entrees: [] }));
    s.description ??= e.description;
    s.entrees.push({ fichier: e.fichier, ligne: e.ligne });
  }
  const rang = (c: Categorie) =>
    c.cle === A_CLASSER
      ? 1000
      : (() => {
          const i = CONNUES.findIndex((x) => x[0] === c.cle);
          return i < 0 ? 100 : i;
        })();
  const liste = [...cats.values()].sort((a, b) => rang(a) - rang(b) || a.cle.localeCompare(b.cle, 'fr'));
  for (const c of liste) c.systemes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return liste;
}

// ---------- Disposition radiale ----------

const CAT = { l: 200, h: 56 };
const SYS = { l: 204, h: 46 }; // boîte d'un système + marge
const CENTRE = { l: 260, h: 110 };

interface Point {
  x: number;
  y: number;
}
interface Disposition {
  cats: (Point & { angle: number })[];
  sys: Map<string, Point & { angle: number }>;
  bornes: { x1: number; y1: number; x2: number; y2: number };
}

/** Facteur r tel que deux boîtes l×h décalées de r·(dx, dy) ne se chevauchent pas. */
const ecart = (l: number, h: number, dx: number, dy: number) =>
  Math.min(Math.abs(dx) > 1e-3 ? l / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-3 ? h / Math.abs(dy) : Infinity);

/** La carte est une ellipse (plus large que haute) : elle remplit mieux un écran large. */
const E = 0.7;

function disposer(cats: Categorie[]): Disposition {
  const n = cats.length;
  const poids = cats.map((c) => Math.max(1.5, c.systemes.length));
  const total = poids.reduce((a, b) => a + b, 0);
  const secteurs = poids.map((p) => (2 * Math.PI * p) / total);
  let a = -Math.PI / 2 - secteurs[0] / 2; // la première catégorie en haut
  const angles = secteurs.map((s) => {
    const c = a + s / 2;
    a += s;
    return c;
  });

  // Rayon des catégories : assez grand pour qu'elles ne se chevauchent pas (ni le centre).
  let r1 = 220;
  for (let i = 0; i < n && n > 1; i++) {
    const j = (i + 1) % n;
    r1 = Math.max(r1, ecart(CAT.l + 20, CAT.h + 20, Math.cos(angles[j]) - Math.cos(angles[i]), E * (Math.sin(angles[j]) - Math.sin(angles[i]))));
  }
  for (const t of angles) r1 = Math.max(r1, ecart((CENTRE.l + CAT.l) / 2 + 40, (CENTRE.h + CAT.h) / 2 + 40, Math.cos(t), E * Math.sin(t)));
  r1 = Math.min(r1, 900);

  const pos: Disposition['cats'] = angles.map((t) => ({ x: r1 * Math.cos(t), y: r1 * E * Math.sin(t), angle: t }));
  const sys: Disposition['sys'] = new Map();

  cats.forEach((c, i) => {
    const t = angles[i];
    const [cx, cy] = [Math.cos(t), E * Math.sin(t)];
    const ouverture = n === 1 ? 2 * Math.PI * 0.8 : secteurs[i] * 0.86;
    const base = r1 + ecart((CAT.l + SYS.l) / 2 + 36, (CAT.h + SYS.h) / 2 + 36, cx, cy);
    const pasAnneau = ecart(SYS.l + 8, SYS.h + 8, cx, cy);
    const pasArc = ecart(SYS.l, SYS.h, -Math.sin(t), E * Math.cos(t)); // le long de l'arc (tangente)
    let reste = c.systemes.slice();
    for (let k = 0; reste.length; k++) {
      const r = base + k * pasAnneau;
      const pas = pasArc / r;
      const place = Math.max(1, Math.floor(ouverture / pas) + 1);
      const ici = reste.slice(0, place);
      reste = reste.slice(place);
      ici.forEach((s, j) => {
        const ts = t + (j - (ici.length - 1) / 2) * pas + (k % 2 ? pas / 2 : 0) * (ici.length < place ? 0 : 1);
        sys.set(s.cle, { x: r * Math.cos(ts), y: r * E * Math.sin(ts), angle: ts });
      });
    }
  });

  const bornes = { x1: -CENTRE.l / 2, y1: -CENTRE.h / 2, x2: CENTRE.l / 2, y2: CENTRE.h / 2 };
  const etendre = (p: Point, l: number, h: number) => {
    bornes.x1 = Math.min(bornes.x1, p.x - l / 2);
    bornes.x2 = Math.max(bornes.x2, p.x + l / 2);
    bornes.y1 = Math.min(bornes.y1, p.y - h / 2);
    bornes.y2 = Math.max(bornes.y2, p.y + h / 2);
  };
  pos.forEach((p) => etendre(p, CAT.l, CAT.h));
  sys.forEach((p) => etendre(p, SYS.l, SYS.h));
  return { cats: pos, sys, bornes };
}

// ---------- Liens entre systèmes (require) ----------

interface Lien {
  de: string; // clé du système qui utilise
  vers: string; // clé du système utilisé
}

const categorieDe = (cleSys: string) => cleSys.slice(0, cleSys.indexOf('/'));

/** Scripts reliés par des `require` → systèmes reliés (sans doublons, sans lien vers soi-même). */
function liensSystemes(carte: CarteJeu, cats: Categorie[]): Lien[] {
  const sysDe = new Map<string, Set<string>>(); // fichier (minuscules) → systèmes
  for (const c of cats)
    for (const s of c.systemes)
      for (const e of s.entrees) {
        const f = e.fichier.toLowerCase();
        if (!sysDe.has(f)) sysDe.set(f, new Set());
        sysDe.get(f)!.add(s.cle);
      }
  const vus = new Map<string, Lien>();
  for (const d of carte.dependances ?? []) {
    for (const de of sysDe.get(d.de.toLowerCase()) ?? [])
      for (const vers of sysDe.get(d.vers.toLowerCase()) ?? []) {
        if (de !== vers) vus.set(`${de}>${vers}`, { de, vers });
      }
  }
  return [...vus.values()];
}

/** Courbe d'un système à un autre, tirée vers le centre de la carte, avec une flèche au milieu. */
function courbeLien(a: Point, b: Point): { d: string; fleche: string } {
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const lm = Math.hypot(m.x, m.y);
  const f = lm < 1 ? 1 : 1 - Math.min(0.7, (0.45 * dist) / lm);
  const c = { x: m.x * f, y: m.y * f };
  const t = 0.55;
  const p = { x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y };
  const tx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
  const ty = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
  const n = Math.hypot(tx, ty) || 1;
  const [ux, uy] = [tx / n, ty / n];
  const pointe = `${p.x + ux * 6},${p.y + uy * 6}`;
  const g = `${p.x - ux * 5 - uy * 5},${p.y - uy * 5 + ux * 5}`;
  const dr = `${p.x - ux * 5 + uy * 5},${p.y - uy * 5 - ux * 5}`;
  return { d: `M${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`, fleche: `${pointe} ${g} ${dr}` };
}

// ---------- Position et zoom gardés par projet ----------

interface VueSauvee {
  cx: number; // point de la carte au centre de l'écran
  cy: number;
  k: number;
  auto: boolean; // vue cadrée automatiquement (pas encore bougée)
}

const cleVue = (projet: string) => `lupo.carte.vue:${projet.toLowerCase()}`;

function lireVue(projet: string): VueSauvee | null {
  try {
    const v = JSON.parse(localStorage.getItem(cleVue(projet)) ?? 'null');
    if (v && [v.cx, v.cy, v.k].every(Number.isFinite) && v.k > 0) return v as VueSauvee;
  } catch {
    /* stockage indisponible */
  }
  return null;
}

function ecrireVue(projet: string, v: VueSauvee): void {
  try {
    localStorage.setItem(cleVue(projet), JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}

/** Courbe douce d'une catégorie vers un de ses systèmes. */
function courbe(a: Point & { angle: number }, b: Point & { angle: number }): string {
  const c1 = { x: a.x + Math.cos(a.angle) * 70, y: a.y + Math.sin(a.angle) * 70 };
  const c2 = { x: b.x - Math.cos(b.angle) * 70, y: b.y - Math.sin(b.angle) * 70 };
  return `M${a.x},${a.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`;
}

// ---------- Composant ----------

const DEMANDE_ETIQUETTES = `Ajoute les étiquettes de la carte du jeu : en première ligne de chaque fichier TypeScript de src/ qui n'en a pas, mets une ligne « //@system Catégorie/Nom — courte description en français » (dans un ancien script Luau : « --@system … » après --!strict).
Catégories conseillées : Économie, Progression, Monde, Gameplay, Objets, Récompenses, Social, Boutique, Interface, Sons, Données.
Un même système réparti sur plusieurs scripts (serveur, client) garde exactement le même « Catégorie/Nom ». Ne change rien d'autre dans le code.`;

interface Vue {
  x: number;
  y: number;
  k: number;
}

interface Props {
  projet: Projet;
  onOuvrir: (chemin: string, ligne?: number) => void;
  onMessage: (m: string) => void;
}

export function Carte({ projet, onOuvrir, onMessage }: Props) {
  const [carte, setCarte] = useState<CarteJeu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choisi, setChoisi] = useState<string | null>(null); // clé d'un système
  const [focus, setFocus] = useState<string | null>(null); // clé d'une catégorie
  const [aClasserOuvert, setAClasserOuvert] = useState(false);
  const [vue, setVue] = useState<Vue>({ x: 0, y: 0, k: 1 });
  const [voirLiens, setVoirLiens] = useState(() => {
    try {
      return localStorage.getItem('lupo.carte.liens') !== 'non';
    } catch {
      return true;
    }
  });
  const [menuExport, setMenuExport] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  const ajustee = useRef(false); // vue de départ posée (sauvée ou cadrée)
  const auto = useRef(true); // la vue suit le cadrage automatique tant qu'on ne l'a pas bougée
  const taille = useRef({ l: 0, h: 0 });
  const principal = useAgent('principal');
  const magasin = useMagasin();

  const recharger = useCallback(() => {
    api
      .lireCarte(projet.chemin)
      .then((c) => {
        setCarte(c);
        setErreur(null);
      })
      .catch((e) => setErreur(messageErreur(e)));
  }, [projet.chemin]);

  useEffect(() => {
    ajustee.current = false;
    recharger();
  }, [projet.chemin, recharger]);

  // Un script change (Claude ajoute des étiquettes…) : la carte se met à jour toute seule.
  useEffect(() => {
    let delai: ReturnType<typeof setTimeout> | undefined;
    const fin = api.surFichiersChanges((chemins) => {
      const base = projet.chemin.toLowerCase();
      if (!chemins.some((c) => /\.(luau|lua|tsx?)$/i.test(c) && c.toLowerCase().startsWith(base))) return;
      clearTimeout(delai);
      delai = setTimeout(recharger, 250);
    });
    return () => {
      clearTimeout(delai);
      fin();
    };
  }, [recharger]);

  const cats = useMemo(() => (carte ? regrouper(carte) : []), [carte]);
  const dispo = useMemo(() => disposer(cats), [cats]);
  const nbSystemes = cats.reduce((n, c) => n + c.systemes.length, 0);
  const liens = useMemo(() => (carte ? liensSystemes(carte, cats) : []), [carte, cats]);

  const ajuster = useCallback(() => {
    const el = boite.current;
    if (!el) return;
    const { clientWidth: l, clientHeight: h } = el;
    if (!l || !h) return;
    const b = dispo.bornes;
    const k = Math.min(1.1, (l - 80) / (b.x2 - b.x1), (h - 120) / (b.y2 - b.y1));
    setVue({ k, x: l / 2 - ((b.x1 + b.x2) / 2) * k, y: h / 2 + 16 - ((b.y1 + b.y2) / 2) * k });
  }, [dispo]);

  // Vue de départ : celle laissée la dernière fois sur ce projet, sinon un cadrage sur toute la carte.
  // Tant qu'on n'a pas bougé la vue, elle se recadre quand la carte change (Claude ajoute des systèmes…).
  useLayoutEffect(() => {
    if (!carte) return;
    if (!nbSystemes) {
      ajustee.current = false;
      return;
    }
    const el = boite.current;
    if (!ajustee.current) {
      ajustee.current = true;
      const s = lireVue(projet.chemin);
      if (s && !s.auto && el?.clientWidth) {
        auto.current = false;
        setVue({ k: s.k, x: el.clientWidth / 2 - s.cx * s.k, y: el.clientHeight / 2 - s.cy * s.k });
        return;
      }
      auto.current = true;
    }
    if (auto.current) ajuster();
  }, [carte, nbSystemes, ajuster, projet.chemin]);

  // Fenêtre redimensionnée : on recadre (vue automatique) ou on garde le même centre.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    taille.current = { l: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const avant = taille.current;
      taille.current = { l: el.clientWidth, h: el.clientHeight };
      if (!ajustee.current || !el.clientWidth) return;
      if (auto.current) ajuster();
      else if (avant.l) setVue((v) => ({ ...v, x: v.x + (el.clientWidth - avant.l) / 2, y: v.y + (el.clientHeight - avant.h) / 2 }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ajuster]);

  // Sauvegarde de la vue (petite écriture locale, rien sur le disque du projet).
  useEffect(() => {
    const el = boite.current;
    if (!ajustee.current || !el?.clientWidth) return;
    ecrireVue(projet.chemin, { cx: (el.clientWidth / 2 - vue.x) / vue.k, cy: (el.clientHeight / 2 - vue.y) / vue.k, k: vue.k, auto: auto.current });
  }, [vue, projet.chemin]);

  function basculerLiens() {
    setVoirLiens((v) => {
      try {
        localStorage.setItem('lupo.carte.liens', v ? 'non' : 'oui');
      } catch {
        /* stockage indisponible */
      }
      return !v;
    });
  }

  // Système choisi disparu (étiquette retirée) : on ferme le détail.
  useEffect(() => {
    if (choisi && !dispo.sys.has(choisi)) setChoisi(null);
  }, [choisi, dispo]);

  function molette(e: React.WheelEvent) {
    const r = boite.current!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    auto.current = false;
    setVue((v) => {
      const k = Math.min(2.5, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.0015)));
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
    });
  }

  function glisser(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.carte-noeud, .carte-flottant')) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const depart = { x: e.clientX, y: e.clientY };
    let bouge = false;
    let dernier = depart;
    const bouger = (ev: PointerEvent) => {
      if (!bouge && Math.hypot(ev.clientX - depart.x, ev.clientY - depart.y) < 4) return;
      bouge = true;
      auto.current = false;
      el.classList.add('glisse');
      const d = { x: ev.clientX - dernier.x, y: ev.clientY - dernier.y };
      dernier = { x: ev.clientX, y: ev.clientY };
      setVue((v) => ({ ...v, x: v.x + d.x, y: v.y + d.y }));
    };
    const fin = () => {
      el.classList.remove('glisse');
      el.removeEventListener('pointermove', bouger);
      el.removeEventListener('pointerup', fin);
      if (!bouge) {
        setChoisi(null);
        setFocus(null);
      }
    };
    el.addEventListener('pointermove', bouger);
    el.addEventListener('pointerup', fin);
  }

  // Le menu « Exporter » se ferme quand on clique ailleurs.
  useEffect(() => {
    if (!menuExport) return;
    const hors = (e: PointerEvent) => !(e.target as HTMLElement).closest('.carte-export') && setMenuExport(false);
    window.addEventListener('pointerdown', hors);
    return () => window.removeEventListener('pointerdown', hors);
  }, [menuExport]);

  function donneesExport(): DonneesCarte {
    const fonds: DonneesCarte['fonds'] = [];
    cats.forEach((c, i) => {
      const p = dispo.cats[i];
      fonds.push({ d: `M0,0 L${p.x},${p.y}`, couleur: c.couleur, alpha: 0.35, largeur: 2 });
      for (const s of c.systemes) fonds.push({ d: courbe(p, dispo.sys.get(s.cle)!), couleur: c.couleur, alpha: 0.4, largeur: 1.4 });
    });
    const liensExport: DonneesCarte['liens'] = [];
    for (const l of liens) {
      const [a, b] = [dispo.sys.get(l.de), dispo.sys.get(l.vers)];
      if (a && b) liensExport.push({ ...l, ...(({ d, fleche }) => ({ d, fleche }))(courbeLien(a, b)) });
    }
    return {
      nom: carte?.nom ?? 'Jeu',
      cats: cats.map((c, i) => ({ cle: c.cle, titre: c.titre, couleur: c.couleur, x: dispo.cats[i].x, y: dispo.cats[i].y })),
      systemes: cats.flatMap((c) =>
        c.systemes.map((s) => ({
          cle: s.cle,
          cat: c.cle,
          nom: s.nom,
          description: s.description,
          fichiers: [...new Set(s.entrees.map((e) => relatif(e.fichier)))],
          couleur: c.couleur,
          nb: s.entrees.length,
          x: dispo.sys.get(s.cle)!.x,
          y: dispo.sys.get(s.cle)!.y,
        })),
      ),
      fonds,
      liens: liensExport,
      bornes: dispo.bornes,
    };
  }

  async function exporter(format: 'png' | 'canvas') {
    setMenuExport(false);
    const nom = (carte?.nom || 'Jeu').replace(/[<>:"/\\|?*]/g, '').trim() || 'Jeu';
    try {
      const d = donneesExport();
      const chemin =
        format === 'png'
          ? await api.exporter(projet.chemin, `${nom} - carte.png`, 'png', dessinerPng(d, voirLiens), true)
          : await api.exporter(projet.chemin, `${nom} - carte.canvas`, 'canvas', construireCanvas(d), false);
      if (chemin) onMessage(t('Carte exportée : {chemin}', { chemin }));
    } catch (e) {
      onMessage(messageErreur(e));
    }
  }

  function etiqueterAvecClaude() {
    void magasin.envoyer('principal', DEMANDE_ETIQUETTES);
    onMessage(t('Claude #1 ajoute les étiquettes : la carte se remplit toute seule.'));
  }

  const relatif = (f: string) =>
    f
      .slice(projet.chemin.length)
      .replace(/^[\\/]/, '')
      .replace(/\\/g, '/');
  const systemesParCle = useMemo(() => new Map(cats.flatMap((c) => c.systemes.map((s) => [s.cle, { s, c }] as const))), [cats]);
  const sysChoisi = choisi ? systemesParCle.get(choisi) : undefined;
  const claudeOccupe = !!principal?.enCours;

  return (
    <div className="carte" ref={boite} onWheel={molette} onPointerDown={glisser}>
      {nbSystemes > 0 && (
        <div className="carte-monde" style={{ transform: `translate(${vue.x}px, ${vue.y}px) scale(${vue.k})` }}>
          <svg className="carte-liens" width="1" height="1">
            {cats.map((c, i) => {
              const p = dispo.cats[i];
              const estompe = focus && focus !== c.cle;
              return (
                <g key={c.cle} stroke={c.couleur} className={estompe ? 'estompe' : ''}>
                  <line x1={0} y1={0} x2={p.x} y2={p.y} strokeWidth={2} strokeOpacity={0.35} />
                  {c.systemes.map((s) => (
                    <path key={s.cle} d={courbe(p, dispo.sys.get(s.cle)!)} fill="none" strokeWidth={1.4} strokeOpacity={choisi === s.cle ? 0.9 : 0.4} />
                  ))}
                </g>
              );
            })}
            {liens.map((l) => {
              const a = dispo.sys.get(l.de);
              const b = dispo.sys.get(l.vers);
              if (!a || !b) return null;
              const touche = choisi ? choisi === l.de || choisi === l.vers : focus ? categorieDe(l.de) === focus || categorieDe(l.vers) === focus : false;
              if (!voirLiens && !(choisi && touche)) return null;
              const etat = choisi === l.de ? 'utilise' : choisi === l.vers ? 'utilise-par' : touche ? 'actif' : choisi || focus ? 'estompe' : '';
              const { d, fleche } = courbeLien(a, b);
              return (
                <g key={`${l.de}>${l.vers}`} className={`dep ${etat}`}>
                  <path d={d} />
                  <polygon points={fleche} />
                </g>
              );
            })}
          </svg>

          <div className="carte-noeud centre" style={{ left: 0, top: 0 }}>
            <strong>{carte?.nom}</strong>
            <span>
              {tn(nbSystemes, '{n} système', '{n} systèmes')} · {tn(cats.length, '{n} catégorie', '{n} catégories')}
            </span>
          </div>

          {cats.map((c, i) => {
            const p = dispo.cats[i];
            const estompe = focus && focus !== c.cle;
            return (
              <div key={c.cle}>
                <button
                  className={`carte-noeud categorie ${focus === c.cle ? 'focus' : ''} ${estompe ? 'estompe' : ''}`}
                  style={{ left: p.x, top: p.y, '--c': c.couleur } as CSSProperties}
                  onClick={() => setFocus((f) => (f === c.cle ? null : c.cle))}
                  title={t('Cliquer pour mettre cette catégorie en avant')}
                >
                  <span className="titre-cat">{titreAff(c.titre)}</span>
                  <span className="nb">{c.systemes.length}</span>
                </button>
                {c.systemes.map((s) => {
                  const q = dispo.sys.get(s.cle)!;
                  return (
                    <button
                      key={s.cle}
                      className={`carte-noeud systeme ${choisi === s.cle ? 'choisi' : ''} ${estompe ? 'estompe' : ''}`}
                      style={{ left: q.x, top: q.y, '--c': c.couleur } as CSSProperties}
                      onClick={() => setChoisi((x) => (x === s.cle ? null : s.cle))}
                      onDoubleClick={() => onOuvrir(s.entrees[0].fichier, s.entrees[0].ligne)}
                      title={s.description ?? s.nom}
                    >
                      <span className="point" />
                      <span className="nom-sys">{s.nom}</span>
                      {s.entrees.length > 1 && <span className="nb">{s.entrees.length}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Barre du haut */}
      <div className="carte-haut">
        <span className="carte-pilule titre">{t('CARTE DU JEU')}</span>
        {carte && carte.aClasser.length > 0 && (
          <span className="carte-pilule attenue">{tn(carte.aClasser.length, '{n} script sans étiquette', '{n} scripts sans étiquette')}</span>
        )}
        <span className="pousse" />
        {carte && carte.aClasser.length > 0 && nbSystemes > 0 && (
          <button
            className="bouton carte-flottant"
            onClick={etiqueterAvecClaude}
            disabled={claudeOccupe}
            title={t("Demande à Claude #1 d'étiqueter les scripts")}
          >
            <IEtincelle width={13} height={13} /> {claudeOccupe ? t('Claude travaille…') : t('Étiqueter avec Claude')}
          </button>
        )}
        {nbSystemes > 0 && (
          <span className="apercu-outils carte-flottant">
            {liens.length > 0 && (
              <button
                className={`carte-bouton-liens ${voirLiens ? 'allume' : ''}`}
                onClick={basculerLiens}
                title={t('Liens entre systèmes, devinés depuis les require du code')}
              >
                {t('Liens')} <span className="nb">{liens.length}</span>
              </button>
            )}
            <span className="carte-export">
              <button
                className={`carte-bouton-liens ${menuExport ? 'allume' : ''}`}
                onClick={() => setMenuExport((v) => !v)}
                title={t('Exporter la carte en image ou en .canvas (Obsidian)')}
              >
                {t('Exporter')}
              </button>
              {menuExport && (
                <div className="carte-export-menu">
                  <button onClick={() => void exporter('png')}>
                    <IImage width={14} height={14} /> {t('Image (.png)')}
                  </button>
                  <button onClick={() => void exporter('canvas')}>
                    <IExterne width={14} height={14} /> {t('Canvas Obsidian (.canvas)')}
                  </button>
                </div>
              )}
            </span>
            <button
              className="bouton-icone"
              onClick={() => {
                auto.current = true;
                ajuster();
              }}
              title={t('Recentrer la carte')}
            >
              <ICible width={16} height={16} />
            </button>
          </span>
        )}
      </div>

      {/* Carte vide : expliquer les étiquettes */}
      {carte && !nbSystemes && (
        <div className="carte-vide carte-flottant">
          <strong>{t('La carte se dessine à partir du code')}</strong>
          <p className="attenue">
            {t('En haut de chaque script, une petite étiquette dit à quel système il appartient. Claude les ajoute tout seul quand il écrit du code.')}
          </p>
          <pre className="commande">{projet.typescript ? '//' : '--'}@system Économie/Boutique — vend des objets contre des pièces</pre>
          {carte.aClasser.length > 0 ? (
            <button className="bouton principal" onClick={etiqueterAvecClaude} disabled={claudeOccupe}>
              <IEtincelle width={13} height={13} />{' '}
              {claudeOccupe ? t('Claude travaille…') : t('Étiqueter les {n} scripts avec Claude', { n: carte.aClasser.length })}
            </button>
          ) : (
            <p className="aide">{t("Ce projet n'a pas encore de script.")}</p>
          )}
        </div>
      )}
      {erreur && <div className="carte-vide carte-flottant erreur-texte">{erreur}</div>}

      {/* Détail du système choisi */}
      {sysChoisi && (
        <div className="carte-detail carte-flottant" style={{ '--c': sysChoisi.c.couleur } as CSSProperties} key={sysChoisi.s.cle}>
          <div className="ligne">
            <span className="pilule-cat">{titreAff(sysChoisi.c.titre)}</span>
            <span className="pousse" />
            <button className="bouton-icone" onClick={() => setChoisi(null)} title={t('Fermer')}>
              <IX width={14} height={14} />
            </button>
          </div>
          <h3>{sysChoisi.s.nom}</h3>
          {sysChoisi.s.description && <p>{sysChoisi.s.description}</p>}
          <div className="titre-section">{t('Scripts')}</div>
          <ul className="carte-fichiers">
            {sysChoisi.s.entrees.map((e) => (
              <li key={e.fichier + e.ligne}>
                <button onClick={() => onOuvrir(e.fichier, e.ligne)} title={e.fichier}>
                  <span>{nomDe(e.fichier)}</span>
                  <span className="attenue">{relatif(e.fichier).split('/').slice(0, -1).join('/')}</span>
                </button>
              </li>
            ))}
          </ul>
          {(['utilise', 'utilise-par'] as const).map((sens) => {
            const autres = liens.filter((l) => (sens === 'utilise' ? l.de : l.vers) === sysChoisi.s.cle).map((l) => (sens === 'utilise' ? l.vers : l.de));
            if (!autres.length) return null;
            return (
              <div key={sens} className="carte-relies">
                <div className="titre-section">{sens === 'utilise' ? t('Utilise') : t('Utilisé par')}</div>
                <div className="liste">
                  {autres.map((cle) => {
                    const x = systemesParCle.get(cle);
                    if (!x) return null;
                    return (
                      <button
                        key={cle}
                        className="carte-relie"
                        style={{ '--c': x.c.couleur } as CSSProperties}
                        onClick={() => setChoisi(cle)}
                        title={titreAff(x.c.titre)}
                      >
                        <span className="point" />
                        {x.s.nom}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Scripts sans étiquette */}
      {carte && carte.aClasser.length > 0 && nbSystemes > 0 && (
        <div className={`carte-a-classer carte-flottant ${aClasserOuvert ? 'ouvert' : ''}`}>
          <button className="tete" onClick={() => setAClasserOuvert((v) => !v)}>
            📥 {t('Sans étiquette')} <span className="nb">{carte.aClasser.length}</span>
          </button>
          {aClasserOuvert && (
            <ul className="carte-fichiers">
              {carte.aClasser.map((f) => (
                <li key={f}>
                  <button onClick={() => onOuvrir(f)} title={f}>
                    <span>{nomDe(f)}</span>
                    <span className="attenue">{relatif(f).split('/').slice(0, -1).join('/')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
