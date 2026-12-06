import * as net from 'node:net';

/**
 * Discord Rich Presence : « Joue à Lupo » sur le profil Discord de l'utilisateur.
 * Aucun paquet : Discord (ouvert sur le même PC) écoute sur un tuyau nommé `\\.\pipe\discord-ipc-0..9`.
 * Trame = opcode (int32 LE) + longueur (int32 LE) + JSON. Sans Electron (testable en Node avec un faux tuyau).
 */

/** Identifiant de l'application Discord (public, créé sur discord.com/developers ; sa vignette « lupo » = le logo). Vide = désactivé. */
export const DISCORD_APPLICATION_ID = process.env.LUPO_DISCORD_ID ?? '1575489212764000266';

export interface ActiviteDiscord {
  details: string;
  state?: string;
  /** Début, en millisecondes (le chrono « depuis 12 min » de Discord). */
  debut: number;
}

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const DELAI = 15_000; // Discord limite les mises à jour (1 toutes les 15 s)

export function tuyauDiscord(n: number): string {
  return process.platform === 'win32' ? `\\\\.\\pipe\\discord-ipc-${n}` : `${process.env.XDG_RUNTIME_DIR ?? '/tmp'}/discord-ipc-${n}`;
}

export class PresenceDiscord {
  private socket: net.Socket | null = null;
  private pret = false;
  private minuterie: NodeJS.Timeout | null = null;
  private dernier = '';
  private tampon = Buffer.alloc(0);
  private essai = false;

  /**
   * @param lire activité voulue maintenant (null = rien à montrer : Discord oublie la présence)
   * @param id identifiant de l'application ; @param pipes numéros de tuyau essayés
   */
  constructor(
    private readonly lire: () => ActiviteDiscord | null,
    private readonly id = DISCORD_APPLICATION_ID,
    private readonly tuyau: (n: number) => string = tuyauDiscord,
  ) {}

  demarrer(): void {
    if (this.minuterie || !this.id) return;
    this.minuterie = setInterval(() => void this.tour(), DELAI);
    this.minuterie.unref();
    void this.tour();
  }

  arreter(): void {
    if (this.minuterie) clearInterval(this.minuterie);
    this.minuterie = null;
    if (this.pret) this.envoyer('SET_ACTIVITY', { pid: process.pid });
    this.socket?.destroy();
    this.socket = null;
    this.pret = false;
  }

  get connecte(): boolean {
    return this.pret;
  }

  private async tour(): Promise<void> {
    const a = this.lire();
    if (!a) {
      if (this.pret && this.dernier) {
        this.envoyer('SET_ACTIVITY', { pid: process.pid });
        this.dernier = '';
      }
      return;
    }
    if (!this.pret && !this.essai) {
      this.essai = true;
      try {
        await this.connecter();
      } catch {
        /* Discord pas ouvert : nouvel essai au prochain tour */
      } finally {
        this.essai = false;
      }
    }
    if (!this.pret) return;
    const activity = {
      details: a.details.slice(0, 128),
      ...(a.state ? { state: a.state.slice(0, 128) } : {}),
      timestamps: { start: Math.floor(a.debut / 1000) },
      assets: { large_image: 'lupo', large_text: 'Lupo' },
    };
    const cle = JSON.stringify(activity);
    if (cle === this.dernier) return;
    this.dernier = cle;
    this.envoyer('SET_ACTIVITY', { pid: process.pid, activity });
  }

  private async connecter(): Promise<void> {
    for (let n = 0; n < 10; n++) {
      try {
        await this.ouvrir(this.tuyau(n));
        return;
      } catch {
        /* tuyau suivant (Discord peut en avoir pris un autre) */
      }
    }
    throw new Error('Discord introuvable');
  }

  private ouvrir(chemin: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const s = net.createConnection(chemin);
      let fini = false;
      const fin = (e?: Error) => {
        if (fini) return;
        fini = true;
        clearTimeout(attente);
        if (e) {
          s.destroy();
          reject(e);
        } else resolve();
      };
      const attente = setTimeout(() => fin(new Error('Pas de réponse de Discord')), 5000);
      s.on('error', (e) => fin(e));
      s.on('close', () => {
        fin(new Error('Fermé'));
        if (this.socket === s) {
          this.socket = null;
          this.pret = false;
          this.dernier = ''; // renvoyé à la prochaine connexion
        }
      });
      s.on('data', (d) => {
        this.tampon = Buffer.concat([this.tampon, d as Buffer]);
        while (this.tampon.length >= 8) {
          const op = this.tampon.readInt32LE(0);
          const long = this.tampon.readInt32LE(4);
          if (long < 0 || long > 1_000_000) return s.destroy();
          if (this.tampon.length < 8 + long) break;
          const corps = this.tampon.subarray(8, 8 + long).toString('utf8');
          this.tampon = this.tampon.subarray(8 + long);
          if (op === OP.PING) this.trame(s, OP.PONG, corps);
          else if (op === OP.CLOSE) s.destroy();
          else if (op === OP.FRAME) {
            try {
              if ((JSON.parse(corps) as { evt?: string }).evt === 'READY') {
                this.pret = true;
                fin();
              }
            } catch {
              /* trame illisible : ignorée */
            }
          }
        }
      });
      s.on('connect', () => {
        this.socket = s;
        this.tampon = Buffer.alloc(0);
        this.trame(s, OP.HANDSHAKE, JSON.stringify({ v: 1, client_id: this.id }));
      });
    });
  }

  private trame(s: net.Socket, op: number, texte: string): void {
    const corps = Buffer.from(texte, 'utf8');
    const t = Buffer.alloc(8 + corps.length);
    t.writeInt32LE(op, 0);
    t.writeInt32LE(corps.length, 4);
    corps.copy(t, 8);
    s.write(t);
  }

  private envoyer(cmd: string, args: Record<string, unknown>): void {
    if (!this.socket) return;
    this.trame(this.socket, OP.FRAME, JSON.stringify({ cmd, args, nonce: `${Date.now()}-${Math.random().toString(36).slice(2)}` }));
  }
}

/** Situation de Lupo, de la plus précise à la moins précise. */
export type SituationLupo = 'playtest' | 'studio' | 'projet' | 'accueil';

/** Une seule ligne, sans nom de projet, sans parler d'agent ni d'IA. */
export const TEXTES_DISCORD: Record<SituationLupo, string> = {
  playtest: 'Teste son jeu dans Roblox Studio',
  studio: 'Crée un jeu dans Roblox Studio',
  projet: 'Crée un jeu Roblox',
  accueil: 'Prépare un jeu Roblox',
};

export function activiteLupo(o: { situation: SituationLupo; debut: number }): ActiviteDiscord {
  return { details: TEXTES_DISCORD[o.situation], debut: o.debut };
}
