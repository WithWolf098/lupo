// Opérations sur un document entier (menu Image de l'éditeur, outil retoucher_image des agents).
import { util } from 'fabric';
import type { DemandeRetouche, QualiteDetourage, ResultatRetouche } from '../shared/api';
import { api } from './api';
import { retirerFond } from './detourage';
import { agrandirCanvas, vectoriserCanvas } from './iaImage';
import {
  type CalqueDoc,
  type Contour,
  type DocImage,
  type Ombre,
  type Remplissage,
  baseCalque,
  calqueImage,
  canvasDe,
  canvasDepuisUrl,
  canvasEnPng,
  construireObjet,
  ctx2d,
  docDepuisImage,
  modeFusionValide,
  nouvelId,
  policeReelle,
  reduire,
  rendreDoc,
} from './moteurImage';
import { ETATS_BOUTON, calquesEtat, estBouton, etatDuNom, nouveauCalqueEtat } from './etatsBouton';
import { aEntretenir, copieDetachee, dispositionValide, entretenirCalques, parcourir, refaireInstance, transformerCalques } from './miseEnPageImage';

const copie = <T>(x: T): T => structuredClone(x);

/** Change la taille de la toile ; le contenu remplit (couvrir), reste entier (contenir), s'étire, ou ne bouge pas (centrer). */
export function formatDoc(doc: DocImage, L: number, H: number, mode: 'couvrir' | 'contenir' | 'etirer' | 'centrer'): DocImage {
  const d = copie(doc);
  L = Math.max(1, Math.round(L));
  H = Math.max(1, Math.round(H));
  const ex = L / d.largeur;
  const ey = H / d.hauteur;
  const k = mode === 'couvrir' ? Math.max(ex, ey) : mode === 'contenir' ? Math.min(ex, ey) : 1;
  const kx = mode === 'etirer' ? ex : k;
  const ky = mode === 'etirer' ? ey : k;
  transformerCalques(d.calques, kx, ky, L / 2 - (d.largeur / 2) * kx, H / 2 - (d.hauteur / 2) * ky);
  d.largeur = L;
  d.hauteur = H;
  return d;
}

export function recadrerDoc(doc: DocImage, x: number, y: number, l: number, h: number): DocImage {
  const d = copie(doc);
  transformerCalques(d.calques, 1, 1, -x, -y);
  d.largeur = Math.max(1, Math.round(l));
  d.hauteur = Math.max(1, Math.round(h));
  return d;
}

function tournerCalques(calques: CalqueDoc[], angle: number, cx: number, cy: number, ncx: number, ncy: number): void {
  const a = (angle * Math.PI) / 180;
  const cos = Math.round(Math.cos(a));
  const sin = Math.round(Math.sin(a));
  for (const c of calques) {
    const dx = c.x - cx;
    const dy = c.y - cy;
    c.x = ncx + dx * cos - dy * sin;
    c.y = ncy + dx * sin + dy * cos;
    c.angle = (c.angle + angle) % 360;
    if (c.type === 'groupe') tournerCalques(c.enfants, angle, cx, cy, ncx, ncy);
  }
}

export function tournerDoc(doc: DocImage, angle: 90 | 180 | 270): DocImage {
  const d = copie(doc);
  const echange = angle !== 180;
  const L = echange ? d.hauteur : d.largeur;
  const H = echange ? d.largeur : d.hauteur;
  tournerCalques(d.calques, angle, d.largeur / 2, d.hauteur / 2, L / 2, H / 2);
  d.largeur = L;
  d.hauteur = H;
  return d;
}

function retournerCalques(calques: CalqueDoc[], h: boolean, L: number, H: number): void {
  for (const c of calques) {
    if (h) {
      c.x = L - c.x;
      c.flipX = !c.flipX;
    } else {
      c.y = H - c.y;
      c.flipY = !c.flipY;
    }
    c.angle = -c.angle;
    if (c.type === 'groupe') retournerCalques(c.enfants, h, L, H);
  }
}

export function retournerDoc(doc: DocImage, sens: 'horizontal' | 'vertical'): DocImage {
  const d = copie(doc);
  retournerCalques(d.calques, sens === 'horizontal', d.largeur, d.hauteur);
  return d;
}

/** Fusionne tout en un seul calque d'image, décalé de moitié avec raccord (textures qui se répètent). */
export async function decalerMoitie(doc: DocImage): Promise<DocImage> {
  const plat = await rendreDoc(doc);
  const L = plat.width;
  const H = plat.height;
  const out = document.createElement('canvas');
  out.width = L;
  out.height = H;
  const c = ctx2d(out);
  const mx = Math.floor(L / 2);
  const my = Math.floor(H / 2);
  for (const [x, y] of [
    [-mx, -my],
    [L - mx, -my],
    [-mx, H - my],
    [L - mx, H - my],
  ])
    c.drawImage(plat, x, y);
  return { ...copie(doc), calques: [calqueImage(out.toDataURL('image/png'), 'Texture décalée', L / 2, H / 2)] };
}

// ---------- Outil retoucher_image des agents ----------

const nombre = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const nombreOpt = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const texte = (x: unknown, d: string) => (typeof x === 'string' && x ? x : d);
const nomCalque = (x: unknown, d: string) => texte(x, d).trim().slice(0, 60) || d;
const r0 = (x: number) => Math.round(x);

function remplissageDe(op: Record<string, unknown>, defaut: string): Remplissage {
  const g = op.degrade;
  if (Array.isArray(g) && g.length >= 2) return { type: 'lineaire', angle: 90, arrets: g.map((c, i) => ({ pos: i / (g.length - 1), couleur: String(c) })) };
  return texte(op.couleur, defaut);
}
function contourDe(x: unknown) {
  const c = x as { taille?: number; couleur?: string } | undefined;
  return c && nombre(c.taille, 0) > 0 ? { taille: nombre(c.taille, 4), couleur: texte(c.couleur, '#000000') } : null;
}
/** Un contour, ou une liste (du plus intérieur au plus extérieur) → contour principal + contours en plus. */
function contoursDe(x: unknown): { contour: Contour | null; contoursSup?: Contour[] } {
  if (!Array.isArray(x)) return { contour: contourDe(x), contoursSup: undefined };
  const l = x
    .map(contourDe)
    .filter((c): c is Contour => !!c)
    .slice(0, 5);
  return { contour: l[0] ?? null, contoursSup: l.length > 1 ? l.slice(1) : undefined };
}
function ombreDe(x: unknown, d: Ombre): Ombre {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return { couleur: texte(o.couleur, d.couleur), flou: nombre(o.flou, d.flou), dx: nombre(o.dx, d.dx), dy: nombre(o.dy, d.dy) };
}
/** Une ombre, ou une liste → ombre principale + ombres en plus. */
function ombresDe(x: unknown, d: Ombre): { ombre: Ombre | null; ombresSup?: Ombre[] } {
  if (!Array.isArray(x)) return { ombre: ombreDe(x, d), ombresSup: undefined };
  const l = x.slice(0, 5).map((o) => ombreDe(o, d));
  return { ombre: l[0] ?? null, ombresSup: l.length > 1 ? l.slice(1) : undefined };
}

/** Largeur d'un texte d'une ligne (pour que la zone de texte colle aux mots). */
function largeurTexte(t: string, police: string, taille: number): number {
  const c = document.createElement('canvas').getContext('2d')!;
  c.font = `${taille}px "${police}"`;
  return Math.max(...t.split('\n').map((l) => c.measureText(l).width)) * 1.08 + taille * 0.3;
}

/** Où se trouve un calque : la liste qui le contient (la toile ou un groupe) et sa place dedans. */
interface Place {
  c: CalqueDoc;
  liste: CalqueDoc[];
}

function tousLesNoms(calques: CalqueDoc[], out: string[] = []): string[] {
  for (const c of calques) {
    out.push(c.nom);
    if (c.type === 'groupe') tousLesNoms(c.enfants, out);
  }
  return out;
}
/** Cherche du dessus vers le dessous (deux calques du même nom : celui du dessus), aussi dans les groupes. */
function chercher(calques: CalqueDoc[], f: (c: CalqueDoc) => boolean, dansInstances = true, dansEtats = true): Place | null {
  for (let i = calques.length - 1; i >= 0; i--) {
    const c = calques[i];
    if (f(c)) return { c, liste: calques };
    if (c.type === 'groupe' && (dansInstances || !c.instance) && (dansEtats || !etatDuNom(c.nom))) {
      const r = chercher(c.enfants, f, dansInstances, dansEtats);
      if (r) return r;
    }
  }
  return null;
}
function trouverDans(calques: CalqueDoc[], n: string): Place | null {
  // Les calques d'une instance ont les noms de ceux du composant, ceux d'un état de bouton les noms du bouton : on vise
  // d'abord hors des instances et des états (le composant, l'aspect normal). Un état se vise par chemin.
  const essai = (inst: boolean, etats: boolean) =>
    chercher(calques, (c) => c.nom === n, inst, etats) ??
    chercher(calques, (c) => c.nom.toLowerCase() === n.toLowerCase(), inst, etats) ??
    chercher(calques, (c) => c.id === n, inst, etats);
  return essai(false, false) ?? essai(true, false) ?? essai(true, true);
}
function trouver(doc: DocImage, nom: unknown): Place {
  const n = String(nom ?? '').trim();
  let p = trouverDans(doc.calques, n);
  // Chemin « Bouton Acheter/État Survol/Fond » : chaque morceau cherché dans le groupe trouvé avant.
  if (!p && n.includes('/')) {
    const morceaux = n
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    let liste = doc.calques;
    for (const m of morceaux) {
      p = trouverDans(liste, m);
      if (!p) break;
      if (p.c.type === 'groupe') liste = p.c.enfants;
      else if (m !== morceaux[morceaux.length - 1]) {
        p = null;
        break;
      }
    }
  }
  if (!p) {
    const noms = tousLesNoms(doc.calques);
    throw new Error(`calque « ${n} » introuvable. Calques : ${noms.length ? noms.map((x) => `« ${x} »`).join(', ') : 'aucun'}.`);
  }
  return p;
}
const nomsDe = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : typeof x === 'string' ? [x] : []);

interface Boite {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** Boîte du calque sur la toile (rotation, échelle et contour compris). */
async function boite(c: CalqueDoc): Promise<Boite> {
  const o = await construireObjet(c);
  const b = o.getBoundingRect();
  return { left: b.left, top: b.top, width: b.width, height: b.height };
}
function englobe(b: Boite[]): Boite {
  const l = Math.min(...b.map((x) => x.left));
  const t = Math.min(...b.map((x) => x.top));
  return { left: l, top: t, width: Math.max(...b.map((x) => x.left + x.width)) - l, height: Math.max(...b.map((x) => x.top + x.height)) - t };
}
const deplacer = (c: CalqueDoc, dx: number, dy: number) => transformerCalques([c], 1, 1, dx, dy);

/** Calque visé par contour / ombre / réglages… : « calque » donné, sinon le dernier calque d'image ajouté. */
function viser(doc: DocImage, op: Record<string, unknown>, cible: { id: string | null }, imageSeulement: boolean): CalqueDoc {
  let c: CalqueDoc | undefined;
  if (op.calque !== undefined) c = trouver(doc, op.calque).c;
  else c = chercher(doc.calques, (x) => x.id === cible.id && x.type === 'image')?.c;
  if (!c) throw new Error(`aucun calque d'image (donne « calque », « entree », ou ajoute une image d'abord).`);
  if (imageSeulement && c.type !== 'image') throw new Error(`« ${c.nom} » n'est pas un calque d'image.`);
  return c;
}

async function appliquerOperation(
  doc: DocImage,
  op: Record<string, unknown>,
  fichiers: Record<string, string>,
  cible: { id: string | null },
  notes: string[],
): Promise<DocImage> {
  const L = doc.largeur;
  const H = doc.hauteur;
  switch (op.op) {
    case 'format':
      return formatDoc(doc, nombre(op.largeur, L), nombre(op.hauteur, H), (['couvrir', 'contenir', 'etirer'] as const).find((m) => m === op.mode) ?? 'couvrir');
    case 'recadrer':
      return recadrerDoc(doc, nombre(op.x, 0), nombre(op.y, 0), nombre(op.largeur, L), nombre(op.hauteur, H));
    case 'tourner':
      return tournerDoc(doc, ([90, 180, 270] as const).find((a) => a === op.angle) ?? 90);
    case 'retourner':
      return retournerDoc(doc, op.sens === 'vertical' ? 'vertical' : 'horizontal');
    case 'retirer_fond': {
      const c = viser(doc, op, cible, true);
      if (c.type !== 'image') return doc;
      const src = await canvasDepuisUrl(c.src);
      const q: QualiteDetourage = op.qualite === 'rapide' ? 'rapide' : 'haute';
      await retirerFond(src, q);
      c.src = src.toDataURL('image/png');
      notes.push(`fond retiré (${q === 'haute' ? 'haute qualité' : 'rapide'})`);
      return doc;
    }
    case 'agrandir':
    case 'vectoriser': {
      const c = viser(doc, op, cible, true);
      if (c.type !== 'image') return doc;
      const src = await canvasDepuisUrl(c.src);
      const out =
        op.op === 'agrandir'
          ? await agrandirCanvas(src, op.facteur === 2 ? 2 : 4)
          : (await vectoriserCanvas(src, nombre(op.couleurs, 24), Math.min(1, Math.max(0, nombre(op.detail, 0.8))))).canvas;
      const kx = out.width / src.width;
      const ky = out.height / src.height;
      const k = (kx + ky) / 2;
      c.src = out.toDataURL('image/png');
      c.sx /= kx;
      c.sy /= ky;
      if (c.contour) c.contour = { ...c.contour, taille: c.contour.taille * k };
      if (c.contoursSup) c.contoursSup = c.contoursSup.map((x) => ({ ...x, taille: x.taille * k }));
      if (c.reglages.flou) c.reglages = { ...c.reglages, flou: c.reglages.flou * k };
      notes.push(
        `« ${c.nom} » ${op.op === 'agrandir' ? 'agrandi' : 'vectorisé'} (${src.width}×${src.height} → ${out.width}×${out.height} pixels, même taille sur la toile)`,
      );
      return doc;
    }
    case 'reglages': {
      const c = viser(doc, op, cible, true);
      if (c.type !== 'image') return doc;
      c.reglages = {
        lum: nombre(op.luminosite, c.reglages.lum),
        contraste: nombre(op.contraste, c.reglages.contraste),
        sat: nombre(op.saturation, c.reglages.sat),
        teinte: nombre(op.teinte, c.reglages.teinte),
        flou: nombre(op.flou, c.reglages.flou),
      };
      return doc;
    }
    case 'contour': {
      const c = viser(doc, op, cible, false);
      if (c.type === 'groupe') throw new Error('un groupe n’a pas de contour : mets-le sur ses calques.');
      Object.assign(c, contoursDe(Array.isArray(op.contours) ? op.contours : op));
      return doc;
    }
    case 'ombre': {
      const c = viser(doc, op, cible, false);
      const d = { couleur: 'rgba(0,0,0,0.55)', flou: 16, dx: 0, dy: 8 };
      Object.assign(c, op.aucune ? { ombre: null, ombresSup: undefined } : ombresDe(Array.isArray(op.ombres) ? op.ombres : op, d));
      return doc;
    }
    case 'masque_rond': {
      const c = viser(doc, op, cible, false);
      const o = await construireObjet({ ...c, masque: null });
      const r = Math.min(o.width, o.height) / 2;
      c.masque = { ...baseCalque('Masque rond', 0, 0), type: 'ellipse', l: r * 2, h: r * 2, remplissage: '#000000', contour: null };
      return doc;
    }
    case 'masque': {
      // Le calque « forme » découpe le calque « calque » (comme « avec le calque du dessus » de l'éditeur).
      const p = trouver(doc, op.calque);
      const f = trouver(doc, op.forme);
      if (p.c === f.c) throw new Error('le calque et sa forme de masque doivent être différents.');
      if (f.c.type === 'groupe') throw new Error('un groupe ne peut pas servir de masque : prends une forme, un texte ou une image.');
      const oc = await construireObjet({ ...p.c, masque: null });
      const of = await construireObjet({ ...f.c, masque: null });
      const d = util.qrDecompose(util.multiplyTransformMatrices(util.invertTransform(oc.calcTransformMatrix()), of.calcTransformMatrix()));
      f.liste.splice(f.liste.indexOf(f.c), 1);
      p.c.masque = {
        ...f.c,
        x: d.translateX,
        y: d.translateY,
        angle: d.angle,
        sx: d.scaleX,
        sy: d.scaleY,
        flipX: false,
        flipY: false,
        opacite: 1,
        ombre: null,
        masque: null,
        fusion: undefined,
        flou: undefined,
      };
      return doc;
    }
    case 'retirer_masque': {
      const p = trouver(doc, op.calque);
      const m = p.c.masque;
      if (!m) throw new Error(`« ${p.c.nom} » n'a pas de masque.`);
      const oc = await construireObjet({ ...p.c, masque: null });
      const om = await construireObjet(m);
      const d = util.qrDecompose(util.multiplyTransformMatrices(oc.calcTransformMatrix(), om.calcTransformMatrix()));
      p.c.masque = null;
      p.liste.splice(p.liste.indexOf(p.c) + 1, 0, {
        ...m,
        id: nouvelId(),
        nom: m.nom || 'Masque',
        x: d.translateX,
        y: d.translateY,
        angle: d.angle,
        sx: d.scaleX,
        sy: d.scaleY,
      });
      return doc;
    }
    case 'image': {
      const url = fichiers[String(op.fichier)];
      if (!url) throw new Error(`Image introuvable : ${op.fichier}`);
      const s = await canvasDepuisUrl(url);
      const lv = nombre(op.largeur, 0);
      const hv = nombre(op.hauteur, 0);
      const k = lv && hv ? null : lv ? lv / s.width : hv ? hv / s.height : Math.min(1, (L * 0.8) / s.width, (H * 0.8) / s.height);
      const nom = nomCalque(
        op.nom,
        String(op.fichier)
          .split(/[\\/]/)
          .pop()!
          .replace(/\.\w+$/, ''),
      );
      const c = calqueImage(url, nom, nombre(op.x, L / 2), nombre(op.y, H / 2), k ?? 1);
      if (k === null) {
        c.sx = lv / s.width;
        c.sy = hv / s.height;
      }
      c.angle = nombre(op.angle, 0);
      doc.calques.push(c);
      cible.id = c.id;
      return doc;
    }
    case 'texte': {
      const police = policeReelle(texte(op.police, 'Luckiest Guy'));
      const taille = nombre(op.taille, Math.round(H / 8));
      const t = texte(op.texte, 'Texte');
      try {
        await document.fonts.load(`${taille}px "${police}"`);
      } catch {
        /* police par défaut */
      }
      doc.calques.push({
        ...baseCalque(nomCalque(op.nom, t.slice(0, 30)), nombre(op.x, L / 2), nombre(op.y, H / 2)),
        angle: nombre(op.angle, 0),
        type: 'texte',
        texte: t,
        police,
        taille,
        gras: false,
        italique: false,
        align: 'center',
        remplissage: remplissageDe(op, '#ffffff'),
        largeur: largeurTexte(t, police, taille),
        interligne: 1.05,
        espacement: 0,
        ...contoursDe(op.contour),
        ...(op.ombre
          ? ombresDe(op.ombre === true ? {} : op.ombre, { couleur: 'rgba(0,0,0,0.5)', flou: Math.round(taille / 10), dx: 0, dy: Math.round(taille / 14) })
          : { ombre: null }),
        fusion: modeFusionValide(op.fusion),
        flou: nombre(op.flou_calque, 0) > 0 ? nombre(op.flou_calque, 0) : undefined,
      });
      return doc;
    }
    case 'forme': {
      const forme = String(op.forme);
      const base = baseCalque(forme, nombre(op.x, L / 2), nombre(op.y, H / 2));
      const l = nombre(op.largeur, L / 2);
      const h = nombre(op.hauteur, H / 2);
      const remplissage = remplissageDe(op, '#4ade80');
      const { contour, contoursSup } = contoursDe(op.contour);
      const c: CalqueDoc =
        forme === 'ellipse'
          ? { ...base, nom: 'Ellipse', type: 'ellipse', l, h, remplissage, contour }
          : forme === 'etoile' || forme === 'polygone'
            ? {
                ...base,
                nom: forme === 'etoile' ? 'Étoile' : 'Polygone',
                type: 'polygone',
                l,
                h,
                cotes: nombre(op.cotes, forme === 'etoile' ? 5 : 6),
                creux: forme === 'etoile' ? 0.48 : 0,
                remplissage,
                contour,
              }
            : { ...base, nom: 'Rectangle', type: 'rect', l, h, rayon: nombre(op.rayon, 0), remplissage, contour };
      c.nom = nomCalque(op.nom, c.nom);
      c.angle = nombre(op.angle, 0);
      c.fusion = modeFusionValide(op.fusion);
      if (nombre(op.flou_calque, 0) > 0) c.flou = nombre(op.flou_calque, 0);
      if (contoursSup) c.contoursSup = contoursSup;
      if (op.ombre && typeof op.ombre === 'object') Object.assign(c, ombresDe(op.ombre, { couleur: 'rgba(0,0,0,0.45)', flou: 12, dx: 0, dy: 6 }));
      if (op.derriere) doc.calques.unshift(c);
      else doc.calques.push(c);
      return doc;
    }
    case 'fond':
      doc.calques.unshift({
        ...baseCalque(nomCalque(op.nom, 'Fond'), L / 2, H / 2),
        type: 'rect',
        l: L,
        h: H,
        rayon: 0,
        remplissage: remplissageDe(op, '#ffffff'),
        contour: null,
      });
      return doc;

    // ---------- Mise en page (façon Figma) ----------

    case 'aligner': {
      const places = nomsDe(op.calques).map((n) => trouver(doc, n));
      if (!places.length) throw new Error('donne au moins un calque dans « calques ».');
      const boites = await Promise.all(places.map((p) => boite(p.c)));
      const marge = nombre(op.marge, 0);
      const surToile = places.length === 1 || op.sur === 'toile';
      const ref = surToile ? { left: marge, top: marge, width: L - 2 * marge, height: H - 2 * marge } : englobe(boites);
      const mode = String(op.mode);
      places.forEach((p, i) => {
        const b = boites[i];
        let dx = 0;
        let dy = 0;
        if (mode === 'gauche') dx = ref.left - b.left;
        if (mode === 'centre_h' || mode === 'centre') dx = ref.left + ref.width / 2 - (b.left + b.width / 2);
        if (mode === 'droite') dx = ref.left + ref.width - (b.left + b.width);
        if (mode === 'haut') dy = ref.top - b.top;
        if (mode === 'centre_v' || mode === 'centre') dy = ref.top + ref.height / 2 - (b.top + b.height / 2);
        if (mode === 'bas') dy = ref.top + ref.height - (b.top + b.height);
        deplacer(p.c, dx, dy);
      });
      return doc;
    }
    case 'distribuer': {
      const horizontal = op.axe !== 'vertical';
      const espace = nombreOpt(op.espace);
      const places = nomsDe(op.calques).map((n) => trouver(doc, n));
      if (places.length < (espace === undefined ? 3 : 2))
        throw new Error(espace === undefined ? 'il faut au moins 3 calques (ou 2 avec « espace »).' : 'il faut au moins 2 calques.');
      const items = await Promise.all(places.map(async (p) => ({ c: p.c, b: await boite(p.c) })));
      const debut = (b: Boite) => (horizontal ? b.left : b.top);
      const taille = (b: Boite) => (horizontal ? b.width : b.height);
      // Ordre : celui de la liste si « espace » (rangée voulue), sinon de gauche à droite / de haut en bas.
      if (espace === undefined) items.sort((a, b) => debut(a.b) - debut(b.b));
      const dernier = items[items.length - 1];
      const ecart = espace ?? (debut(dernier.b) + taille(dernier.b) - debut(items[0].b) - items.reduce((s, x) => s + taille(x.b), 0)) / (items.length - 1);
      let pos = debut(items[0].b);
      for (const { c, b } of items) {
        const d = pos - debut(b);
        deplacer(c, horizontal ? d : 0, horizontal ? 0 : d);
        pos += taille(b) + ecart;
      }
      return doc;
    }
    case 'grouper': {
      const places = nomsDe(op.calques).map((n) => trouver(doc, n));
      const uniques = [...new Map(places.map((p) => [p.c, p])).values()];
      if (uniques.length < 2) throw new Error('il faut au moins 2 calques différents à grouper.');
      const liste = uniques[0].liste;
      if (uniques.some((p) => p.liste !== liste)) throw new Error('les calques à grouper doivent être au même niveau (pas dans des groupes différents).');
      uniques.sort((a, b) => liste.indexOf(a.c) - liste.indexOf(b.c));
      const index = liste.indexOf(uniques[0].c);
      for (const p of uniques) liste.splice(liste.indexOf(p.c), 1);
      const g: CalqueDoc = { ...baseCalque(nomCalque(op.nom, 'Groupe'), 0, 0), type: 'groupe', enfants: uniques.map((p) => p.c) };
      const b = await boite(g);
      g.x = b.left + b.width / 2;
      g.y = b.top + b.height / 2;
      liste.splice(index, 0, g);
      return doc;
    }
    case 'degrouper': {
      const p = trouver(doc, op.calque);
      if (p.c.type !== 'groupe') throw new Error(`« ${p.c.nom} » n'est pas un groupe.`);
      if (p.c.masque || p.c.ombre || p.c.opacite < 1) notes.push(`groupe « ${p.c.nom} » défait : son masque, son ombre et son opacité sont perdus`);
      p.liste.splice(p.liste.indexOf(p.c), 1, ...p.c.enfants);
      return doc;
    }
    case 'dupliquer': {
      const p = trouver(doc, op.calque);
      // Copie d'un composant (ou d'une instance) = une instance : elle suivra le composant.
      const c = copieDetachee(p.c);
      c.nom = nomCalque(op.nom, `${p.c.nom} 2`);
      if (c.instance) notes.push(`« ${c.nom} » est une instance du composant (elle le suit ; textes à changer avec l'opération instance)`);
      // Enfants d'un groupe copié : « Offre1 » → « Offre2 » renomme aussi « Prix1 » → « Prix2 » (sinon « Prix1 Offre2 »),
      // pour que chaque calque (et chaque objet de l'écran Roblox) garde un nom unique. Pas dans une instance (remplacements par nom).
      if (c.type === 'groupe' && !c.instance) {
        const ancien = /(\d+)$/.exec(p.c.nom)?.[1];
        const nouveau = /(\d+)$/.exec(c.nom)?.[1];
        const renommer = (l: CalqueDoc[]) => {
          for (const x of l) {
            x.nom = ancien && nouveau && x.nom.endsWith(ancien) ? x.nom.slice(0, -ancien.length) + nouveau : `${x.nom} ${c.nom}`.slice(0, 60);
            if (x.type === 'groupe') renommer(x.enfants);
          }
        };
        renommer(c.enfants);
      }
      deplacer(c, nombre(op.dx, 0), nombre(op.dy, 0));
      p.liste.splice(p.liste.indexOf(p.c) + 1, 0, c);
      return doc;
    }
    case 'supprimer': {
      const p = trouver(doc, op.calque);
      p.liste.splice(p.liste.indexOf(p.c), 1);
      return doc;
    }
    case 'disposition': {
      const p = trouver(doc, op.calque);
      if (p.c.type !== 'groupe') throw new Error(`« ${p.c.nom} » n'est pas un groupe (groupe d'abord les calques à ranger).`);
      if (op.sens === 'aucune') {
        p.c.disposition = null;
        return doc;
      }
      const d = dispositionValide({ sens: op.sens, espace: op.espace, marge: op.marge, align: op.alignement, colonnes: op.colonnes });
      if (!d) throw new Error('sens : ligne, colonne, grille ou aucune.');
      p.c.disposition = d;
      return doc;
    }
    case 'composant': {
      const p = trouver(doc, op.calque);
      if (p.c.instance) throw new Error(`« ${p.c.nom} » est une instance : détache-la d'abord (opération detacher).`);
      if (op.aucun) p.c.composant = undefined;
      else p.c.composant ??= { id: nouvelId() };
      return doc;
    }
    case 'instance': {
      const textes =
        op.textes && typeof op.textes === 'object'
          ? Object.fromEntries(Object.entries(op.textes as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
          : undefined;
      const images = op.images && typeof op.images === 'object' ? (op.images as Record<string, string>) : undefined;
      const urls = images ? Object.fromEntries(Object.entries(images).map(([k, f]) => [k, fichiers[f] ?? ''])) : undefined;
      if (urls && Object.values(urls).some((u) => !u)) throw new Error('image introuvable dans « images » (chemins du projet, ex. Images/x.png).');
      if (op.calque !== undefined) {
        // Instance existante : remplacements ajoutés (texte vide = celui du composant).
        const p = trouver(doc, op.calque);
        if (!p.c.instance) throw new Error(`« ${p.c.nom} » n'est pas une instance de composant.`);
        const i = p.c.instance;
        i.textes = { ...i.textes, ...textes };
        for (const [k, v] of Object.entries(i.textes)) if (v === '') delete i.textes[k];
        i.images = { ...i.images, ...urls };
        i.sig = undefined;
        if (nombreOpt(op.x) !== undefined || nombreOpt(op.y) !== undefined) {
          p.c.x = nombre(op.x, p.c.x);
          p.c.y = nombre(op.y, p.c.y);
        }
        return doc;
      }
      const m = trouver(doc, op.composant).c;
      if (!m.composant) throw new Error(`« ${m.nom} » n'est pas un composant (opération composant d'abord).`);
      const base = {
        ...m,
        id: nouvelId(),
        nom: nomCalque(op.nom, `${m.nom} 2`),
        x: nombre(op.x, m.x + 40),
        y: nombre(op.y, m.y + 40),
        instance: { de: m.composant.id, textes, images: urls },
      };
      const n = await refaireInstance(base as CalqueDoc, m);
      if (op.dans !== undefined) {
        const g = trouver(doc, op.dans).c;
        if (g.type !== 'groupe') throw new Error(`« ${g.nom} » n'est pas un groupe.`);
        g.enfants.push(n);
      } else doc.calques.push(n);
      return doc;
    }
    case 'detacher': {
      const p = trouver(doc, op.calque);
      if (!p.c.instance) throw new Error(`« ${p.c.nom} » n'est pas une instance.`);
      p.c.instance = undefined;
      return doc;
    }
    case 'etat_bouton': {
      const g = trouver(doc, op.calque).c;
      if (g.type !== 'groupe' || !estBouton(g.nom))
        throw new Error(`« ${g.nom} » doit être un groupe nommé « Bouton… » (groupe le fond et le texte, puis renomme-le).`);
      if (g.instance) throw new Error(`« ${g.nom} » est une instance : ajoute l'état à son composant « ${nomDuComposant(g.instance.de)} », elle le recopiera.`);
      const etat = ETATS_BOUTON.find((e) => e.id === op.etat)?.id;
      if (!etat) throw new Error('etat : survol, appuye, desactive ou selectionne.');
      const avant = calquesEtat(g).find((x) => x.etat === etat)?.c;
      if (op.retirer) {
        if (avant) g.enfants = g.enfants.filter((c) => c !== avant);
        return doc;
      }
      if (avant) throw new Error(`« ${g.nom} » a déjà « ${avant.nom} » : retouche ses calques (« ${g.nom}/${avant.nom}/… ») ou retire-le d'abord.`);
      const n = nouveauCalqueEtat(g, etat);
      if (!n.enfants.length) throw new Error(`« ${g.nom} » n'a aucun calque visible à copier.`);
      g.enfants.push(n);
      return doc;
    }
    case 'modifier': {
      const p = trouver(doc, op.calque);
      const c = p.c;
      if (typeof op.nouveau_nom === 'string' && op.nouveau_nom.trim()) c.nom = nomCalque(op.nouveau_nom, c.nom);
      if (typeof op.texte === 'string' || nombreOpt(op.taille) !== undefined) {
        if (c.type !== 'texte') throw new Error(`« ${c.nom} » n'est pas un texte.`);
        if (typeof op.texte === 'string') c.texte = op.texte;
        c.taille = nombre(op.taille, c.taille);
        try {
          await document.fonts.load(`${c.taille}px "${c.police}"`);
        } catch {
          /* police par défaut */
        }
        c.largeur = largeurTexte(c.texte, c.police, c.taille);
      }
      if (op.couleur !== undefined || op.degrade !== undefined) {
        if (c.type === 'image' || c.type === 'groupe')
          throw new Error(`« ${c.nom} » n'a pas de couleur (image ou groupe) : change ses calques ou ses réglages.`);
        c.remplissage = remplissageDe(op, '#ffffff');
      }
      if (nombreOpt(op.rayon) !== undefined) {
        if (c.type !== 'rect') throw new Error(`« ${c.nom} » n'est pas un rectangle (rayon).`);
        c.rayon = nombre(op.rayon, 0);
      }
      if (op.contour !== undefined && c.type !== 'groupe') Object.assign(c, contoursDe(op.contour));
      if (op.fusion !== undefined) c.fusion = modeFusionValide(op.fusion);
      if (nombreOpt(op.flou_calque) !== undefined) c.flou = nombre(op.flou_calque, 0) > 0 ? nombre(op.flou_calque, 0) : undefined;
      if (nombreOpt(op.opacite) !== undefined) c.opacite = Math.min(1, Math.max(0, nombre(op.opacite, 1)));
      if (typeof op.visible === 'boolean') c.visible = op.visible;
      if (nombreOpt(op.angle) !== undefined) {
        if (c.type === 'groupe') notes.push(`angle ignoré pour le groupe « ${c.nom} »`);
        else c.angle = nombre(op.angle, 0);
      }
      // Taille : les formes changent vraiment de taille (coins et contours intacts) ; images, textes et groupes gardent
      // leurs proportions si une seule dimension est donnée.
      const lv = nombreOpt(op.largeur);
      const hv = nombreOpt(op.hauteur);
      const ech = nombreOpt(op.echelle);
      if (lv !== undefined || hv !== undefined || ech !== undefined) {
        const b = await boite(c);
        const forme = c.type === 'rect' || c.type === 'ellipse' || c.type === 'polygone';
        let kx = ech ?? (lv !== undefined ? lv / Math.max(1, b.width) : 1);
        let ky = ech ?? (hv !== undefined ? hv / Math.max(1, b.height) : 1);
        if (!forme && ech === undefined) {
          if (lv === undefined) kx = ky;
          if (hv === undefined) ky = kx;
        }
        if (forme && !c.angle) {
          const ep = c.contour ? c.contour.taille : 0;
          if (lv !== undefined || ech !== undefined) c.l = Math.max(1, (ech !== undefined ? b.width * ech : lv!) - ep) / c.sx;
          if (hv !== undefined || ech !== undefined) c.h = Math.max(1, (ech !== undefined ? b.height * ech : hv!) - ep) / c.sy;
        } else {
          const cx = b.left + b.width / 2;
          const cy = b.top + b.height / 2;
          transformerCalques([c], kx, ky, cx * (1 - kx), cy * (1 - ky));
        }
      }
      if (nombreOpt(op.x) !== undefined || nombreOpt(op.y) !== undefined) {
        const b = await boite(c);
        deplacer(
          c,
          nombreOpt(op.x) !== undefined ? nombre(op.x, 0) - (b.left + b.width / 2) : 0,
          nombreOpt(op.y) !== undefined ? nombre(op.y, 0) - (b.top + b.height / 2) : 0,
        );
      }
      if (typeof op.ordre === 'string') {
        const l = p.liste;
        const i = l.indexOf(c);
        const j =
          op.ordre === 'devant'
            ? l.length - 1
            : op.ordre === 'derriere'
              ? 0
              : op.ordre === 'monter'
                ? Math.min(l.length - 1, i + 1)
                : op.ordre === 'descendre'
                  ? Math.max(0, i - 1)
                  : i;
        l.splice(i, 1);
        l.splice(j, 0, c);
      }
      return doc;
    }
    case 'slice': {
      if (op.aucun) {
        doc.slice = null;
        return doc;
      }
      const g = Math.round(nombre(op.gauche, 0));
      const h = Math.round(nombre(op.haut, 0));
      const d = Math.round(nombre(op.droite, g));
      const b = Math.round(nombre(op.bas, h));
      if (g < 0 || h < 0 || d < 0 || b < 0 || g + d >= L || h + b >= H)
        throw new Error(`bords trop grands pour une toile de ${L}×${H} (gauche + droite < largeur, haut + bas < hauteur).`);
      doc.slice = { g, h, d, b };
      return doc;
    }
    default:
      throw new Error(`Opération inconnue : ${String(op.op)}`);
  }
}

const nomsComposants = new Map<string, string>();
const nomDuComposant = (id: string) => nomsComposants.get(id) ?? 'supprimé';

/** Liste des calques pour l'agent (du dessus vers le dessous), avec le centre et la taille de chacun. */
async function decrireCalques(calques: CalqueDoc[], niveau: number, lignes: string[]): Promise<void> {
  for (const c of [...calques].reverse()) {
    if (lignes.length >= 60) {
      lignes.push(`${'  '.repeat(niveau)}…`);
      return;
    }
    const b = await boite(c);
    const etatBouton = etatDuNom(c.nom);
    const etats = [
      c.type,
      c.masque ? 'masqué' : '',
      etatBouton ? `ÉTAT ${etatBouton} du bouton (caché sur l'aperçu, montré dans le jeu à la place du bouton)` : c.visible ? '' : 'caché',
      c.opacite < 1 ? `opacité ${Math.round(c.opacite * 100)} %` : '',
      c.composant ? 'COMPOSANT' : '',
      c.instance ? `instance de « ${nomDuComposant(c.instance.de)} »` : '',
      c.type === 'groupe' && c.disposition ? `disposé en ${c.disposition.sens}, espace ${c.disposition.espace}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    lignes.push(
      `${'  '.repeat(niveau)}- « ${c.nom} » (${etats}) : centre ${r0(b.left + b.width / 2)}, ${r0(b.top + b.height / 2)} · ${r0(b.width)}×${r0(b.height)}`,
    );
    if (c.type === 'groupe') await decrireCalques(c.enfants, niveau + 1, lignes);
  }
}

/**
 * Planche des états des boutons pour l'agent (les calques d'état sont cachés sur l'aperçu normal) : une ligne par bouton
 * (composants et boutons simples, pas les instances qui les recopient), une colonne par aspect, dans le décor du document.
 */
async function plancheEtats(doc: DocImage): Promise<{ jpeg: string; resume: string } | null> {
  const boutons: CalqueDoc[] = [];
  // Pas dans les instances : elles recopient les boutons de leur composant (lignes identiques).
  const chercherBoutons = (liste: CalqueDoc[]) => {
    for (const c of liste) {
      if (c.type !== 'groupe' || c.instance) continue;
      if (calquesEtat(c).length) {
        if (boutons.length < 4) boutons.push(c);
      } else chercherBoutons(c.enfants);
    }
  };
  chercherBoutons(doc.calques);
  if (!boutons.length) return null;
  const CW = 220;
  const CH = 120;
  const MARGE = 14;
  const TETE = 22;
  const lignes: { b: CalqueDoc; variantes: { nom: string; id: string | null }[] }[] = boutons.map((b) => {
    const etats = calquesEtat(b as Extract<CalqueDoc, { type: 'groupe' }>);
    return {
      b,
      variantes: [
        { nom: 'Normal', id: null },
        ...ETATS_BOUTON.filter((e) => etats.some((x) => x.etat === e.id)).map((e) => ({ nom: e.nom, id: etats.find((x) => x.etat === e.id)!.c.id })),
      ],
    };
  });
  const cols = Math.max(...lignes.map((l) => l.variantes.length));
  const sortie = canvasDe(cols * (CW + 10) + 10, lignes.length * (CH + TETE + 10) + 10);
  const ctx = ctx2d(sortie);
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(0, 0, sortie.width, sortie.height);
  ctx.font = '13px sans-serif';
  ctx.textBaseline = 'top';
  for (const [i, l] of lignes.entries()) {
    // Boîte qui contient tous les aspects du bouton.
    const tout = structuredClone(l.b);
    if (tout.type === 'groupe') for (const e of tout.enfants) e.visible = true;
    tout.visible = true;
    const bx = await boite(tout);
    const sx = Math.max(0, bx.left - MARGE);
    const sy = Math.max(0, bx.top - MARGE);
    const sw = Math.min(doc.largeur - sx, bx.width + MARGE * 2);
    const sh = Math.min(doc.hauteur - sy, bx.height + MARGE * 2);
    const k = Math.min(CW / sw, CH / sh, 3);
    for (const [j, v] of l.variantes.entries()) {
      const d = copie(doc);
      const g = trouverDans(d.calques, l.b.id)?.c;
      if (g?.type === 'groupe' && v.id) for (const e of g.enfants) e.visible = e.id === v.id;
      const rendu = await rendreDoc(d);
      const x = 10 + j * (CW + 10);
      const y = 10 + i * (CH + TETE + 10);
      ctx.fillStyle = '#e8e2d6';
      ctx.fillText(j === 0 ? `${l.b.nom} · ${v.nom}` : v.nom, x, y, CW);
      ctx.drawImage(rendu, sx, sy, sw, sh, x + (CW - sw * k) / 2, y + TETE + (CH - sh * k) / 2, sw * k, sh * k);
    }
  }
  return {
    jpeg: sortie.toDataURL('image/jpeg', 0.88).split(',')[1],
    resume: lignes.map((l) => `« ${l.b.nom} » : ${l.variantes.map((v) => v.nom).join(', ')}`).join(' ; '),
  };
}

/** SliceCenter Roblox (pixels de l'image) d'un document 9-slice. */
const sliceCenter = (doc: DocImage) =>
  doc.slice ? `Rect.new(${doc.slice.g}, ${doc.slice.h}, ${doc.largeur - doc.slice.d}, ${doc.hauteur - doc.slice.b})` : null;

export async function executerRetouche(d: DemandeRetouche): Promise<ResultatRetouche> {
  try {
    let doc: DocImage;
    const cible = { id: null as string | null };
    if (d.doc) {
      doc = JSON.parse(d.doc) as DocImage;
      cible.id = [...doc.calques].reverse().find((c) => c.type === 'image')?.id ?? null;
    } else if (d.entree) {
      doc = await docDepuisImage(d.entree, d.nomEntree ?? 'Image');
      cible.id = doc.calques[0].id;
    } else {
      const L = Math.round(borneTaille(d.nouvelle?.largeur));
      const H = Math.round(borneTaille(d.nouvelle?.hauteur));
      doc = { version: 1, largeur: L, hauteur: H, calques: [] };
      if (d.nouvelle?.fond)
        doc.calques.push({ ...baseCalque('Fond', L / 2, H / 2), type: 'rect', l: L, h: H, rayon: 0, remplissage: d.nouvelle.fond, contour: null });
    }
    const notes: string[] = [];
    for (const [i, op] of d.operations.entries()) {
      try {
        doc = await appliquerOperation(doc, op, d.fichiers, cible, notes);
        // Groupes disposés et instances de composants remis en ordre après chaque opération (les suivantes voient le résultat).
        if (aEntretenir(doc.calques)) await entretenirCalques(doc.calques);
      } catch (e) {
        return { texte: `Opération ${i + 1} (${String(op?.op)}) : ${(e as Error).message}`, erreur: true };
      }
    }
    for (const c of doc.calques) c.id ||= nouvelId();
    if (d.ecran) return await versEcran(doc, d.projet, d.ecran);
    const rendu = await rendreDoc(doc);
    const png = await canvasEnPng(rendu);
    const apercu = reduire(rendu, 768, '#3a3a3a').toDataURL('image/jpeg', 0.85).split(',')[1];
    let binaire = '';
    for (let i = 0; i < png.length; i += 0x8000) binaire += String.fromCharCode(...png.subarray(i, i + 0x8000));
    const lignes: string[] = [];
    nomsComposants.clear();
    parcourir(doc.calques, (c) => c.composant && nomsComposants.set(c.composant.id, c.nom));
    await decrireCalques(doc.calques, 0, lignes);
    const sc = sliceCenter(doc);
    const etats = await plancheEtats(doc);
    return {
      texte:
        `Image faite : ${doc.largeur}×${doc.hauteur}, ${doc.calques.length} calque(s)${notes.length ? `, ${notes.join(', ')}` : ''}. Aperçu sur fond gris (les zones grises sont transparentes).` +
        `\nCalques (du dessus vers le dessous ; centre x, y · largeur×hauteur en pixels de la toile) :\n${lignes.join('\n') || '(aucun)'}` +
        (sc ? `\n9-slice : dans Roblox, ImageLabel / ImageButton avec ScaleType = Slice et SliceCenter = ${sc} (pixels de cette image).` : '') +
        (etats
          ? `\n2e image : les états des boutons côte à côte (une ligne par bouton, dans le décor ; les instances ont les états de leur composant) — ${etats.resume}. Vérifie que chaque état se distingue bien du normal et reste lisible.`
          : ''),
      apercuEtats: etats?.jpeg,
      png: btoa(binaire),
      doc: JSON.stringify(doc),
      largeur: doc.largeur,
      hauteur: doc.hauteur,
      apercu,
    };
  } catch (e) {
    return { texte: (e as Error).message, erreur: true };
  }
}

/** Outil image_vers_ecran : même conversion que le bouton « Écran Roblox » de l'onglet Images. */
async function versEcran(doc: DocImage, projet: string, nomBrut: string): Promise<ResultatRetouche> {
  const { docVersEcran, nomEcran } = await import('./exportRoblox');
  const nom = nomEcran(nomBrut);
  const r = await docVersEcran(
    doc,
    nom,
    (png, nc) => api.envoyerImageEcran(projet, png, nc),
    () => {},
  );
  const chemin = await api.ecrireEcranRoblox(projet, nom, JSON.stringify(r.modele, null, 2));
  return {
    texte:
      `Écran « ${nom} » écrit : ${chemin} (déclaré dans StarterGui ; ${r.natifs} objet(s) Roblox natifs, ${r.images} calque(s) envoyé(s) sur Roblox en image).` +
      (r.avertissements.length ? `\nÀ savoir : ${r.avertissements.join(' ; ')}` : '') +
      `\nVérifie-le maintenant avec voir_ecran (fichier « ${chemin} »). Les noms des objets Roblox sont ceux des calques : nomme bien les calques (Titre, BoutonAcheter…) pour que le code les retrouve.`,
  };
}

const borneTaille = (x: unknown) => Math.min(4096, Math.max(16, nombre(x, 512)));
