// Skills perso : « En faire un skill » sur une recette (onglet Assets → Recettes).
// Sonnet écrit un SKILL.md à partir de la recette, de son exemple validé et des autres assets faits avec (validés ou refaits) ;
// l'utilisateur relit / corrige, puis le skill est gardé dans userData/skills-perso/<id>/ (commun à tous ses jeux,
// jamais dans un projet ni dans le code de Lupo) et ajouté au plugin des agents (skills.ts).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PropositionSkill, Recette } from '../shared/api';
import { NOMS_OUTILS_RECETTE, SUJET } from '../shared/recettes';
import { sansAccents } from '../shared/texte';
import { listerAssetsProjet } from './assets';
import { demanderSonnet } from './claude';
import { binaireClaude, envClaude } from './compteClaude';
import { envoyer } from './etat';
import { ecrireJson } from './fichiersJson';
import { listerRecettes } from './recettes';
import { dossierPerso, idsCatalogue, listerSkillsPerso, type MetaSkillPerso } from './skills';

const DELAI_MS = 180_000;
const TAILLE_MAX = 20_000;
const ID_VALIDE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const maintenant = () => new Date().toISOString();

const slug = (s: string) =>
  sansAccents(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

/** Id de dossier libre (ni un skill de Lupo, ni un autre skill perso). */
function idLibre(base: string): string {
  const pris = new Set([...idsCatalogue(), ...listerSkillsPerso().map((s) => s.id)]);
  const b = slug(base) || 'skill-perso';
  if (!pris.has(b)) return b;
  for (let i = 2; ; i++) if (!pris.has(`${b}-${i}`)) return `${b}-${i}`;
}

/** Lit name / description du frontmatter (valeur simple, entre guillemets, ou bloc `>` / `|`). */
function lireEntete(contenu: string): { name?: string; description?: string; corps: string } | null {
  const m = /^﻿?\s*---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(contenu);
  if (!m) return null;
  const lignes = m[1].split(/\r?\n/);
  const champs: Record<string, string> = {};
  for (let i = 0; i < lignes.length; i++) {
    const l = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(lignes[i]);
    if (!l) continue;
    let v = l[2].trim();
    if (/^[>|][+-]?$/.test(v)) {
      const suite: string[] = [];
      while (i + 1 < lignes.length && /^\s+\S/.test(lignes[i + 1])) suite.push(lignes[++i].trim());
      v = suite.join(' ');
    } else if (v.startsWith('"')) {
      try {
        v = JSON.parse(v) as string;
      } catch {
        v = v.replace(/^"|"$/g, '');
      }
    } else if (v.startsWith("'")) v = v.replace(/^'|'$/g, '').replace(/''/g, "'");
    champs[l[1].toLowerCase()] = v;
  }
  return { name: champs.name, description: champs.description, corps: m[2] };
}

/** SKILL.md avec un frontmatter propre : name = id du dossier, description sur une ligne (YAML sûr). */
function normaliser(id: string, contenu: string): string {
  const e = lireEntete(contenu);
  if (!e) throw new Error('Le skill doit commencer par son en-tête entre deux lignes « --- » (name et description).');
  const description = (e.description ?? '').replace(/\s+/g, ' ').trim();
  if (description.length < 20) throw new Error('L’en-tête du skill doit garder une « description » (quand les agents doivent le lire).');
  const corps = e.corps.trim();
  if (corps.length < 40) throw new Error('Le skill est vide après son en-tête.');
  const d = description.slice(0, 1000).trim();
  // Valeur YAML simple quand c'est sûr (lisible), sinon entre guillemets (« : », « # », premier caractère spécial…).
  const simple = !/: |\s#|:$/.test(d) && !/^[-?:,[\]{}#&*!|>'"%@`]/.test(d);
  return `---\nname: ${id}\ndescription: ${simple ? d : JSON.stringify(d)}\n---\n\n${corps}\n`;
}

const dossier = (id: string) => {
  if (!ID_VALIDE.test(id)) throw new Error('Skill introuvable.');
  return path.join(dossierPerso(), id);
};

export function lireSkillPerso(id: string): PropositionSkill {
  const s = listerSkillsPerso().find((x) => x.id === id);
  if (!s) throw new Error('Skill introuvable (supprimé ?).');
  return {
    id,
    titre: s.titre,
    resume: s.resume,
    contenu: fs.readFileSync(path.join(dossier(id), 'SKILL.md'), 'utf8'),
    ...(s.recette ? { recette: s.recette } : {}),
  };
}

/** Garde (ou remplace) un skill perso. Renvoie son id. */
export function garderSkillPerso(p: PropositionSkill): string {
  const contenu = String(p.contenu ?? '');
  if (contenu.length > TAILLE_MAX) throw new Error(`Skill trop long (${TAILLE_MAX.toLocaleString('fr-FR')} caractères au plus).`);
  const titre = String(p.titre ?? '')
    .trim()
    .slice(0, 60);
  if (!titre) throw new Error('Donne un nom au skill.');
  const existant = p.id ? listerSkillsPerso().find((s) => s.id === p.id) : undefined;
  const id = existant?.id ?? idLibre(titre);
  const texte = normaliser(id, contenu);
  const description = lireEntete(texte)?.description ?? '';
  const meta: MetaSkillPerso = {
    titre,
    resume:
      String(p.resume ?? '')
        .trim()
        .slice(0, 200) || description.slice(0, 160),
    ...(p.recette || existant?.recette ? { recette: p.recette || existant?.recette } : {}),
    cree: existant?.cree ?? maintenant(),
    ...(existant ? { modifie: maintenant() } : {}),
  };
  fs.mkdirSync(dossier(id), { recursive: true });
  const tmp = path.join(dossier(id), 'SKILL.md.tmp');
  fs.writeFileSync(tmp, texte);
  fs.renameSync(tmp, path.join(dossier(id), 'SKILL.md'));
  ecrireJson(path.join(dossier(id), 'meta.json'), meta);
  envoyer('skills:change');
  return id;
}

export function supprimerSkillPerso(id: string): void {
  if (!listerSkillsPerso().some((s) => s.id === id)) return;
  fs.rmSync(dossier(id), { recursive: true, force: true });
  envoyer('skills:change');
}

// ---------- Écriture par Sonnet ----------

const SYSTEME = `Tu écris des skills (fiches SKILL.md) pour les agents Claude de Lupo, un logiciel qui crée des jeux Roblox.
Un skill est une fiche de savoir-faire que l'agent charge quand sa « description » correspond à la demande de l'utilisateur.
Tu n'inventes rien sur Lupo : tu t'en tiens aux faits donnés. Tu écris en français simple, phrases courtes, sans jargon inutile.`;

const FAITS_LUPO = `Faits sur Lupo (vrais, à utiliser sans les réexpliquer en long) :
- L'outil mcp__logiciel__recettes(action="utiliser", id="<id de la recette>", sujet="…") remplace ${SUJET} dans la consigne et répond avec l'appel exact à faire ensuite (mcp__logiciel__generer_image, mcp__logiciel__generer_modele ou mcp__logiciel__generer_son) et ses réglages (format, fond transparent, service…). L'agent fait cet appel en gardant la description telle quelle.
- Pour une 3D faite par Blender, l'outil répond seulement la description à suivre : l'agent fabrique le modèle avec le skill lupo:modelisation-blender.
- Lupo ajoute tout seul la direction artistique (DA) du jeu ouvert (palette, forme, thème) et réécrit la description en anglais avant l'envoi au service. La DA change d'un jeu à l'autre : le sujet ne doit pas la contenir.
- generer_image renvoie un aperçu de l'image : l'agent le regarde avant de continuer.
- mcp__logiciel__demander_validation(asset="<id>") montre l'asset à l'utilisateur (Accepter / Refaire) ; rien ne part sur Roblox sans « Accepter ».
- Le skill sert dans TOUS les jeux de l'utilisateur.`;

/** Assets faits avec la recette dans un projet : validés (exemples) et refaits (avec la remarque de l'utilisateur). */
function assetsDeLaRecette(projet: string, r: Recette): { valides: string[]; refaits: string[] } {
  const valides: string[] = [];
  const refaits: string[] = [];
  try {
    for (const a of listerAssetsProjet(projet))
      for (const rev of a.revisions) {
        if (rev.creation?.recette !== r.id) continue;
        const d = rev.creation.description.replace(/\s+/g, ' ').slice(0, 400);
        if (rev.etat === 'valide') valides.push(`- « ${a.nom} » : ${d}`);
        else if (rev.remarque?.trim()) refaits.push(`- « ${a.nom} » : ${d}\n  L'utilisateur a demandé de refaire : ${rev.remarque.trim().slice(0, 300)}`);
      }
  } catch {
    /* projet illisible */
  }
  return { valides: valides.slice(-8), refaits: refaits.slice(-6) };
}

/** Exemple d'origine de la recette : la description de l'utilisateur et le prompt réellement envoyé. */
function exempleOrigine(r: Recette): string {
  const e = r.exemple;
  if (!e || !fs.existsSync(e.projet)) return '';
  try {
    const a = listerAssetsProjet(e.projet).find((x) => x.id === e.asset);
    const rev = a?.revisions.find((x) => x.n === e.revision);
    if (!a || !rev) return '';
    const desc = (rev.creation?.description ?? rev.prompt ?? '').trim();
    return `Exemple d'origine (validé par l'utilisateur, jeu « ${e.nomProjet} », asset « ${a.nom} ») :
- Description de départ : ${desc.slice(0, 1200)}${
      rev.promptEnvoye
        ? `\n- Prompt réellement envoyé (anglais, avec la DA de CE jeu-là : ne recopie pas sa DA dans le skill) : ${rev.promptEnvoye.slice(0, 1500)}`
        : ''
    }`;
  } catch {
    return '';
  }
}

function reglagesTexte(r: Recette): string {
  const g = r.reglages;
  const l: string[] = [];
  if (r.service) l.push(`service ${r.service}`);
  if (g.format) l.push(`format ${g.format}`);
  if (g.transparent) l.push('fond transparent');
  if (g.style) l.push(`style 3D ${g.style}`);
  if (g.textures === false) l.push('sans textures');
  if (g.polygones) l.push(`${g.polygones} polygones`);
  if (g.duree) l.push(`${g.duree} s`);
  if (g.instrumental === false) l.push('avec voix');
  return l.join(', ') || 'aucun';
}

/** Proposition de skill (rien n'est gardé). Si un skill existe déjà pour cette recette, il est réécrit (même id). */
export async function ecrireSkillDepuisRecette(projet: string, recetteId: string, signal?: AbortSignal): Promise<PropositionSkill> {
  const r = listerRecettes().find((x) => x.id === recetteId);
  if (!r) throw new Error('Recette introuvable (supprimée ?).');
  const existant = listerSkillsPerso().find((s) => s.recette === r.id);
  const id = existant?.id ?? idLibre(r.nom);
  const { valides, refaits } = assetsDeLaRecette(projet, r);
  const origine = exempleOrigine(r);

  const question = `Écris un skill pour qu'un agent refasse des assets avec cette recette de l'utilisateur, aussi bien que les exemples qu'il a validés.

Recette « ${r.nom} » (id « ${r.id} ») :
- Type : ${NOMS_OUTILS_RECETTE[r.outil]}
- Réglages : ${reglagesTexte(r)}
- Consigne (${SUJET} = ce qui change à chaque fois) : ${r.prompt}
- Utilisée ${r.utilisations ?? 0} fois.

${origine || "Exemple d'origine : plus disponible."}
${valides.length ? `\nAutres assets validés faits avec cette recette :\n${valides.join('\n')}` : ''}
${refaits.length ? `\nAssets que l'utilisateur a fait refaire (à éviter) :\n${refaits.join('\n')}` : ''}

${FAITS_LUPO}

Le skill contient, dans cet ordre :
1. Un en-tête :
---
name: ${id}
description: <1 ou 2 phrases, 400 caractères au plus : QUAND le charger (quels assets, quelles demandes, avec des mots que l'utilisateur dirait, en français et en anglais), et qu'il utilise la recette « ${r.nom} ».>
---
2. « # <titre> » puis une phrase : ce que la recette produit.
3. « ## Quand s'en servir » (et quand ne PAS s'en servir : autres types d'assets, autre style demandé).
4. « ## Comment » : l'appel exact mcp__logiciel__recettes(action="utiliser", id="${r.id}", sujet="…"), puis ce que l'agent fait de la réponse.
5. « ## Écrire le sujet » : forme et longueur du sujet d'après les exemples (ex. « une épée de glace » : objet + 1 ou 2 détails), ce qu'on n'y met JAMAIS (style, couleurs de la DA, cadrage : déjà dans la consigne ou ajoutés par Lupo), 3 à 5 exemples de bons sujets.
6. « ## Ce qui fait le style » : les éléments de la consigne à ne pas changer, en une liste courte (tirés de la consigne et des exemples, pas inventés).
7. « ## Série » : pour plusieurs assets (ex. toutes les icônes d'une boutique), même recette pour toute la série, sujets de même forme, un appel par asset.
8. « ## Vérifier » : ce que l'agent regarde sur le résultat avant demander_validation (d'après le type : lisible en petit, fond transparent, sujet centré, durée du son…) et ce qu'il fait si c'est raté (refaire avec un sujet plus précis, pas changer la consigne).
${refaits.length ? "9. « ## À éviter » : ce que l'utilisateur a fait refaire, en règles courtes.\n" : ''}
40 à 90 lignes en tout. Pas de section en plus, pas de DA d'un jeu précis, pas de faits sur Lupo autres que ceux donnés.

Réponds exactement sous cette forme, sans rien avant ni après :
TITRE: <nom du skill, 2 à 6 mots, en français>
RESUME: <une phrase pour l'utilisateur : ce que le skill apprend aux agents>
<<<SKILL
<le SKILL.md complet>
SKILL>>>`;

  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), DELAI_MS);
  const surArret = () => arret.abort();
  signal?.addEventListener('abort', surArret);
  let texte: string;
  try {
    ({ texte } = await demanderSonnet({ cwd: projet, env: envClaude(), binaire: binaireClaude(), systeme: SYSTEME, question, signal: arret.signal }));
  } catch (e) {
    if (signal?.aborted) throw new Error('Arrêté par l’utilisateur.');
    if (arret.signal.aborted) throw new Error('Sonnet a mis trop de temps à écrire le skill. Réessaie.');
    throw e;
  } finally {
    clearTimeout(minuteur);
    signal?.removeEventListener('abort', surArret);
  }

  const bloc = /<<<SKILL[ \t]*\r?\n([\s\S]*?)\r?\n?SKILL>>>/.exec(texte)?.[1] ?? texte.slice(Math.max(0, texte.indexOf('---')));
  const titre = /^TITRE\s*:\s*(.+)$/m.exec(texte)?.[1].trim().slice(0, 60) || r.nom;
  const resume = /^RESUME\s*:\s*(.+)$/m.exec(texte)?.[1].trim().slice(0, 200) || '';
  let contenu: string;
  try {
    contenu = normaliser(id, bloc.trim());
  } catch {
    throw new Error('Sonnet n’a pas rendu un skill utilisable. Réessaie.');
  }
  return { ...(existant ? { id: existant.id } : {}), titre: existant?.titre ?? titre, resume, contenu, recette: r.id };
}
