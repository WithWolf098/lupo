// ChatGPT dans le chat : compte (connexion OpenAI), modèles disponibles et une session par agent.
import { app, ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EtatChatgpt, EvenementClaude, ImageJointe, ModeleChatgpt, QuotaChatgpt } from '../shared/api';
import { NOMS_STYLES_3D } from '../shared/api';
import { CompteChatgpt, NonConnecte, type CompteRange } from './compteChatgpt';
import { SessionChatgpt, type LancementCodex } from './chatgpt';
import { envCodex, trouverCodex } from './codex';
import { daDuProjet } from './da';
import { cleSession, envoyer, etat, projetOuvert, sessionsChatgpt } from './etat';
import { ecrireJson, lireJson } from './fichiersJson';
import { genreDuProjet } from './inspirations';
import { memoirePourConsignes } from './memoire';
import { conceptionPourConsignes } from './notesConception';
import { outilsConseil } from './outilsConseil';
import { OUTILS_DONNEES } from './outilsDonnees';
import { lirePlaces } from './placesProjet';
import { lireQuotaCodex } from './quotaCodex';
import { chiffrer, dechiffrer, lireReglagesFichier, prefsDe } from './reglages';
import { NOTE_SUIVI, suiviPourConsignes } from './suivi';

/** Essais seulement (mode capture) : la connexion de Codex déjà présente sur ce PC remplace le compte de Lupo. */
const essai = () => !!process.env.LOGICIEL_CAPTURE && process.env.LOGICIEL_TEST_CHATGPT === '1';

// Compte chiffré par Windows, à part des réglages (jamais envoyé à l'interface).
const fichierCompte = () => path.join(app.getPath('userData'), 'chatgpt.json');
const compte = new CompteChatgpt({
  lire: () => {
    const brut = dechiffrer(lireJson<{ compte?: string } | null>(fichierCompte(), null)?.compte);
    try {
      return brut ? (JSON.parse(brut) as CompteRange) : undefined;
    } catch {
      return undefined;
    }
  },
  ecrire: (c) => ecrireJson(fichierCompte(), { compte: chiffrer(JSON.stringify(c)) }),
  ouvrir: (url) => void shell.openExternal(url),
});

async function etatCompte(): Promise<EtatChatgpt> {
  const codex = !!(await trouverCodex());
  return essai() ? { codex, connecte: true, email: 'essai@exemple.fr' } : { codex, ...compte.etat() };
}

async function preparer(): Promise<LancementCodex> {
  const env = await envCodex();
  const c = await trouverCodex(env.PATH);
  if (!c) throw new Error('Codex n’est pas installé sur ce PC.');
  if (essai()) return { commande: c.commande, args: [...c.prefixe, 'app-server'], env, jeton: 'essai' };
  const jeton = await compte.jeton().catch(async (e) => {
    if (e instanceof NonConnecte) envoyer('chatgpt:compte', await etatCompte()); // le chat remontre « Continuer avec ChatGPT »
    throw e;
  });
  // Dossier Codex à part : ni les réglages, ni les outils, ni la connexion du Codex de l'utilisateur.
  const maison = path.join(app.getPath('userData'), 'codex-chat');
  fs.mkdirSync(maison, { recursive: true });
  const f = 'model_providers.openai_chatgpt_plan';
  const options = [
    'model_provider="openai_chatgpt_plan"',
    `${f}.name="ChatGPT plan"`,
    `${f}.base_url="https://api.openai.com/v1"`,
    `${f}.env_key="ACCESS_TOKEN"`,
    `${f}.wire_api="responses"`,
    `${f}.requires_openai_auth=false`,
    `${f}.supports_websockets=false`,
  ];
  return {
    commande: c.commande,
    args: [...c.prefixe, 'app-server', '--listen', 'stdio://', ...options.flatMap((o) => ['-c', o])],
    env: { ...env, CODEX_HOME: maison, ACCESS_TOKEN: jeton },
    jeton,
  };
}

/** Mémoire du projet : la même que celle des agents Claude, sans les consignes de leurs outils. */
function consignesProjet(projet: string, role?: string): string {
  const prefs = prefsDe(lireReglagesFichier());
  const l: string[] = [`Projet ouvert : « ${path.basename(projet)} ». Son CLAUDE.md décrit son organisation, le dossier Notes/ contient ses notes.`];
  const ajouter = (f: () => string) => {
    try {
      const t = f().trim();
      if (t) l.push(t);
    } catch {
      /* fichier illisible : on fait sans */
    }
  };
  ajouter(() => memoirePourConsignes(projet));
  ajouter(() => conceptionPourConsignes(projet));
  ajouter(() => {
    const g = genreDuProjet(projet);
    return g ? `Genre du jeu : ${g}.` : '';
  });
  ajouter(() => {
    const d = daDuProjet(projet);
    const morceaux = [
      d.forme && `forme ${NOMS_STYLES_3D[d.forme]}`,
      d.theme && `thème « ${d.theme} »`,
      d.ambiance && `ambiance : ${d.ambiance}`,
      d.palette.length && `palette ${d.palette.join(', ')}`,
      d.ecarts && `écarts voulus : ${d.ecarts}`,
    ].filter(Boolean);
    return morceaux.length ? `Direction artistique du jeu (à respecter dans tes idées visuelles) : ${morceaux.join(' ; ')}.` : '';
  });
  ajouter(() => {
    const places = lirePlaces(projet);
    return places && places.length > 1 ? `Ce jeu a ${places.length} places : ${places.map((p) => p.nom).join(', ')}.` : '';
  });
  if (prefs.instructions?.trim()) l.push(`Consignes de l'utilisateur :\n${prefs.instructions.trim()}`);
  if (role?.trim()) l.push(`Ton rôle dans l'équipe d'agents :\n${role.trim().slice(0, 6000)}`);
  if (prefs.langue === 'en') l.push('LANGUAGE: the user reads English. Always answer in English.');
  ajouter(() => (fs.existsSync(path.join(projet, 'Notes', NOTE_SUIVI)) ? suiviPourConsignes(projet) : ''));
  return `\n\n${l.join('\n\n')}`;
}

/** « gpt-6.3-astra » → famille « astra », version [6, 3]. */
function familleModele(slug: string): { famille: string; version: number[] } {
  const m = /^gpt-(\d+(?:\.\d+)*)(?:-(.+))?$/.exec(slug);
  return m ? { famille: m[2] ?? '', version: m[1].split('.').map(Number) } : { famille: slug, version: [] };
}

/** Comme le menu de ChatGPT : seulement la version la plus récente de chaque famille (Astra, Sol, Terra, Luna). */
function plusRecents<T extends { slug?: string }>(liste: T[]): T[] {
  const cles = liste.map((m) => familleModele(m.slug ?? ''));
  const plusRecent = (a: number[], b: number[]) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0);
  return liste.filter((_, i) => !cles.some((c) => c.famille === cles[i].famille && plusRecent(c.version, cles[i].version) > 0));
}

/** Tous les modèles de la dernière liste lue (anciens compris), et celui par défaut. */
let connus: { tous: ModeleChatgpt[]; premier?: string } = { tous: [] };
const modeleConnu = (id: string) => connus.tous.find((m) => m.id === (id || connus.premier));

async function modeles(): Promise<ModeleChatgpt[]> {
  type Brut = { slug?: string; display_name?: string; description?: string; visibility?: string; supported_reasoning_levels?: { effort?: string }[]; default_reasoning_level?: string };
  let bruts: Brut[];
  if (essai()) bruts = lireJson<{ models?: Brut[] }>(path.join(app.getPath('home'), '.codex', 'models_cache.json'), {}).models ?? [];
  else {
    const r = await fetch('https://api.openai.com/v1/models', {
      headers: { authorization: `Bearer ${await compte.jeton()}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`Liste des modèles ChatGPT indisponible (${r.status}).`);
    bruts = ((await r.json()) as { models?: Brut[] }).models ?? [];
  }
  const lire = (m: Brut): ModeleChatgpt => ({
    id: m.slug!,
    nom: (m.display_name || m.slug!).replace(/^(GPT-[\d.]+)-/i, '$1 '), // « GPT-6.3-Astra » → « GPT-6.3 Astra »
    aide: m.description ?? '',
    efforts: (m.supported_reasoning_levels ?? []).flatMap((x) => (x.effort ? [x.effort] : [])),
    effortDefaut: m.default_reasoning_level || undefined,
  });
  const liste = plusRecents(bruts.filter((m) => m.slug && m.visibility === 'list')).map(lire);
  connus = { tous: bruts.filter((m) => m.slug).map(lire), premier: liste[0]?.id };
  return liste;
}

/** Limites lues par le Codex de ce PC ; null = pas connecté, ou à un autre compte que celui de Lupo. */
async function quota(): Promise<QuotaChatgpt[] | null> {
  const q = await lireQuotaCodex();
  const email = compte.etat().email?.toLowerCase();
  if (!essai() && (!compte.etat().connecte || !email || email !== q.email?.toLowerCase())) return null;
  return q.fenetres.length ? q.fenetres : null;
}

export function brancherIpcChatgpt(): void {
  const h = ipcMain.handle.bind(ipcMain);
  const prevenir = async () => {
    const e = await etatCompte();
    envoyer('chatgpt:compte', e);
    return e;
  };

  h('chatgpt:etat', () => etatCompte());
  h('chatgpt:connecter', async () => {
    await compte.connecter();
    etat.fenetre?.show();
    etat.fenetre?.focus();
    return prevenir();
  });
  h('chatgpt:annuler', () => compte.annuler());
  h('chatgpt:deconnecter', async () => {
    for (const [cle, s] of sessionsChatgpt) {
      s.fermer();
      sessionsChatgpt.delete(cle);
    }
    const confirme = await compte.deconnecter();
    await prevenir();
    return confirme;
  });
  h('chatgpt:modeles', () => modeles());
  h('chatgpt:quota', () => quota());

  h(
    'chatgpt:envoyer',
    (_e, chemin: string, agent: string, texte: string, o: { modele?: string; effort?: string; reprendre?: string; images?: ImageJointe[]; role?: string }) => {
      const projet = projetOuvert(chemin);
      const cle = cleSession(chemin, agent);
      let s = sessionsChatgpt.get(cle);
      if (!s) {
        const nouvelle: SessionChatgpt = new SessionChatgpt({
          cwd: projet,
          modele: o.modele,
          effort: o.effort,
          version: app.getVersion(),
          reprendre: o.reprendre,
          preparer,
          consignes: () => consignesProjet(projet, o.role),
          modeleConnu,
          outils: { ...OUTILS_DONNEES, ...outilsConseil(agent) },
          emettre: (ev: EvenementClaude) => {
            if (sessionsChatgpt.get(cle) === nouvelle) envoyer('claude:ev', chemin, agent, ev);
          },
        });
        sessionsChatgpt.set(cle, (s = nouvelle));
      } else {
        s.changerModele(o.modele ?? '');
        s.changerEffort(o.effort ?? '');
      }
      s.envoyer(String(texte), o.images);
    },
  );
  h('chatgpt:interrompre', (_e, chemin: string, agent: string) => sessionsChatgpt.get(cleSession(chemin, agent))?.interrompre());
}

/** À la fermeture de Lupo. */
export function fermerChatgpt(): void {
  compte.annuler();
  for (const s of sessionsChatgpt.values()) s.fermer();
  sessionsChatgpt.clear();
}
