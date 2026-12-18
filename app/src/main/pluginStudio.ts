// Plugin Studio de Lupo : installation automatique + petit serveur local pour lui parler.
//
// - Au lancement, `installerPluginStudio()` écrit `%LOCALAPPDATA%\Roblox\Plugins\Lupo.rbxmx`
//   (seulement s'il manque ou a changé). Source : ressources/plugin-studio/Lupo.luau.
// - `demarrerServeurStudio()` écoute sur 127.0.0.1:PORT_LUPO. Chaque Studio ouvert garde une
//   demande « longue » ouverte (POST /lupo/attendre) : tant qu'elle existe, il est connecté.
// - Version du plugin = empreinte de sa source : Lupo la renvoie, le plugin voit s'il est ancien
//   (Studio resté ouvert pendant une mise à jour de Lupo → « Redémarre Studio »).
// - Sécurité (S1/S4 de la revue) : jeton secret propre au PC (`%LOCALAPPDATA%\Lupo\studio.jeton`),
//   écrit dans le plugin à l'installation. Il ne passe jamais sur la connexion : chaque réponse
//   porte HMAC(jeton, "L|" + nonce du plugin) (le plugin n'obéit qu'à ça), chaque demande doit
//   porter HMAC(jeton, "P|" + défi) (défi tiré au lancement de Lupo, donné par une réponse 401).
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { ChangementManuel, EtatStudio, StudioConnecte } from '../shared/api';
import { ressource } from './chemins';
import { journaliser } from './journal';

export const PORT_LUPO = 47215;
const ATTENTE_MAX = 15_000; // le plugin redemande aussitôt (HttpService coupe vers 30 s)
const OUBLI = 8_000; // sans demande ouverte depuis 8 s → Studio fermé

const DELAI_RESULTAT = 90_000; // une commande sans réponse au bout de ce temps est perdue

/** Ordre envoyé au plugin (il répond dans sa demande suivante, champ `resultats`). */
interface Commande {
  id: string;
  type: string;
  [cle: string]: unknown;
}

interface Session extends StudioConnecte {
  /** Copie serveur d'une partie (Play) lancée dans ce Studio : sert seulement aux captures, jamais listée. */
  partie?: boolean;
  dernierContact: number;
  enAttente: http.ServerResponse | null;
  minuteur: NodeJS.Timeout | null;
  /** Commandes pas encore parties vers le plugin. */
  file: Commande[];
  /** Commandes parties, en attente de leur résultat (délai propre à chacune). */
  reponses: Map<string, { ok: (r: Record<string, unknown>) => void; ko: (e: Error) => void; minuteur: NodeJS.Timeout; delai: number }>;
}

/** Une ligne de la sortie de Studio (t = secondes depuis le début du test, n = niveau, m = message, c = côté client). */
export interface LigneLog {
  t: number;
  n: 'sortie' | 'info' | 'avert' | 'erreur';
  m: string;
  c?: boolean;
}

const sessions = new Map<string, Session>();
let installe: { ok: boolean; fichier?: string; erreur?: string } = { ok: false };
let erreurServeur: string | undefined;
let versionPlugin = '';
let surChangement: (e: EtatStudio) => void = () => {};
const ecouteurs = new Set<(e: EtatStudio) => void>();
let compteurCommandes = 0;
let fournisseurModele: (h: string) => Promise<Buffer | null> = async () => null;

/** Contenu des modèles .rbxm du code, demandés par le plugin pendant une synchro (route /lupo/modele). */
export function fournirModeles(fn: (h: string) => Promise<Buffer | null>): void {
  fournisseurModele = fn;
}

/** Être prévenu à chaque Studio connecté / déconnecté / changé (en plus de l'interface). */
export function ecouterStudio(fn: (e: EtatStudio) => void): () => void {
  ecouteurs.add(fn);
  return () => ecouteurs.delete(fn);
}

/** Infos d'un Studio connecté (ou undefined s'il est parti). */
export function studioConnecte(session: string): StudioConnecte | undefined {
  const s = sessions.get(session);
  return s && infosPubliques(s);
}

function infosPubliques(s: Session): StudioConnecte {
  const { session, placeId, gameId, nom, version, aJour, manuels, manuelsTotal } = s;
  return manuels?.length ? { session, placeId, gameId, nom, version, aJour, manuels, manuelsTotal } : { session, placeId, gameId, nom, version, aJour };
}

const TYPES_MANUELS = new Set(['modifie', 'supprime', 'ajoute', 'renomme']);

/** Liste des changements faits à la main (envoyée par le plugin à chaque demande). Vrai si elle a changé. */
function lireManuels(s: Session, corps: Record<string, unknown>): boolean {
  if (!Array.isArray(corps.manuels)) return false;
  const liste: ChangementManuel[] = (corps.manuels as Record<string, unknown>[])
    .filter((m) => m && typeof m.p === 'string' && TYPES_MANUELS.has(String(m.t)))
    .slice(0, 50)
    .map((m) => {
      const c: ChangementManuel = { chemin: String(m.p).slice(0, 300), type: m.t as ChangementManuel['type'] };
      if (c.type === 'renomme' && typeof m.n === 'string') c.nouveauNom = m.n.slice(0, 100);
      return c;
    });
  const total = Math.max(liste.length, Number(corps.manuelsTotal) || 0);
  if (JSON.stringify(liste) === JSON.stringify(s.manuels ?? []) && total === (s.manuelsTotal ?? 0)) return false;
  s.manuels = liste;
  s.manuelsTotal = total;
  return true;
}

/**
 * Envoie une commande au plugin d'un Studio et attend son résultat.
 * Elle part tout de suite si le plugin attend (demande longue ouverte), sinon à sa prochaine demande.
 */
export function envoyerAuStudio(
  session: string,
  type: string,
  donnees: Record<string, unknown> = {},
  delai = DELAI_RESULTAT,
): Promise<Record<string, unknown>> {
  const s = sessions.get(session);
  if (!s) return Promise.reject(new Error('Ce Studio n’est plus connecté.'));
  const id = `c${++compteurCommandes}`;
  return new Promise((ok, ko) => {
    const minuteur = setTimeout(() => {
      s.reponses.delete(id);
      ko(new Error('Studio n’a pas répondu à temps.'));
    }, delai);
    s.reponses.set(id, { ok, ko, minuteur, delai });
    s.file.push({ ...donnees, id, type });
    if (s.enAttente) {
      const res = s.enAttente;
      if (s.minuteur) clearTimeout(s.minuteur);
      s.minuteur = null;
      s.enAttente = null;
      repondre(res, 200, { version: versionPlugin, commandes: s.file.splice(0) });
    }
  });
}

function oublierSession(s: Session): void {
  sessions.delete(s.session);
  if (s.minuteur) clearTimeout(s.minuteur);
  for (const r of s.reponses.values()) {
    clearTimeout(r.minuteur);
    r.ko(new Error('Studio s’est déconnecté.'));
  }
  s.reponses.clear();
}

const dossierPlugins = () => path.join(process.env.LOCALAPPDATA ?? '', 'Roblox', 'Plugins');

// --- Jeton partagé avec le plugin -------------------------------------------------------------
// Un seul par compte Windows (même fichier pour la version installée, portable, de dev et les
// tests isolés : sinon chacun réécrirait le plugin avec un autre jeton).
const FICHIER_JETON = () => path.join(process.env.LOCALAPPDATA ?? '', 'Lupo', 'studio.jeton');
let jeton = '';
/** Défi du lancement en cours : une preuve donnée à un ancien Lupo ou à un imposteur ne sert à rien ici. */
const defi = crypto.randomBytes(16).toString('hex');
let preuveAttendue = '';

const hmac = (message: string) => crypto.createHmac('sha256', jeton).update(message).digest('hex');

function chargerJeton(): string {
  if (jeton) return jeton;
  const fichier = FICHIER_JETON();
  const lire = () => {
    try {
      const t = fs.readFileSync(fichier, 'utf8').trim();
      return /^[0-9a-f]{64}$/.test(t) ? t : '';
    } catch {
      return '';
    }
  };
  let t = lire();
  if (!t) {
    t = crypto.randomBytes(32).toString('hex');
    try {
      fs.mkdirSync(path.dirname(fichier), { recursive: true });
      fs.writeFileSync(fichier, t, { encoding: 'utf8', mode: 0o600 });
    } catch (e) {
      // Sans fichier, le jeton vaut pour ce lancement seulement (le plugin sera réécrit au suivant).
      journaliser('main', 'studio', `jeton Studio non enregistré : ${(e as Error).message}`);
    }
  }
  jeton = t;
  preuveAttendue = hmac(`P|${defi}`);
  return jeton;
}

/** Comparaison à temps constant (ne laisse pas deviner la preuve caractère par caractère). */
function memePreuve(recue: string): boolean {
  const a = Buffer.from(recue);
  const b = Buffer.from(preuveAttendue);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Source du plugin avec la version, le port et le jeton, emballée dans un fichier modèle Roblox (.rbxmx). */
function construirePlugin(): string {
  const brut = fs.readFileSync(ressource(path.join('plugin-studio', 'Lupo.luau')), 'utf8');
  versionPlugin = crypto.createHash('sha1').update(brut).update(String(PORT_LUPO)).digest('hex').slice(0, 10);
  const source = brut.replaceAll('{{VERSION}}', versionPlugin).replaceAll('{{PORT}}', String(PORT_LUPO)).replaceAll('{{JETON}}', chargerJeton());
  return [
    '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">',
    '\t<Item class="Script" referent="RBX0">',
    '\t\t<Properties>',
    '\t\t\t<string name="Name">Lupo</string>',
    `\t\t\t<ProtectedString name="Source"><![CDATA[${source.replaceAll(']]>', ']]]]><![CDATA[>')}]]></ProtectedString>`,
    '\t\t</Properties>',
    '\t</Item>',
    '</roblox>',
    '',
  ].join('\n');
}

/** Installe ou met à jour le plugin (rien à faire si Roblox Studio n'est pas installé). */
export function installerPluginStudio(): void {
  try {
    const contenu = construirePlugin();
    const racineRoblox = path.dirname(dossierPlugins());
    if (!process.env.LOCALAPPDATA || !fs.existsSync(racineRoblox)) {
      installe = { ok: false, erreur: 'Roblox Studio n’est pas installé sur ce PC.' };
      return;
    }
    const fichier = path.join(dossierPlugins(), 'Lupo.rbxmx');
    if (!fs.existsSync(fichier) || fs.readFileSync(fichier, 'utf8') !== contenu) {
      fs.mkdirSync(dossierPlugins(), { recursive: true });
      fs.writeFileSync(fichier, contenu, 'utf8');
      console.log('[studio]', `plugin Lupo installé (${versionPlugin}) → ${fichier}`);
    }
    installe = { ok: true, fichier };
  } catch (e) {
    installe = { ok: false, erreur: `Impossible d’installer le plugin : ${(e as Error).message}` };
    journaliser('main', 'studio', installe.erreur!);
  }
}

export function etatStudio(): EtatStudio {
  return {
    installe: installe.ok,
    erreur: erreurServeur ?? installe.erreur,
    version: versionPlugin,
    studios: [...sessions.values()]
      .filter((s) => !s.partie)
      .map(infosPubliques)
      .sort((a, b) => a.nom.localeCompare(b.nom)),
  };
}

/**
 * Session de la partie (Play) en cours dans ce Studio, s'il y en a une : pendant un Play, la vue
 * affichée est celle de la partie, c'est donc elle qui doit cadrer. Reconnue par la place (la copie
 * de la partie s'appelle « Game », pas comme la place) : si plusieurs Studios ont la même place (ex.
 * deux places pas encore publiées, n° 0), le nom doit en plus correspondre. La plus récente si plusieurs.
 */
export function partieEnCours(studio: StudioConnecte): string | undefined {
  const tous = [...sessions.values()];
  const memePlace = tous.filter((s) => !s.partie && s.placeId === studio.placeId).length;
  return tous
    .filter((s) => s.partie && s.aJour && s.placeId === studio.placeId && (memePlace <= 1 || s.nom === studio.nom))
    .sort((a, b) => b.dernierContact - a.dernierContact)[0]?.session;
}

const prevenir = () => {
  const e = etatStudio();
  surChangement(e);
  for (const fn of ecouteurs) {
    try {
      fn(e);
    } catch (err) {
      journaliser('main', 'studio', `écouteur : ${(err as Error).message}`);
    }
  }
};

function repondre(res: http.ServerResponse, code: number, corps: unknown): void {
  if (res.writableEnded) return;
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(corps));
}

function libererAttente(s: Session): void {
  if (s.minuteur) clearTimeout(s.minuteur);
  s.minuteur = null;
  if (s.enAttente) repondre(s.enAttente, 200, { version: versionPlugin, commandes: [] });
  s.enAttente = null;
}

/** Résultats des commandes précédentes → promesses de `envoyerAuStudio`. */
function livrerResultats(s: Session, resultats: unknown): void {
  if (!Array.isArray(resultats)) return;
  for (const r of resultats as Record<string, unknown>[]) {
    const attente = r && s.reponses.get(String(r.id));
    if (!attente) continue;
    clearTimeout(attente.minuteur);
    s.reponses.delete(String(r.id));
    attente.ok(r);
  }
}

/**
 * Résultat d'une commande longue (playtest, code de l'agent), envoyé à part dès qu'il est prêt
 * (sans attendre la prochaine demande longue). Ne touche pas à la demande longue en cours.
 */
function recevoirResultat(res: http.ServerResponse, corps: Record<string, unknown>): void {
  const s = sessions.get(String(corps.session ?? ''));
  if (s) {
    s.dernierContact = Date.now();
    livrerResultats(s, corps.resultats);
    if (lireManuels(s, corps)) prevenir();
  }
  repondre(res, 200, { ok: !!s });
}

/** Modèle .rbxm du code demandé par le plugin (par son empreinte), en base64. */
async function envoyerModele(res: http.ServerResponse, corps: Record<string, unknown>): Promise<void> {
  try {
    const b = await fournisseurModele(String(corps.h ?? ''));
    if (!b) return repondre(res, 404, { erreur: 'Modèle inconnu ou changé entre-temps.' });
    repondre(res, 200, { b64: b.toString('base64') });
  } catch (e) {
    repondre(res, 500, { erreur: (e as Error).message });
  }
}

function recevoir(res: http.ServerResponse, corps: Record<string, unknown>): void {
  const id = String(corps.session ?? '').slice(0, 64);
  if (!id) return repondre(res, 400, { erreur: 'session manquante' });
  const infos = {
    placeId: String(corps.placeId ?? '0').slice(0, 30),
    gameId: String(corps.gameId ?? '0').slice(0, 30),
    nom: String(corps.nom ?? 'Place').slice(0, 120),
    version: String(corps.version ?? '').slice(0, 30),
  };
  const aJour = infos.version === versionPlugin;
  let s = sessions.get(id);
  const nouveau = !s;
  const change = !s || s.placeId !== infos.placeId || s.nom !== infos.nom || s.aJour !== aJour;
  if (!s) {
    const partie = corps.partie === true;
    s = { session: id, ...infos, aJour, partie, dernierContact: Date.now(), enAttente: null, minuteur: null, file: [], reponses: new Map() };
    sessions.set(id, s);
    console.log('[studio]', `${partie ? 'Partie (Play) connectée' : 'Studio connecté'} : ${infos.nom} (place ${infos.placeId})`);
  } else {
    // Une seule demande ouverte par Studio : l'ancienne (perdue côté plugin) part vide,
    // les commandes en file restent pour la nouvelle.
    libererAttente(s);
    Object.assign(s, infos, { aJour });
  }
  s.dernierContact = Date.now();

  livrerResultats(s, corps.resultats);
  if (!s.partie && (lireManuels(s, corps) || change)) prevenir();

  // Premier contact (le plugin affiche « Connecté » tout de suite) ou commandes prêtes : réponse immédiate.
  if (nouveau || s.file.length) return repondre(res, 200, { version: versionPlugin, commandes: s.file.splice(0) });

  const session = s;
  session.enAttente = res;
  session.minuteur = setTimeout(() => libererAttente(session), ATTENTE_MAX);
  res.on('close', () => {
    if (session.enAttente !== res) return;
    if (session.minuteur) clearTimeout(session.minuteur);
    session.minuteur = null;
    session.enAttente = null;
    session.dernierContact = Date.now();
  });
}

/** Démarre le serveur local. `cb` reçoit l'état à chaque Studio connecté / déconnecté / changé. */
export function demarrerServeurStudio(cb: (e: EtatStudio) => void): void {
  surChangement = cb;
  chargerJeton();
  const serveur = http.createServer((req, res) => {
    // Seul le plugin parle ici : en-tête X-Lupo obligatoire, pas de page web (Origin).
    const routes: Record<string, (corps: Record<string, unknown>) => void> = {
      '/lupo/attendre': (c) => recevoir(res, c),
      '/lupo/resultat': (c) => recevoirResultat(res, c),
      '/lupo/modele': (c) => void envoyerModele(res, c),
    };
    const route = routes[req.url ?? ''];
    if (req.method !== 'POST' || !route || req.headers['x-lupo'] !== '1' || req.headers.origin) {
      return repondre(res, 404, { erreur: 'inconnu' });
    }
    const nonce = req.headers['x-lupo-nonce'];
    if (typeof nonce !== 'string' || !nonce || nonce.length > 100) {
      // Ancien plugin (sans jeton), resté chargé dans un Studio ouvert : on lui dit seulement
      // la version (il affiche « Redémarre Studio »), sans rien lui envoyer d'autre. Réponse
      // retardée comme une demande longue, sinon il redemanderait sans arrêt.
      if (req.url !== '/lupo/attendre') return repondre(res, 401, { erreur: 'plugin trop ancien' });
      const m = setTimeout(() => repondre(res, 200, { version: versionPlugin, commandes: [] }), ATTENTE_MAX);
      res.on('close', () => clearTimeout(m));
      return;
    }
    // Notre preuve, dans toutes les réponses (même les refus) : le plugin n'obéit qu'à elle.
    res.setHeader('X-Lupo-Preuve', hmac(`L|${nonce}`));
    const preuve = req.headers['x-lupo-preuve'];
    if (typeof preuve !== 'string' || !memePreuve(preuve)) {
      return repondre(res, 401, { erreur: 'preuve manquante ou fausse', defi });
    }
    let taille = 0;
    const morceaux: Buffer[] = [];
    req.on('data', (m: Buffer) => {
      taille += m.length;
      if (taille > 8 * 1024 * 1024) req.destroy();
      else morceaux.push(m);
    });
    req.on('end', () => {
      try {
        route(JSON.parse(Buffer.concat(morceaux).toString('utf8') || '{}'));
      } catch {
        repondre(res, 400, { erreur: 'JSON invalide' });
      }
    });
  });
  serveur.on('error', (e: NodeJS.ErrnoException) => {
    erreurServeur =
      e.code === 'EADDRINUSE'
        ? `Le port ${PORT_LUPO} est déjà utilisé (un autre Lupo est-il ouvert ?) : Studio ne peut pas se connecter.`
        : `Serveur Studio : ${e.message}`;
    journaliser('main', 'studio', erreurServeur);
    prevenir();
  });
  // Le plugin appelle « localhost » (Studio refuse « 127.0.0.1 » écrit en chiffres) : Studio essaie
  // ::1 puis 127.0.0.1, on reste sur 127.0.0.1 (testé : ça se connecte).
  serveur.listen(PORT_LUPO, '127.0.0.1');

  // Studio fermé (ou plugin arrêté) : plus de demande ouverte depuis un moment.
  setInterval(() => {
    let parti = false;
    for (const s of sessions.values()) {
      // Pendant qu'il applique des commandes, le plugin ne redemande pas : on lui laisse plus de temps.
      const limite = s.reponses.size ? Math.max(...[...s.reponses.values()].map((r) => r.delai)) : OUBLI;
      if (!s.enAttente && Date.now() - s.dernierContact > limite) {
        oublierSession(s);
        console.log('[studio]', `${s.partie ? 'Partie (Play) terminée' : 'Studio déconnecté'} : ${s.nom}`);
        if (!s.partie) parti = true;
      }
    }
    if (parti) prevenir();
  }, 3000).unref();
}
