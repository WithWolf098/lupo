import fs from 'node:fs';
import path from 'node:path';
import type { ApercuAgent, Conversation, ConversationsOuvertes, InfoConversation } from '../shared/api';
import { lireJson } from './fichiersJson';

/**
 * Historique des conversations des agents d'un projet :
 * `<projet>/.logiciel/conversations/<id>.json` (une conversation par fichier)
 * et `<projet>/.logiciel/conversations-ouvertes.json` (agents ouverts au dernier lancement).
 */
const dossier = (projet: string) => path.join(projet, '.logiciel', 'conversations');
const fichierOuvertes = (projet: string) => path.join(projet, '.logiciel', 'conversations-ouvertes.json');

function fichier(projet: string, id: string): string {
  if (!/^[a-z0-9-]{1,64}$/i.test(String(id))) throw new Error('Identifiant de conversation invalide.');
  return path.join(dossier(projet), `${id}.json`);
}

/** Écrit d'abord dans un fichier temporaire : un fichier à moitié écrit ne remplace jamais le bon. */
function ecrireSur(f: string, texte: string): void {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, texte, 'utf8');
  fs.renameSync(tmp, f);
}

/** Toutes les conversations lisibles du projet (les fichiers abîmés sont ignorés). */
function toutes(projet: string): Conversation[] {
  const d = dossier(projet);
  if (!fs.existsSync(d)) return [];
  const liste: Conversation[] = [];
  for (const nom of fs.readdirSync(d)) {
    if (!nom.endsWith('.json')) continue;
    const c = lireJson<Conversation | null>(path.join(d, nom), null); // fichier abîmé : ignoré
    if (c) liste.push(c);
  }
  return liste.sort((a, b) => (Date.parse(b.modifie) || 0) - (Date.parse(a.modifie) || 0));
}

const info = (c: Conversation): InfoConversation => ({
  id: c.id,
  titre: c.titre || 'Sans titre',
  modifie: c.modifie,
  messages: c.elements.filter((e) => (e as { k?: string }).k === 'user').length,
  ...(c.fournisseur ? { fournisseur: c.fournisseur } : {}),
});

export function listeConversations(projet: string): InfoConversation[] {
  return toutes(projet).map(info);
}

/** Minuscules sans accents, lettre par lettre (même longueur : les positions restent valables). */
const plier = (s: string) =>
  s
    .split('')
    .map((c) => (c.normalize('NFD')[0] ?? c).toLowerCase()[0] ?? c)
    .join('');

/** Textes d'une conversation où chercher : messages de l'utilisateur et réponses de Claude. */
function textes(c: Conversation): string[] {
  const l: string[] = [];
  for (const e of c.elements as { k?: string; texte?: unknown }[])
    if ((e.k === 'user' || e.k === 'texte' || e.k === 'rapide') && typeof e.texte === 'string' && e.texte) l.push(e.texte);
  return l;
}

export function chercherConversations(projet: string, texte: string): InfoConversation[] {
  const mots = plier(String(texte)).split(/\s+/).filter(Boolean);
  if (!mots.length) return listeConversations(projet);
  const resultats: InfoConversation[] = [];
  for (const c of toutes(projet)) {
    const morceaux = textes(c);
    const tout = plier(`${c.titre}\n${morceaux.join('\n')}`);
    if (!mots.every((m) => tout.includes(m))) continue;
    // Extrait : le premier message qui contient un des mots, centré sur ce mot.
    let extrait: string | undefined;
    for (const m of morceaux) {
      if (m.trim() === c.titre.trim()) continue; // le titre est déjà affiché
      const p = plier(m);
      const i = Math.min(...mots.map((x) => p.indexOf(x)).filter((x) => x >= 0));
      if (!Number.isFinite(i)) continue;
      let debut = Math.max(0, i - 35);
      if (debut > 0) {
        const espace = m.indexOf(' ', debut); // on commence sur un mot entier
        if (espace >= 0 && espace < i) debut = espace + 1;
      }
      const fin = Math.min(m.length, debut + 120);
      extrait = `${debut > 0 ? '…' : ''}${m.slice(debut, fin).replace(/\s+/g, ' ').trim()}${fin < m.length ? '…' : ''}`;
      break;
    }
    resultats.push({ ...info(c), extrait });
  }
  return resultats;
}

export function renommerConversation(projet: string, id: string, titre: string): void {
  const t = String(titre).replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!t) throw new Error('Le titre ne peut pas être vide.');
  const c = lireConversation(projet, id);
  ecrireConversation(projet, { ...c, titre: t }); // `modifie` inchangé : la conversation ne remonte pas
}

export function lireConversation(projet: string, id: string): Conversation {
  return JSON.parse(fs.readFileSync(fichier(projet, id), 'utf8')) as Conversation;
}

export function ecrireConversation(projet: string, c: Conversation): void {
  ecrireSur(fichier(projet, c.id), JSON.stringify(c));
}

/** Fiche de passation d'une conversation : `<projet>/.logiciel/passations/<id>.md` (relisible par l'utilisateur). */
export function ecrireFiche(projet: string, id: string, texte: string): string {
  if (!/^[a-z0-9-]{1,64}$/i.test(String(id))) throw new Error('Identifiant de conversation invalide.');
  const f = path.join(projet, '.logiciel', 'passations', `${id}.md`);
  ecrireSur(f, String(texte).slice(0, 200_000));
  return f;
}

export function supprimerConversation(projet: string, id: string): void {
  fs.rmSync(fichier(projet, id), { force: true });
}

/**
 * Nettoyage automatique : efface les conversations sans activité depuis `jours` jours.
 * Celles des agents ouverts (conversations-ouvertes.json) sont toujours gardées. Renvoie le nombre effacé.
 */
export function nettoyerConversations(projet: string, jours: number): number {
  if (!(jours > 0)) return 0;
  const d = dossier(projet);
  if (!fs.existsSync(d)) return 0;
  const gardees = new Set((lireOuvertes(projet)?.agents ?? []).map((a) => a.conversation).filter(Boolean));
  const limite = Date.now() - jours * 86400000;
  let n = 0;
  for (const nom of fs.readdirSync(d)) {
    if (!nom.endsWith('.json')) continue;
    const f = path.join(d, nom);
    try {
      const c = JSON.parse(fs.readFileSync(f, 'utf8')) as Conversation;
      const date = Date.parse(c.modifie) || fs.statSync(f).mtimeMs;
      if (gardees.has(c.id) || date >= limite) continue;
      fs.rmSync(f, { force: true });
      n++;
    } catch {
      // fichier abîmé ou verrouillé : on n'y touche pas
    }
  }
  return n;
}

export function lireOuvertes(projet: string): ConversationsOuvertes | null {
  return lireJson<ConversationsOuvertes | null>(fichierOuvertes(projet), null);
}

/** Agents qui seront rouverts (mêmes règles que `Magasin.charger`), avec le titre de leur conversation. */
export function apercuAgents(projet: string): { agents: ApercuAgent[]; actif: number } {
  const o = lireOuvertes(projet);
  const agents: ApercuAgent[] = [];
  for (const { numero, conversation, type } of o?.agents ?? []) {
    if (!Number.isInteger(numero) || numero < 1 || agents.some((a) => a.numero === numero)) continue;
    if (type && (type !== 'chatgpt' || numero === 1)) continue;
    let titre = '';
    try {
      if (conversation) titre = lireConversation(projet, conversation).titre;
    } catch {
      // conversation supprimée : agent vide
    }
    agents.push({ numero, titre, ...(type ? { fournisseur: type } : {}) });
  }
  if (!agents.some((a) => a.numero === 1)) agents.push({ numero: 1, titre: '' });
  return { agents: agents.sort((a, b) => a.numero - b.numero), actif: o?.actif ?? 1 };
}

export function ecrireOuvertes(projet: string, o: ConversationsOuvertes): void {
  ecrireSur(fichierOuvertes(projet), JSON.stringify(o));
}
