// « Mes jeux reliés » : plusieurs jeux de l'utilisateur qui se donnent des bonus entre eux (projets roblox-ts).
//
// - Participation d'un projet : `<projet>/.logiciel/jeu-relie.json` ({ badge?, badgeNom?, placeDepart? }) ; absent = pas relié.
// - Liste commune : écrite par Lupo dans `src/shared/listeJeuxRelies.json` de CHAQUE projet relié (le jeu la lit,
//   module `shared/jeuxRelies.ts`) : { jeux: [{ nom, placeId, universeId, badge }], bonusAmi, bonusJeux, minutes }.
//   Réécrite quand un jeu entre / sort de la liste, change de badge ou de jeu Roblox.
// - Code du jeu (copié s'il manque, depuis `ressources/modeles/jeux-relies/`) : bonus ami, badge « a joué 60 min »,
//   bonus des jeux, téléportation. L'agent le branche (skill `jeux-relies`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EtatJeuxRelies, JeuRelieInfo } from '../shared/api';
import { ressource } from './chemins';
import { etat } from './etat';
import { ecrireJson, lireJson } from './fichiersJson';
import { lireJeu } from './placeRoblox';
import { memeChemin } from './registre';

export const BONUS_AMI = 5;
export const BONUS_JEUX = 10;
export const MINUTES_BADGE = 60;

interface Participation {
  badge?: string;
  badgeNom?: string;
  /** Jeu (univers) du projet quand le badge a été enregistré : un autre jeu relié depuis → badge oublié. */
  badgeUnivers?: string;
  /** Place de départ du jeu Roblox (destination des téléportations) ; sinon la place reliée. */
  placeDepart?: string;
  /** Jeu (univers) de `placeDepart` : un autre jeu relié depuis → ignorée. */
  universDepart?: string;
}

const fichierParticipation = (projet: string) => path.join(projet, '.logiciel', 'jeu-relie.json');
const fichierListe = (projet: string) => path.join(projet, 'src', 'shared', 'listeJeuxRelies.json');
const estTs = (projet: string) => fs.existsSync(path.join(projet, 'tsconfig.json'));

const FICHIERS_CODE = [
  path.join('src', 'shared', 'jeuxRelies.ts'),
  path.join('src', 'server', 'jeuxRelies', 'JeuxRelies.ts'),
  path.join('src', 'client', 'jeuxRelies.ts'),
];

const SECTION_CLAUDE = `
## Mes jeux reliés (bonus entre les jeux de l'utilisateur)

- Liste : \`src/shared/listeJeuxRelies.json\` (tenue par Lupo, panneau « Roblox » → Mes jeux reliés : ne pas la modifier à la main).
- Code : \`src/shared/jeuxRelies.ts\`, \`src/server/jeuxRelies/JeuxRelies.ts\`, \`src/client/jeuxRelies.ts\`. Pour le brancher (gains, fenêtre « My games », bonus affiché) : skill lupo:jeux-relies.
`;

function lireParticipation(projet: string): Participation | null {
  return fs.existsSync(fichierParticipation(projet)) ? lireJson<Participation>(fichierParticipation(projet), {}) : null;
}

/** Projets reliés (du registre), avec leur jeu Roblox. */
function participants(): { nom: string; chemin: string; info: JeuRelieInfo | null }[] {
  const liste: { nom: string; chemin: string; info: JeuRelieInfo | null }[] = [];
  for (const p of etat.registre.lire()) {
    if (!p.existe) continue;
    const part = lireParticipation(p.chemin);
    if (!part) continue;
    const jeu = lireJeu(p.chemin);
    liste.push({
      nom: p.nom,
      chemin: p.chemin,
      info: jeu
        ? {
            projet: p.chemin,
            nom: jeu.nom ?? p.nom,
            placeId: part.placeDepart && part.universDepart === jeu.universeId ? part.placeDepart : jeu.placeId,
            universeId: jeu.universeId,
            badge: part.badge,
            badgeNom: part.badgeNom,
          }
        : null,
    });
  }
  return liste;
}

function contenuListe(jeux: JeuRelieInfo[]): string {
  const l = {
    jeux: jeux.map((j) => ({ nom: j.nom, placeId: Number(j.placeId), universeId: Number(j.universeId), badge: j.badge ? Number(j.badge) : 0 })),
    bonusAmi: BONUS_AMI,
    bonusJeux: BONUS_JEUX,
    minutes: MINUTES_BADGE,
  };
  return JSON.stringify(l, null, 2) + '\n';
}

/** Réécrit la liste commune dans chaque projet relié (seulement si elle change : pas de synchro pour rien). */
export function propagerJeuxRelies(): void {
  const ps = participants();
  const jeux = ps
    .map((p) => p.info)
    .filter((j): j is JeuRelieInfo => !!j)
    .sort((a, b) => a.nom.localeCompare(b.nom));
  const contenu = contenuListe(jeux);
  for (const p of ps) {
    if (!estTs(p.chemin)) continue;
    const f = fichierListe(p.chemin);
    let actuel: string | undefined;
    try {
      actuel = fs.readFileSync(f, 'utf8');
    } catch {
      /* pas encore écrite */
    }
    if (actuel === contenu) continue;
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, contenu, 'utf8');
    } catch {
      /* dossier en lecture seule / supprimé : réessayé au prochain changement */
    }
  }
}

export function etatJeuxRelies(projet: string): EtatJeuxRelies {
  const part = lireParticipation(projet);
  const jeux = participants()
    .map((p) => p.info ?? { projet: p.chemin, nom: p.nom, placeId: '', universeId: '' })
    .sort((a, b) => a.nom.localeCompare(b.nom));
  return {
    relie: !!part,
    typescript: estTs(projet),
    jeuRoblox: !!lireJeu(projet),
    badge: part?.badge,
    badgeNom: part?.badgeNom,
    universeId: lireJeu(projet)?.universeId,
    codePresent: FICHIERS_CODE.every((f) => fs.existsSync(path.join(projet, f))),
    jeux: jeux.map((j) => ({ ...j, actuel: memeChemin(j.projet, projet) })),
    bonusAmi: BONUS_AMI,
    bonusJeux: BONUS_JEUX,
    minutes: MINUTES_BADGE,
  };
}

function copierCode(projet: string): void {
  for (const f of FICHIERS_CODE) {
    const cible = path.join(projet, f);
    if (fs.existsSync(cible)) continue;
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.copyFileSync(ressource(path.join('modeles', 'jeux-relies', f)), cible);
  }
  const claude = path.join(projet, 'CLAUDE.md');
  try {
    const t = fs.readFileSync(claude, 'utf8');
    if (!t.includes('## Mes jeux reliés')) fs.writeFileSync(claude, t.replace(/\s*$/, '\n') + SECTION_CLAUDE, 'utf8');
  } catch {
    /* pas de CLAUDE.md */
  }
}

/** Place de départ du jeu (games.roblox.com) : la téléportation doit viser elle. */
async function placeDepart(universeId: string): Promise<string | undefined> {
  try {
    const r = await fetch(`https://games.roblox.com/v1/games?universeIds=${universeId}`, { signal: AbortSignal.timeout(10000) });
    const c = (await r.json()) as { data?: { rootPlaceId?: number }[] };
    const id = c.data?.[0]?.rootPlaceId;
    return id ? String(id) : undefined;
  } catch {
    return undefined;
  }
}

/** Ajoute ce projet à mes jeux reliés (actif) ou l'en retire. */
export async function definirJeuRelie(projet: string, actif: boolean): Promise<EtatJeuxRelies> {
  if (!actif) {
    fs.rmSync(fichierParticipation(projet), { force: true });
    fs.rmSync(fichierListe(projet), { force: true }); // le code reste, mais tout s'éteint dans le jeu
    propagerJeuxRelies();
    return etatJeuxRelies(projet);
  }
  if (!estTs(projet)) throw new Error('Mes jeux reliés : seulement pour les projets en TypeScript (roblox-ts).');
  const jeu = lireJeu(projet);
  if (!jeu) throw new Error('Relie d’abord ce projet à son jeu Roblox (plus haut).');
  await rafraichirDepart(projet, true);
  copierCode(projet);
  propagerJeuxRelies();
  return etatJeuxRelies(projet);
}

/**
 * Retient la place de départ du jeu relié (destination des téléportations). Appelé à l'ajout du jeu
 * et quand le projet change de jeu Roblox (un projet pas relié n'est pas touché, sauf `creer`).
 */
export async function rafraichirDepart(projet: string, creer = false): Promise<void> {
  const part = lireParticipation(projet) ?? (creer ? {} : null);
  const jeu = lireJeu(projet);
  if (!part || !jeu) return;
  // Badge d'un autre jeu (le projet a changé de jeu Roblox) : il ne peut plus être donné ici.
  if (part.badge && part.badgeUnivers !== undefined && part.badgeUnivers !== jeu.universeId) {
    delete part.badge;
    delete part.badgeNom;
    delete part.badgeUnivers;
  }
  const depart = await placeDepart(jeu.universeId);
  if (depart) {
    part.placeDepart = depart;
    part.universDepart = jeu.universeId;
  } else if (part.universDepart !== jeu.universeId) {
    delete part.placeDepart;
    delete part.universDepart;
  }
  ecrireJson(fichierParticipation(projet), part);
}

/** Numéro du badge depuis un lien (roblox.com/badges/123/…, Creator Hub …/badges/123) ou un numéro. */
export function numeroBadge(texte: string): string | undefined {
  const t = texte.trim();
  return /badges\/(\d+)/i.exec(t)?.[1] ?? (/^\d+$/.test(t) ? t : undefined);
}

/** Badge « a joué 60 min » de ce jeu ; texte vide = l'oublier. */
export async function definirBadgeJeuRelie(projet: string, texte: string): Promise<EtatJeuxRelies> {
  const part = lireParticipation(projet);
  if (!part) throw new Error('Ce jeu ne fait pas partie de tes jeux reliés.');
  if (!texte.trim()) {
    delete part.badge;
    delete part.badgeNom;
    delete part.badgeUnivers;
  } else {
    const id = numeroBadge(texte);
    if (!id) throw new Error('Colle le lien du badge (roblox.com/badges/…) ou son numéro.');
    const jeu = lireJeu(projet);
    let nom: string | undefined;
    try {
      const r = await fetch(`https://badges.roblox.com/v1/badges/${id}`, { signal: AbortSignal.timeout(10000) });
      if (r.status === 404 || r.status === 400) throw new Error(`Roblox ne trouve pas le badge ${id}.`);
      const c = (await r.json()) as { name?: string; awardingUniverse?: { id?: number } };
      if (jeu && c.awardingUniverse?.id != null && String(c.awardingUniverse.id) !== jeu.universeId)
        throw new Error('Ce badge appartient à un autre jeu : crée-le dans le jeu de ce projet.');
      nom = c.name;
    } catch (e) {
      if (e instanceof Error && /badge/i.test(e.message)) throw e;
      /* pas de réseau : accepté sans vérifier */
    }
    part.badge = id;
    part.badgeNom = nom;
    part.badgeUnivers = jeu?.universeId;
  }
  ecrireJson(fichierParticipation(projet), part);
  propagerJeuxRelies();
  return etatJeuxRelies(projet);
}
