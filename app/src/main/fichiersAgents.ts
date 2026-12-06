import * as path from 'node:path';

/**
 * Fichiers en cours de modification par chaque agent (plusieurs agents dans le même projet).
 * Noté à chaque outil d'écriture (Edit, Write…), oublié à la fin du tour de l'agent.
 * Au message suivant d'un AUTRE agent, Lupo lui glisse la liste pour qu'il ne touche pas à ces fichiers.
 * (Claude Code refuse déjà une modification sur un fichier changé depuis sa lecture : ceci évite d'en arriver là.)
 */

const OUTILS_ECRITURE = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const OUBLI_MS = 30 * 60_000; // agent bloqué ou fermé sans fin de tour : on ne le garde pas indéfiniment
const MAX_LISTES = 15;

/** projet → agent → (chemin relatif → dernière écriture). */
const parProjet = new Map<string, Map<string, Map<string, number>>>();
const cle = (projet: string) => path.resolve(projet).toLowerCase();

export function noterOutilFichier(projet: string, agent: string, outil: string, entree: Record<string, unknown>): void {
  if (!OUTILS_ECRITURE.has(outil)) return;
  const brut = entree.file_path ?? entree.notebook_path;
  if (typeof brut !== 'string' || !brut) return;
  const rel = path.relative(projet, path.resolve(projet, brut));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return; // hors du projet
  let agents = parProjet.get(cle(projet));
  if (!agents) parProjet.set(cle(projet), (agents = new Map()));
  let fichiers = agents.get(agent);
  if (!fichiers) agents.set(agent, (fichiers = new Map()));
  fichiers.set(rel.split(path.sep).join('/'), Date.now());
}

/** Fin du tour (ou agent fermé) : ses fichiers sont libres. */
export function oublierFichiersAgent(projet: string, agent: string): void {
  const agents = parProjet.get(cle(projet));
  agents?.delete(agent);
  if (agents && !agents.size) parProjet.delete(cle(projet));
}

/** Texte à glisser avant le message d'un agent : fichiers que les AUTRES agents modifient en ce moment (vide sinon). */
export function fichiersDesAutres(projet: string, agent: string, nom: (agent: string) => string): string {
  const agents = parProjet.get(cle(projet));
  if (!agents) return '';
  const lignes: string[] = [];
  const maintenant = Date.now();
  for (const [autre, fichiers] of agents) {
    if (autre === agent) continue;
    for (const [f, quand] of fichiers) if (maintenant - quand > OUBLI_MS) fichiers.delete(f);
    if (!fichiers.size) continue;
    const liste = [...fichiers.keys()];
    lignes.push(`- ${nom(autre)} : ${liste.slice(0, MAX_LISTES).join(', ')}${liste.length > MAX_LISTES ? ` (+${liste.length - MAX_LISTES})` : ''}`);
  }
  if (!lignes.length) return '';
  return (
    `[Lupo — d'autres agents travaillent en ce moment dans ce projet et modifient ces fichiers :\n${lignes.join('\n')}\n` +
    `Ne modifie pas ces fichiers tant qu'ils travaillent. Si tu en as vraiment besoin, dis-le à l'utilisateur (quel fichier, pourquoi) au lieu de le faire, ou relis le fichier juste avant de le changer.]\n\n`
  );
}
