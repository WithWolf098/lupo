// Pubs sponsorisées et miniatures du jeu publié (API Analytics + Ads de Roblox). Partagé main / renderer.

export interface PubStat {
  /** AdId (UUID) de l'API Analytics. */
  id: string;
  impressions: number;
  clics: number;
  /** Dépense en dollars (si Roblox la donne par pub). */
  depense?: number;
  /** Lus dans l'API Ads (permission `ad.campaign:read`) : image, statut, campagne. */
  imageId?: string;
  image?: string;
  statut?: string;
  campagne?: string;
}

export interface CampagneStat {
  id: string;
  nom?: string;
  statut?: string;
  depense: number;
}

export interface MiniatureStat {
  /** Id de l'image (asset) sur Roblox. */
  id: string;
  image?: string;
  impressions: number;
  parties: number;
  /** Parties qualifiées / impressions (0 à 1), donné par Roblox. */
  taux?: number;
}

export interface PubsJeu {
  universeId: string;
  date: string;
  /** Jours relevés pour les pubs (28) et les miniatures (30). */
  joursPubs: number;
  joursMiniatures: number;
  pubs: PubStat[];
  campagnes: CampagneStat[];
  miniatures: MiniatureStat[];
  /** Miniature mise en avant par Roblox (« ThumbnailWinningSegments »), si connue. */
  gagnante?: string;
  /** L'API Ads a refusé la clé : pas d'image ni de statut pour les pubs. */
  sansDetailsPubs?: boolean;
}

export interface EtatPubs {
  pubs: PubsJeu | null;
  manque?: 'jeu' | 'cle' | 'permission';
  erreur?: string;
  enCours?: boolean;
}

/** Miniature de la page d'accueil de Roblox (rotation automatique, 5 au plus). */
export interface MiniatureAccueil {
  /** `homepageThumbnailId` (UUID) chez Roblox. */
  id: string;
  /** Id de l'image (le même que `MiniatureStat.id`). */
  assetId: string;
  image?: string;
  dansRotation: boolean;
  moderation: 'ok' | 'verification' | 'refusee';
}

/** Miniatures du jeu : page d'accueil (rotation) et page du jeu (liste ordonnée). */
export interface MiniaturesJeu {
  accueil: MiniatureAccueil[];
  /** Images de la page du jeu, dans l'ordre affiché (ids d'images). */
  page: { assetId: string; image?: string }[];
  /** Refus de Roblox pour l'une des deux listes (texte pour l'utilisateur). */
  erreurAccueil?: string;
  erreurPage?: string;
}

/** Miniatures au plus dans la rotation de la page d'accueil. */
export const ROTATION_MAX = 5;

/** Taux de clic d'une pub (0 à 1), null sans impressions. */
export const tauxClic = (p: { impressions: number; clics: number }) => (p.impressions > 0 ? p.clics / p.impressions : null);

/** Impressions minimum pour comparer deux pubs (sous ce seuil le taux de clic saute trop). */
export const IMPRESSIONS_MIN = 1000;

/** Meilleure et moins bonne pub (taux de clic), parmi celles qui ont assez d'impressions. */
export function extremesPubs(pubs: PubStat[]): { meilleure?: string; pire?: string } {
  const ok = pubs.filter((p) => p.impressions >= IMPRESSIONS_MIN);
  if (ok.length < 2) return {};
  const tri = [...ok].sort((a, b) => (tauxClic(b) ?? 0) - (tauxClic(a) ?? 0));
  return { meilleure: tri[0].id, pire: tri[tri.length - 1].id };
}
