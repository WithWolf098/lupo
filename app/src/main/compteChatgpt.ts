// Connexion « Continuer avec ChatGPT » (Sign in with ChatGPT, parcours des applis locales et open source d'OpenAI) :
// Lupo s'enregistre auprès du compte de l'utilisateur (navigateur + retour sur 127.0.0.1, PKCE), garde les jetons
// chiffrés et les renouvelle. Sans Electron : le rangement, le navigateur et les adresses sont fournis (testable en Node).
// Doc : https://developers.openai.com/siwc/token-sharing-open-source
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface AdressesOpenAI {
  emetteur: string;
  autorisation: string;
  jeton: string;
  revocation: string;
  cles: string;
  ressource: string;
}

export const ADRESSES_OPENAI: AdressesOpenAI = {
  emetteur: 'https://auth.openai.com',
  autorisation: 'https://auth.openai.com/api/accounts/authorize',
  jeton: 'https://auth.openai.com/api/accounts/oauth/token',
  revocation: 'https://auth.openai.com/api/accounts/oauth/revoke',
  cles: 'https://auth.openai.com/.well-known/jwks.json',
  ressource: 'https://api.openai.com/v1',
};

const PORTEE_ABONNEMENT = 'chatgpt.tokens.use.direct';
const PORTEES = `openid profile email offline_access resource.invoke ${PORTEE_ABONNEMENT}`;
const CHEMIN_RETOUR = '/auth/callback';
/** Jeton renouvelé quand il lui reste moins que ça : un tour long ne doit pas le voir expirer. */
const MARGE = 10 * 60 * 1000;

/** Ce qui est rangé (chiffré). `hote` et `client` restent après une déconnexion : ils servent à se reconnecter. */
export interface CompteRange {
  hote: string;
  client?: string;
  sujet?: string;
  email?: string;
  idToken?: string;
  acces?: string;
  renouvellement?: string;
  /** Fin de validité du jeton d'accès (ms). */
  expire?: number;
}

export interface OptionsCompte {
  lire: () => CompteRange | undefined;
  ecrire: (c: CompteRange) => void;
  ouvrir: (url: string) => void;
  adresses?: AdressesOpenAI;
  delai?: number;
}

/** Le compte n'est plus (ou pas) connecté : l'utilisateur doit repasser par le navigateur. */
export class NonConnecte extends Error {}

interface ReponseJetons {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  scope?: string;
}

const alea = () => randomBytes(32).toString('base64url');

const page = (titre: string, texte: string) =>
  `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Lupo</title><body style="font-family:system-ui;background:#171412;color:#f3ead9;display:grid;place-content:center;height:100vh;margin:0;text-align:center"><h1 style="font-size:22px">${titre}</h1><p>${texte}</p></body></html>`;

export class CompteChatgpt {
  private readonly a: AdressesOpenAI;
  private renouvellementEnCours: Promise<string> | null = null;
  private annulerConnexion: (() => void) | null = null;

  constructor(private readonly o: OptionsCompte) {
    this.a = o.adresses ?? ADRESSES_OPENAI;
  }

  etat(): { connecte: boolean; email?: string } {
    const c = this.o.lire();
    return c?.renouvellement ? { connecte: true, email: c.email } : { connecte: false };
  }

  /** Ouvre le navigateur, attend le retour et range le compte. */
  async connecter(): Promise<void> {
    this.annulerConnexion?.(); // un essai abandonné dans le navigateur ne bloque pas le suivant
    let c = this.o.lire();
    if (!c?.hote) this.o.ecrire((c = { ...c, hote: `urn:uuid:${randomUUID()}` }));
    const etat = alea();
    const nonce = alea();
    const verificateur = alea();
    const retour = await this.attendreRetour(etat, (adresse) => {
      const u = new URL(this.a.autorisation);
      const p: Record<string, string> = {
        client_id: c.client ?? 'dynamic_agent_client',
        ext_agent_host_id: c.hote,
        response_type: 'code',
        redirect_uri: adresse,
        scope: PORTEES,
        resource: this.a.ressource,
        state: etat,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verificateur).digest('base64url'),
      };
      if (!c.client) p.agent_name_hint = 'Lupo';
      if (c.client && c.idToken) p.id_token_hint = c.idToken;
      if (c.client && c.email) p.login_hint = c.email;
      for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
      this.o.ouvrir(u.toString());
    });
    if (c.client && retour.client && retour.client !== c.client) throw new Error('ChatGPT a répondu pour un autre enregistrement : connexion annulée.');
    const client = c.client ?? retour.client;
    if (!client) throw new Error('ChatGPT n’a pas terminé l’enregistrement de Lupo. Réessaie.');
    const j = await this.demanderJetons({
      grant_type: 'authorization_code',
      client_id: client,
      code: retour.code,
      code_verifier: verificateur,
      redirect_uri: retour.adresse,
      resource: this.a.ressource,
    });
    if (!j.id_token || !j.access_token || !j.refresh_token) throw new Error('Réponse de connexion incomplète. Réessaie.');
    const identite = await this.verifierIdentite(j.id_token, client, nonce);
    if (c.client && c.sujet && c.sujet !== identite.sujet) throw new Error('Ce n’est pas le même compte ChatGPT que la dernière fois : connexion annulée.');
    if (!(j.scope ?? '').split(/\s+/).includes(PORTEE_ABONNEMENT))
      throw new Error('Tu n’as pas autorisé Lupo à utiliser ton abonnement ChatGPT. Recommence et accepte cette autorisation.');
    this.o.ecrire({
      hote: c.hote,
      client,
      sujet: identite.sujet,
      email: identite.email,
      idToken: j.id_token,
      acces: j.access_token,
      renouvellement: j.refresh_token,
      expire: Date.now() + (j.expires_in ?? 3600) * 1000,
    });
  }

  annuler(): void {
    this.annulerConnexion?.();
  }

  /** Jeton d'accès valable encore au moins 10 minutes. */
  async jeton(): Promise<string> {
    const c = this.o.lire();
    if (!c?.renouvellement || !c.client) throw new NonConnecte('Connecte ton compte ChatGPT pour continuer.');
    if (c.acces && (c.expire ?? 0) - Date.now() > MARGE) return c.acces;
    // Un seul renouvellement à la fois : le jeton de renouvellement change à chaque usage.
    this.renouvellementEnCours ??= this.renouveler(c).finally(() => (this.renouvellementEnCours = null));
    return this.renouvellementEnCours;
  }

  private async renouveler(c: CompteRange): Promise<string> {
    let j: ReponseJetons;
    try {
      j = await this.demanderJetons({
        grant_type: 'refresh_token',
        client_id: c.client!,
        refresh_token: c.renouvellement!,
        resource: this.a.ressource,
      });
    } catch (e) {
      if (e instanceof NonConnecte) this.oublierJetons();
      throw e;
    }
    if (!j.access_token) throw new Error('ChatGPT n’a pas renouvelé la connexion. Réessaie.');
    // Déconnecté pendant l'appel : on ne remet pas les jetons.
    const maintenant = this.o.lire();
    if (!maintenant || maintenant.renouvellement !== c.renouvellement) throw new NonConnecte('Connecte ton compte ChatGPT pour continuer.');
    this.o.ecrire({
      ...maintenant,
      acces: j.access_token,
      renouvellement: j.refresh_token ?? c.renouvellement,
      ...(j.id_token ? { idToken: j.id_token } : {}),
      expire: Date.now() + (j.expires_in ?? 3600) * 1000,
    });
    return j.access_token;
  }

  private oublierJetons(): void {
    const c = this.o.lire();
    if (c) this.o.ecrire({ hote: c.hote, client: c.client, sujet: c.sujet, email: c.email });
  }

  /** Renvoie faux si OpenAI n'a pas confirmé (les jetons sont effacés du PC dans tous les cas). */
  async deconnecter(): Promise<boolean> {
    const c = this.o.lire();
    this.oublierJetons();
    if (!c?.renouvellement || !c.client) return true;
    const corps = new URLSearchParams({ token: c.renouvellement, token_type_hint: 'refresh_token', client_id: c.client });
    for (let essai = 0; essai < 2; essai++) {
      try {
        const r = await fetch(this.a.revocation, { method: 'POST', body: corps, signal: AbortSignal.timeout(8000) });
        if (r.ok) return true;
        if (r.status < 500) return false;
      } catch {
        /* réseau : un second essai */
      }
    }
    return false;
  }

  private async demanderJetons(champs: Record<string, string>): Promise<ReponseJetons> {
    let r: Response;
    try {
      r = await fetch(this.a.jeton, { method: 'POST', body: new URLSearchParams(champs), signal: AbortSignal.timeout(20000) });
    } catch {
      throw new Error('Impossible de joindre OpenAI. Vérifie ta connexion internet.');
    }
    const j = (await r.json().catch(() => ({}))) as ReponseJetons & { error?: string | { code?: string } };
    if (r.ok) return j;
    const code = typeof j.error === 'string' ? j.error : (j.error?.code ?? '');
    if (/^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/.test(code))
      throw new NonConnecte('Ta connexion à ChatGPT a expiré : reconnecte-toi.');
    throw new Error(`OpenAI a refusé la connexion (${r.status}${code ? `, ${code}` : ''}).`);
  }

  /** Vérifie la signature et le contenu du jeton d'identité. */
  private async verifierIdentite(jeton: string, client: string, nonce: string): Promise<{ sujet: string; email?: string }> {
    const refus = new Error('L’identité renvoyée par ChatGPT n’a pas pu être vérifiée.');
    const [e, p, s] = jeton.split('.');
    if (!e || !p || !s) throw refus;
    const entete = JSON.parse(Buffer.from(e, 'base64url').toString()) as { alg?: string; kid?: string };
    const corps = JSON.parse(Buffer.from(p, 'base64url').toString()) as {
      iss?: string;
      aud?: string | string[];
      exp?: number;
      nonce?: string;
      sub?: string;
      email?: string;
    };
    if (entete.alg !== 'RS256') throw refus;
    const cles = (await (await fetch(this.a.cles, { signal: AbortSignal.timeout(15000) })).json()) as { keys?: ({ kid?: string } & Record<string, unknown>)[] };
    const cle = cles.keys?.find((k) => k.kid === entete.kid);
    if (!cle) throw refus;
    const bonne = verify(
      'RSA-SHA256',
      Buffer.from(`${e}.${p}`),
      createPublicKey({ key: cle as Record<string, string>, format: 'jwk' }),
      Buffer.from(s, 'base64url'),
    );
    const publics = Array.isArray(corps.aud) ? corps.aud : [corps.aud];
    if (!bonne || corps.iss !== this.a.emetteur || !publics.includes(client) || corps.nonce !== nonce || !corps.sub) throw refus;
    if (!corps.exp || corps.exp * 1000 < Date.now() - 60_000) throw refus;
    return { sujet: corps.sub, email: corps.email };
  }

  /** Petit serveur local (127.0.0.1) qui reçoit la réponse du navigateur, une seule fois. */
  private attendreRetour(etat: string, ouvrir: (adresse: string) => void): Promise<{ code: string; client?: string; adresse: string }> {
    return new Promise((ok, ko) => {
      let adresse = '';
      const serveur = http.createServer((q, r) => {
        const u = new URL(q.url ?? '/', 'http://127.0.0.1');
        const repondre = (statut: number, titre: string, texte: string) => {
          r.writeHead(statut, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
          r.end(page(titre, texte));
        };
        // Mauvais chemin ou mauvais `state` : ce n'est pas notre retour, on continue d'attendre.
        if (u.pathname !== CHEMIN_RETOUR || u.searchParams.get('state') !== etat) return repondre(404, 'Page inconnue', '');
        const erreur = u.searchParams.get('error');
        const code = u.searchParams.get('code');
        if (erreur || !code) {
          repondre(200, 'Connexion annulée', 'Tu peux fermer cette page et revenir dans Lupo.');
          return finir(() => ko(new Error(erreur === 'access_denied' ? 'Connexion à ChatGPT refusée.' : 'La connexion à ChatGPT a échoué. Réessaie.')));
        }
        repondre(200, 'C’est bon !', 'Tu peux fermer cette page et revenir dans Lupo.');
        finir(() => ok({ code, client: u.searchParams.get('client_id') ?? undefined, adresse }));
      });
      const minuteur = setTimeout(() => finir(() => ko(new Error('Connexion à ChatGPT abandonnée (trop long). Réessaie.'))), this.o.delai ?? 5 * 60 * 1000);
      const annuler = () => finir(() => ko(new Error('Connexion annulée.')));
      const finir = (suite: () => void) => {
        clearTimeout(minuteur);
        if (this.annulerConnexion === annuler) this.annulerConnexion = null;
        serveur.close();
        suite();
      };
      this.annulerConnexion = annuler;
      serveur.on('error', (e) => finir(() => ko(e)));
      serveur.listen(0, '127.0.0.1', () => {
        adresse = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}${CHEMIN_RETOUR}`;
        ouvrir(adresse);
      });
    });
  }
}
