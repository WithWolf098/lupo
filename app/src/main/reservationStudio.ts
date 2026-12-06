// Réservation de Roblox Studio : un seul agent à la fois pilote Studio (code, playtest, captures),
// les autres attendent leur tour dans une file. Le pilote garde Studio jusqu'à la fin de son tour,
// ou 3 min après sa dernière action dans Studio. Les outils qui ne font que lire (arbre, sortie)
// n'ont pas besoin de réservation.
import path from 'node:path';
import type { ReservationStudio } from '../shared/api';

/** Pilote sans action dans Studio depuis ce temps : Studio passe au suivant. */
const DELAI_INACTIF = 3 * 60_000;
/** Attente maximum d'un agent dans la file avant de lui rendre la main (avec une erreur claire). */
const ATTENTE_MAX = 10 * 60_000;

interface Attente {
  agent: string;
  ok: () => void;
  ko: (e: Error) => void;
  minuterie: NodeJS.Timeout;
}

interface Place {
  projet: string;
  pilote: string | null;
  /** Actions en cours du pilote (plusieurs outils peuvent tourner en même temps). */
  enCours: number;
  /** Fin de tour arrivée pendant une action : libérer dès qu'elle finit. */
  aLiberer: boolean;
  inactif?: NodeJS.Timeout;
  file: Attente[];
}

const places = new Map<string, Place>();
let signaler: (projet: string, e: ReservationStudio) => void = () => {};

const cle = (p: string) => path.resolve(p).toLowerCase();

/** Nom lisible d'un agent pour les messages aux autres agents (« principal » = Claude #1). */
export const nomAgentStudio = (agent: string) => (agent === 'principal' ? 'Claude #1' : /^agent-(\d+)$/.test(agent) ? `Claude #${agent.slice(6)}` : agent);

export function brancherReservation(cb: (projet: string, e: ReservationStudio) => void): void {
  signaler = cb;
}

function placeDe(projet: string): Place {
  const k = cle(projet);
  let p = places.get(k);
  if (!p) {
    p = { projet: path.resolve(projet), pilote: null, enCours: 0, aLiberer: false, file: [] };
    places.set(k, p);
  }
  return p;
}

function etatDe(p: Place): ReservationStudio {
  return { pilote: p.pilote, attente: [...new Set(p.file.map((a) => a.agent))] };
}

export function etatReservation(projet: string): ReservationStudio {
  const p = places.get(cle(projet));
  return p ? etatDe(p) : { pilote: null, attente: [] };
}

const publier = (p: Place) => signaler(p.projet, etatDe(p));

/** Studio passe au premier de la file (ou se libère). */
function passerAuSuivant(p: Place): void {
  clearTimeout(p.inactif);
  p.inactif = undefined;
  p.aLiberer = false;
  p.enCours = 0;
  const suivant = p.file[0]?.agent ?? null;
  p.pilote = suivant;
  if (suivant) {
    // Le même agent peut attendre pour plusieurs outils lancés en même temps.
    for (const a of p.file.filter((x) => x.agent === suivant)) {
      clearTimeout(a.minuterie);
      a.ok();
    }
    p.file = p.file.filter((x) => x.agent !== suivant);
  }
  publier(p);
}

function reserver(p: Place, agent: string): Promise<void> {
  if (p.pilote === null || p.pilote === agent) {
    const change = p.pilote !== agent;
    p.pilote = agent;
    p.aLiberer = false;
    clearTimeout(p.inactif);
    p.inactif = undefined;
    if (change) publier(p);
    return Promise.resolve();
  }
  return new Promise<void>((ok, ko) => {
    const attente: Attente = {
      agent,
      ok,
      ko,
      minuterie: setTimeout(() => {
        p.file = p.file.filter((x) => x !== attente);
        publier(p);
        ko(
          new Error(
            `Studio est occupé par ${p.pilote ? nomAgentStudio(p.pilote) : 'un autre agent'} depuis plus de ${ATTENTE_MAX / 60_000} min. ` +
              `Continue ce que tu peux faire sans Studio et réessaie plus tard.`,
          ),
        );
      }, ATTENTE_MAX),
    };
    p.file.push(attente);
    publier(p);
  });
}

/**
 * Lance une action qui pilote Studio pour cet agent : attend son tour si un autre agent a Studio.
 * Après l'action, l'agent garde Studio (fin de son tour ou 3 min sans action).
 */
export async function avecStudio<T>(projet: string, agent: string, action: () => Promise<T>): Promise<T> {
  const p = placeDe(projet);
  await reserver(p, agent);
  p.enCours++;
  try {
    return await action();
  } finally {
    if (p.pilote === agent) {
      p.enCours = Math.max(0, p.enCours - 1);
      if (p.enCours === 0) {
        if (p.aLiberer) passerAuSuivant(p);
        else {
          clearTimeout(p.inactif);
          p.inactif = setTimeout(() => {
            if (p.pilote === agent && p.enCours === 0) passerAuSuivant(p);
          }, DELAI_INACTIF);
        }
      }
    }
  }
}

/** Fin du tour d'un agent (ou agent fermé / arrêté) : il quitte la file et rend Studio. */
export function libererStudio(projet: string, agent: string): void {
  const p = places.get(cle(projet));
  if (!p) return;
  const siennes = p.file.filter((a) => a.agent === agent);
  if (siennes.length) {
    p.file = p.file.filter((a) => a.agent !== agent);
    for (const a of siennes) {
      clearTimeout(a.minuterie);
      a.ko(new Error('Arrêté avant que Studio soit libre.'));
    }
  }
  if (p.pilote === agent) {
    if (p.enCours > 0)
      p.aLiberer = true; // une action tourne encore (ex. playtest) : à sa fin
    else return passerAuSuivant(p);
  }
  if (siennes.length) publier(p);
}

/** Projet fermé : tous ses agents rendent Studio. */
export function oublierReservation(projet: string): void {
  const p = places.get(cle(projet));
  if (!p) return;
  for (const a of p.file) {
    clearTimeout(a.minuterie);
    a.ko(new Error('Projet fermé.'));
  }
  clearTimeout(p.inactif);
  places.delete(cle(projet));
}
