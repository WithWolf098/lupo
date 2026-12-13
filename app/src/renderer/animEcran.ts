// Animations « LupoClips » dans l'aperçu des écrans : même moteur que le jeu (shared/moteurAnim.ts, compilé en Luau pour
// le module AnimLupo). Chaque image, on calcule les valeurs des propriétés animées et on dessine une COPIE de l'écran
// avec ces valeurs : le dessin est le même que pour un écran fixe. Même logique que app/anim-roblox/applicateur.ts.
import type { Clip, Lecture, ValeurProp } from '../shared/moteurAnim';
import { ATTR_CLIPS, type GenreProp, genreProp, MOTEUR_JS } from '../shared/moteurAnimJs';
import { alignementTexte, booleenRoblox, graphemes, mesurerDebuts, type NoeudUi, texteRoblox } from './ecranRoblox';

export const MOTEUR_ANIM = MOTEUR_JS;
export { ATTR_CLIPS };

const OBJETS_GUI = new Set(['Frame', 'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ImageButton', 'ScrollingFrame', 'CanvasGroup', 'ViewportFrame', 'VideoFrame']);

type Genre = GenreProp;
const genreDe = genreProp;
const DEFAUTS: Record<string, unknown> = {
  Position: [0, 0, 0, 0],
  Size: [0, 100, 0, 100],
  AnchorPoint: [0, 0],
  Offset: [0, 0],
  BackgroundColor3: [1, 1, 1],
  ImageColor3: [1, 1, 1],
  TextColor3: [0, 0, 0],
  Color: [0, 0, 0],
  Scale: 1,
  Thickness: 1,
  TextStrokeTransparency: 1,
  MaxVisibleGraphemes: -1,
  CornerRadius: [0, 8],
};

/** Valeur numérique à plat d'une propriété du fichier (formes de Rojo : [[0,10],[0,5]], { UDim2: … }, couleurs 0-255…). */
function enNombres(v: unknown, genre: Genre): number[] | undefined {
  let x = v;
  if (x && typeof x === 'object' && !Array.isArray(x)) {
    const cles = Object.keys(x);
    if (cles.length === 1) x = (x as Record<string, unknown>)[cles[0]];
  }
  if (typeof x === 'number') return [x];
  if (!Array.isArray(x)) return undefined;
  const plat = x.flat().map((n) => Number(n) || 0);
  if (genre === 'couleur' && plat.some((n) => n > 1)) return plat.slice(0, 3).map((n) => n / 255);
  return plat;
}

interface Branche {
  clip: Clip;
  lecture: Lecture;
  demarre: boolean;
  porteur: NoeudUi;
  cibles: NoeudUi[][];
  nbCibles: number;
}

/** Cibles d'une piste : « . » = l'objet, « A/B », « Boutons/* » = ses objets d'interface (ordre LayoutOrder puis nom, comme le jeu). */
function trouverCibles(porteur: NoeudUi, chemin: string): NoeudUi[] {
  let courants = [porteur];
  for (const morceau of chemin.split('/')) {
    if (!morceau || morceau === '.') continue;
    const suivants: NoeudUi[] = [];
    for (const c of courants) {
      if (morceau === '*') {
        const ordre = (n: NoeudUi) => {
          const v = enNombres(n.p.LayoutOrder, 'nombre');
          return v ? v[0] : 0;
        };
        suivants.push(...c.enfants.filter((e) => OBJETS_GUI.has(e.classe)).sort((a, b) => ordre(a) - ordre(b) || (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0)));
      } else {
        const e = c.enfants.find((x) => x.nom === morceau);
        if (e) suivants.push(e);
      }
    }
    courants = suivants;
  }
  return courants;
}

export interface AnimEcran {
  branches: Branche[];
  erreurs: string[];
  /** Ids des objets qui portent des clips. */
  porteurs: Set<string>;
  /** Textes découpés en lettres (pistes parLettre) : leurs étiquettes, une par lettre. */
  lettres: Map<NoeudUi, NoeudUi[]>;
}

/** UIStroke en mode « Contextual » (contour des lettres) plutôt que « Border ». */
function contourDuTexte(e: NoeudUi): boolean {
  if (e.classe !== 'UIStroke') return false;
  const v = e.p.ApplyStrokeMode;
  const x = v && typeof v === 'object' && !Array.isArray(v) ? Object.values(v)[0] : v;
  return !(x === 1 || x === 'Border');
}

/**
 * Découpe un texte en une étiquette par lettre (pistes parLettre), comme le module du jeu : même texte, police, taille,
 * couleurs ; placée au début mesuré du texte (crénage gardé) selon l'alignement ; contour et dégradé recopiés.
 */
function decouper(a: AnimEcran, t: NoeudUi, ou: string): NoeudUi[] {
  const deja = a.lettres.get(t);
  if (deja) return deja;
  if (t.classe !== 'TextLabel' && t.classe !== 'TextButton') {
    a.erreurs.push(`${ou} : parLettre demande un TextLabel ou un TextButton (« ${t.nom} » est un ${t.classe}).`);
    return [];
  }
  if (booleenRoblox(t.p.TextScaled, false)) {
    a.erreurs.push(`${ou} : « ${t.nom} » a TextScaled ; mets une taille fixe (TextSize) pour animer lettre par lettre.`);
    return [];
  }
  const ls = graphemes(texteRoblox(t));
  if (!ls.length) return [];
  const { debuts, hauteur } = mesurerDebuts(t, ls);
  const largeur = debuts[debuts.length - 1];
  const { ax, ay } = alignementTexte(t);
  const recopies = t.enfants.filter((e) => contourDuTexte(e) || e.classe === 'UIGradient');
  const lettres = ls.map((g, i) => {
    const avant = i ? debuts[i - 1] : 0;
    const p: Record<string, unknown> = { Text: g, BackgroundTransparency: 1, Position: [ax, avant - ax * largeur, ay, -ay * hauteur], Size: [0, debuts[i] - avant, 0, hauteur] };
    for (const k of ['FontFace', 'Font', 'TextSize', 'LineHeight', 'TextColor3', 'TextTransparency', 'TextStrokeColor3', 'TextStrokeTransparency', 'ZIndex'])
      if (t.p[k] !== undefined) p[k] = t.p[k];
    const l: NoeudUi = { id: `${t.id}#L${i + 1}`, classe: 'TextLabel', nom: `LupoLettre${i + 1}`, p, enfants: [], parent: t };
    l.enfants = recopies.map((e, j) => ({ ...e, id: `${l.id}/${j}`, parent: l, enfants: [] }));
    return l;
  });
  a.lettres.set(t, lettres);
  return lettres;
}

/** Lit les attributs LupoClips de tout l'écran. */
export function lireAnimations(racine: NoeudUi): AnimEcran {
  const a: AnimEcran = { branches: [], erreurs: [], porteurs: new Set(), lettres: new Map() };
  const chemin = (n: NoeudUi) => {
    const noms: string[] = [];
    for (let x: NoeudUi | undefined = n; x; x = x.parent) noms.unshift(x.nom);
    return noms.join('.');
  };
  const visiter = (n: NoeudUi) => {
    const texte = n.a?.[ATTR_CLIPS];
    if (typeof texte === 'string' && texte.trim()) {
      let json: unknown;
      try {
        json = JSON.parse(texte);
      } catch {
        a.erreurs.push(`${chemin(n)} : LupoClips n'est pas un JSON valide.`);
      }
      if (json !== undefined) {
        const lu = MOTEUR_ANIM.compiler(json, chemin(n));
        a.erreurs.push(...lu.erreurs);
        for (const clip of lu.clips) {
          const cibles = clip.pistes.map((p) => {
            const c = trouverCibles(n, p.cible);
            return p.parLettre ? c.flatMap((t) => decouper(a, t, `${chemin(n)} (${p.prop})`)) : c;
          });
          clip.pistes.forEach((p, i) => {
            if (!cibles[i].length) a.erreurs.push(`${chemin(n)} : cible « ${p.cible} » introuvable (piste ${p.prop}).`);
          });
          a.branches.push({ clip, lecture: MOTEUR_ANIM.nouvelleLecture(), demarre: false, porteur: n, cibles, nbCibles: Math.max(0, ...cibles.map((c) => c.length)) });
        }
        a.porteurs.add(n.id);
      }
    }
    n.enfants.forEach(visiter);
  };
  visiter(racine);
  return a;
}

/** Événement sur un objet porteur : « montre », « entre », « sort », « clic ». Renvoie true si une animation part. */
export function evenementAnim(a: AnimEcran, porteur: string, ev: string): boolean {
  let change = false;
  for (const b of a.branches) {
    if (b.porteur.id !== porteur) continue;
    const avant = b.lecture.actif;
    MOTEUR_ANIM.evenement(b.clip, b.lecture, ev);
    if (b.lecture.actif && !avant) b.demarre = true;
    if (b.lecture.actif) change = true;
  }
  return change;
}

/** Avance toutes les lectures ; renvoie true s'il faut redessiner. */
export function avancerAnim(a: AnimEcran, dt: number): boolean {
  let bouge = false;
  for (const b of a.branches) if (MOTEUR_ANIM.avancer(b.clip, b.lecture, dt, b.nbCibles)) bouge = true;
  return bouge;
}

/** Une animation tourne-t-elle encore ? */
export const animActive = (a: AnimEcran) => a.branches.some((b) => b.lecture.actif);

/** Remet tout au début (bouton « Rejouer ») : les lectures repartent à zéro, rien n'est encore démarré. */
export function remettreAnim(a: AnimEcran) {
  for (const b of a.branches) {
    b.lecture = MOTEUR_ANIM.nouvelleLecture();
    b.demarre = false;
  }
}

/** Fige toutes les animations démarrées au temps `t` (curseur de temps, planche d'images). */
export function figerAnim(a: AnimEcran, t: number) {
  for (const b of a.branches) {
    if (!b.demarre) continue;
    const fin = MOTEUR_ANIM.dureeTotale(b.clip, b.nbCibles);
    b.lecture.t = fin >= 0 ? Math.min(t, fin) : t;
  }
}

/** Valeur à poser, au format du fichier (nombres à plat, compris par le dessin de l'aperçu), comme convertir() du jeu. */
function convertir(champ: string, v: ValeurProp, courant: unknown): unknown {
  const n = v.nombres;
  if (!n) return v.brut;
  const genre = genreDe(champ);
  const ref = v.ajout ? enNombres(courant ?? DEFAUTS[champ], genre) : undefined;
  if (genre === 'nombre') return (ref ? ref[0] : 0) + n[0];
  if (genre === 'couleur') {
    if (n.length < 3) return undefined;
    const k = n[0] > 1 || n[1] > 1 || n[2] > 1 ? 255 : 1;
    return [0, 1, 2].map((i) => Math.min(1, Math.max(0, (ref ? ref[i] : 0) + n[i] / k)));
  }
  const taille = genre === 'udim2' ? 4 : 2;
  if (n.length < taille) return undefined;
  // Roblox garde les décalages (Offset) en pixels entiers, tronqués vers zéro (-9,8 → -9) : pareil ici.
  const offset = (i: number) => (genre === "udim2" ? i === 1 || i === 3 : genre === "udim" && i === 1);
  return n.slice(0, taille).map((x, i) => {
    const v = (ref ? (ref[i] ?? 0) : 0) + x;
    return offset(i) ? Math.trunc(v) : v;
  });
}

/**
 * Copie de l'écran avec les valeurs animées du moment (mêmes ids que l'original : clics, survols et menus suivent).
 * « UIScale.Scale » sur un objet sans UIScale : un UIScale est ajouté, comme le fait le module du jeu.
 */
export function ecranAnime(racine: NoeudUi, a: AnimEcran): NoeudUi {
  const valeurs = new Map<NoeudUi, Record<string, unknown>>();
  const ajouts = new Map<NoeudUi, NoeudUi[]>();
  for (const b of a.branches) {
    if (!b.demarre) continue;
    b.clip.pistes.forEach((p, i) => {
      b.cibles[i].forEach((cible, index) => {
        const v = MOTEUR_ANIM.valeurPiste(b.clip, p, b.lecture.t, index);
        const morceaux = v.prop.split('.');
        let objet: NoeudUi | undefined = cible;
        let champ = v.prop;
        if (morceaux.length >= 2) {
          champ = morceaux[1];
          objet = cible.enfants.find((e) => e.classe === morceaux[0]) ?? ajouts.get(cible)?.find((e) => e.classe === morceaux[0]);
          if (!objet && morceaux[0] === 'UIScale') {
            objet = { id: `${cible.id}#UIScale`, classe: 'UIScale', nom: 'UIScale', p: {}, enfants: [] };
            ajouts.set(cible, [...(ajouts.get(cible) ?? []), objet]);
          }
        }
        if (!objet) return;
        let m = valeurs.get(objet);
        if (!m) valeurs.set(objet, (m = {}));
        const courant = champ in m ? m[champ] : objet.p[champ];
        const x = convertir(champ, v, courant);
        if (x !== undefined) m[champ] = x;
      });
    });
  }
  if (!valeurs.size && !a.lettres.size) return racine;
  const copier = (n: NoeudUi, parent: NoeudUi | undefined): NoeudUi => {
    const m = valeurs.get(n);
    const lettres = a.lettres.get(n);
    // Texte découpé : le texte d'origine (et son contour) est caché, les lettres le remplacent.
    const c: NoeudUi = { ...n, p: m || lettres ? { ...n.p, ...m, ...(lettres ? { TextTransparency: 1 } : {}) } : n.p, parent, enfants: [] };
    const enfants = lettres ? n.enfants.map((e) => (contourDuTexte(e) ? { ...e, p: { ...e.p, Enabled: false } } : e)) : n.enfants;
    c.enfants = [...enfants, ...(lettres ?? []), ...(ajouts.get(n) ?? [])].map((e) => copier(e, c));
    return c;
  };
  return copier(racine, racine.parent);
}
