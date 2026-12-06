// Onglet Statistiques → Annonces : « Quoi de neuf » (fenêtre dans le jeu + description du jeu) et calendrier léger.
// Types partagés + calculs purs (dates de saison, description), sans Node ni React.

/** Un « Quoi de neuf » écrit pour les joueurs. */
export interface NoteVersion {
  id: string;
  /** Dernière modification (ISO). */
  date: string;
  titre: string;
  lignes: string[];
  /** Numéro écrit dans `nouveautes.json` (fenêtre « Nouveautés » du jeu). */
  enJeu?: number;
  /** Ajoutée à la description du jeu (ISO). */
  description?: string;
}

/** Date prévue par l'utilisateur dans le calendrier (mise à jour, événement…). */
export interface DatePrevue {
  id: string;
  /** AAAA-MM-JJ (jour local). */
  jour: string;
  titre: string;
  /** Notification la veille et le jour même. */
  rappel: boolean;
  /** Rappels déjà envoyés. */
  rappels?: ('veille' | 'jour')[];
}

/** `.logiciel/annonces.json` */
export interface FichierAnnonces {
  notes: NoteVersion[];
  prevues: DatePrevue[];
  /** Dernier bloc « Quoi de neuf » mis en haut de la description (remplacé au suivant). */
  blocDescription?: string;
}

export interface EtatAnnonces {
  notes: NoteVersion[];
  prevues: DatePrevue[];
  blocDescription?: string;
  /** Versions marquées « publiée » (jour local AAAA-MM-JJ). */
  publications: { jour: string; titre: string }[];
  /** Demandes faites aux agents depuis la dernière publication (aide pour écrire le « Quoi de neuf »). */
  changements: { date: string; titre: string }[];
  dernierePublication?: string;
  jeu: { nom?: string; universeId: string } | null;
  cle: boolean;
  /** Fenêtre « Nouveautés » du jeu : `possible` = projet TypeScript, `pose` = code présent. */
  enJeu: { possible: boolean; pose: boolean; version: number; titre?: string; lignes: string[] };
  /** Brouillon écrit par un agent (`.logiciel/nouveautes-brouillon.json`). */
  brouillonAgent?: { titre: string; lignes: string[]; date: string };
}

export interface DescriptionJeu {
  description: string;
  placeId: string;
}

/** Rappel envoyé à l'interface (qui le traduit et affiche la notification). */
export interface RappelAnnonce {
  projet: string;
  nom: string;
  titre: string;
  quand: 'veille' | 'jour';
}

export const MAX_DESCRIPTION = 1000;
export const MAX_LIGNES = 6;
export const MAX_LIGNE = 120;
export const MAX_TITRE = 60;

/** Bloc mis en haut de la description du jeu. */
export function blocDescription(titre: string, lignes: string[]): string {
  const l = lignes.map((x) => x.trim()).filter(Boolean);
  return [`🆕 ${titre.trim()}`, ...l.map((x) => `• ${x}`)].join('\n');
}

/** Nouvelle description : le bloc en haut, l'ancien bloc de Lupo retiré s'il est encore là. */
export function composerDescription(actuelle: string, ancienBloc: string | undefined, bloc: string): string {
  let reste = actuelle.replace(/\r\n/g, '\n').trim();
  if (ancienBloc && reste.startsWith(ancienBloc.trim())) reste = reste.slice(ancienBloc.trim().length).trim();
  return reste ? `${bloc}\n\n${reste}` : bloc;
}

// ---- Dates ----

const deux = (n: number) => String(n).padStart(2, '0');
export const jourDe = (d: Date) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
export const dateDe = (jour: string) => {
  const [a, m, j] = jour.split('-').map(Number);
  return new Date(a, m - 1, j);
};
export const ajouterJours = (jour: string, n: number) => {
  const d = dateDe(jour);
  d.setDate(d.getDate() + n);
  return jourDe(d);
};
export const ecartJours = (de: string, a: string) => Math.round((dateDe(a).getTime() - dateDe(de).getTime()) / 86_400_000);
export const jourValide = (j: unknown): j is string => typeof j === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j) && jourDe(dateDe(j)) === j;

/** Dimanche de Pâques (calendrier grégorien). */
function paques(a: number): Date {
  const b = a % 19;
  const c = Math.floor(a / 100);
  const d = a % 100;
  const e = Math.floor(c / 4);
  const f = c % 4;
  const g = Math.floor((c + 8) / 25);
  const h = Math.floor((c - g + 1) / 3);
  const i = (19 * b + c - e - h + 15) % 30;
  const k = Math.floor(d / 4);
  const l = d % 4;
  const m = (32 + 2 * f + 2 * k - i - l) % 7;
  const n = Math.floor((b + 11 * m + 22 * i) / 451);
  const mois = Math.floor((i + m - 7 * n + 114) / 31);
  const jour = ((i + m - 7 * n + 114) % 31) + 1;
  return new Date(a, mois - 1, jour);
}

/** n-ième jour `semaine` (0 = dimanche) du mois ; n = -1 → le dernier. */
function nieme(a: number, mois: number, semaine: number, n: number): Date {
  if (n < 0) {
    const d = new Date(a, mois + 1, 0);
    d.setDate(d.getDate() - ((d.getDay() - semaine + 7) % 7));
    return d;
  }
  const d = new Date(a, mois, 1);
  d.setDate(1 + ((semaine - d.getDay() + 7) % 7) + (n - 1) * 7);
  return d;
}

const NOUVEL_AN_LUNAIRE: Record<number, string> = {
  2025: '01-29',
  2026: '02-17',
  2027: '02-06',
  2028: '01-26',
  2029: '02-13',
  2030: '02-03',
  2031: '01-23',
  2032: '02-11',
};

export interface DateSaison {
  id: string;
  jour: string;
  /** Texte français (traduit par l'interface). */
  nom: string;
  /** Date approximative (début des vacances…). */
  environ?: boolean;
}

/** Grandes dates qui font bouger tout Roblox (joueurs surtout américains), pour une année. */
export function datesSaison(a: number): DateSaison[] {
  const j = (m: number, d: number) => jourDe(new Date(a, m - 1, d));
  const thanksgiving = nieme(a, 10, 4, 4);
  const blackFriday = new Date(thanksgiving);
  blackFriday.setDate(blackFriday.getDate() + 1);
  const l: DateSaison[] = [
    { id: 'nouvel-an', jour: j(1, 1), nom: 'Nouvel An' },
    { id: 'saint-valentin', jour: j(2, 14), nom: 'Saint-Valentin' },
    { id: 'poisson', jour: j(4, 1), nom: '1er avril' },
    { id: 'paques', jour: jourDe(paques(a)), nom: 'Pâques' },
    { id: 'ete', jour: jourDe(nieme(a, 4, 1, -1)), nom: 'Début des vacances d’été (États-Unis)' },
    { id: 'quatre-juillet', jour: j(7, 4), nom: '4 juillet (États-Unis)' },
    { id: 'rentree', jour: j(8, 15), nom: 'Rentrée scolaire (États-Unis)', environ: true },
    { id: 'halloween', jour: j(10, 31), nom: 'Halloween' },
    { id: 'thanksgiving', jour: jourDe(thanksgiving), nom: 'Thanksgiving' },
    { id: 'black-friday', jour: jourDe(blackFriday), nom: 'Black Friday' },
    { id: 'hiver', jour: j(12, 19), nom: 'Début des vacances d’hiver', environ: true },
    { id: 'noel', jour: j(12, 25), nom: 'Noël' },
  ];
  const lunaire = NOUVEL_AN_LUNAIRE[a];
  if (lunaire) l.push({ id: 'nouvel-an-lunaire', jour: `${a}-${lunaire}`, nom: 'Nouvel An lunaire' });
  return l.sort((x, y) => x.jour.localeCompare(y.jour));
}

/** Dates de saison entre deux jours (inclus). */
export function saisonsEntre(debut: string, fin: string): DateSaison[] {
  const r: DateSaison[] = [];
  for (let a = Number(debut.slice(0, 4)); a <= Number(fin.slice(0, 4)); a++) for (const s of datesSaison(a)) if (s.jour >= debut && s.jour <= fin) r.push(s);
  return r;
}

/** Jours avant une date de saison où il faut préparer sa mise à jour. */
export const PREPARER_JOURS = 14;
