// Moteur d'animation (shared/moteurAnim.ts) avec les maths de JavaScript : aperçu, outils des agents.
// + les MOTIFS : animations toutes faites que l'outil animer_ui transforme en clips LupoClips.
import { creerMoteur, type LibMaths } from './moteurAnim';

const LIB_JS: LibMaths = {
  sin: Math.sin,
  cos: Math.cos,
  sqrt: Math.sqrt,
  exp: Math.exp,
  pow: Math.pow,
  floor: Math.floor,
  abs: Math.abs,
  pi: Math.PI,
  estNombre: (v): v is number => typeof v === 'number',
  estTexte: (v): v is string => typeof v === 'string',
  estBooleen: (v): v is boolean => typeof v === 'boolean',
  estTableau: (v): v is unknown[] => Array.isArray(v),
  estObjet: (v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v),
  taille: (t) => t.length,
  enTexte: (n) => String(n),
};
export const MOTEUR_JS = creerMoteur(LIB_JS);

export const ATTR_CLIPS = 'LupoClips';

/** Couleurs d'arc-en-ciel d'un UIGradient (1re = dernière : la rotation boucle sans saut). */
export const ARC_EN_CIEL = [
  { time: 0, color: [1, 0.2, 0.2] },
  { time: 0.2, color: [1, 0.85, 0.2] },
  { time: 0.4, color: [0.3, 1, 0.3] },
  { time: 0.6, color: [0.2, 0.8, 1] },
  { time: 0.8, color: [0.7, 0.3, 1] },
  { time: 1, color: [1, 0.2, 0.2] },
];

export interface ParamsMotif {
  motif: string;
  /** Objet animé, relatif à l'objet qui porte le clip (défaut « . »). */
  cible?: string;
  quand?: string;
  duree?: number;
  delai?: number;
  pause?: number;
  /** 1 = normal ; plus grand = plus ample. */
  force?: number;
  /** glisse : d'où arrive l'objet. */
  depuis?: 'bas' | 'haut' | 'gauche' | 'droite';
  /** compteur : nombres de départ / d'arrivée, format, textes autour. */
  de?: number;
  a?: number;
  format?: string;
  prefixe?: string;
  suffixe?: string;
  /** machine : nombre de lettres (sinon compté sur le texte de l'objet). */
  lettres?: number;
  /** cascade : décalage (s) entre les objets d'une cible « Dossier/* », ou entre les lettres. */
  decalage?: number;
  /** Texte animé lettre par lettre (vague, lettres, arcenciel_lettres le sont toujours). */
  parLettre?: boolean;
}

export interface DefMotif {
  nom: string;
  aide: string;
  /** Déclencheur par défaut. */
  quand: string;
  /** Ce qu'il faut dans l'écran (créé par animer_ui s'il manque). */
  besoin?: 'degrade_arc' | 'brillance';
}

export const MOTIFS: DefMotif[] = [
  { nom: 'pop', aide: 'apparaît en grandissant avec un petit dépassement (fenêtre, récompense)', quand: 'ouverture' },
  { nom: 'glisse', aide: 'entre en glissant depuis un côté (depuis = bas / haut / gauche / droite)', quand: 'ouverture' },
  { nom: 'fondu', aide: 'apparaît en fondu (fond, image et texte)', quand: 'ouverture' },
  { nom: 'bond', aide: 'petits bonds en boucle (icône « x2 », bouton à remarquer)', quand: 'boucle' },
  { nom: 'flotte', aide: 'monte et descend doucement en boucle', quand: 'boucle' },
  { nom: 'pulse', aide: 'grossit et rapetisse en boucle (bouton important)', quand: 'boucle' },
  { nom: 'coeur', aide: 'double battement puis pause, en boucle', quand: 'boucle' },
  { nom: 'tourne', aide: 'tourne sur lui-même en boucle', quand: 'boucle' },
  { nom: 'balance', aide: 'penche à gauche et à droite en boucle', quand: 'boucle' },
  { nom: 'tremble', aide: 'tremble (refus, erreur, attention) ; en boucle avec une pause', quand: 'clic' },
  { nom: 'arcenciel', aide: 'couleurs arc-en-ciel qui défilent (UIGradient ; calque « Reflet » sur une image colorée)', quand: 'boucle', besoin: 'degrade_arc' },
  { nom: 'brillance', aide: 'reflet blanc qui traverse l’objet de temps en temps (enfant « Brillance »)', quand: 'boucle', besoin: 'brillance' },
  { nom: 'survol', aide: 'grossit au survol de la souris, avec un ressort', quand: 'survol' },
  { nom: 'clic', aide: 's’enfonce puis revient au clic', quand: 'clic' },
  { nom: 'vague', aide: 'les lettres du texte montent et descendent l’une après l’autre (titre, « LEVEL UP! »)', quand: 'boucle' },
  { nom: 'lettres', aide: 'les lettres apparaissent une par une en grandissant', quand: 'ouverture' },
  { nom: 'arcenciel_lettres', aide: 'chaque lettre change de couleur, en arc-en-ciel qui défile', quand: 'boucle' },
  { nom: 'machine', aide: 'texte écrit lettre par lettre (machine à écrire)', quand: 'ouverture' },
  { nom: 'compteur', aide: 'nombre qui monte (de → a, format entier / milliers / court, prefixe / suffixe)', quand: 'ouverture' },
];

type Cle = [number, unknown, unknown?];
const piste = (prop: string, cles: Cle[], extra: Record<string, unknown> = {}) => ({ prop, cles, ...extra });

/**
 * Clip d'un motif. `objet` = classe et texte de la cible (pour le fondu et la machine à écrire).
 * Renvoie le clip (format LupoClips) ou un message d'erreur.
 */
export function clipDuMotif(p: ParamsMotif, objet: { classe: string; texte?: string; enfantReflet?: boolean }): Record<string, unknown> | string {
  const def = MOTIFS.find((m) => m.nom === p.motif);
  if (!def) return `motif « ${p.motif} » inconnu (${MOTIFS.map((m) => m.nom).join(', ')}).`;
  const f = p.force && p.force > 0 ? p.force : 1;
  const d = (defaut: number) => (p.duree && p.duree > 0 ? p.duree : defaut);
  const lettre = p.parLettre || ['vague', 'lettres', 'arcenciel_lettres'].includes(p.motif);
  const decalage = p.decalage ?? (lettre ? 0.06 : undefined);
  const c = (x: Record<string, unknown>) => ({ ...(p.cible ? { cible: p.cible } : {}), ...(decalage ? { decalage } : {}), ...(lettre ? { parLettre: true } : {}), ...x });
  let pistes: Record<string, unknown>[];
  let extra: Record<string, unknown> = {};
  switch (p.motif) {
    case 'pop':
      pistes = [c(piste('UIScale.Scale', [[0, 0], [d(0.4), 1, 'Back.Out']]))];
      break;
    case 'glisse': {
      const dist = Math.round(120 * f);
      const depart = { bas: [0, 0, 0, dist], haut: [0, 0, 0, -dist], gauche: [0, -dist, 0, 0], droite: [0, dist, 0, 0] }[p.depuis ?? 'bas'];
      pistes = [c(piste('Position', [[0, depart], [d(0.45), [0, 0, 0, 0], 'Back.Out']], { ajout: true }))];
      break;
    }
    case 'fondu': {
      const props = ['BackgroundTransparency'];
      if (/Image/.test(objet.classe)) props.push('ImageTransparency');
      if (/Text/.test(objet.classe)) props.push('TextTransparency');
      pistes = props.map((x) => c(piste(x, [[0, 1], [d(0.35), 0, 'Quad.Out']])));
      break;
    }
    case 'bond':
      pistes = [c(piste('Position', [[0, [0, 0, 0, 0]], [d(0.35), [0, 0, 0, -Math.round(10 * f)], 'Sine.Out']], { ajout: true }))];
      extra = { allerRetour: true };
      break;
    case 'flotte':
      pistes = [c(piste('Position', [[0, [0, 0, 0, 0]], [d(1.2), [0, 0, 0, -Math.round(6 * f)], 'Sine.InOut']], { ajout: true }))];
      extra = { allerRetour: true };
      break;
    case 'pulse':
      pistes = [c(piste('UIScale.Scale', [[0, 1], [d(0.6), 1 + 0.08 * f, 'Sine.InOut']]))];
      extra = { allerRetour: true };
      break;
    case 'coeur': {
      const t = d(0.6);
      pistes = [
        c(
          piste('UIScale.Scale', [
            [0, 1],
            [t * 0.25, 1 + 0.12 * f, 'Quad.Out'],
            [t * 0.5, 1, 'Quad.In'],
            [t * 0.75, 1 + 0.08 * f, 'Quad.Out'],
            [t, 1, 'Quad.In'],
          ]),
        ),
      ];
      extra = { pause: p.pause ?? 0.8 };
      break;
    }
    case 'tourne':
      pistes = [c(piste('Rotation', [[0, 0], [d(3), 360, 'Linear']]))];
      break;
    case 'balance':
      pistes = [c(piste('Rotation', [[0, -6 * f], [d(0.5), 6 * f, 'Sine.InOut']]))];
      extra = { allerRetour: true };
      break;
    case 'tremble': {
      const t = d(0.4);
      const a = Math.round(6 * f);
      pistes = [
        c(
          piste(
            'Position',
            [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k): Cle => [(t * k) / 8, [0, k === 0 || k === 8 ? 0 : (k % 2 ? a : -a) * (1 - k / 9), 0, 0], 'Sine.InOut']),
            { ajout: true },
          ),
        ),
      ];
      if ((p.quand ?? def.quand) === 'boucle') extra = { pause: p.pause ?? 2 };
      break;
    }
    case 'arcenciel': {
      const cible = objet.enfantReflet ? `${p.cible && p.cible !== '.' ? `${p.cible}/` : ''}Reflet` : p.cible;
      pistes = [{ ...(cible ? { cible } : {}), ...piste('UIGradient.Rotation', [[0, 0], [d(2) / f, 360, 'Linear']]) }];
      break;
    }
    case 'brillance':
      pistes = [{ cible: `${p.cible && p.cible !== '.' ? `${p.cible}/` : ''}Brillance`, ...piste('UIGradient.Offset', [[0, [-1, 0]], [d(0.7), [1, 0], 'Quad.InOut']]) }];
      extra = { pause: p.pause ?? 1.8 };
      break;
    case 'survol':
      // Ressort posé à la fin du segment (sinon petit saut quand le segment se termine).
      pistes = [c(piste('UIScale.Scale', [[0, 1], [d(0.35), 1 + 0.08 * f, ['Ressort', 4, 0.5]]]))];
      break;
    case 'clic':
      pistes = [c(piste('UIScale.Scale', [[0, 1], [d(0.24) / 2, 1 - 0.08 * f, 'Quad.Out'], [d(0.24), 1, 'Back.Out']]))];
      break;
    case 'vague':
      pistes = [c(piste('Position', [[0, [0, 0, 0, 0]], [d(0.3), [0, 0, 0, -Math.round(8 * f)], 'Sine.Out']], { ajout: true }))];
      extra = { allerRetour: true };
      break;
    case 'lettres':
      pistes = [c(piste('UIScale.Scale', [[0, 0], [d(0.3), 1, 'Back.Out']]))];
      break;
    case 'arcenciel_lettres': {
      const t = d(1.5);
      pistes = [c(piste('TextColor3', ARC_EN_CIEL.map((k, i): Cle => (i ? [k.time * t, k.color, 'Linear'] : [k.time * t, k.color]))))];
      break;
    }
    case 'machine': {
      const n = p.lettres ?? (objet.texte ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(objet.texte)].length : 0);
      if (!n) return 'machine : l’objet n’a pas de texte (donne « lettres »).';
      pistes = [c(piste('MaxVisibleGraphemes', [[0, 0], [d(Math.min(3, n * 0.05)), n, 'Linear']]))];
      break;
    }
    case 'compteur':
      if (p.a === undefined) return 'compteur : donne « a » (le nombre d’arrivée).';
      pistes = [
        c(
          piste('Compteur', [[0, p.de ?? 0], [d(1.2), p.a, 'Quad.Out']], {
            format: p.format ?? 'milliers',
            ...(p.prefixe ? { prefixe: p.prefixe } : {}),
            ...(p.suffixe ? { suffixe: p.suffixe } : {}),
          }),
        ),
      ];
      break;
    default:
      return `motif « ${p.motif} » inconnu.`;
  }
  return {
    nom: p.motif,
    quand: p.quand ?? def.quand,
    ...(p.delai ? { delai: p.delai } : {}),
    ...(p.pause !== undefined && !('pause' in extra) ? { pause: p.pause } : {}),
    ...extra,
    pistes,
  };
}

export type GenreProp = 'nombre' | 'udim2' | 'udim' | 'vec2' | 'couleur' | 'autre';
/** Genre d'une propriété animée (« UIScale.Scale » → Scale), pour vérifier le nombre de composantes et convertir. */
export function genreProp(champ: string): GenreProp {
  if (champ === 'Position' || champ === 'Size') return 'udim2';
  if (champ === 'CornerRadius' || /^Padding/.test(champ)) return 'udim';
  if (['AnchorPoint', 'Offset', 'ImageRectOffset', 'ImageRectSize', 'CanvasPosition'].includes(champ)) return 'vec2';
  if (/Color3$/.test(champ) || champ === 'Color') return 'couleur';
  if (['Visible', 'Enabled', 'Text', 'Image', 'Compteur'].includes(champ)) return 'autre';
  return 'nombre';
}
export const COMPOSANTES: Record<GenreProp, number> = { nombre: 1, udim2: 4, udim: 2, vec2: 2, couleur: 3, autre: 0 };
