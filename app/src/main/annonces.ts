// Onglet Statistiques → Annonces (sans Electron) : « Quoi de neuf » gardés dans `.logiciel/annonces.json`,
// fenêtre « Nouveautés » du jeu (`src/shared/nouveautes.json` + code du modèle `nouveautes`), description du jeu
// (lue par l'API publique des jeux, écrite par Open Cloud), dates prévues du calendrier.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatePrevue, DescriptionJeu, EtatAnnonces, FichierAnnonces } from '../shared/annonces';
import { MAX_DESCRIPTION, MAX_LIGNE, MAX_LIGNES, MAX_TITRE, jourDe, jourValide } from '../shared/annonces';
import { ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import { lireJeu } from './placeRoblox';
import { listerVersions } from './versions';

const fichier = (projet: string) => path.join(projet, '.logiciel', 'annonces.json');
const fichierBrouillon = (projet: string) => path.join(projet, '.logiciel', 'nouveautes-brouillon.json');
const fichierJeu = (projet: string) => path.join(projet, 'src', 'shared', 'nouveautes.json');
const estTs = (projet: string) => fs.existsSync(path.join(projet, 'tsconfig.json'));

const FICHIERS_CODE = [path.join('src', 'server', 'nouveautes.server.ts'), path.join('src', 'client', 'nouveautes.client.ts')];

const SECTION_CLAUDE = `
## Fenêtre « Nouveautés » (annonces aux joueurs)

- Texte : \`src/shared/nouveautes.json\`, tenu par Lupo (onglet Statistiques → Annonces) : ne pas le modifier à la main.
- Code : \`src/server/nouveautes.server.ts\` (dernière fenêtre vue par joueur, DataStore \`LupoNouveautes\`) et \`src/client/nouveautes.client.ts\` (fenêtre montrée une fois par mise à jour).
- Pour proposer un « Quoi de neuf », l'écrire dans \`.logiciel/nouveautes-brouillon.json\` : \`{ "titre": "…", "lignes": ["…"] }\` (Lupo le reprend).
`;

const texte = (x: unknown, max: number) =>
  String(x ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const nettoyerLignes = (l: unknown) =>
  (Array.isArray(l) ? l : [])
    .map((x) => texte(x, MAX_LIGNE))
    .filter(Boolean)
    .slice(0, MAX_LIGNES);

function lire(projet: string): FichierAnnonces {
  const f = lireJson<Partial<FichierAnnonces> | null>(fichier(projet), null) ?? {};
  return {
    notes: Array.isArray(f.notes) ? f.notes.filter((n) => n && typeof n.id === 'string') : [],
    prevues: Array.isArray(f.prevues) ? f.prevues.filter((p) => p && typeof p.id === 'string' && jourValide(p.jour)) : [],
    ...(typeof f.blocDescription === 'string' ? { blocDescription: f.blocDescription } : {}),
  };
}

function ecrire(projet: string, a: FichierAnnonces): void {
  const f = fichier(projet);
  ecrireJson(`${f}.tmp`, a);
  fs.renameSync(`${f}.tmp`, f);
}

const nouvelId = () => `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

function lireEnJeu(projet: string): EtatAnnonces['enJeu'] {
  const possible = estTs(projet);
  const pose = possible && FICHIERS_CODE.every((f) => fs.existsSync(path.join(projet, f)));
  const j = lireJson<{ version?: unknown; titre?: unknown; lignes?: unknown } | null>(fichierJeu(projet), null);
  const version = typeof j?.version === 'number' && Number.isFinite(j.version) ? j.version : 0;
  return { possible, pose, version, ...(typeof j?.titre === 'string' ? { titre: j.titre } : {}), lignes: nettoyerLignes(j?.lignes) };
}

function lireBrouillon(projet: string): EtatAnnonces['brouillonAgent'] {
  const f = fichierBrouillon(projet);
  const b = lireJson<{ titre?: unknown; lignes?: unknown } | null>(f, null);
  if (!b) return undefined;
  const lignes = nettoyerLignes(b.lignes);
  if (!lignes.length) return undefined;
  let date = new Date().toISOString();
  try {
    date = fs.statSync(f).mtime.toISOString();
  } catch {
    /* disparu entre-temps */
  }
  return { titre: texte(b.titre, MAX_TITRE), lignes, date };
}

export function etatAnnonces(projet: string, cle: boolean): EtatAnnonces {
  const a = lire(projet);
  const versions = listerVersions(projet); // la plus récente d'abord
  const publiees = versions.filter((v) => v.publiee);
  const derniere = publiees[0];
  const vus = new Set<string>();
  const changements: EtatAnnonces['changements'] = [];
  const depuis = derniere?.date ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
  for (const v of versions) {
    if (v.date <= depuis) break;
    if (v.type !== 'agent') continue;
    const t = v.titre.replace(/\s*\(mis en pause\)$/, '');
    if (vus.has(t)) continue;
    vus.add(t);
    changements.push({ date: v.date, titre: t });
    if (changements.length >= 15) break;
  }
  const jeu = lireJeu(projet);
  const brouillon = lireBrouillon(projet);
  return {
    notes: [...a.notes].sort((x, y) => y.date.localeCompare(x.date)),
    prevues: [...a.prevues].sort((x, y) => x.jour.localeCompare(y.jour)),
    ...(a.blocDescription ? { blocDescription: a.blocDescription } : {}),
    publications: publiees.map((v) => ({ jour: jourDe(new Date(v.date)), titre: v.titre })),
    changements,
    ...(derniere ? { dernierePublication: derniere.date } : {}),
    jeu: jeu?.universeId ? { nom: jeu.nom, universeId: jeu.universeId } : null,
    cle,
    enJeu: lireEnJeu(projet),
    ...(brouillon ? { brouillonAgent: brouillon } : {}),
  };
}

/** Crée ou modifie un « Quoi de neuf ». Renvoie son id. */
export function enregistrerNote(projet: string, n: { id?: string; titre: string; lignes: string[] }): string {
  const a = lire(projet);
  const titre = texte(n.titre, MAX_TITRE);
  const lignes = nettoyerLignes(n.lignes);
  if (!lignes.length) throw new Error('Écris au moins une ligne.');
  const existante = n.id ? a.notes.find((x) => x.id === n.id) : undefined;
  if (existante) Object.assign(existante, { titre, lignes, date: new Date().toISOString() });
  else a.notes.push({ id: nouvelId(), date: new Date().toISOString(), titre, lignes });
  if (a.notes.length > 100) a.notes = a.notes.sort((x, y) => y.date.localeCompare(x.date)).slice(0, 100);
  ecrire(projet, a);
  return existante?.id ?? a.notes[a.notes.length - 1].id;
}

export function supprimerNote(projet: string, id: string): void {
  const a = lire(projet);
  a.notes = a.notes.filter((n) => n.id !== id);
  ecrire(projet, a);
}

export function oublierBrouillon(projet: string): void {
  fs.rmSync(fichierBrouillon(projet), { force: true });
}

function poserCode(projet: string): void {
  for (const f of FICHIERS_CODE) {
    const cible = path.join(projet, f);
    if (fs.existsSync(cible)) continue;
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.copyFileSync(ressource(path.join('modeles', 'nouveautes', f)), cible);
  }
  const claude = path.join(projet, 'CLAUDE.md');
  try {
    const t = fs.readFileSync(claude, 'utf8');
    if (!t.includes('## Fenêtre « Nouveautés »')) fs.writeFileSync(claude, t.replace(/\s*$/, '\n') + SECTION_CLAUDE, 'utf8');
  } catch {
    /* pas de CLAUDE.md */
  }
}

/**
 * Met ce « Quoi de neuf » dans la fenêtre « Nouveautés » du jeu (code posé au besoin).
 * Même note déjà en jeu = même numéro (une faute corrigée ne remontre pas la fenêtre) ; sinon numéro suivant.
 */
export function mettreEnJeu(projet: string, id: string): void {
  if (!estTs(projet)) throw new Error('La fenêtre « Nouveautés » est réservée aux jeux en TypeScript.');
  const a = lire(projet);
  const n = a.notes.find((x) => x.id === id);
  if (!n) throw new Error('Ce « Quoi de neuf » n’existe plus.');
  const actuel = lireEnJeu(projet);
  const version = n.enJeu && n.enJeu === actuel.version ? n.enJeu : actuel.version + 1;
  poserCode(projet);
  ecrireJson(fichierJeu(projet), { version, titre: n.titre, lignes: n.lignes, bouton: 'OK' }, { finLigne: true });
  for (const x of a.notes) if (x.id !== id && x.enJeu === version) delete x.enJeu;
  n.enJeu = version;
  ecrire(projet, a);
}

/** Plus de fenêtre dans le jeu (le numéro est gardé : une prochaine note prendra le suivant). */
export function retirerDuJeu(projet: string): void {
  const actuel = lireEnJeu(projet);
  if (!fs.existsSync(fichierJeu(projet))) return;
  ecrireJson(fichierJeu(projet), { version: actuel.version, titre: '', lignes: [], bouton: 'OK' }, { finLigne: true });
  const a = lire(projet);
  for (const x of a.notes) delete x.enJeu;
  ecrire(projet, a);
}

/** Description actuelle du jeu (API publique, sans clé) et sa place de départ. */
export async function lireDescription(projet: string): Promise<DescriptionJeu> {
  const jeu = lireJeu(projet);
  if (!jeu?.universeId) throw new Error('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
  let c: { data?: { description?: string | null; rootPlaceId?: number }[] };
  try {
    const r = await fetch(`https://games.roblox.com/v1/games?universeIds=${jeu.universeId}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(String(r.status));
    c = (await r.json()) as typeof c;
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  const d = c.data?.[0];
  if (!d?.rootPlaceId) throw new Error('Roblox ne trouve pas ce jeu.');
  return { description: d.description ?? '', placeId: String(d.rootPlaceId) };
}

export const MESSAGE_PERMISSION_DESCRIPTION =
  'Ta clé Roblox n’a pas le droit de changer la description. Sur create.roblox.com → Clés API → ta clé : ajoute « universe.place » (écriture) et choisis ton jeu, puis enregistre.';

/** Remplace la description du jeu (place de départ, Open Cloud) et garde le bloc mis en haut. */
export async function envoyerDescription(projet: string, cle: string, d: { description: string; placeId: string; bloc: string; note?: string }): Promise<void> {
  const jeu = lireJeu(projet);
  if (!jeu?.universeId) throw new Error('Relie d’abord le projet à son jeu Roblox (panneau Roblox).');
  if (!/^\d+$/.test(d.placeId)) throw new Error('Numéro de place invalide.');
  const description = String(d.description ?? '').replace(/\r\n/g, '\n');
  if (description.length > MAX_DESCRIPTION) throw new Error(`Description trop longue (${MAX_DESCRIPTION} caractères au plus).`);
  let r: Response;
  try {
    r = await fetch(`https://apis.roblox.com/cloud/v2/universes/${jeu.universeId}/places/${d.placeId}?updateMask=description`, {
      method: 'PATCH',
      headers: { 'x-api-key': cle, 'Content-Type': 'application/json' },
      body: JSON.stringify({ description }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error('Pas de réponse de Roblox. Vérifie ta connexion internet, puis réessaie.');
  }
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new Error(MESSAGE_PERMISSION_DESCRIPTION);
    if (r.status === 409) throw new Error('Roblox refuse tant que la place est ouverte en Team Create : ferme-la dans Studio, puis réessaie.');
    if (r.status === 429) throw new Error('Roblox demande d’attendre un peu : réessaie dans une minute.');
    const json = (await r.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
    throw new Error(`Roblox a refusé la description : ${String(json.message ?? json.error?.message ?? `code ${r.status}`).slice(0, 200)}`);
  }
  const a = lire(projet);
  a.blocDescription = String(d.bloc ?? '').slice(0, MAX_DESCRIPTION);
  const n = d.note ? a.notes.find((x) => x.id === d.note) : undefined;
  if (n) n.description = new Date().toISOString();
  ecrire(projet, a);
}

/** Rappels déjà « passés » pour une date qu'on vient de créer (pas de notification pour ce qu'on vient d'écrire). */
function rappelsDejaPasses(jour: string, maintenant = new Date()): DatePrevue['rappels'] {
  const demain = new Date(maintenant);
  demain.setDate(demain.getDate() + 1);
  if (jour <= jourDe(maintenant)) return ['veille', 'jour'];
  if (jour === jourDe(demain)) return ['veille'];
  return undefined;
}

/** Remplace les dates prévues (nettoyées ; les rappels déjà envoyés sont gardés si la date ne change pas). */
export function ecrirePrevues(projet: string, prevues: DatePrevue[]): void {
  const a = lire(projet);
  const avant = new Map(a.prevues.map((p) => [p.id, p]));
  a.prevues = (Array.isArray(prevues) ? prevues : [])
    .filter((p) => p && jourValide(p.jour) && texte(p.titre, 80))
    .slice(0, 300)
    .map((p) => {
      const id = typeof p.id === 'string' && p.id ? p.id.slice(0, 40) : nouvelId();
      const ancien = avant.get(id);
      const rappels = ancien && ancien.jour === p.jour ? ancien.rappels : rappelsDejaPasses(p.jour);
      return { id, jour: p.jour, titre: texte(p.titre, 80), rappel: p.rappel !== false, ...(rappels?.length ? { rappels } : {}) };
    });
  ecrire(projet, a);
}

/** Rappels à envoyer maintenant (veille, jour même) ; ils sont notés comme envoyés. */
export function rappelsDus(projet: string, maintenant = new Date()): { titre: string; quand: 'veille' | 'jour' }[] {
  const a = lire(projet);
  const aujourdhui = jourDe(maintenant);
  const demain = new Date(maintenant);
  demain.setDate(demain.getDate() + 1);
  const jDemain = jourDe(demain);
  const r: { titre: string; quand: 'veille' | 'jour' }[] = [];
  for (const p of a.prevues) {
    if (!p.rappel) continue;
    const faits = new Set(p.rappels ?? []);
    if (p.jour === aujourdhui && !faits.has('jour')) {
      r.push({ titre: p.titre, quand: 'jour' });
      p.rappels = ['veille', 'jour'];
    } else if (p.jour === jDemain && !faits.has('veille')) {
      r.push({ titre: p.titre, quand: 'veille' });
      p.rappels = ['veille'];
    }
  }
  if (r.length) ecrire(projet, a);
  return r;
}

export const aDesAnnonces = (projet: string) => fs.existsSync(fichier(projet));
