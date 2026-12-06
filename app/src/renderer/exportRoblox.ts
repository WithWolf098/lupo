// Éditeur d'images → écran Roblox (.model.json lu par la synchro et par l'aperçu d'écran).
// Rectangles, cercles, textes et groupes deviennent de vraies instances (Frame, TextLabel, UICorner, UIStroke,
// UIGradient, CanvasGroup) ; le reste (images, étoiles, polygones, ombres, flou, fusion, masques…) est rendu en PNG,
// envoyé sur Roblox et posé en ImageLabel. Tailles et positions en proportions (Scale) + UIAspectRatioConstraint.
import { StaticCanvas } from 'fabric';
import { ATTR_ETAT_VISUEL, type EtatBouton, estBouton, etatDuNom } from './etatsBouton';
import { t } from './i18n';
import { fondDe } from './miseEnPageImage';
import {
  type CalqueDoc,
  type CalqueTexte,
  type DispositionAuto,
  type DocImage,
  type Remplissage,
  canvasDe,
  canvasEnPng,
  construireObjet,
  ctx2d,
  listeContours,
} from './moteurImage';

type Json = Record<string, unknown>;
interface Instance {
  ClassName: string;
  Name: string;
  Properties?: Json;
  /** Attributs (clé `attributes` de Rojo, celle qu'écrit aussi l'Alt + clic de l'aperçu). */
  attributes?: Json;
  Children?: Instance[];
}
/** Boîte d'un calque en pixels de la toile : centre, taille avant rotation, rotation (degrés). */
interface Boite {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
}
/** Élément prêt à placer : sa boîte et de quoi fabriquer l'instance une fois le parent connu. */
interface Element {
  boite: Boite;
  fabriquer: (parent: { x: number; y: number; w: number; h: number }, z: number) => Instance;
}

export interface ResultatEcran {
  modele: Instance;
  natifs: number;
  images: number;
  avertissements: string[];
}

/** Écran de référence : à cette taille, l'interface a exactement les pixels de l'éditeur. */
const REF = { l: 1920, h: 1080 };

const FAMILLES: Record<string, string> = {
  'Luckiest Guy': 'LuckiestGuy',
  'Fredoka One': 'FredokaOne',
  Bangers: 'Bangers',
  'Montserrat Variable': 'Montserrat',
  'Nunito Variable': 'Nunito',
  'Oswald Variable': 'Oswald',
  'Roboto Variable': 'Roboto',
  'Source Sans 3 Variable': 'SourceSansPro',
  'Press Start 2P': 'PressStart2P',
  'Permanent Marker': 'PermanentMarker',
  Creepster: 'Creepster',
  'Comic Neue': 'ComicNeueAngular',
};

/** Nom de fichier / d'instance sûr : « Mon écran 2 » → « MonEcran2 ». */
export function nomEcran(nom: string): string {
  const mots = nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const n = mots
    .map((m) => m[0].toUpperCase() + m.slice(1))
    .join('')
    .slice(0, 60);
  return /^[A-Za-z]/.test(n) ? n : `Ecran${n}`.slice(0, 60);
}

// ---------- Valeurs Roblox ----------

const arrondi = (x: number, n = 4) => Math.round(x * 10 ** n) / 10 ** n;
const udim2 = (sx: number, sy: number) => ({
  UDim2: [
    [arrondi(sx), 0],
    [arrondi(sy), 0],
  ],
});

let ctxCouleur: CanvasRenderingContext2D | null = null;
/** Couleur CSS → Color3 (0–1) + opacité. */
function couleur(css: string): { c: { Color3: number[] }; a: number } {
  ctxCouleur ??= ctx2d(canvasDe(1, 1));
  ctxCouleur.fillStyle = '#000000';
  ctxCouleur.fillStyle = css;
  const v = String(ctxCouleur.fillStyle);
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 1;
  if (v.startsWith('#')) {
    r = Number.parseInt(v.slice(1, 3), 16);
    g = Number.parseInt(v.slice(3, 5), 16);
    b = Number.parseInt(v.slice(5, 7), 16);
  } else {
    const m = v.match(/[\d.]+/g)?.map(Number) ?? [];
    [r, g, b] = m;
    a = m[3] ?? 1;
  }
  return { c: { Color3: [arrondi(r / 255), arrondi(g / 255), arrondi(b / 255)] }, a };
}

/** Remplissage uni ou dégradé linéaire → couleur de base + UIGradient éventuel. */
function remplissage(r: Remplissage): { base: { Color3: number[] }; alpha: number; degrade: Instance | null } {
  if (typeof r === 'string') {
    const k = couleur(r);
    return { base: k.c, alpha: k.a, degrade: null };
  }
  const arrets = [...r.arrets].sort((x, y) => x.pos - y.pos).slice(0, 18);
  const points = arrets.map((s) => ({ time: arrondi(Math.min(1, Math.max(0, s.pos))), k: couleur(s.couleur) }));
  if (points[0].time > 0) points.unshift({ ...points[0], time: 0 });
  if (points[points.length - 1].time < 1) points.push({ ...points[points.length - 1], time: 1 });
  const transparence = points.some((p) => p.k.a < 1);
  return {
    base: { Color3: [1, 1, 1] },
    alpha: 1,
    degrade: {
      ClassName: 'UIGradient',
      Name: 'Degrade',
      Properties: {
        Color: { ColorSequence: { keypoints: points.map((p) => ({ time: p.time, color: p.k.c.Color3 })) } },
        ...(transparence
          ? { Transparency: { NumberSequence: { keypoints: points.map((p) => ({ time: p.time, value: arrondi(1 - p.k.a), envelope: 0 })) } } }
          : {}),
        Rotation: arrondi(r.angle, 2),
      },
    },
  };
}

function trait(c: { taille: number; couleur: string }, opacite: number, bordure: boolean): Instance {
  const k = couleur(c.couleur);
  return {
    ClassName: 'UIStroke',
    Name: 'Contour',
    Properties: {
      Color: k.c,
      Thickness: arrondi(c.taille, 2),
      Transparency: arrondi(1 - k.a * opacite),
      LineJoinMode: 'Round',
      ...(bordure ? { ApplyStrokeMode: 'Border' } : {}),
    },
  };
}

// ---------- Boîtes ----------

function coins(b: Boite): [number, number][] {
  const a = (b.angle * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => [b.cx + (i * b.w * c) / 2 - (j * b.h * s) / 2, b.cy + (i * b.w * s) / 2 + (j * b.h * c) / 2]);
}
function englobante(boites: Boite[]): { x: number; y: number; w: number; h: number } {
  const pts = boites.flatMap(coins);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) };
}
/** Position, taille, rotation en proportions du parent (ancre au centre). */
function placement(b: Boite, p: { x: number; y: number; w: number; h: number }, z: number): Json {
  return {
    AnchorPoint: { Vector2: [0.5, 0.5] },
    Position: udim2((b.cx - p.x) / p.w, (b.cy - p.y) / p.h),
    Size: udim2(b.w / p.w, b.h / p.h),
    ...(Math.abs(b.angle) > 0.01 ? { Rotation: arrondi(b.angle, 2) } : {}),
    ZIndex: z,
  };
}

// ---------- Conversion ----------

interface Contexte {
  envoyer: (png: Uint8Array, nom: string) => Promise<string>;
  etape: (m: string) => void;
  avertissements: Set<string>;
  natifs: number;
  images: number;
  aEnvoyer: number;
}

/**
 * Groupe « Defilement… » / « Scroll… » masqué par un rectangle → ScrollingFrame : le rectangle du masque est la zone
 * visible, le contenu qui dépasse se fait défiler (molette, doigt, barre).
 */
const estDefilement = (c: CalqueDoc) => c.type === 'groupe' && /^(d[ée]filement|scroll)/i.test(c.nom.trim()) && c.masque?.type === 'rect';

/** Pourquoi ce calque ne peut pas être une instance native (null = il peut). */
function raisonImage(c: CalqueDoc): string | null {
  if (c.ombre || c.ombresSup?.length) return 'ombre';
  if ('contoursSup' in c && c.contoursSup?.length) return 'plusieurs contours';
  if (c.flou && c.flou > 0) return 'flou';
  if (c.fusion) return 'mode de fusion';
  if (c.masque && !estDefilement(c)) return 'masque';
  switch (c.type) {
    case 'image':
      return 'image';
    case 'polygone':
      return 'étoile ou polygone';
    case 'ellipse':
      if (Math.abs(c.l * c.sx - c.h * c.sy) > 1.5) return 'ellipse non ronde';
      return typeof c.remplissage !== 'string' && c.remplissage.type === 'radial' ? 'dégradé radial' : null;
    case 'rect':
      return typeof c.remplissage !== 'string' && c.remplissage.type === 'radial' ? 'dégradé radial' : null;
    case 'texte':
      if (typeof c.remplissage !== 'string' && c.remplissage.type === 'radial') return 'dégradé radial';
      if (c.flipX || c.flipY) return 'texte retourné';
      if (Math.abs(c.espacement) > 40) return 'espacement des lettres';
      return null;
    case 'groupe':
      return null;
  }
}

/** Calque d'état d'un groupe bouton (exporté caché, même s'il est caché dans l'éditeur). */
const etatDans = (g: CalqueDoc, e: CalqueDoc): EtatBouton | null => (g.type === 'groupe' && estBouton(g.nom) ? etatDuNom(e.nom) : null);

function compter(c: CalqueDoc): number {
  if (!c.visible) return 0;
  if (raisonImage(c)) return 1;
  return c.type === 'groupe' ? c.enfants.reduce((n, e) => n + compter(etatDans(c, e) ? { ...e, visible: true } : e), 0) : 0;
}

/** Marge autour d'un calque rendu en image (ombre, contour, flou débordent de sa boîte). */
function marge(c: CalqueDoc): number {
  let m = 2;
  const ombres = [...(c.ombre ? [c.ombre] : []), ...(c.ombresSup ?? [])];
  m += Math.max(0, ...ombres.map((o) => o.flou + Math.max(Math.abs(o.dx), Math.abs(o.dy))));
  if ('contour' in c) m += listeContours(c.contour, c.contoursSup).reduce((s, x) => s + x.taille * 2, 0);
  if (c.flou) m += c.flou * 2;
  if (c.type === 'groupe') m += Math.max(0, ...c.enfants.map(marge));
  return Math.ceil(m);
}

/** Rend un calque seul (rotation comprise) en PNG, recadré sur sa boîte. Roblox réduit tout à 1024 px. */
async function rasteriser(c: CalqueDoc): Promise<{ png: Uint8Array; boite: Boite } | null> {
  const o = await construireObjet({ ...c, fusion: undefined, visible: true });
  const br = o.getBoundingRect();
  const m = marge(c);
  const x0 = Math.floor(br.left - m);
  const y0 = Math.floor(br.top - m);
  const w = Math.ceil(br.left + br.width + m) - x0;
  const h = Math.ceil(br.top + br.height + m) - y0;
  if (w < 1 || h < 1) return null;
  const e = Math.min(1, 1024 / Math.max(w, h));
  const el = canvasDe(w * e, h * e);
  const sc = new StaticCanvas(el, { width: el.width, height: el.height, enableRetinaScaling: false, renderOnAddRemove: false });
  try {
    sc.add(o);
    sc.setViewportTransform([e, 0, 0, e, -x0 * e, -y0 * e]);
    sc.renderAll();
    const sortie = canvasDe(el.width, el.height);
    const ctx = ctx2d(sortie);
    ctx.drawImage(sc.lowerCanvasEl, 0, 0);
    const px = ctx.getImageData(0, 0, sortie.width, sortie.height).data;
    let vide = true;
    for (let i = 3; i < px.length; i += 4)
      if (px[i] > 0) {
        vide = false;
        break;
      }
    if (vide) return null;
    return { png: await canvasEnPng(sortie), boite: { cx: x0 + w / 2, cy: y0 + h / 2, w, h, angle: 0 } };
  } finally {
    void sc.dispose();
  }
}

async function elementImage(c: CalqueDoc, x: Contexte): Promise<Element | null> {
  const r = await rasteriser(c);
  if (!r) return null;
  x.images++;
  x.etape(t('Envoi des images sur Roblox ({n}/{total})…', { n: x.images, total: x.aEnvoyer }));
  const id = await x.envoyer(r.png, c.nom);
  if (c.fusion) x.avertissements.add(t('Les modes de fusion n’existent pas sur Roblox : calques rendus en mode normal.'));
  return {
    boite: r.boite,
    fabriquer: (p, z) => ({
      ClassName: estBouton(c.nom) ? 'ImageButton' : 'ImageLabel',
      Name: c.nom,
      Properties: { ...placement(r.boite, p, z), BackgroundTransparency: 1, Image: id, ScaleType: 'Stretch' },
    }),
  };
}

async function hauteurTexte(c: CalqueTexte): Promise<{ h: number; lignes: number }> {
  const o = (await construireObjet({ ...c, ombre: null, masque: null })) as unknown as { height: number; textLines?: string[] };
  return { h: o.height * c.sy, lignes: o.textLines?.length ?? 1 };
}

async function element(c: CalqueDoc, x: Contexte): Promise<Element | null> {
  if (!c.visible) {
    x.avertissements.add(t('Les calques cachés ne sont pas exportés.'));
    return null;
  }
  if (raisonImage(c)) return elementImage(c, x);
  const op = c.opacite ?? 1;
  switch (c.type) {
    case 'rect':
    case 'ellipse': {
      const w = c.l * c.sx;
      const h = c.h * c.sy;
      const ct = c.contour && c.contour.taille > 0 ? c.contour : null;
      // Le contour de l'éditeur est à cheval sur le bord, celui de Roblox à l'extérieur : boîte réduite d'un demi-contour.
      const retrait = ct ? ct.taille : 0;
      const boite: Boite = { cx: c.x, cy: c.y, w: Math.max(1, w - retrait), h: Math.max(1, h - retrait), angle: c.angle };
      const f = remplissage(c.remplissage);
      const rayon = c.type === 'ellipse' ? 0.5 : Math.min(0.5, Math.max(0, (c.rayon * Math.min(c.sx, c.sy) - retrait / 2) / Math.min(boite.w, boite.h)));
      x.natifs++;
      return {
        boite,
        fabriquer: (p, z) => ({
          ClassName: estBouton(c.nom) ? 'TextButton' : 'Frame',
          Name: c.nom,
          Properties: {
            ...placement(boite, p, z),
            BackgroundColor3: f.base,
            BackgroundTransparency: arrondi(1 - f.alpha * op),
            BorderSizePixel: 0,
            ...(estBouton(c.nom) ? { Text: '' } : {}),
          },
          Children: [
            ...(rayon > 0 ? [{ ClassName: 'UICorner', Name: 'Coins', Properties: { CornerRadius: { UDim: [arrondi(rayon), 0] } } }] : []),
            ...(ct ? [trait(ct, op, true)] : []),
            ...(f.degrade ? [f.degrade] : []),
          ],
        }),
      };
    }
    case 'texte': {
      const { h, lignes } = await hauteurTexte(c);
      const boite: Boite = { cx: c.x, cy: c.y, w: c.largeur * c.sx, h, angle: c.angle };
      const f = remplissage(c.remplissage);
      const famille = FAMILLES[c.police] ?? 'LuckiestGuy';
      if (Math.abs(c.espacement) > 0) x.avertissements.add(t('L’espacement des lettres n’existe pas sur Roblox.'));
      x.natifs++;
      return {
        boite,
        fabriquer: (p, z) => ({
          ClassName: estBouton(c.nom) ? 'TextButton' : 'TextLabel',
          Name: c.nom,
          Properties: {
            ...placement(boite, p, z),
            BackgroundTransparency: 1,
            Text: c.texte,
            TextColor3: f.base,
            TextTransparency: arrondi(1 - f.alpha * op),
            TextScaled: true,
            TextWrapped: lignes > 1,
            TextXAlignment: c.align === 'left' ? 'Left' : c.align === 'right' ? 'Right' : 'Center',
            TextYAlignment: 'Center',
            LineHeight: arrondi(Math.min(3, Math.max(0.5, c.interligne / 1.16)), 2),
            FontFace: {
              Font: { family: `rbxasset://fonts/families/${famille}.json`, weight: c.gras ? 'Bold' : 'Regular', style: c.italique ? 'Italic' : 'Normal' },
            },
          },
          Children: [...(c.contour && c.contour.taille > 0 ? [trait(c.contour, op, false)] : []), ...(f.degrade ? [f.degrade] : [])],
        }),
      };
    }
    case 'groupe': {
      const enfants: Element[] = [];
      const etats: Etat[] = [];
      const fond = c.disposition ? fondDe(c) : null;
      let elFond: Element | null = null;
      for (const e of c.enfants) {
        const etat = etatDans(c, e);
        const el = await element(etat ? { ...e, visible: true } : e, x); // un par un : envois Roblox dans l'ordre, étape lisible
        if (el && etat) etats.push({ etat, el });
        else if (el && e === fond) elFond = el;
        else if (el) enfants.push(el);
      }
      if (!enfants.length) return null;
      if (estDefilement(c)) return defilement(c, elFond ? [elFond, ...enfants] : enfants, x);
      if (c.disposition) return dispose(c, c.disposition, enfants, elFond, etats, op, x);
      // La boîte du bouton (zone cliquable) = son aspect normal ; les états se placent par rapport à elle.
      const bb = englobante(enfants.map((e) => e.boite));
      const boite: Boite = { cx: bb.x + bb.w / 2, cy: bb.y + bb.h / 2, w: bb.w, h: bb.h, angle: 0 };
      x.natifs++;
      return {
        boite,
        fabriquer: (p, z) => ({
          // Groupe « Bouton… » : un TextButton transparent qui contient le fond, l'icône et le texte (tout le bouton se clique).
          ClassName: op < 1 ? 'CanvasGroup' : estBouton(c.nom) ? 'TextButton' : 'Frame',
          Name: c.nom,
          Properties: {
            ...placement(boite, p, z),
            BackgroundTransparency: 1,
            BorderSizePixel: 0,
            ...(op < 1 ? { GroupTransparency: arrondi(1 - op) } : estBouton(c.nom) ? { Text: '' } : {}),
          },
          Children: [...enfants.map((e, i) => e.fabriquer(bb, i + 1)), ...fabriquerEtats(etats, bb, enfants.length + 1)],
        }),
      };
    }
    default:
      return null;
  }
}

/** Calque d'état d'un bouton, prêt à placer. */
interface Etat {
  etat: EtatBouton;
  el: Element;
}

/**
 * Calques d'état d'un bouton : cachés (Visible = false), marqués par l'attribut LupoEtatVisuel. Le module BoutonsLupo
 * du jeu (et l'aperçu d'écran) montre le bon à la place du reste du bouton au survol, à l'appui, désactivé, sélectionné.
 */
function fabriquerEtats(etats: Etat[], parent: { x: number; y: number; w: number; h: number }, z: number): Instance[] {
  return etats.map(({ etat, el }, i) => {
    const inst = el.fabriquer(parent, z + i);
    inst.Properties = { ...inst.Properties, Visible: false };
    inst.attributes = { ...inst.attributes, [ATTR_ETAT_VISUEL]: etat };
    return inst;
  });
}

/**
 * Groupe disposé (auto-layout) → Frame + UIListLayout / UIGridLayout : les éléments gardent leur taille (en proportions
 * de la zone des éléments) et se rangent seuls dans l'ordre (LayoutOrder) ; un élément cloné par le code se range aussi.
 * Avec un fond : Frame (fond dedans) > Frame « Contenu » (zone des éléments, avec la disposition).
 */
function dispose(c: CalqueDoc, d: DispositionAuto, items: Element[], fond: Element | null, etats: Etat[], op: number, x: Contexte): Element {
  const cb = englobante(items.map((e) => e.boite));
  const bb = fond ? englobante([fond.boite, ...items.map((e) => e.boite)]) : cb;
  const boite: Boite = { cx: bb.x + bb.w / 2, cy: bb.y + bb.h / 2, w: bb.w, h: bb.h, angle: 0 };
  const al = (a: DispositionAuto['align'], debut: string, milieu: string, fin: string) => (a === 'debut' ? debut : a === 'fin' ? fin : milieu);
  let regle: Instance;
  if (d.sens === 'grille') {
    const cols = Math.max(1, Math.min(items.length, d.colonnes ?? Math.ceil(Math.sqrt(items.length))));
    const lignes = Math.ceil(items.length / cols);
    const cw = (cb.w - (cols - 1) * d.espace) / cols;
    const ch = (cb.h - (lignes - 1) * d.espace) / lignes;
    regle = {
      ClassName: 'UIGridLayout',
      Name: 'Disposition',
      Properties: {
        CellSize: udim2(cw / cb.w, ch / cb.h),
        CellPadding: udim2(d.espace / cb.w, d.espace / cb.h),
        FillDirection: 'Horizontal',
        FillDirectionMaxCells: cols,
        SortOrder: 'LayoutOrder',
        StartCorner: 'TopLeft',
        HorizontalAlignment: 'Left',
        VerticalAlignment: 'Top',
      },
    };
  } else {
    const ligne = d.sens === 'ligne';
    regle = {
      ClassName: 'UIListLayout',
      Name: 'Disposition',
      Properties: {
        FillDirection: ligne ? 'Horizontal' : 'Vertical',
        Padding: { UDim: [arrondi(d.espace / (ligne ? cb.w : cb.h)), 0] },
        SortOrder: 'LayoutOrder',
        HorizontalAlignment: ligne ? 'Left' : al(d.align, 'Left', 'Center', 'Right'),
        VerticalAlignment: ligne ? al(d.align, 'Top', 'Center', 'Bottom') : 'Top',
      },
    };
  }
  const ranges = (parent: { x: number; y: number; w: number; h: number }) =>
    items.map((e, i) => {
      const inst = e.fabriquer(parent, i + 1);
      inst.Properties = { ...inst.Properties, LayoutOrder: i + 1 };
      return inst;
    });
  // Avec un fond ou des états : la disposition va dans un cadre « Contenu » (sinon elle rangerait aussi le fond et
  // l'état montré au survol au milieu des éléments).
  const contenu = !!fond || etats.length > 0;
  x.natifs += contenu ? 2 : 1;
  return {
    boite,
    fabriquer: (p, z) => ({
      ClassName: op < 1 ? 'CanvasGroup' : estBouton(c.nom) ? 'TextButton' : 'Frame',
      Name: c.nom,
      Properties: {
        ...placement(boite, p, z),
        BackgroundTransparency: 1,
        BorderSizePixel: 0,
        ...(op < 1 ? { GroupTransparency: arrondi(1 - op) } : estBouton(c.nom) ? { Text: '' } : {}),
      },
      Children: contenu
        ? [
            ...(fond ? [fond.fabriquer(bb, 1)] : []),
            {
              ClassName: 'Frame',
              Name: 'Contenu',
              Properties: {
                ...placement({ cx: cb.x + cb.w / 2, cy: cb.y + cb.h / 2, w: cb.w, h: cb.h, angle: 0 }, bb, 2),
                BackgroundTransparency: 1,
                BorderSizePixel: 0,
              },
              Children: [regle, ...ranges(cb)],
            },
            ...fabriquerEtats(etats, bb, 3),
          ]
        : [regle, ...ranges(cb)],
    }),
  };
}

/** Zone qui défile : position / taille = le rectangle du masque ; toile = de son coin haut gauche jusqu'au bout du contenu. */
async function defilement(c: CalqueDoc, enfants: Element[], x: Contexte): Promise<Element> {
  const m = c.masque!;
  // Le masque est en coordonnées du groupe (centre du groupe, échelle 1).
  const centre = (await construireObjet({ ...c, masque: null })).getCenterPoint();
  const w = Math.max(1, (m.type === 'rect' ? m.l : 1) * Math.abs(m.sx));
  const h = Math.max(1, (m.type === 'rect' ? m.h : 1) * Math.abs(m.sy));
  if (Math.abs(m.angle) > 0.5) x.avertissements.add(t('Zone qui défile : le rectangle du masque doit être droit (rotation ignorée).'));
  const zone = { x: centre.x + m.x - w / 2, y: centre.y + m.y - h / 2, w, h };
  const bb = englobante(enfants.map((e) => e.boite));
  if (bb.x < zone.x - 1 || bb.y < zone.y - 1)
    x.avertissements.add(t('Zone qui défile : le contenu à gauche ou au-dessus de la zone visible ne sera jamais visible.'));
  const toile = { x: zone.x, y: zone.y, w: Math.max(zone.w, bb.x + bb.w - zone.x), h: Math.max(zone.h, bb.y + bb.h - zone.y) };
  const enX = toile.w > zone.w + 1;
  const enY = toile.h > zone.h + 1;
  const boite: Boite = { cx: zone.x + w / 2, cy: zone.y + h / 2, w, h, angle: 0 };
  x.natifs++;
  return {
    boite,
    fabriquer: (p, z) => ({
      ClassName: 'ScrollingFrame',
      Name: c.nom,
      Properties: {
        ...placement(boite, p, z),
        BackgroundTransparency: 1,
        BorderSizePixel: 0,
        // En proportions de la zone : les enfants (en Scale) se placent dans la toile, comme dans l'éditeur.
        CanvasSize: udim2(toile.w / zone.w, toile.h / zone.h),
        ScrollingDirection: enX && enY ? 'XY' : enX ? 'X' : 'Y',
        ScrollBarThickness: 12,
        ScrollBarImageColor3: { Color3: [0.85, 0.85, 0.85] },
        ScrollBarImageTransparency: 0.15,
        ElasticBehavior: 'WhenScrollable',
      },
      Children: enfants.map((e, i) => e.fabriquer(toile, i + 1)),
    }),
  };
}

/** Noms uniques entre frères (sinon le code du jeu ne sait pas lequel prendre). */
function nomsUniques(i: Instance): void {
  const vus = new Map<string, number>();
  for (const e of i.Children ?? []) {
    if (/^UI[A-Z]/.test(e.ClassName)) continue;
    const base = e.Name.trim().slice(0, 50) || e.ClassName;
    const n = (vus.get(base) ?? 0) + 1;
    vus.set(base, n);
    e.Name = n > 1 ? `${base} ${n}` : base;
    nomsUniques(e);
  }
}

/**
 * Document → ScreenGui. `envoyer` met un PNG sur Roblox et rend « rbxassetid://… ».
 * La toile devient un cadre centré, à la taille de l'éditeur sur un écran 1920×1080, qui garde ses proportions ailleurs.
 */
export async function docVersEcran(
  doc: DocImage,
  nom: string,
  envoyer: (png: Uint8Array, nom: string) => Promise<string>,
  etape: (m: string) => void,
): Promise<ResultatEcran> {
  const x: Contexte = { envoyer, etape, avertissements: new Set(), natifs: 0, images: 0, aEnvoyer: doc.calques.reduce((n, c) => n + compter(c), 0) };
  etape(t('Conversion des calques…'));
  const elements: Element[] = [];
  for (const c of doc.calques) {
    const e = await element(c, x);
    if (e) elements.push(e);
  }
  const L = doc.largeur;
  const H = doc.hauteur;
  const toile = { x: 0, y: 0, w: L, h: H };
  const k = Math.min(1, REF.l / L, REF.h / H);
  const cadre: Instance = {
    ClassName: 'Frame',
    Name: 'Cadre',
    Properties: {
      AnchorPoint: { Vector2: [0.5, 0.5] },
      Position: udim2(0.5, 0.5),
      Size: udim2((L * k) / REF.l, (H * k) / REF.h),
      BackgroundTransparency: 1,
      BorderSizePixel: 0,
    },
    Children: [
      { ClassName: 'UIAspectRatioConstraint', Name: 'Proportions', Properties: { AspectRatio: arrondi(L / H) } },
      ...elements.map((e, i) => e.fabriquer(toile, i + 1)),
    ],
  };
  const modele: Instance = {
    ClassName: 'ScreenGui',
    Name: nom,
    Properties: { ResetOnSpawn: false, ZIndexBehavior: 'Sibling', IgnoreGuiInset: true },
    Children: [cadre],
  };
  nomsUniques(cadre);
  return { modele, natifs: x.natifs, images: x.images, avertissements: [...x.avertissements] };
}

(window as unknown as { __lupoEcranRoblox?: typeof docVersEcran }).__lupoEcranRoblox = docVersEcran; // scripts de test (envoi simulé)
