// Recettes (consignes gardées) : fonctions communes au processus principal et à l'interface.
import type { AssetProjet, DemandeCreation, OutilCreation, Recette, ReglagesRecette, RevisionAsset } from './api';

export const SUJET = '{sujet}';

const SERVICES: NonNullable<DemandeCreation['service']>[] = ['openai', 'gemini', 'chatgpt', 'meshy', 'blender'];

/**
 * Demande qui a fabriqué une révision : celle gardée (bouton « Créer » ou outil d'un agent), sinon reconstruite
 * depuis la consigne (anciennes révisions d'agents). null = rien de réutilisable (image de départ seule, animation…).
 */
export function demandeDeRevision(a: AssetProjet, rev: RevisionAsset): DemandeCreation | null {
  if (rev.creation) return rev.creation.description?.trim() ? rev.creation : null;
  const description = rev.prompt?.trim();
  if (!description || /^Image( de départ)?\s*:/i.test(description)) return null;
  const outil: OutilCreation | null =
    a.type === 'image' ? 'image' : a.type === 'modele' ? 'modele' : a.type === 'son' ? 'bruitage' : a.type === 'musique' ? 'musique' : null;
  if (!outil) return null;
  const service = SERVICES.find((s) => s === rev.outil);
  return { outil, nom: a.nom, description, ...(service ? { service } : {}) };
}

/** Réglages d'une demande à garder dans une recette. */
export function reglagesDe(d: DemandeCreation): ReglagesRecette {
  const r: ReglagesRecette = {};
  if (d.format) r.format = d.format;
  if (d.transparent !== undefined) r.transparent = d.transparent;
  if (d.style) r.style = d.style;
  if (d.textures !== undefined) r.textures = d.textures;
  if (d.polygones) r.polygones = d.polygones;
  if (d.duree) r.duree = d.duree;
  if (d.instrumental !== undefined) r.instrumental = d.instrumental;
  return r;
}

/** Raccord français entre le mot qui précède {sujet} et le sujet : « de un arc » → « d'un arc », « de le » → « du ». */
function raccord(avant: string, s: string): string {
  const m = /(^|[\s(«"'’])(de|que|le|la|à) $/i.exec(avant);
  if (!m) return avant + s;
  const mot = m[2];
  const debut = avant.slice(0, avant.length - mot.length - 1);
  const maj = (x: string) => (mot[0] === mot[0].toUpperCase() ? x[0].toUpperCase() + x.slice(1) : x);
  const art = /^(le|les) /i.exec(s);
  if (art && /^(de|à)$/i.test(mot)) {
    const fusion = { de: { le: 'du', les: 'des' }, à: { le: 'au', les: 'aux' } }[mot.toLowerCase() as 'de' | 'à'][art[1].toLowerCase() as 'le' | 'les'];
    return `${debut}${maj(fusion)} ${s.slice(art[0].length)}`;
  }
  // Élision devant une voyelle (pas devant « h » : « de hache » reste juste).
  if (/^[aeiouyàâäéèêëîïôöûü]/i.test(s) && mot.toLowerCase() !== 'à') return `${debut}${maj(mot[0].toLowerCase())}’${s}`;
  return avant + s;
}

/** Description finale : {sujet} remplacé (sans {sujet}, le sujet passe devant la consigne). */
export function remplirRecette(prompt: string, sujet: string): string {
  const s = sujet.trim();
  if (prompt.includes(SUJET)) {
    const morceaux = prompt.split(SUJET);
    return morceaux.reduce((acc, m, i) => (i === 0 ? m : raccord(acc, s) + m), '').trim();
  }
  return s ? `${s}. ${prompt}`.trim() : prompt.trim();
}

/** Nombre maximal de variantes côte à côte : ChatGPT est lent et use le quota, Blender occupe le PC. */
export const maxVariantes = (service: DemandeCreation['service'] | undefined): number => (service === 'chatgpt' || service === 'blender' ? 2 : 3);

/** Texte court du type de la recette (français, traduit par l'interface). */
export const NOMS_OUTILS_RECETTE: Record<OutilCreation, string> = {
  miniature: 'Miniature',
  icone: 'Icône',
  image: 'Image',
  modele: '3D',
  bruitage: 'Bruitage',
  musique: 'Musique',
};

/** Tri : les plus utilisées d'abord, puis les plus récentes. */
export const trierRecettes = (l: Recette[]): Recette[] =>
  [...l].sort((a, b) => (b.utilisations ?? 0) - (a.utilisations ?? 0) || (b.modifie ?? b.cree).localeCompare(a.modifie ?? a.cree));
