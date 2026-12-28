/**
 * Demande envoyée à un agent depuis l'extérieur d'un projet (ex. Radar → « Faire un plan pour surfer la vague »).
 * Le projet peut ne pas être affiché encore : la demande attend que son Espace la prenne (événement `lupo:demande`).
 */
import { magasinDe, nomAgent, type Agent } from './agents';
import { ajouterAuBrouillon, cleBrouillon } from './brouillons';
import { t } from './i18n';

/** Où part un texte tout prêt : un Claude libre (automatique), une nouvelle conversation (Claude ou ChatGPT), ou un agent précis. */
export type Destination = 'auto' | 'nouvelle' | 'nouvelleChatgpt' | { agent: string };

/** Agent qui reçoit une demande : un Claude libre sans conversation, sinon celui affiché, sinon un autre libre, sinon un nouveau. */
export function agentPourDemande(projet: string): string {
  const m = magasinDe(projet);
  // Jamais ChatGPT : ces demandes font modifier le jeu, il ne fait que lire.
  const libre = (a: Agent) => !a.fournisseur && !a.enCours && !a.fiche;
  const vide = m.agents.find((a) => libre(a) && !a.elements.some((x) => x.k === 'user'));
  if (vide) return vide.id;
  const affiche = m.agents.find((a) => a.id === m.actif);
  if (affiche && libre(affiche)) return affiche.id;
  return m.agents.find(libre)?.id ?? m.ajouter();
}

/** Agent qui reçoit le texte pour cette destination (un agent fermé entre-temps → choix automatique). */
export function agentPourDestination(projet: string, dest: Destination = 'auto'): string {
  const m = magasinDe(projet);
  if (dest === 'nouvelle') return m.ajouter();
  if (dest === 'nouvelleChatgpt') return m.ajouterChatgpt();
  if (typeof dest === 'object' && m.agents.some((a) => a.id === dest.agent)) return dest.agent;
  return agentPourDemande(projet);
}

/** Envoie le texte à la destination choisie, affiche cet agent et renvoie son id. */
export function confierA(projet: string, texte: string, dest: Destination = 'auto', visible?: string): string {
  const m = magasinDe(projet);
  const id = agentPourDestination(projet, dest);
  m.activer(id);
  void m.envoyer(id, texte, {}, visible ? { visible } : undefined);
  return id;
}

// ---------- Entre Claude et ChatGPT ----------

/** Les demandes des boutons sont écrites pour Claude (skills, corrections) : ChatGPT, qui ne fait que lire, en donne l'analyse et le plan. */
const POUR_CHATGPT = `Cette demande a été écrite pour Claude, qui modifie le jeu. Toi, donne-moi ton avis de conseiller : « Charge lupo:X » veut dire lire_methode X, si tu l'as ; ignore sans le commenter ce qui n'est pas pour toi (fabriquer, coder, choisir_da), et ne prétends pas modifier, fabriquer ou enregistrer quelque chose.
Lis le projet, les chiffres du jeu, le marché ou les vidéos avec tes outils, donne en court ton analyse et ce que tu proposes, puis une demande complète que je pourrai envoyer à Claude (quoi faire, où, valeurs exactes, comment vérifier) : les détails sont dans cette demande, pas répétés avant.

La demande :
{texte}`;

/** Comme `confierA`, pour une demande toute prête d'un bouton : adaptée si elle part à ChatGPT (le chat montre la demande d'origine). */
export function confierDemande(projet: string, texte: string, dest: Destination = 'auto'): string {
  const id = agentPourDestination(projet, dest);
  const a = magasinDe(projet).agents.find((x) => x.id === id);
  if (a?.fournisseur !== 'chatgpt') return confierA(projet, texte, { agent: id });
  // Au travail : le message est glissé dans son tour, sans texte court (refusé à ce moment-là).
  return confierA(projet, t(POUR_CHATGPT, { texte }), { agent: id }, a.enCours ? undefined : texte);
}

const DEMANDE_CRITIQUE = `Critique cette idée : cherche ce qui peut échouer, au lieu de simplement donner ton avis. Regarde d'abord le projet, et les chiffres du jeu ou le marché s'ils aident à juger.
Réponds en court :
1. Les défauts, du plus grave au moins grave : ce qui se passe pour les joueurs, et pourquoi.
2. Ce que tu n'as pas pu vérifier.
3. Ce qu'il faut garder, puis une version améliorée avec des valeurs exactes.
Si l'idée est bonne, dis-le : n'invente pas de défauts.

{question}Réponse de Claude à critiquer :
{texte}`;

const DEMANDE_CLAUDE = `Voici une réponse de ChatGPT, qui conseille sur ce jeu sans pouvoir le modifier. C'est un avis, pas un ordre : vérifie-le dans le vrai projet, dis-moi ce qui te semble faux ou risqué, puis réalise ce qui tient.
S'il propose plusieurs idées au choix, ou si une décision me revient, demande-moi avant de modifier quoi que ce soit.

Réponse de ChatGPT :
{texte}`;

const extrait = (texte: string) => {
  const s = texte.replace(/[#*_`>|]+/g, '').replace(/\s+/g, ' ').trim();
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
};

/** Conversation ChatGPT → l'agent Claude (et sa conversation) dont elle critique l'idée : sa réponse lui revient. */
const origines = new Map<string, { agent: string; conversation: string | null }>();

/** « Critique cette idée » : la réponse d'un agent Claude part à un ChatGPT libre (ou un nouveau). */
export function critiquerIdee(projet: string, claude: Agent, texte: string, question?: string): void {
  const m = magasinDe(projet);
  const libres = m.agents.filter((a) => a.fournisseur === 'chatgpt' && !a.enCours && !a.aEnvoyer);
  const id = (libres.find((a) => a.id === m.actif) ?? libres[0])?.id ?? m.ajouterChatgpt();
  m.activer(id);
  void m.envoyer(
    id,
    t(DEMANDE_CRITIQUE, { question: question ? `${t('Demande de l’utilisateur :')}\n${question.slice(0, 3000)}\n\n` : '', texte: texte.slice(0, 20_000) }),
    {},
    { visible: t('Critique cette idée de {nom} : « {texte} »', { nom: nomAgent(claude), texte: extrait(texte) }) },
  );
  const conversation = m.agents.find((a) => a.id === id)?.conversation;
  if (conversation) origines.set(conversation, { agent: claude.id, conversation: claude.conversation });
}

/** « Envoyer à Claude » : par défaut au Claude dont l'idée vient d'être critiquée, sinon à un agent libre. */
export function envoyerAClaude(projet: string, chatgpt: Agent, texte: string, dest: Destination = 'auto'): void {
  const m = magasinDe(projet);
  const o = chatgpt.conversation ? origines.get(chatgpt.conversation) : undefined;
  const source = o && m.agents.find((a) => a.id === o.agent && a.conversation === o.conversation && !a.enCours && !a.fiche);
  const id = agentPourDestination(projet, dest === 'auto' && source ? { agent: source.id } : dest);
  // Au travail : le message est glissé dans son tour, sans texte court (refusé à ce moment-là).
  const occupe = m.agents.find((a) => a.id === id)?.enCours;
  confierA(projet, t(DEMANDE_CLAUDE, { texte: texte.slice(0, 20_000) }), { agent: id }, occupe ? undefined : t('Réponse de {nom} à réaliser : « {texte} »', { nom: nomAgent(chatgpt), texte: extrait(texte) }));
}

/**
 * Pose le texte dans la saisie de l'agent choisi, sans l'envoyer ni changer de section.
 * Renvoie le nom de l'agent (pour un message de confirmation).
 */
export function deposerDansSaisie(projet: string, texte: string, dest: Destination = 'auto'): string {
  const m = magasinDe(projet);
  const id = agentPourDestination(projet, dest);
  if (m.diffusion) m.ecrireBrouillon(m.brouillon.trim() ? `${m.brouillon.replace(/\s+$/, '')} ${texte}` : texte);
  else ajouterAuBrouillon(cleBrouillon(projet, id), texte);
  const a = m.agents.find((x) => x.id === id);
  return a ? nomAgent(a) : id;
}

const enAttente = new Map<string, { texte: string; dest: Destination }>();

export function demanderAgent(projet: string, texte: string, dest: Destination = 'auto'): void {
  enAttente.set(projet, { texte, dest });
  window.dispatchEvent(new CustomEvent('lupo:demande', { detail: { projet } }));
}

/** Projets dont l'onglet Statistiques doit s'ouvrir (clic sur une notification de baisse). */
const statsAOuvrir = new Set<string>();
/** Onglet du panneau Statistiques demandé (clic sur un rappel du calendrier → « annonces »). */
const ongletsStats = new Map<string, 'chiffres' | 'annonces'>();

export function ouvrirStats(projet: string, onglet?: 'chiffres' | 'annonces'): void {
  statsAOuvrir.add(projet);
  if (onglet) ongletsStats.set(projet, onglet);
  window.dispatchEvent(new CustomEvent('lupo:stats', { detail: { projet } }));
}

export function prendreOuvertureStats(projet: string): boolean {
  return statsAOuvrir.delete(projet);
}

export function prendreOngletStats(projet: string): 'chiffres' | 'annonces' | undefined {
  const o = ongletsStats.get(projet);
  ongletsStats.delete(projet);
  return o;
}

export function prendreDemande(projet: string): { texte: string; dest: Destination } | undefined {
  const x = enAttente.get(projet);
  enAttente.delete(projet);
  return x;
}
