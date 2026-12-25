import type { ContexteConversation } from '../shared/api';

/**
 * Estimation du coût du prochain message selon ce qu'on choisit quand une conversation devient longue
 * ou que son cache est froid. Prix de l'API Anthropic (dollars par million de tokens, novembre 2026).
 * Ce sont des ordres de grandeur : la sortie de Claude (identique quel que soit le choix) n'est pas comptée.
 */
interface Prix {
  entree: number; // $ / million de tokens
  sortie: number;
  lecture: number; // lecture du cache = entree × lecture
}

const PRIX: [RegExp, Prix][] = [
  [/fable-5-2|mythos-5-2/, { entree: 8, sortie: 40, lecture: 0.025 }],
  [/fable-5-1|mythos-5-1/, { entree: 10, sortie: 50, lecture: 0.025 }],
  [/fable|mythos/, { entree: 10, sortie: 50, lecture: 0.1 }],
  [/opus-5-[56]/, { entree: 4, sortie: 20, lecture: 0.05 }],
  [/opus/, { entree: 5, sortie: 25, lecture: 0.1 }],
  [/sonnet-5-[56]/, { entree: 2, sortie: 10, lecture: 0.05 }],
  [/sonnet-5/, { entree: 2, sortie: 10, lecture: 0.1 }],
  [/sonnet/, { entree: 3, sortie: 15, lecture: 0.1 }],
  [/haiku-5-5/, { entree: 0.1, sortie: 0.5, lecture: 0.1 }],
  [/haiku/, { entree: 1, sortie: 5, lecture: 0.1 }],
];
const PRIX_DEFAUT = PRIX[3][1]; // Opus 5.6 / 5.5 (modèle par défaut de Claude Code)

export function prixDe(modele: string): Prix {
  const m = modele.toLowerCase();
  return PRIX.find(([r]) => r.test(m))?.[1] ?? PRIX_DEFAUT;
}

/** Taille d'une fiche de passation (tokens). */
const FICHE = 3000;
const M = 1_000_000;

/** Haiku 5.5 (fiche écrite à froid) : 0,10 $ jusqu'à 100 000 tokens d'entrée, 0,50 $ au-delà. */
function coutHaiku(entree: number): number {
  const p = entree > 100_000 ? 0.5 : 0.1;
  return (entree * p + FICHE * (p * 5)) / M;
}

export interface Estimation {
  /** Continuer ici : prochain message, puis chaque message suivant (cache chaud). */
  ici: number;
  iciSuite: number;
  /** Écrire la fiche (par l'agent si le cache est chaud, par Haiku sinon). */
  fiche: number;
  ficheParHaiku: boolean;
  /** Nouvelle conversation avec la fiche : prochain message (fiche comprise), puis chaque message suivant. */
  neuf: number;
  neufSuite: number;
  /** Vider : prochain message dans une conversation vide. */
  vider: number;
  /** Les mêmes choix comptés en tokens lus par Claude (au lieu de dollars). */
  tokens: { ici: number; iciSuite: number; neuf: number; neufSuite: number; vider: number };
}

/**
 * `froid` : le cache a expiré, tout ce qui est relu est réécrit au prix de l'écriture.
 * Un « message » = un tour de l'agent, qui fait en moyenne `requetes` requêtes (chaque appel d'outil relit tout).
 */
export function estimer(c: ContexteConversation, froid: boolean): Estimation {
  const p = prixDe(c.modele);
  const entree = p.entree / M;
  const lecture = entree * p.lecture;
  const ecriture = entree * (c.ttl1h ? 2 : 1.25);
  const r = Math.max(1, c.requetes || 1);
  const T = c.tokens;
  const neufT = c.base + FICHE;
  const tour = (taille: number, cacheFroid: boolean) => (cacheFroid ? taille * ecriture + (r - 1) * taille * lecture : r * taille * lecture);
  // À froid, Haiku lit le texte du fil (sans les longs résultats d'outils) : à peu près les deux tiers.
  const lueParHaiku = Math.max(0, T - c.base) * 0.66;
  const fiche = froid ? coutHaiku(lueParHaiku) : T * lecture + FICHE * (p.sortie / M);
  // En tokens : ce que Claude lit pour le prochain message (chaque requête du tour relit tout).
  const ficheTokens = (froid ? lueParHaiku : T) + FICHE;
  return {
    tokens: {
      ici: r * T,
      iciSuite: r * T,
      neuf: ficheTokens + r * neufT,
      neufSuite: r * neufT,
      vider: r * c.base,
    },
    ici: tour(T, froid),
    iciSuite: tour(T, false),
    fiche,
    ficheParHaiku: froid,
    neuf: fiche + tour(neufT, true),
    neufSuite: tour(neufT, false),
    vider: tour(c.base, true),
  };
}

/** « ≈ 0,12 $ », « < 0,01 $ ». */
export function formatCout(x: number, langue: 'fr' | 'en' = 'fr'): string {
  if (x < 0.01) return langue === 'en' ? '< $0.01' : '< 0,01 $';
  const v = x < 1 ? x.toFixed(2) : x < 10 ? x.toFixed(2) : x.toFixed(0);
  return langue === 'en' ? `≈ $${v}` : `≈ ${v.replace('.', ',')} $`;
}

/** « 230 000 », « 1,2 M ». */
export function formatTokens(n: number, langue: 'fr' | 'en' = 'fr'): string {
  if (n >= 1_000_000) {
    const v = (n / 1_000_000).toFixed(1);
    return langue === 'en' ? `${v}M` : `${v.replace('.', ',')} M`;
  }
  const k = Math.round(n / 1000) * 1000;
  return k.toLocaleString(langue === 'en' ? 'en-US' : 'fr-FR');
}

/** Version courte pour les pilules : « 322 k », « 1,6 M ». */
export function formatTokensCourt(n: number, langue: 'fr' | 'en' = 'fr'): string {
  if (n >= 1_000_000) return formatTokens(n, langue);
  return `${Math.max(1, Math.round(n / 1000))} k`;
}

/** Durée du cache du prompt (écrit par Claude Code avec un cache d'une heure, ou de 5 min). */
export const dureeCache = (c?: ContexteConversation) => (c && !c.ttl1h ? 5 : 60) * 60 * 1000;

/** Le bandeau apparaît à partir de 60 % de la fenêtre ou 200 000 tokens (le premier atteint)… */
export function seuilLong(c: ContexteConversation): number {
  let s = Math.min(c.max * 0.6, 200_000);
  // … et avant que Claude ne résume tout seul (résumé automatique, de qualité inégale).
  if (c.seuilAuto) s = Math.min(s, c.seuilAuto * 0.8);
  return s;
}

/** Cache froid : bandeau seulement si relire coûte quelque chose (pas pour une petite conversation). */
export const SEUIL_FROID = 40_000;
