import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AlerteRadar, EtatRadar, RecapRadar } from '../shared/api';
import type { Radar } from './radar';

/**
 * Le radar vu du processus principal : la classe `Radar` tourne dans un thread à part (`radarThread.ts`), sinon chaque
 * lecture ou écriture de sa base (~250 Mo) fige tout Lupo. Ici, seulement des messages. Sans Electron : testable avec Node.
 */

/** Méthodes du radar que le processus principal peut appeler (liste vérifiée aussi dans le thread). */
export const METHODES_RADAR = [
  'liste',
  'lignes',
  'detail',
  'releverMaintenant',
  'mettreEnPause',
  'favoris',
  'basculerFavori',
  'themes',
  'detailTheme',
  'createurs',
  'detailCreateur',
  'reglerAlertes',
  'dernierRecap',
  'jeuDeLaPlace',
  'jeuDeLaPlaceEnDirect',
  'chercher',
  'detailsEnDirect',
  'tendances',
  'themesSuivis',
  'themesQuiMontent',
  'resume',
] as const;
export type MethodeRadar = (typeof METHODES_RADAR)[number];

/** Les mêmes méthodes, mais leur réponse arrive du thread (promesse). */
export type RadarDistant = {
  [M in MethodeRadar]: (...args: Parameters<Radar[M]>) => Promise<Awaited<ReturnType<Radar[M]>>>;
};

export interface MonJeu {
  id: number;
  nom: string;
}

/** Processus principal → thread. */
export type VersThread =
  | { t: 'appel'; n: number; methode: MethodeRadar; args: unknown[] }
  | { t: 'demarrer'; delai?: number }
  | { t: 'mesJeux'; n: number; jeux?: MonJeu[]; erreur?: string }
  | { t: 'arreter' };

/** Thread → processus principal. */
export type DuThread =
  | { t: 'reponse'; n: number; valeur?: unknown; erreur?: string }
  | { t: 'etat'; etat: EtatRadar }
  | { t: 'alertes'; alertes: AlerteRadar[] }
  | { t: 'recap'; recap: RecapRadar }
  | { t: 'journal'; message: string }
  | { t: 'mesJeux'; n: number }
  | { t: 'illisible'; message: string };

export interface DonneesThread {
  dossier: string;
  /** Mis à 1 par le thread quand sa base est fermée. */
  ferme: SharedArrayBuffer;
}

export interface RappelsRadar {
  etat: (e: EtatRadar) => void;
  alertes: (a: AlerteRadar[]) => void;
  recap: (r: RecapRadar) => void;
  journal: (message: string, grave?: boolean) => void;
  /** Projets de l'utilisateur reliés à un jeu Roblox (demandés à chaque relevé). */
  mesJeux: () => MonJeu[];
}

const INDISPONIBLE = 'Le radar n’a pas pu ouvrir sa base de données (voir le journal d’erreurs).';
const ARRETE = 'Le radar s’est arrêté (voir le journal d’erreurs) : relance Lupo.';

export class RadarClient {
  private worker: Worker;
  private n = 0;
  private attentes = new Map<number, { ok: (v: unknown) => void; ko: (e: Error) => void }>();
  private etat: EtatRadar | null = null;
  private attenteEtat: ((e: EtatRadar) => void)[] = [];
  /** Raison pour laquelle le radar ne répond plus (null = tout va bien). */
  private panne: string | null = null;
  private arret = false;
  private ferme = new SharedArrayBuffer(4);
  /** Appels vers le thread : `await client.api.liste()`. */
  readonly api: RadarDistant;

  constructor(
    dossier: string,
    private rappels: RappelsRadar,
  ) {
    const donnees: DonneesThread = { dossier, ferme: this.ferme };
    this.worker = new Worker(path.join(__dirname, 'radarThread.js'), { workerData: donnees });
    this.worker.unref();
    this.worker.on('message', (m: DuThread) => this.recevoir(m));
    this.worker.on('error', (e: Error) => {
      if (!this.panne) this.rappels.journal(`Radar : ${e.message}`, true);
      this.tomber(ARRETE);
    });
    this.worker.on('exit', () => this.tomber(ARRETE));
    this.api = Object.fromEntries(METHODES_RADAR.map((m) => [m, (...args: unknown[]) => this.appeler(m, args)])) as unknown as RadarDistant;
  }

  private envoyer(m: VersThread): void {
    this.worker.postMessage(m);
  }

  private appeler(methode: MethodeRadar, args: unknown[]): Promise<unknown> {
    if (this.panne) return Promise.reject(new Error(this.panne));
    const n = ++this.n;
    return new Promise((ok, ko) => {
      this.attentes.set(n, { ok, ko });
      this.envoyer({ t: 'appel', n, methode, args });
    });
  }

  private recevoir(m: DuThread): void {
    if (this.arret) return;
    switch (m.t) {
      case 'reponse': {
        const a = this.attentes.get(m.n);
        this.attentes.delete(m.n);
        if (m.erreur !== undefined) a?.ko(new Error(m.erreur));
        else a?.ok(m.valeur);
        return;
      }
      case 'etat':
        this.etat = m.etat;
        for (const f of this.attenteEtat.splice(0)) f(m.etat);
        this.rappels.etat(m.etat);
        return;
      case 'alertes':
        this.rappels.alertes(m.alertes);
        return;
      case 'recap':
        this.rappels.recap(m.recap);
        return;
      case 'journal':
        this.rappels.journal(m.message);
        return;
      case 'mesJeux':
        try {
          this.envoyer({ t: 'mesJeux', n: m.n, jeux: this.rappels.mesJeux() });
        } catch (e) {
          this.envoyer({ t: 'mesJeux', n: m.n, erreur: (e as Error).message });
        }
        return;
      case 'illisible':
        this.rappels.journal(`Radar : base illisible (${m.message})`, true);
        this.tomber(INDISPONIBLE);
    }
  }

  /** Le thread ne répondra plus : toutes les demandes en attente échouent, l'interface n'attend pas pour rien. */
  private tomber(raison: string): void {
    this.panne ??= raison;
    for (const a of this.attentes.values()) a.ko(new Error(this.panne));
    this.attentes.clear();
    // Le radar s'est arrêté en plein relevé : l'interface ne doit pas garder sa barre de chargement.
    if (this.etat?.enCours && !this.arret) {
      this.etat = { ...this.etat, enCours: null, avance: undefined, progres: undefined, erreur: this.panne };
      this.rappels.etat(this.etat);
    }
    this.attenteEtat = [];
  }

  get disponible(): boolean {
    return !this.panne;
  }

  /** Dernier état connu, tout de suite (même si le thread est en plein travail). */
  lireEtat(): Promise<EtatRadar> {
    if (this.etat) return Promise.resolve(this.etat);
    if (this.panne) return Promise.reject(new Error(this.panne));
    return new Promise((ok) => this.attenteEtat.push(ok));
  }

  /** Sans délai : tout de suite si les données sont vieilles, sinon quand le prochain relevé est dû. */
  demarrer(delai?: number): void {
    if (!this.panne) this.envoyer({ t: 'demarrer', delai });
  }

  /** Lupo se ferme : on laisse 2 s au thread pour fermer sa base proprement (la base survit de toute façon à un arrêt net). */
  arreter(): void {
    if (this.arret) return;
    this.arret = true;
    if (!this.panne) {
      this.envoyer({ t: 'arreter' });
      Atomics.wait(new Int32Array(this.ferme), 0, 0, 2_000);
    }
    void this.worker.terminate();
  }
}
