// Boutons dessinés dans l'éditeur d'images : états visuels (survol, appuyé, désactivé, sélectionné), comme les variantes
// de Figma. Un groupe « Bouton… » peut contenir des calques « État Survol », « État Appuyé »… : cachés d'habitude, montrés
// À LA PLACE du reste du bouton quand il est dans cet état (éditeur : en choisissant le calque ; jeu : module BoutonsLupo).
import { copieDetachee, parcourir, transformerCalques } from './miseEnPageImage';
import { type CalqueDoc, type CalqueGroupe, type Remplissage, canvasDe, ctx2d, nouvelId } from './moteurImage';

export type EtatBouton = 'survol' | 'appuye' | 'desactive' | 'selectionne';
export const ETATS_BOUTON: { id: EtatBouton; nom: string; aide: string }[] = [
  { id: 'survol', nom: 'Survol', aide: 'Quand la souris passe dessus' },
  { id: 'appuye', nom: 'Appuyé', aide: 'Pendant le clic ou l’appui du doigt' },
  { id: 'desactive', nom: 'Désactivé', aide: 'Quand le jeu le désactive (pas assez d’argent…)' },
  { id: 'selectionne', nom: 'Sélectionné', aide: 'Quand le jeu le marque comme choisi (onglet ouvert…)' },
];

export { ATTR_ETAT, ATTR_ETAT_VISUEL } from './interactionsEcran';

/** Calque nommé « Bouton… » / « Button… » / « Btn… » → objet cliquable dans Roblox. */
export const estBouton = (nom: string) => /^(bouton|button|btn)/i.test(nom.trim());

const MOTS: [EtatBouton, RegExp][] = [
  ['desactive', /^(d[ée]sactiv|disabled|inactif|inactive)/i],
  ['selectionne', /^(s[ée]lection|selected)/i],
  ['appuye', /^(appuy|press|enfonc)/i],
  ['survol', /^(survol|hover)/i],
];

/** « État Survol », « Etat - appuyé », « State Hover »… → l'état ; null si le nom n'en est pas un. */
export function etatDuNom(nom: string): EtatBouton | null {
  const m = /^\s*([ée]tat|state)\s*[:\-_ ]?\s*(.*)$/i.exec(nom);
  if (!m) return null;
  const reste = m[2].trim();
  return MOTS.find(([, r]) => r.test(reste))?.[0] ?? null;
}

export const nomEtat = (e: EtatBouton) => `État ${ETATS_BOUTON.find((x) => x.id === e)!.nom}`;

/** Calques d'état d'un groupe bouton (les enfants directs dont le nom est un état). */
export function calquesEtat(g: CalqueGroupe): { etat: EtatBouton; c: CalqueDoc }[] {
  if (!estBouton(g.nom)) return [];
  const l: { etat: EtatBouton; c: CalqueDoc }[] = [];
  for (const c of g.enfants) {
    const e = etatDuNom(c.nom);
    if (e && !l.some((x) => x.etat === e)) l.push({ etat: e, c });
  }
  return l;
}

// ---------- Couleurs ----------

let ctx: CanvasRenderingContext2D | null = null;
function rvba(css: string): [number, number, number, number] {
  ctx ??= ctx2d(canvasDe(1, 1));
  ctx.fillStyle = '#000000';
  ctx.fillStyle = css;
  const v = String(ctx.fillStyle);
  if (v.startsWith('#')) return [Number.parseInt(v.slice(1, 3), 16), Number.parseInt(v.slice(3, 5), 16), Number.parseInt(v.slice(5, 7), 16), 1];
  const m = v.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return [m[0], m[1], m[2], m[3] ?? 1];
}
const hex = (x: number) =>
  Math.round(Math.min(255, Math.max(0, x)))
    .toString(16)
    .padStart(2, '0');

type Teinte = (r: number, g: number, b: number) => [number, number, number];
function teinter(css: string, f: Teinte): string {
  const [r, g, b, a] = rvba(css);
  const [x, y, z] = f(r, g, b);
  return a >= 1 ? `#${hex(x)}${hex(y)}${hex(z)}` : `rgba(${Math.round(x)},${Math.round(y)},${Math.round(z)},${Math.round(a * 1000) / 1000})`;
}
function teinterRemplissage(r: Remplissage, f: Teinte): Remplissage {
  if (typeof r === 'string') return teinter(r, f);
  return { ...r, arrets: r.arrets.map((s) => ({ ...s, couleur: teinter(s.couleur, f) })) };
}
const eclaircir =
  (k: number): Teinte =>
  (r, g, b) => [r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k];
const assombrir =
  (k: number): Teinte =>
  (r, g, b) => [r * (1 - k), g * (1 - k), b * (1 - k)];
const griser: Teinte = (r, g, b) => {
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  const gris = l * 0.75 + 128 * 0.25; // un peu ramené vers le gris moyen : l'air « éteint »
  return [gris * 0.85 + r * 0.15, gris * 0.85 + g * 0.15, gris * 0.85 + b * 0.15];
};

/** Change les couleurs des formes (et des textes si `textes`) ; images : luminosité / saturation. */
function recolorer(calques: CalqueDoc[], f: Teinte, textes: boolean, image: { lum?: number; sat?: number }): void {
  parcourir(calques, (c) => {
    if (c.type === 'rect' || c.type === 'ellipse' || c.type === 'polygone' || (textes && c.type === 'texte')) {
      c.remplissage = teinterRemplissage(c.remplissage, f);
      if (textes && c.contour) c.contour = { ...c.contour, couleur: teinter(c.contour.couleur, f) };
    }
    if (c.type === 'image') c.reglages = { ...c.reglages, lum: c.reglages.lum + (image.lum ?? 0), sat: image.sat ?? c.reglages.sat };
  });
}

/** Centre des calques (boîte des centres, suffisante pour mettre à l'échelle autour du bouton). */
function centre(calques: CalqueDoc[]): { x: number; y: number } {
  const xs = calques.map((c) => c.x);
  const ys = calques.map((c) => c.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Nouveau calque d'état : copie de l'aspect normal du bouton (ses calques visibles qui ne sont pas des états), avec
 * un premier réglage selon l'état (plus clair au survol, plus sombre et un peu plus petit appuyé, gris désactivé,
 * liseré doré sélectionné). Caché : l'éditeur le montre quand on le choisit.
 */
export function nouveauCalqueEtat(g: CalqueGroupe, etat: EtatBouton): CalqueGroupe {
  const normaux = g.enfants.filter((c) => c.visible && !etatDuNom(c.nom));
  const enfants = normaux.map(copieDetachee);
  const k = enfants.length ? centre(enfants) : { x: g.x, y: g.y };
  let opacite = 1;
  switch (etat) {
    case 'survol':
      recolorer(enfants, eclaircir(0.15), false, { lum: 12 });
      break;
    case 'appuye':
      recolorer(enfants, assombrir(0.15), false, { lum: -12 });
      transformerCalques(enfants, 0.95, 0.95, k.x * 0.05, k.y * 0.05);
      break;
    case 'desactive':
      recolorer(enfants, griser, true, { sat: -100 });
      opacite = 0.7;
      break;
    case 'selectionne': {
      // Liseré doré sur la forme du fond (la plus basse) ; sans forme : un peu plus clair.
      const tous: CalqueDoc[] = [];
      parcourir(enfants, (c) => tous.push(c));
      const fond = tous.find((c) => c.type === 'rect' || c.type === 'ellipse' || c.type === 'polygone');
      if (fond) fond.contour = { taille: Math.max(4, fond.contour?.taille ?? 0), couleur: '#ffd34d' };
      else recolorer(enfants, eclaircir(0.1), false, { lum: 8 });
      break;
    }
  }
  return {
    id: nouvelId(),
    nom: nomEtat(etat),
    type: 'groupe',
    enfants,
    visible: false,
    verrou: false,
    opacite,
    x: k.x,
    y: k.y,
    angle: 0,
    sx: 1,
    sy: 1,
    flipX: false,
    flipY: false,
    ombre: null,
    masque: null,
  };
}
