import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import { ressource } from './chemins';
import { ecrireJson, lireJson } from './fichiersJson';
import type { InfoSkill } from '../shared/api';

/**
 * Skills de Lupo : des fiches de savoir-faire (format SKILL.md) que les agents lisent quand le sujet arrive.
 * Les originaux sont dans ressources/skills/<id>/ (catalogue : ressources/skills/catalogue.json).
 * Les agents reçoivent un plugin « lupo » reconstruit dans %APPDATA%\Lupo\plugin-skills avec les skills activés seulement.
 */

interface EntreeCatalogue {
  id: string;
  titre: string;
  resume: string;
}

const dossierSources = () => ressource('skills');
export const dossierPlugin = () => path.join(app.getPath('userData'), 'plugin-skills');

function catalogue(): EntreeCatalogue[] {
  const liste = lireJson<EntreeCatalogue[]>(path.join(dossierSources(), 'catalogue.json'), []);
  return liste.filter((s) => fs.existsSync(path.join(dossierSources(), s.id, 'SKILL.md')));
}

export function listerSkills(desactives: string[] = []): InfoSkill[] {
  return catalogue().map((s) => ({ ...s, actif: !desactives.includes(s.id) }));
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
    for (const s of actifs) fs.cpSync(path.join(dossierSources(), s.id), path.join(dossier, 'skills', s.id), { recursive: true });
    return dossier;
  } catch (e) {
    console.error('[skills]', e);
    return undefined;
  }
}
