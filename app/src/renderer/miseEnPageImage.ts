// Éditeur d'images : disposition automatique des groupes (auto-layout de Figma) et composants (principal → instances).
// Tout se fait sur le document (calques en coordonnées de la toile) ; l'éditeur recharge les objets si quelque chose a bougé.
import { type CalqueDoc, type CalqueGroupe, type DispositionAuto, type InstanceComposant, construireObjet, nouvelId, policeReelle } from './moteurImage';

/** Déplace et met à l'échelle tous les calques : (x, y) → (x·kx + dx, y·ky + dy). */
export function transformerCalques(calques: CalqueDoc[], kx: number, ky: number, dx: number, dy: number): void {
  for (const c of calques) {
    c.x = c.x * kx + dx;
    c.y = c.y * ky + dy;
    c.sx *= kx;
    c.sy *= ky;
    if (c.type === 'groupe') transformerCalques(c.enfants, kx, ky, dx, dy);
  }
}

export interface BoiteCalque {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** Boîte du calque sur la toile (rotation, échelle et contour compris). */
export async function boiteCalque(c: CalqueDoc): Promise<BoiteCalque> {
  const o = await construireObjet(c);
  const b = o.getBoundingRect();
  return { left: b.left, top: b.top, width: b.width, height: b.height };
}

/** Parcourt tous les calques (groupes compris, pas les masques). */
export function parcourir(calques: CalqueDoc[], f: (c: CalqueDoc) => void): void {
  for (const c of calques) {
    f(c);
    if (c.type === 'groupe') parcourir(c.enfants, f);
  }
}

// ---------- Disposition automatique ----------

/** Le calque tout en bas d'un groupe disposé, s'il est un rectangle nommé « Fond… » : il entoure les autres (marge). */
export function fondDe(g: CalqueGroupe): CalqueDoc | null {
  const f = g.enfants[0];
  return g.enfants.length > 1 && f.type === 'rect' && /^(fond|background|bg)/i.test(f.nom.trim()) ? f : null;
}

export const DISPOSITION_DEFAUT: DispositionAuto = { sens: 'ligne', espace: 16, marge: 16, align: 'centre' };

export function dispositionValide(x: unknown): DispositionAuto | null {
  if (!x || typeof x !== 'object') return null;
  const d = x as Partial<DispositionAuto>;
  if (!['ligne', 'colonne', 'grille'].includes(d.sens as string)) return null;
  const n = (v: unknown, def: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : def);
  return {
    sens: d.sens as DispositionAuto['sens'],
    espace: n(d.espace, 16, 2000),
    marge: n(d.marge, 16, 2000),
    align: (['debut', 'centre', 'fin'] as const).find((a) => a === d.align) ?? 'centre',
    ...(d.sens === 'grille' && typeof d.colonnes === 'number' && d.colonnes >= 1 ? { colonnes: Math.round(Math.min(50, d.colonnes)) } : {}),
  };
}

/**
 * Range les éléments d'un groupe disposé, dans l'ordre des calques (le plus bas d'abord), à partir du coin haut gauche
 * actuel (celui du fond + la marge s'il y a un fond). Le fond est ensuite redimensionné autour. Rend vrai si quelque chose a bougé.
 */
export async function disposerGroupe(g: CalqueGroupe): Promise<boolean> {
  const d = g.disposition;
  if (!d) return false;
  const fond = fondDe(g);
  const items = g.enfants.filter((c) => c !== fond && c.visible);
  if (!items.length) return false;
  const bs = await Promise.all(items.map(boiteCalque));
  let x0: number;
  let y0: number;
  if (fond && fond.type === 'rect') {
    x0 = fond.x - (fond.l * Math.abs(fond.sx)) / 2 + d.marge;
    y0 = fond.y - (fond.h * Math.abs(fond.sy)) / 2 + d.marge;
  } else {
    x0 = Math.min(...bs.map((b) => b.left));
    y0 = Math.min(...bs.map((b) => b.top));
  }
  const place = (debut: number, place: number, taille: number) =>
    d.align === 'debut' ? debut + taille / 2 : d.align === 'fin' ? debut + place - taille / 2 : debut + place / 2;
  const cibles: { cx: number; cy: number }[] = [];
  let contenuL = 0;
  let contenuH = 0;
  if (d.sens === 'grille') {
    const cols = Math.max(1, Math.min(items.length, d.colonnes ?? Math.ceil(Math.sqrt(items.length))));
    const lignes = Math.ceil(items.length / cols);
    const cw = Math.max(...bs.map((b) => b.width));
    const ch = Math.max(...bs.map((b) => b.height));
    bs.forEach((b, i) => {
      const cx = x0 + (i % cols) * (cw + d.espace);
      const cy = y0 + Math.floor(i / cols) * (ch + d.espace);
      cibles.push({ cx: place(cx, cw, b.width), cy: place(cy, ch, b.height) });
    });
    contenuL = cols * cw + (cols - 1) * d.espace;
    contenuH = lignes * ch + (lignes - 1) * d.espace;
  } else if (d.sens === 'ligne') {
    const H = Math.max(...bs.map((b) => b.height));
    let x = x0;
    for (const b of bs) {
      cibles.push({ cx: x + b.width / 2, cy: place(y0, H, b.height) });
      x += b.width + d.espace;
    }
    contenuL = x - d.espace - x0;
    contenuH = H;
  } else {
    const L = Math.max(...bs.map((b) => b.width));
    let y = y0;
    for (const b of bs) {
      cibles.push({ cx: place(x0, L, b.width), cy: y + b.height / 2 });
      y += b.height + d.espace;
    }
    contenuL = L;
    contenuH = y - d.espace - y0;
  }
  let bouge = false;
  items.forEach((c, i) => {
    const b = bs[i];
    const dx = Math.round((cibles[i].cx - (b.left + b.width / 2)) * 100) / 100;
    const dy = Math.round((cibles[i].cy - (b.top + b.height / 2)) * 100) / 100;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      transformerCalques([c], 1, 1, dx, dy);
      bouge = true;
    }
  });
  if (fond && fond.type === 'rect') {
    const L = contenuL + 2 * d.marge;
    const H = contenuH + 2 * d.marge;
    const n = { l: L / Math.abs(fond.sx || 1), h: H / Math.abs(fond.sy || 1), x: x0 - d.marge + L / 2, y: y0 - d.marge + H / 2 };
    if (Math.abs(n.l - fond.l) > 0.05 || Math.abs(n.h - fond.h) > 0.05 || Math.abs(n.x - fond.x) > 0.05 || Math.abs(n.y - fond.y) > 0.05) {
      Object.assign(fond, n, { angle: 0 });
      bouge = true;
    }
  }
  return bouge;
}

/** Dispose tous les groupes disposés (les plus intérieurs d'abord). */
export async function disposerTout(calques: CalqueDoc[]): Promise<boolean> {
  let bouge = false;
  for (const c of calques) {
    if (c.type !== 'groupe') continue;
    if (await disposerTout(c.enfants)) bouge = true;
    if (c.disposition && (await disposerGroupe(c))) bouge = true;
  }
  return bouge;
}

// ---------- Composants ----------

function empreinte(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Forme du composant, sans sa position ni les ids : change seulement quand son contenu change. */
function signature(m: CalqueDoc, inst: InstanceComposant): string {
  const k = structuredClone(m);
  transformerCalques([k], 1, 1, -m.x, -m.y);
  const net = (c: CalqueDoc) => {
    (c as Partial<CalqueDoc>).id = undefined;
    c.composant = undefined;
    if (c.type === 'groupe') c.enfants.forEach(net);
  };
  net(k);
  Object.assign(k, { nom: '', visible: true, opacite: 1, instance: undefined });
  return empreinte(JSON.stringify(k) + JSON.stringify([inst.textes ?? {}, inst.images ?? {}]));
}

/** Nouveaux ids partout ; les composants contenus deviennent des instances (un seul principal par id). */
export function copieDetachee(c: CalqueDoc): CalqueDoc {
  const n = structuredClone(c);
  const refaire = (x: CalqueDoc) => {
    x.id = nouvelId();
    if (x.composant) {
      x.instance = { de: x.composant.id };
      x.composant = undefined;
    }
    if (x.masque) x.masque.id = nouvelId();
    if (x.type === 'groupe') x.enfants.forEach(refaire);
  };
  refaire(n);
  return n;
}

let mesureur: CanvasRenderingContext2D | null = null;
/** Largeur d'un texte d'une ligne dans une zone de texte Fabric (marge comprise). */
function largeurTexte(t: string, police: string, taille: number, gras: boolean, espacement: number): number {
  mesureur ??= document.createElement('canvas').getContext('2d')!;
  mesureur.font = `${gras ? 'bold ' : ''}${taille}px "${policeReelle(police)}"`;
  return mesureur.measureText(t).width * 1.04 + (t.length * espacement * taille) / 1000 + taille * 0.3;
}

/** Instance refaite depuis son composant : même place (centre), mêmes remplacements de textes / images. */
export async function refaireInstance(inst: CalqueDoc, m: CalqueDoc): Promise<CalqueDoc> {
  const info = inst.instance!;
  const n = copieDetachee(m);
  n.id = inst.id;
  n.nom = inst.nom;
  n.visible = inst.visible;
  n.opacite = inst.opacite;
  n.instance = { ...info, sig: signature(m, info) };
  transformerCalques([n], 1, 1, inst.x - m.x, inst.y - m.y);
  parcourir([n], (c) => {
    if (c.type === 'texte' && info.textes?.[c.nom] !== undefined) {
      const avant = c.texte;
      c.texte = info.textes[c.nom];
      // Étiquette d'une ligne : la zone de texte s'élargit pour que le nouveau texte ne passe pas à la ligne.
      if (!avant.includes('\n') && !c.texte.includes('\n')) c.largeur = Math.max(c.largeur, largeurTexte(c.texte, c.police, c.taille, c.gras, c.espacement));
    }
    if (c.type === 'image' && info.images?.[c.nom]) c.src = info.images[c.nom];
  });
  await disposerTout([n]);
  return n;
}

/** Recopie les instances dont le composant (ou les remplacements) a changé. Rend vrai si une instance a été refaite. */
export async function synchroniserComposants(calques: CalqueDoc[]): Promise<boolean> {
  const maitres = new Map<string, CalqueDoc>();
  parcourir(calques, (c) => c.composant && !maitres.has(c.composant.id) && maitres.set(c.composant.id, c));
  if (!maitres.size) return false;
  let change = false;
  const contient = (a: CalqueDoc, b: CalqueDoc) => {
    let oui = false;
    parcourir([a], (x) => (oui ||= x === b));
    return oui;
  };
  const refaire = async (liste: CalqueDoc[]) => {
    for (let i = 0; i < liste.length; i++) {
      const c = liste[i];
      const m = c.instance ? maitres.get(c.instance.de) : undefined;
      if (c.instance && m && !contient(m, c) && !contient(c, m) && c.instance.sig !== signature(m, c.instance)) {
        liste[i] = await refaireInstance(c, m);
        change = true;
      } else if (c.type === 'groupe') await refaire(c.enfants);
    }
  };
  // Composants imbriqués (une instance dans un composant) : quelques tours suffisent.
  let total = false;
  for (let tour = 0; tour < 3; tour++) {
    change = false;
    await refaire(calques);
    if (!change) break;
    total = true;
  }
  return total;
}

/** Remet le document en ordre après un changement : dispositions, puis instances, puis dispositions (listes d'instances). */
export async function entretenirCalques(calques: CalqueDoc[]): Promise<boolean> {
  const a = await disposerTout(calques);
  const b = await synchroniserComposants(calques);
  const c = b ? await disposerTout(calques) : false;
  return a || b || c;
}

/** Le document a-t-il besoin d'entretien (dispositions ou composants) ? */
export function aEntretenir(calques: CalqueDoc[]): boolean {
  let oui = false;
  parcourir(calques, (c) => (oui ||= !!c.composant || !!c.instance || (c.type === 'groupe' && !!c.disposition)));
  return oui;
}

/** Textes d'un composant (nom → texte), pour les remplacer dans une instance. */
export function textesDe(c: CalqueDoc): { nom: string; texte: string }[] {
  const l: { nom: string; texte: string }[] = [];
  parcourir([c], (x) => x.type === 'texte' && !l.some((y) => y.nom === x.nom) && l.push({ nom: x.nom, texte: x.texte }));
  return l;
}
/** Images d'un composant (noms), pour les remplacer dans une instance. */
export function imagesDe(c: CalqueDoc): string[] {
  const l: string[] = [];
  parcourir([c], (x) => x.type === 'image' && !l.includes(x.nom) && l.push(x.nom));
  return l;
}
