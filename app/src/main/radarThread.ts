import { parentPort, workerData } from 'node:worker_threads';
import { Radar } from './radar';
import { type DonneesThread, type DuThread, METHODES_RADAR, type MonJeu, type VersThread } from './radarClient';

/** Thread du radar : la base, les relevés et les calculs, loin du processus principal (voir `radarClient.ts`). */

const { dossier, ferme } = workerData as DonneesThread;
const port = parentPort!;
const envoyer = (m: DuThread) => port.postMessage(m);
const texte = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Une erreur imprévue est notée sans tuer le radar (comme dans le processus principal).
process.on('uncaughtException', (e) => envoyer({ t: 'journal', message: `Radar : ${texte(e)}` }));
process.on('unhandledRejection', (e) => envoyer({ t: 'journal', message: `Radar : ${texte(e)}` }));

let radar: Radar | null = null;
let illisible = '';
try {
  radar = new Radar(
    dossier,
    (etat) => envoyer({ t: 'etat', etat }),
    (message) => envoyer({ t: 'journal', message }),
    (alertes) => envoyer({ t: 'alertes', alertes }),
    (recap) => envoyer({ t: 'recap', recap }),
  );
  envoyer({ t: 'etat', etat: radar.lireEtat() });
} catch (e) {
  illisible = texte(e);
  envoyer({ t: 'illisible', message: illisible });
}

let n = 0;
const demandes = new Map<number, { ok: (j: MonJeu[]) => void; ko: (e: Error) => void }>();
if (radar)
  radar.mesJeux = () =>
    new Promise((ok, ko) => {
      demandes.set(++n, { ok, ko });
      envoyer({ t: 'mesJeux', n });
    });

async function repondre(m: Extract<VersThread, { t: 'appel' }>): Promise<void> {
  try {
    if (!radar) throw new Error(illisible);
    if (!METHODES_RADAR.includes(m.methode)) throw new Error(`Méthode inconnue : ${m.methode}`);
    const f = radar[m.methode] as (...a: unknown[]) => unknown;
    envoyer({ t: 'reponse', n: m.n, valeur: await f.apply(radar, m.args) });
  } catch (e) {
    envoyer({ t: 'reponse', n: m.n, erreur: texte(e) });
  }
}

port.on('message', (m: VersThread) => {
  if (m.t === 'appel') void repondre(m);
  else if (m.t === 'demarrer') radar?.demarrer(m.delai);
  else if (m.t === 'mesJeux') {
    const d = demandes.get(m.n);
    demandes.delete(m.n);
    if (m.jeux) d?.ok(m.jeux);
    else d?.ko(new Error(m.erreur ?? 'projets illisibles'));
  } else {
    radar?.arreter();
    const drapeau = new Int32Array(ferme);
    Atomics.store(drapeau, 0, 1);
    Atomics.notify(drapeau, 0);
    port.close();
  }
});
