import { createContext, useContext, useSyncExternalStore } from 'react';
import { fermerMaquette } from './maquettes';
import type {
  AssetJoint,
  ContexteConversation,
  Conversation,
  ConversationsOuvertes,
  Equipe,
  EvenementClaude,
  Fournisseur,
  ImageJointe,
  InfoConversation,
  ModePermission,
  Question,
  QuotaChatgpt,
  RoleAgent,
  TypeAssetProjet,
  GenreJeu,
  ModeExemple,
  OptionExemple,
  TypeInspiration,
  ChoixStyle3D,
  OptionStyle3D,
  Style3D,
  DaJeu,
  PropositionDa,
} from '../shared/api';
import { CONSIGNE_FICHE, NOMS_STYLES_3D } from '../shared/api';
import { effortAuDessus, effortChatgpt, effortDe, type ResultatRoutage } from '../shared/routage';
import { dureeCache } from './couts';
import { noterQuotaChatgpt, relireQuotaChatgpt } from './quotaChatgpt';
import { api, messageErreur, nomDe } from './api';
import { lirePrefs } from './prefs';
import { notifierBureau } from './notifier';
import { t } from './i18n';

/**
 * Notification Lupo (Réglages → Apparence), seulement si Lupo n'est pas au premier plan.
 * Un clic ramène Lupo sur ce projet et cet agent (événement `lupo:agent`).
 */
function notifier(titre: string, texte: string, projet: string, agent: string, activer: () => void) {
  if (!lirePrefs().notifications || document.hasFocus()) return;
  void notifierBureau(titre, texte).then((clic) => {
    if (!clic) return;
    activer();
    window.dispatchEvent(new CustomEvent('lupo:agent', { detail: { projet, agent } }));
  });
}

export type Element =
  // images = data URLs (vignettes), fichiers = chemins ; fiche = demande de fiche de passation (texte court affiché)
  | {
      k: 'user';
      id: string;
      texte: string;
      images?: string[];
      fichiers?: string[];
      fiche?: boolean;
      pendant?: boolean; // envoyé pendant que Claude travaillait
      /** Choix automatique : effort donné à ce message ('' = défaut), pourquoi (infobulle), plus = bouton « + d'effort ». */
      route?: { effort: string; raison: string; plus?: boolean };
    }
  // Réponse rapide (choix automatique : question générale, modèle léger sans outils, hors de la session de l'agent).
  // transmis = déjà donnée à l'agent avec un message suivant ; corrige = « Passer à l'agent complet » cliqué.
  | { k: 'rapide'; id: string; question: string; texte: string; modele: string; coutUsd: number; raison: string; transmis?: boolean; corrige?: boolean }
  // uuid = message de Claude qui contient ce texte (pour « Repartir d'ici »)
  | { k: 'texte'; cle: string; texte: string; uuid?: string }
  // Début d'une conversation qui reprend une autre avec sa fiche de passation (donnée à Claude avec le 1er message)
  | { k: 'passation'; id: string; fiche: string; derniers: string; source: string | null; titreSource: string; chemin?: string; parHaiku?: boolean }
  | { k: 'outil'; id: string; nom: string; entree: Record<string, unknown>; resultat?: string; erreur?: boolean; progres?: string }
  | { k: 'permission'; demande: string; outil: string; entree: Record<string, unknown>; sessionPossible: boolean; statut?: string }
  | { k: 'question'; demande: string; questions: Question[]; statut?: string }
  | { k: 'choix'; demande: string; question: string; options: { nom: string; image?: string }[]; statut?: string }
  // Exemples des Inspirations proposés avant de créer (outil chercher_exemples)
  | {
      k: 'exemples';
      demande: string;
      type: TypeInspiration;
      objet: string;
      genre: GenreJeu | null;
      duGenre: OptionExemple[];
      autres: OptionExemple[];
      /** Modèle 3D : style du jeu (null = à choisir sur la carte) et vignettes des styles. */
      style?: Style3D | null;
      styles?: OptionStyle3D[];
      /** IA d'images pour une maquette (null = aucune active ; absent = ancienne carte). */
      maquette?: string | null;
      statut?: string;
    }
  // Direction artistique du jeu (outil choisir_da) ; palette = couleurs choisies (montrées une fois répondu)
  | { k: 'da'; demande: string; pour: string; da: DaJeu; proposition?: PropositionDa; styles: OptionStyle3D[]; statut?: string; palette?: string[] }
  // Demande de validation d'un asset (réponse : carte du chat ou onglet Assets)
  | { k: 'validation'; demande: string; asset: string; revision: number; nom: string; type: TypeAssetProjet; message?: string; image?: string; ecran?: string; statut?: string }
  // reprise = réponse coupée (bouton « Reprendre ») ; pause = coupée par le bouton Pause
  | { k: 'info'; id: string; texte: string; erreur?: boolean; reprise?: boolean; pause?: boolean };

type Jointes = { images?: ImageJointe[]; fichiers?: string[]; assets?: AssetJoint[] };

/** Texte donné à Claude pour les assets de la bibliothèque glissés dans le message. */
function texteAssets(assets: AssetJoint[]): string {
  const l = assets.map((a) => {
    const base = `- « ${a.nom} » (${a.type}) : ${a.chemin}`;
    if (a.robloxId) return `${base} — déjà sur Roblox : rbxassetid://${a.robloxId} → utilise cet id directement.`;
    if (['modele', 'image', 'son', 'musique'].includes(a.type))
      return `${base} — pas encore sur Roblox → envoie-le avec demander_validation(fichier="${a.chemin}") (l'utilisateur clique « Accepter », tu reçois le rbxassetid), puis utilise-le.`;
    return `${base} — fichier local, à lire ou à copier là où il faut.`;
  });
  return `Assets de la bibliothèque glissés par l'utilisateur (déjà copiés dans le projet ; à utiliser comme il l'explique dans son message) :\n${l.join('\n')}`;
}

/** Pause de tous les agents (bouton Pause) ; `trouvee` = relue au lancement (« Session en pause trouvée »). */
export interface PauseAgents {
  agents: number[];
  date: string;
  trouvee: boolean;
}

export type Etat = 'pret' | 'travail' | 'attente' | 'erreur';

export interface Agent {
  id: string;
  numero: number;
  titre: string;
  elements: Element[];
  enCours: boolean;
  debut: number; // début du tour en cours (ms)
  chaud: number; // dernière activité de Claude (ms) : le cache du prompt dure 1 h après (0 = aucun)
  mode: ModePermission;
  modele: string;
  effort: string; // '' = par défaut
  sessionId: string | null;
  commandes: string[]; // commandes « / » connues de la session (vide avant le premier message)
  descriptions: Record<string, string>; // description de chaque commande (donnée par la session)
  erreur: boolean;
  conversation: string | null; // id dans l'historique (créé au premier message)
  cree: string; // date ISO de la conversation
  /** Rôle dans une équipe (Claude seulement), donné à sa session quand elle démarre. */
  role?: RoleAgent;
  /** Message diffusé à tous pendant que cet agent travaillait : envoyé à la fin de son tour. */
  aEnvoyer?: { texte: string; jointes: Jointes };
  /** Remplissage de la conversation (mesuré à la fin du dernier tour, ou estimé pour une ancienne conversation). */
  contexte?: ContexteConversation;
  /** Bandeau « conversation longue / cache froid » fermé à cette taille (revient plus loin, ou quand le cache refroidit). */
  alerteIgnoree?: { tokens: number; froid: boolean };
  /** Fiche de passation en cours d'écriture (par l'agent lui-même, ou par Haiku). */
  fiche?: { par: 'agent'; depuis: number; derniers: string } | { par: 'haiku' };
  /** « Repartir d'ici » : la prochaine session reprend une copie coupée à ce message (uuid). */
  fourche?: string;
  /** Absent = Claude. ChatGPT conseille et lit le projet : aucune demande automatique ne part chez lui. */
  fournisseur?: Fournisseur;
  /** ChatGPT : limites de l'abonnement, à la dernière mesure. */
  quota?: QuotaChatgpt[];
  /** Choix automatique en cours (classement ou réponse rapide) : le bouton Stop l'annule. */
  routage?: boolean;
  /** Réponse finie pas encore vue (carte « ✓ Terminé » du mode Focus) ; pas enregistré. */
  fini?: boolean;
}

let n = 0;
// Unique même après relecture d'une conversation enregistrée (sinon deux éléments auraient la même clé React).
const uid = () => `e${Date.now().toString(36)}${(++n).toString(36)}`;
const nouvelIdConversation = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const MAX_RESULTAT = 20000;

/** Fil prêt à enregistrer : les résultats d'outils très longs sont coupés. */
function versDisque(l: Element[]): Element[] {
  return l.map((x) =>
    x.k === 'outil' && x.resultat && x.resultat.length > MAX_RESULTAT ? { ...x, resultat: `${x.resultat.slice(0, MAX_RESULTAT)}\n… (coupé)` } : x,
  );
}

/** Fil relu : ce qui attendait ou tournait au moment de la fermeture est terminé. */
function depuisDisque(l: Element[]): Element[] {
  return l.map((x): Element => {
    if (estDemande(x) && !x.statut) return { ...x, statut: 'Annulé' } as Element;
    if (x.k === 'outil' && x.resultat === undefined) return { ...x, resultat: '(interrompu)', erreur: true };
    return x;
  });
}

/** Titre sans les « Suite : » et « (copie) » ajoutés par Lupo (sinon ils s'empilent). */
const titreDeBase = (titre: string) =>
  titre
    .replace(/^((Suite|Continued) ?: )+/i, '')
    .replace(/( \((copie|copy)\))+$/i, '')
    .trim();

/** Taille d'une conversation jamais mesurée (ancienne) : ≈ 1 token pour 3,5 caractères + consignes et outils. */
function estimerContexte(l: Element[], modele: string): ContexteConversation {
  let n = 0;
  for (const x of l) {
    if (x.k === 'user' || x.k === 'texte') n += x.texte.length;
    else if (x.k === 'outil') n += JSON.stringify(x.entree).length + (x.resultat?.length ?? 0);
    else if (x.k === 'passation') n += x.fiche.length + x.derniers.length;
  }
  const base = 22_000;
  return { tokens: Math.round(n / 3.5) + base, max: 1_000_000, base, modele, requetes: 4, ttl1h: true, estime: true };
}

/** Texte d'une conversation pour la fiche écrite par Haiku (résultats d'outils raccourcis). */
function transcrire(l: Element[]): string {
  const morceaux: string[] = [];
  for (const x of l) {
    if (x.k === 'user' && !x.fiche) morceaux.push(`UTILISATEUR : ${x.texte}${x.fichiers?.length ? `\n(fichiers joints : ${x.fichiers.join(', ')})` : ''}`);
    else if (x.k === 'texte') morceaux.push(`CLAUDE : ${x.texte}`);
    else if (x.k === 'rapide' && !x.corrige) morceaux.push(`RÉPONSE RAPIDE (${x.modele}, hors session) : ${x.texte}`);
    else if (x.k === 'outil') {
      const entree = JSON.stringify(x.entree);
      const res = (x.resultat ?? '').trim();
      morceaux.push(
        `[outil ${x.nom} ${entree.length > 400 ? entree.slice(0, 400) + '…' : entree}]${res ? ` → ${res.length > 600 ? res.slice(0, 600) + '…' : res}` : ''}`,
      );
    } else if (x.k === 'passation') morceaux.push(`FICHE DE LA CONVERSATION D'AVANT (« ${x.titreSource} ») :\n${x.fiche}`);
    else if (x.k === 'info' && x.erreur) morceaux.push(`(erreur : ${x.texte})`);
  }
  const tout = morceaux.join('\n\n');
  // Très longue : le début (l'objectif) et surtout la fin (où on en est).
  return tout.length > 600_000 ? `${tout.slice(0, 80_000)}\n\n[… milieu de la conversation coupé …]\n\n${tout.slice(-520_000)}` : tout;
}

/** Les deux derniers échanges, tels quels (sans les outils) : donnés avec la fiche à la nouvelle conversation. */
function derniersEchanges(l: Element[]): string {
  const debuts = l.map((x, i) => (x.k === 'user' && !x.fiche ? i : -1)).filter((i) => i >= 0);
  const depuis = debuts.length >= 2 ? debuts[debuts.length - 2] : (debuts[0] ?? l.length);
  const lignes: string[] = [];
  for (const x of l.slice(depuis)) {
    if (x.k === 'user' && x.fiche) break;
    if (x.k === 'user') lignes.push(`Utilisateur : ${x.texte.slice(0, 3000)}`);
    else if (x.k === 'texte' && x.texte.trim()) lignes.push(`Claude : ${x.texte.slice(0, 3000)}`);
    else if (x.k === 'rapide' && !x.corrige) lignes.push(`Réponse rapide : ${x.texte.slice(0, 3000)}`);
  }
  return lignes.join('\n\n');
}

/** Derniers échanges (texte seulement) pour le choix automatique et la voie rapide. */
function historiqueRecent(l: Element[]): string {
  const lignes: string[] = [];
  for (const x of l.slice(-40)) {
    if (x.k === 'user' && !x.fiche) lignes.push(`Utilisateur : ${x.texte.slice(0, 1200)}`);
    else if (x.k === 'texte' && x.texte.trim()) lignes.push(`Agent : ${x.texte.slice(0, 1200)}`);
    else if (x.k === 'rapide' && !x.corrige) lignes.push(`Réponse rapide : ${x.texte.slice(0, 1200)}`);
  }
  return lignes.slice(-8).join('\n\n').slice(-6000);
}

/** Dernier texte de l'agent s'il est la dernière chose dite (l'agent attend peut-être une réponse). */
function dernierTexteAgent(l: Element[]): string | undefined {
  for (let i = l.length - 1; i >= 0; i--) {
    const x = l[i];
    if (x.k === 'user' || x.k === 'rapide') return undefined;
    if (x.k === 'texte' && x.texte.trim()) return x.texte;
  }
  return undefined;
}

type Demande = Extract<Element, { k: 'permission' | 'question' | 'choix' | 'exemples' | 'da' | 'validation' }>;
const estDemande = (x: Element): x is Demande => x.k === 'permission' || x.k === 'question' || x.k === 'choix' || x.k === 'exemples' || x.k === 'da' || x.k === 'validation';

/** Une demande (autorisation, question, choix, validation) attend-elle l'utilisateur ? */
export const enAttente = (a: Agent) => a.elements.some((x) => estDemande(x) && !x.statut);

export function etatDe(a: Agent): Etat {
  if (enAttente(a)) return 'attente';
  if (a.enCours) return 'travail';
  if (a.erreur) return 'erreur';
  return 'pret';
}

/** Identifiant d'un agent d'après son numéro (le même à chaque ouverture du projet). */
export const idAgent = (numero: number) => (numero === 1 ? 'principal' : `agent-${numero}`);

function nouvelAgent(numero: number, modele = ''): Agent {
  return {
    id: idAgent(numero),
    numero,
    titre: '',
    elements: [],
    enCours: false,
    debut: 0,
    chaud: 0,
    mode: lirePrefs().modeDefaut,
    modele,
    effort: '',
    sessionId: null,
    commandes: [],
    descriptions: {},
    erreur: false,
    conversation: null,
    cree: '',
  };
}

/**
 * Ce qui est enregistré d'une conversation (sans les dates).
 * `coupee` : Claude répond encore. Si Lupo se ferme (ou plante) à ce moment, la conversation relue
 * le saura et proposera de reprendre la réponse.
 */
const contenuDe = (a: Pick<Agent, 'fournisseur' | 'titre' | 'sessionId' | 'mode' | 'modele' | 'effort' | 'elements' | 'enCours' | 'contexte' | 'fourche'>) => ({
  titre: a.titre,
  sessionId: a.sessionId,
  mode: a.mode,
  modele: a.modele,
  effort: a.effort,
  elements: versDisque(a.elements),
  ...(a.enCours ? { coupee: true } : {}),
  ...(a.contexte && !a.contexte.estime ? { contexte: a.contexte } : {}),
  ...(a.fourche ? { fourche: a.fourche } : {}),
  ...(a.fournisseur ? { fournisseur: a.fournisseur } : {}),
});

const TEXTE_COUPE = 'Lupo a été fermé pendant que Claude répondait : sa réponse a été coupée.';
const TEXTE_PAUSE = 'En pause : le travail reprendra là où il s’est arrêté.';

/** Qui répond : « Claude » ou « ChatGPT ». */
export const nomIa = (a: { fournisseur?: Fournisseur }) => (a.fournisseur === 'chatgpt' ? 'ChatGPT' : 'Claude');

/** Nom affiché d'un agent : « Claude #2 ». */
export const nomAgent = (a: Pick<Agent, 'numero' | 'fournisseur'>) => `${nomIa(a)} #${a.numero}`;

const CLE_MODELE_CHATGPT = 'lupo.chatgpt.modele';

/** Rôle relu sur le disque (fichier modifié à la main : on ne garde que ce qui est valide). */
function roleValide(r: unknown): RoleAgent | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const { nom, consigne } = r as RoleAgent;
  if (typeof nom !== 'string' || !nom.trim()) return undefined;
  return { nom: nom.trim().slice(0, 40), ...(typeof consigne === 'string' && consigne.trim() ? { consigne: consigne.trim().slice(0, 2000) } : {}) };
}

/** État de tous les Claude d'un projet ouvert, partagé par toutes les vues de ce projet. */
export class Magasin {
  agents: Agent[] = [nouvelAgent(1)];
  actif = 'principal';
  parCle = false; // coût affiché seulement avec une clé API
  /** Modèle des nouvelles fenêtres : le dernier choisi (enregistré dans les réglages). */
  private modeleDefaut: string | undefined;
  /** Agents mis en pause ensemble (null = aucune pause). */
  pause: PauseAgents | null = null;
  /** « Diffuser les frappes » : ce qui est tapé dans un agent s'écrit dans tous, Entrée l'envoie à tous. */
  diffusion = false;
  brouillon = '';
  private abonnes = new Set<() => void>();
  private instantane = { agents: this.agents, actif: this.actif, pause: this.pause, diffusion: this.diffusion, brouillon: this.brouillon };
  private charge = false; // conversations du dernier lancement relues (avant : on n'écrit rien)
  private ecrites = new Map<string, string>(); // conversation → dernier contenu écrit (JSON)
  private ouvertesEcrites = '';
  private minuterie: ReturnType<typeof setTimeout> | null = null;
  private arretesPourPause = new Set<string>(); // agents interrompus par la Pause (leur fin de tour n'est pas une erreur)

  /** Conversations du dernier lancement relues : attendre avant d'envoyer depuis l'extérieur (sinon elles ne sont pas rouvertes). */
  readonly pret: Promise<void>;

  constructor(readonly projet: string) {
    this.pret = this.charger();
  }

  abonner = (f: () => void) => {
    this.abonnes.add(f);
    return () => this.abonnes.delete(f);
  };
  lire = () => this.instantane;

  /** `sauver` faux : rien à écrire sur le disque (ex. une lettre tapée en mode diffusion). */
  private publier(sauver = true) {
    this.instantane = { agents: this.agents, actif: this.actif, pause: this.pause, diffusion: this.diffusion, brouillon: this.brouillon };
    for (const f of this.abonnes) f();
    if (sauver) this.planifier();
  }

  // ---------- Historique (enregistré dans <projet>/.logiciel) ----------

  /** Rouvre les agents et leurs conversations du dernier lancement. */
  private async charger() {
    try {
      const o = await api.conversationsOuvertes(this.projet);
      if (o && !this.agents.some((a) => a.elements.length)) {
        const modele = this.agents[0]?.modele ?? '';
        const agents: Agent[] = [];
        for (const entree of o.agents) {
          const { numero, conversation, role } = entree;
          if (!Number.isInteger(numero) || numero < 1 || agents.some((a) => a.numero === numero)) continue;
          // Ancien agent Codex, Grok… (retirés de Lupo) : pas rouvert. L'agent principal est toujours Claude.
          const chatgpt = entree.type === 'chatgpt';
          if (entree.type && (!chatgpt || numero === 1)) continue;
          let a = chatgpt ? this.nouveauChatgpt(numero) : nouvelAgent(numero, modele);
          const r = roleValide(role);
          if (r) a.role = r;
          if (conversation) {
            try {
              const c = await api.lireConversation(this.projet, conversation);
              if (c.fournisseur === a.fournisseur) a = { ...a, ...this.depuisConversation(c) };
            } catch {
              // conversation supprimée entre-temps : agent vide
            }
          }
          agents.push(a);
        }
        if (!agents.some((a) => a.numero === 1)) agents.push(nouvelAgent(1, modele));
        agents.sort((a, b) => a.numero - b.numero);
        if (!this.agents.some((a) => a.elements.length)) {
          this.agents = agents;
          this.actif = agents.find((a) => a.numero === o.actif)?.id ?? 'principal';
          // Pause du dernier lancement : seulement les agents Claude encore là (« Session en pause trouvée »).
          const enPause = Array.isArray(o.pause?.agents) ? o.pause.agents.filter((num) => agents.some((a) => a.numero === num)) : [];
          if (enPause.length) this.pause = { agents: enPause, date: String(o.pause?.date ?? ''), trouvee: true };
        }
      }
    } catch {
      // pas d'historique lisible : on démarre à vide
    }
    this.charge = true;
    this.publier();
  }

  private depuisConversation(c: Conversation): Partial<Agent> {
    let elements = depuisDisque(c.elements as Element[]);
    if (c.coupee) elements = [...elements, { k: 'info', id: uid(), texte: TEXTE_COUPE, reprise: true }];
    const a = {
      fournisseur: c.fournisseur,
      conversation: c.id,
      cree: c.cree,
      titre: c.titre,
      elements,
      mode: c.mode,
      modele: c.modele,
      effort: c.effort,
      sessionId: c.sessionId, // le prochain message reprend cette session Claude
      enCours: false,
      erreur: false,
      // Conversation reprise : le cache est encore chaud si elle a été modifiée il y a moins d'une heure.
      chaud: c.sessionId ? Date.parse(c.modifie) || 0 : 0,
      // Jamais mesurée (conversation d'avant cette fonction) : estimée depuis le texte, pour le bandeau.
      contexte: c.contexte ?? (c.sessionId && !c.fournisseur ? estimerContexte(elements, c.modele) : undefined),
      fourche: typeof c.fourche === 'string' ? c.fourche : undefined,
      alerteIgnoree: undefined,
      fiche: undefined,
    };
    // Simplement rouvrir une conversation ne la fait pas remonter dans l'historique.
    this.ecrites.set(c.id, JSON.stringify(contenuDe(a)));
    return a;
  }

  /** Relance une réponse coupée (Lupo fermé pendant que Claude travaillait). */
  reprendre(id: string) {
    const a = this.agents.find((x) => x.id === id);
    if (!a || a.enCours) return;
    const dernier = a.elements[a.elements.length - 1];
    const parPause = dernier?.k === 'info' && !!dernier.pause;
    // La session Claude a gardé tout ce qui était fait avant la coupure : on lui demande de continuer.
    if (a.sessionId)
      return this.envoyer(
        id,
        parPause
          ? 'Reprends ton travail là où tu t’étais arrêté (l’utilisateur t’avait mis en pause).'
          : 'Continue là où tu t’étais arrêté (Lupo a été fermé pendant ta réponse).',
      );
    // Coupé avant même que la session démarre : on renvoie le dernier message tel quel.
    const u = [...a.elements].reverse().find((x): x is Extract<Element, { k: 'user' }> => x.k === 'user');
    if (!u) return;
    const images: ImageJointe[] = [];
    for (const d of u.images ?? []) {
      const m = /^data:([^;]+);base64,(.*)$/.exec(d);
      if (m) images.push({ media: m[1] as ImageJointe['media'], donnees: m[2] });
    }
    return this.envoyer(id, u.texte, { images, fichiers: u.fichiers });
  }

  /** Change le titre d'une conversation (ouverte ou non) sans la faire remonter dans l'historique. */
  async renommerConversation(id: string, titre: string) {
    this.enregistrer();
    await api.renommerConversation(this.projet, id, titre);
    const t = titre.replace(/\s+/g, ' ').trim().slice(0, 120);
    const a = this.agents.find((x) => x.conversation === id);
    if (!a) return;
    this.ecrites.set(id, JSON.stringify(contenuDe({ ...a, titre: t }))); // déjà écrit par le processus principal
    this.maj(a.id, () => ({ titre: t }));
  }

  /** Recherche dans l'historique (titres et textes), après avoir écrit les derniers changements. */
  chercher(texte: string): Promise<InfoConversation[]> {
    this.enregistrer();
    return api.chercherConversations(this.projet, texte);
  }

  /** Au plus une écriture par seconde pendant que Claude écrit. */
  private planifier() {
    if (!this.charge || this.minuterie) return;
    this.minuterie = setTimeout(() => {
      this.minuterie = null;
      this.enregistrer();
    }, 1000);
  }

  /** Écrit tout de suite ce qui a changé : conversations et liste des agents ouverts. */
  enregistrer() {
    if (this.minuterie) clearTimeout(this.minuterie);
    this.minuterie = null;
    if (!this.charge) return;
    for (const a of this.agents) {
      if (!a.conversation || !a.elements.length) continue;
      const contenu = contenuDe(a);
      const json = JSON.stringify(contenu);
      if (this.ecrites.get(a.conversation) === json) continue;
      const id = a.conversation;
      this.ecrites.set(id, json);
      api.ecrireConversation(this.projet, { id, cree: a.cree, modifie: new Date().toISOString(), ...contenu }).catch(() => this.ecrites.delete(id));
    }
    const o: ConversationsOuvertes = {
      agents: this.agents.map((a) => ({ numero: a.numero, conversation: a.elements.length ? a.conversation : null, ...(a.role ? { role: a.role } : {}), ...(a.fournisseur ? { type: a.fournisseur } : {}) })),
      actif: this.agents.find((a) => a.id === this.actif)?.numero ?? 1,
      ...(this.pause ? { pause: { agents: this.pause.agents, date: this.pause.date } } : {}),
    };
    const json = JSON.stringify(o);
    if (json === this.ouvertesEcrites) return;
    this.ouvertesEcrites = json;
    api.ecrireConversationsOuvertes(this.projet, o).catch(() => (this.ouvertesEcrites = ''));
  }

  /** Liste du menu Historique (après avoir écrit les derniers changements). */
  historique(): Promise<InfoConversation[]> {
    this.enregistrer();
    return api.listeConversations(this.projet);
  }

  /** Ouvre une conversation de l'historique dans cet agent (ou dans un nouveau s'il travaille). */
  async ouvrirConversation(agentId: string, id: string) {
    const deja = this.agents.find((a) => a.conversation === id);
    if (deja) return this.activer(deja.id);
    this.enregistrer();
    const c = await api.lireConversation(this.projet, id);
    const encore = this.agents.find((a) => a.conversation === id);
    if (encore) return this.activer(encore.id);
    let cible = this.agents.find((a) => a.id === agentId);
    // Une conversation ne change pas d'IA : celle de ChatGPT s'ouvre dans un agent ChatGPT, celle de Claude chez Claude.
    if (!cible || cible.enCours || enAttente(cible) || cible.fournisseur !== c.fournisseur) {
      const nouveau = c.fournisseur === 'chatgpt' ? this.ajouterChatgpt() : this.ajouter();
      cible = this.agents.find((a) => a.id === nouveau);
    }
    else void api.fermerAgent(this.projet, cible.id); // l'ancienne session Claude de cet agent s'arrête
    if (!cible) return;
    this.maj(cible.id, () => this.depuisConversation(c));
    this.activer(cible.id);
  }

  /** Supprime une conversation de l'historique (et la ferme si elle est ouverte). */
  async supprimerConversation(id: string) {
    const a = this.agents.find((x) => x.conversation === id);
    if (a) this.fermer(a.id, false);
    this.ecrites.delete(id);
    await api.supprimerConversation(this.projet, id);
  }

  private maj(id: string, f: (a: Agent) => Partial<Agent>) {
    this.agents = this.agents.map((a) => (a.id === id ? { ...a, ...f(a) } : a));
    this.publier();
  }

  private els(id: string, f: (l: Element[]) => Element[]) {
    this.maj(id, (a) => ({ elements: f(a.elements) }));
  }

  /** Projet tout juste ouvert : modèle par défaut et mode de connexion (pour le coût). */
  configurer(modele: string, parCle: boolean) {
    this.parCle = parCle;
    this.modeleDefaut = modele;
    this.agents = this.agents.map((a) => (a.elements.length || a.fournisseur ? a : { ...a, modele }));
    this.publier();
  }

  /** Chats affichés à l'écran : leur « Terminé » a été vu. */
  marquerVus(ids: string[]) {
    if (!this.agents.some((a) => a.fini && ids.includes(a.id))) return;
    this.agents = this.agents.map((a) => (a.fini && ids.includes(a.id) ? { ...a, fini: undefined } : a));
    this.publier(false);
  }

  activer(id: string) {
    this.actif = id;
    this.publier();
  }

  /** Ajoute un agent Claude (avec un rôle, pour une équipe). */
  ajouter(role?: RoleAgent): string {
    const numero = Math.max(...this.agents.map((a) => a.numero)) + 1;
    const a: Agent = { ...nouvelAgent(numero, this.modeleDefaut ?? this.agents.find((x) => !x.fournisseur)?.modele ?? ''), ...(role ? { role } : {}) };
    this.agents = [...this.agents, a];
    this.actif = a.id;
    this.publier();
    return a.id;
  }

  private nouveauChatgpt(numero: number): Agent {
    return { ...nouvelAgent(numero, localStorage.getItem(CLE_MODELE_CHATGPT) ?? ''), fournisseur: 'chatgpt' };
  }

  /** Ajoute un agent ChatGPT (conseiller, lecture seule). */
  ajouterChatgpt(): string {
    const a = this.nouveauChatgpt(Math.max(...this.agents.map((x) => x.numero)) + 1);
    this.agents = [...this.agents, a];
    this.actif = a.id;
    this.publier();
    return a.id;
  }

  // ---------- Équipes ----------

  /** Lance une équipe : les Claude encore vides (#1 d'abord) prennent les rôles, les autres membres sont ajoutés. */
  lancerEquipe(e: Equipe) {
    const libres = this.agents.filter((a) => !a.fournisseur && !a.elements.length && !a.enCours && !a.sessionId).map((a) => a.id);
    for (const m of e.membres) {
      const libre = libres.shift();
      if (libre) this.agents = this.agents.map((a) => (a.id === libre ? { ...a, role: m.role } : a));
      else this.ajouter(m.role);
    }
    this.actif = 'principal';
    this.publier();
  }

  /** Ajoute `n` agents Claude sans rôle. */
  lancerPlusieurs(n: number) {
    for (let k = 0; k < n; k++) this.ajouter();
  }

  /** Consignes d'équipe d'un agent : son rôle et ceux des autres agents ouverts (pour ne pas se marcher dessus). */
  private texteRole(a: Agent): string | undefined {
    if (!a.role) return undefined;
    const autres = this.agents.filter((x) => x.id !== a.id).map((x) => `${nomAgent(x)}${x.role ? ` « ${x.role.nom} »` : ''}`);
    return [
      `Tu es ${nomAgent(a)}, rôle « ${a.role.nom} ».`,
      a.role.consigne ?? '',
      autres.length
        ? `Autres agents qui travaillent en même temps que toi dans ce projet : ${autres.join(', ')}. Reste dans ton rôle et évite de modifier les mêmes fichiers qu'eux ; si une demande sort de ton rôle, dis quel agent devrait s'en charger.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  // ---------- Pause de tous les agents ----------

  /** Interrompt proprement tous les Claude qui travaillent ; ils sont notés pour être relancés ensemble. */
  mettreEnPause(): number {
    const cibles = this.agents.filter((a) => a.enCours);
    if (!cibles.length) return 0;
    const deja = this.pause?.agents ?? [];
    this.pause = { agents: [...new Set([...deja, ...cibles.map((a) => a.numero)])], date: new Date().toISOString(), trouvee: false };
    for (const a of cibles) this.arretesPourPause.add(a.id);
    this.publier();
    this.enregistrer();
    for (const a of cibles) void api.interrompreClaude(this.projet, a.id);
    return cibles.length;
  }

  /** Relance tous les agents en pause, chacun là où il s'était arrêté. */
  reprendrePause() {
    const p = this.pause;
    if (!p) return;
    this.pause = null;
    this.publier();
    for (const num of p.agents) {
      const a = this.agents.find((x) => x.numero === num);
      if (a && !a.enCours) void this.reprendre(a.id);
    }
  }

  /** Oublie la pause (les agents restent tels quels ; chacun garde son bouton « Reprendre »). */
  ignorerPause() {
    this.pause = null;
    this.publier();
  }

  private retirerDeLaPause(numero: number) {
    if (!this.pause?.agents.includes(numero)) return;
    const reste = this.pause.agents.filter((n) => n !== numero);
    this.pause = reste.length ? { ...this.pause, agents: reste } : null;
  }

  // ---------- Diffuser les frappes ----------

  basculerDiffusion() {
    this.diffusion = !this.diffusion;
    this.brouillon = '';
    this.publier(false);
  }

  ecrireBrouillon(texte: string) {
    this.brouillon = texte;
    this.publier(false);
  }

  /**
   * Envoie le même message à tous les agents : les Claude le reçoivent tout de suite (glissé dans leur tour s'ils
   * travaillent ; à la fin de la fiche de passation s'ils l'écrivent).
   */
  diffuser(texte: string, jointes: Jointes = {}) {
    this.brouillon = '';
    const enFile: string[] = [];
    for (const a of this.agents) {
      if (a.fiche)
        enFile.push(a.id); // fiche de passation en cours : part dans la nouvelle conversation
      else void this.envoyer(a.id, texte, jointes); // au travail : glissé dans son tour
    }
    if (enFile.length) this.agents = this.agents.map((a) => (enFile.includes(a.id) ? { ...a, aEnvoyer: { texte, jointes } } : a));
    this.publier();
  }

  annulerEnvoi(id: string) {
    this.maj(id, () => ({ aEnvoyer: undefined }));
  }

  /** Ferme la conversation d'un agent : elle reste dans l'historique (sauf si `garder` est faux). */
  fermer(id: string, garder = true) {
    // L'agent principal ne disparaît pas : il repart sur une conversation vide.
    if (id === 'principal') return this.vider(id, garder);
    if (garder) this.enregistrer();
    const ferme = this.agents.find((a) => a.id === id);
    void api.fermerAgent(this.projet, id);
    if (ferme) this.retirerDeLaPause(ferme.numero);
    this.agents = this.agents.filter((a) => a.id !== id);
    if (this.actif === id) this.actif = 'principal';
    this.publier();
  }

  /** Repart sur une conversation vide dans le même agent (/clear) ; l'ancienne reste dans l'historique. */
  vider(id: string, garder = true) {
    if (garder) this.enregistrer();
    void api.fermerAgent(this.projet, id);
    this.maj(id, () => ({
      elements: [],
      titre: '',
      enCours: false,
      sessionId: null,
      erreur: false,
      conversation: null,
      cree: '',
      chaud: 0,
      contexte: undefined,
      alerteIgnoree: undefined,
      fiche: undefined,
      fourche: undefined,
      fini: undefined,
    }));
  }

  // ---------- Conversation longue / cache froid ----------

  /** Ferme le bandeau ; il revient si la conversation grandit encore, ou quand le cache refroidit. */
  ignorerAlerte(id: string, froid: boolean) {
    this.maj(id, (a) => ({ alerteIgnoree: { tokens: a.contexte?.tokens ?? 0, froid } }));
  }

  /**
   * Repart dans une nouvelle conversation avec une fiche de passation. Cache chaud : l'agent l'écrit lui-même
   * (il connaît tout, et relire coûte peu). Cache froid : Haiku l'écrit depuis le texte (relire coûterait cher).
   */
  async nouvelleAvecFiche(id: string) {
    const a = this.agents.find((x) => x.id === id);
    if (!a || a.fournisseur || a.enCours || a.fiche || enAttente(a) || !a.elements.length) return;
    const froid = !a.sessionId || !a.chaud || Date.now() > a.chaud + dureeCache(a.contexte);
    const derniers = derniersEchanges(a.elements);
    if (!froid) {
      this.maj(id, () => ({ fiche: { par: 'agent', depuis: a.elements.length, derniers } }));
      return this.envoyer(id, CONSIGNE_FICHE, {}, { visible: t('Écris la fiche de passation pour continuer dans une nouvelle conversation.'), fiche: true });
    }
    this.maj(id, () => ({ fiche: { par: 'haiku' } }));
    try {
      const r = await api.redigerFiche(this.projet, transcrire(a.elements));
      await this.finirPassation(id, r.texte, derniers, true);
    } catch (e) {
      this.maj(id, (x) => ({
        fiche: undefined,
        elements: [...x.elements, { k: 'info', id: uid(), texte: t('La fiche n’a pas pu être écrite : {erreur}', { erreur: messageErreur(e) }), erreur: true }],
      }));
    }
  }

  /** Fiche prête : l'ancienne conversation reste dans l'historique, l'agent repart avec la fiche. */
  private async finirPassation(id: string, fiche: string, derniers: string, parHaiku: boolean) {
    const a = this.agents.find((x) => x.id === id);
    if (!a) return;
    if (!fiche.trim()) {
      this.maj(id, (x) => ({
        fiche: undefined,
        elements: [...x.elements, { k: 'info', id: uid(), texte: t('La fiche est vide : la conversation continue ici.'), erreur: true }],
      }));
      return;
    }
    this.enregistrer();
    const nouvelle = nouvelIdConversation();
    let chemin: string | undefined;
    try {
      chemin = await api.ecrireFiche(this.projet, a.conversation ?? nouvelle, fiche);
    } catch {
      /* fiche gardée dans la conversation même si le fichier n'a pas pu être écrit */
    }
    void api.fermerAgent(this.projet, id); // l'ancienne session Claude s'arrête
    const suivant = this.agents.find((x) => x.id === id)?.aEnvoyer;
    this.maj(id, () => ({
      elements: [{ k: 'passation', id: uid(), fiche, derniers, source: a.conversation, titreSource: a.titre, chemin, ...(parHaiku ? { parHaiku } : {}) }],
      titre: t('Suite : {titre}', { titre: titreDeBase(a.titre) || t('conversation') }).slice(0, 60),
      enCours: false,
      sessionId: null,
      erreur: false,
      conversation: nouvelle,
      cree: new Date().toISOString(),
      chaud: 0,
      contexte: undefined,
      alerteIgnoree: undefined,
      fiche: undefined,
      fourche: undefined,
      aEnvoyer: undefined,
    }));
    this.enregistrer();
    // Message diffusé pendant l'écriture de la fiche : il part dans la nouvelle conversation.
    if (suivant) void this.envoyer(id, suivant.texte, suivant.jointes);
  }

  /**
   * « Repartir d'ici » : copie de la conversation coupée après ce message de Claude (fin d'un tour).
   * La session Claude reprend la même copie (le cache reste valable jusqu'à ce point) ; l'original ne change pas.
   */
  repartirIci(id: string, cle: string) {
    const a = this.agents.find((x) => x.id === id);
    if (!a || a.enCours || a.fiche || !a.sessionId) return;
    const i = a.elements.findIndex((x) => x.k === 'texte' && x.cle === cle);
    const el = a.elements[i];
    if (i < 0 || el.k !== 'texte' || !el.uuid) return;
    const fin = a.elements[i + 1]?.k === 'info' ? i + 1 : i;
    this.enregistrer();
    void api.fermerAgent(this.projet, id);
    const elements: Element[] = [
      ...a.elements.slice(0, fin + 1),
      { k: 'info', id: uid(), texte: t('Copie de « {titre} » reprise après ce message. L’original reste dans l’historique.', { titre: a.titre }) },
    ];
    this.maj(id, () => ({
      elements,
      titre: t('{titre} (copie)', { titre: titreDeBase(a.titre) }).slice(0, 60),
      conversation: nouvelIdConversation(),
      cree: new Date().toISOString(),
      fourche: el.uuid,
      erreur: false,
      alerteIgnoree: undefined,
      fiche: undefined,
      contexte: estimerContexte(elements, a.contexte?.modele || a.modele),
    }));
    this.enregistrer();
  }

  /**
   * `visible` : texte affiché à la place de `texte` (la consigne de la fiche) ; `fiche` : demande de fiche.
   * `router` : message tapé dans le chat, soumis au choix automatique (voie rapide ou agent complet, effort) ;
   * `plusEffort` : bouton « + d'effort » (un niveau au-dessus, pour ce message seulement, toujours vers l'agent).
   */
  async envoyer(id: string, texte: string, jointes: Jointes = {}, o: { visible?: string; fiche?: boolean; router?: boolean; plusEffort?: boolean } = {}) {
    const a = this.agents.find((x) => x.id === id);
    if (!a || (a.fiche && !o.fiche)) return;
    // Choix automatique en cours : le message attend sa fin (puis part comme d'habitude).
    if (a.routage) {
      this.apresRoutage.set(id, [...(this.apresRoutage.get(id) ?? []), { texte, jointes, o }]);
      return;
    }
    // Au travail : le message est glissé à Claude entre deux étapes (il le lit dès qu'il peut, sans s'arrêter).
    const pendant = a.enCours;
    if (pendant && (o.fiche || o.visible || /^\/\S/.test(texte))) return; // pas de commande « / » au milieu d'un tour
    this.retirerDeLaPause(a.numero); // un agent en pause qui reçoit un message n'est plus en pause
    // /clear n'existe pas dans une session pilotée par Lupo : on repart nous-mêmes d'une conversation vide.
    const joint = !!(jointes.images?.length || jointes.fichiers?.length || jointes.assets?.length);
    if (/^\/clear\s*$/i.test(texte) && !joint) return this.vider(id);
    if (a.fournisseur) {
      // ChatGPT : pas de voie rapide. Un message glissé pendant un tour garde l'effort de ce tour.
      const dernier = [...a.elements].reverse().find((x): x is Extract<Element, { k: 'user' }> => x.k === 'user' && !x.pendant);
      const precedent = dernier?.route?.effort ?? '';
      if (a.effort || !lirePrefs().routageAuto) return this.envoyerAgent(id, texte, jointes, { ...o, effort: a.effort });
      if (pendant) return this.envoyerAgent(id, texte, jointes, { ...o, effort: precedent });
      const choix = effortChatgpt(texte, { bouton: !!o.visible, jointes: joint, precedent });
      return this.envoyerAgent(id, texte, jointes, { ...o, effort: choix.effort, route: choix.effort ? choix : undefined });
    }
    const auto = !!o.router && lirePrefs().routageAuto && !pendant;
    const passationEnAttente = !a.sessionId && a.elements.some((x) => x.k === 'passation') && !a.elements.some((x) => x.k === 'user');
    if (auto && !o.plusEffort && !joint && !passationEnAttente && !/^\/\S/.test(texte)) return this.router(id, texte);
    // Effort de ce message : celui choisi dans le menu ; sinon (choix automatique) d'après le message ; « + d'effort » monte d'un niveau.
    const effortAuto = auto && !a.effort ? effortDe(texte) : '';
    const effort = o.plusEffort ? effortAuDessus(a.effort || effortAuto) : a.effort || effortAuto;
    const route =
      o.plusEffort ? { effort, raison: 'bouton « + d’effort »', plus: true } : effortAuto ? { effort, raison: 'effort choisi d’après le message' } : undefined;
    return this.envoyerAgent(id, texte, jointes, { ...o, effort, route });
  }

  /** Messages envoyés pendant un choix automatique : partent quand il est fini. */
  private apresRoutage = new Map<string, { texte: string; jointes: Jointes; o: { visible?: string; fiche?: boolean; router?: boolean; plusEffort?: boolean } }[]>();

  private suiteRoutage(id: string) {
    const l = this.apresRoutage.get(id);
    this.apresRoutage.delete(id);
    for (const m of l ?? []) void this.envoyer(id, m.texte, m.jointes, m.o);
  }

  /**
   * Choix automatique : la bulle s'affiche tout de suite, puis le processus principal classe le message
   * (règles, Haiku si flou). Discussion → réponse rapide (hors de la session de l'agent, cache intact) ;
   * sinon (ou si la voie rapide passe la main) → l'agent complet, avec l'effort choisi.
   */
  private async router(id: string, texte: string) {
    const a = this.agents.find((x) => x.id === id);
    if (!a) return;
    const idBulle = uid();
    this.maj(id, (x) => ({
      enCours: true,
      routage: true,
      erreur: false,
      debut: Date.now(),
      titre: x.titre || texte.split('\n')[0].slice(0, 60),
      conversation: x.conversation ?? nouvelIdConversation(),
      cree: x.cree || new Date().toISOString(),
      elements: [...x.elements, { k: 'user', id: idBulle, texte }],
    }));
    this.enregistrer();
    let r: ResultatRoutage;
    try {
      r = await api.routerMessage(this.projet, id, { texte, historique: historiqueRecent(a.elements), jointes: false, dernierAgent: dernierTexteAgent(a.elements) });
    } catch {
      // Arrêté (bouton Stop : déjà affiché) ou routage en panne : dans le doute, l'agent complet.
      r = { route: { voie: 'agent', effort: '', source: 'regles', raison: 'choix automatique impossible : agent complet' }, coutUsd: 0 };
    }
    if (!this.agents.find((x) => x.id === id)?.routage) return; // arrêté pendant le choix
    if (r.reponse) {
      const { texte: reponse, modele } = r.reponse;
      this.maj(id, (x) => ({
        enCours: false,
        routage: false,
        fini: true,
        elements: [...x.elements, { k: 'rapide', id: uid(), question: texte, texte: reponse, modele, coutUsd: r.coutUsd, raison: r.route.raison }],
      }));
      this.enregistrer();
      return this.suiteRoutage(id);
    }
    const effort = a.effort || r.route.effort;
    const route = { effort: a.effort ? '' : r.route.effort, raison: r.route.raison };
    this.maj(id, (x) => ({ routage: false, elements: x.elements.map((e) => (e.k === 'user' && e.id === idBulle ? { ...e, route } : e)) }));
    await this.envoyerAgent(id, texte, {}, { dejaAffiche: true, effort });
    this.suiteRoutage(id);
  }

  /** « Passer à l'agent complet » sous une réponse rapide : la même question part à l'agent (noté comme correction des règles). */
  passerAgent(id: string, rapide: string) {
    const a = this.agents.find((x) => x.id === id);
    const el = a?.elements.find((x): x is Extract<Element, { k: 'rapide' }> => x.k === 'rapide' && x.id === rapide);
    if (!a || !el || el.corrige || a.enCours || a.fiche) return;
    void api.noterCorrectionRoutage(el.question).catch(() => {});
    this.els(id, (l) => l.map((x) => (x.k === 'rapide' && x.id === rapide ? { ...x, corrige: true } : x)));
    void this.envoyerAgent(id, el.question, {}, { dejaAffiche: true, effort: a.effort || effortDe(el.question) });
  }

  /** Envoi à la session Claude de l'agent. `dejaAffiche` : la bulle de l'utilisateur est déjà dans le chat (choix automatique). */
  private async envoyerAgent(
    id: string,
    texte: string,
    jointes: Jointes,
    o: { visible?: string; fiche?: boolean; dejaAffiche?: boolean; effort: string; route?: { effort: string; raison: string; plus?: boolean } },
  ) {
    const a = this.agents.find((x) => x.id === id);
    if (!a) return;
    const pendant = a.enCours && !o.dejaAffiche;
    const images = jointes.images ?? [];
    const assets = jointes.assets ?? [];
    const fichiers = jointes.fichiers ?? [];
    // Les fichiers non image sont donnés à Claude par leur chemin (il les lit lui-même).
    let pourClaude = fichiers.length ? `${texte}\n\nFichiers joints (à lire si utile) :\n${fichiers.map((f) => `- ${f}`).join('\n')}` : texte;
    if (assets.length) pourClaude += `\n\n${texteAssets(assets)}`;
    const affiches = [...fichiers, ...assets.map((a) => a.chemin)];
    // Nouvelle conversation qui reprend une autre : la fiche part avec le premier message.
    const p = a.elements.find((x): x is Extract<Element, { k: 'passation' }> => x.k === 'passation');
    if (p && !a.sessionId && !a.elements.some((x) => x.k === 'user'))
      pourClaude =
        `Cette conversation reprend un travail commencé dans une conversation précédente (« ${p.titreSource} »). ` +
        `Voici sa fiche de passation${p.chemin ? ` (aussi enregistrée dans ${p.chemin})` : ''} :\n\n${p.fiche}\n\n` +
        (p.derniers ? `Derniers échanges de la conversation précédente, tels quels :\n\n${p.derniers}\n\n` : '') +
        `---\nNouveau message de l'utilisateur :\n${pourClaude}`;
    // Réponses rapides données entre-temps (hors de sa session) : l'agent les reçoit pour suivre la conversation.
    const rapides = a.elements.filter((x): x is Extract<Element, { k: 'rapide' }> => x.k === 'rapide' && !x.transmis && !x.corrige);
    if (rapides.length)
      pourClaude =
        `Réponses rapides données à l'utilisateur par Lupo hors de ta session (questions générales, modèle léger sans outils), pour que tu suives la conversation :\n` +
        rapides.map((r) => `- Question : ${r.question.slice(0, 1500)}\n  Réponse : ${r.texte.slice(0, 3000)}`).join('\n') +
        `\n\n---\nMessage de l'utilisateur :\n${pourClaude}`;
    const titre = o.visible ?? (texte || (images.length ? 'Image jointe' : assets.length ? assets[0].nom : 'Fichier joint'));
    this.maj(id, (x) => ({
      ...(pendant ? {} : { enCours: true, erreur: false, debut: Date.now() }),
      titre: x.titre || titre.split('\n')[0].slice(0, 60),
      conversation: x.conversation ?? nouvelIdConversation(),
      cree: x.cree || new Date().toISOString(),
      elements: [
        ...(rapides.length ? x.elements.map((e) => (e.k === 'rapide' && rapides.some((r) => r.id === e.id) ? { ...e, transmis: true } : e)) : x.elements),
        ...(o.dejaAffiche
          ? []
          : [
              {
                k: 'user' as const,
                id: uid(),
                texte: o.visible ?? texte,
                ...(o.fiche ? { fiche: true } : {}),
                ...(pendant ? { pendant: true } : {}),
                ...(images.length ? { images: images.map((im) => `data:${im.media};base64,${im.donnees}`) } : {}),
                ...(affiches.length ? { fichiers: affiches } : {}),
                ...(o.route ? { route: o.route } : {}),
              },
            ]),
      ],
    }));
    this.enregistrer();
    try {
      if (a.fournisseur === 'chatgpt') {
        await api.envoyerChatgpt(this.projet, id, pourClaude, {
          modele: a.modele,
          effort: o.effort,
          reprendre: a.sessionId ?? undefined,
          images: images.length ? images : undefined,
          role: this.texteRole(a),
        });
        return;
      }
      // sessionId : reprise de la conversation si aucune session Claude ne tourne pour cet agent
      // (après un relancement de Lupo ou une conversation rouverte) ; ignoré sinon.
      // fourche : « Repartir d'ici » (copie coupée à ce message), seulement à la création de la session.
      await api.envoyerClaude(
        this.projet,
        id,
        pourClaude,
        a.mode,
        a.modele,
        a.sessionId ?? undefined,
        o.effort,
        images.length ? images : undefined,
        this.texteRole(a),
        a.fourche,
      );
    } catch (e) {
      this.maj(id, (x) => ({
        ...(pendant ? {} : { enCours: false, erreur: true }),
        fiche: o.fiche ? undefined : x.fiche,
        elements: [...x.elements, { k: 'info', id: uid(), texte: messageErreur(e), erreur: true }],
      }));
    }
  }

  interrompre(id: string) {
    const a = this.agents.find((x) => x.id === id);
    if (a?.routage) {
      // Pendant le choix automatique : rien n'est encore parti à l'agent.
      void api.annulerRoutage(this.projet, id).catch(() => {});
      this.maj(id, (x) => ({ enCours: false, routage: false, elements: [...x.elements, { k: 'info', id: uid(), texte: t('Arrêté avant la réponse') }] }));
      this.enregistrer();
      return this.suiteRoutage(id);
    }
    void (a?.fournisseur === 'chatgpt' ? api.interrompreChatgpt(this.projet, id) : api.interrompreClaude(this.projet, id));
  }

  toutArreter() {
    for (const a of this.agents) if (a.enCours) this.interrompre(a.id);
  }

  changerMode(id: string, mode: ModePermission) {
    this.maj(id, () => ({ mode }));
    void api.changerMode(this.projet, id, mode);
  }

  /** Refusé par Claude (ex. modèle réservé aux crédits d'utilisation) : le menu revient au choix d'avant + une ligne. */
  private refusReglage(id: string, retour: Partial<Agent>, e: unknown) {
    const brut = String((e as Error)?.message ?? e);
    const texte = /usage credits/i.test(brut)
      ? t('Ce modèle demande des crédits d’utilisation en plus de l’abonnement : le modèle n’a pas changé.')
      : t('Réglage refusé : {erreur}', { erreur: messageErreur(e) });
    this.maj(id, (x) => ({ ...retour, elements: [...x.elements, { k: 'info', id: uid(), texte, erreur: true }] }));
  }

  changerModele(id: string, modele: string) {
    const a = this.agents.find((x) => x.id === id);
    const avant = a?.modele ?? '';
    this.maj(id, () => ({ modele }));
    // ChatGPT : pris au prochain message, et gardé pour ses prochaines fenêtres.
    if (a?.fournisseur) return localStorage.setItem(CLE_MODELE_CHATGPT, modele);
    api
      .changerModele(this.projet, id, modele)
      .then(() => {
        // Dernier modèle choisi = modèle des prochaines fenêtres (tous projets, aussi au prochain lancement).
        this.modeleDefaut = modele;
        void api.ecrireReglages({ modele }).catch(() => {});
      })
      .catch((e) => this.refusReglage(id, { modele: avant }, e));
  }

  changerEffort(id: string, effort: string) {
    const a = this.agents.find((x) => x.id === id);
    const avant = a?.effort ?? '';
    this.maj(id, () => ({ effort }));
    if (a?.fournisseur) return; // ChatGPT : pris au prochain message
    api.changerEffort(this.projet, id, effort).catch((e) => this.refusReglage(id, { effort: avant }, e));
  }

  repondrePermission(id: string, demande: string, decision: 'autoriser' | 'autoriserSession' | 'refuser') {
    api.repondrePermission(this.projet, id, { demande, decision });
    const statut = decision === 'refuser' ? 'Refusé' : decision === 'autoriserSession' ? 'Autorisé pour la session' : 'Autorisé';
    this.els(id, (l) => l.map((x) => (x.k === 'permission' && x.demande === demande ? { ...x, statut } : x)));
  }

  repondreQuestion(id: string, demande: string, reponses: Record<string, string>) {
    api.repondrePermission(this.projet, id, { demande, decision: 'repondre', reponses });
    this.els(id, (l) => l.map((x) => (x.k === 'question' && x.demande === demande ? { ...x, statut: Object.values(reponses).join(' · ') } : x)));
  }

  choisir(id: string, demande: string, index: number | null) {
    api.repondrePermission(this.projet, id, { demande, decision: 'choisir', index });
    this.els(id, (l) =>
      l.map((x) => (x.k === 'choix' && x.demande === demande ? { ...x, statut: index === null ? 'Une autre, s’il te plaît' : x.options[index].nom } : x)),
    );
  }

  repondreExemple(id: string, demande: string, exemple: string | null, mode: ModeExemple, details?: string, style?: ChoixStyle3D) {
    api.repondrePermission(this.projet, id, { demande, decision: 'exemple', exemple, mode, details, style });
    fermerMaquette(demande);
    this.els(id, (l) =>
      l.map((x) => {
        if (x.k !== 'exemples' || x.demande !== demande) return x;
        const nom = [...x.duGenre, ...x.autres].find((o) => o.id === exemple)?.nom;
        const quoi =
          mode === 'maquette'
            ? 'Suivre la maquette'
            : mode === 'aucun' || !nom
            ? 'Aucun exemple : créer de zéro'
            : `${mode === 'copier' ? 'Copier' : mode === 'modifier' ? 'Modifier' : 'Réutiliser la base de'} « ${nom} »`;
        const st = style
          ? style.garderExemple && nom
            ? 'style de l’exemple'
            : `style ${NOMS_STYLES_3D[style.style]}${style.ceModele ? ' (ce modèle)' : ''}`
          : '';
        return { ...x, statut: [quoi, details?.trim(), st].filter(Boolean).join(' · ') };
      }),
    );
  }

  repondreDa(id: string, demande: string, r: { forme: Style3D; theme: string; palette: string[]; ambiance: string; ecarts: string }) {
    api.repondrePermission(this.projet, id, { demande, decision: 'da', ...r });
    const statut = [`${NOMS_STYLES_3D[r.forme]} · ${r.theme}`, r.ecarts.trim() && `${t('écarts')} : ${r.ecarts.trim()}`].filter(Boolean).join(' · ');
    this.els(id, (l) => l.map((x) => (x.k === 'da' && x.demande === demande ? { ...x, statut, palette: r.palette } : x)));
  }

  recevoir(id: string, ev: EvenementClaude) {
    const agent = this.agents.find((a) => a.id === id);
    if (!agent) return;
    const titre = `Agent ${agent.numero} · ${nomDe(this.projet)}`;
    // Fin du tour d'un agent interrompu par la Pause : ce n'est pas une erreur, on note « En pause ».
    if ((ev.t === 'fin' || ev.t === 'erreur' || ev.t === 'arrete') && this.arretesPourPause.delete(id)) {
      if (agent.enCours && !agent.fournisseur)
        void api.creerVersion(this.projet, `${agent.titre || 'Travail de l’agent'} (mis en pause)`, `Claude #${agent.numero}`, 'agent').catch(() => {});
      const sessionId = ev.t === 'fin' ? ev.sessionId : undefined;
      this.maj(id, (a) => ({
        enCours: false,
        erreur: false,
        fiche: a.fiche?.par === 'agent' ? undefined : a.fiche,
        chaud: a.sessionId || sessionId ? Date.now() : a.chaud,
        sessionId: sessionId || a.sessionId,
        elements: [...a.elements, { k: 'info', id: uid(), texte: TEXTE_PAUSE, reprise: true, pause: true }],
      }));
      return this.enregistrer();
    }
    const prevenir = (texte: string) => notifier(titre, texte, this.projet, id, () => this.activer(id));
    if (ev.t === 'permission' || ev.t === 'question' || ev.t === 'choix' || ev.t === 'exemples' || ev.t === 'da') prevenir(t('Attend ta réponse.'));
    else if (ev.t === 'validation') prevenir(t('« {nom} » attend ta validation.', { nom: ev.nom }));
    else if (ev.t === 'fin' && !ev.suite) prevenir(ev.erreur ? t('S’est arrêté sur une erreur.') : t('A terminé.'));
    // Fin d'un tour : version du projet nommée d'après la demande (rien n'est créé si aucun fichier n'a changé).
    // ChatGPT ne modifie rien : une version à son nom prendrait le travail d'un autre agent.
    if ((ev.t === 'fin' || ev.t === 'erreur' || ev.t === 'arrete') && agent.enCours && !agent.fournisseur) {
      const demande = [...agent.elements].reverse().find((x): x is Extract<Element, { k: 'user' }> => x.k === 'user');
      const texte = demande?.texte.split('\n').find((l) => l.trim()) ?? agent.titre;
      void api.creerVersion(this.projet, texte || 'Travail de l’agent', `Claude #${agent.numero}`, 'agent').catch(() => {});
    }
    if (agent.fournisseur === 'chatgpt' && (ev.t === 'fin' || ev.t === 'erreur' || ev.t === 'arrete')) relireQuotaChatgpt();
    switch (ev.t) {
      case 'init':
        // Une copie (« Repartir d'ici ») a maintenant sa propre session : la fourche a servi.
        return this.maj(id, (a) => ({ sessionId: ev.sessionId, commandes: ev.commandes ?? a.commandes, fourche: undefined }));
      case 'quota':
        noterQuotaChatgpt(ev.fenetres);
        return this.maj(id, () => ({ quota: ev.fenetres }));
      case 'contexte':
        // Mesure d'une session déjà remplacée (fiche de passation, conversation vidée) : ignorée.
        if (!agent.sessionId) return;
        return this.maj(id, () => ({ contexte: ev.contexte }));
      case 'compacte':
        return this.maj(id, (a) => ({
          alerteIgnoree: undefined,
          elements: [
            ...a.elements,
            {
              k: 'info',
              id: uid(),
              texte: t(
                ev.auto
                  ? 'Claude a résumé la conversation tout seul (elle faisait {n} tokens) : des détails ont pu être perdus.'
                  : 'Conversation résumée (elle faisait {n} tokens).',
                { n: ev.avant.toLocaleString() },
              ),
            },
          ],
        }));
      case 'repere':
        return this.els(id, (l) => l.map((x) => (x.k === 'texte' && x.cle.startsWith(`${ev.message}:`) ? { ...x, uuid: ev.uuid } : x)));
      case 'commandes':
        return this.maj(id, () => ({
          commandes: ev.liste.map((c) => c.nom),
          descriptions: Object.fromEntries(ev.liste.map((c) => [c.nom, c.description])),
        }));
      case 'texteDebut':
        return this.els(id, (l) => [...l, { k: 'texte', cle: ev.cle, texte: '' }]);
      case 'delta':
        return this.els(id, (l) => l.map((x) => (x.k === 'texte' && x.cle === ev.cle ? { ...x, texte: x.texte + ev.texte } : x)));
      case 'texteComplet':
        return this.els(id, (l) => [...l, { k: 'texte', cle: ev.cle, texte: ev.texte }]);
      case 'outil':
        return this.els(id, (l) => [...l, { k: 'outil', id: ev.id, nom: ev.nom, entree: ev.entree }]);
      case 'resultat':
        return this.els(id, (l) =>
          l.map((x) => (x.k === 'outil' && x.id === ev.id ? { ...x, resultat: ev.contenu, erreur: ev.erreur, progres: undefined } : x)),
        );
      case 'progression': {
        // Dernier outil encore en cours (une génération Meshy…).
        let dernier = -1;
        agent.elements.forEach((x, i) => x.k === 'outil' && x.resultat === undefined && (dernier = i));
        if (dernier < 0) return;
        return this.els(id, (l) => l.map((x, i) => (i === dernier && x.k === 'outil' ? { ...x, progres: ev.texte } : x)));
      }
      case 'permission':
        return this.els(id, (l) => [...l, { k: 'permission', demande: ev.demande, outil: ev.outil, entree: ev.entree, sessionPossible: ev.sessionPossible }]);
      case 'question':
        return this.els(id, (l) => [...l, { k: 'question', demande: ev.demande, questions: ev.questions }]);
      case 'choix':
        return this.els(id, (l) => [...l, { k: 'choix', demande: ev.demande, question: ev.question, options: ev.options }]);
      case 'exemples':
        return this.els(id, (l) => [
          ...l,
          {
            k: 'exemples',
            demande: ev.demande,
            type: ev.type,
            objet: ev.objet,
            genre: ev.genre,
            duGenre: ev.duGenre,
            autres: ev.autres,
            style: ev.style,
            styles: ev.styles,
            maquette: ev.maquette,
          },
        ]);
      case 'da':
        return this.els(id, (l) => [...l, { k: 'da', demande: ev.demande, pour: ev.pour, da: ev.da, proposition: ev.proposition, styles: ev.styles }]);
      case 'validation':
        return this.els(id, (l) => [
          ...l,
          { k: 'validation', demande: ev.demande, asset: ev.asset, revision: ev.revision, nom: ev.nom, type: ev.type, message: ev.message, image: ev.image, ecran: ev.ecran },
        ]);
      case 'validationRepondue':
        return this.els(id, (l) => l.map((x) => (x.k === 'validation' && x.demande === ev.demande ? { ...x, statut: ev.statut } : x)));
      case 'demandeFermee':
        fermerMaquette(ev.demande);
        return this.els(id, (l) => l.map((x) => (estDemande(x) && x.demande === ev.demande && !x.statut ? { ...x, statut: 'Annulé' } : x)));
      case 'fin': {
        const s = Math.round(ev.dureeMs / 1000);
        const cout = this.parCle && ev.coutUsd > 0 ? ` · ${ev.coutUsd.toFixed(3)} $` : '';
        const info: Element = ev.erreur
          ? { k: 'info', id: uid(), texte: ev.erreur, erreur: true }
          : { k: 'info', id: uid(), texte: `${t(ev.arrete ? 'Arrêté après {s} s' : 'Terminé en {s} s', { s })}${cout}` };
        // Un message envoyé pendant ce tour n'a pas pu y être glissé : Claude enchaîne tout de suite avec lui.
        if (ev.suite) {
          this.maj(id, (a) => ({ debut: Date.now(), chaud: Date.now(), sessionId: ev.sessionId || a.sessionId, elements: [...a.elements, info] }));
          this.enregistrer();
          return;
        }
        this.maj(id, (a) => ({
          enCours: false,
          chaud: Date.now(),
          erreur: !!ev.erreur,
          sessionId: ev.sessionId || a.sessionId,
          elements: [...a.elements, info],
        }));
        this.enregistrer();
        // Fin du tour où l'agent écrivait sa fiche de passation : on repart avec elle.
        const f = this.agents.find((a) => a.id === id)?.fiche;
        if (f?.par === 'agent') {
          if (ev.erreur || ev.arrete) this.maj(id, () => ({ fiche: undefined }));
          else {
            const l = this.agents.find((a) => a.id === id)?.elements ?? [];
            const fiche = l
              .slice(f.depuis)
              .flatMap((x) => (x.k === 'texte' ? [x.texte] : []))
              .join('\n\n');
            void this.finirPassation(id, fiche, f.derniers, false);
            return;
          }
        }
        if (!ev.erreur && !ev.arrete) this.maj(id, () => ({ fini: true }));
        // Message diffusé pendant ce tour : il part maintenant.
        const suivant = this.agents.find((a) => a.id === id)?.aEnvoyer;
        if (suivant) {
          this.maj(id, () => ({ aEnvoyer: undefined }));
          void this.envoyer(id, suivant.texte, suivant.jointes);
        }
        return;
      }
      case 'erreur':
        this.maj(id, (a) => ({
          enCours: false,
          erreur: true,
          fiche: a.fiche?.par === 'agent' ? undefined : a.fiche,
          elements: [...a.elements, { k: 'info', id: uid(), texte: ev.message, erreur: true }],
        }));
        return this.enregistrer();
      case 'arrete':
        this.maj(id, (a) => ({ enCours: false, chaud: a.sessionId ? Date.now() : a.chaud, fiche: a.fiche?.par === 'agent' ? undefined : a.fiche }));
        return this.enregistrer();
    }
  }
}

/** Un magasin par projet ouvert (clé = chemin du projet). */
const magasins = new Map<string, Magasin>();
api.surClaude((projet, agent, ev) => magasins.get(projet)?.recevoir(agent, ev));

/** Écrit l'historique de tous les projets (avant de quitter Lupo). */
export function toutEnregistrer() {
  for (const m of magasins.values()) m.enregistrer();
}
window.addEventListener('beforeunload', toutEnregistrer);

/** Agents qui travaillent encore, tous projets confondus (avant de quitter Lupo). */
export function agentsAuTravail(): { projet: string; numero: number; nom: string; attente: boolean }[] {
  const l: ReturnType<typeof agentsAuTravail> = [];
  for (const m of magasins.values()) for (const a of m.agents) if (a.enCours) l.push({ projet: m.projet, numero: a.numero, nom: nomAgent(a), attente: enAttente(a) });
  return l;
}

/** Met en pause les agents de tous les projets (« Mettre en pause et quitter ») ; renvoie leur nombre. */
export function toutMettreEnPause(): number {
  let n = 0;
  for (const m of magasins.values()) n += m.mettreEnPause();
  return n;
}

export function magasinDe(projet: string): Magasin {
  let m = magasins.get(projet);
  if (!m) magasins.set(projet, (m = new Magasin(projet)));
  return m;
}
// Pour les scripts du mode test (LOGICIEL_SCRIPT), comme window.__monaco.
(window as unknown as { __lupoMagasin?: typeof magasinDe }).__lupoMagasin = magasinDe;

/** Vrai si les agents du projet sont déjà chargés (ne jamais appeler `magasinDe` sur un projet fermé : il se chargerait vide). */
export const magasinCharge = (projet: string) => magasins.has(projet);

/** Projet fermé : on oublie ses agents (le processus principal les a déjà arrêtés). */
export function oublierMagasin(projet: string) {
  magasins.get(projet)?.enregistrer();
  magasins.delete(projet);
}

/** Chemin du projet affiché par la vue (fourni par `Espace`). */
export const ProjetContexte = createContext('');

export function useMagasin(): Magasin {
  return magasinDe(useContext(ProjetContexte));
}

/** Agents d'un projet : celui du contexte, ou celui donné (onglets de la barre de titre). */
export function useAgents(projet?: string) {
  const ctx = useContext(ProjetContexte);
  const m = magasinDe(projet ?? ctx);
  return useSyncExternalStore(m.abonner, m.lire);
}

export function useAgent(id: string): Agent | undefined {
  return useAgents().agents.find((a) => a.id === id);
}
