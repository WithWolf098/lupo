import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import type { DepenseClaude } from '../shared/api';
import { lireReglagesFichier, prefsDe } from './reglages';

/**
 * Dépense Claude en mode clé API : chaque coût renvoyé par le SDK (prix de l'API) est ajouté au jour
 * (`userData/depenses.json`, `{ jours: { "2026-11-21": 0.42 } }`, 400 jours gardés). Rien n'est noté en abonnement.
 */
const fichier = () => path.join(app.getPath('userData'), 'depenses.json');

function lire(): Record<string, number> {
  try {
    const j = JSON.parse(fs.readFileSync(fichier(), 'utf8')) as { jours?: Record<string, unknown> };
    const jours: Record<string, number> = {};
    for (const [k, v] of Object.entries(j.jours ?? {})) if (typeof v === 'number' && Number.isFinite(v) && v >= 0) jours[k] = v;
    return jours;
  } catch {
    return {};
  }
}

/** Date locale « AAAA-MM-JJ ». */
function jourDe(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function noterDepense(usd: number): void {
  if (!(usd > 0) || !Number.isFinite(usd)) return;
  try {
    if (lireReglagesFichier().auth !== 'cle') return;
    const jours = lire();
    const k = jourDe();
    jours[k] = (jours[k] ?? 0) + usd;
    const gardes = Object.keys(jours).sort().slice(-400);
    const t = `${fichier()}.tmp`;
    fs.writeFileSync(t, JSON.stringify({ jours: Object.fromEntries(gardes.map((g) => [g, jours[g]])) }));
    fs.renameSync(t, fichier());
  } catch {
    /* une dépense non notée ne doit jamais casser une conversation */
  }
}

export function lireDepense(): DepenseClaude {
  const jours = lire();
  const k = jourDe();
  const mois = k.slice(0, 8);
  let total = 0;
  for (const [j, v] of Object.entries(jours)) if (j.startsWith(mois)) total += v;
  return { jour: jours[k] ?? 0, mois: total, budget: prefsDe(lireReglagesFichier()).budgetMois };
}
