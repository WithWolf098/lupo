// Éditeur d'images : format du document (calques), passage document ⇄ objets Fabric, rendu PNG.
// Positions : centre de l'objet (origine « center » de Fabric 7), en pixels de la toile.
import '@fontsource-variable/montserrat';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/roboto';
import '@fontsource-variable/oswald';
import '@fontsource-variable/nunito';
import '@fontsource/fredoka-one/400.css';
import '@fontsource/luckiest-guy/400.css';
import '@fontsource/bangers/400.css';
import '@fontsource/press-start-2p/400.css';
import '@fontsource/creepster/400.css';
import '@fontsource/permanent-marker/400.css';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import { Ellipse, FabricImage, type FabricObject, Gradient, Group, Polygon, Rect, Shadow, StaticCanvas, Textbox, util } from 'fabric';

export type Remplissage = string | { type: 'lineaire' | 'radial'; angle: number; arrets: { pos: number; couleur: string }[] };
export interface Reglages {
  lum: number;
  contraste: number;
  sat: number;
  teinte: number;
  flou: number;
}
export interface Contour {
  taille: number;
  couleur: string;
}
export const MODES_FUSION = [
  'source-over',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
] as const;
export type ModeFusion = (typeof MODES_FUSION)[number];
export const modeFusionValide = (x: unknown): ModeFusion | undefined =>
  (MODES_FUSION as readonly unknown[]).includes(x) && x !== 'source-over' ? (x as ModeFusion) : undefined;

export interface Ombre {
  couleur: string;
  flou: number;
  dx: number;
  dy: number;
}

interface Base {
  id: string;
  nom: string;
  visible: boolean;
  verrou: boolean;
  opacite: number;
  x: number;
  y: number;
  angle: number;
  sx: number;
  sy: number;
  flipX: boolean;
  flipY: boolean;
  ombre?: Ombre | null;
  /** Ombres en plus de `ombre`, toutes dessinées derrière le calque (absent = aucune). */
  ombresSup?: Ombre[];
  /** Contours en plus de `contour`, empilés vers l'extérieur (absent = aucun ; pas sur un groupe). */
  contoursSup?: Contour[];
  /** Mode de fusion avec ce qui est dessous (absent = normal). */
  fusion?: ModeFusion;
  /** Flou du calque entier, en pixels de la toile (absent = net). */
  flou?: number;
  /** Forme qui découpe le calque (coordonnées relatives au centre du calque). */
  masque?: CalqueDoc | null;
  /** Composant principal (façon Figma) : ses instances le recopient à chaque changement. */
  composant?: { id: string };
  /** Copie d'un composant : `de` = id du composant ; textes / images remplacés par nom de calque. */
  instance?: InstanceComposant;
}

export interface InstanceComposant {
  de: string;
  textes?: Record<string, string>;
  images?: Record<string, string>;
  /** Empreinte du composant + remplacements à la dernière copie (sert à savoir quand recopier). */
  sig?: string;
}

/** Disposition automatique d'un groupe (auto-layout de Figma → UIListLayout / UIGridLayout dans Roblox). */
export interface DispositionAuto {
  sens: 'ligne' | 'colonne' | 'grille';
  /** Écart entre les éléments, en pixels. */
  espace: number;
  /** Marge intérieure entre le fond (calque « Fond… » tout en bas du groupe) et les éléments. */
  marge: number;
  /** Alignement sur l'autre axe (et dans les cases de la grille). */
  align: 'debut' | 'centre' | 'fin';
  /** Grille : nombre de colonnes (défaut : carré). */
  colonnes?: number;
}
export type CalqueImage = Base & { type: 'image'; src: string; reglages: Reglages; contour: Contour | null };
export type CalqueTexte = Base & {
  type: 'texte';
  texte: string;
  police: string;
  taille: number;
  gras: boolean;
  italique: boolean;
  align: 'left' | 'center' | 'right';
  remplissage: Remplissage;
  largeur: number;
  interligne: number;
  espacement: number;
  contour: Contour | null;
};
export type CalqueRect = Base & { type: 'rect'; l: number; h: number; rayon: number; remplissage: Remplissage; contour: Contour | null };
export type CalqueEllipse = Base & { type: 'ellipse'; l: number; h: number; remplissage: Remplissage; contour: Contour | null };
export type CalquePolygone = Base & { type: 'polygone'; l: number; h: number; cotes: number; creux: number; remplissage: Remplissage; contour: Contour | null };
export type CalqueGroupe = Base & { type: 'groupe'; enfants: CalqueDoc[]; disposition?: DispositionAuto | null };
export type CalqueDoc = CalqueImage | CalqueTexte | CalqueRect | CalqueEllipse | CalquePolygone | CalqueGroupe;
export type TypeCalque = CalqueDoc['type'];

export interface Slice {
  g: number;
  h: number;
  d: number;
  b: number;
}
export interface DocImage {
  version: 1;
  largeur: number;
  hauteur: number;
  calques: CalqueDoc[];
  /** Format choisi à la création (guides de lisibilité). */
  format?: string;
  slice?: Slice | null;
}

export const REGLAGES_NEUTRES: Reglages = { lum: 0, contraste: 0, sat: 0, teinte: 0, flou: 0 };
export const POLICES = [
  'Luckiest Guy',
  'Fredoka One',
  'Bangers',
  'Montserrat Variable',
  'Nunito Variable',
  'Oswald Variable',
  'Roboto Variable',
  'Source Sans 3 Variable',
  'Press Start 2P',
  'Permanent Marker',
  'Creepster',
  'Comic Neue',
];
/** Noms simples (outil des agents) → famille chargée. */
export const policeReelle = (p: string) => POLICES.find((x) => x === p || x.replace(' Variable', '') === p) ?? 'Luckiest Guy';

export const nouvelId = () => Math.random().toString(36).slice(2, 10);
export const borne = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

// ---------- Méta-données posées sur chaque objet Fabric ----------

export interface Meta {
  id: string;
  nom: string;
  type: TypeCalque | 'cadre';
  verrou: boolean;
  remplissage?: Remplissage;
  contour?: Contour | null;
  rayon?: number;
  cotes?: number;
  creux?: number;
  /** Calque d'image : pixels d'origine (le pinceau, la gomme et l'IA travaillent dessus). */
  source?: HTMLCanvasElement;
  version?: number;
  flou?: number;
  ombresSup?: Ombre[];
  contoursSup?: Contour[];
  composant?: { id: string };
  instance?: InstanceComposant;
  disposition?: DispositionAuto | null;
  reglages?: Reglages;
  /** PNG de la source pour la version notée (évite de réencoder à chaque enregistrement). */
  cacheSrc?: { version: number; url: string };
}
export const meta = (o: FabricObject) => (o as unknown as { lupo: Meta }).lupo;
export const poserMeta = (o: FabricObject, m: Meta) => {
  (o as unknown as { lupo: Meta }).lupo = m;
};

// ---------- Calque d'image : source → réglages → contour ----------

/** Image Fabric qui dessine son contour (forme épaissie) autour d'elle. */
export class ObjetImage extends FabricImage {
  contourCanvas: HTMLCanvasElement | null = null;
  marge = 0;
  _render(ctx: CanvasRenderingContext2D) {
    if (this.contourCanvas) ctx.drawImage(this.contourCanvas, -this.width / 2 - this.marge, -this.height / 2 - this.marge);
    super._render(ctx);
  }
}

export function canvasDe(l: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(l));
  c.height = Math.max(1, Math.round(h));
  return c;
}
export const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!;

export function filtreCss(r: Reglages): string {
  const f: string[] = [];
  if (r.lum) f.push(`brightness(${1 + r.lum / 100})`);
  if (r.contraste) f.push(`contrast(${1 + r.contraste / 100})`);
  if (r.sat) f.push(`saturate(${1 + r.sat / 100})`);
  if (r.teinte) f.push(`hue-rotate(${r.teinte}deg)`);
  if (r.flou) f.push(`blur(${r.flou}px)`);
  return f.join(' ') || 'none';
}

/** Contour épais autour des pixels visibles : l'image est dessinée tout autour, puis teinte unie. */
export function dessinerContour(img: HTMLCanvasElement, c: Contour): { canvas: HTMLCanvasElement; marge: number } {
  const marge = Math.ceil(c.taille) + 2;
  const out = canvasDe(img.width + marge * 2, img.height + marge * 2);
  const ctx = ctx2d(out);
  const pas = Math.max(16, Math.ceil(c.taille * 2.5));
  for (let i = 0; i < pas; i++) {
    const a = (i / pas) * Math.PI * 2;
    ctx.drawImage(img, marge + Math.cos(a) * c.taille, marge + Math.sin(a) * c.taille);
  }
  // remplit l'intérieur (les petits trous entre les copies)
  ctx.drawImage(img, marge, marge);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = c.couleur;
  ctx.fillRect(0, 0, out.width, out.height);
  return { canvas: out, marge };
}

/** Recalcule l'image affichée d'un calque d'image depuis sa source (après pinceau, réglage, contour…). */
export function rafraichirImage(o: ObjetImage): void {
  const m = meta(o);
  if (!m.source) return;
  const r = m.reglages ?? REGLAGES_NEUTRES;
  const neutre = !r.lum && !r.contraste && !r.sat && !r.teinte && !r.flou;
  let rendu = m.source;
  if (!neutre) {
    rendu = canvasDe(m.source.width, m.source.height);
    const c = ctx2d(rendu);
    c.filter = filtreCss(r);
    c.drawImage(m.source, 0, 0);
  }
  o.setElement(rendu);
  const contours = listeContours(m.contour, m.contoursSup);
  if (contours.length) {
    // Contours empilés : chacun part du bord du précédent ; le plus à l'extérieur est dessiné en premier.
    let cumul = 0;
    const anneaux = contours.map((c) => dessinerContour(rendu, { taille: (cumul += c.taille), couleur: c.couleur }));
    const ext = anneaux[anneaux.length - 1];
    const out = canvasDe(ext.canvas.width, ext.canvas.height);
    const cx = ctx2d(out);
    for (let i = anneaux.length - 1; i >= 0; i--) cx.drawImage(anneaux[i].canvas, ext.marge - anneaux[i].marge, ext.marge - anneaux[i].marge);
    o.contourCanvas = out;
    o.marge = ext.marge;
  } else {
    o.contourCanvas = null;
    o.marge = 0;
  }
  o.objectCaching = false; // le contour dépasse du cadre de l'objet
  o.dirty = true;
}

// ---------- Remplissages ----------

export function versFabric(r: Remplissage | undefined): string | Gradient<'linear'> | Gradient<'radial'> {
  if (!r) return '#ffffff';
  if (typeof r === 'string') return r;
  const arrets = [...r.arrets].sort((a, b) => a.pos - b.pos).map((s) => ({ offset: borne(s.pos, 0, 1), color: s.couleur }));
  if (r.type === 'radial')
    return new Gradient({ type: 'radial', gradientUnits: 'percentage', coords: { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 }, colorStops: arrets });
  const a = (r.angle * Math.PI) / 180;
  const cx = Math.cos(a) / 2;
  const cy = Math.sin(a) / 2;
  return new Gradient({ type: 'linear', gradientUnits: 'percentage', coords: { x1: 0.5 - cx, y1: 0.5 - cy, x2: 0.5 + cx, y2: 0.5 + cy }, colorStops: arrets });
}

export function appliquerContourForme(o: FabricObject, c: Contour | null | undefined, texte: boolean): void {
  if (c && c.taille > 0) {
    o.set({
      stroke: c.couleur,
      strokeWidth: texte ? c.taille * 2 : c.taille,
      strokeLineJoin: 'round',
      paintFirst: texte ? 'stroke' : 'fill',
      strokeUniform: !texte,
    });
  } else o.set({ stroke: null, strokeWidth: 0 });
}

/** Contours d'un calque, du plus intérieur au plus extérieur (épaisseur nulle retirée). */
export function listeContours(c: Contour | null | undefined, sup: Contour[] | undefined): Contour[] {
  return [c, ...(sup ?? [])].filter((x): x is Contour => !!x && x.taille > 0);
}

const rendusPoses = new WeakSet<FabricObject>();
/** Flou de tout le calque (ombre comprise) : le filtre du canvas est posé le temps de dessiner l'objet. */
export function poserFlou(o: FabricObject, px: number): void {
  const m = meta(o);
  if (m) m.flou = px > 0 ? px : undefined;
  installerRendu(o);
}

/** Ombres et contours en plus (un seul de chaque est géré par Fabric). */
export function poserEffetsSup(o: FabricObject, ombres: Ombre[] | undefined, contours: Contour[] | undefined): void {
  const m = meta(o);
  if (!m) return;
  m.ombresSup = ombres?.length ? ombres : undefined;
  m.contoursSup = contours?.length && m.type !== 'groupe' ? contours : undefined;
  if (o instanceof ObjetImage) rafraichirImage(o);
  installerRendu(o);
}

let tampon: HTMLCanvasElement | null = null;

/**
 * Enveloppe `render` une seule fois : flou du calque, ombres en plus (dessinées depuis la silhouette entière, une
 * seule fois même si le calque a contour + remplissage) et contours en plus des textes / formes (le même objet
 * redessiné avec un trait plus épais, du plus extérieur au plus intérieur, puis l'objet lui-même).
 */
function installerRendu(o: FabricObject): void {
  o.dirty = true;
  if (rendusPoses.has(o)) return;
  rendusPoses.add(o);
  const rendre = o.render.bind(o);
  o.render = (ctx: CanvasRenderingContext2D) => {
    const m = meta(o);
    const f = m?.flou ?? 0;
    const sup = m?.ombresSup ?? [];
    const anneaux = o instanceof ObjetImage || o instanceof Group ? [] : (m?.contoursSup ?? []).filter((c) => c.taille > 0);
    if (!f && !sup.length && !anneaux.length) return rendre(ctx);
    const cv = o.canvas as unknown as { getZoom(): number; getRetinaScaling(): number } | undefined;
    ctx.save();
    if (f) ctx.filter = `blur(${f * (cv?.getZoom() ?? 1) * (cv?.getRetinaScaling() ?? 1)}px)`;
    if (!sup.length && !anneaux.length) {
      rendre(ctx);
      ctx.restore();
      return;
    }
    const principale = o.shadow as Shadow | null;
    const ombres = [...(principale ? [ombreDoc(principale)!] : []), ...sup];
    o.shadow = null;
    const cache = o.objectCaching;
    try {
      // Pas de cache pendant ces passes : le trait change d'une passe à l'autre.
      o.objectCaching = false;
      const texte = o instanceof Textbox;
      const t1 = m?.contour && m.contour.taille > 0 ? m.contour.taille : 0;
      const avecTrait = (c: Contour | null, cumul: number, dessiner: () => void) => {
        if (!c) return dessiner();
        const avant = {
          stroke: o.stroke,
          strokeWidth: o.strokeWidth,
          paintFirst: o.paintFirst,
          fill: o.fill,
          strokeLineJoin: o.strokeLineJoin,
          strokeUniform: o.strokeUniform,
        };
        Object.assign(o, {
          stroke: c.couleur,
          strokeWidth: texte ? 2 * (t1 + cumul) : t1 + 2 * cumul,
          paintFirst: 'stroke',
          fill: c.couleur,
          strokeLineJoin: 'round',
          strokeUniform: !texte,
        });
        try {
          dessiner();
        } finally {
          Object.assign(o, avant);
        }
      };
      const total = anneaux.reduce((s, c) => s + c.taille, 0);
      const exterieur = anneaux.length ? anneaux[anneaux.length - 1] : null;
      if (ombres.length) {
        // Silhouette complète (anneau le plus extérieur compris) dessinée à part, puis seulement son ombre.
        const W = ctx.canvas.width;
        const H = ctx.canvas.height;
        if (!tampon || tampon.width < W || tampon.height < H) tampon = canvasDe(Math.max(W, tampon?.width ?? 0), Math.max(H, tampon?.height ?? 0));
        const tc = ctx2d(tampon);
        tc.setTransform(1, 0, 0, 1, 0, 0);
        tc.clearRect(0, 0, W, H);
        tc.setTransform(ctx.getTransform());
        tc.globalAlpha = 1;
        avecTrait(exterieur, total, () => rendre(tc));
        const mt = ctx.getTransform();
        const k = Math.hypot(mt.a, mt.b) * Math.abs(o.scaleX || 1);
        const LOIN = Math.max(W, H) * 2 + 1000;
        for (const s of ombres) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.shadowColor = s.couleur;
          ctx.shadowBlur = s.flou * k;
          ctx.shadowOffsetX = LOIN + s.dx * k;
          ctx.shadowOffsetY = s.dy * k;
          ctx.drawImage(tampon, 0, 0, W, H, -LOIN, 0, W, H);
          ctx.restore();
        }
      }
      let cumul = total;
      for (let i = anneaux.length - 1; i >= 0; i--) {
        avecTrait(anneaux[i], cumul, () => rendre(ctx));
        cumul -= anneaux[i].taille;
      }
      rendre(ctx);
    } finally {
      o.shadow = principale;
      o.objectCaching = cache;
      ctx.restore();
    }
  };
}

export function ombreFabric(o: Ombre | null | undefined): Shadow | null {
  return o ? new Shadow({ color: o.couleur, blur: o.flou, offsetX: o.dx, offsetY: o.dy }) : null;
}
function ombreDoc(s: Shadow | null | undefined): Ombre | null {
  return s ? { couleur: String(s.color), flou: s.blur, dx: s.offsetX, dy: s.offsetY } : null;
}

export function pointsPolygone(l: number, h: number, cotes: number, creux: number): { x: number; y: number }[] {
  const n = Math.max(3, Math.round(cotes));
  const pts: { x: number; y: number }[] = [];
  const total = creux > 0 ? n * 2 : n;
  for (let i = 0; i < total; i++) {
    const a = -Math.PI / 2 + (i / total) * Math.PI * 2;
    const r = creux > 0 && i % 2 ? creux : 1;
    pts.push({ x: (l / 2) * (1 + r * Math.cos(a)), y: (h / 2) * (1 + r * Math.sin(a)) });
  }
  return pts;
}

// ---------- Document → objets ----------

const cacheImages = new Map<string, HTMLCanvasElement>();
export async function canvasDepuisUrl(url: string): Promise<HTMLCanvasElement> {
  const deja = cacheImages.get(url);
  if (deja) {
    const c = canvasDe(deja.width, deja.height);
    ctx2d(c).drawImage(deja, 0, 0);
    return c;
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = canvasDe(img.naturalWidth, img.naturalHeight);
  ctx2d(c).drawImage(img, 0, 0);
  if (cacheImages.size > 40) cacheImages.delete(cacheImages.keys().next().value!);
  const garde = canvasDe(c.width, c.height);
  ctx2d(garde).drawImage(c, 0, 0);
  cacheImages.set(url, garde);
  return c;
}

const policesChargees = new Set<string>();
async function chargerPolice(p: string, gras: boolean): Promise<void> {
  const cle = `${p}|${gras}`;
  if (policesChargees.has(cle)) return;
  try {
    await document.fonts.load(`${gras ? 'bold ' : ''}40px "${p}"`);
  } catch {
    /* police par défaut */
  }
  policesChargees.add(cle);
}

function transformBase(c: CalqueDoc) {
  return {
    left: c.x,
    top: c.y,
    angle: c.angle,
    scaleX: c.sx,
    scaleY: c.sy,
    flipX: c.flipX,
    flipY: c.flipY,
    opacity: c.opacite,
    visible: c.visible,
    shadow: ombreFabric(c.ombre),
    globalCompositeOperation: c.fusion ?? 'source-over',
    originX: 'center' as const,
    originY: 'center' as const,
  };
}

export async function construireObjet(c: CalqueDoc): Promise<FabricObject> {
  let o: FabricObject;
  const base = transformBase(c);
  const m: Meta = { id: c.id || nouvelId(), nom: c.nom, type: c.type, verrou: !!c.verrou };
  switch (c.type) {
    case 'image': {
      const source = await canvasDepuisUrl(c.src);
      const img = new ObjetImage(source, base);
      Object.assign(m, { source, version: 0, reglages: { ...REGLAGES_NEUTRES, ...c.reglages }, contour: c.contour, cacheSrc: { version: 0, url: c.src } });
      poserMeta(img, m);
      rafraichirImage(img);
      o = img;
      break;
    }
    case 'texte': {
      const police = policeReelle(c.police);
      await chargerPolice(police, c.gras);
      o = new Textbox(c.texte, {
        ...base,
        width: c.largeur,
        fontFamily: police,
        fontSize: c.taille,
        fontWeight: c.gras ? 'bold' : 'normal',
        fontStyle: c.italique ? 'italic' : 'normal',
        textAlign: c.align,
        lineHeight: c.interligne,
        charSpacing: c.espacement,
        fill: versFabric(c.remplissage),
        splitByGrapheme: false,
      });
      Object.assign(m, { remplissage: c.remplissage, contour: c.contour });
      appliquerContourForme(o, c.contour, true);
      break;
    }
    case 'rect':
      o = new Rect({ ...base, width: c.l, height: c.h, rx: c.rayon, ry: c.rayon, fill: versFabric(c.remplissage) });
      Object.assign(m, { remplissage: c.remplissage, contour: c.contour, rayon: c.rayon });
      appliquerContourForme(o, c.contour, false);
      break;
    case 'ellipse':
      o = new Ellipse({ ...base, rx: c.l / 2, ry: c.h / 2, fill: versFabric(c.remplissage) });
      Object.assign(m, { remplissage: c.remplissage, contour: c.contour });
      appliquerContourForme(o, c.contour, false);
      break;
    case 'polygone':
      o = new Polygon(pointsPolygone(c.l, c.h, c.cotes, c.creux), { ...base, fill: versFabric(c.remplissage) });
      o.set({ left: c.x, top: c.y });
      Object.assign(m, { remplissage: c.remplissage, contour: c.contour, cotes: c.cotes, creux: c.creux });
      appliquerContourForme(o, c.contour, false);
      break;
    case 'groupe': {
      const enfants = await Promise.all(c.enfants.map(construireObjet));
      o = new Group(enfants, { originX: 'center', originY: 'center' });
      o.set({ opacity: c.opacite, visible: c.visible, shadow: ombreFabric(c.ombre), globalCompositeOperation: c.fusion ?? 'source-over' });
      if (c.disposition) m.disposition = { ...c.disposition };
      break;
    }
  }
  if (c.composant) m.composant = { ...c.composant };
  if (c.instance) m.instance = structuredClone(c.instance);
  if (!meta(o)) poserMeta(o, m);
  if (c.flou && c.flou > 0) poserFlou(o, c.flou);
  if (c.ombresSup?.length || ('contoursSup' in c && c.contoursSup?.length)) poserEffetsSup(o, c.ombresSup, c.contoursSup);
  if (c.masque) {
    const masque = await construireObjet(c.masque);
    masque.absolutePositioned = false;
    o.clipPath = masque;
    forcerCacheMasque(o);
  }
  appliquerVerrou(o);
  o.setCoords();
  return o;
}

/**
 * Fabric dessine le masque (clipPath) seulement depuis le cache de l'objet : un objet masqué qui ne se met pas en
 * cache (ex. groupe dont un enfant a une ombre) plante (« reading 'forEach' » dans createClipPathLayer). On force le cache.
 */
export function forcerCacheMasque(o: FabricObject): void {
  const x = o as unknown as { shouldCache: () => boolean; ownCaching?: boolean };
  o.objectCaching = true;
  x.shouldCache = () => {
    x.ownCaching = true;
    return true;
  };
}

export function appliquerVerrou(o: FabricObject): void {
  const v = meta(o)?.verrou;
  o.set({ selectable: !v, evented: !v });
}

// ---------- Objets → document ----------

function urlSource(m: Meta): string {
  if (!m.source) return '';
  if (m.cacheSrc && m.cacheSrc.version === (m.version ?? 0)) return m.cacheSrc.url;
  const url = m.source.toDataURL('image/png');
  m.cacheSrc = { version: m.version ?? 0, url };
  return url;
}

/** Transformation en coordonnées de la toile (objet dans un groupe → décomposé). */
function transformAbsolue(o: FabricObject) {
  if (!o.group) return { x: o.left, y: o.top, angle: o.angle, sx: o.scaleX, sy: o.scaleY, flipX: o.flipX, flipY: o.flipY };
  const d = util.qrDecompose(o.calcTransformMatrix());
  return { x: d.translateX, y: d.translateY, angle: d.angle, sx: Math.abs(d.scaleX), sy: Math.abs(d.scaleY), flipX: d.scaleX < 0, flipY: d.scaleY < 0 };
}

export function serialiserObjet(o: FabricObject): CalqueDoc {
  const m = meta(o) ?? { id: nouvelId(), nom: 'Calque', type: 'rect', verrou: false };
  const t = transformAbsolue(o);
  const base: Base = {
    id: m.id,
    nom: m.nom,
    visible: o.visible !== false,
    verrou: !!m.verrou,
    opacite: o.opacity ?? 1,
    ...t,
    ombre: ombreDoc(o.shadow as Shadow | null),
    fusion: modeFusionValide(o.globalCompositeOperation),
    flou: m.flou && m.flou > 0 ? m.flou : undefined,
    ombresSup: m.ombresSup?.length ? m.ombresSup.map((s) => ({ ...s })) : undefined,
    contoursSup: m.contoursSup?.length && !(o instanceof Group) ? m.contoursSup.map((c) => ({ ...c })) : undefined,
    masque: o.clipPath ? serialiserObjet(o.clipPath as FabricObject) : null,
    ...(m.composant ? { composant: { ...m.composant } } : {}),
    ...(m.instance ? { instance: structuredClone(m.instance) } : {}),
  };
  if (base.masque)
    Object.assign(base.masque, { x: o.clipPath!.left, y: o.clipPath!.top, angle: o.clipPath!.angle, sx: o.clipPath!.scaleX, sy: o.clipPath!.scaleY });
  if (o instanceof ObjetImage)
    return { ...base, type: 'image', src: urlSource(m), reglages: { ...REGLAGES_NEUTRES, ...m.reglages }, contour: m.contour ?? null };
  if (o instanceof Textbox)
    return {
      ...base,
      type: 'texte',
      texte: o.text,
      police: o.fontFamily ?? 'Luckiest Guy',
      taille: o.fontSize ?? 40,
      gras: o.fontWeight === 'bold' || Number(o.fontWeight) >= 600,
      italique: o.fontStyle === 'italic',
      align: (['left', 'center', 'right'].includes(o.textAlign) ? o.textAlign : 'left') as 'left' | 'center' | 'right',
      remplissage: m.remplissage ?? '#ffffff',
      largeur: o.width,
      interligne: o.lineHeight ?? 1.16,
      espacement: o.charSpacing ?? 0,
      contour: m.contour ?? null,
    };
  if (o instanceof Group)
    return { ...base, type: 'groupe', enfants: o.getObjects().map(serialiserObjet), ...(m.disposition ? { disposition: { ...m.disposition } } : {}) };
  if (o instanceof Ellipse) return { ...base, type: 'ellipse', l: o.rx * 2, h: o.ry * 2, remplissage: m.remplissage ?? '#ffffff', contour: m.contour ?? null };
  if (o instanceof Polygon) {
    return {
      ...base,
      type: 'polygone',
      l: largeurPolygone(o),
      h: hauteurPolygone(o),
      cotes: m.cotes ?? 5,
      creux: m.creux ?? 0,
      remplissage: m.remplissage ?? '#ffffff',
      contour: m.contour ?? null,
    };
  }
  const r = o as Rect;
  return { ...base, type: 'rect', l: r.width, h: r.height, rayon: m.rayon ?? r.rx ?? 0, remplissage: m.remplissage ?? '#ffffff', contour: m.contour ?? null };
}

const largeurPolygone = (o: Polygon) => {
  const xs = o.points.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs);
};
const hauteurPolygone = (o: Polygon) => {
  const ys = o.points.map((p) => p.y);
  return Math.max(...ys) - Math.min(...ys);
};

// ---------- Rendu ----------

/** Dessine le document à l'échelle voulue (fond transparent). */
export async function rendreDoc(doc: DocImage, echelle = 1): Promise<HTMLCanvasElement> {
  const l = Math.max(1, Math.round(doc.largeur * echelle));
  const h = Math.max(1, Math.round(doc.hauteur * echelle));
  const el = canvasDe(l, h);
  const sc = new StaticCanvas(el, { width: l, height: h, enableRetinaScaling: false, renderOnAddRemove: false });
  try {
    const objets = await Promise.all(doc.calques.map(construireObjet));
    for (const o of objets) sc.add(o);
    sc.setZoom(echelle);
    sc.renderAll();
    const sortie = canvasDe(l, h);
    ctx2d(sortie).drawImage(sc.lowerCanvasEl, 0, 0);
    return sortie;
  } finally {
    void sc.dispose();
  }
}

export function canvasEnPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((ok, ko) =>
    c.toBlob((b) => {
      if (!b) return ko(new Error('Image vide.'));
      void b.arrayBuffer().then((a) => ok(new Uint8Array(a)));
    }, 'image/png'),
  );
}

/** Copie réduite (côté le plus long = `max`), pour les miniatures et les aperçus. */
export function reduire(c: HTMLCanvasElement, max: number, fond?: string): HTMLCanvasElement {
  const e = Math.min(1, max / Math.max(c.width, c.height));
  const r = canvasDe(c.width * e, c.height * e);
  const ctx = ctx2d(r);
  if (fond) {
    ctx.fillStyle = fond;
    ctx.fillRect(0, 0, r.width, r.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, r.width, r.height);
  return r;
}

/** Nouveau document avec une image (l'image donne la taille, 4096 px au plus). */
export async function docDepuisImage(url: string, nom: string): Promise<DocImage> {
  const c = await canvasDepuisUrl(url);
  const e = Math.min(1, 4096 / Math.max(c.width, c.height));
  const l = Math.round(c.width * e);
  const h = Math.round(c.height * e);
  return { version: 1, largeur: l, hauteur: h, calques: [calqueImage(url, nom, l / 2, h / 2, e)] };
}

export function calqueImage(src: string, nom: string, x: number, y: number, echelle = 1): CalqueImage {
  return {
    id: nouvelId(),
    nom,
    type: 'image',
    visible: true,
    verrou: false,
    opacite: 1,
    x,
    y,
    angle: 0,
    sx: echelle,
    sy: echelle,
    flipX: false,
    flipY: false,
    ombre: null,
    masque: null,
    src,
    reglages: { ...REGLAGES_NEUTRES },
    contour: null,
  };
}

export function baseCalque(nom: string, x: number, y: number): Base {
  return { id: nouvelId(), nom, visible: true, verrou: false, opacite: 1, x, y, angle: 0, sx: 1, sy: 1, flipX: false, flipY: false, ombre: null, masque: null };
}

/** Taille d'un calque à l'écran (avant rotation), pour les opérations. */
export async function tailleNaturelle(c: CalqueDoc): Promise<{ l: number; h: number }> {
  switch (c.type) {
    case 'image': {
      const s = await canvasDepuisUrl(c.src);
      return { l: s.width, h: s.height };
    }
    case 'texte':
      return { l: c.largeur, h: c.taille * c.interligne };
    case 'groupe':
      return { l: 0, h: 0 };
    default:
      return { l: c.l, h: c.h };
  }
}
