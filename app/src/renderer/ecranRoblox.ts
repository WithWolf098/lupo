/**
 * Aperçu des écrans Roblox (ScreenGui écrit en `.model.json`, le format que la synchro envoie tel quel dans Studio).
 * Lecture du fichier → mise en page façon Roblox (UDim2, AnchorPoint, UIListLayout, UIGridLayout, UIPadding,
 * contraintes, AutomaticSize, ScrollingFrame) → dessin sur un canvas 2D dans un appareil simulé → examen
 * (hors écran, sous les commandes tactiles, texte coupé ou trop petit, boutons trop petits…).
 * Le même code sert à l'onglet d'aperçu et à l'outil `voir_ecran` des agents. Rendu approché, jamais garanti identique.
 */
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
import { decoderDds } from './dds';

// ---------- Appareils ----------

export type GenreAppareil = 'ordinateur' | 'telephone' | 'tablette';
export interface Appareil {
  id: string;
  nom: string;
  genre: GenreAppareil;
  /** Taille de l'écran en paysage, en points (= pixels d'interface Roblox). */
  l: number;
  h: number;
  /** Zones non sûres (encoche, barre d'accueil) en paysage. */
  sur: { g: number; d: number; b: number };
  encoche?: 'ile' | 'encoche' | 'trou';
  coins: number;
  defaut?: boolean;
}

/** Les 14 appareils (mêmes familles que VibeStarter). Tailles en points, en paysage. */
export const APPAREILS: Appareil[] = [
  { id: 'hd', nom: 'HD 1280×720', genre: 'ordinateur', l: 1280, h: 720, sur: { g: 0, d: 0, b: 0 }, coins: 0, defaut: true },
  { id: 'portable', nom: 'Portable 1366×768', genre: 'ordinateur', l: 1366, h: 768, sur: { g: 0, d: 0, b: 0 }, coins: 0 },
  { id: 'fullhd', nom: 'Full HD 1920×1080', genre: 'ordinateur', l: 1920, h: 1080, sur: { g: 0, d: 0, b: 0 }, coins: 0 },
  { id: 'qhd', nom: 'QHD 2560×1440', genre: 'ordinateur', l: 2560, h: 1440, sur: { g: 0, d: 0, b: 0 }, coins: 0 },
  { id: 'iphone16promax', nom: 'iPhone 16 Pro Max', genre: 'telephone', l: 956, h: 440, sur: { g: 62, d: 62, b: 20 }, encoche: 'ile', coins: 55 },
  { id: 'iphone16pro', nom: 'iPhone 16 Pro', genre: 'telephone', l: 874, h: 402, sur: { g: 62, d: 62, b: 20 }, encoche: 'ile', coins: 55 },
  { id: 'iphone16', nom: 'iPhone 15 / 16', genre: 'telephone', l: 852, h: 393, sur: { g: 59, d: 59, b: 21 }, encoche: 'ile', coins: 55, defaut: true },
  { id: 'iphone14', nom: 'iPhone 13 / 14', genre: 'telephone', l: 844, h: 390, sur: { g: 47, d: 47, b: 21 }, encoche: 'encoche', coins: 47 },
  { id: 'iphonese', nom: 'iPhone SE', genre: 'telephone', l: 667, h: 375, sur: { g: 0, d: 0, b: 0 }, coins: 0 },
  { id: 'pixel7', nom: 'Pixel 7', genre: 'telephone', l: 915, h: 412, sur: { g: 0, d: 0, b: 0 }, encoche: 'trou', coins: 30 },
  { id: 'galaxys8', nom: 'Galaxy S8+', genre: 'telephone', l: 740, h: 360, sur: { g: 0, d: 0, b: 0 }, coins: 24 },
  { id: 'ipad', nom: 'iPad / iPad Air', genre: 'tablette', l: 1180, h: 820, sur: { g: 0, d: 0, b: 20 }, coins: 18, defaut: true },
  { id: 'ipadmini', nom: 'iPad mini', genre: 'tablette', l: 1133, h: 744, sur: { g: 0, d: 0, b: 20 }, coins: 18 },
  { id: 'ipadpro', nom: 'iPad Pro 13″', genre: 'tablette', l: 1376, h: 1032, sur: { g: 0, d: 0, b: 20 }, coins: 18 },
];
export const appareilDe = (id?: string) => APPAREILS.find((a) => a.id === id) ?? APPAREILS.find((a) => a.defaut)!;
export const appareilParDefaut = (g: GenreAppareil) => APPAREILS.find((a) => a.genre === g && a.defaut)!;

/** Hauteur de la barre du haut de Roblox (boutons menu / chat), réservée sauf IgnoreGuiInset. */
export const BARRE_ROBLOX = 58;

// ---------- Lecture du fichier ----------

export interface NoeudUi {
  id: string;
  classe: string;
  nom: string;
  p: Record<string, unknown>;
  /** Attributs (clé `attributes` de Rojo ou propriété `Attributes`). */
  a?: Record<string, unknown>;
  enfants: NoeudUi[];
  parent?: NoeudUi;
}

const CLASSES_GUI = new Set(['ScreenGui', 'SurfaceGui', 'BillboardGui']);
const OBJETS_GUI = new Set([
  'Frame',
  'TextLabel',
  'TextButton',
  'TextBox',
  'ImageLabel',
  'ImageButton',
  'ScrollingFrame',
  'CanvasGroup',
  'ViewportFrame',
  'VideoFrame',
]);
const NON_DESSINES = new Set(['ViewportFrame', 'VideoFrame']);
const BOUTONS = new Set(['TextButton', 'ImageButton', 'TextBox']);
const TEXTES = new Set(['TextLabel', 'TextButton', 'TextBox']);
const IMAGES = new Set(['ImageLabel', 'ImageButton']);

const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Un `.model.json` dont la racine est une interface (ScreenGui, Frame…, ou un dossier qui en contient). */
export function estEcranJson(texte: string): boolean {
  try {
    const r = JSON.parse(texte) as unknown;
    if (!estObjet(r)) return false;
    const c = String(r.className ?? r.ClassName ?? '');
    if (CLASSES_GUI.has(c) || OBJETS_GUI.has(c)) return true;
    const enfants = r.children ?? r.Children;
    return c === 'Folder' && Array.isArray(enfants) && enfants.some((e) => estObjet(e) && CLASSES_GUI.has(String(e.className ?? e.ClassName ?? '')));
  } catch {
    return false;
  }
}

export function lireEcran(texte: string, nomFichier: string): { racine: NoeudUi } | { erreur: string } {
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch (e) {
    return { erreur: `JSON invalide : ${(e as Error).message}` };
  }
  if (!estObjet(brut)) return { erreur: 'Le fichier doit contenir un objet { "ClassName": "ScreenGui", … }.' };
  const convertir = (o: Record<string, unknown>, nom: string, id: string, prof: number): NoeudUi => {
    const n: NoeudUi = { id, classe: String(o.className ?? o.ClassName ?? 'Folder'), nom, p: {}, enfants: [] };
    const props = o.properties ?? o.Properties;
    if (estObjet(props)) n.p = props;
    const attrs = {
      ...(estObjet(n.p.Attributes) ? n.p.Attributes : {}),
      ...(estObjet(o.attributes) ? o.attributes : {}),
      ...(estObjet(o.Attributes) ? o.Attributes : {}),
    };
    if (Object.keys(attrs).length) n.a = attrs;
    const enfants = o.children ?? o.Children;
    if (Array.isArray(enfants) && prof < 64)
      enfants.forEach((e, i) => {
        if (estObjet(e)) {
          const enfant = convertir(e, String(e.name ?? e.Name ?? e.className ?? e.ClassName ?? 'Instance'), `${id}/${i}`, prof + 1);
          enfant.parent = n;
          n.enfants.push(enfant);
        }
      });
    return n;
  };
  const nom = nomFichier
    .replace(/^.*[\\/]/, '')
    .replace(/\.model\.json$/i, '')
    .replace(/\.json$/i, '');
  return { racine: convertir(brut, String(brut.name ?? brut.Name ?? nom), '0', 0) };
}

// ---------- Valeurs (format Rojo : explicite { "UDim2": … } ou implicite) ----------

function explicite(v: unknown): [string, unknown] | undefined {
  if (!estObjet(v)) return;
  const cles = Object.keys(v);
  if (cles.length === 1 && /^[A-Z]/.test(cles[0])) return [cles[0], v[cles[0]]];
}
const valeur = (v: unknown) => explicite(v)?.[1] ?? v;
const nombre = (v: unknown, d: number) => {
  const x = valeur(v);
  return typeof x === 'number' && Number.isFinite(x) ? x : d;
};
const booleen = (v: unknown, d: boolean) => {
  const x = valeur(v);
  return typeof x === 'boolean' ? x : d;
};
function chaine(v: unknown, d: string): string {
  const x = valeur(v);
  if (typeof x === 'string') return x;
  if (estObjet(x) && typeof (x.Uri ?? x.uri) === 'string') return String(x.Uri ?? x.uri);
  return d;
}
type U2 = [number, number, number, number];
function udim2(v: unknown, d: U2): U2 {
  const x = valeur(v);
  if (!Array.isArray(x)) return d;
  if (x.length === 2 && Array.isArray(x[0]) && Array.isArray(x[1]))
    return [Number(x[0][0]) || 0, Number(x[0][1]) || 0, Number(x[1][0]) || 0, Number(x[1][1]) || 0];
  if (x.length === 4) return x.map((n) => Number(n) || 0) as U2;
  return d;
}
function udim(v: unknown, d: [number, number]): [number, number] {
  const x = valeur(v);
  return Array.isArray(x) && x.length === 2 ? [Number(x[0]) || 0, Number(x[1]) || 0] : d;
}
function vec2(v: unknown, d: [number, number]): [number, number] {
  const x = valeur(v);
  return Array.isArray(x) && x.length >= 2 ? [Number(x[0]) || 0, Number(x[1]) || 0] : d;
}
type RVB = [number, number, number];
function couleur(v: unknown, d: RVB): RVB {
  const e = explicite(v);
  const x = e ? e[1] : v;
  if (!Array.isArray(x) || x.length < 3) return d;
  const c = x.slice(0, 3).map((n) => Number(n) || 0) as RVB;
  if (e?.[0] === 'Color3uint8' || c.some((n) => n > 1)) return c.map((n) => n / 255) as RVB;
  return c;
}
function rect(v: unknown): [number, number, number, number] | undefined {
  const x = valeur(v);
  if (!Array.isArray(x)) return;
  if (x.length === 2 && Array.isArray(x[0]) && Array.isArray(x[1]))
    return [Number(x[0][0]) || 0, Number(x[0][1]) || 0, Number(x[1][0]) || 0, Number(x[1][1]) || 0];
  if (x.length === 4) return x.map((n) => Number(n) || 0) as [number, number, number, number];
}
type Cle<T> = { t: number; v: T };
function sequence<T>(v: unknown, lire: (k: Record<string, unknown>) => T | undefined, simple: (x: unknown) => T | undefined): Cle<T>[] | undefined {
  const x = valeur(v);
  const s = simple(x);
  if (s !== undefined)
    return [
      { t: 0, v: s },
      { t: 1, v: s },
    ];
  const liste = estObjet(x) ? (x.keypoints ?? x.Keypoints) : x;
  if (!Array.isArray(liste)) return;
  const r: Cle<T>[] = [];
  for (const k of liste) {
    if (!estObjet(k)) continue;
    const val = lire(k);
    if (val !== undefined) r.push({ t: Number(k.time ?? k.Time ?? 0) || 0, v: val });
  }
  return r.length ? r.sort((a, b) => a.t - b.t) : undefined;
}
export const seqNombres = (v: unknown) =>
  sequence<number>(
    v,
    (k) => (typeof (k.value ?? k.Value) === 'number' ? Number(k.value ?? k.Value) : undefined),
    (x) => (typeof x === 'number' ? x : undefined),
  );
export const seqCouleurs = (v: unknown) =>
  sequence<RVB>(
    v,
    (k) => couleur(k.color ?? k.Color ?? k.value, [1, 1, 1]),
    (x) => (Array.isArray(x) && x.length === 3 && typeof x[0] === 'number' ? couleur(x, [1, 1, 1]) : undefined),
  );
export function evaluer<T>(seq: Cle<T>[], t: number, mix: (a: T, b: T, f: number) => T): T {
  if (t <= seq[0].t) return seq[0].v;
  for (let i = 1; i < seq.length; i++) if (t <= seq[i].t) return mix(seq[i - 1].v, seq[i].v, (t - seq[i - 1].t) / Math.max(1e-6, seq[i].t - seq[i - 1].t));
  return seq[seq.length - 1].v;
}
export {
  udim2 as udim2Roblox,
  udim as udimRoblox,
  couleur as couleurRoblox,
  nombre as nombreRoblox,
  booleen as booleenRoblox,
  chaine as chaineRoblox,
  vec2 as vec2Roblox,
  valeur as valeurRoblox,
  explicite as expliciteRoblox,
  estObjet,
};

/** Énumérations : nom (« Center ») ou nombre (valeur Roblox) → nom. */
const ENUMS: Record<string, string[]> = {
  TextXAlignment: ['Left', 'Right', 'Center'],
  TextYAlignment: ['Top', 'Center', 'Bottom'],
  FillDirection: ['Horizontal', 'Vertical'],
  HorizontalAlignment: ['Center', 'Left', 'Right'],
  VerticalAlignment: ['Center', 'Top', 'Bottom'],
  SortOrder: ['Name', 'Custom', 'LayoutOrder'],
  ScaleType: ['Stretch', 'Slice', 'Tile', 'Fit', 'Crop'],
  AutomaticSize: ['None', 'X', 'Y', 'XY'],
  ApplyStrokeMode: ['Contextual', 'Border'],
  ZIndexBehavior: ['Global', 'Sibling'],
  ScreenInsets: ['None', 'DeviceSafeInsets', 'CoreUISafeInsets', 'TopbarSafeInsets'],
  AspectType: ['FitWithinMaxSize', 'ScaleWithParentSize'],
  DominantAxis: ['Width', 'Height'],
  TextTruncate: ['None', 'AtEnd', 'SplitWord'],
};
function enumv(v: unknown, nomEnum: string, d: string): string {
  const x = valeur(v);
  if (typeof x === 'string') return x.replace(/^Enum\.\w+\./, '');
  if (typeof x === 'number') return ENUMS[nomEnum]?.[x] ?? d;
  return d;
}

// ---------- Polices ----------

/** Famille Roblox → police CSS embarquée (libre). `approchee` = pas la vraie police de Roblox. */
const FAMILLES: [RegExp, string, boolean][] = [
  [/^(gotham|gothamssm|buildersans|montserrat)/i, '"Montserrat Variable"', true],
  [/^sourcesans/i, '"Source Sans 3 Variable"', false],
  [/^roboto(?!mono)/i, '"Roboto Variable"', false],
  [/^(robotomono|code|inconsolata)/i, '"Cascadia Mono", Consolas, monospace', true],
  [/^fredoka/i, '"Fredoka One"', false],
  [/^luckiest/i, '"Luckiest Guy"', false],
  [/^bangers/i, '"Bangers"', false],
  [/^(pressstart|arcade)/i, '"Press Start 2P"', false],
  [/^creepster/i, '"Creepster"', false],
  [/^permanentmarker/i, '"Permanent Marker"', false],
  [/^(comicneue|cartoon)/i, '"Comic Neue"', false],
  [/^(oswald|highway|scifi|michroma|titillium|jura|sarpanch)/i, '"Oswald Variable"', true],
  [/^nunito/i, '"Nunito Variable"', false],
  [/^(arial|arimo|legacy)/i, 'Arial, sans-serif', false],
  [/^(merriweather|garamond|antique|fantasy|bodoni|grenze)/i, 'Georgia, serif', true],
];
const POIDS: Record<string, number> = {
  Thin: 100,
  ExtraLight: 200,
  Light: 300,
  Regular: 400,
  Medium: 500,
  SemiBold: 600,
  Bold: 700,
  ExtraBold: 800,
  Heavy: 900,
};

export interface Police {
  css: string;
  poids: number;
  italique: boolean;
  famille: string;
  approchee: boolean;
}
function famillePolice(famille: string): { css: string; approchee: boolean } {
  for (const [re, css, approchee] of FAMILLES) if (re.test(famille)) return { css, approchee };
  return { css: '"Montserrat Variable"', approchee: true };
}
function policeDe(n: NoeudUi): Police {
  const ff = valeur(n.p.FontFace);
  if (estObjet(ff)) {
    const famille =
      String(ff.family ?? ff.Family ?? '')
        .replace(/^.*\//, '')
        .replace(/\.json$/i, '') || 'SourceSansPro';
    const f = famillePolice(famille);
    return { ...f, famille, poids: POIDS[String(ff.weight ?? ff.Weight ?? 'Regular')] ?? 400, italique: String(ff.style ?? ff.Style ?? '') === 'Italic' };
  }
  const ancien = enumv(n.p.Font, 'Font', 'SourceSans');
  const m = /^(.*?)(Thin|ExtraLight|Light|Medium|Semibold|SemiBold|Bold|ExtraBold|Black|Heavy)?(Italic)?$/.exec(ancien)!;
  const famille = m[1] || ancien;
  const poidsNom = m[2] === 'Semibold' ? 'SemiBold' : m[2] === 'Black' ? 'Heavy' : (m[2] ?? 'Regular');
  return { ...famillePolice(famille), famille, poids: POIDS[poidsNom] ?? 400, italique: !!m[3] };
}
const cssPolice = (p: Police, taille: number, gras = false, ital = false) =>
  `${p.italique || ital ? 'italic ' : ''}${gras ? Math.max(700, p.poids) : p.poids} ${taille}px ${p.css}`;

/** Charge les polices utilisées par l'écran (à attendre avant de dessiner, sinon la mesure du texte est fausse). */
export async function chargerPolices(racine: NoeudUi): Promise<void> {
  const css = new Set<string>();
  const parcourir = (n: NoeudUi) => {
    if (TEXTES.has(n.classe)) {
      const p = policeDe(n);
      css.add(cssPolice(p, 16));
      css.add(cssPolice(p, 16, true));
    }
    n.enfants.forEach(parcourir);
  };
  parcourir(racine);
  await Promise.all([...css].map((c) => document.fonts.load(c).catch(() => [])));
}

// ---------- Mise en page ----------

interface Boite {
  n: NoeudUi;
  /** Position relative au parent pendant la mise en page, puis absolue (points de l'écran). */
  x: number;
  y: number;
  w: number;
  h: number;
  enfants: Boite[];
  /** ScrollingFrame : décalage de la toile et sa taille. */
  defile?: { cx: number; cy: number; cw: number; ch: number };
  echelle: number;
}

const modificateur = (n: NoeudUi, classe: string) => n.enfants.find((e) => e.classe === classe);
const visible = (n: NoeudUi, forces: Map<string, boolean>) => forces.get(n.id) ?? booleen(n.p.Visible, true);

const TAILLE_DEFAUT: Record<string, U2> = { TextLabel: [0, 200, 0, 50], TextButton: [0, 200, 0, 50], TextBox: [0, 200, 0, 50] };

interface Contexte {
  forces: Map<string, boolean>;
  defilement: Map<string, { x: number; y: number }>;
  mesure: CanvasRenderingContext2D;
}

function padding(n: NoeudUi, w: number, h: number) {
  const p = modificateur(n, 'UIPadding');
  if (!p) return { g: 0, d: 0, h: 0, b: 0 };
  const u = (k: string, base: number) => {
    const [s, o] = udim(p.p[k], [0, 0]);
    return s * base + o;
  };
  return { g: u('PaddingLeft', w), d: u('PaddingRight', w), h: u('PaddingTop', h), b: u('PaddingBottom', h) };
}

function contraindre(n: NoeudUi, w: number, h: number): [number, number] {
  const sc = modificateur(n, 'UISizeConstraint');
  if (sc) {
    const [minx, miny] = vec2(sc.p.MinSize, [0, 0]);
    const [maxx, maxy] = vec2(sc.p.MaxSize, [Infinity, Infinity]);
    w = Math.min(Math.max(w, minx), maxx);
    h = Math.min(Math.max(h, miny), maxy);
  }
  const ar = modificateur(n, 'UIAspectRatioConstraint');
  if (ar) {
    const r = Math.max(0.001, nombre(ar.p.AspectRatio, 1));
    if (enumv(ar.p.AspectType, 'AspectType', 'FitWithinMaxSize') === 'ScaleWithParentSize') {
      if (enumv(ar.p.DominantAxis, 'DominantAxis', 'Width') === 'Width') h = w / r;
      else w = h * r;
    } else if (w / Math.max(h, 0.001) > r) w = h * r;
    else h = w / r;
  }
  return [w, h];
}

/** Mesure un objet et met en page ses enfants (coordonnées relatives à son coin haut-gauche). */
function mesurer(n: NoeudUi, zw: number, zh: number, c: Contexte, tailleForcee?: [number, number]): Boite {
  const [sx, ox, sy, oy] = udim2(n.p.Size, TAILLE_DEFAUT[n.classe] ?? [0, 100, 0, 100]);
  const [w, h] = tailleForcee ?? contraindre(n, zw * sx + ox, zh * sy + oy);
  const auto = enumv(n.p.AutomaticSize, 'AutomaticSize', 'None');
  const pad = padding(n, w, h);
  const b: Boite = { n, x: 0, y: 0, w, h, enfants: [], echelle: nombre(modificateur(n, 'UIScale')?.p.Scale, 1) };

  let cw = w - pad.g - pad.d;
  let ch = h - pad.h - pad.b;
  const defilant = n.classe === 'ScrollingFrame';
  if (defilant) {
    // La toile n'est jamais plus petite que la fenêtre du ScrollingFrame.
    const [csx, cox, csy, coy] = udim2(n.p.CanvasSize, [0, 0, 2, 0]);
    cw = Math.max(csx * w + cox, w) - pad.g - pad.d;
    ch = Math.max(csy * h + coy, h) - pad.h - pad.b;
  }
  b.enfants = disposer(n, Math.max(0, cw), Math.max(0, ch), c);
  for (const e of b.enfants) {
    e.x += pad.g;
    e.y += pad.h;
  }
  // Étendue du contenu (pour AutomaticSize et AutomaticCanvasSize).
  let ex = 0;
  let ey = 0;
  for (const e of b.enfants) {
    ex = Math.max(ex, e.x + e.w);
    ey = Math.max(ey, e.y + e.h);
  }
  if (TEXTES.has(n.classe) && auto !== 'None') {
    const t = poserTexte(n, auto.includes('X') ? 100000 : w - pad.g - pad.d, 100000, c.mesure);
    ex = Math.max(ex, t.largeur + pad.g);
    ey = Math.max(ey, t.hauteur + pad.h);
  }
  if (!defilant) {
    if (auto.includes('X')) b.w = Math.max(w, ex + pad.d);
    if (auto.includes('Y')) b.h = Math.max(h, ey + pad.b);
  } else {
    const [csx, cox, csy, coy] = udim2(n.p.CanvasSize, [0, 0, 2, 0]);
    let tw = Math.max(csx * w + cox, w);
    let th = Math.max(csy * h + coy, h);
    const ac = enumv(n.p.AutomaticCanvasSize, 'AutomaticSize', 'None');
    if (ac.includes('X')) tw = Math.max(tw, ex + pad.d);
    if (ac.includes('Y')) th = Math.max(th, ey + pad.b);
    const pos = c.defilement.get(n.id) ?? { x: 0, y: 0 };
    const cx = Math.min(Math.max(0, pos.x), Math.max(0, tw - w));
    const cy = Math.min(Math.max(0, pos.y), Math.max(0, th - h));
    b.defile = { cx, cy, cw: tw, ch: th };
  }
  return b;
}

function trier(liste: NoeudUi[], ordre: string): NoeudUi[] {
  const r = [...liste];
  if (ordre === 'Name') r.sort((a, b) => a.nom.localeCompare(b.nom));
  else r.sort((a, b) => nombre(a.p.LayoutOrder, 0) - nombre(b.p.LayoutOrder, 0));
  return r;
}

/** Met en page les enfants visuels d'un conteneur dont la zone de contenu fait cw × ch. */
function disposer(parent: NoeudUi, cw: number, ch: number, c: Contexte): Boite[] {
  const enfants = parent.enfants.filter((e) => (OBJETS_GUI.has(e.classe) || e.classe === 'Folder') && visible(e, c.forces));
  // Un Folder ne compte pas pour la mise en page : ses enfants sont mis en page dans la même zone.
  const aplatir = (l: NoeudUi[]): NoeudUi[] =>
    l.flatMap((e) => (e.classe === 'Folder' ? aplatir(e.enfants.filter((x) => OBJETS_GUI.has(x.classe) && visible(x, c.forces))) : [e]));
  const objets = aplatir(enfants);
  const liste = modificateur(parent, 'UIListLayout');
  const grille = modificateur(parent, 'UIGridLayout');

  if (grille) {
    const ordre = trier(objets, enumv(grille.p.SortOrder, 'SortOrder', 'LayoutOrder'));
    const [csx, cox, csy, coy] = udim2(grille.p.CellSize, [0, 100, 0, 100]);
    const [psx, pox, psy, poy] = udim2(grille.p.CellPadding, [0, 5, 0, 5]);
    const cl = csx * cw + cox;
    const chh = csy * ch + coy;
    const px = psx * cw + pox;
    const py = psy * ch + poy;
    const horizontal = enumv(grille.p.FillDirection, 'FillDirection', 'Horizontal') === 'Horizontal';
    const max = Math.max(0, Math.floor(nombre(grille.p.FillDirectionMaxCells, 0)));
    let parLigne = horizontal ? Math.max(1, Math.floor((cw + px) / Math.max(1, cl + px))) : Math.max(1, Math.floor((ch + py) / Math.max(1, chh + py)));
    if (max > 0) parLigne = Math.min(parLigne, max);
    const boites = ordre.map((e, i) => {
      const b = mesurer(e, cw, ch, c, [cl, chh]);
      const a = i % parLigne;
      const l = Math.floor(i / parLigne);
      b.x = horizontal ? a * (cl + px) : l * (cl + px);
      b.y = horizontal ? l * (chh + py) : a * (chh + py);
      return b;
    });
    const lignes = Math.ceil(ordre.length / parLigne);
    const nbX = horizontal ? Math.min(parLigne, ordre.length) : lignes;
    const nbY = horizontal ? lignes : Math.min(parLigne, ordre.length);
    const totalX = nbX * cl + Math.max(0, nbX - 1) * px;
    const totalY = nbY * chh + Math.max(0, nbY - 1) * py;
    const ha = enumv(grille.p.HorizontalAlignment, 'HorizontalAlignment', 'Left');
    const va = enumv(grille.p.VerticalAlignment, 'VerticalAlignment', 'Top');
    const dx = ha === 'Center' ? (cw - totalX) / 2 : ha === 'Right' ? cw - totalX : 0;
    const dy = va === 'Center' ? (ch - totalY) / 2 : va === 'Bottom' ? ch - totalY : 0;
    for (const b of boites) {
      b.x += dx;
      b.y += dy;
    }
    return boites;
  }

  if (liste) {
    const ordre = trier(objets, enumv(liste.p.SortOrder, 'SortOrder', 'LayoutOrder'));
    const horizontal = enumv(liste.p.FillDirection, 'FillDirection', 'Vertical') === 'Horizontal';
    const [ps, po] = udim(liste.p.Padding, [0, 0]);
    const ecart = ps * (horizontal ? cw : ch) + po;
    const ha = enumv(liste.p.HorizontalAlignment, 'HorizontalAlignment', 'Left');
    const va = enumv(liste.p.VerticalAlignment, 'VerticalAlignment', 'Top');
    const boites = ordre.map((e) => mesurer(e, cw, ch, c));
    const retour = booleen(liste.p.Wraps, false);
    // Lignes (une seule sans « Wraps »).
    const lignes: Boite[][] = [[]];
    let cumul = 0;
    for (const b of boites) {
      const t = horizontal ? b.w : b.h;
      const ligne = lignes[lignes.length - 1];
      if (retour && ligne.length && cumul + ecart + t > (horizontal ? cw : ch) + 0.5) {
        lignes.push([b]);
        cumul = t;
      } else {
        cumul += (ligne.length ? ecart : 0) + t;
        ligne.push(b);
      }
    }
    let travers = 0;
    for (const ligne of lignes) {
      const total = ligne.reduce((s, b) => s + (horizontal ? b.w : b.h), 0) + Math.max(0, ligne.length - 1) * ecart;
      const epaisseur = Math.max(0, ...ligne.map((b) => (horizontal ? b.h : b.w)));
      const libre = (horizontal ? cw : ch) - total;
      const align = horizontal ? ha : va;
      let pos = align === 'Center' ? libre / 2 : align === 'Right' || align === 'Bottom' ? libre : 0;
      for (const b of ligne) {
        if (horizontal) {
          b.x = pos;
          const zone = lignes.length > 1 ? epaisseur : ch;
          b.y = travers + (va === 'Center' ? (zone - b.h) / 2 : va === 'Bottom' ? zone - b.h : 0);
          pos += b.w + ecart;
        } else {
          b.y = pos;
          const zone = lignes.length > 1 ? epaisseur : cw;
          b.x = travers + (ha === 'Center' ? (zone - b.w) / 2 : ha === 'Right' ? zone - b.w : 0);
          pos += b.h + ecart;
        }
      }
      travers += epaisseur + ecart;
    }
    return boites;
  }

  return objets.map((e) => {
    const b = mesurer(e, cw, ch, c);
    const [psx, pox, psy, poy] = udim2(e.p.Position, [0, 0, 0, 0]);
    const [ax, ay] = vec2(e.p.AnchorPoint, [0, 0]);
    b.x = cw * psx + pox - ax * b.w;
    b.y = ch * psy + poy - ay * b.h;
    return b;
  });
}

/** Passe en coordonnées absolues (un ScrollingFrame décale ses enfants). */
function absolu(b: Boite, ox: number, oy: number): void {
  b.x += ox;
  b.y += oy;
  const dx = b.x - (b.defile?.cx ?? 0);
  const dy = b.y - (b.defile?.cy ?? 0);
  for (const e of b.enfants) absolu(e, dx, dy);
}

// ---------- Zones de l'écran ----------

interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Zone d'un ScreenGui selon ScreenInsets / IgnoreGuiInset. */
function zoneGui(gui: NoeudUi | undefined, a: Appareil): Zone {
  const s = a.sur;
  const sure = { x: s.g, y: 0, w: a.l - s.g - s.d, h: a.h - s.b };
  let mode = gui ? enumv(gui.p.ScreenInsets, 'ScreenInsets', '') : '';
  if (!mode) mode = gui && booleen(gui.p.IgnoreGuiInset, false) ? 'None' : 'CoreUISafeInsets';
  if (mode === 'None') return { x: 0, y: 0, w: a.l, h: a.h };
  if (mode === 'DeviceSafeInsets') return sure;
  if (mode === 'TopbarSafeInsets') return { ...sure, h: BARRE_ROBLOX };
  return { x: sure.x, y: BARRE_ROBLOX, w: sure.w, h: sure.h - BARRE_ROBLOX };
}

/** Commandes tactiles de Roblox (TouchGui : joystick + bouton saut), mêmes formules que les scripts du joueur. */
export function commandesTactiles(a: Appareil): { saut: Zone; joystick: Zone } | null {
  if (a.genre === 'ordinateur') return null;
  const z = zoneGui(undefined, a);
  const petit = Math.min(a.l, a.h) <= 500;
  const t = petit ? 70 : 120;
  const saut = { x: z.x + z.w - (t * 1.5 - 10), y: z.y + z.h - (petit ? t + 20 : t * 1.75), w: t, h: t };
  const joystick = { x: z.x + (petit ? t / 2 - 10 : t / 2), y: z.y + z.h - (petit ? t + 20 : t * 1.75), w: t, h: t };
  return { saut, joystick };
}

/** Boutons de la barre Roblox (menu, chat…) en haut à gauche. */
const zoneBarre = (a: Appareil): Zone => ({ x: a.sur.g + 12, y: 12, w: 140, h: 44 });

// ---------- Texte ----------

interface Morceau {
  t: string;
  gras: boolean;
  ital: boolean;
  souligne: boolean;
  couleur?: string;
  taille?: number;
  espace: boolean;
}
interface LigneTexte {
  morceaux: (Morceau & { largeur: number })[];
  largeur: number;
}
interface TexteMis {
  lignes: LigneTexte[];
  taille: number;
  largeur: number;
  hauteur: number;
  coupe: boolean;
}

const hex = (c: RVB) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

/** Texte riche (RichText) : <b> <i> <u> <font color size> <br>, le reste des balises est retiré. */
function morceaux(texte: string, riche: boolean): Morceau[] {
  const base: Omit<Morceau, 't' | 'espace'> = { gras: false, ital: false, souligne: false };
  const r: Morceau[] = [];
  const pile: Omit<Morceau, 't' | 'espace'>[] = [base];
  const pousser = (t: string) => {
    const style = pile[pile.length - 1];
    for (const part of t.split(/(\s+|\n)/)) {
      if (!part) continue;
      if (part.includes('\n')) {
        for (let i = 0; i < part.split('\n').length - 1; i++) r.push({ ...style, t: '\n', espace: true });
        continue;
      }
      r.push({ ...style, t: part, espace: /^\s+$/.test(part) });
    }
  };
  if (!riche) {
    pousser(texte);
    return r;
  }
  const re = /<(\/?)(\w+)([^>]*)>/g;
  let i = 0;
  let m: RegExpExecArray | null;
  const entites = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  while ((m = re.exec(texte))) {
    pousser(entites(texte.slice(i, m.index)));
    i = m.index + m[0].length;
    const tag = m[2].toLowerCase();
    if (tag === 'br') {
      pousser('\n');
      continue;
    }
    if (m[1]) {
      if (pile.length > 1 && ['b', 'i', 'u', 'font', 'stroke', 's', 'mark', 'sc', 'uc', 'smallcaps', 'uppercase'].includes(tag)) pile.pop();
      continue;
    }
    const s = { ...pile[pile.length - 1] };
    if (tag === 'b') s.gras = true;
    else if (tag === 'i') s.ital = true;
    else if (tag === 'u') s.souligne = true;
    else if (tag === 'font') {
      const coul = /color\s*=\s*["']([^"']+)["']/i.exec(m[3])?.[1];
      if (coul) {
        const rgb = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/i.exec(coul);
        s.couleur = rgb ? `rgb(${rgb[1]},${rgb[2]},${rgb[3]})` : coul;
      }
      const taille = /size\s*=\s*["'](\d+)/i.exec(m[3])?.[1];
      if (taille) s.taille = Number(taille);
      if (/weight\s*=\s*["'](bold|heavy|extrabold|semibold|700|800|900)/i.test(m[3])) s.gras = true;
    } else if (!['stroke', 's', 'mark', 'sc', 'uc', 'smallcaps', 'uppercase'].includes(tag)) continue;
    pile.push(s);
  }
  pousser(entites(texte.slice(i)));
  return r;
}

const texteDe = (n: NoeudUi) => {
  const t = chaine(n.p.Text, n.classe === 'TextBox' ? '' : n.classe === 'TextLabel' ? 'Label' : n.classe === 'TextButton' ? 'Button' : '');
  return t;
};

/** Coupe le texte en lignes pour une largeur et une taille données. */
function couper(ms: Morceau[], p: Police, taille: number, largeurMax: number, retour: boolean, m: CanvasRenderingContext2D): LigneTexte[] {
  const lignes: LigneTexte[] = [{ morceaux: [], largeur: 0 }];
  for (const mo of ms) {
    if (mo.t === '\n') {
      lignes.push({ morceaux: [], largeur: 0 });
      continue;
    }
    m.font = cssPolice(p, mo.taille ?? taille, mo.gras, mo.ital);
    const l = m.measureText(mo.t).width;
    let ligne = lignes[lignes.length - 1];
    if (retour && !mo.espace && ligne.morceaux.length && ligne.largeur + l > largeurMax + 0.5) {
      // Les espaces de fin de ligne ne comptent pas.
      while (ligne.morceaux.length && ligne.morceaux[ligne.morceaux.length - 1].espace) ligne.largeur -= ligne.morceaux.pop()!.largeur;
      ligne = { morceaux: [], largeur: 0 };
      lignes.push(ligne);
    }
    if (mo.espace && !ligne.morceaux.length && lignes.length > 1 && retour) continue;
    ligne.morceaux.push({ ...mo, largeur: l });
    ligne.largeur += l;
  }
  return lignes;
}

function poserTexte(n: NoeudUi, largeur: number, hauteur: number, m: CanvasRenderingContext2D): TexteMis {
  const p = policeDe(n);
  let t = texteDe(n);
  if (!t && n.classe === 'TextBox') t = chaine(n.p.PlaceholderText, '');
  const ms = morceaux(t, booleen(n.p.RichText, false));
  const hauteurLigne = nombre(n.p.LineHeight, 1);
  const echelle = booleen(n.p.TextScaled, false);
  const retour = booleen(n.p.TextWrapped, false) || echelle;
  const mesurerA = (taille: number) => {
    const lignes = couper(ms, p, taille, largeur, retour, m);
    const largeurMax = Math.max(0, ...lignes.map((l) => l.largeur));
    const tailles = lignes.map((l) => Math.max(taille, ...l.morceaux.map((x) => x.taille ?? taille)));
    const h = tailles.reduce((s, x) => s + x * hauteurLigne, 0);
    return { lignes, largeur: largeurMax, hauteur: h };
  };
  let taille = nombre(n.p.TextSize, 14);
  const tsc = modificateur(n, 'UITextSizeConstraint');
  if (echelle) {
    const max = Math.min(100, tsc ? nombre(tsc.p.MaxTextSize, 100) : 100);
    const min = tsc ? nombre(tsc.p.MinTextSize, 1) : 1;
    let bas = Math.max(1, min);
    let haut = Math.max(bas, max);
    while (haut - bas > 0.5) {
      const milieu = (bas + haut) / 2;
      const r = mesurerA(milieu);
      if (r.largeur <= largeur + 0.5 && r.hauteur <= hauteur + 0.5) bas = milieu;
      else haut = milieu;
    }
    taille = Math.floor(bas);
  }
  const r = mesurerA(taille);
  return { ...r, taille, coupe: r.largeur > largeur + 1 || r.hauteur > hauteur + 1 };
}

// ---------- Dessin ----------

export interface OptionsDessin {
  appareil: Appareil;
  images: Map<string, CanvasImageSource | null>;
  /** Visibilité forcée (calques), par id de nœud. */
  forces?: Map<string, boolean>;
  defilement?: Map<string, { x: number; y: number }>;
  survol?: string;
  appui?: string;
  tactile?: boolean;
  barre?: boolean;
  cadre?: boolean;
  fond?: 'jeu' | 'gris' | 'clair';
  /** Animations en cours (clic, survol), par id de nœud : appliquées à l'objet et à ses enfants. */
  effets?: Map<string, EffetVisuel>;
  /** Contours d'édition (Alt + clic) : objet survolé et objet choisi. */
  contours?: { survol?: string; choisi?: string };
}
/** Déformation d'un objet pendant une animation de bouton. */
export interface EffetVisuel {
  echelle?: number;
  dx?: number;
  dy?: number;
  /** 0 à 1 : éclaircit le fond (survol « éclaircit »). */
  eclat?: number;
}
export interface Probleme {
  genre: 'hors_ecran' | 'tactile' | 'barre' | 'encoche' | 'texte_coupe' | 'texte_petit' | 'bouton_petit' | 'rogne' | 'image' | 'non_dessine' | 'police';
  objet: string;
  texte: string;
}
export interface ResultatDessin {
  /** Boutons et TextBox de haut en bas de l'ordre d'affichage (pour le survol et les clics). */
  cliquables: { id: string; zone: Zone; clip?: Zone }[];
  /** Tous les objets dessinés, du dessus vers le dessous (Alt + clic, tailles affichées). */
  objets: { id: string; zone: Zone; clip?: Zone }[];
  defilants: { id: string; zone: Zone; max: { x: number; y: number } }[];
  problemes: Probleme[];
  /** Calques proposés : ScreenGui et cadres du premier niveau. */
  calques: { id: string; nom: string; visible: boolean; niveau: number }[];
  /** Taille du dessin (cadre compris), en points. */
  largeur: number;
  hauteur: number;
}

/** Bordure de l'appareil autour de l'écran (points). */
export const bordAppareil = (a: Appareil, cadre: boolean) =>
  !cadre ? 0 : a.genre === 'ordinateur' ? 10 : a.genre === 'tablette' ? 22 : a.id === 'iphonese' ? 48 : 14;

let canvasMesure: CanvasRenderingContext2D | null = null;
const mesureur = () => (canvasMesure ??= document.createElement('canvas').getContext('2d')!);

function cheminArrondi(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  if (r > 0.01 && typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  else ctx.rect(x, y, w, h);
}

/** Identifiant d'image : rbxassetid://123, http(s)://…id=123, rbxthumb://…id=123 → « 123 ». */
export function idImage(v: string): string | undefined {
  const m = /^rbxassetid:\/\/(\d+)/i.exec(v) ?? /[?&]id=(\d+)/i.exec(v) ?? /^(\d+)$/.exec(v.trim());
  return m?.[1];
}

/** Texture de Roblox quand un ParticleEmitter n'en a pas (valeur par défaut de la propriété Texture). */
export const TEXTURE_PARTICULE_DEFAUT = 'rbxasset://textures/particles/sparkles_main.dds';

/** Clé d'une image : id Roblox (« 123 »), ou adresse d'une texture livrée avec Studio (« rbxasset://textures/… »). */
export function cleImage(src: string): string | undefined {
  const s = src.trim();
  if (/^rbxasset:\/\//i.test(s)) return s.toLowerCase().replace(/\\/g, '/');
  return idImage(s);
}

/** Charge une image par sa clé : texture du dossier de Studio (DDS décodé), sinon image de l'onglet Assets / miniature Roblox. */
export async function chargerSourceImage(cle: string, projet: string): Promise<CanvasImageSource | null> {
  try {
    if (cle.startsWith('rbxasset://')) {
      const r = await window.api.textureStudio(cle);
      if (!r) return null;
      if (r.type === 'dds') return decoderDds(Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)));
      const img = new Image();
      img.src = `data:image/${r.type === 'jpg' ? 'jpeg' : 'png'};base64,${r.base64}`;
      await img.decode();
      return img;
    }
    const url = await window.api.imageRoblox(projet, cle);
    if (!url) return null;
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** Les images utilisées par l'écran (ids Roblox ou textures de Studio). */
export function imagesDe(racine: NoeudUi): string[] {
  const ids = new Set<string>();
  const parcourir = (n: NoeudUi) => {
    if (IMAGES.has(n.classe)) {
      const id = cleImage(chaine(n.p.Image, ''));
      if (id) ids.add(id);
    }
    n.enfants.forEach(parcourir);
  };
  parcourir(racine);
  return [...ids];
}

/** Teinte une image (ImageColor3) dans un canvas à part. */
const teintes = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>();
function teinter(img: CanvasImageSource, c: RVB): CanvasImageSource {
  if (c[0] >= 0.999 && c[1] >= 0.999 && c[2] >= 0.999) return img;
  const cle = c.map((x) => x.toFixed(3)).join(',');
  let m = teintes.get(img);
  if (!m) teintes.set(img, (m = new Map()));
  const deja = m.get(cle);
  if (deja) return deja;
  const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width;
  const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height;
  const cv = document.createElement('canvas');
  cv.width = iw;
  cv.height = ih;
  const x = cv.getContext('2d')!;
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = hex(c);
  x.fillRect(0, 0, iw, ih);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(img, 0, 0);
  m.set(cle, cv);
  return cv;
}

/** `opaque` : sans la transparence du dégradé (pour multiplier les couleurs d'une image). */
function degrade(ctx: CanvasRenderingContext2D, g: NoeudUi, z: Zone, base: RVB, alpha: number, opaque = false): CanvasGradient | string {
  const coul = seqCouleurs(g.p.Color) ?? [
    { t: 0, v: [1, 1, 1] as RVB },
    { t: 1, v: [1, 1, 1] as RVB },
  ];
  const transp = seqNombres(g.p.Transparency) ?? [
    { t: 0, v: 0 },
    { t: 1, v: 0 },
  ];
  const rot = (nombre(g.p.Rotation, 0) * Math.PI) / 180;
  const [ofx, ofy] = vec2(g.p.Offset, [0, 0]);
  const cx = z.x + z.w / 2 + ofx * z.w;
  const cy = z.y + z.h / 2 + ofy * z.h;
  const dx = Math.cos(rot);
  const dy = Math.sin(rot);
  // Demi-longueur projetée du rectangle sur la direction (le dégradé couvre toute la boîte, comme dans Roblox).
  const demi = (Math.abs(dx) * z.w + Math.abs(dy) * z.h) / 2;
  const lg = ctx.createLinearGradient(cx - dx * demi, cy - dy * demi, cx + dx * demi, cy + dy * demi);
  const temps = [...new Set([...coul.map((k) => k.t), ...transp.map((k) => k.t), 0, 1])].sort((a, b) => a - b);
  for (const t of temps) {
    const c = evaluer(coul, t, (a, b, f) => a.map((x, i) => x + (b[i] - x) * f) as RVB);
    const tr = opaque ? 0 : evaluer(transp, t, (a, b, f) => a + (b - a) * f);
    lg.addColorStop(
      Math.min(1, Math.max(0, t)),
      `rgba(${Math.round(c[0] * base[0] * 255)},${Math.round(c[1] * base[1] * 255)},${Math.round(c[2] * base[2] * 255)},${alpha * (1 - tr)})`,
    );
  }
  return lg;
}

const segmenteur = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** Graphèmes d'un texte (un emoji = 1), comme utf8.graphemes de Roblox. */
export const graphemes = (texte: string) => [...segmenteur.segment(texte)].map((x) => x.segment);

/**
 * Lettres animées (parLettre) : largeur de chaque début du texte (1, 2… n graphèmes) avec la police de l'objet, et hauteur
 * d'une ligne. Même calcul que le module du jeu (TextService:GetTextBoundsAsync sur chaque début : le crénage est gardé).
 */
export function mesurerDebuts(n: NoeudUi, lettres: string[]): { debuts: number[]; hauteur: number; taille: number } {
  const p = policeDe(n);
  const taille = nombre(n.p.TextSize, 14);
  const m = mesureur();
  m.font = cssPolice(p, taille, false, false);
  const debuts: number[] = [];
  let s = '';
  for (const g of lettres) {
    s += g;
    debuts.push(m.measureText(s).width);
  }
  return { debuts, hauteur: taille * nombre(n.p.LineHeight, 1), taille };
}
/** Alignement du texte d'un objet (pour placer les lettres) : 0 = gauche / haut, 0,5 = centre, 1 = droite / bas. */
export function alignementTexte(n: NoeudUi): { ax: number; ay: number } {
  const x = enumv(n.p.TextXAlignment, 'TextXAlignment', 'Center');
  const y = enumv(n.p.TextYAlignment, 'TextYAlignment', 'Center');
  return { ax: x === 'Left' ? 0 : x === 'Right' ? 1 : 0.5, ay: y === 'Top' ? 0 : y === 'Bottom' ? 1 : 0.5 };
}
export { texteDe as texteRoblox };

const intersecte = (a: Zone, b: Zone) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inter = (a: Zone, b: Zone): Zone => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
};

/**
 * Dessine l'écran dans `ctx` (déjà mis à l'échelle : 1 unité = 1 point) et l'examine.
 * Le canvas fait `largeur × hauteur` points (cadre de l'appareil compris).
 */
export function dessinerEcran(ctx: CanvasRenderingContext2D, racine: NoeudUi, o: OptionsDessin): ResultatDessin {
  const a = o.appareil;
  const cadre = o.cadre !== false;
  const bord = bordAppareil(a, cadre);
  const largeur = a.l + bord * 2;
  const hauteur = a.h + bord * 2;
  const forces = o.forces ?? new Map<string, boolean>();
  const c: Contexte = { forces, defilement: o.defilement ?? new Map(), mesure: mesureur() };
  const r: ResultatDessin = { cliquables: [], objets: [], defilants: [], problemes: [], calques: [], largeur, hauteur };
  const ecran: Zone = { x: 0, y: 0, w: a.l, h: a.h };
  const tactile = o.tactile !== false ? commandesTactiles(a) : null;
  const vus = new Set<string>();
  const signaler = (p: Probleme) => {
    const cle = `${p.genre}|${p.objet}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    r.problemes.push(p);
  };

  // --- Cadre de l'appareil ---
  ctx.save();
  ctx.clearRect(0, 0, largeur, hauteur);
  if (cadre) {
    ctx.fillStyle = '#0b0a09';
    cheminArrondi(ctx, 0, 0, largeur, hauteur, a.genre === 'ordinateur' ? 10 : a.coins + bord);
    ctx.fill();
    ctx.strokeStyle = '#3a342d';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.translate(bord, bord);
  ctx.save();
  cheminArrondi(ctx, 0, 0, a.l, a.h, a.coins);
  ctx.clip();

  // --- Fond (faux décor de jeu pour juger les contrastes) ---
  const fond = o.fond ?? 'jeu';
  if (fond === 'jeu') {
    const ciel = ctx.createLinearGradient(0, 0, 0, a.h);
    ciel.addColorStop(0, '#7fb6e6');
    ciel.addColorStop(0.55, '#bcd9ef');
    ciel.addColorStop(0.56, '#6f9a52');
    ciel.addColorStop(1, '#4d7639');
    ctx.fillStyle = ciel;
  } else ctx.fillStyle = fond === 'gris' ? '#5a5a5a' : '#e9e9e9';
  ctx.fillRect(0, 0, a.l, a.h);

  // --- Interfaces ---
  const guis: { gui?: NoeudUi; contenu: NoeudUi[] }[] = [];
  const chercher = (n: NoeudUi, niveau: number) => {
    if (n.classe === 'ScreenGui') {
      // Fichier d'un seul écran fermé au départ (Enabled = false, ouvert par un bouton en jeu) : montré quand même,
      // sinon l'aperçu et la miniature restent vides.
      const actif = forces.get(n.id) ?? (n === racine || booleen(n.p.Enabled, true));
      r.calques.push({ id: n.id, nom: n.nom, visible: actif, niveau });
      for (const e of n.enfants) if (OBJETS_GUI.has(e.classe)) r.calques.push({ id: e.id, nom: e.nom, visible: visible(e, forces), niveau: niveau + 1 });
      if (actif) guis.push({ gui: n, contenu: [n] });
    } else if (n.classe === 'Folder') n.enfants.forEach((e) => chercher(e, niveau));
    else if (OBJETS_GUI.has(n.classe)) {
      r.calques.push({ id: n.id, nom: n.nom, visible: visible(n, forces), niveau });
      guis.push({ contenu: [{ id: `${n.id}#`, classe: 'ScreenGui', nom: 'ScreenGui', p: {}, enfants: [n] }] });
    } else if (n.classe === 'SurfaceGui' || n.classe === 'BillboardGui') {
      // Interface posée sur une pièce : montrée à plat au centre (taille de sa toile).
      r.calques.push({ id: n.id, nom: n.nom, visible: true, niveau });
      guis.push({ gui: n, contenu: [n] });
    }
  };
  chercher(racine, 0);
  const ordreGuis = guis.map((g, i) => ({ g, i })).sort((x, y) => nombre(x.g.gui?.p.DisplayOrder, 0) - nombre(y.g.gui?.p.DisplayOrder, 0) || x.i - y.i);

  /** `rogneur` : le plus proche parent avec ClipsDescendants (pas une ScrollingFrame, qui défile). */
  const dessinerBoite = (b: Boite, clip: Zone | undefined, rogneur?: { zone: Zone; nom: string }) => {
    const n = b.n;
    if (NON_DESSINES.has(n.classe)) signaler({ genre: 'non_dessine', objet: n.nom, texte: `${n.classe} « ${n.nom} » ne s'affiche pas dans l'aperçu.` });
    const zone: Zone = { x: b.x, y: b.y, w: b.w, h: b.h };
    const vu = clip ? inter(zone, clip) : zone;
    // Avant les enfants : une fois la liste retournée, les enfants passent devant leur parent.
    if (b.w > 0 && b.h > 0 && vu.w > 0 && vu.h > 0) r.objets.push({ id: n.id, zone, clip });
    const rot = nombre(n.p.Rotation, 0);
    ctx.save();
    if (b.echelle !== 1 || rot) {
      const [ax, ay] = vec2(n.p.AnchorPoint, [0, 0]);
      const px = b.x + ax * b.w;
      const py = b.y + ay * b.h;
      ctx.translate(px, py);
      if (b.echelle !== 1) ctx.scale(b.echelle, b.echelle);
      ctx.translate(-px, -py);
      if (rot) {
        ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
      }
    }
    const effet = o.effets?.get(n.id);
    if (effet && (effet.echelle !== undefined || effet.dx || effet.dy)) {
      const s = effet.echelle ?? 1;
      ctx.translate(b.x + b.w / 2 + (effet.dx ?? 0), b.y + b.h / 2 + (effet.dy ?? 0));
      ctx.scale(s, s);
      ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
    }
    const coin = modificateur(n, 'UICorner');
    let rayon = 0;
    if (coin) {
      const [s, off] = udim(coin.p.CornerRadius, [0, 8]);
      rayon = Math.max(0, Math.min(Math.min(b.w, b.h) / 2, s * Math.min(b.w, b.h) + off));
    }
    const grad = modificateur(n, 'UIGradient');
    const gradActif = grad && booleen(grad.p.Enabled, true) ? grad : undefined;
    const groupe = n.classe === 'CanvasGroup' ? 1 - nombre(n.p.GroupTransparency, 0) : 1;
    if (groupe < 1) ctx.globalAlpha *= Math.max(0, groupe);
    const cle = n.id;
    const bouton = BOUTONS.has(n.classe);
    const autoCouleur = bouton && n.classe !== 'TextBox' && booleen(n.p.AutoButtonColor, true);
    const fonce = autoCouleur ? (o.appui === cle ? 0.45 : o.survol === cle ? 0.25 : 0) : 0;

    // Fond
    const bt = nombre(n.p.BackgroundTransparency, 0);
    let bg = couleur(n.p.BackgroundColor3, [1, 1, 1]);
    if (fonce) bg = bg.map((x) => x * (1 - fonce)) as RVB;
    const eclat = Math.min(1, effet?.eclat ?? 0);
    if (eclat) bg = bg.map((x) => x + (1 - x) * eclat) as RVB;
    if (bt < 1) {
      ctx.fillStyle = gradActif
        ? degrade(ctx, gradActif, zone, bg, 1 - bt)
        : `rgba(${Math.round(bg[0] * 255)},${Math.round(bg[1] * 255)},${Math.round(bg[2] * 255)},${1 - bt})`;
      cheminArrondi(ctx, b.x, b.y, b.w, b.h, rayon);
      ctx.fill();
      const bordure = nombre(n.p.BorderSizePixel, 0);
      if (bordure > 0 && !coin) {
        ctx.strokeStyle = hex(couleur(n.p.BorderColor3, [0, 0, 0]));
        ctx.lineWidth = bordure;
        ctx.strokeRect(b.x - bordure / 2, b.y - bordure / 2, b.w + bordure, b.h + bordure);
      }
    }

    // Image
    if (IMAGES.has(n.classe)) {
      const src = chaine(n.p.Image, '');
      const id = src ? cleImage(src) : undefined;
      const img = id ? o.images.get(id) : undefined;
      const it = nombre(n.p.ImageTransparency, 0);
      if (src && !img)
        signaler({ genre: 'image', objet: n.nom, texte: `Image de « ${n.nom} » introuvable (${src}) : publie-la (onglet Assets) ou vérifie l'id.` });
      if (img && it < 1) {
        ctx.save();
        cheminArrondi(ctx, b.x, b.y, b.w, b.h, rayon);
        ctx.clip();
        ctx.globalAlpha *= 1 - it;
        let ic = couleur(n.p.ImageColor3, [1, 1, 1]);
        if (fonce) ic = ic.map((x) => x * (1 - fonce)) as RVB;
        const source = teinter(img, ic);
        const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width;
        const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height;
        const [rox, roy] = vec2(n.p.ImageRectOffset, [0, 0]);
        let [rsx, rsy] = vec2(n.p.ImageRectSize, [0, 0]);
        if (rsx <= 0 || rsy <= 0) [rsx, rsy] = [iw - rox, ih - roy];
        const type = enumv(n.p.ScaleType, 'ScaleType', 'Stretch');
        const poser = (c: CanvasRenderingContext2D) => {
          if (type === 'Fit' || type === 'Crop') {
            const f = type === 'Fit' ? Math.min(b.w / rsx, b.h / rsy) : Math.max(b.w / rsx, b.h / rsy);
            const dw = rsx * f;
            const dh = rsy * f;
            c.drawImage(source, rox, roy, rsx, rsy, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh);
          } else if (type === 'Tile') {
            const [tsx, tox, tsy, toy] = udim2(n.p.TileSize, [1, 0, 1, 0]);
            const tw = Math.max(2, tsx * b.w + tox);
            const th = Math.max(2, tsy * b.h + toy);
            for (let y = b.y; y < b.y + b.h; y += th) for (let x = b.x; x < b.x + b.w; x += tw) c.drawImage(source, rox, roy, rsx, rsy, x, y, tw, th);
          } else if (type === 'Slice') {
            const sc = rect(n.p.SliceCenter) ?? [0, 0, rsx, rsy];
            const f = nombre(n.p.SliceScale, 1);
            const [l, t, rr, bb] = [sc[0], sc[1], rsx - sc[2], rsy - sc[3]];
            const xs = [0, l, sc[2], rsx];
            const ys = [0, t, sc[3], rsy];
            const dxs = [b.x, b.x + l * f, b.x + b.w - rr * f, b.x + b.w];
            const dys = [b.y, b.y + t * f, b.y + b.h - bb * f, b.y + b.h];
            for (let j = 0; j < 3; j++)
              for (let i = 0; i < 3; i++) {
                const sw = xs[i + 1] - xs[i];
                const sh = ys[j + 1] - ys[j];
                const dw = dxs[i + 1] - dxs[i];
                const dh = dys[j + 1] - dys[j];
                if (sw > 0 && sh > 0 && dw > 0 && dh > 0) c.drawImage(source, rox + xs[i], roy + ys[j], sw, sh, dxs[i], dys[j], dw, dh);
              }
          } else c.drawImage(source, rox, roy, rsx, rsy, b.x, b.y, b.w, b.h);
        };
        if (gradActif) {
          // UIGradient sur une image (Roblox le fait) : couleurs multipliées, transparence du dégradé, sur une toile à part.
          const m = ctx.getTransform();
          const r = Math.min(4, Math.max(1, Math.hypot(m.a, m.b)));
          const toile = document.createElement('canvas');
          toile.width = Math.max(1, Math.ceil(b.w * r));
          toile.height = Math.max(1, Math.ceil(b.h * r));
          const c = toile.getContext('2d')!;
          c.setTransform(r, 0, 0, r, -b.x * r, -b.y * r);
          poser(c);
          c.globalCompositeOperation = 'multiply';
          c.fillStyle = degrade(c, gradActif, zone, [1, 1, 1], 1, true);
          c.fillRect(b.x, b.y, b.w, b.h);
          c.globalCompositeOperation = 'destination-in';
          poser(c);
          c.fillStyle = degrade(c, gradActif, zone, [0, 0, 0], 1);
          c.fillRect(b.x, b.y, b.w, b.h);
          ctx.drawImage(toile, b.x, b.y, b.w, b.h);
        } else poser(ctx);
        ctx.restore();
      }
    }

    // Contour UIStroke (bordure ; « Contextual » sur un texte = contour des lettres, fait plus bas)
    const contour = n.enfants.find((e) => e.classe === 'UIStroke' && booleen(e.p.Enabled, true));
    const contourTexte = contour && TEXTES.has(n.classe) && enumv(contour.p.ApplyStrokeMode, 'ApplyStrokeMode', 'Contextual') === 'Contextual';
    if (contour && !contourTexte) {
      const ep = nombre(contour.p.Thickness, 1);
      const tr = nombre(contour.p.Transparency, 0);
      if (ep > 0 && tr < 1) {
        const cc = couleur(contour.p.Color, [0, 0, 0]);
        ctx.strokeStyle = `rgba(${Math.round(cc[0] * 255)},${Math.round(cc[1] * 255)},${Math.round(cc[2] * 255)},${1 - tr})`;
        ctx.lineWidth = ep;
        cheminArrondi(ctx, b.x - ep / 2, b.y - ep / 2, b.w + ep, b.h + ep, rayon > 0 ? rayon + ep / 2 : 0);
        ctx.stroke();
      }
    }

    // Texte
    if (TEXTES.has(n.classe)) {
      const pad = padding(n, b.w, b.h);
      const zw = b.w - pad.g - pad.d;
      const zh = b.h - pad.h - pad.b;
      const tm = poserTexte(n, zw, zh, c.mesure);
      const p = policeDe(n);
      if (p.approchee) signaler({ genre: 'police', objet: p.famille, texte: `Police ${p.famille} remplacée par une police proche dans l'aperçu.` });
      const vide = n.classe === 'TextBox' && !texteDe(n);
      const tc = vide ? couleur(n.p.PlaceholderColor3, [0.7, 0.7, 0.7]) : couleur(n.p.TextColor3, [0, 0, 0]);
      const tt = nombre(n.p.TextTransparency, 0);
      const xa = enumv(n.p.TextXAlignment, 'TextXAlignment', 'Center');
      const ya = enumv(n.p.TextYAlignment, 'TextYAlignment', 'Center');
      const hl = nombre(n.p.LineHeight, 1);
      let y = b.y + pad.h + (ya === 'Top' ? 0 : ya === 'Bottom' ? zh - tm.hauteur : (zh - tm.hauteur) / 2);
      ctx.save();
      if (booleen(n.p.ClipsDescendants, false) || n.classe === 'TextBox') {
        ctx.beginPath();
        ctx.rect(b.x, b.y, b.w, b.h);
        ctx.clip();
      }
      ctx.textBaseline = 'alphabetic';
      ctx.globalAlpha *= 1 - tt;
      const tronquer = enumv(n.p.TextTruncate, 'TextTruncate', 'None') !== 'None';
      const contourLegacy = 1 - nombre(n.p.TextStrokeTransparency, 1);
      const remplissage = gradActif ? degrade(ctx, gradActif, zone, tc, 1) : hex(tc);
      // Machine à écrire (MaxVisibleGraphemes, -1 = tout) : compté en graphèmes (un emoji = 1), espaces compris, comme Roblox.
      let restants = Math.floor(nombre(n.p.MaxVisibleGraphemes, -1));
      for (const ligne of tm.lignes) {
        const hLigne = Math.max(tm.taille, ...ligne.morceaux.map((x) => x.taille ?? tm.taille)) * hl;
        if (tronquer && y + hLigne > b.y + b.h + 1) break;
        let x = b.x + pad.g + (xa === 'Left' ? 0 : xa === 'Right' ? zw - ligne.largeur : (zw - ligne.largeur) / 2);
        const base = y + hLigne * 0.5 + tm.taille * 0.36;
        for (const mo of ligne.morceaux) {
          const taille = mo.taille ?? tm.taille;
          ctx.font = cssPolice(p, taille, mo.gras, mo.ital);
          let visibleMo = mo.t;
          if (restants >= 0) {
            const g = [...segmenteur.segment(mo.t)].map((x) => x.segment);
            if (g.length > restants) visibleMo = g.slice(0, restants).join('');
            restants = Math.max(0, restants - g.length);
          }
          if (!mo.espace && visibleMo) {
            if (contourTexte && contour) {
              const ep = nombre(contour.p.Thickness, 1);
              const tr = nombre(contour.p.Transparency, 0);
              const cc = couleur(contour.p.Color, [0, 0, 0]);
              ctx.strokeStyle = `rgba(${Math.round(cc[0] * 255)},${Math.round(cc[1] * 255)},${Math.round(cc[2] * 255)},${1 - tr})`;
              ctx.lineWidth = ep * 2;
              ctx.lineJoin = 'round';
              ctx.strokeText(visibleMo, x, base);
            } else if (contourLegacy > 0) {
              ctx.strokeStyle = `rgba(${couleur(n.p.TextStrokeColor3, [0, 0, 0])
                .map((v) => Math.round(v * 255))
                .join(',')},${contourLegacy})`;
              ctx.lineWidth = 2;
              ctx.lineJoin = 'round';
              ctx.strokeText(visibleMo, x, base);
            }
            ctx.fillStyle = mo.couleur ?? remplissage;
            ctx.fillText(visibleMo, x, base);
            if (mo.souligne) ctx.fillRect(x, base + 2, mo.largeur, Math.max(1, taille / 14));
          }
          x += mo.largeur;
        }
        y += hLigne;
      }
      ctx.restore();
      // Examen du texte
      if (!vide && texteDe(n).trim()) {
        const taillePt = tm.taille * b.echelle;
        if (tm.coupe && !tronquer && !booleen(n.p.ClipsDescendants, false))
          signaler({
            genre: 'texte_coupe',
            objet: n.nom,
            texte: `Le texte de « ${n.nom} » déborde de sa boîte${booleen(n.p.TextScaled, false) ? ' même réduit' : ''} (${Math.round(tm.largeur)}×${Math.round(tm.hauteur)} pour ${Math.round(zw)}×${Math.round(zh)}).`,
          });
        if (a.genre !== 'ordinateur' && taillePt < 9 && vu.w > 0 && vu.h > 0)
          signaler({
            genre: 'texte_petit',
            objet: n.nom,
            texte: `Texte de « ${n.nom} » trop petit sur ${a.nom} (${taillePt.toFixed(1).replace('.', ',')} pt, lisible à partir de 9 à 10).`,
          });
      }
    }

    // Enfants (ClipsDescendants / ScrollingFrame coupent)
    let clipEnfants = clip;
    const coupe = n.classe === 'ScrollingFrame' || booleen(n.p.ClipsDescendants, false);
    if (coupe) clipEnfants = clip ? inter(clip, zone) : zone;
    ctx.save();
    if (coupe) {
      cheminArrondi(ctx, b.x, b.y, b.w, b.h, rayon);
      ctx.clip();
    }
    const rogneurEnfants = n.classe === 'ScrollingFrame' ? undefined : coupe ? { zone, nom: n.nom } : rogneur;
    const tries = b.enfants.map((e, i) => ({ e, i })).sort((x, y) => nombre(x.e.n.p.ZIndex, 1) - nombre(y.e.n.p.ZIndex, 1) || x.i - y.i);
    for (const { e } of tries) dessinerBoite(e, clipEnfants, rogneurEnfants);
    ctx.restore();

    // Barre de défilement
    if (b.defile) {
      const ep = nombre(n.p.ScrollBarThickness, 12);
      const vbar = b.defile.ch > b.h + 0.5;
      const hbar = b.defile.cw > b.w + 0.5;
      const sc = couleur(n.p.ScrollBarImageColor3, [1, 1, 1]);
      ctx.fillStyle = `rgba(${sc.map((v) => Math.round(v * 255)).join(',')},${0.6 * (1 - nombre(n.p.ScrollBarImageTransparency, 0))})`;
      if (vbar && ep > 0) {
        const hh = Math.max(16, (b.h * b.h) / b.defile.ch);
        const yy = b.y + ((b.h - hh) * b.defile.cy) / Math.max(1, b.defile.ch - b.h);
        ctx.fillRect(b.x + b.w - ep, yy, ep, hh);
      }
      if (hbar && ep > 0) {
        const ww = Math.max(16, (b.w * b.w) / b.defile.cw);
        const xx = b.x + ((b.w - ww) * b.defile.cx) / Math.max(1, b.defile.cw - b.w);
        ctx.fillRect(xx, b.y + b.h - ep, ww, ep);
      }
      r.defilants.push({ id: n.id, zone: vu, max: { x: Math.max(0, b.defile.cw - b.w), y: Math.max(0, b.defile.ch - b.h) } });
    }
    // Contour d'édition (Alt + clic), dans le repère de l'objet (suit ses animations).
    const ct = o.contours;
    if (ct && (ct.choisi === n.id || ct.survol === n.id)) {
      ctx.save();
      ctx.strokeStyle = ct.choisi === n.id ? '#4ade80' : 'rgba(74,222,128,0.65)';
      ctx.lineWidth = 2 / Math.max(0.2, b.echelle);
      ctx.setLineDash(ct.choisi === n.id ? [] : [5, 4]);
      cheminArrondi(ctx, b.x - 2, b.y - 2, b.w + 4, b.h + 4, rayon ? rayon + 2 : 3);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Examen de l'objet (zone visible, sans les objets transparents vides)
    const voyant = nombre(n.p.BackgroundTransparency, 0) < 0.95 || TEXTES.has(n.classe) || IMAGES.has(n.classe);
    if (voyant && b.w > 0 && b.h > 0 && vu.w > 0 && vu.h > 0) {
      const sort = vu.x < -2 || vu.y < -2 || vu.x + vu.w > a.l + 2 || vu.y + vu.h > a.h + 2;
      if (sort) signaler({ genre: 'hors_ecran', objet: n.nom, texte: `« ${n.nom} » sort de l'écran sur ${a.nom}.` });
      if (bouton) {
        if (tactile && (intersecte(vu, tactile.saut) || intersecte(vu, tactile.joystick)))
          signaler({
            genre: 'tactile',
            objet: n.nom,
            texte: `« ${n.nom} » est sous ${intersecte(vu, tactile.saut) ? 'le bouton de saut' : 'le joystick'} de Roblox sur ${a.nom}.`,
          });
        if (intersecte(vu, zoneBarre(a)))
          signaler({ genre: 'barre', objet: n.nom, texte: `« ${n.nom} » est sous les boutons de Roblox (menu, chat) en haut à gauche.` });
        if (a.genre !== 'ordinateur' && Math.min(vu.w, vu.h) * b.echelle < 44)
          signaler({
            genre: 'bouton_petit',
            objet: n.nom,
            texte: `Bouton « ${n.nom} » petit pour un doigt sur ${a.nom} (${Math.round(vu.w)}×${Math.round(vu.h)} pt, viser au moins 44).`,
          });
        r.cliquables.push({ id: n.id, zone, clip });
      }
      if (rogneur && (bouton || (TEXTES.has(n.classe) && texteDe(n).trim()))) {
        const z = rogneur.zone;
        if (zone.x < z.x - 2 || zone.y < z.y - 2 || zone.x + zone.w > z.x + z.w + 2 || zone.y + zone.h > z.y + z.h + 2)
          signaler({ genre: 'rogne', objet: n.nom, texte: `« ${n.nom} » est rogné par « ${rogneur.nom} » (ClipsDescendants) sur ${a.nom}.` });
      }
      if ((bouton || TEXTES.has(n.classe)) && (a.sur.g || a.sur.d) && (vu.x < a.sur.g - 1 || vu.x + vu.w > a.l - a.sur.d + 1))
        signaler({
          genre: 'encoche',
          objet: n.nom,
          texte: `« ${n.nom} » déborde dans la zone de l'encoche sur ${a.nom} (garde ScreenInsets par défaut, ou évite les bords).`,
        });
    }
  };

  for (const { g } of ordreGuis) {
    const gui = g.gui;
    let z: Zone;
    if (gui && gui.classe === 'SurfaceGui') {
      const [cw, ch] = vec2(gui.p.CanvasSize, [800, 600]);
      const f = Math.min((a.l * 0.8) / cw, (a.h * 0.8) / ch, 1);
      z = { x: (a.l - cw * f) / 2, y: (a.h - ch * f) / 2, w: cw * f, h: ch * f };
      ctx.fillStyle = '#d8d2c8';
      ctx.fillRect(z.x, z.y, z.w, z.h);
    } else if (gui && gui.classe === 'BillboardGui') {
      const [, ox, , oy] = udim2(gui.p.Size, [0, 200, 0, 50]);
      z = { x: (a.l - ox) / 2, y: (a.h - oy) / 2, w: ox, h: oy };
    } else z = zoneGui(gui, a);
    const conteneur = g.contenu[0];
    const boites = disposer(conteneur, z.w, z.h, c);
    const tries = boites.map((e, i) => ({ e, i })).sort((x, y) => nombre(x.e.n.p.ZIndex, 1) - nombre(y.e.n.p.ZIndex, 1) || x.i - y.i);
    for (const { e } of tries) {
      absolu(e, z.x, z.y);
      dessinerBoite(e, ecran);
    }
  }

  // --- Ce que Roblox ajoute par-dessus ---
  if (o.barre !== false) {
    const zb = zoneBarre(a);
    ctx.fillStyle = 'rgba(18,18,21,0.72)';
    cheminArrondi(ctx, zb.x, zb.y, 44, 44, 22);
    ctx.fill();
    cheminArrondi(ctx, zb.x + 52, zb.y, 88, 44, 22);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(zb.x + 15, zb.y + 15, 14, 14);
    ctx.beginPath();
    ctx.arc(zb.x + 74, zb.y + 22, 7, 0, Math.PI * 2);
    ctx.arc(zb.x + 118, zb.y + 22, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  if (tactile) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 3;
    const s = tactile.saut;
    ctx.beginPath();
    ctx.arc(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x + s.w * 0.3, s.y + s.h * 0.6);
    ctx.lineTo(s.x + s.w * 0.5, s.y + s.h * 0.38);
    ctx.lineTo(s.x + s.w * 0.7, s.y + s.h * 0.6);
    ctx.stroke();
    const j = tactile.joystick;
    ctx.beginPath();
    ctx.arc(j.x + j.w / 2, j.y + j.h / 2, j.w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(j.x + j.w / 2, j.y + j.h / 2, j.w / 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore(); // clip de l'écran

  // Encoche / île / trou, par-dessus l'écran (côté gauche en paysage).
  if (cadre && a.encoche) {
    ctx.fillStyle = '#0b0a09';
    if (a.encoche === 'ile') cheminArrondi(ctx, 11, a.h / 2 - 62, 36, 124, 18);
    else if (a.encoche === 'encoche') cheminArrondi(ctx, -2, a.h / 2 - 80, 32, 160, 14);
    else {
      ctx.beginPath();
      ctx.arc(22, a.h / 2, 7, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
  // Les clics se testent du dessus vers le dessous.
  r.cliquables.reverse();
  r.objets.reverse();
  r.defilants.reverse();
  return r;
}

/** Objet cliquable sous un point (coordonnées de l'écran, en points). */
export function objetSous(r: ResultatDessin, x: number, y: number): string | undefined {
  const dedans = (z: Zone) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
  return r.cliquables.find((c) => dedans(c.zone) && (!c.clip || dedans(c.clip)))?.id;
}
/** N'importe quel objet dessiné sous un point (le plus haut). */
export function objetEditableSous(r: ResultatDessin, x: number, y: number): string | undefined {
  const dedans = (z: Zone) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
  return r.objets.find((c) => dedans(c.zone) && (!c.clip || dedans(c.clip)))?.id;
}
export function defilantSous(r: ResultatDessin, x: number, y: number) {
  return r.defilants.find((d) => x >= d.zone.x && x <= d.zone.x + d.zone.w && y >= d.zone.y && y <= d.zone.y + d.zone.h);
}

/** Va chercher les images (textures de Studio, registre des assets du projet, sinon miniatures publiques de Roblox). */
export async function chargerImages(ids: string[], projet: string, deja: Map<string, CanvasImageSource | null>): Promise<void> {
  await Promise.all(ids.filter((id) => !deja.has(id)).map(async (id) => deja.set(id, await chargerSourceImage(id, projet))));
}
