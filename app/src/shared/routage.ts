// Routage automatique d'un message tapé dans le chat (phase 4 du plan « Recettes, prompts et routage ») :
// voie « discussion » (réponse rapide d'un modèle léger, sans outils, sans toucher à la session de l'agent)
// ou voie « agent » (l'agent complet, avec un effort adapté). Le modèle de la session ne change jamais (cache gardé).
// D'abord des règles fixes (gratuites, instantanées) ; un cas flou est classé par Haiku ; dans le doute, l'agent.

/** '' = effort par défaut de l'agent (rien n'est forcé). */
export type EffortAuto = '' | 'low' | 'high';
export type VoieMessage = 'agent' | 'discussion';

export interface RouteMessage {
  voie: VoieMessage;
  effort: EffortAuto;
  /** regles = règles fixes ; haiku = cas flou classé par Haiku ; escalade = la voie rapide a passé la main ; force = choix de l'utilisateur. */
  source: 'regles' | 'haiku' | 'escalade' | 'force';
  /** Pourquoi (une ligne, pour l'infobulle et le journal). */
  raison: string;
}

/** Réponse du routage : la route choisie, et la réponse rapide si la voie est « discussion ». */
export interface ResultatRoutage {
  route: RouteMessage;
  reponse?: { texte: string; modele: string };
  /** Classement Haiku + réponse rapide (dollars, prix de l'API). */
  coutUsd: number;
}

/** Bilan du journal de routage (Réglages → Agents). */
export interface BilanRoutage {
  jours: number;
  /** Messages routés. */
  total: number;
  /** Réponses rapides gardées (ni escaladées ni corrigées). */
  rapides: number;
  /** La voie rapide a passé la main à l'agent (ESCALADE). */
  escalades: number;
  /** « Passer à l'agent complet » cliqué sous une réponse rapide. */
  corrections: number;
  /** Messages envoyés à l'agent, et combien avec un effort choisi automatiquement. */
  agent: number;
  effortHaut: number;
  effortBas: number;
  /** Cas flous classés par Haiku. */
  parHaiku: number;
  coutUsd: number;
}

/** Contexte du message pour les règles. */
export interface ContexteRoutage {
  /** Image, fichier ou asset joint. */
  jointes: boolean;
  /** Dernier texte de l'agent (pour savoir s'il attend une réponse). */
  dernierAgent?: string;
}

const sansAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

// Le message commence par un ordre (verbe à l'impératif / à l'infinitif, ou réponse courte à l'agent).
const ORDRE =
  /^(?:(?:alors|ok|bon|maintenant|et|du coup|stp|s'il te plait|please|now|then|so)[\s,]+)*(?:fais|fait|faire|fai|cree|creer|creee|ajoute|ajouter|rajoute|corrige|corriger|repare|reparer|change|changer|modifie|modifier|enleve|enlever|retire|retirer|supprime|supprimer|efface|mets|met|mettre|construis|construire|code|coder|ecris|ecrire|genere|generer|lance|lancer|teste|tester|publie|publier|installe|installer|renomme|renommer|deplace|deplacer|remplace|remplacer|refais|refaire|implemente|continue|continuer|reprends|termine|finis|ameliore|optimise|nettoie|range|branche|relie|verifie|regarde|lis|ouvre|essaie|essaye|utilise|prends|garde|annule|vas-y|vas y|go|ok|oui|non|ouais|nan|d'accord|daccord|parfait|valide|accepte|merci|top|super|genial|nickel|make|create|add|fix|change|remove|delete|build|write|generate|run|test|publish|install|rename|move|replace|implement|continue|redo|improve|check|look|open|try|use|keep|undo|yes|no|yep|nope|sure|thanks|great|perfect|do it|go ahead)\b/;

// Le message parle du projet (son code, sa map, un bug) : il faut lire ou agir → agent.
const PROJET =
  /\b(?:le|la|les|the)\s+(?:jeu|map|projet|lobby|game|project)\b|\b(?:mon|ma|mes|notre|nos|ton|ta|tes|ce|cette|ces)\s+(?:jeu|map|carte|code|script|scripts|fichier|fichiers|projet|interface|ui|menu|boutique|shop|lobby|bouton|ecran|personnage|pet|pets|modele|asset|assets|niveau|monde|place|studio)\b|\b(?:my|our|this)\s+(?:game|map|code|script|scripts|file|files|project|ui|menu|shop|lobby|button|screen|character|pet|pets|model|asset|assets|level|world|place|studio)\b|\b(?:bug|bugs|bugue|erreur|erreurs|error|errors|crash|crashe|plante|marche pas|marche plus|fonctionne pas|fonctionne plus|ne marche|ne fonctionne|doesn'?t work|not working|broken|casse)\b|[\w-]+\.(?:ts|tsx|lua|luau|json|md|png|jpg|glb|fbx|blend|mp3|ogg|wav)\b|(?:[a-z]:)?[\\/][\w.-]+[\\/]/;

// Question générale (explication, conseil) → voie rapide si rien d'autre ne demande l'agent.
const QUESTION =
  /^(?:pourquoi|comment|c'est quoi|c est quoi|qu'est-ce|qu est-ce|quest-ce|quel|quelle|quels|quelles|explique|explique-moi|est-ce que|est-ce qu|combien|que veut dire|que signifie|ca veut dire|a quoi sert|quelle difference|difference entre|vaut-il mieux|il vaut mieux|tu penses|tu conseilles|what|why|how|explain|what's|whats|is it|is there|are there|can i|can you explain|should i|which|difference|tell me about|do you think)\b/;

// Verbe d'action au milieu d'une question (« comment ajouter un bouton ? ») : peut-être une demande déguisée.
const VERBE_ACTION =
  /\b(?:ajouter|ajoute|rajouter|creer|cree|faire|fais|corriger|corrige|reparer|modifier|modifie|changer|change|mettre|mets|supprimer|enlever|retirer|construire|generer|implementer|coder|ecrire|brancher|add|create|make|fix|build|implement|remove|write|generate)\b/;

// Ce qui demande de la réflexion → effort élevé.
const DUR =
  /\b(?:plan|planifie|planifier|architecture|refonte|refais tout|tout le systeme|systeme|bug|bugs|erreur|erreurs|error|crash|plante|marche pas|marche plus|fonctionne pas|ne marche|optimise|optimiser|lag|lent|performance|securite|exploit|anti-?cheat|datastore|sauvegarde|economie|equilibrage|migration|refactor|design|plan out|security|save data|economy|balance)\b/;

// Petite retouche (message court) → effort faible.
const PETIT =
  /\b(?:couleur|color|colour|renomme|rename|texte|text|taille|size|deplace|move|typo|faute|traduis|translate|police|font|marge|margin|arrondi|transparence|opacite|un peu plus|un peu moins|plus grand|plus petit|bigger|smaller)\b/;

/** Effort conseillé pour un message envoyé à l'agent ('' = celui par défaut). */
export function effortDe(texte: string): EffortAuto {
  const s = sansAccents(texte.toLowerCase());
  if (DUR.test(s)) return 'high';
  if (s.length <= 90 && PETIT.test(s)) return 'low';
  return '';
}

// ---------- ChatGPT (conseiller) : pas de voie rapide, seulement l'effort. Son niveau habituel est déjà faible : on monte surtout. ----------

// Pas satisfait, ou veut plus de profondeur → un niveau au-dessus du message précédent.
const INSISTE =
  /\b(?:reflechis|approfondis|approfondir|creuse|creuser|plus en detail|tu te trompes|tu t'es trompe|c'est faux|pas convaincu|pas d'accord|marche toujours pas|think harder|dig deeper|go deeper|you're wrong|that's wrong|not convinced|still not working)\b/;
// Suite courte (« oui », « continue ») → même effort que le message précédent.
const SUITE = /^(?:oui|non|ok|okay|ouais|vas-y|vas y|go|d'accord|parfait|merci|yes|no|sure|thanks|go ahead)\b.{0,30}$|^(?:continue|reprends)\b/;
const BREF = /\b(?:vite fait|en bref|rapidement|en une phrase|en deux mots|reponse courte|briefly|quickly|in short|short answer)\b/;
const DEFINITION =
  /^(?:c'est quoi|c est quoi|qu'est-ce qu'(?:un|une)\b|que veut dire|ca veut dire quoi|que signifie|traduis|what is an?\b|what does .* mean|translate)/;
const CONSEIL_DUR =
  /\b(?:plan|planifie|planifier|architecture|refonte|strategie|feuille de route|roadmap|audit|equilibre|equilibrer|equilibrage|economie|bug|bugs|exploit|securite|datastore|sauvegarde|migration|strategy|balance|balancing|economy|security|save data)\b/;
const CONSEIL =
  /\b(?:analyse|analyser|critique|critiquer|avis|penses|conseil|conseils|conseilles|compare|comparer|idee|idees|propose|ameliore|ameliorer|pourquoi|comment|retention|monetisation|stats|statistiques|joueurs|prix|interface|miniature|erreur|erreurs|lag|marche pas|analyze|review|opinion|think|advice|idea|ideas|suggest|improve|why|how|monetization|players|price|pricing|thumbnail|errors?)\b/;

/**
 * Effort d'un message à ChatGPT ('' = niveau habituel du modèle). Jamais au-dessus d'« élevé » : plus haut = choix de l'utilisateur.
 * `bouton` : demande toute prête (Statistiques, critique d'idée…) ; `precedent` : effort automatique du message d'avant.
 */
export function effortChatgpt(texte: string, o: { bouton?: boolean; jointes?: boolean; precedent?: string } = {}): { effort: 'low' | 'medium' | 'high' | ''; raison: string } {
  if (o.bouton) return { effort: 'medium', raison: 'analyse du jeu' };
  const s = sansAccents(texte.trim().toLowerCase()).replace(/[’`]/g, "'");
  const avant = o.precedent === 'low' || o.precedent === 'medium' || o.precedent === 'high' ? o.precedent : '';
  if (INSISTE.test(s)) return { effort: avant === 'low' ? 'medium' : 'high', raison: 'tu demandes d’aller plus loin' };
  if (SUITE.test(s)) return { effort: avant, raison: 'suite du message précédent' };
  if (BREF.test(s)) return { effort: 'low', raison: 'réponse courte demandée' };
  if (s.length <= 120 && !o.jointes && DEFINITION.test(s) && !PROJET.test(s)) return { effort: 'low', raison: 'question simple' };
  if (CONSEIL_DUR.test(s)) return { effort: 'high', raison: 'sujet qui demande de la réflexion' };
  if (o.jointes || s.length > 300 || CONSEIL.test(s)) return { effort: 'medium', raison: 'analyse ou conseil' };
  return { effort: '', raison: '' };
}

/**
 * Règles fixes. `null` = cas flou (à classer par Haiku).
 * Dans le doute, l'agent : une erreur de route coûte un peu d'argent, pas la qualité.
 */
export function routeParRegles(texte: string, c: ContexteRoutage): RouteMessage | null {
  const brut = texte.trim();
  const s = sansAccents(brut.toLowerCase()).replace(/[’`]/g, "'");
  const agent = (raison: string): RouteMessage => ({ voie: 'agent', effort: effortDe(brut), source: 'regles', raison });
  if (!s) return agent('message vide');
  if (c.jointes) return agent('pièce jointe');
  if (s.startsWith('/')) return agent('commande');
  // L'agent vient de poser une question : la réponse est pour lui.
  if (c.dernierAgent && /\?\s*(?:\*+)?\s*$/.test(c.dernierAgent.trim()) && s.length < 400) return agent('réponse à une question de l’agent');
  if (ORDRE.test(s)) return agent('demande d’action');
  if (PROJET.test(s)) return agent('parle du projet');
  if (brut.length > 600) return agent('message long');
  if (QUESTION.test(s)) {
    // Une question qui contient un ordre (« comment ajouter un bouton ») reste floue : Haiku tranche.
    const milieu = s.replace(QUESTION, '');
    if (VERBE_ACTION.test(milieu)) return null;
    return { voie: 'discussion', effort: '', source: 'regles', raison: 'question générale' };
  }
  return null;
}

/** Niveau d'effort au-dessus (bouton « + d'effort ») ; '' (défaut) → très élevé, pour que le bouton change toujours quelque chose. */
export function effortAuDessus(effort: string): string {
  const l = ['low', 'medium', 'high', 'xhigh', 'max'];
  const i = l.indexOf(effort);
  if (i < 0) return 'xhigh';
  return l[Math.min(l.length - 1, i + 1)];
}

/** Lit la réponse de Haiku (`{"voie":…,"effort":…}`) ; illisible → agent. */
export function lireClassement(texte: string): { voie: VoieMessage; effort: EffortAuto } {
  const m = /\{[\s\S]*\}/.exec(texte);
  try {
    const j = JSON.parse(m?.[0] ?? '') as { voie?: unknown; effort?: unknown };
    const voie: VoieMessage = j.voie === 'discussion' ? 'discussion' : 'agent';
    const effort: EffortAuto = j.effort === 'low' ? 'low' : j.effort === 'high' ? 'high' : '';
    return { voie, effort: voie === 'discussion' ? '' : effort };
  } catch {
    return { voie: 'agent', effort: '' };
  }
}

/** Mot que la voie rapide répond quand il faut l'agent complet. */
export const ESCALADE = 'ESCALADE';
export const estEscalade = (texte: string) => /^\W*ESCALADE\b/i.test(texte.trim()) || texte.trim().length < 2;
