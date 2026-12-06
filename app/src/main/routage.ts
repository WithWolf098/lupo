// Routage automatique des messages du chat (voir shared/routage.ts) : classement des cas flous par Haiku,
// voie rapide (Sonnet ou Haiku sans outils, avec la note « Suivi du jeu » et les derniers échanges),
// journal de chaque route dans userData/routage.jsonl (pour ajuster les règles : escalades, corrections).
// La session de l'agent n'est jamais touchée ici : son cache reste intact.
import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { BilanRoutage, ResultatRoutage, RouteMessage } from '../shared/routage';
import { ESCALADE, estEscalade, lireClassement, routeParRegles } from '../shared/routage';
import { demanderHaiku, demanderSonnet } from './claude';
import { binaireClaude, envClaude } from './compteClaude';
import { daDuProjet } from './da';
import { genreDuProjet } from './inspirations';
import { lireReglagesFichier, prefsDe } from './reglages';
import { suiviPourConsignes } from './suivi';

const fichierJournal = () => path.join(app.getPath('userData'), 'routage.jsonl');
const MAX_LIGNES = 3000;

/** Routages en cours (clé = cleSession) : le bouton Stop les coupe. */
const enCours = new Map<string, AbortController>();

export function annulerRoutage(cle: string): void {
  enCours.get(cle)?.abort();
  enCours.delete(cle);
}

const CONSIGNE_CLASSEMENT = `You route messages typed in Lupo, a desktop app where a Claude agent builds a Roblox game (TypeScript, Roblox Studio, assets).
Two lanes:
- "discussion": a general question or explanation that can be answered WITHOUT looking at the user's project files, Studio, or doing anything (e.g. "what is a RemoteEvent?", "is a pet simulator a good first game?").
- "agent": anything that asks to do, create, change, fix, check or look at something, or that depends on the user's own game, code, map or assets, or continues the agent's work.
When unsure, choose "agent".
For "agent", also pick the effort: "low" for a tiny change (a color, a text, a rename), "high" for planning, architecture, a bug to investigate, security, data saving or economy, "medium" otherwise.
Answer with ONE line of JSON only: {"voie":"discussion"|"agent","effort":"low"|"medium"|"high"}`;

function consigneRapide(projet: string, langue: 'fr' | 'en'): string {
  const da = daDuProjet(projet);
  const genre = genreDuProjet(projet);
  const jeu = [genre && genre !== 'Autre' ? `Genre : ${genre}.` : '', da.theme ? `Thème : ${da.theme}.` : ''].filter(Boolean).join(' ');
  return `Tu es la voie rapide de Lupo, un logiciel où un agent Claude construit un jeu Roblox (code en TypeScript avec roblox-ts, jamais en Luau ; Roblox Studio ; images, modèles 3D et sons faits par des outils).
Tu réponds aux questions générales et aux demandes d'explication, sans outils : tu ne vois PAS les fichiers du projet, ni Studio, et tu ne peux rien faire.
Si répondre demande de lire le code, la map ou les assets de CE jeu, de vérifier quelque chose, de créer, modifier, corriger, générer ou lancer quoi que ce soit, ou si tu n'es pas sûr : réponds exactement « ${ESCALADE} » et rien d'autre (l'agent complet prendra le message).
Sinon : réponse courte et concrète (12 lignes au plus, l'essentiel d'abord), en ${langue === 'en' ? 'anglais' : 'français simple'}, adaptée à Roblox. N'invente rien sur le jeu de l'utilisateur au-delà de ce qui est écrit ici.${jeu ? `\nLe jeu : ${jeu}` : ''}${suiviPourConsignes(projet)}`;
}

/**
 * Route un message : règles fixes, puis Haiku si le cas est flou ; voie rapide si c'est une discussion.
 * `historique` = derniers échanges (texte), `jointes` = image / fichier / asset joint.
 * `forcer` = « Passer à l'agent complet » (journalisé comme correction).
 */
export async function routerMessage(o: {
  cle: string;
  projet: string;
  texte: string;
  historique: string;
  jointes: boolean;
  dernierAgent?: string;
}): Promise<ResultatRoutage> {
  const debut = Date.now();
  annulerRoutage(o.cle);
  const arret = new AbortController();
  enCours.set(o.cle, arret);
  const base = { cwd: o.projet, env: envClaude(), binaire: binaireClaude(), signal: arret.signal };
  let coutUsd = 0;
  try {
    let route = routeParRegles(o.texte, { jointes: o.jointes, dernierAgent: o.dernierAgent });
    if (!route) {
      try {
        const r = await demanderHaiku({
          ...base,
          systeme: CONSIGNE_CLASSEMENT,
          question: `${o.historique ? `Recent conversation (for context):\n${o.historique.slice(-1500)}\n\n` : ''}Message to route:\n${o.texte.slice(0, 2000)}`,
        });
        coutUsd += r.coutUsd;
        const c = lireClassement(r.texte);
        route = { ...c, source: 'haiku', raison: c.voie === 'discussion' ? 'question générale (Haiku)' : 'demande pour l’agent (Haiku)' };
      } catch (e) {
        if (arret.signal.aborted) throw e;
        route = { voie: 'agent', effort: '', source: 'haiku', raison: 'classement impossible : agent par prudence' };
      }
    }
    if (route.voie === 'agent') {
      journaliser({ ...route, texte: o.texte, coutUsd, ms: Date.now() - debut });
      return { route, coutUsd };
    }
    const prefs = prefsDe(lireReglagesFichier());
    const parHaiku = prefs.voieLegere === 'haiku';
    const modele = parHaiku ? 'Haiku 5.5' : 'Sonnet 5.5';
    let texte = '';
    try {
      const r = await (parHaiku ? demanderHaiku : demanderSonnet)({
        ...base,
        systeme: consigneRapide(o.projet, prefs.langue),
        question: `${o.historique ? `Derniers échanges de la conversation :\n${o.historique}\n\n---\n` : ''}Message de l'utilisateur :\n${o.texte}`,
      });
      coutUsd += r.coutUsd;
      texte = r.texte;
    } catch (e) {
      if (arret.signal.aborted) throw e;
      texte = ESCALADE; // voie rapide en panne : l'agent prend le message
    }
    if (estEscalade(texte)) {
      const r: RouteMessage = { voie: 'agent', effort: route.effort, source: 'escalade', raison: 'la voie rapide a passé la main' };
      journaliser({ ...r, texte: o.texte, coutUsd, ms: Date.now() - debut, modele });
      return { route: r, coutUsd };
    }
    journaliser({ ...route, texte: o.texte, coutUsd, ms: Date.now() - debut, modele });
    return { route, reponse: { texte, modele }, coutUsd };
  } finally {
    if (enCours.get(o.cle) === arret) enCours.delete(o.cle);
  }
}

interface LigneJournal extends RouteMessage {
  d: string;
  texte: string;
  coutUsd: number;
  ms?: number;
  modele?: string;
}

function journaliser(l: Omit<LigneJournal, 'd'>): void {
  try {
    const ligne: LigneJournal = { d: new Date().toISOString(), ...l, texte: l.texte.replace(/\s+/g, ' ').slice(0, 160), coutUsd: Math.round(l.coutUsd * 1e5) / 1e5 };
    fs.appendFileSync(fichierJournal(), `${JSON.stringify(ligne)}\n`);
    // De temps en temps, on ne garde que les dernières lignes.
    if (Math.random() < 0.02) {
      const lignes = fs.readFileSync(fichierJournal(), 'utf8').split('\n').filter(Boolean);
      if (lignes.length > MAX_LIGNES) fs.writeFileSync(fichierJournal(), `${lignes.slice(-MAX_LIGNES).join('\n')}\n`);
    }
  } catch {
    /* le journal ne doit jamais bloquer un message */
  }
}

/** « Passer à l'agent complet » sous une réponse rapide : noté comme correction (les règles se trompaient). */
export function noterCorrection(texte: string): void {
  journaliser({ voie: 'agent', effort: '', source: 'force', raison: 'passé à l’agent complet par l’utilisateur', texte, coutUsd: 0 });
}

function lireJournal(): LigneJournal[] {
  try {
    return fs
      .readFileSync(fichierJournal(), 'utf8')
      .split('\n')
      .flatMap((l) => {
        try {
          return l ? [JSON.parse(l) as LigneJournal] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

export function bilanRoutage(jours = 30): BilanRoutage {
  const depuis = Date.now() - jours * 86_400_000;
  const l = lireJournal().filter((x) => Date.parse(x.d) >= depuis);
  const b: BilanRoutage = { jours, total: 0, rapides: 0, escalades: 0, corrections: 0, agent: 0, effortHaut: 0, effortBas: 0, parHaiku: 0, coutUsd: 0 };
  for (const x of l) {
    b.coutUsd += x.coutUsd || 0;
    if (x.source === 'force') {
      b.corrections++;
      b.rapides = Math.max(0, b.rapides - 1);
      continue;
    }
    b.total++;
    if (x.source === 'haiku') b.parHaiku++;
    if (x.source === 'escalade') b.escalades++;
    if (x.voie === 'discussion') b.rapides++;
    else {
      b.agent++;
      if (x.effort === 'high') b.effortHaut++;
      if (x.effort === 'low') b.effortBas++;
    }
  }
  b.coutUsd = Math.round(b.coutUsd * 1000) / 1000;
  return b;
}
