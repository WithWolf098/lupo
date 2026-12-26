import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import { ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import type { InfoSkill } from '../shared/api';

/**
 * Skills de Lupo : des fiches de savoir-faire (format SKILL.md) que les agents lisent quand le sujet arrive.
 * Les originaux sont dans ressources/skills/<id>/ (catalogue : ressources/skills/catalogue.json).
 * Skills perso de l'utilisateur (« En faire un skill » sur une recette) : %APPDATA%\Lupo\skills-perso\<id>\ (SKILL.md + meta.json),
 * jamais dans les projets ni dans le code de Lupo.
 * Les agents reçoivent un plugin « lupo » reconstruit dans %APPDATA%\Lupo\plugin-skills avec les skills activés seulement.
 */

interface EntreeCatalogue {
  id: string;
  titre: string;
  resume: string;
}

/** meta.json d'un skill perso. */
export interface MetaSkillPerso {
  titre?: string;
  resume?: string;
  /** Recette d'où vient le skill. */
  recette?: string;
  cree?: string;
  modifie?: string;
}

/** Skills donnés aussi à ChatGPT (outil `lire_methode`), utiles à un conseiller : ceux qui expliquent comment coder ou fabriquer n'en sont pas. */
export const METHODES: Record<string, string> = {
  'analyser-idee': 'juger une idée, un nom, une tendance ou un thème du radar',
  diagnostic: 'lire les chiffres du jeu et trouver ce qui fait partir les joueurs',
  equilibrage: 'prix, gains, progression, chances de loot',
  monetisation: 'Game Passes, produits, boutique, règles de Roblox',
  'miniatures-et-pubs': 'juger ou proposer une miniature, une icône, une pub, lire leurs chiffres',
  'mises-a-jour': 'quoi ajouter ensuite, rythme, événements, annonces et notifications',
  statistiques: 'quoi mesurer dans le jeu',
  interfaces: 'juger ou concevoir un menu, une boutique, un HUD',
  'ressenti-de-jeu': 'impact et plaisir des actions',
  'modeles-de-jeux': 'plans de départ par genre (simulateur, obby, tycoon, pets, manches)',
  planifier: 'découper un système en plan court',
  'jeux-relies': 'faire passer les joueurs d’un jeu à l’autre',
  'jeu-en-anglais': 'écrire un texte vu par les joueurs (bouton, nom, annonce, description)',
};

const dossierSources = () => ressource('skills');
export const dossierPlugin = () => path.join(app.getPath('userData'), 'plugin-skills');
export const dossierPerso = () => path.join(app.getPath('userData'), 'skills-perso');

function catalogue(): EntreeCatalogue[] {
  const liste = lireJson<EntreeCatalogue[]>(path.join(dossierSources(), 'catalogue.json'), []);
  return liste.filter((s) => fs.existsSync(path.join(dossierSources(), s.id, 'SKILL.md')));
}

export const idsCatalogue = (): string[] => catalogue().map((s) => s.id);

/** Skills perso présents sur le disque (dossier avec un SKILL.md), les plus anciens d'abord. */
export function listerSkillsPerso(): (EntreeCatalogue & MetaSkillPerso)[] {
  let dossiers: string[];
  try {
    dossiers = fs
      .readdirSync(dossierPerso(), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
  const pris = new Set(idsCatalogue());
  return dossiers
    .filter((id) => /^[a-z0-9][a-z0-9-]{0,59}$/.test(id) && !pris.has(id) && fs.existsSync(path.join(dossierPerso(), id, 'SKILL.md')))
    .map((id) => {
      const m = lireJson<MetaSkillPerso>(path.join(dossierPerso(), id, 'meta.json'), {});
      return { ...m, id, titre: m.titre || id, resume: m.resume || '' };
    })
    .sort((a, b) => (a.cree ?? '').localeCompare(b.cree ?? ''));
}

/** `desactivesChatgpt` : choix à part de ceux de Claude ; les skills perso (fabriquer un asset) restent à Claude. */
export function listerSkills(desactives: string[] = [], desactivesChatgpt: string[] = []): InfoSkill[] {
  return [
    ...catalogue().map((s) => ({
      ...s,
      actif: !desactives.includes(s.id),
      ...(Object.hasOwn(METHODES, s.id) ? { chatgpt: !desactivesChatgpt.includes(s.id) } : {}),
    })),
    ...listerSkillsPerso().map((s) => ({
      id: s.id,
      titre: s.titre,
      resume: s.resume,
      actif: !desactives.includes(s.id),
      perso: true,
      ...(s.recette ? { recette: s.recette } : {}),
    })),
  ];
}

/** Reconstruit le plugin avec les skills activés. Renvoie son dossier (ou undefined s'il n'y a aucun skill actif). */
export function preparerPluginSkills(desactives: string[] = []): string | undefined {
  const actifs = listerSkills(desactives).filter((s) => s.actif);
  const dossier = dossierPlugin();
  try {
    fs.rmSync(dossier, { recursive: true, force: true });
    if (!actifs.length) return undefined;
    fs.mkdirSync(path.join(dossier, '.claude-plugin'), { recursive: true });
    ecrireJson(path.join(dossier, '.claude-plugin', 'plugin.json'), {
      name: 'lupo',
      version: app.getVersion(),
      description: 'Skills de Lupo pour créer des jeux Roblox en TypeScript (roblox-ts).',
    });
    for (const s of actifs) {
      const vers = path.join(dossier, 'skills', s.id);
      if (s.perso) fs.cpSync(path.join(dossierPerso(), s.id), vers, { recursive: true, filter: (src) => path.basename(src) !== 'meta.json' });
      else fs.cpSync(path.join(dossierSources(), s.id), vers, { recursive: true });
    }
    return dossier;
  } catch (e) {
    console.error('[skills]', e);
    return undefined;
  }
}
