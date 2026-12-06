/**
 * Demande envoyée à un agent depuis l'extérieur d'un projet (ex. Radar → « Faire un plan pour surfer la vague »).
 * Le projet peut ne pas être affiché encore : la demande attend que son Espace la prenne (événement `lupo:demande`).
 */
import { magasinDe, nomAgent, type Agent } from './agents';
import { ajouterAuBrouillon, cleBrouillon } from './brouillons';

/** Où part un texte tout prêt : un agent libre (automatique), une nouvelle conversation, ou un agent précis. */
export type Destination = 'auto' | 'nouvelle' | { agent: string };

/** Agent qui reçoit une demande : un Claude libre sans conversation, sinon celui affiché, sinon un autre libre, sinon un nouveau. */
export function agentPourDemande(projet: string): string {
  const m = magasinDe(projet);
  const libre = (a: Agent) => !a.enCours && !a.fiche;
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
