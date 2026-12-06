// Modifie un objet d'un écran `.model.json` directement dans le texte du fichier (panneau Alt + clic).
// L'id d'un nœud (`lireEcran`) est le chemin des index d'enfants : « 0/2/1 » = racine → 3e enfant → 2e enfant.

type Obj = Record<string, unknown>;
const estObjet = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function enfantsDe(o: Obj): unknown[] | undefined {
  const e = o.children ?? o.Children;
  return Array.isArray(e) ? e : undefined;
}

/** Retrouve l'objet JSON d'un nœud. */
function objetDe(racine: unknown, id: string): Obj | undefined {
  const morceaux = id.split('/').slice(1).map(Number);
  let o: unknown = racine;
  for (const i of morceaux) {
    if (!estObjet(o)) return undefined;
    o = enfantsDe(o)?.[i];
  }
  return estObjet(o) ? o : undefined;
}

export interface Modification {
  /** Propriétés Roblox à changer (undefined = retirer, la valeur de Roblox revient). */
  proprietes?: Record<string, unknown>;
  /** Attributs à changer (undefined ou '' = retirer). */
  attributs?: Record<string, unknown>;
  /** Propriétés d'un enfant modificateur (UICorner, UIStroke…), créé s'il manque ; null = le retirer. */
  modificateurs?: Record<string, Record<string, unknown> | null>;
}

function cleProps(o: Obj): string {
  return 'Properties' in o && !('properties' in o) ? 'Properties' : 'properties';
}

function appliquerProps(o: Obj, props: Record<string, unknown>) {
  const k = cleProps(o);
  const p: Obj = estObjet(o[k]) ? (o[k] as Obj) : {};
  for (const [nom, v] of Object.entries(props)) {
    if (v === undefined) delete p[nom];
    else p[nom] = v;
  }
  if (Object.keys(p).length) o[k] = p;
  else delete o[k];
}

/** Applique une modification ; renvoie le nouveau texte (indentation gardée) ou une erreur. */
export function modifierEcran(texte: string, id: string, m: Modification): { texte: string } | { erreur: string } {
  let racine: unknown;
  try {
    racine = JSON.parse(texte);
  } catch (e) {
    return { erreur: `Le fichier n'est pas du JSON valide : ${(e as Error).message}` };
  }
  const o = objetDe(racine, id);
  if (!o) return { erreur: "Objet introuvable dans le fichier (il a peut-être été changé entre-temps)." };

  if (m.proprietes) appliquerProps(o, m.proprietes);

  if (m.attributs) {
    // Attributs rangés dans `attributes` (Rojo) ; ceux trouvés dans Properties.Attributes y restent.
    const k = cleProps(o);
    const dansProps = estObjet(o[k]) && estObjet((o[k] as Obj).Attributes) ? ((o[k] as Obj).Attributes as Obj) : undefined;
    const a: Obj = estObjet(o.attributes) ? (o.attributes as Obj) : {};
    for (const [nom, v] of Object.entries(m.attributs)) {
      const vide = v === undefined || v === '';
      if (dansProps && nom in dansProps) {
        if (vide) delete dansProps[nom];
        else dansProps[nom] = v;
      } else if (vide) delete a[nom];
      else a[nom] = v;
    }
    if (Object.keys(a).length) o.attributes = a;
    else delete o.attributes;
  }

  if (m.modificateurs) {
    const cleEnfants = 'Children' in o && !('children' in o) ? 'Children' : 'children';
    const enfants = (enfantsDe(o) ?? []) as unknown[];
    for (const [classe, props] of Object.entries(m.modificateurs)) {
      const i = enfants.findIndex((e) => estObjet(e) && String(e.className ?? e.ClassName) === classe);
      if (props === null) {
        if (i >= 0) enfants.splice(i, 1);
        continue;
      }
      let e = i >= 0 ? (enfants[i] as Obj) : undefined;
      if (!e) {
        e = { name: classe, className: classe };
        // À la fin : les index des autres enfants (ids des nœuds) ne bougent pas.
        enfants.push(e);
      }
      appliquerProps(e, props);
    }
    if (enfants.length) o[cleEnfants] = enfants;
  }

  const indent = /^[ \t]*\{\s*\n([ \t]+)/.exec(texte)?.[1] ?? '  ';
  return { texte: JSON.stringify(racine, null, indent) + (texte.endsWith('\n') ? '\n' : '') };
}
