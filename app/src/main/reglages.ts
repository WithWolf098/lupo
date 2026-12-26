import { app, safeStorage } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BORNES_DISPOSITION, DISPOSITION_DEFAUT, EQUIPES_DEFAUT, PREFERENCES_DEFAUT, THEMES, resoudreBarre } from '../shared/api';
import type {
  Disposition,
  Equipe,
  IdService,
  MembreEquipe,
  ModeAuth,
  Onglets,
  PanneauCompagnon,
  Preferences,
  Reglages,
  ServeurMcp,
  TexteTout,
} from '../shared/api';
import { ecrireJson, lireJson } from './fichiersJson';
import { VARIABLE_CHATGPT, VARIABLES_ENV } from './services';
import { listerSkills } from './skills';

/** Dossier du projet en développement (stockage par défaut s'il existe). */
const RACINE_DEV = 'D:\\Roblox Studio Games\\Logiciel Roblox';

/**
 * Le logiciel s'appelait « Logiciel Roblox » : ses réglages étaient dans %APPDATA%\Logiciel Roblox.
 * Au premier lancement sous le nom Lupo, on reprend les réglages et la clé de chiffrement de Windows
 * (« Local State », sinon les clés API enregistrées ne pourraient plus être lues).
 */
export function reprendreAnciensReglages(): void {
  try {
    const nouveau = app.getPath('userData');
    const ancien = path.join(app.getPath('appData'), 'Logiciel Roblox');
    if (fs.existsSync(path.join(nouveau, 'reglages.json')) || !fs.existsSync(path.join(ancien, 'reglages.json'))) return;
    fs.mkdirSync(nouveau, { recursive: true });
    for (const f of ['reglages.json', 'Local State']) {
      if (fs.existsSync(path.join(ancien, f))) fs.copyFileSync(path.join(ancien, f), path.join(nouveau, f));
    }
    console.log('[logiciel] réglages repris depuis', ancien);
  } catch (e) {
    console.error('[logiciel] reprise des réglages :', (e as Error).message);
  }
}

// ---------- Réglages (clé API chiffrée par Windows) ----------

export interface ReglagesFichier {
  auth: ModeAuth;
  cleApi?: string; // chiffrée, base64
  modele: string;
  racine?: string;
  assistantFini?: boolean;
  onglets?: Onglets;
  blender?: string; // blender.exe choisi à la main
  services?: Partial<Record<IdService, { actif: boolean; cle?: string /* chiffrée, base64 */ }>>;
  robloxGroupe?: { id: string; nom?: string; cle: string /* chiffrée */ };
  skillsDesactives?: string[];
  skillsDesactivesChatgpt?: string[];
  /** Son des notifications choisi par l'utilisateur (copié dans userData/sons) ; absent = son de base. */
  sonNotification?: { nom: string; fichier: string };
  prefs?: Partial<Preferences>;
  /** `prefs.serveursMcp` chiffré (JSON) : présent dans le fichier ; en mémoire, seulement s'il est illisible. */
  mcpChiffre?: string;
  equipes?: Equipe[];
}

/** Équipes valides (nettoyées : un fichier modifié à la main ne doit pas casser le menu). */
export function equipesDe(r: ReglagesFichier): Equipe[] {
  if (!Array.isArray(r.equipes)) return EQUIPES_DEFAUT;
  const texte = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  return r.equipes
    .filter((e) => e && typeof e === 'object' && Array.isArray(e.membres))
    .slice(0, 30)
    .map((e, i) => ({
      id: texte(e.id, 60) || `equipe-${i}`,
      nom: texte(e.nom, 60) || 'Équipe',
      membres: e.membres
        .filter((m) => !(m as { type?: unknown })?.type) // anciens membres Codex, Grok… (retirés de Lupo)
        .slice(0, 12)
        .map((m): MembreEquipe => {
          const nom = texte(m?.role?.nom, 40);
          const consigne = texte(m?.role?.consigne, 2000);
          return nom || consigne ? { role: { nom: nom || 'Agent', ...(consigne ? { consigne } : {}) } } : {};
        }),
    }))
    .filter((e) => e.membres.length > 0);
}

/** Préférences complètes (valeurs par défaut pour ce qui manque, bornes vérifiées). */
export function prefsDe(r: ReglagesFichier): Preferences {
  const p = { ...PREFERENCES_DEFAUT, ...r.prefs };
  const borne = (v: unknown, min: number, max: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
  return {
    modeDefaut: (['default', 'acceptEdits', 'plan', 'auto'] as const).includes(p.modeDefaut) ? p.modeDefaut : 'default',
    instructions: typeof p.instructions === 'string' ? p.instructions.slice(0, 4000) : '',
    notifications: p.notifications !== false,
    volumeNotification: borne(p.volumeNotification, 0, 1, PREFERENCES_DEFAUT.volumeNotification),
    discord: p.discord !== false,
    policeEditeur: borne(p.policeEditeur, 10, 24, PREFERENCES_DEFAUT.policeEditeur),
    policeTerminal: borne(p.policeTerminal, 10, 24, PREFERENCES_DEFAUT.policeTerminal),
    retourLigne: !!p.retourLigne,
    minimap: !!p.minimap,
    sauvegardeAuto: !!p.sauvegardeAuto,
    zoom: borne(p.zoom, 0.8, 1.5, 1),
    theme: THEMES.some((t) => t.id === p.theme) ? p.theme : 'lupo',
    langue: p.langue === 'en' ? 'en' : 'fr',
    textes: textesDe(p.textes),
    nettoyageJours: [0, 7, 30, 90, 180, 365].includes(p.nettoyageJours) ? p.nettoyageJours : 0,
    serveursMcp: serveursMcpDe(p.serveursMcp),
    dictee: {
      moteur: (['local', 'openai', 'elevenlabs'] as const).includes(p.dictee?.moteur) ? p.dictee.moteur : 'local',
      modele: p.dictee?.modele === 'small' ? 'small' : 'base',
    },
    disposition: dispositionDe(p.disposition),
    budgetMois: borne(p.budgetMois, 0, 100000, 0),
    ameliorerPrompts: p.ameliorerPrompts !== false,
    routageAuto: p.routageAuto !== false,
    voieLegere: p.voieLegere === 'haiku' ? 'haiku' : 'sonnet',
  };
}

/** Disposition valide : tailles bornées et entières, panneau connu (un fichier modifié à la main ne doit rien casser). */
function dispositionDe(v: unknown): Disposition {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof Disposition, unknown>>;
  const d = DISPOSITION_DEFAUT;
  const taille = (cle: keyof typeof BORNES_DISPOSITION) => {
    const x = o[cle];
    const [min, max] = BORNES_DISPOSITION[cle];
    return typeof x === 'number' && isFinite(x) ? Math.round(Math.min(max, Math.max(min, x))) : d[cle];
  };
  const compagnons: PanneauCompagnon[] = ['bibli', 'notes', 'versions', 'roblox'];
  return {
    largFichiers: taille('largFichiers'),
    largArbre: taille('largArbre'),
    largCompagnon: taille('largCompagnon'),
    hautTerminal: taille('hautTerminal'),
    fichiers: typeof o.fichiers === 'boolean' ? o.fichiers : d.fichiers,
    arbre: typeof o.arbre === 'boolean' ? o.arbre : d.arbre,
    compagnon: compagnons.includes(o.compagnon as PanneauCompagnon) ? (o.compagnon as PanneauCompagnon) : null,
    affichageAgents: o.affichageAgents === 'grille' ? 'grille' : 'focus',
    barreProjet: o.barreProjet ? resoudreBarre('projet', o.barreProjet) : null,
    barreTitre: o.barreTitre ? resoudreBarre('titre', o.barreTitre) : null,
  };
}

const texteCourt = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Textes tout prêts valides (un fichier modifié à la main ne doit rien casser). */
function textesDe(v: unknown): TexteTout[] {
  if (!Array.isArray(v)) return PREFERENCES_DEFAUT.textes;
  return v
    .filter((t) => t && typeof t === 'object')
    .slice(0, 60)
    .map((t, i) => ({ id: texteCourt(t.id, 60) || `texte-${i}`, titre: texteCourt(t.titre, 80).trim() || 'Texte', texte: texteCourt(t.texte, 8000) }))
    .filter((t) => t.texte.trim());
}

/** Table de textes (variables d'environnement, en-têtes HTTP) nettoyée. */
function tableTextes(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object') return;
  const t: Record<string, string> = {};
  for (const [k, x] of Object.entries(v).slice(0, 40)) if (/^[\w.-]{1,100}$/.test(k) && typeof x === 'string') t[k] = x.slice(0, 4000);
  return Object.keys(t).length ? t : undefined;
}

/** Serveurs MCP ajoutés par l'utilisateur, nettoyés (nom unique, sans espaces : il sert de préfixe aux outils). */
function serveursMcpDe(v: unknown): ServeurMcp[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<string>(['logiciel']); // nom réservé : outils de Lupo
  const l: ServeurMcp[] = [];
  for (const s of v.slice(0, 30)) {
    if (!s || typeof s !== 'object') continue;
    const nom = texteCourt(s.nom, 40)
      .trim()
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!nom || vus.has(nom.toLowerCase())) continue;
    const web = s.type === 'web';
    const commande = texteCourt(s.commande, 1000).trim();
    const url = texteCourt(s.url, 2000).trim();
    if (web ? !/^https?:\/\//i.test(url) : !commande) continue;
    vus.add(nom.toLowerCase());
    l.push({
      id: texteCourt(s.id, 60) || `mcp-${l.length}-${Date.now().toString(36)}`,
      nom,
      actif: s.actif !== false,
      type: web ? 'web' : 'commande',
      ...(web
        ? { url, entetes: tableTextes(s.entetes) }
        : {
            commande,
            args: Array.isArray(s.args)
              ? s.args
                  .filter((a: unknown) => typeof a === 'string')
                  .slice(0, 60)
                  .map((a: string) => a.slice(0, 2000))
              : [],
            env: tableTextes(s.env),
          }),
    });
  }
  return l;
}

const fichierReglages = () => path.join(app.getPath('userData'), 'reglages.json');

export function lireReglagesFichier(): ReglagesFichier {
  const r = lireJson<Partial<ReglagesFichier> | null>(fichierReglages(), null) ?? {};
  return { modele: '', ...ouvrirMcp(r), auth: r.auth === 'cle' ? 'cle' : 'abonnement' };
}

export const ecrireReglagesFichier = (r: ReglagesFichier) => ecrireJson(fichierReglages(), fermerMcp(r));

// Serveurs MCP de l'utilisateur : leurs clés (variables, en-têtes, arguments, adresse) sont chiffrées comme les autres.
// Tout passe par lire / ecrireReglagesFichier : le reste du code voit `prefs.serveursMcp` comme avant.

function ouvrirMcp(r: Partial<ReglagesFichier>): Partial<ReglagesFichier> {
  if (!r.mcpChiffre) return r;
  try {
    const serveursMcp = JSON.parse(dechiffrer(r.mcpChiffre) ?? '') as ServeurMcp[];
    const { mcpChiffre: _, ...reste } = r;
    return { ...reste, prefs: { ...r.prefs, serveursMcp } };
  } catch {
    return r; // illisible (autre compte Windows…) : gardé tel quel, rien n'est perdu
  }
}

function fermerMcp(r: ReglagesFichier): ReglagesFichier {
  const liste = r.prefs?.serveursMcp;
  if (!liste) return r;
  const { serveursMcp: _, ...prefs } = r.prefs!;
  if (!liste.length) return { ...r, prefs }; // vide : un `mcpChiffre` illisible reste dans le fichier
  if (!safeStorage.isEncryptionAvailable()) return r; // mieux vaut en clair que perdu
  return { ...r, prefs, mcpChiffre: chiffrer(JSON.stringify(liste)) };
}

/** Au lancement : serveurs MCP encore en clair (Lupo ≤ 0.1.42) → chiffrés. */
export function chiffrerAnciensMcp(): void {
  const brut = lireJson<Partial<ReglagesFichier> | null>(fichierReglages(), null);
  if (brut?.prefs?.serveursMcp?.length) ecrireReglagesFichier(lireReglagesFichier());
}

export function reglagesPublics(r: ReglagesFichier): Reglages {
  const services: Reglages['services'] = {};
  for (const [id, s] of Object.entries(r.services ?? {})) services[id as IdService] = { actif: !!s?.actif, cleDefinie: !!s?.cle };
  return {
    auth: r.auth,
    cleApiDefinie: !!r.cleApi,
    modele: r.modele,
    racine: racine(),
    assistantFini: !!r.assistantFini,
    services,
    onglets: r.onglets ?? { ouverts: [], affiche: null },
    blenderManuel: r.blender,
    robloxGroupe: r.robloxGroupe && { id: r.robloxGroupe.id, nom: r.robloxGroupe.nom },
    skills: listerSkills(r.skillsDesactives, r.skillsDesactivesChatgpt),
    sonNotification: r.sonNotification?.nom ?? null,
    prefs: prefsDe(r),
    equipes: equipesDe(r),
  };
}

export function chiffrer(texte: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Le chiffrement Windows n’est pas disponible.');
  return safeStorage.encryptString(texte.trim()).toString('base64');
}

export function dechiffrer(b64?: string): string | undefined {
  if (!b64) return;
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'));
  } catch {
    return;
  }
}

export const cleApi = (r: ReglagesFichier) => dechiffrer(r.cleApi);

/** Clés des services activés (Meshy, ElevenLabs…), rangées sous le nom de leur variable d'environnement. */
export function clesServicesEnv(r: ReglagesFichier): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [id, s] of Object.entries(r.services ?? {})) {
    const nom = VARIABLES_ENV[id as IdService];
    const cle = s?.actif ? dechiffrer(s.cle) : undefined;
    if (nom && cle) env[nom] = cle;
  }
  if (r.services?.chatgpt?.actif) env[VARIABLE_CHATGPT] = '1'; // pas de clé : Codex garde sa propre connexion
  return env;
}

/** Clé Open Cloud du compte Roblox (service « Roblox » activé). */
export function cleRobloxCompte(): string | undefined {
  const s = lireReglagesFichier().services?.roblox;
  return s?.actif ? dechiffrer(s.cle) : undefined;
}

/** Clé Roblox pour un envoi : celle du groupe réglé (`pourGroupe`) ou celle du compte ; erreur lisible s'il n'y en a pas. */
export function cleRobloxPour(pourGroupe: boolean, verbe: 'envoyer' | 'publier'): { cle: string; groupe?: { id: string; nom?: string } } {
  const g = pourGroupe ? lireReglagesFichier().robloxGroupe : undefined;
  if (pourGroupe && !g) throw new Error('Aucun groupe Roblox réglé : Réglages → Roblox : envoi pour un groupe.');
  const cle = g ? dechiffrer(g.cle) : cleRobloxCompte();
  if (!cle)
    throw new Error(
      g
        ? 'La clé du groupe Roblox est illisible : enregistre-la à nouveau dans les Réglages.'
        : `Pour ${verbe} sur Roblox : Réglages → Services → active « Roblox Open Cloud » et colle ta clé API.`,
    );
  return { cle, groupe: g && { id: g.id, nom: g.nom } };
}

export function racine(): string {
  const r = lireReglagesFichier().racine ?? (fs.existsSync(RACINE_DEV) ? RACINE_DEV : path.join(app.getPath('userData'), 'Donnees'));
  fs.mkdirSync(r, { recursive: true });
  return r;
}
