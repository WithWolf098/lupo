// Outil animer_ui des agents : pose / remplace / retire les animations « LupoClips » d'un objet d'un écran (.model.json),
// à partir de MOTIFS tout faits (shared/moteurAnimJs.ts) ou de clips écrits à la main. Tout est vérifié AVANT
// d'écrire (format, cibles, sous-objets, nombre de composantes) ; ce qu'il faut à certains motifs est créé
// (UIGradient arc-en-ciel, calque « Reflet » d'une image colorée, reflet « Brillance »).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ARC_EN_CIEL, ATTR_CLIPS, COMPOSANTES, clipDuMotif, genreProp, MOTEUR_JS, MOTIFS, type ParamsMotif } from '../shared/moteurAnimJs';
import { dansProjet } from './etat';

type Noeud = Record<string, unknown>;

const cle = (n: Noeud, ...noms: string[]) => noms.find((k) => k in n);
const classe = (n: Noeud) => String(n.ClassName ?? n.className ?? 'Folder');
const nom = (n: Noeud) => String(n.Name ?? n.name ?? classe(n));
const enfants = (n: Noeud): Noeud[] => {
  const k = cle(n, 'Children', 'children');
  const v = k ? n[k] : undefined;
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Noeud[]) : [];
};
const proprietes = (n: Noeud): Noeud => {
  const k = cle(n, 'Properties', 'properties') ?? 'Properties';
  if (!n[k] || typeof n[k] !== 'object') n[k] = {};
  return n[k] as Noeud;
};
function ajouterEnfant(n: Noeud, e: Noeud) {
  const k = cle(n, 'Children', 'children') ?? 'Children';
  if (!Array.isArray(n[k])) n[k] = [];
  (n[k] as Noeud[]).push(e);
}
/** Valeur simple d'une propriété (forme implicite ou { String: … }). */
function valeur(v: unknown): unknown {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const k = Object.keys(v);
    if (k.length === 1 && /^[A-Z]/.test(k[0])) return (v as Noeud)[k[0]];
  }
  return v;
}
function attributs(n: Noeud): { lire: () => unknown; ecrire: (v: string | undefined) => void } {
  const k = cle(n, 'Attributes', 'attributes');
  const p = proprietes(n);
  return {
    lire: () => (k && n[k] && typeof n[k] === 'object' ? (n[k] as Noeud)[ATTR_CLIPS] : (p.Attributes as Noeud | undefined)?.[ATTR_CLIPS]),
    ecrire: (v) => {
      const cleA = k ?? 'attributes';
      if (!n[cleA] || typeof n[cleA] !== 'object') n[cleA] = {};
      const a = n[cleA] as Noeud;
      if (v === undefined) delete a[ATTR_CLIPS];
      else a[ATTR_CLIPS] = v;
      if (!Object.keys(a).length) delete n[cleA];
      if (p.Attributes && typeof p.Attributes === 'object') delete (p.Attributes as Noeud)[ATTR_CLIPS];
    },
  };
}

const OBJETS_GUI = new Set(['Frame', 'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ImageButton', 'ScrollingFrame', 'CanvasGroup', 'ViewportFrame', 'VideoFrame']);
const ordre = (n: Noeud) => Number(valeur(proprietes(n).LayoutOrder)) || 0;

/** Mêmes règles que le jeu : « . », « A/B », « Boutons/* » (objets d'interface, ordre LayoutOrder puis nom). */
function trouverCibles(porteur: Noeud, chemin: string): Noeud[] {
  let courants = [porteur];
  for (const m of chemin.split('/')) {
    if (!m || m === '.') continue;
    const suivants: Noeud[] = [];
    for (const c of courants) {
      if (m === '*')
        suivants.push(
          ...enfants(c)
            .filter((e) => OBJETS_GUI.has(classe(e)))
            .sort((a, b) => ordre(a) - ordre(b) || (nom(a) < nom(b) ? -1 : nom(a) > nom(b) ? 1 : 0)),
        );
      else {
        const e = enfants(c).find((x) => nom(x) === m);
        if (e) suivants.push(e);
      }
    }
    courants = suivants;
  }
  return courants;
}

/** Objet de l'écran par son chemin (« Carte/Pastille » ; vide ou nom de l'écran = l'écran lui-même). */
function trouverObjet(racine: Noeud, chemin: string, nomEcran: string): Noeud | undefined {
  const morceaux = chemin.split(/[/\\]/).filter(Boolean);
  if (morceaux[0] === nomEcran || morceaux[0] === nom(racine)) morceaux.shift();
  let n: Noeud | undefined = racine;
  for (const m of morceaux) n = n && enfants(n).find((x) => nom(x) === m);
  return n;
}

const texteDe = (n: Noeud) => {
  const v = valeur(proprietes(n).Text);
  return typeof v === 'string' ? v : undefined;
};

/** Ce qu'un motif demande : dégradé arc-en-ciel (ou calque « Reflet » sur une image), reflet « Brillance ». */
function preparer(cible: Noeud, besoin: string | undefined, notes: string[]): { enfantReflet?: boolean } {
  if (besoin === 'degrade_arc') {
    const degrade = { ClassName: 'UIGradient', Properties: { Color: { ColorSequence: { keypoints: ARC_EN_CIEL } } } };
    if (/^Image/.test(classe(cible))) {
      if (!enfants(cible).some((e) => nom(e) === 'Reflet')) {
        const p = proprietes(cible);
        ajouterEnfant(cible, {
          ClassName: 'ImageLabel',
          Name: 'Reflet',
          Properties: {
            Size: [
              [1, 0],
              [1, 0],
            ],
            BackgroundTransparency: 1,
            Image: p.Image,
            ImageTransparency: 0.35,
            ...(p.ScaleType !== undefined ? { ScaleType: p.ScaleType } : {}),
          },
          Children: [degrade],
        });
        notes.push(`calque « Reflet » ajouté dans « ${nom(cible)} » (même image, ImageTransparency 0,35, dégradé arc-en-ciel) : les détails de l'image restent visibles.`);
      }
      return { enfantReflet: true };
    }
    if (!enfants(cible).some((e) => classe(e) === 'UIGradient')) {
      ajouterEnfant(cible, degrade);
      notes.push(`UIGradient arc-en-ciel ajouté dans « ${nom(cible)} » (il se multiplie avec la couleur : objet blanc = couleurs vives).`);
    }
    return {};
  }
  if (besoin === 'brillance' && !enfants(cible).some((e) => nom(e) === 'Brillance')) {
    const coin = enfants(cible).find((e) => classe(e) === 'UICorner');
    ajouterEnfant(cible, {
      ClassName: 'Frame',
      Name: 'Brillance',
      Properties: {
        Size: [
          [1, 0],
          [1, 0],
        ],
        BackgroundColor3: [1, 1, 1],
        BorderSizePixel: 0,
        ZIndex: 10,
      },
      Children: [
        ...(coin ? [JSON.parse(JSON.stringify(coin)) as Noeud] : []),
        {
          ClassName: 'UIGradient',
          Properties: {
            Rotation: 20,
            Offset: [-1, 0],
            Transparency: {
              NumberSequence: {
                keypoints: [
                  { time: 0, value: 1, envelope: 0 },
                  { time: 0.4, value: 1, envelope: 0 },
                  { time: 0.5, value: 0.35, envelope: 0 },
                  { time: 0.6, value: 1, envelope: 0 },
                  { time: 1, value: 1, envelope: 0 },
                ],
              },
            },
          },
        },
      ],
    });
    proprietes(cible).ClipsDescendants = true;
    notes.push(`reflet « Brillance » ajouté dans « ${nom(cible)} » (bande blanche du UIGradient, ClipsDescendants = true).`);
  }
  return {};
}

export interface ArgsAnimerUi {
  fichier: string;
  objet: string;
  motifs?: ParamsMotif[];
  clips?: unknown[];
  mode?: 'remplacer' | 'ajouter' | 'retirer';
}

const secondes = (n: number) => `${Math.round(n * 100) / 100} s`.replace('.', ',');

export function animerUi(projet: string, a: ArgsAnimerUi): { texte: string; erreur?: boolean } {
  let abs: string;
  try {
    abs = dansProjet(path.resolve(projet, a.fichier));
  } catch (e) {
    return { texte: (e as Error).message, erreur: true };
  }
  if (!fs.existsSync(abs)) return { texte: `Fichier introuvable : ${abs}`, erreur: true };
  let racine: Noeud;
  try {
    racine = JSON.parse(fs.readFileSync(abs, 'utf8')) as Noeud;
  } catch (e) {
    return { texte: `JSON invalide : ${(e as Error).message}`, erreur: true };
  }
  const nomEcran = path.basename(abs).replace(/\.model\.json$/i, '');
  const porteur = trouverObjet(racine, a.objet ?? '', nomEcran);
  if (!porteur) return { texte: `Objet « ${a.objet} » introuvable dans l'écran (chemin par noms : « Carte/Pastille »).`, erreur: true };
  const ici = a.objet || nomEcran;
  const attr = attributs(porteur);
  const notes: string[] = [];

  // Clips déjà là.
  let anciens: unknown[] = [];
  const brut = attr.lire();
  if (typeof brut === 'string' && brut.trim())
    try {
      const j = JSON.parse(brut) as unknown;
      anciens = Array.isArray(j) ? j : [j];
    } catch {
      notes.push('ancien LupoClips illisible : remplacé.');
    }
  const mode = a.mode ?? 'remplacer';
  if (mode === 'retirer') {
    attr.ecrire(undefined);
    fs.writeFileSync(abs, `${JSON.stringify(racine, null, 2)}\n`);
    return { texte: `Animations de « ${ici} » retirées (${anciens.length} clip(s)).` };
  }

  // Nouveaux clips : motifs puis clips écrits à la main.
  const nouveaux: unknown[] = [];
  const erreurs: string[] = [];
  for (const m of a.motifs ?? []) {
    const def = MOTIFS.find((x) => x.nom === m.motif);
    const cibles = trouverCibles(porteur, m.cible ?? '.');
    if (!def) {
      erreurs.push(`motif « ${m.motif} » inconnu (${MOTIFS.map((x) => x.nom).join(', ')}).`);
      continue;
    }
    if (!cibles.length) {
      erreurs.push(`motif ${m.motif} : cible « ${m.cible} » introuvable dans « ${ici} ».`);
      continue;
    }
    let info = {};
    for (const c of cibles) info = { ...info, ...preparer(c, def.besoin, notes) };
    const clip = clipDuMotif(m, { classe: classe(cibles[0]), texte: texteDe(cibles[0]), ...info });
    if (typeof clip === 'string') erreurs.push(clip);
    else nouveaux.push(clip);
  }
  for (const c of a.clips ?? []) nouveaux.push(c);
  if (!nouveaux.length && !erreurs.length) erreurs.push('rien à poser : donne « motifs » ou « clips » (ou mode « retirer »).');
  const liste = mode === 'ajouter' ? [...anciens, ...nouveaux] : nouveaux;

  // Vérification complète avant d'écrire.
  const lu = MOTEUR_JS.compiler(liste, ici);
  erreurs.push(...lu.erreurs);
  for (const clip of lu.clips)
    for (const p of clip.pistes) {
      const cibles = trouverCibles(porteur, p.cible);
      const ou = `${clip.nom} (${p.prop})`;
      if (!cibles.length) {
        erreurs.push(`${ou} : cible « ${p.cible} » introuvable depuis « ${ici} ».`);
        continue;
      }
      const [sous, champ] = p.prop.includes('.') ? (p.prop.split('.') as [string, string]) : [undefined, p.prop];
      for (const c of cibles) {
        if (sous && sous !== 'UIScale' && !enfants(c).some((e) => classe(e) === sous))
          erreurs.push(`${ou} : « ${nom(c)} » n'a pas de ${sous} (ajoute-le dans l'écran, ou utilise un motif qui le crée).`);
        if (p.parLettre) {
          const pr = proprietes(c);
          if (classe(c) !== 'TextLabel' && classe(c) !== 'TextButton') erreurs.push(`${ou} : parLettre demande un TextLabel ou un TextButton (« ${nom(c)} » est un ${classe(c)}).`);
          else if (valeur(pr.TextScaled) === true) erreurs.push(`${ou} : « ${nom(c)} » a TextScaled : mets une taille fixe (TextSize) pour l'animer lettre par lettre.`);
          else if (valeur(pr.RichText) === true) erreurs.push(`${ou} : « ${nom(c)} » a RichText : les balises seraient découpées en lettres ; retire-le pour animer lettre par lettre.`);
          else if (/\n/.test(texteDe(c) ?? '')) erreurs.push(`${ou} : « ${nom(c)} » a plusieurs lignes : l'animation lettre par lettre ne marche que sur une ligne.`);
        }
        if ((p.prop === 'Compteur' || p.prop === 'MaxVisibleGraphemes' || p.prop === 'Text') && !/Text/.test(classe(c)))
          erreurs.push(`${ou} : « ${nom(c)} » (${classe(c)}) n'a pas de texte.`);
      }
      const attendu = COMPOSANTES[genreProp(champ)];
      const v = p.cles[0].v;
      if (attendu && v && v.length !== attendu)
        erreurs.push(
          `${ou} : ${champ} attend ${attendu} nombre(s) par clé${attendu === 4 ? ' [échelleX, pixelsX, échelleY, pixelsY]' : attendu === 3 ? ' [r, v, b]' : ''}, pas ${v.length}.`,
        );
    }
  if (erreurs.length) return { texte: `Rien n'a été écrit :\n- ${[...new Set(erreurs)].join('\n- ')}`, erreur: true };

  attr.ecrire(JSON.stringify(liste));
  fs.writeFileSync(abs, `${JSON.stringify(racine, null, 2)}\n`);
  const resume = lu.clips.map((c) => {
    const segmenteur = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const nbCibles = (p: (typeof c.pistes)[number]) => {
      const cibles = trouverCibles(porteur, p.cible);
      return p.parLettre ? cibles.reduce((n, t) => n + [...segmenteur.segment(texteDe(t) ?? '')].length, 0) : cibles.length;
    };
    const nb = Math.max(1, ...c.pistes.map(nbCibles));
    const fin = MOTEUR_JS.dureeTotale(c, nb);
    return `- ${c.nom} : ${c.quand}, ${fin < 0 ? `cycle de ${secondes(c.duree + c.pause)}, sans fin` : secondes(fin)} (${c.pistes.map((p) => `${p.cible === '.' ? '' : `${p.cible} `}${p.prop}`).join(', ')})`;
  });
  return {
    texte: [
      `LupoClips de « ${ici} » : ${lu.clips.length} clip(s)${mode === 'ajouter' && anciens.length ? ` (dont ${anciens.length} déjà là)` : ''}.`,
      ...resume,
      ...notes.map((n) => `Ajouté : ${n}`),
      'Regarde-les avec voir_animation_ui (planche + mesures) avant de les montrer.',
    ].join('\n'),
  };
}
