// Écrans interactifs : ce que fait un bouton quand on le survole ou qu'on clique dessus (son, animation, menu ouvert / fermé).
// Tout est rangé dans les attributs du bouton (`attributes` du .model.json) : le jeu lit les mêmes attributs
// avec le module « BoutonsLupo » (skill `apercus`), qui reprend exactement les formules d'animation ci-dessous.
import type { FichierSons } from '../shared/api';
import type { EffetVisuel, NoeudUi } from './ecranRoblox';
import { jouerAction, jouerVariante } from './sonsAudio';

export const ATTR = {
  son: 'LupoSon',
  volume: 'LupoVolume',
  anim: 'LupoAnim',
  duree: 'LupoAnimDuree',
  force: 'LupoAnimForce',
  survol: 'LupoSurvol',
  ouvre: 'LupoOuvre',
  ferme: 'LupoFerme',
} as const;

export type AnimClic = 'aucune' | 'enfonce' | 'rebond' | 'grossit' | 'tremble';
export type AnimSurvol = 'aucune' | 'grossit' | 'eclaircit';

export const ANIMS_CLIC: { id: AnimClic; nom: string; duree: number }[] = [
  { id: 'aucune', nom: 'Aucune', duree: 0.2 },
  { id: 'enfonce', nom: "S'enfonce", duree: 0.15 },
  { id: 'rebond', nom: 'Rebond', duree: 0.45 },
  { id: 'grossit', nom: 'Grossit', duree: 0.2 },
  { id: 'tremble', nom: 'Tremble', duree: 0.3 },
];
export const ANIMS_SURVOL: { id: AnimSurvol; nom: string }[] = [
  { id: 'aucune', nom: 'Aucune' },
  { id: 'grossit', nom: 'Grossit' },
  { id: 'eclaircit', nom: 'Éclaircit' },
];

export interface ReglagesBouton {
  /** Nom d'une action de `listeSons.json` (« Clic ») ou id Roblox (`rbxassetid://123`). */
  son?: string;
  volume: number;
  anim: AnimClic;
  duree: number;
  force: number;
  survol: AnimSurvol;
  /** Nom (ou chemin « Menu/Boutique ») du cadre à montrer ; « parent » = la fenêtre du bouton (son ancêtre posé directement dans l'écran). */
  ouvre?: string;
  ferme?: string;
}

const texteAttr = (n: NoeudUi, k: string) => {
  const v = n.a?.[k];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};
const nombreAttr = (n: NoeudUi, k: string, d: number, min: number, max: number) => {
  const v = n.a?.[k];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
};

export function reglagesDe(n: NoeudUi): ReglagesBouton {
  const anim = (ANIMS_CLIC.find((a) => a.id === texteAttr(n, ATTR.anim)?.toLowerCase())?.id ?? 'aucune') as AnimClic;
  const survol = (ANIMS_SURVOL.find((a) => a.id === texteAttr(n, ATTR.survol)?.toLowerCase())?.id ?? 'aucune') as AnimSurvol;
  return {
    son: texteAttr(n, ATTR.son),
    volume: nombreAttr(n, ATTR.volume, 0.5, 0, 10),
    anim,
    duree: nombreAttr(n, ATTR.duree, ANIMS_CLIC.find((a) => a.id === anim)!.duree, 0.05, 3),
    force: nombreAttr(n, ATTR.force, 1, 0, 3),
    survol,
    ouvre: texteAttr(n, ATTR.ouvre),
    ferme: texteAttr(n, ATTR.ferme),
  };
}

/** Le bouton a-t-il un comportement réglé (son, animation ou action) ? */
export const aDesReglages = (n: NoeudUi) => Object.values(ATTR).some((k) => n.a?.[k] !== undefined);

// ---------- Animations (mêmes formules que le module du jeu) ----------

const sortieDouce = (x: number) => 1 - (1 - x) * (1 - x);

/** Déformation au temps `t` (secondes depuis le clic) ; null = animation finie. */
export function effetClic(r: ReglagesBouton, t: number): EffetVisuel | null {
  if (r.anim === 'aucune' || t >= r.duree) return null;
  const x = Math.max(0, t / r.duree);
  const f = r.force;
  switch (r.anim) {
    case 'enfonce':
      // Descend vite (35 % du temps) puis remonte en douceur.
      return { echelle: 1 - 0.08 * f * (x < 0.35 ? sortieDouce(x / 0.35) : 1 - sortieDouce((x - 0.35) / 0.65)) };
    case 'rebond':
      return { echelle: 1 - 0.12 * f * Math.cos(x * Math.PI * 3) * (1 - x) };
    case 'grossit':
      return { echelle: 1 + 0.12 * f * Math.sin(x * Math.PI) };
    case 'tremble':
      return { dx: 6 * f * Math.sin(x * Math.PI * 8) * (1 - x) };
  }
  return null;
}

/** Déformation de survol, `p` = avancement de 0 (pas survolé) à 1 (survolé depuis 0,12 s). */
export function effetSurvol(r: ReglagesBouton, p: number): EffetVisuel | null {
  if (p <= 0 || r.survol === 'aucune') return null;
  if (r.survol === 'grossit') return { echelle: 1 + 0.05 * r.force * p };
  return { eclat: 0.18 * r.force * p };
}
export const DUREE_SURVOL = 0.12;

/** Combine survol et clic (échelles multipliées). */
export function combiner(a: EffetVisuel | null, b: EffetVisuel | null): EffetVisuel | null {
  if (!a) return b;
  if (!b) return a;
  return { echelle: (a.echelle ?? 1) * (b.echelle ?? 1), dx: (a.dx ?? 0) + (b.dx ?? 0), dy: (a.dy ?? 0) + (b.dy ?? 0), eclat: (a.eclat ?? 0) + (b.eclat ?? 0) };
}

// ---------- Actions : montrer / cacher un cadre ----------

const ECRANS = new Set(['ScreenGui', 'SurfaceGui', 'BillboardGui', 'Folder']);
const CADRES = new Set(['Frame', 'ScrollingFrame', 'CanvasGroup', 'ImageLabel', 'TextLabel', 'ScreenGui', 'ImageButton', 'TextButton']);

function tous(n: NoeudUi, liste: NoeudUi[] = []): NoeudUi[] {
  liste.push(n);
  n.enfants.forEach((e) => tous(e, liste));
  return liste;
}

/** Cadres qu'un bouton peut ouvrir / fermer (pour la liste du panneau). */
export function cadresPossibles(racine: NoeudUi): NoeudUi[] {
  return tous(racine).filter(
    (n) => n !== racine && (n.classe === 'Frame' || n.classe === 'ScrollingFrame' || n.classe === 'CanvasGroup' || n.classe === 'ScreenGui'),
  );
}

/** Chemin lisible d'un nœud depuis la racine (sans la racine) : « Menu/Boutique ». */
export function cheminDe(n: NoeudUi): string {
  const noms: string[] = [];
  for (let x: NoeudUi | undefined = n; x?.parent; x = x.parent) noms.unshift(x.nom);
  return noms.join('/');
}

/** Retrouve le cadre visé par `LupoOuvre` / `LupoFerme`. */
export function trouverCible(racine: NoeudUi, cible: string, bouton: NoeudUi): NoeudUi | undefined {
  if (cible.toLowerCase() === 'parent') {
    // « parent » = la fenêtre du bouton : son ancêtre posé directement dans l'écran (pas le bandeau du titre).
    // Bouton posé directement dans l'écran : l'écran lui-même.
    for (let x = bouton.parent; x; x = x.parent) {
      const auDessus = x.parent;
      if (x.classe === 'ScreenGui') return x;
      if (CADRES.has(x.classe) && (!auDessus || ECRANS.has(auDessus.classe))) return x;
    }
    return undefined;
  }
  const morceaux = cible.split(/[/.]/).filter(Boolean);
  const liste = tous(racine);
  const dernier = morceaux[morceaux.length - 1];
  // Comme le module du jeu (GetDescendants) : jamais la racine elle-même (écran et fenêtre ont souvent le même nom).
  const candidats = liste.filter((n) => n.nom === dernier && n !== bouton && n !== racine);
  const correspond = (n: NoeudUi) => {
    let x: NoeudUi | undefined = n;
    for (let i = morceaux.length - 1; i >= 0; i--) {
      if (!x || x.nom !== morceaux[i]) return false;
      x = x.parent;
    }
    return true;
  };
  return candidats.find(correspond) ?? candidats[0];
}

/** Visibilités à forcer après un clic (id → visible). */
export function actionsDuClic(racine: NoeudUi, bouton: NoeudUi, r: ReglagesBouton): [string, boolean][] {
  const sortie: [string, boolean][] = [];
  if (r.ferme) {
    const c = trouverCible(racine, r.ferme, bouton);
    if (c) sortie.push([c.id, false]);
  }
  if (r.ouvre) {
    const c = trouverCible(racine, r.ouvre, bouton);
    if (c) sortie.push([c.id, true]);
  }
  return sortie;
}

// ---------- États visuels (calques « État … » exportés par l'éditeur d'images) ----------

/** Attribut posé sur un calque d'état exporté (survol, appuye, desactive, selectionne). */
export const ATTR_ETAT_VISUEL = 'LupoEtatVisuel';
/** Attribut que le code du jeu pose sur le bouton : « desactive » ou « selectionne » (absent = normal). */
export const ATTR_ETAT = 'LupoEtat';

const BOUTONS = new Set(['TextButton', 'ImageButton']);
const ORDRE_ETATS: Record<string, string[]> = {
  appuye: ['appuye', 'survol'],
  survol: ['survol'],
};

/** Le bouton est-il désactivé (Interactable = false, ou attribut LupoEtat = « desactive ») ? */
export const estDesactive = (n: NoeudUi) => n.p.Interactable === false || texteAttr(n, ATTR_ETAT)?.toLowerCase() === 'desactive';

/**
 * Visibilités à forcer pour les états des boutons, comme le module du jeu : désactivé > appuyé > survol > sélectionné ;
 * un état sans calque passe au suivant ; l'état montré cache le reste du bouton.
 */
export function visibilitesEtats(racine: NoeudUi, survol?: string, appui?: string): Map<string, boolean> {
  const m = new Map<string, boolean>();
  for (const n of tous(racine)) {
    if (!BOUTONS.has(n.classe)) continue;
    const etats = new Map<string, NoeudUi>();
    for (const e of n.enfants) {
      const v = texteAttr(e, ATTR_ETAT_VISUEL)?.toLowerCase();
      if (v && !etats.has(v)) etats.set(v, e);
    }
    if (!etats.size) continue;
    const selectionne = texteAttr(n, ATTR_ETAT)?.toLowerCase() === 'selectionne';
    const ordre = estDesactive(n)
      ? ['desactive']
      : [...(appui === n.id ? ORDRE_ETATS.appuye : survol === n.id ? ORDRE_ETATS.survol : []), ...(selectionne ? ['selectionne'] : [])];
    const montre = ordre.map((e) => etats.get(e)).find(Boolean);
    for (const e of n.enfants) {
      const estEtat = texteAttr(e, ATTR_ETAT_VISUEL) !== undefined;
      if (estEtat) m.set(e.id, e === montre);
      else if (montre) m.set(e.id, false);
    }
  }
  return m;
}

// ---------- Son ----------

/** Joue le son d'un bouton ; renvoie un message d'erreur lisible si le son est introuvable. */
export async function jouerSonBouton(r: ReglagesBouton, sons: FichierSons | null): Promise<string | undefined> {
  if (!r.son) return undefined;
  const action = sons?.actions[r.son];
  try {
    if (action) {
      if (!action.sons.length) return `L'action « ${r.son} » de l'onglet Sons n'a pas encore de son.`;
      await jouerAction(r.son, action);
      return undefined;
    }
    const m = /(\d{4,})/.exec(r.son);
    if (!m) return `Son « ${r.son} » introuvable : ce n'est ni une action de l'onglet Sons, ni un id Roblox.`;
    await jouerVariante({ id: `rbxassetid://${m[1]}`, volume: r.volume, vitesse: 1 }, `bouton:${m[1]}`, { superposer: true });
    return undefined;
  } catch {
    return `Son « ${r.son} » : impossible de le télécharger (clé Roblox, ou son privé).`;
  }
}
